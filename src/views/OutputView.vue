<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { toast } from '@/composables/useFeedback'
import { analyzeRecordedBlob } from '@/utils/audio'
import {
  formatOutputSeconds,
  MIN_OUTPUT_SECONDS,
  OUTPUT_UPDATED_EVENT,
  outputSummary,
  recordOutput,
  type OutputSummary
} from '@/utils/outputQuota'

type Language = 'en' | 'ja' | 'ko'

interface RecordingResult {
  duration: number
  pauseSeconds: number
  effective: number
  counted: boolean
  prompt: string
}

const PROMPTS: Record<Language, string[]> = {
  en: [
    '用英语说说你今天做了什么，尽量说满 30 秒。',
    '描述你明天的计划，至少说三件事。',
    '解释你为什么想学英语，以及最想用它做什么。',
    '讲一次你最近遇到的麻烦，以及你怎么解决的。'
  ],
  ja: [
    '用日语说说你今天做了什么，尽量说满 30 秒。',
    '用日语描述你明天的计划，至少说三件事。',
    '用日语说说你为什么想学日语，以及最想用它做什么。',
    '用日语讲一次你最近遇到的麻烦，以及你怎么解决的。'
  ],
  ko: [
    '用韩语说说你今天做了什么，尽量说满 30 秒。',
    '用韩语描述你明天的计划，至少说三件事。',
    '用韩语说说你为什么想学韩语，以及最想用它做什么。',
    '用韩语讲一次你最近遇到的麻烦，以及你怎么解决的。'
  ]
}

const LANG_LABELS: Record<Language, string> = { en: '英语', ja: '日语', ko: '韩语' }
const MAX_SECONDS = 60
const lang = ref<Language>('en')
const promptIndex = ref(0)
const preparing = ref(false)
const recording = ref(false)
const analyzing = ref(false)
const elapsed = ref(0)
const error = ref('')
const result = ref<RecordingResult | null>(null)
const audioUrl = ref('')
const weekly = ref<OutputSummary>(outputSummary())
let mediaRecorder: MediaRecorder | null = null
let mediaStream: MediaStream | null = null
let chunks: BlobPart[] = []
let timer: number | undefined
let autoStopTimer: number | undefined
let startedAt = 0
let recordedPrompt = ''
let disposed = false

const prompts = computed(() => PROMPTS[lang.value])
const currentPrompt = computed(() => prompts.value[promptIndex.value % prompts.value.length])
const percent = computed(() => weekly.value.percent)
const recent = computed(() => weekly.value.events.slice(0, 6))
const remainingLabel = computed(() => formatOutputSeconds(weekly.value.remaining))
const microphoneSupported = computed(
  () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && 'MediaRecorder' in window
)

function refreshWeekly() {
  weekly.value = outputSummary()
}

function switchLang(value: Language) {
  if (recording.value || preparing.value || analyzing.value) return
  lang.value = value
  promptIndex.value = 0
  result.value = null
  error.value = ''
}

function nextPrompt() {
  if (recording.value || preparing.value || analyzing.value) return
  promptIndex.value = (promptIndex.value + 1) % prompts.value.length
  result.value = null
}

function clearRecordingTimers() {
  if (timer) window.clearInterval(timer)
  if (autoStopTimer) window.clearTimeout(autoStopTimer)
  timer = undefined
  autoStopTimer = undefined
}

function stopStream() {
  mediaStream?.getTracks().forEach((track) => track.stop())
  mediaStream = null
}

function revokeAudio() {
  if (audioUrl.value) URL.revokeObjectURL(audioUrl.value)
  audioUrl.value = ''
}

