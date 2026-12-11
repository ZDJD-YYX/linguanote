import { DatabaseSync } from 'node:sqlite'
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DB_PATH = path.join(ROOT, 'data', 'linguanote.db')
const schema = readFileSync(path.join(ROOT, 'db', 'schema.sql'), 'utf8')
const seedWords = JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'seed', 'words.json'), 'utf8'))
const seedGrammar = [
  ...JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'seed', 'grammar.json'), 'utf8')),
  ...JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'seed', 'grammar-extra.json'), 'utf8')),
  ...JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'seed', 'grammar-extra2.json'), 'utf8'))
]
const seedRelations = JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'seed', 'relations.json'), 'utf8'))
const seedKoExtra = JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'seed', 'words-extra-ko.json'), 'utf8'))

const normalize = (text) =>
  String(text).normalize('NFKC').trim().toLowerCase()

mkdirSync(path.dirname(DB_PATH), { recursive: true })
for (const suffix of ['', '-wal', '-shm']) rmSync(DB_PATH + suffix, { force: true })

const db = new DatabaseSync(DB_PATH)
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;')
db.exec(schema)

const insertWord = db.prepare(`
  INSERT INTO words (lang, headword, normalized, reading, romaji, ipa, pos_tags, pos_cats, pos_codes, conj_class, exam_tags, freq_rank, source)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`)
const insertSense = db.prepare(`
  INSERT INTO senses (word_id, pos, gloss_zh, gloss_lang, order_no) VALUES (?, ?, ?, ?, ?)
`)
const insertExample = db.prepare(`
  INSERT INTO examples (word_id, grammar_id, lang, text, translation_zh, order_no) VALUES (?, ?, ?, ?, ?, ?)
`)
const insertWordFts = db.prepare(`
  INSERT INTO words_fts (rowid, headword, reading, gloss_text) VALUES (?, ?, ?, ?)
`)
const insertGrammar = db.prepare(`
  INSERT INTO grammar_points (lang, title, level, structure, meaning_zh, formation, pitfalls, tags)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`)
const insertGrammarFts = db.prepare(`
  INSERT INTO grammar_fts (rowid, title, body) VALUES (?, ?, ?)
`)
const insertPractice = db.prepare(`
  INSERT INTO practice_questions (lang, type, grammar_id, word_id, prompt, options, answer, explanation, source)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`)

const seenWords = new Set()
const stats = { words: 0, senses: 0, examples: 0, grammar: 0, relations: 0, practice: 0, byLang: {} }
const seedGrammarRecords = []

const JA_SEED_CONJ = {
  食べる: 'ichidan', 見る: 'ichidan', 話す: 'godan', 飲む: 'godan', 行く: 'godan',
  する: 'suru', 来る: 'kuru', 面白い: 'i-adj', 大きい: 'i-adj', 小さい: 'i-adj',
  新しい: 'i-adj', 高い: 'i-adj', 安い: 'i-adj', 綺麗: 'na-adj', 好き: 'na-adj'
}

