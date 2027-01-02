// Files of old programs: they open for editing, come back as they were when nothing changed, and a change makes the new kind beside them.
// node test/old.mjs OUT FILE… ; old.py looks at what came out.
import { start, stop } from './drive.mjs'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename } from 'node:path'
const [dir, ...files] = process.argv.slice(2); let bad = 0, n = 0; mkdirSync(dir, { recursive: true })
const one = async (p) => {
  for (let f; (f = files.shift());) {
    const name = basename(f)
    try {
      await p.load(f, name, true, false, 60)
      const same = await p.store(); if (!same.equals(readFileSync(f))) throw new Error('changed by itself')
      await p.order({ do: 'read' })
      if (/\.xl/i.test(name)) await p.order({ do: 'write', range: 'A1', values: [['Typed here']] }); else if (/\.(ppt|pps|pot)$/i.test(name)) await p.order({ do: 'write', page: 1, set: { add: 'text', x: 100, y: 100 }, text: 'Typed here' }); else { await p.order({ do: 'pick', end: true }); await p.keyboard.type(' Typed here') }
      const now = await p.store(); if (now[0] !== 0x50 || now[1] !== 0x4b) throw new Error('not saved as the new kind')
      writeFileSync(`${dir}/${name}x`, now); n++
    } catch (e) { bad++; console.log('FAIL', name, String(e).split('\n')[0].slice(0, 200)) }
  }
}
try { await Promise.all([0, 1, 2, 3].map(async () => one(await start()))) } finally { await stop() }
console.log(n, 'fine,', bad, 'not'); process.exit(bad ? 1 : 0)
