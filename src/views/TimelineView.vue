<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import type { Lang } from '@shared/types'
import LangBadge from '@/components/LangBadge.vue'
import { listSpeakingTakes, sentenceStorageKey, type SpeakingTake } from '@/utils/speakingStore'
import {
  calcWpm,
  dayIndex,
  diffSegmentRatio,
  localDayKey,
  milestoneTake,
  peakStability,
  rhythmSimilarity,
  topPeakPositions,
  type PeakPosition
} from '@/utils/voiceTimeline'

interface SentenceGroup {
  key: string
  sentence: string
  lang: Lang
  takes: SpeakingTake[]
  first: SpeakingTake
  latest: SpeakingTake
}

const route = useRoute()
const takes = ref<SpeakingTake[]>([])
const loading = ref(true)
const error = ref('')
const selectedKey = ref('')
const audioUrls = ref<Record<string, string>>({})
const comparePlaying = ref(false)
let compareToken = 0
let compareAudios: HTMLAudioElement[] = []

const groups = computed<SentenceGroup[]>(() => {
  const map = new Map<string, SpeakingTake[]>()
  for (const take of takes.value) {
    const key = take.sentence_key || sentenceStorageKey(take.sentence)
    const list = map.get(key) ?? []
    list.push(take)
    map.set(key, list)
  }
  return Array.from(map, ([key, list]) => {
    const sorted = [...list].sort((a, b) => a.created_at.localeCompare(b.created_at))
    return {
      key,
      sentence: sorted[0]?.sentence ?? '',
      lang: (sorted[0]?.lang ?? 'en') as Lang,
      takes: sorted,
      first: sorted[0],
      latest: sorted[sorted.length - 1]
    }
  }).sort((a, b) => b.latest.created_at.localeCompare(a.latest.created_at))
})

const selectedGroup = computed(() => groups.value.find((group) => group.key === selectedKey.value) ?? null)
const sortedTakes = computed(() => selectedGroup.value?.takes ?? [])
const firstTake = computed(() => selectedGroup.value?.first ?? null)
const latestTake = computed(() => selectedGroup.value?.latest ?? null)
const canCompare = computed(() => Boolean(firstTake.value && latestTake.value && firstTake.value.id !== latestTake.value.id))

const firstWpm = computed(() => (firstTake.value ? calcWpm(firstTake.value.transcript, firstTake.value.duration_sec) : 0))
const latestWpm = computed(() => (latestTake.value ? calcWpm(latestTake.value.transcript, latestTake.value.duration_sec) : 0))
const wpmDelta = computed(() => latestWpm.value - firstWpm.value)
const pauseDelta = computed(() => (latestTake.value?.pause_count ?? 0) - (firstTake.value?.pause_count ?? 0))
const scoreDelta = computed(() => (latestTake.value?.score ?? 0) - (firstTake.value?.score ?? 0))
const rhythm = computed(() =>
  firstTake.value && latestTake.value && canCompare.value
    ? rhythmSimilarity(firstTake.value.peaks, latestTake.value.peaks)
    : 0
)
const firstPeaks = computed(() => (firstTake.value ? topPeakPositions(firstTake.value.peaks) : []))
const latestPeaks = computed(() => (latestTake.value ? topPeakPositions(latestTake.value.peaks) : []))
const stablePeaks = computed(() => peakStability(firstPeaks.value, latestPeaks.value))
const diffRatio = computed(() =>
  firstTake.value && latestTake.value ? diffSegmentRatio(firstTake.value.peaks, latestTake.value.peaks) : 0.5
)
const dailyTakes = computed(() => {
  if (!firstTake.value) return []
  const map = new Map<string, { take: SpeakingTake; day: number }>()
  for (const take of sortedTakes.value) {
    const day = dayIndex(firstTake.value, take)
    const key = localDayKey(take.created_at)
    const existing = map.get(key)
    if (!existing || take.created_at > existing.take.created_at) map.set(key, { take, day })
  }
  return Array.from(map.values()).sort((a, b) => a.day - b.day)
})
const milestones = computed(() => {
  if (!firstTake.value) return []
  return [
    { key: 'day1', label: '第 1 天', day: 1, take: firstTake.value },
    { key: 'day14', label: '第 14 天', day: 14, take: milestoneTake(dailyTakes.value, 14, 7) },
    { key: 'day56', label: '第 56 天', day: 56, take: milestoneTake(dailyTakes.value, 56, 14) }
  ]
})
const reversedTakes = computed(() => [...sortedTakes.value].reverse())
const latestDay = computed(() => (firstTake.value && latestTake.value ? dayIndex(firstTake.value, latestTake.value) : 1))
const stressNote = computed(() => {
  if (!canCompare.value) return '再录一次，才能比较重读位置。'
  return stablePeaks.value
    ? '重读能量峰位置基本稳定，节奏更连贯了。'
    : '重读能量峰位置有变化，点“听差异 3 秒”对照一下。'
})
const peakLabel = (peaks: PeakPosition[]) => peaks.map((item) => `${item.position}%`).join(' / ') || '—'

