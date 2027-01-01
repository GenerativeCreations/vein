/**
 * The ready made shapes of Office, as outlines for a given width and height. Each has numbers that bend it (the
 * yellow handles), with the names and defaults the file format gives them, in 100000ths.
 */
import { att, kid, kids } from './ooxml'

export interface Line { d: string; /** How the fill is changed: none, or darker and lighter parts such as the top of a can. */ fill?: 'none' | 'dark' | 'light'; bare?: boolean }
export interface Handle { keys: string[]; at(a: Adj): [number, number] }
export interface Form { lines: Line[]; text: [number, number, number, number]; handles: Handle[]; /** Draws only a line. */ open?: boolean }
export type Adj = Record<string, number>
type Pt = [number, number]
const rad = Math.PI / 180, f = (n: number) => +n.toFixed(3)
/** An outline in the making. Angles are degrees, clockwise from the right, as in the format. */
export class Pen {
  d = ''; x = 0; y = 0
  m(x: number, y: number) { this.d += `M${f(x)} ${f(y)}`; this.x = x; this.y = y; return this }
  l(...p: Pt[]) { for (const [x, y] of p) { this.d += `L${f(x)} ${f(y)}`; this.x = x; this.y = y } return this }
  c(...n: number[]) { this.d += 'C' + n.map(f).join(' '); this.x = n[4]; this.y = n[5]; return this }
  q(...n: number[]) { this.d += 'Q' + n.map(f).join(' '); this.x = n[2]; this.y = n[3]; return this }
  a(rx: number, ry: number, from: number, by: number): Pen {
    if (Math.abs(by) > 359.99) { this.a(rx, ry, from, by / 2); return this.a(rx, ry, from + by / 2, by / 2) }
    // The angle of the format is the one seen from the middle, not the one a circle would have before it is squeezed.
    const t = (g: number) => { const r = g * rad; return Math.atan2(rx * Math.sin(r), ry * Math.cos(r)) }
    const s = t(from), e = t(from + by), cx = this.x - rx * Math.cos(s), cy = this.y - ry * Math.sin(s)
    this.x = cx + rx * Math.cos(e); this.y = cy + ry * Math.sin(e)
    this.d += `A${f(rx)} ${f(ry)} 0 ${Math.abs(by) > 180 ? 1 : 0} ${by > 0 ? 1 : 0} ${f(this.x)} ${f(this.y)}`
    return this
  }
  z() { this.d += 'Z'; return this }
}
const pen = (x: number, y: number) => new Pen().m(x, y)
const poly = (...p: Pt[]) => pen(...p[0]).l(...p.slice(1)).z().d
const oval = (x: number, y: number, w: number, h: number) => pen(x, y + h / 2).a(w / 2, h / 2, 180, 360).z().d
const rect = (x: number, y: number, w: number, h: number) => poly([x, y], [x + w, y], [x + w, y + h], [x, y + h])
/** Corners by kind: round, cut or sharp, from the top left on. */
function corners(w: number, h: number, r: number[], how: ('round' | 'cut')[]) {
  const p = new Pen(), c: [Pt, Pt, number][] = [[[0, r[0]], [r[0], 0], 180], [[w - r[1], 0], [w, r[1]], 270], [[w, h - r[2]], [w - r[2], h], 0], [[r[3], h], [0, h - r[3]], 90]]
  c.forEach(([a, b, g], i) => { if (i) p.l(a); else p.m(...a); if (!r[i]) return; if (how[i] === 'cut') p.l(b); else p.a(r[i], r[i], g, 90) })
  return p.z().d
}
const star = (n: number, w: number, h: number, inner: number, hf = 1, vf = 1, from = -90): Pt[] => Array.from({ length: n * 2 }, (_, i) => { const g = (from + (i * 180) / n) * rad, k = i % 2 ? inner : 0.5; return [w / 2 + Math.cos(g) * w * k * hf, h / 2 * (vf === 1 ? 1 : vf) + Math.sin(g) * h * k * vf] as Pt })
const ring = (n: number, w: number, h: number, from: number): Pt[] => Array.from({ length: n }, (_, i) => { const g = (from + (i * 360) / n) * rad; return [w / 2 + (Math.cos(g) * w) / 2, h / 2 + (Math.sin(g) * h) / 2] as Pt })
const lim = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

interface Def { adj?: Adj; draw(w: number, h: number, a: Adj, s: number): (Line | string)[]; text?(w: number, h: number, a: Adj, s: number): [number, number, number, number]; handles?(w: number, h: number, s: number): Handle[]; open?: boolean }
const D: Record<string, Def> = {}
const add = (names: string, d: Def | ((n: string) => Def)) => { for (const n of names.split(' ')) D[n] = typeof d === 'function' ? d(n) : d }
const inset = (k: number, m = k) => (w: number, h: number): [number, number, number, number] => [w * k, h * m, w * (1 - k), h * (1 - m)]
const K = 1e5

