<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { ApiError } from '@/api'

const router = useRouter()
const route = useRoute()
const session = useSessionStore()

const password = ref('')
const loading = ref(false)
const error = ref('')
const isDev = import.meta.env.DEV
const redirect = computed(() => (typeof route.query.redirect === 'string' ? route.query.redirect : '/'))

async function submit() {
  if (!password.value || loading.value) return
  loading.value = true
  error.value = ''
  try {
    await session.login(password.value)
    await router.replace(redirect.value)
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : '登录失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  if (!session.checked) await session.ensure()
  if (session.authenticated) router.replace(redirect.value)
})
</script>

<template>
  <div class="login-page">
    <div class="login-card panel">
      <p class="eyebrow">LinguaNote · M5</p>
      <h1 class="serif">语笺</h1>
      <p class="lead">查英语、日语、韩语的词，也把查过的词记下来。</p>
      <form @submit.prevent="submit">
        <label class="field-label" for="password">访问口令</label>
        <input
          id="password"
          v-model="password"
          class="text-input"
          type="password"
          autocomplete="current-password"
          placeholder="请输入访问口令"
        />
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <button class="btn btn-primary submit" type="submit" :disabled="loading || !password">
          {{ loading ? '登录中…' : '进入语笺' }}
        </button>
      </form>
      <p v-if="isDev" class="dev-hint">本地开发默认口令：lingua-note（可用环境变量 LINGUANOTE_PASSWORD 覆盖）</p>
      <p class="footnote">个人学习站点 · 三语词库已在云端运行</p>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
}

.login-card {
  width: min(430px, 100%);
  padding: 38px 36px 30px;
  box-shadow: var(--shadow);
  animation: panel-in var(--dur-slow) var(--ease-out) both;
}

.login-card h1 {
  font-size: 42px;
  line-height: 1.1;
  margin: 12px 0 8px;
}

.lead {
  color: var(--ink-soft);
  font-size: 14px;
  margin-bottom: 26px;
}

.field-label {
  display: block;
  font-size: 12px;
  color: var(--ink-faint);
  margin-bottom: 7px;
}

.submit {
  width: 100%;
  margin-top: 14px;
  height: 44px;
}

.form-error {
  color: var(--danger);
  font-size: 13px;
  margin-top: 8px;
  animation: field-shake var(--dur-slow) var(--ease-standard);
}

.dev-hint {
  margin-top: 18px;
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--amber-soft);
  color: var(--amber-ink);
  font-size: 12px;
  line-height: 1.6;
}

.footnote {
  margin-top: 16px;
  font-size: 12px;
  color: var(--ink-faint);
  text-align: center;
}
</style>
