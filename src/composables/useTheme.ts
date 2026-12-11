import { readonly, ref } from 'vue'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'linguanote.theme'
const theme = ref<Theme>('light')

export const themeState = readonly(theme)

function readSaved(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

function systemTheme(): Theme {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function applyTheme(value: Theme, persist: boolean): void {
  theme.value = value
  document.documentElement.dataset.theme = value
  document.documentElement.style.colorScheme = value
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', value === 'dark' ? '#15181B' : '#FAF7F1')
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, value)
    } catch {
      // persistence is best-effort
    }
  }
}

export function initTheme(): void {
  const saved = readSaved()
  const dataset = document.documentElement.dataset.theme
  const initial: Theme =
    saved ?? (dataset === 'dark' || dataset === 'light' ? dataset : systemTheme())
  applyTheme(initial, false)

  if (!saved) {
    try {
      const media = window.matchMedia('(prefers-color-scheme: dark)')
      media.addEventListener('change', (event) => {
        if (!readSaved()) applyTheme(event.matches ? 'dark' : 'light', false)
      })
    } catch {
      // ignore unsupported matchMedia
    }
  }
}

function reducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export function toggleTheme(): void {
  const apply = () => applyTheme(theme.value === 'dark' ? 'light' : 'dark', true)
  const doc = document as Document & { startViewTransition?: (callback: () => void) => void }
  if (doc.startViewTransition && !reducedMotion()) {
    doc.startViewTransition(apply)
    return
  }
  apply()
}
