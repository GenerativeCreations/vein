/** How a pile of layers becomes one picture: groups, masks, clipping, blend modes, fills and layer styles, the way Photoshop does it. */
import type { BezierPath, Color, LayerEffectsInfo, LayerVectorMask, PatternInfo, VectorContent } from 'ag-psd'
import { canvas, copyOf, ctxOf, draw, soft, type Group, type Leaf, type Pixels, type Thing } from './draw'
import { hexOf, rgbOf, toned } from './tone'

type Ctx = CanvasRenderingContext2D
type Box = { x: number; y: number; w: number; h: number }

// ---- blend modes

/** What Photoshop calls each blend mode, and what it is called here. Those the browser does not know keep their own name and are worked out below. */
export const BLEND: Record<string, string> = { normal: 'source-over', 'pass through': 'source-over', dissolve: 'dissolve', darken: 'darken', multiply: 'multiply', 'color burn': 'color-burn', 'linear burn': 'linear-burn', 'darker color': 'darker-color', lighten: 'lighten', screen: 'screen', 'color dodge': 'color-dodge', 'linear dodge': 'lighter', 'lighter color': 'lighter-color', overlay: 'overlay', 'soft light': 'soft-light', 'hard light': 'hard-light', 'vivid light': 'vivid-light', 'linear light': 'linear-light', 'pin light': 'pin-light', 'hard mix': 'hard-mix', difference: 'difference', exclusion: 'exclusion', subtract: 'subtract', divide: 'divide', hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity' }
const burn = (b: number, s: number) => (b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s)), dodge = (b: number, s: number) => (b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s)))
const OWN: Record<string, (b: number, s: number) => number> = {
  'linear-burn': (b, s) => b + s - 1, 'vivid-light': (b, s) => (s <= 0 ? 0 : s <= 0.5 ? burn(b, 2 * s) : s >= 1 ? 1 : dodge(b, 2 * s - 1)), 'linear-light': (b, s) => b + 2 * s - 1,
  'pin-light': (b, s) => (s <= 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1)), 'hard-mix': (b, s) => (Math.abs(b + s - 1) < 0.002 ? Math.round(b) : b + s > 1 ? 1 : 0), subtract: (b, s) => b - s, divide: (b, s) => (b <= 0 ? 0 : s <= 0 ? 1 : b / s),
  'color-burn': burn, 'color-dodge': dodge, lighter: (b, s) => b + s, difference: (b, s) => Math.abs(b - s),
}
/** For these the solidity of the layer itself is not the same as its opacity: it fades the color toward the one that changes nothing. */
const REST: Record<string, number> = { 'color-burn': 1, 'linear-burn': 1, 'color-dodge': 0, lighter: 0, difference: 0, 'vivid-light': 0.5, 'linear-light': 0.5 }
const grain = (x: number, y: number) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
const plain = (g: Ctx, f: () => void) => { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); f(); g.restore() }
/** Lays one picture on another of the same size. */
function lay(g: Ctx, c: Pixels, blend: string, alpha = 1, solid = 1) {
  const own = blend === 'dissolve' || blend === 'darker-color' || blend === 'lighter-color' || (blend in OWN && (!(blend in REST) || !/^(color-burn|color-dodge|difference)$/.test(blend) || solid < 1))
  if (!own) return plain(g, () => { g.globalAlpha = alpha * solid; g.globalCompositeOperation = blend as GlobalCompositeOperation; g.drawImage(c, 0, 0) })
  const w = c.width, h = c.height, D = g.getImageData(0, 0, w, h), d = D.data, s = ctxOf(c).getImageData(0, 0, w, h).data, f = OWN[blend], rest = REST[blend], lum = (p: Uint8ClampedArray, i: number) => p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11
  const fade = solid < 1 && rest !== undefined, mix = solid < 1 && blend === 'hard-mix', k = fade || mix ? 1 : solid
  for (let i = 0; i < d.length; i += 4) {
    if (!s[i + 3]) continue
    let a = (s[i + 3] / 255) * alpha * k
    const ab = d[i + 3] / 255
    if (blend === 'dissolve') { const n = i / 4; if (grain(n % w, (n / w) | 0) >= a) continue; d[i] = s[i]; d[i + 1] = s[i + 1]; d[i + 2] = s[i + 2]; d[i + 3] = 255; continue }
    const free = (1 - ab) * a * (fade || mix ? solid : 1), ao = ab + free, take = !f && (blend === 'darker-color' ? lum(s, i) < lum(d, i) : lum(s, i) > lum(d, i))
    for (let j = i; j < i + 3; j++) {
      const b = d[j] / 255, q = s[j] / 255
      let v = f ? (mix ? (b + q * solid - solid) / (1 - solid) : f(b, fade ? rest + (q - rest) * solid : q)) : take ? q : b
      v = v < 0 ? 0 : v > 1 ? 1 : v
      d[j] = (((1 - a) * ab * b + free * q + a * ab * v) / (ao || 1)) * 255
    }
    d[i + 3] = ao * 255
  }
  g.putImageData(D, 0, 0)
}

// ---- masks and paths

