import { spawn } from 'node:child_process'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9226
const PROFILE = process.env.TEMP.replaceAll('\\', '/') + '/ln-probe-profile'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, '--headless=new', '--disable-gpu', '--hide-scrollbars',
  `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', 'about:blank'
], { stdio: 'ignore' })

try {
  let version = null
  for (let i = 0; i < 60; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); break } catch { await sleep(250) }
  }
  const ws = new WebSocket(version.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let idc = 0
  const pending = new Map()
  const netLog = []
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.method === 'Network.responseReceived') {
      const { url, status } = msg.params.response
      if (url.includes('/functions/') || url.includes('/api/')) netLog.push(`${status} ${url.slice(0, 140)}`)
    }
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
  await send('Network.enable', {}, S)
  const evaluate = async (expression, awaitPromise = false) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true }, S)
    if (r.exceptionDetails) return 'EXC: ' + JSON.stringify(r.exceptionDetails).slice(0, 300)
    return r.result?.value
  }

  await send('Page.navigate', { url: 'https://linguanote-9enq2zd9m7e.qoder.zone/' }, S)
  await sleep(6000)
  console.log('path:', await evaluate('location.pathname'))
  console.log('--- network during load ---')
  console.log(netLog.join('\n') || '(none)')
  console.log('--- direct fetch me ---')
  console.log(await evaluate("fetch('/functions/v1/app/api/auth/me',{credentials:'same-origin'}).then(async r=>r.status+' '+ (await r.text()).slice(0,120)).catch(e=>'ERR '+e.message)", true))
  console.log('--- direct fetch search ---')
  console.log(await evaluate("fetch('/functions/v1/app/api/search?q=bath&limit=1').then(async r=>r.status+' '+(await r.text()).slice(0,100)).catch(e=>'ERR '+e.message)", true))
  console.log('--- reload and observe ---')
  await send('Page.navigate', { url: 'https://linguanote-9enq2zd9m7e.qoder.zone/' }, S)
  await sleep(6000)
  console.log('path after reload:', await evaluate('location.pathname'))

  ws.close()
} finally {
  chrome.kill()
  await sleep(400)
}