function urlKey(take: SpeakingTake): string {
  return String(take.id ?? take.created_at)
}

function urlFor(take: SpeakingTake | null): string {
  return take ? audioUrls.value[urlKey(take)] ?? '' : ''
}

function rebuildAudioUrls() {
  for (const url of Object.values(audioUrls.value)) URL.revokeObjectURL(url)
  const next: Record<string, string> = {}
  for (const take of takes.value) {
    next[urlKey(take)] = URL.createObjectURL(take.audio)
  }
  audioUrls.value = next
}

function selectGroup(group: SentenceGroup) {
  stopCompare()
  selectedKey.value = group.key
}

function wpmOf(take: SpeakingTake | null): number {
  return take ? calcWpm(take.transcript, take.duration_sec) : 0
}

function dayOf(take: SpeakingTake | null): number {
  return take && firstTake.value ? dayIndex(firstTake.value, take) : 1
}

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function formatDelta(value: number, unit: string): string {
  if (value === 0) return `±0 ${unit}`
  return `${value > 0 ? '+' : ''}${value} ${unit}`
}

function waitMetadata(audio: HTMLAudioElement): Promise<void> {
  if (audio.readyState >= 1) return Promise.resolve()
  return new Promise((resolve) => {
    audio.addEventListener('loadedmetadata', () => resolve(), { once: true })
    audio.addEventListener('error', () => resolve(), { once: true })
    audio.load()
  })
}

function playWindow(audio: HTMLAudioElement, start: number, seconds: number): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      window.clearTimeout(timer)
      audio.pause()
      resolve()
    }
    const timer = window.setTimeout(finish, seconds * 1000)
    audio.onended = finish
    const safeStart = Number.isFinite(start) ? Math.max(0, start) : 0
    try {
      audio.currentTime = safeStart
      void audio.play().catch(finish)
    } catch {
      finish()
    }
  })
}

function playFull(audio: HTMLAudioElement): Promise<void> {
  return new Promise((resolve) => {
    audio.onended = () => resolve()
    try {
      audio.currentTime = 0
      void audio.play().catch(() => resolve())
    } catch {
      resolve()
    }
  })
}

