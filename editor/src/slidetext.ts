/** The words on a slide: how they look, from the theme down to the letter, and typing in them. */
import { Schema, type Node as Doc, type Mark, type NodeSpec } from 'prosemirror-model'
import { EditorState, TextSelection, type Command, type Transaction } from 'prosemirror-state'
import { EditorView, type NodeView } from 'prosemirror-view'
import { history, redo, undo, undoDepth, redoDepth } from 'prosemirror-history'
import { baseKeymap, splitBlock } from 'prosemirror-commands'
import { keymap } from 'prosemirror-keymap'
import { att, kid, kids, NS, place } from './ooxml'
import { colorIn, css, dml, fillIn, solidXml, stops, toneOf, type Pics, type Tones } from './dml'
import { parse, piece, XML } from './deck'

export interface Run { size: number; bold: boolean; italic: boolean; under: string; strike: string; color: string; font: string; caps: string; base: number; gap: number; mark: string }
export interface Para { left: number; first: number; align: string; level: number; line: { pct?: number; pt?: number }; before: { pct?: number; pt?: number }; after: { pct?: number; pt?: number }; bullet: string; auto: string; from: number; picture: string; bfont: string; bcolor: string; bsize: number | string; run: Run; rtl: boolean }
/** Where the looks of a text come from: lists of levels, the plainest first. */
export interface Source { lists: (Element | null)[]; tones: Tones; color?: string | null; font?: string; pics: Pics; scale: number; tight: number; more?: Partial<Run> }

const font = (f: string | null, t: Tones) => (f === null ? null : f.startsWith('+mj') ? t.theme.major : f.startsWith('+mn') ? t.theme.minor : f)
const flag = (v: string | null, was: boolean) => (v === null ? was : v === '1' || v === 'true')
const RUN0: Run = { size: 18, bold: false, italic: false, under: 'none', strike: 'noStrike', color: '#000000', font: 'Calibri', caps: 'none', base: 0, gap: 0, mark: '' }

function readRun(e: Element | null, r: Run, t: Tones): Run {
  if (!e) return r
  const f = fillIn(e), n = (k: string) => att(e, k), hl = kid(e, 'highlight'), link = kid(e, 'hlinkClick')
  const tone = f?.localName === 'gradFill' ? stops(f, t)[0]?.tone ?? null : f?.localName === 'solidFill' ? toneOf(colorIn(f), t) : null
  return {
    size: n('sz') ? +n('sz')! / 100 : r.size, bold: flag(n('b'), r.bold), italic: flag(n('i'), r.italic), under: n('u') ?? (link ? 'sng' : r.under), strike: n('strike') ?? r.strike, color: link ? css(toneOf(dmlScheme('hlink'), t)) : f?.localName === 'noFill' ? 'transparent' : tone ? css(tone) : r.color,
    font: font(att(kid(e, 'latin'), 'typeface'), t) ?? r.font, caps: n('cap') ?? r.caps, base: n('baseline') ? +n('baseline')! / 1e5 : r.base, gap: n('spc') ? +n('spc')! / 100 : r.gap, mark: hl ? css(toneOf(colorIn(hl), t), '') : r.mark,
  }
}
let scheme: Document | null = null
const dmlScheme = (v: string) => dml((scheme ??= parse('<x/>')), 'schemeClr', { val: v })
const amount = (e: Element | null, was: { pct?: number; pt?: number }) => { const p = att(kid(e, 'spcPct'), 'val'), q = att(kid(e, 'spcPts'), 'val'); return p ? { pct: /%/.test(p) ? parseFloat(p) / 100 : +p / 1e5 } : q ? { pt: +q / 100 } : was }
function readPara(e: Element | null, p: Para, t: Tones): Para {
  if (!e) return p
  const n = (k: string) => att(e, k), q: Para = { ...p, left: n('marL') ? +n('marL')! / 9525 : p.left, first: n('indent') ? +n('indent')! / 9525 : p.first, align: n('algn') ?? p.align, rtl: flag(n('rtl'), p.rtl), line: amount(kid(e, 'lnSpc'), p.line), before: amount(kid(e, 'spcBef'), p.before), after: amount(kid(e, 'spcAft'), p.after) }
  for (const k of kids(e)) switch (k.localName) {
    case 'buNone': q.bullet = q.auto = q.picture = ''; break
    case 'buChar': q.bullet = att(k, 'char') ?? '•'; q.auto = q.picture = ''; break
    case 'buAutoNum': q.auto = att(k, 'type') ?? 'arabicPeriod'; q.from = +(att(k, 'startAt') ?? 1); q.bullet = q.picture = ''; break
    case 'buBlip': q.picture = att(kid(k, 'blip'), 'embed') ?? ''; q.bullet = q.auto = ''; break
    case 'buFont': q.bfont = font(att(k, 'typeface'), t) ?? ''; break
    case 'buFontTx': q.bfont = ''; break
    case 'buClr': q.bcolor = css(toneOf(colorIn(k), t), ''); break
    case 'buClrTx': q.bcolor = ''; break
    case 'buSzPct': q.bsize = +(att(k, 'val') ?? 1e5) / 1e5; break
    case 'buSzPts': q.bsize = +(att(k, 'val') ?? 1800) / 100 + 'pt'; break
    case 'buSzTx': q.bsize = 1; break
    case 'defRPr': q.run = readRun(k, q.run, t)
  }
  return q
}
const memo = new WeakMap<Source, Para[]>()
/** How a paragraph of a level looks before it says anything itself. */
export function level(s: Source, n: number): Para {
  let all = memo.get(s)
  if (!all) memo.set(s, (all = []))
  return (all[n] ??= (() => {
    let p: Para = { left: 0, first: 0, align: 'l', level: n, line: { pct: 1 }, before: { pt: 0 }, after: { pt: 0 }, bullet: '', auto: '', from: 1, picture: '', bfont: '', bcolor: '', bsize: 1, rtl: false, run: { ...RUN0, font: s.font ?? s.tones.theme.minor, color: css(toneOf(dmlScheme('tx1'), s.tones)) } }
    for (const l of s.lists) { p = readPara(kid(l, 'defPPr'), p, s.tones); p = readPara(kid(l, `lvl${n + 1}pPr`), p, s.tones) }
    if (s.color) p = { ...p, run: { ...p.run, color: s.color } }
    if (s.more) p = { ...p, run: { ...p.run, ...s.more } }
    return p
  })())
}
export const paraOf = (pPr: Element | null, s: Source): Para => readPara(pPr, level(s, Math.min(8, +(att(pPr, 'lvl') ?? 0))), s.tones)

