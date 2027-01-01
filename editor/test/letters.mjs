// E-mail and e-books: untouched they come back byte for byte; a change is written. letters.py looks at what came out.
// node test/letters.mjs OUT FILE…
import { mod, start, stop } from './drive.mjs'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename } from 'node:path'
const [dir, ...files] = process.argv.slice(2); let bad = 0, n = 0; mkdirSync(dir, { recursive: true })
const one = async (p) => {
  for (let f; (f = files.shift());) {
    const name = basename(f), book = /epub$/i.test(name)
    try {
      await p.load(f, name, true, false, 60)
      const same = await p.store(); if (!same.equals(readFileSync(f))) throw new Error('changed by itself')
      const was = await p.order({ do: 'read' }), at = book ? Math.floor(was.chapters.length * +(process.env.AT ?? 0)) + 1 : undefined
      await p.order({ do: 'write', page: at, text: 'Typed here ü', ...(process.env.SUBJECT && { set: { [book ? 'title' : 'subject']: process.env.SUBJECT } }) })
const now = await p.order({ do: 'read' })
      if (process.env.SHOT) await p.screenshot({ path: `${dir}/${name}.png` })
      writeFileSync(`${dir}/${name.replace(/msg$/i, 'msg.eml')}`, await p.store()); writeFileSync(`${dir}/${name}.json`, JSON.stringify({ was, now }))
      // All the way back is the file as it was.
      for (let i = 0; i < 3; i++) { await p.keyboard.press(mod + '+z'); await p.waitForTimeout(80) }
      if (!(await p.store()).equals(readFileSync(f))) throw new Error('not undone'); n++
    } catch (e) { bad++; console.log('FAIL', name, String(e).split('\n')[0].slice(0, 200)) }
  }
}
try { await Promise.all([0, 1, 2].map(async () => one(await start()))) } finally { await stop() }
console.log(n, 'fine,', bad, 'not'); process.exit(bad ? 1 : 0)
