/** Pictures of today's phones, browsers and cameras: AVIF, JPEG XL, HEIC, and the raw files of cameras. */
import init, { JxlImage } from 'jxl-oxide-wasm'
import type { Bytes } from './kit'
import { exact, type Scan, type Sheet } from './scan'

type See = (b: Uint8Array) => Promise<{ w: number; h: number; c: Uint8ClampedArray }>
const text = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n))
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.length)

let worker = ''
async function press(kind: 'avif' | 'jxl', c: Uint8ClampedArray, w: number, h: number, how: Record<string, unknown>): Promise<Bytes> {
  worker ||= URL.createObjectURL(new Blob([await window.VeinData('press')], { type: 'text/javascript' }))
  const code = await window.VeinData(kind + 'press'), k = new Worker(worker), copy = c.slice()
  try {
    const o = await new Promise<Bytes | null>((ok) => { k.onmessage = (e) => ok(e.data as Bytes | null); k.onerror = () => ok(null); k.postMessage({ kind, code, c: copy.buffer, w, h, how }, [copy.buffer]) })
    if (!o) throw new Error('The picture is too large to write. Save a copy as PNG instead, under "All tools".')
    return o
  } finally { k.terminate() }
}
export const avif = (c: Uint8ClampedArray, w: number, h: number) => press('avif', c, w, h, { quality: 90, qualityAlpha: 100, denoiseLevel: 0, tileRowsLog2: 1, tileColsLog2: 1, speed: w * h > 4e6 ? 9 : 8, subsample: 3, chromaDeltaQ: false, sharpness: 0, enableSharpYUV: false, tune: 0, bitDepth: 8 })
export const jxl = (c: Uint8ClampedArray, w: number, h: number, whole = false) => press('jxl', c, w, h, { effort: whole || w * h > 4e6 ? 3 : 5, quality: whole ? 100 : 93, progressive: false, epf: -1, lossyPalette: false, decodingSpeedTier: 0, photonNoiseIso: 0, lossyModular: false, lossless: whole })

/** The boxes of a file of this family, one after the other. */
function* boxes(b: Uint8Array, from = 0, to = b.length): Generator<{ name: string; at: number; end: number }> {
  const v = view(b)
  for (let i = from; i + 8 <= to; ) { let n = v.getUint32(i), at = i + 8; if (n === 1 && i + 16 <= to) { n = Number(v.getBigUint64(i + 8)); at += 8 } else if (!n) n = to - i; if (n < 8 || i + n > to) return; yield { name: text(b, i + 4, 4), at, end: i + n }; i += n }
}
/** The notes of how large the pictures inside are, and how many bits a color has. */
function notes(b: Uint8Array): { w: number; h: number; bits: number } {
  const v = view(b), best = { w: 0, h: 0, bits: 8 }
  for (const m of boxes(b)) if (m.name === 'meta') for (const p of boxes(b, m.at + 4, m.end)) if (p.name === 'iprp') for (const c of boxes(b, p.at, p.end)) if (c.name === 'ipco') for (const x of boxes(b, c.at, c.end)) {
    if (x.name === 'ispe') { const w = v.getUint32(x.at + 4), h = v.getUint32(x.at + 8); if (w * h > best.w * best.h) { best.w = w; best.h = h } }
    if (x.name === 'pixi') best.bits = Math.max(best.bits, b[x.at + 5])
  }
  return best
}
const once = <T>(f: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= f()) }
const solid = (c: Uint8ClampedArray) => { for (let i = 3; i < c.length; i += 4) if (c[i] < 255) return false; return true }
const merged = async (s: Sheet, c: Uint8ClampedArray) => exact(s, s.from === 0 && (s.same || s.kept()) ? c : null)

export async function openAvif(b: Bytes, see: See): Promise<Scan> {
  const got = await see(b), n = notes(b), moves = text(b, 8, 4) === 'avis'
  return {
    kind: 'avif', what: 'Page', list: [{ w: got.w, h: got.h, name: '' }], open: () => got.c,
    loses: n.bits > 8 ? `This picture has ${n.bits} bits for each color. Saving a change keeps 8 of them.` : undefined,
    async write([s]) {
      if (moves) throw new Error('This AVIF moves. Vein cannot write moving ones. Save a copy as PNG, under "All tools".')
      return avif(await merged(s, got.c), s.w, s.h)
    },
  }
}