add('rect flowChartProcess actionButtonBlank textRect', { draw: (w, h) => [rect(0, 0, w, h)] })
add('roundRect flowChartAlternateProcess', { adj: { adj: 16667 }, draw: (w, h, a, s) => { const r = (s * lim(a.adj, 0, 5e4)) / K; return [corners(w, h, [r, r, r, r], ['round', 'round', 'round', 'round'])] }, text: (w, h, a, s) => { const i = ((s * lim(a.adj, 0, 5e4)) / K) * 0.29289; return [i, i, w - i, h - i] }, handles: (_w, _h, s) => [{ keys: ['adj'], at: (a) => [(s * a.adj) / K, 0] }] })
const corner = (kind: ('round' | 'cut')[], which: (a: Adj) => number[], adj: Adj, keys: ((a: Adj, w: number, h: number, s: number) => Pt)[]): Def => ({ adj, draw: (w, h, a, s) => [corners(w, h, which(a).map((v) => (s * lim(v, 0, 5e4)) / K), kind)], handles: (w, h, s) => Object.keys(adj).map((k, i) => ({ keys: [k], at: (a) => keys[i](a, w, h, s) })) })
const R4: ('round' | 'cut')[] = ['round', 'round', 'round', 'round'], C4: ('round' | 'cut')[] = ['cut', 'cut', 'cut', 'cut'], fromRight = (k: string) => (a: Adj, w: number, _h: number, s: number): Pt => [w - (s * a[k]) / K, 0], fromLeft = (k: string) => (a: Adj, _w: number, _h: number, s: number): Pt => [(s * a[k]) / K, 0], low = (k: string) => (a: Adj, w: number, h: number, s: number): Pt => [w - (s * a[k]) / K, h]
add('round1Rect', corner(R4, (a) => [0, a.adj, 0, 0], { adj: 16667 }, [fromRight('adj')]))
add('round2SameRect', corner(R4, (a) => [a.adj1, a.adj1, a.adj2, a.adj2], { adj1: 16667, adj2: 0 }, [fromRight('adj1'), low('adj2')]))
add('round2DiagRect', corner(R4, (a) => [a.adj1, a.adj2, a.adj1, a.adj2], { adj1: 16667, adj2: 0 }, [fromLeft('adj1'), fromRight('adj2')]))
add('snip1Rect', corner(C4, (a) => [0, a.adj, 0, 0], { adj: 16667 }, [fromRight('adj')]))
add('snip2SameRect', corner(C4, (a) => [a.adj1, a.adj1, a.adj2, a.adj2], { adj1: 16667, adj2: 0 }, [fromRight('adj1'), low('adj2')]))
add('snip2DiagRect', corner(C4, (a) => [a.adj1, a.adj2, a.adj1, a.adj2], { adj1: 0, adj2: 16667 }, [fromLeft('adj1'), fromRight('adj2')]))
add('snipRoundRect', corner(['round', 'cut', 'cut', 'cut'], (a) => [a.adj1, a.adj2, 0, 0], { adj1: 16667, adj2: 16667 }, [fromLeft('adj1'), fromRight('adj2')]))
add('plaque', { adj: { adj: 16667 }, draw: (w, h, a, s) => { const r = (s * lim(a.adj, 0, 5e4)) / K; return [pen(0, r).a(r, r, 90, -90).l([w - r, 0]).a(r, r, 180, -90).l([w, h - r]).a(r, r, 270, -90).l([r, h]).a(r, r, 0, -90).z().d] }, handles: (_w, _h, s) => [{ keys: ['adj'], at: (a) => [(s * a.adj) / K, 0] }] })
add('ellipse flowChartConnector', { draw: (w, h) => [oval(0, 0, w, h)], text: inset(0.14645) })
add('triangle flowChartExtract', { adj: { adj: 50000 }, draw: (w, h, a) => [poly([(w * a.adj) / K, 0], [w, h], [0, h])], text: (w, h, a) => [(w * a.adj) / K / 2, h / 2, (w * a.adj) / K / 2 + w / 2, h], handles: (w) => [{ keys: ['adj'], at: (a) => [(w * a.adj) / K, 0] }] })
add('flowChartMerge', { draw: (w, h) => [poly([0, 0], [w, 0], [w / 2, h])], text: (w, h) => [w / 4, 0, w * 0.75, h / 2] })
add('rtTriangle', { draw: (w, h) => [poly([0, 0], [w, h], [0, h])], text: (w, h) => [w / 12, (h * 7) / 12, (w * 7) / 12, (h * 11) / 12] })
add('diamond flowChartDecision', { draw: (w, h) => [poly([w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2])], text: inset(0.25) })
add('parallelogram', { adj: { adj: 25000 }, draw: (w, h, a, s) => { const x = lim((s * a.adj) / K, 0, w); return [poly([x, 0], [w, 0], [w - x, h], [0, h])] }, text: (w, h, a, s) => { const x = lim((s * a.adj) / K, 0, w) / w, i = (1 + 5 * x) / 12; return [w * i, h * i, w * (1 - i), h * (1 - i)] }, handles: (_w, _h, s) => [{ keys: ['adj'], at: (a) => [(s * a.adj) / K, 0] }] })
add('flowChartInputOutput', { draw: (w, h) => [poly([w / 5, 0], [w, 0], [w * 0.8, h], [0, h])], text: inset(0.2, 0) })
add('trapezoid', { adj: { adj: 25000 }, draw: (w, h, a, s) => { const x = lim((s * a.adj) / K, 0, w / 2); return [poly([x, 0], [w - x, 0], [w, h], [0, h])] }, text: (w, h, a, s) => { const x = lim((s * a.adj) / K, 0, w / 2) / 1.5; return [x, (h * x) / w * 2 / 2, w - x, h] }, handles: (_w, _h, s) => [{ keys: ['adj'], at: (a) => [(s * a.adj) / K, 0] }] })
add('nonIsoscelesTrapezoid', { adj: { adj1: 25000, adj2: 25000 }, draw: (w, h, a, s) => [poly([(s * a.adj1) / K, 0], [w - (s * a.adj2) / K, 0], [w, h], [0, h])] })
add('flowChartManualOperation', { draw: (w, h) => [poly([0, 0], [w, 0], [w * 0.8, h], [w / 5, h])], text: inset(0.2, 0) })
add('pentagon', { adj: { hf: 105146, vf: 110557 }, draw: (w, h, a) => [poly(...ring(5, w, h, -90).map(([x, y]): Pt => [w / 2 + (x - w / 2) * (a.hf / K), h / 2 * (a.vf / K) + (y - h / 2) * (a.vf / K)]))], text: inset(0.19, 0.22) })
add('hexagon', { adj: { adj: 25000, vf: 115470 }, draw: (w, h, a, s) => { const x = lim((s * a.adj) / K, 0, w / 2), dy = Math.sin(60 * rad) * (h / 2) * (a.vf / K); return [poly([0, h / 2], [x, h / 2 - dy], [w - x, h / 2 - dy], [w, h / 2], [w - x, h / 2 + dy], [x, h / 2 + dy])] }, text: inset(0.12, 0.12), handles: (_w, _h, s) => [{ keys: ['adj'], at: (a) => [(s * a.adj) / K, 0] }] })
add('flowChartPreparation', { draw: (w, h) => [poly([0, h / 2], [w / 5, 0], [w * 0.8, 0], [w, h / 2], [w * 0.8, h], [w / 5, h])], text: inset(0.2, 0) })
add('heptagon', { draw: (w, h) => [poly(...ring(7, w * 1.02572, h * 1.05210, -90).map(([x, y]): Pt => [x - w * 0.01286, y]))], text: inset(0.18, 0.2) })
add('octagon', { adj: { adj: 29289 }, draw: (w, h, a, s) => { const r = (s * lim(a.adj, 0, 5e4)) / K; return [corners(w, h, [r, r, r, r], C4)] }, text: (w, h, a, s) => { const i = (s * lim(a.adj, 0, 5e4)) / K / 2; return [i, i, w - i, h - i] }, handles: (_w, _h, s) => [{ keys: ['adj'], at: (a) => [(s * a.adj) / K, 0] }] })
add('decagon', { draw: (w, h) => [poly(...ring(10, w, h * 1.05146, 180))], text: inset(0.14, 0.14) })
add('dodecagon', { draw: (w, h) => { const a = 0.13397, b = 0.36603; return [poly([w * b, 0], [w * (1 - b), 0], [w * (1 - a), h * a], [w, h * b], [w, h * (1 - b)], [w * (1 - a), h * (1 - a)], [w * (1 - b), h], [w * b, h], [w * a, h * (1 - a)], [0, h * (1 - b)], [0, h * b], [w * a, h * a])] }, text: inset(0.13) })
const stars = (n: number, adj: number, more: Adj = {}): Def => ({ adj: { adj, ...more }, draw: (w, h, a) => [poly(...star(n, w, h, lim(a.adj, 0, 5e4) / K, (a.hf ?? K) / K, (a.vf ?? K) / K))], text: (w, h, a) => { const i = 0.5 - (lim(a.adj, 0, 5e4) / K) * 0.7; return [w * i, h * i, w * (1 - i), h * (1 - i)] }, handles: (w, h) => [{ keys: ['adj'], at: (a) => [w / 2, h / 2 - (h * a.adj) / K] }] })
add('star4', stars(4, 12500)); add('star5', stars(5, 19098, { hf: 105146, vf: 110557 })); add('star6', stars(6, 28868, { hf: 115470 })); add('star7', stars(7, 34601, { hf: 102572, vf: 105210 })); add('star8', stars(8, 37500)); add('star10', stars(10, 42533, { hf: 105146 })); add('star12', stars(12, 37500)); add('star16', stars(16, 37500)); add('star24', stars(24, 37500)); add('star32', stars(32, 37500))
const burst = (p: string): Def => ({ draw: (w, h) => { const n = p.split(' ').map(Number), q: Pt[] = []; for (let i = 0; i < n.length; i += 2) q.push([(n[i] * w) / 21600, (n[i + 1] * h) / 21600]); return [poly(...q)] }, text: inset(0.22, 0.3) })
add('irregularSeal1', burst('10800 5800 14522 0 14155 5325 18380 4457 16702 7315 21097 8137 17607 10475 21600 13290 16837 12942 18145 18095 14020 14457 13247 19737 10532 14935 8485 21600 7715 15627 4762 17617 5667 13937 135 14587 3722 11775 0 8615 4627 7617 370 2295 7312 6320 8352 2295'))
add('irregularSeal2', burst('11462 4342 14790 0 14525 5777 18007 3172 16380 6532 21600 6645 16985 9402 18270 11290 16380 12310 18877 15632 14640 14350 14942 17370 12180 15935 11612 18842 9872 17370 8700 19712 7527 18125 4917 21600 4805 18240 1285 17825 3330 15370 0 12877 3935 11592 1172 8270 5372 7817 4502 3625 8550 6382 9722 1887'))
add('plus', { adj: { adj: 25000 }, draw: (w, h, a, s) => { const x = (s * lim(a.adj, 0, 5e4)) / K; return [poly([0, x], [x, x], [x, 0], [w - x, 0], [w - x, x], [w, x], [w, h - x], [w - x, h - x], [w - x, h], [x, h], [x, h - x], [0, h - x])] }, handles: (_w, _h, s) => [{ keys: ['adj'], at: (a) => [(s * a.adj) / K, 0] }] })
add('chevron', { adj: { adj: 50000 }, draw: (w, h, a, s) => { const x = lim((s * a.adj) / K, 0, w); return [poly([0, 0], [w - x, 0], [w, h / 2], [w - x, h], [0, h], [x, h / 2])] }, text: (w, h, a, s) => { const x = lim((s * a.adj) / K, 0, w); return [Math.min(x, w - x), 0, Math.max(x, w - x), h] }, handles: (w, _h, s) => [{ keys: ['adj'], at: (a) => [w - (s * a.adj) / K, 0] }] })
add('homePlate', { adj: { adj: 50000 }, draw: (w, h, a, s) => { const x = lim((s * a.adj) / K, 0, w); return [poly([0, 0], [w - x, 0], [w, h / 2], [w - x, h], [0, h])] }, text: (w, h, a, s) => [0, 0, w - lim((s * a.adj) / K, 0, w) / 2, h], handles: (w, _h, s) => [{ keys: ['adj'], at: (a) => [w - (s * a.adj) / K, 0] }] })
add('flowChartOffpageConnector', { draw: (w, h) => [poly([0, 0], [w, 0], [w, h * 0.8], [w / 2, h], [0, h * 0.8])], text: (w, h) => [0, 0, w, h * 0.8] })

