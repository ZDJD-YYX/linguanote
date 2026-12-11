<script setup lang="ts">
import { ref, watch } from 'vue'
import { api, ApiError } from '@/api'
import type { AiQuota } from '@shared/types'

const props = defineProps<{
  text: string
  lang: string
  context?: string
  compact?: boolean
}>()

const output = ref('')
const error = ref('')
const loadingMode = ref<'explain' | 'examples' | null>(null)
const quota = ref<AiQuota | null>(null)
let requestSeq = 0

async function run(mode: 'explain' | 'examples') {
  if (loadingMode.value) return
  const current = ++requestSeq
  loadingMode.value = mode
  error.value = ''
  try {
    const result = await api.aiExplain({
      text: props.text,
      lang: props.lang,
      context: props.context,
      mode
    })
    if (current !== requestSeq) return
    output.value = result.text
    quota.value = result.quota
  } catch (err) {
    if (current !== requestSeq) return
    if (err instanceof ApiError) {
      error.value = err.code === 42902 ? '今日 AI 配额已用完，明天再来。' : err.message
    } else {
      error.value = 'AI 请求失败'
    }
  } finally {
    if (current === requestSeq) loadingMode.value = null
  }
}

watch(
  () => [props.text, props.lang, props.context],
  () => {
    requestSeq += 1
    output.value = ''
    error.value = ''
    loadingMode.value = null
  }
)
</script>

<template>
  <div class="ai-helper" :class="{ compact }">
    <div class="ai-actions">
      <button class="btn btn-ghost small" :disabled="Boolean(loadingMode)" @click="run('explain')">
        {{ loadingMode === 'explain' ? '讲解中…' : 'AI 讲解' }}
      </button>
      <button class="btn btn-ghost small" :disabled="Boolean(loadingMode)" @click="run('examples')">
        {{ loadingMode === 'examples' ? '生成中…' : 'AI 例句' }}
      </button>
      <span v-if="quota" class="quota">今日 AI {{ quota.used }}/{{ quota.limit }}</span>
    </div>
    <p v-if="error" class="ai-error">{{ error }}</p>
    <pre v-if="output" class="ai-output">{{ output }}</pre>
    <p v-else-if="!error && !loadingMode" class="ai-hint">由服务端调用大模型生成，不会暴露密钥。</p>
  </div>
</template>

<style scoped>
.ai-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.btn.small {
  padding: 6px 12px;
  font-size: 12.5px;
}

.quota {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--ink-faint);
}

.ai-error {
  margin-top: 10px;
  font-size: 13px;
  color: var(--danger);
}

.ai-output {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--paper);
  border-left: 3px solid var(--jade);
  font-family: var(--sans);
  font-size: 13.5px;
  line-height: 1.75;
  white-space: pre-wrap;
  color: var(--ink);
}

.ai-hint {
  margin-top: 9px;
  font-size: 11.5px;
  color: var(--ink-faint);
}

.compact .ai-output {
  margin-top: 10px;
}
</style>
