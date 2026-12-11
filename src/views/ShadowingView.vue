<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { toast } from '@/composables/useFeedback'
import { speakAtRate, stopSpeaking } from '@/utils/speech'
import { analyzeRecordedBlob } from '@/utils/audio'
import { buildShadowingFeedback, type ShadowingFeedback } from '@/utils/shadowing'
import {
  getLatestSpeakingTake,
  saveSpeakingTake,
  sentenceStorageKey,
  type SpeakingTake
} from '@/utils/speakingStore'

interface SentenceItem {
  key: string
  text: string
  source: string
}

interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike

const SCENE_LABELS: Record<string, string> = {
  restaurant: '餐厅点餐',
  interview: '求职面试',
  travel: '旅行出行',
  daily: '日常闲聊'
}

const STARTER_SENTENCES = [
  "I'd like a table for two, please.",
  'The train leaves at thirteen thirty.',
  'Could you tell me how to get to the station?',
  "I'd like to return this shirt because it doesn't fit.",
  'She likes hiking, swimming, and cycling.',
  'I think this ship will leave at seven.'
]

const MAX_RECORD_SECONDS = 15
const route = useRoute()
const sentences = ref<SentenceItem[]>([])
const selectedKey = ref('')
const customText = ref('')
const recording = ref(false)
const preparing = ref(false)
const analyzing = ref(false)
const elapsed = ref(0)
const livePeaks = ref<number[]>(Array(36).fill(0.04))
const recognizedTranscript = ref('')
const recognitionNote = ref('')
const error = ref('')
const result = ref<ShadowingFeedback | null>(null)
const detailOpen = ref(false)
const hintVisible = ref(false)
const hintText = ref('')
const currentTake = ref<SpeakingTake | null>(null)
const previousTake = ref<SpeakingTake | null>(null)
const historyTake = ref<SpeakingTake | null>(null)
const currentAudioUrl = ref('')
const previousAudioUrl = ref('')
const historyAudioUrl = ref('')
const resultPanel = ref<HTMLElement | null>(null)
const detailPanel = ref<HTMLElement | null>(null)

let mediaRecorder: MediaRecorder | null = null
let mediaStream: MediaStream | null = null
let audioContext: AudioContext | null = null
let analyser: AnalyserNode | null = null
let recognition: SpeechRecognitionLike | null = null
let recordedChunks: BlobPart[] = []
let startedAt = 0
let liveTimer: number | undefined
let autoStopTimer: number | undefined
let hintTimer: number | undefined
let finalizeTimer: number | undefined
let finalizeInFlight = false
let disposed = false
let recordingTarget = ''
let recordingKey = ''

const targetSentence = computed(() => sentences.value.find((item) => item.key === selectedKey.value)?.text ?? '')
const targetSource = computed(() => sentences.value.find((item) => item.key === selectedKey.value)?.source ?? '')
const recordSupported = computed(
  () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && 'MediaRecorder' in window
)
const recognitionSupported = computed(() => Boolean(getRecognitionCtor()))

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

function revokeUrl(value: string): string {
  if (value) URL.revokeObjectURL(value)
  return ''
}

function addSentence(text: string, source: string): string {
  const trimmed = text.trim()
  const key = sentenceStorageKey(trimmed)
  if (!sentences.value.some((item) => item.key === key)) {
    sentences.value.push({ key, text: trimmed, source })
  }
  return key
}

function collectAiSentences(): SentenceItem[] {
  const items: SentenceItem[] = []
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const storageKey = localStorage.key(index)
      if (!storageKey?.startsWith('linguanote.ai.chat.en.')) continue
      const scene = storageKey.split('.').pop() ?? ''
      const raw = localStorage.getItem(storageKey)
      if (!raw) continue
      const parsed = JSON.parse(raw) as Array<{ role?: string; content?: string }>
      if (!Array.isArray(parsed)) continue
      for (const message of parsed) {
        if (message.role !== 'assistant' || typeof message.content !== 'string') continue
        const clean = message.content.split('【纠错】')[0]
        const parts = clean
          .split(/(?<=[.!?])\s+/)
          .map((part) => part.trim())
          .filter((part) => part.length >= 12 && part.length <= 140)
        for (const part of parts) {
          items.push({ key: sentenceStorageKey(part), text: part, source: `AI 对话 · ${SCENE_LABELS[scene] ?? scene}` })
        }
      }
    }
  } catch {
    // localStorage is best-effort
  }
  return items
}