async function playCompare(segment: boolean) {
  if (!canCompare.value || !firstTake.value || !latestTake.value) return
  const firstUrl = urlFor(firstTake.value)
  const latestUrl = urlFor(latestTake.value)
  if (!firstUrl || !latestUrl) return
  stopCompare()
  const token = ++compareToken
  comparePlaying.value = true
  const firstAudio = new Audio(firstUrl)
  const latestAudio = new Audio(latestUrl)
  compareAudios = [firstAudio, latestAudio]
  await Promise.all([waitMetadata(firstAudio), waitMetadata(latestAudio)])
  if (token !== compareToken) return
  if (segment) {
    const ratio = Number.isFinite(diffRatio.value) ? diffRatio.value : 0.5
    const firstDuration = Number.isFinite(firstTake.value.duration_sec) ? firstTake.value.duration_sec : 0
    const latestDuration = Number.isFinite(latestTake.value.duration_sec) ? latestTake.value.duration_sec : 0
    const firstStart = Math.max(0, firstDuration * ratio - 1.5)
    const latestStart = Math.max(0, latestDuration * ratio - 1.5)
    await playWindow(firstAudio, firstStart, 3)
    if (token !== compareToken) return
    await playWindow(latestAudio, latestStart, 3)
  } else {
    await playFull(firstAudio)
    if (token !== compareToken) return
    await playFull(latestAudio)
  }
  if (token === compareToken) comparePlaying.value = false
}

function stopCompare() {
  compareToken += 1
  comparePlaying.value = false
  for (const audio of compareAudios) {
    audio.pause()
    audio.onended = null
  }
  compareAudios = []
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    takes.value = await listSpeakingTakes(500)
    rebuildAudioUrls()
    const keyParam = typeof route.query.key === 'string' ? route.query.key : ''
    const textParam = typeof route.query.text === 'string' ? route.query.text : ''
    const targetKey = keyParam || (textParam ? sentenceStorageKey(textParam) : '')
    const matched = groups.value.find((group) => group.key === targetKey)
    selectedKey.value = matched?.key ?? groups.value[0]?.key ?? ''
  } catch (err) {
    error.value = err instanceof Error ? err.message : '录音历史加载失败'
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void load()
})

onBeforeUnmount(() => {
  stopCompare()
  for (const url of Object.values(audioUrls.value)) URL.revokeObjectURL(url)
  audioUrls.value = {}
})
</script>

