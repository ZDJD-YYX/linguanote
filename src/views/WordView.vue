<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api, ApiError } from '@/api'
import { confirmDialog, toast } from '@/composables/useFeedback'
import type { ConjugationForm, NoteSummary, WordDetail, WordRelations } from '@shared/types'
import LangBadge from '@/components/LangBadge.vue'
import BaseIcon from '@/components/BaseIcon.vue'
import AiHelper from '@/components/AiHelper.vue'
import IpaText from '@/components/IpaText.vue'
import { speak } from '@/utils/speech'
import { toHtmlLang } from '@/utils/lang'
import { formatLegacyIpa, lookupIpa, type IpaEntry } from '@/utils/ipa'

const props = defineProps<{ id: string }>()
const router = useRouter()
const word = ref<WordDetail | null>(null)
const relations = ref<WordRelations | null>(null)
const loading = ref(true)
const error = ref('')
const busy = ref(false)
const noteText = ref('')
const noteSaving = ref(false)
const conjugations = ref<ConjugationForm[]>([])
const ipaEntry = ref<IpaEntry | null>(null)
const glossTranslations = ref<Record<number, string>>({})
const glossTranslationError = ref<Record<number, string>>({})
const glossTranslating = ref<number | null>(null)

const sourceNames: Record<string, string> = {
  ECDICT: 'ECDICT 英汉词典',
  JMdict: 'JMdict 日语词典',
  seed: '语笺精选种子'
}

const aiContext = computed(() => {
  if (!word.value) return ''
  return word.value.senses
    .map((sense) => sense.gloss)
    .join('；')
    .slice(0, 200)
})

const relationGroups = computed(() => {
  if (!relations.value) return []
  const labels = { synonym: '近义词', antonym: '反义词', confusable: '形近 / 易混' }
  return (['synonym', 'antonym', 'confusable'] as const)
    .map((key) => ({ key, label: labels[key], items: relations.value?.groups[key] ?? [] }))
    .filter((group) => group.items.length > 0)
})

async function load() {
  const id = Number(props.id)
  if (!Number.isInteger(id) || id <= 0) {
    error.value = '词条不存在'
    loading.value = false
    return
  }
  loading.value = true
  error.value = ''
  ipaEntry.value = null
  glossTranslations.value = {}
  glossTranslationError.value = {}
  glossTranslating.value = null
  try {
    const [wordData, relationData, conjugationData] = await Promise.all([
      api.getWord(id),
      api.getRelations(id).catch(() => null),
      api.getConjugations(id).catch(() => null)
    ])
    word.value = wordData
    relations.value = relationData
    conjugations.value = conjugationData?.forms ?? []
    if (wordData.lang === 'en') {
      void lookupIpa(wordData.headword).then((entry) => {
        if (word.value?.id === wordData.id) ipaEntry.value = entry
      })
    }
  } catch (err) {
    word.value = null
    error.value = err instanceof ApiError ? err.message : '加载失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

async function translateGloss(index: number) {
  if (!word.value || glossTranslating.value !== null) return
  const sense = word.value.senses[index]
  if (!sense || sense.gloss_lang !== 'en' || glossTranslations.value[index]) return
  glossTranslating.value = index
  const nextErrors = { ...glossTranslationError.value }
  delete nextErrors[index]
  glossTranslationError.value = nextErrors
  try {
    const response = await api.aiExplain({
      text: sense.gloss,
      lang: word.value.lang,
      context: word.value.headword,
      mode: 'translate'
    })
    glossTranslations.value = { ...glossTranslations.value, [index]: response.text.trim() }
  } catch (err) {
    const message =
      err instanceof ApiError
        ? err.code === 42902
          ? '今日 AI 配额已用完'
          : err.message
        : 'AI 翻译失败'
    glossTranslationError.value = { ...glossTranslationError.value, [index]: message }
  } finally {
    glossTranslating.value = null
  }
}

async function toggleBook() {  if (!word.value || busy.value) return
  busy.value = true
  try {
    if (word.value.in_wordbook) {
      await api.removeWordbook(word.value.id)
      word.value.in_wordbook = false
      toast.success('已移出生词本')
    } else {
      await api.addWordbook(word.value.id)
      word.value.in_wordbook = true
      toast.success('已加入生词本，卡片已创建')
    }
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '操作失败')
  } finally {
    busy.value = false
  }
}

async function saveNote() {
  if (!word.value || noteSaving.value) return
  const content = noteText.value.trim()
  if (!content) {
    toast.warning('先写点内容')
    return
  }
  noteSaving.value = true
  try {
    await api.createNote({ target_type: 'word', target_id: word.value.id, content })
    noteText.value = ''
    await load()
    toast.success('笔记已保存')
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '保存失败')
  } finally {
    noteSaving.value = false
  }
}

