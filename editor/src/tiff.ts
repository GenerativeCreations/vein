/**
 * TIFF pictures, which browsers do not know: read with every page, and written back. Pages nobody changed are copied as
 * they are, and so are the pixels of a changed page that still look the same: 16 bits stay 16 bits, inks stay inks.
 */
import { Unzlib, unzlibSync, zlibSync } from 'fflate'
import { toBase64, type Bytes } from './kit'
import { toneOf } from './icc'
import { colors, make, type Flat, type Made } from './samples'
import { glue, type Scan, type Sheet } from './scan'
import { fax, lzw, packBits, unfax, unlzw, unpackBits } from './squeeze'

interface Tag { type: number; n: number; at: number }
type Dir = Map<number, Tag>
interface File { b: Bytes; v: DataView; le: boolean; big: boolean; pages: { dir: Dir; small: Dir[] }[] }
const SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4, 16: 8, 17: 8, 18: 8 }
const DAMAGED = 'This TIFF is damaged and did not open.'

function parse(b: Bytes): File {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0x49, big = v.getUint16(2, le) === 43, pages: File['pages'] = [], seen = new Set<number>()
  let at = big ? Number(v.getBigUint64(8, le)) : v.getUint32(4, le)
  while (at > 0 && at < b.length && !seen.has(at) && seen.size < 20000) {
    seen.add(at)
    const { dir, next } = dirAt({ b, v, le, big } as File, at)
    const f = { b, v, le, big, pages } as File
    // Smaller copies for a quick look follow the page they belong to.
    if (one(f, dir, 256)) { if (one(f, dir, 254) & 1 && pages.length) pages[pages.length - 1].small.push(dir); else pages.push({ dir, small: [] }) }
    at = next
  }
  if (!pages.length) throw new Error(DAMAGED)
  return { b, v, le, big, pages }
}
function dirAt({ b, v, le, big }: File, at: number): { dir: Dir; next: number } {
  const n = big ? Number(v.getBigUint64(at, le)) : v.getUint16(at, le), dir: Dir = new Map(), step = big ? 20 : 12, room = big ? 8 : 4
  let o = at + (big ? 8 : 2)
  for (let i = 0; i < n && o + step <= b.length; i++, o += step) {
    const type = v.getUint16(o + 2, le), k = big ? Number(v.getBigUint64(o + 4, le)) : v.getUint32(o + 4, le), z = SIZE[type], val = o + step - room
    if (!z) continue
    const from = z * k > room ? (big ? Number(v.getBigUint64(val, le)) : v.getUint32(val, le)) : val
    // Some programs say a thing twice, and mean both.
    let id = v.getUint16(o, le)
    while (dir.has(id)) id += 65536
    if (from + z * k <= b.length) dir.set(id, { type, n: k, at: from })
  }
  return { dir, next: o + room <= b.length ? (big ? Number(v.getBigUint64(o, le)) : v.getUint32(o, le)) : 0 }
}
function list({ b, v, le }: File, d: Dir, id: number): number[] | undefined {
  const t = d.get(id)
  if (!t) return
  const z = SIZE[t.type], get = (o: number) => (t.type === 3 ? v.getUint16(o, le) : t.type === 8 ? v.getInt16(o, le) : t.type === 4 || t.type === 13 ? v.getUint32(o, le) : t.type === 9 ? v.getInt32(o, le) : t.type === 5 ? v.getUint32(o, le) / (v.getUint32(o + 4, le) || 1) : t.type === 11 ? v.getFloat32(o, le) : t.type === 12 ? v.getFloat64(o, le) : z === 8 ? Number(v.getBigUint64(o, le)) : b[o])
  return Array.from({ length: t.n }, (_, i) => get(t.at + i * z))
}
const one = (f: File, d: Dir, id: number, or = 0) => list(f, d, id)?.[0] ?? or
const raw = (f: File, d: Dir, id: number) => { const t = d.get(id); return t && f.b.subarray(t.at, t.at + t.n * SIZE[t.type]) }
const turnOf = (f: File, d: Dir) => { const t = one(f, d, 274, 1); return t >= 1 && t <= 8 ? t : 1 }
const swap16 = (d: Uint8Array) => { for (let i = 0; i + 1 < d.length; i += 2) { const t = d[i]; d[i] = d[i + 1]; d[i + 1] = t } }
const backwards = (b: Uint8Array) => b.map((x) => { x = ((x & 0x55) << 1) | ((x >> 1) & 0x55); x = ((x & 0x33) << 2) | ((x >> 2) & 0x33); return ((x & 15) << 4) | (x >> 4) })