function resetTakeState() {
  result.value = null
  detailOpen.value = false
  hintVisible.value = false
  hintText.value = ''
  recognizedTranscript.value = ''
  recognitionNote.value = ''
  error.value = ''
  elapsed.value = 0
  livePeaks.value = Array(36).fill(0.04)
  currentTake.value = null
  previousTake.value = null
  currentAudioUrl.value = revokeUrl(currentAudioUrl.value)
  previousAudioUrl.value = revokeUrl(previousAudioUrl.value)
}

async function loadHistory(key: string) {
  historyTake.value = null
  historyAudioUrl.value = revokeUrl(historyAudioUrl.value)
  if (!key) return
  try {
    const take = await getLatestSpeakingTake(key)
    if (selectedKey.value !== key) return
    historyTake.value = take
    if (take) historyAudioUrl.value = URL.createObjectURL(take.audio)
  } catch {
    // IndexedDB is optional; the page still works without history.
  }
}

function applyCustomSentence() {
  const text = customText.value.trim()
  if (text.length < 4) {
    toast.warning('至少输入一个完整一点的句子')
    return
  }
  const key = addSentence(text, '自定义句子')
  customText.value = ''
  if (selectedKey.value === key) {
    resetTakeState()
    void loadHistory(key)
  } else {
    selectedKey.value = key
  }
}

function playTarget(rate = 0.92) {
  if (recording.value || preparing.value || analyzing.value) return
  if (!targetSentence.value) return
  speakAtRate(targetSentence.value, 'en', rate)
}

function playWord(word: string) {
  if (!word) return
  speakAtRate(word, 'en', 0.85)
}

