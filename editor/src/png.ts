/** PNG pictures, still and moving, with all their bits, color tables, profiles and notes. Browsers write only the plainest kind. */
import { Unzlib, unzlibSync } from 'fflate'
import type { Bytes } from './kit'
import { changes, filmOf, type Shot } from './film'
import { toneOf, tones } from './icc'
import { colors, make, type Flat, type Made } from './samples'
import { exact, glue, squash, unsquash, type Scan, type Sheet } from './scan'

interface Chunk { type: string; d: Uint8Array; at: number }
const text = (b: Uint8Array) => String.fromCharCode(...b), LANES = [1, 0, 3, 1, 2, 0, 4]
let table: Uint32Array | null = null
function sum(b: Uint8Array): number {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
  let c = -1
  for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8)
  return ~c >>> 0
}
function chunk(type: string, d: Uint8Array): Uint8Array {
  const o = new Uint8Array(12 + d.length), v = new DataView(o.buffer)
  v.setUint32(0, d.length); for (let i = 0; i < 4; i++) o[4 + i] = type.charCodeAt(i)
  o.set(d, 8); v.setUint32(8 + d.length, sum(o.subarray(4, 8 + d.length))); return o
}
function chunks(b: Bytes): Chunk[] {
  const v = new DataView(b.buffer, b.byteOffset, b.length), out: Chunk[] = []
  for (let i = 8; i + 8 <= b.length;) { const n = v.getUint32(i), type = text(b.subarray(i + 4, i + 8)); out.push({ type, d: b.subarray(i + 8, i + 8 + n), at: i }); i += 12 + n; if (type === 'IEND') break }
  return out
}
/** Rows of bytes back to what they were before each was told by its neighbors. */
function plain(s: Uint8Array, from: number, w: number, h: number, bits: number, to: (y: number, row: Uint8Array) => void): number {
  const row = Math.ceil((w * bits) / 8), step = Math.max(1, bits >> 3)
  let up = new Uint8Array(row), i = from
  for (let y = 0; y < h; y++) {
    const f = s[i++], r = s.subarray(i, i + row); i += row
    if (r.length < row) break
    if (f === 1) for (let x = step; x < row; x++) r[x] += r[x - step]
    else if (f === 2) for (let x = 0; x < row; x++) r[x] += up[x]
    else if (f === 3) for (let x = 0; x < row; x++) r[x] += ((x < step ? 0 : r[x - step]) + up[x]) >> 1
    else if (f === 4) for (let x = 0; x < row; x++) { const a = x < step ? 0 : r[x - step], b = up[x], c = x < step ? 0 : up[x - step], p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); r[x] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
    to(y, r); up = r as Uint8Array<ArrayBuffer>
  }
  return i
}
/** A file that was cut off still shows what came through. */
function what(b: Uint8Array): Uint8Array { const out: Uint8Array[] = []; try { new Unzlib((d) => { out.push(d) }).push(b) } catch { /* as far as it goes */ } if (!out.length) throw new Error('This picture is damaged and did not open.'); return glue(out) }
const PASSES = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]
function numbers(s: Uint8Array, w: number, h: number, ch: number, deep: number, woven: boolean): Uint8Array | Uint16Array {
  const o = deep === 16 ? new Uint16Array(w * h * ch) : new Uint8Array(w * h * ch)
  let at = 0
  for (const [x0, y0, dx, dy] of woven ? PASSES : [[0, 0, 1, 1]]) {
    const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy)
    if (pw <= 0 || ph <= 0) continue
    at = plain(s, at, pw, ph, ch * deep, (y, r) => {
      const q = (y0 + y * dy) * w
      if (deep === 8 && dx === 1) { o.set(r, q * ch); return }
      for (let x = 0, k = 0; x < pw; x++) { const p = (q + x0 + x * dx) * ch; for (let c = 0; c < ch; c++, k++) o[p + c] = deep === 8 ? r[k] : deep === 16 ? (r[k * 2] << 8) | r[k * 2 + 1] : (r[(k * deep) >> 3] >> (8 - deep - ((k * deep) & 7))) & ((1 << deep) - 1) }
    })
  }
  return o
}

