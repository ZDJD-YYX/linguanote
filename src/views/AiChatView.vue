<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api, ApiError } from '@/api'
import { toast } from '@/composables/useFeedback'
import type { AiChatMessage, AiQuota } from '@shared/types'

const route = useRoute()
const queryLang = route.query.lang
const queryScene = route.query.scene
const lang = ref<'en' | 'ja' | 'ko'>(queryLang === 'ja' || queryLang === 'ko' ? queryLang : 'en')
const scene = ref(
  typeof queryScene === 'string' && ['restaurant', 'interview', 'travel', 'daily'].includes(queryScene)
    ? queryScene
    : 'restaurant'
)
type HintDensity = 'off' | 'low' | 'medium' | 'high'

const correct = ref(true)
const autoSpeak = ref(true)
const textOnly = ref(false)
const speechRate = ref(1)
const hintDensity = ref<HintDensity>('medium')
const hintWait = ref(8)
const hintVisible = ref(false)
const hintCountdown = ref(0)
const currentHints = ref<string[]>([])
const hintCursor = ref(0)
const hintsShownCount = ref(0)
const pendingAssist = ref(false)
const summaryVisible = ref(false)
const input = ref('')
const messages = ref<AiChatMessage[]>([])
const streaming = ref(false)
const error = ref('')
const quota = ref<AiQuota | null>(null)
const recognizing = ref(false)
const voiceSeconds = ref(0)
const voiceStartedAt = ref(0)
const chatBox = ref<HTMLElement | null>(null)
const summaryPanel = ref<HTMLElement | null>(null)
let saveTimer: ReturnType<typeof setTimeout> | undefined
let hintInterval: number | undefined
let disposed = false
let recognition: SpeechRecognitionLike | null = null
let streamController: AbortController | null = null

function clampSpeechRate(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(1.2, Math.max(0.8, Math.round(value * 20) / 20))
}

try {
  const savedRate = Number(localStorage.getItem('linguanote.ai.rate'))
  if (Number.isFinite(savedRate) && localStorage.getItem('linguanote.ai.rate') !== null) {
    speechRate.value = clampSpeechRate(savedRate)
  }
  textOnly.value = localStorage.getItem('linguanote.ai.textOnly') === '1'
  if (textOnly.value) autoSpeak.value = false
  const savedDensity = localStorage.getItem('linguanote.ai.hintDensity')
  if (savedDensity === 'off' || savedDensity === 'low' || savedDensity === 'medium' || savedDensity === 'high') {
    hintDensity.value = savedDensity
  } else if (savedDensity === '0') {
    hintDensity.value = 'off'
  }
  const savedWait = Number(localStorage.getItem('linguanote.ai.hintWait'))
  if (Number.isInteger(savedWait) && savedWait >= 3 && savedWait <= 15) hintWait.value = savedWait
} catch {
  // preferences are best-effort
}

watch(speechRate, (value) => {
  try {
    localStorage.setItem('linguanote.ai.rate', String(value))
  } catch {
    // ignore
  }
})

function persistHintPreferences() {
  try {
    localStorage.setItem('linguanote.ai.hintDensity', hintDensity.value)
    localStorage.setItem('linguanote.ai.hintWait', String(hintWait.value))
  } catch {
    // ignore
  }
}

watch(hintDensity, () => {
  persistHintPreferences()
  if (summaryVisible.value || streaming.value) return
  if (hintVisible.value) {
    hintVisible.value = false
    currentHints.value = []
  }
  if (hintViewActive.value) armHintTimer()
})

watch(hintWait, () => {
  persistHintPreferences()
  if (summaryVisible.value || streaming.value || !hintViewActive.value) return
  if (!hintVisible.value) armHintTimer()
})

watch(textOnly, (value) => {
  try {
    localStorage.setItem('linguanote.ai.textOnly', value ? '1' : '0')
  } catch {
    // ignore
  }
  if (value) {
    autoSpeak.value = false
    window.speechSynthesis?.cancel()
  }
})

const canSpeak = computed(() => 'speechSynthesis' in window)
const userTurns = computed(() => messages.value.filter((item) => item.role === 'user').length)
const correctionCount = computed(
  () =>
    messages.value.filter(
      (item) =>
        item.role === 'assistant' &&
        item.content.includes('【纠错】') &&
        !item.content.includes('【纠错】无')
    ).length
)

function chatStorageKey(): string {
  return `linguanote.ai.chat.${lang.value}.${scene.value}`
}