function openDetails() {
  hintVisible.value = false
  if (hintTimer) window.clearTimeout(hintTimer)
  detailOpen.value = true
  void nextTick(() => {
    detailPanel.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function showHint(text: string) {
  hintText.value = text
  hintVisible.value = true
  if (hintTimer) window.clearTimeout(hintTimer)
  hintTimer = window.setTimeout(() => {
    hintVisible.value = false
  }, 3000)
}

function pushLivePeak() {
  if (!analyser) return
  const data = new Uint8Array(analyser.fftSize)
  analyser.getByteTimeDomainData(data)
  let peak = 0
  for (const value of data) peak = Math.max(peak, Math.abs(value - 128) / 128)
  livePeaks.value = [...livePeaks.value.slice(1), Math.max(0.04, peak)]
}

function stopStream() {
  mediaStream?.getTracks().forEach((track) => track.stop())
  mediaStream = null
  if (audioContext) {
    void audioContext.close().catch(() => undefined)
    audioContext = null
  }
  analyser = null
}

function clearRecordingTimers() {
  if (liveTimer) window.clearInterval(liveTimer)
  if (autoStopTimer) window.clearTimeout(autoStopTimer)
  liveTimer = undefined
  autoStopTimer = undefined
}

function startRecognition() {
  const Ctor = getRecognitionCtor()
  if (!Ctor) {
    recognitionNote.value = '当前浏览器不支持语音识别，本次只保留录音、波形与时长。'
    return
  }
  try {
    recognition = new Ctor()
    recognition.lang = 'en-US'
    recognition.interimResults = true
    recognition.continuous = true
    recognition.onresult = (event) => {
      let text = ''
      for (let index = 0; index < event.results.length; index += 1) {
        text += `${event.results[index][0]?.transcript ?? ''} `
      }
      recognizedTranscript.value = text.trim()
    }
    recognition.onerror = (event) => {
      if (event.error === 'no-speech') {
        recognitionNote.value = '没有听到清晰语音，请靠近麦克风再试一次。'
      } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        recognitionNote.value = '语音识别没有获得授权，本次只保留录音与波形。'
      } else {
        recognitionNote.value = '语音识别中断，本次仍会给出录音节奏反馈。'
      }
    }
    recognition.onend = () => {
      // The user stops the recorder explicitly; recognition ending early keeps the audio.
    }
    recognition.start()
  } catch {
    recognition = null
    recognitionNote.value = '语音识别启动失败，本次只保留录音与波形。'
  }
}

function scheduleFinalize() {
  if (disposed) return
  if (finalizeTimer) window.clearTimeout(finalizeTimer)
  finalizeTimer = window.setTimeout(() => {
    void finalizeTake()
  }, 650)
}

async function finalizeTake() {
  if (disposed || finalizeInFlight) return
  if (!recordedChunks.length) {
    error.value = '录音太短，没有可分析的音频。请按住说完一整句。'
    return
  }
  finalizeInFlight = true
  analyzing.value = true
  const target = recordingTarget
  const key = recordingKey
  const chunks = recordedChunks
  recordedChunks = []
  error.value = ''
  try {
    const blob = new Blob(chunks, { type: mediaRecorder?.mimeType || 'audio/webm' })
    const analysis = await analyzeRecordedBlob(blob)
    if (disposed) return
    const feedback = buildShadowingFeedback({
      target,
      transcript: recognizedTranscript.value,
      durationSec: analysis.durationSec,
      pauseCount: analysis.pauseCount,
      lang: 'en'
    })
    const previous = await getLatestSpeakingTake(key).catch(() => null)
    const take: SpeakingTake = {
      sentence_key: key,
      sentence: target,
      lang: 'en',
      transcript: recognizedTranscript.value || '（未识别到）',
      score: feedback.score,
      duration_sec: analysis.durationSec,
      pause_count: analysis.pauseCount,
      peaks: analysis.peaks,
      created_at: new Date().toISOString(),
      audio: blob
    }
    let persisted = true
    try {
      await saveSpeakingTake(take)
    } catch {
      persisted = false
      toast.warning('录音已生成，但未能保存到本机录音库')
    }

    currentAudioUrl.value = revokeUrl(currentAudioUrl.value)
    previousAudioUrl.value = revokeUrl(previousAudioUrl.value)
    historyAudioUrl.value = revokeUrl(historyAudioUrl.value)
    currentAudioUrl.value = URL.createObjectURL(blob)
    previousTake.value = previous
    if (previous) previousAudioUrl.value = URL.createObjectURL(previous.audio)
    historyTake.value = persisted ? take : historyTake.value
    if (persisted) historyAudioUrl.value = URL.createObjectURL(blob)

    result.value = feedback
    currentTake.value = take
    elapsed.value = analysis.durationSec
    showHint(feedback.topHint)
    await nextTick()
    resultPanel.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '录音分析失败，请再试一次'
  } finally {
    finalizeInFlight = false
    analyzing.value = false
    finalizeTimer = undefined
  }
}

async function startRecording() {
  if (recording.value || preparing.value || analyzing.value) return
  if (!targetSentence.value) {
    toast.warning('先选择一个句子')
    return
  }
  if (!recordSupported.value) {
    error.value = '当前浏览器不支持麦克风录音，请使用最新版 Chrome 或 Edge。'
    return
  }
  stopSpeaking()
  resetTakeState()
  recognitionNote.value = recognitionSupported.value ? '' : '当前浏览器不支持语音识别，本次只保留录音、波形与时长。'
  preparing.value = true
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    })
    audioContext = new AudioContext()
    await audioContext.resume()
    const source = audioContext.createMediaStreamSource(mediaStream)
    analyser = audioContext.createAnalyser()
    analyser.fftSize = 1024
    source.connect(analyser)

    const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
    const mimeType = preferredTypes.find((type) => MediaRecorder.isTypeSupported(type))
    mediaRecorder = mimeType ? new MediaRecorder(mediaStream, { mimeType }) : new MediaRecorder(mediaStream)
    recordedChunks = []
    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) recordedChunks.push(event.data)
    }
    mediaRecorder.onstop = () => {
      stopStream()
      clearRecordingTimers()
      scheduleFinalize()
    }
    recordingTarget = targetSentence.value
    recordingKey = selectedKey.value
    recording.value = true
    preparing.value = false
    elapsed.value = 0
    livePeaks.value = Array(36).fill(0.04)
    recognizedTranscript.value = ''
    startedAt = performance.now()
    liveTimer = window.setInterval(() => {
      elapsed.value = Math.min(MAX_RECORD_SECONDS, (performance.now() - startedAt) / 1000)
      pushLivePeak()
    }, 100)
    autoStopTimer = window.setTimeout(() => stopRecording(), MAX_RECORD_SECONDS * 1000)
    mediaRecorder.start(250)
    startRecognition()
  } catch (err) {
    preparing.value = false
    recording.value = false
    clearRecordingTimers()
    stopStream()
    const name = err instanceof DOMException ? err.name : ''
    if (name === 'NotAllowedError') {
      error.value = '麦克风权限被拒绝。请在浏览器地址栏的权限设置里允许麦克风后重试。'
    } else if (name === 'NotFoundError') {
      error.value = '没有找到可用麦克风，请检查设备连接。'
    } else {
      error.value = err instanceof Error ? err.message : '录音启动失败，请检查麦克风权限。'
    }
  }
}

