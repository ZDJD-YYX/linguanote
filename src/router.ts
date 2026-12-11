import { createRouter, createWebHistory } from 'vue-router'
import { useSessionStore } from '@/stores/session'

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior(_to, _from, savedPosition) {
    return savedPosition ?? { top: 0 }
  },
  routes: [
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue'), meta: { public: true } },
    { path: '/', name: 'search', component: () => import('@/views/SearchView.vue') },
    { path: '/search', name: 'quick-search', component: () => import('@/views/SearchView.vue') },
    { path: '/word/:id', name: 'word', component: () => import('@/views/WordView.vue'), props: true },
    { path: '/grammar', name: 'grammar', component: () => import('@/views/GrammarView.vue') },
    { path: '/memorize', name: 'memorize', component: () => import('@/views/MemorizeView.vue') },
    { path: '/wordbook', name: 'wordbook', component: () => import('@/views/WordbookView.vue') },
    { path: '/reader', name: 'reader', component: () => import('@/views/ReaderView.vue') },
    { path: '/practice', name: 'practice', component: () => import('@/views/PracticeView.vue') },
    { path: '/duel', name: 'duel', component: () => import('@/views/DuelView.vue') },
    { path: '/drama', name: 'drama', component: () => import('@/views/DramaView.vue') },
    { path: '/output', name: 'output', component: () => import('@/views/OutputView.vue') },
    { path: '/timeline', name: 'timeline', component: () => import('@/views/TimelineView.vue') },
    { path: '/penpal', name: 'penpal', component: () => import('@/views/PenpalView.vue') },
    { path: '/ai', name: 'ai', component: () => import('@/views/AiChatView.vue') },
    { path: '/scenario', name: 'scenario', component: () => import('@/views/ScenarioView.vue') },
    { path: '/shadowing', name: 'shadowing', component: () => import('@/views/ShadowingView.vue') },
    { path: '/review', name: 'review', component: () => import('@/views/ReviewView.vue') },
    { path: '/radar', name: 'radar', component: () => import('@/views/RadarView.vue') },
    { path: '/insights', name: 'insights', component: () => import('@/views/InsightsView.vue') },
    { path: '/stats', name: 'stats', component: () => import('@/views/StatsView.vue') },
    { path: '/settings', name: 'settings', component: () => import('@/views/SettingsView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ]
})

router.beforeEach(async (to) => {
  const session = useSessionStore()
  if (to.meta.public) {
    if (to.name === 'login' && session.checked && session.authenticated) return '/'
    return true
  }
  await session.ensure()
  if (!session.authenticated) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  return true
})

export default router
