/**
 * Writing on a page of HTML as it looks: letters and the chapters of books. The page sits in a frame of its own, where
 * no script of the file runs and nothing is fetched. What had to look different for that (pictures, style sheets) goes
 * back to what the file said on the way out (`html`).
 */
import { h, type Find, type Frame, type More, type ToolId, type ToolState } from './kit'

export interface Live {
  el: HTMLIFrameElement
  doc: Document
  /** `head`: style sheets to lie under it. `body`: what the page says. */
  show(head: string, body: string, attrs?: [string, string][]): void
  /** The page as the file should say it. */
  html(): string
  text(): string
  state(id: ToolId): ToolState | undefined
  run(id: ToolId, v?: string): boolean
  more(): More[]
  find(q: Find, step: -1 | 0 | 1): { at: number; of: number }
  replace(q: Find, by: string, all: boolean): number
  place(): number[] | null
  back(p: number[] | null): void
  pick(text: string, nth?: number): boolean
  picked(): string
}
export const SRC = 'data-v-src', OWN = 'data-v-own'
/** A page that is never shown, so that nothing in it is fetched. */
const quiet = document.implementation.createHTMLDocument('')
const BLOCKS = 'p,h1,h2,h3,h4,h5,h6,pre,blockquote,li,td,th,div,dt,dd,figcaption'
const STYLES: [string, string][] = [['p', 'Normal'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['h4', 'Heading 4'], ['blockquote', 'Quote'], ['pre', 'Typewriter']]
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const hex = (c: string) => { const m = /rgba?\((\d+), *(\d+), *(\d+)(?:, *([\d.]+))?/.exec(c); return !m || m[4] === '0' ? '' : '#' + [1, 2, 3].map((i) => (+m[i]).toString(16).padStart(2, '0')).join('') }

/** `picture` keeps a new picture for the file and says what to show and what the file calls it. */
export async function live(frame: Frame, changed: () => void, picture: (b: Uint8Array, name: string) => { show: string; say: string }, follow: (href: string) => void): Promise<Live> {
  const el = h('iframe', { class: 'live', title: 'Page', srcdoc: `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'"></head><body></body></html>` })
  const hold = h('div', { style: 'position:absolute;left:-9999px' }, el); document.body.append(hold)
  await new Promise((ok) => el.addEventListener('load', ok, { once: true }))
  return wire(el, hold, frame, changed, picture, follow)
}
function wire(el: HTMLIFrameElement, hold: HTMLElement, frame: Frame, changed: () => void, picture: (b: Uint8Array, name: string) => { show: string; say: string }, follow: (href: string) => void): Live {
  let d = el.contentDocument!, w = el.contentWindow!, head = '', body = '', attrs: [string, string][] = [], busy = false
  hold.remove()
  const sel = () => d.getSelection(), fit = () => { if (!d.body) return; el.style.height = '0'; el.style.height = Math.max(200, d.documentElement.scrollHeight, d.body.scrollHeight) + 'px' }
  const at = (): HTMLElement | null => { const n = sel()?.anchorNode; return n ? (n.nodeType === 1 ? (n as HTMLElement) : n.parentElement) : null }, block = () => at()?.closest<HTMLElement>(BLOCKS) ?? null
  const told = () => { if (!busy) { fit(); changed() } }
  const listen = () => {
    d.addEventListener('input', told); d.addEventListener('selectionchange', () => frame.touch())
    // The keys of the window work in here as well.
    d.addEventListener('keydown', (e) => { const k = new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey, bubbles: true, cancelable: true }); if ((e.ctrlKey || e.metaKey || /^(F\d|Escape)/.test(e.key)) && !el.dispatchEvent(k)) e.preventDefault() })
    d.addEventListener('pointerdown', () => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
    d.addEventListener('click', (e) => { const a = (e.target as Element).closest?.('a[href]'); if (!a) return; e.preventDefault(); if (frame.looking || e.ctrlKey || e.metaKey) follow(a.getAttribute('href')!) })
    d.addEventListener('submit', (e) => e.preventDefault())
    d.addEventListener('paste', (e) => {
      const t = e.clipboardData, f = [...(t?.files ?? [])].find((x) => x.type.startsWith('image/'))
      if (f && !t!.getData('text/html')) { e.preventDefault(); void f.arrayBuffer().then((b) => image(new Uint8Array(b), f.name || 'picture.png')); return }
      const s = t?.getData('text/html')
      if (!s) return
      // Only what the words look like comes along, nothing that would be fetched or run.
      e.preventDefault(); const q = new DOMParser().parseFromString(s, 'text/html')
      for (const x of q.querySelectorAll('script,style,link,meta,iframe,object,embed,form,input,button,svg,video,audio,title')) x.remove()
      for (const x of q.querySelectorAll('img')) if (!/^data:/.test(x.src)) x.remove()
      for (const x of q.body.querySelectorAll('*')) for (const a of [...x.attributes]) if (/^on|^class$|^id$|^data-/i.test(a.name) || /javascript:/i.test(a.value)) x.removeAttribute(a.name)
      exec('insertHTML', q.body.innerHTML)
    })
    d.addEventListener('load', fit, true)
  }
  const exec = (c: string, v?: string, css = true) => { el.focus(); d.execCommand('styleWithCSS', false, String(css)); d.execCommand(c, false, v) }
  const image = (b: Uint8Array, name: string) => { const p = picture(b, name); exec('insertHTML', `<img src="${esc(p.show)}" ${SRC}="${esc('src=' + p.say)}" alt="" style="max-width:100%">`) }
  const tell = () => { told(); frame.touch() }
  const paint = () => {
    busy = true
    d.head.querySelectorAll(`[${OWN}]`).forEach((x) => x.remove()); d.head.insertAdjacentHTML('beforeend', `<style ${OWN}>html{background:#fff;color:#111}img{max-width:100%}body:focus{outline:none}body{overflow-wrap:anywhere}</style>${head}`)
    for (const a of [...d.body.attributes]) d.body.removeAttribute(a.name)
    for (const [n, v] of attrs) if (!/^on/i.test(n)) try { d.body.setAttribute(n, v) } catch { /* a name no page can have */ }
    d.body.innerHTML = body; d.body.contentEditable = String(!frame.looking); d.body.spellcheck = true; d.execCommand('defaultParagraphSeparator', false, 'p')
    busy = false; fit()
  }
  // Moving a frame in the page starts it anew.
  el.addEventListener('load', () => { d = el.contentDocument!; w = el.contentWindow!; listen(); paint() })
  new ResizeObserver(() => { if (el.isConnected && el.clientWidth !== wide) { wide = el.clientWidth; fit() } }).observe(el); let wide = 0
  listen()
  const words = () => {
    const out: { s: string; list: { n: Text; at: number }[] }[] = [], t = d.createTreeWalker(d.body, 4)
    let last: Element | null = null
    for (let n = t.nextNode() as Text | null; n; n = t.nextNode() as Text | null) { if (/^(style|script)$/i.test(n.parentElement!.tagName)) continue; const b = n.parentElement!.closest(BLOCKS + ',body'); if (b !== last || !out.length) { out.push({ s: '', list: [] }); last = b } const l = out.at(-1)!; l.list.push({ n, at: l.s.length }); l.s += n.data }
    return out
  }
  const hits = (q: Find) => {
    if (!q.text) return []
    const re = new RegExp((q.word ? '(?<![\\p{L}\\p{N}_])' : '') + q.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ \\u00a0\\n]') + (q.word ? '(?![\\p{L}\\p{N}_])' : ''), q.exact ? 'gu' : 'giu'), out: Range[] = []
    for (const l of words()) for (const m of l.s.matchAll(re)) { const r = d.createRange(), a = l.list.findLast((x) => x.at <= m.index)!, b = l.list.findLast((x) => x.at < m.index + m[0].length)!; r.setStart(a.n, m.index - a.at); r.setEnd(b.n, m.index + m[0].length - b.at); out.push(r) }
    return out
  }
  const choose = (r: Range) => { const s = sel()!; s.removeAllRanges(); s.addRange(r); const q = r.getBoundingClientRect(), box = el.getBoundingClientRect(), desk = el.closest('.desk'); if (desk) { const v = desk.getBoundingClientRect(), y = box.top + q.top; if (y < v.top + 60 || y > v.bottom - 60) desk.scrollTop += y - v.top - v.height / 3 } }
  const same = (a: Range, b: Range) => a.compareBoundaryPoints(0, b) === 0 && a.compareBoundaryPoints(2, b) === 0
  const cell = () => at()?.closest<HTMLTableCellElement>('td,th') ?? null
  const me: Live = {
    el, get doc() { return d },
    show(a, b, c = []) { head = a; body = b; attrs = c; paint() },
    html() {
      const c = quiet.importNode(d.body, true)
      c.querySelectorAll(`[${OWN}]`).forEach((x) => x.remove())
      for (const x of c.querySelectorAll(`[${SRC}]`)) { for (const l of x.getAttribute(SRC)!.split('\n')) { const i = l.indexOf('='); x.setAttribute(l.slice(0, i), l.slice(i + 1)) } x.removeAttribute(SRC) }
      return c.innerHTML
    },
    text: () => d.body.innerText,
    state(id) {
      const on = (c: string) => { try { return { on: d.queryCommandState(c) } } catch { return {} } }, b = at(), look = b && w.getComputedStyle(b)
      switch (id) {
        case 'style': { const t = b?.closest('h1,h2,h3,h4,blockquote,pre,p'); return { value: t?.tagName.toLowerCase() ?? 'p', options: STYLES } }
        case 'font': return { value: look?.fontFamily.split(',')[0].replace(/["']/g, '') ?? '' }
        case 'size': return { value: look ? String(Math.round(parseFloat(look.fontSize) * 7.5) / 10) : '' }
        case 'bold': case 'italic': case 'underline': return on(id)
        case 'strike': return on('strikeThrough')
        case 'color': return { value: (look && hex(look.color)) || '#000000' }
        case 'fill': return { value: (look && hex(look.backgroundColor)) || '' }
        case 'left': case 'center': case 'right': case 'justify': { const x = block(), a = x ? w.getComputedStyle(x).textAlign : 'start'; return { on: a === id || (id === 'left' && /^(start|-webkit-auto)$/.test(a)) } }
        case 'bullets': return on('insertUnorderedList'); case 'numbers': return on('insertOrderedList')
        case 'link': return { on: !!b?.closest('a[href]') }
        case 'indent': case 'outdent': case 'clear': case 'picture': case 'table': return {}
      }
    },
    run(id, v) {
      switch (id) {
        case 'bold': case 'italic': case 'underline': exec(id); break
        case 'strike': exec('strikeThrough'); break
        case 'clear': exec('removeFormat'); break
        case 'style': exec('formatBlock', `<${v || 'p'}>`); break
        case 'font': exec('fontName', v); break
        case 'size': {
          // Pages know seven sizes only. The largest one marks the place, and the real size takes it.
          const was = new Set(d.querySelectorAll('font[size="7"]')); exec('fontSize', '7', false)
          for (const f of d.querySelectorAll('font[size="7"]')) if (!was.has(f)) { f.removeAttribute('size'); (f as HTMLElement).style.fontSize = v + 'pt'; for (const x of f.querySelectorAll<HTMLElement>('[style]')) x.style.fontSize = '' }
          break
        }
        case 'color': exec('foreColor', v || '#000000'); break
        case 'fill': exec('hiliteColor', v || 'transparent'); break
        case 'left': exec('justifyLeft'); break; case 'center': exec('justifyCenter'); break; case 'right': exec('justifyRight'); break; case 'justify': exec('justifyFull'); break
        case 'bullets': exec('insertUnorderedList'); break; case 'numbers': exec('insertOrderedList'); break
        case 'indent': case 'outdent': exec(id); break
        case 'table': { const [r, c] = (v ?? '3,3').split(',').map(Number); exec('insertHTML', `<table style="border-collapse:collapse" border="1">${`<tr>${'<td style="padding:4px 8px;min-width:40px"><br></td>'.repeat(c)}</tr>`.repeat(r)}</table><p><br></p>`); break }
        case 'picture': void frame.pick('image/*').then((f) => { if (f) { image(f.bytes, f.name); tell() } }); return true
        case 'link': {
          const a = at()?.closest<HTMLAnchorElement>('a[href]'), p = me.place(), own = sel()?.toString() ?? ''
          void frame.ask('Link', [{ id: 'to', label: 'Address', value: a?.getAttribute('href') ?? 'https://' }, ...(a || own ? [] : [{ id: 'say', label: 'Words', value: '' }])]).then((q) => {
            if (!q) return
            me.back(p); const to = /^(javascript|data|vbscript):/i.test(q.to.trim()) ? '' : q.to.trim()
            if (a?.isConnected) { if (to) a.setAttribute('href', to); else a.replaceWith(...a.childNodes) } else if (!to || to === 'https://') return
            else if (own) exec('createLink', to); else exec('insertHTML', `<a href="${esc(to)}">${esc(q.say || to)}</a>`)
            tell()
          }); return true
        }
        default: return false
      }
      tell(); return true
    },
    more() {
      const out: More[] = [], add = (group: string, name: string, run: () => void) => out.push({ group, name, run: () => { run(); tell() } }), c = cell()
      add('Text', 'Superscript', () => exec('superscript')); add('Text', 'Subscript', () => exec('subscript')); add('Insert', 'Line across', () => exec('insertHorizontalRule'))
      const i = d.querySelector<HTMLImageElement>('img:hover') ?? [...(sel()?.rangeCount ? [sel()!.getRangeAt(0)] : [])].flatMap((r) => [...d.images].filter((x) => r.intersectsNode(x)))[0]
      if (i) out.push({ group: 'Picture', name: 'Size and words of the picture…', run: () => void frame.ask('Picture', [{ id: 'w', label: 'Width in pixels', kind: 'number', value: String(Math.round(i.getBoundingClientRect().width)) }, { id: 'alt', label: 'Says', value: i.alt }]).then((q) => { if (!q) return; if (+q.w > 0) { i.removeAttribute('height'); i.style.height = 'auto'; i.style.width = +q.w + 'px' } i.alt = q.alt; tell() }) })
      if (c) {
        const row = c.parentElement as HTMLTableRowElement, t = c.closest('table')!, n = c.cellIndex, fresh = (x: Element) => { const y = x.cloneNode(false) as HTMLElement; y.innerHTML = '<br>'; y.removeAttribute('id'); return y }
        const line = (after: boolean) => { const r = row.cloneNode(false) as HTMLElement; r.append(...[...row.cells].map(fresh)); row[after ? 'after' : 'before'](r) }
        add('Table', 'Add a row above', () => line(false)); add('Table', 'Add a row below', () => line(true)); add('Table', 'Delete the row', () => (t.rows.length > 1 ? row : t).remove())
        add('Table', 'Add a column to the left', () => { for (const r of t.rows) r.cells[n]?.before(fresh(r.cells[n])) }); add('Table', 'Add a column to the right', () => { for (const r of t.rows) r.cells[n]?.after(fresh(r.cells[n])) })
        add('Table', 'Delete the column', () => { if (row.cells.length < 2) t.remove(); else for (const r of t.rows) r.cells[n]?.remove() }); add('Table', 'Delete the table', () => t.remove())
      }
      return out
    },
    find(q, step) {
      const all = hits(q), s = sel(), now = s?.rangeCount ? s.getRangeAt(0) : null
      if (!all.length) return { at: 0, of: 0 }
      let i = !now ? 0 : step < 0 ? all.findLastIndex((r) => r.compareBoundaryPoints(0, now) < 0) : all.findIndex((r) => (step ? r.compareBoundaryPoints(0, now) > 0 : r.compareBoundaryPoints(0, now) >= 0))
      if (i < 0) i = step < 0 ? all.length - 1 : 0
      choose(all[i]); return { at: i + 1, of: all.length }
    },
    replace(q, by, all) {
      const s = sel(), now = s?.rangeCount ? s.getRangeAt(0) : null, list = hits(q).filter((r) => all || (now && same(r, now)))
      for (const r of list.reverse()) { const a = r.startContainer as Text, i = r.startOffset; r.deleteContents(); a.insertData(i, by) }
      if (list.length) tell(); if (!all) me.find(q, 1); return list.length
    },
    place() { const s = sel(); if (!s?.anchorNode || !d.body.contains(s.anchorNode)) return null; const way = (n: Node, o: number) => { const p = [o]; while (n !== d.body) { p.unshift([...n.parentNode!.childNodes].indexOf(n as ChildNode)); n = n.parentNode! } return p }, a = way(s.anchorNode, s.anchorOffset), b = way(s.focusNode!, s.focusOffset); return [a.length, ...a, ...b] },
    back(p) { if (!p) return; const to = (l: number[]): [Node, number] => { let n: Node = d.body; for (const i of l.slice(0, -1)) { const k = n.childNodes[i]; if (!k) break; n = k } return [n, Math.min(l.at(-1)!, n.nodeType === 3 ? (n as Text).length : n.childNodes.length)] }; try { const a = to(p.slice(1, 1 + p[0])), b = to(p.slice(1 + p[0])); el.focus({ preventScroll: true }); sel()!.setBaseAndExtent(a[0], a[1], b[0], b[1]) } catch { /* the words are gone */ } },
    pick(text, nth = 1) { const r = hits({ text, exact: true, word: false })[nth - 1]; if (r) choose(r); return !!r },
    picked: () => sel()?.toString() ?? '',
  }
  return me
}

/** Every state of a file while it is edited. Typing counts as one step until there is a pause. */
/** The keys for going back, forward, and for bold, italic and underlined, wherever in `el` they are pressed. */
export function keys(el: HTMLElement, run: (id: ToolId) => void) {
  el.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return
    const k = e.key.toLowerCase(), id = k === 'z' ? (e.shiftKey ? 'redo' : 'undo') : k === 'y' ? 'redo' : e.target instanceof HTMLInputElement ? undefined : ({ b: 'bold', i: 'italic', u: 'underline' } as Record<string, ToolId>)[k]
    if (id) { e.preventDefault(); run(id as ToolId) }
  })
}
export class Past<T> {
  private list: T[]; private i = 0; private ids: number[] = [0]; private n = 0
  constructor(first: T) { this.list = [first] }
  get now() { return this.list[this.i] }
  get id() { return this.ids[this.i] }
  get able() { return { undo: this.i > 0, redo: this.i < this.list.length - 1 } }
  put(t: T) { this.list.splice(this.i + 1); this.ids.splice(this.i + 1); this.list.push(t); this.ids.push(++this.n); if (this.list.length > 300) { this.list.shift(); this.ids.shift() } this.i = this.list.length - 1 }
  go(by: number): T | null { const k = this.i + by; if (k < 0 || k >= this.list.length) return null; this.i = k; return this.now }
}
