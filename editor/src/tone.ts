/** Adjustment layers: what each does to a color. They are kept the way Photoshop files hold them, so they go in and out unchanged. */
import type { AdjustmentLayer, Color, CMYK, HueSaturationAdjustmentChannel, LevelsAdjustmentChannel } from 'ag-psd'
import { clamp } from './kit'

export type Fix = AdjustmentLayer
export type Hist = [Uint32Array, Uint32Array, Uint32Array, Uint32Array] // all, red, green, blue
/** The kinds that can be made, with what a new one starts as. */
export const FIXES: [string, string, () => Fix][] = [
  ['levels', 'Levels', () => ({ type: 'levels', channels: [0, 1, 2, 3].map(() => ({ shadowInput: 0, highlightInput: 255, shadowOutput: 0, highlightOutput: 255, midtoneInput: 1 })) })],
  ['curves', 'Curves', () => ({ type: 'curves', channels: [0, 1, 2, 3].map(() => [{ input: 0, output: 0 }, { input: 255, output: 255 }]) })],
  ['brightness/contrast', 'Brightness and contrast', () => ({ type: 'brightness/contrast', brightness: 0, contrast: 0, meanValue: 127, useLegacy: false, labColorOnly: false })],
  ['exposure', 'Exposure', () => ({ type: 'exposure', exposure: 0, offset: 0, gamma: 1 })],
  ['vibrance', 'Vibrance', () => ({ type: 'vibrance', vibrance: 0, saturation: 0 })],
  ['hue/saturation', 'Hue and saturation', () => ({ type: 'hue/saturation', colorize: false, colorization: { hue: 0, saturation: 25, lightness: 0 }, master: { hue: 0, saturation: 0, lightness: 0 }, reds: range(315, 345, 15, 45), yellows: range(15, 45, 75, 105), greens: range(75, 105, 135, 165), cyans: range(135, 165, 195, 225), blues: range(195, 225, 255, 285), magentas: range(255, 285, 315, 345) })],
  ['color balance', 'Color balance', () => ({ type: 'color balance', shadows: none(), midtones: none(), highlights: none(), preserveLuminosity: true })],
  ['black & white', 'Black and white', () => ({ type: 'black & white', reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80, useTint: false, tintColor: { r: 225, g: 211, b: 179 } })],
  ['photo filter', 'Photo filter', () => ({ type: 'photo filter', color: { r: 236, g: 138, b: 0 }, density: 25, preserveLuminosity: true })],
  ['channel mixer', 'Channel mixer', () => ({ type: 'channel mixer', monochrome: false, red: mix(100, 0, 0), green: mix(0, 100, 0), blue: mix(0, 0, 100), gray: mix(40, 40, 20) })],
  ['selective color', 'Selective color', () => ({ type: 'selective color', mode: 'relative', ...Object.fromEntries(SHADES.map((k) => [k, { c: 0, m: 0, y: 0, k: 0 }])) })],
  ['gradient map', 'Gradient map', () => ({ type: 'gradient map', gradientType: 'solid', name: 'Custom', dither: false, reverse: false, smoothness: 4096, colorStops: [{ color: { r: 0, g: 0, b: 0 }, location: 0, midpoint: 50 }, { color: { r: 255, g: 255, b: 255 }, location: 4096, midpoint: 50 }], opacityStops: [{ opacity: 1, location: 0, midpoint: 50 }, { opacity: 1, location: 4096, midpoint: 50 }] })],
  ['invert', 'Invert', () => ({ type: 'invert' })],
  ['posterize', 'Posterize', () => ({ type: 'posterize', levels: 4 })],
  ['threshold', 'Threshold', () => ({ type: 'threshold', level: 128 })],
]
export const SHADES = ['reds', 'yellows', 'greens', 'cyans', 'blues', 'magentas', 'whites', 'neutrals', 'blacks'] as const
export const HUES = ['reds', 'yellows', 'greens', 'cyans', 'blues', 'magentas'] as const
function range(a: number, b: number, c: number, d: number): HueSaturationAdjustmentChannel { return { a, b, c, d, hue: 0, saturation: 0, lightness: 0 } }
const none = () => ({ cyanRed: 0, magentaGreen: 0, yellowBlue: 0 }), mix = (red: number, green: number, blue: number) => ({ red, green, blue, constant: 0 })
export const nameOf = (f: Fix) => FIXES.find(([k]) => k === f.type)?.[1] ?? 'Adjustment'

