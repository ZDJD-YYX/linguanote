<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api } from '@/api'
import { toast } from '@/composables/useFeedback'
import BaseIcon from '@/components/BaseIcon.vue'
import IpaText from '@/components/IpaText.vue'
import { readCache, writeCache } from '@/utils/cache'
import { lookupIpa, type IpaEntry } from '@/utils/ipa'
import { speak } from '@/utils/speech'
import {
  MEMORIZE_LEVELS,
  highlightWord,
  splitExample,
  type MemorizeLevel,
  type MemorizeWord
} from '@/utils/memorizeDeck'
import {
  DEFAULT_DAILY_GOAL,
  MAX_DAILY_GOAL,
  REQUEST_RETENTION,
  applyGrade,
  buildSession,
  canRequeue,
  clampRetention,
  ensureToday,
  formatDueText,
  loadMemorizeState,
  previewIntervals,
  saveMemorizeState,
  statusOf,
  summarizeMemorize,
  toggleFavorite as toggleFavoriteInState,
  type MemorizeGrade,
  type MemorizeSessionItem,
  type MemorizeStatus
} from '@/utils/memorize'

const STATUS_LABELS: Record<MemorizeStatus, string> = {
  new: '新词',
  learning: '学习中',
  review: '复习中',
  mastered: '熟练'
}

const SOURCE_LABELS: Record<MemorizeSessionItem['source'], string> = {
  due: '到期复习',
  relearn: '趁热回炉',
  new: '新词'
}

const STATUS_ROWS: { key: MemorizeStatus; label: string }[] = [
  { key: 'new', label: '新词' },
  { key: 'learning', label: '学习中' },
  { key: 'review', label: '复习中' },
  { key: 'mastered', label: '熟练' }
]

const memorized = ref(loadMemorizeState())
const retention = ref(REQUEST_RETENTION)
const nowTick = ref(new Date())
const session = ref<MemorizeSessionItem[]>([])
const answered = ref(0)
const goodCount = ref(0)
const requeued = ref(0)
const flipped = ref(false)
const busy = ref(false)
const done = ref(false)
const hints = ref(0)
const favoriteBusy = ref(false)
const liveMessage = ref('')
const ipaEntry = ref<IpaEntry | null>(null)
const ipaStatus = ref<'loading' | 'ready' | 'missing'>('loading')
const doneHeading = ref<HTMLElement | null>(null)
const wordIdCache = new Map<string, number | null>()
const syncedWordIds = new Set<number>()

let clock: number | undefined

const summary = computed(() => summarizeMemorize(memorized.value, nowTick.value))
const levelInfo = computed(
  () => MEMORIZE_LEVELS.find((item) => item.id === memorized.value.level) ?? MEMORIZE_LEVELS[0]
)
const current = computed(() => session.value[0] ?? null)
const currentWord = computed(() => current.value?.word ?? null)
const currentCard = computed(() => {
  const word = currentWord.value
  return word ? memorized.value.cards[word.key] : undefined
})
const currentStatus = computed<MemorizeStatus>(() => statusOf(currentCard.value))
const currentStatusLabel = computed(() => STATUS_LABELS[currentStatus.value])
const sourceLabel = computed(() => {
  const item = current.value
  if (!item) return ''
  if (item.word.level !== memorized.value.level) {
    return item.source === 'due' ? '跨级复习' : '跨级回炉'
  }
  return SOURCE_LABELS[item.source]
})
const favorite = computed(
  () => Boolean(currentWord.value) && memorized.value.favorites.includes(currentWord.value!.key)
)
const glossMode = computed(() => memorized.value.gloss_mode)

const dailyPercent = computed(() =>
  summary.value.daily_goal > 0
    ? Math.min(100, Math.round((summary.value.new_learned / summary.value.daily_goal) * 100))
    : 0
)
const roundTotal = computed(() => answered.value + session.value.length)
const roundPercent = computed(() =>
  roundTotal.value ? Math.round((answered.value / roundTotal.value) * 100) : 0
)
const goodRate = computed(() =>
  answered.value ? Math.round((goodCount.value / answered.value) * 100) : 0
)

const previews = computed(() =>
  currentWord.value
    ? previewIntervals(memorized.value, currentWord.value.key, nowTick.value, retention.value)
    : { again: '—', hard: '—', good: '—' }
)

const blank = computed(() =>
  currentWord.value ? splitExample(currentWord.value.example, currentWord.value.headword) : null
)
const blankMask = computed(() =>
  '·'.repeat(Math.min(12, Math.max(3, currentWord.value?.headword.length ?? 4)))
)
const blankWidth = computed(
  () => `${Math.min(12, Math.max(4, currentWord.value?.headword.length ?? 4))}ch`
)
const exampleParts = computed(() =>
  currentWord.value ? highlightWord(currentWord.value.example, currentWord.value.headword) : null
)

const hintItems = computed(() => {
  const word = currentWord.value
  if (!word) return []
  const items: { label: string; value: string }[] = []
  if (hints.value >= 1) {
    items.push({
      label: '首字母',
      value: `${word.headword.charAt(0).toUpperCase()} · ${word.headword.length} 个字母`
    })
  }
  if (hints.value >= 2) items.push({ label: '词根', value: word.hint })
  if (hints.value >= 3) items.push({ label: '释义', value: word.senses[0]?.zh ?? '' })
  return items
})