function deriveConjClass(item) {
  if (item.conj_class) return item.conj_class
  if (item.lang === 'en') return ''
  if (item.lang === 'ko') {
    const labels = item.pos ?? item.pos_tags ?? []
    if (labels.includes('동사')) return 'ko-verb'
    if (labels.includes('형용사')) return 'ko-adj'
    return ''
  }
  if (item.lang === 'ja') {
    if (JA_SEED_CONJ[item.headword]) return JA_SEED_CONJ[item.headword]
    const codes = item.pos_codes ?? []
    if (codes.includes('vk')) return 'kuru'
    if (codes.some((code) => code === 'vs' || code === 'vs-i' || code === 'vs-s')) return 'suru'
    if (codes.some((code) => code.startsWith('v1'))) return 'ichidan'
    if (codes.some((code) => code.startsWith('v5'))) return 'godan'
    if (codes.includes('adj-i')) return 'i-adj'
    if (codes.includes('adj-na')) return 'na-adj'
  }
  return ''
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

const LANG_NAMES = { en: '英语', ja: '日语', ko: '韩语' }

function addPractice(type, lang, prompt, options, answer, explanation, wordId, grammarId) {
  insertPractice.run(
    lang,
    type,
    grammarId,
    wordId,
    prompt,
    JSON.stringify(options),
    answer,
    explanation,
    'seed'
  )
  stats.practice += 1
}

function generatePracticeQuestions() {
  const groups = { en: [], ja: [], ko: [] }
  for (const item of seedWords) {
    const firstSense = item.senses?.[0]
    const gloss = Array.isArray(firstSense) ? firstSense[1] : firstSense?.gloss
    if (!gloss) continue
    const row = findWordId.get(item.lang, normalize(item.headword))
    if (!row) continue
    groups[item.lang].push({ headword: item.headword, gloss, wordId: Number(row.id) })
  }

  for (const lang of ['en', 'ja', 'ko']) {
    const group = groups[lang]
    const pool = group.map((entry) => entry.headword)
    group.forEach((entry, index) => {
      addPractice(
        'choice',
        lang,
        `“${entry.gloss}” 对应哪个${LANG_NAMES[lang]}词？`,
        pickOptions(entry.headword, pool, index),
        entry.headword,
        `${entry.headword}：${entry.gloss}`,
        entry.wordId,
        null
      )
      if (index % 4 === 3) {
        addPractice(
          'fill',
          lang,
          `请写出表示“${entry.gloss}”的${LANG_NAMES[lang]}词：`,
          [],
          entry.headword,
          `${entry.headword}：${entry.gloss}`,
          entry.wordId,
          null
        )
      }
    })
  }

  const grammarByLang = { en: [], ja: [], ko: [] }
  for (const item of seedGrammarRecords) grammarByLang[item.lang].push(item)
  for (const lang of ['en', 'ja', 'ko']) {
    const pool = grammarByLang[lang].map((item) => item.title)
    grammarByLang[lang].forEach((item, index) => {
      const example = item.examples?.[0]
      if (!example) return
      const [text, translation] = example
      addPractice(
        'choice',
        lang,
        `“${text}” 使用了哪个语法点？`,
        pickOptions(item.title, pool, index),
        item.title,
        item.meaning,
        null,
        item.id
      )
      if (translation) {
        addPractice(
          'translate',
          lang,
          `请把这句话翻译成中文：${text}`,
          [],
          translation,
          `参考译文：${translation}`,
          null,
          item.id
        )
      }
    })
  }

  const extraEnglish = db
    .prepare(
      `SELECT w.id, w.headword,
        (SELECT s.gloss_zh FROM senses s WHERE s.word_id = w.id ORDER BY s.order_no LIMIT 1) AS gloss
       FROM words w
       WHERE w.lang = 'en' AND w.source != 'seed'
       ORDER BY w.freq_rank
       LIMIT 40`
    )
    .all()
    .filter((row) => row.gloss && row.gloss.length >= 2 && row.gloss.length <= 80)
    .slice(0, 25)
  const extraPool = extraEnglish.map((row) => row.headword)
  extraEnglish.forEach((row, index) => {
    addPractice(
      'choice',
      'en',
      `“${row.gloss}” 对应哪个英语词？`,
      pickOptions(row.headword, extraPool, index),
      row.headword,
      `${row.headword}：${row.gloss}`,
      Number(row.id),
      null
    )
  })
}

function countLang(lang) {
  stats.byLang[lang] = (stats.byLang[lang] ?? 0) + 1
}

function addWord(item) {
  const normalized = normalize(item.headword)
  const key = `${item.lang}|${normalized}`
  if (seenWords.has(key)) return
  seenWords.add(key)

  const reading = item.reading ?? ''
  const result = insertWord.run(
    item.lang,
    item.headword,
    normalized,
    reading,
    item.romaji ?? '',
    item.ipa ?? '',
    JSON.stringify(item.pos_tags ?? item.pos ?? []),
    JSON.stringify(item.pos_cats ?? item.cat ?? ['other']),
    JSON.stringify(item.pos_codes ?? []),
    deriveConjClass(item),
    JSON.stringify(item.exam_tags ?? item.exam ?? []),
    item.freq_rank ?? item.freq ?? 999999,
    item.source ?? 'seed'
  )
  const wordId = Number(result.lastInsertRowid)
  const glosses = []
  const senses = item.senses ?? []
  senses.forEach((sense, index) => {
    let pos = ''
    let gloss = ''
    let lang = item.gloss_lang ?? 'zh'
    if (Array.isArray(sense)) {
      ;[pos, gloss] = sense
    } else if (sense && typeof sense === 'object') {
      pos = sense.pos ?? ''
      gloss = sense.gloss ?? sense.gloss_zh ?? ''
      lang = sense.lang ?? lang
    }
    if (!gloss) return
    insertSense.run(wordId, pos, gloss, lang === 'en' ? 'en' : 'zh', index)
    glosses.push(gloss)
    stats.senses += 1
  })

  ;(item.examples ?? []).forEach((example, index) => {
    let text = ''
    let translation = ''
    if (Array.isArray(example)) {
      ;[text, translation] = example
    } else if (example && typeof example === 'object') {
      text = example.text ?? ''
      translation = example.translation_zh ?? example.zh ?? ''
    }
    if (!text) return
    insertExample.run(wordId, null, item.lang, text, translation, index)
    stats.examples += 1
  })

  insertWordFts.run(wordId, item.headword, reading, glosses.join(' '))
  stats.words += 1
  countLang(item.lang)
}

function addGrammar(item) {
  const result = insertGrammar.run(
    item.lang,
    item.title,
    item.level,
    item.structure ?? '',
    item.meaning,
    item.formation ?? '',
    item.pitfalls ?? '',
    JSON.stringify(item.tags ?? [])
  )
  const grammarId = Number(result.lastInsertRowid)
  ;(item.examples ?? []).forEach((example, index) => {
    const [text, translation] = example
    insertExample.run(null, grammarId, item.lang, text, translation ?? '', index)
    stats.examples += 1
  })
  insertGrammarFts.run(
    grammarId,
    item.title,
    [item.meaning, item.structure, item.formation, item.pitfalls].join(' ')
  )
  seedGrammarRecords.push({ ...item, id: grammarId })
  stats.grammar += 1
}

async function addJsonl(file, langLabel) {
  if (!existsSync(file)) {
    console.log(`skip ${langLabel}: ${path.basename(file)} not found (run npm run import:data)`)
    return
  }
  const reader = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity })
  for await (const line of reader) {
    if (!line.trim()) continue
    addWord(JSON.parse(line))
  }
  console.log(`loaded ${langLabel}: ${path.basename(file)}`)
}

