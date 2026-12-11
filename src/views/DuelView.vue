<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api } from '@/api'
import { confirmDialog, toast } from '@/composables/useFeedback'
import type { Lang } from '@shared/types'
import LangBadge from '@/components/LangBadge.vue'
import { speakAtRate, stopSpeaking } from '@/utils/speech'
import {
  DUEL_PAIRS,
  duelQuestionWithAnswer,
  isDuelOut,
  type DuelPair,
  type DuelQuestion
} from '@/utils/duelBank'
import {
  emptyProgress,
  loadDuelProgress,
  resetDuelProgress,
  saveDuelProgress,
  type DuelProgress,
  type DuelProgressMap
} from '@/utils/duelStore'

type LangFilter = 'all' | Lang

const langFilter = ref<LangFilter>('all')
const progressMap = ref<DuelProgressMap>(loadDuelProgress())
const currentPairId = ref('')
const currentQuestion = ref<DuelQuestion | null>(null)
const selected = ref('')
const answered = ref(false)
const feedback = ref<'correct' | 'wrong' | null>(null)
const signalLoading = ref(false)
const signalError = ref('')
const mistakeCounts = ref<Map<string, number>>(new Map())
const wordbookWords = ref<Set<string>>(new Set())
const cardRef = ref<HTMLElement | null>(null)

const langOptions: Array<{ value: LangFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'en', label: '英语' },
  { value: 'ja', label: '日语' },
  { value: 'ko', label: '韩语' }
]

function progressFor(pairId: string): DuelProgress {
  return progressMap.value[pairId] ?? emptyProgress()
}

function updateProgress(pairId: string, progress: DuelProgress) {
  progressMap.value = {
    ...progressMap.value,
    [pairId]: { ...progress, updated_at: new Date().toISOString() }
  }
  saveDuelProgress(progressMap.value)
}

const filteredPairs = computed(() =>
  langFilter.value === 'all' ? DUEL_PAIRS : DUEL_PAIRS.filter((pair) => pair.lang === langFilter.value)
)

function signalFor(pair: DuelPair): { mistake: number; wordbook: number; total: number } {
  const words = [pair.a.headword.toLowerCase(), pair.b.headword.toLowerCase()]
  const mistake = words.reduce((sum, word) => sum + (mistakeCounts.value.get(word) ?? 0), 0)
  const wordbook = words.filter((word) => wordbookWords.value.has(word)).length
  return { mistake, wordbook, total: mistake * 3 + wordbook }
}

const sortedPairs = computed(() =>
  [...filteredPairs.value]
    .map((pair, index) => ({ pair, index, signal: signalFor(pair), progress: progressFor(pair.id) }))
    .sort((a, b) => {
      const outDiff = Number(a.progress.out) - Number(b.progress.out)
      if (outDiff !== 0) return outDiff
      if (b.signal.total !== a.signal.total) return b.signal.total - a.signal.total
      if (b.progress.streak !== a.progress.streak) return b.progress.streak - a.progress.streak
      return a.index - b.index
    })
)

const currentPair = computed(() => filteredPairs.value.find((pair) => pair.id === currentPairId.value) ?? null)
const currentProgress = computed(() => (currentPair.value ? progressFor(currentPair.value.id) : emptyProgress()))
const outCount = computed(() => filteredPairs.value.filter((pair) => progressFor(pair.id).out).length)
const allOut = computed(
  () => filteredPairs.value.length > 0 && filteredPairs.value.every((pair) => progressFor(pair.id).out)
)
const currentFullSentence = computed(() => {
  if (!currentQuestion.value) return ''
  return duelQuestionWithAnswer(currentQuestion.value, currentQuestion.value.answer)
})
const currentSignal = computed(() => (currentPair.value ? signalFor(currentPair.value) : { mistake: 0, wordbook: 0, total: 0 }))

function selectPair(pair: DuelPair) {
  currentPairId.value = pair.id
  pickQuestion(pair)
}

