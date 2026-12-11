import { execSync } from 'node:child_process'

const ACCOUNT_ID = '6cdfff3e2db0ea40cabd83681424d54d'
const BASE = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}`

const output = execSync('npx wrangler auth token', { encoding: 'utf8', shell: true })
const token = output
  .split(/\r?\n/)
  .map((line) => line.trim())
  .find((line) => line.length > 60)
if (!token) throw new Error('unable to read wrangler token')

async function request(method, path, body) {
  const response = await fetch(BASE + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  })
  const text = await response.text()
  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    data = { raw: text.slice(0, 200) }
  }
  return { status: response.status, data }
}

const current = await request('GET', '/workers/subdomain')
if (current.data?.success && current.data?.result?.subdomain) {
  console.log('existing subdomain:', current.data.result.subdomain)
  process.exit(0)
}

const candidates = ['yujian', 'yujian-note', 'ufk-linguanote', 'linguanote-app', 'linguanote2026']
for (const candidate of candidates) {
  const result = await request('PUT', '/workers/subdomain', { subdomain: candidate })
  const ok = Boolean(result.data?.success)
  console.log(candidate, result.status, ok, result.data?.errors ?? result.data?.raw ?? '')
  if (ok) {
    console.log('registered subdomain:', candidate)
    process.exit(0)
  }
}
console.error('unable to register workers.dev subdomain')
process.exit(1)
