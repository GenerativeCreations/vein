/** Everything in a Word file that is drawn and not written: pictures with a frame or a cut, shapes, text boxes, groups, charts, diagrams, WordArt and the pictures of embedded things. */
import { DOMSerializer } from 'prosemirror-model'
import { schema, type Node } from './schema'
import type { DecorationSet } from 'prosemirror-view'
import { Package, att, deep, kid, kids } from './ooxml'
import { h } from './kit'
import { EMU, readTheme, type Tones } from './dml'
import { boxOf, type Deck, type Item, type Part, type Rel } from './deck'
import { drawItem } from './slidedraw'
import { artSvg, modern, shapesIn, styleOf, vlen, type Old } from './vml'
import { shown } from './meta'

/** Where a thing stands when it does not stand among the letters. Lengths in pixels of the page. */
export interface Place { how: 'side' | 'over' | 'under' | 'band'; side: string; h: { from: string; at: number; align?: string; part?: number }; v: { from: string; at: number; align?: string; part?: number }; gap: [number, number, number, number]; w: number; hh: number; z: number }
export interface Drawn { w: number; h: number; place: Place | null; label: string; make(): HTMLElement; /** Fills the line it is on. */ wide?: string }
/** Drawings by number, for as long as the editor runs. */
export const DRAWN: Drawn[] = []

const num = (e: Element | null | undefined, k: string, d = 0) => +(att(e, k) ?? d) / EMU
export function anchorOf(e: Element | null): Place | null {
  if (e?.localName !== 'anchor') return null
  const x = kid(e, 'extent'), wrap = kids(e).find((k) => k.localName.startsWith('wrap')), behind = /^(1|true)$/.test(att(e, 'behindDoc') ?? '')
  const at = (n: string) => { const p = kid(e, n) ?? deep(e, n)[0] ?? null, a = kid(p, 'align')?.textContent?.trim(), pct = kids(p).find((k) => /^pctPos/.test(k.localName))?.textContent; return { from: att(p, 'relativeFrom') ?? 'column', at: +(kid(p, 'posOffset')?.textContent ?? 0) / EMU, ...(a && { align: a }), ...(pct && { part: +pct / 1e5 }) } }
  const how = !wrap || wrap.localName === 'wrapNone' ? (behind ? 'under' : 'over') : wrap.localName === 'wrapTopAndBottom' ? 'band' : 'side'
  return { how, side: att(wrap, 'wrapText') ?? 'bothSides', h: at('positionH'), v: at('positionV'), gap: [num(e, 'distT'), num(e, 'distR'), num(e, 'distB'), num(e, 'distL')], w: num(x, 'cx'), hh: num(x, 'cy'), z: Math.min(2e6, +(att(e, 'relativeHeight') ?? 0)) }
}
function oldPlace(o: Old, e: Element): Place | null {
  const s = o.style
  if (s.position !== 'absolute') return null
  const wrap = kid(e, 'wrap'), t = att(wrap, 'type'), z = parseFloat(s['z-index'] ?? '0') || 0, from = (v: string | undefined, d: string) => ({ text: d, page: 'page', margin: 'margin', char: 'character', line: 'line', 'left-margin-area': 'leftMargin', 'right-margin-area': 'rightMargin', 'top-margin-area': 'topMargin', 'bottom-margin-area': 'bottomMargin' })[v ?? 'text'] ?? d
  const al = (v: string | undefined) => (v && v !== 'absolute' ? { align: v } : {}), g = (k: string, d: number) => vlen(s['mso-wrap-distance-' + k], d)
  return { how: t === 'topAndBottom' ? 'band' : t && t !== 'none' ? 'side' : z < 0 ? 'under' : 'over', side: att(wrap, 'side') ?? 'bothSides', h: { from: from(s['mso-position-horizontal-relative'], 'column'), at: o.x, ...al(s['mso-position-horizontal']) }, v: { from: from(s['mso-position-vertical-relative'], 'paragraph'), at: o.y, ...al(s['mso-position-vertical']) }, gap: [g('top', 0), g('right', 12), g('bottom', 0), g('left', 12)], w: o.w, hh: o.h, z: Math.abs(z) % 2e6 }
}

