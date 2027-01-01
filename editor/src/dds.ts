/**
 * Pictures for games (DirectDraw Surface), with the blocks of graphics cards, all sides of a cube, rows of pictures and
 * the smaller copies for far away. A block with nothing new in it goes back as it was, in the smaller copies too.
 */
import { DataUtils } from 'three'
import { bc6, bc7, line, toBc6, toBc7 } from './bptc'
import type { Bytes } from './kit'
import { relit, shades } from './light'
import { exact, glue, type Scan } from './scan'

const bad = () => new Error('This DirectDraw picture is damaged and did not open.')
interface Chan { to: number; at: number; bits: number; as: 'n' | 's' | 'f' }
/** One way to hold pixels: `n` bytes for a square of `side` pixels. */
interface Way { side: 1 | 4; n: number; clear: boolean; gray?: boolean; chans?: Chan[]; read?(b: Uint8Array, at: number, o: Uint8Array, h: Uint16Array): void; write?(p: Uint8Array, o: Uint8Array, at: number, h: Uint16Array | null, was: Uint8Array | null, kept: number): void; light?: boolean }

// ---- the ways

const five = (c: number): number[] => { const r = c >> 11, g = (c >> 5) & 63, b = c & 31; return [(r * 527 + 23) >> 6, (g * 259 + 33) >> 6, (b * 527 + 23) >> 6] }
const pack5 = (q: number[]) => { const k = (v: number, n: number) => Math.min(n, Math.max(0, Math.round((v / 255) * n))); return (k(q[0], 31) << 11) | (k(q[1], 63) << 5) | k(q[2], 31) }
const table = (p: number, q: number, four: boolean) => { const a = five(p), b = five(q), mix = (x: number, y: number, d: number) => a.map((v, i) => Math.floor((v * x + b[i] * y) / d)); return four || p > q ? [a, b, mix(2, 1, 3), mix(1, 2, 3)] : [a, b, mix(1, 1, 2), [0, 0, 0]] }
function colors(b: Uint8Array, at: number, o: Uint8Array, one: boolean) {
  const p = b[at] | (b[at + 1] << 8), q = b[at + 2] | (b[at + 3] << 8), t = table(p, q, !one)
  for (let i = 0; i < 16; i++) { const k = (b[at + 4 + (i >> 2)] >> ((i & 3) * 2)) & 3; o.set(t[k], i * 4); if (one) o[i * 4 + 3] = k === 3 && p <= q ? 0 : 255 }
}
function toColors(p: Uint8Array, o: Uint8Array, at: number, one: boolean) {
  const hole = (i: number) => one && p[i * 4 + 3] < 128, holes = one && [...Array(16).keys()].some(hole), pts = new Float64Array(48)
  for (let i = 0; i < 16; i++) for (let c = 0; c < 3; c++) pts[i * 3 + c] = p[i * 4 + c]
  let [a, b] = line(pts, 3, 16, hole), best: [number, number, number[]] = [0, 0, []], least = Infinity
  for (let turn = 0; turn < 4; turn++) {
    let x = pack5(a), y = pack5(b)
    // Which of the two is larger says whether there are holes.
    if (holes ? x > y : x < y) [x, y] = [y, x]
    const t = table(x, y, !one), n = holes || (one && x <= y) ? 3 : 4, at: number[] = []
    let sum = 0
    for (let i = 0; i < 16; i++) {
      if (hole(i)) { at.push(3); continue }
      let k = 0, e = Infinity
      for (let j = 0; j < n; j++) { const d = (pts[i * 3] - t[j][0]) ** 2 + (pts[i * 3 + 1] - t[j][1]) ** 2 + (pts[i * 3 + 2] - t[j][2]) ** 2; if (d < e) { e = d; k = j } }
      at.push(k); sum += e
    }
    if (sum < least) { least = sum; best = [x, y, at] }
    if (!sum) break
    // With every pixel at its place, the ends that suit them best.
    const part = n === 4 ? [1, 0, 2 / 3, 1 / 3] : [1, 0, 0.5, 0]
    let aa = 0, ab = 0, bb = 0; const ra = [0, 0, 0], rb = [0, 0, 0]
    for (let i = 0; i < 16; i++) { if (hole(i)) continue; const u = part[at[i]], w = 1 - u; aa += u * u; ab += u * w; bb += w * w; for (let c = 0; c < 3; c++) { ra[c] += u * pts[i * 3 + c]; rb[c] += w * pts[i * 3 + c] } }
    const d = aa * bb - ab * ab
    if (Math.abs(d) < 1e-6) break
    a = ra.map((v, c) => (v * bb - rb[c] * ab) / d); b = rb.map((v, c) => (v * aa - ra[c] * ab) / d)
  }
  const [x, y, w] = best
  o[at] = x; o[at + 1] = x >> 8; o[at + 2] = y; o[at + 3] = y >> 8
  for (let i = 0; i < 16; i++) o[at + 4 + (i >> 2)] |= w[i] << ((i & 3) * 2)
}
const steps = (p: number, q: number, low: number) => (p > q ? [p, q, ...[1, 2, 3, 4, 5, 6].map((k) => Math.floor((p * (7 - k) + q * k) / 7))] : [p, q, ...[1, 2, 3, 4].map((k) => Math.floor((p * (5 - k) + q * k) / 5)), low, 255])
/** One number a pixel: two ends and the steps between them. Below zero too in `s`, where 0 is in the middle. */
function ramp(b: Uint8Array, at: number, o: Uint8Array, to: number, s: boolean) {
  const lift = (v: number) => (s ? Math.max(1, (v ^ 128)) : v), p = lift(b[at]), q = lift(b[at + 1]), t = steps(p, q, s ? 1 : 0)
  for (let i = 0; i < 16; i++) { const j = i * 3, k = ((b[at + 2 + (j >> 3)] | ((b[at + 3 + (j >> 3)] ?? 0) << 8)) >> (j & 7)) & 7; o[i * 4 + to] = s ? Math.round(((t[k] - 1) * 255) / 254) : t[k] }
}
function toRamp(p: Uint8Array, from: number, o: Uint8Array, at: number, s: boolean) {
  const v = Array.from({ length: 16 }, (_, i) => (s ? 1 + Math.round((p[i * 4 + from] * 254) / 255) : p[i * 4 + from])), low = s ? 1 : 0, inner = v.filter((x) => x > low && x < 255), tries = [[Math.max(...v), Math.min(...v)]]
  // Where full and empty lie next to something between, they have steps of their own.
  if (inner.length && inner.length < 16) tries.push([Math.min(...inner), Math.max(...inner)])
  let best: number[] = [], least = Infinity, ends = tries[0]
  for (const [x, y] of tries) {
    const t = steps(x, y, low), w = v.map((n) => { let k = 0; for (let j = 1; j < 8; j++) if (Math.abs(t[j] - n) < Math.abs(t[k] - n)) k = j; return k }), e = w.reduce((n, k, i) => n + (t[k] - v[i]) ** 2, 0)
    if (e < least) { least = e; best = w; ends = [x, y] }
  }
  o[at] = s ? ends[0] ^ 128 : ends[0]; o[at + 1] = s ? ends[1] ^ 128 : ends[1]
  best.forEach((k, i) => { const j = i * 3; o[at + 2 + (j >> 3)] |= k << (j & 7); if ((j & 7) > 5) o[at + 3 + (j >> 3)] |= k >> (8 - (j & 7)) })
}
const BC1: Way = { side: 4, n: 8, clear: true, read: (b, at, o) => colors(b, at, o, true), write: (p, o, at) => toColors(p, o, at, true) }
const BC2: Way = { side: 4, n: 16, clear: true, read(b, at, o) { colors(b, at + 8, o, false); for (let i = 0; i < 16; i++) o[i * 4 + 3] = ((b[at + (i >> 1)] >> ((i & 1) * 4)) & 15) * 17 }, write(p, o, at) { toColors(p, o, at + 8, false); for (let i = 0; i < 16; i++) o[at + (i >> 1)] |= Math.round(p[i * 4 + 3] / 17) << ((i & 1) * 4) } }
const BC3: Way = { side: 4, n: 16, clear: true, read(b, at, o) { colors(b, at + 8, o, false); ramp(b, at, o, 3, false) }, write(p, o, at) { toColors(p, o, at + 8, false); toRamp(p, 3, o, at, false) } }
const bc4 = (s: boolean): Way => ({ side: 4, n: 8, clear: false, gray: true, read(b, at, o) { ramp(b, at, o, 0, s); for (let i = 0; i < 64; i += 4) { o[i + 1] = o[i + 2] = o[i]; o[i + 3] = 255 } }, write: (p, o, at) => toRamp(p, 0, o, at, s) })
/** Directions of a surface. Only two numbers are kept, the third follows from them. */
const bc5 = (s: boolean): Way => ({ side: 4, n: 16, clear: false, read(b, at, o) { ramp(b, at, o, 0, s); ramp(b, at + 8, o, 1, s); for (let i = 0; i < 64; i += 4) { const x = o[i] / 127.5 - 1, y = o[i + 1] / 127.5 - 1; o[i + 2] = Math.round(127.5 + 127.5 * Math.sqrt(Math.max(0, 1 - x * x - y * y))); o[i + 3] = 255 } }, write(p, o, at) { toRamp(p, 0, o, at, s); toRamp(p, 1, o, at + 8, s) } })
const BC7: Way = { side: 4, n: 16, clear: true, read: (b, at, o) => bc7(b, at, o), write: (p, o, at) => toBc7(p, o, at) }
const bc6h = (s: boolean): Way => ({ side: 4, n: 16, clear: false, light: true, read(b, at, o, h) { bc6(b, at, h, s); const t = shades(); for (let i = 0; i < 64; i++) o[i] = (i & 3) === 3 ? 255 : t[h[i]] },
  write(p, o, at, h, was, kept) {
    const v = new Float64Array(48)
    for (let i = 0; i < 16; i++) for (let c = 0; c < 3; c++) { const k = i * 4 + c, old = h && was ? h[k] : -1; v[i * 3 + c] = old >= 0 && old < 0x8000 && (kept >> i) & 1 ? old : DataUtils.toHalfFloat(Math.min(65504, old >= 0 ? relit(p[k], was![k], DataUtils.fromHalfFloat(old)) : relit(p[k], 0, 0))) }
    toBc6(v, o, at, s)
  } })
