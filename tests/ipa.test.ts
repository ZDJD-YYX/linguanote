import { describe, expect, it, vi } from 'vitest'
import { formatIpa, formatLegacyIpa, ipaKey, ipaLetter, lookupIpa, lookupIpaMany } from '../src/utils/ipa'

describe('ipaKey', () => {
  it('normalizes width, case and whitespace', () => {
    expect(ipaKey('  ＢＡＴＨ ')).toBe('bath')
    expect(ipaKey('Bath')).toBe('bath')
  })
})

describe('ipaLetter', () => {
  it('returns a-z letters and falls back to _', () => {
    expect(ipaLetter('bath')).toBe('b')
    expect(ipaLetter('食べる')).toBe('_')
    expect(ipaLetter("'bout")).toBe('_')
  })
})

describe('formatIpa', () => {
  it('formats both, single and empty variants', () => {
    expect(formatIpa(['/bɑːθ/', '/bæθ/'])).toBe('英 /bɑːθ/ · 美 /bæθ/')
    expect(formatIpa(['/bɑːθ/', null])).toBe('英 /bɑːθ/')
    expect(formatIpa([null, '/bæθ/'])).toBe('美 /bæθ/')
    expect(formatIpa(null)).toBe('')
  })
})

describe('formatLegacyIpa', () => {
  it('wraps bare phonetic strings and fixes the Cyrillic schwa', () => {
    expect(formatLegacyIpa('bɑːθ')).toBe('/bɑːθ/')
    expect(formatLegacyIpa('/bɑːθ/')).toBe('/bɑːθ/')
    expect(formatLegacyIpa('ðә')).toBe('/ðə/')
  })
})

describe('lookupIpa', () => {
  it('loads a chunk once and caches it', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ bath: ['/bɑːθ/', '/bæθ/'] })
    }))
    vi.stubGlobal('fetch', fetchMock)

    const first = await lookupIpa('Bath')
    const second = await lookupIpa('bath')
    expect(first).toEqual(['/bɑːθ/', '/bæθ/'])
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/data/ipa/en/b.json')

    vi.unstubAllGlobals()
  })

  it('looks up many words and skips missing entries', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ learn: ['/lˈɜːn/', '/ˈɫɝn/'], start: ['/stˈɑːt/', null] })
      }))
    )

    const result = await lookupIpaMany(['learn', 'start', 'missing'])
    expect(result.get('learn')?.[1]).toBe('/ˈɫɝn/')
    expect(result.get('start')?.[0]).toBe('/stˈɑːt/')
    expect(result.has('missing')).toBe(false)

    vi.unstubAllGlobals()
  })
})
