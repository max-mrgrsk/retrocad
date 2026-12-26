# Running retrocad locally

[Back to retrocad](../README.md)

## Connect your own Zoo account

A fresh session starts with the three Aquarium samples. Use the Zoo CLI's `zoo auth login`, then type `/cli` in retrocad. If you have set `ZOO_API_TOKEN` in the server environment, it takes precedence over the CLI login. The server uses the token in memory and gives the browser a local session cookie. Keep credentials out of the repo.

Use `/logout` to disconnect the browser. The Zoo CLI stays signed in. If the server restarts while you have a CLI project open, retrocad can reconnect to the same account for previews. It never automatically resends a chat or edit.

### Experimental browser sign-in

`/login` uses OAuth authorization code with PKCE. The callback is `http://127.0.0.1:1982/callback`. Set `RETROCAD_CLIENT_ID` to use your own public client ID. Otherwise, connect with `/cli` first so retrocad can look up an existing development app. If you opt in with `/register`, it creates a personal Zoo development app called retrocad. You still approve access at Zoo. This app registration is for its owner. Browser authorization and third-party chat access still need live verification.

## Files and exports

The local workspace keeps separate drafts and project titles per account. Set `RETROCAD_DATA` to store them elsewhere. Keep that folder outside Git. A star marks a modified project. A draft stays independent if the cloud version changes. Use `/export zip` to save a portable copy.

Up to five undo steps are kept per open project until a server restart. Archives are limited to 32 MB and 600 supported files. Projects need a KCL entry file with relative imports inside the project.

Live previews use the published KCL runtime and Zoo's modeling API to request a visual mesh. The browser renders GLB geometry with Three.js. The bundled GLBs contain just the sample scenes and meshes. STEP and STL exports use `RETROCAD_ZOO_CLI`, then `.local/bin/zoo` if present, then the system CLI. Authentication uses the system CLI.

## Development

```sh
npm run check
npm test
npm run build
```

The tests use temporary workspaces and mock OAuth. Start the server with `npm start` after making changes. Set `PORT` to change the local port. An OAuth registration must match the new callback exactly.