function restoreConversation() {
  messages.value = []
  try {
    const parsed = JSON.parse(localStorage.getItem(chatStorageKey()) ?? '[]') as unknown
    if (Array.isArray(parsed)) {
      messages.value = parsed
        .filter(
          (item): item is AiChatMessage =>
            Boolean(item) &&
            typeof (item as AiChatMessage).role === 'string' &&
            typeof (item as AiChatMessage).content === 'string' &&
            (item as AiChatMessage).content.trim().length > 0
        )
        .slice(-40)
    }
  } catch {
    messages.value = []
  }
  scrollToBottom()
}

function saveConversation() {
  try {
    localStorage.setItem(chatStorageKey(), JSON.stringify(messages.value.slice(-40)))
  } catch {
    // persistence is best-effort
  }
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(saveConversation, 300)
}

watch(messages, scheduleSave, { deep: true })

const langOptions = [
  { value: 'en', label: '英语' },
  { value: 'ja', label: '日语' },
  { value: 'ko', label: '韩语' }
] as const

const sceneOptions = [
  { value: 'restaurant', label: '餐厅点餐' },
  { value: 'interview', label: '求职面试' },
  { value: 'travel', label: '旅行出行' },
  { value: 'daily', label: '日常闲聊' }
]

const locales: Record<string, string> = { en: 'en-US', ja: 'ja-JP', ko: 'ko-KR' }

const suggestions: Record<string, Record<string, string[]>> = {
  en: {
    restaurant: ["I'd like a table for two.", 'Could I see the menu, please?'],
    interview: ['Hello, thank you for the opportunity.', 'Could you tell me about the role?'],
    travel: ['Where is the train station?', "I'd like to check in, please."],
    daily: ['Hi! How was your day?', 'What are you doing this weekend?']
  },
  ja: {
    restaurant: ['二人用の席をお願いします。', 'メニューを見せてもらえますか。'],
    interview: ['よろしくお願いします。', 'この仕事について教えてください。'],
    travel: ['駅はどこですか。', 'チェックインをお願いします。'],
    daily: ['こんにちは、今日はどうでしたか。', '週末は何をしますか。']
  },
  ko: {
    restaurant: ['두 명 자리 부탁드려요.', '메뉴 좀 보여 주세요.'],
    interview: ['안녕하세요, 잘 부탁드립니다.', '이 일에 대해 알려 주시겠어요?'],
    travel: ['역이 어디예요?', '체크인하고 싶어요.'],
    daily: ['안녕하세요, 오늘 어땠어요?', '주말에 뭐 해요?']
  }
}

const GENERIC_HINTS: Record<string, string[]> = {
  en: [
    'Could you say that again, please?',
    "Sorry, I didn't catch that.",
    'Let me think for a second.',
    'Could you explain what you mean?',
    'That sounds good to me.'
  ],
  ja: [
    'もう一度言ってもらえますか。',
    'すみません、聞き取れませんでした。',
    '少し考えさせてください。',
    'どういう意味ですか。',
    'いいですね。'
  ],
  ko: [
    '다시 한 번 말씀해 주시겠어요?',
    '죄송해요, 잘 못 들었어요.',
    '잠시 생각해 볼게요.',
    '무슨 뜻이에요?',
    '좋은 것 같아요.'
  ]
}

const densityOptions: Array<{ value: HintDensity; label: string }> = [
  { value: 'off', label: '关闭' },
  { value: 'low', label: '少' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '多' }
]

