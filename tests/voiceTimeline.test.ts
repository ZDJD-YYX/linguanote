import { describe, expect, it } from 'vitest'
import type { SpeakingTake } from '../src/utils/speakingStore'
import {
  calcWpm,
  dayIndex,
  diffSegmentRatio,
  milestoneTake,
  peakStability,
  rhythmSimilarity,
  topPeakPositions
} from '../src/utils/voiceTimeline'

function take(createdAt: string, peaks = [0.1, 0.4, 0.8, 0.2]): SpeakingTake {
  return {
    id: 1,
    sentence_key: 'the train leaves at thirteen thirty.',
    sentence: 'The train leaves at thirteen thirty.',
    lang: 'en',
    transcript: 'The train leaves at thirteen thirty.',
    score: 85,
    duration_sec: 3,
    pause_count: 0,
    peaks,
    created_at: createdAt,
    audio: new Blob([])
  }
}

describe('voice growth timeline', () => {
  it('calculates words per minute from the transcript', () => {
    expect(calcWpm('one two three four five six', 3)).toBe(120)
    expect(calcWpm('（未识别到）', 3)).toBe(0)
    expect(calcWpm('', 3)).toBe(0)
  })

  it('calculates the day index from the first take', () => {
    const first = take('2026-11-01T10:00:00')
    expect(dayIndex(first, take('2026-11-01T18:00:00'))).toBe(1)
    expect(dayIndex(first, take('2026-11-14T10:00:00'))).toBe(14)
    expect(dayIndex(first, take('2026-12-27T10:00:00'))).toBe(57)
  })

  it('finds stable top energy peaks', () => {
    const positions = topPeakPositions([0.1, 0.2, 0.9, 0.3, 0.8, 0.2, 0.7], 3)
    expect(positions).toHaveLength(3)
    expect(positions.map((item) => item.index)).toEqual([2, 4, 6])
    expect(positions[0].position).toBe(33)
  })

  it('scores identical and different rhythms', () => {
    const peaks = [0.1, 0.5, 0.8, 0.2, 0.6]
    expect(rhythmSimilarity(peaks, peaks)).toBe(100)
    expect(rhythmSimilarity(peaks, [0.8, 0.1, 0.2, 0.9, 0.1])).toBeLessThan(60)
  })

  it('locates the biggest waveform difference', () => {
    expect(diffSegmentRatio([0.1, 0.2, 0.9], [0.1, 0.2, 0.1])).toBe(1)
  })

  it('judges peak stability within an 8 percent average shift', () => {
    expect(
      peakStability(
        [{ index: 1, position: 30, value: 70 }],
        [{ index: 2, position: 35, value: 75 }]
      )
    ).toBe(true)
    expect(
      peakStability(
        [{ index: 1, position: 30, value: 70 }],
        [{ index: 2, position: 60, value: 75 }]
      )
    ).toBe(false)
  })

  it('picks the nearest daily take within the milestone tolerance', () => {
    const first = take('2026-11-01T10:00:00.000Z')
    const day12 = take('2026-11-12T10:00:00.000Z')
    const day30 = take('2026-11-30T10:00:00.000Z')
    const daily = [
      { take: first, day: 1 },
      { take: day12, day: 12 },
      { take: day30, day: 30 }
    ]
    expect(milestoneTake(daily, 14, 7)?.created_at).toBe(day12.created_at)
    expect(milestoneTake(daily, 56, 14)).toBeNull()
  })
})