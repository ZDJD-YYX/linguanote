import type { Example, Lang, RadarCard, WordSummary } from '../shared/types.js'

export interface RadarRow {
  card_id: number
  state: number
  due_at: string
  stability: number
  difficulty: number
  reps: number
  lapses: number
  last_review_at: string | null
  created_at: string
  word_id: number
  lang: Lang
  headword: string
  reading: string
  pos_tags: string[]
  exam_tags: string[]
  gloss: string
  gloss_lang: 'zh' | 'en'
  example_text: string | null
  example_zh: string | null
  recent_forgets: number
  practice_wrongs: number
}

const DAY_MS = 86_400_000

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function buildRadarCard(row: RadarRow, now = Date.now()): RadarCard {
  const stability = Math.max(0, Number(row.stability) || 0)
  const difficulty = Math.max(0, Number(row.difficulty) || 0)
  const dueMs = new Date(row.due_at).getTime()
  const lastMs = new Date(row.last_review_at ?? row.created_at).getTime()
  const dueValid = Number.isFinite(dueMs)
  const lastValid = Number.isFinite(lastMs)
  const elapsedDays = lastValid ? Math.max(0, (now - lastMs) / DAY_MS) : 0
  const daysUntilDue = dueValid ? (dueMs - now) / DAY_MS : 0
  const retrievabilityRaw = 1 / (1 + elapsedDays / (9 * Math.max(stability, 0.1)))
  const retrievability = Math.round(clamp(retrievabilityRaw, 0, 1) * 100)

  let risk = (1 - retrievabilityRaw) * 55
  if (daysUntilDue <= 0) risk += 20
  else if (daysUntilDue <= 2) risk += 12
  else if (daysUntilDue <= 5) risk += 6
  risk += Math.min(14, difficulty * 2)
  risk += Math.min(15, row.lapses * 4)
  risk += Math.min(14, row.recent_forgets * 6)
  risk += Math.min(12, row.practice_wrongs * 3)
  if (stability > 0 && stability < 3) risk += 10
  if (row.state === 3) risk += 8
  if (row.state === 1) risk += 4
  const score = Math.round(clamp(risk, 1, 99))

  const reasons: string[] = []
  if (daysUntilDue < 0) reasons.push(`已逾期 ${Math.ceil(Math.abs(daysUntilDue))} 天`)
  else if (daysUntilDue <= 3) reasons.push(`将在 ${Math.max(1, Math.ceil(daysUntilDue))} 天后到期`)
  if (retrievability < 90) reasons.push(`预测可回忆 ${retrievability}%`)
  if (stability > 0 && stability < 3) reasons.push(`记忆稳定度仅 ${stability.toFixed(1)} 天`)
  if (row.recent_forgets > 0) reasons.push(`近 7 天有 ${row.recent_forgets} 次“忘记”评分`)
  if (row.practice_wrongs > 0) reasons.push(`练习中答错 ${row.practice_wrongs} 次`)
  if (row.lapses > 0) reasons.push(`历史遗忘 ${row.lapses} 次`)
  if (row.state === 3) reasons.push('重新学习中')
  if (!reasons.length) reasons.push('间隔与稳定度不匹配，建议提前一看')

  const word: WordSummary = {
    id: Number(row.word_id),
    lang: row.lang,
    headword: row.headword,
    reading: row.reading,
    pos_tags: row.pos_tags,
    exam_tags: row.exam_tags,
    gloss: row.gloss,
    gloss_lang: row.gloss_lang
  }
  const example: Example | null = row.example_text
    ? { text: row.example_text, translation_zh: row.example_zh ?? '' }
    : null

  return {
    card_id: Number(row.card_id),
    state: row.state,
    due_at: row.due_at,
    stability,
    difficulty,
    reps: Number(row.reps),
    lapses: Number(row.lapses),
    last_review_at: row.last_review_at,
    word,
    example,
    risk: score,
    retrievability,
    days_until_due: Math.round(daysUntilDue * 10) / 10,
    recent_forgets: Number(row.recent_forgets),
    practice_wrongs: Number(row.practice_wrongs),
    reasons: reasons.slice(0, 4)
  }
}

export function sortRadarCards(cards: RadarCard[]): RadarCard[] {
  return [...cards].sort((a, b) => b.risk - a.risk || a.days_until_due - b.days_until_due)
}