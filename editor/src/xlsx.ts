/**
 * Excel files to and from the grid's own form. A sheet that did not change keeps its XML, a cell that did not
 * change keeps its element, and charts, pivots, pictures and the rest are carried along untouched. Charts and what else lies over the cells are in floats.ts.
 */
import type { IWorkbookData, IWorksheetData, ICellData, IStyleData, IRange, IBorderStyleData } from '@univerjs/core'
import { Package, NS, att, deep, kid, kids, place } from './ooxml'
import type { Bytes } from './kit'
import { insideOf, readControls, readFloats, redo, writeFloats, markAll, type Floats, type Marks, type Extra, type Setting } from './floats'
import type { Cell, Chart, Data } from './chart'
import { dropPivot, readPivots, writePivot, type Around } from './pivotxml'
import type { Column, Pivot } from './pivot'
import { readTables, tableLook, type Table } from './tables'
import { digitOf, fontsLike, shade } from './fonts'
import { Studio } from './worddraw'
import { h } from './kit'

const WB = 'xl/workbook.xml'
const SHEET = 'sheetPr dimension sheetViews sheetFormatPr cols sheetData sheetCalcPr sheetProtection protectedRanges scenarios autoFilter sortState dataConsolidate customSheetViews mergeCells phoneticPr conditionalFormatting dataValidations hyperlinks printOptions pageMargins pageSetup headerFooter rowBreaks colBreaks customProperties cellWatches ignoredErrors smartTags drawing legacyDrawing legacyDrawingHF picture oleObjects controls webPublishItems tableParts extLst'.split(' ')
const FORMATS: Record<number, string> = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yyyy h:mm', 37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mmss.0', 48: '##0.0E+0', 49: '@' }
const INDEXED = '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'.split(' ')
/** Icon sets the grid lists from the lowest up. */
const UPWARD = /Rating|Boxes/
const LINES = ['none', 'thin', 'hair', 'dotted', 'dashed', 'dashDot', 'dashDotDot', 'double', 'medium', 'mediumDashed', 'mediumDashDot', 'mediumDashDotDot', 'slantDashDot', 'thick']

type Style = IStyleData & { n?: { pattern: string } | null }
type Run = { st: number; ed: number; ts: Style }
export interface Move { sheet: string; row: boolean; at: number; count: number; gone: boolean }
export interface Spark { cell: string; f: string; type: string; main: string; width: number; markers: string; high: string; low: string; first: string; last: string; negative: string; axis: boolean; min: number; max: number; back: boolean; zero: boolean; group: boolean }
interface Seen { auto?: string; v: unknown; f: string; s: unknown; p: string; e: Element }
/** A rule as the file has it, for as long as nobody changes it. */
interface Kept { e: Element; json: string; style: string; top: string; more: boolean; from: string }
interface Sheet { /** Long runs of columns: the last one that is shown, where the run ends, and what it looks like. */ tails: { at: number; to: number; was: string }[]; /** The sheet's old drawing: notes and controls. */ old: string; things: Element[]; notes: Map<string, string>; kept: Map<string, Kept>; tables: Table[];  id: string; name: string; path: string; rid: string; node: Element; first: string; seen: Seen[]; colors: Element[]; rules: string; checks: string; filter: string; drawing: string; floats: Marks }

