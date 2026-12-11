<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { toast } from '@/composables/useFeedback'
import type { Lang } from '@shared/types'
import { analyzeRecordedBlob } from '@/utils/audio'
import {
  exportPenpalPackage,
  isValidFollowupQuestion,
  privacyWarnings,
  readTextFile,
  createLetterData,
  parsePenpalPackage,
  type PenpalLevel
} from '@/utils/penpalPackage'
import {
  hasPenpalLetter,
  listPenpalLetters,
  savePenpalLetter,
  type PenpalLetter
} from '@/utils/penpalStore'

interface ThreadSummary {
  id: string
  letters: PenpalLetter[]
  latest: PenpalLetter
  topic: string
  lang: Lang
  level: PenpalLevel
  peerName: string
}

const LANG_LABELS: Record<Lang, string> = { en: '英语', ja: '日语', ko: '韩语' }
const LEVEL_LABELS: Record<PenpalLevel, string> = {
  beginner: '初级',
  intermediate: '中级',
  advanced: '高级'
}
const TOPICS = ['日常闲聊', '旅行见闻', '学习计划', '工作日常', '兴趣爱好']
const MAX_SECONDS = 60

const letters = ref<PenpalLetter[]>([])
const loading = ref(true)
const loadError = ref('')
const activeThreadId = ref('')
const showNew = ref(true)
const lang = ref<Lang>('en')
const level = ref<PenpalLevel>('intermediate')
const topic = ref(TOPICS[0])
const nickname = ref('')
const question = ref('')
const note = ref('')
const recordedBlob = ref<Blob | null>(null)
const recordedDuration = ref(0)
const composerAudioUrl = ref('')
const preparing = ref(false)
const recording = ref(false)
const analyzing = ref(false)
const elapsed = ref(0)
const error = ref('')
const importError = ref('')
const importNotice = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const letterUrls = ref<Record<string, string>>({})
let mediaRecorder: MediaRecorder | null = null
let mediaStream: MediaStream | null = null
let chunks: BlobPart[] = []
let timer: number | undefined
let autoStopTimer: number | undefined
let startedAt = 0
let disposed = false

const threads = computed<ThreadSummary[]>(() => {
  const map = new Map<string, PenpalLetter[]>()
  for (const letter of letters.value) {
    const list = map.get(letter.thread_id) ?? []
    list.push(letter)
    map.set(letter.thread_id, list)
  }
  return Array.from(map, ([id, list]) => {
    const sorted = [...list].sort((a, b) => a.created_at.localeCompare(b.created_at))
    const latest = sorted[sorted.length - 1]
    const peer = [...sorted].reverse().find((letter) => letter.direction === 'received')
    return {
      id,
      letters: sorted,
      latest,
      topic: latest.topic,
      lang: latest.lang,
      level: latest.level,
      peerName: peer?.nickname || '等待回信'
    }
  }).sort((a, b) => b.latest.created_at.localeCompare(a.latest.created_at))
})

const activeThread = computed(() => threads.value.find((thread) => thread.id === activeThreadId.value) ?? null)
const activeLetters = computed(() => activeThread.value?.letters ?? [])
const latestLetter = computed(() => activeLetters.value[activeLetters.value.length - 1] ?? null)
const canReply = computed(() => latestLetter.value?.direction === 'received')
const privacy = computed(() => privacyWarnings(nickname.value, question.value, note.value))
const questionValid = computed(() => isValidFollowupQuestion(question.value))
const questionError = computed(() =>
  question.value.trim() && !questionValid.value ? '结尾要留一个真正的追问（带问号或疑问词）。' : ''
)
const canExport = computed(
  () =>
    Boolean(recordedBlob.value) &&
    recordedDuration.value >= 10 &&
    questionValid.value &&
    privacy.value.length === 0 &&
    !recording.value &&
    !preparing.value &&
    !analyzing.value
)
const recordPrompt = computed(() =>
  showNew.value
    ? '用 30–60 秒介绍自己，并在结尾问对方一个你想知道的问题。'
    : `听完 ${activeThread.value?.peerName ?? '对方'} 的信，回应一个点，再留给对方一个追问。`
)
const composerLang = computed(() => (showNew.value ? lang.value : activeThread.value?.lang ?? 'en'))
const composerLevel = computed(() => (showNew.value ? level.value : activeThread.value?.level ?? 'intermediate'))
const composerTopic = computed(() => (showNew.value ? topic.value : activeThread.value?.topic ?? TOPICS[0]))
const peerName = computed(() => activeThread.value?.peerName ?? '对方')

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function revokeLetterUrls() {
  for (const url of Object.values(letterUrls.value)) URL.revokeObjectURL(url)
  letterUrls.value = {}
}

