/** What a chart is, and how Excel, Word and PowerPoint write it down. */
import { NS, att, deep, kid, kids, place } from './ooxml'

export type Kind = 'column' | 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'scatter' | 'bubble' | 'radar'
export const KINDS: Record<Kind, string> = { column: 'Columns', bar: 'Bars', line: 'Lines', area: 'Areas', pie: 'Pie', doughnut: 'Ring', scatter: 'Points', bubble: 'Bubbles', radar: 'Radar' }
/** Where data comes from: a place such as `s0!$A$1:$A$9` (the sheet by its id), or the values themselves. */
export type Data = string | { lit: (string | number | null)[] }
export interface Series { name?: Data; cats?: Data; vals: Data; size?: Data; color?: string; kind?: Kind; second?: boolean; smooth?: boolean; dots?: boolean; line?: boolean; points?: Record<number, string> }
export interface Chart {
  kind: Kind; stack: '' | 'stacked' | 'percent'
  title: string; legend: '' | 'r' | 'b' | 't' | 'l'; labels: boolean
  xTitle: string; yTitle: string; min?: number; max?: number; format?: string; /** Only while drawing: the number format of the second axis. */ format2?: string; /** How numbers on the columns are written, and that a pie shows shares. Kept as they are in the file. */ labelFormat?: string; share?: boolean; grid: boolean; /** No white sheet behind it. */ clear?: boolean; gap?: number; /** How dates along the bottom are written. */ days?: string; /** Only drawn, never written: the colors of the whole, of the part with the data and of the words, axes that are switched off, and how far bars lie over one another. */ back?: string; plot?: string; ink?: string; noX?: boolean; noY?: boolean; over?: number; hole?: number
  series: Series[]
}
/** A value and how its cell shows it. */
export interface Cell { v: string | number | null; t: string }
export type Look = (d: Data) => Cell[]

export const PALETTE = ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47', '#264478', '#9E480E', '#636363', '#997300']
export const round = (k: Kind) => k === 'pie' || k === 'doughnut'
export const pairs = (k: Kind) => k === 'scatter' || k === 'bubble'
export const num = (c?: Cell) => (typeof c?.v === 'number' ? c.v : null)

// ---- the file

const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
const GROUPS: Record<string, Kind> = { barChart: 'column', bar3DChart: 'column', lineChart: 'line', line3DChart: 'line', stockChart: 'line', areaChart: 'area', area3DChart: 'area', surfaceChart: 'area', surface3DChart: 'area', pieChart: 'pie', pie3DChart: 'pie', ofPieChart: 'pie', doughnutChart: 'doughnut', scatterChart: 'scatter', bubbleChart: 'bubble', radarChart: 'radar' }
const val = (e: Element | null | undefined, n: string) => { const k = kid(e, n); return k ? att(k, 'val') ?? '1' : null }
const on = (e: Element | null | undefined, n: string) => { const v = val(e, n); return v !== null && v !== '0' && v !== 'false' }
const wordsIn = (e: Element | null) => (e ? kids(kid(kid(e, 'tx'), 'rich')).filter((p) => p.localName === 'p').map((p) => deep(p, 't').map((t) => t.textContent).join('')).join('\n') || deep(kid(e, 'tx'), 'v').map((t) => t.textContent).join(' ') : '')

