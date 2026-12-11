import { DatabaseSync } from 'node:sqlite'
import type {
  ConjugationForm,
  CsvImportFailure,
  CsvImportResult,
  DailyPoint,
  Example,
  GrammarDetail,
  GrammarList,
  GrammarSummary,
  HeatmapPoint,
  Lang,
  NoteList,
  NoteSummary,
  PracticeAnswerResult,
  PracticeMistake,
  PracticeMistakeList,
  PracticeQuestion,
  RadarResponse,
  RelatedWord,
  ReviewAnswer,
  ReviewByLang,
  ReviewQueue,
  ReviewSummary,
  Sense,
  SettingsData,
  StatsOverview,
  WordDetail,
  WordRelations,
  WordSummary,
  WordbookList
} from '../shared/types.js'
import {
  escapeLike,
  ftsPhrase,
  mergeCandidates,
  normalizeQuery,
  prefixUpperBound,
  toExamLike,
  toPosLike
} from './search.js'
import { commonPrefix, formSearch, isLatinQuery } from './forms.js'
import { emptyCardState, scheduleCard, type CardRow } from './fsrs.js'
import { parseCsv, toCsv } from './csv.js'
import { conjugationsFor } from './conjugation/index.js'
import { gradePracticeAnswer } from './practice.js'
import { buildRadarCard, sortRadarCards, type RadarRow } from './radar.js'

interface WordRow {
  id: number
  lang: string
  headword: string
  reading: string
  romaji: string
  ipa: string
  pos_tags: string
  exam_tags: string
  freq_rank: number
  source: string
}

interface GrammarRow {
  id: number
  lang: string
  title: string
  level: string
  structure: string
  meaning_zh: string
  formation: string
  pitfalls: string
  tags: string
}

