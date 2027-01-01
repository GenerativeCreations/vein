/** What pictures and PDF pages have in common: a page with things on it, and how each thing is drawn. */
import { clamp } from './kit'
import type { Patch } from './pdftext'
import type { Fix } from './tone'
import { drawAll } from './layers'
import type { LayerEffectsInfo, PatternInfo } from 'ag-psd'

export type Kind = 'image' | 'text' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'cover' | 'ink' | 'marker' | 'mark' | 'fix' | 'kept'
export type Pixels = HTMLCanvasElement
export interface Adjust { exposure?: number; brightness?: number; contrast?: number; highlights?: number; shadows?: number; saturation?: number; warmth?: number; hue?: number; blur?: number; sharpen?: number; gray?: number; invert?: number }
export interface Stroke { p: number[]; c: string; w: number }
/** One thing on a page. Never changed in place: an edit makes a new one, which is what undo goes back to. */
export interface Thing {
  id: number; kind: Kind; name: string
  x: number; y: number; w: number; h: number; rot: number; opacity: number; blend: string; hidden?: boolean; locked?: boolean
  color: string; fill: string; width: number
  text?: string; font?: string; size?: number; bold?: boolean; italic?: boolean; under?: boolean; align?: 'left' | 'center' | 'right'
  /** Strokes, ends of a line, or marked boxes, measured in a box of bw by bh that is stretched to w by h. */
  strokes?: Stroke[]; bw?: number; bh?: number
  src?: Pixels; adj?: Adjust; fx?: boolean; fy?: boolean
  /** Where the thing shows: a picture whose solid parts let it through, stretched over the thing's box. */
  mask?: Pixels; maskOff?: boolean
  /** What an adjustment layer does to everything below it. */
  fix?: Fix
  /** Shows only where the thing below it is, and an adjustment changes only that thing. */
  clip?: boolean
  /** Shadow, outline and glow, as Photoshop files hold them. */
  style?: LayerEffectsInfo
  /** How solid the layer itself is; its shadow, outline and glow stay as they are. */
  solid?: number
  /** Layers clipped to this one blend with the page instead of with it; colors laid over it blend along with it. */
  apart?: boolean; inner?: boolean
  /** What it covers when its own colors let the page through: the outline of a shape with a see-through gradient. */
  solidForm?: Pixels
  /** Styles and clipped layers cover all of the page, not only where this has something on it. */
  whole?: boolean
  /** The kind of color the file holds, where adjustments mean something else than for red, green and blue. */
  ink?: number
  /** The groups it is in, outermost first. */
  within?: Group[]
  /** What the file had for this, so an untouched layer or note goes back as it was. */
  from?: unknown
}
/** A group of layers. Its mask lies over the page as it was in the file; `rest` says if it shows beyond the mask. */
export interface Group { key: object; name: string; opacity: number; solid?: number; through: boolean; blend: string; mask?: Pixels; rest?: boolean; clip?: boolean; style?: LayerEffectsInfo; board?: { x: number; y: number; w: number; h: number; color: string } }
/** `move` leads from the page as it was in the file to the page as it is now, after cropping or turning. `file` holds the patterns of the file and where its light comes from. `seen` is the picture the program that made the file saved in it, right for as long as these are its things. */
export interface Leaf { id: number; w: number; h: number; things: Thing[]; pdf?: PdfPage; back?: string; move?: number[]; file?: { patterns?: PatternInfo[]; light?: number }; seen?: { of: Thing[]; c: Pixels }
  /** Which page of its file it was. */
  of?: number
  /** How long it shows, as a frame of a moving picture. */
  wait?: number }
/** `edits`: changes to the words of the page, in the order they were made. */
export interface PdfPage { doc: number; page: number; rot: number; dx: number; dy: number; gone: string[]; edits?: Patch[] }

let last = 0
export const newId = () => ++last
export const thing = (kind: Kind, x: number, y: number, w: number, h: number, more: Partial<Thing> = {}): Thing => ({ id: newId(), kind, name: '', x, y, w, h, rot: 0, opacity: 1, blend: 'source-over', color: '#e5566b', fill: '', width: 3, ...more })

export function canvas(w: number, h: number): Pixels { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c }
export const ctxOf = (c: Pixels, often = false) => c.getContext('2d', { willReadFrequently: often })!
export function copyOf(c: Pixels): Pixels { const n = canvas(c.width, c.height); ctxOf(n).drawImage(c, 0, 0); return n }