const currentSuggestions = computed(() => suggestions[lang.value]?.[scene.value] ?? [])
const askHint = computed(() => `用${langOptions.find((item) => item.value === lang.value)?.label}说点什么…`)
const hintPool = computed(() => [
  ...(suggestions[lang.value]?.[scene.value] ?? []),
  ...(GENERIC_HINTS[lang.value] ?? [])
])
const hintCount = computed(() => {
  if (hintDensity.value === 'off') return 0
  if (hintDensity.value === 'low') return 1
  if (hintDensity.value === 'high') return 3
  return 2
})
const supportLevel = computed<'low' | 'medium' | 'high'>(() => {
  if (hintDensity.value === 'high') return 'high'
  if (hintDensity.value === 'medium') return 'medium'
  return 'low'
})
const supportLabel = computed(() => {
  if (supportLevel.value === 'high') return '短句支撑'
  if (supportLevel.value === 'medium') return '自然句长'
  return '进阶表达'
})
const densityLabel = computed(
  () => densityOptions.find((item) => item.value === hintDensity.value)?.label ?? '中'
)
const hintViewActive = computed(() => {
  if (streaming.value || summaryVisible.value || !messages.value.length) return false
  return messages.value[messages.value.length - 1]?.role === 'assistant'
})
const assistedTurns = computed(
  () => messages.value.filter((item) => item.role === 'user' && item.assisted === true).length
)
const independentTurns = computed(() => Math.max(0, userTurns.value - assistedTurns.value))
const independence = computed(() =>
  userTurns.value ? Math.round((independentTurns.value / userTurns.value) * 100) : 0
)
const avgUserWords = computed(() => {
  const users = messages.value.filter((item) => item.role === 'user' && item.content.trim())
  if (!users.length) return 0
  const total = users.reduce((sum, item) => {
    const text = item.content.trim()
    return sum + (lang.value === 'en' ? text.split(/\s+/).filter(Boolean).length : text.replace(/\s+/g, '').length)
  }, 0)
  return Math.round((total / users.length) * 10) / 10
})
const avgUnit = computed(() => (lang.value === 'en' ? '词' : '字符'))
const summarySentence = computed(() => {
  if (!userTurns.value) return '本轮还没有开口。'
  return `${userTurns.value} 次表达里，${independentTurns.value} 次没有用提示，${assistedTurns.value} 次用了提示；收到 ${correctionCount.value} 条纠错。`
})
const sessionSettings = computed(
  () => `语速 ${speechRate.value.toFixed(2)}x · 提示${densityLabel.value} · 等待 ${hintWait.value} 秒`
)

interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: unknown) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike

function scrollToBottom() {
  nextTick(() => {
    if (chatBox.value) chatBox.value.scrollTop = chatBox.value.scrollHeight
  })
}

async function loadQuota() {
  quota.value = await api.aiQuota().catch(() => null)
}

function speakText(text: string, rate: number) {
  if (!text || !('speechSynthesis' in window)) return
  const spoken = text.split('【纠错】')[0].trim()
  if (!spoken) return
  try {
    const utterance = new SpeechSynthesisUtterance(spoken)
    utterance.lang = locales[lang.value]
    utterance.rate = rate
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
  } catch {
    // ignore speech failures
  }
}

function speakAssistant(text: string) {
  if (!autoSpeak.value || textOnly.value || !text) return
  speakText(text, speechRate.value)
}

function replayMessage(message: AiChatMessage, slow = false) {
  speakText(message.content, slow ? 0.8 : speechRate.value)
}

function clearHintInterval() {
  if (hintInterval) {
    window.clearInterval(hintInterval)
    hintInterval = undefined
  }
}

function cancelHintTimer(hide = true) {
  clearHintInterval()
  hintCountdown.value = 0
  if (hide) {
    hintVisible.value = false
    currentHints.value = []
  }
}

function showHints() {
  if (hintDensity.value === 'off' || !hintPool.value.length) return
  clearHintInterval()
  const pool = hintPool.value
  const count = hintCount.value
  const start = hintCursor.value % pool.length
  const next: string[] = []
  for (let index = 0; index < count; index += 1) {
    const phrase = pool[(start + index) % pool.length]
    if (phrase && !next.includes(phrase)) next.push(phrase)
  }
  currentHints.value = next
  hintCursor.value += count
  hintVisible.value = true
  hintCountdown.value = 0
  hintsShownCount.value += 1
}

function armHintTimer() {
  clearHintInterval()
  if (hintDensity.value === 'off' || summaryVisible.value || streaming.value || !hintViewActive.value) return
  if (hintVisible.value) return
  hintCountdown.value = hintWait.value
  hintInterval = window.setInterval(() => {
    hintCountdown.value = Math.max(0, hintCountdown.value - 1)
    if (hintCountdown.value === 0) {
      clearHintInterval()
      showHints()
    }
  }, 1000)
}

async function sendMessage() {
  const content = input.value.trim()
  if (!content || streaming.value || disposed) return
  error.value = ''
  cancelHintTimer()
  const assisted = pendingAssist.value
  pendingAssist.value = false
  messages.value.push({ role: 'user', content, assisted })
  input.value = ''
  const conversation = messages.value.map((item) => ({ ...item }))
  messages.value.push({ role: 'assistant', content: '' })
  streaming.value = true
  scrollToBottom()
  const controller = new AbortController()
  streamController = controller
  try {
    await api.streamAiChat(
      {
        scene: scene.value,
        lang: lang.value,
        messages: conversation,
        correct: correct.value,
        support: supportLevel.value
      },
      {
        onDelta: (text) => {
          if (disposed) return
          const last = messages.value[messages.value.length - 1]
          if (last) last.content += text
          scrollToBottom()
        },
        onDone: (nextQuota) => {
          if (disposed) return
          quota.value = nextQuota
          speakAssistant(messages.value[messages.value.length - 1]?.content ?? '')
        }
      },
      { signal: controller.signal }
    )
  } catch (err) {
    if (disposed) return
    const last = messages.value[messages.value.length - 1]
    if (!last?.content) messages.value.pop()
    error.value = err instanceof ApiError ? err.message : 'AI 对话失败，请稍后重试'
  } finally {
    if (streamController === controller) streamController = null
    if (disposed) return
    streaming.value = false
    scrollToBottom()
    armHintTimer()
  }
}

