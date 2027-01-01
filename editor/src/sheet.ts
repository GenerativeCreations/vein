/** Spreadsheets. The grid and its formulas are Univer's; the tools, the files and what "unchanged" means are ours. */
import { createUniver, LocaleType, mergeLocales, defaultTheme, BorderType, BorderStyleTypes, CommandType, type ICommandInfo } from '@univerjs/presets'
import { UniverSheetsCorePreset, CalculationMode, IEditorService } from '@univerjs/preset-sheets-core'
import { UniverSheetsSortPreset } from '@univerjs/preset-sheets-sort'
import { UniverSheetsFilterPreset } from '@univerjs/preset-sheets-filter'
import { UniverSheetsFindReplacePreset } from '@univerjs/preset-sheets-find-replace'
import { UniverSheetsConditionalFormattingPreset } from '@univerjs/preset-sheets-conditional-formatting'
import { UniverSheetsDataValidationPreset } from '@univerjs/preset-sheets-data-validation'
import { UniverSheetsHyperLinkPreset } from '@univerjs/preset-sheets-hyper-link'
import { UniverSheetsDrawingPreset } from '@univerjs/preset-sheets-drawing'
import { CustomCommandExecutionError, ICommandService, IUndoRedoService, type IWorkbookData, numfmt } from '@univerjs/core'
import en1 from '@univerjs/preset-sheets-core/locales/en-US'
import en2 from '@univerjs/preset-sheets-sort/locales/en-US'
import en3 from '@univerjs/preset-sheets-filter/locales/en-US'
import en4 from '@univerjs/preset-sheets-find-replace/locales/en-US'
import en5 from '@univerjs/preset-sheets-conditional-formatting/locales/en-US'
import en6 from '@univerjs/preset-sheets-data-validation/locales/en-US'
import en7 from '@univerjs/preset-sheets-hyper-link/locales/en-US'
import en8 from '@univerjs/preset-sheets-drawing/locales/en-US'
import c1 from '@univerjs/preset-sheets-core/lib/index.css'
import c2 from '@univerjs/preset-sheets-sort/lib/index.css'
import c3 from '@univerjs/preset-sheets-filter/lib/index.css'
import c4 from '@univerjs/preset-sheets-find-replace/lib/index.css'
import c5 from '@univerjs/preset-sheets-conditional-formatting/lib/index.css'
import c6 from '@univerjs/preset-sheets-data-validation/lib/index.css'
import c7 from '@univerjs/preset-sheets-hyper-link/lib/index.css'
import c8 from '@univerjs/preset-sheets-drawing/lib/index.css'
import type { FRange } from '@univerjs/sheets/facade'
import { clamp, extOf, h, type Find, type Frame, type More, type Surface, type ToolId } from './kit'
import { drawSpark } from './spark'
import { Xlsx, cellRef, col, range, ref } from './xlsx'
import { Csv } from './csv'
import { over } from './over'
import { pivotsOn } from './pivots'
import { fontsLike } from './fonts'
import { ISuperTableService } from '@univerjs/engine-formula'
import { INTERCEPTOR_POINT, SheetInterceptorService } from '@univerjs/sheets'
import { InterceptorEffectEnum } from '@univerjs/core'
import type { Kind } from './chart'

;(globalThis as unknown as { veinFonts: (n: string) => string }).veinFonts = fontsLike
const PINK = { 50: '#fdeef0', 100: '#fbdbe0', 200: '#f6b8c1', 300: '#f094a2', 400: '#ea7183', 500: '#e5566b', 600: '#c8324a', 700: '#a0283b', 800: '#781e2c', 900: '#50141d' }

