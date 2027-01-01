/** Charts on slides. Their numbers live in a small Excel file inside the PowerPoint file, which is kept in step. */
import { zipSync, strToU8 } from 'fflate'
import { AUTO, EMPTY, option, pairs, read, still, write, type Cell, type Chart, type Data, type Kind, type Look, type Series } from './chart'
import type { Bytes } from './kit'
import { att, kid, kids, deep, NS, place } from './ooxml'
import { css, toneOf } from './dml'
import { parse, type Deck, type Draft } from './deck'
import { sizeIn } from './chartfile'

export type Value = string | number | null
/** The numbers as a sheet: names in the first row, categories in the first column. */
export type Rows = Value[][]
const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart', SPACE = 'date1904 lang roundedCorners AlternateContent style clrMapOvr pivotSource protection chart spPr txPr externalData printSettings userShapes extLst'.split(' ')
const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const lit: Look = (d: Data) => (typeof d === 'string' ? [] : d.lit.map((v): Cell => ({ v, t: v === null ? '' : typeof v === 'number' ? String(+v.toPrecision(12)) : v })))
/** Numbers written with the formats charts use most. */
export function written(p: string, v: number): string {
  const day = p.split(';')[0].replace(/\[[^\]]*\]|"|\\/g, '')
  if (/[yd]|m.*\/|mmm/i.test(day) && !/[#0?]/.test(day)) {
    const t = new Date(Math.round((v - 25569) * 864e5)), two = (n: number) => String(n).padStart(2, '0'), say = (o: Intl.DateTimeFormatOptions) => t.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' })
    let time = false
    return day.replace(/yyyy|yy|m{1,5}|d{1,4}|h{1,2}|s{1,2}/gi, (q) => {
      const k = q.toLowerCase(), was = time; time = k[0] === 'h' || (time && k[0] === 'm')
      return k === 'yyyy' ? String(t.getUTCFullYear()) : k === 'yy' ? two(t.getUTCFullYear() % 100) : k[0] === 'h' ? (k[1] ? two(t.getUTCHours()) : String(t.getUTCHours())) : k[0] === 's' ? two(t.getUTCSeconds()) : k[0] === 'm' && was ? two(t.getUTCMinutes()) : k === 'm' ? String(t.getUTCMonth() + 1) : k === 'mm' ? two(t.getUTCMonth() + 1) : k[0] === 'm' ? (k.length === 5 ? say({ month: 'long' })[0] : say({ month: k.length === 3 ? 'short' : 'long' })) : k === 'd' ? String(t.getUTCDate()) : k === 'dd' ? two(t.getUTCDate()) : say({ weekday: k === 'ddd' ? 'short' : 'long' })
    })
  }
  const f = p.split(';')[v < 0 && p.includes(';') ? 1 : 0], n = v < 0 && p.includes(';') ? -v : v, body = f.replace(/"([^"]*)"|\\(.)|\[[^\]]*\]|[_*]./g, (_, a, b) => a ?? b ?? ''), m = /[#0?][#0?,]*(\.[0#?]+)?/.exec(body)
  if (!m || /[ymdhs]/i.test(body.replace(m[0], '')) || /^general$/i.test(p)) return (+v.toPrecision(10)).toLocaleString()
  const pct = body.includes('%'), dec = m[1] ? m[1].length - 1 : 0, least = m[1] ? (m[1].match(/0/g) ?? []).length : 0
  return body.replace(m[0], (pct ? n * 100 : n).toLocaleString('en-US', { useGrouping: m[0].includes(','), minimumFractionDigits: least, maximumFractionDigits: dec }))
}
export class Workbook {
  chart: Chart; palette: string[]; size: number; ink = ''
  constructor(public deck: Deck, slide: string, public part: string) {
    const d = deck.doc(part), t = deck.tones(slide), acc = [1, 2, 3, 4, 5, 6].map((i) => '#' + t.theme.colors['accent' + i])
    this.palette = [...acc, ...acc.map((c) => mix(c, -0.4)), ...acc.map((c) => mix(c, 0.4))]
    const r = d.documentElement, def = deep(kid(r, 'txPr'), 'defRPr')[0], own = sizeIn(r)
    this.chart = read(r, () => null, (e) => { const c = e && toneOf(e, t); return c ? css(c) : null })
    this.size = own * (4 / 3); this.ink = css(toneOf(kids(kid(def, 'solidFill'))[0], t), '') || '#' + (t.theme.colors[t.map.tx1 ?? 'dk1'] ?? '000000')
  }
  picture(w: number, h: number): string {
    // Everything in a chart goes with the size of its letters, so it is drawn at one size and scaled.
    const k = this.size / 12, c = this.chart, first = c.series[0]?.name, o = option({ ...c, title: c.title === AUTO ? (first === undefined ? '' : lit(first).map((x) => x.t).join(' ')) : c.title }, lit, written, true, this.palette, Math.max(20, w / k - 16))
    const s = still(o, Math.max(20, w / k), Math.max(20, h / k)).replace(/#44474d/g, this.ink)
    return s.replace(/<svg width="[^"]*" height="[^"]*"/, `<svg width="${w}" height="${h}"`)
  }
  get rows(): Rows { return rowsOf(this.chart) }
}
const mix = (c: string, k: number) => '#' + [1, 3, 5].map((i) => { const v = parseInt(c.slice(i, i + 2), 16); return Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k).toString(16).padStart(2, '0') }).join('')

