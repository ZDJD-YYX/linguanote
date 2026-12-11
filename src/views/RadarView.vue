<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { api, ApiError } from '@/api'
import { toast } from '@/composables/useFeedback'
import type { RadarCard, RadarResponse } from '@shared/types'
import LangBadge from '@/components/LangBadge.vue'
import BaseIcon from '@/components/BaseIcon.vue'
import { readCache, writeCache } from '@/utils/cache'
import { speak } from '@/utils/speech'
import { toHtmlLang } from '@/utils/lang'

const cards = ref<RadarCard[]>([])
const total = ref(0)
const loading = ref(true)
const error = ref('')

const sessionActive = ref(false)
const sessionDone = ref(false)
const sessionCards = ref<RadarCard[]>([])
const sessionIndex = ref(0)
const sessionReviewed = ref(0)
const sessionForgot = ref(0)
const secondsLeft = ref(180)
const flipped = ref(false)
const busy = ref(false)
const ratingEl = ref<HTMLElement | null>(null)
let timerId: ReturnType<typeof setInterval> | null = null

const current = computed(() => sessionCards.value[sessionIndex.value] ?? null)
const sessionProgress = computed(() =>
  sessionCards.value.length ? Math.round((sessionIndex.value / sessionCards.value.length) * 100) : 0
)
const timerText = computed(() => {
  const minutes = Math.floor(secondsLeft.value / 60)
  const seconds = secondsLeft.value % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
})

const RATING_LABELS: Record<number, string> = { 1: '忘记', 2: '困难', 3: '一般', 4: '容易' }

function riskTone(score: number): string {
  if (score >= 70) return 'high'
  if (score >= 50) return 'mid'
  return 'low'
}

function riskLabel(score: number): string {
  if (score >= 70) return '高危'
  if (score >= 50) return '较高'
  return '留意'
}

function extraReasons(card: RadarCard): string[] {
  return card.reasons.filter(
    (reason) =>
      !reason.startsWith('已逾期') &&
      !reason.startsWith('将在') &&
      !reason.startsWith('预测可回忆') &&
      !reason.startsWith('记忆稳定度')
  )
}

function dueLabel(card: RadarCard): string {
  if (card.days_until_due < 0) return `已逾期 ${Math.ceil(Math.abs(card.days_until_due))} 天`
  if (card.days_until_due < 1) return '今天到期'
  return `${Math.ceil(card.days_until_due)} 天后到期`
}

function apply(data: RadarResponse) {
  cards.value = data.cards
  total.value = data.total
}

async function load(silent = false) {
  if (!silent) loading.value = true
  error.value = ''
  const cached = readCache<RadarResponse>('radar.v1', 30 * 60 * 1000)
  if (cached && !cards.value.length) apply(cached)
  try {
    const data = await api.reviewRadar(10)
    apply(data)
    writeCache('radar.v1', data)
  } catch (err) {
    if (!cached && !cards.value.length) error.value = err instanceof ApiError ? err.message : '遗忘预警加载失败'
  } finally {
    loading.value = false
  }
}

function stopTimer() {
  if (timerId) {
    clearInterval(timerId)
    timerId = null
  }
}

function finishSession() {
  if (!sessionActive.value) return
  stopTimer()
  sessionActive.value = false
  sessionDone.value = true
  flipped.value = false
  void load(true)
}

