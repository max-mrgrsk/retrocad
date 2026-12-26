import * as kcl from '@kittycad/kcl-wasm-lib'
import { readFile } from 'node:fs/promises'
import { posix } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { withEngine } from './engine.mjs'

// Ask the Zoo API for a display mesh. The viewer only uses positions and normals.
export const viewportFormat = {
  type: 'gltf',
  storage: 'binary',
  presentation: 'compact',
  tessellation: { mode: 'visual' },
}

// KCL can only read the files in the current project snapshot.
export function projectFiles(files) {
  const snapshot = new Map(Object.entries(files).map(([name, data]) => ['/project/' + name, data]))
  return {
    async readFile(path) {
      const data = snapshot.get(posix.normalize(path))
      if (!data) throw Error('Missing project import: ' + path)
      return data.slice()
    },
    async exists(path) {
      return snapshot.has(posix.normalize(path))
    },
    async getAllFiles() {
      return JSON.stringify([...snapshot.keys()])
    },
  }
}

async function build({ token, files, entry }) {
  // Published builds put the same revision suffix on the JS and Wasm files.
  const binary = new URL(import.meta.resolve('@kittycad/kcl-wasm-lib').replace(/\.js$/, '_bg.wasm'))
  await kcl.default({ module_or_path: await readFile(binary) })
  const decode = new TextDecoder()
  const [ast, issues] = kcl.parse_wasm(decode.decode(files[entry]))
  const error = issues.find((issue) => issue.severity !== 'Warning')
  if (!ast || error) throw Error(error?.message || 'Cannot parse ' + entry)
  const config = kcl.default_app_settings()
  if (files['project.toml']) {
    const project = kcl.parse_project_settings(decode.decode(files['project.toml']))
    config.settings = { ...config.settings, modeling: project.settings?.modeling }
  }
  const settings = JSON.stringify(config)
  return withEngine(token, async (engine) => {
    const ctx = new kcl.Context(engine, projectFiles(files))
    try {
      await ctx.execute(JSON.stringify(ast), '/project/' + entry, settings)
      const results = await ctx.export(JSON.stringify(viewportFormat), settings)
      const model = results.find((file) => file.name.endsWith('.glb'))?.contents
      const header = model && Buffer.from(model.buffer, model.byteOffset, model.length)
      if (
        !header ||
        header.length < 20 ||
        header.toString('ascii', 0, 4) !== 'glTF' ||
        header.readUInt32LE(8) !== header.length
      )
        throw Error('No GLB model returned by Zoo.')
      return model
    } finally {
      ctx.free()
    }
  })
}

if (parentPort) {
  try {
    const glb = await build(workerData)
    parentPort.postMessage({ glb }, [glb.buffer])
  } catch (reason) {
    let message = reason?.message || String(reason)
    try {
      const data = JSON.parse(message)
      message =
        data.error?.msg ||
        data.error?.message ||
        data.msg ||
        data.message ||
        'Zoo could not build this model.'
    } catch {
      // Syntax errors and connection errors already have plain text messages.
    }
    parentPort.postMessage({
      error: String(message || 'Model build failed.')
        .replaceAll(workerData.token, '[hidden]')
        .slice(0, 240),
    })
  }
}
