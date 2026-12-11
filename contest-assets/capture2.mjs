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
  const health = await fetch('http://127.0.0.1:8788/api/health').catch(() => null)
  if (!health?.ok) throw new Error('local API not ready')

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
  const navWait = async (ms = 1800) => {
    for (let i = 0; i < 120; i++) {
      if (await evaluate('document.readyState') === 'complete') break
      await sleep(100)
    }
    await sleep(ms)
  }
  const shot = async (name) => {
    let viewH = 900
    const m = await send('Page.getLayoutMetrics', {}, S)
    viewH = Math.min(4300, Math.ceil(m.cssContentSize.height))
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: viewH, deviceScaleFactor: 1, mobile: false }, S)
    await sleep(500)
    const png = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, S)
    await fs.writeFile(`${OUT}/${name}.png`, Buffer.from(png.data, 'base64'))
    console.log(`OK ${name} h=${viewH}`)
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, S)
  }

  await send('Page.navigate', { url: `${BASE}/login` }, S)
  await navWait(800)
  await evaluate(`localStorage.setItem('linguanote.theme','light')`)
  const login = await evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:'lingua-note'})}).then(r=>r.status)`, true)
  if (login !== 200) throw new Error('login failed: ' + login)

  // AI 讲解
  await send('Page.navigate', { url: `${BASE}/word/1` }, S)
  await navWait(1500)
  const clickAi = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'AI 讲解'); if (!b) return 'notfound'; b.click(); return 'clicked' })()`)
  console.log('ai explain:', clickAi)
  for (let i = 0; i < 30; i++) {
    await sleep(1000)
    const done = await evaluate(`(() => { const t = document.querySelector('.ai-panel, .ai-card, [class*="ai"]'); return t ? t.textContent.trim().length : 0 })()`)
    if (i % 3 === 0) console.log('ai text len:', done)
    if (typeof done === 'number' && done > 120) break
    if (i === 29) console.log('ai wait timeout, capture anyway')
  }
  await sleep(1200)
  await shot('13-AI讲解')

  // 复习翻面
  await send('Page.navigate', { url: `${BASE}/review` }, S)
  await navWait(1500)
  const flip = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('点击翻转') || x.textContent.includes('点击卡片')); const card = b || document.querySelector('.review-card, [class*="review"]'); if (card) { card.click(); return 'clicked' } return 'notfound' })()`)
  console.log('flip:', flip)
  await sleep(1000)
  await shot('14-复习翻面')

  ws.close()
} finally {
  chrome.kill()
  await sleep(500)
}
