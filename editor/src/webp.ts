/** WebP, still and moving, written without the browser: Safari and the page of a Mac cannot write it, and no browser writes moving ones. */
import type { Bytes } from './kit'
import { changes, filmOf, type Shot } from './film'
import { exact, glue, type Scan, type Sheet } from './scan'

type See = (b: Uint8Array) => Promise<{ w: number; h: number; c: Uint8ClampedArray }>
const name = (b: Uint8Array, i: number) => String.fromCharCode(...b.subarray(i, i + 4))
function chunk(type: string, d: Uint8Array): Uint8Array { const o = new Uint8Array(8 + d.length + (d.length & 1)), v = new DataView(o.buffer); for (let i = 0; i < 4; i++) o[i] = type.charCodeAt(i); v.setUint32(4, d.length, true); o.set(d, 8); return o }
const riff = (...parts: Uint8Array[]): Bytes => { const b = glue([new Uint8Array([0x57, 0x45, 0x42, 0x50]), ...parts]), o = chunk('RIFF', b); return o as Bytes }
const u24 = (...x: number[]) => new Uint8Array(x.flatMap((n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255]))
function chunks(b: Uint8Array, i: number): { type: string; d: Uint8Array; all: Uint8Array }[] { const v = new DataView(b.buffer, b.byteOffset, b.length), out = []; while (i + 8 <= b.length) { const n = v.getUint32(i + 4, true), end = i + 8 + n + (n & 1); out.push({ type: name(b, i), d: b.subarray(i + 8, i + 8 + n), all: b.subarray(i, end) }); i = end } return out }

