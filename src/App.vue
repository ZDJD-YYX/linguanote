<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onErrorCaptured, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { UNAUTHORIZED_EVENT, api } from '@/api'
import AppConfirm from '@/components/AppConfirm.vue'
import AppToast from '@/components/AppToast.vue'
import BaseIcon from '@/components/BaseIcon.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import type { IconName } from '@/components/icons'
import { systemStatus, clearFatal } from '@/composables/useSystemStatus'
import { lockScroll, unlockScroll } from '@/utils/scrollLock'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()

const isLogin = computed(() => route.name === 'login')
const navActive = computed(() => {
  if (route.name === 'word') return 'search'
  if (route.name === 'quick-search') return 'search'
  return route.name
})

const moreOpen = ref(false)
const moreSheet = ref<HTMLElement | null>(null)
const moreRoutes = ['memorize', 'grammar', 'reader', 'insights', 'stats', 'ai', 'scenario', 'shadowing', 'timeline', 'penpal', 'duel', 'drama', 'output', 'radar', 'settings']
const moreActive = computed(() => moreRoutes.includes(String(route.name)))

const moreItems: { to: string; title: string; desc: string; icon: IconName }[] = [
  { to: '/memorize', title: '背单词', desc: '语境挖空 + 间隔复习', icon: 'bulb' },
  { to: '/insights', title: '学习诊断', desc: '薄弱点与今日路径', icon: 'chart' },
  { to: '/grammar', title: '语法库', desc: '三语语法点与笔记', icon: 'grammar' },
  { to: '/reader', title: '精读', desc: '粘贴文章，逐词查询', icon: 'reader' },
  { to: '/stats', title: '统计', desc: '热力图与学习节奏', icon: 'chart' },
  { to: '/ai', title: 'AI 口语', desc: '四场景对话与纠错', icon: 'chat' },
  { to: '/scenario', title: '真实场景', desc: '一句话生成 5 分钟演练', icon: 'clipboard' },
  { to: '/shadowing', title: '跟读纠错', desc: '3 秒提示与波形对比', icon: 'speaker' },
  { to: '/duel', title: '混淆词对决', desc: '二选一，连对三次出库', icon: 'practice' },
  { to: '/drama', title: '错题短剧', desc: '6 幕剧情，说对才推进', icon: 'reader' },
  { to: '/timeline', title: '语音时间轴', desc: '同一句第 1/14/56 天对比', icon: 'chart' },
  { to: '/penpal', title: '语音笔友', desc: '邀请制 60 秒语音回信', icon: 'chat' },
  { to: '/output', title: '输出配额', desc: '每周 15 分钟有效开口', icon: 'speaker' },
  { to: '/radar', title: '遗忘预警', desc: '3 分钟高危词微复习', icon: 'clock' },
  { to: '/settings', title: '设置', desc: '复习目标与提醒', icon: 'sliders' }
]

const trainingOrder = ['/memorize', '/drama', '/duel', '/scenario', '/shadowing', '/output', '/timeline', '/radar', '/penpal']
const trainingItems = trainingOrder
  .map((to) => moreItems.find((item) => item.to === to))
  .filter((item): item is (typeof moreItems)[number] => Boolean(item))
const trainingActive = computed(() => trainingOrder.includes(route.path))

const trainOpen = ref(false)
const trainWrap = ref<HTMLElement | null>(null)
const trainTrigger = ref<HTMLButtonElement | null>(null)
const trainMenu = ref<HTMLElement | null>(null)
const scrolled = ref(false)

async function openTrain() {
  if (trainOpen.value) return
  trainOpen.value = true
  await nextTick()
  trainMenu.value?.querySelector<HTMLAnchorElement>('.train-item')?.focus()
}

function closeTrain(returnFocus = false) {
  if (!trainOpen.value) return
  trainOpen.value = false
  if (returnFocus) void nextTick(() => trainTrigger.value?.focus())
}

function toggleTrain() {
  if (trainOpen.value) closeTrain()
  else void openTrain()
}

function onDocumentPointerDown(event: PointerEvent) {
  if (trainOpen.value && !trainWrap.value?.contains(event.target as Node)) closeTrain()
}

function updateScrolled() {
  scrolled.value = window.scrollY > 4
}

let sheetLocked = false

async function openMore() {
  if (moreOpen.value) return
  moreOpen.value = true
  if (!sheetLocked) {
    sheetLocked = true
    lockScroll()
  }
  await nextTick()
  moreSheet.value?.focus()
}

function closeMore() {
  if (!moreOpen.value) return
  moreOpen.value = false
  if (sheetLocked) {
    sheetLocked = false
    unlockScroll()
  }
}

function toggleMore() {
  if (moreOpen.value) closeMore()
  else void openMore()
}

function onSheetKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (trainOpen.value) {
    closeTrain(true)
    return
  }
  if (moreOpen.value) closeMore()
}

watch(
  () => route.fullPath,
  () => {
    closeMore()
    closeTrain()
    clearFatal()
  }
)

onErrorCaptured((error) => {
  console.error('[render-error]', error)
  systemStatus.fatalError = error instanceof Error ? error.message : String(error)
  return false
})

function reloadPage() {
  window.location.reload()
}

let reminderTimer: number | undefined
let initialTimer: number | undefined

function localDateKey(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

async function checkReminder() {
  if (!session.authenticated) return
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  const now = new Date()
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const settings = await api.getSettings().catch(() => null)
  if (!settings || settings.reminder_time !== time) return
  const key = `linguanote.reminder.${localDateKey(now)}`
  if (localStorage.getItem(key)) return
  const summary = await api.reviewSummary().catch(() => null)
  if (!summary || summary.total_due === 0) return
  localStorage.setItem(key, '1')
  new Notification('语笺 LinguaNote', {
    body: `今天还有 ${summary.total_due} 张卡片待复习`,
    icon: '/icons/icon.svg'
  })
}

async function logout() {
  closeMore()
  await session.logout()
  router.push({ name: 'login' })
}

function onUnauthorized() {
  closeMore()
  closeTrain()
  session.expire()
  if (route.name === 'login') return
  void router.replace({ name: 'login', query: { redirect: route.fullPath } })
}

onMounted(() => {
  document.addEventListener('keydown', onSheetKeydown)
  document.addEventListener('pointerdown', onDocumentPointerDown)
  window.addEventListener('scroll', updateScrolled, { passive: true })
  window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
  updateScrolled()
  reminderTimer = window.setInterval(checkReminder, 60_000)
  initialTimer = window.setTimeout(checkReminder, 8_000)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onSheetKeydown)
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  window.removeEventListener('scroll', updateScrolled)
  window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
  if (sheetLocked) {
    sheetLocked = false
    unlockScroll()
  }
  if (reminderTimer) window.clearInterval(reminderTimer)
  if (initialTimer) window.clearTimeout(initialTimer)
})
</script>

