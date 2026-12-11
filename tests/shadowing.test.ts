import { describe, expect, it } from 'vitest'
import { buildShadowingFeedback, tokenizeShadowingText } from '../src/utils/shadowing'

function feedback(target: string, transcript: string, durationSec = 3, pauseCount = 0) {
  return buildShadowingFeedback({ target, transcript, durationSec, pauseCount })
}

describe('shadowing feedback engine', () => {
  it('normalizes punctuation and keeps contractions as tokens', () => {
    expect(tokenizeShadowingText("I'd like a table for two, please.")).toEqual([
      "i'd",
      'like',
      'a',
      'table',
      'for',
      'two',
      'please'
    ])
  })

  it('scores an exact reading highly and reports no issues', () => {
    const result = feedback(
      "I'd like a table for two, please.",
      "I'd like a table for two, please.",
      4
    )
    expect(result.coverage).toBe(1)
    expect(result.issues).toHaveLength(0)
    expect(result.score).toBeGreaterThanOrEqual(95)
    expect(result.topHint).toContain('识别文本一致')
  })

  it('treats 13:30 and “thirteen thirty” as the same reading', () => {
    const result = feedback('The train leaves at thirteen thirty.', 'The train leaves at 13:30.', 3)
    expect(result.coverage).toBe(1)
    expect(result.issues).toHaveLength(0)
  })

  it('detects a reversed minimal pair and explains the stress difference', () => {
    const result = feedback(
      'The train leaves at thirteen thirty.',
      'The train leaves at thirty thirteen.',
      3
    )
    const issue = result.issues.find((item) => item.kind === 'confusion')
    expect(issue).toBeTruthy()
    expect(issue?.targetWord).toBe('thirteen')
    expect(issue?.heardWord).toBe('thirty')
    expect(result.pairs[0]).toMatchObject({ a: 'thirteen', b: 'thirty' })
    expect(result.topHint).toContain('thirteen')
    expect(result.topHint).toContain('thirty')
  })

  it('reports missing content words but ignores dropped articles', () => {
    const result = feedback('I need to borrow a pen.', 'I need pen.', 3)
    const missing = result.issues.find((item) => item.kind === 'missing')
    expect(missing).toBeTruthy()
    expect(missing?.words).toContain('borrow')
    expect(missing?.words).not.toContain('a')
  })

  it('reports extra words without inventing a pronunciation error', () => {
    const result = feedback('I need a pen.', 'I need a red pen.', 2)
    const extra = result.issues.find((item) => item.kind === 'extra')
    expect(extra).toBeTruthy()
    expect(extra?.words).toContain('red')
    expect(result.issues.some((item) => item.kind === 'confusion')).toBe(false)
  })

  it('flags fast pace and repeated pauses', () => {
    const target = 'She likes hiking swimming and cycling.'
    const fast = feedback(target, target, 1)
    expect(fast.issues.some((item) => item.kind === 'pace')).toBe(true)

    const paused = feedback(target, target, 5, 4)
    expect(paused.issues.some((item) => item.kind === 'pause')).toBe(true)
    expect(paused.score).toBeLessThan(95)
  })

  it('returns a clear no-speech result for empty recognition', () => {
    const result = feedback('I need a pen.', '', 2)
    expect(result.score).toBe(0)
    expect(result.issues[0]?.kind).toBe('no-speech')
    expect(result.topHint).toContain('没有识别到语音')
  })
})