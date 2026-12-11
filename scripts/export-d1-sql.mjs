import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const OUT_DIR = path.join(ROOT, 'db', 'd1')
const EN_LIMIT = Number(process.env.D1_EN_LIMIT ?? 15000)
const JA_LIMIT = Number(process.env.D1_JA_LIMIT ?? 10000)
const CHUNK_SIZE = Number(process.env.D1_CHUNK_SIZE ?? 4000)

const db = new DatabaseSync(path.join(ROOT, 'data', 'linguanote.db'))

function quote(value) {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '0'
  return "'" + String(value).replace(/'/g, "''") + "'"
}

const selected = db
  .prepare(
    `SELECT id, lang, headword, normalized, reading, romaji, ipa, pos_tags, pos_cats, pos_codes,
      conj_class, exam_tags, freq_rank, source
     FROM words
     WHERE source = 'seed'
        OR (lang = 'en' AND freq_rank <= ?)
        OR (lang = 'ja' AND freq_rank <= ?)
        OR lang = 'ko'
     ORDER BY id`
  )
  .all(EN_LIMIT, JA_LIMIT)
const selectedIds = new Set(selected.map((row) => Number(row.id)))

const firstSense = db.prepare(
  'SELECT pos, gloss_zh, gloss_lang FROM senses WHERE word_id = ? ORDER BY order_no LIMIT 1'
)

const statements = []

for (const word of selected) {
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
  if (sense) {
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
}

const grammar = db
  .prepare(
    `SELECT id, lang, title, level, structure, meaning_zh, formation, pitfalls, tags FROM grammar_points ORDER BY id`
  )
  .all()
for (const row of grammar) {
  statements.push(
    `INSERT INTO grammar_points (id, lang, title, level, structure, meaning_zh, formation, pitfalls, tags) VALUES (${[
      row.id,
      quote(row.lang),
      quote(row.title),
      quote(row.level),
      quote(row.structure),
      quote(row.meaning_zh),
      quote(row.formation),
      quote(row.pitfalls),
      quote(row.tags)
    ].join(', ')});`
  )
  statements.push(
    `INSERT INTO grammar_fts (rowid, title, body) VALUES (${[
      row.id,
      quote(row.title),
      quote([row.meaning_zh, row.structure, row.formation, row.pitfalls].join(' '))
    ].join(', ')});`
  )
}

const examples = db
  .prepare(
    'SELECT word_id, grammar_id, lang, text, translation_zh, order_no FROM examples ORDER BY id'
  )
  .all()
for (const row of examples) {
  if (row.word_id !== null && !selectedIds.has(Number(row.word_id))) continue
  statements.push(
    `INSERT INTO examples (word_id, grammar_id, lang, text, translation_zh, order_no) VALUES (${[
      row.word_id ?? 'NULL',
      row.grammar_id ?? 'NULL',
      quote(row.lang),
      quote(row.text),
      quote(row.translation_zh),
      row.order_no
    ].join(', ')});`
  )
}

const relations = db
  .prepare(
    'SELECT word_id, related_word_id, relation_type, note, order_no FROM word_relations ORDER BY id'
  )
  .all()
for (const row of relations) {
  if (!selectedIds.has(Number(row.word_id)) || !selectedIds.has(Number(row.related_word_id))) continue
  statements.push(
    `INSERT INTO word_relations (word_id, related_word_id, relation_type, note, order_no) VALUES (${[
      row.word_id,
      row.related_word_id,
      quote(row.relation_type),
      quote(row.note),
      row.order_no
    ].join(', ')});`
  )
}

const practice = db
  .prepare(
    `SELECT id, lang, type, grammar_id, word_id, prompt, options, answer, explanation, source
     FROM practice_questions ORDER BY id`
  )
  .all()
for (const row of practice) {
  if (row.word_id !== null && !selectedIds.has(Number(row.word_id))) continue
  statements.push(
    `INSERT INTO practice_questions (id, lang, type, grammar_id, word_id, prompt, options, answer, explanation, source) VALUES (${[
      row.id,
      quote(row.lang),
      quote(row.type),
      row.grammar_id ?? 'NULL',
      row.word_id ?? 'NULL',
      quote(row.prompt),
      quote(row.options),
      quote(row.answer),
      quote(row.explanation),
      quote(row.source)
    ].join(', ')});`
  )
}

mkdirSync(OUT_DIR, { recursive: true })
for (const file of (await import('node:fs')).readdirSync(OUT_DIR)) {
  if (file.endsWith('.sql')) rmSync(path.join(OUT_DIR, file))
}

const files = []
for (let offset = 0, index = 0; offset < statements.length; offset += CHUNK_SIZE, index += 1) {
  const chunk = statements.slice(offset, offset + CHUNK_SIZE)
  const name = `seed-${String(index).padStart(3, '0')}.sql`
  const filePath = path.join(OUT_DIR, name)
  writeFileSync(filePath, chunk.join('\n'), 'utf8')
  files.push({ name, statements: chunk.length })
}

const manifest = {
  generatedAt: new Date().toISOString(),
  enLimit: EN_LIMIT,
  jaLimit: JA_LIMIT,
  words: selected.length,
  senses: selected.length,
  grammar: grammar.length,
  examples: examples.length,
  relations: relations.filter(
    (row) => selectedIds.has(Number(row.word_id)) && selectedIds.has(Number(row.related_word_id))
  ).length,
  practice: practice.filter((row) => row.word_id === null || selectedIds.has(Number(row.word_id))).length,
  totalStatements: statements.length,
  chunks: files.length,
  files
}
writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
console.log(JSON.stringify({ ...manifest, files: undefined }, null, 2))