const loose = (n: number, chans: Chan[]): Way => ({ side: 1, n, clear: chans.some((c) => c.to === 3), gray: chans.some((c) => c.to === 4), chans, light: chans.some((c) => c.as === 'f') })
const row = (bits: number[], to = [0, 1, 2, 3], as: Chan['as'] = 'n'): Way => { let at = 0; return loose(bits.reduce((a, b) => a + b, 0) / 8, bits.map((b, i) => ({ to: to[i], at: (at += b) - b, bits: b, as })).filter((c) => c.to >= 0)) }
const RGB10F: Way = { ...loose(4, [{ to: 0, at: 0, bits: 11, as: 'f' }, { to: 1, at: 11, bits: 11, as: 'f' }, { to: 2, at: 22, bits: 10, as: 'f' }]), light: true }
const X = [2, 1, 0, 3]
function newer(k: number): Way | null {
  switch (k) {
    case 1: case 2: return row([32, 32, 32, 32], undefined, 'f')
    case 5: case 6: return row([32, 32, 32], undefined, 'f')
    case 9: case 10: return row([16, 16, 16, 16], undefined, 'f')
    case 11: return row([16, 16, 16, 16]); case 13: return row([16, 16, 16, 16], undefined, 's')
    case 15: case 16: return row([32, 32], undefined, 'f')
    case 23: case 24: return row([10, 10, 10, 2]); case 26: return RGB10F
    case 27: case 28: case 29: return row([8, 8, 8, 8]); case 31: return row([8, 8, 8, 8], undefined, 's')
    case 33: case 34: return row([16, 16], undefined, 'f'); case 35: return row([16, 16]); case 37: return row([16, 16], undefined, 's')
    case 39: case 41: return row([32], [4], 'f'); case 48: case 49: return row([8, 8]); case 51: return row([8, 8], undefined, 's')
    case 53: case 54: return row([16], [4], 'f'); case 56: return row([16], [4]); case 60: case 61: return row([8], [4]); case 65: return row([8], [3])
    case 70: case 71: case 72: return BC1; case 73: case 74: case 75: return BC2; case 76: case 77: case 78: return BC3
    case 79: case 80: return bc4(false); case 81: return bc4(true); case 82: case 83: return bc5(false); case 84: return bc5(true)
    case 85: return row([5, 6, 5], X); case 86: return row([5, 5, 5, 1], X); case 87: case 90: case 91: return row([8, 8, 8, 8], X); case 88: case 92: case 93: return row([8, 8, 8, 8], [2, 1, 0, -1])
    case 94: case 95: return bc6h(false); case 96: return bc6h(true); case 97: case 98: case 99: return BC7; case 115: return row([4, 4, 4, 4], X)
  }
  return null
}
function older(v: DataView, b: Uint8Array): Way | null {
  const flags = v.getUint32(80, true), four = String.fromCharCode(...b.subarray(84, 88)), bits = v.getUint32(88, true), code = v.getUint32(84, true)
  if (flags & 4) switch (four) {
    case 'DXT1': return BC1; case 'DXT2': case 'DXT3': return BC2; case 'DXT4': case 'DXT5': return BC3
    case 'ATI1': case 'BC4U': return bc4(false); case 'BC4S': return bc4(true); case 'ATI2': case 'BC5U': return bc5(false); case 'BC5S': return bc5(true)
    default: return ({ 36: newer(11), 110: newer(13), 111: newer(54), 112: newer(34), 113: newer(10), 114: newer(41), 115: newer(16), 116: newer(2) } as Record<number, Way | null>)[code] ?? null
  }
  if (!(flags & 0x20042) || ![8, 16, 24, 32].includes(bits)) return null
  const part = (mask: number, to: number): Chan[] => { if (!mask) return []; const at = 31 - Math.clz32(mask & -mask), n = 32 - Math.clz32(mask) - at; return [{ to, at, bits: n, as: 'n' }] }, m = [92, 96, 100, 104].map((i) => v.getUint32(i, true)), a = flags & 3 ? part(m[3], 3) : []
  return loose(bits / 8, flags & 0x20000 ? [...part(m[0], 4), ...a] : flags & 0x40 ? [...part(m[0], 0), ...part(m[1], 1), ...part(m[2], 2), ...a] : a)
}

