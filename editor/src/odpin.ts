/**
 * OpenDocument slides as the PowerPoint file they would be, for the slide editor. Every thing on a slide carries the
 * number of the element it came from, so that odpout.ts can put a change back where it belongs and leave the rest alone.
 */
import type { Bytes } from './kit'
import { chartIn } from './odchart'
import { dress } from './chartlook'
import { Odf, emu, esc, get, over, props, pts, type Props, type Scope, type Sty } from './odf'
import { NS, Package, kid, kids, mime } from './ooxml'
import { custom, customs } from './odtin'
import { fillTo, hex, lineTo, share, type Ink } from './odfill'
import { outlines } from './open'
import { defaults, known } from './shapes'
import { EMPTY, write, type Data } from './chartfile'
import { toneOf, type Tones } from './dml'
import { sizeOf } from './picsize'
import { changeIn, timingIn, type Aim } from './odanim'
import { SYMBOLS } from './odlook'
import { SPACES as ODFS } from './odtnew'
import { strToU8, unzipSync, zipSync } from 'fflate'

export const P = 'http://schemas.openxmlformats.org/presentationml/2006/main', VEIN = 'urn:vein:origin'
export const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const SPACES = `xmlns:a="${NS.a}" xmlns:r="${R}" xmlns:p="${P}" xmlns:v="${VEIN}"`, T = 'application/vnd.openxmlformats-officedocument.presentationml.'
export const KEY = /^(\w+):(\d+)$/

