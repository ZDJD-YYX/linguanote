import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const ACCOUNT_ID = '6cdfff3e2db0ea40cabd83681424d54d'
const PROJECT = 'linguanote'
const D1_ID = '1b2f1780-60ef-4287-89c6-47297277a184'

const output = execSync('npx wrangler auth token', { encoding: 'utf8', shell: true })
const token = output
  .split(/\r?\n/)
  .map((line) => line.trim())
  .find((line) => line.length > 60)
if (!token) throw new Error('unable to read wrangler token')

const secrets = JSON.parse(readFileSync(path.join(ROOT, '.cf-secrets.json'), 'utf8'))

const body = {
  deployment_configs: {
    production: {
      compatibility_date: '2026-11-16',
      d1_databases: {
        DB: { id: D1_ID }
      },
      env_vars: {
        ADMIN_PASSWORD_HASH: { type: 'secret_text', value: secrets.ADMIN_PASSWORD_HASH },
        JWT_SECRET: { type: 'secret_text', value: secrets.JWT_SECRET },
        AI_API_KEY: { type: 'secret_text', value: secrets.AI_API_KEY },
        AI_API_BASE: { type: 'plain_text', value: 'https://api.deepseek.com/v1' },
        AI_MODEL: { type: 'plain_text', value: 'deepseek-chat' }
      }
    }
  }
}

const response = await fetch(
  `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/pages/projects/${PROJECT}`,
  {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  }
)
const data = await response.json()
if (!data.success) {
  console.error({ status: response.status, errors: data.errors })
  process.exit(1)
}
const production = data.result?.deployment_configs?.production ?? {}
console.log({
  status: response.status,
  project: data.result?.name,
  d1Bindings: Object.keys(production.d1_databases ?? {}),
  envVarNames: Object.keys(production.env_vars ?? {})
})