/** `pack`: the browser's own writer, for photos, where there is one. */
export function openWebp(b: Bytes, see: See, pack: (c: Uint8ClampedArray, w: number, h: number) => Promise<Uint8Array | null>): Scan | null {
  const all = chunks(b, 12), x = all.find((c) => c.type === 'VP8X')?.d, anim = all.find((c) => c.type === 'ANIM')?.d, n24 = (d: Uint8Array, i: number) => d[i] | (d[i + 1] << 8) | (d[i + 2] << 16)
  const notes = all.filter((c) => c.type === 'XMP ' || c.type === 'EXIF')
  const said = (flags: number, w: number, h: number) => chunk('VP8X', glue([new Uint8Array([flags | (notes.some((c) => c.type === 'XMP ') ? 4 : 0) | (notes.some((c) => c.type === 'EXIF') ? 8 : 0), 0, 0, 0]), u24(w - 1, h - 1)]))
  const shots = anim && x ? all.filter((c) => c.type === 'ANMF') : []
  if (!shots.length) {
    const main = all.find((c) => c.type === 'VP8 ' || c.type === 'VP8L')
    if (!main) return null
    let w = 0, h = 0
    if (x) { w = n24(x, 4) + 1; h = n24(x, 7) + 1 } else if (main.type === 'VP8L') { const q = main.d[1] | (main.d[2] << 8) | (main.d[3] << 16) | (main.d[4] << 24); w = (q & 16383) + 1; h = ((q >> 14) & 16383) + 1 } else { w = (main.d[6] | (main.d[7] << 8)) & 16383; h = (main.d[8] | (main.d[9] << 8)) & 16383 }
    return { kind: 'webp', what: 'Page', list: [{ w, h, name: 'Picture' }], most: 16383, open: async () => (await see(b)).c, async write([s]) {
      const c = exact(s, main.type === 'VP8L' ? (await see(b)).c : null), mine = (main.type === 'VP8 ' && (await pack(c, s.w, s.h))) || null, inner = mine ? chunks(mine, 12).filter((q) => q.type !== 'VP8X' && q.type !== 'EXIF' && q.type !== 'XMP ' && q.type !== 'ICCP') : null
      if (!notes.length && mine) return mine as Bytes
      const pic = inner ?? [{ type: 'VP8L', all: chunk('VP8L', vp8l(c, s.w, s.h)) }]
      if (!notes.length) return riff(...pic.map((q) => q.all))
      return riff(said(hasClear(c) ? 16 : 0, s.w, s.h), ...pic.map((q) => q.all), ...notes.map((q) => q.all))
    } }
  }
  const W = n24(x!, 4) + 1, H = n24(x!, 7) + 1
  const film = filmOf(W, H, shots.map(({ d }): Shot => { const w = n24(d, 6) + 1, h = n24(d, 9) + 1; return { x: n24(d, 0) * 2, y: n24(d, 3) * 2, w, h, wait: n24(d, 12), leave: d[15] & 1 ? 'clear' : 'stay', over: !(d[15] & 2), open: async () => { const inner = d.subarray(16), still = riff(...(name(inner, 0) === 'ALPH' ? [chunk('VP8X', glue([new Uint8Array([16, 0, 0, 0]), u24(w - 1, h - 1)]))] : []), inner); return (await see(still)).c } } }))
  return { ...film, kind: 'webp', most: 16383, loops: anim![4] | (anim![5] << 8), write: (list, loops) => movingWebp(list, film.open, loops ?? 0, { said, back: anim!.subarray(0, 4), notes: notes.map((c) => c.all), shots: shots.map((c) => c.d), w: W, h: H }) }
}
const hasClear = (c: Uint8ClampedArray) => { for (let p = 3; p < c.length; p += 4) if (c[p] < 255) return true; return false }
export async function movingWebp(list: Sheet[], open: Scan['open'], loops: number, old?: { said(flags: number, w: number, h: number): Uint8Array; back: Uint8Array; notes: Uint8Array[]; shots: Uint8Array[]; w: number; h: number }): Promise<Bytes> {
  const { w, h } = list[0], body: Uint8Array[] = [], seen = async (s: Sheet) => exact(s, s.from === undefined ? null : await open(s.from)), sized = old && old.w === w && old.h === h
  let mine = -2, tidy = true, was: Uint8ClampedArray | null = null
  for (const [i, s] of list.entries()) {
    const wait = Math.min(0xffffff, Math.round(s.wait ?? 100))
    // What was packed stays packed where it lies on what it lay on before. That is smaller, and loses nothing.
    if (sized && s.same && s.from !== undefined && (s.from === 0 ? i === 0 : mine === s.from - 1 && tidy)) { const d = old.shots[s.from].slice(); d.set(u24(wait), 12); body.push(chunk('ANMF', d)); mine = s.from; tidy = true; was = null; continue }
    const c = await seen(s), sure = was !== null, r = sure ? changes(was!, c, w, h) : { x: 0, y: 0, w, h }
    r.w += r.x & 1; r.h += r.y & 1; r.x &= ~1; r.y &= ~1
    const p = new Uint8ClampedArray(r.w * r.h * 4); for (let y = 0; y < r.h; y++) p.set(c.subarray(((r.y + y) * w + r.x) * 4, ((r.y + y) * w + r.x + r.w) * 4), y * r.w * 4)
    body.push(chunk('ANMF', glue([u24(r.x / 2, r.y / 2, r.w - 1, r.h - 1, wait), new Uint8Array([2]), chunk('VP8L', vp8l(p, r.w, r.h))])))
    mine = s.same && s.from !== undefined ? s.from : -2; tidy = mine >= 0 && !(old!.shots[mine][15] & 1); was = c
  }
  const head = old ? old.said(2 | 16, w, h) : chunk('VP8X', glue([new Uint8Array([18, 0, 0, 0]), u24(w - 1, h - 1)]))
  return riff(head, chunk('ANIM', glue([old?.back ?? new Uint8Array(4), new Uint8Array([loops & 255, loops >> 8])])), ...body, ...(old?.notes ?? []))
}
export const stillWebp = (c: Uint8ClampedArray, w: number, h: number): Bytes => riff(chunk('VP8L', vp8l(c, w, h)))

// ---- the kind of WebP that loses nothing

