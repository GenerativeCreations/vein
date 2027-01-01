/**
 * OpenDocument, as far as letters, tables and slides share it: the parts of a file, its styles, and how letters and
 * paragraphs look there and in Word's words. Both ways, so a change made in the editor finds its way back.
 */
import { Package, att, kid, kids } from './ooxml'

export type Props = Record<string, string>
export const ODF = {
  office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0', style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0', text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0', table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
  draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0', fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0', xlink: 'http://www.w3.org/1999/xlink', dc: 'http://purl.org/dc/elements/1.1/', meta: 'urn:oasis:names:tc:opendocument:xmlns:meta:1.0',
  number: 'urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0', svg: 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0', chart: 'urn:oasis:names:tc:opendocument:xmlns:chart:1.0', presentation: 'urn:oasis:names:tc:opendocument:xmlns:presentation:1.0', of: 'urn:oasis:names:tc:opendocument:xmlns:of:1.2',
  loext: 'urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0', manifest: 'urn:oasis:names:tc:opendocument:xmlns:manifest:1.0', config: 'urn:oasis:names:tc:opendocument:xmlns:config:1.0', math: 'http://www.w3.org/1998/Math/MathML', smil: 'urn:oasis:names:tc:opendocument:xmlns:smil-compatible:1.0', anim: 'urn:oasis:names:tc:opendocument:xmlns:animation:1.0',
  xml: 'http://www.w3.org/XML/1998/namespace',
} as const
export const get = (e: Element | null | undefined, n: string) => e?.getAttribute(n) ?? ''
/** A length in points. */
export const pts = (s: string | undefined | null): number | null => { const m = /^\s*(-?[\d.]+)\s*(cm|mm|in|inch|pt|pc|px|)\s*$/.exec(s ?? ''); return m ? Number(m[1]) * ({ cm: 72 / 2.54, mm: 72 / 25.4, in: 72, inch: 72, pt: 1, pc: 12, px: 0.75 }[m[2]] ?? 1) : null }
export const tw = (s: string | undefined | null): number | null => { const n = pts(s); return n === null ? null : Math.round(n * 20) }
export const emu = (s: string | undefined | null): number => Math.round((pts(s) ?? 0) * 12700)
export const inch = (twips: number): string => `${+(twips / 1440).toFixed(4)}in`
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
export const props = (e: Element | null | undefined): Props => { const o: Props = {}; if (e) for (const a of e.attributes) o[a.name] = a.value; return o }

/** An element written out so that two of them are equal when they say the same: attributes in order, without prefixes and without what Word numbers anew. */
export function canon(e: Element, leave?: (e: Element) => boolean): string {
  const a: string[] = []
  for (const x of e.attributes) if (!/^xmlns(:|$)/.test(x.name) && !/^(rsid|paraId|textId)/.test(x.localName)) a.push(`${x.localName}=${x.value}`)
  let s = `<${e.localName} ${a.sort().join(' ')}>`
  for (const c of e.childNodes) if (c.nodeType === 3) s += c.nodeValue; else if (c.nodeType === 1 && !leave?.(c as Element)) s += canon(c as Element, leave)
  return s + '>'
}

export type Scope = 'content' | 'styles'
export interface Sty { name: string; family: string; up: string; auto: boolean; el: Element }
const PART = { text: 'text', para: 'paragraph', cell: 'table-cell', col: 'table-column', row: 'table-row', table: 'table', graf: 'graphic', page: 'drawing-page', section: 'section', chart: 'chart' } as const
export type Kind = keyof typeof PART

/** One style on top of another. "The color of the window" takes away a color that was said below. */
export function over(o: Props, t: Props): Props {  if (t['fo:color'] && !t['style:use-window-font-color']) delete o['style:use-window-font-color']; if (t['style:use-window-font-color'] === 'true' && !t['fo:color']) { delete o['fo:color']; delete o['loext:opacity'] } return Object.assign(o, t) }