const quoted = (f: string) => `'${f.replace(/['\\;]/g, '')}'`
const FACES: Record<string, string> = { Calibri: 'Carlito', 'Calibri Light': 'Carlito', Cambria: 'Caladea', Aptos: 'Carlito', 'Aptos Display': 'Carlito' }
export const family = (f: string) => `${quoted(f)}${FACES[f] ? ',' + quoted(FACES[f]) : ''},${/mono|courier|consol/i.test(f) ? 'monospace' : /times|georgia|garamond|cambria|serif|roman|bodoni|palatino/i.test(f) ? 'serif' : 'sans-serif'}`
function runStyle(r: Run, o: Run | null, s: Source): string {
  const c: string[] = [], d = (k: keyof Run) => !o || r[k] !== o[k]
  if (d('size') || d('base') || !o) c.push(`font-size:${+(((r.size * 4) / 3) * s.scale * (r.base ? 0.66 : 1)).toFixed(3)}px`)
  if (d('bold')) c.push(`font-weight:${r.bold ? 700 : 400}`)
  if (d('italic')) c.push(`font-style:${r.italic ? 'italic' : 'normal'}`)
  if (d('under') || d('strike')) { const l = [r.under !== 'none' && 'underline', r.strike !== 'noStrike' && 'line-through'].filter(Boolean).join(' '); c.push(`text-decoration:${l || 'none'}${/dbl/i.test(r.under + r.strike) ? ' double' : /dot/i.test(r.under) ? ' dotted' : /dash/i.test(r.under) ? ' dashed' : /wav/i.test(r.under) ? ' wavy' : ''}`) }
  if (d('color')) c.push(`color:${r.color}`)
  if (d('font')) c.push(`font-family:${family(r.font)}`)
  if (d('caps')) c.push(r.caps === 'all' ? 'text-transform:uppercase' : r.caps === 'small' ? 'font-variant-caps:small-caps' : 'text-transform:none;font-variant-caps:normal')
  if (d('gap')) c.push(`letter-spacing:${r.gap * (4 / 3) * s.scale}px`)
  if (r.mark) c.push(`background:${r.mark}`)
  if (r.base) c.push(`vertical-align:${(r.base / 0.66).toFixed(3)}em;line-height:0`)
  return c.join(';')
}
const JUST: Record<string, string> = { l: 'left', ctr: 'center', r: 'right', just: 'justify', dist: 'justify', justLow: 'justify', thaiDist: 'justify' }
function paraStyle(p: Para, first: boolean, s: Source, size: number): string {
  const px = (4 / 3) * s.scale, lead = p.line.pt ? `${p.line.pt * px}px` : `${+(Math.max(0.1, (p.line.pct ?? 1) - s.tight) * 1.2).toFixed(4)}`, gap = (g: Para['before']) => (g.pt !== undefined ? g.pt * px : (g.pct ?? 0) * size * 1.2 * px)
  return `margin:${first ? 0 : +gap(p.before).toFixed(2)}px 0 ${+gap(p.after).toFixed(2)}px ${p.left}px;text-indent:${p.first}px;text-align:${JUST[p.align] ?? 'left'};line-height:${lead};--in:${p.first < 0 ? -p.first : 0}px;--bs:${typeof p.bsize === 'number' ? p.bsize + 'em' : p.bsize};${p.bcolor ? `--bc:${p.bcolor};` : ''}${p.bfont ? `--bf:${quoted(p.bfont)};` : ''}${p.rtl ? 'direction:rtl;' : ''}${runStyle(p.run, null, s)}`
}
const roman = (n: number) => { let o = ''; for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as [number, string][]) while (n >= v) { o += r; n -= v } return o }
const letters = (n: number) => { let o = ''; while (n > 0) { n--; o = String.fromCharCode(97 + (n % 26)) + o; n = Math.floor(n / 26) } return o }
export function numbered(type: string, n: number) {
  const v = /^alpha/.test(type) ? letters(n) : /^roman/.test(type) ? roman(n) : String(n), u = /Uc/.test(type) ? v.toUpperCase() : v
  return /ParenBoth$/.test(type) ? `(${u})` : /ParenR$/.test(type) ? u + ')' : /Period$/.test(type) ? u + '.' : /Minus$/.test(type) ? `- ${u} -` : u
}
// Bullets in the old symbol fonts are other letters in every other font.
const SYMBOL: Record<string, string> = { '§': '▪', 'ü': '✓', 'Ø': '➢', 'v': '❖', 'q': '❑', 'n': '■', 'l': '●', 'o': '○', '·': '•', 'à': '→', 'Ä': '➔' }
export const NUMBERS: [string, string][] = [['arabicPeriod', '1. 2. 3.'], ['arabicParenR', '1) 2) 3)'], ['alphaLcPeriod', 'a. b. c.'], ['alphaUcPeriod', 'A. B. C.'], ['alphaLcParenR', 'a) b) c)'], ['romanUcPeriod', 'I. II. III.'], ['romanLcPeriod', 'i. ii. iii.']]
export const MARKS: [string, string][] = [['•', '•'], ['○', '○'], ['■', '■'], ['–', '–'], ['➔', '➔'], ['✓', '✓'], ['★', '★']]

