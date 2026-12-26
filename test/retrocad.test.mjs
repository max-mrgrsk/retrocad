import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { oauthFor } from '../server/login.mjs'
import { digest, checkFiles } from '../server/zoo.mjs'
import { unzipSync } from 'fflate'
const root = await mkdtemp(join(tmpdir(), 'retrocad-test-'))
process.env.RETROCAD_DATA = root
const { Workspace, samples, view } = await import('../server/workspace.mjs')
test.after(() => rm(root, { recursive: true, force: true }))

test('all bundled samples open without credentials and contain valid GLB and project files', async () => {
  const ws = await new Workspace('guest').init()
  for (const sample of samples) {
    const p = await ws.open(sample.id, { catalog: new Map() })
    assert.equal(p.glb.toString('ascii', 0, 4), 'glTF')
    assert.equal(p.glb.readUInt32LE(8), p.glb.length)
    const header = p.glb.toString('utf8', 20, 20 + p.glb.readUInt32LE(12))
    assert.doesNotMatch(header, /"(?:extensions|extras|uri)"\s*:/)
    assert.equal(JSON.parse(header).buffers.length, 1)
    assert.ok(p.files[p.entry].length)
    assert.equal(view(p).files, undefined)
    const zip = unzipSync(await ws.exportFile(p.id, 'zip'))
    assert.deepEqual(Object.keys(zip), Object.keys(p.files))
  }
})
test('renaming a draft survives a restart and preserves the conversation and version', async () => {
  const ws = await new Workspace('rename-draft').init()
  const session = { catalog: new Map() }
  const { id } = await ws.create('Untitled')
  const messages = [{ role: 'you', text: 'Keep this conversation' }]
  await ws.modify(id, 0, (p) => ({ ...p, messages }))
  await ws.renameProject(id, '  Fan rotor  ', session)
  assert.equal((await ws.open(id, session)).title, 'Fan rotor')
  const restarted = await new Workspace('rename-draft').init()
  assert.equal(restarted.drafts.get(id).title, 'Fan rotor')
  const opened = await restarted.open(id, session)
  assert.equal(opened.title, 'Fan rotor')
  assert.equal(opened.version, 1)
  assert.deepEqual(opened.messages, messages)
})

test('a cloud rename is account-local and needs no download, build, or draft', async (t) => {
  const cloud = { id: 'cloud-id', title: 'Untitled', source: 'personal' }
  const session = { catalog: new Map([[cloud.id, cloud]]) }
  const ws = await new Workspace('rename-cloud').init()
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'))
  await ws.renameProject(cloud.id, 'Fan rotor', session)
  assert.equal(cloud.title, 'Untitled')
  assert.equal(ws.named(cloud).title, 'Fan rotor')
  assert.equal(ws.drafts.size, 0)
  assert.equal(ws.cache.size, 0)
  const restarted = await new Workspace('rename-cloud').init()
  assert.equal(restarted.named(cloud).title, 'Fan rotor')
  const other = await new Workspace('rename-other').init()
  assert.equal(other.named(cloud).title, 'Untitled')
  assert.equal(fetch.mock.callCount(), 0)
})

test('renaming validates the target and name, and leaves shared sample data alone', async () => {
  const ws = await new Workspace('rename-sample').init()
  const session = { catalog: new Map() }
  const { id, title } = samples[0]
  await assert.rejects(ws.renameProject('../unknown', 'Fan', session), /Select a project/)
  for (const name of ['', '  ', 'a'.repeat(97), 'two\nlines', null])
    await assert.rejects(ws.renameProject(id, name, session), /project name/)
  await ws.renameProject(id, 'Gear assembly', session)
  assert.equal((await ws.open(id, session)).title, 'Gear assembly')
  assert.equal(samples[0].title, title)
})