export class Odf {
  zip: Package
  content: XMLDocument
  styles: XMLDocument | null
  body: Element
  private all: Record<Scope | 'named', Map<string, Sty>> = { content: new Map(), styles: new Map(), named: new Map() }
  private basic = new Map<string, Sty>()
  private listsOf: Record<Scope | 'named', Map<string, Element>> = { content: new Map(), styles: new Map(), named: new Map() }
  /** Gradients, pictures to fill with, dashes, arrows, and number formats. */
  extra = new Map<string, Element>()
  faces = new Map<string, string>()
  masters = new Map<string, Element>()
  layouts = new Map<string, Element>()
  outline: Element | null = null
  /** A part inside the file with styles of its own, such as a chart. */
  static inside(content: XMLDocument, o: Odf, styles: XMLDocument | null = null): Odf { return new Odf({ zip: o.zip, content, styles }) }
  constructor(from: Uint8Array | { zip: Package; content: XMLDocument; styles: XMLDocument | null }) {
    this.zip = from instanceof Uint8Array ? new Package(from) : from.zip
    if (/encryption-data/.test(this.zip.text('META-INF/manifest.xml'))) throw new Error('This file has a password. Vein cannot open those yet.')
    const c = from instanceof Uint8Array ? this.zip.xml('content.xml') : from.content
    if (!c) throw new Error('This is not an OpenDocument file, or it is damaged.')
    this.content = c; this.styles = from instanceof Uint8Array ? this.zip.xml('styles.xml') : from.styles
    for (const [scope, d] of [['styles', this.styles], ['content', c]] as const) if (d) for (const part of kids(d.documentElement)) {
      const n = part.nodeName
      if (n === 'office:font-face-decls') for (const f of kids(part)) this.faces.set(get(f, 'style:name'), get(f, 'svg:font-family').replace(/['"]/g, ''))
      if (n === 'office:master-styles') for (const m of kids(part)) if (m.nodeName === 'style:master-page') this.masters.set(get(m, 'style:name'), m)
      if (n !== 'office:styles' && n !== 'office:automatic-styles') continue
      const to = n === 'office:styles' ? 'named' : scope
      for (const e of kids(part)) this.learn(e, to)
    }
    const body = kid(kid(c.documentElement, 'body'), 'text') ?? kid(kid(c.documentElement, 'body'), 'spreadsheet') ?? kid(kid(c.documentElement, 'body'), 'presentation') ?? kid(kid(c.documentElement, 'body'), 'drawing') ?? kids(kid(c.documentElement, 'body'))[0]
    if (!body) throw new Error('This file is damaged.')
    this.body = body
  }
  private learn(e: Element, to: Scope | 'named') {
    const name = get(e, 'style:name') || get(e, 'draw:name')
    if (e.nodeName === 'style:default-style') this.basic.set(get(e, 'style:family'), { name: '', family: get(e, 'style:family'), up: '', auto: false, el: e })
    else if (e.nodeName === 'style:style') this.all[to].set(get(e, 'style:family') + '/' + name, { name, family: get(e, 'style:family'), up: get(e, 'style:parent-style-name'), auto: to !== 'named', el: e })
    else if (e.nodeName === 'text:list-style') this.listsOf[to].set(name, e)
    else if (e.nodeName === 'text:outline-style') this.outline = e
    else if (e.nodeName === 'style:page-layout') this.layouts.set(name, e)
    else if (name) this.extra.set(e.localName + '/' + name, e), this.extra.set(name, e)
  }
  style(family: string, name: string, scope: Scope): Sty | undefined { return this.all[scope].get(family + '/' + name) ?? this.all.named.get(family + '/' + name) }
  list(name: string, scope: Scope): Element | undefined { return this.listsOf[scope].get(name) ?? this.listsOf.named.get(name) }
  named(family: string): Sty[] { return [...this.all.named.values()].filter((s) => s.family === family) }
  basis(family: string): Sty | undefined { return this.basic.get(family) }
  part(s: Sty | undefined, k: Kind): Element | null { return s ? kids(s.el).find((e) => e.nodeName === `style:${PART[k]}-properties`) ?? null : null }
  /** From the style itself up to what it is based on. */
  chain(family: string, name: string, scope: Scope): Sty[] { const out: Sty[] = []; for (let s = this.style(family, name, scope); s && out.length < 20 && !out.includes(s); s = this.style(family, s.up, scope)) out.push(s); return out }
  /** What the styles of this one place add to the named style they stand on. */
  own(family: string, name: string, scope: Scope, k: Kind): Props { const o: Props = {}; for (const s of this.chain(family, name, scope).filter((x) => x.auto).reverse()) over(o, props(this.part(s, k))); return o }
  /** The named style under it. */
  under(family: string, name: string, scope: Scope): string { return this.chain(family, name, scope).find((s) => !s.auto)?.name ?? '' }
  /** Everything together, the defaults too. */
  full(family: string, name: string, scope: Scope, k: Kind): Props { const o: Props = props(this.part(this.basic.get(family), k)); for (const s of this.chain(family, name, scope).reverse()) over(o, props(this.part(s, k))); return o }
  /** The size of the letters, in points, where sizes may be shares of what is above. */
  size(family: string, name: string, scope: Scope, base?: number): number {
    let n = base ?? pts(props(this.part(this.basic.get('paragraph'), 'text'))['fo:font-size']) ?? 12
    for (const s of this.chain(family, name, scope).reverse()) { const v = props(this.part(s, 'text'))['fo:font-size']; if (v?.endsWith('%')) n = (n * parseFloat(v)) / 100; else n = pts(v) ?? n }
    return n
  }
  font(t: Props): string | null { const f = t['style:font-name'] ? this.faces.get(t['style:font-name']) ?? t['style:font-name'] : t['fo:font-family']?.replace(/['"]/g, ''); return f ? f.split(',')[0].trim() : null }
  setting(name: string): string | null { const d = this.zip.xml('settings.xml'); if (!d) return null; for (const e of d.getElementsByTagName('config:config-item')) if (get(e, 'config:name') === name) return e.textContent; return null }
}

// ---- letters

const RPR = 'rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint vanish color spacing w kern position sz szCs highlight u effect bdr shd vertAlign rtl cs em lang'.split(' '), PPR = 'pStyle keepNext keepLines pageBreakBefore widowControl numPr suppressLineNumbers pBdr shd tabs bidi spacing ind contextualSpacing jc textAlignment outlineLvl rPr sectPr'.split(' ')
export type Bits = Record<string, string>
const order = (o: Bits, by: string[]) => by.map((k) => o[k] ?? '').join('')
export const rprOf = (o: Bits) => order(o, RPR), pprOf = (o: Bits) => order(o, PPR)
const w = (n: string, a: Record<string, string | number | null | undefined> = {}, inside = '') => { const s = Object.entries(a).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => ` w:${k}="${esc(String(v))}"`).join(''); return inside ? `<w:${n}${s}>${inside}</w:${n}>` : `<w:${n}${s}/>` }
export { w }
const six = (s: string | undefined) => { const m = /^#([0-9a-f]{6})$/i.exec(s ?? ''); return m ? m[1].toUpperCase() : null }
const sw = (n: string, yes: boolean) => w(n, yes ? {} : { val: 0 })
const UNDER: [string, string, string][] = [['wave', '', 'wave'], ['dotted', '', 'dotted'], ['dash', '', 'dash'], ['long-dash', '', 'dashLong'], ['dot-dash', '', 'dotDash'], ['dot-dot-dash', '', 'dotDotDash'], ['solid', 'bold', 'thick'], ['solid', '', 'single']]
/** `size`: how large the letters under these are, for sizes that are a share of it. */
export function lettersIn(t: Props, o: Odf, size: number): Bits {
  const b: Bits = {}, f = o.font(t), as = t['style:font-name-asian'] ? o.faces.get(t['style:font-name-asian']) ?? t['style:font-name-asian'] : t['style:font-family-asian']?.replace(/['"]/g, ''), cs = t['style:font-name-complex'] ? o.faces.get(t['style:font-name-complex']) ?? t['style:font-name-complex'] : t['style:font-family-complex']?.replace(/['"]/g, '')
  if (f || as || cs) b.rFonts = w('rFonts', { ascii: f, hAnsi: f, eastAsia: as, cs })
  const bold = (v: string) => v === 'bold' || Number(v) >= 600
  if (t['fo:font-weight']) b.b = sw('b', bold(t['fo:font-weight'])); if (t['style:font-weight-complex']) b.bCs = sw('bCs', bold(t['style:font-weight-complex']))
  if (t['fo:font-style']) b.i = sw('i', t['fo:font-style'] !== 'normal'); if (t['style:font-style-complex']) b.iCs = sw('iCs', t['style:font-style-complex'] !== 'normal')
  if (t['fo:text-transform']) b.caps = sw('caps', t['fo:text-transform'] === 'uppercase'); if (t['fo:font-variant']) b.smallCaps = sw('smallCaps', t['fo:font-variant'] === 'small-caps')
  const l = t['style:text-line-through-style'], lt = t['style:text-line-through-type']
  if (l || lt) { const yes = l !== 'none' && lt !== 'none'; if (yes && lt === 'double') b.dstrike = sw('dstrike', true); else b.strike = sw('strike', yes) }
  if (t['style:text-outline']) b.outline = sw('outline', t['style:text-outline'] === 'true'); if (t['fo:text-shadow']) b.shadow = sw('shadow', t['fo:text-shadow'] !== 'none')
  if (t['style:font-relief']) { b.emboss = sw('emboss', t['style:font-relief'] === 'embossed'); b.imprint = sw('imprint', t['style:font-relief'] === 'engraved') }
  if (t['text:display']) b.vanish = sw('vanish', t['text:display'] === 'none')
  const c = six(t['fo:color']); if (t['style:use-window-font-color'] === 'true' && !(c && t['loext:opacity'] === '100%')) b.color = w('color', { val: 'auto' }); else if (c) b.color = w('color', { val: c })
  if (t['fo:letter-spacing']) b.spacing = w('spacing', { val: t['fo:letter-spacing'] === 'normal' ? 0 : tw(t['fo:letter-spacing']) ?? 0 })
  if (t['style:text-scale']) b.w = w('w', { val: parseInt(t['style:text-scale']) || 100 })
  if (t['style:letter-kerning'] === 'true') b.kern = w('kern', { val: 1 })
  const z = (v: string | undefined) => (!v ? null : v.endsWith('%') ? (size * parseFloat(v)) / 100 : pts(v)), s = z(t['fo:font-size']), sc = z(t['style:font-size-complex'])
  if (s) b.sz = w('sz', { val: Math.round(s * 2) }); if (sc ?? s) b.szCs = w('szCs', { val: Math.round((sc ?? s)! * 2) })
  const u = t['style:text-underline-style'], ut = t['style:text-underline-type'], uw = t['style:text-underline-width'] ?? '', uc = six(t['style:text-underline-color'])
  if (u || ut) b.u = w('u', { val: u === 'none' || ut === 'none' ? 'none' : t['style:text-underline-mode'] === 'skip-white-space' ? 'words' : ut === 'double' ? (u === 'wave' ? 'wavyDouble' : 'double') : UNDER.find(([a, k]) => a === u && (!k || uw === k || uw === 'thick'))?.[2] ?? 'single', color: uc })
  if (t['fo:background-color']) b.shd = w('shd', { val: 'clear', color: 'auto', fill: six(t['fo:background-color']) ?? 'auto' })
  const at = t['style:text-position']
  if (at) { const up = at.startsWith('super') ? 33 : at.startsWith('sub') ? -33 : parseFloat(at) || 0, small = parseFloat(at.split(/\s+/)[1] ?? '100'); if (!up) b.vertAlign = w('vertAlign', { val: 'baseline' }); else if (small < 100) b.vertAlign = w('vertAlign', { val: up > 0 ? 'superscript' : 'subscript' }); else b.position = w('position', { val: Math.round((up / 100) * size * 2) }) }
  if (t['style:text-emphasize'] && !/^none/.test(t['style:text-emphasize'])) b.em = w('em', { val: /circle/.test(t['style:text-emphasize']) ? 'circle' : 'dot' })
  const la = t['fo:language'], lc = t['fo:country'], code = (x: string | undefined, y: string | undefined) => (x && x !== 'none' && x !== 'zxx' ? x + (y && y !== 'none' ? '-' + y : '') : null), a1 = code(la, lc), a2 = code(t['style:language-asian'], t['style:country-asian']), a3 = code(t['style:language-complex'], t['style:country-complex'])
  if (a1 || a2 || a3) b.lang = w('lang', { val: a1, eastAsia: a2, bidi: a3 })
  return b
}
const val = (e: Element | null) => att(e, 'val')
const yes = (e: Element) => { const v = val(e); return v === null || v === '1' || v === 'true' || v === 'on' }
const HILITE: Record<string, string> = { yellow: 'ffff00', green: '00ff00', cyan: '00ffff', magenta: 'ff00ff', blue: '0000ff', red: 'ff0000', darkBlue: '000080', darkCyan: '008080', darkGreen: '008000', darkMagenta: '800080', darkRed: '800000', darkYellow: '808000', darkGray: '808080', lightGray: 'c0c0c0', black: '000000', white: 'ffffff' }
/** And what Word's words for letters are in OpenDocument. `theme`: colors and fonts of a Word file that are names there. */
export function lettersOut(r: Element | null, theme?: (name: string) => string | null): Props {
  const t: Props = {}
  for (const e of kids(r)) {
    const v = val(e), y = yes(e)
    switch (e.localName) {
      case 'rFonts': { const th = (k: string) => { const n = att(e, k); return n ? theme?.(n) ?? null : null }, f = th('asciiTheme') ?? att(e, 'ascii') ?? att(e, 'hAnsi'), as = th('eastAsiaTheme') ?? att(e, 'eastAsia'), c = th('cstheme') ?? att(e, 'cs'); if (f) t['font'] = f; if (as) t['font-asian'] = as; if (c) t['font-complex'] = c; break }
      case 'b': t['fo:font-weight'] = t['style:font-weight-asian'] = y ? 'bold' : 'normal'; break
      case 'bCs': t['style:font-weight-complex'] = y ? 'bold' : 'normal'; break
      case 'i': t['fo:font-style'] = t['style:font-style-asian'] = y ? 'italic' : 'normal'; break
      case 'iCs': t['style:font-style-complex'] = y ? 'italic' : 'normal'; break
      case 'caps': t['fo:text-transform'] = y ? 'uppercase' : 'none'; break
      case 'smallCaps': t['fo:font-variant'] = y ? 'small-caps' : 'normal'; break
      case 'strike': t['style:text-line-through-style'] = y ? 'solid' : 'none'; t['style:text-line-through-type'] = y ? 'single' : 'none'; break
      case 'dstrike': if (y) { t['style:text-line-through-style'] = 'solid'; t['style:text-line-through-type'] = 'double' } break
      case 'outline': t['style:text-outline'] = String(y); break
      case 'shadow': t['fo:text-shadow'] = y ? '1pt 1pt' : 'none'; break
      case 'emboss': if (y) t['style:font-relief'] = 'embossed'; else t['style:font-relief'] ??= 'none'; break
      case 'imprint': if (y) t['style:font-relief'] = 'engraved'; else t['style:font-relief'] ??= 'none'; break
      case 'vanish': t['text:display'] = y ? 'none' : 'true'; break
      case 'color': { const c = att(e, 'themeColor'), x = (v && v !== 'auto' ? v : null) ?? (c ? theme?.(c) ?? null : null); if (x) { t['fo:color'] = '#' + x.replace('#', '').toLowerCase(); t['style:use-window-font-color'] = 'false' } else if (v === 'auto') t['style:use-window-font-color'] = 'true'; break }
      case 'spacing': t['fo:letter-spacing'] = Number(v) ? inch(Number(v)) : 'normal'; break
      case 'w': t['style:text-scale'] = (v ?? '100').replace('%', '') + '%'; break
      case 'kern': t['style:letter-kerning'] = String(Number(v) > 0); break
      case 'sz': t['fo:font-size'] = t['style:font-size-asian'] = Number(v) / 2 + 'pt'; break
      case 'szCs': t['style:font-size-complex'] = Number(v) / 2 + 'pt'; break
      case 'highlight': t['fo:background-color'] = v && HILITE[v] ? '#' + HILITE[v] : 'transparent'; break
      case 'shd': { const f = att(e, 'fill'); t['fo:background-color'] ??= f && /^[0-9a-f]{6}$/i.test(f) ? '#' + f.toLowerCase() : 'transparent'; break }
      case 'u': { const d = v ?? 'none', c = att(e, 'color'), k = UNDER.find(([, , n]) => n === d.replace(/Heavy$/, '').replace('wavy', 'wave')); if (d === 'none') { t['style:text-underline-style'] = 'none'; break } t['style:text-underline-style'] = /^wav/.test(d) ? 'wave' : k?.[0] ?? 'solid'; t['style:text-underline-width'] = /Heavy$|^thick/.test(d) ? 'bold' : 'auto'; t['style:text-underline-color'] = c && c !== 'auto' ? '#' + c.toLowerCase() : 'font-color'; if (/ouble$/.test(d)) t['style:text-underline-type'] = 'double'; if (d === 'words') t['style:text-underline-mode'] = 'skip-white-space'; break }
      case 'vertAlign': t['style:text-position'] = v === 'superscript' ? 'super 58%' : v === 'subscript' ? 'sub 58%' : '0% 100%'; break
      case 'position': { const s = Number(val(kid(r, 'sz')) ?? 24); t['style:text-position'] = `${Math.round((Number(v) / s) * 100)}% 100%`; break }
      case 'em': t['style:text-emphasize'] = v === 'none' ? 'none' : `${v === 'circle' ? 'circle' : 'dot'} above`; break
      case 'lang': for (const [k, a, b] of [['val', 'fo:language', 'fo:country'], ['eastAsia', 'style:language-asian', 'style:country-asian'], ['bidi', 'style:language-complex', 'style:country-complex']] as const) { const x = att(e, k); if (x) { const [l, c] = x.split(/-(?=[A-Z0-9]+$)/); t[a] = l; t[b] = c ?? 'none' } } break
    }
  }
  return t
}
/** What takes a look away again, where a style brings it. */
export const PLAINLY: Props = { 'fo:font-weight': 'normal', 'style:font-weight-asian': 'normal', 'style:font-weight-complex': 'normal', 'fo:font-style': 'normal', 'style:font-style-asian': 'normal', 'style:font-style-complex': 'normal', 'fo:text-transform': 'none', 'fo:font-variant': 'normal', 'style:text-line-through-style': 'none', 'style:text-line-through-type': 'none', 'style:text-outline': 'false', 'fo:text-shadow': 'none', 'style:font-relief': 'none', 'text:display': 'true', 'fo:letter-spacing': 'normal', 'style:text-scale': '100%', 'fo:background-color': 'transparent', 'style:text-underline-style': 'none', 'style:text-position': '0% 100%', 'style:text-emphasize': 'none', 'style:use-window-font-color': 'true' }

// ---- paragraphs

export interface Tab { at: number; kind: string; lead: string }
export const tabsOf = (p: Element | null): Tab[] | null => { const t = kids(p).find((e) => e.nodeName === 'style:tab-stops'); return t ? kids(t).map((e) => ({ at: tw(get(e, 'style:position')) ?? 0, kind: { center: 'center', right: 'right', char: 'decimal' }[get(e, 'style:type')] ?? 'left', lead: get(e, 'style:leader-text') === '.' || /dot/.test(get(e, 'style:leader-style')) ? 'dot' : get(e, 'style:leader-text') === '-' || /dash/.test(get(e, 'style:leader-style')) ? 'hyphen' : get(e, 'style:leader-text') === '_' || get(e, 'style:leader-style') === 'solid' ? 'underscore' : '' })) : null }
const LINE: Record<string, string> = { solid: 'single', dotted: 'dotted', dashed: 'dashed', double: 'double', 'fine-dashed': 'dashSmallGap', 'dash-dot': 'dotDash', 'dash-dot-dot': 'dotDotDash', inset: 'inset', outset: 'outset', ridge: 'threeDEmboss', groove: 'threeDEngrave', 'double-thin': 'double' }
/** One line around something, in Word's words, or nothing where there is none to speak of. */
export function lineIn(name: string, v: string | undefined, pad?: string): string | null {
  if (v === undefined) return null
  const m = /^\s*([\d.]+\w+|thin|medium|thick)\s+([\w-]+)\s+(#\w+)/.exec(v)
  if (!m || m[2] === 'none') return w(name, { val: 'nil' })
  const pt = pts(m[1]) ?? { thin: 0.5, medium: 1.5, thick: 3 }[m[1]] ?? 1, two = m[2].startsWith('double')
  return w(name, { val: LINE[m[2]] ?? 'single', sz: Math.max(2, Math.round((two ? pt / 3 : pt) * 8)), space: pad === undefined ? 0 : Math.min(31, Math.round(pts(pad) ?? 0)), color: six(m[3]) ?? 'auto' })
}
export function lineOut(e: Element): string {
  const v = val(e) ?? 'single'
  if (/^(nil|none)$/.test(v)) return 'none'
  const k = Object.entries(LINE).find(([, x]) => x === v)?.[0] ?? (/^(double|triple|thin|thick)./.test(v) ? 'double' : 'solid'), c = att(e, 'color'), pt = Number(att(e, 'sz') ?? 4) / 8
  return `${+(k === 'double' ? pt * 3 : pt).toFixed(2)}pt ${k} ${c && /^[0-9a-f]{6}$/i.test(c) ? '#' + c.toLowerCase() : '#000000'}`
}
const SIDES = ['top', 'left', 'bottom', 'right'] as const
/** `before`: the tab stops a style below this one set. Word adds stops, OpenDocument replaces them. `from`: what positions count from. */
export function layoutIn(p: Props, tabs: Tab[] | null = null, before: Tab[] = [], from = 0): Bits {
  const b: Bits = {}, m = (k: string) => p['fo:margin-' + k] ?? p['fo:margin']
  if (p['fo:keep-with-next']) b.keepNext = sw('keepNext', p['fo:keep-with-next'] === 'always'); if (p['fo:keep-together']) b.keepLines = sw('keepLines', p['fo:keep-together'] === 'always')
  if (p['fo:break-before']) b.pageBreakBefore = sw('pageBreakBefore', p['fo:break-before'] === 'page')
  if (p['fo:widows'] ?? p['fo:orphans']) b.widowControl = sw('widowControl', Number(p['fo:widows'] ?? p['fo:orphans']) > 1)
  if (p['text:number-lines'] === 'false') b.suppressLineNumbers = sw('suppressLineNumbers', true)
  const edges = SIDES.map((s) => lineIn(s, p['fo:border-' + s] ?? p['fo:border'], p['fo:padding-' + s] ?? p['fo:padding'] ?? '0pt')); if (edges.some(Boolean)) b.pBdr = w('pBdr', {}, edges.join(''))
  if (p['fo:background-color']) b.shd = w('shd', { val: 'clear', color: 'auto', fill: six(p['fo:background-color']) ?? 'auto' })
  if (tabs) { const all = [...before.filter((x) => !tabs.some((t) => t.at === x.at)).map((t) => ({ ...t, kind: 'clear', lead: '' })), ...tabs].map((t) => ({ ...t, at: t.at + from })).sort((x, y) => x.at - y.at); if (all.length) b.tabs = w('tabs', {}, all.map((t) => w('tab', { val: t.kind, leader: t.lead || null, pos: t.at })).join('')) }
  if (p['style:writing-mode'] && p['style:writing-mode'] !== 'page') b.bidi = sw('bidi', /^rl/.test(p['style:writing-mode']))
  const lh = p['fo:line-height'], least = p['style:line-height-at-least'], above = tw(m('top')), below = tw(m('bottom'))
  const line = least ? [tw(least), 'atLeast'] : !lh ? null : lh === 'normal' ? [240, 'auto'] : lh.endsWith('%') ? [Math.round(parseFloat(lh) * 2.4), 'auto'] : [tw(lh), 'exact']
  if (line || above !== null || below !== null) b.spacing = w('spacing', { before: above, after: below, line: line?.[0], lineRule: line?.[1] })
  const l = tw(m('left')), r = tw(m('right')), f = tw(p['fo:text-indent']); if (l !== null || r !== null || f !== null) b.ind = w('ind', { left: l, right: r, ...(f === null ? {} : f < 0 ? { hanging: -f } : { firstLine: f }) })
  if (p['style:contextual-spacing']) b.contextualSpacing = sw('contextualSpacing', p['style:contextual-spacing'] === 'true')
  const a = p['fo:text-align']; if (a) b.jc = w('jc', { val: { center: 'center', justify: 'both', end: 'right', right: 'right' }[a] ?? 'left' })
  return b
}
export function layoutOut(p: Element | null, from = 0): Props & { tabs?: string } {
  const o: Props = {}
  for (const e of kids(p)) {
    const y = yes(e)
    switch (e.localName) {
      case 'keepNext': o['fo:keep-with-next'] = y ? 'always' : 'auto'; break
      case 'keepLines': o['fo:keep-together'] = y ? 'always' : 'auto'; break
      case 'pageBreakBefore': o['fo:break-before'] = y ? 'page' : 'auto'; break
      case 'widowControl': o['fo:widows'] = o['fo:orphans'] = y ? '2' : '0'; break
      case 'suppressLineNumbers': o['text:number-lines'] = String(!y); break
      case 'pBdr': for (const s of kids(e)) if ((SIDES as readonly string[]).includes(s.localName)) { o['fo:border-' + s.localName] = lineOut(s); o['fo:padding-' + s.localName] = `${att(s, 'space') ?? 0}pt` } break
      case 'shd': { const f = att(e, 'fill'); o['fo:background-color'] = f && /^[0-9a-f]{6}$/i.test(f) ? '#' + f.toLowerCase() : 'transparent'; break }
      case 'tabs': o.tabs = JSON.stringify(kids(e).filter((t) => val(t) !== 'clear').map((t) => ({ at: Number(att(t, 'pos')) - from, kind: val(t) ?? 'left', lead: att(t, 'leader') === 'none' ? '' : att(t, 'leader') ?? '' }))); break
      case 'bidi': o['style:writing-mode'] = y ? 'rl-tb' : 'lr-tb'; break
      case 'spacing': { const a = att(e, 'before'), b = att(e, 'after'), l = att(e, 'line'), k = att(e, 'lineRule'), auto = (n: string) => /^(1|true|on)$/.test(att(e, n) ?? ''); if (a !== null || auto('beforeAutospacing')) o['fo:margin-top'] = inch(auto('beforeAutospacing') ? 280 : Number(a)); if (b !== null || auto('afterAutospacing')) o['fo:margin-bottom'] = inch(auto('afterAutospacing') ? 280 : Number(b)); if (l !== null) { if (k === 'atLeast') o['style:line-height-at-least'] = inch(Number(l)); else o['fo:line-height'] = k === 'exact' ? inch(Number(l)) : `${Math.round(Number(l) / 2.4)}%` } break }
      case 'ind': { const l = att(e, 'left') ?? att(e, 'start'), r = att(e, 'right') ?? att(e, 'end'), h = att(e, 'hanging'), f = att(e, 'firstLine'); if (l !== null) o['fo:margin-left'] = inch(Number(l)); if (r !== null) o['fo:margin-right'] = inch(Number(r)); if (h !== null) o['fo:text-indent'] = inch(-Number(h)); else if (f !== null) o['fo:text-indent'] = inch(Number(f)); break }
      case 'contextualSpacing': o['style:contextual-spacing'] = String(y); break
      case 'jc': { const v = val(e) ?? ''; o['fo:text-align'] = { center: 'center', both: 'justify', distribute: 'justify', right: 'end', end: 'end' }[v] ?? 'start'; break }
    }
  }
  return o
}
export const LAYOUT_OFF: Props = { 'fo:keep-with-next': 'auto', 'fo:keep-together': 'auto', 'fo:break-before': 'auto', 'fo:background-color': 'transparent', 'fo:margin-left': '0in', 'fo:margin-right': '0in', 'fo:text-indent': '0in', 'fo:margin-top': '0in', 'fo:margin-bottom': '0in', 'fo:line-height': '100%', 'fo:text-align': 'start', 'style:contextual-spacing': 'false', 'fo:border-top': 'none', 'fo:border-left': 'none', 'fo:border-bottom': 'none', 'fo:border-right': 'none', tabs: '[]' }
