/** Draws the shapes of a Visio drawing. Here y goes down, in pixels of 1/96 inch from the lower left corner of what a shape is in. */
import { deep, kid, kids } from './ooxml'
import { svg } from './open'
import { shown } from './meta'
import { toned } from './visiocalc'
import { on, type Mat, type Page, type Run, type Shape, type Visio } from './visiofile'

export const PX = 96
export const css = (m: Mat) => `matrix(${[m[0], -m[1], -m[2], m[3], m[4] * PX, -m[5] * PX].map((v) => +v.toFixed(5)).join(' ')})`
type P = [number, number]
/** A piece of an outline in the shape's own inches: a line, or a curve with two points that pull it. */
interface Seg { a: P; b?: P; c?: P; z: P }
interface Path { segs: Seg[]; closed: boolean }

// ---- colors
interface Look { base: string[]; ways: string[][]; font: string }
const looks = new WeakMap<Visio, Map<string, Look>>()
function look(f: Visio, p: Page): Look {
  let m = looks.get(f); if (!m) looks.set(f, (m = new Map())); const at = f.z.order.filter((q) => /theme\/theme\d+\.xml$/i.test(q)), own = [...f.z.rels(p.path).values()].find((r) => r.type === 'theme')?.target, path = own ?? at[0] ?? '', had = m.get(path); if (had) return had
  const out: Look = { base: ['#000000', '#ffffff', '#5b9bd5', '#ed7d31', '#a5a5a5', '#ffc000', '#4472c4', '#70ad47'], ways: [], font: 'Calibri' }
  try { const d = path ? f.doc(path) : null, cs = deep(d?.documentElement, 'clrScheme')[0], of = (e: Element | undefined): string => { const k = e && kids(e)[0]; if (!k) return ''; const v = k.getAttribute('lastClr') ?? k.getAttribute('val') ?? ''; if (k.localName !== 'schemeClr') return '#' + v; return named.get(v) ?? '' }, named = new Map<string, string>(); for (const c of kids(cs)) if (/^(dk|lt|accent|hlink|folHlink)/.test(c.localName)) named.set(c.localName, of(c)); const q = (n: string, i: number) => { const v = named.get(n); if (v && /^#[0-9a-f]{6}$/i.test(v)) out.base[i] = v }; ['dk1', 'lt1', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].forEach(q); out.ways = deep(d?.documentElement, 'variationClrScheme').map((v) => kids(v).map(of)); out.font = kid(deep(d?.documentElement, 'minorFont')[0], 'latin')?.getAttribute('typeface') || out.font } catch { /* a damaged theme: the usual colors */ }
  m.set(path, out); return out
}
const light = (c: string) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 150 }
/** A color of a shape as the page of the web writes it. */
export function colorOf(s: Shape, key: string): string {
  const f = s.file, v = s.v(key) ?? '', m = /^#([0-9a-f]{6})/i.exec(v); if (m) return '#' + m[1].toLowerCase(); if (/^#[0-9a-f]{3}$/i.test(v)) return v; if (/^\d+$/.test(v)) return (f.colors[+v] ?? '#000000').toLowerCase(); const r = /^RGB\((\d+)[,;]\s*(\d+)[,;]\s*(\d+)\)/i.exec(v); if (r) return '#' + [r[1], r[2], r[3]].map((x) => (+x & 255).toString(16).padStart(2, '0')).join('')
  // The theme decides: the shape only names which of its colors.
  const l = look(f, s.page), what = /Font|Character/.test(key) ? 'Font' : key.startsWith('Line') ? 'Line' : key.startsWith('Shdw') ? 'Shadow' : 'Fill', named = s.v(`QuickStyle${what}Color`), themed = f.pn(s.page, 'ThemeIndex') || f.pn(s.page, 'ColorSchemeIndex'), q = named !== undefined ? Number(named) || 0 : v === 'Themed' && themed ? 100 : -1
  const vary = f.pn(s.page, 'VariationColorIndex', 0), set = l.ways[vary] ?? l.ways[0] ?? [], pick = (n: number): string => (n >= 200 ? pick(n - 100) : n >= 100 ? set[n - 100] || l.base[2] : l.base[n] ?? l.base[2])
  if (what === 'Font') { if (v !== 'Themed') return '#000000'; if (q < 100 && q >= 0) return pick(q); const fill = fillOf(s); return fill && !light(fill) ? l.base[1] : l.base[0] } const by = s.n(`QuickStyle${what}Matrix`); if (what === 'Fill' && q >= 0 && (by === 1 || (!themed && (by < 1 || by > 6)))) return l.base[1]; if (what === 'Line' && !themed && by < 1) return '#000000'; if (q < 0) return what === 'Fill' ? (key === 'FillBkgnd' ? '#000000' : '#ffffff') : '#000000'
  return what === 'Line' && s.n('QuickStyleFillColor', -2) === q && q >= 100 ? toned(pick(q), -0.25) : pick(q)
}
/** The color a shape is filled with, or nothing when one sees through it. */
export function fillOf(s: Shape): string { if (s.v('FillPattern') === '0' || !s.geos().some((g) => s.v(`Geometry.${g}..NoFill`) !== '1' && s.v(`Geometry.${g}..NoShow`) !== '1')) return ''; return colorOf(s, 'FillForegnd') }
export function fontOf(s: Shape, v: string | undefined): string { if (!v || v === 'Themed') return look(s.file, s.page).font; return /^\d+$/.test(v) ? s.file.fonts.get(v) ?? '' : v }

// ---- outlines
const DASH: Record<number, number[]> = { 2: [6, 3], 3: [1, 3], 4: [6, 3, 1, 3], 5: [6, 3, 1, 3, 1, 3], 6: [6, 3, 6, 3, 1, 3], 7: [14, 2, 6, 2], 8: [14, 2, 6, 2, 6, 2], 9: [3, 1.5], 10: [1, 1.5], 11: [3, 1.5, 1, 1.5], 12: [3, 1.5, 1, 1.5, 1, 1.5], 13: [3, 1.5, 3, 1.5, 1, 1.5], 14: [7, 1, 3, 1], 15: [7, 1, 3, 1, 3, 1], 16: [12, 6], 17: [1, 6], 18: [12, 6, 1, 6], 19: [12, 6, 1, 6, 1, 6], 20: [12, 6, 12, 6, 1, 6], 21: [28, 4, 12, 4], 22: [28, 4, 12, 4, 12, 4], 23: [2, 2] }
/** A curve through an ellipse as Bézier pieces. */
function arc(cx: number, cy: number, rx: number, ry: number, turn: number, from: number, by: number): Seg[] {
  const n = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-6)), d = by / n, k = (4 / 3) * Math.tan(d / 4), c = Math.cos(turn), s = Math.sin(turn), at = (x: number, y: number): P => [cx + c * rx * x - s * ry * y, cy + s * rx * x + c * ry * y], out: Seg[] = []
  for (let i = 0; i < n; i++) { const t = from + i * d, u = t + d, [ct, st, cu, su] = [Math.cos(t), Math.sin(t), Math.cos(u), Math.sin(u)]; out.push({ a: at(ct, st), b: at(ct - k * st, st + k * ct), c: at(cu + k * su, su - k * cu), z: at(cu, su) }) } return out
}
/** An arc from a point through another one to a third, on an ellipse that leans by `lean` and is `ratio` times as wide as high. */
function through(a: P, m: P, z: P, lean: number, ratio: number): Seg[] {
  const D = ratio || 1, c = Math.cos(lean), s = Math.sin(lean), T = ([x, y]: P): P => [(x * c + y * s) / D, -x * s + y * c], [ax, ay] = T(a), [bx, by] = T(m), [ex, ey] = T(z), d = 2 * (ax * (by - ey) + bx * (ey - ay) + ex * (ay - by)); if (Math.abs(d) < 1e-9 || !Number.isFinite(d)) return [{ a, z }]
  const A2 = ax * ax + ay * ay, B2 = bx * bx + by * by, E2 = ex * ex + ey * ey, ux = (A2 * (by - ey) + B2 * (ey - ay) + E2 * (ay - by)) / d, uy = (A2 * (ex - bx) + B2 * (ax - ex) + E2 * (bx - ax)) / d, r = Math.hypot(ax - ux, ay - uy), t0 = Math.atan2(ay - uy, ax - ux), t1 = Math.atan2(ey - uy, ex - ux), left = (bx - ax) * (ey - ay) - (by - ay) * (ex - ax) > 0, by2 = left ? ((t1 - t0) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) : -(((t0 - t1) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)); if (r > 1e5) return [{ a, z }]
  const cx = ux * D * c - uy * s, cy = ux * D * s + uy * c, l = arc(cx, cy, r * D, r, lean, t0, by2); l[0].a = a; l[l.length - 1].z = z; return l
}
/** Points on a curve with weights, as Visio's NURBS and splines are. */
function nurbs(c: P[], w: number[], knots: number[], deg: number): P[] {
  const n = c.length, k = [...knots]; while (k.length < n + deg + 1) k.push(k[k.length - 1] ?? 1); const lo = k[deg], hi = k[n], out: P[] = [], steps = Math.min(400, Math.max(8, (n - deg) * 12)); if (!(hi > lo)) return c
  for (let i = 0; i <= steps; i++) { const t = lo + ((hi - lo) * i) / steps; let q = deg; while (q < n - 1 && t >= k[q + 1]) q++; const d = Array.from({ length: deg + 1 }, (_, j) => { const p = c[q - deg + j], g = w[q - deg + j] || 1; return [p[0] * g, p[1] * g, g] }); for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) { const a = k[j + q - deg], b = k[j + 1 + q - r], u = b > a ? (t - a) / (b - a) : 0; d[j] = d[j].map((v, m) => (1 - u) * d[j - 1][m] + u * v) } const e = d[deg]; out.push([e[0] / e[2], e[1] / e[2]]) } return out
}
const list = (v: string | undefined, f: string) => (v ?? '').replace(new RegExp(`^\\s*${f}\\(|\\)\\s*$`, 'gi'), '').split(/[,;]\s*/).map(Number)
/** The lines of one outline of a shape. */
export function outline(s: Shape, geo: string): Path[] {
  const w = s.w, h = s.h, at = `Geometry.${geo}`, out: Path[] = []; let p: P = [0, 0], now: Path | null = null, spline: { c: P[]; k: number[]; deg: number; last: number } | null = null
  const begin = (q: P) => { now = { segs: [], closed: false }; out.push(now); p = q }, to = (l: Seg[]) => { if (!now) begin(p); now!.segs.push(...l); p = l[l.length - 1]?.z ?? p }, ends = () => { if (!spline) return; const q = spline; spline = null; const k = [...q.k]; while (k.length < q.c.length + q.deg + 1) k.push(q.last); const pts = nurbs(q.c, q.c.map(() => 1), k, q.deg); to(pts.slice(1).map((z, i) => ({ a: pts[i], z }))) }
  for (const r of s.rows(at)) {
    const n = (k: string) => s.n(`${at}.${r.id}.${k}`), rel = r.type.startsWith('Rel'), X = rel ? w : 1, Y = rel ? h : 1, z: P = [n('X') * X, n('Y') * Y]; if (spline && r.type !== 'SplineKnot') ends()
    switch (r.type) {
      case 'MoveTo': case 'RelMoveTo': begin(z); break
      case 'LineTo': case 'RelLineTo': to([{ a: p, z }]); break
      case 'ArcTo': { const bow = n('A'), d = Math.hypot(z[0] - p[0], z[1] - p[1]); if (Math.abs(bow) < 1e-7 || !d) to([{ a: p, z }]); else to(through(p, [(p[0] + z[0]) / 2 + ((z[1] - p[1]) / d) * bow, (p[1] + z[1]) / 2 - ((z[0] - p[0]) / d) * bow], z, 0, 1)); break }
      case 'EllipticalArcTo': case 'RelEllipticalArcTo': to(through(p, [n('A') * X, n('B') * Y], z, n('C'), n('D') || 1)); break
      case 'Ellipse': { const a: P = [n('A') - z[0], n('B') - z[1]], b: P = [n('C') - z[0], n('D') - z[1]], k = 0.5522848, q = (u: number, v: number): P => [z[0] + a[0] * u + b[0] * v, z[1] + a[1] * u + b[1] * v]; begin(q(1, 0)); to([[[1, k], [k, 1], [0, 1]], [[-k, 1], [-1, k], [-1, 0]], [[-1, -k], [-k, -1], [0, -1]], [[k, -1], [1, -k], [1, 0]]].map(([b1, c1, e], i) => ({ a: [q(1, 0), q(0, 1), q(-1, 0), q(0, -1)][i], b: q(b1[0], b1[1]), c: q(c1[0], c1[1]), z: q(e[0], e[1]) }))); now!.closed = true; now = null; break }
      case 'RelCubBezTo': to([{ a: p, b: [n('A') * w, n('B') * h], c: [n('C') * w, n('D') * h], z }]); break
      case 'RelQuadBezTo': { const q: P = [n('A') * w, n('B') * h]; to([{ a: p, b: [p[0] + (q[0] - p[0]) * 2 / 3, p[1] + (q[1] - p[1]) * 2 / 3], c: [z[0] + (q[0] - z[0]) * 2 / 3, z[1] + (q[1] - z[1]) * 2 / 3], z }]); break }
      case 'PolylineTo': { const f = list(s.v(`${at}.${r.id}.A`), 'POLYLINE'); for (let i = 2; i + 1 < f.length; i += 2) to([{ a: p, z: [f[0] === 0 ? f[i] * w : f[i], f[1] === 0 ? f[i + 1] * h : f[i + 1]] }]); to([{ a: p, z }]); break }
      // NURBS(last knot, degree, kind of x, kind of y, x1, y1, knot1, weight1, …) with the ends in the row itself.
      case 'NURBSTo': { const f = list(s.v(`${at}.${r.id}.E`), 'NURBS'), c: P[] = [p], g = [n('D') || 1], k = [n('C')]; for (let i = 4; i + 3 < f.length; i += 4) { c.push([f[2] === 0 ? f[i] * w : f[i], f[3] === 0 ? f[i + 1] * h : f[i + 1]]); k.push(f[i + 2]); g.push(f[i + 3]) } c.push(z); k.push(n('A')); g.push(n('B') || 1); const last = f[0] || 1, deg = Math.min(f[1] || 3, c.length - 1); if (!f.length || Number.isNaN(f[0]) || c.length < 3) { to([{ a: p, z }]); break } if (c.length === 4 && deg === 3) { to([{ a: p, b: c[1], c: c[2], z }]); break } while (k.length < c.length + deg + 1) k.push(last); const pts = nurbs(c, g, k, deg); to(pts.slice(1).map((e, i) => ({ a: pts[i], z: e }))); break }
      case 'SplineStart': { spline = { c: [p, z], k: [n('B'), n('A')], deg: Math.max(1, n('D', ) || 3), last: n('C') || 1 }; break }
      case 'SplineKnot': { const q = spline as { c: P[]; k: number[] } | null; if (q) { q.c.push(z); q.k.push(n('A')) } else to([{ a: p, z }]); break }
      case 'InfiniteLine': { const q: P = [n('A'), n('B')], d = Math.hypot(q[0] - z[0], q[1] - z[1]) || 1, u: P = [((q[0] - z[0]) / d) * 100, ((q[1] - z[1]) / d) * 100]; begin([z[0] - u[0], z[1] - u[1]]); to([{ a: p, z: [z[0] + u[0], z[1] + u[1]] }]); break }
    }
  }
  ends(); for (const q of out) { const a = q.segs[0]?.a, z = q.segs[q.segs.length - 1]?.z; if (a && z && q.segs.length > 1 && Math.hypot(a[0] - z[0], a[1] - z[1]) < 1e-4) q.closed = true }
  const round = s.n('Rounding'); return (round > 0 ? out.map((q) => rounded(q, round)) : out).filter((q) => q.segs.length)
}
function rounded(q: Path, r: number): Path {
  const n = q.segs.length, l = q.segs.map((s) => ({ ...s })), out: Seg[] = []; if (n < 2) return q
  for (let i = 0; i < n; i++) { const s = l[i], t = l[(i + 1) % n]; out.push(s); if (s.b || t.b || (i === n - 1 && !q.closed)) continue; const u: P = [s.a[0] - s.z[0], s.a[1] - s.z[1]], v: P = [t.z[0] - t.a[0], t.z[1] - t.a[1]], a = Math.hypot(...u), b = Math.hypot(...v); if (!a || !b) continue; const cos = (u[0] * v[0] + u[1] * v[1]) / (a * b), ang = Math.acos(Math.max(-1, Math.min(1, cos))); if (ang < 0.01 || ang > Math.PI - 0.01) continue
    const was = q.segs[i], next = q.segs[(i + 1) % n], most = Math.min(Math.hypot(was.a[0] - was.z[0], was.a[1] - was.z[1]), Math.hypot(next.a[0] - next.z[0], next.a[1] - next.z[1])) / 2, d = Math.min(r / Math.tan(ang / 2), most), rr = d * Math.tan(ang / 2), c: P = s.z, p1: P = [c[0] + (u[0] / a) * d, c[1] + (u[1] / a) * d], p2: P = [c[0] + (v[0] / b) * d, c[1] + (v[1] / b) * d], k = ((4 / 3) * Math.tan((Math.PI - ang) / 4) * rr) / d; s.z = p1; t.a = p2; out.push({ a: p1, b: [p1[0] + (c[0] - p1[0]) * k, p1[1] + (c[1] - p1[1]) * k], c: [p2[0] + (c[0] - p2[0]) * k, p2[1] + (c[1] - p2[1]) * k], z: p2 }) }
  if (q.closed && out.length) { const first = l[0]; out[0] = first } return { segs: out, closed: q.closed }
}
const xy = (p: P) => `${+(p[0] * PX).toFixed(2)} ${+(-p[1] * PX).toFixed(2)}`
export const pathOf = (l: Path[]) => l.map((q) => `M${xy(q.segs[0].a)}` + q.segs.map((s) => (s.b && s.c ? `C${xy(s.b)} ${xy(s.c)} ${xy(s.z)}` : `L${xy(s.z)}`)).join('') + (q.closed ? 'Z' : '')).join('')
/** Where a line begins and ends, and the way it points there. */
export function tips(l: Path[]): [P, P, P, P] | null { const q = l.find((x) => !x.closed) ?? l[0]; if (!q?.segs.length) return null; const a = q.segs[0], z = q.segs[q.segs.length - 1], way = (p: P, ...o: (P | undefined)[]): P => { for (const x of o) if (x && Math.hypot(x[0] - p[0], x[1] - p[1]) > 1e-5) { const d = Math.hypot(x[0] - p[0], x[1] - p[1]); return [(p[0] - x[0]) / d, (p[1] - x[1]) / d] } return [1, 0] }; return [a.a, way(a.a, a.b, a.c, a.z), z.z, way(z.z, z.c, z.b, z.a)] }

