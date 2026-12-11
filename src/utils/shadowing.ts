export type ShadowingLang = 'en' | 'ja' | 'ko'

export interface ConfusionPair {
  a: string
  b: string
  tip: string
}

export interface WordDiff {
  targetTokens: string[]
  transcriptTokens: string[]
  missing: string[]
  extra: string[]
  substitutions: Array<{ target: string; heard: string }>
  matchedCount: number
  coverage: number
}

export type ShadowingIssueKind = 'no-speech' | 'confusion' | 'missing' | 'extra' | 'pace' | 'pause'

export interface ShadowingIssue {
  kind: ShadowingIssueKind
  title: string
  detail: string
  words?: string[]
  targetWord?: string
  heardWord?: string
  pair?: ConfusionPair
}

export interface ShadowingFeedback {
  score: number
  coverage: number
  matchedCount: number
  targetCount: number
  wordCount: number
  paceWpm: number
  pauseCount: number
  issues: ShadowingIssue[]
  topHint: string
  summary: string
  diff: WordDiff
  pairs: ConfusionPair[]
  stressTips: Array<{ word: string; tip: string }>
}

export interface ShadowingInput {
  target: string
  transcript: string
  durationSec: number
  pauseCount: number
  lang?: ShadowingLang
}

const PAIR_TIPS: ConfusionPair[] = [
  {
    a: 'thirteen',
    b: 'thirty',
    tip: '-teen 结尾重音在第二音节（thir-TEEN）；-ty 结尾重音在第一音节（THIR-ty），尾音轻而短。'
  },
  {
    a: 'fourteen',
    b: 'forty',
    tip: 'fourteen 重音在后；forty 重音在前，且中间不读出 u 的音。'
  },
  {
    a: 'fifteen',
    b: 'fifty',
    tip: 'fifteen 重音在 -teen；fifty 重音在首音节，-ty 轻读。'
  },
  {
    a: 'think',
    b: 'sink',
    tip: 'think 的 th 要舌尖轻触上齿；sink 用 s 起音。'
  },
  {
    a: 'three',
    b: 'tree',
    tip: 'three 以 th 起音；tree 以 t 起音。'
  },
  {
    a: 'mouth',
    b: 'mouse',
    tip: 'mouth 以 th 收尾；mouse 以 s 收尾。'
  },
  {
    a: 'ship',
    b: 'sheep',
    tip: 'ship 是短元音 /ɪ/；sheep 是长元音 /iː/。'
  },
  {
    a: 'live',
    b: 'leave',
    tip: 'live 的 i 短促；leave 的 ea 拉长。'
  },
  {
    a: 'full',
    b: 'fool',
    tip: 'full 是短 /ʊ/；fool 是长 /uː/。'
  }
]

const STRESS_TIPS: Record<string, string> = {
  thirteen: 'thir-TEEN：重音在第二音节，尾音拉长。',
  thirty: 'THIR-ty：重音在第一音节，-ty 轻而短。',
  fourteen: 'four-TEEN：重音在第二音节。',
  forty: 'FOR-ty：重音在第一音节，-ty 轻读。',
  fifteen: 'fif-TEEN：重音在第二音节。',
  fifty: 'FIF-ty：重音在第一音节，-ty 轻读。',
  sixteen: 'six-TEEN：重音在第二音节。',
  sixty: 'SIX-ty：重音在第一音节，-ty 轻读。',
  seventeen: 'seven-TEEN：重音在最后音节。',
  seventy: 'SEV-en-ty：重音在第一音节。',
  eighteen: 'eigh-TEEN：重音在第二音节。',
  eighty: 'EIGH-ty：重音在第一音节。',
  nineteen: 'nine-TEEN：重音在第二音节。',
  ninety: 'NINE-ty：重音在第一音节。'
}

const PAIR_LOOKUP = new Map<string, ConfusionPair>()
for (const pair of PAIR_TIPS) {
  PAIR_LOOKUP.set(`${pair.a}|${pair.b}`, pair)
  PAIR_LOOKUP.set(`${pair.b}|${pair.a}`, pair)
}

const ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen'
]
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

function numberToWords(value: number): string {
  if (value < 20) return ONES[value] ?? String(value)
  if (value < 100) {
    const ten = TENS[Math.floor(value / 10)] ?? ''
    const one = value % 10 ? ` ${ONES[value % 10]}` : ''
    return ten + one
  }
  return String(value)
}

function normalizeNumbers(text: string): string {
  return text
    .replace(/\b(\d{1,2}):(\d{2})\b/g, (_, hour: string, minute: string) => {
      return `${numberToWords(Number(hour))} ${numberToWords(Number(minute))}`
    })
    .replace(/\b(\d{1,2})\b/g, (_, value: string) => numberToWords(Number(value)))
}

