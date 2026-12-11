import http from 'node:http'
import { Readable } from 'node:stream'

const port = Number(process.env.PORT ?? 8811)

globalThis.Deno = {
  env: { get: (key) => process.env[key] },
  serve: (handler) => {
    const server = http.createServer(async (req, res) => {
      try {
        const headers = new Headers()
        for (const [key, value] of Object.entries(req.headers)) {
          if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value)
        }
        const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Readable.toWeb(req)
        const request = new Request(`http://127.0.0.1:${port}${req.url}`, {
          method: req.method,
          headers,
          body,
          ...(body ? { duplex: 'half' } : {})
        })
        const response = await handler(request)
        res.writeHead(response.status, Object.fromEntries(response.headers))
        if (response.body) {
          const reader = response.body.getReader()
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            res.write(value)
          }
        }
        res.end()
      } catch (error) {
        res.statusCode = 500
        res.end('local shim error: ' + (error instanceof Error ? error.message : String(error)))
      }
    })
    server.listen(port, '127.0.0.1', () => console.log(`local proxy: http://127.0.0.1:${port}`))
    return server
  }
}

await import('../sites-functions/index.ts')