function stopRecording() {
  if (!recording.value) return
  recording.value = false
  clearRecordingTimers()
  try {
    recognition?.stop()
  } catch {
    recognition = null
  }
  try {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop()
    else scheduleFinalize()
  } catch {
    scheduleFinalize()
  }
}

watch(selectedKey, (key) => {
  resetTakeState()
  void loadHistory(key)
})

onMounted(() => {
  for (const sentence of STARTER_SENTENCES) addSentence(sentence, '内置练习句')
  for (const item of collectAiSentences().slice(0, 20)) {
    addSentence(item.text, item.source)
  }
  const fromQuery = typeof route.query.text === 'string' ? route.query.text.trim() : ''
  if (fromQuery.length >= 4 && fromQuery.length <= 240) {
    selectedKey.value = addSentence(fromQuery, '来自真实场景')
  } else {
    selectedKey.value = sentences.value[0]?.key ?? ''
  }
})

onBeforeUnmount(() => {
  disposed = true
  recording.value = false
  clearRecordingTimers()
  if (hintTimer) window.clearTimeout(hintTimer)
  if (finalizeTimer) window.clearTimeout(finalizeTimer)
  try {
    recognition?.stop()
  } catch {
    // ignore
  }
  try {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop()
  } catch {
    // ignore
  }
  stopStream()
  stopSpeaking()
  revokeUrl(currentAudioUrl.value)
  revokeUrl(previousAudioUrl.value)
  revokeUrl(historyAudioUrl.value)
})

function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function barHeight(value: number): string {
  return `${Math.max(3, Math.round(value * 100))}%`
}
</script>

