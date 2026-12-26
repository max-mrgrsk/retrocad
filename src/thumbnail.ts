export async function thumbnail(blob: Blob, signal: AbortSignal) {
  const bitmap = await createImageBitmap(blob)
  const { width: w, height: h } = bitmap
  const buffer = document.createElement('canvas')
  const context = buffer.getContext('2d')!
  try {
    signal.throwIfAborted()
    if (!w || !h || w * h > 16_000_000) throw Error('Unsupported thumbnail dimensions.')
    buffer.width = w
    buffer.height = h
    context.drawImage(bitmap, 0, 0)
  } finally {
    bitmap.close()
  }
  const pixels = context.getImageData(0, 0, w, h)
  const { left, top, width, height } = shadePreview(pixels.data, w)
  buffer.width = width
  buffer.height = height
  context.putImageData(pixels, -left, -top)
  return buffer
}

// Keep the full resolution and coverage of the original Zoo thumbnail.
export function shadePreview(data: Uint8ClampedArray, w: number) {
  const h = data.length / 4 / w
  const luma = new Uint8ClampedArray(w * h)
  const [red, green, blue, alpha] = data
  let left = w,
    top = h,
    right = -1,
    bottom = -1
  for (let n = 0; n < data.length; n += 4) {
    const difference = Math.max(
      Math.abs(data[n] - red),
      Math.abs(data[n + 1] - green),
      Math.abs(data[n + 2] - blue),
    )
    if (data[n + 3] < 8 || (alpha > 245 && difference < 7)) {
      data[n + 3] = 0
      continue
    }
    const index = n / 4
    luma[index] = 0.25 * data[n] + 0.65 * data[n + 1] + 0.1 * data[n + 2]
    const x = index % w,
      y = Math.floor(index / w)
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  if (right < left) throw Error('Empty thumbnail.')
  // Saved previews already contain dark CAD strokes. Lift those thin lines
  // towards green highlights while keeping broad shadows and gradients.
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const i = y * w + x
      if (!data[i * 4 + 3]) continue
      const nearby = Math.max(
        luma[i - Math.min(2, x)],
        luma[i + Math.min(2, w - x - 1)],
        luma[i - Math.min(2, y) * w],
        luma[i + Math.min(2, h - y - 1) * w],
      )
      const line = Math.min(1, Math.max(0, (nearby - luma[i] - 16) / 110))
      const shade = 0.12 + 0.84 * (luma[i] / 255) ** 2
      const v = shade + (1 - shade) * line
      data[4 * i] = 5 + 158 * v * v
      data[4 * i + 1] = 26 + 229 * v
      data[4 * i + 2] = 4 + 89 * v * v
    }
  }
  return { left, top, width: right - left + 1, height: bottom - top + 1 }
}
