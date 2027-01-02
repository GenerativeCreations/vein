/** A Visio drawing (.vsdx): its pages, shapes and the masters they come from, with cells that stand for each other. Every change is a small step in the file's own XML, so what nobody touched is written back as it came. */
import { Package, kid, kids, mime, NS } from './ooxml'
import { calc, parse, type Val, type World } from './visiocalc'
import type { Bytes } from './kit'

export const V = 'http://schemas.microsoft.com/office/visio/2012/main'
const A = (e: Element | null | undefined, n: string) => e?.getAttribute(n) ?? ''
/** Moves and turns: x' = a*x + c*y + e, y' = b*x + d*y + f. Visio's own way round, with y going up. */
export type Mat = [number, number, number, number, number, number]
export const mul = (p: Mat, q: Mat): Mat => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]]
export const inv = (m: Mat): Mat => { const d = m[0] * m[3] - m[1] * m[2] || 1; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d] }
export const on = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

interface Own { cells: Map<string, Element>; rows: Map<string, Element>; secs: Map<string, Element> }
const NONE: Own = { cells: new Map(), rows: new Map(), secs: new Map() }
/** A piece of text with its rows for letters and lines. `f`: a field, such as the page's number. */
export interface Run { t: string; c: number; p: number; f?: number }
export interface Page { el: Element; id: string; path: string; doc: XMLDocument; sheet: Element | null; master: boolean }

/** Cells that depend on the size of the shape they are in, also where the shape itself does not say them. */
const LIVE = /^(Geometry|Connection|Control|Scratch|User|PinX|PinY|LocPin|Txt|Width|Height|Angle|Begin[XY]|End[XY]|Img)/
const LINE = /^(Line|Rounding$|BeginArrow|EndArrow|CompoundType)/, FILL = /^(Fill|Shdw|ShapeShdw)/, TEXT = /^(Character|Paragraph|VerticalAlign|TextBkgnd|TextDirection|DefaultTabStop|(Left|Right|Top|Bottom)Margin)/
const numeric = (v: string | undefined): Val | undefined => (v === undefined ? undefined : v !== '' && Number.isFinite(Number(v)) ? Number(v) : v)
/** The name a formula has for a cell, as the way to it in the file. */
function keyOf(c: string): string {
  let m = /^Geometry(\d+)\.(No\w+|Path)$/.exec(c); if (m) return `Geometry.${+m[1] - 1}..${m[2]}`; m = /^Geometry(\d+)\.([A-Z])(\d+)$/.exec(c); if (m) return `Geometry.${+m[1] - 1}.${m[3]}.${m[2]}`
  m = /^(Controls|Connections|Scratch)\.([A-Z]|XDyn|YDyn|XCon|YCon|CanGlue|DirX|DirY|Type)(\d+)$/.exec(c); if (m) return `${m[1] === 'Scratch' ? 'Scratch' : m[1].slice(0, -1)}.${+m[3] - 1}.${m[2]}`
  m = /^(Controls|Connections)\.(\w+?)(?:\.(\w+))?$/.exec(c); if (m) { const r = /^Row_(\d+)$/.exec(m[2]); return `${m[1].slice(0, -1)}.${r ? +r[1] - 1 : m[2]}.${m[3] ?? 'X'}` }
  m = /^(User|Prop)\.(\w+)(?:\.(\w+))?$/.exec(c); if (m) return `${m[1] === 'Prop' ? 'Property' : 'User'}.${m[2]}.${m[3] ?? 'Value'}`; m = /^(Char|Para)\.(\w+)(?:\[(\d+)\])?$/.exec(c); return m ? `${m[1] === 'Char' ? 'Character' : 'Paragraph'}.${m[3] ? +m[3] - 1 : 0}.${m[2]}` : c
}

