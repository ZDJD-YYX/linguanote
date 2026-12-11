<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api, ApiError } from '@/api'
import { toast } from '@/composables/useFeedback'
import type { WordSummary } from '@shared/types'
import LangBadge from '@/components/LangBadge.vue'
import { toHtmlLang } from '@/utils/lang'

const router = useRouter()
const lang = ref<'en' | 'ja' | 'ko'>('ja')
const text = ref('毎日、日本語を勉強しています。朝ご飯を食べてから、学校へ行きます。')
const tokens = ref<string[]>([])
const activeWord = ref<WordSummary | null>(null)
const activeLookup = ref(false)
const looking = ref(false)
const lastTerm = ref('')
const particleTerm = ref('')
const collectedHeads = ref<Set<string>>(new Set())
let saveTimer: ReturnType<typeof setTimeout> | undefined
let lookupSeq = 0

const JA_PARTICLES = new Set(['を', 'に', 'が', 'は', 'へ', 'も', 'の', 'で', 'と', 'や', 'か', 'ね', 'よ'])
const KANA_ONLY = /^[\u3040-\u309f]+$/
const HAS_KANJI = /[\u4e00-\u9fff]/

function draftKey(langCode: 'en' | 'ja' | 'ko'): string {
  return `linguanote.reader.draft.${langCode}`
}

function saveDraft() {
  try {
    localStorage.setItem(draftKey(lang.value), text.value)
    localStorage.setItem('linguanote.reader.lang', lang.value)
  } catch {
    // persistence is best-effort
  }
}

watch(text, () => {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(saveDraft, 300)
})

const samples: Record<'en' | 'ja' | 'ko', string> = {
  en: 'Learning a language takes time. Read a little every day and review what you learn.',
  ja: '毎日、日本語を勉強しています。朝ご飯を食べてから、学校へ行きます。',
  ko: '저는 매일 한국어를 공부해요. 아침을 먹고 학교에 가요.'
}

const langOptions = [
  { value: 'en', label: '英语' },
  { value: 'ja', label: '日语' },
  { value: 'ko', label: '韩语 · Beta' }
] as const

function normalizeToken(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase()
}

function cleanToken(value: string): string {
  return value.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
}

function isParticleToken(token: string): boolean {
  const value = cleanToken(token)
  return lang.value === 'ja' && JA_PARTICLES.has(value)
}

function isFragmentToken(token: string): boolean {
  const value = cleanToken(token)
  return lang.value === 'ja' && value.length <= 1 && KANA_ONLY.test(value)
}

function tokenAt(index: number): string {
  return index >= 0 && index < tokens.value.length ? cleanToken(tokens.value[index]) : ''
}

function isVerbOrAdjective(word: WordSummary): boolean {
  return word.pos_tags.some((tag) => /動詞|动词|形容詞|形容词/.test(tag))
}

function mergedCandidates(index: number, term: string): string[] {
  const out: string[] = []
  const add = (value: string) => {
    const cleaned = cleanToken(value)
    if (cleaned && cleaned.length <= 12 && !out.includes(cleaned)) out.push(cleaned)
  }
  const prev1 = tokenAt(index - 1)
  const prev2 = tokenAt(index - 2)
  const nexts: string[] = []
  for (let i = index + 1; i < tokens.value.length && nexts.length < 3; i += 1) {
    const value = tokenAt(i)
    if (!KANA_ONLY.test(value)) break
    nexts.push(value)
  }
  if (HAS_KANJI.test(term)) {
    add(term)
    let merged = term
    for (const next of nexts) {
      merged += next
      add(merged)
    }
    if (HAS_KANJI.test(prev1)) add(prev1 + term)
  } else {
    if (HAS_KANJI.test(prev2) && KANA_ONLY.test(prev1)) add(prev2 + prev1 + term)
    if (HAS_KANJI.test(prev1)) {
      add(prev1 + term)
      if (nexts[0]) add(prev1 + term + nexts[0])
    }
    let merged = term
    for (const next of nexts) {
      merged += next
      add(merged)
    }
    add(term)
  }
  return out.slice(0, 6)
}

