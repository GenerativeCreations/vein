/** A font as the editor knows it: its letters, which characters they stand for, how wide they are, the space between pairs of them, and what it is called.
 *  Only what changed is written anew. Everything else goes back into the file byte for byte. */
import type { Bytes } from './kit'
import { around, closeBox, locaOf, openBox, Out, piecesOf, readParts, readRaw, tagAt, viewOf, writeParts, writeRaw, type Box, type Part, type Raw, type Wrap } from './fontbox'
import { Cff, cubic, type Line, type Pt } from './fontcff'
export type { Line, Part, Pt, Wrap }

export interface Glyph { name: string; codes: number[]; wide: number; lines: Line[]; parts: Part[] }
/** Everything that can change. A change makes a new one of these, so going back is taking the old one. */
export interface State { glyphs: Map<number, Glyph>; names: Map<number, string>; info: Partial<Info>; pairs: Map<string, number> }
export interface Info { up: number; down: number; gap: number; weight: number; stretch: number; italic: number; caps: number; small: number; line: number; thick: number; embed: number; slanted: boolean; bold: boolean; fixed: boolean }
export const NAME = { rights: 0, family: 1, style: 2, unique: 3, full: 4, version: 5, ps: 6, mark: 7, maker: 8, designer: 9, about: 10, web: 11, by: 12, license: 13, terms: 14, family2: 16, style2: 17, sample: 19 } as const
interface Said { pid: number; eid: number; lang: number; id: number; text: string; raw: Bytes }
const LOST = 'This font is damaged.'
export const start = (): State => ({ glyphs: new Map(), names: new Map(), info: {}, pairs: new Map() })
const LATIN = new TextDecoder('macintosh').decode(Uint8Array.from({ length: 256 }, (_, i) => i))

// ---- outlines

/** What a part of a letter looks like where it is used. */
export const moved = (l: Line[], [a, b, c, d, x, y]: Part['m']): Line[] => l.map((q) => q.map((p) => ({ ...p, x: a * p.x + c * p.y + x, y: b * p.x + d * p.y + y })))
/** Bends of PostScript as those of TrueType, no further off than `near`. */
export function quadratic(l: Line, near = 0.5): Line {
  if (!l.some((p) => p.k === 2)) return l; const s = cubic(l), out: Line = [s[0]]
  for (let i = 1; i < s.length;) {
    const p = s[i]; if (p.k === 0) { out.push(p); i++; continue } const a = out[out.length - 1], b = s[i], c = s[i + 1], d = s[i + 2] ?? s[0]; i += 3
    const at = (t: number) => { const u = 1 - t, f = (k: 'x' | 'y') => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]; return { x: f('x'), y: f('y') } }, way = (t: number) => { const u = 1 - t, f = (k: 'x' | 'y') => 3 * u * u * (b[k] - a[k]) + 6 * u * t * (c[k] - b[k]) + 3 * t * t * (d[k] - c[k]); return { x: f('x'), y: f('y') } }
    let n = 1, hs: Pt[] = []; for (; n <= 16; n++) {
      hs = []; let far = 0; for (let q = 0; q < n; q++) { const t = q / n, e = (q + 1) / n, A = at(t), D = at(e), u = way(t), w = way(e), k = 1 / n / 3, B = { x: A.x + u.x * k, y: A.y + u.y * k }, C = { x: D.x - w.x * k, y: D.y - w.y * k }; hs.push({ x: (3 * (B.x + C.x) - A.x - D.x) / 4, y: (3 * (B.y + C.y) - A.y - D.y) / 4, k: 1 }); far = Math.max(far, (Math.sqrt(3) / 36) * Math.hypot(D.x - 3 * C.x + 3 * B.x - A.x, D.y - 3 * C.y + 3 * B.y - A.y)) }
      if (far <= near) break
    }
    hs.forEach((c, q) => { out.push(c); if (q < hs.length - 1) out.push({ x: (c.x + hs[q + 1].x) / 2, y: (c.y + hs[q + 1].y) / 2, k: 0 }) }); out.push(d)
  }
  const z = out[out.length - 1]; if (out.length > 1 && z.k === 0 && z.x === s[0].x && z.y === s[0].y) out.pop(); return out
}
/** An outline as a path of SVG. Up is down there. */
export function path(lines: Line[], round = 2): string {
  const n = (v: number) => String(+v.toFixed(round)), P = (p: { x: number; y: number }) => `${n(p.x)} ${n(-p.y)}`; let d = ''
  for (const l of lines) {
    if (l.length < 2) continue; let s = l.findIndex((p) => p.k === 0), k = l; if (s < 0) { const a = l[l.length - 1], b = l[0]; k = [{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, k: 0 }, ...l]; s = 0 } const r = [...k.slice(s), ...k.slice(0, s)]; d += 'M' + P(r[0])
    for (let i = 1; i < r.length;) { const p = r[i]; if (p.k === 0) { d += 'L' + P(p); i++ } else if (p.k === 2) { const q = r[i + 1] ?? p, e = r[i + 2] ?? r[0]; d += `C${P(p)} ${P(q)} ${P(e)}`; i += 3 } else { const q = r[i + 1] ?? r[0]; d += `Q${P(p)} ${P(q.k === 0 ? q : { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })}`; i += q.k === 0 ? 2 : 1 } }
    d += 'Z'
  }
  return d
}
/** A path of SVG as outlines. Right side up again. */
export function fromPath(d: string): Line[] {
  const t = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [], out: Line[] = []; let i = 0, c = '', x = 0, y = 0, sx = 0, sy = 0, line: Line = [], hx = 0, hy = 0, was = ''
  const close = () => { const a = line[0], z = line[line.length - 1]; if (line.length > 1 && z.k === 0 && Math.hypot(a.x - z.x, a.y - z.y) < 1e-6) line.pop(); if (line.length > 1) out.push(line); line = [] }, put = (px: number, py: number, k: Pt['k']) => { if (!line.length) line.push({ x: sx, y: -sy, k: 0 }); line.push({ x: px, y: -py, k }) }
  const flag = () => { const s = t[i]; if (/^[01]./.test(s) && !/^[01]\./.test(s)) { t[i] = s.slice(1); return +s[0] } i++; return +s }
  while (i < t.length) {
    if (/[a-zA-Z]/.test(t[i])) c = t[i++]; else if (!c) return []; const C = c.toUpperCase(), rel = c !== C, n = () => +t[i++], X = () => n() + (rel ? x : 0), Y = () => n() + (rel ? y : 0)
    if (C === 'Z') { close(); x = sx; y = sy; was = C; if (i < t.length && !/[a-zA-Z]/.test(t[i])) return out; continue } if (i >= t.length) break
    if (C === 'M') { close(); x = X(); y = Y(); sx = x; sy = y; line = [{ x, y: -y, k: 0 }]; c = rel ? 'l' : 'L' } else if (C === 'L') { const a = X(), b = Y(); x = a; y = b; put(x, y, 0) } else if (C === 'H') { x = X(); put(x, y, 0) } else if (C === 'V') { y = Y(); put(x, y, 0) }
    else if (C === 'C' || C === 'S') { let a = x, b = y; if (C === 'C') { a = X(); b = Y() } else if (/[CS]/.test(was)) { a = 2 * x - hx; b = 2 * y - hy } hx = X(); hy = Y(); const e = X(), f = Y(); put(a, b, 2); put(hx, hy, 2); x = e; y = f; put(x, y, 0) }
    else if (C === 'Q' || C === 'T') { if (C === 'Q') { const a = X(); hy = Y(); hx = a } else if (/[QT]/.test(was)) { hx = 2 * x - hx; hy = 2 * y - hy } else { hx = x; hy = y } const e = X(), f = Y(); put(hx, hy, 1); x = e; y = f; put(x, y, 0) }
    else if (C === 'A') {
      let rx = Math.abs(n()), ry = Math.abs(n()); const q = (n() * Math.PI) / 180, big = flag(), sweep = flag(), e = X(), f = Y(), co = Math.cos(q), si = Math.sin(q), dx = (x - e) / 2, dy = (y - f) / 2, a = co * dx + si * dy, b = -si * dx + co * dy
      if (!rx || !ry) { x = e; y = f; put(x, y, 0) } else if (e !== x || f !== y) {
        const l = (a * a) / (rx * rx) + (b * b) / (ry * ry); if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l) } const m = (big === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * b * b - ry * ry * a * a) / (rx * rx * b * b + ry * ry * a * a))), cx1 = (m * rx * b) / ry, cy1 = (-m * ry * a) / rx, cx = co * cx1 - si * cy1 + (x + e) / 2, cy = si * cx1 + co * cy1 + (y + f) / 2
        const from = Math.atan2((b - cy1) / ry, (a - cx1) / rx); let turn = Math.atan2((-b - cy1) / ry, (-a - cx1) / rx) - from; if (sweep && turn < 0) turn += 2 * Math.PI; if (!sweep && turn > 0) turn -= 2 * Math.PI
        const k = Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-9), w = (4 / 3) * Math.tan(turn / k / 4), at = (u: number, v: number): [number, number] => [cx + co * rx * u - si * ry * v, cy + si * rx * u + co * ry * v]; for (let j = 0; j < k; j++) { const g = from + (turn * j) / k, h = from + (turn * (j + 1)) / k; put(...at(Math.cos(g) - w * Math.sin(g), Math.sin(g) + w * Math.cos(g)), 2); put(...at(Math.cos(h) + w * Math.sin(h), Math.sin(h) - w * Math.cos(h)), 2); if (j < k - 1) put(...at(Math.cos(h), Math.sin(h)), 0); else put(e, f, 0) } x = e; y = f
      }
    } else return out
    was = C
  }
  close(); return out
}
/** How far an outline reaches: left, bottom, right, top. Bends count, not their handles. */
export function reach(lines: Line[]): [number, number, number, number] | null {
  let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const see = (x: number, y: number) => { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y }
  for (const l of lines) { const s = cubic(l); for (let i = 0; i < s.length;) { const p = s[i]; if (p.k === 0) { see(p.x, p.y); i++; continue } const A = s[i - 1], q = s[i + 1], e = s[i + 2] ?? s[0]; for (const k of ['x', 'y'] as const) { const u = -A[k] + 3 * p[k] - 3 * q[k] + e[k], v = 2 * (A[k] - 2 * p[k] + q[k]), w = p[k] - A[k], ts = Math.abs(u) < 1e-9 ? (v ? [-w / v] : []) : ((z) => (z < 0 ? [] : [(-v + Math.sqrt(z)) / (2 * u), (-v - Math.sqrt(z)) / (2 * u)]))(v * v - 4 * u * w); for (const t of ts) if (t > 0 && t < 1) { const g = 1 - t, f = (m: 'x' | 'y') => g * g * g * A[m] + 3 * g * g * t * p[m] + 3 * g * t * t * q[m] + t * t * t * e[m]; see(f('x'), f('y')) } } i += 2 } }
  return a > c ? null : [a, b, c, d]
}

