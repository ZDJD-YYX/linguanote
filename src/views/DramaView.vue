<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api, ApiError } from '@/api'
import { confirmDialog, toast } from '@/composables/useFeedback'
import type { AiQuota, GeneratedDrama, Lang, PracticeMistake } from '@shared/types'
import LangBadge from '@/components/LangBadge.vue'
import { speakAtRate, stopSpeaking } from '@/utils/speech'
import {
  findSavedDrama,
  listSavedDramas,
  saveDrama,
  updateDramaScene,
  type SavedDrama
} from '@/utils/dramaStore'

type Scope = 'week' | 'all'

interface MistakeGroup {
  key: string
  label: string
  lang: Lang
  wrongs: number
  lastAt: string | null
  items: PracticeMistake[]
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

const LOCALES: Record<string, string> = { en: 'en-US', ja: 'ja-JP', ko: 'ko-KR' }
const LANG_LABELS: Record<Lang, string> = { en: '英语', ja: '日语', ko: '韩语' }

const mistakes = ref<PracticeMistake[]>([])
const loading = ref(true)
const loadError = ref('')
const scope = ref<Scope>('week')
const selectedKey = ref('')
const drama = ref<GeneratedDrama | null>(null)
const sceneIndex = ref(0)
const generating = ref(false)
const pageError = ref('')
const quota = ref<AiQuota | null>(null)
const cachedDramas = ref<SavedDrama[]>(listSavedDramas())
const listening = ref(false)
const voiceTranscript = ref('')
const textMode = ref(false)
const typedAnswer = ref('')
const sceneError = ref('')
const sceneSuccess = ref(false)
const showTarget = ref(false)
const attempts = ref(0)
const cardRef = ref<HTMLElement | null>(null)
let recognition: SpeechRecognitionLike | null = null

const now = Date.now()
const weekCutoff = now - 7 * 24 * 60 * 60 * 1000

const groups = computed<MistakeGroup[]>(() => {
  const map = new Map<string, MistakeGroup>()
  for (const item of mistakes.value) {
    const label = item.target_label.trim()
    if (!label) continue
    const key = [item.lang, item.type, label, item.grammar_id ?? '', item.word_id ?? ''].join('|')
    const current = map.get(key) ?? {
      key,
      label,
      lang: item.lang,
      wrongs: 0,
      lastAt: null,
      items: []
    }
    current.wrongs += item.wrong_count
    current.items.push(item)
    if (item.last_at && (!current.lastAt || item.last_at > current.lastAt)) current.lastAt = item.last_at
    map.set(key, current)
  }
  return Array.from(map.values()).sort((a, b) => {
    if (b.wrongs !== a.wrongs) return b.wrongs - a.wrongs
    return (b.lastAt ?? '').localeCompare(a.lastAt ?? '')
  })
})

const visibleGroups = computed(() => {
  if (scope.value === 'all') return groups.value
  return groups.value.filter((group) => {
    if (!group.lastAt) return false
    return new Date(group.lastAt).getTime() >= weekCutoff
  })
})

const selectedGroup = computed(() => groups.value.find((group) => group.key === selectedKey.value) ?? null)
const representative = computed<PracticeMistake | null>(() => {
  if (!selectedGroup.value) return null
  return [...selectedGroup.value.items].sort((a, b) => b.wrong_count - a.wrong_count)[0] ?? null
})
const quotaRemaining = computed(() => (quota.value ? Math.max(0, quota.value.limit - quota.value.used) : null))
const currentScene = computed(() => drama.value?.scenes[sceneIndex.value] ?? null)
const completed = computed(() => Boolean(drama.value && sceneIndex.value >= drama.value.scenes.length))
const npcRole = computed(() => drama.value?.characters[1] ?? '对方')
const progressCount = computed(() => Math.min(sceneIndex.value, drama.value?.scenes.length ?? 6))
const recapText = computed(() => drama.value?.recap.join(' ') ?? '')
const voiceSupported = computed(() => Boolean(getRecognitionCtor()))
const cachedForSelected = computed(() =>
  cachedDramas.value.find((item) => item.group_key === selectedKey.value) ?? null
)

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

function refreshCached() {
  cachedDramas.value = listSavedDramas()
}

async function loadQuota() {
  quota.value = await api.aiQuota().catch(() => null)
}

async function loadMistakes() {
  loading.value = true
  loadError.value = ''
  try {
    const data = await api.practiceMistakes({ lang: 'all', mastered: 'all' })
    mistakes.value = data.items
    if (!selectedKey.value) {
      const first = visibleGroups.value[0]
      if (first) selectGroup(first)
    }
  } catch (err) {
    loadError.value = err instanceof ApiError ? err.message : '错题加载失败'
  } finally {
    loading.value = false
  }
}

function selectGroup(group: MistakeGroup) {
  selectedKey.value = group.key
  const cached = findSavedDrama(group.key)
  drama.value = cached?.drama ?? null
  sceneIndex.value = cached?.scene_index ?? 0
  pageError.value = ''
  resetSceneState()
  if (cached) {
    void nextTick(() => {
      cardRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }
}

function chooseFirstVisible() {
  const first = visibleGroups.value[0]
  if (first) selectGroup(first)
  else {
    selectedKey.value = ''
    drama.value = null
    sceneIndex.value = 0
    resetSceneState()
  }
}

function setScope(next: Scope) {
  scope.value = next
  const currentVisible = visibleGroups.value.some((group) => group.key === selectedKey.value)
  if (!currentVisible) chooseFirstVisible()
}

function resetSceneState() {
  stopListening()
  stopSpeaking()
  voiceTranscript.value = ''
  typedAnswer.value = ''
  sceneError.value = ''
  sceneSuccess.value = false
  showTarget.value = false
  attempts.value = 0
}

function normalizeSpeech(text: string, lang: Lang): string {
  let value = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[“”‘’]/g, "'")
    .replace(/[^\p{L}\p{N}'\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (lang === 'en') {
    value = value
      .replace(/\bthere's\b/g, 'there is')
      .replace(/\bit's\b/g, 'it is')
      .replace(/\bcan't\b/g, 'can not')
      .replace(/\bdon't\b/g, 'do not')
      .replace(/\bdoesn't\b/g, 'does not')
      .replace(/\bdidn't\b/g, 'did not')
      .replace(/\bwon't\b/g, 'will not')
  } else {
    value = value.replace(/\s+/g, '')
  }
  return value
}

function bigramSimilarity(left: string, right: string): number {
  if (!left || !right) return 0
  if (left === right) return 1
  if (left.length < 2 || right.length < 2) return 0
  const grams = (text: string): string[] => {
    const result: string[] = []
    for (let index = 0; index < text.length - 1; index += 1) result.push(text.slice(index, index + 2))
    return result
  }
  const leftGrams = grams(left)
  const rightGrams = grams(right)
  const counts = new Map<string, number>()
  for (const gram of leftGrams) counts.set(gram, (counts.get(gram) ?? 0) + 1)
  let overlap = 0
  for (const gram of rightGrams) {
    const count = counts.get(gram) ?? 0
    if (count > 0) {
      overlap += 1
      counts.set(gram, count - 1)
    }
  }
  return (2 * overlap) / (leftGrams.length + rightGrams.length)
}

function phraseMatches(answer: string, required: string, lang: Lang): boolean {
  const a = normalizeSpeech(answer, lang)
  const r = normalizeSpeech(required, lang)
  if (!a || !r) return false
  if (a.includes(r)) return true
  if (lang === 'en') {
    const answerTokens = a.split(' ').filter(Boolean)
    const requiredTokens = r.split(' ').filter(Boolean)
    const matched = requiredTokens.filter((token) => answerTokens.includes(token)).length
    if (requiredTokens.length >= 2 && matched / requiredTokens.length >= 0.8) return true
    return bigramSimilarity(a, r) >= 0.78
  }
  return bigramSimilarity(a, r) >= 0.65
}

function checkSceneAnswer(value: string) {
  if (!currentScene.value || sceneSuccess.value) return
  const trimmed = value.trim()
  if (!trimmed) {
    sceneError.value = '没有听到清晰语音。靠近麦克风再试一次，或切换到打字验证。'
    return
  }
  voiceTranscript.value = trimmed
  if (phraseMatches(trimmed, currentScene.value.required_phrase, drama.value?.lang ?? 'en')) {
    sceneSuccess.value = true
    sceneError.value = ''
    showTarget.value = true
    toast.success('说对了，这一幕通过。')
  } else {
    attempts.value += 1
    sceneError.value = `还差一点。必须说出「${currentScene.value.required_phrase}」这个正确形式。`
    if (attempts.value >= 2) showTarget.value = true
  }
}

function startVoice() {
  if (!currentScene.value || listening.value || sceneSuccess.value) return
  const Ctor = getRecognitionCtor()
  if (!voiceSupported.value || !Ctor) {
    textMode.value = true
    toast.warning('当前浏览器不支持语音识别，请用打字验证')
    return
  }
  try {
    recognition = new Ctor()
    recognition.lang = LOCALES[drama.value?.lang ?? 'en'] ?? 'en-US'
    recognition.interimResults = false
    recognition.continuous = false
    recognition.onresult = (event) => {
      let text = ''
      for (let index = 0; index < event.results.length; index += 1) {
        text += `${event.results[index][0]?.transcript ?? ''} `
      }
      checkSceneAnswer(text.trim())
    }
    recognition.onerror = (event) => {
      listening.value = false
      if (event.error === 'not-allowed') {
        sceneError.value = '麦克风权限被拒绝，可以在浏览器权限里允许，或用打字验证。'
      } else if (event.error === 'no-speech') {
        sceneError.value = '没有听到语音，请靠近麦克风再说一次。'
      } else {
        sceneError.value = '语音识别中断，可以再试一次或用打字验证。'
      }
    }
    recognition.onend = () => {
      listening.value = false
    }
    sceneError.value = ''
    voiceTranscript.value = ''
    listening.value = true
    recognition.start()
  } catch {
    listening.value = false
    sceneError.value = '语音识别启动失败，请用打字验证。'
  }
}

function stopListening() {
  try {
    recognition?.stop()
  } catch {
    // ignore
  }
  recognition = null
  listening.value = false
}

function verifyTyped() {
  if (!typedAnswer.value.trim()) {
    sceneError.value = '先输入你准备说的正确形式。'
    return
  }
  checkSceneAnswer(typedAnswer.value)
}

function advanceScene() {
  if (!sceneSuccess.value || !drama.value) return
  const next = sceneIndex.value + 1
  sceneIndex.value = next
  if (selectedKey.value) updateDramaScene(selectedKey.value, next)
  refreshCached()
  resetSceneState()
  if (next >= drama.value.scenes.length) {
    void nextTick(() => {
      cardRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }
}

function playNpcLine() {
  if (currentScene.value && drama.value) speakAtRate(currentScene.value.npc_line, drama.value.lang, 0.9)
}

function playTarget() {
  if (currentScene.value && drama.value) speakAtRate(currentScene.value.target_sentence, drama.value.lang, 0.9)
}

function playRecap() {
  if (!recapText.value || !drama.value) return
  speakAtRate(recapText.value, drama.value.lang, 0.92)
}

function downloadRecap() {
  if (!drama.value) return
  const text = [
    drama.value.title,
    `知识点：${drama.value.target_label}`,
    '',
    '30 秒复盘稿：',
    ...drama.value.recap.map((line, index) => `${index + 1}. ${line}`),
    '',
    '说明：朗读由浏览器语音合成完成，本文件是复盘文本，不是音频文件。'
  ].join('\n')
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${drama.value.title.replace(/[\\/:*?"<>|]/g, '_')}-复盘.txt`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  toast.success('复盘文本已下载')
}

async function generateDrama(force = false) {
  if (generating.value) return
  if (!selectedGroup.value || !representative.value) {
    toast.warning('先选择一个错题组')
    return
  }
  if (!representative.value.correct_answer) {
    pageError.value = '这条错题缺少正确答案，先去练习页重做一次再生成。'
    return
  }
  if (force) {
    const ok = await confirmRegenerate()
    if (!ok) return
  }
  if (quotaRemaining.value === 0) {
    pageError.value = '今日 AI 配额已用完，已缓存的短剧仍可打开。'
    return
  }
  generating.value = true
  pageError.value = ''
  try {
    const result = await api.generateDrama({
      lang: selectedGroup.value.lang,
      target_label: selectedGroup.value.label,
      prompt: representative.value.prompt,
      correct_answer: representative.value.correct_answer,
      last_answer: representative.value.last_answer,
      explanation: representative.value.explanation
    })
    const saved = saveDrama(selectedGroup.value.key, selectedGroup.value.label, result.drama)
    drama.value = result.drama
    sceneIndex.value = 0
    quota.value = result.quota
    refreshCached()
    resetSceneState()
    if (saved) toast.success('6 幕短剧已生成并保存到本机')
    await nextTick()
    cardRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  } catch (err) {
    if (err instanceof ApiError) {
      pageError.value = err.code === 42902 ? '今日 AI 配额已用完，已缓存的短剧仍可打开。' : err.message
      if (err.code === 42902) void loadQuota()
    } else {
      pageError.value = '短剧生成失败，请稍后重试'
    }
  } finally {
    generating.value = false
  }
}

function confirmRegenerate(): Promise<boolean> {
  return confirmDialog({
    title: '重新生成短剧',
    message: '重新生成会覆盖本机已保存的这部短剧，并消耗 1 次 AI 配额。继续吗？',
    confirmText: '重新生成'
  })
}

function resetDramaProgress() {
  if (!selectedKey.value) return
  sceneIndex.value = 0
  resetSceneState()
  updateDramaScene(selectedKey.value, 0)
  refreshCached()
  toast.info('已回到第 1 幕')
}

function formatDate(value: string | null): string {
  if (!value) return '无记录'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '无记录'
  return date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

watch(scope, () => {
  if (!visibleGroups.value.some((group) => group.key === selectedKey.value)) chooseFirstVisible()
})

onMounted(() => {
  void loadQuota()
  void loadMistakes().then(() => {
    if (!selectedKey.value) chooseFirstVisible()
  })
})

onBeforeUnmount(() => {
  stopListening()
  stopSpeaking()
})
</script>

<template>
  <section class="drama-page">
    <div class="page-head">
      <p class="eyebrow">错题短剧</p>
      <h1 class="serif">把错题演出来，说到对才让剧情继续。</h1>
      <p class="sub">选一组最近反复错的题，生成 6 幕生活短剧。每一幕必须说出正确形式才能推进，最后给你一份 30 秒复盘。</p>
    </div>

    <div class="drama-layout">
      <aside v-reveal class="panel mistake-panel">
        <div class="panel-head">
          <div>
            <span class="eyebrow">错题素材</span>
            <h2 class="serif">从哪道题开始？</h2>
          </div>
          <span class="mistake-count">{{ groups.length }} 组</span>
        </div>

        <div class="scope-chips">
          <button type="button" class="chip" :class="{ active: scope === 'week' }" @click="setScope('week')">本周错误</button>
          <button type="button" class="chip" :class="{ active: scope === 'all' }" @click="setScope('all')">全部错题</button>
        </div>

        <div v-if="loading" class="panel state-panel small-state">正在读取错题…</div>
        <div v-else-if="loadError" class="panel state-panel small-state error">{{ loadError }}</div>
        <div v-else-if="!visibleGroups.length" class="empty-mistakes">
          <p>{{ scope === 'week' ? '本周还没有错题。' : '错题本是空的。' }}</p>
          <button v-if="scope === 'week' && groups.length" type="button" class="btn btn-ghost" @click="setScope('all')">查看全部错题</button>
          <RouterLink v-else class="btn btn-ghost" to="/practice">去练习</RouterLink>
        </div>
        <div v-else class="mistake-list">
          <button
            v-for="group in visibleGroups"
            :key="group.key"
            type="button"
            class="mistake-row"
            :class="{ active: group.key === selectedKey }"
            @click="selectGroup(group)"
          >
            <span class="mistake-main">
              <span class="mistake-title">
                <b>{{ group.label }}</b>
                <LangBadge :lang="group.lang" />
              </span>
              <span class="mistake-meta">累计答错 {{ group.wrongs }} 次 · {{ formatDate(group.lastAt) }}</span>
              <span class="mistake-sample">{{ group.items[0]?.prompt }}</span>
            </span>
            <span class="mistake-side">
              <span v-if="cachedDramas.some((item) => item.group_key === group.key)" class="cached-badge">有剧本</span>
              <span class="row-arrow">→</span>
            </span>
          </button>
        </div>
      </aside>

      <main class="drama-main">
        <div v-if="generating" class="panel generating-panel anim-panel" aria-busy="true" aria-live="polite">
          <span class="spinner" aria-hidden="true" />
          <div>
            <span class="eyebrow">正在写剧本</span>
            <h2 class="serif">6 幕连续短剧 + 30 秒复盘</h2>
            <p>AI 正在把你的错题改写成生活场景，通常需要 10–40 秒。</p>
          </div>
        </div>

        <template v-else-if="drama">
          <section ref="cardRef" class="panel drama-panel anim-rise">
            <div class="drama-top">
              <div>
                <div class="meta-line">
                  <span class="eyebrow">错题短剧</span>
                  <LangBadge :lang="drama.lang" />
                  <span class="meta-pill">{{ drama.target_label }}</span>
                  <span class="meta-pill">6 幕</span>
                </div>
                <h2 class="serif">{{ drama.title }}</h2>
                <p class="setting">{{ drama.setting }}</p>
                <p class="characters">角色：{{ drama.characters.join(' / ') }}</p>
              </div>
              <div class="drama-actions">
                <button type="button" class="btn btn-ghost small" :disabled="generating" @click="generateDrama(true)">重新生成</button>
                <button type="button" class="btn btn-ghost small" @click="selectedKey = ''; drama = null">换一个错题</button>
              </div>
            </div>

            <div class="drama-progress">
              <span>进度 {{ progressCount }} / {{ drama.scenes.length }}</span>
              <div class="scene-progress">
                <i
                  v-for="(scene, index) in drama.scenes"
                  :key="scene.index"
                  :class="{ done: index < sceneIndex, active: index === sceneIndex && !completed }"
                  :title="scene.title"
                />
              </div>
            </div>

            <div v-if="pageError" class="page-error" role="alert">{{ pageError }}</div>

            <section v-if="completed" class="recap-panel anim-rise">
              <span class="eyebrow">6 幕完成</span>
              <h2 class="serif">30 秒复盘</h2>
              <p class="recap-lead">把这条复盘在出门前听一遍，再自己复述一次。</p>
              <ol class="recap-list">
                <li v-for="(line, index) in drama.recap" :key="index">{{ line }}</li>
              </ol>
              <div class="recap-actions">
                <button type="button" class="btn btn-primary" @click="playRecap">播放 30 秒复盘</button>
                <button type="button" class="btn btn-ghost" @click="downloadRecap">下载复盘文本</button>
                <button type="button" class="btn btn-ghost" @click="resetDramaProgress">再练一遍</button>
              </div>
              <p class="recap-note">复盘用浏览器语音合成朗读，实际时长取决于设备语速；下载的是文字稿，不是音频文件。</p>
            </section>

            <section v-else-if="currentScene" class="scene-panel anim-rise">
              <div class="scene-head">
                <span class="scene-index">第 {{ sceneIndex + 1 }} 幕 / {{ drama.scenes.length }}</span>
                <h3 class="serif">{{ currentScene.title }}</h3>
                <p>{{ currentScene.situation }}</p>
              </div>

              <div class="npc-bubble">
                <div class="bubble-head">
                  <span>{{ npcRole }}</span>
                  <button type="button" class="mini-play" @click="playNpcLine">听对方</button>
                </div>
                <p class="npc-line">{{ currentScene.npc_line }}</p>
                <p class="npc-zh">{{ currentScene.npc_line_zh }}</p>
              </div>

              <div class="cue-box">
                <div class="cue-head">
                  <span>轮到你说</span>
                  <button type="button" class="mini-play" @click="showTarget = !showTarget">
                    {{ showTarget ? '隐藏提示' : '看提示' }}
                  </button>
                </div>
                <p>{{ currentScene.cue }}</p>
                <p v-if="currentScene.hint" class="cue-hint">提示：{{ currentScene.hint }}</p>
                <p v-if="showTarget" class="target-hint">
                  <b>{{ currentScene.target_sentence }}</b><br />
                  <span>{{ currentScene.target_zh }}</span>
                </p>
              </div>

              <div class="answer-toolbar">
                <button type="button" class="btn btn-primary speak-button" :disabled="listening || sceneSuccess" @click="startVoice">
                  {{ listening ? '正在听…' : sceneSuccess ? '已说对' : '开始说' }}
                </button>
                <button v-if="listening" type="button" class="btn btn-ghost" @click="stopListening">停止</button>
                <button type="button" class="btn btn-ghost" @click="textMode = !textMode">
                  {{ textMode ? '收起打字' : '没麦克风？打字验证' }}
                </button>
                <button v-if="sceneSuccess" type="button" class="btn btn-primary" @click="advanceScene">
                  {{ sceneIndex + 1 >= drama.scenes.length ? '完成 6 幕' : '进入下一幕' }}
                </button>
              </div>

              <div v-if="textMode" class="typed-verify">
                <input
                  v-model="typedAnswer"
                  class="text-input"
                  :placeholder="`输入这一幕的正确${LANG_LABELS[drama.lang]}台词`"
                  :disabled="sceneSuccess"
                  @keydown.enter="verifyTyped"
                />
                <button type="button" class="btn btn-ghost" :disabled="sceneSuccess" @click="verifyTyped">验证</button>
              </div>

              <p v-if="voiceTranscript" class="voice-transcript">识别：{{ voiceTranscript }}</p>
              <p v-if="sceneError" class="scene-error" role="alert">{{ sceneError }}</p>
              <div v-if="sceneSuccess" class="scene-success" aria-live="polite">
                <b>说对了。{{ currentScene.target_sentence }}</b>
                <p>{{ currentScene.target_zh }}</p>
                <button type="button" class="mini-play" @click="playTarget">再听正确句</button>
              </div>
              <p class="scene-rule">必须说出正确形式才能继续；错误不会推进剧情，看提示后仍需要自己说对。</p>
              <p v-if="!voiceSupported" class="scene-rule">当前浏览器不支持语音识别，请用“没麦克风？打字验证”。</p>
            </section>
          </section>
        </template>

        <template v-else-if="selectedGroup">
          <section v-reveal="{ delay: 40 }" class="panel setup-panel">
            <div class="setup-head">
              <div>
                <span class="eyebrow">准备素材</span>
                <h2 class="serif">{{ selectedGroup.label }}</h2>
                <p class="setup-meta">
                  <LangBadge :lang="selectedGroup.lang" />
                  累计答错 {{ selectedGroup.wrongs }} 次 · 最近 {{ formatDate(selectedGroup.lastAt) }}
                </p>
              </div>
              <span class="quota-chip" v-if="quota">今日 AI {{ quota.used }}/{{ quota.limit }} · 剩 {{ quotaRemaining }}</span>
            </div>

            <div class="context-card">
              <span class="context-label">原题</span>
              <p>{{ representative?.prompt }}</p>
              <div class="context-row">
                <span><b>上次作答</b>{{ representative?.last_answer || '（空）' }}</span>
                <span><b>正确答案</b>{{ representative?.correct_answer || '—' }}</span>
              </div>
              <p v-if="representative?.explanation" class="context-explanation">{{ representative.explanation }}</p>
            </div>

            <div class="setup-actions">
              <button
                type="button"
                class="btn btn-primary"
                :disabled="generating || !representative?.correct_answer || quotaRemaining === 0"
                @click="generateDrama()"
              >
                {{ generating ? '生成中…' : '生成 6 幕短剧' }}
              </button>
              <button v-if="cachedForSelected" type="button" class="btn btn-ghost" @click="generateDrama(true)">重新生成</button>
              <RouterLink class="btn btn-ghost" to="/practice">去练习页</RouterLink>
            </div>
            <p class="setup-note">生成消耗 1 次 AI 配额，成功后才计入；剧本会自动保存在本机，可离线打开。</p>
            <p v-if="quotaRemaining === 0" class="quota-empty">今日 AI 配额已用完；已缓存的剧本仍可打开。</p>
            <p v-if="!representative?.correct_answer" class="page-error">这条错题缺少正确答案，先去练习页重做一次再生成。</p>
            <p v-if="pageError" class="page-error" role="alert">{{ pageError }}</p>
          </section>
        </template>

        <section v-else class="panel empty-drama anim-rise">
          <span class="eyebrow">先选一道错题</span>
          <h2 class="serif">左边选一组，再让 AI 写成短剧。</h2>
          <p>优先选最近反复错的知识点；每一幕都要说对正确形式，才会继续。</p>
        </section>
      </main>
    </div>
  </section>
</template>

<style scoped>
.drama-page {
  max-width: 1120px;
  margin: 0 auto;
}

.drama-layout {
  display: grid;
  grid-template-columns: minmax(280px, 330px) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.mistake-panel {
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

.mistake-count,
.quota-chip {
  font-size: 11px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 3px 8px;
  white-space: nowrap;
}

.scope-chips {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  margin-top: 13px;
}

.small-state {
  margin-top: 12px;
  padding: 12px;
  font-size: 12px;
}

.empty-mistakes {
  margin-top: 12px;
  padding: 12px;
  border-radius: 10px;
  background: var(--surface-2);
  font-size: 12px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.empty-mistakes .btn {
  margin-top: 8px;
}

.mistake-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 11px;
  max-height: 560px;
  overflow-y: auto;
  padding-right: 2px;
}

.mistake-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  color: var(--ink);
  text-align: left;
  padding: 9px 10px;
  font-family: inherit;
  cursor: pointer;
}

.mistake-row:hover {
  border-color: var(--jade);
}

.mistake-row.active {
  border-color: var(--jade-line);
  background: var(--jade-soft);
}

.mistake-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.mistake-title {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.mistake-title b {
  font-size: 12.5px;
  font-weight: 600;
}

.mistake-meta {
  font-size: 10px;
  color: var(--ink-faint);
}

.mistake-sample {
  font-size: 10.5px;
  color: var(--ink-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 210px;
}

.mistake-side {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 5px;
}

.cached-badge {
  font-size: 9.5px;
  color: var(--jade-deep);
  background: var(--jade-soft);
  border: 1px solid var(--jade-line);
  border-radius: 999px;
  padding: 1px 5px;
  white-space: nowrap;
}

.row-arrow {
  font-size: 11px;
  color: var(--ink-faint);
}

.drama-main {
  min-width: 0;
}

.generating-panel {
  display: flex;
  align-items: center;
  gap: 17px;
  padding: 26px;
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
  font-size: 21px;
  margin: 5px 0;
}

.generating-panel p {
  font-size: 12px;
  color: var(--ink-soft);
}

.setup-panel,
.drama-panel,
.empty-drama {
  padding: 22px 24px;
}

.setup-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.setup-head h2 {
  font-size: 26px;
  margin: 6px 0 7px;
}

.setup-meta {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--ink-faint);
}

.context-card {
  margin-top: 18px;
  padding: 14px 16px;
  border-radius: 11px;
  border: 1px solid var(--line);
  background: var(--paper);
}

.context-label {
  font-size: 10px;
  letter-spacing: 0.12em;
  color: var(--ink-faint);
  font-weight: 600;
}

.context-card > p {
  margin-top: 6px;
  font-size: 14px;
  line-height: 1.65;
}

.context-row {
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  margin-top: 9px;
  font-size: 12px;
  color: var(--ink-soft);
}

.context-row b {
  font-size: 10px;
  color: var(--ink-faint);
  margin-right: 5px;
}

.context-explanation {
  padding-top: 9px;
  border-top: 1px dashed var(--line);
  color: var(--ink-soft);
  font-size: 12px !important;
}

.setup-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 16px;
}

.setup-note {
  margin-top: 9px;
  font-size: 11px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.quota-empty,
.page-error {
  margin-top: 8px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--amber-ink);
}

.page-error {
  color: var(--danger);
}

.empty-drama h2 {
  font-size: 25px;
  margin: 7px 0 8px;
}

.empty-drama p {
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-soft);
}

.drama-panel {
  scroll-margin-top: 80px;
}

.drama-top {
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

.drama-top h2 {
  font-size: 31px;
  margin: 8px 0 6px;
}

.setting {
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--ink-soft);
  max-width: 700px;
}

.characters {
  margin-top: 5px;
  font-size: 11px;
  color: var(--ink-faint);
}

.drama-actions {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
  justify-content: flex-end;
  flex-shrink: 0;
}

.drama-progress {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 15px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
  font-size: 11px;
  color: var(--ink-faint);
}

.scene-progress {
  display: flex;
  gap: 4px;
  flex: 1;
}

.scene-progress i {
  height: 5px;
  flex: 1;
  border-radius: 999px;
  background: var(--surface-2);
}

.scene-progress i.done {
  background: var(--jade);
}

.scene-progress i.active {
  background: var(--amber);
}

.scene-panel {
  margin-top: 16px;
}

.scene-head {
  padding: 14px 16px;
  border-radius: 11px;
  background: var(--surface-2);
}

.scene-index {
  font-size: 10px;
  letter-spacing: 0.1em;
  color: var(--ink-faint);
}

.scene-head h3 {
  font-size: 22px;
  margin: 5px 0 3px;
}

.scene-head p {
  font-size: 12px;
  line-height: 1.6;
  color: var(--ink-soft);
}

.npc-bubble {
  margin-top: 12px;
  padding: 13px 15px;
  border-radius: 11px;
  border: 1px solid var(--line);
  background: var(--paper);
}

.bubble-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--ink-faint);
}

.npc-line {
  margin-top: 7px;
  font-size: 17px;
  line-height: 1.55;
}

.npc-zh {
  margin-top: 3px;
  font-size: 12px;
  color: var(--ink-soft);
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

.mini-play:hover {
  border-color: var(--jade);
}

.cue-box {
  margin-top: 12px;
  padding: 13px 15px;
  border-radius: 11px;
  border: 1px solid var(--jade-line);
  background: var(--jade-soft);
}

.cue-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  font-weight: 600;
  color: var(--jade-deep);
}

.cue-box > p {
  margin-top: 7px;
  font-size: 13.5px;
  line-height: 1.65;
}

.cue-hint {
  font-size: 11.5px !important;
  color: var(--ink-soft);
}

.target-hint {
  padding-top: 8px;
  border-top: 1px dashed var(--jade-line);
  color: var(--jade-deep);
}

.target-hint b {
  font-size: 15px;
}

.target-hint span {
  font-size: 11.5px;
  color: var(--ink-soft);
}

.answer-toolbar {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  margin-top: 14px;
}

.speak-button {
  min-width: 108px;
}

.typed-verify {
  display: flex;
  gap: 8px;
  margin-top: 9px;
}

.typed-verify .text-input {
  flex: 1;
  min-width: 0;
}

.voice-transcript {
  margin-top: 9px;
  font-size: 12px;
  color: var(--ink-soft);
  line-height: 1.6;
}

.scene-error {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--danger-line);
  background: var(--danger-soft);
  color: var(--danger-ink);
  font-size: 12px;
  line-height: 1.6;
}

.scene-success {
  margin-top: 10px;
  padding: 11px 13px;
  border-radius: 9px;
  border: 1px solid var(--success-line);
  background: var(--success-soft);
  font-size: 12.5px;
  line-height: 1.65;
}

.scene-success p {
  margin-top: 3px;
  color: var(--ink-soft);
}

.scene-success .mini-play {
  margin-top: 6px;
}

.scene-rule {
  margin-top: 12px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.recap-panel {
  margin-top: 16px;
  padding: 18px 20px;
  border-radius: 12px;
  border: 1px solid var(--jade-line);
  background: var(--jade-soft);
}

.recap-panel h2 {
  font-size: 28px;
  margin: 6px 0;
}

.recap-lead {
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--ink-soft);
}

.recap-list {
  margin: 12px 0 0;
  padding-left: 20px;
  font-size: 13px;
  line-height: 1.8;
}

.recap-list li {
  margin-bottom: 4px;
}

.recap-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 14px;
}

.recap-note {
  margin-top: 10px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ink-faint);
}

.btn.small {
  padding: 6px 12px;
  font-size: 12px;
}

@media (max-width: 900px) {
  .drama-layout {
    grid-template-columns: 1fr;
  }

  .mistake-panel {
    position: static;
  }

  .mistake-list {
    max-height: 300px;
  }

  .drama-top {
    flex-direction: column;
  }

  .drama-actions {
    justify-content: flex-start;
  }
}

@media (max-width: 680px) {
  .setup-panel,
  .drama-panel,
  .empty-drama {
    padding: 18px 16px;
  }

  .drama-top h2 {
    font-size: 25px;
  }

  .typed-verify {
    flex-direction: column;
  }

  .recap-panel {
    padding: 15px;
  }
}
</style>