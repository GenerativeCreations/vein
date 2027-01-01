/** Slides: the PowerPoint surface. Thumbnails on the left, the slide in the middle, notes below, looks on the right. */
import { clamp, fromBase64, h, mac, toBase64, type Ask, type Bytes, type Find, type Frame, type More, type Surface, type ToolId } from './kit'
import { att, deep, kid, kids, mime, NS, place } from './ooxml'
import { boxOf, byId, Deck, Draft, el as pel, gather, nv, outer, parse, piece, plain, props, setBox, things, treeOf, XML, type Box, type Bundle, type Item, type Slide } from './deck'
import { css, dml, fillIn, LN, SP, solidXml, toneOf, colorIn, EMU } from './dml'
import { adjOf, bodyOf, cellSource, cellsOf, chartPath, drawItem, drawSlide, fieldsOf, formOf, geomOf, sourceOf, wordsBox, type Cell } from './slidedraw'
import { bend, defaults, MENU, preset } from './shapes'
import { dressAll, fromDoc, looksIn, looksOf, MARKS, NUMBERS, parasAll, toDoc, Typing, type Looks, type ParaKey, type RunKey, type Doc } from './slidetypes'
import { emptyChart, newChart, putChart, Workbook, type Rows } from './deckchart'
import { type Chart, type Kind } from './chart'
import { clearMotions } from './motion'
import { present } from './show'
import { sidePanel } from './slidepanel'
import { deckAgent } from './slideagent'
import { pdfOf } from './slidepdf'

declare global { interface Window { VeinPart: Record<string, (name: string, bytes: Bytes, frame: Frame) => Promise<Surface>> } }
export interface Place { cx: number; cy: number; w: number; h: number; rot: number; fx: boolean; fy: boolean; /** How a move on the slide turns into a move inside its group. */ sx: number; sy: number }
export type Range4 = [number, number, number, number]
const CLIP = 'vein-slides:', TB = 'http://schemas.openxmlformats.org/drawingml/2006/table', CH = 'http://schemas.openxmlformats.org/drawingml/2006/chart'

export class Desk {
  at: string; picked: string[] = []; cells: Range4 | null = null; masters = false; cropping = false
  typing: { id: string; cell?: string; t: Typing; key: string; host: HTMLElement } | null = null
  tool = 'pointer'; zoom: number | null = null; k = 1; steps = 0
  el: HTMLElement; view: HTMLElement; paper: HTMLElement; over: HTMLElement; thumbs: HTMLElement; said: HTMLTextAreaElement; side: HTMLElement
  refresh: () => void = () => {}; fitting = new Set<string>(); hits: { path: string; id: string; cell?: string; from: number; to: number }[] = []; hit = -1; seek = ''
  chosen = new Set<number>()
  constructor(public deck: Deck, public frame: Frame) {
    this.at = deck.now.slides[0]?.path ?? deck.masters[0]
    this.thumbs = h('div', { class: 'thumbs', role: 'listbox', 'aria-label': 'Slides', tabindex: '0' }); this.paper = h('div'); this.over = h('div', { class: 'marks' }); this.view = h('div', { class: 'table', tabindex: '0', 'aria-label': 'Slide' }, h('div', { class: 'spread' }, this.paper, this.over))
    this.said = h('textarea', { class: 'said', placeholder: 'Notes for the speaker', 'aria-label': 'Notes', rows: '3' }) as HTMLTextAreaElement
    this.said.oninput = () => { const at = this.at; deck.change((d) => d.note(at, this.said.value), 'note' + at); frame.touch() }; this.said.onblur = () => deck.settle()
    this.el = h('div', { class: 'deck' }, this.thumbs, h('div', { class: 'mid' }, this.view, this.said)); this.side = h('div', { class: 'list look' })
  }

  // ---- where we are

  get slide(): Slide | null { return this.deck.now.slides.find((s) => s.path === this.at) ?? null }
  get index() { return this.deck.now.slides.findIndex((s) => s.path === this.at) }
  item(id: string) { return this.deck.find(this.at, id) }
  get items(): Item[] { return this.picked.map((i) => this.item(i)).filter(Boolean) as Item[] }
  one(): Item | null { return this.picked.length === 1 ? this.item(this.picked[0]) : null }
  go(path: string) { this.stop(); this.at = path; this.picked = []; this.cells = null; this.cropping = false; this.draw(); this.thumbs.querySelector('.on')?.scrollIntoView({ block: 'nearest' }) }
  pick(ids: string[], cells: Range4 | null = null) { this.stop(); this.picked = ids; this.cells = cells; this.cropping = false; this.marks(); this.refresh(); this.frame.touch() }
  /** A change to things on this slide. */
  edit(work: (d: Draft, doc: Document) => void, join = '', fit: string[] = []) {
    this.stop(); const at = this.at
    this.deck.change((d) => work(d, d.doc(at)), join); for (const f of fit) this.fitting.add(f)
    this.draw()
  }
  /** The same change to every picked thing. */
  each(work: (e: Element, it: Item, d: Draft) => void, join = '', fit = false) { const l = this.items; if (l.length) this.edit((d, doc) => { for (const it of l) { const e = byId(doc, it.id); if (e) work(e, it, d) } }, join, fit ? l.map((i) => i.id) : []) }

  // ---- places

  placeOf(it: Item): Place {
    const up = it.up, b = it.box
    if (!up) return { cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w, h: b.h, rot: b.rot, fx: b.fx, fy: b.fy, sx: 1, sy: 1 }
    const p = this.placeOf(up), i = up.inner!, sx = i.w ? p.w / i.w : 1, sy = i.h ? p.h / i.h : 1, odd = Math.abs((((b.rot % 180) + 180) % 180) - 90) < 45
    let x = (b.x + b.w / 2 - i.x) * sx - p.w / 2, y = (b.y + b.h / 2 - i.y) * sy - p.h / 2
    if (p.fx) x = -x; if (p.fy) y = -y
    const g = (p.rot * Math.PI) / 180
    return { cx: p.cx + x * Math.cos(g) - y * Math.sin(g), cy: p.cy + x * Math.sin(g) + y * Math.cos(g), w: b.w * (odd ? sy : sx), h: b.h * (odd ? sx : sy), rot: p.rot + (p.fx !== p.fy ? -b.rot : b.rot), fx: p.fx !== b.fx, fy: p.fy !== b.fy, sx, sy }
  }
  /** Turns a place on the slide into the box the file wants for the thing. */
  boxFor(it: Item, p: Place): Box {
    const up = it.up
    if (!up) return { x: p.cx - p.w / 2, y: p.cy - p.h / 2, w: p.w, h: p.h, rot: p.rot, fx: p.fx, fy: p.fy }
    const q = this.placeOf(up), i = up.inner!, sx = i.w ? q.w / i.w : 1, sy = i.h ? q.h / i.h : 1, g = (-q.rot * Math.PI) / 180, rot = q.fx !== q.fy ? q.rot - p.rot : p.rot - q.rot, odd = Math.abs((((rot % 180) + 180) % 180) - 90) < 45
    const dx = p.cx - q.cx, dy = p.cy - q.cy; let x = dx * Math.cos(g) - dy * Math.sin(g), y = dx * Math.sin(g) + dy * Math.cos(g)
    if (q.fx) x = -x; if (q.fy) y = -y
    const w = p.w / (odd ? sy : sx), h1 = p.h / (odd ? sx : sy)
    return { x: (x + q.w / 2) / sx + i.x - w / 2, y: (y + q.h / 2) / sy + i.y - h1 / 2, w, h: h1, rot, fx: q.fx !== p.fx, fy: q.fy !== p.fy }
  }
  /** Upright bounds on the slide. */
  bounds(it: Item) { const p = this.placeOf(it), g = (p.rot * Math.PI) / 180, w = Math.abs(p.w * Math.cos(g)) + Math.abs(p.h * Math.sin(g)), H = Math.abs(p.w * Math.sin(g)) + Math.abs(p.h * Math.cos(g)); return { x: p.cx - w / 2, y: p.cy - H / 2, w, h: H } }
  around(l: Item[]) { const b = l.map((i) => this.bounds(i)), x = Math.min(...b.map((q) => q.x)), y = Math.min(...b.map((q) => q.y)); return { x, y, w: Math.max(...b.map((q) => q.x + q.w)) - x, h: Math.max(...b.map((q) => q.y + q.h)) - y } }
  /** Puts things in their places; lines that hold on to them follow, and so do the columns of a table. */
  put(doc: Document, moves: [Item, Place][]) {
    for (const [it, p] of moves) {
      const e = byId(doc, it.id)!, b = this.boxFor(it, p)
      if (it.kind === 'table') { const t = cellsOf(deep(e, 'tbl')[0]), k = b.w / (it.box.w || 1), q = b.h / (it.box.h || 1); if (Math.abs(k - 1) > 1e-4) for (const c of t.cols) c.setAttribute('w', String(Math.round(+(att(c, 'w') ?? 0) * k))); if (Math.abs(q - 1) > 1e-4) for (const r of t.rows) r.setAttribute('h', String(Math.round(+(att(r, 'h') ?? 0) * q))) }
      setBox(e, b, it.kind === 'group' ? it.inner : undefined)
    }
    const at = new Map(moves.map(([i, p]) => [i.id, p])), kidsOf = (l: Item[]) => { for (const i of l) { if (i.kids && at.has(i.id)) for (const k of i.kids) at.set(k.id, null as never); if (i.kids) kidsOf(i.kids) } }
    kidsOf(moves.map(([i]) => i))
    for (const l of this.deck.items(this.at)) if (l.kind === 'line' && !moves.some(([i]) => i.id === l.id)) {
      const c = deep(kids(l.el)[0], 'stCxn')[0], z = deep(kids(l.el)[0], 'endCxn')[0]
      if (![c, z].some((q) => q && at.has(att(q, 'id') ?? ''))) continue
      const ends = this.ends(l), spot = (q: Element | undefined, was: [number, number]): [number, number] => { if (!q) return was; const it = this.item(att(q, 'id') ?? ''); if (!it) return was; return this.sites(it, at.get(it.id) ?? this.placeOf(it))[+(att(q, 'idx') ?? 0)] ?? was }
      setBox(byId(doc, l.id)!, this.boxFor(l, span(spot(c, ends[0]), spot(z, ends[1]), l.box)))
    }
  }
  /** Where lines can hold on to a shape. */
  sites(it: Item, p = this.placeOf(it)): [number, number][] {
    const g = (p.rot * Math.PI) / 180, name = att(geomOf(it), 'prst') ?? 'rect', a = Math.SQRT1_2 / 2, u: [number, number][] = /ellipse|Connector/.test(name) ? [[0, -0.5], [-a, -a], [-0.5, 0], [-a, a], [0, 0.5], [a, a], [0.5, 0], [a, -a]] : name === 'triangle' ? [[0, -0.5], [-0.25, 0], [-0.5, 0.5], [0, 0.5], [0.5, 0.5], [0.25, 0]] : [[0, -0.5], [-0.5, 0], [0, 0.5], [0.5, 0]]
    return u.map(([x, y]) => { const X = x * p.w * (p.fx ? -1 : 1), Y = y * p.h * (p.fy ? -1 : 1); return [p.cx + X * Math.cos(g) - Y * Math.sin(g), p.cy + X * Math.sin(g) + Y * Math.cos(g)] })
  }
  ends(l: Item): [[number, number], [number, number]] { const p = this.placeOf(l), g = (p.rot * Math.PI) / 180, at = (x: number, y: number): [number, number] => { const X = (p.fx ? -x : x) * p.w, Y = (p.fy ? -y : y) * p.h; return [p.cx + X * Math.cos(g) - Y * Math.sin(g), p.cy + X * Math.sin(g) + Y * Math.cos(g)] }; return [at(-0.5, -0.5), at(0.5, 0.5)] }

  // ---- drawing

  private shown = new Map<string, unknown[]>()
  draw(): void {
    const { deck } = this
    if (!deck.now.slides.some((s) => s.path === this.at) && !(this.masters && deck.has(this.at))) { this.masters = false; this.at = deck.now.slides[clamp(this.last, 0, deck.now.slides.length - 1)]?.path ?? deck.masters[0]; this.picked = [] }
    this.last = Math.max(0, this.index); this.picked = this.picked.filter((i) => this.item(i)); if (!this.picked.length) this.cells = null
    const p = drawSlide(deck, this.at, { edit: true }); this.paper.replaceWith(p); this.paper = p
    this.scale()
    if (this.fitting.size) { const l = [...this.fitting]; this.fitting.clear(); if (this.refit(l)) return this.draw() }
    this.marks(); this.list(); this.notes(); this.refresh(); this.frame.touch()
  }
  private last = 0
  notes() { const n = this.masters ? '' : this.deck.notes(this.at); this.said.hidden = this.masters; if (document.activeElement !== this.said && this.said.value !== n) this.said.value = n }
  scale() {
    const { w, h: H } = this.deck.size, r = this.view
    this.k = this.zoom ?? clamp(Math.min((r.clientWidth - 44) / w, (r.clientHeight - 44) / H), 0.05, 4)
    this.paper.style.transform = `scale(${this.k})`; const s = this.paper.parentElement!; s.style.width = w * this.k + 'px'; s.style.height = H * this.k + 'px'
  }
  private watch = new IntersectionObserver((l) => { for (const e of l) if (e.isIntersecting) this.mini(e.target as HTMLElement) }, { rootMargin: '400px' })
  private mini(b: HTMLElement) {
    const path = b.dataset.path!, box = b.querySelector('.pic')!, k = (this.masters && b.classList.contains('sub') && !b.classList.contains('top') ? 116 : 138) / this.deck.size.w, s = drawSlide(this.deck, path, { small: !this.masters })
    s.style.transform = `scale(${k})`; box.replaceChildren(s); (box as HTMLElement).style.cssText = `width:${this.deck.size.w * k}px;height:${this.deck.size.h * k}px`; this.shown.set(path, this.stamp(path)); this.watch.unobserve(b)
  }
  private stamp(path: string): unknown[] { const { deck } = this, p = deck.part(path)!, c = [...p.rels.values()].filter((r) => r.type === 'chart').map((r) => deck.part(r.target)?.doc); return [p.doc, ...deck.under(path).map((q) => deck.doc(q)), deck.theme(path) && deck.part(deck.theme(path)!)?.doc, deck.size.w, deck.size.h, ...c] }
  list() {
    const { deck } = this, rows: { path: string; key: number; label: string; sub?: boolean }[] = this.masters ? deck.masters.flatMap((m, i) => [{ path: m, key: -1 - i, label: 'Master' }, ...deck.layouts(m).map((l, j) => ({ path: l, key: -100 * (i + 1) - j, label: deck.nameOf(l), sub: true }))]) : deck.now.slides.map((s, i) => ({ path: s.path, key: s.key, label: String(i + 1) }))
    const have = new Map([...this.thumbs.querySelectorAll<HTMLElement>('.thumb')].map((e) => [e.dataset.path!, e])), out: HTMLElement[] = []
    for (const r of rows) {
      let b = have.get(r.path)
      if (!b) { b = h('button', { class: 'thumb' + (r.sub ? ' sub' : this.masters ? ' sub top' : ''), role: 'option', 'data-path': r.path, draggable: true, tabindex: '-1' }, h('span', { class: 'n' }), h('div', { class: 'pic', style: `width:138px;height:${(138 * deck.size.h) / deck.size.w}px` })); this.wireThumb(b, r.key) }
      b.querySelector('.n')!.textContent = r.label; const on = this.at === r.path; b.classList.toggle('on', on || (this.chosen.has(r.key) && this.chosen.size > 1)); b.setAttribute('aria-selected', String(on)); b.classList.toggle('off', !this.masters && deck.hidden(r.path)); b.setAttribute('aria-label', this.masters ? r.label : `Slide ${r.label}${deck.title(r.path) ? ': ' + deck.title(r.path) : ''}`)
      const was = this.shown.get(r.path), is = this.stamp(r.path)
      if (!was || was.length !== is.length || was.some((x, i) => x !== is[i])) { if (on && was) this.mini(b); else { this.watch.unobserve(b); this.watch.observe(b) } }
      out.push(b)
    }
    if (out.length !== this.thumbs.children.length || out.some((e, i) => this.thumbs.children[i] !== e)) this.thumbs.replaceChildren(...out)
  }
  /** The slides picked on the left, or the one shown. */
  get many(): Slide[] { const l = this.deck.now.slides.filter((s) => this.chosen.has(s.key)); return l.length > 1 && l.some((s) => s.path === this.at) ? l : this.slide ? [this.slide] : [] }
  private wireThumb(b: HTMLElement, key: number) {
    b.onclick = (e) => {
      const all = this.deck.now.slides, i = all.findIndex((s) => s.key === key)
      if (e.shiftKey && !this.masters) { const j = this.index; this.chosen = new Set(all.slice(Math.min(i, j), Math.max(i, j) + 1).map((s) => s.key)); this.list(); return }
      if ((mac ? e.metaKey : e.ctrlKey) && !this.masters) { if (!this.chosen.size && this.slide) this.chosen.add(this.slide.key); if (this.chosen.has(key) && this.chosen.size > 1) this.chosen.delete(key); else this.chosen.add(key); this.list(); return }
      this.chosen = new Set([key]); this.go(b.dataset.path!); this.thumbs.focus({ preventScroll: true })
    }
    b.ondragstart = (e) => { if (this.masters) return e.preventDefault(); if (!this.chosen.has(key)) { this.chosen = new Set([key]) } e.dataTransfer!.setData('text/vein-slide', String(key)); e.dataTransfer!.effectAllowed = 'move' }
    b.ondragover = (e) => { if (!e.dataTransfer?.types.includes('text/vein-slide')) return; e.preventDefault(); const r = b.getBoundingClientRect(), low = e.clientY > r.top + r.height / 2; b.classList.toggle('dropb', low); b.classList.toggle('dropt', !low) }
    b.ondragleave = () => b.classList.remove('dropt', 'dropb')
    b.ondrop = (e) => { e.preventDefault(); const low = b.classList.contains('dropb'); b.classList.remove('dropt', 'dropb'); const all = this.deck.now.slides, moving = all.filter((s) => this.chosen.has(s.key)), i = all.findIndex((s) => s.key === key) + (low ? 1 : 0); this.moveSlides(moving, i) }
  }
  moveSlides(l: Slide[], to: number) {
    const all = this.deck.now.slides, before = all.slice(0, to).filter((s) => !l.includes(s)), after = all.slice(to).filter((s) => !l.includes(s)), next = [...before, ...l, ...after]
    if (next.every((s, i) => s === all[i])) return
    this.stop(); this.deck.change((d) => { d.slides = next; d.sync() }); this.draw()
  }