function startSession() {
  if (!cards.value.length) return
  sessionCards.value = cards.value.slice(0, 10)
  sessionIndex.value = 0
  sessionReviewed.value = 0
  sessionForgot.value = 0
  secondsLeft.value = 180
  flipped.value = false
  sessionDone.value = false
  sessionActive.value = true
  stopTimer()
  void nextTick(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
  timerId = setInterval(() => {
    secondsLeft.value -= 1
    if (secondsLeft.value <= 0) {
      secondsLeft.value = 0
      toast.info('3 分钟到，本轮评分已保存')
      finishSession()
    }
  }, 1000)
}

async function revealAnswer() {
  flipped.value = true
  await nextTick()
  ratingEl.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

async function rate(rating: number) {
  if (!current.value || !flipped.value || busy.value) return
  busy.value = true
  try {
    await api.answerReview(current.value.card_id, rating)
    sessionReviewed.value += 1
    if (rating === 1) sessionForgot.value += 1
    toast.success(`已记录「${RATING_LABELS[rating]}」`)
    if (sessionIndex.value + 1 >= sessionCards.value.length) {
      finishSession()
    } else {
      sessionIndex.value += 1
      flipped.value = false
      void nextTick(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
    }
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '评分失败')
  } finally {
    busy.value = false
  }
}

onMounted(() => load())
onBeforeUnmount(stopTimer)
</script>

<template>
  <section class="radar-page">
    <div class="page-head radar-head">
      <div>
        <p class="eyebrow">遗忘预警雷达</p>
        <h1 class="serif">先救快要忘的，再学新的。</h1>
        <p class="sub">
          根据 FSRS 稳定度、到期时间、历史遗忘和练习错题估算风险；这是提醒，不是精确的遗忘测量。
        </p>
      </div>
      <div v-if="!loading && total" class="head-stat">
        <b>{{ total }}</b>
        <span>个词需要提前看一眼</span>
      </div>
    </div>

    <div v-if="loading && !cards.length" class="panel state-panel" role="status">正在扫描你的记忆风险…</div>
    <div v-else-if="error" class="panel state-panel error">
      {{ error }}
      <button class="btn btn-ghost retry" @click="load()">重试</button>
    </div>

    <template v-else>
      <div v-if="sessionDone" class="panel session-done anim-rise">
        <span class="eyebrow">MICRO REVIEW</span>
        <h2 class="serif">本轮 3 分钟结束</h2>
        <p>
          复测 {{ sessionReviewed }} 张，其中 {{ sessionForgot }} 张标为“忘记”。风险列表已按最新评分刷新。
        </p>
        <div class="session-done-actions">
          <button class="btn btn-primary" @click="startSession">再来一轮</button>
          <RouterLink class="btn btn-ghost" to="/review">去完整复习</RouterLink>
          <button class="btn btn-ghost" @click="sessionDone = false">回到列表</button>
        </div>
      </div>

      <div v-if="sessionActive && current" class="panel micro-panel anim-rise">
        <div class="micro-head">
          <div>
            <span class="eyebrow">3 分钟微复习</span>
            <strong>{{ sessionIndex + 1 }} / {{ sessionCards.length }}</strong>
          </div>
          <div class="micro-timer" :class="{ urgent: secondsLeft <= 30 }" aria-live="polite">
            <BaseIcon name="clock" :size="16" />
            {{ timerText }}
          </div>
        </div>
        <div class="micro-track"><span :style="{ width: sessionProgress + '%' }" /></div>

        <div class="micro-card" :class="{ flipped }">
          <div class="micro-word-head">
            <LangBadge :lang="current.word.lang" />
            <span class="risk-pill" :class="riskTone(current.risk)">{{ riskLabel(current.risk) }} · {{ current.risk }}</span>
          </div>
          <h2 class="serif" :lang="toHtmlLang(current.word.lang)">{{ current.word.headword }}</h2>
          <p v-if="current.word.reading && current.word.reading !== current.word.headword" class="reading" :lang="toHtmlLang(current.word.lang)">
            {{ current.word.reading }}
          </p>
          <p class="pos-line">{{ current.word.pos_tags.join(' / ') }}</p>
          <button class="icon-btn speak-btn" aria-label="朗读词条" @click.stop="speak(current.word.headword, current.word.lang)">
            <BaseIcon name="speaker" :size="18" :stroke-width="1.8" />
          </button>

          <div v-if="!flipped" class="micro-reveal">
            <p>先在心里说出意思，再点开答案。</p>
            <button class="btn btn-primary" @click="revealAnswer">显示答案</button>
          </div>
          <div v-else class="micro-answer">
            <p class="answer-gloss" :lang="current.word.gloss_lang === 'en' ? 'en' : 'zh-CN'">
              {{ current.word.gloss || '暂无释义' }}
            </p>
            <div v-if="current.example" class="answer-example">
              <div :lang="toHtmlLang(current.word.lang)">{{ current.example.text }}</div>
              <div v-if="current.example.translation_zh" class="zh" lang="zh-CN">
                {{ current.example.translation_zh }}
              </div>
            </div>
            <div class="why-now">
              <span class="why-label">为什么现在提醒</span>
              <div class="why-chips">
                <span v-for="reason in current.reasons" :key="reason" class="why-chip">{{ reason }}</span>
              </div>
            </div>
            <div ref="ratingEl" class="micro-rating">
              <button class="rate r1" :disabled="busy" @click="rate(1)"><span>忘记</span><small>没想起来</small></button>
              <button class="rate r2" :disabled="busy" @click="rate(2)"><span>困难</span><small>想了很久</small></button>
              <button class="rate r3" :disabled="busy" @click="rate(3)"><span>一般</span><small>想起来了</small></button>
              <button class="rate r4" :disabled="busy" @click="rate(4)"><span>容易</span><small>很熟</small></button>
            </div>
          </div>
        </div>
        <button class="btn btn-ghost micro-quit" @click="finishSession">结束本轮</button>
      </div>

      <template v-else>
        <div v-reveal class="panel radar-note">
          <div class="note-main">
            <strong>风险分数怎么来的</strong>
            <p>
              逾期、稳定度低、近 7 天“忘记”、练习答错和历史遗忘都会加权。分数高只说明“现在值得看一眼”，不代表已经遗忘。
            </p>
          </div>
          <RouterLink class="text-link" to="/insights">查看学习诊断 →</RouterLink>
        </div>

        <div v-if="cards.length" v-reveal="{ delay: 60 }" class="radar-list">
          <div class="list-head">
            <h2>优先看这些词</h2>
            <span>按风险从高到低 · 预计 3 分钟最多 10 张</span>
          </div>
          <article v-for="(card, index) in cards" :key="card.card_id" class="radar-item panel">
            <span class="rank">{{ index + 1 }}</span>
            <div class="item-main">
              <div class="item-title">
                <b :lang="toHtmlLang(card.word.lang)">{{ card.word.headword }}</b>
                <span v-if="card.word.reading && card.word.reading !== card.word.headword" class="reading" :lang="toHtmlLang(card.word.lang)">
                  {{ card.word.reading }}
                </span>
                <LangBadge :lang="card.word.lang" />
                <span class="risk-pill" :class="riskTone(card.risk)">{{ riskLabel(card.risk) }} · {{ card.risk }}</span>
              </div>
              <p class="gloss" :lang="card.word.gloss_lang === 'en' ? 'en' : 'zh-CN'">{{ card.word.gloss }}</p>
              <div class="meta-line">
                <span>{{ dueLabel(card) }}</span>
                <span>预测可回忆 {{ card.retrievability }}%</span>
                <span>稳定度 {{ card.stability.toFixed(1) }} 天</span>
              </div>
              <div v-if="extraReasons(card).length" class="reason-chips">
                <span v-for="reason in extraReasons(card)" :key="reason">{{ reason }}</span>
              </div>
            </div>
            <div class="item-actions">
              <button class="icon-btn" :aria-label="`朗读 ${card.word.headword}`" @click="speak(card.word.headword, card.word.lang)">
                <BaseIcon name="speaker" :size="18" :stroke-width="1.8" />
              </button>
            </div>
          </article>

          <div class="start-bar panel">
            <div>
              <strong>3 分钟微复习</strong>
              <p>只看最高危的词，立刻评分。到点自动结束，评分会回写 FSRS 排程。</p>
            </div>
            <button class="btn btn-primary" @click="startSession">开始微复习</button>
          </div>
        </div>

        <div v-else class="panel empty-panel anim-rise">
          <span class="empty-icon">◎</span>
          <h2 class="serif">雷达暂时安静</h2>
          <p>
            当前没有达到预警阈值的词。继续正常复习即可；学完新词、出现“忘记”评分后，这里会更敏感。
          </p>
          <div class="empty-actions">
            <RouterLink class="btn btn-primary" to="/review">去复习</RouterLink>
            <RouterLink class="btn btn-ghost" to="/practice">去做练习</RouterLink>
          </div>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.radar-page {
  max-width: 1000px;
  margin: 0 auto;
}

.radar-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
}

.head-stat {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  padding-bottom: 6px;
}

.head-stat b {
  font-family: var(--serif);
  font-size: 44px;
  line-height: 1;
  color: var(--amber-ink);
  font-variant-numeric: tabular-nums;
}

.head-stat span {
  font-size: 12px;
  color: var(--ink-faint);
}

.retry {
  margin-top: 12px;
  padding: 6px 14px;
  font-size: 13px;
}

.radar-note {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 17px 20px;
  margin-bottom: 16px;
  border-left: 3px solid var(--amber);
  background: var(--amber-soft);
}

.note-main strong {
  font-size: 13.5px;
}

.note-main p {
  margin-top: 4px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--ink-soft);
}

