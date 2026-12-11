<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { api, ApiError } from '@/api'
import { confirmDialog, toast } from '@/composables/useFeedback'
import type { AiQuota, GeneratedScenario, Lang } from '@shared/types'
import { EXAMPLE_SCENARIO } from '@/utils/scenarioExample'
import {
  deleteSavedScenario,
  listSavedScenarios,
  saveScenario,
  updateScenarioChecked,
  type SavedScenario
} from '@/utils/scenarioStore'
import { speakAtRate, stopSpeaking } from '@/utils/speech'

type ScenarioTab = 'dialogue' | 'keywords' | 'followups' | 'checklist'

interface TaskExample {
  task: string
  deadline: string
}

const route = useRoute()
const LANG_LABELS: Record<Lang, string> = { en: '英语', ja: '日语', ko: '韩语' }
const LOCALES: Record<Lang, string> = { en: 'en-US', ja: 'ja-JP', ko: 'ko-KR' }

const lang = ref<Lang>('en')
const task = ref('')
const deadline = ref('')
const generating = ref(false)
const error = ref('')
const scenario = ref<GeneratedScenario | null>(null)
const savedId = ref('')
const saved = ref<SavedScenario[]>([])
const quota = ref<AiQuota | null>(null)
const online = ref(typeof navigator !== 'undefined' ? navigator.onLine : true)
const activeTab = ref<ScenarioTab>('dialogue')
const checked = ref<number[]>([])
const hideMyLines = ref(false)
const revealedLines = ref<number[]>([])
const revealedFollowups = ref<number[]>([])
const playing = ref(false)
const timerRemaining = ref(300)
const timerRunning = ref(false)
const scenarioRef = ref<HTMLElement | null>(null)
let timerId: number | undefined
let playToken = 0

const TASK_EXAMPLES: TaskExample[] = [
  { task: '明天下午去药店买感冒药，说明嗓子痛、流鼻涕，问清用法和剂量。', deadline: '明天下午' },
  { task: '周五去手机店把套餐换成更便宜的，保留原号码。', deadline: '周五' },
  { task: '下周三和房东报修厨房漏水，约一个上门时间。', deadline: '下周三' },
  { task: '明天面试前用目标语言做一分钟自我介绍，并回答为什么想申请。', deadline: '明天上午' }
]

const langOptions = [
  { value: 'en' as const, label: '英语' },
  { value: 'ja' as const, label: '日语' },
  { value: 'ko' as const, label: '韩语' }
]

const quotaRemaining = computed(() => (quota.value ? Math.max(0, quota.value.limit - quota.value.used) : null))
const originLabel = computed(() => (scenario.value?.origin === 'example' ? '示例场景' : 'AI 生成'))
const languageLabel = computed(() => (scenario.value ? LANG_LABELS[scenario.value.lang] : ''))
const currentSaved = computed(() => saved.value.find((item) => item.id === savedId.value) ?? null)
const durationSeconds = computed(() => Math.max(60, (scenario.value?.duration_minutes ?? 5) * 60))
const timerLabel = computed(() => {
  const seconds = Math.max(0, timerRemaining.value)
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
})
const timerProgress = computed(() =>
  Math.min(100, Math.max(0, Math.round(((durationSeconds.value - timerRemaining.value) / durationSeconds.value) * 100)))
)
const phaseLabel = computed(() => {
  if (!scenario.value) return ''
  const ratio = timerRemaining.value / durationSeconds.value
  if (timerRemaining.value <= 0) return '上场清单'
  if (ratio > 0.6) return '剧本对话'
  if (ratio > 0.2) return '关键词'
  return '预测追问'
})
const timerButtonLabel = computed(() => {
  if (timerRunning.value) return '暂停'
  if (timerRemaining.value <= 0) return '重新开始'
  if (timerRemaining.value < durationSeconds.value) return '继续'
  return '开始 5 分钟演练'
})
const tabs = computed<Array<{ key: ScenarioTab; label: string; count: number }>>(() => {
  if (!scenario.value) return []
  return [
    { key: 'dialogue', label: '对话剧本', count: scenario.value.dialogue.length },
    { key: 'keywords', label: '关键词卡', count: scenario.value.keywords.length },
    { key: 'followups', label: '预测追问', count: scenario.value.followups.length },
    { key: 'checklist', label: '上场清单', count: scenario.value.checklist.length }
  ]
})
const checklistProgress = computed(() =>
  scenario.value?.checklist.length ? `${checked.value.length}/${scenario.value.checklist.length}` : '0/0'
)

function refreshSaved() {
  saved.value = listSavedScenarios()
}

