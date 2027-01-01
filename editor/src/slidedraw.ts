/** Draws a slide: what its master and layout put behind it, and everything on it, as plain elements. */
import type { Node as Doc } from 'prosemirror-model'
import { Workbook } from './deckchart'
import { att, deep, kid, kids } from './ooxml'
import { h } from './kit'
import { colorIn, css, effect, fillIn, outline, paint, stroke, toneOf, EMU, type Paint, type Tones } from './dml'
import { custom, preset, type Adj, type Form } from './shapes'
import { boxOf, Deck, el as _el, parse, props, things, treeOf, XML, type Box, type Item } from './deck'
import { show, toDoc, type FieldText, type Source } from './slidetext'

void _el; void boxOf
export interface Look { /** Drawn for the audience: films play, links work, empty placeholders are not there. */ live?: boolean; small?: boolean; /** The thing being typed in is left out. */ typing?: string; onLink?(id: string, action: string, path: string): void; edit?: boolean; /** Words that are not PowerPoint's own, such as those of a text box in Word. */ words?(it: Item): HTMLElement | null }

// ---- what a thing takes from the layout and the theme behind it

const first = <T,>(it: Item, f: (e: Element) => T | null): T | null => f(it.el) ?? it.chain.map(f).find((x) => x !== null) ?? null
export function formOf(it: Item, w: number, h1: number): Form {
  const g = first(it, (e) => { const p = props(e); return kid(p, 'custGeom') ?? kid(p, 'prstGeom') })
  if (g?.localName === 'custGeom') return custom(g, w, h1)
  return preset(att(g, 'prst') ?? (it.kind === 'line' ? 'line' : 'rect'), w, h1, adjOf(g))
}
export const geomOf = (it: Item) => first(it, (e) => { const p = props(e); return kid(p, 'custGeom') ?? kid(p, 'prstGeom') })
export const adjOf = (g: Element | null): Adj => Object.fromEntries(kids(kid(g, 'avLst')).map((e) => [att(e, 'name') ?? '', +((att(e, 'fmla') ?? '').replace(/^val\s+/, '')) || 0]))
const styled = (it: Item, name: string) => { const s = kid(it.el, 'style'), r = kid(s, name); return r ? { idx: att(r, 'idx') ?? '0', own: colorIn(r) } : null }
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
export function fieldsOf(deck: Deck, path: string): FieldText {
  const n = deck.now.slides.findIndex((s) => s.path === path), from = +(deck.doc(deck.main).documentElement.getAttribute('firstSlideNum') ?? 1)
  return (type, was) => (type === 'slidenum' ? (n < 0 ? '‹#›' : String(n + from)) : /^datetime/.test(type) ? dated(type, was) : was)
}
const dated = (type: string, was: string) => { const d = new Date(), k = +type.slice(8) || 1; try { return k >= 10 ? d.toLocaleTimeString() : k === 1 ? d.toLocaleDateString() : k <= 5 ? d.toLocaleDateString(undefined, { dateStyle: 'long' }) : d.toLocaleDateString() } catch { return was } }

// ---- drawing

