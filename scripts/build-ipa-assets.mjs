import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const ROOT = process.cwd()
const DB_PATH = join(ROOT, 'data', 'linguanote.db')
const RAW_DIR = join(ROOT, 'scripts', 'dev-data', 'raw', 'ipa-dict')
const OUT_DIR = join(ROOT, 'public', 'data', 'ipa', 'en')

function parseIpaDict(file) {
  const map = new Map()
  const text = readFileSync(file, 'utf8')
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue
    const tab = line.indexOf('\t')
    if (tab < 0) continue
    const key = line.slice(0, tab).trim().normalize('NFKC').toLowerCase()
    const ipa = line.slice(tab + 1).trim()
    if (key && ipa && !map.has(key)) map.set(key, ipa)
  }
  return map
}

function letterOf(word) {
  const first = word.charAt(0)
  return first >= 'a' && first <= 'z' ? first : '_'
}

const us = parseIpaDict(join(RAW_DIR, 'en_US.txt'))
const uk = parseIpaDict(join(RAW_DIR, 'en_UK.txt'))
const db = new DatabaseSync(DB_PATH)
const words = db
  .prepare("SELECT normalized FROM words WHERE lang = 'en'")
  .all()
  .map((row) => String(row.normalized).normalize('NFKC').toLowerCase())

const chunks = new Map()
let both = 0
let single = 0

for (const word of words) {
  const usIpa = us.get(word) ?? null
  const ukIpa = uk.get(word) ?? null
  if (!usIpa && !ukIpa) continue
  if (usIpa && ukIpa) both += 1
  else single += 1
  const letter = letterOf(word)
  if (!chunks.has(letter)) chunks.set(letter, {})
  chunks.get(letter)[word] = [ukIpa, usIpa]
}

mkdirSync(OUT_DIR, { recursive: true })
mkdirSync(dirname(join(OUT_DIR, 'manifest.json')), { recursive: true })

let total = 0
const letters = {}
for (const [letter, entries] of [...chunks.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  const sorted = Object.fromEntries(
    Object.keys(entries)
      .sort()
      .map((key) => [key, entries[key]])
  )
  writeFileSync(join(OUT_DIR, `${letter}.json`), JSON.stringify(sorted))
  const count = Object.keys(sorted).length
  total += count
  letters[letter] = count
}

writeFileSync(
  join(OUT_DIR, 'manifest.json'),
  JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      source: 'https://github.com/open-dict-data/ipa-dict',
      shape: '[uk, us]',
      total,
      both,
      single,
      letters
    },
    null,
    2
  )
)

db.close()
console.log(`IPA assets written to ${OUT_DIR}`)
console.log({ total, both, single, chunks: chunks.size })
