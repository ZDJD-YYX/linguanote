import { loadLocalEnv } from './load-env.js'

loadLocalEnv()

const { serve } = await import('@hono/node-server')
const { createApp } = await import('./app.js')
const { createDb } = await import('./db.js')
const { config } = await import('./config.js')

const db = createDb(config.dbPath)
const app = createApp(db)

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`LinguaNote API listening on http://127.0.0.1:${info.port}`)
  console.log(`database: ${config.dbPath}`)
})

function shutdown() {
  server.close(() => {
    db.close()
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
