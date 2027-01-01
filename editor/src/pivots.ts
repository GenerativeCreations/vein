/** Pivot tables in the grid: their cells, their look, the panel that builds them, and the same for agents. */
import { CommandType, ICommandService, IUndoRedoService, InterceptorEffectEnum, numfmt, type Injector } from '@univerjs/core'
import { INTERCEPTOR_POINT, SheetInterceptorService } from '@univerjs/sheets'
import type { FUniver } from '@univerjs/presets'
import { clamp, h, icon, type Frame, type More } from './kit'
import { AGAINST, ALONG, HOWS, LIMITS, NAMED, PARTS, SHOWS, columnsNamed, formula, itemsOf, layOut, placeId, placeName, valueName, type As, type Cell, type Column, type DatePart, type How, type Item, type Key, type Kind, type Laid, type Layout, type LimitKind, type Pivot, type Place, type Val, type Value } from './pivot'
import { cellRef, range, ref, type Xlsx } from './xlsx'

type Book = NonNullable<ReturnType<FUniver['getActiveWorkbook']>>
type Area = { startRow: number; startColumn: number; endRow: number; endColumn: number }
type Zone = 'pages' | 'cols' | 'rows' | 'values'
const ZONES: [Zone, string][] = [['pages', 'Filters'], ['cols', 'Columns'], ['rows', 'Rows'], ['values', 'Values']]
const SET = 'vein.mutation.set-pivot', EMPTY = { rows: 18, cols: 3 }
const LOOKS: [string, string][] = [['', 'Plain'], ...(['Light', 'Medium'] as const).flatMap((w) => ['Gray', 'Blue', 'Orange', 'Silver', 'Gold', 'Sky', 'Green'].map((c, i): [string, string] => [`PivotStyle${w}${(w === 'Light' ? 15 : 8) + i}`, `${w}, ${c.toLowerCase()}`]))]
const ACCENT = ['#595959', '#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47']
const mix = (c: string, k: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * (1 - k) + 255 * k).toString(16).padStart(2, '0')).join('')
const isDate = (p?: string) => !!p && !/general/i.test(p) && /[dmyhs]/i.test(p.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ''))
const cut = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) as T

