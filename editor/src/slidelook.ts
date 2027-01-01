/** What the things on a slide look like once the layout, the master and the theme behind them have had their say. Nothing here draws. */
import { att, deep, kid, kids } from './ooxml'
import { colorIn, css, fillIn, toneOf, EMU, type Tones } from './dml'
import { custom, preset, type Adj, type Form } from './shapes'
import { boxOf, parse, props, things, XML, type Box, type Deck, type Item } from './deck'
import type { Source } from './slidepara'

// ---- what a thing takes from the layout and the theme behind it

export const first = <T,>(it: Item, f: (e: Element) => T | null): T | null => f(it.el) ?? it.chain.map(f).find((x) => x !== null) ?? null
export function formOf(it: Item, w: number, h1: number): Form {
  const g = first(it, (e) => { const p = props(e); return kid(p, 'custGeom') ?? kid(p, 'prstGeom') })
  if (g?.localName === 'custGeom') return custom(g, w, h1)
  return preset(att(g, 'prst') ?? (it.kind === 'line' ? 'line' : 'rect'), w, h1, adjOf(g))
}
export const geomOf = (it: Item) => first(it, (e) => { const p = props(e); return kid(p, 'custGeom') ?? kid(p, 'prstGeom') })
export const adjOf = (g: Element | null): Adj => Object.fromEntries(kids(kid(g, 'avLst')).map((e) => [att(e, 'name') ?? '', +((att(e, 'fmla') ?? '').replace(/^val\s+/, '')) || 0]))
export const styled = (it: Item, name: string) => { const s = kid(it.el, 'style'), r = kid(s, name); return r ? { idx: att(r, 'idx') ?? '0', own: colorIn(r) } : null }
export function fillFor(it: Item, t: Tones, group: Element | null): [Element | null, Tones] {
  // The style of the thing itself comes before what its placeholder is given further back.
  const s = styled(it, 'fillRef'), i = +(s?.idx ?? 0), has = (e: Element) => { const f = fillIn(props(e)); return f?.localName === 'gradFill' && !kid(f, 'gsLst') ? null : f }, own = i > 0 ? has(it.el) : first(it, has)
  if (own?.localName === 'grpFill') return [group, t]
  if (own) return [own, t]
  return [i > 1000 ? t.theme.backs[i - 1001] ?? null : i > 0 ? t.theme.fills[i - 1] ?? null : null, { ...t, own: s?.own }]
}
export function lineFor(it: Item, t: Tones): [Element | null, Element | null, Tones] {
  const s = styled(it, 'lnRef'), i = +(s?.idx ?? 0), own = i > 0 ? kid(props(it.el), 'ln') : first(it, (e) => kid(props(e), 'ln'))
  return [own, i > 0 ? t.theme.lines[i - 1] ?? null : null, { ...t, own: s?.own }]
}
/** Words that don't wrap grow from the side they stand on. */
function sideOf(it: Item): string {
  const body = kid(it.el, 'txBody'), p = kids(body).find((q) => q.localName === 'p' && q.textContent) ?? kid(body, 'p'), own = att(kid(p, 'pPr'), 'algn'), list = [it.el, ...it.chain].map((e) => att(kid(kid(kid(e, 'txBody'), 'lstStyle'), 'lvl1pPr'), 'algn')).find(Boolean)
  return own ?? list ?? (it.ph ? 'ctr' : it.side ?? 'l')
}
export interface Body { l: number; t: number; r: number; b: number; anchor: string; mid: boolean; wrap: boolean; vert: string; fit: '' | 'shrink' | 'grow'; scale: number; tight: number; cols: number; gap: number; rot: number; /** Where the first words stand. */ side: string }
export function bodyOf(it: Item): Body {
  const all = [it.el, ...it.chain].map((e) => kid(kid(e, 'txBody') ?? e, 'bodyPr')).filter(Boolean) as Element[], g = (k: string) => { for (const e of all) { const v = att(e, k); if (v !== null) return v } return null }, n = (k: string, d: number) => +(g(k) ?? d) / EMU
  const f = all.map((e) => kids(e).find((k) => /Auto[fF]it$/.test(k.localName))).find(Boolean) ?? null
  return { l: n('lIns', 91440), t: n('tIns', 45720), r: n('rIns', 91440), b: n('bIns', 45720), anchor: g('anchor') ?? 't', mid: g('anchorCtr') === '1', wrap: g('wrap') !== 'none', vert: g('vert') ?? 'horz', fit: f?.localName === 'normAutofit' ? 'shrink' : f?.localName === 'spAutoFit' ? 'grow' : '', scale: +(att(f, 'fontScale') ?? 1e5) / 1e5, tight: +(att(f, 'lnSpcReduction') ?? 0) / 1e5, cols: +(g('numCol') ?? 1), gap: n('spcCol', 0), side: sideOf(it), rot: +(g('rot') ?? 0) / 6e4 }
}
const kept = new WeakMap<Element, Map<string, Source>>()
/** Where the looks of the words in a thing come from. */
export function sourceOf(deck: Deck, path: string, it: Item, scale?: number, tight?: number): Source {
  const b = bodyOf(it), z = scale ?? b.scale, q = tight ?? b.tight, t = deck.tones(path), key = `${z}|${q}`, m = kept.get(it.el) ?? new Map<string, Source>(), was = m.get(key)
  if (was && was.tones === t) return was
  const chain = [path, ...deck.under(path)], master = deck.doc(chain[chain.length - 1]).documentElement, tx = kid(master, 'txStyles'), type = it.ph?.type
  const lists: (Element | null)[] = [kid(deck.doc(deck.main).documentElement, 'defaultTextStyle')]
  if (type) lists.push(kid(tx, /itle$/.test(type) && type !== 'subTitle' ? 'titleStyle' : /^(dt|ftr|sldNum|hdr)$/.test(type) ? 'otherStyle' : 'bodyStyle'))
  else lists.push(null)
  for (const e of [...it.chain].reverse()) lists.push(kid(kid(e, 'txBody'), 'lstStyle'))
  lists.push(kid(kid(it.el, 'txBody'), 'lstStyle'))
  const f = styled(it, 'fontRef'), s: Source = { lists, tones: t, color: f?.own ? css(toneOf(f.own, t)) : null, font: f?.idx === 'major' ? t.theme.major : undefined, pics: deck.pics(path), scale: z, tight: q }
  m.set(key, s); kept.set(it.el, m)
  return s
}