function tokenize() {
  const source = text.value.trim()
  if (!source) {
    tokens.value = []
    return
  }
  if ('Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(lang.value, { granularity: 'word' })
    tokens.value = [...segmenter.segment(source)]
      .filter((part) => part.isWordLike)
      .map((part) => part.segment.trim())
      .filter(Boolean)
  } else if (lang.value === 'ja') {
    tokens.value = Array.from(source).filter((char) => /\S/.test(char))
  } else {
    tokens.value = source.split(/\s+/).map(cleanToken).filter(Boolean)
  }
  activeWord.value = null
  activeLookup.value = false
}

function changeLang(value: 'en' | 'ja' | 'ko') {
  if (saveTimer) clearTimeout(saveTimer)
  saveDraft()
  lang.value = value
  let saved = ''
  try {
    saved = localStorage.getItem(draftKey(value)) ?? ''
  } catch {
    saved = ''
  }
  text.value = saved || samples[value]
  tokens.value = []
  activeWord.value = null
  activeLookup.value = false
}

function useSample() {
  text.value = samples[lang.value]
  tokenize()
}

function clearText() {
  text.value = ''
  tokens.value = []
  activeWord.value = null
  activeLookup.value = false
  try {
    localStorage.removeItem(draftKey(lang.value))
  } catch {
    // ignore
  }
}

function isCollected(token: string): boolean {
  return collectedHeads.value.has(normalizeToken(token))
}

async function loadCollected() {
  const data = await api.listWordbook({ limit: 200 }).catch(() => null)
  if (!data) return
  const set = new Set<string>()
  for (const item of data.items) {
    set.add(normalizeToken(item.word.headword))
    if (item.word.reading) set.add(normalizeToken(item.word.reading))
  }
  collectedHeads.value = set
}

async function lookup(token: string, index: number) {
  const current = ++lookupSeq
  const term = cleanToken(token)
  if (!term) {
    looking.value = false
    return
  }
  lastTerm.value = term
  activeLookup.value = true
  activeWord.value = null
  if (isParticleToken(term)) {
    particleTerm.value = term
    looking.value = false
    return
  }
  particleTerm.value = ''
  looking.value = true
  try {
    const preferMerged =
      lang.value === 'ja' &&
      (!HAS_KANJI.test(term) || term.length === 1 || KANA_ONLY.test(term.slice(-1)))
    const candidates = preferMerged ? mergedCandidates(index, term) : [term]
    let baseResult: WordSummary | null = null
    let mergedVerb: WordSummary | null = null
    let firstResult: WordSummary | null = null
    for (const candidate of candidates) {
      let word: WordSummary | null = null
      try {
        word = await api.lookupWord(candidate, lang.value)
      } catch (err) {
        if (err instanceof ApiError && err.code === 40401) continue
        throw err
      }
      if (current !== lookupSeq) return
      if (!word) continue
      if (!firstResult) firstResult = word
      if (candidate === term) baseResult = word
      if (word.headword !== term && isVerbOrAdjective(word)) {
        mergedVerb = word
        break
      }
    }
    if (current !== lookupSeq) return
    activeWord.value = mergedVerb ?? baseResult ?? firstResult
    if (!activeWord.value) toast.info(`词库暂未收录「${term}」，可尝试搜索原形`)
  } catch (err) {
    if (current !== lookupSeq) return
    if (err instanceof ApiError && err.code === 40401) {
      toast.info(`词库暂未收录「${term}」，可尝试搜索原形`)
    } else {
      toast.error(err instanceof ApiError ? err.message : '查询失败')
    }
  } finally {
    if (current === lookupSeq) looking.value = false
  }
}

async function collectActive() {
  if (!activeWord.value) return
  try {
    await api.addWordbook(activeWord.value.id)
    const set = new Set(collectedHeads.value)
    set.add(normalizeToken(activeWord.value.headword))
    if (activeWord.value.reading) set.add(normalizeToken(activeWord.value.reading))
    collectedHeads.value = set
    toast.success('已加入生词本')
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '操作失败')
  }
}

