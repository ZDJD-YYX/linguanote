import { describe, expect, it } from 'vitest'
import { DUEL_PAIRS, duelQuestionWithAnswer, isDuelOut } from '../src/utils/duelBank'

describe('duel question bank', () => {
  it('has unique pair ids and three distinct scenarios per pair', () => {
    const pairIds = new Set<string>()
    for (const pair of DUEL_PAIRS) {
      expect(pairIds.has(pair.id)).toBe(false)
      pairIds.add(pair.id)
      expect(pair.questions).toHaveLength(3)
      expect(new Set(pair.questions.map((question) => question.scene)).size).toBe(3)
      expect(new Set(pair.questions.map((question) => question.id)).size).toBe(3)
    }
  })

  it('always has the answer inside the two options and a blank in the sentence', () => {
    for (const pair of DUEL_PAIRS) {
      for (const question of pair.questions) {
        expect(question.options).toHaveLength(2)
        expect(question.options).toContain(question.answer)
        expect(question.sentence).toContain('___')
        expect(question.translation.length).toBeGreaterThan(0)
        expect(question.explanation.length).toBeGreaterThan(0)
      }
    }
  })

  it('covers English, Japanese and Korean pairs', () => {
    expect(DUEL_PAIRS.filter((pair) => pair.lang === 'en').length).toBeGreaterThanOrEqual(7)
    expect(DUEL_PAIRS.some((pair) => pair.id === 'ja-taberu-nomu')).toBe(true)
    expect(DUEL_PAIRS.some((pair) => pair.id === 'ko-meokda-masida')).toBe(true)
  })

  it('requires 3 consecutive correct answers across 3 distinct scenarios to leave the queue', () => {
    expect(isDuelOut(2, ['a', 'b', 'c'])).toBe(false)
    expect(isDuelOut(3, ['a', 'b'])).toBe(false)
    expect(isDuelOut(3, ['a', 'b', 'c'])).toBe(true)
    expect(isDuelOut(3, ['a', 'a', 'a'])).toBe(false)
  })

  it('builds the full example sentence from the selected answer', () => {
    const question = DUEL_PAIRS[0].questions[0]
    expect(duelQuestionWithAnswer(question, 'borrow')).toContain('borrow your pen')
  })
})