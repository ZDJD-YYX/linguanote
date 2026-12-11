const PREFIX = 'linguanote.cache.'

interface CacheEntry<T> {
  at: number
  data: T
}

export function readCache<T>(key: string, maxAgeMs = Number.POSITIVE_INFINITY): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (!raw) return null
    const entry = JSON.parse(raw) as CacheEntry<T>
    if (!entry || typeof entry.at !== 'number') return null
    if (Date.now() - entry.at > maxAgeMs) return null
    return entry.data
  } catch {
    return null
  }
}

export function writeCache<T>(key: string, data: T): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), data }))
  } catch {
    // cache is best-effort
  }
}

export function removeCache(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    // ignore
  }
}