export function openPng(b: Bytes): Scan | null {
  const all = chunks(b), head = all[0]
  if (head?.type !== 'IHDR' || head.d.length < 13) return null
  const v = new DataView(head.d.buffer, head.d.byteOffset, 13), W = v.getUint32(0), H = v.getUint32(4), deep = head.d[8], ct = head.d[9], woven = head.d[12] === 1, ch = LANES[ct]
  if (!ch || !W || !H || ![1, 2, 4, 8, 16].includes(deep)) return null
  const get = (t: string) => all.find((c) => c.type === t)?.d, plte = get('PLTE'), trns = get('tRNS'), iccp = get('iCCP'), gama = get('gAMA')
  let tone: Flat['tone'] = null
  try { if (iccp) tone = toneOf(unzlibSync(iccp.subarray(iccp.indexOf(0) + 2))); else if (gama && !get('sRGB')) { const g = new DataView(gama.buffer, gama.byteOffset).getUint32(0) / 100000; if (g > 0.05 && Math.abs(g - 0.45455) > 0.02) { const c = (x: number) => x ** (1 / g); tone = tones([c, c, c], ct === 0 || ct === 4 ? null : [1, 0, 0, 0, 1, 0, 0, 0, 1]) } } } catch { tone = null }
  const flat = async (packed: Uint8Array, w: number, h: number): Promise<Flat> => {
    if (w * h > 150e6) throw new Error('This picture is larger than Vein can edit. The limit is 150 megapixels.')
    let d: Flat['d'] = numbers(await unsquash(packed).catch(() => what(packed)), w, h, ch, deep, woven), n = ch, dp = deep
    // One color that counts as see-through becomes a number of its own for every pixel.
    if (trns && (ct === 0 || ct === 2)) {
      const key = Array.from({ length: ch }, (_, i) => (trns[i * 2] << 8) | trns[i * 2 + 1]), up = deep < 8 ? 255 / ((1 << deep) - 1) : 1, top = deep === 16 ? 65535 : 255, e = deep === 16 ? new Uint16Array(w * h * (ch + 1)) : new Uint8Array(w * h * (ch + 1))
      for (let i = 0, p = 0, q = 0; i < w * h; i++, p += ch) { let same = true; for (let c = 0; c < ch; c++) { if (d[p + c] !== key[c]) same = false; e[q++] = d[p + c] * up } e[q++] = same ? 0 : top }
      d = e; n = ch + 1; dp = Math.max(8, deep)
    }
    const k = plte ? plte.length / 3 : 0, map = ct === 3 ? [0, 1, 2].flatMap((c) => Array.from({ length: k }, (_, i) => plte![i * 3 + c])) : undefined
    return { w, h, ch: n, deep: dp, kind: ct === 3 ? 3 : ct & 2 ? 2 : 1, real: false, signed: false, d, clear: n === 2 ? 1 : n === 4 ? 3 : -1, mixed: false, map, mapA: map && trns ? Array.from({ length: k }, (_, i) => trns[i] ?? 255) : undefined, tone, lo: 0, hi: (1 << dp) - 1 }
  }
  const still = () => flat(glue(all.filter((c) => c.type === 'IDAT').map((c) => c.d)), W, H)
  const act = get('acTL')
  if (act && all.filter((c) => c.type === 'fcTL').length > 1) {
    const shots: Shot[] = []
    let parts: Uint8Array[] | null = null
    for (const c of all) {
      if (c.type === 'fcTL') {
        const q = new DataView(c.d.buffer, c.d.byteOffset, c.d.length), w = q.getUint32(4), h = q.getUint32(8), mine: Uint8Array[] = [], by = q.getUint16(22) || 100
        parts = mine
        shots.push({ x: q.getUint32(12), y: q.getUint32(16), w, h, wait: Math.round((q.getUint16(20) * 1000) / by), leave: c.d[24] === 1 ? 'clear' : c.d[24] === 2 ? 'back' : 'stay', over: c.d[25] === 1, open: async () => colors(await flat(glue(mine), w, h)) })
      } else if (c.type === 'IDAT') parts?.push(c.d); else if (c.type === 'fdAT') parts?.push(c.d.subarray(4))
    }
    const film = filmOf(W, H, shots)
    return { ...film, kind: 'png', loops: new DataView(act.buffer, act.byteOffset).getUint32(4), write: async (list, loops) => moving(list, film.open, loops ?? 0, keep(all, true, false)) }
  }
  return {
    kind: 'png', what: 'Page', list: [{ w: W, h: H, name: 'Picture' }], note: () => (deep === 16 ? '16 bits' : ct === 3 ? 'color table' : ''),
    open: async () => colors(await still()),
    write: async ([s]) => png(make(s, await still()), all),
  }
}
/** What a file says beyond its pixels, before and after them. */
function keep(all: Chunk[], changed: boolean, plain: boolean): { first: Uint8Array[]; then: Uint8Array[]; last: Uint8Array[] } {
  const first: Uint8Array[] = [], then: Uint8Array[] = [], last: Uint8Array[] = []
  let after = false
  for (const c of all) {
    if (c.type === 'IDAT') { after = true; continue }
    // `caBX` vouches for the picture as it was.
    if (/^(IHDR|IEND|PLTE|tRNS|hIST|acTL|fcTL|fdAT|caBX)$/.test(c.type) || (changed && /^(sBIT|bKGD|sPLT)$/.test(c.type)) || (plain && /^(iCCP|gAMA|cHRM|sRGB|cICP)$/.test(c.type))) continue
    (after ? last : /^(iCCP|gAMA|cHRM|sRGB|cICP|sBIT|mDCV|cLLI)$/.test(c.type) ? first : then).push(chunk(c.type, c.d))
  }
  return { first, then, last }
}
const MARK = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])
function header(w: number, h: number, deep: number, ct: number) { const d = new Uint8Array(13), v = new DataView(d.buffer); v.setUint32(0, w); v.setUint32(4, h); d[8] = deep; d[9] = ct; return chunk('IHDR', d) }
/** Each row is told by its neighbors in the way that leaves the smallest numbers. */
function filtered(d: Flat['d'], w: number, h: number, ch: number, deep: number, flat: boolean): Uint8Array {
  const row = Math.ceil((w * ch * deep) / 8), n = w * ch, step = Math.max(1, (ch * deep) >> 3), o = new Uint8Array((row + 1) * h), tries = [0, 1, 2, 4].map(() => new Uint8Array(row))
  let up = new Uint8Array(row), r = new Uint8Array(row)
  for (let y = 0; y < h; y++) {
    const q = y * n
    if (deep === 8) r.set((d as Uint8Array).subarray(q, q + n)); else if (deep === 16) for (let i = 0; i < n; i++) { r[i * 2] = d[q + i] >> 8; r[i * 2 + 1] = d[q + i] & 255 } else { r.fill(0); for (let i = 0; i < n; i++) r[(i * deep) >> 3] |= d[q + i] << (8 - deep - ((i * deep) & 7)) }
    let best = 0
    if (!flat) {
      const [t0, t1, t2, t4] = tries
      let s0 = 0, s1 = 0, s2 = 0, s4 = 0
      for (let x = 0; x < row; x++) {
        const v = r[x], a = x < step ? 0 : r[x - step], b = up[x], c = x < step ? 0 : up[x - step], p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        t0[x] = v; const v1 = (t1[x] = v - a), v2 = (t2[x] = v - b), v4 = (t4[x] = v - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c))
        s0 += v > 127 ? 256 - v : v; const m1 = v1 & 255, m2 = v2 & 255, m4 = v4 & 255; s1 += m1 > 127 ? 256 - m1 : m1; s2 += m2 > 127 ? 256 - m2 : m2; s4 += m4 > 127 ? 256 - m4 : m4
      }
      const least = Math.min(s0, s1, s2, s4); best = least === s4 ? 3 : least === s1 ? 1 : least === s2 ? 2 : 0
    } else tries[0].set(r)
    o[y * (row + 1)] = best === 3 ? 4 : best; o.set(tries[best], y * (row + 1) + 1)
    const t = up; up = r; r = t
  }
  return o
}
async function png(m: Made, old: Chunk[] = []): Promise<Bytes> {
  const ct = m.map ? 3 : (m.kind === 2 ? 2 : 0) + (m.clear >= 0 ? 4 : 0), was = old[0]?.d, data = await squash(filtered(m.d, m.w, m.h, m.ch, m.deep, !!m.map || m.deep < 8)), k = keep(old, !was || was[9] !== ct || was[8] !== m.deep, !!m.plain)
  const table = m.map ? old.filter((c) => c.type === 'PLTE' || c.type === 'tRNS').map((c) => chunk(c.type, c.d)) : []
  return glue([MARK, header(m.w, m.h, m.deep, ct), ...k.first, ...table, ...k.then, chunk('IDAT', data), ...k.last, chunk('IEND', new Uint8Array())])
}
/** A PNG with these colors exactly, also where they are nearly see-through. */
export const newPng = (c: Uint8ClampedArray, w: number, h: number): Promise<Bytes> => { let clear = false; for (let i = 3; i < c.length; i += 4) if (c[i] < 255) { clear = true; break } const n = clear ? 4 : 3, d = clear ? new Uint8Array(c.buffer, c.byteOffset, c.length) : new Uint8Array(w * h * 3); if (!clear) for (let i = 0, p = 0; p < c.length; p += 4) { d[i++] = c[p]; d[i++] = c[p + 1]; d[i++] = c[p + 2] } return png({ w, h, ch: n, deep: 8, kind: 2, form: 1, d, clear: clear ? 3 : -1, mixed: false, rest: 0 }) }
/** Frame after frame, each only where it differs from the one before. */
export async function moving(list: Sheet[], open: Scan['open'], loops: number, k?: ReturnType<typeof keep>): Promise<Bytes> {
  const { w, h } = list[0], parts: Uint8Array[] = []
  let no = 0, was: Uint8ClampedArray | null = null
  const num = (...x: number[]) => { const d = new Uint8Array(x.length * 4), v = new DataView(d.buffer); x.forEach((n, i) => v.setUint32(i * 4, n)); return d }
  for (const s of list) {
    const c = exact(s, s.from === undefined ? null : await open(s.from)), r = was ? changes(was, c, w, h) : { x: 0, y: 0, w, h }, d = new Uint8Array(r.w * r.h * 4), wait = Math.min(65535, Math.max(0, Math.round(s.wait ?? 100)))
    for (let y = 0; y < r.h; y++) d.set(c.subarray(((r.y + y) * w + r.x) * 4, ((r.y + y) * w + r.x + r.w) * 4), y * r.w * 4)
    const data = await squash(filtered(d, r.w, r.h, 4, 8, false))
    parts.push(chunk('fcTL', glue([num(no++, r.w, r.h, r.x, r.y), new Uint8Array([wait >> 8, wait & 255, 3, 232, 0, 0])])))
    parts.push(was ? chunk('fdAT', glue([num(no++), data])) : chunk('IDAT', data))
    was = c
  }
  return glue([MARK, header(w, h, 8, 6), chunk('acTL', num(list.length, loops)), ...(k?.first ?? []), ...(k?.then ?? []), ...parts, ...(k?.last ?? []), chunk('IEND', new Uint8Array())])
}