function segments(f: File, d: Dir) { const tiled = d.has(322) || d.has(324), at = list(f, d, tiled ? 324 : 273) ?? [], long = list(f, d, tiled ? 325 : 279) ?? []; return { tiled, parts: at.map((a, i) => f.b.subarray(a, a + (long[i] ?? f.b.length))) } }
/** A piece of a picture that is a JPEG of its own, with the tables all pieces share and a word on its colors. */
function jpegPiece(f: File, d: Dir, p: Uint8Array): Uint8Array {
  const tables = raw(f, d, 347), rgb = one(f, d, 262) === 2 && one(f, d, 277, 1) >= 3
  const say = rgb ? [new Uint8Array([0xff, 0xee, 0, 14, 0x41, 0x64, 0x6f, 0x62, 0x65, 0, 100, 0, 0, 0, 0, 0])] : []
  return glue([p.subarray(0, 2), ...say, ...(tables && tables.length > 4 ? [tables.subarray(2, tables.length - 2)] : []), p.subarray(2)])
}
type Piece = { w: number; h: number; c: Uint8ClampedArray }

/** `jpegs`: the pieces a browser unpacked beforehand. */
function unpack(f: File, d: Dir, jpegs?: Piece[]): Flat {
  const t = (k: number, or = 0) => one(f, d, k, or), W = t(256), H = t(257), how = t(259, 1), { tiled, parts } = segments(f, d)
  let kind = t(262, how >= 2 && how <= 4 ? 0 : t(277, 1) > 2 ? 2 : 1), ch = t(277, 1), bits = t(258, 1), form = t(339, 1)
  if (!W || !H || !parts.length) throw new Error(DAMAGED)
  if (W * H > 150e6) throw new Error('This picture is larger than Vein can edit. The limit is 150 megapixels.')
  if (ch > 512 || W * H * ch > 1e9) throw new Error(DAMAGED)
  const apart = t(284, 1) === 2 && ch > 1, extra = list(f, d, 338) ?? []
  const base = kind === 5 ? t(334, 4) : kind === 2 || kind === 6 || kind === 8 || kind === 9 ? 3 : 1, map = kind === 3 ? list(f, d, 320) : undefined
  if (jpegs) { const c = ch >= 3 ? 3 : 1; kind = c === 3 ? 2 : t(262, 1) === 0 ? 0 : 1; ch = c; bits = 8; form = 1 }
  if (![1, 2, 4, 8, 16, 32].includes(bits) || (kind > 6 && kind !== 8) || kind === 4 || (kind === 6 && !jpegs && (list(f, d, 530) ?? [2, 2]).some((x) => x !== 1)) || (kind === 2 && ch < 3)) throw new Error('This TIFF holds its colors in a way Vein cannot read.')
  const real = form === 3, signed = form === 2, n = W * H * ch
  const out = real ? new Float32Array(n) : bits === 32 ? (signed ? new Int32Array(n) : new Uint32Array(n)) : bits === 16 ? (signed ? new Int16Array(n) : new Uint16Array(n)) : new Uint8Array(n)
  const tw = tiled ? t(322) : W, th = tiled ? t(323) : Math.min(t(278, H) || H, H), across = Math.ceil(W / tw), down = Math.ceil(H / th), sam = apart ? 1 : ch, row = Math.ceil((tw * sam * bits) / 8), step = bits / 8, pred = t(317, 1), fo = t(266, 1)
  if (!(tw > 0 && th > 0 && tw * th * sam <= 600e6)) throw new Error(DAMAGED)
  for (let q = 0; q < parts.length && q < across * down * (apart ? ch : 1); q++) {
    const plane = apart ? Math.floor(q / (across * down)) : 0, cell = q % (across * down), x0 = (cell % across) * tw, y0 = Math.floor(cell / across) * th, rows = tiled ? th : Math.min(th, H - y0), size = row * rows, wide = Math.min(tw, W - x0)
    if (plane >= ch) break
    if (jpegs) {
      const j = jpegs[q]
      for (let y = 0; j && y < Math.min(rows, j.h) && y0 + y < H; y++) for (let x = 0; x < Math.min(wide, j.w); x++) { const p = (y * j.w + x) * 4, o = ((y0 + y) * W + x0 + x) * ch; if (apart) out[o + plane] = j.c[p]; else for (let s = 0; s < ch; s++) out[o + s] = j.c[p + s] }
      continue
    }
    let b = parts[q]
    if (fo === 2 && how !== 5 && how !== 8) b = backwards(b)
    const s = how === 1 ? b.slice(0, size) : how === 5 ? unlzw(b, size) : how === 32773 ? unpackBits(b, size) : how === 8 || how === 32946 ? inflate(b, size) : how >= 2 && how <= 4 ? unfax(b, tw, rows, how, how === 3 && (t(292) & 1) === 1) : null
    if (!s) throw new Error(`This TIFF is packed in a way Vein cannot read (number ${how}).`)
    if (pred === 2 && bits === 16 && !f.le) swap16(s)
    const u = bits === 16 ? new Uint16Array(s.buffer, s.byteOffset, s.length >> 1) : null, sv = new DataView(s.buffer, s.byteOffset, s.length), le = pred === 3 ? false : f.le
    for (let y = 0; y < rows && y0 + y < H; y++) {
      const r = y * row, o = ((y0 + y) * W + x0) * ch + plane
      if (r + row > s.length) break
      if (pred === 2 && bits === 8) for (let i = sam; i < row; i++) s[r + i] += s[r + i - sam]
      if (pred === 2 && u) for (let i = sam, k = r >> 1; i < row >> 1; i++) u[k + i] += u[k + i - sam]
      if (pred === 2 && bits === 32) for (let i = sam; i < tw * sam; i++) sv.setInt32(r + i * 4, sv.getInt32(r + i * 4, le) + sv.getInt32(r + (i - sam) * 4, le), le)
      if (pred === 3) { for (let i = sam; i < row; i++) s[r + i] += s[r + i - sam]; const c = s.slice(r, r + row), m = tw * sam; for (let i = 0; i < m; i++) for (let k = 0; k < step; k++) s[r + i * step + k] = c[k * m + i] }
      const swapped = pred === 2 && bits === 16 ? true : le
      for (let i = 0; i < wide; i++) for (let c = 0; c < sam; c++) {
        const k = i * sam + c, to = apart ? o + i * ch : o + k
        out[to] = bits === 8 ? (signed ? s[r + k] ^ 128 : s[r + k]) : bits < 8 ? (s[r + ((k * bits) >> 3)] >> (8 - bits - ((k * bits) & 7))) & ((1 << bits) - 1) : bits === 16 ? (real ? half(sv.getUint16(r + k * 2, swapped)) : signed ? sv.getInt16(r + k * 2, swapped) : sv.getUint16(r + k * 2, swapped)) : real ? sv.getFloat32(r + k * 4, le) : signed ? sv.getInt32(r + k * 4, le) : sv.getUint32(r + k * 4, le)
      }
    }
  }
  const at = ch > base && !jpegs ? extra.findIndex((x) => x === 1 || x === 2) : -1, clear = at >= 0 && base + at < ch ? base + at : -1
  let lo = 0, hi = bits < 8 ? (1 << bits) - 1 : bits === 8 ? 255 : bits === 16 ? 65535 : 1
  if (kind < 2 && (real || signed || bits === 32)) { lo = Infinity; hi = -Infinity; for (let i = 0; i < n; i += ch) { const x = out[i]; if (x < lo) lo = x; if (x > hi) hi = x } if (real && lo >= 0 && hi <= 1) { lo = 0; hi = 1 } if (!(hi > lo)) hi = lo + 1 }
  const fl: Flat = { w: W, h: H, ch, deep: bits, kind, real, signed, d: out, clear, mixed: at >= 0 && extra[at] === 1, map, tone: kind === 5 || kind === 8 ? null : toneOf(raw(f, d, 34675)), lo, hi }
  return upright(fl, turnOf(f, d))
}
const inflate = (b: Uint8Array, size: number) => { const o = new Uint8Array(size); try { const r = unzlibSync(b, { out: o }); return r.length >= size ? r : o } catch { o.fill(0) }
  // A damaged strip shows as far as it goes, like a damaged strip of any other kind.
  let at = 0; try { new Unzlib((d) => { o.set(d.subarray(0, size - at), at); at = Math.min(size, at + d.length) }).push(b) } catch { /* the rest stays empty */ }
  return o
}
const half = (x: number) => { const e = (x >> 10) & 31, m = x & 1023; return (x & 32768 ? -1 : 1) * (e === 0 ? m * 2 ** -24 : e === 31 ? (m ? 0 : 65504) : (1 + m / 1024) * 2 ** (e - 15)) }
function upright(f: Flat, turn: number): Flat {
  if (turn === 1) return f
  const { w, h, ch, d } = f, side = turn > 4, W = side ? h : w, H = side ? w : h, o = new (d.constructor as Uint8ArrayConstructor)(d.length)
  for (let y = 0, k = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = side ? y : x, b = side ? x : y, sx = turn === 2 || turn === 3 || turn === 7 || turn === 8 ? w - 1 - a : a, sy = turn === 3 || turn === 4 || turn === 6 || turn === 7 ? h - 1 - b : b
    for (let s = 0, p = (sy * w + sx) * ch; s < ch; s++) o[k++] = d[p + s]
  }
  return { ...f, w: W, h: H, d: o }
}
/** Facts about how the old pixels lay, which a changed page tells anew. Small copies of it and layers would show the old picture. */
const PIXELS = new Set([254, 256, 257, 258, 259, 262, 263, 266, 273, 274, 277, 278, 279, 280, 281, 284, 288, 289, 290, 291, 292, 293, 297, 301, 317, 318, 319, 320, 321, 322, 323, 324, 325, 330, 332, 333, 334, 336, 338, 339, 340, 341, 347, 512, 513, 514, 515, 517, 518, 519, 520, 521, 529, 530, 531, 532, 37724])
const INNER = new Set([330, 34665, 34853, 40965])

