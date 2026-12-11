import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs'
import {
  MEMORIZE_DECK_KEYS,
  MEMORIZE_LEVELS,
  deckForLevel,
  wordByKey,
  type MemorizeLevel,
  type MemorizeWord
} from './memorizeDeck'

export const MEMORIZE_STORAGE_KEY = 'linguanote.memorize.v1'
export const DEFAULT_DAILY_GOAL = 10
export const MAX_DAILY_GOAL = 60
export const SESSION_LIMIT = 24
export const MASTERED_DAYS = 21
export const REQUEST_RETENTION = 0.9

const SOON_WINDOW_MS = 20 * 60 * 1000
const MAX_REQUEUE = 2

export type MemorizeGrade = 'again' | 'hard' | 'good'
export type MemorizeStatus = 'new' | 'learning' | 'review' | 'mastered'
export type MemorizeGlossMode = 'zh' | 'en'

export interface MemorizeCard {
  due: string
  stability: number
  difficulty: number
  scheduled_days: number
  learning_steps: number
  reps: number
  lapses: number
  state: number
  last_review: string | null
  first_seen_at: string
  last_answer_at: string
}

export interface MemorizeDaily {
  date: string
  new_learned: number
  answers: number
  good: number
  again: number
}

export interface MemorizeState {
  version: 1
  level: MemorizeLevel
  daily_goal: number
  gloss_mode: MemorizeGlossMode
  favorites: string[]
  cards: Record<string, MemorizeCard>
  daily: MemorizeDaily
}

export interface MemorizeSessionItem {
  word: MemorizeWord
  source: 'due' | 'relearn' | 'new'
  requeue: number
}

export interface MemorizeSessionPlan {
  items: MemorizeSessionItem[]
  due_total: number
  due_soon_total: number
  new_remaining: number
  new_planned: number
  level_remaining: number
}

export interface MemorizeSummary {
  level: MemorizeLevel
  level_label: string
  daily_goal: number
  new_learned: number
  answers: number
  good: number
  due_now: number
  due_soon: number
  next_due_at: string | null
  level_total: number
  level_learned: number
  level_remaining: number
  goal_remaining: number
  counts: Record<MemorizeStatus, number>
}

export interface GradeResult {
  state: MemorizeState
  card: MemorizeCard
  status: MemorizeStatus
  interval: string
  first: boolean
}

const RATING: Record<MemorizeGrade, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good
}

const schedulerCache = new Map<number, ReturnType<typeof fsrs>>()

function schedulerFor(retention: number) {
  const key = clampRetention(retention)
  const cached = schedulerCache.get(key)
  if (cached) return cached
  const scheduler = fsrs(
    generatorParameters({
      request_retention: key,
      maximum_interval: 365
    })
  )
  schedulerCache.set(key, scheduler)
  return scheduler
}

export function clampRetention(value: unknown): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : REQUEST_RETENTION
  return Math.min(0.97, Math.max(0.7, Number(numeric.toFixed(2))))
}

export function localDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function emptyDaily(now: Date): MemorizeDaily {
  return { date: localDateKey(now), new_learned: 0, answers: 0, good: 0, again: 0 }
}

export function createEmptyMemorizeState(now = new Date()): MemorizeState {
  return {
    version: 1,
    level: 'starter',
    daily_goal: DEFAULT_DAILY_GOAL,
    gloss_mode: 'zh',
    favorites: [],
    cards: {},
    daily: emptyDaily(now)
  }
}

export function ensureToday(state: MemorizeState, now = new Date()): MemorizeState {
  if (state.daily.date === localDateKey(now)) return state
  return { ...state, daily: emptyDaily(now) }
}

export function statusOf(card: MemorizeCard | undefined): MemorizeStatus {
  if (!card) return 'new'
  if (card.state === State.Review) {
    return card.scheduled_days >= MASTERED_DAYS ? 'mastered' : 'review'
  }
  if (card.state === State.New) return 'new'
  return 'learning'
}

function toFsrsCard(row: MemorizeCard): Card {
  return {
    due: new Date(row.due),
    stability: row.stability,
    difficulty: row.difficulty,
    scheduled_days: row.scheduled_days,
    learning_steps: row.learning_steps,
    reps: row.reps,
    lapses: row.lapses,
    state: row.state as State,
    last_review: row.last_review ? new Date(row.last_review) : undefined
  }
}

function toStoredCard(card: Card, firstSeenAt: string, answeredAt: string): MemorizeCard {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: Number(card.state),
    last_review: card.last_review ? card.last_review.toISOString() : null,
    first_seen_at: firstSeenAt,
    last_answer_at: answeredAt
  }
}

export function formatDuration(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return '现在'
  const minutes = milliseconds / 60_000
  if (minutes < 1) return '1 分钟内'
  if (minutes < 60) return `${Math.round(minutes)} 分钟`
  const hours = minutes / 60
  if (hours < 24) return `${Math.round(hours)} 小时`
  const days = hours / 24
  if (days < 60) return `${Math.round(days)} 天`
  return `${Math.round(days / 30)} 个月`
}

