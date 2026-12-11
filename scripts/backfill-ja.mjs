import { execSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DB_NAME = 'linguanote-db-v2'
const DB_PATH = path.join(ROOT, 'data', 'linguanote.db')
const OUT_DIR = path.join(ROOT, 'db', 'd1-ja-extra')
const STATE_PATH = path.join(ROOT, 'scripts', 'dev-data', 'processed', 'ja-backfill-state.json')

const args = process.argv.slice(2)
const apply = args.includes('--apply')
const all = args.includes('--all')
const statusOnly = args.includes('--status')
const chunkArg = args.find((arg) => arg.startsWith('--chunk='))
const startArg = args.find((arg) => arg.startsWith('--start='))
const CHUNK = Number(chunkArg?.split('=')[1] ?? 1500)

function quote(value) {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '0'
  return "'" + String(value).replace(/'/g, "''") + "'"
}

const db = new DatabaseSync(DB_PATH, { readOnly: true })
const totalExtra = db
  .prepare("SELECT COUNT(*) AS n FROM words WHERE lang = 'ja' AND freq_rank > 10000")
  .get().n

const state = existsSync(STATE_PATH)
  ? JSON.parse(readFileSync(STATE_PATH, 'utf8'))
  : { lastId: 69147 }
if (startArg) state.lastId = Number(startArg.split('=')[1])

const remaining = db
  .prepare("SELECT COUNT(*) AS n FROM words WHERE lang = 'ja' AND freq_rank > 10000 AND id > ?")
  .get(state.lastId).n

if (statusOnly) {
  console.log(JSON.stringify({ lastId: state.lastId, remaining, totalExtra }, null, 1))
  process.exit(0)
}

const selectWords = db.prepare(
  `SELECT id, lang, headword, normalized, reading, romaji, ipa, pos_tags, pos_cats, pos_codes,
    conj_class, exam_tags, freq_rank, source
   FROM words
   WHERE lang = 'ja' AND freq_rank > 10000 AND id > ?
   ORDER BY id
   LIMIT ${CHUNK}`
)
const firstSense = db.prepare(
  'SELECT pos, gloss_zh, gloss_lang FROM senses WHERE word_id = ? ORDER BY order_no LIMIT 1'
)

mkdirSync(OUT_DIR, { recursive: true })

function buildChunk() {
  const words = selectWords.all(state.lastId)
  if (!words.length) return null
  const statements = []
  for (const word of words) {
    const sense = firstSense.get(word.id)
    statements.push(
      `INSERT OR IGNORE INTO words (id, lang, headword, normalized, reading, romaji, ipa, pos_tags, pos_cats, pos_codes, conj_class, exam_tags, freq_rank, source) VALUES (${[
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
      `INSERT INTO senses (word_id, pos, gloss_zh, gloss_lang, order_no) SELECT ${[
        word.id,
        quote(sense.pos),
        quote(sense.gloss_zh),
        quote(sense.gloss_lang),
        0
      ].join(', ')} WHERE NOT EXISTS (SELECT 1 FROM senses WHERE word_id = ${word.id} AND order_no = 0);`
    )
    statements.push(
      `INSERT INTO words_fts (rowid, headword, reading, gloss_text) SELECT ${[
        word.id,
        quote(word.headword),
        quote(word.reading),
        quote(sense.gloss_zh)
      ].join(', ')} WHERE NOT EXISTS (SELECT 1 FROM words_fts WHERE rowid = ${word.id});`
    )
  }
  const last = words[words.length - 1].id
  const file = path.join(OUT_DIR, `ja-${String(state.lastId + 1).padStart(6, '0')}-${String(last).padStart(6, '0')}.sql`)
  writeFileSync(file, statements.join('\n') + '\n', 'utf8')
  return { words: words.length, last, file }
}

function applyChunk(file) {
  const output = execSync(
    `npx wrangler d1 execute ${DB_NAME} --remote --file="${file}"`,
    { encoding: 'utf8', shell: true, stdio: ['ignore', 'pipe', 'pipe'] }
  )
  const match = output.match(/"rows_written":\s*(\d+)/)
  return match ? Number(match[1]) : null
}

let round = 0
do {
  const chunk = buildChunk()
  if (!chunk) {
    console.log('all done')
    break
  }
  if (!apply) {
    console.log(JSON.stringify({ generated: chunk.file, words: chunk.words, last: chunk.last }))
    break
  }
  try {
    const rows = applyChunk(chunk.file)
    state.lastId = chunk.last
    writeFileSync(STATE_PATH, JSON.stringify({ ...state, updatedAt: new Date().toISOString() }, null, 1))
    rmSync(chunk.file, { force: true })
    round += 1
    const left = db
      .prepare("SELECT COUNT(*) AS n FROM words WHERE lang = 'ja' AND freq_rank > 10000 AND id > ?")
      .get(state.lastId).n
    console.log(
      `chunk ${round}: ${chunk.words} words (id ..${chunk.last}), rows_written=${rows ?? '?'}, remaining=${left}`
    )
  } catch (error) {
    const message = String(error?.stderr || error?.stdout || error?.message || error)
    console.error('chunk failed:', message.slice(0, 800))
    if (/daily row write limit/i.test(message)) {
      console.error('D1 daily write limit reached; rerun tomorrow to continue.')
      process.exit(2)
    }
    process.exit(1)
  }
} while (all)