  /** The frames, handles and guides over the slide. */
  marks(lines: [number, number, number, number][] = []) {
    const o = this.over, k = this.k, list = this.items; o.replaceChildren()
    for (const [x1, y1, x2, y2] of lines) o.append(h('i', { class: 'guide', style: `left:${x1 * k}px;top:${y1 * k}px;width:${Math.max(1, (x2 - x1) * k)}px;height:${Math.max(1, (y2 - y1) * k)}px` }))
    for (const m of this.hitBoxes()) o.append(m)
    for (const it of list) {
      const p = this.placeOf(it), typing = this.typing?.id === it.id, only = list.length === 1 && !typing, f = h('div', { class: 'pickbox' + (typing ? ' typing' : ''), style: `left:${(p.cx - p.w / 2) * k}px;top:${(p.cy - p.h / 2) * k}px;width:${p.w * k}px;height:${p.h * k}px;transform:rotate(${p.rot}deg)` })
      if (it.up) f.classList.add('inner')
      if (it.kind === 'table' && it.id === this.picked[0]) this.tableMarks(f, it)
      if (only && (it.kind === 'line' || formOf(it, 10, 10).open) && !this.cropping) { for (const [i, e] of this.ends(it).entries()) o.append(h('b', { class: 'grip dot', 'data-end': i, style: `left:${e[0] * k}px;top:${e[1] * k}px` })); this.bendMarks(it, p); f.classList.add('bare'); o.append(f); continue }
      if (only) {
        if (this.cropping) { const g = this.ghost(it, p); if (g) f.append(g); f.classList.add('crop') }
        const names = this.cropping ? ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] : it.kind === 'table' ? ['e', 's', 'se'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'], small = p.w * k < 34, low = p.h * k < 34
        for (const n of names) if (!((small && /^[ns]$/.test(n)) || (low && /^[ew]$/.test(n)))) f.append(h('b', { class: 'grip ' + n, 'data-grip': n }))
        if (it.kind !== 'table' && it.kind !== 'chart' && !this.cropping) f.append(h('b', { class: 'turn', 'data-turn': 1, title: 'Turn' }))
        if (!this.cropping) this.bendMarks(it, p)
      }
      o.append(f)
    }
  }
  private bendMarks(it: Item, p: Place) {
    if (it.kind !== 'shape' && it.kind !== 'line' && it.kind !== 'picture') return
    const g = (p.rot * Math.PI) / 180
    formOf(it, p.w, p.h).handles.forEach((q, i) => { const a = { ...defaults(att(geomOf(it), 'prst') ?? 'rect'), ...adjOf(geomOf(it)) }, [x, y] = q.at(a), X = (x - p.w / 2) * (p.fx ? -1 : 1), Y = (y - p.h / 2) * (p.fy ? -1 : 1); this.over.append(h('b', { class: 'grip bend', 'data-bend': i, title: 'Change the shape', style: `left:${(p.cx + X * Math.cos(g) - Y * Math.sin(g)) * this.k}px;top:${(p.cy + X * Math.sin(g) + Y * Math.cos(g)) * this.k}px` })) })
  }
  private tableMarks(f: HTMLElement, it: Item) {
    const k = this.k, t = this.paper.querySelector<HTMLTableElement>(`[data-id="${CSS.escape(it.id)}"] table`); if (!t) return
    let x = 0; const { cols } = cellsOf(deep(it.el, 'tbl')[0])
    cols.forEach((c, i) => { x += +(att(c, 'w') ?? 0) / EMU; f.append(h('u', { class: 'cols', 'data-col': i, style: `left:${x * k}px` })) }); let y = 0
    ;[...t.rows].forEach((r, i) => { y += r.offsetHeight; f.append(h('u', { class: 'rows', 'data-row': i, style: `top:${y * k}px` })) })
    if (this.cells) for (const c of this.cellList(it)) { const e = t.querySelector<HTMLElement>(`[data-cell="${c.r},${c.c}"]`); if (e) f.append(h('i', { class: 'cellon', style: `left:${e.offsetLeft * k}px;top:${e.offsetTop * k}px;width:${e.offsetWidth * k}px;height:${e.offsetHeight * k}px` })) }
  }
  private ghost(it: Item, p: Place) { const b = kid(it.el, 'blipFill'), s = kid(b, 'srcRect'), n = (q: string) => +(att(s, q) ?? 0) / 1e5, url = this.deck.pics(this.at)(att(kid(b, 'blip'), 'embed') ?? ''); if (!url) return null; const w = p.w / (1 - n('l') - n('r')), H = p.h / (1 - n('t') - n('b')); return h('img', { class: 'ghost', src: url, style: `left:${-n('l') * w * this.k}px;top:${-n('t') * H * this.k}px;width:${w * this.k}px;height:${H * this.k}px` }) }
  cellList(it: Item): Cell[] { if (!this.cells) return []; const [a, b, c, d] = this.cells; return cellsOf(deep(it.el, 'tbl')[0]).cells.filter((q) => q.r <= Math.max(a, c) && q.r + q.rows > Math.min(a, c) && q.c <= Math.max(b, d) && q.c + q.cols > Math.min(b, d)) }

  // ---- typing

