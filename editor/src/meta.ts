/** Windows metafiles (.wmf, .emf): drawing orders instead of dots. Old Office files keep logos, clip art and pictures of embedded things in them, and no browser shows them. They are played onto a canvas here. */
import { isPict, pict } from './pict'
import { gunzipSync } from 'fflate'
import { toBase64 } from './kit'
import { tiff } from './tiff'

type M = [number, number, number, number, number, number]
interface Pen { t: 'pen'; w: number; c: string; dash: number; cap: CanvasLineCap; join: CanvasLineJoin; geo: boolean }
interface Brush { t: 'brush'; c: string | null; hatch?: number; dib?: HTMLCanvasElement | null }
interface Font { t: 'font'; h: number; esc: number; weight: number; it: boolean; un: boolean; so: boolean; set: number; face: string }
type Thing = Pen | Brush | Font | { t: 'none'; colors?: Uint8Array }
interface State { map: number; wo: [number, number]; we: [number, number]; vo: [number, number]; ve: [number, number]; world: M; pen: Pen; brush: Brush; font: Font; ink: string; paper: string; solid: boolean; rule: CanvasFillRule; align: number; at: [number, number]; rop: number }

const rgb = (v: number) => `rgb(${v & 255},${(v >> 8) & 255},${(v >> 16) & 255})`
const mul = (a: M, b: M): M => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]]
const ONE: M = [1, 0, 0, 1, 0, 0]
const PEN: Pen = { t: 'pen', w: 0, c: '#000', dash: 0, cap: 'round', join: 'round', geo: false }, NOPEN: Pen = { ...PEN, dash: 5 }
const FONT: Font = { t: 'font', h: -12, esc: 0, weight: 400, it: false, un: false, so: false, set: 0, face: 'Arial' }
/** What GetStockObject knows. */
const STOCK: Record<number, Thing> = { 0: { t: 'brush', c: '#fff' }, 1: { t: 'brush', c: '#c0c0c0' }, 2: { t: 'brush', c: '#808080' }, 3: { t: 'brush', c: '#404040' }, 4: { t: 'brush', c: '#000' }, 5: { t: 'brush', c: null }, 6: { ...PEN, c: '#fff' }, 7: PEN, 8: NOPEN, 10: { ...FONT, face: 'Courier New' }, 11: { ...FONT, face: 'Courier New' }, 12: FONT, 13: FONT, 14: FONT, 16: FONT, 17: FONT }
const GREEK = 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼'
const HIGH: Record<number, string> = { 0xa2: '′', 0xa3: '≤', 0xa5: '∞', 0xab: '↔', 0xac: '←', 0xad: '↑', 0xae: '→', 0xaf: '↓', 0xb0: '°', 0xb1: '±', 0xb2: '″', 0xb3: '≥', 0xb4: '×', 0xb5: '∝', 0xb6: '∂', 0xb7: '•', 0xb8: '÷', 0xb9: '≠', 0xba: '≡', 0xbb: '≈', 0xbc: '…', 0xce: '∈', 0xcf: '∉', 0xd1: '∇', 0xd5: '∏', 0xd6: '√', 0xd7: '⋅', 0xd8: '¬', 0xd9: '∧', 0xda: '∨', 0xe5: '∑', 0xf2: '∫', 0x22: '∀', 0x24: '∃', 0x2d: '−', 0x2a: '∗', 0x40: '≅' }
const symbols = (s: string) => [...s].map((c) => { const k = c.charCodeAt(0) & 0xff; return HIGH[k] ?? (k >= 65 && k <= 126 ? GREEK[k - 65] : String.fromCharCode(k)) }).join('')
const PAGES: Record<number, string> = { 128: 'shift_jis', 129: 'euc-kr', 134: 'gbk', 136: 'big5', 161: 'windows-1253', 162: 'windows-1254', 163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256', 186: 'windows-1257', 204: 'windows-1251', 222: 'windows-874', 238: 'windows-1250' }

/** A bitmap as Windows keeps it: a head, maybe a palette, rows from the bottom up. */
export function dib(v: DataView, head: number, bits: number, most: number, mono?: [string, string], palette?: Uint8Array | null): HTMLCanvasElement | null {
  const size = v.getUint32(head, true), old = size === 12
  let w: number, h: number, bpp: number, how = 0, used = 0
  if (old) { w = v.getUint16(head + 4, true); h = v.getInt16(head + 6, true); bpp = v.getUint16(head + 10, true) } else { w = v.getInt32(head + 4, true); h = v.getInt32(head + 8, true); bpp = v.getUint16(head + 14, true); how = v.getUint32(head + 16, true); used = v.getUint32(head + 32, true) }
  const up = h > 0; h = Math.abs(h)
  if (w <= 0 || !h || w * h > 1e8 || how > 3) return null
  const step = old ? 3 : 4, colors = bpp <= 8 ? used || 1 << bpp : 0, table = head + size
  let at = bits > 0 ? bits : table + (how === 3 && size === 40 ? 12 : 0) + colors * step
  const mask = how === 3 ? [0, 4, 8].map((k) => v.getUint32(table + k - (size > 40 ? size - 40 : 0), true)) : bpp === 16 ? [0x7c00, 0x3e0, 0x1f] : [0xff0000, 0xff00, 0xff]
  const cut = mask.map((m) => { let s = 0; while (m && !(m & 1)) { m >>>= 1; s++ } return [s, m || 1] })
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const x = c.getContext('2d')!, img = x.createImageData(w, h), o = img.data, row = Math.ceil((w * bpp) / 32) * 4, end = Math.min(v.byteLength, most)
  // Some old ones leave the colors out and mean the palette that is in use.
  const lent = !how && colors > 0 && palette && at + row * h > end + 3 && table + row * h <= end + 3 ? palette : null
  if (lent) at = table
  const pal = (i: number, p: number) => { if (lent) { for (let j = 0; j < 3; j++) o[p + j] = lent[i * 4 + j] ?? 0; o[p + 3] = 255; return } const q = table + i * step; if (i < colors && q + 2 < v.byteLength) { o[p] = v.getUint8(q + 2); o[p + 1] = v.getUint8(q + 1); o[p + 2] = v.getUint8(q) } o[p + 3] = 255 }
  if (how === 1 || how === 2) {
    let i = at, X = 0, Y = 0
    const dot = (k: number) => { if (X < w && Y < h) pal(k, ((up ? h - 1 - Y : Y) * w + X) * 4); X++ }
    for (let k = 3; k < o.length; k += 4) o[k] = 255
    while (i + 1 < end) {
      const n = v.getUint8(i++), b = v.getUint8(i++)
      if (n) for (let k = 0; k < n; k++) dot(how === 1 ? b : k & 1 ? b & 15 : b >> 4)
      else if (b === 0) { X = 0; Y++ } else if (b === 1) break
      else if (b === 2) { X += v.getUint8(i++); Y += v.getUint8(i++) } else { for (let k = 0; k < b; k++) { const q = i + (how === 1 ? k : k >> 1); if (q >= end) break; const g = v.getUint8(q); dot(how === 1 ? g : k & 1 ? g & 15 : g >> 4) } i += how === 1 ? b + (b & 1) : (((b + 1) >> 1) + 1) & ~1 }
    }
  } else {
    let clear = bpp === 32
    for (let y = 0; y < h; y++) {
      const r = at + (up ? h - 1 - y : y) * row
      if (r + row > end + 3) continue
      for (let k = 0; k < w; k++) {
        const p = (y * w + k) * 4
        if (bpp <= 8) { const b = v.getUint8(r + ((k * bpp) >> 3)); pal(bpp === 8 ? b : bpp === 4 ? (k & 1 ? b & 15 : b >> 4) : (b >> (7 - (k & 7))) & 1, p) }
        else if (bpp === 24) { o[p] = v.getUint8(r + k * 3 + 2); o[p + 1] = v.getUint8(r + k * 3 + 1); o[p + 2] = v.getUint8(r + k * 3); o[p + 3] = 255 }
        else { const g = bpp === 16 ? v.getUint16(r + k * 2, true) : v.getUint32(r + k * 4, true); for (let j = 0; j < 3; j++) o[p + j] = Math.round((((g & mask[j]) >>> cut[j][0]) / cut[j][1]) * 255); const a = bpp === 32 ? g >>> 24 : 255; o[p + 3] = a; if (a) clear = false }
      }
    }
    if (clear) for (let k = 3; k < o.length; k += 4) o[k] = 255
  }
  if (mono && bpp === 1) { const [f, b] = mono.map((s) => s.match(/\d+/g)!.map(Number)); for (let k = 0; k < o.length; k += 4) { const q = o[k] > 127 ? b : f; o[k] = q[0]; o[k + 1] = q[1]; o[k + 2] = q[2] } }
  x.putImageData(img, 0, 0)
  return c
}

class Player {
  readonly canvas = document.createElement('canvas')
  readonly x: CanvasRenderingContext2D
  s: State = { map: 1, wo: [0, 0], we: [1, 1], vo: [0, 0], ve: [1, 1], world: ONE, pen: PEN, brush: { t: 'brush', c: '#fff' }, font: FONT, ink: '#000', paper: '#fff', solid: true, rule: 'evenodd', align: 0, at: [0, 0], rop: 13 }
  saved: State[] = []
  things: (Thing | null)[] = []
  path: Path2D | null = null
  open = false
  /** Dots of the device in a millimeter, for the units that are lengths. */
  constructor(w: number, h: number, private out: M, private mm: [number, number]) { this.canvas.width = Math.max(1, Math.round(w)); this.canvas.height = Math.max(1, Math.round(h)); this.x = this.canvas.getContext('2d')!; this.x.lineJoin = 'round' }
  get m(): M {
    const s = this.s, unit = { 2: 0.1, 3: 0.01, 4: 0.254, 5: 0.0254, 6: 25.4 / 1440 }[s.map]
    let kx = 1, ky = 1
    if (unit) { kx = unit * this.mm[0]; ky = -unit * this.mm[1] } else if (s.map !== 1) { kx = s.ve[0] / (s.we[0] || 1); ky = s.ve[1] / (s.we[1] || 1); if (s.map === 7) { const k = Math.min(Math.abs(kx), Math.abs(ky)); kx = Math.sign(kx) * k; ky = Math.sign(ky) * k } }
    return mul(mul(s.world, [kx, 0, 0, ky, s.vo[0] - s.wo[0] * kx, s.vo[1] - s.wo[1] * ky]), this.out)
  }
  p(a: number, b: number): [number, number] { const m = this.m; return [a * m[0] + b * m[2] + m[4], a * m[1] + b * m[3] + m[5]] }
  get scale() { const m = this.m; return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1 }
  save() { this.x.save(); this.saved.push({ ...this.s }) }
  restore(n: number) { let k = n < 0 ? -n : this.saved.length - n + 1; while (k-- > 0 && this.saved.length) { this.s = this.saved.pop()!; this.x.restore() } }
  take(i: number, o: Thing | null | undefined) { if (o && o.t !== 'none') (this.s as unknown as Record<string, Thing>)[o.t] = o; void i }
  paint(): string | CanvasPattern | null {
    const b = this.s.brush
    if (b.dib) return this.x.createPattern(b.dib, 'repeat')
    if (b.hatch === undefined || !b.c) return b.c
    const c = document.createElement('canvas'); c.width = c.height = 8; const q = c.getContext('2d')!
    if (this.s.solid) { q.fillStyle = this.s.paper; q.fillRect(0, 0, 8, 8) }
    q.strokeStyle = b.c; q.beginPath(); const h = b.hatch
    if (h === 0 || h === 4) { q.moveTo(0, 4); q.lineTo(8, 4) } if (h === 1 || h === 4) { q.moveTo(4, 0); q.lineTo(4, 8) }
    if (h === 2 || h === 5) { q.moveTo(-1, -1); q.lineTo(9, 9) } if (h === 3 || h === 5) { q.moveTo(-1, 9); q.lineTo(9, -1) }
    q.stroke(); return this.x.createPattern(c, 'repeat')
  }
  fill(p: Path2D, rule: CanvasFillRule = this.s.rule) { if (this.s.rop === 11) return; const f = this.paint(); if (f) { this.x.fillStyle = f; this.x.fill(p, rule) } }
  stroke(p: Path2D) {
    const { pen } = this.s
    if (pen.dash === 5 || this.s.rop === 11) return
    const w = Math.max(pen.w * this.scale, 1), x = this.x
    x.strokeStyle = pen.c; x.lineWidth = w; x.lineCap = pen.cap; x.lineJoin = pen.join
    x.setLineDash(({ 1: [6, 3], 2: [2, 2], 3: [5, 2, 2, 2], 4: [5, 2, 2, 2, 2, 2] }[pen.dash] ?? []).map((d) => d * (pen.geo ? w : Math.max(1, w))))
    x.stroke(p); x.setLineDash([])
  }
  /** Either drawn at once, or added to the path that is being put together. */
  put(make: (p: Path2D) => void, shut: boolean) { const p = this.path ?? new Path2D(); make(p); if (this.path && this.open) return; if (shut) this.fill(p); this.stroke(p) }
  poly(a: number[][], shut: boolean) { this.put((p) => { a.forEach(([q, r], i) => { const [X, Y] = this.p(q, r); if (i) p.lineTo(X, Y); else p.moveTo(X, Y) }); if (shut) p.closePath() }, shut) }
  polys(all: number[][][], shut: boolean) { this.put((p) => { for (const a of all) { a.forEach(([q, r], i) => { const [X, Y] = this.p(q, r); if (i) p.lineTo(X, Y); else p.moveTo(X, Y) }); if (shut) p.closePath() } }, shut) }
  bezier(a: number[][], on: boolean) { this.put((p) => { let i = 0; if (on) { if (!this.open) p.moveTo(...this.p(...this.s.at)) } else p.moveTo(...this.p(a[0][0], a[i++][1])); for (; i + 2 < a.length; i += 3) p.bezierCurveTo(...this.p(a[i][0], a[i][1]), ...this.p(a[i + 1][0], a[i + 1][1]), ...this.p(a[i + 2][0], a[i + 2][1])) }, false); if (on && a.length) this.s.at = a.at(-1) as [number, number] }
  to(a: number[][]) { this.put((p) => { if (!this.open) p.moveTo(...this.p(...this.s.at)); for (const q of a) p.lineTo(...this.p(q[0], q[1])) }, false); if (a.length) this.s.at = a.at(-1) as [number, number] }
  box(l: number, t: number, r: number, b: number) { this.poly([[l, t], [r, t], [r, b], [l, b]], true) }
  round(l: number, t: number, r: number, b: number, w: number, h: number) { const rx = Math.min(Math.abs(w), Math.abs(r - l)) / 2, ry = Math.min(Math.abs(h), Math.abs(b - t)) / 2, pts: number[][] = []; for (const [cx, cy, a] of [[r - rx, t + ry, -90], [r - rx, b - ry, 0], [l + rx, b - ry, 90], [l + rx, t + ry, 180]]) for (let k = 0; k <= 8; k++) { const q = ((a + k * 11.25) * Math.PI) / 180; pts.push([cx + rx * Math.cos(q), cy + ry * Math.sin(q)]) } this.poly(pts, true) }
  /** kind: 0 a whole ellipse, 1 an arc, 2 a slice, 3 a piece cut by a line. Angles run the way the device draws them, against the clock. */
  oval(l: number, t: number, r: number, b: number, kind = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0) {
    const cx = (l + r) / 2, cy = (t + b) / 2, rx = (r - l) / 2, ry = (b - t) / 2, n = 72, pts: number[][] = []
    let a = Math.atan2(-(y1 - cy) / (ry || 1), (x1 - cx) / (rx || 1)), z = Math.atan2(-(y2 - cy) / (ry || 1), (x2 - cx) / (rx || 1))
    if (!kind) { a = 0; z = Math.PI * 2 } else if (z <= a + 1e-6) z += Math.PI * 2
    if (kind === 2) pts.push([cx, cy])
    for (let i = 0; i <= n; i++) { const q = a + ((z - a) * i) / n; pts.push([cx + rx * Math.cos(q), cy - ry * Math.sin(q)]) }
    this.poly(pts, kind !== 1)
  }
  clip(p: Path2D, rule: CanvasFillRule = 'nonzero') { this.x.clip(p, rule) }
  clipBox(l: number, t: number, r: number, b: number) { const p = new Path2D(); [[l, t], [r, t], [r, b], [l, b]].forEach(([a, c], i) => { const q = this.p(a, c); if (i) p.lineTo(...q); else p.moveTo(...q) }); p.closePath(); this.clip(p) }
  image(c: HTMLCanvasElement | null, dx: number, dy: number, dw: number, dh: number, sx: number, sy: number, sw: number, sh: number, rop: number, alpha = 1) {
    const x = this.x, m = this.m
    if (rop === 0xaa0029) return
    x.save(); x.transform(m[0], m[1], m[2], m[3], m[4], m[5])
    if (!c) { const f = rop === 0x42 ? '#000' : rop === 0xff0062 ? '#fff' : this.paint(); if (f && rop !== 0x5a0049 && rop !== 0x550009) { x.fillStyle = f; x.fillRect(dx, dy, dw, dh) } x.restore(); return }
    // "Leave what is there where this is white" and "add this" are how old programs cut a picture out.
    x.globalCompositeOperation = rop === 0x8800c6 ? 'multiply' : rop === 0xee0086 ? 'lighten' : rop === 0x660046 ? 'difference' : 'source-over'
    x.globalAlpha = alpha; x.imageSmoothingQuality = 'high'
    x.translate(dx, dy); x.scale(dw / Math.abs(sw || 1), dh / Math.abs(sh || 1))
    x.drawImage(c, Math.min(sx, sx + sw), Math.min(sy, sy + sh), Math.abs(sw), Math.abs(sh), 0, 0, Math.abs(sw), Math.abs(sh)); x.restore()
  }
  text(s: string, X: number, Y: number, dx: number[] | null, box: number[] | null, how: number) {
    const f = this.s.font, st = this.s, x = this.x, m = this.m, up = st.align & 1
    if (up) [X, Y] = st.at
    if (box && how & 2) { const p = new Path2D(); [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].forEach(([a, b], i) => { const q = this.p(a, b); if (i) p.lineTo(...q); else p.moveTo(...q) }); x.fillStyle = st.paper; x.fill(p) }
    if (/^(symbol|mt extra)$/i.test(f.face) || (f.set === 2 && /symbol/i.test(f.face))) s = symbols(s); else if (f.set === 2) s = [...s].map((c) => { const k = c.charCodeAt(0); return /wingdings/i.test(f.face) ? ({ 0xa7: '▪', 0xfc: '✓', 0xd8: '➢', 0x76: '❖', 0x6c: '●', 0x6e: '■', 0x71: '❑', 0xfe: '☑', 0xa8: '◻' }[k & 0xff] ?? '•') : k >= 0xf000 && k < 0xf100 ? String.fromCharCode(k - 0xf000) : c }).join('')
    s = s.replace(/[\0-\x1f]/g, '')
    if (!s) return
    const em = f.h < 0 ? -f.h : f.h ? f.h * 0.87 : 12, flip = Math.sign(m[3]) || 1
    x.save(); x.transform(m[0], m[1], m[2], m[3], m[4], m[5]); x.translate(X, Y); if (flip < 0) x.scale(1, -1); if (m[0] < 0) x.scale(-1, 1)
    x.rotate((-f.esc / 1800) * Math.PI)
    // Browsers round tiny letters, and the units here may be tiny or huge.
    const k = em / 100; x.scale(k, k)
    x.font = `${f.it ? 'italic ' : ''}${f.weight >= 600 ? 'bold ' : ''}100px "${f.face.replace(/["\\]/g, '')}", ${/times|roman|serif|georgia|garamond|cambria/i.test(f.face) ? 'serif' : /courier|mono|consol/i.test(f.face) ? 'monospace' : 'Arial, sans-serif'}`
    const own = x.measureText(s).width, sum = dx?.length ? dx.reduce((a, b) => a + b, 0) / k : own, fit = own > 0 && sum > 0 && Math.abs(sum / own - 1) < 0.6 ? sum / own : 1, wide = own * fit
    const h = st.align & 6, v = st.align & 24, ox = h === 6 ? -wide / 2 : h === 2 ? -wide : 0, box1 = x.measureText('Hg'), asc = box1.fontBoundingBoxAscent ?? 90, desc = box1.fontBoundingBoxDescent ?? 22, oy = v === 24 ? 0 : v === 8 ? -desc : asc
    if (st.solid && !(how & 2)) { x.fillStyle = st.paper; x.fillRect(ox, oy - asc, wide, asc + desc) }
    x.fillStyle = st.ink; x.save(); x.translate(ox, oy); x.scale(fit, 1); x.fillText(s, 0, 0); x.restore()
    if (f.un) x.fillRect(ox, oy + 10, wide, 6); if (f.so) x.fillRect(ox, oy - 30, wide, 6)
    x.restore()
    if (up) { const g = sum * k, a = (f.esc / 1800) * Math.PI; if (!h) st.at = [X + g * Math.cos(a), Y - flip * g * Math.sin(a)] }
  }
}

const SIDE = 1800
function size(w: number, h: number) { const k = Math.min(SIDE / Math.max(w, h), Math.max(2, 600 / Math.max(w, h))); return { w: w * k, h: h * k, k } }

function emf(b: Uint8Array): HTMLCanvasElement {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), i32 = (o: number) => v.getInt32(o, true), u32 = (o: number) => v.getUint32(o, true), f32 = (o: number) => v.getFloat32(o, true), i16 = (o: number) => v.getInt16(o, true)
  const dw = i32(72) || 1024, dh = i32(76) || 768, mw = i32(80) || 320, mh = i32(84) || 240, kx = dw / mw, ky = dh / mh
  let [l, t, r, d] = [i32(24) / 100 * kx, i32(28) / 100 * ky, i32(32) / 100 * kx, i32(36) / 100 * ky]
  if (r - l < 1 || d - t < 1) [l, t, r, d] = [i32(8), i32(12), i32(16) + 1, i32(20) + 1]
  const s0 = size(Math.max(1, r - l), Math.max(1, d - t)), P = new Player(s0.w, s0.h, [s0.k, 0, 0, s0.k, -l * s0.k, -t * s0.k], [kx, ky])
  const long = (o: number, n: number) => Array.from({ length: n }, (_, i) => [i32(o + i * 8), i32(o + i * 8 + 4)]), short = (o: number, n: number) => Array.from({ length: n }, (_, i) => [i16(o + i * 4), i16(o + i * 4 + 2)])
  const many = (o: number, small: boolean) => { const n = u32(o + 24); let p = o + 32 + n * 4; return Array.from({ length: n }, (_, i) => { const c = u32(o + 32 + i * 4), a = small ? short(p, c) : long(p, c); p += c * (small ? 4 : 8); return a }) }
  const xf = (o: number): M => [f32(o), f32(o + 4), f32(o + 8), f32(o + 12), f32(o + 16), f32(o + 20)]
  const region = (o: number) => { const n = u32(o + 8), p = new Path2D(), m = s0.k; for (let i = 0; i < n; i++) { const q = o + 32 + i * 16; p.rect((i32(q) - l) * m, (i32(q + 4) - t) * m, (i32(q + 8) - i32(q)) * m, (i32(q + 12) - i32(q + 4)) * m) } return p }
  const picture = (o: number, end: number, head: number, hs: number, bits: number, mono?: [string, string]) => (hs ? dib(v, o + head, o + bits, end, mono) : null)
  // Kept so that a clip can be taken off again: the canvas only ever makes one smaller.
  let base = 0; P.x.save()
  const free = () => { if (P.saved.length > base) return; P.x.restore(); P.x.save() }
  for (let o = 0; o + 8 <= b.length;) {
    const type = u32(o), len = u32(o + 4), a = o + 8, s = P.s
    if (len < 8 || o + len > b.length + 3) break
    try {
      switch (type) {
        case 2: P.bezier(long(a + 20, u32(a + 16)), false); break; case 85: P.bezier(short(a + 20, u32(a + 16)), false); break
        case 3: P.poly(long(a + 20, u32(a + 16)), true); break; case 86: P.poly(short(a + 20, u32(a + 16)), true); break
        case 4: P.poly(long(a + 20, u32(a + 16)), false); break; case 87: P.poly(short(a + 20, u32(a + 16)), false); break
        case 5: P.bezier(long(a + 20, u32(a + 16)), true); break; case 88: P.bezier(short(a + 20, u32(a + 16)), true); break
        case 6: P.to(long(a + 20, u32(a + 16))); break; case 89: P.to(short(a + 20, u32(a + 16))); break
        case 7: P.polys(many(o, false), false); break; case 90: P.polys(many(o, true), false); break
        case 8: P.polys(many(o, false), true); break; case 91: P.polys(many(o, true), true); break
        case 9: s.we = [i32(a), i32(a + 4)]; break; case 10: s.wo = [i32(a), i32(a + 4)]; break
        case 11: s.ve = [i32(a), i32(a + 4)]; break; case 12: s.vo = [i32(a), i32(a + 4)]; break
        case 15: { const q = P.p(i32(a), i32(a + 4)); P.x.fillStyle = rgb(u32(a + 8)); P.x.fillRect(q[0], q[1], P.scale, P.scale); break }
        case 17: s.map = u32(a); break; case 18: s.solid = u32(a) === 2; break; case 19: s.rule = u32(a) === 2 ? 'nonzero' : 'evenodd'; break
        case 20: s.rop = u32(a); break; case 22: s.align = u32(a); break; case 24: s.ink = rgb(u32(a)); break; case 25: s.paper = rgb(u32(a)); break
        case 27: s.at = [i32(a), i32(a + 4)]; if (P.path && P.open) P.path.moveTo(...P.p(...s.at)); break
        case 30: P.clipBox(i32(a), i32(a + 4), i32(a + 8), i32(a + 12)); break
        case 31: s.ve = [(s.ve[0] * i32(a)) / (i32(a + 4) || 1), (s.ve[1] * i32(a + 8)) / (i32(a + 12) || 1)]; break
        case 32: s.we = [(s.we[0] * i32(a)) / (i32(a + 4) || 1), (s.we[1] * i32(a + 8)) / (i32(a + 12) || 1)]; break
        case 33: P.save(); break; case 34: P.restore(i32(a)); break
        case 35: s.world = xf(a); break
        case 36: { const how = u32(a + 24), m = xf(a); s.world = how === 1 ? ONE : how === 2 ? mul(m, s.world) : how === 3 ? mul(s.world, m) : m; break }
        case 37: { const i = u32(a); P.take(i, i & 0x80000000 ? STOCK[i & 0x7fffffff] : P.things[i]); break }
        case 38: P.things[u32(a)] = { ...PEN, dash: u32(a + 4) & 15, w: i32(a + 8), c: rgb(u32(a + 16)) }; break
        case 39: { const st = u32(a + 4); P.things[u32(a)] = { t: 'brush', c: st === 1 ? null : rgb(u32(a + 8)), ...(st === 2 && { hatch: u32(a + 12) }) }; break }
        case 40: P.things[u32(a)] = null; break
        case 42: P.oval(i32(a), i32(a + 4), i32(a + 8), i32(a + 12)); break; case 43: P.box(i32(a), i32(a + 4), i32(a + 8), i32(a + 12)); break
        case 44: P.round(i32(a), i32(a + 4), i32(a + 8), i32(a + 12), i32(a + 16), i32(a + 20)); break
        case 45: case 46: case 47: P.oval(i32(a), i32(a + 4), i32(a + 8), i32(a + 12), { 45: 1, 46: 3, 47: 2 }[type], i32(a + 16), i32(a + 20), i32(a + 24), i32(a + 28)); break
        case 54: P.to([[i32(a), i32(a + 4)]]); break
        case 59: P.path = new Path2D(); P.open = true; break; case 60: P.open = false; break; case 61: P.path?.closePath(); break
        case 62: if (P.path) P.fill(P.path); P.path = null; break; case 63: if (P.path) { P.fill(P.path); P.stroke(P.path) } P.path = null; break
        case 64: if (P.path) P.stroke(P.path); P.path = null; break; case 68: P.path = null; P.open = false; break
        case 67: if (P.path) { if (u32(a) === 5) free(); P.clip(P.path, s.rule) } P.path = null; break
        case 71: { const i = u32(a + 20), k = P.things[i], was = s.brush; if (k?.t === 'brush') s.brush = k; P.fill(region(a + 24), 'nonzero'); s.brush = was; break }
        case 74: P.fill(region(a + 20), 'nonzero'); break
        case 75: { const n = u32(a), how = u32(a + 4); if (how === 5) free(); if (n && (how === 5 || how === 1)) P.clip(region(a + 8)); break }
        case 76: P.image(picture(o, o + len, u32(a + 76), u32(a + 80), u32(a + 84), [s.ink, s.paper]), i32(a + 16), i32(a + 20), i32(a + 24), i32(a + 28), i32(a + 36), i32(a + 40), i32(a + 24), i32(a + 28), u32(a + 32)); break
        case 77: P.image(picture(o, o + len, u32(a + 76), u32(a + 80), u32(a + 84), [s.ink, s.paper]), i32(a + 16), i32(a + 20), i32(a + 24), i32(a + 28), i32(a + 36), i32(a + 40), i32(a + 92), i32(a + 96), u32(a + 32)); break
        case 80: P.image(picture(o, o + len, u32(a + 40), u32(a + 44), u32(a + 48)), i32(a + 16), i32(a + 20), i32(a + 32), i32(a + 36), i32(a + 24), i32(a + 28), i32(a + 32), i32(a + 36), 0xcc0020); break
        case 81: { const c = picture(o, o + len, u32(a + 40), u32(a + 44), u32(a + 48)), sh = i32(a + 36); P.image(c, i32(a + 16), i32(a + 20), i32(a + 64), i32(a + 68), i32(a + 24), c ? c.height - i32(a + 28) - Math.abs(sh) : 0, i32(a + 32), sh, u32(a + 60)); break }
        case 82: { const q = a + 4; let face = ''; for (let i = 0; i < 32; i++) { const c = v.getUint16(q + 28 + i * 2, true); if (!c) break; face += String.fromCharCode(c) } P.things[u32(a)] = { t: 'font', h: i32(q), esc: i32(q + 8), weight: i32(q + 16), it: !!b[q + 20], un: !!b[q + 21], so: !!b[q + 22], set: b[q + 23], face: face || 'Arial' }; break }
        case 83: case 84: {
          const q = a + 28, n = u32(q + 8), at = o + u32(q + 12), how = u32(q + 16), dx = u32(q + 36)
          let str = ''; if (n > 1e5 || at + n > b.length) break
          if (type === 84) for (let i = 0; i < n; i++) str += String.fromCharCode(v.getUint16(at + i * 2, true)); else str = new TextDecoder(PAGES[s.font.set] ?? 'windows-1252').decode(b.subarray(at, at + n))
          if (how & 16) break
          P.text(str, i32(q), i32(q + 4), dx && type === 84 ? Array.from({ length: n }, (_, i) => i32(o + dx + i * (how & 0x2000 ? 8 : 4))) : null, [i32(q + 20), i32(q + 24), i32(q + 28), i32(q + 32)], how); break
        }
        case 93: case 94: P.things[u32(a)] = { t: 'brush', c: '#808080', dib: picture(o, o + len, u32(a + 8), u32(a + 12), u32(a + 16), [s.ink, s.paper]) }; break
        case 95: { const st = u32(a + 20), bs = u32(a + 28); P.things[u32(a)] = { ...PEN, dash: bs === 1 ? 5 : Math.min(st & 15, 5) === 5 ? 5 : st & 15, w: u32(a + 24), c: rgb(u32(a + 32)), cap: ({ 0x100: 'square', 0x200: 'butt' } as Record<number, CanvasLineCap>)[st & 0xf00] ?? 'round', join: ({ 0x1000: 'bevel', 0x2000: 'miter' } as Record<number, CanvasLineJoin>)[st & 0xf000] ?? 'round', geo: !!(st & 0x10000) }; break }
        case 114: { const c = picture(o, o + len, u32(a + 76), u32(a + 80), u32(a + 84)); P.image(c, i32(a + 16), i32(a + 20), i32(a + 24), i32(a + 28), i32(a + 36), i32(a + 40), i32(a + 92), i32(a + 96), 0xcc0020, b[a + 34] / 255); break }
        case 116: P.image(picture(o, o + len, u32(a + 76), u32(a + 80), u32(a + 84)), i32(a + 16), i32(a + 20), i32(a + 24), i32(a + 28), i32(a + 36), i32(a + 40), i32(a + 92), i32(a + 96), 0xcc0020); break
        case 118: { const nv = u32(a + 16), n = u32(a + 20), how = u32(a + 24), V = (i: number) => { const q = a + 28 + i * 16; return { x: i32(q), y: i32(q + 4), c: `rgb(${b[q + 9]},${b[q + 11]},${b[q + 13]})` } }; if (how > 1) break; for (let i = 0; i < n; i++) { const q = a + 28 + nv * 16 + i * 8, A = V(u32(q)), B = V(u32(q + 4)), p0 = P.p(A.x, A.y), p1 = P.p(B.x, B.y), g = P.x.createLinearGradient(p0[0], p0[1], how ? p0[0] : p1[0], how ? p1[1] : p0[1]); g.addColorStop(0, A.c); g.addColorStop(1, B.c); P.x.fillStyle = g; P.x.fillRect(Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.abs(p1[0] - p0[0]), Math.abs(p1[1] - p0[1])) } break }
        case 14: return P.canvas
      }
    } catch { /* one damaged order does not take the others along */ }
    o += len
  }
  return P.canvas
}