function refreshLetterUrls() {
  revokeLetterUrls()
  const next: Record<string, string> = {}
  for (const letter of letters.value) next[letter.id] = URL.createObjectURL(letter.audio)
  letterUrls.value = next
}

function urlFor(letter: PenpalLetter): string {
  return letterUrls.value[letter.id] ?? ''
}

function stopRecordingTimers() {
  if (timer) window.clearInterval(timer)
  if (autoStopTimer) window.clearTimeout(autoStopTimer)
  timer = undefined
  autoStopTimer = undefined
}

function stopStream() {
  mediaStream?.getTracks().forEach((track) => track.stop())
  mediaStream = null
}

function revokeComposerAudio() {
  if (composerAudioUrl.value) URL.revokeObjectURL(composerAudioUrl.value)
  composerAudioUrl.value = ''
}

function resetComposer(keepMeta = true) {
  stopRecordingTimers()
  try {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop()
  } catch {
    // ignore
  }
  recording.value = false
  preparing.value = false
  analyzing.value = false
  elapsed.value = 0
  recordedBlob.value = null
  recordedDuration.value = 0
  revokeComposerAudio()
  question.value = ''
  note.value = ''
  error.value = ''
  if (!keepMeta) {
    lang.value = 'en'
    level.value = 'intermediate'
    topic.value = TOPICS[0]
    nickname.value = ''
  }
}

function startNewLetter() {
  if (recording.value || analyzing.value) return
  resetComposer(true)
  showNew.value = true
  activeThreadId.value = ''
  nickname.value = ''
}

function selectThread(thread: ThreadSummary) {
  if (recording.value || analyzing.value) return
  resetComposer(true)
  showNew.value = false
  activeThreadId.value = thread.id
  lang.value = thread.lang
  level.value = thread.level
  topic.value = thread.topic
  const myLastSent = [...thread.letters].reverse().find((letter) => letter.direction === 'sent')
  nickname.value = myLastSent?.nickname || '匿名笔友'
}

async function refreshLetters() {
  letters.value = await listPenpalLetters()
  refreshLetterUrls()
  if (!letters.value.length) {
    showNew.value = true
    activeThreadId.value = ''
    return
  }
  if (!activeThreadId.value || !letters.value.some((letter) => letter.thread_id === activeThreadId.value)) {
    const first = threads.value[0]
    if (first) {
      activeThreadId.value = first.id
      showNew.value = false
      lang.value = first.lang
      level.value = first.level
      topic.value = first.topic
      const myLastSent = [...first.letters].reverse().find((letter) => letter.direction === 'sent')
      nickname.value = myLastSent?.nickname || '匿名笔友'
    }
  }
}