const own = (g: Ctx): [Pixels, Ctx] => { const c = canvas(g.canvas.width, g.canvas.height), q = ctxOf(c); q.setTransform(g.getTransform()); return [c, q] }
const cut = (g: Ctx, by: Pixels, out = false) => plain(g, () => { g.globalCompositeOperation = out ? 'destination-out' : 'destination-in'; g.drawImage(by, 0, 0) })
/** The parts of `g` where the thing's mask is not solid are taken away. */
function mask(g: Ctx, t: Thing) {
  if (!t.mask || t.maskOff) return
  const [c, q] = own(g)
  q.translate(t.x + t.w / 2, t.y + t.h / 2)
  if (t.rot) q.rotate((t.rot * Math.PI) / 180)
  if (t.fx || t.fy) q.scale(t.fx ? -1 : 1, t.fy ? -1 : 1)
  q.drawImage(t.mask, -t.w / 2, -t.h / 2, t.w, t.h)
  cut(g, c)
}
/** Where a group shows, over the page as it is now. */
export function groupMask(g: Ctx, p: Group, move?: number[]): Pixels {
  const [c, q] = own(g)
  if (move) q.transform(...(move as [number, number, number, number, number, number]))
  if (p.rest) { plain(q, () => q.fillRect(0, 0, c.width, c.height)); q.clearRect(0, 0, p.mask!.width, p.mask!.height) }
  q.drawImage(p.mask!, 0, 0)
  return c
}
/** A vector mask as solid and see-through parts of a page. */
export function drawn(v: LayerVectorMask, w: number, h: number): Pixels {
  const parts: BezierPath[][] = []
  for (const p of v.paths) if (p.operation || !parts.length) parts.push([p]); else parts.at(-1)!.push(p)
  const c = canvas(w, h), g = ctxOf(c)
  if (parts.length ? /subtract|intersect/.test(parts[0][0].operation ?? '') : v.fillStartsWithAllPixels) g.fillRect(0, 0, w, h)
  for (const list of parts) {
    const op = list[0].operation ?? 'combine'
    g.globalCompositeOperation = op === 'subtract' ? 'destination-out' : op === 'intersect' ? 'destination-in' : op === 'exclude' ? 'xor' : 'source-over'
    g.fill(pathOf(list), list[0].fillRule === 'non-zero' ? 'nonzero' : 'evenodd')
  }
  if (v.invert) { g.globalCompositeOperation = 'xor'; g.fillRect(0, 0, w, h) }
  return c
}
export function pathOf(list: BezierPath[]): Path2D {
  const o = new Path2D()
  for (const p of list) {
    const k = p.knots.map((q) => q.points), n = k.length
    if (!n) continue
    o.moveTo(k[0][2], k[0][3])
    for (let i = 1; i < n + (p.open ? 0 : 1); i++) { const a = k[i - 1], b = k[i % n]; o.bezierCurveTo(a[4], a[5], b[0], b[1], b[2], b[3]) }
    if (!p.open) o.closePath()
  }
  return o
}

// ---- fills

