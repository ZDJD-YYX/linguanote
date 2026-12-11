import { loadLocalEnv } from './load-env.js'
import type { Db } from './db.js'
import type { D1DatabaseLike, D1PreparedStatementLike } from './d1Db.js'

loadLocalEnv()

const { DatabaseSync } = await import('node:sqlite')
const { serve } = await import('@hono/node-server')
const { createApp } = await import('./app.js')
const { createD1Db } = await import('./d1Db.js')

class NodeStatement implements D1PreparedStatementLike {
  constructor(
    private readonly db: InstanceType<typeof DatabaseSync>,
    private readonly sql: string,
    private readonly params: unknown[] = []
  ) {}

  bind(...values: unknown[]): D1PreparedStatementLike {
    return new NodeStatement(this.db, this.sql, values)
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
    const rows = this.db.prepare(this.sql).all(...(this.params as never[])) as T[]
    return { results: rows }
  }

  async first<T = Record<string, unknown>>(): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...(this.params as never[])) as T | undefined
    return row ?? null
  }

  async run(): Promise<{
    success: boolean
    meta?: { last_row_id?: number; changes?: number }
  }> {
    const result = this.db.prepare(this.sql).run(...(this.params as never[]))
    return {
      success: true,
      meta: {
        last_row_id: Number(result.lastInsertRowid ?? 0),
        changes: Number(result.changes ?? 0)
      }
    }
  }
}

class NodeD1 implements D1DatabaseLike {
  constructor(private readonly db: InstanceType<typeof DatabaseSync>) {}

  prepare(sql: string): D1PreparedStatementLike {
    return new NodeStatement(this.db, sql)
  }

  async batch(statements: D1PreparedStatementLike[]): Promise<unknown[]> {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const results: unknown[] = []
      for (const statement of statements) results.push(await statement.run())
      this.db.exec('COMMIT')
      return results
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
}

const path = process.env.LINGUANOTE_DB ?? 'data/linguanote.db'
const database = new DatabaseSync(path)
const db = createD1Db(new NodeD1(database)) as unknown as Db
const app = createApp(db)

const server = serve({ fetch: app.fetch, port: 8789 }, (info) => {
  console.log(`LinguaNote D1-shim API on http://127.0.0.1:${info.port}`)
  console.log(`database: ${path}`)
})

function shutdown() {
  server.close(() => {
    database.close()
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