// Arrows that are straight lines are drawn once, pointing right, and turned.
type Turn = 'right' | 'left' | 'up' | 'down'
const turn = (t: Turn, w: number, h: number) => ([x, y]: Pt): Pt => (t === 'right' ? [x, y] : t === 'left' ? [w - x, y] : t === 'down' ? [y, x] : [y, h - x])
const arrow = (t: Turn, kind: 'arrow' | 'notched' | 'striped' | 'call' | 'two' | 'twocall', adj: Adj): Def => {
  const flat = t === 'right' || t === 'left'
  const go = (w: number, h: number, a: Adj, s: number) => {
    const W = flat ? w : h, H = flat ? h : w, T = turn(t, w, h)
    if (kind === 'call' || kind === 'twocall') {
      const half = (s * a.adj2) / K, th = Math.min(half, (s * a.adj1) / K / 2), head = (s * a.adj3) / K, box = (W * a.adj4) / K, m = H / 2
      const p: Pt[] = kind === 'call' ? [[0, 0], [box, 0], [box, m - th], [W - head, m - th], [W - head, m - half], [W, m], [W - head, m + half], [W - head, m + th], [box, m + th], [box, H], [0, H]]
        : [[0, m], [head, m - half], [head, m - th], [W / 2 - box / 2, m - th], [W / 2 - box / 2, 0], [W / 2 + box / 2, 0], [W / 2 + box / 2, m - th], [W - head, m - th], [W - head, m - half], [W, m], [W - head, m + half], [W - head, m + th], [W / 2 + box / 2, m + th], [W / 2 + box / 2, H], [W / 2 - box / 2, H], [W / 2 - box / 2, m + th], [head, m + th], [head, m + half]]
      const b: Pt[] = kind === 'call' ? [[0, 0], [box, H]] : [[W / 2 - box / 2, 0], [W / 2 + box / 2, H]]
      return { p: p.map(T), b: b.map(T), extra: [] as string[] }
    }
    const th = (H * lim(a.adj1, 0, K)) / K / 2, head = lim((s * a.adj2) / K, 0, kind === 'two' ? W / 2 : W), m = H / 2, x = W - head
    if (kind === 'two') { const p: Pt[] = [[0, m], [head, 0], [head, m - th], [x, m - th], [x, 0], [W, m], [x, H], [x, m + th], [head, m + th], [head, H]], i = (head * th) / m; return { p: p.map(T), b: ([[head - i, m - th], [x + i, m + th]] as Pt[]).map(T), extra: [] } }
    const inX = (head * th) / m, tail: Pt[] = kind === 'notched' ? [[inX, m]] : [], from = kind === 'striped' ? (s * 5) / 32 : 0
    const p: Pt[] = [[from, m - th], [x, m - th], [x, 0], [W, m], [x, H], [x, m + th], [from, m + th], ...tail]
    const bar = (x1: number, x2: number) => poly(...([[x1, m - th], [x2, m - th], [x2, m + th], [x1, m + th]] as Pt[]).map(T))
    return { p: p.map(T), b: ([[kind === 'notched' ? inX : from, m - th], [x + inX, m + th]] as Pt[]).map(T), extra: kind === 'striped' ? [bar(0, s / 32), bar(s / 16, s / 8)] : [] }
  }
  return {
    adj, draw: (w, h, a, s) => { const r = go(w, h, a, s); return [r.extra.join('') + poly(...r.p)] },
    text: (w, h, a, s) => { const [p, q] = go(w, h, a, s).b; return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])] },
    handles: (w, h, s) => { const W = flat ? w : h, H = flat ? h : w, T = turn(t, w, h); return kind === 'call' || kind === 'twocall' ? [{ keys: ['adj4'], at: (a) => T([kind === 'call' ? (W * a.adj4) / K : W / 2 + (W * a.adj4) / K / 2, 0]) }, { keys: ['adj3'], at: (a) => T([W - (s * a.adj3) / K, H / 2 - (s * a.adj2) / K]) }, { keys: ['adj1'], at: (a) => T([W - (s * a.adj3) / K, H / 2 - (s * a.adj1) / K / 2]) }] : [{ keys: ['adj1'], at: (a) => T([0, H / 2 - (H * a.adj1) / K / 2]) }, { keys: ['adj2'], at: (a) => T([W - (s * a.adj2) / K, 0]) }] },
  }
}
for (const t of ['right', 'left', 'up', 'down'] as Turn[]) { add(t + 'Arrow', arrow(t, 'arrow', { adj1: 50000, adj2: 50000 })); add(t + 'ArrowCallout', arrow(t, 'call', { adj1: 25000, adj2: 25000, adj3: 25000, adj4: 64977 })) }
add('notchedRightArrow', arrow('right', 'notched', { adj1: 50000, adj2: 50000 })); add('stripedRightArrow', arrow('right', 'striped', { adj1: 50000, adj2: 50000 }))
add('leftRightArrow', arrow('right', 'two', { adj1: 50000, adj2: 50000 })); add('upDownArrow', arrow('down', 'two', { adj1: 50000, adj2: 50000 }))
add('leftRightArrowCallout', arrow('right', 'twocall', { adj1: 25000, adj2: 25000, adj3: 25000, adj4: 48123 })); add('upDownArrowCallout', arrow('down', 'twocall', { adj1: 25000, adj2: 25000, adj3: 25000, adj4: 48123 }))
add('quadArrow', { adj: { adj1: 22500, adj2: 22500, adj3: 22500 }, draw: (w, h, a, s) => { const t = (s * a.adj1) / K / 2, k = (s * a.adj2) / K, n = (s * a.adj3) / K, x = w / 2, y = h / 2; return [poly([0, y], [n, y - k], [n, y - t], [x - t, y - t], [x - t, n], [x - k, n], [x, 0], [x + k, n], [x + t, n], [x + t, y - t], [w - n, y - t], [w - n, y - k], [w, y], [w - n, y + k], [w - n, y + t], [x + t, y + t], [x + t, h - n], [x + k, h - n], [x, h], [x - k, h - n], [x - t, h - n], [x - t, y + t], [n, y + t], [n, y + k])] } })
add('leftRightUpArrow', { adj: { adj1: 25000, adj2: 25000, adj3: 25000 }, draw: (w, h, a, s) => { const t = (s * a.adj1) / K / 2, k = (s * a.adj2) / K, n = (s * a.adj3) / K, x = w / 2, y = h - k; return [poly([0, y], [n, y - k], [n, y - t], [x - t, y - t], [x - t, n], [x - k, n], [x, 0], [x + k, n], [x + t, n], [x + t, y - t], [w - n, y - t], [w - n, y - k], [w, y], [w - n, h], [w - n, y + t], [n, y + t], [n, h])] } })
add('leftUpArrow', { adj: { adj1: 25000, adj2: 25000, adj3: 25000 }, draw: (w, h, a, s) => { const t = (s * a.adj1) / K / 2, k = (s * a.adj2) / K, n = (s * a.adj3) / K, x = w - k, y = h - k; return [poly([0, y], [n, y - k], [n, y - t], [x - t, y - t], [x - t, n], [x - k, n], [x, 0], [w, n], [x + t, n], [x + t, y + t], [n, y + t], [n, h])] } })
add('bentUpArrow', { adj: { adj1: 25000, adj2: 25000, adj3: 25000 }, draw: (w, h, a, s) => { const t = (s * a.adj1) / K, k = (s * a.adj2) / K, n = (s * a.adj3) / K, x = w - k; return [poly([0, h - t], [x - t / 2, h - t], [x - t / 2, n], [w - 2 * k, n], [x, 0], [w, n], [x + t / 2, n], [x + t / 2, h], [0, h])] } })
add('bentArrow', { adj: { adj1: 25000, adj2: 25000, adj3: 25000, adj4: 43750 }, draw: (w, h, a, s) => { const t = (s * a.adj1) / K, k = (s * a.adj2) / K, n = (s * a.adj3) / K, r = Math.min((s * a.adj4) / K, w - n), i = Math.max(0, r - t), y = k - t / 2; return [pen(0, h).l([0, y + r]).a(r, r, 180, 90).l([w - n, y], [w - n, 0], [w, k], [w - n, 2 * k], [w - n, y + t], [t + i, y + t]).a(i, i, 270, -90).l([t, h]).z().d] } })
add('uturnArrow', { adj: { adj1: 25000, adj2: 25000, adj3: 25000, adj4: 43750, adj5: 75000 }, draw: (w, h, a, s) => { const t = (s * a.adj1) / K, k = (s * a.adj2) / K, n = (s * a.adj3) / K, y = (h * a.adj5) / K, x = w - k - t / 2, r = Math.min((s * a.adj4) / K, (x + t) / 2, y - n), i = Math.max(0, r - t); return [pen(0, h).l([0, r]).a(r, r, 180, 90).l([x + t - r, 0]).a(r, r, 270, 90).l([x + t, y - n], [w, y - n], [w - k, y], [w - 2 * k, y - n], [x, y - n], [x, t + i]).a(i, i, 0, -90).l([t + i, t]).a(i, i, 270, -90).l([t, h]).z().d] } })
const curved = (t: Turn): Def => ({
  adj: { adj1: 25000, adj2: 50000, adj3: 25000 },
  draw: (w, h, a, s) => {
    // Drawn curving down and turned: a thick arc whose end carries the head.
    const flat = t === 'up' || t === 'down', W = flat ? w : h, H = flat ? h : w, th = (s * a.adj1) / K, aw = (s * a.adj2) / K, n = (s * a.adj3) / K, rx = (W - (th + aw) / 2) / 2, x2 = rx * 2, y = H - n
    const T = (x: number, y0: number): Pt => (t === 'down' ? [x, y0] : t === 'up' ? [x, h - y0] : t === 'right' ? [y0, x] : [w - y0, x])
    const arc = (from: number, to: number, dx: number) => Array.from({ length: 25 }, (_, i) => { const g = (from + ((to - from) * i) / 24) * rad; return T(rx + dx + rx * Math.cos(g), H + H * Math.sin(g)) })
    const end = (Math.asin(Math.min(1, n / H)) * -180) / Math.PI
    return [poly(...arc(180, 270, 0), ...arc(270, 360 + end, th), T(x2 + th / 2 + aw / 2, y), T(x2 + th / 2, H), T(x2 + th / 2 - aw / 2, y), ...arc(360 + end, 270, 0).slice(0)), { d: poly(...arc(180, 270, th), ...arc(270, 180, 0)), fill: 'dark' }]
  },
})
for (const t of ['right', 'left', 'up', 'down'] as Turn[]) add(`curved${t[0].toUpperCase()}${t.slice(1)}Arrow`, curved(t))
for (const [n, back, both] of [['circularArrow', false, false], ['leftCircularArrow', true, false], ['leftRightCircularArrow', false, true]] as const) add(n, { adj: { adj1: 12500, adj2: back ? -1142319 : 1142319, adj3: back ? 1142319 : 20457681, adj4: both ? 11942319 : 10800000, adj5: 12500 }, draw: (w, h, a, s) => {
  const th = (s * a.adj1) / K, r = Math.min(w, h) / 2 - (s * a.adj5) / K, from = a.adj4 / 6e4, end = a.adj3 / 6e4, by = back ? -((from - end + 720) % 360) : (end - from + 720) % 360, at = (g: number, q: number): Pt => [w / 2 + ((r * w) / s + q) * Math.cos(g * rad), h / 2 + ((r * h) / s + q) * Math.sin(g * rad)], seg = (q: number, x: number, y: number) => Array.from({ length: 33 }, (_, i) => at(x + ((y - x) * i) / 32, q))
  return [poly(...seg(th / 2, from, from + by), at(from + by, (s * a.adj5) / K), at(from + by + a.adj2 / 6e4, 0), at(from + by, -(s * a.adj5) / K), ...seg(-th / 2, from + by, from), ...(both ? [at(from, -(s * a.adj5) / K), at(from - a.adj2 / 6e4, 0), at(from, (s * a.adj5) / K)] : []))]
} })

// Signs
add('mathPlus', { adj: { adj1: 23520 }, draw: (w, h, a, s) => { const t = (s * a.adj1) / K / 2, x = (w * 73490) / 2e5, y = (h * 73490) / 2e5, X = w / 2, Y = h / 2; return [poly([X - x, Y - t], [X - t, Y - t], [X - t, Y - y], [X + t, Y - y], [X + t, Y - t], [X + x, Y - t], [X + x, Y + t], [X + t, Y + t], [X + t, Y + y], [X - t, Y + y], [X - t, Y + t], [X - x, Y + t])] } })
add('mathMinus', { adj: { adj1: 23520 }, draw: (w, h, a) => { const t = (h * a.adj1) / K / 2, x = (w * 73490) / 2e5; return [rect(w / 2 - x, h / 2 - t, 2 * x, 2 * t)] } })
add('mathMultiply', { adj: { adj1: 23520 }, draw: (w, h, a, s) => { const g = Math.atan2(h, w), t = (s * a.adj1) / K / 2, L = (Math.hypot(w, h) * 51965) / 2e5, c = Math.cos(g), q = Math.sin(g), at = (u: number, v: number, m: number): Pt => [w / 2 + m * (u * c - v * q), h / 2 + (u * q + v * c)], k = t / Math.sin(2 * g), up: Pt = [w / 2, h / 2 - t / c], rt: Pt = [w / 2 + t / q, h / 2]; void k; return [poly(at(-L, t, 1), at(-L, -t, 1), up, at(-L, -t, -1), at(-L, t, -1), rt, at(L, -t, 1), at(L, t, 1), [w / 2, h / 2 + t / c], at(L, t, -1), at(L, -t, -1), [w / 2 - t / q, h / 2])] } })
add('mathDivide', { adj: { adj1: 23520, adj2: 5880, adj3: 11760 }, draw: (w, h, a) => { const t = (h * a.adj1) / K / 2, r = (h * a.adj3) / K, g = (h * a.adj2) / K, x = (w * 73490) / 2e5; return [rect(w / 2 - x, h / 2 - t, 2 * x, 2 * t) + oval(w / 2 - r, h / 2 - t - g - 2 * r, 2 * r, 2 * r) + oval(w / 2 - r, h / 2 + t + g, 2 * r, 2 * r)] } })
add('mathEqual', { adj: { adj1: 23520, adj2: 11760 }, draw: (w, h, a) => { const t = (h * a.adj1) / K, g = (h * a.adj2) / K / 2, x = (w * 73490) / 2e5; return [rect(w / 2 - x, h / 2 - g - t, 2 * x, t) + rect(w / 2 - x, h / 2 + g, 2 * x, t)] } })
add('mathNotEqual', { adj: { adj1: 23520, adj2: 6600000, adj3: 11760 }, draw: (w, h, a) => { const t = (h * a.adj1) / K, g = (h * a.adj3) / K / 2, x = (w * 73490) / 2e5, u = a.adj2 / 6e4 * rad, k = h / 2 / Math.tan(u - Math.PI / 2 + Math.PI / 2), b = t / Math.sin(u) / 2; return [rect(w / 2 - x, h / 2 - g - t, 2 * x, t), rect(w / 2 - x, h / 2 + g, 2 * x, t), poly([w / 2 - k - b, 0], [w / 2 - k + b, 0], [w / 2 + k + b, h], [w / 2 + k - b, h])].map((d) => ({ d })) } })

