import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { WebSocket } from 'ws'
import { encode, decode } from '@msgpack/msgpack'
import { unzipSync } from 'fflate'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, writeFile, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { Worker } from 'node:worker_threads'

const run = promisify(execFile)
// Keep the system Zoo login. Use a project-local CLI for current KCL support.
const localCLI = resolve(import.meta.dirname, '../.local/bin/zoo')
const rendererCLI =
  process.env.RETROCAD_ZOO_CLI ||
  process.env.KITTYCAD_RETRO_ZOO_CLI ||
  process.env.PHOSPHOR_ZOO_CLI ||
  (existsSync(localCLI) ? localCLI : 'zoo')
const base = 'https://api.zoo.dev'
const maxBytes = 32 * 1024 * 1024
export const nonce = () => randomBytes(32).toString('base64url')
export const digest = (data) => createHash('sha256').update(data).digest('base64url')
export async function cliToken() {
  if (process.env.ZOO_API_TOKEN) return process.env.ZOO_API_TOKEN
  try {
    const { stdout, stderr } = await run(
      'zoo',
      ['auth', 'status', '--host', 'api.zoo.dev', '--show-token'],
      { timeout: 14000, env: { ...process.env, NO_COLOR: '1' } },
    )
    const value = (stdout + stderr).match(/Token:\s*([^\s*]+)/)?.[1]
    if (value && value.length > 20) return value
  } catch {}
  throw Error('Zoo CLI is signed out. Run zoo auth login in Terminal or use /login.')
}
export async function api(token, path, signal, { optional = false } = {}) {
  const r = await fetch(base + path, {
    headers: { Authorization: 'Bearer ' + token },
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(30000)])
      : AbortSignal.timeout(30000),
    redirect: 'error',
  })
  if (optional && (r.status === 404 || r.status === 410)) {
    await r.body?.cancel()
    return null
  }
  if (!r.ok)
    throw Error(
      r.status === 401
        ? 'Zoo session expired. Try /login or /cli.'
        : 'Zoo returned ' + r.status + ' for ' + path.split('?')[0],
    )
  return r
}
export async function profile(token) {
  const { id, email, first_name, username } = await (await api(token, '/user')).json()
  return { id, email, name: first_name || username || email?.split('@')[0] || 'Operator' }
}
export async function projects(token, scope) {
  let page,
    all = []
  do {
    const q = new URLSearchParams({ scope, limit: '100' })
    if (page) q.set('page_token', page)
    const data = await (await api(token, '/user/projects?' + q)).json()
    all.push(
      ...data.items.map((p) => ({
        id: p.id,
        title: p.title,
        entry: p.entrypoint_path,
        updated: p.updated_at,
        source: scope,
      })),
    )
    page = data.next_page
  } while (page && all.length < 500)
  return all
}
export function checkFiles(files) {
  let size = 0
  if (Object.keys(files).length > 600) throw Error('Too many files for this local preview.')
  for (const [path, bytes] of Object.entries(files)) {
    if (
      !path ||
      /[\\:\0]/.test(path) ||
      path.split('/').some((s) => !s || s === '..' || s === '.' || s === '__proto__')
    )
      throw Error('Unsafe project path.')
    if (!(bytes instanceof Uint8Array)) throw Error('Invalid project file.')
    size += bytes.length
    if (size > maxBytes) throw Error('Project exceeds the 32 MB local preview limit.')
    if (path.endsWith('.kcl')) {
      // Only accept relative imports inside this temporary project.
      const source = Buffer.from(bytes).toString()
      for (const [, file] of source.matchAll(/["']([^"'\r\n]*)["']/g)) {
        if (
          file.startsWith('/') ||
          file.includes('\\') ||
          file.split('/').includes('..') ||
          /^[a-z]:/i.test(file)
        )
          throw Error('This viewer only supports imports inside the project.')
      }
    }
  }
  return files
}
export async function download(token, id, signal) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Choose a project from the list.')
  const r = await api(token, '/user/projects/' + id + '/download?format=zip', signal)
  const parts = []
  let total = 0,
    expanded = 0
  for await (const chunk of r.body) {
    total += chunk.length
    if (total > maxBytes) throw Error('This archive exceeds the 32 MB limit.')
    parts.push(chunk)
  }
  signal?.throwIfAborted()
  const files = unzipSync(Buffer.concat(parts), {
    filter: (f) => {
      if (
        !/\.(kcl|stp|step|stl|obj|glb|gltf|bin|dxf|svg|sldprt|csv|json|toml)$/i.test(f.name) ||
        f.name.startsWith('.')
      )
        return false
      expanded += f.originalSize
      if (expanded > maxBytes) throw Error('This project exceeds the 32 MB limit.')
      return true
    },
  })
  return checkFiles(files)
}

