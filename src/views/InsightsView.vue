<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api, ApiError } from '@/api'
import type { AiQuota, DailyPoint, PracticeMistake, ReviewSummary, StatsOverview } from '@shared/types'
import LangBadge from '@/components/LangBadge.vue'
import { readCache, writeCache } from '@/utils/cache'
import {
  formatOutputSeconds,
  OUTPUT_UPDATED_EVENT,
  outputSummary,
  type OutputSummary
} from '@/utils/outputQuota'

interface WeakPoint {
  key: string
  label: string
  lang: PracticeMistake['lang']
  type: PracticeMistake['type']
  grammarId: number | null
  wordId: number | null
  wrong: number
  count: number
  lastAt: string | null
}

interface Recommendation {
  kicker: string
  title: string
  reason: string
  cta: string
  to: { name: string; query?: Record<string, string> }
  tone: 'jade' | 'amber' | 'blue'
}

interface InsightsCache {
  overview: StatsOverview
  summary: ReviewSummary
  mistakes: PracticeMistake[]
  quota: AiQuota
  daily: DailyPoint[]
}

const overview = ref<StatsOverview | null>(null)
const summary = ref<ReviewSummary | null>(null)
const mistakes = ref<PracticeMistake[]>([])
const quota = ref<AiQuota | null>(null)
const daily = ref<DailyPoint[]>([])
const output = ref<OutputSummary>(outputSummary())
const loading = ref(true)
const error = ref('')

const typeLabels: Record<string, string> = { choice: '选择题', fill: '填空题', translate: '翻译题' }
const langLabels: Record<string, string> = { en: '英语', ja: '日语', ko: '韩语' }

function percent(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0
}

const cardsTotal = computed(() => Number(overview.value?.cards_total ?? 0))
const cardsMature = computed(() => Number(overview.value?.cards_mature ?? 0))
const cardRate = computed(() => percent(cardsMature.value, cardsTotal.value))
const practiceAttempts = computed(() => Number(overview.value?.practice_attempts ?? 0))
const practiceCorrect = computed(() => Number(overview.value?.practice_correct ?? 0))
const practiceRate = computed(() => percent(practiceCorrect.value, practiceAttempts.value))
const mistakeTotal = computed(() => mistakes.value.length)
const mistakeMastered = computed(() => mistakes.value.filter((item) => item.mastered).length)
const mistakeRate = computed(() => percent(mistakeMastered.value, mistakeTotal.value))

const dueTotal = computed(() => Number(summary.value?.total_due ?? 0))
const doneToday = computed(() => Number(summary.value?.done_today ?? 0))
const goalToday = computed(() => Number(summary.value?.goal ?? 0))
const goalRate = computed(() => percent(doneToday.value, goalToday.value))

const topDueLang = computed(() => {
  const due = summary.value?.due_by_lang
  if (!due) return 'all'
  const entries = Object.entries(due) as Array<['en' | 'ja' | 'ko', number]>
  const winner = entries.sort((a, b) => b[1] - a[1])[0]
  return winner && winner[1] > 0 ? winner[0] : 'all'
})

const masteryCards = computed(() => [
  {
    label: '词汇稳定度',
    value: `${cardRate.value}%`,
    detail: `${cardsMature.value} / ${cardsTotal.value} 张卡稳定度 ≥ 21 天`,
    hint: 'FSRS 复习态且稳定度达标，才算长期记住。',
    tone: 'jade'
  },
  {
    label: '错题掌握率',
    value: `${mistakeRate.value}%`,
    detail: `${mistakeMastered.value} / ${mistakeTotal.value} 道题连续答对 2 次`,
    hint: '不是重做一次就对，要连续两次无提示答对。',
    tone: 'amber'
  },
  {
    label: '练习正确率',
    value: `${practiceRate.value}%`,
    detail: `累计 ${practiceAttempts.value} 次作答 · ${practiceCorrect.value} 次正确`,
    hint: '累计数据，比单次分数更稳定。',
    tone: 'blue'
  }
])

