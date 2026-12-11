import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_DAILY_GOAL,
  SESSION_LIMIT,
  applyGrade,
  buildSession,
  canRequeue,
  createEmptyMemorizeState,
  ensureToday,
  formatDueText,
  formatDuration,
  loadMemorizeState,
  localDateKey,
  parseMemorizeState,
  previewIntervals,
  saveMemorizeState,
  statusOf,
  summarizeMemorize,
  toggleFavorite,
  type MemorizeCard,
  type MemorizeSessionItem,
  type MemorizeState
} from '../src/utils/memorize'
import {
  MEMORIZE_DECK,
  MEMORIZE_LEVELS,
  deckForLevel,
  highlightWord,
  splitExample
} from '../src/utils/memorizeDeck'

const NOW = new Date(2026, 10, 29, 10, 0, 0)

function makeCard(overrides: Partial<MemorizeCard> = {}): MemorizeCard {
  return {
    due: NOW.toISOString(),
    stability: 1,
    difficulty: 5,
    scheduled_days: 0,
    learning_steps: 0,
    reps: 1,
    lapses: 0,
    state: 1,
    last_review: NOW.toISOString(),
    first_seen_at: NOW.toISOString(),
    last_answer_at: NOW.toISOString(),
    ...overrides
  }
}

function stateWith(cards: Record<string, MemorizeCard> = {}, overrides: Partial<MemorizeState> = {}): MemorizeState {
  return { ...createEmptyMemorizeState(NOW), cards, ...overrides }
}

describe('演示词库', () => {
  it('三级各 16 词，key 唯一，例句包含目标词', () => {
    expect(MEMORIZE_LEVELS).toHaveLength(3)
    for (const level of MEMORIZE_LEVELS) {
      expect(deckForLevel(level.id)).toHaveLength(16)
    }
    const keys = new Set(MEMORIZE_DECK.map((word) => word.key))
    expect(keys.size).toBe(MEMORIZE_DECK.length)
    for (const word of MEMORIZE_DECK) {
      const parts = splitExample(word.example, word.headword)
      expect(parts, word.headword).not.toBeNull()
      const rebuilt = `${parts!.before}${word.headword}${parts!.after}`.toLowerCase()
      expect(rebuilt).toBe(word.example.toLowerCase())
      const highlighted = highlightWord(word.example, word.headword)
      expect(highlighted?.match.toLowerCase()).toBe(word.headword)
    }
  })
})