// A build owns its Wasm heap and modeling session. Esc also stops CPU-bound KCL.
async function visualModel(token, files, entry, signal) {
  signal?.throwIfAborted()
  const worker = new Worker(new URL('./visual.mjs', import.meta.url), {
    workerData: { token, files, entry },
    execArgv: [],
  })
  const limit = AbortSignal.timeout(180000)
  const stop = signal ? AbortSignal.any([signal, limit]) : limit
  const { promise, resolve, reject } = Promise.withResolvers()
  const cancel = () => reject(signal?.aborted ? signal.reason : Error('Model build timed out.'))
  stop.addEventListener('abort', cancel, { once: true })
  worker.once('message', ({ glb, error }) => {
    if (error) reject(Error(error))
    else resolve(Buffer.from(glb.buffer, glb.byteOffset, glb.byteLength))
  })
  worker.once('error', () => reject(Error('The KCL preview worker failed.')))
  worker.once('exit', () => reject(Error('Model build stopped.')))
  try {
    return await promise
  } finally {
    stop.removeEventListener('abort', cancel)
    await worker.terminate()
  }
}

export async function render(token, files, entry, format = 'glb', signal) {
  checkFiles(files)
  if (!Object.hasOwn(files, entry) || !entry.endsWith('.kcl'))
    throw Error('This project needs a KCL entry file.')
  if (!['glb', 'step', 'stl'].includes(format)) throw Error('Use step, glb or stl.')
  if (!token) throw Error('Connect to Zoo with /cli or /login first.')
  if (format === 'glb') return visualModel(token, files, entry, signal)
  const root = await mkdtemp(join(tmpdir(), 'retrocad-'))
  try {
    const source = join(root, 'source'),
      out = join(root, 'out')
    await mkdir(out)
    for (const [path, data] of Object.entries(files)) {
      const file = join(source, path)
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, data, { flag: 'wx' })
    }
    try {
      await run(
        rendererCLI,
        [
          'kcl',
          'export',
          '--host',
          'api.zoo.dev',
          '--output-format',
          format,
          join(source, entry),
          out,
        ],
        {
          cwd: source,
          signal,
          timeout: 180000,
          maxBuffer: 2 ** 20,
          env: { PATH: process.env.PATH, HOME: root, NO_COLOR: '1', ZOO_API_TOKEN: token },
        },
      )
    } catch (e) {
      if (e.code === 'ENOENT') throw Error('Install the Zoo CLI for live modeling.')
      if (e.killed || signal?.aborted) throw Error('Model build stopped or timed out.')
      const reason = e.stderr
        ?.replaceAll(root, '')
        .replaceAll(token, '[hidden]')
        .trim()
        .split('\n')
        .filter(Boolean)
        .slice(0, 4)
        .join(' ')
        .slice(0, 240)
      throw Error(reason || 'Zoo could not build this model.')
    }
    const result = (await readdir(out)).find((name) => name.toLowerCase().endsWith('.' + format))
    if (!result) throw Error('No solid geometry returned by the engine.')
    return await readFile(join(out, result))
  } finally {
    await rm(root, { force: true, recursive: true })
  }
}