export class Shape {
  constructor(readonly file: Visio, readonly page: Page, readonly el: Element, readonly parent: Shape | null, /** A part of a master the file does not write out for this shape. */ readonly ghost: Shape | null = null) {}
  get id(): string { return this.ghost ? `${this.parent!.id}/${A(this.el, 'ID')}` : A(this.el, 'ID') }
  get own(): Own { return this.ghost ? NONE : this.file.ownOf(this.el) }
  private above: Shape | null | undefined
  /** What it is like, where it does not say itself. */
  get up(): Shape | null {
    if (this.above !== undefined) return this.above; if (this.ghost) return (this.above = this.ghost)
    const m = A(this.el, 'Master'); if (m) { const s = this.file.master(m); return (this.above = s && s.el !== this.el ? this.file.tops(s)[0] ?? null : null) }
    const q = A(this.el, 'MasterShape'); if (!q) return (this.above = null); let r = this.parent; while (r && !A(r.el, 'Master')) r = r.parent; const s = r && this.file.master(A(r.el, 'Master')); return (this.above = (s && this.file.all(s).find((x) => A(x.el, 'ID') === q)) || null)
  }
  attr(n: string): string { return (this.ghost ? '' : A(this.el, n)) || this.up?.attr(n) || '' }
  get type(): string { return this.attr('Type') || 'Shape' }
  get name(): string { return this.attr('Name') || this.attr('NameU') || this.masterName || (this.one ? 'Line' : this.type === 'Group' ? 'Group' : this.type === 'Foreign' ? 'Picture' : 'Shape') }
  get masterName(): string { const m = this.attr('Master'), s = m && this.file.master(m); return s ? A(s.el, 'NameU') || A(s.el, 'Name') : '' }
  get kids(): Shape[] { const g = this.ghost ? null : kid(this.el, 'Shapes'); if (g) return kids(g).filter((e) => e.localName === 'Shape').map((e) => this.file.shape(this.page, e, this)); return (this.up?.kids ?? []).map((k) => this.file.ghost(this, k)) }
  deep(): Shape[] { return this.kids.flatMap((k) => [k, ...k.deep()]) }
  has(key: string): boolean { return this.own.cells.has(key) || !!this.up?.has(key) }
  /** What stands in a cell, here or where this shape comes from. */
  v(key: string): string | undefined {
    const c = this.own.cells.get(key)?.getAttribute('V'); if (c !== undefined && c !== null) return c
    if (this.up) { if (LIVE.test(key)) { const f = this.formula(key); if (f) { const r = this.file.worth(this, key); if (r !== undefined && typeof r !== 'object') return String(r) } } const u = this.up.v(key); if (u !== undefined) return u }
    return this.file.styled(this, key)
  }
  n(key: string, d = 0): number { const v = this.v(key); if (v === undefined || v === '') return d; const n = Number(v); return Number.isFinite(n) ? n : d }
  formula(key: string): { f: string; at: Shape } | null { const c = this.own.cells.get(key); if (c) { const f = c.getAttribute('F'); if (f !== 'Inh') return f && f !== 'No Formula' ? { f, at: this } : null } return this.up?.formula(key) ?? null }
  /** The rows of a section, in their order, without those taken away. */
  rows(sec: string): { id: string; type: string }[] {
    const all = new Map<string, string>(), gone = new Set<string>(), go = (s: Shape | null) => { if (!s) return; go(s.up); for (const [k, r] of s.own.rows) { const i = k.lastIndexOf('.'); if (k.slice(0, i) !== sec) continue; const id = k.slice(i + 1); if (A(r, 'Del') === '1') { gone.add(id); all.delete(id) } else { gone.delete(id); all.set(id, A(r, 'T') || all.get(id) || '') } } if (A(s.own.secs.get(sec), 'Del') === '1') all.clear() }
    go(this); const l = [...all].map(([id, type]) => ({ id, type })); return l.every((r) => /^\d+$/.test(r.id)) ? l.sort((a, b) => +a.id - +b.id) : l
  }
  /** The outlines it has, by number. */
  geos(): string[] { const all = new Set<string>(), go = (s: Shape | null) => { if (!s) return; go(s.up); for (const [k, e] of s.own.secs) if (k.startsWith('Geometry.')) { if (A(e, 'Del') === '1') all.delete(k.slice(9)); else all.add(k.slice(9)) } }; go(this); return [...all].sort((a, b) => +a - +b) }
  get w() { return this.n('Width') } get h() { return this.n('Height') }
  /** From its own inches to those of what it is in. */
  mat(): Mat { const w = this.w, h = this.h, a = this.n('Angle'), fx = this.n('FlipX') ? -1 : 1, fy = this.n('FlipY') ? -1 : 1, c = Math.cos(a), s = Math.sin(a); return mul([c * fx, s * fx, -s * fy, c * fy, this.n('PinX'), this.n('PinY')], [1, 0, 0, 1, -this.n('LocPinX', w / 2), -this.n('LocPinY', h / 2)]) }
  /** From its own inches to those of the page. */
  place(): Mat { const m = this.mat(); return this.parent ? mul(this.parent.place(), m) : m }
  /** A line with two ends, such as a connector. */
  get one(): boolean { return this.has('BeginX') && this.has('EndX') }
  get layers(): string[] { return (this.v('LayerMember') ?? '').split(';').filter(Boolean) }
  textEl(): Element | null { return (this.ghost ? null : kid(this.el, 'Text')) ?? this.up?.textEl() ?? null }
  runs(): Run[] {
    const t = this.textEl(), out: Run[] = []; if (!t) return out; let c = 0, p = 0; for (const q of t.childNodes) { if (q.nodeType === 1) { const e = q as Element, i = Number(A(e, 'IX')) || 0; if (e.localName === 'cp') c = i; else if (e.localName === 'pp') p = i; else if (e.localName === 'fld') out.push({ t: e.textContent ?? '', c, p, f: i }) } else if (q.nodeType === 3 || q.nodeType === 4) { const s = (q.textContent ?? '').replace(/\r\n?/g, '\n').replace(/[\u2028\u000b]/g, '\n'); if (s) out.push({ t: s, c, p }) } }
    const z = out[out.length - 1]; if (z && z.f === undefined && z.t.endsWith('\n')) { z.t = z.t.slice(0, -1); if (!z.t) out.pop() } return out
  }
  get text(): string { return this.runs().map((r) => r.t).join('') }
}