class Out {
  parts: Uint8Array[] = []; at: number
  constructor(readonly le: boolean, readonly big: boolean) { const h = new Uint8Array(big ? 16 : 8), v = new DataView(h.buffer); h[0] = h[1] = le ? 0x49 : 0x4d; v.setUint16(2, big ? 43 : 42, le); if (big) v.setUint16(4, 8, le); this.parts.push(h); this.at = h.length }
  add(b: Uint8Array): number { const at = this.at; this.parts.push(b); this.at += b.length; if (this.at & 1) { this.parts.push(new Uint8Array(1)); this.at++ } if (!this.big && this.at > 0xfffffff0) throw new Error('This TIFF would be larger than 4 GB, which the format cannot hold.'); return at }
  num(type: number, list: number[]): { type: number; n: number; b: Uint8Array } {
    const z = SIZE[type], b = new Uint8Array(z * list.length), v = new DataView(b.buffer), le = this.le
    list.forEach((x, i) => { const o = i * z; if (z === 1) b[o] = x; else if (type === 3) v.setUint16(o, x, le); else if (type === 5) { v.setUint32(o, x, le); v.setUint32(o + 4, 1, le) } else if (z === 8) v.setBigUint64(o, BigInt(x), le); else v.setUint32(o, x, le) })
    return { type, n: list.length, b }
  }
  /** Writes the list of facts and tells where it lies and where the address of the next goes. */
  dir(tags: Map<number, { type: number; n: number; b: Uint8Array }>): { at: number; next: [Uint8Array, number] } {
    const rows = [...tags].sort((a, b) => (a[0] & 65535) - (b[0] & 65535) || a[0] - b[0]), room = this.big ? 8 : 4, step = this.big ? 20 : 12, head = this.big ? 8 : 2, o = new Uint8Array(head + rows.length * step + room), v = new DataView(o.buffer), le = this.le
    if (this.big) v.setBigUint64(0, BigInt(rows.length), le); else v.setUint16(0, rows.length, le)
    rows.forEach(([id, t], i) => {
      const p = head + i * step
      v.setUint16(p, id & 65535, le); v.setUint16(p + 2, t.type, le)
      if (this.big) v.setBigUint64(p + 4, BigInt(t.n), le); else v.setUint32(p + 4, t.n, le)
      if (t.b.length <= room) o.set(t.b, p + step - room); else if (this.big) v.setBigUint64(p + 12, BigInt(this.add(t.b)), le); else v.setUint32(p + 8, this.add(t.b), le)
    })
    return { at: this.add(o), next: [o, o.length - room] }
  }
  link(spot: [Uint8Array, number] | null, at: number) { const [b, o] = spot ?? [this.parts[0], this.big ? 8 : 4], v = new DataView(b.buffer); if (this.big) v.setBigUint64(o, BigInt(at), this.le); else v.setUint32(o, at, this.le) }
  done(): Bytes { return glue(this.parts) }
}
type Tags = Map<number, { type: number; n: number; b: Uint8Array }>
/** All facts of a page as they are, with what they point to. */
function copied(f: File, d: Dir, o: Out, skip: Set<number>, deep = 0): Tags {
  const out: Tags = new Map()
  for (const [id, t] of d) {
    if (skip.has(id & 65535) || id === 288 || id === 289) continue
    if ((INNER.has(id) || t.type === 13 || t.type === 18) && deep < 4) { out.set(id, o.num(t.type, list(f, d, id)!.map((at) => (at > 0 && at < f.b.length ? o.dir(copied(f, dirAt(f, at).dir, o, new Set(), deep + 1)).at : 0)))); continue }
    if (id === 34377) { const b = withoutSmall(raw(f, d, id)!, skip.size > 0); out.set(id, { type: t.type, n: b.length / SIZE[t.type], b }); continue }
    out.set(id, { type: t.type, n: t.n, b: raw(f, d, id)! })
  }
  for (const [at, long] of [[273, 279], [324, 325]]) if (!skip.has(at) && d.has(at)) { const n = list(f, d, long) ?? []; out.set(at, o.num(f.big ? 16 : 4, list(f, d, at)!.map((a, i) => o.add(f.b.subarray(a, a + (n[i] ?? 0)))))) }
  return out
}
/** Photoshop's notes, without the small picture of how the page looked. */
function withoutSmall(b: Uint8Array, changed: boolean): Uint8Array {
  if (!changed) return b
  const keep: Uint8Array[] = []
  for (let i = 0; i + 12 <= b.length && b[i] === 0x38;) { const n = b[i + 6], a = i + 6 + ((n + 2) & ~1), size = ((b[a] << 24) | (b[a + 1] << 16) | (b[a + 2] << 8) | b[a + 3]) >>> 0, end = a + 4 + ((size + 1) & ~1), id = (b[i + 4] << 8) | b[i + 5]; if (id !== 1033 && id !== 1036) keep.push(b.subarray(i, end)); i = end }
  return glue(keep)
}
const old = (f: File, d: Dir) => one(f, d, 259, 1) === 6 || d.has(513)

