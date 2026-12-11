export type ContentLang = 'en' | 'ja' | 'ko'

export function toHtmlLang(lang: string): ContentLang {
  if (lang === 'ja' || lang === 'ko') return lang
  return 'en'
}