function cleanText(text: string): string {
  return normalizeNumbers(text)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[“”‘’]/g, "'")
    .replace(/[^\p{L}\p{N}'\s-]/gu, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function tokenizeShadowingText(text: string, lang: ShadowingLang = 'en'): string[] {
  const cleaned = cleanText(text)
  if (!cleaned) return []
  if (lang !== 'en') return Array.from(cleaned.replace(/\s+/g, ''))
  return cleaned.split(' ').filter(Boolean)
}

function diffTokens(targetTokens: string[], transcriptTokens: string[]): WordDiff {
  const n = targetTokens.length
  const m = transcriptTokens.length
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] =
        targetTokens[i] === transcriptTokens[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }

  const missing: string[] = []
  const extra: string[] = []
  const substitutions: Array<{ target: string; heard: string }> = []
  let matchedCount = 0
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (targetTokens[i] === transcriptTokens[j]) {
      matchedCount += 1
      i += 1
      j += 1
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      missing.push(targetTokens[i])
      i += 1
    } else {
      extra.push(transcriptTokens[j])
      j += 1
    }
  }
  while (i < n) {
    missing.push(targetTokens[i])
    i += 1
  }
  while (j < m) {
    extra.push(transcriptTokens[j])
    j += 1
  }

  for (const targetWord of missing) {
    for (const heardWord of extra) {
      if (!PAIR_LOOKUP.has(`${targetWord}|${heardWord}`)) continue
      if (substitutions.some((item) => item.target === targetWord && item.heard === heardWord)) continue
      substitutions.push({ target: targetWord, heard: heardWord })
    }
  }

  // LCS 会把「thirteen thirty → thirty thirteen」看成漏一个、多一个；
  // 相邻词序对调要单独识别，否则会把同一词误报成漏词/多词。
  for (let targetIndex = 0; targetIndex < n - 1; targetIndex += 1) {
    const first = targetTokens[targetIndex]
    const second = targetTokens[targetIndex + 1]
    if (first === second || !PAIR_LOOKUP.has(`${first}|${second}`)) continue
    for (let heardIndex = 0; heardIndex < m - 1; heardIndex += 1) {
      if (transcriptTokens[heardIndex] !== second || transcriptTokens[heardIndex + 1] !== first) continue
      if (substitutions.some((item) => item.target === first && item.heard === second)) continue
      substitutions.push({ target: first, heard: second })
      removeOne(missing, first)
      removeOne(extra, first)
      removeOne(missing, second)
      removeOne(extra, second)
      break
    }
  }

  const coverage = n ? matchedCount / n : 0
  return {
    targetTokens,
    transcriptTokens,
    missing,
    extra,
    substitutions,
    matchedCount,
    coverage
  }
}

function uniqueWords(words: string[]): string[] {
  return Array.from(new Set(words))
}

function removeOne(words: string[], value: string): void {
  const index = words.indexOf(value)
  if (index >= 0) words.splice(index, 1)
}

function collectPairs(diff: WordDiff): ConfusionPair[] {
  const pairs: ConfusionPair[] = []
  const seen = new Set<string>()
  for (const substitution of diff.substitutions) {
    const pair = PAIR_LOOKUP.get(`${substitution.target}|${substitution.heard}`)
    if (!pair || seen.has(`${pair.a}|${pair.b}`)) continue
    seen.add(`${pair.a}|${pair.b}`)
    pairs.push(pair)
  }
  for (const word of diff.missing) {
    const candidates = PAIR_TIPS.filter((pair) => pair.a === word || pair.b === word)
    const pair = candidates[0]
    if (!pair || seen.has(`${pair.a}|${pair.b}`)) continue
    seen.add(`${pair.a}|${pair.b}`)
    pairs.push(pair)
  }
  return pairs.slice(0, 3)
}

function collectStressTips(targetTokens: string[], pairs: ConfusionPair[]): Array<{ word: string; tip: string }> {
  const tips: Array<{ word: string; tip: string }> = []
  const seen = new Set<string>()
  const pairWords = new Set(pairs.flatMap((pair) => [pair.a, pair.b]))
  for (const word of targetTokens) {
    const tip = STRESS_TIPS[word]
    if (!tip || seen.has(word) || pairWords.has(word)) continue
    seen.add(word)
    tips.push({ word, tip })
  }
  return tips.slice(0, 3)
}

function formatWords(words: string[], limit = 4): string {
  const unique = uniqueWords(words)
  const visible = unique.slice(0, limit).join('、')
  return unique.length > limit ? `${visible} 等` : visible
}

