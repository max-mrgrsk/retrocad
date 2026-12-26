import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { cliToken, profile, projects, nonce } from './zoo.mjs'
import { Workspace, samples, view } from './workspace.mjs'
import { oauthFor } from './login.mjs'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const port = Number(process.env.PORT || 1982)
const origin = 'http://127.0.0.1:' + port
const oauth = oauthFor(origin)
const sessions = new Map(),
  workspaces = new Map()
async function connect(s, token, method) {
  const who = token ? await profile(token) : null
  const key = who?.id || 'guest'
  if (!workspaces.has(key)) workspaces.set(key, new Workspace(key).init())
  const space = await workspaces.get(key)
  Object.assign(s, { who, space, method, token, catalog: new Map() })
}
async function fromCli(s) {
  await connect(s, await cliToken(), 'Zoo CLI')
}
async function catalog(s, scope) {
  if (s.token) {
    const cloud = await projects(s.token, scope)
    for (const p of cloud) s.catalog.set(p.id, p)
    return cloud.map((p) => s.space.named(p))
  }
  return []
}
async function data(req) {
  let text = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    text += chunk
    if (text.length > 64000) throw Error('Request too large.')
  }
  return JSON.parse(text || '{}')
}
const assets = new Map()
for (const [route, type, file] of [
  ['/app.js', 'text/javascript', '.local/app.js'],
  ['/', 'text/html', 'public/index.html'],
  ['/style.css', 'text/css', 'public/style.css'],
  ['/icon.svg', 'image/svg+xml', 'public/icon.svg'],
  [
    '/mono.woff2',
    'font/woff2',
    'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2',
  ],
])
  assets.set(route, [type, await readFile(file)])
function errorText(e) {
  if (e.name === 'AbortError') return 'Cancelled.'
  return e.message?.slice(0, 320) || 'Something went wrong. Try /ls.'
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; connect-src 'self' blob: data:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  )
  const send = (buf, type = 'application/json', code = 200) => {
    res.writeHead(code, { 'Content-Type': type })
    res.end(buf)
  }
  const json = (obj, code) => send(JSON.stringify(obj), 'application/json', code)
  const controller = new AbortController()
  const { signal } = controller
  res.on('close', () => {
    if (!res.writableEnded) controller.abort()
  })
  try {
    if (req.headers.host !== origin.slice(7)) return json({ error: 'Invalid host' }, 403)
    const { pathname, searchParams } = new URL(req.url, origin)
    const cookie = req.headers.cookie?.match(/(?:^|; )retrocad=([\w-]+)/)?.[1]
    let s = sessions.get(cookie)
    if (req.method === 'GET' && assets.has(pathname)) {
      if (!s && pathname === '/') {
        const key = nonce()
        s = { last: Date.now() }
        sessions.set(key, s)
        res.setHeader('Set-Cookie', 'retrocad=' + key + '; Path=/; HttpOnly; SameSite=Lax')
      }
      const [type, buf] = assets.get(pathname)
      return send(buf, type)
    }
    if (!s) return json({ code: 'session_ended', error: 'Session ended. Reload retrocad.' }, 403)
    s.last = Date.now()
    if (req.method === 'GET' && pathname === '/callback') {
      try {
        await connect(s, await oauth.exchange(s, searchParams), 'Zoo OAuth')
        s.notice = 'Signed in through Zoo.'
      } catch (e) {
        s.notice = errorText(e)
      }
      res.writeHead(303, { Location: '/' })
      return res.end()
    }
    if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-retrocad'] !== '1')
      return json({ error: 'Invalid origin' }, 403)
    const b = await data(req)
    if (pathname === '/api/init') {
      if (!s.space) {
        // Fresh sessions start with Aquarium. Only resume a previously connected CLI tab.
        s.ready ??=
          b.resumeCli === true
            ? fromCli(s).catch(async (e) => {
                await connect(s, null, 'Offline')
                s.notice = errorText(e)
              })
            : connect(s, null, 'Offline')
        await s.ready
      }
      const notice = s.notice
      delete s.notice
      return json({
        samples: samples.map((p) => s.space.named(p)),
        drafts: [...s.space.drafts.values()],
        who: s.who,
        method: s.method,
        notice,
      })
    }
    if (!s.space) throw Error('Reload retrocad to reconnect.')
    const { space, token } = s
    switch (pathname) {
      case '/api/cli':
        await fromCli(s)
        return json({ ok: true })
      case '/api/logout':
        await connect(s, null, 'Offline')
        delete s.auth
        s.notice = 'Disconnected from Zoo in this browser. Use /cli to reconnect.'
        return json({ ok: true })
      case '/api/login': {
        const id =
          b.confirm === 'register retrocad' ? await oauth.register(s) : await oauth.lookup(s)
        return json(id ? { url: oauth.begin(s, id) } : { needRegistration: true })
      }
      case '/api/list':
        return json(await catalog(s, b.scope === 'organization' ? 'organization' : 'personal'))
      case '/api/new': {
        const title = String(b.title || '').trim()
        if (!title || title.length > 96) throw Error('Use /new and a short project name.')
        return json(view(await space.create(title)))
      }
      case '/api/rename':
        return json(await space.renameProject(b.id, b.title, s))
      case '/api/preview': {
        const image = await space.preview(b.id, s, signal)
        if (!image) return json({ live: true })
        return send(image.data, image.type)
      }
      case '/api/open':
        return json(view(await space.open(b.id, s, signal)))
      case '/api/undo':
        return json(await space.undo(b.id, b.version))
      case '/api/export':
        return send(
          await space.exportFile(b.id, b.format, token, signal),
          'application/octet-stream',
        )
      case '/api/chat': {
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' })
        const emit = (item) => {
          if (!signal.aborted) res.write(JSON.stringify(item) + '\n')
        }
        try {
          emit({ project: await space.chat(b, token, signal, emit) })
        } catch (e) {
          emit({ error: errorText(e) })
        }
        return res.end()
      }
      default:
        return json({ error: 'Not found' }, 404)
    }
  } catch (e) {
    if (!res.headersSent) json({ error: errorText(e) }, 400)
    else res.end()
  }
})
setInterval(() => {
  for (const [key, s] of sessions) if (Date.now() - s.last > 86400000) sessions.delete(key)
}, 3600000).unref()
server.listen(port, '127.0.0.1', () => console.log('retrocad ready at ' + origin))