// ---- pixels that lie one by one

/** The number of a channel as it lies there. */
function raw(b: Uint8Array, at: number, c: Chan): number { let v = 0; for (let k = 0, i = c.at; k < c.bits; ) { const r = i & 7, t = Math.min(8 - r, c.bits - k); v += ((b[at + (i >> 3)] >> r) & ((1 << t) - 1)) * 2 ** k; k += t; i += t } return v }
function lay(o: Uint8Array, at: number, c: Chan, v: number) { for (let k = 0, i = c.at; k < c.bits; ) { const r = i & 7, t = Math.min(8 - r, c.bits - k), m = ((1 << t) - 1) << r, p = at + (i >> 3); o[p] = (o[p] & ~m) | ((Math.floor(v / 2 ** k) << r) & m); k += t; i += t } }
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer)
/** The short ones have no sign, and five or six bits behind the point. */
const float = (v: number, bits: number) => (bits === 32 ? ((u32[0] = v), f32[0]) : DataUtils.fromHalfFloat(bits === 16 ? v : bits === 11 ? v << 4 : v << 5))
const unfloat = (x: number, bits: number) => { if (bits === 32) { f32[0] = x; return u32[0] } const h = DataUtils.toHalfFloat(Math.min(65504, Math.max(bits === 16 ? -65504 : 0, x))); return bits === 16 ? h : bits === 11 ? Math.min(0x7bf, (h + 8) >> 4) : Math.min(0x3df, (h + 16) >> 5) }
function seen(v: number, c: Chan): number {
  if (c.as === 'f') { const x = float(v, c.bits); return c.to === 3 ? Math.round(255 * Math.min(1, Math.max(0, x || 0))) : shades()[DataUtils.toHalfFloat(Math.min(65504, Math.max(0, x || 0)))] }
  const top = 2 ** c.bits - 1
  if (c.as === 'n') return Math.round((v * 255) / top)
  const half = (top - 1) / 2, s = v > half ? v - top - 1 : v
  return Math.round(127.5 + 127.5 * Math.max(-1, s / half))
}
function unseen(now: number, c: Chan, was: number, old: number): number {
  if (c.as === 'f') return unfloat(c.to === 3 ? now / 255 : relit(now, was, old < 0 ? 0 : float(old, c.bits)), c.bits)
  const top = 2 ** c.bits - 1
  if (c.as === 'n') return Math.round((now * top) / 255)
  const half = (top - 1) / 2, s = Math.round(((now - 127.5) / 127.5) * half)
  return s < 0 ? s + top + 1 : s
}