/** One change, to be taken back and done again. */
interface Step { undo(): void; redo(): void }
export interface Deed { steps: Step[]; key: string; page: string; then?: unknown }

export class Visio {
  z: Package; private docs = new Map<string, XMLDocument>(); private touched = new Set<string>(); docPath: string; pagesPath = ''; private owns = new WeakMap<Element, Own>(); private shapes = new WeakMap<Element, Shape>(); private ghosts = new WeakMap<Shape, Map<Element, Shape>>()
  private sheets = new WeakMap<Element, Page>(); private styles = new Map<string, Element>(); private masterEls = new Map<string, Element>(); mastersPath = ''; fonts = new Map<string, string>(); colors: string[] = [...INDEX]; private deed: Deed | null = null
  constructor(readonly file: Uint8Array) {
    this.z = new Package(file); const main = [...this.z.rels('').values()].find((r) => r.type === 'document')?.target ?? '', p = this.z.has(main) ? main : this.z.order.find((q) => /visio\/document\.xml$/i.test(q)); if (!p) throw new Error('This is not a Visio drawing, or it is damaged.'); this.docPath = p
    for (const r of this.z.rels(p).values()) if (r.type === 'pages') this.pagesPath = r.target; else if (r.type === 'masters') this.mastersPath = r.target; if (!this.z.has(this.pagesPath)) this.pagesPath = this.z.order.find((q) => /visio\/pages\/pages\.xml$/i.test(q)) ?? ''; if (!this.pagesPath) throw new Error('This is not a Visio drawing, or it is damaged.')
    const d = this.doc(p)?.documentElement; for (const s of kids(kid(d, 'StyleSheets'))) this.styles.set(A(s, 'ID'), s); for (const c of kids(kid(d, 'Colors'))) if (A(c, 'RGB')) this.colors[Number(A(c, 'IX'))] = A(c, 'RGB'); kids(kid(d, 'FaceNames')).forEach((f, i) => this.fonts.set(A(f, 'ID') || String(i), A(f, 'NameU') || A(f, 'Name')))
    this.readMasters(); if (!this.pages().length) throw new Error('This drawing has no pages.')
    // Two shapes of one number, in a damaged file: the later one gets a new number before anything is asked of it.
    for (const q of this.pages()) { const had = new Set<string>(); for (const e of q.doc.getElementsByTagNameNS(V, 'Shape')) { const i = A(e, 'ID'); if (/^\d+$/.test(i) && !had.has(i)) had.add(i); else { let n = this.nextId(q); while (had.has(String(n))) n++; e.setAttribute('ID', String(n)); had.add(String(n)) } } }
  }
  private readMasters() { this.masterEls.clear(); if (this.mastersPath && this.z.has(this.mastersPath)) for (const m of kids(this.doc(this.mastersPath)?.documentElement)) this.masterEls.set(A(m, 'ID'), m) }
  doc(p: string): XMLDocument | null { const d = this.docs.get(p); if (d) return d; const n = this.z.xml(p); if (n) this.docs.set(p, n); return n }
  private sheetOf(el: Element, list: string, master: boolean): Page | null { const s = this.sheets.get(el); if (s) return s; const r = kid(el, 'Rel'), id = r?.getAttribute('r:id') ?? r?.getAttributeNS(NS.r, 'id') ?? '', path = this.z.rels(list).get(id)?.target ?? ''; let doc: XMLDocument | null = null; try { doc = path ? this.doc(path) : null } catch { /* said below */ } if (!doc) return null; const p: Page = { el, id: A(el, 'ID'), path, doc, get sheet() { return kid(el, 'PageSheet') }, master }; this.sheets.set(el, p); return p }
  pages(): Page[] { return kids(this.doc(this.pagesPath)?.documentElement).filter((e) => e.localName === 'Page').map((e) => this.sheetOf(e, this.pagesPath, false)).filter((p): p is Page => !!p) }
  masters(): Page[] { return [...this.masterEls.values()].map((e) => this.sheetOf(e, this.mastersPath, true)).filter((p): p is Page => !!p) }
  master(id: string): Page | null { const e = this.masterEls.get(id); return e ? this.sheetOf(e, this.mastersPath, true) : null }
  tops(p: Page): Shape[] { return kids(kid(p.doc.documentElement, 'Shapes')).filter((e) => e.localName === 'Shape').map((e) => this.shape(p, e, null)) }
  all(p: Page): Shape[] { return this.tops(p).flatMap((s) => [s, ...s.deep()]) }
  find(p: Page, id: string): Shape | null { const i = id.indexOf('/'), at = i < 0 ? id : id.slice(0, i); for (const e of p.doc.getElementsByTagNameNS('*', 'Shape')) if (A(e, 'ID') === at) { const s = this.shapeOf(p, e); return i < 0 ? s : s.deep().find((k) => k.id === id) ?? null } return null }
  shape(p: Page, el: Element, parent: Shape | null): Shape { let s = this.shapes.get(el); if (!s || s.parent !== parent) this.shapes.set(el, (s = new Shape(this, p, el, parent))); return s }
  shapeOf(p: Page, el: Element): Shape { const g = el.parentElement?.parentElement; return this.shape(p, el, g && g.localName === 'Shape' ? this.shapeOf(p, g) : null) }
  ghost(parent: Shape, k: Shape): Shape { let m = this.ghosts.get(parent); if (!m) this.ghosts.set(parent, (m = new Map())); let g = m.get(k.el); if (!g) m.set(k.el, (g = new Shape(this, parent.page, k.el, parent, k))); return g }
  ownOf(el: Element): Own {
    const o = this.owns.get(el); if (o) return o; const n: Own = { cells: new Map(), rows: new Map(), secs: new Map() }; let geo = 0
    for (const c of el.children) { if (c.localName === 'Cell') n.cells.set(A(c, 'N'), c); else if (c.localName === 'Section') { const N = A(c, 'N'), s = N === 'Geometry' ? `Geometry.${A(c, 'IX') || geo++}` : N; n.secs.set(s, c); for (const r of c.children) if (r.localName === 'Cell') n.cells.set(`${s}..${A(r, 'N')}`, r); else if (r.localName === 'Row') { const id = `${s}.${A(r, 'N') || A(r, 'IX')}`; n.rows.set(id, r); for (const q of r.children) n.cells.set(`${id}.${A(q, 'N')}`, q) } } }
    this.owns.set(el, n); return n
  }
  pv(p: Page, key: string): string | undefined { const s = p.sheet; return s ? this.ownOf(s).cells.get(key)?.getAttribute('V') ?? undefined : undefined }
  pn(p: Page, key: string, d = 0): number { const v = Number(this.pv(p, key) ?? NaN); return Number.isFinite(v) ? v : d }
  size(p: Page): [number, number] { const k = this.scale(p), of = (n: string, d: number) => { const v = this.pn(p, n); return v > 0 ? Math.min(500 * k, Math.max(0.1 * k, v)) : d * k }; return [of('PageWidth', 8.5), of('PageHeight', 11)] }
  /** How many inches of the drawing one inch of paper is. Letters and lines are measured on paper, all else in the drawing. */
  scale(p: Page): number { const a = this.pn(p, 'DrawingScale'), b = this.pn(p, 'PageScale'); return a > 0 && b > 0 ? Math.min(1e5, Math.max(1e-5, a / b)) : 1 }
  nameOf(p: Page): string { return A(p.el, 'Name') || A(p.el, 'NameU') || 'Page' }
  behind(p: Page): boolean { return A(p.el, 'Background') === '1' }
  styled(s: Shape, key: string): string | undefined {
    const what = LINE.test(key) ? 'LineStyle' : FILL.test(key) ? 'FillStyle' : TEXT.test(key) ? 'TextStyle' : ''; if (!what) return undefined; const k = key.replace(/^(Character|Paragraph)\.\d+\./, '$1.0.'); let id = s.attr(what)
    for (let i = 0; i < 20 && id; i++) { const e = this.styles.get(id); if (!e) return undefined; const v = this.ownOf(e).cells.get(k)?.getAttribute('V'); if (v !== undefined && v !== null) return v; const up = A(e, what); if (up === id) return undefined; id = up } return undefined
  }
  styleId(name: RegExp, d: string): string { for (const [id, s] of this.styles) if (name.test(A(s, 'NameU') || A(s, 'Name'))) return id; return this.styles.has(d) ? d : this.styles.keys().next().value ?? '0' }

