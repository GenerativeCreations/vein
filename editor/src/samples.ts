/**
 * The numbers a picture file holds for its pixels, of any depth and kind, how they look, and how a changed page turns back into
 * them. Pixels that still look the same get their old numbers: 16 bits stay 16 bits, inks stay inks, profiles stay profiles.
 */
import type { Tone } from './icc'
import { edges, needs, places, type Sheet } from './scan'

/** The numbers of a page, `ch` of them for each pixel, upright. */
export interface Flat { w: number; h: number; ch: number; deep: number; kind: number; real: boolean; signed: boolean; d: Uint8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array; clear: number; mixed: boolean; /** Red, green and blue of a color table, and how solid each is. */
  map?: number[]; mapA?: number[]; tone?: Tone | null; lo: number; hi: number }


export const curve = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055), uncurve = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
/** The colors of a page, as shown. */
export function colors(f: Flat): Uint8ClampedArray {
  const { ch, d, kind, clear } = f, n = f.w * f.h, o = new Uint8ClampedArray(n * 4), to = f.deep === 8 && !f.real ? (x: number) => x : f.real ? (x: number) => 255 * curve(x) : (x: number) => x / 257, k = 255 / (f.hi - f.lo), m = f.map ? f.map.length / 3 : 0, deep = f.map?.some((x) => x > 255) ? 8 : 0, tone = f.real || f.mixed ? null : f.tone, ab = (x: number) => (f.deep === 16 ? ((x << 16) >> 16) / 256 : (x << 24) >> 24)
  for (let i = 0, p = 0, q = 0; i < n; i++, p += 4, q += ch) {
    if (kind < 2) { const v = (d[q] - f.lo) * k; o[p] = o[p + 1] = o[p + 2] = kind ? v : 255 - v }
    else if (kind === 3) { const v = d[q]; for (let s = 0; s < 3; s++) o[p + s] = (f.map![s * m + v] ?? 0) >> deep }
    else if (kind === 5) { const K = 1 - to(d[q + 3]) / 255; for (let s = 0; s < 3; s++) o[p + s] = (255 - to(d[q + s])) * K }
    else if (kind === 6) { const Y = to(d[q]), b = to(d[q + 1]) - 128, r = to(d[q + 2]) - 128; o[p] = Y + 1.402 * r; o[p + 1] = Y - 0.344136 * b - 0.714136 * r; o[p + 2] = Y + 1.772 * b }
    else if (kind === 8) lab((to(d[q]) * 100) / 255, ab(d[q + 1]), ab(d[q + 2]), o, p)
    else for (let s = 0; s < 3; s++) o[p + s] = to(d[q + s])
    if (tone) tone.show(Math.min(1, (kind < 2 ? o[p] : kind === 2 && f.deep === 16 ? d[q] / 257 : o[p]) / 255), Math.min(1, (kind === 2 && f.deep === 16 ? d[q + 1] / 257 : o[p + 1]) / 255), Math.min(1, (kind === 2 && f.deep === 16 ? d[q + 2] / 257 : o[p + 2]) / 255), o, p)
    let a = f.mapA?.[d[q]] ?? 255
    if (clear >= 0) { a = f.real ? d[q + clear] * 255 : kind < 2 && f.deep < 8 ? d[q + clear] * k : to(d[q + clear]); if (f.mixed && a > 0 && a < 255) for (let s = 0; s < 3; s++) o[p + s] = (o[p + s] * 255) / a }
    o[p + 3] = a
  }
  return o
}
function lab(L: number, a: number, b: number, o: Uint8ClampedArray, p: number) {
  const y = (L + 16) / 116, x = y + a / 500, z = y - b / 200, g = (t: number) => (t > 6 / 29 ? t ** 3 : (t - 4 / 29) / 7.787), X = 0.9642 * g(x), Y = g(y), Z = 0.8249 * g(z)
  o[p] = 255 * curve(3.1339 * X - 1.6169 * Y - 0.4906 * Z); o[p + 1] = 255 * curve(-0.9788 * X + 1.9161 * Y + 0.0335 * Z); o[p + 2] = 255 * curve(0.0719 * X - 0.229 * Y + 1.4052 * Z)
}