function endSession() {
  if (streaming.value || !userTurns.value) return
  summaryVisible.value = true
  cancelHintTimer()
  window.speechSynthesis?.cancel()
  void nextTick(() => {
    summaryPanel.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  })
}

function resumeSession() {
  summaryVisible.value = false
  if (hintViewActive.value) armHintTimer()
}

function restartSession() {
  newConversation()
  summaryVisible.value = false
}

function resetSessionState() {
  cancelHintTimer()
  summaryVisible.value = false
  hintCursor.value = 0
  hintsShownCount.value = 0
  pendingAssist.value = false
}

function newConversation() {
  if (streaming.value) return
  messages.value = []
  input.value = ''
  error.value = ''
  voiceSeconds.value = 0
  voiceStartedAt.value = 0
  resetSessionState()
  window.speechSynthesis?.cancel()
  try {
    localStorage.removeItem(chatStorageKey())
  } catch {
    // ignore
  }
}

function changeLang(value: 'en' | 'ja' | 'ko') {
  if (streaming.value) return
  if (saveTimer) clearTimeout(saveTimer)
  saveConversation()
  resetSessionState()
  lang.value = value
  restoreConversation()
}

function changeScene(value: string) {
  if (streaming.value) return
  if (saveTimer) clearTimeout(saveTimer)
  saveConversation()
  resetSessionState()
  scene.value = value
  restoreConversation()
}

function useSuggestion(text: string) {
  input.value = text
  pendingAssist.value = true
  cancelHintTimer()
}

function finishVoiceTimer() {
  if (!voiceStartedAt.value) return
  const seconds = (performance.now() - voiceStartedAt.value) / 1000
  voiceStartedAt.value = 0
  if (seconds >= 0.8) voiceSeconds.value += seconds
}

function voiceInput() {
  if (recognizing.value || streaming.value || textOnly.value) return
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  const Ctor = scope.SpeechRecognition ?? scope.webkitSpeechRecognition
  if (!Ctor) {
    toast.warning('当前浏览器不支持语音输入')
    return
  }
  try {
    const active = new Ctor()
    recognition = active
    active.lang = locales[lang.value]
    active.interimResults = false
    active.continuous = false
    active.onresult = (event) => {
      const text = event.results?.[0]?.[0]?.transcript ?? ''
      if (text) input.value = input.value ? `${input.value} ${text}` : text
    }
    active.onerror = () => {
      if (recognition === active) recognition = null
      finishVoiceTimer()
      recognizing.value = false
      toast.warning('语音识别失败')
    }
    active.onend = () => {
      if (recognition === active) recognition = null
      finishVoiceTimer()
      recognizing.value = false
    }
    voiceStartedAt.value = performance.now()
    active.start()
    recognizing.value = true
  } catch {
    recognition = null
    finishVoiceTimer()
    recognizing.value = false
    toast.warning('无法启动语音输入')
  }
}

onMounted(() => {
  restoreConversation()
  loadQuota()
})

onBeforeUnmount(() => {
  disposed = true
  streamController?.abort()
  streamController = null
  try {
    recognition?.stop()
  } catch {
    // ignore
  }
  recognition = null
  if (saveTimer) clearTimeout(saveTimer)
  saveConversation()
  cancelHintTimer()
  window.speechSynthesis?.cancel()
})
</script>