// Things
add('can flowChartMagneticDisk', (n) => ({ adj: { adj: n === 'can' ? 25000 : 33333 }, draw: (w, h, a, s) => { const r = n === 'can' ? (s * lim(a.adj, 0, (5e4 * h) / s)) / K / 2 : h / 6; return [pen(0, r).a(w / 2, r, 180, -180).l([w, h - r]).a(w / 2, r, 0, 180).z().d, { d: oval(0, 0, w, 2 * r), fill: 'light' }] }, text: (w, h, a, s) => { const r = n === 'can' ? (s * a.adj) / K / 2 : h / 6; return [0, r * 2, w, h - r] }, handles: (w, _h, s) => (n === 'can' ? [{ keys: ['adj'], at: (a) => [w / 2, (s * a.adj) / K] }] : []) }))
add('flowChartMagneticDrum', { draw: (w, h) => { const r = w / 6; return [pen(r, 0).l([w - r, 0]).a(r, h / 2, 270, 180).l([r, h]).a(r, h / 2, 90, 180).z().d, { d: pen(w - r, h).a(r, h / 2, 90, 180).d, fill: 'none' }] }, text: (w, h) => [w / 6, 0, (w * 2) / 3, h] })
add('cube', { adj: { adj: 25000 }, draw: (w, h, a, s) => { const y = (s * lim(a.adj, 0, K)) / K; return [rect(0, y, w - y, h - y), { d: poly([0, y], [y, 0], [w, 0], [w - y, y]), fill: 'light' }, { d: poly([w - y, y], [w, 0], [w, h - y], [w - y, h]), fill: 'dark' }] }, text: (w, h, a, s) => [0, (s * a.adj) / K, w - (s * a.adj) / K, h], handles: (_w, _h, s) => [{ keys: ['adj'], at: (a) => [0, (s * a.adj) / K] }] })
add('bevel', { adj: { adj: 12500 }, draw: (w, h, a, s) => { const x = (s * lim(a.adj, 0, 5e4)) / K; return [rect(x, x, w - 2 * x, h - 2 * x), { d: poly([0, 0], [w, 0], [w - x, x], [x, x]), fill: 'light' }, { d: poly([0, 0], [x, x], [x, h - x], [0, h]), fill: 'light' }, { d: poly([0, h], [x, h - x], [w - x, h - x], [w, h]), fill: 'dark' }, { d: poly([w, 0], [w, h], [w - x, h - x], [w - x, x]), fill: 'dark' }] }, text: (w, h, a, s) => { const x = (s * a.adj) / K; return [x, x, w - x, h - x] }, handles: (_w, _h, s) => [{ keys: ['adj'], at: (a) => [(s * a.adj) / K, 0] }] })
add('donut', { adj: { adj: 25000 }, draw: (w, h, a, s) => { const t = (s * lim(a.adj, 0, 5e4)) / K; return [oval(0, 0, w, h) + pen(t, h / 2).a(w / 2 - t, h / 2 - t, 180, -360).z().d] }, text: inset(0.14645), handles: (_w, h, s) => [{ keys: ['adj'], at: (a) => [(s * a.adj) / K, h / 2] }] })
add('noSmoking', { adj: { adj: 18750 }, draw: (w, h, a, s) => { const t = (s * lim(a.adj, 0, 5e4)) / K, rx = w / 2 - t, ry = h / 2 - t, g = Math.atan2(h, w) / rad, half = (Math.asin(Math.min(1, t / 2 / Math.min(rx, ry))) / rad), side = (from: number) => { const c = new Pen(), u = from * rad, k = Math.atan2(rx * Math.sin(u), ry * Math.cos(u)); return c.m(w / 2 + rx * Math.cos(k), h / 2 + ry * Math.sin(k)).a(rx, ry, from, 180 - 2 * half).z().d }; return [oval(0, 0, w, h) + side(g + half) + side(g + 180 + half)] }, handles: (_w, h, s) => [{ keys: ['adj'], at: (a) => [(s * a.adj) / K, h / 2] }] })
const slice = (kind: 'pie' | 'chord' | 'arc'): Def => ({ adj: kind === 'arc' ? { adj1: 16200000, adj2: 0 } : kind === 'pie' ? { adj1: 0, adj2: 16200000 } : { adj1: 2700000, adj2: 16200000 }, draw: (w, h, a) => {
  const from = a.adj1 / 6e4, by = ((a.adj2 - a.adj1) / 6e4 + 720) % 360 || 360, k = Math.atan2((w / 2) * Math.sin(from * rad), (h / 2) * Math.cos(from * rad)), p = pen(w / 2 + (w / 2) * Math.cos(k), h / 2 + (h / 2) * Math.sin(k)).a(w / 2, h / 2, from, by)
  if (kind === 'arc') { const line = p.d; return [{ d: line, fill: 'none' }, { d: line + `L${f(w / 2)} ${f(h / 2)}Z`, bare: true }] }
  return [kind === 'pie' ? p.l([w / 2, h / 2]).z().d : p.z().d]
}, text: inset(0.14645), handles: (w, h) => ['adj1', 'adj2'].map((k) => ({ keys: [k], at: (a) => { const u = (a[k] / 6e4) * rad, t = Math.atan2((w / 2) * Math.sin(u), (h / 2) * Math.cos(u)); return [w / 2 + (w / 2) * Math.cos(t), h / 2 + (h / 2) * Math.sin(t)] } })) })
add('pie', slice('pie')); add('chord', slice('chord')); add('arc', slice('arc'))
add('pieWedge', { draw: (w, h) => [pen(0, h).a(w, h, 180, 90).l([w, h]).z().d], text: (w, h) => [w * 0.29, h * 0.29, w, h] })
add('blockArc', { adj: { adj1: 10800000, adj2: 0, adj3: 25000 }, draw: (w, h, a, s) => { const from = a.adj1 / 6e4, by = ((a.adj2 - a.adj1) / 6e4 + 720) % 360 || 360, t = (s * lim(a.adj3, 0, 5e4)) / K, at = (g: number, rx: number, ry: number): Pt => { const k = Math.atan2(rx * Math.sin(g * rad), ry * Math.cos(g * rad)); return [w / 2 + rx * Math.cos(k), h / 2 + ry * Math.sin(k)] }; return [pen(...at(from, w / 2, h / 2)).a(w / 2, h / 2, from, by).l(at(from + by, w / 2 - t, h / 2 - t)).a(w / 2 - t, h / 2 - t, from + by, -by).z().d] } })
add('teardrop', { adj: { adj: 100000 }, draw: (w, h, a) => { const k = a.adj / K, x = w / 2 + (w / 2) * k, y = h / 2 - (h / 2) * k; return [pen(0, h / 2).a(w / 2, h / 2, 180, 90).q(w / 2 + (w / 4) * k + 0, 0 + 0, x, y).q(w, h / 2 - (h / 4) * k, w, h / 2).a(w / 2, h / 2, 0, 90).a(w / 2, h / 2, 90, 90).z().d] }, text: inset(0.14645), handles: (w) => [{ keys: ['adj'], at: (a) => [w / 2 + (w / 2) * (a.adj / K), 0] }] })
add('frame', { adj: { adj1: 12500 }, draw: (w, h, a, s) => { const x = (s * lim(a.adj1, 0, 5e4)) / K; return [rect(0, 0, w, h) + poly([x, x], [x, h - x], [w - x, h - x], [w - x, x])] }, text: (w, h, a, s) => { const x = (s * a.adj1) / K; return [x, x, w - x, h - x] }, handles: (_w, _h, s) => [{ keys: ['adj1'], at: (a) => [(s * a.adj1) / K, 0] }] })
add('halfFrame', { adj: { adj1: 33333, adj2: 33333 }, draw: (w, h, a, s) => { const y = (s * a.adj1) / K, x = (s * a.adj2) / K; return [poly([0, 0], [w, 0], [w - (y * w) / h, y], [x, y], [x, h - (x * h) / w], [0, h])] }, handles: (_w, h, s) => [{ keys: ['adj2'], at: (a) => [(s * a.adj2) / K, h / 2] }] })
add('corner', { adj: { adj1: 50000, adj2: 50000 }, draw: (w, h, a, s) => { const y = h - (s * a.adj1) / K, x = (s * a.adj2) / K; return [poly([0, 0], [x, 0], [x, y], [w, y], [w, h], [0, h])] }, text: (w, h, a, s) => [0, h - (s * a.adj1) / K, w, h], handles: (w, h, s) => [{ keys: ['adj1'], at: (a) => [w, h - (s * a.adj1) / K] }, { keys: ['adj2'], at: (a) => [(s * a.adj2) / K, 0] }] })
add('diagStripe', { adj: { adj: 50000 }, draw: (w, h, a) => [poly([0, (h * a.adj) / K], [(w * a.adj) / K, 0], [w, 0], [0, h])], handles: (w) => [{ keys: ['adj'], at: (a) => [(w * a.adj) / K, 0] }] })
for (const [n, d] of [['chartPlus', (w: number, h: number) => `M${f(w / 2)} 0V${f(h)}M0 ${f(h / 2)}H${f(w)}`], ['chartX', (w: number, h: number) => `M0 0L${f(w)} ${f(h)}M0 ${f(h)}L${f(w)} 0`], ['chartStar', (w: number, h: number) => `M0 0L${f(w)} ${f(h)}M0 ${f(h)}L${f(w)} 0M${f(w / 2)} 0V${f(h)}`]] as [string, (w: number, h: number) => string][]) add(n, { draw: (w, h) => [{ d: rect(0, 0, w, h), bare: true }, { d: d(w, h), fill: 'none' }] })
add('flowChartOfflineStorage', { draw: (w, h) => [poly([0, 0], [w, 0], [w / 2, h]), { d: `M${f(w * 0.4)} ${f(h * 0.8)}H${f(w * 0.6)}`, fill: 'none' }], text: (w, h) => [w / 4, 0, w * 0.75, h / 2] })
const tab = (w: number, h: number) => Math.hypot(w, h) / 20
add('cornerTabs', { draw: (w, h) => { const t = tab(w, h); return [poly([0, 0], [t, 0], [0, t]), poly([w - t, 0], [w, 0], [w, t]), poly([0, h - t], [t, h], [0, h]), poly([w, h - t], [w, h], [w - t, h])] } })
add('squareTabs', { draw: (w, h) => { const t = tab(w, h); return [rect(0, 0, t, t), rect(w - t, 0, t, t), rect(0, h - t, t, t), rect(w - t, h - t, t, t)] } })
add('plaqueTabs', { draw: (w, h) => { const t = tab(w, h); return [pen(0, 0).l([t, 0]).a(t, t, 0, 90).z().d, pen(w - t, 0).l([w, 0], [w, t]).a(t, t, 90, 90).z().d, pen(0, h).l([0, h - t]).a(t, t, 270, 90).z().d, pen(w, h).l([w - t, h]).a(t, t, 180, 90).z().d] } })
add('quadArrowCallout', { adj: { adj1: 18515, adj2: 18515, adj3: 18515, adj4: 48123 }, draw: (w, h, a, s) => { const t = (s * a.adj1) / K / 2, k = (s * a.adj2) / K, n = (s * a.adj3) / K, x = w / 2, y = h / 2, bw = (w * a.adj4) / K / 2, bh = (h * a.adj4) / K / 2, q: Pt[] = [[0, y], [n, y - k], [n, y - t], [x - bw, y - t], [x - bw, y - bh], [x - t, y - bh], [x - t, n], [x - k, n], [x, 0]]; const right = q.slice(0, -1).reverse().map(([a1, b1]): Pt => [w - a1, b1]), up = [...q, ...right]; return [poly(...up, ...up.slice(1, -1).reverse().map(([a1, b1]): Pt => [a1, h - b1]))] }, text: (w, h, a) => { const m = (1 - a.adj4 / K) / 2; return [w * m, h * m, w * (1 - m), h * (1 - m)] } })
add('leftRightRibbon', { adj: { adj1: 50000, adj2: 50000, adj3: 16667 }, draw: (w, h, a, s) => { const drop = (h * a.adj3) / K, band = ((h - drop) * a.adj1) / K, n = (s * a.adj2) / K, m = (h - drop) / 2, x = w / 2, c = w / 32, hi = m - band / 2, lo = m + band / 2; return [poly([0, m], [n, 0], [n, hi], [x + c, hi], [x + c, hi + drop], [w - n, hi + drop], [w - n, drop], [w, m + drop], [w - n, h], [w - n, lo + drop], [x - c, lo + drop], [x - c, lo], [n, lo], [n, h - drop]), { d: poly([x - c, hi + drop * 0.6], [x + c, hi], [x + c, hi + drop]), fill: 'dark' }] } })
add('swooshArrow', { adj: { adj1: 25000, adj2: 16667 }, draw: (w, h, a, s) => { const t = (h * a.adj1) / K, n = (s * a.adj2) / K, m = h / 4; return [pen(0, h).q(w / 6, m + t / 2, w - n, m - t / 2).l([w - n, 0], [w, m * 0.75], [w - n * 0.6, m + t]).l([w - n * 0.75, m + t * 0.6]).q(w / 4, m + t, 0, h).z().d] } })
add('foldedCorner', { adj: { adj: 16667 }, draw: (w, h, a, s) => { const x = (s * lim(a.adj, 0, 5e4)) / K, k = x / 5; return [poly([0, 0], [w, 0], [w, h - x], [w - x, h], [0, h]), { d: poly([w - x, h], [w - x + k, h - x + k], [w, h - x]), fill: 'dark' }] }, text: (w, h, a, s) => [0, 0, w, h - (s * a.adj) / K], handles: (w, h, s) => [{ keys: ['adj'], at: (a) => [w - (s * a.adj) / K, h] }] })
add('smileyFace', { adj: { adj: 4653 }, draw: (w, h, a) => { const y = (h * a.adj) / K, e = (x: number) => oval(x - (w * 1125) / 21600, (h * 7570) / 21600 - (h * 1125) / 21600, (w * 2250) / 21600, (h * 2250) / 21600), m = (h * 16515) / 21600; return [oval(0, 0, w, h), { d: e((w * 7570) / 21600) + e((w * 14030) / 21600), fill: 'dark' }, { d: pen((w * 4969) / 21600, m - y).q(w / 2, m + 3 * y, (w * 16640) / 21600, m - y).d, fill: 'none' }] }, text: inset(0.14645) })
add('heart', { draw: (w, h) => [pen(w / 2, h / 4).c((w / 2) * (1 + 0.41667 * 1), -h / 3, w * 1.47917, h / 4, w / 2, h).c(-w * 0.47917, h / 4, w / 2 - w * 0.20833, -h / 3, w / 2, h / 4).z().d], text: inset(0.17, 0.25) })
add('lightningBolt', burst('8472 0 12860 6080 11050 6797 16577 12007 14767 12877 21600 21600 10012 14915 12222 13987 5022 9705 7602 8382 0 3890'))
add('sun', { adj: { adj: 25000 }, draw: (w, h, a) => { const r = 0.5 - lim(a.adj, 12500, 46875) / K, p: string[] = [oval(w * (0.5 - r), h * (0.5 - r), 2 * r * w, 2 * r * h)]; for (let i = 0; i < 8; i++) { const g = i * 45, at = (q: number, d: number): Pt => [w / 2 + w * q * Math.cos((g + d) * rad), h / 2 + h * q * Math.sin((g + d) * rad)]; p.push(poly(at(0.5, 0), at(r + 0.045 * (1 + r), 17), at(r + 0.045 * (1 + r), -17))) } return [p.join('')] }, text: inset(0.3) })
add('moon', { adj: { adj: 50000 }, draw: (w, h, a) => { const x = (w * lim(a.adj, 0, 87500)) / K, k = w - x, R = (k * k + (h / 2) ** 2) / 2 / k; return [`M${f(w)} ${f(h)}A${f(w)} ${f(h / 2)} 0 0 1 ${f(w)} 0A${f(R)} ${f(R)} 0 0 0 ${f(w)} ${f(h)}Z`] }, handles: (w, h) => [{ keys: ['adj'], at: (a) => [(w * a.adj) / K, h / 2] }] })
const CLOUD = 'M3900 14370C1650 14300 200 12100 620 10050C860 8850 1650 8000 2800 7600C2350 4300 5300 1500 8500 2300C9500 2500 10350 3000 11050 3700C12800 1100 16500 1000 18300 3300C18900 1300 22000 -300 25200 700C26400 1100 27300 1800 27900 2700C30500 -100 35200 400 37200 4000C37700 4900 37900 5700 37850 6700C41800 8000 43400 12300 41900 16200C42900 18000 43300 20000 43000 22100C42500 26500 39300 29500 35700 30000C35700 33700 32900 37200 29000 37500C27200 37600 25600 37000 24300 35900C22700 40500 18400 43900 14000 42200C12300 41500 10900 40300 9900 38700C6700 40700 2700 39900 1400 36600C-100 32700 400 28700 2400 26200C100 24600 -600 21500 500 18600C1100 16700 2300 15100 3900 14370Z'
const scaled = (d: string, w: number, h: number, W: number, H: number) => { let i = 0; return d.replace(/-?\d+(\.\d+)?/g, (n) => String(f((+n * (i++ % 2 ? h : w)) / (i % 2 ? W : H)))) }
add('cloud', { draw: (w, h) => [scaled(CLOUD, w, h, 43200, 43200)], text: (w, h) => [w * 0.14, h * 0.17, w * 0.8, h * 0.8] })
add('wave', { adj: { adj1: 12500, adj2: 0 }, draw: (w, h, a) => { const y = (h * a.adj1) / K, k = (y * 10) / 3, dx = (w * a.adj2) / K, l = Math.max(0, -dx * 2), r = Math.min(w, w - dx * 2); return [pen(l, y).c(l + (r - l) / 3, y - k, l + ((r - l) * 2) / 3, y + k, r, y).l([w - l, h - y]).c(w - l - (r - l) / 3, h - y + k, w - l - ((r - l) * 2) / 3, h - y - k, w - r, h - y).z().d] }, text: (w, h, a) => [0, (h * a.adj1 * 2) / K, w, h - (h * a.adj1 * 2) / K] })
add('doubleWave', { adj: { adj1: 6250, adj2: 0 }, draw: (w, h, a) => { const y = (h * a.adj1) / K, k = (y * 10) / 3; return [pen(0, y).c(w / 6, y - k, w / 3, y + k, w / 2, y).c((w * 2) / 3, y - k, (w * 5) / 6, y + k, w, y).l([w, h - y]).c((w * 5) / 6, h - y + k, (w * 2) / 3, h - y - k, w / 2, h - y).c(w / 3, h - y + k, w / 6, h - y - k, 0, h - y).z().d] }, text: (w, h, a) => [0, (h * a.adj1 * 2) / K, w, h - (h * a.adj1 * 2) / K] })
const ribbon = (up: boolean): Def => ({ adj: { adj1: 16667, adj2: 50000 }, draw: (w, h, a) => { const y = (h * a.adj1) / K, bw = (w * a.adj2) / K, x1 = w / 2 - bw / 2, x2 = w / 2 + bw / 2, t = w / 8, k = w / 32, F = (v: number) => (up ? h - v : v), m = (h - y) / 2 + 0; void m
  const tail = (h - y) / 2, back = [poly([0, F(0)], [x1 + k * 4, F(0)], [x1 + k * 4, F(h - y)], [0, F(h - y)], [t, F(tail)]), poly([w, F(0)], [x2 - k * 4, F(0)], [x2 - k * 4, F(h - y)], [w, F(h - y)], [w - t, F(tail)])]
  return [...back.map((d) => ({ d })), { d: poly([x1, F(h - y)], [x1 + k * 4, F(h - y)], [x1 + k * 4, F(h - y - y / 2)]), fill: 'dark' as const }, { d: poly([x1, F(y)], [x2, F(y)], [x2, F(h)], [x1, F(h)]) }] }, text: (w, h, a) => { const y = (h * a.adj1) / K, b = (w * a.adj2) / K; return up ? [w / 2 - b / 2, 0, w / 2 + b / 2, h - y] : [w / 2 - b / 2, y, w / 2 + b / 2, h] }, handles: (w, h) => [{ keys: ['adj2'], at: (a) => [w / 2 - (w * a.adj2) / K / 2, up ? 0 : h] }] })