<template>
  <section class="shadowing-page">
    <div class="page-head">
      <p class="eyebrow">跟读纠错 · 英语</p>
      <h1 class="serif">把“读错了”，拆成“哪里错、怎么改”。</h1>
      <p class="sub">录一句，3 秒提示先告诉你最该改的地方；点开看原因、最小对立对和两次波形对比。</p>
    </div>

    <Transition name="hint">
      <button v-if="hintVisible" type="button" class="hint-pop" aria-live="assertive" @click="openDetails">
        <span class="hint-kicker">3 秒提示</span>
        <span class="hint-text">{{ hintText }}</span>
        <span class="hint-more">查看为什么 →</span>
      </button>
    </Transition>

    <div class="work-grid">
      <section v-reveal class="panel setup-panel">
        <div class="panel-head">
          <div>
            <span class="eyebrow">练习句</span>
            <h2 class="serif">先选一句，再开口。</h2>
          </div>
          <span class="source-chip">{{ targetSource }}</span>
        </div>

        <label class="field-label" for="shadowing-sentence">从 AI 对话或内置句中选择</label>
        <select id="shadowing-sentence" v-model="selectedKey" class="select-input sentence-select" :disabled="recording || preparing">
          <option v-for="item in sentences" :key="item.key" :value="item.key">{{ item.text }}</option>
        </select>

        <div class="custom-row">
          <input
            v-model="customText"
            class="text-input"
            placeholder="也可以粘贴一句想练的英语…"
            :disabled="recording || preparing"
            @keydown.enter="applyCustomSentence"
          />
          <button class="btn btn-ghost" :disabled="recording || preparing" @click="applyCustomSentence">使用这句</button>
        </div>

        <div class="target-card">
          <span class="target-label">目标句</span>
          <p class="target-text" lang="en">{{ targetSentence }}</p>
          <div class="target-actions">
            <button class="btn btn-ghost small" :disabled="recording || preparing" @click="playTarget(0.95)">正常示范</button>
            <button class="btn btn-ghost small" :disabled="recording || preparing" @click="playTarget(0.8)">0.8x 慢速</button>
          </div>
        </div>

        <div class="record-area">
          <button
            type="button"
            class="record-button"
            :class="{ recording }"
            :disabled="preparing || analyzing || !recordSupported"
            @click="recording ? stopRecording() : startRecording()"
          >
            <span class="record-dot" aria-hidden="true" />
            {{ analyzing ? '分析中…' : preparing ? '准备麦克风…' : recording ? '停止并评分' : '开始跟读' }}
          </button>
          <div class="record-meta">
            <span>{{ elapsed.toFixed(1) }}s / {{ MAX_RECORD_SECONDS }}s</span>
            <span v-if="recording" class="recording-label">正在录音 · 请读完整句</span>
          </div>
          <div class="live-wave" aria-hidden="true">
            <span v-for="(peak, index) in livePeaks" :key="index" :style="{ height: barHeight(peak) }" />
          </div>
          <p v-if="recognizedTranscript" class="live-transcript">识别：{{ recognizedTranscript }}</p>
          <p v-if="recognitionNote" class="note-line">{{ recognitionNote }}</p>
          <p v-if="!recordSupported" class="note-line error">当前浏览器不支持录音，请使用最新版 Chrome 或 Edge。</p>
          <p v-if="error" class="note-line error">{{ error }}</p>
          <p class="record-hint">首次使用需要允许麦克风。录音只保存在本机 IndexedDB，评分不上传音频。</p>
        </div>

        <div v-if="historyTake" class="history-row">
          <div>
            <span class="eyebrow">上一次</span>
            <p>{{ historyTake.score }} 分 · {{ formatTime(historyTake.created_at) }}</p>
          </div>
          <audio v-if="historyAudioUrl" :src="historyAudioUrl" controls class="history-audio" />
        </div>
        <RouterLink
          v-if="selectedKey"
          class="timeline-entry"
          :to="{ name: 'timeline', query: { key: selectedKey } }"
        >查看这句的成长时间轴 →</RouterLink>
      </section>

      <section v-if="result" ref="resultPanel" class="panel result-panel anim-rise">
        <div class="result-top">
          <div class="score-box">
            <b>{{ result.score }}</b>
            <span>近似分</span>
          </div>
          <div class="result-headline">
            <span class="eyebrow">本次跟读</span>
            <h2 class="serif">{{ result.score >= 85 ? '很接近了。' : result.score >= 60 ? '方向对了，再修一处。' : '先把句子读完整。' }}</h2>
            <p>{{ result.summary }}</p>
          </div>
          <button type="button" class="btn btn-ghost small replay-button" :disabled="recording || preparing || analyzing" @click="startRecording">
            再录一次
          </button>
        </div>

        <div class="result-actions">
          <button class="btn btn-ghost small" @click="openDetails">查看为什么</button>
          <button class="btn btn-ghost small" @click="playTarget(0.8)">听 0.8x 示范</button>
          <span class="result-source">来源：{{ targetSource }}</span>
        </div>

        <p class="transcript-line">
          <span>识别文本</span>
          <b lang="en">{{ currentTake?.transcript || '（未识别到）' }}</b>
        </p>

        <div v-if="detailOpen" ref="detailPanel" class="detail-panel">
          <div class="detail-head">
            <h3>为什么是这个分数</h3>
            <button type="button" class="text-button" @click="detailOpen = false">收起</button>
          </div>

          <div v-if="result.issues.length" class="issue-list">
            <article v-for="issue in result.issues" :key="`${issue.kind}-${issue.title}`" class="issue-item" :class="issue.kind">
              <span class="issue-kind">{{ issue.kind === 'confusion' ? '易混' : issue.kind === 'missing' ? '漏词' : issue.kind === 'extra' ? '多词' : issue.kind === 'pace' ? '语速' : issue.kind === 'pause' ? '停顿' : '没听到' }}</span>
              <div>
                <b>{{ issue.title }}</b>
                <p>{{ issue.detail }}</p>
              </div>
            </article>
          </div>
          <div v-else class="issue-success">
            <b>识别文本与目标句一致。</b>
            <p>再从节奏和重音上打磨一次，录第二遍看波形变化。</p>
          </div>

          <div v-if="result.diff.missing.length || result.diff.extra.length" class="diff-row">
            <span v-if="result.diff.missing.length" class="diff-chip missing">漏：{{ result.diff.missing.join('、') }}</span>
            <span v-if="result.diff.extra.length" class="diff-chip extra">多：{{ result.diff.extra.join('、') }}</span>
          </div>

          <div v-if="result.pairs.length" class="pair-section">
            <h3>最小对立对</h3>
            <p class="section-note">先分别听两个词，再回到句子里读。点击词即可朗读。</p>
            <div class="pair-grid">
              <article v-for="pair in result.pairs" :key="`${pair.a}-${pair.b}`" class="pair-card">
                <div class="pair-words">
                  <button type="button" @click="playWord(pair.a)">{{ pair.a }}</button>
                  <span>vs</span>
                  <button type="button" @click="playWord(pair.b)">{{ pair.b }}</button>
                </div>
                <p>{{ pair.tip }}</p>
              </article>
            </div>
          </div>

          <div v-if="result.stressTips.length" class="stress-section">
            <h3>重音提示</h3>
            <div class="stress-list">
              <article v-for="tip in result.stressTips" :key="tip.word" class="stress-item">
                <button type="button" @click="playWord(tip.word)">{{ tip.word }}</button>
                <p>{{ tip.tip }}</p>
              </article>
            </div>
          </div>

          <div class="wave-compare">
            <div class="wave-block">
              <div class="wave-head">
                <b>这一次</b>
                <span v-if="currentTake">{{ Math.round(currentTake.duration_sec * 10) / 10 }}s · 停顿 {{ currentTake.pause_count }} 次</span>
              </div>
              <div class="wave" aria-hidden="true">
                <span v-for="(peak, index) in currentTake?.peaks ?? []" :key="index" :style="{ height: barHeight(peak) }" />
              </div>
              <audio v-if="currentAudioUrl" :src="currentAudioUrl" controls class="audio-player" />
            </div>
            <div v-if="previousTake" class="wave-block previous">
              <div class="wave-head">
                <b>上一次</b>
                <span>{{ previousTake.score }} 分 · {{ formatTime(previousTake.created_at) }}</span>
              </div>
              <div class="wave" aria-hidden="true">
                <span v-for="(peak, index) in previousTake.peaks" :key="index" :style="{ height: barHeight(peak) }" />
              </div>
              <audio v-if="previousAudioUrl" :src="previousAudioUrl" controls class="audio-player" />
            </div>
            <div v-else class="wave-empty">
              <b>这是本句的第一次录音。</b>
              <p>再录一次，我会把两次波形并排放，方便你看停顿和语流的变化。</p>
            </div>
          </div>

          <p class="disclaimer">
            评分基于浏览器语音识别与录音节奏，用于发现可解释的问题，不是音素级发音测评；重要发音仍建议找真人老师确认。
          </p>
        </div>
      </section>

      <section v-else class="panel empty-result anim-rise">
        <span class="eyebrow">等待第一次跟读</span>
        <h2 class="serif">先听一遍，再按下录音。</h2>
        <p>第一次会建立本句的声音基线；第二次开始，结果里会同时出现两次波形，方便比较停顿和语流。</p>
        <ul>
          <li>提示只保留 3 秒，不打断你继续练。</li>
          <li>点“查看为什么”能看到漏词、易混词和重音。</li>
          <li>录音只保存在本机，不上传音频。</li>
        </ul>
      </section>
    </div>
  </section>