/** Gives every paragraph its bullet or number, in order. */
export function mark(list: { p: Para; empty: boolean }[]): string[] {
  const n: number[] = [], kind: string[] = []
  return list.map(({ p, empty }) => {
    if (!p.auto) { n.length = Math.min(n.length, p.level + (p.bullet && !empty ? 0 : 0)); return empty ? '' : p.bullet ? (/wingding|symbol|webding/i.test(p.bfont) ? SYMBOL[p.bullet] ?? (p.bullet >= '\uf000' ? '▪' : p.bullet) : p.bullet) : '' }
    if (empty) return ''
    n.length = p.level + 1; n[p.level] = kind[p.level] === p.auto + p.from && n[p.level] ? n[p.level] + 1 : p.from; kind[p.level] = p.auto + p.from
    return numbered(p.auto, n[p.level])
  })
}

// ---- the words as something that can be typed in

const outerXml = (e: Element | null) => (e ? new XMLSerializer().serializeToString(e) : '')
const cache = new Map<string, Element | null>()
/** XML kept as text in the document of the typing, turned back into an element. Not to be changed. */
export function back(xml: string): Element | null {
  if (!xml) return null
  let e = cache.get(xml)
  if (e === undefined) { e = parse(`<x ${XML}>${xml}</x>`).documentElement.firstElementChild; if (cache.size > 4000) cache.clear(); cache.set(xml, e) }
  return e
}
const nodes: Record<string, NodeSpec> = {
  doc: { content: 'p+' },
  p: { content: 'inline*', group: 'block', attrs: { xml: { default: '' }, end: { default: '' } }, toDOM: () => ['p', 0], parseDOM: [{ tag: 'p' }, { tag: 'li' }, { tag: 'div' }, { tag: 'h1,h2,h3,h4' }] },
  text: { group: 'inline' },
  br: { inline: true, group: 'inline', selectable: false, linebreakReplacement: true, toDOM: () => ['br'], parseDOM: [{ tag: 'br' }] },
  fld: { inline: true, group: 'inline', atom: true, attrs: { xml: { default: '' }, t: { default: '' } }, toDOM: (n) => ['span', { class: 'fieldbit' }, n.attrs.t] },
  kept: { inline: true, group: 'inline', atom: true, attrs: { xml: { default: '' } }, toDOM: () => ['span', { class: 'kept' }, 'formula'] },
}
export const schema = new Schema({ nodes, marks: { r: { attrs: { xml: { default: '' } }, inclusive: true, toDOM: (m) => ['span', { 'data-r': m.attrs.xml }, 0], parseDOM: [{ tag: 'span[data-r]', getAttrs: (e) => ({ xml: (e as HTMLElement).dataset.r }) },
  { tag: 'b,strong', getAttrs: () => ({ xml: `<a:rPr xmlns:a="${NS.a}" b="1"/>` }) }, { tag: 'i,em', getAttrs: () => ({ xml: `<a:rPr xmlns:a="${NS.a}" i="1"/>` }) }, { tag: 'u', getAttrs: () => ({ xml: `<a:rPr xmlns:a="${NS.a}" u="sng"/>` }) }] } } })

