/**
 * Slides of OpenDocument on their way back from the slide editor. The PowerPoint file the editor saves is compared with
 * the one it was given: what did not change is not touched, and what did is changed in the element it came from, so that
 * everything PowerPoint has no word for stays. New things are written as LibreOffice would write them.
 */
import type { Bytes } from './kit'
import { canon, get, pts, type Props } from './odf'
import { packOdf } from './odtout'
import { att, deep, kid, kids } from './ooxml'
import { diff, type Edits, type Where } from './odpbase'
import { Words, type How, type Text } from './odpwords'
import { FOOT, LINES, SHAPE, VEIN, gridOf, isFrame, linesOf, type SlideOrigin } from './odpin'
import { Deck, props, things, type Box, type Item } from './deck'
import { adjOf, artOf, bodyOf, cellLook, cellSource, cellsOf, chartPath, fillFor, first, formOf, geomOf, lineFor, pictured, SIDES, sourceOf, styled, type Cell } from './slidelook'
import { FILLING, bodyOut, cssOut, dyed, edgeOut, effectOut, fillOut, lineOut, paraOut, pictureOut, runAll, type Attrs } from './odlook'
import { duoIn, fillIn, toneOf, css, type Tones } from './dml'
import { defaults, known } from './shapes'
import { level, paraOf, type Para, type Source } from './slidepara'
import { sizeOf } from './picsize'
import { NEWCHART, chartOut } from './odchart'
import { read as readChart, sizesIn, type Chart } from './chartfile'
import { changeOut, timingOut, type Aim } from './odanim'

export function pptxToOdp(o: SlideOrigin, b: Uint8Array, lost: Set<string> = new Set()): Bytes { return new Out(o, b, lost).run() }
export type Dye = (b: Uint8Array, dark: string, light: string) => Promise<Uint8Array | null>
/** The same, with pictures in two colors painted anew. */
export async function pptxToOdpDyed(o: SlideOrigin, b: Uint8Array, lost: Set<string>, dye: Dye): Promise<Bytes> {
  const w = new Out(o, b, lost), r = w.run(); if (!w.undyed.size) return r
  const again = new Out(o, b, lost); for (const k of w.undyed) { const [part, dark, light] = k.split('>'), was = w.fileOf(part), n = was && (await dye(was, dark, light).catch(() => null)); if (n) again.dyes.set(k, n); else lost.add('pictures in two colors') }
  return again.run()
}

