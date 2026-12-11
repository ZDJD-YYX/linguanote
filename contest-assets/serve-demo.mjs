import http from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'

const ROOT = 'E:/English/dist-demo'
const PROXY_TARGET = 'http://127.0.0.1:8811'
const PORT = Number(process.env.PORT ?? 8812)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.url.startsWith('/functions/v1/app')) {
      const upstream = await fetch(PROXY_TARGET + req.url, {
        method: req.method,
        headers: req.headers,
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : req,
        duplex: 'half'
      })
      res.writeHead(upstream.status, Object.fromEntries(upstream.headers))
      if (upstream.body) {
        const reader = upstream.body.getReader()
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          res.write(value)
        }
      }
      res.end()
      return
    }
    const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    const safe = normalize(pathname).replace(/^([/\\])+/, '')
    let file = join(ROOT, safe || 'index.html')
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(ROOT, 'index.html')
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' })
    createReadStream(file).pipe(res)
  } catch (error) {
    res.statusCode = 500
    res.end(String(error))
  }
})

server.listen(PORT, '127.0.0.1', () => console.log(`demo site: http://127.0.0.1:${PORT}`))