/** The ends of lines: outline, filled with the line's color (f), with white (w) or not at all. The point is at 0, the line comes from the left. */
const CIRCLE = (x: number, r: number) => `M${x - r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`, WIDE = 'M-1 -.5L0 0L-1 .5Z', BOXED = (x: number, r: number) => `M${x - r} ${-r}h${2 * r}v${2 * r}h${-2 * r}Z`
const TIPS: Record<number, [string, string][]> = { 1: [['', 'M-1 -.5L0 0L-1 .5']], 2: [['f', 'M-.5 -.5L0 0L-.5 .5Z']], 3: [['', 'M-1 -.5L0 0L-1 .5']], 4: [['f', WIDE]], 5: [['f', 'M-1 -.5L0 0L-1 .5L-.75 0Z']], 6: [['f', 'M-.9 -.5L0 0L-.9 .5Q-1.2 0 -.9 -.5Z']], 7: [['f', 'M-.9 -.5Q-.5 -.15 0 0Q-.5 .15 -.9 .5L-.65 0Z']], 9: [['', 'M-.5 .5L.5 -.5']], 10: [['f', CIRCLE(0, 0.35)]], 11: [['f', BOXED(0, 0.33)]], 13: [['f', 'M-1.5 -.5L0 0L-1.5 .5Z']], 14: [['w', 'M-1.7 -.55L0 0L-1.7 .55Z']], 15: [['w', 'M-.55 -.55L0 0L-.55 .55Z']], 16: [['w', 'M-1.1 -.55L0 0L-1.1 .55Z']], 17: [['w', 'M-1.1 -.55L0 0L-1.1 .55L-.8 0Z']], 18: [['w', 'M-1 -.55L0 0L-1 .55Q-1.3 0 -1 -.55Z']], 20: [['w', CIRCLE(0, 0.45)]], 21: [['w', BOXED(0, 0.45)]], 22: [['w', 'M-2.2 0L-1.1 -.55L0 0L-1.1 .55Z']], 23: [['', 'M-1.2 -.5L-.2 .5']], 24: [['', 'M-.9 -.5v1']], 25: [['', 'M-.9 -.5v1M-.5 -.5v1']], 27: [['', 'M-.9 0L0 -.5M-.9 0L0 .5']], 28: [['', 'M-.9 0L0 -.5M-.9 0L0 .5M-1.1 -.5v1']], 29: [['', 'M-.9 0L0 -.5M-.9 0L0 .5'], ['w', CIRCLE(-1.35, 0.45)]], 30: [['', 'M-.5 -.5v1'], ['w', CIRCLE(-1.35, 0.45)]], 31: [['w', CIRCLE(-0.5, 0.5)]], 35: [['f', CIRCLE(-0.5, 0.5)]], 39: [['f', WIDE + 'M-1.7 -.5L-.7 0L-1.7 .5Z']] }
const SAME: Record<number, number> = { 8: 7, 12: 1, 19: 7, 26: 25, 32: 31, 33: 31, 34: 31, 41: 31, 36: 35, 37: 35, 38: 35, 42: 35, 40: 39, 43: 1, 44: 1, 45: 1 }
export const ARROWS: [string, string][] = [['0', 'None'], ['13', 'Arrow'], ['4', 'Arrow, short'], ['1', 'Arrow, open'], ['5', 'Arrow, notched'], ['16', 'Arrow, hollow'], ['10', 'Dot'], ['20', 'Ring'], ['11', 'Square'], ['22', 'Diamond, hollow'], ['39', 'Two arrows'], ['24', 'One'], ['25', 'One and only one'], ['27', 'Many'], ['28', 'One or many'], ['29', 'None or many'], ['30', 'None or one'], ['9', 'Slash']]
function tip(n: number, size: number, lw: number, page: number, color: string, p: P, way: P): SVGElement { const k = [0.55, 0.75, 1, 1.3, 1.7, 2.2, 3][size] ?? 1, big = k * (0.1 * page + 2.54 * lw) * PX * 0.75, g = svg('g', { transform: `translate(${xy(p)}) rotate(${(-Math.atan2(way[1], way[0]) * 180) / Math.PI}) scale(${big})`, class: 'tip' }) as SVGElement; for (const [how, d] of TIPS[SAME[n] ?? n] ?? TIPS[13]) g.append(svg('path', { d, fill: how === 'f' ? color : how === 'w' ? '#fff' : 'none', stroke: color, 'stroke-width': (how === 'f' ? 0 : lw * PX) / big })); return g }