</template>

<style scoped>
.shadowing-page {
  max-width: 1120px;
  margin: 0 auto;
}

.hint-pop {
  position: fixed;
  top: 80px;
  left: 50%;
  z-index: 65;
  width: min(560px, calc(100vw - 32px));
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  text-align: left;
  border: 1px solid var(--line-strong);
  border-radius: 14px;
  background: var(--toast-bg);
  color: var(--toast-ink);
  box-shadow: var(--shadow);
  padding: 12px 16px;
  cursor: pointer;
  font-family: inherit;
}

.hint-kicker {
  font-size: 10px;
  letter-spacing: 0.12em;
  color: var(--jade-mid);
  font-weight: 700;
}

.hint-text {
  font-size: 13px;
  line-height: 1.55;
}

.hint-more {
  font-size: 11.5px;
  color: var(--jade-mid);
}

.hint-enter-active,
.hint-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.hint-enter-from,
.hint-leave-to {
  opacity: 0;
  transform: translate(-50%, -8px);
}

.work-grid {
  display: grid;
  grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
  gap: 16px;
  align-items: start;
}

.setup-panel,
.result-panel,
.empty-result {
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

.source-chip {
  font-size: 11px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 3px 9px;
  white-space: nowrap;
}

.field-label {
  display: block;
  font-size: 12px;
  color: var(--ink-soft);
  margin: 18px 0 7px;
}

.sentence-select {
  width: 100%;
}

.custom-row {
  display: flex;
  gap: 8px;
  margin-top: 9px;
}

.custom-row .text-input {
  flex: 1;
  min-width: 0;
}

.target-card {
  margin-top: 18px;
  padding: 17px 18px;
  border-radius: 14px;
  background: var(--jade-soft);
  border: 1px solid var(--jade-line);
}

.target-label {
  font-size: 10.5px;
  letter-spacing: 0.12em;
  color: var(--jade-deep);
  font-weight: 700;
}

.target-text {
  font-family: var(--serif);
  font-size: 22px;
  line-height: 1.55;
  margin: 9px 0 13px;
}

.target-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.record-area {
  margin-top: 18px;
}

.record-button {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  border: 1px solid var(--jade);
  border-radius: 999px;
  background: var(--jade);
  color: var(--on-jade);
  font-family: inherit;
  font-size: 14px;
  font-weight: 600;
  padding: 11px 18px;
  cursor: pointer;
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.record-button:hover {
  transform: translateY(-1px);
}

.record-button:disabled {
  opacity: 0.55;
  cursor: default;
  transform: none;
}

.record-button.recording {
  background: var(--danger);
  border-color: var(--danger);
}

.record-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: currentColor;
}

.record-button.recording .record-dot {
  animation: record-pulse 1.1s infinite;
}

@keyframes record-pulse {
  50% {
    box-shadow: 0 0 0 6px var(--danger-focus);
  }
}

.record-meta {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 9px;
  font-size: 11.5px;
  color: var(--ink-faint);
}

.recording-label {
  color: var(--danger);
}

.live-wave {
  height: 52px;
  display: flex;
  align-items: center;
  gap: 2px;
  margin-top: 12px;
  padding: 0 2px;
  border-top: 1px dashed var(--line);
  border-bottom: 1px dashed var(--line);
}

.live-wave span {
  flex: 1;
  min-width: 2px;
  border-radius: 2px;
  background: var(--jade-mid);
  opacity: 0.85;
  transition: height 0.1s linear;
}

.live-transcript {
  margin-top: 9px;
  font-size: 12.5px;
  color: var(--ink-soft);
  line-height: 1.6;
}

.note-line {
  margin-top: 7px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.note-line.error {
  color: var(--danger);
}

.record-hint {
  margin-top: 9px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.history-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px dashed var(--line);
}

.history-row p {
  font-size: 12.5px;
  color: var(--ink-soft);
  margin-top: 3px;
}

.history-audio {
  max-width: 190px;
  height: 32px;
}

.timeline-entry {
  display: inline-block;
  margin-top: 13px;
  font-size: 11.5px;
  color: var(--jade);
  text-decoration: none;
}

.timeline-entry:hover {
  text-decoration: underline;
}

.result-panel {
  scroll-margin-top: 84px;
}

.result-top {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}

.score-box {
  width: 76px;
  height: 76px;
  border-radius: 18px;
  background: var(--jade-soft);
  border: 1px solid var(--jade-line);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.score-box b {
  font-family: var(--serif);
  font-size: 30px;
  line-height: 1;
  color: var(--jade-deep);
  font-variant-numeric: tabular-nums;
}

.score-box span {
  margin-top: 5px;
  font-size: 10px;
  color: var(--ink-faint);
}

.result-headline {
  flex: 1;
  min-width: 0;
}

.result-headline h2 {
  font-size: 23px;
  margin: 4px 0 5px;
}

.result-headline p {
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.replay-button {
  flex-shrink: 0;
}

.result-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 14px;
}

.result-source {
  margin-left: auto;
  font-size: 11px;
  color: var(--ink-faint);
}

.transcript-line {
  display: flex;
  gap: 9px;
  align-items: baseline;
  flex-wrap: wrap;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
  font-size: 12px;
  color: var(--ink-faint);
}

.transcript-line b {
  font-size: 14px;
  color: var(--ink);
  font-weight: 500;
  line-height: 1.6;
}

.detail-panel {
  margin-top: 16px;
  scroll-margin-top: 84px;
}

.detail-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.detail-head h3,
.pair-section h3,
.stress-section h3 {
  font-size: 14px;
  font-weight: 600;
}

.text-button {
  border: none;
  background: none;
  color: var(--jade);
  font-size: 11.5px;
  cursor: pointer;
  font-family: inherit;
  padding: 2px;
}

.issue-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
}

.issue-item {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface-2);
  border-left: 3px solid var(--ink-faint);
}

.issue-item.confusion {
  border-left-color: var(--amber);
}

.issue-item.missing,
.issue-item.no-speech {
  border-left-color: var(--danger);
}

.issue-item.extra {
  border-left-color: var(--blue);
}

.issue-item.pace,
.issue-item.pause {
  border-left-color: var(--jade-mid);
}

.issue-kind {
  font-size: 10px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 1px 6px;
  white-space: nowrap;
  margin-top: 1px;
}

.issue-item b {
  display: block;
  font-size: 12.5px;
  line-height: 1.55;
}

.issue-item p {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.issue-success {
  margin-top: 10px;
  padding: 11px 13px;
  border-radius: 10px;
  background: var(--success-soft);
  border: 1px solid var(--success-line);
}

.issue-success b {
  font-size: 12.5px;
}

.issue-success p {
  margin-top: 3px;
  font-size: 12px;
  color: var(--ink-soft);
}

.diff-row {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
  margin-top: 9px;
}

.diff-chip {
  font-size: 11.5px;
  border-radius: 999px;
  padding: 2px 8px;
  line-height: 1.6;
}

.diff-chip.missing {
  background: var(--danger-soft);
  color: var(--danger-ink);
}

.diff-chip.extra {
  background: var(--blue-soft);
  color: var(--blue);
}

.pair-section,
.stress-section {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px dashed var(--line);
}

.section-note {
  margin-top: 5px;
  font-size: 11.5px;
  color: var(--ink-faint);
}

.pair-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 8px;
  margin-top: 9px;
}

.pair-card {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--paper);
}

