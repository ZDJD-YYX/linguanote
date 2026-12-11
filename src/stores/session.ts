import { defineStore } from 'pinia'
import { ApiError, api } from '@/api'

export const useSessionStore = defineStore('session', {
  state: () => ({
    authenticated: false,
    checked: false
  }),
  actions: {
    async ensure() {
      if (this.checked) return
      try {
        await api.me()
        this.authenticated = true
        this.checked = true
      } catch (err) {
        this.authenticated = false
        // 网络失败不能当成“未登录”永久缓存，否则弱网恢复后仍会卡在登录页。
        if (err instanceof ApiError && err.status === 401) this.checked = true
      }
    },
    async login(password: string) {
      await api.login(password)
      this.authenticated = true
      this.checked = true
    },
    async logout() {
      await api.logout().catch(() => undefined)
      this.authenticated = false
      this.checked = true
    },
    expire() {
      this.authenticated = false
      this.checked = true
    }
  }
})