export class Studio {
  private parts = new Map<string, Part | null>()
  private urls = new Map<string, string>()
  private tone: Tones
  private kinds = new Map<string, Element>()
  private deck: Deck
  constructor(private pack: Package, main: string, private words: ((e: Element, part: string) => Node[]) | null, private paper: { w: number; h: number; top: number; right: number; bottom: number; left: number }) {
    const th = [...pack.rels(main).values()].find((r) => r.type === 'theme' && !r.outside)?.target
    let map: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }
    try {
      const st = [...pack.rels(main).values()].find((r) => r.type === 'settings')?.target, m = st && kid(pack.xml(st)?.documentElement, 'clrSchemeMapping'), n: Record<string, string> = { dark1: 'dk1', light1: 'lt1', dark2: 'dk2', light2: 'lt2', hyperlink: 'hlink', followedHyperlink: 'folHlink' }
      if (m) map = { ...map, ...Object.fromEntries(Object.entries({ bg1: 'bg1', tx1: 't1', bg2: 'bg2', tx2: 't2' }).flatMap(([k, a]) => { const v = att(m, a); return v ? [[k, n[v] ?? v]] : [] })) }
    } catch { /* the usual colors do */ }
    this.tone = { theme: readTheme(th && pack.has(th) ? pack.xml(th) : null), map }
    const self = this
    // A slide's drawing hand asks its file for these few things only.
    this.deck = { main, under: () => [], tones: () => self.tone, part: (p: string) => self.part(p), doc: (p: string) => self.part(p)!.doc, has: (p: string) => pack.has(p), url: (p: string) => self.url(p), pics: (p: string) => (id: string) => { const r = self.part(p)?.rels.get(id); return r && !r.outside ? self.url(r.target) : null }, now: { slides: [], parts: {} }, theme: () => null, rel: () => null } as unknown as Deck
  }
  private part(p: string): Part | null {
    let q = this.parts.get(p)
    // Words on a sheet's shapes are Office's plain 11 points.
    if (q === undefined && !this.words && p === this.deck.main) this.parts.set(p, q = { doc: new DOMParser().parseFromString('<x><defaultTextStyle><lvl1pPr><defRPr sz="1100"/></lvl1pPr></defaultTextStyle></x>', 'application/xml'), rels: this.pack.rels(p) as Map<string, Rel> })
    if (q === undefined) { const d = this.pack.has(p) ? this.pack.xml(p) : null; this.parts.set(p, q = d ? { doc: d, rels: this.pack.rels(p) as Map<string, Rel> } : null) }
    return q
  }
  url(p: string): string | null { let u = this.urls.get(p); if (u === undefined) this.urls.set(p, u = this.pack.has(p) ? shown(this.pack.files[p], p) : ''); return u || null }

  /** What a w:drawing, w:pict, w:object or mc:AlternateContent looks like, or null when nothing here can say. */
  draw(e: Element, part: string): Drawn | null {
    try { return this.any(e, part) } catch (x) { console.warn('drawing', x); return null }
  }
  private any(e: Element, part: string): Drawn | null {
    if (e.localName === 'AlternateContent') {
      for (const c of kids(e)) { if (c.localName === 'Choice' && /\b(cx\d?|am3d|v2)\b/.test(att(c, 'Requires') ?? '')) continue; for (const k of kids(c)) { const d = this.any(k, part); if (d) return d } }
      return null
    }
    if (e.localName === 'drawing') return this.fresh(e, part)
    if (e.localName === 'pict' || e.localName === 'object') { const d = kid(e, 'drawing'); return (d && this.fresh(d, part)) ?? this.old(e, part) }
    return null
  }
  private fresh(d: Element, part: string): Drawn | null {
    const top = kids(d).find((k) => /^(inline|anchor)$/.test(k.localName)), data = deep(top ?? null, 'graphicData')[0], x = kid(top, 'extent')
    if (!top || !data) return null
    // A picture kept in two ways is shown in the one that can be drawn.
    if (deep(data, 'pic').some((p) => !kid(p, 'blipFill') && kid(p, 'AlternateContent'))) {
      const c = d.cloneNode(true) as Element
      for (const p of deep(c, 'pic')) { const a = kid(p, 'AlternateContent'), all = a ? deep(a, 'blipFill') : [], f = all.find((q) => this.deck.pics(part)(att(deep(q, 'blip')[0], 'embed') ?? '')) ?? all.at(-1); if (a && f) a.replaceWith(f) }
      return this.fresh(c, part)
    }
    const rel = (n: string, k: string, of: Record<string, number>) => { const r = deep(top, n)[0], p = +(r && kids(r)[0]?.localName === k ? kids(r)[0].textContent ?? 0 : 0) / 1e5; return p * (of[att(r ?? null, 'relativeFrom') ?? ''] ?? 0) }, P = this.paper, w = rel('sizeRelH', 'pctWidth', { page: P.w, margin: P.w - P.left - P.right }) / 0.75 || num(x, 'cx'), hh = rel('sizeRelV', 'pctHeight', { page: P.h, margin: P.h - P.top - P.bottom }) / 0.75 || num(x, 'cy'), it = this.item(kids(data)[0], { w, h: hh })
    if (!it || it.kind === 'other') return null
    it.box = { ...it.box, x: 0, y: 0, w, h: hh }
    return { w, h: hh, place: ((p) => p && { ...p, w, hh })(anchorOf(top)), label: { chart: 'Chart', art: 'Diagram', picture: 'Picture', group: 'Drawing' }[it.kind as string] ?? 'Shape', make: () => this.hand(it, part) }
  }
  /** A thing over the cells of a sheet, as large as it is there. */
  art(e: Element, part: string, w: number, hh: number): HTMLElement | null {
    try { const it = this.item(e, { w, h: hh }); if (!it || it.kind === 'other') return null; const turn = Math.abs((((it.box.rot % 180) + 180) % 180) - 90) < 45; it.box = turn ? { ...it.box, x: (w - hh) / 2, y: (hh - w) / 2, w: hh, h: w } : { ...it.box, x: 0, y: 0, w, h: hh }; return this.hand(it, part) } catch (x) { console.warn('drawing', x); return null }
  }
  /** The same for a shape in the old way, which is how Excel keeps its buttons and check boxes. */
  oldArt(e: Element, part: string, w: number, hh: number): HTMLElement | null {
    try { for (const t of deep(e.ownerDocument.documentElement, 'shapetype')) this.kinds.set(t.getAttribute('id') ?? '', t); const it = this.itemOf(modern(e, (id) => this.kinds.get(id) ?? null)); it.box = { ...it.box, x: 0, y: 0, w, h: hh }; return this.hand(it, part) } catch (x) { console.warn('drawing', x); return null }
  }
  private hand(it: Item, part: string): HTMLElement {
    const box = drawItem(this.deck, part, it, { words: (q) => this.text(q, part) }) ?? h('div')
    box.removeAttribute('data-id'); for (const k of box.querySelectorAll('[data-id]')) k.removeAttribute('data-id')
    return box
  }
  private text(it: Item, part: string): HTMLElement | null {
    const o = this.olds.get(it.el)
    if (o?.art) { const s = h('div', { class: 'in' }); s.innerHTML = artSvg(o.art, it.box.w, it.box.h); return s }
    const c = deep(o ? o.box ?? null : kid(it.el, 'txbx'), 'txbxContent')[0]
    if (!c || !this.words) return null
    const doc = schema.nodes.doc.create(null, this.words(c, part)), d = h('div', { class: 'ProseMirror wtext' }); d.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.content)); mark(d, doc)
    for (const p of d.querySelectorAll('p')) if (!p.childNodes.length) p.append(h('br'))
    dress(d)
    return d
  }
  private olds = new WeakMap<Element, Old>()
  private item(e: Element | undefined, box: { w: number; h: number }): Item | null {
    if (!e) return null
    const n = e.localName, sp = kid(e, 'spPr') ?? kid(e, 'grpSpPr'), b = boxOf(kid(sp, 'xfrm') ?? kid(e, 'xfrm')), it: Item = { el: e, id: '', kind: 'other', name: '', box: b, given: false, chain: [] }
    if (n === 'wsp' || n === 'sp') it.kind = kid(e, 'cNvCnPr') ? 'line' : 'shape'
    else if (n === 'cxnSp') it.kind = 'line'
    else if (n === 'pic') it.kind = 'picture'
    else if (n === 'chart') it.kind = 'chart'
    else if (n === 'relIds') { it.kind = 'art'; const p = e.ownerDocument.createElement('x'); p.append(e.cloneNode(true)); it.el = p }
    else if (n === 'graphicFrame') { const k = this.item(kids(deep(e, 'graphicData')[0])[0], box); return k && { ...k, box: b } }
    else if (/^(wgp|grpSp|lockedCanvas|wpc)$/.test(n)) {
      it.kind = 'group'; const x = kid(sp, 'xfrm'), o = kid(x, 'chOff'), z = kid(x, 'chExt')
      it.inner = n === 'wpc' ? { x: 0, y: 0, w: box.w, h: box.h } : { x: num(o, 'x'), y: num(o, 'y'), w: num(z, 'cx') || b.w || box.w, h: num(z, 'cy') || b.h || box.h }
      it.kids = kids(e).flatMap((k) => (k.localName === 'AlternateContent' ? kids(kids(k)[0]) : [k])).map((k) => this.item(k, box)).filter((k): k is Item => !!k && k.kind !== 'other')
    }
    if (it.kind === 'chart') { const p = e.ownerDocument.createElement('x'); p.append(e.cloneNode(true)); it.el = p }
    return it
  }
  private old(e: Element, part: string): Drawn | null {
    for (const t of deep(e, 'shapetype')) this.kinds.set(t.getAttribute('id') ?? '', t)
    const s = shapesIn(e)[0]
    if (!s) return null
    const st = styleOf(s)
    if (/^(t|true|1)$/.test(att(s, 'hr') ?? '')) { // a line across the page
      const pct = +(att(s, 'hrpct') ?? 0) / 10, w = vlen(st.width), H = Math.max(1, vlen(st.height, 2)), c = /^#[0-9a-f]{6}/i.exec(s.getAttribute('fillcolor') ?? '')?.[0] ?? '#a0a0a0'
      return { w, h: H, place: null, label: 'Line', wide: w ? undefined : `${pct || 100}%`, make: () => h('div', { style: `position:absolute;inset:0;background:${c}` }) }
    }
    const o = modern(s, (id) => this.kinds.get(id) ?? null), at = oldPlace(o, s)
    if (!o.w && !o.h) return null
    const it = this.itemOf(o); it.box.x = it.box.y = 0
    return { w: o.w, h: o.h, place: at, label: e.localName === 'object' ? 'Object' : o.kind === 'picture' ? 'Picture' : 'Shape', make: () => this.hand(it, part) }
  }
  private itemOf(o: Old): Item {
    this.olds.set(o.el, o)
    return { el: o.el, id: '', kind: o.kind, name: '', box: { x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot, fx: o.fx, fy: o.fy }, given: false, chain: [], ...(o.kids && { kids: o.kids.map((k) => this.itemOf(k)), inner: o.inner }) }
  }
}

