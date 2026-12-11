import { execSync } from 'node:child_process'

const ACCOUNT_ID = '6cdfff3e2db0ea40cabd83681424d54d'
const output = execSync('npx wrangler auth token', { encoding: 'utf8', shell: true })
const token = output
  .split(/\r?\n/)
  .map((line) => line.trim())
  .find((line) => line.length > 60)
if (!token) throw new Error('unable to read wrangler token')

const response = await fetch(
  `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/pages/projects/linguanote`,
  { headers: { Authorization: `Bearer ${token}` } }
)
const data = await response.json()
if (!data.success) {
  console.log({ status: response.status, errors: data.errors })
  process.exit(1)
}
const config = data.result.deployment_configs?.production ?? {}
const envVars = config.env_vars ?? {}
console.log({
  compatibilityDate: config.compatibility_date,
  d1: config.d1_databases,
  envVars: Object.fromEntries(
    Object.entries(envVars).map(([key, value]) => [
      key,
      { type: value.type, valueLength: String(value.value ?? '').length }
    ])
  )
})
