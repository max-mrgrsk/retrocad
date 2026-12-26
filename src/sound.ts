import type { ScreenStyle } from './screen'

type Cue = 'key' | 'move' | 'accept' | 'back' | 'ready' | 'error'
type Note = [startMs: number, durationMs: number, hz: number, level: number]

// Retro uses the short, separate notes of a terminal speaker. Neon layers
// a low synth pulse under the higher notes and lets them ring together.
const scores: Record<ScreenStyle, Record<Cue, Note[]>> = {
  retro: {
    key: [
      [0, 15, 290, 0.036],
      [11, 12, 790, 0.015],
    ],
    move: [
      [0, 24, 988, 0.05],
      [22, 32, 659, 0.044],
    ],
    accept: [
      [0, 56, 523, 0.077],
      [50, 56, 659, 0.072],
      [100, 92, 1047, 0.065],
    ],
    back: [
      [0, 50, 784, 0.059],
      [45, 80, 523, 0.055],
    ],
    ready: [
      [0, 60, 784, 0.049],
      [68, 100, 1047, 0.045],
    ],
    error: [
      [0, 80, 247, 0.07],
      [92, 110, 185, 0.063],
    ],
  },
  neon: {
    key: [
      [0, 22, 490, 0.028],
      [0, 31, 1480, 0.014],
    ],
    move: [
      [0, 86, 294, 0.061],
      [3, 70, 880, 0.039],
    ],
    accept: [
      [0, 240, 110, 0.093],
      [0, 145, 440, 0.055],
      [61, 190, 659, 0.058],
      [104, 210, 988, 0.042],
    ],
    back: [
      [0, 112, 659, 0.046],
      [47, 150, 330, 0.049],
      [48, 188, 165, 0.067],
    ],
    ready: [
      [0, 170, 440, 0.045],
      [52, 200, 659, 0.042],
      [65, 216, 880, 0.03],
    ],
    error: [
      [0, 196, 147, 0.079],
      [0, 135, 311, 0.049],
      [86, 140, 220, 0.046],
    ],
  },
}

// Render each cue once at the output device's sample rate.
export function synthesize(style: ScreenStyle, cue: Cue, rate: number) {
  const notes = scores[style][cue]
  const neon = style === 'neon'
  const echoMs = neon && cue !== 'key' ? (cue === 'move' ? 39 : 74) : 0
  const delay = Math.round((echoMs * rate) / 1000)
  const length = Math.max(...notes.map(([start, duration]) => start + duration))
  const samples = new Float32Array(Math.ceil((length * rate) / 1000) + 2 * delay)
  for (const [start, duration, hz, level] of notes) {
    const offset = Math.floor((start * rate) / 1000)
    const count = Math.floor((duration * rate) / 1000)
    let phase = 0
    for (let i = 0; i < count; i++) {
      const t = i / rate
      const fraction = i / count
      const attack = Math.min(1, t / (cue === 'key' ? 0.0007 : 0.002))
      const envelope = attack * (1 - fraction) ** (neon ? 2.4 : 1.35)
      const sweep = neon ? Math.exp(-t * 95) : 0
      phase += (2 * Math.PI * hz * (1 + 0.72 * sweep)) / rate
      // FM glass with a pitch transient, or a softened square wave.
      let wave = neon
        ? Math.sin(phase + (0.25 + 1.4 * sweep) * Math.sin(phase * 2.01))
        : Math.sin(phase) + 0.28 * Math.sin(3 * phase) + 0.13 * Math.sin(5 * phase)
      if (cue === 'key' && !neon) wave = 0.6 * wave + (Math.random() - 0.5)
      const sample = level * wave * envelope
      samples[offset + i] += sample
      if (delay) {
        samples[offset + i + delay] += sample * 0.23
        samples[offset + i + 2 * delay] += sample * 0.08
      }
    }
  }
  return samples
}

const storageKey = 'retrocad.sound'

export class TerminalSound {
  style: ScreenStyle = 'retro'
  enabled = true
  private context?: AudioContext
  private buffers = new Map<string, AudioBuffer>()
  private lastTick = -Infinity

  constructor() {
    try {
      this.enabled =
        (localStorage.getItem(storageKey) ?? localStorage.getItem('kittycad.sound')) !== 'off'
    } catch {
      // Storage is optional.
    }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
    if (!enabled) {
      void this.context?.close().catch(() => {})
      this.context = undefined
      this.buffers.clear()
    }
    try {
      localStorage.setItem(storageKey, enabled ? 'on' : 'off')
      return true
    } catch {
      return false
    }
  }

  play(cue: Cue) {
    if (!this.enabled || document.hidden) return
    if (cue === 'key' || cue === 'move') {
      const now = performance.now()
      if (now - this.lastTick < 42) return
      this.lastTick = now
    }
    try {
      // Start only on user input, never on a background preview or at boot.
      if (!this.context && (cue === 'ready' || cue === 'error')) return
      const context = (this.context ??= new AudioContext({ latencyHint: 'interactive' }))
      if (context.state === 'suspended') void context.resume().catch(() => {})
      const key = this.style + '/' + cue
      let buffer = this.buffers.get(key)
      if (!buffer) {
        const samples = synthesize(this.style, cue, context.sampleRate)
        buffer = context.createBuffer(1, samples.length, context.sampleRate)
        buffer.copyToChannel(samples, 0)
        this.buffers.set(key, buffer)
      }
      const source = context.createBufferSource()
      source.buffer = buffer
      if (cue === 'key') source.playbackRate.value = 0.93 + 0.14 * Math.random()
      source.connect(context.destination)
      source.start()
    } catch {
      // The terminal must still work when audio is unavailable.
    }
  }
}