class Bits {
  o = new Uint8Array(65536); n = 0; acc = 0; have = 0
  put(v: number, k: number) {
    while (k > 16) { this.put(v & 65535, 16); v >>>= 16; k -= 16 }
    this.acc |= (v & ((1 << k) - 1)) << this.have; this.have += k
    while (this.have >= 8) { if (this.n === this.o.length) { const t = new Uint8Array(this.n * 2); t.set(this.o); this.o = t } this.o[this.n++] = this.acc & 255; this.acc >>>= 8; this.have -= 8 }
  }
  done() { if (this.have) this.put(0, 8 - this.have); return this.o.slice(0, this.n) }
}
interface Codes { long: Uint8Array; code: Uint16Array }
/** Short codes for what comes often, none longer than `most` bits. */
function codes(count: Uint32Array, most: number): Codes {
  const n = count.length, long = new Uint8Array(n), code = new Uint16Array(n), used: number[] = []
  for (let i = 0; i < n; i++) if (count[i]) used.push(i)
  if (used.length === 1) { long[used[0]] = 1 } else if (used.length) for (let least = 1; ; least *= 2) {
    const w: number[] = used.map((i) => Math.max(count[i], least)), up: number[] = [], order = used.map((_, i) => i).sort((a, b) => w[a] - w[b])
    let a = 0, b = used.length, m = used.length
    const take = () => (a < order.length && (b >= m || w[order[a]] <= w[b]) ? order[a++] : b++)
    while (m < used.length * 2 - 1) { const p = take(), q = take(); w[m] = w[p] + w[q]; up[p] = up[q] = m++ }
    const deep = new Uint8Array(m); let far = 0
    for (let i = m - 2; i >= 0; i--) { deep[i] = deep[up[i]] + 1; if (deep[i] > far) far = deep[i] }
    if (far <= most) { used.forEach((s, i) => (long[s] = deep[i])); break }
  }
  // Codes of one length count up; they are written with their first bit first.
  let c = 0
  for (let l = 1; l <= most; l++) { c <<= 1; for (let s = 0; s < n; s++) if (long[s] === l) { let r = 0; for (let k = 0; k < l; k++) r |= ((c >> k) & 1) << (l - 1 - k); code[s] = r; c++ } }
  return { long, code }
}
const ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
function tell(b: Bits, count: Uint32Array): Codes {
  const used: number[] = []
  for (let i = 0; i < count.length && used.length < 3; i++) if (count[i]) used.push(i)
  if (used.length < 3 && used.every((x) => x < 256)) {
    const s = used.length ? used : [0]
    b.put(1, 1); b.put(s.length - 1, 1); if (s[0] < 2) { b.put(0, 1); b.put(s[0], 1) } else { b.put(1, 1); b.put(s[0], 8) } if (s.length > 1) b.put(s[1], 8)
    const long = new Uint8Array(count.length), code = new Uint16Array(count.length); if (s.length > 1) { long[s[0]] = long[s[1]] = 1; code[s[1]] = 1 }
    return { long, code }
  }
  const c = codes(count, 15), runs: [number, number, number][] = [], many = new Uint32Array(19)
  for (let i = 0; i < c.long.length;) { let k = 1; while (i + k < c.long.length && c.long[i + k] === c.long[i]) k++; if (!c.long[i] && k > 2) { const m = Math.min(k, 138); runs.push(m < 11 ? [17, m - 3, 3] : [18, m - 11, 7]); i += m } else { runs.push([c.long[i], 0, 0]); i++ } }
  for (const r of runs) many[r[0]]++
  const t = codes(many, 7); let n = 19; while (n > 4 && !t.long[ORDER[n - 1]]) n--
  b.put(0, 1); b.put(n - 4, 4); for (let i = 0; i < n; i++) b.put(t.long[ORDER[i]], 3)
  b.put(0, 1); const lone = t.long.reduce((a, x) => a + +(x > 0), 0) < 2
  for (const [s, x, k] of runs) { if (!lone) b.put(t.code[s], t.long[s]); if (k) b.put(x, k) }
  if (used.length < 2) c.long.fill(0)
  return c
}
const pre = (v: number): [number, number, number] => { if (v <= 4) return [v - 1, 0, 0]; const d = v - 1, h = 31 - Math.clz32(d); return [2 * h + ((d >> (h - 1)) & 1), d & ((1 << (h - 1)) - 1), h - 1] }
/** A picture of numbers (alpha, red, green, blue), with repeats told as such. */
function told(b: Bits, px: Uint32Array, w: number, main: boolean) {
  b.put(0, 1); if (main) b.put(0, 1)
  const n = px.length, head = new Int32Array(1 << 16).fill(-1), prev = new Int32Array(n), steps: number[] = [], G = new Uint32Array(280), R = new Uint32Array(256), B = new Uint32Array(256), A = new Uint32Array(256), D = new Uint32Array(40)
  const hash = (i: number) => (Math.imul(px[i], 0x1e35a7bd) ^ Math.imul(px[i + 1], 0x2f0b4c47)) >>> 16, note = (i: number) => { if (i + 1 < n) { const h = hash(i); prev[i] = head[h]; head[h] = i } }
  const far = (d: number) => (d === w && w > 1 ? 1 : d === 1 ? 2 : d + 120)
  for (let i = 0; i < n;) {
    let best = 0, from = 0
    const most = Math.min(4096, n - i), look = (q: number) => { if (q < 0 || (best && px[q + best] !== px[i + best])) return; let k = 0; while (k < most && px[q + k] === px[i + k]) k++; if (k > best) { best = k; from = i - q } }
    look(i - 1); look(i - w)
    if (best < 64 && i + 1 < n) for (let q = head[hash(i)], t = 0; q >= 0 && t < 12 && i - q < 1000000; q = prev[q], t++) look(q)
    if (best > 2) { const [l, , ] = pre(best), [d] = pre(far(from)); G[256 + l]++; D[d]++; steps.push(-best, far(from)); for (let k = 0; k < best; k++) { if (k < 32 || k > best - 8) note(i + k) } i += best }
    else { const v = px[i]; G[(v >> 8) & 255]++; R[(v >> 16) & 255]++; B[v & 255]++; A[v >>> 24]++; steps.push(i); note(i); i++ }
  }
  const g = tell(b, G), r = tell(b, R), l = tell(b, B), a = tell(b, A), d = tell(b, D)
  for (let k = 0; k < steps.length; k++) {
    const s = steps[k]
    if (s >= 0) { const v = px[s], q = (v >> 8) & 255, x = (v >> 16) & 255, y = v & 255, z = v >>> 24; b.put(g.code[q], g.long[q]); b.put(r.code[x], r.long[x]); b.put(l.code[y], l.long[y]); b.put(a.code[z], a.long[z]); continue }
    const [q, x, m] = pre(-s), [e, y, o] = pre(steps[++k]); b.put(g.code[256 + q], g.long[256 + q]); if (m) b.put(x, m); b.put(d.code[e], d.long[e]); if (o) b.put(y, o)
  }
}
export function vp8l(c: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const b = new Bits(), n = w * h, p = new Uint32Array(n), clear = hasClear(c)
  b.put(0x2f, 8); b.put(w - 1, 14); b.put(h - 1, 14); b.put(+clear, 1); b.put(0, 3)
  // Red and blue as what they differ from green by.
  for (let i = 0, q = 0; i < n; i++, q += 4) { const g = c[q + 1]; p[i] = ((c[q + 3] << 24) | (((c[q] - g) & 255) << 16) | (g << 8) | ((c[q + 2] - g) & 255)) >>> 0 }
  b.put(1, 1); b.put(2, 2)
  const few = new Set<number>(); for (let i = 0; i < n && few.size < 300; i++) few.add(p[i])
  if (few.size >= 300) {
    // And each pixel as what it differs from its neighbors by, in the way that suits its part of the picture.
    const z = 5, bw = (w + 31) >> z, bh = (h + 31) >> z, modes = new Uint32Array(bw * bh), o = new Uint32Array(n)
    const avg = (x: number, y: number) => (((x ^ y) & 0xfefefefe) >>> 1) + (x & y), at = (v: number, s: number) => (v >>> s) & 255
    const guess = (m: number, i: number) => { const L = p[i - 1], T = p[i - w]; if (m === 1) return L; if (m === 2) return T; if (m === 7) return avg(L, T) >>> 0; const C = p[i - w - 1]; if (m === 11) { let a = 0, d = 0; for (let s = 0; s < 32; s += 8) { a += Math.abs(at(T, s) - at(C, s)); d += Math.abs(at(L, s) - at(C, s)) } return a < d ? L : T } let r = 0; for (let s = 0; s < 32; s += 8) { const v = at(L, s) + at(T, s) - at(C, s); r |= (v < 0 ? 0 : v > 255 ? 255 : v) << s } return r >>> 0 }
    const less = (a: number, g: number) => (((0xff00ff + (a & 0xff00ff00) - (g & 0xff00ff00)) & 0xff00ff00) | ((0xff00ff00 + (a & 0xff00ff) - (g & 0xff00ff)) & 0xff00ff)) >>> 0
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      const x0 = bx << z, y0 = by << z, x1 = Math.min(w, x0 + 32), y1 = Math.min(h, y0 + 32); let best = 11, least = Infinity
      for (const m of [1, 2, 7, 11, 12]) { let t = 0; for (let y = Math.max(1, y0); y < y1; y += 2) for (let x = Math.max(1, x0); x < x1; x++) { const i = y * w + x, v = less(p[i], guess(m, i)); for (let s = 0; s < 32; s += 8) { const k = at(v, s); t += k > 127 ? 256 - k : k } } if (t < least) { least = t; best = m } }
      modes[by * bw + bx] = (0xff000000 | (best << 8)) >>> 0
    }
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) o[i] = less(p[i], !i ? 0xff000000 : !y ? p[i - 1] : !x ? p[i - w] : guess((modes[(y >> z) * bw + (x >> z)] >> 8) & 15, i))
    b.put(1, 1); b.put(0, 2); b.put(z - 2, 3); told(b, modes, bw, false); b.put(0, 1); told(b, o, w, true)
  } else { b.put(0, 1); told(b, p, w, true) }
  return b.done()
}
