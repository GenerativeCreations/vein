/** OpenDocument: letters (.odt) and slides (.odp) as LibreOffice and others write them, to look at. */
import { h } from './kit'
import { Package, kids } from './ooxml'
import { shown } from './meta'

type Props = Record<string, string>
interface Sty { up: string; family: string; text: Props; para: Props; cell: Props; col: Props; row: Props; graf: Props; page: Props; list: string; el: Element }
const A = (e: Element, n: string) => e.getAttribute(n) ?? '', px = (s: string | undefined) => { const m = /^(-?[\d.]+)(cm|mm|in|pt|pc|px)?$/.exec(s ?? ''); return m ? Number(m[1]) * ({ cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, pc: 16, px: 1 }[m[2] ?? 'px'] ?? 1) : 0 }
const props = (e: Element | undefined): Props => { const o: Props = {}; if (e) for (const a of e.attributes) o[a.name] = a.value; return o }
const safe = (s: string) => s.replace(/[;"{}\\<>]|url\(/gi, '')

export class Open {
  zip: Package; body!: Element; styles = new Map<string, Sty>(); lists = new Map<string, Element>(); named = new Map<string, Element>(); faces = new Map<string, string>(); masters = new Map<string, Element>(); layouts = new Map<string, Props>(); basic = new Map<string, Sty>()
  constructor(b: Uint8Array) {
    this.zip = new Package(b); const c = this.zip.xml('content.xml'); if (!c) throw new Error('This is not an OpenDocument file, or it is damaged.')
    if (/encryption-data/.test(this.zip.text('META-INF/manifest.xml'))) throw new Error('This file has a password. Vein cannot open those yet.')
    for (const d of [this.zip.xml('styles.xml'), c]) if (d) for (const part of kids(d.documentElement)) {
      if (part.nodeName === 'office:body') this.body = kids(part)[0]
      if (part.nodeName === 'office:font-face-decls') for (const f of kids(part)) this.faces.set(A(f, 'style:name'), A(f, 'svg:font-family').replace(/'/g, ''))
      if (!/styles$/.test(part.nodeName)) continue
      for (const s of kids(part)) {
        const n = A(s, 'style:name') || A(s, 'draw:name')
        if (s.nodeName === 'style:style' || s.nodeName === 'style:default-style') { const k = (x: string) => props(kids(s).find((e) => e.nodeName === `style:${x}-properties`)), y: Sty = { up: A(s, 'style:parent-style-name'), family: A(s, 'style:family'), text: k('text'), para: k('paragraph'), cell: k('table-cell'), col: k('table-column'), row: k('table-row'), graf: k('graphic'), page: k('drawing-page'), list: A(s, 'style:list-style-name'), el: s }; if (n) this.styles.set(y.family + '/' + n, y); else this.basic.set(y.family, y) }
        else if (s.nodeName === 'text:list-style') this.lists.set(n, s)
        else if (s.nodeName === 'style:master-page') this.masters.set(n, s)
        else if (s.nodeName === 'style:page-layout') this.layouts.set(n, props(kids(s).find((e) => e.nodeName === 'style:page-layout-properties')))
        else if (n) this.named.set(n, s)
      }
    }
    if (!this.body) throw new Error('This file is damaged.')
  }
  look(family: string, name: string): Omit<Sty, 'up' | 'el' | 'family'> {
    const o = { text: {}, para: {}, cell: {}, col: {}, row: {}, graf: {}, page: {}, list: '' } as Omit<Sty, 'up' | 'el' | 'family'>, line: Sty[] = []; let s = this.styles.get(family + '/' + name); for (let i = 0; s && i < 20; i++) { line.unshift(s); s = this.styles.get(family + '/' + s.up) }
    const d = this.basic.get(family); if (d) line.unshift(d)
    for (const x of line) { for (const k of ['text', 'para', 'cell', 'col', 'row', 'graf', 'page'] as const) Object.assign(o[k], x[k]); if (x.list) o.list = x.list } return o
  }
  css(t: Props, size = 0): string {
    const o: string[] = [], g = (k: string) => safe(t[k] ?? ''), face = t['style:font-name'] ? this.faces.get(t['style:font-name']) ?? t['style:font-name'] : t['fo:font-family']
    for (const k of ['font-weight', 'font-style', 'color', 'background-color', 'letter-spacing', 'text-transform', 'font-variant']) if (g('fo:' + k)) o.push(`${k}:${g('fo:' + k)}`)
    const z = g('fo:font-size'); if (z) o.push(`font-size:${z.endsWith('%') && size ? (size * parseFloat(z)) / 100 + 'px' : z}`)
    if (face) o.push(`font-family:"${safe(face)}",sans-serif`)
    const u = g('style:text-underline-style'), l = g('style:text-line-through-style'), deco = [u && u !== 'none' && 'underline', l && l !== 'none' && 'line-through'].filter(Boolean).join(' '); if (deco) o.push('text-decoration:' + deco)
    const up = g('style:text-position'); if (up && !/^0%/.test(up)) o.push(`vertical-align:${/^(super|[1-9])/.test(up) ? 'super' : 'sub'};font-size:smaller`)
    if (t['text:display'] === 'none') o.push('display:none')
    return o.join(';')
  }
  box(p: Props): string {
    const o: string[] = []; for (const k of ['text-align', 'margin', 'margin-left', 'margin-right', 'margin-top', 'margin-bottom', 'text-indent', 'line-height', 'background-color', 'border', 'border-left', 'border-right', 'border-top', 'border-bottom', 'padding', 'padding-left', 'padding-right', 'padding-top', 'padding-bottom']) { let v = safe(p['fo:' + k] ?? ''); if (!v) continue; if (k === 'line-height') { if (v.endsWith('%')) v = String((parseFloat(v) / 100) * 1.2); else if (v === 'normal') continue } o.push(`${k}:${v === 'start' ? 'left' : v === 'end' ? 'right' : v}`) }
    if (p['style:vertical-align'] && p['style:vertical-align'] !== 'automatic') o.push('vertical-align:' + safe(p['style:vertical-align'])); return o.join(';')
  }
  /** Words and what stands between them. */
  words(e: Element, into: HTMLElement) {
    for (const c of e.childNodes) {
      if (c.nodeType === 3) { const t = (c.nodeValue ?? '').replace(/[ \t\r\n]+/g, ' '); if (t) into.append(t); continue } if (c.nodeType !== 1) continue
      const k = c as Element
      switch (k.nodeName) {
        case 'text:span': { const s = h('span', { style: this.css(this.own('text', A(k, 'text:style-name')).text) }); this.words(k, s); into.append(s); break }
        case 'text:a': case 'text:ruby': case 'text:ruby-base': case 'text:meta': { const s = h('span', { class: k.nodeName === 'text:a' ? 'ref' : undefined }); this.words(k, s); into.append(s); break }
        case 'text:s': into.append(' '.repeat(Math.min(500, Number(A(k, 'text:c') || 1)))); break
        case 'text:tab': into.append('\t'); break
        case 'text:line-break': into.append('\n'); break
        case 'text:note': { const s = h('sup', {}, kids(k).find((x) => x.nodeName === 'text:note-citation')?.textContent ?? ''); into.append(s); const b = kids(k).find((x) => x.nodeName === 'text:note-body'); if (b) this.notes.push([s.textContent!, b]); break }
        case 'office:annotation': case 'office:annotation-end': case 'text:change': case 'text:change-start': case 'text:change-end': case 'text:bookmark': case 'text:bookmark-start': case 'text:bookmark-end': case 'text:soft-page-break': case 'text:ruby-text': break
        default: if (k.nodeName.startsWith('draw:')) { const d = this.inline(k); if (d) into.append(d) } else if (k.childNodes.length) this.words(k, into)
      }
    }
  }
  last: [HTMLElement, string] | null = null
  notes: [string, Element][] = []
  /** Only what a style says itself: a span must not bring back what its paragraph set. */
  own(family: string, name: string) { const b = this.basic.get(family); this.basic.delete(family); const o = this.look(family, name); if (b) this.basic.set(family, b); return o }
  image(f: Element): string { const i = [...f.getElementsByTagName('draw:image')][0]; if (!i) return ''; const at = decodeURIComponent(A(i, 'xlink:href')).replace(/^\.\//, ''), b = this.zip.files[at]; if (b) return shown(b, at); const own = i.getElementsByTagName('office:binary-data')[0]; return own ? `data:image/png;base64,${own.textContent!.replace(/\s/g, '')}` : '' }
  inline(k: Element): HTMLElement | null {
    const w = px(A(k, 'svg:width')), hh = px(A(k, 'svg:height')), src = k.nodeName === 'draw:frame' ? this.image(k) : ''; if (src) return h('img', { src, style: w ? `width:${w}px;height:${hh ? hh + 'px' : 'auto'}` : '' })
    const t = [...k.getElementsByTagName('draw:text-box')][0]; if (t) { const g = this.look('graphic', A(k, 'draw:style-name')), d = h('span', { class: 'framed', style: `${w ? `width:${w}px;` : ''}${this.box(g.graf)}` }); this.blocks(t, d); return d }
    return null
  }
  counts = new Map<string, number[]>()
  blocks(from: Element, into: HTMLElement, level = 0, list = '') {
    for (const e of kids(from)) switch (e.nodeName) {
      case 'text:p': case 'text:h': {
        const name = A(e, 'text:style-name'), s = this.look('paragraph', name), kind = this.styles.get('paragraph/' + name)?.up || name, n = Number(A(e, 'text:outline-level') || 1), p = h((e.nodeName === 'text:h' ? 'h' + Math.min(6, n) : 'p') as 'p', { style: this.box(s.para) + ';' + this.css(s.text), class: s.para['fo:break-before'] === 'page' ? 'fresh' : undefined }); this.words(e, p); if (!p.childNodes.length) p.append(h('br')); if (s.para['style:contextual-spacing'] === 'true' && this.last?.[1] === kind) { p.style.marginTop = '0'; this.last[0].style.marginBottom = '0' } this.last = [p, kind]; into.append(p); break }
      case 'text:list': {
        const name = A(e, 'text:style-name') || list, at = level + 1, st = this.lists.get(name), lv = st && kids(st).find((x) => A(x, 'text:level') === String(at)), num = this.counts.get(name) ?? []; if (A(e, 'text:continue-numbering') !== 'true' && level === 0) num.length = 0; this.counts.set(name, num)
        const box = h('div', { class: 'points' }); let go = false
        for (const i of kids(e)) { const d = h('div', { class: 'point' }); if (i.nodeName === 'text:list-item') { const own = kids(i).some((x) => x.nodeName !== 'text:list'); if (own) { if (A(i, 'text:start-value')) num[at] = Number(A(i, 'text:start-value')); else num[at] = go || num[at] ? (num[at] ?? 0) + 1 : Number((lv && A(lv, 'text:start-value')) || 1); go = true; num.length = at + 1; d.append(h('span', { class: 'mark' }, this.mark(lv, num, st, at))) } } this.blocks(i, d, at, name); box.append(d) }
        into.append(box); break }
      case 'table:table': {
        const t = h('table'), look = this.look('table', A(e, 'table:style-name')), cols: number[] = [], walk = (x: Element) => { for (const c of kids(x)) { if (c.nodeName === 'table:table-column') for (let i = 0; i < Math.min(500, Number(A(c, 'table:number-columns-repeated') || 1)); i++) cols.push(px(this.look('table-column', A(c, 'table:style-name')).col['style:column-width'])); else if (/columns$|column-group$/.test(c.nodeName)) walk(c) } }; walk(e); void look; if (cols.some(Boolean)) { t.style.width = cols.reduce((a, b) => a + b, 0) + 'px'; t.style.tableLayout = 'fixed'; t.append(h('colgroup', {}, ...cols.map((w) => h('col', { style: w ? `width:${w}px` : '' })))) }
        const rows = (x: Element) => { for (const r of kids(x)) { if (/rows$|row-group$/.test(r.nodeName)) { rows(r); continue } if (r.nodeName !== 'table:table-row') continue; const tr = h('tr', {}); for (const c of kids(r)) { if (c.nodeName !== 'table:table-cell') continue; const s = this.look('table-cell', A(c, 'table:style-name')), td = h('td', { style: this.box(s.cell) + ';' + this.css(s.text), colspan: A(c, 'table:number-columns-spanned') || undefined, rowspan: A(c, 'table:number-rows-spanned') || undefined }); this.blocks(c, td); for (let i = 0; i < Math.min(200, Number(A(c, 'table:number-columns-repeated') || 1)); i++) tr.append(i ? td.cloneNode(true) : td) } for (let i = 0; i < Math.min(200, Number(A(r, 'table:number-rows-repeated') || 1)); i++) t.append(i ? tr.cloneNode(true) : tr) } }; rows(e); into.append(t); break }
      case 'text:tracked-changes': case 'text:sequence-decls': case 'office:forms': case 'text:variable-decls': case 'text:user-field-decls': break
      case 'draw:frame': case 'draw:custom-shape': { const d = this.inline(e); if (d) into.append(h('p', {}, d)); break }
      default: if (/^text:(section|index-body|index-title|.*-index|table-of-content|bibliography|numbered-paragraph)$/.test(e.nodeName)) this.blocks(e, into, level, list)
    }
  }
  mark(lv: Element | undefined, num: number[], st: Element | undefined, at: number): string {
    if (!lv) return '•'; if (lv.nodeName === 'text:list-level-style-bullet') { const c = A(lv, 'text:bullet-char'); return !c || /[\ue000-\uf8ff]/.test(c) ? '•' : c } if (lv.nodeName !== 'text:list-level-style-number') return '•'
    const one = (n: number, f: string) => (f === 'a' || f === 'A' ? String.fromCharCode((f === 'a' ? 97 : 65) + ((n - 1) % 26)).repeat(Math.ceil(n / 26)) : f === 'i' || f === 'I' ? roman(n, f === 'I') : f ? String(n) : ''), deep = Number(A(lv, 'text:display-levels') || 1), s: string[] = []
    for (let i = at - deep + 1; i <= at; i++) { const l = st && kids(st).find((x) => A(x, 'text:level') === String(i)); const t = one(num[i] ?? 1, l ? A(l, 'style:num-format') : '1'); if (t) s.push(t) } return A(lv, 'style:num-prefix') + s.join('.') + A(lv, 'style:num-suffix')
  }
}
function roman(n: number, big: boolean) { let s = ''; for (const [k, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as [number, string][]) while (n >= k) { s += r; n -= k } return big ? s.toUpperCase() : s }

export function odt(b: Uint8Array): HTMLElement {
  const d = new Open(b), out = h('div', { class: 'read' }), m = d.masters.get('Standard') ?? [...d.masters.values()][0], l = m && d.layouts.get(A(m, 'style:page-layout-name'))
  if (l && px(l['fo:page-width'])) { out.style.maxWidth = px(l['fo:page-width']) + 'px'; for (const [s, k] of [['Left', 'left'], ['Right', 'right'], ['Top', 'top'], ['Bottom', 'bottom']] as const) { const v = px(l['fo:margin-' + k] ?? l['fo:margin']); if (v) out.style[`padding${s}`] = v + 'px' } }
  const edge = (k: string) => { const e = m && kids(m).find((x) => x.nodeName === k); if (e && e.textContent?.trim()) { const x = h('div', { class: 'band' }); d.blocks(e, x); out.append(x) } }
  edge('style:header'); d.blocks(d.body, out); if (d.notes.length) { const n = h('div', { class: 'notes' }); for (const [k, e] of d.notes) { const x = h('div', {}, h('sup', {}, k + ' ')); d.blocks(e, x); n.append(x) } out.append(n) } edge('style:footer'); return out
}

const SVG = 'http://www.w3.org/2000/svg'
export const svg = (n: string, a: Record<string, string | number>, ...c: Node[]) => { const e = document.createElementNS(SVG, n); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); e.append(...c); return e }
export function odp(b: Uint8Array): { w: number; h: number; slides: HTMLElement[] } {
  const d = new Open(b); let W = 960, H = 540; const pages = kids(d.body).filter((e) => e.nodeName === 'draw:page').slice(0, 2000)
  const size = (m: Element | undefined) => { const l = m && d.layouts.get(A(m, 'style:page-layout-name')); if (l && px(l['fo:page-width'])) { W = px(l['fo:page-width']); H = px(l['fo:page-height']) } }
  const paint = (g: Props): { fill: string; line: string; lw: number } => { const f = g['draw:fill'], gr = f === 'gradient' ? d.named.get(g['draw:fill-gradient-name'] ?? '') : undefined; let fill = f === 'none' || !f ? '' : f === 'solid' ? safe(g['draw:fill-color'] ?? '#729fcf') : gr ? `linear-gradient(${180 - parseFloat(A(gr, 'draw:angle') || '0') / (/deg/.test(A(gr, 'draw:angle')) ? 1 : 10)}deg,${safe(A(gr, 'draw:start-color'))},${safe(A(gr, 'draw:end-color'))})` : ''
    if (f === 'bitmap') { const i = d.named.get(g['draw:fill-image-name'] ?? ''), at = i ? A(i, 'xlink:href') : '', z = d.zip.files[at]; if (z) fill = `url(${shown(z, at)}) center/${g['style:repeat'] === 'repeat' ? 'auto' : '100% 100%'}` }
    return { fill, line: g['draw:stroke'] === 'none' || !g['draw:stroke'] ? '' : safe(g['svg:stroke-color'] ?? '#3465a4'), lw: Math.max(1, px(g['svg:stroke-width'])) } }
  const draw = (e: Element, into: HTMLElement, master: boolean) => {
    for (const k of kids(e)) {
      if (k.nodeName === 'draw:g') { draw(k, into, master); continue } if (!/^draw:(frame|custom-shape|rect|ellipse|circle|line|connector|path|polygon|polyline|measure|caption)$/.test(k.nodeName)) continue
      const cls = A(k, 'presentation:class'); if (master && cls) continue; if (A(k, 'presentation:placeholder') === 'true') continue
      const fam = A(k, 'presentation:style-name') ? 'presentation' : 'graphic', s = d.look(fam, A(k, 'presentation:style-name') || A(k, 'draw:style-name')), para = A(k, 'draw:text-style-name') ? d.own('paragraph', A(k, 'draw:text-style-name')) : null, p = paint(s.graf); let x = px(A(k, 'svg:x')), y = px(A(k, 'svg:y')), w = px(A(k, 'svg:width')), hh = px(A(k, 'svg:height'))
      if (/line|connector|measure/.test(k.nodeName)) { const x1 = px(A(k, 'svg:x1')), y1 = px(A(k, 'svg:y1')), x2 = px(A(k, 'svg:x2')), y2 = px(A(k, 'svg:y2')), v = svg('svg', { style: 'position:absolute;inset:0;width:100%;height:100%;overflow:visible' }); v.append(svg('line', { x1, y1, x2, y2, stroke: p.line || '#3465a4', 'stroke-width': p.lw })); if (s.graf['draw:marker-end']) { const a = Math.atan2(y2 - y1, x2 - x1), z = Math.max(8, p.lw * 4); v.append(svg('path', { d: `M${x2} ${y2}L${x2 - z * Math.cos(a - 0.4)} ${y2 - z * Math.sin(a - 0.4)}L${x2 - z * Math.cos(a + 0.4)} ${y2 - z * Math.sin(a + 0.4)}Z`, fill: p.line || '#3465a4' })) } into.append(v as unknown as Node); continue }
      const o = h('div', { class: 'shape' }), t = A(k, 'draw:transform'); if (t) { const r = /rotate\s*\(\s*(-?[\d.e-]+)/.exec(t), q = /translate\s*\(\s*(-?[\d.]+\w*)[\s,]+(-?[\d.]+\w*)/.exec(t); if (q) { x = px(q[1]); y = px(q[2]) } if (r) { o.style.transform = `rotate(${-Number(r[1])}rad)`; o.style.transformOrigin = '0 0' } }
      Object.assign(o.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px' })
      const geo = kids(k).find((c) => c.nodeName === 'draw:enhanced-geometry'), type = geo ? A(geo, 'draw:type') : '', path = k.nodeName === 'draw:path' ? A(k, 'svg:d') : /poly/.test(k.nodeName) ? 'M' + A(k, 'draw:points').replace(/ /g, 'L') + (k.nodeName === 'draw:polygon' ? 'Z' : '') : '', made = geo && !/rect|ellipse|^$/.test(type) ? outline(geo) : null
      if (path || made) { const box = (path ? A(k, 'svg:viewBox') : made!.box).split(/[\s,]+/).map(Number), v = svg('svg', { viewBox: box.join(' '), preserveAspectRatio: 'none', style: 'position:absolute;inset:0;width:100%;height:100%;overflow:visible' }); v.append(svg('path', { d: path || made!.d, style: `fill:${/^(#|rgb)/.test(p.fill) ? p.fill : 'none'};stroke:${p.line || 'none'};stroke-width:${p.lw}px`, 'vector-effect': 'non-scaling-stroke' })); o.append(v as unknown as Node) }
      else { if (p.fill) o.style.background = p.fill; if (p.line && !/frame/.test(k.nodeName)) o.style.border = `${p.lw}px solid ${p.line}`; if (/ellipse|circle/.test(k.nodeName + type)) o.style.borderRadius = '50%'; else if (/round/.test(type) || px(A(k, 'draw:corner-radius'))) o.style.borderRadius = (px(A(k, 'draw:corner-radius')) || Math.min(w, hh) * 0.16) + 'px' }
      const tab = kids(k).find((c) => c.nodeName === 'table:table'), src = k.nodeName === 'draw:frame' && !tab ? d.image(k) : ''; if (src) o.append(h('img', { src }))
      const words = k.nodeName === 'draw:frame' ? kids(k).find((c) => c.nodeName === 'draw:text-box') : k; if (words || tab) { const q = h('div', { class: 'says', style: d.css(s.text) + ';' + (para ? d.css(para.text) : '') }), pad = (n: string) => px(s.graf['fo:padding-' + n] ?? s.graf['fo:padding'] ?? '0.25cm'); q.style.padding = `${Math.min(pad('top'), 12)}px ${pad('right')}px ${Math.min(pad('bottom'), 12)}px ${pad('left')}px`; const a = s.graf['draw:textarea-vertical-align']; q.style.justifyContent = a === 'middle' ? 'center' : a === 'bottom' ? 'flex-end' : ''; if (s.para['fo:text-align']) q.style.textAlign = s.para['fo:text-align'] === 'end' ? 'right' : s.para['fo:text-align'] === 'start' ? 'left' : s.para['fo:text-align']; const keep = d.basic.get('paragraph'); d.basic.delete('paragraph'); d.blocks(tab ? k : words!, q); if (keep) d.basic.set('paragraph', keep); if (q.childNodes.length) o.append(q) }
      if (o.childNodes.length || o.style.background || o.style.border) into.append(o)
    }
  }
  size(d.masters.get(A(pages[0] ?? d.body, 'draw:master-page-name')))
  const slides = pages.map((g) => { const m = d.masters.get(A(g, 'draw:master-page-name')), e = h('div', { class: 'leaflet', style: `width:${W}px;height:${H}px` }); const back = [g, m].map((q) => q && paint(d.look('drawing-page', A(q, 'draw:style-name')).page).fill).find(Boolean); if (back) e.style.background = back; try { if (m && d.look('drawing-page', A(g, 'draw:style-name')).page['presentation:background-objects-visible'] !== 'false') draw(m, e, true); draw(g, e, false) } catch (x) { console.warn('slide', x) } return e })
  return { w: W, h: H, slides }
}
/** The outline of a ready-made shape, from its own little drawing language. Shapes it cannot work out become a box. */
function outline(g: Element): { d: string; box: string } | null {
  const path = A(g, 'draw:enhanced-path'), box = A(g, 'svg:viewBox') || '0 0 21600 21600', [L, T, R, B] = box.split(/\s+/).map(Number), mods = A(g, 'draw:modifiers').split(/\s+/).map(Number), eq = new Map(kids(g).filter((e) => e.nodeName === 'draw:equation').map((e) => [A(e, 'draw:name'), A(e, 'draw:formula')])), known = new Map<string, number>()
  if (!path) return null
  // Worked out by hand, not run: a formula comes from the file.
  const value = (s: string, deep = 0): number => {
    let i = 0; const ws = () => { while (s[i] === ' ') i++ }
    const sum = (): number => { let v = mul(); for (ws(); s[i] === '+' || s[i] === '-'; ws()) { const o = s[i++], r = mul(); v = o === '+' ? v + r : v - r } return v }, mul = (): number => { let v = one(); for (ws(); s[i] === '*' || s[i] === '/'; ws()) { const o = s[i++], r = one(); v = o === '*' ? v * r : v / r } return v }
    const one = (): number => { ws(); if (s[i] === '-') { i++; return -one() } if (s[i] === '(') { i++; const v = sum(); ws(); i++; return v } const m = /^(\d+\.?\d*(e-?\d+)?|\.\d+|\$\d+|\?[\w]+|[a-z]\w*)/i.exec(s.slice(i)); if (!m) throw new Error('formula'); i += m[0].length; const w = m[0]
      if (/^[\d.]/.test(w)) return Number(w); if (w[0] === '$') return mods[Number(w.slice(1))] ?? 0; if (w[0] === '?') { const n = w.slice(1); if (!known.has(n)) { if (deep > 40) throw new Error('deep'); known.set(n, value(eq.get(n) ?? '0', deep + 1)) } return known.get(n)! }
      ws(); if (s[i] === '(') { i++; const a = [sum()]; for (ws(); s[i] === ','; ws()) { i++; a.push(sum()) } i++; return w === 'if' ? (a[0] > 0 ? a[1] : a[2]) : w === 'abs' ? Math.abs(a[0]) : w === 'sqrt' ? Math.sqrt(a[0]) : w === 'sin' ? Math.sin(a[0]) : w === 'cos' ? Math.cos(a[0]) : w === 'tan' ? Math.tan(a[0]) : w === 'atan' ? Math.atan(a[0]) : w === 'atan2' ? Math.atan2(a[0], a[1]) : w === 'min' ? Math.min(...a) : w === 'max' ? Math.max(...a) : 0 }
      return { left: L, top: T, right: R, bottom: B, width: R - L, height: B - T, logwidth: R - L, logheight: B - T, pi: Math.PI, xstretch: 0, ystretch: 0, hasfill: 1, hasstroke: 1 }[w] ?? 0 }
    return sum()
  }
  try {
    const t = path.match(/[A-Z]|-?\.?\d[\d.]*|\$\d+|\?\w+/g) ?? [], o: string[] = []; let i = 0, x = 0, y = 0, c = ''; const n = () => value(t[i++])
    while (i < t.length) {
      if (/^[A-Z]$/.test(t[i])) c = t[i++]; if (c === 'N') break; if (/^[FSZ]$/.test(c)) { if (c === 'Z') o.push('Z'); c = ''; continue } if (i >= t.length || /^[A-Z]$/.test(t[i])) continue
      if (c === 'M' || c === 'L') { x = n(); y = n(); o.push(`${c}${x} ${y}`); if (c === 'M') c = 'L' } else if (c === 'C') { const a = [n(), n(), n(), n(), (x = n()), (y = n())]; o.push('C' + a.join(' ')) } else if (c === 'Q') o.push(`Q${n()} ${n()} ${(x = n())} ${(y = n())}`)
      else if (c === 'X' || c === 'Y') { const X = n(), Y = n(); o.push(`A${Math.abs(X - x)} ${Math.abs(Y - y)} 0 0 ${(X - x) * (Y - y) > 0 === (c === 'X') ? 1 : 0} ${X} ${Y}`); x = X; y = Y; c = c === 'X' ? 'Y' : 'X' }
      else if (c === 'T' || c === 'U') { const cx = n(), cy = n(), rx = n(), ry = n(), a = (n() * Math.PI) / 180, z = (n() * Math.PI) / 180, p = (q: number) => [cx + rx * Math.cos(q), cy + ry * Math.sin(q)], m = p((a + z) / 2), e = p(z), s = p(a); o.push(`${c === 'U' ? 'M' : 'L'}${s.join(' ')}A${rx} ${ry} 0 0 1 ${m.join(' ')}A${rx} ${ry} 0 0 1 ${e.join(' ')}`); [x, y] = e }
      else if (c === 'A' || c === 'B' || c === 'W' || c === 'V') { const l = n(), tt = n(), r = n(), b = n(), x3 = n(), y3 = n(), x4 = n(), y4 = n(), cx = (l + r) / 2, cy = (tt + b) / 2, rx = Math.abs(r - l) / 2, ry = Math.abs(b - tt) / 2, p = (X: number, Y: number) => { const q = Math.atan2((Y - cy) / ry, (X - cx) / rx); return [cx + rx * Math.cos(q), cy + ry * Math.sin(q), q] }, s = p(x3, y3), e = p(x4, y4), cw = c === 'W' || c === 'V', sweep = ((cw ? e[2] - s[2] : s[2] - e[2]) + Math.PI * 4) % (Math.PI * 2); o.push(`${c === 'A' || c === 'W' ? 'L' : 'M'}${s[0]} ${s[1]}A${rx} ${ry} 0 ${sweep > Math.PI ? 1 : 0} ${cw ? 1 : 0} ${e[0]} ${e[1]}`); x = e[0]; y = e[1] }
      else if (c === 'G') { const rx = n(), ry = n(), a = (n() * Math.PI) / 180, w = (n() * Math.PI) / 180, cx = x - rx * Math.cos(a), cy = y - ry * Math.sin(a); for (const q of [0.5, 1]) { x = cx + rx * Math.cos(a + w * q); y = cy + ry * Math.sin(a + w * q); o.push(`A${rx} ${ry} 0 0 ${w > 0 ? 1 : 0} ${x} ${y}`) } }
      else i++
    }
    const d = o.join('').replace(/^L/, 'M'); return d && !/NaN|Infinity/.test(d) ? { d, box: `${L} ${T} ${R - L} ${B - T}` } : null
  } catch { return null }
}