describe('FSRS 排程与状态', () => {
  it('新词点“认识”进入学习中，并累计今日新词', () => {
    const result = applyGrade(createEmptyMemorizeState(NOW), 'curious', 'good', NOW)
    expect(result.first).toBe(true)
    expect(result.status).toBe('learning')
    expect(result.card.reps).toBe(1)
    expect(result.state.daily.new_learned).toBe(1)
    expect(result.state.daily.answers).toBe(1)
    expect(result.state.daily.good).toBe(1)
    const dueMs = new Date(result.card.due).getTime() - NOW.getTime()
    expect(dueMs).toBeGreaterThan(5 * 60 * 1000)
  })

  it('“不认识”比“稍后”更早到期，“稍后”比“认识”更早到期', () => {
    const empty = createEmptyMemorizeState(NOW)
    const again = applyGrade(empty, 'curious', 'again', NOW).card
    const hard = applyGrade(empty, 'curious', 'hard', NOW).card
    const good = applyGrade(empty, 'curious', 'good', NOW).card
    const againDue = new Date(again.due).getTime()
    const hardDue = new Date(hard.due).getTime()
    const goodDue = new Date(good.due).getTime()
    expect(againDue).toBeLessThan(hardDue)
    expect(hardDue).toBeLessThan(goodDue)
    expect(statusOf(again)).toBe('learning')
    expect(statusOf(hard)).toBe('learning')
  })

  it('连续两次“认识”后进入复习中', () => {
    const first = applyGrade(createEmptyMemorizeState(NOW), 'curious', 'good', NOW)
    const secondAt = new Date(NOW.getTime() + 11 * 60 * 1000)
    const second = applyGrade(first.state, 'curious', 'good', secondAt)
    expect(second.status).toBe('review')
    expect(second.card.state).toBe(2)
    expect(new Date(second.card.due).getTime()).toBeGreaterThan(secondAt.getTime() + 24 * 60 * 60 * 1000)
    expect(second.state.daily.new_learned).toBe(1)
    expect(second.state.daily.answers).toBe(2)
  })

  it('四态映射：新词 / 学习中 / 复习中 / 熟练', () => {
    expect(statusOf(undefined)).toBe('new')
    expect(statusOf(makeCard({ state: 1 }))).toBe('learning')
    expect(statusOf(makeCard({ state: 3 }))).toBe('learning')
    expect(statusOf(makeCard({ state: 2, scheduled_days: 3 }))).toBe('review')
    expect(statusOf(makeCard({ state: 2, scheduled_days: 30 }))).toBe('mastered')
  })

  it('答题预览返回三档间隔', () => {
    const preview = previewIntervals(createEmptyMemorizeState(NOW), 'curious', NOW)
    expect(preview.again).toContain('分钟')
    expect(preview.hard).toContain('分钟')
    expect(preview.good).toContain('分钟')
    expect(preview.again).not.toBe(preview.good)
  })

  it('跨天自动重置今日计数', () => {
    const stale = stateWith(
      {},
      { daily: { date: '2026-11-28', new_learned: 7, answers: 9, good: 8, again: 1 } }
    )
    const result = applyGrade(stale, 'curious', 'good', NOW)
    expect(result.state.daily.date).toBe(localDateKey(NOW))
    expect(result.state.daily.new_learned).toBe(1)
    expect(result.state.daily.answers).toBe(1)
    expect(ensureToday(stale, NOW).daily.new_learned).toBe(0)
  })

  it('回炉次数上限为两次', () => {
    const base: MemorizeSessionItem = {
      word: MEMORIZE_DECK[0],
      source: 'new',
      requeue: 0
    }
    expect(canRequeue(base)).toBe(true)
    expect(canRequeue({ ...base, requeue: 1 })).toBe(true)
    expect(canRequeue({ ...base, requeue: 2 })).toBe(false)
  })
})

describe('会话构建与统计', () => {
  it('无学习记录时按每日目标放入新词', () => {
    const plan = buildSession(createEmptyMemorizeState(NOW), 'starter', NOW)
    expect(plan.items).toHaveLength(10)
    expect(plan.items.every((item) => item.source === 'new')).toBe(true)
    expect(plan.new_remaining).toBe(10)
    expect(plan.level_remaining).toBe(16)
    expect(plan.due_total).toBe(0)
  })

  it('到期卡片排在新词前面，回炉卡片标记为 relearn', () => {
    const dueCard = makeCard({ state: 2, scheduled_days: 2, due: new Date(NOW.getTime() - 60_000).toISOString() })
    const soonCard = makeCard({
      state: 1,
      due: new Date(NOW.getTime() + 10 * 60 * 1000).toISOString(),
      last_answer_at: NOW.toISOString()
    })
    const state = stateWith({ curious: dueCard, fragile: soonCard })
    const plan = buildSession(state, 'starter', NOW)
    const keys = plan.items.map((item) => item.word.key)
    expect(keys[0]).toBe('curious')
    expect(keys[1]).toBe('fragile')
    expect(plan.items[0].source).toBe('due')
    expect(plan.items[1].source).toBe('relearn')
    expect(plan.due_total).toBe(1)
    expect(plan.due_soon_total).toBe(1)
    expect(plan.new_planned).toBe(10)
    expect(plan.items).toHaveLength(12)
  })

  it('今日新词达到目标后不再加入新词', () => {
    const state = stateWith(
      {},
      { daily: { date: localDateKey(NOW), new_learned: 10, answers: 10, good: 10, again: 0 } }
    )
    const plan = buildSession(state, 'starter', NOW)
    expect(plan.items).toHaveLength(0)
    expect(plan.new_remaining).toBe(0)
    expect(plan.level_remaining).toBe(16)
  })

  it('单轮会话不超过上限', () => {
    const cards: Record<string, MemorizeCard> = {}
    for (const word of MEMORIZE_DECK) {
      cards[word.key] = makeCard({
        state: 2,
        scheduled_days: 3,
        due: new Date(NOW.getTime() - 60_000).toISOString()
      })
    }
    const plan = buildSession(stateWith(cards), 'starter', NOW)
    expect(plan.items).toHaveLength(SESSION_LIMIT)
    expect(plan.due_total).toBeGreaterThan(SESSION_LIMIT)
  })

  it('统计待复习、本级进度与状态分布', () => {
    const cards = {
      curious: makeCard({ state: 1 }),
      fragile: makeCard({ state: 2, scheduled_days: 3 }),
      generous: makeCard({ state: 2, scheduled_days: 30 }),
      abandon: makeCard({ state: 2, scheduled_days: 2 })
    }
    const summary = summarizeMemorize(stateWith(cards), NOW)
    expect(summary.level_total).toBe(16)
    expect(summary.level_learned).toBe(3)
    expect(summary.level_remaining).toBe(13)
    expect(summary.due_now).toBe(4)
    expect(summary.counts.new).toBe(13)
    expect(summary.counts.learning).toBe(1)
    expect(summary.counts.review).toBe(1)
    expect(summary.counts.mastered).toBe(1)
  })
})

