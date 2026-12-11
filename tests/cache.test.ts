import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readCache, removeCache, writeCache } from '../src/utils/cache'

const store = new Map<string, string>()

beforeEach(() => {
  store.clear()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-17T00:00:00Z'))
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key)
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('api cache', () => {
  it('reads a fresh entry and expires it by TTL', () => {
    writeCache('dashboard', { words: 3 })
    expect(readCache('dashboard', 1000)).toEqual({ words: 3 })
    vi.setSystemTime(new Date('2026-11-17T00:00:02Z'))
    expect(readCache('dashboard', 1000)).toBeNull()
  })

  it('can read a stale entry when TTL is omitted', () => {
    writeCache('stats', { reviews: 1 })
    vi.setSystemTime(new Date('2026-11-18T00:00:00Z'))
    expect(readCache('stats')).toEqual({ reviews: 1 })
  })

  it('ignores invalid content and supports removal', () => {
    store.set('linguanote.cache.bad', '{oops')
    expect(readCache('bad')).toBeNull()
    writeCache('gone', 1)
    removeCache('gone')
    expect(readCache('gone')).toBeNull()
  })
})
