/**
 * 通过 Chrome DevTools Protocol 驱动 headless Chromium，验证盘库页面交互与持久化。
 * 运行：node scripts/cdp-smoke.mjs
 */
const CDP_PORT = 9222
const base = `http://127.0.0.1:${CDP_PORT}`

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

async function openSession(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  const queue = []
  const waiters = []
  ws.addEventListener('message', event => {
    const data = JSON.parse(event.data)
    const waiter = waiters.shift()
    if (waiter) waiter(data)
    else queue.push(data)
  })
  const next = () => queue.length ? Promise.resolve(queue.shift()) : new Promise(resolve => waiters.push(resolve))
  let seq = 1
  async function rpc(method, params = {}) {
    const id = seq++
    ws.send(JSON.stringify({ id, method, params }))
    for (;;) {
      const data = await next()
      if (data.id === id) return data
    }
  }
  async function evalJs(expression) {
    const result = await rpc('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.result.exceptionDetails) throw new Error('JS 异常: ' + JSON.stringify(result.result.exceptionDetails))
    return result.result.result.value
  }
  return { evalJs, rpc, close: () => ws.close() }
}

async function newTab(url) {
  await fetch(base + '/json/new?' + encodeURIComponent('about:blank'), { method: 'PUT' }).catch(() => fetch(base + '/json/new'))
  await sleep(400)
  const pages = await (await fetch(base + '/json/list')).json()
  const page = pages.filter(item => item.type === 'page').at(-1)
  const session = await openSession(page.webSocketDebuggerUrl)
  await session.rpc('Page.enable')
  await session.rpc('Page.navigate', { url })
  for (let i = 0; i < 40; i += 1) {
    await sleep(300)
    const href = await session.evalJs(`location.href`).catch(() => '')
    if (href.startsWith('http') && await session.evalJs(`!!document.querySelector('.apricot-box')`).catch(() => false)) break
  }
  return session
}

async function main() {
  const { evalJs, close } = await newTab('http://localhost:5199/inventory')
  // 清空盘库存储后重新进入，确保从种子场景开始
  await evalJs(`localStorage.clear(); location.href='/inventory'; 'ok'`)
  await sleep(800)

  const initial = await evalJs(`JSON.stringify({
    cut: document.body.innerText.match(/实计可直接裁\\s*(\\d+)\\s*卷/)?.[1],
    excluded: document.body.innerText.match(/扣除\\s*(\\d+)\\s*卷/)?.[1],
    before: document.body.innerText.match(/原本判\\s*(\\d+)\\s*卷达标/)?.[1],
    apricot: document.querySelector('.apricot-box p')?.textContent.trim(),
    r1Status: document.body.innerText.includes('登记冲突'),
  })`)
  console.log('初始渲染：', initial)
  const init = JSON.parse(initial)
  const readyCount = Number(init.before)
  if (Number(init.excluded) !== 1 || Number(init.cut) !== readyCount - 1 || !init.r1Status) {
    throw new Error('初始可直接裁/扣除状态不符')
  }
  if (!init.apricot.includes('备料架')) throw new Error('杏色初始应在备料架，实际：' + init.apricot)
  // 1. 点击 20 次计时按钮
  await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('开始 20 次计时')).click(); 'ok'`)
  await sleep(300)
  const bench = await evalJs(`document.body.innerText.match(/第 19 个读数\\s*([0-9.]+)\\s*ms（限值 150 ms，(达标|超标)）/)?.slice(1)`)
  console.log('20 次点查：', bench)
  if (!bench || bench[1] !== '达标') throw new Error('150ms 验收未通过')

  // 2. 旧页面把杏色退回原架 → 必须被拒，仍在备料架
  await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('南架旧页面重开后把杏色退回原架')).click(); 'ok'`)
  await sleep(200)
  const rejected = await evalJs(`JSON.stringify({
    note: document.body.innerText.includes('迟到的旧快照未生效'),
    stillPrep: document.body.innerText.includes('杏色绢纹膜仍只在备料架'),
  })`)
  console.log('旧页面写冲突：', rejected)
  const rej = JSON.parse(rejected)
  if (!rej.note || !rej.stillPrep) throw new Error('旧页面写冲突保护失效')

  // 3. 工位改派给字带单 → 耽误装裱单
  await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '工位留给字带单').click(); 'ok'`)
  await sleep(200)
  const station = await evalJs(`(() => {
    const text = document.body.innerText
    const current = text.match(/工位当前留给\\s*\\n?\\s*(窄幅字带单|装裱长展板贴面单)/)?.[1]
    const delayedCard = [...document.querySelectorAll('.order-list li')].find(li => li.textContent.includes('本安排会耽误此单'))
    return JSON.stringify({ current, delayed: delayedCard?.querySelector('strong')?.textContent })
  })()`)
  console.log('工位改派：', station)
  const st = JSON.parse(station)
  if (st.current !== '窄幅字带单' || st.delayed !== '装裱长展板贴面单') throw new Error('工位改派/耽误判断不符')

  // 4. 找到松影灰实卷 → 可直接裁恢复为长度达标全数、状态变已核实
  await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('找到松影灰实卷并核实卷芯号')).click(); 'ok'`)
  await sleep(200)
  const after = await evalJs(`JSON.stringify({
    cut: document.body.innerText.match(/实计可直接裁\\s*(\\d+)\\s*卷/)?.[1],
    verified: document.body.innerText.includes('已核实'),
  })`)
  console.log('找卷核实后：', after)
  const af = JSON.parse(after)
  if (Number(af.cut) !== readyCount || !af.verified) throw new Error('核实后可直接裁未恢复')

  // 5. 持久化：localStorage 中台账版本递增且包含全部事件
  const persisted = await evalJs(`(() => {
    const key = Object.keys(localStorage).find(k => k.includes('inventory'))
    const data = JSON.parse(localStorage.getItem(key))
    return JSON.stringify({ revision: data.revision, events: data.events.length, catalog: data.catalog.length, r2: data.events.filter(e => e.type==='move' && e.rollId==='R2').map(e=>e.to) })
  })()`)
  console.log('持久化：', persisted)
  const p = JSON.parse(persisted)
  if (p.catalog !== 600) throw new Error('台账应有 600 卷')
  if (p.r2.some(loc => loc === '原架')) throw new Error('被拒的退回原架事件不应落库')

  close()
  console.log('\nCDP 交互冒烟全部通过。')
}

main().catch(error => { console.error(error); process.exit(1) })
