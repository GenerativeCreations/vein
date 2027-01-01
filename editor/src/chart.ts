/** Charts as they are drawn. What one is and how files write it down is in chartfile.ts. */
import { init, use, type ECharts } from 'echarts/core'
import { BarChart, LineChart, PieChart, RadarChart, ScatterChart } from 'echarts/charts'
import { GridComponent, LegendComponent, RadarComponent, TitleComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { PALETTE, num, pairs, round, type Chart, type Kind, type Look, type Series } from './chartfile'

export * from './chartfile'

use([BarChart, LineChart, PieChart, RadarChart, ScatterChart, GridComponent, LegendComponent, RadarComponent, TitleComponent, TooltipComponent, SVGRenderer])

// ---- drawing

/** What the chart library is told. `format` writes a number the way a cell with that format would. */
export function option(c: Chart, look: Look, format: (p: string, v: number) => string, light: boolean, colors = PALETTE, wide = 0): Record<string, unknown> {
  const ink = c.ink ?? (c.back && dim(c.back) ? '#e8e8e8' : light ? '#44474d' : '#c9ccd3'), faint = c.back && dim(c.back) ? '#ffffff33' : c.back ? '#0000001f' : light ? '#e3e5e9' : '#3a3d45', text = { color: ink, fontFamily: 'Calibri, Carlito, Segoe UI, system-ui, sans-serif' }
  const f = (v: unknown, p = c.format) => (typeof v === 'number' ? (p && p !== 'General' ? format(p, v) : (+v.toPrecision(10)).toLocaleString()) : String(v ?? ''))
  const all = c.series.map((s, i) => ({ s, name: s.name === undefined ? `Series${i + 1}` : look(s.name).map((x) => x.t).join(' ') || `Series${i + 1}`, vals: look(s.vals), cats: s.cats === undefined ? [] : look(s.cats), size: s.size === undefined ? [] : look(s.size), color: s.color ?? colors[i % colors.length] }))
  const n = Math.max(0, ...all.map((s) => Math.max(s.vals.length, pairs(c.kind) ? 0 : s.cats.length))), first = all.find((s) => s.cats.length)
  const cats = Array.from({ length: n }, (_, i) => (c.days && typeof first?.cats[i]?.v === 'number' ? format(c.days, first.cats[i].v as number) : first?.cats[i]?.t) || String(i + 1))
  const side = c.legend === 'r' || c.legend === 'l', lines = c.title && wide ? c.title.split('\n').reduce((a, l) => a + Math.max(1, Math.ceil((l.length * 8) / wide)), 0) : 1, head = c.title ? 14 + 20 * lines : 10
  const legend = c.legend ? { type: 'scroll', textStyle: text, itemWidth: 14, itemHeight: 9, orient: side ? 'vertical' : 'horizontal', ...(side ? { [c.legend === 'r' ? 'right' : 'left']: 8, top: 'middle' } : { left: 'center', [c.legend === 't' ? 'top' : 'bottom']: c.legend === 't' ? head - 4 : 4 }) } : { show: false }
  const base = { ...(c.back && { backgroundColor: c.back }), animation: false, textStyle: text, color: colors, title: c.title ? { text: c.title, left: 'center', top: 8, textStyle: { ...text, fontSize: 16, fontWeight: 'normal', ...(wide && { width: wide, overflow: 'break' }) } } : undefined, legend, tooltip: { confine: true, trigger: round(c.kind) || pairs(c.kind) || c.kind === 'radar' ? 'item' : 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: unknown) => f(v) } }
  const legendRoom = Math.min(150, 34 + 6.5 * Math.max(0, ...(round(c.kind) ? cats : all.map((s) => s.name)).map((s) => s.length)))
  const area = { left: c.legend === 'l' ? legendRoom : 12, right: c.legend === 'r' ? legendRoom + (all.some((s) => s.s.second) ? 20 : 0) : 16, top: head + (c.legend === 't' ? 22 : 0) + 4, bottom: c.legend === 'b' ? 30 : 10 }
  if (round(c.kind)) {
    // Rings lie inside one another, a pie shows its first row only.
    const rows = c.kind === 'pie' ? all.slice(0, 1) : all, big = 92, hole = c.kind === 'pie' ? 0 : ((c.hole ?? 60) * big) / 100, step = (big - hole) / Math.max(1, rows.length)
    return { ...base, series: rows.map((s, k) => ({ type: 'pie', name: s.name, ...area, center: ['50%', '50%'], radius: [`${hole + step * k}%`, `${hole + step * (k + 1)}%`], itemStyle: { borderColor: light ? '#fff' : '#22242a', borderWidth: 1 }, label: c.labels ? { show: true, position: 'inside', formatter: (p: { value: number; percent?: number }) => (c.share ? f((p.percent ?? 0) / 100, c.labelFormat ?? '0%') : f(p.value, c.labelFormat ?? c.format)), color: '#fff' } : { show: false }, data: s.vals.map((v, i) => ({ name: cats[i], value: Math.max(0, num(v) ?? 0), itemStyle: { color: s.s.points?.[i] ?? colors[i % colors.length] } })) })) }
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
      ...(k === 'area' && { areaStyle: { opacity: c.stack ? 0.85 : 0.6, color: s.color } }), itemStyle: { color: s.color }, lineStyle: { color: s.color, width: k === 'line' && s.s.line === false ? 0 : 2.2 },
      label: { show: c.labels, position: bars ? (c.stack ? 'inside' : flat ? 'right' : 'top') : 'top', color: c.stack && bars ? '#fff' : ink, formatter: (p: { dataIndex: number }) => f(num(s.vals[p.dataIndex]), c.labelFormat ?? c.format) },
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

/** The chart as a picture that does not move, for places that show many. */
export function still(o: Record<string, unknown>, width: number, height: number): string {
  const c = init(null, null, { renderer: 'svg', ssr: true, width: Math.max(10, width), height: Math.max(10, height) })
  c.setOption(o); const s = c.renderToSVGString(); c.dispose()
  return s
}