<template>
  <header v-if="!isLogin" class="topbar" :class="{ scrolled }">
    <div class="topbar-inner">
      <RouterLink class="brand" to="/" aria-label="语笺首页">语笺<span class="brand-sub">LinguaNote</span></RouterLink>
      <nav class="top-nav" aria-label="主导航">
        <RouterLink to="/" active-class="nav-auto" :class="{ 'router-link-active': navActive === 'search' }">查词</RouterLink>
        <RouterLink to="/grammar" active-class="nav-auto" :class="{ 'router-link-active': navActive === 'grammar' }">语法库</RouterLink>
        <RouterLink to="/reader" active-class="nav-auto" :class="{ 'router-link-active': navActive === 'reader' }">精读</RouterLink>
        <RouterLink to="/practice" active-class="nav-auto" :class="{ 'router-link-active': navActive === 'practice' }">练习</RouterLink>
        <RouterLink to="/wordbook" active-class="nav-auto" :class="{ 'router-link-active': navActive === 'wordbook' }">生词本</RouterLink>
        <RouterLink to="/review" active-class="nav-auto" :class="{ 'router-link-active': navActive === 'review' }">复习</RouterLink>
        <RouterLink to="/insights" active-class="nav-auto" :class="{ 'router-link-active': navActive === 'insights' }">诊断</RouterLink>
        <RouterLink to="/stats" active-class="nav-auto" :class="{ 'router-link-active': navActive === 'stats' }">统计</RouterLink>
      </nav>
      <div class="top-meta">
        <div ref="trainWrap" class="train-wrap">
          <button
            ref="trainTrigger"
            type="button"
            class="train-trigger"
            :class="{ active: trainingActive, open: trainOpen }"
            aria-haspopup="menu"
            aria-controls="train-menu"
            :aria-expanded="trainOpen"
            @click="toggleTrain"
          >
            训练
            <BaseIcon name="back" :size="13" :stroke-width="1.9" class="train-chevron" />
          </button>
          <Transition name="train-menu">
            <div
              v-if="trainOpen"
              id="train-menu"
              ref="trainMenu"
              class="train-menu"
              role="menu"
              aria-label="训练工具"
            >
              <RouterLink
                v-for="item in trainingItems"
                :key="item.to"
                :to="item.to"
                class="train-item"
                :class="{ active: route.path === item.to }"
                role="menuitem"
                @click="closeTrain()"
              >
                <span class="train-icon"><BaseIcon :name="item.icon" :size="17" /></span>
                <span class="train-text">
                  <b>{{ item.title }}</b>
                  <small>{{ item.desc }}</small>
                </span>
              </RouterLink>
            </div>
          </Transition>
        </div>
        <RouterLink class="ai-cta" :class="{ active: route.name === 'ai' }" to="/ai">AI 口语</RouterLink>
      </div>
      <ThemeToggle />
      <div class="top-meta top-meta-actions">
        <span class="action-divider" aria-hidden="true" />
        <RouterLink class="settings-link" :class="{ active: route.name === 'settings' }" to="/settings">设置</RouterLink>
        <button class="logout-btn" @click="logout">退出</button>
      </div>
    </div>
  </header>

  <div v-if="!isLogin && systemStatus.quotaBlocked" class="quota-banner" role="alert">
    <span>{{ systemStatus.quotaMessage }}</span>
    <span class="quota-sub">已优先使用本地缓存，额度恢复后会自动更新。</span>
  </div>

  <main :class="['shell', { 'shell-login': isLogin }]">
    <section v-if="systemStatus.fatalError" class="fatal-panel panel" role="alert">
      <p class="eyebrow">页面出错</p>
      <h1 class="serif">页面暂时无法显示</h1>
      <p class="fatal-message">{{ systemStatus.fatalError }}</p>
      <button type="button" class="btn btn-primary" @click="reloadPage">重新加载</button>
    </section>
    <RouterView v-else v-slot="{ Component, route: currentRoute }">
      <Transition name="page" mode="out-in">
        <component :is="Component" :key="currentRoute.path" />
      </Transition>
    </RouterView>
  </main>

  <ThemeToggle v-if="isLogin" class="login-theme-toggle" />

  <footer v-if="!isLogin" class="site-footer">
    语笺 LinguaNote · {{ new Date().getFullYear() }} · 数据来源：ECDICT（MIT）· JMdict（CC BY-SA 4.0）· 自建种子 · 音标：<a href="/licenses/ipa-dict.txt" target="_blank" rel="noreferrer">ipa-dict</a>（en_US MIT / en_UK GPL-3.0）<br />
    日语部分词条释义来自 JMdict 英文释义，中文释义持续补充
  </footer>

  <nav v-if="!isLogin" class="tabbar" aria-label="移动端主导航">
    <RouterLink to="/" active-class="nav-auto" :class="{ 'router-link-active': navActive === 'search' }">
      <BaseIcon name="book" :size="21" />
      <span>查词</span>
    </RouterLink>
    <RouterLink to="/review" active-class="nav-auto" :class="{ 'router-link-active': navActive === 'review' }">
      <BaseIcon name="review" :size="21" />
      <span>复习</span>
    </RouterLink>
    <RouterLink to="/wordbook" active-class="nav-auto" :class="{ 'router-link-active': navActive === 'wordbook' }">
      <BaseIcon name="bookmark" :size="21" />
      <span>生词本</span>
    </RouterLink>
    <RouterLink to="/practice" active-class="nav-auto" :class="{ 'router-link-active': navActive === 'practice' }">
      <BaseIcon name="practice" :size="21" />
      <span>练习</span>
    </RouterLink>
    <button
      type="button"
      :class="{ active: moreOpen || moreActive }"
      aria-haspopup="dialog"
      :aria-expanded="moreOpen"
      @click="toggleMore"
    >
      <BaseIcon name="more" :size="21" />
      <span>更多</span>
    </button>
  </nav>

  <Transition name="sheet">
    <div v-if="moreOpen" class="more-overlay" @click.self="closeMore">
      <section
        ref="moreSheet"
        class="more-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="更多功能"
        tabindex="-1"
      >
        <div class="more-head">
          <span class="eyebrow">更多功能</span>
          <button type="button" class="more-close" aria-label="关闭更多菜单" @click="closeMore">
            <BaseIcon name="back" :size="16" />
          </button>
        </div>
        <div class="more-list">
          <RouterLink v-for="item in moreItems" :key="item.to" :to="item.to" class="more-item">
            <span class="more-icon"><BaseIcon :name="item.icon" :size="20" /></span>
            <span class="more-text">
              <b>{{ item.title }}</b>
              <small>{{ item.desc }}</small>
            </span>
            <BaseIcon name="back" :size="15" class="more-arrow" />
          </RouterLink>
        </div>
        <button type="button" class="more-logout" @click="logout">退出登录</button>
      </section>
    </div>
  </Transition>

  <AppToast />
  <AppConfirm />
</template>

<style scoped>
.quota-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px 14px;
  padding: 9px 24px;
  background: var(--amber-soft);
  border-bottom: 1px solid var(--warning-line);
  color: var(--amber-ink);
  font-size: 12.5px;
  text-align: center;
}

.login-theme-toggle {
  position: fixed;
  top: 20px;
  right: 20px;
  z-index: 60;
}

.train-wrap {
  position: relative;
}