function put2(f: File | null, d: Dir | null, m: Made, o: Out): Tags {
  const tags: Tags = f && d ? copied(f, d, o, PIXELS) : new Map(), was = f && d ? one(f, d, 259, 1) : 5
  const two = m.deep === 1 && m.ch === 1, how = two && was >= 2 && was <= 4 ? 4 : was === 1 || was === 5 || was === 32773 || was === 32946 ? was : 8, pred = (how === 5 || how === 8 || how === 32946) && (m.deep === 8 || m.deep === 16) && m.form !== 3 && !m.map ? 2 : 1
  const row = Math.ceil((m.w * m.ch * m.deep) / 8), rps = how === 4 ? m.h : Math.max(1, Math.min(m.h, Math.ceil(262144 / row))), at: number[] = [], long: number[] = [], z = m.deep / 8
  for (let y = 0; y < m.h; y += rps) {
    const rows = Math.min(rps, m.h - y), b = new Uint8Array(row * rows), v = new DataView(b.buffer), n = m.w * m.ch
    for (let r = 0; r < rows; r++) {
      const q = (y + r) * n, p = r * row
      if (m.deep === 8) { b.set((m.d as Uint8Array).subarray(q, q + n), p); if (m.form === 2) for (let i = 0; i < n; i++) b[p + i] ^= 128; if (pred === 2) for (let i = n - 1; i >= m.ch; i--) b[p + i] -= b[p + i - m.ch] }
      else if (m.deep < 8) for (let i = 0; i < n; i++) b[p + ((i * m.deep) >> 3)] |= m.d[q + i] << (8 - m.deep - ((i * m.deep) & 7))
      else for (let i = 0; i < n; i++) { const x = m.d[q + i] - (pred === 2 && i >= m.ch ? m.d[q + i - m.ch] : 0), a = p + i * z; if (m.deep === 16) v.setUint16(a, m.form === 3 ? toHalf(x) : x & 65535, o.le); else if (m.form === 3) v.setFloat32(a, x, o.le); else v.setUint32(a, x >>> 0, o.le) }
    }
    const s = how === 1 ? b : how === 4 ? fax(b, m.w) : how === 5 ? lzw(b) : how === 32773 ? packBits(b, row) : zlibSync(b, { level: 5 })
    at.push(o.add(s)); long.push(s.length)
  }
  const num = (id: number, type: number, ...x: number[]) => tags.set(id, o.num(type, x))
  num(256, 4, m.w); num(257, 4, m.h); num(258, 3, ...Array(m.ch).fill(m.deep)); num(259, 3, how); num(262, 3, m.kind); tags.set(273, o.num(o.big ? 16 : 4, at)); num(277, 3, m.ch); num(278, 4, rps); tags.set(279, o.num(4, long)); num(284, 3, 1)
  if (pred === 2) num(317, 3, 2)
  if (m.form !== 1) num(339, 3, ...Array(m.ch).fill(m.form))
  const base = m.kind === 5 ? 4 : m.kind < 2 || m.kind === 3 ? 1 : 3
  if (m.ch > base) num(338, 3, ...Array.from({ length: m.ch - base }, (_, i) => (base + i === m.clear ? (m.mixed ? 1 : 2) : 0)))
  if (m.map) { const t = d!.get(320)!; tags.set(320, { type: t.type, n: t.n, b: raw(f!, d!, 320)! }) }
  if (m.kind === 5) num(332, 3, 1)
  // A color profile is for one kind of color. It goes when the page became another.
  const icc = tags.get(34675)?.b
  if (m.plain) tags.delete(34675)
  else if (icc && icc.length > 20 && String.fromCharCode(...icc.subarray(16, 20)) !== (m.kind === 5 ? 'CMYK' : m.kind < 2 ? 'GRAY' : 'RGB ')) tags.delete(34675)
  if (!tags.has(282)) { num(282, 5, 72); num(283, 5, 72); num(296, 3, 2) }
  return tags
}
const toHalf = (x: number) => { if (x === 0) return 0; const s = x < 0 ? 32768 : 0; x = Math.min(65504, Math.abs(x)); const e = Math.max(-14, Math.floor(Math.log2(x))); const m = Math.round((x / 2 ** e) * 1024); return e === -14 && m < 1024 ? s | m : m >= 2048 ? s | ((e + 16) << 10) : s | ((e + 15) << 10) | (m - 1024) }