async function finalizeRecording() {
  if (disposed) return
  if (!chunks.length) {
    error.value = '录音太短，没有可导出的音频。'
    analyzing.value = false
    return
  }
  analyzing.value = true
  const blob = new Blob(chunks, { type: mediaRecorder?.mimeType || 'audio/webm' })
  chunks = []
  try {
    const analysis = await analyzeRecordedBlob(blob)
    if (disposed) return
    recordedBlob.value = blob
    recordedDuration.value = analysis.durationSec
    revokeComposerAudio()
    composerAudioUrl.value = URL.createObjectURL(blob)
    if (analysis.durationSec < 10) {
      toast.warning('录音至少 10 秒才能导出；再补几秒吧。')
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '录音分析失败'
  } finally {
    analyzing.value = false
  }
}

async function startRecording() {
  if (recording.value || preparing.value || analyzing.value) return
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || !('MediaRecorder' in window)) {
    error.value = '当前浏览器不支持录音，请使用最新版 Chrome 或 Edge。'
    return
  }
  error.value = ''
  recordedBlob.value = null
  recordedDuration.value = 0
  revokeComposerAudio()
  preparing.value = true
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    })
    const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
    const mimeType = preferred.find((type) => MediaRecorder.isTypeSupported(type))
    mediaRecorder = mimeType ? new MediaRecorder(mediaStream, { mimeType }) : new MediaRecorder(mediaStream)
    chunks = []
    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }
    mediaRecorder.onstop = () => {
      stopStream()
      stopRecordingTimers()
      void finalizeRecording()
    }
    recording.value = true
    preparing.value = false
    elapsed.value = 0
    startedAt = performance.now()
    timer = window.setInterval(() => {
      elapsed.value = Math.min(MAX_SECONDS, (performance.now() - startedAt) / 1000)
    }, 100)
    autoStopTimer = window.setTimeout(() => stopRecording(), MAX_SECONDS * 1000)
    mediaRecorder.start(250)
  } catch (err) {
    preparing.value = false
    recording.value = false
    stopStream()
    const name = err instanceof DOMException ? err.name : ''
    error.value =
      name === 'NotAllowedError'
        ? '麦克风权限被拒绝，请在浏览器权限设置里允许麦克风。'
        : err instanceof Error
          ? err.message
          : '录音启动失败'
  }
}

function stopRecording() {
  if (!recording.value) return
  recording.value = false
  stopRecordingTimers()
  try {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop()
    else void finalizeRecording()
  } catch {
    void finalizeRecording()
  }
}

async function exportLetter() {
  if (!recordedBlob.value) {
    error.value = '先录一段 10–60 秒的语音。'
    return
  }
  if (recordedDuration.value < 10) {
    error.value = '语音至少 10 秒再导出。'
    return
  }
  if (!questionValid.value) {
    error.value = '结尾必须留一个真正的追问。'
    return
  }
  if (privacy.value.length) {
    error.value = '请先删除文字中的联系方式或链接。'
    return
  }
  const id = newId()
  const threadId = showNew.value ? id : activeThread.value?.id ?? id
  const replyTo = showNew.value ? null : latestLetter.value?.id ?? null
  const data = createLetterData({
    id,
    threadId,
    replyTo,
    nickname: nickname.value || '匿名笔友',
    lang: composerLang.value,
    level: composerLevel.value,
    topic: composerTopic.value,
    question: question.value,
    note: note.value,
    durationSec: recordedDuration.value,
    audioType: recordedBlob.value.type || 'audio/webm'
  })
  const letter: PenpalLetter = { ...data, direction: 'sent', audio: recordedBlob.value }
  try {
    await savePenpalLetter(letter)
    await exportPenpalPackage(letter, letter.audio)
    activeThreadId.value = threadId
    showNew.value = false
    await refreshLetters()
    resetComposer(true)
    toast.success('语音信已导出；把 JSON 文件发给你的笔友')
  } catch (err) {
    error.value = err instanceof Error ? err.message : '导出失败'
  }
}

async function exportExisting(letter: PenpalLetter) {
  try {
    await exportPenpalPackage(letter, letter.audio)
    toast.success('已重新导出这封语音信')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '导出失败')
  }
}

function triggerImport() {
  fileInput.value?.click()
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  importError.value = ''
  importNotice.value = ''
  try {
    const text = await readTextFile(file)
    const parsed = parsePenpalPackage(text)
    if (!parsed) {
      importError.value = '无法识别这个文件。请选择对方导出的 linguanote-penpal JSON。'
      return
    }
    if (await hasPenpalLetter(parsed.letter.id)) {
      importNotice.value = '这封语音信已经导入过了。'
      return
    }
    const letter: PenpalLetter = { ...parsed.letter, direction: 'received', audio: parsed.audio }
    await savePenpalLetter(letter)
    activeThreadId.value = letter.thread_id
    showNew.value = false
    await refreshLetters()
    const thread = threads.value.find((item) => item.id === letter.thread_id)
    if (thread) selectThread(thread)
    toast.success('收到一封语音信，可以回信了')
  } catch (err) {
    importError.value = err instanceof Error ? err.message : '导入失败'
  }
}

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function shortId(value: string): string {
  return value.slice(0, 8)
}

