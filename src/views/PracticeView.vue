<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, ApiError } from '@/api'
import { toast } from '@/composables/useFeedback'
import type { PracticeAnswerResult, PracticeMistake, PracticeQuestion } from '@shared/types'
import LangBadge from '@/components/LangBadge.vue'
import IpaText from '@/components/IpaText.vue'
import { formatIpa, ipaKey, lookupIpa, lookupIpaMany, type IpaEntry } from '@/utils/ipa'
import { gradeTier, gradeTierLabel } from '@/utils/grading'

const route = useRoute()
const router = useRouter()

const queryLang = typeof route.query.lang === 'string' ? route.query.lang : ''
const queryType = typeof route.query.type === 'string' ? route.query.type : ''
const tab = ref<'practice' | 'mistakes'>('practice')
const lang = ref(['en', 'ja', 'ko'].includes(queryLang) ? queryLang : 'all')
const type = ref(['choice', 'fill', 'translate'].includes(queryType) ? queryType : 'all')
const questions = ref<PracticeQuestion[]>([])
const index = ref(0)
const selected = ref('')
const typed = ref('')
const result = ref<PracticeAnswerResult | null>(null)
const loading = ref(true)
const submitting = ref(false)
const error = ref('')
const resultPanel = ref<HTMLElement | null>(null)
let loadSeq = 0

const mistakes = ref<PracticeMistake[]>([])
const mistakesLoading = ref(false)
const mistakesError = ref('')
const masteredFilter = ref('0')
const mistakeType = ref('all')
const mistakeTarget = ref('all')
const optionIpa = ref<Record<string, IpaEntry>>({})
const resultIpa = ref<IpaEntry | null>(null)

function parsePositiveId(value: unknown): number | null {
  const id = typeof value === 'string' ? Number(value) : NaN
  return Number.isInteger(id) && id > 0 ? id : null
}

const grammarFilter = ref<number | null>(parsePositiveId(route.query.grammar_id))
const wordFilter = ref<number | null>(parsePositiveId(route.query.word_id))
const focusLabel = ref(typeof route.query.label === 'string' ? route.query.label : '')
const hasFocus = computed(() => Boolean(grammarFilter.value || wordFilter.value))
const current = computed(() => questions.value[index.value] ?? null)
const focusTitle = computed(
  () =>
    focusLabel.value ||
    current.value?.target_label ||
    (grammarFilter.value ? `语法 #${grammarFilter.value}` : wordFilter.value ? `词汇 #${wordFilter.value}` : '')
)
const canDrill = computed(() => Boolean(current.value?.grammar_id || current.value?.word_id))
const progress = computed(() =>
  questions.value.length ? `${Math.min(index.value + 1, questions.value.length)} / ${questions.value.length}` : '0 / 0'
)

const resultTier = computed(() => gradeTier(result.value?.is_correct ?? false, result.value?.score))
const resultLabel = computed(() => gradeTierLabel(resultTier.value))
const showScore = computed(() => {
  const score = result.value?.score
  return typeof score === 'number' && score > 0 && score < 100
})

const langOptions = [
  { value: 'all', label: '全部' },
  { value: 'en', label: '英语' },
  { value: 'ja', label: '日语' },
  { value: 'ko', label: '韩语 · Beta' }
]
const typeOptions = [
  { value: 'all', label: '全部题型' },
  { value: 'choice', label: '选择题' },
  { value: 'fill', label: '填空题' },
  { value: 'translate', label: '翻译题' }
]
const typeLabels: Record<string, string> = { choice: '选择题', fill: '填空题', translate: '翻译题' }

const mistakeTypeOptions = computed(() => {
  const counts = new Map<string, number>()
  for (const item of mistakes.value) counts.set(item.type, (counts.get(item.type) ?? 0) + 1)
  return [
    { value: 'all', label: `全部题型 (${mistakes.value.length})` },
    ...(['choice', 'fill', 'translate'] as const)
      .filter((item) => counts.has(item))
      .map((item) => ({ value: item, label: `${typeLabels[item]} (${counts.get(item)})` }))
  ]
})

const mistakeTargetOptions = computed(() => {
  const counts = new Map<string, number>()
  for (const item of mistakes.value) {
    if (item.target_label) counts.set(item.target_label, (counts.get(item.target_label) ?? 0) + 1)
  }
  return Array.from(counts, ([label, count]) => ({ label, count })).sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh')
  )
})

