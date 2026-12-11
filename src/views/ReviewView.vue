<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api, ApiError } from '@/api'
import { toast } from '@/composables/useFeedback'
import type { ReviewQueueItem, ReviewSummary } from '@shared/types'
import LangBadge from '@/components/LangBadge.vue'
import BaseIcon from '@/components/BaseIcon.vue'
import IpaText from '@/components/IpaText.vue'
import { speak } from '@/utils/speech'
import { toHtmlLang } from '@/utils/lang'
import { lookupIpa, type IpaEntry } from '@/utils/ipa'

const queue = ref<ReviewQueueItem[]>([])
const summary = ref<ReviewSummary | null>(null)
const loading = ref(true)
const error = ref('')
const flipped = ref(false)
const busy = ref(false)
const finished = ref(false)
const answered = ref(0)
const good = ref(0)
const ipaEntry = ref<IpaEntry | null>(null)
const route = useRoute()
const routeLang = route.query.lang
const selectedLang = ref<'all' | 'en' | 'ja' | 'ko'>(
  routeLang === 'en' || routeLang === 'ja' || routeLang === 'ko' ? routeLang : 'all'
)
const langQueues = [
  { key: 'en' as const, name: '英语' },
  { key: 'ja' as const, name: '日语' },
  { key: 'ko' as const, name: '韩语' }
]

const current = computed(() => queue.value[0] ?? null)

watch(
  () => current.value?.card_id,
  (id) => {
    ipaEntry.value = null
    const word = current.value?.word
    if (!id || !word || word.lang !== 'en') return
    void lookupIpa(word.headword).then((entry) => {
      if (current.value?.card_id === id) ipaEntry.value = entry
    })
  },
  { immediate: true }
)
const goalProgress = computed(() => {
  if (!summary.value || !summary.value.goal) return 0
  return Math.min(100, Math.round((summary.value.done_today / summary.value.goal) * 100))
})
const sessionRatio = computed(() => (answered.value ? Math.round((good.value / answered.value) * 100) : 0))
const scopeDue = computed(() =>
  selectedLang.value === 'all'
    ? summary.value?.total_due ?? 0
    : summary.value?.due_by_lang[selectedLang.value] ?? 0
)
const limitReached = computed(() => finished.value && scopeDue.value > 0)

const RATING_LABELS: Record<number, string> = {
  1: '忘记',
  2: '困难',
  3: '一般',
  4: '容易'
}

async function refreshSummary() {
  summary.value = await api.reviewSummary().catch(() => summary.value)
}

async function load() {
  loading.value = true
  error.value = ''
  finished.value = false
  flipped.value = false
  answered.value = 0
  good.value = 0
  try {
    const [queueData, summaryData] = await Promise.all([
      api.reviewQueue(30, selectedLang.value),
      api.reviewSummary()
    ])
    queue.value = queueData.items
    summary.value = summaryData
    finished.value = queueData.items.length === 0
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : '复习队列加载失败'
  } finally {
    loading.value = false
  }
}

function selectLang(lang: 'all' | 'en' | 'ja' | 'ko') {
  if (busy.value || loading.value || selectedLang.value === lang) return
  selectedLang.value = lang
  load()
}

function toggleFlip() {
  if (!current.value) return
  flipped.value = !flipped.value
}