async function removeNote(note: NoteSummary) {
  const confirmed = await confirmDialog({
    title: '确认删除',
    message: '删除这条笔记？',
    confirmText: '删除',
    danger: true
  })
  if (!confirmed) return
  try {
    await api.deleteNote(note.id)
    await load()
    toast.success('已删除')
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '删除失败')
  }
}

function openRelated(id: number) {
  router.push(`/word/${id}`)
}

function back() {
  router.push('/')
}

onMounted(load)
watch(() => props.id, load)
</script>

<template>
  <div class="word-page">
    <button class="back-btn" @click="back">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
      返回搜索
    </button>

    <div v-if="loading" class="word-skeleton" role="status" aria-busy="true">
      <span class="sr-only">正在加载词条</span>
      <div class="panel skeleton-head">
        <span class="skeleton" style="width: 90px; height: 22px; border-radius: 999px" />
        <span class="skeleton" style="width: min(60%, 420px); height: 58px; margin-top: 18px" />
        <span class="skeleton" style="width: 170px; height: 16px; margin-top: 14px" />
        <span class="skeleton" style="width: 300px; height: 42px; margin-top: 22px" />
      </div>
      <div class="word-grid">
        <div v-for="panel in 4" :key="panel" class="word-panel panel">
          <span class="skeleton" style="width: 64px; height: 16px" />
          <span v-for="line in 3" :key="line" class="skeleton" style="width: 100%; height: 13px; margin-top: 12px" />
        </div>
      </div>
    </div>
    <div v-else-if="error" class="panel state-panel error">
      {{ error }}
      <button class="btn btn-ghost retry" @click="load">重试</button>
    </div>

    <template v-else-if="word">
      <header v-reveal class="word-head">
        <div class="pos-row">
          <LangBadge :lang="word.lang" />
          <span v-for="tag in word.exam_tags" :key="tag" class="exam-tag">{{ tag }}</span>
        </div>
        <h1 class="word-title serif" :lang="toHtmlLang(word.lang)">{{ word.headword }}</h1>
        <div v-if="word.lang === 'en' && (ipaEntry || word.ipa)" class="word-reading">
          <IpaText v-if="ipaEntry" :entry="ipaEntry" :word="word.headword" show-speakers />
          <span v-else class="legacy-ipa">
            <span class="ipa-tag">词库音标</span>
            <span lang="en">{{ formatLegacyIpa(word.ipa) }}</span>
            <button class="icon-btn ipa-speak" aria-label="朗读词条" @click="speak(word.headword, word.lang)">
              <BaseIcon name="speaker" :size="15" :stroke-width="1.9" />
            </button>
          </span>
        </div>
        <p v-else-if="word.reading" class="word-reading" :lang="toHtmlLang(word.lang)">
          <span>{{ word.reading }}</span>
        </p>
        <div class="pos-row">
          <span v-for="tag in word.pos_tags" :key="tag" class="pos-tag">{{ tag }}</span>
        </div>
        <div class="word-actions">
          <button class="btn" :class="word.in_wordbook ? 'btn-primary collected' : 'btn-primary'" :disabled="busy" @click="toggleBook">
            {{ word.in_wordbook ? '已加入生词本' : '加入生词本' }}
          </button>
          <button class="icon-btn" aria-label="朗读词条" @click="speak(word.headword, word.lang)">
            <BaseIcon name="speaker-full" :size="18" :stroke-width="1.8" />
          </button>
          <span class="source-note">来源：{{ sourceNames[word.source] ?? word.source }}</span>
        </div>
      </header>

      <div v-reveal="{ delay: 60 }" class="word-grid">
        <article class="word-panel panel">
          <h2>释义</h2>
          <ol class="sense-list">
            <li v-for="(sense, index) in word.senses" :key="index" :lang="sense.gloss_lang === 'en' ? 'en' : 'zh-CN'">
              <span class="sense-no">{{ index + 1 }}</span>
              <span>
                <span v-if="sense.pos" class="sense-pos">{{ sense.pos }}</span>
                <span v-if="sense.gloss_lang === 'en'" class="gloss-lang">英文释义</span>
                {{ sense.gloss }}
                <template v-if="sense.gloss_lang === 'en'">
                  <button
                    v-if="!glossTranslations[index]"
                    type="button"
                    class="gloss-translate-btn"
                    :disabled="glossTranslating !== null"
                    @click="translateGloss(index)"
                  >
                    {{ glossTranslating === index ? '翻译中…' : 'AI 译成中文' }}
                  </button>
                  <span v-else class="gloss-translation" lang="zh-CN">
                    <span class="gloss-translation-tag">AI 译文</span>{{ glossTranslations[index] }}
                  </span>
                  <span v-if="glossTranslationError[index]" class="gloss-translation-error" lang="zh-CN">
                    {{ glossTranslationError[index] }}
                  </span>
                </template>
              </span>
            </li>
            <li v-if="!word.senses.length" class="muted">暂无释义</li>
          </ol>
        </article>

        <article class="word-panel panel">
          <h2>例句</h2>
          <template v-if="word.examples.length">
            <div v-for="(example, index) in word.examples" :key="index" class="example-row">
              <div class="ex-line">
                <div>
                  <p class="ex-text" :lang="toHtmlLang(word.lang)">{{ example.text }}</p>
                  <p v-if="example.translation_zh" class="ex-zh">{{ example.translation_zh }}</p>
                </div>
                <button class="icon-btn" aria-label="朗读例句" @click="speak(example.text, word.lang)">
                  <BaseIcon name="speaker" :size="18" :stroke-width="1.8" />
                </button>
              </div>
            </div>
          </template>
          <p v-else class="muted">该词条暂无例句。首版仅精选种子词收录例句，后续版本会补充语料。</p>
        </article>

        <article v-if="relationGroups.length" class="word-panel panel">
          <h2>关联词</h2>
          <div v-for="group in relationGroups" :key="group.key" class="relation-group">
            <span class="relation-label">{{ group.label }}</span>
            <div class="chips">
              <button v-for="item in group.items" :key="item.id" class="chip chip-sm" @click="openRelated(item.id)">
                {{ item.headword }}<span v-if="item.gloss"> · {{ item.gloss.slice(0, 18) }}</span>
              </button>
            </div>
          </div>
        </article>

        <article v-if="word.lang !== 'en'" class="word-panel panel">
          <h2>活用</h2>
          <table v-if="conjugations.length" class="conj-table">
            <thead><tr><th>形态</th><th>词形</th><th>备注</th></tr></thead>
            <tbody>
              <tr v-for="item in conjugations" :key="item.name">
                <td>{{ item.name }}</td>
                <td class="serif" :lang="toHtmlLang(word.lang)">{{ item.value }}</td>
                <td class="muted">{{ item.note }}</td>
              </tr>
            </tbody>
          </table>
          <p v-else class="muted">该词条暂无活用数据（词类未标注）。</p>
        </article>

        <article class="word-panel panel">
          <h2>我的笔记</h2>
          <div v-for="note in word.notes" :key="note.id" class="note-item">
            <span>{{ note.content }}</span>
            <button class="note-delete" aria-label="删除笔记" @click="removeNote(note)">删除</button>
          </div>
          <p v-if="!word.notes.length" class="muted">还没有笔记，写下你的理解或搭配。</p>
          <textarea v-model="noteText" class="note-input" placeholder="比如：搭配、易错点、使用场景…" aria-label="新建词条笔记" />
          <div class="save-row">
            <button class="btn btn-primary" :disabled="noteSaving" @click="saveNote">保存笔记</button>
          </div>
        </article>

        <article class="word-panel panel span2">
          <h2>AI 辅助</h2>
          <AiHelper :text="word.headword" :lang="word.lang" :context="aiContext" />
        </article>

        <article class="word-panel panel span2">
          <h2>词条信息</h2>
          <dl class="info-grid">
            <div><dt>语种</dt><dd>{{ { en: '英语', ja: '日语', ko: '韩语' }[word.lang] }}</dd></div>
            <div><dt>词性</dt><dd>{{ word.pos_tags.join(' / ') || '未标注' }}</dd></div>
            <div><dt>考纲标签</dt><dd>{{ word.exam_tags.join(' / ') || '无' }}</dd></div>
            <div><dt>数据来源</dt><dd>{{ sourceNames[word.source] ?? word.source }}</dd></div>
          </dl>
          <p v-if="word.source === 'JMdict'" class="data-note">
            JMdict 提供读音、词性与英文释义；中文释义与例句将在后续数据更新中补充。
          </p>
        </article>
      </div>
    </template>
  </div>
