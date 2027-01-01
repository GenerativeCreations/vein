/** Tracked changes: what is typed is marked as added, what is deleted stays and is marked as deleted. */
import { EditorState, TextSelection, type Selection, type Transaction } from 'prosemirror-state'
import { ReplaceStep, ReplaceAroundStep, AddMarkStep, RemoveMarkStep } from 'prosemirror-transform'
import type { Slice } from 'prosemirror-model'
import { schema, fmtOf, layoutOf, PLAIN, type Fmt, type Node, type ParaAttrs, type Trace } from './schema'

/** A transaction with this on it is taken as it is. */
export const AS_IS = 'as-is'
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export const nowIs = () => { const d = new Date(); return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) + ':00Z' } // Word writes local time and calls it Z

const cellEnd = (doc: Node, pos: number, n: Node) => { const $p = doc.resolve(pos); return $p.index() === $p.parent.childCount - 1 && ($p.depth === 0 || /cell/i.test($p.parent.type.name) || pos + n.nodeSize >= doc.content.size) }

/** Typed text is not part of the tracked change it happens to stand in, unless it is tracked itself. */
export function plain(tr: Transaction) {
  const n = tr.steps.length, stored = tr.storedMarks
  for (let i = 0; i < n; i++) {
    const s = tr.steps[i]
    if (!(s instanceof ReplaceStep) || !s.slice.size) continue
    const m = tr.mapping.slice(i + 1), a = m.map(s.from, -1), b = m.map(s.from + s.slice.size, 1)
    for (const k of ['ins', 'del']) if (tr.doc.rangeHasMark(a, b, schema.marks[k])) tr.removeMark(a, b, schema.marks[k])
  }
  if (stored) tr.setStoredMarks(stored.filter((m) => m.type.name !== 'ins' && m.type.name !== 'del'))
}