const statusRows = computed(() =>
  STATUS_ROWS.map((row) => ({ ...row, count: summary.value.counts[row.key] }))
)
const nextDueLabel = computed(() => {
  const iso = summary.value.next_due_at
  if (!iso) return ''
  return formatDueText(new Date(iso).getTime() - nowTick.value.getTime())
})
const cardMeta = computed(() =>
  currentCard.value ? `已见 ${currentCard.value.reps} 次` : ''
)

const newAvailable = computed(() =>
  Math.min(summary.value.goal_remaining, summary.value.level_remaining)
)
const canContinue = computed(
  () =>
    summary.value.due_now + summary.value.due_soon + newAvailable.value > 0
)
const showAddGoal = computed(
  () =>
    summary.value.goal_remaining === 0 &&
    summary.value.level_remaining > 0 &&
    memorized.value.daily_goal < MAX_DAILY_GOAL
)
const doneTitle = computed(() => {
  if (answered.value > 0) return '本轮完成，间隔已经排好'
  if (summary.value.due_now + summary.value.due_soon > 0) return '有卡片在等你继续'
  if (summary.value.level_remaining === 0) return '这一级已经学完'
  if (summary.value.goal_remaining === 0) return '今日新词已达标'
  return '可以开始新一轮'
})
const doneMessage = computed(() => {
  const s = summary.value
  if (answered.value > 0) {
    const parts = [`本轮作答 ${answered.value} 次`, `认识率 ${goodRate.value}%`]
    if (requeued.value) parts.push(`回炉 ${requeued.value} 次`)
    let tail = ''
    if (s.due_soon > 0) tail = `有 ${s.due_soon} 张卡片在 20 分钟内回炉。`
    else if (s.due_now > 0) tail = `还有 ${s.due_now} 张到期卡片。`
    else if (nextDueLabel.value) tail = `下一次复习在 ${nextDueLabel.value}。`
    return `${parts.join(' · ')}。${tail}`
  }
  if (s.level_remaining === 0) {
    return `这一级的 ${s.level_total} 个词都已进入复习节奏，可以切换等级或去 FSRS 队列复习。`
  }
  if (s.goal_remaining === 0) {
    return `今日 ${s.daily_goal} 个新词已完成，复习安排已写入本机。`
  }
  return '今天没有到期卡片，可以开始一组新词。'
})

function persist(): void {
  saveMemorizeState(memorized.value)
}

function startRound(): ReturnType<typeof buildSession> {
  memorized.value = ensureToday(memorized.value)
  const plan = buildSession(memorized.value, memorized.value.level, new Date())
  session.value = plan.items
  answered.value = 0
  goodCount.value = 0
  requeued.value = 0
  flipped.value = false
  hints.value = 0
  done.value = plan.items.length === 0
  nowTick.value = new Date()
  persist()
  return plan
}

function chooseLevel(level: MemorizeLevel): void {
  if (level === memorized.value.level || busy.value) return
  if (!done.value && answered.value > 0) {
    toast.warning('先完成或退出本轮，再切换等级')
    return
  }
  memorized.value = { ...ensureToday(memorized.value), level }
  const plan = startRound()
  const parts = [`已切换到「${levelInfo.value.label}」词库`]
  if (plan.new_planned === 0 && plan.due_total + plan.due_soon_total > 0) {
    parts.push('先完成跨级复习')
  }
  toast.info(parts.join(' · '))
}

function increaseGoal(): void {
  if (memorized.value.daily_goal >= MAX_DAILY_GOAL) return
  memorized.value = {
    ...memorized.value,
    daily_goal: Math.min(MAX_DAILY_GOAL, memorized.value.daily_goal + DEFAULT_DAILY_GOAL)
  }
  startRound()
  toast.info('今日目标已增加 10 个新词')
}

function reveal(): void {
  if (!currentWord.value || flipped.value) return
  flipped.value = true
  const gloss = currentWord.value.senses[0]?.zh ?? ''
  liveMessage.value = `答案：${currentWord.value.headword}。${gloss}`
}

function useHint(): void {
  if (flipped.value || hints.value >= 3) return
  hints.value += 1
}

function answer(grade: MemorizeGrade): void {
  const item = current.value
  if (!item || !flipped.value || busy.value) return
  busy.value = true
  const now = new Date()
  const result = applyGrade(memorized.value, item.word.key, grade, now, retention.value)
  memorized.value = result.state
  persist()
  answered.value += 1
  if (grade === 'good') goodCount.value += 1
  session.value.shift()
  flipped.value = false
  hints.value = 0
  nowTick.value = now
  const dueText = formatDueText(new Date(result.card.due).getTime() - now.getTime())

  if (grade === 'again') {
    if (canRequeue(item)) {
      const requeuedItem: MemorizeSessionItem = { ...item, requeue: item.requeue + 1 }
      const insertAt = Math.min(3, session.value.length)
      session.value.splice(insertAt, 0, requeuedItem)
      requeued.value += 1
      toast.info(`「${item.word.headword}」已回炉 · ${dueText}再考`)
      liveMessage.value = `不认识 ${item.word.headword}，已放回队列`
    } else {
      toast.info(`「${item.word.headword}」${dueText}进入复习`)
      liveMessage.value = `不认识 ${item.word.headword}，${dueText}复习`
    }
  } else if (grade === 'hard') {
    toast.info(`「${item.word.headword}」已稍后 · ${dueText}复习`)
    liveMessage.value = `稍后复习 ${item.word.headword}，${dueText}`
  } else {
    liveMessage.value = `认识 ${item.word.headword}，${dueText}复习${
      result.first ? '，今日新词 +1' : ''
    }`
  }

  if (!session.value.length) {
    done.value = true
  }
  busy.value = false
}