const FAMILY: Record<string, string> = { Helvetica: 'Helvetica,Arial,sans-serif', 'Times New Roman': '"Times New Roman",Times,serif', 'Courier New': '"Courier New",Courier,monospace' }
export const fontOf = (t: Thing) => `${t.italic ? 'italic ' : ''}${t.bold ? 'bold ' : ''}${t.size ?? 16}px ${FAMILY[t.font ?? 'Helvetica'] ?? `"${t.font}",sans-serif`}`
export const LINE = 1.25
const ruler = ctxOf(canvas(1, 1))
/** Text broken into lines the way it is drawn, on screen and in the saved file. */
export function linesOf(t: Thing): { s: string; x: number; w: number }[] {
  ruler.font = fontOf(t)
  const wide = (s: string) => ruler.measureText(s).width, out: string[] = []
  for (const para of (t.text ?? '').split('\n')) {
    let line = ''
    for (let word of para.split(/(?<=\s)/)) {
      while (wide(word.trimEnd()) > t.w && word.length > 1) { let n = word.length - 1; while (n > 1 && wide((line + word).slice(0, line.length + n)) > t.w) n--; if (line) { out.push(line); line = ''; continue } out.push(word.slice(0, n)); word = word.slice(n) }
      if (line && wide((line + word).trimEnd()) > t.w) { out.push(line); line = '' }
      line += word
    }
    out.push(line)
  }
  return out.map((s) => { const w = wide(s.trimEnd()); return { s: s.trimEnd(), w, x: t.align === 'center' ? (t.w - w) / 2 : t.align === 'right' ? t.w - w : 0 } })
}
export const tall = (t: Thing) => Math.max(1, linesOf(t).length) * (t.size ?? 16) * LINE

export function draw(ctx: CanvasRenderingContext2D, t: Thing) {
  if (t.hidden || t.kind === 'kept' || t.kind === 'fix') return
  ctx.save()
  ctx.globalAlpha = t.opacity
  ctx.globalCompositeOperation = t.blend as GlobalCompositeOperation
  ctx.translate(t.x + t.w / 2, t.y + t.h / 2)
  if (t.rot) ctx.rotate((t.rot * Math.PI) / 180)
  if (t.fx || t.fy) ctx.scale(t.fx ? -1 : 1, t.fy ? -1 : 1)
  ctx.translate(-t.w / 2, -t.h / 2)
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = t.width; ctx.strokeStyle = t.color; ctx.fillStyle = t.fill || t.color
  if (t.kind === 'image') { ctx.imageSmoothingQuality = 'high'; const p = pixels(t); if (!p) return; const m = ctx.getTransform(), near = Math.hypot(m.a, m.b) >= 3 && Math.abs(p.width - t.w) < 0.01 && Math.abs(p.height - t.h) < 0.01; if (near) ctx.imageSmoothingEnabled = false; ctx.drawImage(p, 0, 0, t.w, t.h); if (near) ctx.imageSmoothingEnabled = true }
  else if (t.kind === 'cover') { ctx.fillStyle = t.fill || '#000000'; ctx.fillRect(0, 0, t.w, t.h) }
  else if (t.kind === 'rect' || t.kind === 'ellipse') {
    ctx.beginPath()
    if (t.kind === 'rect') { ctx.lineJoin = 'miter'; ctx.rect(0, 0, t.w, t.h) } else ctx.ellipse(t.w / 2, t.h / 2, t.w / 2, t.h / 2, 0, 0, 7)
    if (t.fill) ctx.fill()
    if (t.color && t.width) ctx.stroke()
  } else if (t.kind === 'text') {
    if (t.fill) { ctx.fillRect(-2, -1, t.w + 4, t.h + 2) }
    ctx.font = fontOf(t); ctx.fillStyle = t.color; ctx.textBaseline = 'alphabetic'
    const s = t.size ?? 16
    linesOf(t).forEach((l, i) => { const y = i * s * LINE + s * 0.96; ctx.fillText(l.s, l.x, y); if (t.under) ctx.fillRect(l.x, y + s * 0.1, l.w, Math.max(0.5, s * 0.06)) })
  } else {
    const kx = t.w / (t.bw || 1), ky = t.h / (t.bh || 1)
    for (const s of t.strokes ?? []) {
      ctx.strokeStyle = s.c; ctx.fillStyle = s.c; ctx.lineWidth = s.w
      if (t.kind === 'mark') { ctx.fillRect(s.p[0] * kx, s.p[1] * ky, s.p[2] * kx, s.p[3] * ky); continue }
      const q = s.p.map((v, i) => v * (i % 2 ? ky : kx))
      if (t.kind === 'marker') ctx.lineCap = 'butt'
      if (t.kind === 'line' || t.kind === 'arrow') { arrow(ctx, q, t.kind === 'arrow' ? s.w : 0); continue }
      curve(ctx, q); ctx.stroke()
    }
  }
  ctx.restore()
}
/** A smooth line through the points of a stroke. */
function curve(ctx: CanvasRenderingContext2D, q: number[]) {
  ctx.beginPath(); ctx.moveTo(q[0], q[1])
  if (q.length === 2) { ctx.lineTo(q[0] + 0.01, q[1]); return }
  for (let i = 2; i < q.length - 2; i += 2) ctx.quadraticCurveTo(q[i], q[i + 1], (q[i] + q[i + 2]) / 2, (q[i + 1] + q[i + 3]) / 2)
  ctx.lineTo(q[q.length - 2], q[q.length - 1])
}
/** The three corners of an arrow's head. */
export function head(q: number[], w: number): number[] {
  const a = Math.atan2(q[3] - q[1], q[2] - q[0]), n = 6 + w * 3
  return [q[2], q[3], q[2] - n * Math.cos(a - 0.45), q[3] - n * Math.sin(a - 0.45), q[2] - n * Math.cos(a + 0.45), q[3] - n * Math.sin(a + 0.45)]
}
function arrow(ctx: CanvasRenderingContext2D, q: number[], w: number) {
  let [x, y] = [q[2], q[3]]
  if (w) { const h = head(q, w); ctx.beginPath(); ctx.moveTo(h[0], h[1]); ctx.lineTo(h[2], h[3]); ctx.lineTo(h[4], h[5]); ctx.closePath(); ctx.fill(); x = (h[2] + h[4]) / 2; y = (h[3] + h[5]) / 2 }
  ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(x, y); ctx.stroke()
}