// ---- tables

export const GRID = '{5940675A-B579-460E-94D1-54222C63F5DA}', PLAIN = '{2D5ABB26-0587-4C30-8999-92F81FD0307C}'
export const TABLES: [string, string][] = [['{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}', 'Accent 1'], ['{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}', 'Accent 2'], ['{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}', 'Accent 3'], ['{00A15C55-8517-42AA-B614-E9B94910E393}', 'Accent 4'], ['{7DF18680-E054-41AD-8BC1-D1AEF772440D}', 'Accent 5'], ['{93296810-A885-4BE3-A3E7-6D5BEEA58F35}', 'Accent 6'], ['{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}', 'Black and white'], [GRID, 'Only lines'], [PLAIN, 'Nothing']]
const made = new Map<string, Element | null>()
export function tableStyle(deck: Deck, id: string): Element | null {
  const p = deck.rel(deck.main, 'tableStyles'), own = p ? deep(deck.doc(p).documentElement, 'tblStyle').find((e) => e.getAttribute('styleId') === id) : null
  if (own) return own
  if (!made.has(id)) {
    const i = TABLES.findIndex(([g]) => g === id), c = i < 6 ? `accent${i + 1}` : 'dk1', ln = (k: string, w: number, v: string) => `<a:${k}><a:ln w="${w}"><a:solidFill><a:schemeClr val="${v}"/></a:solidFill></a:ln></a:${k}>`, all = (w: number, v: string) => ['left', 'right', 'top', 'bottom', 'insideH', 'insideV'].map((k) => ln(k, w, v)).join(''), fill = (x: string) => `<a:fill><a:solidFill><a:schemeClr val="${c}">${x}</a:schemeClr></a:solidFill></a:fill>`
    const head = (n: string, more = '') => `<a:${n}><a:tcTxStyle b="on"><a:schemeClr val="lt1"/></a:tcTxStyle><a:tcStyle><a:tcBdr>${more}</a:tcBdr>${fill('')}</a:tcStyle></a:${n}>`
    const xml = i < 0 || id === PLAIN ? '' : id === GRID ? `<a:wholeTbl><a:tcTxStyle><a:schemeClr val="tx1"/></a:tcTxStyle><a:tcStyle><a:tcBdr>${all(12700, 'tx1')}</a:tcBdr></a:tcStyle></a:wholeTbl>`
      : `<a:wholeTbl><a:tcTxStyle><a:schemeClr val="dk1"/></a:tcTxStyle><a:tcStyle><a:tcBdr>${all(12700, 'lt1')}</a:tcBdr>${fill('<a:tint val="20000"/>')}</a:tcStyle></a:wholeTbl><a:band1H><a:tcStyle><a:tcBdr/>${fill('<a:tint val="40000"/>')}</a:tcStyle></a:band1H><a:band1V><a:tcStyle><a:tcBdr/>${fill('<a:tint val="40000"/>')}</a:tcStyle></a:band1V>${head('lastCol')}${head('firstCol')}${head('lastRow', ln('top', 38100, 'lt1'))}${head('firstRow', ln('bottom', 38100, 'lt1'))}`
    made.set(id, xml ? parse(`<a:tblStyle ${XML} styleId="${id}">${xml}</a:tblStyle>`).documentElement : null)
  }
  return made.get(id)!
}
export interface Cell { el: Element; r: number; c: number; rows: number; cols: number }
export function cellsOf(tbl: Element): { rows: Element[]; cols: Element[]; cells: Cell[] } {
  const rows = kids(tbl).filter((e) => e.localName === 'tr'), cols = kids(kid(tbl, 'tblGrid')).filter((e) => e.localName === 'gridCol'), cells: Cell[] = []
  rows.forEach((tr, r) => kids(tr).filter((e) => e.localName === 'tc').forEach((e, c) => { if (/^(1|true)$/.test(att(e, 'hMerge') ?? '') || /^(1|true)$/.test(att(e, 'vMerge') ?? '')) return; cells.push({ el: e, r, c, rows: +(att(e, 'rowSpan') ?? 1), cols: +(att(e, 'gridSpan') ?? 1) }) }))
  return { rows, cols, cells }
}
export const PARTS = (tbl: Element, r: number, c: number, R: number, C: number): string[] => {
  const p = kid(tbl, 'tblPr'), on = (k: string) => /^(1|true)$/.test(att(p, k) ?? ''), out = ['wholeTbl'], fr = on('firstRow') ? 1 : 0, fc = on('firstCol') ? 1 : 0
  if (on('bandCol')) out.push((c - fc) % 2 === 0 ? 'band1V' : 'band2V'); if (on('bandRow')) out.push((r - fr) % 2 === 0 ? 'band1H' : 'band2H')
  if (on('lastCol') && c === C - 1) out.push('lastCol'); if (fc && c === 0) out.push('firstCol'); if (on('lastRow') && r === R - 1) out.push('lastRow'); if (fr && r === 0) out.push('firstRow')
  return out
}
const srcs = new WeakMap<Element, Source>()
export function cellSource(deck: Deck, path: string, it: Item, k: Cell): Source {
  const tbl = deep(it.el, 'tbl')[0], t = deck.tones(path), was = srcs.get(k.el)
  if (was?.tones === t) return was
  const st = tableStyle(deck, kid(kid(tbl, 'tblPr'), 'tableStyleId')?.textContent ?? ''), { rows, cols } = cellsOf(tbl), more: Source['more'] = {}
  for (const n of PARTS(tbl, k.r, k.c, rows.length, cols.length)) { const x = kid(kid(st, n), 'tcTxStyle'); if (!x) continue; if (att(x, 'b')) more.bold = att(x, 'b') === 'on'; if (att(x, 'i')) more.italic = att(x, 'i') === 'on'; const c = toneOf(colorIn(x), t); if (c) more.color = css(c) }
  const master = deck.doc([path, ...deck.under(path)].pop()!).documentElement, s: Source = { lists: [kid(deck.doc(deck.main).documentElement, 'defaultTextStyle'), kid(kid(master, 'txStyles'), 'otherStyle'), kid(kid(k.el, 'txBody'), 'lstStyle')], tones: t, pics: deck.pics(path), scale: 1, tight: 0, more }
  srcs.set(k.el, s)
  return s
}
export function cellBox(k: Element): string { const p = kid(k, 'tcPr'), n = (a: string, d: number) => (+(att(p, a) ?? d) / EMU).toFixed(2) + 'px'; return `padding:${n('marT', 45720)} ${n('marR', 91440)} ${n('marB', 45720)} ${n('marL', 91440)};vertical-align:${{ ctr: 'middle', b: 'bottom' }[att(p, 'anchor') ?? ''] ?? 'top'}` }