export function formatDueText(milliseconds: number): string {
  const label = formatDuration(milliseconds)
  if (label === '现在' || label === '1 分钟内') return label
  return `${label}后`
}

export function applyGrade(
  state: MemorizeState,
  wordKey: string,
  grade: MemorizeGrade,
  now = new Date(),
  retention = REQUEST_RETENTION
): GradeResult {
  const base = ensureToday(state, now)
  const existing = base.cards[wordKey]
  const from = existing ? toFsrsCard(existing) : createEmptyCard(now)
  const { card } = schedulerFor(retention).next(from, now, RATING[grade])
  const next = toStoredCard(
    card,
    existing?.first_seen_at ?? now.toISOString(),
    now.toISOString()
  )
  const first = !existing
  const daily: MemorizeDaily = {
    ...base.daily,
    answers: base.daily.answers + 1,
    good: base.daily.good + (grade === 'good' ? 1 : 0),
    again: base.daily.again + (grade === 'again' ? 1 : 0),
    new_learned: base.daily.new_learned + (first ? 1 : 0)
  }
  return {
    state: {
      ...base,
      cards: { ...base.cards, [wordKey]: next },
      daily
    },
    card: next,
    status: statusOf(next),
    interval: formatDuration(new Date(next.due).getTime() - now.getTime()),
    first
  }
}

export function previewIntervals(
  state: MemorizeState,
  wordKey: string,
  now = new Date(),
  retention = REQUEST_RETENTION
): Record<MemorizeGrade, string> {
  const existing = state.cards[wordKey]
  const card = existing ? toFsrsCard(existing) : createEmptyCard(now)
  const record = schedulerFor(retention).repeat(card, now)
  return {
    again: formatDuration(record[Rating.Again].card.due.getTime() - now.getTime()),
    hard: formatDuration(record[Rating.Hard].card.due.getTime() - now.getTime()),
    good: formatDuration(record[Rating.Good].card.due.getTime() - now.getTime())
  }
}

function sameLocalDay(iso: string, now: Date): boolean {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return false
  return localDateKey(parsed) === localDateKey(now)
}

function collectDue(state: MemorizeState, now: Date) {
  const dueNow: { key: string; card: MemorizeCard }[] = []
  const soon: { key: string; card: MemorizeCard }[] = []
  const nowMs = now.getTime()
  for (const [key, card] of Object.entries(state.cards)) {
    if (!MEMORIZE_DECK_KEYS.has(key)) continue
    const dueMs = new Date(card.due).getTime()
    if (Number.isNaN(dueMs)) continue
    const status = statusOf(card)
    if (dueMs <= nowMs) {
      if (status !== 'new') dueNow.push({ key, card })
      continue
    }
    if (
      (status === 'learning' || status === 'review') &&
      dueMs - nowMs <= SOON_WINDOW_MS &&
      sameLocalDay(card.last_answer_at, now)
    ) {
      soon.push({ key, card })
    }
  }
  dueNow.sort((a, b) => new Date(a.card.due).getTime() - new Date(b.card.due).getTime())
  soon.sort((a, b) => new Date(a.card.due).getTime() - new Date(b.card.due).getTime())
  return { dueNow, soon }
}

export function summarizeMemorize(state: MemorizeState, now = new Date()): MemorizeSummary {
  const today = ensureToday(state, now)
  const levelWords = deckForLevel(today.level)
  const counts: Record<MemorizeStatus, number> = { new: 0, learning: 0, review: 0, mastered: 0 }
  let learned = 0
  for (const word of levelWords) {
    const card = today.cards[word.key]
    if (card) learned += 1
    counts[statusOf(card)] += 1
  }
  const { dueNow, soon } = collectDue(today, now)
  const futureDue = Object.values(today.cards)
    .map((card) => new Date(card.due).getTime())
    .filter((time) => Number.isFinite(time) && time > now.getTime())
    .sort((a, b) => a - b)
  const level = MEMORIZE_LEVELS.find((item) => item.id === today.level) ?? MEMORIZE_LEVELS[0]
  return {
    level: today.level,
    level_label: level.label,
    daily_goal: today.daily_goal,
    new_learned: today.daily.new_learned,
    answers: today.daily.answers,
    good: today.daily.good,
    due_now: dueNow.length,
    due_soon: soon.length,
    next_due_at: futureDue.length ? new Date(futureDue[0]).toISOString() : null,
    level_total: levelWords.length,
    level_learned: learned,
    level_remaining: Math.max(0, levelWords.length - learned),
    goal_remaining: Math.max(0, today.daily_goal - today.daily.new_learned),
    counts
  }
}