/** A gradient or pattern the way a layer style or a fill layer holds it. */
export type Paint = Exclude<VectorContent, { type: 'color' }> | { type: 'color'; color?: Color }
const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), gam = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * Math.max(0, v) : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055)
/** Oklab, where steps of the same size look the same size. */
const toLab = (c: number[]) => { const [r, g, b] = c.map(lin), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b); return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s] }
const ofLab = ([L, a, b]: number[]) => { const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(gam) }
type Stops = { at: number; c: [number, number, number]; a: number }[]
function stopsOf(p: { type: string; colorStops?: { color: Color; location: number; midpoint: number }[]; opacityStops?: { opacity: number; location: number; midpoint: number }[]; min?: number[]; max?: number[]; roughness?: number; randomSeed?: number; addTransparency?: boolean; colorModel?: string; interpolationMethod?: string }, reverse?: boolean): Stops {
  const out: Stops = []
  if (p.type === 'noise') {
    // The dice of Photoshop are its own: the colors are right, their places are not.
    const n = 24, lo = p.min ?? [0, 0, 0, 0], hi = p.max ?? [1, 1, 1, 1], u = Math.max(1, ...hi) > 1.5 ? 100 : 1, at = (i: number, k: number) => (lo[k] + (hi[k] - lo[k]) * grain(i, k + (p.randomSeed ?? 0))) / u
    for (let i = 0; i <= n; i++) out.push({ at: i / n, c: p.colorModel === 'hsb' ? rgbOf({ h: at(i, 0), s: at(i, 1), b: at(i, 2) } as Color) : [at(i, 0) * 255, at(i, 1) * 255, at(i, 2) * 255], a: p.addTransparency ? at(i, 3) : 1 })
    return out
  }
  const norm = <T extends { location: number; midpoint: number }>(l: T[]) => { const k = Math.max(1, ...l.map((s) => s.location)) > 1.001 ? 4096 : 1; return l.map((s) => ({ ...s, location: s.location / k, midpoint: s.midpoint > 1 ? s.midpoint / 100 : s.midpoint })).sort((a, b) => a.location - b.location) }
  const cs = norm(p.colorStops ?? []), os = norm(p.opacityStops ?? []), marks = new Set<number>()
  const between = <T extends { location: number; midpoint: number }>(l: T[], x: number, get: (s: T) => number[]): number[] => {
    const k = l.findIndex((s) => s.location >= x)
    if (k < 0) return get(l[l.length - 1]); if (k === 0) return get(l[0])
    const a = l[k - 1], b = l[k], m = Math.min(0.99, Math.max(0.01, b.midpoint || 0.5)), v = (x - a.location) / (b.location - a.location || 1), t = v < m ? (0.5 * v) / m : 0.5 + (0.5 * (v - m)) / (1 - m), A = get(a), B = get(b)
    return A.map((q, i) => q + (B[i] - q) * t)
  }
  const [to, from] = p.interpolationMethod === 'perceptual' ? [toLab, ofLab] : p.interpolationMethod === 'linear' ? [(c: number[]) => c.map(lin), (c: number[]) => c.map(gam)] : [(c: number[]) => c, (c: number[]) => c]
  for (const s of [...cs, ...os]) { marks.add(s.location); marks.add(Math.max(0, s.location - 1e-4)) }
  for (let i = 0; i <= 32; i++) marks.add(i / 32)
  for (const x of [...marks].sort((a, b) => a - b)) { const c = cs.length ? from(between(cs, x, (s) => to(rgbOf(s.color)))) : [0, 0, 0], a = os.length ? between(os, x, (s) => [s.opacity])[0] : 1; out.push({ at: x, c: c as [number, number, number], a }) }
  return reverse ? out.map((s) => ({ ...s, at: 1 - s.at })).reverse() : out
}
const css = (s: Stops[number]) => `rgba(${s.c.map((v) => Math.round(v)).join()},${s.a.toFixed(4)})`
/** Fills the page behind `g` with a color, gradient or pattern that is measured from a box. */
export function paint(g: Ctx, p: Paint, box: Box, patterns?: PatternInfo[], page?: Box) {
  const all = () => plain(g, () => g.fillRect(0, 0, g.canvas.width, g.canvas.height))
  g.save()
  if (p.type === 'color') { g.fillStyle = hexOf(p.color); all() }
  else if (p.type === 'pattern') {
    const q = patterns?.find((x) => x.id === p.id)
    if (q && q.bounds.w && q.bounds.h) {
      const c = canvas(q.bounds.w, q.bounds.h), cg = ctxOf(c), d = cg.createImageData(c.width, c.height); d.data.set(q.data.subarray(0, d.data.length)); cg.putImageData(d, 0, 0)
      let k = p.scale || 1, tile = c
      while (k <= 0.5 && tile.width > 1 && tile.height > 1 && !(tile.width % 2) && !(tile.height % 2)) { const n = canvas(tile.width / 2, tile.height / 2); ctxOf(n).drawImage(tile, 0, 0, n.width, n.height); tile = n; k *= 2 }
      const link = p.align !== false ? box : { x: 0, y: 0 }
      const f = g.createPattern(tile, 'repeat')!; f.setTransform(new DOMMatrix().translate(link.x + (p.phase?.x ?? 0), link.y + (p.phase?.y ?? 0)).rotate(-(p.angle ?? 0)).scale(k))
      g.fillStyle = f; fillAll(g)
    }
  } else {
    const b = p.align === false && page ? page : box, st = stopsOf(p, p.reverse), th = ((p.angle ?? 90) * Math.PI) / 180, k = p.scale || 1, cx = b.x + b.w / 2 + (p.offset?.x ?? 0) * b.w, cy = b.y + b.h / 2 + (p.offset?.y ?? 0) * b.h
    // As long as it takes for both ends to lie on the edge of the box.
    const c = Math.cos(th), s = Math.sin(th), len = Math.min(Math.abs(c) > 1e-6 ? b.w / Math.abs(c) : Infinity, Math.abs(s) > 1e-6 ? b.h / Math.abs(s) : Infinity) * k, dx = (c * len) / 2, dy = (-s * len) / 2, style = p.style ?? 'linear'
    const put = (f: CanvasGradient, l = st, from = 0, size = 1) => { for (const x of l) f.addColorStop(Math.min(1, Math.max(0, from + x.at * size)), css(x)); g.fillStyle = f }
    const back = [...st].reverse().map((x) => ({ ...x, at: 1 - x.at }))
    if (style === 'radial' || style === 'shape burst') { put(g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(0.01, len / 2))); fillAll(g) }
    else if (style === 'angle') { put(g.createConicGradient(-th, cx, cy), back); fillAll(g) }
    else if (style === 'reflected') { const f = g.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy); for (const x of back) f.addColorStop(x.at / 2, css(x)); for (const x of st) f.addColorStop(0.5 + x.at / 2, css(x)); g.fillStyle = f; fillAll(g) }
    else if (style === 'diamond') {
      const far = 4 * (b.w + b.h) + g.canvas.width + g.canvas.height, r = Math.max(0.01, len / 2)
      g.translate(cx, cy); g.rotate(-th)
      for (let i = 0; i < 4; i++) { g.save(); g.rotate((i * Math.PI) / 2); g.beginPath(); g.rect(-0.5 / Math.hypot(g.getTransform().a, g.getTransform().b), -0.5, far, far); g.clip(); put(g.createLinearGradient(0, 0, r / 2, r / 2)); g.fillRect(-1, -1, far + 1, far + 1); g.restore() }
    } else { put(g.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy)); fillAll(g) }
  }
  g.restore()
}
/** The whole canvas, with the measure of `g` kept for what it is filled with. */
function fillAll(g: Ctx) { const i = g.getTransform().inverse(), W = g.canvas.width, H = g.canvas.height; g.beginPath(); [[0, 0], [W, 0], [W, H], [0, H]].forEach(([x, y], n) => { const q = i.transformPoint({ x, y }); n ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y) }); g.closePath(); g.fill() }

