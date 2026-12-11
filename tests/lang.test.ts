import { describe, expect, it } from 'vitest'
import { toHtmlLang } from '../src/utils/lang'

describe('toHtmlLang', () => {
  it('keeps Japanese and Korean codes', () => {
    expect(toHtmlLang('ja')).toBe('ja')
    expect(toHtmlLang('ko')).toBe('ko')
  })

  it('falls back to English for unknown values', () => {
    expect(toHtmlLang('en')).toBe('en')
    expect(toHtmlLang('all')).toBe('en')
    expect(toHtmlLang('')).toBe('en')
  })
})