function skipCurrent(): void {
  const item = current.value
  if (!item || busy.value) return
  session.value.shift()
  flipped.value = false
  hints.value = 0
  toast.info(`已跳过「${item.word.headword}」，下次再来`)
  liveMessage.value = `已跳过 ${item.word.headword}`
  if (!session.value.length) {
    done.value = true
  }
}

function toggleGloss(): void {
  memorized.value = {
    ...memorized.value,
    gloss_mode: glossMode.value === 'zh' ? 'en' : 'zh'
  }
  persist()
}

function playWord(): void {
  if (!currentWord.value) return
  speak(currentWord.value.headword, 'en')
}

async function resolveWordId(word: MemorizeWord): Promise<number | null> {
  const cached = wordIdCache.get(word.key)
  if (cached !== undefined) return cached
  try {
    const found = await api.lookupWord(word.headword, 'en')
    wordIdCache.set(word.key, found.id)
    return found.id
  } catch {
    wordIdCache.set(word.key, null)
    return null
  }
}

async function toggleFavorite(): Promise<void> {
  const word = currentWord.value
  if (!word || favoriteBusy.value) return
  const willAdd = !favorite.value
  memorized.value = toggleFavoriteInState(memorized.value, word.key)
  persist()
  toast.success(willAdd ? `已收藏「${word.headword}」` : `已取消收藏「${word.headword}」`)
  favoriteBusy.value = true
  try {
    const wordId = await resolveWordId(word)
    if (wordId === null) {
      if (willAdd) toast.warning('已保存在本机 · 词库未收录该词，未同步生词本')
      return
    }
    if (willAdd) {
      const result = await api.addWordbook(wordId, '背单词收藏')
      if (result.created) syncedWordIds.add(wordId)
    } else if (syncedWordIds.has(wordId)) {
      await api.removeWordbook(wordId)
      syncedWordIds.delete(wordId)
    }
  } catch {
    toast.warning(willAdd ? '已收藏到本机 · 生词本同步失败' : '本机已取消收藏 · 生词本同步失败')
  } finally {
    favoriteBusy.value = false
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
  const target = event.target
  if (target instanceof HTMLElement && target.closest('input, textarea, select, button, a')) return
  if (done.value || !current.value) return

  if (event.code === 'Space') {
    event.preventDefault()
    if (flipped.value) answer('good')
    else reveal()
    return
  }
  const key = event.key.toLowerCase()
  if (key === '1' || key === '2' || key === '3') {
    if (!flipped.value) return
    event.preventDefault()
    answer(key === '1' ? 'again' : key === '2' ? 'hard' : 'good')
    return
  }
  if (key === 'h') {
    event.preventDefault()
    useHint()
    return
  }
  if (key === 'p' && flipped.value) {
    event.preventDefault()
    playWord()
  }
}

async function loadRetention(): Promise<void> {
  const cached = readCache<{ target_retention?: number }>('settings.v1', 6 * 60 * 60 * 1000)
  if (cached && typeof cached.target_retention === 'number') {
    retention.value = clampRetention(cached.target_retention)
    return
  }
  try {
    const settings = await api.getSettings()
    retention.value = clampRetention(settings.target_retention)
    writeCache('settings.v1', settings)
  } catch {
    // 设置读取失败时沿用 0.9 默认记忆率，不阻塞本机学习。
  }
}

watch(
  () => currentWord.value?.key,
  (key) => {
    ipaEntry.value = null
    ipaStatus.value = 'loading'
    if (!key) return
    const headword = currentWord.value?.headword ?? ''
    void lookupIpa(headword)
      .then((entry) => {
        if (currentWord.value?.key !== key) return
        ipaEntry.value = entry
        ipaStatus.value = entry ? 'ready' : 'missing'
      })
      .catch(() => {
        if (currentWord.value?.key === key) ipaStatus.value = 'missing'
      })
  },
  { immediate: true }
)

watch(done, (value) => {
  if (!value) return
  void nextTick(() => doneHeading.value?.focus())
})

onMounted(() => {
  startRound()
  document.addEventListener('keydown', onKeydown)
  clock = window.setInterval(() => {
    nowTick.value = new Date()
  }, 30_000)
  void loadRetention()
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  if (clock) window.clearInterval(clock)
})
</script>

<template>
  <section class="memorize-page">
    <div class="page-head memorize-head">
      <div>
        <p class="eyebrow">背单词 · 英语</p>
        <h1 class="serif">把词放回句子，才记得住。</h1>
        <p class="sub">语境挖空 → 主动回忆 → 间隔复习。认不出的词会自动回炉。</p>
      </div>
      <RouterLink class="exit-link" to="/">退出学习</RouterLink>
    </div>

    <section class="daily-bar panel" aria-label="今日学习进度">
      <div class="daily-text">
        <span class="eyebrow">今日新词</span>
        <b>{{ summary.new_learned }}</b>
        <span class="muted">/ {{ summary.daily_goal }}</span>
      </div>
      <div
        class="daily-track"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="dailyPercent"
        :aria-label="`今日新词进度 ${summary.new_learned} / ${summary.daily_goal}`"
      >
        <span :style="{ width: dailyPercent + '%' }" />
      </div>
      <div class="daily-facts">
        <span>待复习 <b>{{ summary.due_now }}</b></span>
        <span>稍后回炉 <b>{{ summary.due_soon }}</b></span>
        <span>今日作答 <b>{{ summary.answers }}</b></span>
      </div>
    </section>

    <div class="level-row">
      <div class="chips" role="group" aria-label="选择词库等级">
        <button
          v-for="item in MEMORIZE_LEVELS"
          :key="item.id"
          type="button"
          class="chip chip-sm level-chip"
          :class="{ active: memorized.level === item.id }"
          :aria-pressed="memorized.level === item.id"
          :disabled="busy"
          @click="chooseLevel(item.id)"
        >
          {{ item.label }}<span class="chip-cap">{{ item.caption }}</span>
        </button>
      </div>
      <p class="level-note muted">
        {{ levelInfo.note }} · 本级 {{ summary.level_total }} 词，已学 {{ summary.level_learned }}
      </p>
    </div>

    <div class="memorize-layout">
      <div class="memorize-main">
        <template v-if="current && !done">
          <div class="card-topline">
            <span class="state-pill" :class="`state-${currentStatus}`">{{ currentStatusLabel }}</span>
            <span v-if="current.source !== 'new'" class="source-tag">{{ sourceLabel }}</span>
            <span class="muted card-index">
              {{ current.word.pos }} · 第 {{ answered + 1 }} / {{ roundTotal }} 张
            </span>
            <button type="button" class="skip-btn" @click="skipCurrent">跳过</button>
          </div>

          <div class="flip-card" :class="{ flipped }">
            <div class="flip-inner">
              <article class="flip-face front" :inert="flipped" :aria-hidden="flipped">
                <div class="front-head">
                  <p class="cue-label">读句子，回想空格里的单词</p>
                  <button
                    type="button"
                    class="hint-btn"
                    :disabled="hints >= 3"
                    @click.stop="useHint"
                  >
                    <BaseIcon name="bulb" :size="15" />
                    {{ hints >= 3 ? '提示已用完' : `给我提示 ${hints}/3` }}
                  </button>
                </div>
                <div v-if="hintItems.length" class="hint-list">
                  <p v-for="hint in hintItems" :key="hint.label" class="hint-item">
                    <b>{{ hint.label }}</b><span>{{ hint.value }}</span>
                  </p>
                </div>
                <div class="front-body">
                  <p class="cue" lang="en">
                    <template v-if="blank">
                      {{ blank.before
                      }}<span class="blank" :style="{ minWidth: blankWidth }" aria-hidden="true">{{
                        blankMask
                      }}</span><span class="sr-only">（空格）</span>{{ blank.after }}
                    </template>
                    <template v-else>{{ current.word.example }}</template>
                  </p>
                  <p class="cue-zh" lang="zh-CN">{{ current.word.exampleZh }}</p>
                </div>
              </article>

              <article
                class="flip-face back"
                :inert="!flipped"
                :aria-hidden="!flipped"
              >
                <div class="back-scroll">
                  <div class="back-head">
                    <span class="state-pill" :class="`state-${currentStatus}`">{{
                      currentStatusLabel
                    }}</span>
                    <span class="muted">{{ current.word.pos }}</span>
                    <span v-if="currentCard" class="muted back-seen">{{ cardMeta }}</span>
                    <div class="back-tools">
                      <button
                        type="button"
                        class="icon-btn fav-btn"
                        :class="{ active: favorite }"
                        :aria-pressed="favorite"
                        :aria-label="favorite ? '取消收藏' : '收藏单词'"
                        :disabled="favoriteBusy"
                        @click="toggleFavorite"
                      >
                        <BaseIcon name="bookmark" :size="17" />
                      </button>
                      <button type="button" class="icon-btn" aria-label="朗读单词" @click="playWord">
                        <BaseIcon name="speaker" :size="17" />
                      </button>
                    </div>
                  </div>

                  <h2 class="serif back-word" lang="en">{{ current.word.headword }}</h2>

                  <div class="ipa-row">
                    <IpaText
                      v-if="ipaEntry"
                      :entry="ipaEntry"
                      :word="current.word.headword"
                      show-speakers
                    />
                    <span v-else-if="ipaStatus === 'loading'" class="ipa-loading skeleton" />
                    <template v-else>
                      <span class="muted">暂无音标</span>
                      <button type="button" class="ipa-fallback" @click="playWord">
                        <BaseIcon name="speaker" :size="13" />听发音
                      </button>
                    </template>
                  </div>

                  <div class="gloss-head">
                    <span class="mini-label">释义</span>
                    <button
                      type="button"
                      class="gloss-toggle"
                      :aria-label="`切换释义语言，当前${glossMode === 'zh' ? '中文' : '英文'}`"
                      @click="toggleGloss"
                    >
                      {{ glossMode === 'zh' ? '中文' : 'EN' }} <small>切换</small>
                    </button>
                  </div>
                  <ul class="sense-list">
                    <li v-for="(sense, index) in current.word.senses" :key="index">
                      <span class="sense-index">{{ index + 1 }}</span>
                      <span :lang="glossMode === 'en' ? 'en' : 'zh-CN'">{{
                        glossMode === 'en' ? sense.en || sense.zh : sense.zh
                      }}</span>
                    </li>
                  </ul>

                  <div class="example-box">
                    <p class="mini-label">例句</p>
                    <p class="example-orig" lang="en">
                      <template v-if="exampleParts"
                        >{{ exampleParts.before }}<mark>{{ exampleParts.match }}</mark>{{
                          exampleParts.after
                        }}</template
                      >
                      <template v-else>{{ current.word.example }}</template>
                    </p>
                    <p class="example-zh" lang="zh-CN">{{ current.word.exampleZh }}</p>
                  </div>

                  <div class="hint-box">
                    <p class="mini-label">记忆钩子</p>
                    <p>{{ current.word.hint }}</p>
                  </div>
                </div>
              </article>
            </div>
          </div>

          <div v-if="!flipped" class="actions">
            <button type="button" class="btn btn-primary reveal-btn" @click="reveal">
              显示答案 <kbd>空格</kbd>
            </button>
          </div>
          <div v-else class="rating-wrap anim-rise">
            <div class="rating-bar" role="group" aria-label="评价记忆程度">
              <button
                type="button"
                class="rate r-again"
                :disabled="busy"
                @click="answer('again')"
              >
                <b>不认识</b><span>{{ previews.again }}</span><small>回炉再考</small>
              </button>
              <button type="button" class="rate r-hard" :disabled="busy" @click="answer('hard')">
                <b>稍后复习</b><span>{{ previews.hard }}</span><small>先放一放</small>
              </button>
              <button type="button" class="rate r-good" :disabled="busy" @click="answer('good')">
                <b>认识</b><span>{{ previews.good }}</span><small>记住了</small>
              </button>
            </div>
            <p class="key-hint">空格 = 认识 · 1 不认识 · 2 稍后 · 3 认识</p>
          </div>
        </template>

        <section v-else class="done-panel panel">
          <span class="eyebrow">{{ answered > 0 ? 'ROUND COMPLETE' : 'EXTRA PRACTICE' }}</span>
          <h2 ref="doneHeading" tabindex="-1" class="serif">{{ doneTitle }}</h2>
          <p class="done-message">{{ doneMessage }}</p>
          <dl class="done-stats">
            <div>
              <dt>本轮作答</dt>
              <dd>{{ answered }}</dd>
            </div>
            <div>
              <dt>认识率</dt>
              <dd>{{ answered ? `${goodRate}%` : '—' }}</dd>
            </div>
            <div>
              <dt>今日新词</dt>
              <dd>{{ summary.new_learned }} / {{ summary.daily_goal }}</dd>
            </div>
            <div>
              <dt>待复习</dt>
              <dd>{{ summary.due_now }}</dd>
            </div>
          </dl>
          <div class="done-actions">
            <button v-if="canContinue" type="button" class="btn btn-primary" @click="startRound">
              再来一轮
            </button>
            <button v-if="showAddGoal" type="button" class="btn btn-ghost" @click="increaseGoal">
              加学 10 个
            </button>
            <RouterLink class="btn btn-ghost" to="/review">去复习</RouterLink>
            <RouterLink class="btn btn-ghost" to="/">回首页</RouterLink>
          </div>
          <p v-if="summary.level_remaining === 0" class="done-note muted">
            本级已学完，回炉卡片仍会按间隔出现。
          </p>
        </section>
      </div>

      <aside class="side panel" aria-label="本轮与词汇状态">
        <h3>本轮</h3>
        <div class="round-track" aria-hidden="true">
          <span :style="{ width: roundPercent + '%' }" />
        </div>
        <p class="round-caption muted">已答 {{ answered }} · 队列 {{ session.length }}</p>
        <div class="stat-lines">
          <div><span>认识率</span><b>{{ answered ? `${goodRate}%` : '—' }}</b></div>
          <div><span>回炉</span><b>{{ requeued }} 次</b></div>
          <div><span>今日作答</span><b>{{ summary.answers }}</b></div>
        </div>

        <h3>本级词汇状态</h3>
        <ul class="legend">
          <li v-for="row in statusRows" :key="row.key">
            <i class="dot" :class="`dot-${row.key}`" /><span>{{ row.label }}</span
            ><b>{{ row.count }}</b>
          </li>
        </ul>

        <div class="side-facts">
          <p>待复习 <b>{{ summary.due_now }}</b> · 稍后回炉 <b>{{ summary.due_soon }}</b></p>
          <p v-if="nextDueLabel">最近一次复习：{{ nextDueLabel }}</p>
          <p v-else>本轮结束后会自动安排下一次复习</p>
        </div>

        <div class="side-links">
          <RouterLink to="/review">FSRS 到期复习 →</RouterLink>
          <RouterLink to="/wordbook">生词本 →</RouterLink>
        </div>

        <div class="keys">
          <h3>快捷键</h3>
          <p><kbd>空格</kbd> 翻面 / 认识</p>
          <p><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 三档作答</p>
          <p><kbd>H</kbd> 提示 · <kbd>P</kbd> 发音</p>
        </div>
      </aside>
    </div>

    <p class="sr-only" aria-live="polite">{{ liveMessage }}</p>
  </section>
</template>

<style scoped>
.memorize-page {
  max-width: 1060px;
  margin: 0 auto;
}

.memorize-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  padding-top: 28px;
  padding-bottom: 14px;
}