async function rate(rating: number) {
  if (!current.value || !flipped.value || busy.value) return
  busy.value = true
  try {
    const result = await api.answerReview(current.value.card_id, rating)
    answered.value += 1
    if (rating >= 3) good.value += 1
    if (summary.value) {
      summary.value.done_today = result.done_today
      summary.value.total_due = result.remaining
    }
    queue.value.shift()
    flipped.value = false
    toast.success(`已记录「${RATING_LABELS[rating]}」`)
    if (!queue.value.length) {
      try {
        const next = await api.reviewQueue(30, selectedLang.value)
        if (next.items.length) {
          queue.value = next.items
          finished.value = false
          await refreshSummary()
        } else {
          finished.value = true
          await refreshSummary()
        }
      } catch {
        finished.value = true
        await refreshSummary()
      }
    }
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '评分失败')
  } finally {
    busy.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.target instanceof HTMLElement && event.target.closest('input, textarea, button, a')) return
  if (event.code === 'Space') {
    event.preventDefault()
    toggleFlip()
    return
  }
  if (flipped.value && ['1', '2', '3', '4'].includes(event.key)) {
    event.preventDefault()
    rate(Number(event.key))
  }
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  load()
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <section class="review-page">
    <div class="page-head">
      <p class="eyebrow">复习</p>
      <h1 class="serif">今天该复习的，只有这些。</h1>
      <p class="sub">
        按 FSRS 排程，三语独立队列。翻转卡片，诚实评分。
        <template v-if="summary"> 连续 {{ summary.streak }} 天 · 今日目标 {{ summary.goal }} 张。</template>
      </p>
    </div>

    <div v-if="loading" class="review-skeleton" role="status" aria-busy="true">
      <span class="sr-only">正在加载复习队列</span>
      <div v-reveal class="progress-card panel">
        <span class="skeleton" style="width: 46%; height: 14px" />
        <span class="skeleton" style="width: 100%; height: 8px; margin-top: 12px" />
      </div>
      <div class="review-layout">
        <div class="skeleton-card panel">
          <span class="skeleton" style="width: 64px; height: 22px; border-radius: 999px" />
          <span class="skeleton" style="width: 55%; height: 54px; margin-top: 30px" />
          <span class="skeleton" style="width: 160px; height: 16px; margin-top: 18px" />
          <span class="skeleton" style="width: 120px; height: 12px; margin-top: 12px" />
        </div>
        <div class="panel skeleton-side">
          <span class="skeleton" style="width: 90px; height: 15px" />
          <span v-for="line in 3" :key="line" class="skeleton" style="width: 100%; height: 36px; margin-top: 14px" />
        </div>
      </div>
    </div>
    <div v-else-if="error" class="panel state-panel error">
      {{ error }}
      <button class="btn btn-ghost retry" @click="load">重试</button>
    </div>

    <template v-else>
      <div v-if="finished" class="done-panel panel anim-rise">
        <span class="eyebrow">{{ answered > 0 ? 'SESSION COMPLETE' : limitReached ? 'DAILY LIMIT' : 'ALL CLEAR' }}</span>
        <h2 class="serif">
          {{ answered > 0 ? (limitReached ? '本轮完成，当前语种新卡已达上限' : '本轮复习完成') : limitReached ? '当前语种新卡已达上限' : selectedLang === 'all' ? '今天没有到期的卡片' : '当前语种没有到期的卡片' }}
        </h2>
        <p v-if="limitReached">
          还有 {{ scopeDue }} 张卡片待复习，受每日新卡上限限制，明天继续。
          可在设置中调整每日新卡上限。
        </p>
        <p v-else-if="summary && summary.goal > 0">
          今日已复习 {{ summary.done_today }} / {{ summary.goal }} 张
          <template v-if="answered"> · 本轮正确率 {{ sessionRatio }}%</template>
          · 连续 {{ summary.streak }} 天
        </p>
        <p v-else>可以先去生词本添加新词，卡片会自动进入复习队列。</p>
        <div class="done-actions">
          <RouterLink class="btn btn-primary" to="/wordbook">去生词本</RouterLink>
          <RouterLink class="btn btn-ghost" to="/memorize">背新词</RouterLink>
          <RouterLink class="btn btn-ghost" to="/stats">查看统计</RouterLink>
        </div>
      </div>

      <div v-else class="review-layout">
        <div class="review-main">
          <div v-reveal class="progress-card panel">
            <div class="progress-text">
              今日进度 <b>{{ summary?.done_today ?? 0 }}</b> / {{ summary?.goal ?? 30 }} 张
              <span class="muted"> · 剩余到期 {{ summary?.total_due ?? 0 }}</span>
            </div>
            <div class="progress-bar"><span :style="{ width: goalProgress + '%' }" /></div>
          </div>

          <div v-if="current" class="deck">
            <div class="review-card" :class="{ flipped }" tabindex="0" role="button" aria-label="翻转复习卡片" @click="toggleFlip">
              <div class="review-inner">
                <div class="review-face front">
                  <LangBadge :lang="current.word.lang" />
                  <h2 class="serif" :lang="toHtmlLang(current.word.lang)">{{ current.word.headword }}</h2>
                  <p v-if="current.word.reading" class="reading" :lang="toHtmlLang(current.word.lang)">{{ current.word.reading }}</p>
                  <IpaText v-if="ipaEntry" class="review-ipa" :entry="ipaEntry" :word="current.word.headword" show-speakers />
                  <p class="pos-line">{{ current.word.pos_tags.join(' / ') }}</p>
                  <span class="flip-hint-inner">点击翻转</span>
                </div>
                <div class="review-face back">
                  <div class="back-head">
                    <LangBadge :lang="current.word.lang" />
                    <span class="muted">{{ current.word.pos_tags.join(' / ') }}</span>
                    <button class="icon-btn" aria-label="朗读词条" @click.stop="speak(current.word.headword, current.word.lang)">
                      <BaseIcon name="speaker" :size="18" :stroke-width="1.8" />
                    </button>
                  </div>
                  <ul class="back-glosses">
                    <li v-for="(sense, index) in current.senses" :key="index" :lang="sense.gloss_lang === 'en' ? 'en' : 'zh-CN'">
                      <span v-if="sense.gloss_lang === 'en'" class="gloss-lang">英文释义</span>
                      {{ sense.gloss }}
                    </li>
                  </ul>
                  <div v-if="current.example" class="back-example">
                    <div class="orig" :lang="toHtmlLang(current.word.lang)">{{ current.example.text }}</div>
                    <div v-if="current.example.translation_zh" class="zh" lang="zh-CN">{{ current.example.translation_zh }}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div v-if="flipped" class="rating-bar anim-rise">
            <button class="rate r1" :disabled="busy" @click="rate(1)"><span>忘记</span><small>重来</small></button>
            <button class="rate r2" :disabled="busy" @click="rate(2)"><span>困难</span><small>有点模糊</small></button>
            <button class="rate r3" :disabled="busy" @click="rate(3)"><span>一般</span><small>记得</small></button>
            <button class="rate r4" :disabled="busy" @click="rate(4)"><span>容易</span><small>很熟</small></button>
          </div>
          <p class="flip-hint">
            {{ flipped ? '评分后自动进入下一张 · 快捷键 1 / 2 / 3 / 4' : '点击卡片或按空格翻转' }}
          </p>
        </div>

        <aside v-reveal="{ delay: 80 }" class="review-side panel">
          <h3>各语种队列</h3>
          <button
            type="button"
            class="queue-row"
            :class="{ active: selectedLang === 'all' }"
            :disabled="busy || loading"
            @click="selectLang('all')"
          >
            <span class="lang-name">全部</span>
            <b>{{ summary?.total_due ?? 0 }}</b>
          </button>
          <button
            v-for="item in langQueues"
            :key="item.key"
            type="button"
            class="queue-row"
            :class="{ active: selectedLang === item.key }"
            :disabled="busy || loading"
            @click="selectLang(item.key)"
          >
            <span class="lang-name"><i :class="['dot', `dot-${item.key}`]" />{{ item.name }}</span>
            <b>{{ summary?.due_by_lang[item.key] ?? 0 }}</b>
          </button>
          <div class="side-meta">
            <div><span class="muted">连续学习</span><b>{{ summary?.streak ?? 0 }} 天</b></div>
            <div><span class="muted">今日目标</span><b>{{ summary?.goal ?? 30 }} 张</b></div>
          </div>
          <RouterLink class="side-radar" to="/radar">遗忘预警 · 3 分钟微复习 →</RouterLink>
        </aside>
      </div>
    </template>
  </section>