// ---- the file

export class FontFile {
  box: Box; upm = 1000; count = 0; cff: Cff | null = null; private pieces: Uint8Array[] = []; private cache = new Map<number, Glyph>(); private raws = new Map<number, number>(); private widths = new Uint16Array(0); said: Said[] = []; codes = new Map<number, number>(); private byGlyph = new Map<number, number[]>(); private titles: string[] = []
  symbol = false; axes: { tag: string; name: string; from: number; usual: number; to: number }[] = []; features: string[] = []; private kerns: { l: number; r: number; v: number }[] | null = null
  constructor(public file: Bytes) {
    const b = (this.box = openBox(file)), t = (n: string) => b.tables.get(n), head = t('head'), maxp = t('maxp'), hhea = t('hhea'), hmtx = t('hmtx'); if (!head || !maxp || !hhea || !hmtx) throw new Error(t('cmap') ? 'This font has pictures for letters, as very old ones do. Vein shows it and cannot change it.' : LOST)
    this.upm = viewOf(head).getUint16(18) || 1000; this.count = viewOf(maxp).getUint16(4); const n = viewOf(hhea).getUint16(34), w = viewOf(hmtx); this.widths = Uint16Array.from({ length: this.count }, (_, i) => w.getUint16(Math.min(i, n - 1) * 4))
    const cff = t('CFF ') ?? t('CFF2'); if (cff) this.cff = new Cff(cff); else if (t('glyf')) this.pieces = piecesOf(b); else throw new Error('This font has pictures for letters. Vein shows it and cannot change it.')
    this.readNames(); this.readCodes(); this.readTitles()
    const f = t('fvar'); if (f) { const v = viewOf(f), at = v.getUint16(4), size = v.getUint16(10); for (let i = 0; i < v.getUint16(8); i++) { const o = at + i * size, fix = (p: number) => v.getInt32(p) / 65536; this.axes.push({ tag: tagAt(f, o), from: fix(o + 4), usual: fix(o + 8), to: fix(o + 12), name: this.called(v.getUint16(o + 18)) || tagAt(f, o) }) } }
    for (const k of ['GSUB', 'GPOS']) { const g = t(k); if (!g || g.length < 10) continue; const v = viewOf(g), o = v.getUint16(6); for (let i = 0; i < v.getUint16(o); i++) { const s = tagAt(g, o + 2 + i * 6); if (!this.features.includes(s)) this.features.push(s) } } this.features.sort()
  }
  /** TrueType letters are made of other bends than PostScript ones. */
  get kind(): 1 | 2 { return this.cff ? 2 : 1 }
  get ext() { return this.box.wrap !== 'plain' ? this.box.wrap : this.box.kind === 0x4f54544f ? 'otf' : 'ttf' }

