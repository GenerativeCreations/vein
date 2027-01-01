/** What lies over the cells of a sheet: pictures, charts, text boxes and shapes, to and from Excel's drawing parts. */
import { Package, NS, att, deep, kid, kids, mime } from './ooxml'
import { shown } from './meta'
import { read, write, EMPTY, type Cell, type Chart, type Data } from './chart'

const XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing', CHART = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
const EMU = 9525
interface Spot { row: number; rowOffset: number; column: number; columnOffset: number }
/** One line of text in a shape. */
export interface Line { t: string; size?: number; bold?: boolean; italic?: boolean; color?: string; align?: string }
/** A part of a shape, with its place inside the whole from 0 to 1. */
export interface Part { x: number; y: number; w: number; h: number; form: 'box' | 'round' | 'oval' | 'line' | 'picture' | 'note'; fill?: string; line?: string; width?: number; src?: string; lines?: Line[]; middle?: string; flip?: boolean }
export interface Extra { /** One of Excel's old controls: a check box, a button. It is drawn, not changed. */ control?: string; chart?: Chart; /** How many row and column moves the places in `chart` already know of. */ at?: number; parts?: Part[]; /** It is a copy of this one, and is saved with all that one has. */ like?: string }
export interface Float {
  unitId: string; subUnitId: string; drawingId: string; drawingType: number; anchorType: string; componentKey?: string; allowTransform?: boolean; data?: Extra; source?: string; imageSourceType?: string; srcRect?: object
  transform: { left: number; top: number; width: number; height: number; angle?: number; flipX?: boolean; flipY?: boolean }
  axisAlignSheetTransform: { from: Spot; to: Spot }
}
export type Floats = Record<string, { data: Record<string, Float>; order: string[] }>
export interface Sizes { col(i: number): number; row(i: number): number }

/** What a sheet has to know to read and write its drawings. */
export interface Setting {
  pack: Package
  color(e: Element | null | undefined): string | null
  place(f: string): string | null
  formula(place: string): string
  look(d: Data): Cell[]
  /** A drawing as it stands in the file. */
  origin(id: string): { e: Element; path: string; pack: Package; was: { spot: string; in: string } } | null
}
const sum = (n: number, size: (i: number) => number) => { let s = 0; for (let i = 0; i < n; i++) s += size(i); return s }

/** The place of a box in pixels as a cell and a distance into it. */
export function spotAt(x: number, y: number, z: Sizes): Spot {
  const go = (v: number, size: (i: number) => number, most: number): [number, number] => { let i = 0; v = Math.max(0, v); while (i < most && v >= size(i)) v -= size(i++); return [i, v] }
  const [column, columnOffset] = go(x, z.col, 16383), [row, rowOffset] = go(y, z.row, 1048575)
  return { row, rowOffset, column, columnOffset }
}

