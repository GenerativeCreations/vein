/** Charts: what one is, how it is drawn, and how Excel, Word and PowerPoint write it down. */
import { init, use, type ECharts } from 'echarts/core'
import { BarChart, LineChart, PieChart, RadarChart, ScatterChart } from 'echarts/charts'
import { GridComponent, LegendComponent, RadarComponent, TitleComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { NS, att, deep, kid, kids, place } from './ooxml'

use([BarChart, LineChart, PieChart, RadarChart, ScatterChart, GridComponent, LegendComponent, RadarComponent, TitleComponent, TooltipComponent, SVGRenderer])

export type Kind = 'column' | 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'scatter' | 'bubble' | 'radar'
export const KINDS: Record<Kind, string> = { column: 'Columns', bar: 'Bars', line: 'Lines', area: 'Areas', pie: 'Pie', doughnut: 'Ring', scatter: 'Points', bubble: 'Bubbles', radar: 'Radar' }
/** Where data comes from: a place such as `s0!$A$1:$A$9` (the sheet by its id), or the values themselves. */
export type Data = string | { lit: (string | number | null)[] }
export interface Series { name?: Data; cats?: Data; vals: Data; size?: Data; color?: string; kind?: Kind; second?: boolean; smooth?: boolean; dots?: boolean; line?: boolean; points?: Record<number, string> }
export interface Chart {
  kind: Kind; stack: '' | 'stacked' | 'percent'
  title: string; legend: '' | 'r' | 'b' | 't' | 'l'; labels: boolean
  xTitle: string; yTitle: string; min?: number; max?: number; format?: string; /** Only while drawing: the number format of the second axis. */ format2?: string; grid: boolean; /** No white sheet behind it. */ clear?: boolean; gap?: number; /** How dates along the bottom are written. */ days?: string; /** Only drawn, never written: the colors of the whole, of the part with the data and of the words, axes that are switched off, and how far bars lie over one another. */ back?: string; plot?: string; ink?: string; noX?: boolean; noY?: boolean; over?: number; hole?: number
  series: Series[]
}
/** A value and how its cell shows it. */
export interface Cell { v: string | number | null; t: string }
export type Look = (d: Data) => Cell[]

export const PALETTE = ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47', '#264478', '#9E480E', '#636363', '#997300']
const round = (k: Kind) => k === 'pie' || k === 'doughnut'
export const pairs = (k: Kind) => k === 'scatter' || k === 'bubble'
const num = (c?: Cell) => (typeof c?.v === 'number' ? c.v : null)

// ---- drawing

/** What the chart library is told. `format` writes a number the way a cell with that format would. */
export function option(c: Chart, look: Look, format: (p: string, v: number) => string, light: boolean, colors = PALETTE): Record<string, unknown> {
  const ink = c.ink ?? (c.back && dim(c.back) ? '#e8e8e8' : light ? '#44474d' : '#c9ccd3'), faint = c.back && dim(c.back) ? '#ffffff33' : c.back ? '#0000001f' : light ? '#e3e5e9' : '#3a3d45', text = { color: ink, fontFamily: 'Calibri, Carlito, Segoe UI, system-ui, sans-serif' }
  const f = (v: unknown, p = c.format) => (typeof v === 'number' ? (p && p !== 'General' ? format(p, v) : (+v.toPrecision(10)).toLocaleString()) : String(v ?? ''))
  const all = c.series.map((s, i) => ({ s, name: s.name === undefined ? `Series${i + 1}` : look(s.name).map((x) => x.t).join(' ') || `Series${i + 1}`, vals: look(s.vals), cats: s.cats === undefined ? [] : look(s.cats), size: s.size === undefined ? [] : look(s.size), color: s.color ?? colors[i % colors.length] }))
  const n = Math.max(0, ...all.map((s) => Math.max(s.vals.length, pairs(c.kind) ? 0 : s.cats.length))), first = all.find((s) => s.cats.length)
  const cats = Array.from({ length: n }, (_, i) => (c.days && typeof first?.cats[i]?.v === 'number' ? format(c.days, first.cats[i].v as number) : first?.cats[i]?.t) || String(i + 1))
  const side = c.legend === 'r' || c.legend === 'l', head = c.title ? 34 : 10
  const legend = c.legend ? { type: 'scroll', textStyle: text, itemWidth: 14, itemHeight: 9, orient: side ? 'vertical' : 'horizontal', ...(side ? { [c.legend === 'r' ? 'right' : 'left']: 8, top: 'middle' } : { left: 'center', [c.legend === 't' ? 'top' : 'bottom']: c.legend === 't' ? head - 4 : 4 }) } : { show: false }
  const base = { ...(c.back && { backgroundColor: c.back }), animation: false, textStyle: text, color: colors, title: c.title ? { text: c.title, left: 'center', top: 8, textStyle: { ...text, fontSize: 16, fontWeight: 'normal' } } : undefined, legend, tooltip: { confine: true, trigger: round(c.kind) || pairs(c.kind) || c.kind === 'radar' ? 'item' : 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: unknown) => f(v) } }
  const legendRoom = Math.min(150, 34 + 6.5 * Math.max(0, ...(round(c.kind) ? cats : all.map((s) => s.name)).map((s) => s.length)))
  const area = { left: c.legend === 'l' ? legendRoom : 12, right: c.legend === 'r' ? legendRoom + (all.some((s) => s.s.second) ? 20 : 0) : 16, top: head + (c.legend === 't' ? 22 : 0) + 4, bottom: c.legend === 'b' ? 30 : 10 }
  if (round(c.kind)) {
    // Rings lie inside one another, a pie shows its first row only.
    const rows = c.kind === 'pie' ? all.slice(0, 1) : all, big = 92, hole = c.kind === 'pie' ? 0 : ((c.hole ?? 60) * big) / 100, step = (big - hole) / Math.max(1, rows.length)
    return { ...base, series: rows.map((s, k) => ({ type: 'pie', name: s.name, ...area, center: ['50%', '50%'], radius: [`${hole + step * k}%`, `${hole + step * (k + 1)}%`], itemStyle: { borderColor: light ? '#fff' : '#22242a', borderWidth: 1 }, label: c.labels ? { show: true, position: 'inside', formatter: (p: { value: number }) => f(p.value), color: '#fff' } : { show: false }, data: s.vals.map((v, i) => ({ name: cats[i], value: Math.max(0, num(v) ?? 0), itemStyle: { color: s.s.points?.[i] ?? colors[i % colors.length] } })) })) }
  }
  if (c.kind === 'radar') {
    const top = Math.max(...all.flatMap((s) => s.vals.map((v) => num(v) ?? 0)), 0)
    return { ...base, radar: { clockwise: true, indicator: cats.map((name) => ({ name, max: c.max ?? nice(top), min: c.min ?? 0 })), radius: '56%', center: ['50%', '55%'], axisName: text, splitArea: { show: false }, splitLine: { lineStyle: { color: faint } }, axisLine: { lineStyle: { color: faint } } }, series: [{ type: 'radar', data: all.map((s) => ({ name: s.name, value: s.vals.map((v) => num(v) ?? 0), lineStyle: { color: s.color }, itemStyle: { color: s.color }, symbolSize: 4 })) }] }
  }
  const flat = c.kind === 'bar', two = all.some((s) => s.s.second), pct = c.stack === 'percent'
  const sums = pct ? cats.map((_, i) => all.reduce((a, s) => a + Math.abs(num(s.vals[i]) ?? 0), 0) || 1) : []
  const tick = { ...text, hideOverlap: true }
  const names = { type: 'category', data: cats, name: flat ? c.yTitle : c.xTitle, nameLocation: 'middle', nameTextStyle: text, inverse: false, boundaryGap: !(c.kind === 'area' && all.every((s) => (s.s.kind ?? 'area') === 'area')), axisLine: { onZero: true, lineStyle: { color: ink, opacity: 0.4 } }, axisTick: { show: false }, axisLabel: tick }
  const values = (sec: boolean) => ({ type: 'value', name: sec ? '' : flat ? c.xTitle : c.yTitle, nameLocation: 'middle', nameTextStyle: text, scale: true, min: sec ? undefined : c.min ?? (pct ? undefined : (v: { min: number; max: number }) => floor(v.min, v.max)), max: sec ? undefined : c.max ?? (pct ? 1 : (v: { min: number; max: number }) => roomy(v.min, v.max)), axisLabel: { ...tick, formatter: (v: number) => (pct ? Math.round(v * 100) + '%' : f(v, sec ? c.format2 : c.format)) }, splitLine: { show: c.grid && !sec, lineStyle: { color: faint } } })
  if (pairs(c.kind)) {
    const big = Math.max(...all.flatMap((s) => s.size.map((v) => num(v) ?? 0)), 1e-9)
    return { ...base, grid: { ...area, outerBoundsMode: 'same', outerBoundsContain: 'all' }, xAxis: { ...values(false), name: c.xTitle, min: undefined, max: undefined, axisLabel: { ...tick, formatter: (v: number) => (+v.toPrecision(10)).toLocaleString() } }, yAxis: values(false), series: all.map((s) => ({ name: s.name, type: s.s.line ? 'line' : 'scatter', smooth: !!s.s.smooth, showSymbol: s.s.dots !== false, connectNulls: false, symbol: 'circle', symbolSize: c.kind === 'bubble' ? (_: unknown, p: { dataIndex: number }) => 6 + 44 * Math.sqrt(Math.max(0, num(s.size[p.dataIndex]) ?? 0) / big) : 7, itemStyle: { color: s.color, opacity: c.kind === 'bubble' ? 0.7 : 1 }, lineStyle: { color: s.color, width: 2.2 }, label: { show: c.labels, position: 'top', color: ink, formatter: (p: { value: number[] }) => f(p.value[1]) }, data: s.vals.map((v, i) => [num(s.cats[i]) ?? i + 1, num(v)]) })) }
  }
  const series = all.map((s, at) => {
    const k = s.s.kind ?? c.kind, bars = k === 'column' || k === 'bar'
    return {
      name: s.name, z: (bars ? 2 : k === 'area' ? 1 : 300) + at, type: bars ? 'bar' : 'line', tooltip: { valueFormatter: (v: unknown) => (pct && typeof v === 'number' ? (v * 100).toFixed(1) + '%' : f(v, s.s.second ? c.format2 : c.format)) }, [flat ? 'xAxisIndex' : 'yAxisIndex']: s.s.second ? 1 : 0, smooth: !!s.s.smooth, showSymbol: s.s.dots ?? false, symbol: 'circle', symbolSize: 6, ...(c.stack && { stack: (s.s.second ? 'b' : 'a') + (bars ? 'bar' : k) }), ...(bars && { barGap: `${-(c.over ?? 0)}%`, barCategoryGap: `${Math.round(100 - 100 / (1 + (c.gap ?? 150) / 100 / ((m) => m - ((m - 1) * (c.over ?? 0)) / 100)(Math.max(1, c.stack ? 1 : all.filter((q) => /column|bar/.test(q.s.kind ?? c.kind)).length))))}%` }),
      ...(k === 'area' && { areaStyle: { opacity: c.stack ? 0.85 : 0.6, color: s.color } }), itemStyle: { color: s.color }, lineStyle: { color: s.color, width: 2.2 },
      label: { show: c.labels, position: bars ? (c.stack ? 'inside' : flat ? 'right' : 'top') : 'top', color: c.stack && bars ? '#fff' : ink, formatter: (p: { dataIndex: number }) => f(num(s.vals[p.dataIndex])) },
      data: Array.from({ length: n }, (_, i) => { const v = num(s.vals[i]); return { value: v === null ? '-' : pct ? v / sums[i] : v, ...(s.s.points?.[i] && { itemStyle: { color: s.s.points[i] } }) } }),
    }
  })
  // The first of the bars side by side is the lowest one.
  const order = flat && !c.stack ? [...series].reverse() : series
  const V = two ? [values(false), values(true)] : values(false)
  return { ...base, ...(pct && { tooltip: { ...base.tooltip, valueFormatter: (v: number) => (v * 100).toFixed(1) + '%' } }), grid: { ...area, outerBoundsMode: 'same', outerBoundsContain: 'all', ...(c.plot && { show: true, backgroundColor: c.plot, borderWidth: 0 }) }, xAxis: hush(flat ? V : names, flat ? c.noY : c.noX), yAxis: hush(flat ? names : V, flat ? c.noX : c.noY), series: order, ...(c.legend && { legend: { ...legend, data: all.map((s) => s.name) } }) }
}
const dim = (c: string) => { const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return v[0] * 0.3 + v[1] * 0.59 + v[2] * 0.11 < 110 }
const hush = <T,>(a: T, off?: boolean): T => (!off ? a : Array.isArray(a) ? (a.map((x) => hush(x, true)) as T) : { ...a, axisLabel: { show: false }, axisLine: { show: false }, axisTick: { show: false } })
/** Where the numbers beside a chart end: a step further when the highest would touch the top. */
/** Numbers close together and far from nothing get an axis that starts near them, as in Excel. */
const near = (lo: number, hi: number) => lo > 0 && hi > lo && (hi - lo) / hi < 1 / 6
const floor = (lo: number, hi: number) => { if (!near(lo, hi)) return Math.min(0, lo) === 0 ? 0 : (undefined as unknown as number); const b = lo - (hi - lo) / 2, p = 10 ** Math.floor(Math.log10((hi - b) / 5)), step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => (hi - b) / x <= 5.5)!; return +(Math.floor(b / step + 1e-9) * step).toPrecision(12) }
const roomy = (lo: number, hi: number) => { if (!(hi > 0)) return undefined as unknown as number; const from = near(lo, hi) ? floor(lo, hi) : Math.min(0, lo), p = 10 ** Math.floor(Math.log10((hi - from) / 5)), step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => (hi - from) / x <= 5.5)!; return +(Math.ceil((hi + (hi - from) * 0.05) / step - 1e-9) * step).toPrecision(12) }
const nice = (v: number) => { const p = 10 ** Math.floor(Math.log10(v || 1)); return Math.ceil(v / p / 0.5) * 0.5 * p }
export function mount(host: HTMLElement): ECharts { return init(host, null, { renderer: 'svg' }) }

