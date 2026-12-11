import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  confirmDialog,
  confirmStateReadonly,
  dismissAllToasts,
  settleConfirm,
  toast,
  toasts
} from '../src/composables/useFeedback'

describe('toast', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    dismissAllToasts()
  })

  afterEach(() => {
    dismissAllToasts()
    vi.useRealTimers()
  })

  it('pushes a toast and auto-dismisses after its duration', () => {
    toast.success('已保存')
    expect(toasts.items).toHaveLength(1)
    expect(toasts.items[0]).toMatchObject({ kind: 'success', message: '已保存' })
    vi.advanceTimersByTime(2199)
    expect(toasts.items).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(toasts.items).toHaveLength(0)
  })

  it('keeps at most three visible toasts', () => {
    toast.info('一')
    toast.info('二')
    toast.warning('三')
    toast.error('四')
    expect(toasts.items.map((item) => item.message)).toEqual(['二', '三', '四'])
  })

  it('supports manual dismissal', () => {
    const id = toast.error('失败')
    toast.dismiss(id)
    expect(toasts.items).toHaveLength(0)
  })
})

describe('confirmDialog', () => {
  beforeEach(() => {
    settleConfirm(false)
  })

  it('resolves true on confirm and closes', async () => {
    const pending = confirmDialog({ message: '删除？', danger: true })
    expect(confirmStateReadonly.open).toBe(true)
    expect(confirmStateReadonly.danger).toBe(true)
    settleConfirm(true)
    await expect(pending).resolves.toBe(true)
    expect(confirmStateReadonly.open).toBe(false)
  })

  it('resolves the previous dialog false when a new one opens', async () => {
    const first = confirmDialog('第一次')
    const second = confirmDialog('第二次')
    await expect(first).resolves.toBe(false)
    expect(confirmStateReadonly.message).toBe('第二次')
    settleConfirm(false)
    await expect(second).resolves.toBe(false)
  })
})
