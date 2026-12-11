<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, ApiError } from '@/api'
import { toast } from '@/composables/useFeedback'
import type { GrammarDetail, GrammarSummary, NoteSummary } from '@shared/types'
import LangBadge from '@/components/LangBadge.vue'
import AiHelper from '@/components/AiHelper.vue'

const route = useRoute()
const router = useRouter()

const lang = ref('all')
const level = ref('all')
const q = ref('')
const items = ref<GrammarSummary[]>([])
const total = ref(0)
const loading = ref(true)
const loadingMore = ref(false)
const error = ref('')
const PAGE_SIZE = 50

const drawerOpen = ref(false)
const active = ref<GrammarDetail | null>(null)
const drawerLoading = ref(false)
const drawerError = ref('')
const grammarNoteText = ref('')

let timer: ReturnType<typeof setTimeout> | undefined
let listSeq = 0
let detailSeq = 0

const langTabs = [
  { value: 'all', label: '全部' },
  { value: 'en', label: '英语' },
  { value: 'ja', label: '日语' },
  { value: 'ko', label: '韩语' }
]

const levels = ['全部级别', '初级', '中级', '高级']

const subtitle = computed(() => `共 ${total.value} 条种子语法，搜索、接续与易错点都在这里。`)

async function fetchList() {
  const current = ++listSeq
  loading.value = true
  error.value = ''
  try {
    const data = await api.listGrammar({
      lang: lang.value,
      level: level.value,
      q: q.value.trim(),
      limit: PAGE_SIZE,
      offset: 0
    })
    if (current !== listSeq) return
    items.value = data.items
    total.value = data.total
  } catch (err) {
    if (current !== listSeq) return
    items.value = []
    error.value = err instanceof ApiError ? err.message : '语法库加载失败'
  } finally {
    if (current === listSeq) loading.value = false
  }
}

async function loadMore() {
  if (loadingMore.value || loading.value || items.value.length >= total.value) return
  const current = listSeq
  loadingMore.value = true
  try {
    const data = await api.listGrammar({
      lang: lang.value,
      level: level.value,
      q: q.value.trim(),
      limit: PAGE_SIZE,
      offset: items.value.length
    })
    if (current !== listSeq) return
    items.value = items.value.concat(data.items)
    total.value = data.total
  } catch (err) {
    if (current !== listSeq) return
    toast.error(err instanceof ApiError ? err.message : '加载失败')
  } finally {
    loadingMore.value = false
  }
}

function scheduleFetch() {
  if (timer) clearTimeout(timer)
  loading.value = true
  timer = setTimeout(fetchList, 250)
}

async function openDetail(id: number) {
  const current = ++detailSeq
  drawerOpen.value = true
  drawerLoading.value = true
  drawerError.value = ''
  active.value = null
  try {
    const detail = await api.getGrammar(id)
    if (current !== detailSeq) return
    active.value = detail
  } catch (err) {
    if (current !== detailSeq) return
    drawerError.value = err instanceof ApiError ? err.message : '语法点加载失败'
  } finally {
    if (current === detailSeq) drawerLoading.value = false
  }
}

function closeDrawer() {
  detailSeq += 1
  drawerOpen.value = false
  active.value = null
  grammarNoteText.value = ''
  if (route.query.id) router.replace({ name: 'grammar' })
}

async function reloadActive() {
  if (!active.value) return
  active.value = await api.getGrammar(active.value.id).catch(() => active.value)
}

async function saveGrammarNote() {
  if (!active.value) return
  const content = grammarNoteText.value.trim()
  if (!content) {
    toast.warning('先写点内容')
    return
  }
  try {
    await api.createNote({ target_type: 'grammar', target_id: active.value.id, content })
    grammarNoteText.value = ''
    await reloadActive()
    toast.success('笔记已保存')
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '保存失败')
  }
}

async function removeGrammarNote(note: NoteSummary) {
  try {
    await api.deleteNote(note.id)
    await reloadActive()
    toast.success('已删除')
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '删除失败')
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && drawerOpen.value) closeDrawer()
}

watch([lang, level], () => {
  if (timer) clearTimeout(timer)
  fetchList()
})
watch(q, scheduleFetch)
watch(drawerOpen, (open) => {
  document.body.classList.toggle('drawer-open', open)
})
watch(
  () => route.query.id,
  (value) => {
    if (typeof value === 'string' && Number(value) > 0) {
      openDetail(Number(value))
    } else if (drawerOpen.value) {
      closeDrawer()
    }
  }
)

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  fetchList()
  if (typeof route.query.id === 'string' && Number(route.query.id) > 0) {
    openDetail(Number(route.query.id))
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  document.body.classList.remove('drawer-open')
  if (timer) clearTimeout(timer)
})
</script>