  // what it is called
  private readNames() {
    const n = this.box.tables.get('name'); if (!n) return; const v = viewOf(n), base = v.getUint16(4)
    for (let i = 0; i < v.getUint16(2); i++) { const r = 6 + i * 12; if (r + 12 > n.length) break; const pid = v.getUint16(r), eid = v.getUint16(r + 2), at = base + v.getUint16(r + 10), raw = n.slice(at, at + v.getUint16(r + 8)); this.said.push({ pid, eid, lang: v.getUint16(r + 4), id: v.getUint16(r + 6), raw, text: pid === 1 ? (eid ? '' : [...raw].map((c) => LATIN[c]).join('')) : new TextDecoder('utf-16be').decode(raw) }) }
  }
  private english = (s: Said) => (s.pid === 3 && s.lang === 0x409) || (s.pid === 1 && s.eid === 0 && s.lang === 0) || s.pid === 0
  called(id: number): string { const l = this.said.filter((s) => s.id === id && s.text); return (l.find((s) => s.pid === 3 && s.lang === 0x409) ?? l.find(this.english) ?? l.find((s) => s.pid === 3) ?? l[0])?.text ?? '' }
  private writeNames(now: Map<number, string>): Bytes {
    const list: Said[] = [], utf16 = (s: string) => { const o = new Out(); for (let i = 0; i < s.length; i++) o.u16(s.charCodeAt(i)); return o.done() }, roman = (s: string) => { const c = [...s].map((x) => LATIN.indexOf(x)); return c.includes(-1) ? null : (Uint8Array.from(c) as Bytes) }, seen = new Set<number>()
    for (const s of this.said) { const t = now.get(s.id); if (t === undefined || (!this.english(s) && s.text !== this.called(s.id))) { list.push(s); continue } if (!t) continue; if (s.pid !== 1) { seen.add(s.id); list.push({ ...s, raw: utf16(t) }) } else { const r = roman(t); if (r) list.push({ ...s, raw: r }) } }
    for (const [id, t] of now) if (t && !seen.has(id)) list.push({ pid: 3, eid: 1, lang: 0x409, id, text: t, raw: utf16(t) })
    list.sort((a, b) => a.pid - b.pid || a.eid - b.eid || a.lang - b.lang || a.id - b.id); const old = this.box.tables.get('name'), v = old && viewOf(old), two = v && v.getUint16(0) === 1, o = new Out(), body = new Out(), put = (r: Uint8Array) => { const key = String(r), at = had.get(key) ?? body.n; if (!had.has(key)) { had.set(key, at); body.put(r) } return at }, had = new Map<string, number>()
    // Newer fonts name languages by their letters, in a list after the names.
    const langs: Uint8Array[] = []; if (two) { const p = 6 + v!.getUint16(2) * 12, base = v!.getUint16(4); for (let i = 0; i < v!.getUint16(p); i++) langs.push(old!.slice(base + v!.getUint16(p + 4 + i * 4), base + v!.getUint16(p + 4 + i * 4) + v!.getUint16(p + 2 + i * 4))) }
    o.u16(two ? 1 : 0, list.length, 6 + list.length * 12 + (two ? 2 + langs.length * 4 : 0)); for (const s of list) o.u16(s.pid, s.eid, s.lang, s.id, s.raw.length, put(s.raw)); if (two) { o.u16(langs.length); for (const l of langs) o.u16(l.length, put(l)) } return o.put(body.done()).done()
  }

  // which character is which letter
  private readCodes() {
    const c = this.box.tables.get('cmap'); if (!c) return; const v = viewOf(c); let best = -1, rank = 0; for (let i = 0; i < v.getUint16(2); i++) { const pid = v.getUint16(4 + i * 8), eid = v.getUint16(6 + i * 8), o = v.getUint32(8 + i * 8), f = v.getUint16(o), r = f === 14 ? 0 : (pid === 3 && eid === 10) || (pid === 0 && f === 12) ? 5 : pid === 3 && eid === 1 ? 4 : pid === 0 ? 3 : pid === 3 && eid === 0 ? 2 : pid === 1 ? 1 : 0; if (r > rank) { rank = r; best = o; this.symbol = pid === 3 && eid === 0 } }
    if (best >= 0) this.each(c, best, (code, g) => { if (rank === 1) code = LATIN.codePointAt(code) ?? code; if (g < this.count && !this.codes.has(code)) this.codes.set(code, g) }); for (const [k, g] of this.codes) this.byGlyph.set(g, [...(this.byGlyph.get(g) ?? []), k])
  }
  private each(c: Uint8Array, o: number, say: (code: number, g: number) => void) {
    const v = viewOf(c), f = v.getUint16(o), told = say; let room = 1.2e6; say = (k, g) => { if (--room < 0) throw new Error(LOST); told(k, g) }
    if (f === 0) { for (let i = 0; i < 256; i++) if (c[o + 6 + i]) say(i, c[o + 6 + i]) } else if (f === 6) { const a = v.getUint16(o + 6); for (let i = 0; i < v.getUint16(o + 8); i++) { const g = v.getUint16(o + 10 + i * 2); if (g) say(a + i, g) } }
    else if (f === 4) { const s = v.getUint16(o + 6) / 2; for (let i = 0; i < s; i++) { const end = v.getUint16(o + 14 + i * 2), from = v.getUint16(o + 16 + s * 2 + i * 2), d = v.getUint16(o + 16 + s * 4 + i * 2), q = o + 16 + s * 6 + i * 2, ro = v.getUint16(q); for (let k = from; k <= end && k < 0xffff; k++) { let g = ro ? (q + ro + (k - from) * 2 + 2 <= c.length ? v.getUint16(q + ro + (k - from) * 2) : 0) : k; if (g || !ro) g = (g + d) & 0xffff; if (g) say(k, g) } } }
    else if (f === 12 || f === 13) for (let i = 0; i < v.getUint32(o + 12); i++) { const p = o + 16 + i * 12, a = v.getUint32(p), z = Math.min(v.getUint32(p + 4), 0x10ffff), g = v.getUint32(p + 8); for (let k = a; k <= z; k++) say(k, f === 12 ? g + k - a : g) }
  }
  private writeCodes(map: Map<number, number>): Bytes {
    const c = this.box.tables.get('cmap'), v = c && viewOf(c), all = [...map].sort((a, b) => a[0] - b[0]), small = all.filter(([k]) => k < 0xffff), subs: { pid: number; eid: number; b: Bytes }[] = [], four = new Out(), last = new Out()
    { const runs: [number, number][][] = []; for (const e of small) { const r = runs[runs.length - 1]; if (r && r[r.length - 1][0] + 1 === e[0]) r.push(e); else runs.push([e]) } const segs: { a: number; z: number; d: number; list?: number[] }[] = []
      for (const r of runs) { const p: [number, number][][] = []; for (const e of r) { const q = p[p.length - 1]; if (q && q[q.length - 1][1] + 1 === e[1]) q.push(e); else p.push([e]) } if (p.length * 8 <= 8 + r.length * 2) for (const q of p) segs.push({ a: q[0][0], z: q[q.length - 1][0], d: (q[0][1] - q[0][0]) & 0xffff }); else segs.push({ a: r[0][0], z: r[r.length - 1][0], d: 0, list: r.map((e) => e[1]) }) } segs.push({ a: 0xffff, z: 0xffff, d: 1 })
      const n = segs.length, near = 2 ** Math.floor(Math.log2(n)), list: number[] = [], ro = segs.map((s, i) => { if (!s.list) return 0; const at = (n - i + list.length) * 2; list.push(...s.list); return at }); four.u16(4, 16 + n * 8 + list.length * 2, 0, n * 2, near * 2, Math.log2(near), (n - near) * 2, ...segs.map((s) => s.z), 0, ...segs.map((s) => s.a), ...segs.map((s) => s.d), ...ro, ...list) }
    { const g: number[][] = []; for (const [k, i] of all) { const q = g[g.length - 1]; if (q && q[1] + 1 === k && q[2] + k - q[0] === i) q[1] = k; else g.push([k, k, i]) } last.u16(12, 0).u32(16 + g.length * 12, 0, g.length, ...g.flat()) }
    const A = four.done(), B = last.done(), fits = A.length < 65536 && !small.some(([, g]) => g > 0xffff), far = all.length !== small.length; let had4 = false, had12 = false
    if (c && v) for (let i = 0; i < v.getUint16(2); i++) {
      const pid = v.getUint16(4 + i * 8), eid = v.getUint16(6 + i * 8), o = v.getUint32(8 + i * 8), f = v.getUint16(o), len = f === 14 ? v.getUint32(o + 2) : f >= 8 ? v.getUint32(o + 4) : v.getUint16(o + 2), own = c.slice(o, o + len)
      if (f === 14 || (pid === 3 && eid > 1 && eid < 10)) subs.push({ pid, eid, b: own }); else if (pid === 1 || (pid === 3 && eid === 0 && !this.symbol)) { if (f === 0) for (let k = 0; k < 256; k++) { const u = pid === 1 ? LATIN.codePointAt(k)! : k, g = map.get(u) ?? 0; if (g !== (this.codes.get(u) ?? 0)) own[6 + k] = g < 256 ? g : 0 } subs.push({ pid, eid, b: own }) }
      else if (f === 12 || f === 13) { had12 = true; subs.push({ pid, eid, b: B }) } else { had4 = true; subs.push({ pid, eid, b: fits ? A : own }) }
    }
    if (!had4 && !had12) subs.push({ pid: 3, eid: 1, b: A }); if (far && !had12) subs.push({ pid: 3, eid: 10, b: B }); subs.sort((a, b) => a.pid - b.pid || a.eid - b.eid)
    const o = new Out(), at = new Map<Bytes | string, number>(); let n = 4 + subs.length * 8; const body: Bytes[] = []; o.u16(0, subs.length); for (const s of subs) { const key = s.b === A || s.b === B ? s.b : String(s.b); if (!at.has(key)) { at.set(key, n); body.push(s.b); n += (s.b.length + 3) & ~3 } o.u16(s.pid, s.eid).u32(at.get(key)!) } for (const b of body) o.put(b).even(); return o.done()
  }

