// See openslide.ts. EDITS=12 random edits in each of N=3 runs for each file, from run FROM=0 on; without EDITS the file has to come back as it was. NEW=1 takes PowerPoint files. ONLY=5,6 makes only those kinds of edits. OUT=dir keeps what was written.
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const here = new URL('.', import.meta.url).pathname, { chromium } = createRequire(import.meta.url)('playwright')
const code = (await build({ entryPoints: [here + 'openslide.ts'], bundle: true, format: 'iife', write: false, logLevel: 'error' })).outputFiles[0].text
const b = await chromium.launch(), E = +(process.env.EDITS ?? 0), N = E ? +(process.env.N ?? 3) : 1, FROM = +(process.env.FROM ?? 0), out = process.env.OUT, K = +(process.env.K ?? 3), jobs = (process.argv.slice(2).length ? process.argv.slice(2) : [here + 'samples/slides.odp']).flatMap((f) => Array.from({ length: N }, (_, i) => [f, i + FROM])); let at = 0, ok = 0; if (out) mkdirSync(out, { recursive: true })
await Promise.all([1, 2, 3, 4].map(async () => { let p; const fresh = async () => { p = await b.newPage(); await p.setContent('<html></html>'); await p.addScriptTag({ content: code }) }; await fresh()
  while (at < jobs.length) { const [f, s] = jobs[at++], n = f.split('/').pop().replace(/\.\w+$/, '')
    const r = await Promise.race([p.evaluate(async ([a, s, e, w, isNew, only]) => { try { return isNew ? await neu(a, w) : one(a, s, e, w, only) } catch (e) { return { err: String(e.stack).slice(0, 500) } } }, [readFileSync(f).toString('base64'), s, E, !!out, !!process.env.NEW, process.env.ONLY ? process.env.ONLY.split(',').map(Number) : null]).catch((e) => ({ err: String(e) })), new Promise((k) => setTimeout(() => k({ err: 'slow' }), 30000))])
    if (r.err) { console.log('ERR', n, s, r.err); if (r.err === 'slow') await fresh(); continue }
    if (out) { writeFileSync(`${out}/${n}_${s}.odp`, Buffer.from(r.out, 'base64')); if (r.pptx) writeFileSync(`${out}/${n}_${s}.pptx`, Buffer.from(r.pptx, 'base64')) } if (process.env.SHOW) console.log(n, r.t.join('/'))
    const bad = [...(r.same ?? []).map((x) => 'XML ' + x), ...r.diff]; if (!bad.length) ok++; else console.log(n, s, bad.length, 'bad', r.done.join(' | ').slice(0, 300) + '\n   ' + bad.slice(0, K).map((x) => x.slice(0, 420)).join('\n   ')) } }))
console.log(jobs.length, 'runs', ok, 'ok'); await b.close(); process.exit(ok < jobs.length ? 1 : 0)