test('untrusted paths and out-of-project imports are rejected', () => {
  for (const name of [
    '../leak',
    '/root',
    'a/../../main.kcl',
    'a\\file',
    'a//file',
    'a/.',
    'C:/bad',
  ]) {
    assert.throws(() => checkFiles({ [name]: Buffer.from('abc') }))
  }
  assert.throws(() => checkFiles({ 'main.kcl': Buffer.from('import "../other.kcl" as other') }))
  assert.doesNotThrow(() =>
    checkFiles({ 'main.kcl': Buffer.from('import "part/axle.kcl" as axle') }),
  )
})
test('a failed or stale turn cannot replace a model, and undo resets the conversation', async () => {
  const ws = await new Workspace('one').init()
  const p = await ws.open(samples[0].id, { catalog: new Map() })
  await assert.rejects(
    ws.modify(p.id, 0, () => {
      throw Error('render error')
    }),
    /render error/,
  )
  assert.equal(ws.cache.get(p.id), p)
  await ws.modify(p.id, 0, (old) => ({
    ...old,
    conv: 'test',
    edited: true,
    glb: Buffer.from('different'),
    revisions: [{ files: old.files, entry: old.entry, glb: old.glb, edited: false }],
  }))
  await assert.rejects(
    ws.modify(p.id, 0, () => {}),
    /changed/,
  )
  const fresh = await ws.undo(p.id, 1)
  assert.equal(fresh.version, 2)
  assert.equal(ws.cache.get(p.id).glb, p.glb)
  assert.equal(ws.cache.get(p.id).conv, undefined)
  const restored = await new Workspace('one').init()
  assert.equal((await restored.open(p.id, { catalog: new Map() })).version, 2)
  assert.equal((await new Workspace('other').init()).drafts.size, 0)
})
test('a second prompt cannot race the active prompt in the same project', async () => {
  const ws = await new Workspace('two').init()
  const p = await ws.create('local part')
  let finish
  const turn = ws.modify(
    p.id,
    0,
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ ...p })
      }),
  )
  await assert.rejects(ws.undo(p.id, 0), /busy/)
  finish()
  await turn
  assert.equal(ws.locks.size, 0)
})
test('OAuth uses a fresh PKCE challenge and denies mismatched, expired or reused state', async (t) => {
  const auth = oauthFor('http://127.0.0.1:1982')
  const s = { token: 'unchanged' }
  const url = new URL(auth.begin(s, 'test'))
  assert.equal(url.origin, 'https://api.zoo.dev')
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:1982/callback')
  assert.equal(url.searchParams.get('scope'), 'user:read projects:read modeling')
  assert.equal(url.searchParams.get('code_challenge'), digest(s.auth.verifier))
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  await assert.rejects(auth.exchange(s, new URLSearchParams({ state: 'mismatched' })), /expired/)
  s.auth.expires = 0
  await assert.rejects(auth.exchange(s, url.searchParams), /expired/)
  const next = new URL(auth.begin(s, 'test'))
  assert.notEqual(next.searchParams.get('state'), url.searchParams.get('state'))
  next.searchParams.set('code', 'sample')
  t.mock.method(globalThis, 'fetch', async (u, { body }) => {
    assert.equal(u, 'https://api.zoo.dev/oauth2/token')
    assert.equal(digest(body.get('code_verifier')), next.searchParams.get('code_challenge'))
    return Response.json({ access_token: 'mocked' })
  })
  assert.equal(await auth.exchange(s, next.searchParams), 'mocked')
  await assert.rejects(auth.exchange(s, next.searchParams), /expired/)
  assert.equal(s.token, 'unchanged')
})

