import assert from 'node:assert/strict'
import test from 'node:test'
import { readProject, request, ServerOffline } from '../src/api.ts'

const expired = () =>
  Response.json({ code: 'session_ended', error: 'Session ended.' }, { status: 403 })

test('a stale preview restores the CLI session and catalog once, even when selection moves', async (t) => {
  const first = new AbortController()
  const second = new AbortController()
  const started = Promise.withResolvers()
  const ready = Promise.withResolvers()
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const body = JSON.parse(opts.body ?? '{}')
    calls.push([url, body.id ?? body.scope])
    if (url === '/api/preview' && body.id === 'first') return expired()
    if (url === '/api/list') return Response.json([{ id: 'second' }])
    if (url === '/api/init') {
      assert.equal(body.resumeCli, true)
      started.resolve()
      await ready.promise
      return Response.json({ method: 'Zoo CLI', who: { id: 'me' } })
    }
    return new Response('ok')
  })
  const old = readProject('preview', 'first', first.signal, 'me', 'personal')
  await started.promise
  first.abort()
  const active = readProject('preview', 'second', second.signal, 'me', 'personal')
  ready.resolve()
  await assert.rejects(old, { name: 'AbortError' })
  assert.equal(await (await active).text(), 'ok')
  assert.deepEqual(calls, [
    ['/api/preview', 'first'],
    ['/', undefined],
    ['/api/init', undefined],
    ['/api/list', 'personal'],
    ['/api/preview', 'second'],
  ])
})

test('a local outage is distinct from a cancelled request and a Zoo error', async (t) => {
  const c = new AbortController()
  const mock = t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Failed to fetch')
  })
  const preview = () => readProject('preview', 'second', c.signal, 'me', 'personal')
  await assert.rejects(preview, ServerOffline)
  mock.mock.mockImplementation(async () =>
    Response.json({ error: 'Zoo unavailable' }, { status: 400 }),
  )
  await assert.rejects(preview, /Zoo unavailable/)
  c.abort()
  await assert.rejects(preview, { name: 'AbortError' })
  assert.equal(mock.mock.callCount(), 2)
})

test('no automatic replay of chat, OAuth, or a request for a different CLI account', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/') return new Response('ok')
    if (url === '/api/init') return Response.json({ method: 'Zoo CLI', who: { id: 'different' } })
    return expired()
  })
  const signal = new AbortController().signal
  await assert.rejects(request('chat', { text: 'edit' }), /Session ended/)
  await assert.rejects(readProject('open', 'a', signal, undefined, 'personal'), /Session ended/)
  assert.equal(mock.mock.callCount(), 2)
  await assert.rejects(readProject('open', 'a', signal, 'me', 'personal'), /account changed/)
  assert.equal(mock.mock.callCount(), 5)
})