/** The element that holds drawing `i` among the words. */
export function holder(i: number, w?: number | null, hh?: number | null): HTMLElement {
  const d = DRAWN[i], W = w || d.w, H = hh || d.h, e = h('span', { class: 'wd', style: d.wide ? `width:${d.wide};height:${H}px` : `width:${W}px;height:${H}px` }), b = d.make()
  if (d.w && d.h && (Math.abs(W - d.w) > 0.6 || Math.abs(H - d.h) > 0.6)) { b.style.transform = `scale(${W / d.w},${H / d.h}) ${b.style.transform}`; b.style.transformOrigin = '0 0' }
  if (d.place) e.dataset.at = String(i)
  e.append(b)
  return e
}
/** Puts the drawings into words that were made without an editor. */
/** What the page works out about paragraphs beyond what they say themselves: list numbers, the space around them. Set by the page that is open. */
export const PAGE: { labels: ((doc: Node) => DecorationSet) | null } = { labels: null }
/** Puts that on words that are drawn without being edited. Call it before `dress`. */
export function mark(root: HTMLElement, doc: Node) {
  if (!PAGE.labels) return
  const at = new Map<number, number>(), ps = root.querySelectorAll('p')
  doc.descendants((n, pos) => { if (n.type.name === 'paragraph') at.set(pos, at.size) })
  for (const d of PAGE.labels(doc).find()) { const e = ps[at.get(d.from) ?? -1], a = (d as unknown as { type: { attrs?: Record<string, string> } }).type.attrs; if (!e || !a) continue; if (a.style) e.style.cssText += ';' + a.style; if (a['data-list']) e.dataset.list = a['data-list'] }
}
export function dress(root: HTMLElement) {
  for (const t of root.querySelectorAll<HTMLTableElement>('table')) {
    const w: number[] = []; for (const r of t.rows) { let i = 0; for (const c of r.cells) { const a = c.getAttribute('data-colwidth')?.split(',').map(Number); a?.forEach((x, k) => { if (x) w[i + k] ??= x }); i += c.colSpan } }
    if (!w.length || t.querySelector(':scope > colgroup')) continue
    t.prepend(h('colgroup', {}, ...Array.from(w, (x) => h('col', { style: x ? `width:${x}px` : null })))); t.style.tableLayout = 'fixed'; t.style.width = w.reduce((a, b) => a + (b || 0), 0) + 'px'
  }
 for (const e of root.querySelectorAll<HTMLElement>('[data-pic]')) { const i = +e.dataset.pic!; if (DRAWN[i] && !e.classList.contains('wd')) e.replaceWith(holder(i, +(e.getAttribute('width') ?? 0), +(e.getAttribute('height') ?? 0))) } }

