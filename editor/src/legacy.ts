/** What Word and PowerPoint files from before 2007 have in common: a small file system of their own, and pictures inside drawing records. */
import { CFB } from '@e965/xlsx'
import { unzlibSync } from 'fflate'

export interface Streams { get(name: string): Uint8Array | null }
export function streams(b: Uint8Array): Streams {
  let c: ReturnType<typeof CFB.read>; try { c = CFB.read(b as never, { type: 'array' }) } catch { throw new Error('This file is damaged, or it is not what its name says.') }
  return { get(name) { const e = CFB.find(c, '/' + name); return e?.content ? new Uint8Array(e.content as unknown as ArrayLike<number>) : null } }
}
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)

/** The picture in an Office drawing record, as a file. */
export function blipBytes(b: Uint8Array, at: number): Uint8Array | null {
  const v = view(b); if (at + 8 > b.length) return null
  let kind = v.getUint16(at + 2, true), len = v.getUint32(at + 4, true), from = at + 8
  if (kind === 0xf007) { from += 36; if (from + 8 > b.length) return null; const name = b[at + 8 + 33]; return blipBytes(b, from + name) }
  if (kind < 0xf01a || kind > 0xf029) return null
  const inst = v.getUint16(at, true) >> 4, meta = kind <= 0xf01c, two = { 0xf01a: 0x3d5, 0xf01b: 0x217, 0xf01c: 0x543, 0xf01d: 0x46b, 0xf01e: 0x6e1, 0xf01f: 0x7a9, 0xf029: 0x6e5 }[kind] === inst || inst === 0x6e3
  const head = (two ? 32 : 16) + (meta ? 34 : 1), end = Math.min(b.length, from + len); let data = b.subarray(from + head, end)
  if (meta) {
    const r = from + (two ? 32 : 16), packed = b[r + 32] === 0; if (packed) try { data = unzlibSync(data) } catch { return null }
    if (kind === 0xf01b) { const o = new Uint8Array(22 + data.length), w = view(o), x = [0, 1, 2, 3].map((i) => v.getInt32(r + 4 + i * 4, true)); w.setUint32(0, 0x9ac6cdd7, true); x.forEach((n, i) => w.setInt16(6 + i * 2, n, true)); w.setUint16(14, 1440, true); o.set(data, 22); data = o }
  }
  if (kind === 0xf01f) { const o = new Uint8Array(14 + data.length), w = view(o), d = view(data), n = d.getUint16(14, true), used = d.getUint32(32, true); o[0] = 0x42; o[1] = 0x4d; w.setUint32(2, o.length, true); w.setUint32(10, 14 + d.getUint32(0, true) + (n <= 8 ? (used || 1 << n) * 4 : 0), true); o.set(data, 14); data = o }
  return data
}