function pickQuestion(pair: DuelPair) {
  const progress = progressFor(pair.id)
  const uncovered = pair.questions.filter((question) => !progress.scenarios.includes(question.id))
  currentQuestion.value = uncovered[0] ?? pair.questions[0]
  selected.value = ''
  answered.value = false
  feedback.value = null
  void nextTick(() => {
    cardRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function selectFirstPair() {
  const next = sortedPairs.value.find((entry) => !entry.progress.out) ?? sortedPairs.value[0]
  if (next) selectPair(next.pair)
  else currentPairId.value = ''
}

function choose(option: string) {
  if (!currentQuestion.value || !currentPair.value || answered.value) return
  selected.value = option
  answered.value = true
  const correct = option === currentQuestion.value.answer
  const pair = currentPair.value
  const progress = progressFor(pair.id)
  if (correct) {
    const streak = progress.streak + 1
    const scenarios = Array.from(new Set([...progress.scenarios, currentQuestion.value.id]))
    const out = isDuelOut(streak, scenarios)
    updateProgress(pair.id, {
      streak,
      scenarios,
      out,
      wrongs: progress.wrongs,
      updated_at: progress.updated_at
    })
    feedback.value = 'correct'
    if (out) toast.success(`「${pair.a.headword} / ${pair.b.headword}」已出库`)
  } else {
    updateProgress(pair.id, {
      streak: 0,
      scenarios: [],
      out: false,
      wrongs: progress.wrongs + 1,
      updated_at: progress.updated_at
    })
    feedback.value = 'wrong'
  }
}

function nextQuestion() {
  if (!currentPair.value) return
  const progress = progressFor(currentPair.value.id)
  if (progress.out) {
    selectNextPair()
    return
  }
  pickQuestion(currentPair.value)
}

function selectNextPair() {
  const available = sortedPairs.value.filter((entry) => !entry.progress.out)
  if (!available.length) return
  const currentIndex = available.findIndex((entry) => entry.pair.id === currentPairId.value)
  const next = available[(currentIndex + 1) % available.length] ?? available[0]
  selectPair(next.pair)
}

function retryCurrentPair() {
  if (!currentPair.value) return
  pickQuestion(currentPair.value)
}

function playSentence(text = currentFullSentence.value) {
  if (!text || !currentPair.value) return
  speakAtRate(text, currentPair.value.lang, 0.9)
}

function formatSceneTitle(pair: DuelPair, question: DuelQuestion): string {
  return question.scene || pair.id
}

async function loadSignals() {
  signalLoading.value = true
  signalError.value = ''
  const [mistakeResult, wordbookResult] = await Promise.allSettled([
    api.practiceMistakes({ lang: 'all', mastered: '0' }),
    api.listWordbook({ lang: 'all', limit: 200 })
  ])
  const counts = new Map<string, number>()
  const words = new Set<string>()
  if (mistakeResult.status === 'fulfilled') {
    for (const item of mistakeResult.value.items) {
      const label = item.target_label.trim().toLowerCase()
      if (!label) continue
      counts.set(label, (counts.get(label) ?? 0) + item.wrong_count)
    }
  }
  if (wordbookResult.status === 'fulfilled') {
    for (const item of wordbookResult.value.items) {
      words.add(item.word.headword.trim().toLowerCase())
    }
  }
  mistakeCounts.value = counts
  wordbookWords.value = words
  if (mistakeResult.status === 'rejected' || wordbookResult.status === 'rejected') {
    signalError.value = '错题/生词本暂时读不到，先按常见易混组排序。'
  }
  signalLoading.value = false
}

async function resetAllProgress() {
  const ok = await confirmDialog({
    title: '重置出库进度',
    message: '所有易混词组的连对和场景进度都会清空，题库本身不变。',
    confirmText: '重置',
    danger: true
  })
  if (!ok) return
  resetDuelProgress()
  progressMap.value = {}
  selectFirstPair()
  toast.success('出库进度已重置')
}

watch(langFilter, () => {
  selectFirstPair()
})

onMounted(() => {
  void loadSignals().then(() => {
    selectFirstPair()
  })
})

onBeforeUnmount(() => {
  stopSpeaking()
})
</script>

<template>
  <section class="duel-page">
    <div class="page-head">
      <p class="eyebrow">混淆词对决</p>
      <h1 class="serif">一对一对决，连对三次才出库。</h1>
      <p class="sub">优先从你的错题和生词本里选易混组；每题二选一，连对 3 次且覆盖 3 个不同场景才算真正掌握。</p>
    </div>

    <div class="duel-layout">
      <aside v-reveal class="panel pair-panel">
        <div class="panel-head">
          <div>
            <span class="eyebrow">本轮易混组</span>
            <h2 class="serif">你的对决队列</h2>
          </div>
          <span class="out-count">{{ outCount }}/{{ filteredPairs.length }} 出库</span>
        </div>

        <div class="lang-filter">
          <button
            v-for="item in langOptions"
            :key="item.value"
            type="button"
            class="chip"
            :class="{ active: langFilter === item.value }"
            @click="langFilter = item.value"
          >
            {{ item.label }}
          </button>
        </div>

        <p v-if="signalLoading" class="signal-note">正在读取错题和生词本，排序会随后更新…</p>
        <p v-else-if="signalError" class="signal-note">{{ signalError }}</p>
        <p v-else class="signal-note">排序依据：错题优先，其次生词本，最后常见易混组。</p>

        <div class="pair-list">
          <button
            v-for="entry in sortedPairs"
            :key="entry.pair.id"
            type="button"
            class="pair-row"
            :class="{ active: entry.pair.id === currentPairId, out: entry.progress.out }"
            :disabled="entry.progress.out"
            @click="selectPair(entry.pair)"
          >
            <span class="pair-row-main">
              <span class="pair-words">
                <b>{{ entry.pair.a.headword }}</b>
                <span>vs</span>
                <b>{{ entry.pair.b.headword }}</b>
              </span>
              <span class="pair-sub">
                <LangBadge :lang="entry.pair.lang" />
                <span v-if="entry.signal.mistake" class="signal-chip mistake">错题优先</span>
                <span v-else-if="entry.signal.wordbook" class="signal-chip wordbook">生词本</span>
                <span v-else class="signal-chip">常见易混</span>
              </span>
            </span>
            <span class="pair-row-progress">
              <span v-if="entry.progress.out" class="out-badge">已出库</span>
              <span v-else class="mini-dots">
                <i
                  v-for="question in entry.pair.questions"
                  :key="question.id"
                  :class="{ done: entry.progress.scenarios.includes(question.id) }"
                  :title="formatSceneTitle(entry.pair, question)"
                />
              </span>
            </span>
          </button>
        </div>

        <button type="button" class="btn btn-ghost reset-button" @click="resetAllProgress">重置出库进度</button>
      </aside>

      <main class="duel-main">
        <section v-if="allOut" class="panel all-out-panel anim-rise">
          <span class="eyebrow">全部出库</span>
          <h2 class="serif">这一组易混词，你已经能分清了。</h2>
          <p>重置进度可以重新练；也可以去 AI 口语或跟读页，把这些词用进完整句子里。</p>
          <div class="all-out-actions">
            <button type="button" class="btn btn-primary" @click="resetAllProgress">重新开始</button>
            <RouterLink class="btn btn-ghost" to="/ai">去 AI 口语</RouterLink>
          </div>
        </section>

        <section v-else-if="currentPair && currentQuestion" ref="cardRef" class="panel duel-card anim-rise">
          <div class="duel-card-head">
            <div class="pair-title">
              <LangBadge :lang="currentPair.lang" />
              <span class="pair-title-words">{{ currentPair.a.headword }} <i>vs</i> {{ currentPair.b.headword }}</span>
              <span v-if="currentSignal.mistake" class="signal-chip mistake">错题优先</span>
              <span v-else-if="currentSignal.wordbook" class="signal-chip wordbook">生词本</span>
            </div>
            <div class="progress-summary">
              <span>连对 <b>{{ currentProgress.streak }}</b>/3</span>
              <span>场景 <b>{{ currentProgress.scenarios.length }}</b>/3</span>
              <span v-if="currentProgress.out" class="out-badge">已出库</span>
            </div>
          </div>

          <div class="progress-dots">
            <span
              v-for="question in currentPair.questions"
              :key="question.id"
              class="scene-dot"
              :class="{ done: currentProgress.scenarios.includes(question.id) }"
            >
              {{ question.scene }}
            </span>
          </div>

          <p class="scene-label">场景 · {{ currentQuestion.scene }}</p>
          <h2 class="duel-prompt">{{ currentQuestion.sentence }}</h2>
          <p class="duel-translation">{{ currentQuestion.translation }}</p>

          <div class="duel-options">
            <button
              v-for="option in currentQuestion.options"
              :key="option"
              type="button"
              class="duel-option"
              :class="{
                selected: selected === option,
                correct: answered && option === currentQuestion.answer,
                wrong: answered && selected === option && option !== currentQuestion.answer
              }"
              :disabled="answered"
              @click="choose(option)"
            >
              <span class="option-word">{{ option }}</span>
              <span class="option-gloss">
                {{ option === currentPair.a.headword ? currentPair.a.gloss : currentPair.b.gloss }}
              </span>
            </button>
          </div>

          <div v-if="feedback" class="duel-feedback" :class="feedback">
            <div class="feedback-head">
              <b>{{ feedback === 'correct' ? '答对了。' : '这次先看例句。' }}</b>
              <span v-if="feedback === 'correct' && currentProgress.out">三场景完成，已出库。</span>
              <span v-else-if="feedback === 'correct'">连对 {{ currentProgress.streak }}/3 · 场景 {{ currentProgress.scenarios.length }}/3</span>
              <span v-else>进度已重置，先从例句把区别读出来。</span>
            </div>
            <p class="feedback-sentence">{{ currentFullSentence }}</p>
            <p class="feedback-explanation">{{ currentQuestion.explanation }}</p>
            <p class="feedback-note">{{ currentPair.note }}</p>
            <div class="feedback-actions">
              <button type="button" class="btn btn-ghost small" @click="playSentence()">朗读例句</button>
              <RouterLink
                v-if="currentPair.lang === 'en'"
                class="btn btn-ghost small"
                :to="{ name: 'shadowing', query: { text: currentFullSentence } }"
              >去跟读</RouterLink>
              <button
                v-if="feedback === 'wrong'"
                type="button"
                class="btn btn-primary small"
                @click="retryCurrentPair"
              >再试一次</button>
              <button
                v-else
                type="button"
                class="btn btn-primary small"
                @click="nextQuestion"
              >{{ currentProgress.out ? '下一组' : '下一题' }}</button>
            </div>
          </div>

          <p class="duel-rule">连对 3 次 + 覆盖 3 个不同场景才出库；答错会清空本组进度，并回到例句。</p>
        </section>

        <section v-else class="panel empty-duel anim-rise">
          <span class="eyebrow">准备中</span>
          <h2 class="serif">正在选择下一组易混词…</h2>
          <p>如果一直停在这里，试试切换语言或查看错题本。</p>
        </section>
      </main>
    </div>
  </section>
</template>

<style scoped>
.duel-page {
  max-width: 1100px;
  margin: 0 auto;
}

.duel-layout {
  display: grid;
  grid-template-columns: minmax(260px, 310px) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.pair-panel {
  padding: 20px;
  position: sticky;
  top: 84px;
}

.panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.panel-head h2 {
  font-size: 20px;
  margin-top: 5px;
}

.out-count {
  font-size: 11px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 3px 8px;
  white-space: nowrap;
}

.lang-filter {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  margin-top: 14px;
}

.signal-note {
  margin-top: 10px;
  font-size: 11px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.pair-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 10px;
  max-height: 500px;
  overflow-y: auto;
  padding-right: 2px;
}

.pair-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  color: var(--ink);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}

.pair-row:hover {
  border-color: var(--jade);
}

.pair-row.active {
  border-color: var(--jade-line);
  background: var(--jade-soft);
}

.pair-row.out {
  opacity: 0.68;
  cursor: default;
}

.pair-row-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.pair-words {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: 13px;
  flex-wrap: wrap;
}

.pair-words b {
  font-weight: 600;
}

.pair-words span {
  font-size: 9px;
  color: var(--ink-faint);
}

.pair-sub {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.signal-chip {
  font-size: 9.5px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 1px 5px;
}

.signal-chip.mistake {
  color: var(--danger-ink);
  background: var(--danger-soft);
  border-color: var(--danger-line);
}

.signal-chip.wordbook {
  color: var(--jade-deep);
  background: var(--jade-soft);
  border-color: var(--jade-line);
}

.pair-row-progress {
  flex-shrink: 0;
}

.mini-dots {
  display: flex;
  gap: 3px;
}

.mini-dots i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--surface-2);
  border: 1px solid var(--line);
}

.mini-dots i.done {
  background: var(--jade);
  border-color: var(--jade);
}

.out-badge {
  font-size: 10px;
  color: var(--jade-deep);
  background: var(--jade-soft);
  border: 1px solid var(--jade-line);
  border-radius: 999px;
  padding: 1px 7px;
  white-space: nowrap;
}

.reset-button {
  width: 100%;
  margin-top: 12px;
  font-size: 11.5px;
}

.duel-main {
  min-width: 0;
}

.duel-card {
  padding: 24px 26px;
  scroll-margin-top: 80px;
}

.duel-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.pair-title {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.pair-title-words {
  font-family: var(--serif);
  font-size: 21px;
}

.pair-title-words i {
  font-style: normal;
  font-size: 11px;
  color: var(--ink-faint);
  margin: 0 3px;
}

.progress-summary {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--ink-faint);
}

.progress-summary b {
  color: var(--jade-deep);
  font-family: var(--serif);
  font-size: 15px;
}

.progress-dots {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 14px;
}

.scene-dot {
  font-size: 10.5px;
  color: var(--ink-faint);
  border: 1px dashed var(--line);
  border-radius: 999px;
  padding: 2px 8px;
}

.scene-dot.done {
  color: var(--jade-deep);
  border-color: var(--jade-line);
  background: var(--jade-soft);
  border-style: solid;
}

.scene-label {
  margin-top: 22px;
  font-size: 11px;
  letter-spacing: 0.08em;
  color: var(--ink-faint);
  text-transform: uppercase;
}

.duel-prompt {
  font-family: var(--serif);
  font-size: 30px;
  line-height: 1.5;
  margin: 8px 0 6px;
}

.duel-translation {
  font-size: 12.5px;
  color: var(--ink-soft);
}

.duel-options {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 20px;
}

.duel-option {
  display: flex;
  align-items: baseline;
  gap: 9px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  color: var(--ink);
  padding: 14px 16px;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.16s ease, background 0.16s ease;
}

.duel-option:hover:not(:disabled) {
  border-color: var(--jade);
}

.duel-option.selected {
  border-color: var(--jade);
  background: var(--jade-soft);
}

.duel-option.correct {
  border-color: var(--jade);
  background: var(--jade-soft);
}

.duel-option.wrong {
  border-color: var(--danger-line);
  background: var(--danger-soft);
}

.duel-option:disabled {
  cursor: default;
}

.option-word {
  font-family: var(--serif);
  font-size: 22px;
}

.option-gloss {
  font-size: 11.5px;
  color: var(--ink-faint);
}

.duel-feedback {
  margin-top: 18px;
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}

.duel-feedback.correct {
  border-color: var(--success-line);
  background: var(--success-soft);
}

.duel-feedback.wrong {
  border-color: var(--danger-line);
  background: var(--danger-soft);
}

.feedback-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
}

