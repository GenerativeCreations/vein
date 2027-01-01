/** What writing slides back needs all over: new elements, styles of their own for what was changed, and definitions of gradients, dashes, arrows and pictures. */
import { ODF, get, type Props } from './odf'
import { kid, kids, mime, type Package } from './ooxml'
import { ARROWS, DASHED, FILLING, pct, type Attrs, type Grad } from './odlook'
import { FILMS, Ways, type SlideOrigin } from './odpin'

export type Where = 'content' | 'styles'
export const MORE: Record<string, string> = { ...ODF, script: 'urn:oasis:names:tc:opendocument:xmlns:script:1.0', drawooo: 'http://openoffice.org/2010/draw' }
/** The parts of a style, in the order they have to be in. */
const ORDER = ['page-layout-properties', 'drawing-page-properties', 'table-properties', 'table-column-properties', 'table-row-properties', 'table-cell-properties', 'graphic-properties', 'paragraph-properties', 'text-properties']
export type Edits = Partial<Record<'graphic' | 'paragraph' | 'text' | 'drawing-page' | 'table-cell' | 'table-column' | 'table-row', Attrs>>
/** Theme names that no longer hold once the color next to them changes. */
const NAMED: [string, string][] = [['fo:color', 'loext:char-complex-color'], ['draw:fill-color', 'loext:fill-complex-color'], ['svg:stroke-color', 'loext:stroke-complex-color']]
export const diff = (now: Props, was: Props): Props | null => { const o: Props = {}; let any = false; for (const [k, v] of Object.entries(now)) if (was[k] !== v) { o[k] = v; any = true } return any ? o : null }

export class Base {
  d: XMLDocument; s: XMLDocument; zip: Package; ways: Ways
  /** The element in the new file for one of the old. */
  copies = new Map<Element, Element>()
  private taken = new Set<string>(); private made = new Map<string, string>(); private autos: Record<Where, Map<string, Element>> = { content: new Map(), styles: new Map() }
  protected gone = new Set<string>(); private files: [string, string][] = []
  constructor(protected o: SlideOrigin, protected lost: Set<string>) {
    this.zip = o.odf.zip.copy(); this.ways = new Ways(o.odf)
    const twin = (a: XMLDocument): XMLDocument => { const b = a.cloneNode(true) as XMLDocument, go = (m: Element, n: Element) => { this.copies.set(m, n); let c = m.firstElementChild, e = n.firstElementChild; while (c && e) { go(c, e); c = c.nextElementSibling; e = e.nextElementSibling } }; go(a.documentElement, b.documentElement); return b }
    this.d = twin(o.odf.content); this.s = o.odf.styles ? twin(o.odf.styles) : new DOMParser().parseFromString('<office:document-styles xmlns:office="' + ODF.office + '" office:version="1.3"/>', 'application/xml')
    for (const [w, doc] of [['content', this.d], ['styles', this.s]] as const) for (const part of kids(doc.documentElement)) if (/^office:(automatic-)?styles$/.test(part.nodeName)) for (const e of kids(part)) { const n = get(e, 'style:name') || get(e, 'draw:name'); if (!n) continue; this.taken.add(n); if (part.nodeName === 'office:automatic-styles' && e.nodeName === 'style:style') this.autos[w].set(get(e, 'style:family') + '/' + n, e) }
  }

  // ---- elements

  el(n: string, a: Attrs = {}, ...inside: (Element | string | null)[]): Element { const e = this.d.createElementNS(MORE[n.split(':')[0]], n); this.put(e, a); e.append(...inside.filter((x): x is Element | string => x !== null)); return e }
  set(e: Element, k: string, v: string | number | null | undefined) { const [p, l] = k.split(':'); if (v === null || v === undefined) e.removeAttributeNS(MORE[p], l); else e.setAttributeNS(MORE[p], k, String(v)) }
  put(e: Element, a: Attrs) { for (const [k, v] of Object.entries(a)) if (v !== undefined) this.set(e, k, v) }
  fresh(stem: string) { let i = 1; while (this.taken.has(stem + i)) i++; this.taken.add(stem + i); return stem + i }
  claim(n: string) { this.taken.add(n) }
  isTaken(n: string) { return this.taken.has(n) }
  /** A part of the file with styles or such, made where it is not there yet. */
  part(w: Where, name: string): Element {
    const root = (w === 'content' ? this.d : this.s).documentElement, had = kids(root).find((e) => e.nodeName === name); if (had) return had
    const order = ['office:scripts', 'office:font-face-decls', 'office:styles', 'office:automatic-styles', 'office:master-styles', 'office:body'], e = this.el(name), at = order.indexOf(name); root.insertBefore(e, kids(root).find((k) => order.indexOf(k.nodeName) > at) ?? null); return e
  }