  // what its letters are called
  private readTitles() {
    const p = this.box.tables.get('post'); if (!p || (this.cff && !this.cff.two)) return; const v = viewOf(p), f = v.getUint32(0); if (f === 0x10000) this.titles = [...MAC]; if (f !== 0x20000) return; const n = v.getUint16(32), own: string[] = []; for (let o = 34 + n * 2; o < p.length;) { const k = p[o++]; own.push(String.fromCharCode(...p.subarray(o, o + k))); o += k }
    for (let i = 0; i < n; i++) { const k = v.getUint16(34 + i * 2); this.titles.push(k < 258 ? MAC[k] : own[k - 258] ?? '') }
  }
  private writeTitles(s: State, n: number): Bytes | null {
    const p = this.box.tables.get('post'); if (!p || !this.titles.length) return null; const o = new Out(), own: string[] = [], at = new Map<string, number>(); o.put(p.subarray(0, 32)).u16(n); viewOf(o.b).setUint32(0, 0x20000)
    for (let i = 0; i < n; i++) { const t = (s.glyphs.get(i) ?? (i < this.count ? { name: this.titles[i] ?? '' } : { name: '' })).name, k = MAC.indexOf(t); if (k >= 0) { o.u16(k); continue } if (!at.has(t)) { at.set(t, own.length); own.push(t) } o.u16(258 + at.get(t)!) } for (const t of own) { const b = new TextEncoder().encode(t).slice(0, 63); o.u8(b.length).put(b) } return o.done()
  }

  // letters
  glyph(i: number, s?: State): Glyph {
    const now = s?.glyphs.get(i); if (now) return now; const had = this.cache.get(i); if (had) return had; const codes = this.byGlyph.get(i) ?? [], name = (this.cff && !this.cff.two ? this.cff.name(i) : this.titles[i]) || titleOf(codes[0], i); let lines: Line[] = [], parts: Part[] = []
    try { if (this.cff) lines = this.cff.outline(i).lines; else { const p = this.pieces[i]; if (p && p.length >= 10) { if (viewOf(p).getInt16(0) < 0) parts = readParts(p).parts; else { const r = readRaw(p); this.raws.set(i, r.x.length); let a = 0; for (const e of r.ends) { const l: Line = []; for (; a <= e; a++) l.push({ x: r.x[a], y: r.y[a], k: r.on[a] ? 0 : 1 }); lines.push(l) } } } } } catch { lines = [] }
    const g: Glyph = { name, codes, wide: this.widths[i] ?? 0, lines, parts }; this.cache.set(i, g); return g
  }
  /** All there is to draw of a letter, with what it takes from others. */
  drawn(g: Glyph, s?: State, deep = 0): Line[] {
    if (!g.parts.length || deep > 6) return g.lines; const all: Line[] = [...g.lines]
    for (const p of g.parts) { const q = this.drawn(this.glyph(p.g, s), s, deep + 1); let m = p.m; if (p.flags & 0x800) m = [m[0], m[1], m[2], m[3], m[4] * Math.hypot(m[0], m[1]), m[5] * Math.hypot(m[2], m[3])]; if (p.meet) { const a = all.flat()[p.meet[0]], b = moved(q, [m[0], m[1], m[2], m[3], 0, 0]).flat()[p.meet[1]]; if (a && b) m = [m[0], m[1], m[2], m[3], a.x - b.x, a.y - b.y] } all.push(...moved(q, m)) } return all
  }
  size(s: State) { let n = this.count; for (const k of s.glyphs.keys()) if (k >= n) n = k + 1; return n }
  /** The letter for a character, as things are now. */
  find(code: number, s: State): number { for (const [i, g] of s.glyphs) if (g.codes.includes(code)) return i; const i = this.codes.get(code); return i === undefined || s.glyphs.has(i) ? -1 : i }