function levelLabel(value: PenpalLevel): string {
  return LEVEL_LABELS[value]
}

onMounted(async () => {
  loading.value = true
  loadError.value = ''
  try {
    await refreshLetters()
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '笔友信箱加载失败'
  } finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  disposed = true
  stopRecordingTimers()
  try {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop()
  } catch {
    // ignore
  }
  stopStream()
  revokeComposerAudio()
  revokeLetterUrls()
})
</script>

<template>
  <section class="penpal-page">
    <div class="page-head">
      <p class="eyebrow">语音笔友 · 邀请制</p>
      <h1 class="serif">录一封 60 秒语音信，等一个真正的回信。</h1>
      <p class="sub">不靠公开用户池：你导出语音信文件发给朋友，对方导入后回信，再发回给你。匿名昵称、主题和追问都在文件里，不经过服务器。</p>
    </div>

    <div class="invite-notice panel">
      <div>
        <span class="eyebrow">先说明</span>
        <p><b>这不是匿名匹配池。</b> 平台没有把你随机配对给别人；你们自己选择信任的笔友，用 JSON 文件异步交换语音信。文字会做基本的联系方式检查，音频内容不做审核，请只发给认识的人。</p>
      </div>
      <button type="button" class="btn btn-ghost small" @click="triggerImport">导入笔友来信</button>
      <input ref="fileInput" type="file" class="hidden-file" accept=".json,application/json" @change="onFileChange" />
    </div>

    <div v-if="loading" class="panel state-panel">正在读取本机笔友信箱…</div>
    <div v-else-if="loadError" class="panel state-panel error">{{ loadError }}</div>

    <div v-else class="penpal-layout">
      <aside v-reveal class="panel thread-panel">
        <div class="panel-head">
          <div>
            <span class="eyebrow">本机信箱</span>
            <h2 class="serif">来信线程</h2>
          </div>
          <span class="thread-count">{{ threads.length }}</span>
        </div>

        <div class="thread-actions">
          <button type="button" class="btn btn-primary small" :disabled="recording || analyzing" @click="startNewLetter">写一封新信</button>
          <button type="button" class="btn btn-ghost small" :disabled="recording || analyzing" @click="triggerImport">导入来信</button>
        </div>

        <div v-if="!threads.length" class="thread-empty">
          <p>还没有线程。先写一封邀请信，发给一个愿意用目标语言聊天的朋友。</p>
        </div>
        <div v-else class="thread-list">
          <button
            v-for="thread in threads"
            :key="thread.id"
            type="button"
            class="thread-row"
            :class="{ active: thread.id === activeThreadId && !showNew }"
            @click="selectThread(thread)"
          >
            <span class="thread-main">
              <b>{{ thread.peerName }}</b>
              <span>{{ thread.topic }} · {{ LANG_LABELS[thread.lang] }} · {{ levelLabel(thread.level) }}</span>
              <span class="thread-latest">{{ thread.latest.direction === 'received' ? '收到回信' : '等待回信' }} · {{ formatDate(thread.latest.created_at) }}</span>
            </span>
            <span class="thread-side">{{ thread.letters.length }} 封</span>
          </button>
        </div>

        <p v-if="importError" class="import-error">{{ importError }}</p>
        <p v-if="importNotice" class="import-notice">{{ importNotice }}</p>
        <p class="thread-note">文件包含录音，只发给信任的人。导入/导出都只在本机完成。</p>
      </aside>

      <main class="penpal-main">
        <section v-if="showNew" class="panel composer-panel anim-rise">
          <div class="composer-head">
            <div>
              <span class="eyebrow">写邀请信</span>
              <h2 class="serif">给未来的笔友留一个问题。</h2>
              <p>选好语种和主题，录 30–60 秒；结尾一定要用追问把话递回去。</p>
            </div>
            <span class="composer-status">{{ recordedBlob ? `${Math.round(recordedDuration)} 秒` : '未录音' }}</span>
          </div>

          <div class="form-row">
            <div class="lang-chips" role="group" aria-label="语种">
              <button
                v-for="item in (['en', 'ja', 'ko'] as const)"
                :key="item"
                type="button"
                class="chip"
                :class="{ active: lang === item }"
                :disabled="recording || analyzing"
                @click="lang = item"
              >
                {{ LANG_LABELS[item] }}
              </button>
            </div>
            <label class="inline-field">
              <span>难度</span>
              <select v-model="level" class="select-input" :disabled="recording || analyzing">
                <option value="beginner">初级</option>
                <option value="intermediate">中级</option>
                <option value="advanced">高级</option>
              </select>
            </label>
            <label class="inline-field">
              <span>主题</span>
              <select v-model="topic" class="select-input" :disabled="recording || analyzing">
                <option v-for="item in TOPICS" :key="item" :value="item">{{ item }}</option>
              </select>
            </label>
          </div>

          <label class="field-label">你的匿名昵称（可选）</label>
          <input v-model="nickname" class="text-input" maxlength="30" placeholder="例：小林 / 夜猫子" :disabled="recording || analyzing" />

          <div class="record-prompt">
            <span class="eyebrow">录音提示</span>
            <p>{{ recordPrompt }}</p>
          </div>

          <div class="record-stage">
            <button type="button" class="record-button" :class="{ recording }" :disabled="preparing || analyzing" @click="recording ? stopRecording() : startRecording()">
              <span class="record-dot" aria-hidden="true" />
              {{ preparing ? '准备麦克风…' : analyzing ? '分析中…' : recording ? '停止录音' : recordedBlob ? '重录' : '开始录音' }}
            </button>
            <div class="record-timer"><strong>{{ elapsed.toFixed(1) }}s</strong><span>/ {{ MAX_SECONDS }}s</span></div>
          </div>
          <audio v-if="composerAudioUrl" :src="composerAudioUrl" controls class="composer-audio" />

          <div class="question-block">
            <label class="field-label" for="penpal-question">结尾追问（必填）</label>
            <input
              id="penpal-question"
              v-model="question"
              class="text-input"
              maxlength="240"
              placeholder="例：你周末一般怎么安排？"
              :disabled="recording || analyzing"
            />
            <p v-if="questionError" class="field-error">{{ questionError }}</p>
            <label class="field-label" for="penpal-note">文字补充（可选）</label>
            <textarea id="penpal-note" v-model="note" class="answer-textarea" maxlength="500" rows="2" placeholder="给对方留一句上下文，比如你为什么想练这个主题。" />
          </div>

          <div v-if="privacy.length" class="privacy-warning">
            <b>导出前请先删掉这些信息：</b>
            <span v-for="item in privacy" :key="item">{{ item }}</span>
          </div>
          <p v-if="recordedBlob && recordedDuration < 10" class="field-error">录音至少 10 秒才能导出。</p>
          <p v-if="error" class="field-error" role="alert">{{ error }}</p>

          <div class="composer-actions">
            <button type="button" class="btn btn-primary" :disabled="!canExport" @click="exportLetter">导出邀请信</button>
            <button type="button" class="btn btn-ghost" :disabled="recording || analyzing" @click="triggerImport">导入朋友来信</button>
          </div>
          <p class="composer-note">导出后把这个 JSON 文件发给朋友。文件里只有匿名昵称、主题、追问、文字补充和录音，不包含账号信息。</p>
        </section>

        <template v-else-if="activeThread && latestLetter">
          <section v-reveal="{ delay: 40 }" class="panel thread-panel-main">
            <div class="thread-head">
              <div>
                <div class="meta-line">
                  <span class="eyebrow">语音笔友</span>
                  <span class="meta-pill">{{ LANG_LABELS[activeThread.lang] }}</span>
                  <span class="meta-pill">{{ levelLabel(activeThread.level) }}</span>
                  <span class="meta-pill">{{ activeThread.topic }}</span>
                </div>
                <h2 class="serif">{{ activeThread.peerName }}</h2>
                <p class="thread-sub">线程 {{ shortId(activeThread.id) }} · {{ activeLetters.length }} 封语音信 · 只在本机保存</p>
              </div>
              <div class="thread-head-actions">
                <button type="button" class="btn btn-ghost small" :disabled="recording || analyzing" @click="startNewLetter">写新信</button>
                <button type="button" class="btn btn-ghost small" :disabled="recording || analyzing" @click="triggerImport">导入新回信</button>
              </div>
            </div>

            <div class="letter-list">
              <article v-for="letter in activeLetters" :key="letter.id" class="letter-card" :class="letter.direction">
                <div class="letter-head">
                  <div>
                    <span class="direction-chip">{{ letter.direction === 'sent' ? '我发出的' : '收到的' }}</span>
                    <b>{{ letter.nickname }}</b>
                    <span class="letter-date">{{ formatDate(letter.created_at) }}</span>
                  </div>
                  <span class="letter-duration">{{ Math.round(letter.duration_sec) }} 秒</span>
                </div>
                <p class="letter-question">{{ letter.question }}</p>
                <p v-if="letter.note" class="letter-note">{{ letter.note }}</p>
                <audio v-if="urlFor(letter)" :src="urlFor(letter)" controls class="letter-audio" />
                <div v-if="letter.direction === 'sent'" class="letter-actions">
                  <button type="button" class="mini-play" @click="exportExisting(letter)">再次导出这封</button>
                </div>
              </article>
            </div>
          </section>

          <section v-if="canReply" class="panel reply-panel anim-rise">
            <div class="composer-head">
              <div>
                <span class="eyebrow">回信</span>
                <h2 class="serif">回应 {{ peerName }}，再留一个追问。</h2>
                <p>录 30–60 秒；先回应对方信里的一个点，结尾必须问一个问题。</p>
              </div>
              <span class="composer-status">{{ recordedBlob ? `${Math.round(recordedDuration)} 秒` : '未录音' }}</span>
            </div>

            <div class="record-stage">
              <button type="button" class="record-button" :class="{ recording }" :disabled="preparing || analyzing" @click="recording ? stopRecording() : startRecording()">
                <span class="record-dot" aria-hidden="true" />
                {{ preparing ? '准备麦克风…' : analyzing ? '分析中…' : recording ? '停止录音' : recordedBlob ? '重录' : '开始录音' }}
              </button>
              <div class="record-timer"><strong>{{ elapsed.toFixed(1) }}s</strong><span>/ {{ MAX_SECONDS }}s</span></div>
            </div>
            <audio v-if="composerAudioUrl" :src="composerAudioUrl" controls class="composer-audio" />

            <label class="field-label" for="reply-question">给对方的追问（必填）</label>
            <input id="reply-question" v-model="question" class="text-input" maxlength="240" placeholder="例：你那里现在是什么天气？" :disabled="recording || analyzing" />
            <p v-if="questionError" class="field-error">{{ questionError }}</p>
            <label class="field-label" for="reply-note">文字补充（可选）</label>
            <textarea id="reply-note" v-model="note" class="answer-textarea" maxlength="500" rows="2" placeholder="可不填；录音里能说清就不用写。" />

            <div v-if="privacy.length" class="privacy-warning">
              <b>导出前请先删掉这些信息：</b>
              <span v-for="item in privacy" :key="item">{{ item }}</span>
            </div>
            <p v-if="recordedBlob && recordedDuration < 10" class="field-error">录音至少 10 秒才能导出。</p>
            <p v-if="error" class="field-error" role="alert">{{ error }}</p>
            <div class="composer-actions">
              <button type="button" class="btn btn-primary" :disabled="!canExport" @click="exportLetter">导出回信</button>
            </div>
            <p class="composer-note">导出后把 JSON 文件发回给 {{ peerName }}；对方导入后才能继续。</p>
          </section>

          <section v-else class="panel waiting-panel anim-rise">
            <span class="eyebrow">等待回信</span>
            <h2 class="serif">你的语音信已经发出。</h2>
            <p>等对方导入并回信后，用同一个 JSON 文件发回来；你在“导入回信”里打开就能继续。</p>
            <div class="waiting-actions">
              <button type="button" class="btn btn-primary" @click="triggerImport">导入对方的回信</button>
              <button type="button" class="btn btn-ghost" :disabled="recording || analyzing" @click="startNewLetter">再写一封新信</button>
            </div>
          </section>
        </template>

        <section v-else class="panel empty-penpal anim-rise">
          <span class="eyebrow">开始第一封</span>
          <h2 class="serif">写一封，或者导入朋友的信。</h2>
          <p>平台不做随机匹配；你们自己选择笔友，用文件异步交换语音。这样没有公开用户池，也没有陌生人消息。</p>
          <div class="waiting-actions">
            <button type="button" class="btn btn-primary" @click="startNewLetter">写第一封</button>
            <button type="button" class="btn btn-ghost" @click="triggerImport">导入来信</button>
          </div>
        </section>
      </main>
    </div>
  </section>
