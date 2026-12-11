import { describe, expect, it } from 'vitest'
import { computePeaks, detectPauses } from '../src/utils/audio'

function fakeBuffer(parts: Array<{ seconds: number; amplitude: number }>, sampleRate = 1000): AudioBuffer {
  const data = new Float32Array(Math.round(parts.reduce((sum, part) => sum + part.seconds, 0) * sampleRate))
  let offset = 0
  for (const part of parts) {
    const length = Math.round(part.seconds * sampleRate)
    data.fill(part.amplitude, offset, offset + length)
    offset += length
  }
  return {
    sampleRate,
    duration: data.length / sampleRate,
    getChannelData: () => data
  } as unknown as AudioBuffer
}

describe('audio waveform analysis', () => {
  it('normalizes peaks to 0–1', () => {
    const buffer = fakeBuffer([
      { seconds: 0.1, amplitude: 0.1 },
      { seconds: 0.1, amplitude: 0.4 },
      { seconds: 0.1, amplitude: 0.2 }
    ])
    const peaks = computePeaks(buffer, 12)
    expect(peaks).toHaveLength(12)
    expect(Math.max(...peaks)).toBeCloseTo(1)
    expect(Math.min(...peaks)).toBeGreaterThanOrEqual(0)
  })

  it('detects internal pauses but ignores leading/trailing silence', () => {
    const buffer = fakeBuffer([
      { seconds: 0.2, amplitude: 0 },
      { seconds: 0.4, amplitude: 0.2 },
      { seconds: 0.5, amplitude: 0 },
      { seconds: 0.4, amplitude: 0.2 },
      { seconds: 0.2, amplitude: 0 }
    ])
    const pauses = detectPauses(buffer)
    expect(pauses.pauseCount).toBe(1)
    expect(pauses.pauseSeconds).toBeCloseTo(0.5, 1)
  })

  it('returns zero pauses for continuous speech', () => {
    const buffer = fakeBuffer([{ seconds: 1, amplitude: 0.2 }])
    expect(detectPauses(buffer).pauseCount).toBe(0)
  })
})