/** The number a field shows where it stands. */
export type FieldText = (type: string, was: string) => string
export function toDoc(body: Element, field: FieldText): Doc {
  const list = kids(body).filter((p) => p.localName === 'p').map((p) => {
    const inl: Doc[] = []
    for (const r of kids(p)) {
      const m = kid(r, 'rPr'), marks = m && (m.attributes.length || m.childElementCount) ? [schema.marks.r.create({ xml: outerXml(m) })] : []
      if (r.localName === 'r') { const t = (kid(r, 't')?.textContent ?? '').replace(/\r?\n/g, ' '); if (t) t.split('\v').forEach((q, i) => { if (i) inl.push(schema.nodes.br.create(null, null, marks)); if (q) inl.push(schema.text(q, marks)) }) }
      else if (r.localName === 'br') inl.push(schema.nodes.br.create(null, null, marks))
      else if (r.localName === 'fld') inl.push(schema.nodes.fld.create({ xml: outerXml(r), t: field(att(r, 'type') ?? '', kid(r, 't')?.textContent ?? '') }, null, marks))
      else if (r.localName !== 'pPr' && r.localName !== 'endParaRPr') inl.push(schema.nodes.kept.create({ xml: outerXml(r) }))
    }
    return schema.nodes.p.create({ xml: outerXml(kid(p, 'pPr')), end: outerXml(kid(p, 'endParaRPr')) }, inl)
  })
  return schema.nodes.doc.create(null, list.length ? list : [schema.nodes.p.create()])
}
/** Writes the paragraphs back. One that did not change is left as it is in the file. */
export function fromDoc(doc: Doc, body: Element, field: FieldText) {
  const d = body.ownerDocument, old = kids(body).filter((p) => p.localName === 'p'), was: Doc[] = []
  toDoc(body, field).forEach((n) => { was.push(n) })
  const pool = old.map((e, i) => ({ e, n: was[i], used: false })); let at = 0
  const out = Array.from({ length: doc.childCount }, (_, i) => {
    const n = doc.child(i), k = pool.findIndex((q, j) => j >= at && !q.used && q.n.eq(n))
    if (k >= 0) { pool[k].used = true; at = k + 1; return pool[k].e }
    const e = piece(d, '<a:p/>'), bring = (xml: string) => d.importNode(back(xml)!, true) as Element
    if (n.attrs.xml) e.append(bring(n.attrs.xml))
    n.forEach((c) => {
      const xml = c.marks[0]?.attrs.xml as string | undefined, rPr = xml ? bring(xml) : null
      if (c.isText) { const r = piece(d, '<a:r><a:t/></a:r>'); if (rPr) r.prepend(rPr); kid(r, 't')!.textContent = c.text!; e.append(r) }
      else if (c.type.name === 'br') { const r = piece(d, '<a:br/>'); if (rPr) r.append(rPr); e.append(r) }
      else { const r = bring(c.attrs.xml); if (rPr) { const o = kid(r, 'rPr'); if (o) o.replaceWith(rPr); else r.prepend(rPr) } e.append(r) }
    })
    if (n.attrs.end) e.append(bring(n.attrs.end))
    return e
  })
  for (const p of old) p.remove()
  body.append(...out)
}

const runCss = (xml: string, p: Para, s: Source) => (xml ? runStyle(readRun(back(xml), p.run, s.tones), p.run, s) : '')
const tallest = (n: Doc, p: Para, s: Source) => { let z = 0; n.forEach((c) => { z = Math.max(z, c.marks[0] ? readRun(back(c.marks[0].attrs.xml), p.run, s.tones).size : p.run.size) }); return z || (n.attrs.end ? readRun(back(n.attrs.end), p.run, s.tones).size : p.run.size) }
const bulletUrl = (p: Para, s: Source) => (p.picture ? s.pics(p.picture) : null)

