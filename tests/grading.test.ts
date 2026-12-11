import { describe, expect, it } from 'vitest'
import { gradeTier, gradeTierLabel } from '../src/utils/grading'

describe('gradeTier', () => {
  it('keeps exact answers fully correct', () => {
    expect(gradeTier(true, 100)).toBe('correct')
    expect(gradeTier(true)).toBe('correct')
  })

  it('marks 60-84 AI scores as partial', () => {
    expect(gradeTier(true, 85)).toBe('correct')
    expect(gradeTier(true, 84)).toBe('partial')
    expect(gradeTier(true, 60)).toBe('partial')
  })

  it('marks incorrect answers as wrong regardless of score', () => {
    expect(gradeTier(false, 59)).toBe('wrong')
    expect(gradeTier(false, 0)).toBe('wrong')
  })

  it('provides labels for each tier', () => {
    expect(gradeTierLabel('correct')).toBe('回答正确')
    expect(gradeTierLabel('partial')).toBe('基本正确')
    expect(gradeTierLabel('wrong')).toBe('回答错误')
  })
})
