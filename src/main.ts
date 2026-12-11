import { createApp } from 'vue'
import { createPinia } from 'pinia'
import '@/styles/tokens.css'
import '@/styles/base.css'
import App from './App.vue'
import router from './router'
import { reportFatal } from '@/composables/useSystemStatus'
import { initTheme } from '@/composables/useTheme'
import { reveal } from '@/directives/reveal'

initTheme()

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.directive('reveal', reveal)
app.config.errorHandler = (error) => {
  console.error('[app-error]', error)
  reportFatal(error instanceof Error ? error.message : String(error))
}
app.mount('#app')

if ('serviceWorker' in navigator && import.meta.env.PROD && !import.meta.env.VITE_API_BASE) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  })
}