/** The thing inside an anchor of a drawing. */
export const insideOf = (a0: Element | undefined): Element | null => { const a = a0?.localName === 'AlternateContent' ? deep(a0, 'twoCellAnchor')[0] ?? deep(a0, 'oneCellAnchor')[0] ?? deep(a0, 'absoluteAnchor')[0] : a0; return kids(a).find((e) => /^(pic|graphicFrame|sp|cxnSp|grpSp|AlternateContent)$/.test(e.localName)) ?? null }
export function readFloats(path: string, sheet: string, at: Setting, z: Sizes): { data: Record<string, Float>; order: string[] } {
  const out: { data: Record<string, Float>; order: string[] } = { data: {}, order: [] }, d = at.pack.xml(path)
  if (!d) return out
  const rels = at.pack.rels(path)
  kids(d.documentElement).forEach((a0, i) => {
    // Newer things come in two versions. The first one we can show counts.
    const a = a0.localName === 'AlternateContent' ? deep(a0, 'twoCellAnchor')[0] ?? deep(a0, 'oneCellAnchor')[0] ?? deep(a0, 'absoluteAnchor')[0] : a0
    if (!a || !/Anchor$/.test(a.localName)) return
    const n = (e: Element | null, k: string) => +(kid(e, k)?.textContent ?? 0), spot = (e: Element | null): Spot => ({ row: n(e, 'row'), rowOffset: Math.min(n(e, 'rowOff') / EMU, z.row(n(e, 'row'))), column: n(e, 'col'), columnOffset: Math.min(n(e, 'colOff') / EMU, z.col(n(e, 'col'))) })
    const xy = (s: Spot) => [sum(s.column, z.col) + s.columnOffset, sum(s.row, z.row) + s.rowOffset]
    let left = 0, top = 0, width = 0, height = 0, from: Spot, to: Spot
    const ext = kid(a, 'ext'), body = kids(a).find((e) => /^(pic|graphicFrame|sp|cxnSp|grpSp|AlternateContent)$/.test(e.localName))
    if (!body) return
    if (a.localName === 'absoluteAnchor') { const p = kid(a, 'pos'); left = +(att(p, 'x') ?? 0) / EMU; top = +(att(p, 'y') ?? 0) / EMU } else [left, top] = xy(spot(kid(a, 'from')))
    if (a.localName === 'twoCellAnchor') { const [r, b] = xy(spot(kid(a, 'to'))); width = r - left; height = b - top } else { width = +(att(ext, 'cx') ?? 0) / EMU; height = +(att(ext, 'cy') ?? 0) / EMU }
    from = a.localName === 'absoluteAnchor' ? spotAt(left, top, z) : spot(kid(a, 'from')); to = a.localName === 'twoCellAnchor' ? spot(kid(a, 'to')) : spotAt(left + width, top + height, z)
    if (deep(body, 'cNvPr')[0] && att(deep(body, 'cNvPr')[0], 'hidden') === '1') return
    const as = att(a, 'editAs'), id = `${sheet}-f${i}`, xf = deep(body, 'xfrm')[0]
    const f: Float = { unitId: 'book', subUnitId: sheet, drawingId: id, drawingType: 8, anchorType: a.localName === 'absoluteAnchor' || as === 'absolute' ? '2' : a.localName === 'oneCellAnchor' || as === 'oneCell' ? '0' : '1', transform: { left, top, width: Math.max(1, width), height: Math.max(1, height), angle: +(att(xf, 'rot') ?? 0) / 60000 || 0, flipX: att(xf, 'flipH') === '1', flipY: att(xf, 'flipV') === '1' }, axisAlignSheetTransform: { from, to } }
    const cref = deep(a, 'chart').find((e) => e.namespaceURI === CHART && att(e, 'id')), blip = body.localName === 'pic' ? deep(body, 'blip')[0] : null
    if (cref) {
      const p = rels.get(att(cref, 'id')!)?.target, x = p ? at.pack.xml(p) : null
      if (!x) return
      Object.assign(f, { componentKey: 'vein-float', allowTransform: true, data: { chart: read(x.documentElement, at.place, (e) => at.color(e)), at: 0 } })
    } else if (blip && !deep(body, 'grayscl').length && !kid(kid(body, 'spPr'), 'ln') && !kid(kid(body, 'spPr'), 'effectLst') && picture(at.pack, rels.get(att(blip, 'embed') ?? '')?.target)) {
      const src = picture(at.pack, rels.get(att(blip, 'embed') ?? '')!.target)!, r = deep(body, 'srcRect')[0], cut = (k: string) => +(att(r, k) ?? 0) / 1e5
      f.drawingType = 0; f.source = src; f.imageSourceType = 'BASE64'
      if (r?.attributes.length) { const w = width / Math.max(0.01, 1 - cut('l') - cut('r')), h = height / Math.max(0.01, 1 - cut('t') - cut('b')); f.srcRect = { left: cut('l') * w, top: cut('t') * h, right: cut('r') * w, bottom: cut('b') * h } }
    } else Object.assign(f, { componentKey: 'vein-float', allowTransform: true, data: { parts: partsOf(body, at, rels) } })
    out.data[id] = f; out.order.push(id)
  })
  return out
}
function picture(pack: Package, p: string | undefined): string | null {
  if (!p || !pack.has(p)) return null
  const m = mime(p)
  if (!/png|jpeg|gif|bmp|webp|svg/.test(m)) return shown(pack.files[p], p) || null
  const b = pack.files[p]
  let s = ''
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768))
  return `data:${m};base64,${btoa(s)}`
}
/** Excel's old controls and the pictures of embedded things: they are in the sheet's old drawing. */
export function readControls(pack: Package, path: string, sheet: string, z: Sizes): { data: Record<string, Float>; order: string[] } {
  const out: { data: Record<string, Float>; order: string[] } = { data: {}, order: [] }, d = pack.has(path) ? pack.xml(path) : null
  for (const e of kids(d?.documentElement)) {
    const c = kid(e, 'ClientData'), kind = att(c, 'ObjectType')
    if (!c || !kind || kind === 'Note' || /visibility:\s*hidden/.test(e.getAttribute('style') ?? '')) continue
    const n = (kid(c, 'Anchor')?.textContent ?? '').split(',').map((v) => parseInt(v))
    if (n.length < 8 || n.some(isNaN)) continue
    const at = (col: number, dx: number, row: number, dy: number): [number, number, Spot] => { const s = { column: col, columnOffset: Math.min(dx, z.col(col)), row, rowOffset: Math.min(dy, z.row(row)) }; return [sum(col, z.col) + s.columnOffset, sum(row, z.row) + s.rowOffset, s] }
    const a = at(n[0], n[1], n[2], n[3]), b = at(n[4], n[5], n[6], n[7]), id = `${sheet}-k${(e.getAttribute('id') ?? '') || out.order.length}`
    out.data[id] = { unitId: 'book', subUnitId: sheet, drawingId: id, drawingType: 8, anchorType: '1', componentKey: 'vein-float', allowTransform: false, data: { control: e.getAttribute('id') ?? '' }, transform: { left: a[0], top: a[1], width: Math.max(1, b[0] - a[0]), height: Math.max(1, b[1] - a[1]) }, axisAlignSheetTransform: { from: a[2], to: b[2] } }
    out.order.push(id)
  }
  return out
}
/** Shapes, drawn roughly: their form, colors and words. */
function partsOf(body: Element, at: Setting, rels: ReturnType<Package['rels']>): Part[] {
  const out: Part[] = [], num = (e: Element | null, k: string) => +(att(e, k) ?? 0)
  const go = (e: Element, x: number, y: number, w: number, h: number) => {
    const sp = kid(e, 'spPr') ?? kid(e, 'grpSpPr'), xf = kid(sp, 'xfrm') ?? kid(e, 'xfrm')
    if (e.localName === 'AlternateContent') { const c = deep(e, 'Fallback')[0] ?? kids(e)[0]; for (const k of kids(c)) go(k, x, y, w, h); return }
    if (e.localName === 'grpSp') {
      const o = kid(xf, 'chOff'), c = kid(xf, 'chExt'), cw = num(c, 'cx') || 1, chh = num(c, 'cy') || 1
      for (const k of kids(e)) if (/^(pic|sp|cxnSp|grpSp|graphicFrame)$/.test(k.localName)) { const q = kid(kid(k, 'spPr') ?? kid(k, 'grpSpPr'), 'xfrm') ?? kid(k, 'xfrm'); go(k, x + ((num(kid(q, 'off'), 'x') - num(o, 'x')) / cw) * w, y + ((num(kid(q, 'off'), 'y') - num(o, 'y')) / chh) * h, (num(kid(q, 'ext'), 'cx') / cw) * w, (num(kid(q, 'ext'), 'cy') / chh) * h) }
      return
    }
    const style = kid(e, 'style'), ln = kid(sp, 'ln'), geo = att(kid(sp, 'prstGeom'), 'prst') ?? 'rect', none = (q: Element | null) => !!kid(q, 'noFill'), first = (q: Element | null) => at.color(kids(q)[0])
    const fill = none(sp) ? undefined : first(kid(sp, 'solidFill')) ?? (kid(sp, 'gradFill') ? at.color(kids(deep(kid(sp, 'gradFill'), 'gs')[0])[0]) : null) ?? (kid(style, 'fillRef') && att(kid(style, 'fillRef'), 'idx') !== '0' ? first(kid(style, 'fillRef')) : null) ?? undefined
    const line = none(ln) ? undefined : first(kid(ln, 'solidFill')) ?? (kid(style, 'lnRef') && att(kid(style, 'lnRef'), 'idx') !== '0' ? first(kid(style, 'lnRef')) : null) ?? undefined
    const p: Part = { x, y, w, h, form: e.localName === 'cxnSp' || /line|connector/i.test(geo) ? 'line' : /ellipse/i.test(geo) ? 'oval' : /round/i.test(geo) ? 'round' : 'box', fill, line, width: +(att(ln, 'w') ?? 9525) / EMU, flip: att(xf, 'flipV') === '1' !== (att(xf, 'flipH') === '1') }
    if (e.localName === 'pic') { const src = picture(at.pack, rels.get(att(deep(e, 'blip')[0], 'embed') ?? '')?.target); p.form = src ? 'picture' : 'note'; if (src) p.src = src; else p.lines = [{ t: 'A picture in a format only Windows programs draw. It stays in the file.' }] }
    if (e.localName === 'graphicFrame') { p.form = 'note'; p.lines = [{ t: 'Excel draws this. It stays in the file as it is.' }] }
    const tb = kid(e, 'txBody'), base = first(kid(style, 'fontRef')) ?? undefined
    if (tb) {
      p.middle = ({ ctr: 'center', b: 'flex-end' } as Record<string, string>)[att(kid(tb, 'bodyPr'), 'anchor') ?? ''] ?? 'flex-start'
      p.lines = kids(tb).filter((q) => q.localName === 'p').map((q) => { const r = kid(kid(q, 'r'), 'rPr'); return { t: kids(q).map((k) => (k.localName === 'br' ? '\n' : k.localName === 'r' || k.localName === 'fld' ? kid(k, 't')?.textContent ?? '' : '')).join(''), size: +(att(r, 'sz') ?? 1100) / 100, bold: att(r, 'b') === '1', italic: att(r, 'i') === '1', color: first(kid(r, 'solidFill')) ?? base, align: ({ ctr: 'center', r: 'right', just: 'justify' } as Record<string, string>)[att(kid(q, 'pPr'), 'algn') ?? ''] } })
    }
    out.push(p)
  }
  go(body, 0, 0, 1, 1)
  return out
}