async function loadQuota() {
  quota.value = await api.aiQuota().catch(() => null)
}

function resetViewState() {
  activeTab.value = 'dialogue'
  hideMyLines.value = false
  revealedLines.value = []
  revealedFollowups.value = []
  stopPlayback()
  resetTimer()
}

function applyScenario(next: GeneratedScenario, record?: SavedScenario | null) {
  error.value = ''
  scenario.value = next
  savedId.value = record?.id ?? ''
  checked.value = record?.checked ? [...record.checked] : []
  task.value = next.task
  deadline.value = next.deadline
  lang.value = next.lang
  resetViewState()
  void nextTick(() => {
    scenarioRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function openSaved(item: SavedScenario) {
  applyScenario(item, item)
}

function openExample() {
  const existing = listSavedScenarios().find(
    (item) => item.origin === 'example' && item.title === EXAMPLE_SCENARIO.title
  )
  if (existing) {
    openSaved(existing)
    toast.info('已打开本机保存的示例场景')
    return
  }
  const record = saveScenario(EXAMPLE_SCENARIO)
  refreshSaved()
  const persisted = saved.value.some((item) => item.id === record.id)
  if (!persisted) {
    scenario.value = EXAMPLE_SCENARIO
    savedId.value = ''
    checked.value = []
    task.value = EXAMPLE_SCENARIO.task
    deadline.value = EXAMPLE_SCENARIO.deadline
    lang.value = EXAMPLE_SCENARIO.lang
    resetViewState()
    toast.warning('示例已打开，但本机保存失败')
    return
  }
  openSaved(record)
  toast.success('示例场景已保存到本机')
}

async function generate() {
  if (generating.value) return
  if (!online.value) {
    toast.warning('当前处于离线状态，先打开已保存的场景')
    return
  }
  const trimmed = task.value.trim()
  if (trimmed.length < 2) {
    toast.warning('先用一句中文说清楚你明天要办什么事')
    return
  }
  generating.value = true
  error.value = ''
  try {
    const result = await api.generateScenario({ task: trimmed, deadline: deadline.value.trim(), lang: lang.value })
    const record = saveScenario(result.scenario)
    refreshSaved()
    const persisted = saved.value.some((item) => item.id === record.id)
    applyScenario(result.scenario, persisted ? record : null)
    quota.value = result.quota
    if (!persisted) toast.warning('场景已生成，但本机保存失败；刷新后可能丢失')
    else toast.success('场景已生成并保存到本机')
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.code === 42902) {
        error.value = '今日 AI 配额已用完。已保存的场景仍可打开；明天额度恢复后再生成。'
        void loadQuota()
      } else {
        error.value = err.message
      }
    } else {
      error.value = '场景生成失败，请稍后重试'
    }
  } finally {
    generating.value = false
  }
}

async function removeSaved(item: SavedScenario) {
  const ok = await confirmDialog({
    title: '删除场景',
    message: `删除「${item.title}」？本机保存的台词、关键词和清单会一起移除。`,
    confirmText: '删除',
    danger: true
  })
  if (!ok) return
  deleteSavedScenario(item.id)
  if (savedId.value === item.id) {
    scenario.value = null
    savedId.value = ''
    checked.value = []
    resetViewState()
  }
  refreshSaved()
  toast.success('场景已删除')
}

async function removeCurrent() {
  if (currentSaved.value) {
    await removeSaved(currentSaved.value)
    return
  }
  scenario.value = null
  savedId.value = ''
  checked.value = []
  resetViewState()
}

function useExampleTask(example: TaskExample) {
  task.value = example.task
  deadline.value = example.deadline
}

function toggleTimer() {
  if (!scenario.value) return
  if (timerRunning.value) {
    window.clearInterval(timerId)
    timerRunning.value = false
    return
  }
  if (timerRemaining.value <= 0) timerRemaining.value = durationSeconds.value
  timerRunning.value = true
  timerId = window.setInterval(() => {
    if (timerRemaining.value > 0) {
      timerRemaining.value -= 1
      if (timerRemaining.value === 0) {
        window.clearInterval(timerId)
        timerRunning.value = false
        activeTab.value = 'checklist'
        toast.info('5 分钟到，去看上场清单，再复述一遍关键句。')
      }
    }
  }, 1000)
}

function resetTimer() {
  window.clearInterval(timerId)
  timerRunning.value = false
  timerRemaining.value = durationSeconds.value
}

function toggleHideMyLines() {
  hideMyLines.value = !hideMyLines.value
  revealedLines.value = []
}

function isLineHidden(line: { is_user: boolean }, index: number): boolean {
  return hideMyLines.value && line.is_user && !revealedLines.value.includes(index)
}

function toggleLine(index: number) {
  revealedLines.value = revealedLines.value.includes(index)
    ? revealedLines.value.filter((item) => item !== index)
    : [...revealedLines.value, index]
}

function toggleFollowup(index: number) {
  revealedFollowups.value = revealedFollowups.value.includes(index)
    ? revealedFollowups.value.filter((item) => item !== index)
    : [...revealedFollowups.value, index]
}

function toggleCheck(index: number) {
  checked.value = checked.value.includes(index)
    ? checked.value.filter((item) => item !== index)
    : [...checked.value, index].sort((a, b) => a - b)
  if (savedId.value) {
    updateScenarioChecked(savedId.value, checked.value)
    saved.value = saved.value.map((item) =>
      item.id === savedId.value ? { ...item, checked: [...checked.value] } : item
    )
  }
}

function stopPlayback() {
  playToken += 1
  playing.value = false
  stopSpeaking()
}

function playText(text: string) {
  if (!scenario.value || !text) return
  stopPlayback()
  speakAtRate(text, scenario.value.lang, 0.9)
}

function playDialogue(onlyPartner: boolean) {
  if (!scenario.value) return
  if (!('speechSynthesis' in window)) {
    toast.warning('当前浏览器不支持语音合成')
    return
  }
  const lines = scenario.value.dialogue.filter((line) => !onlyPartner || !line.is_user)
  if (!lines.length) return
  stopPlayback()
  const token = ++playToken
  playing.value = true
  const locale = LOCALES[scenario.value.lang]
  const speakAt = (index: number) => {
    if (token !== playToken) return
    if (index >= lines.length) {
      playing.value = false
      return
    }
    const utterance = new SpeechSynthesisUtterance(lines[index].target)
    utterance.lang = locale
    utterance.rate = 0.9
    utterance.onend = () => window.setTimeout(() => speakAt(index + 1), 260)
    utterance.onerror = () => window.setTimeout(() => speakAt(index + 1), 180)
    window.speechSynthesis.speak(utterance)
  }
  speakAt(0)
}

function scenarioToText(): string {
  if (!scenario.value) return ''
  const value = scenario.value
  const lines = [
    value.title,
    value.summary,
    `语言：${LANG_LABELS[value.lang]} · 截止：${value.deadline || '未设置'} · ${value.duration_minutes} 分钟`,
    '',
    '【对话剧本】',
    ...value.dialogue.map((line) => {
      const role = line.is_user ? '你' : line.speaker
      return `${role}: ${line.target}\n  ${line.translation}${line.note ? `\n  提示：${line.note}` : ''}`
    }),
    '',
    '【关键词】',
    ...value.keywords.map((item) => `${item.term} = ${item.translation}\n  ${item.example}\n  ${item.example_zh}`),
    '',
    '【预测追问】',
    ...value.followups.map(
      (item) =>
        `${item.question}\n  ${item.question_zh}\n  建议回答：${item.suggested_answer}\n  ${item.suggested_answer_zh}`
    ),
    '',
    '【上场清单】',
    ...value.checklist.map((item, index) => `${checked.value.includes(index) ? '[x]' : '[ ]'} ${item}`)
  ]
  return lines.join('\n')
}

function checklistText(): string {
  if (!scenario.value) return ''
  return scenario.value.checklist
    .map((item, index) => `${checked.value.includes(index) ? '✓' : '□'} ${item}`)
    .join('\n')
}

async function copyChecklist() {
  if (!scenario.value) return
  const text = `${scenario.value.title}\n${checklistText()}`
  try {
    await navigator.clipboard.writeText(text)
    toast.success('上场清单已复制')
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    if (ok) toast.success('上场清单已复制')
    else toast.warning('复制失败，请手动选择清单文本')
  }
}

function downloadScenario() {
  if (!scenario.value) return
  const blob = new Blob([scenarioToText()], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${scenario.value.title.replace(/[\\/:*?"<>|]/g, '_')}.txt`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  toast.success('完整场景已下载，可离线查看')
}

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function updateOnline() {
  online.value = navigator.onLine
}

onMounted(() => {
  refreshSaved()
  void loadQuota()
  const id = typeof route.query.id === 'string' ? route.query.id : ''
  if (id) {
    const item = saved.value.find((entry) => entry.id === id)
    if (item) openSaved(item)
  }
  window.addEventListener('online', updateOnline)
  window.addEventListener('offline', updateOnline)
})

onBeforeUnmount(() => {
  window.clearInterval(timerId)
  window.removeEventListener('online', updateOnline)
  window.removeEventListener('offline', updateOnline)
  stopPlayback()
})
</script>

<template>
  <section class="scenario-page">
    <div class="page-head">
      <p class="eyebrow">真实任务场景</p>
      <h1 class="serif">把明天要办的事，提前用目标语言演一遍。</h1>
      <p class="sub">输入一句中文任务，生成 5 分钟对话、10 张关键词卡、3 个预测追问和一张上场清单。</p>
    </div>

    <div v-if="!online" class="offline-banner" role="alert">
      当前离线：生成需要联网；已保存的场景仍可打开，台词和清单也能离线查看。
    </div>

    <div class="generator-grid">
      <section v-reveal class="panel generator-panel">
        <div class="panel-head">
          <div>
            <span class="eyebrow">任务输入</span>
            <h2 class="serif">明天要办什么？</h2>
          </div>
          <span class="quota-chip" v-if="quota">今日 AI {{ quota.used }}/{{ quota.limit }} · 剩 {{ quotaRemaining }}</span>
        </div>

        <label class="field-label" for="scenario-task">用一句中文描述任务</label>
        <textarea
          id="scenario-task"
          v-model="task"
          class="task-input"
          rows="4"
          maxlength="240"
          placeholder="例：明天下午去药店买感冒药，说明嗓子痛、流鼻涕，问清用法和剂量。"
          :disabled="generating"
        />

        <div class="task-meta">
          <label class="field-label" for="scenario-deadline">截止时间（可选）</label>
          <input
            id="scenario-deadline"
            v-model="deadline"
            class="text-input deadline-input"
            maxlength="80"
            placeholder="明天下午 / 周五前 / 下周三"
            :disabled="generating"
          />
          <div class="lang-chips" role="group" aria-label="目标语言">
            <button
              v-for="item in langOptions"
              :key="item.value"
              type="button"
              class="chip"
              :class="{ active: lang === item.value }"
              :disabled="generating"
              @click="lang = item.value"
            >
              {{ item.label }}
            </button>
          </div>
        </div>

        <div class="example-row">
          <span class="example-label">试试：</span>
          <button
            v-for="example in TASK_EXAMPLES"
            :key="example.task"
            type="button"
            class="example-chip"
            :disabled="generating"
            @click="useExampleTask(example)"
          >
            {{ example.task.slice(0, 16) }}…
          </button>
        </div>

        <div class="generate-row">
          <button
            type="button"
            class="btn btn-primary generate-btn"
            :disabled="generating || !online || quotaRemaining === 0"
            @click="generate"
          >
            {{ generating ? '正在生成…' : '生成 5 分钟场景' }}
          </button>
          <button type="button" class="btn btn-ghost" :disabled="generating" @click="openExample">打开示例场景</button>
        </div>
        <p class="generate-note">
          每次生成消耗 1 次 AI 配额；成功后才计入，失败不扣。生成结果会自动保存到本机，离线可重新打开。
        </p>
        <p v-if="quotaRemaining === 0" class="quota-empty">今日配额已用完。已保存的场景仍可打开，明天再生成。</p>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      </section>

      <aside v-reveal="{ delay: 60 }" class="panel saved-panel">
        <div class="panel-head">
          <div>
            <span class="eyebrow">本机场景</span>
            <h2 class="serif">随时打开，离线也能看。</h2>
          </div>
          <span class="saved-count">{{ saved.length }}/12</span>
        </div>
        <div v-if="saved.length" class="saved-list">
          <article v-for="item in saved" :key="item.id" class="saved-item" :class="{ active: item.id === savedId }">
            <button type="button" class="saved-open" @click="openSaved(item)">
              <span class="saved-title">{{ item.title }}</span>
              <span class="saved-meta">
                {{ LANG_LABELS[item.lang] }} · {{ item.deadline || '无截止' }} · {{ formatDate(item.created_at) }}
              </span>
              <span class="saved-origin">{{ item.origin === 'example' ? '示例' : 'AI' }}</span>
            </button>
            <button type="button" class="saved-delete" aria-label="删除场景" @click="removeSaved(item)">×</button>
          </article>
        </div>
        <div v-else class="saved-empty">
          <p>还没有保存的场景。生成一个，或先打开示例。</p>
          <button type="button" class="btn btn-ghost" @click="openExample">打开示例场景</button>
        </div>
        <p class="saved-note">保存的是文字与清单，不包含 AI 生成服务；删除不可恢复。</p>
      </aside>
    </div>

    <section v-if="generating" class="panel generating-panel" aria-busy="true" aria-live="polite">
      <span class="spinner" aria-hidden="true" />
      <div>
        <span class="eyebrow">正在生成</span>
        <h2 class="serif">拆任务 → 写对话 → 选关键词 → 预测追问 → 上场清单</h2>
        <p>通常需要 10–40 秒。你已经保存的场景不会受影响。</p>
      </div>
    </section>

    <section v-else-if="scenario" ref="scenarioRef" class="panel scenario-view anim-rise">
      <div class="scenario-top">
        <div class="scenario-title-block">
          <div class="meta-line">
            <span class="eyebrow">{{ originLabel }}</span>
            <span class="meta-pill">{{ languageLabel }}</span>
            <span class="meta-pill">{{ scenario.duration_minutes }} 分钟</span>
            <span class="meta-pill">{{ scenario.deadline || '无截止' }}</span>
            <span v-if="savedId" class="saved-pill">已存本机</span>
          </div>
          <h2 class="serif">{{ scenario.title }}</h2>
          <p class="scenario-summary">{{ scenario.summary }}</p>
        </div>
        <div class="scenario-actions">
          <button type="button" class="btn btn-primary timer-button" @click="toggleTimer">{{ timerButtonLabel }}</button>
          <button type="button" class="btn btn-ghost" @click="resetTimer">重置</button>
          <button v-if="savedId" type="button" class="btn btn-ghost danger-text" @click="removeCurrent">删除</button>
        </div>
      </div>

      <div class="timer-strip">
        <span class="timer-label" aria-live="polite">{{ timerLabel }}</span>
        <div class="timer-track"><span :style="{ width: timerProgress + '%' }" /></div>
        <span class="timer-phase">{{ phaseLabel }}</span>
      </div>

      <div class="practice-toolbar">
        <button type="button" class="btn btn-ghost small" @click="toggleHideMyLines">
          {{ hideMyLines ? '显示我的台词' : '隐藏我的台词' }}
        </button>
        <button type="button" class="btn btn-ghost small" @click="playDialogue(true)">播放对方台词</button>
        <button type="button" class="btn btn-ghost small" @click="playDialogue(false)">播放全部台词</button>
        <button v-if="playing" type="button" class="btn btn-ghost small danger-text" @click="stopPlayback">停止朗读</button>
        <span class="toolbar-note">{{ hideMyLines ? '轮到你时先自己说，再点开对照。' : '想练主动表达，可以隐藏自己的台词。' }}</span>
      </div>

      <div class="tab-list" role="tablist" aria-label="场景内容">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          role="tab"
          :aria-selected="activeTab === tab.key"
          :class="{ active: activeTab === tab.key }"
          @click="activeTab = tab.key"
        >
          {{ tab.label }} <span>{{ tab.count }}</span>
        </button>
      </div>

      <div v-if="activeTab === 'dialogue'" class="tab-panel">
        <p class="panel-hint">先听对方怎么说，再轮到你说。每个角色都可以单独朗读。</p>
        <div class="dialogue-list">
          <article
            v-for="(line, index) in scenario.dialogue"
            :key="index"
            class="dialogue-line"
            :class="{ mine: line.is_user, hidden: isLineHidden(line, index) }"
          >
            <div class="line-head">
              <span class="speaker">{{ line.is_user ? '你' : line.speaker }}</span>
              <span class="line-role">{{ line.is_user ? scenario.user_role : scenario.partner_role }}</span>
              <span class="line-actions">
                <button type="button" class="line-play" @click="playText(line.target)">朗读</button>
                <RouterLink
                  v-if="scenario.lang === 'en'"
                  class="line-play"
                  :to="{ name: 'shadowing', query: { text: line.target } }"
                >去跟读</RouterLink>
              </span>
            </div>
            <p v-if="!isLineHidden(line, index)" class="line-target">{{ line.target }}</p>
            <button v-else type="button" class="line-reveal" @click="toggleLine(index)">轮到你说 · 点击显示台词</button>
            <p class="line-translation">{{ line.translation }}</p>
            <p v-if="line.note" class="line-note">提示：{{ line.note }}</p>
          </article>
        </div>
      </div>

      <div v-else-if="activeTab === 'keywords'" class="tab-panel">
        <div class="keyword-grid">
          <article v-for="(keyword, index) in scenario.keywords" :key="index" class="keyword-card">
            <span class="card-index">{{ index + 1 }}</span>
            <div class="keyword-head">
              <b>{{ keyword.term }}</b>
              <button type="button" class="mini-play" @click="playText(keyword.term)">读词</button>
            </div>
            <p class="keyword-translation">{{ keyword.translation }}</p>
            <p v-if="keyword.example" class="keyword-example">{{ keyword.example }}</p>
            <p v-if="keyword.example_zh" class="keyword-example-zh">{{ keyword.example_zh }}</p>
            <div class="keyword-actions">
              <button v-if="keyword.example" type="button" class="mini-play" @click="playText(keyword.example)">读例句</button>
              <RouterLink
                v-if="scenario.lang === 'en' && keyword.example"
                class="mini-play"
                :to="{ name: 'shadowing', query: { text: keyword.example } }"
              >去跟读</RouterLink>
            </div>
          </article>
        </div>
      </div>

      <div v-else-if="activeTab === 'followups'" class="tab-panel">
        <p class="panel-hint">把这三个追问练到不用想，现场就不容易被问住。</p>
        <div class="followup-grid">
          <article v-for="(item, index) in scenario.followups" :key="index" class="followup-card">
            <span class="card-index">追问 {{ index + 1 }}</span>
            <p class="followup-question">{{ item.question }}</p>
            <p class="followup-question-zh">{{ item.question_zh }}</p>
            <div class="followup-actions">
              <button type="button" class="mini-play" @click="playText(item.question)">朗读追问</button>
              <button type="button" class="mini-play" @click="toggleFollowup(index)">
                {{ revealedFollowups.includes(index) ? '收起回答' : '显示建议回答' }}
              </button>
            </div>
            <div v-if="revealedFollowups.includes(index)" class="followup-answer">
              <p>{{ item.suggested_answer }}</p>
              <p class="answer-zh">{{ item.suggested_answer_zh }}</p>
              <div class="followup-actions">
                <button type="button" class="mini-play" @click="playText(item.suggested_answer)">朗读回答</button>
                <RouterLink
                  v-if="scenario.lang === 'en' && item.suggested_answer"
                  class="mini-play"
                  :to="{ name: 'shadowing', query: { text: item.suggested_answer } }"
                >去跟读</RouterLink>
              </div>
            </div>
          </article>
        </div>
      </div>

      <div v-else class="tab-panel">
        <div class="checklist-head">
          <div>
            <span class="eyebrow">上场清单</span>
            <h3>出门前，按顺序过一遍。</h3>
            <p>{{ checklistProgress }} 已完成 · {{ scenario.deadline || '无截止' }}</p>
          </div>
          <div class="checklist-actions">
            <button type="button" class="btn btn-ghost small" @click="copyChecklist">复制清单</button>
            <button type="button" class="btn btn-ghost small" @click="downloadScenario">下载完整场景</button>
          </div>
        </div>
        <div class="checklist">
          <label v-for="(item, index) in scenario.checklist" :key="index" class="check-row">
            <input type="checkbox" :checked="checked.includes(index)" @change="toggleCheck(index)" />
            <span>{{ item }}</span>
          </label>
        </div>
        <p class="offline-note">
          清单和台词保存在本机；朗读使用设备语音包，离线是否可用取决于浏览器。AI 生成内容可能不准确，重要信息请自行核对。
        </p>
      </div>
    </section>

    <section v-else class="panel empty-scenario anim-rise">
      <span class="eyebrow">还没有场景</span>
      <h2 class="serif">先写一句你明天真的要办的事。</h2>
      <p>不用写得很完整，像给朋友发消息一样就行。生成后会自动拆成对话、关键词、追问和清单。</p>
      <button type="button" class="btn btn-ghost" @click="openExample">先看看示例场景</button>
    </section>
  </section>
</template>

<style scoped>
.scenario-page {
  max-width: 1120px;
  margin: 0 auto;
}

.offline-banner {
  margin-bottom: 14px;
  padding: 10px 14px;
  border: 1px solid var(--warning-line);
  background: var(--warning-soft);
  color: var(--amber-ink);
  border-radius: 10px;
  font-size: 12.5px;
}

.generator-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(280px, 0.75fr);
  gap: 16px;
  align-items: start;
}

.generator-panel,
.saved-panel,
.generating-panel,
.scenario-view,
.empty-scenario {
  padding: 22px 24px;
}

.panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.panel-head h2 {
  font-size: 23px;
  margin-top: 5px;
}

.quota-chip,
.saved-count {
  font-size: 11px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 3px 9px;
  white-space: nowrap;
}

.field-label {
  display: block;
  margin: 16px 0 7px;
  font-size: 12px;
  color: var(--ink-soft);
}

.task-input {
  width: 100%;
  min-height: 96px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--paper);
  color: var(--ink);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.7;
  padding: 11px 13px;
  resize: vertical;
}

.task-input:focus,
.deadline-input:focus {
  outline: none;
  border-color: var(--jade);
  box-shadow: var(--focus-shadow);
}

.task-meta {
  display: grid;
  grid-template-columns: minmax(130px, 0.7fr) minmax(180px, 1fr);
  gap: 10px 12px;
  align-items: end;
}

.task-meta .field-label {
  grid-column: 1 / -1;
  margin-bottom: -4px;
}

.deadline-input {
  max-width: none;
}

.lang-chips {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  padding-bottom: 1px;
}

.example-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 14px;
}

.example-label {
  font-size: 11.5px;
  color: var(--ink-faint);
}

.example-chip {
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  border-radius: 999px;
  padding: 4px 9px;
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
}

.example-chip:hover {
  border-color: var(--jade);
  color: var(--jade);
}

.generate-row {
  display: flex;
  gap: 9px;
  flex-wrap: wrap;
  margin-top: 18px;
}

.generate-btn {
  min-width: 160px;
}

.generate-note {
  margin-top: 9px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.quota-empty {
  margin-top: 6px;
  font-size: 12px;
  color: var(--amber-ink);
}

.form-error {
  margin-top: 10px;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--danger-line);
  background: var(--danger-soft);
  color: var(--danger-ink);
  font-size: 12px;
  line-height: 1.6;
}

.saved-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 14px;
}

.saved-item {
  display: flex;
  align-items: stretch;
  gap: 4px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--paper);
  overflow: hidden;
}