export function backOf(deck: Deck, path: string): { e: Element | null; from: string } { for (const p of [path, ...deck.under(path)]) { const e = kid(kid(deck.doc(p).documentElement, 'cSld'), 'bg'); if (e) return { e, from: p } } return { e: null, from: path } }
export const chartPath = (deck: Deck, path: string, it: Item) => { const c = deep(it.el, 'chart')[0], r = c && deck.part(path)!.rels.get(att(c, 'id') ?? ''); return r && !r.outside && deck.has(r.target) ? r.target : null }

export const SIDES = ['left', 'right', 'top', 'bottom'] as const
export interface Edge { w: number; kind: 'solid' | 'dashed' | 'dotted' | 'none'; color: string }
/** What a cell looks like with the style of its table: its own fill or the color behind it, and the line on each side. */
export function cellLook(deck: Deck, path: string, it: Item, k: Cell): { own: Element | null; back: string; edges: Record<(typeof SIDES)[number], Edge | null> } {
  const tbl = deep(it.el, 'tbl')[0], t = deck.tones(path), { rows, cols } = cellsOf(tbl), st = tableStyle(deck, kid(kid(tbl, 'tblPr'), 'tableStyleId')?.textContent ?? ''), p = kid(k.el, 'tcPr'), parts = PARTS(tbl, k.r, k.c, rows.length, cols.length).map((n) => kid(kid(st, n), 'tcStyle'))
  const edge = (e: Element | null, own: Element | null = null): Edge | null => { if (!e) return null; const w = Math.max(0.5, +(att(e, 'w') ?? 12700) / EMU); if (own) { const q = toneOf(own, t); return q ? { w, kind: 'solid', color: css(q) } : null } const f = fillIn(e); if (!f) return null; if (f.localName === 'noFill') return { w: 0, kind: 'none', color: '' }; const d = att(kid(e, 'prstDash'), 'val'); return { w, kind: d && d !== 'solid' ? (/dot/i.test(d) ? 'dotted' : 'dashed') : 'solid', color: css(toneOf(colorIn(f), t)) } }
  let back = ''
  for (const x of parts) { const f = fillIn(kid(x, 'fill')); if (f) back = f.localName === 'solidFill' ? css(toneOf(colorIn(f), t)) : ''; const fr = kid(x, 'fillRef'); if (fr) { const q = toneOf(colorIn(fr), t); if (q) back = css(q) } }
  const own = fillIn(p); if (own) back = own.localName === 'solidFill' ? css(toneOf(colorIn(own), t)) : ''
  const last = { r: k.r + k.rows >= rows.length, c: k.c + k.cols >= cols.length }, edges = {} as Record<(typeof SIDES)[number], Edge | null>
  for (const [side, ln, inn, outer] of [['left', 'lnL', 'insideV', k.c === 0], ['right', 'lnR', 'insideV', last.c], ['top', 'lnT', 'insideH', k.r === 0], ['bottom', 'lnB', 'insideH', last.r]] as [(typeof SIDES)[number], string, string, boolean][]) {
    let v: Edge | null = null; for (const [i, x] of parts.entries()) { const b = kid(x, 'tcBdr'), s = kid(b, i && kid(b, side) ? side : outer ? side : inn), rf = kid(s, 'lnRef'), z = rf ? edge(t.theme.lines[+(att(rf, 'idx') ?? 0) - 1] ?? null, colorIn(rf)) : edge(kid(s, 'ln')); if (z) v = z }
    edges[side] = edge(kid(p, ln)) ?? v
  }
  return { own, back, edges }
}

