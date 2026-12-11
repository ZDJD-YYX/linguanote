import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const BASE = process.env.PROD_URL ?? 'https://linguanote.yujian-note.workers.dev'
const credentialText = readFileSync(path.join(ROOT, '.deploy-credentials.txt'), 'utf8')
const password = /登录口令: (.+)/.exec(credentialText)?.[1]?.trim()
if (!password) throw new Error('missing production password')

async function request(pathname, init = {}) {
  const response = await fetch(BASE + pathname, init)
  const contentType = response.headers.get('content-type') ?? ''
  const body = contentType.includes('application/json')
    ? await response.json()
    : (await response.text()).slice(0, 200)
  return { status: response.status, body, headers: response.headers }
}

const health = await request('/api/health')
const root = await request('/')
const manifest = await request('/manifest.webmanifest')
const unauth = await request('/api/search?q=bath')
const login = await request('/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password })
})
const setCookie = login.headers.get('set-cookie') ?? ''
const cookie = setCookie.split(';')[0]
const authHeaders = { Cookie: cookie }
const search = await request('/api/search?q=bath&lang=en', { headers: authHeaders })
const word = await request('/api/words/4', { headers: authHeaders })
const grammar = await request('/api/grammar?lang=ja&limit=2', { headers: authHeaders })
const summary = await request('/api/review/summary', { headers: authHeaders })
const quota = await request('/api/ai/quota', { headers: authHeaders })
const explain = await request('/api/ai/explain', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...authHeaders },
  body: JSON.stringify({ text: 'bath', lang: 'en', mode: 'examples' })
})

console.log(
  JSON.stringify(
    {
      base: BASE,
      health: { status: health.status, db: health.body?.data?.db, words: health.body?.data?.words },
      root: { status: root.status, html: typeof root.body === 'string' && root.body.includes('<div id="app">') },
      manifest: { status: manifest.status, name: manifest.body?.name },
      unauthorized: unauth.status,
      login: { status: login.status, hasCookie: Boolean(cookie) },
      search: {
        status: search.status,
        hits: search.body?.data?.groups?.words?.slice(0, 3).map((item) => item.headword)
      },
      word: { status: word.status, headword: word.body?.data?.headword, in_wordbook: word.body?.data?.in_wordbook },
      grammar: { status: grammar.status, total: grammar.body?.data?.total },
      review: { status: summary.status, total_due: summary.body?.data?.total_due },
      aiQuota: quota.body?.data,
      aiExplain: { status: explain.status, text: explain.body?.data?.text?.slice(0, 80) }
    },
    null,
    2
  )
)