function parseArray(value: string | null | undefined): string[] {
  if (!value) return []
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

function toSummary(row: {
  id: number
  lang: string
  headword: string
  reading: string
  pos_tags: string
  exam_tags: string
  gloss: string | null
  gloss_lang: string | null
}): WordSummary {
  return {
    id: Number(row.id),
    lang: row.lang as Lang,
    headword: row.headword,
    reading: row.reading,
    pos_tags: parseArray(row.pos_tags),
    exam_tags: parseArray(row.exam_tags),
    gloss: row.gloss ?? '',
    gloss_lang: row.gloss_lang === 'en' ? 'en' : 'zh'
  }
}

function toGrammarSummary(row: GrammarRow): GrammarSummary {
  return {
    id: Number(row.id),
    lang: row.lang as Lang,
    title: row.title,
    level: row.level as GrammarSummary['level'],
    meaning_zh: row.meaning_zh,
    structure: row.structure,
    tags: parseArray(row.tags)
  }
}

interface NoteRow {
  id: number
  target_type: string
  target_id: number
  content: string
  updated_at: string
  target_label: string | null
  lang: string | null
}

interface CardDbRow extends CardRow {
  last_review_at: string | null
}

function toNote(row: NoteRow): NoteSummary {
  return {
    id: Number(row.id),
    target_type: row.target_type === 'grammar' ? 'grammar' : 'word',
    target_id: Number(row.target_id),
    content: row.content,
    target_label: row.target_label ?? '',
    lang: (row.lang ?? 'en') as Lang,
    updated_at: row.updated_at
  }
}

function localDateKey(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function shiftDateKey(key: string, delta: number): string {
  const [year, month, day] = key.split('-').map(Number)
  return localDateKey(new Date(year, month - 1, day + delta))
}

function emptyByLang(): ReviewByLang {
  return { en: 0, ja: 0, ko: 0 }
}

function mergeTags(existing: string, incoming: string): string {
  const seen = new Set<string>()
  const parts: string[] = []
  for (const chunk of `${existing};${incoming}`.split(/[;；,，]/)) {
    const tag = chunk.trim()
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    parts.push(tag)
  }
  return parts.join('; ').slice(0, 120)
}

export function createDb(dbPath: string) {
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA foreign_keys = ON;')

  const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/

  function searchWords(params: {
    q: string
    lang?: string
    pos?: string
    exam?: string
    limit?: number
  }): WordSummary[] {
    const query = normalizeQuery(params.q)
    const limit = Math.min(Math.max(params.limit ?? 20, 1), 60)
    const base: string[] = []
    const baseArgs: Array<string> = []
    if (params.lang && params.lang !== 'all') {
      base.push('w.lang = ?')
      baseArgs.push(params.lang)
    } else {
      base.push("w.lang IN ('en','ja','ko')")
    }
    const posLike = params.pos && params.pos !== 'all' ? toPosLike(params.pos) : null
    if (posLike) {
      base.push('w.pos_cats LIKE ?')
      baseArgs.push(posLike)
    }
    const examLike = params.exam ? toExamLike(params.exam) : null
    if (examLike) {
      base.push('w.exam_tags LIKE ?')
      baseArgs.push(examLike)
    }
    const where = (extra: string) => {
      const parts = [...base, extra]
      return parts.length ? 'WHERE ' + parts.join(' AND ') : ''
    }

    const bound = prefixUpperBound(query)
    const exactNormRows = db
      .prepare(`SELECT w.id, w.freq_rank, w.lang FROM words w ${where('w.normalized = ?')} LIMIT 50`)
      .all(...baseArgs, query) as Array<{ id: number; freq_rank: number; lang: string }>
    const exactReadingRows = db
      .prepare(`SELECT w.id, w.freq_rank, w.lang FROM words w ${where('w.reading = ?')} LIMIT 50`)
      .all(...baseArgs, query) as Array<{ id: number; freq_rank: number; lang: string }>
    const exactRows = [...exactNormRows, ...exactReadingRows]

    const formInfo = formSearch(query)
    const hasEnglishExact = exactRows.some((row) => row.lang === 'en')
    const allowRomanization =
      params.lang !== 'en' &&
      (params.lang === 'ja' || params.lang === 'ko' || !hasEnglishExact)
    const lemmaForms = formInfo.lemma.slice(0, 24)
    const lemmaPlaceholders = lemmaForms.map(() => '?').join(',')
    const lemmaNormRows = lemmaForms.length
      ? (db
          .prepare(
            `SELECT w.id, w.freq_rank FROM words w INDEXED BY idx_words_lang_norm ${where(
              `w.normalized IN (${lemmaPlaceholders})`
            )} LIMIT 60`
          )
          .all(...baseArgs, ...lemmaForms) as Array<{ id: number; freq_rank: number }>)
      : []
    const lemmaReadingRows = lemmaForms.length
      ? (db
          .prepare(
            `SELECT w.id, w.freq_rank FROM words w INDEXED BY idx_words_lang_reading ${where(
              `w.reading IN (${lemmaPlaceholders})`
            )} LIMIT 60`
          )
          .all(...baseArgs, ...lemmaForms) as Array<{ id: number; freq_rank: number }>)
      : []
    const lemmaRows = [...lemmaNormRows, ...lemmaReadingRows]
    const romanForms = allowRomanization ? formInfo.romanized.slice(0, 24) : []
    const romanPlaceholders = romanForms.map(() => '?').join(',')
    const romanNormRows = romanForms.length
      ? (db
          .prepare(
            `SELECT w.id, w.freq_rank FROM words w INDEXED BY idx_words_lang_norm ${where(
              `w.normalized IN (${romanPlaceholders})`
            )} LIMIT 60`
          )
          .all(...baseArgs, ...romanForms) as Array<{ id: number; freq_rank: number }>)
      : []
    const romanReadingRows = romanForms.length
      ? (db
          .prepare(
            `SELECT w.id, w.freq_rank FROM words w INDEXED BY idx_words_lang_reading ${where(
              `w.reading IN (${romanPlaceholders})`
            )} LIMIT 60`
          )
          .all(...baseArgs, ...romanForms) as Array<{ id: number; freq_rank: number }>)
      : []
    const romanRows = [...romanNormRows, ...romanReadingRows]
    const romanPrefixForms = allowRomanization ? formInfo.romanizedPrefix.slice(0, 8) : []
    let romanPrefixRows: Array<{ id: number; freq_rank: number }> = []
    const romanPrefixRoot = commonPrefix(romanPrefixForms)
    if (romanPrefixRoot.length >= 2) {
      const upper = prefixUpperBound(romanPrefixRoot)
      const normRows = db
        .prepare(
          `SELECT w.id, w.freq_rank, w.headword, w.reading FROM words w INDEXED BY idx_words_lang_norm ${where(
            'w.normalized >= ? AND w.normalized < ?'
          )} LIMIT 80`
        )
        .all(...baseArgs, romanPrefixRoot, upper) as Array<{
        id: number
        freq_rank: number
        headword: string
        reading: string
      }>
      const readingRows = db
        .prepare(
          `SELECT w.id, w.freq_rank, w.headword, w.reading FROM words w INDEXED BY idx_words_lang_reading ${where(
            'w.reading >= ? AND w.reading < ?'
          )} LIMIT 80`
        )
        .all(...baseArgs, romanPrefixRoot, upper) as Array<{
        id: number
        freq_rank: number
        headword: string
        reading: string
      }>
      romanPrefixRows = [...normRows, ...readingRows]
        .filter((row) =>
          romanPrefixForms.some(
            (form) => row.headword.startsWith(form) || row.reading.startsWith(form)
          )
        )
        .map((row) => ({ id: row.id, freq_rank: row.freq_rank }))
    }

    const prefixRows = db
      .prepare(
        `SELECT w.id, w.freq_rank FROM words w ${where(
          '((w.normalized >= ? AND w.normalized < ?) OR (w.reading >= ? AND w.reading < ?))'
        )} ORDER BY w.freq_rank LIMIT 80`
      )
      .all(...baseArgs, query, bound, query, bound) as Array<{ id: number; freq_rank: number }>

    let fallbackRows: Array<{ id: number; freq_rank: number }> = []
    let fallbackSecondaryRows: Array<{ id: number; freq_rank: number }> = []
    let glossPrefixRows: Array<{ id: number; freq_rank: number }> = []
    const latinAcrossLangs = isLatinQuery(query) && (!params.lang || params.lang === 'all')
    if (query.length >= 3) {
      fallbackRows = db
        .prepare(
          `SELECT w.id, w.freq_rank FROM words_fts JOIN words w ON w.id = words_fts.rowid ${where(
            latinAcrossLangs ? "words_fts MATCH ? AND w.lang = 'en'" : 'words_fts MATCH ?'
          )} LIMIT 80`
        )
        .all(...baseArgs, ftsPhrase(query)) as Array<{ id: number; freq_rank: number }>
      if (latinAcrossLangs) {
        fallbackSecondaryRows = db
          .prepare(
            `SELECT w.id, w.freq_rank FROM words_fts JOIN words w ON w.id = words_fts.rowid ${where(
              "words_fts MATCH ? AND w.lang IN ('ja','ko')"
            )} LIMIT 60`
          )
          .all(...baseArgs, ftsPhrase(query)) as Array<{ id: number; freq_rank: number }>
      }
    } else if (CJK.test(query)) {
      glossPrefixRows = db
        .prepare(
          `SELECT DISTINCT w.id, w.freq_rank FROM senses s INDEXED BY idx_senses_gloss JOIN words w ON w.id = s.word_id ${where(
            's.gloss_zh >= ? AND s.gloss_zh < ?'
          )} ORDER BY w.freq_rank LIMIT 40`
        )
        .all(...baseArgs, query, bound) as Array<{ id: number; freq_rank: number }>
    }

    const exactIds = new Set(exactRows.map((row) => Number(row.id)))
    const lemmaOnlyIds = new Set(
      [...lemmaRows, ...romanRows]
        .map((row) => Number(row.id))
        .filter((id) => !exactIds.has(id))
    )
    const ids = mergeCandidates([
      { score: 5, rows: exactRows },
      { score: 4.8, rows: lemmaRows },
      { score: 4.6, rows: romanRows },
      { score: 4, rows: prefixRows },
      { score: 3.9, rows: romanPrefixRows },
      { score: 3.6, rows: glossPrefixRows },
      { score: 3, rows: fallbackRows },
      { score: 2.7, rows: fallbackSecondaryRows }
    ]).slice(0, limit)
    if (!ids.length) return []

    const placeholders = ids.map(() => '?').join(',')
    const rows = db
      .prepare(
        `SELECT w.id, w.lang, w.headword, w.reading, w.pos_tags, w.exam_tags,
          (SELECT s.gloss_zh FROM senses s WHERE s.word_id = w.id ORDER BY s.order_no LIMIT 1) AS gloss,
          (SELECT s.gloss_lang FROM senses s WHERE s.word_id = w.id ORDER BY s.order_no LIMIT 1) AS gloss_lang
         FROM words w WHERE w.id IN (${placeholders})`
      )
      .all(...ids) as Array<{
        id: number
        lang: string
        headword: string
        reading: string
        pos_tags: string
        exam_tags: string
        gloss: string | null
        gloss_lang: string | null
      }>

    const byId = new Map(rows.map((row) => [Number(row.id), toSummary(row)]))
    const results = ids.map((id) => byId.get(id)).filter((row): row is WordSummary => Boolean(row))
    for (const result of results) {
      if (lemmaOnlyIds.has(result.id)) result.lemma_match = true
    }
    return results
  }

  function getWord(id: number): WordDetail | null {
    const row = db
      .prepare(
        `SELECT id, lang, headword, reading, romaji, ipa, pos_tags, exam_tags, freq_rank, source
         FROM words WHERE id = ?`
      )
      .get(id) as WordRow | undefined
    if (!row) return null
    const senses = db
      .prepare('SELECT pos, gloss_zh, gloss_lang FROM senses WHERE word_id = ? ORDER BY order_no')
      .all(id) as Array<{ pos: string; gloss_zh: string; gloss_lang: string }>
    const examples = db
      .prepare('SELECT text, translation_zh FROM examples WHERE word_id = ? ORDER BY order_no')
      .all(id) as unknown as Example[]
    const inWordbook = Boolean(db.prepare('SELECT 1 AS found FROM wordbook WHERE word_id = ?').get(id))
    return {
      id: Number(row.id),
      lang: row.lang as Lang,
      headword: row.headword,
      reading: row.reading,
      romaji: row.romaji,
      ipa: row.ipa,
      pos_tags: parseArray(row.pos_tags),
      exam_tags: parseArray(row.exam_tags),
      freq_rank: Number(row.freq_rank),
      source: row.source,
      senses: senses.map<Sense>((sense) => ({
        pos: sense.pos,
        gloss: sense.gloss_zh,
        gloss_lang: sense.gloss_lang === 'en' ? 'en' : 'zh'
      })),
      examples,
      in_wordbook: inWordbook,
      notes: queryNotes('WHERE n.target_type = ? AND n.target_id = ?', ['word', id], 50)
    }
  }

  function lookupWord(term: string, lang?: string): WordSummary | null {
    const results = searchWords({ q: term, lang, limit: 10 })
    const normalized = normalizeQuery(term)
    return results.find((item) => normalizeQuery(item.headword) === normalized) ?? results[0] ?? null
  }

  function listGrammar(params: {
    lang?: string
    level?: string
    q?: string
    limit?: number
    offset?: number
  }): GrammarList {
    const limit = Math.min(Math.max(params.limit ?? 20, 1), 50)
    const offset = Math.max(params.offset ?? 0, 0)
    const clauses: string[] = []
    const args: string[] = []
    if (params.lang && params.lang !== 'all') {
      clauses.push('lang = ?')
      args.push(params.lang)
    }
    if (params.level && params.level !== 'all') {
      clauses.push('level = ?')
      args.push(params.level)
    }
    if (params.q) {
      clauses.push('(title LIKE ? ESCAPE \'\\\' OR meaning_zh LIKE ? ESCAPE \'\\\' OR structure LIKE ? ESCAPE \'\\\')')
      const like = '%' + escapeLike(params.q.trim()) + '%'
      args.push(like, like, like)
    }
    const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : ''
    const total = Number(
      (db.prepare(`SELECT COUNT(*) AS n FROM grammar_points ${where}`).get(...args) as { n: number }).n
    )
    const rows = db
      .prepare(
        `SELECT id, lang, title, level, structure, meaning_zh, formation, pitfalls, tags
         FROM grammar_points ${where} ORDER BY id LIMIT ? OFFSET ?`
      )
      .all(...args, limit, offset) as unknown as GrammarRow[]
    return { items: rows.map(toGrammarSummary), total }
  }

  function getGrammar(id: number): GrammarDetail | null {
    const row = db
      .prepare(
        `SELECT id, lang, title, level, structure, meaning_zh, formation, pitfalls, tags
         FROM grammar_points WHERE id = ?`
      )
      .get(id) as GrammarRow | undefined
    if (!row) return null
    const examples = db
      .prepare('SELECT text, translation_zh FROM examples WHERE grammar_id = ? ORDER BY order_no')
      .all(id) as unknown as Example[]
    return {
      ...toGrammarSummary(row),
      formation: row.formation,
      pitfalls: row.pitfalls,
      examples,
      notes: queryNotes('WHERE n.target_type = ? AND n.target_id = ?', ['grammar', id], 50)
    }
  }

  function queryNotes(where: string, args: Array<string | number>, limit = 100): NoteSummary[] {
    const rows = db
      .prepare(
        `SELECT n.id, n.target_type, n.target_id, n.content, n.updated_at,
          CASE WHEN n.target_type = 'word' THEN w.headword ELSE g.title END AS target_label,
          CASE WHEN n.target_type = 'word' THEN w.lang ELSE g.lang END AS lang
         FROM notes n
         LEFT JOIN words w ON n.target_type = 'word' AND w.id = n.target_id
         LEFT JOIN grammar_points g ON n.target_type = 'grammar' AND g.id = n.target_id
         ${where}
         ORDER BY n.updated_at DESC, n.id DESC
         LIMIT ?`
      )
      .all(...args, limit) as unknown as NoteRow[]
    return rows.map(toNote)
  }

  function targetExists(type: string, id: number): boolean {
    const table = type === 'word' ? 'words' : 'grammar_points'
    return Boolean(db.prepare(`SELECT 1 AS found FROM ${table} WHERE id = ?`).get(id))
  }

  function syncNoteFts(id: number, content: string): void {
    db.prepare('DELETE FROM notes_fts WHERE rowid = ?').run(id)
    db.prepare('INSERT INTO notes_fts (rowid, content) VALUES (?, ?)').run(id, content)
  }

  function listNotes(params: {
    target_type?: string
    target_id?: number
    q?: string
    limit?: number
  }): NoteList {
    const clauses: string[] = []
    const args: Array<string | number> = []
    if (params.target_type === 'word' || params.target_type === 'grammar') {
      clauses.push('n.target_type = ?')
      args.push(params.target_type)
      if (params.target_id) {
        clauses.push('n.target_id = ?')
        args.push(params.target_id)
      }
    }
    if (params.q?.trim()) {
      clauses.push("n.content LIKE ? ESCAPE '\\'")
      args.push('%' + escapeLike(params.q.trim()) + '%')
    }
    const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : ''
    const total = Number(
      (db.prepare(`SELECT COUNT(*) AS n FROM notes n ${where}`).get(...args) as { n: number }).n
    )
    const limit = Math.min(Math.max(params.limit ?? 100, 1), 200)
    return { items: queryNotes(where, args, limit), total }
  }

  function searchNotes(q: string, limit = 20): NoteSummary[] {
    if (!q.trim()) return []
    return queryNotes("WHERE n.content LIKE ? ESCAPE '\\'", ['%' + escapeLike(q.trim()) + '%'], limit)
  }

  function createNote(params: { target_type: string; target_id: number; content: string }): NoteSummary | null {
    const content = params.content.trim()
    if (
      (params.target_type !== 'word' && params.target_type !== 'grammar') ||
      !Number.isInteger(params.target_id) ||
      !content ||
      content.length > 5000 ||
      !targetExists(params.target_type, params.target_id)
    ) {
      return null
    }
    const now = new Date().toISOString()
    const result = db
      .prepare('INSERT INTO notes (target_type, target_id, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(params.target_type, params.target_id, content, now, now)
    const id = Number(result.lastInsertRowid)
    syncNoteFts(id, content)
    return queryNotes('WHERE n.id = ?', [id], 1)[0] ?? null
  }

  function updateNote(id: number, content: string): NoteSummary | null {
    const trimmed = content.trim()
    if (!trimmed || trimmed.length > 5000) return null
    const existing = db.prepare('SELECT id FROM notes WHERE id = ?').get(id) as { id: number } | undefined
    if (!existing) return null
    db.prepare('UPDATE notes SET content = ?, updated_at = ? WHERE id = ?').run(
      trimmed,
      new Date().toISOString(),
      id
    )
    syncNoteFts(id, trimmed)
    return queryNotes('WHERE n.id = ?', [id], 1)[0] ?? null
  }

  function deleteNote(id: number): boolean {
    const existing = db.prepare('SELECT id FROM notes WHERE id = ?').get(id) as { id: number } | undefined
    if (!existing) return false
    db.prepare('DELETE FROM notes WHERE id = ?').run(id)
    db.prepare('DELETE FROM notes_fts WHERE rowid = ?').run(id)
    return true
  }

  function getRelations(wordId: number): WordRelations {
    const rows = db
      .prepare(
        `SELECT r.relation_type, w.id, w.headword, w.reading, w.pos_tags,
          (SELECT s.gloss_zh FROM senses s WHERE s.word_id = w.id ORDER BY s.order_no LIMIT 1) AS gloss
         FROM word_relations r
         JOIN words w ON w.id = r.related_word_id
         WHERE r.word_id = ?
         ORDER BY r.relation_type, r.order_no, w.freq_rank`
      )
      .all(wordId) as unknown as Array<{
      relation_type: string
      id: number
      headword: string
      reading: string
      pos_tags: string
      gloss: string | null
    }>
    const groups: WordRelations['groups'] = { synonym: [], antonym: [], confusable: [] }
    for (const row of rows) {
      if (row.relation_type !== 'synonym' && row.relation_type !== 'antonym' && row.relation_type !== 'confusable') {
        continue
      }
      const item: RelatedWord = {
        id: Number(row.id),
        headword: row.headword,
        reading: row.reading,
        gloss: row.gloss ?? '',
        pos_tags: parseArray(row.pos_tags)
      }
      groups[row.relation_type].push(item)
    }
    return { groups }
  }

  function getSettings(): SettingsData {
    const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>
    const map = new Map(rows.map((row) => [row.key, row.value]))
    return {
      daily_new_limit: Number(map.get('daily_new_limit') ?? 20),
      target_retention: Number(map.get('target_retention') ?? 0.9),
      daily_review_goal: Number(map.get('daily_review_goal') ?? 30),
      reminder_time: map.get('reminder_time') ?? '20:00',
      ai_daily_limit: Number(map.get('ai_daily_limit') ?? 50)
    }
  }

  function updateSettings(patch: Partial<SettingsData>): SettingsData {
    const validators: Record<string, (value: unknown) => boolean> = {
      daily_new_limit: (value) => typeof value === 'number' && value >= 5 && value <= 100,
      target_retention: (value) => typeof value === 'number' && value >= 0.7 && value <= 0.97,
      daily_review_goal: (value) => typeof value === 'number' && value >= 5 && value <= 200,
      reminder_time: (value) => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value),
      ai_daily_limit: (value) => typeof value === 'number' && value >= 10 && value <= 200
    }
    const entries = Object.entries(patch).filter(([key]) => key in validators)
    for (const [key, value] of entries) {
      if (!validators[key](value)) throw new Error(`设置项 ${key} 不合法`)
    }
    const statement = db.prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    const now = new Date().toISOString()
    for (const [key, value] of entries) {
      statement.run(key, String(value), now)
    }
    return getSettings()
  }

  function listWordbook(params: {
    lang?: string
    tag?: string
    q?: string
    sort?: string
    limit?: number
    offset?: number
  }): WordbookList {
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 200)
    const offset = Math.max(params.offset ?? 0, 0)
    const clauses: string[] = []
    const args: string[] = []
    if (params.lang && params.lang !== 'all') {
      clauses.push('w.lang = ?')
      args.push(params.lang)
    }
    if (params.tag?.trim()) {
      clauses.push('b.tag LIKE ?')
      args.push('%' + params.tag.trim() + '%')
    }
    const q = params.q?.trim()
    if (q) {
      clauses.push(
        '(w.normalized LIKE ? OR w.headword LIKE ? OR EXISTS (SELECT 1 FROM senses s WHERE s.word_id = w.id AND s.gloss_zh LIKE ?))'
      )
      const like = '%' + q + '%'
      args.push(like, like, like)
    }
    const orderBy =
      params.sort === 'due_asc'
        ? "COALESCE(c.due_at, '9999') ASC, b.added_at DESC"
        : params.sort === 'alpha_asc'
          ? 'w.headword COLLATE NOCASE ASC'
          : 'b.added_at DESC, b.id DESC'
    const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : ''
    const total = Number(
      (
        db
          .prepare(`SELECT COUNT(*) AS n FROM wordbook b JOIN words w ON w.id = b.word_id ${where}`)
          .get(...args) as { n: number }
      ).n
    )
    const rows = db
      .prepare(
        `SELECT b.word_id, b.tag, b.added_at, w.lang, w.headword, w.reading, w.pos_tags, w.exam_tags,
          (SELECT s.gloss_zh FROM senses s WHERE s.word_id = w.id ORDER BY s.order_no LIMIT 1) AS gloss,
          (SELECT s.gloss_lang FROM senses s WHERE s.word_id = w.id ORDER BY s.order_no LIMIT 1) AS gloss_lang,
          c.state AS card_state, c.due_at
         FROM wordbook b
         JOIN words w ON w.id = b.word_id
         LEFT JOIN cards c ON c.word_id = b.word_id
         ${where}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`
      )
      .all(...args, limit, offset) as unknown as Array<{
      word_id: number
      tag: string
      added_at: string
      lang: string
      headword: string
      reading: string
      pos_tags: string
      exam_tags: string
      gloss: string | null
      gloss_lang: string | null
      card_state: number | null
      due_at: string | null
    }>
    const tagArgs: string[] = []
    let tagWhere = "WHERE b.tag <> ''"
    if (params.lang && params.lang !== 'all') {
      tagWhere += ' AND w.lang = ?'
      tagArgs.push(params.lang)
    }
    const tagRows = db
      .prepare(
        `SELECT DISTINCT b.tag FROM wordbook b JOIN words w ON w.id = b.word_id ${tagWhere} ORDER BY b.tag`
      )
      .all(...tagArgs) as Array<{ tag: string }>
    return {
      total,
      tags: tagRows.map((row) => row.tag),
      items: rows.map((row) => ({
        word: toSummary({
          id: row.word_id,
          lang: row.lang,
          headword: row.headword,
          reading: row.reading,
          pos_tags: row.pos_tags,
          exam_tags: row.exam_tags,
          gloss: row.gloss,
          gloss_lang: row.gloss_lang
        }),
        tag: row.tag,
        added_at: row.added_at,
        card_state: Number(row.card_state ?? 0),
        due_at: row.due_at
      }))
    }
  }

  function insertEmptyCard(wordId: number, lang: string, now: Date): void {
    const card = emptyCardState(now)
    db.prepare(
      `INSERT OR IGNORE INTO cards
        (word_id, lang, state, due_at, stability, difficulty, scheduled_days, learning_steps, reps, lapses, last_review_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      wordId,
      lang,
      card.state,
      card.due_at,
      card.stability,
      card.difficulty,
      card.scheduled_days,
      card.learning_steps,
      card.reps,
      card.lapses,
      card.last_review_at
    )
  }

  function addWordbook(wordId: number, sourceContext = ''): { created: boolean } | null {
    const word = db.prepare('SELECT id, lang FROM words WHERE id = ?').get(wordId) as
      | { id: number; lang: string }
      | undefined
    if (!word) return null
    const existing = db.prepare('SELECT id FROM wordbook WHERE word_id = ?').get(wordId)
    if (existing) return { created: false }
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('INSERT INTO wordbook (word_id, lang, source_context) VALUES (?, ?, ?)').run(
        wordId,
        word.lang,
        sourceContext.slice(0, 500)
      )
      insertEmptyCard(wordId, word.lang, new Date())
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return { created: true }
  }

  function removeWordbook(wordId: number): boolean {
    const existing = db.prepare('SELECT id FROM wordbook WHERE word_id = ?').get(wordId)
    if (!existing) return false
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('DELETE FROM cards WHERE word_id = ?').run(wordId)
      db.prepare('DELETE FROM wordbook WHERE word_id = ?').run(wordId)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return true
  }

  function setWordbookTag(wordId: number, tag: string): boolean {
    const result = db.prepare('UPDATE wordbook SET tag = ? WHERE word_id = ?').run(tag.slice(0, 120), wordId)
    return Number(result.changes) > 0
  }

  function exportWordbookCsv(lang: string): string {
    const where = lang !== 'all' ? 'WHERE w.lang = ?' : ''
    const args = lang !== 'all' ? [lang] : []
    const rows = db
      .prepare(
        `SELECT w.headword, w.reading, w.lang, b.tag, w.exam_tags,
          (SELECT s.gloss_zh FROM senses s WHERE s.word_id = w.id ORDER BY s.order_no LIMIT 1) AS gloss,
          (SELECT e.text FROM examples e WHERE e.word_id = w.id ORDER BY e.order_no LIMIT 1) AS example
         FROM wordbook b JOIN words w ON w.id = b.word_id
         ${where}
         ORDER BY w.lang, w.headword`
      )
      .all(...args) as unknown as Array<{
      headword: string
      reading: string
      lang: string
      tag: string
      exam_tags: string
      gloss: string | null
      example: string | null
    }>
    const output: string[][] = [['headword', 'reading', 'gloss', 'example', 'tags', 'lang']]
    for (const row of rows) {
      const tags = mergeTags(row.tag, parseArray(row.exam_tags).join(';'))
      output.push([row.headword, row.reading, row.gloss ?? '', row.example ?? '', tags, row.lang])
    }
    return toCsv(output)
  }

  function importWordbookCsv(csvText: string): CsvImportResult {
    const rows = parseCsv(csvText)
    if (rows.length < 2) throw new Error('CSV 缺少数据行')
    const header = rows[0].map((cell) => cell.trim().toLowerCase())
    const headwordIndex = header.indexOf('headword')
    const langIndex = header.indexOf('lang')
    if (headwordIndex < 0 || langIndex < 0) throw new Error('CSV 表头缺少 headword 或 lang')
    const readingIndex = header.indexOf('reading')
    const tagsIndex = header.indexOf('tags')
    if (rows.length - 1 > 5000) throw new Error('CSV 行数超过 5000 上限')

    const failed: CsvImportFailure[] = []
    let imported = 0
    let skipped = 0
    const findWord = db.prepare(
      `SELECT id, lang FROM words
       WHERE lang = ? AND normalized = ?
       ORDER BY CASE WHEN reading = ? THEN 0 ELSE 1 END, freq_rank
       LIMIT 1`
    )
    const findBook = db.prepare('SELECT id, tag FROM wordbook WHERE word_id = ?')
    const insertBook = db.prepare('INSERT INTO wordbook (word_id, lang, tag) VALUES (?, ?, ?)')
    const updateTag = db.prepare('UPDATE wordbook SET tag = ? WHERE word_id = ?')

    db.exec('BEGIN IMMEDIATE')
    try {
      rows.slice(1).forEach((cells, index) => {
        const line = index + 2
        const headword = (cells[headwordIndex] ?? '').trim()
        const lang = (cells[langIndex] ?? '').trim().toLowerCase()
        if (!headword) {
          failed.push({ line, reason: 'headword 为空' })
          return
        }
        if (!['en', 'ja', 'ko'].includes(lang)) {
          failed.push({ line, reason: 'lang 非法' })
          return
        }
        const reading = readingIndex >= 0 ? (cells[readingIndex] ?? '').trim() : ''
        const word = findWord.get(lang, normalizeQuery(headword), reading) as
          | { id: number; lang: string }
          | undefined
        if (!word) {
          failed.push({ line, reason: '词条不存在' })
          return
        }
        const tags = tagsIndex >= 0 ? (cells[tagsIndex] ?? '').trim() : ''
        const book = findBook.get(word.id) as { id: number; tag: string } | undefined
        if (book) {
          const merged = mergeTags(book.tag, tags)
          if (merged !== book.tag) updateTag.run(merged, word.id)
          skipped += 1
          return
        }
        insertBook.run(word.id, word.lang, tags.slice(0, 120))
        insertEmptyCard(word.id, word.lang, new Date())
        imported += 1
      })
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return { imported, skipped, failed }
  }

  function dueByLang(nowIso: string): ReviewByLang {
    const result = emptyByLang()
    const rows = db
      .prepare('SELECT lang, COUNT(*) AS n FROM cards WHERE due_at <= ? GROUP BY lang')
      .all(nowIso) as Array<{ lang: string; n: number }>
    for (const row of rows) {
      if (row.lang === 'en' || row.lang === 'ja' || row.lang === 'ko') {
        result[row.lang] = Number(row.n)
      }
    }
    return result
  }

  function newTodayByLang(): ReviewByLang {
    const result = emptyByLang()
    const rows = db
      .prepare(
        `SELECT w.lang, COUNT(*) AS n
         FROM reviews r JOIN cards c ON c.id = r.card_id JOIN words w ON w.id = c.word_id
         WHERE r.state_before = 0 AND date(r.reviewed_at, 'localtime') = date('now', 'localtime')
         GROUP BY w.lang`
      )
      .all() as Array<{ lang: string; n: number }>
    for (const row of rows) {
      if (row.lang === 'en' || row.lang === 'ja' || row.lang === 'ko') {
        result[row.lang] = Number(row.n)
      }
    }
    return result
  }

  function reviewQueue(limit = 30, lang = 'all'): ReviewQueue {
    const settings = getSettings()
    const safeLimit = Math.min(Math.max(limit, 1), 50)
    const now = new Date()
    const nowIso = now.toISOString()
    const due = dueByLang(nowIso)
    const newToday = newTodayByLang()
    const langClause = lang !== 'all' ? ' AND w.lang = ?' : ''
    const rowArgs = lang !== 'all' ? [nowIso, lang] : [nowIso]
    const rows = db
      .prepare(
        `SELECT c.id AS card_id, c.word_id, c.state, c.due_at, c.stability, c.difficulty,
          c.scheduled_days, c.learning_steps, c.reps, c.lapses, c.last_review_at,
          w.lang, w.headword, w.reading, w.pos_tags, w.exam_tags,
          (SELECT s.gloss_zh FROM senses s WHERE s.word_id = w.id ORDER BY s.order_no LIMIT 1) AS gloss,
          (SELECT s.gloss_lang FROM senses s WHERE s.word_id = w.id ORDER BY s.order_no LIMIT 1) AS gloss_lang
         FROM cards c JOIN words w ON w.id = c.word_id
         WHERE c.due_at <= ?${langClause}
         ORDER BY c.due_at ASC
         LIMIT 200`
      )
      .all(...rowArgs) as unknown as Array<{
      card_id: number
      word_id: number
      state: number
      due_at: string
      lang: string
      headword: string
      reading: string
      pos_tags: string
      exam_tags: string
      gloss: string | null
      gloss_lang: string | null
    }>

    const usedNew = emptyByLang()
    const items: ReviewQueue['items'] = []
    for (const row of rows) {
      if (items.length >= safeLimit) break
      const lang = row.lang as Lang
      if (Number(row.state) === 0) {
        const remainingNew = settings.daily_new_limit - newToday[lang]
        if (usedNew[lang] >= remainingNew) continue
        usedNew[lang] += 1
      }
      const senses = db
        .prepare('SELECT pos, gloss_zh, gloss_lang FROM senses WHERE word_id = ? ORDER BY order_no')
        .all(row.word_id) as Array<{ pos: string; gloss_zh: string; gloss_lang: string }>
      const example = db
        .prepare('SELECT text, translation_zh FROM examples WHERE word_id = ? ORDER BY order_no LIMIT 1')
        .get(row.word_id) as Example | undefined
      items.push({
        card_id: Number(row.card_id),
        state: Number(row.state),
        due_at: row.due_at,
        word: toSummary({
          id: row.word_id,
          lang: row.lang,
          headword: row.headword,
          reading: row.reading,
          pos_tags: row.pos_tags,
          exam_tags: row.exam_tags,
          gloss: row.gloss,
          gloss_lang: row.gloss_lang
        }),
        senses: senses.map<Sense>((sense) => ({
          pos: sense.pos,
          gloss: sense.gloss_zh,
          gloss_lang: sense.gloss_lang === 'en' ? 'en' : 'zh'
        })),
        example: example ? { text: example.text, translation_zh: example.translation_zh } : null
      })
    }
    return { items, due_by_lang: due, new_today_by_lang: newToday, daily_new_limit: settings.daily_new_limit }
  }

  function reviewRadar(limit = 8): RadarResponse {
    const safeLimit = Math.min(Math.max(limit, 1), 20)
    const now = new Date()
    const rows = db
      .prepare(
        `SELECT c.id AS card_id, c.state, c.due_at, c.stability, c.difficulty, c.reps, c.lapses,
          c.last_review_at, c.created_at, c.word_id,
          w.lang, w.headword, w.reading, w.pos_tags, w.exam_tags,
          (SELECT s.gloss_zh FROM senses s WHERE s.word_id = w.id ORDER BY s.order_no LIMIT 1) AS gloss,
          (SELECT s.gloss_lang FROM senses s WHERE s.word_id = w.id ORDER BY s.order_no LIMIT 1) AS gloss_lang,
          (SELECT e.text FROM examples e WHERE e.word_id = w.id ORDER BY e.order_no LIMIT 1) AS example_text,
          (SELECT e.translation_zh FROM examples e WHERE e.word_id = w.id ORDER BY e.order_no LIMIT 1) AS example_zh,
          (SELECT COUNT(*) FROM reviews r WHERE r.card_id = c.id AND r.rating = 1
            AND r.reviewed_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days')) AS recent_forgets,
          (SELECT COUNT(*) FROM practice_attempts a JOIN practice_questions q ON q.id = a.question_id
            WHERE q.word_id = c.word_id AND a.is_correct = 0) AS practice_wrongs
         FROM cards c JOIN words w ON w.id = c.word_id
         WHERE c.state != 0
           AND (c.due_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+14 days')
             OR c.stability < 10 OR c.lapses > 0)
         ORDER BY c.due_at ASC
         LIMIT 800`
      )
      .all() as unknown as Array<Omit<RadarRow, 'pos_tags' | 'exam_tags' | 'gloss' | 'gloss_lang' | 'example_text' | 'example_zh'> & {
      pos_tags: string
      exam_tags: string
      gloss: string | null
      gloss_lang: string | null
      example_text: string | null
      example_zh: string | null
    }>
    const cards = rows.map((row) =>
      buildRadarCard(
        {
          ...row,
          pos_tags: parseArray(row.pos_tags),
          exam_tags: parseArray(row.exam_tags),
          gloss: row.gloss ?? '',
          gloss_lang: row.gloss_lang === 'en' ? 'en' : 'zh',
          example_text: row.example_text,
          example_zh: row.example_zh,
          recent_forgets: Number(row.recent_forgets),
          practice_wrongs: Number(row.practice_wrongs)
        },
        now.getTime()
      )
    )
    const risky = sortRadarCards(cards.filter((card) => card.risk >= 30))
    return {
      cards: risky.slice(0, safeLimit),
      total: risky.length,
      generated_at: now.toISOString()
    }
  }

  function reviewAnswer(cardId: number, rating: number): ReviewAnswer | null {
    const row = db
      .prepare(
        `SELECT c.id AS card_id, c.word_id, c.state, c.due_at, c.stability, c.difficulty,
          c.scheduled_days, c.learning_steps, c.reps, c.lapses, c.last_review_at
         FROM cards c WHERE c.id = ?`
      )
      .get(cardId) as CardDbRow | undefined
    if (!row) return null
    const now = new Date()
    const settings = getSettings()
    const result = scheduleCard(row, rating as 1 | 2 | 3 | 4, now, settings.target_retention)
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(
        `UPDATE cards SET state = ?, due_at = ?, stability = ?, difficulty = ?,
          scheduled_days = ?, learning_steps = ?, reps = ?, lapses = ?, last_review_at = ?
         WHERE id = ?`
      ).run(
        result.next.state,
        result.next.due_at,
        result.next.stability,
        result.next.difficulty,
        result.next.scheduled_days,
        result.next.learning_steps,
        result.next.reps,
        result.next.lapses,
        result.next.last_review_at,
        cardId
      )
      db.prepare(
        `INSERT INTO reviews
          (card_id, rating, reviewed_at, elapsed_days, scheduled_days, state_before, state_after, stability_after, difficulty_after)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        cardId,
        rating,
        now.toISOString(),
        result.log.elapsed_days,
        result.log.scheduled_days,
        result.log.state_before,
        result.log.state_after,
        result.log.stability_after,
        result.log.difficulty_after
      )
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    const remaining = Object.values(dueByLang(now.toISOString())).reduce((sum, value) => sum + value, 0)
    const doneToday = Number(
      (
        db
          .prepare(
            "SELECT COUNT(*) AS n FROM reviews WHERE date(reviewed_at, 'localtime') = date('now', 'localtime')"
          )
          .get() as { n: number }
      ).n
    )
    return {
      next_due: result.next.due_at,
      state: result.next.state,
      stability: result.next.stability,
      difficulty: result.next.difficulty,
      remaining,
      done_today: doneToday
    }
  }

  function getStreak(): number {
    const rows = db
      .prepare(
        "SELECT DISTINCT date(reviewed_at, 'localtime') AS d FROM reviews ORDER BY d DESC LIMIT 400"
      )
      .all() as Array<{ d: string }>
    if (!rows.length) return 0
    const dates = new Set(rows.map((row) => row.d))
    const today = localDateKey()
    let cursor = dates.has(today) ? today : shiftDateKey(today, -1)
    if (!dates.has(cursor)) return 0
    let streak = 0
    while (dates.has(cursor)) {
      streak += 1
      cursor = shiftDateKey(cursor, -1)
    }
    return streak
  }

  function reviewSummary(): ReviewSummary {
    const done = Number(
      (
        db
          .prepare(
            "SELECT COUNT(*) AS n FROM reviews WHERE date(reviewed_at, 'localtime') = date('now', 'localtime')"
          )
          .get() as { n: number }
      ).n
    )
    const good = Number(
      (
        db
          .prepare(
            "SELECT COUNT(*) AS n FROM reviews WHERE rating >= 3 AND date(reviewed_at, 'localtime') = date('now', 'localtime')"
          )
          .get() as { n: number }
      ).n
    )
    const due = dueByLang(new Date().toISOString())
    const dueTotal = Object.values(due).reduce((sum, value) => sum + value, 0)
    const goalSetting = getSettings().daily_review_goal
    return {
      done_today: done,
      good_ratio: done ? Math.round((good / done) * 100) : 0,
      total_due: dueTotal,
      due_by_lang: due,
      goal: dueTotal + done > 0 ? Math.min(goalSetting, dueTotal + done) : 0,
      streak: getStreak()
    }
  }

  function statsOverview(): StatsOverview {
    const wordsByLang = emptyByLang()
    const wordRows = db
      .prepare('SELECT lang, COUNT(*) AS n FROM wordbook GROUP BY lang')
      .all() as Array<{ lang: string; n: number }>
    for (const row of wordRows) {
      if (row.lang === 'en' || row.lang === 'ja' || row.lang === 'ko') {
        wordsByLang[row.lang] = Number(row.n)
      }
    }
    const totalWords = Object.values(wordsByLang).reduce((sum, value) => sum + value, 0)
    const totalReviews = Number((db.prepare('SELECT COUNT(*) AS n FROM reviews').get() as { n: number }).n)
    const todayReviews = Number(
      (
        db
          .prepare(
            "SELECT COUNT(*) AS n FROM reviews WHERE date(reviewed_at, 'localtime') = date('now', 'localtime')"
          )
          .get() as { n: number }
      ).n
    )
    const todayNewWords = Number(
      (
        db
          .prepare(
            "SELECT COUNT(*) AS n FROM wordbook WHERE date(added_at, 'localtime') = date('now', 'localtime')"
          )
          .get() as { n: number }
      ).n
    )
    const cardsTotal = Number((db.prepare('SELECT COUNT(*) AS n FROM cards').get() as { n: number }).n)
    const cardsMature = Number(
      (
        db
          .prepare('SELECT COUNT(*) AS n FROM cards WHERE state = 2 AND stability >= 21')
          .get() as { n: number }
      ).n
    )
    const practice = db
      .prepare('SELECT COUNT(*) AS attempts, COALESCE(SUM(is_correct), 0) AS correct FROM practice_attempts')
      .get() as { attempts: number; correct: number }
    return {
      streak: getStreak(),
      words_total: totalWords,
      words_by_lang: wordsByLang,
      total_reviews: totalReviews,
      today_reviews: todayReviews,
      today_new_words: todayNewWords,
      cards_total: cardsTotal,
      cards_mature: cardsMature,
      practice_attempts: Number(practice.attempts),
      practice_correct: Number(practice.correct)
    }
  }

  function statsHeatmap(days = 182): HeatmapPoint[] {
    const safeDays = Math.min(Math.max(days, 7), 365)
    const start = shiftDateKey(localDateKey(), -(safeDays - 1))
    const rows = db
      .prepare(
        `SELECT date(reviewed_at, 'localtime') AS d, COUNT(*) AS n
         FROM reviews WHERE date(reviewed_at, 'localtime') >= ?
         GROUP BY d`
      )
      .all(start) as Array<{ d: string; n: number }>
    const counts = new Map(rows.map((row) => [row.d, Number(row.n)]))
    const points: HeatmapPoint[] = []
    let cursor = start
    for (let i = 0; i < safeDays; i += 1) {
      points.push({ date: cursor, count: counts.get(cursor) ?? 0 })
      cursor = shiftDateKey(cursor, 1)
    }
    return points
  }

  function statsDaily(days = 7): DailyPoint[] {
    const safeDays = Math.min(Math.max(days, 7), 30)
    const start = shiftDateKey(localDateKey(), -(safeDays - 1))
    const reviewRows = db
      .prepare(
        `SELECT date(reviewed_at, 'localtime') AS d, COUNT(*) AS n
         FROM reviews WHERE date(reviewed_at, 'localtime') >= ?
         GROUP BY d`
      )
      .all(start) as Array<{ d: string; n: number }>
    const wordRows = db
      .prepare(
        `SELECT date(added_at, 'localtime') AS d, COUNT(*) AS n
         FROM wordbook WHERE date(added_at, 'localtime') >= ?
         GROUP BY d`
      )
      .all(start) as Array<{ d: string; n: number }>
    const reviews = new Map(reviewRows.map((row) => [row.d, Number(row.n)]))
    const words = new Map(wordRows.map((row) => [row.d, Number(row.n)]))
    const points: DailyPoint[] = []
    let cursor = start
    for (let i = 0; i < safeDays; i += 1) {
      points.push({
        date: cursor,
        reviews: reviews.get(cursor) ?? 0,
        new_words: words.get(cursor) ?? 0
      })
      cursor = shiftDateKey(cursor, 1)
    }
    return points
  }

  function getConjugations(wordId: number): { forms: ConjugationForm[] } | null {
    const row = db
      .prepare('SELECT lang, headword, pos_tags, conj_class FROM words WHERE id = ?')
      .get(wordId) as
      | { lang: string; headword: string; pos_tags: string; conj_class: string }
      | undefined
    if (!row) return null
    return {
      forms: conjugationsFor(row.lang, row.headword, row.conj_class, parseArray(row.pos_tags))
    }
  }

  function getAiQuota(): { used: number; limit: number; date: string } {
    const date = localDateKey()
    const row = db.prepare('SELECT count FROM ai_usage WHERE usage_date = ?').get(date) as
      | { count: number }
      | undefined
    return { used: Number(row?.count ?? 0), limit: getSettings().ai_daily_limit, date }
  }

  function consumeAiQuota(): { used: number; limit: number; date: string } {
    const date = localDateKey()
    db.prepare(
      `INSERT INTO ai_usage (usage_date, count) VALUES (?, 1)
       ON CONFLICT(usage_date) DO UPDATE SET count = count + 1`
    ).run(date)
    return getAiQuota()
  }

  function getPracticeQuestionMeta(id: number): {
    id: number
    type: PracticeQuestion['type']
    lang: string
    answer: string
  } | null {
    const row = db
      .prepare('SELECT id, type, lang, answer FROM practice_questions WHERE id = ?')
      .get(id) as
      | { id: number; type: PracticeQuestion['type']; lang: string; answer: string }
      | undefined
    return row ?? null
  }

  function listPracticeQuestions(params: {
    lang?: string
    type?: string
    grammarId?: number
    wordId?: number
    limit?: number
  }): PracticeQuestion[] {
    const limit = Math.min(Math.max(params.limit ?? 20, 1), 50)
    const clauses: string[] = []
    const args: Array<string | number> = []
    if (params.lang && params.lang !== 'all') {
      clauses.push('q.lang = ?')
      args.push(params.lang)
    }
    if (params.type && params.type !== 'all' && ['choice', 'fill', 'translate'].includes(params.type)) {
      clauses.push('q.type = ?')
      args.push(params.type)
    }
    if (params.grammarId && Number.isInteger(params.grammarId)) {
      clauses.push('q.grammar_id = ?')
      args.push(params.grammarId)
    }
    if (params.wordId && Number.isInteger(params.wordId)) {
      clauses.push('q.word_id = ?')
      args.push(params.wordId)
    }
    const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : ''
    const rows = db
      .prepare(
        `SELECT q.id, q.lang, q.type, q.prompt, q.options, q.grammar_id, q.word_id,
          COALESCE(w.headword, g.title, '') AS target_label
         FROM practice_questions q
         LEFT JOIN words w ON w.id = q.word_id
         LEFT JOIN grammar_points g ON g.id = q.grammar_id
         ${where}
         ORDER BY RANDOM()
         LIMIT ?`
      )
      .all(...args, limit) as unknown as Array<{
      id: number
      lang: string
      type: string
      prompt: string
      options: string
      grammar_id: number | null
      word_id: number | null
      target_label: string
    }>
    return rows.map((row) => ({
      id: Number(row.id),
      lang: row.lang as Lang,
      type: row.type as PracticeQuestion['type'],
      prompt: row.prompt,
      options: parseArray(row.options),
      target_label: row.target_label,
      grammar_id: row.grammar_id == null ? null : Number(row.grammar_id),
      word_id: row.word_id == null ? null : Number(row.word_id)
    }))
  }

  function getPracticeQuestion(id: number): PracticeQuestion | null {
    const row = db
      .prepare(
        `SELECT q.id, q.lang, q.type, q.prompt, q.options, q.grammar_id, q.word_id,
          COALESCE(w.headword, g.title, '') AS target_label
         FROM practice_questions q
         LEFT JOIN words w ON w.id = q.word_id
         LEFT JOIN grammar_points g ON g.id = q.grammar_id
         WHERE q.id = ?`
      )
      .get(id) as
      | {
          id: number
          lang: string
          type: string
          prompt: string
          options: string
          grammar_id: number | null
          word_id: number | null
          target_label: string
        }
      | undefined
    if (!row) return null
    return {
      id: Number(row.id),
      lang: row.lang as Lang,
      type: row.type as PracticeQuestion['type'],
      prompt: row.prompt,
      options: parseArray(row.options),
      target_label: row.target_label,
      grammar_id: row.grammar_id == null ? null : Number(row.grammar_id),
      word_id: row.word_id == null ? null : Number(row.word_id)
    }
  }

  function answerPractice(
    questionId: number,
    answer: string,
    gradeOverride?: { isCorrect: boolean; score: number; feedback: string; grading: string }
  ): PracticeAnswerResult | null {
    const question = db
      .prepare(
        `SELECT id, lang, type, prompt, answer, explanation, word_id, grammar_id
         FROM practice_questions WHERE id = ?`
      )
      .get(questionId) as
      | {
          id: number
          lang: string
          type: PracticeQuestion['type']
          prompt: string
          answer: string
          explanation: string
          word_id: number | null
          grammar_id: number | null
        }
      | undefined
    if (!question) return null
    const graded = gradeOverride ?? gradePracticeAnswer(question.type, answer, question.answer)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO practice_attempts (question_id, answered_at, user_answer, is_correct, ai_feedback)
       VALUES (?, ?, ?, ?, ?)`
    ).run(questionId, now, answer, graded.isCorrect ? 1 : 0, graded.feedback)

    let mistakeAdded = false
    let cardCreated = false
    if (!graded.isCorrect) {
      mistakeAdded = true
      if (question.word_id) {
        const added = addWordbook(Number(question.word_id))
        cardCreated = Boolean(added?.created)
      }
    }
    return {
      is_correct: graded.isCorrect,
      score: graded.score,
      correct_answer: question.answer,
      explanation: question.explanation,
      ai_feedback: graded.feedback,
      grading: graded.grading,
      mistake_added: mistakeAdded,
      card_created: cardCreated,
      persisted: true
    }
  }

  function listPracticeMistakes(params: {
    lang?: string
    mastered?: string
  }): PracticeMistakeList {
    const clauses = [
      'EXISTS (SELECT 1 FROM practice_attempts a WHERE a.question_id = q.id AND a.is_correct = 0)'
    ]
    const args: string[] = []
    if (params.lang && params.lang !== 'all') {
      clauses.push('q.lang = ?')
      args.push(params.lang)
    }
    const rows = db
      .prepare(
        `SELECT q.id, q.lang, q.type, q.prompt, q.explanation, q.answer AS correct_answer, q.grammar_id, q.word_id,
          COALESCE(w.headword, g.title, '') AS target_label,
          (SELECT COUNT(*) FROM practice_attempts a WHERE a.question_id = q.id) AS attempts,
          (SELECT COUNT(*) FROM practice_attempts a WHERE a.question_id = q.id AND a.is_correct = 0) AS wrong_count,
          (SELECT a.user_answer FROM practice_attempts a WHERE a.question_id = q.id ORDER BY a.answered_at DESC, a.id DESC LIMIT 1) AS last_answer,
          (SELECT a.is_correct FROM practice_attempts a WHERE a.question_id = q.id ORDER BY a.answered_at DESC, a.id DESC LIMIT 1) AS last_correct,
          (SELECT a.is_correct FROM practice_attempts a WHERE a.question_id = q.id ORDER BY a.answered_at DESC, a.id DESC LIMIT 1 OFFSET 1) AS prev_correct,
          (SELECT a.answered_at FROM practice_attempts a WHERE a.question_id = q.id ORDER BY a.answered_at DESC, a.id DESC LIMIT 1) AS last_at
         FROM practice_questions q
         LEFT JOIN words w ON w.id = q.word_id
         LEFT JOIN grammar_points g ON g.id = q.grammar_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY last_at DESC`
      )
      .all(...args) as unknown as Array<{
      id: number
      lang: string
      type: string
      prompt: string
      explanation: string
      target_label: string
      correct_answer: string
      grammar_id: number | null
      word_id: number | null
      attempts: number
      wrong_count: number
      last_answer: string
      last_correct: number
      prev_correct: number | null
      last_at: string
    }>
    const masteredFilter = params.mastered ?? '0'
    const items: PracticeMistake[] = rows
      .map((row) => ({
        question_id: Number(row.id),
        lang: row.lang as Lang,
        type: row.type as PracticeMistake['type'],
        prompt: row.prompt,
        last_answer: row.last_answer ?? '',
        last_correct: Number(row.last_correct) === 1,
        attempts: Number(row.attempts),
        wrong_count: Number(row.wrong_count),
        mastered: Number(row.last_correct) === 1 && Number(row.prev_correct) === 1,
        target_label: row.target_label,
        correct_answer: row.correct_answer,
        explanation: row.explanation,
        grammar_id: row.grammar_id == null ? null : Number(row.grammar_id),
        word_id: row.word_id == null ? null : Number(row.word_id),
        last_at: row.last_at ?? null
      }))
      .filter((item) => {
        if (masteredFilter === 'all') return true
        if (masteredFilter === '1') return item.mastered
        return !item.mastered
      })
    return { items, total: items.length }
  }

  function health(): { up: boolean; words: number; grammar: number } {
    try {
      const row = db
        .prepare(
          'SELECT (SELECT MAX(id) FROM words) AS words, (SELECT MAX(id) FROM grammar_points) AS grammar'
        )
        .get() as { words: number | null; grammar: number | null }
      return { up: true, words: Number(row.words ?? 0), grammar: Number(row.grammar ?? 0) }
    } catch {
      return { up: false, words: 0, grammar: 0 }
    }
  }

  return {
    searchWords,
    lookupWord,
    getWord,
    listGrammar,
    getGrammar,
    searchNotes,
    listNotes,
    createNote,
    updateNote,
    deleteNote,
    getRelations,
    getSettings,
    updateSettings,
    listWordbook,
    addWordbook,
    removeWordbook,
    setWordbookTag,
    exportWordbookCsv,
    importWordbookCsv,
    reviewQueue,
    reviewRadar,
    reviewAnswer,
    reviewSummary,
    statsOverview,
    statsHeatmap,
    statsDaily,
    getConjugations,
    getAiQuota,
    consumeAiQuota,
    getPracticeQuestionMeta,
    listPracticeQuestions,
    getPracticeQuestion,
    answerPractice,
    listPracticeMistakes,
    health,
    close: () => db.close()
  }
}

export type Db = ReturnType<typeof createDb>
