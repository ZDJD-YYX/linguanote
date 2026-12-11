import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { streamSSE } from 'hono/streaming'
import type { Db } from './db.js'
import { LoginLimiter, createSessionToken, verifyPassword, verifySessionToken } from './auth.js'
import { SESSION_COOKIE, config } from './config.js'
import {
  AiError,
  aiEnabled,
  configureAi,
  explainText,
  generateDrama,
  generateScenario,
  gradeTranslation,
  streamChat,
  type AiConfig
} from './ai.js'

interface AppOptions {
  password?: string
  sessionSecret?: string
  sessionTtlSeconds?: number
  secureCookies?: boolean
  publicMode?: boolean
  ai?: Partial<AiConfig>
}

const ERROR_MESSAGES: Record<number, string> = {
  40001: '参数错误',
  40002: '请求体过大',
  40101: '未登录或会话失效',
  40102: '密码错误',
  40103: '尝试次数过多，已临时锁定',
  40401: '资源不存在',
  42901: '请求过于频繁',
  50001: '服务内部错误'
}

function ok<T>(data: T) {
  return { code: 0, message: 'ok', data }
}

function fail(code: number, message?: string, extra?: Record<string, unknown>) {
  return { code, message: message ?? ERROR_MESSAGES[code] ?? '未知错误', data: extra ?? null }
}

