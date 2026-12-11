import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9223
const BASE = 'http://localhost:5173'
const OUT = 'E:/English/contest-assets/screenshots'
const PROFILE = process.env.TEMP.replaceAll('\\', '/') + '/ln-shot-profile'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--headless=new', '--disable-gpu', '--hide-scrollbars',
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

  await send('Page.navigate', { url: `${BASE}/login` }, S)
  await sleep(1500)
  await evaluate(`localStorage.setItem('linguanote.theme','light')`)
  await evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:'lingua-note'})}).then(r=>r.status)`, true)

  await send('Page.navigate', { url: `${BASE}/review` }, S)
  await sleep(2500)

  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 }, S)
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 }, S)
  await sleep(1200)

  const m = await send('Page.getLayoutMetrics', {}, S)
  const viewH = Math.min(4300, Math.ceil(m.cssContentSize.height))
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: viewH, deviceScaleFactor: 1, mobile: false }, S)
  await sleep(500)
  const png = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, S)
  await fs.writeFile(`${OUT}/14-复习翻面.png`, Buffer.from(png.data, 'base64'))
  console.log('OK 14-复习翻面 h=' + viewH)

  ws.close()
} finally {
  chrome.kill()
  await sleep(500)
}