export function buildSession(
  state: MemorizeState,
  level: MemorizeLevel,
  now = new Date()
): MemorizeSessionPlan {
  const today = ensureToday(state, now)
  const { dueNow, soon } = collectDue(today, now)
  const levelWords = deckForLevel(level)
  const levelRemaining = levelWords.filter((word) => !today.cards[word.key]).length
  const newRemaining = Math.min(
    Math.max(0, today.daily_goal - today.daily.new_learned),
    levelRemaining
  )
  const items: MemorizeSessionItem[] = []
  for (const entry of dueNow) {
    const word = wordByKey(entry.key)
    if (word) items.push({ word, source: 'due', requeue: 0 })
  }
  for (const entry of soon) {
    const word = wordByKey(entry.key)
    if (word) items.push({ word, source: 'relearn', requeue: 0 })
  }
  let newPlanned = 0
  for (const word of levelWords) {
    if (newPlanned >= newRemaining) break
    if (today.cards[word.key]) continue
    items.push({ word, source: 'new', requeue: 0 })
    newPlanned += 1
  }
  const planned = items.slice(0, SESSION_LIMIT)
  return {
    items: planned,
    due_total: dueNow.length,
    due_soon_total: soon.length,
    new_remaining: newRemaining,
    new_planned: planned.filter((item) => item.source === 'new').length,
    level_remaining: levelRemaining
  }
}

export function canRequeue(item: MemorizeSessionItem): boolean {
  return item.requeue < MAX_REQUEUE
}

export function toggleFavorite(state: MemorizeState, wordKey: string): MemorizeState {
  const has = state.favorites.includes(wordKey)
  return {
    ...state,
    favorites: has
      ? state.favorites.filter((key) => key !== wordKey)
      : [...state.favorites, wordKey]
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readNumber(value: unknown, fallback: number, min: number, max: number): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return Math.min(max, Math.max(min, numeric))
}

function readInt(value: unknown, fallback: number, min: number, max: number): number {
  return Math.round(readNumber(value, fallback, min, max))
}

function isLevel(value: unknown): value is MemorizeLevel {
  return value === 'starter' || value === 'explorer' || value === 'advanced'
}

function parseCard(value: unknown, now: Date): MemorizeCard | null {
  if (!isRecord(value)) return null
  const due = typeof value.due === 'string' ? new Date(value.due) : null
  if (!due || Number.isNaN(due.getTime())) return null
  const state = readInt(value.state, 0, 0, 3)
  const lastReview =
    typeof value.last_review === 'string' && !Number.isNaN(new Date(value.last_review).getTime())
      ? value.last_review
      : null
  return {
    due: due.toISOString(),
    stability: readNumber(value.stability, 0, 0, 100_000),
    difficulty: readNumber(value.difficulty, 0, 0, 10),
    scheduled_days: readNumber(value.scheduled_days, 0, 0, 36_500),
    learning_steps: readInt(value.learning_steps, 0, 0, 100),
    reps: readInt(value.reps, 0, 0, 1_000_000),
    lapses: readInt(value.lapses, 0, 0, 1_000_000),
    state,
    last_review: lastReview,
    first_seen_at:
      typeof value.first_seen_at === 'string' ? value.first_seen_at : now.toISOString(),
    last_answer_at:
      typeof value.last_answer_at === 'string' ? value.last_answer_at : now.toISOString()
  }
}

function parseDaily(value: unknown, now: Date): MemorizeDaily {
  if (!isRecord(value) || typeof value.date !== 'string') return emptyDaily(now)
  return {
    date: value.date,
    new_learned: readInt(value.new_learned, 0, 0, 1_000_000),
    answers: readInt(value.answers, 0, 0, 1_000_000),
    good: readInt(value.good, 0, 0, 1_000_000),
    again: readInt(value.again, 0, 0, 1_000_000)
  }
}

export function parseMemorizeState(raw: string | null, now = new Date()): MemorizeState {
  const empty = createEmptyMemorizeState(now)
  if (!raw) return empty
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    return empty
  }
  if (!isRecord(parsed) || parsed.version !== 1) return empty
  const favorites = Array.isArray(parsed.favorites)
    ? [...new Set(parsed.favorites.filter((key): key is string => typeof key === 'string'))].filter(
        (key) => MEMORIZE_DECK_KEYS.has(key)
      )
    : []
  const cards: Record<string, MemorizeCard> = {}
  if (isRecord(parsed.cards)) {
    for (const [key, value] of Object.entries(parsed.cards)) {
      if (!MEMORIZE_DECK_KEYS.has(key)) continue
      const card = parseCard(value, now)
      if (card) cards[key] = card
    }
  }
  return {
    version: 1,
    level: isLevel(parsed.level) ? parsed.level : empty.level,
    daily_goal: readInt(parsed.daily_goal, DEFAULT_DAILY_GOAL, 5, MAX_DAILY_GOAL),
    gloss_mode: parsed.gloss_mode === 'en' ? 'en' : 'zh',
    favorites,
    cards,
    daily: parseDaily(parsed.daily, now)
  }
}

export function loadMemorizeState(now = new Date()): MemorizeState {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(MEMORIZE_STORAGE_KEY)
  } catch {
    raw = null
  }
  return ensureToday(parseMemorizeState(raw, now), now)
}

export function saveMemorizeState(state: MemorizeState): void {
  try {
    localStorage.setItem(MEMORIZE_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // localStorage 是尽力而为；写入失败时本轮仍可继续，只是刷新后不保留。
  }
}