// ---- the file

/** A picture of one size, whole. */
function unpack(way: Way, b: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const o = new Uint8ClampedArray(w * h * 4)
  if (way.side === 1) {
    o.fill(255)
    const c = way.chans!, gray = way.gray, two = !gray && !c.some((x) => x.to === 2) && c.some((x) => x.to < 2)
    // Plain bytes, which most of them have, are only moved.
    const bytes = c.every((x) => x.as === 'n' && x.bits === 8 && x.at % 8 === 0)
    for (let i = 0, p = 0, at = 0; i < w * h; i++, p += 4, at += way.n) {
      if (two) o[p + 1] = o[p + 2] = 0
      for (const x of c) { const v = bytes ? b[at + x.at / 8] : seen(raw(b, at, x), x); if (x.to === 4) o[p] = o[p + 1] = o[p + 2] = v; else o[p + x.to] = v }
    }
    return o
  }
  const q = new Uint8Array(64), half = new Uint16Array(64), across = (w + 3) >> 2
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
    way.read!(b, ((y >> 2) * across + (x >> 2)) * way.n, q, half)
    for (let v = 0; v < 4 && y + v < h; v++) for (let u = 0; u < 4 && x + u < w; u++) { const f = (v * 4 + u) * 4, t = ((y + v) * w + x + u) * 4; o[t] = q[f]; o[t + 1] = q[f + 1]; o[t + 2] = q[f + 2]; o[t + 3] = q[f + 3] }
  }
  return o
}
const sizeOf = (way: Way, w: number, h: number) => (way.side === 1 ? w * h : ((w + 3) >> 2) * ((h + 3) >> 2)) * way.n
interface Old { b: Uint8Array; c: Uint8ClampedArray; w: number; h: number }
/** `at`: where a pixel was before, or -1; `k`: 1 where it still looks the same. */
function repack(way: Way, c: Uint8ClampedArray, w: number, h: number, old: Old | null, at: Int32Array | null, k: Uint8Array | null): Uint8Array {
  const o = new Uint8Array(sizeOf(way, w, h)), luma = (p: number) => Math.round(c[p] * 0.299 + c[p + 1] * 0.587 + c[p + 2] * 0.114)
  if (way.side === 1) {
    for (let i = 0, p = 0, t = 0; i < w * h; i++, p += 4, t += way.n) {
      const f = old && at ? at[i] : -1
      if (f >= 0) { for (let n = 0; n < way.n; n++) o[t + n] = old!.b[f * way.n + n]; if (k?.[i]) continue }
      for (const x of way.chans!) { const now = x.to === 4 ? luma(p) : c[p + x.to], q = f >= 0 ? old!.c[f * 4 + (x.to & 3)] : 0; if (f < 0 || q !== now) lay(o, t, x, unseen(now, x, q, f >= 0 ? raw(old!.b, f * way.n, x) : -1)) }
    }
    return o
  }
  const q = new Uint8Array(64), half = new Uint16Array(64), lit = new Uint16Array(64), was = new Uint8Array(64), across = (w + 3) >> 2, before = old ? (old.w + 3) >> 2 : 0, dummy = new Uint8Array(64)
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
    const to = ((y >> 2) * across + (x >> 2)) * way.n, f = old && at ? at[y * w + x] : -1, fx = f >= 0 ? f % old!.w : 1, fy = f >= 0 ? Math.floor(f / old!.w) : 1
    let same = f >= 0 && !(fx & 3) && !(fy & 3) && w - x >= Math.min(4, old!.w - fx) && h - y >= Math.min(4, old!.h - fy), kept = 0
    for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) {
      // Past the edge of the picture the last row and column go on.
      const X = Math.min(w - 1, x + u), Y = Math.min(h - 1, y + v), i = Y * w + X, p = i * 4, n = v * 4 + u, g = old && at ? at[i] : -1
      if (k?.[i]) kept |= 1 << n
      if (same && X === x + u && Y === y + v && (!k?.[i] || g !== f + v * old!.w + u)) same = false
      q[n * 4] = c[p]; q[n * 4 + 1] = c[p + 1]; q[n * 4 + 2] = c[p + 2]; q[n * 4 + 3] = c[p + 3]
      if (way.gray) q[n * 4] = luma(p)
      if (way.light && g >= 0) {
        const gx = g % old!.w, gy = Math.floor(g / old!.w), e = ((gy & 3) * 4 + (gx & 3)) * 4
        // Blocks lie together, so the one just unpacked nearly always does for the next pixel too.
        const at2 = ((gy >> 2) * before + (gx >> 2)) * way.n
        if (at2 !== last) { way.read!(old!.b, at2, dummy, half); last = at2 }
        for (let z = 0; z < 4; z++) { lit[n * 4 + z] = half[e + z]; was[n * 4 + z] = old!.c[g * 4 + z] }
      } else if (way.light) { lit.fill(0, n * 4, n * 4 + 4); was.fill(0, n * 4, n * 4 + 4) }
    }
    if (same) o.set(old!.b.subarray(((fy >> 2) * before + (fx >> 2)) * way.n, ((fy >> 2) * before + (fx >> 2) + 1) * way.n), to)
    else way.write!(q, o, to, way.light ? lit : null, way.light ? was : null, kept)
  }
  last = -1
  return o
}
let last = -1
/** Half as large, with the color of what cannot be seen left out. */
function smaller(c: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), o = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, a = 0
    for (const v of [0, 1]) for (const u of [0, 1]) { const p = (Math.min(h - 1, y * 2 + v) * w + Math.min(w - 1, x * 2 + u)) * 4, k = c[p + 3]; r += c[p] * k; g += c[p + 1] * k; b += c[p + 2] * k; a += k }
    const t = (y * W + x) * 4
    if (a) { o[t] = r / a; o[t + 1] = g / a; o[t + 2] = b / a; o[t + 3] = a / 4 }
  }
  return o
}
const SIDES = ['Right', 'Left', 'Top', 'Bottom', 'Front', 'Back']
export function openDds(b: Bytes): Scan {
  const v = new DataView(b.buffer, b.byteOffset, b.length)
  if (b.length < 128 || v.getUint32(4, true) !== 124) throw bad()
  const h = v.getUint32(12, true), w = v.getUint32(16, true), caps = v.getUint32(112, true), ten = String.fromCharCode(...b.subarray(84, 88)) === 'DX10' && !!(v.getUint32(80, true) & 4), from = ten ? 148 : 128
  if (b.length < from || !(w > 0 && h > 0)) throw bad()
  if (w * h > 150e6) throw new Error('This picture is larger than Vein can edit. The limit is 150 megapixels.')
  if (caps & 0x200000 || (ten && v.getUint32(132, true) === 4)) throw new Error('This file holds a solid of pixels, one picture behind the other. Vein cannot edit these yet.')
  const way = ten ? newer(v.getUint32(128, true)) : older(v, b)
  if (!way || (way.side === 1 && !way.chans?.length)) throw new Error('This DirectDraw picture packs its pixels in a way that Vein cannot read yet.')
  const cube = ten ? !!(v.getUint32(136, true) & 4) : !!(caps & 0x200), sides = !cube ? 1 : ten ? 6 : [10, 11, 12, 13, 14, 15].filter((i) => (caps >> i) & 1).length || 6, rows = ten ? Math.max(1, v.getUint32(140, true)) : 1
  const levels = Math.max(1, v.getUint32(8, true) & 0x20000 || v.getUint32(108, true) & 0x400000 ? v.getUint32(28, true) : 1), at: number[] = []
  let one = 0
  for (let l = 0; l < Math.min(levels, 32); l++) { at.push(one); one += sizeOf(way, Math.max(1, w >> l), Math.max(1, h >> l)) }
  const many = Math.min(sides * rows, 4096)
  if (from + one * (many - 1) + at[0] + sizeOf(way, w, h) > b.length) throw bad()
  const level = (i: number, l: number) => b.subarray(from + i * one + at[l], from + i * one + at[l] + sizeOf(way, Math.max(1, w >> l), Math.max(1, h >> l)))
  const list = Array.from({ length: many }, (_, i) => ({ w, h, name: cube ? `${SIDES[i % 6]}${rows > 1 ? ' ' + (1 + Math.floor(i / 6)) : ''}` : '' }))
  return {
    kind: 'dds', what: 'Page', list, solid: !way.clear, most: 16384, open: (i) => unpack(way, level(i, 0), w, h),
    note: () => (levels > 1 ? `with ${levels - 1} smaller ${levels > 2 ? 'copies' : 'copy'}` : ''),
    write(sheets) {
      const W = sheets[0].w, H = sheets[0].h, n = sheets.length
      if (sheets.some((s) => s.w !== W || s.h !== H)) throw new Error('All pictures in this file must have one size. Give the others the same size too.')
      if (n !== many && (cube ? n % 6 || !ten : !ten)) throw new Error(cube ? 'This file holds the six sides of a cube. It cannot have more or fewer.' : 'This kind of DirectDraw picture can hold only one page. Save a copy as TIFF to keep them all.')
      // A file with smaller copies gets all of them again at a new size.
      const deep = W === w && H === h ? at.length : levels > 1 ? 1 + Math.floor(Math.log2(Math.max(W, H))) : 1, top = b.slice(0, from), t = new DataView(top.buffer), out: Uint8Array[] = [top]
      t.setUint32(12, H, true); t.setUint32(16, W, true); if (levels > 1) t.setUint32(28, deep, true)
      const pitch = v.getUint32(8, true); if (pitch & 8) t.setUint32(20, W * way.n, true); else if (pitch & 0x80000) t.setUint32(20, sizeOf(way, W, H), true)
      if (ten) t.setUint32(140, n / (cube ? 6 : 1), true)
      for (const s of sheets) {
        if (s.same && s.from !== undefined && W === w && H === h) { out.push(b.subarray(from + s.from * one, from + (s.from + 1) * one)); continue }
        const was = s.from !== undefined ? s.from : -1, first: Old | null = was >= 0 ? { b: level(was, 0), c: unpack(way, level(was, 0), w, h), w, h } : null
        let c = first ? exact(s, first.c) : s.rgba(), k = first ? s.kept() : null, cw = W, ch = H
        out.push(repack(way, c, W, H, first, s.spot(), k))
        const still = k && s.spot()?.every((x, i) => x === i) && W === w && H === h
        for (let l = 1; l < deep; l++) {
          const nw = Math.max(1, cw >> 1), nh = Math.max(1, ch >> 1), next = smaller(c, cw, ch)
          let old: Old | null = null, kept: Uint8Array | null = null, place: Int32Array | null = null
          if (still) {
            // Where nothing below it changed, the smaller copy stays what it was.
            old = { b: level(was, l), c: unpack(way, level(was, l), nw, nh), w: nw, h: nh }; kept = new Uint8Array(nw * nh); place = Int32Array.from({ length: nw * nh }, (_, i) => i)
            for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { let all = 1; for (const V of [0, 1]) for (const U of [0, 1]) if (!k![Math.min(ch - 1, y * 2 + V) * cw + Math.min(cw - 1, x * 2 + U)]) all = 0; if ((kept[y * nw + x] = all)) next.set(old.c.subarray((y * nw + x) * 4, (y * nw + x) * 4 + 4), (y * nw + x) * 4) }
          }
          out.push(repack(way, next, nw, nh, old, place, kept)); c = next; cw = nw; ch = nh; k = kept
        }
      }
      return glue(out)
    },
  }
}