<template>
  <section class="ai-page">
    <div class="page-head">
      <p class="eyebrow">AI 口语</p>
      <h1 class="serif">开口练，比看懂更重要。</h1>
      <p class="sub">选择语种与场景，和 AI 角色对话；开启纠错后会得到语法与用词反馈。</p>
    </div>

    <div class="panel chat-panel" :class="{ 'summary-mode': summaryVisible }">
      <div class="chat-toolbar">
        <div class="toolbar-main">
          <div class="chips">
            <button
              v-for="item in langOptions"
              :key="item.value"
              :class="['chip', { active: lang === item.value }]"
              @click="changeLang(item.value)"
            >
              {{ item.label }}
            </button>
          </div>
          <select :value="scene" class="select-input" aria-label="对话场景" @change="changeScene(($event.target as HTMLSelectElement).value)">
            <option v-for="item in sceneOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </div>
        <div class="toolbar-extra">
          <label class="toggle"><input v-model="correct" type="checkbox" /> 纠错</label>
          <label class="toggle"><input v-model="textOnly" type="checkbox" /> 纯文字</label>
          <label class="toggle"><input v-model="autoSpeak" type="checkbox" :disabled="textOnly" /> 朗读回复</label>
          <span class="quota" v-if="quota" :title="`每轮对话消耗 1 次，今日剩余 ${Math.max(0, quota.limit - quota.used)} 次`">
            <span class="quota-prefix">今日 </span>AI {{ quota.used }}/{{ quota.limit }} · 剩 {{ Math.max(0, quota.limit - quota.used) }}<span class="quota-suffix"> 次</span>
          </span>
          <RouterLink class="btn btn-ghost small" to="/scenario">场景生成</RouterLink>
          <RouterLink class="btn btn-ghost small" to="/shadowing">跟读纠错</RouterLink>
          <button class="btn btn-ghost small" :disabled="streaming || !userTurns" @click="endSession">结束本轮</button>
          <button class="btn btn-ghost small" :disabled="streaming" @click="newConversation">新对话</button>
        </div>
      </div>

      <div class="difficulty-panel">
        <div class="difficulty-control">
          <span class="difficulty-label">语速 <b>{{ speechRate.toFixed(2) }}x</b></span>
          <input
            v-model.number="speechRate"
            class="difficulty-range"
            type="range"
            min="0.8"
            max="1.2"
            step="0.05"
            aria-label="朗读语速"
          />
        </div>
        <div class="difficulty-control density-control">
          <span class="difficulty-label">提示密度</span>
          <div class="density-chips" role="group" aria-label="提示密度">
            <button
              v-for="item in densityOptions"
              :key="item.value"
              type="button"
              :class="{ active: hintDensity === item.value }"
              @click="hintDensity = item.value"
            >
              {{ item.label }}
            </button>
          </div>
        </div>
        <div class="difficulty-control">
          <span class="difficulty-label">等待时长 <b>{{ hintWait }}s</b></span>
          <input
            v-model.number="hintWait"
            class="difficulty-range"
            type="range"
            min="3"
            max="15"
            step="1"
            aria-label="提示等待时长"
          />
        </div>
        <span class="difficulty-note">提示密度也会调整 AI 句长：{{ supportLabel }}。</span>
      </div>

      <div ref="chatBox" class="chat-box" role="log" aria-live="polite" aria-label="AI 对话记录">
        <div v-if="!messages.length" class="chat-empty">
          <p class="serif empty-title">从一句话开始</p>
          <p class="muted">AI 正在扮演场景中的角色。点击下方句子直接填入，或自己输入；纯文字模式适合安静环境。</p>
          <div v-if="hintDensity !== 'off'" class="chips suggestion-chips">
            <button v-for="item in currentSuggestions" :key="item" class="chip chip-sm" @click="useSuggestion(item)">
              {{ item }}
            </button>
          </div>
          <p v-else class="muted hint-off-note">提示已关闭，直接开始输入。</p>
        </div>
        <div v-for="(message, index) in messages" :key="index" :class="['bubble-row', message.role]">
          <div class="bubble" :class="message.role">
            <span v-if="message.role === 'assistant'" class="ai-label">AI</span>
            <span class="bubble-text">{{ message.content || (streaming && index === messages.length - 1 ? '…' : '') }}</span>
            <div
              v-if="
                message.role === 'assistant' &&
                canSpeak &&
                message.content &&
                !(streaming && index === messages.length - 1)
              "
              class="bubble-tools"
            >
              <button type="button" class="bubble-tool" @click="replayMessage(message)">重听</button>
              <button type="button" class="bubble-tool" @click="replayMessage(message, true)">慢速</button>
            </div>
          </div>
        </div>
      </div>

      <div class="output-strip" aria-live="polite">
        <span class="output-title">当前对话</span>
        <span>表达 <b>{{ userTurns }}</b> 次</span>
        <span>语音 <b>{{ Math.round(voiceSeconds) }}</b> 秒</span>
        <span>纠错 <b>{{ correctionCount }}</b> 条</span>
      </div>

      <div v-if="!summaryVisible && hintViewActive && hintDensity !== 'off'" class="hint-zone">
        <div v-if="hintVisible" class="hint-panel">
          <div class="hint-head">
            <span>可用句式 · 当前支撑：{{ supportLabel }}</span>
            <button type="button" class="hint-close" @click="cancelHintTimer()">收起</button>
          </div>
          <div class="hint-chips">
            <button v-for="item in currentHints" :key="item" type="button" class="hint-chip" @click="useSuggestion(item)">
              {{ item }}
            </button>
          </div>
        </div>
        <div v-else class="hint-wait">
          <span v-if="hintCountdown > 0">卡住了？{{ hintCountdown }} 秒后给 {{ hintCount }} 个提示。</span>
          <span v-else>需要支撑时，可以看可用句式。</span>
          <button type="button" class="hint-now" @click="showHints">给提示</button>
        </div>
      </div>

      <div v-if="summaryVisible" ref="summaryPanel" class="summary-panel" aria-live="polite">
        <div class="summary-score">
          <b>{{ independence }}<small>%</small></b>
          <span>独立完成度</span>
        </div>
        <div class="summary-body">
          <span class="eyebrow">本轮结束</span>
          <h3 class="serif">你独立说了多少？</h3>
          <p class="summary-sentence">{{ summarySentence }}</p>
          <div class="summary-grid">
            <div><span>表达</span><b>{{ userTurns }} 次</b></div>
            <div><span>未用提示</span><b>{{ independentTurns }} 次</b></div>
            <div><span>使用提示</span><b>{{ assistedTurns }} 次</b></div>
            <div><span>提示出现</span><b>{{ hintsShownCount }} 次</b></div>
            <div><span>平均每条</span><b>{{ avgUserWords }} {{ avgUnit }}</b></div>
            <div><span>纠错</span><b>{{ correctionCount }} 条</b></div>
          </div>
          <p class="summary-note">独立完成度 = 未使用提示的表达 / 总表达；提示出现但未采用不扣分。</p>
          <p class="summary-settings">{{ sessionSettings }}</p>
          <div class="summary-actions">
            <button type="button" class="btn btn-ghost" @click="resumeSession">继续练</button>
            <button type="button" class="btn btn-primary" @click="restartSession">再来一轮</button>
          </div>
        </div>
      </div>

      <p v-if="error" class="chat-error">{{ error }}</p>

      <p v-if="pendingAssist && !summaryVisible" class="assist-note">已填入提示；发送时会记为使用提示。</p>

      <div v-if="!summaryVisible" class="composer">
        <button
          v-if="!textOnly"
          class="icon-btn"
          :class="{ listening: recognizing }"
          title="语音输入"
          aria-label="语音输入"
          @click="voiceInput"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>
        </button>
        <textarea
          v-model="input"
          class="chat-input"
          rows="2"
          :placeholder="askHint"
          :disabled="streaming"
          @input="pendingAssist = false"
          @keydown.enter.exact.prevent="sendMessage"
        />
        <button class="btn btn-primary send-btn" :disabled="streaming || !input.trim()" @click="sendMessage">
          {{ streaming ? '回复中…' : '发送' }}
        </button>
      </div>
      <p v-if="!summaryVisible" class="disclaimer">
        {{
          textOnly
            ? '纯文字模式：不自动朗读，语音输入隐藏；适合安静环境或不便开口时。'
            : 'AI 输出可能不准确，重要内容请自行核对。语音输入与朗读依赖浏览器能力。'
        }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.ai-page {
  max-width: 860px;
  margin: 0 auto;
}

.chat-panel {
  padding: 18px 20px 16px;
}

.chat-toolbar {
  display: flex;
  align-items: center;
  gap: 10px 14px;
  flex-wrap: wrap;
  padding-bottom: 12px;
  border-bottom: 1px dashed var(--line);
}

.toolbar-main,
.toolbar-extra {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.toolbar-extra {
  margin-left: auto;
}

.quota {
  font-size: 11.5px;
  color: var(--ink-faint);
  white-space: nowrap;
}

.difficulty-panel {
  display: flex;
  align-items: center;
  gap: 10px 18px;
  flex-wrap: wrap;
  margin-top: 10px;
  padding: 9px 10px;
  border-radius: 10px;
  background: var(--paper);
  border: 1px solid var(--line);
}

.difficulty-control {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 1 1 210px;
  min-width: 0;
}

.difficulty-label {
  font-size: 11px;
  color: var(--ink-soft);
  white-space: nowrap;
}

.difficulty-label b {
  color: var(--jade-deep);
  font-variant-numeric: tabular-nums;
}

.difficulty-range {
  flex: 1;
  min-width: 80px;
  accent-color: var(--jade);
  cursor: pointer;
}

.density-chips {
  display: flex;
  gap: 3px;
}

.density-chips button {
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  border-radius: 999px;
  padding: 2px 8px;
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
}

.density-chips button.active {
  background: var(--jade);
  border-color: var(--jade);
  color: var(--on-jade);
}

.difficulty-note {
  flex-basis: 100%;
  font-size: 10.5px;
  color: var(--ink-faint);
}

.toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  color: var(--ink-soft);
  cursor: pointer;
}

.toggle input:disabled {
  opacity: 0.45;
}

.rate-control {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  color: var(--ink-soft);
}

.mini-select {
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  border-radius: 8px;
  padding: 4px 6px;
  font-size: 12px;
  font-family: inherit;
}

.quota {
  font-size: 11.5px;
  color: var(--ink-faint);
  white-space: nowrap;
}

.btn.small {
  padding: 6px 12px;
  font-size: 12.5px;
}

.chat-box {
  height: 430px;
  overflow-y: auto;
  padding: 18px 4px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.chat-empty {
  margin: auto;
  text-align: center;
  max-width: 460px;
}

.empty-title {
  font-size: 24px;
  margin-bottom: 8px;
}

.suggestion-chips {
  justify-content: center;
  margin-top: 14px;
}

.bubble-row {
  display: flex;
  animation: bubble-in var(--dur-base) var(--ease-out) both;
}

.bubble-row.user {
  justify-content: flex-end;
}

.bubble {
  max-width: 78%;
  padding: 10px 14px;
  border-radius: 14px;
  font-size: 14.5px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}

.bubble.user {
  background: var(--jade);
  color: var(--on-jade);
  border-bottom-right-radius: 4px;
}

.bubble.assistant {
  background: var(--paper);
  border: 1px solid var(--line);
  color: var(--ink);
  border-bottom-left-radius: 4px;
}

.ai-label {
  display: inline-block;
  font-size: 10px;
  letter-spacing: 0.08em;
  color: var(--jade);
  margin-right: 6px;
  font-weight: 600;
}

.bubble-tools {
  display: flex;
  gap: 6px;
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px dashed var(--line);
}

.bubble-tool {
  border: none;
  background: transparent;
  color: var(--jade);
  font-size: 11.5px;
  padding: 2px 4px;
  cursor: pointer;
  font-family: inherit;
}

.output-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 14px;
  padding: 9px 2px 0;
  border-top: 1px dashed var(--line);
  font-size: 11.5px;
  color: var(--ink-faint);
}

.output-title {
  color: var(--ink-soft);
  font-weight: 600;
  letter-spacing: 0.08em;
}

.output-strip b {
  color: var(--jade-deep);
  font-variant-numeric: tabular-nums;
}

.hint-zone {
  margin-top: 8px;
}

.hint-panel {
  padding: 9px 11px;
  border: 1px solid var(--jade-line);
  border-radius: 10px;
  background: var(--jade-soft);
}

.hint-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  font-size: 11.5px;
  color: var(--jade-deep);
}

