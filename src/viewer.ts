import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { scanFragment } from './scan'

// Find visible contours in the normal and depth buffers so curved parts can
// catch the light without drawing the tessellation underneath them.
const fragmentShader = `
uniform sampler2D normals;
uniform sampler2D depths;
uniform float pixelDepth;
uniform bool edgesOnly;
const ivec2 steps[8] = ivec2[8](
  ivec2(-1,0), ivec2(1,0), ivec2(0,-1), ivec2(0,1),
  ivec2(-1,-1), ivec2(1,-1), ivec2(-1,1), ivec2(1,1)
);

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 surface = texelFetch(normals, p, 0);
  if (surface.a == 0.) discard;
  vec3 normalView = normalize(surface.xyz * 2. - 1.);
  float depth = texelFetch(depths, p, 0).r;
  float stroke = 0.;
  // Give isolated strokes enough width to stay bright after the glow filter.
  int radius = edgesOnly ? 2 : 1;
  for (int i = 0; i < 8; i++) {
    // Diagonals reach farther. Blend them in to keep curved strokes even.
    float weight = i < 4 ? 1. : .55;
    ivec2 q = clamp(p + radius * steps[i], ivec2(0), textureSize(normals, 0) - 1);
    vec4 neighbor = texelFetch(normals, q, 0);
    if (neighbor.a == 0.) {
      stroke = max(stroke, weight);
      continue;
    }
    vec3 other = normalize(neighbor.xyz * 2. - 1.);
    float dz = (depth - texelFetch(depths, q, 0).r) / (pixelDepth * float(radius));
    // Test both surfaces so a grazing angle can't hide the lip of a hole.
    vec3 delta = vec3(steps[i], dz);
    float gap = max(abs(dot(normalView, delta)), abs(dot(other, delta)));
    bool recessed = dz > 2. && gap > 1.5;
    bool crease = dot(normalView, other) < (edgesOnly ? .94 : .84) && normalView.z < other.z;
    if (recessed || crease) stroke = max(stroke, weight * (edgesOnly ? 1. : .78));
  }

  if (edgesOnly) {
    gl_FragColor = vec4(.67, 1., .42, 1.) * stroke;
    return;
  }

  vec3 key = normalize(vec3(-.5, .8, .55));
  float diffuse = max(0., dot(normalView, key));
  float fill = max(0., dot(normalView, normalize(vec3(.8, -.4, .08))));
  float rim = pow(1. - abs(normalView.z), 2.);
  float shine = max(0., dot(normalView, normalize(key + vec3(0., 0., 1.))));
  float light = .135 + .57 * diffuse + .24 * fill + .34 * rim + .22 * pow(shine, 7.);
  float v = mix(min(light, 1.), 1., .92 * stroke);
  vec3 crtColor = vec3(.02 + .62 * v * v, .10 + .9 * v, .015 + .35 * v * v);
  gl_FragColor = vec4(crtColor, 1.);
}`

// Zoo exports one primitive per face. Batch them so orbiting stays inexpensive.
function flatten(model: T.Object3D) {
  model.updateMatrixWorld(true)
  const parts: T.BufferGeometry[] = []
  model.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const g = o.geometry as T.BufferGeometry
    const shape = g.index ? g.toNonIndexed() : g.clone()
    if (!shape.attributes.normal) shape.computeVertexNormals()
    for (const key in shape.attributes)
      if (!['position', 'normal'].includes(key)) shape.deleteAttribute(key)
    shape.applyMatrix4(o.matrixWorld)
    parts.push(shape)
    g.dispose()
    for (const mat of [o.material].flat()) mat.dispose()
  })
  if (!parts.length) throw Error('No visible solids in this project.')
  const shape = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  shape.center()
  shape.computeBoundingSphere()
  const scale = 1 / (shape.boundingSphere?.radius || 1)
  shape.scale(scale, scale, scale)
  shape.computeBoundingBox()
  return shape
}