add('ribbon ellipseRibbon', ribbon(false)); add('ribbon2 ellipseRibbon2', ribbon(true))
add('verticalScroll', { adj: { adj: 12500 }, draw: (w, h, a, s) => { const c = (s * lim(a.adj, 0, 25000)) / K, r = c / 2; return [corners(w - 2 * c, h - c, [0, 0, 0, 0], R4).replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => `${+x + c} ${+y + r}`) + oval(c, 0, c, c) + oval(w - c, 0, c, c) + oval(0, h - c, c, c) + oval(w - 2 * c, h - c, c, c) + rect(c + r, 0, w - 2 * c - r + r / 2, c) + rect(r, h - c, w - 2 * c, c)] }, text: (w, h, a, s) => { const c = (s * a.adj) / K; return [c, c, w - c, h - c] } })
add('horizontalScroll', { adj: { adj: 12500 }, draw: (w, h, a, s) => { const c = (s * lim(a.adj, 0, 25000)) / K, r = c / 2; return [pen(0, c + r).a(r, r, 180, 90).l([w - c, c], [w - c, r]).a(r, r, 180, 180).l([w, h - c - r]).a(r, r, 0, 90).l([c, h - c], [c, h - r]).a(r, r, 0, 180).z().d, { d: pen(w - r, c).a(r, r, 90, -90).d, fill: 'none' }, { d: pen(r, c + r + r).a(r, r, 90, -90).d, fill: 'none' }] }, text: (w, h, a, s) => { const c = (s * a.adj) / K; return [c, c, w - c, h - c] } })
add('gear6 gear9', (n) => ({ draw: (w, h) => { const k = n === 'gear6' ? 6 : 9, p: Pt[] = []; for (let i = 0; i < k; i++) for (const [g, q] of [[-0.3, 0.36], [-0.2, 0.5], [0.2, 0.5], [0.3, 0.36]]) { const u = ((i + g) * 360) / k * rad; p.push([w / 2 + w * q * Math.sin(u), h / 2 - h * q * Math.cos(u)]) } return [poly(...p)] }, text: inset(0.25) }))
add('funnel', { draw: (w, h, _a, s) => [pen(0, h / 4).a(w / 2, h / 4, 180, 180).l([w * 0.6, h * 0.9]).a(w * 0.1, h * 0.1, 0, 180).z().d + pen(s / 20, h / 4).a(w / 2 - s / 20, h / 4 - s / 20, 180, -360).z().d] })

