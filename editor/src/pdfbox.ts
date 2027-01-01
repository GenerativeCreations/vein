/** The box in which words that are already on a PDF page are changed. It lies over the page, turned and sized as the words are. */
import { canvas, ctxOf } from './draw'
import { h } from './kit'
import { kindOf, lettersFrom, lettersOf, sizeOf, textOf, type Block, type Letter, type Over, type Shift, type Style, type Words } from './pdftext'

type M = number[]
export interface WordBox {
  el: HTMLElement
  text: HTMLElement
  letters(): Letter[]
  /** What was moved or widened, if anything. */
  shift(): Shift | null
  changed(): boolean
  /** Gives the selected words, or all of them, another look. */
  style(x: Over): void
  look(): { font: string; size: number; bold: boolean; italic: boolean; color: string }
  place(view: M): void
  /** Sets the cursor, or selects from one letter to another. */
  select(from: number, to: number): void
}
const FACES: Record<string, string> = { Helvetica: 'Helvetica, Arial, sans-serif', Times: '"Times New Roman", Times, serif', Courier: '"Courier New", Courier, monospace' }
/** An ink from the file as a color of the screen. */
export function colorOf(s: Style): string {
  if (s.over?.color) return s.over.color
  const v = s.color.split(' ').map(Number).filter((x) => !Number.isNaN(x)), hex = (r: number[]) => '#' + r.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('')
  if (v.length === 3) return hex(v)
  if (v.length === 4) return hex([0, 1, 2].map((i) => (1 - v[i]) * (1 - v[3])))
  if (v.length === 1) return hex(Array(3).fill(/cs/.test(s.color) && !/Gray/.test(s.color) ? 1 - v[0] : v[0]))
  return '#000000'
}
export const lookOf = (s: Style) => ({ font: s.over?.font ?? s.look.name, size: Math.round((s.over?.size ?? sizeOf(s)) * 10) / 10, bold: s.over?.bold ?? s.look.bold, italic: s.over?.italic ?? s.look.italic, color: colorOf(s) })
const face = (s: Style) => { const l = lookOf(s), k = kindOf(l.font); return `${l.italic ? 'italic ' : ''}${l.bold ? 'bold ' : ''}${l.size}px "${l.font.replace(/["\\]/g, '')}", ${FACES[k]}` }
/** The number of the style `st` with `x` on top. */
export function restyle(styles: Style[], st: number, x: Over): number {
  const s = styles[st], over: Over = { ...s.over, ...x }
  if (over.bold === s.look.bold) delete over.bold
  if (over.italic === s.look.italic) delete over.italic
  if (over.size !== undefined && Math.abs(over.size - sizeOf(s)) < 0.05) delete over.size
  const n: Style = { ...s, over: Object.keys(over).length ? over : undefined }, same = styles.findIndex((q) => q.font === s.font && q.path === s.path && q.color === s.color && q.mode === s.mode && q.m === s.m && JSON.stringify(q.over) === JSON.stringify(n.over))
  return same >= 0 ? same : styles.push(n) - 1
}
/** A word no font in reach can write, as a picture: its width is in letter heights. */
export function wordPicture(s: string, st: Style): { png: string; w: number } {
  const k = 160, f = face(st).replace(/[\d.]+px/, k + 'px'), g = ctxOf(canvas(1, 1))
  g.font = f
  const w = Math.max(1, g.measureText(s).width), c = canvas(w, k * 1.4), q = ctxOf(c)
  q.font = f; q.fillStyle = colorOf(st); q.fillText(s, 0, k * 1.05)
  return { png: c.toDataURL('image/png').split(',')[1], w: w / k }
}