.hint-close,
.hint-now {
  border: none;
  background: none;
  color: var(--jade);
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
  padding: 2px;
}

.hint-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 7px;
}

.hint-chip {
  border: 1px solid var(--jade-line);
  background: var(--surface);
  color: var(--ink);
  border-radius: 8px;
  padding: 5px 8px;
  font-family: inherit;
  font-size: 12px;
  line-height: 1.5;
  text-align: left;
  cursor: pointer;
}

.hint-chip:hover {
  border-color: var(--jade);
}

.hint-wait {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  border: 1px dashed var(--line);
  border-radius: 9px;
  font-size: 11.5px;
  color: var(--ink-faint);
}

.assist-note {
  margin: 7px 2px 0;
  font-size: 11px;
  color: var(--amber-ink);
}

.summary-panel {
  display: flex;
  gap: 16px;
  margin-top: 10px;
  padding: 14px;
  border: 1px solid var(--jade-line);
  border-radius: 12px;
  background: var(--jade-soft);
}

.summary-score {
  width: 100px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 10px 8px;
  border-radius: 11px;
  background: var(--surface);
  border: 1px solid var(--line);
}

.summary-score b {
  font-family: var(--serif);
  font-size: 34px;
  line-height: 1;
  color: var(--jade-deep);
  font-variant-numeric: tabular-nums;
}