// ---- styles

const on = (x?: { enabled?: boolean }) => !!x?.enabled
const active = (s?: LayerEffectsInfo) => !!s && !s.disabled && ([s.dropShadow, s.innerShadow, s.stroke, s.solidFill, s.gradientOverlay].some((l) => l?.some(on)) || [s.outerGlow, s.innerGlow, s.patternOverlay, s.bevel, s.satin].some(on))
/** How far each point is from a shape: 1 is right beside it. */
function apart(c: Pixels): Float64Array {
  const w = c.width, h = c.height, p = ctxOf(c).getImageData(0, 0, w, h).data, far = 1e12, D = new Float64Array(w * h), n = Math.max(w, h), f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1)
  for (let i = 0; i < D.length; i++) { const a = p[i * 4 + 3] / 255; D[i] = a <= 0 ? far : a >= 1 ? 0 : (1 - a) ** 2 }
  // The distance to the nearest solid point, first along columns and then along rows.
  const line = (from: number, step: number, len: number) => {
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity
    for (let q = 0; q < len; q++) f[q] = D[from + q * step]
    for (let q = 1; q < len; q++) { let s: number; do { const m = v[k]; s = (f[q] - f[m] + q * q - m * m) / (2 * (q - m)) } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = Infinity }
    for (let q = 0, m = 0; q < len; q++) { while (z[m + 1] < q) m++; D[from + q * step] = f[v[m]] + (q - v[m]) ** 2 }
  }
  for (let x = 0; x < w; x++) line(x, w, h)
  for (let y = 0; y < h; y++) line(y * w, 1, w)
  for (let i = 0; i < D.length; i++) D[i] = Math.sqrt(D[i])
  return D
}
/** A picture made from how far each point is from a shape. */
function around(c: Pixels, f: (d: number, o: Uint8ClampedArray, i: number) => void): Pixels {
  const o = canvas(c.width, c.height), g = ctxOf(o), m = g.createImageData(c.width, c.height), D = apart(c)
  for (let i = 0; i < D.length; i++) f(D[i], m.data, i * 4)
  g.putImageData(m, 0, 0)
  return o
}
/** A shape made thicker all around. */
function grown(c: Pixels, r: number): Pixels { const o = around(c, (d, p, i) => { p[i + 3] = Math.min(1, Math.max(0, r + 1 - d)) * 255 }); ctxOf(o).drawImage(c, 0, 0); return o }
const tinted = (c: Pixels, color: string) => { const o = copyOf(c), q = ctxOf(o); q.globalCompositeOperation = 'source-in'; q.fillStyle = color; q.fillRect(0, 0, o.width, o.height); return o }
/** Everything but the shape. */
const rest = (c: Pixels) => { const o = canvas(c.width, c.height), q = ctxOf(o); q.fillRect(0, 0, o.width, o.height); q.globalCompositeOperation = 'destination-out'; q.drawImage(c, 0, 0); return o }
const mode = (b?: string) => BLEND[b ?? 'normal'] ?? 'source-over'