export class Viewer {
  private renderer: T.WebGLRenderer
  private scene = new T.Scene()
  private camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 100)
  private orbit: OrbitControls
  private model: T.Mesh | null = null
  private material = new T.MeshNormalMaterial({ side: T.DoubleSide })
  private surface = new T.WebGLRenderTarget(1, 1, {
    depthTexture: new T.DepthTexture(1, 1),
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  })
  private shader = new T.ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      normals: { value: this.surface.texture },
      depths: { value: this.surface.depthTexture },
      pixelDepth: { value: 1 },
      edgesOnly: { value: false },
    },
  })
  private scan = new T.ShaderMaterial({
    vertexShader: this.shader.vertexShader,
    fragmentShader: scanFragment,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      image: { value: null as T.CanvasTexture | null },
      viewport: { value: new T.Vector2() },
      seconds: { value: 0 },
    },
  })
  private scanStart = 0
  private screen = new FullScreenQuad(this.shader)
  private frame = 0
  private initial = new T.Vector3(1, 1.3, 1)
  private speed = 0
  private timestamp = 0
  private wireMode = false
  private observer: ResizeObserver
  constructor(private host: HTMLDivElement) {
    this.renderer = new T.WebGLRenderer({
      alpha: true,
      powerPreference: 'low-power',
    })
    host.append(this.renderer.domElement)
    // Pan needs the viewport dimensions, but connecting OrbitControls would
    // install its mouse, wheel and touch listeners.
    this.orbit = new OrbitControls(this.camera)
    this.orbit.domElement = host
    this.orbit.minZoom = 0.28
    this.orbit.maxZoom = 12
    this.orbit.enableDamping = true
    this.orbit.dampingFactor = 0.23
    this.orbit.addEventListener('change', this.invalidate)
    this.observer = new ResizeObserver(this.resize)
    this.observer.observe(host)
    this.resize()
  }
  private resize = () => {
    const w = this.host.clientWidth,
      h = this.host.clientHeight
    if (!w || !h) return
    this.renderer.setSize(w, h, false)
    this.surface.setSize(w, h)
    const size = 1.035
    const halfW = size * Math.max(w / h, 1),
      halfH = size * Math.max(h / w, 1)
    Object.assign(this.camera, { left: -halfW, right: halfW, top: halfH, bottom: -halfH })
    this.camera.updateProjectionMatrix()
    this.invalidate()
  }
  private invalidate = () => {
    if (!this.frame) this.frame = requestAnimationFrame(this.draw)
  }
  // Reuse the model canvas and render loop. Keep the original still intact
  // so a failed build or a motion preference change can restore it at once.
  scanPreview(image: HTMLCanvasElement | null) {
    const sampler = this.scan.uniforms.image
    const previous = sampler.value as T.CanvasTexture | null
    if ((previous?.image ?? null) === image) return
    if (previous) {
      previous.image.hidden = false
      previous.dispose()
    }
    sampler.value = image ? new T.CanvasTexture(image) : null
    if (image) image.hidden = true
    this.scanStart = performance.now()
    this.screen.material = image ? this.scan : this.shader
    this.invalidate()
  }
  private draw = (t: number) => {
    this.frame = 0
    if (this.model && this.speed) {
      this.model.rotation.y += Math.min(0.05, (t - this.timestamp) / 1000) * this.speed
      this.invalidate()
    }
    this.timestamp = t
    this.orbit.update()
    if (this.scan.uniforms.image.value) {
      this.scan.uniforms.seconds.value = Math.max(0, t - this.scanStart) / 1000
      this.renderer.getSize(this.scan.uniforms.viewport.value)
      this.screen.render(this.renderer)
      this.invalidate()
      return
    }
    if (!this.model) {
      this.renderer.clear()
      return
    }
    const { top, bottom, near, far, zoom } = this.camera
    this.shader.uniforms.pixelDepth.value =
      (top - bottom) / (zoom * this.surface.height * (far - near))
    this.renderer.setRenderTarget(this.surface)
    this.renderer.render(this.scene, this.camera)
    this.renderer.setRenderTarget(null)
    this.screen.render(this.renderer)
  }
  get loaded() {
    return !!this.model
  }
  get spinning() {
    return !!this.speed
  }
  get edges() {
    return this.wireMode
  }
  orbitBy(x: number, y: number) {
    this.speed = 0
    const step = Math.PI / 24
    if (x) this.orbit.rotateLeft(x * step)
    if (y) this.orbit.rotateUp(y * step)
  }
  panBy(x: number, y: number) {
    const step = Math.min(this.host.clientWidth, this.host.clientHeight) * 0.05
    this.orbit.pan(x * step, y * step)
  }
  zoomBy(amount: number) {
    this.orbit.dollyIn(1.15 ** -amount)
  }
  spin() {
    this.speed = this.speed ? 0 : 0.28
    this.invalidate()
    return !!this.speed
  }
  wire() {
    this.wireMode = !this.wireMode
    this.shader.uniforms.edgesOnly.value = this.wireMode
    this.invalidate()
  }
  fit() {
    this.speed = 0
    // Flush the remaining damped movement before resetting the view.
    this.orbit.enableDamping = false
    this.orbit.update()
    this.orbit.enableDamping = true
    this.camera.position.copy(this.initial).normalize().multiplyScalar(5)
    this.camera.zoom = 1
    this.camera.updateProjectionMatrix()
    if (this.model) this.model.rotation.set(0, 0, 0)
    this.orbit.target.set(0, 0, 0)
    this.orbit.update()
    this.invalidate()
  }
  clear() {
    this.scanPreview(null)
    this.model?.geometry.dispose()
    this.scene.clear()
    this.model = null
    this.speed = 0
    this.invalidate()
  }
  async load(buffer: ArrayBuffer, id: string, keep = false, signal?: AbortSignal) {
    const loader = new GLTFLoader()
    const { scene } = await loader.parseAsync(buffer, '')
    signal?.throwIfAborted()
    const geometry = flatten(scene)
    this.clear()
    this.model = new T.Mesh(geometry, this.material)
    this.scene.add(this.model)
    this.initial.set(0.85, 0.76, 1.25)
    if (id === 'planetary-gearset') this.initial.set(0.58, 1.35, 1.28)
    if (id === 'multi-axis-robot') this.initial.set(1, 0.52, 1.5)
    if (id === 'axial-fan') this.initial.set(0.6, 1.35, 1)
    if (!keep) this.fit()
    this.invalidate()
  }
}
