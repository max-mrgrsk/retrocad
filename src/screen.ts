const styles = ['retro', 'neon'] as const
export type ScreenStyle = (typeof styles)[number]
const storageKey = 'retrocad.screenStyle'

export function screenStyle(value: string | null) {
  const name = value?.trim().toLowerCase()
  return styles.find((style) => name === style)
}

export function readStyle(): ScreenStyle {
  try {
    return (
      screenStyle(
        localStorage.getItem(storageKey) ?? localStorage.getItem('kittycad.screenStyle'),
      ) ?? 'retro'
    )
  } catch {
    return 'retro'
  }
}

export function saveStyle(style: ScreenStyle) {
  try {
    localStorage.setItem(storageKey, style)
    return true
  } catch {
    return false
  }
}

export function styleOptions(value: string, saved: ScreenStyle) {
  const match = /^\/style\s+(.*)$/i.exec(value)
  if (!match) return []
  const prefix = match[1].trim().toLowerCase()
  return styles
    .filter((style) => style.startsWith(prefix))
    .map((style) => {
      const description = style === 'retro' ? 'Green CRT' : 'Cyan + violet'
      return ['style ' + style, description + (style === saved ? '  •' : '')]
    })
}

export function previewStyle(command?: string) {
  return styles.find((style) => command === 'style ' + style)
}
