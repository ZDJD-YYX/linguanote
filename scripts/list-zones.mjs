import { execSync } from 'node:child_process'

const output = execSync('npx wrangler auth token', { encoding: 'utf8', shell: true })
const token = output
  .split(/\r?\n/)
  .map((line) => line.trim())
  .find((line) => line.length > 60)
if (!token) throw new Error('unable to read wrangler token')

const response = await fetch('https://api.cloudflare.com/client/v4/zones?per_page=50', {
  headers: { Authorization: `Bearer ${token}` }
})
const data = await response.json()
if (!data.success) {
  console.log({ status: response.status, errors: data.errors })
  process.exit(0)
}
console.log(
  data.result.map((zone) => ({
    id: zone.id,
    name: zone.name,
    status: zone.status,
    account: zone.account?.name
  }))
)
