<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { api, ApiError } from '@/api'
import { toast } from '@/composables/useFeedback'
import type { AiQuota, SettingsData } from '@shared/types'

const form = reactive<SettingsData>({
  daily_new_limit: 20,
  target_retention: 0.9,
  daily_review_goal: 30,
  reminder_time: '20:00',
  ai_daily_limit: 50
})
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const permission = ref<NotificationPermission | 'unsupported'>('default')
const aiQuota = ref<AiQuota | null>(null)

const permissionLabels: Record<string, string> = {
  granted: '已开启',
  denied: '已拒绝（可在浏览器设置中恢复）',
  default: '未开启',
  unsupported: '当前浏览器不支持'
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const settings = await api.getSettings()
    Object.assign(form, settings)
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : '设置加载失败'
  } finally {
    loading.value = false
  }
}

async function save() {
  saving.value = true
  try {
    const settings = await api.updateSettings({
      daily_new_limit: Number(form.daily_new_limit),
      target_retention: Number(form.target_retention),
      daily_review_goal: Number(form.daily_review_goal),
      reminder_time: form.reminder_time,
      ai_daily_limit: Number(form.ai_daily_limit)
    })
    Object.assign(form, settings)
    api
      .aiQuota()
      .then((data) => {
        aiQuota.value = data
      })
      .catch(() => undefined)
    toast.success('设置已保存')
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '保存失败')
  } finally {
    saving.value = false
  }
}

function updatePermission() {
  permission.value = 'Notification' in window ? Notification.permission : 'unsupported'
}

async function enableNotifications() {
  if (!('Notification' in window)) {
    permission.value = 'unsupported'
    toast.warning('当前浏览器不支持通知')
    return
  }
  try {
    const result = await Notification.requestPermission()
    permission.value = result
    if (result === 'granted') toast.success('提醒已开启')
  } catch {
    toast.warning('无法请求通知权限')
  }
}

onMounted(() => {
  updatePermission()
  load()
  api
    .aiQuota()
    .then((data) => {
      aiQuota.value = data
    })
    .catch(() => undefined)
})
</script>

<template>
  <section class="settings-page">
    <div class="page-head">
      <p class="eyebrow">设置</p>
      <h1 class="serif">把学习节奏调成自己的。</h1>
      <p class="sub">复习参数、每日目标与提醒都在这里。</p>
    </div>

    <div v-if="loading" class="panel state-panel">正在加载设置…</div>
    <div v-else-if="error" class="panel state-panel error">
      {{ error }}
      <button class="btn btn-ghost retry" @click="load">重试</button>
    </div>

    <template v-else>
      <div class="panel settings-panel">
        <h2>复习参数</h2>
        <div class="form-grid">
          <label>
            <span>每日新卡上限</span>
            <input v-model.number="form.daily_new_limit" class="text-input" type="number" min="5" max="100" />
            <small>每个语种每天最多引入的新卡数量（5–100）</small>
          </label>
          <label>
            <span>每日复习目标</span>
            <input v-model.number="form.daily_review_goal" class="text-input" type="number" min="5" max="200" />
            <small>目标上限（5–200），实际进度按今日可复习量自适应</small>
          </label>
          <label>
            <span>目标保留率</span>
            <input v-model.number="form.target_retention" class="text-input" type="number" step="0.01" min="0.7" max="0.97" />
            <small>FSRS 保留率参数，默认 0.90</small>
          </label>
          <label>
            <span>每日提醒时间</span>
            <input v-model="form.reminder_time" class="text-input" type="time" />
            <small>页面打开时到点提醒待复习卡片</small>
          </label>
        </div>
        <div class="actions">
          <button class="btn btn-primary" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存设置' }}</button>
        </div>
      </div>

      <div class="panel settings-panel">
        <h2>提醒与快捷查词</h2>
        <div class="notice-row">
          <div>
            <p class="notice-title">浏览器通知</p>
            <p class="muted">状态：{{ permissionLabels[permission] }}。提醒在页面打开时生效；公网版本将在 M5 评估推送。</p>
          </div>
          <button class="btn btn-ghost" :disabled="permission === 'granted' || permission === 'unsupported'" @click="enableNotifications">
            {{ permission === 'granted' ? '已开启' : '开启通知' }}
          </button>
        </div>
        <div class="tips">
          <p><b>地址栏搜索</b>：浏览器支持 OpenSearch 后，可直接在地址栏搜索「语笺」。</p>
          <p><b>复制即查</b>：在首页点「粘贴查询」，直接读取剪贴板里的单词。</p>
          <p><b>PWA</b>：生产环境（HTTPS）下可安装到桌面或手机主屏幕。</p>
        </div>
      </div>

      <div class="panel settings-panel">
        <h2>AI 服务</h2>
        <div class="notice-row">
          <div>
            <p class="notice-title">今日 AI 用量 {{ aiQuota?.used ?? 0 }} / {{ aiQuota?.limit ?? 50 }}</p>
            <p class="muted">密钥仅保存在服务端环境变量中；讲解、例句、口语与翻译批改共用每日配额。</p>
          </div>
          <RouterLink class="btn btn-ghost" to="/ai">进入 AI 口语</RouterLink>
        </div>
        <label class="ai-limit">
          <span>每日 AI 配额</span>
          <input v-model.number="form.ai_daily_limit" class="text-input" type="number" min="10" max="200" />
          <small>按自己的 API 用量调整（10–200），保存后立即生效</small>
        </label>
      </div>

      <div class="settings-links">
        <RouterLink class="btn btn-ghost" to="/wordbook">打开生词本</RouterLink>
        <RouterLink class="btn btn-ghost" to="/review">开始复习</RouterLink>
      </div>
    </template>
  </section>
</template>

<style scoped>
.settings-page {
  max-width: 820px;
  margin: 0 auto;
}

.retry {
  margin-top: 12px;
  padding: 6px 14px;
  font-size: 13px;
}

.settings-panel {
  padding: 24px 26px;
  margin-bottom: 16px;
}

.settings-panel h2 {
  font-size: 15px;
  font-weight: 600;
  margin-bottom: 16px;
}

.ai-limit {
  display: grid;
  gap: 6px;
  max-width: 260px;
  margin-top: 16px;
  font-size: 13px;
  color: var(--ink-soft);
}

.ai-limit small {
  font-size: 12px;
  color: var(--ink-faint);
}

.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px 18px;
}

.form-grid label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--ink-soft);
}

.form-grid small {
  font-size: 11.5px;
  color: var(--ink-faint);
}

.actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 18px;
}

.notice-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 18px;
}

.notice-title {
  font-size: 14px;
  margin-bottom: 3px;
}

.tips {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px dashed var(--line);
  display: flex;
  flex-direction: column;
  gap: 7px;
  font-size: 13px;
  color: var(--ink-soft);
}

.settings-links {
  display: flex;
  gap: 10px;
}

@media (max-width: 680px) {
  .form-grid {
    grid-template-columns: 1fr;
  }

  .notice-row {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
