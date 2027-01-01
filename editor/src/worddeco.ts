/** How Word paragraphs, runs and tables look beyond what the editor lets one change: lines around them, shading, spacing of letters, the looks a table's style gives. All of it is CSS worked out from the file. */
import { att, kid, kids } from './ooxml'

const on = (e: Element | null) => (e ? !/^(0|false|off|none)$/.test(att(e, 'val') ?? '1') : null)
const pt8 = (e: Element) => Math.max(0.5, +(att(e, 'sz') ?? 4) / 8)
export const inkIn = (c: string | null, theme?: (n: string) => string | null, n?: string | null) => (c && c !== 'auto' && /^[0-9a-f]{6}$/i.test(c) ? '#' + c : (n && theme?.(n)) || 'currentColor')
/** Light words on dark ground, dark ones on light: what Word calls an automatic color. */
export const dark = (c: string) => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(c); return !!m && parseInt(m[1], 16) * 0.299 + parseInt(m[2], 16) * 0.587 + parseInt(m[3], 16) * 0.114 < 96 }
/** The color of a w:shd, or null when it has none. */
export function shade(e: Element | null): string | null {
  if (!e) return null
  const f = att(e, 'fill'), v = att(e, 'val') ?? 'clear', c = att(e, 'color'), fill = f && /^[0-9a-f]{6}$/i.test(f) ? '#' + f.toLowerCase() : null
  if (v === 'solid') return c && c !== 'auto' ? '#' + c.toLowerCase() : '#000000'
  const p = /^pct(\d+)$/.exec(v)
  if (p && +p[1]) { const k = +p[1] / (+p[1] > 100 ? 1000 : 100), a = c && c !== 'auto' ? c : '000000', b = fill?.slice(1) ?? 'ffffff'; return '#' + [0, 2, 4].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * k + parseInt(b.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, '0')).join('') }
  return fill
}
/** Lines and shading of a paragraph. They are painted as its background, so that the space before and after stays outside of them. */
export function paraDeco(p: Element | null): string {
  const b = kid(p, 'pBdr'), fill = shade(kid(p, 'shd')), pad: Record<string, number> = { top: 0, bottom: 0, left: 0, right: 0 }
  let s = ''
  for (const n of ['top', 'bottom', 'left', 'right']) {
    const e = kid(b, n) ?? (n === 'left' ? kid(b, 'start') : n === 'right' ? kid(b, 'end') : null), k = n[0].toUpperCase()
    if (!e) continue
    const v = att(e, 'val') ?? 'single'
    if (/^(nil|none)$/.test(v)) { s += `--b${k}:linear-gradient(transparent,transparent) 0 0/0 0 no-repeat;${/^[tb]/.test(n) ? `--b${n[0]}:0pt;` : ''}`; continue }
    const two = /double|thinThick|thickThin|triple/i.test(v), w = pt8(e) * (two ? 3 : 1), gap = +(att(e, 'space') ?? 0), c = inkIn(att(e, 'color')), flat = /top|bottom/.test(n), dir = flat ? '180deg' : '90deg', o = gap + w
    pad[n] = o
    const paint = two ? `linear-gradient(${dir},${c} 34%,transparent 34% 66%,${c} 66%)` : /dash/i.test(v) ? `repeating-linear-gradient(${flat ? '90deg' : '180deg'},${c} 0 5px,transparent 5px 8px)` : /dot/i.test(v) ? `repeating-linear-gradient(${flat ? '90deg' : '180deg'},${c} 0 ${w}pt,transparent ${w}pt ${w * 2.5}pt)` : `linear-gradient(${c},${c})`
    s += `--b${k}:${paint} ${flat ? `0 ${n === 'top' ? `${-o}pt` : `calc(100% + ${o}pt)`}/100% ${w}pt` : `${n === 'left' ? `${-o}pt` : `calc(100% + ${o}pt)`} 0/${w}pt 100%`} no-repeat content-box border-box;`
    if (flat) s += `--b${n[0]}:${o}pt;`
  }
  if (fill) s += `--bF:linear-gradient(${fill},${fill}) ${-pad.left}pt ${-pad.top}pt/calc(100% + ${pad.left + pad.right}pt) calc(100% + ${pad.top + pad.bottom}pt) no-repeat content-box border-box;${dark(fill) ? 'color:#fff;' : ''}`
  const f = kid(p, 'framePr')
  if (f) {
    const n = (k: string) => +(att(f, k) ?? 0) / 20, xs = att(f, 'xAlign'), drop = att(f, 'dropCap')
    if (drop && drop !== 'none') s += `float:left;margin-inline-end:${n('hSpace') || 2}pt;${drop === 'margin' ? 'position:absolute;right:100%;' : ''}`
    else if (att(f, 'wrap') !== 'none' && (n('w') || xs)) s += `${xs === 'center' ? 'margin-left:auto;margin-right:auto;' : `float:${/right|outside/.test(xs ?? '') ? 'right' : 'left'};clear:both;margin-left:${xs ? 0 : Math.max(0, n('x') - (att(f, 'hAnchor') === 'page' ? 72 : 0))}pt;`}${n('w') ? `width:${n('w')}pt;` : ''}`
  }
  if (on(kid(p, 'bidi'))) s += 'direction:rtl;'; else if (kid(p, 'bidi')) s += 'direction:ltr;'
  return s
}
export const LINES = 'background:var(--bT,none),var(--bB,none),var(--bL,none),var(--bR,none),var(--bF,none)'
/** Looks of letters that the toolbar has no button for. */
export function runDeco(r: Element | null): string | null {
  if (!r) return null
  let s = ''
  const val = (n: string) => att(kid(r, n), 'val')
  if (on(kid(r, 'smallCaps'))) s += 'font-variant-caps:small-caps;'
  if (on(kid(r, 'vanish'))) s += 'display:none;'
  const gap = val('spacing'), w = val('w'), up = val('position'), u = kid(r, 'u'), uv = att(u, 'val')
  if (gap && +gap) s += `letter-spacing:${+gap / 20}pt;`
  if (up && +up) s += `position:relative;top:${-up / 2}pt;`
  void w
  if (on(kid(r, 'dstrike'))) s += 'text-decoration:line-through double;'
  else if (u && uv && !/^(none|single|words)$/.test(uv)) s += `text-decoration-style:${/double/i.test(uv) ? 'double' : /dot/i.test(uv) ? 'dotted' : /dash/i.test(uv) ? 'dashed' : /wav/i.test(uv) ? 'wavy' : 'solid'};${/thick|heavy/i.test(uv) ? 'text-decoration-thickness:2px;' : ''}`
  if (u && /^[0-9a-f]{6}$/i.test(att(u, 'color') ?? '')) s += `text-decoration-color:#${att(u, 'color')};`
  const b = kid(r, 'bdr'); if (b && !/^(nil|none)$/.test(att(b, 'val') ?? '')) s += `outline:${pt8(b)}pt solid ${inkIn(att(b, 'color'))};outline-offset:1px;`
  if (on(kid(r, 'outline'))) s += '-webkit-text-stroke:.6px currentColor;-webkit-text-fill-color:transparent;'
  if (on(kid(r, 'shadow'))) s += 'text-shadow:1px 1px 1px rgba(0,0,0,.35);'
  const em = val('em'); if (em && em !== 'none') s += `text-emphasis:filled ${em === 'comma' ? 'sesame' : em === 'circle' ? 'circle' : 'dot'};`
  return s || null
}