async function finalizeRecording() {
  if (disposed) return
  if (!chunks.length) {
    error.value = '录音太短，没有可分析的音频。'
    analyzing.value = false
    return
  }
  analyzing.value = true
  const prompt = recordedPrompt
  const blob = new Blob(chunks, { type: mediaRecorder?.mimeType || 'audio/webm' })
  chunks = []
  try {
    const analysis = await analyzeRecordedBlob(blob)
    if (disposed) return
    const effective = Math.max(0, analysis.durationSec - analysis.pauseSeconds)
    const counted = effective >= MIN_OUTPUT_SECONDS
    if (counted) {
      recordOutput(effective, `${LANG_LABELS[lang.value]} · ${prompt}`)
      refreshWeekly()
      toast.success(`已计入本周输出：${formatOutputSeconds(effective)}`)
    } else {
      toast.warning(`有效表达 ${formatOutputSeconds(effective)}，还不到 10 秒，未计入`)
    }
    revokeAudio()
    audioUrl.value = URL.createObjectURL(blob)
    result.value = {
      duration: analysis.durationSec,
      pauseSeconds: analysis.pauseSeconds,
      effective,
      counted,
      prompt
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '录音分析失败，请再试一次'
  } finally {
    analyzing.value = false
  }
}

async function startRecording() {
  if (recording.value || preparing.value || analyzing.value) return
  if (!microphoneSupported.value) {
    error.value = '当前浏览器不支持麦克风录音，请使用最新版 Chrome 或 Edge。'
    return
  }
  result.value = null
  error.value = ''
  revokeAudio()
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
      clearRecordingTimers()
      void finalizeRecording()
    }
    recordedPrompt = currentPrompt.value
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
        : name === 'NotFoundError'
          ? '没有找到可用麦克风。'
          : err instanceof Error
            ? err.message
            : '录音启动失败。'
  }
}

function stopRecording() {
  if (!recording.value) return
  recording.value = false
  clearRecordingTimers()
  try {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop()
    else void finalizeRecording()
  } catch {
    void finalizeRecording()
  }
}

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

onMounted(() => {
  refreshWeekly()
  window.addEventListener(OUTPUT_UPDATED_EVENT, refreshWeekly)
})

onBeforeUnmount(() => {
  disposed = true
  recording.value = false
  clearRecordingTimers()
  try {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop()
  } catch {
    // ignore
  }
  stopStream()
  revokeAudio()
  window.removeEventListener(OUTPUT_UPDATED_EVENT, refreshWeekly)
})
</script>

