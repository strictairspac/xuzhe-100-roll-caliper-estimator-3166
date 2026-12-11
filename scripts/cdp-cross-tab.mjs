/**
 * 跨标签页同步验证：两个标签页共享同一 localStorage，
 * A 页提交后 B 页通过 storage 事件自动拿到最新台账，无需刷新。
 * 运行：node scripts/cdp-cross-tab.mjs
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
  await sleep(500)
  const pages = await (await fetch(base + '/json/list')).json()
  const page = pages.filter(item => item.type === 'page').at(-1)
  const session = await openSession(page.webSocketDebuggerUrl)
  await session.rpc('Page.enable')
  await session.rpc('Page.navigate', { url })
  for (let i = 0; i < 40; i += 1) {
    await sleep(300)
    const href = await session.evalJs(`location.href`).catch(() => '')
    const ready = await session.evalJs(`document.readyState`).catch(() => '')
    if (href.startsWith('http') && ready === 'complete' && await session.evalJs(`!!document.querySelector('.apricot-box')`).catch(() => false)) break
  }
  return session
}

async function main() {
  const tabA = await newTab('http://localhost:5199/inventory')
  await tabA.evalJs(`localStorage.clear()`)
  const tabB = await newTab('http://localhost:5199/inventory')
  await sleep(500)

  // 两页初始一致：杏色在备料架
  const a0 = await tabA.evalJs(`document.querySelector('.apricot-box p').textContent`)
  const b0 = await tabB.evalJs(`document.querySelector('.apricot-box p').textContent`)
  console.log('A 页初始：', a0)
  console.log('B 页初始：', b0)
  if (!a0.includes('备料架') || !b0.includes('备料架')) throw new Error('两页初始架位不一致')

  // A 页点击“找到松影灰实卷”
  await tabA.evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('找到松影灰实卷并核实卷芯号')).click(); 'ok'`)
  await sleep(600)

  // B 页不刷新，靠 storage 事件自动更新为“已核实”，且可直接裁数与 A 页一致
  const aCut = await tabA.evalJs(`document.body.innerText.match(/实计可直接裁\\s*(\\d+)\\s*卷/)[1]`)
  const bCut = await tabB.evalJs(`document.body.innerText.match(/实计可直接裁\\s*(\\d+)\\s*卷/)[1]`)
  const bVerified = await tabB.evalJs(`document.body.innerText.includes('已核实')`)
  console.log('A 页提交后可直接裁：', aCut, '｜ B 页（仅靠 storage 事件）：', bCut, '｜ B 页已核实：', bVerified)
  if (aCut !== bCut || !bVerified) throw new Error('跨标签页 storage 同步失败')

  // B 页刷新复位后，模拟从盘点开始没关过的南架旧页用旧基线退回杏色，应被并发保护拒绝
  await tabB.evalJs(`location.reload(); 'ok'`)
  await sleep(1000)
  const rejected = await tabB.evalJs(`(() => {
    ;[...document.querySelectorAll('button')].find(b => b.textContent.includes('南架旧页面重开后把杏色退回原架')).click()
    return true
  })()`)
  await sleep(400)
  const noteShown = await tabB.evalJs(`document.body.innerText.includes('迟到的旧快照未生效')`)
  const bApricot = await tabB.evalJs(`document.querySelector('.apricot-box p').textContent`)
  console.log('B 页旧快照退回被拒：', noteShown, '｜ 杏色：', bApricot)
  if (!noteShown || !bApricot.includes('备料架')) throw new Error('旧页面写冲突保护失效')

  // 再刷新一次，确认持久化：杏色仍只在备料架
  await tabB.evalJs(`location.reload(); 'ok'`)
  await sleep(1000)
  const afterReload = await tabB.evalJs(`document.querySelector('.apricot-box p').textContent`)
  console.log('B 页刷新后：', afterReload)
  if (!afterReload.includes('备料架')) throw new Error('刷新后杏色应仍在备料架')

  tabA.close()
  tabB.close()
  console.log('\n跨标签页同步与并发保护全部通过。')
}

main().catch(error => { console.error(error); process.exit(1) })