export function promptZoo({ token, text, project, signal, emit }) {
  return new Promise((resolve, reject) => {
    const url = new URL('wss://api.zoo.dev/ws/ml/copilot')
    if (project.conv) {
      url.searchParams.set('conversation_id', project.conv)
      url.searchParams.set('replay', 'false')
    }
    const socket = new WebSocket(url, { handshakeTimeout: 20000, maxPayload: 64 * 1024 * 1024 })
    let done = false,
      sent = false,
      last = Date.now(),
      conv,
      answer = '',
      updates = null,
      toolFailure = ''
    const finish = (error, result) => {
      if (done) return
      done = true
      signal?.removeEventListener('abort', cancel)
      clearInterval(ping)
      clearTimeout(limit)
      socket.terminate()
      if (error) reject(new Error(error))
      else resolve(result)
    }
    function cancel() {
      if (sent && socket.readyState === 1)
        socket.send(JSON.stringify({ type: 'system', command: 'cancel' }))
      finish('Stopped.')
    }
    signal?.addEventListener('abort', cancel, { once: true })
    const limit = setTimeout(() => finish('Zookeeper timed out. Please try again.'), 480000)
    const ping = setInterval(() => {
      if (Date.now() - last > 45000) return finish('Zookeeper stopped responding.')
      if (socket.readyState === 1) socket.send('{"type":"ping"}')
    }, 5000)
    socket.on('open', () =>
      socket.send(
        JSON.stringify({ type: 'headers', headers: { Authorization: 'Bearer ' + token } }),
      ),
    )
    socket.on('error', () => finish('Could not connect to Zookeeper.'))
    socket.on('close', (code) => finish('Zookeeper disconnected (' + code + '). Please retry.'))
    socket.on('message', (data, binary) => {
      if (done) return
      last = Date.now()
      try {
        const msg = binary && data[0] !== 123 ? decode(data) : JSON.parse(data.toString())
        if (process.env.DEBUG_EVENTS) console.log('Zoo event', Object.keys(msg).join(','))
        if (msg.error && !sent && msg.error.detail.startsWith('Please send ')) return
        if (msg.error || msg.access_denied)
          return finish((msg.error || msg.access_denied).detail || 'Zoo denied access.')
        if (msg.backend_shutdown) return finish('Zookeeper restarted. Please retry.')
        if (msg.conversation_id && !sent) {
          conv = msg.conversation_id.conversation_id
          sent = true
          socket.send(
            encode({
              type: 'user',
              content: text,
              project_name: project.title,
              active_file: project.entry,
              current_files: project.files,
            }),
          )
          emit({ status: 'Thinking' })
        }
        if (msg.delta?.delta) {
          answer += msg.delta.delta
          emit({ delta: msg.delta.delta })
        }
        const tool = msg.tool_output?.result
        const changed =
          msg.project_updated?.files || msg.project_revision_updated?.files || tool?.outputs
        if (changed && Object.keys(changed).length) {
          updates ??= { ...project.files }
          for (const [path, content] of Object.entries(changed)) {
            if (content !== null && path !== '__proto__') updates[path] = Buffer.from(content)
          }
          for (const path of tool?.zookeeper_edit_patch?.deleted_files || []) delete updates[path]
          emit({ status: 'Updating geometry' })
        }
        if (tool?.error) toolFailure = tool.error
        if (msg.end_of_stream) {
          const reply = msg.end_of_stream.whole_response || answer
          if (!reply && !updates) return finish(toolFailure || 'Zookeeper returned an empty reply.')
          finish(null, { conv, reply, updates: updates ? checkFiles(updates) : null })
        }
      } catch (e) {
        finish('Zookeeper message error. ' + e.message.slice(0, 120))
      }
    })
  })
}
