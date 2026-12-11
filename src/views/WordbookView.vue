<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api, ApiError } from '@/api'
import { confirmDialog, toast } from '@/composables/useFeedback'
import type { WordbookItem } from '@shared/types'
import LangBadge from '@/components/LangBadge.vue'
import IpaHover from '@/components/IpaHover.vue'

const router = useRouter()
const items = ref<WordbookItem[]>([])
const tags = ref<string[]>([])
const total = ref(0)
const lang = ref('all')
const tag = ref('')
const q = ref('')
const sort = ref('added_desc')
const pageSize = 50
const offset = ref(0)
const loading = ref(true)
const loadingMore = ref(false)
const error = ref('')
const importing = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const tagDrafts = reactive<Record<number, string>>({})
const hasMore = computed(() => items.value.length < total.value)
let loadSeq = 0

const sortOptions = [
  { value: 'added_desc', label: '最近添加' },
  { value: 'due_asc', label: '最快到期' },
  { value: 'alpha_asc', label: '按字母' }
]

const langOptions = [
  { value: 'all', label: '全部' },
  { value: 'en', label: '英语' },
  { value: 'ja', label: '日语' },
  { value: 'ko', label: '韩语 · Beta' }
]

const stateLabels: Record<number, string> = {
  0: '新卡片',
  1: '学习中',
  2: '复习中',
  3: '重学中'
}

async function load(reset = true): Promise<boolean> {
  const current = ++loadSeq
  if (reset) {
    loading.value = true
    offset.value = 0
  } else {
    loadingMore.value = true
  }
  error.value = ''
  try {
    const data = await api.listWordbook({
      lang: lang.value,
      tag: tag.value || undefined,
      q: q.value.trim() || undefined,
      sort: sort.value,
      limit: pageSize,
      offset: offset.value
    })
    if (current !== loadSeq) return false
    items.value = reset ? data.items : [...items.value, ...data.items]
    tags.value = data.tags
    total.value = data.total
    for (const item of data.items) {
      tagDrafts[item.word.id] = item.tag
    }
    return true
  } catch (err) {
    if (current !== loadSeq) return false
    error.value = err instanceof ApiError ? err.message : '生词本加载失败'
    return true
  } finally {
    if (current === loadSeq) {
      loading.value = false
      loadingMore.value = false
    }
  }
}

async function loadMore() {
  if (loadingMore.value || !hasMore.value) return
  const previous = offset.value
  offset.value += pageSize
  const applied = await load(false)
  if (!applied) return
  if (error.value) offset.value = previous
}

let searchTimer: ReturnType<typeof setTimeout> | undefined

watch(q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => load(), 250)
})

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
})

async function saveTag(item: WordbookItem) {
  const value = (tagDrafts[item.word.id] ?? '').trim()
  try {
    await api.updateWordbookTag(item.word.id, value)
    item.tag = value
    toast.success('标签已保存')
    await load()
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '保存失败')
  }
}

async function removeItem(item: WordbookItem) {
  const confirmed = await confirmDialog({
    title: '确认移除',
    message: `把「${item.word.headword}」移出生词本？复习记录也会删除。`,
    confirmText: '移出',
    danger: true
  })
  if (!confirmed) return
  try {
    await api.removeWordbook(item.word.id)
    toast.success('已移出生词本')
    await load()
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '操作失败')
  }
}

async function exportCsv() {
  try {
    const csv = await api.exportWordbookCsv(lang.value)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'linguanote-wordbook.csv'
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast.success('已导出 CSV')
  } catch {
    toast.error('导出失败')
  }
}

function triggerImport() {
  fileInput.value?.click()
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  importing.value = true
  try {
    const text = await file.text()
    const result = await api.importWordbookCsv(text)
    toast.success(
      `导入完成：新增 ${result.imported}，跳过 ${result.skipped}，失败 ${result.failed.length}`
    )
    await load()
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '导入失败')
  } finally {
    importing.value = false
    input.value = ''
  }
}

function openWord(id: number) {
  router.push(`/word/${id}`)
}

onMounted(load)
watch([lang, tag, sort], () => load())
</script>