export const col = (n: number): string => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s }
export const cellRef = (r: number, c: number) => col(c) + (r + 1)
export function range(s: string): IRange {
  const m = /^\$?([A-Z]{1,3})?\$?(\d+)?(?::\$?([A-Z]{1,3})?\$?(\d+)?)?$/i.exec(s.trim())
  const n = (x?: string) => [...(x ?? '').toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1
  if (!m) return { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }
  const c1 = m[1] ? n(m[1]) : 0, r1 = m[2] ? +m[2] - 1 : 0, whole = s.includes(':')
  return { startRow: r1, startColumn: c1, endRow: m[4] ? +m[4] - 1 : whole ? 1048575 : r1, endColumn: m[3] ? n(m[3]) : whole ? 16383 : c1 }
}
export const ref = (r: IRange) => { const a = cellRef(r.startRow, r.startColumn), b = cellRef(r.endRow, r.endColumn); return a === b ? a : `${a}:${b}` }

export class Xlsx {
  pack: Package
  book: IWorkbookData
  moves: Move[] = []
  /** Copied sheets, and what each is a copy of. */
  copies = new Map<string, string>()
  /** The file as it stands before anything is written into it. Only while saving. */
  private start: { pack: Package; sheets: Sheet[] } | null = null
  /** Some formula has no answer in the file, so all of them are worked out on opening. */
  blank = false
  /** The pivot tables the file came with. */
  pivots: Pivot[] = []
  private wb: XMLDocument
  private sheets: Sheet[] = []
  private styles: XMLDocument
  private strings: { text: string; runs: Run[] | null }[] = []
  private colors: string[] = []
  private known: (Style | null)[] = []
  private made = new Map<string, number>()
  /** The width of a digit in the book's plain font. Columns are that many digits wide. */
  digit = 7

  constructor(b: Bytes, name: string) {
    this.pack = new Package(b)
    const wb = this.pack.xml(WB)
    if (!wb) throw new Error('This is not an Excel file Vein knows. Binary .xlsb files do not open yet.')
    this.wb = wb
    const rels = this.pack.rels(WB), at = (t: string) => [...rels.values()].find((r) => r.type === t)?.target ?? ''
    const theme = this.pack.xml(at('theme'))
    // Excel numbers the theme's colors light before dark.
    const cs = kids(deep(theme?.documentElement, 'clrScheme')[0]).map((e) => att(e.firstElementChild, 'lastClr') ?? att(e.firstElementChild, 'val') ?? '000000')
    this.colors = [1, 0, 3, 2, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => cs[i] ?? '000000')
    this.styles = this.pack.xml('xl/styles.xml') ?? parse(`<styleSheet xmlns="${NS.s}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="1"><xf/></cellXfs></styleSheet>`)
    this.readStyles()
    this.digit = digitOf(this.styles.documentElement)
    for (const e of kids(this.pack.xml(at('sharedStrings'))?.documentElement)) if (e.localName === 'si') this.strings.push({ text: words(e), runs: this.runs(e) })
    const base = this.known[0]
    this.book = { id: 'book', name, appVersion: '1', locale: 'enUS' as never, styles: {}, sheetOrder: [], sheets: {}, defaultStyle: base ? pickText(base) : null, resources: [] }
    this.known.forEach((s, i) => { if (s) this.book.styles['x' + i] = s })
    if (kid(wb.documentElement, 'workbookPr') && /^(1|true)$/.test(att(kid(wb.documentElement, 'workbookPr'), 'date1904') ?? '')) (this.book as { dateSystem?: string }).dateSystem = '1904'
    const rules: Record<string, unknown[]> = {}, checks: Record<string, unknown[]> = {}, filters: Record<string, unknown> = {}, drawn: [Sheet, string, string][] = [], floats: Floats = {}
    for (const node of kids(kid(wb.documentElement, 'sheets'))) {
      const rid = att(node, 'id') ?? '', r = rels.get(rid)
      if (!r || r.type !== 'worksheet' || !this.pack.has(r.target)) continue
      const s: Sheet = { id: 's' + this.sheets.length, name: att(node, 'name') ?? '', path: r.target, rid, node, first: '', tails: [], seen: [], colors: [], rules: '', checks: '', filter: '', drawing: '', floats: new Map(), kept: new Map(), tables: [], old: '', things: [], notes: new Map() }
      const x = this.pack.xml(s.path)!.documentElement
      this.sheets.push(s)
      this.book.sheetOrder.push(s.id)
      this.book.sheets[s.id] = { ...this.readSheet(s, x), ...(base && { defaultStyle: pickText(base) }) }
      rules[s.id] = this.readRules(s, x); s.tables = readTables(this.pack, s.path, this.styles.documentElement, (d) => this.look(d), (d) => this.inner(d), (i, t) => '#' + (t ? shade(this.colors[i] ?? '000000', t) : this.colors[i] ?? '000000').toLowerCase()); checks[s.id] = this.readChecks(x)
      const f = readFilter(kid(x, 'autoFilter')); if (f) filters[s.id] = f
      s.rules = JSON.stringify(rules[s.id]); s.checks = JSON.stringify(checks[s.id]); s.filter = JSON.stringify(f ?? null)
      const dr = kid(x, 'drawing'), to = dr && this.pack.rels(s.path).get(att(dr, 'id') ?? '')?.target
      const old = kid(x, 'legacyDrawing'), from = old && this.pack.rels(s.path).get(att(old, 'id') ?? '')?.target
      if (to || from) drawn.push([s, to ?? '', from ?? ''])
      this.readSparks(s.id, x); s.old = from ?? ''; s.notes = this.readNotes(s.path)
    }
    if (!this.sheets.length) throw new Error('This file has no sheets Vein can show.')
    // Charts speak of any sheet, so all of them have to be known first.
    for (const [s, to, from] of drawn) {
      const b = this.book.sheets[s.id], size = (all: unknown, plain: number, k: 'w' | 'h') => (i: number) => { const e = (all as Record<number, { w?: number; h?: number; ah?: number; hd?: number }>)?.[i]; return e?.hd ? 0 : (e?.[k] ?? e?.ah ?? plain) }
      const z = { col: size(b.columnData, b.defaultColumnWidth ?? 64, 'w'), row: size(b.rowData, b.defaultRowHeight ?? 20, 'h') }
      const f = to ? readFloats(to, s.id, this.setting(), z) : { data: {}, order: [] }
      if (from) { const c = readControls(this.pack, from, s.id, z); Object.assign(f.data, c.data); f.order.push(...c.order) }
      if (f.order.length || to) floats[s.id] = f
      s.drawing = to; if (to) s.things = kids(this.pack.xml(to)?.documentElement)
    }
    this.pivots = readPivots(this.around())
    const names: Record<string, unknown> = {}, tabs = kids(kid(wb.documentElement, 'sheets'))
    kids(kid(wb.documentElement, 'definedNames')).forEach((e, i) => { const n = att(e, 'name') ?? ''; if (!n.startsWith('_xlnm') && e.textContent && !/#REF!/.test(e.textContent)) { const l = att(e, 'localSheetId'); names['n' + i] = { id: 'n' + i, name: n, formulaOrRefString: /^('[^']+'|[\w.]+)!\$?[A-Z]+\$?\d+(:\$?[A-Z]+\$?\d+)?$/.test(e.textContent) ? e.textContent : '=' + e.textContent, comment: '', localSheetId: l === null ? 'AllDefaultWorkbook' : this.sheets.find((s) => s.node === tabs[+l])?.id ?? 'AllDefaultWorkbook' } } })
    this.book.resources = [
      { name: 'SHEET_DEFINED_NAME_PLUGIN', data: JSON.stringify(names) }, { name: 'SHEET_CONDITIONAL_FORMATTING_PLUGIN', data: JSON.stringify(rules) },
      { name: 'SHEET_DATA_VALIDATION_PLUGIN', data: JSON.stringify(checks) }, { name: 'SHEET_FILTER_PLUGIN', data: JSON.stringify(filters) }, { name: 'SHEET_DRAWING_PLUGIN', data: JSON.stringify(floats) },
    ]
  }

  // ---- styles

  private color(e: Element | null): string | null {
    if (!e || att(e, 'auto')) return null
    let c = att(e, 'rgb')?.slice(-6) ?? null
    const i = att(e, 'indexed'), t = att(e, 'theme')
    if (i !== null) c = +i === 64 ? '000000' : +i === 65 ? 'FFFFFF' : INDEXED[+i] ?? null
    if (t !== null) c = this.colors[+t] ?? null
    if (!c) return null
    const tint = +(att(e, 'tint') ?? 0)
    return '#' + (tint ? shade(c, tint) : c).toLowerCase()
  }
  private font(e: Element | null): Style {
    const s: Style = {}
    if (!e) return s
    const on = (n: string) => { const k = kid(e, n); return !!k && att(k, 'val') !== '0' && att(k, 'val') !== 'false' }
    const name = att(kid(e, 'name') ?? kid(e, 'rFont'), 'val'), sz = att(kid(e, 'sz'), 'val'), c = this.color(kid(e, 'color')), va = att(kid(e, 'vertAlign'), 'val')
    if (name) s.ff = name
    if (sz) s.fs = +sz
    if (on('b')) s.bl = 1
    if (on('i')) s.it = 1
    if (kid(e, 'u') && att(kid(e, 'u'), 'val') !== 'none') s.ul = { s: 1 }
    if (on('strike')) s.st = { s: 1 }
    if (c) s.cl = { rgb: c }
    if (va) s.va = va === 'superscript' ? 3 : 2
    return s
  }
  /** Text with more than one look in a single cell. */
  private runs(e: Element): Run[] | null {
    if (!kid(e, 'r')) return null
    const out: Run[] = []
    let n = 0
    for (const r of kids(e)) if (r.localName === 'r') { const len = words(r).length; if (len) out.push({ st: n, ed: n + len, ts: this.font(kid(r, 'rPr')) }); n += len }
    return out
  }
  private readStyles() {
    const r = this.styles.documentElement
    const fonts = kids(kid(r, 'fonts')).map((e) => this.font(e))
    const fills = kids(kid(r, 'fills')).map((e) => { const p = kid(e, 'patternFill'); const t = att(p, 'patternType'); return p && t !== 'none' && t !== 'gray125' ? this.color(kid(p, 'fgColor')) ?? this.color(kid(p, 'bgColor')) : deep(e, 'color')[0] ? this.color(deep(e, 'color')[0]) : null })
    const borders = kids(kid(r, 'borders')).map((e) => {
      const o: Record<string, IBorderStyleData> = {}
      for (const [n, k] of [['left', 'l'], ['right', 'r'], ['top', 't'], ['bottom', 'b'], ...(yes(att(e, 'diagonalDown')) ? [['diagonal', 'tl_br']] : []), ...(yes(att(e, 'diagonalUp')) ? [['diagonal', 'bl_tr']] : [])]) { const b = kid(e, n), st = LINES.indexOf(att(b, 'style') ?? 'none'); if (st > 0) o[k] = { s: st, cl: { rgb: this.color(kid(b, 'color')) ?? '#000000' } } }
      return Object.keys(o).length ? o : null
    })
    const nums = new Map(kids(kid(r, 'numFmts')).map((e) => [+(att(e, 'numFmtId') ?? 0), att(e, 'formatCode') ?? '']))
    this.known = kids(kid(r, 'cellXfs')).map((x) => {
      const s: Style = { ...fonts[+(att(x, 'fontId') ?? 0)] }
      const f = fills[+(att(x, 'fillId') ?? 0)], b = borders[+(att(x, 'borderId') ?? 0)], id = +(att(x, 'numFmtId') ?? 0), a = kid(x, 'alignment'), n = nums.get(id) ?? FORMATS[id]
      if (f) s.bg = { rgb: f }
      if (b) s.bd = b
      if (n && !/^general$/i.test(n)) s.n = { pattern: n }
      if (a) {
        const ht = { left: 1, center: 2, right: 3, justify: 4, centerContinuous: 2, distributed: 6 }[att(a, 'horizontal') ?? ''], vt = { top: 1, center: 2, bottom: 3 }[att(a, 'vertical') ?? ''], rot = +(att(a, 'textRotation') ?? 0), ind = +(att(a, 'indent') ?? 0)
        if (ht) s.ht = ht as never
        if (vt) s.vt = vt as never
        if (/^(1|true)$/.test(att(a, 'wrapText') ?? '')) s.tb = 3
        if (yes(att(a, 'shrinkToFit'))) s.stf = 1
        if (rot) s.tr = rot === 255 ? { a: 0, v: 1 } : { a: rot > 90 ? rot - 90 : -rot }
        if (ind) s.pd = { [ht === 3 ? 'r' : 'l']: ind * 9 }
      }
      return s
    })
  }

  // ---- a sheet

  private readSheet(s: Sheet, x: Element): Partial<IWorksheetData> {
    const cells: Record<number, Record<number, ICellData>> = {}, rows: Record<number, Record<string, unknown>> = {}, cols: Record<number, Record<string, unknown>> = {}
    const fp = kid(x, 'sheetFormatPr'), view = kids(kid(x, 'sheetViews'))[0], pane = kid(view, 'pane')
    let lastRow = 0, lastCol = 0
    for (const c of kids(kid(x, 'cols'))) {
      const a = +(att(c, 'min') ?? 1) - 1, b = Math.min(+(att(c, 'max') ?? 1) - 1, 16383), w = att(c, 'width'), st = att(c, 'style')
      // Of a run to the end of the sheet only the front is shown. The rest is put back when the sheet is written.
      const long = b - a > 1000, top = Math.min(b, a + (!long ? 1000 : yes(att(c, 'hidden')) ? 2000 : 59)); if (top < b) s.tails.push({ at: top, to: b, was: `${w ? Math.round(+w * this.digit) : undefined}|${yes(att(c, 'hidden')) ? 1 : undefined}|${st && +st ? +st : 0}` })
      for (let i = a; i <= top; i++) cols[i] = { ...(w && { w: Math.round(+w * this.digit) }), ...(yes(att(c, 'hidden')) && { hd: 1 }), ...(st && +st && { s: 'x' + st }) }
      if (b < 2000) lastCol = Math.max(lastCol, b)
    }
    const links = new Map<string, string>(), out = this.pack.rels(s.path)
    for (const l of kids(kid(x, 'hyperlinks'))) { const u = out.get(att(l, 'id') ?? '')?.target; if (u && /^(https?|mailto):/i.test(u) && !(att(l, 'ref') ?? '').includes(':')) links.set(att(l, 'ref') ?? '', u) }
    let r = -1
    const loose: number[] = []
    for (const row of kids(kid(x, 'sheetData'))) {
      r = att(row, 'r') ? +att(row, 'r')! - 1 : r + 1
      const ht = att(row, 'ht'), st = att(row, 's')
      const rd = { ...(ht && { h: Math.round((+ht * 4) / 3), ...(yes(att(row, 'customHeight')) ? { ia: 0 } : { ah: Math.round((+ht * 4) / 3) }) }), ...(yes(att(row, 'hidden')) && { hd: 1 }), ...(st && yes(att(row, 'customFormat')) && +st && { s: 'x' + st }) }
      if (Object.keys(rd).length) rows[r] = rd
      if (!ht && loose.length < 20000) loose.push(r)
      let c = -1
      for (const e of kids(row)) {
        if (e.localName !== 'c') continue
        const at = att(e, 'r')
        c = at ? range(at).startColumn : c + 1
        const t = att(e, 't') ?? 'n', v = kid(e, 'v')?.textContent || null, fe = kid(e, 'f'), sx = att(e, 's')
        const cell: ICellData = {}
        let runs: Run[] | null = null
        if (t === 's' && v !== null) { cell.v = this.strings[+v]?.text ?? ''; cell.t = 1; runs = this.strings[+v]?.runs ?? null }
        else if (t === 'inlineStr') { cell.v = words(kid(e, 'is')); cell.t = 1; runs = this.runs(kid(e, 'is')!) }
        else if (t === 'str' || t === 'e') { if (v !== null) { cell.v = v; cell.t = 1 } }
        else if (t === 'b') { cell.v = v === '1' ? 1 : 0; cell.t = 3 }
        else if (t === 'd' && v !== null) { cell.v = v; cell.t = 1 }
        else if (v !== null) { cell.v = +v; cell.t = 2 }
        if (fe) {
          const si = att(fe, 'si')
          if (att(fe, 't') === 'shared' && si !== null) cell.si = `${s.id}-${si}`
          if (fe.textContent) cell.f = '=' + plainF(fe.textContent)
          if (att(fe, 't') === 'array' && att(fe, 'ref')) { cell.ref = att(fe, 'ref'); cell.ft = 2 }
        }
        // A cell that says nothing is plain, even where its row or column is not.
        if (sx && +sx) cell.s = 'x' + sx; else if (rd.s || cols[c]?.s) cell.s = 'x0'
        if (!Object.keys(cell).length) continue
        if (fe && v === null) this.blank = true
        const url = links.get(cellRef(r, c))
        if ((runs || url) && !cell.f && typeof cell.v === 'string' && cell.v) cell.p = rich(cell.v, runs ?? [], url) as never
        cell.custom = { o: s.seen.length }
        s.seen.push({ p: partOf(cell), v: cell.v ?? null, f: cell.f ?? (cell.si ? '~' + cell.si : ''), s: cell.s ?? null, e })
        ;(cells[r] ??= {})[c] = cell
        lastCol = Math.max(lastCol, c)
      }
      lastRow = Math.max(lastRow, r)
    }
    const usual = Math.round((+(att(fp, 'defaultRowHeight') ?? 15) * 4) / 3), joined = kids(kid(x, 'mergeCells')).map((m) => range(att(m, 'ref') ?? 'A1')), wide = (c: number) => (cols[c] as { w?: number } | undefined)?.w ?? this.digit * 9
    for (const i of loose) { const h = this.tall(cells[i], i, wide, joined); if (h > usual) rows[i] = { ...(rows[i] as object), h, ah: h } }
    const frozen = pane && /frozen/i.test(att(pane, 'state') ?? ''), xs = frozen ? +(att(pane, 'xSplit') ?? 0) : 0, ys = frozen ? +(att(pane, 'ySplit') ?? 0) : 0
    const hidden = att(s.node, 'state')
    return {
      id: s.id, name: s.name, cellData: cells as never, rowData: rows as never, columnData: cols as never,
      rowCount: Math.min(1048576, Math.max(200, lastRow + 100)), columnCount: Math.min(16384, Math.max(30, lastCol + 12)),
      defaultColumnWidth: att(fp, 'defaultColWidth') !== null ? Math.round(+att(fp, 'defaultColWidth')! * this.digit) : Math.ceil((+(att(fp, 'baseColWidth') ?? 8) * this.digit + 5) / 8) * 8, defaultRowHeight: Math.round((+(att(fp, 'defaultRowHeight') ?? 15) * 4) / 3),
      mergeData: kids(kid(x, 'mergeCells')).map((m) => range(att(m, 'ref') ?? 'A1')),
      freeze: frozen ? { xSplit: xs, ySplit: ys, startColumn: xs || -1, startRow: ys || -1 } : { xSplit: 0, ySplit: 0, startColumn: -1, startRow: -1 },
      showGridlines: att(view, 'showGridLines') === '0' ? 0 : 1, hidden: hidden === 'hidden' ? 1 : hidden === 'veryHidden' ? 2 : 0,
      tabColor: this.color(kid(kid(x, 'sheetPr'), 'tabColor')) ?? '', zoomRatio: Math.min(4, Math.max(0.1, +(att(view, 'zoomScale') ?? 100) / 100)), rightToLeft: yes(att(view, 'rightToLeft')) ? 1 : 0,
    }
  }
  /** The height a row takes for its words, where the file does not say: programs other than Excel leave that to whoever opens it. */
  private tall(line: Record<number, ICellData> | undefined, r: number, wide: (c: number) => number, joined: { startRow: number; endRow: number; startColumn: number; endColumn: number }[]): number {
    let most = 0
    for (const [c, cell] of Object.entries(line ?? {})) {
      const s = this.book.styles[String(cell.s ?? '')] as IStyleData | undefined, size = s?.fs ?? 11, wrap = s?.tb === 3, v = String(cell.v ?? '')
      if ((!wrap && size <= 11) || s?.tr?.a || joined.some((m) => r >= m.startRow && r <= m.endRow && +c >= m.startColumn && +c <= m.endColumn)) continue
      let n = 1
      if (wrap && v) {
        const g = (this.pen ??= document.createElement('canvas').getContext('2d')!), room = wide(+c) - 5
        g.font = `${s?.it ? 'italic ' : ''}${s?.bl ? 'bold ' : ''}${(size * 4) / 3}px "${(s?.ff ?? 'Calibri').replace(/["\\]/g, '')}"${fontsLike(s?.ff ?? 'Calibri')}`
        n = 0
        for (const para of v.split(/\r?\n/)) { let x = 0; n++; for (const w of para.split(/(?<=[\s-])/)) { const k = g.measureText(w.trimEnd()).width; if (x && x + k > room) { n++; x = 0 } if (k > room) n += Math.ceil(k / room) - 1; x += g.measureText(w).width } }
      }
      most = Math.max(most, n * Math.round(((size * 4) / 3) * 1.36))
    }
    return Math.min(546, most)
  }
  private pen?: CanvasRenderingContext2D
  private dxf(i: string | null): Element | undefined { return kids(kid(this.styles.documentElement, 'dxfs'))[+(i ?? -1)] }
  private look(i: string | null): Style { return this.lookOf(this.dxf(i)) }
  private lookOf(d: Element | undefined): Style {
    const s = this.font(kid(d, 'font')), f = kid(d, 'fill'), p = kid(f, 'patternFill')
    const bg = p && att(p, 'patternType') === 'none' ? null : this.color(kid(p, 'bgColor')) ?? this.color(kid(p, 'fgColor')) ?? this.color(deep(kid(f, 'gradientFill'), 'color')[0] ?? null)
    if (bg) s.bg = { rgb: bg }
    const bd = this.lines(kid(d, 'border'), { left: 'l', right: 'r', top: 't', bottom: 'b' }), n = att(kid(d, 'numFmt'), 'formatCode')
    if (bd) s.bd = bd
    if (n) s.n = { pattern: n }
    return s
  }
  private inner(i: string) { const b = this.lines(kid(this.dxf(i), 'border'), { horizontal: 'rows', vertical: 'cols' }); return (b ?? {}) as { rows?: IBorderStyleData; cols?: IBorderStyleData } }
  private lines(e: Element | null, names: Record<string, string>): Record<string, IBorderStyleData> | null {
    const o: Record<string, IBorderStyleData> = {}
    for (const [n, k] of Object.entries(names)) { const b = kid(e, n), st = LINES.indexOf(att(b, 'style') ?? 'none'); if (st > 0) o[k] = { s: st, cl: { rgb: this.color(kid(b, 'color')) ?? '#000000' } } }
    return Object.keys(o).length ? o : null
  }
  /** What the table around a cell gives it, less what the cell says itself. Null outside tables. */
  tabled(sheet: string, r: number, c: number, own: Style | null | undefined): Style | null {
    for (const [t, g] of this.places(sheet)) {
      if (r < g.startRow || r > g.endRow || c < g.startColumn || c > g.endColumn) continue
      const s = tableLook(t, g, r, c), plain = this.known[0] ?? {}, o = { ...own }
      // The plain font of the book is no choice of the cell's.
      for (const k of ['ff', 'fs', 'cl', 'bl', 'it'] as const) if (JSON.stringify(o[k]) === JSON.stringify(plain[k])) delete o[k]
      return { ...plain, ...s, ...o, ...(s.bd && o.bd && { bd: { ...s.bd, ...o.bd } }) }
    }
    return null
  }
  /** The book with what its tables give their cells written on the cells themselves, for files that know no such tables. */
  plain(book: IWorkbookData) {
    for (const id of book.sheetOrder) {
      const w = book.sheets[id] as IWorksheetData, D = (w.cellData ??= {}) as unknown as Record<number, Record<number, ICellData>>
      for (const [, g] of this.places(id)) for (let r = g.startRow; r <= Math.min(g.endRow, g.startRow + 100000); r++) for (let c = g.startColumn; c <= g.endColumn; c++) { const x = D[r]?.[c], own = typeof x?.s === 'string' ? book.styles[x.s] : x?.s, s = this.tabled(id, r, c, own as never); if (s) (D[r] ??= {})[c] = { ...x, s: s as never } }
    }
    return book
  }
  private placed: { n: number; at: Map<string, [Table, IRange][]> } = { n: -1, at: new Map() }
  private places(sheet: string): [Table, IRange][] {
    if (this.placed.n !== this.moves.length) this.placed = { n: this.moves.length, at: new Map() }
    let l = this.placed.at.get(sheet)
    if (!l) {
      l = []
      for (const t of this.sheets.find((q) => q.id === sheet)?.tables ?? []) { let v: string | null = t.ref; for (const m of this.moves) if (v && m.sheet === sheet) v = shiftRef(v, m); if (v) l.push([t, range(v)]) }
      this.placed.at.set(sheet, l)
    }
    return l
  }
  /** Rules that color cells. Ones the grid has no word for stay as XML. */
  private readRules(s: Sheet, x: Element): unknown[] {
    const out: unknown[] = []
    let n = 0
    const main = kids(x).filter((e) => e.localName === 'conditionalFormatting').flatMap((cf) => kids(cf).filter((e) => e.localName === 'cfRule').map((e) => ({ e, more: false, places: att(cf, 'sqref') ?? '' })))
    // Newer Excels keep some of a rule, or all of it, in a second list at the end of the sheet.
    const later = deep(kid(x, 'extLst'), 'conditionalFormatting').flatMap((cf) => kids(cf).filter((e) => e.localName === 'cfRule').map((e) => ({ e, more: true, places: kid(cf, 'sqref')?.textContent ?? '' })))
    const twin = new Map(later.map((l) => [att(l.e, 'id') ?? '', l.e])), named = new Set(main.map((m) => deep(kid(m.e, 'extLst'), 'id')[0]?.textContent ?? '').filter(Boolean))
    const all = [...main, ...later.filter((l) => !named.has(att(l.e, 'id') ?? ''))].map((q) => ({ ...q, ranges: q.places.split(' ').filter(Boolean).map(range) })).filter((q) => q.ranges.length).sort((a, b) => +(att(a.e, 'priority') ?? 0) - +(att(b.e, 'priority') ?? 0))
    const NUM: Record<string, string> = { greaterThan: 'greaterThan', greaterThanOrEqual: 'greaterThanOrEqual', lessThan: 'lessThan', lessThanOrEqual: 'lessThanOrEqual', equal: 'equal', notEqual: 'notEqual', between: 'between', notBetween: 'notBetween' }, SIGN: Record<string, string> = { greaterThan: '>', greaterThanOrEqual: '>=', lessThan: '<', lessThanOrEqual: '<=', equal: '=', notEqual: '<>' }
    for (const { e, ranges, more } of all) {
      const t = att(e, 'type') ?? '', op = att(e, 'operator') ?? '', fs = kids(e).filter((k) => /^(formula|f)$/.test(k.localName)).map((k) => k.textContent ?? ''), own = kid(e, 'dxf'), style = own ? this.lookOf(own) : this.look(att(e, 'dxfId')), at = cellRef(ranges[0].startRow, ranges[0].startColumn)
      const limit = (c: Element | undefined) => att(c, 'val') ?? kid(c, 'f')?.textContent ?? null
      const val = (c: Element | undefined) => { const v = limit(c); return { type: ({ min: 'min', max: 'max', autoMin: 'min', autoMax: 'max', num: 'num', percent: 'percent', percentile: 'percentile', formula: 'formula' } as Record<string, string>)[v !== null && isNaN(+v) ? 'formula' : att(c, 'type') ?? 'min'] ?? 'min', ...(v !== null && { value: isNaN(+v) ? '=' + v : +v }) } }
      let rule: Record<string, unknown> | null = null
      if (t === 'cellIs' && NUM[op] && fs.length && fs.every((f) => f !== '' && !isNaN(+f))) rule = { type: 'highlightCell', subType: 'number', operator: NUM[op], value: fs.length > 1 ? [+fs[0], +fs[1]] : +fs[0], style }
      else if (t === 'cellIs' && SIGN[op] && fs[0]) rule = { type: 'highlightCell', subType: 'formula', value: `=${at}${SIGN[op]}(${fs[0]})`, style }
      else if (t === 'cellIs' && /etween$/.test(op) && fs[1]) rule = { type: 'highlightCell', subType: 'formula', value: op === 'between' ? `=AND(${at}>=(${fs[0]}),${at}<=(${fs[1]}))` : `=OR(${at}<(${fs[0]}),${at}>(${fs[1]}))`, style }
      else if (t === 'expression' && fs[0]) rule = { type: 'highlightCell', subType: 'formula', value: '=' + fs[0], style }
      else if (/^(containsText|notContainsText|beginsWith|endsWith)$/.test(t) && att(e, 'text') !== null) rule = { type: 'highlightCell', subType: 'text', operator: t, value: att(e, 'text'), style }
      else if (/^(notContains|contains)(Blanks|Errors)$/.test(t)) rule = { type: 'highlightCell', subType: 'text', operator: t, style }
      else if (t === 'timePeriod') rule = { type: 'highlightCell', subType: 'timePeriod', operator: att(e, 'timePeriod') ?? 'today', style }
      else if (t === 'duplicateValues' || t === 'uniqueValues') rule = { type: 'highlightCell', subType: t, style }
      else if (t === 'top10') rule = { type: 'highlightCell', subType: 'rank', isBottom: yes(att(e, 'bottom')), isPercent: yes(att(e, 'percent')), value: +(att(e, 'rank') ?? 10), style }
      else if (t === 'aboveAverage' && !att(e, 'stdDev')) rule = { type: 'highlightCell', subType: 'average', operator: (att(e, 'aboveAverage') === '0' ? 'lessThan' : 'greaterThan') + (yes(att(e, 'equalAverage')) ? 'OrEqual' : ''), style }
      else if (t === 'colorScale') { const c = kid(e, 'colorScale'), v = kids(c).filter((k) => k.localName === 'cfvo'), cl = kids(c).filter((k) => k.localName === 'color'); rule = { type: 'colorScale', config: v.map((k, i) => ({ index: i, color: this.color(cl[i]) ?? '#ffffff', value: val(k) })) } }
      else if (t === 'dataBar') {
        const c = kid(e, 'dataBar'), v = kids(c).filter((k) => k.localName === 'cfvo'), x2 = kid(more ? e : twin.get(deep(kid(e, 'extLst'), 'id')[0]?.textContent ?? '') ?? null, 'dataBar')
        const w = kids(x2).filter((k) => k.localName === 'cfvo'), g = ranges.map((q) => ref(q).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')).join(','), end = (i: number) => { const e2 = w[i] ?? v[i], t2 = att(e2, 'type'); return t2 === 'autoMin' ? { type: 'formula', value: `=MIN(0,${g})` } : t2 === 'autoMax' ? { type: 'formula', value: `=MAX(0,${g})` } : val(e2) }
        rule = { type: 'dataBar', isShowValue: att(c, 'showValue') !== '0', config: { min: end(0), max: end(1), isGradient: att(x2, 'gradient') !== '0', positiveColor: this.color(kid(c, 'color') ?? kid(c, 'fillColor')) ?? '#638ec6', nativeColor: (att(x2, 'negativeBarColorSameAsPositive') === '1' ? this.color(kid(c, 'color')) : this.color(kid(x2, 'negativeFillColor'))) ?? '#ff0000' } }
      } else if (t === 'iconSet') {
        const c = kid(e, 'iconSet'), v = kids(c).filter((k) => k.localName === 'cfvo'), own = kids(c).filter((k) => k.localName === 'cfIcon'), set = att(c, 'iconSet') ?? '3TrafficLights1', N = v.length, back = yes(att(c, 'reverse'))
        if (N > 1) rule = { type: 'iconSet', isShowValue: att(c, 'showValue') !== '0', config: v.map((k, i) => { const w = own[i], name = w ? att(w, 'iconSet') ?? 'NoIcons' : set, no = w ? +(att(w, 'iconId') ?? 0) : back ? N - 1 - i : i; return { operator: att(k, 'gte') === '0' ? 'greaterThan' : 'greaterThanOrEqual', value: i ? val(k) : { type: 'min' }, iconType: name === 'NoIcons' ? 'EMPTY_ICON_TYPE' : name, iconId: String(UPWARD.test(name) ? no : +name[0] - 1 - no) } }).reverse() }
      }
      if (rule) { const id = `c${s.id}-${n++}`; s.kept.set(id, { e, more, json: JSON.stringify(rule), style: JSON.stringify(style), top: at, from: ranges.map(ref).join(' ') }); out.push({ cfId: id, ranges, stopIfTrue: yes(att(e, 'stopIfTrue')), rule }) } else if (!more) s.colors.push(e.parentElement!.cloneNode(false).appendChild(e.cloneNode(true)).parentElement as Element)
    }
    return out
  }
  private readChecks(x: Element): unknown[] {
    return kids(kid(x, 'dataValidations')).map((e, i) => ({ uid: 'd' + i, type: att(e, 'type') ?? 'any', operator: att(e, 'operator') ?? 'between', allowBlank: yes(att(e, 'allowBlank')), showDropDown: !yes(att(e, 'showDropDown')), showErrorMessage: yes(att(e, 'showErrorMessage')), error: att(e, 'error') ?? undefined, errorTitle: att(e, 'errorTitle') ?? undefined, errorStyle: { information: 0, stop: 1, warning: 2 }[att(e, 'errorStyle') ?? 'stop'], showInputMessage: yes(att(e, 'showInputMessage')), prompt: att(e, 'prompt') ?? undefined, promptTitle: att(e, 'promptTitle') ?? undefined, formula1: value(e, 'formula1', att(e, 'type')), formula2: value(e, 'formula2', att(e, 'type')), ...(att(e, 'type') === 'list' && { renderMode: 0 }), ranges: (att(e, 'sqref') ?? '').split(' ').filter(Boolean).map(range) }))
  }

  /** Called once the grid has read the book, so later saves know what "unchanged" looks like. */
  settle(book: IWorkbookData) {
    const f = JSON.parse(book.resources?.find((r) => r.name === 'SHEET_DRAWING_PLUGIN')?.data || '{}') as Floats
    for (const s of this.sheets) { s.first = JSON.stringify(shapeOf(book.sheets[s.id])); s.floats = markAll(f[s.id]); this.autos(s, book.sheets[s.id] as IWorksheetData) }
  }

  /** The grid gives some formulas a look of its own (a percent for =5%). Nobody asked for that, so it is not written. */
  private autos(s: Sheet, now: IWorksheetData) {
    for (const line of Object.values(now?.cellData ?? {}) as Record<number, ICellData>[]) for (const c of Object.values(line)) {
      const o = s.seen[(c?.custom as { o?: number } | null)?.o ?? -1]
      if (o?.f && c.s !== o.s) { const k = JSON.stringify(c.s ?? null); if (k !== JSON.stringify(o.s ?? null)) o.auto = k }
    }
  }

  // ---- charts and other things over the cells

  /** Rows and columns that came or went since a chart was last changed move its places along. */
  chart(e: Extra): Chart {
    const go = (d: Data | undefined) => {
      if (typeof d !== 'string') return d
      const i = d.lastIndexOf('!'), id = d.slice(0, i)
      let r: string | null = d.slice(i + 1)
      for (const m of this.moves.slice(e.at ?? 0)) if (r && m.sheet === id) r = shiftRef(r, m)
      return r ? `${id}!${r}` : { lit: [] }
    }
    const c = e.chart!
    return { ...c, series: c.series.map((s) => ({ ...s, ...(s.name !== undefined && { name: go(s.name) }), ...(s.cats !== undefined && { cats: go(s.cats) }), ...(s.size !== undefined && { size: go(s.size) }), vals: go(s.vals)! })) }
  }
  /** Where a pivot table is now, after rows and columns that came or went; null when nothing of it is left. */
  pivot(p: Pivot): Pivot | null {
    let place: string | null = ref({ startRow: p.row, startColumn: p.col, endRow: p.row + p.rows - 1, endColumn: p.col + p.cols - 1 }), i = p.source.lastIndexOf('!'), from: string | null = p.source.slice(i + 1)
    for (const m of this.moves.slice(p.at)) { if (place && m.sheet === p.sheet) place = shiftRef(place, m); if (from && m.sheet === p.source.slice(0, i)) from = shiftRef(from, m) }
    if (!place) return null
    const g = range(place)
    return { ...p, row: g.startRow, col: g.startColumn, rows: g.endRow - g.startRow + 1, cols: g.endColumn - g.startColumn + 1, source: from === null ? '' : p.source.slice(0, i + 1) + from, at: this.moves.length }
  }
  private around(book?: IWorkbookData): Around {
    return {
      pack: this.pack, wb: this.wb, sheets: this.sheets.map((s) => ({ id: s.id, name: book?.sheets[s.id]?.name ?? s.name, path: s.path })), formatId: (p) => this.formatId(p),
      pattern: (id) => (id === null ? undefined : FORMATS[+id] ?? att(kids(kid(this.styles.documentElement, 'numFmts')).find((e) => att(e, 'numFmtId') === id) ?? null, 'formatCode') ?? undefined),
      named: (n) => {
        for (const s of this.sheets) for (const r of this.pack.rels(s.path).values()) if (r.type === 'table') { const t = this.pack.xml(r.target)?.documentElement; if (t && (att(t, 'displayName') ?? att(t, 'name'))?.toLowerCase() === n.toLowerCase()) { const g = range(att(t, 'ref') ?? 'A1'); return `${s.id}!${ref(yes(att(t, 'totalsRowCount')) ? { ...g, endRow: g.endRow - 1 } : g).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}` } }
        return this.setting().place(n)
      },
    }
  }
  private studio: Studio | null = null
  /** What stands over the cells, drawn as Excel draws it. Null when that is a chart, or new here. */
  art(sheet: string, id: string, data: Extra, w: number, hh: number): HTMLElement | null {
    const s = this.sheets.find((q) => q.id === sheet)
    if (!s) return null
    this.studio ??= new Studio(this.pack, WB, null, { w: 800, h: 1000, top: 0, right: 0, bottom: 0, left: 0 })
    if (data.control !== undefined) return this.control(s, id, w, hh)
    const m = /-f(\d+)$/.exec(id), e = m && id.startsWith(sheet + '-') ? insideOf(s.things[+m[1]]) : null
    if (!e) return null
    let b = e
    if (data.parts?.length === 1) { b = e.cloneNode(true) as Element; redo(b, data.parts[0], this.setting()) }
    return this.studio.art(b.localName === 'AlternateContent' ? kids(kids(b)[0])[0] ?? b : b, s.drawing, w, hh)
  }
  private control(s: Sheet, id: string, w: number, hh: number): HTMLElement | null {
    const name = id.slice(s.id.length + 2), e = kids(this.pack.xml(s.old)?.documentElement).find((q) => q.getAttribute('id') === name), c = kid(e, 'ClientData'), kind = att(c, 'ObjectType') ?? ''
    if (!e) return null
    if (kid(e, 'imagedata') || kind === 'Pict') return this.studio!.oldArt(e, s.old, w, hh)
    const text = (deep(e, 'textbox')[0]?.textContent ?? '').replace(/\s+/g, ' ').trim(), on = +(kid(c, 'Checked')?.textContent ?? 0), box = h('div', { style: 'position:absolute;inset:0;display:flex;align-items:center;gap:5px;box-sizing:border-box;padding:0 3px;font:11px Tahoma,Calibri,Carlito,sans-serif;color:#000;overflow:hidden;white-space:nowrap' })
    if (kind === 'Checkbox' || kind === 'Radio') box.append(h('span', { style: `flex:none;width:11px;height:11px;border:1px solid #555;background:${on === 2 ? '#bbb' : '#fff'};border-radius:${kind === 'Radio' ? 6 : 1}px;display:flex;align-items:center;justify-content:center;font:bold 11px/1 sans-serif` }, on === 1 ? (kind === 'Radio' ? '•' : '✓') : ''), text)
    else if (kind === 'Button') { box.style.cssText += ';justify-content:center;background:#e6e6e6;border:1px solid #8a8a8a;border-radius:2px'; box.append(text) }
    else if (kind === 'Drop') { box.style.cssText += ';justify-content:flex-end;background:#fff;border:1px solid #8a8a8a'; box.append('▾') }
    else if (kind === 'GBox') { box.style.cssText += ';align-items:flex-start;overflow:visible'; box.append(h('span', { style: 'position:absolute;inset:6px 0 0 0;border:1px solid #a0a0a0' }), h('span', { style: 'position:relative;margin-left:6px;background:#fff;padding:0 3px' }, text)) }
    else if (kind === 'Label') box.append(text)
    else if (kind === 'Spin' || kind === 'Scroll') { const tall = hh > w; box.style.cssText += `;padding:0;justify-content:space-between;flex-direction:${tall ? 'column' : 'row'};background:#e6e6e6;border:1px solid #8a8a8a`; box.append(tall ? '▴' : '◂', tall ? '▾' : '▸') }
    else if (kind === 'List') box.style.cssText += ';background:#fff;border:1px solid #8a8a8a'
    else return this.studio!.oldArt(e, s.old, w, hh)
    return box
  }
  /** The notes of a sheet by their cells, the older kind and conversations alike. */
  private readNotes(path: string): Map<string, string> {
    const out = new Map<string, string>(), rels = [...this.pack.rels(path).values()], people = new Map<string, string>()
    for (const p of this.pack.order) if (/^xl\/persons\/.*\.xml$/.test(p)) for (const e of deep(this.pack.xml(p)?.documentElement, 'person')) people.set(att(e, 'id') ?? '', att(e, 'displayName') ?? '')
    for (const r of rels) if (r.type === 'comments' && this.pack.has(r.target)) for (const e of deep(this.pack.xml(r.target)?.documentElement, 'comment')) out.set((att(e, 'ref') ?? '').toUpperCase(), words(kid(e, 'text')))
    const said = new Map<string, string[]>()
    for (const r of rels) if (r.type === 'threadedComment' && this.pack.has(r.target)) for (const e of deep(this.pack.xml(r.target)?.documentElement, 'threadedComment')) { const k = (att(e, 'ref') ?? '').toUpperCase(), who = people.get(att(e, 'personId') ?? ''); said.set(k, [...(said.get(k) ?? []), (who ? who + ': ' : '') + (kid(e, 'text')?.textContent ?? '')]) }
    for (const [k, v] of said) out.set(k, v.join('\n\n'))
    return out
  }
  /** Small charts inside cells: the cell, its data and how it is drawn. */
  private sparks = new Map<string, Spark[]>()
  private readSparks(id: string, x: Element) {
    const out: Spark[] = [], tone = (g: Element, n: string, d: string) => this.color(kid(g, n)) ?? d
    for (const g of deep(kid(x, 'extLst'), 'sparklineGroup')) {
      const on = (k: string) => yes(att(g, k)), type = att(g, 'type') ?? 'line', main = tone(g, 'colorSeries', '#376092'), at = (k: string) => (att(g, k + 'AxisType') === 'custom' ? +(att(g, 'manual' + k[0].toUpperCase() + k.slice(1)) ?? NaN) : NaN)
      const look = { type, main, width: +(att(g, 'lineWeight') ?? 0.75) * (4 / 3), markers: on('markers') ? tone(g, 'colorMarkers', main) : '', high: on('high') ? tone(g, 'colorHigh', main) : '', low: on('low') ? tone(g, 'colorLow', main) : '', first: on('first') ? tone(g, 'colorFirst', main) : '', last: on('last') ? tone(g, 'colorLast', main) : '', negative: on('negative') ? tone(g, 'colorNegative', main) : '', axis: on('displayXAxis'), min: at('min'), max: at('max'), back: on('rightToLeft'), zero: att(g, 'displayEmptyCellsAs') === 'zero', group: att(g, 'minAxisType') === 'group' || att(g, 'maxAxisType') === 'group' }
      for (const s of deep(g, 'sparkline')) { const f = kid(s, 'f')?.textContent, c = kid(s, 'sqref')?.textContent; if (f && c) out.push({ ...look, f, cell: c.replace(/\$/g, '') }) }
    }
    if (out.length) this.sparks.set(id, out)
  }
  private sparked: { n: number; at: Map<string, Map<string, Spark & { place: string }>> } = { n: -1, at: new Map() }
  spark(sheet: string, r: number, c: number): (Spark & { place: string }) | null {
    if (!this.sparks.size) return null
    if (this.sparked.n !== this.moves.length) this.sparked = { n: this.moves.length, at: new Map() }
    let l = this.sparked.at.get(sheet)
    if (!l) {
      l = new Map()
      for (const k of this.sparks.get(sheet) ?? []) {
        let a: string | null = k.cell, p = this.setting().place(k.f.includes('!') ? k.f : `'${this.sheets.find((q) => q.id === sheet)?.name.replace(/'/g, "''")}'!${k.f}`)
        for (const m of this.moves) { if (a && m.sheet === sheet) a = shiftRef(a, m); const i = p?.lastIndexOf('!') ?? -1; if (p && m.sheet === p.slice(0, i)) { const q = shiftRef(p.slice(i + 1), m); p = q && p.slice(0, i + 1) + q } }
        if (a && p) l.set(a, { ...k, place: p })
      }
      this.sparked.at.set(sheet, l)
    }
    return l.size ? l.get(cellRef(r, c)) ?? null : null
  }
  /** The value the file had for a formula, for the ones the grid cannot work out. */
  had(sheet: string, o: number | undefined): unknown { return o === undefined ? undefined : this.sheets.find((s) => s.id === sheet)?.seen[o]?.v }
  /** The tables of the file, for formulas that speak of them by name. */
  tablesNamed(): { name: string; sheetId: string; range: IRange; titleMap: Map<string, number>; showHeader: boolean; showFooter: boolean }[] {
    return this.sheets.flatMap((s) => [...this.pack.rels(s.path).values()].filter((r) => r.type === 'table' && this.pack.has(r.target)).flatMap((r) => { const t = this.pack.xml(r.target)?.documentElement, n = att(t, 'displayName') ?? att(t, 'name'); return t && n ? [{ name: n, sheetId: s.id, range: range(att(t, 'ref') ?? 'A1'), titleMap: new Map(kids(kid(t, 'tableColumns')).map((c, i) => [(att(c, 'name') ?? '').replace(/_x([0-9A-Fa-f]{4})_/g, (_, q) => String.fromCharCode(parseInt(q, 16))), i])), showHeader: att(t, 'headerRowCount') !== '0', showFooter: +(att(t, 'totalsRowCount') ?? 0) > 0 }] : [] }))
  }
  private noted: { n: number; at: Map<string, Map<string, string>> } = { n: -1, at: new Map() }
  note(sheet: string, r: number, c: number): string | null {
    if (this.noted.n !== this.moves.length) this.noted = { n: this.moves.length, at: new Map() }
    let l = this.noted.at.get(sheet)
    if (!l) {
      l = new Map()
      for (const [k, v] of this.sheets.find((q) => q.id === sheet)?.notes ?? []) { let a: string | null = k; for (const m of this.moves) if (a && m.sheet === sheet) a = shiftRef(a, m); if (a) l.set(a, v) }
      this.noted.at.set(sheet, l)
    }
    return l.size ? l.get(cellRef(r, c)) ?? null : null
  }
  /** The number of a number format in the file, made when it is new. */
  private formatId(p: string): number {
    const known = Object.entries(FORMATS).find(([, v]) => v === p)?.[0], root = this.styles.documentElement
    if (known) return +known
    let l = kid(root, 'numFmts')
    const had = att(kids(l).find((e) => att(e, 'formatCode') === p) ?? null, 'numFmtId')
    if (had) return +had
    if (!l) { l = this.styles.createElementNS(NS.s, 'numFmts'); root.prepend(l) }
    const e = this.styles.createElementNS(NS.s, 'numFmt'), id = Math.max(163, ...kids(l).map((q) => +(att(q, 'numFmtId') ?? 0))) + 1
    e.setAttribute('numFmtId', String(id)); e.setAttribute('formatCode', p); l.append(e); l.setAttribute('count', String(l.childElementCount)); this.made.set('format' + this.made.size, id)
    return id
  }
  private setting(book?: IWorkbookData, names?: Map<string, string>): Setting {
    const nameOf = (id: string) => book?.sheets[id]?.name ?? names?.get(id) ?? this.sheets.find((s) => s.id === id)?.name ?? ''
    return {
      pack: this.pack, color: (e) => this.ink(e),
      place: (f) => {
        const dn = /^[\w.\u0080-\uffff]+$/.test(f) || /^\[0\]!/.test(f) ? kids(kid(this.wb.documentElement, 'definedNames')).find((e) => att(e, 'name') === f.replace('[0]!', ''))?.textContent : null
        const m = /^('(?:[^']|'')+'|[\w.\u0080-\uffff]+)!(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)$/.exec(dn ?? f)
        if (!m) return null
        const n = m[1].replace(/^'|'$/g, '').replace(/''/g, "'"), id = book ? book.sheetOrder.find((q) => nameOf(q) === n) : this.sheets.find((q) => q.name === n)?.id
        return id ? `${id}!${m[2]}` : null
      },
      formula: (p) => { const i = p.lastIndexOf('!'), n = nameOf(p.slice(0, i)); return `${/^[A-Za-z_\u0080-\uffff][\w.\u0080-\uffff]*$/.test(n) && !/^[A-Za-z]{1,3}\d+$/.test(n) ? n : `'${n.replace(/'/g, "''")}'`}!${p.slice(i + 1)}` },
      look: (d) => (book ? cellsOf(book, d) : []),
      origin: (id) => { const s = this.start?.sheets.find((q) => q.floats.has(id)), m = /-f(\d+)$/.exec(id), e = s && m ? kids(this.start!.pack.xml(s.drawing)?.documentElement)[+m[1]] : undefined; return e ? { e, path: s!.drawing, pack: this.start!.pack, was: s!.floats.get(id)! } : null },
    }
  }
  /** A color the way drawings write it: plain, or one of the theme's made lighter or darker. */
  private ink(e: Element | null | undefined): string | null {
    if (!e) return null
    if (e.localName === 'solidFill') return this.ink(kids(e)[0])
    const at = { lt1: 0, bg1: 0, dk1: 1, tx1: 1, lt2: 2, bg2: 2, dk2: 3, tx2: 3, accent1: 4, accent2: 5, accent3: 6, accent4: 7, accent5: 8, accent6: 9, hlink: 10, folHlink: 11 } as Record<string, number>
    let c = e.localName === 'srgbClr' ? att(e, 'val') : e.localName === 'schemeClr' ? this.colors[at[att(e, 'val') ?? ''] ?? -1] ?? null : e.localName === 'sysClr' ? att(e, 'lastClr') : e.localName === 'prstClr' ? ({ black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', gray: '808080' } as Record<string, string>)[att(e, 'val') ?? ''] ?? null : null
    if (!c) return null
    const n = (k: string) => { const v = att(kid(e, k), 'val'); return v === null ? null : +v / 1e5 }, off = n('lumOff'), mod = n('lumMod')
    if (off) c = shade(c, off); else if (mod !== null) c = shade(c, mod - 1)
    const tint = n('tint'), dark = n('shade')
    if (tint !== null) c = shade(c, 1 - tint); if (dark !== null) c = shade(c, dark - 1)
    return '#' + c.toLowerCase()
  }
  /** Charts and pivot tables find a sheet by its name. */
  private renamed(book: IWorkbookData) {
    const to = new Map(this.sheets.filter((s) => book.sheets[s.id]?.name && book.sheets[s.id].name !== s.name).map((s) => [s.name, book.sheets[s.id].name!]))
    if (!to.size) return
    const form = (n: string) => (/^[A-Za-z_\u0080-\uffff][\w.\u0080-\uffff]*$/.test(n) && !/^[A-Za-z]{1,3}\d+$/.test(n) ? n : `'${n.replace(/'/g, "''")}'`)
    for (const p of this.pack.order) {
      if (/^xl\/charts\/chart[^/]*\.xml$/.test(p)) { const t = this.pack.xml(p)!; let any = false; for (const e of deep(t.documentElement, 'f')) { const v = (e.textContent ?? '').replace(/('(?:[^']|'')+'|[\w.\u0080-\uffff]+)!/g, (all, q) => { const n = to.get(q.replace(/^'|'$/g, '').replace(/''/g, "'")); return n ? form(n) + '!' : all }); if (v !== e.textContent) { e.textContent = v; any = true } } if (any) this.pack.put(p, t) }
      if (/^xl\/pivotCache\/pivotCacheDefinition[^/]*\.xml$/.test(p)) { const t = this.pack.xml(p)!, e = deep(t.documentElement, 'worksheetSource')[0], n = to.get(att(e, 'sheet') ?? ''); if (n) { e.setAttribute('sheet', n); this.pack.put(p, t) } }
    }
  }

  // ---- writing

  save(book: IWorkbookData, formulas: (sheet: string) => string[][], pivots?: { all: Pivot[]; data(p: Pivot): Column[] }): Bytes {
    const files = { ...this.pack.files }, order = [...this.pack.order], styles = this.styles.cloneNode(true) as XMLDocument, wb = this.wb.cloneNode(true) as XMLDocument, made = new Map(this.made)
    try {
      const res = (n: string) => JSON.parse(book.resources?.find((r) => r.name === n)?.data || '{}') as Record<string, never>
      const rules = res('SHEET_CONDITIONAL_FORMATTING_PLUGIN'), checks = res('SHEET_DATA_VALIDATION_PLUGIN'), filters = res('SHEET_FILTER_PLUGIN')
      const list = kid(this.wb.documentElement, 'sheets')!
      const old = new Map(this.sheets.map((s) => [s.id, s])), nodes: Element[] = []
      let changed = this.moves.length > 0
      for (const m of this.moves) this.shift(m)
      this.renamed(book); this.start = { pack: this.pack.copy(), sheets: this.sheets.map((s) => ({ ...s })) }
      const floats = res('SHEET_DRAWING_PLUGIN') as unknown as Floats
      for (const id of book.sheetOrder) {
        const now = book.sheets[id] as IWorksheetData
        let s = old.get(id)
        if (!s) { s = this.addSheet(id, now.name, this.first(id)); changed = true }
        const node = s.node
        node.setAttribute('name', now.name)
        if (now.hidden) node.setAttribute('state', now.hidden === 2 ? 'veryHidden' : 'hidden'); else node.removeAttribute('state')
        nodes.push(node)
        const cf = JSON.stringify(rules[id] ?? []), dv = JSON.stringify(checks[id] ?? []), fl = JSON.stringify(filters[id] ?? null)
        const same = s.first === JSON.stringify(shapeOf(now)), sameCf = same2(cf, s.rules), sameDv = same2(dv, s.checks), sameFl = same2(fl, s.filter)
        const made = writeFloats(s.drawing, s.floats, floats[id], this.setting(book), (e) => this.chart(e))
        if (made) {
          const d = this.pack.xml(s.path)!, e = d.createElementNS(NS.s, 'drawing')
          e.setAttributeNS(NS.r, 'r:id', this.pack.link(s.path, 'drawing', made.replace('xl/', '../')))
          place(d.documentElement, e, SHEET); this.pack.put(s.path, d)
        }
        if (same && sameCf && sameDv && sameFl) continue
        const d = this.pack.xml(s.path)!, x = d.documentElement
        if (!same) { this.writeSheet(s, now, x, book, formulas(id)); changed = true }
        if (!sameCf) this.writeRules(s, x, (rules[id] ?? []) as never)
        if (!sameDv) this.writeChecks(x, (checks[id] ?? []) as never)
        if (!sameFl) writeFilter(x, filters[id] as never)
        this.pack.put(s.path, d)
      }
      // Sheets that were taken out leave with their entry. Names that pointed at a place in the order follow it.
      const place0 = kids(list), gone = [...old.keys()].filter((id) => !book.sheetOrder.includes(id))
      const olds = pivots ? this.pivots.filter((o) => !gone.includes(o.sheet) && !pivots.all.includes(o)) : []
      const others = place0.filter((e) => !this.sheets.some((s) => s.node === e) && !nodes.includes(e))
      // Sheets that are one chart have no tab here. Each stays behind the sheet it was behind.
      const all = [...nodes]
      for (const e of others) { let i = place0.indexOf(e) - 1; while (i >= 0 && !all.includes(place0[i])) i--; all.splice(i < 0 ? 0 : all.indexOf(place0[i]) + 1, 0, e) }
      if (gone.length || all.some((n, i) => place0[i] !== n)) {
        changed = true
        for (const id of gone) { const q = old.get(id)!; this.drop(q.path); this.drop(q.path.replace(/([^/]+)$/, '_rels/$1.rels')) }
        list.replaceChildren(...all)
        const dn = kid(this.wb.documentElement, 'definedNames'), next = kids(list)
        for (const e of kids(dn)) { const l = att(e, 'localSheetId'); if (l !== null) { const k = next.indexOf(place0[+l]); if (k < 0) e.remove(); else e.setAttribute('localSheetId', String(k)) } }
        if (dn && !dn.childElementCount) dn.remove()
        for (const v of deep(this.wb.documentElement, 'workbookView')) { v.removeAttribute('activeTab'); v.removeAttribute('firstSheet') }
      }
      // A pivot table nobody changed is the same object still, and keeps its parts.
      for (const o of olds) { dropPivot(this.around(book), old.get(o.sheet)!.path, o.from!); changed = true }
      for (const p0 of pivots?.all ?? []) if (!this.pivots.includes(p0)) { const p = this.pivot(p0), s = p && this.sheets.find((q) => q.id === p.sheet); if (p && s) { const had = new Set(this.pack.order); writePivot(this.around(book), p, s.path, pivots!.data(p0)); changed = true
        // A file of another program finds its own table again by this.
        const o = p0.from ? this.start?.pack.xml(p0.from)?.documentElement : undefined, m = [...(o?.attributes ?? [])].find((a) => a.namespaceURI?.startsWith('urn:vein') && a.localName === 'o'), part = m && this.pack.order.find((q) => !had.has(q) && /^xl\/pivotTables\/[^/]+\.xml$/.test(q)); if (m && part) { const d = this.pack.xml(part)!; d.documentElement.setAttributeNS(m.namespaceURI, 'v:like', m.value); this.pack.put(part, d) } } }
      this.writeNames(res('SHEET_DEFINED_NAME_PLUGIN') as never)
      if (changed) {
        const calc = [...this.pack.rels(WB).values()].find((r) => r.type === 'calcChain')
        if (calc) this.drop(calc.target)
        let c = kid(this.wb.documentElement, 'calcPr')
        if (!c) { c = this.wb.createElementNS(NS.s, 'calcPr'); place(this.wb.documentElement, c, 'fileVersion fileSharing workbookPr workbookProtection bookViews sheets functionGroups externalReferences definedNames calcPr oleSize customWorkbookViews pivotCaches extLst'.split(' ')) }
        c.setAttribute('fullCalcOnLoad', '1')
        this.pack.put(WB, this.wb)
        if (this.made.size !== made.size || !files['xl/styles.xml']) this.pack.put('xl/styles.xml', this.styles)
      } else if (this.made.size !== made.size) this.pack.put('xl/styles.xml', this.styles)
      return this.pack.pack()
    } finally {
      this.start = null
      this.pack.files = files; this.pack.order = order; this.styles = styles; this.made = made
      // The entries in the list of sheets are looked up again in the copy that was put aside.
      const back = kids(kid(wb.documentElement, 'sheets'))
      this.sheets = this.sheets.filter((s) => back.some((e) => att(e, 'id') === s.rid))
      for (const s of this.sheets) s.node = back.find((e) => att(e, 'id') === s.rid)!
      this.wb = wb
    }
  }
  /** The sheet of the file a copied sheet began as. */
  private first(id: string): Sheet | undefined { let at: string | undefined = id; for (let i = 0; at && i < 99; i++) { at = this.copies.get(at); const s = this.start?.sheets.find((q) => q.id === at); if (s) return s } return undefined }
  private addSheet(id: string, name: string, like?: Sheet): Sheet {
    let n = 1
    while (this.pack.has(`xl/worksheets/sheet${n}.xml`)) n++
    const path = `xl/worksheets/sheet${n}.xml`
    this.pack.put(path, `<worksheet xmlns="${NS.s}" xmlns:r="${NS.r}"><sheetData/></worksheet>`)
    this.pack.declare({ part: path }, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml')
    const rid = this.pack.link(WB, 'worksheet', `worksheets/sheet${n}.xml`)
    const node = this.wb.createElementNS(NS.s, 'sheet'), list = kid(this.wb.documentElement, 'sheets')!
    node.setAttribute('name', name); node.setAttribute('sheetId', String(Math.max(0, ...kids(list).map((e) => +(att(e, 'sheetId') ?? 0))) + 1)); node.setAttributeNS(NS.r, 'r:id', rid)
    list.append(node)
    // Paper, margins, what is printed above and below, and protection come along with a copy.
    if (like && this.start) {
      const d = this.pack.xml(path)!; for (const k of kids(this.start.pack.xml(like.path)?.documentElement)) if (/^(sheetPr|sheetProtection|protectedRanges|printOptions|pageMargins|pageSetup|headerFooter|rowBreaks|colBreaks)$/.test(k.localName)) { const c = d.importNode(k, true) as Element; c.removeAttribute('codeName'); c.removeAttributeNS(NS.r, 'id'); place(d.documentElement, c, SHEET) } this.pack.put(path, d)
      for (const a of like.node.attributes) if (a.namespaceURI?.startsWith('urn:vein')) node.setAttributeNS(a.namespaceURI, 'v:like', a.value)
    }
    const s: Sheet = { id, name, path, rid, node, first: '', tails: [], seen: [], colors: [], rules: '[]', checks: '[]', filter: 'null', drawing: '', floats: new Map(), kept: new Map(), tables: [], old: '', things: [], notes: new Map() }
    this.sheets.push(s)
    return s
  }
  private writeNames(names: Record<string, { name: string; formulaOrRefString: string; localSheetId?: string }>) {
    const root = this.wb.documentElement, tabs = kids(kid(root, 'sheets')), had = kid(root, 'definedNames')
    const before = kids(had).filter((e) => !(att(e, 'name') ?? '').startsWith('_xlnm') && !/#REF!/.test(e.textContent ?? ''))
    const now = Object.values(names).map((n) => ({ name: n.name, f: n.formulaOrRefString.replace(/^=/, ''), at: n.localSheetId && n.localSheetId !== 'AllDefaultWorkbook' ? tabs.indexOf(this.sheets.find((s) => s.id === n.localSheetId)?.node as Element) : -1 }))
    const key = (a: { name: string; f: string; at: number }[]) => JSON.stringify(a.map((x) => [x.name, x.f.replace(/\$/g, ''), x.at]).sort())
    if (key(now) === key(before.map((e) => ({ name: att(e, 'name')!, f: e.textContent ?? '', at: +(att(e, 'localSheetId') ?? -1) })))) return
    const d = had ?? this.wb.createElementNS(NS.s, 'definedNames')
    before.forEach((e) => e.remove())
    for (const n of now) { 
      const was = before.find((e) => att(e, 'name') === n.name && +(att(e, 'localSheetId') ?? -1) === n.at), e = was ?? this.wb.createElementNS(NS.s, 'definedName')
      e.setAttribute('name', n.name); if (n.at >= 0) e.setAttribute('localSheetId', String(n.at))
      if ((e.textContent ?? '').replace(/\$/g, '') !== n.f.replace(/\$/g, '')) e.textContent = n.f
      d.append(e)
    }
    if (!had && d.childElementCount) kid(root, 'sheets')!.after(d)
    this.pack.put(WB, this.wb)
  }
  private drop(p: string) {
    this.pack.drop(p)
    const at = 'xl/_rels/workbook.xml.rels', d = this.pack.xml(at)
    if (d) { kids(d.documentElement).find((e) => (e.getAttribute('Target') ?? '').endsWith(p.split('/').pop()!))?.remove(); this.pack.put(at, d) }
  }

  private writeSheet(s: Sheet, now: IWorksheetData, x: Element, book: IWorkbookData, formulas: string[][]) {
    const d = x.ownerDocument, el = (n: string, a: Record<string, string | number> = {}) => { const e = d.createElementNS(NS.s, n); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); return e }
    const data = el('sheetData'), rows = now.cellData as unknown as Record<number, Record<number, ICellData>>, info = (now.rowData ?? {}) as unknown as Record<number, { h?: number; ah?: number; ia?: number; hd?: number; s?: unknown }>
    const oldRows = new Map(kids(kid(x, 'sheetData')).map((r, i) => [att(r, 'r') ? +att(r, 'r')! - 1 : i, r]))
    const moved = this.moves.some((m) => m.sheet === s.id && m.row)
    const wasRow = new Map<Element, Element>()
    for (const c of s.seen) if (c.e.parentElement) wasRow.set(c.e, c.e.parentElement)
    let maxR = 0, maxC = 0
    const urls = new Map<string, string>()
    for (const r of [...new Set([...Object.keys(rows), ...Object.keys(info)].map(Number))].sort((a, b) => a - b)) {
      const line = rows[r] ?? {}, ri = info[r] ?? {}, cols = Object.keys(line).map(Number).sort((a, b) => a - b)
      const from = cols.map((c) => s.seen[(line[c]?.custom as { o?: number } | null)?.o ?? -1]?.e).find(Boolean), was = (from && wasRow.get(from)) ?? (moved ? null : oldRows.get(r))
      const row = el('row', { r: r + 1 })
      // Things like outline levels stay with the row they were on.
      for (const a of was?.attributes ?? []) if (!/^(r|ht|customHeight|hidden|s|customFormat|spans)$/.test(a.localName)) row.setAttributeNS(a.namespaceURI, a.name, a.value)
      const height = ri.ia === 0 || ri.ia === undefined ? ri.h : ri.ah ?? ri.h
      if (height) { row.setAttribute('ht', String(Math.round(height * 75) / 100)); if (ri.ia === 0) row.setAttribute('customHeight', '1') }
      if (ri.hd) row.setAttribute('hidden', '1')
      if (ri.s) { const k = this.styleOf(ri.s, book); if (k) { row.setAttribute('s', String(k)); row.setAttribute('customFormat', '1') } }
      for (const c of cols) {
        const cell = line[c]
        if (!cell) continue
        const o = s.seen[(cell.custom as { o?: number } | null)?.o ?? -1], f = formulas[r]?.[c] || cell.f || ''
        const fkey = cell.f ?? (cell.si ? '~' + cell.si : '')
        const sameF = !!o && fkey === o.f, plain = cell.p?.body ? cell.p.body.dataStream.replace(/\r\n$/, '').replace(/\r/g, '\n') : cell.v ?? null
        // The grid does not know every function Excel has. Where it gives up, the answer Excel left stays.
        const v: string | number | boolean | null = sameF && o.f && typeof plain === 'string' && /^#(NAME|N\/A|VALUE|REF)/.test(plain) ? (o.v as string) : plain
        let e: Element | null = null
        if (o && sameF && o.p === partOf(cell) && String(o.v ?? '') === String(v ?? '') && !o.f.startsWith('~') && (!o.f || !this.moves.length)) {
          e = d.importNode(o.e, true) as Element
          e.setAttribute('r', cellRef(r, c))
          if (kid(e, 'f') && att(kid(e, 'f'), 't') === 'shared') { const n = el('f'); n.textContent = fileF(f); kid(e, 'f')!.replaceWith(n) }
        } else {
          e = el('c', { r: cellRef(r, c) })
          for (const a of o?.e.attributes ?? []) if (a.namespaceURI?.startsWith('urn:vein')) e.setAttributeNS(a.namespaceURI, a.name, a.value)
          if (f) { const n = el('f'); n.textContent = fileF(f); if (cell.ref && cell.ft === 2) { n.setAttribute('t', 'array'); n.setAttribute('ref', String(cell.ref)) } e.append(n) }
          if (v !== null && v !== undefined && v !== '') {
            if (cell.t === 3 || typeof v === 'boolean') { e.setAttribute('t', 'b'); const n = el('v'); n.textContent = v && v !== '0' ? '1' : '0'; e.append(n) }
            else if (typeof v === 'number' || (cell.t === 2 && !isNaN(+v))) { const n = el('v'); n.textContent = String(+v); e.append(n) }
            else if (f) { e.setAttribute('t', /^#(DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!)$/.test(v) ? 'e' : 'str'); const n = el('v'); n.textContent = clean(v); e.append(n) }
            else { e.setAttribute('t', 'inlineStr'); const is = el('is'); is.append(...this.pieces(String(v), cell, el)); e.append(is) }
          }
        }
        const url = cell.p?.body?.customRanges?.find((q) => q.rangeType === 0)?.properties?.url as string | undefined
        if (url) urls.set(cellRef(r, c), url)
        const own = (o?.auto !== undefined && o.auto === JSON.stringify(cell.s ?? null) ? o.s : cell.s) as typeof cell.s
        // What was typed into a row or column with a look of its own looks that way.
        let k = this.styleOf(own ?? ((ri.s ?? (now.columnData as unknown as Record<number, { s?: unknown }> | undefined)?.[c]?.s) as typeof cell.s), book)
        // Two looks can be the same to the grid and not in the file. The cell keeps the one it had.
        const k0 = +(att(o?.e, 's') ?? 0); if (o && k !== k0 && this.known[k0] && this.known[k] && JSON.stringify(this.known[k0]) === JSON.stringify(this.known[k])) k = k0
        if (k) e.setAttribute('s', String(k)); else e.removeAttribute('s')
        if (!e.childElementCount && !k) continue
        row.append(e); maxC = Math.max(maxC, c)
      }
      if (row.childElementCount || row.attributes.length > 1) { data.append(row); maxR = Math.max(maxR, r) }
    }
    place(x, data, SHEET)
    this.writeLinks(s, x, urls)
    const dim = kid(x, 'dimension'); if (dim) dim.setAttribute('ref', ref({ startRow: 0, startColumn: 0, endRow: maxR, endColumn: maxC }))
    // Columns.
    const cd = (now.columnData ?? {}) as unknown as Record<number, { w?: number; hd?: number; s?: unknown }>, cols = el('cols')
    const tails = s.tails.map((t) => { let at = t.at; for (const m of this.moves) if (m.sheet === s.id && !m.row && at >= m.at) at = !m.gone ? at + m.count : at >= m.at + m.count ? at - m.count : m.at - 1; return { ...t, at, to: t.to >= 16383 ? t.to : t.to + at - t.at } })
    let run: Element | null = null, sig = '', end = -2
    for (const i of Object.keys(cd).map(Number).sort((a, b) => a - b)) {
      const c = cd[i]
      if (!c || (c.w === undefined && !c.hd && !c.s)) continue
      const st = this.styleOf(c.s, book), key = `${c.w}|${c.hd}|${st}`
      if (run && key === sig && end === i - 1) run.setAttribute('max', String(i + 1))
      else { run = el('col', { min: i + 1, max: i + 1, width: Math.round(((c.w ?? now.defaultColumnWidth ?? 64) / this.digit) * 1000) / 1000, customWidth: 1 }); if (c.hd) run.setAttribute('hidden', '1'); if (st) run.setAttribute('style', String(st)); cols.append(run) }
      sig = key; end = i
      const t = tails.find((q) => q.at === i); if (t && t.was === `${c.w}|${c.hd || undefined}|${st || 0}` && cd[i + 1] === undefined) { let to = t.to; while (to > i && Object.keys(cd).some((k) => +k > i && +k <= to)) to = Math.min(...Object.keys(cd).map(Number).filter((k) => k > i)) - 1; run.setAttribute('max', String(to + 1)) }
    }
    if (cols.childElementCount) place(x, cols, SHEET); else kid(x, 'cols')?.remove()
    kid(x, 'mergeCells')?.remove()
    if (now.mergeData?.length) { const m = el('mergeCells', { count: now.mergeData.length }); for (const r of now.mergeData) m.append(el('mergeCell', { ref: ref(r) })); place(x, m, SHEET) }
    // Frozen panes, grid lines and zoom.
    let views = kid(x, 'sheetViews')
    if (!views) { views = el('sheetViews'); views.append(el('sheetView', { workbookViewId: 0 })); place(x, views, SHEET) }
    const view = kids(views)[0], f = now.freeze
    if (now.showGridlines === 0) view.setAttribute('showGridLines', '0'); else view.removeAttribute('showGridLines')
    const pane = kid(view, 'pane'), xs = f?.xSplit ?? 0, ys = f?.ySplit ?? 0
    if (+(att(pane, 'xSplit') ?? 0) !== xs || +(att(pane, 'ySplit') ?? 0) !== ys) {
      for (const k of kids(view)) if (/^(pane|selection)$/.test(k.localName)) k.remove()
      if (xs || ys) view.prepend(el('pane', { ...(xs && { xSplit: xs }), ...(ys && { ySplit: ys }), topLeftCell: cellRef(ys, xs), activePane: xs && ys ? 'bottomRight' : xs ? 'topRight' : 'bottomLeft', state: 'frozen' }))
    }
    const tab = kid(kid(x, 'sheetPr'), 'tabColor')
    if ((this.color(tab) ?? '') !== (now.tabColor ?? '')) { const p = kid(x, 'sheetPr') ?? el('sheetPr'); kid(p, 'tabColor')?.remove(); if (now.tabColor) p.prepend(el('tabColor', { rgb: argb(now.tabColor) })); if (!p.parentElement) x.prepend(p) }
  }

  private pieces(v: string, cell: ICellData, el: (n: string) => Element): Element[] {
    const t = (q: string) => { const n = el('t'); n.textContent = clean(q); if (/^\s|\s$|\n/.test(q)) n.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve'); return n }
    const runs = (cell.p?.body?.textRuns ?? []).filter((q) => q.ts && Object.keys(q.ts).length && q.st < v.length)
    if (!runs.length) return [t(v)]
    const out: Element[] = []
    let n = 0
    const add = (a: number, b: number, ts?: Style) => { if (b <= a) return; const q = el('r'); if (ts) { const f = this.fontEl('rPr', ts, (tag, at = {}) => { const k = el(tag === 'name' ? 'rFont' : tag); for (const [i, w] of Object.entries(at)) k.setAttribute(i, String(w)); return k }); if (f.childElementCount) q.append(f) } q.append(t(v.slice(a, b))); out.push(q) }
    for (const q of runs) { add(n, q.st); add(Math.max(n, q.st), Math.min(q.ed, v.length), q.ts as Style); n = Math.max(n, Math.min(q.ed, v.length)) }
    add(n, v.length)
    return out
  }
  private writeLinks(s: Sheet, x: Element, urls: Map<string, string>) {
    const rels = this.pack.rels(s.path)
    let box = kid(x, 'hyperlinks')
    for (const l of kids(box)) {
      const at = att(l, 'ref') ?? '', u = rels.get(att(l, 'id') ?? '')?.target
      if (!u || !/^(https?|mailto):/i.test(u) || at.includes(':')) continue
      if (urls.get(at) === u) urls.delete(at); else if (!s.seen.some((c) => c.e.getAttribute('r') === at && !c.p)) l.remove()
    }
    for (const [at, u] of urls) {
      if (!/^(https?|mailto):/i.test(u)) continue
      if (!box) { box = x.ownerDocument.createElementNS(NS.s, 'hyperlinks'); place(x, box, SHEET) }
      const l = x.ownerDocument.createElementNS(NS.s, 'hyperlink')
      l.setAttribute('ref', at); l.setAttributeNS(NS.r, 'r:id', this.pack.link(s.path, 'hyperlink', u, true)); box.append(l)
    }
    if (box && !box.childElementCount) box.remove()
  }

  /** The number of a style in the file, made when it is new. */
  private styleOf(s: unknown, book: IWorkbookData): number {
    if (!s) return 0
    if (typeof s === 'string' && /^x\d+$/.test(s) && this.known[+s.slice(1)]) return +s.slice(1)
    const st = (typeof s === 'string' ? book.styles[s] : s) as Style | null
    if (!st) return 0
    const key = JSON.stringify(st), had = this.made.get(key)
    if (had !== undefined) return had
    const same = this.known.findIndex((k) => k && JSON.stringify(k) === key)
    if (same >= 0) return same
    const root = this.styles.documentElement, el = (n: string, a: Record<string, string | number> = {}) => { const e = this.styles.createElementNS(NS.s, n); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); return e }
    const ORDER = 'numFmts fonts fills borders cellStyleXfs cellXfs cellStyles dxfs tableStyles colors extLst'.split(' ')
    const add = (list: string, e: Element) => { let l = kid(root, list); if (!l) { l = el(list); place(root, l, ORDER) } l.append(e); l.setAttribute('count', String(l.childElementCount)); return l.childElementCount - 1 }
    const base = this.known[0] ?? {}
    const xf = el('xf', { numFmtId: 0, fontId: add('fonts', this.fontEl('font', { ff: base.ff, fs: base.fs, ...st }, el)), fillId: 0, borderId: 0, xfId: 0, applyFont: 1 })
    if (st.bg?.rgb) { const f = el('fill'), p = el('patternFill', { patternType: 'solid' }); p.append(el('fgColor', { rgb: argb(st.bg.rgb) })); f.append(p); xf.setAttribute('fillId', String(add('fills', f))); xf.setAttribute('applyFill', '1') }
    if (st.bd) {
      const all = st.bd as Record<string, IBorderStyleData | null>, down = all.tl_br?.s, up = all.bl_tr?.s, b = el('border', { ...(up && { diagonalUp: 1 }), ...(down && { diagonalDown: 1 }) })
      for (const [n, k] of [['left', 'l'], ['right', 'r'], ['top', 't'], ['bottom', 'b'], ['diagonal', down ? 'tl_br' : up ? 'bl_tr' : '']]) { const e = el(n), v = k ? all[k] : null; if (v?.s) { e.setAttribute('style', LINES[v.s] ?? 'thin'); e.append(el('color', { rgb: argb(v.cl?.rgb ?? '#000000') })) } b.append(e) }
      xf.setAttribute('borderId', String(add('borders', b))); xf.setAttribute('applyBorder', '1')
    }
    const p = st.n?.pattern
    if (p && !/^general$/i.test(p)) {
      let id = Object.entries(FORMATS).find(([, v]) => v === p)?.[0]
      id ??= String(this.formatId(p))
      xf.setAttribute('numFmtId', id); xf.setAttribute('applyNumberFormat', '1')
    }
    const a = el('alignment'), ht = ['', 'left', 'center', 'right', 'justify', 'justify', 'distributed'][st.ht ?? 0], vt = ['', 'top', 'center', 'bottom'][st.vt ?? 0]
    if (ht) a.setAttribute('horizontal', ht)
    if (vt) a.setAttribute('vertical', vt)
    if (st.tb === 3) a.setAttribute('wrapText', '1')
    if (st.stf) a.setAttribute('shrinkToFit', '1')
    if (st.tr?.v) a.setAttribute('textRotation', '255'); else if (st.tr?.a) a.setAttribute('textRotation', String(st.tr.a < 0 ? -st.tr.a : 90 + st.tr.a))
    const ind = Math.round(((ht === 'right' ? st.pd?.r : st.pd?.l) ?? 0) / 9)
    if (ind > 0 && ht) a.setAttribute('indent', String(ind))
    if (a.attributes.length) { xf.append(a); xf.setAttribute('applyAlignment', '1') }
    const n = add('cellXfs', xf)
    this.made.set(key, n)
    return n
  }
  private fontEl(tag: string, st: Style, el: (n: string, a?: Record<string, string | number>) => Element): Element {
    const f = el(tag)
    if (st.bl) f.append(el('b'))
    if (st.it) f.append(el('i'))
    if (st.st?.s) f.append(el('strike'))
    if (st.ul?.s) f.append(el('u'))
    if (st.va === 3 || st.va === 2) f.append(el('vertAlign', { val: st.va === 3 ? 'superscript' : 'subscript' }))
    if (st.fs) f.append(el('sz', { val: st.fs }))
    if (st.cl?.rgb) f.append(el('color', { rgb: argb(st.cl.rgb) }))
    if (st.ff) f.append(el('name', { val: st.ff.split(',')[0].replace(/["']/g, '') }))
    return f
  }

  private writeRules(s: Sheet, x: Element, rules: { cfId?: string; ranges: IRange[]; stopIfTrue?: boolean; rule: Record<string, never> }[]) {
    const d = x.ownerDocument, el = (n: string, a: Record<string, string | number | undefined> = {}) => { const e = d.createElementNS(NS.s, n); for (const [k, v] of Object.entries(a)) if (v !== undefined) e.setAttribute(k, String(v)); return e }
    kids(x).filter((e) => e.localName === 'conditionalFormatting').forEach((e) => e.remove())
    const out: Element[] = []
    const stay = new Set<string>(), idOf = (e: Element) => att(e, 'id') ?? ''
    rules.forEach(({ cfId, ranges, stopIfTrue, rule: r0 }, i) => {
      const old = s.kept.get(cfId ?? ''), same = old && old.json === JSON.stringify(r0) && ranges[0] && (old.top === cellRef(ranges[0].startRow, ranges[0].startColumn) || /^(colorScale|dataBar|iconSet|top10|aboveAverage|duplicateValues|uniqueValues)$/.test(att(old.e, 'type') ?? ''))
      // A rule nobody touched goes back as it was, with all the grid has no word for.
      if (same) {
        const list = ranges.map(ref).join(' ')
        if (old.more) { const l = deep(kid(x, 'extLst'), 'cfRule').find((q) => idOf(q) === idOf(old.e)), q = kid(l?.parentElement ?? null, 'sqref'); stay.add(idOf(old.e)); l?.setAttribute('priority', String(i + 1)); if (q && old.from !== list) q.textContent = list; return }
        const e = old.e.cloneNode(true) as Element, box = el('conditionalFormatting', { sqref: list })
        e.setAttribute('priority', String(i + 1)); if (stopIfTrue) e.setAttribute('stopIfTrue', '1'); else e.removeAttribute('stopIfTrue')
        const id = deep(kid(e, 'extLst'), 'id')[0]?.textContent, two = id ? deep(kid(x, 'extLst'), 'cfRule').find((q) => idOf(q) === id) : undefined
        if (two) { stay.add(id!); const q = kid(two.parentElement, 'sqref'); if (q && old.from !== list) q.textContent = list }
        box.append(e); out.push(box); return
      }
      const r = r0 as Record<string, unknown>, box = el('conditionalFormatting', { sqref: ranges.map(ref).join(' ') }), e = el('cfRule', { priority: i + 1 }), at = cellRef(ranges[0].startRow, ranges[0].startColumn)
      const set = (type: string, a: Record<string, string | number | undefined> = {}, ...f: unknown[]) => { e.setAttribute('type', type); for (const [k, v] of Object.entries(a)) if (v !== undefined) e.setAttribute(k, String(v)); for (const t of f) { const n = el('formula'); n.textContent = String(t).replace(/^=/, ''); e.append(n) } }
      const vo = (v: { type: string; value?: unknown }) => el('cfvo', { type: v.type, val: v.value === undefined ? undefined : String(v.value).replace(/^=/, '') })
      const q = `"${String(r.value ?? '').replace(/"/g, '""')}"`, len = String(r.value ?? '').length
      if (stopIfTrue) e.setAttribute('stopIfTrue', '1')
      if (r.type === 'highlightCell') {
        const st = r.style as Style, was = old && !old.more && old.style === JSON.stringify(st) ? att(old.e, 'dxfId') : null, dx = this.styles.createElementNS(NS.s, 'dxf'), mk = (n: string, a: Record<string, string | number> = {}) => { const k = this.styles.createElementNS(NS.s, n); for (const [p, v] of Object.entries(a)) k.setAttribute(p, String(v)); return k }
        const font = this.fontEl('font', { ...st, ff: undefined, fs: undefined }, mk)
        if (font.childElementCount) dx.append(font)
        if (st?.n?.pattern) dx.append(mk('numFmt', { numFmtId: this.formatId(st.n.pattern), formatCode: st.n.pattern }))
        if (st?.bg?.rgb) { const f = mk('fill'), p = mk('patternFill'); p.append(mk('bgColor', { rgb: argb(st.bg.rgb) })); f.append(p); dx.append(f) }
        if (st?.bd) { const b = mk('border'); for (const [k, v] of [['left', st.bd.l], ['right', st.bd.r], ['top', st.bd.t], ['bottom', st.bd.b]] as const) if (v?.s) { const q = mk(k, { style: LINES[v.s] ?? 'thin' }); q.append(mk('color', { rgb: argb(v.cl?.rgb ?? '#000000') })); b.append(q) } dx.append(b) }
        let l = kid(this.styles.documentElement, 'dxfs')
        if (!l) { l = mk('dxfs'); place(this.styles.documentElement, l, 'numFmts fonts fills borders cellStyleXfs cellXfs cellStyles dxfs tableStyles colors extLst'.split(' ')) }
        if (was !== null) e.setAttribute('dxfId', was)
        else if (dx.childElementCount) { l.append(dx); l.setAttribute('count', String(l.childElementCount)); e.setAttribute('dxfId', String(l.childElementCount - 1)); this.made.set('dxf' + this.made.size, 0) }
        const op = String(r.operator ?? '')
        if (r.subType === 'number') set('cellIs', { operator: op }, ...(Array.isArray(r.value) ? r.value : [r.value]))
        else if (r.subType === 'formula') set('expression', {}, r.value)
        else if (r.subType === 'duplicateValues' || r.subType === 'uniqueValues') set(r.subType)
        else if (r.subType === 'rank') set('top10', { rank: Number(r.value), bottom: r.isBottom ? 1 : undefined, percent: r.isPercent ? 1 : undefined })
        else if (r.subType === 'average') set('aboveAverage', { aboveAverage: op.startsWith('less') ? 0 : undefined, equalAverage: op.endsWith('OrEqual') ? 1 : undefined })
        else if (r.subType === 'text') {
          if (op === 'beginsWith') set('beginsWith', { operator: 'beginsWith', text: String(r.value) }, `LEFT(${at},${len})=${q}`)
          else if (op === 'endsWith') set('endsWith', { operator: 'endsWith', text: String(r.value) }, `RIGHT(${at},${len})=${q}`)
          else if (op === 'notContainsText') set('notContainsText', { operator: 'notContains', text: String(r.value) }, `ISERROR(SEARCH(${q},${at}))`)
          else if (op === 'containsText') set('containsText', { operator: 'containsText', text: String(r.value) }, `NOT(ISERROR(SEARCH(${q},${at})))`)
          else if (op === 'containsBlanks') set('containsBlanks', {}, `LEN(TRIM(${at}))=0`)
          else if (op === 'containsErrors') set('containsErrors', {}, `ISERROR(${at})`)
          else if (op === 'notContainsErrors') set('notContainsErrors', {}, `NOT(ISERROR(${at}))`)
          else if (op === 'notContainsBlanks') set('notContainsBlanks', {}, `LEN(TRIM(${at}))>0`)
          else set('expression', {}, op === 'notEqual' ? `${at}<>${q}` : `${at}=${q}`)
        } else if (r.subType === 'timePeriod') { const p = ({ lastWeek: 'lastWeek', thisWeek: 'thisWeek', nextWeek: 'nextWeek', today: 'today', yesterday: 'yesterday', tomorrow: 'tomorrow', last7Days: 'last7Days', lastMonth: 'lastMonth', thisMonth: 'thisMonth', nextMonth: 'nextMonth' } as Record<string, string>)[op] ?? 'today'; set('timePeriod', { timePeriod: p }, p === 'today' ? `FLOOR(${at},1)=TODAY()` : 'TRUE') }
        else return
      } else if (r.type === 'colorScale') { const c = r.config as { color: string; value: { type: string; value?: unknown } }[], k = el('colorScale'); k.append(...c.map((v) => vo(v.value)), ...c.map((v) => el('color', { rgb: argb(v.color) }))); set('colorScale'); e.append(k) }
      else if (r.type === 'dataBar') { const c = r.config as { min: { type: string }; max: { type: string }; positiveColor: string }, k = el('dataBar', { showValue: r.isShowValue === false ? 0 : undefined }); k.append(vo(c.min), vo(c.max), el('color', { rgb: argb(c.positiveColor) })); set('dataBar'); e.append(k) }
      else if (r.type === 'iconSet') {
        const c = [...(r.config as { operator: string; value: { type: string; value?: unknown }; iconType: string; iconId: string }[])].reverse(), N = c.length, name = c[0]?.iconType ?? '', no = (q: { iconType: string; iconId: string }) => (UPWARD.test(q.iconType) ? +q.iconId : +q.iconType[0] - 1 - +q.iconId)
        const up = c.every((q, i) => q.iconType === name && no(q) === i), down = c.every((q, i) => q.iconType === name && no(q) === N - 1 - i)
        if (!/^[345]/.test(name) || +name[0] !== N || !(up || down) || /^(3Stars|3Triangles|5Boxes)$/.test(name)) throw new Error('This mix of icons cannot be written to an Excel file. Choose one of the plain icon sets, such as arrows, lights, flags, signs or quarters.')
        const k = el('iconSet', { iconSet: name, showValue: r.isShowValue === false ? 0 : undefined, reverse: down && !up ? 1 : undefined })
        c.forEach((q, i) => { const v = i ? vo(q.value) : el('cfvo', { type: 'percent', val: 0 }); if (i && q.operator === 'greaterThan') v.setAttribute('gte', '0'); k.append(v) })
        set('iconSet'); e.append(k)
      }
      box.append(e); out.push(box)
    })
    for (const l of deep(kid(x, 'extLst'), 'conditionalFormatting')) { for (const q of kids(l)) if (q.localName === 'cfRule' && !stay.has(idOf(q)) && [...s.kept.values()].some((k) => (k.more ? idOf(k.e) : deep(kid(k.e, 'extLst'), 'id')[0]?.textContent) === idOf(q))) q.remove(); if (!kid(l, 'cfRule')) l.remove() }
    for (const l of deep(kid(x, 'extLst'), 'conditionalFormattings')) if (!l.childElementCount) { const q = l.parentElement!; q.remove() }
    if (kid(x, 'extLst') && !kid(x, 'extLst')!.childElementCount) kid(x, 'extLst')!.remove()
    for (const raw of s.colors) { const b = d.importNode(raw, true) as Element; for (const m of this.moves) if (m.sheet === s.id) b.setAttribute('sqref', shiftList(b.getAttribute('sqref') ?? '', m)); if (b.getAttribute('sqref')) out.push(b) }
    const next = kids(x).find((e) => SHEET.indexOf(e.localName) > SHEET.indexOf('conditionalFormatting')) ?? null
    for (const o of out) x.insertBefore(o, next)
  }
  private writeChecks(x: Element, list: Record<string, unknown>[]) {
    const d = x.ownerDocument, el = (n: string) => d.createElementNS(NS.s, n)
    kid(x, 'dataValidations')?.remove()
    const ok = list.filter((r) => /^(any|list|whole|decimal|date|time|textLength|custom|listMultiple|checkbox)$/.test(String(r.type)))
    if (!ok.length) return
    const box = el('dataValidations')
    box.setAttribute('count', String(ok.length))
    for (const r of ok) {
      const e = el('dataValidation'), t = String(r.type)
      const type = t === 'listMultiple' || t === 'checkbox' ? 'list' : t
      if (type !== 'any') e.setAttribute('type', type)
      if (r.operator && !/^(list|custom|any)$/.test(type)) e.setAttribute('operator', String(r.operator))
      if (r.errorStyle === 0 || r.errorStyle === 2) e.setAttribute('errorStyle', r.errorStyle ? 'warning' : 'information')
      if (r.allowBlank !== false) e.setAttribute('allowBlank', '1')
      if (type === 'list' && r.showDropDown === false) e.setAttribute('showDropDown', '1')
      for (const k of ['showInputMessage', 'showErrorMessage']) if (r[k]) e.setAttribute(k, '1')
      for (const k of ['errorTitle', 'error', 'promptTitle', 'prompt']) if (r[k]) e.setAttribute(k, String(r[k]))
      e.setAttribute('sqref', (r.ranges as IRange[]).map(ref).join(' '))
      const f1 = t === 'checkbox' ? 'TRUE,FALSE' : r.formula1
      if (f1 !== undefined && f1 !== '') { const f = el('formula1'); f.textContent = type === 'list' && !String(f1).startsWith('=') ? `"${String(f1).replace(/"/g, '""')}"` : String(f1).replace(/^=/, ''); e.append(f) }
      if (r.formula2 !== undefined && r.formula2 !== '') { const f = el('formula2'); f.textContent = String(r.formula2).replace(/^=/, ''); e.append(f) }
      box.append(e)
    }
    place(x, box, SHEET)
  }

  /** Rows or columns came or went: everything kept as XML that names a place on the sheet moves along. */
  private shift(m: Move) {
    const s = this.sheets.find((q) => q.id === m.sheet)
    if (!s) return
    const d = this.pack.xml(s.path)!
    for (const e of deep(d.documentElement, '*').filter((q) => /^(dataValidation|hyperlink|autoFilter|ignoredError|protectedRange|conditionalFormatting|sortState|sortCondition)$/.test(q.localName))) for (const k of ['sqref', 'ref']) { const v = e.getAttribute(k); if (v) { const n = shiftList(v, m); if (n) e.setAttribute(k, n); else if (e.localName !== 'autoFilter') { e.remove(); break } } }
    for (const br of deep(d.documentElement, 'brk')) if ((br.parentElement!.localName === 'rowBreaks') === m.row) br.setAttribute('id', String(shiftOne(+(br.getAttribute('id') ?? 0), m) ?? m.at))
    this.pack.put(s.path, d)
    const names = [s.name, `'${s.name.replace(/'/g, "''")}'`]
    const inF = (t: string) => t.replace(/('(?:[^']|'')+'|[\w.\u0080-\uffff]+)!(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)/g, (all, q, a) => (names.includes(q) ? `${q}!${shiftRef(a, m) ?? '#REF!'}` : all))
    for (const r of this.pack.rels(s.path).values()) {
      if (r.outside || !this.pack.has(r.target)) continue
      if (r.type === 'table') { const t = this.pack.xml(r.target)!; for (const e of [t.documentElement, ...deep(t.documentElement, 'autoFilter')]) { const v = e.getAttribute('ref'); if (v) e.setAttribute('ref', shiftRef(v, m) ?? v) } this.pack.put(r.target, t) }
      if (r.type === 'comments') { const t = this.pack.xml(r.target)!; for (const e of deep(t.documentElement, 'comment')) { const n = shiftRef(e.getAttribute('ref') ?? '', m); if (n) e.setAttribute('ref', n); else e.remove() } this.pack.put(r.target, t) }
      if (r.type === 'pivotTable') { const t = this.pack.xml(r.target)!, e = kid(t.documentElement, 'location'), v = att(e, 'ref'); if (v) { e!.setAttribute('ref', shiftRef(v, m) ?? v); this.pack.put(r.target, t) } }
      if (r.type === 'drawing') { const t = this.pack.xml(r.target)!; for (const e of deep(t.documentElement, m.row ? 'row' : 'col')) if (/^(from|to)$/.test(e.parentElement!.localName)) e.textContent = String(shiftOne(+(e.textContent ?? 0), m) ?? m.at); this.pack.put(r.target, t) }
      if (r.type === 'vmlDrawing') this.pack.put(r.target, this.pack.text(r.target).replace(m.row ? /<x:Row>(\d+)<\/x:Row>/g : /<x:Column>(\d+)<\/x:Column>/g, (_, n) => (m.row ? `<x:Row>${shiftOne(+n, m) ?? m.at}</x:Row>` : `<x:Column>${shiftOne(+n, m) ?? m.at}</x:Column>`)))
    }
    for (const p of this.pack.order) if (/^xl\/charts\/chart[^/]*\.xml$/.test(p)) { const t = this.pack.xml(p)!, all = deep(t.documentElement, 'f'); let any = false; for (const e of all) { const n = inF(e.textContent ?? ''); if (n !== e.textContent) { e.textContent = n; any = true } } if (any) this.pack.put(p, t) }
    for (const p of this.pack.order) if (/^xl\/pivotCache\/pivotCacheDefinition[^/]*\.xml$/.test(p)) { const t = this.pack.xml(p)!, e = deep(t.documentElement, 'worksheetSource')[0], v = att(e, 'ref'), n = v && att(e, 'sheet') === s.name ? shiftRef(v, m) : null; if (n && n !== v) { e.setAttribute('ref', n); this.pack.put(p, t) } }
    for (const e of kids(kid(this.wb.documentElement, 'definedNames'))) e.textContent = inF(e.textContent ?? '')
  }
}

// ---- small things

const rich = (v: string, runs: Run[], url?: string) => ({ id: 'd', documentStyle: {}, body: { dataStream: v.replace(/\n/g, '\r') + '\r\n', textRuns: runs, paragraphs: [...[...v.matchAll(/\n/g)].map((m) => ({ startIndex: m.index })), { startIndex: v.length }], sectionBreaks: [{ startIndex: v.length + 1 }], customRanges: url ? [{ startIndex: 0, endIndex: v.length - 1, rangeId: 'link', rangeType: 0, properties: { url } }] : [] } })
const partOf = (c: ICellData) => { const b = c.p?.body; return b ? JSON.stringify([(b.textRuns ?? []).map((r) => [r.st, r.ed, r.ts]), (b.customRanges ?? []).map((r) => r.properties?.url)]) : '' }
const parse = (s: string) => new DOMParser().parseFromString(s, 'application/xml')
const yes = (v: string | null) => v === '1' || v === 'true'
const words = (e: Element | null) => (e ? deep(e, 't').filter((t) => t.parentElement?.localName !== 'rPh').map((t) => t.textContent).join('') : '').replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
const argb = (c: string) => { const m = /^rgba?\((\d+), ?(\d+), ?(\d+)/.exec(c); return 'FF' + (m ? [m[1], m[2], m[3]].map((v) => (+v).toString(16).padStart(2, '0')).join('') : c.replace('#', '')).toUpperCase().slice(0, 6).padEnd(6, '0') }
const plainF = (f: string) => f.replace(/_xlfn\.(_xlws\.)?/g, '').replace(/_xlpm\./g, '')
const NEW = /(?<![\w.])(XLOOKUP|XMATCH|UNIQUE|SEQUENCE|RANDARRAY|LET|LAMBDA|TEXTJOIN|CONCAT|IFS|SWITCH|MAXIFS|MINIFS|SORTBY|VSTACK|HSTACK|TOCOL|TOROW|WRAPROWS|WRAPCOLS|TAKE|DROP|CHOOSECOLS|CHOOSEROWS|EXPAND|TEXTSPLIT|TEXTBEFORE|TEXTAFTER|MAP|REDUCE|SCAN|BYROW|BYCOL|MAKEARRAY|ISOMITTED|IFNA|XOR|DAYS|FORMULATEXT|ISFORMULA|NUMBERVALUE|SHEET|SHEETS|UNICHAR|UNICODE|STDEV\.S|STDEV\.P|VAR\.S|VAR\.P|MODE\.SNGL|PERCENTILE\.INC|PERCENTILE\.EXC|QUARTILE\.INC|QUARTILE\.EXC|RANK\.EQ|RANK\.AVG|NORM\.DIST|NORM\.INV|CEILING\.MATH|FLOOR\.MATH|FORECAST\.LINEAR)\(/g
/** A formula as Excel stores it: newer functions carry a prefix, or older versions call them unknown. */
const fileF = (f: string) => f.replace(/^=/, '').split(/("(?:[^"]|"")*")/).map((p, i) => (i % 2 ? p : p.replace(NEW, '_xlfn.$1(').replace(/(?<![\w.])(SORT|FILTER)\(/g, '_xlfn._xlws.$1('))).join('')
const pickText = (s: Style): IStyleData => ({ ff: s.ff, fs: s.fs, vt: 3 })
const value = (e: Element, n: string, type: string | null) => { const t = kid(e, n)?.textContent; if (t === undefined || t === null || t === '') return undefined; const m = /^"(.*)"$/s.exec(t); return type === 'list' && m ? m[1].replace(/""/g, '"') : /^-?[\d.]+$/.test(t) ? t : '=' + t }
/** What counts as a change to a sheet: not where it is scrolled, and not what the grid adds by itself. */
function shapeOf(s: Partial<IWorksheetData> | undefined): unknown {
  if (!s) return null
  const cells: unknown[] = []
  for (const [r, row] of Object.entries((s.cellData ?? {}) as Record<string, Record<string, ICellData>>)) for (const [c, x] of Object.entries(row ?? {})) if (x && (x.v ?? x.f ?? x.si ?? x.s ?? x.p) !== null && (x.v ?? x.f ?? x.si ?? x.s ?? x.p) !== undefined) cells.push([r, c, x.v ?? null, x.f ?? null, x.si ?? null, x.s ?? null, x.p?.body?.dataStream ?? null, partOf(x)])
  const rows = Object.entries((s.rowData ?? {}) as Record<string, { h?: number; hd?: number; ia?: number; s?: unknown }>).filter(([, v]) => v && (v.hd || v.s || (v.h && v.ia === 0))).map(([k, v]) => [k, v.ia === 0 ? v.h : 0, v.hd ?? 0, v.s ?? null])
  const cols = Object.entries((s.columnData ?? {}) as Record<string, { w?: number; hd?: number; s?: unknown }>).filter(([, v]) => v && (v.w || v.hd || v.s)).map(([k, v]) => [k, v.w ?? null, v.hd ?? 0, v.s ?? null])
  return [cells, rows, cols, s.mergeData ?? [], s.freeze?.xSplit ?? 0, s.freeze?.ySplit ?? 0, s.showGridlines ?? 1, s.tabColor ?? '']
}
/** Equal once the bits the grid fills in by itself are set aside. */
function same2(a: string, b: string): boolean {
  const tidy = (s: string) => JSON.stringify(JSON.parse(s), (k, v) => (v === undefined || v === null || k === 'uid' || k === 'cfId' || k === 'rangeType' || k === 'unitId' || k === 'sheetId' || k === 'cachedFilteredOut' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v))
  return a === b || tidy(a) === tidy(b)
}
function shiftOne(n: number, m: Move): number | null { if (n < m.at) return n; if (!m.gone) return n + m.count; return n < m.at + m.count ? null : n - m.count }
function shiftRef(s: string, m: Move): string | null {
  const a = range(s), k = m.row ? (['startRow', 'endRow'] as const) : (['startColumn', 'endColumn'] as const)
  let from = shiftOne(a[k[0]], m), to = shiftOne(a[k[1]], m)
  if (from === null && to === null) return null
  from ??= m.at; to ??= m.at - 1
  const b = { ...a, [k[0]]: from, [k[1]]: to }
  if (!s.includes('$')) return ref(b)
  const d = (r: number, c: number) => `$${col(c)}$${r + 1}`
  return s.includes(':') ? `${d(b.startRow, b.startColumn)}:${d(b.endRow, b.endColumn)}` : d(b.startRow, b.startColumn)
}
/** What a place holds right now, read from a saved copy of the book. */
function cellsOf(book: IWorkbookData, d: Data): Cell[] {
  if (typeof d !== 'string') return d.lit.map((v) => ({ v, t: String(v ?? '') }))
  const i = d.lastIndexOf('!'), g = range(d.slice(i + 1)), rows = book.sheets[d.slice(0, i)]?.cellData as Record<number, Record<number, ICellData>> | undefined, out: Cell[] = []
  for (let r = g.startRow; r <= g.endRow && out.length < 32000; r++) for (let c = g.startColumn; c <= g.endColumn; c++) { const v = rows?.[r]?.[c]?.v ?? null; out.push({ v: v as Cell['v'], t: String(v ?? '') }) }
  return out
}
const shiftList = (s: string, m: Move) => s.split(' ').filter(Boolean).map((r) => shiftRef(r, m)).filter(Boolean).join(' ')
function readFilter(e: Element | null) {
  if (!e || !att(e, 'ref')) return null
  return { ref: range(att(e, 'ref')!), filterColumns: kids(e).filter((c) => c.localName === 'filterColumn').map((c) => {
    const f = kid(c, 'filters'), cf = kid(c, 'customFilters'), id = +(att(c, 'colId') ?? 0)
    return { colId: id, ...(f && { filters: { ...(yes(att(f, 'blank')) && { blank: true }), filters: kids(f).filter((k) => k.localName === 'filter').map((k) => att(k, 'val') ?? '') } }), ...(cf && { customFilters: { ...(yes(att(cf, 'and')) && { and: 1 }), customFilters: kids(cf).map((k) => ({ val: att(k, 'val') ?? '', ...(att(k, 'operator') && { operator: att(k, 'operator') }) })) } }) }
  }) }
}
function writeFilter(x: Element, f: { ref: IRange; filterColumns?: { colId: number; filters?: { blank?: boolean; filters?: string[] }; customFilters?: { and?: number; customFilters: { val: string | number; operator?: string }[] } }[] } | undefined) {
  kid(x, 'autoFilter')?.remove()
  if (!f?.ref) return
  const d = x.ownerDocument, el = (n: string, a: Record<string, string | number | undefined> = {}) => { const e = d.createElementNS(NS.s, n); for (const [k, v] of Object.entries(a)) if (v !== undefined) e.setAttribute(k, String(v)); return e }
  const a = el('autoFilter', { ref: ref(f.ref) })
  for (const c of f.filterColumns ?? []) {
    const k = el('filterColumn', { colId: c.colId })
    if (c.filters) { const l = el('filters', { blank: c.filters.blank ? 1 : undefined }); for (const v of c.filters.filters ?? []) l.append(el('filter', { val: v })); k.append(l) }
    else if (c.customFilters) { const l = el('customFilters', { and: c.customFilters.and ? 1 : undefined }); for (const v of c.customFilters.customFilters) l.append(el('customFilter', { operator: v.operator, val: v.val })); k.append(l) }
    else continue
    a.append(k)
  }
  place(x, a, SHEET)
}