const PROMPT: Record<string, string> = { title: 'Title', ctrTitle: 'Title', subTitle: 'Subtitle', body: 'Text', obj: 'Text, or insert a table, chart or picture', pic: 'Picture', chart: 'Chart', tbl: 'Table', media: 'Film or sound', dgm: 'Diagram', dt: 'Date', ftr: 'Footer', sldNum: 'Number' }
export function wordsBox(it: Item, form: Form, w: number, h1: number): { style: string; inner: string } {
  const b = bodyOf(it), [l, t, r, q] = form.text, turned = /^(vert270|eaVert|vert|wordArtVert|mongolianVert)$/.test(b.vert), side = { t: 'flex-start', ctr: 'center', b: 'flex-end' }[b.anchor] ?? 'flex-start'
  const W = Math.max(0, r - l), H = Math.max(0, q - t), up = it.box.fy ? 180 : 0, rot = b.rot + up
  const turn = turned ? (b.vert === 'vert270' ? 270 : 90) : 0
  // Turned words are laid out in a box lying on its side.
  const box = turn ? { w: H, h: W, x: l + (W - H) / 2, y: t + (H - W) / 2 } : { w: W, h: H, x: l, y: t }
  const pad = turn === 90 ? [b.r, b.b, b.l, b.t] : turn === 270 ? [b.l, b.t, b.r, b.b] : [b.t, b.r, b.b, b.l]
  void w; void h1
  return {
    style: `left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;padding:${pad.map((n) => n.toFixed(2) + 'px').join(' ')};justify-content:${side};${rot || turn ? `transform:rotate(${rot + turn}deg);` : ''}${b.mid ? 'align-items:center;' : ''}`,
    inner: `${b.wrap ? 'width:100%;' : `white-space:pre;width:max-content;align-self:${b.mid ? 'center' : { r: 'flex-end', l: 'flex-start' }[b.side] ?? 'center'};`}${b.mid && b.wrap ? 'width:auto;max-width:100%;' : ''}${b.cols > 1 ? `column-count:${b.cols};column-gap:${b.gap}px;height:100%;column-fill:auto;` : ''}`,
  }
}
export function frameStyle(b: Box): string { return `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;${b.rot ? `transform:rotate(${b.rot}deg);` : ''}` }
const EMPTY: Paint = { fill: 'none', defs: '' }