export function rgbOf(c?: Color): [number, number, number] {
  if (!c) return [0, 0, 0]
  if ('r' in c) return [c.r, c.g, c.b]
  if ('fr' in c) return [c.fr * 255, c.fg * 255, c.fb * 255]
  if ('h' in c) { const [h, s, v] = [c.h * 6, c.s, c.b], f = (n: number) => { const k = (n + h) % 6; return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255 }; return [f(5), f(3), f(1)] }
  if ('c' in c) return [255 - Math.min(255, c.c + c.k), 255 - Math.min(255, c.m + c.k), 255 - Math.min(255, c.y + c.k)]
  if ('l' in c) {
    const y = (c.l * 100 + 16) / 116, x = y + (c.a * 127) / 500, z = y - (c.b * 127) / 200, f = (t: number) => (t > 6 / 29 ? t ** 3 : (t - 16 / 116) / 7.787), X = f(x) * 0.9642, Y = f(y), Z = f(z) * 0.8249
    return [3.1339 * X - 1.6169 * Y - 0.4906 * Z, -0.9788 * X + 1.9161 * Y + 0.0335 * Z, 0.0719 * X - 0.229 * Y + 1.4052 * Z].map((v) => clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1) * 255) as [number, number, number]
  }
  if ('k' in c) return [255 - c.k, 255 - c.k, 255 - c.k]
  return [128, 128, 128]
}
export const hexOf = (c?: Color) => '#' + rgbOf(c).map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')
export const colorFrom = (s: string): Color => ({ r: parseInt(s.slice(1, 3), 16), g: parseInt(s.slice(3, 5), 16), b: parseInt(s.slice(5, 7), 16) })

/** A smooth line through the points of a curve, for each of the 256 values. */
export function spline(points: { input: number; output: number }[]): Uint8ClampedArray {
  const p = [...points].sort((a, b) => a.input - b.input), n = p.length, out = new Uint8ClampedArray(256)
  if (!n) { for (let i = 0; i < 256; i++) out[i] = i; return out }
  const m = new Float64Array(n), u = new Float64Array(n)
  for (let i = 1; i < n - 1; i++) {
    const a = p[i].input - p[i - 1].input || 1, b = p[i + 1].input - p[i].input || 1, s = a / (a + b), q = s * m[i - 1] + 2
    m[i] = (s - 1) / q
    u[i] = ((6 * ((p[i + 1].output - p[i].output) / b - (p[i].output - p[i - 1].output) / a)) / (a + b) - s * u[i - 1]) / q
  }
  for (let i = n - 2; i >= 0; i--) m[i] = m[i] * m[i + 1] + u[i]
  for (let x = 0, k = 0; x < 256; x++) {
    if (x <= p[0].input) { out[x] = p[0].output; continue }
    if (x >= p[n - 1].input) { out[x] = p[n - 1].output; continue }
    while (k < n - 2 && x > p[k + 1].input) k++
    const w = p[k + 1].input - p[k].input || 1, a = (p[k + 1].input - x) / w, b = 1 - a
    out[x] = a * p[k].output + b * p[k + 1].output + (((a ** 3 - a) * m[k] + (b ** 3 - b) * m[k + 1]) * w * w) / 6
  }
  return out
}
const level = (c: LevelsAdjustmentChannel) => (v: number) => c.shadowOutput + (c.highlightOutput - c.shadowOutput) * clamp((v - c.shadowInput) / Math.max(1, c.highlightInput - c.shadowInput), 0, 1) ** (1 / Math.max(0.01, c.midtoneInput))