  // ---- formulas
  /** While a change is being worked out: what cells are worth now, and those whose formula says something else than the file does. */
  private memo: Map<Shape, Map<string, Val | undefined>> | null = null; private odd = new Map<Shape, Set<string>>(); private judging = false; private going = new Set<string>()
  /** What a cell is worth by its formula. Where the formula cannot be worked out, what the file says. */
  worth(s: Shape, key: string): Val | undefined {
    const raw = () => { const c = s.own.cells.get(key)?.getAttribute('V'); return numeric(c ?? s.up?.v(key) ?? this.styled(s, key)) }, had = this.memo?.get(s); if (had?.has(key)) return had.get(key)
    const f = this.odd.get(s)?.has(key) ? null : s.formula(key); let r: Val | undefined; const mark = s.id + '|' + key + '|' + s.page.path; if (f && !this.going.has(mark) && this.going.size < 200) { const t = parse(f.f); if (t) { this.going.add(mark); try { r = calc(t, this.world(s, f.at)) } finally { this.going.delete(mark) } } if (typeof r === 'object') r = /Y\d*$/.test(key) ? r.y : r.x }
    const was = raw(); if (r === undefined || r === 'Themed') r = was; else if (this.judging && s.own.cells.get(key)?.hasAttribute('V') && !alike(r, was)) { let o = this.odd.get(s); if (!o) this.odd.set(s, (o = new Set())); o.add(key); r = was }
    if (this.memo) { const m = this.memo.get(s) ?? new Map<string, Val | undefined>(); m.set(key, r); this.memo.set(s, m) } return r
  }
  /** The shape a formula means by `Sheet.5`. In a master's formula that is the number there, and here the part that comes from it. */
  private named(s: Shape, at: Shape, n: string): Shape | null {
    if (at === s || (at.page === s.page && !s.ghost)) return this.byId(s.page, n); let deep = 0, q: Shape | null = s; while (q && q !== at) { q = q.up; deep++ } let root: Shape | null = s; while (root && root.parent && !A(root.el, 'Master')) root = root.parent; if (!root) return null
    const like = (x: Shape) => { let y: Shape | null = x; for (let i = 0; y && i < deep; i++) y = y.up; return !!y && A(y.el, 'ID') === n }; return [root, ...root.deep()].find(like) ?? null
  }
  private ids = new WeakMap<Page, Map<string, Shape>>()
  private byId(p: Page, n: string): Shape | null { let m = this.ids.get(p); if (!m) { m = new Map(); for (const e of p.doc.getElementsByTagNameNS('*', 'Shape')) m.set(A(e, 'ID'), this.shapeOf(p, e)); this.ids.set(p, m) } return m.get(n) ?? null }
  private world(s: Shape, at: Shape): World {
    const who = (sheet: string) => { if (!sheet) return s; const m = /^Sheet\.(\d+)$/.exec(sheet); return m ? this.named(s, at, m[1]) : null }
    const spot = (p: { x: number; y: number; of?: unknown }): [number, number] | undefined => { const q = who(String(p.of ?? '')); return q ? on(q.place(), p.x, p.y) : undefined }
    return {
      ref: (sheet, cell) => { const k = keyOf(cell); if (sheet === 'ThePage') return numeric(this.pv(s.page, k)); const q = who(sheet); return q ? this.worth(q, k) : undefined },
      call: (f, a) => {
        const p = a[0]; if ((f === 'PAR' || f === 'LOC') && typeof p === 'object') { const g = spot(p); if (!g) return undefined; const m = f === 'LOC' ? s.place() : s.parent ? s.parent.place() : ([1, 0, 0, 1, 0, 0] as Mat), [x, y] = on(inv(m), ...g); return { x, y } }
        if (f === 'SHAPETEXT') return s.text; if (f === 'SHEETREF') return 0; return undefined
      },
    }
  }
  private byFormula = new WeakMap<Page, Map<string, Set<Shape>>>()
  /** The shapes whose formulas look at a shape. */
  watchers(p: Page, id: string): Set<Shape> {
    let m = this.byFormula.get(p); if (!m) { m = new Map(); for (const e of p.doc.getElementsByTagNameNS('*', 'Cell')) { const f = e.getAttribute('F'); if (!f || !f.includes('Sheet.')) continue; let q: Element | null = e.parentElement; while (q && q.localName !== 'Shape') q = q.parentElement; if (!q) continue; const s = this.shapeOf(p, q); for (const x of f.matchAll(/Sheet\.(\d+)!/g)) { const l = m.get(x[1]) ?? new Set<Shape>(); l.add(s); m.set(x[1], l) } } this.byFormula.set(p, m) } return m.get(id) ?? new Set()
  }
  private keys(s: Shape): string[] { const out = new Set<string>(), go = (q: Shape | null) => { if (!q) return; for (const [k, c] of q.own.cells) { const f = c.getAttribute('F'); if (f && f !== 'Inh' && f !== 'No Formula' && !/^(Event|Actions|TheText|TheData|Relationships)/.test(k)) out.add(k) } go(q.up) }; go(s); return [...out] }
  /** Makes a change, and then everything that follows from it by the formulas in the file. */
  settle(p: Page, about: Shape[], change: () => void) {
    const scope = new Set<Shape>(), add = (s: Shape, far: number) => { if (scope.has(s)) return; scope.add(s); for (const k of s.kids) add(k, far); if (far < 3 && !s.ghost) for (const w of this.watchers(p, s.id)) add(w, far + 1) }; for (const s of about) { add(s, 0) }
    const list = [...scope].map((s) => [s, this.keys(s)] as const), was = new Map<Shape, Map<string, Val | undefined>>(); this.odd = new Map(); this.memo = new Map(); this.judging = true
    try { for (const [s, ks] of list) { const m = new Map<string, Val | undefined>(); for (const k of ks) m.set(k, this.worth(s, k)); was.set(s, m) } this.judging = false; this.memo = null; const odd = this.odd; this.odd = new Map(); change(); this.odd = odd; this.memo = new Map(); const todo: [Shape, string, Val][] = []
      for (const [s, ks] of list) for (const k of ks) { if (!s.ghost && !s.el.isConnected) continue; const a = was.get(s)!.get(k), b = this.worth(s, k); if (b !== undefined && typeof b !== 'object' && !alike(a, b, 1e-9) && !odd.get(s)?.has(k)) todo.push([s, k, b]) }
      this.memo = null; for (const [s, k, v] of todo) if (!s.ghost) this.follow(s, k, String(v))
    } finally { this.memo = null; this.judging = false; this.odd = new Map() }
  }