export function drawItem(deck: Deck, path: string, it: Item, o: Look, group: Element | null = null, sx = 1, sy = 1, ox = 0, oy = 0): HTMLElement | null {
  const nvp = deep(kids(it.el)[0], 'cNvPr')[0]
  if (/^(1|true)$/.test(nvp?.getAttribute('hidden') ?? '')) return null
  // Things turned by about a quarter are squeezed the other way by the group around them.
  const odd = Math.abs((((it.box.rot % 180) + 180) % 180) - 90) < 45, w = it.box.w * (odd ? sy : sx), h1 = it.box.h * (odd ? sx : sy), b: Box = { ...it.box, w, h: h1, x: (it.box.x + it.box.w / 2 - ox) * sx - w / 2, y: (it.box.y + it.box.h / 2 - oy) * sy - h1 / 2 }
  const t = deck.tones(path), pics = it.pic ? () => it.pic! : deck.pics(it.from ?? path), box = h('div', { class: 'it', 'data-id': it.id, 'data-kind': it.kind, style: frameStyle(b) }), flip = it.box.fx || it.box.fy ? `transform:scale(${it.box.fx ? -1 : 1},${it.box.fy ? -1 : 1})` : ''
  const gone = deep(it.el, 'hlinkClick').find((e) => e.parentElement === nvp)
  if (gone && o.onLink) { box.style.cursor = 'pointer'; box.addEventListener('click', (e) => { e.stopPropagation(); o.onLink!(att(gone, 'id') ?? '', att(gone, 'action') ?? '', path) }) }
  if (it.kind === 'group') {
    const g = h('div', { class: 'in', style: flip }), i = it.inner!, own = fillIn(props(it.el))
    for (const k of it.kids!) { const e = drawItem(deck, path, k, o, own?.localName === 'grpFill' ? group : own ?? group, i.w ? w / i.w : 1, i.h ? h1 / i.h : 1, i.x, i.y); if (e) g.append(e) }
    box.append(g)
    return box
  }
  if (it.kind === 'table') { box.append(drawTable(deck, path, it, o)); return box }
  if (it.kind === 'chart') { box.append(drawChart(deck, path, it, w, h1)); return box }
  if (it.kind === 'art') {
    // A diagram carries a drawing of itself.
    const r = [...deck.part(path)!.rels.values()].filter((x) => x.type === 'diagramDrawing'), dm = att(deep(it.el, 'relIds')[0], 'dm'), dt = dm && deck.part(path)!.rels.get(dm)?.target, key = dt && deck.part(dt) ? att(deep(deck.doc(dt).documentElement, 'dataModelExt')[0], 'relId') : null, at = (key && deck.part(path)!.rels.get(key)?.target) || r[0]?.target
    const drawn = at && deck.part(at) ? things(deep(deck.doc(at).documentElement, 'spTree')[0]) : [], own = drawn.length ? drawn : dt && deck.part(dt) ? blocks(deck.doc(dt), w, h1) : []
    if (own.length) { for (const e of own) { const k: Item = { el: e, id: '', kind: 'shape', name: '', box: boxOf(kid(kid(e, 'spPr'), 'xfrm')), given: false, chain: [], ...(drawn.length && { from: at! }) }; const q = drawItem(deck, path, k, { ...o, typing: undefined }); if (q) { q.removeAttribute('data-id'); const tx = kid(e, 'txXfrm'), wds = q.querySelector<HTMLElement>('.tx'); if (tx && wds) { const z = boxOf(tx); wds.style.left = z.x - k.box.x + 'px'; wds.style.top = z.y - k.box.y + 'px'; wds.style.width = z.w + 'px'; wds.style.height = z.h + 'px'; if (z.rot) wds.style.transform = `rotate(${z.rot}deg)` } box.append(q) } } return box }
    box.append(h('div', { class: 'miss' }, 'Diagram')); return box
  }
  if (it.kind === 'other') { const p = pictured(deck, path, it, w, h1); if (p) { const q = drawItem(deck, path, p, { ...o, edit: false, typing: undefined }); if (q) { q.removeAttribute('data-id'); box.append(q); return box } } }
  if (it.kind === 'other') { box.append(h('div', { class: 'miss' }, it.name || 'Something Vein does not draw yet')); return box }

  const form = formOf(it, w, h1), [fe, ft] = it.kind === 'line' || form.open ? [null, t] as [null, Tones] : it.kind === 'picture' ? [kid(it.el, 'blipFill'), t] as [Element | null, Tones] : fillFor(it, t, group), [le, lb, lt] = lineFor(it, t)
  let fill = paint(fe, w, h1, ft, pics); const line = stroke(le, lb, w, h1, lt, pics), body = kid(it.el, 'txBody')
  const use = kid(it.el, 'useBgFill') || it.el.getAttribute('useBgFill') === '1'; if (use) fill = { fill: css(toneOf(null, t), '#ffffff'), defs: '' }
  let film: HTMLElement | null = null
  if (it.kind === 'picture') {
    const under = fillIn(props(it.el)); if (under && under.localName !== 'noFill') box.insertAdjacentHTML('beforeend', outline(form, w, h1, paint(under, w, h1, t, pics), null))
    const m = deep(kids(it.el)[0], 'media')[0] ?? deep(kids(it.el)[0], 'videoFile')[0] ?? deep(kids(it.el)[0], 'audioFile')[0]
    if (m) { const r = deck.part(path)!.rels.get(att(m, 'embed') ?? att(m, 'link') ?? ''), url = r && !r.outside ? deck.url(r.target) : null, sound = /audio/.test(m.localName) || /\.(mp3|wav|m4a|wma)$/i.test(r?.target ?? ''); if (url && o.live) film = h(sound ? 'audio' : 'video', { src: url, controls: true, preload: 'metadata', style: `position:absolute;${sound ? 'left:0;top:100%;' : 'inset:0;width:100%;height:100%;'}` }); else if (!sound || !pics(att(deep(it.el, 'blip')[0], 'embed') ?? '')) film = h('div', { class: 'film' }, '▶') }
  }
  const svg = h('div', { class: 'in', style: flip }); svg.innerHTML = outline(form, w, h1, fill, line)
  const s = svg.firstElementChild!, fx = first(it, (e) => kid(props(e), 'effectLst')), fr = styled(it, 'effectRef')
  const glow = fx ? effect(fx, t) : +(fr?.idx ?? 0) > 0 ? effect(kid(t.theme.effects[+fr!.idx - 1], 'effectLst'), { ...t, own: fr!.own }) : ''
  // A shadow on something without any width or height would take the whole line away.
  if (glow) { box.style.filter = glow; if (w < 1) box.style.width = '1px'; if (h1 < 1) box.style.height = '1px' }
  // Thin lines are hard to hit with a pointer.
  if (o.edit && (fill.fill === 'none' && !fill.image)) s.insertAdjacentHTML('beforeend', form.lines.filter((l) => !l.bare).map((l) => `<path d="${l.d}" fill="none" stroke="transparent" stroke-width="${Math.max(12, line?.width ?? 0)}" class="hit"/>`).join(''))
  box.append(svg); if (film) box.append(film)
  const other = o.words?.(it)
  if (other) { if (other.classList.contains('in')) box.append(other); else { const z = wordsBox(it, form, w, h1); other.classList.add('txi'); other.style.cssText = z.inner; box.append(h('div', { class: 'tx', style: z.style }, other)) } }
  const empty = !!it.ph && (!body || !kids(body).some((p) => p.localName === 'p' && kids(p).some((r) => /^(r|fld|br)$/.test(r.localName) || r.namespaceURI !== p.namespaceURI)))
  if (empty && o.live) return fe && fe.localName !== 'noFill' || line ? box : null
  if (empty && o.edit) box.classList.add('hollow')
  if (body && o.typing !== it.id) {
    const src = sourceOf(deck, path, it), z = wordsBox(it, form, w, h1)
    let doc = toDoc(body, fieldsOf(deck, path))
    const hint = empty && !o.small && it.kind === 'shape'
    if (empty && it.chain[0] && hint) { const p = kids(kid(it.chain[0], 'txBody')).find((q) => q.localName === 'p'), words = p && /^(title|ctrTitle|subTitle|dt|ftr|sldNum)$/.test(it.ph!.type) === false ? [...deep(p, 't')].map((q) => q.textContent).join('') : ''; doc = toDoc(parse(`<a:x ${XML}><a:p><a:r><a:t>${(words || PROMPT[it.ph!.type] || 'Text').replace(/[<&]/g, '')}</a:t></a:r></a:p></a:x>`).documentElement, (_t, q) => q) }
    if (!empty || hint) { const tx = h('div', { class: 'tx' + (hint ? ' hint' : ''), style: z.style }), i = show(doc, src, o.onLink && ((id, a) => o.onLink!(id, a, path))); i.className = 'txi'; i.style.cssText = z.inner; tx.append(i); box.append(tx) }
  } else if (empty && !o.small && it.kind === 'shape' && o.typing !== it.id && it.chain[0]) { const tx = h('div', { class: 'tx hint', style: wordsBox(it, form, w, h1).style }, h('div', { class: 'txi', style: 'text-align:center;width:100%' }, PROMPT[it.ph!.type] ?? 'Text')); box.append(tx) }
  return box
}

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
function pictured(deck: Deck, path: string, it: Item, w: number, h1: number): Item | null {
  const rels = deck.part(path)!.rels, whole = { x: 0, y: 0, w, h: h1, rot: 0, fx: false, fy: false }, as = (el: Element): Item => ({ el, id: '', name: '', kind: 'picture', box: whole, given: false, chain: [] })
  const pic = deep(it.el, 'pic').find((p) => deck.pics(path)(att(deep(p, 'blip')[0], 'embed') ?? '')); if (pic) return as(pic)
  const spid = deep(it.el, 'oleObj').map((e) => att(e, 'spid')).find(Boolean); if (!spid) return null
  // Older files keep that picture in a drawing of the old kind.
  for (const r of rels.values()) if (r.type === 'vmlDrawing' && !r.outside && deck.has(r.target)) {
    const b = deck.bytes(r.target), text = b ? new TextDecoder().decode(b) : '', at = text.search(new RegExp(`<v:shape\\b[^>]*\\b(?:id|o:spid)=["']${spid}["']`)), id = at < 0 ? null : /<v:imagedata\b[^>]*?\bo:relid=["']([^"']+)/.exec(text.slice(at, text.indexOf('</v:shape>', at)))?.[1], to = id && deck.pack.rels(r.target).get(id)?.target, url = to && deck.url(to)
    if (url) return { ...as(parse(`<p:pic ${XML}><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="own"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr/></p:pic>`).documentElement), pic: url }
  }
  return null
}

export function backOf(deck: Deck, path: string): { e: Element | null; from: string } { for (const p of [path, ...deck.under(path)]) { const e = kid(kid(deck.doc(p).documentElement, 'cSld'), 'bg'); if (e) return { e, from: p } } return { e: null, from: path } }
/** The whole slide in its own size. */
export function drawSlide(deck: Deck, path: string, o: Look = {}): HTMLElement {
  const { w, h: H } = deck.size, box = h('div', { class: 'paper', style: `width:${w}px;height:${H}px` }), t = deck.tones(path), { e, from } = backOf(deck, path), full = preset('rect', w, H)
  let p = EMPTY; const ref = kid(e, 'bgRef'), pr = kid(e, 'bgPr')
  if (pr) p = paint(fillIn(pr), w, H, t, deck.pics(from)); else if (ref) { const i = +(att(ref, 'idx') ?? 0); p = paint(i > 1000 ? t.theme.backs[i - 1001] ?? null : t.theme.fills[i - 1] ?? null, w, H, { ...t, own: colorIn(ref) }, (id) => { const th = deck.theme(path); return th ? deck.pics(th)(id) : null }) }
  if (p.fill !== 'none' || p.image) { const b = h('div', { class: 'in' }); b.innerHTML = outline(full, w, H, p, null); box.append(b) }
  const hide = (q: string) => deck.doc(q).documentElement.getAttribute('showMasterSp') === '0', chain = deck.under(path), behind: string[] = []
  if (!hide(path)) for (const q of chain) { behind.unshift(q); if (hide(q)) break }
  for (const q of behind) for (const it of deck.items(q)) if (!it.ph) { const d = drawItem(deck, q, it, { ...o, edit: false, typing: undefined }); if (d) { d.removeAttribute('data-id'); d.classList.add('behind'); box.append(d) } }
  for (const it of deck.items(path)) { const d = drawItem(deck, path, it, o); if (d) box.append(d) }
  return box
}

// ---- tables

export const GRID = '{5940675A-B579-460E-94D1-54222C63F5DA}', PLAIN = '{2D5ABB26-0587-4C30-8999-92F81FD0307C}'
export const TABLES: [string, string][] = [['{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}', 'Accent 1'], ['{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}', 'Accent 2'], ['{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}', 'Accent 3'], ['{00A15C55-8517-42AA-B614-E9B94910E393}', 'Accent 4'], ['{7DF18680-E054-41AD-8BC1-D1AEF772440D}', 'Accent 5'], ['{93296810-A885-4BE3-A3E7-6D5BEEA58F35}', 'Accent 6'], ['{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}', 'Black and white'], [GRID, 'Only lines'], [PLAIN, 'Nothing']]
const made = new Map<string, Element | null>()
function tableStyle(deck: Deck, id: string): Element | null {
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
const PARTS = (tbl: Element, r: number, c: number, R: number, C: number): string[] => {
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
function drawTable(deck: Deck, path: string, it: Item, o: Look): HTMLElement {
  const tbl = deep(it.el, 'tbl')[0], t = deck.tones(path), pics = deck.pics(path), { rows, cols, cells } = cellsOf(tbl), st = tableStyle(deck, kid(kid(tbl, 'tblPr'), 'tableStyleId')?.textContent ?? '')
  const table = h('table', { class: 'tb', style: `width:${cols.reduce((a, c) => a + +(att(c, 'w') ?? 0) / EMU, 0)}px` }, h('colgroup', {}, ...cols.map((c) => h('col', { style: `width:${+(att(c, 'w') ?? 0) / EMU}px` })))), trs = rows.map((r) => { const e = h('tr', { style: `height:${+(att(r, 'h') ?? 0) / EMU}px` }); table.append(e); return e })
  const edge = (e: Element | null, own: Element | null = null) => { if (!e) return ''; if (own) { const w = Math.max(0.5, +(att(e, 'w') ?? 12700) / EMU), q = toneOf(own, t); return q ? `${w}px solid ${css(q)}` : '' } const f = fillIn(e); if (!f) return ''; if (f.localName === 'noFill') return '0 none transparent'; const c = toneOf(colorIn(f), t), d = att(kid(e, 'prstDash'), 'val'); return `${Math.max(0.5, +(att(e, 'w') ?? 12700) / EMU)}px ${d && d !== 'solid' ? (/dot/i.test(d) ? 'dotted' : 'dashed') : 'solid'} ${css(c)}` }
  for (const k of cells) {
    const p = kid(k.el, 'tcPr'), parts = PARTS(tbl, k.r, k.c, rows.length, cols.length).map((n) => kid(kid(st, n), 'tcStyle')), id = `${k.r},${k.c}`
    let bg = '', c = cellBox(k.el)
    for (const x of parts) { const f = fillIn(kid(x, 'fill')); if (f) bg = f.localName === 'solidFill' ? css(toneOf(colorIn(f), t)) : ''; const fr = kid(x, 'fillRef'); if (fr) { const q = toneOf(colorIn(fr), t); if (q) bg = css(q) } }
    const own = fillIn(p); if (own) bg = own.localName === 'solidFill' ? css(toneOf(colorIn(own), t)) : own.localName === 'noFill' ? '' : ''
    if (own && /grad|blip|patt/.test(own.localName)) { const W = cols.slice(k.c, k.c + k.cols).reduce((a, q) => a + +(att(q, 'w') ?? 0) / EMU, 0), H = +(att(rows[k.r], 'h') ?? 0) / EMU, svg = outline(preset('rect', W, H), W, H, paint(own, W, H, t, pics), null); c += `;background:url("data:image/svg+xml,${encodeURIComponent(svg.replace(/position:absolute;left:0;top:0;/, ''))}") 0 0/100% 100%` } else if (bg) c += `;background:${bg}`
    const last = { r: k.r + k.rows >= rows.length, c: k.c + k.cols >= cols.length }
    for (const [side, ln, out, inn, outer] of [['left', 'lnL', 'left', 'insideV', k.c === 0], ['right', 'lnR', 'right', 'insideV', last.c], ['top', 'lnT', 'top', 'insideH', k.r === 0], ['bottom', 'lnB', 'bottom', 'insideH', last.r]] as [string, string, string, string, boolean][]) {
      let v = ''; for (const [i, x] of parts.entries()) { const b = kid(x, 'tcBdr'), s = kid(b, i && kid(b, out) ? out : outer ? out : inn), rf = kid(s, 'lnRef'), z = rf ? edge(t.theme.lines[+(att(rf, 'idx') ?? 0) - 1] ?? null, colorIn(rf)) : edge(kid(s, 'ln')); if (z) v = z }
      v = edge(kid(p, ln)) || v; if (v) c += `;border-${side}:${v}`
    }
    const td = h('td', { 'data-cell': id, style: c }), vert = att(p, 'vert'); if (k.rows > 1) td.rowSpan = k.rows; if (k.cols > 1) td.colSpan = k.cols
    if (vert && vert !== 'horz') td.style.writingMode = vert === 'vert270' ? 'sideways-lr' : 'vertical-rl'
    const body = kid(k.el, 'txBody')
    if (body && o.typing !== `${it.id}:${id}`) { const i = show(toDoc(body, fieldsOf(deck, path)), cellSource(deck, path, it, k), o.onLink && ((q, a) => o.onLink!(q, a, path))); i.className = 'txi'; td.append(i) }
    trs[k.r].append(td)
  }
  return table
}

// ---- charts

const books = new WeakMap<Document, { t: Tones; w: number; h: number; svg: string }>()
export const chartPath = (deck: Deck, path: string, it: Item) => { const c = deep(it.el, 'chart')[0], r = c && deck.part(path)!.rels.get(att(c, 'id') ?? ''); return r && !r.outside && deck.has(r.target) ? r.target : null }
function drawChart(deck: Deck, path: string, it: Item, w: number, h1: number): HTMLElement {
  const p = chartPath(deck, path, it), box = h('div', { class: 'in' })
  if (!p) return h('div', { class: 'miss' }, 'Chart')
  const d = deck.doc(p), t = deck.tones(path); let c = books.get(d)
  if (!c || c.t !== t || c.w !== w || c.h !== h1) { try { c = { t, w, h: h1, svg: new Workbook(deck, path, p).picture(w, h1) } } catch (e) { console.warn(e); c = { t, w, h: h1, svg: '' } } books.set(d, c) }
  if (!c.svg) return h('div', { class: 'miss' }, 'Chart')
  const sp = kid(d.documentElement, 'spPr'), whole = outline(preset('rect', w, h1), w, h1, paint(fillIn(sp), w, h1, t, deck.pics(p)), stroke(kid(sp, 'ln'), null, w, h1, t, deck.pics(p)))
  box.innerHTML = whole + c.svg; const s = box.lastElementChild as HTMLElement; s.style.cssText = 'position:absolute;left:0;top:0;overflow:visible'
  return box
}
export type { Doc }
export { treeOf }
