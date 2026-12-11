<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, ApiError } from '@/api'
import { toast } from '@/composables/useFeedback'
import type {
  DashboardData,
  GrammarSummary,
  NoteSummary,
  ReviewSummary,
  SearchResult,
  StatsOverview,
  WordSummary
} from '@shared/types'
import LangBadge from '@/components/LangBadge.vue'
import IpaHover from '@/components/IpaHover.vue'
import BaseIcon from '@/components/BaseIcon.vue'
import AnimatedNumber from '@/components/AnimatedNumber.vue'
import { toHtmlLang } from '@/utils/lang'
import { readCache, writeCache } from '@/utils/cache'
import {
  formatOutputSeconds,
  OUTPUT_UPDATED_EVENT,
  outputSummary,
  type OutputSummary
} from '@/utils/outputQuota'
import { loadMemorizeState, summarizeMemorize } from '@/utils/memorize'

const router = useRouter()
const route = useRoute()

const STORAGE_STATE = 'linguanote.search.state'
const STORAGE_RECENT = 'linguanote.search.recent'

interface SavedState {
  q?: string
  lang?: string
  pos?: string
  exam?: string
}

function loadState(): SavedState {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_STATE) ?? '{}') as SavedState
  } catch {
    return {}
  }
}

function loadRecent(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_RECENT) ?? '[]') as unknown
    return Array.isArray(parsed) ? parsed.map(String).slice(0, 6) : []
  } catch {
    return []
  }
}

const saved = loadState()
const quickQuery = typeof route.query.q === 'string' ? route.query.q : ''
const q = ref(quickQuery || saved.q || '')
const lang = ref(saved.lang ?? 'all')
const pos = ref(saved.pos ?? 'all')
const exam = ref(saved.exam ?? '')
const loading = ref(false)
const error = ref('')
const result = ref<SearchResult | null>(null)
const searchLimit = ref(20)
const hasMore = ref({ words: false, grammar: false, notes: false })
const grammarPreview = ref<GrammarSummary[]>([])
const health = ref<{ words: number; grammar: number } | null>(null)
const review = ref<ReviewSummary | null>(null)
const overview = ref<StatsOverview | null>(null)
const output = ref<OutputSummary>(outputSummary())
const memorize = summarizeMemorize(loadMemorizeState())
const recent = ref<string[]>(loadRecent())
const inputRef = ref<HTMLInputElement | null>(null)
const addedIds = ref<Set<number>>(new Set())
const suggestOpen = ref(false)
const suggestIndex = ref(-1)

let timer: ReturnType<typeof setTimeout> | undefined
let requestId = 0

const EXAMS: Record<string, string[]> = {
  en: ['中考', '高考', '四级', '六级', '考研', '托福', '雅思', 'GRE'],
  ja: ['常用', 'JLPT N5', 'JLPT N4', 'JLPT N3', 'JLPT N2', 'JLPT N1'],
  ko: ['TOPIK 初级', 'TOPIK 中级', 'TOPIK 高级']
}

const langOptions = [
  { value: 'all', label: '全部' },
  { value: 'en', label: '英语' },
  { value: 'ja', label: '日语' },
  { value: 'ko', label: '韩语 · Beta' }
]

const posOptions = [
  { value: 'all', label: '全部' },
  { value: 'noun', label: '名词' },
  { value: 'verb', label: '动词' },
  { value: 'adj', label: '形容词' },
  { value: 'adv', label: '副词' }
]

const availableExams = computed(() => EXAMS[lang.value] ?? [])
const hasQuery = computed(() => q.value.trim().length > 0)
const totalResults = computed(() =>
  result.value
    ? result.value.groups.words.length + result.value.groups.grammar.length + result.value.groups.notes.length
    : 0
)
const hasMoreAny = computed(
  () => hasMore.value.words || hasMore.value.grammar || hasMore.value.notes
)
const suggestOptions = computed(() => {
  if (!result.value || !hasQuery.value || result.value.query !== q.value.trim()) return []
  return result.value.groups.words.slice(0, 6)
})

const today = (() => {
  const now = new Date()
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  return `${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${week[now.getDay()]}`
})()

function saveState() {
  sessionStorage.setItem(
    STORAGE_STATE,
    JSON.stringify({ q: q.value, lang: lang.value, pos: pos.value, exam: exam.value })
  )
}