// ---- what other programs left

/** A diagram without a drawing of itself: its words in blocks, what belongs to one of them inside it. */
function blocks(d: Document, w: number, h1: number): Element[] {
  const pts = new Map(deep(d.documentElement, 'pt').map((p) => [att(p, 'modelId') ?? '', p])), under = new Map<string, [number, string][]>()
  for (const c of deep(d.documentElement, 'cxn')) if (/^(parOf)?$/.test(att(c, 'type') ?? '')) { const a = att(c, 'srcId') ?? ''; under.set(a, [...(under.get(a) ?? []), [+(att(c, 'srcOrd') ?? 0), att(c, 'destId') ?? '']]) }
  const of = (id: string) => (under.get(id) ?? []).sort((a, b) => a[0] - b[0]).map((x) => x[1]).filter((x) => pts.has(x)), words = (id: string) => kids(kid(pts.get(id), 't')).filter((e) => e.localName === 'p' && e.textContent)
  const all = (id: string, deepness = 0): [Element, number][] => [...words(id).map((p) => [p, deepness] as [Element, number]), ...of(id).flatMap((k) => (deepness < 6 ? all(k, deepness + 1) : []))]
  const root = [...pts].find(([, p]) => att(p, 'type') === 'doc')?.[0], tops = root === undefined ? [] : of(root).map((id) => all(id)).filter((l) => l.length)
  if (!tops.length) return []
  const n = tops.length, cols = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * w) / Math.max(h1, 1) / 2.2)))), rows = Math.ceil(n / cols), gap = Math.min(w, h1) * 0.03, W = (w - gap * (cols + 1)) / cols, H = (h1 - gap * (rows + 1)) / rows
  const most = Math.max(...tops.map((l) => l.reduce((a, [p]) => a + Math.max(12, p.textContent!.length), 0))), px = Math.min(30, H / 2.4, Math.sqrt((W * H) / (most * 1.1))), sz = Math.max(500, Math.round(px * 75))
  return tops.map((l, i) => {
    const e = parse(`<p:sp ${XML}><p:nvSpPr><p:cNvPr id="0" name=""/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${Math.round((gap + (i % cols) * (W + gap)) * EMU)}" y="${Math.round((gap + Math.floor(i / cols) * (H + gap)) * EMU)}"/><a:ext cx="${Math.round(W * EMU)}" cy="${Math.round(H * EMU)}"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 8000"/></a:avLst></a:prstGeom><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="20000"/><a:lumOff val="80000"/></a:schemeClr></a:solidFill></p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/></p:txBody></p:sp>`).documentElement
    const body = deep(e, 'txBody')[0]
    for (const [p, k] of l) {
      const q = e.ownerDocument.importNode(p, true) as Element, pr = kid(q, 'pPr'); if (pr) pr.remove()
      q.prepend(parse(`<a:pPr ${XML} algn="${k || l.length > 1 ? 'l' : 'ctr'}" marL="${k * 171450}" indent="${k ? -171450 : 0}">${k ? '<a:buChar char="•"/>' : '<a:buNone/>'}</a:pPr>`).documentElement)
      for (const x of kids(q).filter((y) => /^(r|fld)$/.test(y.localName))) { let y = kid(x, 'rPr'); if (!y) { y = parse(`<a:rPr ${XML}/>`).documentElement; x.prepend(y); y = kid(x, 'rPr')! } y.setAttribute('sz', String(k ? Math.round(sz * 0.85) : sz)); if (!fillIn(y)) y.prepend(parse(`<a:solidFill ${XML}><a:schemeClr val="dk1"/></a:solidFill>`).documentElement) }
      body.append(q)
    }
    return e
  })
}
/** An object of another program shows the picture it left of itself. */
export function pictured(deck: Deck, path: string, it: Item, w: number, h1: number): Item | null {
  const rels = deck.part(path)!.rels, whole = { x: 0, y: 0, w, h: h1, rot: 0, fx: false, fy: false }, as = (el: Element): Item => ({ el, id: '', name: '', kind: 'picture', box: whole, given: false, chain: [] })
  const pic = deep(it.el, 'pic').find((p) => deck.pics(path)(att(deep(p, 'blip')[0], 'embed') ?? '')); if (pic) return as(pic)
  const spid = deep(it.el, 'oleObj').map((e) => att(e, 'spid')).find(Boolean); if (!spid) return null
  // Older files keep that picture in a drawing of the old kind.
  for (const r of rels.values()) if (r.type === 'vmlDrawing' && !r.outside && deck.has(r.target)) {
    const b = deck.bytes(r.target), text = b ? new TextDecoder().decode(b) : '', at = text.search(new RegExp(`<v:shape\\b[^>]*\\b(?:id|o:spid)=["']${spid}["']`)), id = at < 0 ? null : /<v:imagedata\b[^>]*?\bo:relid=["']([^"']+)/.exec(text.slice(at, text.indexOf('</v:shape>', at)))?.[1], to = id && deck.pack.rels(r.target).get(id)?.target, url = to && deck.url(to)
    if (url) return { ...as(parse(`<p:pic ${XML}><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="own"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr/></p:pic>`).documentElement), pic: url, part: to! }
  }
  return null
}
/** The shapes a diagram is drawn with, each with the box of its words where that is another one. */
export function artOf(deck: Deck, path: string, it: Item, w: number, h: number): { it: Item; words: Box | null }[] {
  // A diagram carries a drawing of itself.
  const r = [...deck.part(path)!.rels.values()].filter((x) => x.type === 'diagramDrawing'), dm = att(deep(it.el, 'relIds')[0], 'dm'), dt = dm && deck.part(path)!.rels.get(dm)?.target, key = dt && deck.part(dt) ? att(deep(deck.doc(dt).documentElement, 'dataModelExt')[0], 'relId') : null, at = (key && deck.part(path)!.rels.get(key)?.target) || r[0]?.target
  const drawn = at && deck.part(at) ? things(deep(deck.doc(at).documentElement, 'spTree')[0]) : [], own = drawn.length ? drawn : dt && deck.part(dt) ? blocks(deck.doc(dt), w, h) : []
  return own.map((e) => { const tx = kid(e, 'txXfrm'); return { it: { el: e, id: '', kind: 'shape', name: '', box: boxOf(kid(kid(e, 'spPr'), 'xfrm')), given: false, chain: [], ...(drawn.length && { from: at! }) }, words: tx ? boxOf(tx) : null } })
}
