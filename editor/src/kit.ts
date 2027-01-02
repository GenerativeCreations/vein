/** The small pieces every part of the editor is built from. */

export type Bytes = Uint8Array<ArrayBuffer>

/** What a tool looks like right now. Undefined means "not for what is selected". */
export interface ToolState { on?: boolean; able?: boolean; value?: string; /** What the tool is called here, where that is not the usual. */ name?: string; icon?: string; /** What the tool's menu offers here: value, name, and a small drawing. */ options?: [string, string, string?][] }

/** Everything the frame knows about the thing being edited. Each kind of file has one of these. */
export interface Surface {
  el: HTMLElement
  /** The state of a tool for what is selected, or undefined when it makes no sense there. */
  state(id: ToolId): ToolState | undefined
  run(id: ToolId, value?: string): void
  /** Commands beyond the toolbar, for the "All tools" list. */
  more?(): More[]
  /** The bytes of the file, in the file's own format or in `as`. */
  save(as?: string): Promise<Bytes>
  /** What is in here now no longer fits into the kind of file it came from: saving makes a new file of this kind beside it, and goes on in that one. */
  saves?(): string | undefined
  /** Something is half done, such as a cell being typed in, that `save` would have to end. */
  busy?(): boolean
  /** Other formats this can be written as. */
  formats?: string[]
  /** The format of a copy when the file itself can never be written. With that copy everything is saved. */
  copyOnly?(): string | undefined
  /** A number that is the same exactly when the content is the same. */
  revision(): number | string
  status(): string
  find?(q: Find, step: -1 | 0 | 1): { at: number; of: number }
  replace?(q: Find, by: string, all: boolean): number | Promise<number>
  /** A panel for the right side, such as pages or layers. */
  side?: HTMLElement
  /** The same hands for a program: what is in here, picking something, and changing it. */
  agent(q: Ask): Promise<unknown>
  focus(): void
  /** Spoken words are about to be typed. `first`: open the box that is picked, as typing would. The answer is the
   *  character left of the cursor where the page itself cannot tell. */
  cursor?(first: boolean): string | undefined
  /** `frame.looking` changed: what is shown may be edited now, or no longer. */
  look?(): void
  close(): void
}
/** What an agent asks for. `page` starts at 1, places are in the page's own points or pixels from the top left. */
export interface Ask {
  do: 'read' | 'pick' | 'write'
  range?: string; sheet?: string; values?: unknown[][]
  text?: string; nth?: number; all?: boolean; end?: boolean
  page?: number; id?: number | string; x?: number; y?: number; w?: number; h?: number; size?: number; color?: string; field?: string; value?: string; set?: Record<string, unknown>
}
export interface Find { text: string; exact: boolean; word: boolean }
export interface More { name: string; group: string; keys?: string; run(): void }

export type ToolId =
  | 'undo' | 'redo'
  | 'style' | 'font' | 'size' | 'bold' | 'italic' | 'underline' | 'strike' | 'color' | 'fill' | 'clear'
  | 'left' | 'center' | 'right' | 'justify' | 'bullets' | 'numbers' | 'indent' | 'outdent' | 'spacing'
  | 'format' | 'merge' | 'wrap' | 'borders' | 'sum' | 'sort' | 'filter' | 'freeze'
  | 'pointer' | 'text' | 'pen' | 'marker' | 'eraser' | 'shape' | 'area' | 'crop' | 'width' | 'opacity' | 'retouch' | 'hard'
  | 'rotate' | 'flip' | 'adjust' | 'front' | 'back' | 'delete'
  | 'move' | 'turn' | 'scale' | 'snap' | 'add' | 'focus'
  | 'comment' | 'track' | 'chart' | 'picture' | 'table' | 'link' | 'break' | 'zoom'

