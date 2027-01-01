// Made-up Photoshop files: open one, change one thing, save, and everything else must be what it was. The files are
// made and read by test/psd.mjs, which shares nothing with the library the editor uses.
//   SEED=… RUNS=… to look at one failure again; it is printed with the smallest file that shows it.
import * as fc from 'fast-check'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { start, stop } from '../../test/drive.mjs'
import { makePsd, readPsd } from '../../test/psd.mjs'

const W = 24, H = 20, MODES = 'norm diss dark mul  idiv lbrn dkCl lite scrn div  lddg lgCl over sLit hLit vLit lLit pLit hMix diff smud fsub fdiv hue  sat  colr lum '.match(/.{4} ?/g)!.map((s) => s.slice(0, 4))
const NAMES: Record<string, string> = { lighter: 'lddg', 'vivid-light': 'vLit', 'linear-burn': 'lbrn', divide: 'fdiv', multiply: 'mul ', 'source-over': 'norm', dissolve: 'diss' }
const maybe = <T,>(a: fc.Arbitrary<T>, freq = 3) => fc.option(a, { nil: undefined, freq })
// "qqqq" is a mode no program has; a newer Photoshop may well bring one Vein does not know.
const blend = fc.oneof({ weight: 6, arbitrary: fc.constantFrom(...MODES) }, { weight: 1, arbitrary: fc.constant('qqqq') })
const mask = fc.record({ x: fc.integer({ min: -3, max: 8 }), y: fc.integer({ min: -3, max: 8 }), w: fc.integer({ min: 1, max: 14 }), h: fc.integer({ min: 1, max: 12 }), around: fc.constantFrom(0, 255), off: fc.boolean(), dense: maybe(fc.integer({ min: 0, max: 255 })) })
const same = { seed: fc.integer({ min: 1, max: 250 }), blend, opacity: fc.integer({ min: 0, max: 255 }), hidden: fc.boolean(), mask: maybe(mask), fill: maybe(fc.integer({ min: 0, max: 255 })), extra: maybe(fc.constant('zzzz'), 6) }
const edge = fc.tuple(fc.integer({ min: 0, max: 10 }), fc.integer({ min: 0, max: 8 }), fc.integer({ min: 12, max: 24 }), fc.integer({ min: 10, max: 20 }))
const picture = fc.record({ ...same, x: fc.integer({ min: -4, max: 12 }), y: fc.integer({ min: -4, max: 12 }), w: fc.integer({ min: 1, max: 9 }), h: fc.integer({ min: 1, max: 9 }), clip: fc.boolean(), vector: maybe(edge) }), empty = fc.record({ ...same, w: fc.constant(0), h: fc.constant(0), clip: fc.boolean() })
const { tree } = fc.letrec((tie) => ({
  tree: fc.array(tie('node'), { maxLength: 4, depthIdentifier: 'g' }),
  node: fc.oneof({ depthIdentifier: 'g', maxDepth: 3 }, { weight: 5, arbitrary: picture }, { weight: 1, arbitrary: empty }, { weight: 3, arbitrary: fc.record({ ...same, blend: fc.oneof(blend, fc.constant('pass')), closed: fc.boolean(), inside: tie('tree') }) }),
}))
const change = fc.oneof(
  fc.constantFrom(0, 0.5, 1).map((opacity) => ({ opacity })), fc.constantFrom(...Object.keys(NAMES)).map((b) => ({ blend: b })), fc.boolean().map((hidden) => ({ hidden })), fc.boolean().map((clip) => ({ clip })), fc.constant({ name: 'Renamed' }), fc.integer({ min: -5, max: 15 }).map((x) => ({ x })))