// ---- from the selected cells

/** Makes the series of a chart out of a block of cells, with names from its first row and column when they are words. */
export function fromCells(kind: Kind, sheet: string, g: { startRow: number; startColumn: number; endRow: number; endColumn: number }, at: (r: number, c: number) => string | number | null, place1: (r1: number, c1: number, r2: number, c2: number) => string, turned?: boolean): { series: Series[]; turned: boolean } {
  const word = (r: number, c: number) => typeof at(r, c) === 'string' && at(r, c) !== '', none = (r: number, c: number) => at(r, c) === null || at(r, c) === ''
  let { startRow: r1, startColumn: c1, endRow: r2, endColumn: c2 } = g
  let top = r2 > r1 && Array.from({ length: c2 - c1 + 1 }, (_, i) => c1 + i).slice(c2 > c1 ? 1 : 0).every((c) => word(r1, c)), left = c2 > c1 && Array.from({ length: r2 - r1 + 1 }, (_, i) => r1 + i).slice(top || word(r1, c1) || none(r1, c1) ? 1 : 0).every((r) => word(r, c1) || none(r, c1))
  // Numbers such as years above an empty corner are names too.
  if (none(r1, c1) && r2 > r1 && c2 > c1) { top = true; left = true }
  if (pairs(kind) && c2 > c1) left = true
  const rs = r2 - r1 + (top ? 0 : 1), cs = c2 - c1 + (left ? 0 : 1), rows = turned ?? (cs > rs && !pairs(kind))
  const P = (a: number, b: number, c: number, d: number) => `${sheet}!${place1(a, b, c, d)}`, series: Series[] = [], r0 = r1 + (top ? 1 : 0), c0 = c1 + (left ? 1 : 0)
  if (rows) for (let r = r0; r <= r2; r++) series.push({ ...(left && { name: P(r, c1, r, c1) }), ...(top && { cats: P(r1, c0, r1, c2) }), vals: P(r, c0, r, c2) })
  else for (let c = c0; c <= c2; c += kind === 'bubble' ? 2 : 1) series.push({ ...(top && { name: P(r1, c, r1, c) }), ...(left && { cats: P(r0, c1, r2, c1) }), vals: P(r0, c, r2, c), ...(kind === 'bubble' && c < c2 && { size: P(r0, c + 1, r2, c + 1) }) })
  return { series: series.slice(0, 255), turned: rows }
}

