/** The box a font comes in: plain tables (.ttf, .otf), or packed for the web (.woff, .woff2). Also the shape of one TrueType letter as bytes. */
import { unzlibSync, zlibSync } from 'fflate'
import { decompress as unbrotli } from 'brotli/decompress'
import type { Bytes } from './kit'

export const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
export const tagAt = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])
/** Bytes that grow. Numbers are written the largest part first, as fonts do. */
export class Out {
  b = new Uint8Array(1024); n = 0
  private room(k: number) { if (this.n + k > this.b.length) { const o = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); o.set(this.b.subarray(0, this.n)); this.b = o } }
  u8(...v: number[]) { this.room(v.length); for (const x of v) this.b[this.n++] = x; return this }
  u16(...v: number[]) { this.room(v.length * 2); for (const x of v) { this.b[this.n++] = x >> 8; this.b[this.n++] = x } return this }
  u32(...v: number[]) { this.room(v.length * 4); for (const x of v) { this.b[this.n++] = x >>> 24; this.b[this.n++] = x >>> 16; this.b[this.n++] = x >>> 8; this.b[this.n++] = x } return this }
  put(d: Uint8Array) { this.room(d.length); this.b.set(d, this.n); this.n += d.length; return this }
  even(k = 4) { while (this.n % k) this.u8(0); return this }
  done(): Bytes { return this.b.slice(0, this.n) }
}
export const join = (l: Uint8Array[]): Bytes => { const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let n = 0; for (const x of l) { o.set(x, n); n += x.length } return o }

export type Wrap = 'plain' | 'woff' | 'woff2'
export interface Box { wrap: Wrap; kind: number; tables: Map<string, Bytes>; meta?: Bytes; own?: Bytes; version?: number }
const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill']
const BAD = 'This font is damaged.'

export function openBox(b: Bytes): Box {
  const v = viewOf(b), kind = tagAt(b, 0), tables = new Map<string, Bytes>()
  if (kind === 'ttcf' || (kind === 'wOF2' && tagAt(b, 4) === 'ttcf')) throw new Error('This file holds several fonts in one. Vein shows it and cannot change it yet.')
  if (kind === 'wOFF') {
    for (let i = 0; i < v.getUint16(12); i++) { const e = 44 + i * 20, o = v.getUint32(e + 4), packed = v.getUint32(e + 8), whole = v.getUint32(e + 12), d = b.slice(o, o + packed), t = packed < whole ? (unzlibSync(d) as Bytes) : d; if (t.length !== whole) throw new Error(BAD); tables.set(tagAt(b, e), t) }
    const part = (o: number, n: number) => (o && n ? b.slice(o, o + n) : undefined); return { wrap: 'woff', kind: v.getUint32(4), tables, version: v.getUint32(20), meta: part(v.getUint32(24), v.getUint32(28)), own: part(v.getUint32(36), v.getUint32(40)) }
  }
  if (kind === 'wOF2') {
    let o = 48, n = 0; const size = () => { let x = 0; for (let i = 0; i < 5; i++) { const c = b[o++]; x = x * 128 + (c & 127); if (c < 128) break } return x }, list: { tag: string; at: number; n: number; changed: boolean }[] = []
    for (let i = 0; i < v.getUint16(12); i++) { const f = b[o++], k = f & 63; let tag = KNOWN[k]; if (k === 63) { tag = tagAt(b, o); o += 4 } const whole = size(), changed = tag === 'glyf' || tag === 'loca' ? f >> 6 !== 3 : f >> 6 !== 0, len = changed ? size() : whole; list.push({ tag, at: n, n: len, changed }); n += len }
    const d = new Uint8Array(unbrotli(b.slice(o, o + v.getUint32(20)))) as Bytes; if (d.length < n) throw new Error(BAD); let boxes: Int16Array | null = null, long = false
    for (const t of list) { const x = d.slice(t.at, t.at + t.n); if (!t.changed) tables.set(t.tag, x); else if (t.tag === 'glyf') { const r = unfold(x); tables.set('glyf', r.glyf); tables.set('loca', r.loca); boxes = r.lefts; long = r.long } else if (t.tag !== 'loca') tables.set(t.tag, x) }
    const wide = list.find((t) => t.tag === 'hmtx'); if (wide?.changed) { const hh = viewOf(tables.get('hhea')!).getUint16(34), x = tables.get('hmtx')!, f = x[0], q = new Out(), all = viewOf(tables.get('maxp')!).getUint16(4), w = viewOf(x); let at = 1 + hh * 2; const left = (i: number, gone: number) => { if (f & gone) return boxes?.[i] ?? 0; at += 2; return w.getInt16(at - 2) }; for (let i = 0; i < hh; i++) q.u16(w.getUint16(1 + i * 2), left(i, 1)); for (let i = hh; i < all; i++) q.u16(left(i, 2)); tables.set('hmtx', q.done()) }
    if (boxes) { const h = tables.get('head')!; viewOf(h).setInt16(50, long ? 1 : 0) }
    const part = (o: number, n: number) => (o && n ? b.slice(o, o + n) : undefined); return { wrap: 'woff2', kind: v.getUint32(4), tables, version: v.getUint32(24), meta: part(v.getUint32(28), v.getUint32(32)), own: part(v.getUint32(40), v.getUint32(44)) }
  }
  if (!/^(\0\x01\0\0|OTTO|true|typ1)$/.test(kind)) throw new Error(BAD)
  for (let i = 0; i < v.getUint16(4); i++) { const e = 12 + i * 16, o = v.getUint32(e + 8), n = v.getUint32(e + 12); if (o > b.length) throw new Error(BAD); tables.set(tagAt(b, e), b.slice(o, o + n)) }
  return { wrap: 'plain', kind: v.getUint32(0), tables }
}