export function pivotsOn(api: FUniver, inject: Injector, book: Book, file: Xlsx, frame: Frame, el: HTMLElement, box: HTMLElement, busy: () => boolean) {
  const commands = inject.get(ICommandService), undoing = inject.get(IUndoRedoService), unit = book.getId()
  const all = new Map<string, Pivot>(file.pivots.map((p) => [p.id, p]))
  let due = 0, turn = 0, shut = '', open = '', drawn = '', shown: string | null = null
  const sheetId = () => book.getActiveSheet().getSheetId(), sheetOf = (id: string) => book.getSheetBySheetId(id)
  const s0 = commands.registerCommand({ id: SET, type: CommandType.MUTATION, handler: (_: unknown, q: { id: string; to: Pivot | null }) => { if (q.to) all.set(q.id, q.to); else all.delete(q.id); turn++; return true } } as never)
  /** Where they are now. A sheet that is gone takes its tables along. */
  let list0: Pivot[] = [], listTurn = -1
  const list = () => { if (listTurn !== turn) { listTurn = turn; list0 = [...all.values()].map((p) => (sheetOf(p.sheet) ? file.pivot(p) : null)).filter((p): p is Pivot => !!p) } return list0 }
  const find = (id: string) => list().find((p) => p.id === id)
  const above = (p: Pivot) => (p.on.pages.length ? p.on.pages.length + 1 : 0)
  const whole = (p: Pivot): Area => ({ startRow: Math.max(0, p.row - above(p)), startColumn: p.col, endRow: p.row + p.rows - 1, endColumn: p.col + Math.max(p.cols, p.on.pages.length ? 2 : 1) - 1 })
  const inside = (p: Pivot, r: number, c: number) => (r >= p.row && r < p.row + p.rows && c >= p.col && c < p.col + p.cols) || (r < p.row - 1 && r >= p.row - above(p) && c >= p.col && c < p.col + 2)
  const at = (r: number, c: number, sheet = sheetId()) => list().find((p) => p.sheet === sheet && inside(p, r, c))
  const meet = (a: Area, b: Area) => a.startRow <= b.endRow && b.startRow <= a.endRow && a.startColumn <= b.endColumn && b.startColumn <= a.endColumn
  const hit = (g: Area, sheet = sheetId()) => list().find((p) => p.sheet === sheet && meet(g, whole(p)))
  const here = () => { const c = book.getActiveCell(); return c ? at(c.getRow(), c.getColumn()) : undefined }
  const bare = (p: Pivot) => !p.on.rows.length && !p.on.cols.length && !p.on.values.length

  // ---- the numbers it is made of

  let read: { key: string; data: Column[] } | null = null
  function dataOf(p: Pick<Pivot, 'source'>): Column[] {
    const key = p.source + '|' + turn
    if (read?.key === key) return read.data
    const i = p.source.lastIndexOf('!'), w = i > 0 ? sheetOf(p.source.slice(0, i)) : null
    if (!w) throw new Error('The cells the pivot table is made of are gone.')
    const g = range(p.source.slice(i + 1)), m = w.getSheet().getCellMatrix()
    g.endRow = Math.min(g.endRow, w.getLastRow()); g.endColumn = Math.min(g.endColumn, w.getLastColumn())
    if (g.endRow <= g.startRow) throw new Error('A pivot table needs a row of names and at least one row under it.')
    const names: string[] = [], data: Column[] = []
    for (let c = g.startColumn; c <= g.endColumn; c++) {
      const top = m.getValue(g.startRow, c), name = String(top?.p?.body ? top.p.body.dataStream.replace(/\r\n$/, '').replace(/\r/g, ' ') : top?.v ?? '').trim()
      if (!name) throw new Error(`Every column needs a name in its first row, and ${cellRef(g.startRow, c)} is empty.`)
      names.push(name)
      const v: Val[] = []
      let format: string | undefined, seen = false
      for (let r = g.startRow + 1; r <= g.endRow; r++) {
        const x = m.getValue(r, c), q = x?.p?.body ? x.p.body.dataStream.replace(/\r\n$/, '').replace(/\r/g, '\n') : x?.v ?? null
        v.push(x?.t === 3 ? !!q && q !== '0' : (q as Val))
        if (!seen && typeof q === 'number') { seen = true; format = w.getRange(r, c).getNumberFormat() || undefined; if (/^general$/i.test(format ?? '')) format = undefined }
      }
      data.push({ name, v, date: isDate(format), format })
    }
    columnsNamed(names).forEach((n, k) => { data[k].name = n })
    read = { key, data }
    return data
  }

  // ---- how it looks. The look is drawn, not written into the cells, as Excel does.

  const kinds = new Map<string, { p: Pivot; k: ((r: number, c: number) => Kind) }>()
  const laid = new Map<string, { p: Pivot; l: Laid | null }>()
  /** The table as it was worked out last, or worked out now when it came with the file. */
  const layoutOf = (p: Pivot): Laid | null => {
    const o = all.get(p.id)!, had = laid.get(p.id)
    if (had?.p === o) return had.l
    let l: Laid | null = null
    if (!bare(p)) try { l = layOut(p, dataOf(p)); if (l.cells.length !== p.rows || l.cells[0].length !== p.cols) l = null } catch { /* it stays as it is */ }
    laid.set(p.id, { p: o, l })
    return l
  }
  const kindsOf = (p: Pivot) => {
    const o = all.get(p.id)!, had = kinds.get(p.id)
    if (had?.p === o) return had.k
    const l = layoutOf(p), head = 1 + (p.on.cols.length ? p.on.cols.length + (p.on.values.length > 1 && !p.valuesOnRows ? 1 : 0) : 0)
    const k = (r: number, c: number): Kind => l?.cells[r]?.[c]?.kind ?? (r < head ? (c ? 'head' : 'corner') : r === p.rows - 1 && !p.noTotalRow && p.on.rows.length ? (c ? 'totalnum' : 'total') : c ? 'num' : 'label')
    kinds.set(p.id, { p: o, k })
    return k
  }
  const paint = (p: Pivot, r: number, c: number): object | null => {
    const m = /^PivotStyle(Light|Medium|Dark)(\d+)$/.exec(p.look ?? '')
    if (!m) return null
    const n = +m[2] - 1, a = ACCENT[n % 7], light = m[1] === 'Light', line = (cl: string, s = 1) => ({ s, cl: { rgb: cl } })
    if (r < p.row) return null
    const k = kindsOf(p)(r - p.row, c - p.col), top = k === 'head' || k === 'corner', sum = k === 'total' || k === 'totalnum', sub = k === 'sub' || k === 'subnum'
    if (top && !p.plainCols) return light ? { bl: 1, bg: { rgb: mix(a, 0.8) }, bd: { b: line(mix(a, 0.4)) } } : { bl: 1, bg: { rgb: a }, cl: { rgb: '#ffffff' } }
    if (sum) return light ? { bl: 1, bg: { rgb: mix(a, 0.8) }, bd: { t: line(mix(a, 0.4)) } } : { bl: 1, bd: { t: line(a, 7) } }
    if (k === 'last') return { bl: 1, ...(!light && { bd: { b: line(mix(a, 0.75)) } }) }
    if (sub) return { bl: p.plainRows && k === 'sub' ? 0 : 1, ...(!light && { bg: { rgb: mix(a, 0.85) } }) }
    if ((p.bandRows && (r - p.row) % 2) || (p.bandCols && (c - p.col) % 2)) return { bg: { rgb: mix(a, 0.9) } }
    return light ? null : { bd: { b: line(mix(a, 0.75)) } }
  }
  const s1 = inject.get(SheetInterceptorService).intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
    id: 'vein-pivot', effect: InterceptorEffectEnum.Style, priority: 200,
    handler: (cell, loc, next) => {
      if (loc.unitId !== unit || !all.size) return next(cell)
      const p = at(loc.row, loc.col, loc.subUnitId)
      if (!p) return next(cell)
      const look = paint(p, loc.row, loc.col), hint = bare(p) && loc.row === p.row && loc.col === p.col
      if (!look && !hint) return next(cell)
      const own = (typeof cell?.s === 'string' ? loc.workbook.getStyles().get(cell.s) : cell?.s) ?? {}
      return next({ ...cell, ...(hint && { v: 'Choose the fields in the panel on the right.', t: 1 }), s: { ...look, ...Object.fromEntries(Object.entries(own).filter(([, v]) => v !== null && v !== undefined)) } } as never)
    },
  })

  // ---- changing them

  const ruler = document.createElement('canvas').getContext('2d')!
  const width = (c: Cell, bold: boolean) => { ruler.font = `${bold ? '700 ' : ''}15px Calibri, Carlito, sans-serif`; let t = c.v === null ? '' : String(c.v); if (typeof c.v === 'number') { try { t = c.n ? String(numfmt.format(c.n, c.v)) : String(+c.v.toPrecision(10)) } catch { /* as it is */ } } return ruler.measureText(t).width + (bold ? 22 : 14) + (c.ind ?? 0) * 9 }
  function put(sheet: string, value: Record<number, Record<number, unknown>>) { if (Object.keys(value).length) commands.syncExecuteCommand('sheet.command.set-range-values', { unitId: unit, subUnitId: sheet, value }) }
  /** Everything that happens in here is one step back. */
  let groupN = 0, deep = 0
  const together = <T>(f: () => T): T => { const end = deep ? null : undoing.beginUndoRedoGroup(unit, 'pivot' + ++groupN + Date.now(), 'append'); deep++; try { return f() } finally { deep--; end?.dispose() } }
  function keep(id: string, to: Pivot | null) {
    const was = all.get(id) ?? null, redo = { id: SET, params: { id, to } }, undo = { id: SET, params: { id, to: was } }
    commands.syncExecuteCommand(SET, redo.params)
    undoing.pushUndoRedo({ unitID: unit, undoMutations: [undo], redoMutations: [redo] })
  }
  /** Works the table out and puts it into the cells. `p` says where it is now, and `was` where it was. */
  function lay(p: Pivot, was: Pivot | null) {
    const w = sheetOf(p.sheet)
    if (!w) throw new Error('That sheet is gone.')
    // Excel's files have room for a date as it is, or for groups of it, not for both in one table.
    const dated = [...p.on.rows, ...p.on.cols, ...p.on.pages], both = dated.find((q) => !q.part && dated.some((x) => x.part && x.f === q.f))
    if (both && !p.from) throw new Error(`${both.f} is already counted in groups here. Take those out to have every date by itself.`)
    const empty = bare(p), data = dataOf(p), l = layOut(p, data)
    p = { ...p, at: file.moves.length, row: Math.max(p.row, above(p)), rows: empty ? EMPTY.rows : l.cells.length, cols: empty ? EMPTY.cols : Math.max(1, l.cells[0].length) }
    if (p.rows > 1048576 - p.row || p.cols > 16384 - p.col) throw new Error('That is more rows or columns than a sheet can hold. Put a field with fewer different items there.')
    if (p.rows * p.cols > 2000000) throw new Error('That would make more than two million cells. Put a field with fewer different items there.')
    const g = whole(p), old = was && was.sheet === p.sheet ? was : null, m = w.getSheet().getCellMatrix(), inWay: string[] = []
    const other = list().find((q) => q.id !== p.id && q.sheet === p.sheet && meet(g, whole(q)))
    if (other) throw new Error(`The pivot table would reach into ${other.name}. Move one of them first.`)
    const si = p.source.lastIndexOf('!')
    if (p.source.slice(0, si) === p.sheet && meet(g, range(p.source.slice(si + 1)))) throw new Error('The pivot table would cover the cells it is made of. Put it somewhere else.')
    if (!empty) m.forValue((r, c, x) => { if (r < g.startRow || r > g.endRow || c < g.startColumn || c > g.endColumn || (old && inside(old, r, c)) || (r < p.row && c > p.col + 1)) return; if (x && ((x.v ?? '') !== '' || x.f || x.p)) inWay.push(cellRef(r, c)) })
    if (inWay.length) throw new Error(`There is something in the cells the pivot table needs: ${inWay.slice(0, 3).join(', ')}${inWay.length > 3 ? ` and ${inWay.length - 3} more` : ''}. Move that, or the table.`)
    // What was colored by hand stays with the row and column it was given to.
    const before = old && !bare(old) ? layoutOf(old) : null, hand = new Map<string, object>(), styles = book.getWorkbook().getStyles()
    if (old) for (let r = 0; r < old.rows; r++) for (let c = 0; c < old.cols; c++) {
      const s = m.getValue(old.row + r, old.col + c)?.s, st = (typeof s === 'string' ? styles.get(s) : s) as Record<string, unknown> | null | undefined, t = before?.cells[r]?.[c]?.tag
      if (!st || !t) continue
      const { n: _n, ht: _h, pd: _p, ff: _f, fs: _s, ...rest } = st, keepIt = Object.entries(rest).filter(([, v]) => v !== null && v !== undefined && !(typeof v === 'object' && !Object.keys(v as object).length) && v !== 0)
      if (keepIt.length) hand.set(t, Object.fromEntries(keepIt))
    }
    together(() => {
      if (g.endRow + 1 > w.getMaxRows()) w.setRowCount(g.endRow + 20)
      if (g.endColumn + 1 > w.getMaxColumns()) w.setColumnCount(g.endColumn + 5)
      if (was) wipe(was)
      const set: Record<number, Record<number, unknown>> = {}, wide: number[] = []
      const one = (r: number, c: number, x: Cell) => {
        const s = { ...(x.n && !(typeof x.v === 'string') && { n: { pattern: x.n } }), ...(x.ind !== undefined || (x.kind === 'label' && typeof x.v === 'number') || x.kind === 'pick' ? { ht: 1, ...(x.ind && { pd: { l: x.ind * 9 } }) } : {}), ...hand.get(x.tag) }
        if (x.v === null && !Object.keys(s).length) return
        ;(set[r] ??= {})[c] = { ...(x.v !== null && { v: typeof x.v === 'boolean' ? +x.v : x.v, t: typeof x.v === 'number' ? 2 : typeof x.v === 'boolean' ? 3 : 1 }), ...(Object.keys(s).length && { s }) }
        const k = c - p.col
        if (r - p.row < 400) wide[k] = Math.max(wide[k] ?? 0, width(x, x.kind !== 'num' && x.kind !== 'label'))
      }
      if (!empty) {
        l.cells.forEach((line, r) => line.forEach((x, c) => one(p.row + r, p.col + c, x)))
        l.pages.forEach(([a, b], i) => { one(p.row - above(p) + i, p.col, a); one(p.row - above(p) + i, p.col + 1, b) })
      }
      put(p.sheet, set)
      wide.forEach((v, i) => { const c = p.col + i, n = clamp(Math.ceil(v), 64, 420); if (w.getColumnWidth(c) < n) w.setColumnWidth(c, n) })
      used.set(p, data); keep(p.id, p)
    })
    laid.set(p.id, { p, l: empty ? null : l })
    drawn = ''; panel()
    return p
  }
  function wipe(p: Pivot) {
    const w = sheetOf(p.sheet)
    if (!w) return
    const m = w.getSheet().getCellMatrix(), g = whole(p), set: Record<number, Record<number, unknown>> = {}
    for (let r = g.startRow; r <= g.endRow; r++) for (let c = g.startColumn; c <= g.endColumn; c++) if (inside(p, r, c) && m.getValue(r, c)) (set[r] ??= {})[c] = { v: null, f: null, si: null, p: null, s: null, t: null }
    put(p.sheet, set)
  }
  /** The numbers a table was last worked out from, which are the ones its cells show. */
  const used = new WeakMap<Pivot, Column[]>(), dataUsed = (p: Pivot) => used.get(all.get(p.id) ?? p) ?? used.get(p) ?? dataOf(p)
  const free = (p: Pivot) => { if (p.fixed) throw new Error(`Vein keeps this pivot table as it is, because ${p.fixed}.`) }
  function change(id: string, by: (p: Pivot) => Pivot) { const p = find(id); if (!p) throw new Error('That pivot table is gone.'); free(p); return lay(by(structuredClone(p)), p) }
  /** The same for a hand at the panel: what goes wrong is said, not thrown. */
  const tryIt = (f: () => unknown) => { try { f(); frame.touch() } catch (e) { frame.say((e as Error).message); drawn = ''; panel() } }
  const edit = (id: string, by: (p: Pivot) => Pivot | void) => tryIt(() => change(id, (p) => by(p) ?? p))
  function remove(id: string) { const p = find(id); if (!p) return; together(() => { wipe(p); keep(id, null) }); panel(); frame.touch() }
  function refresh(id: string) { read = null; const p = find(id); if (p) change(id, (q) => q) }

  function sourceAt(g0: Area | null, sheet = book.getActiveSheet()): string {
    let g = g0
    if (g && g.startRow === g.endRow && g.startColumn === g.endColumn) g = sheet.getRange(g.startRow, g.startColumn).getDataRegion().getRange()
    if (!g) throw new Error('Select the cells the pivot table is made of first.')
    const q = { startRow: g.startRow || 0, startColumn: g.startColumn || 0, endRow: Math.min(isNaN(g.endRow) ? 1e9 : g.endRow, sheet.getLastRow()), endColumn: Math.min(isNaN(g.endColumn) ? 1e9 : g.endColumn, sheet.getLastColumn()) }
    if (q.endRow <= q.startRow) throw new Error('Select the cells the pivot table is made of first: a row of names, and the rows under it.')
    return `${sheet.getSheetId()}!${ref(q).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}`
  }
  const askPlace = (t: string): { sheet: string; g: Area } | null => { const m = /^(?:'?(.+?)'?!)?\$?([A-Z]{1,3})\$?(\d+)?(?::\$?([A-Z]{1,3})\$?(\d+)?)?$/i.exec(t.trim().replace(/^=/, '')), w = m && (m[1] ? book.getSheetByName(m[1].replace(/''/g, "'")) : book.getActiveSheet()); return m && w ? { sheet: w.getSheetId(), g: range(t.trim().replace(/^=/, '').replace(/^.*!/, '')) } : null }
  const tellSource = (p: Pivot) => { const i = p.source.lastIndexOf('!'), w = sheetOf(p.source.slice(0, i)), n = w?.getSheetName() ?? ''; return p.source ? (/^[\w\u0080-\uffff]+$/.test(n) ? n : `'${n.replace(/'/g, "''")}'`) + '!' + p.source.slice(i + 1).replace(/\$/g, '') : '' }
  /** A new table on a sheet of its own, or where it is told to be. */
  function make(source: string, to?: { sheet: string; row: number; col: number }, by: Partial<Pivot> = {}): Pivot {
    dataOf({ source })
    const names = new Set([...all.values()].map((p) => p.name)); let i = 1; while (names.has('PivotTable' + i)) i++
    return together(() => {
      if (!to) { const s = new Set(book.getSheets().map((q) => q.getSheetName())); let k = s.size + 1; while (s.has('Sheet' + k)) k++; const w = book.insertSheet('Sheet' + k); to = { sheet: w.getSheetId(), row: 2, col: 0 } }
      const p = lay({ id: 'p' + Math.random().toString(36).slice(2, 10), name: 'PivotTable' + i, source, on: { rows: [], cols: [], pages: [], values: [] }, layout: 'compact', look: 'PivotStyleLight16', rows: 1, cols: 1, at: 0, sheet: to.sheet, row: to.row, col: to.col, ...by }, null)
      if (sheetId() === p.sheet) sheetOf(p.sheet)!.getRange(p.row, p.col).activate()
      shut = ''; panel()
      return p
    })
  }

  // ---- fields in and out

  const columnNames = (p: Pivot) => { try { return dataOf(p).map((c) => c.name) } catch { return [] } }
  const names = (p: Pivot) => [...columnNames(p), ...(p.calc ?? []).map((c) => c.name)]
  function takeOut(p: Pivot, zone: Zone, i: number) {
    if (zone !== 'values') { p.on[zone].splice(i, 1); return }
    p.on.values.splice(i, 1)
    // What was sorted or limited by a value that is gone goes by its name again.
    for (const q of [...p.on.rows, ...p.on.cols]) { if (q.by === i) delete q.by; else if (q.by !== undefined && q.by > i) q.by--; if (q.limit?.by === i && q.limit.text === undefined) delete q.limit; else if (q.limit?.by !== undefined && q.limit.by > i) q.limit.by-- }
    if (p.on.values.length < 2) delete p.valuesOnRows
  }
  function putIn(p: Pivot, zone: Zone, f: string, i = 1e9, part?: DatePart, as?: Place) {
    const c = dataOf(p).find((q) => q.name === f)
    if (zone === 'values') { const how: How = c && !c.v.some((v) => typeof v === 'number') ? 'count' : 'sum'; const v: Value = { f, how, name: valueName(p.on, { f, how }, names(p)) }; p.on.values.splice(i, 0, v); return }
    if (!c) throw new Error('A calculated field can only be a value.')
    const id = placeId({ f, part })
    for (const z of ['rows', 'cols', 'pages'] as const) { const k = p.on[z].findIndex((q) => placeId(q) === id); if (k >= 0) { as ??= p.on[z][k]; p.on[z].splice(k, 1); if (z === zone && k < i) i-- } }
    const q: Place = as ?? { f, ...(part && { part }) }
    if (zone === 'pages') { delete q.limit; delete q.by } else delete q.pick
    p.on[zone].splice(i, 0, q)
  }
  /** Dates that go on for months are counted by month to begin with, and by year when there are several. */
  function dates(p: Pivot, f: string): DatePart[] {
    const c = dataOf(p).find((q) => q.name === f), n = (c?.v ?? []).filter((v): v is number => typeof v === 'number')
    if (!c?.date || !n.length) return []
    const lo = n.reduce((a, b) => Math.min(a, b)), hi = n.reduce((a, b) => Math.max(a, b)), y = (d: number) => new Date((d - 25569) * 86400000).getUTCFullYear()
    return hi - lo < 45 ? [] : y(lo) === y(hi) ? ['months'] : ['years', 'months']
  }
  function tick(p: Pivot, f: string, on: boolean) {
    if (!on) { for (const z of ['rows', 'cols', 'pages'] as const) for (let i = p.on[z].length - 1; i >= 0; i--) if (p.on[z][i].f === f) takeOut(p, z, i); for (let i = p.on.values.length - 1; i >= 0; i--) if (p.on.values[i].f === f) takeOut(p, 'values', i); return }
    const c = dataOf(p).find((q) => q.name === f), nums = !c || (!c.date && c.v.some((v) => typeof v === 'number') && !c.v.some((v) => typeof v === 'string'))
    if (nums) return putIn(p, 'values', f)
    const g = dates(p, f)
    if (g.length) g.forEach((q) => putIn(p, 'rows', f, 1e9, q)); else putIn(p, 'rows', f)
  }

  // ---- looking behind a number, and closing groups

  function behind(p: Pivot, r: number, c: number) {
    const l = layoutOf(p) ?? (() => { throw new Error('Refresh the pivot table first.') })(), rows = l.behind(r - p.row, c - p.col), data = dataOf(p)
    if (!rows.length) throw new Error('There are no rows behind this cell.')
    together(() => {
      const s = new Set(book.getSheets().map((q) => q.getSheetName())); let k = s.size + 1; while (s.has('Sheet' + k)) k++
      const w = book.insertSheet('Sheet' + k), set: Record<number, Record<number, unknown>> = { 0: {} }
      if (rows.length + 1 > w.getMaxRows()) w.setRowCount(rows.length + 20)
      if (data.length > w.getMaxColumns()) w.setColumnCount(data.length + 5)
      data.forEach((q, j) => { set[0][j] = { v: q.name, t: 1, s: { bl: 1 } }; rows.forEach((i, n) => { const v = q.v[i]; if (v !== null) (set[n + 1] ??= {})[j] = { v: typeof v === 'boolean' ? +v : v, t: typeof v === 'number' ? 2 : typeof v === 'boolean' ? 3 : 1, ...(typeof v === 'number' && q.format && { s: { n: { pattern: q.format } } }) } }) })
      put(w.getSheetId(), set)
    })
    return rows.length
  }
  function toggle(p: Pivot, r: number, c: number): boolean {
    const l = layoutOf(p), row = l?.lines[r - p.row - l.head], cl = l?.columns[c - p.col - l.left]
    const go = (zone: 'rows' | 'cols', path: Key[]) => { const d = path.length - 1; if (d < 0 || d >= p.on[zone].length - 1) return false; edit(p.id, (q) => { const f = q.on[zone][d], s = new Set(f.shut ?? []); if (s.has(path[d])) s.delete(path[d]); else s.add(path[d]); f.shut = [...s]; if (!s.size) delete f.shut }); return true }
    if (l && row && c - p.col < l.left) return go('rows', p.layout === 'compact' ? row.path : row.path.slice(0, c - p.col + 1))
    if (l && cl && r - p.row > 0 && r - p.row < l.head) return go('cols', cl.path.slice(0, r - p.row))
    return false
  }
  const shutAll = (id: string, yes: boolean) => edit(id, (p) => { const l = layoutOf(p); for (const z of ['rows', 'cols'] as const) p.on[z].forEach((q, i) => { delete q.shut; if (yes && i < p.on[z].length - 1) q.shut = (l?.items.get(placeId(q)) ?? []).map((x) => x.k) }) })

  // ---- hands off the cells

  const s2 = api.addEvent(api.Event.BeforeSheetEditStart, (e) => {
    const p = at(e.row, e.column)
    if (!p) return
    e.cancel = true
    if (Number(e.eventType) === 3) {
      if (bare(p)) return
      if (toggle(p, e.row, e.column)) return
      const l = layoutOf(p)
      if (l && e.row - p.row >= l.head && e.column - p.col >= l.left && !p.fixed) return void setTimeout(() => tryIt(() => behind(p, e.row, e.column)))
    }
    frame.say(p.fixed ? `Vein keeps this pivot table as it is, because ${p.fixed}.` : 'This is part of a pivot table. The panel on the right changes it.')
  })
  const s3 = api.addEvent(api.Event.BeforeCommandExecute, (e) => {
    if (!/^sheet\.command\.clear-selection-(content|all)$/.test(e.id)) return
    const g = book.getActiveSheet().getActiveRange()?.getRange(), p = g && hit(g)
    if (!p || !g) return
    e.cancel = true
    const t = { startRow: p.row, startColumn: p.col, endRow: p.row + p.rows - 1, endColumn: p.col + p.cols - 1 }
    if (g.startRow <= t.startRow && g.endRow >= t.endRow && g.startColumn <= t.startColumn && g.endColumn >= t.endColumn) setTimeout(() => remove(p.id))
    else frame.say('Part of a pivot table cannot be cleared. Select all of it to delete it.')
  })

  // ---- the panel

  const side = h('div', { class: 'sheetside pivotside', hidden: true, onkeydown: (e: Event) => e.stopPropagation() })
  el.append(side)
  const room = () => { box.style.right = el.querySelector('.sheetside:not([hidden])') ? '252px' : '0' }
  let drag: { zone: Zone | null; i: number; f: string; part?: DatePart } | null = null
  function panel(force = false) {
    const p = busy() ? undefined : here()
    if (force) shut = ''
    if (p?.id !== shown) { shown = p?.id ?? null; open = ''; drawn = ''; if (p?.id !== shut) shut = '' }
    const yes = !!p && shut !== p.id && (force || el.clientWidth > 700)
    if (side.hidden === yes) { side.hidden = !yes; room() }
    if (!p || !yes) { side.replaceChildren(); drawn = ''; return }
    const key = turn + open
    if (key === drawn || (side.contains(document.activeElement) && document.activeElement!.matches('input[type=text],input[type=search]') && drawn.replace(/^\d+/, '') === open && JSON.stringify(all.get(p.id)) === side.dataset.p)) return
    drawn = key; side.dataset.p = JSON.stringify(all.get(p.id))
    const y = side.scrollTop
    side.replaceChildren(...build(p)); side.scrollTop = y
  }
  const field = (label: string, i: HTMLElement) => h('label', { class: 'fieldrow' }, label, i)
  const text = (label: string, v: string, set: (v: string) => void, more: Record<string, unknown> = {}) => { const i = h('input', { type: 'text', value: v, ...more, onchange: () => set(i.value) }) as HTMLInputElement; return field(label, i) }
  const pick = (label: string, options: (readonly [string, string])[], v: string, set: (v: string) => void) => { const i = h('select', { onchange: () => set(i.value) }, ...options.map(([k, n]) => new Option(n, k))) as HTMLSelectElement; i.value = v; return field(label, i) }
  const check = (label: string, v: boolean, set: (v: boolean) => void) => { const i = h('input', { type: 'checkbox', checked: v, onchange: () => set(i.checked) }) as HTMLInputElement; return h('label', { class: 'tickrow' }, i, label) }
  function build(p: Pivot): HTMLElement[] {
    const id = p.id, head = h('div', { class: 'sidehead' }, h('b', {}, 'Pivot table'), h('button', { class: 't', title: 'Close', 'aria-label': 'Close panel', onclick: () => { shut = id; panel() } }, icon('close')))
    if (p.fixed) return [head, h('p', { class: 'soft' }, `${p.name} stays as it is, because ${p.fixed}. It is kept when the file is saved.`)]
    let data: Column[]
    try { data = dataOf(p) } catch (e) { return [head, h('p', { class: 'soft' }, (e as Error).message), sourceRow(p), del(id)] }
    const used = (f: string) => [...p.on.rows, ...p.on.cols, ...p.on.pages, ...p.on.values].some((q) => q.f === f)
    const carry = (e: HTMLElement, d: NonNullable<typeof drag>) => { e.draggable = true; e.addEventListener('dragstart', (v) => { drag = d; v.dataTransfer!.effectAllowed = 'move'; v.dataTransfer!.setData('text/plain', d.f) }); e.addEventListener('dragend', () => { drag = null }); return e }
    const drop = (zone: Zone, i: number) => { const d = drag; drag = null; if (!d) return; edit(id, (q) => { if (zone === 'values' && d.zone === 'values') { const [v] = q.on.values.splice(d.i, 1); q.on.values.splice(d.i < i ? i - 1 : i, 0, v); for (const x of [...q.on.rows, ...q.on.cols]) { delete x.by; if (x.limit?.text === undefined) delete x.limit } return } if (d.zone && d.zone !== 'values' && zone !== 'values') return putIn(q, zone, d.f, i, d.part); if (d.zone === 'values') takeOut(q, 'values', d.i); putIn(q, zone, d.f, i, d.part) }) }
    const target = (e: HTMLElement, zone: Zone, i: () => number) => { e.addEventListener('dragover', (v) => { if (drag) { v.preventDefault(); v.stopPropagation(); e.classList.add('over') } }); e.addEventListener('dragleave', () => e.classList.remove('over')); e.addEventListener('drop', (v) => { v.preventDefault(); v.stopPropagation(); e.classList.remove('over'); drop(zone, i()) }); return e }
    const fields = h('div', { class: 'fields' }, ...names(p).map((f) => carry(check(f, used(f), (v) => edit(id, (q) => tick(q, f, v))), { zone: null, i: 0, f })))
    const zones = ZONES.map(([z, name]) => target(h('div', { class: 'zone' }, h('div', { class: 'soft' }, name), ...p.on[z].map((q, i) => {
      const k = z + i, n = z === 'values' ? (q as Value).name : placeName(q as Place), marks = z !== 'values' && ((q as Place).hide?.length || (q as Place).limit || (q as Place).pick !== undefined)
      const chip = h('button', { class: 'chip' + (open === k ? ' on' : ''), 'aria-expanded': String(open === k), title: 'Settings of ' + n, onclick: () => { open = open === k ? '' : k; panel() } }, h('span', {}, n), marks ? h('i', {}, 'filtered') : null)
      return h('div', {}, target(carry(chip, { zone: z, i, f: q.f, part: (q as Place).part }), z, () => i), open === k ? h('div', { class: 'series' }, ...(z === 'values' ? valueRows(p, i, data) : placeRows(p, z, i, data))) : null)
    }), h('select', { class: 'addfield', 'aria-label': `Add a field to ${name}`, onchange: (e: Event) => { const f = (e.target as HTMLSelectElement).value; edit(id, (q) => putIn(q, z, f)) } }, new Option('Add a field…', ''), ...(z === 'values' ? names(p) : data.map((c) => c.name)).map((f) => new Option(f, f)))), z, () => p.on[z].length))
    const layouts: [Layout, string][] = [['compact', 'Compact: groups in one column'], ['outline', 'Outline: a column for each field'], ['tabular', 'Table: groups beside their items']]
    return [head, h('div', { class: 'soft' }, 'Fields'), fields, h('button', { class: 't wide', onclick: () => void askCalc(id) }, 'Calculated field…'), ...zones,
      ...(p.on.values.length > 1 ? [check('Values under each other', !!p.valuesOnRows, (v) => edit(id, (q) => { q.valuesOnRows = v || undefined }))] : []),
      h('div', { class: 'sidehead' }, h('b', {}, 'Layout')), pick('Shape', layouts, p.layout, (v) => edit(id, (q) => { q.layout = v as Layout })), pick('Look', LOOKS.some(([k]) => k === (p.look ?? '')) ? LOOKS : [...LOOKS, [p.look!, p.look!.replace('PivotStyle', '')]], p.look ?? '', (v) => edit(id, (q) => { q.look = v })),
      check('Total of each column', !p.noTotalRow, (v) => edit(id, (q) => { q.noTotalRow = !v || undefined })), check('Total of each row', !p.noTotalCol, (v) => edit(id, (q) => { q.noTotalCol = !v || undefined })),
      ...(p.on.rows.length > 1 ? [check('Subtotals under the groups', !!p.below, (v) => edit(id, (q) => { q.below = v || undefined })), ...(p.layout !== 'compact' ? [check('Repeat the names of groups', !!p.repeat, (v) => edit(id, (q) => { q.repeat = v || undefined }))] : [])] : []),
      check('Bands on every other row', !!p.bandRows, (v) => edit(id, (q) => { q.bandRows = v || undefined })), check('Bands on every other column', !!p.bandCols, (v) => edit(id, (q) => { q.bandCols = v || undefined })),
      text('Empty cells show', p.empty ?? '', (v) => edit(id, (q) => { q.empty = v || undefined }), { placeholder: 'nothing' }), text('Name', p.name, (v) => rename(id, v)), sourceRow(p),
      h('button', { class: 't wide', onclick: () => tryIt(() => refresh(id)) }, 'Refresh'), del(id)]
  }
  const del = (id: string) => h('button', { class: 't wide', onclick: () => remove(id) }, 'Delete the pivot table')
  const sourceRow = (p: Pivot) => text('Made of', tellSource(p), (v) => tryIt(() => resource(p.id, v)))
  function resource(id: string, v: string) {
    const q = askPlace(v)
    if (!q) throw new Error('That is not a range of cells.')
    change(id, (p) => {
      const s = `${q.sheet}!${ref(q.g).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}`, have = new Set(dataOf({ source: s }).map((c) => c.name)), on = p.on
      // Fields the new cells do not have leave the table.
      for (const z of ['rows', 'cols', 'pages'] as const) on[z] = on[z].filter((x) => have.has(x.f))
      for (let i = on.values.length - 1; i >= 0; i--) if (!have.has(on.values[i].f) && !p.calc?.some((c) => c.name === on.values[i].f)) takeOut(p, 'values', i)
      const { named: _, ...rest } = p
      return { ...rest, source: s }
    })
  }
  function rename(id: string, v: string) { const n = v.trim(); if (!n || n.length > 255) return frame.say('A pivot table needs a name.'); if (list().some((q) => q.id !== id && q.name.toLowerCase() === n.toLowerCase())) return frame.say('Another pivot table has that name.'); edit(id, (p) => { p.name = n }) }
  async function askCalc(id: string) {
    const p = find(id)
    if (!p) return
    const v = await frame.ask('Calculated field', [{ id: 'n', label: 'Name' }, { id: 'f', label: `Formula, from ${columnNames(p).slice(0, 4).join(', ')}${columnNames(p).length > 4 ? ' and the others' : ''}`, value: '= ' }])
    if (v) edit(id, (q) => addCalc(q, v.n, v.f))
  }
  function addCalc(p: Pivot, name: string, f: string) {
    const n = name.trim(), had = p.calc?.find((c) => c.name.toLowerCase() === n.toLowerCase())
    if (!n) throw new Error('A calculated field needs a name.')
    if (columnNames(p).some((c) => c.toLowerCase() === n.toLowerCase())) throw new Error('The data already has a field with that name.')
    formula(f, columnNames(p))
    if (had) had.formula = f.trim().replace(/^=\s*/, ''); else { p.calc = [...(p.calc ?? []), { name: n, formula: f.trim().replace(/^=\s*/, '') }]; putIn(p, 'values', n) }
  }
  const formats: [string, string][] = [['', 'As in the data'], ['0', '1234'], ['#,##0', '1,234'], ['#,##0.00', '1,234.00'], ['$#,##0.00', '$1,234.00'], ['0%', '12%'], ['0.00%', '12.34%'], ['own', 'Own format…']]
  function valueRows(p: Pivot, i: number, data: Column[]): (HTMLElement | null)[] {
    const id = p.id, v = p.on.values[i], put = (by: Partial<Value>) => edit(id, (q) => { q.on.values[i] = cut({ ...q.on.values[i], ...by }) }), calc = p.calc?.find((c) => c.name === v.f)
    const along = [...p.on.rows, ...p.on.cols].map((q) => [placeId(q), placeName(q)] as const), as = v.as ?? '', base = [...p.on.rows, ...p.on.cols].find((q) => placeId(q) === v.base)
    const opts = formats.some(([k]) => k === (v.format ?? '')) ? formats : [...formats, [v.format!, v.format!] as [string, string]]
    return [
      calc ? text('Formula', '= ' + calc.formula, (f) => edit(id, (q) => addCalc(q, v.f, f))) : pick('Worked out as', Object.entries(HOWS), v.how, (k) => edit(id, (q) => { const x = q.on.values[i], auto = Object.values(NAMED).some((n) => x.name.startsWith(`${n} of `)); x.how = k as How; if (auto) { x.name = ''; x.name = valueName(q.on, x, names(q)) } })),
      text('Name', v.name, (n) => (!n.trim() || names(p).some((f) => f.toLowerCase() === n.trim().toLowerCase()) || p.on.values.some((q, k) => k !== i && q.name.toLowerCase() === n.trim().toLowerCase()) ? (frame.say('That name is empty or already used by a field.'), (drawn = ''), panel()) : put({ name: n.trim() }))),
      pick('Number format', opts, v.format ?? '', (k) => { if (k !== 'own') return put({ format: k || undefined }); void frame.ask('Number format', [{ id: 'f', label: 'Format', value: v.format ?? '#,##0.00' }]).then((a) => { if (a?.f) put({ format: a.f }); else { drawn = ''; panel() } }) }),
      pick('Shown as', Object.entries(SHOWS), as, (k) => { const a = k as As; put({ as: a || undefined, base: ALONG.includes(a) ? v.base ?? along[0]?.[0] : undefined, item: AGAINST.includes(a) ? v.item ?? 'previous' : undefined }) }),
      ...(ALONG.includes(as) ? [pick('Along', along, v.base ?? '', (k) => put({ base: k, ...(AGAINST.includes(as) && { item: 'previous' }) }))] : []),
      ...(AGAINST.includes(as) && base ? [pick('Compared with', [['previous', 'The one before'], ['next', 'The one after'], ...itemsOf(p, data.find((c) => c.name === base.f)!, base).slice(0, 500).map((x) => [x.k, x.t] as const)], v.item ?? 'previous', (k) => put({ item: k }))] : []),
      moves(p, 'values', i),
    ]
  }
  function moves(p: Pivot, z: Zone, i: number) {
    const id = p.id, l = p.on[z], b = (n: string, able: boolean, go: () => void) => h('button', { class: 't', disabled: !able, onclick: go }, n)
    const swap = (d: number) => { open = z + (i + d); edit(id, (q) => { const m = q.on[z] as unknown[]; [m[i], m[i + d]] = [m[i + d], m[i]]; if (z === 'values') for (const x of [...q.on.rows, ...q.on.cols]) for (const o of [x, x.limit]) if (o && o.by !== undefined) o.by = o.by === i ? i + d : o.by === i + d ? i : o.by }) }
    return h('div', { class: 'two' }, b('Up', i > 0, () => swap(-1)), b('Down', i < l.length - 1, () => swap(1)), b('Remove', true, () => { open = ''; edit(id, (q) => takeOut(q, z, i)) }))
  }
  function placeRows(p: Pivot, z: 'rows' | 'cols' | 'pages', i: number, data: Column[]): (HTMLElement | null)[] {
    const id = p.id, q = p.on[z][i], c = data.find((x) => x.name === q.f)
    if (!c) return [h('p', { class: 'soft' }, `The data has no column "${q.f}" any more.`), moves(p, z, i)]
    const set = (by: Partial<Place>) => edit(id, (w) => { w.on[z][i] = cut({ ...w.on[z][i], ...by }) }), items = itemsOf(p, c, q), out: (HTMLElement | null)[] = [], vals = p.on.values.map((v, k) => [k, v.name] as const)
    out.push(text('Name', placeName(q), (n) => set({ name: n.trim() && n.trim() !== placeName({ f: q.f, part: q.part }) ? n.trim() : undefined })))
    if (z !== 'pages') out.push(pick('Order', [['up', 'A to Z, small to large'], ['down', 'Z to A, large to small'], ...(q.sort === 'own' ? [['own', 'Own order'] as const] : []), ...vals.flatMap(([k, n]) => [['up' + k, `${n}, small to large`] as const, ['down' + k, `${n}, large to small`] as const])], (q.sort ?? 'up') + (q.by ?? ''), (v) => { const m = /^([a-z]+)(\d*)$/.exec(v)!; set({ sort: m[1] as Place['sort'], by: m[2] ? +m[2] : undefined, order: m[1] === 'own' ? q.order : undefined }) }))
    if (c.date) {
      const have = [...p.on.rows, ...p.on.cols, ...p.on.pages].filter((x) => x.f === q.f), parts = ['years', 'quarters', 'months', 'days', 'hours'] as DatePart[]
      out.push(h('div', { class: 'soft' }, 'Count together by'), h('div', { class: 'ticks' }, ...parts.map((x) => check(PARTS[x], have.some((y) => y.part === x), (v) => edit(id, (w) => {
        const l = w.on[z]
        if (!v) { for (const y of ['rows', 'cols', 'pages'] as const) { const k = w.on[y].findIndex((a) => a.f === q.f && a.part === x); if (k >= 0) { if (have.length === 1) w.on[y][k] = { f: q.f }; else w.on[y].splice(k, 1) } } return }
        // The coarser ones stand outside the finer ones.
        const raw = l.findIndex((a) => a.f === q.f && !a.part)
        if (raw >= 0) l.splice(raw, 1)
        const k = l.findIndex((a) => a.f === q.f && parts.indexOf(a.part!) > parts.indexOf(x)), last = l.map((a) => a.f).lastIndexOf(q.f)
        l.splice(k >= 0 ? k : last >= 0 ? last + 1 : raw >= 0 ? raw : i, 0, { f: q.f, part: x })
      })))))
    } else if (c.v.some((v) => typeof v === 'number') && !c.v.some((v) => typeof v === 'string' && v !== '')) {
      const s = p.steps?.[q.f], n = (v: string) => (v.trim() === '' || isNaN(+v) ? undefined : +v), step = (by: Record<string, number | undefined>) => edit(id, (w) => { const o = cut({ ...w.steps?.[q.f], ...by }) as { by: number }; w.steps = { ...w.steps }; if (o.by > 0) w.steps[q.f] = o; else delete w.steps[q.f]; if (!Object.keys(w.steps).length) delete w.steps; for (const x of [...w.on.rows, ...w.on.cols, ...w.on.pages]) if (x.f === q.f) { delete x.hide; delete x.pick; delete x.shut; delete x.order; if (x.sort === 'own') delete x.sort } })
      out.push(h('div', { class: 'two' }, text('In steps of', String(s?.by ?? ''), (v) => step({ by: n(v) }), { placeholder: 'none', inputmode: 'decimal' }), ...(s ? [text('From', String(s.from ?? ''), (v) => step({ from: n(v) }), { placeholder: 'auto' }), text('To', String(s.to ?? ''), (v) => step({ to: n(v) }), { placeholder: 'auto' })] : [])))
    }
    if (z !== 'pages' && i < p.on[z].length - 1) out.push(check('Subtotals', q.sub !== false, (v) => set({ sub: v ? undefined : false })), check('Only the groups, closed', !!q.shut?.length, (v) => set({ shut: v ? items.map((x) => x.k) : undefined })))
    // Which items are in.
    const hide = new Set(q.hide ?? []), part = items.length > 300, find1 = h('input', { type: 'text', placeholder: `Find in ${items.length} items`, 'aria-label': 'Find items' }) as HTMLInputElement, rows = h('div', { class: 'fields' })
    const fill = () => { const t = find1.value.toLowerCase(), l = items.filter((x) => x.t.toLowerCase().includes(t)); rows.replaceChildren(...l.slice(0, 300).map((x) => check(x.t, q.pick !== undefined ? q.pick === x.k : !hide.has(x.k), (v) => { const s = new Set(q.pick !== undefined ? items.filter((y) => y.k !== q.pick).map((y) => y.k) : hide); if (v) s.delete(x.k); else s.add(x.k); if (s.size >= items.length) { frame.say('At least one item has to stay.'); drawn = ''; panel(); return } set({ hide: [...s], pick: undefined }) })), ...(l.length > 300 ? [h('div', { class: 'soft' }, `and ${l.length - 300} more`)] : [])) }
    find1.addEventListener('input', fill); fill()
    if (z === 'pages') out.push(pick('Show', [['all', hide.size ? 'Several items' : 'All'], ...items.slice(0, 1000).map((x) => ['=' + x.k, x.t] as const)], q.pick !== undefined ? '=' + q.pick : 'all', (v) => set({ pick: v === 'all' ? undefined : v.slice(1), hide: undefined })))
    out.push(h('div', { class: 'two' }, h('div', { class: 'soft', style: 'flex:1' }, 'Items'), h('button', { class: 't', disabled: !hide.size && q.pick === undefined, onclick: () => set({ hide: undefined, pick: undefined }) }, 'All'), h('button', { class: 't', disabled: items.length < 2, onclick: () => set({ hide: items.slice(1).map((x) => x.k), pick: undefined }) }, 'Only one')), ...(part || items.length > 12 ? [find1] : []), rows)
    if (z !== 'pages') {
      const l = q.limit, words = !!l && l.text !== undefined, put = (by: Partial<NonNullable<Place['limit']>>) => set({ limit: cut({ ...l!, ...by }) })
      out.push(pick('Only those whose', [['', 'No limit'], ...Object.entries(LIMITS).filter(([k]) => vals.length || (/^[a-z]+$/.test(k) && !['top', 'bottom', 'between'].includes(k))).map(([k, n]) => [k, n] as const)], l?.kind ?? '', (k) => { if (!k) return set({ limit: undefined }); const w = /^[a-z]+$/.test(k) && !['top', 'bottom', 'between'].includes(k); set({ limit: w ? { kind: k as LimitKind, text: l?.text ?? '' } : { kind: k as LimitKind, n: l?.n ?? (k === 'top' || k === 'bottom' ? 10 : 0), by: l?.by ?? 0, ...(k === 'between' && { to: l?.to ?? 100 }) } }) }))
      if (l && words) out.push(text('Text', l.text!, (v) => put({ text: v })))
      if (l && !words) out.push(h('div', { class: 'two' }, text(l.kind === 'top' || l.kind === 'bottom' ? 'How many' : 'Value', String(l.n ?? 0), (v) => { if (!isNaN(+v)) put({ n: +v }) }, { inputmode: 'decimal' }), ...(l.kind === 'between' ? [text('and', String(l.to ?? 0), (v) => { if (!isNaN(+v)) put({ to: +v }) }, { inputmode: 'decimal' })] : [])), pick('Counted by', vals.map(([k, n]) => [String(k), n] as const), String(l.by ?? 0), (v) => put({ by: +v })))
    }
    out.push(moves(p, z, i))
    return out
  }

  // ---- for agents

  const labels = (p: Pivot, q: Place, ks: Key[] | undefined) => { if (!ks?.length) return undefined; let l: Item[] = []; try { l = itemsOf(p, dataOf(p).find((c) => c.name === q.f)!, { ...q, called: q.called }) } catch { /* the source is gone */ } return ks.map((k) => l.find((x) => x.k === k)?.t ?? k.slice(2)) }
  const tell = (p: Pivot) => {
    const place = (q: Place) => cut({ field: q.f, part: q.part, name: q.name, sort: q.sort === 'own' ? undefined : q.sort, by: q.by === undefined ? undefined : p.on.values[q.by]?.name, hidden: labels(p, q, q.hide), only: q.pick === undefined ? undefined : labels(p, q, [q.pick]), closed: labels(p, q, q.shut), limit: q.limit && { ...q.limit, by: q.limit.by === undefined ? undefined : p.on.values[q.limit.by]?.name }, subtotals: q.sub === false ? false : undefined })
    return cut({ id: p.id, name: p.name, cells: ref(whole(p)), source: tellSource(p), fields: names(p), rows: p.on.rows.map(place), columns: p.on.cols.map(place), filters: p.on.pages.map(place), values: p.on.values.map((v) => cut({ field: v.f, how: v.how, name: v.name, format: v.format, as: v.as, along: v.base, against: v.item && (/^(previous|next)$/.test(v.item) ? v.item : v.item.slice(2)) })), layout: p.layout, calculated: p.calc, steps: p.steps, kept_as_it_is: p.fixed })
  }
  function agent(set: Record<string, unknown>, id: string | undefined, to: { sheet: string; range?: string }) {
    if (id !== undefined && !find(id)) throw new Error('There is no pivot table with that id. There is: ' + (list().map((p) => `${p.id} (${p.name})`).join(', ') || 'none'))
    if (set.delete) { if (!id) throw new Error('Say which pivot table, with its id.'); remove(id); return { deleted: id } }
    const known = 'source rows columns filters values layout calculated steps name subtotals_below repeat_names total_row total_column values_on_rows empty look banded_rows banded_columns refresh delete'.split(' '), odd = Object.keys(set).filter((k) => !known.includes(k))
    if (odd.length) throw new Error(`A pivot table has no ${odd.join(', ')}. It has ${known.join(', ')}.`)
    let p: Pivot | undefined = id === undefined ? undefined : find(id)
    if (p) free(p)
    const fresh = !p, src = set.source !== undefined ? askPlace(String(set.source)) : null
    if (set.source !== undefined && !src) throw new Error('source is a range such as Sales!A1:F200, with a row of names on top.')
    const work = (q0: Pivot): Pivot => {
      const q = structuredClone(q0), data = dataOf(q), field = (f: unknown) => { const n = names(q).find((x) => x.toLowerCase() === String(f).toLowerCase()); if (!n) throw new Error(`There is no field "${f}". The fields are ${names(q).join(', ')}.`); return n }
      if (set.steps) for (const [f, v] of Object.entries(set.steps as Record<string, unknown>)) { q.steps ??= {}; if (v === null) delete q.steps[field(f)]; else { const s = typeof v === 'number' ? { by: v } : (v as { by: number }); if (!(s.by > 0)) throw new Error('A step is a number above 0, or {by, from, to}.'); q.steps[field(f)] = s } }
      if (Array.isArray(set.calculated)) for (const c of set.calculated as { name: string; formula: string }[]) { const n = q.on.values.length; addCalc(q, String(c.name ?? ''), String(c.formula ?? '')); if (set.values) q.on.values.length = Math.min(n, q.on.values.length) }
      if (Array.isArray(set.values)) q.on.values = (set.values as unknown[]).reduce<Value[]>((l, x) => {
        const o = (typeof x === 'object' && x ? x : { field: x }) as Record<string, unknown>, f = field(o.field), c = data.find((w) => w.name === f), how = (o.how ?? (c && !c.v.some((v) => typeof v === 'number') ? 'count' : 'sum')) as How
        if (!(how in HOWS)) throw new Error('how is one of ' + Object.keys(HOWS).join(', '))
        const as = String(o.as ?? '') as As
        if (!(as in SHOWS)) throw new Error('as is one of ' + Object.keys(SHOWS).filter(Boolean).join(', '))
        const name = o.name === undefined ? valueName({ ...q.on, values: l }, { f, how }, names(q)) : String(o.name)
        if (names(q).some((w) => w.toLowerCase() === name.toLowerCase())) throw new Error(`"${name}" is the name of a field. Give the value another name.`)
        return [...l, cut({ f, how, name, format: o.format === undefined ? undefined : String(o.format), as: as || undefined, base: ALONG.includes(as) ? String(o.along ?? '') : undefined, item: AGAINST.includes(as) ? String(o.against ?? 'previous') : undefined })]
      }, [])
      const valueAt = (v: unknown) => { if (typeof v === 'number' && q.on.values[v]) return v; const i = q.on.values.findIndex((w) => w.name.toLowerCase() === String(v).toLowerCase() || w.f.toLowerCase() === String(v).toLowerCase()); if (i < 0) throw new Error(`There is no value "${v}" to go by.`); return i }
      const places = (l: unknown[], page: boolean): Place[] => l.map((x) => {
        const o = (typeof x === 'object' && x ? x : { field: x }) as Record<string, unknown>, f = field(o.field), c = data.find((w) => w.name === f)
        if (!c) throw new Error('A calculated field can only be a value.')
        if (o.part !== undefined && !(String(o.part) in PARTS)) throw new Error('part is one of ' + Object.keys(PARTS).join(', '))
        const at0: Place = { f, ...(o.part !== undefined && { part: o.part as DatePart }) }, items = itemsOf(q, c, at0), key = (t: unknown) => { const i = items.find((w) => w.t.toLowerCase() === String(t).toLowerCase()); if (!i) throw new Error(`${placeName(at0)} has no item "${t}". It has ${items.slice(0, 30).map((w) => w.t).join(', ')}.`); return i.k }, arr = (v: unknown) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v])
        const only = arr(o.only).map(key), L = o.limit as Record<string, unknown> | undefined
        if (L && !(String(L.kind) in LIMITS)) throw new Error('limit.kind is one of ' + Object.keys(LIMITS).join(' '))
        const text = L && /^[a-z]+$/.test(String(L.kind)) && !['top', 'bottom', 'between'].includes(String(L.kind))
        return cut({ ...at0, name: o.name === undefined ? undefined : String(o.name), sort: o.sort === 'down' ? 'down' : o.sort === 'up' || o.by !== undefined ? 'up' : undefined, by: o.by === undefined ? undefined : valueAt(o.by), hide: only.length > 1 || (only.length && !page) ? items.filter((w) => !only.includes(w.k)).map((w) => w.k) : arr(o.hidden).map(key), pick: page && only.length === 1 ? only[0] : undefined, shut: o.closed === true ? items.map((w) => w.k) : arr(o.closed === false ? [] : o.closed).map(key), sub: o.subtotals === false ? false : undefined, limit: L && cut({ kind: L.kind as LimitKind, ...(text ? { text: String(L.text ?? '') } : { n: Number(L.n ?? 10), to: L.to === undefined ? undefined : Number(L.to), by: L.by === undefined ? 0 : valueAt(L.by) }) }) } as Place)
      })
      if (Array.isArray(set.rows)) q.on.rows = places(set.rows, false)
      if (Array.isArray(set.columns)) q.on.cols = places(set.columns, false)
      if (Array.isArray(set.filters)) q.on.pages = places(set.filters, true)
      const ids = [...q.on.rows, ...q.on.cols, ...q.on.pages].map(placeId), twice = ids.find((x, i) => ids.indexOf(x) !== i)
      if (twice) throw new Error(`${twice.replace('|', ', ')} is there twice. A field stands in one place among rows, columns and filters.`)
      for (const v of q.on.values) if (v.as && ALONG.includes(v.as)) {
        const b = [...q.on.rows, ...q.on.cols].find((w) => [placeId(w), placeName(w), w.f].some((n) => n.toLowerCase() === (v.base ?? '').toLowerCase())) ?? (v.base ? undefined : [...q.on.rows, ...q.on.cols][0])
        if (!b) throw new Error(`along has to name a field that is in the rows or columns.`)
        v.base = placeId(b)
        if (v.item && !/^(previous|next)$/.test(v.item) && !/^[a-z]:/.test(v.item)) { const i = itemsOf(q, data.find((c) => c.name === b.f)!, b).find((w) => w.t.toLowerCase() === v.item!.toLowerCase()); if (!i) throw new Error(`${placeName(b)} has no item "${v.item}".`); v.item = i.k }
      }
      for (const w of [...q.on.rows, ...q.on.cols]) { if (w.by !== undefined && !q.on.values[w.by]) delete w.by; if (w.limit && w.limit.text === undefined && !q.on.values[w.limit.by ?? 0]) delete w.limit }
      if (set.layout !== undefined) { if (!['compact', 'outline', 'tabular'].includes(String(set.layout))) throw new Error('layout is compact, outline or tabular'); q.layout = set.layout as Layout }
      const flag = (k: string, on: keyof Pivot, not = false) => { if (set[k] !== undefined) (q as unknown as Record<string, unknown>)[on] = (not ? !set[k] : !!set[k]) || undefined }
      flag('subtotals_below', 'below'); flag('repeat_names', 'repeat'); flag('total_row', 'noTotalRow', true); flag('total_column', 'noTotalCol', true); flag('values_on_rows', 'valuesOnRows'); flag('banded_rows', 'bandRows'); flag('banded_columns', 'bandCols')
      if (set.empty !== undefined) q.empty = set.empty === null || set.empty === '' ? undefined : String(set.empty)
      if (set.look !== undefined) { const l = LOOKS.find(([k, n]) => k === set.look || n.toLowerCase() === String(set.look).toLowerCase()); if (!l) throw new Error('look is one of ' + LOOKS.map((x) => x[1]).join('; ')); q.look = l[0] }
      if (set.name !== undefined) { if (list().some((w) => w.id !== q.id && w.name.toLowerCase() === String(set.name).toLowerCase())) throw new Error('Another pivot table has that name.'); q.name = String(set.name) }
      return cut(q)
    }
    read = null
    const made = together(() => {
      if (fresh) {
        if (!src) throw new Error('A new pivot table needs source, such as Sales!A1:F200.')
        const s = `${src.sheet}!${ref(src.g).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}`, d = to.range ? range(to.range) : null, draft = { id: '', name: '', source: s, on: { rows: [], cols: [], pages: [], values: [] }, layout: 'compact', look: 'PivotStyleLight16', rows: 1, cols: 1, at: 0, sheet: to.sheet, row: 0, col: 0 } as Pivot
        dataOf(draft)
        const { id: _i, sheet: _s, row: _r, col: _c, name, ...rest } = work(draft)
        return make(s, d ? { sheet: to.sheet, row: d.startRow, col: d.startColumn } : undefined, { ...rest, ...(name && { name }) })
      }
      if (src) resource(id!, String(set.source))
      return change(id!, work)
    })
    p = find(made.id)!
    return { ...tell(p), sheet: sheetOf(p.sheet)!.getSheetName() }
  }

  const more = (): More[] => {
    const m = (name: string, run: () => void): More => ({ name, group: 'Pivot tables', run }), p = here(), sel = () => book.getActiveSheet().getActiveRange()?.getRange() ?? null
    return [
      m('Insert pivot table', () => tryIt(() => make(sourceAt(sel())))),
      m('Insert pivot table on this sheet', () => tryIt(() => { const s = sourceAt(sel()), w = book.getActiveSheet(); void frame.ask('Pivot table', [{ id: 'c', label: 'Its first cell', value: cellRef(range(s.slice(s.lastIndexOf('!') + 1)).startRow, w.getLastColumn() + 2) }]).then((v) => { const q = v && askPlace(v.c); if (q) tryIt(() => make(s, { sheet: q.sheet, row: q.g.startRow, col: q.g.startColumn })); else if (v) frame.say('That is not a cell.') }) })),
      ...(all.size ? [m('Refresh all pivot tables', () => tryIt(() => together(() => { for (const q of list()) if (!q.fixed) refresh(q.id) })))] : []),
      ...(p ? [
        m('Change this pivot table', () => panel(true)), m('Delete this pivot table', () => remove(p.id)),
        ...(p.fixed ? [] : [m('Refresh this pivot table', () => tryIt(() => refresh(p.id))), m('Show the rows behind this number', () => tryIt(() => { const c = book.getActiveCell()!; behind(p, c.getRow(), c.getColumn()) })), m('Close all groups of the pivot table', () => shutAll(p.id, true)), m('Open all groups of the pivot table', () => shutAll(p.id, false)),
          m('Move this pivot table', () => void frame.ask('Move the pivot table', [{ id: 'c', label: 'Its first cell', value: cellRef(p.row, p.col) }]).then((v) => { const q = v && askPlace(v.c); if (q) tryIt(() => { const n = lay({ ...structuredClone(find(p.id)!), sheet: q.sheet, row: q.g.startRow, col: q.g.startColumn }, find(p.id)!); sheetOf(n.sheet)!.activate(); sheetOf(n.sheet)!.getRange(n.row, n.col).activate(); panel() }) }))]),
      ] : []),
    ]
  }
  /** The copy of a sheet has copies of its pivot tables. */
  function copied(was: string) { const to = sheetId(); if (to === was) return; for (const p of list().filter((q) => q.sheet === was && !q.fixed)) { const n = new Set([...all.values()].map((q) => q.name)); let i = 1; while (n.has('PivotTable' + i)) i++; const { from: _, ...rest } = p; const id = 'p' + Math.random().toString(36).slice(2, 10), q = { ...structuredClone(rest), id, name: 'PivotTable' + i, sheet: to }; try { used.set(q, dataUsed(p)); keep(id, q) } catch { /* its cells are copied all the same */ } } }
  return {
    panel, list: () => list().map(tell), agent, more, hit, copied, room,
    /** Something changed. A change of its own is known already. */
    again(c: string) { if (c !== SET) turn++; this.soon() },
    /** The panel follows the cell that is picked. */
    soon() { if (!due && (all.size || !side.hidden)) due = window.setTimeout(() => { due = 0; panel() }, 60) },
    for: () => ({ all: [...all.values()].filter((p) => sheetOf(p.sheet)), data: dataUsed }),
    close() { clearTimeout(due); s0.dispose(); s1.dispose(); s2.dispose(); s3.dispose(); side.remove() },
  }
}