/** Rewrites what a transaction did as tracked changes of `who`. */
export function tracked(tr: Transaction, before: Selection, who: string) {
  const when = nowIs(), n = tr.steps.length, stored = tr.storedMarks
  const cuts: { i: number; at: number; to: number; slice: Slice }[] = [], fresh: { i: number; a: number; b: number }[] = []
  const looks: { i: number; a: number; b: number; was: Fmt }[] = [], lays: { i: number; at: number; was: ParaAttrs }[] = []
  const on = (i: number, p: number, side: -1 | 1) => tr.mapping.slice(i + 1).map(p, side)
  for (let i = 0; i < n; i++) {
    const s = tr.steps[i], doc = tr.docs[i]
    if (s instanceof ReplaceStep) {
      if (doc.resolve(s.from).parent.type.name === 'table_row' || doc.resolve(s.to).parent.type.name === 'table_row') continue // columns and merged cells are not tracked, as in most of Word
      if (s.to > s.from && !fresh.some((f) => { const m = tr.mapping.slice(f.i + 1, i); return m.map(f.a, -1) <= s.from && m.map(f.b, 1) >= s.to })) cuts.push({ i, at: s.from, to: s.to, slice: doc.slice(s.from, s.to) })
      if (s.slice.size) fresh.push({ i, a: s.from, b: s.from + s.slice.size })
    } else if (s instanceof ReplaceAroundStep) {
      const p = doc.nodeAt(s.from)
      if (p?.type.name === 'paragraph' && s.gapFrom === s.from + 1 && s.gapTo === s.to - 1 && s.to === s.from + p.nodeSize) lays.push({ i, at: s.from, was: p.attrs as ParaAttrs })
    } else if ((s instanceof AddMarkStep || s instanceof RemoveMarkStep) && s.mark.type.name === 'fmt') doc.nodesBetween(s.from, s.to, (c, pos) => { if (c.isInline) looks.push({ i, a: Math.max(pos, s.from), b: Math.min(pos + c.nodeSize, s.to), was: fmtOf(c) }) })
  }
  const mine = (m: { attrs: Record<string, unknown> } | undefined | null) => m?.attrs.who === who
  // ---- added
  for (const f of fresh) {
    const a = on(f.i, f.a, -1), b = on(f.i, f.b, 1)
    if (b <= a) continue
    const near = tr.doc.resolve(a).nodeBefore?.marks.find((m) => m.type.name === 'ins')
    const mark = near && mine(near) && near.attrs.x === null && Date.parse(when) - Date.parse(near.attrs.when) < 600000 ? near : schema.marks.ins.create({ who, when })
    if (tr.doc.rangeHasMark(a, b, schema.marks.del)) tr.removeMark(a, b, schema.marks.del)
    tr.removeMark(a, b, schema.marks.ins).removeMark(a, b, schema.marks.chg).addMark(a, b, mark)
    const set: [number, Node][] = []
    tr.doc.nodesBetween(a, b, (c, pos) => {
      if (c.type.name === 'table_row' && pos >= a && pos + c.nodeSize <= b) { set.push([pos, c]); return false }
      const end = pos + c.nodeSize - 1
      if (c.type.name === 'paragraph' && end >= a && end < b && !cellEnd(tr.doc, pos, c)) set.push([pos, c])
      return true
    })
    for (const [pos, c] of set) tr.setNodeMarkup(pos, null, { ...c.attrs, pm: { kind: 'ins', who, when } })
  }
  // ---- the look
  for (const l of looks) {
    const a = on(l.i, l.a, 1), b = on(l.i, l.b, -1)
    if (b <= a) continue
    const put: [number, number, Node][] = []
    tr.doc.nodesBetween(a, b, (c, pos) => { if (c.isInline && !c.marks.some((m) => m.type.name === 'ins' && mine(m))) put.push([Math.max(a, pos), Math.min(b, pos + c.nodeSize), c]) })
    for (const [x, y, c] of put) {
      const old = c.marks.find((m) => m.type.name === 'chg')
      if (!old && !same(fmtOf(c), l.was)) tr.addMark(x, y, schema.marks.chg.create({ who, when, was: l.was }))
      else if (old && same({ ...fmtOf(c), x: 0 }, { ...old.attrs.was, x: 0 })) tr.removeMark(x, y, old)
    }
  }
  for (const l of lays) {
    const at = on(l.i, l.at, 1), p = tr.doc.nodeAt(at)
    if (p?.type.name !== 'paragraph') continue
    const was = layoutOf(p.attrs.chg?.was ?? l.was), is = layoutOf(p.attrs as ParaAttrs)
    if (same(was, is)) { if (p.attrs.chg) tr.setNodeMarkup(at, null, { ...p.attrs, chg: null }) }
    else if (!p.attrs.chg && !(p.attrs.pm?.kind === 'ins' && p.attrs.pm.who === who)) tr.setNodeMarkup(at, null, { ...p.attrs, chg: { who, when, was, x: null } })
  }
  // ---- deleted
  let first: number | null = null
  for (const c of cuts) {
    const at = on(c.i, c.at, -1)
    try { tr.step(new ReplaceStep(at, at, c.slice)) } catch { continue }
    const mark = schema.marks.del.create({ who, when }), a = at, b = at + c.slice.size, gone: { at: number; go(): void }[] = [], set: [number, Record<string, unknown>][] = []
    const dropped = (pos: number) => gone.some((g) => g.at === pos)
    tr.doc.nodesBetween(a, b, (k, pos) => {
      if (k.isInline) {
        const x = Math.max(a, pos), y = Math.min(b, pos + k.nodeSize)
        if (x >= y) return false
        if (k.marks.some((m) => m.type.name === 'ins' && mine(m))) gone.push({ at: x, go: () => tr.delete(x, y) })
        return false
      }
      const end = pos + k.nodeSize - 1, whole = pos >= a && end < b
      if (k.type.name === 'table_row' && whole) {
        if (k.attrs.pm?.kind === 'ins' && k.attrs.pm.who === who) { gone.push({ at: pos, go: () => tr.delete(pos, pos + k.nodeSize) }); return false }
        if (!k.attrs.pm) set.push([pos, { ...k.attrs, pm: { kind: 'del', who, when } }])
      } else if (k.type.name === 'paragraph' && end >= a && end < b && !cellEnd(tr.doc, pos, k)) {
        const pm = k.attrs.pm as Trace | null
        if (pm?.kind === 'ins' && pm.who === who) gone.push({ at: end, go: () => { const p = tr.doc.nodeAt(pos)!, next = tr.doc.nodeAt(pos + p.nodeSize); if (next?.type.name === 'paragraph') { tr.join(pos + p.nodeSize); tr.setNodeMarkup(pos, null, { ...(p.content.size ? p.attrs : next.attrs), pm: next.attrs.pm, sect: next.attrs.sect }) } } })
        else if (!pm) set.push([pos, { ...k.attrs, pm: { kind: 'del', who, when } }])
      } else if (whole && /^(kept|rule|code)$/.test(k.type.name) && !dropped(pos)) { gone.push({ at: pos, go: () => tr.delete(pos, pos + k.nodeSize) }); return false }
      return true
    })
    // Marks and attributes move nothing, so they come before anything is taken out.
    const keep: [number, number][] = []
    tr.doc.nodesBetween(a, b, (k, pos) => { if (k.isInline && !k.marks.some((m) => m.type.name === 'del')) keep.push([Math.max(a, pos), Math.min(b, pos + k.nodeSize)]) })
    for (const [x, y] of keep) if (x < y) tr.addMark(x, y, mark)
    for (const [pos, attrs] of set) tr.setNodeMarkup(pos, null, attrs)
    for (const g of gone.sort((x, y) => y.at - x.at)) g.go()
    first = first === null ? at : Math.min(first, at)
  }
  // After Backspace the cursor stands before what was struck out, after Delete behind it.
  if (first !== null && !fresh.length && (!before.empty || cuts.some((c) => c.to === before.head))) tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(first, tr.doc.content.size)), -1))
  if (stored) tr.setStoredMarks(stored)
}