const sum = (b: Uint8Array) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + ((b[i] << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0))) >>> 0; return s }
/** The order programs like to find the tables in. */
const ORDER = ['head', 'hhea', 'maxp', 'OS/2', 'hmtx', 'LTSH', 'VDMX', 'hdmx', 'cmap', 'fpgm', 'prep', 'cvt ', 'loca', 'glyf', 'kern', 'name', 'post', 'gasp', 'PCLT']
/** `press` packs with Brotli; only .woff2 needs it. */
export async function closeBox(x: Box, press?: (b: Uint8Array) => Promise<Uint8Array>): Promise<Bytes> {
  // Who unpacks a .woff2 writes every letter anew and makes room for what is said here, so it has to be said of letters written that way.
  if (x.wrap === 'woff2' && x.tables.has('glyf') && x.tables.has('loca')) { const r = locaOf(piecesOf(x).map((p) => { if (p.length < 10 || viewOf(p).getInt16(0) < 0) return p; const q = writeRaw(readRaw(p)); return q.length > p.length ? q : p })), h = x.tables.get('head')!.slice(); viewOf(h).setInt16(50, r.long ? 1 : 0); x = { ...x, tables: new Map(x.tables).set('glyf', r.glyf).set('loca', r.loca).set('head', h) } }
  const tags = [...x.tables.keys()].sort((a, b) => (a < b ? -1 : 1)), n = tags.length, by = [...x.tables.keys()].sort((a, b) => ((ORDER.indexOf(a) + 99) % 99 || 99) - ((ORDER.indexOf(b) + 99) % 99 || 99)), head = x.tables.get('head'); if (!head) throw new Error(BAD)
  const near = Math.floor(Math.log2(n)), plain = new Out(); viewOf(head).setUint32(8, 0); plain.u32(x.kind).u16(n, 16 << near, near, n * 16 - (16 << near))
  let at = 12 + n * 16; const where = new Map<string, number>(), sums = new Map<string, number>(); for (const t of by) { where.set(t, at); at += (x.tables.get(t)!.length + 3) & ~3 } for (const t of tags) { const d = x.tables.get(t)!; sums.set(t, sum(d)); for (let i = 0; i < 4; i++) plain.u8(t.charCodeAt(i)); plain.u32(sums.get(t)!, where.get(t)!, d.length) }
  let all = sum(plain.b.subarray(0, plain.n)); for (const s of sums.values()) all = (all + s) >>> 0; viewOf(head).setUint32(8, (0xb1b0afba - all) >>> 0)
  if (x.wrap === 'plain') { for (const t of by) plain.put(x.tables.get(t)!).even(); return plain.done() }
  const own = x.own, meta = x.meta
  if (x.wrap === 'woff') {
    const o = new Out(), body = new Out(), base = 44 + n * 20, dir = new Map<string, number[]>(); for (const t of by) { const d = x.tables.get(t)!, z = zlibSync(d, { level: 9 }), use = z.length < d.length ? z : d; dir.set(t, [base + body.n, use.length, d.length]); body.put(use).even() }
    const m = meta ? base + body.n : 0; if (meta) { body.put(meta); if (own) body.even() } const p = own ? base + body.n : 0; if (own) body.put(own)
    o.u32(0x774f4646, x.kind, base + body.n).u16(n, 0).u32(at).u32(x.version ?? 0x10000, m, meta?.length ?? 0, meta ? whole(meta) : 0, p, own?.length ?? 0); for (const t of tags) { for (let i = 0; i < 4; i++) o.u8(t.charCodeAt(i)); o.u32(...dir.get(t)!, sums.get(t)!) } return o.put(body.done()).done()
  }
  if (!press) throw new Error('Packing for the web is not ready.')
  // The letters are written apart by what they are made of, which packs far better.
  const fold = x.tables.has('glyf') && x.tables.has('loca') ? folded(x) : null, dir = new Out(), data: Uint8Array[] = [], num = (v: number) => { const l = [v & 127]; while ((v = Math.floor(v / 128))) l.unshift((v & 127) | 128); dir.u8(...l) }, seq = tags.filter((t) => t !== 'loca'); if (x.tables.has('loca')) seq.splice(seq.indexOf('glyf') + 1, 0, 'loca')
  // Packed fonts say that they were (bit 11), and their sum is that of the font unpacked, which nobody can know here.
  const h2 = head.slice(); viewOf(h2).setUint16(16, viewOf(h2).getUint16(16) | 0x800)
  for (const t of seq) { const d = t === 'head' ? h2 : x.tables.get(t)!, k = KNOWN.indexOf(t), f = t === 'glyf' || t === 'loca'; dir.u8((k < 0 ? 63 : k) | (f && !fold ? 0xc0 : 0)); if (k < 0) for (let i = 0; i < 4; i++) dir.u8(t.charCodeAt(i)); num(d.length); if (f && fold) { const y = t === 'glyf' ? fold : new Uint8Array(0); num(y.length); data.push(y) } else data.push(d) }
  const z = await press(join(data)), o = new Out(), rest = new Out(), base = 48 + dir.n + z.length; rest.n = 0; const pad = (4 - (base % 4)) % 4, m = meta ? base + pad : 0; if (meta) { rest.put(meta); if (own) rest.even() } const p = own ? base + pad + rest.n : 0; if (own) rest.put(own)
  o.u32(0x774f4632, x.kind, base + pad + rest.n).u16(n, 0).u32(at, z.length, x.version ?? 0x10000, m, meta?.length ?? 0, meta ? whole(meta) : 0, p, own?.length ?? 0); return o.put(dir.done()).put(z).even().put(rest.done()).done()
}
/** How long packed words about a web font are when unpacked. */
function whole(m: Uint8Array): number { try { return unzlibSync(m).length } catch { try { return unbrotli(m.slice()).length } catch { return m.length } } }

