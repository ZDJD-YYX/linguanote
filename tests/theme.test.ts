import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, string>()
const meta = { setAttribute: vi.fn() }
const docEl = {
  dataset: {} as Record<string, string>,
  style: {} as Record<string, string>
}

beforeEach(() => {
  store.clear()
  meta.setAttribute.mockClear()
  docEl.dataset = {}
  docEl.style = {}
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function installGlobals() {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key)
  })
  vi.stubGlobal('document', {
    documentElement: docEl,
    querySelector: () => meta
  })
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false, addEventListener: vi.fn() })
  })
}

async function loadTheme() {
  vi.resetModules()
  return import('../src/composables/useTheme')
}

describe('theme preference', () => {
  it('follows the system by default and toggles with persistence', async () => {
    const { initTheme, themeState, toggleTheme } = await loadTheme()
    installGlobals()
    initTheme()
    expect(themeState.value).toBe('light')
    expect(docEl.dataset.theme).toBe('light')
    expect(meta.setAttribute).toHaveBeenLastCalledWith('content', '#FAF7F1')

    toggleTheme()
    expect(themeState.value).toBe('dark')
    expect(docEl.dataset.theme).toBe('dark')
    expect(store.get('linguanote.theme')).toBe('dark')
    expect(meta.setAttribute).toHaveBeenLastCalledWith('content', '#15181B')

    toggleTheme()
    expect(themeState.value).toBe('light')
    expect(store.get('linguanote.theme')).toBe('light')
  })

  it('restores a saved choice even when it differs from the system', async () => {
    store.set('linguanote.theme', 'dark')
    const { initTheme, themeState } = await loadTheme()
    installGlobals()
    initTheme()
    expect(themeState.value).toBe('dark')
    expect(docEl.dataset.theme).toBe('dark')
  })
})