export function buildShadowingFeedback(input: ShadowingInput): ShadowingFeedback {
  const lang = input.lang ?? 'en'
  const targetTokens = tokenizeShadowingText(input.target, lang)
  const transcriptTokens = tokenizeShadowingText(input.transcript, lang)
  const diff = diffTokens(targetTokens, transcriptTokens)
  const issues: ShadowingIssue[] = []
  const duration = Math.max(0, input.durationSec)
  const pauseCount = Math.max(0, Math.round(input.pauseCount))
  const wordCount = transcriptTokens.length
  const paceWpm = duration > 0 && wordCount > 0 ? (wordCount / duration) * 60 : 0

  if (!transcriptTokens.length) {
    issues.push({
      kind: 'no-speech',
      title: '没有识别到语音',
      detail: '先检查麦克风权限和环境噪音，再靠近麦克风、用正常音量读完整句。'
    })
  } else {
    for (const substitution of diff.substitutions) {
      const pair = PAIR_LOOKUP.get(`${substitution.target}|${substitution.heard}`)
      issues.push({
        kind: 'confusion',
        title: `目标词「${substitution.target}」被识别成「${substitution.heard}」`,
        detail: pair?.tip ?? '这两个词在发音上容易混，先分别听示范再对比。',
        targetWord: substitution.target,
        heardWord: substitution.heard,
        pair
      })
    }

    const unpairedMissing = diff.missing.filter(
      (word) =>
        !diff.substitutions.some((item) => item.target === word) &&
        !['a', 'an', 'the'].includes(word)
    )
    if (unpairedMissing.length) {
      issues.push({
        kind: 'missing',
        title: `漏掉或未被识别的词：${formatWords(unpairedMissing)}`,
        detail: '先放慢到 0.8x 跟读，确认每个词都读到，再恢复常速。',
        words: uniqueWords(unpairedMissing)
      })
    }

    const unpairedExtra = diff.extra.filter(
      (word) =>
        !diff.substitutions.some((item) => item.heard === word) &&
        !['a', 'an', 'the'].includes(word)
    )
    if (unpairedExtra.length) {
      issues.push({
        kind: 'extra',
        title: `多出的词：${formatWords(unpairedExtra)}`,
        detail: '先只读目标句，不额外补充词；如果识别误判，可以再录一次确认。',
        words: uniqueWords(unpairedExtra)
      })
    }

    if (wordCount >= 4 && paceWpm > 165) {
      issues.push({
        kind: 'pace',
        title: `语速偏快：约 ${Math.round(paceWpm)} wpm`,
        detail: '先跟 0.8x 示范，把词尾和重音读完整，再把速度提回来。'
      })
    } else if (wordCount >= 4 && paceWpm > 0 && paceWpm < 80) {
      issues.push({
        kind: 'pace',
        title: `语速偏慢：约 ${Math.round(paceWpm)} wpm`,
        detail: '先按意群连着读，不要逐词停顿；目标参考约 100–140 wpm。'
      })
    }

    if (pauseCount >= 3) {
      issues.push({
        kind: 'pause',
        title: `检测到 ${pauseCount} 次较长停顿`,
        detail: '按意群断句，而不是每个词都停；先听示范的节奏，再跟着读。'
      })
    }
  }

  const pacePenalty = wordCount >= 4 ? Math.min(30, (Math.abs(paceWpm - 120) / 120) * 35) : 0
  const pausePenalty = Math.min(30, pauseCount * 7)
  const fluency = Math.max(0, 100 - pacePenalty - pausePenalty)
  const score = transcriptTokens.length ? Math.round(diff.coverage * 70 + fluency * 0.3) : 0

  const pairs = collectPairs(diff)
  const stressTips = collectStressTips(targetTokens, pairs)
  const firstIssue = issues[0]
  let topHint = '识别文本一致，保持这个节奏，再录一遍做对比。'
  if (firstIssue) {
    if (firstIssue.kind === 'confusion') {
      topHint = `目标词「${firstIssue.targetWord}」被听成了「${firstIssue.heardWord}」，${firstIssue.pair?.tip ?? '先听两词对比。'}`
    } else {
      topHint = `${firstIssue.title}。${firstIssue.detail}`
    }
  } else if (pauseCount >= 3 && !issues.some((item) => item.kind === 'pause')) {
    topHint = `识别文本一致，但检测到 ${pauseCount} 次停顿；下一次试着按意群连起来。`
  }

  const summary = transcriptTokens.length
    ? `识别到 ${diff.matchedCount}/${targetTokens.length} 个词 · 语速 ${Math.round(paceWpm)} wpm · 停顿 ${pauseCount} 次`
    : `时长 ${duration.toFixed(1)} 秒 · 未获得可对比的识别文本`

  return {
    score: Math.min(100, Math.max(0, score)),
    coverage: diff.coverage,
    matchedCount: diff.matchedCount,
    targetCount: targetTokens.length,
    wordCount,
    paceWpm,
    pauseCount,
    issues,
    topHint,
    summary,
    diff,
    pairs,
    stressTips
  }
}