/** The words as they are shown when nobody types in them. */
export function show(doc: Doc, s: Source, onLink?: (id: string, action: string) => void): HTMLElement {
  const box = document.createElement('div'), ps: { p: Para; empty: boolean }[] = []
  doc.forEach((n) => { ps.push({ p: paraOf(back(n.attrs.xml), s), empty: !n.childCount }) })
  const marks = mark(ps); let i = 0
  doc.forEach((n) => {
    const { p } = ps[i], e = document.createElement('p')
    dress(e, n, p, i === 0, marks[i], s)
    n.forEach((c) => {
      const t = document.createElement(c.type.name === 'br' ? 'br' : 'span')
      if (c.isText) t.textContent = c.text!; else if (c.type.name === 'fld') t.textContent = c.attrs.t; else if (c.type.name === 'kept') { t.className = 'kept'; t.textContent = 'formula' }
      const xml = c.marks[0]?.attrs.xml as string | undefined
      if (xml && t.localName !== 'br') { t.style.cssText = runCss(xml, p, s); const l = kid(back(xml), 'hlinkClick'); if (l && onLink) { t.style.cursor = 'pointer'; t.addEventListener('click', (ev) => { ev.stopPropagation(); onLink(att(l, 'id') ?? '', att(l, 'action') ?? '') }) } }
      e.append(t)
    })
    if (!n.childCount || n.lastChild!.type.name === 'br') e.append(document.createElement('br'))
    box.append(e); i++
  })
  return box
}
function dress(e: HTMLElement, n: Doc, p: Para, first: boolean, b: string, s: Source) {
  const big = tallest(n, p, s), url = bulletUrl(p, s)
  // The line is as high as its largest letters, not as the ones the paragraph would have had.
  const q = n.childCount ? p : { ...p, run: { ...p.run, size: big } }
  let c = paraStyle(q, first, s, big)
  if (n.childCount && big < p.run.size) c += `;font-size:${((big * 4) / 3) * s.scale}px`
  if (url) c += `;--bu:url("${url}")`
  // The bullet takes its color and size from the first letters.
  const f = n.firstChild?.marks[0]
  if (f && (b || url)) { const r = readRun(back(f.attrs.xml), p.run, s.tones); if (!p.bcolor && r.color !== p.run.color) c += `;--bc:${r.color}`; if (typeof p.bsize === 'number') c += `;--bs:${(((r.size * 4) / 3) * s.scale * p.bsize).toFixed(2)}px`; if (r.bold !== p.run.bold && p.auto) c += `;--bw:${r.bold ? 700 : 400}` }
  if (e.style.cssText !== c && e.getAttribute('data-c') !== c) { e.style.cssText = c; e.setAttribute('data-c', c) }
  if (b) e.setAttribute('data-b', b); else e.removeAttribute('data-b')
  e.classList.toggle('bp', !!url && n.childCount > 0)
}

// ---- changing how words look

