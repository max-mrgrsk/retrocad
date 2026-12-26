import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { zstdCompressSync } from 'node:zlib'
import { encode, decode } from '@msgpack/msgpack'
import { engineBridge } from '../server/engine.mjs'
import { projectFiles, viewportFormat } from '../server/visual.mjs'
import { render } from '../server/zoo.mjs'

test('interactive GLBs request a visual mesh from the Zoo API', () => {
  assert.equal(viewportFormat.type, 'gltf')
  assert.equal(viewportFormat.storage, 'binary')
  assert.equal(viewportFormat.tessellation.mode, 'visual')
})

test('the KCL runtime can only read imports from the current snapshot', async () => {
  const part = new Uint8Array([5, 6])
  const fs = projectFiles({ 'parts/gear.kcl': part })
  assert.equal(await fs.exists('/project/parts/./gear.kcl'), true)
  assert.deepEqual(await fs.readFile('/project/parts/gear.kcl'), part)
  assert.deepEqual(JSON.parse(await fs.getAllFiles()), ['/project/parts/gear.kcl'])
  assert.equal(await fs.exists('/project/../parts/gear.kcl'), false)
  await assert.rejects(fs.readFile('/project/../other/main.kcl'), /Missing project import/)
})

test('the bridge matches compressed binary exports and JSON replies to concurrent calls', async () => {
  const socket = new EventEmitter()
  const sent = []
  socket.send = (text) => sent.push(text)
  const engine = engineBridge(socket)
  const id = '00112233-4455-6677-8899-aabbccddeeff'
  const first = engine.sendModelingCommandFromWasm('first', '', 'geometry')
  const second = engine.sendModelingCommandFromWasm(id, '', 'export')
  assert.deepEqual(sent, ['geometry', 'export'])
  socket.emit('message', '{"success":true,"resp":{"type":"pong"}}', false)
  const reply = {
    request_id: Buffer.from(id.replaceAll('-', ''), 'hex'),
    success: true,
    resp: { type: 'export', data: new Uint8Array([1, 2, 3]) },
  }
  socket.emit('message', zstdCompressSync(encode(reply)), true)
  socket.emit('message', '{"success":true,"request_id":"first"}', false)
  assert.deepEqual(decode(await second), { ...reply, request_id: id })
  assert.equal(decode(await first).request_id, 'first')
})

test('closing a modeling socket rejects outstanding commands and subsequent calls', async () => {
  const socket = new EventEmitter()
  socket.send = () => {}
  const engine = engineBridge(socket)
  const request = engine.sendModelingCommandFromWasm('one', '', 'model')
  socket.emit('close')
  await assert.rejects(request, /closed/)
  await assert.rejects(engine.sendModelingCommandFromWasm('two', '', 'model'), /closed/)
})

test('a GLB build loads the installed KCL runtime and reports syntax errors before connecting', async () => {
  const files = { 'main.kcl': Buffer.from('x = )') }
  await assert.rejects(render('offline', files, 'main.kcl'), /Unexpected token/)
})

test('Esc cancels an active GLB worker', async () => {
  const controller = new AbortController()
  const build = render(
    'offline',
    { 'main.kcl': Buffer.from('x = )') },
    'main.kcl',
    'glb',
    controller.signal,
  )
  controller.abort()
  await assert.rejects(build, { name: 'AbortError' })
})
