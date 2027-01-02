/** Writing: Word files and Markdown on the same page. */
import { EditorState, Plugin, PluginKey, Selection, TextSelection, NodeSelection, type Command, type Transaction } from 'prosemirror-state'
import { EditorView, Decoration, DecorationSet, type DirectEditorProps } from 'prosemirror-view'
import { DOMSerializer, Slice, Fragment, type ResolvedPos } from 'prosemirror-model'
import { history, undo, redo, undoDepth, redoDepth } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { baseKeymap, chainCommands, deleteSelection, joinBackward, selectNodeBackward, splitBlockAs } from 'prosemirror-commands'
import { TableView, tableEditing, columnResizing, goToNextCell, CellSelection, addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, deleteColumn, deleteRow, deleteTable, mergeCells, splitCell, isInTable, setCellAttr, toggleHeaderRow } from 'prosemirror-tables'
import { dropCursor } from 'prosemirror-dropcursor'
import { gapCursor } from 'prosemirror-gapcursor'
import { schema, natural, flatten, fmtOf, setFmt, fmtCss, paraCss, type Edges, type Fmt, type Node, type Note, type ParaAttrs } from './schema'
import { Docx, LAST, type Level, type Paper } from './docx'
import { LINES } from './worddeco'
import { PAGE, mark, arrange, DRAWN, dress, holder } from './worddraw'
import { edgeOf, GAP, paginate, RULE, type Leaf } from './paging'
import { tabDom, tabSet } from './tabs'
import { AS_IS, changes, finished, nowIs, plain, settle, tracked } from './track'
import { reviewPanel } from './review'
import { Markdown, markdownOf } from './md'
import { extOf, h, toBase64, utf8, type Bytes, type Find, type Frame, type More, type Surface, type ToolState } from './kit'

const PT = 96 / 72
const layout = new PluginKey<DecorationSet>('layout'), found = new PluginKey<{ set: DecorationSet; at: number; hits: Hit[] }>('found'), marksKey = new PluginKey<DecorationSet>('marks'), tabsKey = new PluginKey<DecorationSet>('tabs')
interface Hit { from: number; to: number }

