/** A Word or Excel file: a zip of XML parts. Parts nobody asks to change are written back as they came. */
import { unzipSync, zipSync, strFromU8, strToU8, type Zippable } from 'fflate'
import type { Bytes } from './kit'

export const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main', wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing', pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  s: 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', rel: 'http://schemas.openxmlformats.org/package/2006/relationships', ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
}
const MOST = 1 << 30

export class Package {
  files: Record<string, Uint8Array>
  order: string[]
  constructor(b: Uint8Array) {
    let sum = 0
    if (b[0] === 0xd0 && b[1] === 0xcf) throw new Error('This file is locked with a password, or it is in the old Office format from before 2007. Vein cannot edit those yet.')
    try { this.files = unzipSync(b, { filter: (f) => { sum += f.originalSize; return sum <= MOST } }) } catch { throw new Error('This file is damaged, or it is not what its name says.') }
    if (sum > MOST) throw new Error('This file is too large to edit.')
    this.order = Object.keys(this.files)
  }
  has(p: string) { return p in this.files }
  text(p: string) { return this.files[p] ? strFromU8(this.files[p]).replace(/^\ufeff/, '') : '' }
  /** Names of parts are the same in small and large letters. Some programs mix them. */
  private real(p: string): string {
    if (p in this.files) return p
    const l = p.toLowerCase()
    return this.order.find((q) => q.length === l.length && q.toLowerCase() === l) ?? p
  }
  xml(p: string): XMLDocument | null {
    if (!this.files[p]) return null
    const raw = this.files[p]
    const s = raw[0] === 0xff || raw[0] === 0xfe ? new TextDecoder(raw[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(raw) : this.text(p)
    const d = new DOMParser().parseFromString(s, 'application/xml')
    if (d.getElementsByTagName('parsererror').length) throw new Error(`A part of this file is damaged (${p}).`)
    return d
  }
  put(p: string, v: Uint8Array | string | XMLDocument) {
    if (!(p in this.files)) this.order.push(p)
    this.files[p] = v instanceof Uint8Array ? v : strToU8(typeof v === 'string' ? v : HEAD + new XMLSerializer().serializeToString(v.documentElement))
  }
  /** What a part points at: relation id to target. */
  rels(p: string): Map<string, { target: string; type: string; outside: boolean }> {
    const out = new Map<string, { target: string; type: string; outside: boolean }>(), d = this.xml(this.real(relsOf(p)))
    if (d) for (const e of kids(d.documentElement)) {
      const t = e.getAttribute('Target') ?? '', outside = e.getAttribute('TargetMode') === 'External'
      out.set(e.getAttribute('Id') ?? '', { target: outside ? t : this.real(resolve(p, t)), type: (e.getAttribute('Type') ?? '').split('/').pop()!, outside })
    }
    return out
  }
  link(p: string, type: string, target: string, outside = false): string {
    const at = this.real(relsOf(p)), d = this.xml(at) ?? new DOMParser().parseFromString(`<Relationships xmlns="${NS.rel}"/>`, 'application/xml')
    const ids = new Set(kids(d.documentElement).map((e) => e.getAttribute('Id')))
    let n = ids.size + 1
    while (ids.has('rId' + n)) n++
    const e = d.createElementNS(NS.rel, 'Relationship')
    e.setAttribute('Id', 'rId' + n); e.setAttribute('Type', type.includes('/') ? type : `${NS.r}/${type}`); e.setAttribute('Target', target)
    if (outside) e.setAttribute('TargetMode', 'External')
    d.documentElement.append(e); this.put(at, d)
    return 'rId' + n
  }
  /** Takes relations away, and the parts nothing else points at. */
  unlink(p: string, ids: string[]) {
    const d = this.xml(this.real(relsOf(p)))
    if (!d || !ids.length) return
    const all = this.rels(p), lost = new Set<string>()
    for (const e of kids(d.documentElement)) if (ids.includes(e.getAttribute('Id') ?? '')) { const r = all.get(e.getAttribute('Id')!)!; if (!r.outside) lost.add(r.target); e.remove() }
    this.put(this.real(relsOf(p)), d)
    for (const t of lost) if (this.has(t) && !this.order.some((q) => /_rels\/[^/]+\.rels$/.test(q) && [...this.rels(q.replace(/_rels\/([^/]+)\.rels$/, '$1')).values()].some((r) => r.target === t))) this.drop(t)
  }
  /** The same file, to be changed without changing this one. */
  copy(): Package { const p = Object.create(Package.prototype) as Package; p.files = { ...this.files }; p.order = [...this.order]; return p }
  /** Every part something points at, from the top. */
  reachable(): Set<string> { const out = new Set<string>(), go = (p: string) => { for (const r of this.rels(p).values()) if (!r.outside && this.has(r.target) && !out.has(r.target)) { out.add(r.target); go(r.target) } }; go(''); return out }
  setRels(p: string, all: ReadonlyMap<string, { target: string; type: string; outside: boolean }>) {
    const at = this.real(relsOf(p)), d = this.xml(at) ?? new DOMParser().parseFromString(`<Relationships xmlns="${NS.rel}"/>`, 'application/xml'), was = this.rels(p), have = new Map(kids(d.documentElement).map((e) => [e.getAttribute('Id') ?? '', e]))
    for (const [id, e] of have) if (!all.has(id)) e.remove()
    for (const [id, r] of all) {
      const e = have.get(id), o = was.get(id)
      if (e && o && o.target === r.target && o.type === r.type) continue
      const n = e ?? d.createElementNS(NS.rel, 'Relationship')
      n.setAttribute('Id', id); if (!e) n.setAttribute('Type', TYPES[r.type] ?? `${NS.r}/${r.type}`); n.setAttribute('Target', r.outside ? r.target : '/' + r.target)
      if (r.outside) n.setAttribute('TargetMode', 'External')
      if (!e) d.documentElement.append(n)
    }
    this.put(at, d)
  }
  /** What kind of thing a part is, where the file says so for this one part. */
  typeOf(p: string): string { return kids(this.xml('[Content_Types].xml')?.documentElement).find((e) => e.getAttribute('PartName')?.toLowerCase() === '/' + p.toLowerCase())?.getAttribute('ContentType') ?? '' }
  drop(p: string) {
    for (const q of [p, relsOf(p)]) if (this.has(q)) { delete this.files[q]; this.order = this.order.filter((x) => x !== q) }
    const ct = this.xml('[Content_Types].xml')!
    kids(ct.documentElement).find((e) => e.getAttribute('PartName') === '/' + p)?.remove(); this.put('[Content_Types].xml', ct)
  }
  /** Says what kind of thing a part or an ending is. */
  declare(what: { part?: string; ext?: string }, type: string) {
    const d = this.xml('[Content_Types].xml')!
    const all = kids(d.documentElement)
    if (what.ext ? all.some((e) => e.localName === 'Default' && e.getAttribute('Extension')?.toLowerCase() === what.ext) : all.some((e) => e.getAttribute('PartName') === '/' + what.part)) return
    const e = d.createElementNS(NS.ct, what.ext ? 'Default' : 'Override')
    if (what.ext) e.setAttribute('Extension', what.ext); else e.setAttribute('PartName', '/' + what.part)
    e.setAttribute('ContentType', type)
    if (what.ext) d.documentElement.prepend(e); else d.documentElement.append(e)
    this.put('[Content_Types].xml', d)
  }
  pack(): Bytes {
    const z: Zippable = {}
    for (const p of this.order) z[p] = [this.files[p], { level: /\.(png|jpe?g|gif)$/i.test(p) ? 0 : 6, mtime: new Date(2000, 0, 1) }]
    return zipSync(z) as Bytes
  }
}
const TYPES: Record<string, string> = { media: 'http://schemas.microsoft.com/office/2007/relationships/media', chartStyle: 'http://schemas.microsoft.com/office/2011/relationships/chartStyle', chartColorStyle: 'http://schemas.microsoft.com/office/2011/relationships/chartColorStyle', diagramDrawing: 'http://schemas.microsoft.com/office/2007/relationships/diagramDrawing' }
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const relsOf = (p: string) => { const i = p.lastIndexOf('/'); return `${p.slice(0, i + 1)}_rels/${p.slice(i + 1)}.rels` }
function resolve(from: string, to: string): string {
  if (to.startsWith('/')) return to.slice(1)
  const at = from.split('/').slice(0, -1)
  for (const s of to.split('/')) if (s === '..') at.pop(); else if (s !== '.') at.push(s)
  return at.join('/')
}
export const kids = (e: Element | null | undefined): Element[] => (e ? [...e.children] : [])
export const kid = (e: Element | null | undefined, name: string): Element | null => { for (const c of e?.children ?? []) if (c.localName === name) return c; return null }
export const deep = (e: Element | null | undefined, name: string): Element[] => (e ? [...e.getElementsByTagNameNS('*', name)] : [])
/** An attribute whatever prefix it carries. */
export const att = (e: Element | null | undefined, name: string): string | null => { if (!e) return null; const v = e.getAttribute(name); if (v !== null) return v; for (const a of e.attributes) if (a.localName === name) return a.value; return null }
/** Puts `c` where the order of the format wants it. */
export function place(parent: Element, c: Element, order: string[]) {
  const old = kid(parent, c.localName)
  if (old) { old.replaceWith(c); return }
  const at = order.indexOf(c.localName)
  for (const k of parent.children) { const i = order.indexOf(k.localName); if (i > at) { parent.insertBefore(c, k); return } }
  parent.append(c)
}
export const mime = (p: string) => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', tif: 'image/tiff', tiff: 'image/tiff', emf: 'image/emf', wmf: 'image/wmf' })[p.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'
