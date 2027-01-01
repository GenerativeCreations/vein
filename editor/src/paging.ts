/** Where one sheet of paper ends and the next begins, and the headers and footers around the words. */
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'
import { h } from './kit'
import { LAST, type Docx } from './docx'
import type { Edges, Node, ParaAttrs } from './schema'

export const GAP = 22
/** One sheet: which section it is in, how many sheets of that section came before, and the number printed on it. */
export interface Leaf { sect: string; nth: number; no: number; /** The footnotes mentioned on it. */ feet?: string[] }
/** The room the short line above footnotes takes. */
export const RULE = 14
/** All in the page's own pixels: the height for words on one sheet, and what lies between two sheets' words. */
export interface Room { room: number; jump: number }

interface Line { top: number; bottom: number; node: globalThis.Node; at: number }
/** The lines of a paragraph as they are drawn. */
function linesOf(p: HTMLElement): Line[] {
  const out: Line[] = [], walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: (n) => (n.parentElement?.closest('.wd,.formula') ? NodeFilter.FILTER_REJECT : n instanceof HTMLElement ? (n.classList.contains('sheetgap') || n.style.float || n.style.position === 'absolute' ? NodeFilter.FILTER_REJECT : n.tagName === 'IMG' || n.matches('.wd,.formula') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT) })
  const r = document.createRange()
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    let rects: DOMRect[]
    if (n instanceof HTMLElement) rects = [n.getBoundingClientRect()]
    else { r.selectNodeContents(n); rects = [...r.getClientRects()] }
    for (const q of rects) {
      if (!q.height) continue
      const l = out.at(-1)
      if (l && q.top < l.bottom - Math.min(q.height, l.bottom - l.top) / 2) { l.top = Math.min(l.top, q.top); l.bottom = Math.max(l.bottom, q.bottom); continue }
      let at = 0
      if (!(n instanceof HTMLElement)) {
        // The first letter of this line.
        let a = 0, b = (n as Text).length
        while (a < b) { const m = (a + b) >> 1; r.setStart(n, m); r.setEnd(n, m + 1); const t = r.getBoundingClientRect(); if ((t.top + t.bottom) / 2 >= q.top) b = m; else a = m + 1 }
        at = a
      }
      out.push({ top: q.top, bottom: q.bottom, node: n, at })
    }
  }
  return out
}