/** What a surface may ask of the frame. */
export interface Frame {
  /** Something changed: the toolbar and status line are drawn again. */
  touch(): void
  say(text: string): void
  /** Lets the person pick a file. */
  pick(accept: string): Promise<{ name: string; bytes: Bytes } | null>
  ask(title: string, fields: Field[], ok?: string): Promise<Record<string, string> | null>
  /** Hands over another file, next to the one being edited. */
  give(name: string, bytes: Bytes): void
  /** Files that lie beside this one and belong to it, such as the pictures of a 3D model. Those that are not there are left out. */
  beside(names: string[]): Promise<Map<string, Bytes>>
  /** The file's name now. Saving as another kind changes it. */
  name: string
  light: boolean
  /** The file is only shown, as in a preview: nothing in it may change. */
  looking: boolean
  /** Whose name goes on comments and tracked changes. */
  who: string
}
export interface Field { id: string; label: string; value?: string; kind?: 'text' | 'number' | 'password' | 'area' | 'choice' | 'range' | 'color'; options?: string[]; min?: number; max?: number; live?(v: string): void }

type Kid = Node | string | null | undefined | false
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false || v === null) continue
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener)
    else if (k === 'style') e.style.cssText = String(v)
    else if (k in e && typeof v !== 'string') (e as unknown as Record<string, unknown>)[k] = v
    else e.setAttribute(k, v === true ? '' : String(v))
  }
  for (const c of kids) if (c) e.append(c)
  return e
}

export const extOf = (name: string) => { const m = /[^/\\.]\.([^./\\]+)$/.exec(name); return m ? m[1].toLowerCase() : '' }
export const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
export const mac = /Mac|iPhone|iPad/.test(navigator.platform)
export const utf8 = (s: string) => new TextEncoder().encode(s) as Bytes

export function toBase64(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768))
  return btoa(s)
}
export function fromBase64(s: string): Bytes {
  const t = atob(s), b = new Uint8Array(t.length)
  for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i)
  return b
}

/** Text with its encoding and line ends, so saving writes back what was there. */
export interface Plain { text: string; bom: 'none' | 'utf8' | 'le' | 'be'; old: boolean; crlf: boolean; ends?: { of: string[]; lines: string[]; crlf: boolean } }
export function readPlain(b: Uint8Array): Plain {
  let text: string, bom: Plain['bom'] = 'none', old = false
  if (b[0] === 0xff && b[1] === 0xfe) { bom = 'le'; text = new TextDecoder('utf-16le').decode(b) }
  else if (b[0] === 0xfe && b[1] === 0xff) { bom = 'be'; text = new TextDecoder('utf-16be').decode(b) }
  else {
    if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) bom = 'utf8'
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { old = true; text = new TextDecoder('windows-1252').decode(b) }
  }
  const crlf = (text.match(/\r\n/g)?.length ?? 0) * 2 > (text.match(/\n/g)?.length ?? 0)
  // A file that ends its lines in more than one way, or in the old Mac way, keeps the end of each line.
  const of = text.match(/\r\n|\r|\n/g) ?? [], one = text.replace(/\r\n?/g, '\n')
  return { text: one, bom, old, crlf, ...(of.some((e) => e !== (crlf ? '\r\n' : '\n')) && { ends: { of, lines: one.split('\n'), crlf } }) }
}
const ANSI = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'
export function writePlain(p: Plain, text: string): Bytes {
  const e = p.ends?.crlf === p.crlf ? p.ends : undefined
  if (e) {
    // Lines before and after what changed are where they were; between them they are counted from the top.
    const now = text.split('\n'), n = now.length, more = n - e.lines.length, usual = p.crlf ? '\r\n' : e.of.every((x) => x === '\r') ? '\r' : '\n'
    let top = 0, low = 0
    while (top < n && top < e.lines.length && now[top] === e.lines[top]) top++
    while (low < n - top && low < e.lines.length - top && now[n - 1 - low] === e.lines[e.lines.length - 1 - low]) low++
    let last = ''
    // An empty line between "\r" and "\n" would be none: the two together are one end.
    text = now.map((l, i) => (i === n - 1 ? l : l + (last = ((i >= n - low ? e.of[i - more] : i < top || !more ? e.of[i] : usual) ?? usual).replace(/^\n$/, !l && last === '\r' ? '\r' : '\n')))).join('')
  } else if (p.crlf) text = text.replace(/\n/g, '\r\n')
  if (p.bom === 'le' || p.bom === 'be') {
    const b = new Uint8Array(text.length * 2 + 2), v = new DataView(b.buffer)
    v.setUint16(0, 0xfeff, p.bom === 'le')
    for (let i = 0; i < text.length; i++) v.setUint16(i * 2 + 2, text.charCodeAt(i), p.bom === 'le')
    return b
  }
  if (p.old) {
    const out = new Uint8Array(text.length)
    let fits = true
    for (let i = 0; i < text.length && fits; i++) {
      const c = text.charCodeAt(i), k = ANSI.indexOf(text[i])
      if (c < 128 || (c >= 160 && c < 256)) out[i] = c; else if (k >= 0) out[i] = 128 + k; else fits = false
    }
    if (fits) return out // otherwise a new letter does not exist in the old code page, and UTF-8 holds it
  }
  return utf8((p.bom === 'utf8' ? '\ufeff' : '') + text)
}