.exit-link {
  flex-shrink: 0;
  font-size: 12.5px;
  color: var(--ink-faint);
  text-decoration: none;
  padding: 6px 2px;
  border-bottom: 1px dashed var(--line);
}

.exit-link:hover {
  color: var(--jade);
}

.daily-bar {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 13px 20px;
  margin-bottom: 14px;
  flex-wrap: wrap;
}

.daily-text {
  display: flex;
  align-items: baseline;
  gap: 6px;
  white-space: nowrap;
}

.daily-text b {
  font-family: var(--serif);
  font-size: 23px;
  color: var(--jade-deep);
  font-variant-numeric: tabular-nums;
}

.daily-track {
  flex: 1;
  min-width: 140px;
  height: 8px;
  background: var(--surface-2);
  border-radius: 999px;
  overflow: hidden;
}

.daily-track span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--jade), var(--jade-mid));
  transition: width 0.35s ease;
}

.daily-facts {
  display: flex;
  gap: 15px;
  font-size: 12.5px;
  color: var(--ink-soft);
  white-space: nowrap;
}

.daily-facts b {
  color: var(--ink);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.level-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
  flex-wrap: wrap;
}

.level-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
}

.chip-cap {
  font-size: 10.5px;
  opacity: 0.7;
}

.level-note {
  font-size: 12px;
}

