import { once } from 'node:events'
import { zstdDecompressSync } from 'node:zlib'
import { WebSocket } from 'ws'
import { encode, decode } from '@msgpack/msgpack'

const maxPayload = 128 * 1024 * 1024

// The engine sends JSON command responses and zstd-compressed MessagePack exports.
// Rust's Wasm bridge expects MessagePack with a string request ID in both cases.
export function response(data, binary) {
  if (!binary) return JSON.parse(data.toString())
  if (data.readUInt32LE(0) === 0xfd2fb528)
    data = zstdDecompressSync(data, { maxOutputLength: maxPayload })
  const msg = decode(data)
  if (msg.request_id instanceof Uint8Array) {
    if (msg.request_id.length !== 16) throw Error('Invalid request ID.')
    msg.request_id = Buffer.from(msg.request_id)
      .toString('hex')
      .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
  }
  return msg
}

export function engineBridge(socket) {
  const pending = new Map()
  let failure
  const stop = (error) => {
    failure ??= error
    for (const request of pending.values()) request.reject(failure)
    pending.clear()
  }
  socket.on('error', () => stop(Error('Could not reach the Zoo modeling engine.')))
  socket.on('close', () => stop(Error('Zoo closed the modeling session. Please try again.')))
  socket.on('message', (data, binary) => {
    try {
      const msg = response(data, binary)
      const request = pending.get(msg.request_id)
      if (request) {
        if (msg.success) request.resolve(encode(msg))
        else request.reject(JSON.stringify(msg))
        pending.delete(msg.request_id)
      } else if (msg.success === false) {
        stop(Error(msg.errors?.[0]?.message || 'Zoo rejected a modeling command.'))
      }
    } catch {
      stop(Error('Could not read the Zoo modeling response.'))
    }
  })
  return {
    geometryOnly: true,
    async startNewSession() {},
    fireModelingCommandFromWasm(_id, _range, command) {
      if (!failure) socket.send(command)
    },
    async sendModelingCommandFromWasm(id, _range, command) {
      if (failure) throw failure
      const request = Promise.withResolvers()
      pending.set(id, request)
      socket.send(command)
      return request.promise
    },
  }
}

export async function withEngine(token, run) {
  const socket = new WebSocket(
    'wss://api.zoo.dev/ws/modeling/commands?geometry_only=true&webrtc=false',
    {
      headers: { Authorization: 'Bearer ' + token },
      handshakeTimeout: 20000,
      maxPayload,
    },
  )
  const engine = engineBridge(socket)
  const heartbeat = setInterval(() => {
    if (socket.readyState === WebSocket.OPEN) socket.send('{"type":"ping"}')
  }, 4000)
  try {
    await once(socket, 'open')
    return await run(engine)
  } finally {
    clearInterval(heartbeat)
    socket.close()
  }
}
