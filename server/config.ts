const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
const aiBase = (env.AI_API_BASE ?? 'https://api.deepseek.com/v1').replace(/\/+$/, '')

export const config = {
  port: Number(env.PORT ?? 8788),
  dbPath: env.LINGUANOTE_DB ?? 'data/linguanote.db',
  password: env.LINGUANOTE_PASSWORD ?? 'lingua-note',
  publicMode: env.LINGUANOTE_PUBLIC === '1',
  sessionSecret: env.LINGUANOTE_SECRET ?? 'dev-secret-linguanote-2026',
  sessionTtlSeconds: 7 * 24 * 3600,
  secureCookies: env.NODE_ENV === 'production',
  ai: {
    base: aiBase,
    model: env.AI_MODEL ?? 'deepseek-chat',
    key: env.AI_API_KEY ?? '',
    timeoutMs: 30_000
  }
}

export const SESSION_COOKIE = 'linguanote_session'
