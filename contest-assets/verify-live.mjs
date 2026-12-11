import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9225
const PROFILE = process.env.TEMP.replaceAll('\\', '/') + '/ln-live-profile'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, '--headless=new', '--disable-gpu', '--hide-scrollbars',
  '--force-device-scale-factor=1', '--window-size=1440,900',
  `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', 'about:blank'
], { stdio: 'ignore' })

try {
  let version = null
  for (let i = 0; i < 60; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); break } catch { await sleep(250) }
  }
  if (!version) throw new Error('chrome failed to start')
  const ws = new WebSocket(version.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let idc = 0
  const pending = new Map()
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result)
    }
  }
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const id = ++idc
    pending.set(id, { res, rej })
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
  })
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  const { sessionId: S } = await send('Target.attachToTarget', { targetId, flatten: true })
  await send('Page.enable', {}, S)
  await send('Runtime.enable', {}, S)
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, S)
  const evaluate = async (expression, awaitPromise = false) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true }, S)
    return r.result?.value
  }

  const check = async (label, url, shot) => {
    await send('Page.navigate', { url }, S)
    await sleep(4500)
    console.log(`[${label}] path:`, await evaluate('location.pathname'))
    console.log(`[${label}] text:`, String(await evaluate("document.body.innerText.slice(0,140)")).replaceAll('\n', ' | '))
    if (shot) {
      const png = await send('Page.captureScreenshot', { format: 'png' }, S)
      await fs.writeFile(`E:/English/contest-assets/${shot}`, Buffer.from(png.data, 'base64'))
    }
  }

  await check('qoder-zone', 'https://linguanote-9enq2zd9m7e.qoder.zone/', 'tmp-qoder-live-home.png')
  await send('Page.navigate', { url: 'https://linguanote-9enq2zd9m7e.qoder.zone/?q=serendipity' }, S)
  await sleep(4000)
  console.log('[qoder-zone search hit]:', await evaluate("document.body.innerText.includes('serendipity') && document.body.innerText.includes('意外发现')"))

  await check('pages-dev', 'https://linguanote.pages.dev/', 'tmp-pages-live-home.png')
  await send('Page.navigate', { url: 'https://linguanote.pages.dev/?q=serendipity' }, S)
  await sleep(4000)
  console.log('[pages-dev search hit]:', await evaluate("document.body.innerText.includes('serendipity') && document.body.innerText.includes('意外发现')"))

  ws.close()
} finally {
  chrome.kill()
  await sleep(400)
}