const filteredMistakes = computed(() =>
  mistakes.value.filter((item) => {
    if (mistakeType.value !== 'all' && item.type !== mistakeType.value) return false
    if (mistakeTarget.value !== 'all' && item.target_label !== mistakeTarget.value) return false
    return true
  })
)

const mistakeSummary = computed(() => {
  const active = filteredMistakes.value.filter((item) => !item.mastered).length
  return `显示 ${filteredMistakes.value.length} 题 · 未掌握 ${active} 题`
})

async function loadQuestions() {
  const current = ++loadSeq
  loading.value = true
  error.value = ''
  index.value = 0
  selected.value = ''
  typed.value = ''
  result.value = null
  resultIpa.value = null
  try {
    const data = await api.practiceQuestions({
      lang: lang.value,
      type: type.value,
      grammar_id: grammarFilter.value ?? undefined,
      word_id: wordFilter.value ?? undefined,
      limit: 20
    })
    if (current !== loadSeq) return
    questions.value = data
  } catch (err) {
    if (current !== loadSeq) return
    error.value = err instanceof ApiError ? err.message : '题库加载失败'
  } finally {
    if (current === loadSeq) loading.value = false
  }
}

async function loadResultIpa(answer: string) {
  resultIpa.value = null
  if (!current.value || current.value.lang !== 'en' || !answer) return
  const questionId = current.value.id
  const entry = await lookupIpa(answer)
  if (current.value?.id === questionId && result.value?.correct_answer === answer) {
    resultIpa.value = entry
  }
}

async function replayMistake(item: PracticeMistake) {
  try {
    const question = await api.practiceQuestion(item.question_id)
    tab.value = 'practice'
    questions.value = [question]
    index.value = 0
    selected.value = ''
    typed.value = ''
    result.value = null
    error.value = ''
    resultIpa.value = null
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '题目加载失败')
  }
}

function clearFocusFilter() {
  if (route.query.grammar_id || route.query.word_id || route.query.label) {
    const nextQuery = { ...route.query }
    delete nextQuery.grammar_id
    delete nextQuery.word_id
    delete nextQuery.label
    router.replace({ name: 'practice', query: nextQuery })
  } else {
    grammarFilter.value = null
    wordFilter.value = null
    focusLabel.value = ''
    loadQuestions()
  }
}

function drillTarget(source: {
  lang: string
  type: string
  target_label: string
  grammar_id?: number | null
  word_id?: number | null
}) {
  const query: Record<string, string> = { lang: source.lang, type: source.type }
  if (source.target_label) query.label = source.target_label
  if (source.grammar_id) query.grammar_id = String(source.grammar_id)
  else if (source.word_id) query.word_id = String(source.word_id)
  tab.value = 'practice'
  const location = { name: 'practice', query }
  const target = router.resolve(location)
  if (target.fullPath === route.fullPath) {
    void loadQuestions()
    return
  }
  void router.push(location)
}

function drillMistake(item: PracticeMistake) {
  drillTarget(item)
}

function drillCurrent() {
  if (current.value) drillTarget(current.value)
}

async function submit() {
  if (!current.value || submitting.value) return
  const answer = current.value.type === 'choice' ? selected.value : typed.value
  if (!answer.trim()) {
    toast.warning('先作答再提交')
    return
  }
  const question = current.value
  submitting.value = true
  try {
    const res = await api.answerPractice(question.id, answer)
    if (current.value?.id !== question.id) return
    result.value = res
    void loadResultIpa(res.correct_answer)
    if (!res.persisted) {
      toast.warning('批改完成，但今日数据库写入额度已用完，本题未记入错题本')
    }
    await nextTick()
    resultPanel.value?.focus()
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '提交失败')
  } finally {
    submitting.value = false
  }
}

function next() {
  if (index.value < questions.value.length - 1) {
    index.value += 1
    selected.value = ''
    typed.value = ''
    result.value = null
    resultIpa.value = null
    return
  }
  loadQuestions()
}

function masteryHint(item: PracticeMistake): string {
  if (item.mastered) return '已掌握：连续两次答对'
  if (item.last_correct) return '再连续答对 1 次即掌握'
  return '连续答对 2 次才算掌握'
}

function isRecentWrong(item: PracticeMistake): boolean {
  if (item.mastered || item.last_correct || !item.last_at) return false
  const time = new Date(item.last_at).getTime()
  return Number.isFinite(time) && Date.now() - time <= 7 * 24 * 60 * 60 * 1000
}