</template>

<style scoped>
.penpal-page {
  max-width: 1120px;
  margin: 0 auto;
}

.invite-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 18px;
  border-left: 3px solid var(--blue);
  background: var(--blue-soft);
}

.invite-notice p {
  max-width: 780px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--ink-soft);
}

.invite-notice .eyebrow {
  display: block;
  margin-bottom: 4px;
}

.hidden-file {
  display: none;
}

.penpal-layout {
  display: grid;
  grid-template-columns: minmax(270px, 320px) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
  margin-top: 16px;
}

.thread-panel {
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

.thread-count,
.composer-status {
  font-size: 10.5px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 3px 8px;
  white-space: nowrap;
}

.thread-actions {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
  margin-top: 13px;
}

.thread-empty {
  margin-top: 13px;
  padding: 11px;
  border-radius: 9px;
  background: var(--surface-2);
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.thread-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 11px;
  max-height: 500px;
  overflow-y: auto;
}

.thread-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  color: var(--ink);
  padding: 9px 10px;
  text-align: left;
  font-family: inherit;
  cursor: pointer;
}

.thread-row:hover {
  border-color: var(--jade);
}

.thread-row.active {
  border-color: var(--jade-line);
  background: var(--jade-soft);
}

.thread-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.thread-main b {
  font-size: 12.5px;
}

