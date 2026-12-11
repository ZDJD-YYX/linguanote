import { describe, expect, it } from 'vitest'
import { escapeLike, ftsPhrase, mergeCandidates, normalizeQuery, toExamLike, toPosLike } from '../server/search'

describe('normalizeQuery', () => {
  it('normalizes width, case and whitespace', () => {
    expect(normalizeQuery('  ＢＡＴＨ ')).toBe('bath')
    expect(normalizeQuery('食べる')).toBe('食べる')
  })
})

describe('escapeLike', () => {
  it('escapes SQL LIKE wildcards', () => {
    expect(escapeLike('100%_a\\b')).toBe('100\\%\\_a\\\\b')
  })
})

describe('ftsPhrase', () => {
  it('wraps query and escapes quotes', () => {
    expect(ftsPhrase('bath')).toBe('"bath"')
    expect(ftsPhrase('say "hi"')).toBe('"say ""hi"""')
  })
})

describe('mergeCandidates', () => {
  it('keeps highest score and sorts by score then frequency', () => {
    const ids = mergeCandidates([
      { score: 3, rows: [{ id: 1, freq_rank: 20 }, { id: 2, freq_rank: 10 }] },
      { score: 5, rows: [{ id: 2, freq_rank: 10 }] },
      { score: 4, rows: [{ id: 3, freq_rank: 30 }] }
    ])
    expect(ids).toEqual([2, 3, 1])
  })

  it('handles empty batches', () => {
    expect(mergeCandidates([])).toEqual([])
  })
})

describe('filter helpers', () => {
  it('accepts known pos categories and rejects unknown values', () => {
    expect(toPosLike('verb')).toBe('%"verb"%')
    expect(toPosLike('other')).toBeNull()
  })

  it('builds exam JSON match pattern', () => {
    expect(toExamLike('JLPT N5')).toBe('%"JLPT N5"%')
    expect(toExamLike('  ')).toBeNull()
  })
})