describe('本地持久化与容错', () => {
  let store: Map<string, string>

  beforeEach(() => {
    store = new Map()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      }
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('保存后可恢复学习状态与收藏', () => {
    const graded = applyGrade(createEmptyMemorizeState(NOW), 'curious', 'good', NOW)
    const withFavorite = toggleFavorite(graded.state, 'curious')
    saveMemorizeState(withFavorite)
    const loaded = loadMemorizeState(NOW)
    expect(loaded.cards.curious?.reps).toBe(1)
    expect(loaded.favorites).toContain('curious')
    expect(loaded.daily.new_learned).toBe(1)
  })

  it('损坏的 JSON 或未知词条会被忽略', () => {
    expect(parseMemorizeState('{bad json', NOW).cards).toEqual({})
    const raw = JSON.stringify({
      version: 1,
      level: 'explorer',
      daily_goal: 999,
      gloss_mode: 'en',
      favorites: ['curious', 'not-in-deck'],
      cards: {
        curious: makeCard(),
        ghost: makeCard(),
        broken: { due: 'nope' }
      },
      daily: { date: localDateKey(NOW), new_learned: 2, answers: 2, good: 2, again: 0 }
    })
    const parsed = parseMemorizeState(raw, NOW)
    expect(parsed.level).toBe('explorer')
    expect(parsed.daily_goal).toBe(MAX_DAILY_GOAL)
    expect(parsed.gloss_mode).toBe('en')
    expect(parsed.favorites).toEqual(['curious'])
    expect(Object.keys(parsed.cards)).toEqual(['curious'])
  })

  it('localStorage 不可用时读写不抛错', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      }
    })
    expect(() => saveMemorizeState(createEmptyMemorizeState(NOW))).not.toThrow()
    expect(loadMemorizeState(NOW).cards).toEqual({})
  })
})

describe('展示辅助', () => {
  it('间隔文案按分钟 / 小时 / 天分级', () => {
    expect(formatDuration(-1)).toBe('现在')
    expect(formatDuration(30_000)).toBe('1 分钟内')
    expect(formatDuration(60_000)).toBe('1 分钟')
    expect(formatDuration(90 * 60_000)).toBe('2 小时')
    expect(formatDuration(3 * 24 * 60 * 60_000)).toBe('3 天')
    expect(formatDuration(60 * 24 * 60 * 60_000)).toBe('2 个月')
    expect(formatDueText(30_000)).toBe('1 分钟内')
    expect(formatDueText(60_000)).toBe('1 分钟后')
    expect(formatDueText(-1)).toBe('现在')
  })

  it('localDateKey 输出补零日期', () => {
    expect(localDateKey(new Date(2026, 0, 5, 9, 0, 0))).toBe('2026-01-05')
  })
})