function wmf(b: Uint8Array): HTMLCanvasElement {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), i = (o: number) => v.getInt16(o, true), u = (o: number) => v.getUint16(o, true), u32 = (o: number) => v.getUint32(o, true)
  const placed = u32(0) === 0x9ac6cdd7, from = placed ? 22 : 0
  let box = placed ? [i(6), i(8), i(10), i(12)] : [0, 0, 0, 0]
  const first = from + u(from + 2) * 2, inch = placed ? u(14) || 96 : 96
  if (box[2] === box[0] || box[3] === box[1]) { // no frame of its own: the window it asks for
    let org = [0, 0], ext = [0, 0]
    for (let o = first; o + 6 <= b.length;) { const n = u32(o) * 2, f = u(o + 4); if (n < 6) break; if (f === 0x20b && !ext[0]) org = [i(o + 8), i(o + 6)]; if (f === 0x20c && !ext[0]) ext = [i(o + 8), i(o + 6)]; o += n }
    box = [org[0], org[1], org[0] + (ext[0] || 1000), org[1] + (ext[1] || 1000)]
  }
  const bw = Math.abs(box[2] - box[0]), bh = Math.abs(box[3] - box[1]), g = size((bw / inch) * 96, (bh / inch) * 96), P = new Player(g.w, g.h, [g.w / bw, 0, 0, g.h / bh, 0, 0], [1, 1])
  // Whatever the units, the window that is asked for fills the picture.
  P.s.map = 8; P.s.wo = [Math.min(box[0], box[2]), Math.min(box[1], box[3])]; P.s.we = [bw, bh]; P.s.ve = [bw, bh]
  let colors: Uint8Array | null = null
  const slot = (t: Thing) => { let k = P.things.findIndex((q) => !q); if (k < 0) k = P.things.length; P.things[k] = t }
  const pts = (o: number, n: number) => Array.from({ length: n }, (_, k) => [i(o + k * 4), i(o + k * 4 + 2)])
  P.x.save()
  for (let o = first; o + 6 <= b.length;) {
    const len = u32(o) * 2, f = u(o + 4), a = o + 6, s = P.s, end = o + len
    if (len < 6 || !f) break
    try {
      switch (f) {
        case 0x201: s.paper = rgb(u32(a)); break; case 0x209: s.ink = rgb(u32(a)); break; case 0x102: s.solid = u(a) === 2; break
        case 0x104: s.rop = u(a); break; case 0x106: s.rule = u(a) === 2 ? 'nonzero' : 'evenodd'; break; case 0x12e: s.align = u(a); break
        case 0x20b: s.wo = [i(a + 2), i(a)]; break
        case 0x20c: { const e: [number, number] = [i(a + 2), i(a)]; s.we = e; s.ve = [bw, bh]; break }
        case 0x20f: s.wo = [s.wo[0] + i(a + 2), s.wo[1] + i(a)]; break
        case 0x213: P.to([[i(a + 2), i(a)]]); break; case 0x214: s.at = [i(a + 2), i(a)]; break
        case 0x324: P.poly(pts(a + 2, u(a)), true); break; case 0x325: P.poly(pts(a + 2, u(a)), false); break
        case 0x538: { const n = u(a); let p = a + 2 + n * 2; P.polys(Array.from({ length: n }, (_, k) => { const c = u(a + 2 + k * 2), q = pts(p, c); p += c * 4; return q }), true); break }
        case 0x418: P.oval(i(a + 6), i(a + 4), i(a + 2), i(a)); break; case 0x41b: P.box(i(a + 6), i(a + 4), i(a + 2), i(a)); break
        case 0x61c: P.round(i(a + 10), i(a + 8), i(a + 6), i(a + 4), i(a + 2), i(a)); break
        case 0x817: case 0x81a: case 0x830: P.oval(i(a + 14), i(a + 12), i(a + 10), i(a + 8), f === 0x817 ? 1 : f === 0x81a ? 2 : 3, i(a + 6), i(a + 4), i(a + 2), i(a)); break
        case 0x1e: P.save(); break; case 0x127: P.restore(i(a)); break
        case 0x12d: P.take(u(a), P.things[u(a)]); break; case 0x1f0: P.things[u(a)] = null; break
        case 0x2fa: slot({ ...PEN, dash: u(a) & 15, w: i(a + 2), c: rgb(u32(a + 6)) }); break
        case 0x2fc: slot({ t: 'brush', c: u(a) === 1 ? null : rgb(u32(a + 2)), ...(u(a) === 2 && { hatch: u(a + 6) }) }); break
        case 0x2fb: { let e = a + 18; while (e < end && b[e]) e++; slot({ t: 'font', h: i(a), esc: i(a + 4), weight: i(a + 8), it: !!b[a + 10], un: !!b[a + 11], so: !!b[a + 12], set: b[a + 13], face: new TextDecoder(PAGES[b[a + 13]] ?? 'windows-1252').decode(b.subarray(a + 18, e)) || 'Arial' }); break }
        case 0x142: slot({ t: 'brush', c: '#808080', dib: u(a) === 3 || u(a) === 5 ? dib(v, a + 4, 0, end, [s.ink, s.paper]) : null }); break
        case 0xf7: slot({ t: 'none', colors: b.subarray(a + 4, end) }); break
        case 0x234: { const q = P.things[u(a)]; if (q?.t === 'none') colors = q.colors ?? null; break }
        case 0x6ff: case 0x1f9: slot({ t: 'none' }); break
        case 0x416: P.clipBox(i(a + 6), i(a + 4), i(a + 2), i(a)); break
        case 0x12c: if (!P.saved.length) { P.x.restore(); P.x.save() } break
        case 0x521: { const n = u(a), q = a + 2 + n + (n & 1); P.text(new TextDecoder(PAGES[s.font.set] ?? 'windows-1252').decode(b.subarray(a + 2, a + 2 + n)), i(q + 2), i(q), null, null, 0); break }
        case 0xa32: {
          const n = u(a + 4), how = u(a + 6), q = a + 8 + (how & 6 ? 8 : 0), z = q + n + (n & 1), str = new TextDecoder(PAGES[s.font.set] ?? 'windows-1252').decode(b.subarray(q, q + n))
          P.text(str, i(a + 2), i(a), z + n * 2 <= end ? Array.from({ length: n }, (_, k) => i(z + k * 2)) : null, how & 6 ? [i(a + 8), i(a + 10), i(a + 12), i(a + 14)] : null, how); break
        }
        case 0x61d: P.image(null, i(a + 10), i(a + 8), i(a + 6), i(a + 4), 0, 0, 1, 1, u32(a)); break
        case 0x940: if (len > 26) P.image(dib(v, a + 16, 0, end, undefined, colors), i(a + 14), i(a + 12), i(a + 10), i(a + 8), i(a + 6), i(a + 4), i(a + 10), i(a + 8), u32(a)); else P.image(null, i(a + 16), i(a + 14), i(a + 12), i(a + 10), 0, 0, 1, 1, u32(a)); break
        case 0xb41: P.image(dib(v, a + 20, 0, end, undefined, colors), i(a + 18), i(a + 16), i(a + 14), i(a + 12), i(a + 10), i(a + 8), i(a + 6), i(a + 4), u32(a)); break
        case 0xf43: { const c = dib(v, a + 22, 0, end, undefined, colors), sh = i(a + 6); P.image(c, i(a + 20), i(a + 18), i(a + 16), i(a + 14), i(a + 12), c ? c.height - i(a + 10) - Math.abs(sh) : 0, i(a + 8), sh, u32(a)); break }
        case 0x41f: { const q = P.p(i(a + 6), i(a + 4)); P.x.fillStyle = rgb(u32(a)); P.x.fillRect(q[0], q[1], Math.max(1, P.scale), Math.max(1, P.scale)); break }
      }
    } catch { /* one damaged order does not take the others along */ }
    o += len
  }
  return P.canvas
}

