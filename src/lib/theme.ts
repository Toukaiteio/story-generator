export type ThemePreference = 'system' | 'light' | 'dark'

const DARK_QUERY = '(prefers-color-scheme: dark)'
const THEME_COLORS = { light: '#F2F2F7', dark: '#131316' } as const

let preference: ThemePreference = 'system'
let media: MediaQueryList | null = null
let listening = false

function prefersDark() {
  if (preference === 'dark') return true
  if (preference === 'light') return false
  return Boolean(media?.matches)
}

function applyResolved() {
  const dark = prefersDark()
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  root.dataset.theme = dark ? 'dark' : 'light'
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) meta.content = dark ? THEME_COLORS.dark : THEME_COLORS.light
}

export function normalizeThemePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function applyTheme(next: ThemePreference) {
  preference = next
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  if (!media && typeof window.matchMedia === 'function') {
    media = window.matchMedia(DARK_QUERY)
  }
  if (!listening && media) {
    media.addEventListener('change', () => {
      if (preference === 'system') applyResolved()
    })
    listening = true
  }
  applyResolved()
}
