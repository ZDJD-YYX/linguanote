import { describe, expect, it } from 'vitest'
import { buildRadarCard, sortRadarCards, type RadarRow } from '../server/radar'

const NOW = new Date('2026-11-25T00:00:00.000Z').getTime()

function row(overrides: Partial<RadarRow> = {}): RadarRow {
  return {
    card_id: 1,
    state: 2,
    due_at: '2026-11-20T00:00:00.000Z',
    stability: 1,
    difficulty: 5,
    reps: 3,
    lapses: 1,
    last_review_at: '2026-11-15T00:00:00.000Z',
    created_at: '2026-11-01T00:00:00.000Z',
    word_id: 10,
    lang: 'en',
    headword: 'bargain',
    reading: '',
    pos_tags: ['n.'],
    exam_tags: ['CET4'],
    gloss: '便宜货',
    gloss_lang: 'zh',
    example_text: 'It was a real bargain.',
    example_zh: '这真是便宜货。',
    recent_forgets: 0,
    practice_wrongs: 0,
    ...overrides
  }
}

describe('buildRadarCard', () => {
  it('flags overdue low-stability cards with explainable reasons', () => {
    const card = buildRadarCard(row(), NOW)
    expect(card.risk).toBeGreaterThanOrEqual(60)
    expect(card.days_until_due).toBe(-5)
    expect(card.reasons.some((reason) => reason.includes('已逾期'))).toBe(true)
    expect(card.reasons.some((reason) => reason.includes('稳定度'))).toBe(true)
    expect(card.example?.translation_zh).toBe('这真是便宜货。')
  })

  it('keeps healthy future cards at low risk', () => {
    const card = buildRadarCard(
      row({
        due_at: '2026-12-10T00:00:00.000Z',
        stability: 30,
        difficulty: 2,
        lapses: 0,
        last_review_at: '2026-11-24T00:00:00.000Z'
      }),
      NOW
    )
    expect(card.risk).toBeLessThan(30)
    expect(card.retrievability).toBeGreaterThan(90)
  })

  it('raises risk for recent forgetting and practice mistakes', () => {
    const base = buildRadarCard(row({ due_at: '2026-12-01T00:00:00.000Z', stability: 6, last_review_at: '2026-11-20T00:00:00.000Z' }), NOW)
    const worse = buildRadarCard(
      row({
        due_at: '2026-12-01T00:00:00.000Z',
        stability: 6,
        last_review_at: '2026-11-20T00:00:00.000Z',
        recent_forgets: 2,
        practice_wrongs: 2
      }),
      NOW
    )
    expect(worse.risk).toBeGreaterThan(base.risk)
    expect(worse.reasons.some((reason) => reason.includes('近 7 天'))).toBe(true)
    expect(worse.reasons.some((reason) => reason.includes('练习中答错'))).toBe(true)
  })

  it('caps reasons at four and never returns an empty explanation', () => {
    const noisy = buildRadarCard(
      row({ due_at: '2026-11-26T00:00:00.000Z', stability: 0.5, recent_forgets: 2, practice_wrongs: 3, lapses: 4 }),
      NOW
    )
    expect(noisy.reasons.length).toBeLessThanOrEqual(4)
    const quiet = buildRadarCard(
      row({
        due_at: '2026-12-20T00:00:00.000Z',
        stability: 25,
        difficulty: 1,
        lapses: 0,
        state: 2,
        last_review_at: '2026-11-24T00:00:00.000Z'
      }),
      NOW
    )
    expect(quiet.reasons.length).toBeGreaterThan(0)
  })
})

describe('sortRadarCards', () => {
  it('orders by risk desc then due date asc', () => {
    const high = buildRadarCard(row({ card_id: 1 }), NOW)
    const lowA = buildRadarCard(
      row({
        card_id: 2,
        due_at: '2026-12-05T00:00:00.000Z',
        stability: 20,
        difficulty: 1,
        lapses: 0,
        last_review_at: '2026-11-24T00:00:00.000Z'
      }),
      NOW
    )
    const lowB = buildRadarCard(
      row({
        card_id: 3,
        due_at: '2026-12-06T00:00:00.000Z',
        stability: 20,
        difficulty: 1,
        lapses: 0,
        last_review_at: '2026-11-24T00:00:00.000Z'
      }),
      NOW
    )
    const sorted = sortRadarCards([lowB, lowA, high])
    expect(sorted.map((card) => card.card_id)).toEqual([1, 2, 3])
  })
})