// Speech
const callout = (body: (w: number, h: number, a: Adj, s: number) => string, box: 'rect' | 'round' | 'oval' | 'cloud'): Def => ({
  adj: { adj1: -20833, adj2: 62500, ...(box === 'round' && { adj3: 16667 }) },
  draw: (w, h, a, s) => {
    const x = w / 2 + (w * a.adj1) / K, y = h / 2 + (h * a.adj2) / K
    if (box === 'oval') { const g = Math.atan2((y - h / 2) * w, (x - w / 2) * h), at = (u: number): Pt => [w / 2 + (w / 2) * Math.cos(u), h / 2 + (h / 2) * Math.sin(u)]; if (Math.hypot((x - w / 2) / w, (y - h / 2) / h) < 0.5) return [oval(0, 0, w, h)]; const p = at(g + 11 * rad), q = at(g - 11 * rad); return [`M${f(x)} ${f(y)}L${f(p[0])} ${f(p[1])}A${f(w / 2)} ${f(h / 2)} 0 1 1 ${f(q[0])} ${f(q[1])}Z`] }
    if (box === 'cloud') { const out = [body(w, h, a, s)]; [[0.62, 6600], [0.8, 4800], [1, 3000]].forEach(([k, z]) => { const r = (s * z) / 43200 / 2, X = w / 2 + (x - w / 2) * k, Y = h / 2 + (y - h / 2) * k; out.push(oval(X - r, Y - r, 2 * r, 2 * r)) }); return out }
    const r = box === 'round' ? (s * lim(a.adj3, 0, 5e4)) / K : 0, dx = x - w / 2, dy = y - h / 2, wide = Math.abs(dx * h) > Math.abs(dy * w), n = dx < 0 ? 1 / 6 : 7 / 12, m = dy < 0 ? 1 / 6 : 7 / 12, p = new Pen(), tip: Pt = [x, y]
    const out = Math.abs(dx) > w / 2 || Math.abs(dy) > h / 2, top = out && !wide && dy < 0, bottom = out && !wide && dy >= 0, left = out && wide && dx < 0, right = out && wide && dx >= 0
    p.m(r, 0); if (top) p.l([w * n, 0], tip, [w * (n + 0.25), 0]); p.l([w - r, 0]); if (r) p.a(r, r, 270, 90)
    if (right) p.l([w, h * m], tip, [w, h * (m + 0.25)]); p.l([w, h - r]); if (r) p.a(r, r, 0, 90)
    if (bottom) p.l([w * (n + 0.25), h], tip, [w * n, h]); p.l([r, h]); if (r) p.a(r, r, 90, 90)
    if (left) p.l([0, h * (m + 0.25)], tip, [0, h * m]); p.l([0, r]); if (r) p.a(r, r, 180, 90)
    return [p.z().d]
  },
  text: box === 'oval' ? inset(0.14645) : box === 'cloud' ? (w, h) => [w * 0.14, h * 0.17, w * 0.8, h * 0.8] : undefined,
  handles: (w, h) => [{ keys: ['adj1', 'adj2'], at: (a) => [w / 2 + (w * a.adj1) / K, h / 2 + (h * a.adj2) / K] }],
})
add('wedgeRectCallout', callout(() => '', 'rect')); add('wedgeRoundRectCallout', callout(() => '', 'round')); add('wedgeEllipseCallout', callout(() => '', 'oval')); add('cloudCallout', callout((w, h) => scaled(CLOUD, w, h, 43200, 43200), 'cloud'))
const lined = (n: number, accent: boolean, border: boolean): Def => { const adj: Adj = n === 1 ? { adj1: 18750, adj2: -8333, adj3: 112500, adj4: -38333 } : n === 2 ? { adj1: 18750, adj2: -8333, adj3: 18750, adj4: -16667, adj5: 112500, adj6: -46667 } : { adj1: 18750, adj2: -8333, adj3: 18750, adj4: -16667, adj5: 100000, adj6: -16667, adj7: 112963, adj8: -8333 }
  return { adj, draw: (w, h, a) => { const p: Pt[] = []; for (let i = 1; i <= n + 1; i++) p.push([(w * a['adj' + i * 2]) / K, (h * a['adj' + (i * 2 - 1)]) / K]); return [{ d: rect(0, 0, w, h), bare: !border }, { d: pen(...p[0]).l(...p.slice(1)).d, fill: 'none' }, ...(accent ? [{ d: pen(p[0][0], 0).l([p[0][0], h]).d, fill: 'none' as const }] : [])] }, handles: (w, h) => Array.from({ length: n + 1 }, (_, i) => ({ keys: ['adj' + (i * 2 + 2), 'adj' + (i * 2 + 1)], at: (a: Adj): Pt => [(w * a['adj' + (i * 2 + 2)]) / K, (h * a['adj' + (i * 2 + 1)]) / K] })) } }
for (const n of [1, 2, 3]) { add('borderCallout' + n, lined(n, false, true)); add('callout' + n, lined(n, false, false)); add('accentCallout' + n, lined(n, true, false)); add('accentBorderCallout' + n, lined(n, true, true)) }

// Brackets
const bracket = (left: boolean): Def => ({ adj: { adj: 8333 }, draw: (w, h, a, s) => { const r = (s * a.adj) / K, d = left ? pen(w, h).a(w, r, 90, 90).l([0, r]).a(w, r, 180, 90) : pen(0, 0).a(w, r, 270, 90).l([w, h - r]).a(w, r, 0, 90); return [{ d: d.d, bare: true }, { d: d.d, fill: 'none' }] } })
const brace = (left: boolean): Def => ({ adj: { adj1: 8333, adj2: 50000 }, draw: (w, h, a, s) => { const r = Math.min((s * a.adj1) / K, h / 4), y = (h * a.adj2) / K, x = w / 2, d = left ? pen(w, h).a(x, r, 90, 90).l([x, y + r]).a(x, r, 0, -90).a(x, r, 90, -90).l([x, r]).a(x, r, 180, 90) : pen(0, 0).a(x, r, 270, 90).l([x, y - r]).a(x, r, 180, -90).a(x, r, 270, -90).l([x, h - r]).a(x, r, 0, 90); return [{ d: d.d, bare: true }, { d: d.d, fill: 'none' }] }, handles: (w, h) => [{ keys: ['adj2'], at: (a) => [left ? 0 : w, (h * a.adj2) / K] }] })
add('leftBracket', bracket(true)); add('rightBracket', bracket(false)); add('leftBrace', brace(true)); add('rightBrace', brace(false))
add('bracketPair', { adj: { adj: 16667 }, draw: (w, h, a, s) => { const r = (s * a.adj) / K; return [{ d: corners(w, h, [r, r, r, r], R4), bare: true }, { d: pen(r, h).a(r, r, 90, 90).l([0, r]).a(r, r, 180, 90).d + pen(w - r, 0).a(r, r, 270, 90).l([w, h - r]).a(r, r, 0, 90).d, fill: 'none' }] } })
add('bracePair', { adj: { adj: 8333 }, draw: (w, h, a, s) => { const r = (s * a.adj) / K, y = h / 2, l = pen(2 * r, h).a(r, r, 90, 90).l([r, y + r]).a(r, r, 0, -90).a(r, r, 90, -90).l([r, r]).a(r, r, 180, 90).d, q = pen(w - 2 * r, 0).a(r, r, 270, 90).l([w - r, y - r]).a(r, r, 180, -90).a(r, r, 270, -90).l([w - r, h - r]).a(r, r, 0, 90).d; return [{ d: rect(r, 0, w - 2 * r, h), bare: true }, { d: l + q, fill: 'none' }] } })