/** What the way back needs to know. */
export interface SlideOrigin {
  odf: Odf; pptx: Bytes
  /** Says that a mark is of this file and not of another one things were pasted from. */
  id: string
  /** The element behind each mark. */
  things: Element[]; pages: Element[]; masters: Element[]; effects: Element[]
  /** Where in the file each picture, film and chart comes from. */
  media: Map<string, string>
  /** The pieces each paragraph was read as. */
  bits: Map<Element, Bit[]>
}
export const E = (n: number) => Math.round(n * 12700)
/** The path of a connector counts from the corner of the page. This is it from its own corner, before it is mirrored. */
export function strand(d: string, fx: boolean, fy: boolean): string {
  const t = d.match(/[a-z]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [], out: string[] = []; let i = 0, c = '', x = 0, y = 0, x0 = NaN, y0 = NaN; const n = () => +t[i++], say = (a: number, b: number) => `${(a - x0) * (fx ? -1 : 1)} ${(b - y0) * (fy ? -1 : 1)}`
  while (i < t.length) {
    if (/[a-z]/i.test(t[i])) c = t[i++]; const up = c.toUpperCase(), rel = c !== up; if (up === 'Z') { out.push('Z'); continue } if (i >= t.length) break; const X = rel ? x : 0, Y = rel ? y : 0
    if (up === 'H') { x = X + n(); out.push(`L${say(x, y)}`) } else if (up === 'V') { y = Y + n(); out.push(`L${say(x, y)}`) } else if (up === 'C') { const v = [n(), n(), n(), n(), n(), n()]; x = X + v[4]; y = Y + v[5]; out.push(`C${say(X + v[0], Y + v[1])} ${say(X + v[2], Y + v[3])} ${say(x, y)}`) } else if (up === 'M' || up === 'L') { x = X + n(); y = Y + n(); if (isNaN(x0)) { x0 = x; y0 = y } out.push(`${up}${say(x, y)}`); if (up === 'M') c = rel ? 'l' : 'L' } else return d
  }
  return out.join('')
}
export const isFrame = (e: Element) => e.nodeName === 'draw:frame'
export const LINES = /^draw:(line|connector|measure)$/
/** The elements of a page that are things on it. */
export const SHAPE = /^draw:(frame|custom-shape|rect|ellipse|circle|line|connector|measure|polyline|polygon|path|regular-polygon|caption|g|a|control)$/
export const FOOT: [cls: string, show: string, type: string, idx: number, decl: string][] = [['date-time', 'presentation:display-date-time', 'dt', 10, 'date-time'], ['footer', 'presentation:display-footer', 'ftr', 11, 'footer'], ['page-number', 'presentation:display-page-number', 'sldNum', 12, '']]

const THEME: Record<string, string> = { dark1: 'dk1', light1: 'lt1', dark2: 'dk2', light2: 'lt2', hyperlink: 'hlink', 'followed-hyperlink': 'folHlink' }
const COLORS: Record<string, string> = { dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '18A303', accent2: '0369A3', accent3: 'A33E03', accent4: '8E03A3', accent5: 'C99C00', accent6: 'C9211E', hlink: '0000EE', folHlink: '551A8B' }
/** The theme's name for a color, when the file gives one next to the color itself. */
const named = (e: Element) => { const t = get(e, 'loext:theme-type'); return t && t !== 'none' ? [THEME[t] ?? t, ...kids(e).map((k) => `${get(k, 'loext:type')}:${Math.round(+get(k, 'loext:value') * 10)}`)].join(' ') : '' }
/** What a style says for one kind of thing, the theme's names for its colors too. */
export function said(s: Sty, k: string): Props {
  const o: Props = {}
  for (const e of kids(s.el)) if (e.localName === k + '-properties') { Object.assign(o, props(e)); for (const c of kids(e)) { const m = /^(char|fill|stroke)-complex-color$/.exec(c.localName); if (m) o['~' + m[1]] = named(c); if (c.nodeName === 'text:list-style') o['~list'] = '1' } }
  return o
}
const PAIR = [['fo:color', '~char'], ['draw:fill-color', '~fill'], ['svg:stroke-color', '~stroke']]
export function on(o: Props, t: Props): Props { for (const [c, n] of PAIR) if (t[c] && t[n] === undefined) delete o[n]; return over(o, t) }

/** The looks of one file, gathered over its styles. */
export class Ways {
  constructor(public odf: Odf) {}
  line(family: string, name: string, scope: Scope, k: string, basis = true, keep: (s: Sty) => boolean = () => true): Props { const o: Props = {}, b = this.odf.basis(family); if (basis && b) on(o, said(b, k)); for (const s of this.odf.chain(family, name, scope).reverse()) if (keep(s)) on(o, said(s, k)); return o }
  /** The list inside a style or named by it, nearest first. */
  listOf(family: string, name: string, scope: Scope): Element | undefined {
    for (const s of this.odf.chain(family, name, scope)) { const n = get(s.el, 'style:list-style-name'), own = kids(s.el).filter((e) => e.localName === 'graphic-properties').flatMap(kids).find((e) => e.nodeName === 'text:list-style'); const l = own ?? (n ? this.odf.list(n, scope) : undefined); if (l) return l }
    return undefined
  }
}

// ---- letters and paragraphs

const UNDER: Record<string, string> = { solid: 'sng', dotted: 'dotted', dash: 'dash', 'long-dash': 'dashLong', 'dot-dash': 'dotDash', 'dot-dot-dash': 'dotDotDash', wave: 'wavy' }
/** Letters in the words of DrawingML. `size`: in points, for sizes that are a share. */
export function lettersTo(tag: string, t: Props, o: Odf, size: number, ink: Ink, inside = ''): string {
  const a: string[] = [], put = (k: string, v: string | number | null | undefined) => { if (v !== null && v !== undefined) a.push(` ${k}="${esc(String(v))}"`) }
  if (t['fo:language'] && !/^(none|zxx)$/.test(t['fo:language'])) put('lang', t['fo:language'] + (t['fo:country'] && t['fo:country'] !== 'none' ? '-' + t['fo:country'] : ''))
  const z = t['fo:font-size']; if (z) put('sz', Math.max(100, Math.round((z.endsWith('%') ? (size * parseFloat(z)) / 100 : pts(z) ?? 18) * 100)))
  if (t['fo:font-weight']) put('b', t['fo:font-weight'] === 'bold' || +t['fo:font-weight'] >= 600 ? 1 : 0)
  if (t['fo:font-style']) put('i', t['fo:font-style'] === 'normal' ? 0 : 1)
  const u = t['style:text-underline-style'], ut = t['style:text-underline-type'], fat = /^(bold|thick)$/.test(t['style:text-underline-width'] ?? ''); if (u || ut) { const k = UNDER[u ?? 'solid'] ?? 'sng'; put('u', u === 'none' || ut === 'none' ? 'none' : ut === 'double' ? (k === 'wavy' ? 'wavyDbl' : 'dbl') : fat ? (k === 'sng' ? 'heavy' : k + 'Heavy') : k) }
  const l = t['style:text-line-through-style'], lt = t['style:text-line-through-type']; if (l || lt) put('strike', l === 'none' || lt === 'none' ? 'noStrike' : lt === 'double' ? 'dblStrike' : 'sngStrike')
  if (t['fo:text-transform'] || t['fo:font-variant']) put('cap', t['fo:text-transform'] === 'uppercase' ? 'all' : t['fo:font-variant'] === 'small-caps' ? 'small' : 'none')
  if (t['fo:letter-spacing']) put('spc', Math.round((pts(t['fo:letter-spacing']) ?? 0) * 100))
  const at = t['style:text-position']; if (at) { const up = at.startsWith('super') ? 30 : at.startsWith('sub') ? -25 : parseFloat(at) || 0; put('baseline', Math.round(up * 1000)) }
  let c = ''
  if (t['style:text-outline'] === 'true') c += `<a:ln w="9525">${ink(t['fo:color'] ?? '#000000', t['~char'])}</a:ln><a:noFill/>`
  else if (t['style:use-window-font-color'] === 'true' && !t['fo:color']) c += '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill>'
  else if (hex(t['fo:color'])) c += ink(t['fo:color'], t['~char'], t['loext:opacity'] ? Math.max(1, share(t['loext:opacity'])) : 100)
  if (t['fo:text-shadow']) c += t['fo:text-shadow'] === 'none' ? '' : '<a:effectLst><a:outerShdw blurRad="0" dist="25400" dir="2700000"><a:srgbClr val="808080"/></a:outerShdw></a:effectLst>'
  if (hex(t['fo:background-color'])) c += `<a:highlight><a:srgbClr val="${hex(t['fo:background-color'])}"/></a:highlight>`
  const f = o.font(t), face = (n: string | undefined, d: string | undefined) => (n ? o.faces.get(n) ?? n : d?.replace(/['"]/g, '').split(',')[0].trim()), as = face(t['style:font-name-asian'], t['style:font-family-asian']), cs = face(t['style:font-name-complex'], t['style:font-family-complex'])
  const font = (k: string, n: string | null | undefined) => (n ? `<a:${k} typeface="${esc(n)}"/>` : ''); c += font('latin', f) + font('ea', as) + font('cs', cs) + inside
  return c ? `<a:${tag}${a.join('')}>${c}</a:${tag}>` : a.length ? `<a:${tag}${a.join('')}/>` : ''
}
const NUMS: Record<string, string> = { '1': 'arabic', a: 'alphaLc', A: 'alphaUc', i: 'romanLc', I: 'romanUc' }
/** The mark before a paragraph. */
function markIn(lv: Element, ink: Ink, from: number | null, picture: (e: Element) => string): string {
  const t = props(kids(lv).find((k) => k.nodeName === 'style:text-properties')), sz = t['fo:font-size'] ?? get(lv, 'text:bullet-relative-size'), face = t['fo:font-family']?.replace(/['"]/g, '').split(',')[0] ?? t['style:font-name']
  const c = (hex(t['fo:color']) ? `<a:buClr>${ink(t['fo:color']).replace(/<\/?a:solidFill>/g, '')}</a:buClr>` : '<a:buClrTx/>') + (sz?.endsWith('%') ? `<a:buSzPct val="${Math.min(400, Math.max(25, Math.round(parseFloat(sz)))) * 1000}"/>` : '<a:buSzTx/>')
  if (lv.nodeName === 'text:list-level-style-image') { const id = picture(lv); return id ? `${c}<a:buFontTx/><a:buBlip><a:blip r:embed="${id}"/></a:buBlip>` : `${c}<a:buFontTx/><a:buChar char="•"/>` }
  if (lv.nodeName === 'text:list-level-style-number') {
    const k = NUMS[get(lv, 'style:num-format')]; if (!k) return '<a:buNone/>'
    const pre = get(lv, 'style:num-prefix'), suf = get(lv, 'style:num-suffix'), s = pre.includes('(') && suf.includes(')') ? 'ParenBoth' : suf.includes(')') ? 'ParenR' : suf.includes('.') || k !== 'arabic' ? 'Period' : 'Plain', at = from ?? +(get(lv, 'text:start-value') || 1)
    return `${c}${face ? `<a:buFont typeface="${esc(face)}"/>` : '<a:buFontTx/>'}<a:buAutoNum type="${k}${s}"${at > 1 ? ` startAt="${at}"` : ''}/>`
  }
  const c0 = get(lv, 'text:bullet-char'), ch = SYMBOLS.test(face) && /^[\uf020-\uf0ff]$/.test(c0) ? String.fromCharCode(c0.charCodeAt(0) - 0xf000) : c0; return ch ? `${c}${face ? `<a:buFont typeface="${esc(face)}"/>` : '<a:buFontTx/>'}<a:buChar char="${esc(ch)}"/>` : '<a:buNone/>'
}
/** Where a list level puts its words, and how far before them the mark stands. */
export function reach(lv: Element | null | undefined): [left: number, first: number] {
  const p = kids(lv).find((k) => k.nodeName === 'style:list-level-properties'), a = kids(p).find((k) => k.nodeName === 'style:list-level-label-alignment')
  if (a && get(p, 'text:list-level-position-and-space-mode') === 'label-alignment') return [pts(get(a, 'fo:margin-left')) ?? 0, pts(get(a, 'fo:text-indent')) ?? 0]
  const m = pts(get(p, 'text:min-label-width')) ?? 0; return [(pts(get(p, 'text:space-before')) ?? 0) + m, -m]
}
const ALIGN: Record<string, string> = { start: 'l', left: 'l', center: 'ctr', end: 'r', right: 'r', justify: 'just' }
/** `p`: what the place says, `all`: what holds there. `lv`: the level of its list, null where it has none, undefined where nothing is said of it. */
export function paraTo(tag: string, p: Props, all: Props, lv: Element | null | undefined, level: number | null, ink: Ink, from: number | null, picture: (e: Element) => string, inside = '', plain = true): string {
  const a: string[] = [], m = (o: Props, k: string) => pts(o['fo:margin-' + k] ?? o['fo:margin']), has = (k: string) => p['fo:margin-' + k] !== undefined || p['fo:margin'] !== undefined
  if (lv || has('left') || p['fo:text-indent'] !== undefined || (lv === null && plain)) { const [l, f] = reach(lv), left = (m(all, 'left') ?? 0) + l, first = (pts(all['fo:text-indent']) ?? 0) + f; a.push(` marL="${Math.max(0, E(left))}"`); a.push(` indent="${Math.max(-Math.max(0, E(left)), E(first))}"`) }
  if (has('right')) a.push(` marR="${Math.max(0, E(m(p, 'right') ?? 0))}"`)
  if (level) a.push(` lvl="${level}"`)
  if (p['fo:text-align']) a.push(` algn="${ALIGN[p['fo:text-align']] ?? 'l'}"`)
  const tab = pts(p['loext:tab-stop-distance'] ?? p['style:tab-stop-distance']); if (tab) a.push(` defTabSz="${E(tab)}"`)
  if (/^rl/.test(p['style:writing-mode'] ?? '')) a.push(' rtl="1"'); else if (/^lr/.test(p['style:writing-mode'] ?? '') ) a.push(' rtl="0"')
  let c = ''; const lh = p['fo:line-height'], pct = (n: number) => `<a:spcPct val="${Math.round(n * 1000)}"/>`, pt = (n: number) => `<a:spcPts val="${Math.max(0, Math.round(n * 100))}"/>`
  if (lh) c += `<a:lnSpc>${lh === 'normal' ? pct(100) : lh.endsWith('%') ? pct(parseFloat(lh)) : pt(pts(lh) ?? 12)}</a:lnSpc>`
  if (has('top')) c += `<a:spcBef>${pt(m(p, 'top') ?? 0)}</a:spcBef>`; if (has('bottom')) c += `<a:spcAft>${pt(m(p, 'bottom') ?? 0)}</a:spcAft>`
  if (lv) c += markIn(lv, ink, from, picture); else if (lv === null && plain) c += '<a:buNone/>'
  c += p['~tabs'] ?? ''; c += inside
  return c ? `<a:${tag}${a.join('')}>${c}</a:${tag}>` : a.length ? `<a:${tag}${a.join('')}/>` : ''
}
const tabsIn = (s: Sty): string => { const t = kids(s.el).filter((e) => e.nodeName === 'style:paragraph-properties').flatMap(kids).find((e) => e.nodeName === 'style:tab-stops'); return t && kids(t).length ? `<a:tabLst>${kids(t).map((e) => `<a:tab pos="${emu(get(e, 'style:position'))}" algn="${{ center: 'ctr', right: 'r', char: 'dec' }[get(e, 'style:type')] ?? 'l'}"/>`).join('')}</a:tabLst>` : '' }

/** The words of a paragraph, piece by piece. */
export interface Bit { t: string; way: Props; link?: string; field?: string; el: Element | null; /** The field the words are of. */ of?: Element }
export function bitsOf(p: Element, ways: Ways, scope: Scope, field: (e: Element) => { type: string; text: string } | null): Bit[] {
  const out: Bit[] = []; let space = true
  const say = (t: string, way: Props, link: string | undefined, el: Element | null, type?: string, of?: Element) => { const l = out[out.length - 1]; if (l && !of && !l.of && l.way === way && l.link === link && l.t !== '\n' && t !== '\n') l.t += t; else out.push({ t, way, ...(link !== undefined && { link }), ...(type && { field: type }), ...(of && { of }), el }) }
  const go = (e: Element, way: Props, link: string | undefined, el: Element | null) => {
    for (const c of e.childNodes) {
      if (c.nodeType === 3) { let t = (c.nodeValue ?? '').replace(/[ \t\r\n]+/g, ' '); if (space) t = t.replace(/^ /, ''); if (t) { space = t.endsWith(' '); say(t, way, link, el) } continue }
      if (c.nodeType !== 1) continue
      const k = c as Element, n = k.nodeName
      if (n === 'text:span') { const own = ways.line('text', get(k, 'text:style-name'), scope, 'text', false), w = on({ ...way }, own); if (!k.childNodes.length) { if (!out.length) out.push({ t: '', way: w, el: k }) } else go(k, w, link, k) }
      else if (n === 'text:a') go(k, way, get(k, 'xlink:href'), k)
      else if (n === 'text:s') { say(' '.repeat(Math.min(999, +(get(k, 'text:c') || 1))), way, link, el); space = true }
      else if (n === 'text:tab') { say('\t', way, link, el); space = true }
      else if (n === 'text:line-break') { say('\n', way, link, el); space = true }
      else if (/^office:annotation|^text:(soft-page-break|bookmark|change|ruby-text)|^draw:/.test(n)) continue
      else { const f = field(k); if (f) { if (f.text) { say(f.text, way, link, el, f.type || undefined, k); space = false } } else go(k, way, link, el) }
    }
  }
  go(p, {}, undefined, null)
  const l = out[out.length - 1]; if (l && !l.of && space && / $/.test(l.t) && !p.textContent!.endsWith('\u00a0') && lastIsText(p)) l.t = l.t.replace(/ $/, '')
  return out.length > 1 ? out.filter((b) => b.t) : out
}
const lastIsText = (e: Element): boolean => { const l = e.lastChild; return !!l && (l.nodeType === 3 || ((l as Element).nodeName === 'text:span' && lastIsText(l as Element))) }

/** The paragraphs of a text, each with how deep in which list it stands. */
export interface Line { p: Element; deep: number; list: string; item: Element | null; /** In a list, but without its mark. */ bare: boolean; /** With a mark nobody sees, since there are no words yet. */ mute: boolean; from: number | null }
export function linesOf(box: Element): Line[] {
  const out: Line[] = []
  const go = (e: Element, deep: number, list: string, item: Element | null, bare: boolean, from: number | null) => {
    for (const k of kids(e)) {
      if (k.nodeName === 'text:p' || k.nodeName === 'text:h') { const next = !!(item && out.length && out[out.length - 1].item === item), mute = bare && !next && !k.textContent && [...k.getElementsByTagName('*')].every((x) => x.nodeName === 'text:span'); out.push({ p: k, deep, list, item, bare: (bare && !mute) || next, mute, from }); from = null }
      else if (k.nodeName === 'text:list') { const n = get(k, 'text:style-name') || list; for (const i of kids(k)) if (/^text:list-(item|header)$/.test(i.nodeName)) go(i, deep + 1, n, i, i.nodeName === 'text:list-header', i.hasAttribute('text:start-value') ? +get(i, 'text:start-value') : null) }
      else if (/^text:(section|numbered-paragraph)$/.test(k.nodeName)) go(k, deep, list, item, bare, from)
    }
  }
  go(box, 0, '', null, false, null); return out
}

const many = (e: Element, k: string) => Math.min(500, +(get(e, k) || 1))
/** A table with every column, row and cell on its own. */
export function gridOf(t: Element): { cols: Element[]; rows: { el: Element; cells: Element[] }[] } {
  const g: ReturnType<typeof gridOf> = { cols: [], rows: [] }, walk = (x: Element) => { for (const k of kids(x)) { if (k.nodeName === 'table:table-column') g.cols.push(...Array<Element>(many(k, 'table:number-columns-repeated')).fill(k)); else if (k.nodeName === 'table:table-row') { for (let i = 0; i < many(k, 'table:number-rows-repeated'); i++) g.rows.push({ el: k, cells: kids(k).filter((c) => /^table:(covered-)?table-cell$/.test(c.nodeName)).flatMap((c) => Array<Element>(many(c, 'table:number-columns-repeated')).fill(c)) }) } else if (/^table:table-(header-)?(columns|rows|column-group|row-group)$/.test(k.nodeName)) walk(k) } }
  walk(t); return g
}

// ---- the file

const kindOf = (b: Uint8Array): string => { const s = String.fromCharCode(...b.subarray(0, 48)); return b[0] === 0x89 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : s.startsWith('GIF8') ? 'gif' : s.startsWith('BM') ? 'bmp' : /^RIFF....WEBP/s.test(s) ? 'webp' : s.startsWith('VCLMTF') ? 'svm' : /^\s*(<\?xml|<svg|<!DOCTYPE svg)/.test(s) ? 'svg' : s.slice(40, 44) === ' EMF' ? 'emf' : /^(\xd7\xcd\xc6\x9a|\x01\0\x09\0)/.test(s) ? 'wmf' : /^(II\*\0|MM\0\*)/.test(s) ? 'tif' : s.startsWith('%PDF') ? 'pdf' : '' }
const DRAWABLE = /^(png|jpg|gif|bmp|webp|svg|emf|wmf|tif)$/
const AREA = /^draw:(frame|custom-shape|rect|ellipse|circle|polyline|polygon|path|regular-polygon|caption|control|page-thumbnail)$/
/** Where a thing stands, in points, before it is turned. */
export interface Spot { x: number; y: number; w: number; h: number; rot: number; fx: boolean; fy: boolean }
export function spotOf(e: Element): Spot | null {
  const L = (k: string) => pts(get(e, k)) ?? 0
  if (LINES.test(e.nodeName)) { const [a, b, c, d] = ['svg:x1', 'svg:y1', 'svg:x2', 'svg:y2'].map(L); return { x: Math.min(a, c), y: Math.min(b, d), w: Math.abs(c - a), h: Math.abs(d - b), rot: 0, fx: a > c, fy: b > d } }
  if (e.nodeName === 'draw:a') { const k = kids(e).find((x) => SHAPE.test(x.nodeName)); return k ? spotOf(k) : null }
  if (e.nodeName === 'draw:g') { const l = kids(e).filter((k) => SHAPE.test(k.nodeName)).map(spotOf).filter((s): s is Spot => !!s); if (!l.length) return null; const x = Math.min(...l.map((s) => s.x)), y = Math.min(...l.map((s) => s.y)); return { x, y, w: Math.max(...l.map((s) => s.x + s.w)) - x, h: Math.max(...l.map((s) => s.y + s.h)) - y, rot: 0, fx: false, fy: false } }
  if (!AREA.test(e.nodeName)) return null
  let x = L('svg:x'), y = L('svg:y'), rot = 0; const w = L('svg:width'), h = L('svg:height') || (isFrame(e) ? pts(get(kids(e)[0], 'fo:min-height')) ?? 0 : 0), geo = kids(e).find((k) => k.nodeName === 'draw:enhanced-geometry')
  if (/^draw:(circle|ellipse)$/.test(e.nodeName) && e.hasAttribute('svg:cx')) { const rx = L('svg:rx') || L('svg:r'), ry = L('svg:ry') || L('svg:r'); return { x: L('svg:cx') - rx, y: L('svg:cy') - ry, w: 2 * rx, h: 2 * ry, rot: 0, fx: false, fy: false } }
  // What is done to it, one after the other, as a point of its own and a turn.
  const t = get(e, 'draw:transform')
  if (t) {
    let a = 0, mx = x, my = y
    for (const m of t.matchAll(/(rotate|translate|skewX|skewY|scale|matrix)\s*\(([^)]*)\)/g)) { const v = m[2].trim().split(/[\s,]+/); if (m[1] === 'rotate') { const r = parseFloat(v[0]) || 0, c = Math.cos(r), s = Math.sin(r);[mx, my] = [mx * c + my * s, -mx * s + my * c]; a += r } else if (m[1] === 'translate') { mx += pts(v[0]) ?? 0; my += pts(v[1] ?? '0cm') ?? 0 } }
    const cx = mx + (w / 2) * Math.cos(a) + (h / 2) * Math.sin(a), cy = my - (w / 2) * Math.sin(a) + (h / 2) * Math.cos(a); x = cx - w / 2; y = cy - h / 2; rot = ((((-a * 180) / Math.PI) % 360) + 360) % 360; if (rot < 1e-4 || rot > 359.9999) rot = 0
  }
  return { x, y, w, h, rot, fx: get(geo, 'draw:mirror-horizontal') === 'true', fy: get(geo, 'draw:mirror-vertical') === 'true' }
}

interface Part { path: string; rels: string[]; had: Map<string, string>; ids: Map<Element, number>; byName: Map<string, number>; scope: Scope; master: string; slide: number; top: number }
interface Plan { kind: string; path: string; master: number }
const PLANS: [string, string, string[]][] = [['title', 'Title slide', ['title', 'subtitle']], ['text', 'Title and text', ['title', 'outline']], ['two', 'Title and two texts', ['title', 'outline', 'outline']], ['only', 'Title only', ['title']], ['blank', 'Blank', []]]

/** For a file with slides and nothing else: one master page to put them on. */
const plainStyles = (name: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-styles ${ODFS} office:version="1.3"><office:styles/><office:automatic-styles><style:page-layout style:name="PM1"><style:page-layout-properties fo:page-width="28cm" fo:page-height="15.75cm"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="${esc(name)}" style:page-layout-name="PM1"/></office:master-styles></office:document-styles>`

export function odpToPptx(b: Uint8Array): SlideOrigin {
  const odf = new Odf(b), ways = new Ways(odf), files: Record<string, string | Uint8Array> = {}, types: string[] = [], exts = new Set<string>(), id = 'k' + Math.floor(Math.random() * 1e9).toString(36)
  const pages = kids(odf.body).filter((e) => e.nodeName === 'draw:page'), masters = [...odf.masters.values()], o: SlideOrigin = { odf, pptx: new Uint8Array() as Bytes, id, things: [], pages, masters, effects: [], media: new Map(), bits: new Map() }
  if (!masters.length) { const f = unzipSync(b); if (f['styles.xml'] || !pages.length) throw new Error('This file is damaged.'); f['styles.xml'] = strToU8(plainStyles(get(pages[0], 'draw:master-page-name') || 'Default')); return odpToPptx(zipSync(f)) }
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', put = (p: string, s: string) => { files[p] = H + s }
  const say = (p: string, type: string) => types.push(`<Override PartName="/${p}" ContentType="${type}"/>`)
  const rel = (p: Part, type: string, target: string, outside = false): string => { const key = `${type}|${target}`, had = p.had.get(key); if (had) return had; const n = 'rId' + (p.rels.length + 1); p.had.set(key, n); p.rels.push(`<Relationship Id="${n}" Type="${type.includes(':') ? type : `${R}/${type}`}" Target="${esc(target)}"${outside ? ' TargetMode="External"' : ''}/>`); return n }
  const close = (p: Part) => { if (p.rels.length) put(p.path.replace(/([^/]+)$/, '_rels/$1.rels'), `<Relationships xmlns="${NS.rel}">${p.rels.join('')}</Relationships>`) }
  const part = (path: string, scope: Scope, master: string, slide = -1): Part => ({ path, rels: [], had: new Map(), ids: new Map(), byName: new Map(), scope, master, slide, top: 1 })
  // Pictures, films and sounds: each once.
  const lent = new Map<string, string>(); let nth = 0
  const lend = (from: string, bytes: Uint8Array, ext: string): string => { const h = lent.get(from); if (h) return h; const p = `ppt/media/image${++nth}.${ext}`; files[p] = bytes; exts.add(ext); lent.set(from, p); o.media.set(p, from); return p }
  const fileOf = (e: Element | null | undefined, from = ''): { b: Uint8Array; at: string } | null => { let at = get(e, 'xlink:href').replace(/^\.\//, ''); try { at = odf.zip.has(from + at) ? from + at : odf.zip.has(at) ? at : decodeURIComponent(at) } catch { /* as it is */ } if (at && odf.zip.has(at)) return { b: odf.zip.files[at], at }; const raw = kid(e, 'binary-data')?.textContent; if (raw) try { return { b: Uint8Array.from(atob(raw.replace(/\s/g, '')), (c) => c.charCodeAt(0)), at: 'inline' + ++nth } } catch { return null } return null }
  const picture = (p: Part, e: Element | null | undefined, from = ''): { id: string; b: Uint8Array } | null => { const f = fileOf(e, from); if (!f?.b.length) return null; const k = kindOf(f.b); return DRAWABLE.test(k) ? { id: rel(p, 'image', '../media/' + lend(f.at, f.b, k).slice(10)), b: f.b } : null }

  // ---- colors

  const themeOf = (m: Element): Record<string, string> => { const t = kids(m).find((e) => e.nodeName === 'loext:theme'), c = kids(kids(t)[0]); return { ...COLORS, ...Object.fromEntries(c.map((e) => [THEME[get(e, 'loext:name')] ?? get(e, 'loext:name'), (hex(get(e, 'loext:color')) ?? '000000')])) } }
  const colors = new Map(masters.map((m) => [get(m, 'style:name'), themeOf(m)])), inks = new Map<string, string>()
  /** A color by the theme's name for it where that comes out as the same color. */
  const inkOf = (master: string): Ink => (c, name, alpha = 100) => {
    const key = `${master}|${c}|${name}|${alpha}`, had = inks.get(key); if (had !== undefined) return had
    const h = hex(c) ?? '000000', al = alpha < 100 ? `<a:alpha val="${Math.round(alpha * 1000)}"/>` : ''; let s = `<a:srgbClr val="${h}">${al}</a:srgbClr>`
    if (name) {
      const [n, ...how] = name.split(' '), x = `<a:schemeClr val="${n}">${how.map((w) => { const [k, v] = w.split(':'); return `<a:${({ lummod: 'lumMod', lumoff: 'lumOff', tint: 'tint', shade: 'shade' } as Record<string, string>)[k] ?? 'lumMod'} val="${v}"/>` }).join('')}</a:schemeClr>`
      const e = new DOMParser().parseFromString(`<x xmlns:a="${NS.a}">${x}</x>`, 'application/xml').documentElement.firstElementChild, all = colors.get(master) ?? COLORS, t = toneOf(e, { theme: { colors: all, major: '', minor: '', fills: [], lines: [], effects: [], backs: [] }, map: {} } as unknown as Tones)
      if (t && [0, 2, 4].every((i) => Math.abs(parseInt(t.c.slice(1 + i, 3 + i), 16) - parseInt(h.slice(i, i + 2), 16)) < 4)) s = x.replace('</a:schemeClr>', al + '</a:schemeClr>')
    }
    s = `<a:solidFill>${s}</a:solidFill>`; inks.set(key, s); return s
  }
  const fillOf = (g: Props, p: Part, or: string): string => fillTo(g, odf, inkOf(p.master), (e) => picture(p, e), or), lineOf = (g: Props, p: Part, or: string): string => lineTo(g, odf, inkOf(p.master), or)
  const glowOf = (g: Props): string => {
    let s = ''; const gr = pts(g['loext:glow-radius']), se = pts(g['loext:softedge-radius'])
    if (gr) s += `<a:glow rad="${E(gr)}"><a:srgbClr val="${hex(g['loext:glow-color']) ?? 'FFFFFF'}"><a:alpha val="${Math.round(100 - share(g['loext:glow-transparency'], 0)) * 1000}"/></a:srgbClr></a:glow>`
    if (g['draw:shadow'] === 'visible') { const x = pts(g['draw:shadow-offset-x']) ?? 0, y = pts(g['draw:shadow-offset-y']) ?? 0; s += `<a:outerShdw blurRad="${E(pts(g['loext:shadow-blur']) ?? 0)}" dist="${E(Math.hypot(x, y))}" dir="${Math.round((((Math.atan2(y, x) * 180) / Math.PI + 360) % 360) * 60000)}" algn="ctr" rotWithShape="0"><a:srgbClr val="${hex(g['draw:shadow-color']) ?? '808080'}"><a:alpha val="${Math.round(share(g['draw:shadow-opacity']) * 1000)}"/></a:srgbClr></a:outerShdw>` }
    if (se) s += `<a:softEdge rad="${E(se)}"/>`
    return s ? `<a:effectLst>${s}</a:effectLst>` : ''
  }

  // ---- words

  const decls = new Map(kids(odf.body).filter((e) => /-decl$/.test(e.nodeName)).map((e) => [`${e.localName.replace(/-decl$/, '')}/${get(e, 'presentation:name')}`, e]))
  const fieldOf = (p: Part) => (e: Element): { type: string; text: string } | null => {
    const n = e.nodeName, t = e.textContent ?? ''
    if (n === 'text:page-number') return { type: 'slidenum', text: p.slide < 0 ? '‹#›' : String(p.slide + 1) }
    if (n === 'text:date' || n === 'text:time') return { type: get(e, 'text:fixed') === 'true' ? '' : n === 'text:time' ? 'datetime10' : 'datetime1', text: t || ' ' }
    if (/^presentation:(footer|header|date-time)$/.test(n)) { const page = pages[p.slide], d = page && decls.get(`${e.localName}/${get(page, `presentation:use-${e.localName}-name`)}`); return e.localName === 'date-time' && (!d || get(d, 'presentation:source') !== 'fixed') ? { type: 'datetime1', text: d?.textContent || ' ' } : { type: '', text: d?.textContent ?? '' } }
    return /^text:/.test(n) && !/^text:(span|a|ruby|ruby-base|meta|meta-field)$/.test(n) && !kids(e).length ? { type: '', text: t } : null
  }
  const linkTo = (p: Part, href: string, tag = 'hlinkClick'): string => {
    if (!href) return ''; const m = /^#(.*)$/.exec(href)
    if (m) { const name = decodeURIComponent(m[1]).replace(/\|.*$/, '').replace(/^Slide \d+$/, (s) => s), i = pages.findIndex((g, k) => get(g, 'draw:name') === name || name === `page${k + 1}`), q = i < 0 && /^Slide (\d+)$/.exec(name) ? +name.slice(6) - 1 : i; return pages[q] ? `<a:${tag} r:id="${rel(p, 'slide', `slide${q + 1}.xml`)}" action="ppaction://hlinksldjump"/>` : '' }
    return `<a:${tag} r:id="${rel(p, 'hyperlink', href, true)}"/>`
  }
  const EVENTS: Record<string, string> = { 'next-page': 'nextslide', 'previous-page': 'previousslide', 'first-page': 'firstslide', 'last-page': 'lastslide', stop: 'endshow' }
  const clickOf = (e: Element, p: Part): string => { const l = kids(kids(e).find((k) => k.nodeName === 'office:event-listeners')).find((k) => k.nodeName === 'presentation:event-listener'), a = get(l, 'presentation:action'); return !l ? '' : EVENTS[a] ? `<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=${EVENTS[a]}"/>` : a === 'show' ? linkTo(p, get(l, 'xlink:href')) : '' }
  const bullet = (p: Part) => (e: Element): string => picture(p, e)?.id ?? ''

  /** Looks that hold in the whole of a text: for each level, over what its master says. */
  interface Base { text: Props; para: Props; list: Element | undefined; size: number; /** The words of an outline, whose levels have styles of their own. */ outline: string; /** The same is said of the whole thing already. */ shown: boolean }
  const body = (box: Element, p: Part, base: Base, bake: boolean): string => {
    const ink = inkOf(p.master), f = fieldOf(p), lines = linesOf(box)
    return lines.map((l) => {
      const st = get(l.p, 'text:style-name'), own = ways.line('paragraph', st, p.scope, 'paragraph', false), lt = ways.line('paragraph', st, p.scope, 'text', false), deep = Math.max(1, Math.min(9, l.deep)), list = l.list ? odf.list(l.list, p.scope) ?? base.list : base.list, lv = l.deep && !l.bare && own['text:enable-numbering'] !== 'false' ? kids(list).find((k) => get(k, 'text:level') === String(deep)) ?? null : null
      const lsty = base.outline ? ways.line('presentation', `${base.outline}-outline${deep}`, 'styles', 'paragraph') : {}, ltxt = base.outline ? ways.line('presentation', `${base.outline}-outline${deep}`, 'styles', 'text') : {}, all = { ...lsty, ...base.para, ...own }, size = pts(ltxt['fo:font-size']) ?? base.size
      const sty = odf.chain('paragraph', st, p.scope).map(tabsIn).find(Boolean); if (sty) own['~tabs'] = sty
      // A list that is the thing's own already says itself.
      const same = !!l.deep && !l.list && !!base.outline && lv !== null && l.from === null && own['fo:margin-left'] === undefined && own['fo:margin'] === undefined && own['fo:text-indent'] === undefined, quiet = lv === null && !l.deep && !base.outline && !base.list
      const pPr = paraTo('pPr', bake ? { ...base.para, ...own } : own, all, same ? undefined : lv, l.deep ? deep - 1 : null, ink, l.from, bullet(p), '', !quiet)
      const bits = bitsOf(l.p, ways, p.scope, f); o.bits.set(l.p, bits); const way = (w: Props) => { const t = on({ ...lt }, w); return bake ? on({ ...base.text }, t) : t }, psize = lt['fo:font-size'] ? (lt['fo:font-size'].endsWith('%') ? (size * parseFloat(lt['fo:font-size'])) / 100 : pts(lt['fo:font-size']) ?? size) : size
      const runs = bits.filter((x) => x.t).map((x) => {
        const t = way(x.way), sz = x.way['fo:font-size']?.endsWith('%') ? psize : size, rPr = lettersTo('rPr', t, odf, sz, ink, x.link ? linkTo(p, x.link) : '')
        return x.t === '\n' ? `<a:br>${rPr}</a:br>` : x.t.split('\n').map((s) => (x.field ? `<a:fld id="{${guid()}}" type="${x.field}">${rPr}<a:t>${esc(s)}</a:t></a:fld>` : `<a:r>${rPr}<a:t>${esc(s)}</a:t></a:r>`)).join(`<a:br>${rPr}</a:br>`)
      }).join(''), end = !bits.some((x) => x.t) ? lettersTo('endParaRPr', way(bits[0]?.way ?? {}), odf, size, ink) : ''
      return `<a:p>${pPr}${runs}${end}</a:p>`
    }).join('') || '<a:p/>'
  }
  let gid = 0x10000000; const guid = () => `${(++gid).toString(16).toUpperCase()}-0000-4000-8000-000000000000`

  // ---- things

  const boxTo = (s: Spot, tag = 'a:xfrm', inner = false) => { const a = `<a:off x="${E(s.x)}" y="${E(s.y)}"/><a:ext cx="${Math.max(0, E(s.w))}" cy="${Math.max(0, E(s.h))}"/>`; return `<${tag}${s.rot ? ` rot="${Math.round(s.rot * 60000)}"` : ''}${s.fx ? ' flipH="1"' : ''}${s.fy ? ' flipV="1"' : ''}>${a}${inner ? a.replace('a:off', 'a:chOff').replace('a:ext', 'a:chExt') : ''}</${tag}>` }
  const shapeOf = (e: Element, s: Spot): string => {
    const ready = (n: string, av: Record<string, number> = {}) => `<a:prstGeom prst="${n}"><a:avLst>${Object.entries(av).map(([k, v]) => `<a:gd name="${k}" fmla="val ${Math.round(v)}"/>`).join('')}</a:avLst></a:prstGeom>`, n = e.nodeName
    if (n === 'draw:custom-shape') {
      const g = kids(e).find((k) => k.nodeName === 'draw:enhanced-geometry'), t = get(g, 'draw:type'), mods = get(g, 'draw:modifiers').trim().split(/\s+/).filter(Boolean).map(Number), m = /^ooxml-(\w+)$/.exec(t)
      if (m && known(m[1])) { const d = Object.keys(defaults(m[1])); return ready(m[1], Object.fromEntries(d.map((k, i) => [k, mods[i]] as const).filter(([k, v]) => v !== undefined && !isNaN(v) && Math.round(v) !== defaults(m[1])[k]))) }
      const plain = ({ rectangle: 'rect', ellipse: 'ellipse', 'isosceles-triangle': 'triangle', 'right-triangle': 'rtTriangle', diamond: 'diamond', 'round-rectangle': 'roundRect', 'flowchart-process': 'flowChartProcess', 'flowchart-decision': 'flowChartDecision', 'flowchart-terminator': 'flowChartTerminator' } as Record<string, string>)[t]
      if (plain === 'roundRect') return ready(plain, { adj: ((mods[0] ?? 3600) / 21600) * 1e5 }); if (plain === 'triangle') return ready(plain, { adj: ((mods[0] ?? 10800) / 21600) * 1e5 }); if (plain) return ready(plain)
      return (g && customs(outlines(g, s.w * 35.28, s.h * 35.28))) || ready('rect')
    }
    if (n === 'draw:rect' || n === 'draw:caption') { const r = pts(get(e, 'draw:corner-radius')) ?? 0; if (n === 'draw:caption' && e.hasAttribute('draw:caption-point-x')) { const cx = pts(get(e, 'draw:caption-point-x')) ?? 0, cy = pts(get(e, 'draw:caption-point-y')) ?? 0, k = (v: number, a: number) => (v / (a || 1)) * 1e5; return ready('borderCallout1', { adj1: cy < 0 ? 0 : cy > s.h ? 1e5 : 5e4, adj2: cx < 0 ? 0 : cx > s.w ? 1e5 : 5e4, adj3: k(cy, s.h), adj4: k(cx, s.w) }) } return r > 0 ? ready('roundRect', { adj: Math.min(5e4, (r / (Math.min(s.w, s.h) || 1)) * 1e5) }) : ready('rect') }
    if (/^draw:(ellipse|circle)$/.test(n)) { const k = get(e, 'draw:kind'); if (!k || k === 'full') return ready('ellipse'); const a = (q: string) => (((360 - parseFloat(get(e, q) || '0')) % 360) + 360) % 360 * 60000; return ready(k === 'arc' ? 'arc' : k === 'section' ? 'pie' : 'chord', { adj1: a('draw:end-angle'), adj2: a('draw:start-angle') }) }
    if (/^draw:(polyline|polygon|path|regular-polygon)$/.test(n)) { const pt = get(e, 'draw:points').trim().split(/\s+/).join(' L'), d = get(e, 'svg:d') || (pt ? `M${pt.replace(/,/g, ' ')}${n === 'draw:polygon' ? 'Z' : ''}` : ''); return (d && custom(d, get(e, 'svg:viewBox'))) || ready('rect') }
    if (n === 'draw:connector') {
      const t = get(e, 'draw:type') || 'standard'; if (t === 'line') return ready('straightConnector1'); const d = get(e, 'svg:d'), v = get(e, 'svg:viewBox'), q = /^M\s*-?[\d.]+\s+-?[\d.]+\s*h(-?[\d.]+)\s*v-?[\d.]+\s*h(-?[\d.]+)$/.exec(d.replace(/\s+/g, ' ').trim())
      if (q && +q[1] * +q[2] > 0) return ready('bentConnector3', { adj1: (+q[1] / (+q[1] + +q[2])) * 1e5 }); if (/^\s*M\s*-?[\d.]+[\s,]+-?[\d.]+\s*[lLhHvV][\s\d.,-]+$/.test(d)) return ready('straightConnector1'); const own = d && v && s.w && s.h ? strand(d, s.fx, s.fy) : '', to = own.match(/-?[\d.]+/g)?.slice(-2).map(Number); return (to && to[0] > 0 && to[1] > 0 && custom(own, `0 0 ${to[0]} ${to[1]}`)) || ready(t === 'curve' ? 'curvedConnector3' : t === 'lines' ? 'straightConnector1' : 'bentConnector3')
    }
    return ready('line')
  }
  const lay = (g: Props, e: Element, grow: boolean): string => {
    const ins = (k: string, d: number) => E(pts(g['fo:padding-' + k] ?? g['fo:padding']) ?? d), v = g['draw:textarea-vertical-align'], h = g['draw:textarea-horizontal-align'], m = get(kids(e).find((k) => k.nodeName === 'draw:enhanced-geometry'), 'draw:text-rotate-angle'), wm = g['loext:writing-mode'] ?? g['style:writing-mode'] ?? '', vert = /^(tb-rl|tb)$/.test(wm) ? 'eaVert' : /^tb-[rl]{2}90|^vert-rl/.test(wm) ? 'vert' : /^bt-lr/.test(wm) ? 'vert270' : m && Math.abs(+m) % 360 === 90 ? (((+m % 360) + 360) % 360 === 270 ? 'vert' : 'vert270') : '', cols = +(g['fo:column-count'] ?? 1)
    const fit = g['style:shrink-to-fit'] === 'true' || g['draw:fit-to-size'] === 'shrink-to-fit' ? '<a:normAutofit v:fit="1"/>' : g['draw:auto-grow-height'] === 'true' || (g['draw:auto-grow-height'] === undefined && grow) ? '<a:spAutoFit/>' : '<a:noAutofit/>'
    return `<a:bodyPr wrap="${g['fo:wrap-option'] === 'no-wrap' ? 'none' : 'square'}" lIns="${ins('left', 7.0866)}" tIns="${ins('top', 3.5433)}" rIns="${ins('right', 7.0866)}" bIns="${ins('bottom', 3.5433)}" anchor="${{ middle: 'ctr', bottom: 'b' }[v ?? ''] ?? 't'}"${h === 'center' ? ' anchorCtr="1"' : ''}${vert ? ` vert="${vert}"` : ''}${cols > 1 ? ` numCol="${Math.min(16, cols)}" spcCol="${E(pts(g['fo:column-gap']) ?? 0)}"` : ''}>${fit}</a:bodyPr>`
  }
  const nameOf = (e: Element, n: number) => esc(get(e, 'draw:name') || `${isFrame(e) ? 'Object' : LINES.test(e.nodeName) ? 'Line' : e.nodeName === 'draw:g' ? 'Group' : 'Shape'} ${n}`)
  const about = (e: Element) => { const t = kids(e).find((k) => k.nodeName === 'svg:title')?.textContent, d = kids(e).find((k) => k.nodeName === 'svg:desc')?.textContent; return (d ? ` descr="${esc(d)}"` : '') + (t ? ` title="${esc(t)}"` : '') }
  /** Numbers for everything on a page, before anything points at them. */
  const count = (page: Element, p: Part) => { const go = (l: Element[]) => { for (const e of l) if (SHAPE.test(e.nodeName)) { if (e.nodeName !== 'draw:a') { p.ids.set(e, ++p.top); for (const k of ['draw:id', 'xml:id']) if (get(e, k)) p.byName.set(get(e, k), p.top) } if (/^draw:(g|a)$/.test(e.nodeName)) go(kids(e)) } }; go(kids(page)) }
  interface Ph { type: string; idx: number }
  const thing = (e: Element, p: Part, ph: Ph | null, href = ''): string => {
    if (!SHAPE.test(e.nodeName)) return ''
    if (e.nodeName === 'draw:a') return kids(e).map((k) => thing(k, p, null, get(e, 'xlink:href'))).join('')
    const s = spotOf(e); if (!s) return ''
    const n = p.ids.get(e) ?? ++p.top, mark = ` v:o="${id}:${o.things.push(e) - 1}"`, click = href ? linkTo(p, href) : clickOf(e, p), cnv = `<p:cNvPr id="${n}" name="${nameOf(e, n)}"${about(e)}${/^(none|printer)$/.test(get(e, 'draw:display') || get(e, 'drawooo:display')) ? ' hidden="1"' : ''}${get(e, 'draw:display') === 'none' ? ' hidden="1"' : ''}>${click}</p:cNvPr>`, at = o.things.length - 1
    if (e.nodeName === 'draw:g') { const inside = kids(e).map((k) => thing(k, p, null)).join(''); return inside ? `<p:grpSp${mark}><p:nvGrpSpPr>${cnv}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${boxTo(s, 'a:xfrm', true)}</p:grpSpPr>${inside}</p:grpSp>` : '' }
    const family = e.hasAttribute('presentation:style-name') ? 'presentation' : 'graphic', sn = get(e, 'presentation:style-name') || get(e, 'draw:style-name'), g = { ...ways.line('graphic', '', p.scope, 'graphic'), ...ways.line(family, sn, p.scope, 'graphic') }, frame = isFrame(e), phx = ph ? `<p:ph type="${ph.type}"${ph.idx ? ` idx="${ph.idx}"` : ''}/>` : ''
    const inner = kids(e), empty = get(e, 'presentation:placeholder') === 'true'
    if (frame && !empty) {
      const ob = inner.find((k) => k.nodeName === 'draw:object'), pl = inner.find((k) => k.nodeName === 'draw:plugin'), pics = inner.filter((k) => k.nodeName === 'draw:image'), tab = inner.find((k) => k.nodeName === 'table:table')
      const graphic = (uri: string, x: string) => `<p:graphicFrame${mark}><p:nvGraphicFramePr>${cnv}<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${boxTo(s, 'p:xfrm')}<a:graphic><a:graphicData uri="${uri}">${x}</a:graphicData></a:graphic></p:graphicFrame>`
      if (tab) return graphic('http://schemas.openxmlformats.org/drawingml/2006/table', table(tab, p, s))
      if (ob) { const x = chart(ob, p); if (x) return graphic('http://schemas.openxmlformats.org/drawingml/2006/chart', `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${x}"/>`) }
      if (pics.length || ob || pl || inner.some((k) => /^draw:(object-ole|applet|floating-frame)$/.test(k.nodeName))) {
        const all = pics.map((k) => ({ k, f: fileOf(k) })), best = all.find((q) => q.f && /^(png|jpg|gif|webp)$/.test(kindOf(q.f.b)) && (all.length === 1 || !all.some((z) => z.f && kindOf(z.f.b) === 'svg'))) ?? all.find((q) => q.f && DRAWABLE.test(kindOf(q.f.b))), pic = best ? picture(p, best.k) : null, away = !pic && pics[0] && /^(https?|file):/.test(get(pics[0], 'xlink:href')) ? rel(p, 'image', get(pics[0], 'xlink:href'), true) : ''
        let film = ''; if (pl) { const f = fileOf(pl), ext = (/\.(\w{2,4})$/.exec(get(pl, 'xlink:href'))?.[1] ?? 'mp4').toLowerCase(), sound = /audio/.test(get(pl, 'draw:mime-type')) || /^(mp3|wav|m4a|ogg|oga|flac|wma|aac)$/.test(ext), k = sound ? 'audio' : 'video', out = !f, to = f ? '../media/' + lend(f.at, f.b, ext).slice(10) : get(pl, 'xlink:href'); if (to) film = `<a:${k}File r:link="${rel(p, k, to, out)}"/>${out ? '' : `<p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="${rel(p, 'http://schemas.microsoft.com/office/2007/relationships/media', to)}"/></p:ext></p:extLst>`}` }
        if (!pic && !away && !film) return `<p:sp${mark}><p:nvSpPr>${cnv}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${boxTo(s)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="F2F2F2"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="BFBFBF"/></a:solidFill></a:ln></p:spPr></p:sp>`
        const lum = [Math.round(share(g['draw:luminance'], 0)), Math.round(share(g['draw:contrast'], 0))], mode = g['draw:color-mode'], clear = share(g['draw:image-opacity'] ?? g['draw:opacity']), fxs = (clear < 100 ? `<a:alphaModFix amt="${Math.round(clear * 1000)}"/>` : '') + (mode === 'greyscale' ? '<a:grayscl/>' : mode === 'mono' ? '<a:biLevel thresh="50000"/>' : '') + (mode === 'watermark' ? '<a:lum bright="70000" contrast="-70000"/>' : lum[0] || lum[1] ? `<a:lum${lum[0] ? ` bright="${lum[0] * 1000}"` : ''}${lum[1] ? ` contrast="${lum[1] * 1000}"` : ''}/>` : ''), mir = g['style:mirror'] ?? ''
        const z = { ...s, fx: s.fx !== /^horizontal|\bhorizontal$|horizontal-on/.test(mir), fy: s.fy !== /vertical/.test(mir) }, card = (v: string) => (v === '<a:noFill/>' ? '' : v), line = lineOf(g, p, 'none')
        return `<p:pic${mark}><p:nvPicPr>${film && !click ? cnv.replace('></p:cNvPr>', '><a:hlinkClick r:id="" action="ppaction://media"/></p:cNvPr>') : cnv}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr>${film}</p:nvPr></p:nvPicPr><p:blipFill>${pic ? `<a:blip r:embed="${pic.id}">${fxs}</a:blip>` : away ? `<a:blip r:link="${away}">${fxs}</a:blip>` : '<a:blip/>'}${pic ? cutOf(g['fo:clip'], pic.b) : ''}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${boxTo(z)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${card(fillOf(g, p, 'none'))}${line.includes('noFill') ? '' : line}${glowOf(g)}</p:spPr></p:pic>`
      }
    }
    // Words, in a box or on a shape.
    const box = frame ? inner.find((k) => k.nodeName === 'draw:text-box') ?? e : e, mine = (pr: string) => (k: Sty) => k.auto || !(family === 'presentation' && (k.name === pr || (ph?.type === 'body' && /-outline\d$/.test(k.name) && pr.endsWith('-outline1')))), pr = ph ? `${p.master}-${ph.type === 'body' ? 'outline1' : ph.type === 'subTitle' ? 'subtitle' : ph.type}` : '', shown = !!ph && /^(title|body)$/.test(ph.type) && odf.chain(family, sn, p.scope).some((k) => k.name === pr)
    const keep = shown ? mine(pr) : () => true, tsn = get(e, 'draw:text-style-name'), lay2 = (k: string) => on(ways.line(family, sn, p.scope, k, !shown, keep), ways.line('paragraph', tsn, p.scope, k, false)), text = lay2('text'), para = lay2('paragraph'), list = ways.listOf(family, sn, p.scope), full = ways.line(family, sn, p.scope, 'text'), size = pts(text['fo:font-size']) ?? pts(full['fo:font-size']) ?? 18
    if (!shown) for (const k of ['style:text-autospace', 'loext:opacity']) if (k !== 'loext:opacity' || text['style:use-window-font-color'] === 'true') delete text[k]
    const base: Base = { text, para, list, size, outline: ph?.type === 'body' && shown ? p.master : '', shown }, ink = inkOf(p.master), def = lettersTo('defRPr', text, odf, size, ink), lst = (i: number) => paraTo(`lvl${i}pPr`, para, para, undefined, null, ink, null, () => '', def, false), lstStyle = lst(1) ? `<a:lstStyle>${(ph?.type === 'body' ? [1, 2, 3, 4, 5, 6, 7, 8, 9] : [1, 2, 3]).map(lst).join('')}</a:lstStyle>` : '<a:lstStyle/>'
    const text2 = (words: string) => `<p:txBody>${lay({ ...g }, e, frame)}${lstStyle}${words}</p:txBody>`
    if (LINES.test(e.nodeName)) {
      const geo = shapeOf(e, s), tie = (k: 'start' | 'end') => { const t = p.byName.get(get(e, `draw:${k}-shape`)), i = +(get(e, `draw:${k}-glue-point`) || 0); return t ? `<a:${k === 'start' ? 'stCxn' : 'endCxn'} id="${t}" idx="${i > 3 ? i - 4 : [0, 3, 2, 1][i] ?? 0}"/>` : '' }, sp = `<p:spPr>${boxTo(s)}${geo}<a:noFill/>${lineOf(g, p, 'solid')}${glowOf(g)}</p:spPr>`, words = linesOf(e).some((l) => l.p.textContent)
      return e.nodeName === 'draw:measure' || words ? `<p:sp${mark}><p:nvSpPr>${cnv}<p:cNvSpPr/><p:nvPr/></p:nvSpPr>${sp}${text2(body(e, p, base, false))}</p:sp>` : `<p:cxnSp${mark}><p:nvCxnSpPr>${cnv}<p:cNvCxnSpPr>${tie('start')}${tie('end')}</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>${sp}</p:cxnSp>`
    }
    void at
    return `<p:sp${mark}><p:nvSpPr>${cnv}<p:cNvSpPr${frame && !ph ? ' txBox="1"' : ''}>${ph ? '<a:spLocks noGrp="1"/>' : ''}</p:cNvSpPr><p:nvPr>${phx}</p:nvPr></p:nvSpPr><p:spPr>${boxTo(s)}${frame ? '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' : shapeOf(e, s)}${fillOf(g, p, frame ? 'none' : 'solid')}${lineOf(g, p, frame ? 'none' : 'solid')}${glowOf(g)}</p:spPr>${text2(empty ? '<a:p/>' : body(box, p, base, false))}</p:sp>`
  }
  /** How much of each side of a picture is cut away. Lengths are of the picture in its own size. */
  const cutOf = (s: string | undefined, b: Uint8Array): string => { const m = /rect\(([^)]*)\)/.exec(s ?? ''), n = m && sizeOf(b); if (!m || !n) return ''; const [t, r, d, l] = m[1].split(/[\s,]+/).map((x) => pts(x) ?? 0), q = (a: number, z: number) => Math.round((a / z) * 1e5); return t || r || d || l ? `<a:srcRect l="${q(l, n.w)}" t="${q(t, n.h)}" r="${q(r, n.w)}" b="${q(d, n.h)}"/>` : '' }
  let charts = 0
  const chart = (ob: Element, p: Part): string => {
    const at = get(ob, 'xlink:href').replace(/^\.\//, '').replace(/\/$/, ''), d = at && odf.zip.has(at + '/content.xml') ? odf.zip.xml(at + '/content.xml') : null; if (!d || !kid(kid(d.documentElement, 'body'), 'chart')) return ''
    const inner = Odf.inside(d, odf, odf.zip.has(at + '/styles.xml') ? odf.zip.xml(at + '/styles.xml') : null), c = chartIn(inner, (n) => n); if (!c) return ''
    const x = new DOMParser().parseFromString(EMPTY, 'application/xml'), path = `ppt/charts/chart${++charts}.xml`; write(x, null, c, (q) => q, (q: Data) => (typeof q === 'string' ? [] : q.lit.map((v) => ({ v, t: v === null ? '' : String(v) }))))
    const q = part(path, 'content', p.master); try { dress(x, inner, inkOf(p.master), (e) => picture(q, e, at + '/')) } catch (e) { console.warn('chart', e) }; close(q)
    put(path, new XMLSerializer().serializeToString(x.documentElement)); say(path, 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml'); o.media.set(path, at); return rel(p, 'chart', `../charts/chart${charts}.xml`)
  }
  const table = (t: Element, p: Part, s: Spot): string => {
    const cols: number[] = [], grid = gridOf(t), { rows } = grid; for (const k of grid.cols) cols.push(pts(ways.line('table-column', get(k, 'table:style-name'), p.scope, 'table-column')['style:column-width']) ?? 0)
    const sum = cols.reduce((a, b2) => a + b2, 0), wide = cols.map((w) => (sum ? (w / sum) * s.w : s.w / cols.length)), high = rows.map((r) => { const g = ways.line('table-row', get(r.el, 'table:style-name'), p.scope, 'table-row'); return pts(g['style:row-height']) ?? pts(g['style:min-row-height']) ?? s.h / rows.length })
    // The looks of a whole table, by where a cell stands in it.
    const named = get(t, 'table:template-name'), tpl = named ? [...odf.extra.values()].find((e) => e.nodeName === 'table:table-template' && [get(e, 'table:name'), get(e, 'text:style-name'), get(e, 'table:style-name')].includes(named)) ?? kids(kid(odf.styles?.documentElement ?? null, 'styles')).find((e) => e.nodeName === 'table:table-template' && [get(e, 'table:name'), get(e, 'text:style-name'), get(e, 'table:style-name')].includes(named)) : undefined
    const piece = (n: string) => { const e = kids(tpl).find((k) => k.localName === n); return get(e, 'text:style-name') || get(e, 'table:style-name') }, use = (n: string) => get(t, `table:use-${n}-styles`) === 'true', R2 = rows.length, C = cols.length
    const under = (r: number, c: number): string[] => (tpl ? ['body', use('banding-rows') && ((r - (use('first-row') ? 1 : 0)) % 2 ? 'even-rows' : 'odd-rows'), use('banding-columns') && ((c - (use('first-column') ? 1 : 0)) % 2 ? 'even-columns' : 'odd-columns'), use('last-column') && c === C - 1 && 'last-column', use('first-column') && !c && 'first-column', use('last-row') && r === R2 - 1 && 'last-row', use('first-row') && !r && 'first-row'] : []).filter((x): x is string => !!x).map(piece).filter(Boolean)
    const edge = (v: string | undefined, tag: string): string => { const m = /^\s*([\d.]+\w+)\s+([\w-]+)\s+(#\w+)/.exec(v ?? ''); return v === undefined ? '' : !m || m[2] === 'none' ? `<a:${tag} w="0"><a:noFill/></a:${tag}>` : `<a:${tag} w="${E(pts(m[1]) ?? 1)}"${m[2] === 'double' ? ' cmpd="dbl"' : ''}><a:solidFill><a:srgbClr val="${hex(m[3]) ?? '000000'}"/></a:solidFill>${/dash/.test(m[2]) ? '<a:prstDash val="dash"/>' : /dot/.test(m[2]) ? '<a:prstDash val="sysDot"/>' : ''}</a:${tag}>` }
    const taken = new Map<string, [number, number]>()
    const cell = (e: Element | undefined, r: number, c: number): string => {
      const by = taken.get(`${r},${c}`); if (by || !e || e.nodeName !== 'table:table-cell') return `<a:tc${by && by[1] < c ? ' hMerge="1"' : ''}${by && by[0] < r ? ' vMerge="1"' : ''}><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>`
      const w = many(e, 'table:number-columns-spanned'), h = many(e, 'table:number-rows-spanned'); for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) if (i || j) taken.set(`${r + i},${c + j}`, [r, c])
      const own = get(e, 'table:style-name') || get(rows[r].el, 'table:default-cell-style-name'), names = [...under(r, c), own].filter(Boolean), all = (k: string) => { const q: Props = {}; on(q, ways.line('table-cell', '', p.scope, k)); for (const n of names) on(q, ways.line('table-cell', n, p.scope, k, false)); return q }
      const g = { ...all('table-cell'), ...all('graphic') }, text = on(ways.line('graphic', '', p.scope, 'text'), all('text')), para = all('paragraph'), ed = { ...g, ...para }, ins = (k: string, d: number) => E(pts(g['fo:padding-' + k] ?? g['fo:padding']) ?? d), side = (k: string) => ed['fo:border-' + k] ?? ed['fo:border']
      delete text['loext:opacity']; const clean: Props = {}; for (const [k, v] of Object.entries(para)) if (!/border|padding/.test(k)) clean[k] = v
      const fill = g['draw:fill'] ?? (hex(g['fo:background-color']) ? '' : 'none'), paint = fill === '' ? inkOf(p.master)(g['fo:background-color']) : fillOf({ ...g, 'draw:fill-color': g['draw:fill-color'] ?? g['fo:background-color'] }, p, 'none')
      return `<a:tc${w > 1 ? ` gridSpan="${w}"` : ''}${h > 1 ? ` rowSpan="${h}"` : ''}><a:txBody><a:bodyPr/><a:lstStyle/>${body(e, p, { text, para: clean, list: undefined, size: pts(text['fo:font-size']) ?? 18, outline: '', shown: false }, true)}</a:txBody><a:tcPr marL="${ins('left', 7.0866)}" marR="${ins('right', 7.0866)}" marT="${ins('top', 3.5433)}" marB="${ins('bottom', 3.5433)}" anchor="${{ middle: 'ctr', bottom: 'b' }[g['draw:textarea-vertical-align'] ?? g['style:vertical-align'] ?? ''] ?? 't'}">${edge(side('left'), 'lnL')}${edge(side('right'), 'lnR')}${edge(side('top'), 'lnT')}${edge(side('bottom'), 'lnB')}${paint}</a:tcPr></a:tc>`
    }
    const flag = (n: string, a: string) => (use(n) ? ` ${a}="1"` : '')
    return `<a:tbl><a:tblPr${flag('first-row', 'firstRow')}${flag('first-column', 'firstCol')}${flag('last-row', 'lastRow')}${flag('last-column', 'lastCol')}${flag('banding-rows', 'bandRow')}${flag('banding-columns', 'bandCol')}/><a:tblGrid>${wide.map((w, i) => `<a:gridCol w="${E(w)}" v:c="${i}"/>`).join('')}</a:tblGrid>${rows.map((r, i) => `<a:tr h="${E(high[i])}" v:r="${i}">${cols.map((_, c) => cell(r.cells[c], i, c)).join('')}</a:tr>`).join('')}</a:tbl>`
  }

  // ---- pages

  const TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
  const backOf = (name: string, p: Part, also = ''): string => { const g = ways.line('drawing-page', name, p.scope, 'drawing-page', false); let q = g; if ((g['draw:fill'] === undefined || g['draw:fill'] === 'none') && also) { const b2 = ways.line('presentation', also, 'styles', 'graphic', false); if (b2['draw:fill']) q = b2 } return q['draw:fill'] === undefined || q['draw:fill'] === 'none' ? '' : `<p:bg><p:bgPr>${fillOf(q, p, 'none')}<a:effectLst/></p:bgPr></p:bg>` }
  const classes = (page: Element) => kids(page).map((e) => get(e, 'presentation:class')), planOf = (page: Element) => { const c = classes(page), t = c.includes('title'), n = c.filter((x) => x === 'outline').length; return c.includes('subtitle') && !n ? 'title' : n > 1 ? 'two' : n ? 'text' : t ? 'only' : 'blank' }
  const phs = (page: Element): Map<Element, Ph> => { const m = new Map<Element, Ph>(); let n = 0, t = false, out = 20; for (const e of kids(page)) { const c = get(e, 'presentation:class'), foot = FOOT.find((f) => f[0] === c), empty = get(e, 'presentation:placeholder') === 'true'; if (!isFrame(e)) continue; if (c === 'title' && !t) { t = true; m.set(e, { type: 'title', idx: 0 }) } else if (c === 'subtitle' && !n) { n++; m.set(e, { type: 'subTitle', idx: 1 }) } else if (c === 'outline') m.set(e, { type: 'body', idx: ++n }); else if (foot) { if (![...m.values()].some((x) => x.idx === foot[3])) m.set(e, { type: foot[2], idx: foot[3] }) } else if (empty && c && !/^(notes|header|page|handout)$/.test(c)) m.set(e, { type: ({ graphic: 'pic', chart: 'chart', table: 'tbl', orgchart: 'dgm' } as Record<string, string>)[c] ?? 'obj', idx: ++out }) } return m }
  const used = new Map<string, Set<string>>(masters.map((m) => [get(m, 'style:name'), new Set<string>()])), home = (page: Element) => (used.has(get(page, 'draw:master-page-name')) ? get(page, 'draw:master-page-name') : get(masters[0], 'style:name'))
  for (const g of pages) used.get(home(g))!.add(planOf(g)); if (masters.length > 2) for (const m of masters) { const u = used.get(get(m, 'style:name'))!; if (!u.size) u.add(planOf(m)) } else for (const u of used.values()) for (const x of PLANS) u.add(x[0])
  const plans: Plan[] = [], layoutFor = new Map<string, string>(), main = part('ppt/presentation.xml', 'styles', get(masters[0], 'style:name')), ids: string[] = []; let big = 2147483648
  masters.forEach((m, mi) => {
    const name = get(m, 'style:name'), label = esc(get(m, 'style:display-name') || name.replace(/_20_/g, ' ')), path = `ppt/slideMasters/slideMaster${mi + 1}.xml`, p = part(path, 'styles', name), ink = inkOf(name), tp = `ppt/theme/theme${mi + 1}.xml`, c = colors.get(name)!, of = phs(m); count(m, p)
    const sty = (n: string, k: string) => ways.line('presentation', `${name}-${n}`, 'styles', k), list = ways.listOf('presentation', `${name}-outline1`, 'styles')
    const lv = (n: string, i: number, mark: Element | null) => { const t = sty(n, 'text'), q = sty(n, 'paragraph'); return paraTo(`lvl${i}pPr`, q, q, mark, null, ink, null, bullet(p), lettersTo('defRPr', t, odf, pts(t['fo:font-size']) ?? 18, ink)) }
    const titleStyle = lv('title', 1, null), bodyStyle = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => lv('outline' + i, i, kids(list).find((k) => get(k, 'text:level') === String(i)) ?? null)).join(''), other = ways.line('graphic', 'standard', 'styles', 'text'), otherStyle = `<a:lvl1pPr>${lettersTo('defRPr', other, odf, 18, ink)}</a:lvl1pPr>`
    const shapes = kids(m).map((e) => thing(e, p, of.get(e) ?? null)).join(''), layouts: string[] = [], want = used.get(name)!, box = (n: string) => kids(m).filter((e) => get(e, 'presentation:class') === n && isFrame(e)).map(spotOf).find(Boolean)
    const size = pageSize(m); rel(p, 'theme', `../theme/theme${mi + 1}.xml`); ids.push(`<p:sldMasterId id="${big++}" r:id="${rel(main, 'slideMaster', `slideMasters/slideMaster${mi + 1}.xml`)}"/>`)
    for (const [kind, called, list2] of PLANS) if (want.has(kind)) {
      const n = plans.length + 1, lp = part(`ppt/slideLayouts/slideLayout${n}.xml`, 'styles', name); plans.push({ kind, path: lp.path, master: mi }); layoutFor.set(`${name}|${kind}`, lp.path); rel(lp, 'slideMaster', `../slideMasters/slideMaster${mi + 1}.xml`); layouts.push(`<p:sldLayoutId id="${big++}" r:id="${rel(p, 'slideLayout', `../slideLayouts/slideLayout${n}.xml`)}"/>`)
      let i = 1, k = 0; const full = box('outline') ?? box('subtitle') ?? { x: size.w * 0.05, y: size.h * 0.27, w: size.w * 0.9, h: size.h * 0.65, rot: 0, fx: false, fy: false }
      const sub = ways.line('presentation', `${name}-subtitle`, 'styles', 'text'), subp = ways.line('presentation', `${name}-subtitle`, 'styles', 'paragraph'), low = (t: string, idx: number, title: string, xfrm: string, style = '') => `<p:sp><p:nvSpPr><p:cNvPr id="${++i}" name="${title} ${i - 1}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${t}"${idx ? ` idx="${idx}"` : ''}/></p:nvPr></p:nvSpPr><p:spPr>${xfrm}</p:spPr><p:txBody><a:bodyPr/>${style ? `<a:lstStyle>${style}</a:lstStyle>` : '<a:lstStyle/>'}<a:p/></p:txBody></p:sp>`
      const sps = list2.map((x) => { if (x === 'title') return low('title', 0, 'Title', box('title') ? '' : boxTo({ x: size.w * 0.05, y: size.h * 0.05, w: size.w * 0.9, h: size.h * 0.17, rot: 0, fx: false, fy: false })); k++; const half = { ...full, x: full.x + (k - 1) * (full.w * 0.51), w: full.w * 0.49 }; return x === 'subtitle' ? low('subTitle', 1, 'Subtitle', boxTo(full), paraTo('lvl1pPr', subp, subp, null, null, ink, null, () => '', lettersTo('defRPr', sub, odf, pts(sub['fo:font-size']) ?? 18, ink))) : low('body', k, 'Text', kind === 'two' ? boxTo(half) : box('outline') ? '' : boxTo(full)) }).join('')
      const foot = FOOT.filter((f) => kids(m).some((e) => get(e, 'presentation:class') === f[0])).map((f) => low(f[2], f[3], { dt: 'Date', ftr: 'Footer', sldNum: 'Number' }[f[2]] ?? '', '')).join('')
      put(lp.path, `<p:sldLayout ${SPACES} ${{ title: 'type="title"', text: 'type="tx"', two: 'type="twoObj"', only: 'type="titleOnly"', blank: 'type="blank"' }[kind]} preserve="1" v:kind="${kind}"><p:cSld name="${masters.length > 1 ? (want.size > 1 ? `${label}: ${called}` : label) : called}"><p:spTree>${TREE}${sps}${foot}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`); say(lp.path, T + 'slideLayout+xml'); close(lp)
    }
    const face = (n: string) => esc(odf.font(sty(n, 'text')) ?? 'Liberation Sans'), al = (k: string) => `<a:${k}><a:srgbClr val="${c[k]}"/></a:${k}>`
    put(path, `<p:sldMaster ${SPACES} v:o="${id}:${mi}"><p:cSld name="${label}">${backOf(get(m, 'draw:style-name'), p, `${name}-background`) || '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>'}<p:spTree>${TREE}${shapes}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${layouts.join('')}</p:sldLayoutIdLst><p:txStyles><p:titleStyle>${titleStyle}</p:titleStyle><p:bodyStyle>${bodyStyle}</p:bodyStyle><p:otherStyle>${otherStyle}</p:otherStyle></p:txStyles></p:sldMaster>`); say(path, T + 'slideMaster+xml'); close(p)
    const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', ln = `<a:ln w="9525">${fill}</a:ln>`, ef = '<a:effectStyle><a:effectLst/></a:effectStyle>'
    put(tp, `<a:theme xmlns:a="${NS.a}" name="${label}"><a:themeElements><a:clrScheme name="${label}">${['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map(al).join('')}</a:clrScheme><a:fontScheme name="${label}"><a:majorFont><a:latin typeface="${face('title')}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${face('outline1')}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="${label}"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${ln.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${ef.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`); say(tp, 'application/vnd.openxmlformats-officedocument.theme+xml')
  })
  function pageSize(m: Element): { w: number; h: number } { const l = odf.layouts.get(get(m, 'style:page-layout-name')), g = props(kids(l).find((k) => k.nodeName === 'style:page-layout-properties')); return { w: pts(g['fo:page-width']) ?? 720, h: pts(g['fo:page-height']) ?? 405 } }

  let notes = 0; const sld: string[] = []
  pages.forEach((g, i) => {
    const name = home(g), path = `ppt/slides/slide${i + 1}.xml`, p = part(path, 'content', name, i), of = phs(g), d = ways.line('drawing-page', get(g, 'draw:style-name'), 'content', 'drawing-page', false); count(g, p)
    rel(p, 'slideLayout', '../slideLayouts/' + layoutFor.get(`${name}|${planOf(g)}`)!.slice(17))
    const shapes = kids(g).map((e) => thing(e, p, of.get(e) ?? null)).join('')
    // The date, the footer and the number of its master, where the page says it shows them.
    const foot = FOOT.filter((f) => d[f[1]] !== 'false' && ![...of.values()].some((x) => x.idx === f[3])).map((f) => {
      const m = kids(masters.find((x) => get(x, 'style:name') === name)!).find((e) => get(e, 'presentation:class') === f[0]); if (!m) return ''
      const decl = f[4] ? decls.get(`${f[4]}/${get(g, `presentation:use-${f[4]}-name`)}`) : undefined, text = f[2] === 'sldNum' ? `<a:fld id="{${guid()}}" type="slidenum"><a:rPr/><a:t>${i + 1}</a:t></a:fld>` : f[2] === 'dt' && get(decl, 'presentation:source') !== 'fixed' ? (decl ? `<a:fld id="{${guid()}}" type="datetime1"><a:rPr/><a:t>${esc(decl.textContent || ' ')}</a:t></a:fld>` : '') : decl?.textContent ? `<a:r><a:rPr/><a:t>${esc(decl.textContent)}</a:t></a:r>` : ''
      return text ? `<p:sp v:f="${f[0]}"><p:nvSpPr><p:cNvPr id="${++p.top}" name="${{ dt: 'Date', ftr: 'Footer', sldNum: 'Number' }[f[2]]} ${p.top - 1}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${f[2]}" idx="${f[3]}"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${text}</a:p></p:txBody></p:sp>` : ''
    }).join('')
    const nt = kids(g).find((e) => e.nodeName === 'presentation:notes'), nb = kids(nt).find((e) => get(e, 'presentation:class') === 'notes' && get(e, 'presentation:placeholder') !== 'true'), nbox = kids(nb).find((e) => e.nodeName === 'draw:text-box')
    if (nbox && linesOf(nbox).some((l) => l.p.textContent)) {
      const np = part(`ppt/notesSlides/notesSlide${++notes}.xml`, 'content', name, i); rel(np, 'notesMaster', '../notesMasters/notesMaster1.xml'); rel(np, 'slide', `../slides/slide${i + 1}.xml`); rel(p, 'notesSlide', `../notesSlides/notesSlide${notes}.xml`)
      const words = body(nbox, np, { text: {}, para: {}, list: undefined, size: 20, outline: '', shown: false }, false)
      put(np.path, `<p:notes ${SPACES}><p:cSld><p:spTree>${TREE}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${words}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`); say(np.path, T + 'notesSlide+xml'); close(np)
    }
    const sound = (e: Element): string => { const f = fileOf(e); return f ? rel(p, 'audio', '../media/' + lend(f.at, f.b, (/\.(\w{2,4})$/.exec(get(e, 'xlink:href'))?.[1] ?? 'wav').toLowerCase()).slice(10)) : '' }
    const aim = (n: string): Aim | null => { const s = p.byName.get(n); if (s) return { spid: String(s) }; const q = paras.get(n); return q ?? null }, paras = new Map<string, Aim>(); for (const [e, n] of p.ids) if (e.nodeName !== 'draw:g') linesOf(kids(e).find((k) => k.nodeName === 'draw:text-box') ?? e).forEach((l, k) => { for (const x of ['xml:id', 'text:id']) if (get(l.p, x)) paras.set(get(l.p, x), { spid: String(n), para: k }) })
    const timing = timingIn(g, aim, (e) => `v:a="${id}:${o.effects.push(e) - 1}"`, sound)
    put(path, `<p:sld ${SPACES}${d['presentation:visibility'] === 'hidden' ? ' show="0"' : ''}${d['presentation:background-objects-visible'] === 'false' ? ' showMasterSp="0"' : ''} v:o="${id}:${i}"><p:cSld${get(g, 'draw:name') ? ` name="${esc(get(g, 'draw:name'))}"` : ''}>${d['presentation:background-visible'] === 'false' && !(d['draw:fill'] && d['draw:fill'] !== 'none') ? '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' : backOf(get(g, 'draw:style-name'), p)}<p:spTree>${TREE}${shapes}${foot}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${changeIn(d)}${timing}</p:sld>`); say(path, T + 'slide+xml'); close(p)
    sld.push(`<p:sldId id="${256 + i}" r:id="${rel(main, 'slide', `slides/slide${i + 1}.xml`)}"/>`)
  })
  let nm = ''
  if (notes) {
    const q = part('ppt/notesMasters/notesMaster1.xml', 'styles', main.master); rel(q, 'theme', `../theme/theme${masters.length + 1}.xml`); nm = `<p:notesMasterIdLst><p:notesMasterId r:id="${rel(main, 'notesMaster', 'notesMasters/notesMaster1.xml')}"/></p:notesMasterIdLst>`; files[`ppt/theme/theme${masters.length + 1}.xml`] = files['ppt/theme/theme1.xml']; say(`ppt/theme/theme${masters.length + 1}.xml`, 'application/vnd.openxmlformats-officedocument.theme+xml')
    const ph = (n: number, name: string, t: string, x: string) => `<p:sp><p:nvSpPr><p:cNvPr id="${n}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${t}" idx="${n}"/></p:nvPr></p:nvSpPr><p:spPr>${x}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>${t === 'body' ? '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Notes</a:t></a:r></a:p></p:txBody>' : ''}</p:sp>`
    put(q.path, `<p:notesMaster ${SPACES}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${TREE}${ph(2, 'Slide', 'sldImg', '<a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm>')}${ph(3, 'Notes', 'body', '<a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm>')}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:notesMaster>`); say(q.path, T + 'notesMaster+xml'); close(q)
  }
  const size = pageSize(masters.find((m) => get(m, 'style:name') === (pages[0] ? home(pages[0]) : main.master)) ?? masters[0]), base = ways.line('graphic', '', 'styles', 'text'), set = kids(odf.body).find((e) => e.nodeName === 'presentation:settings')
  put('ppt/presentation.xml', `<p:presentation ${SPACES}><p:sldMasterIdLst>${ids.join('')}</p:sldMasterIdLst>${nm}<p:sldIdLst>${sld.join('')}</p:sldIdLst><p:sldSz cx="${E(size.w)}" cy="${E(size.h)}"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:lvl1pPr marL="0" algn="l">${lettersTo('defRPr', { ...base, 'loext:opacity': '100%' }, odf, 18, inkOf(main.master))}</a:lvl1pPr></p:defaultTextStyle></p:presentation>`); say('ppt/presentation.xml', T + 'presentation.main+xml')
  const pp = part('ppt/presProps.xml', 'styles', ''), loop = get(set, 'presentation:endless') === 'true'; put(pp.path, `<p:presentationPr ${SPACES}>${set ? `<p:showPr${loop ? ' loop="1"' : ''}><p:present/><p:sldAll/></p:showPr>` : ''}</p:presentationPr>`); say(pp.path, T + 'presProps+xml'); rel(main, 'presProps', 'presProps.xml'); close(main)
  put('_rels/.rels', `<Relationships xmlns="${NS.rel}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="ppt/presentation.xml"/></Relationships>`)
  put('[Content_Types].xml', `<Types xmlns="${NS.ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...exts].map((x) => `<Default Extension="${x}" ContentType="${FILMS[x] ?? mime('a.' + x)}"/>`).join('')}${types.join('')}</Types>`)
  const z = new Package(new Uint8Array([0x50, 0x4b, 5, 6, ...Array(18).fill(0)])); for (const [q, s] of Object.entries(files)) z.put(q, s); o.pptx = z.pack(); return o
}
export const FILMS: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv', mpg: 'video/mpeg', ogv: 'video/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac', wma: 'audio/x-ms-wma', aac: 'audio/aac' }