/** For what treats each of red, green and blue by itself: a table for each. */
function tables(f: Fix, ink?: number): Uint8ClampedArray[] | null {
  const all = (g: (v: number) => number) => { const t = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) t[i] = g(i); return [t, t, t] }
  const layered = (list: ((v: number) => number)[]) => [1, 2, 3].map((k) => { const t = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) t[i] = list[0](clamp(Math.round(list[k]?.(i) ?? i), 0, 255)); return t })
  // Files of grays hold one channel.
  const way = (one: (i: number) => (v: number) => number) => (ink === 1 ? [0, 1, 1, 1].map(one) : [0, 1, 2, 3].map(one))
  switch (f.type) {
    case 'levels': return layered(way((i) => (f.channels?.[i] ? level(f.channels[i]) : (v: number) => v)))
    case 'curves': return layered(way((i) => { const t = f.values?.[i] ?? (f.channels?.[i]?.length ? spline(f.channels[i]) : null); return (v: number) => (t ? t[Math.round(v)] : v) }))
    case 'invert': return all((v) => 255 - v)
    case 'posterize': { const n = clamp(f.levels ?? 4, 2, 255); return all((v) => (Math.floor((v / 256) * n) / (n - 1)) * 255) }
    case 'exposure': { const k = 2 ** (f.exposure ?? 0), o = f.offset ?? 0, g = f.gamma || 1; return all((v) => 255 * Math.max(0, Math.max(0, (v / 255) ** 2.2 * k + o) ** (1 / g)) ** (1 / 2.2)) }
    case 'brightness/contrast': {
      const b = f.brightness ?? 0, c = f.contrast ?? 0
      if (f.useLegacy) { const k = c >= 0 ? 255 / Math.max(1, 255 - c * 2.55) : 1 + c / 100; return all((v) => (v + b - 127.5) * k + 127.5) }
      // Black stays black and white stays white; what lies between moves. The numbers are those psd-tools (MIT) measured in Photoshop.
      const bend = spline([{ input: 0, output: 0 }, { input: 63, output: 63 - c / 4 }, { input: 191, output: 191 + c / 4 }, { input: 255, output: 255 }]), q = b / 150, w = Math.abs(q), xs: number[] = [], ys: number[] = []
      for (let i = 0; i < 256; i++) { const t = i / 255, k = q * t * (1 - t) * 0.5 * (w * (1.65 * t ** 0.35 - t ** 10) + (1 - w) * (1.96 * t ** 0.4 + t ** 4) + t ** 1.25); xs.push((t - k) * 255); ys.push(bend[i] + k * 255) }
      let j = 0
      return all((v) => { if (!v) j = 0; while (j < 254 && xs[j + 1] < v) j++; const d = xs[j + 1] - xs[j] || 1; return ys[j] + (ys[j + 1] - ys[j]) * clamp((v - xs[j]) / d, 0, 1) })
    }
    case 'color balance': {
      const key = ['cyanRed', 'magentaGreen', 'yellowBlue'] as const
      return key.map((k) => { const t = new Uint8ClampedArray(256), s = f.shadows?.[k] ?? 0, m = f.midtones?.[k] ?? 0, h = f.highlights?.[k] ?? 0; for (let i = 0; i < 256; i++) { const x = i / 255, b = 0.333, e = 0.7, low = clamp((x - b) / -0.25 + 0.5, 0, 1) * e, high = clamp((x + b - 1) / 0.25 + 0.5, 0, 1) * e, mid = clamp((x - b) / 0.25 + 0.5, 0, 1) * clamp((x + b - 1) / -0.25 + 0.5, 0, 1) * e; t[i] = i + ((s * low + m * mid + h * high) / 100) * 255 } return t })
    }
  }
  return null
}
const luma = (r: number, g: number, b: number) => r * 0.299 + g * 0.587 + b * 0.114