function remember(term: string) {
  const value = term.trim()
  if (!value) return
  recent.value = [value, ...recent.value.filter((item) => item !== value)].slice(0, 6)
  localStorage.setItem(STORAGE_RECENT, JSON.stringify(recent.value))
}

function scheduleSearch() {
  if (timer) clearTimeout(timer)
  if (!hasQuery.value) {
    result.value = null
    error.value = ''
    loading.value = false
    return
  }
  loading.value = true
  timer = setTimeout(runSearch, 250)
}

async function runSearch() {
  if (!hasQuery.value) return
  loading.value = true
  const current = ++requestId
  try {
    const data = await api.search({
      q: q.value.trim(),
      lang: lang.value,
      pos: pos.value,
      exam: exam.value || undefined,
      limit: searchLimit.value
    })
    if (current !== requestId) return
    result.value = data
    hasMore.value = data.has_more
    error.value = ''
    saveState()
  } catch (err) {
    if (current !== requestId) return
    result.value = null
    hasMore.value = { words: false, grammar: false, notes: false }
    error.value = err instanceof ApiError ? err.message : '搜索失败，请稍后重试'
  } finally {
    if (current === requestId) loading.value = false
  }
}

function loadMore() {
  if (loading.value || searchLimit.value >= 50) return
  searchLimit.value = Math.min(50, searchLimit.value + 20)
  runSearch()
}

function onEnter() {
  if (timer) clearTimeout(timer)
  closeSuggestions()
  remember(q.value)
  runSearch()
}

function closeSuggestions() {
  suggestOpen.value = false
  suggestIndex.value = -1
}

function openSuggestions() {
  if (hasQuery.value && suggestOptions.value.length && document.activeElement === inputRef.value) {
    suggestOpen.value = true
  }
}

function chooseSuggestion(word: WordSummary) {
  closeSuggestions()
  openWord(word)
}

function onInputFocus() {
  openSuggestions()
}

function onInputKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    if (suggestOpen.value && suggestIndex.value >= 0 && suggestOptions.value[suggestIndex.value]) {
      event.preventDefault()
      chooseSuggestion(suggestOptions.value[suggestIndex.value])
      return
    }
    closeSuggestions()
    onEnter()
    return
  }
  if (event.key === 'Escape') {
    if (suggestOpen.value) {
      event.preventDefault()
      event.stopPropagation()
      closeSuggestions()
    }
    return
  }
  if (!suggestOpen.value || !suggestOptions.value.length) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    suggestIndex.value = (suggestIndex.value + 1) % suggestOptions.value.length
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    suggestIndex.value =
      suggestIndex.value <= 0 ? suggestOptions.value.length - 1 : suggestIndex.value - 1
  }
}

function openWord(word: WordSummary) {
  closeSuggestions()
  remember(q.value)
  router.push(`/word/${word.id}`)
}

async function addWordToBook(word: WordSummary) {
  if (addedIds.value.has(word.id)) return
  try {
    const result = await api.addWordbook(word.id)
    addedIds.value = new Set([...addedIds.value, word.id])
    toast.success(result.created ? '已加入生词本' : '这个词已在生词本中')
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '加入生词本失败')
  }
}

function openGrammar(grammar: GrammarSummary) {
  remember(q.value)
  router.push({ name: 'grammar', query: { id: String(grammar.id) } })
}

function openNote(note: NoteSummary) {
  remember(q.value)
  if (note.target_type === 'word') router.push(`/word/${note.target_id}`)
  else router.push({ name: 'grammar', query: { id: String(note.target_id) } })
}

function useSuggestion(term: string) {
  q.value = term
  remember(term)
}

async function pasteSearch() {
  try {
    const text = await navigator.clipboard.readText()
    const value = text.trim().slice(0, 100)
    if (!value) {
      toast.warning('剪贴板为空')
      return
    }
    q.value = value
    remember(value)
  } catch {
    toast.warning('无法读取剪贴板，请检查浏览器权限')
  }
}

function clearSearch() {
  q.value = ''
  result.value = null
  error.value = ''
  searchLimit.value = 20
  hasMore.value = { words: false, grammar: false, notes: false }
  closeSuggestions()
  inputRef.value?.focus()
}

