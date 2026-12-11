import { createApp } from '../server/app.js'
import type { Db } from '../server/db.js'
import { createD1Db, type D1DatabaseLike } from '../server/d1Db.js'

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
  DB: D1DatabaseLike
  ADMIN_PASSWORD_HASH?: string
  LINGUANOTE_PASSWORD?: string
  LINGUANOTE_PUBLIC?: string
  JWT_SECRET?: string
  AI_API_BASE?: string
  AI_MODEL?: string
  AI_API_KEY?: string
}

interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void
  passThroughOnException(): void
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContextLike): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/')) {
      const db = createD1Db(env.DB) as unknown as Db
      const app = createApp(db, {
        password: env.ADMIN_PASSWORD_HASH ?? env.LINGUANOTE_PASSWORD ?? '',
        publicMode: env.LINGUANOTE_PUBLIC === '1',
        sessionSecret: env.JWT_SECRET ?? '',
        secureCookies: true,
        ai: {
          base: env.AI_API_BASE,
          model: env.AI_MODEL,
          key: env.AI_API_KEY
        }
      })
      return app.fetch(request, env, ctx)
    }
    return env.ASSETS.fetch(request)
  }
}
