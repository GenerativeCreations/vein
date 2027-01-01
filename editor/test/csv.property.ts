// Made-up tables, thousands of them: a file saved untouched is the same to the byte, and a changed cell moves no other.
import * as fc from 'fast-check'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Csv } from '../src/csv'
import { readPlain, writePlain } from '../src/kit'
const bytes = (s: string) => new TextEncoder().encode(s) as Uint8Array<ArrayBuffer>, words = (b: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(b)
const raw = fc.string({ unit: fc.constantFrom('a', '1', '0', '.', '-', ' ', 'é', '😀', '"', '""', ',', ',', ';', '\t', '|', '\n', '\n', '\r\n', '\r', '007', '1.50', '=A1'), maxLength: 40 })
const cells = (c: Csv) => Object.entries(c.cells).flatMap(([r, row]) => Object.entries(row).map(([k, x]) => [`${r}:${k}`, (x.custom as { v: string }).v])).filter(([, v]) => v !== '').join('\n')
for (const name of ['t.csv', 't.tsv']) {
  test(name + ': opened and saved untouched, the file is the same to the byte', () => fc.assert(fc.property(raw, (s) => { const c = new Csv(bytes(s), name); assert.equal(words(c.save(c.cells, () => '')), s) }), { numRuns: 5000 }))
  test(name + ': one cell changed, it reads back as typed and no other cell moves', () => fc.assert(fc.property(raw, fc.nat(), raw.map((v) => v.replace(/\r/g, '')), (s, k, v) => {
    const c = new Csv(bytes(s), name), all = Object.entries(c.cells).flatMap(([r, row]) => Object.keys(row).map((x) => [+r, +x])); fc.pre(all.length > 0)
    const [r, x] = all[k % all.length], before = new Csv(bytes(s), name), by = (c as unknown as { by: string }).by
    before.cells[r][x].custom = { r: '', v }; c.cells[r][x] = { ...c.cells[r][x], v, t: 1 }
    const out = words(c.save(c.cells, () => '')), back = new Csv(bytes(out), name)
    // A few cells can look as well like a table with another separator. That is guessed anew at each opening.
    fc.pre((back as unknown as { by: string }).by === by)
    assert.equal(cells(back), cells(before), JSON.stringify(out))
  }), { numRuns: 5000 }))
}
test('lines nobody changed keep their own line ends', () => fc.assert(fc.property(fc.array(fc.tuple(fc.constantFrom('a', 'b', '', 'c d'), fc.constantFrom('\n', '\r\n', '\r')), { minLength: 1, maxLength: 12 }), fc.nat(), fc.constantFrom('one', 'more', 'less'), (l, k, how) => {
  const file = l.map(([t, e], i) => (t || how === 'less' ? t + i : t) + e).join(''), list = [...file.matchAll(/[^\r\n]*(\r\n|\r|\n)/g)].map((m) => m[0]), i = k % list.length, p = readPlain(bytes(file)), now = p.text.split('\n')
  if (how === 'one') now[i] = 'NEW'; else if (how === 'more') now.splice(i, 0, 'NEW'); else now.splice(i, 1)
  const out = words(writePlain(p, now.join('\n'))), top = list.slice(0, i).join(''), low = list.slice(how === 'more' ? i : i + 1).join('')
  assert.ok(out.startsWith(top) && out.endsWith(low), JSON.stringify([file, out]))
}), { numRuns: 5000 }))