const weakPoints = computed<WeakPoint[]>(() => {
  const groups = new Map<string, WeakPoint>()
  for (const item of mistakes.value) {
    if (item.mastered) continue
    const key = [item.lang, item.type, item.target_label, item.grammar_id ?? '', item.word_id ?? ''].join('|')
    const current = groups.get(key) ?? {
      key,
      label: item.target_label || typeLabels[item.type] || '未标注知识点',
      lang: item.lang,
      type: item.type,
      grammarId: item.grammar_id ?? null,
      wordId: item.word_id ?? null,
      wrong: 0,
      count: 0,
      lastAt: null
    }
    current.wrong += item.wrong_count
    current.count += 1
    if (item.last_at && (!current.lastAt || item.last_at > current.lastAt)) current.lastAt = item.last_at
    groups.set(key, current)
  }
  return Array.from(groups.values())
    .sort((a, b) => b.wrong - a.wrong || b.count - a.count)
    .slice(0, 3)
})

function weakLink(point: WeakPoint): { name: string; query: Record<string, string> } {
  const query: Record<string, string> = { lang: point.lang, type: point.type, label: point.label }
  if (point.grammarId) query.grammar_id = String(point.grammarId)
  else if (point.wordId) query.word_id = String(point.wordId)
  return { name: 'practice', query }
}

const recommendations = computed<Recommendation[]>(() => {
  const list: Recommendation[] = []
  if (dueTotal.value > 0) {
    const lang = topDueLang.value
    list.push({
      kicker: '01 复习',
      title: `先清 ${dueTotal.value} 张到期卡`,
      reason: lang === 'all' ? '队列已经到期，先处理最紧急的记忆负债。' : `${langLabels[lang]}队列最多，先从这里开始。`,
      cta: '开始复习',
      to: { name: 'review', query: lang === 'all' ? {} : { lang } },
      tone: 'jade'
    })
  } else {
    list.push({
      kicker: '01 复习',
      title: '今天没有到期卡',
      reason: '把时间留给错题复测或新题，不要为了打卡重复刷简单内容。',
      cta: '去练习',
      to: { name: 'practice' },
      tone: 'jade'
    })
  }

  const weakest = weakPoints.value[0]
  if (weakest) {
    list.push({
      kicker: '02 补弱',
      title: `补「${weakest.label}」`,
      reason: `累计答错 ${weakest.wrong} 次，涉及 ${weakest.count} 道题；先做 5 道同类题。`,
      cta: '针对练习',
      to: weakLink(weakest),
      tone: 'amber'
    })
  } else {
    list.push({
      kicker: '02 补弱',
      title: '错题本已清空',
      reason: '用 AI 口语把本周场景说出来，验证是否真的会用。',
      cta: '去 AI 口语',
      to: { name: 'ai', query: { lang: 'en', scene: 'daily' } },
      tone: 'amber'
    })
  }

  const remaining = quota.value ? Math.max(0, quota.value.limit - quota.value.used) : 0
  const aiLang = weakest?.lang ?? 'en'
  if (!quota.value || remaining > 0) {
    list.push({
      kicker: '03 输出',
      title: '开口 5 分钟',
      reason:
        quota.value && quota.value.used === 0
          ? '今天还没有 AI 互动；主动表达是掌握度的另一条腿。'
          : `今天 AI 已用 ${quota.value?.used ?? 0}/${quota.value?.limit ?? 0} 次，留一点配额给真实表达。`,
      cta: '去对话',
      to: { name: 'ai', query: { lang: aiLang, scene: 'daily' } },
      tone: 'blue'
    })
  } else {
    list.push({
      kicker: '03 输出',
      title: 'AI 配额已用完',
      reason: '改做 60 秒无提示复述，或把最弱的一道错题重新讲一遍。',
      cta: '去练习',
      to: { name: 'practice' },
      tone: 'blue'
    })
  }
  return list
})

const maxDaily = computed(() => Math.max(1, ...daily.value.map((item) => item.reviews)))
function barHeight(value: number): string {
  if (value <= 0) return '0%'
  return Math.max(6, Math.round((value / maxDaily.value) * 100)) + '%'
}