let ready: Promise<unknown> | null = null
export async function jxlPng(b: Bytes): Promise<{ png: Bytes; many: number }> {
  ready ??= window.VeinData('jxldata').then((s) => init({ module_or_path: Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) })); await ready
  const i = new JxlImage()
  try { i.forceSrgb = true; i.feedBytes(b); if (!i.tryInit() || (!i.loaded && !i.numLoadedKeyframes)) throw new Error('damaged'); return { png: i.render(0).encodeToPng() as Bytes, many: i.numLoadedKeyframes } } catch (x) { console.warn('jxl', x); throw new Error('This picture is damaged.') } finally { i.free() }
}
/** What the head says: whether the numbers of the picture were kept whole, and how many bits a color has. */
function jxlHead(b: Uint8Array): { whole: boolean; bits: number } {
  let d = b, photo = false
  if (b[0] === 0) for (const x of boxes(b)) { if (x.name === 'jbrd') photo = true; if (x.name === 'jxlc') d = b.subarray(x.at, x.end); if (x.name === 'jxlp' && d === b) d = b.subarray(x.at + 4, x.end) }
  let i = 16
  const take = (n: number) => { let v = 0; for (let k = 0; k < n; k++, i++) v += ((d[i >> 3] >> (i & 7)) & 1) * 2 ** k; return v }, pick = (...l: [number, number][]) => { const [base, n] = l[take(2)]; return base + take(n) }
  // The size: small ones in eights, others as they are, and the shape.
  const small = take(1); if (small) take(5); else pick([1, 9], [1, 13], [1, 18], [1, 30])
  if (!take(3)) { if (small) take(5); else pick([1, 9], [1, 13], [1, 18], [1, 30]) }
  if (take(1)) return { whole: false, bits: 8 }
  const extra = take(1)
  if (extra) { take(3); if (take(1)) pick([0, 0], [0, 0], [0, 0], [0, 0]); if (take(1) || take(1)) return { whole: false, bits: 8 } }
  const point = take(1), bits = point ? pick([32, 0], [16, 0], [24, 0], [1, 6]) : pick([8, 0], [10, 0], [12, 0], [1, 6]); if (point) take(4)
  take(1)
  const more = pick([0, 0], [1, 0], [2, 4], [1, 12]); for (let k = 0; k < more; k++) if (!take(1)) return { whole: false, bits }
  return { whole: !take(1) && !photo, bits }
}
export async function openJxl(b: Bytes, see: See): Promise<Scan> {
  const { png, many } = await jxlPng(b), got = await see(png), n = jxlHead(b)
  return {
    kind: 'jxl', what: 'Page', list: [{ w: got.w, h: got.h, name: '' }], open: () => got.c,
    loses: n.bits > 8 ? `This picture has ${n.bits} bits for each color. Saving a change keeps 8 of them.` : undefined,
    async write([s]) {
      if (many > 1) throw new Error('This JPEG XL moves. Vein cannot write moving ones. Save a copy as PNG, under "All tools".')
      return jxl(await merged(s, got.c), s.w, s.h, n.whole)
    },
  }
}

const never = () => { throw new Error('This kind of file can only be read. What you changed is kept in a JPEG beside it.') }
/** An iPhone's picture. Only computers that can read it themselves show it here. */
export async function openHeic(b: Bytes, see: See): Promise<Scan> {
  const got = await see(b).catch(() => { throw new Error('This computer cannot read HEIC pictures here. A Mac can.') })
  return { kind: 'heic', what: 'Page', list: [{ w: got.w, h: got.h, name: '' }], to: solid(got.c) ? 'jpg' : 'png', open: () => got.c, write: never }
}

