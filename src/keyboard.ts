type Keystroke = Pick<KeyboardEvent, 'key' | 'repeat' | 'shiftKey'>

export function terminalTab(state: {
  busy: boolean
  menu: boolean
  ideas: boolean
  model: boolean
}) {
  if (state.busy) return 'stay'
  if (state.menu) return 'complete'
  if (state.ideas) return 'use'
  return state.model ? 'view' : 'stay'
}

// Used only with an empty prompt and a visible concept drawing.
export function ideaAction({ key, repeat, shiftKey }: Keystroke, index: number, size: number) {
  if (shiftKey || !size) return
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return
  if (repeat) return 'ignore'
  return (index + (key === 'ArrowLeft' ? size - 1 : 1)) % size
}

// Only the focused viewport uses these shortcuts. In the terminal, printable
// keys (including spaces, plus and minus) always belong to the draft.
export function viewAction({ key, repeat, shiftKey }: Keystroke) {
  const step = repeat ? 0.45 : 1
  const x = key === 'ArrowRight' ? step : key === 'ArrowLeft' ? -step : 0
  const y = key === 'ArrowDown' ? step : key === 'ArrowUp' ? -step : 0
  if (x || y) return { type: shiftKey ? 'pan' : 'orbit', x, y } as const
  if (key === '+' || key === '=' || key === '-' || key === '_')
    return { type: 'zoom', amount: key === '-' || key === '_' ? -step : step } as const
  if (repeat) return
  switch (key.toLowerCase()) {
    case ' ':
      return { type: 'spin' } as const
    case 'f':
      return { type: 'fit' } as const
    case 'e':
      return { type: 'edges' } as const
  }
}

// Arrow keys wrap, page jumps stop at the ends. Home and End are absolute.
export function listIndex(key: string, index: number, size: number, page: number) {
  if (!size) return
  switch (key) {
    case 'ArrowDown':
      return (index + 1) % size
    case 'ArrowUp':
      return (index + size - 1) % size
    case 'PageDown':
      return Math.min(size - 1, index + page)
    case 'PageUp':
      return Math.max(0, index - page)
    case 'Home':
      return 0
    case 'End':
      return size - 1
  }
}