</template>

<style scoped>
.word-page {
  max-width: 1040px;
  margin: 0 auto;
  padding-top: 28px;
}

.back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: none;
  border: none;
  padding: 6px 2px;
  color: var(--ink-soft);
  font-size: 13.5px;
  cursor: pointer;
  transition: color 0.18s ease;
}

.back-btn:hover {
  color: var(--jade);
}

.word-head {
  margin: 20px 0 26px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.word-title {
  font-size: 58px;
  line-height: 1.08;
  font-weight: 600;
  overflow-wrap: anywhere;
  hyphens: auto;
}

.word-reading {
  font-size: 16px;
  color: var(--ink-faint);
  letter-spacing: 0.02em;
}

.legacy-ipa {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.ipa-tag {
  border-radius: 5px;
  padding: 0 5px;
  background: var(--surface-2);
  color: var(--ink-faint);
  font-size: 10.5px;
  line-height: 1.6;
}

.ipa-speak {
  width: 28px;
  height: 28px;
}

.pos-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 4px;
}

.pos-tag {
  background: var(--surface-2);
  border-radius: 7px;
  padding: 2px 9px;
  font-size: 12px;
  color: var(--ink-soft);
}

.word-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
}

.btn-primary.collected {
  background: var(--jade-soft);
  color: var(--jade-deep);
  border-color: var(--jade-line);
}