function openWord() {
  if (activeWord.value) router.push(`/word/${activeWord.value.id}`)
}

onMounted(() => {
  try {
    const savedLang = localStorage.getItem('linguanote.reader.lang')
    if (savedLang === 'en' || savedLang === 'ja' || savedLang === 'ko') {
      lang.value = savedLang
      const saved = localStorage.getItem(draftKey(savedLang))
      text.value = saved || samples[savedLang]
    }
  } catch {
    // ignore
  }
  loadCollected()
  tokenize()
})

onBeforeUnmount(() => {
  if (saveTimer) clearTimeout(saveTimer)
  saveDraft()
})
</script>

<template>
  <section class="reader-page">
    <div class="page-head">
      <p class="eyebrow">精读</p>
      <h1 class="serif">把文章拆成能查的词。</h1>
      <p class="sub">粘贴一段英语、日语或韩语文本，分词后点击任意词查询；日语会结合上下文还原活用形，生词高亮显示。</p>
    </div>

    <div class="reader-layout">
      <div class="reader-main">
        <div v-reveal class="panel input-panel">
          <div class="toolbar">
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
            <span class="toolbar-spacer" />
            <button class="btn btn-ghost small" @click="useSample">示例文本</button>
            <button class="btn btn-ghost small" @click="clearText">清空</button>
            <button class="btn btn-primary small" @click="tokenize">开始分词</button>
          </div>
          <textarea
            v-model="text"
            class="reader-input"
            placeholder="粘贴文章或字幕…"
            aria-label="精读原文"
            :lang="toHtmlLang(lang)"
          />
        </div>

        <div v-reveal="{ delay: 60 }" class="panel tokens-panel">
          <div class="section-head">
            <h2>分词结果</h2>
            <span class="muted">{{ tokens.length }} 个词 · 点击查询</span>
          </div>
          <p v-if="!tokens.length" class="muted empty-tip">粘贴文本后点击「开始分词」。</p>
          <div v-else class="token-flow" :lang="toHtmlLang(lang)">
            <button
              v-for="(token, index) in tokens"
              :key="`${token}-${index}`"
              :class="[
                'token',
                {
                  collected: isCollected(token),
                  fragment: isFragmentToken(token),
                  particle: isParticleToken(token)
                }
              ]"
              :title="isParticleToken(token) ? '助词' : isFragmentToken(token) ? '活用尾，点击尝试解析原形' : undefined"
              @click="lookup(token, index)"
            >
              {{ token }}
            </button>
          </div>
          <div class="legend">
            <span><i class="dot collected-dot" /> 已收藏</span>
            <span><i class="dot normal-dot" /> 未收藏</span>
            <span v-if="lang === 'ja'"><i class="dot fragment-dot" /> 助词 / 活用尾</span>
          </div>
        </div>
      </div>

      <aside v-reveal="{ delay: 100 }" class="reader-side panel">
        <h2>查词面板</h2>
        <div v-if="looking" class="state-panel">正在查询「{{ lastTerm }}」…</div>
        <template v-else-if="activeLookup && activeWord">
          <div class="lookup-head">
            <LangBadge :lang="activeWord.lang" />
            <span v-for="tag in activeWord.pos_tags" :key="tag" class="pos-tag">{{ tag }}</span>
            <span v-if="activeWord.lemma_match" class="pos-tag">原形匹配</span>
          </div>
          <h3 class="serif lookup-word" :lang="toHtmlLang(activeWord.lang)">{{ activeWord.headword }}</h3>
          <p v-if="activeWord.reading" class="lookup-reading" :lang="toHtmlLang(activeWord.lang)">{{ activeWord.reading }}</p>
          <p class="lookup-gloss" :lang="activeWord.gloss_lang === 'en' ? 'en' : 'zh-CN'">
            <span v-if="activeWord.gloss_lang === 'en'" class="gloss-lang">英文释义</span>
            {{ activeWord.gloss }}
          </p>
          <div class="lookup-actions">
            <button class="btn btn-primary" :disabled="isCollected(activeWord.headword)" @click="collectActive">
              {{ isCollected(activeWord.headword) ? '已加入生词本' : '加入生词本' }}
            </button>
            <button class="btn btn-ghost" @click="openWord">查看词条</button>
          </div>
        </template>
        <div v-else-if="activeLookup && particleTerm" class="state-panel">
          「{{ particleTerm }}」是助词，不需要查词条。
        </div>
        <div v-else-if="activeLookup" class="state-panel">
          词库暂未收录「{{ lastTerm }}」。可以换一个词，或到搜索页查原形。
        </div>
        <div v-else class="state-panel">
          点击左侧任意分词，这里会显示读音、词性与释义。
        </div>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.reader-page {
  max-width: 1080px;
  margin: 0 auto;
}