export function createApp(db: Db, options: AppOptions = {}) {
  const app = new Hono()
  const password = options.password ?? config.password
  const publicMode = options.publicMode ?? config.publicMode
  const sessionSecret = options.sessionSecret ?? config.sessionSecret
  const sessionTtl = options.sessionTtlSeconds ?? config.sessionTtlSeconds
  const secureCookies = options.secureCookies ?? config.secureCookies
  const limiter = new LoginLimiter()
  if (options.ai) configureAi(options.ai)

  // Per-isolate public-mode rate limit: raises the cost of bulk scraping.
  const publicHits = publicMode ? new Map<string, { count: number; resetAt: number }>() : null

  app.use('/api/*', async (c, next) => {
    if (publicMode && publicHits) {
      const ip =
        c.req.header('cf-connecting-ip') ??
        c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
        'local'
      const now = Date.now()
      const hit = publicHits.get(ip)
      if (!hit || hit.resetAt <= now) {
        if (publicHits.size > 5000) {
          for (const [key, value] of publicHits) if (value.resetAt <= now) publicHits.delete(key)
        }
        publicHits.set(ip, { count: 1, resetAt: now + 60_000 })
      } else if (++hit.count > 120) {
        return c.json(fail(42901, '请求过于频繁，请稍后再试'), 429)
      }
      return next()
    }
    const path = c.req.path
    if (path === '/api/auth/login' || path === '/api/health') return next()
    const token = getCookie(c, SESSION_COOKIE)
    if (!token || !(await verifySessionToken(token, sessionSecret))) {
      return c.json(fail(40101), 401)
    }
    await next()
  })

  app.post('/api/auth/login', async (c) => {
    if (publicMode) return c.json(ok({ expires_in: sessionTtl }))
    const source = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
    const lock = limiter.check(source)
    if (lock.locked) return c.json(fail(40103, undefined, { locked_until: lock.until }), 429)
    const body = (await c.req.json().catch(() => null)) as { password?: unknown } | null
    if (!body || typeof body.password !== 'string' || !body.password) {
      return c.json(fail(40001), 400)
    }
    if (!(await verifyPassword(body.password, password))) {
      limiter.fail(source)
      return c.json(fail(40102), 401)
    }
    limiter.reset(source)
    const token = await createSessionToken(sessionSecret, sessionTtl)
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      secure: secureCookies,
      sameSite: 'Lax',
      path: '/',
      maxAge: sessionTtl
    })
    return c.json(ok({ expires_in: sessionTtl }))
  })

  app.post('/api/auth/logout', (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return c.json(ok(null))
  })

  app.get('/api/auth/me', (c) => c.json(ok({ authenticated: true })))

  app.get('/api/search', async (c) => {
    const q = (c.req.query('q') ?? '').trim()
    if (!q || q.length > 100) return c.json(fail(40001), 400)
    const lang = c.req.query('lang') ?? 'all'
    if (!['all', 'en', 'ja', 'ko'].includes(lang)) return c.json(fail(40001), 400)
    const pos = c.req.query('pos') ?? 'all'
    if (!['all', 'noun', 'verb', 'adj', 'adv'].includes(pos)) return c.json(fail(40001), 400)
    const exam = c.req.query('exam') ?? ''
    const limit = Number(c.req.query('limit') ?? 20)
    if (!Number.isFinite(limit) || limit < 1 || limit > 50) return c.json(fail(40001), 400)
    const type = c.req.query('type') ?? 'all'
    if (!['all', 'word', 'grammar', 'note'].includes(type)) return c.json(fail(40001), 400)

    const wordsRaw =
      type === 'all' || type === 'word'
        ? await db.searchWords({ q, lang, pos, exam, limit: limit + 1 })
        : []
    const words = wordsRaw.slice(0, limit)
    const grammarData =
      type === 'all' || type === 'grammar'
        ? await db.listGrammar({ lang, q, limit })
        : { items: [], total: 0 }
    const notesRaw =
      type === 'all' || type === 'note' ? await db.searchNotes(q, limit + 1) : []
    const notes = notesRaw.slice(0, limit)
    c.header('Cache-Control', 'private, max-age=60')
    return c.json(
      ok({
        query: q,
        lang,
        groups: { words, grammar: grammarData.items, notes },
        has_more: {
          words: wordsRaw.length > limit,
          grammar: grammarData.total > limit,
          notes: notesRaw.length > limit
        }
      })
    )
  })

  app.get('/api/words/lookup', async (c) => {
    const term = (c.req.query('term') ?? '').trim()
    if (!term || term.length > 100) return c.json(fail(40001), 400)
    const lang = c.req.query('lang') ?? 'all'
    const word = await db.lookupWord(term, lang)
    if (!word) return c.json(fail(40401), 404)
    return c.json(ok(word))
  })

  app.get('/api/words/:id', async (c) => {
    const id = Number(c.req.param('id'))
    if (!Number.isInteger(id) || id <= 0) return c.json(fail(40001), 400)
    const word = await db.getWord(id)
    if (!word) return c.json(fail(40401), 404)
    return c.json(ok(word))
  })

  app.get('/api/grammar', async (c) => {
    const limit = Number(c.req.query('limit') ?? 20)
    const offset = Number(c.req.query('offset') ?? 0)
    if (!Number.isFinite(limit) || limit < 1 || limit > 50) return c.json(fail(40001), 400)
    if (!Number.isFinite(offset) || offset < 0) return c.json(fail(40001), 400)
    const result = await db.listGrammar({
      lang: c.req.query('lang') ?? 'all',
      level: c.req.query('level') ?? 'all',
      q: c.req.query('q') ?? '',
      limit,
      offset
    })
    return c.json(ok(result))
  })

  app.get('/api/words/:id/relations', async (c) => {
    const id = Number(c.req.param('id'))
    if (!Number.isInteger(id) || id <= 0) return c.json(fail(40001), 400)
    if (!(await db.getWord(id))) return c.json(fail(40401), 404)
    return c.json(ok(await db.getRelations(id)))
  })

  app.get('/api/words/:id/conjugations', async (c) => {
    const id = Number(c.req.param('id'))
    if (!Number.isInteger(id) || id <= 0) return c.json(fail(40001), 400)
    const result = await db.getConjugations(id)
    if (!result) return c.json(fail(40401), 404)
    return c.json(ok(result))
  })

  app.get('/api/practice/questions', async (c) => {
    const lang = c.req.query('lang') ?? 'all'
    if (!['all', 'en', 'ja', 'ko'].includes(lang)) return c.json(fail(40001), 400)
    const type = c.req.query('type') ?? 'all'
    if (!['all', 'choice', 'fill', 'translate'].includes(type)) return c.json(fail(40001), 400)
    const limit = Number(c.req.query('limit') ?? 20)
    if (!Number.isFinite(limit) || limit < 1 || limit > 50) return c.json(fail(40001), 400)
    const grammarId = c.req.query('grammar_id')
    const grammarFilter =
      grammarId !== undefined && grammarId !== '' ? Number(grammarId) : undefined
    if (grammarFilter !== undefined && (!Number.isInteger(grammarFilter) || grammarFilter <= 0)) {
      return c.json(fail(40001), 400)
    }
    const wordId = c.req.query('word_id')
    const wordFilter = wordId !== undefined && wordId !== '' ? Number(wordId) : undefined
    if (wordFilter !== undefined && (!Number.isInteger(wordFilter) || wordFilter <= 0)) {
      return c.json(fail(40001), 400)
    }
    return c.json(
      ok(await db.listPracticeQuestions({ lang, type, limit, grammarId: grammarFilter, wordId: wordFilter }))
    )
  })

  app.get('/api/practice/questions/:id', async (c) => {
    const id = Number(c.req.param('id'))
    if (!Number.isInteger(id) || id <= 0) return c.json(fail(40001), 400)
    const question = await db.getPracticeQuestion(id)
    if (!question) return c.json(fail(40401), 404)
    return c.json(ok(question))
  })

  app.post('/api/practice/answer', async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { question_id?: unknown; answer?: unknown }
      | null
    if (
      !body ||
      typeof body.question_id !== 'number' ||
      !Number.isInteger(body.question_id) ||
      typeof body.answer !== 'string' ||
      !body.answer.trim() ||
      body.answer.length > 2000
    ) {
      return c.json(fail(40001), 400)
    }
    const meta = await db.getPracticeQuestionMeta(body.question_id)
    if (!meta) return c.json(fail(40401), 404)
    let override: { isCorrect: boolean; score: number; feedback: string; grading: string } | undefined
    if (meta.type === 'translate' && aiEnabled()) {
      const quota = await db.getAiQuota()
      if (quota.used < quota.limit) {
        try {
          const graded = await gradeTranslation({
            answer: body.answer,
            reference: meta.answer,
            lang: meta.lang
          })
          try {
            await db.consumeAiQuota()
          } catch (error) {
            console.error('[ai-quota] grade consume failed', error)
          }
          override = {
            isCorrect: graded.score >= 60,
            score: graded.score,
            feedback: `AI 批改（${graded.score} 分）：${graded.feedback}`,
            grading: 'AI 批改'
          }
        } catch {
          override = undefined
        }
      }
    }
    const result = await db.answerPractice(body.question_id, body.answer, override)
    if (!result) return c.json(fail(40401), 404)
    return c.json(ok(result))
  })

  app.get('/api/ai/quota', async (c) => c.json(ok(await db.getAiQuota())))

  app.post('/api/ai/explain', async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { text?: unknown; lang?: unknown; context?: unknown; mode?: unknown }
      | null
    if (
      !body ||
      typeof body.text !== 'string' ||
      !body.text.trim() ||
      body.text.length > 4000 ||
      typeof body.lang !== 'string' ||
      !['en', 'ja', 'ko'].includes(body.lang) ||
      (body.context !== undefined && (typeof body.context !== 'string' || body.context.length > 500)) ||
      (body.mode !== undefined && body.mode !== 'explain' && body.mode !== 'examples' && body.mode !== 'translate')
    ) {
      return c.json(fail(40001), 400)
    }
    if (!aiEnabled()) return c.json(fail(50301, 'AI 未配置'), 503)
    const quota = await db.getAiQuota()
    if (quota.used >= quota.limit) return c.json(fail(42902), 429)
    try {
      const text = await explainText({
        text: body.text,
        lang: body.lang,
        context: typeof body.context === 'string' ? body.context : undefined,
        mode: body.mode === 'examples' ? 'examples' : body.mode === 'translate' ? 'translate' : 'explain'
      })
      let nextQuota = quota
      try {
        nextQuota = await db.consumeAiQuota()
      } catch (error) {
        console.error('[ai-quota] explain consume failed', error)
      }
      return c.json(ok({ text, quota: nextQuota }))
    } catch (error) {
      const aiError = error instanceof AiError ? error : new AiError(50301, 'AI 服务暂不可用')
      console.error('[ai-explain]', aiError.code, aiError.message)
      return c.json(fail(aiError.code, aiError.message), aiError.code === 42902 ? 429 : 503)
    }
  })

  app.post('/api/ai/scenario', async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { task?: unknown; deadline?: unknown; lang?: unknown }
      | null
    if (
      !body ||
      typeof body.task !== 'string' ||
      body.task.trim().length < 2 ||
      body.task.length > 240 ||
      (body.deadline !== undefined && (typeof body.deadline !== 'string' || body.deadline.length > 80)) ||
      typeof body.lang !== 'string' ||
      !['en', 'ja', 'ko'].includes(body.lang)
    ) {
      return c.json(fail(40001), 400)
    }
    if (!aiEnabled()) return c.json(fail(50301, 'AI 未配置'), 503)
    const quota = await db.getAiQuota()
    if (quota.used >= quota.limit) return c.json(fail(42902), 429)
    try {
      const scenario = await generateScenario({
        task: body.task.trim(),
        deadline: typeof body.deadline === 'string' ? body.deadline.trim() : '',
        lang: body.lang as 'en' | 'ja' | 'ko'
      })
      let nextQuota = quota
      try {
        nextQuota = await db.consumeAiQuota()
      } catch (error) {
        console.error('[ai-quota] scenario consume failed', error)
      }
      return c.json(ok({ scenario, quota: nextQuota }))
    } catch (error) {
      const aiError = error instanceof AiError ? error : new AiError(50301, '场景生成暂不可用')
      console.error('[ai-scenario]', aiError.code, aiError.message)
      return c.json(fail(aiError.code, aiError.message), aiError.code === 42902 ? 429 : 503)
    }
  })

  app.post('/api/ai/drama', async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | {
          lang?: unknown
          target_label?: unknown
          prompt?: unknown
          correct_answer?: unknown
          last_answer?: unknown
          explanation?: unknown
        }
      | null
    if (
      !body ||
      typeof body.lang !== 'string' ||
      !['en', 'ja', 'ko'].includes(body.lang) ||
      typeof body.target_label !== 'string' ||
      body.target_label.trim().length < 1 ||
      body.target_label.length > 120 ||
      typeof body.prompt !== 'string' ||
      body.prompt.trim().length < 2 ||
      body.prompt.length > 1000 ||
      typeof body.correct_answer !== 'string' ||
      body.correct_answer.trim().length < 1 ||
      body.correct_answer.length > 1000 ||
      (body.last_answer !== undefined && (typeof body.last_answer !== 'string' || body.last_answer.length > 1000)) ||
      (body.explanation !== undefined && (typeof body.explanation !== 'string' || body.explanation.length > 2000))
    ) {
      return c.json(fail(40001), 400)
    }
    if (!aiEnabled()) return c.json(fail(50301, 'AI 未配置'), 503)
    const quota = await db.getAiQuota()
    if (quota.used >= quota.limit) return c.json(fail(42902), 429)
    try {
      const drama = await generateDrama({
        lang: body.lang as 'en' | 'ja' | 'ko',
        target_label: body.target_label.trim(),
        prompt: body.prompt.trim(),
        correct_answer: body.correct_answer.trim(),
        last_answer: typeof body.last_answer === 'string' ? body.last_answer.trim() : '',
        explanation: typeof body.explanation === 'string' ? body.explanation.trim() : ''
      })
      let nextQuota = quota
      try {
        nextQuota = await db.consumeAiQuota()
      } catch (error) {
        console.error('[ai-quota] drama consume failed', error)
      }
      return c.json(ok({ drama, quota: nextQuota }))
    } catch (error) {
      const aiError = error instanceof AiError ? error : new AiError(50301, '短剧生成暂不可用')
      console.error('[ai-drama]', aiError.code, aiError.message)
      return c.json(fail(aiError.code, aiError.message), aiError.code === 42902 ? 429 : 503)
    }
  })

  app.post('/api/ai/chat', async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { scene?: unknown; lang?: unknown; messages?: unknown; correct?: unknown; support?: unknown }
      | null
    const validScene = ['restaurant', 'interview', 'travel', 'daily']
    if (
      !body ||
      typeof body.scene !== 'string' ||
      !validScene.includes(body.scene) ||
      typeof body.lang !== 'string' ||
      !['en', 'ja', 'ko'].includes(body.lang) ||
      !Array.isArray(body.messages) ||
      body.messages.length > 20 ||
      (body.correct !== undefined && typeof body.correct !== 'boolean') ||
      (body.support !== undefined && body.support !== 'low' && body.support !== 'medium' && body.support !== 'high')
    ) {
      return c.json(fail(40001), 400)
    }
    const messages = body.messages
      .filter(
        (item): item is { role: 'user' | 'assistant'; content: string } =>
          Boolean(item) &&
          typeof item === 'object' &&
          ((item as { role?: unknown }).role === 'user' ||
            (item as { role?: unknown }).role === 'assistant') &&
          typeof (item as { content?: unknown }).content === 'string' &&
          (item as { content: string }).content.length > 0 &&
          (item as { content: string }).content.length <= 1000
      )
      .map((item) => ({ role: item.role, content: item.content }))
    if (!messages.length) return c.json(fail(40001), 400)
    if (!aiEnabled()) return c.json(fail(50301, 'AI 未配置'), 503)
    const quota = await db.getAiQuota()
    if (quota.used >= quota.limit) return c.json(fail(42902), 429)

    return streamSSE(c, async (stream) => {
      try {
        await streamChat(
          {
            scene: body.scene as string,
            lang: body.lang as string,
            messages,
            correct: body.correct !== false,
            support: body.support === 'low' || body.support === 'high' ? body.support : 'medium'
          },
          (delta) => stream.writeSSE({ event: 'delta', data: JSON.stringify({ text: delta }) })
        )
        let nextQuota = quota
        try {
          nextQuota = await db.consumeAiQuota()
        } catch (error) {
          console.error('[ai-quota] chat consume failed', error)
        }
        await stream.writeSSE({ event: 'done', data: JSON.stringify({ quota: nextQuota }) })
      } catch (error) {
        const aiError = error instanceof AiError ? error : new AiError(50301, 'AI 对话暂不可用')
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({ code: aiError.code, message: aiError.message })
        })
      }
    })
  })

  app.get('/api/practice/mistakes', async (c) => {
    const lang = c.req.query('lang') ?? 'all'
    if (!['all', 'en', 'ja', 'ko'].includes(lang)) return c.json(fail(40001), 400)
    const mastered = c.req.query('mastered') ?? '0'
    if (!['0', '1', 'all'].includes(mastered)) return c.json(fail(40001), 400)
    return c.json(ok(await db.listPracticeMistakes({ lang, mastered })))
  })

  app.get('/api/grammar/:id', async (c) => {
    const id = Number(c.req.param('id'))
    if (!Number.isInteger(id) || id <= 0) return c.json(fail(40001), 400)
    const grammar = await db.getGrammar(id)
    if (!grammar) return c.json(fail(40401), 404)
    return c.json(ok(grammar))
  })

  app.get('/api/notes', async (c) => {
    const targetType = c.req.query('target_type')
    const targetId = Number(c.req.query('target_id') ?? 0)
    const q = c.req.query('q') ?? ''
    const result = await db.listNotes({
      target_type: targetType,
      target_id: Number.isInteger(targetId) && targetId > 0 ? targetId : undefined,
      q
    })
    return c.json(ok(result))
  })

  app.post('/api/notes', async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { target_type?: unknown; target_id?: unknown; content?: unknown }
      | null
    if (
      !body ||
      typeof body.target_type !== 'string' ||
      typeof body.target_id !== 'number' ||
      typeof body.content !== 'string' ||
      !body.content.trim()
    ) {
      return c.json(fail(40001), 400)
    }
    const note = await db.createNote({
      target_type: body.target_type,
      target_id: body.target_id,
      content: body.content
    })
    if (!note) return c.json(fail(40001, '笔记目标不存在或内容不合法'), 400)
    return c.json(ok(note))
  })

  app.patch('/api/notes/:id', async (c) => {
    const id = Number(c.req.param('id'))
    if (!Number.isInteger(id) || id <= 0) return c.json(fail(40001), 400)
    const body = (await c.req.json().catch(() => null)) as { content?: unknown } | null
    if (!body || typeof body.content !== 'string') return c.json(fail(40001), 400)
    const note = await db.updateNote(id, body.content)
    if (!note) return c.json(fail(40001, '笔记不存在或内容不合法'), 400)
    return c.json(ok(note))
  })

  app.delete('/api/notes/:id', async (c) => {
    const id = Number(c.req.param('id'))
    if (!Number.isInteger(id) || id <= 0) return c.json(fail(40001), 400)
    if (!(await db.deleteNote(id))) return c.json(fail(40401), 404)
    return c.json(ok(null))
  })

  app.get('/api/wordbook', async (c) => {
    const limit = Number(c.req.query('limit') ?? 50)
    const offset = Number(c.req.query('offset') ?? 0)
    const sort = c.req.query('sort') ?? 'added_desc'
    if (!['added_desc', 'due_asc', 'alpha_asc'].includes(sort)) return c.json(fail(40001), 400)
    const q = (c.req.query('q') ?? '').slice(0, 100)
    if (
      !Number.isFinite(limit) ||
      limit < 1 ||
      limit > 200 ||
      !Number.isFinite(offset) ||
      offset < 0
    ) {
      return c.json(fail(40001), 400)
    }
    return c.json(
      ok(
        await db.listWordbook({
          lang: c.req.query('lang') ?? 'all',
          tag: c.req.query('tag') ?? '',
          q,
          sort,
          limit,
          offset
        })
      )
    )
  })

  app.get('/api/wordbook/export', async (c) => {
    const lang = c.req.query('lang') ?? 'all'
    if (!['all', 'en', 'ja', 'ko'].includes(lang)) return c.json(fail(40001), 400)
    const csv = await db.exportWordbookCsv(lang)
    return c.body(csv, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="linguanote-wordbook.csv"'
    })
  })

  app.post('/api/wordbook/import', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { csv?: unknown } | null
    if (!body || typeof body.csv !== 'string' || !body.csv.trim()) {
      return c.json(fail(40001, '缺少 CSV 内容'), 400)
    }
    try {
      return c.json(ok(await db.importWordbookCsv(body.csv)))
    } catch (error) {
      return c.json(fail(40001, error instanceof Error ? error.message : 'CSV 导入失败'), 400)
    }
  })

  app.post('/api/wordbook', async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { word_id?: unknown; source_context?: unknown }
      | null
    if (
      !body ||
      typeof body.word_id !== 'number' ||
      !Number.isInteger(body.word_id) ||
      body.word_id <= 0
    ) {
      return c.json(fail(40001), 400)
    }
    const result = await db.addWordbook(
      body.word_id,
      typeof body.source_context === 'string' ? body.source_context : ''
    )
    if (!result) return c.json(fail(40401), 404)
    return c.json(ok(result))
  })

  app.patch('/api/wordbook/:wordId', async (c) => {
    const wordId = Number(c.req.param('wordId'))
    if (!Number.isInteger(wordId) || wordId <= 0) return c.json(fail(40001), 400)
    const body = (await c.req.json().catch(() => null)) as { tag?: unknown } | null
    if (!body || typeof body.tag !== 'string' || body.tag.length > 120) {
      return c.json(fail(40001), 400)
    }
    if (!(await db.setWordbookTag(wordId, body.tag))) return c.json(fail(40401), 404)
    return c.json(ok(null))
  })

  app.delete('/api/wordbook/:wordId', async (c) => {
    const wordId = Number(c.req.param('wordId'))
    if (!Number.isInteger(wordId) || wordId <= 0) return c.json(fail(40001), 400)
    if (!(await db.removeWordbook(wordId))) return c.json(fail(40401), 404)
    return c.json(ok(null))
  })

  app.get('/api/review/queue', async (c) => {
    const limit = Number(c.req.query('limit') ?? 30)
    if (!Number.isFinite(limit) || limit < 1 || limit > 50) return c.json(fail(40001), 400)
    const lang = c.req.query('lang') ?? 'all'
    if (!['all', 'en', 'ja', 'ko'].includes(lang)) return c.json(fail(40001), 400)
    return c.json(ok(await db.reviewQueue(limit, lang)))
  })

  app.post('/api/review/answer', async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { card_id?: unknown; rating?: unknown }
      | null
    if (
      !body ||
      typeof body.card_id !== 'number' ||
      !Number.isInteger(body.card_id) ||
      typeof body.rating !== 'number' ||
      ![1, 2, 3, 4].includes(body.rating)
    ) {
      return c.json(fail(40001), 400)
    }
    const result = await db.reviewAnswer(body.card_id, body.rating)
    if (!result) return c.json(fail(40401), 404)
    return c.json(ok(result))
  })

  app.get('/api/review/summary', async (c) => c.json(ok(await db.reviewSummary())))

  app.get('/api/review/radar', async (c) => {
    const limit = Number(c.req.query('limit') ?? 8)
    if (!Number.isFinite(limit) || limit < 1 || limit > 20) return c.json(fail(40001), 400)
    return c.json(ok(await db.reviewRadar(limit)))
  })

  app.get('/api/dashboard', async (c) => {
    const [health, grammar, review, overview] = await Promise.all([
      db.health(),
      db.listGrammar({ lang: 'all', level: 'all', q: '', limit: 3, offset: 0 }),
      db.reviewSummary(),
      db.statsOverview()
    ])
    c.header('Cache-Control', 'private, max-age=45')
    return c.json(ok({ health, grammar: grammar.items, review, overview }))
  })

  app.get('/api/stats/overview', async (c) => c.json(ok(await db.statsOverview())))

  app.get('/api/stats/heatmap', async (c) => {
    const days = Number(c.req.query('days') ?? 182)
    if (!Number.isFinite(days)) return c.json(fail(40001), 400)
    return c.json(ok(await db.statsHeatmap(Math.round(days))))
  })

  app.get('/api/stats/daily', async (c) => {
    const days = Number(c.req.query('days') ?? 7)
    if (!Number.isFinite(days)) return c.json(fail(40001), 400)
    return c.json(ok(await db.statsDaily(Math.round(days))))
  })

  app.get('/api/settings', async (c) => c.json(ok(await db.getSettings())))

  app.patch('/api/settings', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') return c.json(fail(40001), 400)
    try {
      return c.json(ok(await db.updateSettings(body)))
    } catch (error) {
      return c.json(fail(40001, error instanceof Error ? error.message : '设置不合法'), 400)
    }
  })

  app.get('/api/health', async (c) => {
    const health = await db.health()
    return c.json(
      ok({ db: health.up ? 'up' : 'down', version: '0.1.0', ...health }),
      health.up ? 200 : 503
    )
  })

  app.notFound((c) => c.json(fail(40401), 404))
  app.onError((error, c) => {
    console.error('[api-error]', error)
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('daily row write limit')) {
      return c.json(
        fail(50001, '今日数据库写入额度已用完，本次操作未保存；额度将于北京时间 08:00 重置'),
        503
      )
    }
    if (message.includes('daily row read limit') || message.includes('daily read limit')) {
      return c.json(
        fail(50001, '今日数据库读取额度已用完，请于北京时间 08:00 后重试'),
        503
      )
    }
    return c.json(fail(50001), 500)
  })

  return app
}