// Flow charts
add('flowChartPredefinedProcess', { draw: (w, h) => [rect(0, 0, w, h), { d: `M${f(w / 8)} 0V${f(h)}M${f((w * 7) / 8)} 0V${f(h)}`, fill: 'none' }], text: inset(0.125, 0) })
add('flowChartInternalStorage', { draw: (w, h) => [rect(0, 0, w, h), { d: `M${f(w / 8)} 0V${f(h)}M0 ${f(h / 8)}H${f(w)}`, fill: 'none' }], text: (w, h) => [w / 8, h / 8, w, h] })
const paper = (x: number, y: number, w: number, h: number) => pen(x, y).l([x + w, y], [x + w, y + (h * 17322) / 21600]).c(x + w / 2, y + (h * 17322) / 21600, x + w / 2, y + (h * 23922) / 21600, x, y + (h * 20172) / 21600).z().d
add('flowChartDocument', { draw: (w, h) => [paper(0, 0, w, h)], text: (w, h) => [0, 0, w, h * 0.8] })
add('flowChartMultidocument', { draw: (w, h) => [paper(w * 0.138, 0, w * 0.862, h * 0.9), paper(w * 0.07, h * 0.084, w * 0.862, h * 0.9), paper(0, h * 0.168, w * 0.862, h * 0.83)].map((d) => ({ d })), text: (w, h) => [0, h * 0.168, w * 0.862, h * 0.8] })
add('flowChartTerminator', { draw: (w, h) => { const rx = (w * 3475) / 21600; return [pen(rx, 0).l([w - rx, 0]).a(rx, h / 2, 270, 180).l([rx, h]).a(rx, h / 2, 90, 180).z().d] }, text: inset(0.05, 0.15) })
add('flowChartManualInput', { draw: (w, h) => [poly([0, h / 5], [w, 0], [w, h], [0, h])], text: (w, h) => [0, h / 5, w, h] })
add('flowChartPunchedCard', { draw: (w, h) => [poly([w / 5, 0], [w, 0], [w, h], [0, h], [0, h / 5])], text: (w, h) => [0, h / 5, w, h] })
add('flowChartPunchedTape', { draw: (w, h) => { const y = h / 10; return [pen(0, y).a(w / 4, y, 180, -180).a(w / 4, y, 180, 180).l([w, h - y]).a(w / 4, y, 0, -180).a(w / 4, y, 0, 180).z().d] }, text: (w, h) => [0, h / 5, w, h * 0.8] })
add('flowChartSummingJunction', { draw: (w, h) => [oval(0, 0, w, h), { d: `M${f(w * 0.14645)} ${f(h * 0.14645)}L${f(w * 0.85355)} ${f(h * 0.85355)}M${f(w * 0.85355)} ${f(h * 0.14645)}L${f(w * 0.14645)} ${f(h * 0.85355)}`, fill: 'none' }], text: inset(0.14645) })
add('flowChartOr', { draw: (w, h) => [oval(0, 0, w, h), { d: `M${f(w / 2)} 0V${f(h)}M0 ${f(h / 2)}H${f(w)}`, fill: 'none' }], text: inset(0.14645) })
add('flowChartCollate', { draw: (w, h) => [poly([0, 0], [w, 0], [w / 2, h / 2], [w, h], [0, h], [w / 2, h / 2])], text: (w, h) => [w / 4, h / 4, w * 0.75, h * 0.75] })
add('flowChartSort', { draw: (w, h) => [poly([w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]), { d: `M0 ${f(h / 2)}H${f(w)}`, fill: 'none' }], text: inset(0.25) })
add('flowChartOnlineStorage', { draw: (w, h) => { const r = w / 6; return [pen(r, 0).l([w, 0]).a(r, h / 2, 270, -180).l([r, h]).a(r, h / 2, 90, 180).z().d] }, text: (w, h) => [w / 6, 0, (w * 5) / 6, h] })
add('flowChartDelay', { draw: (w, h) => [pen(0, 0).l([w / 2, 0]).a(w / 2, h / 2, 270, 180).l([0, h]).z().d], text: (w, h) => [0, h * 0.146, w * 0.854, h * 0.854] })
add('flowChartMagneticTape', { draw: (w, h) => [pen(w / 2, h).a(w / 2, h / 2, 90, 270 + 45).l([w * 0.85355, h * 0.85355 + 0], [w, h * 0.85355], [w, h]).z().d], text: inset(0.14645) })
add('flowChartDisplay', { draw: (w, h) => [pen(0, h / 2).l([w / 6, 0], [(w * 5) / 6, 0]).a(w / 6, h / 2, 270, 180).l([w / 6, h]).z().d], text: (w, h) => [w / 6, 0, (w * 5) / 6, h] })

// Buttons
const GLYPH: Record<string, (x: number, y: number, r: number) => string> = {
  ForwardNext: (x, y, r) => poly([x - r, y - r], [x + r, y], [x - r, y + r]), BackPrevious: (x, y, r) => poly([x + r, y - r], [x - r, y], [x + r, y + r]), End: (x, y, r) => poly([x - r, y - r], [x + r * 0.5, y], [x - r, y + r]) + rect(x + r * 0.7, y - r, r * 0.3, 2 * r), Beginning: (x, y, r) => poly([x + r, y - r], [x - r * 0.5, y], [x + r, y + r]) + rect(x - r, y - r, r * 0.3, 2 * r),
  Home: (x, y, r) => poly([x, y - r], [x + r, y], [x + r * 0.7, y], [x + r * 0.7, y + r], [x - r * 0.7, y + r], [x - r * 0.7, y], [x - r, y]), Return: (x, y, r) => poly([x + r, y - r * 0.4], [x + r * 0.5, y - r], [x, y - r * 0.4], [x + r * 0.25, y - r * 0.4], [x + r * 0.25, y + r * 0.4], [x - r * 0.5, y + r * 0.4], [x - r * 0.5, y - r], [x - r, y - r], [x - r, y + r], [x + r * 0.75, y + r], [x + r * 0.75, y - r * 0.4]), Information: (x, y, r) => oval(x - r, y - r, 2 * r, 2 * r), Help: (x, y, r) => oval(x - r, y - r, 2 * r, 2 * r), Document: (x, y, r) => poly([x - r * 0.75, y - r], [x + r * 0.35, y - r], [x + r * 0.75, y - r * 0.6], [x + r * 0.75, y + r], [x - r * 0.75, y + r]), Sound: (x, y, r) => poly([x - r, y - r * 0.4], [x - r * 0.4, y - r * 0.4], [x + r * 0.2, y - r], [x + r * 0.2, y + r], [x - r * 0.4, y + r * 0.4], [x - r, y + r * 0.4]), Movie: (x, y, r) => rect(x - r, y - r * 0.6, r * 1.5, r * 1.2) + poly([x + r * 0.5, y], [x + r, y - r * 0.5], [x + r, y + r * 0.5]),
}
for (const [n, g] of Object.entries(GLYPH)) add('actionButton' + n, { draw: (w, h, _a, s) => [rect(0, 0, w, h), { d: g(w / 2, h / 2, s * 0.375), fill: 'dark' }] })

// Lines
const straight = (d: (w: number, h: number, a: Adj) => string, adj?: Adj, handles?: Def['handles']): Def => ({ adj, draw: (w, h, a) => [{ d: d(w, h, a), fill: 'none' }], open: true, handles })
add('line straightConnector1', straight((w, h) => `M0 0L${f(w)} ${f(h)}`)); add('lineInv', straight((w, h) => `M0 ${f(h)}L${f(w)} 0`))
add('bentConnector2', straight((w, h) => `M0 0L${f(w)} 0L${f(w)} ${f(h)}`))
const X1 = (k: string): Def['handles'] => (w, h) => [{ keys: [k], at: (a) => [(w * a[k]) / K, h / 2] }]
add('bentConnector3', straight((w, h, a) => { const x = f((w * a.adj1) / K); return `M0 0L${x} 0L${x} ${f(h)}L${f(w)} ${f(h)}` }, { adj1: 50000 }, X1('adj1')))
add('bentConnector4', straight((w, h, a) => { const x = f((w * a.adj1) / K), y = f((h * a.adj2) / K); return `M0 0L${x} 0L${x} ${y}L${f(w)} ${y}L${f(w)} ${f(h)}` }, { adj1: 50000, adj2: 50000 }, X1('adj1')))
add('bentConnector5', straight((w, h, a) => { const x = f((w * a.adj1) / K), y = f((h * a.adj2) / K), z = f((w * a.adj3) / K); return `M0 0L${x} 0L${x} ${y}L${z} ${y}L${z} ${f(h)}L${f(w)} ${f(h)}` }, { adj1: 50000, adj2: 50000, adj3: 50000 }, X1('adj1')))
add('curvedConnector2', straight((w, h) => `M0 0C${f(w / 2)} 0 ${f(w)} ${f(h / 2)} ${f(w)} ${f(h)}`))
add('curvedConnector3', straight((w, h, a) => { const x = (w * a.adj1) / K; return pen(0, 0).c(x / 2, 0, x, h / 4, x, h / 2).c(x, (h * 3) / 4, (x + w) / 2, h, w, h).d }, { adj1: 50000 }, X1('adj1')))
add('curvedConnector4', straight((w, h, a) => { const x = (w * a.adj1) / K, y = (h * a.adj2) / K; return pen(0, 0).c(x / 2, 0, x, y / 4, x, y / 2).c(x, y, (x + w) / 2, y, w - (w - x) / 4, y).c(w, y, w, (y + h) / 2, w, h).d }, { adj1: 50000, adj2: 50000 }, X1('adj1')))
add('curvedConnector5', straight((w, h, a) => { const x = (w * a.adj1) / K, y = (h * a.adj2) / K, z = (w * a.adj3) / K; return pen(0, 0).c(x / 2, 0, x, y / 4, x, y / 2).c(x, y, z, y, z, (y + h) / 2).c(z, h - (h - y) / 4, (z + w) / 2, h, w, h).d }, { adj1: 50000, adj2: 50000, adj3: 50000 }, X1('adj1')))