/** A shape of the file with another color, line or words. What nobody changed about it stays. */
export function redo(e: Element, p: Part, at: Setting) {
  const sp = /^(sp|cxnSp)$/.test(e.localName) ? e : deep(e, 'sp')[0] ?? deep(e, 'cxnSp')[0], pr = kid(sp, 'spPr'), d = e.ownerDocument, el = (n: string, a: Record<string, string | number> = {}) => { const k = d.createElementNS(NS.a, 'a:' + n); for (const [x, y] of Object.entries(a)) k.setAttribute(x, String(y)); return k }
  if (!sp || !pr) return
  const ink = (c: string | undefined) => { if (!c) return el('noFill'); const s = el('solidFill'); s.append(el('srgbClr', { val: c.replace('#', '').toUpperCase() })); return s }, FILLS = /^(noFill|solidFill|gradFill|blipFill|pattFill|grpFill)$/
  const was = partsOf(sp, at, new Map())[0]
  if (!was || JSON.stringify(was) === JSON.stringify(p)) return
  if (p.form !== 'line' && was.fill !== p.fill) { kids(pr).filter((k) => FILLS.test(k.localName)).forEach((k) => k.remove()); const g = kid(pr, 'prstGeom') ?? kid(pr, 'custGeom') ?? kid(pr, 'xfrm'); if (g) g.after(ink(p.fill)); else pr.prepend(ink(p.fill)) }
  if (was.line !== p.line || was.width !== p.width) {
    let ln = kid(pr, 'ln')
    if (!ln) { ln = el('ln'); const g = kids(pr).filter((k) => FILLS.test(k.localName) || /^(xfrm|prstGeom|custGeom)$/.test(k.localName)).at(-1); if (g) g.after(ln); else pr.prepend(ln) }
    if (p.width) ln.setAttribute('w', String(Math.round(p.width * EMU)))
    kids(ln).filter((k) => FILLS.test(k.localName)).forEach((k) => k.remove()); ln.prepend(ink(p.line))
  }
  const tb = kid(sp, 'txBody'), ps = kids(tb).filter((k) => k.localName === 'p'), L = p.lines ?? []
  if (!tb || JSON.stringify(was.lines) === JSON.stringify(L)) return
  L.forEach((l, i) => {
    let q = ps[i]
    const o = was.lines?.[i]
    if (!q) { q = (ps.at(-1)?.cloneNode(true) as Element | undefined) ?? el('p'); kids(q).forEach((k) => { if (/^(r|br|fld)$/.test(k.localName) && k !== kid(q, 'r')) k.remove() }); tb.append(q) }
    if (!o || o.t !== l.t) { let r = kid(q, 'r'); if (!r) { r = el('r'); r.append(el('t')); const end = kid(q, 'endParaRPr'); if (end) q.insertBefore(r, end); else q.append(r) } kids(q).forEach((k) => { if (/^(r|br|fld)$/.test(k.localName) && k !== r) k.remove() }); kid(r, 't')!.textContent = l.t }
    if (o && (o.size !== l.size || o.bold !== l.bold || o.italic !== l.italic || o.color !== l.color)) for (const r of kids(q).filter((k) => k.localName === 'r')) {
      let rp = kid(r, 'rPr'); if (!rp) { rp = el('rPr'); r.prepend(rp) }
      if (o.size !== l.size && l.size) rp.setAttribute('sz', String(Math.round(l.size * 100)))
      if (o.bold !== l.bold) rp.setAttribute('b', l.bold ? '1' : '0')
      if (o.italic !== l.italic) rp.setAttribute('i', l.italic ? '1' : '0')
      if (o.color !== l.color && l.color) { kids(rp).filter((k) => FILLS.test(k.localName)).forEach((k) => k.remove()); const ln = kid(rp, 'ln'); if (ln) ln.after(ink(l.color)); else rp.prepend(ink(l.color)) }
    }
    if (o && o.align !== l.align) { let pp = kid(q, 'pPr'); if (!pp) { pp = el('pPr'); q.prepend(pp) } pp.setAttribute('algn', { center: 'ctr', right: 'r', justify: 'just' }[l.align ?? ''] ?? 'l') }
  })
  ps.slice(L.length).forEach((k) => k.remove())
  if (was.middle !== p.middle) kid(tb, 'bodyPr')?.setAttribute('anchor', { center: 'ctr', 'flex-end': 'b' }[p.middle ?? ''] ?? 't')
}