.saved-item.active {
  border-color: var(--jade-line);
  background: var(--jade-soft);
}

.saved-open {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--ink);
  text-align: left;
  padding: 10px 11px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-family: inherit;
}

.saved-title {
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.saved-meta {
  font-size: 10.5px;
  color: var(--ink-faint);
  line-height: 1.5;
}

.saved-origin {
  font-size: 10px;
  color: var(--jade-deep);
}

.saved-delete {
  border: none;
  background: transparent;
  color: var(--ink-faint);
  font-size: 18px;
  width: 30px;
  cursor: pointer;
}

.saved-delete:hover {
  color: var(--danger);
}

.saved-empty {
  margin-top: 12px;
  padding: 12px;
  border-radius: 10px;
  background: var(--surface-2);
  font-size: 12px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.saved-empty .btn {
  margin-top: 9px;
}

.saved-note {
  margin-top: 12px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.generating-panel {
  margin-top: 16px;
  display: flex;
  align-items: center;
  gap: 18px;
}

.spinner {
  width: 28px;
  height: 28px;
  border: 3px solid var(--jade-soft);
  border-top-color: var(--jade);
  border-radius: 50%;
  animation: spin 0.9s linear infinite;
  flex-shrink: 0;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.generating-panel h2 {
  font-size: 20px;
  margin: 5px 0;
}

.generating-panel p {
  font-size: 12px;
  color: var(--ink-soft);
}

.scenario-view {
  margin-top: 16px;
  scroll-margin-top: 80px;
}

.scenario-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.scenario-title-block {
  min-width: 0;
}

.meta-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.meta-pill,
.saved-pill {
  font-size: 10.5px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 2px 7px;
}

.saved-pill {
  color: var(--jade-deep);
  border-color: var(--jade-line);
  background: var(--jade-soft);
}

.scenario-title-block h2 {
  font-size: 32px;
  margin: 8px 0 7px;
}

.scenario-summary {
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-soft);
  max-width: 720px;
}

.scenario-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
  flex-shrink: 0;
}

.timer-button {
  min-width: 128px;
}

.danger-text {
  color: var(--danger);
}

.timer-strip {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 16px;
  padding: 10px 12px;
  background: var(--surface-2);
  border-radius: 10px;
}

.timer-label {
  font-family: var(--serif);
  font-size: 22px;
  font-variant-numeric: tabular-nums;
  color: var(--jade-deep);
  min-width: 58px;
}

.timer-track {
  flex: 1;
  height: 7px;
  border-radius: 999px;
  background: var(--surface);
  overflow: hidden;
}

.timer-track span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--jade), var(--jade-mid));
  border-radius: 999px;
  transition: width 0.3s linear;
}

