/** Typing in a shape of a drawing: the words lie over the shape in the same place and look, and each change goes into the file. */
import { h } from './kit'
import { boxCss, letter, paragraphs, para, PX, wordsAt } from './visiodraw'
import { rowLike } from './visioedit'
import type { Run, Shape } from './visiofile'

export class Typing {
  el: HTMLElement; private inner: HTMLElement; private busy = false; a = 0; z = 0
  constructor(readonly shape: () => Shape | null, readonly change: (key: string, f: () => void) => void, readonly done: (next?: boolean) => void, readonly moved: () => void) {
    this.inner = h('div', { class: 'vtyping', contenteditable: 'true', spellcheck: 'false', role: 'textbox', 'aria-label': 'Words of the shape' }); this.el = h('div', { class: 'vtypebox' }, this.inner)
    this.inner.addEventListener('beforeinput', (e) => { const t = e.inputType; if (t === 'insertParagraph' || t === 'insertLineBreak') { e.preventDefault(); this.put('\n') } else if (t === 'historyUndo' || t === 'historyRedo' || /^format/.test(t)) e.preventDefault() })
    this.inner.addEventListener('input', () => { if (!this.busy) this.take() }); this.inner.addEventListener('compositionstart', () => { this.busy = true }); this.inner.addEventListener('compositionend', () => { this.busy = false; this.take() })
    this.inner.addEventListener('paste', (e) => { e.preventDefault(); e.stopPropagation(); const t = e.clipboardData?.getData('text/plain'); if (t) this.put(t.replace(/\r\n?/g, '\n')) }); for (const k of ['copy', 'cut', 'pointerdown', 'dblclick', 'dragstart'] as const) this.inner.addEventListener(k, (e) => e.stopPropagation())
    this.inner.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.done() } else if (e.key === 'Tab') { e.preventDefault(); this.put('\t') } else if (!(e.ctrlKey || e.metaKey)) e.stopPropagation() })
  }
  /** Shows what the file says, with the cursor where it was. */
  draw(z: number, ph: number) {
    const s = this.shape(); if (!s) { this.done(); return } const b = wordsAt(s), m = s.place(), k = s.file.scale(s.page), w = Math.max(b.w * PX, (s.one ? 60 : 20) * k), hh = Math.max(b.h * PX, 12 * k), turn = Math.atan2(m[1], m[0]) * (m[0] * m[3] - m[1] * m[2] < 0 ? -1 : 1), x = m[0] * b.x + m[2] * b.y + m[4], y = m[1] * b.x + m[3] * b.y + m[5]
    this.el.style.cssText = `width:${w}px;height:${hh}px;transform:translate(${x * PX * z}px,${(ph - y) * PX * z}px) scale(${z}) rotate(${(-(turn + b.a) * 180) / Math.PI}deg) translate(-50%,-50%)`; this.inner.style.cssText = `width:100%;min-height:100%;outline:0;${boxCss(s)}`
    const on = this.inner.contains(document.activeElement) || document.activeElement === this.inner; this.inner.replaceChildren(...paragraphs(s, s.runs())); for (const p of this.inner.children) if (!p.textContent) p.append(document.createElement('br')); if (on) this.place()
  }
  focus(all = false) { this.inner.focus({ preventScroll: true }); const n = this.text().length; this.a = all ? 0 : n; this.z = n; this.place() }
  get has() { return this.inner.contains(document.activeElement) || document.activeElement === this.inner }
  text() { return [...this.inner.children].length ? [...this.inner.childNodes].map((p) => (p.textContent ?? '')).join('\n') : this.inner.textContent ?? '' }
  private at(n: Node, o: number): number { if (n === this.inner) { let r = 0; for (let i = 0; i < o; i++) r += (this.inner.childNodes[i]?.textContent?.length ?? 0) + 1; return Math.max(0, Math.min(r, this.text().length)) } let p: Node = n; while (p.parentNode && p.parentNode !== this.inner) p = p.parentNode; let r = 0; for (const q of this.inner.childNodes) { if (q === p) break; r += (q.textContent?.length ?? 0) + 1 } const g = document.createRange(); g.selectNodeContents(p); g.setEnd(n, o); return r + g.toString().length }
  read() { const s = getSelection(); if (!s?.rangeCount || !this.inner.contains(s.anchorNode)) return; const g = s.getRangeAt(0); this.a = this.at(g.startContainer, g.startOffset); this.z = this.at(g.endContainer, g.endOffset) }
  private place() { const spot = (n: number): [Node, number] => { for (const p of this.inner.childNodes) { const l = p.textContent?.length ?? 0; if (n <= l) { const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let t = w.nextNode(), last: Node | null = null; while (t) { const c = t.textContent!.length; if (n <= c) return [t, n]; n -= c; last = t; t = w.nextNode() } return last ? [last, last.textContent!.length] : [p, 0] } n -= l + 1 } return [this.inner, this.inner.childNodes.length] }, s = getSelection(), g = document.createRange(); g.setStart(...spot(this.a)); g.setEnd(...spot(this.z)); s?.removeAllRanges(); s?.addRange(g) }
  /** What the browser has typed, as a change of the runs. */
  private take() {
    const s = this.shape(); if (!s) return; const was = s.text, now = this.text().replace(/\u00a0/g, ' '); this.read(); if (was === now) return; let i = 0, j = 0; while (i < was.length && i < now.length && was[i] === now[i] && i < this.z) i++; while (j < was.length - i && j < now.length - i && was[was.length - 1 - j] === now[now.length - 1 - j]) j++
    this.splice(i, was.length - j, now.slice(i, now.length - j)); this.moved()
  }
  put(t: string) { this.read(); const a = this.a, z = this.z; this.a = this.z = a + t.length; this.splice(a, z, t); this.moved() }
  private splice(a: number, z: number, t: string) { const s = this.shape()!; this.change('type', () => s.file.setRuns(s, replaced(s.runs(), a, z, t))) }
  /** What the tools change: what is marked, or all when nothing is. */
  range(): [number, number] { this.read(); return this.a === this.z ? [0, Infinity] : [this.a, this.z] }
}
export function replaced(r: Run[], a: number, z: number, t: string): Run[] { const out: Run[] = []; let n = 0, put = !t; const add = (q: Run) => { const l = out[out.length - 1]; if (l && l.c === q.c && l.p === q.p && l.f === undefined && q.f === undefined) l.t += q.t; else out.push({ ...q }) }; for (const q of r) { const e = n + q.t.length, from = Math.max(0, Math.min(q.t.length, a - n)), to = Math.max(0, Math.min(q.t.length, z - n)), cut = from < to || (a > n && a < e); if (from > 0) add(cut ? { ...q, t: q.t.slice(0, from), f: cut ? undefined : q.f } : { ...q }); if (!put && a <= e && (a > n || !n)) { add({ t, c: q.c, p: q.p }); put = true } if (to < q.t.length && (from === 0 || cut)) add(cut ? { ...q, t: q.t.slice(to), f: undefined } : { ...q }); n = e } if (!put) { const l = r[r.length - 1]; add({ t, c: l?.c ?? 0, p: l?.p ?? 0 }) } return out.filter((q) => q.t) }
/** Changes how letters look, from one place in the words to another. */
export function dressLetters(s: Shape, a: number, z: number, change: (c: number) => Record<string, string>) {
  const f = s.file, r = s.runs(), len = s.text.length, all = a <= 0 && z >= len, used = new Set(r.map((q) => q.c)); if (all || !r.length) { used.add(0); for (const c of used) for (const [k, v] of Object.entries(change(c))) f.set(s, `Character.${c}.${k}`, v); return }
  const out: Run[] = [], now = new Map<number, number>(); let n = 0; for (const q of r) { const from = Math.max(0, a - n), to = Math.min(q.t.length, z - n); n += q.t.length; if (from >= to) { out.push(q); continue } let c = now.get(q.c); if (c === undefined) { c = rowLike(s, 'Character', q.c, change(q.c), used); used.add(c); now.set(q.c, c) } if (from) out.push({ ...q, t: q.t.slice(0, from) }); out.push({ ...q, t: q.t.slice(from, to), c }); if (to < q.t.length) out.push({ ...q, t: q.t.slice(to) }) } f.setRuns(s, out)
}
/** The same for whole lines of the words. */
export function dressLines(s: Shape, a: number, z: number, change: (p: number) => Record<string, string>) {
  const f = s.file, r = s.runs(), t = s.text, used = new Set(r.map((q) => q.p)), from = t.lastIndexOf('\n', a - 1) + 1, e = t.indexOf('\n', Math.max(a, z === Infinity ? t.length : z)), to = e < 0 || z === Infinity ? t.length : e + 1; if ((from <= 0 && to >= t.length) || !r.length) { used.add(0); for (const p of used) for (const [k, v] of Object.entries(change(p))) f.set(s, `Paragraph.${p}.${k}`, v); return }
  const out: Run[] = [], now = new Map<number, number>(); let n = 0; for (const q of r) { const i = Math.max(0, from - n), j = Math.min(q.t.length, to - n); n += q.t.length; if (i >= j) { out.push(q); continue } let p = now.get(q.p); if (p === undefined) { p = rowLike(s, 'Paragraph', q.p, change(q.p), used); used.add(p); now.set(q.p, p) } if (i) out.push({ ...q, t: q.t.slice(0, i) }); out.push({ ...q, t: q.t.slice(i, j), p }); if (j < q.t.length) out.push({ ...q, t: q.t.slice(j) }) } f.setRuns(s, out)
}
export const rowAt = (s: Shape, i: number): Run => { let n = 0; for (const r of s.runs()) { n += r.t.length; if (i < n || (i === n && r.t)) return r } return { t: '', c: 0, p: 0 } }
export { letter, para }
