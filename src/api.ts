export class ServerOffline extends Error {
  constructor() {
    super('Cannot reach the local retrocad server. Start it with npm start.')
  }
}

class SessionEnded extends Error {}

async function localFetch(path: string, options: RequestInit) {
  try {
    return await fetch(path, options)
  } catch (error) {
    options.signal?.throwIfAborted()
    if (error instanceof TypeError) throw new ServerOffline()
    throw error
  }
}

export async function request(action: string, body: object = {}, signal?: AbortSignal) {
  const r = await localFetch('/api/' + action, {
    method: 'POST',
    headers: { 'X-RetroCAD': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!r.ok) {
    const { error, code } = await r.json()
    if (code === 'session_ended') throw new SessionEnded(error)
    throw Error(error || 'Connection failed.')
  }
  return r
}

export async function api<T>(action: string, body: object = {}, signal?: AbortSignal): Promise<T> {
  return (await request(action, body, signal)).json()
}

// A restart drops the local cookie's session and its project catalog. Restore
// both together, even if the user moves to another row during the handshake.
async function reconnect(account: string, scope: string) {
  const response = await localFetch('/', { cache: 'no-store' })
  await response.body?.cancel()
  if (!response.ok) throw Error('Reload retrocad to reconnect.')
  const restored = await api<{ method: string; who: { id: string } | null }>('init', {
    resumeCli: true,
  })
  if (restored.method !== 'Zoo CLI' || restored.who?.id !== account)
    throw Error('Zoo account changed or signed out. Reload retrocad.')
  await api('list', { scope })
}

let connecting: Promise<void> | undefined

// Only retry read-only project requests, never chat, edits or exports.
export async function readProject(
  action: 'preview' | 'open',
  id: string,
  signal: AbortSignal,
  cliAccount: string | undefined,
  scope: string,
) {
  if (connecting) await connecting
  signal.throwIfAborted()
  try {
    return await request(action, { id }, signal)
  } catch (error) {
    if (!(error instanceof SessionEnded) || !cliAccount) throw error
    signal.throwIfAborted()
    connecting ??= reconnect(cliAccount, scope).finally(() => {
      connecting = undefined
    })
    await connecting
    signal.throwIfAborted()
    return request(action, { id }, signal)
  }
}