function formatShortDate(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

function onKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, select, button, a')) return
  if (tab.value !== 'practice' || !current.value) return
  if (!result.value && current.value.type === 'choice') {
    const optionIndex = Number(event.key) - 1
    if (Number.isInteger(optionIndex) && optionIndex >= 0 && optionIndex < current.value.options.length) {
      selected.value = current.value.options[optionIndex]
      event.preventDefault()
      return
    }
  }
  if (event.key === 'Enter') {
    if (result.value) {
      event.preventDefault()
      next()
      return
    }
    const answer = current.value.type === 'choice' ? selected.value : typed.value
    if (answer.trim()) {
      event.preventDefault()
      submit()
    }
  }
}

async function loadMistakes() {
  mistakesLoading.value = true
  mistakesError.value = ''
  try {
    const data = await api.practiceMistakes({ lang: lang.value, mastered: masteredFilter.value })
    mistakes.value = data.items
  } catch (err) {
    mistakesError.value = err instanceof ApiError ? err.message : '错题本加载失败'
  } finally {
    mistakesLoading.value = false
  }
}

function switchTab(value: 'practice' | 'mistakes') {
  tab.value = value
  if (value === 'mistakes') loadMistakes()
}

function selectLang(value: string) {
  if (lang.value === value) return
  lang.value = value
  if (tab.value === 'practice') loadQuestions()
  else loadMistakes()
}

function selectType(value: string) {
  if (type.value === value) return
  type.value = value
  if (tab.value === 'practice') loadQuestions()
}

function optionClass(option: string): Record<string, boolean> {
  if (!result.value) return { selected: selected.value === option }
  return {
    correct: option === result.value.correct_answer,
    wrong: selected.value === option && option !== result.value.correct_answer
  }
}

function entryFor(option: string): IpaEntry | null {
  return optionIpa.value[ipaKey(option)] ?? null
}

function tipText(option: string): string {
  return formatIpa(entryFor(option))
}

watch(
  () => current.value?.id,
  async (id) => {
    optionIpa.value = {}
    const question = current.value
    if (!id || !question || question.lang !== 'en' || question.type !== 'choice') return
    const found = await lookupIpaMany(question.options)
    if (current.value?.id !== id) return
    optionIpa.value = Object.fromEntries(found)
  },
  { immediate: true }
)

watch(masteredFilter, () => {
  if (tab.value === 'mistakes') loadMistakes()
})