  // measures
  info(s?: State): Info {
    const t = (n: string) => { const b = this.box.tables.get(n); return b && viewOf(b) }, h = t('hhea')!, o = t('OS/2'), p = t('post'), head = t('head')!, sel = o?.getUint16(62) ?? 0, two = o && o.getUint16(0) > 1 && o.byteLength >= 90, tall = (c: string) => { const i = this.codes.get(c.codePointAt(0)!); return i === undefined ? 0 : Math.round(reach(this.drawn(this.glyph(i)))?.[3] ?? 0) }
    return { up: h.getInt16(4), down: h.getInt16(6), gap: h.getInt16(8), weight: o?.getUint16(4) ?? 400, stretch: o?.getUint16(6) ?? 5, italic: p ? p.getInt32(4) / 65536 : 0, caps: (two && o.getInt16(88)) || tall('H'), small: (two && o.getInt16(86)) || tall('x'), line: p?.getInt16(8) ?? 0, thick: p?.getInt16(10) ?? 0, embed: o?.getUint16(8) ?? 0, slanted: (sel & 1) === 1 || (head.getUint16(44) & 2) > 0, bold: (sel & 32) > 0 || (head.getUint16(44) & 1) > 0, fixed: (p?.getUint32(12) ?? 0) > 0, ...s?.info }
  }