/** A table where the file puts it: at a side, in the middle, or with its first column first from the right. */
class Standing extends TableView {
  constructor(n: Node, least: number) { super(n, least); this.table.style.cssText += n.attrs.css ?? '' }
  update(n: Node) { const css = this.node.attrs.css; if (!super.update(n)) return false; if (css !== n.attrs.css) this.table.style.cssText += n.attrs.css ?? ''; return true }
}
export async function openPage(name: string, bytes: Bytes, frame: Frame): Promise<Surface> {
  const md = /^(md|markdown|mdx)$/.test(extOf(name))
  const file = md ? new Markdown(bytes) : new Docx(bytes)
  const word = file instanceof Docx ? file : null
  const paper: Paper | null = word?.paper ?? null
  const sheet = h('div', { class: 'sheet' + (md ? ' soft' : '') })
  const el = h('div', { class: 'desk' }, sheet)
  const look = h('style')
  el.append(look)
  let body: EditorView, view: EditorView // `view` is where the cursor is: the text, or a header or footer
  let zoom = 1, pages = 1, rev = 0, scale = 1
  /** What lies above and below the words of a sheet: the margins, or more when a header or footer needs it. In pixels. */
  let top = 0, bottom = 0

  const paint = () => {
    if (!word || !paper) return
    top = Math.max(top, paper.top * PT); bottom = Math.max(bottom, paper.bottom * PT)
    sheet.style.cssText = `width:${paper.w * PT}px;padding:${top}px ${paper.right * PT}px ${bottom}px ${paper.left * PT}px;--out-l:${-paper.left * PT}px;--out-r:${-paper.right * PT}px;--top:${top}px;${word.ground ? `background:${word.ground};` : ''}`
    let css = `.sheet{font-family:Aptos,Calibri,Carlito,sans-serif;font-size:10pt;--nat:${natural(word.styles.get(word.normal)?.fmt.font ?? word.base.font ?? 'Aptos')};line-height:var(--nat);tab-size:${36 * PT}px;${fmtCss({ ...word.base })}}.sheet .ProseMirror p{${LINES};padding-top:var(--bt,0px);padding-bottom:var(--bb,0px);${paraCss(word.basePara)}${word.styles.get(word.normal)?.css ?? ''}}`
    const base = { ...word.basePara, ...word.styles.get(word.normal)?.para }
    css += `.sheet .ProseMirror td p{padding-top:calc(var(--pb,${base.before ?? 0}pt) + var(--bt,0px));padding-bottom:calc(var(--pa,${base.after ?? 0}pt) + var(--bb,0px));line-height:var(--pl,${base.line ? (base.line.endsWith('pt') ? (base.least ? `max(${base.line},calc(var(--nat)*1em))` : base.line) : `calc(var(--nat)*${parseFloat(base.line)})`) : 'var(--nat)'})}`
    for (const s of word.styles.values()) if (s.kind === 'paragraph') css += `.sheet .ProseMirror p[data-style="${CSS.escape(s.id)}"]{${s.fmt.font ? `--nat:${natural(s.fmt.font)};${s.para.line ? '' : word.basePara.line && !word.basePara.line.endsWith('pt') ? `line-height:calc(var(--nat)*${parseFloat(word.basePara.line)});` : ''}` : ''}${s.css}}`
    look.textContent = css
    sheet.style.setProperty('zoom', String(zoom * scale))
  }
  paint()

  // ---- what the marks beside a list say

  const levelsOf = (a: ParaAttrs): { ls: Level[] | null; id: string | null; lv: number } => {
    const st = word?.styles.get(a.style || word.normal)?.para, own = a.list ?? st?.list ?? null, id = own === '0' ? null : own // number 0 takes a list away that the style gives
    return { id, lv: a.list ? a.level : st?.level ?? a.level, ls: id ? word?.nums.get(id) ?? null : null }
  }
  /** What of the space around a paragraph goes because of its neighbours: those of one style, those with web spacing, and those inside one frame. */
  const between = (n: Node, pos: number, up: Node | null, i: number): Decoration | null => {
    const say = (m: Node | null | undefined) => { if (m?.type.name !== 'paragraph') return null; const a = m.attrs as ParaAttrs, s = word!.styles.get(a.style || word!.normal)?.para ?? {}, b = word!.basePara; return { a, style: a.style || word!.normal, tight: a.tight ?? s.tight ?? b.tight, autob: a.autob ?? s.autob ?? b.autob, autoa: a.autoa ?? s.autoa ?? b.autoa, deco: a.deco ?? s.deco ?? '', list: ((l) => (l === '0' ? null : l))(a.list ?? s.list ?? null), before: a.before ?? s.before ?? b.before ?? 0, left: a.left ?? s.left ?? 0 } }
    const me = say(n)!, prev = say(i ? up?.child(i - 1) : null), next = say(up && i + 1 < up.childCount ? up.child(i + 1) : null)
    let css = ''
    const box = /--b[TBLR]:/.test(me.deco) || me.deco.includes('--bF:'), joined = (o: typeof me | null) => !!o && box && o.deco === me.deco && Math.abs(o.left - me.left) < 0.1
    if (me.tight && prev?.style === me.style) css += 'padding-top:var(--bt,0px);'
    if (me.tight && next?.style === me.style) css += 'padding-bottom:var(--bb,0px);'
    if (me.autob && (!prev ? i === 0 : prev.autoa || (me.list && prev.list))) css += 'padding-top:var(--bt,0px);'
    if (me.autoa && ((me.list && next?.list) || (next && !next.autob && next.before >= 14))) css += 'padding-bottom:var(--bb,0px);'
    if (joined(prev)) css += '--bT:none;--bt:0px;'
    if (joined(next)) css += '--bB:none;--bb:0px;'
    const pitch = word!.pitch, s = word!.styles.get(n.attrs.style || word!.normal), line = n.attrs.line ?? s?.para.line ?? word!.basePara.line ?? '1'
    if (pitch && up?.type.name === 'doc' && !String(line).endsWith('pt') && word!.snaps(n.attrs as ParaAttrs)) {
      let big = 0; n.forEach((c) => { const z = c.marks.find((m) => m.type.name === 'fmt')?.attrs.size ?? 0; big = Math.max(big, z) })
      css += `line-height:calc(round(up,calc(var(--nat)*${big ? big + 'pt' : '1em'} - .3pt),${pitch}pt)*${parseFloat(String(line))});`
    }
    return css ? Decoration.node(pos, pos + n.nodeSize, { style: css }) : null
  }
  const labels = (doc: Node): DecorationSet => {
    const out: Decoration[] = [], counts = new Map<string, number[]>()
    let kind = ''
    doc.descendants((n, pos, up, at) => {
      if (word && n.type.name === 'paragraph') { const d = between(n, pos, up, at); if (d) out.push(d) }
      if (n.type.name !== 'paragraph') { if (n.isBlock && n.type.name !== 'table' && !n.type.spec.tableRole) kind = ''; return !n.isTextblock }
      const { ls, id, lv } = levelsOf(n.attrs as ParaAttrs)
      if (!id || id === 'check') { if (!ls && kind && !id) { counts.delete(kind); kind = '' } if (id === 'check') out.push(Decoration.node(pos, pos + n.nodeSize, { style: `margin-left:${(lv + 1) * 1.6}em` })); return false }
      const l = ls?.[lv], c = counts.get(id) ?? []
      if (!ls) kind = id
      const start = l?.start ?? +(/^number(\d+)$/.exec(id)?.[1] ?? 1)
      c[lv] = c[lv] === undefined ? start : c[lv] + 1
      for (let i = 0; i < lv; i++) if (c[i] === undefined) c[i] = ls?.[i]?.start ?? 1
      c.length = lv + 1
      counts.set(id, c)
      let s: string, css = ''
      if (l) {
        s = l.fmt === 'bullet' ? BULLET[l.text] ?? (l.text.charCodeAt(0) >= 0xf000 ? '•' : l.text) : l.text.replace(/%(\d)/g, (_, d) => count(c[+d - 1] ?? 1, ls![+d - 1]?.fmt ?? 'decimal'))
        if (n.attrs.left === null && (n.attrs.list || word?.styles.get(n.attrs.style)?.para.left === undefined)) css = `margin-inline-start:${l.left}pt;`
        const first = n.attrs.first ?? (n.attrs.list ? null : word?.styles.get(n.attrs.style)?.para.first) ?? -l.hang
        if (first < 0) css += `text-indent:0;--at:${first}pt;`
        if (l.fmt === 'none') s = ''
      } else { s = id.startsWith('number') ? count(c[lv], ['decimal', 'lowerLetter', 'lowerRoman'][lv % 3]) + '.' : ['•', '◦', '▪'][lv % 3]; css = md ? `margin-left:${(lv + 1) * 1.6}em` : `margin-left:${(lv + 1) * 36}pt` }
      out.push(Decoration.node(pos, pos + n.nodeSize, { 'data-list': s, style: css }))
      return false
    })
    return DecorationSet.create(doc, out)
  }

  PAGE.labels = labels
  // ---- where one sheet of paper ends and the next begins

  const askPages = () => { if (!paging && paper) { paging = true; setTimeout(() => { paging = false; if (el.isConnected) layEdges() }, 60) } }
  let paging = false, leaves: Leaf[] = [], k = 1
  const layer = h('div', { class: 'edges' }), under = h('div', { class: 'edges low' })
  const layEdges = () => {
    if (!word || !paper) return
    const wide = (paper.w - paper.left - paper.right) * PT, H = paper.h * PT
    k = body.dom.getBoundingClientRect().width / wide || 1
    for (const v of edging ? [body, edging.view] : [body]) {
      const t = tabSet(v, word, k), sig = (s: DecorationSet) => s.find().map((d) => d.from + (d as unknown as { type: { attrs: { style: string } } }).type.attrs.style).join()
      if (sig(t) !== sig(tabsKey.getState(v.state)!)) v.dispatch(v.state.tr.setMeta(tabsKey, t).setMeta('addToHistory', false))
    }
    for (let turn = 0; turn < 6; turn++) {
      ground(body.dom)
      const r = paginate(body, word, sheet, wide, { room: H - top - bottom, jump: top + bottom + GAP }, (id) => high.get(id) ?? 0)
      leaves = r.leaves; pages = r.pages; k = r.k
      const sig = (s: DecorationSet) => s.find().map((d) => (d.spec as { key: string }).key).join()
      if (sig(layout.getState(body.state)!) !== sig(r.set)) body.dispatch(body.state.tr.setMeta(layout, r.set).setMeta('addToHistory', false))
      body.dom.style.minHeight = `${leaves.length * H + (leaves.length - 1) * GAP - top - bottom}px`
      const more = drawFeet(); if (!drawEdges() && !more) break
    }
    ground(body.dom)
    frame.touch()
  }
  /** Puts what stands beside the words in its place. `up` is where the sheet begins, seen from the words, for a header. */
  const ground = (root: HTMLElement, up?: number) => {
    if (!paper) return
    const r = root.getBoundingClientRect(), tops = up !== undefined ? [up] : [-top, ...[...root.querySelectorAll('.sheetgap .band')].map((b) => (b.getBoundingClientRect().bottom - r.top) / k)]
    arrange(root, { tops, k, wide: (paper.w - paper.left - paper.right) * PT, page: { w: paper.w * PT, h: paper.h * PT, left: paper.left * PT, top: paper.top * PT, bottom: paper.bottom * PT, low: bottom } })
  }

  // ---- headers and footers

  interface Edging { view: EditorView; part: string; kind: 'header' | 'footer' | 'foot'; leaf: number; box: HTMLElement; now: number; tr: Transaction | null; at: number }
  let edging: Edging | null = null
  const edgesNow = () => body.state.doc.attrs.edges as Edges
  const keysOf = () => { const out: string[] = []; body.state.doc.forEach((n) => { if (n.attrs.sect !== null && n.attrs.sect !== undefined) out.push(String(n.attrs.sect)) }); return [...out, LAST] }
  const fieldText = (field: string, i: number): string => {
    const l = leaves[i], how = /\\\*\s*(ROMAN|roman|ALPHABETIC|alphabetic)/.exec(field)?.[1], name = field.trim().split(/\s/)[0]
    const n = name === 'NUMPAGES' ? pages : name === 'SECTIONPAGES' ? leaves.filter((x) => x.sect === l?.sect).length : name === 'SECTION' ? keysOf().indexOf(l?.sect ?? LAST) + 1 : l?.no ?? 1
    return count(n, how ? ({ ROMAN: 'upperRoman', roman: 'lowerRoman', ALPHABETIC: 'upperLetter', alphabetic: 'lowerLetter' })[how]! : name === 'PAGE' && l ? word!.section(l.sect).fmt : 'decimal')
  }
  const drawn = new Map<string, HTMLElement>()
  /** Draws the headers and footers of every sheet. True when they need more room than they have. */
  const drawEdges = (): boolean => {
    if (!word || !paper) return false
    const e = edgesNow(), keys = keysOf(), s0 = sheet.getBoundingClientRect(), bands = [...body.dom.querySelectorAll('.sheetgap .band')].map((b) => b.getBoundingClientRect())
    const used = new Set<string>(), fresh: [HTMLElement, string][] = []
    let high = 0, low = 0
    const wide = (paper.w - paper.left - paper.right) * PT
    for (const [i, leaf] of leaves.entries()) {
      const y0 = i ? (bands[i - 1]?.bottom - s0.top) / k : 0, y1 = bands[i] ? (bands[i].top - s0.top) / k : s0.height / k, info = word.section(leaf.sect)
      for (const kind of ['header', 'footer'] as const) {
        const { part } = edgeOf(e, keys, leaf, kind), key = kind + i, mine = edging?.leaf === i && edging.kind === kind
        if (!part && !mine) continue
        used.add(key)
        let box = drawn.get(key)
        const say = part ? `${Math.round(bottom)}:${part}:${e.text[part]}:${leaf.no}:${pages}:${info.fmt}` : ''
        if (!box) { box = h('div', { class: 'edge ' + kind }); drawn.set(key, box); under.append(box) }
        if (!mine && part && box.dataset.say !== say) {
          const d = h('div', { class: 'ProseMirror' })
          d.append(DOMSerializer.fromSchema(schema).serializeFragment(word.sides[e.text[part]].content)); mark(d, word.sides[e.text[part]])
          dress(d)
          for (const f of d.querySelectorAll<HTMLElement>('[data-field]')) f.textContent = fieldText(f.dataset.field!, i)
          for (const p of d.querySelectorAll('p')) if (!p.childNodes.length) p.append(h('br'))
          box.replaceChildren(d); box.dataset.say = say; fresh.push([d, part])
        }
        box.style.cssText = `left:${paper.left * PT}px;width:${wide}px;` + (kind === 'header' ? `top:${y0 + info.head * PT}px` : `top:${y1 - info.foot * PT}px;transform:translateY(-100%)`)
        for (const [d, p] of fresh.splice(0)) { for (let i = 0; i < 2; i++) ground(d, y0 - (box.getBoundingClientRect().top - s0.top) / k); const paras: ParaAttrs[] = []; word.sides[e.text[p]].descendants((n) => { if (n.type.name === 'paragraph') paras.push(n.attrs as ParaAttrs) }); tabDom(d, paras, word, k) }
        const tall = box.getBoundingClientRect().height / k
        if (kind === 'header') high = Math.max(high, info.head * PT + tall); else low = Math.max(low, info.foot * PT + tall)
      }
    }
    for (const [key, box] of drawn) if (!used.has(key) && !key.startsWith('note')) { box.remove(); drawn.delete(key) }
    const t = Math.max(paper.top * PT, high), b = Math.max(paper.bottom * PT, low)
    if (Math.abs(t - top) < 0.6 && Math.abs(b - bottom) < 0.6) return false
    top = t; bottom = b; paint()
    return true
  }
  // ---- footnotes and endnotes

  /** How high each note is, by its letter and number. */
  const high = new Map<string, number>()
  const notePart = (id: string) => `${word!.feet[id[0]]}#${id.slice(1)}`
  /** Numbers the notes in their order and puts their words where they belong. True when one takes more or less room than before. */
  const drawFeet = (): boolean => {
    if (!word || !paper) return false
    const text = edgesNow().text, wide = (paper.w - paper.left - paper.right) * PT, no = new Map<string, string>(), s0 = sheet.getBoundingClientRect(), count1 = { f: 0, e: 0 }, used = new Set<string>()
    for (const e of body.dom.querySelectorAll<HTMLElement>('[data-foot]')) { const id = e.dataset.foot!, k1 = id[0] as 'f' | 'e'; if (!no.has(id)) { count1[k1]++; no.set(id, count(count1[k1], k1 === 'e' ? 'lowerRoman' : 'decimal')) } if (!e.dataset.own && e.textContent !== no.get(id)) e.textContent = no.get(id)! }
    if (!no.size && !high.size) return false
    let news = false
    const boxOf = (id: string): HTMLElement | null => {
      const part = notePart(id), key = 'note' + id, i = text[part], say = `${i}:${no.get(id)}`
      if (i === undefined) return null
      used.add(key)
      let box = drawn.get(key)
      if (!box) { box = h('div', { class: 'edge note1', 'data-note1': id }); drawn.set(key, box); layer.append(box) }
      if (edging?.part !== part && box.dataset.say !== say) {
        const d = h('div', { class: 'ProseMirror' }); d.append(DOMSerializer.fromSchema(schema).serializeFragment(word.sides[i].content)); mark(d, word.sides[i]); dress(d)
        for (const p of d.querySelectorAll('p')) if (!p.childNodes.length) p.append(h('br'))
        for (const m of d.querySelectorAll('[data-noteno]')) m.textContent = no.get(id)!
        box.replaceChildren(d); box.dataset.say = say
      } else for (const m of box.querySelectorAll('[data-noteno]')) if (m.textContent !== no.get(id)) m.textContent = no.get(id)!
      box.style.left = paper!.left * PT + 'px'; box.style.width = wide + 'px'
      const t = box.getBoundingClientRect().height / k
      if (Math.abs((high.get(id) ?? 0) - t) > 0.6) { high.set(id, t); news = true }
      return box
    }
    const bands = [...body.dom.querySelectorAll('.sheetgap .band')].map((b) => b.getBoundingClientRect())
    for (const [i, leaf] of leaves.entries()) {
      const all = (leaf.feet ?? []).map((id) => ({ id, box: boxOf(id) })).filter((x) => x.box), y1 = bands[i] ? (bands[i].top - s0.top) / k : s0.height / k
      let y = y1 - bottom - all.reduce((a, x) => a + (high.get(x.id) ?? 0), 0)
      all.forEach((x, j) => { x.box!.style.top = y + 'px'; x.box!.classList.toggle('first', !j); y += high.get(x.id) ?? 0 })
    }
    const ends = [...no.keys()].filter((id) => id[0] === 'e').map((id) => ({ id, box: boxOf(id) })).filter((x) => x.box), last = [...body.dom.children].at(-1)
    if (last) { let y = (last.getBoundingClientRect().bottom - s0.top) / k + RULE; ends.forEach((x, j) => { x.box!.style.top = y + 'px'; x.box!.classList.toggle('first', !j); y += high.get(x.id) ?? 0 }); body.dom.style.paddingBottom = ends.length ? ends.reduce((a, x) => a + (high.get(x.id) ?? 0), RULE) + 'px' : '' }
    for (const [key, box] of drawn) if (key.startsWith('note') && !used.has(key) && edging?.box !== box) { box.remove(); drawn.delete(key); high.delete(key.slice(4)) }
    return news
  }
  const openNote = (id: string) => {
    closeEdge()
    const i = leaves.findIndex((l) => l.feet?.includes(id)), box = drawn.get('note' + id)
    if (word && box) typeIn('foot', notePart(id), Math.max(0, i), box)
  }
  /** A new footnote where the cursor is, with the cursor in it. */
  const addFoot = (kind: 'f' | 'e', say = '') => {
    if (!word) return
    closeEdge()
    const e = edgesNow(), { id, part, ref, own } = word.newFoot(kind, e), look = (st: string) => { const s = [...word.styles.values()].find((q) => q.name.toLowerCase() === st); return s?.id ?? '' }
    const i = word.side([schema.nodes.paragraph.create({ style: look(kind === 'f' ? 'footnote text' : 'endnote text') }, [own, schema.text(' ' + say)])]), to = body.state.selection.to
    body.dispatch(body.state.tr.insert(to, ref).setDocAttribute('edges', { ...e, text: { ...e.text, [part]: i } }))
    layEdges()
    if (!say) openNote(kind + id)
  }
  const newEdge = (leaf: Leaf, kind: 'header' | 'footer', type: string): string => {
    const e = edgesNow(), part = word!.newPart(kind, e), id = [...word!.styles.values()].find((s) => s.name.toLowerCase() === kind)?.id ?? ''
    const key = keysOf().find((x) => x === leaf.sect)!, refs = e.refs[key] ?? { header: {}, footer: {} }
    const i = word!.side([schema.nodes.paragraph.create({ style: id })])
    body.dispatch(body.state.tr.setDocAttribute('edges', { ...e, text: { ...e.text, [part]: i }, refs: { ...e.refs, [key]: { ...refs, [kind]: { ...refs[kind], [type]: part } } } }))
    return part
  }
  /** Puts the cursor into the header or footer of a sheet, making one when there is none. */
  const openEdge = (kind: 'header' | 'footer', i: number) => {
    closeEdge()
    if (!word || !leaves[i]) return
    const at = edgeOf(edgesNow(), keysOf(), leaves[i], kind), part = at.part ?? newEdge(leaves[i], kind, at.type)
    drawEdges()
    typeIn(kind, part, i, drawn.get(kind + i)!)
  }
  const typeIn = (kind: Edging['kind'], part: string, i: number, box: HTMLElement) => {
    if (!word) return
    box.replaceChildren(); box.dataset.say = ''
    const v = new EditorView(box, {
      state: stateOf(word.sides[edgesNow().text[part]]), attributes: { 'aria-label': { header: 'Header', footer: 'Footer', foot: 'Footnote' }[kind], role: 'textbox', 'aria-multiline': 'true' },
      transformPastedHTML: flatten, transformPasted: clean, clipboardTextParser: plainPaste,
      nodeViews: { ...picture, bit: (n) => { if (n.attrs.pic !== null || n.attrs.math || n.attrs.foot) return picture.bit(n); const dom = schema.nodes.bit.spec.toDOM!(n) as unknown as [string, Record<string, string | null>, string], s = h('span', dom[1]); s.textContent = n.attrs.field ? fieldText(n.attrs.field, i) : n.attrs.label; return { dom: s } } },
      handlePaste, handleDrop, handleClickOn, handleDoubleClickOn,
      dispatchTransaction(tr) {
        trace(tr)
        v.updateState(v.state.apply(tr))
        if (tr.docChanged && edging) {
          word!.sides.push(v.state.doc); edging.now = word!.sides.length - 1
          const e = edgesNow(), t = body.state.tr.setDocAttribute('edges', { ...e, text: { ...e.text, [part]: edging.now } }).setMeta(AS_IS, true)
          // Letters typed one after the other are one step back, as in the text itself.
          if (edging.tr && Date.now() - edging.at < 500) t.setMeta('appendedTransaction', edging.tr)
          else edging.tr = t
          edging.at = Date.now()
          body.dispatch(t)
        }
        frame.touch()
      },
    })
    edging = { view: v, part, kind, leaf: i, box, now: edgesNow().text[part], tr: null, at: 0 }
    view = v
    box.classList.add('open'); sheet.classList.add('edging')
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)))
    v.focus(); layEdges()
    box.scrollIntoView({ block: 'center' })
  }
  const closeEdge = () => {
    if (!edging) return
    const e = edging
    edging = null; view = body
    e.view.destroy(); e.box.classList.remove('open'); e.box.dataset.say = ''; sheet.classList.remove('edging')
    layEdges(); body.focus()
  }
  /** After an undo, the header being edited shows what the document says again. */
  const syncEdge = () => {
    if (!edging) return
    const i = edgesNow().text[edging.part]
    if (i === undefined) return closeEdge()
    if (i !== edging.now) { edging.now = i; edging.tr = null; edging.view.updateState(stateOf(word!.sides[i])) }
  }

  // ---- the look of what is selected

  const styleFmt = ($p: ResolvedPos): Partial<Fmt> => {
    const a = $p.parent.attrs as ParaAttrs
    if (!word) return /^Heading/.test(a.style ?? '') ? { b: true } : {}
    return { ...word.base, ...word.styles.get(word.normal)?.fmt, ...word.styles.get(a.style)?.fmt }
  }
  const marksHere = (s: EditorState): { fmt: Fmt; base: Partial<Fmt>; link: string } => {
    const { $from, empty, from, to } = s.selection
    let m = s.storedMarks ?? $from.marks()
    if (!empty) { let done = false; s.doc.nodesBetween(from, to, (n) => { if (!done && n.isText) { m = n.marks; done = true } return !done }) }
    return { fmt: fmtOf({ marks: m }), base: styleFmt($from), link: (m.find((x) => x.type.name === 'link')?.attrs.href as string) ?? '' }
  }
  const change = (f: Partial<Fmt> | ((old: Fmt) => Fmt)): Command => (s, go) => {
    const next = (old: Fmt): Partial<Fmt> => (typeof f === 'function' ? f(old) : f)
    const tr = s.tr
    if (s.selection.empty) { const m = s.storedMarks ?? s.selection.$from.marks(); tr.setStoredMarks(setFmt(m, next(fmtOf({ marks: m })))) }
    else for (const r of s.selection.ranges) s.doc.nodesBetween(r.$from.pos, r.$to.pos, (n, pos) => {
      if (!n.isInline) return true
      const a = Math.max(pos, r.$from.pos), b = Math.min(pos + n.nodeSize, r.$to.pos), m = setFmt(n.marks, next(fmtOf(n))).find((x) => x.type.name === 'fmt')
      if (a < b) { tr.removeMark(a, b, schema.marks.fmt); if (m) tr.addMark(a, b, m) }
      return false
    })
    go?.(tr)
    return true
  }
  const toggle = (k: 'b' | 'i' | 'u' | 's' | 'code' | 'caps'): Command => (s, go) => { const { fmt, base } = marksHere(s), was = fmt[k] ?? base[k as keyof Fmt] ?? false; return change({ [k]: was ? (base[k as keyof Fmt] ? false : null) : base[k as keyof Fmt] === true ? null : true })(s, go) }
  const paras = (s: EditorState) => { const out: { n: Node; pos: number }[] = []; for (const r of s.selection.ranges) s.doc.nodesBetween(r.$from.pos, r.$to.pos, (n, pos) => { if (n.type.name === 'paragraph') { if (!out.some((o) => o.pos === pos)) out.push({ n, pos }); return false } return true }); return out }
  const setPara = (f: Partial<ParaAttrs> | ((a: ParaAttrs) => Partial<ParaAttrs>)): Command => (s, go) => {
    const tr = s.tr
    for (const { n, pos } of paras(s)) tr.setNodeMarkup(pos, null, { ...n.attrs, ...(typeof f === 'function' ? f(n.attrs as ParaAttrs) : f) })
    go?.(tr)
    return true
  }
  const inList = (s: EditorState) => { const p = s.selection.$from.parent; return p.type.name === 'paragraph' ? levelsOf(p.attrs as ParaAttrs).id : null }
  const kindOf = (id: string | null) => { if (!id) return ''; if (id.startsWith('number')) return 'numbers'; if (id === 'bullet' || id === 'check') return 'bullets'; const l = word?.nums.get(id)?.[0]; return l?.fmt === 'bullet' ? 'bullets' : 'numbers' }
  let made = 0
  const list = (kind: 'bullets' | 'numbers' | 'check'): Command => (s, go) => {
    const now = inList(s)
    if (kind !== 'check' && now !== 'check' && kindOf(now) === kind) return setPara((a) => ({ list: word?.styles.get(a.style || word.normal)?.para.list ? '0' : null, level: 0, checked: null }))(s, go)
    if (kind === 'check' && now === 'check') return setPara({ list: null, checked: null })(s, go)
    // Continue the list just above, as a person would expect, or begin a new one.
    const ps = paras(s), $p = s.doc.resolve(ps[0]?.pos ?? 0), up = $p.nodeBefore?.type.name === 'paragraph' ? (($p.nodeBefore.attrs.list === '0' ? null : $p.nodeBefore.attrs.list) as string) : null
    const id = kind === 'check' ? 'check' : up && kindOf(up) === kind && up !== 'check' ? up : md ? (kind === 'numbers' ? 'number' : 'bullet') : (kind === 'numbers' ? 'number-' : 'bullet-') + ++made
    return setPara((a) => ({ list: id, level: a.list && a.list !== '0' ? a.level : 0, checked: kind === 'check' ? false : null, left: null, first: null }))(s, go)
  }
  const shift = (by: 1 | -1): Command => (s, go) => setPara((a) => (levelsOf(a).id ? { list: a.list ?? levelsOf(a).id, level: Math.min(8, Math.max(0, a.level + by)) } : { left: Math.max(0, (a.left ?? 0) + by * 36) || null }))(s, go)
  const enter: Command = (s, go) => {
    const { $from, empty } = s.selection, p = $from.parent, close = p.attrs.sect !== null && p.attrs.sect !== undefined
    if (p.type.name !== 'paragraph') return false
    if (empty && !p.content.size && inList(s)) return (p.attrs.level ? shift(-1) : setPara({ list: null, checked: null }))(s, go)
    return splitBlockAs((n, atEnd) => {
      const a: ParaAttrs = { ...(n.attrs as ParaAttrs), src: null, brk: false, checked: n.attrs.list === 'check' ? false : null }
      return { type: n.type, attrs: atEnd && (/^(Heading\d|Title|Subtitle)$/.test(a.style)) ? { ...a, style: '', x: null, pm: p.attrs.pm, chg: null } : a }
    })(s, go && ((tr: Transaction) => { const m = s.storedMarks ?? $from.marks(); if (m.length && !/^Heading/.test(p.attrs.style)) tr.ensureMarks(m); if (close || p.attrs.pm) { const at = tr.mapping.map($from.before(), -1), q = tr.doc.nodeAt(at); if (q) tr.setNodeMarkup(at, null, { ...q.attrs, sect: null, pm: null }) } go(tr) }))
  }
  const back: Command = (s, go) => { const { $from, empty } = s.selection; if (!empty || $from.parentOffset || $from.parent.type.name !== 'paragraph') return false; if (inList(s)) return setPara({ list: null, checked: null, level: 0 })(s, go); if ($from.parent.attrs.left || $from.parent.attrs.first) return setPara({ left: null, first: null })(s, go); return false }
  const insertTable = (rows: number, cols: number): Command => (s, go) => {
    const w = paper ? Math.round(((paper.w - paper.left - paper.right) * PT) / cols) : null
    const edge = md ? null : 'border:1px solid currentColor;'
    const cell = (head: boolean) => schema.nodes[head ? 'table_header' : 'table_cell'].create({ colwidth: w ? [w] : null, edge }, schema.nodes.paragraph.create())
    const t = schema.nodes.table.create(null, Array.from({ length: rows }, (_, r) => schema.nodes.table_row.create(null, Array.from({ length: cols }, () => cell(md && !r)))))
    const at = s.selection.$from.after(1)
    const tr = s.tr.insert(at, [t, ...(at >= s.doc.content.size ? [schema.nodes.paragraph.create()] : [])])
    go?.(tr.setSelection(TextSelection.near(tr.doc.resolve(at + 3))).scrollIntoView())
    return true
  }
  const insertPicture = async (b: Bytes, type: string, at?: number) => {
    const src = `data:${type};base64,${toBase64(b)}`, i = new Image()
    i.src = src
    try { await i.decode() } catch { frame.say('That picture did not open.'); return }
    const most = paper ? (paper.w - paper.left - paper.right) * PT : 700, k = Math.min(1, most / i.naturalWidth)
    const n = schema.nodes.image.create({ src, w: Math.round(i.naturalWidth * k), h: Math.round(i.naturalHeight * k) })
    view.dispatch(at === undefined ? view.state.tr.replaceSelectionWith(n) : view.state.tr.insert(at, n))
  }
  const typed = new Plugin({
    props: {
      handleTextInput(v, from, _to, text) {
        // "# ", "- " and "1. " at the start of a line, as in Word and in most writing tools.
        if (text !== ' ') return false
        const $p = v.state.doc.resolve(from), p = $p.parent
        if (p.type.name !== 'paragraph' || inList(v.state)) return false
        const s = p.textBetween(0, $p.parentOffset), start = $p.start()
        const h1 = /^(#{1,6})$/.exec(s)
        const a = h1 && md ? { style: 'Heading' + h1[1].length } : /^[-*]$/.test(s) ? { list: md ? 'bullet' : 'bullet-' + ++made } : /^1[.)]$/.test(s) ? { list: md ? 'number' : 'number-' + ++made } : /^\[\]$/.test(s) && md ? { list: 'check', checked: false } : s === '>' && md ? { style: 'Quote' } : null
        if (!a) return false
        v.dispatch(v.state.tr.delete(start, from).setNodeMarkup($p.before(), null, { ...p.attrs, ...a }))
        return true
      },
    },
  })

  const past = history()
  const run = (c: Command) => {
    // There is one undo for the text and everything around it.
    if (c === undo || c === redo) { const ok = c(body.state, body.dispatch, body); view.focus(); return ok }
    const ok = c(view.state, view.dispatch, view); view.focus(); return ok
  }
  const B = (k: string) => `Mod-${k}`
  const plugins = [
    new Plugin({ key: marksKey, state: { init: (_, s) => labels(s.doc), apply: (tr, d) => (tr.docChanged ? labels(tr.doc) : d) }, props: { decorations(s) { return marksKey.getState(s) } } }),
    new Plugin({ key: tabsKey, state: { init: () => DecorationSet.empty, apply: (tr, d) => (tr.getMeta(tabsKey) as DecorationSet) ?? d.map(tr.mapping, tr.doc) }, props: { decorations(s) { return tabsKey.getState(s) } } }),
    new Plugin({ key: layout, state: { init: () => DecorationSet.empty, apply: (tr, d) => (tr.getMeta(layout) as DecorationSet) ?? d.map(tr.mapping, tr.doc) }, props: { decorations(s) { return layout.getState(s) } } }),
    new Plugin({
      key: found,
      state: { init: () => ({ set: DecorationSet.empty, at: -1, hits: [] as Hit[] }), apply: (tr, d) => { const m = tr.getMeta(found) as { hits: Hit[]; at: number } | undefined; return m ? { ...m, set: DecorationSet.create(tr.doc, m.hits.map((x, i) => Decoration.inline(x.from, x.to, { class: i === m.at ? 'hit now' : 'hit' }))) } : tr.docChanged ? { ...d, set: d.set.map(tr.mapping, tr.doc) } : d } },
      props: { decorations(s) { return found.getState(s)?.set } },
    }),
    past, typed, dropCursor({ color: '#e5566b', width: 2 }), gapCursor(), columnResizing({ View: Standing }), tableEditing(),
    keymap({
      [B('z')]: () => run(undo), [B('Z')]: () => run(redo), 'Shift-Mod-z': () => run(redo), [B('y')]: () => run(redo), Escape: () => { if (!edging) return false; closeEdge(); return true },
      'Mod-Alt-m': () => { void comment(); return true }, 'Shift-Mod-e': () => { surface.run('track'); return true }, [B('b')]: toggle('b'), [B('i')]: toggle('i'), [B('u')]: toggle('u'), 'Shift-Mod-x': toggle('s'), [B('k')]: () => { void link(); return true },
      Enter: enter, 'Shift-Enter': (s, go) => { go?.(s.tr.replaceSelectionWith(schema.nodes.br.create(), true).scrollIntoView()); return true }, 'Mod-Enter': (s, go) => { if (md) return false; go?.(s.tr.replaceSelectionWith(schema.nodes.newpage.create()).scrollIntoView()); return true },
      Backspace: chainCommands(deleteSelection, back, joinBackward, selectNodeBackward),
      Tab: chainCommands(goToNextCell(1), (s, go) => (inList(s) ? shift(1)(s, go) : (go?.(s.tr.insertText('\t')), true))), 'Shift-Tab': chainCommands(goToNextCell(-1), shift(-1)),
      'Mod-End': (s, go) => { const at = Selection.findFrom(s.doc.resolve(s.doc.content.size), -1, true); if (at) go?.(s.tr.setSelection(at).scrollIntoView()); return !!at }, 'Mod-Home': (s, go) => { const at = Selection.findFrom(s.doc.resolve(0), 1, true); if (at) go?.(s.tr.setSelection(at).scrollIntoView()); return !!at },
      'Mod-l': setPara({ align: 'left' }), 'Mod-e': setPara({ align: 'center' }), 'Mod-r': setPara({ align: 'right' }), 'Mod-j': setPara({ align: 'justify' }),
      'Mod-Alt-1': setPara({ style: 'Heading1' }), 'Mod-Alt-2': setPara({ style: 'Heading2' }), 'Mod-Alt-3': setPara({ style: 'Heading3' }), 'Mod-Alt-0': setPara({ style: '' }),
    }),
    keymap(baseKeymap),
  ]
  const stateOf = (doc: Node) => EditorState.create({ doc, plugins: plugins.filter((p) => !isHistory(p)) })
  const isHistory = (p: Plugin) => p === past
  /** What was typed becomes a tracked change while changes are tracked, and plain words while they are not. */
  const trace = (tr: Transaction) => {
    if (md || !tr.docChanged || tr.getMeta(AS_IS) || tr.getMeta('history$')) return
    if (body.state.doc.attrs.track) tracked(tr, (view ?? body).state.selection, frame.who); else plain(tr)
  }
  /** Pasted words bring their look, but not the comments and tracked changes of where they came from. */
  const clean = (s: Slice): Slice => {
    const here = new Set<string>()
    body.state.doc.descendants((n) => { for (const m of n.marks) if (m.type.name === 'note') here.add(m.attrs.id) })
    const go = (f: Fragment): Fragment => { const out: Node[] = []; f.forEach((n) => out.push((n.isText ? n : n.copy(go(n.content))).mark(n.marks.filter((m) => !/^(ins|del|chg)$/.test(m.type.name) && !(m.type.name === 'note' && (view !== body || here.has(m.attrs.id) || !noteOf(m.attrs.id))))))); return Fragment.from(out) }
    return new Slice(go(s.content), s.openStart, s.openEnd)
  }
  const plainPaste: NonNullable<DirectEditorProps['clipboardTextParser']> = (text, $c) => { const m = $c.marks(); return Slice.maxOpen(Fragment.from(text.split(/\r?\n/).map((l) => schema.nodes.paragraph.create({ ...($c.parent.type.name === 'paragraph' ? $c.parent.attrs : {}), src: null, x: null, pm: null, chg: null, sect: null }, l ? schema.text(l, m) : null)))) }
  const picture = {
      bit: (n) => { if (n.attrs.pic !== null && DRAWN[n.attrs.pic]) { const dom = holder(n.attrs.pic); dom.title = ''; return { dom, ignoreMutation: () => true } } const { dom } = DOMSerializer.renderSpec(document, schema.nodes.bit.spec.toDOM!(n)); return { dom, ignoreMutation: () => true } },
      image(n, v, at) {
        const see = n.attrs.pic !== null && DRAWN[n.attrs.pic] ? holder(n.attrs.pic, n.attrs.w, n.attrs.h) : null, img = see ?? h('img', { src: n.attrs.src, alt: n.attrs.alt }), grip = h('span', { class: 'grip' }), dom = see ?? h('span', { class: 'pic' }, img, grip)
        if (see) { see.classList.add('pic'); see.append(grip) }
        const fit = (w: number | null, hh: number | null) => { if (see) { if (w && hh) { see.style.width = w + 'px'; see.style.height = hh + 'px' } return } img.style.width = w ? w + 'px' : ''; img.style.aspectRatio = w && hh ? `${w}/${hh}` : ''; img.style.height = 'auto' }
        fit(n.attrs.w, n.attrs.h)
        grip.onpointerdown = (e) => {
          e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId)
          const w0 = img.offsetWidth, h0 = img.offsetHeight, x0 = e.clientX
          let w = w0
          grip.onpointermove = (m) => { w = Math.max(16, Math.round(w0 + (m.clientX - x0) / (zoom * scale))); fit(w, (h0 * w) / w0) }
          grip.onpointerup = () => { grip.onpointermove = grip.onpointerup = null; const p = at(); if (p !== undefined) v.dispatch(v.state.tr.setNodeMarkup(p, null, { ...n.attrs, w, h: Math.round((h0 * w) / w0) })) }
        }
        return { dom, stopEvent: (e) => e.target === grip, ignoreMutation: () => true }
      },
  } satisfies NonNullable<DirectEditorProps['nodeViews']>
  /** A click on a check box of a form ticks it. */
  const tick = (v: EditorView, pos: number): boolean => {
    const $p = v.state.doc.resolve(pos), near = [$p.nodeAfter && { n: $p.nodeAfter, at: pos }, $p.nodeBefore && { n: $p.nodeBefore, at: pos - $p.nodeBefore.nodeSize }].find((x) => x && x.n.isText && x.n.marks.some((m) => m.type.name === 'ctl' && m.attrs.kind === 'check'))
    if (!near || !word) return false
    const m = near.n.marks.find((q) => q.type.name === 'ctl' && q.attrs.kind === 'check')!, [yes, no] = word.ticks(m.attrs.x), start = near.at - ($p.textOffset && near.n === $p.nodeAfter ? 0 : 0), from = $p.parent.isTextblock && $p.textOffset ? pos - $p.textOffset : start
    const node = v.state.doc.nodeAt(from); if (!node?.isText || node.text!.trim().length !== [...yes][0].length) return false
    v.dispatch(v.state.tr.replaceWith(from, from + node.nodeSize, schema.text(node.text!.trim() === yes ? no : yes, node.marks)))
    return true
  }
  type On<K extends keyof DirectEditorProps> = NonNullable<DirectEditorProps[K]>
  const handleClickOn: On<'handleClickOn'> = (v, p, n, at, e) => {
      const t = e.target as HTMLElement
      const form = n.type.name === 'bit' ? word?.form(n.attrs.x) : null
      if (form) {
        const say = (i: number) => { const w = word!.answer(n.attrs.x, i); v.dispatch(v.state.tr.setNodeMarkup(at, null, { ...n.attrs, ...w })) }
        if (!form.list.length) say(+!form.at)
        else void frame.ask('Choose', [{ id: 'v', label: 'Answer', kind: 'choice', options: form.list, value: form.list[form.at] ?? form.list[0] }], 'Choose').then((a) => { if (a) say(Math.max(0, form.list.indexOf(a.v))) })
        return true
      }
      if (n.type.name === 'paragraph' && t.closest('[data-ctl=check]')) return tick(v, p)
      if (n.type.name === 'paragraph' && n.attrs.list === 'check' && t.tagName === 'P' && e.clientX < t.getBoundingClientRect().left + 2) { v.dispatch(v.state.tr.setNodeMarkup(at, null, { ...n.attrs, checked: !n.attrs.checked })); return true }
      return false
  }
  const handleDoubleClickOn: On<'handleDoubleClickOn'> = (v, _p, n, at) => {
      if (n.type.name !== 'kept' || n.attrs.md === null) return false
      void frame.ask(n.attrs.label, [{ id: 'md', label: 'As typed in the file', value: n.attrs.md, kind: 'area' }], 'Change').then((a) => { if (a) v.dispatch(v.state.tr.setNodeMarkup(at, null, { ...n.attrs, md: a.md, text: a.md })) })
      return true
  }
  const handlePaste: On<'handlePaste'> = (_v, e) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/')); if (!f || e.clipboardData?.getData('text/html')) return false; void f.arrayBuffer().then((b) => insertPicture(new Uint8Array(b), f.type)); return true }
  const handleDrop: On<'handleDrop'> = (v, e) => { const f = [...((e as DragEvent).dataTransfer?.files ?? [])].find((x) => x.type.startsWith('image/')); if (!f) return false; const at = v.posAtCoords({ left: (e as DragEvent).clientX, top: (e as DragEvent).clientY })?.pos; void f.arrayBuffer().then((b) => insertPicture(new Uint8Array(b), f.type, at)); return true }
  const noteOf = (id: string) => (body.state.doc.attrs.notes as Note[]).find((n) => n.id === id)
  body = view = new EditorView(sheet, {
    state: EditorState.create({ doc: file.doc, plugins }),
    editable: () => !frame.looking,
    attributes: { spellcheck: 'true', 'aria-label': 'Page', role: 'textbox', 'aria-multiline': 'true' },
    transformPastedHTML: flatten, transformPasted: clean, clipboardTextParser: plainPaste, nodeViews: picture, handlePaste, handleDrop, handleClickOn, handleDoubleClickOn,
    handleDOMEvents: { mousedown: () => { if (edging) closeEdge(); return false } },
    dispatchTransaction(tr) {
      if (frame.looking && tr.docChanged) return
      trace(tr)
      const was = body.state.doc
      body.updateState(body.state.apply(tr))
      if (tr.docChanged) { rev++; if (!was.content.eq(body.state.doc.content) || was.attrs.edges !== body.state.doc.attrs.edges) askPages(); syncEdge() }
      if (tr.docChanged || tr.selectionSet) askReview()
      if (tr.docChanged || tr.selectionSet || tr.storedMarksSet) frame.touch()
    },
  })
  const first = body.state.doc
  if (word) {
    sheet.append(under, layer)
    sheet.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement).closest('.edge.open')) return
      const note = (e.target as HTMLElement).closest<HTMLElement>('[data-note1],[data-foot]'); if (note) { e.preventDefault(); return openNote(note.dataset.note1 ?? note.dataset.foot!) }
      const s0 = sheet.getBoundingClientRect(), y = (e.clientY - s0.top) / k, bands = [...body.dom.querySelectorAll('.sheetgap .band')].map((b) => b.getBoundingClientRect())
      for (let i = 0; i < leaves.length; i++) {
        const y0 = i ? (bands[i - 1]?.bottom - s0.top) / k : 0, y1 = bands[i] ? (bands[i].top - s0.top) / k : s0.height / k
        const kind = y >= y0 && y < y0 + top - 2 ? 'header' : y > y1 - bottom + 2 && y <= y1 ? 'footer' : null
        if (kind) { e.preventDefault(); return openEdge(kind, i) }
      }
    })
  }
  let paperRev = 0
  const watch = new ResizeObserver(() => { const w = el.clientWidth - (innerWidth > 640 ? 42 : 18); const s = paper && w > 0 ? Math.min(1, w / (paper.w * PT)) : 1; if (Math.abs(s - scale) > 0.005) { scale = s; paint(); askPages() } })
  watch.observe(el)
  void document.fonts?.ready.then(askPages)
  askPages()

  async function link() {
    const s = view.state, had = marksHere(s).link
    const a = await frame.ask('Link', [{ id: 'to', label: 'Address', value: had || 'https://' }, ...(s.selection.empty && !had ? [{ id: 'text', label: 'Text' }] : [])], 'Set link')
    if (!a) return
    const to = a.to.trim(), url = !to || to === 'https://' ? '' : /^([a-z][a-z0-9+.-]*:|#)/i.test(to) ? to : 'https://' + to
    if (/^(javascript|data|vbscript):/i.test(url)) return
    const m = schema.marks.link
    let { from, to: end } = view.state.selection
    const tr = view.state.tr
    if (view.state.selection.empty && had) { const $p = view.state.selection.$from; const i = $p.index(); from = $p.start(); for (let k = 0; k < i; k++) from += $p.parent.child(k).nodeSize; end = from + ($p.parent.maybeChild(i)?.nodeSize ?? 0) }
    if (view.state.selection.empty && !had) { if (!url) return; tr.insert(from, schema.text(a.text || url, m.create({ href: url }).addToSet(view.state.selection.$from.marks()))) }
    else { tr.removeMark(from, end, m); if (url) tr.addMark(from, end, m.create({ href: url })) }
    view.dispatch(tr); view.focus()
  }
  const clear: Command = (s, go) => {
    const tr = s.tr
    for (const r of s.selection.ranges) { tr.removeMark(r.$from.pos, r.$to.pos, schema.marks.fmt) }
    tr.setStoredMarks([])
    if (s.selection.empty) for (const { n, pos } of paras(s)) tr.setNodeMarkup(pos, null, { style: n.attrs.style, src: n.attrs.src, x: null })
    go?.(tr)
    return true
  }

  // ---- comments and tracked changes

  let shownAs = '', asked = false
  const panel = reviewPanel({
    go: (from, to) => { closeEdge(); const d = body.state.doc, end = Math.min(to, d.content.size); body.dispatch(body.state.tr.setSelection(TextSelection.between(d.resolve(Math.min(from, end)), d.resolve(end)))); (body.domAtPos(Math.min(from + 1, end)).node as HTMLElement).parentElement?.scrollIntoView({ block: 'center' }); body.focus() },
    settle: (yes, c) => { body.dispatch(settle(body.state.tr, yes, c?.from, c?.to)); if (!c) settleEdges(yes) },
    comment: (id, what) => void noteDo(id, what),
  })
  const askReview = () => { if (md || asked) return; asked = true; setTimeout(() => { asked = false; review() }, 120) }
  const review = () => {
    const d = body.state.doc, notes = d.attrs.notes as Note[], list = changes(d), spots = noteSpots(d)
    const sel = body.state.selection
    panel.show(notes, spots, list, sel.from, body.hasFocus())
    const now = notes.some((n) => !n.parent) || list.length ? 'yes' : ''
    if (now !== shownAs) { shownAs = now; frame.touch() }
  }
  /** Where each comment is: from the first of its words to the last. */
  const noteSpots = (d: Node) => {
    const out = new Map<string, { from: number; to: number; text: string }>()
    d.descendants((n, pos) => { if (n.isInline) for (const id of [...n.marks.filter((m) => m.type.name === 'note').map((m) => m.attrs.id as string), ...(n.attrs.note ? [n.attrs.note as string] : [])]) { const o = out.get(id); if (o) { o.to = pos + n.nodeSize; o.text += n.text ?? '' } else out.set(id, { from: pos, to: pos + n.nodeSize, text: n.text ?? '' }) } })
    return out
  }
  const setNotes = (tr: Transaction, notes: Note[]) => tr.setDocAttribute('notes', notes).setMeta(AS_IS, true)
  const newNote = (text: string, parent: string | null): Note => ({ id: String(Math.max(-1, ...(body.state.doc.attrs.notes as Note[]).map((n) => +n.id || 0), noteMost) + 1), who: frame.who, when: nowIs(), text, parent, done: false, x: null })
  let noteMost = Math.max(-1, ...(file.doc.attrs.notes as Note[]).map((n) => +n.id || 0))
  const addNote = (text: string): Note => {
    let { from, to, empty } = body.state.selection
    // Without a selection the comment is about the word at the cursor, as in Word.
    if (empty) { const $p = body.state.doc.resolve(from), t = $p.parent.textBetween(0, $p.parent.content.size, undefined, '\ufffc'), o = $p.parentOffset; let a = o, b = o; while (a > 0 && /[\p{L}\p{N}]/u.test(t[a - 1])) a--; while (b < t.length && /[\p{L}\p{N}]/u.test(t[b])) b++; from += a - o; to += b - o }
    const n = newNote(text, null), tr = body.state.tr
    noteMost = +n.id
    if (from < to) tr.addMark(from, to, schema.marks.note.create({ id: n.id })); else tr.insert(from, schema.nodes.bit.create({ note: n.id, label: '💬' }))
    body.dispatch(setNotes(tr, [...(body.state.doc.attrs.notes as Note[]), n]))
    return n
  }
  const comment = async () => {
    if (md) return
    closeEdge()
    const a = await frame.ask('Comment', [{ id: 'text', label: 'What do you want to say?', kind: 'area' }], 'Comment')
    if (a?.text.trim()) addNote(a.text.trim())
    body.focus()
  }
  const changeNote = (id: string, c: { reply?: string; text?: string; done?: boolean; delete?: boolean }) => {
    const notes = body.state.doc.attrs.notes as Note[], n = notes.find((x) => x.id === id)
    if (!n) throw new Error('There is no such comment.')
    const tr = body.state.tr
    let next = notes
    if (c.text !== undefined) next = next.map((x) => (x.id === id ? { ...x, text: c.text! } : x))
    if (c.done !== undefined) next = next.map((x) => (x.id === (n.parent ?? id) || x.parent === (n.parent ?? id) ? { ...x, done: c.done! } : x))
    if (c.reply) { const r = newNote(c.reply, n.parent ?? id); noteMost = +r.id; const at = next.findLastIndex((x) => x.id === r.parent || x.parent === r.parent); next = [...next.slice(0, at + 1), r, ...next.slice(at + 1)] }
    if (c.delete) {
      next = next.filter((x) => x.id !== id && x.parent !== id)
      if (!n.parent) { tr.removeMark(0, tr.doc.content.size, schema.marks.note.create({ id })); const at: number[] = []; tr.doc.descendants((x, pos) => { if (x.attrs.note === id) at.push(pos) }); for (const p of at.reverse()) tr.delete(p, p + 1) }
    }
    body.dispatch(setNotes(tr, next))
  }
  const noteDo = async (id: string, what: 'reply' | 'edit' | 'done' | 'delete') => {
    const n = noteOf(id)
    if (!n) return
    if (what === 'done') return changeNote(id, { done: !n.done })
    if (what === 'delete') return changeNote(id, { delete: true })
    const a = await frame.ask(what === 'reply' ? 'Reply to ' + (n.who || 'comment') : 'Change comment', [{ id: 'text', label: what === 'reply' ? 'Reply' : 'Comment', kind: 'area', value: what === 'edit' ? n.text : '' }], what === 'reply' ? 'Reply' : 'Change')
    if (a?.text.trim()) changeNote(id, what === 'reply' ? { reply: a.text.trim() } : { text: a.text.trim() })
  }
  /** Changes in headers and footers are settled along with all the others. */
  const settleEdges = (yes: boolean) => {
    const e = edgesNow()
    if (!word || !e) return
    const text = { ...e.text }
    for (const [part, i] of Object.entries(text)) if (changes(word.sides[i]).length) { word.sides.push(settle(EditorState.create({ doc: word.sides[i] }).tr, yes).doc); text[part] = word.sides.length - 1 }
    if (Object.keys(text).some((p) => text[p] !== e.text[p])) body.dispatch(body.state.tr.setDocAttribute('edges', { ...e, text }).setMeta(AS_IS, true))
  }
  const stepChange = (by: 1 | -1) => {
    const all = changes(body.state.doc), at = body.state.selection.from
    const c = by > 0 ? all.find((x) => x.from > at) ?? all[0] : all.findLast((x) => x.from < at) ?? all.at(-1)
    if (c) panel.go(c); else frame.say('There are no tracked changes.')
  }
  const settleHere = (yes: boolean) => {
    const { from, to, empty } = body.state.selection, all = changes(body.state.doc)
    if (!empty && all.some((c) => c.from < to && c.to > from) && !all.some((c) => c.from === from)) return body.dispatch(settle(body.state.tr, yes, from, to))
    const c = all.find((x) => x.from <= from && x.to >= from)
    if (!c) return frame.say('The cursor is not in a tracked change.')
    body.dispatch(settle(body.state.tr, yes, c.from, c.to)); stepChange(1)
  }
  const leafHere = () => { if (edging) return edging.leaf; const y = body.coordsAtPos(body.state.selection.from).top; return Math.max(0, [...body.dom.querySelectorAll('.sheetgap .band')].filter((b) => b.getBoundingClientRect().top < y).length) }
  const setEdges = (f: (e: Edges, key: string) => Edges) => { const l = leaves[leafHere()]; closeEdge(); body.dispatch(body.state.tr.setDocAttribute('edges', f(edgesNow(), l?.sect ?? LAST))) }
  const insertField = (field: string) => (s: EditorState, go?: (tr: Transaction) => void) => { const m = s.storedMarks ?? s.selection.$from.marks(); go?.(s.tr.replaceSelectionWith(schema.nodes.bit.create({ field, label: fieldText(field, leafHere()) }, null, m), false).scrollIntoView()); return true }
  /** The words up to here become a section of their own, which can have its own headers, footers and numbering. */
  const breakSection = () => {
    closeEdge()
    const e = edgesNow(), s = body.state, $p = s.selection.$from
    if ($p.depth !== 1) return frame.say('A section can only end between paragraphs, not inside a table.')
    let key = LAST
    s.doc.forEach((n, off) => { if (key === LAST && off + n.nodeSize > s.selection.from && n.attrs.sect !== null && n.attrs.sect !== undefined) key = String(n.attrs.sect) })
    const made = word!.newSection(key), tr = s.tr.split(s.selection.from)
    tr.setNodeMarkup($p.before(1), null, { ...$p.parent.attrs, sect: made, pm: null })
    tr.setDocAttribute('edges', { ...e, refs: { ...e.refs, [made]: structuredClone(e.refs[key]) }, first: { ...e.first, [made]: e.first[key] } })
    body.dispatch(tr.setMeta(AS_IS, true).scrollIntoView())
  }

  const styles = (): [string, string][] => {
    const heads: [string, string][] = [1, 2, 3, 4, 5, 6].slice(0, md ? 6 : 4).map((n) => ['Heading' + n, 'Heading ' + n])
    if (!word) return [['', 'Text'], ...heads, ['Quote', 'Quote']]
    const used = new Set<string>()
    word.doc.descendants((n) => { if (n.attrs.style) used.add(n.attrs.style) })
    const own = [...word.styles.values()].filter((s) => s.kind === 'paragraph' && s.id !== word.normal && (used.has(s.id) || /^(Heading[1-4]|Title|Subtitle|Quote)$/.test(s.id))).map((s): [string, string] => [s.id, s.name.replace(/^./, (c) => c.toUpperCase())])
    return [['', 'Normal'], ...own, ...heads.filter(([id]) => !word.styles.has(id))]
  }
  const styleList = styles()

  const hitsOf = (q: Find): Hit[] => {
    if (!q.text) return []
    const re = new RegExp((q.word ? '(?<![\\p{L}\\p{N}_])' : '') + q.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (q.word ? '(?![\\p{L}\\p{N}_])' : ''), q.exact ? 'gu' : 'giu'), out: Hit[] = []
    view.state.doc.descendants((n, pos) => { if (!n.isTextblock) return true; const s = n.textBetween(0, n.content.size, undefined, '\ufffc'); for (const m of s.matchAll(re)) out.push({ from: pos + 1 + m.index, to: pos + 1 + m.index + m[0].length }); return false })
    return out
  }

  const surface: Surface = {
    el,
    state(id): (ToolState & { options?: [string, string][] }) | undefined {
      const s = view.state, sel = s.selection, p = sel.$from.parent, isP = p.type.name === 'paragraph', a = p.attrs as ParaAttrs
      if (id === 'undo') return { able: undoDepth(body.state) > 0 }
      if (id === 'redo') return { able: redoDepth(body.state) > 0 }
      if (id === 'track') return md ? undefined : { on: !!body.state.doc.attrs.track }
      if (id === 'comment') return md || edging ? undefined : {}
      if (id === 'zoom') return { value: Math.round(zoom * 100) + '%' }
      if (sel instanceof NodeSelection && sel.node.type.name === 'image' && (id === 'delete' || id === 'width')) return id === 'delete' ? {} : undefined
      if (['picture', 'table', 'link'].includes(id)) return { on: id === 'link' && !!marksHere(s).link }
      if (id === 'break') return md ? undefined : {}
      if (id === 'merge' || id === 'fill') { if (id === 'merge') return isInTable(s) && !md ? { able: sel instanceof CellSelection || splitCell(s) } : undefined }
      const { fmt: f, base: b } = marksHere(s)
      switch (id) {
        case 'style': return { value: isP ? a.style : '', options: styleList }
        case 'bold': return { on: f.b ?? b.b ?? false }
        case 'italic': return { on: f.i ?? b.i ?? false }
        case 'strike': return { on: f.s ?? false }
        case 'bullets': return { on: kindOf(isP ? inList(s) : null) === 'bullets' }
        case 'numbers': return { on: kindOf(isP ? inList(s) : null) === 'numbers' }
        case 'indent': return {}
        case 'outdent': return {}
        case 'clear': return {}
      }
      if (md) return
      switch (id) {
        case 'font': return { value: f.font ?? b.font ?? 'Aptos' }
        case 'size': return { value: String(f.size ?? b.size ?? 10) }
        case 'underline': return { on: f.u ?? b.u ?? false }
        case 'color': return { value: f.color ?? b.color ?? '#000000' }
        case 'fill': return { value: sel instanceof CellSelection ? sel.$anchorCell.nodeAfter?.attrs.fill ?? '' : f.hl ?? '' }
        case 'left': case 'center': case 'right': case 'justify': { const al = a.align ?? word?.styles.get(a.style)?.para.align ?? 'left'; return { on: isP && al === id } }
        case 'spacing': return { value: a.line ?? '' }
      }
    },
    run(id, v) {
      switch (id) {
        case 'undo': return void run(undo)
        case 'redo': return void run(redo)
        case 'bold': return void run(toggle('b'))
        case 'italic': return void run(toggle('i'))
        case 'underline': return void run(toggle('u'))
        case 'strike': return void run(toggle('s'))
        case 'font': return void run(change({ font: v || null }))
        case 'size': return void run(change({ size: v ? +v : null }))
        case 'color': return void run(change({ color: v || null }))
        case 'fill': return void run(view.state.selection instanceof CellSelection ? setCellAttr('fill', v || null) : change({ hl: v || null }))
        case 'clear': return void run(clear)
        case 'style': return void run(setPara({ style: v ?? '' }))
        case 'left': case 'center': case 'right': case 'justify': return void run(setPara({ align: id }))
        case 'spacing': return void run(setPara({ line: v ?? null }))
        case 'bullets': case 'numbers': return void run(list(id))
        case 'indent': return void run(shift(1))
        case 'outdent': return void run(shift(-1))
        case 'merge': return void run((s, go) => mergeCells(s, go) || splitCell(s, go))
        case 'delete': return void run(deleteSelection)
        case 'table': { const [r, c] = (v ?? '3,3').split(',').map(Number); return void run(insertTable(r, c)) }
        case 'picture': return void frame.pick('image/*').then((f) => { if (f) return insertPicture(f.bytes, /\.jpe?g$/i.test(f.name) ? 'image/jpeg' : 'image/' + extOf(f.name)) })
        case 'link': return void link()
        case 'track': return body.dispatch(body.state.tr.setDocAttribute('track', !body.state.doc.attrs.track))
        case 'comment': return void comment()
        case 'break': return void run((s, go) => { go?.(s.tr.replaceSelectionWith(schema.nodes.newpage.create()).scrollIntoView()); return true })
      }
    },
    more(): More[] {
      const s = view.state, out: More[] = [], add = (group: string, name: string, c: Command | (() => void), keys?: string) => out.push({ group, name, keys, run: () => (c.length ? void run(c as Command) : (c as () => void)()) })
      if (isInTable(s)) {
        for (const [n, c] of [['Add a row above', addRowBefore], ['Add a row below', addRowAfter], ['Add a column to the left', addColumnBefore], ['Add a column to the right', addColumnAfter], ['Delete the row', deleteRow], ['Delete the column', deleteColumn], ['Delete the table', deleteTable]] as [string, Command][]) add('Table', n, c)
        if (md) add('Table', 'First row is a heading', toggleHeaderRow)
      }
      add('Text', 'Code', toggle('code'))
      if (md) { add('Paragraph', 'Checklist', list('check')); add('Insert', 'Code block', (st: EditorState, go?: (tr: Transaction) => void) => { go?.(st.tr.setBlockType(st.selection.from, st.selection.to, schema.nodes.code)); return true }); add('Insert', 'Line across the page', (st: EditorState, go?: (tr: Transaction) => void) => { go?.(st.tr.replaceSelectionWith(schema.nodes.rule.create())); return true }) }
      else {
        const va = (x: 'super' | 'sub'): Command => (st, go) => change({ va: marksHere(st).fmt.va === x ? null : x })(st, go)
        add('Text', 'Superscript', va('super')); add('Text', 'Subscript', va('sub')); add('Text', 'All capitals', toggle('caps'))
        for (const [n, v] of [['Space before paragraph', 'before'], ['Space after paragraph', 'after'], ['Indent first line', 'first'], ['Indent from the left', 'left'], ['Indent from the right', 'right']] as [string, 'before' | 'after' | 'first' | 'left' | 'right'][])
          add('Paragraph', n + '…', () => { void frame.ask(n, [{ id: 'v', label: 'Points', kind: 'number', value: String(view.state.selection.$from.parent.attrs[v] ?? 0) }]).then((a) => { if (a) run(setPara({ [v]: +a.v || (v === 'before' || v === 'after' ? 0 : null) })) }) })
        add('Paragraph', 'Start on a new page', setPara((a) => ({ brk: !a.brk })))
        add('Page', 'Paper size and margins…', () => {
          const p = paper!, sizes: Record<string, [number, number]> = { Letter: [612, 792], A4: [595.3, 841.9], Legal: [612, 1008], A5: [419.5, 595.3], A3: [841.9, 1190.6] }
          const wide = p.w > p.h, [lo, hi] = wide ? [p.h, p.w] : [p.w, p.h], now = Object.keys(sizes).find((k) => Math.abs(sizes[k][0] - lo) < 2 && Math.abs(sizes[k][1] - hi) < 2) ?? 'As it is'
          void frame.ask('Paper', [{ id: 's', label: 'Size', kind: 'choice', options: [...Object.keys(sizes), 'As it is'], value: now }, { id: 'o', label: 'Direction', kind: 'choice', options: ['Upright', 'Sideways'], value: wide ? 'Sideways' : 'Upright' }, ...(['top', 'bottom', 'left', 'right'] as const).map((k) => ({ id: k, label: `Margin ${k} (inches)`, kind: 'number' as const, value: String(Math.round((p[k] / 72) * 100) / 100) }))]).then((a) => {
            if (!a) return
            const [w, hh] = sizes[a.s] ?? [lo, hi], side = a.o === 'Sideways'
            word!.setPaper({ w: side ? hh : w, h: side ? w : hh, top: +a.top * 72, bottom: +a.bottom * 72, left: +a.left * 72, right: +a.right * 72 })
            top = bottom = 0; paperRev++; paint(); askPages(); frame.touch()
          })
        })
        add('Insert', 'Footnote', () => addFoot('f')); add('Insert', 'Endnote', () => addFoot('e'))
        add('Page', 'Edit the header', () => openEdge('header', leafHere())); add('Page', 'Edit the footer', () => openEdge('footer', leafHere()))
        const e = edgesNow(), key = leaves[leafHere()]?.sect ?? LAST
        add('Page', e.first[key] ? 'Same header on the first page' : 'Different header on the first page', () => setEdges((x, k) => ({ ...x, first: { ...x.first, [k]: !x.first[k] } })))
        add('Page', e.even ? 'Same headers on odd and even pages' : 'Different headers on odd and even pages', () => setEdges((x) => ({ ...x, even: !x.even })))
        add('Page', 'New section from here', breakSection)
        add('Insert', 'Page number', insertField('PAGE')); add('Insert', 'Number of pages', insertField('NUMPAGES'))
        if (changes(body.state.doc).length) {
          add('Review', 'Accept this change', () => settleHere(true)); add('Review', 'Reject this change', () => settleHere(false))
          add('Review', 'Accept all changes', () => { body.dispatch(settle(body.state.tr, true)); settleEdges(true) }); add('Review', 'Reject all changes', () => { body.dispatch(settle(body.state.tr, false)); settleEdges(false) })
          add('Review', 'Next change', () => stepChange(1)); add('Review', 'Previous change', () => stepChange(-1))
          add('Review', sheet.classList.contains('final') ? 'Show the changes' : 'Hide the changes', () => { sheet.classList.toggle('final'); askPages() })
        }
      }
      for (const z of [50, 75, 100, 125, 150, 200]) add('View', `Zoom to ${z}%`, () => { zoom = z / 100; if (md) { sheet.style.setProperty('zoom', String(zoom)) } else paint(); askPages(); frame.touch() })
      return out
    },
    formats: md ? ['html', 'txt'] : ['md', 'html', 'txt'],
    async save(as) {
      const d = as ? finished(body.state.doc) : body.state.doc
      if (as === 'md') return utf8(markdownOf(d))
      if (as === 'txt') return utf8(d.textBetween(0, d.content.size, '\n', (n) => (n.type.name === 'br' ? '\n' : n.attrs.label ?? '')) + '\n')
      if (as === 'html') { const c = body.dom.cloneNode(true) as HTMLElement; c.querySelectorAll('del').forEach((e) => e.remove()); c.querySelectorAll('.sheetgap,.grip').forEach((e) => e.remove()); c.querySelectorAll('[data-a]').forEach((e) => { e.removeAttribute('data-a'); e.removeAttribute('data-run'); e.removeAttribute('data-f') }); return utf8(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${name.replace(/[<&]/g, '')}</title><style>body{max-width:760px;margin:40px auto;font-family:sans-serif;padding:0 20px}p{margin:.5em 0}table{border-collapse:collapse}td,th{padding:3px 8px}[data-style=Heading1]{font-size:2em;font-weight:700}[data-style=Heading2]{font-size:1.5em;font-weight:700}[data-style=Heading3]{font-size:1.2em;font-weight:700}p[data-list]::before{content:attr(data-list) " "}${look.textContent}</style></head><body><div class="sheet"><div class="ProseMirror">${c.innerHTML}</div></div></body></html>`) }
      return this.revision() === start0 ? bytes : file.save(d)
    },
    get side() { return shownAs ? panel.el : undefined },
    revision: () => (body.state.doc.eq(first) ? 'p' + paperRev : `${rev}.${paperRev}`),
    status() { const t = body.state.doc.textBetween(0, body.state.doc.content.size, ' ', ' '), n = t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0, s = view.state.selection, k = s.empty ? 0 : view.state.doc.textBetween(s.from, s.to, ' ', ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0; return `${k ? `${k} of ` : ''}${n.toLocaleString()} words${md ? '' : `  ·  ${pages} ${pages === 1 ? 'page' : 'pages'}`}` },
    find(q, step) {
      const hits = hitsOf(q), was = found.getState(view.state)!, from = view.state.selection.from
      let at = -1
      if (hits.length) { if (!step) at = Math.max(0, hits.findIndex((x) => x.from >= from)); else { const now = was.at >= 0 ? hits.findIndex((x) => x.from >= (was.hits[was.at]?.from ?? from)) : 0; at = (now + step + hits.length) % hits.length } }
      const tr = view.state.tr.setMeta(found, { hits, at })
      if (at >= 0) tr.setSelection(TextSelection.create(tr.doc, hits[at].from, hits[at].to))
      view.dispatch(tr)
      if (at >= 0) (view.domAtPos(hits[at].from).node.parentElement as HTMLElement | null)?.scrollIntoView({ block: 'center' })
      return { at: at + 1, of: hits.length }
    },
    replace(q, by, all) {
      const hits = hitsOf(q), sel = view.state.selection, take = all ? hits : hits.filter((x) => x.from === sel.from && x.to === sel.to), tr = view.state.tr
      for (const x of [...take].reverse()) { const m = view.state.doc.resolve(x.from + 1).marks(); if (by) tr.replaceWith(x.from, x.to, schema.text(by, m)); else tr.delete(x.from, x.to) }
      if (take.length) { if (!all) tr.setSelection(TextSelection.create(tr.doc, take[0].from + by.length)); view.dispatch(tr) }
      return take.length
    },
    async agent(q) {
      const d = view.state.doc, set = q.set as { comment?: string; reply?: string; text?: string; done?: boolean; delete?: boolean; track?: boolean; accept?: number | 'all'; reject?: number | 'all'; header?: string; footer?: string; footnote?: string; endnote?: string } | undefined
      if (q.do === 'write' && set) {
        if (!word) throw new Error('Markdown has no comments, tracked changes, headers or footers.')
        if (set.track !== undefined) body.dispatch(body.state.tr.setDocAttribute('track', !!set.track))
        for (const [k, yes] of [['accept', true], ['reject', false]] as const) if (set[k] !== undefined) { if (set[k] === 'all') { body.dispatch(settle(body.state.tr, yes)); settleEdges(yes) } else { const c = changes(body.state.doc)[+set[k]! - 1]; if (!c) throw new Error('There is no such change.'); body.dispatch(settle(body.state.tr, yes, c.from, c.to)) } }
        if (set.comment) { if (q.text) await surface.agent({ do: 'pick', text: q.text, nth: q.nth }); return { comment: addNote(set.comment).id } }
        for (const [k1, kind] of [['footnote', 'f'], ['endnote', 'e']] as const) if (set[k1]) { if (q.text) await surface.agent({ do: 'pick', text: q.text, nth: q.nth }); addFoot(kind, set[k1]) }
        if (q.id !== undefined) changeNote(String(q.id), set)
        for (const kind of ['header', 'footer'] as const) if (set[kind] !== undefined) {
          const i = Math.max(0, Math.min(leaves.length - 1, (q.page ?? 1) - 1))
          openEdge(kind, i); view.dispatch(view.state.tr.setSelection(TextSelection.between(view.state.doc.resolve(0), view.state.doc.resolve(view.state.doc.content.size))).deleteSelection())
          for (const [j, s] of String(set[kind]).split(/(\{page\}|\{pages\}|\n)/).entries()) if (j % 2) { if (s === '\n') enter(view.state, view.dispatch); else insertField(s === '{page}' ? 'PAGE' : 'NUMPAGES')(view.state, view.dispatch) } else if (s) view.dispatch(view.state.tr.insertText(s))
          closeEdge()
        }
        return { changes: changes(body.state.doc).length, comments: (body.state.doc.attrs.notes as Note[]).length }
      }
      if (q.do === 'pick') {
        const tr = view.state.tr
        if (q.text) { const x = hitsOf({ text: q.text, exact: true, word: false })[(q.nth ?? 1) - 1]; if (!x) throw new Error('Those words are not in the document.'); tr.setSelection(TextSelection.create(d, x.from, x.to)) }
        else tr.setSelection(q.all ? TextSelection.between(d.resolve(0), d.resolve(d.content.size)) : TextSelection.atEnd(d))
        view.dispatch(tr.scrollIntoView())
      } else if (q.do === 'write') { if (/\n/.test(q.text ?? '')) view.pasteText(q.text!); else view.dispatch(view.state.tr.insertText(q.text ?? '')) }
      const { from, to } = view.state.selection
      if (q.do === 'read' && word) {
        const spots = noteSpots(body.state.doc), notes = body.state.doc.attrs.notes as Note[], e = edgesNow()
        const say = (n: Note) => ({ id: n.id, who: n.who, when: n.when, text: n.text, resolved: n.done || undefined })
        return {
          kind: 'document', text: markdownOf(finished(body.state.doc)), pages, tracking: !!body.state.doc.attrs.track,
          comments: notes.filter((n) => !n.parent).map((n) => ({ ...say(n), on: spots.get(n.id)?.text.slice(0, 300), replies: notes.filter((r) => r.parent === n.id).map(say) })),
          changes: changes(body.state.doc).map((c, i) => ({ n: i + 1, kind: { added: 'added', deleted: 'deleted', look: 'formatted', layout: 'paragraph layout' }[c.kind], who: c.who, when: c.when, text: c.text.slice(0, 300) })),
          headers: Object.entries(e.refs).flatMap(([key, r], s) => (['header', 'footer'] as const).flatMap((kind) => Object.entries(r[kind]).map(([type, part]) => ({ section: keysOf().indexOf(key) + 1 || s + 1, kind, pages: type === 'default' ? (e.even ? 'odd' : 'all') : type, text: markdownOf(finished(word.sides[e.text[part]])).trim() })))),
        }
      }
      return q.do === 'read' ? { kind: 'markdown', text: markdownOf(d) } : { picked: view.state.doc.textBetween(from, to, '\n').slice(0, 400) }
    },
    focus: () => view.focus(),
    look: () => body.setProps({}),
    close: () => { watch.disconnect(); edging?.view.destroy(); body.destroy() },
  }
  const start0 = surface.revision()
  askReview()
  return surface
}

const BULLET: Record<string, string> = { '\uf0b7': '•', '\uf0a7': '▪', o: '○', '\uf0d8': '➢', '\uf0fc': '✓', '\uf076': '❖' }
function count(n: number, how: string): string {
  if (how === 'lowerLetter' || how === 'upperLetter') { const s = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1); return how[0] === 'u' ? s.toUpperCase() : s }
  if (how === 'lowerRoman' || how === 'upperRoman') { let s = '', k = n; for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as [number, string][]) while (k >= v) { s += r; k -= v } return how[0] === 'u' ? s.toUpperCase() : s }
  return how === 'decimalZero' && n < 10 ? '0' + n : String(n)
}
