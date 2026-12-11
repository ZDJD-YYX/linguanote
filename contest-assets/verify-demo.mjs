import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9224
const PROFILE = process.env.TEMP.replaceAll('\\', '/') + '/ln-verify-profile'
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
    if (r.exceptionDetails) return 'EXCEPTION: ' + JSON.stringify(r.exceptionDetails).slice(0, 300)
    return r.result?.value
  }

  await send('Page.navigate', { url: 'http://127.0.0.1:8812/' }, S)
  await sleep(3500)
  console.log('home path:', await evaluate('location.pathname'))
  console.log('home text:', String(await evaluate("document.body.innerText.slice(0,180)")).replaceAll('\n', ' | '))
  console.log('health:', await evaluate("fetch('/functions/v1/app/api/health').then(r=>r.text()).then(t=>t.slice(0,140))", true))
  console.log('me:', await evaluate("fetch('/functions/v1/app/api/auth/me').then(r=>r.status + ' ' + 'auth-ok')", true))

  await send('Page.navigate', { url: 'http://127.0.0.1:8812/?q=serendipity' }, S)
  await sleep(3000)
  console.log('search hit:', String(await evaluate("document.body.innerText.includes('serendipity') && document.body.innerText.includes('意外发现')")))

  const png = await send('Page.captureScreenshot', { format: 'png' }, S)
  await fs.writeFile('E:/English/contest-assets/tmp-demo-sanity.png', Buffer.from(png.data, 'base64'))
  console.log('screenshot saved')

  ws.close()
} finally {
  chrome.kill()
  await sleep(400)
}
