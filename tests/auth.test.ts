import { afterEach, describe, expect, it, vi } from 'vitest'
import { LoginLimiter, createSessionToken, verifyPassword, verifySessionToken } from '../server/auth'

const secret = 'test-secret'

describe('session token', () => {
  it('accepts a valid token', async () => {
    const token = await createSessionToken(secret, 60)
    expect(await verifySessionToken(token, secret)).toBe(true)
  })

  it('rejects a tampered token', async () => {
    const token = await createSessionToken(secret, 60)
    expect(await verifySessionToken(token + 'x', secret)).toBe(false)
  })

  it('rejects a token signed with another secret', async () => {
    const token = await createSessionToken('other-secret', 60)
    expect(await verifySessionToken(token, secret)).toBe(false)
  })

  it('rejects an expired token', async () => {
    const token = await createSessionToken(secret, -1)
    expect(await verifySessionToken(token, secret)).toBe(false)
  })
})

describe('verifyPassword', () => {
  it('accepts the exact password', async () => {
    expect(await verifyPassword('lingua-note', 'lingua-note')).toBe(true)
  })

  it('rejects a different password', async () => {
    expect(await verifyPassword('lingua-note-2', 'lingua-note')).toBe(false)
  })

  it('supports pbkdf2 hash format', async () => {
    const salt = new Uint8Array(16).fill(7)
    const hash = new Uint8Array(32).fill(9)
    const encode = (bytes: Uint8Array) =>
      btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
    const encoded = `pbkdf2$1000$${encode(salt)}$${encode(hash)}`
    expect(await verifyPassword('anything', encoded)).toBe(false)
  })
})

describe('LoginLimiter', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('locks after five failures and resets after the window', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-16T10:00:00Z'))
    const limiter = new LoginLimiter()
    for (let i = 0; i < 5; i++) limiter.fail('local')
    expect(limiter.check('local').locked).toBe(true)

    vi.setSystemTime(new Date('2026-11-16T10:16:00Z'))
    expect(limiter.check('local').locked).toBe(false)
  })

  it('clears failures after a successful login', () => {
    const limiter = new LoginLimiter()
    for (let i = 0; i < 4; i++) limiter.fail('local')
    limiter.reset('local')
    for (let i = 0; i < 4; i++) limiter.fail('local')
    expect(limiter.check('local').locked).toBe(false)
  })
})