/** Which parts of a table's style a cell takes, weakest first. */
export function partsOf(tbl: Element, sizes: { row: number; col: number }, r: number, c: number, R: number, C: number): string[] {
  const l = kid(kid(tbl, 'tblPr'), 'tblLook'), hex = parseInt(att(l, 'val') ?? '04A0', 16), is = (n: string, bit: number) => { const v = att(l, n); return v === null ? !!(hex & bit) : /^(1|true|on)$/.test(v) }
  const top = is('firstRow', 0x20), low = is('lastRow', 0x40), left = is('firstColumn', 0x80), right = is('lastColumn', 0x100), out = ['wholeTable']
  if (!is('noVBand', 0x400) && !(left && c === 0) && !(right && c === C - 1)) out.push(Math.floor((c - (left ? 1 : 0)) / sizes.col) % 2 ? 'band2Vert' : 'band1Vert')
  if (!is('noHBand', 0x200) && !(top && r === 0) && !(low && r === R - 1)) out.push(Math.floor((r - (top ? 1 : 0)) / sizes.row) % 2 ? 'band2Horz' : 'band1Horz')
  if (left && c === 0) out.push('firstCol'); if (right && c === C - 1) out.push('lastCol'); if (top && r === 0) out.push('firstRow'); if (low && r === R - 1) out.push('lastRow')
  if (top && r === 0) { if (left && c === 0) out.push('nwCell'); if (right && c === C - 1) out.push('neCell') }
  if (low && r === R - 1) { if (left && c === 0) out.push('swCell'); if (right && c === C - 1) out.push('seCell') }
  return out
}
/** A table's style with those it is based on, nearest last. */
export class TableLook {
  chain: Element[] = []
  sizes = { row: 1, col: 1 }
  constructor(private tbl: Element, style: (id: string) => Element | undefined) {
    for (let id = att(kid(kid(tbl, 'tblPr'), 'tblStyle'), 'val'), i = 0; id && i < 20; i++) { const s = style(id); if (!s) break; this.chain.unshift(s); id = att(kid(s, 'basedOn'), 'val') }
    for (const s of [...this.chain, tbl]) { const p = kid(s, 'tblPr'), r = att(kid(p, 'tblStyleRowBandSize'), 'val'), c = att(kid(p, 'tblStyleColBandSize'), 'val'); if (r) this.sizes.row = Math.max(1, +r); if (c) this.sizes.col = Math.max(1, +c) }
  }
  /** The parts of the styles that a cell takes, weakest first. */
  parts(r: number, c: number, R: number, C: number): { part: string; el: Element }[] {
    return partsOf(this.tbl, this.sizes, r, c, R, C).flatMap((n) => this.chain.flatMap((s) => (n === 'wholeTable' ? [{ part: n, el: s }] : []).concat(kids(s).filter((e) => e.localName === 'tblStylePr' && att(e, 'type') === n).map((el) => ({ part: n, el })))))
  }
  /** The nearest answer to a question about the table as a whole. */
  prop(name: string): Element | null { for (const s of [this.tbl, ...[...this.chain].reverse()]) { const e = kid(kid(s, 'tblPr'), name); if (e) return e } return null }
}