<template>
  <section class="grammar-page">
    <div class="page-head">
      <p class="eyebrow">语法库</p>
      <h1 class="serif">把语法看明白，再用出去。</h1>
      <p class="sub">{{ subtitle }}</p>
    </div>

    <div class="toolbar">
      <div class="seg" aria-label="语法语种筛选">
        <button
          v-for="tab in langTabs"
          :key="tab.value"
          :class="{ active: lang === tab.value }"
          @click="lang = tab.value"
        >
          {{ tab.label }}
        </button>
      </div>
      <div class="chips">
        <button
          v-for="item in levels"
          :key="item"
          :class="['chip', { active: (level === 'all' && item === '全部级别') || level === item }]"
          @click="level = item === '全部级别' ? 'all' : item"
        >
          {{ item }}
        </button>
      </div>
      <input v-model="q" class="text-input grammar-search" type="search" placeholder="搜索语法点…" aria-label="搜索语法点" />
    </div>

    <div v-if="loading" class="panel state-panel">正在加载语法库…</div>
    <div v-else-if="error" class="panel state-panel error">
      {{ error }}
      <button class="btn btn-ghost retry" @click="fetchList">重试</button>
    </div>
    <div v-else-if="!items.length" class="empty-state">
      <h3>没有匹配的语法点</h3>
      <p>调整筛选条件，或换一个关键词。</p>
    </div>
    <div v-else class="grammar-grid">
      <button
        v-for="(item, index) in items"
        :key="item.id"
        v-reveal="{ delay: Math.min(index, 8) * 35 }"
        class="grammar-card"
        @click="openDetail(item.id)"
      >
        <div class="card-top">
          <span class="serif card-title">{{ item.title }}</span>
          <span class="card-badges">
            <LangBadge :lang="item.lang" />
            <span class="level-chip">{{ item.level }}</span>
          </span>
        </div>
        <p class="card-meaning">{{ item.meaning_zh }}</p>
        <div class="card-tags">
          <span>{{ item.structure }}</span>
          <span v-for="tag in item.tags" :key="tag">· {{ tag }}</span>
        </div>
      </button>
    </div>
    <div v-if="!loading && !error && items.length < total" class="load-more-row">
      <button class="btn btn-ghost" :disabled="loadingMore" @click="loadMore">
        {{ loadingMore ? '加载中…' : `加载更多（${items.length}/${total}）` }}
      </button>
    </div>
  </section>

  <Teleport to="body">
    <Transition name="fade">
      <div v-if="drawerOpen" class="drawer-mask" @click="closeDrawer" />
    </Transition>
    <Transition name="slide">
      <aside v-if="drawerOpen" class="drawer" aria-label="语法点详情">
        <button class="icon-btn drawer-close" aria-label="关闭详情" @click="closeDrawer">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>

        <div v-if="drawerLoading" class="state-panel">正在加载语法点…</div>
        <div v-else-if="drawerError" class="state-panel error">
          {{ drawerError }}
          <button v-if="route.query.id" class="btn btn-ghost retry" @click="openDetail(Number(route.query.id))">重试</button>
        </div>
        <template v-else-if="active">
          <div class="drawer-meta">
            <LangBadge :lang="active.lang" />
            <span class="level-chip">{{ active.level }}</span>
            <span v-for="tag in active.tags" :key="tag" class="level-chip">{{ tag }}</span>
          </div>
          <h2 class="serif">{{ active.title }}</h2>
          <section class="drawer-section">
            <h3>意义</h3>
            <p>{{ active.meaning_zh }}</p>
          </section>
          <section class="drawer-section">
            <h3>接续</h3>
            <p>{{ active.structure }}</p>
          </section>
          <section class="drawer-section">
            <h3>构成</h3>
            <p>{{ active.formation }}</p>
          </section>
          <section class="drawer-section">
            <h3>例句</h3>
            <div v-for="(example, index) in active.examples" :key="index" class="drawer-example">
              {{ example.text }}
              <div v-if="example.translation_zh" class="zh">{{ example.translation_zh }}</div>
            </div>
            <p v-if="!active.examples.length" class="muted">暂无例句，后续版本会补充。</p>
          </section>
          <section class="drawer-section">
            <h3>易错点</h3>
            <div class="pitfall">{{ active.pitfalls }}</div>
          </section>
          <section class="drawer-section">
            <h3>AI 讲解</h3>
            <AiHelper :text="active.title" :lang="active.lang" :context="active.meaning_zh" compact />
          </section>

          <section class="drawer-section">
            <RouterLink
              class="btn btn-primary"
              :to="{ name: 'practice', query: { grammar_id: String(active.id) } }"
              @click="closeDrawer"
            >
              练习这个语法点
            </RouterLink>
          </section>

          <section class="drawer-section">
            <h3>我的笔记</h3>
            <div v-for="note in active.notes" :key="note.id" class="note-item">
              <span>{{ note.content }}</span>
              <button class="note-delete" @click="removeGrammarNote(note)">删除</button>
            </div>
            <p v-if="!active.notes.length" class="muted">还没有笔记，写点自己的理解。</p>
            <textarea v-model="grammarNoteText" class="note-input" placeholder="写点自己的理解…" aria-label="语法笔记" />
            <div class="save-row">
              <button class="btn btn-primary" @click="saveGrammarNote">保存笔记</button>
            </div>
          </section>
        </template>
      </aside>
    </Transition>
  </Teleport>
