// The thumbnail and the live renderer both encode light in green. Leave the
// final color and bloom to the active screen filter, even mid-scan.
export const scanFragment = `
uniform sampler2D image;
uniform vec2 viewport;
uniform float seconds;

// Each small patch of the image gets one fixed sample position and ignition time.
vec3 seed(vec2 cell) {
  vec3 p = fract(vec3(cell.xyx) * vec3(.1031, .1030, .0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

void main() {
  // Match the static thumbnail's 4% inset and object-fit: contain.
  vec2 size = vec2(textureSize(image, 0));
  vec2 fit = .92 * viewport / size;
  size *= min(fit.x, fit.y);
  vec2 pos = gl_FragCoord.xy - .5 * (viewport - size);
  vec2 uv = pos / size;
  if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) discard;
  vec4 surface = texture2D(image, uv);
  if (surface.a < .01) discard;

  float pitch = clamp(max(size.x, size.y) / 112., 5., 8.);
  vec2 cell = floor(pos / pitch);
  vec3 random = seed(cell);
  vec2 center = (cell + .5 + (random.xy - .5) * .54) * pitch;
  vec2 sampleUV = center / size;
  float light = texture2D(image, sampleUV).g;
  float radius = length(pos - center) / pitch;
  float point = 1. - smoothstep(.08, .27 + .11 * light, radius);

  // A sparse ghost of the whole part is visible immediately. As the beam
  // rises, individual points flare and settle into the continuous surface.
  vec2 axis = vec2(.18, .82);
  float phase = seconds / 2.9;
  float front = fract(phase) * 1.38 - .13;
  float sparkAge = front - dot(sampleUV, axis) - (random.z - .5) * .22;
  float lit = smoothstep(-.09, -.01, sparkAge);
  float flash = 1. - smoothstep(.0, .058, abs(sparkAge));
  float field = point * (.35 + light) * (.48 + .65 * random.z);
  float energy = field * (1.05 + lit) + flash * 1.65 * point;

  // Only the sparks use discrete cells. Resolve the surface continuously.
  float age = front - dot(uv, axis);
  float settled = smoothstep(.005, .17, age);
  float trace = .6 * exp2(-abs(age) * 160.) + .27 * exp2(-abs(age) * 22.);
  // Longer builds get a lighter refresh pass without erasing the first scan.
  float refresh = smoothstep(-.15, -.015, age) * (1. - settled);
  float filled = phase < 1. ? settled : 1. - .64 * refresh;
  float strength = phase < 1. ? 1. - settled : .8 * refresh;
  float v = min(1., surface.g * mix(.27, 1., filled) + energy * strength + trace);
  vec3 beam = vec3(.02 + .62 * v * v, v, .015 + .35 * v * v);
  gl_FragColor = vec4(beam * surface.a, surface.a);
}
`
