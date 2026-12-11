import { describe, expect, it } from 'vitest'
import { emptyCardState, scheduleCard, type CardRow } from '../server/fsrs'

describe('emptyCardState', () => {
  it('creates a new card due now', () => {
    const now = new Date('2026-11-16T10:00:00.000Z')
    const card = emptyCardState(now)
    expect(card.state).toBe(0)
    expect(card.due_at).toBe(now.toISOString())
    expect(card.reps).toBe(0)
    expect(card.lapses).toBe(0)
  })
})

describe('scheduleCard', () => {
  const now = new Date('2026-11-16T10:00:00.000Z')
  const base = emptyCardState(now)
  const row: CardRow = {
    ...base,
    card_id: 1,
    word_id: 1
  }

  it('schedules a new card with Good and returns a review log', () => {
    const result = scheduleCard(row, 3, now)
    expect(result.next.state).not.toBe(0)
    expect(result.next.reps).toBe(1)
    expect(result.next.stability).toBeGreaterThan(0)
    expect(new Date(result.next.due_at).getTime()).toBeGreaterThanOrEqual(now.getTime())
    expect(result.log.state_before).toBe(0)
    expect(result.log.state_after).toBe(result.next.state)
    expect(result.log.elapsed_days).toBe(0)
  })

  it('keeps the card in learning after Again', () => {
    const result = scheduleCard(row, 1, now)
    expect([1, 3]).toContain(result.next.state)
    expect(result.next.lapses).toBeGreaterThanOrEqual(0)
    expect(result.next.due_at).toBeTruthy()
  })

  it('supports Easy scheduling with a later due date', () => {
    const good = scheduleCard(row, 3, now)
    const easy = scheduleCard(row, 4, now)
    expect(new Date(easy.next.due_at).getTime()).toBeGreaterThanOrEqual(
      new Date(good.next.due_at).getTime()
    )
  })
})