// ---- one letter in TrueType

/** A letter as the file has it: points one after another, and where each line ends. */
export interface Raw { ends: number[]; on: boolean[]; x: number[]; y: number[]; code: Uint8Array; over: boolean }
export function readRaw(b: Uint8Array): Raw {
  const v = viewOf(b), n = v.getInt16(0), ends: number[] = []; let o = 10; for (let i = 0; i < n; i++, o += 2) ends.push(v.getUint16(o)); const len = v.getUint16(o), code = b.subarray(o + 2, o + 2 + len); o += 2 + len; const all = n ? ends[n - 1] + 1 : 0, f = new Uint8Array(all)
  for (let i = 0; i < all;) { const c = b[o++]; f[i++] = c; if (c & 8) for (let k = b[o++]; k > 0 && i < all; k--) f[i++] = c }
  const axis = (short: number, same: number) => { const l: number[] = []; let p = 0; for (let i = 0; i < all; i++) { if (f[i] & short) p += f[i] & same ? b[o++] : -b[o++]; else if (!(f[i] & same)) { p += v.getInt16(o); o += 2 } l.push(p) } return l }
  const x = axis(2, 16), y = axis(4, 32); return { ends, on: [...f].map((c) => (c & 1) === 1), x, y, code, over: all > 0 && (f[0] & 64) !== 0 }
}
export const around = (r: { x: number[]; y: number[] }): [number, number, number, number] => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const x of r.x) { if (x < a) a = x; if (x > c) c = x } for (const y of r.y) { if (y < b) b = y; if (y > d) d = y } return a > c ? [0, 0, 0, 0] : [a, b, c, d] }
export function writeRaw(r: Raw, box = around(r)): Bytes {
  if (!r.ends.length) return new Uint8Array(0); const o = new Out(), f: number[] = [], X = new Out(), Y = new Out(); o.u16(r.ends.length, ...box, ...r.ends, r.code.length).put(r.code)
  let px = 0, py = 0; for (let i = 0; i < r.x.length; i++) { const dx = r.x[i] - px, dy = r.y[i] - py; px = r.x[i]; py = r.y[i]; let c = r.on[i] ? 1 : 0; if (!dx) c |= 16; else if (Math.abs(dx) < 256) { c |= dx > 0 ? 18 : 2; X.u8(Math.abs(dx)) } else X.u16(dx); if (!dy) c |= 32; else if (Math.abs(dy) < 256) { c |= dy > 0 ? 36 : 4; Y.u8(Math.abs(dy)) } else Y.u16(dy); f.push(i === 0 && r.over ? c | 64 : c) }
  for (let i = 0; i < f.length;) { let k = 1; while (i + k < f.length && f[i + k] === f[i] && k < 256) k++; if (k > 2) o.u8(f[i] | 8, k - 1); else for (let q = 0; q < k; q++) o.u8(f[i]); i += k }
  return o.put(X.done()).put(Y.done()).done()
}
/** One letter that others are put together from: where it is used, moved and bent. */
export interface Part { g: number; m: [number, number, number, number, number, number]; flags: number; /** Two points that are to meet, in place of a distance. */ meet?: [number, number] }
/** Reads the parts from `o` on. Also gives where they end. */
export function readParts(b: Uint8Array, o = 10): { parts: Part[]; end: number; code: boolean } {
  const v = viewOf(b), parts: Part[] = []; let f: number, code = false
  do { f = v.getUint16(o); const g = v.getUint16(o + 2), m: Part['m'] = [1, 0, 0, 1, 0, 0]; o += 4; let p: number, q: number; if (f & 1) { p = f & 2 ? v.getInt16(o) : v.getUint16(o); q = f & 2 ? v.getInt16(o + 2) : v.getUint16(o + 2); o += 4 } else { p = f & 2 ? v.getInt8(o) : b[o]; q = f & 2 ? v.getInt8(o + 1) : b[o + 1]; o += 2 } const s = () => { o += 2; return v.getInt16(o - 2) / 16384 }
    if (f & 8) m[0] = m[3] = s(); else if (f & 64) { m[0] = s(); m[3] = s() } else if (f & 128) { m[0] = s(); m[1] = s(); m[2] = s(); m[3] = s() } if (f & 2) { m[4] = p; m[5] = q } parts.push({ g, m, flags: f, ...(f & 2 ? {} : { meet: [p, q] as [number, number] }) }); if (f & 256) code = true } while (f & 32)
  return { parts, end: o, code }
}
export function writeParts(parts: Part[], box: number[]): Bytes {
  const o = new Out(); o.u16(-1, ...box)
  parts.forEach((p, i) => { const [a, b, c, d, x, y] = p.m, [s, t] = p.meet ?? [Math.round(x), Math.round(y)], small = p.meet ? s < 256 && t < 256 : Math.abs(s) < 128 && Math.abs(t) < 128, fix = (n: number) => Math.round(Math.max(-2, Math.min(1.99993, n)) * 16384); let f = (p.flags & 0x1e04) | (p.meet ? 0 : 2) | (small ? 0 : 1) | (i < parts.length - 1 ? 32 : 0); const bent = b || c ? 128 : a !== d ? 64 : a !== 1 ? 8 : 0; f |= bent; o.u16(f, p.g); if (small) o.u8(s, t); else o.u16(s, t); if (bent === 128) o.u16(fix(a), fix(b), fix(c), fix(d)); else if (bent === 64) o.u16(fix(a), fix(d)); else if (bent) o.u16(fix(a)) })
  return o.done()
}
export function locaOf(pieces: Uint8Array[]): { glyf: Bytes; loca: Bytes; long: boolean } {
  let n = 0; const at = [0]; for (const p of pieces) { n += (p.length + 3) & ~3; at.push(n) } const glyf = new Uint8Array(n), long = n > 0x1fffc, loca = new Out(); pieces.forEach((p, i) => glyf.set(p, at[i])); for (const a of at) if (long) loca.u32(a); else loca.u16(a / 2); return { glyf, loca: loca.done(), long }
}
export function piecesOf(x: Box): Uint8Array[] {
  const glyf = x.tables.get('glyf')!, l = viewOf(x.tables.get('loca')!), n = viewOf(x.tables.get('maxp')!).getUint16(4), long = viewOf(x.tables.get('head')!).getInt16(50) !== 0, at = (i: number) => { const o = i * (long ? 4 : 2); return o + (long ? 4 : 2) > l.byteLength ? glyf.length : long ? l.getUint32(o) : l.getUint16(o) * 2 }
  return Array.from({ length: n }, (_, i) => { const a = at(i), b = at(i + 1); return b > a && b <= glyf.length ? glyf.subarray(a, b) : glyf.subarray(0, 0) })
}