</template>

<style scoped>
.grammar-page {
  max-width: 1040px;
  margin: 0 auto;
}

.grammar-page .page-head {
  padding-left: 0;
  padding-right: 0;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 22px;
}

.seg {
  display: inline-flex;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 4px;
  gap: 2px;
}

.seg button {
  border: none;
  background: none;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 13px;
  color: var(--ink-soft);
  cursor: pointer;
  transition: all 0.18s ease;
}

.seg button.active {
  background: var(--jade);
  color: var(--on-jade);
  font-weight: 500;
}

.grammar-search {
  max-width: 220px;
  height: 37px;
  font-size: 13.5px;
}

.grammar-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.load-more-row {
  display: flex;
  justify-content: center;
  margin-top: 20px;
}

.grammar-card {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  padding: 20px 22px;
  cursor: pointer;
  text-align: left;
  font-family: inherit;
  color: var(--ink);
  transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
  box-shadow: var(--shadow-soft);
}

.grammar-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow);
  border-color: var(--line-strong);
}

.card-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  margin-bottom: 9px;
}

.card-title {
  font-size: 21px;
  font-weight: 600;
}

.card-badges {
  display: flex;
  gap: 6px;
  align-items: center;
}

.card-meaning {
  font-size: 13.5px;
  color: var(--ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.card-tags {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 13px;
  font-size: 12px;
  color: var(--ink-faint);
}

.retry {
  margin-top: 12px;
  padding: 6px 14px;
  font-size: 13px;
}

.drawer-mask {
  position: fixed;
  inset: 0;
  background: var(--overlay);
  backdrop-filter: blur(2px);
  z-index: 55;
}

.drawer {
  position: fixed;
  top: 0;
  right: 0;
  height: 100%;
  width: 440px;
  max-width: 100%;
  background: var(--paper);
  border-left: 1px solid var(--line);
  box-shadow: var(--drawer-shadow);
  z-index: 60;
  overflow-y: auto;
  padding: 28px 30px 48px;
}

.drawer-close {
  position: absolute;
  top: 18px;
  right: 18px;
}

.drawer-meta {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}

.drawer h2 {
  font-size: 28px;
  line-height: 1.3;
  margin: 14px 34px 10px 0;
  font-weight: 600;
}

.drawer-section {
  margin-top: 22px;
}

.drawer-section h3 {
  font-size: 11px;
  letter-spacing: 0.14em;
  color: var(--ink-faint);
  font-weight: 600;
  margin-bottom: 7px;
  text-transform: uppercase;
}

.drawer-section p {
  font-size: 14.5px;
  line-height: 1.75;
}

.drawer-example {
  border-left: 3px solid var(--jade);
  background: var(--surface);
  border-radius: 0 10px 10px 0;
  padding: 10px 14px;
  margin-bottom: 8px;
  font-size: 14.5px;
}

.drawer-example .zh {
  font-size: 12.5px;
  color: var(--ink-faint);
  margin-top: 2px;
}

.pitfall {
  background: var(--amber-soft);
  border-radius: 10px;
  padding: 12px 14px;
  font-size: 14px;
  color: var(--note-ink);
}

.note-item {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: flex-start;
  border-left: 3px solid var(--amber);
  background: var(--amber-soft);
  border-radius: 8px;
  padding: 9px 13px;
  font-size: 14px;
  margin-bottom: 9px;
}

.note-delete {
  border: none;
  background: none;
  color: var(--ink-faint);
  font-size: 12px;
  cursor: pointer;
  flex-shrink: 0;
}

.note-delete:hover {
  color: var(--danger);
}

.note-input {
  width: 100%;
  min-height: 80px;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 12px;
  font-family: inherit;
  font-size: 14px;
  color: var(--ink);
  background: var(--paper);
  resize: vertical;
  line-height: 1.6;
}

.note-input:focus {
  outline: none;
  border-color: var(--jade);
  box-shadow: var(--focus-shadow);
}

.save-row {
  display: flex;
  justify-content: flex-end;
  margin-top: 10px;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.25s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.slide-enter-active,
.slide-leave-active {
  transition: transform 0.32s cubic-bezier(0.22, 0.8, 0.24, 1);
}

.slide-enter-from,
.slide-leave-to {
  transform: translateX(105%);
}

:global(body.drawer-open) {
  overflow: hidden;
}

@media (max-width: 900px) {
  .grammar-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 680px) {
  .grammar-search {
    max-width: none;
    width: 100%;
  }

  .drawer {
    width: 100%;
    padding: 24px 20px 60px;
  }
}
</style>