<template>
  <section class="wordbook-page">
    <div class="page-head">
      <p class="eyebrow">生词本</p>
      <h1 class="serif">收藏过的词，都在这里。</h1>
      <p class="sub">共 {{ total }} 个生词，已显示 {{ items.length }} 个。可以打标签、导出 CSV，或重新导入。</p>
    </div>

    <div class="toolbar">
      <input
        v-model="q"
        type="search"
        class="text-input wordbook-search"
        placeholder="搜索词形或释义…"
        aria-label="搜索生词本"
      />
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
      <select v-if="tags.length" v-model="tag" class="select-input" aria-label="按标签筛选">
        <option value="">全部标签</option>
        <option v-for="item in tags" :key="item" :value="item">{{ item }}</option>
      </select>
      <select v-model="sort" class="select-input" aria-label="生词排序">
        <option v-for="item in sortOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
      </select>
      <span class="toolbar-spacer" />
      <button class="btn btn-ghost" @click="exportCsv">导出 CSV</button>
      <button class="btn btn-ghost" :disabled="importing" @click="triggerImport">
        {{ importing ? '导入中…' : '导入 CSV' }}
      </button>
      <input ref="fileInput" type="file" accept=".csv,text/csv" hidden @change="onFileChange" />
    </div>

    <div v-if="loading" class="panel state-panel">正在加载生词本…</div>
    <div v-else-if="error" class="panel state-panel error">
      {{ error }}
      <button class="btn btn-ghost retry" @click="load()">重试</button>
    </div>
    <div v-else-if="!items.length" class="empty-state">
      <h3>{{ q.trim() || tag ? '没有匹配的生词' : '生词本还是空的' }}</h3>
      <p v-if="q.trim() || tag">换个关键词或筛选条件试试。</p>
      <p v-else>在词条页点「加入生词本」，卡片会自动进入复习队列。</p>
      <RouterLink class="btn btn-primary" to="/">去查词</RouterLink>
    </div>
    <div v-else class="wordbook-grid">
      <article
        v-for="(item, index) in items"
        :key="item.word.id"
        v-reveal="{ delay: Math.min(index, 8) * 35 }"
        class="wordbook-card panel"
      >
        <div class="card-head">
          <div class="card-title" @click="openWord(item.word.id)">
            <IpaHover :word="item.word.headword" :lang="item.word.lang" placement="bottom">
              <span class="serif">{{ item.word.headword }}</span>
            </IpaHover>
            <LangBadge :lang="item.word.lang" />
          </div>
          <button class="remove-btn" @click="removeItem(item)">移出</button>
        </div>
        <p v-if="item.word.reading" class="reading">{{ item.word.reading }}</p>
        <p class="gloss">{{ item.word.gloss }}</p>
        <div class="card-meta">
          <span class="level-chip">{{ stateLabels[item.card_state] ?? '新卡片' }}</span>
          <span v-if="item.due_at" class="muted">到期 {{ item.due_at.slice(0, 10) }}</span>
          <span v-for="tagValue in item.word.exam_tags.slice(0, 2)" :key="tagValue" class="exam-tag">{{ tagValue }}</span>
        </div>
        <div class="tag-row">
          <input
            v-model="tagDrafts[item.word.id]"
            class="text-input tag-input"
            maxlength="120"
            placeholder="加个标签，如：睡前复习"
            :aria-label="`${item.word.headword} 的标签`"
          />
          <button class="btn btn-ghost small" @click="saveTag(item)">保存标签</button>
        </div>
      </article>
    </div>
    <div v-if="items.length && hasMore" class="load-more">
      <button class="btn btn-ghost" :disabled="loadingMore" @click="loadMore">
        {{ loadingMore ? '加载中…' : '加载更多' }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.wordbook-page {
  max-width: 1040px;
  margin: 0 auto;
}

.wordbook-search {
  max-width: 260px;
}

.load-more {
  display: flex;
  justify-content: center;
  padding: 20px 0 4px;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 20px;
}

.toolbar-spacer {
  flex: 1;
}

.wordbook-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

.wordbook-card {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.card-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
}

.card-title {
  display: flex;
  align-items: center;
  gap: 9px;
  cursor: pointer;
  min-width: 0;
}

.card-title :deep(.ipa-hover) {
  min-width: 0;
}

.card-title .serif {
  font-size: 24px;
  line-height: 1.2;
  overflow-wrap: anywhere;
}

.reading {
  font-size: 12.5px;
  color: var(--ink-faint);
}

.gloss {
  font-size: 14px;
  color: var(--ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.card-meta {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  margin-top: 4px;
}

.remove-btn {
  border: none;
  background: none;
  color: var(--ink-faint);
  font-size: 12px;
  cursor: pointer;
}

.remove-btn:hover {
  color: var(--danger);
}

.tag-row {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}

.tag-input {
  height: 36px;
  font-size: 13px;
}

.btn.small {
  padding: 6px 12px;
  font-size: 12.5px;
  white-space: nowrap;
}

.retry {
  margin-top: 12px;
  padding: 6px 14px;
  font-size: 13px;
}

@media (max-width: 900px) {
  .wordbook-grid {
    grid-template-columns: 1fr;
  }
}
</style>
