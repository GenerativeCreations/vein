/** Charts, pictures and shapes over the cells of a sheet, and the panel that changes a chart. */
import { createElement, useEffect, useRef } from 'react'
import { ICommandService, numfmt, type Injector } from '@univerjs/core'
import { IDrawingManagerService } from '@univerjs/drawing'
import { ISheetDrawingService, InsertSheetDrawingCommand, RemoveSheetDrawingCommand, SetSheetDrawingCommand } from '@univerjs/sheets-drawing'
import type { FUniver } from '@univerjs/presets'
import type { ECharts } from 'echarts/core'
import { clamp, h, icon, toBase64, type Frame, type More } from './kit'
import { AUTO, KINDS, PALETTE, fromCells, mount, option, pairs, type Cell, type Chart, type Data, type Kind, type Series } from './chart'
import { spotAt, type Extra, type Float, type Part, type Sizes } from './floats'
import { cellRef, range, ref, type Xlsx } from './xlsx'

type Book = NonNullable<ReturnType<FUniver['getActiveWorkbook']>>
type Area = { startRow: number; startColumn: number; endRow: number; endColumn: number }
const SHAPES: Record<string, Part['form']> = { 'Text box': 'box', Rectangle: 'box', 'Rounded rectangle': 'round', Ellipse: 'oval', Line: 'line' }