.timer-phase {
  font-size: 11px;
  color: var(--ink-faint);
  white-space: nowrap;
}

.practice-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 12px;
}

.toolbar-note {
  margin-left: auto;
  font-size: 11px;
  color: var(--ink-faint);
}

.tab-list {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  margin-top: 16px;
  border-bottom: 1px solid var(--line);
}

.tab-list button {
  border: none;
  background: none;
  color: var(--ink-soft);
  font-family: inherit;
  font-size: 13px;
  padding: 9px 12px;
  cursor: pointer;
  border-bottom: 2px solid transparent;
}

.tab-list button span {
  font-size: 10px;
  color: var(--ink-faint);
}

.tab-list button.active {
  color: var(--jade-deep);
  border-bottom-color: var(--jade);
  font-weight: 600;
}

.tab-panel {
  padding-top: 15px;
}

.panel-hint {
  font-size: 12px;
  color: var(--ink-faint);
  margin-bottom: 11px;
}

.dialogue-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.dialogue-line {
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--paper);
}

.dialogue-line.mine {
  border-left: 3px solid var(--jade);
}

.dialogue-line.hidden {
  background: var(--surface-2);
}

.line-head {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.speaker {
  font-size: 12.5px;
  font-weight: 600;
}

.line-role {
  font-size: 10.5px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 1px 6px;
}

.line-actions {
  margin-left: auto;
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.line-play,
.mini-play {
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--jade-deep);
  border-radius: 6px;
  padding: 2px 7px;
  font-family: inherit;
  font-size: 10.5px;
  text-decoration: none;
  cursor: pointer;
}

.line-play:hover,
.mini-play:hover {
  border-color: var(--jade);
}

.line-target {
  font-size: 15px;
  line-height: 1.65;
  margin-top: 7px;
}

.line-translation,
.line-note {
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-soft);
  margin-top: 4px;
}