  bodies(doc: Document, it: Item): Element[] {
    const e = byId(doc, it.id); if (!e) return []
    if (it.kind === 'table') { const all = cellsOf(deep(e, 'tbl')[0]).cells, on = this.cells ? new Set(this.cellList(it).map((c) => `${c.r},${c.c}`)) : null; return all.filter((c) => !on || on.has(`${c.r},${c.c}`)).map((c) => kid(c.el, 'txBody')!).filter(Boolean) }
    if (it.kind === 'group') return deep(e, 'txBody')
    const b = kid(e, 'txBody'); return b ? [b] : []
  }
  srcOf(it: Item, cell?: string) { if (cell) { const c = cellsOf(deep(it.el, 'tbl')[0]).cells.find((q) => `${q.r},${q.c}` === cell)!; return cellSource(this.deck, this.at, it, c) } return sourceOf(this.deck, this.at, it) }
  begin(id: string, o: { cell?: string; point?: { x: number; y: number }; all?: boolean } = {}) {
    if (this.typing?.id === id && this.typing.cell === o.cell) return
    this.stop(); const it = this.item(id); if (!it || (it.kind !== 'shape' && !o.cell)) return
    this.picked = [id]; this.cells = o.cell ? (o.cell.split(',').flatMap((n) => [+n]).concat(o.cell.split(',').map(Number)) as Range4) : null
    const cellEl = o.cell ? cellsOf(deep(it.el, 'tbl')[0]).cells.find((q) => `${q.r},${q.c}` === o.cell)!.el : null, body = cellEl ? kid(cellEl, 'txBody') : kid(it.el, 'txBody'), doc = body ? toDoc(body, fieldsOf(this.deck, this.at)) : toDoc(parse(`<a:x ${XML}><a:p/></a:x>`).documentElement, (_, t) => t)
    const src = this.srcOf(it, o.cell), host = h('div', { class: 'txi' }), box = this.paper.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)!
    if (o.cell) { const td = box.querySelector<HTMLElement>(`[data-cell="${o.cell}"]`)!; td.replaceChildren(host) }
    else { const p = this.placeOf(it), z = wordsBox(it, formOf(it, p.w, p.h), p.w, p.h); box.querySelector('.tx')?.remove(); box.classList.remove('hollow'); host.style.cssText = z.inner; box.append(h('div', { class: 'tx live', style: z.style }, host)) }
    const key = 'type' + ++this.steps
    const t = new Typing(host, doc, src, {
      change: (d) => { if (this.typing) this.typed(d) }, touch: () => this.frame.touch(), leave: () => { this.stop(); this.view.focus({ preventScroll: true }) },
      next: o.cell ? (backwards) => this.nextCell(backwards) : undefined,
    })
    this.typing = { id, cell: o.cell, t, key, host }
    if (o.point) { const at = t.view.posAtCoords({ left: o.point.x, top: o.point.y }); if (at) t.select(at.pos); else t.select(doc.content.size - 1) } else if (o.all) t.select(); else t.select(doc.content.size - 1)
    t.view.focus(); this.marks(); this.refresh(); this.frame.touch()
  }
  private nextCell(backwards: boolean): boolean {
    const y = this.typing!, it = this.item(y.id)!, all = cellsOf(deep(it.el, 'tbl')[0]).cells, i = all.findIndex((c) => `${c.r},${c.c}` === y.cell) + (backwards ? -1 : 1)
    if (i < 0) return true
    if (i >= all.length) { this.tableOp('row', 1); const r = cellsOf(deep(this.item(y.id)!.el, 'tbl')[0]).rows.length - 1; this.begin(y.id, { cell: `${r},0` }); return true }
    this.begin(y.id, { cell: `${all[i].r},${all[i].c}`, all: true }); return true
  }
  /** Writes what was typed into the file at once, so that thumbnails, saving and undo always see it. */
  private typed(doc: Doc) {
    const y = this.typing!, at = this.at
    this.deck.change((d) => { const b = this.bodyFor(d.doc(at), y.id, y.cell); fromDoc(doc, b, fieldsOf(this.deck, at)) }, y.key)
    this.settleBox(); this.marks(); this.list(); this.frame.touch()
  }
  private bodyFor(d: Document, id: string, cell?: string): Element {
    const e = byId(d, id)!, own = cell ? cellsOf(deep(e, 'tbl')[0]).cells.find((q) => `${q.r},${q.c}` === cell)!.el : e
    let b = kid(own, 'txBody'); if (!b) { b = piece(d, cell ? '<a:txBody><a:bodyPr/><a:lstStyle/></a:txBody>' : '<p:txBody><a:bodyPr/><a:lstStyle/></p:txBody>'); if (cell) own.prepend(b); else own.insertBefore(b, kid(own, 'extLst')) } return b
  }
  /** Letters shrink or the box grows while typing, as its settings say. */
  private settleBox() {
    const y = this.typing; if (!y) return
    if (this.refit([y.id])) {
      const it = this.item(y.id)!; if (y.cell) return
      const n = drawItem(this.deck, this.at, it, { edit: true, typing: y.id }), box = this.paper.querySelector<HTMLElement>(`[data-id="${CSS.escape(y.id)}"]`)!
      if (n) { const f = it.up ? null : n.style.cssText; if (f) box.style.cssText = f; box.querySelector(':scope>.in')?.replaceWith(n.querySelector(':scope>.in')!) }
      const p = this.placeOf(it), z = wordsBox(it, formOf(it, p.w, p.h), p.w, p.h); (box.querySelector('.tx.live') as HTMLElement).style.cssText = z.style; y.t.redress(this.srcOf(it))
    }
  }
  stop() {
    const y = this.typing; if (!y) return
    this.typing = null; y.t.close(); this.deck.settle()
    // An empty text box that was only just drawn is gone again.
    const it = this.item(y.id)
    if (it && !y.cell && !it.ph && it.kind === 'shape' && att(kid(kids(it.el)[0], 'cNvSpPr'), 'txBox') === '1' && !kids(kid(it.el, 'txBody')).some((p) => plain(p))) { const at = this.at; this.deck.change((d) => { const doc = d.doc(at); clearMotions(doc, new Set([y.id])); outer(byId(doc, y.id)!).remove() }, y.key); this.deck.settle(); this.picked = [] }
    this.draw()
  }
  /** Measures words in their boxes. True when something had to change. */
  refit(ids: string[]): boolean {
    const jobs: ((d: Draft) => void)[] = [], at = this.at
    for (const id of ids) {
      const it = this.item(id), box = this.paper.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`); if (!it || !box) continue
      if (it.kind === 'table') {
        const t = box.querySelector('table') as HTMLTableElement, hs = [...t.rows].map((r) => r.offsetHeight), was = cellsOf(deep(it.el, 'tbl')[0]).rows.map((r) => +(att(r, 'h') ?? 0) / EMU), sum = hs.reduce((a, b) => a + b, 0)
        if (hs.some((v, i) => v > was[i] + 0.6) || Math.abs(sum - it.box.h) > 1) jobs.push((d) => { const e = byId(d.doc(at), id)!; cellsOf(deep(e, 'tbl')[0]).rows.forEach((r, i) => { if (hs[i] > was[i] + 0.6) r.setAttribute('h', String(Math.round(hs[i] * EMU))) }); const x = kid(kid(e, 'xfrm'), 'ext'); if (x) x.setAttribute('cy', String(Math.round(sum * EMU))) })
        continue
      }
      if (it.kind !== 'shape') continue
      const b = bodyOf(it), tx = box.querySelector<HTMLElement>('.tx:not(.hint)'), inner = tx?.firstElementChild as HTMLElement | null; if (!tx || !inner || !b.fit) continue
      if (b.fit === 'grow') {
        const f = formOf(it, it.box.w, it.box.h), lost = it.box.h - (f.text[3] - f.text[1]), need = inner.offsetHeight + b.t + b.b + lost, lostW = it.box.w - (f.text[2] - f.text[0]), wide = b.wrap ? it.box.w : inner.offsetWidth + b.l + b.r + lostW
        if (/vert/.test(b.vert) || (Math.abs(need - it.box.h) < 0.6 && Math.abs(wide - it.box.w) < 0.6)) continue
        const h0 = it.box.h, up = b.anchor === 'ctr' ? 0.5 : b.anchor === 'b' ? 1 : 0, al = getComputedStyle(inner.firstElementChild ?? inner).textAlign, side = b.wrap ? 0 : al === 'center' ? 0.5 : al === 'right' ? 1 : 0
        const p: Place = this.placeOf(it), g = (p.rot * Math.PI) / 180, dy = (need - h0) * (0.5 - up), dx = (wide - it.box.w) * (0.5 - side), q = { ...p, w: (wide * p.w) / it.box.w, h: (need * p.h) / h0, cx: p.cx + dx * Math.cos(g) - dy * Math.sin(g), cy: p.cy + dx * Math.sin(g) + dy * Math.cos(g) }
        jobs.push((d) => this.put(d.doc(at), [[it, q]]))
      } else {
        const room = tx.clientHeight - parseFloat(tx.style.paddingTop || '0') - parseFloat(tx.style.paddingBottom || '0') || it.box.h - b.t - b.b, cy = this.typing?.id === id ? this.typing.t : null, tries: [number, number][] = [[1, 0], [0.925, 0.1], [0.925, 0.2], [0.85, 0.2], [0.775, 0.2], [0.7, 0.2], [0.625, 0.2], [0.55, 0.2], [0.475, 0.2], [0.4, 0.2], [0.325, 0.2], [0.25, 0.2]]
        let best: [number, number] = tries[tries.length - 1]
        for (const s of tries) { const src = sourceOf(this.deck, at, it, s[0], s[1]); let height: number; if (cy) { cy.redress(src); height = inner.offsetHeight } else { const t = h('div', { class: 'txi', style: inner.style.cssText }); t.append(...measure(toDoc(kid(it.el, 'txBody')!, fieldsOf(this.deck, at)), src)); tx.append(t); inner.style.display = 'none'; height = t.offsetHeight; t.remove(); inner.style.display = '' } if (height <= room + 1) { best = s; break } }
        if (Math.abs(best[0] - b.scale) > 0.001 || Math.abs(best[1] - b.tight) > 0.001) jobs.push((d) => { const doc = d.doc(at), p = this.bodyPr(byId(doc, id)!), n = kid(p, 'normAutofit') ?? (() => { const q = piece(doc, '<a:normAutofit/>'); autofit(p, q); return q })(); if (best[0] === 1) { n.removeAttribute('fontScale'); n.removeAttribute('lnSpcReduction') } else { n.setAttribute('fontScale', String(Math.round(best[0] * 1e5))); if (best[1]) n.setAttribute('lnSpcReduction', String(Math.round(best[1] * 1e5))); else n.removeAttribute('lnSpcReduction') } })
        else if (cy) cy.redress(this.srcOf(it))
      }
    }
    if (!jobs.length) return false
    // Belongs to the step that made it needed.
    this.deck.amend((d) => jobs.forEach((j) => j(d)))
    return true
  }
  bodyPr(e: Element): Element { const d = e.ownerDocument; let t = kid(e, 'txBody'); if (!t) { t = piece(d, '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>'); e.insertBefore(t, kid(e, 'extLst')) } let b = kid(t, 'bodyPr'); if (!b) { b = piece(d, '<a:bodyPr/>'); t.prepend(b) } return b }

  // ---- looks of words, typed in or not

  looks(): Looks | null {
    if (this.typing) return this.typing.t.looks()
    const l = this.items.flatMap((it) => (it.kind === 'group' ? flat(it) : [it])).filter((i) => i.kind === 'shape' || i.kind === 'table'); if (!l.length) return null
    const all = l.flatMap((it) => (it.kind === 'table' ? (this.cells ? this.cellList(it) : cellsOf(deep(it.el, 'tbl')[0]).cells).slice(0, 40).flatMap((c) => { const b = kid(c.el, 'txBody'); return b ? looksIn(b, cellSource(this.deck, this.at, it, c)) : [] }) : kid(it.el, 'txBody') ? looksIn(kid(it.el, 'txBody')!, this.srcOf(it)) : []))
    return all.length ? looksOf(all) : null
  }
  words(k: RunKey, v: string) {
    if (this.typing) { this.typing.t.run(k, v); this.typing.t.view.focus(); return }
    this.each((e, it) => { for (const b of this.bodies(e.ownerDocument, it)) dressAll(b, k, v) }, '', true)
  }
  paras(k: ParaKey, v: string | ((p: { level: number; left: number; first: number }) => string)) {
    if (this.typing) { this.typing.t.para(k, v); this.typing.t.view.focus(); return }
    this.each((e, it) => { for (const b of this.bodies(e.ownerDocument, it)) { const c = b.parentElement!.localName === 'tc' ? cellsOf(deep(it.el, 'tbl')[0]).cells[0] : null; parasAll(b, k, v, c ? cellSource(this.deck, this.at, it, c) : this.srcOf(it)) } }, '', true)
  }

  // ---- fills and lines

  fillWith(make: (d: Draft, doc: Document) => Element | null, join = '') {
    this.each((e, it, d) => {
      const f = make(d, e.ownerDocument), into = (p: Element, order: string[]) => { kids(p).filter((q) => fillIn({ children: [q] } as never)).forEach((q) => q.remove()); if (f) place(p, f.cloneNode(true) as Element, order) }
      if (it.kind === 'table') { for (const c of cellsOf(deep(e, 'tbl')[0]).cells) if (!this.cells || this.cellList(it).some((q) => q.r === c.r && q.c === c.c)) { let p = kid(c.el, 'tcPr'); if (!p) { p = piece(e.ownerDocument, '<a:tcPr/>'); c.el.append(p) } into(p, 'lnL lnR lnT lnB lnTlToBr lnBlToTr cell3D noFill solidFill gradFill blipFill pattFill grpFill headers extLst'.split(' ')) } }
      else for (const t of it.kind === 'group' ? flatEl(e) : [e]) if (t.localName !== 'cxnSp') into(props(t) ?? t, SP)
    }, join)
  }
  line(work: (ln: Element, doc: Document) => void, join = '') {
    this.each((e) => { const doc = e.ownerDocument; for (const t of e.localName === 'grpSp' ? flatEl(e) : [e]) { const p = props(t); if (!p) continue; let l = kid(p, 'ln'); if (!l) { l = piece(doc, '<a:ln/>'); place(p, l, SP) } work(l, doc) } }, join)
  }
  lineColor(v: string) { this.line((l, doc) => { kids(l).filter((q) => /Fill$/.test(q.localName)).forEach((q) => q.remove()); place(l, v ? solidXml(doc, v) : dml(doc, 'noFill'), LN) }) }

  // ---- things

  frames(uri: string, inner: string, name: string, b: { x: number; y: number; w: number; h: number }, doc: Document, id: string) { const e = (n: number) => Math.round(n * EMU); return piece(doc, `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${name} ${id}"/><p:cNvGraphicFramePr>${/table$/.test(uri) ? '<a:graphicFrameLocks noGrp="1"/>' : ''}</p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${e(b.x)}" y="${e(b.y)}"/><a:ext cx="${e(b.w)}" cy="${e(b.h)}"/></p:xfrm><a:graphic><a:graphicData uri="${uri}">${inner}</a:graphicData></a:graphic></p:graphicFrame>`) }
  /** Adds something to this slide and picks it. */
  add(make: (d: Draft, doc: Document, id: string) => Element, instead?: string): string {
    this.stop(); let id = ''; const at = this.at
    this.deck.change((d) => { const doc = d.doc(at), t = treeOf(doc); id = d.nextId(doc); const e = make(d, doc, id); t.insertBefore(e, kid(t, 'extLst')); if (instead) { clearMotions(doc, new Set([instead])); const old = byId(doc, instead); if (old) outer(old).remove() } })
    this.picked = [id]; this.cells = null; this.fitting.add(id); this.draw(); return id
  }
  /** Where a new picture, table or chart goes: an empty placeholder that wants one, or the middle. */
  room(kinds: RegExp, w: number, H: number, fill = false): { box: { x: number; y: number; w: number; h: number }; instead?: string } {
    const S = this.deck.size, all = this.deck.items(this.at).filter((i) => i.ph && kinds.test(i.ph.type) && !kids(kid(i.el, 'txBody')).some((p) => plain(p))), it = all.find((i) => this.picked.includes(i.id)) ?? all[0]
    if (it && !this.masters) { const b = it.box, k = fill ? 0 : Math.min(b.w / w, b.h / H); return { box: k ? { x: b.x + (b.w - w * k) / 2, y: b.y + (b.h - H * k) / 2, w: w * k, h: H * k } : { x: b.x, y: b.y, w: b.w, h: b.h }, instead: it.id } }
    const k = Math.min(1, (S.w * 0.8) / w, (S.h * 0.8) / H); return { box: { x: (S.w - w * k) / 2, y: (S.h - H * k) / 2, w: w * k, h: H * k } }
  }
  async picture(bytes: Bytes, name: string, at?: { x: number; y: number }, instead?: string): Promise<string | null> {
    let ext = name.split('.').pop()!.toLowerCase(), b = bytes; const type = mime('x.' + ext), url = URL.createObjectURL(new Blob([bytes], { type })), i = new Image(); i.src = url
    try { await i.decode() } catch { this.frame.say('This picture could not be read.'); URL.revokeObjectURL(url); return null }
    let W = i.naturalWidth || 300, H = i.naturalHeight || 200
    // PowerPoint knows no WebP or AVIF, and shows an SVG only with a picture beside it.
    if (!/^(png|jpe?g|gif|bmp)$/.test(ext)) { const c = h('canvas', { width: W, height: H }) as HTMLCanvasElement; c.getContext('2d')!.drawImage(i, 0, 0, W, H); b = new Uint8Array(await (await new Promise<Blob>((ok) => c.toBlob((q) => ok(q!), 'image/png'))).arrayBuffer()); ext = 'png' }
    URL.revokeObjectURL(url); if (ext === 'jpeg') ext = 'jpg'
    if (instead) { const it = this.item(instead)!; this.edit((d, doc) => { const f = kid(byId(doc, instead), 'blipFill')!, q = kid(f, 'blip')!; q.setAttributeNS(NS.r, 'r:embed', d.link(this.at, 'image', d.blob('ppt/media', 'image', ext, b, mime('x.' + ext)))); deep(q, 'svgBlip').forEach((s) => s.parentElement!.remove()); kid(f, 'srcRect')?.remove(); const p = this.placeOf(it), k = Math.min(p.w / W, p.h / H); this.put(doc, [[it, { ...p, w: W * k, h: H * k }]]) }); return instead }
    const r = at ? { box: { x: at.x - W / 2, y: at.y - H / 2, w: W, h: H }, instead: undefined } : this.room(/^(pic|obj|clipArt)$/, W, H), S = this.deck.size; if (at) { const k = Math.min(1, (S.w * 0.6) / W, (S.h * 0.6) / H); r.box = { x: at.x - (W * k) / 2, y: at.y - (H * k) / 2, w: W * k, h: H * k } }
    return this.add((d, doc, id) => { const rid = d.link(this.at, 'image', d.blob('ppt/media', 'image', ext, b, mime('x.' + ext))), e = piece(doc, `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`); setBox(e, { ...r.box, rot: 0, fx: false, fy: false }); return e }, r.instead)
  }
  shape(name: string, b: Box, text = ''): string {
    const line = /^(line|arrow|twoArrow|.*Connector\d)$/.test(name), g = name === 'arrow' || name === 'twoArrow' ? 'straightConnector1' : name === 'line' ? 'line' : name, box = name === 'textbox'
    return this.add((_d, doc, id) => {
      const st = `<p:style><a:lnRef idx="${line ? 1 : 2}"><a:schemeClr val="accent1">${line ? '' : '<a:shade val="50000"/>'}</a:schemeClr></a:lnRef><a:fillRef idx="${line ? 0 : 1}"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="${line ? 'tx1' : 'lt1'}"/></a:fontRef></p:style>`
      const e = piece(doc, line ? `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="Line ${id}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:prstGeom prst="${g}"><a:avLst/></a:prstGeom><a:ln w="19050">${name === 'twoArrow' ? '<a:headEnd type="triangle"/>' : ''}${/rrow/.test(name) ? '<a:tailEnd type="triangle"/>' : ''}</a:ln></p:spPr>${st}</p:cxnSp>`
        : `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${box ? 'Text' : 'Shape'} ${id}"/><p:cNvSpPr${box ? ' txBox="1"' : ''}/><p:nvPr/></p:nvSpPr><p:spPr><a:prstGeom prst="${box ? 'rect' : g}"><a:avLst/></a:prstGeom>${box ? '<a:noFill/>' : ''}</p:spPr>${box ? '' : st}<p:txBody><a:bodyPr ${box ? `wrap="${b.w < 8 ? 'none' : 'square'}" rtlCol="0"` : 'rtlCol="0" anchor="ctr"'}>${box ? '<a:spAutoFit/>' : ''}</a:bodyPr><a:lstStyle/><a:p>${box ? '' : '<a:pPr algn="ctr"/>'}</a:p></p:txBody></p:sp>`)
      if (text) { const t = kid(e, 'txBody')!; text.split('\n').forEach((l, i) => { const p = i ? piece(doc, '<a:p/>') : kid(t, 'p')!, r = piece(doc, '<a:r><a:rPr/><a:t/></a:r>'); kid(r, 't')!.textContent = l; p.append(r); if (i) { const o = kid(kid(t, 'p'), 'pPr'); if (o) p.prepend(o.cloneNode(true)); t.append(p) } }) }
      setBox(e, box ? { ...b, w: Math.max(b.w, 20), h: Math.max(b.h, 28) } : b); return e
    })
  }
  table(rows: number, cols: number, values?: unknown[][]): string {
    const S = this.deck.size, r = this.room(/^(tbl|obj)$/, S.w * 0.75, rows * 38, true), w = r.box.w, id0 = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}'
    const xml = `<a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>${id0}</a:tableStyleId></a:tblPr><a:tblGrid>${`<a:gridCol w="${Math.round((w / cols) * EMU)}"/>`.repeat(cols)}</a:tblGrid>${`<a:tr h="${Math.round(38 * EMU)}">${'<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>'.repeat(cols)}</a:tr>`.repeat(rows)}</a:tbl>`
    const id = this.add((_d, doc, n) => { const e = this.frames(TB, xml, 'Table', { ...r.box, h: rows * 38 }, doc, n); if (values) fillCells(e, values, 0, 0); return e }, r.instead)
    return id
  }
  chart(kind: Kind, rows: Rows | null = null): string {
    const S = this.deck.size, r = this.room(/^(chart|obj)$/, S.w * 0.7, S.h * 0.65, true), pal = [1, 2, 3, 4, 5, 6].map((i) => '#' + this.deck.tones(this.at).theme.colors['accent' + i])
    return this.add((d, doc, id) => { const p = d.free('ppt/charts', 'chart', 'xml'); d.add(p, emptyChart(), new Map(), 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml'); putChart(d, p, null, newChart(kind, rows, pal)); const rid = d.link(this.at, 'chart', p); return this.frames(CH, `<c:chart xmlns:c="${CH}" r:id="${rid}"/>`, 'Chart', r.box, doc, id) }, r.instead)
  }
  bookOf(it: Item) { const p = chartPath(this.deck, this.at, it); return p ? new Workbook(this.deck, this.at, p) : null }
  setChart(it: Item, by: Partial<Chart> | ((c: Chart, w: Workbook) => Chart), join = '') { const w = this.bookOf(it); if (!w) return; const next = typeof by === 'function' ? by(w.chart, w) : { ...w.chart, ...by }; this.edit((d) => putChart(d, w.part, w.chart, next), join) }

  remove() {
    if (!this.picked.length) return
    if (this.cells && this.one()?.kind === 'table') { const it = this.one()!; this.edit((_d, doc) => { for (const b of this.bodies(doc, it)) kids(b).filter((p) => p.localName === 'p').forEach((p, i) => (i ? p.remove() : kids(p).filter((r) => !/^(pPr|endParaRPr)$/.test(r.localName)).forEach((r) => r.remove()))) }); return }
    const gone = new Set(this.items.flatMap((i) => [i.id, ...(i.kids ? flat(i).map((k) => k.id) : [])])), again: string[] = []
    this.edit((_d, doc) => {
      for (const it of this.items) { const e = byId(doc, it.id); if (!e) continue
        // The first delete empties a placeholder, the second takes it away.
        if (it.ph && it.kind === 'shape' && !this.masters && kids(kid(e, 'txBody')).some((p) => plain(p))) { kids(kid(e, 'txBody')).filter((p) => p.localName === 'p').forEach((p) => p.remove()); kid(e, 'txBody')!.append(piece(doc, '<a:p/>')); gone.delete(it.id); again.push(it.id); continue }
        const g = outer(e).parentElement!; outer(e).remove(); if (g.localName === 'grpSp' && !things(g).length) outer(g).remove() }
      clearMotions(doc, gone)
    }); this.pick(again.filter((i) => this.item(i)))
  }
  order(how: 'front' | 'back' | 'up' | 'down') {
    const ids = this.items.filter((i) => !i.up || this.picked.length === 1).map((i) => i.id)
    this.edit((_d, doc) => { const l = ids.map((i) => outer(byId(doc, i)!)), p = l[0].parentElement!, all = kids(p).filter((e) => things({ children: [e] } as never).length), own = all.filter((e) => l.includes(e)), rest = all.filter((e) => !l.includes(e)); let at = how === 'front' ? rest.length : how === 'back' ? 0 : how === 'up' ? Math.min(rest.length, rest.filter((e) => all.indexOf(e) < all.indexOf(own[own.length - 1])).length + 1) : Math.max(0, rest.filter((e) => all.indexOf(e) < all.indexOf(own[0])).length - 1); const end = kid(p, 'extLst'); at = Math.max(0, at); for (const e of [...rest.slice(0, at), ...own, ...rest.slice(at)]) p.insertBefore(e, end) })
  }
  group() {
    const l = this.items.filter((i) => !i.up); if (l.length < 2) return
    const b = this.around(l); let id = ''
    this.edit((d, doc) => { const els = l.map((i) => outer(byId(doc, i.id)!)).sort((a, z) => (a.compareDocumentPosition(z) & 4 ? -1 : 1)); id = d.nextId(doc); const g = piece(doc, `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="Group ${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:grpSp>`); for (const i of l) if (i.given) setBox(byId(doc, i.id)!, i.box); els[els.length - 1].after(g); g.append(...els); for (const ph of deep(g, 'ph')) ph.remove(); setBox(g, { ...b, rot: 0, fx: false, fy: false }, b) })
    this.pick([id])
  }
  ungroup() {
    const l = this.items.filter((i) => i.kind === 'group'); if (!l.length) return; const ids: string[] = []
    this.edit((_d, doc) => { for (const g of l) { const e = byId(doc, g.id)!, places = g.kids!.map((k) => [k, this.placeOf(k)] as const), out = outer(e); for (const [k, p] of places) { const q = byId(doc, k.id)!, up = g.up, was = k.up; k.up = up; const b = this.boxFor(k, p); k.up = was; setBox(q, b, k.kind === 'group' ? k.inner : undefined); out.before(outer(q)); ids.push(k.id) } out.remove(); clearMotions(doc, new Set([g.id])) } })
    this.pick(ids)
  }
  align(how: string) {
    const l = this.items; if (!l.length) return; const S = this.deck.size, one = l.length === 1, a = one ? { x: 0, y: 0, w: S.w, h: S.h } : this.around(l), b = l.map((i) => this.bounds(i))
    const to: [Item, Place][] = l.map((it, i) => { const p = this.placeOf(it), q = b[i], dx = { left: a.x - q.x, center: a.x + a.w / 2 - q.x - q.w / 2, right: a.x + a.w - q.x - q.w }[how] ?? 0, dy = { top: a.y - q.y, middle: a.y + a.h / 2 - q.y - q.h / 2, bottom: a.y + a.h - q.y - q.h }[how] ?? 0; return [it, { ...p, cx: p.cx + dx, cy: p.cy + dy }] })
    if (how === 'across' || how === 'down') { const x = how === 'across', o = l.map((_, i) => i).sort((i, j) => (x ? b[i].x - b[j].x : b[i].y - b[j].y)), sum = b.reduce((s, q) => s + (x ? q.w : q.h), 0), gap = ((x ? a.w : a.h) - sum) / (l.length - 1 || 1); let c = x ? a.x : a.y; for (const i of o) { const p = to[i][1]; if (x) p.cx += c - b[i].x; else p.cy += c - b[i].y; c += (x ? b[i].w : b[i].h) + gap } }
    if (how === 'width' || how === 'height') for (const [i, t] of to.entries()) if (i) { if (how === 'width') t[1].w = to[0][1].w; else t[1].h = to[0][1].h }
    this.edit((_d, doc) => this.put(doc, to))
  }
  nudge(dx: number, dy: number) { const l = this.items; if (l.length) this.edit((_d, doc) => this.put(doc, l.map((i) => { const p = this.placeOf(i); return [i, { ...p, cx: p.cx + dx, cy: p.cy + dy }] })), 'nudge' + this.picked.join()) }
  transform(work: (p: Place) => Place, join = '') { const l = this.items; if (l.length) this.edit((_d, doc) => this.put(doc, l.map((i) => [i, work(this.placeOf(i))])), join, l.map((i) => i.id)) }

  // ---- copying

  copy(): string | null {
    if (this.thumbs.contains(document.activeElement) || (!this.picked.length && this.many.length)) { const l = this.many; if (!l.length) return null; return CLIP + JSON.stringify({ from: this.main, slides: l.map((s) => this.packSlide(this.deck, s.path)) }) }
    const l = this.items.map((i) => outer(i.el)); return l.length ? CLIP + JSON.stringify({ from: this.main, at: this.at, places: this.items.filter((i) => i.up || i.given).map((i) => [i.id, this.placeOf(i)]), things: gather(this.deck, this.at, l, toBase64) }) : null
  }
  readonly main = Math.random().toString(36).slice(2)
  packSlide(k: Deck, path: string) { const e = k.doc(path).documentElement, l = k.under(path)[0]; return { b: gather(k, path, [e], toBase64), layout: l ? k.nameOf(l) : '', path: k === this.deck ? path : '', notes: k.notes(path) } }
  paste(s: string, shift = 0): boolean {
    if (!s.startsWith(CLIP)) return false
    const j = JSON.parse(s.slice(CLIP.length)) as { from: string; at?: string; places?: [string, Place][]; things?: Bundle; slides?: { b: Bundle; layout: string; path: string; notes: string }[] }, same = j.from === this.main
    if (j.slides) { this.addSlides(j.slides, same); return true }
    if (j.things) { this.stop(); const ids = this.bringThings(j.things, same, (e, id) => { const b = boxOf(this.deck.xfrm(e)), p = j.places?.find(([q]) => q === id)?.[1], n = shift && j.at === this.at ? shift : 0; if (p || n) setBox(e, p ? { x: p.cx - p.w / 2 + n, y: p.cy - p.h / 2 + n, w: p.w, h: p.h, rot: p.rot, fx: p.fx, fy: p.fy } : { ...b, x: b.x + n, y: b.y + n }, undefined) }); this.pick(ids); return true }
    return false
  }
  private bringThings(b: Bundle, same: boolean, move: (e: Element, id: string) => void): string[] {
    const at = this.at, ids: string[] = []
    this.deck.change((d) => { const doc = d.doc(at), t = treeOf(doc), map = d.bring(at, b, same, fromBase64); for (const x of b.xml) { const e = doc.importNode(parse(x).documentElement, true) as Element; relink(e, map); t.insertBefore(e, kid(t, 'extLst')); const fresh = new Map<string, string>(); for (const n of deep(e, 'cNvPr')) { const id = d.nextId(doc); fresh.set(n.getAttribute('id') ?? '', id); n.setAttribute('id', id) } for (const c of [...deep(e, 'stCxn'), ...deep(e, 'endCxn')]) { const n = fresh.get(c.getAttribute('id') ?? ''); if (n) c.setAttribute('id', n); else c.remove() } for (const q of things({ children: [e] } as never)) { const id = nv(q)!.getAttribute('id')!; ids.push(id); move(q, [...fresh].find(([, v]) => v === id)?.[0] ?? '') } } })
    this.draw(); return ids
  }
  addSlides(l: { b: Bundle; layout: string; path: string; notes: string }[], same: boolean) {
    this.stop(); let at = this.index + 1; const m = this.deck.masters, all = m.flatMap((q) => this.deck.layouts(q)); let first = ''
    this.deck.change((d) => { for (const s of l) {
      const own = same && this.deck.has(s.path) && this.deck.now.slides.find((q) => q.path === s.path); if (own) { const n = d.twin(own, at++); first ||= n.path; continue }
      const lay = all.find((q) => this.deck.nameOf(q) === s.layout) ?? all.find((q) => /blank/i.test(this.deck.nameOf(q))) ?? all[0], n = d.insert(parse(s.b.xml[0]), new Map([['rIdL', { target: lay, type: 'slideLayout', outside: false }]]), at++), map = d.bring(n.path, s.b, false, fromBase64); relink(d.doc(n.path).documentElement, map); if (s.notes) d.note(n.path, s.notes); first ||= n.path
    } }); if (first) { this.chosen.clear(); this.go(first) }
  }

  // ---- slides

  newSlide(layout?: string) {
    const all = this.deck.masters.flatMap((m) => this.deck.layouts(m)), cur = this.slide ? this.deck.under(this.at)[0] : undefined
    // After a title slide comes one with content, as in PowerPoint.
    const kind = cur ? this.deck.doc(cur).documentElement.getAttribute('type') : 'title', l = layout ?? (kind === 'title' ? all.find((q) => this.deck.doc(q).documentElement.getAttribute('type') === 'obj') ?? all[1] : cur) ?? all[0]
    this.stop(); let s: Slide | null = null; const at = this.index + 1; this.masters = false; this.deck.change((d) => { s = d.blank(l, at) }); this.chosen.clear(); this.go(s!.path)
  }
  duplicate() { if (this.picked.length) { const c = this.copy(); if (c) this.paste(c, 24); return } const l = this.many; if (!l.length) return; let first = '', at = this.deck.now.slides.indexOf(l[l.length - 1]) + 1; this.stop(); this.deck.change((d) => { for (const s of l) { const n = d.twin(s, at++); first ||= n.path } }); this.chosen.clear(); this.go(first) }
  removeSlides() { const l = this.many; if (!l.length) return; const i = this.deck.now.slides.indexOf(l[0]); this.stop(); this.deck.change((d) => d.remove(l)); this.chosen.clear(); const n = this.deck.now.slides; this.go(n[clamp(i, 0, n.length - 1)]?.path ?? this.deck.masters[0]); if (!n.length) this.newSlide(this.deck.layouts(this.deck.masters[0])[0]) }
  layout(to: string) { this.edit((d) => { for (const s of this.many) { const p = d.part(s.path); for (const [id, r] of p.rels) if (r.type === 'slideLayout') d.unlink(s.path, id); d.link(s.path, 'slideLayout', to); const doc = d.doc(s.path); for (const e of things(treeOf(doc))) if (deep(kids(e)[0], 'ph')[0] && e.localName === 'sp' && !kids(kid(e, 'txBody')).some((q) => plain(q))) outer(e).remove(); d.fillFrom(doc, to) } }) }
  /** Places, letters and colors back to what the layout says. */
  reset() { this.edit((d) => { for (const s of this.many) for (const e of things(treeOf(d.doc(s.path)))) { const ph = deep(kids(e)[0], 'ph')[0]; if (!ph || e.localName !== 'sp') continue; props(e)!.replaceChildren(); kid(e, 'style')?.remove(); const b = kid(e, 'txBody'); if (b) { kid(b, 'bodyPr')?.replaceWith(piece(e.ownerDocument, '<a:bodyPr/>')); kid(b, 'lstStyle')?.replaceChildren(); dressAll(b, 'clear', '') } } }) }
  hide() { const l = this.many, on = !l.every((s) => this.deck.hidden(s.path)); this.edit((d) => { for (const s of l) { const r = d.doc(s.path).documentElement; if (on) r.setAttribute('show', '0'); else r.removeAttribute('show') } }) }
  background(make: ((d: Draft, doc: Document, path: string) => Element) | null, all = false) {
    const l = all ? this.deck.now.slides.map((s) => s.path) : this.slide ? this.many.map((s) => s.path) : [this.at]
    this.edit((d) => { for (const p of l) { const doc = d.doc(p), c = kid(doc.documentElement, 'cSld')!; kid(c, 'bg')?.remove(); if (make) c.prepend(pel(doc, 'bg', {}, pel(doc, 'bgPr', {}, make(d, doc, p), dml(doc, 'effectLst')))) } })
  }
  /** Date, number and footer on or off, for these slides or for all. */
  foot(what: 'dt' | 'sldNum' | 'ftr', on: boolean, text = '', all = false) {
    const l = all ? this.deck.now.slides : this.many
    this.edit((d) => { for (const s of l) {
      const doc = d.doc(s.path), have = things(treeOf(doc)).filter((e) => att(deep(kids(e)[0], 'ph')[0], 'type') === what)
      if (!on) { have.forEach((e) => outer(e).remove()); continue }
      if (!have.length) { const lay = this.deck.under(s.path)[0], src = lay && things(treeOf(this.deck.doc(lay))).find((e) => att(deep(kids(e)[0], 'ph')[0], 'type') === what); if (!src) continue; const ph = deep(kids(src)[0], 'ph')[0], id = d.nextId(doc), body = what === 'sldNum' ? '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr/><a:t>‹#›</a:t></a:fld>' : what === 'dt' ? '<a:fld id="{5BCAD085-E8A6-8845-BD4E-CB4CCA059FC4}" type="datetime1"><a:rPr/><a:t> </a:t></a:fld>' : '<a:r><a:rPr/><a:t/></a:r>', e = piece(doc, `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${nv(src)?.getAttribute('name')?.replace(/[<&"]/g, '') ?? what}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${body}</a:p></p:txBody></p:sp>`); deep(e, 'nvPr')[0].append(doc.importNode(ph, true)); treeOf(doc).insertBefore(e, kid(treeOf(doc), 'extLst')); have.push(e) }
      if (what === 'ftr') for (const e of have) { const p = kid(kid(e, 'txBody'), 'p')!; kids(p).filter((r) => !/^(pPr|endParaRPr)$/.test(r.localName)).forEach((r) => r.remove()); const r = piece(doc, '<a:r><a:rPr/><a:t/></a:r>'); kid(r, 't')!.textContent = text; p.insertBefore(r, kid(p, 'endParaRPr')) }
    } })
  }
  hasFoot(what: string) { return this.deck.items(this.at).find((i) => i.ph?.type === what) }
  size(w: number, H: number) {
    const S = this.deck.size, kx = w / S.w, ky = H / S.h, k = Math.min(kx, ky), ox = (w - S.w * k) / 2, oy = (H - S.h * k) / 2
    this.edit((d) => {
      const z = deep(d.doc(this.deck.main).documentElement, 'sldSz')[0]; z.setAttribute('cx', String(Math.round(w * EMU))); z.setAttribute('cy', String(Math.round(H * EMU))); z.removeAttribute('type')
      if (Math.abs(kx - 1) < 1e-6 && Math.abs(ky - 1) < 1e-6) return
      const back1 = this.deck.masters.flatMap((m) => [m, ...this.deck.layouts(m)])
      for (const p of [...back1, ...this.deck.now.slides.map((s) => s.path)]) { const wide = back1.includes(p); for (const e of things(treeOf(d.doc(p)))) { const x = this.deck.xfrm(e); if (!x || !kid(x, 'off')) continue; const b = boxOf(x); setBox(e, wide ? { ...b, x: b.x * kx, y: b.y * ky, w: b.w * kx, h: b.h * ky } : { ...b, x: b.x * k + ox, y: b.y * k + oy, w: b.w * k, h: b.h * k }); if (!wide) for (const q of deep(e, 'gridCol')) q.setAttribute('w', String(Math.round(+q.getAttribute('w')! * k))) } }
    })
  }
  theme(work: (root: Element, doc: Document) => void, join = '') { const t = this.deck.theme(this.at); if (t) this.edit((d) => { const doc = d.doc(t); work(doc.documentElement, doc) }, join) }

  // ---- tables

  tableOp(what: 'row' | 'col' | 'delrow' | 'delcol' | 'merge' | 'split' | 'even', after = 1) {
    const it = this.one(); if (it?.kind !== 'table') return
    const tbl = deep(it.el, 'tbl')[0], g = cellsOf(tbl), c = this.cells ?? [0, 0, g.rows.length - 1, g.cols.length - 1], r0 = Math.min(c[0], c[2]), c0 = Math.min(c[1], c[3])
    let r1 = Math.max(c[0], c[2]), c1 = Math.max(c[1], c[3]); for (const q of this.cellList(it)) { r1 = Math.max(r1, q.r + q.rows - 1); c1 = Math.max(c1, q.c + q.cols - 1) }
    const tc = (tr: Element) => kids(tr).filter((e) => e.localName === 'tc'), empty = (e: Element) => { const q = e.cloneNode(true) as Element; for (const p of kids(kid(q, 'txBody')).filter((x) => x.localName === 'p')) { if (p !== kid(kid(q, 'txBody'), 'p')) p.remove(); else kids(p).filter((x) => !/^(pPr|endParaRPr)$/.test(x.localName)).forEach((x) => x.remove()) } for (const a of ['rowSpan', 'gridSpan', 'hMerge', 'vMerge']) q.removeAttribute(a); return q }
    if ((what === 'delrow' && r1 - r0 + 1 >= g.rows.length) || (what === 'delcol' && c1 - c0 + 1 >= g.cols.length)) { this.cells = null; this.remove(); return }
    let next: Range4 | null = this.cells
    this.edit((_d, doc) => {
      const e = byId(doc, it.id)!, t = deep(e, 'tbl')[0], q = cellsOf(t), rows = q.rows, ext = kid(kid(e, 'xfrm'), 'ext')!
      if (what === 'row') { const at = after ? r1 : r0, tr = rows[at].cloneNode(true) as Element; kids(tr).filter((x) => x.localName === 'tc').forEach((x) => x.replaceWith(empty(x))); deep(tr, 'rowId').forEach((x) => x.setAttribute('val', String(Math.floor(Math.random() * 4e9)))); const nt = tc(tr)
        for (const k of q.cells) if (k.rows > 1 && (after ? k.r <= at && k.r + k.rows - 1 > at : k.r < at && k.r + k.rows - 1 >= at)) { k.el.setAttribute('rowSpan', String(k.rows + 1)); for (let i = 0; i < k.cols; i++) { nt[k.c + i].setAttribute('vMerge', '1'); if (i) nt[k.c + i].setAttribute('hMerge', '1') } if (k.cols > 1) nt[k.c].setAttribute('gridSpan', String(k.cols)) }
        if (after) rows[at].after(tr); else rows[at].before(tr); next = [after ? at + 1 : at, 0, after ? at + 1 : at, q.cols.length - 1]; ext.setAttribute('cy', String(+ext.getAttribute('cy')! + +(att(tr, 'h') ?? 0))) }
      if (what === 'col') { const at = after ? c1 : c0, gc = q.cols[at].cloneNode(true) as Element; deep(gc, 'colId').forEach((x) => x.setAttribute('val', String(Math.floor(Math.random() * 4e9)))); rows.forEach((tr) => { const x = tc(tr)[at], m = empty(x); if (after) x.after(m); else x.before(m) }); if (after) q.cols[at].after(gc); else q.cols[at].before(gc)
        for (const k of q.cells) if (k.cols > 1 && (after ? k.c <= at && k.c + k.cols - 1 > at : k.c < at && k.c + k.cols - 1 >= at)) { k.el.setAttribute('gridSpan', String(k.cols + 1)); for (let i = 0; i < k.rows; i++) { const m = tc(rows[k.r + i])[after ? at + 1 : at]; m.setAttribute('hMerge', '1'); if (i) m.setAttribute('vMerge', '1') } }
        // The table stays as wide as it was.
        const all = cellsOf(t).cols, sum = q.cols.reduce((a, x) => a + +(att(x, 'w') ?? 0), 0), now = all.reduce((a, x) => a + +(att(x, 'w') ?? 0), 0); for (const x of all) x.setAttribute('w', String(Math.round((+(att(x, 'w') ?? 0) * sum) / now))); next = [0, after ? at + 1 : at, rows.length - 1, after ? at + 1 : at] }
      if (what === 'delrow') { for (const k of q.cells) { const a = Math.max(k.r, r0), z = Math.min(k.r + k.rows - 1, r1), cut = z - a + 1; if (k.rows > 1 && cut > 0 && cut < k.rows) { k.el.setAttribute('rowSpan', String(k.rows - cut)); if (k.r >= r0) { const m = tc(rows[r1 + 1])[k.c]; const f = k.el.cloneNode(true) as Element; f.setAttribute('rowSpan', String(k.rows - cut)); m.replaceWith(f) } } } let gone = 0; rows.slice(r0, r1 + 1).forEach((x) => { gone += +(att(x, 'h') ?? 0); x.remove() }); ext.setAttribute('cy', String(+ext.getAttribute('cy')! - gone)); next = null }
      if (what === 'delcol') { for (const k of q.cells) { const a = Math.max(k.c, c0), z = Math.min(k.c + k.cols - 1, c1), cut = z - a + 1; if (k.cols > 1 && cut > 0 && cut < k.cols) { k.el.setAttribute('gridSpan', String(k.cols - cut)); if (k.c >= c0) { const m = tc(rows[k.r])[c1 + 1], f = k.el.cloneNode(true) as Element; f.setAttribute('gridSpan', String(k.cols - cut)); m.replaceWith(f) } } } let gone = 0; rows.forEach((tr) => tc(tr).slice(c0, c1 + 1).forEach((x) => x.remove())); q.cols.slice(c0, c1 + 1).forEach((x) => { gone += +(att(x, 'w') ?? 0); x.remove() }); ext.setAttribute('cx', String(+ext.getAttribute('cx')! - gone)); next = null }
      if (what === 'split' || what === 'merge') for (let r = r0; r <= r1; r++) for (let k = c0; k <= c1; k++) for (const a of ['rowSpan', 'gridSpan', 'hMerge', 'vMerge']) tc(rows[r])[k].removeAttribute(a)
      if (what === 'merge') { const first = tc(rows[r0])[c0], b = kid(first, 'txBody')!; for (let r = r0; r <= r1; r++) for (let k = c0; k <= c1; k++) { const x = tc(rows[r])[k]; if (x === first) continue; const ps = kids(kid(x, 'txBody')).filter((p) => p.localName === 'p'); if (ps.some((p) => plain(p))) { if (!kids(b).some((p) => plain(p))) kids(b).filter((p) => p.localName === 'p').forEach((p) => p.remove()); b.append(...ps); kid(x, 'txBody')!.append(piece(doc, '<a:p/>')) } if (k > c0) x.setAttribute('hMerge', '1'); if (r > r0) x.setAttribute('vMerge', '1'); if (k === c0 && c1 > c0) x.setAttribute('gridSpan', String(c1 - c0 + 1)); if (r === r0 && r1 > r0) x.setAttribute('rowSpan', String(r1 - r0 + 1)) } if (r1 > r0) first.setAttribute('rowSpan', String(r1 - r0 + 1)); if (c1 > c0) first.setAttribute('gridSpan', String(c1 - c0 + 1)); next = [r0, c0, r0, c0] }
      if (what === 'even') { const w = q.cols.reduce((a, x) => a + +(att(x, 'w') ?? 0), 0) / q.cols.length; q.cols.forEach((x) => x.setAttribute('w', String(Math.round(w)))) }
    }, '', [it.id])
    this.cells = next; this.marks(); this.refresh(); this.frame.touch()
  }

  // ---- finding

  search(q: Find) {
    const key = JSON.stringify(q) + this.deck.now.n; if (key === this.seek) return; this.seek = key; this.hits = []; if (!q.text) return
    const re = pattern(q), fields = (p: string) => fieldsOf(this.deck, p)
    const look = (path: string, id: string, b: Element | null, cell?: string) => { if (!b) return; toDoc(b, fields(path)).descendants((n, pos) => { if (n.type.name !== 'p') return; const t = n.textBetween(0, n.content.size, '\n', '\u0001'); for (const m of t.matchAll(re)) this.hits.push({ path, id, cell, from: pos + 1 + m.index, to: pos + 1 + m.index + m[0].length }); return false }) }
    const walk = (path: string, l: Item[]) => { for (const it of l) { if (it.kids) walk(path, it.kids); else if (it.kind === 'table') for (const c of cellsOf(deep(it.el, 'tbl')[0]).cells) look(path, it.id, kid(c.el, 'txBody'), `${c.r},${c.c}`); else look(path, it.id, kid(it.el, 'txBody')) } }
    for (const s of this.deck.now.slides) walk(s.path, this.deck.items(s.path))
  }
  find(q: Find, step: -1 | 0 | 1) {
    this.search(q); if (!q.text) { this.hit = -1; this.marks(); return { at: 0, of: 0 } }
    const n = this.hits.length; if (!n) { this.marks(); return { at: 0, of: 0 } }
    const here = this.index; if (step === 0 || this.hit < 0 || this.hit >= n) { this.hit = this.hits.findIndex((x) => this.deck.now.slides.findIndex((s) => s.path === x.path) >= here); if (this.hit < 0) this.hit = 0 } else this.hit = (this.hit + step + n) % n
    const x = this.hits[this.hit]; if (x.path !== this.at) this.go(x.path); else { this.stop(); this.marks() }
    return { at: this.hit + 1, of: n }
  }
  private hitBoxes(): HTMLElement[] {
    const out: HTMLElement[] = [], o = this.over.getBoundingClientRect()
    this.hits.forEach((x, i) => { if (x.path !== this.at || this.hit < 0) return; const box = this.paper.querySelector(`[data-id="${CSS.escape(x.id)}"]${x.cell ? ` [data-cell="${x.cell}"]` : ''} .txi`), r = box && rangeAt(box, x.from, x.to); if (r) for (const c of r.getClientRects()) out.push(h('i', { class: 'hitbox' + (i === this.hit ? ' now' : ''), style: `left:${c.left - o.left}px;top:${c.top - o.top}px;width:${c.width}px;height:${c.height}px` })) })
    return out
  }
  replace(q: Find, by: string, all: boolean): number {
    this.stop(); this.search(q); if (!this.hits.length) return 0; const list = all ? this.hits : [this.hits[Math.max(0, this.hit)]], groups = new Map<string, typeof list>(), touched: string[] = []
    for (const x of list) { const k = `${x.path}|${x.id}|${x.cell ?? ''}`; groups.set(k, [...(groups.get(k) ?? []), x]) }
    this.deck.change((d) => { for (const l of groups.values()) { const x = l[0], b = this.bodyFor(d.doc(x.path), x.id, x.cell), f = fieldsOf(this.deck, x.path); let doc = toDoc(b, f); for (const m of [...l].reverse()) doc = swap(doc, m.from, m.to, by); fromDoc(doc, b, f); if (x.path === this.at) touched.push(x.id) } })
    for (const t of touched) this.fitting.add(t); this.draw(); return list.length
  }
}
import { schema as SCH } from './slidetext'
import { EditorState as ES } from 'prosemirror-state'
import { show as showText } from './slidetext'
/** Changes a stretch of words, which keep the looks of its first letter. */
export function swap(doc: Doc, from: number, to: number, by: string): Doc { const st = ES.create({ doc }), m = doc.resolve(from + 1 <= to ? from + 1 : from).marks(); return (by ? st.tr.replaceWith(from, to, SCH.text(by, m)) : st.tr.delete(from, to)).doc }
const measure = (doc: Doc, s: Parameters<typeof showText>[1]) => [...showText(doc, s).children]
export const pattern = (q: Find) => new RegExp((q.word ? '(?<![\\p{L}\\p{N}_])' : '') + q.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (q.word ? '(?![\\p{L}\\p{N}_])' : ''), q.exact ? 'gu' : 'giu')
/** Places in the words as drawn: each paragraph takes one more than its letters on both sides. */
function rangeAt(box: Element, from: number, to: number): globalThis.Range | null {
  let pos = 0; const r = document.createRange(); let a = false
  for (const p of box.querySelectorAll(':scope>p')) { pos++; for (const n of p.childNodes) { const t = n.textContent ?? '', atom = (n as Element).localName === 'br' || (n as Element).classList?.contains('kept'), len = atom ? 1 : t.length; if (!atom && n.firstChild) { if (!a && from >= pos && from <= pos + len) { r.setStart(n.firstChild, from - pos); a = true } if (a && to <= pos + len && to >= pos) { r.setEnd(n.firstChild, to - pos); return r } } pos += len } pos++ }
  return null
}
export const flat = (g: Item): Item[] => (g.kids ?? []).flatMap((k) => (k.kids ? flat(k) : [k]))
const flatEl = (g: Element): Element[] => things(g).flatMap((k) => (k.localName === 'grpSp' ? flatEl(k) : [k]))
export function autofit(p: Element, n: Element | null) { kids(p).filter((k) => /[aA]uto[fF]it$/.test(k.localName)).forEach((k) => k.remove()); if (n) place(p, n, 'prstTxWarp noAutofit normAutofit spAutoFit scene3d sp3d flatTx extLst'.split(' ')) }
function relink(e: Element, map: Map<string, string>) { for (const x of [e, ...deep(e, '*')]) for (const a of [...x.attributes]) if (a.namespaceURI === NS.r && a.value) { const n = map.get(a.value); if (n) a.value = n; else if (/^hlink/.test(x.localName)) { x.remove(); break } else a.value = '' } }
/** A straight or bent line from one place to another. */
export function span(a: [number, number], b: [number, number], was: { rot: number }): Place { void was; return { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]), rot: 0, fx: b[0] < a[0], fy: b[1] < a[1], sx: 1, sy: 1 } }
export function fillCells(e: Element, values: unknown[][], r: number, c: number) {
  const doc = e.ownerDocument, { rows } = cellsOf(deep(e, 'tbl')[0])
  values.forEach((v, i) => v.forEach((x, j) => { const tc = rows[r + i] && kids(rows[r + i]).filter((q) => q.localName === 'tc')[c + j]; if (!tc || x === null || x === undefined) return; let b = kid(tc, 'txBody'); if (!b) { b = piece(doc, '<a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody>'); tc.prepend(b) } setText(b, String(x)) }))
}
/** Puts other words in, which keep the looks of the paragraph they stand in. */
export function setText(b: Element, text: string) {
  const doc = b.ownerDocument, old = kids(b).filter((p) => p.localName === 'p'), lines = text.split('\n')
  lines.forEach((l, i) => { const o = old[Math.min(i, old.length - 1)], p = i < old.length ? o : ((o?.cloneNode(true) as Element) ?? piece(doc, '<a:p/>')); if (i < old.length && plain(p) === l) return; const rPr = deep(p, 'rPr')[0]?.cloneNode(true) as Element | undefined, end = kid(p, 'endParaRPr'); kids(p).filter((x) => !/^(pPr|endParaRPr)$/.test(x.localName)).forEach((x) => x.remove()); if (l) { const r = piece(doc, '<a:r><a:t/></a:r>'); if (rPr) r.prepend(rPr); else if (end) { const q = piece(doc, '<a:rPr/>'); for (const a of end.attributes) q.setAttribute(a.name, a.value); for (const k of kids(end)) q.append(k.cloneNode(true)); r.prepend(q) } kid(r, 't')!.textContent = l; p.insertBefore(r, end) } if (i >= old.length) b.append(p) })
  old.slice(lines.length).forEach((p) => p.remove())
}

