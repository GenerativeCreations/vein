/**
 * An OpenDocument table as the Excel workbook it would be, for the grid. Every row, cell, note, rule and drawing carries
 * the place it came from, so that odsout.ts can put a change back where it belongs and leave the rest as it was.
 */
import type { Bytes } from './kit'
import { chartIn } from './odchart'
import { formulaIn, placeIn, quoted, type Called } from './odform'
import { patternIn } from './odnum'
import { Odf, get, pts, type Props } from './odf'
import { NS, Package, kid, kids, mime } from './ooxml'
import { pivotsIn } from './odpivot'
import { digitOf } from './fonts'
import { EMPTY, write } from './chartfile'

export const VEIN = 'urn:vein:origin'
/** Equal rows, columns or cells in a line are written once, with their number. */
export interface Run { el: Element; at: number; n: number; /** The groups it lies in, from the outside in. */ in: Element[] }
export interface Grid { el: Element; /** Its name in the file, and in Excel. */ name: string; called: string; cols: Run[]; rows: Run[]; cells: Map<Element, Run[]>; file: string }
export interface Origin { odf: Odf; xlsx: Bytes; grids: Grid[]; /** The cell style behind every look of the workbook. */ looks: string[]; out: Called; digit: number; draws: Element[]; pivots: Element[]; named: Element[]; rules: Element[]; checks: Map<string, Element>; filters: Map<string, Element>; charts: Map<number, string>; fresh?: boolean }

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
export const colName = (n: number): string => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s }
export const many = (e: Element, k: string) => Math.max(1, +(e.getAttribute(k) || 1) || 1)
const hex = (s: string | undefined) => (/^#[0-9a-f]{6}$/i.test(s ?? '') ? 'FF' + s!.slice(1).toUpperCase() : '')
export const DRAWN = /^draw:(frame|custom-shape|rect|ellipse|circle|line|connector|polyline|polygon|path|g|regular-polygon|caption|measure)$/

/** Rows or columns in the order they lie in, whatever groups they are in. */
export function runsOf(table: Element, what: 'row' | 'column'): Run[] {
  const out: Run[] = []; let at = 0
  const walk = (x: Element, within: Element[]) => { for (const e of kids(x)) {
    if (e.nodeName === 'table:table-' + what) { const n = many(e, `table:number-${what}s-repeated`); out.push({ el: e, at, n, in: within }); at += n }
    else if (new RegExp(`^table:table-(${what}s|header-${what}s|${what}-group)$`).test(e.nodeName)) walk(e, [...within, e])
  } }
  walk(table, []); return out
}
export const cellsOf = (row: Element): Run[] => { let at = 0; return kids(row).filter((e) => /^table:(covered-)?table-cell$/.test(e.nodeName)).map((el) => { const r = { el, at, n: many(el, 'table:number-columns-repeated'), in: [] }; at += r.n; return r }) }
/** The run that holds a place, searched by halves. */
export function runAt(l: Run[], i: number): Run | undefined { let a = 0, b = l.length - 1; while (a <= b) { const m = (a + b) >> 1, r = l[m]; if (i < r.at) b = m - 1; else if (i >= r.at + r.n) a = m + 1; else return r } return undefined }

const LINE: [RegExp, (w: number) => string][] = [[/double/, () => 'double'], [/^dotted$/, () => 'dotted'], [/^fine-dashed$/, () => 'hair'], [/^dash-dot-dot$/, (w) => (w > 1.2 ? 'mediumDashDotDot' : 'dashDotDot')], [/^dash-dot$/, (w) => (w > 1.2 ? 'mediumDashDot' : 'dashDot')], [/^dashed$/, (w) => (w > 1.2 ? 'mediumDashed' : 'dashed')], [/./, (w) => (w > 2 ? 'thick' : w > 1.2 ? 'medium' : 'thin')]]
const line = (v: string | undefined): { s: string; c: string } | null => { const m = /^\s*([\d.]+\w+|thin|medium|thick)\s+([\w-]+)\s+(#\w+)/.exec(v ?? ''); if (!m || m[2] === 'none' || m[2] === 'hidden') return null; const w = pts(m[1]) ?? { thin: 0.75, medium: 1.5, thick: 2.5 }[m[1]] ?? 1; if (!w) return null; return { s: LINE.find(([r]) => r.test(m[2]))![1](w), c: hex(m[3]) || 'FF000000' } }
const fontXml = (tag: string, t: Props, o: Odf, size: number) => { const on = (a: string) => !!t[a] && t[a] !== 'none', c = t['style:use-window-font-color'] === 'true' ? '' : hex(t['fo:color']), bold = t['fo:font-weight'], at = t['style:text-position'] ?? ''
  return `<${tag}>${bold === 'bold' || Number(bold) >= 600 ? '<b/>' : ''}${t['fo:font-style'] === 'italic' || t['fo:font-style'] === 'oblique' ? '<i/>' : ''}${on('style:text-line-through-style') ? '<strike/>' : ''}${on('style:text-underline-style') ? '<u/>' : ''}${/^(super|[1-9])/.test(at) ? '<vertAlign val="superscript"/>' : /^(sub|-)/.test(at) ? '<vertAlign val="subscript"/>' : ''}<sz val="${+size.toFixed(2)}"/>${c ? `<color rgb="${c}"/>` : ''}<${tag === 'rPr' ? 'rFont' : 'name'} val="${esc(o.font(t) ?? 'Liberation Sans')}"/></${tag}>` }

/** The looks of cells, in the words of styles.xml. */
class Looks {
  fonts: string[] = []; fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']; lines: string[] = []; formats: string[] = []; xfs: string[] = []; names: string[] = []; dxfs: string[] = []
  private at = new Map<string, number>()
  constructor(private o: Odf) { this.add('Default') }
  private one(l: string[], s: string) { let i = this.at.get(s); if (i === undefined) { i = l.indexOf(s); if (i < 0) i = l.push(s) - 1; this.at.set(s, i) } return i }
  format(name: string): string { const e = name ? this.o.extra.get(name) : undefined; return e && /-style$/.test(e.localName) ? patternIn(e, (n) => this.o.extra.get(n)) : '' }
  private seen = new Map<string, number>()
  /** The plain style of the file is the first look. Cells that name it on a column of another look need one they can name. */
  of(name: string): number { const had = this.seen.get(name); if (had !== undefined) return had; const n = this.add(name || 'Default'); this.seen.set(name, n); return n }
  data(name: string): string { return this.o.chain('table-cell', name, 'content').map((s) => get(s.el, 'style:data-style-name')).find(Boolean) ?? '' }
  private add(name: string): number {
    const o = this.o, t = o.full('table-cell', name, 'content', 'text'), c = o.full('table-cell', name, 'content', 'cell'), p = o.full('table-cell', name, 'content', 'para')
    const fo = this.one(this.fonts, fontXml('font', t, o, o.size('table-cell', name, 'content', pts(o.full('table-cell', '', 'content', 'text')['fo:font-size']) ?? 10))), bg = hex(c['fo:background-color']), fi = bg ? this.one(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="${bg}"/></patternFill></fill>`) : 0
    const edge = (n: string, v: string | undefined) => { const l = line(v); return l ? `<${n} style="${l.s}"><color rgb="${l.c}"/></${n}>` : `<${n}/>` }, up = line(c['style:diagonal-bl-tr']), down = line(c['style:diagonal-tl-br'])
    const bo = this.one(this.lines, `<border${up ? ' diagonalUp="1"' : ''}${down ? ' diagonalDown="1"' : ''}>${['left', 'right', 'top', 'bottom'].map((s) => edge(s, c['fo:border-' + s] ?? c['fo:border'])).join('')}${edge('diagonal', c['style:diagonal-tl-br'] && down ? c['style:diagonal-tl-br'] : c['style:diagonal-bl-tr'])}</border>`)
    const f = this.format(this.data(name)), nf = f && f !== 'General' ? 164 + this.one(this.formats, f) : 0
    const a = p['fo:text-align'] ?? '', rtl = /^rl/.test(p['style:writing-mode'] ?? ''), al = c['style:text-align-source'] === 'value-type' ? '' : c['style:repeat-content'] === 'true' ? 'fill' : ({ end: rtl ? 'left' : 'right', right: 'right', center: 'center', justify: 'justify', start: rtl ? 'right' : 'left', left: 'left' } as Record<string, string>)[a] ?? '', va = ({ middle: 'center', top: 'top', bottom: 'bottom' } as Record<string, string>)[c['style:vertical-align'] ?? ''] ?? '', deg = ((Math.round(parseFloat(c['style:rotation-angle'] ?? '0')) % 360) + 360) % 360, turn = c['style:direction'] === 'ttb' ? 255 : deg > 0 && deg <= 90 ? deg : deg >= 270 ? 450 - deg : 0, ind = al === 'left' || al === 'right' ? Math.round((pts(p['fo:margin-left']) ?? 0) / 10) : 0
    const align = [al && `horizontal="${al}"`, va && `vertical="${va}"`, c['fo:wrap-option'] === 'wrap' && 'wrapText="1"', c['style:shrink-to-fit'] === 'true' && 'shrinkToFit="1"', turn && `textRotation="${turn}"`, ind > 0 && `indent="${ind}"`].filter(Boolean).join(' ')
    this.names.push(name); return this.xfs.push(`<xf numFmtId="${nf}" fontId="${fo}" fillId="${fi}" borderId="${bo}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align && `<alignment ${align}/>`}</xf>`) - 1
  }
  /** What a rule changes about a cell: only what its style says on top of the plain one. */
  rule(name: string): number {
    const o = this.o, own = (k: 'text' | 'cell') => { const p: Props = {}; for (const s of o.chain('table-cell', name, 'content').reverse()) if (s.name !== 'Default') for (const a of o.part(s, k)?.attributes ?? []) p[a.name] = a.value; return p }, t = own('text'), c = own('cell'), ink = hex(t['fo:color']), bg = hex(c['fo:background-color']), bold = t['fo:font-weight'], it = t['fo:font-style']
    const on = (k: string) => (t[k] === undefined ? null : t[k] !== 'none'), u = on('style:text-underline-style'), st = on('style:text-line-through-style'), font = (bold ? `<b${bold === 'bold' || +bold >= 600 ? '' : ' val="0"'}/>` : '') + (it ? `<i${it === 'normal' ? ' val="0"' : ''}/>` : '') + (st === null ? '' : `<strike${st ? '' : ' val="0"'}/>`) + (u === null ? '' : `<u${u ? '' : ' val="none"'}/>`) + (ink ? `<color rgb="${ink}"/>` : '')
    const edges = ['left', 'right', 'top', 'bottom'].map((s) => { const l = line(c['fo:border-' + s] ?? c['fo:border']); return l ? `<${s} style="${l.s}"><color rgb="${l.c}"/></${s}>` : '' }).join(''), nf = this.format(this.data(name))
    return this.one(this.dxfs, `<dxf>${font && `<font>${font}</font>`}${nf ? `<numFmt numFmtId="${300 + this.dxfs.length}" formatCode="${esc(nf)}"/>` : ''}${bg ? `<fill><patternFill><bgColor rgb="${bg}"/></patternFill></fill>` : ''}${edges && `<border>${edges}</border>`}</dxf>`)
  }
  xml(): string {
    const l = (n: string, a: string[]) => `<${n} count="${a.length}">${a.join('')}</${n}>`
    return `<styleSheet xmlns="${NS.s}">${this.formats.length ? l('numFmts', this.formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`)) : ''}${l('fonts', this.fonts)}${l('fills', this.fills)}${l('borders', this.lines)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${l('cellXfs', this.xfs)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>${this.dxfs.length ? l('dxfs', this.dxfs) : ''}</styleSheet>`
  }
}

/** The words of a cell, with the spaces OpenDocument writes as elements. */
export interface Bit { t: string; way: Props | null; url?: string }
export function bitsOf(cell: Element, o: Odf): Bit[] {
  const out: Bit[] = [], ps = kids(cell).filter((e) => e.nodeName === 'text:p' || e.nodeName === 'text:h')
  ps.forEach((p, i) => {
    if (i) out.push({ t: '\n', way: null })
    let clear = true
    const say = (t: string, way: Props | null, url?: string) => { if (!t) return; const q = out.at(-1); if (q && q.way === way && q.url === url) q.t += t; else out.push({ t, way, url }) }
    const walk = (x: Element, way: Props | null, url?: string) => { for (const n of x.childNodes) {
      if (n.nodeType === 3) { let t = (n.nodeValue ?? '').replace(/[ \t\r\n]+/g, ' '); if (clear) t = t.replace(/^ /, ''); if (t) { clear = t.endsWith(' '); say(t, way, url) } continue }
      if (n.nodeType !== 1) continue; const e = n as Element
      if (e.nodeName === 'text:s') { say(' '.repeat(Math.min(9999, many(e, 'text:c'))), way, url); clear = false }
      else if (e.nodeName === 'text:tab') { say('\t', way, url); clear = false } else if (e.nodeName === 'text:line-break') { say('\n', way, url); clear = true }
      else if (e.nodeName === 'text:span') { const s = get(e, 'text:style-name'); walk(e, s ? { ...way, ...o.full('text', s, 'content', 'text') } : way, url) }
      else if (e.nodeName === 'text:a') walk(e, way, get(e, 'xlink:href'))
      else if (!/^(office:annotation|draw:|text:note)/.test(e.nodeName)) walk(e, way, url)
    } }
    walk(p, null)
  }); return out
}

const DAY = 86400000
/** A day or a moment as the number Excel counts with. */
export function serialOf(s: string): number | null { const m = /^(-?\d{1,6})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d(?:\.\d+)?))?)?/.exec(s); if (!m) return null; const d = Date.UTC(2000, +m[2] - 1, +m[3]), t = new Date(d); t.setUTCFullYear(+m[1]); return Math.round(t.getTime() / DAY) + 25569 + ((+(m[4] ?? 0) * 60 + +(m[5] ?? 0)) * 60 + +(m[6] ?? 0)) / 86400 }
export function hoursOf(s: string): number | null { const m = /^(-)?P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?)?$/.exec(s); if (!m) return null; return (m[1] ? -1 : 1) * (+(m[2] ?? 0) + ((+(m[3] ?? 0) * 60 + +(m[4] ?? 0)) * 60 + +(m[5] ?? 0)) / 86400) }
const ERROR = /^#(DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!)$/

export function odsToXlsx(b: Uint8Array): Origin {
  const odf = new Odf(b), looks = new Looks(odf), tables = kids(odf.body).filter((e) => e.nodeName === 'table:table'), taken = new Set<string>(), inwards = new Map<string, string>(), outwards = new Map<string, string>()
  if (odf.body.localName !== 'spreadsheet' || !tables.length) throw new Error('This file has no sheets Vein can show.')
  const grids: Grid[] = tables.map((el, i) => {
    const name = get(el, 'table:name') || 'Sheet' + (i + 1); let t = name.replace(/[\[\]*?:/\\]/g, '_').replace(/^'|'$/g, '_').slice(0, 31) || 'Sheet' + (i + 1); for (let k = 2; taken.has(t.toLowerCase()); k++) t = t.slice(0, 27) + ' ' + k
    taken.add(t.toLowerCase()); if (!inwards.has(name)) inwards.set(name, t); outwards.set(t, name); const rows = runsOf(el, 'row')
    return { el, name, called: t, cols: runsOf(el, 'column'), rows, cells: new Map(), file: `xl/worksheets/sheet${i + 1}.xml` }
  })
  const called: Called = (n) => inwards.get(n) ?? n, out: Called = (n) => outwards.get(n) ?? n
  const files: Record<string, string | Uint8Array> = {}, types: string[] = [], o: Origin = { odf, xlsx: new Uint8Array() as Bytes, grids, looks: looks.names, out, digit: 7, draws: [], pivots: [], named: [], rules: [], checks: new Map(), filters: new Map(), charts: new Map() }
  const nil = kids(kids(odf.body).find((e) => e.nodeName === 'table:calculation-settings')).find((e) => e.nodeName === 'table:null-date'), old = get(nil, 'table:date-value-type') !== 'x' && get(nil, 'table:date-value').startsWith('1904'), zero = old ? 1462 : 0
  for (const c of kids(kids(odf.body).find((e) => e.nodeName === 'table:content-validations'))) o.checks.set(get(c, 'table:name'), c)
  // The plain font is known before anything is measured.
  const digit = o.digit = digitOf(new DOMParser().parseFromString(looks.xml(), 'application/xml').documentElement), views = viewsOf(odf), names: string[] = []
  let media = 0, charts = 0
  const rel = (list: string[], type: string, target: string, far = false) => { list.push(`<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${esc(target)}"${far ? ' TargetMode="External"' : ''}/>`); return 'rId' + list.length }
  const rels = (path: string, list: string[]) => { if (list.length) files[path.replace(/([^/]+)$/, '_rels/$1.rels')] = `<Relationships xmlns="${NS.rel}">${list.join('')}</Relationships>` }

  grids.forEach((g, gi) => {
    const list: string[] = [], look = (e: Element) => get(e, 'table:default-cell-style-name'), hide = (e: Element) => /^(collapse|filter)$/.test(get(e, 'table:visibility'))
    // ---- columns
    const cols: string[] = []; let wide = 0
    for (const c of g.cols) {
      const px = ((pts(odf.full('table-column', get(c.el, 'table:style-name'), 'content', 'col')['style:column-width']) ?? 64.01) * 4) / 3, s = look(c.el), k = s && s !== 'Default' ? looks.of(s) : 0, width = (Math.round(px) / digit).toFixed(4), last = c === g.cols.at(-1)
      if (last && c.n > 200 && !k) { wide = Math.round(px); break }
      const level = c.in.filter((x) => x.nodeName === 'table:table-column-group').length
      cols.push(`<col min="${c.at + 1}" max="${Math.min(16384, c.at + c.n)}" width="${width}" customWidth="1"${hide(c.el) ? ' hidden="1"' : ''}${k ? ` style="${k}"` : ''}${level ? ` outlineLevel="${Math.min(7, level)}"` : ''}/>`)
    }
    const colLook = (i: number) => look(runAt(g.cols, i)?.el ?? g.el)
    // ---- rows
    const rows: string[] = [], merges: string[] = [], links: string[] = [], notes: string[] = [], draws: { el: Element; r: number; c: number }[] = [], checks = new Map<string, [number, number, number, number][]>(), tall = (e: Element) => pts(odf.full('table-row', get(e, 'table:style-name'), 'content', 'row')['style:row-height'])
    const tail = g.rows.at(-1), most = new Map<number, number>(); for (const r of g.rows) { const t = tall(r.el) ?? 12.8; most.set(t, (most.get(t) ?? 0) + r.n) } const usual = [...most].reverse().sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12.8; let cells = 0
    for (const row of g.rows) {
      const kidsOf = cellsOf(row.el), own = look(row.el); g.cells.set(row.el, kidsOf)
      const full = (e: Element) => e.hasAttribute('office:value-type') || e.hasAttribute('table:formula') || e.hasAttribute('calcext:value-type') || kids(e).some((k) => !/^draw:|annotation/.test(k.nodeName)), said = kidsOf.some((c) => full(c.el)), height = tall(row.el), optimal = odf.full('table-row', get(row.el, 'table:style-name'), 'content', 'row')['style:use-optimal-row-height'] !== 'false'
      for (const c of kidsOf) { const v = get(c.el, 'table:content-validation-name'); if (v && o.checks.has(v)) { const l = checks.get(v) ?? checks.set(v, []).get(v)!, q = l.find((x) => x[2] === row.at - 1 && x[1] === c.at && x[3] === c.at + c.n - 1); if (q) q[2] = row.at + row.n - 1; else l.push([row.at, c.at, row.at + row.n - 1, c.at + c.n - 1]) } }
      const body = (r: number) => {
        let x = '', style = own && own !== 'Default' ? looks.of(own) : 0
        // A look that goes on to the far end is the look of the row.
        const end = kidsOf.at(-1); let most = Infinity; if (end && !full(end.el) && end.n > 200 && get(end.el, 'table:style-name')) { const s = looks.of(get(end.el, 'table:style-name')); if (s !== looks.of(colLook(end.at))) { style = s; most = end.at } }
        for (const c of kidsOf) {
          if (c.at >= most || c.at >= 16384) break
          const e = c.el, f = full(e), mine = get(e, 'table:style-name'), n = Math.min(c.n, f ? 16384 - c.at : 200), sr = many(e, 'table:number-rows-spanned'), sc = many(e, 'table:number-columns-spanned')
          if (sr > 1 || sc > 1) for (let i = 0; i < (sc > 1 ? 1 : n); i++) merges.push(`${colName(c.at + i)}${r + 1}:${colName(c.at + i + sc - 1)}${r + sr}`)
          for (const k of kids(e)) if (DRAWN.test(k.nodeName)) draws.push({ el: k, r, c: c.at }); else if (k.nodeName === 'office:annotation') notes.push(`<comment ref="${colName(c.at)}${r + 1}" authorId="0" v:o="${r}:${c.at}"><text><t xml:space="preserve">${esc(bitsOf(k, odf).map((q) => q.t).join(''))}</t></text></comment>`)
          for (let i = 0; i < n; i++) {
            const at = c.at + i, s = mine ? looks.of(mine) : own ? looks.of(own) : looks.of(colLook(at) || 'Default'), idle = style ? s === style : looks.names[s] === (colLook(at) || 'Default')
            if (!f && (idle || cells > 400000)) continue
            cells++
            x += cell(e, r, at, looks.names[s] === 'Default' && !style && (colLook(at) || 'Default') === 'Default' ? 0 : s)
          }
        }
        return { x, style }
      }
      const cell = (e: Element, r: number, c: number, s: number): string => {
        const at = `${colName(c)}${r + 1}`, head = `<c r="${at}"${s ? ` s="${s}"` : ''} v:o="${r}:${c}"`, kind = get(e, 'office:value-type') || get(e, 'calcext:value-type'), f0 = e.getAttribute('table:formula'), mr = many(e, 'table:number-matrix-rows-spanned'), mc = many(e, 'table:number-matrix-columns-spanned'), block = e.hasAttribute('table:number-matrix-rows-spanned') || e.hasAttribute('table:number-matrix-columns-spanned')
        const f = f0 === null || /^\w*:?=(TRUE\(\)|FALSE\(\)|#[A-Z\/0]+[!?]?)$/.test(f0) ? '' : `<f${block ? ` t="array" ref="${at}${mr > 1 || mc > 1 ? `:${colName(c + mc - 1)}${r + mr}` : ''}"` : ''}>${esc(formulaIn(f0, called))}</f>`
        const num = (v: number | null) => (v === null || !isFinite(v) ? null : `${head}>${f}<v>${v}</v></c>`), v = kind === 'date' ? num(((n) => (n === null ? null : n - zero))(serialOf(get(e, 'office:date-value')))) : kind === 'time' ? num(hoursOf(get(e, 'office:time-value'))) : /^(float|percentage|currency)$/.test(kind) && e.hasAttribute('office:value') ? num(+get(e, 'office:value')) : null
        if (v) return v
        if (kind === 'boolean') return `${head} t="b">${f}<v>${get(e, 'office:boolean-value') === 'true' ? 1 : 0}</v></c>`
        const bits = bitsOf(e, odf), t = bits.map((q) => q.t).join('').replace(/^Err:5\d\d$/, (q) => (get(e, 'calcext:value-type') === 'error' ? '#VALUE!' : q)), url = bits.find((q) => q.url)?.url
        if (url && /^(https?|mailto):/i.test(url)) links.push(`<hyperlink ref="${at}" r:id="${rel(list, 'hyperlink', url, true)}"/>`)
        if (ERROR.test(t) && (f || get(e, 'calcext:value-type') === 'error')) return `${head} t="e">${f}<v>${t}</v></c>`
        if (f) return `${head} t="str">${f}<v>${esc((e.getAttribute('office:string-value') ?? t).slice(0, 32767))}</v></c>`
        if (!t) return `${head}/>`
        if (bits.some((q) => q.way)) { const n = looks.names[s] ?? 'Default', base = odf.full('table-cell', n, 'content', 'text'), size = odf.size('table-cell', n, 'content', pts(odf.full('table-cell', '', 'content', 'text')['fo:font-size']) ?? 10); return `${head} t="inlineStr"><is>${bits.map((q) => { const p = { ...base, ...q.way }, z = q.way?.['fo:font-size']; return `<r>${fontXml('rPr', p, odf, z?.endsWith('%') ? (size * parseFloat(z)) / 100 : pts(z) ?? size)}<t xml:space="preserve">${esc(q.t)}</t></r>` }).join('')}</is></c>` }
        return `${head} t="inlineStr"><is><t xml:space="preserve">${esc(t.slice(0, 32767))}</t></is></c>`
      }
      const shown = said || kidsOf.some((c) => c.n < 200 && (get(c.el, 'table:style-name') || c.el.hasAttribute('table:number-columns-spanned'))) || height !== usual || hide(row.el) || (own && own !== 'Default'), most = said ? row.n : Math.min(row.n, row === tail && row.n > 500 ? 0 : 500), level = row.in.filter((x) => x.nodeName === 'table:table-row-group').length
      if (!shown && !kidsOf.some((c) => kids(c.el).length)) continue
      for (let q = 0; q < most && row.at + q < 1048576; q++) {
        const r = row.at + q, { x, style } = body(r)
        if (!x && !style && height === usual && !hide(row.el) && !level) continue
        rows.push(`<row r="${r + 1}" v:o="${r}"${height ? ` ht="${+height.toFixed(3)}"${optimal ? '' : ' customHeight="1"'}` : ''}${hide(row.el) ? ' hidden="1"' : ''}${style ? ` s="${style}" customFormat="1"` : ''}${level ? ` outlineLevel="${Math.min(7, level)}"` : ''}>${x}</row>`)
      }
    }
    // ---- what stands around the cells
    const own = odf.full('table', get(g.el, 'table:style-name'), 'content', 'table'), tint = hex(own['tableooo:tab-color'] ?? own['table:tab-color']), v = views.of(g.name), fx = v.HorizontalSplitMode === '2' ? +v.HorizontalSplitPosition || 0 : 0, fy = v.VerticalSplitMode === '2' ? +v.VerticalSplitPosition || 0 : 0
    const pane = fx || fy ? `<pane${fx ? ` xSplit="${fx}"` : ''}${fy ? ` ySplit="${fy}"` : ''} topLeftCell="${colName(fx)}${fy + 1}" activePane="${fx && fy ? 'bottomRight' : fx ? 'topRight' : 'bottomLeft'}" state="frozen"/>` : ''
    const filter = filterOf(o, g, called), rules = rulesOf(o, g, looks, called, gi), valid = [...checks].map(([n, l]) => checkOf(o.checks.get(n)!, n, l, called, g.called)).join('')
    const shapes = kids(g.el).find((e) => e.nodeName === 'table:shapes'); for (const e of kids(shapes)) if (DRAWN.test(e.nodeName)) draws.push({ el: e, r: -1, c: -1 })
    let drawing = ''
    if (draws.length) {
      const path = `xl/drawings/drawing${gi + 1}.xml`, dr: string[] = [], parts = draws.map((d, i) => ({ d, i, z: +(get(d.el, 'draw:z-index') || i) })).sort((a, b) => a.z - b.z)
      const sized = (i: number, runs: Run[], k: 'col' | 'row') => { const q = runAt(runs, i); return q ? (hide(q.el) ? 0 : k === 'col' ? pts(odf.full('table-column', get(q.el, 'table:style-name'), 'content', 'col')['style:column-width']) ?? 64 : tall(q.el) ?? usual) : k === 'col' ? 64 : usual }
      const xml = parts.map(({ d }) => drawnIn(d.el, d.r, d.c, o, { col: (i) => sized(i, g.cols, 'col'), row: (i) => sized(i, g.rows, 'row') }, called, {
        picture: (b2, name) => { const ext = name.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '') || kindOf(b2), p = `xl/media/image${++media}.${ext}`; files[p] = b2; if (!types.some((t) => t.includes(`Extension="${ext}"`))) types.push(`<Default Extension="${ext}" ContentType="${mime('a.' + ext)}"/>`); return rel(dr, 'image', `../media/image${media}.${ext}`) },
        chart: (x, n) => { const p = `xl/charts/chart${++charts}.xml`; files[p] = x; o.charts.set(n, p); types.push(`<Override PartName="/${p}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`); return rel(dr, 'chart', `../charts/chart${charts}.xml`) },
      })).join('')
      if (xml) { files[path] = `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:v="${VEIN}">${xml}</xdr:wsDr>`; types.push(`<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`); drawing = `<drawing r:id="${rel(list, 'drawing', `../drawings/drawing${gi + 1}.xml`)}"/>`; rels(path, dr) }
    }
    if (notes.length) { const p = `xl/comments${gi + 1}.xml`; files[p] = `<comments xmlns="${NS.s}" xmlns:v="${VEIN}"><authors><author/></authors><commentList>${notes.join('')}</commentList></comments>`; types.push(`<Override PartName="/${p}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>`); rel(list, 'comments', `../comments${gi + 1}.xml`) }
    files[g.file] = `<worksheet xmlns="${NS.s}" xmlns:r="${NS.r}" xmlns:v="${VEIN}">${tint ? `<sheetPr><tabColor rgb="${tint}"/></sheetPr>` : ''}<sheetViews><sheetView${v.ShowGrid === 'false' ? ' showGridLines="0"' : ''}${/^rl/.test(own['style:writing-mode'] ?? '') ? ' rightToLeft="1"' : ''}${+v.ZoomValue && v.ZoomValue !== '100' ? ` zoomScale="${v.ZoomValue}"` : ''}${views.active === g.name || (!views.active && !gi) ? ' tabSelected="1"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="${+usual.toFixed(3)}"${wide ? ` defaultColWidth="${(wide / digit).toFixed(4)}"` : ''}/>${cols.length ? `<cols>${cols.join('')}</cols>` : ''}<sheetData>${rows.join('')}</sheetData>${filter.xml}${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}${rules}${valid ? `<dataValidations>${valid}</dataValidations>` : ''}${links.length ? `<hyperlinks>${links.join('')}</hyperlinks>` : ''}${drawing}</worksheet>`
    rels(g.file, list)
    const print = get(g.el, 'table:print-ranges').match(/(?:'(?:[^']|'')*'|[^\s'])+/g)?.map((p) => placeIn(p, called)).filter((p) => p && !p.includes('#REF')) as string[] | undefined
    if (print?.length) names.push(`<definedName name="_xlnm.Print_Area" localSheetId="${gi}">${esc(print.map((p) => p.replace(/^(.*!)?(.*)$/, (_, s, a) => (s ?? quoted(g.called) + '!') + a.replace(/\$?([A-Z]+)\$?(\d+)/g, '$$$1$$$2'))).join(','))}</definedName>`)
    for (const e of kids(kids(g.el).find((k) => k.nodeName === 'table:named-expressions'))) name(e, gi)
  })
  function name(e: Element, at = -1) {
    const n = get(e, 'table:name'), t = e.nodeName === 'table:named-range' ? placeIn(get(e, 'table:cell-range-address'), called) : formulaIn(get(e, 'table:expression'), called)
    if (!n || !t) return; o.named.push(e); names.push(`<definedName xmlns:v="${VEIN}" name="${esc(n)}"${at >= 0 ? ` localSheetId="${at}"` : ''} v:o="${o.named.length - 1}">${esc(t)}</definedName>`)
  }
  for (const e of kids(kids(odf.body).find((k) => k.nodeName === 'table:named-expressions'))) name(e)
  const off = (g: Grid) => odf.full('table', get(g.el, 'table:style-name'), 'content', 'table')['table:display'] === 'false', all = grids.every(off)
  const wb: string[] = grids.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`); wb.push(`<Relationship Id="rId${wb.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`)
  files['xl/workbook.xml'] = `<workbook xmlns="${NS.s}" xmlns:r="${NS.r}" xmlns:v="${VEIN}">${old ? '<workbookPr date1904="1"/>' : ''}<bookViews><workbookView activeTab="${Math.max(0, grids.findIndex((g) => g.name === views.active))}"/></bookViews><sheets>${grids.map((g, i) => `<sheet name="${esc(g.called)}" sheetId="${i + 1}"${off(g) && !(all && !i) ? ' state="hidden"' : ''} r:id="rId${i + 1}" v:o="${i}"/>`).join('')}</sheets>${names.length ? `<definedNames>${names.join('')}</definedNames>` : ''}</workbook>`
  files['xl/_rels/workbook.xml.rels'] = `<Relationships xmlns="${NS.rel}">${wb.join('')}</Relationships>`
  files['xl/styles.xml'] = looks.xml()
  files['_rels/.rels'] = `<Relationships xmlns="${NS.rel}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
  const S = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
  files['[Content_Types].xml'] = `<Types xmlns="${NS.ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.filter((t) => t.startsWith('<Def')).join('')}<Override PartName="/xl/workbook.xml" ContentType="${S}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${S}styles+xml"/>${grids.map((g) => `<Override PartName="/${g.file}" ContentType="${S}worksheet+xml"/>`).join('')}${types.filter((t) => t.startsWith('<Over')).join('')}</Types>`
  const z = new Package(EMPTYZIP); for (const [p, s] of Object.entries(files)) z.put(p, typeof s === 'string' ? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + s : s)
  o.pivots = pilots(odf); o.xlsx = pivotsIn(z, o.pivots, called, (e, n) => e.setAttributeNS(VEIN, 'v:o', String(n)), (s, r, c) => { const g = grids.find((q) => q.called === s), row = g && runAt(g.rows, r)?.el, e = row && runAt(cellsOf(row), c)?.el; return kids(e).filter((k) => k.nodeName === 'text:p').map((k) => k.textContent ?? '').join('\n') }).pack(); return o
}
/** The pivot tables of a file, in their order. */
export const pilots = (o: Odf): Element[] => kids(kids(o.body).find((k) => k.nodeName === 'table:data-pilot-tables')).filter((k) => k.nodeName === 'table:data-pilot-table')
/** A zip with nothing in it. */
const EMPTYZIP = new Uint8Array([0x50, 0x4b, 5, 6, ...Array(18).fill(0)])
const kindOf = (b: Uint8Array) => (b[0] === 0x89 ? 'png' : b[0] === 0xff ? 'jpg' : b[0] === 0x47 ? 'gif' : b[0] === 0x42 ? 'bmp' : b[0] === 0x3c ? 'svg' : 'bin')

/** What the settings say about each sheet: frozen rows, zoom, which one is open. */
export function viewsOf(o: Odf): { of(name: string): Record<string, string>; active: string } {
  const d = o.zip.has('settings.xml') ? o.zip.xml('settings.xml') : null, by = new Map<string, Record<string, string>>(), items = (e: Element) => Object.fromEntries(kids(e).filter((k) => k.nodeName === 'config:config-item').map((k) => [get(k, 'config:name'), k.textContent ?? ''])); let active = '', all: Record<string, string> = {}
  if (d) for (const m of d.getElementsByTagName('config:config-item-map-named')) if (get(m, 'config:name') === 'Tables') { for (const e of kids(m)) by.set(get(e, 'config:name'), items(e)); all = items(m.parentElement!); active = all.ActiveTable ?? '' }
  return { of: (n) => ({ ...(all.ShowGrid ? { ShowGrid: all.ShowGrid } : {}), ...(all.ZoomValue && !by.get(n)?.ZoomValue ? { ZoomValue: all.ZoomValue } : {}), ...by.get(n) }), active }
}

const OPS: Record<string, string> = { '=': '', '!=': 'notEqual', '<': 'lessThan', '<=': 'lessThanOrEqual', '>': 'greaterThan', '>=': 'greaterThanOrEqual' }
/** The one filter of a sheet that shows its buttons. */
function filterOf(o: Origin, g: Grid, called: Called): { xml: string } {
  const mine = kids(kids(o.odf.body).find((e) => e.nodeName === 'table:database-ranges')).filter((e) => { const p = placeIn(get(e, 'table:target-range-address'), called); return p && (p.startsWith(quoted(g.called) + '!')) && (get(e, 'table:display-filter-buttons') === 'true' || kids(e).some((k) => k.nodeName === 'table:filter')) })
  const e = mine.find((x) => kids(x).some((k) => k.nodeName === 'table:filter')) ?? mine.find((x) => /^__Anon/.test(get(x, 'table:name'))) ?? mine[0]; if (!e) return { xml: '' }
  o.filters.set(g.name, e); const at = placeIn(get(e, 'table:target-range-address'), called)!.split('!')[1], by = new Map<string, Element[]>()
  const walk = (x: Element, or: boolean) => { for (const k of kids(x)) if (/^table:filter-(and|or)$/.test(k.nodeName)) walk(k, k.localName === 'filter-or'); else if (k.nodeName === 'table:filter-condition') { const f = get(k, 'table:field-number'); by.set(f, [...(by.get(f) ?? []), k]); if (or) k.setAttribute('v-or', '1') } }
  const f = kids(e).find((k) => k.nodeName === 'table:filter'); if (f) walk(f, false)
  let xml = ''
  for (const [n, l] of [...by].sort((a, b) => +a[0] - +b[0])) {
    const or = l[0].hasAttribute('v-or'), v = (k: Element) => get(k, 'table:value'), op = (k: Element) => get(k, 'table:operator'), sets = l.flatMap((k) => kids(k).filter((s) => s.localName === 'filter-set-item').map((s) => get(s, 'table:value')))
    const values = sets.length ? sets : l.every((k) => op(k) === '=') && (l.length === 1 || or) ? l.map(v) : null
    if (values) { const some = values.filter((x) => x !== ''); xml += `<filterColumn colId="${n}"><filters${some.length < values.length ? ' blank="1"' : ''}>${some.map((x) => `<filter val="${esc(x)}"/>`).join('')}</filters></filterColumn>`; continue }
    const c = l.slice(0, 2).map((k) => { const q = op(k), x = v(k), word = { contains: `*${x}*`, '!contains': `*${x}*`, 'begins-with': `${x}*`, 'begins': `${x}*`, '!begins-with': `${x}*`, 'ends-with': `*${x}`, '!ends-with': `*${x}` }[q]; return word ? { o: q[0] === '!' ? 'notEqual' : '', v: word } : q === 'empty' ? { o: '', v: '' } : q === '!empty' ? { o: 'notEqual', v: '' } : OPS[q] === undefined ? null : { o: OPS[q], v: x } }).filter(Boolean) as { o: string; v: string }[]
    if (c.length) xml += `<filterColumn colId="${n}"><customFilters${!or && c.length > 1 ? ' and="1"' : ''}>${c.map((x) => `<customFilter${x.o ? ` operator="${x.o}"` : ''} val="${esc(x.v)}"/>`).join('')}</customFilters></filterColumn>`
  }
  for (const l of by.values()) for (const k of l) k.removeAttribute('v-or')
  return { xml: `<autoFilter ref="${at.replace(/\$/g, '')}">${xml}</autoFilter>` }
}

/** The parts between the semicolons of a call, whatever stands in quotes, brackets and braces. */
export function argsOf(s: string): string[] { const out = ['']; let deep = 0, q = ''; for (const c of s) { if (q) { if (c === q) q = '' } else if (c === '"' || c === "'") q = c; else if (/[([{]/.test(c)) deep++; else if (/[)\]}]/.test(c)) deep--; else if (c === ';' && !deep) { out.push(''); continue } out[out.length - 1] += c } return out.map((x) => x.trim()) }
const text = (s: string) => (/^".*"$/s.test(s) ? s.slice(1, -1).replace(/""/g, '"') : s)
export const COND = /^(?:(formula-is|between|not-between|begins-with|ends-with|contains-text|not-contains-text|top-elements|bottom-elements|top-percent|bottom-percent)\((.*)\)|(duplicate|unique|above-average|below-average|above-equal-average|below-equal-average|is-error|is-no-error)|(!=|<>|<=|>=|=|<|>)(.*))$/s
const DAYS: Record<string, string> = { today: 'today', yesterday: 'yesterday', tomorrow: 'tomorrow', 'last-7-days': 'last7Days', 'this-week': 'thisWeek', 'last-week': 'lastWeek', 'next-week': 'nextWeek', 'this-month': 'thisMonth', 'last-month': 'lastMonth', 'next-month': 'nextMonth' }
export const DAYS_OUT = Object.fromEntries(Object.entries(DAYS).map(([a, b]) => [b, a]))
/** The rules that color cells. LibreOffice lists them in the sheet, older programs in the styles of the cells. */
function rulesOf(o: Origin, g: Grid, looks: Looks, called: Called, gi: number): string {
  const box = kids(g.el).find((e) => e.nodeName === 'calcext:conditional-formats'); let n = 0, out = ''
  const one = (type: string, a: string, inside: string, el: Element) => { o.rules.push(el); return `<cfRule type="${type}" priority="${++n + gi * 0}"${a} v:o="${o.rules.length - 1}">${inside}</cfRule>` }, f = (s: string) => `<formula>${esc(formulaIn(s, called))}</formula>`
  const cond = (v: string, style: string, el: Element, top: string): string => {
    const m = COND.exec(v.trim()); if (!m) return ''; const dx = ` dxfId="${looks.rule(style)}"`, a = argsOf(m[2] ?? ''), word = (op: string, t: string, fx: string) => one(op === 'notContains' ? 'notContainsText' : op, `${dx} operator="${op}" text="${esc(t)}"`, `<formula>${esc(fx)}</formula>`, el), q = (t: string) => `"${t.replace(/"/g, '""')}"`
    switch (m[1] ?? m[3] ?? 'op') {
      case 'formula-is': return one('expression', dx, f(m[2]), el)
      case 'between': case 'not-between': return one('cellIs', `${dx} operator="${m[1] === 'between' ? 'between' : 'notBetween'}"`, f(a[0]) + f(a[1] ?? '0'), el)
      case 'begins-with': { const t = text(a[0]); return word('beginsWith', t, `LEFT(${top},${t.length})=${q(t)}`) }
      case 'ends-with': { const t = text(a[0]); return word('endsWith', t, `RIGHT(${top},${t.length})=${q(t)}`) }
      case 'contains-text': { const t = text(a[0]); return word('containsText', t, `NOT(ISERROR(SEARCH(${q(t)},${top})))`) }
      case 'not-contains-text': { const t = text(a[0]); return word('notContains', t, `ISERROR(SEARCH(${q(t)},${top}))`) }
      case 'top-elements': case 'bottom-elements': case 'top-percent': case 'bottom-percent': return one('top10', `${dx} rank="${+a[0] || 10}"${m[1]!.startsWith('bottom') ? ' bottom="1"' : ''}${m[1]!.endsWith('percent') ? ' percent="1"' : ''}`, '', el)
      case 'duplicate': case 'unique': return one(m[3] + 'Values', dx, '', el)
      case 'is-error': return one('containsErrors', dx, `<formula>ISERROR(${top})</formula>`, el); case 'is-no-error': return one('notContainsErrors', dx, `<formula>NOT(ISERROR(${top}))</formula>`, el)
      case 'op': return one('cellIs', `${dx} operator="${{ '=': 'equal', '!=': 'notEqual', '<>': 'notEqual', '<': 'lessThan', '<=': 'lessThanOrEqual', '>': 'greaterThan', '>=': 'greaterThanOrEqual' }[m[4]]}"`, f(m[5]), el)
      default: return one('aboveAverage', `${dx}${m[3]!.startsWith('below') ? ' aboveAverage="0"' : ''}${m[3]!.includes('equal') ? ' equalAverage="1"' : ''}`, '', el)
    }
  }
  const rgb = (e: Element, k: string, or = '#000000') => 'FF' + (get(e, k) || or).replace('#', '').slice(0, 6).toUpperCase(), vo = (e: Element, gte = true) => { const t = get(e, 'calcext:type'), v = get(e, 'calcext:value'), k = ({ minimum: 'min', maximum: 'max', number: 'num', percent: 'percent', percentile: 'percentile', formula: 'formula', 'auto-minimum': 'min', 'auto-maximum': 'max' } as Record<string, string>)[t] ?? 'num'; return `<cfvo type="${k}"${/^m/.test(k) ? '' : ` val="${esc(k === 'formula' ? formulaIn(v, called) : v)}"`}${gte ? '' : ' gte="0"'}/>` }
  for (const c of kids(box)) {
    const places = (get(c, 'calcext:target-range-address').match(/(?:'(?:[^']|'')*'|[^\s'])+/g) ?? []).map((p) => placeIn(p, called)?.split('!').pop()).filter((p): p is string => !!p && !p.includes('#')), sq = places.map((p) => p.replace(/^(\w+):\1$/, '$1')).join(' '); if (!sq) continue
    let x = ''; const top = sq.split(/[ :]/)[0]
    for (const e of kids(c)) {
      if (e.nodeName === 'calcext:condition') x += cond(get(e, 'calcext:value'), get(e, 'calcext:apply-style-name'), e, top)
      else if (e.nodeName === 'calcext:date-is') x += one('timePeriod', ` dxfId="${looks.rule(get(e, 'calcext:style'))}" timePeriod="${DAYS[get(e, 'calcext:date')] ?? 'today'}"`, `<formula>FLOOR(${top},1)=TODAY()</formula>`, e)
      else if (e.nodeName === 'calcext:color-scale') { const l = kids(e).slice(0, 3); if (l.length > 1) x += one('colorScale', '', `<colorScale>${l.map((k) => vo(k)).join('')}${l.map((k) => `<color rgb="${rgb(k, 'calcext:color')}"/>`).join('')}</colorScale>`, e) }
      else if (e.nodeName === 'calcext:data-bar') { const l = kids(e).slice(0, 2); if (l.length > 1) x += one('dataBar', '', `<dataBar${get(e, 'calcext:show-value') === 'false' ? ' showValue="0"' : ''}>${l.map((k) => vo(k)).join('')}<color rgb="${rgb(e, 'calcext:positive-color', '#638ec6')}"/></dataBar>`, e) }
      else if (e.nodeName === 'calcext:icon-set') { const l = kids(e); if (l.length > 2) x += one('iconSet', '', `<iconSet iconSet="${esc(get(e, 'calcext:icon-set-type') || '3Arrows')}"${get(e, 'calcext:show-value') === 'false' ? ' showValue="0"' : ''}>${l.map((k) => vo(k)).join('')}</iconSet>`, e) }
    }
    if (x) out += `<conditionalFormatting sqref="${sq}">${x}</conditionalFormatting>`
  }
  if (box) return out
  // By the styles: each style with conditions, on all the cells that wear it.
  const worn = new Map<string, [number, number, number, number][]>(), maps = new Map<string, Element[]>(), mapsOf = (s: string) => { let l = maps.get(s); if (!l) { l = o.odf.chain('table-cell', s, 'content').map((x) => kids(x.el).filter((e) => e.nodeName === 'style:map')).find((x) => x.length) ?? []; maps.set(s, l) } return l }
  for (const r of g.rows) for (const c of cellsOf(r.el)) { const s = get(c.el, 'table:style-name') || get(r.el, 'table:default-cell-style-name') || get(runAt(g.cols, c.at)?.el, 'table:default-cell-style-name'); if (!s || !mapsOf(s).length) continue; const l = worn.get(s) ?? worn.set(s, []).get(s)!, q = l.find((x) => x[2] === r.at - 1 && x[1] === c.at && x[3] === c.at + c.n - 1); if (q) q[2] = r.at + r.n - 1; else l.push([r.at, c.at, r.at + r.n - 1, c.at + c.n - 1]) }
  for (const [s, l] of worn) {
    const sq = l.map((p) => `${colName(p[1])}${p[0] + 1}:${colName(p[3])}${p[2] + 1}`).join(' '); let x = ''
    for (const m of mapsOf(s)) { const v = get(m, 'style:condition').replace(/^cell-content\(\)\s*/, '').replace(/^cell-content-is-(not-)?between/, (_, no) => (no ? 'not-between' : 'between')).replace(/^is-true-formula/, 'formula-is'); x += cond(v, get(m, 'style:apply-style-name'), m, sq.split(':')[0]) }
    if (x) out += `<conditionalFormatting sqref="${sq}">${x}</conditionalFormatting>`
  }
  return out
}