export interface Change { from: number; to: number; kind: 'added' | 'deleted' | 'look' | 'layout'; who: string; when: string; text: string }
/** Every tracked change, in the order of the page. Neighbours of the same kind and person are one. */
export function changes(doc: Node): Change[] {
  const out: Change[] = []
  const put = (from: number, to: number, kind: Change['kind'], who: string, when: string, text: string) => {
    for (let i = out.length - 1; i >= 0 && i > out.length - 5; i--) { const o = out[i]; if (o.kind === kind && o.who === who && o.to === from) { o.to = to; o.text += text; return } }
    out.push({ from, to, kind, who, when, text })
  }
  const word = (k: string) => (k === 'ins' ? 'added' : 'deleted')
  doc.descendants((n, pos) => {
    if (n.type.name === 'table_row' && n.attrs.pm) { put(pos, pos + n.nodeSize, word(n.attrs.pm.kind), n.attrs.pm.who, n.attrs.pm.when, n.textBetween(0, n.content.size, ' ') + ' '); return false }
    if (!n.isTextblock) return true
    if (n.attrs.chg) put(pos, pos + 1, 'layout', n.attrs.chg.who, n.attrs.chg.when, n.textContent.slice(0, 80))
    n.forEach((c, off) => {
      const a = pos + 1 + off, text = c.isText ? c.text! : c.type.name === 'br' ? '\n' : c.type.name === 'image' ? '[picture]' : c.attrs.label ?? ''
      for (const m of c.marks) if (m.type.name === 'ins' || m.type.name === 'del' || m.type.name === 'chg') put(a, a + c.nodeSize, m.type.name === 'chg' ? 'look' : word(m.type.name), m.attrs.who, m.attrs.when, text)
    })
    if (n.attrs.pm) { const e = pos + n.nodeSize - 1; put(e, e + 2, word(n.attrs.pm.kind), n.attrs.pm.who, n.attrs.pm.when, '\n') }
    return false
  })
  return out
}

