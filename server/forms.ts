import { normalizeQuery } from './search.js'

const LATIN_QUERY = /^[a-z\u00c0-\u024f'’\- .]+$/
const KANA = /[\u3040-\u30ff]/
const HANGUL = /[\uac00-\ud7af]/
const HAN = /[\u4e00-\u9fff]/

const MAX_FORMS = 32
const MAX_PREFIX_FORMS = 8

export interface FormSearch {
  lemma: string[]
  romanized: string[]
  romanizedPrefix: string[]
}

export function isLatinQuery(query: string): boolean {
  return LATIN_QUERY.test(query) && !KANA.test(query) && !HANGUL.test(query) && !HAN.test(query)
}

export function formSearch(input: string): FormSearch {
  const empty: FormSearch = { lemma: [], romanized: [], romanizedPrefix: [] }
  const q = normalizeQuery(input)
  if (!q || q.length > 60) return empty
  const lemma = new Set<string>()
  const romanized = new Set<string>()
  const romanizedPrefix = new Set<string>()
  if (isLatinQuery(q)) {
    for (const form of englishForms(q)) lemma.add(form)
    const kanaVariants = romajiToKanaVariants(q)
    for (const kana of kanaVariants) {
      romanized.add(kana)
      for (const form of japaneseForms(kana)) romanized.add(form)
    }
    const hangulVariants = koreanRomanVariants(q)
    for (const hangul of hangulVariants) romanized.add(hangul)
    const primaryPrefix = kanaVariants[0] ?? hangulVariants[0]
    if (primaryPrefix) romanizedPrefix.add(primaryPrefix)
  } else if (KANA.test(q)) {
    for (const form of japaneseForms(q)) lemma.add(form)
  }
  const clean = (set: Set<string>, cap: number) =>
    [...set].filter((form) => form.length >= 1 && form !== q).slice(0, cap)
  return {
    lemma: clean(lemma, MAX_FORMS),
    romanized: clean(romanized, MAX_FORMS),
    romanizedPrefix: clean(romanizedPrefix, MAX_PREFIX_FORMS)
  }
}

export function formCandidates(input: string): string[] {
  const q = normalizeQuery(input)
  if (!q) return []
  const { lemma, romanized } = formSearch(input)
  const out = new Set([...lemma, ...romanized])
  out.delete(q)
  return [...out].slice(0, MAX_FORMS)
}

export function commonPrefix(values: string[]): string {
  if (!values.length) return ''
  let prefix = values[0]
  for (const value of values.slice(1)) {
    let index = 0
    while (index < prefix.length && index < value.length && prefix[index] === value[index]) index += 1
    prefix = prefix.slice(0, index)
    if (!prefix) return ''
  }
  return prefix
}

// ---------- English ----------

const EN_IRREGULAR: Record<string, string[]> = {
  am: ['be'], is: ['be'], are: ['be'], was: ['be'], were: ['be'], been: ['be'], being: ['be'],
  has: ['have'], had: ['have'], having: ['have'],
  does: ['do'], did: ['do'], done: ['do'], doing: ['do'],
  goes: ['go'], went: ['go'], gone: ['go'], going: ['go'],
  says: ['say'], said: ['say'],
  made: ['make'],
  knew: ['know'], known: ['know'],
  got: ['get'], gotten: ['get'],
  gave: ['give'], given: ['give'],
  took: ['take'], taken: ['take'],
  saw: ['see'], seen: ['see'],
  came: ['come'],
  thought: ['think'],
  bought: ['buy'],
  brought: ['bring'],
  caught: ['catch'],
  taught: ['teach'],
  fought: ['fight'],
  sought: ['seek'],
  found: ['find'],
  told: ['tell'],
  sold: ['sell'],
  held: ['hold'],
  stood: ['stand'],
  understood: ['understand'],
  sat: ['sit'],
  ran: ['run'],
  began: ['begin'], begun: ['begin'],
  drank: ['drink'], drunk: ['drink'],
  swam: ['swim'], swum: ['swim'],
  rang: ['ring'], rung: ['ring'],
  sang: ['sing'], sung: ['sing'],
  sank: ['sink'], sunk: ['sink'],
  won: ['win'],
  lost: ['lose'],
  met: ['meet'],
  fed: ['feed'],
  led: ['lead'],
  built: ['build'],
  sent: ['send'],
  spent: ['spend'],
  lent: ['lend'],
  bent: ['bend'],
  felt: ['feel'],
  kept: ['keep'],
  slept: ['sleep'],
  swept: ['sweep'],
  wept: ['weep'],
  left: ['leave'],
  meant: ['mean'],
  paid: ['pay'],
  laid: ['lay'],
  lain: ['lie'], lying: ['lie'],
  flew: ['fly'], flown: ['fly'],
  grew: ['grow'], grown: ['grow'],
  threw: ['throw'], thrown: ['throw'],
  blew: ['blow'], blown: ['blow'],
  drew: ['draw'], drawn: ['draw'],
  wore: ['wear'], worn: ['wear'],
  tore: ['tear'], torn: ['tear'],
  bore: ['bear'], borne: ['bear'], born: ['bear'],
  broke: ['break'], broken: ['break'],
  spoke: ['speak'], spoken: ['speak'],
  stole: ['steal'], stolen: ['steal'],
  woke: ['wake'], woken: ['wake'],
  chose: ['choose'], chosen: ['choose'],
  froze: ['freeze'], frozen: ['freeze'],
  rose: ['rise'], risen: ['rise'],
  drove: ['drive'], driven: ['drive'],
  rode: ['ride'], ridden: ['ride'],
  wrote: ['write'], written: ['write'],
  bit: ['bite'], bitten: ['bite'],
  hid: ['hide'], hidden: ['hide'],
  ate: ['eat'], eaten: ['eat'],
  fell: ['fall'], fallen: ['fall'],
  forgot: ['forget'], forgotten: ['forget'],
  forgave: ['forgive'], forgiven: ['forgive'],
  shook: ['shake'], shaken: ['shake'],
  mistook: ['mistake'], mistaken: ['mistake'],
  showed: ['show'], shown: ['show'],
  proved: ['prove'], proven: ['prove'],
  sewed: ['sew'], sewn: ['sew'],
  sowed: ['sow'], sown: ['sow'],
  swore: ['swear'], sworn: ['swear'],
  underwent: ['undergo'], undergone: ['undergo'],
  overcame: ['overcome'],
  became: ['become'],
  hung: ['hang'],
  dug: ['dig'],
  stuck: ['stick'],
  struck: ['strike'],
  stung: ['sting'],
  swung: ['swing'],
  shrank: ['shrink'], shrunk: ['shrink'],
  spun: ['spin'],
  spat: ['spit'],
  spoilt: ['spoil'],
  burnt: ['burn'],
  learnt: ['learn'],
  dreamt: ['dream'],
  smelt: ['smell'],
  spelt: ['spell'],
  spilt: ['spill'],
  leapt: ['leap'],
  lit: ['light'],
  slid: ['slide'],
  clung: ['cling'],
  flung: ['fling'],
  slung: ['sling'],
  wrung: ['wring'],
  trod: ['tread'], trodden: ['tread'],
  wove: ['weave'], woven: ['weave'],
  could: ['can', 'could'],
  would: ['will', 'would'],
  should: ['shall', 'should'],
  might: ['may', 'might'],
  children: ['child'],
  men: ['man'],
  women: ['woman'],
  feet: ['foot'],
  teeth: ['tooth'],
  mice: ['mouse'],
  geese: ['goose'],
  people: ['person'],
  oxen: ['ox'],
  lice: ['louse'],
  dice: ['die'],
  cacti: ['cactus'],
  fungi: ['fungus'],
  nuclei: ['nucleus'],
  radii: ['radius'],
  alumni: ['alumnus'],
  analyses: ['analysis'],
  bases: ['basis', 'base'],
  crises: ['crisis'],
  theses: ['thesis'],
  phenomena: ['phenomenon'],
  criteria: ['criterion'],
  data: ['datum'],
  media: ['medium'],
  bacteria: ['bacterium'],
  curricula: ['curriculum'],
  indices: ['index'],
  matrices: ['matrix'],
  vertices: ['vertex'],
  appendices: ['appendix'],
  better: ['good', 'well'],
  best: ['good', 'well'],
  worse: ['bad', 'ill'],
  worst: ['bad', 'ill'],
  more: ['many', 'much'],
  most: ['many', 'much'],
  less: ['little'],
  least: ['little'],
  farther: ['far'],
  farthest: ['far'],
  further: ['far'],
  furthest: ['far'],
  elder: ['old'],
  eldest: ['old']
}

const EN_CONTRACTION_IRREGULAR: Record<string, string[]> = {
  "won't": ['will'],
  "can't": ['can'],
  "shan't": ['shall'],
  "ain't": ['be']
}

function englishForms(word: string): string[] {
  const out = new Set<string>()
  const add = (form: string) => {
    const value = form.replace(/’/g, "'").trim()
    if (value.length >= 1) out.add(value)
  }
  const addWord = (candidate: string) => {
    const irregular = EN_IRREGULAR[candidate]
    if (irregular) {
      for (const lemma of irregular) add(lemma)
      return
    }
    for (const stem of englishStems(candidate)) add(stem)
  }
  const w = word.replace(/’/g, "'")
  for (const lemma of EN_CONTRACTION_IRREGULAR[w] ?? []) add(lemma)
  if (w.includes("'")) {
    if (w.endsWith("n't")) {
      const base = w.slice(0, -3)
      add(base)
      addWord(base)
    } else if (w.endsWith("'s") || w.endsWith("'d") || w.endsWith("'m")) {
      addWord(w.slice(0, -2))
    } else if (w.endsWith("'re") || w.endsWith("'ve") || w.endsWith("'ll")) {
      addWord(w.slice(0, -3))
    }
  }
  const irregular = EN_IRREGULAR[w]
  if (irregular) {
    for (const lemma of irregular) add(lemma)
    return [...out]
  }
  for (const stem of englishStems(w)) add(stem)
  return [...out]
}

function englishStems(word: string): string[] {
  const out: string[] = []
  const add = (form: string) => {
    if (form.length >= 2 && form !== word) out.push(form)
  }
  const addDoubled = (form: string) => {
    if (form.length >= 3) {
      const last = form[form.length - 1]
      if (last === form[form.length - 2] && !'aeiou'.includes(last)) add(form.slice(0, -1))
    }
  }
  if (word.endsWith('iest')) add(word.slice(0, -4) + 'y')
  if (word.endsWith('ier')) add(word.slice(0, -3) + 'y')
  if (word.endsWith('ied')) add(word.slice(0, -3) + 'y')
  if (word.endsWith('ies')) add(word.slice(0, -3) + 'y')
  if (word.endsWith('ves')) {
    add(word.slice(0, -3) + 'f')
    add(word.slice(0, -3) + 'fe')
  }
  if (word.endsWith('ing')) {
    const base = word.slice(0, -3)
    add(base)
    add(base + 'e')
    addDoubled(base)
    if (base.endsWith('y')) add(base.slice(0, -1) + 'ie')
  }
  if (word.endsWith('ed')) {
    const base = word.slice(0, -2)
    add(base)
    add(base + 'e')
    addDoubled(base)
    add(word.slice(0, -1))
  }
  if (word.endsWith('est')) {
    const base = word.slice(0, -3)
    add(base)
    add(base + 'e')
    addDoubled(base)
  }
  if (word.endsWith('er')) {
    const base = word.slice(0, -2)
    add(base)
    add(base + 'e')
    addDoubled(base)
  }
  if (word.endsWith('es')) {
    add(word.slice(0, -2))
    add(word.slice(0, -1))
  }
  if (word.endsWith('s') && !word.endsWith('ss')) add(word.slice(0, -1))
  if (word.endsWith('ly')) add(word.slice(0, -2))
  if (word.endsWith('ness')) add(word.slice(0, -4))
  return out
}

// ---------- Japanese ----------

const JA_IROW_TO_UROW: Record<string, string> = {
  い: 'う', き: 'く', ぎ: 'ぐ', し: 'す', ち: 'つ', に: 'ぬ', ひ: 'ふ', び: 'ぶ', み: 'む', り: 'る'
}

const JA_STEM_SUFFIXES = ['ませんでした', 'ません', 'ました', 'ましょう', 'ます', 'たくなかった', 'たかった', 'たくない', 'たくて', 'たければ', 'たい']

const JA_REWRITE_RULES: Array<[string, string[]]> = [
  ['させられる', ['させる']],
  ['ていませんでした', ['ている']],
  ['でいませんでした', ['でいる']],
  ['ていません', ['ていない']],
  ['でいません', ['でいない']],
  ['ていました', ['ていた']],
  ['でいました', ['でいた']],
  ['ています', ['ている']],
  ['でいます', ['でいる']],
  ['てください', ['て']],
  ['でください', ['で']],
  ['っています', ['っている']],
  ['っている', ['って']],
  ['ってる', ['って']],
  ['んでいる', ['んで']],
  ['んでる', ['んで']],
  ['いている', ['いて']],
  ['いてる', ['いて']],
  ['いでいる', ['いで']],
  ['いでる', ['いで']],
  ['している', ['して']],
  ['してる', ['して']],
  ['ている', ['て']],
  ['でいる', ['で']],
  ['ていた', ['て']],
  ['でいた', ['で']],
  ['ていない', ['て']],
  ['でいない', ['で']],
  ['てる', ['て', 'つ']],
  ['でる', ['で']],
  ['なかった', ['ない']],
  ['なくて', ['ない']],
  ['ないで', ['ない']],
  ['たくなかった', ['たい']],
  ['くない', ['い']],
  ['くなかった', ['い']],
  ['かった', ['い']],
  ['くて', ['い']],
  ['ければ', ['い']],
  ['られる', ['る']],
  ['かれる', ['く']],
  ['がれる', ['ぐ']],
  ['される', ['す', 'する']],
  ['たれる', ['つ']],
  ['なれる', ['ぬ']],
  ['ばれる', ['ぶ']],
  ['まれる', ['む']],
  ['われる', ['う']],
  ['させる', ['る', 'する']],
  ['かせる', ['く']],
  ['がせる', ['ぐ']],
  ['せる', ['す']],
  ['ける', ['く']],
  ['げる', ['ぐ']],
  ['ねる', ['ぬ']],
  ['べる', ['ぶ']],
  ['める', ['む']],
  ['れる', ['る']],
  ['える', ['う']],
  ['わない', ['う']],
  ['かない', ['く']],
  ['がない', ['ぐ']],
  ['さない', ['す']],
  ['たない', ['つ']],
  ['なない', ['ぬ']],
  ['ばない', ['ぶ']],
  ['まない', ['む']],
  ['らない', ['る']],
  ['ない', ['る']],
  ['しよう', ['する']],
  ['こよう', ['くる']],
  ['よう', ['る']],
  ['おう', ['う']],
  ['こう', ['く']],
  ['ごう', ['ぐ']],
  ['そう', ['す']],
  ['とう', ['つ']],
  ['のう', ['ぬ']],
  ['ぼう', ['ぶ']],
  ['もう', ['む']],
  ['ろう', ['る']],
  ['けば', ['く']],
  ['せば', ['す']],
  ['てば', ['つ']],
  ['ねば', ['ぬ']],
  ['べば', ['ぶ']],
  ['めば', ['む']],
  ['れば', ['る']],
  ['えば', ['う']],
  ['って', ['う', 'つ', 'る']],
  ['んで', ['ぬ', 'ぶ', 'む']],
  ['いて', ['く']],
  ['いで', ['ぐ']],
  ['して', ['す', 'する']],
  ['った', ['う', 'つ', 'る']],
  ['んだ', ['ぬ', 'ぶ', 'む']],
  ['いた', ['く']],
  ['いだ', ['ぐ']],
  ['した', ['す', 'する']],
  ['た', ['る']],
  ['て', ['る']],
  ['でした', ['']],
  ['だった', ['']],
  ['じゃなかった', ['']],
  ['ではなかった', ['']],
  ['じゃない', ['']],
  ['ではない', ['']],
  ['です', ['']]
]

const JA_SPECIAL: Record<string, string[]> = {
  行って: ['行く'],
  行った: ['行く'],
  行ってる: ['行く'],
  行ったら: ['行く'],
  いって: ['いく', 'いう'],
  いった: ['いく', 'いう'],
  来て: ['来る'],
  来た: ['来る'],
  きて: ['くる'],
  きた: ['くる'],
  して: ['する'],
  した: ['する'],
  よかった: ['いい', 'よい'],
  よくない: ['いい', 'よい'],
  よければ: ['いい', 'よい'],
  よくて: ['いい', 'よい'],
  きます: ['くる', '来る'],
  きません: ['くる', '来る'],
  きました: ['くる', '来る']
}

function japaneseForms(input: string): string[] {
  const results = new Set<string>()
  const seen = new Set<string>([input])
  const queue: string[] = [input]
  let budget = 300
  while (queue.length > 0 && budget-- > 0) {
    const form = queue.shift() as string
    for (const next of deriveJapanese(form)) {
      if (!next || next === form || seen.has(next)) continue
      seen.add(next)
      results.add(next)
      if (results.size >= 48) {
        budget = 0
        break
      }
      queue.push(next)
    }
  }
  const expanded = new Set(results)
  for (const form of [input, ...results]) {
    if (form.length > 2 && form.endsWith('する')) expanded.add(form.slice(0, -2))
  }
  expanded.delete(input)
  return [...expanded]
}

function deriveJapanese(form: string): string[] {
  const out: string[] = []
  for (const suffix of JA_STEM_SUFFIXES) {
    if (form.length > suffix.length && form.endsWith(suffix)) {
      out.push(...masuStemLemmas(form.slice(0, -suffix.length)))
    }
  }
  for (const [suffix, replacements] of JA_REWRITE_RULES) {
    if (form.length > suffix.length && form.endsWith(suffix)) {
      const base = form.slice(0, -suffix.length)
      for (const replacement of replacements) out.push(base + replacement)
    }
  }
  for (const [word, replacements] of Object.entries(JA_SPECIAL)) {
    if (form === word) out.push(...replacements)
  }
  return out
}

function masuStemLemmas(stem: string): string[] {
  const out: string[] = []
  if (!stem) return out
  if (stem.endsWith('来')) out.push(stem + 'る')
  if (stem.endsWith('し')) out.push(stem.slice(0, -1) + 'する')
  const last = stem[stem.length - 1]
  const uRow = JA_IROW_TO_UROW[last]
  if (uRow) out.push(stem.slice(0, -1) + uRow)
  out.push(stem + 'る')
  return out
}

// ---------- Romaji to Kana ----------

const ROMAJI_TABLE: Record<string, string> = {
  kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ',
  gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
  sha: 'しゃ', shu: 'しゅ', sho: 'しょ', sya: 'しゃ', syu: 'しゅ', syo: 'しょ',
  cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', cya: 'ちゃ', cyu: 'ちゅ', cyo: 'ちょ',
  ja: 'じゃ', ju: 'じゅ', jo: 'じょ', jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ',
  nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ',
  hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ',
  bya: 'びゃ', byu: 'びゅ', byo: 'びょ',
  pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
  mya: 'みゃ', myu: 'みゅ', myo: 'みょ',
  rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
  she: 'しぇ', che: 'ちぇ', je: 'じぇ',
  ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ',
  ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
  sa: 'さ', shi: 'し', si: 'し', su: 'す', se: 'せ', so: 'そ',
  za: 'ざ', ji: 'じ', zi: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
  ta: 'た', chi: 'ち', ti: 'ち', tsu: 'つ', tu: 'つ', te: 'て', to: 'と',
  da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど',
  na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
  ha: 'は', hi: 'ひ', fu: 'ふ', hu: 'ふ', he: 'へ', ho: 'ほ',
  ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
  pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
  ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
  ya: 'や', yu: 'ゆ', yo: 'よ',
  ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
  wa: 'わ', wo: 'を',
  a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
  n: 'ん'
}

const ROMAJI_KEYS = Object.keys(ROMAJI_TABLE).sort((a, b) => b.length - a.length)
const MACRONS: Record<string, string> = { ā: 'aa', ī: 'ii', ū: 'uu', ē: 'ee', ō: 'ou', â: 'aa', î: 'ii', û: 'uu', ê: 'ee', ô: 'ou' }
const VOWELS = new Set(['a', 'i', 'u', 'e', 'o'])

export function romajiToKanaVariants(input: string): string[] {
  const normalized = input
    .toLowerCase()
    .split('')
    .map((char) => MACRONS[char] ?? char)
    .join('')
    .replace(/[’'](?=n)/g, "'")
  const chunks = normalized.split(/[\s\-.]+/).filter(Boolean)
  if (chunks.length === 0) return []
  const converted: string[] = []
  for (const chunk of chunks) {
    const kana = convertRomajiChunk(chunk)
    if (!kana) return []
    converted.push(kana)
  }
  const joined = converted.join('')
  const variants = new Set<string>([joined])
  if (joined.endsWith('わ')) variants.add(joined.slice(0, -1) + 'は')
  return [...variants]
}

function convertRomajiChunk(chunk: string): string | null {
  let out = ''
  let i = 0
  while (i < chunk.length) {
    const char = chunk[i]
    if (char === "'") {
      i += 1
      continue
    }
    if (!/[a-z]/.test(char)) return null
    if (char === 'n') {
      const next = chunk[i + 1]
      if (next === "'") {
        out += 'ん'
        i += 2
        continue
      }
      if (!next || (!VOWELS.has(next) && next !== 'y')) {
        out += 'ん'
        i += 1
        continue
      }
    }
    const nextChar = chunk[i + 1]
    if (nextChar && nextChar === char && !VOWELS.has(char) && char !== 'n') {
      out += 'っ'
      i += 1
      continue
    }
    let matched = false
    for (const key of ROMAJI_KEYS) {
      if (chunk.startsWith(key, i)) {
        out += ROMAJI_TABLE[key]
        i += key.length
        matched = true
        break
      }
    }
    if (!matched) return null
  }
  return out
}

// ---------- Korean romanization ----------

const KO_INITIALS = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ']
const KO_VOWELS = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ']
const KO_FINALS = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ']

const KO_INITIAL_MAP: Array<[string, string[]]> = [
  ['ch', ['ㅊ']],
  ['kk', ['ㄲ']],
  ['tt', ['ㄸ']],
  ['pp', ['ㅃ']],
  ['ss', ['ㅆ']],
  ['jj', ['ㅉ']],
  ['g', ['ㄱ']],
  ['n', ['ㄴ']],
  ['d', ['ㄷ']],
  ['r', ['ㄹ']],
  ['l', ['ㄹ']],
  ['m', ['ㅁ']],
  ['b', ['ㅂ']],
  ['s', ['ㅅ']],
  ['j', ['ㅈ']],
  ['k', ['ㅋ', 'ㄱ']],
  ['t', ['ㅌ', 'ㄷ']],
  ['p', ['ㅍ', 'ㅂ']],
  ['h', ['ㅎ']]
]

const KO_VOWEL_MAP: Array<[string, string[]]> = [
  ['yeo', ['ㅕ']],
  ['yae', ['ㅒ']],
  ['wae', ['ㅙ']],
  ['wo', ['ㅝ']],
  ['we', ['ㅞ']],
  ['wi', ['ㅟ']],
  ['ui', ['ㅢ']],
  ['eu', ['ㅡ']],
  ['ae', ['ㅐ']],
  ['ya', ['ㅑ']],
  ['ye', ['ㅖ']],
  ['yo', ['ㅛ']],
  ['yu', ['ㅠ']],
  ['wa', ['ㅘ']],
  ['oe', ['ㅚ']],
  ['eo', ['ㅓ']],
  ['a', ['ㅏ']],
  ['e', ['ㅔ']],
  ['o', ['ㅗ']],
  ['u', ['ㅜ', 'ㅡ']],
  ['i', ['ㅣ']]
]

const KO_FINAL_MAP: Array<[string, string]> = [
  ['ng', 'ㅇ'],
  ['k', 'ㄱ'],
  ['n', 'ㄴ'],
  ['t', 'ㄷ'],
  ['l', 'ㄹ'],
  ['m', 'ㅁ'],
  ['p', 'ㅂ']
]

export function koreanRomanVariants(input: string): string[] {
  const s = input.replace(/[’'\-\s.]/g, '')
  if (!s || s.length > 32 || !/^[a-z]+$/.test(s)) return []
  const results: string[] = []
  const seen = new Set<string>()
  let visits = 0
  const visitLimit = 1200
  const dfs = (pos: number, acc: string[]): void => {
    if (visits++ > visitLimit || results.length >= 12 || acc.length > 24) return
    if (pos === s.length) {
      const word = acc.join('')
      if (!seen.has(word)) {
        seen.add(word)
        results.push(word)
      }
      return
    }
    const initials = matchInitial(s, pos)
    for (const [initialLen, initial] of initials) {
      const vowelPos = pos + initialLen
      for (const [vowelLen, vowel] of matchVowel(s, vowelPos)) {
        const finalPos = vowelPos + vowelLen
        dfs(finalPos, [...acc, composeSyllable(initial, vowel, '')])
        for (const [finalLen, final] of matchFinal(s, finalPos)) {
          if (finalLen > 0) dfs(finalPos + finalLen, [...acc, composeSyllable(initial, vowel, final)])
        }
      }
    }
  }
  dfs(0, [])
  return results
}

function matchInitial(input: string, pos: number): Array<[number, string]> {
  const out: Array<[number, string]> = []
  if (pos >= input.length) return out
  if (VOWELS.has(input[pos])) out.push([0, 'ㅇ'])
  for (const [key, values] of KO_INITIAL_MAP) {
    if (input.startsWith(key, pos)) {
      for (const value of values) out.push([key.length, value])
    }
  }
  return out
}

function matchVowel(input: string, pos: number): Array<[number, string]> {
  const out: Array<[number, string]> = []
  for (const [key, values] of KO_VOWEL_MAP) {
    if (input.startsWith(key, pos)) {
      for (const value of values) out.push([key.length, value])
    }
  }
  return out
}

function matchFinal(input: string, pos: number): Array<[number, string]> {
  const out: Array<[number, string]> = [[0, '']]
  for (const [key, value] of KO_FINAL_MAP) {
    if (input.startsWith(key, pos)) {
      out.push([key.length, value])
      if (key === 'm' && /^[nm]/.test(input[pos + 1] ?? '')) {
        out.push([key.length, 'ㅂ'])
      }
    }
  }
  return out
}

function composeSyllable(initial: string, vowel: string, final: string): string {
  const initialIndex = KO_INITIALS.indexOf(initial)
  const vowelIndex = KO_VOWELS.indexOf(vowel)
  const finalIndex = KO_FINALS.indexOf(final)
  if (initialIndex < 0 || vowelIndex < 0 || finalIndex < 0) return ''
  return String.fromCharCode(0xac00 + initialIndex * 21 * 28 + vowelIndex * 28 + finalIndex)
}