.memorize-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: 20px;
  align-items: start;
}

.memorize-main {
  min-width: 0;
}

.card-topline {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.state-pill {
  font-size: 11.5px;
  font-weight: 600;
  border-radius: 999px;
  padding: 2px 10px;
  white-space: nowrap;
}

.state-new {
  background: var(--blue-soft);
  color: var(--blue);
}

.state-learning {
  background: var(--warning-soft);
  color: var(--amber-ink);
}

.state-review {
  background: var(--jade-soft);
  color: var(--jade-deep);
}

.state-mastered {
  background: var(--jade);
  color: var(--on-jade);
}

.source-tag {
  font-size: 11px;
  color: var(--ink-faint);
  border: 1px dashed var(--line-strong);
  border-radius: 999px;
  padding: 1px 8px;
  white-space: nowrap;
}

.card-index {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.skip-btn {
  margin-left: auto;
  flex-shrink: 0;
  border: none;
  background: none;
  color: var(--ink-faint);
  font-size: 12.5px;
  cursor: pointer;
  padding: 4px 2px;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.skip-btn:hover {
  color: var(--jade);
}

.flip-card {
  height: 420px;
  perspective: 1500px;
}

.flip-inner {
  position: relative;
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
  transition: transform 0.55s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.flip-card.flipped .flip-inner {
  transform: rotateY(180deg);
}

.flip-face {
  position: absolute;
  inset: 0;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow);
  overflow: hidden;
}

.front {
  padding: 24px 30px;
  justify-content: center;
  gap: 14px;
  overflow-y: auto;
}

.front-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.front-body {
  flex: 0 1 auto;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  min-height: 0;
}

.cue-label {
  text-align: left;
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ink-faint);
  font-weight: 600;
}

.cue {
  margin-top: 16px;
  font-family: var(--serif);
  font-size: 27px;
  line-height: 1.6;
  text-align: center;
}

.blank {
  display: inline-block;
  color: var(--jade);
  border-bottom: 2px dashed var(--jade-line);
  letter-spacing: 0.16em;
  font-weight: 600;
  padding: 0 4px;
  text-align: center;
}

.cue-zh {
  margin-top: 8px;
  text-align: center;
  color: var(--ink-faint);
  font-size: 13.5px;
}

.hint-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  background: var(--paper);
  border-radius: 12px;
  padding: 10px 12px;
}

.hint-item {
  display: flex;
  gap: 8px;
  font-size: 12.5px;
  color: var(--ink-soft);
  line-height: 1.55;
}

.hint-item b {
  flex-shrink: 0;
  color: var(--jade-deep);
  font-weight: 600;
}

.hint-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  min-height: 34px;
  padding: 5px 14px;
  border: 1px dashed var(--line-strong);
  border-radius: 999px;
  background: none;
  color: var(--ink-soft);
  font-size: 12.5px;
  cursor: pointer;
}