.summary-score small {
  font-size: 14px;
}

.summary-score span {
  font-size: 10px;
  color: var(--ink-faint);
}

.summary-body {
  flex: 1;
  min-width: 0;
}

.summary-body h3 {
  font-size: 21px;
  margin: 3px 0 5px;
}

.summary-sentence {
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--ink-soft);
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px 9px;
  margin-top: 10px;
}

.summary-grid div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border-radius: 8px;
  background: var(--surface);
}

.summary-grid span {
  font-size: 10px;
  color: var(--ink-faint);
}

.summary-grid b {
  font-size: 13px;
}

.summary-note,
.summary-settings {
  margin-top: 8px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.summary-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 10px;
}

.chat-error {
  color: var(--danger);
  font-size: 13px;
  padding: 6px 2px;
}

.composer {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  border-top: 1px dashed var(--line);
  padding-top: 12px;
}

.composer .icon-btn.listening {
  border-color: var(--danger);
  color: var(--danger);
  animation: pulse 1.2s infinite;
}

@keyframes pulse {
  50% {
    box-shadow: var(--danger-focus);
  }
}

.chat-input {
  flex: 1;
  resize: none;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--paper);
  color: var(--ink);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.6;
  padding: 10px 12px;
}

.chat-input:focus {
  outline: none;
  border-color: var(--jade);
  box-shadow: var(--focus-shadow);
}

