// Public demo proxy for the Linguanote Qoder Site.
// Authenticates to the upstream Cloudflare API server-side and transparently
// proxies /api/* so the SPA works without exposing the access password.

const API_ORIGIN = (Deno.env.get('LN_API_ORIGIN') ?? 'https://linguanote.pages.dev').replace(/\/+$/, '')
const SESSION_COOKIE = 'linguanote_session'
const MAX_BODY_BYTES = 6 * 1024 * 1024
const RATE_WINDOW_MS = 60_000
const RATE_LIMIT = 300

let sessionCookie: string | null = null
let loginInFlight: Promise<void> | null = null

const hits = new Map<string, { count: number; resetAt: number }>()

function allow(ip: string): boolean {
  const now = Date.now()
  const entry = hits.get(ip)
  if (!entry || entry.resetAt <= now) {
    if (hits.size > 10_000) {
      for (const [key, value] of hits) if (value.resetAt <= now) hits.delete(key)
    }
    hits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS })
    return true
  }
  entry.count += 1
  return entry.count <= RATE_LIMIT
}

function json(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  })
}

async function login(force = false): Promise<void> {
  const password = Deno.env.get('LN_PASSWORD')
  if (!password) return // upstream runs in public mode; no session needed
  if (sessionCookie && !force) return
  if (!loginInFlight) {
    loginInFlight = (async () => {
      const res = await fetch(`${API_ORIGIN}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password })
      })
      if (!res.ok) {
        await res.body?.cancel()
        throw new Error(`upstream login failed: ${res.status}`)
      }
      const cookies = res.headers.getSetCookie().map((value) => value.split(';')[0])
      const session = cookies.find((value) => value.startsWith(`${SESSION_COOKIE}=`))
      if (!session) throw new Error('upstream login returned no session cookie')
      sessionCookie = session
    })().finally(() => {
      loginInFlight = null
    })
  }
  await loginInFlight
}

async function forward(request: Request, targetPath: string): Promise<Response> {
  const method = request.method.toUpperCase()
  const bodyLess = method === 'GET' || method === 'HEAD'
  let body: ArrayBuffer | undefined
  if (!bodyLess) {
    body = await request.arrayBuffer()
    if (body.byteLength > MAX_BODY_BYTES) return json(413, { code: 41301, message: '请求体过大' })
  }

  const attempt = async (): Promise<Response> => {
    await login()
    const headers = new Headers()
    const contentType = request.headers.get('content-type')
    if (contentType) headers.set('content-type', contentType)
    headers.set('accept', request.headers.get('accept') ?? 'application/json')
    if (sessionCookie) headers.set('cookie', sessionCookie)
    return await fetch(API_ORIGIN + targetPath, {
      method,
      headers,
      body,
      signal: request.signal,
      redirect: 'manual'
    })
  }

  let upstream = await attempt()
  if (upstream.status === 401 && Deno.env.get('LN_PASSWORD')) {
    await upstream.body?.cancel()
    await login(true)
    upstream = await attempt()
  }

  const headers = new Headers()
  for (const name of ['content-type', 'cache-control', 'content-disposition']) {
    const value = upstream.headers.get(name)
    if (value) headers.set(name, value)
  }
  if (!headers.has('cache-control')) headers.set('cache-control', 'no-store')
  return new Response(upstream.body, { status: upstream.status, headers })
}

function resolvePath(url: URL): string {
  return url.pathname.replace(/^\/(?:functions\/v1\/)?app(?:-d[0-9a-f]{32})?(?=\/|$)/, '') || '/'
}

Deno.serve(async (request: Request): Promise<Response> => {
  const url = new URL(request.url)
  const path = resolvePath(url)

  if (path === '/') {
    return json(200, { code: 0, message: 'ok', data: { service: 'linguanote demo proxy' } })
  }
  if (!path.startsWith('/api/')) {
    return json(404, { code: 40401, message: 'Not Found' })
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
  if (!allow(ip)) return json(429, { code: 42901, message: '请求过于频繁，请稍后再试' })

  // The demo session is owner-level and server-managed; skip the password flow.
  if (path === '/api/auth/login' && request.method === 'POST') {
    return json(200, { code: 0, message: 'ok', data: { expires_in: 604800 } })
  }

  try {
    return await forward(request, path + url.search)
  } catch (error) {
    console.error('[proxy]', error instanceof Error ? error.message : String(error))
    return json(502, { code: 50201, message: '上游服务暂不可用，请稍后重试' })
  }
})
