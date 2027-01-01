/**
 * A PowerPoint file as something that can be changed and undone. The model is the file's own XML: a step makes a
 * copy of the parts it touches, changes the copy, and the parts nobody touched are written back as they came.
 */
import { shown } from './meta'
import { Package, NS, att, deep, kid, kids } from './ooxml'
import type { Bytes } from './kit'
import { EMU, readTheme, type Theme, type Tones, measure } from './dml'

export const P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const KIND = 'application/vnd.openxmlformats-officedocument.presentationml.'
export type Rel = { target: string; type: string; outside: boolean; full?: string }
export interface Part { doc: Document; rels: ReadonlyMap<string, Rel> }
export interface Slide { key: number; path: string; rid: string; sid: string }
interface State { n: number; slides: Slide[]; parts: Record<string, Part> }
export interface Box { x: number; y: number; w: number; h: number; rot: number; fx: boolean; fy: boolean }
export type Kind = 'shape' | 'picture' | 'line' | 'group' | 'table' | 'chart' | 'art' | 'other'
export interface Item { /** The part that is that picture. */ part?: string; /** Where words stand that say nothing of it themselves. */ side?: string; /** The address of a picture that no relation of the slide names. */ pic?: string; /** The part whose relations name its pictures, where that is not the slide. */ from?: string; el: Element; id: string; kind: Kind; name: string; box: Box; /** The box has no place of its own and follows the layout. */ given: boolean; ph?: { type: string; idx: string }; chain: Element[]; kids?: Item[]; /** The space the things of a group are measured in. */ inner?: { x: number; y: number; w: number; h: number }; up?: Item }

const TREE = 'sp pic cxnSp grpSp graphicFrame contentPart'.split(' ')
export const el = (d: Document, name: string, attrs: Record<string, string | number | undefined> = {}, ...sub: (Element | null | undefined)[]): Element => { const e = d.createElementNS(P, 'p:' + name); for (const [k, v] of Object.entries(attrs)) if (v !== undefined) e.setAttribute(k, String(v)); for (const s of sub) if (s) e.append(s); return e }
export const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml')
export const XML = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${P}"`
/** A piece of XML with the usual prefixes, ready to put into `d`. */
export const piece = (d: Document, xml: string): Element => d.importNode(parse(`<x ${XML}>${xml}</x>`).documentElement.firstElementChild!, true)
/** The part that says a thing's number and name. */
export const nv = (e: Element): Element | null => { const n = kids(e).find((k) => /^nv.*Pr$/.test(k.localName)); return kid(n, 'cNvPr') }
export const props = (e: Element): Element | null => kid(e, 'spPr') ?? kid(e, 'grpSpPr')
export const treeOf = (d: Document) => kid(kid(d.documentElement, 'cSld'), 'spTree')!
export const byId = (d: Document, id: string): Element | null => { for (const c of deep(treeOf(d), 'cNvPr')) if (c.getAttribute('id') === id) return c.parentElement!.parentElement; return null }
export const things = (e: Element | null | undefined): Element[] => kids(e).flatMap((k) => {
  if (k.localName !== 'AlternateContent') return TREE.includes(k.localName) ? [k] : []
  // Newer things come with a stand-in for older programs. What is drawn is the first that is known here.
  const c = kids(k), good = c.find((q) => q.localName === 'Choice' && kids(q).some((z) => TREE.includes(z.localName) && z.localName !== 'contentPart' && !/chartex/.test(deep(z, 'graphicData')[0]?.getAttribute('uri') ?? ''))) ?? c.find((q) => q.localName === 'Fallback')
  return things(good)
})
/** The element that stands in the tree for a thing: itself, or the wrapper with its stand-in. */
export const outer = (e: Element): Element => { const a = e.parentElement; return a && /^(Choice|Fallback)$/.test(a.localName) ? a.parentElement! : e }

export class Deck {
  pack: Package
  now: State
  past: State[] = []; ahead: State[] = []
  private base = new Map<string, Part>(); private turn = 0; private join = ''; private keys = 0
  blobs = new Map<string, Bytes>(); types = new Map<string, string>()
  main: string
  urls = new Map<string, string>()
  private seen = new WeakMap<Document, { by: string; items: Item[] }>(); private toned = new Map<string, { by: string; tones: Tones }>()