const findWordId = db.prepare('SELECT id FROM words WHERE lang = ? AND normalized = ? LIMIT 1')
const insertRelation = db.prepare(`
  INSERT OR IGNORE INTO word_relations (word_id, related_word_id, relation_type, note, order_no)
  VALUES (?, ?, ?, ?, ?)
`)

function addRelations() {
  for (const item of seedRelations) {
    const fromRow = findWordId.get(item.lang, normalize(item.from))
    const toRow = findWordId.get(item.lang, normalize(item.to))
    if (!fromRow || !toRow) {
      console.warn(`skip relation: ${item.lang} ${item.from} -> ${item.to}`)
      continue
    }
    const fromId = Number(fromRow.id)
    const toId = Number(toRow.id)
    if (fromId === toId) continue
    insertRelation.run(fromId, toId, item.type, item.note ?? '', 0)
    insertRelation.run(toId, fromId, item.type, item.note ?? '', 0)
    stats.relations += 2
  }
}

db.exec('BEGIN IMMEDIATE')
for (const item of seedWords) addWord(item)
for (const item of seedGrammar) addGrammar(item)
await addJsonl(path.join(ROOT, 'scripts', 'dev-data', 'processed', 'en.jsonl'), 'English')
await addJsonl(path.join(ROOT, 'scripts', 'dev-data', 'processed', 'ja.jsonl'), 'Japanese')
for (const item of seedKoExtra) addWord(item)
addRelations()
generatePracticeQuestions()
db.exec('COMMIT')

db.exec("INSERT INTO words_fts(words_fts) VALUES('optimize');")
db.exec("INSERT INTO grammar_fts(grammar_fts) VALUES('optimize');")

const totalWords = db.prepare('SELECT COUNT(*) AS n FROM words').get().n
const totalGrammar = db.prepare('SELECT COUNT(*) AS n FROM grammar_points').get().n
const totalSenses = db.prepare('SELECT COUNT(*) AS n FROM senses').get().n

console.log('--- database built ---')
console.log(`path: ${DB_PATH}`)
console.log(`words total: ${totalWords}`, stats.byLang)
console.log(`senses: ${totalSenses}, examples: ${stats.examples}, grammar: ${totalGrammar}, relations: ${stats.relations}, practice: ${stats.practice}`)
db.close()