.text-link {
  color: var(--jade);
  font-size: 12px;
  text-decoration: none;
  white-space: nowrap;
}

.list-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.list-head h2 {
  font-size: 15px;
  font-weight: 600;
}

.list-head span {
  font-size: 12px;
  color: var(--ink-faint);
}

.radar-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.radar-item {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 16px 18px;
}

.rank {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--surface-2);
  color: var(--ink-soft);
  font-family: var(--serif);
  font-size: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.item-main {
  flex: 1;
  min-width: 0;
}

.item-title {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
}

.item-title b {
  font-family: var(--serif);
  font-size: 22px;
  font-weight: 600;
}

.reading {
  font-size: 13px;
  color: var(--ink-faint);
}

.risk-pill {
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.risk-pill.high {
  color: #9c3d22;
  background: #fbe4da;
}

.risk-pill.mid {
  color: var(--amber-ink);
  background: var(--amber-soft);
}

.risk-pill.low {
  color: var(--blue);
  background: var(--blue-soft);
}

.gloss {
  margin-top: 3px;
  font-size: 14px;
  color: var(--ink-soft);
}

.meta-line {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  margin-top: 6px;
  font-size: 11.5px;
  color: var(--ink-faint);
  font-variant-numeric: tabular-nums;
}

.reason-chips {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 8px;
}

.reason-chips span {
  font-size: 11px;
  color: var(--ink-soft);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 2px 8px;
  background: var(--paper);
}

.item-actions {
  display: flex;
  gap: 6px;
}

.icon-btn {
  width: 34px;
  height: 34px;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: var(--paper);
  color: var(--ink-soft);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.icon-btn:hover {
  color: var(--jade-deep);
  border-color: var(--jade-mid);
}

.start-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  margin-top: 4px;
  padding: 18px 20px;
  border: 1px solid var(--jade-mid);
  background: var(--jade-soft);
}

.start-bar strong {
  font-family: var(--serif);
  font-size: 18px;
}

.start-bar p {
  margin-top: 4px;
  font-size: 12px;
  color: var(--ink-soft);
  line-height: 1.6;
}

.empty-panel {
  padding: 44px 24px;
  text-align: center;
}

.empty-icon {
  font-size: 34px;
  color: var(--jade);
}

.empty-panel h2 {
  margin-top: 10px;
  font-size: 24px;
}

.empty-panel p {
  max-width: 480px;
  margin: 10px auto 0;
  font-size: 13px;
  color: var(--ink-soft);
  line-height: 1.7;
}

.empty-actions {
  display: flex;
  justify-content: center;
  gap: 10px;
  margin-top: 18px;
}

.micro-panel {
  padding: 20px 22px;
}

.micro-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.micro-head strong {
  margin-left: 8px;
  font-size: 13px;
  color: var(--ink-soft);
}

.micro-timer {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--serif);
  font-size: 20px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.micro-timer.urgent {
  color: #a73a1c;
}

.micro-track {
  height: 5px;
  border-radius: 999px;
  background: var(--surface-2);
  overflow: hidden;
  margin: 12px 0 18px;
}

.micro-track span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--jade);
  transition: width 0.25s ease;
}