export function rowsOf(c: Chart): Rows {
  const v = (d?: Data) => (d === undefined ? [] : lit(d).map((x) => x.v)), name = (s: Series, i: number) => (s.name === undefined ? `Series ${i + 1}` : lit(s.name).map((x) => x.t).join(' ')), xy = pairs(c.kind), cats = v(c.series.find((s) => s.cats)?.cats)
  const n = Math.max(cats.length, ...c.series.map((s) => v(s.vals).length), 0), cols = c.series.flatMap((s, i) => (c.kind === 'bubble' ? [[name(s, i), ...v(s.vals)], ['Size', ...v(s.size)]] : [[name(s, i), ...v(s.vals)]]))
  return Array.from({ length: n + 1 }, (_, r) => [r ? cats[r - 1] ?? (xy ? null : r) : xy ? 'X' : '', ...cols.map((q) => q[r] ?? null)])
}
/** A chart with other numbers. Series keep their looks by their place. */
export function withRows(c: Chart, rows: Rows, palette: string[]): Chart {
  const w = Math.max(...rows.map((r) => r.length)), body = rows.slice(1), num = (v: Value) => (typeof v === 'number' ? v : v !== null && v.trim() !== '' && !isNaN(+v) ? +v : null), step = c.kind === 'bubble' ? 2 : 1, series: Series[] = [], xy = pairs(c.kind)
  for (let i = 1; i < w; i += step) {
    const k = (i - 1) / step, old = c.series[k]
    series.push({ color: xy || !['pie', 'doughnut'].includes(c.kind) ? palette[k % palette.length] : undefined, ...(old ?? { ...(c.kind === 'line' && { dots: false }), ...(c.kind === 'scatter' && c.series[0] && { line: c.series[0].line }) }), name: { lit: [String(rows[0]?.[i] ?? `Series ${k + 1}`)] }, cats: { lit: body.map((r) => (xy ? num(r[0] ?? null) : r[0] === null || r[0] === undefined ? '' : String(r[0]))) }, vals: { lit: body.map((r) => num(r[i] ?? null)) }, ...(step === 2 && { size: { lit: body.map((r) => num(r[i + 1] ?? null)) } }) })
  }
  return { ...c, series }
}
const col = (i: number) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s }
const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function book(rows: Rows): Bytes {
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', R = 'http://schemas.openxmlformats.org/package/2006', cells = rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => (v === null || v === '' ? '' : typeof v === 'number' ? `<c r="${col(j)}${i + 1}"><v>${v}</v></c>` : `<c r="${col(j)}${i + 1}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`)).join('')}</row>`).join('')
  const f: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="${R}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${SHEET}.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${R}/relationships"><Relationship Id="rId1" Type="${NS.r}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${NS.s}" xmlns:r="${NS.r}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`, 'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${R}/relationships"><Relationship Id="rId1" Type="${NS.r}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${NS.s}"><sheetData>${cells}</sheetData></worksheet>`,
  }
  return zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8(H + v)]))) as Bytes
}
/** Writes a chart into its part. The numbers go into the small Excel file only when they changed. */
export function putChart(d: Draft, part: string, was: Chart | null, now: Chart) {
  const doc = d.doc(part), data = (c: Chart) => JSON.stringify(c.series.map((s) => [s.name, s.cats, s.vals, s.size]))
  if (was && data(was) === data(now)) { write(doc as XMLDocument, was, now, (p) => p, lit); return }
  const rows = rowsOf(now), n = rows.length, step = now.kind === 'bubble' ? 2 : 1, at = (c: number, from: number, to: number) => `s0!$${col(c)}$${from}:$${col(c)}$${to}`
  const refs: Chart = { ...now, series: now.series.map((s, i) => ({ ...s, name: at(1 + i * step, 1, 1), cats: at(0, 2, n), vals: at(1 + i * step, 2, n), ...(step === 2 && { size: at(2 + i * step, 2, n) }) })) }
  const look: Look = (q) => { if (typeof q !== 'string') return lit(q); const m = /\$([A-Z]+)\$(\d+):\$[A-Z]+\$(\d+)/.exec(q)!; let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return rows.slice(+m[2] - 1, +m[3]).map((r) => { const v = r[c - 1] ?? null; return { v, t: v === null ? '' : String(v) } }) }
  write(doc as XMLDocument, was, refs, (p) => p.replace('s0!', 'Sheet1!').replace(/^(.*?!)(\$[A-Z]+\$\d+):\2$/, '$1$2'), look)
  const root = doc.documentElement
  root.append(...kids(root).sort((a, b) => SPACE.indexOf(a.localName) - SPACE.indexOf(b.localName)))
  const blob = d.blob('ppt/embeddings', 'Microsoft_Excel_Sheet', 'xlsx', book(rows), SHEET), old = kid(root, 'externalData')
  if (old) { const id = att(old, 'id'); if (id) d.unlink(part, id); old.remove() }
  const e = doc.createElementNS(C, 'c:externalData'), auto = doc.createElementNS(C, 'c:autoUpdate')
  e.setAttributeNS(NS.r, 'r:id', d.link(part, 'package', blob)); auto.setAttribute('val', '0'); e.append(auto); place(root, e, SPACE)
}
export const SAMPLE: Record<Kind, Rows> = (() => { const three: Rows = [['', 'Series 1', 'Series 2', 'Series 3'], ['Category 1', 4.3, 2.4, 2], ['Category 2', 2.5, 4.4, 2], ['Category 3', 3.5, 1.8, 3], ['Category 4', 4.5, 2.8, 5]], one: Rows = [['', 'Sales'], ['1st quarter', 8.2], ['2nd quarter', 3.2], ['3rd quarter', 1.4], ['4th quarter', 1.2]]; return { column: three, bar: three, line: three, area: three, radar: three, pie: one, doughnut: one, scatter: [['X', 'Y'], [0.7, 2.7], [1.8, 3.2], [2.6, 0.8]], bubble: [['X', 'Y', 'Size'], [0.7, 2.7, 10], [1.8, 3.2, 4], [2.6, 0.8, 8]] } })()
export function newChart(kind: Kind, rows: Rows | null, palette: string[]): Chart {
  const c: Chart = { kind, stack: '', title: '', legend: 'b', labels: false, xTitle: '', yTitle: '', grid: true, clear: true, series: [] }, o = withRows(c, rows ?? SAMPLE[kind], palette)
  return { ...o, title: o.series.length === 1 ? AUTO : '', legend: o.series.length > 1 || kind === 'pie' || kind === 'doughnut' ? 'b' : '' }
}
export const emptyChart = () => { const d = parse(EMPTY), t = parse(`<c:txPr xmlns:c="${C}" xmlns:a="${NS.a}"><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1400"/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`); d.documentElement.append(d.importNode(t.documentElement, true)); return d }