/** A number the way a pattern writes it, for files that keep that too. */
window.VeinNumber = (p, v) => { try { return String(numfmt.format(p, v)) } catch { return String(v) } }
window.VeinPart.sheet = async (name, bytes, frame: Frame): Promise<Surface> => {
  const plain = /^(csv|tsv|txt)$/.test(extOf(name)), file = plain ? null : new Xlsx(bytes, name), csv = plain ? new Csv(bytes, name) : null
  if (!document.getElementById('grid-look')) document.head.append(h('style', { id: 'grid-look' }, [c1, c2, c3, c4, c5, c6, c7, c8].join('\n')))
  const box = h('div', { style: 'position:absolute;inset:0' }), el = h('div', { class: file ? 'grid asfile' : 'grid' }, box)
  // The grid measures itself while it is being made, so it has to be in the page by then.
  document.querySelector('.stage')!.append(el)
  // Bars and the formula line follow the window's dark look; the cells, and the box you type in, keep the file's own colors.
  const paper = { getRenderColor: (c: string) => { const m = /^([a-z]+)\.(\d+)$/.exec(c), t = m && ({ ...defaultTheme, primary: PINK } as unknown as Record<string, Record<string, string>>)[m[1]]?.[m[2]]; return t ?? c } }
  ;(globalThis as { veinPaper?: unknown }).veinPaper = file && !frame.light ? (id: string, was: unknown) => (/FORMULA/i.test(id ?? '') ? was : paper) : undefined
  const { univer, univerAPI: api } = createUniver({
    locale: LocaleType.EN_US, locales: { [LocaleType.EN_US]: mergeLocales(en1, en2, en3, en4, en5, en6, en7, en8) }, darkMode: !frame.light,
    theme: { ...defaultTheme, primary: { ...defaultTheme.primary, ...PINK } },
    presets: [
      UniverSheetsCorePreset({ container: box, header: true, toolbar: false, formulaBar: true, footer: plain ? false : { menus: false, zoomSlider: false, statisticBar: false } as never, contextMenu: true, formula: { initialFormulaComputing: file?.blank ? CalculationMode.FORCED : CalculationMode.NO_CALCULATION }, sheets: { disableForceStringAlert: true, disableForceStringMark: true } }),
      UniverSheetsSortPreset(), UniverSheetsFilterPreset(), UniverSheetsFindReplacePreset(), UniverSheetsConditionalFormattingPreset(), UniverSheetsDataValidationPreset(), UniverSheetsHyperLinkPreset(), UniverSheetsDrawingPreset(),
    ],
  })
  if (file) for (const { name, ...t } of file.tablesNamed()) univer.__getInjector().get(ISuperTableService).registerTable('book', name, t)
  const data: Partial<IWorkbookData> = file?.book ?? { id: 'book', name, styles: {}, sheetOrder: ['s0'], sheets: { s0: { id: 's0', name: name.replace(/\.[^.]+$/, '').slice(0, 31), cellData: csv!.cells as never, rowCount: csv!.rows + 200, columnCount: Math.max(26, csv!.cols + 6), defaultColumnWidth: 96 } } }
  const book = api.createWorkbook(data), things = file ? over(api, univer.__getInjector(), book as never, file, frame, el, box, () => pivots?.panel()) : null
  // The look of a table lies under the cells' own; rules that color cells come after it.
  if (file) univer.__getInjector().get(SheetInterceptorService).intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
    id: 'vein-tables', priority: 90, effect: InterceptorEffectEnum.Style,
    handler: (cell, at, next) => { const own = typeof cell?.s === 'string' ? at.workbook.getStyles().get(cell.s) : cell?.s, s = file.tabled(at.subUnitId, at.row, at.col, own as never); return next(s ? { ...cell, s } : cell) },
  })
  // A note shows as a red corner; its words stand beside the cell under the pointer.
  if (file) univer.__getInjector().get(SheetInterceptorService).intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
    id: 'vein-notes', priority: 8, effect: InterceptorEffectEnum.Style,
    handler: (cell, at, next) => {
      // Numbers may stand over an icon, as in Excel, before they give way to ####.
      const g = cell as unknown as { iconSet?: unknown; fontRenderExtension?: { leftOffset?: number }; t?: number; s?: { ht?: number } } | null
      if (g?.iconSet && g.t === 2 && !(typeof g.s === 'object' && g.s?.ht && g.s.ht < 3)) g.fontRenderExtension = { ...g.fontRenderExtension, leftOffset: 0 }
      const k = file.spark(at.subUnitId, at.row, at.col)
      if (k) cell = { ...cell, customRender: [...(cell?.customRender ?? []), { drawWith: (ctx, i) => { const b = i.primaryWithCoord.isMergedMainCell ? i.primaryWithCoord.mergeInfo : i.primaryWithCoord; drawSpark(ctx, k, numbers(k.place), b.startX, b.startY, b.endX - b.startX, b.endY - b.startY) } }] }
      return next(file.note(at.subUnitId, at.row, at.col) === null ? cell : { ...cell, markers: { ...cell?.markers, tr: { color: '#d8344f', size: 6 } } })
    },
  })
  // In a table kept as text, 1.030 is a number and still reads 1.030.
  if (csv) univer.__getInjector().get(SheetInterceptorService).intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
    id: 'vein-zeros', priority: 1, effect: InterceptorEffectEnum.Value,
    handler: (cell, at, next) => { const z = cell?.custom as { v: string; z?: number } | null | undefined; return next(z?.z && !cell!.s && at.rawData?.v === Number(z.v) ? { ...cell, v: z.v, t: 2 } : cell) },
  })
  const pivots: ReturnType<typeof pivotsOn> | null = file ? pivotsOn(api, univer.__getInjector(), book as never, file, frame, el, box, () => !!things?.chosen()) : null
  /** The numbers of a row or column of cells, hidden ones left out. */
  const numbers = (place: string): (number | null)[] => {
    const i = place.lastIndexOf('!'), w = book.getSheetBySheetId(place.slice(0, i))?.getSheet(), g = range(place.slice(i + 1)), out: (number | null)[] = []
    if (!w) return out
    for (let r = g.startRow; r <= Math.min(g.endRow, w.getRowCount() - 1); r++) for (let c = g.startColumn; c <= Math.min(g.endColumn, w.getColumnCount() - 1); c++) if (w.getRowVisible(r) && w.getColVisible(c)) { const v = w.getCellMatrix().getValue(r, c)?.v; out.push(typeof v === 'number' ? v : null) }
    return out
  }
  const sheet = () => book.getActiveSheet(), sel = (): FRange | null => sheet().getActiveRange(), cell = () => book.getActiveCell()
  const undoing = univer.__getInjector().get(IUndoRedoService)
  const snap = () => book.save()
  // The top of the undo list says which state this is: undoing back to a saved state is that state again.
  const ids = new WeakMap<object, number>()
  let ticket = 0, last = 0, closed = false, sums = ''
  const revision = () => {
    if (closed || book.isCellEditing()) return last
    const t = undoing.pitchTopUndoElement()
    if (!t) return (last = 0)
    if (!ids.has(t)) ids.set(t, ++ticket)
    return (last = ids.get(t)!)
  }
  const said = h('div', { class: 'cellnote', hidden: true }), hand = { x: 0, y: 0 }
  el.append(said)
  const point = (e: PointerEvent) => { const b = el.getBoundingClientRect(); hand.x = e.clientX - b.left; hand.y = e.clientY - b.top }
  if (file) {
    box.addEventListener('pointermove', point, true); box.addEventListener('pointerleave', () => { said.hidden = true }); box.addEventListener('pointerdown', () => { said.hidden = true }, true)
    api.addEvent(api.Event.CellHover, (p) => { const t = file.note(p.worksheet.getSheetId(), p.row, p.column); said.hidden = t === null; if (t !== null) { said.textContent = t; said.style.left = clamp(hand.x + 14, 0, Math.max(0, el.clientWidth - 260)) + 'px'; said.style.top = clamp(hand.y + 10, 0, Math.max(0, el.clientHeight - said.offsetHeight - 8)) + 'px' } })
  }
  file?.settle(snap())
  const undoable = { undos: 0, redos: 0 }
  const s1 = undoing.undoRedoStatus$.subscribe((s) => { undoable.undos = s.undos; undoable.redos = s.redos; frame.touch() })
  const MOVES: Record<string, [boolean, boolean]> = { 'sheet.mutation.insert-row': [true, false], 'sheet.mutation.remove-rows': [true, true], 'sheet.mutation.insert-col': [false, false], 'sheet.mutation.remove-col': [false, true] }
  const aimed = new Set<string>()
  const s2 = book.onCommandExecuted((c: Readonly<ICommandInfo>) => {
    if (c.type === CommandType.OPERATION || c.type === CommandType.MUTATION) { frame.touch(); pivots?.soon() }
    if (c.type === CommandType.MUTATION) { things?.again(); pivots?.again(c.id) }
    // A copied sheet remembers what it is a copy of, so it is saved with all the first one has. It can be copied from the menu of its tab too.
    if (c.id === 'sheet.mutation.insert-sheet' && file) { const p = c.params as { isCopy?: boolean; index: number; sheet: { id: string } }, from = p.isCopy && book.getSheets()[p.index - 1]?.getSheetId(); if (from && !file.copies.has(p.sheet.id)) file.copies.set(p.sheet.id, from) }
    if (c.id === 'sheet.command.copy-sheet' && file) { const last = [...file.copies].at(-1); if (last && !aimed.has(last[0])) { aimed.add(last[0]); things?.copied(last[1], last[0]); pivots?.copied(last[1], last[0]) } }
    const m = MOVES[c.id]
    if (!m || !file) return
    const p = c.params as { subUnitId: string; range: { startRow: number; endRow: number; startColumn: number; endColumn: number } }
    const at = m[0] ? p.range.startRow : p.range.startColumn, count = (m[0] ? p.range.endRow : p.range.endColumn) - at + 1, prev = file.moves.at(-1)
    if (prev && prev.sheet === p.subUnitId && prev.row === m[0] && prev.at === at && prev.count === count && prev.gone !== m[1]) file.moves.pop()
    else file.moves.push({ sheet: p.subUnitId, row: m[0], at, count, gone: m[1] })
  })
  // Only looked at, the grid scrolls, selects, copies and turns its sheets, and nothing else.
  const s5 = univer.__getInjector().get(ICommandService).beforeCommandExecuted((c) => {
    if (!frame.looking) return
    const types = c.id === 'sheet.operation.set-cell-edit-visible' && (c.params as { visible?: boolean })?.visible
    if (types || (/^sheet\.command\./.test(c.id) && !/scroll|select|copy|zoom|activate/.test(c.id))) throw new CustomCommandExecutionError('This file is only shown.')
  })
  const f1 = api.getFormula()
  const s3 = f1.calculationEnd(() => {
    // A formula the grid does not know keeps the answer Excel left in the file.
    if (file && !undoing.pitchTopUndoElement()) for (const w of book.getSheets()) w.getSheet().getCellMatrix().forValue((_r, _c, x) => { if (!x || (!x.f && !x.si) || !/^#(NAME\?|REF!|N\/A|VALUE!|CALC!|SPILL!|NUM!|DIV\/0!|NULL!|ERROR!)/.test(String(x.v ?? ''))) return; const v = file.had(w.getSheetId(), (x.custom as { o?: number } | null)?.o); if (v !== undefined && v !== null && !String(v).startsWith('#')) { x.v = v as string | number; x.t = typeof v === 'number' ? 2 : 1 } })
    if (file && !undoing.pitchTopUndoElement()) file.settle(snap()); things?.again(); tally(); frame.touch() })
  /** The grid holds a little more than what is filled in. It grows before anyone reaches its end; that is no change to the file. */
  const room = (w: ReturnType<typeof sheet>, row: number, column: number) => {
    const grow = (what: string, key: string, is: number, need: number, more: number, most: number) => { if (need + 3 > is && is < most) api.syncExecuteCommand(`sheet.mutation.set-worksheet-${what}-count`, { unitId: book.getId(), subUnitId: w.getSheetId(), [key]: Math.min(most, need + more) }) }
    grow('row', 'rowCount', w.getMaxRows(), row + 1, 200, 1048576); grow('column', 'columnCount', w.getMaxColumns(), column + 1, 20, 16384)
  }
  const s4 = book.onSelectionChange(() => {
    const g = sel()?.getRange(), w = sheet()
    if (g && g.startRow > 0 && g.endRow < w.getMaxRows()) room(w, g.endRow, 0)
    if (g && g.startColumn > 0 && g.endColumn < w.getMaxColumns()) room(w, 0, g.endColumn)
    tally(); pivots?.soon(); frame.touch()
  })
  const run = (id: string, params?: object) => void api.executeCommand(id, params)

  /** Sum, average and count of what is selected, for the line at the bottom. */
  function tally() {
    const r = sel()
    if (!r || r.getWidth() * r.getHeight() < 2) { sums = ''; return }
    const cells = sheet().getSheet().getCellMatrix(), g = r.getRange()
    let n = 0, k = 0, sum = 0, lo = Infinity, hi = -Infinity
    cells.forValue((row, c, x) => { if (row < g.startRow || row > g.endRow || c < g.startColumn || c > g.endColumn || x?.v === undefined || x?.v === null || x.v === '') return; k++; if (typeof x.v === 'number' && x.t !== 3) { n++; sum += x.v; lo = Math.min(lo, x.v); hi = Math.max(hi, x.v) } })
    const f = (v: number) => (+v.toPrecision(12)).toLocaleString()
    sums = n > 1 ? `Sum ${f(sum)}  ·  Average ${f(sum / n)}  ·  ${k} filled  ·  Smallest ${f(lo)}  ·  Largest ${f(hi)}` : k ? `${k} filled` : ''
  }
  const all = (g: { startRow: number; startColumn: number; endRow: number; endColumn: number }) => { const w = sheet(); return { startRow: isNaN(g.startRow) ? 0 : g.startRow, startColumn: isNaN(g.startColumn) ? 0 : g.startColumn, endRow: isNaN(g.endRow) ? w.getMaxRows() - 1 : g.endRow, endColumn: isNaN(g.endColumn) ? w.getMaxColumns() - 1 : g.endColumn } }

  let hits: { r: number; c: number; w: string }[] = []
  const search = (q: Find) => {
    hits = []
    if (!q.text) return
    const t = q.exact ? q.text : q.text.toLowerCase()
    for (const w of book.getSheets()) {
      if (w.isSheetHidden()) continue
      w.getSheet().getCellMatrix().forValue((r, c, x) => {
        if (!x) return
        const v = String(x.p?.body ? x.p.body.dataStream.trim() : x.f || (x.v ?? '')), s = q.exact ? v : v.toLowerCase()
        if (q.word ? s === t : s.includes(t)) hits.push({ r, c, w: w.getSheetId() })
      })
    }
  }
  const swap = (q: Find, by: string, h1: { r: number; c: number; w: string }[]) => {
    const re = new RegExp(q.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), q.exact ? 'g' : 'gi')
    for (const w of new Set(h1.map((x) => x.w))) {
      const s = book.getSheetBySheetId(w)!, m = s.getSheet().getCellMatrix(), set: Record<number, Record<number, unknown>> = {}
      for (const x of h1) if (x.w === w) {
        const c = m.getValue(x.r, x.c), was = String(c?.p?.body ? c.p.body.dataStream.replace(/\r\n$/, '') : c?.f || (c?.v ?? '')), v = q.word ? by : was.replace(re, () => by), n = v !== '' && !isNaN(Number(v))
        ;(set[x.r] ??= {})[x.c] = v.startsWith('=') ? { f: v, v: null, p: null } : { v: n ? Number(v) : v, t: n ? 2 : 1, f: null, si: null, p: null }
      }
      run('sheet.command.set-range-values', { unitId: book.getId(), subUnitId: w, value: set })
    }
  }

  const surface: Surface = {
    el,
    state(id: ToolId) {
      if (id === 'undo') return { able: undoable.undos > 0 }
      if (id === 'redo') return { able: undoable.redos > 0 }
      if (id === 'zoom') return { value: Math.round(sheet().getZoom() * 100) + '%' }
      if (id === 'chart' || id === 'picture') return plain ? undefined : {}
      if (id === 'delete') return things?.chosen() ? {} : undefined
      const c = cell()
      if (!c) return
      const st = c.getCellStyleData() ?? {}
      switch (id) {
        case 'font': return { value: st.ff ?? 'Calibri' }
        case 'size': return { value: String(st.fs ?? 11) }
        case 'bold': return { on: !!st.bl }
        case 'italic': return { on: !!st.it }
        case 'underline': return { on: !!st.ul?.s }
        case 'strike': return { on: !!st.st?.s }
        case 'color': return { value: st.cl?.rgb ?? '' }
        case 'fill': return { value: st.bg?.rgb ?? '' }
        case 'left': return { on: st.ht === 1 }
        case 'center': return { on: st.ht === 2 }
        case 'right': return { on: st.ht === 3 }
        case 'wrap': return { on: st.tb === 3 }
        case 'merge': return plain ? undefined : { on: c.isPartOfMerge() }
        case 'filter': return { on: !!sheet().getFilter() }
        case 'freeze': return { on: !!(sheet().getFreeze().xSplit || sheet().getFreeze().ySplit) }
        case 'format': case 'borders': case 'clear': case 'sum': case 'sort': case 'link': return {}
      }
    },
    run(id, v = '') {
      const r = sel(), c = cell(), w = sheet()
      if (id === 'undo') return void api.undo()
      if (id === 'redo') return void api.redo()
      if (id === 'zoom') return void w.zoom(clamp(parseFloat(v) / 100, 0.1, 4))
      if (id === 'chart') return void things?.insertChart((v || 'column') as Kind, r?.getRange() ?? null)
      if (id === 'delete') return void things?.remove()
      if (id === 'picture') return void frame.pick('image/*').then((f) => f && things?.insertPicture(f.bytes, f.name))
      if (!r || !c) return
      const st = c.getCellStyleData() ?? {}, on = this.state(id)?.on
      switch (id) {
        case 'font': r.setFontFamily(v); break
        case 'size': r.setFontSize(+v); break
        case 'bold': r.setFontWeight(on ? 'normal' : 'bold'); break
        case 'italic': r.setFontStyle(on ? 'normal' : 'italic'); break
        case 'underline': run('sheet.command.set-range-underline'); break
        case 'strike': run('sheet.command.set-range-stroke'); break
        case 'color': if (v) r.setFontColor(v); else run('sheet.command.reset-range-text-color'); break
        case 'fill': if (v) r.setBackground(v); else run('sheet.command.reset-background-color'); break
        case 'clear': r.clearFormat(); break
        case 'left': case 'center': case 'right': run('sheet.command.set-horizontal-text-align', { value: on ? 0 : id === 'left' ? 1 : id === 'center' ? 2 : 3 }); break
        case 'wrap': r.setWrap(st.tb !== 3); break
        case 'merge': if (r.isPartOfMerge() || r.isMerged()) r.breakApart(); else r.merge(); break
        case 'format': r.setNumberFormat(v); break
        case 'borders': r.setBorder({ all: BorderType.ALL, outer: BorderType.OUTSIDE, bottom: BorderType.BOTTOM, top: BorderType.TOP, none: BorderType.NONE }[v] ?? BorderType.ALL, v === 'none' ? BorderStyleTypes.NONE : BorderStyleTypes.THIN, '#000000'); break
        case 'filter': { const f = w.getFilter(); if (f) f.remove(); else (r.getWidth() * r.getHeight() > 1 ? r : r.getDataRegion()).createFilter(); break }
        case 'sort': {
          const one = r.getHeight() < 2, g = one ? r.getDataRegion().getRange() : r.getRange(), top = one && heading(g) ? 1 : 0
          const area = w.getRange(g.startRow + top, g.startColumn, g.endRow - g.startRow + 1 - top, g.endColumn - g.startColumn + 1)
          if (area.getHeight() > 1) area.sort({ column: c.getColumn() - g.startColumn, ascending: v !== 'down' })
          break
        }
        case 'sum': total(v || 'SUM', r); break
        case 'freeze': {
          const x = v === 'column' ? 1 : v === 'here' ? c.getColumn() : 0, y = v === 'row' ? 1 : v === 'here' ? c.getRow() : 0
          if (x || y) w.setFreeze({ xSplit: x, ySplit: y, startColumn: x || -1, startRow: y || -1 }); else w.cancelFreeze()
          break
        }
        case 'link': run('sheet.operation.insert-hyper-link'); break
      }
      frame.touch()
    },
    more,
    formats: plain ? [extOf(name) === 'csv' ? 'tsv' : 'csv'] : ['csv'],
    async save(as) {
      await book.endEditingAsync(true)
      await f1.onCalculationResultApplied(8000).catch(() => {})
      const s = snap(), id = sheet().getSheetId(), shown = (r: number, c: number) => sheet().getRange(r, c).getDisplayValue()
      if (!as && !revision()) return bytes
      if (csv) return csv.save(s.sheets[id].cellData as never, shown, as === 'tsv' ? '\t' : as === 'csv' ? ',' : undefined)
      if (as === 'csv') return new Csv(new Uint8Array(), 'x.csv').save(s.sheets[id].cellData as never, shown)
      if (as === 'plain') file!.plain(s)
      return file!.save(s, (q) => { const w = book.getSheetBySheetId(q)!; return w.getRange(0, 0, w.getLastRow() + 1, w.getLastColumn() + 1).getFormulas() }, pivots?.for())
    },
    revision,
    busy: () => book.isCellEditing(),
    status() { const r = sel(); return r ? `${ref(all(r.getRange()))}${sums ? '  ·  ' + sums : ''}` : '' },
    find(q, step) {
      search(q)
      if (!hits.length) return { at: 0, of: 0 }
      const c = cell(), here = sheet().getSheetId(), order = book.getSheets().map((s) => s.getSheetId())
      const pos = (x: { r: number; c: number; w: string }) => [order.indexOf(x.w), x.r, x.c], me = [order.indexOf(here), c?.getRow() ?? 0, c?.getColumn() ?? 0]
      const cmp = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
      let i = step < 0 ? hits.findLastIndex((x) => cmp(pos(x), me) < 0) : hits.findIndex((x) => (step ? cmp(pos(x), me) > 0 : cmp(pos(x), me) >= 0))
      if (i < 0) i = step < 0 ? hits.length - 1 : 0
      const x = hits[i], w = book.getSheetBySheetId(x.w)!
      if (x.w !== here) w.activate()
      w.getRange(x.r, x.c).activate(); w.scrollToCell(Math.max(0, x.r - 4), Math.max(0, x.c - 2))
      return { at: i + 1, of: hits.length }
    },
    replace(q, by, everything) {
      search(q)
      const c = cell(), here = sheet().getSheetId(), take = everything ? hits : hits.filter((x) => x.w === here && x.r === c?.getRow() && x.c === c?.getColumn())
      const n = take.length
      swap(q, by, take)
      if (!everything) this.find!(q, 1)
      return n
    },
    async agent(q) {
      const w = q.sheet ? book.getSheetByName(q.sheet) : sheet()
      if (!w) throw new Error('There is no sheet with that name. There is: ' + book.getSheets().map((s) => s.getSheetName()).join(', '))
      if (w.getSheetId() !== sheet().getSheetId()) w.activate()
      for (const m of (q.range ?? '').replace(/^.*!/, '').matchAll(/\$?([a-z]{1,3})\$?(\d+)/gi)) {
        const c = [...m[1].toUpperCase()].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0)
        if (c > 16384 || +m[2] > 1048576 || !+m[2]) throw new Error('A sheet ends at XFD1048576.')
        room(w, +m[2] - 1, c - 1)
      }
      if (q.do === 'write' && pivots && q.set?.pivot) { const r = pivots.agent({ ...(q.set.pivot as object) }, q.id === undefined ? undefined : String(q.id), { sheet: w.getSheetId(), range: q.range }); await f1.onCalculationResultApplied(8000).catch(() => {}); return r }
      if (q.do === 'write' && things && (q.id !== undefined || (q.set && q.values === undefined && q.text === undefined))) return things.agent({ ...q.set }, q.id === undefined ? undefined : String(q.id), q, q.range)
      if (q.do === 'pick') { const r = w.getRange(q.range ?? 'A1'); r.activate(); return { picked: `${w.getSheetName()}!${ref(all(r.getRange()))}` } }
      if (q.do === 'write') {
        const g = all((q.range ? w.getRange(q.range) : (sel() ?? w.getRange(0, 0))).getRange()), v = q.values ?? [[q.text ?? '']], set: Record<number, Record<number, unknown>> = {}
        v.forEach((line, i) => line.forEach((x, j) => { const f = typeof x === 'string' && x.startsWith('='), n = typeof x === 'number' || (typeof x === 'string' && x.trim() !== '' && String(Number(x)) === x.trim()); (set[g.startRow + i] ??= {})[g.startColumn + j] = x === null || x === '' ? { v: null, f: null, si: null, p: null } : f ? { f: x, v: null, si: null, p: null } : typeof x === 'boolean' ? { v: x ? 1 : 0, t: 3, f: null, si: null, p: null } : { v: n ? Number(x) : String(x), t: n ? 2 : 1, f: null, si: null, p: null } }))
        const need = g.startRow + v.length, wide = g.startColumn + Math.max(...v.map((l) => l.length))
        const pt = pivots?.hit({ startRow: g.startRow, startColumn: g.startColumn, endRow: need - 1, endColumn: wide - 1 }, w.getSheetId())
        if (pt) throw new Error(`Those cells belong to the pivot table ${pt.name}. Change it with {do:write,id:"${pt.id}",set:{pivot:{…}}}.`)
        room(w, need - 1, wide - 1)
        await api.executeCommand('sheet.command.set-range-values', { unitId: book.getId(), subUnitId: w.getSheetId(), value: set })
        await f1.onCalculationResultApplied(8000).catch(() => {})
        return { wrote: `${w.getSheetName()}!${ref({ startRow: g.startRow, startColumn: g.startColumn, endRow: need - 1, endColumn: wide - 1 })}` }
      }
      const g = q.range ? all(w.getRange(q.range).getRange()) : { startRow: 0, startColumn: 0, endRow: Math.max(0, w.getLastRow()), endColumn: Math.max(0, w.getLastColumn()) }
      // At most 20,000 cells in one answer. The range says how far it got.
      g.endRow = Math.min(g.endRow, g.startRow + Math.max(1, Math.floor(20000 / (g.endColumn - g.startColumn + 1))) - 1)
      const r = w.getRange(g.startRow, g.startColumn, g.endRow - g.startRow + 1, g.endColumn - g.startColumn + 1), fs = r.getFormulas(), formulas: Record<string, string> = {}
      fs.forEach((line: string[], i: number) => line.forEach((f, j) => { if (f) formulas[cellRef(g.startRow + i, g.startColumn + j)] = f }))
      return { kind: 'sheet', sheet: w.getSheetName(), sheets: book.getSheets().map((s) => s.getSheetName()), rows: w.getLastRow() + 1, columns: w.getLastColumn() + 1, range: ref(g), values: r.getDisplayValues(), formulas, ...(things?.list().length && { over: things.list() }), ...(pivots?.list().length && { pivots: pivots.list() }) }
    },
    cursor() {
      const all = univer.__getInjector().get(IEditorService)
      if (!book.isCellEditing()) {
        // The picked cell listens through a box of the grid's own, which a toolbar or a fresh start can leave without the keyboard.
        if (!(document.activeElement as HTMLElement | null)?.matches('input,textarea,select,[contenteditable=true]')) all.getEditor('__INTERNAL_EDITOR__DOCS_NORMAL')?.focus()
        return ''
      }
      const e = all.getFocusEditor(), at = e?.getSelectionRanges()[0]?.startOffset ?? 0
      return e?.getDocumentData().body?.dataStream.slice(0, at).slice(-1) ?? ''
    },
    focus() { const c = cell(); if (c) sel()?.activate(); else sheet().getRange(0, 0).activate(); (el.querySelector('canvas') as HTMLElement | null)?.focus() },
    close() { closed = true; things?.close(); pivots?.close(); s1.unsubscribe(); s2.dispose(); s3.dispose(); s4.dispose(); s5.dispose(); univer.dispose(); el.remove() },
  }

  /** A first row of words over numbers, or in bold, is a heading and stays put when sorting. */
  function heading(g: { startRow: number; endRow: number; startColumn: number; endColumn: number }) {
    if (g.endRow <= g.startRow) return false
    const m = sheet().getSheet().getCellMatrix()
    let words = 0, sign = false
    for (let c = g.startColumn; c <= g.endColumn; c++) { const a = m.getValue(g.startRow, c), b = m.getValue(g.startRow + 1, c); if (typeof a?.v === 'number') return false; if (a?.v) words++; if (typeof b?.v === 'number' || sheet().getRange(g.startRow, c).getCellStyleData()?.bl) sign = true }
    return words > 0 && sign
  }
  function total(fn: string, r: FRange) {
    const w = sheet(), g = r.getRange()
    if (r.getWidth() * r.getHeight() > 1) {
      // Under each selected column, or beside a single row.
      if (g.startRow === g.endRow) w.getRange(g.startRow, g.endColumn + 1).setFormula(`=${fn}(${ref(g)})`)
      else for (let c = g.startColumn; c <= g.endColumn; c++) w.getRange(g.endRow + 1, c).setFormula(`=${fn}(${col(c)}${g.startRow + 1}:${col(c)}${g.endRow + 1})`)
      return
    }
    const m = w.getSheet().getCellMatrix(), num = (a: number, b: number) => typeof m.getValue(a, b)?.v === 'number' || !!m.getValue(a, b)?.f
    const R = g.startRow, C = g.startColumn
    let a = R, b = C
    while (a > 0 && num(a - 1, C)) a--
    while (b > 0 && num(R, b - 1)) b--
    if (a < R) w.getRange(R, C).setFormula(`=${fn}(${cellRef(a, C)}:${cellRef(R - 1, C)})`)
    else if (b < C) w.getRange(R, C).setFormula(`=${fn}(${cellRef(R, b)}:${cellRef(R, C - 1)})`)
    else frame.say('Select the numbers to add up first.')
  }
  function more(): More[] { return [...cellTools(), ...(things?.more() ?? []), ...(pivots?.more() ?? [])] }
  function cellTools(): More[] {
    const r = sel(), w = sheet(), g = r ? all(r.getRange()) : null
    const at = (name: string, group: string, go: () => void): More => ({ name, group, run: () => { go(); frame.touch() } })
    if (!r || !g) return []
    const rows = g.endRow - g.startRow + 1, cols = g.endColumn - g.startColumn + 1
    return [
      at('Insert rows above', 'Rows', () => w.insertRowsBefore(g.startRow, rows)), at('Insert rows below', 'Rows', () => w.insertRowsAfter(g.endRow, rows)), at('Delete rows', 'Rows', () => w.deleteRows(g.startRow, rows)),
      at('Hide rows', 'Rows', () => w.hideRows(g.startRow, rows)), at('Show hidden rows', 'Rows', () => w.showRows(g.startRow, rows)),
      at('Row height', 'Rows', async () => { const v = await frame.ask('Row height', [{ id: 'h', label: 'Points', kind: 'number', value: String(Math.round(w.getRowHeight(g.startRow) * 0.75)) }]); if (v && +v.h > 0) w.setRowHeightsForced(g.startRow, rows, (+v.h * 4) / 3) }),
      at('Fit row height to text', 'Rows', () => w.autoResizeRows(g.startRow, rows)),
      at('Insert columns before', 'Columns', () => w.insertColumnsBefore(g.startColumn, cols)), at('Insert columns after', 'Columns', () => w.insertColumnsAfter(g.endColumn, cols)), at('Delete columns', 'Columns', () => w.deleteColumns(g.startColumn, cols)),
      at('Hide columns', 'Columns', () => w.hideColumns(g.startColumn, cols)), at('Show hidden columns', 'Columns', () => w.showColumns(g.startColumn, cols)),
      at('Column width', 'Columns', async () => { const v = await frame.ask('Column width', [{ id: 'w', label: 'Letters', kind: 'number', value: String(Math.round(w.getColumnWidth(g.startColumn) / 7)) }]); if (v && +v.w > 0) w.setColumnWidths(g.startColumn, cols, +v.w * 7) }),
      at('Fit column width to text', 'Columns', () => w.autoResizeColumns(g.startColumn, cols)),
      at('Insert cells, move the rest right', 'Cells', () => r.insertCells(api.Enum.Dimension.COLUMNS)), at('Insert cells, move the rest down', 'Cells', () => r.insertCells(api.Enum.Dimension.ROWS)),
      at('Delete cells, move the rest left', 'Cells', () => r.deleteCells(api.Enum.Dimension.COLUMNS)), at('Delete cells, move the rest up', 'Cells', () => r.deleteCells(api.Enum.Dimension.ROWS)),
      at('Clear contents', 'Cells', () => r.clearContent()), at('Merge across', 'Cells', () => r.mergeAcross()),
      at('Align top', 'Cells', () => r.setVerticalAlignment('top')), at('Align middle', 'Cells', () => r.setVerticalAlignment('middle')), at('Align bottom', 'Cells', () => r.setVerticalAlignment('bottom')),
      at('Turn text', 'Cells', async () => { const v = await frame.ask('Turn text', [{ id: 'a', label: 'Degrees, from -90 to 90', kind: 'number', value: '45' }]); if (v) r.setTextRotation(clamp(-+v.a, -90, 90)) }),
      at('Superscript', 'Cells', () => run('sheet.command.set-range-superscript')), at('Subscript', 'Cells', () => run('sheet.command.set-range-subscript')),
      at('More decimals', 'Numbers', () => run('sheet.command.numfmt.add.decimal.command')), at('Fewer decimals', 'Numbers', () => run('sheet.command.numfmt.subtract.decimal.command')),
      at('Own number format', 'Numbers', async () => { const v = await frame.ask('Number format', [{ id: 'f', label: 'Format', value: cell()?.getNumberFormat() || '#,##0.00' }]); if (v) r.setNumberFormat(v.f) }),
      at('Color cells by rule (conditional formatting)', 'Data', () => run('sheet.operation.open.conditional.formatting.panel', { value: 1 })),
      at('Rules for what may be typed (data validation)', 'Data', () => run('data-validation.operation.open-validation-panel')),
      at('Sort by several columns', 'Data', () => run('sheet.command.sort-range-custom')),
      at('Split text into columns', 'Data', async () => { const v = await frame.ask('Split text into columns', [{ id: 'd', label: 'Split at', kind: 'choice', options: ['Comma', 'Semicolon', 'Tab', 'Space'] }]); const D = api.Enum.SplitDelimiterType; if (v) r.splitTextToColumns(false, { Comma: D.Comma, Semicolon: D.Semicolon, Tab: D.Tab, Space: D.Space }[v.d]) }),
      at('Remove repeated rows', 'Data', () => {
        const q = rows > 1 ? r : r.getDataRegion(), v = q.getValues(), seen = new Set<string>(), k = q.getRange(), gone: number[] = []
        v.forEach((line: unknown[], i: number) => { const s = JSON.stringify(line); if (seen.has(s)) gone.push(k.startRow + i); seen.add(s) })
        if (gone.length) w.deleteRowsByPoints(gone)
        frame.say(gone.length ? `Removed ${gone.length} repeated ${gone.length === 1 ? 'row' : 'rows'}.` : 'No repeated rows.')
      }),
      at(w.hasHiddenGridLines() ? 'Show grid lines' : 'Hide grid lines', 'View', () => w.setHiddenGridlines(!w.hasHiddenGridLines())),
      at('Zoom to 100%', 'View', () => w.zoom(1)),
      ...(plain ? [] : [
        at('New sheet', 'Sheets', () => { const n = new Set(book.getSheets().map((s) => s.getSheetName())); let i = n.size + 1; while (n.has('Sheet' + i)) i++; book.insertSheet('Sheet' + i) }),
        at('Copy this sheet', 'Sheets', () => { book.duplicateActiveSheet() }),
        at('Rename this sheet', 'Sheets', async () => { const v = await frame.ask('Rename sheet', [{ id: 'n', label: 'Name', value: w.getSheetName() }]); if (!v) return; const n = v.n.trim(); if (!n || n.length > 31 || /[\\/?*[\]:]/.test(n)) return frame.say('A sheet name has 1 to 31 letters and none of \\ / ? * [ ] :'); w.setName(n) }),
        at('Delete this sheet', 'Sheets', () => { if (book.getNumSheets() > 1) book.deleteActiveSheet(); else frame.say('A workbook needs at least one sheet.') }),
        at('Hide this sheet', 'Sheets', () => w.hideSheet()), at('Show all hidden sheets', 'Sheets', () => book.getSheets().forEach((s) => { if (s.isSheetHidden()) s.showSheet() })),
        at('Name the selected cells', 'Data', async () => { const v = await frame.ask('Name for these cells', [{ id: 'n', label: 'Name' }]); if (v?.n) book.insertDefinedName(v.n.trim(), `'${w.getSheetName().replace(/'/g, "''")}'!${ref(g).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}`) }),
      ]),
    ]
  }
  if (!cell()) sheet().getRange(0, 0).activate()
  return surface
}
