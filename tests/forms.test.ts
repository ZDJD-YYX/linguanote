import { describe, expect, it } from 'vitest'
import { formCandidates, formSearch, isLatinQuery, koreanRomanVariants, romajiToKanaVariants } from '../server/forms'

const has = (forms: string[], expected: string) => expect(forms).toContain(expected)

describe('engine forms', () => {
  it('resolves English irregular and regular inflections', () => {
    has(formCandidates('went'), 'go')
    has(formCandidates('goes'), 'go')
    has(formCandidates('gone'), 'go')
    has(formCandidates('children'), 'child')
    has(formCandidates('better'), 'good')
    has(formCandidates('studies'), 'study')
    has(formCandidates('stopped'), 'stop')
    has(formCandidates('making'), 'make')
    has(formCandidates('running'), 'run')
    has(formCandidates('knives'), 'knife')
    has(formCandidates('happier'), 'happy')
    has(formCandidates("don't"), 'do')
    has(formCandidates("wasn't"), 'be')
    has(formCandidates('quickly'), 'quick')
  })

  it('resolves Japanese deinflection chains', () => {
    has(formCandidates('食べた'), '食べる')
    has(formCandidates('食べて'), '食べる')
    has(formCandidates('食べます'), '食べる')
    has(formCandidates('食べません'), '食べる')
    has(formCandidates('食べました'), '食べる')
    has(formCandidates('食べなかった'), '食べる')
    has(formCandidates('食べています'), '食べる')
    has(formCandidates('食べていました'), '食べる')
    has(formCandidates('食べさせられた'), '食べる')
    has(formCandidates('食べたい'), '食べる')
    has(formCandidates('食べられる'), '食べる')
    has(formCandidates('行きました'), '行く')
    has(formCandidates('行って'), '行く')
    has(formCandidates('読んで'), '読む')
    has(formCandidates('書いて'), '書く')
    has(formCandidates('話して'), '話す')
    has(formCandidates('勉強して'), '勉強する')
    has(formCandidates('勉強して'), '勉強')
    has(formCandidates('静かだった'), '静か')
    has(formCandidates('高かった'), '高い')
    has(formCandidates('たべた'), 'たべる')
    const yokatta = formCandidates('よかった')
    expect(yokatta.some((form) => form === 'いい' || form === 'よい')).toBe(true)
  })

  it('converts Japanese romaji to kana candidates', () => {
    expect(romajiToKanaVariants('taberu')).toContain('たべる')
    expect(romajiToKanaVariants('benkyou')).toContain('べんきょう')
    expect(romajiToKanaVariants('gakkou')).toContain('がっこう')
    expect(romajiToKanaVariants('shinjuku')).toContain('しんじゅく')
    expect(romajiToKanaVariants('nihon')).toContain('にほん')
    has(formCandidates('taberu'), 'たべる')
    has(formCandidates('konnichiwa'), 'こんにちは')
  })

  it('converts Korean romanization to hangul candidates', () => {
    expect(koreanRomanVariants('saranghada')).toContain('사랑하다')
    expect(koreanRomanVariants('annyeong')).toContain('안녕')
    expect(koreanRomanVariants('gamsahamnida')).toContain('감사합니다')
    expect(koreanRomanVariants('hangeul')).toContain('한글')
    expect(koreanRomanVariants('sarang-ha-da')).toContain('사랑하다')
  })

  it('keeps non-inflected queries untouched', () => {
    expect(formCandidates('苹果')).toEqual([])
    expect(formCandidates('日本語')).toEqual([])
    expect(formCandidates('')).toEqual([])
    expect(isLatinQuery('serendipity')).toBe(true)
    expect(isLatinQuery('食べた')).toBe(false)
    expect(formCandidates('食べる')).not.toContain('食べる')
  })

  it('separates romanization candidates from native-script lemmas', () => {
    expect(formSearch('taberu').romanized).toContain('たべる')
    expect(formSearch('annyeong').romanizedPrefix).toContain('안녕')
    expect(formSearch('go').romanized).toContain('ご')
    expect(formSearch('食べた').lemma).toContain('食べる')
    expect(formSearch('go').lemma).not.toContain('ご')
  })

  it('caps candidate fan-out', () => {
    expect(formCandidates('running').length).toBeLessThanOrEqual(32)
    expect(formCandidates('saranghada').length).toBeLessThanOrEqual(32)
  })
})