.send-btn {
  height: 42px;
  white-space: nowrap;
}

.disclaimer {
  margin-top: 8px;
  font-size: 11px;
  color: var(--ink-faint);
}

@media (max-width: 960px) {
  .ai-page {
    display: flex;
    flex-direction: column;
    height: calc(100vh - 64px - 96px);
    height: calc(100dvh - 64px - 96px);
    min-height: 0;
  }

  .ai-page .page-head {
    flex-shrink: 0;
  }

  .chat-panel {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .chat-panel.summary-mode {
    overflow-y: auto;
  }

  .chat-panel.summary-mode .chat-box {
    flex: 0 1 180px;
    min-height: 110px;
  }

  .chat-toolbar,
  .difficulty-panel,
  .output-strip,
  .hint-zone,
  .summary-panel,
  .assist-note,
  .composer,
  .disclaimer,
  .chat-error {
    flex-shrink: 0;
  }

  .chat-box {
    flex: 1;
    height: auto;
    min-height: 120px;
  }
}

@media (max-width: 680px) {
  .ai-page {
    height: calc(100vh - 58px - 96px);
    height: calc(100dvh - 58px - 96px);
  }

  .ai-page .page-head {
    padding: 12px 0 8px;
  }

  .ai-page .page-head h1 {
    font-size: 26px;
    margin: 6px 0 0;
  }

  .ai-page .page-head .sub {
    display: none;
  }

  .difficulty-panel {
    gap: 8px;
    padding: 8px;
  }

  .difficulty-control {
    flex-basis: 100%;
  }

  .summary-panel {
    flex-direction: column;
    gap: 10px;
  }

  .summary-score {
    width: auto;
    flex-direction: row;
    justify-content: flex-start;
    gap: 8px;
    padding: 8px 10px;
  }

  .summary-score b {
    font-size: 28px;
  }

  .summary-grid {
    grid-template-columns: 1fr 1fr;
  }

  .chat-panel.summary-mode .chat-box,
  .chat-panel.summary-mode .difficulty-panel,
  .chat-panel.summary-mode .output-strip {
    display: none;
  }

  .hint-wait {
    align-items: flex-start;
    flex-direction: column;
    gap: 4px;
  }

  .chat-toolbar {
    flex-direction: column;
    align-items: stretch;
    flex-wrap: nowrap;
    gap: 8px;
  }

  .toolbar-main {
    justify-content: space-between;
    gap: 8px;
  }

  .toolbar-main .chips {
    flex: 0 1 auto;
  }

  .toolbar-main .select-input {
    flex: 0 1 104px;
    min-width: 96px;
  }

  .toolbar-extra {
    margin-left: 0;
    gap: 10px;
  }

  .toolbar-extra .quota {
    margin-left: auto;
    font-size: 11px;
  }

  .quota-prefix,
  .quota-suffix {
    display: none;
  }

  .bubble {
    max-width: 88%;
  }

  .chat-box {
    min-height: 100px;
    padding: 12px 2px;
  }

  .composer {
    padding-top: 10px;
  }
}
</style>
