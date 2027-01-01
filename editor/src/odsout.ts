/**
 * The way back: what changed in the workbook is written into the OpenDocument table it came from. Rows nobody touched
 * are the file's own rows, cells nobody touched its own cells, and everything the workbook has no word for stays.
 */
import type { Bytes } from './kit'
import { pivotOut, pivotsOf } from './odpivot'
import { chartOut, NEWCHART } from './odchart'
import { formulaIn, formulaOut, placeOut, quoted, type Called } from './odform'
import { patternOut, sortFor, type Sort } from './odnum'
import { ODF, canon, get, pts } from './odf'
import { shade } from './fonts'
import { NS, Package, att, deep, kid, kids, mime } from './ooxml'
import { packOdf } from './odtout'
import { DAYS_OUT, DRAWN, VEIN, cellsOf, colName, runAt, type Grid, type Origin, type Run } from './odsin'
import { read as readChart, type Chart } from './chartfile'

const MORE = { ...ODF, calcext: 'urn:org:documentfoundation:names:experimental:calc:xmlns:calcext:1.0', tableooo: 'http://openoffice.org/2009/table' } as Record<string, string>
type Attrs = Record<string, string | number | null | undefined>
const ROWS = 1048576, COLS = 16384
export interface Box { r: number; c: number; r2: number; c2: number }
const columnOf = (s: string) => [...s].reduce((a, q) => a * 26 + q.charCodeAt(0) - 64, 0) - 1
export const boxOf = (s: string): Box | null => { const m = /^\$?([A-Z]+)?\$?(\d+)?(?::\$?([A-Z]+)?\$?(\d+)?)?$/.exec(s.toUpperCase()); if (!m || (!m[1] && !m[2])) return null; const c = m[1] ? columnOf(m[1]) : 0, r = m[2] ? +m[2] - 1 : 0, two = s.includes(':'); return { r, c, r2: two ? (m[4] ? +m[4] - 1 : ROWS - 1) : r, c2: two ? (m[3] ? columnOf(m[3]) : COLS - 1) : c } }
const yes = (v: string | null) => v === '1' || v === 'true'
const mark = (e: Element | null | undefined) => e?.getAttributeNS(VEIN, 'o') ?? null
const pair = (m: string | null): [number, number] | null => { const q = /^(\d+):(\d+)$/.exec(m ?? ''); return q ? [+q[1], +q[2]] : null }

interface Cell { e: Element; c: number; s: number; sign: string; from: [number, number] | null }
interface Row { r: number; e: Element; from: number | null; px: number; custom: boolean; hidden: boolean; s: number; level: number; cells: Map<number, Cell>; }
interface Col { c: number; c2: number; px: number; hidden: boolean; s: number; level: number }
/** One state of the workbook: as it came, or as it is now. */
class Side {
  wb: Element; styles: Element | null; words: Element[] = []; sheets: Sheet[]; private colors: string[]
  constructor(readonly pack: Package) {
    const rels = pack.rels('xl/workbook.xml'), find = (t: string) => [...rels.values()].find((r) => r.type === t)?.target ?? ''
    this.wb = pack.xml('xl/workbook.xml')!.documentElement; this.styles = pack.has('xl/styles.xml') ? pack.xml('xl/styles.xml')!.documentElement : null
    const w = find('sharedStrings'); if (w && pack.has(w)) this.words = kids(pack.xml(w)?.documentElement).filter((e) => e.localName === 'si')
    const th = find('theme'), cs = th && pack.has(th) ? kids(deep(pack.xml(th)?.documentElement, 'clrScheme')[0]).map((e) => att(e.firstElementChild, 'lastClr') ?? att(e.firstElementChild, 'val') ?? '000000') : []; this.colors = [1, 0, 3, 2, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => cs[i] ?? '000000')
    this.sheets = kids(kid(this.wb, 'sheets')).filter((n) => { const r = rels.get(att(n, 'id') ?? ''); return r?.type === 'worksheet' && pack.has(r.target) }).map((n) => new Sheet(this, n, rels.get(att(n, 'id')!)!.target))
  }
  color(e: Element | null | undefined): string | null {
    if (!e || yes(att(e, 'auto'))) return null; let c = att(e, 'rgb')?.slice(-6) ?? null; const i = att(e, 'indexed'), t = att(e, 'theme'), tint = +(att(e, 'tint') ?? 0)
    if (i !== null) c = +i === 64 ? '000000' : +i === 65 ? 'FFFFFF' : PAINT[+i] ?? null; if (t !== null) c = this.colors[+t] ?? null; if (!c) return null
    return '#' + (tint ? shade(c, tint) : c).toLowerCase()
  }
  /** A color as drawings have it, with what is done to it. */
  ink(e: Element | null): string | null {
    if (!e) return null; const k = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].indexOf((att(e, 'val') ?? '').replace('bg', 'lt').replace('tx', 'dk'))
    let c = e.localName === 'srgbClr' ? att(e, 'val') : e.localName === 'sysClr' ? att(e, 'lastClr') : this.colors[k] ?? null; if (!c) return null
    for (const m of kids(e)) { const v = +(att(m, 'val') ?? 0) / 100000, n = [0, 2, 4].map((i) => parseInt(c!.slice(i, i + 2), 16) / 255), l = (Math.max(...n) + Math.min(...n)) / 2; if (/^(shade|lumMod)$/.test(m.localName)) c = shade(c, Math.max(-1, Math.min(0, v - 1))); else if (m.localName === 'tint') c = shade(c, Math.max(0, 1 - v)); else if (m.localName === 'lumOff' && l < 1) c = shade(c, Math.min(1, v / (1 - l))) }
    return '#' + c.toLowerCase()
  }
  private looks = new Map<number, Look>()
  /** A look as plain facts, so that two of them can be told apart piece by piece. */
  look(n: number): Look { let l = this.looks.get(n); if (!l) this.looks.set(n, l = this.read(kids(kid(this.styles, 'cellXfs'))[n] ?? null)); return l }
  private read(x: Element | null): Look {
    const at = (l: string, i: string) => kids(kid(this.styles, l))[+(att(x, i) ?? 0)] ?? null, id = +(att(x, 'numFmtId') ?? 0), a = kid(x, 'alignment'), nf = kids(kid(this.styles, 'numFmts')).find((e) => +(att(e, 'numFmtId') ?? -1) === id), fill = kid(at('fills', 'fillId'), 'patternFill'), pt = att(fill, 'patternType'), g = deep(at('fills', 'fillId'), 'color')[0]
    return { ...this.font(at('fonts', 'fontId')), fill: fill && pt && pt !== 'none' && pt !== 'gray125' ? this.color(kid(fill, 'fgColor')) ?? this.color(kid(fill, 'bgColor')) ?? '' : g ? this.color(g) ?? '' : '', ...this.edges(at('borders', 'borderId')), nf: nf ? att(nf, 'formatCode') ?? '' : BUILTIN[id] ?? '', ha: att(a, 'horizontal') === 'general' ? '' : att(a, 'horizontal') ?? '', al: att(a, 'vertical') ?? '', wrap: yes(att(a, 'wrapText')) ? 1 : 0, shrink: yes(att(a, 'shrinkToFit')) ? 1 : 0, turn: +(att(a, 'textRotation') ?? 0), ind: +(att(a, 'indent') ?? 0) }
  }
  font(e: Element | null): Look { const on = (n: string) => { const k = kid(e, n); return k && att(k, 'val') !== '0' && att(k, 'val') !== 'false' && att(k, 'val') !== 'none' ? 1 : 0 }, v = att(kid(e, 'vertAlign'), 'val') ?? ''; return { ff: att(kid(e, 'name') ?? kid(e, 'rFont'), 'val') ?? '', fs: +(att(kid(e, 'sz'), 'val') ?? 0), b: on('b'), i: on('i'), u: on('u') ? (att(kid(e, 'u'), 'val')?.startsWith('double') ? 2 : 1) : 0, st: on('strike'), ink: this.color(kid(e, 'color')) ?? '', va: v === 'baseline' ? '' : v } }
  edges(e: Element | null): Look { const o: Look = {}; for (const [k, n] of [['left', 'left'], ['right', 'right'], ['top', 'top'], ['bottom', 'bottom'], ['dd', 'diagonal'], ['du', 'diagonal']]) { const b = kid(e, n), s = att(b, 'style') ?? 'none'; o[k] = s === 'none' || (k === 'dd' && !yes(att(e, 'diagonalDown'))) || (k === 'du' && !yes(att(e, 'diagonalUp'))) ? '' : `${LINES[s] ?? '0.75pt solid'} ${this.color(kid(b, 'color')) ?? '#000000'}` } return o }
}
export type Look = Record<string, string | number>
const PAINT = '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'.split(' ')
const BUILTIN: Record<number, string> = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yyyy h:mm', 37: '#,##0;(#,##0)', 38: '#,##0;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 41: '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)', 42: '_($* #,##0_);_($* (#,##0);_($* "-"_);_(@_)', 43: '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)', 44: '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@' }
const LINES: Record<string, string> = { thin: '0.75pt solid', hair: '0.5pt fine-dashed', dotted: '0.75pt dotted', dashed: '0.75pt dashed', dashDot: '0.75pt dash-dot', dashDotDot: '0.75pt dash-dot-dot', double: '2.5pt double', medium: '1.75pt solid', mediumDashed: '1.75pt dashed', mediumDashDot: '1.75pt dash-dot', mediumDashDotDot: '1.75pt dash-dot-dot', slantDashDot: '1.75pt dash-dot', thick: '2.5pt solid' }
/** A formula with its places moved along, as the cells that share it have it. */
export function slide(f: string, dr: number, dc: number): string {
  return f.split(/("(?:[^"]|"")*"|'(?:[^']|'')*')/).map((p, i) => (i % 2 ? p : p.replace(/(?<![\w.$])(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?![\w(.!])/g, (_, a, c, b, r) => { const x = a ? columnOf(c) : columnOf(c) + dc, y = b ? +r : +r + dr; return x < 0 || y < 1 ? '#REF!' : a + colName(x) + b + y }))).join('')
}

class Sheet {
  name: string; root: Element; from: number | null; /** The sheet of the file it is a copy of. */ like: number | null; hidden: boolean; rows: Map<number, Row>; usual: number; digit = 7
  private shared = new Map<string, { f: string; r: number; c: number }>()
  constructor(readonly side: Side, readonly node: Element, readonly path: string) {
    this.name = att(node, 'name') ?? ''; const m = mark(node); this.from = m === null ? null : +m; const l = node.getAttributeNS(VEIN, 'like'); this.like = l ? +l : null; this.hidden = /idden/.test(att(node, 'state') ?? ''); this.root = side.pack.xml(path)!.documentElement
    this.usual = Math.round((+(att(kid(this.root, 'sheetFormatPr'), 'defaultRowHeight') ?? 15) * 4) / 3); this.rows = this.readRows()
  }
  private readRows() {
    const out = new Map<number, Row>(); let r = -1
    for (const e of kids(kid(this.root, 'sheetData'))) {
      r = att(e, 'r') ? +att(e, 'r')! - 1 : r + 1; const ht = att(e, 'ht'), m = mark(e), cells = new Map<number, Cell>(); let c = -1
      for (const x of kids(e)) if (x.localName === 'c') { const a = att(x, 'r'); c = a ? columnOf(a.replace(/\d+/, '')) : c + 1; cells.set(c, { e: x, c, s: +(att(x, 's') ?? 0), sign: this.sign(x, r, c), from: pair(mark(x)) }) }
      out.set(r, { r, e, from: m === null ? null : +m, px: ht === null ? this.usual : Math.round((+ht * 4) / 3), custom: yes(att(e, 'customHeight')), hidden: yes(att(e, 'hidden')), s: yes(att(e, 'customFormat')) ? +(att(e, 's') ?? 0) : 0, level: +(att(e, 'outlineLevel') ?? 0), cells })
    }
    return out
  }
  formula(x: Element, r: number, c: number): string | null {
    const f = kid(x, 'f'); if (!f) return null; const si = att(f, 'si'), t = (f.textContent ?? '').replace(/_xlfn\.(_xlws\.)?/g, '').replace(/_xlpm\./g, ''); if (att(f, 't') !== 'shared' || si === null) return t
    if (t) { this.shared.set(si, { f: t, r, c }); return t } const q = this.shared.get(si); return q ? slide(q.f, r - q.r, c - q.c) : ''
  }
  /** What is in a cell: kind, value, formula, and letters with looks of their own. */
  content(x: Element, r: number, c: number): { t: string; v: string | null; f: string | null; array: string | null; rich: Element | null } {
    let t = att(x, 't') ?? 'n', v = kid(x, 'v')?.textContent ?? null, rich: Element | null = null
    if (t === 's' || t === 'inlineStr') { const s = t === 's' ? this.side.words[+(v ?? 0)] ?? null : kid(x, 'is'); rich = kid(s, 'r') ? s : null; v = s ? deep(s, 't').filter((q) => q.parentElement?.localName !== 'rPh').map((q) => q.textContent).join('').replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16))) : ''; t = 'str' }
    if (v === '' && t !== 'str') v = null; if (t === 'n' && v !== null) v = String(+v)
    return { t: v === null ? '' : t, v, f: this.formula(x, r, c), array: att(kid(x, 'f'), 't') === 'array' ? att(kid(x, 'f'), 'ref') : null, rich }
  }
  private sign(x: Element, r: number, c: number): string { const q = this.content(x, r, c), b = q.array ? boxOf(q.array) : null; return JSON.stringify([q.v === '' && !q.f ? '' : q.t, q.v ?? '', q.f?.replace(/^\+/, '') ?? null, b ? [b.r2 - b.r, b.c2 - b.c] : null, q.rich ? canon(q.rich) : 0]) }
  get merges(): Box[] { return kids(kid(this.root, 'mergeCells')).map((m) => boxOf(att(m, 'ref') ?? '')).filter((b): b is Box => !!b) }
  get cols(): Col[] { return kids(kid(this.root, 'cols')).map((e) => ({ c: +(att(e, 'min') ?? 1) - 1, c2: +(att(e, 'max') ?? 1) - 1, px: att(e, 'width') === null ? this.wide : Math.round(+att(e, 'width')! * this.digit), hidden: yes(att(e, 'hidden')), s: +(att(e, 'style') ?? 0), level: +(att(e, 'outlineLevel') ?? 0) })) }
  get wide(): number { const w = att(kid(this.root, 'sheetFormatPr'), 'defaultColWidth'); return w === null ? 64 : Math.round(+w * this.digit) }
  part(type: string): string { return [...this.side.pack.rels(this.path).values()].find((r) => r.type === type && this.side.pack.has(r.target))?.target ?? '' }
  /** Web addresses of cells. */
  get links(): Map<string, string> { const rels = this.side.pack.rels(this.path), o = new Map<string, string>(); for (const l of kids(kid(this.root, 'hyperlinks'))) { const u = rels.get(att(l, 'id') ?? '')?.target ?? (att(l, 'location') ? '#' + att(l, 'location') : ''), b = boxOf(att(l, 'ref') ?? ''); if (u && b && (b.r2 - b.r + 1) * (b.c2 - b.c + 1) < 1000) for (let r = b.r; r <= b.r2; r++) for (let c = b.c; c <= b.c2; c++) o.set(r + ':' + c, u) } return o }
  get notes(): { r: number; c: number; from: string | null; t: string; who: string }[] { const p = this.part('comments'); if (!p) return []; const x = this.side.pack.xml(p)!.documentElement, who = kids(kid(x, 'authors')).map((a) => a.textContent ?? ''); return kids(kid(x, 'commentList')).flatMap((e) => { const b = boxOf(att(e, 'ref') ?? ''); return b ? [{ r: b.r, c: b.c, from: mark(e), t: deep(kid(e, 'text'), 't').map((q) => q.textContent).join(''), who: who[+(att(e, 'authorId') ?? 0)] ?? '' }] : [] }) }
  get drawn(): { a: Element; body: Element; n: number | null }[] { const p = this.part('drawing'); if (!p) return []; return kids(this.side.pack.xml(p)?.documentElement).flatMap((a0) => { const a = a0.localName === 'AlternateContent' ? deep(a0, 'twoCellAnchor')[0] ?? deep(a0, 'oneCellAnchor')[0] : a0, body = kids(a).find((e) => /^(pic|graphicFrame|sp|cxnSp|grpSp|AlternateContent)$/.test(e.localName)); if (!a || !body) return []; const m = mark(body); return [{ a, body, n: m === null ? null : +m }] }) }
}