/** What of a drawing can differ from the file. */
const mark = (f: Float) => { const t = f.transform, a = f.axisAlignSheetTransform, r = (n = 0) => Math.round(n), s = (q: Spot) => [q.column, r(q.columnOffset), q.row, r(q.rowOffset)]; return JSON.stringify([f.anchorType, f.anchorType === '2' ? [r(t.left), r(t.top), r(t.width), r(t.height)] : f.anchorType === '1' ? [s(a.from), s(a.to)] : [s(a.from), r(t.width), r(t.height)], r(t.angle), !!t.flipX, !!t.flipY]) }
const inside = (f: Float) => JSON.stringify([f.data?.chart ?? null, f.data?.parts ?? null, f.source ? f.source.length + f.source.slice(-64) : null])
export const markAll = (f: Floats[string] | undefined) => new Map((f?.order ?? []).filter((id) => f!.data[id] && f!.data[id].data?.control === undefined).map((id) => [id, { spot: mark(f!.data[id]), in: inside(f!.data[id]) }]))
export type Marks = ReturnType<typeof markAll>

/** A part of its own with the same content, and with its own copies of what only it uses. Answers its path. */
function twin(to: Package, from: Package, p: string, deepness = 0): string {
  const m = /^(.*?)(\d*)(\.[^.]+)$/.exec(p)!; let n = 1; while (to.has(m[1] + n + m[3]) || from.has(m[1] + n + m[3])) n++
  const q = m[1] + n + m[3]; to.put(q, from.files[p]); const t = from.typeOf(p); if (t) to.declare({ part: q }, t)
  const rels = from.rels(p); if (rels.size) to.setRels(q, new Map([...rels].map(([id, r]) => [id, r.outside || !from.has(r.target) || /^(image|media)$/.test(r.type) || deepness > 3 ? r : { ...r, target: twin(to, from, r.target, deepness + 1) }])))
  return q
}
/** Writes the drawings of a sheet that changed. Answers the path of the drawing part when one had to be made. */
export function writeFloats(path: string, was: Marks, now: Floats[string] | undefined, at: Setting, chartOf: (e: Extra) => Chart): string | null {
  const list = (now?.order ?? []).map((id) => now!.data[id]).filter((f) => f && f.data?.control === undefined), next = markAll(now)
  if (JSON.stringify([...was]) === JSON.stringify([...next])) return null
  const pack = at.pack, fresh = !path
  if (!path) { let n = 1; while (pack.has(`xl/drawings/drawing${n}.xml`)) n++; path = `xl/drawings/drawing${n}.xml`; pack.put(path, `<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"/>`); pack.declare({ part: path }, 'application/vnd.openxmlformats-officedocument.drawing+xml') }
  const d = pack.xml(path)!, root = d.documentElement, old = kids(root), el = (n: string, a: Record<string, string | number> = {}, ...k: (Element | null)[]) => { const [p, l] = n.split(':'), e = d.createElementNS(p === 'xdr' ? XDR : p === 'c' ? CHART : NS.a, n); for (const [x, y] of Object.entries(a)) e.setAttribute(x, String(y)); for (const c of k) if (c) e.append(c); return e }
  const word = (n: string, v: number) => { const e = el(n); e.textContent = String(Math.round(v)); return e }
  const spot = (n: string, s: Spot) => el('xdr:' + n, {}, word('xdr:col', s.column), word('xdr:colOff', s.columnOffset * EMU), word('xdr:row', s.row), word('xdr:rowOff', s.rowOffset * EMU))
  const index = (id: string) => { const m = /-f(\d+)$/.exec(id); return m && was.has(id) ? old[+m[1]] : undefined }
  let ids = Math.max(1, ...deep(root, 'cNvPr').map((e) => +(att(e, 'id') ?? 0)))
  const gone = [...was.keys()].filter((id) => !next.has(id)).map(index).filter(Boolean) as Element[]
  if (gone.length) {
    const used = (e: Element) => [e, ...deep(e, '*')].flatMap((x) => [...x.attributes].filter((q) => q.namespaceURI === NS.r).map((q) => q.value)), lost = new Set(gone.flatMap(used))
    gone.forEach((e) => e.remove())
    for (const r of used(root)) lost.delete(r)
    pack.unlink(path, [...lost])
  }
  const anchor = (f: Float, inner: Element[]) => {
    const t = f.transform, ext = el('xdr:ext', { cx: Math.round(t.width * EMU), cy: Math.round(t.height * EMU) })
    return f.anchorType === '2' ? el('xdr:absoluteAnchor', {}, el('xdr:pos', { x: Math.round(t.left * EMU), y: Math.round(t.top * EMU) }), ext, ...inner) : f.anchorType === '0' ? el('xdr:oneCellAnchor', {}, spot('from', f.axisAlignSheetTransform.from), ext, ...inner) : el('xdr:twoCellAnchor', {}, spot('from', f.axisAlignSheetTransform.from), spot('to', f.axisAlignSheetTransform.to), ...inner)
  }
  const xfrm = (f: Float) => el('a:xfrm', { ...(f.transform.angle && { rot: Math.round((((f.transform.angle % 360) + 360) % 360) * 60000) }), ...(f.transform.flipX && { flipH: 1 }), ...(f.transform.flipY && { flipV: 1 }) }, el('a:off', { x: Math.round(f.transform.left * EMU), y: Math.round(f.transform.top * EMU) }), el('a:ext', { cx: Math.round(f.transform.width * EMU), cy: Math.round(f.transform.height * EMU) }))
  const saveChart = (p: string, c: Chart, first: boolean) => { const x = first ? new DOMParser().parseFromString(EMPTY, 'application/xml') : pack.xml(p)!; write(x, first ? null : read(x.documentElement, at.place, (e) => at.color(e)), c, at.formula, at.look); pack.put(p, x) }
  const seat = (e: Element, f: Float): Element => {
    const a = e.localName === 'AlternateContent' ? deep(e, 'twoCellAnchor')[0] ?? deep(e, 'oneCellAnchor')[0] ?? deep(e, 'absoluteAnchor')[0] : e, keep = kids(a).filter((k) => !/^(from|to|pos|ext)$/.test(k.localName)), n = anchor(f, keep)
    if (f.anchorType === '1' && a.localName !== 'twoCellAnchor') n.setAttribute('editAs', 'twoCell')
    a.replaceWith(n); if (a === e) e = n
    const body = keep.find((k) => /^(pic|sp|cxnSp|grpSp)$/.test(k.localName)), xf = kid(kid(body, 'spPr') ?? kid(body, 'grpSpPr'), 'xfrm')
    if (xf) { const x = xfrm(f); for (const c of kids(xf)) if (/^ch(Off|Ext)$/.test(c.localName)) x.append(c.cloneNode(true)); xf.replaceWith(x) }
    return e
  }
  const out: Element[] = []
  for (const f of list) {
    let e = index(f.drawingId)
    const had = was.get(f.drawingId), m = next.get(f.drawingId)!
    if (e && had) {
      if (had.spot !== m.spot) e = seat(e, f)
      if (had.in !== m.in && f.data?.parts?.length === 1) redo(e, f.data.parts[0], at)
      if (had.in !== m.in && f.data?.chart) { const c = deep(e, 'chart').find((q) => att(q, 'id')), p = pack.rels(path).get(att(c, 'id') ?? '')?.target; if (p) saveChart(p, chartOf(f.data), false) }
      out.push(e); continue
    }
    const first = f.data?.like ? at.origin(f.data.like) : null
    if (first) {
      let e = d.importNode(first.e, true) as Element; const rels = first.pack.rels(first.path)
      for (const x of [e, ...deep(e, '*')]) { if (x.localName === 'cNvPr') x.setAttribute('id', String(++ids)); for (const q of [...x.attributes]) if (q.namespaceURI === NS.r) { const r = rels.get(q.value); if (!r) continue; x.setAttributeNS(NS.r, q.name, pack.link(path, r.type, r.outside ? r.target : '/' + (r.type === 'chart' || r.type === 'chartEx' ? twin(pack, first.pack, r.target) : r.target), r.outside)) } }
      if (first.was.spot !== m.spot) e = seat(e, f)
      if (f.data?.chart) { const c = deep(e, 'chart').find((q) => att(q, 'id')), p = pack.rels(path).get(att(c, 'id') ?? '')?.target; if (p && pack.has(p)) saveChart(p, chartOf(f.data), false) } else if (first.was.in !== m.in && f.data?.parts?.length === 1) redo(e, f.data.parts[0], at)
      out.push(e); continue
    }
    const id = ++ids
    if (f.data?.chart) {
      let n = 1; while (pack.has(`xl/charts/chart${n}.xml`)) n++
      const p = `xl/charts/chart${n}.xml`
      saveChart(p, chartOf(f.data), true); pack.declare({ part: p }, 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml')
      const c = el('c:chart'); c.setAttributeNS(NS.r, 'r:id', pack.link(path, 'chart', `../charts/chart${n}.xml`))
      const x = xfrm(f), xf = el('xdr:xfrm', {}, ...kids(x))
      e = anchor(f, [el('xdr:graphicFrame', { macro: '' }, el('xdr:nvGraphicFramePr', {}, el('xdr:cNvPr', { id, name: `Chart ${id}` }), el('xdr:cNvGraphicFramePr')), xf, el('a:graphic', {}, el('a:graphicData', { uri: CHART }, c))), el('xdr:clientData')])
    } else if (f.source) {
      const q = /^data:image\/([\w+]+);base64,(.*)$/s.exec(f.source)
      if (!q) continue
      const x = q[1].replace('svg+xml', 'svg').replace('jpeg', 'jpg'), b = Uint8Array.from(atob(q[2]), (c) => c.charCodeAt(0))
      let n = 1; while (pack.order.some((p) => p.startsWith(`xl/media/image${n}.`))) n++
      pack.put(`xl/media/image${n}.${x}`, b); pack.declare({ ext: x }, mime('a.' + x))
      const blip = el('a:blip'); blip.setAttributeNS(NS.r, 'r:embed', pack.link(path, 'image', `../media/image${n}.${x}`))
      e = anchor(f, [el('xdr:pic', {}, el('xdr:nvPicPr', {}, el('xdr:cNvPr', { id, name: `Picture ${id}` }), el('xdr:cNvPicPr', {}, el('a:picLocks', { noChangeAspect: 1 }))), el('xdr:blipFill', {}, blip, el('a:stretch', {}, el('a:fillRect'))), el('xdr:spPr', {}, xfrm(f), el('a:prstGeom', { prst: 'rect' }, el('a:avLst')))), el('xdr:clientData')])
    } else if (f.data?.parts?.length) {
      const p = f.data.parts[0], ink = (c: string) => el('a:solidFill', {}, el('a:srgbClr', { val: c.replace('#', '').toUpperCase() })), sp = el('xdr:spPr', {}, xfrm(f), el('a:prstGeom', { prst: { oval: 'ellipse', round: 'roundRect', line: 'line' }[p.form as 'oval'] ?? 'rect' }, el('a:avLst')), p.fill ? ink(p.fill) : el('a:noFill'), el('a:ln', { w: Math.round((p.width ?? 1) * EMU) }, p.line ? ink(p.line) : el('a:noFill')))
      const ps = (p.lines ?? [{ t: '' }]).map((l) => { const t = el('a:t'); t.textContent = l.t; return el('a:p', {}, el('a:pPr', { algn: { center: 'ctr', right: 'r', justify: 'just' }[l.align ?? ''] ?? 'l' }), el('a:r', {}, el('a:rPr', { lang: 'en-US', sz: Math.round((l.size ?? 11) * 100), ...(l.bold && { b: 1 }), ...(l.italic && { i: 1 }) }, ink(l.color ?? '#000000')), t)) })
      e = anchor(f, [el('xdr:sp', { macro: '', textlink: '' }, el('xdr:nvSpPr', {}, el('xdr:cNvPr', { id, name: `Shape ${id}` }), el('xdr:cNvSpPr')), sp, el('xdr:txBody', {}, el('a:bodyPr', { wrap: 'square', anchor: { center: 'ctr', 'flex-end': 'b' }[p.middle ?? ''] ?? 't' }), el('a:lstStyle'), ...ps)), el('xdr:clientData')])
    } else continue
    out.push(e)
  }
  // Hidden things and ones nobody can show stay where they are; the rest lie in the order they are drawn.
  const top = kids(root).filter((e) => !out.includes(e))
  root.replaceChildren(...top, ...out)
  pack.put(path, d)
  return fresh ? path : null
}