.line-note {
  color: var(--ink-faint);
}

.line-reveal {
  width: 100%;
  margin-top: 8px;
  border: 1px dashed var(--jade-line);
  background: var(--jade-soft);
  color: var(--jade-deep);
  border-radius: 8px;
  padding: 10px;
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
}

.keyword-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.keyword-card {
  position: relative;
  padding: 13px 14px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--paper);
}

.card-index {
  font-size: 10px;
  color: var(--ink-faint);
  letter-spacing: 0.08em;
}

.keyword-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  margin-top: 3px;
}

.keyword-head b {
  font-size: 15px;
  line-height: 1.4;
}

.keyword-translation {
  margin-top: 4px;
  font-size: 12px;
  color: var(--ink-soft);
}

.keyword-example {
  margin-top: 8px;
  font-size: 12.5px;
  line-height: 1.6;
}

.keyword-example-zh {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--ink-faint);
}

.keyword-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 8px;
}

.followup-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.followup-card {
  padding: 13px 14px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--paper);
}

.followup-question {
  margin-top: 7px;
  font-size: 14px;
  line-height: 1.55;
}

.followup-question-zh {
  margin-top: 3px;
  font-size: 11.5px;
  color: var(--ink-faint);
}

.followup-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 9px;
}

.followup-answer {
  margin-top: 10px;
  padding: 9px 10px;
  border-radius: 8px;
  background: var(--jade-soft);
  font-size: 12.5px;
  line-height: 1.6;
}