.pair-words {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pair-words button,
.stress-item button {
  border: 1px solid var(--jade-line);
  background: var(--jade-soft);
  color: var(--jade-deep);
  border-radius: 7px;
  padding: 3px 8px;
  font-family: inherit;
  font-size: 13px;
  cursor: pointer;
}

.pair-words span {
  font-size: 10.5px;
  color: var(--ink-faint);
}

.pair-card p,
.stress-item p {
  margin-top: 5px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.stress-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 8px;
}

.stress-item {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 9px 11px;
  border-radius: 9px;
  background: var(--surface-2);
}

.stress-item button {
  flex-shrink: 0;
}

.stress-item p {
  margin-top: 2px;
}

.wave-compare {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px dashed var(--line);
}

.wave-block {
  padding: 11px 12px;
  border-radius: 10px;
  background: var(--success-soft);
  border: 1px solid var(--success-line);
}

.wave-block.previous {
  background: var(--blue-soft);
  border-color: var(--line);
}

.wave-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 7px;
}

.wave-head b {
  font-size: 12px;
}

.wave-head span {
  font-size: 10.5px;
  color: var(--ink-faint);
}

.wave {
  height: 56px;
  display: flex;
  align-items: center;
  gap: 1.5px;
  padding: 3px 0;
  border-top: 1px dashed var(--line);
  border-bottom: 1px dashed var(--line);
}

