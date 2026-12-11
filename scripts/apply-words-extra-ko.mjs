import { execSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DB_NAME = 'linguanote-db-v2'
const SQL_PATH = path.join(ROOT, 'db', 'd1', 'words-extra-ko.sql')
const apply = process.argv.includes('--apply')
const normalize = (text) => String(text).normalize('NFKC').trim().toLowerCase()

const extra = JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'seed', 'words-extra-ko.json'), 'utf8'))
const db = new DatabaseSync(path.join(ROOT, 'data', 'linguanote.db'))

function quote(value) {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '0'
  return "'" + String(value).replace(/'/g, "''") + "'"
}

function remoteMaxId() {
  const out = execSync(
    `npx wrangler d1 execute ${DB_NAME} --remote --command "SELECT COALESCE(MAX(id), 0) AS m FROM words" --json`,
    { encoding: 'utf8', shell: true }
  )
  const data = JSON.parse(out.slice(out.indexOf('[')))
  return Number(data[0]?.results?.[0]?.m ?? 0)
}

const localMax = Number(db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM words').get().m)
const prodMax = apply || process.argv.includes('--with-remote') ? remoteMaxId() : 0
let nextId = Math.max(localMax, prodMax) + 1

const exists = db.prepare('SELECT 1 AS n FROM words WHERE lang = ? AND normalized = ? LIMIT 1')
const added = []
for (const item of extra) {
  if (exists.get(item.lang, normalize(item.headword))) continue
  added.push(item)
}

const statements = []
const firstSense = (item) => (Array.isArray(item.senses?.[0]) ? item.senses[0] : null)
let id = nextId
for (const item of added) {
  const sense = firstSense(item)
  const sensePos = sense?.[0] ?? ''
  const gloss = sense?.[1] ?? ''
  statements.push(
    `INSERT OR IGNORE INTO words (id, lang, headword, normalized, reading, romaji, ipa, pos_tags, pos_cats, pos_codes, conj_class, exam_tags, freq_rank, source) VALUES (${[
      id,
      quote(item.lang),
      quote(item.headword),
      quote(normalize(item.headword)),
      quote(item.reading ?? ''),
      quote(item.romaji ?? ''),
      quote(item.ipa ?? ''),
      quote(JSON.stringify(item.pos ?? [])),
      quote(JSON.stringify(item.cat ?? ['other'])),
      quote(JSON.stringify([])),
      quote(''),
      quote(JSON.stringify(item.exam ?? [])),
      Number(item.freq ?? 999999),
      quote('seed')
    ].join(', ')});`
  )
  if (gloss) {
    statements.push(
      `INSERT INTO senses (word_id, pos, gloss_zh, gloss_lang, order_no) SELECT ${[
        id,
        quote(sensePos),
        quote(gloss),
        quote('zh'),
        0
      ].join(', ')} WHERE NOT EXISTS (SELECT 1 FROM senses WHERE word_id = ${id} AND order_no = 0);`
    )
    statements.push(
      `INSERT INTO words_fts (rowid, headword, reading, gloss_text) SELECT ${[
        id,
        quote(item.headword),
        quote(item.reading ?? ''),
        quote(gloss)
      ].join(', ')} WHERE NOT EXISTS (SELECT 1 FROM words_fts WHERE rowid = ${id});`
    )
  }
  id += 1
}

writeFileSync(SQL_PATH, statements.join('\n') + '\n', 'utf8')
console.log(
  JSON.stringify({ extra: extra.length, inserted: added.length, startId: nextId, lastId: id - 1, statements: statements.length, sql: SQL_PATH }, null, 1)
)

if (apply) {
  console.log(`applying to ${DB_NAME} (remote)...`)
  execSync(`npx wrangler d1 execute ${DB_NAME} --remote --file="${SQL_PATH}"`, { stdio: 'inherit', shell: true })
  console.log('applying to local database...')
  db.exec('BEGIN')
  db.exec(readFileSync(SQL_PATH, 'utf8'))
  db.exec('COMMIT')
  const count = db.prepare("SELECT COUNT(*) AS n FROM words WHERE lang = 'ko'").get().n
  console.log(`local ko words: ${count}`)
  db.close()
}
