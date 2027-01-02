/** Draws a slide: what its master and layout put behind it, and everything on it, as plain elements. */
import type { Node as Doc } from 'prosemirror-model'
import { Workbook } from './deckchart'
import { att, deep, kid, kids } from './ooxml'
import { h } from './kit'
import { colorIn, css, effect, fillIn, outline, paint, stroke, toneOf, EMU, type Paint, type Tones } from './dml'
import { preset, type Form } from './shapes'
import { boxOf, Deck, el as _el, parse, props, treeOf, XML, type Box, type Item } from './deck'
import { show, toDoc, type FieldText, type Source } from './slidetext'
import { SIDES, artOf, backOf, pictured, bodyOf, cellBox, cellLook, cellSource, cellsOf, chartPath, fillFor, first, formOf, lineFor, sourceOf, styled } from './slidelook'
export * from './slidelook'

void _el; void boxOf
export interface Look { /** The slide it is drawn for, when it belongs to the one behind that. */ on?: string; /** Drawn for the audience: films play, links work, empty placeholders are not there. */ live?: boolean; small?: boolean; /** The thing being typed in is left out. */ typing?: string; onLink?(id: string, action: string, path: string): void; edit?: boolean; /** Words that are not PowerPoint's own, such as those of a text box in Word. */ words?(it: Item): HTMLElement | null }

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
    const own = artOf(deck, path, it, w, h1)
    if (own.length) { for (const { it: k, words: z } of own) { const q = drawItem(deck, path, k, { ...o, typing: undefined }); if (q) { q.removeAttribute('data-id'); const wds = q.querySelector<HTMLElement>('.tx'); if (z && wds) { wds.style.left = z.x - k.box.x + 'px'; wds.style.top = z.y - k.box.y + 'px'; wds.style.width = z.w + 'px'; wds.style.height = z.h + 'px'; if (z.rot) wds.style.transform = `rotate(${z.rot}deg)` } box.append(q) } } return box }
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
    let doc = toDoc(body, fieldsOf(deck, o.on ?? path))
    const hint = empty && !o.small && it.kind === 'shape'
    if (empty && it.chain[0] && hint) { const p = kids(kid(it.chain[0], 'txBody')).find((q) => q.localName === 'p'), words = p && /^(title|ctrTitle|subTitle|dt|ftr|sldNum)$/.test(it.ph!.type) === false ? [...deep(p, 't')].map((q) => q.textContent).join('') : ''; doc = toDoc(parse(`<a:x ${XML}><a:p><a:r><a:t>${(words || PROMPT[it.ph!.type] || 'Text').replace(/[<&]/g, '')}</a:t></a:r></a:p></a:x>`).documentElement, (_t, q) => q) }
    if (!empty || hint) { const tx = h('div', { class: 'tx' + (hint ? ' hint' : ''), style: z.style }), i = show(doc, src, o.onLink && ((id, a) => o.onLink!(id, a, path))); i.className = 'txi'; i.style.cssText = z.inner; tx.append(i); box.append(tx) }
  } else if (empty && !o.small && it.kind === 'shape' && o.typing !== it.id && it.chain[0]) { const tx = h('div', { class: 'tx hint', style: wordsBox(it, form, w, h1).style }, h('div', { class: 'txi', style: 'text-align:center;width:100%' }, PROMPT[it.ph!.type] ?? 'Text')); box.append(tx) }
  return box
}

