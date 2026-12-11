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
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--force-device-scale-factor=1',
  '--window-size=1440,900',
  `--user-data-dir=${PROFILE}`,
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank'
], { stdio: 'ignore' })

try {
  const health = await fetch('http://127.0.0.1:8788/api/health').catch(() => null)
  if (!health?.ok) throw new Error('local API not ready, start `npm run dev` first')

  let version = null
  for (let i = 0; i < 60; i++) {
    try {
      version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()
      break
    } catch { await sleep(250) }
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

  const shot = async (name, url, opts = {}) => {
    try {
      await send('Page.navigate', { url }, S)
      await navWait(opts.wait ?? 1800)
      const here = await evaluate('location.pathname')
      if (String(here).startsWith('/login')) console.log(`WARN ${name}: redirected to login`)
      if (opts.action) {
        await evaluate(opts.action, true)
        await sleep(opts.actionWait ?? 1500)
      }
      let viewH = 900
      const fp = opts.fullPage !== false
      if (fp) {
        const m = await send('Page.getLayoutMetrics', {}, S)
        viewH = Math.min(4300, Math.ceil(m.cssContentSize.height))
        await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: viewH, deviceScaleFactor: 1, mobile: false }, S)
        await sleep(500)
      }
      const png = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, S)
      await fs.writeFile(`${OUT}/${name}.png`, Buffer.from(png.data, 'base64'))
      console.log(`OK ${name} h=${viewH}`)
      if (fp) await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, S)
    } catch (e) {
      console.log(`FAIL ${name}: ${e.message}`)
    }
  }

  await send('Page.navigate', { url: `${BASE}/login` }, S)
  await navWait(800)
  await evaluate(`localStorage.setItem('linguanote.theme','light')`)
  const login = await evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:'lingua-note'})}).then(r=>r.status)`, true)
  console.log('login status', login)
  if (login !== 200) throw new Error('login failed with status ' + login)

  await shot('01-首页', `${BASE}/`)
  await shot('02-搜索列表-serendipity', `${BASE}/?q=serendipity`)
  await shot('03-词条-serendipity', `${BASE}/word/1`)
  await shot('04-日语词条-食べる', `${BASE}/word/9`)
  await shot('05-语法库', `${BASE}/grammar`, { wait: 2000 })
  await shot('06-背单词', `${BASE}/memorize`, { wait: 2200 })
  await shot('07-复习', `${BASE}/review`, { wait: 2200 })
  await shot('08-练习', `${BASE}/practice`, { wait: 2200 })
  await shot('09-AI对话', `${BASE}/ai`, { wait: 2000 })
  await shot('10-精读', `${BASE}/reader`, { wait: 2000 })
  await shot('11-统计', `${BASE}/stats`, { wait: 2600 })
  await shot('12-生词本', `${BASE}/wordbook`, { wait: 2000 })

  ws.close()
} finally {
  chrome.kill()
  await sleep(500)
}