</template>

<style scoped>
.review-page {
  max-width: 1000px;
  margin: 0 auto;
}

.retry {
  margin-top: 12px;
  padding: 6px 14px;
  font-size: 13px;
}

.review-layout {
  display: grid;
  grid-template-columns: 1fr 280px;
  gap: 20px;
  align-items: start;
}

.progress-card {
  padding: 17px 22px;
  margin-bottom: 16px;
}

.progress-text {
  font-size: 13.5px;
  color: var(--ink-soft);
}

.progress-text b {
  font-family: var(--serif);
  font-size: 20px;
  color: var(--jade-deep);
  margin: 0 2px;
  font-variant-numeric: tabular-nums;
}

.progress-bar {
  height: 8px;
  background: var(--surface-2);
  border-radius: 999px;
  overflow: hidden;
  margin-top: 10px;
}

.progress-bar span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--jade), var(--jade-mid));
  border-radius: 999px;
  transition: width 0.35s ease;
}

.deck {
  min-height: 352px;
}

.review-card {
  height: 352px;
  perspective: 1300px;
  cursor: pointer;
  user-select: none;
}

.review-inner {
  position: relative;
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
  transition: transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.review-card.flipped .review-inner {
  transform: rotateY(180deg);
}

.review-face {
  position: absolute;
  inset: 0;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 32px;
  text-align: center;
}

.review-face h2 {
  font-size: 54px;
  line-height: 1.15;
  margin: 14px 0 4px;
  font-weight: 600;
}

.reading {
  font-size: 15px;
  color: var(--ink-faint);
}

.pos-line {
  font-size: 12.5px;
  color: var(--ink-faint);
  margin-top: 4px;
}

.flip-hint-inner {
  font-size: 12px;
  color: var(--ink-faint);
  border: 1px dashed var(--line);
  border-radius: 999px;
  padding: 5px 14px;
  margin-top: 30px;
}

.review-face.back {
  transform: rotateY(180deg);
  align-items: flex-start;
  justify-content: flex-start;
  text-align: left;
  gap: 14px;
  overflow-y: auto;
}

.back-head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.back-head .icon-btn {
  margin-left: auto;
  width: 34px;
  height: 34px;
}

.back-glosses {
  list-style: none;
  font-size: 17px;
}

.back-glosses li {
  margin: 4px 0;
}

.gloss-lang {
  font-size: 11.5px;
  color: var(--amber-ink);
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 0 4px;
  margin-right: 4px;
}

.back-example {
  background: var(--paper);
  border-radius: 12px;
  padding: 13px 16px;
  width: 100%;
}

.back-example .orig {
  font-size: 15px;
}

.back-example .zh {
  font-size: 12.5px;
  color: var(--ink-faint);
  margin-top: 3px;
}

.rating-bar {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  margin-top: 16px;
}

.rate {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 11px 8px;
  border-radius: 12px;
  border: 1px solid var(--line);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: transform 0.16s ease, box-shadow 0.16s ease;
}

.rate:hover {
  transform: translateY(-1px);
  box-shadow: var(--shadow-soft);
}

.rate:active:not(:disabled) {
  transform: translateY(0) scale(0.97);
}

.rate small {
  font-size: 11px;
  font-weight: 400;
  opacity: 0.72;
}

.r1 {
  background: var(--danger-soft);
  border-color: var(--danger-line);
  color: var(--danger-ink);
}

.r2 {
  background: var(--warning-soft);
  border-color: var(--warning-line);
  color: var(--amber-ink);
}

.r3 {
  background: var(--success-soft);
  border-color: var(--success-line);
  color: var(--jade);
}

.r4 {
  background: var(--success-strong);
  border-color: var(--success-strong-line);
  color: var(--jade-deep);
}

.flip-hint {
  text-align: center;
  font-size: 12px;
  color: var(--ink-faint);
  margin-top: 13px;
}

.review-side {
  padding: 20px 22px;
  position: sticky;
  top: 88px;
}

.review-side h3 {
  font-size: 11px;
  letter-spacing: 0.14em;
  color: var(--ink-faint);
  font-weight: 600;
  margin-bottom: 8px;
  text-transform: uppercase;
}

.queue-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  padding: 11px 8px;
  border: none;
  border-top: 1px dashed var(--line);
  background: none;
  color: var(--ink);
  font-size: 14px;
  text-align: left;
  cursor: pointer;
  border-radius: 0;
}

