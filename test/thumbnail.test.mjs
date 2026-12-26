import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shadePreview } from '../src/thumbnail.ts'

function row(values) {
  const data = new Uint8ClampedArray(values.flatMap((v) => [v, v, v, 255]))
  const bounds = shadePreview(data, values.length)
  return { data, bounds, green: data.filter((_, n) => n % 4 === 1) }
}

test('a saved preview keeps its full gradient and trims only the background', () => {
  const ramp = Array.from({ length: 400 }, (_, i) => 50 + Math.floor(i / 2))
  const { bounds, data, green } = row([30, ...ramp, 30])
  assert.deepEqual(bounds, { left: 1, top: 0, width: ramp.length, height: 1 })
  assert.equal(data[3], 0)
  assert.equal(data.at(-1), 0)
  assert.ok(new Set(green).size > 100)
  for (let i = 1; i < ramp.length; i++) assert.ok(green[i] <= green[i + 1])
})

test('thin black lines glow green and even surfaces have no dot pattern', () => {
  const { data, green } = row([30, 180, 180, 180, 0, 180, 180, 180, 30])
  assert.ok(green[4] > green[3])
  assert.ok(green[4] > data[4 * 4])
  assert.equal(new Set(green.slice(1, 4)).size, 1)
  assert.deepEqual(green.slice(1, 4), green.slice(5, 8))
})

test('soft silhouette pixels keep their original transparency', () => {
  const data = new Uint8ClampedArray([0, 0, 0, 0, 155, 155, 155, 63, 155, 155, 155, 255])
  shadePreview(data, 3)
  assert.equal(data[7], 63)
  assert.equal(data[11], 255)
})