export type RunKey = 'size' | 'bold' | 'italic' | 'underline' | 'strike' | 'color' | 'font' | 'highlight' | 'sup' | 'sub' | 'caps' | 'gap' | 'link' | 'clear'
const RPR = 'ln noFill solidFill gradFill blipFill pattFill grpFill effectLst effectDag highlight uLnTx uLn uFillTx uFill latin ea cs sym hlinkClick hlinkMouseOver rtl extLst'.split(' ')
const PPR = 'lnSpc spcBef spcAft buClrTx buClr buSzTx buSzPct buSzPts buFontTx buFont buNone buAutoNum buChar buBlip tabLst defRPr extLst'.split(' ')
/** Changes one thing about letters. An empty value takes it back to what the slide's design says. */
export function setRun(e: Element, k: RunKey, v: string) {
  const d = e.ownerDocument, a = (n: string, x: string | null) => (x === null ? e.removeAttribute(n) : e.setAttribute(n, x)), drop = (...n: string[]) => kids(e).filter((q) => n.includes(q.localName)).forEach((q) => q.remove())
  if (k === 'size') a('sz', v ? String(Math.round(+v * 100)) : null)
  else if (k === 'bold') a('b', v); else if (k === 'italic') a('i', v)
  else if (k === 'underline') a('u', v === '1' ? 'sng' : v === '0' ? 'none' : v); else if (k === 'strike') a('strike', v === '1' ? 'sngStrike' : 'noStrike')
  else if (k === 'sup') a('baseline', v === '1' ? '30000' : '0'); else if (k === 'sub') a('baseline', v === '1' ? '-25000' : '0')
  else if (k === 'caps') a('cap', v || 'none'); else if (k === 'gap') a('spc', v ? String(Math.round(+v * 100)) : null)
  else if (k === 'color') { drop('noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'); if (v) place(e, solidXml(d, v), RPR) }
  else if (k === 'highlight') { drop('highlight'); if (v) { const h = solidXml(d, v), q = dml(d, 'highlight'); q.append(h.firstElementChild!); place(e, q, RPR) } }
  else if (k === 'font') { drop('latin', 'ea', 'cs', 'sym'); if (v) { place(e, dml(d, 'latin', { typeface: v }), RPR); place(e, dml(d, 'cs', { typeface: v }), RPR) } }
  else if (k === 'link') { drop('hlinkClick'); if (v) { const [id, action] = v.split('|'), h = dml(d, 'hlinkClick'); h.setAttributeNS(NS.r, 'r:id', id); if (action) h.setAttribute('action', action); place(e, h, RPR) } }
  else if (k === 'clear') { const lang = e.getAttribute('lang'), l = kid(e, 'hlinkClick'); while (e.attributes.length) e.removeAttribute(e.attributes[0].name); e.replaceChildren(...(l ? [l] : [])); if (lang) a('lang', lang) }
}
export type ParaKey = 'align' | 'level' | 'bullet' | 'number' | 'line' | 'before' | 'after' | 'left' | 'first' | 'none' | 'rtl' | 'bcolor' | 'bsize'
export function setPara(e: Element, k: ParaKey, v: string, from: Para) {
  const d = e.ownerDocument, drop = (...n: string[]) => kids(e).filter((q) => n.includes(q.localName)).forEach((q) => q.remove()), sp = (n: string, pct: boolean) => { drop(n); if (v !== '') place(e, dml(d, n, {}, pct ? dml(d, 'spcPct', { val: Math.round(+v * 1e5) }) : dml(d, 'spcPts', { val: Math.round(+v * 100) })), PPR) }
  if (k === 'align') e.setAttribute('algn', v)
  else if (k === 'rtl') e.setAttribute('rtl', v)
  else if (k === 'level') { const n = Math.min(8, Math.max(0, +v)); if (n) e.setAttribute('lvl', String(n)); else e.removeAttribute('lvl') }
  else if (k === 'line') { if (/pt$/.test(v)) { v = String(parseFloat(v)); sp('lnSpc', false) } else sp('lnSpc', true) } else if (k === 'before') sp('spcBef', false); else if (k === 'after') sp('spcAft', false)
  else if (k === 'left' || k === 'first') e.setAttribute(k === 'left' ? 'marL' : 'indent', String(Math.round(+v * 9525)))
  else if (k === 'bcolor') { drop('buClr', 'buClrTx'); if (v) { const c = dml(d, 'buClr'); c.append(solidXml(d, v).firstElementChild!); place(e, c, PPR) } }
  else if (k === 'bsize') { drop('buSzTx', 'buSzPct', 'buSzPts'); if (v) place(e, dml(d, 'buSzPct', { val: Math.round(+v * 1000) }), PPR) }
  else {
    drop('buNone', 'buAutoNum', 'buChar', 'buBlip')
    if (k === 'none') { place(e, dml(d, 'buNone'), PPR); if (from.first < 0) { e.setAttribute('marL', String(Math.round(Math.max(0, from.left + from.first) * 9525))); e.setAttribute('indent', '0') } }
    else {
      drop('buFont', 'buFontTx'); place(e, k === 'number' ? dml(d, 'buFont', { typeface: '+mj-lt' }) : dml(d, 'buFont', { typeface: 'Arial' }), PPR)
      place(e, k === 'number' ? dml(d, 'buAutoNum', { type: v || 'arabicPeriod' }) : dml(d, 'buChar', { char: v || '•' }), PPR)
      // Room for it, when the design left none.
      if (from.first >= 0) { const w = k === 'number' ? 342900 : 285750; e.setAttribute('marL', String(Math.round(from.left * 9525) + w)); e.setAttribute('indent', String(-w)) }
    }
  }
}
const fresh = (xml: string, tag: string) => (xml ? (back(xml)!.cloneNode(true) as Element) : (parse(`<a:${tag} xmlns:a="${NS.a}"/>`).documentElement))
const tidy = (e: Element) => (e.attributes.length > (e.hasAttribute('xmlns:a') ? 1 : 0) || e.childElementCount ? outerXml(e) : '')
/** The same change to the letters of whole paragraphs in the file, for a shape nobody types in. */
export function dressAll(body: Element, k: RunKey, v: string) {
  const d = body.ownerDocument
  for (const p of kids(body).filter((q) => q.localName === 'p')) {
    for (const r of kids(p)) if (/^(r|br|fld)$/.test(r.localName)) { let q = kid(r, 'rPr'); if (!q) { q = piece(d, '<a:rPr/>'); r.prepend(q) } setRun(q, k, v) }
    if (k !== 'link') { let q = kid(p, 'endParaRPr'); if (!q) { q = piece(d, '<a:endParaRPr/>'); p.append(q) } setRun(q, k, v) }
  }
}
export function parasAll(body: Element, k: ParaKey, v: string | ((p: Para) => string), s: Source) {
  const d = body.ownerDocument
  for (const p of kids(body).filter((q) => q.localName === 'p')) { let q = kid(p, 'pPr'); if (!q) { q = piece(d, '<a:pPr/>'); p.prepend(q) } const was = paraOf(q, s); setPara(q, k, typeof v === 'string' ? v : v(was), was) }
}