.feedback-head b {
  font-size: 14px;
}

.feedback-head span {
  color: var(--ink-soft);
}

.feedback-sentence {
  font-family: var(--serif);
  font-size: 18px;
  line-height: 1.55;
  margin-top: 9px;
}

.feedback-explanation,
.feedback-note {
  margin-top: 5px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--ink-soft);
}

.feedback-note {
  color: var(--ink-faint);
}

.feedback-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 12px;
}

.btn.small {
  padding: 6px 12px;
  font-size: 12px;
}

.duel-rule {
  margin-top: 14px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.all-out-panel,
.empty-duel {
  padding: 26px 28px;
}

.all-out-panel h2,
.empty-duel h2 {
  font-size: 27px;
  margin: 7px 0 8px;
}

.all-out-panel p,
.empty-duel p {
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-soft);
}

.all-out-actions {
  display: flex;
  gap: 9px;
  flex-wrap: wrap;
  margin-top: 15px;
}

@media (max-width: 900px) {
  .duel-layout {
    grid-template-columns: 1fr;
  }

  .pair-panel {
    position: static;
  }

  .pair-list {
    max-height: 300px;
  }
}

@media (max-width: 680px) {
  .duel-card {
    padding: 18px 16px;
  }

  .duel-card-head {
    flex-direction: column;
  }

  .duel-prompt {
    font-size: 24px;
  }

  .duel-options {
    grid-template-columns: 1fr;
  }

  .pair-title-words {
    font-size: 19px;
  }
}
</style>