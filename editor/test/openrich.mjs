// See openrich.ts. EDITS=40 random edits for each file, from FROM=1 on.
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const here = new URL('.', import.meta.url).pathname, files = process.argv.slice(2).length ? process.argv.slice(2) : [here + 'samples/letter.rtf'], N = +(process.env.EDITS ?? 40), S = +(process.env.FROM ?? 1)
const code = (await build({ entryPoints: [here + 'openrich.ts'], bundle: true, format: 'iife', write: false, logLevel: 'error' })).outputFiles[0].text
const b = await chromium.launch(); let at = 0, good = 0, bad = 0
await Promise.all([1, 2, 3, 4].map(async () => {
  const p = await b.newPage(); await p.setContent('<html><body></body></html>'); await p.addScriptTag({ content: code })
  while (at < files.length) {
    const f = files[at++], name = f.split('/').pop(), s = readFileSync(f).toString('base64')
    const a = await p.evaluate(([s, n]) => same(s, n), [s, +(process.env.SPOTS ?? 60)]), r = await p.evaluate(([s, a, n]) => fz(s, a, n), [s, S, N]), say = (what, l) => { bad += l.length; console.log('FAIL', name, what + '\n  ' + l.slice(0, 3).join('\n  ')) }
    good += r.ok; if (a.bad.length) say('more changed than was edited', a.bad); if (r.bad.length) say('reads back differently', r.bad.map((x) => `#${x.seed} ${x.log.join(', ')}\n${x.diffs.join('\n')}`))
  }
}))
console.log(`${files.length} letters, ${good} edits read back as they were, ${bad} did not`); await b.close(); process.exit(bad ? 1 : 0)