type L = Record<string, any>
const named = (list: L[], n = { n: 0 }): L[] => list.map((l) => ({ ...l, name: 'L' + n.n++, ...(l.inside && { inside: named(l.inside, n) }) }))
/** What a layer says, in words that can be compared. A closing mark of a group says only that it closes one. */
const facts = (l: L) => {
  const { lsct = '', luni, ...blocks } = l.blocks
  if (lsct.startsWith('00000003')) return { end: true }
  return { ...l, dots: Object.fromEntries(Object.entries(l.dots).filter(([, d]) => d)), blocks: { ...blocks, lsct: lsct.slice(0, 24) }, wide: Buffer.from((luni ?? '').slice(8), 'hex').toString('latin1').replace(/\0/g, '') }
}
const differ = (a: L, b: L, at = ''): string[] => [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => (JSON.stringify(a[k]) === JSON.stringify(b[k]) ? [] : a[k] && b[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? differ(a[k], b[k], `${at}${k}.`) : [`${at}${k}: ${JSON.stringify(a[k])?.slice(0, 60)} became ${JSON.stringify(b[k])?.slice(0, 60)}`]))

const dir = mkdtempSync(tmpdir() + '/psd-')
after(async () => { await stop(); rmSync(dir, { recursive: true }) })
test('Photoshop: one thing changed, everything else in the file stays', async () => {
  const page = await start({ width: 900, height: 600 }); let n = 0
  await fc.assert(fc.asyncProperty(tree.map((t) => named(t as L[])), fc.nat(), change, async (t, k, set) => {
    const file = makePsd(W, H, t), path = `${dir}/${n++ % 4}.psd`; writeFileSync(path, file)
    fc.pre(t.length > 0)
    page.problems.length = 0; await page.load(path, path.split('/').pop(), true, false, 0)
    assert.ok((await page.store()).equals(file), 'saved untouched it is another file')
    const things = (await page.order({ do: 'read' })).things as L[]; fc.pre(things.length > 0)
    const it = things[k % things.length]; await page.order({ do: 'write', id: it.id, set })
    const was = readPsd(file).map(facts) as L[], now = readPsd(await page.store()).map(facts) as L[]
    const i = was.findIndex((l) => l.name === it.name), w = was[i]
    // The one change, made to what was there.
    if ('opacity' in set) w.opacity = Math.round(set.opacity * 255)
    // Vein shows a mode it does not know, and an empty group without one, as normal. Choosing normal changes nothing there.
    const mode = w.blocks.lsct ? Buffer.from(w.blocks.lsct.slice(16, 24), 'hex').toString() : w.blend
    if ('blend' in set && !(set.blend === 'source-over' && /^(qqqq|pass)$/.test(mode))) { w.blend = NAMES[set.blend]; if (w.blocks.lsct) w.blocks.lsct = w.blocks.lsct.slice(0, 16) + Buffer.from(w.blend).toString('hex') }
    if ('hidden' in set && !!it.hidden !== set.hidden) w.flags = set.hidden ? w.flags | 2 : w.flags & ~2
    if ('clip' in set) w.clip = +set.clip
    if ('name' in set) w.name = w.wide = set.name
    // A layer that moved is drawn anew with its masks; its pixels and all the other layers are not.
    const moved = 'x' in set && it.kind === 'image' && set.x !== it.x
    if (moved) { w.rect[3] += set.x - w.rect[1]; w.rect[1] = set.x }
    const free = (l: L) => (moved && l ? { rect: l.rect, blend: l.blend, opacity: l.opacity, clip: l.clip, flags: l.flags, name: l.name, dots: { ...l.dots, [-2]: '' } } : l)
    const list = (q: L[]) => q.map((l) => (l.end ? ')' : l.blocks.lsct ? `( ${l.name}` : l.name)).join(' ')
    assert.equal(list(now), list(was), 'the layers and groups')
    const bad = was.flatMap((l, j) => (j === i ? differ(free(l), free(now[j])) : differ(l, now[j])).map((s) => `${j === i ? 'the changed layer' : 'untouched ' + (l.name ?? 'end')}: ${s}`))
    assert.deepEqual(bad, [], JSON.stringify(set) + ' on ' + it.name); assert.deepEqual(page.problems, [])
  }), { numRuns: +(process.env.RUNS ?? 150), ...(process.env.SEED && { seed: +process.env.SEED }), endOnFailure: false, interruptAfterTimeLimit: 240_000 })
})