/** All letters as .woff2 keeps them: every kind of number in a row of its own. */
function folded(x: Box): Bytes {
  const pieces = piecesOf(x), n = pieces.length, count = new Out(), points = new Out(), flags = new Out(), trip = new Out(), comp = new Out(), boxes = new Out(), code = new Out(), has = new Uint8Array(((n + 31) >> 5) << 2), over = new Uint8Array((n + 7) >> 3); let some = false
  const shortTo = (o: Out, v: number) => { if (v < 253) o.u8(v); else if (v < 506) o.u8(255, v - 253); else if (v < 762) o.u8(254, v - 506); else o.u8(253, v >> 8, v) }
  pieces.forEach((p, i) => {
    const v = viewOf(p), k = p.length < 10 ? 0 : v.getInt16(0); if (!k) { count.u16(0); return } const own = [2, 4, 6, 8].map((o) => v.getInt16(o)), bbox = () => { has[i >> 3] |= 0x80 >> (i & 7); boxes.u16(...own) }
    if (k < 0) { const r = readParts(p); count.u16(-1); comp.put(p.subarray(10, r.end)); if (r.code) { const len = v.getUint16(r.end); shortTo(trip, len); code.put(p.subarray(r.end + 2, r.end + 2 + len)) } bbox(); return }
    const r = readRaw(p); count.u16(k); if (r.over) { over[i >> 3] |= 0x80 >> (i & 7); some = true } let last = -1; for (const e of r.ends) { shortTo(points, e - last); last = e }
    let px = 0, py = 0; for (let q = 0; q < r.x.length; q++) {
      const dx = r.x[q] - px, dy = r.y[q] - py, a = Math.abs(dx), b = Math.abs(dy), on = r.on[q] ? 0 : 128, sx = dx < 0 ? 0 : 1, sy = dy < 0 ? 0 : 1, s = sx + 2 * sy; px = r.x[q]; py = r.y[q]
      if (!dx && b < 1280) { flags.u8(on + ((b & 0xf00) >> 7) + sy); trip.u8(b) } else if (!dy && a < 1280) { flags.u8(on + 10 + ((a & 0xf00) >> 7) + sx); trip.u8(a) } else if (a < 65 && b < 65) { flags.u8(on + 20 + ((a - 1) & 0x30) + (((b - 1) & 0x30) >> 2) + s); trip.u8((((a - 1) & 15) << 4) | ((b - 1) & 15)) }
      else if (a < 769 && b < 769) { flags.u8(on + 84 + 12 * (((a - 1) & 0x300) >> 8) + (((b - 1) & 0x300) >> 6) + s); trip.u8(a - 1, b - 1) } else if (a < 4096 && b < 4096) { flags.u8(on + 120 + s); trip.u8(a >> 4, ((a & 15) << 4) | (b >> 8), b) } else { flags.u8(on + 124 + s); trip.u8(a >> 8, a, b >> 8, b) }
    }
    shortTo(trip, r.code.length); code.put(r.code); if (around(r).some((c, j) => c !== own[j])) bbox()
  })
  const long = viewOf(x.tables.get('head')!).getInt16(50) !== 0, o = new Out(); o.u16(0, some ? 1 : 0, n, long ? 1 : 0).u32(count.n, points.n, flags.n, trip.n, comp.n, has.length + boxes.n, code.n); for (const s of [count, points, flags, trip, comp]) o.put(s.done()); o.put(has).put(boxes.done()).put(code.done()); if (some) o.put(over); return o.done()
}
function unfold(b: Bytes): { glyf: Bytes; loca: Bytes; lefts: Int16Array; long: boolean } {
  const v = viewOf(b), n = v.getUint16(4), sizes = [0, 1, 2, 3, 4, 5, 6].map((i) => v.getUint32(8 + i * 4)), at: number[] = []; let o = 36; for (const s of sizes) { at.push(o); o += s } const over = v.getUint16(2) & 1 ? o : 0; let [count, points, flag, trip, comp, , code] = at; const has = at[5]; let boxes = has + (((n + 31) >> 5) << 2); const short = (p: 'points' | 'trip') => { const next = () => b[p === 'points' ? points++ : trip++], c = next(); return c === 253 ? (next() << 8) | next() : c === 255 ? next() + 253 : c === 254 ? next() + 506 : c }
  const pieces: Uint8Array[] = [], lefts = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    const k = v.getInt16(count); count += 2; let box: [number, number, number, number] | undefined; if (b[has + (i >> 3)] & (0x80 >> (i & 7))) { box = [0, 2, 4, 6].map((q) => v.getInt16(boxes + q)) as typeof box; boxes += 8 }
    if (!k) { pieces.push(new Uint8Array(0)); continue }
    if (k < 0) { const r = readParts(b, comp), q = new Out(); q.u16(-1, ...(box ?? [0, 0, 0, 0])).put(b.subarray(comp, r.end)); comp = r.end; if (r.code) { const len = short('trip'); q.u16(len).put(b.subarray(code, code + len)); code += len } lefts[i] = box?.[0] ?? 0; pieces.push(q.done()); continue }
    const r: Raw = { ends: [], on: [], x: [], y: [], code: b, over: over > 0 && (b[over + (i >> 3)] & (0x80 >> (i & 7))) !== 0 }; let e = -1, x = 0, y = 0; for (let q = 0; q < k; q++) r.ends.push((e += short('points')))
    for (let q = 0; q <= e; q++) {
      let f = b[flag++]; r.on.push(f < 128); f &= 127; const sg = (s: number, d: number) => (s & 1 ? d : -d), a = b[trip], c = b[trip + 1], d = b[trip + 2]; let dx = 0, dy = 0
      if (f < 10) { dy = sg(f, ((f & 14) << 7) + a); trip++ } else if (f < 20) { dx = sg(f, (((f - 10) & 14) << 7) + a); trip++ } else if (f < 84) { const z = f - 20; dx = sg(f, 1 + (z & 0x30) + (a >> 4)); dy = sg(f >> 1, 1 + ((z & 12) << 2) + (a & 15)); trip++ } else if (f < 120) { const z = f - 84; dx = sg(f, 1 + (Math.floor(z / 12) << 8) + a); dy = sg(f >> 1, 1 + (((z % 12) >> 2) << 8) + c); trip += 2 } else if (f < 124) { dx = sg(f, (a << 4) + (c >> 4)); dy = sg(f >> 1, ((c & 15) << 8) + d); trip += 3 } else { dx = sg(f, (a << 8) + c); dy = sg(f >> 1, (d << 8) + b[trip + 3]); trip += 4 }
      r.x.push((x += dx)); r.y.push((y += dy))
    }
    const len = short('trip'); r.code = b.subarray(code, code + len); code += len; box ??= around(r); lefts[i] = box[0]; pieces.push(writeRaw(r, box))
  }
  return { ...locaOf(pieces), lefts }
}
