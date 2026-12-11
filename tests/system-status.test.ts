import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  clearFatal,
  reportApiFailure,
  reportApiSuccess,
  reportFatal,
  systemStatus
} from '../src/composables/useSystemStatus'

describe('systemStatus', () => {
  beforeEach(() => {
    systemStatus.quotaBlocked = false
    systemStatus.quotaMessage = ''
    systemStatus.fatalError = ''
  })

  afterEach(() => {
    clearFatal()
  })

  it('marks the quota banner on a quota error', () => {
    reportApiFailure(50001, '今日数据库读取额度已用完，请于北京时间 08:00 后重试')
    expect(systemStatus.quotaBlocked).toBe(true)
    expect(systemStatus.quotaMessage).toContain('读取额度')
  })

  it('does not clear the banner on health or auth success', () => {
    reportApiFailure(50001, '今日数据库读取额度已用完')
    reportApiSuccess('/api/health')
    reportApiSuccess('/api/auth/me')
    expect(systemStatus.quotaBlocked).toBe(true)
  })

  it('clears the banner after a data request succeeds', () => {
    reportApiFailure(50001, '今日数据库读取额度已用完')
    reportApiSuccess('/api/search')
    expect(systemStatus.quotaBlocked).toBe(false)
  })

  it('stores and clears fatal errors', () => {
    reportFatal('boom')
    expect(systemStatus.fatalError).toBe('boom')
    clearFatal()
    expect(systemStatus.fatalError).toBe('')
  })
})