// ---- the file

const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
const GROUPS: Record<string, Kind> = { barChart: 'column', bar3DChart: 'column', lineChart: 'line', line3DChart: 'line', stockChart: 'line', areaChart: 'area', area3DChart: 'area', surfaceChart: 'area', surface3DChart: 'area', pieChart: 'pie', pie3DChart: 'pie', ofPieChart: 'pie', doughnutChart: 'doughnut', scatterChart: 'scatter', bubbleChart: 'bubble', radarChart: 'radar' }
const val = (e: Element | null | undefined, n: string) => { const k = kid(e, n); return k ? att(k, 'val') ?? '1' : null }
const on = (e: Element | null | undefined, n: string) => { const v = val(e, n); return v !== null && v !== '0' && v !== 'false' }
const wordsIn = (e: Element | null) => (e ? kids(kid(kid(e, 'tx'), 'rich')).filter((p) => p.localName === 'p').map((p) => deep(p, 't').map((t) => t.textContent).join('')).join('\n') || deep(kid(e, 'tx'), 'v').map((t) => t.textContent).join(' ') : '')

/** `place0` turns a formula of the file into a place, or nothing when it points outside this file. */
export function read(root: Element, place0: (f: string) => string | null, color: (e: Element | null) => string | null): Chart {
  const ch = kid(root, 'chart'), plot = kid(ch, 'plotArea'), groups = kids(plot).filter((e) => GROUPS[e.localName]), axes = kids(plot).filter((e) => /Ax$/.test(e.localName))
  const kindOf = (g: Element): Kind => (g.localName.startsWith('bar') && val(g, 'barDir') === 'bar' ? 'bar' : GROUPS[g.localName]), main = groups[0], kind = main ? kindOf(main) : 'column'
  const data = (e: Element | null): Data | undefined => {
    if (!e) return
    const r = kids(e)[0], f = kid(r, 'f')?.textContent, p = f ? place0(f) : null
    if (p) return p
    const c = f ? kids(r)[1] : r, pt = deep(c, 'pt'), lit: (string | number | null)[] = Array(Math.min(20000, +(val(c, 'ptCount') ?? pt.length))).fill(null)
    if (r?.localName === 'v') return { lit: [r.textContent] }
    for (const q of pt) { const v = kid(q, 'v')?.textContent ?? '', i = +(att(q, 'idx') ?? 0); if (i < lit.length) lit[i] = /^num/.test(c.localName) ? +v : v }
    return { lit }
  }
  const grouping = val(main, 'grouping'), firstVal = axes.find((a) => a.localName === 'valAx' && kids(main).some((k) => k.localName === 'axId' && att(k, 'val') === val(a, 'axId'))), catAx = axes.find((a) => a !== firstVal && kids(main).some((k) => k.localName === 'axId' && att(k, 'val') === val(a, 'axId')))
  const series: (Series & { at: number })[] = []
  const secondVal = axes.filter((a) => a.localName === 'valAx' && a !== firstVal && !pairs(kind)).map((a) => val(a, 'axId'))
  for (const g of groups) for (const s of kids(g).filter((e) => e.localName === 'ser')) {
    const sp = kid(s, 'spPr'), k = kindOf(g), ln = kid(sp, 'ln'), fill = color(kids(kid(sp, 'solidFill'))[0]) ?? color(kids(deep(kid(sp, 'gradFill'), 'gs')[0])[0] ?? null) ?? color(kids(kid(kid(sp, 'pattFill'), 'fgClr'))[0] ?? null), lc = color(kids(kid(ln, 'solidFill'))[0]), points: Record<number, string> = {}
    for (const p of kids(s).filter((e) => e.localName === 'dPt')) { const c = color(kids(kid(kid(p, 'spPr'), 'solidFill'))[0]); if (c) points[+(val(p, 'idx') ?? 0)] = c }
    const tone = k === 'line' || k === 'scatter' || k === 'radar' ? lc ?? color(kids(kid(kid(kid(s, 'marker'), 'spPr'), 'solidFill'))[0]) ?? fill : fill ?? lc
    series.push({ at: +(val(s, 'order') ?? 0), ...(kid(s, 'tx') && { name: data(kid(s, 'tx')) }), ...((kid(s, 'cat') ?? kid(s, 'xVal')) && { cats: data(kid(s, 'cat') ?? kid(s, 'xVal')) }), vals: data(kid(s, 'val') ?? kid(s, 'yVal')) ?? { lit: [] }, ...(kid(s, 'bubbleSize') && { size: data(kid(s, 'bubbleSize')) }), ...(tone && { color: tone }), ...(k !== kind && { kind: k }), ...(kids(g).some((a) => a.localName === 'axId' && secondVal.includes(att(a, 'val'))) && { second: true }), ...(on(s, 'smooth') && { smooth: true }), ...((k === 'line' || k === 'scatter') && { dots: val(kid(s, 'marker'), 'symbol') !== 'none' && (k === 'scatter' || !!kid(s, 'marker') || on(g, 'marker')) }), ...(k === 'scatter' && { line: !kid(ln, 'noFill') && val(g, 'scatterStyle') !== 'marker' && !!(ln || /line|smooth/i.test(val(g, 'scatterStyle') ?? '')) }), ...(Object.keys(points).length && { points }) })
  }
  series.sort((a, b) => a.at - b.at)
  const t = kid(ch, 'title'), auto = !t && series.length === 1 && val(ch, 'autoTitleDeleted') !== '1', scale = kid(firstVal, 'scaling'), n = (e: Element | null | undefined, k: string) => { const v = val(e, k); return v === null || isNaN(+v) ? undefined : +v }
  const horizontal = kind === 'bar', lb = kid(main, 'dLbls') ?? kid(kids(main).find((e) => e.localName === 'ser'), 'dLbls'), nf = kid(firstVal, 'numFmt')
  // Dates along the bottom are kept as numbers, with the way to write them beside.
  const ds = catAx && /[ymd]/i.test(att(kid(catAx, 'numFmt'), 'formatCode') ?? '') && att(kid(catAx, 'numFmt'), 'sourceLinked') !== '1' ? att(kid(catAx, 'numFmt'), 'formatCode')! : deep(main, 'cat').flatMap((q) => deep(q, 'formatCode')).map((q) => q.textContent ?? '').find((q) => /[ymd]/i.test(q) && !/General/i.test(q))
  const paint = (sp: Element | null) => (kid(sp, 'noFill') ? null : color(kids(kid(sp, 'solidFill'))[0] ?? null) ?? color(kids(deep(kid(sp, 'gradFill'), 'gs')[0])[0] ?? null)), back = paint(kid(root, 'spPr')), inside = paint(kid(plot, 'spPr')), words = color(kids(kid(deep(kid(root, 'txPr'), 'defRPr')[0] ?? null, 'solidFill'))[0] ?? null)
  const own = t ? wordsIn(t) : '', nameOf = series[0]?.name
  return {
    kind, stack: grouping === 'percentStacked' ? 'percent' : grouping === 'stacked' ? 'stacked' : '',
    title: own || (t && series.length > 1 ? 'Chart Title' : (t || auto) && nameOf !== undefined ? '\u0001' : ''), legend: kid(ch, 'legend') ? (({ r: 'r', l: 'l', t: 't', b: 'b', tr: 'r' } as const)[(val(kid(ch, 'legend'), 'legendPos') ?? 'r') as 'r'] ?? 'r') : '', labels: on(lb, 'showVal') || on(lb, 'showPercent'),
    xTitle: wordsIn(kid(horizontal ? firstVal : catAx, 'title')), yTitle: wordsIn(kid(horizontal ? catAx : firstVal, 'title')), min: n(scale, 'min'), max: n(scale, 'max'), format: nf && att(nf, 'sourceLinked') !== '1' ? att(nf, 'formatCode') ?? undefined : undefined,
    grid: !!kid(firstVal, 'majorGridlines'), ...(kid(kid(root, 'spPr'), 'noFill') && { clear: true }), ...(ds && { days: ds }), ...(back && !/^#f{6}$/i.test(back) && { back }), ...(inside && inside !== back && { plot: inside }), ...(words && { ink: words }), ...(on(catAx, 'delete') && { noX: true }), ...(on(firstVal, 'delete') && { noY: true }), ...(n(main, 'overlap') && !/tacked/.test(grouping ?? '') && { over: n(main, 'overlap') }), gap: n(main, 'gapWidth'), hole: n(main, 'holeSize'), series: series.map(({ at: _, ...s }) => s),
  }
}
/** A title that is the name of the only series. */
export const AUTO = '\u0001'

const PLOT = 'layout barChart bar3DChart lineChart areaChart pieChart doughnutChart scatterChart bubbleChart radarChart valAx catAx dateAx serAx dTable spPr extLst'.split(' ')
const SER = 'idx order tx spPr invertIfNegative marker explosion dPt dLbls trendline errBars cat val xVal yVal bubbleSize bubble3D smooth shape extLst'.split(' ')
const AXIS = 'axId scaling delete axPos majorGridlines minorGridlines title numFmt majorTickMark minorTickMark tickLblPos spPr txPr crossAx crosses crossesAt crossBetween auto lblAlgn lblOffset noMultiLvlLbl majorUnit minorUnit dispUnits extLst'.split(' ')
const CHART = 'title autoTitleDeleted pivotFmts view3D floor sideWall backWall plotArea legend plotVisOnly dispBlanksAs extLst'.split(' ')
const GROUP = 'barDir grouping scatterStyle radarStyle varyColors ser dLbls gapWidth gapDepth overlap serLines dropLines hiLowLines upDownBars marker smooth firstSliceAng holeSize bubbleScale showNegBubbles sizeRepresents axId extLst'.split(' ')
const SCALE = 'logBase orientation max min'.split(' ')

/**
 * Writes `now` into a chart part. What the model knows nothing about (error bars, fonts, effects) stays, unless the
 * kind of chart itself changed. `was` is what `read` said about the same part, or nothing for a new chart.
 */
export function write(doc: XMLDocument, was: Chart | null, now: Chart, formula: (place: string) => string, look: Look) {
  const root = doc.documentElement
  const el = (n: string, v?: string | number | null, ...k: (Element | null | undefined | false)[]) => { const e = doc.createElementNS(C, 'c:' + n); if (v !== undefined && v !== null) e.setAttribute('val', String(v)); for (const x of k) if (x) e.append(x); return e }
  const dml = (n: string, a: Record<string, string | number> = {}, ...k: Element[]) => { const e = doc.createElementNS(NS.a, 'a:' + n); for (const [x, y] of Object.entries(a)) e.setAttribute(x, String(y)); e.append(...k); return e }
  const text = (n: string, s: string) => { const e = el(n); e.textContent = s; return e }
  const diff = (k: keyof Chart) => !was || JSON.stringify(was[k]) !== JSON.stringify(now[k])
  const solid = (c: string) => dml('solidFill', {}, dml('srgbClr', { val: c.replace('#', '').toUpperCase() }))
  const titled = (s: string, size: number) => el('title', null, el('tx', null, el('rich', null, dml('bodyPr'), dml('lstStyle'), ...s.split('\n').map((l) => { const t = dml('t'); t.textContent = l; return dml('p', {}, dml('pPr', {}, dml('defRPr', { sz: size, b: 0 })), dml('r', {}, dml('rPr', { lang: 'en-US', sz: size, b: 0 }), t)) }))), el('overlay', 0))
  let ch = kid(root, 'chart')
  if (!ch) { ch = el('chart'); root.append(ch) }
  const set = (parent: Element, name: string, e: Element | null, order: string[]) => { if (e) place(parent, e, order); else kid(parent, name)?.remove() }
  /** A place with the values it has now, which is what other programs show before they work anything out. */
  const ref = (d: Data, numbers: boolean) => {
    const cells = look(d), all = el(numbers ? (typeof d === 'string' ? 'numCache' : 'numLit') : typeof d === 'string' ? 'strCache' : 'strLit')
    if (numbers) all.append(text('formatCode', 'General'))
    all.append(el('ptCount', cells.length))
    cells.slice(0, 32000).forEach((c, i) => { const v = numbers ? num(c) : c.t; if (v === null || v === '') return; const p = el('pt', null, text('v', String(v))); p.setAttribute('idx', String(i)); all.append(p) })
    return typeof d === 'string' ? el(numbers ? 'numRef' : 'strRef', null, text('f', formula(d)), all) : all
  }
  const looks = (s: Series, k: Kind, sp: Element | null, i: number) => {
    const c = s.color ?? PALETTE[i % PALETTE.length], line = k === 'line' || k === 'scatter' || k === 'radar'
    const e = sp ?? el('spPr')
    if (line) { let ln = kid(e, 'ln'); if (!ln) { ln = dml('ln', { w: 28575, cap: 'rnd' }); e.append(ln) } kid(ln, 'solidFill')?.remove(); kid(ln, 'noFill')?.remove(); ln.prepend(k === 'scatter' && !s.line ? dml('noFill') : solid(c)) } else { for (const n of ['solidFill', 'gradFill', 'pattFill', 'noFill']) kid(e, n)?.remove(); e.prepend(solid(c)) }
    return e
  }
  const fillSer = (e: Element, s: Series, i: number, k: Kind, old?: Series) => {
    const d = (n: keyof Series) => !old || JSON.stringify(old[n]) !== JSON.stringify(s[n]), xy = pairs(k)
    if (d('name')) set(e, 'tx', s.name === undefined ? null : typeof s.name === 'string' ? el('tx', null, ref(s.name, false)) : el('tx', null, text('v', String(s.name.lit[0] ?? ''))), SER)
    if (d('color') || (k === 'scatter' && d('line'))) { if (s.color || k === 'scatter') place(e, looks(s, k, kid(e, 'spPr'), i), SER); else kid(e, 'spPr')?.remove(); if (kid(e, 'marker') && kid(kid(e, 'marker'), 'spPr')) kid(kid(e, 'marker'), 'spPr')!.replaceWith(el('spPr', null, solid(s.color ?? PALETTE[i % PALETTE.length]))) }
    if ((k === 'line' || k === 'scatter') && d('dots')) set(e, 'marker', s.dots === false || (k === 'line' && !s.dots) ? el('marker', null, el('symbol', 'none')) : el('marker', null, el('symbol', 'circle'), el('size', 6), el('spPr', null, solid(s.color ?? PALETTE[i % PALETTE.length]))), SER)
    if (round(k) && d('points')) { kids(e).filter((x) => x.localName === 'dPt').forEach((x) => x.remove()); const next = kids(e).find((x) => SER.indexOf(x.localName) > SER.indexOf('dPt')) ?? null; for (const [n, c] of Object.entries(s.points ?? {})) e.insertBefore(el('dPt', null, el('idx', n), el('bubble3D', 0), el('spPr', null, solid(c))), next) }
    if (d('cats')) set(e, xy ? 'xVal' : 'cat', s.cats === undefined ? null : el(xy ? 'xVal' : 'cat', null, ref(s.cats, xy && look(s.cats).every((c) => num(c) !== null || c.t === ''))), SER)
    if (d('vals')) set(e, xy ? 'yVal' : 'val', el(xy ? 'yVal' : 'val', null, ref(s.vals, true)), SER)
    if (k === 'bubble' && d('size')) { set(e, 'bubbleSize', s.size === undefined ? null : el('bubbleSize', null, ref(s.size, true)), SER); if (!kid(e, 'bubble3D')) place(e, el('bubble3D', 0), SER) }
    if ((k === 'line' || k === 'scatter') && d('smooth')) set(e, 'smooth', el('smooth', s.smooth ? 1 : 0), SER)
    return e
  }
  let plot = kid(ch, 'plotArea')
  const shape = (c: Chart) => JSON.stringify([c.kind, c.stack, c.series.map((s) => [s.kind ?? c.kind, !!s.second])])
  const rebuild = !was || !plot || shape(was) !== shape(now)
  if (rebuild) {
    const old = plot, kept = new Map<string, Element>()
    // Fonts and lines of the old axes and series go into the new ones.
    for (const a of kids(old)) if (/Ax$/.test(a.localName)) kept.set((a.localName === 'valAx' ? 'v' : 'c') + (kept.has(a.localName === 'valAx' ? 'v' : 'c') ? '2' : ''), a)
    plot = el('plotArea', null, el('layout'))
    const groups = new Map<string, { k: Kind; second: boolean; list: [Series, number][] }>()
    now.series.forEach((s, i) => { const k = s.kind ?? now.kind, key = k + !!s.second; if (!groups.has(key)) groups.set(key, { k, second: !!s.second, list: [] }); groups.get(key)!.list.push([s, i]) })
    if (!groups.size) groups.set('', { k: now.kind, second: false, list: [] })
    let second = false
    for (const { k, second: sec, list } of groups.values()) {
      const tag = { column: 'barChart', bar: 'barChart', line: 'lineChart', area: 'areaChart', pie: 'pieChart', doughnut: 'doughnutChart', scatter: 'scatterChart', bubble: 'bubbleChart', radar: 'radarChart' }[k], g = el(tag), bars = tag === 'barChart'
      second ||= sec
      if (bars) g.append(el('barDir', k === 'bar' ? 'bar' : 'col'))
      if (bars || k === 'line' || k === 'area') g.append(el('grouping', now.stack === 'percent' ? 'percentStacked' : now.stack ? 'stacked' : bars ? 'clustered' : 'standard'))
      if (k === 'scatter') g.append(el('scatterStyle', 'lineMarker'))
      if (k === 'radar') g.append(el('radarStyle', 'marker'))
      g.append(el('varyColors', round(k) ? 1 : 0))
      for (const [s, i] of list) g.append(fillSer(el('ser', null, el('idx', i), el('order', i), ...(bars ? [el('invertIfNegative', 0)] : [])), s, i, k))
      if (bars) { g.append(el('gapWidth', now.gap ?? 150)); if (now.stack) g.append(el('overlap', 100)) }
      if (k === 'line') g.append(el('marker', 1))
      if (round(k)) g.append(el('firstSliceAng', 0))
      if (k === 'doughnut') g.append(el('holeSize', now.hole ?? 60))
      if (k === 'bubble') g.append(el('bubbleScale', 100))
      if (!round(k)) g.append(el('axId', sec ? 50003 : 50001), el('axId', sec ? 50004 : 50002))
      plot.append(g)
    }
    if (!round(now.kind)) for (const sec of second ? [false, true] : [false]) {
      const flat = now.kind === 'bar', xy = pairs(now.kind), a = sec ? 50003 : 50001, b = sec ? 50004 : 50002
      const axis = (n: string, id: number, other: number, pos: string, kill = false) => el(n, null, el('axId', id), el('scaling', null, el('orientation', 'minMax')), el('delete', kill ? 1 : 0), el('axPos', pos), ...((t) => (t ? [t] : []))(null as Element | null), el('majorTickMark', 'none'), el('minorTickMark', 'none'), el('tickLblPos', 'nextTo'), el('crossAx', other), el('crosses', sec && n === 'valAx' && id === b ? 'max' : 'autoZero'))
      const x = axis(xy ? 'valAx' : 'catAx', a, b, flat ? 'l' : 'b', sec), y = axis('valAx', b, a, flat ? (sec ? 't' : 'b') : sec ? 'r' : 'l')
      if (xy) x.append(el('crossBetween', 'midCat')); else x.append(el('auto', 1), el('lblAlgn', 'ctr'), el('lblOffset', 100), el('noMultiLvlLbl', 0))
      y.append(el('crossBetween', now.kind === 'area' ? 'midCat' : 'between'))
      for (const [e, k] of [[x, 'c'], [y, 'v']] as const) { const o = kept.get(k + (sec ? '2' : '')); for (const n of ['numFmt', 'spPr', 'txPr']) { const p = kid(o, n); if (p) place(e, p.cloneNode(true) as Element, AXIS) } }
      plot.append(x, y)
    }
    if (kid(old, 'spPr')) plot.append(kid(old, 'spPr')!.cloneNode(true))
    set(ch, 'plotArea', plot, CHART)
    for (const n of ['view3D', 'floor', 'sideWall', 'backWall']) kid(ch, n)?.remove()
  } else {
    const list = kids(plot).flatMap((g) => kids(g).filter((s) => s.localName === 'ser').map((s) => ({ s, g }))).sort((a, b) => +(val(a.s, 'order') ?? 0) - +(val(b.s, 'order') ?? 0))
    now.series.forEach((s, i) => fillSer(list[i].s, s, i, s.kind ?? now.kind, was!.series[i]))
  }
  const axes = kids(plot).filter((e) => /Ax$/.test(e.localName)), groups = kids(plot).filter((e) => GROUPS[e.localName]), uses = (a: Element) => kids(groups[0]).some((k) => k.localName === 'axId' && att(k, 'val') === val(a, 'axId'))
  const Y = pairs(now.kind) ? axes.filter((a) => a.localName === 'valAx' && uses(a)).at(-1) : axes.find((a) => a.localName === 'valAx' && uses(a)), X = axes.find((a) => a !== Y && uses(a)), flat = now.kind === 'bar'
  if (diff('title') || !was) {
    if (now.title === AUTO) { if (!kid(ch, 'title')) kid(ch, 'autoTitleDeleted')?.setAttribute('val', '0') }
    else { set(ch, 'title', now.title ? titled(now.title, 1400) : null, CHART); place(ch, el('autoTitleDeleted', now.title ? 0 : 1), CHART) }
  }
  if (diff('legend')) { const had = kid(ch, 'legend'); if (!now.legend) had?.remove(); else if (had && kid(had, 'legendPos')) { kid(had, 'legendPos')!.setAttribute('val', now.legend); kid(had, 'layout')?.remove() } else set(ch, 'legend', el('legend', null, el('legendPos', now.legend), el('overlay', 0)), CHART) }
  if (rebuild || diff('labels')) for (const g of groups) {
    if (!rebuild) kids(g).filter((s) => s.localName === 'ser').forEach((s) => kid(s, 'dLbls')?.remove())
    set(g, 'dLbls', now.labels ? el('dLbls', null, el('showLegendKey', 0), el('showVal', 1), el('showCatName', 0), el('showSerName', 0), el('showPercent', 0), el('showBubbleSize', 0)) : null, GROUP)
  }
  if (X && (rebuild || diff('xTitle') || diff('yTitle'))) set(X, 'title', (flat ? now.yTitle : now.xTitle) ? titled(flat ? now.yTitle : now.xTitle, 1000) : null, AXIS)
  if (Y) {
    if (rebuild || diff('xTitle') || diff('yTitle')) set(Y, 'title', (flat ? now.xTitle : now.yTitle) ? titled(flat ? now.xTitle : now.yTitle, 1000) : null, AXIS)
    const sc = kid(Y, 'scaling')!
    if (rebuild || diff('min')) set(sc, 'min', now.min === undefined ? null : el('min', now.min), SCALE)
    if (rebuild || diff('max')) set(sc, 'max', now.max === undefined ? null : el('max', now.max), SCALE)
    if (rebuild || diff('grid')) { if (!now.grid) kid(Y, 'majorGridlines')?.remove(); else if (!kid(Y, 'majorGridlines')) place(Y, el('majorGridlines', null, el('spPr', null, dml('ln', { w: 9525 }, solid('#D9D9D9')))), AXIS) }
    if (diff('format') && now.format) { const e = el('numFmt'); e.setAttribute('formatCode', now.format); e.setAttribute('sourceLinked', '0'); place(Y, e, AXIS) } else if (diff('format')) kid(Y, 'numFmt')?.remove()
  }
  if (!rebuild && diff('gap')) for (const g of groups) if (g.localName === 'barChart') place(g, el('gapWidth', now.gap ?? 150), GROUP)
  if (!rebuild && diff('hole')) for (const g of groups) if (g.localName === 'doughnutChart') place(g, el('holeSize', now.hole ?? 60), GROUP)
  if (!kid(ch, 'plotVisOnly')) place(ch, el('plotVisOnly', 1), CHART)
  if (!kid(ch, 'dispBlanksAs')) place(ch, el('dispBlanksAs', 'gap'), CHART)
}
export const EMPTY = `<c:chartSpace xmlns:c="${C}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"><c:roundedCorners val="0"/></c:chartSpace>`
/** The chart as a picture that does not move, for places that show many. */
export function still(o: Record<string, unknown>, width: number, height: number): string {
  const c = init(null, null, { renderer: 'svg', ssr: true, width: Math.max(10, width), height: Math.max(10, height) })
  c.setOption(o); const s = c.renderToSVGString(); c.dispose()
  return s
}
