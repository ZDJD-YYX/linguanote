import { toast } from '@/composables/useFeedback'

const LOCALES: Record<string, string> = { en: 'en-US', ja: 'ja-JP', ko: 'ko-KR' }
const ACCENT_LOCALES = { uk: 'en-GB', us: 'en-US' } as const

function speakWithLocale(text: string, locale: string, label?: string, rate = 0.92, quiet = false): void {
  if (!('speechSynthesis' in window)) {
    toast.warning('当前浏览器不支持语音合成')
    return
  }
  try {
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = locale
    utterance.rate = rate
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
    if (!quiet) toast.success(`正在朗读「${text}」${label ? `（${label}）` : ''}`)
  } catch {
    toast.warning('语音播放失败')
  }
}

export function speak(text: string, lang: string): void {
  speakWithLocale(text, LOCALES[lang] ?? 'en-US')
}

export function speakAccent(text: string, accent: 'uk' | 'us'): void {
  speakWithLocale(text, ACCENT_LOCALES[accent], accent === 'uk' ? '英式' : '美式')
}

export function speakAtRate(text: string, lang: string, rate = 0.92, quiet = true): void {
  speakWithLocale(text, LOCALES[lang] ?? 'en-US', undefined, rate, quiet)
}

export function stopSpeaking(): void {
  window.speechSynthesis?.cancel()
}