watch(
  () => [route.query.lang, route.query.type, route.query.grammar_id, route.query.word_id, route.query.label],
  () => {
    const nextLang = typeof route.query.lang === 'string' ? route.query.lang : ''
    const nextType = typeof route.query.type === 'string' ? route.query.type : ''
    if (['en', 'ja', 'ko'].includes(nextLang)) lang.value = nextLang
    if (['choice', 'fill', 'translate'].includes(nextType)) type.value = nextType
    grammarFilter.value = parsePositiveId(route.query.grammar_id)
    wordFilter.value = parsePositiveId(route.query.word_id)
    focusLabel.value = typeof route.query.label === 'string' ? route.query.label : ''
    if (tab.value === 'practice') loadQuestions()
  }
)

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  loadQuestions()
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <section class="practice-page">
    <div class="page-head">
      <p class="eyebrow">练习</p>
      <h1 class="serif">把看懂，变成做对。</h1>
      <p class="sub">词汇选择、填空与翻译练习；答错自动进入错题本，关联生词自动建卡。</p>
    </div>

    <div class="mode-tabs">
      <button :class="{ active: tab === 'practice' }" @click="switchTab('practice')">练习</button>
      <button :class="{ active: tab === 'mistakes' }" @click="switchTab('mistakes')">错题本</button>
    </div>

    <div class="toolbar">
      <div class="chips">
        <button
          v-for="item in langOptions"
          :key="item.value"
          :class="['chip', { active: lang === item.value }]"
          @click="selectLang(item.value)"
        >
          {{ item.label }}
        </button>
      </div>
      <div v-if="tab === 'practice'" class="chips">
        <button
          v-for="item in typeOptions"
          :key="item.value"
          :class="['chip', { active: type === item.value }]"
          @click="selectType(item.value)"
        >
          {{ item.label }}
        </button>
      </div>
      <template v-else>
        <select v-model="masteredFilter" class="select-input" aria-label="错题掌握状态">
          <option value="0">未掌握</option>
          <option value="1">已掌握</option>
          <option value="all">全部</option>
        </select>
        <select v-model="mistakeType" class="select-input" aria-label="错题题型筛选">
          <option v-for="item in mistakeTypeOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>
        <select v-model="mistakeTarget" class="select-input" aria-label="错题知识点筛选">
          <option value="all">全部知识点</option>
          <option v-for="item in mistakeTargetOptions" :key="item.label" :value="item.label">
            {{ item.label }} ({{ item.count }})
          </option>
        </select>
      </template>
      <span class="toolbar-spacer" />
      <button v-if="tab === 'practice'" class="btn btn-ghost" @click="loadQuestions">换一批题</button>
    </div>

    <div v-if="tab === 'practice' && hasFocus" class="grammar-filter">
      <span>当前聚焦：{{ focusTitle }}</span>
      <button class="chip chip-sm" @click="clearFocusFilter">清除</button>
    </div>

    <template v-if="tab === 'practice'">
      <div v-if="loading" class="panel state-panel">正在加载题目…</div>
      <div v-else-if="error" class="panel state-panel error">
        {{ error }}
        <button class="btn btn-ghost retry" @click="loadQuestions">重试</button>
      </div>
      <div v-else-if="!current" class="empty-state">
        <h3>没有匹配的题目</h3>
        <p>调整语种或题型后重试。</p>
      </div>
      <template v-else>
        <div v-reveal class="panel question-panel">
          <div class="question-head">
            <LangBadge :lang="current.lang" />
            <span class="level-chip">{{ typeLabels[current.type] }}</span>
            <span v-if="current.target_label" class="muted">{{ current.target_label }}</span>
            <span class="progress">{{ progress }}</span>
          </div>
          <h2 class="prompt">{{ current.prompt }}</h2>
          <p v-if="current.type === 'choice' && !result" class="key-hint">按 1–4 选择，Enter 提交。</p>

          <div v-if="current.type === 'choice'" class="options">
            <div v-for="(option, optionIndex) in current.options" :key="option" class="option-wrap">
              <button
                class="option"
                :class="optionClass(option)"
                :disabled="Boolean(result)"
                :aria-describedby="entryFor(option) ? `ipa-${current.id}-${optionIndex}` : undefined"
                @click="selected = option"
              >
                <span class="option-line">
                  <span class="option-key" aria-hidden="true">{{ optionIndex + 1 }}</span>
                  <span>{{ option }}</span>
                </span>
                <span v-if="entryFor(option)" class="option-ipa" aria-hidden="true">{{ tipText(option) }}</span>
              </button>
              <span
                v-if="entryFor(option)"
                :id="`ipa-${current.id}-${optionIndex}`"
                class="option-tip"
                role="tooltip"
              >{{ tipText(option) }}</span>
            </div>
          </div>
          <input
            v-else-if="current.type === 'fill'"
            v-model="typed"
            class="text-input answer-input"
            placeholder="输入答案"
            :disabled="Boolean(result)"
            @keydown.enter="submit"
          />
          <textarea
            v-else
            v-model="typed"
            class="answer-textarea"
            placeholder="写下你的翻译…"
            :disabled="Boolean(result)"
          />

          <div v-if="!result" class="actions">
            <button class="btn btn-primary" :disabled="submitting" @click="submit">
              {{ submitting ? '提交中…' : '提交答案' }}
            </button>
          </div>
        </div>

        <div
          v-if="result"
          ref="resultPanel"
          class="panel result-panel anim-rise"
          :class="resultTier"
          tabindex="-1"
          role="status"
          aria-live="polite"
        >
          <div class="result-head">
            <strong>{{ resultLabel }}</strong>
            <span v-if="showScore" class="score-chip">{{ result.score }} 分</span>
            <span class="level-chip">{{ result.grading }}</span>
          </div>
          <p v-if="current.target_label" class="result-target">关联知识点：{{ current.target_label }}</p>
          <p v-if="resultTier !== 'correct'" class="correct-answer">正确答案：{{ result.correct_answer }}</p>
          <div v-if="resultIpa" class="result-ipa">
            <IpaText :entry="resultIpa" :word="result.correct_answer" show-speakers />
          </div>
          <p class="feedback">{{ result.ai_feedback }}</p>
          <p class="explanation">{{ result.explanation }}</p>
          <p v-if="!result.is_correct" class="mastery-note">掌握条件：连续答对 2 次；建议 3 天后再做一次同类题。</p>
          <div class="result-tags">
            <span v-if="result.mistake_added" class="exam-tag">已加入错题本</span>
            <span v-if="result.card_created" class="exam-tag">已自动创建复习卡</span>
            <span v-if="!result.persisted" class="exam-tag saved-warning">本题结果未保存</span>
          </div>
          <div class="actions">
            <button v-if="canDrill" class="btn btn-ghost" @click="drillCurrent">再练同类</button>
            <button class="btn btn-primary" @click="next">下一题</button>
          </div>
        </div>
      </template>
    </template>

    <template v-else>
      <div v-if="mistakesLoading" class="panel state-panel">正在加载错题本…</div>
      <div v-else-if="mistakesError" class="panel state-panel error">
        {{ mistakesError }}
        <button class="btn btn-ghost retry" @click="loadMistakes">重试</button>
      </div>
      <div v-else-if="!mistakes.length" class="empty-state">
        <h3>错题本是空的</h3>
        <p>答错的题目会出现在这里；连续答对两次后标记为已掌握。</p>
      </div>
      <div v-else-if="!filteredMistakes.length" class="empty-state">
        <h3>没有符合筛选的错题</h3>
        <p>调整题型或知识点筛选后再看。</p>
      </div>
      <div v-else class="mistake-list">
        <p class="mistake-summary">{{ mistakeSummary }}</p>
        <article
          v-for="(item, index) in filteredMistakes"
          :key="item.question_id"
          v-reveal="{ delay: Math.min(index, 6) * 35 }"
          class="panel mistake-card"
        >
          <div class="mistake-head">
            <LangBadge :lang="item.lang" />
            <span class="level-chip">{{ typeLabels[item.type] }}</span>
            <span class="muted">{{ item.target_label || '未标注知识点' }}</span>
            <span v-if="isRecentWrong(item)" class="recent-chip">近 7 天重犯</span>
            <span class="mistake-state" :class="{ mastered: item.mastered }">{{ item.mastered ? '已掌握' : '未掌握' }}</span>
          </div>
          <p class="mistake-prompt">{{ item.prompt }}</p>
          <p class="muted">
            上次作答：{{ item.last_answer || '（空）' }} · 累计答错 {{ item.wrong_count }} 次
            <span v-if="item.last_at"> · 最近 {{ formatShortDate(item.last_at) }}</span>
          </p>
          <p class="mastery-progress">{{ masteryHint(item) }}</p>
          <p v-if="!item.mastered" class="explanation">{{ item.explanation }}</p>
          <div class="mistake-actions">
            <button class="mistake-retry" @click="replayMistake(item)">重练</button>
            <button v-if="item.grammar_id || item.word_id" class="mistake-retry" @click="drillMistake(item)">练同类</button>
          </div>
        </article>
      </div>
    </template>
  </section>
