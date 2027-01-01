/** What a page of writing is made of, for Word files and Markdown alike. */
import { Schema, type Node, type Mark, type MarkSpec, type NodeSpec } from 'prosemirror-model'
import { tableNodes } from 'prosemirror-tables'
import { dark } from './worddeco'

/** How letters look. Null means "as the style says", so what was never set is never written. */
export interface Fmt { b: boolean | null; i: boolean | null; u: boolean | null; s: boolean | null; color: string | null; font: string | null; size: number | null; hl: string | null; va: 'super' | 'sub' | null; caps: boolean | null; code: boolean | null; x: number | null; /** What else the file says about these letters, as CSS. It is only shown. */ more: string | null }
export const PLAIN: Fmt = { b: null, i: null, u: null, s: null, color: null, font: null, size: null, hl: null, va: null, caps: null, code: null, x: null, more: null }

export interface ParaAttrs { style: string; align: string | null; left: number | null; first: number | null; right: number | null; before: number | null; after: number | null; line: string | null; list: string | null; level: number; checked: boolean | null; brk: boolean; loose: boolean; src: number | null; x: number | null; pm: Trace | null; chg: Chg | null; sect: number | null; /** Lines, shading and direction, as CSS. This and the next ones are only shown. */ deco: string | null; least: boolean | null; /** No space between paragraphs of one style. */ tight: boolean | null; /** Space as web pages have it. */ autob: boolean | null; autoa: boolean | null; /** The controls and other wrappers of the file this is in, outermost first: numbers into its pieces. */ box: string | null }
/** Who changed something, and when, for tracked changes. `x` is the mark as the file had it. */
export interface Trace { kind: 'ins' | 'del'; who: string; when: string }
export interface Chg { who: string; when: string; was: Partial<ParaAttrs>; x: number | null }
/** A comment. Replies carry the id of the one they answer. */
export interface Note { id: string; who: string; when: string; text: string; parent: string | null; done: boolean; x: number | null }
/** Headers and footers: their words by part of the file (a number into `Docx.sides`), and which section shows which. */
export interface Edges { text: Record<string, number>; refs: Record<string, Record<'header' | 'footer', Record<string, string>>>; first: Record<string, boolean>; even: boolean }
/** What of a paragraph is layout, and so can be a tracked change. */
export const LAYOUT = ['style', 'align', 'left', 'first', 'right', 'before', 'after', 'line', 'list', 'level', 'brk'] as const
export const layoutOf = (a: Partial<ParaAttrs>): Partial<ParaAttrs> => Object.fromEntries(LAYOUT.map((k) => [k, a[k] ?? (k === 'level' ? 0 : k === 'brk' ? false : k === 'style' ? '' : null)]))
/** Everyone has a color of their own. */
export const inkOf = (who: string) => ['#12805c', '#b3261e', '#1a5fd0', '#8a3ab9', '#b35c00', '#00758f', '#c2185b', '#5a6b00'][[...who].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0) % 8]

/** This run of the editor. Raw pieces are numbers into its tables, so pasted ones from elsewhere mean nothing. */
export const RUN = Math.random().toString(36).slice(2)