watch(q, () => {
  searchLimit.value = 20
  if (!q.value.trim()) closeSuggestions()
  scheduleSearch()
})
watch(suggestOptions, (options) => {
  if (!options.length) {
    closeSuggestions()
    return
  }
  suggestIndex.value = -1
  if (document.activeElement === inputRef.value) suggestOpen.value = true
})
watch([lang, pos, exam], () => {
  if (exam.value && !availableExams.value.includes(exam.value)) exam.value = ''
  searchLimit.value = 20
  if (hasQuery.value) scheduleSearch()
})
watch(lang, saveState)
watch(
  () => route.query.q,
  (value) => {
    if (typeof value === 'string' && value.trim()) {
      q.value = value.trim().slice(0, 100)
    }
  }
)

function onWindowScroll() {
  if (suggestOpen.value) closeSuggestions()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === '/' && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) {
    event.preventDefault()
    inputRef.value?.focus()
  }
  if (event.key === 'Escape' && document.activeElement === inputRef.value) {
    if (suggestOpen.value) {
      event.preventDefault()
      closeSuggestions()
      return
    }
    clearSearch()
  }
}

function applyDashboard(data: DashboardData) {
  health.value = { words: data.health.words, grammar: data.health.grammar }
  grammarPreview.value = data.grammar
  review.value = data.review
  overview.value = data.overview
}

function loadDashboard() {
  const cached = readCache<DashboardData>('dashboard.v1')
  if (cached) applyDashboard(cached)
  api
    .dashboard()
    .then((data) => {
      applyDashboard(data)
      writeCache('dashboard.v1', data)
    })
    .catch(() => undefined)
}

function refreshOutput() {
  output.value = outputSummary()
}

onMounted(async () => {
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('scroll', onWindowScroll, { passive: true })
  window.addEventListener(OUTPUT_UPDATED_EVENT, refreshOutput)
  refreshOutput()
  loadDashboard()
  if (hasQuery.value) runSearch()
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('scroll', onWindowScroll)
  window.removeEventListener(OUTPUT_UPDATED_EVENT, refreshOutput)
  if (timer) clearTimeout(timer)
})
</script>