.train-trigger {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: none;
  color: var(--ink-soft);
  font-family: inherit;
  font-size: 13px;
  cursor: pointer;
  transition:
    background var(--dur-fast) var(--ease-standard),
    color var(--dur-fast) var(--ease-standard);
}

.train-trigger:hover,
.train-trigger.active,
.train-trigger.open {
  background: var(--surface-2);
  color: var(--jade-deep);
}

.train-chevron {
  transform: rotate(-90deg);
  transition: transform var(--dur-fast) var(--ease-standard);
}

.train-trigger.open .train-chevron {
  transform: rotate(90deg);
}

.train-menu {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  z-index: 45;
  width: min(460px, calc(100vw - 32px));
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--shadow);
}

.train-item {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding: 9px 10px;
  border-radius: 10px;
  color: var(--ink);
  text-decoration: none;
  transition: background var(--dur-fast) var(--ease-standard);
}

.train-item:hover,
.train-item:focus-visible {
  background: var(--surface-2);
}

.train-item.active {
  background: var(--jade-soft);
}

.train-icon {
  width: 30px;
  height: 30px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface-2);
  color: var(--jade);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.train-item.active .train-icon {
  background: var(--surface);
  border-color: var(--jade-line);
}

.train-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.train-text b {
  font-size: 13px;
  font-weight: 600;
}

.train-text small {
  font-size: 11px;
  color: var(--ink-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ai-cta {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding: 0 13px;
  border: 1px solid var(--jade-line);
  border-radius: 999px;
  background: var(--jade-soft);
  color: var(--jade-deep);
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  transition:
    background var(--dur-fast) var(--ease-standard),
    border-color var(--dur-fast) var(--ease-standard),
    color var(--dur-fast) var(--ease-standard);
}

.ai-cta:hover,
.ai-cta.active {
  background: var(--jade);
  border-color: var(--jade);
  color: var(--on-jade);
}

.action-divider {
  width: 1px;
  height: 18px;
  margin: 0 2px;
  background: var(--line);
}

.train-menu-enter-active,
.train-menu-leave-active {
  transition:
    opacity var(--dur-fast) var(--ease-standard),
    transform var(--dur-fast) var(--ease-out);
}

.train-menu-enter-from,
.train-menu-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.99);
}

.quota-sub {
  color: var(--ink-soft);
}

.fatal-panel {
  max-width: 640px;
  margin: 60px auto;
  padding: 36px 32px;
  text-align: center;
}

.fatal-panel h1 {
  font-size: 30px;
  margin: 10px 0 12px;
}

.fatal-message {
  color: var(--ink-soft);
  font-size: 14px;
  line-height: 1.7;
  margin-bottom: 22px;
  overflow-wrap: anywhere;
}

.more-overlay {
  position: fixed;
  inset: 0;
  z-index: 70;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: var(--overlay);
  backdrop-filter: blur(3px);
}

.more-sheet {
  width: min(560px, 100%);
  max-height: 82vh;
  overflow-y: auto;
  background: var(--paper);
  border-top: 1px solid var(--line);
  border-radius: 22px 22px 0 0;
  padding: 18px 18px calc(18px + env(safe-area-inset-bottom));
  box-shadow: var(--sheet-shadow);
}

.more-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 4px 8px;
}

.more-close {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.more-close svg {
  transform: rotate(90deg);
}

.more-list {
  display: flex;
  flex-direction: column;
}

.more-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 10px;
  border-radius: 12px;
  text-decoration: none;
  color: var(--ink);
  transition: background var(--dur-fast) var(--ease-standard), transform var(--dur-fast) var(--ease-standard);
}

.more-item:hover,
.more-item:active {
  background: var(--surface-2);
}

.more-item:active {
  transform: scale(0.99);
}

.more-icon {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--jade);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.more-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  flex: 1;
  min-width: 0;
}

.more-text b {
  font-size: 14.5px;
  font-weight: 600;
}

.more-text small {
  font-size: 12px;
  color: var(--ink-faint);
}

.more-arrow {
  color: var(--ink-faint);
  transform: rotate(180deg);
}

.more-logout {
  width: 100%;
  margin-top: 10px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--danger);
  border-radius: 12px;
  padding: 11px;
  font-size: 14px;
  cursor: pointer;
}

.sheet-enter-active,
.sheet-leave-active {
  transition: opacity var(--dur-base) var(--ease-standard);
}

.sheet-enter-active .more-sheet,
.sheet-leave-active .more-sheet {
  transition: transform var(--dur-page) var(--ease-out);
}

.sheet-enter-from,
.sheet-leave-to {
  opacity: 0;
}

.sheet-enter-from .more-sheet,
.sheet-leave-to .more-sheet {
  transform: translateY(24px);
}
</style>