export function wordBox(all: Words, b: Block, view: M, paper: string, onChange: () => void): WordBox {
  const styles = all.styles, was = lettersOf(b), first = b.lines[0], text = h('div', { class: 'text', contenteditable: 'plaintext-only', spellcheck: 'true', role: 'textbox', 'aria-label': 'Words of the page' }), grip = h('div', { class: 'grip', title: 'Move' }), wide = h('div', { class: 'wide', title: 'Width' }), el = h('div', { class: 'words' }, text, grip, wide)
  if (text.contentEditable !== 'plaintext-only') text.contentEditable = 'true'
  const move: Shift = { x: 0, y: 0, w: 0 }, many = b.lines.length > 1
  let last = was[0].st, moved = false, map = view
  const chars = (list: Letter[]) => list.flatMap((l) => [...Array(l.c.length).keys()].map((k) => ({ c: l.c[k], st: l.st })))
  const fill = (list: { c: string; st: number }[]) => {
    const out: HTMLElement[] = []
    let at = -1
    for (const l of list) { if (l.st !== at || !out.length) { at = l.st; const s = styles[at]; out.push(h('span', { 'data-s': String(at), style: `font:${face(s)};line-height:inherit;color:${colorOf(s)}` })) } out.at(-1)!.append(l.c) }
    for (const s of out) s.normalize()
    text.replaceChildren(...out)
  }
  const read = () => {
    const out: { c: string; st: number }[] = []
    const walk = (n: Node, st: number) => {
      if (n instanceof Text) { for (let i = 0; i < n.data.length; i++) out.push({ c: n.data[i] === '\u00a0' ? ' ' : n.data[i], st }); return }
      if (n.nodeName === 'BR') { out.push({ c: '\n', st }); return }
      if (n.nodeName === 'DIV' && n !== text && out.length && out.at(-1)!.c !== '\n') out.push({ c: '\n', st })
      const s = (n as HTMLElement).dataset?.s
      n.childNodes.forEach((k) => walk(k, s === undefined ? st : +s))
    }
    walk(text, last)
    // The browser keeps one empty line open at the end.
    if (out.at(-1)?.c === '\n' && textOf(was).at(-1) !== '\n') out.pop()
    return out
  }
  const range = (): [number, number] | null => {
    const s = getSelection()
    if (!s?.rangeCount || !text.contains(s.anchorNode)) return null
    const r = s.getRangeAt(0), q = document.createRange()
    q.selectNodeContents(text); q.setEnd(r.startContainer, r.startOffset)
    const a = q.toString().length
    return [a, a + r.toString().length]
  }
  const select = (a: number, z: number) => {
    const q = document.createRange(), it = document.createTreeWalker(text, NodeFilter.SHOW_TEXT)
    let at = 0, open = false
    q.selectNodeContents(text)
    for (let n = it.nextNode() as Text | null; n; n = it.nextNode() as Text | null) { if (!open && a <= at + n.length) { q.setStart(n, a - at); open = true } if (open && z <= at + n.length) { q.setEnd(n, z - at); break } at += n.length }
    const s = getSelection(); s?.removeAllRanges(); s?.addRange(q)
  }
  fill(chars(was))
  // ---- where it lies: its own measure is that of the page, so the page's turn and zoom are one matrix
  const g = ctxOf(canvas(1, 1))
  g.font = face(styles[first.glyphs[0].st])
  const f = g.measureText('x'), lead = Math.max(b.lead, b.size), up = (lead - f.fontBoundingBoxAscent - f.fontBoundingBoxDescent) / 2 + f.fontBoundingBoxAscent
  let w = 0, k = 0
  for (const l of first.glyphs) if (l.w) { g.font = face(styles[l.st]); w += (l.w / 1000) * Math.hypot(styles[l.st].m[0], styles[l.st].m[1]) - g.measureText(l.c).width; k++ }
  const room = b.right - b.left, near = Math.max(-0.12, Math.min(0.12, w / (k || 1) / b.size))
  text.style.cssText = `line-height:${lead}px;letter-spacing:${near}em;text-align:${b.align};text-indent:${many && (b.align === 'left' || b.align === 'justify') ? first.x0 - b.left : 0}px;background:${paper}`
  function place(v: M) {
    map = v
    const x = (many ? b.left : first.x0) + move.x, y = first.base + move.y + up, l = [b.ux, b.uy, b.uy, -b.ux, x * b.ux - y * b.uy, x * b.uy + y * b.ux]
    const m = [l[0] * v[0] + l[1] * v[2], l[0] * v[1] + l[1] * v[3], l[2] * v[0] + l[3] * v[2], l[2] * v[1] + l[3] * v[3], l[4] * v[0] + l[5] * v[2] + v[4], l[4] * v[1] + l[5] * v[3] + v[5]]
    el.style.transform = `matrix(${m.join(',')})`
    el.style.setProperty('--k', String(1 / Math.hypot(m[0], m[1])))
    text.style.minWidth = room + move.w + 'px'
    if (many || move.w) text.style.width = room + move.w + b.size * 0.04 + 'px'; else text.style.whiteSpace = 'pre'
    if (move.w) text.style.whiteSpace = 'pre-wrap'
  }
  const pull = (e: PointerEvent, how: (x: number, y: number) => void) => {
    e.preventDefault(); e.stopPropagation()
    const v = map, d = v[0] * v[3] - v[1] * v[2]
    const go = (q: PointerEvent) => { const dx = q.clientX - e.clientX, dy = q.clientY - e.clientY, X = (dx * v[3] - dy * v[2]) / d, Y = (dy * v[0] - dx * v[1]) / d; how(X * b.ux + Y * b.uy, -X * b.uy + Y * b.ux); moved = true; place(map); onChange() }
    const end = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); text.focus() }
    addEventListener('pointermove', go); addEventListener('pointerup', end); addEventListener('pointercancel', end)
  }
  grip.onpointerdown = (e) => { const { x, y } = move; pull(e, (dx, dy) => { move.x = x + dx; move.y = y + dy }) }
  wide.onpointerdown = (e) => { const { w } = move; pull(e, (dx) => { move.w = Math.max(b.size * 2 - room, w + dx) }) }
  text.oninput = onChange
  text.onpaste = (e) => { e.preventDefault(); e.stopPropagation(); document.execCommand('insertText', false, (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n')) }
  place(view)
  const look = (): number => { const r = range(), t = read(); return (r && t[Math.min(r[0], t.length - 1)]?.st) ?? last }
  return {
    el, text, place, select,
    letters: () => lettersFrom(was, read()),
    shift: () => (moved && (Math.abs(move.x) + Math.abs(move.y) + Math.abs(move.w) > 0.01) ? { ...move } : null),
    changed() { const t = read(), o = chars(was); return this.shift() !== null || t.length !== o.length || t.some((q, i) => q.c !== o[i].c || q.st !== o[i].st) },
    style(x) {
      const t = read(), r = range(), some = r && r[0] !== r[1]
      const [a, z] = some ? r : [0, t.length]
      for (let i = a; i < z; i++) t[i].st = restyle(styles, t[i].st, x)
      last = t[Math.max(0, a)]?.st ?? restyle(styles, last, x)
      fill(t); text.focus(); if (some) select(a, z); else select(r?.[0] ?? t.length, r?.[0] ?? t.length)
      onChange()
    },
    look: () => lookOf(styles[look()]),
  }
}