/** Accepting keeps what was added and drops what was struck out. Rejecting does the opposite. */
export function settle(tr: Transaction, yes: boolean, from = 0, to = tr.doc.content.size + 1): Transaction {
  const doc = tr.doc, ops: { at: number; go(): void }[] = [], M = schema.marks, stays = (k: string) => (k === 'ins') === yes
  doc.nodesBetween(Math.min(from, doc.content.size), Math.min(to, doc.content.size), (n, pos, parent) => {
    if (n.isInline) {
      const a = Math.max(pos, from), b = Math.min(pos + n.nodeSize, to)
      if (a >= b) return false
      let cut = false
      for (const m of n.marks) {
        if (m.type === M.ins || m.type === M.del) { if (stays(m.type.name)) tr.removeMark(a, b, m); else cut = true }
        if (m.type === M.chg) { tr.removeMark(a, b, m); if (!yes) { tr.removeMark(a, b, M.fmt); if (!same(m.attrs.was, PLAIN)) tr.addMark(a, b, M.fmt.create(m.attrs.was)) } }
      }
      if (cut) ops.push({ at: a, go: () => tr.delete(a, b) })
      return false
    }
    if (n.type.name === 'table_row' && n.attrs.pm && pos >= from && pos < to) {
      if (stays(n.attrs.pm.kind)) tr.setNodeMarkup(pos, null, { ...n.attrs, pm: null })
      else { ops.push({ at: pos, go: () => { const $p = tr.doc.resolve(pos); if ($p.parent.childCount === 1) { const at = $p.before(); if (tr.doc.childCount > 1) tr.delete(at, at + $p.parent.nodeSize); else tr.replaceWith(at, at + $p.parent.nodeSize, schema.nodes.paragraph.create()) } else tr.delete(pos, pos + tr.doc.nodeAt(pos)!.nodeSize) } }); return false }
    }
    if (n.type.name === 'paragraph') {
      const end = pos + n.nodeSize - 1, attrs = { ...n.attrs }
      let touch = false, join = false
      if (n.attrs.chg && pos < to && (from <= pos || from > pos)) { if (!yes) Object.assign(attrs, n.attrs.chg.was); attrs.chg = null; touch = true }
      if (n.attrs.pm && end >= from && end < to) { if (stays(n.attrs.pm.kind)) { attrs.pm = null; touch = true } else join = true }
      if (touch) tr.setNodeMarkup(pos, null, attrs)
      if (join) {
        let left = 0
        n.forEach((c, off) => { const a = pos + 1 + off; if (!c.marks.some((m) => (m.type === M.ins || m.type === M.del) && !stays(m.type.name)) || a < from || a + c.nodeSize > to) left += c.nodeSize })
        const last = parent && parent.lastChild === n
        ops.push({ at: end, go: () => {
          const p = tr.doc.nodeAt(pos)!, next = last ? null : tr.doc.nodeAt(pos + p.nodeSize)
          if (next?.type.name === 'paragraph') { tr.join(pos + p.nodeSize); tr.setNodeMarkup(pos, null, left ? { ...p.attrs, pm: next.attrs.pm, sect: next.attrs.sect } : next.attrs) }
          else if (!left && next) tr.delete(pos, pos + p.nodeSize)
          else tr.setNodeMarkup(pos, null, { ...p.attrs, pm: null })
        } })
      }
    }
    return true
  })
  // From the end to the start, so nothing that still has to be done moves.
  for (const o of ops.sort((a, b) => b.at - a.at)) o.go()
  return tr.setMeta(AS_IS, true)
}
/** The document as it reads when every change is accepted. */
export const finished = (doc: Node): Node => (changes(doc).length ? settle(EditorState.create({ doc }).tr, true).doc : doc)