// ---- words
/** The box its words are in, in the shape's own inches: middle, size and turn. */
export function wordsAt(s: Shape): { x: number; y: number; w: number; h: number; a: number } { const w = s.w, h = s.h, tw = s.n('TxtWidth', w), th = s.n('TxtHeight', h), a = s.n('TxtAngle'), px = s.n('TxtPinX', w / 2), py = s.n('TxtPinY', h / 2), dx = tw / 2 - s.n('TxtLocPinX', tw / 2), dy = th / 2 - s.n('TxtLocPinY', th / 2), c = Math.cos(a), q = Math.sin(a); return { x: px + c * dx - q * dy, y: py + q * dx + c * dy, w: Math.abs(tw), h: Math.abs(th), a } }
const own = (s: Shape, sec: string, row: number, k: string): string | undefined => s.v(`${sec}.${row}.${k}`) ?? (row ? s.v(`${sec}.0.${k}`) : undefined)
export const letter = (s: Shape, c: number, k: string) => own(s, 'Character', c, k), para = (s: Shape, p: number, k: string) => own(s, 'Paragraph', p, k)
export function letterCss(s: Shape, c: number): string {
  const q = (k: string) => letter(s, c, k), st = Number(q('Style')) || 0, size = Math.min(20, Math.max(0.01, Number(q('Size')) || 1 / 9)) * PX * s.file.scale(s.page), pos = Number(q('Pos')) || 0, cs = Number(q('Case')) || 0, sp = Number(q('Letterspace')) || 0, tr = Number(q('ColorTrans')) || 0, font = fontOf(s, q('Font')), deco = [(st & 4 || q('DblUnderline') === '1') && 'underline', (q('Strikethru') === '1' || q('DoubleStrikethrough') === '1') && 'line-through', q('Overline') === '1' && 'overline'].filter(Boolean).join(' '), key = s.v(`Character.${c}.Color`) !== undefined ? `Character.${c}.Color` : 'Character.0.Color'
  return `font-size:${+(size * (pos ? 0.65 : 1)).toFixed(2)}px;color:${colorOf(s, key)};${font ? `font-family:${JSON.stringify(font).replace(/"/g, "'")},sans-serif;` : ''}${st & 1 ? 'font-weight:bold;' : ''}${st & 2 ? 'font-style:italic;' : ''}${st & 8 ? 'font-variant:small-caps;' : ''}${deco ? `text-decoration:${deco}${q('DblUnderline') === '1' ? ' double' : ''};` : ''}${cs === 1 ? 'text-transform:uppercase;' : cs === 2 ? 'text-transform:capitalize;' : ''}${pos ? `vertical-align:${pos === 1 ? 'super' : 'sub'};` : ''}${sp ? `letter-spacing:${(sp * PX).toFixed(2)}px;` : ''}${tr > 0 ? `opacity:${1 - tr};` : ''}`
}
const DOTS = ['', '•', '◦', '▪', '▫', '➢', '✦', '✓']
/** The lines of a text, one element for each. */
export function paragraphs(s: Shape, runs: Run[]): HTMLElement[] {
  const out: HTMLElement[] = [], open = (p: number, c: number) => { const e = document.createElement('div'), q = (k: string) => para(s, p, k), al = Number(q('HorzAlign') ?? 1), line = Number(q('SpLine') ?? -1.2), n = (k: string) => (Number(q(k)) || 0) * PX * s.file.scale(s.page), b = Number(q('Bullet')) || 0, mark = b ? q('BulletStr') || DOTS[b] || '•' : ''; e.className = 'vp'; e.style.cssText = `text-align:${['left', 'center', 'right', 'justify', 'justify'][al] ?? 'center'};line-height:${line > 0 ? line * PX * s.file.scale(s.page) + 'px' : line < 0 ? -line : 'normal'};margin:${n('SpBefore')}px ${n('IndRight')}px ${n('SpAfter')}px ${n('IndLeft')}px;text-indent:${n('IndFirst')}px;min-height:${Math.max(4, (Number(letter(s, c, 'Size')) || 1 / 9) * PX * 1.2 * s.file.scale(s.page))}px`; if (mark) { e.dataset.mark = mark; e.classList.add('dot') } out.push(e); return e }
  let e: HTMLElement | null = null; for (const r of runs) r.t.split('\n').forEach((t, i) => { if (i || !e) e = open(r.p, r.c); if (!t) return; const q = document.createElement('span'); q.style.cssText = letterCss(s, r.c); if (r.f !== undefined) q.dataset.f = String(r.f); q.textContent = t; e.append(q) }); return out.length ? out : [open(0, 0)]
}
/** How the words stand in their box: margins, and top, middle or bottom. */
export function boxCss(s: Shape): string { const n = (k: string, d: number) => s.n(k, d) * PX * s.file.scale(s.page), va = s.v('VerticalAlign') ?? '1'; return `box-sizing:border-box;display:flex;flex-direction:column;justify-content:${va === '0' ? 'flex-start' : va === '2' ? 'flex-end' : 'center'};white-space:pre-wrap;overflow-wrap:break-word;padding:${n('TopMargin', 0)}px ${n('RightMargin', 0)}px ${n('BottomMargin', 0)}px ${n('LeftMargin', 0)}px;${s.v('TextDirection') === '1' ? 'writing-mode:vertical-rl;' : ''}` }

// ---- a shape
let count = 0
const pictures = new WeakMap<Uint8Array, string | null>()
const HATCH: Record<number, string> = { 2: 'M0 8L8 0M-2 2L2 -2M6 10L10 6', 3: 'M0 4h8M4 0v8', 4: 'M0 0L8 8M0 8L8 0', 5: 'M0 0L8 8M-2 6L2 10M6 -2L10 2', 6: 'M0 4h8', 7: 'M4 0v8' }
const SLOPE: Record<number, [number, number, number, number]> = { 25: [0, 0, 1, 0], 26: [0, 0, 1, 0], 27: [1, 0, 0, 0], 28: [0, 0, 0, 1], 29: [0, 0, 0, 1], 30: [0, 1, 0, 0], 31: [0, 0, 1, 1], 32: [1, 0, 0, 1], 33: [0, 1, 1, 0], 34: [1, 1, 0, 0] }
function paint(s: Shape, into: Element): string {
  const pat = s.n('FillPattern', 1), fg = colorOf(s, 'FillForegnd'), id = `vf${++count}`; if (pat === 0) return 'none'
  const stop = (at: number, c: string, o = 1) => svg('stop', { offset: at, 'stop-color': c, 'stop-opacity': o })
  if (s.n('FillGradientEnabled')) { const st = s.rows('FillGradient').map((r) => ({ c: colorOf(s, `FillGradient.${r.id}.GradientStopColor`), at: s.n(`FillGradient.${r.id}.GradientStopPosition`), o: 1 - s.n(`FillGradient.${r.id}.GradientStopColorTrans`) })).sort((a, b) => a.at - b.at); if (st.length > 1) { const dir = s.n('FillGradientDir'), a = s.n('FillGradientAngle'), c = Math.cos(a) / 2, q = Math.sin(a) / 2, k = 1 / Math.max(Math.abs(c * 2), Math.abs(q * 2), 0.01), [x, y] = [c * k, q * k]; into.append(svg('defs', {}, svg(dir ? 'radialGradient' : 'linearGradient', dir ? { id, cx: [0.5, 1, 0, 0.5, 1, 0][dir - 1] ?? 0.5, cy: [0.5, 1, 1, 0.5, 0, 0][dir - 1] ?? 0.5, r: 0.75 } : { id, x1: 0.5 - x, y1: 0.5 + y, x2: 0.5 + x, y2: 0.5 - y }, ...st.map((g) => stop(g.at, g.c, g.o))))); return `url(#${id})` } }
  if (pat === 1) return fg; const bk = colorOf(s, 'FillBkgnd')
  if (pat >= 25 && pat <= 40) { const g = SLOPE[pat], mid = pat === 26 || pat === 29, stops = mid ? [stop(0, bk), stop(0.5, fg), stop(1, bk)] : [stop(0, fg), stop(1, bk)], c: Record<number, [number, number]> = { 36: [0, 0], 37: [1, 0], 38: [0, 1], 39: [1, 1] }; into.append(svg('defs', {}, g ? svg('linearGradient', { id, x1: g[0], y1: g[1], x2: g[2], y2: g[3] }, ...stops) : svg('radialGradient', { id, cx: c[pat]?.[0] ?? 0.5, cy: c[pat]?.[1] ?? 0.5, r: c[pat] ? 0.7 : 0.6 }, ...stops))); return `url(#${id})` }
  const d = HATCH[pat] ?? HATCH[pat >= 8 && pat <= 12 ? 3 : pat % 6 === 1 ? 6 : pat % 6 === 2 ? 7 : pat % 6 === 3 ? 5 : pat % 6 === 4 ? 2 : 3], k = pat > 7 ? 0.5 : 1; into.append(svg('defs', {}, svg('pattern', { id, width: 8 * k, height: 8 * k, patternUnits: 'userSpaceOnUse' }, svg('rect', { width: 8, height: 8, fill: bk }), svg('path', { d, stroke: fg, 'stroke-width': 1, transform: `scale(${k})` })))); return `url(#${id})`
}
export interface How { /** This shape's words are being typed: they are shown elsewhere. */ typing?: string; hidden?: (s: Shape) => boolean }
export function drawShape(s: Shape, o: How = {}, fx = 1, fy = 1): SVGElement {
  const g = svg('g', { transform: css(s.mat()), 'data-id': s.id }) as SVGElement; if (o.hidden?.(s)) return g; fx *= s.n('FlipX') ? -1 : 1; fy *= s.n('FlipY') ? -1 : 1; const w = s.w, h = s.h
  const pic = s.type === 'Foreign' ? s.file.pictureOf(s) : null; if (pic) { let src: string | null = null; try { const had = pictures.get(pic.bytes); src = had === undefined ? shown(pic.bytes, pic.path) ?? null : had; pictures.set(pic.bytes, src) } catch { /* a damaged picture */ } const iw = s.n('ImgWidth', w), ih = s.n('ImgHeight', h); if (src) g.append(svg('svg', { x: 0, y: -h * PX, width: Math.abs(w) * PX, height: Math.abs(h) * PX, overflow: 'hidden' }, svg('image', { href: src, x: s.n('ImgOffsetX') * PX, y: (h - s.n('ImgOffsetY') - ih) * PX, width: Math.abs(iw) * PX, height: Math.abs(ih) * PX, preserveAspectRatio: 'none' }))) }
  const parts = s.geos().filter((q) => s.v(`Geometry.${q}..NoShow`) !== '1').map((q) => ({ q, l: outline(s, q) })).filter((q) => q.l.length), first = !s.kids.length || s.v('DisplayMode') !== '1', body: SVGElement[] = []
  if (parts.length) {
    const fill = parts.some((q) => s.v(`Geometry.${q.q}..NoFill`) !== '1') ? paint(s, g) : 'none', big = s.file.scale(s.page), lw = Math.max(0, s.n('LineWeight', 1 / 96)) * big, dash = s.n('LinePattern', 1), line = colorOf(s, 'LineColor'), fo = 1 - s.n('FillForegndTrans'), lo = 1 - s.n('LineColorTrans'), shade = s.n('ShdwPattern') && fill !== 'none'
    if (shade) { const t = s.n('ShapeShdwType'), f = s.file, ox = t ? s.n('ShapeShdwOffsetX') : f.pn(s.page, 'ShdwOffsetX'), oy = t ? s.n('ShapeShdwOffsetY') : f.pn(s.page, 'ShdwOffsetY'), a = s.n('Angle'), [x, y] = [ox * Math.cos(a) + oy * Math.sin(a), -ox * Math.sin(a) + oy * Math.cos(a)]; for (const q of parts) if (s.v(`Geometry.${q.q}..NoFill`) !== '1') body.push(svg('path', { d: pathOf(q.l), fill: colorOf(s, 'ShdwForegnd'), 'fill-opacity': Math.max(0, 1 - s.n('ShdwForegndTrans')), transform: `translate(${x * PX} ${-y * PX})`, 'pointer-events': 'none' }) as SVGElement) }
    for (const { q, l } of parts) {
      const nofill = s.v(`Geometry.${q}..NoFill`) === '1' || fill === 'none', noline = s.v(`Geometry.${q}..NoLine`) === '1' || dash === 0, p = svg('path', { d: pathOf(l), fill: nofill ? 'none' : fill, stroke: noline ? 'none' : line, 'stroke-width': +Math.max(0.3 * big, lw * PX).toFixed(3), 'stroke-linejoin': 'round', 'stroke-linecap': s.n('LineCap') === 0 && dash < 2 ? 'round' : 'butt', 'fill-rule': 'evenodd' }) as SVGElement
      if (!nofill && fo < 1) p.setAttribute('fill-opacity', String(Math.max(0, fo))); if (lo < 1) p.setAttribute('stroke-opacity', String(Math.max(0, lo))); if (!noline && dash > 1) p.setAttribute('stroke-dasharray', (DASH[dash] ?? [6, 3]).map((v) => +(v * Math.max(lw * PX, 0.5 * big)).toFixed(2)).join(' ')); body.push(p)
      // A line nobody can hit is no good to pick: an unseen wide one lies under it.
      if (nofill && !noline) body.push(svg('path', { d: pathOf(l), fill: 'none', stroke: 'transparent', 'stroke-width': Math.max(9 * big, lw * PX), class: 'hitline' }) as SVGElement)
      if (!noline && nofill || l.some((x) => !x.closed)) { const t = tips(l), a = s.n('BeginArrow'), b = s.n('EndArrow'); if (t && !l[0].closed) { if (a) body.push(tip(a, s.n('BeginArrowSize', 2), lw, big, line, t[0], t[1])); if (b) body.push(tip(b, s.n('EndArrowSize', 2), lw, big, line, t[2], t[3])) } }
    }
  }
  const inner = s.kids.map((k) => drawShape(k, o, fx, fy)); if (first) g.append(...body, ...inner); else g.append(...inner, ...body)
  if (s.v('HideText') !== '1' && o.typing !== s.id) { const r = s.runs(); if (r.some((x) => x.t.trim())) g.append(words(s, r, fx, fy)) } return g
}
/** The words of a shape, in a box that stands upright however the shape is mirrored. */
function words(s: Shape, runs: Run[], fx: number, fy: number): SVGElement {
  const b = wordsAt(s), one = s.one, w = Math.max(b.w * PX, (one ? 60 : 8) * s.file.scale(s.page)), h = Math.max(b.h * PX, 8 * s.file.scale(s.page)), f = svg('foreignObject', { x: -w / 2, y: -h / 2, width: w, height: h, style: 'overflow:visible', transform: `translate(${b.x * PX} ${-b.y * PX}) scale(${fx} ${fy}) rotate(${(-b.a * 180) / Math.PI})`, class: 'vwords' }) as SVGElement, box = document.createElement('div'); box.style.cssText = `width:100%;height:100%;${boxCss(s)}`
  const ps = paragraphs(s, runs), bg = s.v('TextBkgnd') ?? '0', back = /^#/.test(bg) ? bg : /^\d+$/.test(bg) && +bg > 0 && +bg < 255 ? s.file.colors[+bg - 1] ?? '' : ''; if (back) for (const p of ps) for (const q of p.querySelectorAll('span')) { q.style.background = back } box.append(...ps); f.append(box); return f
}
export function drawPage(f: Visio, p: Page, o: How = {}): SVGElement {
  const [w, h] = f.size(p), root = svg('svg', { viewBox: `0 0 ${w * PX} ${h * PX}`, width: w * PX, height: h * PX, class: 'vpage' }) as SVGElement, far: SVGElement[] = [], seen = new Set<string>([p.id]); let b = p.el.getAttribute('BackPage'); while (b && !seen.has(b)) { seen.add(b); const q = f.pages().find((x) => x.id === b); if (!q) break; const g = svg('g', { transform: `translate(0 ${h * PX})`, class: 'behind' }) as SVGElement; fillIn(f, q, g, {}); far.unshift(g); b = q.el.getAttribute('BackPage') }
  const g = svg('g', { transform: `translate(0 ${h * PX})`, class: 'shapes' }) as SVGElement; fillIn(f, p, g, o); root.append(...far, g); return root
}
/** Whether a shape is on a layer that is switched off. */
export const unseen = (f: Visio, p: Page) => { const off = new Set<string>(); const sh = p.sheet; if (sh) for (const [k, c] of f.ownOf(sh).cells) { const m = /^Layer\.(\w+)\.Visible$/.exec(k); if (m && c.getAttribute('V') === '0') off.add(m[1]) } return (s: Shape) => { const l = s.layers; return l.length > 0 && l.every((x) => off.has(x)) } }
export function fillIn(f: Visio, p: Page, g: SVGElement, o: How) { const hidden = unseen(f, p); for (const s of f.tops(p)) { try { g.append(drawShape(s, { ...o, hidden })) } catch (e) { console.warn('shape', s.id, String(e)) } } }
/** The box around a shape on the page, in inches with y going up: left, low, right, top. */
export function bounds(s: Shape): [number, number, number, number] {
  const m = s.place(), pts: P[] = []; if (s.one && !s.kids.length) for (const q of s.geos()) for (const l of outline(s, q)) for (const e of l.segs) pts.push(e.a, e.z); if (!pts.length) pts.push([0, 0], [s.w, 0], [s.w, s.h], [0, s.h]); const at = pts.map(([x, y]) => on(m, x, y)); return [Math.min(...at.map((p) => p[0])), Math.min(...at.map((p) => p[1])), Math.max(...at.map((p) => p[0])), Math.max(...at.map((p) => p[1]))]
}