.hint-btn:hover:not(:disabled) {
  border-color: var(--jade);
  color: var(--jade);
}

.hint-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.back {
  transform: rotateY(180deg);
  padding: 18px 24px;
}

.back-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 2px;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.back-scroll::-webkit-scrollbar {
  width: 6px;
}

.back-scroll::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: var(--line-strong);
}

.back-scroll::-webkit-scrollbar-track {
  background: transparent;
}

.back-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.back-tools {
  margin-left: auto;
  display: flex;
  gap: 6px;
}

.back-tools .icon-btn {
  width: 36px;
  height: 36px;
}

.fav-btn.active {
  border-color: var(--jade);
  background: var(--jade-soft);
  color: var(--jade);
}

.back-word {
  font-size: 44px;
  line-height: 1.1;
  letter-spacing: 0.01em;
  overflow-wrap: anywhere;
}

.back-seen {
  font-size: 11px;
  white-space: nowrap;
}

.ipa-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  min-height: 28px;
}

.ipa-loading {
  width: 150px;
  height: 14px;
}

.ipa-fallback {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  padding: 2px 10px;
  font-size: 12px;
  color: var(--ink-soft);
  cursor: pointer;
}

.ipa-fallback:hover {
  border-color: var(--jade);
  color: var(--jade);
}