export function over(api: FUniver, inject: Injector, book: Book, file: Xlsx, frame: Frame, el: HTMLElement, box: HTMLElement, beside: () => void) {
  const drawings = inject.get(ISheetDrawingService), manager = inject.get(IDrawingManagerService), commands = inject.get(ICommandService)
  const seen = new Map<string, () => void>(), unit = book.getId()
  const sheetId = () => book.getActiveSheet().getSheetId()
  const all = (sheet = sheetId()): Float[] => { const o = drawings.getDrawingOrder(unit, sheet) ?? [], d = (drawings.getDrawingData(unit, sheet) ?? {}) as unknown as Record<string, Float>; return o.map((id) => d[id]).filter(Boolean) }
  const find = (id: string, sheet = sheetId()) => all(sheet).find((f) => f.drawingId === id)
  const look = (d: Data): Cell[] => {
    if (typeof d !== 'string') return d.lit.map((v) => ({ v, t: typeof v === 'number' ? String(+v.toPrecision(12)) : v ?? '' }))
    const i = d.lastIndexOf('!'), w = book.getSheetBySheetId(d.slice(0, i))
    if (!w) return []
    const g = range(d.slice(i + 1)), out: Cell[] = [], m = w.getSheet().getCellMatrix()
    g.endRow = Math.min(g.endRow, w.getMaxRows() - 1, g.startRow + 32000); g.endColumn = Math.min(g.endColumn, w.getMaxColumns() - 1)
    // As in Excel, what is hidden or filtered away is not in the chart.
    const sh = w.getSheet()
    for (let r = g.startRow; r <= g.endRow; r++) { if (!sh.getRowVisible(r)) continue; for (let c = g.startColumn; c <= g.endColumn; c++) { const v = (m.getValue(r, c)?.v ?? null) as Cell['v']; out.push({ v, t: v === null ? '' : typeof v === 'number' ? String(w.getRange(r, c).getDisplayValue()) : String(v) }) } }
    return out
  }
  const write = (p: string, v: number) => { try { return String(numfmt.format(p, v)) } catch { return String(v) } }
  /** The chart as it is drawn: a title of its own, and the number format of its first value. */
  const shown = (c: Chart): Chart => {
    let f = c.format
    const of = (v?: Data) => { if (typeof v !== 'string') return; const i = v.lastIndexOf('!'), g = range(v.slice(i + 1)); return book.getSheetBySheetId(v.slice(0, i))?.getRange(g.startRow, g.startColumn).getNumberFormat() || undefined }
    f ||= of(c.series[0]?.vals)
    return { ...c, format: f, format2: of(c.series.find((s) => s.second)?.vals), title: c.title === AUTO ? (c.series[0]?.name === undefined ? '' : look(c.series[0].name!).map((x) => x.t).join(' ')) : c.title }
  }
  const chartOf = (f: Float) => file.chart(f.data!)

  // ---- drawing them

  const View = (p: { floatDomId: string; hostFloatDomLayout$: unknown }) => {
    const at = useRef<HTMLDivElement>(null)
    useEffect(() => {
      const host = at.current!, id = p.floatDomId
      let e: ECharts | null = null, was = ''
      const draw = () => {
        const f = manager.getDrawingByParam({ unitId: unit, subUnitId: sheetId(), drawingId: id } as never) as unknown as Float | null
        if (!f?.data) return
        if (f.data.chart) {
          const o = option(shown(chartOf(f)), look, write, true), next = JSON.stringify(o)
          e ??= mount(host)
          host.style.cssText = `width:100%;height:100%;position:relative;box-sizing:border-box;background:${f.data.chart.clear ? 'none' : '#fff'};border:${f.data.chart.clear ? '0' : '1px solid #d9d9d9'}`
          if (next !== was) { was = next; e.setOption(o, { notMerge: true }) }
        } else {
          // As large as it is before any zoom, then drawn larger or smaller with the sheet.
          const t = f.transform, next = JSON.stringify([f.data, Math.round(t.width), Math.round(t.height)]), k = (host.clientWidth + 4) / Math.max(1, t.width)
          if (next !== was) { was = next; const a = file.art(f.subUnitId, id, f.data, t.width, t.height), z = h('div', { class: 'art', style: `position:absolute;left:-2px;top:-2px;width:${t.width}px;height:${t.height}px;transform-origin:0 0` }, ...(a ? [a] : (f.data.parts ?? []).map(drawPart))); host.replaceChildren(z) }
          const z = host.firstElementChild as HTMLElement | null; if (z) z.style.transform = `scale(${k})`
        }
      }
      const fit = new ResizeObserver(() => { if (e && host.clientWidth && host.clientHeight) e.resize(); else if (!e) draw() })
      fit.observe(host); seen.set(id, draw); draw()
      return () => { fit.disconnect(); if (seen.get(id) === draw) seen.delete(id); e?.dispose() }
    }, [p.floatDomId])
    return createElement('div', { ref: at, className: 'over', style: { width: '100%', height: '100%', position: 'relative' } })
  }
  const kept = api.registerComponent('vein-float', View as never)
  function drawPart(p: Part): HTMLElement {
    const pos = `position:absolute;left:${p.x * 100}%;top:${p.y * 100}%;width:${p.w * 100}%;height:${p.h * 100}%;box-sizing:border-box;`
    if (p.form === 'picture') return h('img', { src: p.src, alt: '', style: pos })
    if (p.form === 'line') {
      const s = h('div', { style: pos + 'overflow:visible' })
      s.innerHTML = `<svg width="100%" height="100%" style="overflow:visible"><line x1="0" y1="${p.flip ? '100%' : '0'}" x2="100%" y2="${p.flip ? '0' : '100%'}" stroke-width="${+(p.width ?? 1)}"/></svg>`
      s.querySelector('line')!.setAttribute('stroke', p.line ?? '#4472c4'); return s
    }
    const note = p.form === 'note'
    return h('div', { style: pos + `display:flex;flex-direction:column;justify-content:${p.middle ?? (note ? 'center' : 'flex-start')};overflow:hidden;padding:4px 7px;font-family:Calibri,Carlito,sans-serif;line-height:1.2;white-space:pre-wrap;overflow-wrap:anywhere;color:#000;background:${note ? '#f3f4f6' : p.fill ?? 'transparent'};border:${note ? '1px dashed #b9bdc6' : p.line ? `${Math.max(1, p.width ?? 1)}px solid ${p.line}` : '0'};border-radius:${p.form === 'oval' ? '50%' : p.form === 'round' ? '10px' : '0'}` },
      ...(p.lines ?? []).map((l) => h('div', { style: `font-size:${((l.size ?? 11) * 4) / 3}px;font-weight:${l.bold ? 700 : 400};font-style:${l.italic ? 'italic' : 'normal'};color:${note ? '#6b7079' : l.color ?? '#000'};text-align:${note ? 'center' : l.align ?? 'left'};min-height:1.2em` }, l.t)))
  }

  // ---- changing them

  const sizes = (sheet = sheetId()): Sizes => { const w = book.getSheetBySheetId(sheet)!.getSheet(); return { col: (i) => (w.getColVisible(i) ? w.getColumnWidth(i) : 0), row: (i) => (w.getRowVisible(i) ? w.getRowHeight(i) : 0) } }
  const placed = (left: number, top: number, width: number, height: number) => { const z = sizes(); return { transform: { left, top, width, height, angle: 0, flipX: false, flipY: false }, axisAlignSheetTransform: { from: spotAt(left, top, z), to: spotAt(left + width, top + height, z) } } }
  /** Beside the cells picked, and never over the top left corner of what is on screen. */
  const spot = (g: Area | null, w: number, hh: number) => { const z = sizes(); let x = 0, y = 0; if (g) { for (let i = 0; i <= Math.min(g.endColumn, 60); i++) x += z.col(i); for (let i = 0; i < g.startRow; i++) y += z.row(i); x += 24; y += 6 } return placed(x, y, w, hh) }
  const newId = () => 'v' + Math.random().toString(36).slice(2, 12)
  function add(f: Partial<Float>): string {
    const id = newId()
    commands.syncExecuteCommand(InsertSheetDrawingCommand.id, { unitId: unit, drawings: [{ unitId: unit, subUnitId: sheetId(), drawingId: id, drawingType: 8, anchorType: '1', componentKey: 'vein-float', allowTransform: true, ...f }] })
    pickIt(id)
    return id
  }
  function change(id: string, f: Partial<Float>) { const d = find(id); if (d) commands.syncExecuteCommand(SetSheetDrawingCommand.id, { unitId: unit, subUnitId: sheetId(), drawings: [{ ...d, ...f }] }); again() }
  const setChart = (id: string, by: Partial<Chart>) => { const f = find(id); if (f?.data?.chart) change(id, { data: { ...f.data, chart: { ...chartOf(f), ...by }, at: file.moves.length } }) }
  const pickIt = (id: string | null) => { manager.focusDrawing(id ? [{ unitId: unit, subUnitId: sheetId(), drawingId: id }] : null); chosen = id; panel(); beside() }
  let chosen: string | null = null
  const s1 = manager.focus$.subscribe((l) => { const id = l.length === 1 && l[0].subUnitId === sheetId() ? l[0].drawingId : null; if (id !== chosen) { chosen = id; panel(); beside(); frame.touch() } })

  let due = 0
  /** Draws again what shows cells that may have changed. */
  function again() { if (!due) due = window.setTimeout(() => { due = 0; for (const d of [...seen.values()]) d(); fill?.() }, 60) }

  const cells = (g: Area) => { const m = book.getActiveSheet().getSheet().getCellMatrix(); return (r: number, c: number) => (m.getValue(r, c)?.v ?? null) as string | number | null }
  const named = (a: number, b: number, c: number, d: number) => ref({ startRow: a, startColumn: b, endRow: c, endColumn: d }).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')
  function build(kind: Kind, g: Area, turned?: boolean, sheet = sheetId()): Series[] {
    const m = book.getSheetBySheetId(sheet)!.getSheet().getCellMatrix()
    return fromCells(kind, sheet, g, (r, c) => (m.getValue(r, c)?.v ?? null) as string | number | null, named, turned).series
  }
  function insertChart(kind: Kind, g0: Area | null, by: Partial<Chart> = {}): string | null {
    const w = book.getActiveSheet()
    let g = g0
    if (g && g.startRow === g.endRow && g.startColumn === g.endColumn) g = w.getRange(g.startRow, g.startColumn).getDataRegion().getRange()
    if (g) g = { ...g, startRow: Math.max(0, g.startRow || 0), startColumn: Math.max(0, g.startColumn || 0), endRow: Math.min(g.endRow ?? 1e9, w.getLastRow()), endColumn: Math.min(g.endColumn ?? 1e9, w.getLastColumn()) }
    const series = g && g.endRow >= g.startRow ? build(kind, g) : []
    if (!series.some((s) => look(s.vals).some((c) => typeof c.v === 'number'))) { frame.say('Select the cells with the numbers for the chart first.'); return null }
    const one = kind === 'pie' || kind === 'doughnut'
    return add({ ...spot(g, 480, 290), data: { chart: { kind, stack: '', title: series.length === 1 && series[0].name !== undefined ? AUTO : '', legend: series.length > 1 || one ? 'b' : '', labels: false, xTitle: '', yTitle: '', grid: true, series: one && kind === 'pie' ? series.slice(0, 1) : series.map((s) => (kind === 'line' ? { ...s, dots: false } : s)), ...by }, at: file.moves.length } })
  }
  async function insertPicture(bytes: Uint8Array, name: string, at?: { x: number; y: number }) {
    const type = { png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' }[name.split('.').pop()!.toLowerCase()] ?? 'image/jpeg', src = `data:${type};base64,${toBase64(bytes)}`, i = new Image()
    i.src = src
    try { await i.decode() } catch { frame.say('This picture could not be read.'); return null }
    let source = src, W = i.naturalWidth || 300, H = i.naturalHeight || 200
    // Excel knows no WebP.
    if (/webp|svg/.test(type)) { const c = h('canvas', { width: W, height: H }) as HTMLCanvasElement; c.getContext('2d')!.drawImage(i, 0, 0, W, H); source = c.toDataURL('image/png') }
    const k = Math.min(1, 480 / W, 480 / H), p = at ? placed(at.x, at.y, W * k, H * k) : spot(here(), W * k, H * k)
    return add({ ...p, drawingType: 0, componentKey: undefined, allowTransform: undefined, anchorType: '0', source, imageSourceType: 'BASE64' })
  }
  const here = (): Area | null => book.getActiveSheet().getActiveRange()?.getRange() ?? null
  function insertShape(name: string, text = '') {
    const form = SHAPES[name] ?? 'box', plain = name === 'Text box'
    return add({ ...spot(here(), form === 'line' ? 200 : 200, form === 'line' ? 1 : plain ? 60 : 110), data: { parts: [{ x: 0, y: 0, w: 1, h: 1, form, fill: form === 'line' ? undefined : plain ? '#ffffff' : '#4472c4', line: plain ? '#7f7f7f' : '#2f528f', width: form === 'line' ? 2 : 1, middle: plain ? 'flex-start' : 'center', ...(form !== 'line' && { lines: (text || (plain ? 'Text' : '')).split('\n').map((t) => ({ t, size: 11, color: plain ? '#000000' : '#ffffff', align: plain ? 'left' : 'center' })) }) }] } })
  }
  const remove = (id: string) => { commands.syncExecuteCommand(RemoveSheetDrawingCommand.id, { unitId: unit, drawings: [find(id)!] }); if (chosen === id) { chosen = null; panel() } }

  // ---- the panel

  const side = h('div', { class: 'sheetside', hidden: true, onkeydown: (e: Event) => e.stopPropagation() })
  el.append(side)
  let fill: (() => void) | null = null, shut = ''
  function panel(force = false) {
    const f = chosen ? find(chosen) : undefined
    if (force) shut = ''
    const yes = !!f?.data && (!!f.data.chart || f.data.parts?.length === 1) && shut !== f.drawingId && (force || el.clientWidth > 700)
    side.hidden = !yes; box.style.right = el.querySelector('.sheetside:not([hidden])') ? '252px' : '0'
    if (!yes) { fill = null; side.replaceChildren(); return }
    const id = f!.drawingId
    const inputs: (() => void)[] = []
    const row = (label: string, i: HTMLElement) => h('label', { class: 'fieldrow' }, label, i)
    const text = (label: string, get: () => string, set: (v: string) => void, more: Record<string, unknown> = {}) => { const i = h('input', { type: 'text', ...more, onchange: () => set(i.value) }) as HTMLInputElement; inputs.push(() => { if (document.activeElement !== i) i.value = get() }); return row(label, i) }
    const pick = (label: string, options: [string, string][], get: () => string, set: (v: string) => void) => { const i = h('select', { onchange: () => set(i.value) }, ...options.map(([v, n]) => new Option(n, v))) as HTMLSelectElement; inputs.push(() => { i.value = get() }); return row(label, i) }
    const tick = (label: string, get: () => boolean, set: (v: boolean) => void) => { const i = h('input', { type: 'checkbox', onchange: () => set(i.checked) }) as HTMLInputElement; inputs.push(() => { i.checked = get() }); return h('label', { class: 'tickrow' }, i, label) }
    const color = (get: () => string, set: (v: string) => void, label: string) => { const i = h('input', { type: 'color', 'aria-label': label, title: label, onchange: () => set(i.value) }) as HTMLInputElement; inputs.push(() => { i.value = get().toLowerCase() }); return i }
    const head = (t: string) => h('div', { class: 'sidehead' }, h('b', {}, t), h('button', { class: 't', title: 'Close', 'aria-label': 'Close panel', onclick: () => { shut = id; panel() } }, icon('close')))
    if (f!.data!.chart) {
      const c = () => { const q = find(id); return q?.data?.chart ? chartOf(q) : null }, C0 = c()!, set = (by: Partial<Chart>) => setChart(id, by), n = (v: string) => (v.trim() === '' || isNaN(+v) ? undefined : +v)
      const kinds = Object.entries(KINDS) as [Kind, string][], rows = h('div', {})
      const list = () => {
        const q = c()!
        rows.replaceChildren(...q.series.map((s, i) => {
          const put = (by: Partial<Series>) => set({ series: c()!.series.map((x, k) => (k === i ? { ...x, ...by } : x)) })
          const nm = s.name === undefined ? `Series${i + 1}` : typeof s.name === 'string' ? look(s.name).map((x) => x.t).join(' ') : String(s.name.lit[0] ?? '')
          const i1 = h('input', { type: 'text', value: nm, 'aria-label': 'Name of the series', onchange: () => put({ name: { lit: [i1.value] } }) }) as HTMLInputElement
          const i2 = h('input', { type: 'text', value: typeof s.vals === 'string' ? tellPlace(s.vals) : 'fixed numbers', disabled: typeof s.vals !== 'string', 'aria-label': 'Cells with the values', onchange: () => { const p = askPlace(i2.value); if (p) put({ vals: p }); else frame.say('That is not a range of cells.') } }) as HTMLInputElement
          const cl = h('input', { type: 'color', value: (s.color ?? PALETTE[i % PALETTE.length]).toLowerCase(), 'aria-label': 'Color of the series', onchange: () => put({ color: (cl as HTMLInputElement).value }) }) as HTMLInputElement
          const mixable = !['pie', 'doughnut', 'scatter', 'bubble', 'radar'].includes(q.kind), as = h('select', { 'aria-label': 'Drawn as', onchange: () => put({ kind: (as as HTMLSelectElement).value === q.kind ? undefined : ((as as HTMLSelectElement).value as Kind) }) }, ...(['column', 'line', 'area'] as Kind[]).map((k) => new Option(KINDS[k], k))) as HTMLSelectElement
          as.value = s.kind ?? q.kind
          return h('div', { class: 'series' }, h('div', { class: 'two' }, q.kind === 'pie' || q.kind === 'doughnut' ? null : cl, i1, h('button', { class: 't', title: 'Remove', 'aria-label': 'Remove the series', onclick: () => set({ series: c()!.series.filter((_, k) => k !== i) }) }, icon('close'))), i2,
            mixable && q.kind !== 'bar' ? h('div', { class: 'two' }, as, h('label', { class: 'tickrow' }, h('input', { type: 'checkbox', checked: !!s.second, onchange: (e: Event) => put({ second: (e.target as HTMLInputElement).checked || undefined }) }), 'Second axis')) : null,
            s.kind === 'line' || (!s.kind && (q.kind === 'line' || q.kind === 'scatter')) ? h('div', { class: 'two' }, ...(q.kind === 'scatter' ? [h('label', { class: 'tickrow' }, h('input', { type: 'checkbox', checked: !!s.line, onchange: (e: Event) => put({ line: (e.target as HTMLInputElement).checked }) }), 'Line')] : []), h('label', { class: 'tickrow' }, h('input', { type: 'checkbox', checked: !!s.smooth, onchange: (e: Event) => put({ smooth: (e.target as HTMLInputElement).checked || undefined }) }), 'Smooth'), h('label', { class: 'tickrow' }, h('input', { type: 'checkbox', checked: s.dots ?? q.kind === 'scatter', onchange: (e: Event) => put({ dots: (e.target as HTMLInputElement).checked }) }), 'Dots')) : null)
        }))
      }
      let drawn = ''
      inputs.push(() => { const k = JSON.stringify([c()?.kind, c()?.series]); if (k !== drawn && !rows.contains(document.activeElement?.matches('input[type=text]') ? document.activeElement : null)) { drawn = k; list() } })
      side.replaceChildren(head('Chart'),
        pick('Kind', kinds, () => c()!.kind, (v) => recast(id, v as Kind)),
        pick('Several series', [['', 'Side by side'], ['stacked', 'On top of each other'], ['percent', 'As shares of 100%']], () => c()!.stack, (v) => set({ stack: v as Chart['stack'] })),
        text('Title', () => shown(c()!).title, (v) => set({ title: v })),
        text('Cells', () => whole(c()!), (v) => { if (!recell(id, v)) frame.say('That is not a range of cells with numbers.') }, { placeholder: 'A1:D9' }),
        h('button', { class: 't wide', onclick: () => turn(id) }, 'Swap rows and columns'),
        pick('Legend', [['', 'None'], ['b', 'Below'], ['t', 'Above'], ['r', 'Right'], ['l', 'Left']], () => c()!.legend, (v) => set({ legend: v as Chart['legend'] })),
        tick('Show the values', () => c()!.labels, (v) => set({ labels: v })), tick('Grid lines', () => c()!.grid, (v) => set({ grid: v })),
        text('Title of the horizontal axis', () => c()!.xTitle, (v) => set({ xTitle: v })), text('Title of the vertical axis', () => c()!.yTitle, (v) => set({ yTitle: v })),
        h('div', { class: 'two' }, text('From', () => String(c()!.min ?? ''), (v) => set({ min: n(v) }), { placeholder: 'auto', inputmode: 'decimal' }), text('To', () => String(c()!.max ?? ''), (v) => set({ max: n(v) }), { placeholder: 'auto', inputmode: 'decimal' })),
        h('div', { class: 'sidehead' }, h('b', {}, 'Series')), rows, h('button', { class: 't wide', onclick: () => addSeries(id) }, 'Add the selected cells as a series'),
        h('button', { class: 't wide', onclick: () => remove(id) }, 'Delete the chart'))
      void C0
      fill = () => { if (!find(id)) { chosen = null; panel(); return } if (c()) inputs.forEach((q) => q()) }
    } else {
      const p = () => find(id)?.data?.parts?.[0], set = (by: Partial<Part>) => change(id, { data: { ...find(id)?.data, parts: [{ ...p()!, ...by }] } }), l0 = () => p()?.lines?.[0] ?? { t: '' }
      const words = h('textarea', { rows: '4', 'aria-label': 'Text', onchange: () => set({ lines: words.value.split('\n').map((t, i) => ({ ...(p()!.lines?.[i] ?? l0()), t })) }) }) as HTMLTextAreaElement
      inputs.push(() => { if (document.activeElement !== words) words.value = (p()?.lines ?? []).map((l) => l.t).join('\n') })
      const each = (by: object) => set({ lines: (p()!.lines ?? [{ t: '' }]).map((l) => ({ ...l, ...by })) })
      const lined = p()!.form === 'line', mine = !/-f\d+$/.test(id)
      side.replaceChildren(head(lined ? 'Line' : 'Shape'), ...(mine ? [...(lined ? [] : [row('Text', words), text('Text size', () => String(l0().size ?? 11), (v) => { if (+v > 0) each({ size: clamp(+v, 1, 400) }) }), h('div', { class: 'two' }, tick('Bold', () => !!l0().bold, (v) => each({ bold: v })), tick('Italic', () => !!l0().italic, (v) => each({ italic: v }))), pick('Align', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']], () => l0().align ?? 'left', (v) => each({ align: v })), row('Text color', color(() => l0().color ?? '#000000', (v) => each({ color: v }), 'Text color')), tick('Filled', () => !!p()?.fill, (v) => set({ fill: v ? '#ffffff' : undefined })), row('Fill', color(() => p()?.fill ?? '#ffffff', (v) => set({ fill: v }), 'Fill'))]), row('Line', color(() => p()?.line ?? '#000000', (v) => set({ line: v }), 'Line color')), text('Line width', () => String(p()?.width ?? 1), (v) => { if (+v >= 0) set({ width: +v, ...(+v === 0 && { line: undefined }) }) })] : [h('p', { class: 'faint' }, 'This came with the file. It can be moved, resized and deleted here.')]), h('button', { class: 't wide', onclick: () => remove(id) }, 'Delete'))
      fill = () => { if (!p()) { chosen = null; panel(); return } inputs.forEach((q) => q()) }
    }
    fill()
  }
  const tellPlace = (p: string) => { const i = p.lastIndexOf('!'), w = book.getSheetBySheetId(p.slice(0, i)); return (w && w.getSheetId() !== sheetId() ? w.getSheetName() + '!' : '') + p.slice(i + 1).replace(/\$/g, '') }
  const askPlace = (t: string) => { const m = /^(?:'?(.+?)'?!)?\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/i.exec(t.trim().replace(/^=/, '')); if (!m) return null; const w = m[1] ? book.getSheetByName(m[1]) : book.getActiveSheet(); return w ? `${w.getSheetId()}!$${m[2].toUpperCase()}$${m[3]}${m[4] ? `:$${m[4].toUpperCase()}$${m[5]}` : ''}` : null }
  /** The one block of cells a chart is made of, when it is one. */
  function block(c: Chart): { sheet: string; g: Area } | null {
    let g: Area | null = null, sheet = ''
    for (const s of c.series) for (const d of [s.name, s.cats, s.vals, s.size]) { if (typeof d !== 'string') continue; const i = d.lastIndexOf('!'), q = range(d.slice(i + 1)); if (sheet && sheet !== d.slice(0, i)) return null; sheet = d.slice(0, i); g = g ? { startRow: Math.min(g.startRow, q.startRow), startColumn: Math.min(g.startColumn, q.startColumn), endRow: Math.max(g.endRow, q.endRow), endColumn: Math.max(g.endColumn, q.endColumn) } : q }
    return g ? { sheet, g } : null
  }
  const whole = (c: Chart) => { const b = block(c); return b ? tellPlace(`${b.sheet}!${ref(b.g)}`) : '' }
  const across = (c: Chart) => { const v = c.series[0]?.vals; if (typeof v !== 'string') return undefined; const g = range(v.slice(v.lastIndexOf('!') + 1)); return g.startRow === g.endRow && g.startColumn !== g.endColumn }
  const styled = (n: Series[], old: Series[]) => n.map((s, i) => ({ ...s, ...(old[i]?.color && { color: old[i].color }), ...(old[i]?.dots !== undefined && { dots: old[i].dots }), ...(old[i]?.smooth && { smooth: true }) }))
  function recell(id: string, v: string): boolean {
    const p = askPlace(v), c = chartOf(find(id)!)
    if (!p) return false
    const i = p.lastIndexOf('!'), s = build(c.kind, range(p.slice(i + 1)), undefined, p.slice(0, i))
    if (!s.some((q) => look(q.vals).some((x) => typeof x.v === 'number'))) return false
    setChart(id, { series: styled(c.kind === 'pie' ? s.slice(0, 1) : s, c.series) }); return true
  }
  function turn(id: string) { const c = chartOf(find(id)!), b = block(c); if (!b) return frame.say('This chart takes its numbers from several places, so there is nothing to swap.'); setChart(id, { series: styled(build(c.kind, b.g, !across(c), b.sheet), c.series), legend: c.legend || 'b' }) }
  function recast(id: string, kind: Kind) {
    const c = chartOf(find(id)!), b = block(c)
    // Points and bubbles read their first column as numbers, so the series are made anew.
    const series = b && pairs(kind) !== pairs(c.kind) ? styled(build(kind, b.g, undefined, b.sheet), c.series) : c.series.map((s) => ({ ...s, kind: undefined, second: undefined }))
    setChart(id, { kind, series, legend: (kind === 'pie' || kind === 'doughnut') && !c.legend ? 'b' : c.legend, stack: /column|bar|area|line/.test(kind) ? c.stack : '' })
  }
  function addSeries(id: string) {
    const g = here(), c = chartOf(find(id)!)
    if (!g) return
    const s = build(c.kind, g, g.endRow > g.startRow ? false : true).filter((x) => look(x.vals).some((q) => typeof q.v === 'number'))
    if (!s.length) return frame.say('Select the cells with the numbers for the chart first.')
    setChart(id, { series: [...c.series, ...s.map((x) => ({ ...x, cats: x.cats ?? c.series[0]?.cats }))], legend: c.legend || 'b' })
  }

  const tell = (f: Float) => { const t = f.transform, a = f.axisAlignSheetTransform, r = Math.round, base = { id: f.drawingId, x: r(t.left), y: r(t.top), w: r(t.width), h: r(t.height), cell: cellRef(a.from.row, a.from.column) }; if (!f.data) return { ...base, kind: 'picture' }; if (!f.data.chart) return { ...base, kind: 'shape', text: (f.data.parts ?? []).flatMap((p) => p.lines ?? []).map((l) => l.t).join('\n') || undefined }; const c = chartOf(f), s = shown(c); return { ...base, kind: 'chart', chart: { kind: c.kind, stack: c.stack || undefined, title: s.title, cells: whole(c) || undefined, legend: c.legend || 'none', labels: c.labels, xTitle: c.xTitle || undefined, yTitle: c.yTitle || undefined, min: c.min, max: c.max, grid: c.grid, series: c.series.map((q, i) => ({ name: q.name === undefined ? `Series${i + 1}` : look(q.name).map((x) => x.t).join(' '), values: typeof q.vals === 'string' ? tellPlace(q.vals) : 'fixed', color: q.color, as: q.kind, second: q.second })) } } }
  /** An agent's change to one of them, or a new one. */
  function agent(set: Record<string, unknown>, id?: string, at: Partial<{ x: number; y: number; w: number; h: number }> = {}, cellsAt?: string) {
    const kinds = Object.keys(KINDS)
    if (set.kind !== undefined && !kinds.includes(String(set.kind))) throw new Error('kind is one of ' + kinds.join(', '))
    if (id === undefined) { const r = cellsAt ? book.getActiveSheet().getRange(cellsAt).getRange() : here(); const n = insertChart((set.kind ?? 'column') as Kind, r); if (!n) throw new Error('Those cells hold no numbers for a chart.'); id = n; delete set.kind }
    const f = find(id)
    if (!f) throw new Error('Nothing with that id is on this sheet.')
    if (at.x !== undefined || at.y !== undefined || at.w !== undefined || at.h !== undefined) change(id, placed(at.x ?? f.transform.left, at.y ?? f.transform.top, at.w ?? f.transform.width, at.h ?? f.transform.height))
    if (set.delete) { remove(id); return { deleted: id } }
    if (f.data?.parts && set.text !== undefined) change(id, { data: { ...f.data, parts: f.data.parts.map((p, i) => (i ? p : { ...p, lines: String(set.text).split('\n').map((t, k) => ({ ...(p.lines?.[k] ?? p.lines?.[0] ?? {}), t })) })) } })
    if (f.data?.chart) {
      if (set.kind) recast(id, set.kind as Kind)
      if (set.cells && !recell(id, String(set.cells))) throw new Error('cells has to be a range with numbers in it, such as A1:C9.')
      const by: Record<string, unknown> = {}
      for (const k of ['title', 'xTitle', 'yTitle', 'format'] as const) if (set[k] !== undefined) by[k] = String(set[k])
      for (const k of ['labels', 'grid'] as const) if (set[k] !== undefined) by[k] = !!set[k]
      for (const k of ['min', 'max'] as const) if (set[k] !== undefined) by[k] = set[k] === null ? undefined : Number(set[k])
      if (set.stack !== undefined) { if (!['', 'none', 'stacked', 'percent'].includes(String(set.stack))) throw new Error('stack is none, stacked or percent'); by.stack = String(set.stack).replace('none', '') }
      if (set.legend !== undefined) by.legend = ({ none: '', below: 'b', above: 't', right: 'r', left: 'l' } as Record<string, string>)[String(set.legend)] ?? set.legend
      if (Array.isArray(set.series)) { const c = chartOf(find(id)!); by.series = c.series.map((s, i) => { const q = (set.series as Record<string, unknown>[])[i] ?? {}; return { ...s, ...(q.name !== undefined && { name: { lit: [String(q.name)] } }), ...(q.color !== undefined && { color: String(q.color) }), ...(q.as !== undefined && { kind: q.as === c.kind ? undefined : (q.as as Kind) }), ...(q.second !== undefined && { second: !!q.second || undefined }), ...(q.smooth !== undefined && { smooth: !!q.smooth }), ...(q.dots !== undefined && { dots: !!q.dots }), ...(typeof q.values === 'string' && askPlace(q.values) && { vals: askPlace(q.values)! }) } }) }
      if (Object.keys(by).length) setChart(id, by as Partial<Chart>)
    }
    again()
    return tell(find(id)!)
  }
  const more = (): More[] => {
    const m = (name: string, group: string, run: () => void): More => ({ name, group, run }), id = chosen
    return [
      ...Object.entries(KINDS).map(([k, n]) => m(`Insert chart: ${n}`, 'Charts', () => insertChart(k as Kind, here()))),
      ...Object.keys(SHAPES).map((n) => m(`Insert shape: ${n}`, 'Shapes', () => insertShape(n))),
      ...(id && find(id) ? [m('Change the selected chart or shape', 'Charts', () => panel(true)), m('Bring the selected chart, picture or shape to the front', 'Charts', () => arrange('front', id)), m('Send the selected chart, picture or shape to the back', 'Charts', () => arrange('back', id)), m('Delete the selected chart, picture or shape', 'Charts', () => remove(id))] : []),
    ]
  }
  const arrange = (to: string, id: string) => void commands.executeCommand('sheet.command.set-drawing-arrange', { unitId: unit, subUnitId: sheetId(), drawingIds: [id], arrangeType: to === 'front' ? 2 : 3 })
  void cells
  return {
    /** The charts of a copied sheet show the copy's own cells. */
    copied(from: string, to: string) { const first = [...all(from)], l = all(to), same = (a: Float, b: Float) => JSON.stringify([a.transform, a.data ?? null, a.source?.length]) === JSON.stringify([b.transform, b.data ?? null, b.source?.length]), from1 = (f: Float) => { const i = first.findIndex((x) => same(x, f)); if (i < 0) return undefined; const [x] = first.splice(i, 1); return x.data?.like ?? x.drawingId }; if (from !== to && l.length) commands.syncExecuteCommand(SetSheetDrawingCommand.id, { unitId: unit, subUnitId: to, drawings: l.map((f) => ({ ...f, data: { ...f.data, like: from1(f), ...(f.data?.chart && { chart: JSON.parse(JSON.stringify(chartOf(f)).replaceAll(JSON.stringify(from + '!').slice(0, -1), JSON.stringify(to + '!').slice(0, -1))), at: file.moves.length }) } })) }) },
    again, more, agent, insertChart, insertPicture, here, list: () => all().map(tell), chosen: () => (chosen ? find(chosen) : undefined), remove: () => { if (chosen) remove(chosen) }, open: () => panel(true),
    close() { clearTimeout(due); s1.unsubscribe(); kept.dispose() },
  }
}
export type { Extra }
