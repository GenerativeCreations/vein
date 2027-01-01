/** The looks of Excel's tables: banded rows, a colored header, a total row. They lie under what a cell has of its own. */
import { att, kid, kids, type Package } from './ooxml'
import type { IBorderStyleData, IRange, IStyleData } from '@univerjs/core'

type Style = IStyleData
type Edge = 't' | 'b' | 'l' | 'r'
interface Piece { s: Style; /** Lines around the whole piece and between its cells. */ out?: Partial<Record<Edge, IBorderStyleData>>; rows?: IBorderStyleData; cols?: IBorderStyleData; size?: number }
type Name = 'wholeTable' | 'headerRow' | 'totalRow' | 'firstColumn' | 'lastColumn' | 'firstRowStripe' | 'secondRowStripe' | 'firstColumnStripe' | 'secondColumnStripe' | 'firstHeaderCell' | 'lastHeaderCell' | 'firstTotalCell' | 'lastTotalCell'
type Set = Partial<Record<Name, Piece>>
export interface Table { ref: string; head: number; total: number; first: boolean; last: boolean; bands: boolean; stripes: boolean; set: Set }

/** Excel keeps only the names of its own styles in a file, so their rules stand here. `c` is a theme color by its number. */
export function builtin(name: string, tone: (i: number, tint?: number) => string): Set | null {
  const m = /^TableStyle(Light|Medium|Dark)(\d+)$/.exec(name)
  if (!m) return null
  const n = +m[2] - 1, kind = m[1], row = Math.floor(n / 7), k = n % 7, main = k ? 3 + k : 1, white = tone(0), black = tone(1)
  const bg = (c: string): Style => ({ bg: { rgb: c } }), ink = (c: string, bold = true): Style => ({ cl: { rgb: c }, ...(bold && { bl: 1 }) }), line = (c: string, s = 1): IBorderStyleData => ({ s, cl: { rgb: c } }), box = (l: IBorderStyleData) => ({ t: l, b: l, l, r: l })
  const c = tone(main), pale = k ? tone(main, 0.8) : tone(0, -0.15), mid = k ? tone(main, 0.6) : tone(0, -0.35), soft = k ? tone(main, 0.4) : tone(1, 0.35)
  const bold: Piece = { s: { bl: 1 } }
  if (kind === 'Light' && n < 21) {
    const text = k ? tone(main, -0.25) : black
    if (row === 0) return { wholeTable: { s: { cl: { rgb: text } }, out: { t: line(c), b: line(c) } }, headerRow: { s: ink(text), out: { b: line(c) } }, totalRow: { s: ink(text), out: { t: line(c) } }, firstColumn: bold, lastColumn: bold, firstRowStripe: { s: bg(pale) }, firstColumnStripe: { s: bg(pale) } }
    if (row === 1) return { wholeTable: { s: {}, out: box(line(c)) }, headerRow: { s: { ...bg(c), ...ink(white) } }, totalRow: { s: { bl: 1 }, out: { t: line(c, 7) } }, firstColumn: bold, lastColumn: bold, firstRowStripe: { s: {}, out: { t: line(c), b: line(c) } }, firstColumnStripe: { s: {}, out: { l: line(c), r: line(c) } } }
    return { wholeTable: { s: {}, out: box(line(c)), rows: line(c), cols: line(c) }, headerRow: { s: { bl: 1 }, out: { b: line(c, 8) } }, totalRow: { s: { bl: 1 }, out: { t: line(c, 7) } }, firstColumn: bold, lastColumn: bold, firstRowStripe: { s: bg(pale) }, firstColumnStripe: { s: bg(pale) } }
  }
  if (kind === 'Medium' && n < 28) {
    const solid: Style = { ...bg(c), ...ink(white) }
    if (row === 0) return { wholeTable: { s: {}, out: box(line(soft)), rows: line(soft) }, headerRow: { s: solid }, totalRow: { s: { bl: 1 }, out: { t: line(c, 7) } }, firstColumn: bold, lastColumn: bold, firstRowStripe: { s: bg(pale) }, firstColumnStripe: { s: bg(pale) } }
    const light = k ? pale : tone(1, 0.8), dim = k ? mid : tone(1, 0.6)
    if (row === 1) return { wholeTable: { s: { ...bg(light), ...ink(black, false) }, out: box(line(white)), rows: line(white), cols: line(white) }, headerRow: { s: solid, out: { b: line(white, 13) } }, totalRow: { s: solid, out: { t: line(white, 13) } }, firstColumn: { s: solid }, lastColumn: { s: solid }, firstRowStripe: { s: bg(dim) }, firstColumnStripe: { s: bg(dim) } }
    if (row === 2) return { wholeTable: { s: {}, out: { t: line(black, 8), b: line(black, 8), ...(!k && { l: line(black), r: line(black) }) }, ...(!k && { rows: line(black), cols: line(black) }) }, headerRow: { s: solid, out: { b: line(black, 8) } }, totalRow: { s: {}, out: { t: line(black, 7) } }, firstColumn: { s: solid }, lastColumn: { s: solid }, firstRowStripe: { s: bg(tone(0, -0.15)) }, firstColumnStripe: { s: bg(tone(0, -0.15)) } }
    return { wholeTable: { s: { ...bg(light), ...ink(black, false) }, out: box(line(soft)), rows: line(soft), cols: line(soft) }, headerRow: { s: { bl: 1 } }, totalRow: { s: { bl: 1 }, out: { t: line(c, 8) } }, firstColumn: bold, lastColumn: bold, firstRowStripe: { s: bg(dim) }, firstColumnStripe: { s: bg(dim) } }
  }
  if (kind === 'Dark' && n < 7) {
    const deep = k ? tone(main, -0.25) : tone(1, 0.25), side = { s: { ...bg(deep), ...ink(white) } }
    return { wholeTable: { s: { ...bg(k ? c : tone(1, 0.45)), ...ink(white, false) } }, headerRow: { s: { ...bg(black), ...ink(white) }, out: { b: line(white, 8) } }, totalRow: { s: { ...bg(k ? tone(main, -0.5) : tone(1, 0.15)), ...ink(white) }, out: { t: line(white, 8) } }, firstColumn: { ...side, out: { r: line(white, 8) } }, lastColumn: { ...side, out: { l: line(white, 8) } }, firstRowStripe: { s: bg(deep) }, firstColumnStripe: { s: bg(deep) } }
  }
  if (kind === 'Dark' && n < 11) {
    const a = n === 7 ? 1 : 2 * (n - 7) + 2, b = n === 7 ? 1 : a + 1, light = n === 7 ? tone(0, -0.15) : tone(a, 0.8), dim = n === 7 ? tone(0, -0.35) : tone(a, 0.6)
    return { wholeTable: { s: { ...bg(light), ...ink(black, false) } }, headerRow: { s: { ...bg(tone(b)), ...ink(white) } }, totalRow: { s: { bl: 1 }, out: { t: line(black, 7) } }, firstColumn: bold, lastColumn: bold, firstRowStripe: { s: bg(dim) }, firstColumnStripe: { s: bg(dim) } }
  }
  return null
}