interface Thing { it: Item; deck: Deck; path: string; /** Where it is on the slide, whatever groups it is in. In pixels. */ box: Box; kids?: Thing[]; group: Element | null }
interface Claim { n: number; own: boolean }
/** The page things are written to. */
interface Page { where: Where; master: string; /** The element of a thing by its number on the slide. */ spots: Map<string, Element>; /** What its layout says of its placeholders. */ path: string }
const PX = 0.75, MM = 2540 / 96, near = (a: Box, b: Box) => (['x', 'y', 'w', 'h'] as const).every((k) => Math.abs(a[k] - b[k]) < 0.08) && Math.abs(a.rot - b.rot) < 0.01 && a.fx === b.fx && a.fy === b.fy
const p3 = (px: number) => `${+(px * PX).toFixed(3)}pt`, LINE = /^(line|straightConnector1|(bent|curved)Connector\d)$/
const EVENTS: Record<string, string> = { nextslide: 'next-page', previousslide: 'previous-page', firstslide: 'first-page', lastslide: 'last-page', endshow: 'stop' }
const HEAD = /^(svg:(title|desc)|office:event-listeners)$/
/** A thing in a group, where it would be without the group. */
export function within(g: Box, inner: NonNullable<Item['inner']>, c: Box): Box {
  const sx = inner.w ? g.w / inner.w : 1, sy = inner.h ? g.h / inner.h : 1, odd = Math.abs((((c.rot % 180) + 180) % 180) - 90) < 45, w = c.w * (odd ? sy : sx), h = c.h * (odd ? sx : sy); let x = (c.x + c.w / 2 - inner.x) * sx, y = (c.y + c.h / 2 - inner.y) * sy, { rot, fx, fy } = c
  if (g.fx) { x = g.w - x; fx = !fx; rot = -rot } if (g.fy) { y = g.h - y; fy = !fy; rot = -rot }
  const r = (g.rot * Math.PI) / 180, dx = x - g.w / 2, dy = y - g.h / 2; x = g.x + g.w / 2 + dx * Math.cos(r) - dy * Math.sin(r); y = g.y + g.h / 2 + dx * Math.sin(r) + dy * Math.cos(r); rot = (((rot + g.rot) % 360) + 360) % 360
  return { x: x - w / 2, y: y - h / 2, w, h, rot: rot > 359.9999 ? 0 : rot, fx, fy }
}
function lay(deck: Deck, path: string): Thing[] {
  const go = (it: Item, up: Thing | null): Thing => { const q: Thing = { it, deck, path, box: up ? within(up.box, up.it.inner!, it.box) : it.box, group: up ? (fillIn(props(up.it.el))?.localName === 'grpFill' ? up.group : fillIn(props(up.it.el)) ?? up.group) : null }; if (it.kids) q.kids = it.kids.map((k) => go(k, q)); return q }
  return deck.items(path).map((it) => go(it, null))
}
/** The outline of a shape in the letters of an enhanced path: no arcs, no curves of the second degree. */
export function pathOut(d: string, k: number, map: (x: number, y: number) => [number, number] = (x, y) => [x, y]): string {
  const t = d.match(/[A-Z]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [], out: string[] = [], r = (n: number) => String(Math.round(n * k)), P = (...v: number[]) => { const o: string[] = []; for (let i = 0; i < v.length; i += 2) { const [a, b] = map(v[i], v[i + 1]); o.push(r(a), r(b)) } return o.join(' ') }; let i = 0, c = '', x = 0, y = 0; const n = () => +t[i++]
  while (i < t.length) {
    if (/^[A-Z]$/i.test(t[i])) c = t[i++]; if (c === 'Z') { out.push('Z'); c = ''; continue } if (!c || i >= t.length) break
    if (c === 'M' || c === 'L') { x = n(); y = n(); out.push(`${c} ${P(x, y)}`) } else if (c === 'C') { const v = [n(), n(), n(), n(), n(), n()]; out.push(`C ${P(...v)}`); x = v[4]; y = v[5] }
    else if (c === 'Q') { const [a, b, e, f] = [n(), n(), n(), n()]; out.push(`C ${P(x + ((a - x) * 2) / 3, y + ((b - y) * 2) / 3, e + ((a - e) * 2) / 3, f + ((b - f) * 2) / 3, e, f)}`); x = e; y = f }
    else if (c === 'A') {
      const rx = n(), ry = n(); n(); const big = n(), sweep = n(), ex = n(), ey = n(); if (!rx || !ry || (Math.abs(ex - x) < 1e-6 && Math.abs(ey - y) < 1e-6)) { x = ex; y = ey; out.push(`L ${P(x, y)}`); continue }
      const x1 = (x - ex) / 2 / rx, y1 = (y - ey) / 2 / ry, q = Math.hypot(x1, y1), s = q > 1 ? q : 1, X1 = x1 / s, Y1 = y1 / s, m = Math.sqrt(Math.max(0, 1 / (X1 * X1 + Y1 * Y1) - 1)) * (big === sweep ? -1 : 1), cx = Y1 * m, cy = -X1 * m, a0 = Math.atan2(Y1 - cy, X1 - cx); let da = Math.atan2(-Y1 - cy, -X1 - cx) - a0; if (sweep && da < 0) da += 2 * Math.PI; if (!sweep && da > 0) da -= 2 * Math.PI
      const RX = rx * s, RY = ry * s, ox = (x + ex) / 2 + cx * RX, oy = (y + ey) / 2 + cy * RY, steps = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2) - 0.02)), st = da / steps, h = (4 / 3) * Math.tan(st / 4)
      for (let j = 0; j < steps; j++) { const a = a0 + j * st, b = a + st; out.push(`C ${P(ox + RX * (Math.cos(a) - h * Math.sin(a)), oy + RY * (Math.sin(a) + h * Math.cos(a)), ox + RX * (Math.cos(b) + h * Math.sin(b)), oy + RY * (Math.sin(b) - h * Math.cos(b)), ox + RX * Math.cos(b), oy + RY * Math.sin(b))}`) } x = ex; y = ey
    } else i++
  }
  return out.join(' ')
}
/** The line a connector is, where it lies on the page. */
export function trace(d: string, b: Box, k: number): string { const r = (b.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return pathOut(d, k, (x, y) => { const u = (b.fx ? b.w - x : x) - b.w / 2, v = (b.fy ? b.h - y : y) - b.h / 2; return [b.x + b.w / 2 + u * c - v * s, b.y + b.h / 2 + u * s + v * c] }) }
const encode = (n: string) => n.replace(/[^A-Za-z0-9.-]/g, (c) => `_${c.codePointAt(0)!.toString(16)}_`)
const PHCLASS: Record<string, string> = { title: 'title', ctrTitle: 'title', subTitle: 'subtitle', body: 'outline', obj: 'object', pic: 'graphic', chart: 'chart', tbl: 'table', dgm: 'orgchart', dt: 'date-time', ftr: 'footer', sldNum: 'page-number' }

class Out extends Words {
  private deck: Deck; private was: Deck | null; private claims = new Map<Element, Claim>(); private index = new Map<Element, number>(); private toned = new Map<string, boolean>(); private names = new Map<string, string>()
  constructor(o: SlideOrigin, b: Uint8Array, lost: Set<string>) { super(o, lost); this.deck = new Deck(b); this.was = o.pptx.length ? new Deck(o.pptx) : null; o.things.forEach((e, i) => this.index.set(e, i)) }

  // ---- what came from where

  private mark(e: Element | null, k = 'o'): number | null { const m = /^(\w+):(\d+)$/.exec(e?.getAttributeNS(VEIN, k) ?? ''); return m && m[1] === this.o.id ? +m[2] : null }
  private same(path: string): boolean { return !!this.was && this.was.pack.has(path) && this.deck.pack.has(path) && this.was.pack.text(path) === this.deck.pack.text(path) }
  private relsOf(path: string) { return path.replace(/([^/]+)$/, '_rels/$1.rels') }
  /** Whether a part and everything of its own is as it was. */
  private still(path: string): boolean { return this.same(path) && this.was!.pack.text(this.relsOf(path)) === this.deck.pack.text(this.relsOf(path)) && [...this.deck.pack.rels(path).values()].every((r) => r.outside || !/^(chart|notesSlide|diagram\w+)$/.test(r.type) || this.same(r.target)) }
  private tonedAt(path: string): boolean { const t = this.deck.theme(path) ?? '', had = this.toned.get(t); if (had !== undefined) return had; const v = !this.was || !this.same(t); this.toned.set(t, v); return v }
  /** The page or master something of the file stands on: its path on the PowerPoint side. */
  private homeOf(n: number): { path: string; where: Where } { let e: Element | null = this.o.things[n]; while (e && e.nodeName !== 'draw:page' && e.nodeName !== 'style:master-page') e = e.parentElement; const i = e ? this.o.pages.indexOf(e) : -1; return i >= 0 ? { path: `ppt/slides/slide${i + 1}.xml`, where: 'content' } : { path: `ppt/slideMasters/slideMaster${this.o.masters.indexOf(e!) + 1}.xml`, where: 'styles' } }
  private laid = new Map<string, Map<number, Thing>>()
  private before(n: number): Thing | null { const { path } = this.homeOf(n); let m = this.laid.get(path); if (!m) { this.laid.set(path, (m = new Map())); const go = (l: Thing[]) => { for (const q of l) { const k = this.mark(q.it.el); if (k !== null) m!.set(k, q); if (q.kids) go(q.kids) } }; if (this.was) go(lay(this.was, path)) } return m.get(n) ?? null }

  run(): Bytes {
    const slides = this.deck.now.slides, order = this.was?.now.slides, pres = this.deck.main
    if (this.was && slides.length === order!.length && slides.every((s, i) => s.path === order![i].path && this.still(s.path)) && this.deck.masters.every((m) => this.same(m) && this.same(this.deck.theme(m) ?? '')) && this.same(pres)) return packOdf(this.zip)
    // First who is who, so that a copy is known from what it was copied from.
    const pages = slides.map((s) => this.mark(this.deck.doc(s.path).documentElement)), owner = new Map<number, number>(); pages.forEach((m, i) => { if (m !== null && !owner.has(m)) owner.set(m, i) })
    const taken = new Set<number>(), all = slides.map((s, i) => ({ i, l: lay(this.deck, s.path) })), each = (l: Thing[], f: (q: Thing) => void) => { for (const q of l) { f(q); if (q.kids) each(q.kids, f) } }
    for (const home of [true, false]) for (const { i, l } of all) each(l, (q) => { const n = this.mark(q.it.el); if (n === null || n >= this.o.things.length || this.claims.has(q.it.el)) return; const at = this.o.pages.findIndex((p) => this.homeOf(n).path === `ppt/slides/slide${this.o.pages.indexOf(p) + 1}.xml`), here = at >= 0 && pages[i] === at && owner.get(at) === i; if (home ? here && !taken.has(n) : true) { const own = !taken.has(n) && this.homeOf(n).where === 'content'; this.claims.set(q.it.el, { n, own }); if (own) taken.add(n) } })
    this.masters(); this.size()
    slides.forEach((s, i) => this.names.set(s.path, this.nameOf(s.path, pages[i] !== null && owner.get(pages[i]!) === i ? pages[i] : null, i)))
    const els = slides.map((s, i) => this.page(s.path, i, pages[i], pages[i] !== null && owner.get(pages[i]!) === i, all[i].l)), body = this.copies.get(this.o.odf.body)!, had = kids(body).filter((e) => e.nodeName === 'draw:page')
    if (had.length !== els.length || had.some((e, i) => e !== els[i])) { const end = kids(body).find((e) => /^(presentation:settings|table:named-expressions|table:database-ranges|table:dde-links)$/.test(e.nodeName)) ?? null, spot = this.d.createComment(''); body.insertBefore(spot, had[0] ?? end); for (const e of had) if (!els.includes(e)) e.remove(); spot.before(...els); spot.remove() }
    this.nameLists(els); this.finish(); return packOdf(this.zip)
  }
  /** LibreOffice gives a list that names no style its own small marks, whatever the master says. So lists on new masters name one. */
  private nameLists(pages: Element[]) {
    const made = new Map<string, string>(); for (const p of pages) { const m = get(p, 'draw:master-page-name'), l = this.newLists.get(m); if (!l) continue
      for (const e of kids(p)) if (get(e, 'presentation:class') === 'outline') for (const x of kids(kids(e).find((k) => k.nodeName === 'draw:text-box') ?? e)) if (this.nameless.has(x)) { let n = made.get(m); if (!n) { n = this.fresh('L'); const c = this.d.importNode(l, true) as Element; this.set(c, 'style:name', n); this.part('content', 'office:automatic-styles').append(c); made.set(m, n) } this.set(x, 'text:style-name', n) } }
  }
  private nameOf(path: string, page: number | null, i: number): string {
    const said = att(kid(this.deck.doc(path).documentElement, 'cSld'), 'name') ?? '', used = new Set(this.names.values()); if (page !== null && !said) return get(this.o.pages[page], 'draw:name')
    let n = said || `page${i + 1}`, k = 2; while (used.has(n) || (page === null && this.o.pages.some((p) => get(p, 'draw:name') === n))) n = said ? `${said} ${k++}` : `page${i + k++}`; return n
  }

  // ---- pages

  private homes = new Map<string, string>()
  /** The master page for a layout. One that PowerPoint brought is written anew. */
  private home(layout: string): string { const had = this.homes.get(layout); if (had) return had; const m = this.deck.under(layout)[0], n = this.mark(this.deck.doc(m).documentElement), v = n !== null ? get(this.o.masters[n], 'style:name') : this.newMaster(layout, m); this.homes.set(layout, v); return v }
  private page(path: string, i: number, m: number | null, own: boolean, now: Thing[]): Element {
    const orig = m !== null ? this.o.pages[m] : null, was = orig && this.was ? `ppt/slides/slide${m! + 1}.xml` : null, root = this.deck.doc(path).documentElement, old = was ? this.was!.doc(was).documentElement : null, layout = this.deck.under(path)[0], name = this.home(layout)
    let e: Element; if (own) { e = this.copies.get(orig!)!; if (path === was && this.still(path) && !this.tonedAt(path) && get(orig!, 'draw:master-page-name') === name && this.names.get(path) === get(orig!, 'draw:name')) { let changed = false; const look = (l: Thing[]) => { for (const q of l) { const c = this.claims.get(q.it.el); if (c && !c.own) changed = true; if (q.kids) look(q.kids) } }; look(now); if (!changed) return e } }
    else if (orig) { e = this.d.importNode(orig, true) as Element; const a = kids(orig), b = kids(e); a.forEach((k, j) => { if ((SHAPE.test(k.nodeName) && this.shown(k)) || k.nodeName === 'office:annotation') b[j].remove() }); this.unnamed(e) } else e = this.el('draw:page', { 'draw:style-name': null })
    const ctx: Page = { where: 'content', master: name, spots: new Map(), path }; this.set(e, 'draw:name', this.names.get(path) || null); if (get(e, 'draw:master-page-name') !== name) { this.set(e, 'draw:master-page-name', name); this.set(e, 'presentation:presentation-page-layout-name', null) }
    // The date, the footer and the number of the master are words of the page, not things on it.
    const flags: Attrs = {}, foot = (l: Item[], k: (typeof FOOT)[number]) => l.find((q) => q.el.getAttributeNS(VEIN, 'f') === k[0] || (this.mark(q.el) === null && q.ph?.type === k[2])), before = was ? this.was!.items(was) : [], skip = new Set<Element>()
    for (const f of FOOT) {
      const q = foot(now.map((x) => x.it), f), p = foot(before, f), said = (x: Item | undefined) => { const b = kid(x?.el ?? null, 'txBody'), fld = deep(b, 'fld').some((y) => /^datetime/.test(att(y, 'type') ?? '')); return [fld, kids(b).filter((y) => y.localName === 'p').map((y) => y.textContent).join(' ')] as const }
      const odd = q && f[2] !== 'sldNum' && deep(q.el, 'fld').some((y) => /^slidenum/.test(att(y, 'type') ?? '')) || (q && f[2] === 'sldNum' && !deep(q.el, 'fld').length); if (q && (odd || kid(props(q.el), 'xfrm') || deep(q.el, 'rPr').some((r) => kids(r).length || r.hasAttribute('sz')))) { if (!orig || p) flags[f[1]] = 'false'; continue } if (q) skip.add(q.el)
      if (!q) { if (p || !orig) flags[f[1]] = 'false'; continue } const [auto, text] = said(q), [auto0, text0] = said(p); if (p && auto === auto0 && (text === text0 || auto || f[2] === 'sldNum')) { if (!own) continue; continue }
      flags[f[1]] = 'true'; if (f[4]) this.set(e, `presentation:use-${f[4]}-name`, this.decl(f[4], text, f[2] === 'dt' && auto))
    }
    const list = now.filter((q) => !skip.has(q.it.el)); this.sync(e, list, ctx)
    // How the page itself looks.
    const a = this.pageLook(root, this.deck, path), b = old ? this.pageLook(old, this.was!, was!) : {}, v: Attrs = { ...flags }; let back: Props | null = null; for (const [k, x] of Object.entries(a.v)) if ((b as ReturnType<Out['pageLook']>).v?.[k] !== x) v[k] = x
    if (!old || JSON.stringify((b as ReturnType<Out['pageLook']>).back) !== JSON.stringify(a.back)) { back = a.back ?? { 'draw:fill': 'none' }; if (old || a.back) { Object.assign(v, this.settle(back)); v['presentation:background-visible'] = 'true'; if (a.back) v['draw:background-size'] = 'border' } }
    if (!orig) for (const k of Object.keys(v)) if (v[k] === null) delete v[k]; if (!orig) { v['presentation:background-visible'] = 'true'; v['presentation:background-objects-visible'] ??= 'true' }
    if (Object.keys(v).length) this.set(e, 'draw:style-name', this.other('content', 'drawing-page', get(e, 'draw:style-name'), { 'drawing-page': v }, 'dp'))
    this.notes(e, path, was, ctx); this.timing(e, root, old, ctx, a.v['smil:type'] !== (b as ReturnType<Out['pageLook']>).v?.['smil:type'] || a.v['smil:subtype'] !== (b as ReturnType<Out['pageLook']>).v?.['smil:subtype'], own, orig); return e
  }
  private pageLook(root: Element, deck: Deck, path: string): { v: Attrs; back: Props | null } {
    const bg = kid(kid(root, 'cSld'), 'bg'), v: Attrs = { 'presentation:visibility': root.getAttribute('show') === '0' ? 'hidden' : 'visible', 'presentation:background-objects-visible': String(root.getAttribute('showMasterSp') !== '0'), ...changeOut(root) }
    return { v, back: bg ? this.backFill(bg, deck, path) : null }
  }
  private backFill(bg: Element, deck: Deck, path: string): Props { const t = deck.tones(path), ref = kid(bg, 'bgRef'), i = +(att(ref, 'idx') ?? 0), at = ref && i > 1000 ? deck.theme(path) ?? path : path; return fillOut(ref ? (i > 1000 ? t.theme.backs[i - 1001] : t.theme.fills[i - 1]) ?? null : fillIn(kid(bg, 'bgPr')), ref ? { ...t, own: kids(ref)[0] ?? null } : t, this.media(deck, at)) }
  private decl(kind: string, text: string, auto: boolean): string {
    const body = this.copies.get(this.o.odf.body)!, all = kids(body).filter((e) => e.nodeName === `presentation:${kind}-decl`), is = (e: Element) => e.textContent === text && (kind !== 'date-time' || (get(e, 'presentation:source') === 'current-date') === auto), had = all.find(is); if (had) return get(had, 'presentation:name')
    const stem = { footer: 'ftr', 'date-time': 'dtd' }[kind] ?? 'hdr'; let i = 1; while (all.some((e) => get(e, 'presentation:name') === stem + i)) i++; const e = this.el(`presentation:${kind}-decl`, { 'presentation:name': stem + i, ...(kind === 'date-time' ? { 'presentation:source': auto ? 'current-date' : 'fixed' } : {}) }, text); if (auto) { let n = ''; const st = kids(this.part('content', 'office:automatic-styles')).find((x) => x.nodeName === 'number:date-style'); n = get(st, 'style:name'); if (n) this.set(e, 'style:data-style-name', n) }
    const at = all.at(-1); if (at) at.after(e); else body.insertBefore(e, kids(body).find((x) => x.nodeName === 'draw:page') ?? null); return stem + i
  }
  private shown(k: Element): boolean { return this.index.has(k) || (k.nodeName === 'draw:a' && kids(k).some((x) => this.index.has(x))) }
  private unnamed(e: Element) { for (const x of [e, ...e.getElementsByTagName('*')]) for (const k of ['xml:id', 'draw:id', 'text:id']) x.removeAttribute(k) }

  /** Puts the things of a page or a group into the order they have now. What the editor never saw stays behind what it stood behind. */
  private sync(box: Element, now: Thing[], ctx: Page) {
    const top = (e: Element) => (e.parentElement?.nodeName === 'draw:a' && e.parentElement.parentElement ? e.parentElement : e), had = kids(box).filter((k) => SHAPE.test(k.nodeName)), els = now.map((q) => this.thing(q, ctx)).filter((e): e is Element => !!e).map(top)
    const olds = new Map<Element, boolean>(); for (const [a, b] of this.copies) if (had.includes(b)) olds.set(b, this.shown(a)); const next: Element[] = []; let mine = els; const stay = had.filter((k) => !els.includes(k) && !olds.get(k)), put = new Map<Element | null, Element[]>(); for (const k of stay) { let p: Element | null = null; for (let i = had.indexOf(k) - 1; i >= 0; i--) if (els.includes(had[i])) { p = had[i]; break } put.set(p, [...(put.get(p) ?? []), k]) }
    next.push(...(put.get(null) ?? [])); mine = [...new Set(els)]; for (const e of mine) next.push(e, ...(put.get(e) ?? []))
    const is = kids(box).filter((k) => SHAPE.test(k.nodeName)); if (is.length === next.length && is.every((e, i) => e === next[i])) return
    for (const e of had) if (!next.includes(e) && e.parentElement === box) e.remove(); const end = kids(box).find((k) => /^(anim:|presentation:notes|office:annotation)/.test(k.nodeName)) ?? null, spot = this.d.createComment(''), lead = kids(box).filter((k) => SHAPE.test(k.nodeName))[0]; if (lead) lead.before(spot); else box.insertBefore(spot, end)
    spot.before(...next); spot.remove(); for (const e of next) this.set(e, 'draw:z-index', null)
  }

  // ---- things

  private thing(q: Thing, ctx: Page): Element | null {
    const c = this.claims.get(q.it.el), at = c ? this.homeOf(c.n) : null, w = c && at!.where === ctx.where ? this.before(c.n) : null; let e: Element | null
    if (c && w) { const orig = this.o.things[c.n]; e = this.change(q, w, c.own ? this.copies.get(orig)! : this.twin(orig), orig, ctx) } else e = this.make(q, ctx)
    if (e) ctx.spots.set(q.it.id, e); return e
  }
  private sign(q: Thing): string { const el = q.it.el, s = this.flat(el, q.deck, q.path, (c) => { for (const x of q.it.kind === 'group' ? things(c) : []) x.remove(); kid(kid(c, 'spPr') ?? kid(c, 'grpSpPr') ?? c, 'xfrm')?.remove(); for (const n of deep(kids(c)[0], 'cNvPr')) n.removeAttribute('id') }), part = q.it.kind === 'chart' ? chartPath(q.deck, q.path, q.it) : null; return s + (part ? q.deck.pack.text(part) : '') }
  private media(deck: Deck, path: string) { return (id: string) => { const r = deck.part(path)?.rels.get(id); if (!r || r.outside) return null; const b = deck.bytes(r.target), n = b && sizeOf(b); return { path: r.target, w: n?.w ?? 0, h: n?.h ?? 0 } } }
  fileOf(part: string): Uint8Array | null { return this.deck.bytes(part) ?? this.was?.bytes(part) ?? null }
  /** Everything about how a thing is painted. */
  private paint(q: Thing): Props {
    const { it, deck, path } = q, t = deck.tones(path), pic = it.kind === 'picture', bare = it.kind === 'line' || formOf(it, 100, 100).open, [f, ft] = pic ? [fillIn(props(it.el)), t] as [Element | null, Tones] : bare ? [null, t] as [null, Tones] : fillFor(it, t, q.group), [lo, lb, lt] = lineFor(it, t), fx = first(it, (e) => kid(props(e), 'effectLst')), fr = styled(it, 'effectRef'), from = it.from ?? path
    return { ...fillOut(f, ft, this.media(deck, from)), ...lineOut(lo, lb, lt), ...(fx ? effectOut(fx, t) : effectOut(+(fr?.idx ?? 0) > 0 ? kid(t.theme.effects[+fr!.idx - 1], 'effectLst') : null, { ...t, own: fr?.own })), ...(kid(it.el, 'txBody') ? this.bodyLook(q) : {}) }
  }
  /** Words that do not wrap stand around the middle or the right edge as their lines do. */
  private bodyLook(q: Thing): Props { const b = bodyOf(q.it), o = bodyOut(b); if (b.wrap || b.mid) return o; const t = this.text(q), p = kids(t?.body).find((k) => k.localName === 'p' && k.textContent), a = t && p ? paraOf(kid(p, 'pPr'), t.src).align : ''; if (/^(ctr|center|r|right)$/.test(a)) o['draw:textarea-horizontal-align'] = /^c/.test(a) ? 'center' : 'right'; return o }
  private ties(q: Thing): string { const c = deep(kids(q.it.el)[0], 'cNvCxnSpPr')[0]; return c ? ['stCxn', 'endCxn'].map((k) => `${att(kid(c, k), 'id') ?? ''}.${att(kid(c, k), 'idx') ?? ''}`).join() : '' }
  private restyle(e: Element, edits: Edits, where: Where, parent?: string) { const k = e.hasAttribute('presentation:style-name') ? 'presentation' : 'draw'; this.set(e, `${k}:style-name`, this.other(where, k === 'draw' ? 'graphic' : 'presentation', get(e, `${k}:style-name`), edits, k === 'draw' ? 'gr' : 'pr', parent)) }

  private change(q: Thing, w: Thing, e0: Element, orig: Element, ctx: Page): Element {
    let e = e0; const { it } = q, moved = !near(q.box, w.box), turned = it.kind === 'picture' && (q.box.fx !== w.box.fx || q.box.fy !== w.box.fy), toned = this.tonedAt(q.path)
    if (it.kind === 'group' && w.it.kind === 'group') { this.sync(e, q.kids!, ctx); return this.about(q, w, e) }
    if (it.kind !== w.it.kind || it.kind === 'group') return this.make(q, ctx) ?? e
    const same = !toned && !turned && this.sign(q) === this.sign(w), home = this.homeOf(this.index.get(orig)!), rehomed = !!it.ph && !!w.it.ph && ctx.where === 'content' && get(this.o.pages[+/\d+(?=\.xml)/.exec(home.path)![0] - 1] ?? null, 'draw:master-page-name') !== ctx.master; if (same && !moved && !rehomed) return e
    const family = e.hasAttribute('presentation:style-name'); let parent: string | undefined; if (rehomed && family) { const up = this.o.odf.under('presentation', get(e, 'presentation:style-name'), ctx.where), i = up.lastIndexOf('-'); if (i > 0) parent = ctx.master + up.slice(i) }
    // A picture that is missing is shown as a box. Once somebody works on the box it is one.
    if (!same && it.kind === 'shape' && isFrame(e) && !kids(e).some((k) => k.nodeName === 'draw:text-box') && kids(e).some((k) => /^draw:(image|object|object-ole|plugin|applet|floating-frame)$/.test(k.nodeName))) return this.make(q, ctx) ?? e
    if (!same || rehomed) {
      if (it.kind === 'table') this.table(q, w, e, orig, ctx); else if (it.kind === 'chart') this.chart(q, w, e)
      else {
        const geo = (x: Thing) => { const g = geomOf(x.it); return g ? canon(g) : '' }; if (geo(q) !== geo(w)) e = this.reshape(q, e, ctx)
        let v = diff(this.paint(q), this.paint(w)); if (isFrame(orig) && !isFrame(e)) { const fam = e.hasAttribute('presentation:style-name') ? 'presentation' : 'draw', said = this.ways.line(fam === 'draw' ? 'graphic' : fam, get(e, `${fam}:style-name`), ctx.where, 'graphic', false), is = this.paint(q); for (const k of ['draw:fill', 'draw:stroke']) if (said[k] === undefined && is[k]) v = { ...v, [k]: is[k] } } // a shape is blue where nobody says otherwise, a frame is not
        if (v && it.kind === 'picture') for (const k of Object.keys(v)) if (/padding|textarea|wrap|column|grow|fit|@vert/.test(k)) delete v[k]
        const edits: Edits = {}; if (v) edits.graphic = this.settleAll(v, this.paint(q)); if (it.kind === 'picture') { const p = this.pictured(q), b = this.pictured(w), d = diff(p.v, b.v); if (d) edits.graphic = { ...edits.graphic, ...d }; if (p.of !== b.of) this.image(e, q) }
        if (edits.graphic || parent) this.restyle(e, edits, ctx.where, parent); if (v?.['@vert'] !== undefined) for (const g of kids(e)) if (g.nodeName === 'draw:enhanced-geometry') this.set(g, 'draw:text-rotate-angle', null)
        const now = this.text(q), old = this.text(w); if (now) { let b = isFrame(e) ? kids(e).find((k) => k.nodeName === 'draw:text-box') ?? null : e; if (!b) { b = this.el('draw:text-box'); e.append(b) } const src = isFrame(orig) ? kids(orig).find((k) => k.nodeName === 'draw:text-box') ?? null : orig, sn = get(orig, 'presentation:style-name') || get(orig, 'draw:style-name'), fam = orig.hasAttribute('presentation:style-name') ? 'presentation' : 'graphic', outline = it.ph?.type === 'body' && this.o.odf.chain(fam, sn, ctx.where).some((s) => /-outline1$/.test(s.name))
          this.words(b, get(orig, 'presentation:placeholder') === 'true' ? null : src, now, get(orig, 'presentation:placeholder') === 'true' ? null : old, { where: ctx.where, outline, named: ctx.where === 'content' && !this.newLists.has(ctx.master), list: (outline && ctx.where === 'content' && get(orig, 'presentation:placeholder') === 'true' ? this.ways.listOf('presentation', `${ctx.master}-outline1`, 'styles') : undefined) ?? this.ways.listOf(fam, sn, ctx.where), toned, ...(get(orig, 'presentation:placeholder') === 'true' && !toned ? { under: this.under(q) } : {}) }); this.vacant(e, now.body) }
        if (this.ties(q) !== this.ties(w)) this.tie(q, e, ctx)
      }
    }
    if (moved || (!same && LINES.test(e.nodeName) && canon(geomOf(it) ?? it.el) !== canon(geomOf(w.it) ?? w.it.el))) this.seat(e, q.box, q.it); return this.about(q, w, e)
  }
  /** What changed, and with a new fill all that belongs to it. */
  private settleAll(v: Props, all: Props): Attrs { if (Object.keys(v).some((k) => FILLING.includes(k) || /^@(grad|image|hatch)$/.test(k))) for (const k of [...FILLING, '@grad', '@image', '@hatch']) if (all[k] !== undefined) v[k] = all[k]; if (v['draw:stroke'] && v['draw:stroke'] !== 'none') for (const [k, x] of Object.entries(all)) if (/stroke|@(dash|start|end)/.test(k)) v[k] = x; if (v['draw:stroke'] === 'none') delete v['@dash']; return this.settle(v) }
  /** An empty placeholder says so, and no longer once there are words in it. */
  private vacant(e: Element, body: Element) { if (!e.hasAttribute('presentation:class')) return; if (body.textContent || kids(body).filter((k) => k.localName === 'p').length > 1) this.set(e, 'presentation:placeholder', null); else if (/^(title|subtitle|outline)$/.test(get(e, 'presentation:class'))) this.set(e, 'presentation:placeholder', 'true') }
  private text(q: Thing): Text | null { const body = kid(q.it.el, 'txBody'); return body ? { body, src: sourceOf(q.deck, q.path, q.it, 1, 0), deck: q.deck, path: q.it.from ?? q.path } : null }

  /** Its name, what it says to those who cannot see it, and what a click does. */
  private about(q: Thing, w: Thing | null, e: Element): Element {
    const nv = (x: Thing | null) => (x ? deep(kids(x.it.el)[0], 'cNvPr')[0] : null), a = nv(q), b = nv(w), ch = (k: string) => (att(a, k) ?? '') !== (b ? att(b, k) ?? '' : '')
    if (ch('name')) this.set(e, 'draw:name', att(a, 'name') || null); for (const [k, n] of [['descr', 'svg:desc'], ['title', 'svg:title']]) if (ch(k)) { kids(e).filter((x) => x.nodeName === n).forEach((x) => x.remove()); const t = att(a, k); if (t) { const x = this.el(n, {}, t), first1 = kids(e).find((y) => y.nodeName === 'svg:title'); if (n === 'svg:desc' && first1) first1.after(x); else if (isFrame(e)) { const last = kids(e).filter((y) => /^draw:(text-box|image|object|object-ole|plugin|applet|floating-frame)$|^table:table$/.test(y.nodeName)).at(-1); if (last) last.after(x); else e.prepend(x) } else e.prepend(x) } }
    if (ch('hidden')) { const h = /^(1|true)$/.test(att(a, 'hidden') ?? ''); this.set(e, 'draw:display', h ? 'none' : null); this.set(e, 'drawooo:display', null) }
    const click = (x: Element | null, t: Thing | null) => { const h = kids(x).find((k) => k.localName === 'hlinkClick'); return h && !/media$/.test(att(h, 'action') ?? '') ? `${/jump=(\w+)/.exec(att(h, 'action') ?? '')?.[1] ?? ''}|${/jump=/.test(att(h, 'action') ?? '') ? '' : this.linkOf(h, t!.deck, t!.path)}` : '' }, c = click(a, q); if (c === click(b, w)) return e
    const [jump, href] = c.split('|'), up = e.parentElement?.nodeName === 'draw:a' ? e.parentElement : null; if (up) { if (href) { this.set(up, 'xlink:href', href); return e } up.replaceWith(e) }
    let l = kids(e).find((x) => x.nodeName === 'office:event-listeners'); kids(l).filter((x) => get(x, 'script:event-name') === 'dom:click').forEach((x) => x.remove()); if (!c) { if (l && !kids(l).length) l.remove(); return e }
    if (!l) { l = this.el('office:event-listeners'); const at = isFrame(e) ? kids(e).filter((x) => /^draw:(text-box|image|object|object-ole|plugin)$|^table:table$/.test(x.nodeName)).at(-1) : kids(e).filter((x) => HEAD.test(x.nodeName)).at(-1); if (at) at.after(l); else e.prepend(l) }
    l.append(this.el('presentation:event-listener', { 'script:event-name': 'dom:click', 'presentation:action': jump ? EVENTS[jump] ?? 'next-page' : 'show', ...(href && !jump ? { 'xlink:href': href, 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onRequest' } : {}) })); return e
  }
  protected linkOf(h: Element, deck: Deck, path: string): string { const r = deck.part(path)?.rels.get(att(h, 'id') ?? ''); if (!r) return ''; return r.outside ? r.target : r.type === 'slide' ? '#' + ((deck === this.deck ? this.names.get(r.target) : get(this.o.pages[+(/(\d+)\.xml$/.exec(r.target)?.[1] ?? 0) - 1] ?? null, 'draw:name')) || `page${/(\d+)\.xml$/.exec(r.target)?.[1] ?? 1}`) : '' }
  private tie(q: Thing, e: Element, ctx: Page) { const c = deep(kids(q.it.el)[0], 'cNvCxnSpPr')[0]; this.later.push(() => { for (const [k, n] of [['stCxn', 'start'], ['endCxn', 'end']]) { const x = kid(c, k), to = x && ctx.spots.get(att(x, 'id') ?? ''), i = +(att(x, 'idx') ?? 0); this.set(e, `draw:${n}-shape`, to ? this.idOf(to) : null); this.set(e, `draw:${n}-glue-point`, to ? [0, 3, 2, 1][i] ?? i + 4 : null) } }) }
  private later: (() => void)[] = []; private ids = 0
  private idOf(e: Element): string { let n = get(e, 'xml:id') || get(e, 'draw:id'); if (!n) { do n = 'vein' + ++this.ids; while (this.o.odf.zip.text('content.xml').includes(`id="${n}"`)); this.set(e, 'xml:id', n); if (/^draw:/.test(e.nodeName)) this.set(e, 'draw:id', n); else this.set(e, 'text:id', n) } return n }

  /** Puts a thing where it is now. `was`: where it stood, to turn what is turned already. */
  private seat(e: Element, b: Box, it: Item | null = null) {
    const prst = att(it && geomOf(it), 'prst') ?? 'line', form = it && LINES.test(e.nodeName) ? formOf(it, b.w, b.h) : { lines: [{ d: `M0 0L${b.w} ${b.h}` }] }
    // A frame has no mirror. Words upside down are words turned by half.
    if (isFrame(e) && b.fy && kids(e).some((k) => k.nodeName === 'draw:text-box')) b = { ...b, rot: (b.rot + 180) % 360, fx: false, fy: false }
    if (LINES.test(e.nodeName)) {
      const d = trace(form.lines[0]?.d ?? '', b, MM), n = d.match(/-?\d+/g)?.map(Number) ?? [], at = (v: number) => p3((v / MM)), bent = e.nodeName === 'draw:connector' && /^(bent|curved)/.test(prst); if (n.length < 4) return
      this.put(e, { 'svg:x1': at(n[0]), 'svg:y1': at(n[1]), 'svg:x2': at(n.at(-2)!), 'svg:y2': at(n.at(-1)!), 'draw:transform': null, 'draw:line-skew': null }); if (e.nodeName !== 'draw:connector') return
      if (/^(line|straightConnector1)$/.test(prst)) this.set(e, 'draw:type', 'line'); const X = n.filter((_, i) => !(i % 2)), Y = n.filter((_, i) => i % 2); this.put(e, { 'svg:d': bent || n.length > 4 ? d : null, 'svg:viewBox': bent || n.length > 4 ? `0 0 ${Math.max(...X) - Math.min(...X) + 1} ${Math.max(...Y) - Math.min(...Y) + 1}` : null }); return
    }
    for (const k of ['svg:cx', 'svg:cy', 'svg:r', 'svg:rx', 'svg:ry', 'style:rel-width', 'style:rel-height']) this.set(e, k, null)
    this.put(e, { 'svg:width': p3(b.w), 'svg:height': p3(b.h) }); const tb = kids(e).find((k) => k.nodeName === 'draw:text-box'); if (tb?.hasAttribute('fo:min-height')) this.set(tb, 'fo:min-height', p3(b.h)); if (tb?.hasAttribute('fo:min-width')) this.set(tb, 'fo:min-width', p3(b.w)); if (e.hasAttribute('presentation:class')) this.set(e, 'presentation:user-transformed', 'true')
    if (b.rot) { const t = (-b.rot * Math.PI) / 180, cx = b.x + b.w / 2, cy = b.y + b.h / 2, mx = cx - (b.w / 2) * Math.cos(t) - (b.h / 2) * Math.sin(t), my = cy + (b.w / 2) * Math.sin(t) - (b.h / 2) * Math.cos(t); this.put(e, { 'svg:x': null, 'svg:y': null, 'draw:transform': `rotate (${+t.toFixed(8)}) translate (${p3(mx)} ${p3(my)})` }) } else this.put(e, { 'draw:transform': null, 'svg:x': p3(b.x), 'svg:y': p3(b.y) })
    const g = kids(e).find((k) => k.nodeName === 'draw:enhanced-geometry'); if (g) { this.set(g, 'draw:mirror-horizontal', b.fx ? 'true' : null); this.set(g, 'draw:mirror-vertical', b.fy ? 'true' : null) }
  }

  // ---- shapes

  private geometry(q: Thing): Element {
    const g = geomOf(q.it), prst = g?.localName === 'custGeom' ? '' : att(g, 'prst') ?? 'rect', { w, h } = q.box, W = Math.max(w, 0.1), H = Math.max(h, 0.1), form = formOf(q.it, W, H), r = (n: number) => Math.round(n * MM), own = adjOf(g), mods = prst && known(prst) ? Object.entries(defaults(prst)).map(([k, v]) => own[k] ?? v) : []
    const path = form.lines.map((l) => `${pathOut(l.d, MM)}${l.fill === 'none' ? ' F' : ''}${l.bare ? ' S' : ''} N`).join(' ')
    return this.el('draw:enhanced-geometry', { 'svg:viewBox': `0 0 ${Math.max(1, r(W))} ${Math.max(1, r(H))}`, 'draw:text-areas': form.text.map(r).join(' '), 'draw:type': prst === 'rect' ? 'rectangle' : prst === 'ellipse' ? 'ellipse' : prst && known(prst) ? 'ooxml-' + prst : 'non-primitive', ...(mods.length ? { 'draw:modifiers': mods.join(' ') } : {}), 'draw:enhanced-path': path, 'draw:mirror-horizontal': q.box.fx ? 'true' : null, 'draw:mirror-vertical': q.box.fy ? 'true' : null })
  }
  /** The same thing in another shape. */
  private reshape(q: Thing, e: Element, ctx: Page): Element {
    const prst = att(geomOf(q.it), 'prst') ?? ''; if (q.it.kind === 'picture') return e; if (LINE.test(prst)) { const n = this.lineEl(prst); for (const a of [...e.attributes]) if (!/^(svg:(d|viewBox)|draw:(type|line-skew))$/.test(a.name)) n.setAttributeNS(a.namespaceURI, a.name, a.value); n.append(...kids(e).filter((k) => k.nodeName !== 'draw:enhanced-geometry')); e.replaceWith(n); this.seat(n, q.box, q.it); return n }
    const g = this.geometry(q), had = kids(e).find((k) => k.nodeName === 'draw:enhanced-geometry'); if (e.nodeName === 'draw:custom-shape') { if (had) { for (const a of [...had.attributes]) if (!g.hasAttribute(a.name) && /^draw:(text-rotate-angle|extrusion|text-path)/.test(a.name)) g.setAttributeNS(a.namespaceURI, a.name, a.value); had.replaceWith(g) } else e.append(g); return e }
    const n = this.el('draw:custom-shape'); for (const a of [...e.attributes]) if (!/^(svg:(d|viewBox|cx|cy|r|rx|ry|x1|x2|y1|y2)|draw:(points|corner-radius|kind|start-angle|end-angle|corners|concave|sharpness|caption.*|type)|presentation:(class|placeholder|user-transformed))$/.test(a.name)) n.setAttributeNS(a.namespaceURI, a.name, a.value); n.append(...kids(e).flatMap((k) => (k.nodeName === 'draw:text-box' ? kids(k) : [k])), g); e.replaceWith(n); this.seat(n, q.box, q.it); return n
  }
  private lineEl(prst: string): Element { return prst === 'line' ? this.el('draw:line') : this.el('draw:connector', { 'draw:type': /^straight/.test(prst) ? 'line' : /^curved/.test(prst) ? 'curve' : null }) }

  /** What the styles new words will stand on say of them. */
  private under(q: Thing): How['under'] { const { it, deck, path } = q, lay1 = deck.under(path)[0], cls = it.ph && PHCLASS[it.ph.type], words = it.ph?.type === 'obj' ? 'outline' : cls; if (!it.ph || !/^(title|subtitle|outline)$/.test(words ?? '')) { const s = sourceOf(deck, path, it, 1, 0); return () => level(s, 0) } const s = this.levelsOf(lay1 ?? path, words as 'title'); return (n) => (s ? level(s, words === 'outline' ? n : 0) : null) }
  private levels = new Map<string, Source | null>()
  /** How a layout wants its title or its text. */
  private levelsOf(layout: string, cls: 'title' | 'subtitle' | 'outline'): Source | null { const key = layout + '|' + cls, had = this.levels.get(key); if (had !== undefined) return had; const it = this.model(layout, cls), v = it ? sourceOf(this.deck, it.path, it.it, 1, 0) : null; this.levels.set(key, v); return v }
  private model(layout: string, cls: string): { it: Item; path: string } | null { const like = { title: /^(title|ctrTitle)$/, subtitle: /^subTitle$/, outline: /^(body|obj)$/ }[cls] ?? /^$/; for (const p of [layout, ...this.deck.under(layout)]) { const it = this.deck.items(p).find((i) => i.ph && like.test(i.ph.type)); if (it) return { it, path: p } } return null }

  private make(q: Thing, ctx: Page): Element | null {
    const { it } = q, prst = att(geomOf(it), 'prst') ?? '', layer = ctx.where === 'styles' ? 'backgroundobjects' : 'layout'
    if (it.kind === 'group') { const g = this.el('draw:g', { 'draw:style-name': this.other(ctx.where, 'graphic', '', { graphic: {} }, 'gr', 'standard') }); this.sync(g, q.kids!, ctx); return kids(g).length ? this.about(q, null, g) : null }
    if (it.kind === 'table') { const f = this.el('draw:frame', { 'draw:style-name': this.other(ctx.where, 'graphic', '', { graphic: {} }, 'gr', 'standard'), 'draw:layer': layer }); this.seat(f, q.box, q.it); f.append(this.el('table:table')); this.table(q, null, f, null, ctx); return this.about(q, null, f) }
    if (it.kind === 'chart') { const f = this.el('draw:frame', { 'draw:style-name': this.other(ctx.where, 'graphic', '', { graphic: { 'draw:stroke': 'none', 'draw:fill': 'none' } }, 'gr', 'standard'), 'draw:layer': layer }); this.seat(f, q.box, q.it); return this.chart(q, null, f) ? this.about(q, null, f) : null }
    if (it.kind === 'art') { const own = artOf(q.deck, q.path, it, q.box.w, q.box.h); if (!own.length) { this.lost.add('diagrams without a drawing'); return null } this.lost.add('the structure of diagrams (they become shapes)'); const g = this.el('draw:g', { 'draw:style-name': this.other(ctx.where, 'graphic', '', { graphic: {} }, 'gr', 'standard') }), hull = { x: 0, y: 0, w: q.box.w, h: q.box.h }; for (const k of own) { const e = this.make({ it: k.it, deck: q.deck, path: q.path, box: within(q.box, hull, k.it.box), group: null }, ctx); if (e) g.append(e) } return this.about(q, null, g) }
    if (it.kind === 'other') { const p = pictured(q.deck, q.path, it, q.box.w, q.box.h); if (!p) { this.lost.add('embedded objects'); return null } this.lost.add('embedded objects (their pictures stay)'); return this.make({ ...q, it: { ...p, id: it.id } }, ctx) }
    let e: Element; const paint = this.paint(q), look: Props = {}
    if (it.kind === 'picture') { e = this.el('draw:frame', { 'draw:layer': layer }); this.image(e, q); const p = this.pictured(q).v; for (const [k, v] of Object.entries(p)) if (v !== pictureOut(null, null, null, false, false)[k]) look[k] = v }
    else if (it.kind === 'line' || LINE.test(prst)) { e = this.lineEl(prst || 'line'); this.set(e, 'draw:layer', layer); this.tie(q, e, ctx) }
    else e = this.el((it.ph || /^(1|true)$/.test(att(deep(kids(it.el)[0], 'cNvSpPr')[0], 'txBox') ?? '')) && /^(rect)?$/.test(prst) && geomOf(it)?.localName !== 'custGeom' ? 'draw:frame' : 'draw:custom-shape', { 'draw:layer': layer })
    // LibreOffice stretches a star until its words fit, as soon as the file is opened.
    if (e.nodeName === 'draw:custom-shape' && !/^(rect)?$/.test(prst) && paint['draw:auto-grow-height']) paint['draw:auto-grow-height'] = 'false'
    // Only what is not the plain way is said.
    const text = this.text(q), dull: Props = { ...effectOut(null, q.deck.tones(q.path)), ...bodyOut({ l: 0, t: 0, r: 0, b: 0, anchor: 't', mid: false, wrap: true, vert: '', fit: '', cols: 1, gap: 0 }), 'draw:opacity': '100%', 'svg:stroke-opacity': '100%', '@dash': '', '@start': '', '@end': '' }, cls = it.ph ? PHCLASS[it.ph.type] : '', words = text && (cls === 'object' && text.body.textContent ? 'outline' : cls), held = /^(title|subtitle|outline)$/.test(words || '') && ctx.where === 'content' && isFrame(e)
    const own = held ? { ...(fillIn(props(it.el)) || kid(it.el, 'style') ? {} : { f: 1 }), ...(kid(props(it.el), 'ln') || kid(it.el, 'style') ? {} : { l: 1 }) } as Record<string, number> : {}, like = held && this.newLists.has(ctx.master) ? this.model(q.deck.under(q.path)[0] ?? q.path, words as string) : null, base = like ? this.paint({ it: like.it, deck: q.deck, path: like.path, box: like.it.box, group: null }) : null
    // The master may paint its own frame as its styles do not say. Then the slide says it.
    if (held && !base) { const up = this.ways.line('presentation', `${ctx.master}-${words === 'outline' ? 'outline1' : words}`, 'styles', 'graphic'), as = (k: string, or: string) => (up[k] ?? or) === (paint[k] ?? or); if (!as('draw:fill', 'none') || (paint['draw:fill'] === 'solid' && !as('draw:fill-color', ''))) delete own.f; if (!as('draw:stroke', 'none')) delete own.l }
    for (const [k, v] of Object.entries(paint)) { if (base) { if (base[k] !== v) look[k] = v; continue } if (dull[k] === v && !held && !/padding|textarea-v|auto-grow|wrap/.test(k)) continue; if (own.f && (FILLING.includes(k) || /^@(grad|image|hatch)/.test(k))) continue; if (own.l && /stroke|^@(dash|start|end)/.test(k)) continue; look[k] = v }
    if (it.kind === 'picture' || LINES.test(e.nodeName)) for (const k of Object.keys(look)) if (k in bodyOut(bodyOf(it))) delete look[k]
    const edits: Edits = { graphic: this.settle(look) }; for (const [k, v] of Object.entries(edits.graphic!)) if (v === null) delete edits.graphic![k]
    if (held) { this.set(e, 'presentation:style-name', this.other(ctx.where, 'presentation', '', edits, 'pr', `${ctx.master}-${words === 'outline' ? 'outline1' : words}`)); this.set(e, 'presentation:class', words) }
    else {
      if (text && it.kind !== 'picture') { const s = text.src, p = level(s, 0); edits.text = runAll(p.run); edits.paragraph = { ...paraOut(p, null), 'fo:margin-left': p3(p.left), 'fo:text-indent': p3(p.first) }; delete edits.paragraph['@tabs'] }
      this.set(e, 'draw:style-name', this.other(ctx.where, 'graphic', '', edits, 'gr', 'standard')); if (cls && ctx.where === 'content' && isFrame(e) && it.kind === 'shape') this.set(e, 'presentation:class', cls)
    }
    if (e.nodeName === 'draw:custom-shape') e.append(this.geometry(q)); if (text && isFrame(e) && it.kind !== 'picture') e.append(this.el('draw:text-box')); this.seat(e, q.box, q.it); if (it.given) this.set(e, 'presentation:user-transformed', null)
    if (text && it.kind !== 'picture' && !(LINES.test(e.nodeName) && !text.body.textContent)) { let b = e; if (isFrame(e)) b = kids(e).find((k) => k.nodeName === 'draw:text-box')!; if (cls && isFrame(e) && !text.body.textContent && kids(text.body).filter((k) => k.localName === 'p').length < 2 && ctx.where === 'content') this.set(e, 'presentation:placeholder', 'true'); else this.words(b, null, text, null, { where: ctx.where, outline: words === 'outline' && held, named: ctx.where === 'content' && !this.newLists.has(ctx.master), under: this.under(q), toned: false, list: held && words === 'outline' ? this.ways.listOf('presentation', `${ctx.master}-outline1`, 'styles') ?? this.newLists.get(ctx.master) : undefined }) }
    return this.about(q, null, e)
  }
  private newLists = new Map<string, Element>()

  // ---- pictures and films

  private pictured(q: Thing): { v: Props; of: string } {
    const f = kid(q.it.el, 'blipFill'), b = kid(f, 'blip'), m = this.media(q.deck, q.it.from ?? q.path)(att(b, 'embed') ?? ''), film = deep(kids(q.it.el)[0], 'media')[0] ?? deep(kids(q.it.el)[0], 'videoFile')[0] ?? deep(kids(q.it.el)[0], 'audioFile')[0], r = q.deck.part(q.path)?.rels, to = (e: Element | undefined, k: string) => (e ? r?.get(att(e, k) ?? '')?.target ?? '' : '')
    return { v: pictureOut(b, kid(f, 'srcRect'), m, q.box.fx, q.box.fy), of: `${(m && dyed(m.path, duoIn(b, q.deck.tones(q.it.from ?? q.path)))) ?? r?.get(att(b, 'link') ?? '')?.target ?? q.it.part ?? q.it.pic ?? ''}|${to(film, 'embed') || to(film, 'link')}` }
  }
  private image(e: Element, q: Thing) {
    const [pic, film] = this.pictured(q).of.split('|')
    const outside = /^(https?|file):/; kids(e).filter((k) => /^draw:(image|plugin)$/.test(k.nodeName)).forEach((k) => k.remove()); const head = kids(e)[0] ?? null, link = (h: string) => ({ 'xlink:href': h, 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad' })
    if (film) { const ext = film.split('.').pop()!.toLowerCase(), sound = /^(mp3|wav|m4a|ogg|oga|flac|wma|aac)$/.test(ext); e.insertBefore(this.el('draw:plugin', { ...link(outside.test(film) ? film : this.picture(film)), 'draw:mime-type': 'application/vnd.sun.star.media' }, this.el('draw:param', { 'draw:name': 'Loop', 'draw:value': 'false' }), this.el('draw:param', { 'draw:name': 'Mute', 'draw:value': 'false' }), this.el('draw:param', { 'draw:name': 'VolumeDB', 'draw:value': '0' }), this.el('draw:param', { 'draw:name': 'Zoom', 'draw:value': 'fit' })), head); void sound }
    if (pic && !/^blob:/.test(pic)) { const part = this.svgOf(q) ?? pic; e.insertBefore(this.el('draw:image', link(outside.test(part) ? part : this.picture(part)), this.el('text:p')), head); if (part !== pic) e.insertBefore(this.el('draw:image', link(this.picture(pic)), this.el('text:p')), head) } else if (/^blob:/.test(pic)) this.lost.add('pictures of old embedded objects')
  }
  /** Word and PowerPoint keep a drawing next to the picture of it. */
  private svgOf(q: Thing): string | null { const s = deep(kid(q.it.el, 'blipFill'), 'svgBlip')[0]; return s ? this.rel(att(s, 'embed') ?? '', q) : null }
  private twin(orig: Element): Element {
    const wrap = orig.parentElement?.nodeName === 'draw:a' && kids(orig.parentElement).filter((k) => SHAPE.test(k.nodeName)).length === 1, all = this.d.importNode(wrap ? orig.parentElement! : orig, true) as Element, e = wrap ? kids(all).find((k) => SHAPE.test(k.nodeName))! : all; this.unnamed(all); const bare = (a: Element, b: Element) => { if (a.nodeName !== 'draw:g') return; const A = kids(a), B = kids(b); A.forEach((k, i) => { if (SHAPE.test(k.nodeName) && this.shown(k)) B[i].remove() }) }; bare(orig, e)
    for (const ob of [...e.getElementsByTagName('draw:object'), ...e.getElementsByTagName('draw:object-ole')]) { const from = get(ob, 'xlink:href').replace(/^\.\//, '').replace(/\/$/, ''), had = this.o.odf.zip.order.filter((p) => p.startsWith(from + '/')); if (!from || !had.length) continue; const to = this.room(); for (const p of had) this.file(to + p.slice(from.length), this.o.odf.zip.files[p], this.typeOf(p) || (p.endsWith('.xml') ? 'text/xml' : '')); this.say(to + '/', this.typeOf(from + '/') || 'application/vnd.oasis.opendocument.chart'); this.set(ob, 'xlink:href', './' + to) }
    return e
  }

  // ---- charts

  private chart(q: Thing, w: Thing | null, e: Element): boolean {
    const ink = (d: Deck, p: string) => (c: Element | null) => { const t = c && toneOf(c, d.tones(p)); return t ? css(t) : null }, get1 = (t: Thing): Chart | null => { const p = chartPath(t.deck, t.path, t.it); return p ? readChart(t.deck.doc(p).documentElement, () => null, ink(t.deck, t.path)) : null }, now = get1(q), was = w ? get1(w) : null; if (!now) { this.lost.add('charts of the newest kinds'); return false }
    const ob = kids(e).find((k) => k.nodeName === 'draw:object'); let dir = ob ? get(ob, 'xlink:href').replace(/^\.\//, '').replace(/\/$/, '') : ''; const old = dir && this.zip.has(dir + '/content.xml'); if (!old) { dir = this.room(); this.say(dir + '/', 'application/vnd.oasis.opendocument.chart') }
    const d = old ? (this.zip.xml(dir + '/content.xml')!.cloneNode(true) as XMLDocument) : new DOMParser().parseFromString(NEWCHART, 'application/xml'); if (!old) { const c = d.getElementsByTagName('chart:chart')[0]; this.set(c, 'svg:width', p3(q.box.w)); this.set(c, 'svg:height', p3(q.box.h)) }
    const th = q.deck.tones(q.path).theme.colors, hue = (i: number) => '#' + (th['accent' + ((i % 6) + 1)] ?? '4472C4').replace('#', ''); if (!old) now.series = now.series.map((s, i) => ({ ...s, color: s.color ?? hue(i), ...(/^(pie|doughnut)$/.test(s.kind ?? now.kind) && typeof s.vals !== 'string' ? { points: { ...Object.fromEntries(s.vals.lit.map((_, j) => [j, hue(j)])), ...s.points } } : {}) }))
    const croot = q.deck.doc(chartPath(q.deck, q.path, q.it)!).documentElement, sp = kid(croot, 'spPr'), size = sizesIn(croot); if (!old && !now.back && !kid(sp, 'solidFill')) now.clear = true; if (kid(sp, 'blipFill')) this.lost.add('pictures behind charts')
    chartOut(d, old ? was : null, now, (n: string) => n, true, size); this.file(dir + '/content.xml', '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(d.documentElement), 'text/xml'); this.gone.add('ObjectReplacements/' + dir)
    kids(e).filter((k) => k.nodeName === 'draw:image').forEach((k) => k.remove()); if (!ob) e.prepend(this.el('draw:object', { 'xlink:href': './' + dir, 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad' })); return true
  }

  // ---- tables

  /** A table is written out cell by cell. A cell that did not change is the element it was. */
  private table(q: Thing, w: Thing | null, frame: Element, orig: Element | null, ctx: Page) {
    const tbl = deep(q.it.el, 'tbl')[0], now = cellsOf(tbl), t = kids(frame).find((k) => k.nodeName === 'table:table')!, t0 = kids(orig).find((k) => k.nodeName === 'table:table'), old = w ? cellsOf(deep(w.it.el, 'tbl')[0]) : null, grid = t0 ? gridOf(t0) : null, toned = this.tonedAt(q.path), at = (e: Element, k: string) => { const v = e.getAttributeNS(VEIN, k); return v && grid && old ? +v : null }, px = (e: Element, k: string) => +(att(e, k) ?? 0) / 9525
    for (const k of kids(t)) if (/^table:table-(header-)?(column|row)s?(-group)?$/.test(k.nodeName)) k.remove(); const tail = kids(t).find((k) => !/^table:(title|desc|table-source)$/.test(k.nodeName)) ?? null, add = (e: Element) => t.insertBefore(e, tail)
    for (const [i, c] of now.cols.entries()) { const m = at(c, 'c'), o0 = m !== null ? grid!.cols[m] : null, e = o0 ? (this.d.importNode(o0, false) as Element) : this.el('table:table-column'); this.set(e, 'table:number-columns-repeated', null); if (m === null || Math.abs(px(c, 'w') - px(old!.cols[m], 'w')) > 0.05) this.set(e, 'table:style-name', this.other(ctx.where, 'table-column', get(e, 'table:style-name'), { 'table-column': { 'style:column-width': p3(px(c, 'w')), 'style:use-optimal-column-width': null, 'style:rel-column-width': null } }, 'co')); add(e); void i }
    const sum = now.cols.reduce((a, c) => a + px(c, 'w'), 0), sum0 = old ? old.cols.reduce((a, c) => a + px(c, 'w'), 0) : 0; if (Math.abs(sum - sum0) > 0.05 && Math.abs(sum - q.box.w) > 0.05) this.set(frame, 'svg:width', p3(sum))
    const spans = new Map(now.cells.map((k) => [k.el, k])), used = new Set<string>(), pr = kid(tbl, 'tblPr'), oldPr = w ? kid(deep(w.it.el, 'tbl')[0], 'tblPr') : null, style = (e: Element | null) => (e ? canon(e) : ''), restyled = !old || style(pr) !== style(oldPr)
    if (restyled) for (const [k, n] of [['firstRow', 'first-row'], ['firstCol', 'first-column'], ['lastRow', 'last-row'], ['lastCol', 'last-column'], ['bandRow', 'banding-rows'], ['bandCol', 'banding-columns']]) this.set(t, `table:use-${n}-styles`, /^(1|true)$/.test(att(pr, k) ?? '') ? 'true' : t.hasAttribute(`table:use-${n}-styles`) ? 'false' : null)
    now.rows.forEach((tr, r) => {
      const m = at(tr, 'r'), o0 = m !== null ? grid!.rows[m] : null, row = o0 ? (this.d.importNode(o0.el, false) as Element) : this.el('table:table-row'); this.set(row, 'table:number-rows-repeated', null); this.set(row, 'xml:id', null); if (m === null || Math.abs(px(tr, 'h') - px(old!.rows[m], 'h')) > 0.05) this.set(row, 'table:style-name', this.other(ctx.where, 'table-row', get(row, 'table:style-name'), { 'table-row': { 'style:row-height': p3(px(tr, 'h')), 'style:use-optimal-row-height': null, 'style:min-row-height': null } }, 'ro'))
      kids(tr).filter((x) => x.localName === 'tc').forEach((tc, c) => {
        const k = spans.get(tc); if (!k) { row.append(this.el('table:covered-table-cell')); return } const mc = now.cols[c] ? at(now.cols[c], 'c') : null, oc = o0 && mc !== null ? o0.cells[mc] : undefined, wc = oc && old ? old.cells.find((x) => x.r === m && x.c === mc) : undefined, from = oc && wc && oc.nodeName === 'table:table-cell' ? { oc, wc } : null, key = `${m},${mc}`, twice = used.has(key); used.add(key)
        row.append(this.cell(q, w, k, from, ctx, toned || restyled, twice, o0 ? get(o0.el, 'table:default-cell-style-name') : ''))
      }); add(row)
    })
  }
  private cell(q: Thing, w: Thing | null, k: Cell, from: { oc: Element; wc: Cell } | null, ctx: Page, all: boolean, twice: boolean, usual: string): Element {
    const sign = (c: Cell, t: Thing) => this.flat(c.el, t.deck, t.path, (x) => { for (const a of ['rowSpan', 'gridSpan']) x.removeAttribute(a) }), paint = (c: Cell, t: Thing): { fill: Props; edge: Props; more: Props } => { const l = cellLook(t.deck, t.path, t.it, c), b = bodyOf({ el: c.el, chain: [] } as unknown as Item), p = kid(c.el, 'tcPr'), n = (a: string, d: number) => p3(+(att(p, a) ?? d) / 9525); void b; return { fill: l.own ? fillOut(l.own, t.deck.tones(t.path), this.media(t.deck, t.path)) : cssOut(l.back), edge: Object.fromEntries(SIDES.map((s) => ['fo:border-' + s, edgeOut(l.edges[s])])), more: { 'fo:padding-left': n('marL', 91440), 'fo:padding-right': n('marR', 91440), 'fo:padding-top': n('marT', 45720), 'fo:padding-bottom': n('marB', 45720), 'draw:textarea-vertical-align': { ctr: 'middle', b: 'bottom' }[att(p, 'anchor') ?? ''] ?? 'top' } } }
    const e = from ? (this.d.importNode(from.oc, true) as Element) : this.el('table:table-cell'); this.put(e, { 'table:number-columns-repeated': null, 'table:number-columns-spanned': k.cols > 1 ? k.cols : null, 'table:number-rows-spanned': k.rows > 1 ? k.rows : null }); if (twice) this.unnamed(e)
    if (from && !all && sign(k, q) === sign(from.wc, w!)) return e
    const a = paint(k, q), b = from ? paint(from.wc, w!) : { fill: {}, edge: {}, more: {} }, fill = diff(a.fill, b.fill), edge = diff(a.edge, b.edge), more = diff(a.more, b.more), g: Attrs = { ...(fill && (from || a.fill['draw:fill'] !== 'none') ? this.settleAll(fill, a.fill) : {}), ...more }; if (!from) for (const n of Object.keys(g)) if (g[n] === null) delete g[n]
    if (Object.keys(g).length || edge) { const base = get(e, 'table:style-name') || usual, had = this.o.odf.chain('table-cell', base, ctx.where).some((s) => kids(s.el).some((x) => x.nodeName === 'style:table-cell-properties' && x.hasAttribute('fo:background-color'))); this.set(e, 'table:style-name', this.other(ctx.where, 'table-cell', base, { ...(Object.keys(g).length ? { graphic: g } : {}), ...(edge ? { paragraph: { ...edge, 'fo:border': null } } : {}), ...(fill && had ? { 'table-cell': { 'fo:background-color': a.fill['draw:fill'] === 'solid' ? a.fill['draw:fill-color'] : 'transparent' } } : {}) }, 'ce')) }
    const body = kid(k.el, 'txBody'), old = from ? kid(from.wc.el, 'txBody') : null; if (body) this.words(e, from ? from.oc : null, { body, src: cellSource(q.deck, q.path, q.it, k), deck: q.deck, path: q.path }, old ? { body: old, src: cellSource(w!.deck, w!.path, w!.it, from!.wc), deck: w!.deck, path: w!.path } : null, { where: ctx.where, outline: false, toned: all, bare: true }); return e
  }

  // ---- notes, and what moves

  private notes(e: Element, path: string, was: string | null, ctx: Page) {
    const now = this.deck.notes(path), part = this.deck.rel(path, 'notesSlide'), old = was ? this.was!.rel(was, 'notesSlide') : null; if (now === (was ? this.was!.notes(was) : '') && !(part && old && !this.same(part))) return
    const body = (d: Deck, p: string): Text | null => { const it = d.items(p).find((i) => i.ph?.type === 'body'), b = it && kid(it.el, 'txBody'); return b ? { body: b, src: sourceOf(d, p, it!, 1, 0), deck: d, path: p } : null }, text = part ? body(this.deck, part) : null; let n = kids(e).find((k) => k.nodeName === 'presentation:notes')
    const mn = [...this.s.getElementsByTagName('style:master-page')].find((m) => get(m, 'style:name') === ctx.master), model = kids(kids(mn).find((k) => k.nodeName === 'presentation:notes')), like = (c: string) => model.find((k) => get(k, 'presentation:class') === c)
    if (!n) { n = this.el('presentation:notes', { 'draw:style-name': this.other('content', 'drawing-page', '', { 'drawing-page': { 'presentation:display-header': 'true', 'presentation:display-footer': 'true', 'presentation:display-date-time': 'true', 'presentation:display-page-number': 'false' } }, 'dp') }); const th = like('page'), box = (k: Element | undefined, d: number[]) => ({ 'svg:width': get(k, 'svg:width') || d[2] + 'pt', 'svg:height': get(k, 'svg:height') || d[3] + 'pt', 'svg:x': get(k, 'svg:x') || d[0] + 'pt', 'svg:y': get(k, 'svg:y') || d[1] + 'pt' }); n.append(this.el('draw:page-thumbnail', { 'draw:layer': 'layout', ...box(th, [54, 90, 432, 243]), 'draw:page-number': 1, 'presentation:class': 'page' })); e.append(n); const f = this.el('draw:frame', { 'presentation:style-name': this.other('content', 'presentation', '', { graphic: { 'draw:auto-grow-height': 'true' } }, 'pr', `${ctx.master}-notes`), 'draw:layer': 'layout', ...box(like('notes'), [54, 356, 432, 324]), 'presentation:class': 'notes' }, this.el('draw:text-box')); n.append(f) }
    let f = kids(n).find((k) => get(k, 'presentation:class') === 'notes' && isFrame(k)); if (!f) { f = this.el('draw:frame', { 'draw:layer': 'layout', 'svg:width': '432pt', 'svg:height': '324pt', 'svg:x': '54pt', 'svg:y': '356pt', 'presentation:class': 'notes' }, this.el('draw:text-box')); n.append(f) } let b = kids(f).find((k) => k.nodeName === 'draw:text-box'); if (!b) { b = this.el('draw:text-box'); f.append(b) }
    if (!text || !now) { kids(b).forEach((k) => k.remove()); this.set(f, 'presentation:placeholder', 'true'); return } const orig = [...this.copies].find(([, c]) => c === b)?.[0] ?? null, blank = get(f, 'presentation:placeholder') === 'true'; this.set(f, 'presentation:placeholder', null)
    this.words(b, blank ? null : orig, text, orig && !blank && old ? body(this.was!, old) : null, { where: 'content', outline: false, toned: false, under: (l) => level(text.src, l) })
  }
  private timing(e: Element, root: Element, old: Element | null, ctx: Page, changed: boolean, own: boolean, orig: Element | null) {
    for (const f of this.later.splice(0)) f(); const now = kid(root, 'timing'), was = kid(old, 'timing'), had = kids(e).find((k) => k.nodeName === 'anim:par'), lead = (x: Element) => kids(x).length > 0 && kids(x).every((k) => k.nodeName === 'anim:transitionFilter' && !get(k, 'smil:targetElement')) && !get(x, 'smil:targetElement')
    if (changed) for (const k of kids(had)) if (lead(k)) k.remove(); if (own && (now ? canon(now) : '') === (was ? canon(was) : '')) { if (had && !kids(had).length) had.remove(); return }
    const keep = kids(had).filter(lead), plain = (x: Element): string => { const c = x.cloneNode(true) as Element, t = kid(c, 'cTn'); kid(t, 'stCondLst')?.remove(); for (const k of ['nodeType', 'grpId']) t?.removeAttribute(k); for (const k of deep(c, 'cTn')) k.removeAttribute('id'); return canon(c) }, before = new Map<number, string>(); for (const x of deep(was, 'par')) { const m = this.mark(x, 'a'); if (m !== null) before.set(m, plain(x)) }
    const box = (x: Element) => (isFrame(x) ? kids(x).find((k) => k.nodeName === 'draw:text-box') ?? x : x), aim = (a: Aim): string => { const x = ctx.spots.get(a.spid); if (!x) return ''; if (a.para === undefined) return this.idOf(x); const l = linesOf(box(x))[a.para]; return l ? this.idOf(l.p) : this.idOf(x) }
    // Where the names in an old effect point now.
    const now1 = new Map<string, string>(), names = new Map<string, Aim>(); if (orig) for (const q of old ? lay(this.was!, `ppt/slides/slide${this.o.pages.indexOf(orig) + 1}.xml`).flatMap(function all(q: Thing): Thing[] { return [q, ...(q.kids ?? []).flatMap(all)] }) : []) { const n = this.mark(q.it.el), x = n !== null ? this.o.things[n] : null; if (!x) continue; for (const k of ['xml:id', 'draw:id']) if (get(x, k)) names.set(get(x, k), { spid: q.it.id }); if (x.nodeName !== 'draw:g') linesOf(box(x)).forEach((l, i) => { for (const k of ['xml:id', 'text:id']) if (get(l.p, k)) names.set(get(l.p, k), { spid: q.it.id, para: i }) }) }
    const to = (id: string): string => { let v = now1.get(id); if (v === undefined) { const a = names.get(id); v = a ? aim(a) : id; now1.set(id, v) } return v }
    const knownOf = (x: Element): Element | null => { const m = this.mark(x, 'a'), o0 = m !== null ? this.o.effects[m] : null; if (!o0 || before.get(m!) !== plain(x)) return null; const c = this.d.importNode(o0, true) as Element; for (const y of [c, ...c.getElementsByTagName('*')]) { const t = get(y, 'smil:targetElement'); if (t) { const v = to(t); if (!v) return null; this.set(y, 'smil:targetElement', v) } y.removeAttribute('xml:id') } return c }
    const made = timingOut(this.d, now, aim, knownOf, this.lost); had?.remove(); let r = made; if (!r && keep.length) r = this.el('anim:par', { 'presentation:node-type': 'timing-root' }); if (!r) return; r.prepend(...keep); e.insertBefore(r, kids(e).find((k) => k.nodeName === 'presentation:notes') ?? null)
  }

  // ---- masters

  private size() {
    const a = this.deck.size, b = this.was?.size; if (!b || (Math.abs(a.w - b.w) < 0.05 && Math.abs(a.h - b.h) < 0.05)) return
    const names = new Set(this.o.masters.map((m) => get(m, 'style:page-layout-name'))); for (const [n, l] of this.o.odf.layouts) if (names.has(n)) { const p = kids(this.copies.get(l)!).find((k) => k.nodeName === 'style:page-layout-properties'); if (p) this.put(p, { 'fo:page-width': p3(a.w), 'fo:page-height': p3(a.h), 'style:print-orientation': a.w >= a.h ? 'landscape' : 'portrait' }) }
  }
  private masters() {
    if (this.was) this.o.masters.forEach((orig, i) => {
      const path = `ppt/slideMasters/slideMaster${i + 1}.xml`; if (!this.deck.has(path) || this.mark(this.deck.doc(path).documentElement) !== i) return; const toned = this.tonedAt(path); if (!toned && this.still(path)) return
      const e = this.copies.get(orig)!, name = get(orig, 'style:name'), now = lay(this.deck, path), go = (l: Thing[]) => { for (const q of l) { const n = this.mark(q.it.el); if (n !== null && this.homeOf(n).path === path) this.claims.set(q.it.el, { n, own: true }); if (q.kids) go(q.kids) } }; go(now); this.sync(e, now, { where: 'styles', master: name, spots: new Map(), path }); for (const f of this.later.splice(0)) f()
      const a = kid(kid(this.deck.doc(path).documentElement, 'cSld'), 'bg'), b = kid(kid(this.was!.doc(path).documentElement, 'cSld'), 'bg'), fa = a && this.backFill(a, this.deck, path), fb = b && this.backFill(b, this.was!, path); if (fa && JSON.stringify(fa) !== JSON.stringify(fb)) this.set(e, 'draw:style-name', this.other('styles', 'drawing-page', get(e, 'draw:style-name'), { 'drawing-page': { ...this.settle(fa), 'draw:background-size': 'border' } }, 'Mdp'))
      const tx = (d: Deck, k: string): Source => ({ lists: [kid(d.doc(d.main).documentElement, 'defaultTextStyle'), kid(kid(d.doc(path).documentElement, 'txStyles'), k)], tones: d.tones(path), pics: d.pics(path), scale: 1, tight: 0 }), styles = this.part('styles', 'office:styles')
      for (const [k, n, l] of [['titleStyle', 'title', 0], ...Array.from({ length: 9 }, (_, j) => ['bodyStyle', 'outline' + (j + 1), j])] as [string, string, number][]) { const x = level(tx(this.deck, k), l), y = level(tx(this.was!, k), l), t = diff(runAll(x.run), runAll(y.run)), p = diff(paraOut(x, null), paraOut(y, null)), s = (t || p) && kids(styles).find((z) => get(z, 'style:name') === `${name}-${n}` && get(z, 'style:family') === 'presentation'); if (s && t?.['fo:color']) { t['style:use-window-font-color'] = 'false'; t['loext:opacity'] = runAll(x.run)['loext:opacity'] } if (s) this.dress(s, { ...(t ? { text: t } : {}), ...(p ? { paragraph: p } : {}) }, 'styles') }
      if (toned) { const th = this.deck.tones(path).theme.colors, T: Record<string, string> = { dark1: 'dk1', light1: 'lt1', dark2: 'dk2', light2: 'lt2', hyperlink: 'hlink', 'followed-hyperlink': 'folHlink' }; for (const c of e.getElementsByTagName('loext:color')) { const v = th[T[get(c, 'loext:name')] ?? get(c, 'loext:name')]; if (v) this.set(c, 'loext:color', '#' + v.replace('#', '').toLowerCase()) } }
    })
  }
  /** A layout of PowerPoint is a master page here: with what is on it and on its master, and the styles for title and text. */
  private newMaster(layout: string, master: string): string {
    const deck = this.deck, all = this.part('styles', 'office:master-styles'), styles = this.part('styles', 'office:styles'), own = deck.nameOf(layout) || 'Slide', taken = (n: string) => kids(all).some((e) => get(e, 'style:name') === encode(n) || get(e, 'style:display-name') === n); let said = own; for (let i = 2; taken(said); i++) said = `${own} ${i}`; const name = encode(said)
    const { w, h } = deck.size, autos = this.part('styles', 'office:automatic-styles'), like = kids(autos).find((e) => e.nodeName === 'style:page-layout' && Math.abs((pts(get(kids(e)[0], 'fo:page-width')) ?? 0) - w * PX) < 0.1 && Math.abs((pts(get(kids(e)[0], 'fo:page-height')) ?? 0) - h * PX) < 0.1); let pm = get(like, 'style:name')
    if (!pm) { pm = this.fresh('PM'); autos.append(this.el('style:page-layout', { 'style:name': pm }, this.el('style:page-layout-properties', { 'fo:margin-top': '0pt', 'fo:margin-bottom': '0pt', 'fo:margin-left': '0pt', 'fo:margin-right': '0pt', 'fo:page-width': p3(w), 'fo:page-height': p3(h), 'style:print-orientation': w >= h ? 'landscape' : 'portrait' }))) }
    const named = (n: string, edits: Edits, parent = '', more?: (s: Element) => void) => { const s = this.el('style:style', { 'style:name': `${name}-${n}`, 'style:display-name': said !== name ? `${said}-${n}` : null, 'style:family': 'presentation', // LibreOffice finds them by the name people see
      'style:parent-style-name': parent ? `${name}-${parent}` : null }); this.dress(s, edits, 'styles'); more?.(s); styles.append(s); this.claim(`${name}-${n}`) }
    const settled = (v: Props): Attrs => { const o = this.settle(v); for (const k of Object.keys(o)) if (o[k] === null) delete o[k]; return o }, bgp = [layout, master].map((p) => [kid(kid(deck.doc(p).documentElement, 'cSld'), 'bg'), p] as const).find(([e]) => e), back: Props = bgp ? this.backFill(bgp[0]!, deck, bgp[1]) : { 'draw:fill': 'solid', 'draw:fill-color': '#ffffff' }
    named('background', { graphic: { 'draw:stroke': 'none', ...settled(back) } }); named('backgroundobjects', { graphic: { 'draw:textarea-horizontal-align': 'justify', 'draw:shadow': 'hidden' } }); named('notes', { graphic: { 'draw:stroke': 'none', 'draw:fill': 'none' }, paragraph: { 'fo:margin-left': '0pt', 'fo:margin-right': '0pt', 'fo:text-indent': '0pt' }, text: { 'fo:font-size': '20pt' } })
    const say = (p: Para, lv: Element | null): Edits => ({ text: runAll(p.run), paragraph: { ...paraOut(p, null), ...(lv ? { 'fo:margin-left': '0pt', 'fo:text-indent': p.first > 0 ? p3(p.first) : '0pt' } : { 'fo:margin-left': p3(p.left), 'fo:text-indent': p3(p.first) }) } }), frames: Element[] = [], ctx: Page = { where: 'styles', master: name, spots: new Map(), path: layout }
    for (const cls of ['title', 'subtitle', 'outline'] as const) {
      const m = this.model(layout, cls) ?? (cls === 'subtitle' ? this.model(layout, 'outline') : null), src = m ? sourceOf(deck, m.path, m.it, 1, 0) : null, q: Thing | null = m ? { it: m.it, deck, path: m.path, box: m.it.box, group: null } : null, look = q ? settled(Object.fromEntries(Object.entries(this.paint(q)).filter(([k, v]) => !(k[0] === '@' && !v)))) : { 'draw:stroke': 'none', 'draw:fill': 'none' }, p0 = src ? level(src, 0) : null
      if (cls !== 'outline') named(cls, { graphic: look, ...(p0 ? say(p0, null) : {}) }); else {
        const list = this.el('text:list-style', { 'style:name': `${name}-outline1` }), text: Text | null = src && m ? { body: m.it.el, src, deck, path: m.path } : null; if (src && text) for (let i = 0; i < 9; i++) { const p = level(src, i); list.append(p.bullet || p.auto || p.picture ? this.levelEl(p, i + 1, text) : this.el('text:list-level-style-number', { 'text:level': i + 1, 'style:num-format': '' }, this.el('style:list-level-properties'))) }
        this.newLists.set(name, list); for (let i = 1; i <= 9; i++) { const p = src ? level(src, i - 1) : null, lv = p && (p.bullet || p.auto || p.picture) ? list : null; named('outline' + i, { ...(i === 1 ? { graphic: look } : {}), ...(p ? say(p, lv) : {}) }, i > 1 ? 'outline' + (i - 1) : '', i === 1 ? (s) => kid(s, 'graphic-properties')!.append(list) : undefined) }
      }
      if (m && q && (cls !== 'subtitle' || this.model(layout, 'subtitle'))) { const e = this.el('draw:frame', { 'presentation:style-name': this.other('styles', 'presentation', '', { graphic: { 'draw:auto-grow-height': 'false' } }, 'Mpr', `${name}-${cls === 'outline' ? 'outline1' : cls}`), 'draw:layer': 'backgroundobjects', 'presentation:class': cls, 'presentation:placeholder': 'true' }, this.el('draw:text-box')); this.seat(e, q.box, q.it); this.set(e, 'presentation:user-transformed', null); frames.push(e) }
    }
    for (const f of FOOT) { const at = [layout, master].map((p) => lay(deck, p).find((x) => x.it.ph?.type === f[2])).find(Boolean); if (!at) continue; const e = this.make({ ...at, it: { ...at.it } }, ctx); if (!e) continue; this.set(e, 'presentation:class', f[0]); this.set(e, 'presentation:placeholder', null); let b = kids(e).find((k) => k.nodeName === 'draw:text-box'); if (!b) { b = this.el('draw:text-box'); e.append(b) } const p = [...b.getElementsByTagName('text:p')][0] ?? this.el('text:p'), s = p.getElementsByTagName('text:span')[0] ?? p; s.replaceChildren(f[2] === 'sldNum' ? this.el('text:page-number', {}, '<number>') : this.el(`presentation:${f[4]}`, {}, f[2] === 'dt' ? '<date/time>' : '<footer>')); if (s !== p) p.replaceChildren(s); b.replaceChildren(p); frames.push(e) }
    const plain = (p: string) => lay(deck, p).filter((q) => !q.it.ph), behind = deck.doc(layout).documentElement.getAttribute('showMasterSp') !== '0' ? plain(master) : [], arts = [...behind, ...plain(layout)].map((q) => this.make(q, { ...ctx, path: q.path })).filter((e): e is Element => !!e); for (const f of this.later.splice(0)) f()
    const c = deck.tones(layout).theme.colors, N: [string, string][] = [['dark1', 'dk1'], ['light1', 'lt1'], ['dark2', 'dk2'], ['light2', 'lt2'], ...[1, 2, 3, 4, 5, 6].map((i): [string, string] => ['accent' + i, 'accent' + i]), ['hyperlink', 'hlink'], ['followed-hyperlink', 'folHlink']], theme = this.el('loext:theme', { 'loext:name': 'Office' }, this.el('loext:theme-colors', { 'loext:name': 'Office' }, ...N.filter(([, k]) => c[k]).map(([n, k]) => this.el('loext:color', { 'loext:name': n, 'loext:color': '#' + c[k].replace('#', '').toLowerCase() }))))
    const dp = this.other('styles', 'drawing-page', '', { 'drawing-page': { 'draw:background-size': 'border', ...settled(back) } }, 'Mdp'); all.append(this.el('style:master-page', { 'style:name': name, 'style:display-name': said !== name ? said : null, 'style:page-layout-name': pm, 'draw:style-name': dp }, theme, ...arts, ...frames)); return name
  }
}