  private opened: State
  constructor(private raw: Uint8Array) {
    this.pack = new Package(raw)
    this.main = [...this.pack.rels('').values()].find((r) => r.type === 'officeDocument')?.target ?? 'ppt/presentation.xml'
    if (!this.pack.has(this.main)) throw new Error('This is not a PowerPoint file.')
    this.now = { n: 0, slides: [], parts: {} }
    const pres = this.part(this.main)!
    this.now.slides = deep(pres.doc.documentElement, 'sldId').filter((e) => e.parentElement!.localName === 'sldIdLst').map((e) => ({ key: ++this.keys, path: pres.rels.get(e.getAttributeNS(NS.r, 'id') ?? '')?.target ?? '', rid: e.getAttributeNS(NS.r, 'id') ?? '', sid: e.getAttribute('id') ?? '' })).filter((s) => this.pack.has(s.path)); this.opened = this.now
  }

  // ---- parts and steps

  part(path: string): Part | null {
    const p = this.now.parts[path] ?? this.base.get(path)
    if (p) return p
    if (!this.pack.has(path)) return null
    const q = { doc: this.pack.xml(path)!, rels: this.pack.rels(path) }
    this.base.set(path, q)
    return q
  }
  doc(path: string): Document { const p = this.part(path); if (!p) throw new Error(`This file lacks a part (${path}).`); return p.doc }
  has(path: string) { return path in this.now.parts || this.blobs.has(path) || this.pack.has(path) }
  bytes(path: string): Bytes | null { return this.blobs.get(path) ?? (this.pack.files[path] as Bytes | undefined) ?? null }
  free(folder: string, name: string, ext: string) { let n = 1; while (this.has(`${folder}/${name}${n}.${ext}`)) n++; return `${folder}/${name}${n}.${ext}` }

  /** One step of work. Steps in a row with the same `join` count as one for undo. */
  change(work: (d: Draft) => void, join = '') {
    const d = new Draft(this)
    work(d)
    const next: State = { n: ++this.turn, slides: d.slides, parts: { ...this.now.parts, ...d.parts } }
    if (!join || join !== this.join) { this.past.push(this.now); if (this.past.length > 300) this.past.shift() }
    this.join = join; this.ahead = []; this.now = next
  }
  /** More work that belongs to the step before: it is undone with it. */
  amend(work: (d: Draft) => void) { const d = new Draft(this); work(d); this.now = { n: ++this.turn, slides: d.slides, parts: { ...this.now.parts, ...d.parts } } }
  /** The next step stands by itself, whatever it is called. */
  settle() { this.join = '' }
  undo() { const s = this.past.pop(); if (s) { this.ahead.push(this.now); this.now = s; this.join = '' } return !!s }
  redo() { const s = this.ahead.pop(); if (s) { this.past.push(this.now); this.now = s; this.join = '' } return !!s }
  newKey() { return ++this.keys }

  // ---- what stands behind a slide