const P: Record<string, string> = {
  play: 'M7 4l13 8-13 8z', pause: 'M8 5v14M16 5v14', clock: 'M21 12a9 9 0 11-18 0 9 9 0 0118 0zM12 7v5l3 2',
  undo: 'M9 7L4 12l5 5M4 12h10a5 5 0 010 10h-2', redo: 'M15 7l5 5-5 5M20 12H10a5 5 0 000 10h2',
  bold: 'M7 4h6a4 4 0 010 8H7zM7 12h7a4 4 0 010 8H7z', italic: 'M10 4h8M6 20h8M14 4l-4 16', underline: 'M7 4v7a5 5 0 0010 0V4M5 20h14', strike: 'M4 12h16M16 7a4 4 0 00-4-2.5C9.500 4.500 8 5.800 8 7.500c0 1.700 1.500 2.800 4 3.500M8 16.500A4.500 4.500 0 0012 19c2.500 0 4.500-1.200 4.500-3.500 0-.7-.2-1.300-.6-1.800',
  color: 'M6 17L12 4l6 13M8.300 12.500h7.400', fill: 'M5 12l7-7 7 7-7 7zM9 3l3 3M20 16c1 1.500 1.500 2.300 1.500 3a1.500 1.500 0 01-3 0c0-.7.5-1.500 1.500-3z', clear: 'M5 5h13M11.500 5L9 19M14 14l6 6M20 14l-6 6',
  left: 'M4 6h16M4 11h10M4 16h16M4 21h10', center: 'M4 6h16M7 11h10M4 16h16M7 21h10', right: 'M4 6h16M10 11h10M4 16h16M10 21h10', justify: 'M4 6h16M4 11h16M4 16h16M4 21h16',
  bullets: 'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01', numbers: 'M10 6h10M10 12h10M10 18h10M4 5l1.500-1v5M4 13.500c1.500-1.500 3 0 2 1L4 17h3', indent: 'M4 5h16M11 10h9M11 14h9M4 19h16M4 9l3 3-3 3', outdent: 'M4 5h16M11 10h9M11 14h9M4 19h16M7 9l-3 3 3 3', spacing: 'M11 6h9M11 12h9M11 18h9M5 4v16M3 6l2-2 2 2M3 18l2 2 2-2',
  format: 'M9 4L7 20M17 4l-2 16M4 9h16M4 15h16', merge: 'M4 5h16v14H4zM4 12h4M20 12h-4M10 10l-2 2 2 2M14 10l2 2-2 2', wrap: 'M4 6h16M4 12h13a3 3 0 010 6h-4M15 16l-2 2 2 2M4 18h5', borders: 'M4 4h16v16H4zM4 12h16M12 4v16', sum: 'M18 5H6l7 7-7 7h12', sort: 'M7 4v16M4 17l3 3 3-3M13 6h8M13 12h6M13 18h4', filter: 'M4 5h16l-6 8v6l-4-2v-4z', freeze: 'M4 4h16v16H4zM4 9h16M9 4v16',
  pointer: 'M6 3l13 9-6 1.500L10 20z', text: 'M5 6V4h14v2M12 4v16M9 20h6', pen: 'M4 20l1-5L16 4l4 4L9 19zM13 7l4 4', marker: 'M9 14l-3 3v3h6l1-2M9 14l7-10 5 4-8 10zM3 21h18', eraser: 'M8 20L3 15 14 4l7 7-9 9zM8.500 9.500l7 7M8 20h12', shape: 'M4 4h10v10H4zM20 15a5 5 0 11-10 0 5 5 0 0110 0z', area: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4', crop: 'M7 2v15h15M2 7h15v15',
  retouch: 'M4 20c3 0 5-1 5-4a2.500 2.500 0 015 0c0 3-4 4-10 4zM12.500 13L19 4l2 2-7 9', hard: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 9a3 3 0 100 6 3 3 0 000-6z', mask: 'M4 5h16v14H4zM12 8a4 4 0 100 8 4 4 0 000-8z', half: 'M12 4a8 8 0 100 16zM12 4a8 8 0 010 16',
  width: 'M4 5h16M4 10.500h16M4 11.500h16M4 17.200h16M4 18.500h16M4 19.800h16', opacity: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 3v18M12 7h6.500M12 11h8.500M12 15h8M12 19h5',
  rotate: 'M20 5v5h-5M19.500 10A8 8 0 1020 14', flip: 'M12 3v18M9 7L3 17h6zM15 7l6 10h-6z', adjust: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 7a2 2 0 11-.01 0M9 17a2 2 0 11-.01 0', front: 'M4 4h10v10H4zM17 10h3v10H10v-3', back: 'M10 10h10v10H10zM7 14H4V4h10v3', delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3', turn: 'M20 5v5h-5M19.500 10A8 8 0 1020 14M12 12h.01', scale: 'M4 14v6h6M4 20L20 4M14 4h6v6', snap: 'M6 4v8a6 6 0 0012 0V4h-4v8a2 2 0 01-4 0V4zM6 8h4M14 8h4', add: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9', focus: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M12 9a3 3 0 100 6 3 3 0 000-6z',
  comment: 'M4 5h16v11h-9l-4 4v-4H4zM8 9h8M8 12h5', track: 'M4 20l1-4L15 6l3 3L8 19zM13 20h7M17 4l3 3', check: 'M5 13l4 4L19 7', reply: 'M9 7L4 12l5 5M4 12h9a7 7 0 017 7',
  chart: 'M4 20h16M7 20v-7M12 20V6M17 20v-10', picture: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.500 9h.01', table: 'M4 5h16v14H4zM4 10h16M4 14.500h16M10 5v14', link: 'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1', break: 'M6 3v6h12V3M6 21v-6h12v6M3 12h2M8 12h3M13 12h3M19 12h2',
  join: 'M4 4h6v6H4zM14 14h6v6h-6zM10 7h7v7', group: 'M4 4h10v10H4zM10 10h10v10H10z',
  search: 'M16 16l5 5M18 11a7 7 0 11-14 0 7 7 0 0114 0z', save: 'M12 4v11M7 11l5 5 5-5M5 20h14', more: 'M5 12h.01M12 12h.01M19 12h.01', side: 'M4 5h16v14H4zM15 5v14', down: 'M7 10l5 5 5-5', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', eye: 'M3 12s3.500-6 9-6 9 6 9 6-3.500 6-9 6-9-6-9-6zM14.500 12a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0z', up: 'M7 14l5-5 5 5',
}
export function icon(id: string): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ico'); s.setAttribute('aria-hidden', 'true')
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  p.setAttribute('d', P[id] ?? P.more); s.append(p)
  return s
}