interface Look { form?: Thing; opacity: number; solid?: number; blend: string; style?: LayerEffectsInfo; apart?: boolean; inner?: boolean }
interface Room { patterns?: PatternInfo[]; light?: number; page: Box; move?: number[] }
/** What a layer covers, where its own colors let some of the page through. */
function silhouette(g: Ctx, t: Thing): Pixels { const [c, q] = own(g); if (t.whole) plain(q, () => q.fillRect(0, 0, c.width, c.height)); else draw(q, { ...t, src: t.solidForm, adj: undefined, opacity: 1, blend: 'source-over', hidden: false }); mask(q, t); return c }
/** Puts a layer on the page: its shadow, itself, what is clipped to it, and what lies over it. `box` is where the layer is. */
function put(g: Ctx, c: Pixels, t: Look, clipped: Node[], box: Box, room: Room) {
  const styled = active(t.style), solid = t.solid ?? 1, q = ctxOf(c)
  q.setTransform(g.getTransform())
  const shape = clipped.length || styled ? (t.form ? silhouette(g, t.form) : copyOf(c)) : c
  const over = (base: Ctx, alpha: number) => { for (const n of clipped) { if (n.t?.kind === 'fix') { fixed(base, n.t, alpha < 1 || base !== q ? shape : undefined, alpha); continue } const [d, dq] = own(g), k = alone(dq, n, room); if (!k) continue; if (active(k.style)) { const was = copyOf(base.canvas), all = copyOf(was), m = ctxOf(all); m.setTransform(base.getTransform()); put(m, d, { ...k, opacity: k.opacity * alpha }, [], n.t ?? edges(n), room); cut(m, shape); cut(ctxOf(was), shape, true); plain(base, () => { base.clearRect(0, 0, was.width, was.height); base.drawImage(was, 0, 0); base.globalCompositeOperation = 'lighter'; base.drawImage(all, 0, 0) }); continue } cut(dq, shape); lay(base, d, k.blend, k.opacity * alpha, k.solid ?? 1) } }
  if (!t.apart) over(q, 1)
  if (!styled) { lay(g, c, t.blend, t.opacity, solid); if (t.apart) over(g, t.opacity); return }
  const s = t.style!, K = g.getTransform(), k = Math.hypot(K.a, K.b), W = c.width, H = c.height, far = W * 2
  const layerOf = (f: (o: Ctx) => void): Pixels => { const o = canvas(W, H); f(ctxOf(o)); return o }
  const cast = (from: Pixels, color: string, dx: number, dy: number, size: number) => layerOf((o) => { o.save(); o.shadowColor = color; o.shadowBlur = size; o.shadowOffsetX = dx + far; o.shadowOffsetY = dy; o.drawImage(from, -far, 0); o.restore() })
  const filled = (p: Paint, by: Pixels) => { const [o, oq] = own(g); paint(oq, p, box, room.patterns, room.page); cut(oq, by); return o }
  // A gradient that follows the outline instead of a line.
  const burst = (p: Paint, ring: Pixels, from: Pixels, size: number) => { if (!('style' in p) || p.style !== 'shape burst') return filled(p, ring); const st = stopsOf(p, p.reverse), o = around(from, (d, m, i) => { const x = Math.min(1, Math.max(0, (d - 0.5) / size)), n = Math.max(1, st.findIndex((q) => q.at >= x)), A = st[n - 1], B = st[n], u = Math.min(1, Math.max(0, (x - A.at) / (B.at - A.at || 1))); for (let j = 0; j < 3; j++) m[i + j] = A.c[j] + (B.c[j] - A.c[j]) * u; m[i + 3] = (A.a + (B.a - A.a) * u) * 255 }); cut(ctxOf(o), ring); return o }
  const lit = (x: { angle?: number; useGlobalLight?: boolean }, d = 120) => (((x.useGlobalLight ? room.light : undefined) ?? x.angle ?? d) * Math.PI) / 180
  const under = (o: Pixels, blend: string, alpha: number, hides = true) => { if (hides) cut(ctxOf(o), shape, true); lay(g, o, blend, alpha * t.opacity) }
  for (const x of [...(s.dropShadow ?? [])].reverse()) if (x.enabled) { const a = lit(x), d = (x.distance?.value ?? 5) * k, z = (x.size?.value ?? 5) * k, more = (z * (x.choke?.value ?? 0)) / 100; under(cast(more ? grown(shape, more) : shape, hexOf(x.color), -Math.cos(a) * d, Math.sin(a) * d, z - more), mode(x.blendMode), x.opacity ?? 0.75, x.layerConceals !== false) }
  if (s.outerGlow?.enabled) { const x = s.outerGlow, z = (x.size?.value ?? 5) * k, color = x.color ?? (x.gradient && 'colorStops' in x.gradient ? x.gradient.colorStops[0]?.color : undefined); const near = Math.max(0.05, x.range ?? 0.5), more = z * (x.choke?.value ?? 0) / 100; under(x.technique === 'precise' ? tinted(around(shape, (d, m, i) => { m[i + 3] = Math.min(1, Math.max(0, 1 - (d - 0.5) / z) / near) * 255 }), hexOf(color)) : spread(cast(more ? grown(shape, more) : shape, hexOf(color), 0, 0, (z - more) * GLOW), 1 / near), mode(x.blendMode), x.opacity ?? 0.75) }
  const lines = [...(s.stroke ?? [])].reverse().filter((x) => x.enabled), paintOf = (x: (typeof lines)[number]): Paint => (x.fillType === 'gradient' && x.gradient ? (x.gradient as Paint) : x.fillType === 'pattern' && x.pattern ? ({ type: 'pattern', ...x.pattern } as Paint) : { type: 'color', color: x.color }), wide = (x: (typeof lines)[number]) => (x.size?.value ?? 3) * k * (x.position === 'center' ? 0.5 : 1)
  let round: Pixels | null = null
  const meet = t.blend === 'source-over' && !t.apart
  for (const x of lines) if (x.position !== 'inside') if (meet && mode(x.blendMode) === 'source-over') { const o = burst(paintOf(x), grown(shape, wide(x)), shape, wide(x)); cut(ctxOf(o), shape, true); round ??= canvas(W, H); lay(ctxOf(round), o, 'source-over', x.opacity ?? 1) } else under(filled(paintOf(x), grown(shape, wide(x))), mode(x.blendMode), x.opacity ?? 1)
  // What lies over the layer, the lowest first.
  const top: [Pixels, string, number][] = []
  if (s.patternOverlay?.enabled) { const x = s.patternOverlay; if (x.pattern) top.push([filled({ type: 'pattern', ...x.pattern, scale: x.scale, angle: x.angle, phase: x.phase, align: x.align } as Paint, shape), mode(x.blendMode), x.opacity ?? 1]) }
  for (const x of [...(s.gradientOverlay ?? [])].reverse()) if (x.enabled && x.gradient) top.push([filled({ ...x.gradient, style: x.type, angle: x.angle, scale: x.scale, offset: x.offset, reverse: x.reverse, align: x.align, interpolationMethod: x.interpolationMethod } as Paint, shape), mode(x.blendMode), x.opacity ?? 1])
  for (const x of [...(s.solidFill ?? [])].reverse()) if (x.enabled) top.push([tinted(shape, hexOf(x.color)), mode(x.blendMode), x.opacity ?? 1])
  if (s.innerGlow?.enabled) { const x = s.innerGlow, z = (x.size?.value ?? 5) * k, color = hexOf(x.color ?? (x.gradient && 'colorStops' in x.gradient ? x.gradient.colorStops[0]?.color : undefined)), more = z * (x.choke?.value ?? 0) / 100, o = spread(cast(more ? grown(rest(shape), more) : rest(shape), color, 0, 0, (z - more) * GLOW), 1 / Math.max(0.05, x.range ?? 0.5)), oq = ctxOf(o); if (x.source === 'center') { const e = o, n = tinted(shape, color); cut(ctxOf(n), e, true); top.push([n, mode(x.blendMode), x.opacity ?? 0.75]) } else { cut(oq, shape); top.push([o, mode(x.blendMode), x.opacity ?? 0.75]) } }
  for (const x of [...(s.innerShadow ?? [])].reverse()) if (x.enabled) { const a = lit(x), d = (x.distance?.value ?? 5) * k, z = (x.size?.value ?? 5) * k, more = (z * (x.choke?.value ?? 0)) / 100, big = layerOf((o) => { const h = rest(shape); o.fillRect(0, 0, W, H); const dx = -Math.cos(a) * d, dy = Math.sin(a) * d; o.clearRect(dx, dy, W, H); o.drawImage(more ? grown(h, more) : h, dx, dy) }), o = cast(big, hexOf(x.color), 0, 0, z - more); cut(ctxOf(o), shape); top.push([o, mode(x.blendMode), x.opacity ?? 0.75]) }
  if (s.satin?.enabled) {
    // Two soft copies of the layer pushed apart; the sheen is where they differ.
    const x = s.satin, a = ((x.angle ?? 19) * Math.PI) / 180, d = (x.distance?.value ?? 11) * k, z = (x.size?.value ?? 14) * k, o = cast(shape, '#000', -Math.cos(a) * d, Math.sin(a) * d, z), oq = ctxOf(o), A = oq.getImageData(0, 0, W, H), B = ctxOf(cast(shape, '#000', Math.cos(a) * d, -Math.sin(a) * d, z)).getImageData(0, 0, W, H).data
    for (let i = 3; i < B.length; i += 4) { const v = Math.abs(A.data[i] - B[i]); A.data[i] = x.invert === false ? v : 255 - v }
    oq.putImageData(A, 0, 0); cut(oq, shape); top.push([tinted(o, hexOf(x.color)), mode(x.blendMode ?? 'multiply'), x.opacity ?? 0.5])
  }
  if (s.bevel?.enabled) top.push(...bevel(shape, s.bevel, k, lit(s.bevel)))
  for (const x of lines) if (x.position !== 'outside') top.push([filled(paintOf(x), layerOf((o) => { o.drawImage(grown(rest(shape), wide(x)), 0, 0); o.globalCompositeOperation = 'destination-in'; o.drawImage(shape, 0, 0) })), mode(x.blendMode), x.opacity ?? 1])
  // On a layer that covers what is below it, the colors go straight on the layer, which keeps its edges clean.
  const one = t.inner || (solid === 1 && t.blend === 'source-over' && !t.apart)
  if (one) for (const [o, b, a] of top) lay(q, o, b, a)
  if (round) { const o = ctxOf(round); o.globalCompositeOperation = 'lighter'; o.globalAlpha = solid; o.drawImage(c, 0, 0); lay(g, round, t.blend, t.opacity) } else lay(g, c, t.blend, t.opacity, solid)
  if (t.apart) over(g, t.opacity)
  if (!one) for (const [o, b, a] of top) lay(g, o, b, a * t.opacity)
}
const GLOW = 0.75
/** Makes a soft edge fuller. */
function spread(c: Pixels, k: number): Pixels { if (Math.abs(k - 1) < 0.01) return c; const g = ctxOf(c), d = g.getImageData(0, 0, c.width, c.height), p = d.data; for (let i = 3; i < p.length; i += 4) p[i] = p[i] * k; g.putImageData(d, 0, 0); return c }
/** The light and dark sides of a raised edge. */
function bevel(shape: Pixels, x: NonNullable<LayerEffectsInfo['bevel']>, k: number, a: number): [Pixels, string, number][] {
  const w = shape.width, h = shape.height, size = Math.max(1, (x.size?.value ?? 5) * k), t = canvas(w, h), g = ctxOf(t); g.drawImage(tinted(shape, '#000'), 0, 0)
  const d = g.getImageData(0, 0, w, h), p = d.data, real = new Uint8ClampedArray(w * h); for (let i = 0; i < real.length; i++) real[i] = p[i * 4 + 3]
  soft(p, w, h, Math.max(1, Math.round(size / 3 + ((x.soften?.value ?? 0) * k) / 2)))
  const lx = Math.cos(a), ly = -Math.sin(a), up = x.direction === 'down' ? -1 : 1, deep = (x.strength ?? 1) * size * 1.4, light = g.createImageData(w, h), dark = g.createImageData(w, h), L = rgbOf(x.highlightColor ?? { r: 255, g: 255, b: 255 }), D = rgbOf(x.shadowColor)
  const e = Math.max(1, Math.round(size / 5)), at = (x: number, y: number) => p[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4 + 3]
  const outer = x.style === 'outer bevel', both = x.style === 'emboss' || x.style === 'pillow emboss'
  for (let y = 1; y < h - 1; y++) for (let q = 1; q < w - 1; q++) {
    const i = y * w + q, m = both ? 255 : outer ? 255 - real[i] : real[i]
    if (!m) continue
    const gx = (at(q - e, y) - at(q + e, y)) / (510 * e), gy = (at(q, y - e) - at(q, y + e)) / (510 * e), v = (gx * lx + gy * ly) * deep * up * (x.style === 'pillow emboss' && real[i] < 128 ? -1 : 1), o = v > 0 ? light.data : dark.data, c = v > 0 ? L : D
    o[i * 4] = c[0]; o[i * 4 + 1] = c[1]; o[i * 4 + 2] = c[2]; o[i * 4 + 3] = Math.min(1, Math.abs(v)) * m
  }
  const made = (q: ImageData) => { const c = canvas(w, h); ctxOf(c).putImageData(q, 0, 0); return c }
  return [[made(dark), mode(x.shadowBlendMode ?? 'multiply'), x.shadowOpacity ?? 0.75], [made(light), mode(x.highlightBlendMode ?? 'screen'), x.highlightOpacity ?? 0.75]]
}