  rel(path: string, type: string) { for (const r of this.part(path)?.rels.values() ?? []) if (r.type === type && !r.outside) return r.target; return null }
  /** The layout and the master a slide stands on, nearest first. */
  under(path: string): string[] { const l = this.rel(path, 'slideLayout'), m = this.rel(l ?? path, 'slideMaster'); return [l, m].filter(Boolean) as string[] }
  theme(path: string): string | null { return this.rel([path, ...this.under(path)].pop()!, 'theme') }
  get masters(): string[] { const p = this.part(this.main)!; return deep(p.doc.documentElement, 'sldMasterId').map((e) => p.rels.get(e.getAttributeNS(NS.r, 'id') ?? '')?.target ?? '').filter((q) => this.has(q)) }
  layouts(master: string): string[] { const p = this.part(master); return p ? deep(p.doc.documentElement, 'sldLayoutId').map((e) => p.rels.get(e.getAttributeNS(NS.r, 'id') ?? '')?.target ?? '').filter((q) => this.has(q)) : [] }
  nameOf(path: string): string { const d = this.part(path)?.doc.documentElement; return kid(d, 'cSld')?.getAttribute('name') || (d?.localName === 'sldMaster' ? 'Master' : 'Layout') }
  tones(path: string): Tones {
    const chain = [path, ...this.under(path)], t = this.theme(path), stamp = [...chain, t].map((p) => (p && p in this.now.parts ? 1 : 0)).join(''), docs = [...chain, t ?? ''].map((p) => (p ? this.part(p)?.doc : null))
    const c = this.toned.get(path) as { by: string; tones: Tones; docs?: unknown[] } | undefined
    if (c && c.by === stamp && c.docs!.every((d, i) => d === docs[i])) return c.tones
    const map: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }
    for (const p of [...chain].reverse()) { const r = this.doc(p).documentElement, m = kid(r, 'clrMap') ?? kid(kid(r, 'clrMapOvr'), 'overrideClrMapping'); if (m) for (const a of m.attributes) map[a.name] = a.value }
    const tones: Tones = { theme: readTheme(t ? this.part(t)?.doc ?? null : null) as Theme, map }
    this.toned.set(path, { by: stamp, tones, docs } as never)
    return tones
  }
  get size() { const e = deep(this.doc(this.main).documentElement, 'sldSz')[0]; return { w: +(att(e, 'cx') ?? 12192000) / EMU, h: +(att(e, 'cy') ?? 6858000) / EMU } }

  // ---- the things on a slide

  items(path: string): Item[] {
    const d = this.doc(path), chain = this.under(path).map((p) => this.doc(p)), by = chain.map((x) => (x as Document & { vn?: number }).vn ?? ((x as Document & { vn?: number }).vn = ++this.turn + 1e9)).join()
    const c = this.seen.get(d)
    if (c && c.by === by) return c.items
    // A number used twice would make two things answer to one name.
    const ids = new Set<string>(); let top = 1
    for (const n of deep(treeOf(d), 'cNvPr')) top = Math.max(top, +(n.getAttribute('id') ?? 0) || 0)
    for (const n of deep(treeOf(d), 'cNvPr')) { const id = n.getAttribute('id') ?? ''; if (!id || ids.has(id)) n.setAttribute('id', String(++top)); ids.add(n.getAttribute('id')!) }
    const list = things(treeOf(d)).map((e) => this.item(e, chain))
    this.seen.set(d, { by, items: list })
    return list
  }
  private item(e: Element, chain: Document[], up?: Item): Item {
    const ph = deep(kids(e)[0], 'ph')[0], n = nv(e), type = att(ph, 'type') ?? 'obj', idx = att(ph, 'idx') ?? '0'
    const it: Item = { el: e, id: n?.getAttribute('id') ?? '', name: n?.getAttribute('name') ?? '', kind: 'other', box: { x: 0, y: 0, w: 0, h: 0, rot: 0, fx: false, fy: false }, given: false, chain: [], up, side: att(kid(kid(this.doc(this.main).documentElement, 'defaultTextStyle'), 'lvl1pPr'), 'algn') ?? 'l', ...(ph && { ph: { type, idx } }) }
    if (ph) it.chain = this.behind(type, idx, chain)
    const own = this.xfrm(e), x = own ?? it.chain.map((q) => this.xfrm(q)).find(Boolean) ?? null
    it.given = !own
    if (x) it.box = boxOf(x)
    const uri = deep(e, 'graphicData')[0]?.getAttribute('uri') ?? ''
    it.kind = e.localName === 'sp' ? 'shape' : e.localName === 'pic' ? 'picture' : e.localName === 'cxnSp' ? 'line' : e.localName === 'grpSp' ? 'group' : /\/table$/.test(uri) ? 'table' : /\/chart$/.test(uri) ? 'chart' : /diagram$/.test(uri) ? 'art' : 'other'
    if (e.localName === 'grpSp') {
      const o = kid(x, 'chOff'), z = kid(x, 'chExt'); it.inner = { x: +(att(o, 'x') ?? 0) / EMU, y: +(att(o, 'y') ?? 0) / EMU, w: +(att(z, 'cx') ?? 0) / EMU || it.box.w, h: +(att(z, 'cy') ?? 0) / EMU || it.box.h }
      it.kids = things(e).map((k) => this.item(k, chain, it))
    }
    return it
  }
  xfrm(e: Element) { return kid(e, 'xfrm') ?? kid(props(e), 'xfrm') }
  /** The placeholders a thing takes after, nearest first. */
  behind(type: string, idx: string, chain: Document[]): Element[] {
    const out: Element[] = [], same = (a: string) => ({ ctrTitle: 'title', subTitle: 'body', obj: 'body', pic: 'body', chart: 'body', tbl: 'body', dgm: 'body', media: 'body', clipArt: 'body' })[a] ?? a
    let want = type
    for (const d of chain) {
      const all = things(treeOf(d)).map((e) => [e, deep(kids(e)[0], 'ph')[0]] as const).filter(([, p]) => p), t = (p: Element) => att(p, 'type') ?? 'obj'
      const m = d.documentElement.localName === 'sldMaster' ? all.find(([, p]) => t(p) === same(want)) : (all.find(([, p]) => (att(p, 'idx') ?? '0') === idx && idx !== '0') ?? all.find(([, p]) => t(p) === want) ?? all.find(([, p]) => same(t(p)) === same(want) && (att(p, 'idx') ?? '0') === idx) ?? (/^(dt|ftr|sldNum)$/.test(want) ? undefined : all.find(([, p]) => same(t(p)) === same(want))))
      if (m) { out.push(m[0]); if (want === 'obj') want = t(m[1]) }
    }
    return out
  }
  find(path: string, id: string): Item | null { const go = (l: Item[]): Item | null => { for (const i of l) { if (i.id === id) return i; const k = i.kids && go(i.kids); if (k) return k } return null }; return go(this.items(path)) }
  /** A picture or film of a part, as an address the browser can show. */
  url(path: string): string | null {
    const u = this.urls.get(path)
    if (u !== undefined) return u || null
    const b = this.bytes(path), ext = path.split('.').pop()!.toLowerCase(), type = ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' } as Record<string, string>)[ext]
    const url = !b ? '' : type ? URL.createObjectURL(new Blob([b], { type })) : /^(emf|wmf|emz|wmz|tiff?|pcz|pict|pct)$/.test(ext) ? shown(b, path) : ''
    this.urls.set(path, url); if (url && b) measure(url, b)
    return url || null
  }
  pics(path: string) { return (id: string) => { const r = this.part(path)?.rels.get(id); return r && !r.outside ? this.url(r.target) : null } }
  close() { for (const u of this.urls.values()) if (u) URL.revokeObjectURL(u) }

  notes(path: string): string { const n = this.rel(path, 'notesSlide'); if (!n) return ''; const b = things(treeOf(this.doc(n))).find((e) => att(deep(kids(e)[0], 'ph')[0], 'type') === 'body'); return kids(kid(b, 'txBody')).filter((p) => p.localName === 'p').map(plain).join('\n') }
  hidden(path: string) { return this.doc(path).documentElement.getAttribute('show') === '0' }
  title(path: string): string { const t = things(treeOf(this.doc(path))).find((e) => /^(title|ctrTitle)$/.test(att(deep(kids(e)[0], 'ph')[0], 'type') ?? '')); return t ? kids(kid(t, 'txBody')).filter((p) => p.localName === 'p').map(plain).join(' ').trim() : '' }

  // ---- writing

  save(): Bytes {
    if (this.now === this.opened) return this.raw as Bytes
    const p = this.pack.copy(), was = this.pack.reachable()
    const live = new Set<string>(); const go = (q: string) => { if (live.has(q) || !this.has(q)) return; live.add(q); for (const r of (this.now.parts[q]?.rels ?? (this.pack.has(q) && /\.xml$/.test(q) ? this.part(q)?.rels : null) ?? new Map<string, Rel>()).values()) if (!r.outside) go(r.target) }
    go(this.main)
    for (const [path, part] of Object.entries(this.now.parts)) {
      if (!live.has(path)) continue
      const old = this.base.get(path)
      if (old?.doc !== part.doc) p.put(path, part.doc as XMLDocument)
      if (old?.rels !== part.rels) p.setRels(path, part.rels)
      if (this.types.has(path)) p.declare({ part: path }, this.types.get(path)!)
    }
    for (const [path, b] of this.blobs) if (live.has(path)) { p.put(path, b); const ext = path.split('.').pop()!, t = this.types.get(path); if (t) { if (/^(image|video|audio)\//.test(t)) p.declare({ ext }, t); else if (ext === 'xlsx') p.declare({ ext }, t); else p.declare({ part: path }, t) } }
    const is = p.reachable()
    for (const q of was) if (!is.has(q)) p.drop(q)
    return p.pack()
  }
}

/** A step in the making. */
export class Draft {
  parts: Record<string, Part> = {}
  slides: Slide[]
  private mine = new Set<string>()
  constructor(public deck: Deck) { this.slides = [...deck.now.slides] }
  has(path: string) { return path in this.parts || this.deck.has(path) }
  /** The part, copied so it can be changed. */
  part(path: string): Part {
    if (!this.mine.has(path)) {
      const p = this.parts[path] ?? this.deck.part(path)
      if (!p) throw new Error(`This file lacks a part (${path}).`)
      this.parts[path] = { doc: p.doc.cloneNode(true) as Document, rels: p.rels }; this.mine.add(path)
    }
    return this.parts[path]
  }
  private relsOwn = new Set<string>()
  doc(path: string) { return this.part(path).doc }
  link(path: string, type: string, target: string, outside = false): string {
    const p = this.part(path)
    for (const [id, r] of p.rels) if (r.type === type && r.target === target && r.outside === outside) return id
    if (!this.relsOwn.has(path)) { this.parts[path] = { doc: p.doc, rels: new Map(p.rels) }; this.relsOwn.add(path) }
    const m = this.parts[path].rels as Map<string, Rel>; let n = m.size + 1
    while (m.has('rId' + n)) n++
    m.set('rId' + n, { target, type, outside })
    return 'rId' + n
  }
  unlink(path: string, id: string) {
    const p = this.part(path)
    if (!this.relsOwn.has(path)) { this.parts[path] = { doc: p.doc, rels: new Map(p.rels) }; this.relsOwn.add(path) }
    ;(this.parts[path].rels as Map<string, Rel>).delete(id)
  }
  add(path: string, doc: Document, rels: Map<string, Rel>, type: string) { this.parts[path] = { doc, rels }; this.mine.add(path); this.relsOwn.add(path); this.deck.types.set(path, type) }
  blob(folder: string, name: string, ext: string, b: Bytes, type: string): string { const path = this.deck.free(folder, name, ext); this.deck.blobs.set(path, b); this.deck.types.set(path, type); return path }
  free(folder: string, name: string, ext: string) { let n = 1; while (this.has(`${folder}/${name}${n}.${ext}`)) n++; return `${folder}/${name}${n}.${ext}` }
  nextId(d: Document) { return String(Math.max(1, ...deep(d.documentElement, 'cNvPr').map((e) => +(e.getAttribute('id') ?? 0) || 0)) + 1) }

  // ---- slides

  private list() { const d = this.doc(this.deck.main), r = d.documentElement; let l = kid(r, 'sldIdLst'); if (!l) { l = el(d, 'sldIdLst'); const after = kid(r, 'notesMasterIdLst') ?? kid(r, 'handoutMasterIdLst') ?? kid(r, 'sldMasterIdLst'); if (after) after.after(l); else r.prepend(l) } return l }
  /** Writes the order of the slides into the file's own list, and into its sections. */
  sync(at = -1) {
    const l = this.list(), d = l.ownerDocument, old = new Map(kids(l).map((e) => [e.getAttribute('id'), e]))
    l.replaceChildren(...this.slides.map((s) => { const e = old.get(s.sid); if (e) return e; const n = el(d, 'sldId', { id: s.sid }); n.setAttributeNS(NS.r, 'r:id', s.rid); return n }))
    const ids = new Set(this.slides.map((s) => s.sid)), sections = deep(d.documentElement, 'section').filter((e) => /powerpoint\/2010/.test(e.namespaceURI ?? ''))
    if (sections.length) {
      const own = new Map<string, Element>()
      for (const s of sections) for (const e of deep(s, 'sldId')) { const id = e.getAttribute('id') ?? ''; if (!ids.has(id)) e.remove(); else own.set(id, s) }
      // A slide belongs to the section of the one before it, wherever it was moved.
      const last = new Map<Element, Element[]>(sections.map((s) => [s, []])); let cur = sections[0]
      this.slides.forEach((s, i) => { const o = own.get(s.sid); if (o && i !== at) cur = sections.indexOf(o) >= sections.indexOf(cur) ? o : cur; last.get(cur)!.push(deep(own.get(s.sid) ?? null, 'sldId').find((e) => e.getAttribute('id') === s.sid) ?? (() => { const e = d.createElementNS(cur.namespaceURI, 'p14:sldId'); e.setAttribute('id', s.sid); return e })()) })
      for (const [s, l1] of last) { let b = kid(s, 'sldIdLst'); if (!b) { b = d.createElementNS(s.namespaceURI, 'p14:sldIdLst'); s.append(b) } b.replaceChildren(...l1) }
    }
    for (const s of deep(d.documentElement, 'sld').filter((e) => e.parentElement?.localName === 'sldLst')) if (!this.slides.some((q) => q.rid === s.getAttributeNS(NS.r, 'id'))) s.remove()
  }
  insert(doc: Document, rels: Map<string, Rel>, at: number): Slide {
    const path = this.free('ppt/slides', 'slide', 'xml')
    this.add(path, doc, rels, KIND + 'slide+xml')
    const s: Slide = { key: this.deck.newKey(), path, rid: this.link(this.deck.main, 'slide', path), sid: String(Math.max(255, ...this.slides.map((q) => +q.sid)) + 1) }
    this.slides.splice(at, 0, s); this.sync(at)
    return s
  }
  /** A new slide on a layout: its placeholders, empty. */
  blank(layout: string, at: number): Slide {
    const d = parse(`<p:sld ${XML}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`)
    this.fillFrom(d, layout)
    return this.insert(d, new Map([['rId1', { target: layout, type: 'slideLayout', outside: false }]]), at)
  }
  /** Puts in the placeholders of a layout that the slide does not have yet. */
  fillFrom(d: Document, layout: string, footers = false) {
    const t = treeOf(d), have = things(t).map((e) => deep(kids(e)[0], 'ph')[0]).filter(Boolean)
    for (const e of things(treeOf(this.deck.doc(layout)))) {
      const ph = deep(kids(e)[0], 'ph')[0], type = att(ph, 'type') ?? 'obj', idx = att(ph, 'idx')
      if (!ph || (/^(dt|ftr|sldNum|hdr)$/.test(type) && !footers) || have.some((h) => (idx ? att(h, 'idx') === idx : (att(h, 'type') ?? 'obj').replace('ctrT', 't') === type.replace('ctrT', 't')))) continue
      const n = el(d, 'sp', {}, el(d, 'nvSpPr', {}, el(d, 'cNvPr', { id: this.nextId(d), name: nv(e)?.getAttribute('name') ?? 'Placeholder' }), el(d, 'cNvSpPr', {}, piece(d, '<a:spLocks noGrp="1"/>')), el(d, 'nvPr', {}, d.importNode(ph, true) as Element)), el(d, 'spPr'))
      const body = d.importNode(kid(e, 'txBody') ?? piece(d, '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>'), true) as Element
      kid(body, 'bodyPr')?.replaceWith(piece(d, '<a:bodyPr/>')); kid(body, 'lstStyle')?.replaceWith(piece(d, '<a:lstStyle/>'))
      if (!footers) { for (const p of kids(body).filter((q) => q.localName === 'p')) p.remove(); body.append(piece(d, '<a:p/>')) }
      n.append(body); t.insertBefore(n, kid(t, 'extLst'))
    }
  }
  /** Parts that belong to one slide only are doubled with it. What many share, such as pictures, is pointed at. */
  private double(rels: ReadonlyMap<string, Rel>, back?: [string, string]): Map<string, Rel> {
    const out = new Map<string, Rel>()
    for (const [id, r] of rels) {
      if (r.outside || /^(slideLayout|slideMaster|image|media|video|audio|hyperlink|slide|theme|notesMaster|tags|themeOverride)$/.test(r.type)) { out.set(id, back && r.target === back[0] ? { ...r, target: back[1] } : r); continue }
      if (/omments?$/i.test(r.type) || r.type === 'notesSlide' || !this.has(r.target)) continue
      const i = r.target.lastIndexOf('/'), m = /^(.*?)\d*\.([^.]+)$/.exec(r.target.slice(i + 1))!, to = this.free(r.target.slice(0, i), m[1], m[2]), type = this.typeOf(r.target)
      if (m[2] === 'xml') { const p = this.parts[r.target] ?? this.deck.part(r.target)!; this.add(to, p.doc.cloneNode(true) as Document, new Map(), type); (this.parts[to] as { rels: ReadonlyMap<string, Rel> }).rels = this.double(p.rels, [r.target, to]) }
      else { this.deck.blobs.set(to, this.deck.bytes(r.target)!); this.deck.types.set(to, type) }
      out.set(id, { ...r, target: to })
    }
    return out
  }
  typeOf(path: string): string {
    const own = this.deck.types.get(path); if (own) return own
    const c = kids(this.deck.pack.xml('[Content_Types].xml')!.documentElement), ext = path.split('.').pop()!.toLowerCase()
    return (c.find((e) => e.getAttribute('PartName') === '/' + path) ?? c.find((e) => e.getAttribute('Extension')?.toLowerCase() === ext))?.getAttribute('ContentType') ?? 'application/octet-stream'
  }
  /** Puts parts from elsewhere into this file and links them to `path`. Says which relation became which. */
  bring(path: string, b: Bundle, same: boolean, bytes: (s: string) => Bytes): Map<string, string> {
    const at = new Map<string, string>(), put = (q: string): string => {
      const was = at.get(q); if (was) return was
      const p = b.parts[q], i = q.lastIndexOf('/'), m = /^(.*?)\d*\.([^.]+)$/.exec(q.slice(i + 1))!
      if (same && p.b64 !== undefined && /\/media\//.test(q) && this.has(q)) { at.set(q, q); return q }
      const to = this.free(q.slice(0, i), m[1], m[2]); at.set(q, to)
      if (p.xml !== undefined) { this.add(to, parse(p.xml), new Map(), p.type); const rels = new Map(Object.entries(p.rels).filter(([, r]) => r.outside || r.target in b.parts).map(([id, r]) => [id, r.outside ? r : { ...r, target: put(r.target) }])); this.parts[to] = { doc: this.parts[to].doc, rels } }
      else { this.deck.blobs.set(to, bytes(p.b64!)); this.deck.types.set(to, p.type) }
      return to
    }
    const ids = new Map<string, string>()
    for (const [id, r] of Object.entries(b.rels)) { if (r.type === 'slide' && !(same && this.has(r.target))) continue; ids.set(id, this.link(path, r.type, r.outside || r.type === 'slide' ? r.target : put(r.target), r.outside)) }
    return ids
  }
  twin(s: Slide, at: number): Slide {
    const p = this.parts[s.path] ?? this.deck.part(s.path)!, doc = p.doc.cloneNode(true) as Document, said = this.deck.notes(s.path)
    for (const e of deep(doc.documentElement, 'creationId')) if (e.hasAttribute('val')) e.setAttribute('val', String(Math.floor(Math.random() * 4e9) + 1))
    // Left out relations must not be pointed at from the copy.
    const rels = this.double(p.rels), n = this.insert(doc, rels, at)
    if (said) this.note(n.path, said)
    return n
  }
  remove(list: Slide[]) {
    const gone = new Set(list.map((s) => s.path))
    this.slides = this.slides.filter((s) => !gone.has(s.path)); this.sync()
    for (const s of list) this.unlink(this.deck.main, s.rid)
    // A link to a slide that is gone would make PowerPoint repair the file.
    for (const s of this.slides) for (const [id, r] of (this.parts[s.path] ?? this.deck.part(s.path)!).rels) if (r.type === 'slide' && gone.has(r.target)) {
      for (const e of [...deep(this.doc(s.path).documentElement, 'hlinkClick'), ...deep(this.doc(s.path).documentElement, 'hlinkHover')]) if (e.getAttributeNS(NS.r, 'id') === id) e.remove()
      this.unlink(s.path, id)
    }
  }
  /** The words for the speaker. Plain text, a paragraph a line. */
  note(path: string, text: string) {
    let n = this.parts[path] ? [...this.parts[path].rels.values()].find((r) => r.type === 'notesSlide')?.target : this.deck.rel(path, 'notesSlide')
    if (!n) {
      if (!text) return
      const master = [...this.deck.part(this.deck.main)!.rels.values()].find((r) => r.type === 'notesMaster')?.target ?? this.notesMaster()
      n = this.free('ppt/notesSlides', 'notesSlide', 'xml')
      this.add(n, parse(`<p:notes ${XML}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`), new Map([['rId1', { target: master, type: 'notesMaster', outside: false }], ['rId2', { target: path, type: 'slide', outside: false }]]), KIND + 'notesSlide+xml')
      this.link(path, 'notesSlide', n)
    }
    const d = this.doc(n), b = kid(things(treeOf(d)).find((e) => att(deep(kids(e)[0], 'ph')[0], 'type') === 'body'), 'txBody')
    if (!b) return
    // A line that is still there keeps its looks.
    const old = kids(b).filter((p) => p.localName === 'p'), lines = text.split('\n')
    old.forEach((p) => p.remove())
    lines.forEach((l, i) => { const p = old.find((q) => plain(q) === l); if (p) { old.splice(old.indexOf(p), 1); b.append(p) } else { const q = piece(d, '<a:p/>'); if (l) { const r = piece(d, '<a:r><a:rPr/><a:t/></a:r>'); kid(r, 't')!.textContent = l; q.append(r) } void i; b.append(q) } })
  }
  private notesMaster(): string {
    const theme = this.deck.theme(this.deck.masters[0]), t = this.free('ppt/theme', 'theme', 'xml'), path = 'ppt/notesMasters/notesMaster1.xml'
    this.add(t, this.deck.doc(theme!).cloneNode(true) as Document, new Map(), 'application/vnd.openxmlformats-officedocument.theme+xml')
    this.add(path, parse(`<p:notesMaster ${XML}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr/><a:t>Notes</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:notesStyle><a:lvl1pPr><a:defRPr sz="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`), new Map([['rId1', { target: t, type: 'theme', outside: false }]]), KIND + 'notesMaster+xml')
    const d = this.doc(this.deck.main), id = this.link(this.deck.main, 'notesMaster', path), l = el(d, 'notesMasterIdLst', {}, el(d, 'notesMasterId'))
    l.firstElementChild!.setAttributeNS(NS.r, 'r:id', id); kid(d.documentElement, 'sldMasterIdLst')!.after(l)
    return path
  }
}

/** Things on their way to another slide or another file: their XML, and every part it points at. */
export interface Bundle { xml: string[]; rels: Record<string, Rel>; parts: Record<string, { xml?: string; b64?: string; type: string; rels: Record<string, Rel> }> }
const ALONE = /^(slideLayout|slideMaster|slide|notesSlide|theme|notesMaster|themeOverride)$|omments?$/i
export function gather(k: Deck, path: string, els: Element[], b64: (b: Uint8Array) => string): Bundle {
  const out: Bundle = { xml: els.map((e) => new XMLSerializer().serializeToString(e)), rels: {}, parts: {} }, used = new Set<string>(), from = k.part(path)!
  for (const e of els) for (const x of [e, ...deep(e, '*')]) for (const a of x.attributes) if (a.namespaceURI === NS.r) used.add(a.value)
  const type = new Draft(k), take = (q: string) => {
    if (q in out.parts || !k.has(q)) return
    const p = /\.(xml|vml)$/.test(q) ? k.part(q) : null; out.parts[q] = { type: type.typeOf(q), rels: {}, ...(p ? { xml: new XMLSerializer().serializeToString(p.doc) } : { b64: b64(k.bytes(q)!) }) }
    for (const [id, r] of p?.rels ?? []) if (!ALONE.test(r.type)) { out.parts[q].rels[id] = r; if (!r.outside) take(r.target) }
  }
  for (const [id, r] of from.rels) if ((used.has(id) || (r.type === 'diagramDrawing' && els.some((e) => deep(e, 'relIds').length))) && !(ALONE.test(r.type) && r.type !== 'slide')) { out.rels[id] = r; if (!r.outside && r.type !== 'slide') take(r.target) }
  return out
}
export function boxOf(x: Element | null): Box {
  const o = kid(x, 'off'), e = kid(x, 'ext')
  const n = (q: Element | null, k: string) => (+(att(q, k) ?? 0) || 0) / EMU
  return { x: n(o, 'x'), y: n(o, 'y'), w: n(e, 'cx'), h: n(e, 'cy'), rot: +(att(x, 'rot') ?? 0) / 6e4, fx: /^(1|true)$/.test(att(x, 'flipH') ?? ''), fy: /^(1|true)$/.test(att(x, 'flipV') ?? '') }
}
const whole = (n: number) => String(Math.round(n * EMU))
/** Puts a thing in a place. A group keeps the space inside it. */
export function setBox(e: Element, b: Box, inner?: Item['inner']) {
  const d = e.ownerDocument, frame = e.localName === 'graphicFrame'
  let x = frame ? kid(e, 'xfrm') : kid(props(e), 'xfrm')
  if (!x) { x = frame ? el(d, 'xfrm') : (piece(d, '<a:xfrm/>') as Element); if (frame) kids(e)[0].after(x); else props(e)!.prepend(x) }
  const set = (k: string, v: string) => { if (v && v !== '0') x!.setAttribute(k, v); else x!.removeAttribute(k) }
  set('rot', String(Math.round((((b.rot % 360) + 360) % 360) * 6e4))); set('flipH', b.fx ? '1' : ''); set('flipV', b.fy ? '1' : '')
  const put = (n: string, a: [string, string], v: [number, number]) => { let k = kid(x, n); if (!k) { k = piece(d, `<a:${n}/>`); const at = ['off', 'ext', 'chOff', 'chExt'].indexOf(n), before = kids(x).find((q) => ['off', 'ext', 'chOff', 'chExt'].indexOf(q.localName) > at); x!.insertBefore(k, before ?? null) } k.setAttribute(a[0], whole(v[0])); k.setAttribute(a[1], whole(v[1])) }
  put('off', ['x', 'y'], [b.x, b.y]); put('ext', ['cx', 'cy'], [Math.max(0, b.w), Math.max(0, b.h)])
  if (inner) { put('chOff', ['x', 'y'], [inner.x, inner.y]); put('chExt', ['cx', 'cy'], [inner.w, inner.h]) }
}
/** The words of a paragraph. */
export const plain = (p: Element): string => kids(p).map((r) => (r.localName === 'br' ? '\v' : r.localName === 'r' || r.localName === 'fld' ? kid(r, 't')?.textContent ?? '' : '')).join('')