/** Page coordinates to a thing's own, undoing its turn and flips. */
export function inside(t: Thing, x: number, y: number): [number, number] {
  const a = (-t.rot * Math.PI) / 180, dx = x - t.x - t.w / 2, dy = y - t.y - t.h / 2
  let u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a)
  if (t.fx) u = -u
  if (t.fy) v = -v
  return [u + t.w / 2, v + t.h / 2]
}
export function hit(t: Thing, x: number, y: number, near: number): boolean {
  if (t.hidden || t.locked || t.kind === 'fix') return false
  const [u, v] = inside(t, x, y)
  if (u < -near || v < -near || u > t.w + near || v > t.h + near) return false
  if (!/^(ink|marker|line|arrow|mark)$/.test(t.kind)) return t.kind !== 'rect' && t.kind !== 'ellipse' || !!t.fill || u < near + t.width || v < near + t.width || u > t.w - near - t.width || v > t.h - near - t.width || t.kind === 'ellipse'
  return strokeAt(t, u, v, near) >= 0
}
export function strokeAt(t: Thing, u: number, v: number, near: number): number {
  const kx = t.w / (t.bw || 1), ky = t.h / (t.bh || 1)
  return (t.strokes ?? []).findLastIndex((s) => {
    if (t.kind === 'mark') return u >= s.p[0] * kx && v >= s.p[1] * ky && u <= (s.p[0] + s.p[2]) * kx && v <= (s.p[1] + s.p[3]) * ky
    const lim = near + s.w / 2
    for (let i = 0; i < s.p.length; i += 2) {
      const ax = s.p[i] * kx, ay = s.p[i + 1] * ky, bx = (s.p[i + 2] ?? s.p[i]) * kx, by = (s.p[i + 3] ?? s.p[i + 1]) * ky, l = (bx - ax) ** 2 + (by - ay) ** 2, k = l ? clamp(((u - ax) * (bx - ax) + (v - ay) * (by - ay)) / l, 0, 1) : 0
      if (Math.hypot(u - ax - k * (bx - ax), v - ay - k * (by - ay)) <= lim) return true
    }
    return false
  })
}
/** The upright box around a turned thing. */
export function around(t: Thing): { x: number; y: number; w: number; h: number } {
  const a = (t.rot * Math.PI) / 180, w = Math.abs(t.w * Math.cos(a)) + Math.abs(t.h * Math.sin(a)), h = Math.abs(t.w * Math.sin(a)) + Math.abs(t.h * Math.cos(a))
  return { x: t.x + (t.w - w) / 2, y: t.y + (t.h - h) / 2, w, h }
}
/** Strokes put into a box of their own, with their places on the page kept. */
export function boxed(kind: Kind, strokes: Stroke[], more: Partial<Thing>): Thing {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const s of strokes) for (let i = 0; i < s.p.length; i += 2) { x0 = Math.min(x0, s.p[i]); y0 = Math.min(y0, s.p[i + 1]); x1 = Math.max(x1, s.p[i]); y1 = Math.max(y1, s.p[i + 1]) }
  const w = Math.max(0.5, x1 - x0), h = Math.max(0.5, y1 - y0)
  return thing(kind, x0, y0, w, h, { bw: w, bh: h, strokes: strokes.map((s) => ({ ...s, p: s.p.map((v, i) => v - (i % 2 ? y0 : x0)) })), ...more })
}
/** A stroke added to a thing that already holds some. */
export function joined(t: Thing, s: Stroke): Thing {
  const kx = t.w / (t.bw || 1), ky = t.h / (t.bh || 1)
  const all = [...(t.strokes ?? []).map((q) => ({ ...q, p: q.p.map((v, i) => (i % 2 ? t.y + v * ky : t.x + v * kx)) })), s]
  const { id, name, opacity, blend, color, width } = t
  return { ...boxed(t.kind, all, { name, opacity, blend, color, width }), id }
}