<template>
  <section class="output-page">
    <div class="page-head">
      <p class="eyebrow">输出配额</p>
      <h1 class="serif">本周，你真正开口了多久？</h1>
      <p class="sub">每周 15 分钟有效语音。只统计输出页里 ≥10 秒的自由表达，按录音时长减去停顿计算。</p>
    </div>

    <div class="output-grid">
      <section v-reveal class="panel recorder-panel">
        <div class="recorder-head">
          <div>
            <span class="eyebrow">自由表达</span>
            <h2 class="serif">选个话题，说满 10 秒。</h2>
          </div>
          <div class="lang-chips" role="group" aria-label="表达语言">
            <button
              v-for="item in (['en', 'ja', 'ko'] as const)"
              :key="item"
              type="button"
              class="chip"
              :class="{ active: lang === item }"
              :disabled="recording || preparing || analyzing"
              @click="switchLang(item)"
            >
              {{ LANG_LABELS[item] }}
            </button>
          </div>
        </div>

        <div class="prompt-card">
          <span class="prompt-label">本次话题</span>
          <p>{{ currentPrompt }}</p>
          <button type="button" class="btn btn-ghost small" :disabled="recording || preparing || analyzing" @click="nextPrompt">换一个话题</button>
        </div>

        <div class="record-stage">
          <button
            type="button"
            class="record-button"
            :class="{ recording }"
            :disabled="preparing || analyzing || !microphoneSupported"
            @click="recording ? stopRecording() : startRecording()"
          >
            <span class="record-dot" aria-hidden="true" />
            {{ preparing ? '准备麦克风…' : analyzing ? '分析中…' : recording ? '停止并结算' : '开始说' }}
          </button>
          <div class="record-timer">
            <strong>{{ elapsed.toFixed(1) }}s</strong>
            <span>/ {{ MAX_SECONDS }}s</span>
          </div>
        </div>
        <p class="record-note">
          有效秒数 = 录音时长 − 停顿；不足 10 秒不计入。录音只在当前页面分析，不上传。
        </p>
        <p v-if="!microphoneSupported" class="record-note error">当前浏览器不支持录音，请使用最新版 Chrome 或 Edge。</p>
        <p v-if="error" class="record-note error" role="alert">{{ error }}</p>

        <div v-if="result" class="take-result" :class="{ counted: result.counted }">
          <div class="take-result-head">
            <b>{{ result.counted ? '已计入本周配额' : '这次还不够 10 秒' }}</b>
            <span>{{ result.counted ? `+${formatOutputSeconds(result.effective)}` : `有效 ${formatOutputSeconds(result.effective)}` }}</span>
          </div>
          <div class="take-metrics">
            <span>录音 <b>{{ Math.round(result.duration) }}s</b></span>
            <span>停顿 <b>{{ Math.round(result.pauseSeconds) }}s</b></span>
            <span>有效 <b>{{ formatOutputSeconds(result.effective) }}</b></span>
          </div>
          <audio v-if="audioUrl" :src="audioUrl" controls class="take-audio" />
          <div class="take-actions">
            <button type="button" class="btn btn-ghost small" :disabled="recording || preparing || analyzing" @click="startRecording">再录一次</button>
            <RouterLink class="btn btn-ghost small" to="/ai">去 AI 口语纠错</RouterLink>
          </div>
        </div>
      </section>

      <aside v-reveal="{ delay: 60 }" class="panel quota-panel">
        <div class="quota-head">
          <div>
            <span class="eyebrow">本周进度</span>
            <h2 class="serif">{{ weekly.remaining > 0 ? '还差一点' : '已达标' }}</h2>
          </div>
          <span class="quota-status" :class="{ met: weekly.remaining === 0 }">{{ percent }}%</span>
        </div>

        <div class="quota-value">
          <strong>{{ formatOutputSeconds(weekly.seconds) }}</strong>
          <span>/ 15 分钟</span>
        </div>
        <div class="quota-bar"><span :style="{ width: percent + '%' }" /></div>
        <p class="quota-remaining">
          {{ weekly.remaining > 0 ? `还差 ${remainingLabel}；建议今天说 2 次 30 秒。` : '本周输出已达标，继续练仍然计入。' }}
        </p>
        <p class="quota-week">本周范围：{{ weekly.week_start }} → {{ weekly.week_end }}</p>

        <div class="recent-head">
          <h3>最近计入</h3>
          <span>{{ weekly.events.length }} 次</span>
        </div>
        <div v-if="recent.length" class="recent-list">
          <div v-for="item in recent" :key="item.id" class="recent-row">
            <span class="recent-date">{{ formatDate(item.created_at) }}</span>
            <span class="recent-note">{{ item.note || '自由表达' }}</span>
            <b>{{ formatOutputSeconds(item.seconds) }}</b>
          </div>
        </div>
        <p v-else class="recent-empty">本周还没有计入的表达。先说满 10 秒试试。</p>

        <p class="quota-note">
          只统计本页 ≥10 秒的自由表达；不统计看课、跟读 AI 回复或打字。数据保存在本机，不跨设备同步。
        </p>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.output-page {
  max-width: 1050px;
  margin: 0 auto;
}

.output-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(300px, 0.85fr);
  gap: 16px;
  align-items: start;
}

.recorder-panel,
.quota-panel {
  padding: 22px 24px;
}

.recorder-head,
.quota-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.recorder-head h2,
.quota-head h2 {
  font-size: 24px;
  margin-top: 5px;
}

.lang-chips {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}