  // ---- styles

  /** A style like the one named, with something else about it. What is null is taken away. */
  other(w: Where, family: string, base: string, edits: Edits, stem: string, parent?: string): string {
    const key = JSON.stringify([w, family, base, edits, parent]), had = this.made.get(key); if (had) return had
    const old = this.autos[w].get(family + '/' + base), s = old ? (old.cloneNode(true) as Element) : this.el('style:style', { 'style:family': family, 'style:parent-style-name': parent ?? (base || null) }), name = this.fresh(stem)
    this.set(s, 'style:name', name); if (parent !== undefined) this.set(s, 'style:parent-style-name', parent || null); this.dress(s, edits, w)
    this.part(w, 'office:automatic-styles').append(s); this.autos[w].set(family + '/' + name, s); this.made.set(key, name); return name
  }
  dress(s: Element, edits: Edits, w: Where) {
    for (const [k, v] of Object.entries(edits)) {
      if (!v || !Object.keys(v).length) continue; const n = k + '-properties'; let e = kid(s, n)
      if (!e) { e = this.el('style:' + n); s.insertBefore(e, kids(s).find((x) => ORDER.indexOf(x.localName) > ORDER.indexOf(n)) ?? null) }
      for (const [q, x] of Object.entries(v)) {
        if (q === '@tabs') { kids(e).filter((c) => c.nodeName === 'style:tab-stops').forEach((c) => c.remove()); if (x) e.prepend(this.el('style:tab-stops', {}, ...String(x).split(';').map((t) => { const [at, kind] = t.split(' '); return this.el('style:tab-stop', { 'style:position': at, 'style:type': kind === 'left' ? null : kind, 'style:char': kind === 'char' ? '.' : null }) }))); continue }
        const f = /^@font(-asian|-complex)?$/.exec(q); if (f) { const z = f[1] ?? ''; for (const c of [`fo:font-family`, `style:font-family-generic`, 'style:font-pitch', 'style:font-style-name']) this.set(e, c === 'fo:font-family' && z ? 'style:font-family' + z : c + (c === 'fo:font-family' ? '' : z), null); this.set(e, 'style:font-name' + z, this.face(String(x), w)); continue }
        if (q[0] === '@') continue
        this.set(e, q, x); const c = NAMED.find((c2) => c2[0] === q); if (c) kids(e).filter((y) => y.nodeName === c[1]).forEach((y) => y.remove())
      }
    }
  }
  private faces = new Map<string, string>()
  /** The name the file has for a font. */
  face(font: string, w: Where): string {
    const key = w + font, had = this.faces.get(key); if (had) return had; const box = this.part(w, 'office:font-face-decls'), all = kids(box), bare = (s: string) => s.replace(/['"]/g, '').trim(), old = all.find((e) => bare(get(e, 'svg:font-family')) === font)
    let name = get(old, 'style:name'); if (!old) { name = font; for (let i = 1; all.some((e) => get(e, 'style:name') === name); i++) name = font + i; box.append(this.el('style:font-face', { 'style:name': name, 'svg:font-family': /[^\w-]/.test(font) ? `'${font.replace(/'/g, '')}'` : font })) }
    this.faces.set(key, name); return name
  }
  span(w: Where, t: Props): string { return this.other(w, 'text', '', { text: t }, 'T') }

  // ---- definitions

  private defs = new Map<string, string>()
  private define(kind: string, sign: string, make: (name: string) => Element): string { const key = kind + sign, had = this.defs.get(key); if (had) return had; const n = this.fresh('Vein_' + kind + '_'), e = make(n); this.part('styles', 'office:styles').append(e); this.defs.set(key, n); return n }
  /** What has to be defined apart from the thing that uses it gets its definition here. */
  settle(v: Props): Attrs {
    const o: Attrs = {}, filled = Object.keys(v).some((k) => FILLING.includes(k) || /^@(grad|image|hatch)$/.test(k)); if (filled) for (const k of FILLING) o[k] = null
    for (const [k, x] of Object.entries(v)) if (k[0] !== '@') o[k] = x
    if (v['@grad']) {
      const g = JSON.parse(v['@grad']) as Grad, place: Attrs = { 'draw:style': g.style, ...(g.style === 'linear' ? {} : { 'draw:cx': pct(g.cx), 'draw:cy': pct(g.cy) }), 'draw:angle': g.angle + 'deg', 'draw:border': '0%' }
      o['draw:fill-gradient-name'] = this.define('gradient', v['@grad'], (n) => this.el('draw:gradient', { 'draw:name': n, ...place, 'draw:start-color': g.stops[0].c, 'draw:end-color': g.stops.at(-1)!.c, 'draw:start-intensity': '100%', 'draw:end-intensity': '100%' }, ...g.stops.map((s) => this.el('loext:gradient-stop', { 'svg:offset': s.at, 'loext:color-type': 'rgb', 'loext:color-value': s.c }))))
      if (g.stops.some((s) => s.a < 1)) { if (g.stops.every((s) => s.a === g.stops[0].a)) o['draw:opacity'] = pct(g.stops[0].a); else o['draw:opacity-name'] = this.define('opacity', v['@grad'], (n) => this.el('draw:opacity', { 'draw:name': n, ...place, 'draw:start': pct(g.stops[0].a), 'draw:end': pct(g.stops.at(-1)!.a) }, ...g.stops.map((s) => this.el('loext:opacity-stop', { 'svg:offset': s.at, 'svg:stop-opacity': s.a })))) } else o['draw:opacity'] = '100%'
    }
    if (v['@image']) o['draw:fill-image-name'] = this.define('image', v['@image'], (n) => this.el('draw:fill-image', { 'draw:name': n, 'xlink:href': this.picture(v['@image']), 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad' }))
    if (v['@hatch']) o['draw:fill-hatch-name'] = this.define('hatch', v['@hatch'], (n) => { const [style, color, gap, turn] = v['@hatch'].split(' '); return this.el('draw:hatch', { 'draw:name': n, 'draw:style': style, 'draw:color': color, 'draw:distance': gap, 'draw:rotation': turn + 'deg' }) })
    if (v['@dash']) o['draw:stroke-dash'] = this.define('dash', v['@dash'], (n) => { const [n1, l1, n2, l2, gap] = DASHED[v['@dash']] ?? ((p: [number, number][]) => [p.length, p[0]?.[0] ?? 1, 0, 1, p[0]?.[1] ?? 1])(v['@dash'].split(' ').map((q) => q.split(',').map(Number) as [number, number])); return this.el('draw:stroke-dash', { 'draw:name': n, 'draw:style': 'rect', 'draw:dots1': n1, 'draw:dots1-length': pct(l1), ...(n2 ? { 'draw:dots2': n2, 'draw:dots2-length': pct(l2) } : {}), 'draw:distance': pct(gap) }) }); else if (v['@dash'] === '') o['draw:stroke-dash'] = null
    for (const k of ['start', 'end']) { const x = v['@' + k]; if (x === undefined) continue; if (!x) { o['draw:marker-' + k] = ''; continue } const [kind, wide] = x.split(' '), a = ARROWS[kind] ?? ARROWS.triangle; o['draw:marker-' + k] = this.arrow(a); o[`draw:marker-${k}-width`] = wide; o[`draw:marker-${k}-center`] = String(a[3]) }
    if (v['@vert'] !== undefined) o['loext:writing-mode'] = v['@vert'] || 'lr-tb'
    return o
  }
  private arrow([n, box, d]: (typeof ARROWS)[string]): string { const name = 'Vein_20_' + n, all = this.part('styles', 'office:styles'); if (!kids(all).some((e) => e.nodeName === 'draw:marker' && get(e, 'draw:name') === name)) all.append(this.el('draw:marker', { 'draw:name': name, 'draw:display-name': 'Vein ' + n, 'svg:viewBox': box, 'svg:d': d })); return name }

  // ---- files inside

  /** Brings a file of the PowerPoint side in, or says where it has been all along. */
  /** Pictures in two colors that were painted anew, and those that wait for it. */
  dyes = new Map<string, Uint8Array>(); undyed = new Set<string>()
  picture(part: string): string {
    const [from, ...two] = part.split('>'); if (two.length) { const b = this.dyes.get(part); if (b) return this.lent.get(part) ?? this.lend(from, b, part); this.undyed.add(part); return this.picture(from) }
    return this.o.media.get(part) ?? this.lent.get(part) ?? this.lend(part, this.fileOf(part) ?? new Uint8Array())
  }
  protected fileOf(_part: string): Uint8Array | null { return null }
  private lent = new Map<string, string>()
  lend(part: string, b: Uint8Array, key = part): string { const ext = part.split('.').pop()!.toLowerCase(), film = ext in FILMS, dir = film ? 'Media' : 'Pictures'; let i = 1; while (this.zip.has(`${dir}/vein${i}.${ext}`)) i++; const p = `${dir}/vein${i}.${ext}`; this.file(p, b, FILMS[ext] ?? mime('a.' + ext)); this.lent.set(key, p); return p }
  file(p: string, b: Uint8Array | string, type: string) { this.zip.put(p, b); this.files.push([p, type]) }
  say(p: string, type: string) { this.files.push([p, type]) }
  room(): string { let i = 1; while (this.zip.order.some((p) => p.startsWith(`Object ${i}/`) || p === `Object ${i}`)) i++; return 'Object ' + i }
  typeOf(path: string): string { const M = 'META-INF/manifest.xml'; return this.zip.has(M) ? get(kids(this.zip.xml(M)!.documentElement).find((e) => get(e, 'manifest:full-path') === path) ?? null, 'manifest:media-type') : '' }
  /** Writes the parts back. Files inside that nothing points at any more go, so that what was deleted is gone. */
  finish() {
    const H = '<?xml version="1.0" encoding="UTF-8"?>\n', x = (d: XMLDocument) => H + new XMLSerializer().serializeToString(d.documentElement), a = x(this.d), b = x(this.s), was = this.o.odf.zip.text('content.xml') + this.o.odf.zip.text('styles.xml')
    this.zip.put('content.xml', a); this.zip.put('styles.xml', b); const now = a + b, top = (p: string) => (/^(Object \d+|Obj[^/]*)(?=\/)/.exec(p)?.[0] ?? p), names = (p: string) => [p, encodeURI(p), p.replace(/&/g, '&amp;')], used = (t: string, p: string) => names(p).some((n) => t.includes(n + '"') || t.includes(n + '/"'))
    for (const p of [...this.zip.order]) { if (/^(META-INF|Configurations2|Thumbnails|Basic|Scripts|Dialogs)\//.test(p) || !p.includes('/')) continue; const q = top(p.replace(/^ObjectReplacements\//, '')) ; if (this.gone.has(p) || (used(was, q) && !used(now, q))) { delete this.zip.files[p]; this.zip.order = this.zip.order.filter((x) => x !== p); this.gone.add(p); if (p.startsWith(q + '/')) this.gone.add(q + '/') } }
    const M = 'META-INF/manifest.xml'; if (!this.files.length && !this.gone.size) return; const m = this.zip.has(M) ? this.zip.xml(M)! : null; if (!m) return
    const list = new Map(kids(m.documentElement).map((e) => [get(e, 'manifest:full-path'), e])); for (const p of this.gone) { list.get(p)?.remove(); list.delete(p) }
    for (const [p, t] of this.files) if (!list.has(p)) { const e = m.createElementNS(ODF.manifest, 'manifest:file-entry'); e.setAttributeNS(ODF.manifest, 'manifest:full-path', p); e.setAttributeNS(ODF.manifest, 'manifest:media-type', t); m.documentElement.append(e); list.set(p, e) }
    this.zip.put(M, H + new XMLSerializer().serializeToString(m.documentElement))
  }
}