const KINDS: [RegExp, string][] = [[/^cell-content-is-whole-number\(\)/, 'whole'], [/^cell-content-is-decimal-number\(\)/, 'decimal'], [/^cell-content-is-date\(\)/, 'date'], [/^cell-content-is-time\(\)/, 'time'], [/^cell-content-is-text\(\)/, 'any']]
/** What may be typed into cells. */
function checkOf(e: Element, name: string, places: [number, number, number, number][], called: Called, sheet: string): string {
  let c = get(e, 'table:condition').replace(/^\w+:/, '').trim(), type = 'any', op = '', fs: string[] = []
  const list = /^cell-content-is-in-list\((.*)\)$/s.exec(c), free = /^is-true-formula\((.*)\)$/s.exec(c), len = /^cell-content-text-length(-is-between|-is-not-between)?\(\s*(.*)$/s.exec(c)
  if (list) { type = 'list'; const a = argsOf(list[1]); fs = [a.every((x) => /^"/.test(x)) ? `"${a.map((x) => text(x)).join(',').replace(/"/g, '""')}"` : formulaIn(list[1], called)] }
  else if (free) { type = 'custom'; fs = [formulaIn(free[1], called)] }
  else {
    const k = KINDS.find(([r]) => r.test(c)); if (k) { type = k[1]; c = c.replace(k[0], '').replace(/^\s*and\s*/, '') }
    if (len) { type = 'textLength'; c = len[1] ? `cell-content${len[1]}(${len[2]}` : `cell-content()${len[2].replace(/^\)/, '')}` }
    const two = /^cell-content-is-(not-)?between\((.*)\)$/s.exec(c), one = /^cell-content\(\)\s*(!=|<=|>=|=|<|>)(.*)$/s.exec(c)
    if (two) { op = two[1] ? 'notBetween' : 'between'; fs = argsOf(two[2]).map((x) => formulaIn(x, called)) } else if (one) { op = { '=': 'equal', '!=': 'notEqual', '<': 'lessThan', '<=': 'lessThanOrEqual', '>': 'greaterThan', '>=': 'greaterThanOrEqual' }[one[1]]!; fs = [formulaIn(one[2], called)] } else if (!len && k) type = 'any'
  }
  const help = kids(e).find((k) => k.nodeName === 'table:help-message'), bad = kids(e).find((k) => k.nodeName === 'table:error-message'), words = (m: Element | undefined) => kids(m).filter((p) => p.nodeName === 'text:p').map((p) => p.textContent).join('\n'), on = (m: Element | undefined) => get(m, 'table:display') === 'true'
  const a: [string, string][] = [['type', type === 'any' ? '' : type], ['operator', op === 'between' ? '' : op], ['errorStyle', ({ warning: 'warning', information: 'information' } as Record<string, string>)[get(bad, 'table:message-type')] ?? ''], ['allowBlank', get(e, 'table:allow-empty-cell') === 'false' ? '' : '1'], ['showDropDown', type === 'list' && /^(none|no)$/.test(get(e, 'table:display-list')) ? '1' : ''], ['showInputMessage', on(help) ? '1' : ''], ['showErrorMessage', on(bad) ? '1' : ''], ['errorTitle', get(bad, 'table:title')], ['error', words(bad)], ['promptTitle', get(help, 'table:title')], ['prompt', words(help)]]
  return `<dataValidation${a.filter(([, v]) => v).map(([k, v]) => ` ${k}="${esc(v)}"`).join('')} v:o="${esc(name)}" sqref="${places.map(([r, c2, r2, d]) => (r === r2 && c2 === d ? `${colName(c2)}${r + 1}` : `${colName(c2)}${r + 1}:${colName(d)}${r2 + 1}`)).join(' ')}">${fs.slice(0, 2).map((f, i) => `<formula${i + 1}>${esc(f)}</formula${i + 1}>`).join('')}</dataValidation>`
}

// ---- drawings

interface Lent { picture(b: Uint8Array, name: string): string; chart(xml: string, n: number): string }
export const EMU = 12700
const num = (v: number) => Math.round(v * EMU)
function drawnIn(e: Element, r: number, c: number, o: Origin, z: { col(i: number): number; row(i: number): number }, called: Called, lend: Lent): string {
  const odf = o.odf, n = o.draws.push(e) - 1, L = (k: string) => pts(get(e, k)) ?? 0, mark = ` v:o="${n}"`
  let x = L('svg:x'), y = L('svg:y'), w = L('svg:width'), hh = L('svg:height'), flip = ''
  if (/^draw:(line|connector|measure)$/.test(e.nodeName)) { const a = [L('svg:x1'), L('svg:y1'), L('svg:x2'), L('svg:y2')]; x = Math.min(a[0], a[2]); y = Math.min(a[1], a[3]); w = Math.abs(a[2] - a[0]); hh = Math.abs(a[3] - a[1]); if (a[0] > a[2]) flip += ' flipH="1"'; if (a[1] > a[3]) flip += ' flipV="1"' }
  const turn = /rotate\s*\(\s*(-?[\d.]+)\s*\)/.exec(get(e, 'draw:transform')), move = /translate\s*\(\s*(-?[\d.]+\w*)[\s,]+(-?[\d.]+\w*)\s*\)/.exec(get(e, 'draw:transform')); let rot = 0
  if (turn) { const t = parseFloat(turn[1]); rot = -t; const mx = pts(move?.[1]) ?? 0, my = pts(move?.[2]) ?? 0, cx = mx + (w / 2) * Math.cos(t) + (hh / 2) * Math.sin(t), cy = my - (w / 2) * Math.sin(t) + (hh / 2) * Math.cos(t); x = cx - w / 2; y = cy - hh / 2 } else if (move) { x += pts(move[1]) ?? 0; y += pts(move[2]) ?? 0 }
  if (e.nodeName === 'draw:g' && !w) { const box = kids(e).map((k) => [pts(get(k, 'svg:x')) ?? 0, pts(get(k, 'svg:y')) ?? 0, pts(get(k, 'svg:width')) ?? 0, pts(get(k, 'svg:height')) ?? 0]).filter((b) => b[2] || b[3]); if (!box.length) return ''; x = Math.min(...box.map((b) => b[0])); y = Math.min(...box.map((b) => b[1])); w = Math.max(...box.map((b) => b[0] + b[2])) - x; hh = Math.max(...box.map((b) => b[1] + b[3])) - y }
  // From the edge of its cell, or of the sheet, to a cell and a distance into it.
  const spot = (c0: number, r0: number, dx: number, dy: number) => { let a = c0, b = r0; while (dx < 0 && a > 0) dx += z.col(--a); while (dy < 0 && b > 0) dy += z.row(--b); dx = Math.max(0, dx); dy = Math.max(0, dy); while (a < 16383 && dx >= z.col(a) && dx > 0) dx -= z.col(a++); while (b < 1048575 && dy >= z.row(b) && dy > 0) dy -= z.row(b++); return `<xdr:col>${a}</xdr:col><xdr:colOff>${num(dx)}</xdr:colOff><xdr:row>${b}</xdr:row><xdr:rowOff>${num(dy)}</xdr:rowOff>` }
  const ext = `cx="${num(w)}" cy="${num(hh)}"`, free = r < 0, tied = !free && e.hasAttribute('table:end-cell-address'), wrap = (inside: string) => (free ? `<xdr:absoluteAnchor><xdr:pos x="${num(x)}" y="${num(y)}"/><xdr:ext ${ext}/>${inside}<xdr:clientData/></xdr:absoluteAnchor>` : tied && !rot ? `<xdr:twoCellAnchor><xdr:from>${spot(c, r, x, y)}</xdr:from><xdr:to>${spot(c, r, x + w, y + hh)}</xdr:to>${inside}<xdr:clientData/></xdr:twoCellAnchor>` : `<xdr:oneCellAnchor><xdr:from>${spot(c, r, x, y)}</xdr:from><xdr:ext ${ext}/>${inside}<xdr:clientData/></xdr:oneCellAnchor>`)
  const name = esc(get(e, 'draw:name') || 'Shape ' + (n + 1)), props = (k: string) => `<xdr:nv${k}Pr><xdr:cNvPr id="${n + 2}" name="${name}"/>`, xfrm = `<a:xfrm${rot ? ` rot="${Math.round(((((rot * 180) / Math.PI) % 360) + 360) % 360 * 60000)}"` : ''}${flip}><a:off x="0" y="0"/><a:ext ${ext}/></a:xfrm>`
  const g = odf.full('graphic', get(e, 'draw:style-name'), 'content', 'graf'), ink = (v: string) => `<a:solidFill><a:srgbClr val="${v.replace('#', '').slice(0, 6).toUpperCase()}"/></a:solidFill>`
  const image = (q: Element | undefined): string => { const p = get(q, 'xlink:href').replace(/^\.\//, ''); let b = odf.zip.has(p) ? odf.zip.files[p] : undefined; const raw = kid(q, 'binary-data')?.textContent; if (!b && raw) try { b = Uint8Array.from(atob(raw.replace(/\s/g, '')), (ch) => ch.charCodeAt(0)) } catch { b = undefined } if (!b?.length) return ''; const id = lend.picture(b, /\.\w+$/.test(p) ? p : 'a.' + (kindOf(b) === 'bin' ? 'wmf' : kindOf(b))); return wrap(`<xdr:pic${mark}>${props('Pic')}<xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr>${xfrm}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>`) }
  if (e.nodeName === 'draw:frame') {
    const ob = kids(e).find((k) => k.nodeName === 'draw:object'), pics = kids(e).filter((k) => k.nodeName === 'draw:image'), best = pics.find((k) => /\.(png|jpe?g|gif|webp|bmp)$/i.test(get(k, 'xlink:href'))) ?? pics[0]
    if (ob) {
      const p = get(ob, 'xlink:href').replace(/^\.\//, '').replace(/\/$/, '') + '/content.xml', d = odf.zip.has(p) ? odf.zip.xml(p) : null, ch = d && kid(kid(d.documentElement, 'body'), 'chart')
      if (ch) { const model = chartIn(Odf.inside(d!, odf), called), x2 = new DOMParser().parseFromString(EMPTY, 'application/xml'); if (model) { write(x2, null, model, (q) => q, () => []); const id = lend.chart(new XMLSerializer().serializeToString(x2.documentElement), n); return wrap(`<xdr:graphicFrame macro=""${mark}>${props('GraphicFrame')}<xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext ${ext}/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${id}"/></a:graphicData></a:graphic></xdr:graphicFrame>`) } }
    }
    if (best) return image(best)
  }
  const box = kids(e).find((k) => k.nodeName === 'draw:text-box') ?? e, ps = (box === e ? kids(e) : kids(box)).filter((k) => k.nodeName === 'text:p' || k.nodeName === 'text:list'), lines = ps.flatMap((p) => (p.nodeName === 'text:list' ? [...p.getElementsByTagName('text:p')] : [p]))
  const fill = g['draw:fill'] === 'none' ? '' : g['draw:fill'] === 'gradient' ? get(odf.extra.get('gradient/' + g['draw:fill-gradient-name']), 'draw:start-color') || g['draw:fill-color'] : g['draw:fill'] === undefined && e.nodeName === 'draw:frame' ? '' : g['draw:fill-color'] ?? (e.nodeName === 'draw:frame' ? '' : '#729fcf'), stroke = g['draw:stroke'] === 'none' || (g['draw:stroke'] === undefined && e.nodeName === 'draw:frame') ? '' : g['svg:stroke-color'] ?? '#3465a4'
  const geo = kids(e).find((k) => k.nodeName === 'draw:enhanced-geometry'), kind = get(geo, 'draw:type'), prst = /^draw:(line|connector|measure)$/.test(e.nodeName) ? 'line' : /^draw:(ellipse|circle)$/.test(e.nodeName) || /ellipse|ring|circle/.test(kind) ? 'ellipse' : /round/.test(kind) || (pts(get(e, 'draw:corner-radius')) ?? 0) > 0 ? 'roundRect' : /^ooxml-(\w+)$/.test(kind) ? kind.slice(6) : 'rect'
  const base = odf.full('graphic', get(e, 'draw:style-name'), 'content', 'text'), para = (p: Element) => { const s = get(p, 'text:style-name') || get(e, 'draw:text-style-name'), pt = { ...base, ...odf.full('paragraph', s, 'content', 'text') }, al = (s ? odf.full('paragraph', s, 'content', 'para') : {})['fo:text-align'] ?? odf.full('graphic', get(e, 'draw:style-name'), 'content', 'para')['fo:text-align']
    return `<a:p><a:pPr algn="${{ center: 'ctr', end: 'r', right: 'r', justify: 'just' }[al ?? ''] ?? 'l'}"/>${bitsOf({ childNodes: [p], children: [p] } as unknown as Element, odf).map((b) => { const t = { ...pt, ...b.way }, c2 = hex(t['fo:color']); return b.t === '\n' ? '<a:br/>' : `<a:r><a:rPr lang="en-US" sz="${Math.round((pts(t['fo:font-size']) ?? 12) * 100)}"${t['fo:font-weight'] === 'bold' ? ' b="1"' : ''}${t['fo:font-style'] === 'italic' ? ' i="1"' : ''}>${c2 ? ink(c2.slice(2)) : ''}</a:rPr><a:t>${esc(b.t)}</a:t></a:r>` }).join('')}</a:p>` }
  return wrap(`<xdr:sp macro="" textlink=""${mark}>${props('Sp')}<xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr>${xfrm}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${fill && prst !== 'line' ? ink(fill) : '<a:noFill/>'}<a:ln w="${num(Math.max(0.25, pts(g['svg:stroke-width']) || 0.75))}">${stroke ? ink(stroke) : '<a:noFill/>'}</a:ln></xdr:spPr><xdr:txBody><a:bodyPr wrap="square" anchor="${{ middle: 'ctr', bottom: 'b' }[g['draw:textarea-vertical-align'] ?? ''] ?? 't'}"/><a:lstStyle/>${lines.map(para).join('') || '<a:p/>'}</xdr:txBody></xdr:sp>`)
}