  // ---- changing
  /** Everything between is one step back. Steps with the same key and nothing between become one. */
  do(key: string, page: string, f: () => void): Deed | null { const own = !this.deed; if (own) this.deed = { steps: [], key, page }; const d = this.deed!; try { f() } catch (e) { if (own) { this.deed = null; for (const s of d.steps.reverse()) s.undo() } throw e } if (!own) return null; this.deed = null; return d.steps.length ? d : null }
  private step(s: Step) { s.redo(); this.deed?.steps.push(s) }
  /** What looks different since this was last asked: shapes that lie on the page itself, or all. */
  private fresh = new Set<Element>(); private whole = false
  changed(): Set<Element> | null { const l = this.whole ? null : this.fresh; this.fresh = new Set(); this.whole = false; return l }
  private stir(e: Element | null, doc: Document) {
    let t: Element | null = null; for (let x = e; x; x = x.parentElement) if (x.localName === 'Shape') t = x; if (t) this.fresh.add(t); else if (!e || !/^Connect/.test(e.localName)) this.whole = true
    let q = e; while (q && q.localName !== 'Shape' && q.localName !== 'PageSheet' && q.localName !== 'StyleSheet') q = q.parentElement; if (q) this.owns.delete(q); for (const [p, d] of this.docs) if (d === doc) this.touched.add(p)
  }
  private stale(doc: Document) { for (const p of this.pages()) if (p.doc === doc) { this.byFormula.delete(p); this.ids.delete(p) } }
  attr(e: Element, n: string, v: string | null) { const was = e.getAttribute(n); if (was === v) return; const put = (x: string | null) => { if (x === null) e.removeAttribute(n); else e.setAttribute(n, x); this.stir(e, e.ownerDocument); if (n === 'F' || n === 'ID') this.stale(e.ownerDocument) }; this.step({ redo: () => put(v), undo: () => put(was) }) }
  insert(into: Element, e: Element, before: Node | null = null) { const d = into.ownerDocument; this.step({ redo: () => { into.insertBefore(e, before); this.came(into, e); this.stale(d) }, undo: () => { e.remove(); this.came(into, e); this.stale(d) } }) }
  cut(e: Element) { const into = e.parentElement!, after = e.nextSibling, d = e.ownerDocument; this.step({ redo: () => { e.remove(); this.came(into, e); this.stale(d) }, undo: () => { into.insertBefore(e, after); this.came(into, e); this.stale(d) } }) }
  /** A shape that is new on its page, gone or in another place leaves the others as they are. */
  private came(into: Element, e: Element) { const d = into.ownerDocument, root = d.documentElement; if (e.localName === 'Shape' && into.parentElement === root && root.localName === 'PageContents') { this.stir(e, d); this.fresh.add(e) } else this.stir(into, d) }
  /** A change of the parts of the file: a new page, a picture. */
  parts(f: (z: Package) => void) { const files = { ...this.z.files }, order = [...this.z.order]; f(this.z); const f2 = { ...this.z.files }, o2 = [...this.z.order]; this.deed?.steps.push({ undo: () => { this.z.files = { ...files }; this.z.order = [...order] }, redo: () => { this.z.files = { ...f2 }; this.z.order = [...o2] } }) }
  make(d: Document, n: string, a: Record<string, string> = {}, ...k: Node[]): Element { const e = d.createElementNS(V, n); for (const [q, v] of Object.entries(a)) e.setAttribute(q, v); e.append(...k); return e }
  /** Where a new child of a shape belongs. */
  private spot(e: Element, n: string): Node | null { const order = ['Cell', 'Trigger', 'Section', 'Text', 'Data1', 'Data2', 'Data3', 'ForeignData', 'Shapes'], i = order.indexOf(n); for (const k of e.children) if (order.indexOf(k.localName) > i) return k; return null }
  private cellAt(s: Shape | Page, key: string): Element {
    const e = 'el' in s && 'page' in s ? (s as Shape).el : (s as Page).sheet!, o = this.ownOf(e), had = o.cells.get(key); if (had) return had; const d = e.ownerDocument, k = key.split('.'); if (k.length === 1) { const c = this.make(d, 'Cell', { N: key }); this.insert(e, c, this.spot(e, 'Cell')); return c }
    const geo = k[0] === 'Geometry', sec = geo ? `Geometry.${k[1]}` : k[0], rest = k.slice(geo ? 2 : 1), cell = this.make(d, 'Cell', { N: rest[1] })
    const S = this.section(e, sec); if (!rest[0]) { this.insert(S, cell, [...S.children].find((x) => x.localName === 'Row') ?? null); return cell }
    let r = this.ownOf(e).rows.get(`${sec}.${rest[0]}`); if (!r) { const n = /^\d+$/.test(rest[0]), type = 'page' in s ? (s as Shape).rows(sec).find((x) => x.id === rest[0])?.type : ''; r = this.make(d, 'Row', { ...(type ? { T: type } : {}), ...(n ? { IX: rest[0] } : { N: rest[0] }) }); this.insert(S, r, n ? [...S.children].find((x) => x.localName === 'Row' && +A(x, 'IX') > +rest[0]) ?? null : null) } this.insert(r, cell); return cell
  }
  section(e: Element, sec: string): Element { const o = this.ownOf(e).secs.get(sec); if (o) return o; const g = sec.startsWith('Geometry.'), c = this.make(e.ownerDocument, 'Section', g ? { N: 'Geometry', IX: sec.slice(9) } : { N: sec }); this.insert(e, c, e.localName === 'PageSheet' ? null : this.spot(e, 'Section')); return c }
  /** Writes a cell. A formula it had is gone with that, unless `f` gives a new one. */
  set(s: Shape | Page, key: string, v: string | number, f: string | null = null, unit?: string) { const c = this.cellAt(s, key); this.attr(c, 'V', String(v)); this.attr(c, 'F', f); if (unit !== undefined) this.attr(c, 'U', unit || null) }
  /** What a cell is worth now, with its formula as it is. */
  follow(s: Shape, key: string, v: string) { const had = s.own.cells.get(key), c = this.cellAt(s, key); this.attr(c, 'V', v); if (!had && !c.hasAttribute('F')) this.attr(c, 'F', 'Inh') }
  drop(s: Shape | Page, key: string) { const e = 'page' in s ? (s as Shape).el : (s as Page).sheet!, c = this.ownOf(e).cells.get(key); if (c) this.cut(c) }
  /** The next number for a shape. Some files have one at the very end of what fits, which says nothing. */
  nextId(p: Page): number { let n = 0; for (const e of p.doc.getElementsByTagNameNS('*', 'Shape')) { const i = Number(A(e, 'ID')) || 0; if (i < 1e9) n = Math.max(n, i) } return n + 1 }
  /** Writes out the parts of a master for one shape, so that they can be changed for it alone. */
  real(s: Shape): Shape {
    if (!s.ghost) return s; const way: Element[] = []; let q: Shape = s; while (q.ghost) { way.unshift(q.ghost.el); q = q.parent! } this.spell(q)
    for (const e of way) { const id = A(e, 'ID'); q = q.kids.find((k) => k.up?.el === e || A(k.el, 'MasterShape') === id)! } return q
  }
  /** Gives a shape from a master the elements for the parts of it. */
  spell(s: Shape) { const k = s.up?.kids ?? []; if (kid(s.el, 'Shapes') || !k.length) return; let id = this.nextId(s.page); const d = s.el.ownerDocument, row = (l: Shape[]): Element => this.make(d, 'Shapes', {}, ...l.map((x) => { const e = this.make(d, 'Shape', { ID: String(id++), ...(x.type !== 'Shape' ? { Type: x.type } : { Type: 'Shape' }), MasterShape: A(x.el, 'ID') }), m = x.kids; if (m.length) e.append(row(m)); return e })); this.insert(s.el, row(k), this.spot(s.el, 'Shapes')) }
  setRuns(s: Shape, runs: Run[]) {
    const d = s.el.ownerDocument, t = this.make(d, 'Text'); let c = -1, p = -1; for (const r of runs) { if (!r.t && r.f === undefined) continue; if (r.p !== p && (p >= 0 || r.p > 0)) t.append(this.make(d, 'pp', { IX: String(r.p) })); p = r.p; if (r.c !== c && (c >= 0 || r.c > 0)) t.append(this.make(d, 'cp', { IX: String(r.c) })); c = r.c; if (r.f !== undefined) t.append(this.make(d, 'fld', { IX: String(r.f) }, d.createTextNode(r.t))); else t.append(d.createTextNode(r.t)) }
    if (t.childNodes.length) t.append(d.createTextNode('\n')); const old = kid(s.el, 'Text'); if (old) this.cut(old); if (t.childNodes.length || s.up?.textEl()) this.insert(s.el, t, this.spot(s.el, 'Text'))
  }