/** The tables of a sheet with their looks. `look` reads a style of the book by its number. */
export function readTables(pack: Package, sheet: string, styles: Element, look: (dxf: string) => Style, inner: (dxf: string) => { rows?: IBorderStyleData; cols?: IBorderStyleData }, tone: (i: number, tint?: number) => string): Table[] {
  const out: Table[] = []
  for (const r of pack.rels(sheet).values()) {
    const t = r.type === 'table' && !r.outside && pack.has(r.target) ? pack.xml(r.target)?.documentElement : null, info = kid(t ?? null, 'tableStyleInfo'), name = att(info, 'name')
    if (!t || !name) continue
    const own = kids(kid(styles, 'tableStyles')).find((e) => att(e, 'name') === name), on = (k: string) => /^(1|true)$/.test(att(info, k) ?? '')
    let set: Set | null = null
    if (own) {
      set = {}
      for (const e of kids(own)) { const d = att(e, 'dxfId'), s = d === null ? {} : { ...look(d) }, bd = s.bd as Partial<Record<Edge, IBorderStyleData>> | undefined; delete s.bd; set[att(e, 'type') as Name] = { s, out: bd, ...(d !== null && inner(d)), size: +(att(e, 'size') ?? 1) } }
    } else set = builtin(name, tone)
    if (set) out.push({ ref: att(t, 'ref') ?? 'A1', head: +(att(t, 'headerRowCount') ?? 1), total: +(att(t, 'totalsRowCount') ?? 0), first: on('showFirstColumn'), last: on('showLastColumn'), bands: on('showRowStripes'), stripes: on('showColumnStripes'), set })
  }
  return out
}

/** How one cell of a table looks before its own style is laid over it. Later pieces win. */
export function tableLook(t: Table, g: IRange, r: number, c: number): Style {
  const out: Style = {}, bd: Partial<Record<Edge, IBorderStyleData>> = {}
  const lay = (n: Name, r0: number, c0: number, r1: number, c1: number) => {
    const p = t.set[n]
    if (!p) return
    Object.assign(out, p.s)
    const edge = (k: Edge, at: boolean, between?: IBorderStyleData) => { const l = at ? p.out?.[k] : between; if (l) bd[k] = l }
    edge('t', r === r0, p.rows); edge('b', r === r1, p.rows); edge('l', c === c0, p.cols); edge('r', c === c1, p.cols)
  }
  const top = g.startRow + t.head, end = g.endRow - t.total, L = g.startColumn, R = g.endColumn, head = r < top, foot = r > end
  lay('wholeTable', g.startRow, L, g.endRow, R)
  const stripe = (i: number, a: Piece | undefined, b: Piece | undefined): [boolean, number, number] => { const x = a?.size ?? 1, y = b?.size ?? 1, q = i % (x + y); return q < x ? [true, i - q, i - q + x - 1] : [false, i - q + x, i - q + x + y - 1] }
  if (!head && !foot) {
    if (t.stripes) { const [a, f, e] = stripe(c - L, t.set.firstColumnStripe, t.set.secondColumnStripe); lay(a ? 'firstColumnStripe' : 'secondColumnStripe', top, L + f, end, Math.min(R, L + e)) }
    if (t.bands) { const [a, f, e] = stripe(r - top, t.set.firstRowStripe, t.set.secondRowStripe); lay(a ? 'firstRowStripe' : 'secondRowStripe', top + f, L, Math.min(end, top + e), R) }
  }
  if (t.last && c === R) lay('lastColumn', g.startRow, R, g.endRow, R)
  if (t.first && c === L) lay('firstColumn', g.startRow, L, g.endRow, L)
  if (head) { lay('headerRow', g.startRow, L, top - 1, R); if (t.first && c === L) lay('firstHeaderCell', r, L, r, L); if (t.last && c === R) lay('lastHeaderCell', r, R, r, R) }
  if (foot) { lay('totalRow', end + 1, L, g.endRow, R); if (t.first && c === L) lay('firstTotalCell', r, L, r, L); if (t.last && c === R) lay('lastTotalCell', r, R, r, R) }
  if (Object.keys(bd).length) out.bd = bd
  return out
}