const SIZES: [number, number][] = [[1, 0], [0.925, 0.1], [0.925, 0.2], [0.85, 0.2], [0.775, 0.2], [0.7, 0.2], [0.625, 0.2], [0.55, 0.2], [0.475, 0.2], [0.4, 0.2], [0.325, 0.2], [0.25, 0.2]]
/** How small letters have to be to fit their box, and how close their lines. `tx`: the box as drawn, `inner`: the words in it. */
export function bestFit(deck: Deck, path: string, it: Item, tx: HTMLElement, inner: HTMLElement, high?: (s: Source) => number, sizes = SIZES): [number, number] {
  const b = bodyOf(it), room = tx.clientHeight - parseFloat(tx.style.paddingTop || '0') - parseFloat(tx.style.paddingBottom || '0') || it.box.h - b.t - b.b
  const now = high ?? ((src: Source) => { const t = h('div', { class: 'txi', style: inner.style.cssText }); t.append(...show(toDoc(kid(it.el, 'txBody')!, fieldsOf(deck, path)), src).children); tx.append(t); inner.style.display = 'none'; const v = t.offsetHeight; t.remove(); inner.style.display = ''; return v })
  return sizes.find((s) => now(sourceOf(deck, path, it, s[0], s[1])) <= room + 1) ?? sizes[sizes.length - 1]
}
const FINE = Array.from({ length: 31 }, (_, i): [number, number] => [1 - i * 0.025, 0]), fitted = new WeakSet<Document>()
/** OpenDocument only says that letters are made to fit, not how small. Worked out when a slide is first drawn; no change to the file. */
function fitAll(deck: Deck, path: string) {
  const d = deck.doc(path); if (fitted.has(d)) return; fitted.add(d); const todo = deep(d.documentElement, 'normAutofit').filter((e) => e.getAttribute('v:fit')); if (!todo.length) return
  const host = h('div', { class: 'paper', style: 'position:fixed;left:-99999px;top:0' }), go = (l: Item[]) => { for (const it of l) { if (it.kids) { go(it.kids); continue } const e = todo.find((n) => it.el.contains(n)), x = e && drawItem(deck, path, it, {}), tx = x?.querySelector<HTMLElement>('.tx:not(.hint)'), inner = tx?.firstElementChild as HTMLElement | null; if (!e || !x || !tx || !inner) continue; host.replaceChildren(x); const [z, q] = bestFit(deck, path, it, tx, inner, undefined, FINE); if (z < 1) { e.setAttribute('fontScale', String(Math.round(z * 1e5))); if (q) e.setAttribute('lnSpcReduction', String(Math.round(q * 1e5))) } } }
  document.body.append(host); try { go(deck.items(path)) } finally { host.remove() }
}
/** The whole slide in its own size. */
export function drawSlide(deck: Deck, path: string, o: Look = {}): HTMLElement {
  for (const p of [path, ...deck.under(path)]) fitAll(deck, p)
  const { w, h: H } = deck.size, box = h('div', { class: 'paper', style: `width:${w}px;height:${H}px` }), t = deck.tones(path), { e, from } = backOf(deck, path), full = preset('rect', w, H)
  let p = EMPTY; const ref = kid(e, 'bgRef'), pr = kid(e, 'bgPr')
  if (pr) p = paint(fillIn(pr), w, H, t, deck.pics(from)); else if (ref) { const i = +(att(ref, 'idx') ?? 0); p = paint(i > 1000 ? t.theme.backs[i - 1001] ?? null : t.theme.fills[i - 1] ?? null, w, H, { ...t, own: colorIn(ref) }, (id) => { const th = deck.theme(path); return th ? deck.pics(th)(id) : null }) }
  if (p.fill !== 'none' || p.image) { const b = h('div', { class: 'in' }); b.innerHTML = outline(full, w, H, p, null); box.append(b) }
  const hide = (q: string) => deck.doc(q).documentElement.getAttribute('showMasterSp') === '0', chain = deck.under(path), behind: string[] = []
  if (!hide(path)) for (const q of chain) { behind.unshift(q); if (hide(q)) break }
  for (const q of behind) for (const it of deck.items(q)) if (!it.ph) { const d = drawItem(deck, q, it, { ...o, on: path, edit: false, typing: undefined }); if (d) { d.removeAttribute('data-id'); d.classList.add('behind'); box.append(d) } }
  for (const it of deck.items(path)) { const d = drawItem(deck, path, it, o); if (d) box.append(d) }
  return box
}

// ---- tables

function drawTable(deck: Deck, path: string, it: Item, o: Look): HTMLElement {
  const tbl = deep(it.el, 'tbl')[0], t = deck.tones(path), pics = deck.pics(path), { rows, cols, cells } = cellsOf(tbl)
  const table = h('table', { class: 'tb', style: `width:${cols.reduce((a, c) => a + +(att(c, 'w') ?? 0) / EMU, 0)}px` }, h('colgroup', {}, ...cols.map((c) => h('col', { style: `width:${+(att(c, 'w') ?? 0) / EMU}px` })))), trs = rows.map((r) => { const e = h('tr', { style: `height:${+(att(r, 'h') ?? 0) / EMU}px` }); table.append(e); return e })
  for (const k of cells) {
    const p = kid(k.el, 'tcPr'), id = `${k.r},${k.c}`, look = cellLook(deck, path, it, k); let c = cellBox(k.el)
    if (look.own && /grad|blip|patt/.test(look.own.localName)) { const W = cols.slice(k.c, k.c + k.cols).reduce((a, q) => a + +(att(q, 'w') ?? 0) / EMU, 0), H = +(att(rows[k.r], 'h') ?? 0) / EMU, svg = outline(preset('rect', W, H), W, H, paint(look.own, W, H, t, pics), null); c += `;background:url("data:image/svg+xml,${encodeURIComponent(svg.replace(/position:absolute;left:0;top:0;/, ''))}") 0 0/100% 100%` } else if (look.back) c += `;background:${look.back}`
    for (const side of SIDES) { const e = look.edges[side]; if (e) c += `;border-${side}:${e.kind === 'none' ? '0 none transparent' : `${e.w}px ${e.kind} ${e.color}`}` }
    const td = h('td', { 'data-cell': id, style: c }), vert = att(p, 'vert'); if (k.rows > 1) td.rowSpan = k.rows; if (k.cols > 1) td.colSpan = k.cols
    if (vert && vert !== 'horz') td.style.writingMode = vert === 'vert270' ? 'sideways-lr' : 'vertical-rl'
    const body = kid(k.el, 'txBody')
    if (body && o.typing !== `${it.id}:${id}`) { const i = show(toDoc(body, fieldsOf(deck, o.on ?? path)), cellSource(deck, path, it, k), o.onLink && ((q, a) => o.onLink!(q, a, path))); i.className = 'txi'; td.append(i) }
    trs[k.r].append(td)
  }
  return table
}

// ---- charts

const books = new WeakMap<Document, { t: Tones; w: number; h: number; svg: string }>()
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
