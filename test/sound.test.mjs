import assert from 'node:assert/strict'
import { test } from 'node:test'
import { synthesize, TerminalSound } from '../src/sound.ts'

test('both sound sets have short, distinct cues with quiet edges and mixing headroom', () => {
  for (const rate of [44100, 48000]) {
    for (const cue of ['key', 'move', 'accept', 'back', 'ready', 'error']) {
      const retro = synthesize('retro', cue, rate)
      const neon = synthesize('neon', cue, rate)
      assert.notDeepEqual(retro, neon)
      for (const samples of [retro, neon]) {
        assert.ok(samples.length < rate / 2)
        const peak = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0)
        assert.ok(peak > 0.01 && peak < 0.2)
        assert.equal(samples[0], 0)
        assert.ok(Math.abs(samples.at(-1)) < 0.0001)
      }
    }
  }
})

test('previewing a style changes the next sound, and mute survives reloads', (t) => {
  const played = []
  const storage = new Map()
  function install(name, value) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original)
      else delete globalThis[name]
    })
  }
  install('document', { hidden: false })
  install('localStorage', {
    getItem: (key) => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
  })
  install(
    'AudioContext',
    class {
      sampleRate = 48000
      createBuffer() {
        return {
          copyToChannel(samples) {
            this.samples = samples
          },
        }
      }
      createBufferSource() {
        return {
          connect() {},
          start() {
            played.push(this.buffer.samples)
          },
        }
      }
      async close() {}
    },
  )
  const sound = new TerminalSound()
  sound.play('ready')
  assert.equal(played.length, 0)
  sound.play('accept')
  sound.style = 'neon'
  sound.play('accept')
  sound.style = 'retro'
  sound.play('accept')
  assert.deepEqual(played[0], synthesize('retro', 'accept', 48000))
  assert.deepEqual(played[1], synthesize('neon', 'accept', 48000))
  assert.equal(played[2], played[0])
  sound.setEnabled(false)
  sound.play('accept')
  const restored = new TerminalSound()
  restored.play('accept')
  assert.equal(played.length, 3)
  restored.setEnabled(true)
  restored.play('accept')
  assert.equal(played.length, 4)
})