  // the space between two letters
  /** Every table of pairs the writing of most languages goes through, in turn. */
  private lookups(): { own: number[]; first: Set<number>; v: DataView; b: Bytes; list: number } | null {
    const b = this.box.tables.get('GPOS'); if (!b || b.length < 10) return null; const v = viewOf(b), fl = v.getUint16(6), list = v.getUint16(8), own: number[] = [], first = new Set<number>(); if (!fl || !list) return null
    const lists: number[][] = []; for (let i = 0; i < v.getUint16(fl); i++) if (tagAt(b, fl + 2 + i * 6) === 'kern') { const f = fl + v.getUint16(fl + 6 + i * 6), l = Array.from({ length: v.getUint16(f + 2) }, (_, k) => v.getUint16(f + 4 + k * 2)).filter((k) => { const o = list + v.getUint16(list + 2 + k * 2); return (v.getUint16(o) === 9 ? v.getUint16(o + 4) && v.getUint16(o + v.getUint16(o + 6) + 2) : v.getUint16(o)) === 2 }).sort((x, y) => x - y); if (l.length) lists.push(l) }
    // What a pair gets is added up along a list, so one table of each list holds it and the others say nothing. Short lists choose first, as long ones often hold them.
    for (const l of lists.sort((x, y) => x.length - y.length)) { for (const k of l) if (!own.includes(k)) own.push(k); if (!l.some((k) => first.has(k))) first.add(l[0]) } own.sort((x, y) => x - y)
    return own.length ? { own, first, v, b, list } : null
  }
  private tables(v: DataView, o: number): number[] { return Array.from({ length: v.getUint16(o + 4) }, (_, i) => { const p = o + v.getUint16(o + 6 + i * 2); return v.getUint16(o) === 9 ? p + v.getUint32(p + 4) : p }) }
  private pair(l: number, r: number): number {
    const k = this.lookups(); if (!k) { this.kerns ??= this.plain(); return this.kerns.find((e) => e.l === l && e.r === r)?.v ?? 0 } const { v } = k, cover = (o: number, g: number) => { const n = v.getUint16(o + 2); if (v.getUint16(o) === 1) { let a = 0, z = n - 1; while (a <= z) { const m = (a + z) >> 1, x = v.getUint16(o + 4 + m * 2); if (x === g) return m; if (x < g) a = m + 1; else z = m - 1 } return -1 } for (let i = 0; i < n; i++) { const p = o + 4 + i * 6; if (g >= v.getUint16(p) && g <= v.getUint16(p + 2)) return v.getUint16(p + 4) + g - v.getUint16(p) } return -1 }
    const group = (o: number, g: number) => { if (v.getUint16(o) === 1) { const a = v.getUint16(o + 2); return g >= a && g < a + v.getUint16(o + 4) ? v.getUint16(o + 6 + (g - a) * 2) : 0 } for (let i = 0; i < v.getUint16(o + 2); i++) { const p = o + 4 + i * 6; if (g >= v.getUint16(p) && g <= v.getUint16(p + 2)) return v.getUint16(p + 4) } return 0 }, size = (f: number) => { let n = 0; for (let x = f & 255; x; x &= x - 1) n += 2; return n }, adv = (f: number, o: number) => (f & 4 ? v.getInt16(o + size(f & 3)) : 0)
    const from = (i: number): number => {
     for (const o of this.tables(v, k.list + v.getUint16(k.list + 2 + i * 2))) {
      const c = cover(o + v.getUint16(o + 2), l), f1 = v.getUint16(o + 4), f2 = v.getUint16(o + 6), one = size(f1), both = one + size(f2); if (c < 0) continue
      if (v.getUint16(o) === 1) { const p = o + v.getUint16(o + 10 + c * 2); for (let q = 0; q < v.getUint16(p); q++) { const e = p + 2 + q * (2 + both); if (v.getUint16(e) === r) return adv(f1, e + 2) } } else return adv(f1, o + 16 + (group(o + v.getUint16(o + 8), l) * v.getUint16(o + 14) + group(o + v.getUint16(o + 10), r)) * both)
     }
     return 0
    }
    for (const i of k.own) { const n = from(i); if (n) return n } return 0
  }
  /** The simple list of older fonts. */
  private plain(): { l: number; r: number; v: number }[] {
    const b = this.box.tables.get('kern'), out: { l: number; r: number; v: number }[] = []; if (!b || b.length < 8) return out; const v = viewOf(b), apple = v.getUint16(0) === 1; let o = apple ? 8 : 4
    for (let i = 0; i < (apple ? v.getUint32(4) : v.getUint16(2)) && o + 14 <= b.length; i++) { const len = apple ? v.getUint32(o) : v.getUint16(o + 2), cov = v.getUint16(o + 4), f = apple ? cov & 255 : cov >> 8, p = o + (apple ? 8 : 6); if (f === 0 && (apple ? !(cov & 0xe000) : (cov & 7) === 1)) { const n = v.getUint16(p); for (let q = 0; q < n && p + 14 + q * 6 <= b.length; q++) out.push({ l: v.getUint16(p + 8 + q * 6), r: v.getUint16(p + 10 + q * 6), v: v.getInt16(p + 12 + q * 6) }) } o += len || 1e9 } return out
  }
  space(l: number, r: number, s?: State): number { return s?.pairs.get(`${l},${r}`) ?? (l < this.count && r < this.count ? this.pair(l, r) : 0) }
  private writePairs(x: Box, pairs: Map<string, number>, s: State) {
    const sets = new Map<number, [number, number][]>(); for (const [k, v] of pairs) { const [l, r] = k.split(',').map(Number); sets.set(l, [...(sets.get(l) ?? []), [r, Math.round(v)]]) } const k = this.lookups()
    // The simple list is for programs, and for kinds of writing, that do not know the other. Where a font has both, both are told.
    if (!k || x.tables.has('kern')) {
      const all = new Map(this.plain().map((e) => [`${e.l},${e.r}`, e.v])); for (const [q, v] of pairs) if (v) all.set(q, Math.round(v)); else all.delete(q); const l = [...all].map(([q, v]) => [...q.split(',').map(Number), v]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 10900), n = l.length, near = 2 ** Math.floor(Math.log2(n || 1)), o = new Out()
      if (!n) x.tables.delete('kern'); else { o.u16(0, 1, 0, 14 + n * 6, 1, n, near * 6, Math.log2(near), (n - near) * 6); for (const e of l) o.u16(...e); x.tables.set('kern', o.done()) } if (!k) return
    }
    // One more table goes before the others, and the first one that knows a pair counts. All tables are reached by far addresses from a new list, so nothing else has to move.
    const { b, v, list } = k, own = (zero: boolean, had: Map<number, [number, number][]>) => {
      const all = new Map([...had].map(([l, r]) => [l, new Map(r)])); for (const [l, r] of sets) { const m = all.get(l) ?? new Map<number, number>(); for (const [g, n] of r) m.set(g, zero ? 0 : n); all.set(l, m) } const ls = [...all.keys()].sort((a, c) => a - c), right = ls.some((l) => rtl(this.glyph(l, s).codes[0] ?? 0)), o = new Out(), head = 10 + ls.length * 2; let at = head + 4 + ls.length * 2; o.u16(1, head, right ? 5 : 4, 0, ls.length); const size = right ? 6 : 4, room: number[][] = [[]]
      // A table reaches no further than 64 thousand bytes; more pairs go into the next one.
      let n = 0; for (const l of ls) { const w = 2 + all.get(l)!.size * size + 4; if (n + w > 60000) { room.push([]); n = 0 } n += w; room[room.length - 1].push(l) }
      return room.map((ls) => { const o = new Out(), head = 10 + ls.length * 2; at = head + 4 + ls.length * 2; o.u16(1, head, right ? 5 : 4, 0, ls.length); for (const l of ls) { o.u16(at); at += 2 + all.get(l)!.size * size } o.u16(1, ls.length, ...ls); for (const l of ls) { const r = [...all.get(l)!].sort((a, c) => a[0] - c[0]); o.u16(r.length); for (const [g, n] of r) if (right) o.u16(g, rtl(this.glyph(l, s).codes[0] ?? 0) ? n : 0, n); else o.u16(g, n) } return o.done() })
    }
    /** Pairs an earlier change of Vein's put there, known by the list they hang in. */
    const mine = (o: number): Map<number, [number, number][]> | null => { const f = v.getUint16(o + 4); if (v.getUint16(o) !== 1 || v.getUint16(o + 6) || (f !== 4 && f !== 5) || v.getUint16(o + 2) !== 10 + v.getUint16(o + 8) * 2) return null; const c = o + v.getUint16(o + 2), out = new Map<number, [number, number][]>(); if (v.getUint16(c) !== 1) return null; for (let i = 0; i < v.getUint16(o + 8); i++) { const p = o + v.getUint16(o + 10 + i * 2), w = f === 5 ? 6 : 4; out.set(v.getUint16(c + 4 + i * 2), Array.from({ length: v.getUint16(p) }, (_, q) => [v.getUint16(p + 2 + q * w), v.getInt16(p + w + q * w)] as [number, number])) } return out }
    const n = v.getUint16(list), ls = Array.from({ length: n }, (_, i) => { const o = list + v.getUint16(list + 2 + i * 2), flag = v.getUint16(o + 2), all = this.tables(v, o), kind = v.getUint16(o) === 9 && all.length ? v.getUint16(o + v.getUint16(o + 6) + 2) : v.getUint16(o), mark = flag & 16 ? v.getUint16(o + 6 + v.getUint16(o + 4) * 2) : null; let add: Bytes[] = []; if (k.own.includes(i)) { const had = all.length ? mine(all[0]) : null; if (had) all.shift(); add = own(!k.first.has(i), had ?? new Map()) } return { flag, kind, mark, all, add } })
    // The lists of languages and features stay as they are; how far each goes is where its last piece ends.
    const scripts = v.getUint16(4), feats = v.getUint16(6), pad = (k: number) => (k + 3) & ~3; let se = scripts + 2 + v.getUint16(scripts) * 6, fe = feats + 2 + v.getUint16(feats) * 6
    for (let i = 0; i < v.getUint16(scripts); i++) { const o = scripts + v.getUint16(scripts + 6 + i * 6), m = v.getUint16(o + 2), tongue = (q: number) => { se = Math.max(se, q + 6 + v.getUint16(q + 4) * 2) }; se = Math.max(se, o + 4 + m * 6); if (v.getUint16(o)) tongue(o + v.getUint16(o)); for (let j = 0; j < m; j++) tongue(o + v.getUint16(o + 8 + j * 6)) }
    for (let i = 0; i < v.getUint16(feats); i++) { const o = feats + v.getUint16(feats + 6 + i * 6), q = v.getUint16(o); fe = Math.max(fe, o + 4 + v.getUint16(o + 2) * 2, q ? Math.min(b.length, Math.max(o + q, feats + q) + 16) : 0) }
    const head = v.getUint16(2) ? 16 : 12, sc = b.subarray(scripts, se), ft = b.subarray(feats, fe)
    const size = ls.map((l) => 6 + (l.all.length + l.add.length) * 2 + (l.mark === null ? 0 : 2) + (l.all.length + l.add.length) * 8), at1 = head, at2 = at1 + pad(sc.length), at3 = at2 + pad(ft.length), body = pad(at3 + 2 + n * 2 + size.reduce((a, c) => a + c, 0)); if (at3 > 65535 || 2 + n * 2 + size.reduce((a, c) => a + c, 0) > 65535) throw new Error('This font has too many rules for its letters to add a pair.')
    const o = new Out(); o.u16(1, head === 16 ? 1 : 0, at1, at2, at3); if (head === 16) o.u32(v.getUint32(10) ? body + v.getUint32(10) : 0); o.even().put(sc).even().put(ft).even().u16(n); let p = 2 + n * 2; for (const z of size) { o.u16(p); p += z } let far = body + pad(b.length); const extra: Bytes[] = []
    for (const l of ls) { const m = l.all.length + l.add.length; let q = 6 + m * 2 + (l.mark === null ? 0 : 2); o.u16(m ? 9 : l.kind, l.flag, m); for (let i = 0; i < m; i++, q += 8) o.u16(q); if (l.mark !== null) o.u16(l.mark); for (const t of l.add) { o.u16(1, l.kind).u32(far - (o.n - 4)); far += pad(t.length); extra.push(t) } for (const t of l.all) o.u16(1, l.kind).u32(body + t - (o.n - 4)) }
    while (o.n < body) o.u8(0); o.put(b).even(); for (const t of extra) o.put(t).even(); x.tables.set('GPOS', o.done())
  }