/** The largest finished picture inside a raw file, which the camera made for its own screen, and which way up it goes. */
export function inside(b: Bytes): { jpg?: Bytes; turn: number; rgb?: { at: number; w: number; h: number; row: number }; /** The raw picture itself. */ full?: [number, number] } {
  const v = view(b)
  if (text(b, 0, 4) === 'FOVb') {
    let best = 0, size = 0
    const dir = v.getUint32(b.length - 4, true)
    if (dir + 12 > b.length) return { turn: 1 }
    for (let i = 0, n = Math.min(64, v.getUint32(dir + 8, true)); i < n && dir + 24 + i * 12 <= b.length; i++) { const at = v.getUint32(dir + 12 + i * 12, true); if (at + 28 > b.length || text(b, at, 4) !== 'SECi') continue; const k = v.getUint32(at + 12, true), px = v.getUint32(at + 16, true) * v.getUint32(at + 20, true); if ((k === 18 || k === 3) && px > size) { best = at; size = px } }
    if (!size) return { turn: 1 }
    const full: [number, number] = [v.getUint32(28, true), v.getUint32(32, true)]
    if (v.getUint32(best + 12, true) === 18) return { jpg: b.slice(best + 28), turn: 0, full }
    const w = v.getUint32(best + 16, true), h = v.getUint32(best + 20, true), row = v.getUint32(best + 24, true)
    return row < w * 3 || best + 28 + row * h > b.length ? { turn: 1 } : { turn: 1, rgb: { at: best + 28, w, h, row }, full }
  }
  const le = b[0] === 0x49, word = (i: number) => (i + 2 <= b.length ? v.getUint16(i, le) : 0), long = (i: number) => (i + 4 <= b.length ? v.getUint32(i, le) : 0), seen = new Set<number>(), SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4]
  let turn = 1, jpg: Bytes | undefined, size = 0, full: [number, number] = [0, 0]
  const found = (at: number, n: number) => { if (n < 1000 || at + n > b.length || b[at] !== 0xff || b[at + 1] !== 0xd8) return; const px = pixels(b, at, at + n); if (px > size) { size = px; jpg = b.slice(at, at + n) } }
  const walk = (at: number, top: boolean) => {
    if (!at || seen.has(at) || seen.size > 64 || at + 2 > b.length) return
    seen.add(at)
    const n = word(at), got = new Map<number, number[]>()
    if (n > 400) return
    for (let i = 0, e = at + 2; i < n; i++, e += 12) { const k = word(e + 2), m = long(e + 4), s = SIZE[k] ?? 1, p = m * s > 4 ? long(e + 8) : e + 8; got.set(word(e), Array.from({ length: Math.min(m, 64) }, (_, j) => (s === 2 ? word(p + j * 2) : s === 4 ? long(p + j * 4) : b[p + j] ?? 0))) }
    if (top && got.get(0x112)?.[0]) turn = got.get(0x112)![0]
    const W = got.get(0x100)?.[0] ?? 0, H = got.get(0x101)?.[0] ?? 0; if (W * H > full[0] * full[1]) full = [W, H]
    const a = got.get(0x201)?.[0], z = got.get(0x202)?.[0], s = got.get(0x111), c = got.get(0x117)
    if (a && z) found(a, z)
    if (s?.length === 1 && c?.length === 1) found(s[0], c[0])
    for (const q of got.get(0x14a) ?? []) walk(q, false)
    walk(long(at + 2 + n * 12), false)
  }
  walk(long(4), true)
  return { jpg, turn, full }
}
/** How many pixels a JPEG has that a browser can show. A raw picture is often packed as one without loss, which none can. */
function pixels(b: Uint8Array, i: number, to: number): number {
  for (i += 2; i + 9 < to && b[i] === 0xff; ) { const k = b[i + 1]; if (k >= 0xc0 && k <= 0xcf && k !== 0xc4 && k !== 0xc8 && k !== 0xcc) return k <= 0xc2 && b[i + 4] === 8 ? ((b[i + 5] << 8) + b[i + 6]) * ((b[i + 7] << 8) + b[i + 8]) : 0; i += 2 + (b[i + 2] << 8) + b[i + 3] }
  return 0
}
const turnOf = (j: Uint8Array): number => { for (let i = 2; i + 20 < j.length && j[i] === 0xff && j[i + 1] !== 0xda; ) { const n = (j[i + 2] << 8) + j[i + 3]; if (j[i + 1] === 0xe1 && text(j, i + 4, 4) === 'Exif') { const t = i + 10, v = view(j), le = j[t] === 0x49, at = t + v.getUint32(t + 4, le); if (at + 2 < j.length) for (let k = 0; k < v.getUint16(at, le) && at + 14 + k * 12 <= j.length; k++) if (v.getUint16(at + 2 + k * 12, le) === 0x112) return v.getUint16(at + 10 + k * 12, le) } i += 2 + n } return 1 }
export async function openRaw(kind: string, b: Bytes, see: See): Promise<Scan> {
  const got = inside(b)
  let w = 0, h = 0, c: Uint8ClampedArray
  if (got.rgb) { const { at, row } = got.rgb; ({ w, h } = got.rgb); c = new Uint8ClampedArray(w * h * 4); for (let y = 0, p = 0; y < h; y++) for (let x = 0, q = at + y * row; x < w; x++) { c[p++] = b[q++]; c[p++] = b[q++]; c[p++] = b[q++]; c[p++] = 255 } }
  else { if (!got.jpg) throw new Error('This raw picture has no finished one inside, so Vein cannot edit it.'); ({ w, h, c } = await see(got.jpg)) }
  const turn = got.turn > 1 ? got.turn : got.jpg ? turnOf(got.jpg) : 1
  if (turn > 1 && turn < 9) {
    const a = new Uint32Array(c.buffer, c.byteOffset, w * h), W = turn > 4 ? h : w, H = turn > 4 ? w : h, o = new Uint32Array(w * h)
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { const [u, v] = turn === 2 ? [w - 1 - x, y] : turn === 3 ? [w - 1 - x, h - 1 - y] : turn === 4 ? [x, h - 1 - y] : turn === 5 ? [y, x] : turn === 6 ? [y, h - 1 - x] : turn === 7 ? [w - 1 - y, h - 1 - x] : [w - 1 - y, x]; o[i] = a[v * w + u] }
    c = new Uint8ClampedArray(o.buffer); w = W; h = H
  }
  // Some cameras put only a small one inside. Whoever works on it should know before, not after.
  const [W, H] = got.full ?? [0, 0], small = w * h < W * H * 0.6 ? `The finished picture in this file is ${w} × ${h} pixels, and the raw one ${Math.max(W, H) === W === w >= h ? `${W} × ${H}` : `${H} × ${W}`}. Vein cannot develop the raw one, so the copy is this small too.` : undefined
  return { kind, what: 'Page', list: [{ w, h, name: '' }], solid: true, loses: small, to: 'jpg', from: got.jpg, open: () => c, write: never }
}