function formatDate(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

function applyData(data: InsightsCache) {
  overview.value = data.overview
  summary.value = data.summary
  mistakes.value = data.mistakes
  quota.value = data.quota
  daily.value = data.daily
}

async function load() {
  loading.value = true
  error.value = ''
  const cached = readCache<InsightsCache>('insights.v2')
  if (cached) {
    applyData(cached)
    loading.value = false
  }
  try {
    const [overviewData, summaryData, mistakeData, quotaData, dailyData] = await Promise.all([
      api.statsOverview(),
      api.reviewSummary(),
      api.practiceMistakes({ lang: 'all', mastered: 'all' }),
      api.aiQuota(),
      api.statsDaily(7)
    ])
    const fresh: InsightsCache = {
      overview: overviewData,
      summary: summaryData,
      mistakes: mistakeData.items,
      quota: quotaData,
      daily: dailyData
    }
    applyData(fresh)
    writeCache('insights.v2', fresh)
  } catch (err) {
    if (!cached) error.value = err instanceof ApiError ? err.message : '学习诊断加载失败'
  } finally {
    loading.value = false
  }
}

function refreshOutput() {
  output.value = outputSummary()
}

onMounted(() => {
  refreshOutput()
  window.addEventListener(OUTPUT_UPDATED_EVENT, refreshOutput)
  load()
})

onBeforeUnmount(() => {
  window.removeEventListener(OUTPUT_UPDATED_EVENT, refreshOutput)
})
</script>

<template>
  <section class="insights-page">
    <div class="page-head">
      <p class="eyebrow">学习诊断</p>
      <h1 class="serif">先看薄弱点，再决定今天学什么。</h1>
      <p class="sub">推荐来自你的错题、到期卡片和练习记录，不按课程库存排序。</p>
    </div>

    <div v-if="loading" class="panel state-panel" role="status">正在整理你的学习诊断…</div>
    <div v-else-if="error" class="panel state-panel error">
      {{ error }}
      <button class="btn btn-ghost retry" @click="load">重试</button>
    </div>

    <template v-else>
      <RouterLink v-if="output.remaining > 0" v-reveal class="panel output-priority" to="/output">
        <div>
          <span class="eyebrow">先补说</span>
          <strong>本周有效语音还差 {{ formatOutputSeconds(output.remaining) }}</strong>
          <span class="output-priority-sub">先完成输出配额，再看新内容；每周目标是 15 分钟。</span>
        </div>
        <span class="output-priority-cta">去输出 →</span>
      </RouterLink>

      <div class="section-head rx-head">
        <h2>今日处方</h2>
        <span>按优先级排序 · 可逐项完成</span>
      </div>
      <div class="rx-grid">
        <article
          v-for="(item, index) in recommendations"
          :key="item.kicker"
          v-reveal="{ delay: Math.min(index, 3) * 45 }"
          class="rx-card panel"
          :class="item.tone"
        >
          <span class="rx-kicker">{{ item.kicker }}</span>
          <h3>{{ item.title }}</h3>
          <p>{{ item.reason }}</p>
          <RouterLink class="btn btn-ghost rx-cta" :to="item.to">{{ item.cta }} →</RouterLink>
        </article>
      </div>

      <div class="mastery-grid">
        <article
          v-for="(card, index) in masteryCards"
          :key="card.label"
          v-reveal="{ delay: Math.min(index, 3) * 45 }"
          class="mastery-card panel"
          :class="card.tone"
        >
          <div class="mastery-head">
            <span>{{ card.label }}</span>
            <b>{{ card.value }}</b>
          </div>
          <div class="mastery-track"><span :style="{ width: card.value }" /></div>
          <p class="mastery-detail">{{ card.detail }}</p>
          <p class="mastery-hint">{{ card.hint }}</p>
        </article>
      </div>

      <div v-reveal="{ delay: 60 }" class="panel dual-track">
        <div class="section-head">
          <h2>完成 ≠ 掌握</h2>
          <span>把打卡和掌握分开看</span>
        </div>
        <div class="track-columns">
          <div class="track">
            <span class="track-label">完成层</span>
            <p><b>{{ summary?.streak ?? 0 }}</b> 天连续 · 今日 <b>{{ doneToday }}/{{ goalToday }}</b> 张</p>
            <p class="muted">只能说明你来过、做过，不能证明你会了。</p>
            <div class="goal-track"><span :style="{ width: goalRate + '%' }" /></div>
          </div>
          <div class="track strong">
            <span class="track-label">掌握层</span>
            <p><b>{{ cardsMature }}</b> 张稳定卡 · <b>{{ mistakeMastered }}</b> 道错题真正掌握</p>
            <p class="muted">要求延迟、无提示、换场景后仍能做到。</p>
            <p class="track-note">建议每周五做一次无提示复测，而不是只看完成率。</p>
          </div>
        </div>
      </div>

      <div v-reveal="{ delay: 90 }" class="panel weak-panel">
        <div class="section-head">
          <h2>薄弱点 Top 3</h2>
          <span>按累计答错次数排序 · <RouterLink class="text-link" to="/radar">遗忘预警 →</RouterLink></span>
        </div>
        <div v-if="weakPoints.length" class="weak-list">
          <article v-for="(point, index) in weakPoints" :key="point.key" class="weak-item">
            <span class="weak-rank">{{ index + 1 }}</span>
            <div class="weak-main">
              <div class="weak-title">
                <b>{{ point.label }}</b>
                <LangBadge :lang="point.lang" />
                <span class="type-chip">{{ typeLabels[point.type] }}</span>
              </div>
              <p class="muted">
                累计答错 {{ point.wrong }} 次 · 涉及 {{ point.count }} 道题
                <span v-if="point.lastAt"> · 最近 {{ formatDate(point.lastAt) }}</span>
              </p>
            </div>
            <RouterLink class="btn btn-ghost small" :to="weakLink(point)">针对练习</RouterLink>
          </article>
        </div>
        <div v-else class="weak-empty">
          <p>没有未掌握的错题。去练习新题，或做一次 AI 口语复述。</p>
          <div class="weak-empty-actions">
            <RouterLink class="btn btn-primary" to="/practice">去练习</RouterLink>
            <RouterLink class="btn btn-ghost" to="/ai">去 AI 口语</RouterLink>
          </div>
        </div>
      </div>

      <div v-reveal="{ delay: 120 }" class="panel week-panel">
        <div class="section-head">
          <h2>近 7 天复习节奏</h2>
          <RouterLink class="text-link" to="/stats">完整统计 →</RouterLink>
        </div>
        <div class="week-bars">
          <div v-for="point in daily" :key="point.date" class="week-col">
            <span class="week-count">{{ point.reviews }}</span>
            <div class="week-track"><div class="week-bar" :style="{ height: barHeight(point.reviews) }" /></div>
            <span class="week-label">{{ point.date.slice(5) }}</span>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.insights-page {
  max-width: 1060px;
  margin: 0 auto;
}

.retry {
  margin-top: 12px;
  padding: 6px 14px;
  font-size: 13px;
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.section-head h2 {
  font-size: 15px;
  font-weight: 600;
}

.section-head span {
  font-size: 12px;
  color: var(--ink-faint);
}

.output-priority {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 14px;
  padding: 15px 18px;
  text-decoration: none;
  color: var(--ink);
  border-left: 3px solid var(--blue);
  background: var(--blue-soft);
}

.output-priority > div {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.output-priority strong {
  font-family: var(--serif);
  font-size: 19px;
}

.output-priority-sub {
  font-size: 11.5px;
  color: var(--ink-soft);
}

.output-priority-cta {
  color: var(--blue);
  font-size: 12px;
  white-space: nowrap;
}

.rx-head {
  margin-bottom: 12px;
}

.rx-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
}

.rx-card {
  padding: 20px 20px 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-top: 3px solid var(--jade);
}

.rx-card.amber {
  border-top-color: var(--amber);
}

.rx-card.blue {
  border-top-color: var(--blue);
}

.rx-kicker {
  font-size: 11px;
  letter-spacing: 0.12em;
  color: var(--ink-faint);
  font-weight: 600;
}

.rx-card h3 {
  font-family: var(--serif);
  font-size: 21px;
  line-height: 1.35;
}

.rx-card p {
  font-size: 13px;
  line-height: 1.65;
  color: var(--ink-soft);
  flex: 1;
}

.rx-cta {
  align-self: flex-start;
  padding: 6px 12px;
  font-size: 12.5px;
}

.mastery-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
  margin-top: 16px;
}

.mastery-card {
  padding: 18px 20px;
}

.mastery-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  font-size: 12.5px;
  color: var(--ink-soft);
}

