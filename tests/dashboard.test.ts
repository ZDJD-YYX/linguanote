import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../server/app'
import { createSessionToken } from '../server/auth'
import { SESSION_COOKIE } from '../server/config'
import type { Db } from '../server/db'

const secret = 'test-secret'

function makeDb(): Db {
  return {
    health: vi.fn().mockResolvedValue({ up: true, words: 100, grammar: 20 }),
    listGrammar: vi.fn().mockResolvedValue({
      items: [{ id: 1, title: 'は', lang: 'ja', level: 'N5' }],
      total: 1
    }),
    reviewSummary: vi.fn().mockResolvedValue({
      done_today: 2,
      good_ratio: 80,
      total_due: 5,
      due_by_lang: { en: 1, ja: 2, ko: 2 },
      goal: 30,
      streak: 3
    }),
    statsOverview: vi.fn().mockResolvedValue({
      streak: 3,
      words_total: 10,
      words_by_lang: { en: 5, ja: 3, ko: 2 },
      total_reviews: 40,
      today_reviews: 2,
      today_new_words: 1,
      cards_total: 10,
      cards_mature: 4,
      practice_attempts: 20,
      practice_correct: 15
    })
  } as unknown as Db
}

describe('GET /api/dashboard', () => {
  it('returns combined homepage data in one response', async () => {
    const db = makeDb()
    const app = createApp(db, { password: 'pw', sessionSecret: secret, secureCookies: false })
    const token = await createSessionToken(secret, 3600)
    const res = await app.request('/api/dashboard', {
      headers: { Cookie: `${SESSION_COOKIE}=${token}` }
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      code: number
      data: {
        health: { words: number }
        grammar: unknown[]
        review: { total_due: number }
        overview: { words_total: number; cards_mature: number; practice_attempts: number }
      }
    }
    expect(body.code).toBe(0)
    expect(body.data.health.words).toBe(100)
    expect(body.data.grammar).toHaveLength(1)
    expect(body.data.review.total_due).toBe(5)
    expect(body.data.overview.words_total).toBe(10)
    expect(body.data.overview.cards_mature).toBe(4)
    expect(body.data.overview.practice_attempts).toBe(20)
    expect(db.listGrammar).toHaveBeenCalledWith({
      lang: 'all',
      level: 'all',
      q: '',
      limit: 3,
      offset: 0
    })
  })

  it('rejects unauthenticated requests', async () => {
    const app = createApp(makeDb(), { password: 'pw', sessionSecret: secret, secureCookies: false })
    const res = await app.request('/api/dashboard')
    expect(res.status).toBe(401)
  })
})
