import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const envText = readFileSync(path.join(ROOT, '.env.local'), 'utf8')
const env = new Map(
  envText
    .split(/\r?\n/)
    .map((line) => /^([A-Z0-9_]+)=(.*)$/.exec(line.trim()))
    .filter((match) => Boolean(match))
    .map((match) => [match[1], match[2]])
)
const aiKey = env.get('AI_API_KEY')
if (!aiKey) throw new Error('AI_API_KEY missing in .env.local')

const base64url = (buffer) =>
  buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')

const password = 'Ln-' + base64url(randomBytes(12))
const salt = randomBytes(16)
// Cloudflare Workers WebCrypto caps PBKDF2 at 100000 iterations.
const hash = pbkdf2Sync(password, salt, 100000, 32, 'sha256')
const passwordHash = `pbkdf2$100000$${base64url(salt)}$${base64url(hash)}`
const jwtSecret = base64url(randomBytes(32))

writeFileSync(
  path.join(ROOT, '.cf-secrets.json'),
  JSON.stringify(
    {
      ADMIN_PASSWORD_HASH: passwordHash,
      JWT_SECRET: jwtSecret,
      AI_API_KEY: aiKey
    },
    null,
    2
  ),
  'utf8'
)

writeFileSync(
  path.join(ROOT, '.deploy-credentials.txt'),
  [
    '语笺 LinguaNote 生产凭据',
    '生成时间: ' + new Date().toISOString(),
    '登录口令: ' + password,
    '说明: 口令只保存在本文件；Cloudflare 仅保存 PBKDF2 哈希。',
    '修改口令需重新生成哈希并更新 Worker Secret。',
    ''
  ].join('\n'),
  'utf8'
)

console.log('generated .cf-secrets.json and .deploy-credentials.txt (values not printed)')