const pt = (n: number | null, name: string, more = '') => (n === null ? '' : more ? `${name}:calc(${n}pt + ${more});` : `${name}:${n}pt;`)
export function fmtCss(f: Partial<Fmt>): string {
  let s = ''
  if (f.b !== null && f.b !== undefined) s += `font-weight:${f.b ? 700 : 400};`
  if (f.i !== null && f.i !== undefined) s += `font-style:${f.i ? 'italic' : 'normal'};`
  const deco = [f.u && 'underline', f.s && 'line-through'].filter(Boolean).join(' ')
  if (deco) s += `text-decoration:${deco};`
  if (f.color) s += `color:${f.color};`
  if (f.font) s += `font-family:"${f.font.replace(/["\\;{}<>]/g, '')}",${/times|georgia|cambria|garamond|serif|roman|book/i.test(f.font) ? 'serif' : /courier|consol|mono/i.test(f.font) ? 'monospace' : 'sans-serif'};`
  if (f.size) s += `font-size:${f.size}pt;`
  if (f.hl) s += `background-color:${f.hl};`
  if (f.va) s += `vertical-align:${f.va};line-height:0;font-size:${f.size ? f.size * 0.65 + 'pt' : '.65em'};`
  if (f.caps) s += 'text-transform:uppercase;'
  if (f.more) s += f.more
  return s
}
const nats = new Map<string, number>()
/** How high a line of a font is when nobody asks for more, as a share of its size. */
export function natural(font: string): number {
  let n = nats.get(font)
  if (!n) { const c = document.createElement('canvas').getContext('2d')!; c.font = `100px "${font.replace(/["\\]/g, '')}", sans-serif`; const m = c.measureText('x'); n = Math.round(m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / 100 || 1.2; nats.set(font, n) }
  return n
}
export function paraCss(a: Partial<ParaAttrs>): string {
  let s = ''
  if (a.align) s += `text-align:${{ left: 'start', right: 'end' }[a.align] ?? a.align};`
  s += pt(a.left ?? null, 'margin-inline-start') + pt(a.first ?? null, 'text-indent') + pt(a.right ?? null, 'margin-inline-end') + pt(a.before ?? null, 'padding-top', 'var(--bt,0px)') + pt(a.after ?? null, 'padding-bottom', 'var(--bb,0px)') + (a.deco ?? '')
  if (a.line) s += `line-height:${a.line.endsWith('pt') ? (a.least ? `var(--ll);--ll:max(${a.line},calc(var(--nat,1.2)*1em))` : a.line) : `calc(var(--nat,1.2)*${parseFloat(a.line)})`};`
  return s
}

const data = (e: HTMLElement) => { try { return e.dataset.run === RUN ? JSON.parse(e.dataset.a ?? 'null') : null } catch { return null } }
const HEAD: Record<string, string> = { H1: 'Heading1', H2: 'Heading2', H3: 'Heading3', H4: 'Heading4', H5: 'Heading5', H6: 'Heading6', BLOCKQUOTE: 'Quote' }
function paraFrom(e: HTMLElement) {
  const own = data(e)
  if (own) return { ...own, src: null, pm: null, chg: null, sect: null }
  const li = e.closest('li')
  let level = -1
  for (let p = li?.parentElement; p; p = p.parentElement) if (/^[OU]L$/.test(p.tagName)) level++
  return { style: HEAD[e.tagName] ?? (e.closest('blockquote') ? 'Quote' : ''), align: /^(center|right|justify)$/.test(e.style.textAlign) ? e.style.textAlign : null, list: li ? (li.parentElement?.tagName === 'OL' ? 'number' : 'bullet') : null, level: Math.max(0, level) }
}

/** A style's underline can't be taken off a part of a paragraph on the page, so it goes when a part has none. */
const plainly = (n: Node) => { let off = false; n.forEach((c) => { if (fmtOf(c).u === false) off = true }); return off }
const mathDom = (n: Node) => { const s = document.createElement('span'); s.className = 'formula'; Object.assign(s.dataset, { bit: '1', run: RUN, a: JSON.stringify(n.attrs) }); s.title = n.attrs.label; s.innerHTML = n.attrs.math; return s }
const nodes: Record<string, NodeSpec> = {
  doc: { content: 'block+', attrs: { notes: { default: [] }, track: { default: false }, edges: { default: null } } },
  paragraph: {
    group: 'block', content: 'inline*',
    attrs: { style: { default: '' }, align: { default: null }, left: { default: null }, first: { default: null }, right: { default: null }, before: { default: null }, after: { default: null }, line: { default: null }, list: { default: null }, level: { default: 0 }, checked: { default: null }, brk: { default: false }, loose: { default: false }, src: { default: null }, x: { default: null }, pm: { default: null }, chg: { default: null }, sect: { default: null }, deco: { default: null }, least: { default: null }, tight: { default: null }, autob: { default: null }, autoa: { default: null }, box: { default: null } },
    parseDOM: [{ tag: 'p', getAttrs: paraFrom }, { tag: 'h1,h2,h3,h4,h5,h6,blockquote,li,dt,dd', getAttrs: paraFrom }],
    toDOM: (n) => ['p', { 'data-style': n.attrs.style, 'data-run': RUN, 'data-a': JSON.stringify(n.attrs), 'data-pm': n.attrs.pm?.kind ?? null, 'data-chg': n.attrs.chg ? `Layout changed by ${n.attrs.chg.who}` : null, 'data-sect': n.attrs.sect === null ? null : 'Section break', 'data-least': n.attrs.least && n.attrs.line ? '1' : null, 'data-check': n.attrs.list === 'check' ? (n.attrs.checked ? '1' : '0') : null, style: paraCss(n.attrs) + (plainly(n) ? 'text-decoration:none;' : '') + (n.attrs.pm || n.attrs.chg ? `--who:${inkOf((n.attrs.pm ?? n.attrs.chg).who)};` : '') || null }, 0],
  },
  code: { group: 'block', content: 'text*', marks: '', code: true, defining: true, attrs: { lang: { default: '' }, src: { default: null } }, parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' }], toDOM: () => ['pre', ['code', { style: 'background:none;padding:0' }, 0]] },
  rule: { group: 'block', attrs: { src: { default: null } }, parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
  /** Something this editor shows but does not take apart. It is written back exactly as it was. */
  kept: {
    group: 'block', atom: true, attrs: { label: { default: '' }, text: { default: '' }, md: { default: null }, src: { default: null }, x: { default: null }, box: { default: null } },
    parseDOM: [{ tag: 'div[data-kept]', getAttrs: (e) => { const a = data(e as HTMLElement); return a ? { ...a, src: null } : false } }],
    toDOM: (n) => ['div', { class: n.attrs.label || n.attrs.text ? 'kept' : 'hush', 'data-kept': '1', 'data-run': RUN, 'data-a': JSON.stringify(n.attrs), title: n.attrs.label }, ...(n.attrs.text ? String(n.attrs.text).split('\n').slice(0, 40).map((t: string) => ['div', t] as const) : [n.attrs.label])],
  },
  text: { group: 'inline' },
  br: { group: 'inline', inline: true, selectable: false, attrs: { soft: { default: false } }, parseDOM: [{ tag: 'br' }], toDOM: (n) => (n.attrs.soft ? ['span', ' '] : ['br']), leafText: (n) => (n.attrs.soft ? ' ' : '\n') },
  newpage: { group: 'inline', inline: true, atom: true, attrs: { /** The next column, not the next sheet. */ col: { default: false } }, parseDOM: [{ tag: 'span.newpage', getAttrs: (e) => ({ col: !!e.dataset.col }) }], toDOM: (n) => ['span', { class: 'newpage', 'data-col': n.attrs.col ? '1' : null, style: 'display:block' }] },
  bit: {
    group: 'inline', inline: true, atom: true, attrs: { label: { default: '' }, md: { default: null }, x: { default: null }, /** What it looks like: a number into the drawings. */ pic: { default: null }, /** A formula, as MathML. */ math: { default: null }, /** A footnote (f and its number in the file) or an endnote (e). */ foot: { default: null }, /** What a field works out, such as PAGE. */ field: { default: null }, /** A comment on a place and not on words. */ note: { default: null } },
    parseDOM: [{ tag: 'span[data-bit]', getAttrs: (e) => { const a = data(e as HTMLElement); return a ? { ...a, note: null } : false } }],
    toDOM: (n) => n.attrs.math ? mathDom(n) : ['span', { 'data-pic': n.attrs.pic, 'data-bit': '1', 'data-run': RUN, 'data-a': JSON.stringify(n.attrs), 'data-field': n.attrs.field, 'data-foot': n.attrs.foot === 'no' ? null : n.attrs.foot?.replace('!', ''), 'data-own': n.attrs.foot?.endsWith('!') ? '1' : null, 'data-noteno': n.attrs.foot === 'no' ? '1' : null, class: n.attrs.foot ? 'footref' : n.attrs.field ? 'fieldbit' : n.attrs.pic !== null ? null : n.attrs.note ? 'notebit' : /^[\u2610\u2612]$/.test(n.attrs.label) ? 'formbox' : n.attrs.label ? 'kept' : null, title: n.attrs.field ? null : n.attrs.label || null }, n.attrs.pic !== null ? '' : n.attrs.label],
  },
  image: {
    group: 'inline', inline: true, atom: true, draggable: true,
    attrs: { src: { default: '' }, w: { default: null }, h: { default: null }, alt: { default: '' }, path: { default: null }, x: { default: null }, pic: { default: null } },
    parseDOM: [{ tag: 'img[src^="data:"]', getAttrs: (e) => { const i = e as HTMLImageElement; return data(i) ?? { src: i.getAttribute('src'), w: i.width || null, h: i.height || null, alt: i.alt } } }],
    toDOM: (n) => ['img', { 'data-pic': n.attrs.pic, src: n.attrs.src, width: n.attrs.w, height: n.attrs.h, alt: n.attrs.alt, 'data-run': RUN, 'data-a': JSON.stringify({ ...n.attrs, src: undefined }) }],
  },
  ...tableNodes({
    tableGroup: 'block', cellContent: 'block+',
    cellAttributes: {
      edge: { default: null, setDOMAttr: (v, a) => { if (v) a.style = `${a.style ?? ''}${v}` } },
      fill: { default: null, getFromDOM: (e) => e.style.backgroundColor || null, setDOMAttr: (v, a) => { if (v) a.style = `${a.style ?? ''}background-color:${v};--auto:${dark(String(v)) ? '#fff' : 'initial'};` } },
      box: { default: null },
      align: { default: null, setDOMAttr: (v, a) => { if (v) a.style = `${a.style ?? ''}text-align:${v};` } },
      gap: { default: null, setDOMAttr: (v, a) => { if (v) a['data-gap'] = '1' } },
      x: { default: null },
    },
  }),
}
nodes.table = { ...nodes.table, attrs: { ...nodes.table.attrs, src: { default: null }, x: { default: null }, box: { default: null }, /** Where it stands, as CSS. */ css: { default: null } }, toDOM: (n) => ['table', { style: n.attrs.css }, ['tbody', 0]] }
nodes.table_row = { ...nodes.table_row, attrs: { ...nodes.table_row.attrs, x: { default: null }, pm: { default: null }, box: { default: null }, high: { default: null } }, toDOM: (n) => ['tr', { 'data-pm': n.attrs.pm?.kind ?? null, style: (n.attrs.pm ? `--who:${inkOf(n.attrs.pm.who)};` : '') + (n.attrs.high ? `height:${n.attrs.high}pt` : '') || null }, 0] }

const trace = (tag: 'ins' | 'del', word: string): MarkSpec => ({ attrs: { who: { default: '' }, when: { default: '' }, x: { default: null } }, inclusive: tag === 'ins', toDOM: (m) => [tag, { title: `${word} by ${m.attrs.who || 'someone'}${m.attrs.when ? ', ' + dated(m.attrs.when) : ''}`, style: `--who:${inkOf(m.attrs.who)}` }, 0], parseDOM: [{ tag }] })
export const dated = (s: string) => { const d = new Date(s.replace(/Z$/, '')); return isNaN(+d) ? '' : d.toLocaleString([], { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric', hour: 'numeric', minute: '2-digit' }) }
const marks: Record<string, MarkSpec> = {
  note: { attrs: { id: {} }, inclusive: false, excludes: '', toDOM: (m) => ['span', { class: 'note', 'data-note': m.attrs.id }, 0] },
  link: { attrs: { href: { default: '' }, x: { default: null } }, inclusive: false, parseDOM: [{ tag: 'a[href]', getAttrs: (e) => { const u = (e as HTMLElement).getAttribute('href') ?? ''; return /^(https?:|mailto:|#)/i.test(u) ? { href: u } : false } }], toDOM: (m) => ['a', { href: /^\s*(javascript|data|vbscript):/i.test(m.attrs.href) ? '#' : m.attrs.href, title: m.attrs.href, rel: 'noreferrer' }, 0] },
  /** A field, a form control or some other wrapper around words. The words can be changed, and the wrapper stays. */
  ctl: { attrs: { x: {}, kind: { default: '' } }, excludes: '', toDOM: (m) => ['span', { class: 'ctl', 'data-ctl': m.attrs.kind || null }, 0] },
  /** A tab that goes to the left, middle or right of the page, whatever the stops say. */
  ptab: { attrs: { to: {}, x: { default: null } }, inclusive: false, toDOM: (m) => ['span', { 'data-ptab': m.attrs.to }, 0] },
  ins: trace('ins', 'Added'),
  del: trace('del', 'Deleted'),
  /** The look was changed while changes were tracked. `was` is the look before. */
  chg: { attrs: { who: { default: '' }, when: { default: '' }, was: {}, x: { default: null } }, inclusive: false, toDOM: (m) => ['span', { class: 'chg', style: `--who:${inkOf(m.attrs.who)}`, title: `Formatted by ${m.attrs.who}` }, 0] },
  fmt: {
    attrs: Object.fromEntries(Object.keys(PLAIN).map((k) => [k, { default: null }])),
    parseDOM: [{ tag: 'span[data-f]', getAttrs: (e) => { try { const f = JSON.parse((e as HTMLElement).dataset.f!); return { ...PLAIN, ...f, x: (e as HTMLElement).dataset.run === RUN ? f.x : null } } catch { return false } } }],
    toDOM: (m) => { const f = Object.fromEntries(Object.entries(m.attrs).filter(([, v]) => v !== null)); return [m.attrs.code ? 'code' : 'span', { 'data-f': JSON.stringify(f), 'data-run': RUN, style: fmtCss(m.attrs as Fmt) || null }, 0] },
  },
}
export const schema = new Schema({ nodes, marks })
export const fmtOf = (n: { marks: readonly Mark[] }): Fmt => ((n.marks.find((m) => m.type.name === 'fmt')?.attrs as Fmt) ?? PLAIN)
export const setFmt = (list: readonly Mark[], f: Partial<Fmt>): readonly Mark[] => {
  const next = { ...((list.find((m) => m.type.name === 'fmt')?.attrs as Fmt) ?? PLAIN), ...f }
  const rest = list.filter((m) => m.type.name !== 'fmt')
  return Object.values(next).some((v) => v !== null) ? schema.marks.fmt.create(next).addToSet(rest) : rest
}

/** Pasted text: every nested <b><i><span> becomes one span that carries it all. */
export function flatten(html: string): string {
  if (html.includes('data-f=') && html.includes(RUN)) return html
  const d = new DOMParser().parseFromString(html, 'text/html')
  const go = (n: globalThis.Node, f: Partial<Fmt>) => {
    if (n.nodeType === 3) {
      if (n.textContent?.trim() && Object.keys(f).length) { const s = d.createElement('span'); s.dataset.f = JSON.stringify(f); n.parentNode!.replaceChild(s, n); s.append(n) }
      return
    }
    if (!(n instanceof HTMLElement || (n as Element).tagName)) { for (const c of [...n.childNodes]) go(c, f); return }
    const e = n as HTMLElement, t = e.tagName, st = e.style, g = { ...f }
    if (/^(STYLE|SCRIPT|META|LINK|TITLE)$/.test(t)) { e.remove(); return }
    if (t === 'B' || t === 'STRONG') g.b = true
    if (t === 'I' || t === 'EM') g.i = true
    if (t === 'U') g.u = true
    if (t === 'S' || t === 'STRIKE') g.s = true
    if (t === 'SUP') g.va = 'super'
    if (t === 'SUB') g.va = 'sub'
    if (t === 'CODE' && !e.closest('pre')) g.code = true
    if (st) {
      if (st.fontWeight) g.b = /bold|[6-9]00/.test(st.fontWeight) ? true : f.b ? false : g.b
      if (st.fontStyle === 'italic') g.i = true
      if (/underline/.test(st.textDecoration)) g.u = true
      if (/line-through/.test(st.textDecoration)) g.s = true
      const c = hex(st.color); if (c && c !== '#000000') g.color = c
      const m = /^([\d.]+)(pt|px)$/.exec(st.fontSize); if (m) g.size = Math.round(parseFloat(m[1]) * (m[2] === 'px' ? 0.75 : 1) * 2) / 2
      if (st.fontFamily) g.font = st.fontFamily.split(',')[0].replace(/["']/g, '').trim()
    }
    for (const k of Object.keys(g) as (keyof Fmt)[]) if (g[k] === undefined) delete g[k]
    for (const c of [...e.childNodes]) go(c, g)
  }
  go(d.body, {})
  return d.body.innerHTML
}
export function hex(c: string): string | null {
  const m = /^rgba?\((\d+), ?(\d+), ?(\d+)(?:, ?([\d.]+))?/.exec(c)
  if (m) return m[4] === '0' ? null : '#' + [m[1], m[2], m[3]].map((v) => (+v).toString(16).padStart(2, '0')).join('')
  return /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null
}
export type { Node, Mark }
