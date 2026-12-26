import { nonce, digest, api } from './zoo.mjs'
const auth = 'https://api.zoo.dev/oauth2'
const label = 'retrocad'
export function oauthFor(origin) {
  const redirect_uri = origin + '/callback'
  const matches = (app, name = label) =>
    app.name === name &&
    app.mode === 'development' &&
    app.is_active &&
    app.grant_types.includes('authorization_code') &&
    app.redirect_uris.includes(redirect_uri)
  return {
    async lookup(session) {
      const configured =
        process.env.RETROCAD_CLIENT_ID ||
        process.env.KITTYCAD_RETRO_CLIENT_ID ||
        process.env.PHOSPHOR_CLIENT_ID
      if (configured) return configured
      if (!session.token) return
      const apps = await (await api(session.token, '/user/oauth2/apps')).json()
      // Reuse an existing registration on Macs set up before the rename.
      const app =
        apps.items.find((a) => matches(a)) ??
        apps.items.find((a) => matches(a, 'KittyCAD')) ??
        apps.items.find((a) => matches(a, 'KittyCAD Retro')) ??
        apps.items.find((a) => matches(a, 'Phosphor Local'))
      return app?.client_id
    },
    async register(session) {
      const existing = await this.lookup(session)
      if (existing) return existing
      if (!session.token) throw Error('Run zoo auth login in Terminal first, then /cli.')
      const r = await fetch('https://api.zoo.dev/user/oauth2/apps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.token },
        body: JSON.stringify({
          name: label,
          mode: 'development',
          redirect_uris: [redirect_uri],
          grant_types: ['authorization_code'],
        }),
      })
      if (!r.ok)
        throw Error(
          'Zoo declined the development app registration (' +
            r.status +
            '). Your existing session is unchanged.',
        )
      const app = await r.json()
      if (!matches(app)) throw Error('Check the retrocad registration on Zoo.')
      return app.client_id
    },
    begin(session, client_id) {
      if (!client_id) throw Error('Browser login needs a personal Zoo client ID.')
      const state = nonce(),
        verifier = nonce()
      session.auth = { state, client_id, verifier, expires: Date.now() + 600000 }
      return (
        auth +
        '/authorize?' +
        new URLSearchParams({
          response_type: 'code',
          client_id,
          redirect_uri,
          scope: 'user:read projects:read modeling',
          code_challenge: digest(verifier),
          code_challenge_method: 'S256',
          state,
        })
      )
    },
    async exchange(session, query) {
      const flow = session.auth
      if (!flow || flow.state !== query.get('state') || flow.expires < Date.now())
        throw Error('Sign-in link expired. Run /login again.')
      delete session.auth
      if (!query.get('code')) throw Error('Sign-in cancelled. Your previous session is unchanged.')
      const r = await fetch(auth + '/token', {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: query.get('code'),
          client_id: flow.client_id,
          redirect_uri,
          code_verifier: flow.verifier,
        }),
        signal: AbortSignal.timeout(20000),
      })
      if (!r.ok) throw Error('Zoo could not finish sign-in (' + r.status + '). Try /cli.')
      const data = await r.json()
      if (!data.access_token) throw Error('No session returned from Zoo.')
      return data.access_token
    },
  }
}
