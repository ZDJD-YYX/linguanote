const encoder = new TextEncoder()
const LOCK_MS = 15 * 60 * 1000
const MAX_FAILURES = 5

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000)
}

function bytesToBase64url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64urlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i]
  return diff === 0
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
}

export async function createSessionToken(secret: string, ttlSeconds: number): Promise<string> {
  const payload = bytesToBase64url(
    encoder.encode(JSON.stringify({ exp: nowSeconds() + ttlSeconds }))
  )
  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(payload))
  )
  return `${payload}.${bytesToBase64url(signature)}`
}

export async function verifySessionToken(token: string, secret: string): Promise<boolean> {
  const parts = token.split('.')
  if (parts.length !== 2) return false
  const [payload, signature] = parts
  try {
    const expected = new Uint8Array(
      await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(payload))
    )
    if (!constantTimeEqual(expected, base64urlToBytes(signature))) return false
    const data = JSON.parse(new TextDecoder().decode(base64urlToBytes(payload))) as {
      exp?: unknown
    }
    return typeof data.exp === 'number' && data.exp > nowSeconds()
  } catch {
    return false
  }
}

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
}

async function pbkdf2(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits'
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256
  )
  return new Uint8Array(bits)
}

export async function verifyPassword(input: string, expected: string): Promise<boolean> {
  if (expected.startsWith('pbkdf2$')) {
    const [, iterationsRaw, saltRaw, hashRaw] = expected.split('$')
    const iterations = Number(iterationsRaw)
    if (!Number.isFinite(iterations) || !saltRaw || !hashRaw) return false
    try {
      const derived = await pbkdf2(input, base64urlToBytes(saltRaw), iterations)
      return constantTimeEqual(derived, base64urlToBytes(hashRaw))
    } catch {
      return false
    }
  }
  const [left, right] = await Promise.all([sha256(input), sha256(expected)])
  return constantTimeEqual(left, right)
}

interface AttemptEntry {
  failures: number
  lastFailureAt: number
}

export class LoginLimiter {
  private entries = new Map<string, AttemptEntry>()

  check(key: string): { locked: boolean; until?: string } {
    const entry = this.entries.get(key)
    if (!entry) return { locked: false }
    const until = entry.lastFailureAt + LOCK_MS
    if (entry.failures >= MAX_FAILURES && Date.now() < until) {
      return { locked: true, until: new Date(until).toISOString() }
    }
    if (Date.now() >= until) this.entries.delete(key)
    return { locked: false }
  }

  fail(key: string): void {
    const entry = this.entries.get(key) ?? { failures: 0, lastFailureAt: 0 }
    entry.failures += 1
    entry.lastFailureAt = Date.now()
    this.entries.set(key, entry)
  }

  reset(key: string): void {
    this.entries.delete(key)
  }
}