</template>

<style scoped>
.practice-page {
  max-width: 900px;
  margin: 0 auto;
}

.mode-tabs {
  display: inline-flex;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 4px;
  gap: 2px;
  margin-bottom: 16px;
}

.mode-tabs button {
  border: none;
  background: none;
  padding: 7px 18px;
  border-radius: 999px;
  font-size: 13px;
  color: var(--ink-soft);
  cursor: pointer;
}

.mode-tabs button.active {
  background: var(--jade);
  color: var(--on-jade);
  font-weight: 500;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 18px;
}

.grammar-filter {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
  padding: 7px 10px 7px 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 12.5px;
}

.result-ipa {
  margin-top: 8px;
}

.mistake-retry {
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  border-radius: 8px;
  padding: 5px 12px;
  font-size: 12px;
  cursor: pointer;
}

.mistake-retry:hover {
  border-color: var(--jade);
  color: var(--jade);
}

.toolbar-spacer {
  flex: 1;
}

.retry {
  margin-top: 12px;
  padding: 6px 14px;
  font-size: 13px;
}

.question-panel {
  padding: 24px 26px;
}

.question-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.progress {
  margin-left: auto;
  font-size: 12px;
  color: var(--ink-faint);
}

.prompt {
  font-family: var(--serif);
  font-size: 24px;
  line-height: 1.6;
  margin: 18px 0 20px;
  font-weight: 500;
}

.key-hint {
  margin: -10px 0 14px;
  font-size: 12px;
  color: var(--ink-faint);
}