/** What the toolbar shows: the looks of what is selected, empty where they differ. */
export interface Looks { before: string; after: string; size: string; font: string; bold: boolean; italic: boolean; under: boolean; strike: boolean; color: string; mark: string; align: string; bullet: boolean; number: boolean; line: string; level: number; base: number }
const room = (g: { pct?: number; pt?: number }) => (g.pt !== undefined ? String(+g.pt.toFixed(1)) : g.pct ? '' : '0')
export function looksOf(list: { p: Para; r: Run }[]): Looks {
  const same = (f: (x: { p: Para; r: Run }) => unknown) => list.length > 0 && list.every((x) => f(x) === f(list[0])), one = <T,>(f: (x: { p: Para; r: Run }) => T, no: T) => (same(f) ? f(list[0]) : no)
  return { size: one((x) => String(+x.r.size.toFixed(1)), ''), font: one((x) => x.r.font, ''), bold: one((x) => x.r.bold, false), italic: one((x) => x.r.italic, false), under: one((x) => x.r.under !== 'none', false), strike: one((x) => x.r.strike !== 'noStrike', false), color: one((x) => x.r.color, ''), mark: one((x) => x.r.mark, ''), align: one((x) => JUST[x.p.align] ?? 'left', ''), bullet: one((x) => !!(x.p.bullet || x.p.picture), false), number: one((x) => !!x.p.auto, false), line: one((x) => String(x.p.line.pct ?? x.p.line.pt + 'pt'), ''), level: one((x) => x.p.level, 0), before: one((x) => room(x.p.before), ''), after: one((x) => room(x.p.after), ''), base: one((x) => x.r.base, 0) }
}
export function looksIn(body: Element, s: Source): { p: Para; r: Run }[] {
  return kids(body).filter((q) => q.localName === 'p').flatMap((e) => { const p = paraOf(kid(e, 'pPr'), s), rs = kids(e).filter((r) => /^(r|fld)$/.test(r.localName)); return rs.length ? rs.map((r) => ({ p, r: readRun(kid(r, 'rPr'), p.run, s.tones) })) : [{ p, r: readRun(kid(e, 'endParaRPr'), p.run, s.tones) }] })
}