// ---- the surface

window.VeinPart ??= {}
window.VeinPart.deck = async (name, bytes, frame): Promise<Surface> => {
  const deck = new Deck(bytes), D = new Desk(deck, frame); void name
  D.refresh = sidePanel(D); hands(D)
  const see = new ResizeObserver(() => { if (D.zoom === null) { D.scale(); D.marks() } }); see.observe(D.view)
  const shapes = (): [string, string, string?][] => MENU.flatMap(([g, l]): [string, string, string?][] => [['', g], ...l.map(([v, n]): [string, string, string?] => [v, n, small(v)])])
    const tools: Partial<Record<ToolId, (v?: string) => void>> = {
    undo: () => { if (D.typing?.t.can.undo) { D.typing.t.undo(); return } const y = D.typing; if (y) { D.typing = null; y.t.close() } deck.undo(); D.draw() }, redo: () => { if (D.typing?.t.can.redo) { D.typing.t.redo(); return } const y = D.typing; if (y) { D.typing = null; y.t.close() } deck.redo(); D.draw() },
    pointer: () => { D.tool = 'pointer'; D.view.style.cursor = '' }, text: () => { D.stop(); D.tool = 'textbox'; D.view.style.cursor = 'crosshair' }, shape: (v) => { D.stop(); D.tool = v || 'rect'; D.view.style.cursor = 'crosshair' },
    font: (v) => D.words('font', v ?? ''), size: (v) => D.words('size', v ?? ''), color: (v) => D.words('color', v ?? ''),
    fill: (v) => { if (D.typing) D.words('highlight', v ?? ''); else D.fillWith((_d, doc) => (v ? solidXml(doc, v) : dml(doc, 'noFill'))) },
    bold: () => D.words('bold', D.looks()?.bold ? '0' : '1'), italic: () => D.words('italic', D.looks()?.italic ? '0' : '1'), underline: () => D.words('underline', D.looks()?.under ? '0' : '1'), strike: () => D.words('strike', D.looks()?.strike ? '0' : '1'), clear: () => D.words('clear', ''),
    left: () => D.paras('align', 'l'), center: () => D.paras('align', 'ctr'), right: () => D.paras('align', 'r'), justify: () => D.paras('align', 'just'),
    bullets: (v) => D.paras(D.looks()?.bullet && !v ? 'none' : 'bullet', v ?? '•'), numbers: (v) => D.paras(D.looks()?.number && !v ? 'none' : 'number', v ?? 'arabicPeriod'), indent: () => D.paras('level', (p) => String(p.level + 1)), outdent: () => D.paras('level', (p) => String(p.level - 1)), spacing: (v) => D.paras('line', v ?? '1'),
    merge: () => { const it = D.one(); if (!it) return; const l = D.cellList(it); D.stop(); D.tableOp(l.length === 1 && (l[0].rows > 1 || l[0].cols > 1) ? 'split' : 'merge') },
    front: () => D.order('up'), back: () => D.order('down'), delete: () => { if (D.typing) return; if (D.picked.length) D.remove(); else D.removeSlides() },
    rotate: (v) => D.transform((p) => ({ ...p, rot: p.rot + +(v ?? 90) })), flip: (v) => D.transform((p) => ({ ...p, fx: v === 'y' ? p.fx : !p.fx, fy: v === 'y' ? !p.fy : p.fy })),
    crop: () => { D.cropping = !D.cropping; D.marks() }, chart: (v) => D.chart((v ?? 'column') as Kind), table: (v) => { const [r, c] = (v ?? '3,3').split(',').map(Number); D.table(clamp(r, 1, 75), clamp(c, 1, 75)) },
    picture: async () => { const f = await frame.pick('image/*,video/mp4,video/quicktime,audio/*'); if (f) await media(D, f) }, link: () => void linkUp(D), zoom: (v) => { D.zoom = !v || v === 'fit' ? null : clamp(parseFloat(v) / 100, 0.1, 5); D.scale(); D.marks(); frame.touch() },
  }
  const more = (): More[] => {
    const l: More[] = [], g = (group: string, name1: string, run: () => void, keys?: string) => l.push({ name: name1, group, keys, run }), it = D.one(), c = mac ? '⌘' : 'Ctrl+'
    g('Slides', 'Present from the start', () => start(D, 0), 'F5'); g('Slides', 'Present from this slide', () => start(D, Math.max(0, D.index)), 'Shift+F5'); g('Slides', 'Present with notes for the speaker', () => start(D, Math.max(0, D.index), true))
    g('Slides', 'New slide', () => D.newSlide(), c + 'M'); for (const m of deck.masters) for (const p of deck.layouts(m)) g('Slides', `New slide: ${deck.nameOf(p)}`, () => D.newSlide(p))
    if (!D.masters) { g('Slides', 'Duplicate this slide', () => { D.pick([]); D.duplicate() }); g('Slides', 'Delete this slide', () => { D.pick([]); D.removeSlides() }); g('Slides', deck.hidden(D.at) ? 'Show this slide again' : 'Hide this slide', () => D.hide()); g('Slides', 'Move this slide up', () => D.moveSlides(D.many, Math.max(0, D.index - 1))); g('Slides', 'Move this slide down', () => D.moveSlides(D.many, D.index + D.many.length + 1)); g('Slides', 'Set the slide back to its layout', () => D.reset())
      g('Slides', 'Add slides from another file', async () => { const f = await frame.pick('.pptx,.pptm,.potx,.ppsx'); if (!f) return; try { const k = new Deck(f.bytes); D.addSlides(k.now.slides.map((s) => D.packSlide(k, s.path)), false); k.close() } catch (e) { frame.say(e instanceof Error ? e.message : String(e)) } }) }
    g('Slides', D.masters ? 'Back to the slides' : 'Change the master and the layouts', () => { D.stop(); D.masters = !D.masters; D.chosen.clear(); D.go(D.masters ? deck.under(D.at)[0] ?? deck.masters[0] : deck.now.slides[0]?.path ?? deck.masters[0]) })
    g('Slides', 'Size of the slides', async () => { const S = deck.size, a = await frame.ask('Size of the slides', [{ id: 'kind', label: 'Shape', kind: 'choice', options: ['Wide, 16:9', 'Old, 4:3', 'A4', 'Upright, 9:16', 'My own size'], value: Math.abs(S.w / S.h - 16 / 9) < 0.01 ? 'Wide, 16:9' : Math.abs(S.w / S.h - 4 / 3) < 0.01 ? 'Old, 4:3' : 'My own size' }, { id: 'w', label: 'Width in inches', kind: 'text', value: String(+(S.w / 96).toFixed(3)) }, { id: 'h', label: 'Height in inches', kind: 'text', value: String(+(S.h / 96).toFixed(3)) }]); if (!a) return; const z = { 'Wide, 16:9': [13.333, 7.5], 'Old, 4:3': [10, 7.5], A4: [11.693, 8.268], 'Upright, 9:16': [7.5, 13.333] }[a.kind] ?? [parseFloat(a.w), parseFloat(a.h)]; if (z.every((n) => n >= 1 && n <= 56)) D.size(z[0] === 13.333 ? 1280 : z[0] * 96, z[1] === 13.333 ? 1280 : z[1] * 96); else frame.say('A slide is between 1 and 56 inches wide and high.') })
    if (D.picked.length) {
      g('Arrange', 'Bring to the front', () => D.order('front')); g('Arrange', 'Send to the back', () => D.order('back')); g('Edit', 'Duplicate', () => D.duplicate(), c + 'D')
      for (const [v, n] of [['left', 'Align left edges'], ['center', 'Align centers'], ['right', 'Align right edges'], ['top', 'Align top edges'], ['middle', 'Align middles'], ['bottom', 'Align bottom edges']]) g('Arrange', n, () => D.align(v))
      if (D.picked.length > 1) { g('Arrange', 'Group', () => D.group(), c + 'G'); g('Arrange', 'Make as wide as the first', () => D.align('width')); g('Arrange', 'Make as high as the first', () => D.align('height')) } if (D.picked.length > 2) { g('Arrange', 'Spread out evenly across', () => D.align('across')); g('Arrange', 'Spread out evenly down', () => D.align('down')) }
      if (D.items.some((i) => i.kind === 'group')) g('Arrange', 'Ungroup', () => D.ungroup(), c + '⇧G')
      if (it?.kind === 'picture') g('Picture', 'Put another picture here', async () => { const f = await frame.pick('image/*'); if (f) await D.picture(f.bytes, f.name, undefined, it.id) })
      if (it?.kind === 'shape' || it?.kind === 'picture') for (const [, s] of MENU) for (const [v, n] of s) if (!/rrow$|^line$|Connector/.test(v) || /^(right|left|up|down)/.test(v)) g('Change shape', `Change shape to: ${n}`, () => D.each((e) => { const p = props(e)!; kid(p, 'custGeom')?.remove(); kid(p, 'prstGeom')?.remove(); place(p, piece(e.ownerDocument, `<a:prstGeom prst="${v}"><a:avLst/></a:prstGeom>`), SP) }))
      if (it?.kind === 'table') for (const [n, f] of [['Insert a row above', () => D.tableOp('row', 0)], ['Insert a row below', () => D.tableOp('row', 1)], ['Insert a column before', () => D.tableOp('col', 0)], ['Insert a column after', () => D.tableOp('col', 1)], ['Delete these rows', () => D.tableOp('delrow')], ['Delete these columns', () => D.tableOp('delcol')], ['Make the columns equally wide', () => D.tableOp('even')]] as [string, () => void][]) g('Table', n, () => { D.stop(); f() })
    }
    if (D.looks()) { for (const [v, n] of MARKS) g('Text', `Bullets: ${n}`, () => D.paras('bullet', v)); for (const [v, n] of NUMBERS) g('Text', `Numbers: ${n}`, () => D.paras('number', v)); g('Text', 'Raise the letters', () => D.words('sup', (D.looks()?.base ?? 0) > 0 ? '0' : '1')); g('Text', 'Lower the letters', () => D.words('sub', (D.looks()?.base ?? 0) < 0 ? '0' : '1')); g('Text', 'All capitals', () => D.words('caps', 'all')); g('Text', 'Small capitals', () => D.words('caps', 'small')); g('Text', 'Normal letters', () => D.words('caps', 'none')) }
    g('Edit', 'Select everything on the slide', () => D.pick(deck.items(D.at).map((i) => i.id)), c + 'A')
    return l
  }
  const surface: Surface = {
    el: D.el, side: D.side, formats: ['pdf', 'png'],
    state(id) {
      const l = D.looks(), any = D.picked.length > 0 && !D.typing, items = D.items, one = D.one(), text = !!l
      switch (id) {
        case 'undo': return { able: !!D.typing?.t.can.undo || deck.past.length > 0 }; case 'redo': return { able: !!D.typing?.t.can.redo || deck.ahead.length > 0 }
        case 'pointer': return { on: D.tool === 'pointer' }; case 'text': return { on: D.tool === 'textbox' }; case 'shape': return { on: D.tool !== 'pointer' && D.tool !== 'textbox', options: shapes() }
        case 'font': return text ? { value: l!.font } : undefined; case 'size': return text ? { value: l!.size } : undefined
        case 'bold': return text ? { on: l!.bold } : undefined; case 'italic': return text ? { on: l!.italic } : undefined; case 'underline': return text ? { on: l!.under } : undefined; case 'strike': return text ? { on: l!.strike } : undefined
        case 'color': return text ? { value: l!.color } : undefined; case 'clear': return text ? {} : undefined
        case 'fill': return D.typing ? { value: l?.mark } : items.some((i) => i.kind !== 'line' && i.kind !== 'chart' && i.kind !== 'picture') ? { value: fillShown(D) } : undefined
        case 'left': case 'center': case 'right': case 'justify': return text ? { on: l!.align === id } : undefined
        case 'bullets': return text ? { on: l!.bullet } : undefined; case 'numbers': return text ? { on: l!.number } : undefined; case 'indent': return text ? {} : undefined; case 'outdent': return text ? { able: l!.level > 0 } : undefined; case 'spacing': return text ? { value: l!.line } : undefined
        case 'merge': return one?.kind === 'table' && D.cells ? { able: D.cellList(one).length > 1 || D.cellList(one).some((c) => c.rows > 1 || c.cols > 1) } : undefined
        case 'rotate': case 'flip': return any && !items.every((i) => i.kind === 'table' || i.kind === 'chart') ? {} : undefined; case 'front': case 'back': return any ? {} : undefined; case 'delete': return D.typing ? undefined : { able: D.picked.length > 0 || deck.now.slides.length > 1 }
        case 'crop': return one?.kind === 'picture' ? { on: D.cropping } : undefined
        case 'chart': case 'picture': case 'table': return D.typing ? undefined : {}; case 'link': return D.typing || D.picked.length ? {} : undefined; case 'zoom': return { value: Math.round(D.k * 100) + '%' }
      }
      return undefined
    },
    run(id, v) { tools[id]?.(v) },
    more, revision: () => deck.now.n, find: (q, s) => D.find(q, s), replace: (q, by, all) => D.replace(q, by, all),
    status() { const n = deck.now.slides.length, w = D.masters ? `Master and layouts. What changes here changes on every slide that uses it.` : `Slide ${D.index + 1} of ${n}${deck.hidden(D.at) ? ', hidden' : ''}`; return D.picked.length > 1 ? `${w}. ${D.picked.length} selected` : D.one() ? `${w}. ${D.one()!.name}` : w },
    async save(as) { if (as === 'pdf' || as === 'png') return pdfOf(D, as); return deck.save() },
    cursor(first) {
      const one = D.one(), cells = one?.kind === 'table' ? D.cells : null
      if (first && !D.typing && one && (one.kind === 'shape' || cells) && !(document.activeElement as HTMLElement | null)?.matches('input,textarea,select')) D.begin(one.id, cells ? { cell: `${cells[0]},${cells[1]}`, all: true } : { all: true })
      return undefined
    },
    agent: (q: Ask) => deckAgent(D, q), focus() { if (D.typing) D.typing.t.view.focus(); else D.view.focus({ preventScroll: true }) }, close() { see.disconnect(); if (D.typing) { D.typing.t.close(); D.typing = null } deck.close() },
  }
  setTimeout(() => D.draw())
  return surface
}
const small = (v: string) => { const line = /^(line|arrow|twoArrow|.*Connector\d)$/.test(v), f = preset(v === 'arrow' || v === 'twoArrow' ? 'line' : v, 18, 14); return `<svg viewBox="-2 -2 22 18" width="22" height="18">${f.lines.map((l) => (l.bare ? '' : `<path d="${l.d}" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>`)).join('')}${/rrow$/.test(v) && line ? '<path d="M13 13l5 1-1.500-4.500" fill="none" stroke="currentColor" stroke-width="1.2"/>' : ''}${v === 'twoArrow' ? '<path d="M5 1L0 0l1.500 4.500" fill="none" stroke="currentColor" stroke-width="1.2"/>' : ''}</svg>` }
export function fillShown(D: Desk): string { const it = D.items.find((i) => i.kind !== 'line'); if (!it) return ''; const f = it.kind === 'table' ? fillIn(kid(D.cellList(it)[0]?.el, 'tcPr')) : fillIn(props(it.el)); return f?.localName === 'solidFill' ? css(toneOf(colorIn(f), D.deck.tones(D.at)), '') : '' }
export function start(D: Desk, from: number, speaker = false) { D.stop(); const s = present(D.deck, from, { speaker, done: (i) => { D.masters = false; const p = D.deck.now.slides[i]?.path; if (p) D.go(p); D.view.focus({ preventScroll: true }) } }); return s }
async function media(D: Desk, f: { name: string; bytes: Bytes }, at?: { x: number; y: number }) {
  const ext = f.name.split('.').pop()!.toLowerCase(), film = /^(mp4|m4v|mov|webm)$/.test(ext), sound = /^(mp3|m4a|wav)$/.test(ext)
  if (!film && !sound) { await D.picture(f.bytes, f.name, at); return }
  const type = ({ mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' } as Record<string, string>)[ext], c = h('canvas', { width: film ? 960 : 160, height: film ? 540 : 160 }) as HTMLCanvasElement, g = c.getContext('2d')!; let W = c.width, H = c.height
  g.fillStyle = film ? '#111' : '#e9ebf0'; g.fillRect(0, 0, W, H)
  // The picture shown before a film plays is one of its first.
  if (film) await new Promise<void>((ok) => { const v = h('video', { muted: true, preload: 'auto' }) as HTMLVideoElement, u = URL.createObjectURL(new Blob([f.bytes], { type })), end = () => { URL.revokeObjectURL(u); ok() }; v.onloadeddata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 3) }; v.onseeked = () => { W = c.width = v.videoWidth || 960; H = c.height = v.videoHeight || 540; g.drawImage(v, 0, 0, W, H); end() }; v.onerror = end; setTimeout(end, 4000); v.src = u })
  else { g.fillStyle = '#555'; g.beginPath(); g.moveTo(40, 62); g.lineTo(64, 62); g.lineTo(94, 36); g.lineTo(94, 124); g.lineTo(64, 98); g.lineTo(40, 98); g.fill() }
  const png = new Uint8Array(await (await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), 'image/png'))).arrayBuffer()), r = D.room(/^(media|obj)$/, film ? W : 80, film ? H : 80), kind = film ? 'video' : 'audio'
  D.add((d, doc, id) => { const m = d.blob('ppt/media', 'media', ext, f.bytes, type), a = d.link(D.at, 'media', m), b = d.link(D.at, kind, m), p = d.link(D.at, 'image', d.blob('ppt/media', 'image', 'png', png, 'image/png')), e = piece(doc, `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${film ? 'Film' : 'Sound'} ${id}"><a:hlinkClick r:id="" action="ppaction://media"/></p:cNvPr><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr><a:${kind}File r:link="${b}"/><p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="${a}"/></p:ext></p:extLst></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${p}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`); setBox(e, { ...r.box, rot: 0, fx: false, fy: false }); return e }, r.instead)
}
async function linkUp(D: Desk) {
  const n = D.deck.now.slides.length, a = await D.frame.ask('Link', [{ id: 'to', label: `A web address, a mail address, or the number of a slide (1 to ${n}). Leave it empty to take the link away.`, value: '' }]); if (!a) return
  setLink(D, a.to)
}
export function setLink(D: Desk, to: string) {
  const n = D.deck.now.slides.length, num = /^\d+$/.test(to) ? +to : 0; if (num > n) { D.frame.say(`There are ${n} slides.`); return }
  const url = !to || num ? '' : /^[\w.+-]+@[\w-]+\.\w/.test(to) ? 'mailto:' + to : /^[a-z][a-z\d+.-]*:/i.test(to) ? to : 'https://' + to
  if (url && !/^(https?|mailto|ftp):/i.test(url)) { D.frame.say('Only web and mail addresses can be linked.'); return }
  const rid = (d: Draft) => (num ? d.link(D.at, 'slide', D.deck.now.slides[num - 1].path) : d.link(D.at, 'hyperlink', url, true)), act = num ? 'ppaction://hlinksldjump' : ''
  if (D.typing) { let id = ''; const key = D.typing.key; if (to) D.deck.change((d) => { id = rid(d) }, key); D.words('link', to ? `${id}|${act}` : ''); return }
  D.each((e, _it, d) => { const q = nv(e)!, doc = e.ownerDocument; kid(q, 'hlinkClick')?.remove(); if (to) { const k = dml(doc, 'hlinkClick'); k.setAttributeNS(NS.r, 'r:id', rid(d)); if (act) k.setAttribute('action', act); q.prepend(k) } })
}