.gloss-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px dashed var(--line);
  padding-top: 10px;
}

.mini-label {
  font-size: 11px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ink-faint);
  font-weight: 600;
}

.gloss-toggle {
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--ink-soft);
  padding: 2px 10px;
  font-size: 11.5px;
  cursor: pointer;
}

.gloss-toggle small {
  margin-left: 2px;
  opacity: 0.6;
}

.sense-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 17px;
  line-height: 1.55;
}

.sense-list li {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.sense-index {
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  border: 1px solid var(--line);
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10.5px;
  color: var(--ink-faint);
}

.example-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: var(--paper);
  border-radius: 12px;
  padding: 12px 14px;
}

.example-orig {
  font-size: 15px;
  line-height: 1.6;
}

.example-orig mark {
  background: var(--jade-soft);
  color: var(--jade-deep);
  border-radius: 4px;
  padding: 0 3px;
  font-weight: 600;
}

.example-zh {
  font-size: 12.5px;
  color: var(--ink-faint);
}

.hint-box {
  border-left: 3px solid var(--amber);
  border-radius: 0 12px 12px 0;
  background: var(--amber-soft);
  padding: 10px 13px;
}

.hint-box p {
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.hint-box .mini-label {
  color: var(--amber-ink);
  margin-bottom: 2px;
}

.actions {  margin-top: 16px;
  display: flex;
  gap: 10px;
}

.reveal-btn {
  flex: 1;
  gap: 8px;
}

.reveal-btn kbd {
  background: rgba(255, 255, 255, 0.16);
  border-color: rgba(255, 255, 255, 0.4);
  color: var(--on-jade);
}

.rating-wrap {
  margin-top: 16px;
}

.rating-bar {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.rate {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 10px 6px;
  border-radius: 14px;
  border: 1px solid var(--line);
  cursor: pointer;
  transition:
    transform 0.16s ease,
    box-shadow 0.16s ease;
}

.rate b {
  font-size: 14.5px;
  font-weight: 600;
}

.rate span {
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.rate small {
  font-size: 10.5px;
  opacity: 0.75;
}

.rate:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: var(--shadow-soft);
}

.rate:active:not(:disabled) {
  transform: translateY(0) scale(0.97);
}

.rate:disabled {
  opacity: 0.6;
  cursor: default;
}

.r-again {
  background: var(--danger-soft);
  border-color: var(--danger-line);
  color: var(--danger-ink);
}

.r-hard {
  background: var(--warning-soft);
  border-color: var(--warning-line);
  color: var(--amber-ink);
}

.r-good {
  background: var(--success-soft);
  border-color: var(--success-line);
  color: var(--jade);
}

.key-hint {
  margin-top: 10px;
  text-align: center;
  font-size: 11.5px;
  color: var(--ink-faint);
}

.done-panel {
  padding: 44px 32px;
  text-align: center;
}

.done-panel h2 {
  font-size: 28px;
  margin: 10px 0 8px;
}

.done-panel h2:focus,
.done-panel h2:focus-visible {
  outline: none;
}

.done-message {
  max-width: 52ch;
  margin: 0 auto 20px;
  color: var(--ink-soft);
  font-size: 13.5px;
  line-height: 1.7;
}

.done-stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  max-width: 560px;
  margin: 0 auto 22px;
}

.done-stats div {
  border-radius: 12px;
  background: var(--paper);
  padding: 10px 6px;
}

.done-stats dt {
  font-size: 11px;
  color: var(--ink-faint);
}

.done-stats dd {
  margin-top: 2px;
  font-family: var(--serif);
  font-size: 22px;
  font-variant-numeric: tabular-nums;
}

.done-actions {
  display: flex;
  gap: 10px;
  justify-content: center;
  flex-wrap: wrap;
}

.done-note {
  margin-top: 14px;
}

.side {
  position: sticky;
  top: 88px;
  padding: 18px 20px;
}

.side h3 {
  margin: 14px 0 8px;
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ink-faint);
  font-weight: 600;
}

