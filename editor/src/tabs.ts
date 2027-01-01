/** Tab stops: the dots and the page numbers of a table of contents, and the left, middle and right of a header. */
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'
import type { Docx, Stop } from './docx'
import type { ParaAttrs } from './schema'

const PT = 96 / 72
/** How wide each tab of a paragraph is, from how wide the words between them are. `words[0]` comes before the first tab. */
export function tabWidths(words: number[], stops: Stop[], from: number, far: (string | null)[] = [], wide = 0): { w: number; lead: string }[] {
  let x = from + words[0]
  return words.slice(1).map((next, i) => {
    if (far[i]) { const at = far[i] === 'right' ? wide - next - 0.75 : far[i] === 'center' ? (wide - next) / 2 : 0, w = Math.max(1, at - x); x += w + next; return { w, lead: '' } }
    const s = stops.find((t) => t.at > x + 0.5), at = s?.at ?? (Math.floor(x / 36 + 0.02) + 1) * 36
    const w = Math.max(1, at - x - (s?.kind === 'right' ? next + 0.4 : s?.kind === 'center' ? next / 2 : 0))
    x += w + next
    return { w, lead: s?.lead ?? '' }
  })
}
const css = (t: { w: number; lead: string }) => `width:${Math.round(t.w * PT * 10) / 10}px` + (t.lead ? `;border-bottom:1.5px ${t.lead === 'dot' || t.lead === 'middleDot' ? 'dotted' : t.lead === 'hyphen' ? 'dashed' : 'solid'} currentColor` : '')
const start = (a: ParaAttrs, word: Docx) => { const s = word.styles.get(a.style || word.normal)?.para; return (a.left ?? s?.left ?? 0) + (a.first ?? s?.first ?? 0) }
function widthOf(a: Node, i: number, b: Node, j: number, k: number): number {
  const r = document.createRange()
  r.setStart(a, i); r.setEnd(b, j)
  const rows = [...r.getClientRects()].filter((q) => q.width)
  if (!rows.length) return 0
  const y = rows[0].top + rows[0].height / 2, one = rows.filter((q) => q.top < y && q.bottom > y)
  return (Math.max(...one.map((q) => q.right)) - Math.min(...one.map((q) => q.left))) / k / PT
}

export function tabSet(view: EditorView, word: Docx, k: number): DecorationSet {
  const out: Decoration[] = []
  view.state.doc.descendants((n, pos) => {
    if (n.type.name !== 'paragraph') return !n.isTextblock
    const text = n.textBetween(0, n.content.size, undefined, '\ufffc')
    if (!text.includes('\t')) return false
    const stops = word.stops(n.attrs as ParaAttrs)
    const far: (string | null)[] = []; n.forEach((c) => { if (c.isText) for (const _ of c.text!.matchAll(/\t/g)) { void _; far.push((c.marks.find((m) => m.type.name === 'ptab')?.attrs.to as string) ?? null) } })
    if (!stops.length && !far.some(Boolean)) return false
    const at = [...text.matchAll(/\t/g)].map((m) => m.index), ends = [-1, ...at, text.length]
    const words = ends.slice(1).map((e, i) => { if (e <= ends[i] + 1) return 0; const a = view.domAtPos(pos + 2 + ends[i], 1), b = view.domAtPos(pos + 1 + e, -1); return widthOf(a.node, a.offset, b.node, b.offset, k) })
    for (const [i, t] of tabWidths(words, stops, start(n.attrs as ParaAttrs, word), far, word.paper.w - word.paper.left - word.paper.right).entries()) out.push(Decoration.inline(pos + 1 + at[i], pos + 2 + at[i], { class: 'tab', style: css(t) }))
    return false
  })
  return DecorationSet.create(view.state.doc, out)
}
/** The same for a header or footer that is only shown. */
export function tabDom(root: HTMLElement, paras: ParaAttrs[], word: Docx, k: number) {
  for (const [i, p] of [...root.querySelectorAll('p')].entries()) {
    const stops = paras[i] ? word.stops(paras[i]) : []
    if ((!stops.length && !p.querySelector('[data-ptab]')) || !p.textContent!.includes('\t')) continue
    const tabs: HTMLElement[] = [], walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), all: Text[] = []
    while (walk.nextNode()) all.push(walk.currentNode as Text)
    for (let t of all) for (let j = t.data.indexOf('\t'); j >= 0; j = t.data.indexOf('\t')) { const tab = t.splitText(j), rest = tab.splitText(1), s = document.createElement('span'); s.className = 'tab'; tab.replaceWith(s); s.append(tab); tabs.push(s); t = rest }
    const mark = (q: HTMLElement, after: boolean) => { const s = q.closest('[data-ptab]') ?? q; const at = [...s.parentNode!.childNodes].indexOf(s); return [s.parentNode!, at + (after ? 1 : 0)] as const }
    const words = [...tabs, null].map((s, j) => { const a = j ? mark(tabs[j - 1], true) : ([p, 0] as const), b = s ? mark(s, false) : ([p, p.childNodes.length] as const); return widthOf(a[0], a[1], b[0], b[1], k) })
    for (const [j, t] of tabWidths(words, stops, start(paras[i], word), tabs.map((s) => (s.closest('[data-ptab]') as HTMLElement | null)?.dataset.ptab ?? null), word.paper.w - word.paper.left - word.paper.right).entries()) tabs[j].style.cssText = css(t)
  }
}
