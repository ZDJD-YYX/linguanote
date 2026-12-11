import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../server/app'
import { createSessionToken } from '../server/auth'
import { SESSION_COOKIE } from '../server/config'
import type { Db } from '../server/db'

const secret = 'test-secret'

function word(id: number) {
  return {
    id,
    lang: 'en',
    headword: `word${id}`,
    reading: '',
    pos_tags: ['名词'],
    exam_tags: [],
    gloss: '测试',
    gloss_lang: 'zh'
  }
}

function makeDb(): Db {
  return {
    searchWords: vi.fn().mockResolvedValue(Array.from({ length: 21 }, (_, index) => word(index + 1))),
    listGrammar: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    searchNotes: vi.fn().mockResolvedValue([]),
    reviewQueue: vi.fn().mockResolvedValue({
      items: [],
      due_by_lang: { en: 0, ja: 0, ko: 0 },
      new_today_by_lang: { en: 0, ja: 0, ko: 0 },
      daily_new_limit: 20
    }),
    reviewRadar: vi.fn().mockResolvedValue({ cards: [], total: 0, generated_at: '2026-11-25T00:00:00.000Z' }),
    listWordbook: vi.fn().mockResolvedValue({ items: [], total: 0, tags: [] }),
    listPracticeQuestions: vi.fn().mockResolvedValue([]),
    getPracticeQuestion: vi.fn().mockResolvedValue({
      id: 7,
      lang: 'en',
      type: 'choice',
      prompt: '测试题',
      options: ['a', 'b'],
      target_label: 'word1'
    })
  } as unknown as Db
}

async function request(path: string, db: Db) {
  const app = createApp(db, { password: 'pw', sessionSecret: secret, secureCookies: false })
  const token = await createSessionToken(secret, 3600)
  return app.request(path, { headers: { Cookie: `${SESSION_COOKIE}=${token}` } })
}

describe('new API query contracts', () => {
  it('returns has_more for search groups', async () => {
    const db = makeDb()
    const res = await request('/api/search?q=bath&limit=20', db)
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      data: { groups: { words: unknown[] }; has_more: { words: boolean; grammar: boolean; notes: boolean } }
    }
    expect(body.data.groups.words).toHaveLength(20)
    expect(body.data.has_more.words).toBe(true)
    expect(db.searchWords).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'bath', limit: 21 })
    )
  })

  it('passes review language and wordbook search/sort to the database layer', async () => {
    const db = makeDb()
    await request('/api/review/queue?lang=ja&limit=10', db)
    expect(db.reviewQueue).toHaveBeenCalledWith(10, 'ja')

    await request('/api/wordbook?q=bath&sort=alpha_asc', db)
    expect(db.listWordbook).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'bath', sort: 'alpha_asc' })
    )
  })

  it('supports grammar-filtered practice lists and single question replay', async () => {
    const db = makeDb()
    await request('/api/practice/questions?grammar_id=2&word_id=9', db)
    expect(db.listPracticeQuestions).toHaveBeenCalledWith(
      expect.objectContaining({ grammarId: 2, wordId: 9 })
    )

    const res = await request('/api/practice/questions/7', db)
    expect(res.status).toBe(200)
    expect(db.getPracticeQuestion).toHaveBeenCalledWith(7)
  })

  it('validates and forwards radar limits', async () => {
    const db = makeDb()
    const res = await request('/api/review/radar?limit=10', db)
    expect(res.status).toBe(200)
    expect(db.reviewRadar).toHaveBeenCalledWith(10)

    const bad = await request('/api/review/radar?limit=50', db)
    expect(bad.status).toBe(400)
  })
})
