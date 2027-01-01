/** Damaged pictures end in an error or in what is left of them, and soon: a reader that goes round in circles would stop the whole window. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { gif, openGif } from '../src/gif'
import { moving, newPng, openPng } from '../src/png'
import { openNet, openQoi, openTga, qoi, tga } from '../src/rasters'
import type { Scan, Sheet } from '../src/scan'
import { newTiff, openTiff } from '../src/tiff'
import { movingWebp, openWebp, stillWebp } from '../src/webp'

const W = 40, H = 30
const look = (n: number) => { const c = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) { const x = i % W, y = (i / W) | 0, hole = n && x < 9 && y < 9; c.set(hole ? [0, 0, 0, 0] : [x * 6, y * 8, (x > n * 7 && x < n * 7 + 9 ? 200 : 30), 255], i * 4) } return c }
const sheet = (n: number): Sheet => ({ same: false, w: W, h: H, wait: 50, rgba: () => look(n), spot: () => null, kept: () => null })
const see = async () => ({ w: W, h: H, c: look(0) }), none = () => new Uint8ClampedArray()
const net = new Uint8Array([...new TextEncoder().encode(`P6\n${W} ${H}\n255\n`), ...look(0).filter((_, i) => i % 4 < 3)])

// Found by damaging files: a code that names itself as what comes before it.
test('a GIF whose codes lead in circles ends', { timeout: 10000 }, async () => {
  let acc = 0, have = 0; const packed: number[] = []
  for (const c of [256, 5, 259, 5, 259, 257]) { acc |= c << have; have += 9; while (have >= 8) { packed.push(acc & 255); acc >>>= 8; have -= 8 } }
  packed.push(acc)
  const b = new Uint8Array([...new TextEncoder().encode('GIF89a'), 9, 0, 9, 0, 0xf7, 0, 0, ...new Uint8Array(768), 0x2c, 0, 0, 0, 0, 9, 0, 9, 0, 0, 8, packed.length, ...packed, 0, 0x3b])
  assert.equal((await openGif(b)!.open(0)).length, 9 * 9 * 4)
})

test('damaged pictures never hang', { timeout: 60000 }, async () => {
  const frames = [0, 1, 2, 3].map(sheet), kinds: [string, Uint8Array, (b: never) => Scan | null][] = [
    ['gif', await gif(frames, 0), openGif], ['png', await newPng(look(1), W, H), openPng], ['moving png', await moving(frames, none, 0), openPng],
    ['tif', await newTiff(frames), (b) => openTiff(b, see)], ['qoi', qoi(sheet(1)), openQoi], ['tga', tga(sheet(1)), openTga], ['ppm', net, openNet],
    ['webp', stillWebp(look(1), W, H), (b) => openWebp(b, see, async () => null)], ['moving webp', await movingWebp(frames, none, 0), (b) => openWebp(b, see, async () => null)],
  ]
  let seed = 5
  const any = (n: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * n) }
  for (const [name, whole, open] of kinds) {
    const fine = open(whole as never)
    assert.ok(fine && fine.list.length && fine.list[0].w === W, name + ' opens when it is whole')
    for (let n = 0; n < 250; n++) {
      const b = whole.slice(0, any(6) ? whole.length : any(whole.length))
      for (let k = any(4); k >= 0; k--) b[any(2) ? any(Math.min(200, b.length)) : any(b.length)] = [0, 255, 1, 128, any(256)][any(5)]
      const from = performance.now()
      try { const s = open(b as never); if (s) for (let i = 0; i < Math.min(4, s.list.length); i++) await s.open(i) } catch (e) { assert.ok(e instanceof Error) }
      assert.ok(performance.now() - from < 5000, `${name} ${n} took ${Math.round(performance.now() - from)} ms`)
    }
  }
})
