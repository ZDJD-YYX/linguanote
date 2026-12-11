import type { Lang } from '@shared/types'

export type PenpalLevel = 'beginner' | 'intermediate' | 'advanced'

export interface PenpalLetterData {
  id: string
  thread_id: string
  reply_to: string | null
  nickname: string
  lang: Lang
  level: PenpalLevel
  topic: string
  question: string
  note: string
  duration_sec: number
  created_at: string
  audio_type: string
}

export interface ParsedPenpal {
  letter: PenpalLetterData
  audio: Blob
}

const FORMAT = 'linguanote-penpal'
const VERSION = 1
const MAX_PACKAGE_CHARS = 12 * 1024 * 1024
const MAX_BASE64_CHARS = 10 * 1024 * 1024

function clean(value: unknown, max = 500): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function isLang(value: unknown): value is Lang {
  return value === 'en' || value === 'ja' || value === 'ko'
}

function isLevel(value: unknown): value is PenpalLevel {
  return value === 'beginner' || value === 'intermediate' || value === 'advanced'
}

export function isValidFollowupQuestion(value: string): boolean {
  const text = value.trim()
  if (text.length < 2) return false
  if (/[?？]/.test(text)) return true
  return /(吗|呢|什么|怎么|为什么|哪|谁|多少|如何|是否|能不能|可不可以|how|what|why|where|when|who|which|do you|did you|can you|could you|would you|are you|have you)/i.test(
    text
  )
}

export function privacyWarnings(...values: string[]): string[] {
  const text = values.join(' ')
  const warnings: string[] = []
  if (/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/.test(text)) warnings.push('看起来包含邮箱地址，请先删除。')
  if (/\b1[3-9]\d{9}\b/.test(text) || /\+\d[\d\s-]{7,}\d/.test(text)) warnings.push('看起来包含手机号，请先删除。')
  if (/https?:\/\/|www\./i.test(text)) warnings.push('看起来包含网址，请先删除。')
  if (/(微信|wechat|qq|telegram|whatsapp)\s*[:：]?\s*[a-z0-9_-]{3,}/i.test(text)) {
    warnings.push('看起来包含社交账号，请先删除。')
  }
  return warnings
}

export function createLetterData(input: {
  id: string
  threadId: string
  replyTo?: string | null
  nickname: string
  lang: Lang
  level: PenpalLevel
  topic: string
  question: string
  note?: string
  durationSec: number
  audioType: string
}): PenpalLetterData {
  return {
    id: input.id,
    thread_id: input.threadId,
    reply_to: input.replyTo ?? null,
    nickname: clean(input.nickname, 30) || '匿名笔友',
    lang: input.lang,
    level: input.level,
    topic: clean(input.topic, 60) || '日常闲聊',
    question: clean(input.question, 240),
    note: clean(input.note ?? '', 500),
    duration_sec: Math.max(0, Math.min(120, Math.round(input.durationSec))),
    created_at: new Date().toISOString(),
    audio_type: input.audioType || 'audio/webm'
  }
}

export function buildPenpalPackage(letter: PenpalLetterData, audioBase64: string): string {
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    letter: {
      ...letter,
      audio_base64: audioBase64
    }
  })
}

export function parsePenpalPackage(raw: string): ParsedPenpal | null {
  if (!raw || raw.length > MAX_PACKAGE_CHARS) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const root = parsed as Record<string, unknown>
  if (root.format !== FORMAT || root.version !== VERSION) return null
  const rawLetter = root.letter
  if (!rawLetter || typeof rawLetter !== 'object') return null
  const letter = rawLetter as Record<string, unknown>
  const id = clean(letter.id, 80)
  const threadId = clean(letter.thread_id, 80)
  const question = clean(letter.question, 240)
  const audioBase64 = typeof letter.audio_base64 === 'string' ? letter.audio_base64 : ''
  const audioType = clean(letter.audio_type, 80) || 'audio/webm'
  const duration = Number(letter.duration_sec)
  if (
    !id ||
    !threadId ||
    !question ||
    !isLang(letter.lang) ||
    !isLevel(letter.level) ||
    !audioType.startsWith('audio/') ||
    !audioBase64 ||
    audioBase64.length > MAX_BASE64_CHARS ||
    !Number.isFinite(duration) ||
    duration <= 0
  ) {
    return null
  }
  let audio: Blob
  try {
    const binary = atob(audioBase64)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
    audio = new Blob([bytes], { type: audioType })
  } catch {
    return null
  }
  const replyTo = typeof letter.reply_to === 'string' ? clean(letter.reply_to, 80) : null
  return {
    letter: {
      id,
      thread_id: threadId,
      reply_to: replyTo || null,
      nickname: clean(letter.nickname, 30) || '匿名笔友',
      lang: letter.lang,
      level: letter.level,
      topic: clean(letter.topic, 60) || '日常闲聊',
      question,
      note: clean(letter.note, 500),
      duration_sec: Math.max(1, Math.min(120, Math.round(duration))),
      created_at: clean(letter.created_at, 40) || new Date().toISOString(),
      audio_type: audioType
    },
    audio
  }
}

export async function audioToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer()
  let binary = ''
  const bytes = new Uint8Array(buffer)
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

export async function exportPenpalPackage(letter: PenpalLetterData, audio: Blob): Promise<void> {
  const base64 = await audioToBase64(audio)
  const raw = buildPenpalPackage(letter, base64)
  const blob = new Blob([raw], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  const safeTopic = (letter.topic || 'voice-letter').replace(/[\\/:*?"<>|]/g, '_')
  anchor.download = `linguanote-penpal-${safeTopic}-${letter.id.slice(0, 8)}.json`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function readTextFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(new Error('文件读取失败'))
    reader.readAsText(file)
  })
}