.wave span {
  flex: 1;
  min-width: 2px;
  border-radius: 1.5px;
  background: var(--jade);
  opacity: 0.75;
}

.wave-block.previous .wave span {
  background: var(--blue);
}

.audio-player {
  width: 100%;
  height: 30px;
  margin-top: 8px;
}

.wave-empty {
  grid-column: 1 / -1;
  padding: 12px 13px;
  border-radius: 10px;
  background: var(--surface-2);
}

.wave-empty b {
  font-size: 12.5px;
}

.wave-empty p {
  margin-top: 3px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.disclaimer {
  margin-top: 15px;
  font-size: 11px;
  line-height: 1.65;
  color: var(--ink-faint);
}

.empty-result {
  color: var(--ink-soft);
}

.empty-result h2 {
  font-size: 25px;
  margin: 6px 0 9px;
  color: var(--ink);
}

.empty-result p {
  font-size: 13px;
  line-height: 1.7;
}

.empty-result ul {
  margin: 14px 0 0;
  padding-left: 18px;
  font-size: 12.5px;
  line-height: 1.9;
}

.btn.small {
  padding: 6px 12px;
  font-size: 12px;
}

@media (max-width: 900px) {
  .work-grid {
    grid-template-columns: 1fr;
  }

  .result-panel {
    scroll-margin-top: 70px;
  }
}

@media (max-width: 680px) {
  .hint-pop {
    top: 68px;
  }

  .setup-panel,
  .result-panel,
  .empty-result {
    padding: 18px 16px;
  }

  .panel-head h2,
  .result-headline h2 {
    font-size: 21px;
  }

  .target-text {
    font-size: 20px;
  }

  .result-top {
    flex-wrap: wrap;
  }

  .score-box {
    width: 64px;
    height: 64px;
    border-radius: 15px;
  }

  .score-box b {
    font-size: 26px;
  }

  .replay-button {
    margin-left: auto;
  }

  .wave-compare {
    grid-template-columns: 1fr;
  }

  .history-row {
    align-items: flex-start;
    flex-direction: column;
  }

  .history-audio {
    max-width: 100%;
    width: 100%;
  }

  .custom-row {
    flex-direction: column;
  }
}
</style>