test('a highlighted cloud project uses its saved thumbnail without a model build', async (t) => {
  const id = '00000000-0000-4000-8000-000000000001'
  const ws = await new Workspace('preview').init()
  const session = { token: 'test', catalog: new Map([[id, { id, title: 'Example' }]]) }
  const mock = t.mock.method(globalThis, 'fetch', async (url, req) => {
    assert.equal(url, 'https://api.zoo.dev/user/projects/' + id + '/thumbnail')
    assert.equal(req.headers.Authorization, 'Bearer test')
    return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/png' } })
  })
  const thumbnail = await ws.preview(id, session, new AbortController().signal)
  assert.equal(thumbnail.type, 'image/png')
  assert.deepEqual([...thumbnail.data], [1, 2, 3])
  assert.equal(ws.cache.size, 0)
  assert.equal(ws.drafts.size, 0)
  await assert.rejects(ws.preview('unknown', session), /library/)
  ws.cache.set(id, { glb: Buffer.from('cached') })
  assert.equal(await ws.preview(id, session), null)
  ws.cache.clear()
  ws.drafts.set(id, { id })
  assert.equal(await ws.preview(id, session), null)
  assert.equal(mock.mock.callCount(), 1)
})

test('missing thumbnails request a live preview, but access and service errors do not', async (t) => {
  const id = '00000000-0000-4000-8000-000000000002'
  const ws = await new Workspace('missing-preview').init()
  const session = { token: 'test', catalog: new Map([[id, { id, title: 'Example' }]]) }
  const thumbnails = [
    new Response(null, { status: 404 }),
    new Response(null, { status: 410 }),
    new Response(null, { status: 204 }),
    new Response('unusable', { headers: { 'Content-Type': 'text/plain' } }),
    new Response(null, { status: 403 }),
    new Response(null, { status: 429 }),
    new Response(null, { status: 503 }),
  ]
  t.mock.method(globalThis, 'fetch', async () => thumbnails.shift())
  for (let i = 0; i < 4; i++) assert.equal(await ws.preview(id, session), null)
  for (const status of [403, 429, 503]) {
    await assert.rejects(ws.preview(id, session), new RegExp(String(status)))
  }
  assert.equal(ws.cache.size, 0)
  assert.equal(ws.drafts.size, 0)
})

test('moving off a cloud project cancels its download before rendering', async (t) => {
  const id = '00000000-0000-4000-8000-000000000003'
  const ws = await new Workspace('cancel-preview').init()
  const session = { token: 'test', catalog: new Map([[id, { id, entry: 'main.kcl' }]]) }
  const controller = new AbortController()
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    assert.match(url, /\/download\?format=zip$/)
    controller.abort()
    assert.equal(signal.aborted, true)
    signal.throwIfAborted()
  })
  await assert.rejects(ws.open(id, session, controller.signal), { name: 'AbortError' })
  assert.equal(ws.cache.has(id), false)
})

test('retrocad reuses a matching older registration and prefers the new name', async (t) => {
  const origin = 'http://127.0.0.1:1982'
  const auth = oauthFor(origin)
  const session = { token: 'test' }
  const old = {
    name: 'Phosphor Local',
    mode: 'development',
    is_active: true,
    grant_types: ['authorization_code'],
    redirect_uris: [origin + '/callback'],
    client_id: 'old',
  }
  const items = [old]
  const requests = t.mock.method(globalThis, 'fetch', async (_url, req) => {
    assert.equal(req.method, undefined)
    return Response.json({ items })
  })
  for (const key of ['RETROCAD_CLIENT_ID', 'KITTYCAD_RETRO_CLIENT_ID', 'PHOSPHOR_CLIENT_ID']) {
    const saved = process.env[key]
    delete process.env[key]
    if (saved !== undefined)
      t.after(() => {
        process.env[key] = saved
      })
  }
  assert.equal(await auth.register(session), 'old')
  items.push({ ...old, name: 'KittyCAD Retro', client_id: 'retro' })
  assert.equal(await auth.register(session), 'retro')
  items.push({ ...old, name: 'KittyCAD', client_id: 'new' })
  assert.equal(await auth.lookup(session), 'new')
  items.push({ ...old, name: 'retrocad', client_id: 'current' })
  assert.equal(await auth.lookup(session), 'current')
  assert.equal(requests.mock.callCount(), 4)
})