.options {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.option-wrap {
  position: relative;
  display: flex;
}

.option {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: left;
  padding: 13px 16px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 15px;
  cursor: pointer;
  transition: all 0.16s ease;
}

.option-line {
  display: flex;
  align-items: center;
  gap: 9px;
}

.option-key {
  width: 20px;
  height: 20px;
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--ink-faint);
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.option.selected .option-key,
.option.correct .option-key {
  background: var(--jade-soft);
  color: var(--jade-deep);
}

.option.wrong .option-key {
  background: var(--danger-soft);
  color: var(--danger-ink);
}

.option-ipa {
  display: none;
  font-size: 11.5px;
  font-weight: 400;
  color: var(--ink-faint);
}

.option-tip {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 8px);
  z-index: 30;
  max-width: min(340px, 80vw);
  padding: 5px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.5;
  text-align: center;
  box-shadow: var(--shadow-soft);
  opacity: 0;
  visibility: hidden;
  transform: translateX(-50%) translateY(2px);
  transition: opacity 0.15s ease, transform 0.15s ease;
  pointer-events: none;
}

.option-wrap:hover .option-tip,
.option-wrap:focus-within .option-tip {
  opacity: 1;
  visibility: visible;
  transform: translateX(-50%) translateY(0);
}

@media (hover: none) {
  .option-tip {
    display: none;
  }

  .option-ipa {
    display: block;
  }
}

.option:hover {
  border-color: var(--jade);
}

.option:active:not(:disabled) {
  transform: scale(0.99);
}

.option.selected {
  border-color: var(--jade);
  background: var(--jade-soft);
  color: var(--jade-deep);
}

.option.correct {
  border-color: var(--jade);
  background: var(--jade-soft);
  color: var(--jade-deep);
}

.option.wrong {
  border-color: var(--danger-line);
  background: var(--danger-soft);
  color: var(--danger-ink);
}

.option:disabled {
  cursor: default;
}

.answer-input {
  max-width: 420px;
}

.answer-textarea {
  width: 100%;
  min-height: 110px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--paper);
  color: var(--ink);
  font-family: inherit;
  font-size: 15px;
  line-height: 1.7;
  padding: 12px 14px;
  resize: vertical;
}

.answer-textarea:focus {
  outline: none;
  border-color: var(--jade);
  box-shadow: var(--focus-shadow);
}

.actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 18px;
}

.result-panel {
  margin-top: 14px;
  padding: 20px 24px;
  border-left: 4px solid var(--jade);
}

.result-panel.wrong {
  border-left-color: var(--danger);
}

.result-panel.partial {
  border-left-color: var(--amber);
}

.score-chip {
  background: var(--amber-soft);
  color: var(--amber-ink);
  border-radius: 999px;
  padding: 1px 9px;
  font-size: 11.5px;
}

.result-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.correct-answer {
  font-size: 14px;
  color: var(--danger);
  margin-bottom: 6px;
}

.result-target {
  font-size: 12px;
  color: var(--ink-faint);
  margin-bottom: 8px;
}

.mastery-note {
  margin-top: 8px;
  font-size: 12px;
  color: var(--amber-ink);
  line-height: 1.6;
}

.feedback {
  font-size: 14px;
  line-height: 1.7;
  margin-bottom: 6px;
}

.explanation {
  font-size: 13px;
  color: var(--ink-soft);
  line-height: 1.7;
}

.result-tags {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 10px;
}

.saved-warning {
  background: var(--amber-soft);
  color: var(--note-ink);
}

.mistake-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.mistake-summary {
  font-size: 12px;
  color: var(--ink-faint);
}

.mistake-card {
  padding: 18px 20px;
}

.mistake-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.mistake-state {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--danger);
}

.mistake-state.mastered {
  color: var(--jade);
}

.recent-chip {
  font-size: 11px;
  color: var(--danger-ink);
  background: var(--danger-soft);
  border-radius: 999px;
  padding: 1px 8px;
}

.mistake-prompt {
  font-family: var(--serif);
  font-size: 17px;
  line-height: 1.6;
  margin: 10px 0 6px;
}

.mastery-progress {
  margin-top: 6px;
  font-size: 12px;
  color: var(--jade-deep);
}

.mistake-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}

@media (max-width: 680px) {
  .options {
    grid-template-columns: 1fr;
  }

  .prompt {
    font-size: 20px;
  }
}
</style>