.prompt-card {
  margin-top: 18px;
  padding: 16px 18px;
  border-radius: 12px;
  border: 1px solid var(--jade-line);
  background: var(--jade-soft);
}

.prompt-label {
  font-size: 10px;
  letter-spacing: 0.12em;
  color: var(--jade-deep);
  font-weight: 700;
}

.prompt-card p {
  font-family: var(--serif);
  font-size: 21px;
  line-height: 1.55;
  margin: 8px 0 11px;
}

.record-stage {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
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
  padding: 11px 19px;
  font-family: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.record-button:hover:not(:disabled) {
  transform: translateY(-1px);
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

.record-timer {
  display: flex;
  align-items: baseline;
  gap: 4px;
  color: var(--ink-faint);
  font-size: 11.5px;
}

.record-timer strong {
  font-family: var(--serif);
  font-size: 24px;
  color: var(--jade-deep);
  font-variant-numeric: tabular-nums;
}

.record-note {
  margin-top: 10px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.record-note.error {
  color: var(--danger);
}

.take-result {
  margin-top: 18px;
  padding: 13px 15px;
  border-radius: 11px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}

.take-result.counted {
  border-color: var(--success-line);
  background: var(--success-soft);
}

.take-result-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
}

.take-result-head b {
  font-size: 14px;
}

.take-result-head span {
  color: var(--jade-deep);
}

.take-metrics {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  margin-top: 8px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.take-metrics b {
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.take-audio {
  width: 100%;
  height: 32px;
  margin-top: 8px;
}

.take-actions {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
  margin-top: 9px;
}

.quota-panel {
  position: sticky;
  top: 84px;
}

.quota-status {
  min-width: 50px;
  text-align: center;
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 4px 9px;
  color: var(--ink-faint);
  font-family: var(--serif);
  font-size: 17px;
}

.quota-status.met {
  border-color: var(--jade-line);
  background: var(--jade-soft);
  color: var(--jade-deep);
}

.quota-value {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin-top: 18px;
}

.quota-value strong {
  font-family: var(--serif);
  font-size: 34px;
  color: var(--jade-deep);
  font-variant-numeric: tabular-nums;
}

.quota-value span {
  font-size: 11px;
  color: var(--ink-faint);
}

.quota-bar {
  height: 9px;
  border-radius: 999px;
  background: var(--surface-2);
  overflow: hidden;
  margin-top: 9px;
}

.quota-bar span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--jade), var(--jade-mid));
  transition: width 0.35s ease;
}

.quota-remaining,
.quota-week {
  margin-top: 8px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.quota-week {
  color: var(--ink-faint);
}

.recent-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-top: 18px;
  padding-top: 13px;
  border-top: 1px dashed var(--line);
}

.recent-head h3 {
  font-size: 13px;
}

.recent-head span {
  font-size: 10.5px;
  color: var(--ink-faint);
}

.recent-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
}

.recent-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 8px;
  border-radius: 8px;
  background: var(--paper);
  font-size: 10.5px;
}

.recent-date {
  color: var(--ink-faint);
  flex-shrink: 0;
}

.recent-note {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink-soft);
}

.recent-row b {
  color: var(--jade-deep);
  font-variant-numeric: tabular-nums;
}

.recent-empty {
  margin-top: 9px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.quota-note {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
  font-size: 10.5px;
  line-height: 1.65;
  color: var(--ink-faint);
}

.btn.small {
  padding: 6px 12px;
  font-size: 12px;
}

@media (max-width: 900px) {
  .output-grid {
    grid-template-columns: 1fr;
  }

  .quota-panel {
    position: static;
  }
}

@media (max-width: 680px) {
  .recorder-panel,
  .quota-panel {
    padding: 18px 16px;
  }

  .recorder-head {
    flex-direction: column;
  }

  .prompt-card p {
    font-size: 19px;
  }

  .record-stage {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>