.source-note {
  font-size: 12px;
  color: var(--ink-faint);
}

.word-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  align-items: start;
}

.word-panel {
  padding: 22px 24px;
}

.word-panel h2 {
  font-size: 12px;
  letter-spacing: 0.1em;
  color: var(--ink-faint);
  font-weight: 600;
  margin-bottom: 12px;
}

.span2 {
  grid-column: span 2;
}

.sense-list {
  list-style: none;
}

.sense-list li {
  display: flex;
  gap: 12px;
  padding: 11px 0;
  border-top: 1px dashed var(--line);
  font-size: 15px;
  align-items: baseline;
  white-space: pre-wrap;
}

.sense-list li:first-child {
  border-top: none;
}

.sense-no {
  font-family: var(--serif);
  color: var(--amber-ink);
  font-size: 14px;
  width: 18px;
  flex-shrink: 0;
}

.sense-pos {
  font-size: 12px;
  color: var(--ink-faint);
  margin-right: 8px;
}

.gloss-lang {
  font-size: 11.5px;
  color: var(--amber-ink);
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 0 4px;
  margin-right: 4px;
}

.gloss-translate-btn {
  margin-left: 8px;
  border: none;
  background: none;
  padding: 0;
  font-size: 12px;
  color: var(--jade);
  border-bottom: 1px dashed var(--jade);
  cursor: pointer;
}

.gloss-translate-btn:disabled {
  color: var(--ink-faint);
  border-color: var(--line);
  cursor: default;
}

.gloss-translation {
  display: block;
  margin-top: 6px;
  font-size: 13px;
  color: var(--ink-soft);
  line-height: 1.6;
}

.gloss-translation-tag {
  font-size: 10.5px;
  color: var(--jade-deep);
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 0 4px;
  margin-right: 6px;
}

.gloss-translation-error {
  display: block;
  margin-top: 6px;
  font-size: 12px;
  color: var(--danger);
}

.example-row {
  padding: 12px 0;
  border-top: 1px dashed var(--line);
}

.example-row:first-child {
  border-top: none;
}

.ex-line {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.ex-text {
  font-size: 15px;
}

.ex-zh {
  font-size: 13px;
  color: var(--ink-faint);
  margin-top: 3px;
}

.relation-group {
  padding: 9px 0;
  border-top: 1px dashed var(--line);
}

.relation-group:first-of-type {
  border-top: none;
  padding-top: 0;
}

.relation-label {
  display: block;
  font-size: 12px;
  color: var(--ink-faint);
  margin-bottom: 6px;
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
  min-height: 84px;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 12px;
  font-family: inherit;
  font-size: 14px;
  color: var(--ink);
  background: var(--paper);
  resize: vertical;
  line-height: 1.6;
  margin-top: 4px;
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

.conj-table {
  width: 100%;
  border-collapse: collapse;
}

.conj-table th {
  text-align: left;
  font-size: 12px;
  color: var(--ink-faint);
  font-weight: 500;
  padding: 6px 10px;
  border-bottom: 1px solid var(--line);
}

.conj-table td {
  font-size: 14px;
  padding: 8px 10px;
  border-bottom: 1px dashed var(--line);
}

.conj-table tr:last-child td {
  border-bottom: none;
}

.info-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 14px;
}

.info-grid dt {
  font-size: 11.5px;
  color: var(--ink-faint);
  margin-bottom: 2px;
}

.info-grid dd {
  font-size: 14px;
}

.data-note {
  margin-top: 14px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--amber-soft);
  color: var(--amber-ink);
  font-size: 12.5px;
}

.retry {
  margin-top: 12px;
  padding: 6px 14px;
  font-size: 13px;
}

.word-skeleton {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.skeleton-head {
  padding: 30px;
}

@media (max-width: 900px) {
  .word-grid {
    grid-template-columns: 1fr;
  }

  .span2 {
    grid-column: span 1;
  }

  .info-grid {
    grid-template-columns: 1fr 1fr;
  }
}

@media (max-width: 680px) {
  .word-title {
    font-size: 44px;
  }

  .word-panel {
    padding: 18px;
  }
}
</style>
