// Drives out/editor.html in Chromium exactly the way Vein does: scripts from a world of their own, the page's
// title for news, and two hidden elements for the bytes.
import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
export const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
let browser
/** `covered`: the page never gets a turn to draw, as behind other windows. */
export async function start(size = { width: 1280, height: 860 }, covered = false) {
  browser ??= await chromium.launch()
  const page = await browser.newPage({ viewport: size })
  page.setDefaultTimeout(5000)
  page.problems = []
  page.on('pageerror', (e) => page.problems.push(String(e.stack || e)))
  page.on('console', (m) => { if (m.type() === 'error') page.problems.push(m.text()) })
  if (covered) await page.addInitScript(() => { window.requestAnimationFrame = () => 0; window.cancelAnimationFrame = () => {} })
  await page.goto('file://' + new URL('../out/editor.html', import.meta.url).pathname)
  const cdp = await page.context().newCDPSession(page)
  const { frameTree } = await cdp.send('Page.getFrameTree')
  const { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id })
  const tell = async (m) => {
    const r = await cdp.send('Runtime.evaluate', { contextId: executionContextId, returnByValue: true, expression: `(()=>{const e=document.getElementById('v-in');e.textContent=${JSON.stringify(JSON.stringify(m))};e.dispatchEvent(new Event('vein'));return document.getElementById('v-out').textContent})()` })
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails))
    return r.result.value
  }
  const news = async () => Object.fromEntries((await page.title()).split(' ').slice(1).map((s) => s.split('=')).map(([k, v]) => [k, +v]))
  const until = async (f, what) => { for (let i = 0; i < 300; i++) { const n = await news(); if (f(n)) return n; await page.waitForTimeout(50) } throw new Error('waited too long for ' + what + ': ' + (await page.title()) + '\n' + page.problems.join('\n')) }
  page.tell = tell; page.news = news
  page.load = async (path, name = path.split('/').pop(), light = true, look = false, rest = 250) => {
    const b = readFileSync(path).toString('base64')
    await tell({ open: { name, light, look } })
    for (let i = 0; i < b.length; i += 900000) await tell({ part: b.slice(i, i + 900000) })
    await tell({ done: 1 })
    let n
    // A model may ask for the files beside it, once or more.
    while (!(n = await until((x) => x.open || x.need, 'opening ' + name)).open) {
      for (const f of JSON.parse(await tell({ need: 1 }))) { const at = path.replace(/[^/]*$/, '') + f; if (!existsSync(at)) continue; const d = readFileSync(at).toString('base64'); for (let i = 0; i < d.length; i += 900000) await tell({ part: d.slice(i, i + 900000) }); await tell({ beside: f }) }
      await tell({ besides: 1 })
    }
    await page.waitForTimeout(rest)
    return n
  }
  page.store = async (act = () => tell({ save: 1 })) => {
    const was = (await news()).save
    await act()
    const n = await until((x) => x.save > was, 'saving')
    let s = ''
    while (s.length < n.size) s += await tell({ take: s.length, most: 900000 })
    await tell({ saved: true })
    return Buffer.from(s, 'base64')
  }
  page.order = async (q) => {
    await tell({ order: q })
    for (let i = 0; i < 400; i++) { const a = await tell({ answer: 1 }); if (a && a !== 'ok') { const r = JSON.parse(a); if (r.error) throw new Error(r.error); return r } await page.waitForTimeout(25) }
    throw new Error('no answer to ' + JSON.stringify(q))
  }
  return page
}
export const stop = () => browser?.close()
