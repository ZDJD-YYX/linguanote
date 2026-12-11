import { describe, expect, it } from 'vitest'
import { japaneseConjugations } from '../server/conjugation/ja'
import { koreanConjugations } from '../server/conjugation/ko'

function values(forms: Array<{ name: string; value: string; note: string }>, name: string): string {
  return forms.find((item) => item.name === name)?.value ?? ''
}

describe('japanese conjugations', () => {
  it('conjugates ichidan verbs', () => {
    const forms = japaneseConjugations('食べる', 'ichidan')
    expect(values(forms, 'ます形')).toBe('食べます')
    expect(values(forms, 'て形')).toBe('食べて')
    expect(values(forms, 'ない形')).toBe('食べない')
    expect(values(forms, '可能形')).toBe('食べられる')
    expect(values(forms, '意志形')).toBe('食べよう')
  })

  it('conjugates godan verbs and 行く sound change', () => {
    const nomu = japaneseConjugations('飲む', 'godan')
    expect(values(nomu, 'ます形')).toBe('飲みます')
    expect(values(nomu, 'て形')).toBe('飲んで')
    expect(values(nomu, 'た形')).toBe('飲んだ')
    expect(values(nomu, 'ない形')).toBe('飲まない')
    expect(values(nomu, '可能形')).toBe('飲める')
    expect(values(nomu, '意志形')).toBe('飲もう')
    const iku = japaneseConjugations('行く', 'godan')
    expect(values(iku, 'て形')).toBe('行って')
    expect(values(iku, 'た形')).toBe('行った')
    expect(iku[1].note).toBe('特殊音便')
  })

  it('conjugates suru and kuru', () => {
    const suru = japaneseConjugations('勉強する', 'suru')
    expect(values(suru, 'ます形')).toBe('勉強します')
    expect(values(suru, 'て形')).toBe('勉強して')
    expect(values(suru, '可能形')).toBe('勉強できる')
    const kuru = japaneseConjugations('来る', 'kuru')
    expect(values(kuru, 'ます形')).toBe('来ます')
    expect(values(kuru, 'ない形')).toBe('来ない')
  })

  it('conjugates i and na adjectives', () => {
    const iAdj = japaneseConjugations('高い', 'i-adj')
    expect(values(iAdj, '现在否定')).toBe('高くない')
    expect(values(iAdj, '过去肯定')).toBe('高かった')
    expect(values(iAdj, '条件形（ければ）')).toBe('高ければ')
    const ii = japaneseConjugations('いい', 'i-adj')
    expect(values(ii, '现在否定')).toBe('よくない')
    const naAdj = japaneseConjugations('綺麗', 'na-adj')
    expect(values(naAdj, '现在肯定')).toBe('綺麗だ')
    expect(values(naAdj, '现在否定')).toBe('綺麗じゃない')
  })

  it('returns empty for unknown class', () => {
    expect(japaneseConjugations('何か', '')).toEqual([])
  })
})

describe('korean conjugations', () => {
  it('conjugates verbs with core forms', () => {
    const forms = koreanConjugations('먹다', 'ko-verb', ['동사'])
    expect(values(forms, '해요体')).toBe('먹어요')
    expect(values(forms, '합니다体')).toBe('먹습니다')
    expect(values(forms, '过去式')).toBe('먹었어요')
    expect(values(forms, '连接 -고')).toBe('먹고')
    expect(values(forms, '连接 -서')).toBe('먹어서')
    expect(values(forms, '愿望 -고 싶다')).toBe('먹고 싶어요')
  })

  it('conjugates 하다 verbs', () => {
    const forms = koreanConjugations('공부하다', 'ko-verb', ['동사'])
    expect(values(forms, '해요体')).toBe('공부해요')
    expect(values(forms, '过去式')).toBe('공부했어요')
    expect(values(forms, '连接 -서')).toBe('공부해서')
  })

  it('does not add want form to adjectives', () => {
    const forms = koreanConjugations('맛있다', 'ko-adj', ['형용사'])
    expect(values(forms, '해요体')).toBe('맛있어요')
    expect(forms.some((item) => item.name === '愿望 -고 싶다')).toBe(false)
  })

  it('marks irregular verbs and skips nouns', () => {
    const forms = koreanConjugations('듣다', 'ko-verb', ['동사'])
    expect(forms[0].note).toContain('不规则')
    expect(koreanConjugations('공부', '', ['명사'])).toEqual([])
  })
})