.mastery-head b {
  font-family: var(--serif);
  font-size: 28px;
  color: var(--jade-deep);
  font-variant-numeric: tabular-nums;
}

.mastery-card.amber .mastery-head b {
  color: var(--amber-ink);
}

.mastery-card.blue .mastery-head b {
  color: var(--blue);
}

.mastery-track {
  height: 7px;
  border-radius: 999px;
  background: var(--surface-2);
  overflow: hidden;
  margin: 10px 0 9px;
}

.mastery-track span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--jade);
}

.mastery-card.amber .mastery-track span {
  background: var(--amber);
}

.mastery-card.blue .mastery-track span {
  background: var(--blue);
}

.mastery-detail {
  font-size: 12px;
  color: var(--ink-soft);
  line-height: 1.55;
}

.mastery-hint {
  margin-top: 5px;
  font-size: 11.5px;
  color: var(--ink-faint);
  line-height: 1.55;
}

.dual-track {
  margin-top: 16px;
  padding: 20px 22px;
}

.track-columns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 22px;
  margin-top: 14px;
}

.track {
  padding: 14px 16px;
  border-radius: 12px;
  background: var(--surface-2);
}

.track.strong {
  background: var(--jade-soft);
}

.track-label {
  font-size: 11px;
  letter-spacing: 0.12em;
  color: var(--ink-faint);
  font-weight: 600;
}

