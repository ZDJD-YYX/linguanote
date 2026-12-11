import { describe, expect, it } from 'vitest'
import { gradePracticeAnswer, normalizeAnswer, similarity } from '../server/practice'

describe('normalizeAnswer', () => {
  it('normalizes width, case and trailing punctuation', () => {
    expect(normalizeAnswer('  ＢＡＴＨ。 ')).toBe('bath')
    expect(normalizeAnswer('食べる！')).toBe('食べる')
  })
})

describe('similarity', () => {
  it('returns 1 for identical normalized strings', () => {
    expect(similarity('他去了京都两次。', '他去了京都两次')).toBe(1)
  })

  it('returns a high score for close translations', () => {
    expect(similarity('他去了京都两次', '他去过京都两次')).toBeGreaterThan(0.5)
  })

  it('returns a low score for unrelated translations', () => {
    expect(similarity('今天天气很好', '他去了京都两次')).toBeLessThan(0.3)
  })
})

describe('gradePracticeAnswer', () => {
  it('grades choice answers exactly', () => {
    const result = gradePracticeAnswer('choice', 'bath', 'bath')
    expect(result.isCorrect).toBe(true)
    expect(result.score).toBe(100)
    expect(result.grading).toBe('精确匹配')
  })

  it('grades fill answers ignoring case and trailing punctuation', () => {
    expect(gradePracticeAnswer('fill', 'Bath。', 'bath').isCorrect).toBe(true)
    expect(gradePracticeAnswer('fill', 'bath', 'bath').score).toBe(100)
  })

  it('grades translation via similarity threshold', () => {
    const close = gradePracticeAnswer('translate', '他去了京都两次', '他去过京都两次')
    expect(close.isCorrect).toBe(true)
    expect(close.score).toBeGreaterThanOrEqual(60)
    expect(close.score).toBeLessThan(100)
    expect(close.grading).toContain('相似度')
    const far = gradePracticeAnswer('translate', '今天天气很好', '他去过京都两次')
    expect(far.isCorrect).toBe(false)
    expect(far.score).toBeLessThan(60)
  })
})
