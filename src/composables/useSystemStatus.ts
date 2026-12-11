import { reactive } from 'vue'

export const systemStatus = reactive({
  quotaBlocked: false,
  quotaMessage: '',
  fatalError: ''
})

const QUOTA_HINTS = ['读取额度', '写入额度', 'daily row read limit', 'daily row write limit', 'daily read limit']

export function reportApiFailure(code: number, message: string): void {
  if (code === 50001 && QUOTA_HINTS.some((hint) => message.includes(hint))) {
    systemStatus.quotaBlocked = true
    systemStatus.quotaMessage = message
  }
}

export function reportApiSuccess(path: string): void {
  if (path.startsWith('/api/health') || path.startsWith('/api/auth/')) return
  if (systemStatus.quotaBlocked) {
    systemStatus.quotaBlocked = false
    systemStatus.quotaMessage = ''
  }
}

export function reportFatal(message: string): void {
  systemStatus.fatalError = message
}

export function clearFatal(): void {
  systemStatus.fatalError = ''
}
