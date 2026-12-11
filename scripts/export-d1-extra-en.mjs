import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, rmSync, writeFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const OUT_DIR = path.join(ROOT, 'db', 'd1-en-extra')
const CHUNK_SIZE = 4000
const db = new DatabaseSync(path.join(ROOT, 'data', 'linguanote.db'))

function quote(value) {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '0'
  return "'" + String(value).replace(/'/g, "''") + "'"
}

const words = db
  .prepare(
    `SELECT id, lang, headword, normalized, reading, romaji, ipa, pos_tags, pos_cats, pos_codes,
      conj_class, exam_tags, freq_rank, source
     FROM words
     WHERE lang = 'en' AND source != 'seed' AND freq_rank > 15000
     ORDER BY freq_rank`
  )
  .all()
const firstSense = db.prepare(
  'SELECT pos, gloss_zh, gloss_lang FROM senses WHERE word_id = ? ORDER BY order_no LIMIT 1'
)
const statements = []
for (const word of words) {
  const sense = firstSense.get(word.id)
  statements.push(
    `INSERT INTO words (id, lang, headword, normalized, reading, romaji, ipa, pos_tags, pos_cats, pos_codes, conj_class, exam_tags, freq_rank, source) VALUES (${[
      word.id,
      quote(word.lang),
      quote(word.headword),
      quote(word.normalized),
      quote(word.reading),
      quote(word.romaji),
      quote(word.ipa),
      quote(word.pos_tags),
      quote(word.pos_cats),
      quote(word.pos_codes),
      quote(word.conj_class),
      quote(word.exam_tags),
      word.freq_rank,
      quote(word.source)
    ].join(', ')});`
  )
  if (!sense) continue
  statements.push(
    `INSERT INTO senses (word_id, pos, gloss_zh, gloss_lang, order_no) VALUES (${[
      word.id,
      quote(sense.pos),
      quote(sense.gloss_zh),
      quote(sense.gloss_lang),
      0
    ].join(', ')});`
  )
  statements.push(
    `INSERT INTO words_fts (rowid, headword, reading, gloss_text) VALUES (${[
      word.id,
      quote(word.headword),
      quote(word.reading),
      quote(sense.gloss_zh)
    ].join(', ')});`
  )
}

mkdirSync(OUT_DIR, { recursive: true })
for (const file of readdirSync(OUT_DIR)) {
  if (file.endsWith('.sql')) rmSync(path.join(OUT_DIR, file))
}
let chunks = 0
for (let offset = 0, index = 0; offset < statements.length; offset += CHUNK_SIZE, index += 1) {
  writeFileSync(
    path.join(OUT_DIR, `extra-${String(index).padStart(3, '0')}.sql`),
    statements.slice(offset, offset + CHUNK_SIZE).join('\n'),
    'utf8'
  )
  chunks += 1
}
console.log(JSON.stringify({ words: words.length, statements: statements.length, chunks }))