/** `see`: unpacks a JPEG, which the browser does. */
export function openTiff(b: Bytes, see: (jpeg: Uint8Array) => Promise<Piece>): Scan {
  const f = parse(b), flat = async (i: number) => { const d = f.pages[i].dir, how = one(f, d, 259, 1); return unpack(f, d, how === 7 ? await Promise.all(segments(f, d).parts.map((p) => see(jpegPiece(f, d, p)))) : how === 6 ? [await see(oldJpeg(f, d))] : undefined) }
  const plainly = async (i: number): Promise<Sheet> => { const p = await flat(i), c = colors(p); return { same: false, w: p.w, h: p.h, rgba: () => c, spot: () => null, kept: () => null } }
  return {
    kind: 'tif', what: 'Page', list: f.pages.map(({ dir }, i) => { const side = turnOf(f, dir) > 4, w = one(f, dir, 256), h = one(f, dir, 257), n = dir.has(285) ? text(raw(f, dir, 285)!) : ''; return { w: side ? h : w, h: side ? w : h, name: n || `Page ${i + 1}` } }),
    open: async (i) => colors(await flat(i)),
    loses: f.pages.some((p) => p.dir.has(37724)) ? 'This TIFF also holds the layers of Photoshop. Saving a change keeps only the picture as you see it here.' : undefined,
    note: (i) => { const d = f.pages[i].dir, n = one(f, d, 258, 1), k = one(f, d, 262, 1); return n === 1 ? 'black and white' : `${n} bits${one(f, d, 339, 1) === 3 ? ', fractions' : ''}${k === 5 ? ', CMYK' : k === 8 ? ', Lab' : k === 3 ? ', color table' : ''}` },
    async write(sheets) {
      const o = new Out(f.le, f.big)
      let spot: [Uint8Array, number] | null = null
      for (const [i, s] of sheets.entries()) {
        const page = s.from === undefined ? null : f.pages[s.from], d = page?.dir ?? null, whole = s.same && d && !old(f, d)
        const all: Tags[] = whole ? [copied(f, d, o, new Set())] : [put2(f, d ?? f.pages[0].dir, make(page && s.same ? await plainly(s.from!) : s, page && !s.same ? await flat(s.from!) : null), o)]
        if (!whole && !d) for (const id of [269, 270, 285, 306, 34665, 34853]) all[0].delete(id)
        if (whole) for (const x of page!.small) all.push(copied(f, x, o, new Set()))
        if (sheets.length > 1 || all[0].has(297)) { all[0].set(297, o.num(3, [i, sheets.length])); if (!all[0].has(254)) all[0].set(254, o.num(4, [2])) } else if (f.pages.length > 1) all[0].delete(254)
        for (const t of all) { const r = o.dir(t); o.link(spot, r.at); spot = r.next }
      }
      return o.done()
    },
  }
}
const text = (b: Uint8Array) => new TextDecoder('latin1').decode(b).replace(/\0.*$/s, '').trim()
/** The first way TIFFs held JPEGs. Only the kind with one whole JPEG inside is known here. */
function oldJpeg(f: File, d: Dir): Uint8Array { const at = one(f, d, 513) || one(f, d, 273), b = f.b.subarray(at, at + (one(f, d, 514) || f.b.length)); if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error('This TIFF is packed in a way Vein cannot read (number 6).'); return b }
/** A new TIFF with these pages. */
export function newTiff(sheets: Sheet[]): Bytes {
  const o = new Out(true, false)
  let spot: [Uint8Array, number] | null = null
  sheets.forEach((s, i) => { const t = put2(null, null, make(s, null), o); if (sheets.length > 1) { t.set(254, o.num(4, [2])); t.set(297, o.num(3, [i, sheets.length])) } const r = o.dir(t); o.link(spot, r.at); spot = r.next })
  return o.done()
}
/** An address for the picture, or '' when it is of a kind that is not known here. For pictures inside documents. */
export function tiff(b: Uint8Array): string {
  try {
    const f = parse(b as Bytes), d = f.pages[0].dir, { parts } = segments(f, d), how = one(f, d, 259, 1)
    if ((how === 7 && parts.length === 1) || how === 6) return `data:image/jpeg;base64,${toBase64(how === 6 ? oldJpeg(f, d) : jpegPiece(f, d, parts[0]))}`
    const p = unpack(f, d), c = document.createElement('canvas'); c.width = p.w; c.height = p.h
    c.getContext('2d')!.putImageData(new ImageData(colors(p) as Uint8ClampedArray<ArrayBuffer>, p.w, p.h), 0, 0)
    return c.toDataURL('image/png')
  } catch (e) { console.warn('tiff', e); return '' }
}