  // ---- what hangs together
  connects(p: Page): { el: Element; from: string; cell: string; to: string; at: string }[] { return kids(kid(p.doc.documentElement, 'Connects')).filter((e) => e.localName === 'Connect').map((e) => ({ el: e, from: A(e, 'FromSheet'), cell: A(e, 'FromCell'), to: A(e, 'ToSheet'), at: A(e, 'ToCell') })) }
  connect(p: Page, from: string, end: 'Begin' | 'End', to: string | null, at = 'PinX') {
    for (const c of this.connects(p)) if (c.from === from && c.cell.startsWith(end)) this.cut(c.el); if (to === null) return; const root = p.doc.documentElement; let l = kid(root, 'Connects'); if (!l) { l = this.make(p.doc, 'Connects'); this.insert(root, l, kid(root, 'Shapes')?.nextSibling ?? null) }
    const n = /X(\d+)$/.exec(at); this.insert(l, this.make(p.doc, 'Connect', { FromSheet: from, FromCell: `${end}X`, FromPart: end === 'Begin' ? '9' : '12', ToSheet: to, ToCell: at, ToPart: n ? String(99 + +n[1]) : '3' }))
  }
  pictureOf(s: Shape): { bytes: Uint8Array; path: string } | null { let q: Shape | null = s; while (q) { const f = kid(q.el, 'ForeignData'), r = kid(f, 'Rel'), t = r && this.z.rels(q.page.path).get(r.getAttribute('r:id') ?? r.getAttributeNS(NS.r, 'id') ?? '')?.target; if (t && this.z.files[t]) return { bytes: this.z.files[t], path: t }; q = q.up } return null }
  /** Puts a picture's file beside the page and says how the page calls it. */
  picture(p: Page, name: string, b: Uint8Array): string { let id = ''; this.parts((z) => { const ext = name.split('.').pop()!.toLowerCase().replace('jpeg', 'jpg'); let n = 1; while (z.order.some((q) => new RegExp(`/image${n}\\.`).test(q))) n++; const path = `${this.docPath.replace(/[^/]*$/, '')}media/image${n}.${ext}`; z.put(path, b); z.declare({ ext }, mime(path)); id = z.link(p.path, 'image', `../media/image${n}.${ext}`) }); return id }
  /** A page after another one: empty, or like `from`. */
  addPage(name: string, from: Page, copy: boolean): Page {
    const list = this.doc(this.pagesPath)!, all = kids(list.documentElement), id = Math.max(...all.map((e) => Number(A(e, 'ID')) || 0)) + 1, dir = this.pagesPath.replace(/[^/]*$/, ''); let rel = '', path = ''
    this.parts((z) => { let n = all.length + 1; while (z.has(`${dir}page${n}.xml`)) n++; path = `${dir}page${n}.xml`; z.put(path, copy ? from.doc : `<?xml version='1.0' encoding='utf-8' ?>\n<PageContents xmlns='${V}' xmlns:r='${NS.r}' xml:space='preserve'/>`); z.declare({ part: path }, 'application/vnd.ms-visio.page+xml'); rel = z.link(this.pagesPath, 'http://schemas.microsoft.com/visio/2010/relationships/page', `page${n}.xml`); const r = (q: string) => q.replace(/([^/]*)$/, '_rels/$1.rels'); if (copy && z.has(r(from.path))) z.put(r(path), z.files[r(from.path)]) })
    this.docs.delete(path); const e = from.el.cloneNode(true) as Element; for (const k of ['NameU', 'Name', 'IsCustomNameU', 'IsCustomName', 'Background', 'UniqueID', ...(copy ? [] : ['BackPage'])]) e.removeAttribute(k); e.setAttribute('ID', String(id)); e.setAttribute('NameU', name); e.setAttribute('Name', name); const r = kid(e, 'Rel')!; if (r.hasAttribute('r:id')) r.setAttribute('r:id', rel); else r.setAttributeNS(NS.r, 'r:id', rel)
    if (!copy) { const sh = kid(e, 'PageSheet'); for (const c of kids(sh)) if (c.localName === 'Section') c.remove() } this.insert(list.documentElement, e, from.el.nextSibling); return this.sheetOf(e, this.pagesPath, false)!
  }
  removePage(p: Page) { const id = p.id; for (const q of this.pages()) if (A(q.el, 'BackPage') === id) this.attr(q.el, 'BackPage', null); this.cut(p.el); this.parts((z) => { const rid = kid(p.el, 'Rel')?.getAttribute('r:id'); if (rid) z.unlink(this.pagesPath, [rid]); const w = z.order.find((q) => /\/windows\.xml$/i.test(q)), to = this.pages()[0]?.id; if (w && to !== undefined) z.put(w, z.text(w).replace(new RegExp(`( Page=)(['"])${id}\\2`, 'g'), `$1$2${to}$2`)) }) }
  renamePage(p: Page, name: string) { this.attr(p.el, 'Name', name); this.attr(p.el, 'NameU', name); this.attr(p.el, 'IsCustomName', '1'); this.attr(p.el, 'IsCustomNameU', '1') }
  save(): Bytes {
    if (!this.touched.size) return this.file as Bytes; const z = this.z.copy(); for (const p of this.touched) { const d = this.docs.get(p); if (d && z.has(p)) z.put(p, neat(d)) } return z.pack()
  }
}
/** Some readers go wrong over a part with nothing in it, and take what comes after it for its content. */
const neat = (d: XMLDocument) => { const c = d.cloneNode(true) as XMLDocument; for (const n of ['Row', 'Section', 'Shapes', 'Connects']) for (const e of [...c.getElementsByTagNameNS(V, n)]) if (!e.childElementCount && !e.hasAttribute('Del')) e.remove(); return c }
const alike = (a: Val | undefined, b: Val | undefined, by = 2e-4) => { if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= by * (1 + Math.min(1, Math.abs(a))); return String(a) === String(b) }
/** The colors a number stands for. */
export const INDEX = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#800000', '#008000', '#000080', '#808000', '#800080', '#008080', '#c0c0c0', '#e6e6e6', '#cdcdcd', '#b3b3b3', '#9a9a9a', '#808080', '#666666', '#4d4d4d', '#333333', '#1a1a1a']