const done = new WeakMap<Uint8Array, string>()
/** A picture address for a metafile, or '' when the bytes are none. */
export function metafile(of: Uint8Array): string {
  let url = done.get(of), b = of
  if (url !== undefined) return url
  url = ''
  try {
    if (b.length > 40 && b[0] === 0x1f && b[1] === 0x8b) { const raw = gunzipSync(b); b = raw }
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), e = b.length > 100 && v.getUint32(0, true) === 1 && v.getUint32(40, true) === 0x464d4520
    if (e || v.getUint32(0, true) === 0x9ac6cdd7 || ((v.getUint16(0, true) === 1 || v.getUint16(0, true) === 2) && v.getUint16(2, true) === 9)) url = (e ? emf(b) : wmf(b)).toDataURL('image/png')
    else if (isPict(b)) url = pict(b); else if (b.length > 600 && !b[0] && !b[1] && isPict(b.subarray(512))) url = pict(b.subarray(512))
  } catch (x) { console.warn('metafile', x) }
  done.set(of, url)
  return url
}

const KINDS: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', jpe: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', dib: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' }
/** What a picture's bytes say it is. Names in Office files are often wrong. */
export function sort(b: Uint8Array, path = ''): string {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png'
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif'
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp'
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return 'image/webp'
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 42)) return 'image/tiff'
  return KINDS[path.split('.').pop()!.toLowerCase()] ?? ''
}
/** A picture of an Office file as an address every browser can show, or '' when it can't be shown. */
export function shown(b: Uint8Array, path: string): string {
  const meta = metafile(b)
  if (meta) return meta
  const t = sort(b, path)
  return t === 'image/tiff' ? tiff(b) : t ? `data:${t};base64,${toBase64(b)}` : ''
}
