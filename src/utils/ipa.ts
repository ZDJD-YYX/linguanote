export type IpaEntry = readonly [uk: string | null, us: string | null]

const chunkCache = new Map<string, Promise<Record<string, IpaEntry>>>()

export function ipaKey(word: string): string {
  return word.normalize('NFKC').trim().toLowerCase()
}

export function ipaLetter(word: string): string {
  const first = ipaKey(word).charAt(0)
  return first >= 'a' && first <= 'z' ? first : '_'
}

export function loadIpaChunk(letter: string): Promise<Record<string, IpaEntry>> {
  const key = /^[a-z]$/.test(letter) ? letter : '_'
  const cached = chunkCache.get(key)
  if (cached) return cached
  const request = fetch(`/data/ipa/en/${key}.json`)
    .then((response) => {
      if (!response.ok) throw new Error(`IPA chunk ${key} unavailable`)
      return response.json() as Promise<Record<string, IpaEntry>>
    })
    .catch(() => {
      // 失败不留在缓存里，网络恢复后同一首字母还可以重试。
      chunkCache.delete(key)
      return {}
    })
  chunkCache.set(key, request)
  return request
}

export async function lookupIpa(word: string): Promise<IpaEntry | null> {
  const key = ipaKey(word)
  if (!key) return null
  const chunk = await loadIpaChunk(ipaLetter(key))
  return chunk[key] ?? null
}

export async function lookupIpaMany(words: string[]): Promise<Map<string, IpaEntry>> {
  const keys = [...new Set(words.map(ipaKey).filter(Boolean))]
  const letters = [...new Set(keys.map((key) => ipaLetter(key)))]
  const chunks = await Promise.all(letters.map((letter) => loadIpaChunk(letter)))
  const byLetter = new Map(letters.map((letter, index) => [letter, chunks[index]]))
  const result = new Map<string, IpaEntry>()
  for (const key of keys) {
    const entry = byLetter.get(ipaLetter(key))?.[key]
    if (entry) result.set(key, entry)
  }
  return result
}

export function formatIpa(entry: IpaEntry | null | undefined): string {
  if (!entry) return ''
  const [uk, us] = entry
  if (uk && us) return `英 ${uk} · 美 ${us}`
  if (uk) return `英 ${uk}`
  if (us) return `美 ${us}`
  return ''
}

export function formatLegacyIpa(ipa: string): string {
  const value = ipa.replace(/ә/g, 'ə').trim()
  if (!value) return ''
  return value.startsWith('/') || value.startsWith('[') ? value : `/${value}/`
}