<template>
  <section class="timeline-page">
    <div class="page-head">
      <p class="eyebrow">语音成长时间轴</p>
      <h1 class="serif">同一句，三次录音，看见变化。</h1>
      <p class="sub">不只看分数。把第 1/14/56 天的录音并排，比较语速、停顿和能量峰位置；点一下就能听差异最大的 3 秒。</p>
    </div>

    <div v-if="loading" class="panel state-panel">正在读取本机录音历史…</div>
    <div v-else-if="error" class="panel state-panel error">
      {{ error }}
      <button class="btn btn-ghost retry" @click="load">重试</button>
    </div>
    <div v-else-if="!groups.length" class="panel empty-timeline">
      <span class="eyebrow">还没有录音</span>
      <h2 class="serif">先录一句，时间轴才有起点。</h2>
      <p>去跟读页录一句，之后每次录同一句都会进入这条时间轴。</p>
      <RouterLink class="btn btn-primary" to="/shadowing">去跟读录音</RouterLink>
    </div>

    <div v-else class="timeline-layout">
      <aside v-reveal class="panel sentence-panel">
        <div class="panel-head">
          <div>
            <span class="eyebrow">本机句子</span>
            <h2 class="serif">选一句看变化</h2>
          </div>
          <span class="sentence-count">{{ groups.length }} 句</span>
        </div>
        <div class="sentence-list">
          <button
            v-for="group in groups"
            :key="group.key"
            type="button"
            class="sentence-row"
            :class="{ active: group.key === selectedKey }"
            @click="selectGroup(group)"
          >
            <span class="sentence-main">
              <b>{{ group.sentence }}</b>
              <span>{{ group.takes.length }} 次 · {{ formatDate(group.latest.created_at) }}</span>
            </span>
            <span class="sentence-score">{{ group.latest.score }} 分</span>
          </button>
        </div>
      </aside>

      <main v-if="selectedGroup && firstTake && latestTake" class="timeline-main">
        <section v-reveal="{ delay: 40 }" class="panel overview-panel">
          <div class="overview-head">
            <div>
              <div class="meta-line">
                <LangBadge :lang="selectedGroup.lang" />
                <span class="meta-pill">首次 {{ formatDate(firstTake.created_at) }}</span>
                <span class="meta-pill">最近 {{ formatDate(latestTake.created_at) }}</span>
              </div>
              <h2 class="serif">{{ selectedGroup.sentence }}</h2>
              <p class="overview-sub">{{ selectedGroup.takes.length }} 次录音 · 从第 1 天到第 {{ latestDay }} 天</p>
            </div>
            <RouterLink class="btn btn-ghost small" :to="{ name: 'shadowing', query: { text: selectedGroup.sentence } }">再录一次</RouterLink>
          </div>

          <div class="compare-grid">
            <div class="compare-metric">
              <span>语速</span>
              <b>{{ firstWpm }} → {{ latestWpm }} <small>wpm</small></b>
              <em :class="{ up: wpmDelta > 0, down: wpmDelta < 0 }">{{ formatDelta(wpmDelta, 'wpm') }}</em>
            </div>
            <div class="compare-metric">
              <span>停顿</span>
              <b>{{ firstTake.pause_count }} → {{ latestTake.pause_count }} <small>次</small></b>
              <em :class="{ up: pauseDelta < 0, down: pauseDelta > 0 }">{{ formatDelta(pauseDelta, '次') }}</em>
            </div>
            <div class="compare-metric">
              <span>评分</span>
              <b>{{ firstTake.score }} → {{ latestTake.score }}</b>
              <em :class="{ up: scoreDelta > 0, down: scoreDelta < 0 }">{{ formatDelta(scoreDelta, '分') }}</em>
            </div>
            <div class="compare-metric">
              <span>节奏相似度</span>
              <b>{{ canCompare ? rhythm + '%' : '—' }}</b>
              <em>{{ canCompare ? (stablePeaks ? '重读位置稳定' : '重读位置有变化') : '还差一次录音' }}</em>
            </div>
          </div>

          <div class="compare-actions">
            <button type="button" class="btn btn-primary small" :disabled="!canCompare" @click="playCompare(true)">听差异 3 秒</button>
            <button type="button" class="btn btn-ghost small" :disabled="!canCompare" @click="playCompare(false)">完整 A/B</button>
            <button v-if="comparePlaying" type="button" class="btn btn-ghost small" @click="stopCompare">停止播放</button>
            <span class="compare-hint">A = 第 1 天，B = 最近一次 · 差异位置约在 {{ Math.round(diffRatio * 100) }}%</span>
          </div>
        </section>

        <section v-reveal="{ delay: 80 }" class="panel milestone-panel">
          <div class="section-head">
            <h2>里程碑</h2>
            <span>第 1 / 14 / 56 天</span>
          </div>
          <div class="milestone-grid">
            <article v-for="milestone in milestones" :key="milestone.key" class="milestone-card" :class="{ empty: !milestone.take }">
              <div class="milestone-head">
                <span>{{ milestone.label }}</span>
                <b v-if="milestone.take">第 {{ dayOf(milestone.take) }} 天</b>
              </div>
              <template v-if="milestone.take">
                <p class="milestone-date">{{ formatDate(milestone.take.created_at) }}</p>
                <div class="milestone-metrics">
                  <span>{{ milestone.take.score }} 分</span>
                  <span>{{ wpmOf(milestone.take) }} wpm</span>
                  <span>停顿 {{ milestone.take.pause_count }}</span>
                </div>
                <div class="wave" aria-hidden="true">
                  <span v-for="(peak, index) in milestone.take.peaks" :key="index" :style="{ height: Math.max(3, Math.round(peak * 100)) + '%' }" />
                </div>
                <audio v-if="urlFor(milestone.take)" :src="urlFor(milestone.take)" controls class="milestone-audio" />
              </template>
              <div v-else class="milestone-empty">
                <p>还没有第 {{ milestone.day }} 天录音。</p>
                <RouterLink class="mini-link" :to="{ name: 'shadowing', query: { text: selectedGroup.sentence } }">去录一次 →</RouterLink>
              </div>
            </article>
          </div>
        </section>

        <section v-reveal="{ delay: 120 }" class="panel rhythm-panel">
          <div class="section-head">
            <h2>重读与节奏</h2>
            <span>能量峰近似标记重读位置</span>
          </div>
          <div class="rhythm-grid">
            <div class="rhythm-block">
              <div class="rhythm-head">
                <b>第 1 天</b>
                <span>{{ peakLabel(firstPeaks) }}</span>
              </div>
              <div class="wave">
                <span v-for="(peak, index) in firstTake.peaks" :key="index" :style="{ height: Math.max(3, Math.round(peak * 100)) + '%' }" />
              </div>
              <audio v-if="urlFor(firstTake)" :src="urlFor(firstTake)" controls class="milestone-audio" />
            </div>
            <div class="rhythm-block">
              <div class="rhythm-head">
                <b>最近一次</b>
                <span>{{ peakLabel(latestPeaks) }}</span>
              </div>
              <div class="wave">
                <span v-for="(peak, index) in latestTake.peaks" :key="index" :style="{ height: Math.max(3, Math.round(peak * 100)) + '%' }" />
              </div>
              <audio v-if="urlFor(latestTake)" :src="urlFor(latestTake)" controls class="milestone-audio" />
            </div>
          </div>
          <p class="rhythm-note">{{ stressNote }} 能量峰来自录音波形，只能作为节奏/重读位置的近似参考，不是音素级发音测评。</p>
        </section>

        <section v-reveal="{ delay: 160 }" class="panel all-takes-panel">
          <div class="section-head">
            <h2>全部录音</h2>
            <span>{{ reversedTakes.length }} 次</span>
          </div>
          <div class="all-takes">
            <article v-for="take in reversedTakes" :key="urlKey(take)" class="take-row">
              <div class="take-row-main">
                <b>{{ formatDate(take.created_at) }} · 第 {{ dayOf(take) }} 天</b>
                <span>{{ wpmOf(take) }} wpm · 停顿 {{ take.pause_count }} 次 · {{ take.score }} 分</span>
              </div>
              <audio v-if="urlFor(take)" :src="urlFor(take)" controls class="take-audio" />
            </article>
          </div>
        </section>
      </main>
    </div>
  </section>