.thread-main span {
  font-size: 10px;
  color: var(--ink-faint);
}

.thread-latest {
  color: var(--ink-soft) !important;
}

.thread-side {
  flex-shrink: 0;
  color: var(--jade-deep);
  font-size: 10px;
}

.import-error,
.import-notice {
  margin-top: 9px;
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 11px;
  line-height: 1.55;
}

.import-error {
  border: 1px solid var(--danger-line);
  background: var(--danger-soft);
  color: var(--danger-ink);
}

.import-notice {
  border: 1px solid var(--success-line);
  background: var(--success-soft);
  color: var(--jade-deep);
}

.thread-note {
  margin-top: 11px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.penpal-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.composer-panel,
.thread-panel-main,
.reply-panel,
.waiting-panel,
.empty-penpal {
  padding: 22px 24px;
}

.composer-head,
.thread-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.composer-head h2,
.thread-head h2 {
  font-size: 25px;
  margin: 5px 0 5px;
}

.composer-head p,
.thread-head p {
  font-size: 12px;
  line-height: 1.65;
  color: var(--ink-soft);
}

.form-row {
  display: flex;
  gap: 10px 16px;
  flex-wrap: wrap;
  align-items: flex-end;
  margin-top: 16px;
}

.lang-chips {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

.inline-field {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--ink-faint);
}

.inline-field .select-input {
  min-width: 100px;
}

.field-label {
  display: block;
  margin: 14px 0 6px;
  font-size: 12px;
  color: var(--ink-soft);
}

.field-error {
  margin-top: 5px;
  font-size: 11px;
  color: var(--danger);
}

.record-prompt {
  margin-top: 15px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--jade-line);
  background: var(--jade-soft);
}

