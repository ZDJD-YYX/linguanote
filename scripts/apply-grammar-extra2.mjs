import { execSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DB_NAME = 'linguanote-db-v2'
const SQL_PATH = path.join(ROOT, 'db', 'd1', 'grammar-extra2.sql')
const apply = process.argv.includes('--apply')

const load = (name) => JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'seed', name), 'utf8'))
const base = load('grammar.json')
const extra1 = load('grammar-extra.json')
const extra2 = load('grammar-extra2.json')
const all = [...base, ...extra1, ...extra2]

function quote(value) {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '0'
  return "'" + String(value).replace(/'/g, "''") + "'"
}

function remoteMaxIds() {
  const sql =
    'SELECT (SELECT COALESCE(MAX(id), 0) FROM grammar_points) AS g, ' +
    '(SELECT COALESCE(MAX(id), 0) FROM examples) AS e, ' +
    '(SELECT COALESCE(MAX(id), 0) FROM practice_questions) AS p'
  const out = execSync(
    `npx wrangler d1 execute ${DB_NAME} --remote --command "${sql}" --json`,
    { encoding: 'utf8', shell: true }
  )
  const row = JSON.parse(out.slice(out.indexOf('[')))[0]?.results?.[0]
  if (!row) throw new Error('unable to read D1 max ids')
  return { grammar: Number(row.g), example: Number(row.e), practice: Number(row.p) }
}

function pickOptions(correct, pool, seed) {
  const others = pool.filter((value) => value !== correct)
  const picks = []
  let cursor = seed % Math.max(others.length, 1)
  let guard = 0
  while (picks.length < 3 && others.length > 0 && guard < 50) {
    const candidate = others[cursor % others.length]
    if (!picks.includes(candidate)) picks.push(candidate)
    cursor += 3
    guard += 1
  }
  const options = [correct, ...picks]
  const shift = seed % options.length
  return options.slice(shift).concat(options.slice(0, shift))
}

const max = remoteMaxIds()
const grammarStart = max.grammar + 1
const exampleStart = max.example + 1
const practiceStart = max.practice + 1
console.log('existing max ids:', max)

const extraIds = new Map()
extra2.forEach((item, i) => extraIds.set(item, grammarStart + i))

const statements = []
extra2.forEach((item, i) => {
  const id = grammarStart + i
  statements.push(
    `INSERT OR IGNORE INTO grammar_points (id, lang, title, level, structure, meaning_zh, formation, pitfalls, tags) VALUES (${[
      id,
      quote(item.lang),
      quote(item.title),
      quote(item.level),
      quote(item.structure ?? ''),
      quote(item.meaning),
      quote(item.formation ?? ''),
      quote(item.pitfalls ?? ''),
      quote(JSON.stringify(item.tags ?? []))
    ].join(', ')});`
  )
  const body = [item.meaning, item.structure, item.formation, item.pitfalls].join(' ')
  statements.push(
    `INSERT INTO grammar_fts (rowid, title, body) SELECT ${id}, ${quote(item.title)}, ${quote(body)} WHERE NOT EXISTS (SELECT 1 FROM grammar_fts WHERE rowid = ${id});`
  )
})

let exampleId = exampleStart
extra2.forEach((item, i) => {
  const id = grammarStart + i
  ;(item.examples ?? []).forEach((example, index) => {
    const [text, translation] = example
    statements.push(
      `INSERT OR IGNORE INTO examples (id, word_id, grammar_id, lang, text, translation_zh, order_no) VALUES (${[
        exampleId,
        'NULL',
        id,
        quote(item.lang),
        quote(text),
        quote(translation ?? ''),
        index
      ].join(', ')});`
    )
    exampleId += 1
  })
})

let practiceId = practiceStart
for (const lang of ['en', 'ja', 'ko']) {
  const group = all.filter((item) => item.lang === lang)
  const pool = group.map((item) => item.title)
  group.forEach((item, index) => {
    if (!extraIds.has(item)) return
    const grammarId = extraIds.get(item)
    const example = item.examples?.[0]
    if (!example) return
    const [text, translation] = example
    statements.push(
      `INSERT OR IGNORE INTO practice_questions (id, lang, type, grammar_id, word_id, prompt, options, answer, explanation, source) VALUES (${[
        practiceId,
        quote(lang),
        quote('choice'),
        grammarId,
        'NULL',
        quote(`“${text}” 使用了哪个语法点？`),
        quote(JSON.stringify(pickOptions(item.title, pool, index))),
        quote(item.title),
        quote(item.meaning),
        quote('seed')
      ].join(', ')});`
    )
    practiceId += 1
    if (translation) {
      statements.push(
        `INSERT OR IGNORE INTO practice_questions (id, lang, type, grammar_id, word_id, prompt, options, answer, explanation, source) VALUES (${[
          practiceId,
          quote(lang),
          quote('translate'),
          grammarId,
          'NULL',
          quote(`请把这句话翻译成中文：${text}`),
          quote('[]'),
          quote(translation),
          quote(`参考译文：${translation}`),
          quote('seed')
        ].join(', ')});`
      )
      practiceId += 1
    }
  })
}

writeFileSync(SQL_PATH, statements.join('\n') + '\n', 'utf8')
console.log(
  JSON.stringify({ statements: statements.length, grammar: [grammarStart, grammarStart + extra2.length - 1], examples: exampleId - 1, practice: practiceId - 1, sql: SQL_PATH }, null, 1)
)

if (apply) {
  console.log(`applying to ${DB_NAME} (remote)...`)
  execSync(`npx wrangler d1 execute ${DB_NAME} --remote --file="${SQL_PATH}"`, { stdio: 'inherit', shell: true })
  console.log('applying to local database...')
  const db = new DatabaseSync(path.join(ROOT, 'data', 'linguanote.db'))
  db.exec('BEGIN')
  db.exec(readFileSync(SQL_PATH, 'utf8'))
  db.exec('COMMIT')
  const g = db.prepare('SELECT COUNT(*) AS n FROM grammar_points').get().n
  const p = db.prepare('SELECT COUNT(*) AS n FROM practice_questions').get().n
  console.log({ localGrammar: g, localPractice: p })
  db.close()
}