/** What a page is written as: numbers, and the facts that tell how to read them. */
export interface Made { w: number; h: number; ch: number; deep: number; kind: number; form: number; d: Flat['d']; clear: number; mixed: boolean; rest: number; map?: boolean; /** The profile no longer fits. */ plain?: boolean }
export function make(s: Sheet, f: Flat | null): Made {
  const c = s.rgba(), n = s.w * s.h, k = s.kept(), at = s.spot(), need = needs(s), { w, h } = s
  const fresh = (ch: number, deep: number): Made => {
    const clear = ch === 4 ? 3 : ch === 2 ? 1 : -1, d = deep === 16 ? new Uint16Array(n * ch) : new Uint8Array(n * ch), m = deep === 16 ? 257 : 1
    for (let i = 0, p = 0, q = 0; i < n; i++, p += 4) { for (let j = 0; j < (ch < 3 ? 1 : 3); j++) d[q++] = c[p + j] * m; if (clear > 0) d[q++] = c[p + 3] * m }
    return { w, h, ch, deep, kind: ch < 3 ? 1 : 2, form: 1, d, clear, mixed: false, rest: 0, plain: true }
  }
  if (!f) return fresh((need.color ? 3 : 1) + +need.clear, 8)
  const same = (ch = f.ch): Made => ({ w, h, ch, deep: f.deep, kind: f.kind, form: f.real ? 3 : f.signed ? 2 : 1, d: new (f.d.constructor as Uint8ArrayConstructor)(n * ch), clear: f.clear >= 0 ? f.clear : ch > f.ch ? f.ch : -1, mixed: f.mixed, rest: f.ch - base(f) })
  const grow = need.clear && f.clear < 0, top = f.real ? 1 : f.deep === 16 ? 65535 : 255, most = f.kind < 2 ? f.hi : top
  if (f.kind === 3) {
    const m = f.map!.length / 3, deep = f.map!.some((x) => x > 255) ? 8 : 0, r = (x: number) => x >> deep
    const sees = (i: number): [number, number, number, number] => { const q = new Uint8ClampedArray([r(f.map![i]), r(f.map![m + i]), r(f.map![2 * m + i]), f.mapA?.[i] ?? 255]); f.tone?.show(q[0] / 255, q[1] / 255, q[2] / 255, q, 0); return [q[0], q[1], q[2], q[3]] }
    const p = f.ch === 1 && (f.mapA || !need.clear) ? places(s, (a) => f.d[a], sees, m) : null
    if (p) return { ...same(), d: p, map: true }
    return fresh(need.clear ? 4 : 3, 8)
  }
  const measured = f.kind < 2 && !(f.lo === 0 && (f.hi === 1 || !f.real && !f.signed && f.deep < 32))
  if (f.deep === 1 && need.tones && !need.color && edges(s)) need.tones = false
  if (f.kind < 2 && (need.color || (f.deep < 8 && need.tones) || (grow && f.deep < 8))) {
    if (measured) throw new Error('This picture holds measurements, and only gray can be painted on it. Save a copy as PNG instead, under "All tools".')
    // More than the file's kind can hold: gray becomes color, and what was there keeps its depth.
    const ch = (need.color ? 3 : 1) + +need.clear, o = fresh(ch, f.deep === 16 || f.real ? 16 : 8)
    if (f.deep === 16 && k && !f.tone) for (let i = 0; i < n; i++) if (k[i]) { const v = f.d[at![i] * f.ch]; for (let j = 0; j < (ch < 3 ? 1 : 3); j++) o.d[i * ch + j] = f.kind ? v : 65535 - v }
    return o
  }
  if (f.kind === 6 || f.kind === 8) return fresh(need.clear ? 4 : 3, f.deep === 16 ? 16 : 8)
  const o = same(f.ch + +grow), { ch } = o, back = f.real ? (v: number) => uncurve(v / 255) : (v: number) => (v * top) / 255, B = base(f), tone = f.real || f.mixed ? null : f.tone
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const q = i * ch, from = at ? at[i] : -1
    if (from >= 0) for (let j = 0; j < f.ch; j++) o.d[q + j] = f.d[from * f.ch + j]
    if (!(k?.[i] && from >= 0)) {
      const a = o.clear >= 0 ? c[p + 3] : 255, mix = o.mixed ? a / 255 : 1
      const t = tone?.back(c[p], c[p + 1], c[p + 2])
      if (f.kind < 2) { const g = (t ? t[0] * 255 : c[p]) * mix; o.d[q] = put(f.lo + ((f.kind ? g : 255 - g) / 255) * (most - f.lo), f.real) }
      else if (f.kind === 5) { const K = Math.max(c[p], c[p + 1], c[p + 2]), ink = f.deep === 16 ? 257 : 1; for (let j = 0; j < 3; j++) o.d[q + j] = Math.round(K ? 255 - (c[p + j] * 255) / K : 0) * ink; o.d[q + 3] = (255 - K) * ink }
      else for (let j = 0; j < 3; j++) o.d[q + j] = put(back((t ? t[j] * 255 : c[p + j]) * mix), f.real)
      if (o.clear >= 0) o.d[q + o.clear] = put((a * (f.kind < 2 && f.deep < 8 ? f.hi : top)) / 255, f.real)
      // Masks that came along cover the new parts of a larger page not at all.
      if (from < 0) for (let j = B; j < f.ch; j++) if (j !== o.clear) o.d[q + j] = 0
    } else if (grow) o.d[q + ch - 1] = top
  }
  return o
}
const base = (f: Flat) => (f.kind === 5 ? 4 : f.kind < 2 || f.kind === 3 ? 1 : 3), put = (x: number, real: boolean) => (real ? x : Math.round(x))