/** Where every row or column of now came from. What stands between two known ones lies as far from them as it did. */
function lanes(known: Map<number, number>, most: number): (i: number) => number | null {
  const list = [...known].sort((a, b) => a[0] - b[0]), keep: [number, number][] = []
  // Rows that were sorted or cells that were carried elsewhere say nothing about their neighbours.
  for (const k of list) { while (keep.length > 1 && keep.at(-1)![1] >= k[1] && keep.at(-2)![1] < k[1]) keep.pop(); if (!keep.length || keep.at(-1)![1] < k[1]) keep.push(k) }
  const at = (i: number) => { let a = 0, b = keep.length - 1, o = -1; while (a <= b) { const m = (a + b) >> 1; if (keep[m][0] <= i) { o = m; a = m + 1 } else b = m - 1 } return o }
  return (i) => { const had = known.get(i); if (had !== undefined) return had; const k = at(i), p = k < 0 ? [-1, -1] : keep[k], n = keep[k + 1], o = p[1] + (i - p[0]); if (n && o >= n[1]) return null; return o < most ? o : null }
}

export function xlsxToOds(o: Origin, b: Uint8Array, show: (pattern: string, v: number) => string = (_, v) => String(v), lost?: Set<string>): Bytes { return new Out(o, new Package(b), show, lost).file() }

interface Deal { el: Element; n: number; in: Element[] }
class Out {
  private d: XMLDocument; private body: Element; private auto: Element; private named: XMLDocument | null; private was: Side; private now: Side; private zip: Package
  private autos = new Map<string, Element>(); private taken = new Set<string>(); private out: Called; private touched = false; private styled = false
  /** For every sheet that was there: where its rows and columns are now, and what it is called. */
  private ways = new Map<string, { name: string | null; row(i: number): number | null; col(i: number): number | null }>()
  constructor(private o: Origin, b: Package, private show: (pattern: string, v: number) => string, private lost?: Set<string>) {
    this.was = new Side(new Package(o.xlsx)); this.now = new Side(b); for (const s of [...this.was.sheets, ...this.now.sheets]) s.digit = o.digit
    this.d = o.odf.content.cloneNode(true) as XMLDocument; this.named = o.odf.styles ? (o.odf.styles.cloneNode(true) as XMLDocument) : null; this.zip = o.odf.zip.copy()
    const root = this.d.documentElement; this.body = kid(kid(root, 'body'), 'spreadsheet')!; let a = kids(root).find((e) => e.nodeName === 'office:automatic-styles'); if (!a) { a = this.el('office:automatic-styles'); kid(root, 'body')!.before(a) } this.auto = a
    for (const s of kids(a)) if (s.nodeName === 'style:style') this.autos.set(get(s, 'style:family') + '/' + get(s, 'style:name'), s)
    for (const l of [a, ...kids(this.named?.documentElement).filter((e) => /^office:(automatic-)?styles$/.test(e.nodeName))]) for (const s of kids(l)) this.taken.add(get(s, 'style:name'))
    if (o.fresh && this.named) { const st = [...this.named.getElementsByTagName('style:style')].find((s) => get(s, 'style:name') === 'Default'), l = this.now.look(0); if (st) { this.restyle('Default', { ...this.now.font(null), ...this.now.edges(null), fill: '', nf: '', ha: '', al: 'bottom', wrap: 0, shrink: 0, turn: 0, ind: 0 }, { ...l, al: l.al || 'bottom' }, st); this.styled = true } }
    // A sheet that got another name goes by that one everywhere.
    const real = new Map<string, string>(); for (const s of this.now.sheets) { const g = s.from === null ? null : o.grids[s.from]; real.set(s.name, g && g.called === s.name ? g.name : s.name) } this.out = (n) => real.get(n) ?? [...real].find(([k]) => k.toLowerCase() === n.toLowerCase())?.[1] ?? n
  }
  private el(n: string, a: Attrs = {}, ...inside: (Element | string)[]): Element { const e = this.d.createElementNS(MORE[n.split(':')[0]], n); for (const [k, v] of Object.entries(a)) if (v !== null && v !== undefined) this.set(e, k, String(v)); e.append(...inside); return e }
  private set(e: Element, k: string, v: string | null) { const ns = MORE[k.split(':')[0]]; if (v === null) e.removeAttributeNS(ns, k.split(':')[1]); else e.setAttributeNS(ns, k, v) }
  private fresh(stem: string) { let i = 1; while (this.taken.has(stem + i)) i++; this.taken.add(stem + i); return stem + i }