// ---- the pile

/** New colors, but as see-through as it was. */
function asSolid(g: Ctx, was: Pixels) { const w = was.width, h = was.height, d = g.getImageData(0, 0, w, h), p = d.data, q = ctxOf(was).getImageData(0, 0, w, h).data; for (let i = 3; i < p.length; i += 4) p[i] = q[i]; g.putImageData(d, 0, 0) }
/** An adjustment layer: what is on `g` so far, seen through it. `only`: just where this is. */
function fixed(g: Ctx, t: Thing, only?: Pixels, alpha = 1) {
  if (!t.fix) return
  const w = g.canvas.width, h = g.canvas.height, d = g.getImageData(0, 0, w, h), op = t.opacity * alpha * (t.solid ?? 1)
  toned(d.data, t.fix, t.ink)
  if (op === 1 && t.blend === 'source-over' && (!t.mask || t.maskOff) && !only) return void g.putImageData(d, 0, 0)
  const [c, q] = own(g)
  q.putImageData(d, 0, 0); mask(q, t); if (only) cut(q, only)
  if (t.blend === 'source-over') return plain(g, () => { g.globalAlpha = op; g.globalCompositeOperation = 'source-atop'; g.drawImage(c, 0, 0) })
  const was = copyOf(g.canvas)
  lay(g, c, t.blend, op); asSolid(g, was)
}