.reader-layout {
  display: grid;
  grid-template-columns: 1fr 320px;
  gap: 16px;
  align-items: start;
}

.input-panel {
  padding: 16px 18px;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.toolbar-spacer {
  flex: 1;
}

.btn.small {
  padding: 7px 12px;
  font-size: 12.5px;
}

.reader-input {
  width: 100%;
  min-height: 150px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--paper);
  color: var(--ink);
  font-family: inherit;
  font-size: 15px;
  line-height: 1.8;
  padding: 14px;
  resize: vertical;
}

.reader-input:focus {
  outline: none;
  border-color: var(--jade);
  box-shadow: var(--focus-shadow);
}

.tokens-panel {
  margin-top: 14px;
  padding: 20px 22px;
}

.empty-tip {
  padding: 10px 0;
}

.token-flow {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 10px;
  line-height: 2;
}

.token {
  border: none;
  background: none;
  font-family: var(--serif);
  font-size: 18px;
  color: var(--ink);
  cursor: pointer;
  border-bottom: 1px dashed transparent;
  transition: color 0.16s ease, border-color 0.16s ease;
}

.token:hover {
  color: var(--jade);
  border-bottom-color: var(--jade);
}

.token.fragment {
  font-size: 16px;
  color: var(--ink-faint);
}

.token.particle {
  cursor: default;
  border-bottom-style: dotted;
  border-bottom-color: var(--line);
}

.token.particle:hover {
  color: var(--ink-faint);
  border-bottom-color: var(--line);
}

.token.collected {
  color: var(--amber-ink);
  border-bottom: 2px solid var(--amber);
}

.legend {
  display: flex;
  gap: 16px;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
  font-size: 12px;
  color: var(--ink-faint);
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
  margin-right: 5px;
}

.collected-dot {
  background: var(--amber);
}

.normal-dot {
  background: var(--line);
}

.fragment-dot {
  background: var(--ink-faint);
  opacity: 0.55;
}

.reader-side {
  padding: 22px 22px 26px;
  position: sticky;
  top: 88px;
}

.reader-side h2 {
  font-size: 12px;
  letter-spacing: 0.1em;
  color: var(--ink-faint);
  font-weight: 600;
  margin-bottom: 14px;
}

.lookup-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.pos-tag {
  background: var(--surface-2);
  border-radius: 7px;
  padding: 2px 8px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.lookup-word {
  font-size: 34px;
  line-height: 1.2;
  margin: 10px 0 2px;
}

.lookup-reading {
  font-size: 13px;
  color: var(--ink-faint);
}

.lookup-gloss {
  font-size: 14px;
  margin-top: 10px;
  line-height: 1.7;
}

.gloss-lang {
  font-size: 11.5px;
  color: var(--amber-ink);
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 0 4px;
  margin-right: 4px;
}

.lookup-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 18px;
}

@media (max-width: 980px) {
  .reader-layout {
    grid-template-columns: 1fr;
  }

  .reader-side {
    position: static;
  }
}
</style>