  file(): Bytes {
    const o = this.o, had = kids(this.body).filter((e) => e.nodeName === 'table:table'), whole = this.now.sheets.map((s) => (s.from === null ? null : o.grids[s.from])), next: Element[] = []
    this.now.sheets.forEach((s, i) => { const g = whole[i]; if (g && !this.ways.has(g.name)) this.ways.set(g.name, this.wayOf(g, this.was.sheets[s.from!], s)) }); for (const g of o.grids) if (!this.ways.has(g.name)) this.ways.set(g.name, { name: null, row: () => null, col: () => null })
    if (o.fresh && this.now1904) this.body.prepend(this.el('table:calculation-settings', {}, this.el('table:null-date', { 'table:date-value': '1904-01-01' })))
    const moved = [...this.ways].some(([n, w]) => w.name !== n || (w as { still?: boolean }).still === false)
    const pilots = kids(kids(this.body).find((k) => k.nodeName === 'table:data-pilot-tables')).filter((k) => k.nodeName === 'table:data-pilot-table')
    if (moved) this.relocate()
    this.checks()
    this.now.sheets.forEach((s, i) => { const g = whole[i], e = g ? had[o.grids.indexOf(g)] : this.el('table:table', { 'table:name': this.out(s.name), 'table:style-name': s.like === null ? undefined : get(had[s.like], 'table:style-name') || undefined }); next.push(this.sheet(s, g, g ? this.was.sheets[s.from!] : null, e)) })
    // The sheets in their order, where the first of them stood.
    if (next.length !== had.length || next.some((e, i) => e !== had[i])) { const at = this.d.createComment(''); if (had[0]) had[0].before(at); else this.body.append(at); had.forEach((e) => e.remove()); at.replaceWith(...next); this.touched = true }
    this.names(); this.filters(); this.views(); this.pivots(pilots)
    if (!this.touched && !this.styled) return this.pack()
    return this.pack()
  }
  private pack(): Bytes {
    this.repair(); const xml = (d: XMLDocument) => '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(d.documentElement)
    this.zip.put('content.xml', xml(this.d)); if (this.named && this.styled) this.zip.put('styles.xml', xml(this.named))
    // What nothing points at any more goes, and only that.
    const ties = (d: Element | undefined) => new Set([...(d?.getElementsByTagName('*') ?? [])].map((e) => get(e, 'xlink:href').replace(/^\.\//, '').replace(/\/$/, '')).filter((p) => /^(Pictures\/|Object|media\/)/.test(p))), left = ties(this.d.documentElement), styles = ties(this.named?.documentElement)
    for (const p of ties(this.o.odf.content.documentElement)) if (!left.has(p) && !styles.has(p)) this.gone.add(p)
    for (const p of this.gone) { for (const q of [...this.zip.order]) if (q === p || q.startsWith(p + '/')) delete this.zip.files[q]; this.zip.order = this.zip.order.filter((q) => this.zip.files[q]) }
    const M = 'META-INF/manifest.xml', m = this.zip.has(M) ? this.zip.xml(M) : null
    if (m && (this.fileList.length || this.gone.size)) { for (const e of kids(m.documentElement)) { const p = get(e, 'manifest:full-path').replace(/\/$/, ''); if (p && [...this.gone].some((g) => p === g || p.startsWith(g + '/'))) e.remove() } for (const [p, t] of this.fileList) { const e = m.createElementNS(ODF.manifest, 'manifest:file-entry'); e.setAttributeNS(ODF.manifest, 'manifest:full-path', p); e.setAttributeNS(ODF.manifest, 'manifest:media-type', t); m.documentElement.append(e) } this.zip.put(M, xml(m)) }
    return packOdf(this.zip)
  }
  private fileList: [string, string][] = []; private gone = new Set<string>()
  /** Fonts the new styles speak of are listed at the front. */
  private repair() {
    const know = (root: Element, auto: Element[]) => { let f = kids(root).find((e) => e.nodeName === 'office:font-face-decls'); const had = new Set(kids(f).map((e) => get(e, 'style:name'))), need = new Set<string>(); for (const a of auto) for (const t of a.getElementsByTagName('style:text-properties')) { const n = t.getAttribute('style:font-name'); if (n && !had.has(n)) need.add(n) } if (!need.size) return; const D = root.ownerDocument; if (!f) { f = D.createElementNS(ODF.office, 'office:font-face-decls'); root.prepend(f) } for (const n of need) { const e = D.createElementNS(ODF.style, 'style:font-face'); e.setAttributeNS(ODF.style, 'style:name', n); e.setAttributeNS(ODF.svg, 'svg:font-family', /[^\w-]/.test(n) ? `'${n}'` : n); f.append(e) } }
    know(this.d.documentElement, [this.auto]); if (this.named && this.styled) know(this.named.documentElement, kids(this.named.documentElement).filter((e) => e.nodeName === 'office:styles'))
  }

  // ---- what moved
  private wayOf(g: Grid, was: Sheet, now: Sheet) {
    const rows = new Map<number, number>(), votes = new Map<number, Map<number, number>>()
    for (const r of now.rows.values()) { if (r.from !== null) rows.set(r.r, r.from); for (const c of r.cells.values()) if (c.from) { const v = votes.get(c.c) ?? votes.set(c.c, new Map()).get(c.c)!; v.set(c.from[1], (v.get(c.from[1]) ?? 0) + 1) } }
    const cols = new Map<number, number>(); for (const [c, v] of votes) cols.set(c, v.has(c) ? c : [...v].sort((a, b) => b[1] - a[1])[0][0])
    const R = lanes(rows, ROWS), C = lanes(cols, COLS), still = [...rows].every(([a, b]) => a === b) && [...cols].every(([a, b]) => a === b), turn = (known: Map<number, number>) => { const back = new Map<number, number>(); for (const [a, b] of known) if (!back.has(b)) back.set(b, a); return back }, back = still ? null : [turn(rows), turn(cols)]
    const find = (k: 0 | 1) => { if (!back) return (i: number) => i; const sorted = [...back[k]].sort((a, b) => a[0] - b[0]), f = k ? C : R; return (i: number) => { const h = back[k].get(i); if (h !== undefined) return h; let p = [-1, -1]; for (const q of sorted) if (q[0] < i) p = q; else break; const n = p[1] + (i - p[0]); return f(n) === i ? n : null } }
    return { name: this.out(now.name), row: find(0), col: find(1), R, C, still, g }
  }
  private way(g: Grid) { return this.ways.get(g.name) as ReturnType<Out['wayOf']> }
  /** Places that only the file knows follow the cells they name: lists, pivot tables, what is printed. */
  private place(s: string): string | null {
    const m = /^(\$?(?:'(?:[^']|'')*'|[^.:'\s]+))?\.(\$?)([A-Z]+)(\$?)(\d+)(?::(\$?(?:'(?:[^']|'')*'|[^.:'\s]+))?\.(\$?)([A-Z]+)(\$?)(\d+))?$/.exec(s); if (!m || !m[1]) return s
    const n = (x: string) => { const t = x.replace(/^\$/, ''); return t[0] === "'" ? t.slice(1, -1).replace(/''/g, "'") : t }, w = this.ways.get(n(m[1])); if (!w) return s; if (w.name === null) return null
    const word = (m[1][0] === '$' ? '$' : '') + (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(w.name) ? w.name : `'${w.name.replace(/'/g, "''")}'`)
    let c = columnOf(m[3]), r = +m[5] - 1, c2 = m[8] ? columnOf(m[8]) : c, r2 = m[10] ? +m[10] - 1 : r
    const ends = (a: number, z: number, f: (i: number) => number | null): [number, number] | null => { let x = a, y = z; while (x <= z && f(x) === null) { x++; if (x - a > 5000) return null } while (y >= x && f(y) === null) { y--; if (z - y > 5000) return null } return x > y ? null : [f(x)!, f(y)!] }, R = ends(r, r2, w.row), C = ends(c, c2, w.col); if (!R || !C) return null; [r, r2] = R; [c, c2] = C
    return `${word}.${m[2]}${colName(c)}${m[4]}${r + 1}` + (m[10] ? `:${m[6] ? word : ''}.${m[7]}${colName(c2)}${m[9]}${r2 + 1}` : '')
  }
  private relocate() {
    const ATTR = ['table:cell-range-address', 'table:target-range-address', 'table:base-cell-address', 'table:cell-address', 'table:end-cell-address', 'table:print-ranges', 'table:target-cell-address', 'table:source-cell-range-addresses', 'table:buttons', 'calcext:target-range-address', 'calcext:base-cell-address', 'draw:notify-on-update-of-ranges']
    const go = (e: Element) => { for (const k of ATTR) { const v = e.getAttribute(k); if (!v) continue; const l = (v.match(/(?:'(?:[^']|'')*'|[^\s'])+/g) ?? []).map((p) => this.place(p)), t = l.filter((p): p is string => !!p).join(' '); if (t !== v) { this.touched = true; if (t) this.set(e, k, t); else if (/^table:(database-range|data-pilot-table)$/.test(e.nodeName)) { e.remove(); return } } } for (const k of kids(e)) if (!/^table:table-(row|column|rows|columns|header-rows|header-columns|row-group|column-group|cell)$/.test(k.nodeName)) go(k) }
    go(this.body)
  }

  // ---- looks
  private ofLook = new Map<string, string>(); private data = new Map<string, string>()
  /** The style for a look. `base`: the style the cell had, of which everything stays that the look does not change. */
  style(n: number, base: string): string {
    const o = this.o; if (!o.fresh && n < o.looks.length) return o.looks[n] || 'Default'
    const key = n + '|' + base, had = this.ofLook.get(key); if (had) return had
    const at = o.fresh ? 0 : Math.max(0, o.looks.indexOf(base)), a = this.was.look(at), b = this.now.look(n), name = this.restyle(base || 'Default', a, b); this.ofLook.set(key, name); return name
  }
  private restyle(base: string, a: Look, b: Look, into?: Element): string {
    const D = (into ?? this.d).ownerDocument ?? this.d, ch = (k: string) => a[k] !== b[k], t: Attrs = {}, c: Attrs = {}, p: Attrs = {}
    const three = (k: string, v: string) => { t['fo:' + k] = v; t[`style:${k}-asian`] = v; t[`style:${k}-complex`] = v }
    if (ch('ff') && b.ff) { t['style:font-name'] = String(b.ff); t['fo:font-family'] = null; for (const x of ['asian', 'complex']) { t['style:font-name-' + x] = String(b.ff); t['style:font-family-' + x] = null } } if (ch('fs') && b.fs) three('font-size', b.fs + 'pt'); if (ch('b')) three('font-weight', b.b ? 'bold' : 'normal'); if (ch('i')) three('font-style', b.i ? 'italic' : 'normal')
    if (ch('u')) { t['style:text-underline-style'] = b.u ? 'solid' : 'none'; t['style:text-underline-type'] = b.u === 2 ? 'double' : null; t['style:text-underline-width'] = b.u ? 'auto' : null; t['style:text-underline-color'] = b.u ? 'font-color' : null }
    if (ch('st')) { t['style:text-line-through-style'] = b.st ? 'solid' : 'none'; t['style:text-line-through-type'] = b.st ? 'single' : null }
    if (ch('ink')) { t['fo:color'] = b.ink || null; t['style:use-window-font-color'] = b.ink ? 'false' : 'true' } if (ch('va')) t['style:text-position'] = b.va === 'superscript' ? 'super 58%' : b.va === 'subscript' ? 'sub 58%' : '0% 100%'
    if (ch('fill')) c['fo:background-color'] = b.fill || 'transparent'
    if (['left', 'right', 'top', 'bottom'].some(ch)) { c['fo:border'] = null; for (const s of ['left', 'right', 'top', 'bottom']) { const own = a[s] === b[s] ? this.o.odf.full('table-cell', base, 'content', 'cell') : {}; c['fo:border-' + s] = a[s] === b[s] ? own['fo:border-' + s] ?? own['fo:border'] ?? 'none' : b[s] || 'none'; if (String(b[s]).includes('double')) c['style:border-line-width-' + s] = '0.8pt 0.9pt 0.8pt' } }
    if (ch('dd')) c['style:diagonal-tl-br'] = b.dd || 'none'; if (ch('du')) c['style:diagonal-bl-tr'] = b.du || 'none'
    if (ch('ha')) { c['style:text-align-source'] = b.ha ? 'fix' : 'value-type'; c['style:repeat-content'] = b.ha === 'fill' ? 'true' : 'false'; p['fo:text-align'] = ({ left: 'start', right: 'end', center: 'center', centerContinuous: 'center', justify: 'justify', distributed: 'justify' } as Record<string, string>)[b.ha] ?? 'start' } if (ch('ind')) p['fo:margin-left'] = b.ind ? `${Number(b.ind) * 10}pt` : '0in'
    if (ch('al')) c['style:vertical-align'] = ({ top: 'top', center: 'middle', bottom: 'bottom', justify: 'justify', distributed: 'middle' } as Record<string, string>)[b.al] ?? 'automatic'; if (ch('wrap')) c['fo:wrap-option'] = b.wrap ? 'wrap' : 'no-wrap'; if (ch('shrink')) c['style:shrink-to-fit'] = b.shrink ? 'true' : 'false'
    if (ch('turn')) { const v = Number(b.turn); c['style:direction'] = v === 255 ? 'ttb' : 'ltr'; c['style:rotation-angle'] = v === 255 ? 0 : v > 90 ? 450 - v : v; c['style:rotation-align'] = v && v !== 255 ? 'none' : null }
    let s = into; if (!s) { const old = this.autos.get('table-cell/' + base), name = this.fresh('ce'); s = old ? (old.cloneNode(true) as Element) : this.el('style:style', { 'style:family': 'table-cell', 'style:parent-style-name': base }); this.set(s, 'style:name', name); this.auto.append(s); this.autos.set('table-cell/' + name, s) }
    const ORDER = ['table-cell-properties', 'paragraph-properties', 'text-properties', 'map'], put = (k: string, v: Attrs) => { if (!Object.keys(v).length) return; let e = kid(s, k); if (!e) { e = D.createElementNS(ODF.style, 'style:' + k); s!.insertBefore(e, kids(s).find((x) => ORDER.indexOf(x.localName) > ORDER.indexOf(k)) ?? null) } for (const [q, x] of Object.entries(v)) this.set(e, q, x === null || x === undefined ? null : String(x)) }
    put('table-cell-properties', c); put('paragraph-properties', p); put('text-properties', t)
    if (ch('nf')) this.set(s, 'style:data-style-name', this.format(String(b.nf), into ? kids(into.ownerDocument.documentElement).find((e) => e.nodeName === 'office:styles') : undefined))
    return get(s, 'style:name')
  }
  private format(p: string, into = this.auto): string { const key = (into === this.auto ? '' : 's') + (p || 'General'), had = this.data.get(key); if (had) return had; const n = this.fresh('N'), box = new DOMParser().parseFromString(`<r ${['number', 'style', 'fo', 'loext'].map((x) => `xmlns:${x}="${MORE[x]}"`).join(' ')}>${patternOut(p || 'General', n).join('')}</r>`, 'application/xml').documentElement; into.prepend(...kids(box).map((e) => into.ownerDocument.importNode(e, true))); this.data.set(key, n); return n }
  /** A style of a row, a column or a sheet with something else in it. */
  private other(family: string, base: string, k: string, v: Attrs, stem: string, page = ''): string { const key = family + '|' + base + JSON.stringify(v) + page, had = this.ofLook.get(key); if (had) return had; const old = this.autos.get(family + '/' + base), s = old ? (old.cloneNode(true) as Element) : this.el('style:style', { 'style:family': family, 'style:parent-style-name': base || null }), name = this.fresh(stem); this.set(s, 'style:name', name); if (page) this.set(s, 'style:master-page-name', page); let e = kid(s, k); if (!e) { e = this.el('style:' + k); s.prepend(e) } for (const [q, x] of Object.entries(v)) this.set(e, q, x === null || x === undefined ? null : String(x)); this.auto.append(s); this.autos.set(family + '/' + name, s); this.ofLook.set(key, name); return name }
  private spans = new Map<string, string>()
  private span(t: Attrs): string { const key = JSON.stringify(t), had = this.spans.get(key); if (had) return had; const n = this.fresh('T'); this.auto.append(this.el('style:style', { 'style:name': n, 'style:family': 'text' }, this.el('style:text-properties', t))); this.spans.set(key, n); return n }

  // ---- a sheet
  private sheet(s: Sheet, g: Grid | null, was: Sheet | null, e: Element): Element {
    const name = this.out(s.name); if (get(e, 'table:name') !== name) { this.set(e, 'table:name', name); this.touched = true }
    const pr = (x: Sheet | null) => this.now.color(kid(kid(x?.root, 'sheetPr'), 'tabColor')) ?? '', rtl = (x: Sheet | null) => yes(att(kids(kid(x?.root, 'sheetViews'))[0], 'rightToLeft')), v: Attrs = {}
    if (s.hidden !== !!was?.hidden) v['table:display'] = s.hidden ? 'false' : 'true'; if (pr(s) !== pr(was)) v['tableooo:tab-color'] = pr(s) || null; if (rtl(s) !== rtl(was)) v['style:writing-mode'] = rtl(s) ? 'rl-tb' : 'lr-tb'
    if (Object.keys(v).length) { this.set(e, 'table:style-name', this.other('table', get(e, 'table:style-name'), 'table-properties', { ...(g ? {} : { 'table:display': 'true' }), ...v }, 'ta')); this.touched = true }
    if (this.o.fresh) this.set(e, 'table:style-name', this.other('table', get(e, 'table:style-name'), 'table-properties', {}, 'ta', this.page(s)))
    const txt = (x: Sheet | null, p: string) => (x && p ? x.side.pack.text(p) : ''), w = g ? this.way(g) : null
    const body = !g || !was || txt(s, s.path) !== txt(was, was.path), art = txt(s, s.part('drawing')) !== txt(was, was?.part('drawing') ?? '') || this.charted(s, was), notes = txt(s, s.part('comments')) !== txt(was, was?.part('comments') ?? '')
    if (!body && !art && !notes && w?.still !== false && w?.name === g!.name) return e
    this.touched = true; this.grid(s, g, was, e); return e
  }
  private pages = new Map<string, string>()
  /** Paper, margins, and what stands above and below every printed page. */
  private page(s: Sheet): string {
    const D = this.named; if (!D) return 'Default'; const set = kid(s.root, 'pageSetup'), m = kid(s.root, 'pageMargins'), hf = kid(s.root, 'headerFooter'), po = kid(s.root, 'printOptions'), fit = kid(kid(s.root, 'sheetPr'), 'pageSetUpPr'), key = [set, m, hf, po, fit].map((e) => (e ? canon(e) : '')).join('|'), had = this.pages.get(key); if (had) return had; if (!set && !m && !hf && !po) return 'Default'
    const el = (n: string, a: Attrs = {}, ...k: (Element | string)[]) => { const e = this.el(n, a, ...k); return D.importNode(e, true) as Element }, root = D.documentElement, auto = kids(root).find((e) => e.nodeName === 'office:automatic-styles')!, masters = kids(root).find((e) => e.nodeName === 'office:master-styles')!, i = this.pages.size + 2
    const old = D.getElementsByTagName('style:page-layout-properties')[0], size = ({ 1: [8.5, 11], 3: [11, 17], 5: [8.5, 14], 7: [7.25, 10.5], 8: [11.6929, 16.5354], 9: [8.2677, 11.6929], 11: [5.8268, 8.2677] } as Record<string, number[]>)[att(set, 'paperSize') ?? ''] ?? [parseFloat(get(old, 'fo:page-width')), parseFloat(get(old, 'fo:page-height'))], wide = att(set, 'orientation') === 'landscape', inch = (k: string, d: number) => +(att(m, k) ?? d), top = inch('top', 0.75), low = inch('bottom', 0.75), over = inch('header', 0.3), under = inch('footer', 0.3)
    const part = (t: string | undefined) => (['L', 'C', 'R'] as const).map((w) => new RegExp(`&${w}((?:(?!&[LCR])[^])*)`).exec((/^&[LCR]/.test(t ?? '') ? '' : '&C') + (t ?? ''))?.[1] ?? ''), line = (t: string): (Element | string)[] => t.replace(/&"[^"]*"|&K[0-9A-F]{6}|&K\d\d[+-]\d{3}|&\d+ ?|&[BIUESXYOHG]/g, '').split(/(&[PNDTFAZ&])/).flatMap((p): (Element | string)[] => (({ '&P': () => [this.el('text:page-number', {}, '1')], '&N': () => [this.el('text:page-count', {}, '1')], '&D': () => [this.el('text:date', {})], '&T': () => [this.el('text:time', {})], '&F': () => [this.el('text:title', {})], '&A': () => [this.el('text:sheet-name', {}, s.name)], '&Z': () => [], '&&': () => ['&'] } as Record<string, () => (Element | string)[]>)[p] ?? (() => (p ? this.spaced(p) : [])))())
    const strip = (n: string, t: string | undefined) => (t ? [el('style:' + n, {}, ...part(t).map((x, k) => this.el('style:region-' + ['left', 'center', 'right'][k], {}, ...x.split('\n').map((l) => this.el('text:p', {}, ...line(l))))))] : []), H = kid(hf, 'oddHeader')?.textContent, F = kid(hf, 'oddFooter')?.textContent, name = 'Vein' + i, edge = (k: string, on: boolean, a: number, b: number, side: string) => el('style:' + k, {}, ...(on ? [this.el('style:header-footer-properties', { 'fo:min-height': `${Math.max(0.1, a - b).toFixed(3)}in`, ['fo:margin-' + side]: '0in' })] : []))
    const fits = yes(att(fit, 'fitToPage')); auto.append(el('style:page-layout', { 'style:name': 'pm' + i }, this.el('style:page-layout-properties', { 'fo:page-width': `${wide ? size[1] : size[0]}in`, 'fo:page-height': `${wide ? size[0] : size[1]}in`, 'style:print-orientation': wide ? 'landscape' : 'portrait', 'fo:margin-top': `${H ? over : top}in`, 'fo:margin-bottom': `${F ? under : low}in`, 'fo:margin-left': `${inch('left', 0.7)}in`, 'fo:margin-right': `${inch('right', 0.7)}in`, 'style:table-centering': yes(att(po, 'horizontalCentered')) ? (yes(att(po, 'verticalCentered')) ? 'both' : 'horizontal') : yes(att(po, 'verticalCentered')) ? 'vertical' : undefined, 'style:print': `objects charts drawings zero-values${yes(att(po, 'gridLines')) ? ' grid' : ''}${yes(att(po, 'headings')) ? ' headers' : ''}`, 'style:scale-to': !fits && att(set, 'scale') ? att(set, 'scale') + '%' : undefined, 'style:scale-to-X': fits ? att(set, 'fitToWidth') ?? '1' : undefined, 'style:scale-to-Y': fits ? att(set, 'fitToHeight') ?? '1' : undefined }), this.el('style:header-style'), this.el('style:footer-style')))
    const pl = auto.lastElementChild!; for (const [k, on, a, b, side] of [['header-style', !!H, top, over, 'bottom'], ['footer-style', !!F, low, under, 'top']] as const) kid(pl, k)!.replaceWith(edge(k, on, a, b, side))
    masters.append(el('style:master-page', { 'style:name': name, 'style:page-layout-name': 'pm' + i }, ...strip('header', H).map((e) => this.d.importNode(e, true) as Element), ...strip('footer', F).map((e) => this.d.importNode(e, true) as Element))); this.styled = true; this.pages.set(key, name); return name
  }
  private charted(s: Sheet, was: Sheet | null): boolean { const p = s.part('drawing'); if (!p) return false; const q = was?.part('drawing') ?? ''; return [...s.side.pack.rels(p).values()].some((r) => r.type === 'chart' && (!was || !q || this.was.pack.text(r.target) !== s.side.pack.text(r.target))) }

  private grid(s: Sheet, g: Grid | null, was: Sheet | null, table: Element) {
    const w = g ? this.way(g) : null, R = w ? w.R : () => null, C = w ? w.C : () => null
    const merges = s.merges, before = was?.merges ?? [], links = s.links, linked = was?.links ?? new Map<string, string>(), valid = this.valid.get(s) ?? [], asked = g ? this.asked(was!) : []
    // ---- columns
    const cols = s.cols, old = was?.cols ?? [], colAt = (l: Col[], c: number) => l.find((x) => x.c <= c && c <= x.c2), wide = s.wide, points = new Set([0]), total = Math.max(g ? g.cols.reduce((n, c) => n + c.n, 0) : COLS, ...cols.map((c) => Math.min(COLS, c.c2 + 1)))
    for (const c of cols) { points.add(c.c); points.add(c.c2 + 1) } if (g) for (const c of g.cols) for (const i of [c.at, c.at + c.n]) { const n = w!.still ? i : w!.col(i); if (n !== null) points.add(n) } if (!w?.still) for (const r of s.rows.values()) for (const c of r.cells.values()) { points.add(c.c); points.add(c.c + 1) }
    const deals: Deal[] = [], looks: { at: number; was: string; now: string }[] = [], stops = [...points].filter((p) => p < total).sort((a, b) => a - b)
    stops.forEach((c, i) => {
      const n = (stops[i + 1] ?? total) - c, oc = C(c), run = oc === null || !g ? undefined : runAt(g.cols, oc), a = colAt(cols, c), b0 = oc === null ? undefined : colAt(old, oc), b = b0, px = a?.px ?? wide, pw = b?.px ?? was?.wide ?? 0, el = run ? (this.d.importNode(run.el, true) as Element) : this.el('table:table-column')
      const look = run ? get(run.el, 'table:default-cell-style-name') : ''; let mine = look
      const same = run && (a ? 1 : 0) === (b ? 1 : 0) && px === pw && !!a?.hidden === !!b?.hidden && (a?.s ?? 0) === (b?.s ?? 0)
      if (!same) {
        if (!run || px !== pw) this.set(el, 'table:style-name', this.other('table-column', run ? get(run.el, 'table:style-name') : '', 'table-column-properties', { 'style:column-width': `${+(px * 0.75).toFixed(2)}pt`, 'style:use-optimal-column-width': null, 'fo:break-before': run ? undefined : 'auto' }, 'co'))
        if (!!a?.hidden !== !!b?.hidden || !run) this.set(el, 'table:visibility', a?.hidden ? 'collapse' : null)
        if ((a?.s ?? 0) !== (b?.s ?? 0) || !run) { mine = a?.s ? this.style(a.s, look || 'Default') : 'Default'; this.set(el, 'table:default-cell-style-name', mine) }
      }
      looks.push({ at: c, was: look || 'Default', now: mine || 'Default' }); deals.push({ el, n, in: run?.in ?? [] })
    })
    const colLook = (c: number) => { let a = 0, b = looks.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (looks[m].at <= c) a = m; else b = m - 1 } return looks[a] ?? { at: 0, was: 'Default', now: 'Default' } }
    // ---- notes and drawings, by the cell they hang on
    const hang = new Map<string, Element[]>(), hung = new Map<number, string[]>(), loose: Element[] = [], tell = (r: number, k: string) => hung.set(r, [...(hung.get(r) ?? []), k])
    const src = (m: [number, number] | null): Element | undefined => { const row = m && g ? runAt(g.rows, m[0]) : undefined; return row ? runAt(g!.cells.get(row.el) ?? cellsOf(row.el), m![1])?.el : undefined }
    for (const q of s.notes) { const from = pair(q.from), el = kids(src(from)).find((k) => k.nodeName === 'office:annotation'); (hang.get(q.r + ':' + q.c) ?? hang.set(q.r + ':' + q.c, []).get(q.r + ':' + q.c)!).push(el ? (this.d.importNode(el, true) as Element) : this.note(q.t, q.who)); tell(q.r, `n${q.c}=${q.from ?? 'new'}`) }
    const told = new Map<number, string[]>(); for (const q of was?.notes ?? []) told.set(q.r, [...(told.get(q.r) ?? []), `n${q.c}=${q.from}`])
    const arts = this.art(s, was, g); for (const x of arts.now) if (x.r < 0) loose.push(x.el); else { const k = x.r + ':' + x.c; (hang.get(k) ?? hang.set(k, []).get(k)!).push(x.el); tell(x.r, `d${x.c}=${x.sign}`) } for (const [r, k] of arts.was) told.set(r, [...(told.get(r) ?? []), k])
    // ---- rows
    const at = new Set([0]), end = Math.max(g ? g.rows.reduce((n, r) => n + r.n, 0) : 1, ...[...s.rows.keys()].map((r) => r + 1), ...merges.map((m) => m.r2 + 1), ...[...hung.keys()].map((r) => r + 1)), cut = (r: number, r2 = r) => { if (r < end) at.add(r); if (r2 + 1 < end) at.add(r2 + 1) }
    for (const r of s.rows.keys()) cut(r); for (const r of hung.keys()) cut(r); for (const m of merges) for (let r = m.r; r <= Math.min(m.r2, m.r + 20000); r++) cut(r); for (const v of valid) cut(v.b.r, v.b.r2)
    if (g) { const row = w!.still ? (i: number) => i : w!.row; for (const q of g.rows) for (const i of [q.at, q.at + q.n]) { const n = row(i); if (n !== null && n < end) at.add(n) } for (const r of was!.rows.keys()) { const n = row(r); if (n !== null) cut(n) } for (const m of before) { const n = row(m.r); if (n !== null) cut(n, n + m.r2 - m.r) } for (const v of asked) { const a = row(v.b.r), z = row(v.b.r2); if (a !== null) cut(a); if (z !== null) cut(z) } for (const r of told.keys()) { const n = row(r); if (n !== null) cut(n) } }
    const joins = (l: Box[]) => { const by = new Map<number, string>(); l.forEach((m) => { for (let r = m.r; r <= Math.min(m.r2, m.r + 20000); r++) by.set(r, (by.get(r) ?? '') + `${m.c}-${m.c2}/${r - m.r}/${m.r2 - m.r};`) }); return by }, J = joins(merges), J0 = joins(before), ask = (l: { b: Box; n: string }[], r: number) => l.filter((v) => v.b.r <= r && r <= v.b.r2).map((v) => `${v.b.c}-${v.b.c2}=${v.n}`).sort().join()
    const looked = looks.some((l) => l.was !== l.now), colsStill = !!w?.still && !looked, list = [...at].filter((r) => r < end).sort((a, b) => a - b), lines: Deal[] = []; let last: { run?: Run; whole: boolean } = { whole: false }
    for (let i = 0; i < list.length; i++) {
      const r = list[i], n = (list[i + 1] ?? end) - r, or = R(r), run = or === null || !g ? undefined : runAt(g.rows, or), row = s.rows.get(r), prev = or === null ? undefined : was?.rows.get(or)
      let same = colsStill && !!run && (J.get(r) ?? '') === (J0.get(or!) ?? '') && (hung.get(r) ?? []).sort().join() === (told.get(or!) ?? []).sort().join() && ask(valid, r) === ask(asked, or!) && (row?.s ?? 0) === (prev?.s ?? 0) && (row?.cells.size ?? 0) === (prev?.cells.size ?? 0)
      if (same && row) for (const c of row.cells.values()) { const p = prev!.cells.get(c.c); if (!p || p.s !== c.s || p.sign !== c.sign || (links.get(r + ':' + c.c) ?? '') !== (linked.get(or + ':' + c.c) ?? '')) { same = false; break } }
      const px = row?.px ?? s.usual, pw = prev?.px ?? was?.usual ?? 0, tall = !run || px !== pw || (!!row?.custom !== !!prev?.custom && !!row && !!prev), hid = !!row?.hidden !== !!prev?.hidden
      if (same && !tall && !hid) { if (last.whole && last.run === run) { const d = lines.at(-1)!; d.n += n } else lines.push({ el: this.d.importNode(run!.el, true) as Element, n, in: run!.in }); last = { run, whole: true }; continue }
      last = { whole: false }
      const el = run ? (this.d.importNode(run.el, same) as Element) : this.el('table:table-row')
      if (tall) this.set(el, 'table:style-name', this.other('table-row', run ? get(run.el, 'table:style-name') : '', 'table-row-properties', { 'style:row-height': `${+(px * 0.75).toFixed(2)}pt`, 'style:use-optimal-row-height': row?.custom ? 'false' : 'true', 'fo:break-before': run ? undefined : 'auto' }, 'ro'))
      if (hid) this.set(el, 'table:visibility', row?.hidden ? 'collapse' : null)
      if (!same) this.cells(el, { r, or, row, prev, run, s, g, C, w, merges: merges.filter((m) => m.r <= r && r <= m.r2), valid: valid.filter((v) => v.b.r <= r && r <= v.b.r2), hang, colLook, total, links, linked, src, stops, dressed: (c) => !!colAt(cols, c)?.s })
      const before0 = lines.at(-1); if (before0 && !same && !el.hasAttribute('xml:id') && before0.el.isEqualNode(el)) before0.n += n; else lines.push({ el, n, in: run?.in ?? [] })
    }
    // The rows nobody filled are as high as the sheet says.
    const foot = [...s.rows.values()].at(-1); if (end < ROWS && (g ? foot && foot.r + 1 >= end && foot.px !== s.usual : true)) lines.push({ el: this.el('table:table-row', { 'table:style-name': this.other('table-row', '', 'table-row-properties', { 'style:row-height': `${+(s.usual * 0.75).toFixed(2)}pt`, 'style:use-optimal-row-height': 'true', 'fo:break-before': 'auto' }, 'ro') }, this.el('table:table-cell')), n: g ? 1 : ROWS - end, in: [] })
    // A new sheet has its groups by how deep each row and column lies.
    if (!g) for (const [l, k, far] of [[deals, 'column', (i: number) => colAt(cols, i)?.level ?? 0], [lines, 'row', (i: number) => s.rows.get(i)?.level ?? 0]] as const) { const open: Element[] = []; let i = 0; for (const d of l) { const n = far(i); i += d.n; while (open.length > n) open.pop(); while (open.length < n) open.push(this.el(`table:table-${k}-group`)); d.in = [...open] } }
    // ---- put together
    const isLane = (k: Element) => /^table:table-(columns?|rows?|header-columns|header-rows|column-group|row-group)$/.test(k.nodeName), had = kids(table).filter(isLane), spot = this.d.createComment(''); const first = had[0] ?? kids(table).find((k) => !/^(table:title|table:desc|table:table-source|office:|table:scenario|table:shapes)/.test(k.nodeName)); if (first) first.before(spot); else table.append(spot); had.forEach((k) => k.remove()); spot.before(...this.nest(deals, 'column'), ...this.nest(lines, 'row')); spot.remove()
    let box = kids(table).find((k) => k.nodeName === 'table:shapes'); if (loose.length || box) { if (!box) { box = this.el('table:shapes'); const f = kids(table).find(isLane); if (f) f.before(box); else table.append(box) } kids(box).filter((k) => DRAWN.test(k.nodeName)).forEach((k) => k.remove()); box.append(...loose); if (!box.childElementCount) box.remove() }
    this.rules(s, was, g, table)
  }
  /** Rows and columns in their groups. A new one lies in the groups both its neighbours are in. */
  private nest(l: Deal[], what: 'row' | 'column'): Element[] {
    const top: Element[] = [], open: { of: Element; el: Element }[] = []
    l.forEach((d, i) => {
      if (d.n > 1) this.set(d.el, `table:number-${what}s-repeated`, String(d.n)); else this.set(d.el, `table:number-${what}s-repeated`, null)
      let within = d.in; if (!within.length && !d.el.hasAttribute('v')) { const a = l[i - 1]?.in ?? [], b = l.slice(i + 1).find((x) => x.in.length || x.el.parentNode === null)?.in ?? []; within = d.in.length ? d.in : a.filter((x, k) => b[k] === x && x.nodeName.endsWith('group')); if (within.length && !(l[i - 1]?.in ?? []).length) within = [] }
      let k = 0; while (k < open.length && k < within.length && open[k].of === within[k]) k++; open.length = k
      for (; k < within.length; k++) { const el = this.d.importNode(within[k], false) as Element; if (open.length) open.at(-1)!.el.append(el); else top.push(el); open.push({ of: within[k], el }) }
      if (open.length) open.at(-1)!.el.append(d.el); else top.push(d.el)
    }); return top
  }
  private note(t: string, who: string) { return this.el('office:annotation', { 'svg:width': '2in', 'svg:height': '0.8in', 'svg:x': '0.2in', 'svg:y': '0in' }, ...(who ? [this.el('dc:creator', {}, who)] : []), ...t.split(/\r?\n/).map((l) => this.el('text:p', {}, l))) }

  private cells(el: Element, x: { r: number; or: number | null; row?: Row; prev?: Row; run?: Run; s: Sheet; g: Grid | null; C(i: number): number | null; w: ReturnType<Out['wayOf']> | null; merges: Box[]; valid: { b: Box; n: string }[]; hang: Map<string, Element[]>; colLook(c: number): { was: string; now: string }; total: number; links: Map<string, string>; linked: Map<string, string>; src(m: [number, number] | null): Element | undefined; stops: number[]; dressed(c: number): boolean }) {
    const { r, or, row, prev, run, s, g } = x, runs = run && g ? g.cells.get(run.el) ?? cellsOf(run.el) : [], col = (i: number) => (x.w?.still ? i : x.w?.col(i) ?? null), at = new Set([0]), total = Math.max(x.total, ...(row ? [...row.cells.keys()].map((c) => c + 1) : [0]), ...x.merges.map((m) => m.c2 + 1)), cut = (a: number, b = a) => { if (a < total) at.add(a); if (b + 1 < total) at.add(b + 1) }
    for (const c of row?.cells.keys() ?? []) cut(c); for (const c of prev?.cells.keys() ?? []) { const n = col(c); if (n !== null) cut(n) } for (const q of runs) for (const i of [q.at, q.at + q.n]) { const n = col(i); if (n !== null && n < total) at.add(n) } for (const m of x.merges) { cut(m.c, m.c2); cut(m.c) } for (const v of x.valid) cut(v.b.c, v.b.c2); for (const k of x.hang.keys()) { const p = pair(k)!; if (p[0] === r) cut(p[1]) } if (x.stops.length < 400 && (!x.w?.still || !run)) x.stops.forEach((c) => cut(c))
    const own = run ? get(run.el, 'table:default-cell-style-name') : '', list = [...at].filter((c) => c < total).sort((a, b) => a - b), end = runs.length ? runs.at(-1)!.at + runs.at(-1)!.n : 0, out: { el: Element; n: number; lazy?: boolean }[] = []
    list.forEach((c, i) => {
      const n = (list[i + 1] ?? total) - c, oc = x.C(c), A = row?.cells.get(c), look = x.colLook(c), P = A?.from ? x.src(A.from) : undefined
      let e: Element
      if (A) {
        const m = A.from, p = m && g ? this.was.sheets[this.o.grids.indexOf(g)].rows.get(m[0])?.cells.get(m[1]) : undefined, from = P && m && g ? this.worn(g, m[0], m[1], P) : '', base = from || look.was, url = x.links.get(r + ':' + c), same = !!p && p.sign === A.sign && (url ?? '') === (x.linked.get(m![0] + ':' + m![1]) ?? '')
        e = P ? (this.d.importNode(P, true) as Element) : this.el('table:table-cell'); this.bare(e)
        const want = p && p.s === A.s ? from : A.s || this.o.fresh ? this.style(A.s, base) : ''
        if (!same || (p && p.s !== A.s && this.sort(p.s, this.was) !== this.sort(A.s, this.now))) this.fill(e, A, s, r, url, P, same)
        const now = want || (A.s ? 'Default' : ''); if (now && now !== (own || look.now)) this.set(e, 'table:style-name', now); else if (get(e, 'table:style-name') !== now) this.set(e, 'table:style-name', null)
      } else {
        const q = oc === null || or === null ? undefined : runAt(runs, oc), cleared = oc !== null && prev?.cells.has(oc); e = q && !cleared ? (this.d.importNode(q.el, true) as Element) : this.el('table:table-cell'); if (!q && !cleared && run && oc !== null && oc >= end && !row?.s && !x.merges.length && !x.valid.length) { out.push({ el: e, n, lazy: true }); return }
        this.bare(e); if (q && !cleared && !get(e, 'table:style-name') && !own && look.was !== look.now && !(row?.s)) { /* what had the column's look gets its new one */ } if (row?.s && !prev?.s) this.set(e, 'table:style-name', this.style(row.s, look.was)); else if (cleared) { const q2 = row?.s ? this.style(row.s, look.was) : x.dressed(c) ? look.now : 'Default'; if (q2 !== (own || look.now)) this.set(e, 'table:style-name', q2) } else if (!row?.s && prev?.s && q) this.set(e, 'table:style-name', null)
      }
      // Joined cells: the first says how far, the others lie under it.
      const m = x.merges.find((b) => b.c <= c && c <= b.c2), head = m && m.r === r && m.c === c, under = m && !head
      if (head) { this.set(e, 'table:number-columns-spanned', String(m.c2 - m.c + 1)); this.set(e, 'table:number-rows-spanned', String(m.r2 - m.r + 1)) }
      const name = under ? 'table:covered-table-cell' : 'table:table-cell'; if (e.nodeName !== name) { const k = this.el(name); for (const a of [...e.attributes]) k.setAttributeNS(a.namespaceURI, a.name, a.value); k.append(...e.childNodes); e = k }
      const v = x.valid.find((b) => b.b.c <= c && c <= b.b.c2)?.n ?? null; this.set(e, 'table:content-validation-name', v)
      for (const k of x.hang.get(r + ':' + c) ?? []) { const p = k.nodeName === 'office:annotation' ? kids(e).find((t) => t.nodeName === 'text:p') : undefined; if (p) p.before(k); else e.append(k) }
      const last = out.at(-1); if (last && !head && last.el.isEqualNode(e)) last.n += n; else out.push({ el: e, n })
    })
    while (out.at(-1)?.lazy) out.pop()
    for (const c of out) this.set(c.el, 'table:number-columns-repeated', c.n > 1 ? String(c.n) : null)
    el.replaceChildren(...(out.length ? out.map((c) => c.el) : [this.el('table:table-cell')]))
  }
  /** The style a cell of the file wears: its own, or that of its row or column. */
  private worn(g: Grid, r: number, c: number, e: Element): string { return get(e, 'table:style-name') || get(runAt(g.rows, r)?.el, 'table:default-cell-style-name') || get(runAt(g.cols, c)?.el, 'table:default-cell-style-name') || 'Default' }
  private bare(e: Element) { for (const k of ['columns-repeated', 'columns-spanned', 'rows-spanned']) this.set(e, 'table:number-' + k, null); for (const k of kids(e)) if (k.nodeName === 'office:annotation' || DRAWN.test(k.nodeName)) k.remove() }
  private sort(s: number, side: Side): Sort { const p = String(side.look(s).nf ?? ''); return p ? sortFor(p) : 'number' }
  /** Puts a value or a formula into a cell. `same`: only the way it is written changed. */
  private fill(e: Element, A: Cell, s: Sheet, r: number, url: string | undefined, P: Element | undefined, same: boolean) {
    const q = s.content(A.e, r, A.c), sort = this.sort(A.s, this.now), pattern = String(this.now.look(A.s).nf ?? '')
    for (const k of ['value-type', 'value', 'date-value', 'time-value', 'boolean-value', 'string-value', 'currency']) this.set(e, 'office:' + k, null); this.set(e, 'calcext:value-type', null)
    if (!same || q.f === null) { this.set(e, 'table:formula', q.f === null ? null : 'of:=' + formulaOut(this.untable(q.f, s, r), this.out)); const b = q.array ? boxOf(q.array) : null; this.set(e, 'table:number-matrix-rows-spanned', b ? String(b.r2 - b.r + 1) : null); this.set(e, 'table:number-matrix-columns-spanned', b ? String(b.c2 - b.c + 1) : null) }
    const link = kids(e).flatMap((p) => kids(p)).find((k) => k.nodeName === 'text:a'), only = link && (link.textContent ?? '') === (link.parentElement!.textContent ?? '') ? link : undefined; kids(e).filter((k) => /^text:/.test(k.nodeName)).forEach((k) => k.remove()); if (q.t === '') return
    const say = (...t: string[]) => e.append(...t.map((l) => this.el('text:p', {}, ...this.spaced(l)))), type = (t: string, more: Attrs = {}) => { for (const [k, v] of Object.entries({ 'office:value-type': t, 'calcext:value-type': t, ...more })) if (v !== undefined) this.set(e, k, String(v)) }
    if (q.t === 'b') { type('boolean', { 'office:boolean-value': q.v === '1' || q.v === 'true' ? 'true' : 'false' }); say(q.v === '1' || q.v === 'true' ? 'TRUE' : 'FALSE'); return }
    if (q.t === 'e') { type('string', { 'office:string-value': '', 'calcext:value-type': 'error' }); if (q.f === null) this.set(e, 'table:formula', 'of:=' + q.v); say(q.v ?? ''); return }
    if (q.t === 'n') {
      const v = +q.v!, text = pattern ? this.show(pattern, v) : String(+v.toPrecision(10)), day = this.now1904 ? v + 1462 : v
      if (sort === 'date' && day >= -600000 && day < 2958466) { const ms = Math.round((day - 25569) * 86400000), d = new Date(ms).toISOString(); type('date', { 'office:date-value': /T00:00:00\.000Z/.test(d) ? d.slice(0, 10) : d.slice(0, 19) + (/\.000Z/.test(d) ? '' : d.slice(19, 23)) }) }
      else if (sort === 'time' && Math.abs(v) < 1e6) { const sec = Math.round(Math.abs(v) * 86400 * 1000) / 1000, h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), z = +(sec % 60).toFixed(3), p2 = (n: number) => String(n).padStart(2, '0'); type('time', { 'office:time-value': `${v < 0 ? '-' : ''}PT${p2(h)}H${p2(m)}M${p2(Math.floor(z))}${z % 1 ? String(z % 1).slice(1, 5) : ''}S` }) }
      else if (sort === 'percentage') type('percentage', { 'office:value': v }); else if (sort === 'currency') type('currency', { 'office:value': v, 'office:currency': /\[\$([A-Z]{3})/.exec(pattern)?.[1] ?? ({ '€': 'EUR', '£': 'GBP', '¥': 'JPY', '$': 'USD' } as Record<string, string>)[/[€£¥$](?!-)/.exec(pattern.replace(/\[\$/g, '['))?.[0] ?? '$'] })
      else type('float', { 'office:value': v }); say(text); return
    }
    type('string'); const v = q.v ?? ''
    if (q.f !== null) { if (/\n/.test(v)) this.set(e, 'office:string-value', v); say(...v.split('\n')); return }
    // Letters with looks of their own, line by line.
    const lines: { t: string; way: string }[][] = [[]], font = this.now.look(A.s); for (const part of q.rich ? kids(q.rich).filter((k) => k.localName === 'r').map((k) => ({ t: deep(k, 't').map((t) => t.textContent).join(''), way: this.letters(font, this.now.font(kid(k, 'rPr'))) })) : [{ t: v, way: '' }]) part.t.split(/\r?\n/).forEach((t, i) => { if (i) lines.push([]); if (t) lines.at(-1)!.push({ t, way: part.way }) })
    const a = url ? this.el('text:a', { 'xlink:href': url.startsWith('#') ? '#' + (placeOut(url.slice(1), this.out)?.replace(/^\$/, '') ?? url.slice(1)) : url, 'xlink:type': 'simple' }) : only && P && !/^(https?|mailto):/i.test(get(only, 'xlink:href')) && v ? (only.cloneNode(false) as Element) : null
    for (const l of lines) { const p = this.el('text:p'), to = a ? (a.cloneNode(false) as Element) : p; for (const t of l) to.append(...(t.way ? [this.el('text:span', { 'text:style-name': t.way }, ...this.spaced(t.t))] : this.spaced(t.t))); if (a && l.length) p.append(to); e.append(p) }
  }
  private letters(a: Look, b: Look): string { const t: Attrs = {}, ch = (k: string) => a[k] !== b[k] && !(b[k] === '' && k !== 'ink' && k !== 'va') && !(k === 'fs' && !b.fs); if (ch('ff')) t['style:font-name'] = String(b.ff); if (ch('fs')) t['fo:font-size'] = t['style:font-size-asian'] = t['style:font-size-complex'] = b.fs + 'pt'; if (ch('b')) t['fo:font-weight'] = b.b ? 'bold' : 'normal'; if (ch('i')) t['fo:font-style'] = b.i ? 'italic' : 'normal'; if (ch('u')) { t['style:text-underline-style'] = b.u ? 'solid' : 'none'; if (b.u) { t['style:text-underline-width'] = 'auto'; t['style:text-underline-color'] = 'font-color' } } if (ch('st')) t['style:text-line-through-style'] = b.st ? 'solid' : 'none'; if (ch('ink')) { if (b.ink) t['fo:color'] = b.ink; else t['style:use-window-font-color'] = 'true' } if (ch('va')) t['style:text-position'] = b.va === 'superscript' ? 'super 58%' : b.va === 'subscript' ? 'sub 58%' : '0% 100%'; return Object.keys(t).length ? this.span(t) : '' }
  private spaced(t: string): (Element | string)[] { const o: (Element | string)[] = []; for (const p of t.replace(/[\x00-\x08\x0b-\x1f]/g, '').split(/(\t|^ +| {2,}| +$)/)) if (p === '\t') o.push(this.el('text:tab')); else if (/^ +$/.test(p)) { const k = o.length && p.length > 1 && typeof o.at(-1) === 'string' ? 1 : 0; if (k) o.push(' '); o.push(this.el('text:s', { 'text:c': p.length - k > 1 ? p.length - k : undefined })) } else if (p) o.push(p); return o }
  private get now1904() { return yes(att(kid(this.now.wb, 'workbookPr'), 'date1904')) }
  /** Excel's lists that go by a name: a formula speaks of their columns. OpenDocument speaks of the cells. */
  private lists: { name: string; sheet: string; b: Box; cols: string[]; head: boolean; foot: boolean }[] | null = null
  private untable(f: string, s: Sheet, r: number): string {
    if (!f.includes('[') || !/[\p{L}_\\][\p{L}\p{N}_.\\]*\[|^\[|[^\]\p{L}\p{N}]\[[#@\p{L}]/u.test(f)) return f
    this.lists ??= this.now.sheets.flatMap((q) => [...q.side.pack.rels(q.path).values()].filter((x) => x.type === 'table' && q.side.pack.has(x.target)).flatMap((x) => { const t = q.side.pack.xml(x.target)!.documentElement, b = boxOf(att(t, 'ref') ?? ''); return b ? [{ name: att(t, 'displayName') ?? att(t, 'name') ?? '', sheet: q.name, b, cols: kids(kid(t, 'tableColumns')).map((c) => (att(c, 'name') ?? '').replace(/_x000a_/gi, '\n')), head: att(t, 'headerRowCount') !== '0', foot: +(att(t, 'totalsRowCount') ?? 0) > 0 }] : [] }))
    if (!this.lists.length) return f
    return f.split(/("(?:[^"]|"")*")/).map((p, i) => (i % 2 ? p : p.replace(/([\p{L}_\\][\p{L}\p{N}_.\\]*)?\[((?:[^\[\]]|\[(?:[^\[\]']|'.)*\])*)\]/gu, (all, n: string | undefined, inside: string) => {
      const t = n ? this.lists!.find((l) => l.name.toLowerCase() === n.toLowerCase()) : this.lists!.find((l) => l.sheet === s.name && l.b.r <= r && r <= l.b.r2); if (!t) return all
      const bits = inside.includes('[') ? [...inside.matchAll(/\[((?:[^\[\]']|'.)*)\]/g)].map((m) => m[1]) : inside ? [inside] : [], own = /^@/.test(inside) || bits.some((b) => /^#This Row$/i.test(b)), names = bits.filter((b) => b[0] !== '#').map((b) => b.replace(/^@/, '').replace(/'(.)/g, '$1')).filter(Boolean), part = (w: string) => bits.some((b) => b.toLowerCase() === w), a = t.b.r, z = t.b.r2
      const ix = names.map((x) => t.cols.findIndex((c) => c.toLowerCase() === x.toLowerCase())); if (ix.includes(-1)) return all
      const c = ix.length ? t.b.c + Math.min(...ix) : t.b.c, c2 = ix.length ? t.b.c + Math.max(...ix) : t.b.c2, r1 = own ? r : part('#all') || part('#headers') ? a : part('#totals') ? z : a + (t.head ? 1 : 0), r2 = own ? r : part('#all') || part('#totals') ? z : part('#headers') ? (part('#data') ? z - (t.foot ? 1 : 0) : a) : z - (t.foot ? 1 : 0)
      return `${t.sheet === s.name ? '' : quoted(t.sheet) + '!'}$${colName(c)}${own ? '' : '$'}${r1 + 1}${r1 === r2 && c === c2 ? '' : `:$${colName(c2)}${own ? '' : '$'}${r2 + 1}`}`
    }))).join('')
  }

  // ---- what may be typed
  private valid = new Map<Sheet, { b: Box; n: string }[]>(); private askedOf = new Map<Sheet, { b: Box; n: string }[]>()
  private asked(s: Sheet) { let l = this.askedOf.get(s); if (!l) this.askedOf.set(s, l = kids(kid(s.root, 'dataValidations')).flatMap((e) => (att(e, 'sqref') ?? '').split(' ').map(boxOf).filter((b): b is Box => !!b).map((b) => ({ b, n: mark(e) ?? '' })))); return l }
  private checks() {
    const sign = (e: Element) => JSON.stringify([...['type', 'operator', 'allowBlank', 'showDropDown', 'showInputMessage', 'showErrorMessage', 'errorStyle', 'errorTitle', 'error', 'promptTitle', 'prompt'].map((k) => { const v = att(e, k) ?? ''; return v === '0' || (k === 'operator' && v === 'between') ? '' : v }), kid(e, 'formula1')?.textContent ?? '', kid(e, 'formula2')?.textContent ?? '', /[A-Z]\d/.test(e.textContent ?? '') ? (att(e, 'sqref') ?? '').split(/[ :]/)[0] : '']), known = new Map<string, string>()
    for (const s of this.was.sheets) for (const e of kids(kid(s.root, 'dataValidations'))) { const k = s.from + sign(e); if (!known.has(k)) known.set(k, mark(e) ?? '') }
    let box = kids(this.body).find((e) => e.nodeName === 'table:content-validations')
    for (const s of this.now.sheets) {
      const l: { b: Box; n: string }[] = []; this.valid.set(s, l); const w = s.from === null ? null : this.way(this.o.grids[s.from]), still = !w || (w.still && w.name === w.g.name)
      for (const e of kids(kid(s.root, 'dataValidations'))) {
        const places = (att(e, 'sqref') ?? '').split(' ').map(boxOf).filter((b): b is Box => !!b); if (!places.length) continue
        let n = still ? known.get(s.from + sign(e)) ?? '' : ''; const old = !n && mark(e) ? this.o.checks.get(mark(e)!) : undefined
        if (!n) { n = this.named1('val'); if (!box) { box = this.el('table:content-validations'); const at = kids(this.body).find((k) => /^table:(label-ranges|table|named-expressions|database-ranges)$/.test(k.nodeName)); if (at) at.before(box); else this.body.append(box) } box.append(this.check(e, n, this.out(s.name), places[0], old)); known.set(s.from + sign(e), n); this.touched = true }
        for (const b of places) l.push({ b, n })
      }
    }
  }
  private valids: Set<string> | null = null
  private named1(stem: string) { this.valids ??= new Set([...this.o.checks.keys()]); let i = 1; while (this.valids.has(stem + i)) i++; this.valids.add(stem + i); return stem + i }
  private check(e: Element, name: string, sheet: string, top: Box, old?: Element): Element {
    const t = att(e, 'type') ?? 'none', f = (n: string) => formulaOut(kid(e, n)?.textContent ?? '', this.out), op = att(e, 'operator') ?? 'between', sign: Record<string, string> = { equal: '=', notEqual: '!=', lessThan: '<', lessThanOrEqual: '<=', greaterThan: '>', greaterThanOrEqual: '>=' }, a = f('formula1'), b = f('formula2')
    const say = (c: string) => (op === 'between' ? `${c}-is-between(${a},${b})` : op === 'notBetween' ? `${c}-is-not-between(${a},${b})` : `${c}()${sign[op] ?? '='}${a}`), list = /^"(.*)"$/s.exec(kid(e, 'formula1')?.textContent ?? '')
    const cond = t === 'list' ? `cell-content-is-in-list(${list ? list[1].replace(/""/g, '"').split(',').map((x) => `"${x.trim().replace(/"/g, '""')}"`).join(';') : a})` : t === 'custom' ? `is-true-formula(${a})` : t === 'textLength' ? say('cell-content-text-length') : t === 'none' || t === 'any' ? '' : `cell-content-is-${{ whole: 'whole-number', decimal: 'decimal-number', date: 'date', time: 'time' }[t] ?? 'decimal-number'}() and ${say('cell-content')}`
    const said = (n: string, title: string, text: string, on: string, more: Attrs = {}) => (att(e, title) || att(e, text) || yes(att(e, on)) ? [this.el('table:' + n, { ...more, 'table:title': att(e, title) || undefined, 'table:display': yes(att(e, on)) ? 'true' : 'false' }, ...(att(e, text) ?? '').split('\n').filter(Boolean).map((l) => this.el('text:p', {}, l)))] : []), q = /^[\p{L}_][\p{L}\p{N}_]*$/u.test(sheet) ? sheet : `'${sheet.replace(/'/g, "''")}'`
    return this.el('table:content-validation', { 'table:name': name, 'table:condition': cond ? 'of:' + cond : undefined, 'table:allow-empty-cell': yes(att(e, 'allowBlank')) ? 'true' : 'false', 'table:display-list': t === 'list' ? (yes(att(e, 'showDropDown')) ? 'none' : /^unsorted|^sort/.test(get(old, 'table:display-list')) ? get(old, 'table:display-list') : 'unsorted') : undefined, 'table:base-cell-address': `${q}.${colName(top.c)}${top.r + 1}` }, ...said('help-message', 'promptTitle', 'prompt', 'showInputMessage'), ...said('error-message', 'errorTitle', 'error', 'showErrorMessage', { 'table:message-type': att(e, 'errorStyle') ?? 'stop' }))
  }

  // ---- rules that color cells
  private rules(s: Sheet, was: Sheet | null, g: Grid | null, table: Element) {
    const all = (x: Sheet | null) => kids(x?.root).filter((e) => e.localName === 'conditionalFormatting'), sign = (x: Sheet | null) => all(x).map((e) => `${att(e, 'sqref')}${kids(e).map((r) => this.ruleSign(r, x!.side)).join()}`).join('|'), w = g ? this.way(g) : null
    if (sign(s) === sign(was) && (!w || (w.still && w.name === g!.name))) return
    let box = kids(table).find((e) => e.nodeName === 'calcext:conditional-formats'); const list = all(s).map((e) => ({ at: att(e, 'sqref') ?? '', rules: kids(e).filter((r) => r.localName === 'cfRule') })).sort((a, b) => Math.min(...a.rules.map((r) => +(att(r, 'priority') ?? 0))) - Math.min(...b.rules.map((r) => +(att(r, 'priority') ?? 0))))
    const before = new Map<string, string>(); for (const e of all(was)) for (const r of kids(e)) if (mark(r)) before.set(mark(r)!, this.ruleSign(r, this.was))
    if (!box && g) for (const d of [this.d, this.named]) for (const m of [...(d?.getElementsByTagName('style:map') ?? [])]) if (get(m.parentElement, 'style:family') === 'table-cell') { m.remove(); if (d === this.named) this.styled = true }
    if (!box) { if (!list.length) return; box = this.el('calcext:conditional-formats'); table.append(box) }
    const name = this.out(s.name), q = /^[\p{L}_][\p{L}\p{N}_]*$/u.test(name) ? name : `'${name.replace(/'/g, "''")}'`, out: { at: string; el: Element }[] = []
    for (const { at, rules } of list) {
      const boxes = at.split(' ').map(boxOf).filter((b): b is Box => !!b); if (!boxes.length) continue; const base = `${q}.${colName(boxes[0].c)}${boxes[0].r + 1}`; let to = out.at(-1)?.at === at ? out.at(-1)!.el : null
      for (const r of rules) {
        const m = mark(r), old = m === null ? undefined : this.o.rules[+m], el = old && before.get(m!) === this.ruleSign(r, this.now) ? this.again(old, base) : this.rule(r, s, base); if (!el) continue
        if (!to) { to = this.el('calcext:conditional-format', { 'calcext:target-range-address': boxes.map((b) => `${q}.${colName(b.c)}${b.r + 1}:${q}.${colName(b.c2)}${b.r2 + 1}`).join(' ') }); out.push({ at, el: to }) } to.append(el)
      }
    }
    box.replaceChildren(...out.map((x) => x.el)); if (!out.length) box.remove()
  }
  private ruleSign(r: Element, side: Side): string { const c = r.cloneNode(true) as Element; for (const k of ['priority', 'dxfId', 'id']) c.removeAttribute(k); c.removeAttributeNS(VEIN, 'o'); kid(c, 'extLst')?.remove(); const dx = att(r, 'dxfId'); return canon(c) + (dx === null ? '' : canon(kids(kid(side.styles, 'dxfs'))[+dx] ?? r)) }
  private again(old: Element, base: string): Element {
    if (old.nodeName !== 'style:map') { const e = this.d.importNode(old, true) as Element; if (e.hasAttribute('calcext:base-cell-address')) this.set(e, 'calcext:base-cell-address', base); return e }
    const c = get(old, 'style:condition').replace(/^cell-content\(\)\s*/, '').replace(/^cell-content-is-not-between/, 'not-between').replace(/^cell-content-is-between/, 'between').replace(/^is-true-formula/, 'formula-is'); return this.el('calcext:condition', { 'calcext:apply-style-name': get(old, 'style:apply-style-name'), 'calcext:value': c, 'calcext:base-cell-address': base })
  }
  private dxfs = new Map<string, string>()
  /** What a rule changes about a cell, as a style of its own among the named ones. */
  private dxf(n: string | null): string {
    const e = n === null ? null : kids(kid(this.now.styles, 'dxfs'))[+n] ?? null, key = e ? canon(e) : '', had = this.dxfs.get(key); if (had) return had; if (!this.named) return 'Default'
    const S = kids(this.named.documentElement).find((x) => x.nodeName === 'office:styles')!, name = this.fresh('ConditionalStyle_'), s = this.named.createElementNS(ODF.style, 'style:style'); for (const [k, v] of [['name', name], ['family', 'table-cell'], ['parent-style-name', 'Default']]) s.setAttributeNS(ODF.style, 'style:' + k, v); S.append(s)
    const none: Look = { ff: '', fs: 0, b: -1, i: -1, u: -1, st: -1, ink: '', va: '', fill: '', left: '', right: '', top: '', bottom: '', dd: '', du: '', nf: '', ha: '', al: '', wrap: 0, shrink: 0, turn: 0, ind: 0 }, f = kid(e, 'font'), own = this.now.font(f), has = (k: string) => !!kid(f, k), fill = kid(kid(e, 'fill'), 'patternFill')
    this.restyle('Default', none, { ...none, ...(has('b') && { b: own.b }), ...(has('i') && { i: own.i }), ...(has('u') && { u: own.u }), ...(has('strike') && { st: own.st }), ink: own.ink, fill: this.now.color(kid(fill, 'bgColor')) ?? this.now.color(kid(fill, 'fgColor')) ?? '', ...this.now.edges(kid(e, 'border')), nf: att(kid(e, 'numFmt'), 'formatCode') ?? '' }, s)
    this.styled = true; this.dxfs.set(key, name); return name
  }
  private rule(r: Element, s: Sheet, base: string): Element | null {
    const t = att(r, 'type') ?? '', f = kids(r).filter((k) => k.localName === 'formula').map((k) => formulaOut(k.textContent ?? '', this.out)), q = `"${(att(r, 'text') ?? '').replace(/"/g, '""')}"`, cond = (v: string) => this.el('calcext:condition', { 'calcext:apply-style-name': this.dxf(att(r, 'dxfId')), 'calcext:value': v, 'calcext:base-cell-address': base }), n = att(r, 'rank') ?? '10'
    const entry = (v: Element, name: string, more: Attrs = {}) => { const k = att(v, 'type') ?? 'num', x = att(v, 'val') ?? kid(v, 'f')?.textContent ?? ''; return this.el(name, { 'calcext:value': k === 'formula' ? formulaOut(x, this.out) : x || '0', 'calcext:type': { min: 'minimum', max: 'maximum', num: 'number', percent: 'percent', percentile: 'percentile', formula: 'formula', autoMin: 'auto-minimum', autoMax: 'auto-maximum' }[k] ?? 'number', ...more }) }
    switch (t) {
      case 'cellIs': { const op = att(r, 'operator') ?? 'equal'; return cond(op === 'between' ? `between(${f[0]},${f[1]})` : op === 'notBetween' ? `not-between(${f[0]},${f[1]})` : ({ equal: '=', notEqual: '!=', lessThan: '<', lessThanOrEqual: '<=', greaterThan: '>', greaterThanOrEqual: '>=' }[op] ?? '=') + f[0]) }
      case 'expression': return cond(`formula-is(${f[0]})`); case 'duplicateValues': return cond('duplicate'); case 'uniqueValues': return cond('unique')
      case 'top10': return cond(`${yes(att(r, 'bottom')) ? 'bottom' : 'top'}-${yes(att(r, 'percent')) ? 'percent' : 'elements'}(${n})`)
      case 'aboveAverage': return cond(`${att(r, 'aboveAverage') === '0' ? 'below' : 'above'}-${yes(att(r, 'equalAverage')) ? 'equal-' : ''}average`)
      case 'beginsWith': return cond(`begins-with(${q})`); case 'endsWith': return cond(`ends-with(${q})`); case 'containsText': return cond(`contains-text(${q})`); case 'notContainsText': return cond(`not-contains-text(${q})`); case 'containsErrors': return cond('is-error'); case 'notContainsErrors': return cond('is-no-error')
      case 'containsBlanks': case 'notContainsBlanks': return f[0] ? cond(`formula-is(${f[0]})`) : null
      case 'timePeriod': return this.el('calcext:date-is', { 'calcext:style': this.dxf(att(r, 'dxfId')), 'calcext:date': DAYS_OUT[att(r, 'timePeriod') ?? 'today'] ?? 'today' })
      case 'colorScale': { const c = kid(r, 'colorScale'), v = kids(c).filter((k) => k.localName === 'cfvo'), ink = kids(c).filter((k) => k.localName === 'color'); return this.el('calcext:color-scale', {}, ...v.map((k, i) => entry(k, 'calcext:color-scale-entry', { 'calcext:color': this.now.color(ink[i]) ?? '#ffffff' }))) }
      case 'dataBar': { const c = kid(r, 'dataBar'), v = kids(c).filter((k) => k.localName === 'cfvo'); return this.el('calcext:data-bar', { 'calcext:positive-color': this.now.color(kid(c, 'color')) ?? '#638ec6', 'calcext:negative-color': '#ff0000', 'calcext:max-length': '100', 'calcext:show-value': att(c, 'showValue') === '0' ? 'false' : undefined, 'calcext:axis-color': '#000000' }, ...v.map((k) => entry(k, 'calcext:formatting-entry'))) }
      case 'iconSet': { const c = kid(r, 'iconSet'); return this.el('calcext:icon-set', { 'calcext:icon-set-type': att(c, 'iconSet') ?? '3TrafficLights1', 'calcext:show-value': att(c, 'showValue') === '0' ? 'false' : undefined }, ...kids(c).filter((k) => k.localName === 'cfvo').map((k) => entry(k, 'calcext:formatting-entry'))) }
    }
    return null
  }

  // ---- names, filters, views
  private part(name: string, before: RegExp): Element { let e = kids(this.body).find((k) => k.nodeName === name); if (!e) { e = this.el(name); const at = kids(this.body).find((k) => before.test(k.nodeName)); if (at) at.before(e); else this.body.append(e) } return e }
  private names() {
    const read = (s: Side) => kids(kid(s.wb, 'definedNames')).map((e) => { const l = att(e, 'localSheetId'), sh = l === null ? null : s.sheets.find((x) => x.node === kids(kid(s.wb, 'sheets'))[+l]) ?? null; return { e, name: att(e, 'name') ?? '', f: e.textContent ?? '', at: l === null ? null : sh, lost: l !== null && !sh, m: mark(e) } }).filter((x) => !x.lost), was = read(this.was), now = read(this.now), plain = (x: { name: string }) => !x.name.startsWith('_xlnm')
    // What is printed is an attribute of its sheet.
    const tables = kids(this.body).filter((e) => e.nodeName === 'table:table')
    for (const s of this.now.sheets) { const p = (l: typeof now, q: Sheet | null) => l.find((x) => x.name === '_xlnm.Print_Area' && x.at === q)?.f ?? '', a = p(now, s), b = s.from === null ? '' : p(was, this.was.sheets[s.from]); if (a === b && !this.o.fresh) continue; const t = tables[this.now.sheets.indexOf(s)], v = (a.match(/(?:'(?:[^']|'')*'|[^,'])+/g) ?? []).map((x) => placeOut(x, this.out, true)?.replace(/\$/g, '')).filter(Boolean).join(' '); if (v !== get(t, 'table:print-ranges')) { this.set(t, 'table:print-ranges', v || null); this.touched = true } }
    const sign = (l: typeof now, side: Side) => l.filter(plain).map((x) => [x.name, x.at ? side.sheets.indexOf(x.at) : '', x.f.replace(/\$/g, '')].join()).sort().join('|')
    if (sign(was, this.was) === sign(now, this.now) && [...this.ways].every(([n, w]) => w.name === n)) return
    const boxOf1 = (t: Element | null) => { const at = t ?? this.body; return kids(at).find((k) => k.nodeName === 'table:named-expressions') }, scopes: [Element | null, Sheet | null][] = [[null, null], ...this.now.sheets.map((s, i): [Element, Sheet] => [tables[i], s])]
    for (const [t, s] of scopes) {
      const l = now.filter((x) => plain(x) && x.at === s); let box = boxOf1(t); if (!box && !l.length) continue
      const had = new Map(kids(box).map((e) => [get(e, 'table:name'), e])), next = l.map((x) => {
        const old = had.get(x.name), w = was.find((y) => y.name === x.name && y.m === x.m && x.m !== null), base = `$${this.sheetWord(s ? this.out(s.name) : this.out(this.now.sheets[0].name))}.$A$1`; if (old && w && w.f.replace(/\$/g, '') === x.f.replace(/\$/g, '')) { const src = this.o.named[+x.m!], f = src && get(src, 'table:expression'); if (f) { const q = formulaOut(x.f, this.out); if (formulaIn(get(old, 'table:expression'), (n) => n) !== formulaIn(q, (n) => n)) this.set(old, 'table:expression', q) } return old }
        const p = placeOut(x.f.replace(/^(.*!)([^!]*)$/, (_, a, b) => a + b.replace(/\$?([A-Z]+)\$?(\d+)/gi, '$$$1$$$2')), this.out); return p && x.f.includes('!') && !p.includes('#') ? this.el('table:named-range', { 'table:name': x.name, 'table:base-cell-address': get(old, 'table:base-cell-address') || base, 'table:cell-range-address': p }) : this.el('table:named-expression', { 'table:name': x.name, 'table:base-cell-address': get(old, 'table:base-cell-address') || base, 'table:expression': formulaOut(this.untable(x.f, s ?? this.now.sheets[0], 0), this.out) })
      })
      if (!box) { box = this.el('table:named-expressions'); if (t) { const at = kids(t).find((k) => k.nodeName === 'calcext:conditional-formats'); if (at) at.before(box); else t.append(box) } else this.part('table:named-expressions', /^table:(database-ranges|data-pilot-tables|consolidation|dde-links)$/), box = boxOf1(t)! }
      box.replaceChildren(...next); this.touched = true
    }
  }
  private sheetWord(n: string) { return /^[\p{L}_][\p{L}\p{N}_]*$/u.test(n) ? n : `'${n.replace(/'/g, "''")}'` }
  private filters() {
    for (const s of this.now.sheets) {
      const g = s.from === null ? null : this.o.grids[s.from], a = kid(s.root, 'autoFilter'), b = g ? kid(this.was.sheets[s.from!].root, 'autoFilter') : null, w = g ? this.way(g) : null
      const old = g && this.o.filters.get(g.name), mine = old ? this.ranges().find((e) => get(e, 'table:name') === get(old, 'table:name')) : undefined
      if ((a ? canon(a) : '') !== (b ? canon(b) : '') || (g && w && !w.still && a)) {
        this.touched = true; if (!a) { if (mine) { if (/^__Anon/.test(get(mine, 'table:name'))) mine.remove(); else { this.set(mine, 'table:display-filter-buttons', null); kid(mine, 'filter')?.remove() } } continue }
        const x = boxOf(att(a, 'ref') ?? '')!, q = this.sheetWord(this.out(s.name)), at = `${q}.${colName(x.c)}${x.r + 1}:${q}.${colName(x.c2)}${x.r2 + 1}`, e = mine ?? this.el('table:database-range', { 'table:name': this.dbName() }); if (!mine) this.part('table:database-ranges', /^table:(data-pilot-tables|consolidation|dde-links)$/).append(e)
        this.set(e, 'table:target-range-address', at); this.set(e, 'table:display-filter-buttons', 'true'); const inner = (y: Element | null) => kids(y).map((k) => canon(k)).join(); if (!mine || inner(a) !== inner(b)) { kid(e, 'filter')?.remove(); const f = this.filter(a); if (f) e.prepend(f) }
      }
      if (this.o.fresh) for (const r of s.side.pack.rels(s.path).values()) if (r.type === 'table' && s.side.pack.has(r.target)) { const t = s.side.pack.xml(r.target)!.documentElement, x = boxOf(att(t, 'ref') ?? ''), q = this.sheetWord(this.out(s.name)), af = kid(t, 'autoFilter'); if (!x) continue; if (+(att(t, 'totalsRowCount') ?? 0)) x.r2--; const e = this.el('table:database-range', { 'table:name': att(t, 'displayName') ?? att(t, 'name') ?? 'Table', 'table:target-range-address': `${q}.${colName(x.c)}${x.r + 1}:${q}.${colName(x.c2)}${x.r2 + 1}`, 'table:display-filter-buttons': af ? 'true' : undefined, 'table:contains-header': att(t, 'headerRowCount') === '0' ? 'false' : undefined }), f = af && this.filter(af); if (f) e.append(f); this.part('table:database-ranges', /^table:(data-pilot-tables|consolidation|dde-links)$/).append(e) }
    }
  }
  private ranges() { return kids(kids(this.body).find((k) => k.nodeName === 'table:database-ranges')) }
  private dbName() { const had = new Set(this.ranges().map((e) => get(e, 'table:name'))); let i = 0; while (had.has('__Anonymous_Sheet_DB__' + i)) i++; return '__Anonymous_Sheet_DB__' + i }
  private filter(a: Element): Element | null {
    const parts: Element[] = [], cond = (n: string, op: string, v: string, text = false) => this.el('table:filter-condition', { 'table:field-number': n, 'table:value': v, 'table:operator': op, 'table:data-type': !text && v !== '' && !isNaN(+v) ? 'number' : undefined })
    for (const c of kids(a).filter((k) => k.localName === 'filterColumn')) {
      const n = att(c, 'colId') ?? '0', f = kid(c, 'filters'), q = kid(c, 'customFilters'), top = kid(c, 'top10')
      if (f) { const v = kids(f).filter((k) => k.localName === 'filter').map((k) => att(k, 'val') ?? ''); if (yes(att(f, 'blank'))) v.push(''); if (v.length === 1) parts.push(cond(n, '=', v[0], true)); else if (v.length) { const e = cond(n, '=', v[0], true); e.append(...v.map((x) => this.el('table:filter-set-item', { 'table:value': x }))); parts.push(e) } }
      else if (q) { const l = kids(q).map((k) => { const o = att(k, 'operator') ?? 'equal', v = att(k, 'val') ?? '', w = /^(\*?)(.*?)(\*?)$/s.exec(v)!, word = (w[1] || w[3]) && v !== '*' ? (w[1] && w[3] ? 'contains' : w[3] ? 'begins-with' : 'ends-with') : ''; return word && /qual$/.test(o) && !/Than/.test(o) ? cond(n, (o === 'notEqual' ? '!' : '') + word, w[2], true) : v.trim() === '' ? cond(n, o === 'notEqual' ? '!empty' : 'empty', '') : cond(n, { equal: '=', notEqual: '!=', lessThan: '<', lessThanOrEqual: '<=', greaterThan: '>', greaterThanOrEqual: '>=' }[o] ?? '=', v) }); if (l.length > 1 && !yes(att(q, 'and'))) parts.push(this.el('table:filter-or', {}, ...l)); else parts.push(...l) }
      else if (top) parts.push(cond(n, (att(top, 'top') === '0' ? 'bottom ' : 'top ') + (yes(att(top, 'percent')) ? 'percent' : 'values'), att(top, 'val') ?? '10'))
    }
    return parts.length ? this.el('table:filter', {}, parts.length > 1 ? this.el('table:filter-and', {}, ...parts) : parts[0]) : null
  }
  /** Frozen rows, zoom and grid lines stand in the settings. */
  private views() {
    const read = (s: Sheet | null) => { const v = kids(kid(s?.root, 'sheetViews'))[0], p = kid(v, 'pane'), f = /frozen/i.test(att(p, 'state') ?? ''); return { x: f ? +(att(p, 'xSplit') ?? 0) : 0, y: f ? +(att(p, 'ySplit') ?? 0) : 0, grid: att(v, 'showGridLines') !== '0', zoom: +(att(v, 'zoomScale') ?? 100) } }
    const P = 'settings.xml', d = this.zip.has(P) ? this.zip.xml(P) : null; if (!d) return; let any = false
    const E = (n: string, name: string | null, type?: string, t?: string) => { const e = d.createElementNS(ODF.config, 'config:' + n); if (name !== null) e.setAttributeNS(ODF.config, 'config:name', name); if (type) e.setAttributeNS(ODF.config, 'config:type', type); if (t !== undefined) e.textContent = t; return e }
    let map = [...d.getElementsByTagName('config:config-item-map-named')].find((e) => get(e, 'config:name') === 'Tables')
    const entry = (n: string) => kids(map).find((e) => get(e, 'config:name') === n), names = new Map<Element, string>()
    for (const [n, w] of this.ways) if (w.name !== n) { const e = entry(n); if (e) { any = true; if (w.name === null) e.remove(); else names.set(e, w.name) } for (const a of d.getElementsByTagName('config:config-item')) if (get(a, 'config:name') === 'ActiveTable' && a.textContent === n) { a.textContent = w.name ?? this.out(this.now.sheets[0].name); any = true } } for (const [e, n] of names) e.setAttributeNS(ODF.config, 'config:name', n)
    for (const s of this.now.sheets) {
      const a = read(s), b = read(s.from === null ? null : this.was.sheets[s.from]), name = this.out(s.name); if (JSON.stringify(a) === JSON.stringify(b)) continue; any = true
      if (!map) { let set = [...d.getElementsByTagName('config:config-item-set')].find((e) => get(e, 'config:name') === 'ooo:view-settings'); if (!set) { set = E('config-item-set', 'ooo:view-settings'); let box = kid(d.documentElement, 'settings'); if (!box) { box = d.createElementNS(ODF.office, 'office:settings'); d.documentElement.append(box) } box.prepend(set) } let ix = kids(set).find((e) => get(e, 'config:name') === 'Views'); if (!ix) { ix = E('config-item-map-indexed', 'Views'); set.append(ix) } let en = kids(ix)[0]; if (!en) { en = E('config-item-map-entry', null); en.append(E('config-item', 'ViewId', 'string', 'view1')); ix.append(en) } map = E('config-item-map-named', 'Tables'); en.append(map) }
      let e = entry(name); if (!e) { e = E('config-item-map-entry', name); map.append(e) }
      const put = (k: string, type: string, v: string) => { let i = kids(e).find((x) => get(x, 'config:name') === k); if (!i) { i = E('config-item', k, type); e!.append(i) } i.textContent = v }
      if (a.x !== b.x || a.y !== b.y) { put('HorizontalSplitMode', 'short', a.x ? '2' : '0'); put('VerticalSplitMode', 'short', a.y ? '2' : '0'); put('HorizontalSplitPosition', 'int', String(a.x)); put('VerticalSplitPosition', 'int', String(a.y)); put('ActiveSplitRange', 'short', a.x && a.y ? '3' : a.y ? '2' : a.x ? '1' : '2'); put('PositionLeft', 'int', '0'); put('PositionRight', 'int', String(a.x)); put('PositionTop', 'int', '0'); put('PositionBottom', 'int', String(a.y)) }
      if (a.grid !== b.grid) put('ShowGrid', 'boolean', String(a.grid)); if (a.zoom !== b.zoom) { put('ZoomType', 'short', '0'); put('ZoomValue', 'int', String(a.zoom)) }
    }
    if (any) this.zip.put(P, d)
  }
  /** One that nobody changed stays as it is, in its new place. */
  private pivots(had: Element[]) {
    const now = pivotsOf(this.now.pack, mark), was = pivotsOf(this.was.pack, mark), stays = new Set(now.map((q) => q.n)); let box = kids(this.body).find((k) => k.nodeName === 'table:data-pilot-tables')
    for (const q of now) if (q.n === null) {
      let e: Element; try { e = pivotOut(q.p, q.data(), (n, a, ...k) => this.el(n, a, ...k), this.out, this.show, this.lost) } catch { this.lost?.add('some pivot tables (their numbers stay)'); continue }
      const like = this.now.pack.xml(q.p.from!)!.documentElement.getAttributeNS(VEIN, 'like'), old = like ? had[+like] : undefined; this.touched = true; if (old?.parentElement && !stays.has(+like!)) { old.replaceWith(e); stays.add(+like!); continue }
      if (!box) { box = this.el('table:data-pilot-tables'); const next = kids(this.body).find((k) => /^table:(consolidation|dde-links)$/.test(k.nodeName)); this.body.insertBefore(box, next ?? null) } box.append(e)
    }
    for (const q of was) if (!stays.has(q.n)) { had[q.n!]?.remove(); this.touched = true } if (box && !kids(box).length) box.remove()
    this.fresh0()
  }
  private fresh0() { if (this.o.fresh && this.now.pack.order.some((p) => /ctrlProp\d*\.xml$/.test(p))) this.lost?.add('form controls'); }

  // ---- pictures, shapes and charts
  private added = 0
  private art(s: Sheet, was: Sheet | null, g: Grid | null): { now: { r: number; c: number; el: Element; sign: string }[]; was: [number, string][] } {
    const now: { r: number; c: number; el: Element; sign: string }[] = [], old: [number, string][] = [], hosts = new Map<number, { r: number; c: number }>(), before = new Map((was?.drawn ?? []).map((x) => [x.n!, x])), seen = new Set<number>()
    // Where each one hangs in the file.
    if (g) for (const q of g.rows) for (const c of g.cells.get(q.el) ?? cellsOf(q.el)) for (const k of kids(c.el)) if (DRAWN.test(k.nodeName)) { const n = this.o.draws.indexOf(k); if (n >= 0) { hosts.set(n, { r: q.at, c: c.at }); old.push([q.at, `d${c.at}=${n}`]) } else { old.push([q.at, `d${c.at}=?${kids(c.el).indexOf(k)}`]); const w = this.way(g), r = w.still ? q.at : w.row(q.at), cc = w.still ? c.at : w.col(c.at); if (r !== null && cc !== null) now.push({ r, c: cc, el: this.d.importNode(k, true) as Element, sign: `?${kids(c.el).indexOf(k)}` }) } }
    const shapes = kids(g?.el).find((e) => e.nodeName === 'table:shapes'), w = g ? this.way(g) : null, still = !w || (w.still && w.name === g!.name)
    const spot = (e: Element | null) => { const n = (k: string) => +(kid(e, k)?.textContent ?? 0); return { c: n('col'), x: n('colOff'), r: n('row'), y: n('rowOff') } }, at = (a: Element) => { const f = kid(a, 'from'), t = kid(a, 'to'), x = kid(a, 'ext'), p = kid(a, 'pos'); return { from: f ? spot(f) : null, to: t ? spot(t) : null, loose: att(a, 'editAs') === 'oneCell', w: +(att(x, 'cx') ?? 0), h: +(att(x, 'cy') ?? 0), x: +(att(p, 'x') ?? 0), y: +(att(p, 'y') ?? 0) } }
    const inside = (b: Element, side: Side, p: string) => { const c = b.cloneNode(true) as Element; for (const x of [...deep(c, 'xfrm'), ...deep(c, 'cNvPr')]) x.remove(); const r = deep(b, 'chart').find((x) => att(x, 'id')), t = r ? side.pack.rels(p).get(att(r, 'id') ?? '')?.target : ''; for (const x of deep(c, 'blip')) { const q = side.pack.rels(p).get(att(x, 'embed') ?? '')?.target ?? ''; x.removeAttributeNS(NS.r, 'embed'); x.setAttribute('of', q) } for (const x of deep(c, 'chart')) x.removeAttributeNS(NS.r, 'id'); return canon(c) + (t ? side.pack.text(t) : '') }
    const pNow = s.part('drawing'), pWas = was?.part('drawing') ?? ''
    for (const q of s.drawn) {
      const a = at(q.a), m = q.n !== null && before.has(q.n) && !seen.has(q.n) ? q.n : null, b = m === null ? null : before.get(m)!, a0 = b && at(b.a), host = m === null ? undefined : hosts.get(m), content = !b || inside(q.body, this.now, pNow) !== inside(b.body, this.was, pWas)
      if (m !== null) seen.add(m)
      // A copy of one the file already has starts as that one, so what the workbook cannot show goes along.
      const like = m === null && q.n !== null ? this.origin(q.n) : null
      let el: Element | null = m !== null ? (this.d.importNode(this.o.draws[m], true) as Element) : like ? this.twin(q.n!) : null; const rot = (x: Element | undefined) => { const f = deep(x, 'xfrm')[0]; return [att(f, 'rot') ?? '0', att(f, 'flipH') ?? '0', att(f, 'flipV') ?? '0'].join() }
      if (like ? inside(q.body, this.now, pNow) !== inside(like.body, this.was, like.part) : content || !el) { const n = this.drawing(q.body, el, b?.body ?? like?.body ?? null, pNow, like?.part ?? pWas, like ? q.n : m); if (!n) { if (!el) continue } else el = n } if (!el) continue
      const nr = host && w ? (w.still ? host.r : w.row(host.r)) : null, nc = host && w ? (w.still ? host.c : w.col(host.c)) : null, turned = !!b && rot(q.body) !== rot(b.body)
      // It went along with its cell, or it did not move at all.
      const along = b && a0 && !turned && (host ? nr !== null && nc !== null && a.from && a0.from && a.from.r - a0.from.r === nr - host.r && a.from.c - a0.from.c === nc - host.c && near(a.from.x, a0.from.x) && near(a.from.y, a0.from.y) && (a.to && a0.to ? a.to.r - a.from.r === a0.to.r - a0.from.r && a.to.c - a.from.c === a0.to.c - a0.from.c && near(a.to.x, a0.to.x) && near(a.to.y, a0.to.y) : near(a.w, a0.w) && near(a.h, a0.h)) : !a.from && !a0.from && near(a.x, a0.x) && near(a.y, a0.y) && near(a.w, a0.w) && near(a.h, a0.h))
      if (along) { let grew = false; if (host) { if (!still && a.to && el.hasAttribute('table:end-cell-address')) { const e0 = boxOf(get(this.o.draws[m!], 'table:end-cell-address').split('.').pop() ?? ''); if (e0) this.set(el, 'table:end-cell-address', `${this.sheetWord(this.out(s.name))}.${colName(e0.c + nc! - host.c)}${e0.r + nr! - host.r + 1}`) }
        if (a.to && a0!.to && rot(q.body).startsWith('0,') && el.hasAttribute('svg:width')) { const k = this.span2(s, a.from!, a.to), k0 = this.span2(was!, a0!.from!, a0!.to); if (!near(k.w, k0.w)) { this.set(el, 'svg:width', pt(k.w)); grew = true } if (!near(k.h, k0.h)) { this.set(el, 'svg:height', pt(k.h)); grew = true } } now.push({ r: nr!, c: nc!, el, sign: content || grew ? 'x' : String(m) }) } else now.push({ r: -1, c: -1, el, sign: content ? 'x' : String(m) }); continue }
      const size = a.from && a.to ? this.span2(s, a.from, a.to) : { w: a.w, h: a.h }; this.seat(el, a.from ? a.from.x : a.x, a.from ? a.from.y : a.y, size.w, size.h, q.body, turned || !b)
      for (const k of ['table:end-cell-address', 'table:end-x', 'table:end-y']) this.set(el, k, null); if (a.to && !a.loose) { this.set(el, 'table:end-cell-address', `${this.sheetWord(this.out(s.name))}.${colName(a.to.c)}${a.to.r + 1}`); this.set(el, 'table:end-x', pt(a.to.x)); this.set(el, 'table:end-y', pt(a.to.y)) }
      if (!b) this.set(el, 'draw:z-index', String(this.o.draws.length + this.added++))
      now.push({ r: a.from ? a.from.r : -1, c: a.from ? a.from.c : -1, el, sign: 'x' })
    }
    // What the workbook could not show keeps its place on the sheet.
    for (const k of kids(shapes)) if (DRAWN.test(k.nodeName) && !before.has(this.o.draws.indexOf(k))) now.push({ r: -1, c: -1, el: this.d.importNode(k, true) as Element, sign: '' })
    return { now, was: old }
  }
  private origin(n: number): { body: Element; part: string } | null { for (const s of this.was.sheets) { const q = s.drawn.find((x) => x.n === n); if (q) return { body: q.body, part: s.part('drawing') } } return null }
  private twin(n: number): Element {
    const el = this.d.importNode(this.o.draws[n], true) as Element; for (const e of [el, ...el.getElementsByTagName('*')]) for (const k of ['xml:id', 'draw:id']) e.removeAttribute(k)
    for (const ob of [...el.getElementsByTagName('draw:object'), ...el.getElementsByTagName('draw:object-ole')]) {
      const from = get(ob, 'xlink:href').replace(/^\.\//, '').replace(/\/$/, ''); if (!from) continue; const to = this.room(), had = [...this.zip.order].filter((p) => p.startsWith(from + '/')); if (!had.length) continue
      for (const p of had) { this.zip.put(to + p.slice(from.length), this.zip.files[p]); const x = to + p.slice(from.length); this.fileList.push([x, x.endsWith(".xml") ? "text/xml" : mime(x)]) } this.fileList.push([to + '/', this.typeOf(from + '/') || 'application/vnd.oasis.opendocument.chart']); this.set(ob, 'xlink:href', './' + to)
    }
    return el
  }
  private room(): string { let i = 1; while (this.zip.order.some((p) => p.startsWith(`Object ${i}/`) || p === `Object ${i}`)) i++; return 'Object ' + i }
  private typeOf(path: string): string { const M = 'META-INF/manifest.xml'; return this.zip.has(M) ? get(kids(this.zip.xml(M)!.documentElement).find((e) => get(e, 'manifest:full-path') === path) ?? null, 'manifest:media-type') : '' }
  private span2(s: Sheet, f: { c: number; r: number; x: number; y: number }, t: { c: number; r: number; x: number; y: number }) { const cols = s.cols; let w = t.x - f.x, h = t.y - f.y; for (let c = f.c; c < t.c; c++) { const k = cols.find((x) => x.c <= c && c <= x.c2); w += (k?.hidden ? 0 : k?.px ?? s.wide) * 9525 } for (let r = f.r; r < t.r; r++) { const k = s.rows.get(r); h += (k?.hidden ? 0 : k?.px ?? s.usual) * 9525 } return { w: Math.max(0, w), h: Math.max(0, h) } }
  private seat(el: Element, x: number, y: number, w: number, h: number, body: Element, turn: boolean) {
    const f = deep(body, 'xfrm')[0], deg = +(att(f, 'rot') ?? 0) / 60000
    if (/^draw:(line|connector|measure)$/.test(el.nodeName)) { const a = yes(att(f, 'flipH')), b = yes(att(f, 'flipV')); this.set(el, 'svg:x1', pt(a ? x + w : x)); this.set(el, 'svg:x2', pt(a ? x : x + w)); this.set(el, 'svg:y1', pt(b ? y + h : y)); this.set(el, 'svg:y2', pt(b ? y : y + h)); return }
    if (el.nodeName === 'draw:g') { const all = kids(el), box = all.map((k) => [pts(get(k, 'svg:x')) ?? 0, pts(get(k, 'svg:y')) ?? 0]), dx = x / 12700 - Math.min(...box.map((b) => b[0])), dy = y / 12700 - Math.min(...box.map((b) => b[1])); all.forEach((k, i) => { if (k.hasAttribute('svg:x')) { this.set(k, 'svg:x', `${+(box[i][0] + dx).toFixed(3)}pt`); this.set(k, 'svg:y', `${+(box[i][1] + dy).toFixed(3)}pt`) } }); return }
    this.set(el, 'svg:width', pt(w)); this.set(el, 'svg:height', pt(h))
    if (deg) { const t = (-deg * Math.PI) / 180, cx = x + w / 2, cy = y + h / 2, mx = cx - (w / 2) * Math.cos(t) - (h / 2) * Math.sin(t), my = cy + (w / 2) * Math.sin(t) - (h / 2) * Math.cos(t); this.set(el, 'svg:x', null); this.set(el, 'svg:y', null); this.set(el, 'draw:transform', `rotate (${+t.toFixed(8)}) translate (${pt(mx)} ${pt(my)})`) } else { this.set(el, 'draw:transform', null); this.set(el, 'svg:x', pt(x)); this.set(el, 'svg:y', pt(y)) }
  }
  private lend(b: Uint8Array, ext: string): string { let i = 1; while (this.zip.has(`Pictures/vein${i}.${ext}`)) i++; const p = `Pictures/vein${i}.${ext}`; this.zip.put(p, b); this.fileList.push([p, mime('a.' + ext)]); return p }
  private graphic(v: Attrs, p: Attrs = {}): string { const key = 'g' + JSON.stringify([v, p]), had = this.ofLook.get(key); if (had) return had; const n = this.fresh('gr'); this.auto.append(this.el('style:style', { 'style:name': n, 'style:family': 'graphic' }, this.el('style:graphic-properties', v), ...(Object.keys(p).length ? [this.el('style:paragraph-properties', p)] : []))); this.ofLook.set(key, n); return n }
  /** A new drawing, or the file's own with other content. */
  private drawing(b: Element, el: Element | null, old: Element | null, pNow: string, pWas: string, n: number | null): Element | null {
    const rels = this.now.pack.rels(pNow), name = att(deep(b, 'cNvPr')[0], 'name') ?? '', ink = (e: Element | null | undefined) => { const c = kids(kid(e, 'solidFill'))[0]; if (!c) return null; return this.now.ink(c) }
    const cref = deep(b, 'chart').find((x) => att(x, 'id')), part = cref ? rels.get(att(cref, 'id')!)?.target : undefined
    if (part && this.now.pack.has(part)) return this.chart(part, el, n, name)
    if (b.localName === 'pic') { const p = rels.get(att(deep(b, 'blip')[0], 'embed') ?? '')?.target; if (!p || !this.now.pack.has(p)) return el; const at = this.lend(this.now.pack.files[p], p.split('.').pop()!.toLowerCase()); if (el) { const i = kids(el).filter((k) => k.nodeName === 'draw:image'); i.slice(1).forEach((k) => k.remove()); if (i[0]) { this.set(i[0], 'xlink:href', at); return el } } return this.el('draw:frame', { 'draw:name': name || 'Picture', 'draw:style-name': this.graphic({ 'draw:stroke': 'none', 'draw:fill': 'none' }) }, this.el('draw:image', { 'xlink:href': at, 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad' }, this.el('text:p'))) }
    if (!/^(sp|cxnSp)$/.test(b.localName)) { if (!el) this.lost?.add(b.localName === 'grpSp' ? 'groups of shapes' : 'embedded objects'); return el }
    const sp = kid(b, 'spPr'), ln = kid(sp, 'ln'), st = kid(b, 'style'), none = (e: Element | null) => !!kid(e, 'noFill'), ref = (k: string) => { const r = kid(st, k), c = r && att(r, 'idx') !== '0' ? kids(r)[0] : null; if (!c) return null; const f = this.now.pack.xml(pNow)!.createElementNS(NS.a, 'a:x'), s = this.now.pack.xml(pNow)!.createElementNS(NS.a, 'a:solidFill'); s.append(c.cloneNode(true)); f.append(s); return ink(f) }
    const fill = none(sp) ? null : ink(sp) ?? ref('fillRef'), line = none(ln) ? null : ink(ln) ?? ref('lnRef'), width = +(att(ln, 'w') ?? 9525), geo = att(kid(sp, 'prstGeom'), 'prst') ?? 'rect', straight = b.localName === 'cxnSp' || /^(line|straightConnector)/.test(geo), tb = kid(b, 'txBody'), ps = kids(tb).filter((k) => k.localName === 'p'), mid = ({ ctr: 'middle', b: 'bottom' } as Record<string, string>)[att(kid(tb, 'bodyPr'), 'anchor') ?? ''] ?? 'top'
    const para = (p: Element) => { const al = ({ ctr: 'center', r: 'end', just: 'justify' } as Record<string, string>)[att(kid(p, 'pPr'), 'algn') ?? ''] ?? 'start', key = 'P' + al, n2 = this.ofLook.get(key) ?? this.fresh('P'); if (!this.ofLook.has(key)) { this.ofLook.set(key, n2); this.auto.append(this.el('style:style', { 'style:name': n2, 'style:family': 'paragraph' }, this.el('style:paragraph-properties', { 'fo:text-align': al }))) } return this.el('text:p', { 'text:style-name': n2 }, ...kids(p).flatMap((r) => { if (r.localName === 'br') return [this.el('text:line-break')]; if (r.localName !== 'r' && r.localName !== 'fld') return []; const q = kid(r, 'rPr'), z = +(att(q, 'sz') ?? 1100) / 100, c = ink(q) ?? ref('fontRef') ?? '#000000', ff = att(kid(q, 'latin'), 'typeface') ?? '', face = ff && ff[0] !== '+' ? ff : String(this.now.look(0).ff || 'Calibri'), b2 = yes(att(q, 'b')) ? 'bold' : 'normal', i = yes(att(q, 'i')) ? 'italic' : 'normal'; return [this.el('text:span', { 'text:style-name': this.span({ 'fo:font-family': face, 'fo:font-size': z + 'pt', 'fo:color': c, 'fo:font-weight': b2, 'fo:font-style': i }) }, ...this.spaced(kid(r, 't')?.textContent ?? ''))] })) }
    if (el && old) {
      const o1 = kid(old, 'spPr'), v: Attrs = {}, was = (e: Element | null, k?: string) => { const x = k ? kid(e, k) : e; return none(x) ? null : ink(x) }; if (was(o1) !== fill) { v['draw:fill'] = fill ? 'solid' : 'none'; if (fill) v['draw:fill-color'] = fill } const l0 = kid(o1, 'ln'); if (was(l0) !== line) { v['draw:stroke'] = line ? 'solid' : 'none'; if (line) v['svg:stroke-color'] = line } if (att(l0, 'w') !== att(ln, 'w') && att(ln, 'w')) v['svg:stroke-width'] = pt(width)
      const a0 = att(kid(kid(old, 'txBody'), 'bodyPr'), 'anchor') ?? 't', a1 = att(kid(tb, 'bodyPr'), 'anchor') ?? 't'; if (a0 !== a1) v['draw:textarea-vertical-align'] = mid; if (Object.keys(v).length) this.set(el, 'draw:style-name', this.other('graphic', get(el, 'draw:style-name'), 'graphic-properties', v, 'gr'))
      const box = kids(el).find((k) => k.nodeName === 'draw:text-box') ?? el, mine = kids(box).filter((k) => k.nodeName === 'text:p'), p0 = kids(kid(old, 'txBody')).filter((k) => k.localName === 'p'); if (ps.map((p) => canon(p)).join() !== p0.map((p) => canon(p)).join()) { const next = ps.map((p, i) => (p0[i] && mine.length === p0.length && canon(p0[i]) === canon(p) ? mine[i] : para(p))), at = this.d.createComment(''); if (mine[0]) mine[0].before(at); else box.prepend(at); mine.forEach((k) => k.remove()); at.replaceWith(...next) } return el
    }
    const style = this.graphic({ 'draw:fill': fill && !straight ? 'solid' : 'none', 'draw:fill-color': fill ?? undefined, 'draw:stroke': line ? 'solid' : 'none', 'svg:stroke-color': line ?? undefined, 'svg:stroke-width': line ? pt(width) : undefined, 'draw:textarea-vertical-align': mid, 'draw:auto-grow-height': 'false' }); if (straight) return this.el('draw:line', { 'draw:style-name': style, 'draw:name': name })
    const shape = ({ ellipse: 'ellipse', roundRect: 'round-rectangle' } as Record<string, string>)[geo] ?? 'rectangle', text = ps.map(para); return shape === 'round-rectangle' ? this.el('draw:rect', { 'draw:style-name': style, 'draw:name': name, 'draw:corner-radius': '0.08in' }, ...text) : this.el(shape === 'ellipse' ? 'draw:ellipse' : 'draw:rect', { 'draw:style-name': style, 'draw:name': name }, ...text)
  }
  private chart(part: string, el: Element | null, n: number | null, name: string): Element | null {
    const now = this.charts(this.now, part), at = n === null ? undefined : this.o.charts.get(n), was = at ? this.charts(this.was, at) : null; if (!now) return el
    const ob = kids(el).find((k) => k.nodeName === 'draw:object'); let dir = get(ob, 'xlink:href').replace(/^\.\//, '').replace(/\/$/, '')
    const d = dir ? (this.zip.xml(dir + '/content.xml')!.cloneNode(true) as XMLDocument) : new DOMParser().parseFromString(NEWCHART, 'application/xml')
    if (!dir) { dir = this.room(); this.fileList.push([dir + '/', 'application/vnd.oasis.opendocument.chart'], [dir + '/content.xml', 'text/xml']) } else { const r = 'ObjectReplacements/' + dir; this.gone.add(r) }
    chartOut(d, ob ? was : null, now, this.out); this.zip.put(dir + '/content.xml', '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(d.documentElement)); this.touched = true
    if (el) { kids(el).filter((k) => k.nodeName === 'draw:image').forEach((k) => k.remove()); const l = now.series.flatMap((x) => [x.name, x.cats, x.vals, x.size]).filter((x): x is string => typeof x === 'string').map((x) => placeOut(x, this.out, true)?.replace(/\$/g, '')).filter(Boolean); if (ob) this.set(ob, 'draw:notify-on-update-of-ranges', [...new Set(l)].join(' ')); return el }
    return this.el('draw:frame', { 'draw:name': name, 'draw:style-name': this.graphic({ 'draw:stroke': 'none', 'draw:fill': 'none' }) }, this.el('draw:object', { 'xlink:href': './' + dir, 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad' }))
  }
  private charts(s: Side, p: string): Chart | null { const x = s.pack.has(p) ? s.pack.xml(p) : null; return x ? readChart(x.documentElement, (f) => f, (e) => s.ink(e)) : null }
}
const pt = (emu: number) => `${+(emu / 12700).toFixed(3)}pt`
const near = (a: number, b: number) => Math.abs(a - b) < 9600
