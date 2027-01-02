// Random work on Visio drawings: after each step the page shown is the page there is, undo and redo land where they should, and
// what was saved opens the same. EDITS=14 steps in each of N=3 runs for each file, from run FROM=0 on. ONLY=5,6 makes only those
// kinds of edits. OUT=dir keeps what was written.
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const here = new URL('.', import.meta.url).pathname, { chromium } = createRequire(import.meta.url)('playwright')
const code = (await build({ entryPoints: [here + 'opendraw.ts'], bundle: true, format: 'iife', write: false, logLevel: 'error', loader: { '.css': 'text' } })).outputFiles[0].text
const b = await chromium.launch(), E = +(process.env.EDITS ?? 14), N = +(process.env.N ?? 3), FROM = +(process.env.FROM ?? 0), out = process.env.OUT, jobs = process.argv.slice(2).flatMap((f) => Array.from({ length: N }, (_, i) => [f, i + FROM])); let at = 0, ok = 0; if (out) mkdirSync(out, { recursive: true })
await Promise.all([1, 2, 3, 4].map(async () => { let p; const fresh = async () => { p = await b.newPage(); await p.setContent('<html><body></body></html>'); await p.evaluate(() => { window.VeinPart = {} }); await p.addScriptTag({ content: code }) }; await fresh()
  while (at < jobs.length) { const [f, s] = jobs[at++], n = f.split('/').pop().replace(/\.\w+$/, '')
    const r = await Promise.race([p.evaluate(async ([a, s, e, only]) => { try { return await one(a, s, e, only) } catch (e) { return { err: String(e.stack).slice(0, 700) } } }, [readFileSync(f).toString('base64'), s, E, process.env.ONLY ? process.env.ONLY.split(',').map(Number) : null]).catch((e) => ({ err: String(e) })), new Promise((k) => setTimeout(() => k({ err: 'slow' }), 90000))])
    if (r.err) { console.log('ERR', n, s, r.err); if (r.err === 'slow') await fresh(); continue } if (out) writeFileSync(`${out}/${n}_${s}.vsdx`, Buffer.from(r.out, 'base64')); if (process.env.SHOW) console.log(n, s, r.slow + ' ms', r.done.join(' | '))
    if (!r.bad.length) ok++; else console.log(n, s, r.done.join(' | ').slice(0, 300) + '\n   ' + r.bad.slice(0, 3).map((x) => x.slice(0, 460)).join('\n   ')) } }))
console.log(jobs.length, 'runs', ok, 'ok'); await b.close(); process.exit(ok < jobs.length ? 1 : 0)
