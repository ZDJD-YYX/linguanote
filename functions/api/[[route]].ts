import { createApp } from '../../server/app.js'
import type { Db } from '../../server/db.js'
import { createD1Db, type D1DatabaseLike } from '../../server/d1Db.js'

interface PagesEnv {
  DB: D1DatabaseLike
  ADMIN_PASSWORD_HASH?: string
  LINGUANOTE_PASSWORD?: string
  LINGUANOTE_PUBLIC?: string
  JWT_SECRET?: string
  AI_API_BASE?: string
  AI_MODEL?: string
  AI_API_KEY?: string
}

interface PagesContext {
  request: Request
  env: PagesEnv
  next: () => Promise<Response>
  waitUntil: (promise: Promise<unknown>) => void
  passThroughOnException: () => void
}

export const onRequest = async (context: PagesContext): Promise<Response> => {
  const db = createD1Db(context.env.DB) as unknown as Db
  const app = createApp(db, {
    password: context.env.ADMIN_PASSWORD_HASH ?? context.env.LINGUANOTE_PASSWORD ?? '',
    publicMode: context.env.LINGUANOTE_PUBLIC === '1',
    sessionSecret: context.env.JWT_SECRET ?? '',
    secureCookies: true,
    ai: {
      base: context.env.AI_API_BASE,
      model: context.env.AI_MODEL,
      key: context.env.AI_API_KEY
    }
  })
  return app.fetch(context.request, context.env, context)
}