export interface Ground { /** The sheets of paper: their top edges, in the pixels of the page, from the top of the words' box. */ tops: number[]; k: number; page: { w: number; h: number; left: number; top: number; bottom: number; /** How high the lower margin is where a footer needs more. */ low: number }; wide: number }
/** Moves everything that stands beside or over the words to its place. */
export function arrange(root: HTMLElement, g: Ground) {
  const all = [...root.querySelectorAll<HTMLElement>('[data-at]')].filter((e) => DRAWN[+e.dataset.at!]?.place && !e.parentElement?.closest('.wd'))
  if (!all.length) return
  const r0 = root.getBoundingClientRect()
  const plan = all.map((e) => {
    const p = e.closest('p,h1,h2,h3,h4,h5,h6') as HTMLElement ?? root, r = p.getBoundingClientRect(), cell = e.closest('td,th'), c = cell?.getBoundingClientRect(), cs = cell && getComputedStyle(cell)
    return { e, p, x: (r.left - r0.left) / g.k, y: (r.top - r0.top) / g.k, col: c && cs ? { x: (c.left - r0.left) / g.k + parseFloat(cs.paddingLeft), w: c.width / g.k - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) } : { x: 0, w: g.wide }, here: (e.getBoundingClientRect().left - r0.left) / g.k }
  })
  for (const { e, x, y, col, here } of plan) {
    const a = DRAWN[+e.dataset.at!].place!, w = e.offsetWidth || a.w, hh = e.offsetHeight || a.hh, { page } = g
    let i = 0; while (i + 1 < g.tops.length && g.tops[i + 1] <= y + 1) i++
    const top = g.tops[i] ?? 0, line = (from: number, size: number, own: number, q: Place['h'], center: string[], far: string[]) => (q.part !== undefined ? from + size * q.part : q.align ? (center.includes(q.align) ? from + (size - own) / 2 : far.includes(q.align) ? from + size - own : from) : from + q.at)
    const H: Record<string, [number, number]> = { page: [-page.left, page.w], leftMargin: [-page.left, page.left], insideMargin: [-page.left, page.left], rightMargin: [g.wide, page.w - page.left - g.wide], outsideMargin: [g.wide, page.w - page.left - g.wide], character: [here, 0] }
    const V: Record<string, [number, number]> = { page: [top, page.h], margin: [top + page.top, page.h - page.top - page.bottom], topMargin: [top, page.top], bottomMargin: [top + page.h - page.low, page.low], insideMargin: [top, page.top], outsideMargin: [top + page.h - page.bottom, page.bottom] }
    const hx = H[a.h.from] ?? [col.x, col.w], vy = V[a.v.from] ?? [y, 0], X = line(hx[0], hx[1], w, a.h, ['center'], ['right', 'outside']), Y = line(vy[0], vy[1], hh, a.v, ['center'], ['bottom', 'outside'])
    let how = a.how
    if (how === 'side' && e.closest('.incol')) how = 'band'
    // What lies wholly in the margin pushes no words away, and what leaves no room beside it pushes them below.
    if (how === 'side' && (X + w <= col.x + 2 || X >= col.x + col.w - 2)) how = 'over'
    if (how === 'side' && w + a.gap[1] + a.gap[3] > col.w - 96) how = 'band'
    let css: string
    if (how === 'side') {
      const left = a.side === 'right' ? true : a.side === 'left' ? false : X + w / 2 < col.x + col.w / 2, down = Math.max(0, Y - y)
      css = left ? `float:left;margin:${down + a.gap[0]}px ${a.gap[1]}px ${a.gap[2]}px ${X - x}px` : `float:right;margin:${down + a.gap[0]}px ${col.x + col.w - X - w}px ${a.gap[2]}px ${a.gap[3]}px`
      css += ';text-indent:0'
    } else if (how === 'band') css = `display:block;margin:${Math.max(0, a.v.from === 'paragraph' ? Y - y : 0) + a.gap[0]}px 0 ${a.gap[2]}px ${X - x}px;text-indent:0`
    else css = `position:absolute;left:${X - x}px;top:${Y - y}px;z-index:${how === 'under' ? -1 : 1};text-indent:0`
    const size = `width:${e.style.width};height:${e.style.height};`
    if (e.dataset.css !== css) { e.dataset.css = css; e.style.cssText = size + css }
  }
}