/** Changes the pixels in place. */
export function toned(p: Uint8ClampedArray, f: Fix, ink?: number): void {
  const T = tables(f, ink)
  if (T) {
    const [R, G, B] = T, keep = f.type === 'color balance' && f.preserveLuminosity !== false
    for (let i = 0; i < p.length; i += 4) {
      if (!keep) { p[i] = R[p[i]]; p[i + 1] = G[p[i + 1]]; p[i + 2] = B[p[i + 2]]; continue }
      const l = luma(p[i], p[i + 1], p[i + 2]), r = R[p[i]], g = G[p[i + 1]], b = B[p[i + 2]], d = l - luma(r, g, b)
      p[i] = r + d; p[i + 1] = g + d; p[i + 2] = b + d
    }
    return
  }
  const each = (g: (r: number, g: number, b: number, out: number[]) => void) => { const o = [0, 0, 0]; let last = -1; for (let i = 0; i < p.length; i += 4) { const k = (p[i] << 16) | (p[i + 1] << 8) | p[i + 2]; if (k !== last) { g(p[i], p[i + 1], p[i + 2], o); last = k } p[i] = o[0]; p[i + 1] = o[1]; p[i + 2] = o[2] } }
  const hueOf = (r: number, g: number, b: number, hi: number, d: number) => (d ? ((hi === r ? (g - b) / d + 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) % 6) * 60 : 0)
  switch (f.type) {
    case 'threshold': { const t = f.level ?? 128; return each((r, g, b, o) => { o[0] = o[1] = o[2] = luma(r, g, b) >= t ? 255 : 0 }) }
    case 'black & white': {
      // The strongest color and the mix of the two strongest say how bright the gray is.
      const w = [f.reds ?? 40, f.yellows ?? 60, f.greens ?? 40, f.cyans ?? 60, f.blues ?? 20, f.magentas ?? 80].map((v) => v / 100), tint = f.useTint ? rgbOf(f.tintColor) : null, tl = tint ? luma(...tint) : 0
      return each((r, g, b, o) => {
        const hi = Math.max(r, g, b), lo = Math.min(r, g, b), mid = r + g + b - hi - lo, one = hi === r ? 0 : hi === g ? 2 : 4, two = lo === b ? 1 : lo === r ? 3 : 5, v = clamp(lo + (hi - mid) * w[one] + (mid - lo) * w[two], 0, 255)
        o[0] = o[1] = o[2] = v
        if (tint) for (let k = 0; k < 3; k++) o[k] = v + (tint[k] - tl) * (1 - Math.abs(v / 127.5 - 1))
      })
    }
    case 'vibrance': {
      const v = (f.vibrance ?? 0) / 100, s = (f.saturation ?? 0) / 100
      return each((r, g, b, o) => { const hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = luma(r, g, b), sat = hi ? (hi - lo) / hi : 0, skin = r > g && g > b ? 0.6 : 1, k = Math.max(0, 1 + s + v * (v > 0 ? (1 - sat) * skin * 1.4 : 1 - sat * 0.4)); o[0] = l + (r - l) * k; o[1] = l + (g - l) * k; o[2] = l + (b - l) * k })
    }
    case 'hue/saturation': {
      const m = f.master ?? { hue: 0, saturation: 0, lightness: 0 }, z = f.colorization ?? m, parts = HUES.map((k) => f[k]).filter((c): c is HueSaturationAdjustmentChannel => !!c && !!(c.hue || c.saturation || c.lightness))
      const share = (c: HueSaturationAdjustmentChannel, h: number) => { const at = (x: number) => (x - c.a + 720) % 360, b = at(c.b), e = at(c.c), d = at(c.d), x = at(h); return x > d ? 0 : x < b ? x / (b || 1) : x <= e ? 1 : (d - x) / (d - e || 1) }
      const put = (h: number, s: number, l: number, o: number[]) => { const a = s * Math.min(l, 1 - l); for (let k = 0; k < 3; k++) { const q = ([0, 8, 4][k] + h / 30) % 12; o[k] = (l - a * Math.max(-1, Math.min(q - 3, 9 - q, 1))) * 255 } }
      const pale = f.colorize ? 0 : m.lightness / 100, shift = (v: number) => (pale > 0 ? v + (255 - v) * pale : v * (1 + pale))
      return each((r, g, b, o) => {
        const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo
        let l = (hi + lo) / 510, s = d ? d / 255 / (1 - Math.abs(2 * l - 1)) : 0, h = hueOf(r, g, b, hi, d), dh = m.hue, ds = m.saturation, dl = 0
        if (f.colorize) { h = (z.hue + 360) % 360; s = z.saturation / 100; dl = z.lightness } else {
          if (d) for (const c of parts) { const k = share(c, h); if (k) { dh += c.hue * k; ds += c.saturation * k; dl += c.lightness * k * s } }
          h = (h + dh + 720) % 360; s = clamp(ds > 0 ? s / (1.01 - Math.min(1, ds / 100)) : s * (1 + ds / 100), 0, 1)
        }
        l = dl > 0 ? l + ((1 - l) * dl) / 100 : l * (1 + dl / 100)
        put(h, s, clamp(l, 0, 1), o)
        if (pale) for (let k = 0; k < 3; k++) o[k] = shift(o[k])
      })
    }
    case 'photo filter': { const c = rgbOf(f.color), k = (f.density ?? 25) / 100, keep = f.preserveLuminosity !== false; return each((r, g, b, o) => { const a = [r, g, b]; for (let i = 0; i < 3; i++) o[i] = a[i] * (1 - k) + ((a[i] * c[i]) / 255) * k; if (keep) { const d = luma(r, g, b) - luma(o[0], o[1], o[2]); o[0] += d; o[1] += d; o[2] += d } }) }
    case 'channel mixer': { const rows = f.monochrome ? [f.gray, f.gray, f.gray] : [f.red, f.green, f.blue]; return each((r, g, b, o) => rows.forEach((c, i) => { o[i] = c ? (r * c.red + g * c.green + b * c.blue) / 100 + c.constant * 2.55 : [r, g, b][i] })) }
    case 'gradient map': {
      const stops = [...(f.colorStops ?? [])].sort((a, b) => a.location - b.location), max = Math.max(1, ...stops.map((s) => s.location)), T = Array.from({ length: 256 }, (_, i) => { const x = ((f.reverse ? 255 - i : i) / 255) * max, k = stops.findIndex((s) => s.location >= x), b = stops[k < 0 ? stops.length - 1 : k], a = stops[Math.max(0, (k < 0 ? stops.length : k) - 1)] ?? b, q = b && a && b.location > a.location ? clamp((x - a.location) / (b.location - a.location), 0, 1) : 1, A = rgbOf(a?.color), B = rgbOf(b?.color); return [0, 1, 2].map((c) => A[c] + (B[c] - A[c]) * q) })
      return each((r, g, b, o) => { const c = T[Math.round(luma(r, g, b))]; o[0] = c[0]; o[1] = c[1]; o[2] = c[2] })
    }
    case 'selective color': {
      const sets = SHADES.map((k) => [k, f[k]] as [string, CMYK | undefined]).filter(([, v]) => v && (v.c || v.m || v.y || v.k)) as [string, CMYK][], rel = f.mode !== 'absolute'
      return each((r, g, b, o) => {
        const a = [r, g, b], hi = Math.max(r, g, b), lo = Math.min(r, g, b), mid = r + g + b - hi - lo, d = [0, 0, 0]
        for (const [k, v] of sets) {
          const w = k === 'whites' ? (lo > 128 ? (lo - 128) * 2 : 0) : k === 'blacks' ? (hi < 128 ? (128 - hi) * 2 : 0) : k === 'neutrals' ? 255 - (Math.abs(hi - 127.5) + Math.abs(lo - 127.5)) : k === 'reds' ? (hi === r ? hi - mid : 0) : k === 'greens' ? (hi === g ? hi - mid : 0) : k === 'blues' ? (hi === b ? hi - mid : 0) : k === 'yellows' ? (lo === b ? mid - lo : 0) : k === 'cyans' ? (lo === r ? mid - lo : 0) : lo === g ? mid - lo : 0
          if (w > 0) [v.c, v.m, v.y].forEach((q, i) => { const ink = 1 - a[i] / 255, x = q / 100, bl = v.k / 100, t = rel ? (x + bl + x * bl) * ink : x + bl; d[i] += clamp(-t, -ink === 0 ? 0 : -a[i] / 255, ink) * w })
        }
        for (let i = 0; i < 3; i++) o[i] = a[i] + d[i]
      })
    }
  }
}
/** How often each value occurs. */
export function histogram(p: Uint8ClampedArray): Hist {
  const h: Hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]
  for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 8) { h[1][p[i]]++; h[2][p[i + 1]]++; h[3][p[i + 2]]++ }
  for (let i = 0; i < 256; i++) h[0][i] = h[1][i] + h[2][i] + h[3][i]
  return h
}
/** Black and white points where the picture starts and ends, a little of both cut off. */
export function autoLevels(h: Hist, each: boolean): Fix {
  const ends = (a: Uint32Array) => { const all = a.reduce((s, v) => s + v, 0) * 0.001; let lo = 0, hi = 255; for (let k = 0; lo < 250 && (k += a[lo]) < all;) lo++; for (let k = 0; hi > lo + 4 && (k += a[hi]) < all;) hi--; return { shadowInput: lo, highlightInput: hi, shadowOutput: 0, highlightOutput: 255, midtoneInput: 1 } }
  const flat = { shadowInput: 0, highlightInput: 255, shadowOutput: 0, highlightOutput: 255, midtoneInput: 1 }
  return { type: 'levels', channels: each ? [flat, ends(h[1]), ends(h[2]), ends(h[3])] : [ends(h[0]), { ...flat }, { ...flat }, { ...flat }] }
}
/** What an agent writes, with its short forms, as a full adjustment. */
export function fixFrom(q: Record<string, unknown>, old?: Fix): Fix {
  const kind = String(q.type ?? old?.type ?? '').toLowerCase(), found = FIXES.find(([k, n]) => k === kind || n.toLowerCase() === kind || k.replace(/\W/g, '') === kind.replace(/\W/g, ''))
  if (!found) throw new Error('There is no such adjustment. These are: ' + FIXES.map(([k]) => k).join(', ') + '.')
  const f = structuredClone(old?.type === found[0] ? old : found[2]()) as Fix & Record<string, unknown>, ch = ['all', 'red', 'green', 'blue'].indexOf(String(q.channel ?? 'all'))
  if (f.type === 'levels' && ch >= 0) { const c = f.channels![ch]; for (const [a, b] of [['black', 'shadowInput'], ['white', 'highlightInput'], ['gamma', 'midtoneInput'], ['outBlack', 'shadowOutput'], ['outWhite', 'highlightOutput']] as const) if (q[a] !== undefined) c[b] = Number(q[a]) }
  if (f.type === 'curves' && ch >= 0 && Array.isArray(q.points)) { f.channels![ch] = q.points.map((p: number[]) => ({ input: Number(p[0]), output: Number(p[1]) })); delete f.values }
  for (const [k, v] of Object.entries(q)) if (!['type', 'channel', 'black', 'white', 'gamma', 'outBlack', 'outWhite', 'points'].includes(k) || (k === 'gamma' && f.type === 'exposure')) f[k] = typeof v === 'string' && /^#[\da-f]{6}$/i.test(v) ? colorFrom(v) : v && typeof v === 'object' && !Array.isArray(v) && f[k] ? { ...(f[k] as object), ...v } : v
  return f
}