interface Node { t?: Thing; g?: Group; kids: Node[]; clip: boolean }
/** The groups each thing is in. What was added since the file was opened is in the groups that both its neighbors are in. */
export function groupsOf(things: Thing[]): Group[][] {
  const next: Group[][] = []
  let after: Group[] = []
  for (let i = things.length; i--;) { next[i] = after; if (things[i].from) after = things[i].within ?? [] }
  let before: Group[] = []
  return things.map((t, i) => { if (t.from) return (before = t.within ?? []); let n = 0; while (n < before.length && before[n] === next[i][n]) n++; return before.slice(0, n) })
}
function tree(things: Thing[]): Node[] {
  const root: Node[] = [], open: Node[] = [], paths = groupsOf(things)
  things.forEach((t, i) => {
    const path = paths[i]
    let n = 0
    while (n < open.length && n < path.length && open[n].g === path[n]) n++
    open.length = n
    for (const g of path.slice(n)) { const m = { g, kids: [], clip: !!g.clip }; (open.at(-1)?.kids ?? root).push(m); open.push(m) }
    ;(open.at(-1)?.kids ?? root).push({ t, kids: [], clip: !!t.clip })
  })
  return root
}
const shown = (n: Node): boolean => (n.t ? !n.t.hidden && n.t.kind !== 'kept' : n.kids.some(shown))
/** Nothing in it that could tell what it lies on. */
const mild = (n: Node): boolean => !shown(n) || (n.t ? n.t.kind !== 'fix' && n.t.blend === 'source-over' : (n.g!.blend === 'source-over' && n.kids.every(mild)))
const native = (b: string) => b === 'source-over' || (!(b in OWN) && !/^(dissolve|darker-color|lighter-color)$/.test(b)) || /^(color-burn|color-dodge|difference)$/.test(b)
/** One layer or group by itself on an empty page. Gives how it is to be laid on the rest. */
function alone(q: Ctx, n: Node, room: Room): Look | null {
  if (!shown(n)) return null
  if (n.t) { draw(q, { ...n.t, opacity: 1, blend: 'source-over' }); mask(q, n.t); return n.t.solidForm || n.t.whole ? { ...n.t, form: n.t } : n.t }
  inGroup(q, n, room)
  return n.g!
}
function inGroup(q: Ctx, n: Node, room: Room) {
  const p = n.g!, b = p.board
  if (b) {
    q.save(); if (room.move) q.transform(...(room.move as [number, number, number, number, number, number]))
    const M = q.getTransform(); if (b.color) { q.fillStyle = b.color; q.fillRect(b.x, b.y, b.w, b.h) } q.restore()
    pile(q, n.kids, room)
    const [c, cq] = own(q); cq.setTransform(M); cq.fillRect(b.x, b.y, b.w, b.h); cut(q, c)
  } else pile(q, n.kids, room)
  if (p.mask) cut(q, groupMask(q, p, room.move))
}
/** How far outside or inside its edge a style looks. */
const reach = (s: LayerEffectsInfo) => Math.min(400, Math.max(0, ...[...(s.dropShadow ?? []), ...(s.innerShadow ?? []), ...(s.stroke ?? []), s.outerGlow, s.innerGlow, s.bevel].map((x) => (x?.enabled ? (x.size?.value ?? 5) * 1.5 + ('distance' in x ? x.distance?.value ?? 0 : 0) : 0))))
function pile(g: Ctx, list: Node[], room: Room, whole?: Node) {
  for (let i = 0; i < list.length; i++) {
    const n = list[i], t = n.t, p = n.g, clipped: Node[] = []
    let based = false
    if (!n.clip || i === 0) while (list[i + 1]?.clip) { const o = list[++i]; based = true; if (shown(o)) clipped.push(o) }
    if (!shown(n)) continue
    if (n !== whole && active((t ?? p)!.style) && t?.kind !== 'fix') {
      // An edge of the picture is not an edge of the layer: what goes on past it decides how styles look there. Only the part they reach is worked out.
      const M = g.getTransform(), e = edges(n), r = Math.ceil(reach((t ?? p)!.style!) * Math.hypot(M.a, M.b)) + 3, W = g.canvas.width, H = g.canvas.height, at = [[e.x, e.y], [e.x + e.w, e.y], [e.x, e.y + e.h], [e.x + e.w, e.y + e.h]].map(([x, y]) => M.transformPoint({ x, y })), all = !!t?.whole, turn = t?.rot ? Math.hypot(e.w, e.h) * Math.hypot(M.a, M.b) / 2 : 0
      const xs = at.map((q) => q.x), ys = at.map((q) => q.y), x0 = Math.max(-r, all ? -r : Math.floor(Math.min(...xs) - turn) - r), y0 = Math.max(-r, all ? -r : Math.floor(Math.min(...ys) - turn) - r), x1 = Math.min(W + r, all ? W + r : Math.ceil(Math.max(...xs) + turn) + r), y1 = Math.min(H + r, all ? H + r : Math.ceil(Math.max(...ys) + turn) + r)
      if (x1 <= x0 || y1 <= y0) continue
      const big = canvas(x1 - x0, y1 - y0), q = ctxOf(big)
      q.drawImage(g.canvas, -x0, -y0); q.setTransform(M.a, M.b, M.c, M.d, M.e - x0, M.f - y0); pile(q, [n, ...clipped], room, n)
      plain(g, () => { g.clearRect(x0, y0, big.width, big.height); g.drawImage(big, x0, y0) })
      continue
    }
    if (t?.kind === 'fix') { fixed(g, t); for (const o of clipped) if (o.t?.kind === 'fix') fixed(g, o.t); else { const [c, q] = own(g), k = alone(q, o, room), was = copyOf(g.canvas); if (!k) continue; mask(q, t); lay(g, c, k.blend, k.opacity, k.solid ?? 1); asSolid(g, was) } continue }
    if (t) {
      const s = t.solid ?? 1
      if (!clipped.length && !active(t.style) && (!t.mask || t.maskOff) && native(t.blend) && (s === 1 || t.blend === 'source-over')) { draw(g, s === 1 ? t : { ...t, opacity: t.opacity * s }); continue }
      const [c, q] = own(g)
      put(g, c, alone(q, n, room)!, clipped, t, room)
      continue
    }
    const look = p!, bare = !based && !active(look.style) && !look.board && (look.solid ?? 1) === 1, full = look.opacity * (look.solid ?? 1) === 1 && !look.mask
    if (bare && full && (look.through || (look.blend === 'source-over' && n.kids.every(mild)))) { pile(g, n.kids, room); continue }
    if (bare && look.through && !n.kids.every(mild)) {
      // What is below shows through to the layers of the group; then the whole of it fades back to how it was.
      const was = copyOf(g.canvas), m = look.mask ? groupMask(g, look, room.move) : null
      pile(g, n.kids, room)
      const now = copyOf(g.canvas), a = look.opacity * (look.solid ?? 1), [w, wq] = own(g)
      plain(wq, () => { wq.globalAlpha = a; if (m) wq.drawImage(m, 0, 0); else wq.fillRect(0, 0, w.width, w.height) })
      cut(ctxOf(now), w); cut(ctxOf(was), w, true)
      plain(g, () => { g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.drawImage(was, 0, 0); g.globalCompositeOperation = 'lighter'; g.drawImage(now, 0, 0) })
      continue
    }
    const [c, q] = own(g)
    alone(q, n, room); put(g, c, look, clipped, edges(n), room)
  }
}
function edges(n: Node): Box {
  let x = Infinity, y = Infinity, X = -Infinity, Y = -Infinity
  const see = (m: Node) => { if (!shown(m)) return; if (m.t && m.t.kind !== 'fix') { x = Math.min(x, m.t.x); y = Math.min(y, m.t.y); X = Math.max(X, m.t.x + m.t.w); Y = Math.max(Y, m.t.y + m.t.h) } m.kids.forEach(see) }
  see(n)
  return x < X ? { x, y, w: X - x, h: Y - y } : { x: 0, y: 0, w: 1, h: 1 }
}
/** Draws things in order, with their groups, masks, adjustments, clipping and styles. `l` is the page they are on. */
export function drawAll(g: Ctx, things: Thing[], l: Pick<Leaf, 'move' | 'file'> = {}) {
  const m = g.getTransform()
  const o = m.inverse().transformPoint({ x: g.canvas.width, y: g.canvas.height })
  pile(g, tree(things), { move: l.move, page: { x: 0, y: 0, w: o.x, h: o.y }, ...l.file })
}
