import type { ConjugationForm } from '../../shared/types.js'
import { japaneseConjugations } from './ja.js'
import { koreanConjugations } from './ko.js'

export function conjugationsFor(
  lang: string,
  headword: string,
  conjClass: string,
  posTags: string[]
): ConjugationForm[] {
  if (lang === 'ja') return japaneseConjugations(headword, conjClass)
  if (lang === 'ko') return koreanConjugations(headword, conjClass, posTags)
  return []
}
