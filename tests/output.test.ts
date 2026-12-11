import { describe, expect, it } from 'vitest'
import {
  formatOutputSeconds,
  outputWeekBounds,
  summarizeOutputEvents,
  type OutputEvent
} from '../src/utils/outputQuota'

function event(seconds: number, createdAt: string): OutputEvent {
  return {
    id: createdAt,
    seconds,
    source: 'free',
    note: '',
    created_at: createdAt
  }
}

describe('weekly output quota', () => {
  it('finds Monday as the week start', () => {
    const bounds = outputWeekBounds(new Date('2026-11-25T12:00:00.000Z'))
    expect(bounds.start.getDay()).toBe(1)
    expect(bounds.end.getTime() - bounds.start.getTime()).toBe(7 * 24 * 60 * 60 * 1000)
  })

  it('sums only events inside the current week', () => {
    const reference = new Date('2026-11-25T12:00:00.000Z')
    const summary = summarizeOutputEvents(
      [
        event(600, '2026-11-24T10:00:00.000Z'),
        event(300, '2026-11-25T09:00:00.000Z'),
        event(500, '2026-11-16T09:00:00.000Z')
      ],
      reference
    )
    expect(summary.seconds).toBe(900)
    expect(summary.remaining).toBe(0)
    expect(summary.percent).toBe(100)
    expect(summary.events).toHaveLength(2)
  })

  it('keeps remaining time and percentage for a partial week', () => {
    const summary = summarizeOutputEvents([event(240, '2026-11-24T10:00:00.000Z')], new Date('2026-11-25T12:00:00.000Z'))
    expect(summary.seconds).toBe(240)
    expect(summary.remaining).toBe(660)
    expect(summary.percent).toBe(27)
    expect(summary.events[0].seconds).toBe(240)
  })

  it('formats seconds for compact display', () => {
    expect(formatOutputSeconds(45)).toBe('45 秒')
    expect(formatOutputSeconds(75)).toBe('1 分 15 秒')
    expect(formatOutputSeconds(900)).toBe('15 分钟')
  })
})