/** How big the words of a chart on a slide are, in points: said for all of it, or for an axis or the legend. */
export const sizeIn = (root: Element): number => +([kid(root, 'txPr'), ...deep(kid(kid(root, 'chart'), 'plotArea'), 'txPr').filter((e) => /Ax$/.test(e.parentElement?.localName ?? '')), kid(kid(kid(root, 'chart'), 'legend'), 'txPr')].map((e) => att(deep(e, 'defRPr')[0], 'sz')).find(Boolean) ?? 1800) / 100
/** The same for each part, and how the numbers over the columns are written. */
export interface Sizes { x: number; y: number; z: number; legend: number; title: number; labels: number; format: string }
export const sizesIn = (root: Element): Sizes => {
  const plot = kid(kid(root, 'chart'), 'plotArea'), said = (e: Element | null | undefined, or: number) => { const v = [...deep(kid(e ?? null, 'txPr'), 'defRPr'), ...deep(kid(kid(e ?? null, 'tx'), 'rich'), 'rPr'), ...deep(kid(kid(e ?? null, 'tx'), 'rich'), 'defRPr')].map((q) => att(q, 'sz')).find(Boolean); return v ? +v / 100 : or }, all = said(root, 18)
  const ax = kids(plot).filter((e) => /Ax$/.test(e.localName)), y = ax.filter((e) => e.localName === 'valAx'), x = ax.find((e) => e.localName !== 'valAx') ?? y[0], lb = deep(plot, 'dLbls')[0], nf = kid(lb, 'numFmt'), own = nf && att(nf, 'sourceLinked') !== '1' ? att(nf, 'formatCode') : deep(kid(deep(plot, 'ser')[0] ?? null, 'val'), 'formatCode')[0]?.textContent
  return { x: said(x, all), y: said(y.find((e) => e !== x), all), z: said(y.filter((e) => e !== x)[1], all), legend: said(kid(kid(root, 'chart'), 'legend'), all), title: said(kid(kid(root, 'chart'), 'title'), all * 1.2), labels: said(lb, all), format: own && own !== 'General' ? own : '' }
}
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
    series.push({ at: +(val(s, 'order') ?? 0), ...(kid(s, 'tx') && { name: data(kid(s, 'tx')) }), ...((kid(s, 'cat') ?? kid(s, 'xVal')) && { cats: data(kid(s, 'cat') ?? kid(s, 'xVal')) }), vals: data(kid(s, 'val') ?? kid(s, 'yVal')) ?? { lit: [] }, ...(kid(s, 'bubbleSize') && { size: data(kid(s, 'bubbleSize')) }), ...(tone && { color: tone }), ...(k !== kind && { kind: k }), ...(kids(g).some((a) => a.localName === 'axId' && secondVal.includes(att(a, 'val'))) && { second: true }), ...(on(s, 'smooth') && { smooth: true }), ...((k === 'line' || k === 'scatter') && { dots: val(kid(s, 'marker'), 'symbol') !== 'none' && (k === 'scatter' || !!kid(s, 'marker') || on(g, 'marker')) }), ...(k === 'line' && kid(ln, 'noFill') && { line: false }), ...(k === 'scatter' && { line: !kid(ln, 'noFill') && val(g, 'scatterStyle') !== 'marker' && !!(ln || /line|smooth/i.test(val(g, 'scatterStyle') ?? '')) }), ...(Object.keys(points).length && { points }) })
  }
  series.sort((a, b) => a.at - b.at)
  // One of the 48 looks by number: shades of grey or of one color of the theme, from dark to light.
  const num = +(val(root, 'style') ?? +(deep(root, 'style').map((e) => att(e, 'val')).find((v) => +(v ?? 0) > 100) ?? 102) - 100), way = (num - 1) % 8; if (root.ownerDocument && num >= 1 && num <= 48 && way !== 1) {
    const A = 'http://schemas.openxmlformats.org/drawingml/2006/main', ink = (i: number, of: number) => { const s = ((i + 1) / (of + 1)) * 1.4 - 0.7, e = root.ownerDocument.createElementNS(A, 'a:schemeClr'); e.setAttribute('val', way ? 'accent' + (way - 1) : 'tx1'); const [n, v] = way ? (s < 0 ? ['shade', 1 + s] : ['tint', 1 - s]) : ['tint', [0.885, 0.55, 0.75, 0.925, 0.7, 0.3][i % 6]]; if (v < 0.999) { const k = root.ownerDocument.createElementNS(A, 'a:' + n); k.setAttribute('val', String(Math.round((v as number) * 1e5))); e.append(k) } return color(e) }
    const each = series.length === 1 && (round(kind) || on(main, 'varyColors')) && typeof series[0].vals !== 'string'; if (each || round(kind)) for (const s of series) { const n = typeof s.vals === 'string' ? 0 : s.vals.lit.length, p: Record<number, string> = {}; for (let i = 0; i < Math.min(n, 1000); i++) { const c = ink(i, n); if (c) p[i] = c } s.points = { ...p, ...s.points } }
    else series.forEach((s, i) => { const c = s.color ? null : ink(i, series.length); if (c) s.color = c })
  }
  const t = kid(ch, 'title'), auto = !t && series.length === 1 && val(ch, 'autoTitleDeleted') !== '1', scale = kid(firstVal, 'scaling'), n = (e: Element | null | undefined, k: string) => { const v = val(e, k); return v === null || isNaN(+v) ? undefined : +v }
  const horizontal = kind === 'bar', lb = kid(main, 'dLbls') ?? kid(kids(main).find((e) => e.localName === 'ser'), 'dLbls'), nf = kid(firstVal, 'numFmt'), lf = att(kid(lb, 'numFmt'), 'formatCode')
  // Dates along the bottom are kept as numbers, with the way to write them beside.
  const ds = catAx && /[ymd]/i.test(att(kid(catAx, 'numFmt'), 'formatCode') ?? '') && att(kid(catAx, 'numFmt'), 'sourceLinked') !== '1' ? att(kid(catAx, 'numFmt'), 'formatCode')! : deep(main, 'cat').flatMap((q) => deep(q, 'formatCode')).map((q) => q.textContent ?? '').find((q) => /[ymd]/i.test(q) && !/General/i.test(q))
  const paint = (sp: Element | null) => (kid(sp, 'noFill') ? null : color(kids(kid(sp, 'solidFill'))[0] ?? null) ?? color(kids(deep(kid(sp, 'gradFill'), 'gs')[0])[0] ?? null)), back = paint(kid(root, 'spPr')), inside = paint(kid(plot, 'spPr')), words = color(kids(kid(deep(kid(root, 'txPr'), 'defRPr')[0] ?? null, 'solidFill'))[0] ?? null)
  const own = t ? wordsIn(t) : '', nameOf = series[0]?.name
  return {
    kind, stack: grouping === 'percentStacked' ? 'percent' : grouping === 'stacked' ? 'stacked' : '',
    title: own || (t && series.length > 1 ? 'Chart Title' : (t || auto) && nameOf !== undefined ? '\u0001' : ''), legend: kid(ch, 'legend') ? (({ r: 'r', l: 'l', t: 't', b: 'b', tr: 'r' } as const)[(val(kid(ch, 'legend'), 'legendPos') ?? 'r') as 'r'] ?? 'r') : '', labels: on(lb, 'showVal') || on(lb, 'showPercent'), ...(on(lb, 'showPercent') && !on(lb, 'showVal') && { share: true }), ...(lf && lf !== 'General' && att(kid(lb, 'numFmt'), 'sourceLinked') !== '1' && { labelFormat: lf }),
    xTitle: wordsIn(kid(horizontal ? firstVal : catAx, 'title')), yTitle: wordsIn(kid(horizontal ? catAx : firstVal, 'title')), min: n(scale, 'min'), max: n(scale, 'max'), format: nf && att(nf, 'sourceLinked') !== '1' ? att(nf, 'formatCode') ?? undefined : undefined,
    grid: !!kid(firstVal, 'majorGridlines'), ...(kid(kid(root, 'spPr'), 'noFill') && { clear: true }), ...(ds && { days: ds }), ...(back && !/^#f{6}$/i.test(back) && { back }), ...(inside && inside !== back && { plot: inside }), ...(words && { ink: words }), ...(on(catAx, 'delete') && { noX: true }), ...(on(firstVal, 'delete') && { noY: true }), ...(n(main, 'overlap') && !/tacked/.test(grouping ?? '') && { over: n(main, 'overlap') }), gap: n(main, 'gapWidth'), hole: n(main, 'holeSize'), series: series.map(({ at: _, ...s }) => s),
  }
}
/** A title that is the name of the only series. */
export const AUTO = '\u0001'

export const PLOT = 'layout barChart bar3DChart lineChart areaChart pieChart doughnutChart scatterChart bubbleChart radarChart valAx catAx dateAx serAx dTable spPr extLst'.split(' ')
export const SER = 'idx order tx spPr invertIfNegative marker explosion dPt dLbls trendline errBars cat val xVal yVal bubbleSize bubble3D smooth shape extLst'.split(' ')
export const AXIS = 'axId scaling delete axPos majorGridlines minorGridlines title numFmt majorTickMark minorTickMark tickLblPos spPr txPr crossAx crosses crossesAt crossBetween auto lblAlgn lblOffset noMultiLvlLbl majorUnit minorUnit dispUnits extLst'.split(' ')
export const CHART = 'title autoTitleDeleted pivotFmts view3D floor sideWall backWall plotArea legend plotVisOnly dispBlanksAs extLst'.split(' ')
export const GROUP = 'barDir grouping scatterStyle radarStyle varyColors ser dLbls gapWidth gapDepth overlap serLines dropLines hiLowLines upDownBars marker smooth firstSliceAng holeSize bubbleScale showNegBubbles sizeRepresents axId extLst'.split(' ')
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