.record-prompt p {
  margin-top: 4px;
  font-family: var(--serif);
  font-size: 18px;
  line-height: 1.55;
}

.record-stage {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 14px;
}

.record-button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--jade);
  border-radius: 999px;
  background: var(--jade);
  color: var(--on-jade);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  padding: 10px 17px;
  cursor: pointer;
}

.record-button:disabled {
  opacity: 0.55;
  cursor: default;
}

.record-button.recording {
  background: var(--danger);
  border-color: var(--danger);
}

.record-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}

.record-button.recording .record-dot {
  animation: pulse 1.1s infinite;
}

@keyframes pulse {
  50% {
    box-shadow: 0 0 0 6px var(--danger-focus);
  }
}

.record-timer {
  display: flex;
  align-items: baseline;
  gap: 4px;
  font-size: 11px;
  color: var(--ink-faint);
}

.record-timer strong {
  font-family: var(--serif);
  font-size: 22px;
  color: var(--jade-deep);
  font-variant-numeric: tabular-nums;
}

.composer-audio {
  width: 100%;
  height: 32px;
  margin-top: 8px;
}

.question-block {
  margin-top: 4px;
}

.answer-textarea {
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--paper);
  color: var(--ink);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.6;
  padding: 9px 11px;
  resize: vertical;
}

