/** The panel beside the page with its comments and tracked changes, in the order they stand on the page. */
import { h, icon } from './kit'
import { dated, inkOf, type Note } from './schema'
import type { Change } from './track'

type Spot = { from: number; to: number; text: string }
export interface Hands { go(from: number, to: number): void; settle(yes: boolean, c?: Change): void; comment(id: string, what: 'reply' | 'edit' | 'done' | 'delete'): void }
const WORD = { added: 'Added', deleted: 'Deleted', look: 'Formatted', layout: 'Paragraph changed' }

export function reviewPanel(hands: Hands) {
  const count = h('span'), list = h('div', { class: 'cards' })
  const b = (id: string, title: string, go: () => void) => h('button', { class: 't', title, 'aria-label': title, onmousedown: (e: Event) => e.preventDefault(), onclick: (e: Event) => { e.stopPropagation(); go() } }, icon(id))
  const all = h('span', { style: 'display:contents' }, b('check', 'Accept all changes', () => hands.settle(true)), b('close', 'Reject all changes', () => hands.settle(false)))
  const el = h('div', { class: 'list review' }, h('div', { class: 'head' }, count, all), list)
  let said = '', cards: { from: number; to: number; e: HTMLElement }[] = []
  const face = (who: string, what: string, when: string, ...tools: HTMLElement[]) => h('div', { class: 'who' }, h('span', { class: 'grow' }, h('b', { style: `color:${inkOf(who)}` }, who || 'Someone'), h('span', {}, [what, dated(when)].filter(Boolean).join(' · '))), ...tools)
  const one = (n: Note, root: boolean) => h('div', { class: root ? 'note1' : 'note1 reply' },
    face(n.who, '', n.when, ...(root ? [b('reply', 'Reply', () => hands.comment(n.id, 'reply')), b('check', n.done ? 'Open again' : 'Resolve', () => hands.comment(n.id, 'done'))] : []), b('pen', 'Change', () => hands.comment(n.id, 'edit')), b('delete', root ? 'Delete comment' : 'Delete reply', () => hands.comment(n.id, 'delete'))),
    h('p', {}, n.text))
  return {
    el,
    go(c: { from: number; to: number }) { hands.go(c.from, c.to) },
    show(notes: Note[], spots: Map<string, Spot>, changes: Change[], at: number, watch: boolean) {
      const roots = notes.filter((n) => !n.parent && (spots.has(n.id) || n.x !== null))
      const sig = JSON.stringify([notes, [...spots].map(([k, v]) => [k, v.from, v.to]), changes.slice(0, 300)])
      if (sig !== said) {
        said = sig
        const items: { from: number; to: number; e: HTMLElement }[] = []
        for (const n of roots) {
          const s = spots.get(n.id) ?? { from: 0, to: 0, text: '' }
          items.push({ ...s, e: h('div', { class: 'card' + (n.done ? ' done' : ''), onclick: () => { if (s.to) hands.go(s.from, s.to) } }, s.text && h('q', {}, s.text.slice(0, 120)), one(n, true), ...notes.filter((r) => r.parent === n.id).map((r) => one(r, false))) })
        }
        for (const c of changes.slice(0, 300)) items.push({ from: c.from, to: c.to, e: h('div', { class: 'card', onclick: () => hands.go(c.from, c.to) }, face(c.who, WORD[c.kind], c.when, b('check', 'Accept', () => hands.settle(true, c)), b('close', 'Reject', () => hands.settle(false, c))), h('p', { class: c.kind === 'deleted' ? 'gone' : '' }, c.text.trim() ? c.text.slice(0, 200) : 'New line')) })
        items.sort((x, y) => x.from - y.from)
        cards = items
        list.replaceChildren(...items.map((i) => i.e))
        if (changes.length > 300) list.append(h('p', {}, `And ${changes.length - 300} more changes further down.`))
        const c = roots.length, d = changes.length
        count.textContent = [c && `${c} ${c === 1 ? 'comment' : 'comments'}`, d && `${d} ${d === 1 ? 'change' : 'changes'}`].filter(Boolean).join(', ')
        all.hidden = !d; all.style.display = d ? 'contents' : 'none'
      }
      const here = cards.filter((c) => at >= c.from && at <= c.to).sort((x, y) => x.to - x.from - (y.to - y.from))[0]
      for (const c of cards) c.e.classList.toggle('on', c === here)
      if (here && watch) here.e.scrollIntoView({ block: 'nearest' })
    },
  }
}