</template>

<style scoped>
.timeline-page {
  max-width: 1120px;
  margin: 0 auto;
}

.timeline-layout {
  display: grid;
  grid-template-columns: minmax(270px, 320px) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.sentence-panel {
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

.sentence-count {
  font-size: 11px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 3px 8px;
}

.sentence-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 13px;
  max-height: 540px;
  overflow-y: auto;
}

.sentence-row {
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

.sentence-row:hover {
  border-color: var(--jade);
}

.sentence-row.active {
  border-color: var(--jade-line);
  background: var(--jade-soft);
}

.sentence-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.sentence-main b {
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sentence-main span {
  font-size: 10px;
  color: var(--ink-faint);
}

.sentence-score {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--jade-deep);
}

.timeline-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.overview-panel,
.milestone-panel,
.rhythm-panel,
.all-takes-panel {
  padding: 20px 22px;
}

.overview-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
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

.overview-head h2 {
  font-size: 27px;
  line-height: 1.4;
  margin: 8px 0 5px;
}

.overview-sub {
  font-size: 11.5px;
  color: var(--ink-faint);
}

.compare-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin-top: 16px;
}

.compare-metric {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 11px;
  border-radius: 9px;
  background: var(--surface-2);
}

.compare-metric > span {
  font-size: 10.5px;
  color: var(--ink-faint);
}

.compare-metric b {
  font-size: 16px;
  font-variant-numeric: tabular-nums;
}

.compare-metric b small {
  font-size: 10px;
  color: var(--ink-faint);
  font-weight: 400;
}

.compare-metric em {
  font-style: normal;
  font-size: 10.5px;
  color: var(--ink-faint);
}

.compare-metric em.up {
  color: var(--jade-deep);
}

.compare-metric em.down {
  color: var(--danger-ink);
}

.compare-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  margin-top: 13px;
}