.answer-textarea:focus {
  outline: none;
  border-color: var(--jade);
  box-shadow: var(--focus-shadow);
}

.privacy-warning {
  margin-top: 11px;
  padding: 9px 11px;
  border-radius: 8px;
  border: 1px solid var(--warning-line);
  background: var(--warning-soft);
  font-size: 11px;
  line-height: 1.6;
  color: var(--amber-ink);
}

.privacy-warning b {
  display: block;
  margin-bottom: 2px;
}

.privacy-warning span {
  display: block;
}

.composer-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  margin-top: 14px;
}

.composer-note {
  margin-top: 8px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.thread-head-actions {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.meta-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.meta-pill {
  font-size: 10.5px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 2px 7px;
}

.thread-sub {
  font-size: 11px;
  color: var(--ink-faint);
}

.letter-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
  margin-top: 16px;
}

.letter-card {
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--paper);
}

.letter-card.sent {
  border-left: 3px solid var(--jade);
}

.letter-card.received {
  border-left: 3px solid var(--blue);
}

.letter-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
}

.letter-head > div {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.direction-chip {
  font-size: 9.5px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 1px 6px;
}

.letter-date,
.letter-duration {
  font-size: 10px;
  color: var(--ink-faint);
}

.letter-question {
  margin-top: 8px;
  font-family: var(--serif);
  font-size: 17px;
  line-height: 1.55;
}

.letter-note {
  margin-top: 4px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.letter-audio {
  width: 100%;
  height: 30px;
  margin-top: 7px;
}

.letter-actions {
  margin-top: 6px;
}

.mini-play {
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--jade-deep);
  border-radius: 6px;
  padding: 2px 7px;
  font-family: inherit;
  font-size: 10.5px;
  cursor: pointer;
}

.waiting-panel,
.empty-penpal {
  color: var(--ink-soft);
}

.waiting-panel h2,
.empty-penpal h2 {
  font-size: 25px;
  margin: 7px 0 7px;
  color: var(--ink);
}

.waiting-panel p,
.empty-penpal p {
  font-size: 12.5px;
  line-height: 1.7;
}

.waiting-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 13px;
}

.btn.small {
  padding: 6px 12px;
  font-size: 12px;
}

@media (max-width: 900px) {
  .penpal-layout {
    grid-template-columns: 1fr;
  }

  .thread-panel {
    position: static;
  }

  .thread-list {
    max-height: 280px;
  }

  .invite-notice {
    align-items: flex-start;
    flex-direction: column;
  }
}

@media (max-width: 680px) {
  .composer-panel,
  .thread-panel-main,
  .reply-panel,
  .waiting-panel,
  .empty-penpal {
    padding: 18px 16px;
  }

  .composer-head,
  .thread-head {
    flex-direction: column;
  }

  .thread-head-actions {
    justify-content: flex-start;
  }

  .record-stage {
    align-items: flex-start;
    flex-direction: column;
  }

  .composer-head h2,
  .thread-head h2 {
    font-size: 22px;
  }
}
</style>