/** A box of words being typed in. */
export class Typing {
  view: EditorView
  constructor(host: HTMLElement, doc: Doc, public src: Source, private on: { change(doc: Doc): void; touch(): void; leave(): void; next?(back: boolean): boolean; light?: boolean }) {
    const self = this
    const enter: Command = (st, go) => splitBlock(st, go && ((tr) => { const n = tr.selection.$from.parent, was = st.selection.$from.parent; if (!n.attrs.xml && was.attrs.xml) tr.setNodeMarkup(tr.selection.$from.before(), null, { ...was.attrs }); const m = st.storedMarks ?? st.selection.$from.marks(); if (m.length) tr.ensureMarks(m); go(tr) }))
    const shift = (by: number): Command => (st, go) => { if (this.on.next?.(by < 0)) return true; const p = st.selection.$from; if (by > 0 && st.selection.empty && p.parentOffset > 0) { go?.(st.tr.insertText('\t')); return true } if (go) this.para('level', (q) => String(q.level + by)); return true }
    // At the start of a line the first Backspace takes the bullet, the next one joins the lines.
    const back1: Command = (st) => { const p = st.selection.$from; if (!st.selection.empty || p.parentOffset || !this.looks().bullet && !this.looks().number) return false; this.para('none', ''); return true }
    this.view = new EditorView({ mount: host }, {
      state: EditorState.create({ doc, plugins: [history(), keymap({ Enter: enter, 'Shift-Enter': (st, go) => { go?.(st.tr.replaceSelectionWith(schema.nodes.br.create(null, null, st.storedMarks ?? st.selection.$from.marks()), false).scrollIntoView()); return true }, Tab: shift(1), 'Shift-Tab': shift(-1), Escape: () => { this.on.leave(); return true }, Backspace: back1, 'Mod-z': undo, 'Mod-y': redo, 'Mod-Shift-z': redo, 'Mod-b': () => this.toggle('bold'), 'Mod-i': () => this.toggle('italic'), 'Mod-u': () => this.toggle('underline') }), keymap(baseKeymap)] }),
      dispatchTransaction: (tr: Transaction) => { const st = this.view.state.apply(tr); this.view.updateState(st); this.number(); if (tr.docChanged) this.on.change(st.doc); this.on.touch() },
      nodeViews: { p: (n) => new Line(n, () => self.src) },
      markViews: { r: (m: Mark) => { const e = document.createElement('span'); e.setAttribute('data-r', m.attrs.xml); return { dom: e, contentDOM: e, ignoreMutation: (q) => q.type === 'attributes' } } },
      handlePaste: (v, e) => { const t = e.clipboardData?.getData('text/plain'); if (!t || e.clipboardData?.getData('text/html').includes('data-pm-slice')) return false; const lines = t.replace(/\r/g, '').replace(/\n$/, '').split('\n'), at = v.state.selection.$from, m = v.state.storedMarks ?? at.marks(); let tr = v.state.tr.deleteSelection(); lines.forEach((l, i) => { if (i) { tr = tr.split(tr.selection.from) } if (l) tr = tr.insert(tr.selection.from, schema.text(l, m)) }); v.dispatch(tr.scrollIntoView()); return true },
      attributes: { spellcheck: 'false', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Text on the slide' },
    })
    this.number()
  }
  /** Bullets, numbers and looks depend on the lines before, so they are set after every change. */
  number() {
    const doc = this.view.state.doc, ps: { p: Para; empty: boolean }[] = []
    doc.forEach((n) => { ps.push({ p: paraOf(back(n.attrs.xml), this.src), empty: !n.childCount }) })
    const marks = mark(ps); let i = 0
    doc.forEach((n) => { const e = this.view.dom.children[i] as HTMLElement | undefined; if (e) { dress(e, n, ps[i].p, i === 0, marks[i], this.src); for (const s of e.querySelectorAll<HTMLElement>('[data-r]')) { const c = runCss(s.getAttribute('data-r')!, ps[i].p, this.src); if (s.getAttribute('data-s') !== c) { s.style.cssText = c; s.setAttribute('data-s', c) } } } i++ })
  }
  redress(s: Source) { this.src = s; this.number() }
  looks(): Looks {
    const { state } = this.view, sel = state.selection, out: { p: Para; r: Run }[] = []
    if (sel.empty) { const p = paraOf(back(sel.$from.parent.attrs.xml), this.src), m = state.storedMarks ?? sel.$from.marks(), end = !sel.$from.parent.childCount ? sel.$from.parent.attrs.end : ''; out.push({ p, r: readRun(back(m[0]?.attrs.xml ?? end), p.run, this.src.tones) }) }
    else state.doc.nodesBetween(sel.from, sel.to, (n, _p, parent) => { if (n.isInline) { const p = paraOf(back(parent!.attrs.xml), this.src); out.push({ p, r: readRun(back(n.marks[0]?.attrs.xml ?? ''), p.run, this.src.tones) }) } })
    if (!out.length) { const p = paraOf(back(sel.$from.parent.attrs.xml), this.src); out.push({ p, r: p.run }) }
    return looksOf(out)
  }
  toggle(k: 'bold' | 'italic' | 'underline' | 'strike' | 'sup' | 'sub') { const l = this.looks(), on = { bold: l.bold, italic: l.italic, underline: l.under, strike: l.strike, sup: l.base > 0, sub: l.base < 0 }[k]; this.run(k, on ? '0' : '1'); return true }
  run(k: RunKey, v: string) {
    const { state } = this.view, sel = state.selection, tr = state.tr, next = (xml: string) => { const e = fresh(xml, 'rPr'); setRun(e, k, v); return tidy(e) }
    if (sel.empty) {
      const m = state.storedMarks ?? sel.$from.marks(), xml = next(m[0]?.attrs.xml ?? '')
      tr.setStoredMarks(xml ? [schema.marks.r.create({ xml })] : [])
      if (!sel.$from.parent.childCount) { const e = fresh(sel.$from.parent.attrs.end, 'endParaRPr'); setRun(e, k, v); tr.setNodeMarkup(sel.$from.before(), null, { ...sel.$from.parent.attrs, end: tidy(e) }); tr.setSelection(TextSelection.create(tr.doc, sel.from)); tr.setStoredMarks(xml ? [schema.marks.r.create({ xml })] : []) }
    } else state.doc.nodesBetween(sel.from, sel.to, (n, pos) => {
      if (!n.isInline) return
      const a = Math.max(pos, sel.from), b = Math.min(pos + n.nodeSize, sel.to), xml = next(n.marks[0]?.attrs.xml ?? '')
      tr.removeMark(a, b); if (xml) tr.addMark(a, b, schema.marks.r.create({ xml }))
    })
    this.view.dispatch(tr); return true
  }
  para(k: ParaKey, v: string | ((p: Para) => string)) {
    const { state } = this.view, tr = state.tr
    state.doc.nodesBetween(state.selection.from, state.selection.to, (n, pos) => { if (n.type.name !== 'p') return; const e = fresh(n.attrs.xml, 'pPr'), was = paraOf(back(n.attrs.xml), this.src); setPara(e, k, typeof v === 'string' ? v : v(was), was); tr.setNodeMarkup(pos, null, { ...n.attrs, xml: tidy(e) }); return false })
    this.view.dispatch(tr)
  }
  insert(text: string) { this.view.dispatch(this.view.state.tr.insertText(text).scrollIntoView()) }
  select(from?: number, to?: number) { const d = this.view.state.doc; this.view.dispatch(this.view.state.tr.setSelection(from === undefined ? TextSelection.between(d.resolve(1), d.resolve(d.content.size - 1)) : TextSelection.between(d.resolve(from), d.resolve(to ?? from)))) }
  get can() { return { undo: undoDepth(this.view.state) > 0, redo: redoDepth(this.view.state) > 0 } }
  undo() { return undo(this.view.state, this.view.dispatch) }
  redo() { return redo(this.view.state, this.view.dispatch) }
  close() { this.view.destroy() }
}
class Line implements NodeView {
  dom: HTMLElement; contentDOM: HTMLElement
  constructor(n: Doc, s: () => Source) { this.dom = this.contentDOM = document.createElement('p'); void n; void s }
  update(n: Doc) { return n.type.name === 'p' }
  ignoreMutation(m: MutationRecord | { type: 'selection'; target: Node }) { return m.type === 'attributes' }
}