  // writing
  /** The file with these changes in it. `lost` gets what could not stay. */
  async write(s: State, as: { wrap?: Wrap; press?: (b: Uint8Array) => Promise<Uint8Array>; lost?: Set<string> } = {}): Promise<Bytes> {
    const wrap = as.wrap ?? this.box.wrap, touched = s.glyphs.size || s.names.size || Object.keys(s.info).length || s.pairs.size; if (!touched && wrap === this.box.wrap) return this.file
    const x: Box = { ...this.box, wrap, tables: new Map(this.box.tables) }, t = (n: string) => x.tables.get(n), own = (n: string) => { const b = t(n); if (!b) return null; const c = b.slice(); x.tables.set(n, c); return viewOf(c) }, n = this.size(s), more = n - this.count, head = own('head')!
    if (!touched) return closeBox(x, as.press)
    if (x.tables.delete('DSIG')) as.lost?.add('signature'); head.setUint32(28, Math.floor((Date.now() / 1000 + 2082844800) / 2 ** 32)); head.setUint32(32, (Date.now() / 1000 + 2082844800) >>> 0)
    if (s.glyphs.size) {
      const list = [...s.glyphs].sort((a, b) => a[0] - b[0]), drew = (i: number, g: Glyph) => i >= this.count || g.lines !== this.glyph(i).lines || g.parts !== this.glyph(i).parts, wider = (i: number, g: Glyph) => i >= this.count || Math.round(g.wide) !== this.widths[i], codes = new Map(this.codes); let recode = false
      if (more) { const px = t('sbix'); if (px) throw new Error('New letters cannot go into a font with pictures for letters.') ; own('maxp')!.setUint16(4, n) }
      for (const [i, g] of list) { const had = i < this.count ? this.glyph(i).codes : []; if (had.length !== g.codes.length || had.some((c) => !g.codes.includes(c))) { recode = true; for (const c of had) if (codes.get(c) === i) codes.delete(c) } } if (recode) for (const [i, g] of list) for (const c of g.codes) codes.set(c, i)
      if (recode) { x.tables.set('cmap', this.writeCodes(codes)); const o = own('OS/2'), k = [...codes.keys()].sort((a, b) => a - b); if (o && k.length) { o.setUint16(64, Math.min(0xffff, k[0])); o.setUint16(66, Math.min(0xffff, k[k.length - 1])) } }
      const boxes = new Map<number, [number, number, number, number]>(), whole = ([a, b, c, d]: number[]): [number, number, number, number] => [Math.floor(a + 1e-6), Math.floor(b + 1e-6), Math.ceil(c - 1e-6), Math.ceil(d - 1e-6)]; let high = [0, 0, 0, 0]
      if (this.cff) {
        x.tables.set(this.cff.two ? 'CFF2' : 'CFF ', this.cff.write(new Map(list.map(([i, g]) => [i, { name: g.name, wide: Math.round(g.wide), ...(drew(i, g) ? { lines: this.drawn(g, s) } : {}) }]))))
        for (const [i, g] of list) if (drew(i, g)) { const r = reach(g.lines); if (r) boxes.set(i, whole(r)) }
      } else {
        const pieces = [...this.pieces]; while (pieces.length < n) pieces.push(new Uint8Array(0)); const still: number[] = []
        for (const [i, g] of list) {
          if (!drew(i, g)) continue; if (g.parts.length && !g.lines.length) { const r = reach(this.drawn(g, s)); const b = r ? whole(r) : [0, 0, 0, 0] as [number, number, number, number]; pieces[i] = writeParts(g.parts, b); boxes.set(i, b); const l = this.drawn(g, s); high = [high[0], high[1], Math.max(high[2], l.flat().length), Math.max(high[3], l.length)] }
          else { const r: Raw = { ends: [], on: [], x: [], y: [], code: new Uint8Array(0), over: this.pieces[i]?.length > 10 && viewOf(this.pieces[i]).getInt16(0) > 0 && readRaw(this.pieces[i]).over }; for (const l of this.drawn(g, s)) { const q = quadratic(l); if (q.length < 2) continue; for (const p of q) { r.on.push(p.k === 0); r.x.push(Math.round(p.x)); r.y.push(Math.round(p.y)) } r.ends.push(r.x.length - 1) } pieces[i] = writeRaw(r); if (r.ends.length) boxes.set(i, around(r)); high = [Math.max(high[0], r.x.length), Math.max(high[1], r.ends.length), high[2], high[3]]; if (!g.parts.length && r.x.length === this.raws.get(i)) still.push(i) }
          if (g.parts.length && g.parts.length === this.glyph(i).parts.length && i < this.count && !g.lines.length) still.push(i)
        }
        const r = locaOf(pieces); x.tables.set('glyf', r.glyf); x.tables.set('loca', r.loca); head.setInt16(50, r.long ? 1 : 0); const m = own('maxp')!; if (m.byteLength >= 32) { high.forEach((v, i) => m.setUint16(6 + i * 2, Math.max(v, m.getUint16(6 + i * 2)))); m.setUint16(28, Math.max(m.getUint16(28), ...list.map(([, g]) => g.parts.length))); if (list.some(([, g]) => g.parts.length)) m.setUint16(30, Math.max(1, m.getUint16(30))) }
        // A font that varies says how every point moves. Where points came or went, that no longer fits, and the letter stays as it is drawn.
        const v = t('gvar'); if (v && (more || list.some(([i, g]) => drew(i, g) && !still.includes(i)))) { if (list.some(([i, g]) => i < this.count && drew(i, g) && !still.includes(i))) as.lost?.add('variations of the letters whose points changed'); x.tables.set('gvar', variations(v, n, new Set(list.filter(([i, g]) => drew(i, g) && !still.includes(i)).map(([i]) => i)))) }
      }
      // How wide, and where the letter begins.
      const hh = own('hhea')!, k = hh.getUint16(34), old = viewOf(t('hmtx')!), w: number[] = [], l: number[] = []; for (let i = 0; i < n; i++) { const g = s.glyphs.get(i), was = i < this.count; w.push(g ? Math.max(0, Math.min(65535, Math.round(g.wide))) : this.widths[i]); l.push(g && drew(i, g) ? boxes.get(i)?.[0] ?? 0 : was ? (i < k ? old.getInt16(i * 4 + 2) : k * 4 + (i - k) * 2 + 2 <= old.byteLength ? old.getInt16(k * 4 + (i - k) * 2) : 0) : 0) }
      if (list.some(([i, g]) => drew(i, g) || wider(i, g))) { let m = n; while (m > 1 && w[m - 1] === w[m - 2]) m--; const o = new Out(); for (let i = 0; i < n; i++) if (i < m) o.u16(w[i], l[i]); else o.u16(l[i]); x.tables.set('hmtx', o.done()); hh.setUint16(34, m); hh.setUint16(10, w.reduce((a, b) => Math.max(a, b), 0)); for (const t of ['hdmx', 'LTSH', 'VDMX']) x.tables.delete(t) }
      for (const [i, b] of boxes) { for (const q of [0, 1]) head.setInt16(36 + q * 2, Math.min(head.getInt16(36 + q * 2), b[q])); for (const q of [2, 3]) head.setInt16(36 + q * 2, Math.max(head.getInt16(36 + q * 2), b[q])); hh.setInt16(12, Math.min(hh.getInt16(12), b[0])); hh.setInt16(14, Math.min(hh.getInt16(14), w[i] - b[2])); hh.setInt16(16, Math.max(hh.getInt16(16), b[2])) }
      if (more && t('vmtx')) x.tables.set('vmtx', new Out().put(t('vmtx')!).u16(...Array<number>(more).fill(0)).done())
      if (more || list.some(([i, g]) => i < this.count && g.name !== this.glyph(i).name)) { const p = this.writeTitles(s, n); if (p) x.tables.set('post', p) }
    }
    if (s.pairs.size) this.writePairs(x, s.pairs, s)
    if (s.names.size) { x.tables.set('name', this.writeNames(s.names)); const c = s.names.get(NAME.ps), f = s.names.get(NAME.full), m = s.names.get(NAME.family2) ?? s.names.get(NAME.family); if (this.cff && !this.cff.two && (c || f || m)) { const now = t('CFF ')!; x.tables.set('CFF ', new Cff(now).write(new Map(), { ps: c, full: f, family: m })) } }
    const q = s.info; if (Object.keys(q).length) {
      const h = own('hhea')!, o = own('OS/2'), p = own('post'), i16 = (v: DataView | null, at: number, n?: number) => { if (v && n !== undefined && at + 2 <= v.byteLength) v.setInt16(at, Math.round(n)) }, two = o && o.getUint16(0) > 1 && o.byteLength >= 90
      i16(h, 4, q.up); i16(h, 6, q.down); i16(h, 8, q.gap); if (o && o.byteLength >= 78) { i16(o, 68, q.up); i16(o, 70, q.down); i16(o, 72, q.gap); if (q.up !== undefined) o.setUint16(74, Math.max(0, Math.round(q.up))); if (q.down !== undefined) o.setUint16(76, Math.max(0, Math.round(-q.down))) }
      if (o) { if (q.weight !== undefined) o.setUint16(4, Math.max(1, Math.min(1000, Math.round(q.weight)))); if (q.stretch !== undefined) o.setUint16(6, Math.max(1, Math.min(9, Math.round(q.stretch)))); if (q.embed !== undefined) o.setUint16(8, q.embed); if (two) { i16(o, 88, q.caps); i16(o, 86, q.small) } }
      if (p) { if (q.italic !== undefined) p.setInt32(4, Math.round(q.italic * 65536)); i16(p, 8, q.line); i16(p, 10, q.thick); if (q.fixed !== undefined) p.setUint32(12, q.fixed ? 1 : 0) }
      if (q.italic !== undefined) { const up = q.italic ? Math.round(1000) : 1; h.setInt16(18, up); h.setInt16(20, q.italic ? Math.round(-Math.tan((q.italic * Math.PI) / 180) * 1000) : 0) }
      if (q.slanted !== undefined || q.bold !== undefined) { const a = this.info(s); head.setUint16(44, (head.getUint16(44) & ~3) | (a.bold ? 1 : 0) | (a.slanted ? 2 : 0)); if (o) { let f = o.getUint16(62) & ~0x61; if (a.slanted) f |= 1; if (a.bold) f |= 32; if (!a.slanted && !a.bold) f |= 64; o.setUint16(62, f) } }
    }
    return closeBox(x, as.press)
  }
}
const rtl = (c: number) => (c >= 0x590 && c < 0x900) || (c >= 0xfb1d && c < 0xfe00) || (c >= 0xfe70 && c < 0xff00)
function variations(b: Bytes, n: number, gone: Set<number>): Bytes {
  const v = viewOf(b), axes = v.getUint16(4), shared = v.getUint16(6), so = v.getUint32(8), had = v.getUint16(12), long = v.getUint16(14) & 1, at = v.getUint32(16), off = (i: number) => (long ? v.getUint32(20 + i * 4) : v.getUint16(20 + i * 2) * 2), o = new Out(), data: Uint8Array[] = [], first = 20 + (n + 1) * 4, tuples = b.subarray(so, so + shared * axes * 2); let p = 0
  o.u16(1, 0, axes, shared).u32(first).u16(n, 1).u32(first + tuples.length); for (let i = 0; i <= n; i++) { o.u32(p); if (i < n) { const d = i < had && !gone.has(i) ? b.subarray(at + off(i), at + off(i + 1)) : b.subarray(0, 0); data.push(d); p += d.length } } o.put(tuples); for (const d of data) o.put(d); return o.done()
}
/** What a letter without a name is called. */
export const titleOf = (code: number | undefined, i: number): string => { if (code === undefined) return 'glyph' + String(i).padStart(5, '0'); const k = MAC_AT.get(code); if (k) return k; const c = code.toString(16).toUpperCase(); return code > 0xffff ? 'u' + c : 'uni' + c.padStart(4, '0') }
const MAC = '.notdef .null nonmarkingreturn space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore grave a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde Adieresis Aring Ccedilla Eacute Ntilde Odieresis Udieresis aacute agrave acircumflex adieresis atilde aring ccedilla eacute egrave ecircumflex edieresis iacute igrave icircumflex idieresis ntilde oacute ograve ocircumflex odieresis otilde uacute ugrave ucircumflex udieresis dagger degree cent sterling section bullet paragraph germandbls registered copyright trademark acute dieresis notequal AE Oslash infinity plusminus lessequal greaterequal yen mu partialdiff summation product pi integral ordfeminine ordmasculine Omega ae oslash questiondown exclamdown logicalnot radical florin approxequal Delta guillemotleft guillemotright ellipsis nonbreakingspace Agrave Atilde Otilde OE oe endash emdash quotedblleft quotedblright quoteleft quoteright divide lozenge ydieresis Ydieresis fraction currency guilsinglleft guilsinglright fi fl daggerdbl periodcentered quotesinglbase quotedblbase perthousand Acircumflex Ecircumflex Aacute Edieresis Egrave Iacute Icircumflex Idieresis Igrave Oacute Ocircumflex apple Ograve Uacute Ucircumflex Ugrave dotlessi circumflex tilde macron breve dotaccent ring cedilla hungarumlaut ogonek caron Lslash lslash Scaron scaron Zcaron zcaron brokenbar Eth eth Yacute yacute Thorn thorn minus multiply onesuperior twosuperior threesuperior onehalf onequarter threequarters franc Gbreve gbreve Idotaccent Scedilla scedilla Cacute cacute Ccaron ccaron dcroat'.split(' ')
/** The same names by character: the list stands in the order of the old Mac's letters. */
const MAC_AT = new Map<number, string>([...MAC.slice(3, 98).map((n, i) => [32 + i, n] as [number, string]), ...MAC.slice(98, 226).map((n, i) => [LATIN.codePointAt(128 + i)!, n] as [number, string]).filter(([c]) => c !== 160 && c < 0xf000)])
