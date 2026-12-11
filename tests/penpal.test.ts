import { describe, expect, it } from 'vitest'
import {
  buildPenpalPackage,
  createLetterData,
  isValidFollowupQuestion,
  parsePenpalPackage,
  privacyWarnings
} from '../src/utils/penpalPackage'

function letter() {
  return createLetterData({
    id: 'letter-1',
    threadId: 'letter-1',
    nickname: '小林',
    lang: 'en',
    level: 'intermediate',
    topic: '日常闲聊',
    question: 'What do you usually do on weekends?',
    note: '第一次给你写信。',
    durationSec: 32,
    audioType: 'audio/webm'
  })
}

describe('penpal voice letter package', () => {
  it('round-trips a letter with base64 audio', () => {
    const raw = buildPenpalPackage(letter(), 'YXVkaW8=')
    const parsed = parsePenpalPackage(raw)
    expect(parsed?.letter.nickname).toBe('小林')
    expect(parsed?.letter.duration_sec).toBe(32)
    expect(parsed?.audio.type).toBe('audio/webm')
  })

  it('rejects wrong format or version', () => {
    const payload = JSON.parse(buildPenpalPackage(letter(), 'YXVkaW8='))
    payload.format = 'other'
    expect(parsePenpalPackage(JSON.stringify(payload))).toBeNull()
    payload.format = 'linguanote-penpal'
    payload.version = 2
    expect(parsePenpalPackage(JSON.stringify(payload))).toBeNull()
  })

  it('rejects invalid audio payloads and empty questions', () => {
    expect(parsePenpalPackage(buildPenpalPackage({ ...letter(), question: '' }, 'YXVkaW8='))).toBeNull()
    const noAudio = JSON.parse(buildPenpalPackage(letter(), 'YXVkaW8='))
    noAudio.letter.audio_base64 = ''
    expect(parsePenpalPackage(JSON.stringify(noAudio))).toBeNull()
  })

  it('flags contact details in text fields', () => {
    expect(privacyWarnings('联系我 test@example.com')).toHaveLength(1)
    expect(privacyWarnings('手机 13800138000')).toHaveLength(1)
    expect(privacyWarnings('https://example.com')).toHaveLength(1)
    expect(privacyWarnings('微信：abc_123')).toHaveLength(1)
    expect(privacyWarnings('周末喜欢徒步')).toHaveLength(0)
  })

  it('requires a follow-up question', () => {
    expect(isValidFollowupQuestion('你周末一般做什么？')).toBe(true)
    expect(isValidFollowupQuestion('What do you do on weekends?')).toBe(true)
    expect(isValidFollowupQuestion('告诉我你的周末')).toBe(false)
    expect(isValidFollowupQuestion('')).toBe(false)
  })
})