.answer-zh {
  margin-top: 3px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.checklist-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.checklist-head h3 {
  margin-top: 5px;
  font-family: var(--serif);
  font-size: 21px;
}

.checklist-head p {
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--ink-faint);
}

.checklist-actions {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
}

.checklist {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 14px;
}

.check-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--paper);
  font-size: 13px;
  line-height: 1.6;
  cursor: pointer;
}

.check-row input {
  margin-top: 4px;
  accent-color: var(--jade);
}

.offline-note {
  margin-top: 13px;
  font-size: 11px;
  line-height: 1.65;
  color: var(--ink-faint);
}

.empty-scenario {
  margin-top: 16px;
}

.empty-scenario h2 {
  font-size: 27px;
  margin: 7px 0 8px;
}

.empty-scenario p {
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-soft);
  max-width: 640px;
}

.empty-scenario .btn {
  margin-top: 14px;
}

.btn.small {
  padding: 6px 12px;
  font-size: 12px;
}

@media (max-width: 900px) {
  .generator-grid {
    grid-template-columns: 1fr;
  }

  .followup-grid {
    grid-template-columns: 1fr;
  }

  .scenario-top {
    flex-direction: column;
  }

  .scenario-actions {
    justify-content: flex-start;
  }

  .toolbar-note {
    margin-left: 0;
    width: 100%;
  }
}

@media (max-width: 680px) {
  .generator-panel,
  .saved-panel,
  .generating-panel,
  .scenario-view,
  .empty-scenario {
    padding: 18px 16px;
  }

  .panel-head h2,
  .scenario-title-block h2 {
    font-size: 23px;
  }

  .task-meta {
    grid-template-columns: 1fr;
  }

  .keyword-grid {
    grid-template-columns: 1fr;
  }

  .scenario-title-block h2 {
    font-size: 25px;
  }

  .timer-strip {
    flex-wrap: wrap;
  }

  .timer-phase {
    margin-left: auto;
  }

  .generating-panel {
    align-items: flex-start;
  }
}
</style>