export const known = (name: string) => name in D
export const defaults = (name: string): Adj => ({ ...(D[name]?.adj ?? {}) })
export const bendable = (name: string) => Object.keys(D[name]?.adj ?? {}).filter((k) => !/^[hv]f$/.test(k))
export function preset(name: string, w: number, h: number, own: Adj = {}): Form {
  const d = D[name] ?? D.rect, a = { ...d.adj, ...own }, s = Math.min(w, h)
  return { lines: d.draw(w, h, a, s).map((l) => (typeof l === 'string' ? { d: l } : l)), text: d.text?.(w, h, a, s) ?? [0, 0, w, h], handles: d.handles?.(w, h, s) ?? [], open: d.open }
}
/** A handle dragged to a place: the numbers that bring it nearest to there. */
export function bend(name: string, w: number, h: number, own: Adj, i: number, x: number, y: number): Adj {
  const a = { ...D[name].adj, ...own }, k = preset(name, w, h, a).handles[i]
  if (!k) return own
  if (k.keys.length === 2) { const o = k.at({ ...a, [k.keys[0]]: 0, [k.keys[1]]: 0 }), e = k.at({ ...a, [k.keys[0]]: K, [k.keys[1]]: K }); return { ...a, [k.keys[0]]: Math.round(((x - o[0]) / (e[0] - o[0])) * K), [k.keys[1]]: Math.round(((y - o[1]) / (e[1] - o[1])) * K) } }
  const key = k.keys[0], turnd = Math.abs(D[name].adj?.[key] ?? 0) > 1e6 || /^(pie|chord|arc|blockArc)$/.test(name), most = turnd ? 21599999 : Math.max(K, (K * Math.max(w, h)) / Math.max(1, Math.min(w, h)))
  let best = a[key], low = Infinity
  const see = (v: number) => { const p = k.at({ ...a, [key]: v }), d = Math.hypot(p[0] - x, p[1] - y); if (d < low) { low = d; best = v } }
  for (let j = 0; j <= 200; j++) see((most * j) / 200)
  for (let step = most / 400; step > most / 2e5; step /= 2) { const b = best; see(b - step); see(b + step) }
  return { ...a, [key]: Math.round(lim(best, 0, most)) }
}

/** An outline drawn in the file itself, with the little formulas the format has for it. */
export function custom(e: Element, w: number, h: number): Form {
  const v: Record<string, number> = { l: 0, t: 0, r: w, b: h, w, h, hc: w / 2, vc: h / 2, ss: Math.min(w, h), ls: Math.max(w, h), cd2: 108e5, cd4: 54e5, cd8: 27e5, '3cd4': 162e5, '3cd8': 81e5, '5cd8': 135e5, '7cd8': 189e5 }
  for (const n of [2, 3, 4, 5, 6, 8, 10, 12, 16, 32]) { v['wd' + n] = w / n; v['hd' + n] = h / n; v['ssd' + n] = Math.min(w, h) / n }
  const num = (s: string | null) => (s === null ? 0 : s in v ? v[s] : +s || 0), deg = Math.PI / 108e5
  for (const list of ['avLst', 'gdLst']) for (const g of kids(kid(e, list))) {
    const [op, ...q] = (att(g, 'fmla') ?? '').trim().split(/\s+/), [x, y, z] = q.map((s) => num(s))
    v[att(g, 'name') ?? ''] = ({ '*/': () => (x * y) / (z || 1), '+-': () => x + y - z, '+/': () => (x + y) / (z || 1), '?:': () => (x > 0 ? y : z), abs: () => Math.abs(x), at2: () => Math.atan2(y, x) / deg, cat2: () => x * Math.cos(Math.atan2(z, y)), cos: () => x * Math.cos(y * deg), max: () => Math.max(x, y), min: () => Math.min(x, y), mod: () => Math.hypot(x, y, z), pin: () => (y < x ? x : y > z ? z : y), sat2: () => x * Math.sin(Math.atan2(z, y)), sin: () => x * Math.sin(y * deg), sqrt: () => Math.sqrt(x), tan: () => x * Math.tan(y * deg), val: () => x } as Record<string, () => number>)[op]?.() ?? 0
  }
  const lines = kids(kid(e, 'pathLst')).map((p): Line => {
    const W = +(att(p, 'w') ?? 0), H = +(att(p, 'h') ?? 0), kx = W ? w / W : 1, ky = H ? h / H : 1, c = new Pen(), fill = att(p, 'fill')
    const pts = (s: Element) => kids(s).filter((q) => q.localName === 'pt').flatMap((q) => [num(att(q, 'x')) * kx, num(att(q, 'y')) * ky])
    for (const s of kids(p)) {
      const n = pts(s)
      if (s.localName === 'moveTo') c.m(n[0], n[1]); else if (s.localName === 'lnTo') c.l([n[0], n[1]]); else if (s.localName === 'cubicBezTo') c.c(...n); else if (s.localName === 'quadBezTo') c.q(...n)
      else if (s.localName === 'close') c.z(); else if (s.localName === 'arcTo') c.a(num(att(s, 'wR')) * kx, num(att(s, 'hR')) * ky, num(att(s, 'stAng')) / 6e4, num(att(s, 'swAng')) / 6e4)
    }
    return { d: c.d, ...(fill === 'none' && { fill: 'none' as const }), ...(/^darken/.test(fill ?? '') && { fill: 'dark' as const }), ...(/^lighten/.test(fill ?? '') && { fill: 'light' as const }), ...(att(p, 'stroke') === '0' && { bare: true }) }
  })
  const r = kid(e, 'rect'), t = (k: string, d: number) => { const s = att(r, k); return s === null ? d : num(s) }
  return { lines, text: r ? [t('l', 0), t('t', 0), t('r', w), t('b', h)] : [0, 0, w, h], handles: [] }
}

/** What the menu for new shapes offers. */
export const MENU: [string, [string, string][]][] = [
  ['Lines', [['line', 'Line'], ['arrow', 'Arrow'], ['twoArrow', 'Arrow with two heads'], ['bentConnector3', 'Bent line'], ['curvedConnector3', 'Curved line']]],
  ['Rectangles', [['rect', 'Rectangle'], ['roundRect', 'Rounded rectangle'], ['snip1Rect', 'One corner cut'], ['snip2SameRect', 'Two corners cut'], ['round1Rect', 'One corner round'], ['round2SameRect', 'Two corners round'], ['round2DiagRect', 'Opposite corners round']]],
  ['Basic', [['ellipse', 'Ellipse'], ['triangle', 'Triangle'], ['rtTriangle', 'Right triangle'], ['parallelogram', 'Parallelogram'], ['trapezoid', 'Trapezoid'], ['diamond', 'Diamond'], ['pentagon', 'Pentagon'], ['hexagon', 'Hexagon'], ['octagon', 'Octagon'], ['plus', 'Cross'], ['can', 'Cylinder'], ['cube', 'Cube'], ['bevel', 'Bevel'], ['donut', 'Ring'], ['noSmoking', 'Not allowed'], ['pie', 'Pie'], ['chord', 'Chord'], ['arc', 'Arc'], ['blockArc', 'Block arc'], ['teardrop', 'Drop'], ['frame', 'Frame'], ['halfFrame', 'Half frame'], ['corner', 'Corner'], ['foldedCorner', 'Folded corner'], ['smileyFace', 'Smiley'], ['heart', 'Heart'], ['lightningBolt', 'Lightning'], ['sun', 'Sun'], ['moon', 'Moon'], ['cloud', 'Cloud'], ['leftBracket', 'Left bracket'], ['rightBracket', 'Right bracket'], ['leftBrace', 'Left brace'], ['rightBrace', 'Right brace'], ['gear6', 'Gear'], ['funnel', 'Funnel']]],
  ['Block arrows', [['rightArrow', 'Right arrow'], ['leftArrow', 'Left arrow'], ['upArrow', 'Up arrow'], ['downArrow', 'Down arrow'], ['leftRightArrow', 'Left and right arrow'], ['upDownArrow', 'Up and down arrow'], ['quadArrow', 'Four way arrow'], ['bentArrow', 'Bent arrow'], ['uturnArrow', 'U-turn arrow'], ['curvedRightArrow', 'Curved right arrow'], ['curvedDownArrow', 'Curved down arrow'], ['circularArrow', 'Circular arrow'], ['stripedRightArrow', 'Striped arrow'], ['notchedRightArrow', 'Notched arrow'], ['homePlate', 'Pentagon arrow'], ['chevron', 'Chevron'], ['rightArrowCallout', 'Arrow with a box']]],
  ['Math', [['mathPlus', 'Plus'], ['mathMinus', 'Minus'], ['mathMultiply', 'Times'], ['mathDivide', 'Divided by'], ['mathEqual', 'Equals'], ['mathNotEqual', 'Not equal']]],
  ['Flowchart', [['flowChartProcess', 'Process'], ['flowChartAlternateProcess', 'Alternate process'], ['flowChartDecision', 'Decision'], ['flowChartInputOutput', 'Data'], ['flowChartPredefinedProcess', 'Predefined process'], ['flowChartDocument', 'Document'], ['flowChartMultidocument', 'Several documents'], ['flowChartTerminator', 'Start or end'], ['flowChartPreparation', 'Preparation'], ['flowChartManualInput', 'Manual input'], ['flowChartManualOperation', 'Manual operation'], ['flowChartConnector', 'Connector'], ['flowChartOffpageConnector', 'Off-page connector'], ['flowChartDelay', 'Delay'], ['flowChartMagneticDisk', 'Database'], ['flowChartDisplay', 'Display']]],
  ['Stars and banners', [['star4', 'Star, 4 points'], ['star5', 'Star, 5 points'], ['star6', 'Star, 6 points'], ['star8', 'Star, 8 points'], ['star12', 'Star, 12 points'], ['star24', 'Star, 24 points'], ['irregularSeal1', 'Explosion'], ['irregularSeal2', 'Explosion, longer'], ['ribbon2', 'Ribbon up'], ['ribbon', 'Ribbon down'], ['wave', 'Wave'], ['doubleWave', 'Double wave'], ['verticalScroll', 'Scroll'], ['horizontalScroll', 'Scroll, lying']]],
  ['Speech', [['wedgeRectCallout', 'Speech, square'], ['wedgeRoundRectCallout', 'Speech, rounded'], ['wedgeEllipseCallout', 'Speech, round'], ['cloudCallout', 'Thought'], ['borderCallout1', 'Note with a line']]],
]