<template>
  <section class="search-page">
    <div class="hero">
      <p class="eyebrow">{{ today }}</p>
      <h1 class="serif">把查过的词，<em>都变成记住的词</em>。</h1>
      <p class="sub">一个搜索框，查遍英语、日语、韩语。支持词形、假名、罗马音与中文释义。</p>
      <div class="search-box">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.6-3.6" />
        </svg>
        <input
          ref="inputRef"
          v-model="q"
          type="search"
          placeholder="输入单词、假名、罗马音或中文释义…"
          aria-label="全局搜索"
          role="combobox"
          aria-autocomplete="list"
          aria-controls="search-suggest-list"
          :aria-expanded="suggestOpen"
          :aria-activedescendant="suggestOpen && suggestIndex >= 0 ? `search-suggest-${suggestIndex}` : undefined"
          autocomplete="off"
          @focus="onInputFocus"
          @blur="closeSuggestions"
          @keydown="onInputKeydown"
        />
        <button v-if="hasQuery" class="clear-btn" aria-label="清空搜索" @click="clearSearch">×</button>
        <kbd v-else class="kbd">/</kbd>
        <ul
          v-if="suggestOpen && suggestOptions.length"
          id="search-suggest-list"
          class="search-suggest"
          role="listbox"
          aria-label="搜索建议"
        >
          <li
            v-for="(word, index) in suggestOptions"
            :id="`search-suggest-${index}`"
            :key="word.id"
            role="option"
            :aria-selected="index === suggestIndex"
            :class="['suggest-row', { active: index === suggestIndex }]"
            @mouseenter="suggestIndex = index"
            @mousedown.prevent="chooseSuggestion(word)"
          >
            <span class="suggest-main">
              <b :lang="toHtmlLang(word.lang)">{{ word.headword }}</b>
              <span v-if="word.reading" class="suggest-reading" :lang="toHtmlLang(word.lang)">{{ word.reading }}</span>
            </span>
            <span class="suggest-gloss" :lang="word.gloss_lang === 'en' ? 'en' : 'zh-CN'">{{ word.gloss }}</span>
            <LangBadge :lang="word.lang" />
            <span v-if="word.lemma_match" class="lemma-tag">原形</span>
          </li>
        </ul>
        <button class="paste-btn" aria-label="粘贴查询" title="粘贴查询" @click="pasteSearch">
          <BaseIcon name="clipboard" :size="16" />
        </button>
      </div>
      <div class="filters">
        <div class="filter-group">
          <span class="filter-label">语种</span>
          <div class="chips">
            <button
              v-for="item in langOptions"
              :key="item.value"
              :class="['chip', { active: lang === item.value }]"
              @click="lang = item.value"
            >
              {{ item.label }}
            </button>
          </div>
        </div>
        <div class="filter-group">
          <span class="filter-label">词性</span>
          <div class="chips">
            <button
              v-for="item in posOptions"
              :key="item.value"
              :class="['chip', { active: pos === item.value }]"
              @click="pos = item.value"
            >
              {{ item.label }}
            </button>
          </div>
        </div>
        <div v-if="availableExams.length" class="filter-group">
          <span class="filter-label">考纲</span>
          <select v-model="exam" class="select-input" aria-label="考试标签筛选">
            <option value="">全部考试标签</option>
            <option v-for="item in availableExams" :key="item" :value="item">{{ item }}</option>
          </select>
        </div>
      </div>
    </div>

    <div v-if="!hasQuery" class="home-default">
      <RouterLink class="panel output-banner memorize-banner" to="/memorize">
        <div class="output-banner-main">
          <span class="eyebrow">背单词 · 英语</span>
          <strong>
            今日新词 {{ memorize.new_learned }} / {{ memorize.daily_goal }}
            <template v-if="memorize.due_now"> · 待复习 {{ memorize.due_now }}</template>
          </strong>
          <span class="output-banner-sub">
            语境挖空 + 间隔复习 · {{ memorize.level_label }} {{ memorize.level_total }} 词
          </span>
        </div>
        <span class="output-banner-cta">
          {{ memorize.due_now ? '继续回炉' : memorize.new_learned >= memorize.daily_goal ? '继续巩固' : '开始 3 分钟' }} →
        </span>
      </RouterLink>

      <RouterLink class="panel output-banner" :class="{ met: output.remaining === 0 }" to="/output">
        <div class="output-banner-main">
          <span class="eyebrow">本周输出配额</span>
          <strong>{{ output.remaining > 0 ? `还差 ${formatOutputSeconds(output.remaining)}` : '本周已达标' }}</strong>
          <span class="output-banner-sub">
            {{ formatOutputSeconds(output.seconds) }} / 15 分钟 · 只算 ≥10 秒自由表达
          </span>
        </div>
        <div class="output-banner-progress">
          <span :style="{ width: output.percent + '%' }" />
        </div>
        <span class="output-banner-cta">{{ output.remaining > 0 ? '去补说' : '继续练' }} →</span>
      </RouterLink>

      <div class="intro-grid">
        <RouterLink v-reveal class="panel intro-card link-card" to="/review">
          <span class="intro-label">今日待复习</span>
          <strong class="intro-value">
            <AnimatedNumber v-if="review" :value="review.total_due" />
            <template v-else>…</template>
          </strong>
          <span class="muted">张 · 今日已完成 {{ review ? `${review.done_today} / ${review.goal}` : '…' }}</span>
        </RouterLink>
        <RouterLink v-reveal="{ delay: 60 }" class="panel intro-card link-card" to="/wordbook">
          <span class="intro-label">生词本</span>
          <strong class="intro-value">
            <AnimatedNumber v-if="overview" :value="overview.words_total" />
            <template v-else>…</template>
          </strong>
          <span class="muted">词 · 英 {{ overview?.words_by_lang.en ?? '…' }} / 日 {{ overview?.words_by_lang.ja ?? '…' }} / 韩 {{ overview?.words_by_lang.ko ?? '…' }}</span>
        </RouterLink>
        <div v-reveal="{ delay: 120 }" class="panel intro-card note">
          <span class="intro-label">数据说明</span>
          <p>词库共 {{ health ? health.words.toLocaleString('zh-CN') : '…' }} 条、语法 {{ health?.grammar ?? 30 }} 条。英语含中文释义与考纲标签；日语部分释义为英文；韩语当前为精选种子。</p>
        </div>
      </div>

      <section v-reveal="{ delay: 80 }" class="home-section">
        <div class="section-head">
          <h2>最近查询</h2>
          <span class="muted">点击回填搜索</span>
        </div>
        <div v-if="recent.length" class="chips">
          <button v-for="item in recent" :key="item" class="chip chip-sm" @click="useSuggestion(item)">{{ item }}</button>
        </div>
        <p v-else class="muted">还没有查询记录，试试搜索「bath」「食べる」「공부」。</p>
      </section>

      <section v-reveal="{ delay: 140 }" v-if="grammarPreview.length" class="home-section">
        <div class="section-head">
          <h2>语法速览</h2>
          <RouterLink class="more-link" to="/grammar">查看全部</RouterLink>
        </div>
        <div class="panel preview-list">
          <button v-for="item in grammarPreview" :key="item.id" class="preview-row" @click="openGrammar(item)">
            <span class="preview-left">
              <LangBadge :lang="item.lang" />
              <span class="preview-title">{{ item.title }}</span>
            </span>
            <span class="preview-right">
              <span class="level-chip">{{ item.level }}</span>
              <span class="muted preview-meaning">{{ item.meaning_zh }}</span>
            </span>
          </button>
        </div>
      </section>
    </div>

    <div v-else class="results">
      <p class="results-meta">
        搜索「<b>{{ q.trim() }}</b>」<template v-if="!loading"> · 显示 {{ totalResults }} 条<template v-if="hasMoreAny">（还有更多）</template></template>
      </p>

      <div v-if="loading" class="panel result-skeleton" role="status" aria-busy="true">
        <span class="sr-only">正在检索三语词库</span>
        <div v-for="row in 3" :key="row" class="skeleton-row">
          <div class="skeleton-lines">
            <span class="skeleton" style="width: 38%; height: 20px" />
            <span class="skeleton" style="width: 64%; height: 12px" />
          </div>
          <span class="skeleton" style="width: 120px; height: 26px; border-radius: 999px" />
        </div>
      </div>
      <div v-else-if="error" class="panel state-panel error">
        {{ error }}
        <button class="btn btn-ghost retry" @click="runSearch">重试</button>
      </div>
      <template v-else-if="result">
        <div v-if="result.groups.words.length" class="panel result-group anim-rise">
          <div class="group-head"><h3>词条</h3><span>{{ result.groups.words.length }} 条</span></div>
          <div
            v-for="word in result.groups.words"
            :key="word.id"
            class="result-row"
            @click="openWord(word)"
          >
            <button type="button" class="result-main" @click.stop="openWord(word)">
              <IpaHover :word="word.headword" :lang="word.lang" class="row-main-wrap">
                <span class="row-main">
                  <span class="row-title serif" :lang="toHtmlLang(word.lang)">{{ word.headword }}</span>
                  <span class="row-sub" :lang="toHtmlLang(word.lang)">
                    <template v-if="word.reading">{{ word.reading }}</template>
                    <template v-if="word.reading && word.pos_tags.length"> · </template>
                    <template v-if="word.pos_tags.length">{{ word.pos_tags.join(' / ') }}</template>
                  </span>
                  <span class="row-gloss-mobile" :lang="word.gloss_lang === 'en' ? 'en' : 'zh-CN'">
                    <span v-if="word.gloss_lang === 'en'" class="gloss-lang">英文释义</span>
                    {{ word.gloss }}
                  </span>
                </span>
              </IpaHover>
            </button>
            <span class="row-side">
              <LangBadge :lang="word.lang" />
              <span v-if="word.lemma_match" class="lemma-tag" title="按原形匹配">原形</span>
              <span v-for="tag in word.exam_tags.slice(0, 2)" :key="tag" class="exam-tag">{{ tag }}</span>
              <span class="row-gloss" :lang="word.gloss_lang === 'en' ? 'en' : 'zh-CN'">
                <span v-if="word.gloss_lang === 'en'" class="gloss-lang">英文释义</span>
                {{ word.gloss }}
              </span>
              <button
                type="button"
                class="quick-add"
                :class="{ added: addedIds.has(word.id) }"
                :aria-label="addedIds.has(word.id) ? `已在生词本：${word.headword}` : `加入生词本：${word.headword}`"
                :disabled="addedIds.has(word.id)"
                @click.stop="addWordToBook(word)"
              >
                <BaseIcon name="bookmark" :size="15" />
              </button>
            </span>
          </div>
        </div>

        <div v-if="result.groups.grammar.length" class="panel result-group anim-rise">
          <div class="group-head"><h3>语法点</h3><span>{{ result.groups.grammar.length }} 条</span></div>
          <button v-for="item in result.groups.grammar" :key="item.id" class="result-row" @click="openGrammar(item)">
            <span class="row-main">
              <span class="row-title">{{ item.title }}</span>
              <span class="row-sub">{{ item.meaning_zh }}</span>
            </span>
            <span class="row-side">
              <LangBadge :lang="item.lang" />
              <span class="level-chip">{{ item.level }}</span>
            </span>
          </button>
        </div>

        <div v-if="result.groups.notes.length" class="panel result-group anim-rise">
          <div class="group-head"><h3>我的笔记</h3><span>{{ result.groups.notes.length }} 条</span></div>
          <button v-for="note in result.groups.notes" :key="note.id" class="result-row" @click="openNote(note)">
            <span class="row-main">
              <span class="row-title small">{{ note.content }}</span>
              <span class="row-sub">{{ note.target_type === 'word' ? '词条' : '语法' }} · {{ note.target_label }}</span>
            </span>
            <span class="row-side"><LangBadge :lang="note.lang" /></span>
          </button>
        </div>

        <div v-if="hasMoreAny" class="load-more">
          <button v-if="searchLimit < 50" class="btn btn-ghost" :disabled="loading" @click="loadMore">
            加载更多
          </button>
          <span v-else class="muted">结果较多，请细化关键词</span>
        </div>

        <div v-if="!totalResults" class="empty-state anim-rise">
          <h3>没有找到「{{ q.trim() }}」</h3>
          <p>当前词库覆盖常用词。换一个词试试，或试试这些示例：</p>
          <div class="chips suggestion-row">
            <button v-for="term in ['bath', '食べる', '洗澡', '공부']" :key="term" class="chip chip-sm" @click="useSuggestion(term)">{{ term }}</button>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.search-page {
  padding-bottom: 20px;
}