// ---- hands: pointer, keys, clipboard

function hands(D: Desk) {
  const { view, deck, frame } = D, at = (e: { clientX: number; clientY: number }) => { const r = D.paper.getBoundingClientRect(); return { x: (e.clientX - r.left) / D.k, y: (e.clientY - r.top) / D.k } }
  const under = (e: PointerEvent | MouseEvent): { id: string; cell?: string; text: boolean } | null => {
    for (const n of document.elementsFromPoint(e.clientX, e.clientY)) { const b = (n as Element).closest?.<HTMLElement>('.it[data-id]'); if (!b || !D.paper.contains(b)) continue; const own = b.dataset.id!, td = (n as Element).closest<HTMLElement>('td[data-cell]'); return { id: own, cell: td?.dataset.cell, text: !!(n as Element).closest('.txi') } }
    return null
  }
  /** What a click means: the group as a whole first, then the thing in it. */
  const meant = (id: string): string => { let it = D.item(id)!; const chain = [it]; while (it.up) { it = it.up; chain.push(it) } const inside = chain.find((c) => D.picked.includes(c.id)) ?? chain.find((c) => c.up && D.items.some((p) => p.up?.id === c.up!.id)); return inside && inside.kind !== 'group' ? inside.id : inside && chain.some((c) => c.up && D.items.some((p) => p.up?.id === c.up!.id)) ? inside.id : chain[chain.length - 1].id }
  let drag: null | { move(e: PointerEvent): void; up(e: PointerEvent): void } = null
  const hold = (e: PointerEvent, d: NonNullable<typeof drag>) => { drag = d; view.setPointerCapture(e.pointerId) }
  view.addEventListener('pointerdown', (e) => {
    if (e.button || (D.typing && D.typing.host.contains(e.target as Node))) return
    const t = e.target as HTMLElement, p0 = at(e), step = 'drag' + ++D.steps
    if (e.target === view || t.classList.contains('spread')) { const r = view.getBoundingClientRect(); if (e.clientX > r.left + view.clientWidth || e.clientY > r.top + view.clientHeight) return }
    if (D.tool !== 'pointer') { e.preventDefault(); return drawNew(e, p0) }
    const data = t.dataset
    if (data.grip || data.end !== undefined || data.turn || data.bend !== undefined || data.col !== undefined || data.row !== undefined) { e.preventDefault(); if (!D.typing) view.focus({ preventScroll: true }); return handle(e, data, p0, step) }
    const u = under(e)
    if (D.typing && u && u.id === D.typing.id && (!u.cell || u.cell === D.typing.cell)) { if (u.text) return; if (u.cell) { e.preventDefault(); const v = D.typing.t.view, q = v.posAtCoords({ left: e.clientX, top: e.clientY }); D.typing.t.select(q?.pos ?? v.state.doc.content.size - 1); v.focus(); return } D.stop() } else D.stop()
    e.preventDefault(); view.focus({ preventScroll: true })
    if (!u) return marquee(e, p0)
    const id = meant(u.id), it = D.item(id)!, was = D.picked.includes(id), many = e.shiftKey || (mac ? e.metaKey : e.ctrlKey)
    if (it.kind === 'table' && u.cell && was && !many) return cellDrag(e, it, u.cell)
    if (many) { D.pick(was ? D.picked.filter((i) => i !== id) : [...D.picked, id]); return }
    if (!was) D.pick([id])
    const from = D.items.map((i) => [i, D.placeOf(i)] as [Item, Place]), box = D.around(D.items), snaps = lines(D, from.map(([i]) => i.id)); let moved = false, ids = D.picked
    hold(e, {
      move(ev) {
        const p = at(ev); let dx = p.x - p0.x, dy = p.y - p0.y; if (!moved && Math.hypot(dx, dy) * D.k < 4) return
        if (!moved && ev.altKey) { const c = D.copy(); if (c) { D.paste(c); ids = D.picked; from.forEach((f, i) => { f[0] = D.item(ids[i])! }) } } moved = true
        if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
        const s = ev.metaKey || ev.ctrlKey ? { dx, dy, show: [] } : snap(box, dx, dy, snaps, 6 / D.k)
        D.edit((_d, doc) => D.put(doc, from.map(([i, q]) => [i, { ...q, cx: q.cx + s.dx, cy: q.cy + s.dy }])), step); D.marks(s.show)
      },
      up(ev) {
        if (moved) { deck.settle(); D.marks(); return }
        // A click on words that are already picked goes to typing, and so does one on a cell.
        if (u.cell && it.kind === 'table') return D.begin(it.id, { cell: u.cell, point: { x: ev.clientX, y: ev.clientY } })
        if (was && it.kind === 'shape' && (u.text || it.ph)) D.begin(id, { point: { x: ev.clientX, y: ev.clientY } })
      },
    })
  })
  // The focus is set by hand above; the browser would move it once more.
  view.addEventListener('mousedown', (e) => { if (!D.typing?.host.contains(e.target as Node) && !(e.target as Element).closest('video,audio')) e.preventDefault() })
  view.addEventListener('pointermove', (e) => { if (drag) { const d = drag; if (!queued) { queued = e; requestAnimationFrame(() => { const q = queued!; queued = null; if (drag === d) d.move(q) }) } else queued = e } })
  let queued: PointerEvent | null = null
  const drop = (e: PointerEvent) => { const d = drag; if (!d) return; drag = null; if (queued) { d.move(queued); queued = null } d.up(e) }
  view.addEventListener('pointerup', drop); view.addEventListener('pointercancel', drop)
  view.addEventListener('dblclick', (e) => {
    if (D.typing?.host.contains(e.target as Node) || D.tool !== 'pointer') return; const u = under(e)
    if (!u) { D.pick([]); return } const it = D.item(u.id)!
    if (it.up && !D.picked.includes(it.id)) { D.pick([it.id]); if (it.kind !== 'shape') return }
    if (u.cell) D.begin(it.id, { cell: u.cell, point: { x: e.clientX, y: e.clientY } }); else if (it.kind === 'shape') D.begin(it.id, { point: { x: e.clientX, y: e.clientY } }); else if (it.kind === 'picture') { D.pick([it.id]); D.cropping = true; D.marks(); frame.touch() } else if (it.kind === 'chart') { D.pick([it.id]); D.side.querySelector<HTMLElement>('.numbers')?.click() }
  })
  function marquee(e: PointerEvent, p0: { x: number; y: number }) {
    const keep = e.shiftKey ? D.picked : [], m = h('i', { class: 'lasso' }); D.pick(keep); D.over.append(m)
    hold(e, { move(ev) { const p = at(ev); m.style.cssText = `left:${Math.min(p.x, p0.x) * D.k}px;top:${Math.min(p.y, p0.y) * D.k}px;width:${Math.abs(p.x - p0.x) * D.k}px;height:${Math.abs(p.y - p0.y) * D.k}px` }, up(ev) { m.remove(); const p = at(ev), x = Math.min(p.x, p0.x), y = Math.min(p.y, p0.y), X = Math.max(p.x, p0.x), Y = Math.max(p.y, p0.y); if ((X - x) * D.k < 4 && (Y - y) * D.k < 4) return; D.pick([...new Set([...keep, ...deck.items(D.at).filter((i) => { const b = D.bounds(i); return b.x >= x && b.y >= y && b.x + b.w <= X && b.y + b.h <= Y }).map((i) => i.id)])]) } })
  }
  function cellDrag(e: PointerEvent, it: Item, cell: string) {
    const [r, c] = cell.split(',').map(Number); let to: Range4 = [r, c, r, c], moved = false
    hold(e, { move(ev) { const u = under(ev); if (u?.id === it.id && u.cell) { const [a, b] = u.cell.split(',').map(Number); if (a !== r || b !== c) moved = true; if (moved) { to = [r, c, a, b]; D.cells = to; D.marks() } } }, up(ev) { if (moved) { D.cells = to; D.marks(); D.refresh(); frame.touch() } else D.begin(it.id, { cell, point: { x: ev.clientX, y: ev.clientY } }) } })
  }
  function drawNew(e: PointerEvent, p0: { x: number; y: number }) {
    const name = D.tool, line = /^(line|arrow|twoArrow|.*Connector\d)$/.test(name), m = h('i', { class: 'lasso' }); D.over.append(m); let p = p0
    const glue = (q: { x: number; y: number }) => (line ? nearSite(D, q.x, q.y, 9 / D.k) : null), g0 = glue(p0)
    const box = (ev: PointerEvent): Box => { p = at(ev); let w = p.x - p0.x, H = p.y - p0.y; if (ev.shiftKey) { if (line) { if (Math.abs(w) > 2 * Math.abs(H)) H = 0; else if (Math.abs(H) > 2 * Math.abs(w)) w = 0; else H = Math.sign(H) * Math.abs(w) } else { const s = Math.max(Math.abs(w), Math.abs(H)); w = Math.sign(w || 1) * s; H = Math.sign(H || 1) * s } } return { x: Math.min(p0.x, p0.x + w), y: Math.min(p0.y, p0.y + H), w: Math.abs(w), h: Math.abs(H), rot: 0, fx: line && w < 0, fy: line && H < 0 } }
    hold(e, { move(ev) { const b = box(ev); m.style.cssText = `left:${b.x * D.k}px;top:${b.y * D.k}px;width:${b.w * D.k}px;height:${b.h * D.k}px` }, up(ev) {
      let b = box(ev); m.remove(); D.tool = 'pointer'; view.style.cursor = ''; const tiny = b.w * D.k < 5 && b.h * D.k < 5
      if (tiny) b = name === 'textbox' ? { ...b, w: 0, h: 28 } : { ...b, w: line ? 160 : 160, h: line ? 0 : 110, x: p0.x, y: p0.y, fx: false, fy: false }
      const id = D.shape(name, b), g1 = glue(p); if (line && !tiny && (g0 || g1)) join(D, id, g0, g1)
      if (name === 'textbox') D.begin(id)
    } })
  }
  function handle(e: PointerEvent, data: DOMStringMap, p0: { x: number; y: number }, step: string) {
    const it = D.one(); if (!it) return; const P0 = D.placeOf(it), g = (P0.rot * Math.PI) / 180
    if (data.col !== undefined || data.row !== undefined) {
      const x = data.col !== undefined, i = +(x ? data.col! : data.row!), t0 = cellsOf(deep(it.el, 'tbl')[0]), n0 = +(att(x ? t0.cols[i] : t0.rows[i], x ? 'w' : 'h') ?? 0) / EMU, nx = x && t0.cols[i + 1] ? +(att(t0.cols[i + 1], 'w') ?? 0) / EMU : 0
      return hold(e, { move(ev) { const p = at(ev); let d = x ? p.x - p0.x : p.y - p0.y; d = Math.max(d, 12 - n0); if (nx) d = Math.min(d, nx - 12); D.edit((_d, doc) => { const q = byId(doc, it.id)!, t = cellsOf(deep(q, 'tbl')[0]), ext = kid(kid(q, 'xfrm'), 'ext')!; if (x) { t.cols[i].setAttribute('w', String(Math.round((n0 + d) * EMU))); if (nx) t.cols[i + 1].setAttribute('w', String(Math.round((nx - d) * EMU))); else ext.setAttribute('cx', String(Math.round((it.box.w + d) * EMU))) } else t.rows[i].setAttribute('h', String(Math.round((n0 + d) * EMU))) }, step, [it.id]) }, up: () => deck.settle() })
    }
    if (data.end !== undefined) {
      const ends = D.ends(it), i = +data.end
      return hold(e, { move(ev) { const p = at(ev), o = ends[1 - i]; let q: [number, number] = [p.x, p.y]; const s = nearSite(D, p.x, p.y, 9 / D.k, it.id); if (s) q = [s.x, s.y]; else if (ev.shiftKey) { if (Math.abs(p.x - o[0]) > Math.abs(p.y - o[1])) q[1] = o[1]; else q[0] = o[0] } D.edit((_d, doc) => { setBox(byId(doc, it.id)!, D.boxFor(it, span(i ? o : q, i ? q : o, it.box))); hook(byId(doc, it.id)!, i ? 'endCxn' : 'stCxn', s) }, step) }, up: () => deck.settle() })
    }
    if (data.turn) return hold(e, { move(ev) { const p = at(ev); let a = (Math.atan2(p.y - P0.cy, p.x - P0.cx) * 180) / Math.PI + 90; a = ev.shiftKey ? Math.round(a / 15) * 15 : Math.abs(a - Math.round(a / 90) * 90) < 2 ? Math.round(a / 90) * 90 : Math.round(a * 10) / 10; D.edit((_d, doc) => D.put(doc, [[it, { ...P0, rot: a }]]), step) }, up: () => deck.settle() })
    const local = (p: { x: number; y: number }) => { const dx = p.x - P0.cx, dy = p.y - P0.cy; return { x: dx * Math.cos(-g) - dy * Math.sin(-g), y: dx * Math.sin(-g) + dy * Math.cos(-g) } }
    if (data.bend !== undefined) { const name = att(geomOf(it), 'prst') ?? 'rect', own = adjOf(geomOf(it)); return hold(e, { move(ev) { const q = local(at(ev)), a = bend(name, P0.w, P0.h, own, +data.bend!, (P0.fx ? -q.x : q.x) + P0.w / 2, (P0.fy ? -q.y : q.y) + P0.h / 2); D.edit((_d, doc) => setAdj(byId(doc, it.id)!, name, a), step) }, up: () => deck.settle() }) }
    const n = data.grip!, sx = n.includes('e') ? 1 : n.includes('w') ? -1 : 0, sy = n.includes('s') ? 1 : n.includes('n') ? -1 : 0, crop = D.cropping, src = kid(kid(it.el, 'blipFill'), 'srcRect'), c0 = ['l', 't', 'r', 'b'].map((k) => +(att(src, k) ?? 0) / 1e5), full = { w: P0.w / (1 - c0[0] - c0[2]), h: P0.h / (1 - c0[1] - c0[3]) }, tied = !crop && sx && sy && (it.kind === 'picture' || it.kind === 'group'), snaps = lines(D, [it.id])
    hold(e, { move(ev) {
      const p = at(ev); let show: [number, number, number, number][] = []
      if (!P0.rot && !ev.ctrlKey && !ev.metaKey) { const s = snap({ x: p.x, y: p.y, w: 0, h: 0 }, 0, 0, { x: sx ? snaps.x : [], y: sy ? snaps.y : [] }, 6 / D.k); p.x += s.dx; p.y += s.dy; show = s.show }
      const q = local(p), mid = ev.altKey && !crop, o = local(p0), ex = (sx * P0.w) / 2 - o.x, ey = (sy * P0.h) / 2 - o.y; let w = sx ? sx * (q.x + ex) + (mid ? sx * (q.x + ex) : P0.w / 2) : P0.w, H = sy ? sy * (q.y + ey) + (mid ? sy * (q.y + ey) : P0.h / 2) : P0.h
      w = Math.max(4, w); H = Math.max(4, H); if (tied !== !!(ev.shiftKey && sx && sy) && sx && sy) { const k = Math.max(w / P0.w, H / P0.h); w = P0.w * k; H = P0.h * k }
      if (crop) { const k = [...c0]; if (sx < 0) { w = Math.min(w, P0.w + c0[0] * full.w); k[0] = c0[0] - (w - P0.w) / full.w } if (sx > 0) { w = Math.min(w, P0.w + c0[2] * full.w); k[2] = c0[2] - (w - P0.w) / full.w } if (sy < 0) { H = Math.min(H, P0.h + c0[1] * full.h); k[1] = c0[1] - (H - P0.h) / full.h } if (sy > 0) { H = Math.min(H, P0.h + c0[3] * full.h); k[3] = c0[3] - (H - P0.h) / full.h } const cx = mid ? 0 : (sx * (w - P0.w)) / 2, cy = (sy * (H - P0.h)) / 2; D.edit((_d, doc) => { setCrop(byId(doc, it.id)!, k); D.put(doc, [[it, { ...P0, w, h: H, cx: P0.cx + cx * Math.cos(g) - cy * Math.sin(g), cy: P0.cy + cx * Math.sin(g) + cy * Math.cos(g) }]]) }, step); return }
      const cx = mid ? 0 : (sx * (w - P0.w)) / 2, cy = mid ? 0 : (sy * (H - P0.h)) / 2
      D.edit((_d, doc) => D.put(doc, [[it, { ...P0, w, h: H, cx: P0.cx + cx * Math.cos(g) - cy * Math.sin(g), cy: P0.cy + cx * Math.sin(g) + cy * Math.cos(g) }]]), step, [it.id]); if (show.length) D.marks(show)
    }, up: () => { deck.settle(); D.marks() } })
  }

  const go = (d: number) => { const all = D.masters ? [...D.thumbs.querySelectorAll<HTMLElement>('.thumb')].map((e) => e.dataset.path!) : deck.now.slides.map((s) => s.path), i = clamp(all.indexOf(D.at) + d, 0, all.length - 1); if (all[i] !== D.at) { D.chosen.clear(); D.go(all[i]) } }
  D.el.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return
    const c = mac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), used = () => { e.preventDefault(); e.stopPropagation() }
    if (k === 'f5') { used(); start(D, e.shiftKey ? Math.max(0, D.index) : 0); return }
    if ((e.target as HTMLElement).matches('input,textarea,select')) { if (c && (k === 'z' || k === 'y')) { used(); if ((k === 'y') || e.shiftKey) deck.redo(); else deck.undo(); D.said.value = deck.notes(D.at); D.draw() } return }
    if (D.typing) { if (c && k === 'm') { used(); D.newSlide() } return }
    const listed = D.thumbs.contains(document.activeElement)
    if (c && k === 'z') { used(); if (e.shiftKey) deck.redo(); else deck.undo(); D.draw(); return } if (c && k === 'y') { used(); deck.redo(); D.draw(); return }
    if (c && k === 'a') { used(); if (listed) { D.chosen = new Set(deck.now.slides.map((s) => s.key)); D.list() } else D.pick(deck.items(D.at).map((i) => i.id)); return }
    if (c && k === 'd') { used(); if (listed) D.pick([]); D.duplicate(); return } if (c && k === 'm') { used(); D.newSlide(); return } if (c && k === 'g') { used(); if (e.shiftKey) D.ungroup(); else D.group(); return }
    if (c && (k === 'b' || k === 'i' || k === 'u') && D.looks()) { used(); const l = D.looks()!, w = { b: 'bold', i: 'italic', u: 'underline' }[k] as RunKey; D.words(w, { b: l.bold, i: l.italic, u: l.under }[k as 'b'] ? '0' : '1'); return }
    if (c && (k === ']' || k === '[')) { used(); D.order(k === ']' ? (e.shiftKey ? 'front' : 'up') : e.shiftKey ? 'back' : 'down'); return }
    if (c && (k === '=' || k === '+' || k === '-' || k === '0')) { used(); D.zoom = k === '0' ? null : clamp(D.k * (k === '-' ? 1 / 1.2 : 1.2), 0.1, 5); D.scale(); D.marks(); frame.touch(); return }
    if (c || (e.altKey && k.length > 1)) return
    if (k === 'delete' || k === 'backspace') { used(); if (listed) { D.picked = []; D.removeSlides() } else D.remove(); return }
    if (k === 'escape') { if (D.tool !== 'pointer') { D.tool = 'pointer'; view.style.cursor = ''; frame.touch() } else if (D.cropping) { D.cropping = false; D.marks(); frame.touch() } else if (D.cells) { D.cells = null; D.marks() } else if (D.one()?.up) D.pick([D.one()!.up!.id]); else D.pick([]); used(); return }
    if (listed) { if (/^arrow(up|down|left|right)$|^page/.test(k)) { used(); const d = /up|left/.test(k) ? -1 : 1; if (e.shiftKey && D.slide) D.moveSlides(D.many, d < 0 ? Math.max(0, D.index - 1) : D.index + D.many.length + 1); else go(d) } else if (k === 'home' || k === 'end') { used(); go(k === 'home' ? -1e6 : 1e6) } else if (k === 'enter' && !D.masters) { used(); D.newSlide() } return }
    if (k === 'tab') { used(); const all = deck.items(D.at), i = all.findIndex((q) => q.id === D.picked[0]); if (all.length) D.pick([all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].id]); return }
    if (/^arrow/.test(k)) { used(); if (!D.picked.length) return go(/up|left/.test(k) ? -1 : 1); const s = e.shiftKey ? 1 : 8; D.nudge(k === 'arrowleft' ? -s : k === 'arrowright' ? s : 0, k === 'arrowup' ? -s : k === 'arrowdown' ? s : 0); return }
    if (k === 'pageup' || k === 'pagedown') { used(); go(k === 'pageup' ? -1 : 1); return }
    const one = D.one()
    if (k === 'enter' || k === 'f2') { if (one?.kind === 'shape') { used(); D.begin(one.id, { all: true }) } else if (one?.kind === 'table') { used(); D.begin(one.id, { cell: D.cells ? `${D.cells[0]},${D.cells[1]}` : '0,0' }) } return }
    // Typing with a shape picked writes into it.
    if (e.key.length === 1 && one && (one.kind === 'shape' || (one.kind === 'table' && D.cells))) { D.begin(one.id, one.kind === 'table' ? { cell: `${D.cells![0]},${D.cells![1]}`, all: true } : { all: true }); if (e.key !== ' ' || D.typing) { used(); (D.typing as Desk['typing'])?.t.insert(e.key) } }
  })
  const own = (e: ClipboardEvent) => D.el.isConnected && !D.typing && !(document.activeElement as HTMLElement | null)?.matches('input,textarea,select') && (D.el.contains(document.activeElement) || document.activeElement === document.body) && !!e.clipboardData
  const take = (e: ClipboardEvent, cut: boolean) => { if (!own(e)) return; const s = D.copy(); if (!s) return; e.preventDefault(); const words = D.picked.length ? D.items.flatMap((i) => D.bodies(deck.doc(D.at), i)).map((b) => kids(b).filter((p) => p.localName === 'p').map(plain).join('\n')).join('\n') : ''; e.clipboardData!.setData('text/plain', words); e.clipboardData!.setData('text/html', `<!--${toBase64(new TextEncoder().encode(s))}--><p>${words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '</p><p>')}</p>`); if (cut) { if (D.picked.length) D.remove(); else D.removeSlides() } }
  const paste = (e: ClipboardEvent) => {
    if (!own(e)) return; const html = e.clipboardData!.getData('text/html'), m = /<!--([A-Za-z0-9+/=]{20,})-->/.exec(html), text = e.clipboardData!.getData('text/plain'), f = [...e.clipboardData!.files].find((x) => /^image\//.test(x.type))
    if (m) { try { if (D.paste(new TextDecoder().decode(fromBase64(m[1])), 16)) { e.preventDefault(); return } } catch { /* not ours */ } }
    if (f) { e.preventDefault(); void f.arrayBuffer().then((b) => D.picture(new Uint8Array(b), f.name.includes('.') ? f.name : 'x.' + f.type.split('/')[1])); return }
    if (!text) return; e.preventDefault()
    const rows = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t')), one = D.one()
    if (one?.kind === 'table' && D.cells) { const [r, c] = D.cells; D.edit((_d, doc) => fillCells(byId(doc, one.id)!, rows, r, c), '', [one.id]); return }
    if (rows.length > 1 && rows[0].length > 1 && rows.every((r) => r.length === rows[0].length)) D.table(rows.length, rows[0].length, rows); else { const S = deck.size, w = Math.min(S.w * 0.7, 640); D.shape('textbox', { x: (S.w - w) / 2, y: S.h * 0.3, w, h: 30, rot: 0, fx: false, fy: false }, text.replace(/\r/g, '').trimEnd()) }
  }
  const cp = (e: ClipboardEvent) => take(e, false), ct = (e: ClipboardEvent) => take(e, true)
  document.addEventListener('copy', cp); document.addEventListener('cut', ct); document.addEventListener('paste', paste)
  // Only looked at, turning the wheel turns the slides, one for each turn.
  let turned = 0
  view.addEventListener('wheel', (e) => { if (!frame.looking || e.ctrlKey || e.metaKey || Math.abs(e.deltaY) < 4 || D.zoom) return; e.preventDefault(); if (e.timeStamp - turned > 180) go(e.deltaY < 0 ? -1 : 1); turned = e.timeStamp }, { passive: false })
  view.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const p = at(e); D.zoom = clamp(D.k * Math.exp(-e.deltaY / 300), 0.1, 5); D.scale(); const r = D.paper.getBoundingClientRect(); view.scrollLeft += r.left + p.x * D.k - e.clientX; view.scrollTop += r.top + p.y * D.k - e.clientY; D.marks(); frame.touch() }, { passive: false })
  view.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() })
  view.addEventListener('drop', (e) => { const f = [...(e.dataTransfer?.files ?? [])]; if (!f.length) return; e.preventDefault(); e.stopPropagation(); const p = at(e); void (async () => { for (const x of f) await media(D, { name: x.name, bytes: new Uint8Array(await x.arrayBuffer()) }, p) })() })
}
/** The edges and middles things can line up with. */
function lines(D: Desk, not: string[]) { const S = D.deck.size, x = [0, S.w / 2, S.w], y = [0, S.h / 2, S.h]; for (const i of D.deck.items(D.at)) if (!not.includes(i.id)) { const b = D.bounds(i); x.push(b.x, b.x + b.w / 2, b.x + b.w); y.push(b.y, b.y + b.h / 2, b.y + b.h) } return { x, y } }
function snap(b: { x: number; y: number; w: number; h: number }, dx: number, dy: number, s: { x: number[]; y: number[] }, near: number) {
  const best = (p: number[], l: number[]) => { let d = near, r: [number, number] | null = null; for (const a of p) for (const q of l) if (Math.abs(q - a) < d) { d = Math.abs(q - a); r = [q - a, q] } return r }
  const X = best([b.x + dx, b.x + b.w / 2 + dx, b.x + b.w + dx], s.x), Y = best([b.y + dy, b.y + b.h / 2 + dy, b.y + b.h + dy], s.y), show: [number, number, number, number][] = []
  if (X) show.push([X[1], -4000, X[1], 8000]); if (Y) show.push([-4000, Y[1], 8000, Y[1]])
  return { dx: dx + (X?.[0] ?? 0), dy: dy + (Y?.[0] ?? 0), show }
}
export interface Site { id: string; idx: number; x: number; y: number }
function nearSite(D: Desk, x: number, y: number, near: number, not = ''): Site | null { let out: Site | null = null, d = near; for (const i of D.deck.items(D.at)) if (i.id !== not && (i.kind === 'shape' || i.kind === 'picture')) D.sites(i).forEach(([a, b], idx) => { const q = Math.hypot(a - x, b - y); if (q < d) { d = q; out = { id: i.id, idx, x: a, y: b } } }); return out }
function hook(e: Element, name: 'stCxn' | 'endCxn', s: Site | null) { const c = kid(kids(e)[0], 'cNvCxnSpPr'); if (!c) return; kid(c, name)?.remove(); if (s) place(c, dml(e.ownerDocument, name, { id: s.id, idx: s.idx }), ['cxnSpLocks', 'stCxn', 'endCxn', 'extLst']) }
/** Makes a line hold on to shapes at its ends. */
export function join(D: Desk, id: string, a: Site | null, b: Site | null) { const it = D.item(id)!, e = D.ends(it); D.deck.amend((d) => { const q = byId(d.doc(D.at), id)!; setBox(q, D.boxFor(it, span(a ? [a.x, a.y] : e[0], b ? [b.x, b.y] : e[1], it.box))); hook(q, 'stCxn', a); hook(q, 'endCxn', b) }); D.draw() }
export function setAdj(e: Element, name: string, a: Record<string, number>) { const g = kid(props(e), 'prstGeom'); if (!g) return; const d = e.ownerDocument, l = piece(d, '<a:avLst/>'), all = { ...defaults(name), ...a }; for (const k of Object.keys(all)) l.append(dml(d, 'gd', { name: k, fmla: `val ${Math.round(all[k])}` })); kid(g, 'avLst')?.remove(); g.append(l) }
export function setCrop(e: Element, k: number[]) { const f = kid(e, 'blipFill')!; let s = kid(f, 'srcRect'); if (!s) { s = piece(e.ownerDocument, '<a:srcRect/>'); kid(f, 'blip')!.after(s) } ['l', 't', 'r', 'b'].forEach((n, i) => { const v = Math.round(k[i] * 1e5); if (v) s!.setAttribute(n, String(v)); else s!.removeAttribute(n) }); if (!s.attributes.length) s.remove() }