// ---- pixels

const ready = new WeakMap<Pixels, Map<string, Pixels>>()
export function pixels(t: Thing): Pixels | null {
  if (!t.src) return null
  if (!t.adj || !Object.values(t.adj).some(Boolean)) return t.src
  const key = JSON.stringify(t.adj)
  let m = ready.get(t.src)
  if (!m) ready.set(t.src, (m = new Map()))
  if (!m.has(key)) { if (m.size > 3) m.delete(m.keys().next().value!); m.set(key, adjusted(t.src, t.adj)) }
  return m.get(key)!
}
export function adjusted(src: Pixels, a: Adjust): Pixels {
  const w = src.width, h = src.height, out = canvas(w, h), g = ctxOf(out), d = ctxOf(src).getImageData(0, 0, w, h), p = d.data
  const n = (k: keyof Adjust) => (a[k] ?? 0) / 100
  const lut = new Uint8ClampedArray(256), con = n('contrast'), k = con >= 0 ? 1 + con * 2 : 1 + con, ex = 2 ** (n('exposure') * 2)
  for (let i = 0; i < 256; i++) { let v = (i / 255) * ex + n('brightness') * 0.5; v = (v - 0.5) * k + 0.5; lut[i] = v * 255 }
  const sat = 1 + n('saturation'), gray = n('gray'), warm = n('warmth') * 40, hi = n('highlights') * 90, sh = n('shadows') * 90, inv = n('invert')
  const c = Math.cos(n('hue') * Math.PI), s = Math.sin(n('hue') * Math.PI), M = [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072]
  for (let i = 0; i < p.length; i += 4) {
    let r = lut[p[i]], gr = lut[p[i + 1]], b = lut[p[i + 2]]
    if (warm) { r += warm; b -= warm }
    if (hi || sh) { const l = (r * 0.3 + gr * 0.59 + b * 0.11) / 255, q = hi * l * l + sh * (1 - l) * (1 - l); r += q; gr += q; b += q }
    if (s || c < 1) { const x = M[0] * r + M[1] * gr + M[2] * b, y = M[3] * r + M[4] * gr + M[5] * b; b = M[6] * r + M[7] * gr + M[8] * b; r = x; gr = y }
    if (sat !== 1 || gray) { const l = r * 0.299 + gr * 0.587 + b * 0.114, q = sat * (1 - gray); r = l + (r - l) * q; gr = l + (gr - l) * q; b = l + (b - l) * q }
    if (inv) { r += (255 - 2 * r) * inv; gr += (255 - 2 * gr) * inv; b += (255 - 2 * b) * inv }
    p[i] = r; p[i + 1] = gr; p[i + 2] = b
  }
  if (a.blur) soft(p, w, h, Math.max(1, Math.round((a.blur / 100) * Math.max(4, Math.min(w, h) / 20))))
  if (a.sharpen) { const b = new Uint8ClampedArray(p), f = (a.sharpen / 100) * 1.6; soft(b, w, h, 1); for (let i = 0; i < p.length; i++) if (i % 4 !== 3) p[i] += (p[i] - b[i]) * f }
  g.putImageData(d, 0, 0)
  return out
}
/** Three box blurs, which together look like the soft blur everyone expects. Colors are weighed by how solid they are. */
export function soft(p: Uint8ClampedArray, w: number, h: number, r: number) {
  for (let i = 0; i < p.length; i += 4) { const a = p[i + 3] / 255; if (a < 1) { p[i] *= a; p[i + 1] *= a; p[i + 2] *= a } }
  const t = new Uint8ClampedArray(p.length), n = r * 2 + 1
  for (let pass = 0; pass < 3; pass++) for (const [A, B, len, step, lines, jump] of [[p, t, w, 4, h, w * 4], [t, p, h, w * 4, w, 4]] as [Uint8ClampedArray, Uint8ClampedArray, number, number, number, number][]) for (let y = 0; y < lines; y++) for (let ch = 0; ch < 4; ch++) {
    const o = y * jump + ch
    let sum = 0
    for (let x = -r; x <= r; x++) sum += A[o + clamp(x, 0, len - 1) * step]
    for (let x = 0; x < len; x++) { B[o + x * step] = sum / n; sum += A[o + Math.min(len - 1, x + r + 1) * step] - A[o + Math.max(0, x - r) * step] }
  }
  for (let i = 0; i < p.length; i += 4) { const a = p[i + 3] / 255; if (a && a < 1) { p[i] /= a; p[i + 1] /= a; p[i + 2] /= a } }
}
/** Everything of one color that touches the point, as a mask. */
export function alike(c: Pixels, x: number, y: number, close: number): Pixels {
  const w = c.width, h = c.height, p = ctxOf(c).getImageData(0, 0, w, h).data, out = canvas(w, h), g = ctxOf(out), m = g.createImageData(w, h), q = m.data
  x = clamp(Math.floor(x), 0, w - 1); y = clamp(Math.floor(y), 0, h - 1)
  const s = (y * w + x) * 4, R = p[s], G = p[s + 1], B = p[s + 2], A = p[s + 3], lim = close * close * 3
  const ok = (i: number) => !q[i * 4 + 3] && (p[i * 4] - R) ** 2 + (p[i * 4 + 1] - G) ** 2 + (p[i * 4 + 2] - B) ** 2 + (p[i * 4 + 3] - A) ** 2 <= lim
  const todo = [y * w + x]
  while (todo.length) {
    let i = todo.pop()!
    if (!ok(i)) continue
    const row = Math.floor(i / w) * w
    while (i > row && ok(i - 1)) i--
    let up = false, down = false
    for (; i < row + w && ok(i); i++) {
      q[i * 4 + 3] = 255
      if (row > 0) { const u = ok(i - w); if (u && !up) todo.push(i - w); up = u }
      if (row < (h - 1) * w) { const d = ok(i + w); if (d && !down) todo.push(i + w); down = d }
    }
  }
  g.putImageData(m, 0, 0)
  return out
}

