export function normalizeQuery(input: string): string {
  return String(input).normalize('NFKC').trim().toLowerCase()
}

export function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (char) => '\\' + char)
}

export function ftsPhrase(input: string): string {
  return '"' + input.replace(/"/g, '""') + '"'
}

export function prefixUpperBound(prefix: string): string {
  const chars = Array.from(prefix)
  while (chars.length > 0) {
    const code = chars[chars.length - 1].codePointAt(0) ?? 0
    if (code < 0x10ffff) {
      chars[chars.length - 1] = String.fromCodePoint(code + 1)
      return chars.join('')
    }
    chars.pop()
  }
  return prefix + '\uffff'
}

export interface Candidate {
  id: number
  score: number
  freq_rank: number
}

export function mergeCandidates(
  batches: Array<{ score: number; rows: Array<{ id: number; freq_rank: number }> }>
): number[] {
  const merged = new Map<number, Candidate>()
  for (const batch of batches) {
    for (const row of batch.rows) {
      const current = merged.get(row.id)
      if (current) {
        current.score = Math.max(current.score, batch.score)
        current.freq_rank = Math.min(current.freq_rank, row.freq_rank)
      } else {
        merged.set(row.id, { id: row.id, score: batch.score, freq_rank: row.freq_rank })
      }
    }
  }
  return [...merged.values()]
    .sort((a, b) => b.score - a.score || a.freq_rank - b.freq_rank || a.id - b.id)
    .map((item) => item.id)
}

export function toPosLike(pos: string): string | null {
  const allowed = new Set(['noun', 'verb', 'adj', 'adv'])
  return allowed.has(pos) ? `%"${pos}"%` : null
}

export function toExamLike(exam: string): string | null {
  const trimmed = exam.trim()
  if (!trimmed) return null
  return `%"${trimmed.replace(/"/g, '""')}"%`
}