.queue-row.active {
  background: var(--surface-2);
  border-radius: 8px;
}

.queue-row:disabled {
  cursor: default;
  opacity: 0.72;
}

.queue-row:first-of-type {
  border-top: none;
}

.lang-name {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}

.dot-en {
  background: var(--blue);
}

.dot-ja {
  background: var(--amber);
}

.dot-ko {
  background: var(--jade);
}

.queue-row b {
  font-family: var(--serif);
  font-size: 17px;
  font-weight: 600;
}

.side-meta {
  margin-top: 12px;
  border-top: 1px dashed var(--line);
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
}

.side-meta div {
  display: flex;
  justify-content: space-between;
}

.side-meta b {
  font-weight: 600;
}

.side-radar {
  display: block;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
  font-size: 12px;
  line-height: 1.5;
  color: var(--jade);
  text-decoration: none;
}

.side-radar:hover {
  color: var(--jade-deep);
}

.done-panel {
  padding: 54px 32px;
  text-align: center;
}

.done-panel h2 {
  font-size: 28px;
  margin: 10px 0 8px;
}

.done-panel p {
  color: var(--ink-soft);
  font-size: 14px;
  margin-bottom: 20px;
}

.done-actions {
  display: flex;
  gap: 10px;
  justify-content: center;
}

@media (max-width: 980px) {
  .review-layout {
    grid-template-columns: 1fr;
  }

  .review-side {
    position: static;
  }
}

.review-skeleton {
  max-width: 1000px;
  margin: 0 auto;
}

.skeleton-card {
  height: 352px;
  padding: 44px 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.skeleton-side {
  padding: 20px;
  align-self: start;
}

.review-ipa {
  margin-top: 2px;
}

@media (max-width: 680px) {
  .review-face h2 {
    font-size: 42px;
  }

  .review-card {
    height: 330px;
  }

  .skeleton-card {
    height: 330px;
  }

  .rating-bar {
    gap: 7px;
  }

  .rate {
    padding: 10px 4px;
    font-size: 13px;
  }

  .done-actions {
    flex-direction: column;
  }
}
</style>