/** A whole page as one picture. */
export function flat(l: Leaf, scale: number, back: Pixels | null, things = l.things, paper = ''): Pixels {
  const c = canvas(l.w * scale, l.h * scale), g = ctxOf(c)
  if (paper) { g.fillStyle = paper; g.fillRect(0, 0, c.width, c.height) }
  if (back) g.drawImage(back, 0, 0, c.width, c.height)
  g.scale(c.width / l.w, c.height / l.h)
  if (l.seen && things === l.seen.of) g.drawImage(l.seen.c, 0, 0, l.w, l.h)
  else drawAll(g, things, l)
  return c
}
/** What a change of the whole page does to where the masks of groups lie. */
export function moved(l: Leaf, [A, B, C, D, E, F]: number[]): Leaf { const [a, b, c, d, e, f] = l.move ?? [1, 0, 0, 1, 0, 0]; return { ...l, move: [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F] } }
/** A page turned a quarter to the right, with everything on it. */
export function turned(l: Leaf, times: number, full?: { w: number; h: number }): Leaf {
  for (let i = 0; i < ((times % 4) + 4) % 4; i++) {
    const h = l.h
    const things = l.things.map((t) => { const cx = t.x + t.w / 2, cy = t.y + t.h / 2; return { ...t, x: h - cy - t.w / 2, y: cx - t.h / 2, rot: ((t.fx !== t.fy ? t.rot + 90 : t.rot + 90) + 360) % 360 } })
    const pdf = l.pdf && full ? { ...l.pdf, rot: (l.pdf.rot + 90) % 360, dx: full.h - l.pdf.dy - l.h, dy: l.pdf.dx } : l.pdf
    if (full) full = { w: full.h, h: full.w }
    l = { ...moved(l, [0, 1, -1, 0, h, 0]), w: l.h, h: l.w, things, pdf }
  }
  return l
}
