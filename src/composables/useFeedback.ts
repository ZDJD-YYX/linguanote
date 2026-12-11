import { reactive, readonly } from 'vue'

export type ToastKind = 'success' | 'warning' | 'error' | 'info'

export interface ToastItem {
  id: number
  kind: ToastKind
  message: string
}

const TOAST_DURATION: Record<ToastKind, number> = {
  success: 2200,
  info: 2400,
  warning: 2800,
  error: 3600
}

const MAX_VISIBLE = 3

const toastState = reactive<{ items: ToastItem[] }>({ items: [] })
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>()
let toastSeq = 0

function dismissToast(id: number): void {
  const timer = toastTimers.get(id)
  if (timer) {
    clearTimeout(timer)
    toastTimers.delete(id)
  }
  const index = toastState.items.findIndex((item) => item.id === id)
  if (index >= 0) toastState.items.splice(index, 1)
}

function pushToast(kind: ToastKind, message: string): number {
  const id = ++toastSeq
  toastState.items.push({ id, kind, message })
  while (toastState.items.length > MAX_VISIBLE) {
    dismissToast(toastState.items[0].id)
  }
  toastTimers.set(
    id,
    setTimeout(() => dismissToast(id), TOAST_DURATION[kind])
  )
  return id
}

export const toasts = readonly(toastState)

export const toast = {
  success: (message: string) => pushToast('success', message),
  info: (message: string) => pushToast('info', message),
  warning: (message: string) => pushToast('warning', message),
  error: (message: string) => pushToast('error', message),
  dismiss: dismissToast
}

export interface ConfirmOptions {
  title?: string
  message: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
}

export interface ConfirmState {
  open: boolean
  title: string
  message: string
  confirmText: string
  cancelText: string
  danger: boolean
}

const confirmState = reactive<ConfirmState>({
  open: false,
  title: '',
  message: '',
  confirmText: '确认',
  cancelText: '取消',
  danger: false
})

let confirmResolver: ((value: boolean) => void) | null = null

export const confirmStateReadonly = readonly(confirmState)

export function confirmDialog(options: ConfirmOptions | string): Promise<boolean> {
  if (confirmResolver) confirmResolver(false)
  const normalized = typeof options === 'string' ? { message: options } : options
  Object.assign(confirmState, {
    open: true,
    title: normalized.title ?? '确认操作',
    message: normalized.message,
    confirmText: normalized.confirmText ?? '确认',
    cancelText: normalized.cancelText ?? '取消',
    danger: normalized.danger ?? false
  })
  return new Promise<boolean>((resolve) => {
    confirmResolver = resolve
  })
}

export function settleConfirm(result: boolean): void {
  if (!confirmResolver) return
  const resolve = confirmResolver
  confirmResolver = null
  confirmState.open = false
  resolve(result)
}

export function dismissAllToasts(): void {
  for (const item of [...toastState.items]) dismissToast(item.id)
}