.compare-hint {
  font-size: 10.5px;
  color: var(--ink-faint);
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.section-head h2 {
  font-size: 14px;
  font-weight: 600;
}

.section-head span {
  font-size: 11px;
  color: var(--ink-faint);
}

.milestone-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin-top: 12px;
}

.milestone-card {
  padding: 11px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--paper);
}

.milestone-card.empty {
  border-style: dashed;
  background: var(--surface-2);
}

.milestone-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  color: var(--ink-soft);
}

.milestone-head b {
  font-size: 10px;
  color: var(--ink-faint);
  font-weight: 400;
}

.milestone-date {
  margin-top: 4px;
  font-size: 10px;
  color: var(--ink-faint);
}

.milestone-metrics {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
  margin-top: 6px;
  font-size: 10.5px;
  color: var(--jade-deep);
}

.wave {
  height: 44px;
  display: flex;
  align-items: center;
  gap: 1.5px;
  margin-top: 8px;
  padding: 2px 0;
  border-top: 1px dashed var(--line);
  border-bottom: 1px dashed var(--line);
}

.wave span {
  flex: 1;
  min-width: 2px;
  border-radius: 1.5px;
  background: var(--jade-mid);
  opacity: 0.8;
}

.milestone-audio,
.take-audio {
  width: 100%;
  height: 30px;
  margin-top: 7px;
}

.milestone-empty {
  margin-top: 12px;
  font-size: 11px;
  line-height: 1.55;
  color: var(--ink-faint);
}

.mini-link {
  display: inline-block;
  margin-top: 5px;
  color: var(--jade);
  font-size: 10.5px;
  text-decoration: none;
}

.rhythm-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 12px;
}

.rhythm-block {
  padding: 11px 12px;
  border-radius: 10px;
  background: var(--surface-2);
}

.rhythm-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
}

.rhythm-head span {
  color: var(--ink-faint);
  font-size: 10px;
}

.rhythm-note {
  margin-top: 11px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.all-takes {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 11px;
  max-height: 300px;
  overflow-y: auto;
}

.take-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 7px 9px;
  border-radius: 8px;
  background: var(--paper);
}

.take-row-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.take-row-main b {
  font-size: 11px;
}

.take-row-main span {
  font-size: 10px;
  color: var(--ink-faint);
}

.take-audio {
  width: 190px;
  flex-shrink: 0;
  margin: 0;
}

.empty-timeline {
  padding: 30px;
}

.empty-timeline h2 {
  font-size: 27px;
  margin: 7px 0 8px;
}

.empty-timeline p {
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-soft);
  margin-bottom: 15px;
}

.retry {
  margin-top: 10px;
}

.btn.small {
  padding: 6px 12px;
  font-size: 12px;
}

@media (max-width: 900px) {
  .timeline-layout {
    grid-template-columns: 1fr;
  }

  .sentence-panel {
    position: static;
  }

  .sentence-list {
    max-height: 260px;
  }

  .compare-grid {
    grid-template-columns: 1fr 1fr;
  }
}

@media (max-width: 680px) {
  .overview-panel,
  .milestone-panel,
  .rhythm-panel,
  .all-takes-panel {
    padding: 17px 15px;
  }

  .overview-head {
    flex-direction: column;
  }

  .overview-head h2 {
    font-size: 22px;
  }

  .milestone-grid {
    grid-template-columns: 1fr;
  }

  .rhythm-grid {
    grid-template-columns: 1fr;
  }

  .take-row {
    align-items: flex-start;
    flex-direction: column;
  }

  .take-audio {
    width: 100%;
  }
}
</style>