.hero {
  padding: 54px 0 8px;
  text-align: center;
  max-width: 840px;
  margin: 0 auto;
}

.hero h1 {
  font-size: 44px;
  line-height: 1.26;
  margin: 14px 0 10px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.hero h1 em {
  font-style: normal;
  color: var(--jade);
  background: linear-gradient(transparent 72%, var(--jade-soft) 72%);
  padding: 0 2px;
}

.hero .sub {
  color: var(--ink-soft);
  font-size: 16px;
}

.search-box {
  position: relative;
  max-width: 720px;
  margin: 30px auto 0;
}

.search-box svg {
  position: absolute;
  left: 20px;
  top: 50%;
  transform: translateY(-50%);
  width: 20px;
  height: 20px;
  color: var(--ink-faint);
  pointer-events: none;
}

.search-box input {
  width: 100%;
  height: 62px;
  border-radius: 18px;
  border: 1px solid var(--line);
  background: var(--surface);
  padding: 0 92px 0 54px;
  font-size: 17px;
  font-family: inherit;
  color: var(--ink);
  box-shadow: var(--shadow-soft);
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.search-box input::placeholder {
  color: var(--ink-faint);
}

.search-box input::-webkit-search-cancel-button {
  -webkit-appearance: none;
  display: none;
}

.search-box input:focus {
  outline: none;
  border-color: var(--jade);
  box-shadow: var(--focus-shadow), var(--shadow-soft);
}

.kbd {
  position: absolute;
  right: 18px;
  top: 50%;
  transform: translateY(-50%);
  font-family: var(--sans);
  font-size: 12px;
  color: var(--ink-faint);
  border: 1px solid var(--line);
  border-radius: 7px;
  padding: 3px 9px;
  background: var(--surface-2);
}

.clear-btn {
  position: absolute;
  right: 16px;
  top: 50%;
  transform: translateY(-50%);
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: none;
  background: var(--surface-2);
  color: var(--ink-soft);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.search-suggest {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  right: 0;
  z-index: 40;
  margin: 0;
  padding: 6px;
  list-style: none;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 14px;
  box-shadow: var(--shadow);
  max-height: min(340px, 55vh);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.suggest-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  border-radius: 9px;
  cursor: pointer;
}

.suggest-row.active,
.suggest-row:hover {
  background: var(--surface-2);
}

.suggest-main {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  max-width: 55%;
  flex-shrink: 0;
}

.suggest-main b {
  font-family: var(--serif);
  font-size: 15.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.suggest-reading {
  font-size: 12px;
  color: var(--ink-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.suggest-gloss {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.suggest-row .lemma-tag {
  flex-shrink: 0;
}

.filters {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px 10px;
  margin-top: 18px;
}

.filter-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.paste-btn {
  position: absolute;
  right: 52px;
  top: 50%;
  transform: translateY(-50%);
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 8px;
  background: none;
  color: var(--ink-faint);
  cursor: pointer;
}

.paste-btn:hover {
  color: var(--jade);
  background: var(--surface-2);
}

.filter-label {
  font-size: 12px;
  color: var(--ink-faint);
  margin-right: 2px;
}

.home-default {
  max-width: 800px;
  margin: 34px auto 0;
}

.intro-grid {
  display: grid;
  grid-template-columns: 1fr 1fr 1.4fr;
  gap: 14px;
}

.intro-card {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.intro-label {
  font-size: 11.5px;
  letter-spacing: 0.1em;
  color: var(--ink-faint);
  font-weight: 600;
}

.intro-value {
  font-family: var(--serif);
  font-size: 30px;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.intro-card.note p {
  font-size: 12.5px;
  color: var(--ink-soft);
  line-height: 1.65;
}

.link-card {
  text-decoration: none;
  color: inherit;
  transition: transform 0.18s ease, box-shadow 0.18s ease;
}

.link-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow);
}

.output-banner {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 7px 18px;
  margin-top: 14px;
  padding: 15px 20px;
  text-decoration: none;
  color: var(--ink);
  border-left: 3px solid var(--amber);
  transition: transform 0.18s ease, border-color 0.18s ease;
}

.output-banner:hover {
  transform: translateY(-1px);
  border-left-color: var(--jade);
}

.output-banner.met {
  border-left-color: var(--jade);
}

.memorize-banner {
  margin-top: 0;
  border-left-color: var(--jade);
}

.memorize-banner:hover {
  border-left-color: var(--jade-deep);
}

.memorize-banner .output-banner-cta {
  color: var(--jade-deep);
}

.output-banner-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.output-banner-main strong {
  font-family: var(--serif);
  font-size: 21px;
  font-weight: 600;
}

.output-banner-sub {
  font-size: 11.5px;
  color: var(--ink-soft);
}

.output-banner-progress {
  grid-column: 1 / -1;
  height: 7px;
  border-radius: 999px;
  background: var(--surface-2);
  overflow: hidden;
}

.output-banner-progress span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--jade), var(--jade-mid));
  transition: width 0.35s ease;
}

.output-banner-cta {
  align-self: center;
  font-size: 12px;
  color: var(--jade);
  white-space: nowrap;
}

.home-section {
  margin-top: 28px;
}

.more-link {
  font-size: 12.5px;
  color: var(--jade);
  text-decoration: none;
}

.preview-list {
  padding: 6px 20px;
}

.preview-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  width: 100%;
  background: none;
  border: none;
  border-top: 1px dashed var(--line);
  padding: 13px 2px;
  cursor: pointer;
  text-align: left;
  font-size: 14px;
  color: var(--ink);
  transition: color 0.18s ease, transform 0.18s ease;
}

.preview-row:first-child {
  border-top: none;
}

.preview-row:hover {
  color: var(--jade);
  transform: translateX(2px);
}

.preview-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.preview-title {
  font-weight: 500;
}

.preview-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.preview-meaning {
  max-width: 240px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.results {
  max-width: 820px;
  margin: 30px auto 0;
  display: grid;
  gap: 16px;
}

.results-meta {
  font-size: 13px;
  color: var(--ink-soft);
  padding: 0 2px;
}

.results-meta b {
  color: var(--ink);
}

.result-group {
  padding: 6px 20px 8px;
}

.group-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 2px 8px;
}

.group-head h3 {
  font-size: 11px;
  letter-spacing: 0.16em;
  color: var(--ink-faint);
  text-transform: uppercase;
  font-weight: 600;
}

.group-head span {
  font-size: 12px;
  color: var(--ink-faint);
}

.result-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  width: 100%;
  background: none;
  border: none;
  font: inherit;
  border-top: 1px dashed var(--line);
  padding: 12px 2px;
  cursor: pointer;
  text-align: left;
  color: var(--ink);
  transition: color 0.18s ease, transform 0.18s ease;
}

.result-main {
  display: flex;
  flex: 1;
  min-width: 0;
  background: none;
  border: none;
  padding: 0;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.quick-add {
  width: 30px;
  height: 30px;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: var(--surface);
  color: var(--ink-faint);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.quick-add:hover {
  border-color: var(--jade);
  color: var(--jade);
}

.quick-add:active:not(:disabled) {
  transform: scale(0.9);
}

.quick-add.added {
  border-color: var(--jade-line);
  background: var(--jade-soft);
  color: var(--jade-deep);
  cursor: default;
  animation: pop-in var(--dur-base) var(--ease-spring) both;
}

.result-row:first-of-type {
  border-top: none;
}

.result-row:hover {
  color: var(--jade);
  transform: translateX(2px);
}

.row-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.row-main-wrap {
  flex: 1;
  min-width: 0;
}

.row-title {
  font-size: 17px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.row-title.serif {
  font-family: var(--serif);
  font-size: 18px;
}

.row-title.small {
  font-family: var(--sans);
  font-size: 14px;
}

.row-sub {
  font-size: 12.5px;
  color: var(--ink-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 440px;
}

.row-side {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.lemma-tag {
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 1px 7px;
  font-size: 11.5px;
  color: var(--jade-deep);
  background: var(--jade-soft);
  white-space: nowrap;
}

.row-gloss {
  font-size: 12.5px;
  color: var(--ink-soft);
  max-width: 220px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-gloss-mobile {
  display: none;
}

.gloss-lang {
  font-size: 11.5px;
  color: var(--amber-ink);
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 0 4px;
  margin-right: 4px;
}

.retry {
  margin-top: 12px;
  padding: 6px 14px;
  font-size: 13px;
}

.suggestion-row {
  justify-content: center;
}

.result-skeleton {
  padding: 6px 22px;
}

.skeleton-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 17px 0;
  border-bottom: 1px solid var(--line);
}

.skeleton-row:last-child {
  border-bottom: none;
}

.skeleton-lines {
  display: flex;
  flex-direction: column;
  gap: 9px;
  flex: 1;
}

.results-meta {
  margin-bottom: 12px;
}

.load-more {
  display: flex;
  justify-content: center;
  padding: 18px 0 4px;
}

.results-meta b {
  font-weight: 600;
}

@media (max-width: 900px) {
  .intro-grid {
    grid-template-columns: 1fr 1fr;
  }

  .intro-card.note {
    grid-column: span 2;
  }
}

@media (max-width: 680px) {
  .hero {
    padding-top: 30px;
    text-align: left;
  }

  .hero h1 {
    font-size: 31px;
  }

  .hero .sub {
    font-size: 14px;
  }

  .search-box input {
    height: 54px;
    font-size: 15px;
    padding-right: 96px;
  }

  .kbd {
    display: none;
  }

  .filters {
    justify-content: flex-start;
    align-items: flex-start;
    flex-direction: column;
    gap: 8px;
    margin-top: 16px;
  }

  .filter-group {
    width: 100%;
    gap: 8px;
  }

  .filter-label {
    display: block;
    flex: 0 0 26px;
    font-size: 11.5px;
  }

  .filter-group .chips {
    flex: 1;
    gap: 6px;
  }

  .filter-group .chip {
    padding: 8px 12px;
    font-size: 13px;
  }

  .filter-group .select-input {
    flex: 1;
  }

  .intro-grid {
    grid-template-columns: 1fr;
  }

  .intro-card.note {
    grid-column: auto;
  }

  .row-gloss {
    display: none;
  }

  .row-gloss-mobile {
    display: -webkit-box;
    margin-top: 3px;
    font-size: 12.5px;
    color: var(--ink-soft);
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 1;
  }

  .row-sub {
    max-width: 190px;
  }

  .preview-meaning {
    display: none;
  }
}
</style>