.side h3:first-child {
  margin-top: 0;
}

.round-track {
  height: 7px;
  border-radius: 999px;
  background: var(--surface-2);
  overflow: hidden;
}

.round-track span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--jade), var(--jade-mid));
  transition: width 0.35s ease;
}

.round-caption {
  margin-top: 6px;
  font-size: 11.5px;
}

.stat-lines {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12.5px;
}

.stat-lines div {
  display: flex;
  justify-content: space-between;
}

.stat-lines b {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.legend {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12.5px;
}

.legend li {
  display: flex;
  align-items: center;
  gap: 8px;
}

.legend b {
  margin-left: auto;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}

.dot-new {
  background: var(--blue);
}

.dot-learning {
  background: var(--amber);
}

.dot-review {
  background: var(--jade-mid);
}

.dot-mastered {
  background: var(--jade-deep);
}

.side-facts {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--ink-soft);
}

.side-facts b {
  font-weight: 600;
}

.side-links {
  margin-top: 10px;
  border-top: 1px dashed var(--line);
  padding-top: 6px;
}

.side-links a {
  display: block;
  padding: 3px 0;
  font-size: 12px;
  color: var(--jade);
  text-decoration: none;
}

.side-links a:hover {
  color: var(--jade-deep);
}

.keys {
  margin-top: 10px;
  border-top: 1px dashed var(--line);
  padding-top: 4px;
  font-size: 11.5px;
  color: var(--ink-faint);
}

.keys p {
  margin: 4px 0;
}

.memorize-page kbd {
  display: inline-block;
  min-width: 18px;
  padding: 1px 5px;
  border: 1px solid var(--line);
  border-bottom-width: 2px;
  border-radius: 5px;
  background: var(--surface);
  color: var(--ink-faint);
  font-family: var(--sans);
  font-size: 10.5px;
  text-align: center;
}

@media (max-width: 980px) {
  .memorize-layout {
    grid-template-columns: 1fr;
  }

  .side {
    position: static;
  }

  .keys {
    display: none;
  }
}

@media (max-width: 680px) {
  .memorize-head {
    align-items: flex-start;
    padding-bottom: 14px;
  }

  .memorize-head h1 {
    font-size: 26px;
  }

  .daily-bar {
    gap: 8px 12px;
    padding: 12px 14px;
  }

  .daily-track {
    order: 3;
    flex-basis: 100%;
  }

  .daily-facts {
    width: 100%;
    justify-content: space-between;
    gap: 6px;
  }

  .level-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }

  .flip-card {
    height: clamp(380px, 58vh, 480px);
  }

  .front {
    padding: 20px 18px;
  }

  .cue {
    font-size: 22px;
    margin-top: 12px;
  }

  .cue-zh {
    font-size: 12.5px;
  }

  .hint-btn {
    min-height: 40px;
  }

  .back {
    padding: 16px 18px;
  }

  .back-word {
    font-size: 38px;
  }

  .sense-list {
    font-size: 16px;
  }

  .back-tools .icon-btn {
    width: 42px;
    height: 42px;
  }

  .rating-bar {
    gap: 6px;
  }

  .rate {
    padding: 9px 4px;
  }

  .rate b {
    font-size: 13.5px;
  }

  .rate span {
    font-size: 11.5px;
  }

  .rate small {
    font-size: 10px;
  }

  .done-panel {
    padding: 32px 18px;
  }

  .done-stats {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 680px) {
  .memorize-page {
    padding-bottom: 96px;
  }

  .memorize-head {
    padding-top: 18px;
    padding-bottom: 8px;
  }

  .memorize-head .sub {
    display: none;
  }

  .memorize-head h1 {
    margin: 6px 0 0;
    font-size: 24px;
  }

  .daily-bar {
    gap: 6px 12px;
    margin-bottom: 10px;
    padding: 10px 14px;
  }

  .daily-track {
    margin-top: 2px;
  }

  .daily-facts {
    width: auto;
    flex: 1;
    justify-content: flex-end;
    gap: 10px;
    font-size: 11.5px;
  }

  .level-row {
    margin-bottom: 10px;
  }

  .level-note {
    font-size: 11.5px;
  }

  .front {
    justify-content: flex-start;
    padding-top: 18px;
    gap: 12px;
    overscroll-behavior: contain;
  }

  .hint-btn {
    min-height: 44px;
  }

  .skip-btn {
    padding: 9px 4px;
  }

  .exit-link {
    padding: 10px 2px;
  }

  .gloss-toggle {
    min-height: 36px;
    padding: 5px 12px;
  }

  .actions,
  .rating-wrap {
    position: fixed;
    left: 0;
    right: 0;
    bottom: calc(67px + env(safe-area-inset-bottom));
    z-index: 46;
    margin: 0;
    padding: 10px 16px;
    border-top: 1px solid var(--line);
    background: var(--tabbar-bg);
    backdrop-filter: blur(14px);
  }

  .rating-wrap .key-hint {
    display: none;
  }

  .reveal-btn {
    min-height: 46px;
  }

  .rating-bar {
    gap: 8px;
  }

  .back-scroll {
    padding-bottom: 88px;
    overscroll-behavior: contain;
  }
}
</style>
