/** The rows of a side panel: a label, something to change, and where its value comes from. */
import { h, icon } from './kit'

export class Panel {
  private due: (() => void)[] = []
  /** Shows what is true now, but not over what someone is typing. */
  fill() { for (const f of this.due) f() }
  clear() { this.due = [] }
  row(label: string, i: HTMLElement) { return h('label', { class: 'fieldrow' }, label, i) }
  text(label: string, get: () => string, set: (v: string) => void, more: Record<string, unknown> = {}) { const i = h('input', { type: 'text', ...more, 'aria-label': label, onchange: () => set(i.value) }) as HTMLInputElement; this.due.push(() => { if (document.activeElement !== i) i.value = get() }); return this.row(label, i) }
  number(label: string, get: () => number | '', set: (v: number) => void, more: Record<string, unknown> = {}) { return this.text(label, () => { const v = get(); return v === '' ? '' : String(+v.toFixed(2)) }, (v) => { const n = parseFloat(v.replace(',', '.')); if (isNaN(n)) this.fill(); else set(n) }, { inputmode: 'decimal', ...more }) }
  area(label: string, get: () => string, set: (v: string) => void, rows = 3) { const i = h('textarea', { rows: String(rows), 'aria-label': label, onchange: () => set(i.value) }) as HTMLTextAreaElement; this.due.push(() => { if (document.activeElement !== i) i.value = get() }); return this.row(label, i) }
  pick(label: string, options: [string, string][], get: () => string, set: (v: string) => void) { const i = h('select', { 'aria-label': label, onchange: () => set(i.value) }, ...options.map(([v, n]) => new Option(n, v))) as HTMLSelectElement; this.due.push(() => { const v = get(); if (![...i.options].some((o) => o.value === v)) i.add(new Option(v || 'Mixed', v), 0); i.value = v }); return this.row(label, i) }
  tick(label: string, get: () => boolean, set: (v: boolean) => void) { const i = h('input', { type: 'checkbox', onchange: () => set(i.checked) }) as HTMLInputElement; this.due.push(() => { i.checked = get() }); return h('label', { class: 'tickrow' }, i, label) }
  color(label: string, get: () => string, set: (v: string) => void) { const i = h('input', { type: 'color', 'aria-label': label, title: label, onchange: () => set(i.value) }) as HTMLInputElement; this.due.push(() => { const v = get(); if (/^#[0-9a-f]{6}$/i.test(v)) i.value = v.toLowerCase() }); return i }
  slide(label: string, min: number, max: number, get: () => number, set: (v: number, done: boolean) => void) { const i = h('input', { type: 'range', min: String(min), max: String(max), 'aria-label': label, oninput: () => set(+i.value, false), onchange: () => set(+i.value, true) }) as HTMLInputElement; this.due.push(() => { if (document.activeElement !== i) i.value = String(get()) }); return this.row(label, i) }
  button(label: string, run: () => void, ic?: string) { return h('button', { class: 't wide', onclick: run }, ic && icon(ic), label) }
  small(ic: string, label: string, run: () => void) { return h('button', { class: 't', title: label, 'aria-label': label, onclick: run }, icon(ic)) }
  head(t: string, ...more: HTMLElement[]) { return h('div', { class: 'sidehead' }, h('b', {}, t), ...more) }
  two(...k: (HTMLElement | null)[]) { return h('div', { class: 'two' }, ...k) }
}