.micro-card {
  position: relative;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--surface);
  padding: 30px 32px;
  min-height: 300px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.micro-word-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.micro-card h2 {
  margin-top: 14px;
  font-size: 46px;
  line-height: 1.15;
  font-weight: 600;
}

.pos-line {
  margin-top: 4px;
  font-size: 12px;
  color: var(--ink-faint);
}

.speak-btn {
  margin-top: 10px;
}

.micro-reveal {
  margin-top: 26px;
}

.micro-reveal p {
  font-size: 12.5px;
  color: var(--ink-faint);
  margin-bottom: 10px;
}

.micro-answer {
  width: 100%;
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px solid var(--line);
}

.answer-gloss {
  font-size: 21px;
  font-family: var(--serif);
}

.answer-example {
  margin-top: 12px;
  font-size: 13.5px;
  line-height: 1.7;
}

.answer-example .zh {
  margin-top: 3px;
  color: var(--ink-soft);
  font-size: 12.5px;
}

.why-now {
  margin-top: 18px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--amber-soft);
  text-align: left;
}

.why-label {
  font-size: 11px;
  letter-spacing: 0.08em;
  color: var(--amber-ink);
  font-weight: 600;
}

.why-chips {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 7px;
}

.why-chip {
  font-size: 11px;
  color: var(--ink-soft);
  background: var(--paper);
  border-radius: 999px;
  padding: 2px 8px;
}

.micro-rating {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 9px;
  margin-top: 18px;
}

.rate {
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 6px;
  background: var(--paper);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-family: inherit;
}

.rate span {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
}

.rate small {
  font-size: 10.5px;
  color: var(--ink-faint);
}

.rate:hover:not(:disabled) {
  border-color: var(--jade-mid);
  background: var(--jade-soft);
}

.rate:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.rate.r1:hover:not(:disabled) {
  border-color: #d59a86;
  background: #fbe4da;
}

.micro-quit {
  margin-top: 12px;
  font-size: 12px;
  padding: 6px 12px;
}

.session-done {
  padding: 24px 26px;
  margin-bottom: 16px;
  border-left: 3px solid var(--jade);
}

.session-done h2 {
  margin-top: 5px;
  font-size: 26px;
}

.session-done p {
  margin-top: 8px;
  font-size: 13px;
  color: var(--ink-soft);
}

.session-done-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 16px;
}

@media (max-width: 760px) {
  .radar-head {
    align-items: flex-start;
  }

  .head-stat {
    align-items: flex-start;
  }

  .head-stat b {
    font-size: 32px;
  }

  .radar-note,
  .start-bar {
    align-items: flex-start;
    flex-direction: column;
  }

  .item-title b {
    font-size: 20px;
  }

  .micro-card {
    padding: 24px 18px;
  }

  .micro-card h2 {
    font-size: 36px;
  }

  .micro-rating {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>