.track p {
  margin-top: 7px;
  font-size: 13px;
  line-height: 1.65;
  color: var(--ink-soft);
}

.track p b {
  font-family: var(--serif);
  font-size: 19px;
  color: var(--jade-deep);
}

.track .muted {
  font-size: 12px;
}

.track-note {
  font-size: 12px !important;
  color: var(--amber-ink) !important;
}

.goal-track {
  height: 6px;
  border-radius: 999px;
  background: var(--surface);
  overflow: hidden;
  margin-top: 12px;
}

.goal-track span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--jade);
}

.weak-panel {
  margin-top: 16px;
  padding: 20px 22px;
}

.weak-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
}

.weak-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--paper);
}

.weak-rank {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--amber-soft);
  color: var(--amber-ink);
  font-family: var(--serif);
  font-size: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.weak-main {
  flex: 1;
  min-width: 0;
}

.weak-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.weak-title b {
  font-size: 14.5px;
}

.type-chip {
  font-size: 11px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 1px 7px;
}

.weak-main p {
  margin-top: 4px;
  font-size: 12px;
}

.weak-empty {
  padding: 18px 0 6px;
  font-size: 13px;
  color: var(--ink-soft);
}

.weak-empty-actions {
  display: flex;
  gap: 10px;
  margin-top: 12px;
}

.week-panel {
  margin-top: 16px;
  padding: 20px 22px;
}

.text-link {
  font-size: 12px;
  color: var(--jade);
  text-decoration: none;
}

.week-bars {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  margin-top: 16px;
}

.week-col {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}

.week-count {
  font-size: 11px;
  color: var(--ink-faint);
  font-variant-numeric: tabular-nums;
}

.week-track {
  height: 96px;
  width: 100%;
  display: flex;
  align-items: flex-end;
}

.week-bar {
  width: 100%;
  border-radius: 6px 6px 2px 2px;
  background: linear-gradient(180deg, var(--jade-mid), var(--jade-deep));
}

.week-label {
  font-size: 10.5px;
  color: var(--ink-faint);
  white-space: nowrap;
}

.btn.small {
  padding: 6px 12px;
  font-size: 12px;
}

@media (max-width: 900px) {
  .rx-grid,
  .mastery-grid {
    grid-template-columns: 1fr;
  }

  .track-columns {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 680px) {
  .weak-item {
    align-items: flex-start;
    flex-wrap: wrap;
  }

  .weak-item .btn {
    margin-left: 38px;
  }
}
</style>