/** Measures the page as it is drawn, and says where the gaps between sheets belong. `foot` says how high a footnote is. */
export function paginate(view: EditorView, word: Docx, sheet: HTMLElement, wide: number, { room, jump }: Room, foot: (id: string) => number = () => 0): { set: DecorationSet; leaves: Leaf[]; pages: number; k: number } {
  const doc = view.state.doc, gaps: Decoration[] = [], leaves: Leaf[] = [], keys: string[] = []
  doc.forEach((n) => { if (n.attrs.sect !== null && n.attrs.sect !== undefined) keys.push(String(n.attrs.sect)) })
  keys.push(LAST)
  // Words in columns are measured as one long column, without any gaps.
  const linear = keys.some((q) => word.section(q).cols.length > 1)
  view.dom.classList.toggle('linear', linear)
  const box = view.dom.getBoundingClientRect(), k = box.width / wide || 1, paper = sheet.getBoundingClientRect()
  // Gaps already on the page are taken out again, so the count starts from the words alone.
  const old = linear ? [] : [...view.dom.querySelectorAll<HTMLElement>('.sheetgap')].map((g) => { const r = g.getBoundingClientRect(); return { at: r.top, h: r.height / k } })
  const y = (v: number) => (v - box.top) / k - old.reduce((s, g) => s + (g.at < v - 0.5 ? g.h : 0), 0)
  // Where each footnote is mentioned. Its words need room on the same sheet.
  const feet = [...view.dom.querySelectorAll<HTMLElement>('[data-foot^=f]')].map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.foot!, y: y((r.top + r.bottom) / 2), h: foot(e.dataset.foot!) } })
  const need = (from: number, to: number) => { let n = 0; for (const f of feet) if (f.y >= from - 1 && f.y < to) n += f.h; return n ? n + RULE : 0 }
  // Where in the sheet these columns begin, which one it is, how tall the tallest is, and how tall they are to be where they end evenly.
  let base = 0, col = 0, tall = 0, even = 0
  const lim = () => (even && col < info.cols.length - 1 ? Math.min(even, room - base) : room - base)
  const over = (low: number) => low - start + need(start, low) > lim() + 1
  const X = () => (info.cols.length > 1 ? info.cols[col]?.x ?? 0 : 0)
  /** Evens out the columns of a part that others follow on the same sheet. */
  const level = (from: number) => { const next = keys[sect + 1]; even = info.cols.length > 1 && next && word.section(next).type === 'continuous' ? (ends[sect] - from) / info.cols.length + 8 : 0 }
  const ends: number[] = []
  if (linear) doc.forEach((n, off) => { if (n.attrs.sect !== null && n.attrs.sect !== undefined) { const d = view.nodeDOM(off) as HTMLElement | null; ends.push(d?.getBoundingClientRect ? y(d.getBoundingClientRect().bottom) : 0) } })
  let sect = 0, info = word.section(keys[0]), start = 0, page = 1, no = info.start ?? 1, nth = 0, force = false
  const starts = [0]
  leaves.push({ sect: keys[0], nth, no })
  /** A gap in front of `pos`: to the next column when there is one, or else to the next sheet. */
  const breakAt = (pos: number, top: number, kind: 'block' | 'line' | 'row', at?: DOMRect, sheet = false, heads: HTMLElement[] = []) => {
    if (!sheet && kind !== 'row' && col < info.cols.length - 1) {
      const up = Math.round((top - start) * 10) / 10
      tall = Math.max(tall, up)
      gaps.push(Decoration.widget(pos, () => h(kind === 'line' ? 'span' : 'div', { class: 'sheetgap', contenteditable: 'false', style: `height:1px;margin-top:${-up - 1}px` }), { side: -1, ignoreSelection: true, key: `col${pos}-${Math.round(up)}` }))
      start = top; col++; return
    }
    const left = Math.max(0, Math.round((room - base - (top - start)) * 10) / 10), out = at ? (at.left - paper.left) / k + (kind === 'line' ? shift : 0) : null
    const band = () => h('i', { class: 'band', style: out === null ? null : `left:${-out}px;right:auto;width:${paper.width / k}px` })
    gaps.push(Decoration.widget(pos, () => kind === 'row' ? h('tr', { class: 'sheetgap', contenteditable: 'false' }, h('td', { colspan: '99', style: `height:${left + jump}px;border:0;padding:0` }, band())) : h(kind === 'line' ? 'span' : 'div', { class: 'sheetgap', contenteditable: 'false', style: `height:${left + jump}px` }, band()), { side: -1, ignoreSelection: true, key: `${kind}${pos}-${Math.round(left)}` }))
    const high = heads.reduce((a, r) => a + r.getBoundingClientRect().height / k, 0)
    // The first rows of a table come again on every sheet when it says so.
    heads.forEach((r, i) => gaps.push(Decoration.widget(pos, () => { const c = r.cloneNode(true) as HTMLElement; c.classList.add('sheetgap', 'again'); c.contentEditable = 'false'; return c }, { side: -1, ignoreSelection: true, key: `head${pos}-${i}-${Math.round(high)}` })))
    base = 0; col = 0; tall = 0; start = top - high; if (even) level(top); page++; nth++; no++; starts.push(top)
    leaves.push({ sect: keys[sect], nth, no })
  }
  const run = (bottom: number) => { while (bottom - start > room + 1) { start += room; page++; nth++; no++ } } // longer than any sheet
  let shift = 0 // how far right the paragraph at hand stands
  let held: { off: number; top: number }[] = [] // headings and the like, which go along with what follows
  /** One paragraph, table or other block, at the top of the text or in the only cell of a row that needs the room. */
  const flow = (n: Node, off: number, d: HTMLElement, first: boolean, inner?: DOMRect) => {
    const r = d.getBoundingClientRect(), top = y(r.top), a = n.attrs as ParaAttrs, para = n.type.name === 'paragraph'
    const pad = para ? parseFloat(getComputedStyle(d).paddingBottom) || 0 : 0, bottom = y(r.bottom) - pad
    if ((force || (para && a.brk && !inner)) && !first) { breakAt(off, top, 'block', inner, true); held.length = 0 }
    force = false
    if (!inner && linear && !first) region(off, top)
    shift = X()
    const next = para && !inner && word.holds(a, 'keepNext')
    // A page break inside a paragraph sends the rest of the paragraph to the next sheet.
    if (para) n.forEach((c, at) => {
      if (c.type.name !== 'newpage') return
      const pos = off + 1 + at + c.nodeSize
      if (at + c.nodeSize >= n.content.size) { force = true; return }
      const e = view.nodeDOM(pos - 1) as HTMLElement | null
      if (e?.getBoundingClientRect) breakAt(pos, y(e.getBoundingClientRect().bottom), 'line', r, !c.attrs.col || col >= info.cols.length - 1)
    })
    const was = { col, at: gaps.length }
    if (over(bottom)) {
      const push = () => { const from = !inner && held[0] && held[0].top > start + 1 ? held[0] : { off, top }; if (from.top > start + 1) breakAt(from.off, from.top, 'block', inner) }
      const rows = n.type.name === 'table' ? [...d.querySelectorAll<HTMLElement>(':scope > tbody > tr:not(.sheetgap), :scope > table > tbody > tr:not(.sheetgap)')] : []
      if (rows.length) {
        let at = off + 1, hh = 0
        while (hh < n.childCount - 1 && hh < rows.length && word.head(n.child(hh).attrs.x)) hh++
        n.forEach((row, _, i) => {
          const q = rows[i]?.getBoundingClientRect()
          if (q && over(y(q.bottom))) {
            // A row goes on on the next sheet when a single cell of it is what is too long.
            const cells = [...rows[i].children].filter((c): c is HTMLElement => c instanceof HTMLElement && !c.classList.contains('sheetgap')), ends = cells.map((c) => { const e = [...c.children].filter((x) => !x.classList.contains('sheetgap')).at(-1); return e ? y(e.getBoundingClientRect().bottom) : 0 })
            const long = ends.map((e, j) => (over(e) ? j : -1)).filter((j) => j >= 0), one = long.length === 1 && row.childCount === cells.length && row.child(long[0]).attrs.rowspan === 1 && !word.whole(row.attrs.x) ? long[0] : -1
            const head = one >= 0 ? (() => { const e = cells[one].querySelector<HTMLElement>('p'), l = e && linesOf(e)[0]; return l ? y(l.bottom) : Infinity })() : Infinity
            if (one >= 0 && !over(head + 24)) {
              let p = at + 1; for (let j = 0; j < one; j++) p += row.child(j).nodeSize
              const box = cells[one].getBoundingClientRect(), cell = row.child(one); p += 1
              cell.forEach((b, o) => { const e = view.nodeDOM(p + o) as HTMLElement | null; if (e?.getBoundingClientRect) flow(b, p + o, e, false, new DOMRect(box.left + parseFloat(getComputedStyle(cells[one]).paddingLeft) * k, box.top, box.width, box.height)) })
            } else {
              if (!i) push(); else if (y(q.top) > start + 1) breakAt(at, y(q.top), 'row', d.getBoundingClientRect(), true, i > hh ? rows.slice(0, hh) : [])
              run(y(q.bottom))
            }
          }
          at += row.nodeSize
        })
      } else if (para && n.content.size && !(word.holds(a, 'keepLines') && bottom - top <= room)) {
        const ls = linesOf(d), edge = (i: number) => (i ? (y(ls[i - 1].bottom) + y(ls[i].top)) / 2 : top)
        let from = 0
        for (let i = 0; i < ls.length; i++) {
          const low = i < ls.length - 1 ? edge(i + 1) : bottom
          if (!over(low)) continue
          // Never one line alone at the foot of a sheet, or at the head of the next.
          let c = i === ls.length - 1 && ls.length - from > 2 ? i - 1 : i
          if (from === 0 && c <= 1 && top > start + 1) c = 0
          if (c === from && c !== 0) { run(low); continue }
          if (c === 0) { if (top <= start + 1) { run(low); continue } push(); i = -1; continue }
          breakAt(view.posAtDOM(ls[c].node instanceof HTMLElement ? ls[c].node.parentNode! : ls[c].node, ls[c].node instanceof HTMLElement ? [...ls[c].node.parentNode!.childNodes].indexOf(ls[c].node as ChildNode) : ls[c].at), edge(c), 'line', r)
          from = c; i = c - 1
        }
      } else { push(); run(bottom) }
    }
    if (inner) return
    if (linear) side(n, off, was)
    if (next) held.push({ off, top }); else held = []
    if (a.sect !== null && a.sect !== undefined && keys[sect + 1]) {
      const cols = info.cols.length
      sect++; info = word.section(keys[sect]); turn = cols > 1 || info.cols.length > 1
      if (info.type !== 'continuous') { force = true; nth = -1; if (info.start !== null) no = info.start - 1 }
    }
  }
  let turn = info.cols.length > 1
  /** Columns begin or end in the middle of a sheet: what follows starts under the tallest of them. */
  const region = (off: number, top: number) => {
    if (!turn) return
    turn = false
    const here = top - start, most = Math.max(tall, here)
    if (most > here + 0.5) gaps.push(Decoration.widget(off, () => h('div', { class: 'sheetgap', contenteditable: 'false', style: `height:${most - here}px` }), { side: -1, ignoreSelection: true, key: `under${off}-${Math.round(most - here)}` }))
    base += most; start = top; col = 0; tall = 0; level(top)
  }
  /** Puts a block into its column: its width, and how far right it goes. What follows a break inside of it goes to the next. */
  const side = (n: Node, off: number, was: { col: number; at: number }) => {
    const cols = colsAt
    if (cols.length < 2) return
    const cuts = gaps.slice(was.at).filter((g) => /^(col|line)/.test((g.spec as { key: string }).key) && g.from > off).map((g) => ({ at: g.from, col: /^col/.test((g.spec as { key: string }).key) }))
    const moved = gaps.slice(was.at).some((g) => g.from <= off && /^(col|block)/.test((g.spec as { key: string }).key))
    let c = was.col; if (moved) c = gaps.slice(was.at).filter((g) => g.from <= off).reduce((a, g) => (/^col/.test((g.spec as { key: string }).key) ? a + 1 : /^block/.test((g.spec as { key: string }).key) ? 0 : a), was.col)
    const x0 = cols[c]?.x ?? 0, w = cols[c]?.w ?? cols[0].w
    gaps.push(Decoration.node(off, off + n.nodeSize, { class: 'incol', style: `${n.type.name === 'table' ? '' : `width:${w}px;`}left:${x0}px` }, { key: `in${off}-${Math.round(x0)}-${Math.round(w)}` }))
    for (const [i, q] of cuts.entries()) { c = q.col ? c + 1 : 0; const dx = (cols[c]?.x ?? 0) - x0; if (dx) gaps.push(Decoration.inline(q.at, cuts[i + 1]?.at ?? off + n.nodeSize - 1, { class: 'incol', style: `left:${dx}px` }, { key: `on${q.at}-${Math.round(dx)}` })) }
  }
  let colsAt = info.cols
  level(0)
  doc.forEach((n, off) => { colsAt = info.cols; const d = view.nodeDOM(off) as HTMLElement | null; if (d?.getBoundingClientRect) flow(n, off, d, off === 0) })
  for (const [i, l] of leaves.entries()) l.feet = feet.filter((f) => f.y >= starts[i] - 1 && (starts[i + 1] === undefined || f.y < starts[i + 1] - 1)).map((f) => f.id)
  view.dom.classList.remove('linear')
  return { set: DecorationSet.create(doc, gaps), leaves, pages: page, k }
}

/** The header or footer a sheet shows, looking back through the sections as Word does. */
export function edgeOf(e: Edges, keys: string[], leaf: Leaf, kind: 'header' | 'footer'): { part: string | null; type: string } {
  const type = leaf.nth === 0 && e.first[leaf.sect] ? 'first' : e.even && leaf.no % 2 === 0 ? 'even' : 'default'
  for (let i = keys.indexOf(leaf.sect); i >= 0; i--) { const p = e.refs[keys[i]]?.[kind]?.[type]; if (p) return { part: p, type } }
  return { part: null, type }
}
