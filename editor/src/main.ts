/**
 * The editor's frame: one toolbar, one undo, one find and one save for every kind of file. What differs between a
 * letter, a sheet, a photo and a PDF is only the surface in the middle, and the toolbar shows whatever fits what
 * is selected there.
 */
import { blank } from './blank'
import { h, type Ask, icon, extOf, mac, toBase64, fromBase64, type Bytes, type Field, type Find, type Frame, type More, type Surface, type ToolId, type ToolState } from './kit'
import { openText, isText } from './text'
import { openPage } from './page'

import type { Hub } from './hub'

type Open = (name: string, bytes: Bytes, frame: Frame) => Promise<Surface>
declare global { interface Window { VeinPart: Record<string, Open>; VeinHub: Hub; VeinNumber: (pattern: string, v: number) => string; VeinWorker: () => string; VeinData: (id: string) => Promise<string> } }

// ---- parts that are unpacked when first needed

async function unpack(id: string): Promise<string> {
  const packed = document.getElementById('part-' + id)!.textContent!
  const s = new Blob([fromBase64(packed)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Response(s).text()
}
const got = new Map<string, Promise<void>>()
function part(id: string): Promise<void> {
  if (!got.has(id)) got.set(id, unpack(id).then((code) => new Promise((ok, no) => {
    const s = h('script', { src: URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), onload: () => ok(), onerror: () => no(new Error('A part of the editor did not load.')) })
    document.head.append(s)
  })))
  return got.get(id)!
}
let worker = ''
window.VeinPart = {}
window.VeinWorker = () => worker
window.VeinData = unpack

const PAGES = 'docx docm dotx doc dot md markdown mdx odt ott rtf', SHEETS = 'xlsx xlsm xltx ods ots csv tsv', DECKS = 'pptx pptm potx ppsx odp otp', PICTURES = 'png jpg jpeg jpe jfif webp gif bmp avif ico cur psd psb tif tiff tga qoi ppm pgm pbm pnm pam hdr exr dds jxl heic heif cr2 nef x3f'
/** Shown, and not changed. `TABLES` go through the grid, as an .xlsx made from them in memory. */
const OLD_DECKS = 'ppt pps pot', VIEWS = 'eml msg', DRAWINGS = 'vsdx vstx', TABLES = 'xls xlt', LIVE = 'eml msg epub', LOOKS = 'svg avif ico cur exr jxl ttf otf woff woff2', TYPES = 'ttf otf woff woff2'
const has = (list: string, e: string) => ` ${list} `.includes(` ${e} `)
const MODELS = 'glb gltf vrm obj stl ply fbx blend'
export const canEdit = (name: string) => { const e = extOf(name); return has(`${PAGES} ${SHEETS} ${TABLES} ${DECKS} ${OLD_DECKS} ${PICTURES} ${MODELS} ${LIVE} ${TYPES} ${DRAWINGS} pdf`, e) }

/** Whether what is on the page was chosen for someone who only looks. Then it is no good to edit in, and `look` opens the file again. Ask `viewing()` and never `looking` wherever a surface is chosen. */
let viewed = false
const viewing = () => (looking ? (viewed = true) : false)
/** The kind that takes the changes of a file which is itself never written. */
const NEXT: Record<string, string> = { doc: 'docx', dot: 'docx', xls: 'xlsx', xlt: 'xlsx', ppt: 'pptx', pps: 'pptx', pot: 'pptx', msg: 'eml', cr2: 'jpg', nef: 'jpg', x3f: 'jpg', heic: 'jpg', heif: 'jpg' }

async function surfaceFor(name: string, bytes: Bytes): Promise<Surface> {
  viewed = false
  const e = extOf(name)
  // What a file is counts, not what it is called.
  const is = (...b: number[]) => b.every((x, i) => bytes[i] === x)
  const pdf = is(0x25, 0x50, 0x44, 0x46), picture = is(0x89, 0x50, 0x4e, 0x47) || is(0xff, 0xd8, 0xff) || is(0x38, 0x42, 0x50, 0x53) || is(0x47, 0x49, 0x46, 0x38)
  const old = is(0xd0, 0xcf, 0x11, 0xe0), zip = is(0x50, 0x4b), view = async () => { await part('view'); return window.VeinPart.view(name, bytes, frame) }
  // Old programs also called Rich Text .doc.
  if (has('rtf doc dot', e) && !old && !zip) {
    if (new TextDecoder('latin1').decode(bytes.subarray(0, 200)).includes('{\\rt')) { await part('hub'); const o = window.VeinHub.rtf(bytes); return copies(await lent(name, bytes, { file: o.docx, ext: 'docx', back: o.back }), 'odt', async (b, lost) => window.VeinHub.toOdt(b, lost), 'docx') }
    if (e === 'rtf') throw new Error('This is not a Rich Text file, or it is damaged.')
  }
  if (has(LIVE, e) && (e === 'epub' || !viewing())) { await part('view'); return window.VeinPart[e === 'epub' ? 'book' : 'letter'](name, bytes, frame) }
  if (has('doc dot', e) && !zip) {
    if (!old) return view() // A page of the web by that name.
    await part('view'); const b = window.VeinDoc(bytes); return beside(await openPage(name + '.docx', b, frame), bytes, b, 'docx', window.VeinDocGone(bytes))
  }
  if ((has(LOOKS, e) && !picture && viewing()) || (has(VIEWS, e) && !picture && !pdf)) return view()
  if (has(TYPES, e) && !zip && !pdf && !picture) { await part('face'); return window.VeinPart.face(name, bytes, frame) }
  if (has(DRAWINGS, e) && !pdf && !picture) { await part('flow'); return window.VeinPart.flow(name, bytes, frame) }
  if (has(OLD_DECKS, e) && !zip && !pdf && !picture) {
    await part('view'); const b = window.VeinPpt(bytes); await part('deck'); return beside(await window.VeinPart.deck(name + '.pptx', b, frame), bytes, b, 'pptx', window.VeinPptGone(bytes))
  }
  if (has('ods ots', e) && !old) { await part('hub'); const o = window.VeinHub.ods(bytes); return lent(name, bytes, { file: o.xlsx, ext: 'xlsx', back: (b, lost) => o.back(b, window.VeinNumber, lost) }) }
  if (has(TABLES, e) && (old || !zip)) { await part('view'); const only = viewing(), b = window.VeinTables(name, bytes, !only), gone = only ? [] : window.VeinGone(bytes); await part('sheet'); const s = await window.VeinPart.sheet(name + '.xlsx', b, frame); return only ? s : beside(s, bytes, b, 'xlsx', gone) }
  if (is(0x67, 0x6c, 0x54, 0x46) || has(MODELS, e)) { await part('scene'); return window.VeinPart.scene(name, bytes, frame) }
  if (pdf || picture || (has(PICTURES + ' pdf', e) && bytes.length)) {
    if (pdf && !worker) worker = URL.createObjectURL(new Blob([await unpack('worker')], { type: 'text/javascript' }))
    await part('board'); return window.VeinPart.board(name, bytes, frame)
  }
  if (has(SHEETS, e) || has(TABLES, e)) {
    await part('sheet'); const s = await window.VeinPart.sheet(name, bytes, frame); if (has('csv tsv', e)) return s
    return copies(s, 'ods', (b, lost) => window.VeinHub.toOds(b, window.VeinNumber, lost), 'plain')
  }
  if (has('odp otp', e) && !old) { await part('hub'); const o = window.VeinHub.odp(bytes); return lent(name, bytes, { file: o.pptx, ext: 'pptx', back: o.back }) }
  if (has(DECKS, e) || has(OLD_DECKS, e)) { await part('deck'); return copies(await window.VeinPart.deck(name, bytes, frame), 'odp', (b, lost) => window.VeinHub.toOdp(b, lost)) }
  if (has('odt ott', e)) { await part('hub'); const o = window.VeinHub.odt(bytes); return lent(name, bytes, { file: o.docx, ext: 'docx', back: o.back }) }
  if (has('md markdown mdx', e)) return openPage(name, bytes, frame)
  if (has(PAGES, e) || has('doc dot', e)) {
    return copies(copies(await openPage(name, bytes, frame), 'odt', (b, lost) => window.VeinHub.toOdt(b, lost)), 'rtf', (b, lost) => window.VeinHub.toRtf(b, lost))
  }
  if (isText(bytes)) return openText(name, bytes, frame)
  throw new Error('This kind of file cannot be edited in Vein yet.')
}

/** Files of other programs are edited as the Office file they would be, and what was changed goes back into their own file. */
/** A file of an old program, which the editor knows only as one of its successor. A change makes that one beside it, and the old one stays as it is. */
function beside(s: Surface, bytes: Bytes, file: Bytes, to: string, gone: string[]): Surface {
  const save = s.save, first = s.revision(), from = extOf(name)
  let told = !gone.length
  return Object.assign(s, {
    saves: () => (extOf(name) === from && s.revision() !== first ? to : undefined),
    async save(as?: string) {
      if (as && as !== to) return save.call(s, as)
      const b = await save.call(s)
      if (!as && b === file && extOf(name) === from) return bytes
      if (as && !told) { told = true; frame.say(`The new file has no ${gone.join(', ').replace(/, ([^,]*)$/, ' and $1')}. They stay in the old one, which is as it was.`) }
      return b
    },
  })
}
async function lent(name: string, bytes: Bytes, hub: { file: Bytes; ext: string; back(b: Uint8Array, lost: Set<string>): Bytes | Promise<Bytes> }): Promise<Surface> {
  let s: Surface; if (hub.ext === 'xlsx') { await part('sheet'); s = await window.VeinPart.sheet(name + '.xlsx', hub.file, frame) } else if (hub.ext === 'pptx') { await part('deck'); s = await window.VeinPart.deck(name + '.pptx', hub.file, frame) } else s = await openPage(name + '.docx', hub.file, frame)
  const save = s.save, told = new Set<string>()
  return Object.assign(s, {
    formats: [hub.ext, ...(s.formats ?? [])],
    async save(as?: string) {
      if (as && as !== hub.ext) return save.call(s, as)
      const b = await save.call(s)
      if (as) return window.VeinHub.clean(b); if (b === hub.file) return bytes
      // What the format has no word for is said once, while the other kind of file can still be chosen.
      const lost = new Set<string>(), o = await hub.back(b, lost), news = [...lost].filter((x) => !told.has(x)); for (const x of news) told.add(x)
      if (news.length) frame.say(`Saved without its ${news.join(' and ')}: this kind of file has no way to keep them. Saving a copy as ${{ xlsx: 'Excel', pptx: 'PowerPoint' }[hub.ext] ?? 'Word'} keeps them.`); return o
    },
  })
}

/** The other way round: a file of Office also saves a copy as OpenDocument or Rich Text. */
function copies(s: Surface, ext: string, make: (b: Bytes, lost: Set<string>) => Bytes | Promise<Bytes>, by?: string): Surface {
  const save = s.save
  return Object.assign(s, { formats: [ext, ...(s.formats ?? [])], async save(as?: string) { if (as !== ext) return save.call(s, as); const b = await save.call(s, by); await part('hub'); const lost = new Set<string>(), o = await make(b, lost); if (lost.size) frame.say(ext === 'rtf' ? `The copy is without its ${[...lost].join(' and ')}: Rich Text has no way to keep them.` : `The copy is without its ${[...lost].join(' and ')}. OpenDocument keeps those in another way, which Vein cannot write yet.`); return o } })
}

// ---- the frame

const app = document.getElementById('app')!
const tools = h('div', { class: 'tools', role: 'toolbar', 'aria-label': 'Tools' })
const over = h('button', { class: 't', title: 'All tools', 'aria-label': 'All tools', onclick: () => allTools() }, icon('search'), 'All tools')
const sideButton = h('button', { class: 't', title: 'Show or hide the side panel', 'aria-label': 'Side panel', onclick: () => { sideOn = !sideOn; side.hidden = !sideOn; sideButton.classList.toggle('on', sideOn) } }, icon('side'))
const saveButton = h('button', { class: 't main', onclick: () => save() }, 'Save')
const stage = h('div', { class: 'stage' }), side = h('div', { class: 'side' })
const findBar = h('div', { class: 'find', hidden: true })
const left = h('span', { class: 'grow' }), right = h('span')
const zoomer = h('span')
app.append(h('div', { class: 'bar' }, tools, over, sideButton, saveButton), findBar, h('div', { class: 'work' }, stage, side), h('div', { class: 'foot', role: 'status' }, left, zoomer, right))

let owner = 'Me', ordering: string | null = null // whose name goes on comments and tracked changes
let now: Surface | null = null, name = '', saved: number | string = 0, sideOn = innerWidth > 640, hosted = false, readOnly = false, looking = false
const root = document.documentElement

const frame: Frame = {
  touch: () => { if (!due) { due = true; requestAnimationFrame(draw) } },
  say(text) { said = text; document.querySelector('.toast')?.remove(); const t = h('div', { class: 'toast', role: 'alert' }, text); document.body.append(t); setTimeout(() => t.remove(), 4500) },
  pick: (accept) => new Promise((ok) => {
    const i = h('input', { type: 'file', accept })
    i.onchange = async () => { const f = i.files?.[0]; ok(f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null) }
    i.oncancel = () => ok(null)
    i.click()
  }),
  ask,
  give(to, b) { if (hosted) { outgoing = { to, b64: toBase64(b), rev: saved }; turn++; signal() } else download(to, b) },
  beside: (names) => (hosted && names.length ? new Promise((ok) => { sides = { names, got: new Map(), ok }; signal() }) : Promise.resolve(new Map())),
  get name() { return name },
  get who() { return ordering ?? owner },
  get light() { return root.classList.contains('light') },
  get looking() { return looking },
}

const NAMES: Record<ToolId, string> = {
  undo: 'Undo', redo: 'Redo', style: 'Style', font: 'Font', size: 'Size', bold: 'Bold', italic: 'Italic', underline: 'Underline', strike: 'Strikethrough', color: 'Color', fill: 'Fill or highlight', clear: 'Clear formatting',
  left: 'Align left', center: 'Center', right: 'Align right', justify: 'Justify', bullets: 'Bulleted list', numbers: 'Numbered list', indent: 'Indent', outdent: 'Outdent', spacing: 'Line spacing',
  format: 'Number format', merge: 'Merge or split cells', wrap: 'Wrap text', borders: 'Borders', sum: 'Sum', sort: 'Sort', filter: 'Filter', freeze: 'Freeze rows and columns',
  pointer: 'Select', text: 'Add text', pen: 'Pen', marker: 'Highlighter', eraser: 'Eraser', shape: 'Shapes', retouch: 'Paint and retouch', hard: 'Edge of the brush', area: 'Select an area', crop: 'Crop', width: 'Line width', opacity: 'Opacity', rotate: 'Rotate', flip: 'Flip', adjust: 'Adjust colors', front: 'Bring forward', back: 'Send backward', delete: 'Delete',
  move: 'Move', turn: 'Turn', scale: 'Resize', snap: 'Move in steps', add: 'Add to the scene', focus: 'Show all or what is selected',
  comment: 'Comment', track: 'Track changes', chart: 'Insert chart', picture: 'Insert picture', table: 'Insert table', link: 'Link', break: 'Page break', zoom: 'Zoom',
}
const KEYS: Partial<Record<ToolId, string>> = { undo: 'Z', redo: mac ? '⇧Z' : 'Y', bold: 'B', italic: 'I', underline: 'U', link: 'K' }
const keyName = (k?: string) => (k ? (mac ? '⌘' : 'Ctrl+') + k : '')
const ORDER: ToolId[][] = [
  ['undo', 'redo'], ['add'], ['move', 'turn', 'scale', 'snap', 'focus'], ['pointer', 'area', 'crop', 'text', 'pen', 'marker', 'retouch', 'eraser', 'shape'], ['width', 'hard', 'opacity'],
  ['style', 'font', 'size'], ['bold', 'italic', 'underline', 'strike', 'color', 'fill', 'borders', 'clear'],
  ['left', 'center', 'right', 'justify'], ['bullets', 'numbers', 'outdent', 'indent', 'spacing'],
  ['format', 'merge', 'wrap', 'sum', 'sort', 'filter', 'freeze'], ['rotate', 'flip', 'adjust', 'front', 'back', 'delete'], ['chart', 'picture', 'table', 'link', 'comment', 'track', 'break'],
]
const FONTS = ['Arial', 'Aptos', 'Calibri', 'Cambria', 'Courier New', 'Georgia', 'Helvetica', 'Segoe UI', 'Times New Roman', 'Trebuchet MS', 'Verdana']
const CHOICES: Partial<Record<ToolId, () => [string, string][]>> = {
  spacing: () => ['1', '1.15', '1.5', '2', '2.5', '3'].map((v) => [v, v]),
  format: () => [['General', 'General'], ['0', 'Number'], ['0.00', 'Number, 2 decimals'], ['#,##0.00', 'Thousands'], ['"$"#,##0.00', 'Dollars'], ['[$€-2] #,##0.00', 'Euros'], ['0%', 'Percent'], ['0.00%', 'Percent, 2 decimals'], ['yyyy-mm-dd', 'Date'], ['d mmmm yyyy', 'Long date'], ['h:mm', 'Time'], ['0.00E+00', 'Scientific'], ['@', 'Text']],
  borders: () => [['all', 'All borders'], ['outer', 'Outside'], ['bottom', 'Bottom'], ['top', 'Top'], ['none', 'None']],
  sum: () => [['SUM', 'Sum'], ['AVERAGE', 'Average'], ['COUNT', 'Count'], ['MAX', 'Largest'], ['MIN', 'Smallest']],
  chart: () => [['column', 'Columns'], ['bar', 'Bars'], ['line', 'Lines'], ['area', 'Areas'], ['pie', 'Pie'], ['doughnut', 'Ring'], ['scatter', 'Points'], ['bubble', 'Bubbles'], ['radar', 'Radar']],
  sort: () => [['up', 'A to Z'], ['down', 'Z to A']],
  freeze: () => [['here', 'Up to the selected cell'], ['row', 'First row'], ['column', 'First column'], ['none', 'Nothing']],
  area: () => [['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['free', 'By hand'], ['same', 'Same color']],
  shape: () => [['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['line', 'Line'], ['arrow', 'Arrow'], ['cover', 'Cover']],
  retouch: () => [['heal', 'Make a spot vanish'], ['clone', 'Copy from another place'], ['brush', 'Brush'], ['pencil', 'Pencil: whole pixels'], ['gradient', 'Color gradient'], ['blurs', 'Blur'], ['sharpens', 'Sharpen'], ['smudge', 'Smudge'], ['dodge', 'Lighten'], ['burn', 'Darken'], ['sponge', 'Take color away'], ['redeye', 'Red eyes'], ['drop', 'Take a color from the picture']],
  hard: () => [['0', 'Soft'], ['50', 'Half soft'], ['80', 'Nearly hard'], ['100', 'Hard']],
  width: () => ['1', '2', '3', '5', '8', '12', '20', '40', '80', ...(now?.state('hard') ? ['150', '300'] : [])].map((v) => [v, v + ' px']),
  opacity: () => ['100', '75', '50', '25', '10'].map((v) => [v, v + '%']),
  rotate: () => [['90', 'Right'], ['-90', 'Left'], ['180', 'Upside down']],
  flip: () => [['x', 'Left to right'], ['y', 'Top to bottom']],
}
const COLORS = '#000000 #434343 #666666 #999999 #cccccc #ffffff #c00000 #e5566b #ed7d31 #ffc000 #ffff00 #92d050 #00b050 #00b0b0 #00b0f0 #0070c0 #1f3864 #7030a0 #b05cc8 #8b5a2b'.split(' ')

let due = false, shape = '', aside: HTMLElement | null | undefined = null
function draw() {
  due = false
  const s = now
  if (!s) return
  const st = new Map<ToolId, ToolState>()
  for (const g of ORDER) for (const id of g) { const v = s.state(id); if (v) st.set(id, v) }
  // Comments and tracked changes have a panel only while there are any.
  if (s.side !== aside) { aside = s.side; side.replaceChildren(...(aside ? [aside] : [])); side.hidden = !aside || !sideOn; sideButton.hidden = !aside; sideButton.classList.toggle('on', sideOn) }
  const next = [...st.keys()].join()
  if (next !== shape) { shape = next; build(st) }
  for (const [id, v] of st) {
    const b = tools.querySelector<HTMLElement>(`[data-t="${id}"]`)
    if (!b) continue
    if (b instanceof HTMLButtonElement) { b.disabled = v.able === false || (readOnly && id !== 'pointer'); b.classList.toggle('on', !!v.on); b.setAttribute('aria-pressed', String(!!v.on)) }
    if (b instanceof HTMLSelectElement || b instanceof HTMLInputElement) {
      if (document.activeElement === b) continue
      const val = v.value ?? ''
      if (b instanceof HTMLSelectElement && ![...b.options].some((o) => o.value === val)) b.add(new Option(val, val), 0)
      b.value = val
    }
    const dot = b.querySelector<HTMLElement>('.dot')
    if (dot) dot.style.background = v.value || 'transparent'
  }
  left.textContent = s.status()
  const z = s.state('zoom')
  zoomer.textContent = z?.value ?? ''
  const dirty = s.revision() !== saved
  saveButton.disabled = !dirty || readOnly
  saveButton.textContent = dirty || readOnly ? 'Save' : 'Saved'
  signal()
}
function build(st: Map<ToolId, ToolState>) {
  tools.replaceChildren()
  for (const g of ORDER) {
    const here = g.filter((id) => st.has(id))
    if (!here.length) continue
    if (tools.childElementCount) tools.append(h('span', { class: 'gap' }))
    for (const id of here) tools.append(toolFor(id, st.get(id)!))
  }
}
function toolFor(id: ToolId, st: ToolState): HTMLElement {
  const label = st.name ?? NAMES[id], tip = label + (KEYS[id] ? ` (${keyName(KEYS[id])})` : '')
  const run = (v?: string) => { now?.run(id, v); frame.touch() }
  if (id === 'style' || id === 'font') {
    const all: [string, string][] = id === 'font' ? FONTS.map((f) => [f, f]) : (st.options ?? []).map(([v, n]) => [v, n])
    const s = h('select', { class: 'pickv', 'data-t': id, title: tip, 'aria-label': label, onchange: () => { run(s.value); now?.focus() } }, ...all.map(([v, n]) => new Option(n, v)))
    return s
  }
  if (id === 'size') {
    const i = h('input', { class: 'pickv small', 'data-t': id, title: tip, 'aria-label': label, inputmode: 'decimal', onchange: () => { if (parseFloat(i.value) > 0) run(String(parseFloat(i.value))); now?.focus() } })
    i.setAttribute('list', 'sizes')
    return i
  }
  const tint = id === 'color' || id === 'fill'
  const b = h('button', { class: 't' + (tint ? ' tint' : ''), 'data-t': id, title: tip, 'aria-label': label, onmousedown: (e: Event) => e.preventDefault() }, icon(st.icon ?? id), tint && h('span', { class: 'dot' }), CHOICES[id] && !tint && null)
  b.onclick = () => {
    if (tint) return colors(b, id === 'fill', run)
    if (id === 'table') return tableSize(b, run)
    const own = now?.state(id)?.options
    if (own?.some((o) => o[2])) return drawings(b, own, run)
    if (own || CHOICES[id]) return menu(b, (own ?? CHOICES[id]!()).map(([v, n]) => ({ name: n, run: () => run(v) })))
    run()
  }
  return b
}
document.body.append(h('datalist', { id: 'sizes' }, ...['8', '9', '10', '11', '12', '14', '16', '18', '20', '24', '28', '36', '48', '72', '96'].map((v) => new Option(v, v))))

// ---- menus and questions

let shut = () => {}
function float(at: HTMLElement, body: HTMLElement) {
  shut()
  const r = at.getBoundingClientRect()
  document.body.append(body)
  body.style.left = Math.max(6, Math.min(r.left, innerWidth - body.offsetWidth - 6)) + 'px'
  body.style.top = r.bottom + 4 + 'px'
  const away = (e: Event) => { if (!body.contains(e.target as Node)) { e.stopPropagation(); shut() } }
  const key = (e: KeyboardEvent) => {
    const all = [...body.querySelectorAll<HTMLElement>('button,input')], i = all.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') { shut(); now?.focus() } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') all[(i + 1) % all.length]?.focus(); else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') all[(i - 1 + all.length) % all.length]?.focus(); else return
    e.preventDefault(); e.stopPropagation()
  }
  shut = () => { body.remove(); removeEventListener('pointerdown', away, true); removeEventListener('keydown', key, true); shut = () => {} }
  addEventListener('pointerdown', away, true); addEventListener('keydown', key, true)
}
function menu(at: HTMLElement, items: { name: string; keys?: string; run(): void }[]) {
  float(at, h('div', { class: 'menu', role: 'menu' }, ...items.map((i) => h('button', { role: 'menuitem', onmousedown: (e: Event) => e.preventDefault(), onclick: () => { shut(); i.run() } }, i.name, i.keys && h('span', { class: 'k' }, i.keys)))))
}
function drawings(at: HTMLElement, items: [string, string, string?][], run: (v?: string) => void) {
  float(at, h('div', { class: 'menu shapes' }, ...items.map(([v, n, d]) => { if (!v) return h('div', { class: 'head' }, n); const b = h('button', { title: n, 'aria-label': n, onmousedown: (e: Event) => e.preventDefault(), onclick: () => { shut(); run(v) } }); b.innerHTML = d ?? ''; return b })))
}
function colors(at: HTMLElement, none: boolean, run: (v?: string) => void) {
  const own = h('input', { type: 'color', 'aria-label': 'Another color', style: 'width:100%;height:28px;border:0;background:none', onchange: () => { shut(); run(own.value) } })
  float(at, h('div', { class: 'menu' }, h('div', { class: 'swatches' }, ...COLORS.map((c) => h('button', { style: 'background:' + c, title: c, 'aria-label': c, onmousedown: (e: Event) => e.preventDefault(), onclick: () => { shut(); run(c) } }))), h('button', { onmousedown: (e: Event) => e.preventDefault(), onclick: () => { shut(); run('') } }, none ? 'No fill' : 'Automatic'), own))
}
function tableSize(at: HTMLElement, run: (v?: string) => void) {
  const head = h('div', { class: 'head' }, 'Table')
  const cells: HTMLElement[] = []
  const g = h('div', { class: 'grid10' })
  for (let r = 1; r <= 8; r++) for (let c = 1; c <= 8; c++) {
    const see = () => { head.textContent = `${r} × ${c}`; cells.forEach((x, i) => x.classList.toggle('at', Math.floor(i / 8) < r && i % 8 < c)) }
    const b = h('button', { 'aria-label': `${r} by ${c}`, onmouseenter: see, onfocus: see, onmousedown: (e: Event) => e.preventDefault(), onclick: () => { shut(); run(`${r},${c}`) } })
    cells.push(b); g.append(b)
  }
  float(at, h('div', { class: 'menu' }, head, g))
}
function ask(title: string, fields: Field[], ok = 'OK'): Promise<Record<string, string> | null> {
  if (answers) {
    const a = answers, lack = fields.filter((f) => a[f.id] === undefined && f.value === undefined)
    if (!lack.length && (fields.some((f) => a[f.id] !== undefined) || a.yes)) return Promise.resolve(Object.fromEntries(fields.map((f) => [f.id, a[f.id] ?? f.value ?? ''])))
    asked = `${title}. This needs answers: ${fields.map((f) => `${f.id} (${f.label}${f.options ? ': ' + f.options.join(', ') : ''}${f.value ? ', now ' + f.value : ''})`).join('; ') || 'yes'}`
    return Promise.resolve(null)
  }
  return new Promise((done) => {
    const get: Record<string, () => string> = {}
    const rows = fields.map((f) => {
      const i = f.kind === 'choice' ? h('select', {}, ...(f.options ?? []).map((o) => new Option(o, o))) : f.kind === 'area' ? h('textarea', { rows: '4' }) : h('input', { type: f.kind ?? 'text', min: f.min?.toString(), max: f.max?.toString() })
      i.value = f.value ?? ''
      if (f.live) i.addEventListener('input', () => f.live!(i.value))
      get[f.id] = () => i.value
      return h('label', {}, f.label, i)
    })
    const end = (yes: boolean) => { veil.remove(); done(yes ? Object.fromEntries(Object.entries(get).map(([k, g]) => [k, g()])) : null); now?.focus() }
    const veil = h('div', { class: 'veil' + (fields.some((f) => f.kind === 'range') ? ' beside' : ''), onmousedown: (e: Event) => { if (e.target === veil) end(false) } },
      h('form', { class: 'box', role: 'dialog', 'aria-label': title, onsubmit: (e: Event) => { e.preventDefault(); end(true) }, onkeydown: (e: Event) => { e.stopPropagation(); if ((e as KeyboardEvent).key === 'Escape') end(false) } },
        h('h2', {}, title), h('div', { class: 'asks' }, ...rows), h('div', { class: 'row' }, h('button', { class: 't', type: 'button', onclick: () => end(false) }, 'Cancel'), h('button', { class: 't main' }, ok))))
    document.body.append(veil)
    ;(veil.querySelector('input,select,textarea,.main') as HTMLElement).focus()
  })
}
function toolList(s: Surface): More[] {
  const list: More[] = []
  for (const g of ORDER) for (const id of g) if (s.state(id)?.able !== false && s.state(id)) {
    const c = id === 'style' ? undefined : s.state(id)!.options?.map(([v, n]): [string, string] => [v, n]).filter(([v]) => v) ?? CHOICES[id]?.()
    if (c) for (const [v, n] of c) list.push({ name: `${s.state(id)!.name ?? NAMES[id]}: ${n}`, group: 'Toolbar', run: () => s.run(id, v) })
    else if (!['style', 'font', 'size', 'color', 'fill', 'table'].includes(id)) list.push({ name: s.state(id)!.name ?? NAMES[id], group: 'Toolbar', keys: keyName(KEYS[id]), run: () => s.run(id) })
  }
  list.push(...(s.more?.() ?? []))
  if (s.find) list.push({ name: 'Find and replace', group: 'Edit', keys: keyName('F'), run: () => openFind() })
  for (const f of s.formats ?? []) list.push({ name: `Save a copy as ${f.toUpperCase()}`, group: 'File', run: () => void copyAs(f) })
  return list
}
function allTools() {
  const s = now
  if (!s) return
  const list = toolList(s)
  const box = h('div', { class: 'all', role: 'listbox' })
  const q = h('input', { type: 'text', placeholder: 'What do you want to do?', 'aria-label': 'Find a tool' })
  let at = 0, shown: More[] = []
  const show = () => {
    const w = q.value.toLowerCase().split(/\s+/)
    shown = list.filter((m) => w.every((x) => (m.name + ' ' + m.group).toLowerCase().includes(x)))
    at = Math.min(at, Math.max(0, shown.length - 1))
    box.replaceChildren(...shown.map((m, i) => h('button', { type: 'button', class: i === at ? 'at' : '', onclick: () => go(m) }, m.name, h('span', { class: 'g' }, m.keys || m.group))))
    box.children[at]?.scrollIntoView({ block: 'nearest' })
  }
  const end = () => { veil.remove(); s.focus() }
  const go = (m?: More) => { end(); m?.run(); frame.touch() }
  const veil = h('div', { class: 'veil', onmousedown: (e: Event) => { if (e.target === veil) end() } }, h('div', { class: 'box', role: 'dialog', 'aria-label': 'All tools' }, q, box))
  q.oninput = () => { at = 0; show() }
  veil.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') end(); else if (e.key === 'ArrowDown') { at = Math.min(at + 1, shown.length - 1); show() } else if (e.key === 'ArrowUp') { at = Math.max(0, at - 1); show() } else if (e.key === 'Enter') go(shown[at]); else return
    e.preventDefault()
  }
  document.body.append(veil); show(); q.focus()
}

// ---- find

function openFind() {
  if (!now?.find) return
  findBar.hidden = false
  if (!findBar.childElementCount) {
    const q = h('input', { type: 'text', placeholder: 'Find', 'aria-label': 'Find', id: 'q' }), by = h('input', { type: 'text', placeholder: 'Replace with', 'aria-label': 'Replace with' })
    const exact = h('input', { type: 'checkbox' }), word = h('input', { type: 'checkbox' }), n = h('span', { style: 'color:var(--faint);min-width:64px' })
    const find = (): Find => ({ text: q.value, exact: exact.checked, word: word.checked })
    const go = (step: -1 | 0 | 1) => { const r = now?.find?.(find(), step); n.textContent = !q.value ? '' : r?.of ? `${r.at} of ${r.of}` : 'Not found' }
    const put = async (all: boolean) => { const k = await now?.replace?.(find(), by.value, all) ?? 0; if (all) frame.say(`Replaced ${k}.`); go(0); frame.touch() }
    q.oninput = exact.onchange = word.onchange = () => go(0)
    findBar.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape') closeFind(); else if (e.key === 'Enter') { e.preventDefault(); if (e.target === by) put(false); else go(e.shiftKey ? -1 : 1) } }
    findBar.append(q, h('button', { class: 't', title: 'Previous', 'aria-label': 'Previous', onclick: () => go(-1) }, icon('up')), h('button', { class: 't', title: 'Next', 'aria-label': 'Next', onclick: () => go(1) }, icon('down')), n,
      ...(now.replace && !looking ? [by, h('button', { class: 't', onclick: () => void put(false) }, 'Replace'), h('button', { class: 't', onclick: () => void put(true) }, 'Replace all')] : []),
      h('label', {}, exact, 'Match case'), h('label', {}, word, 'Whole words'), h('button', { class: 't', title: 'Close', 'aria-label': 'Close find', onclick: closeFind }, icon('close')))
  }
  const q = findBar.querySelector<HTMLInputElement>('#q')!
  q.focus(); q.select()
}
function closeFind() { findBar.hidden = true; now?.find?.({ text: '', exact: false, word: false }, 0); now?.focus() }

// ---- drawing while nobody sees the page
//
// A page that is covered by other windows gets no turns to draw. The grid of a workbook is only made ready in such
// turns, so it stayed a grey plate. While a file opens, a turn that does not come within a moment is taken anyway.
let drawUntil = 0, turns = 0
const drawing = new Map<number, () => void>(), nextFrame = window.requestAnimationFrame.bind(window), noFrame = window.cancelAnimationFrame.bind(window)
window.requestAnimationFrame = (f) => {
  if (performance.now() > drawUntil) return nextFrame(f)
  const id = --turns, off = () => { clearTimeout(late); noFrame(real); drawing.delete(id) }, now = (t: number) => { off(); f(t) }
  const late = setTimeout(() => now(performance.now()), 150), real = nextFrame(now)
  drawing.set(id, off)
  return id
}
window.cancelAnimationFrame = (id) => { if (id < 0) drawing.get(id)?.(); else noFrame(id) }

// ---- opening and saving

/** `back`: the bytes are not what lies on the disk, but unsaved work from before Vein stopped. */
let opening = 0, held: Bytes | null = null
function clear() {
  opening++; held = null; failure = ''; sides = null
  now?.close(); now = null; shape = ''; findBar.hidden = true; findBar.replaceChildren(); tools.replaceChildren(); side.replaceChildren(); aside = null; side.hidden = true
  stage.replaceChildren(h('div', { class: 'empty' }, 'Opening…'))
}
async function open(file: string, bytes: Bytes, back = false) {
  let fresh = false
  clear(); signal()
  const mine = opening
  drawUntil = Infinity
  if (looking) held = bytes
  name = file
  kept = null; keptAt = performance.now()
  try {
    // A file with nothing in it is a new one.
    const first = bytes.length ? null : await blank(extOf(file)) ?? (has('odt ott ods ots odp otp rtf', extOf(file)) ? await (await part('hub'), has('odp otp', extOf(file)) ? window.VeinHub.toOdp((await blank('pptx'))!, undefined, extOf(file) === 'otp') : window.VeinHub.blank(extOf(file))) : null); if (first) { bytes = first; back = true; fresh = true }
    const s = await surfaceFor(file, bytes)
    // Another file came while this one was still being read.
    if (mine !== opening) { s.close(); return }
    // Looking turned into editing while it was read.
    if (viewed && !looking) { s.close(); void open(file, bytes, back); return }
    // A draft of an old kind is already of the new one. It still goes beside the old file and never into it.
    const old = extOf(file), next = back && !fresh ? (NEXT[old] === 'jpg' && bytes[0] === 0x89 ? 'png' : NEXT[old]) : undefined
    if (next && !s.saves?.()) { const more = s.saves; s.saves = () => (extOf(name) === old ? next : more?.()) }
    stage.replaceChildren(s.el)
    now = s; aside = null; saved = back ? 'none' : s.revision()
    if (back && !fresh) frame.say('Your unsaved changes from before Vein stopped are back. Save to keep them.')
    over.hidden = saveButton.hidden = false
    if (!looking) s.focus()
    draw()
    drawUntil = performance.now() + 6000
  } catch (e) {
    if (mine !== opening) return
    drawUntil = 0
    console.error(e)
    failure = e instanceof Error ? e.message : String(e)
    stage.replaceChildren(h('div', { class: 'empty' }, h('h1', {}, looking ? 'This file did not open' : 'This file did not open for editing'), failure))
    over.hidden = saveButton.hidden = sideButton.hidden = true; side.hidden = true
    signal()
  }
}
/** The name Vein knows a draft by. */
const DRAFT = '*'
let outgoing: { to: string; b64: string; rev: number | string; own?: boolean; whole?: boolean } | null = null, turn = 0, bad = 0, again: { as?: string; leave?: boolean } | null = null, failure = '', saving = false
/** `leave`: nobody will be here to read a refusal, so a file that cannot be written itself gets a copy beside it. */
async function save(as?: string, leave = false) {
  if (!now || looking || (readOnly && !as)) return
  // Vein is still taking the last one. What it is taking must not change under its hands.
  if (outgoing || saving) { if (!as || !again) again = { as, leave }; return }
  saving = true
  try {
    // A file that cannot hold what is in here now stays as it is. A new one beside it is made, and is the one that is edited from then on.
    const other = as ? undefined : now.saves?.(), rev = now.revision()
    const b = await now.save(as ?? other).catch((e) => { const only = !as && !other && leave && now?.copyOnly?.(); if (!only) throw e; as = only; return now!.save(as) })
    const to = as || other ? name.replace(/\.[^.]+$/, '') + '.' + (as ?? other) : name
    if (hosted) { outgoing = { to: other ? '/' + to : as ? to : '', b64: packed(b), rev, own: !!other, whole: !as || !!now.copyOnly?.() }; turn++; signal() }
    else { download(to, b); if (!as) saved = rev; if (other) { name = to; frame.say(`Saved as ${to}. The file it came from is as it was.`) } }
  } catch (e) { console.error(e); frame.say('Not saved. ' + (e instanceof Error ? e.message : e)); bad++; signal() }
  saving = false
  if (again && !outgoing) { const a = again; again = null; void save(a.as, a.leave) }
  frame.touch()
}
/** A piece of text in the browser ends at half a billion letters. */
const packed = (b: Bytes) => { if (b.length > 390e6) throw new Error('It would be larger than 390 MB, which is more than Vein can save.'); return toBase64(b) }
const copyAs = (f: string) => save(f)

// ---- only looking
//
// A pane that shows a file has this same page without its tools. Nothing a hand does here may change the file, so
// what would is stopped before any surface sees it. Whatever slips through is never saved: `dirty` stays 0, and
// when editing starts the file is opened afresh from its bytes.

function look(on: boolean) {
  if (looking === on) return
  looking = on
  root.classList.toggle('looking', on)
  findBar.hidden = true; findBar.replaceChildren()
  if (on || !now) return
  // Some kinds are drawn one way to look at and another way to edit.
  if ((now.revision() !== saved || viewed) && held) { void open(name, held); return }
  held = null; now.look?.(); now.focus(); draw()
}
// The keyboard stays with Vein's list until a hand uses the page. The grid takes it by itself when it has started.
let hand = -Infinity
for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => { hand = performance.now() }, { capture: true, passive: true })
const takes = HTMLElement.prototype.focus, front = window.focus.bind(window), mayTake = () => !looking || performance.now() - hand < 1000
HTMLElement.prototype.focus = function (how) { if (mayTake() || findBar.contains(this)) takes.call(this, how) }
window.focus = () => { if (mayTake()) front() }

const hint = () => { if (!document.querySelector('.toast')) frame.say('You are looking at this file. Choose the pencil to edit it.') }
const stopped = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation() }
const finding = (e: Event) => findBar.contains(e.target as Node)
for (const t of ['beforeinput', 'paste', 'cut', 'drop', 'dragstart', 'dblclick', 'contextmenu', 'compositionstart']) addEventListener(t, (e) => {
  if (!looking || finding(e)) return
  stopped(e)
  if (t === 'dblclick' || t === 'paste') hint()
}, true)
addEventListener('keydown', (e) => {
  if (!looking || finding(e)) return
  const c = mac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase()
  if (/^(arrow|page|home$|end$|escape$|shift$|control$|alt$|meta$)/.test(k) && !e.altKey) return
  if (c && (['c', 'a', 'f', '=', '+', '-', '0'].includes(k))) return
  stopped(e)
  if (!c && !e.altKey && k.length === 1) hint()
}, true)
// Slides move with the pointer, so there it only picks a slide from the list.
for (const t of ['pointerdown', 'pointermove']) addEventListener(t, (e) => {
  const slide = looking && !(e.target as Element).closest?.('video,audio') ? (e.target as Element).closest?.<HTMLElement>('.deck .mid>.table') : null
  if (!slide || !(t === 'pointerdown' || (e as PointerEvent).buttons)) return
  e.stopImmediatePropagation(); slide.focus({ preventScroll: true })
}, true)

// Every little while what is unsaved goes to Vein as a draft, so a crash costs seconds of work and not all of it.
// Not while someone types or draws, unless that goes on for long, and less often when it takes this file long.
let kept: number | string | null = null, keptAt = 0, cost = 0, touched = 0
for (const e of ['keydown', 'pointerdown', 'pointermove']) addEventListener(e, (v) => { if (e !== 'pointermove' || (v as PointerEvent).buttons) touched = performance.now() }, { capture: true, passive: true })
setInterval(async () => {
  const s = now, t = performance.now()
  if (!hosted || !s || readOnly || looking || saving || outgoing || s.busy?.()) return
  const rev = s.revision()
  if (rev === saved || rev === kept || t - keptAt < Math.max(8000, 60 * cost) || (t - touched < 1000 && t - keptAt < 40000)) return
  saving = true
  try {
    const b64 = packed(await s.save(s.saves?.()))
    if (s === now) { outgoing = { to: DRAFT, b64, rev }; turn++; signal() }
  } catch (e) { console.error(e); kept = rev }
  saving = false; keptAt = performance.now(); cost = keptAt - t
  if (again && !outgoing) { const a = again; again = null; void save(a.as, a.leave) }
}, 1000)
function download(to: string, b: Bytes) { const a = h('a', { href: URL.createObjectURL(new Blob([b])), download: to }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000) }

// ---- Vein on the other side
//
// Vein reads the page's title, which says whether something changed or waits to be taken, and talks through two
// hidden elements, because its own scripts and the page's cannot see each other in WebKit.

function signal() {
  if (!hosted) { document.title = (now && now.revision() !== saved ? '• ' : '') + (name || 'Vein editor'); return }
  document.title = `VE1 dirty=${now && !looking && now.revision() !== saved ? 1 : 0} save=${turn} size=${outgoing?.b64.length ?? 0} open=${now ? 1 : failure ? 2 : 0} bad=${bad} need=${sides ? 1 : 0}`
}
/**
 * What an agent does in here goes through the same tools and the same undo as a person's hands. A tool that would
 * ask something finds its answers in the question instead, and one without answers is told what it needs.
 */
interface Order extends Partial<Ask> { who?: string; tool?: string; answers?: Record<string, string>; find?: string; by?: string; from?: number }
let answers: Record<string, string> | null = null, asked = '', said = ''
async function order(q: Order): Promise<unknown> {
  const s = now
  if (!s) throw new Error(failure || 'No file is open in the editor.')
  if (q.tool !== undefined) {
    const list = toolList(s)
    if (!q.tool) return { tools: [...list.map((m) => m.name), ...Object.entries(NAMES).filter(([id, n]) => ['font', 'size', 'color', 'fill', 'style', 'table', 'zoom'].includes(id) && s.state(id as ToolId) && !list.some((m) => m.name === n)).map(([, n]) => n)], undo: s.state('undo')?.able, status: s.status() }
    const byName = Object.entries(NAMES).find(([, n]) => n.toLowerCase() === q.tool!.toLowerCase())?.[0] as ToolId | undefined, m = list.find((x) => x.name.toLowerCase() === q.tool!.toLowerCase())
    if (!m && !(byName && s.state(byName))) throw new Error('There is no such tool for what is selected now. An empty tool name lists them.')
    if (readOnly) throw new Error('This file can only be read.')
    answers = q.answers ?? {}; asked = ''; said = ''
    try { if (byName && (q.value !== undefined || !m)) s.run(byName, q.value); else m!.run(); await new Promise((ok) => setTimeout(ok, 120)) } finally { answers = null }
    if (asked) throw new Error(asked)
    return { did: q.tool, said: said || undefined, changed: s.revision() !== saved, status: s.status() }
  }
  if (q.find !== undefined) {
    const f: Find = { text: q.find, exact: false, word: false }
    if (q.by === undefined) { s.find?.(f, 0); await new Promise((ok) => setTimeout(ok, 150)); return { found: s.find?.(f, 0).of ?? 0 } }
    if (!s.replace) throw new Error('Words cannot be replaced in this kind of file.')
    return { replaced: await s.replace(f, q.by, true) }
  }
  if (q.do === 'write' && readOnly) throw new Error('This file can only be read.')
  const r = (await s.agent(q as Ask)) as { text?: string; more?: number }
  if (q.do === 'read' && r.text && r.text.length > 60000 + (q.from ?? 0)) { r.more = (q.from ?? 0) + 60000; r.text = r.text.slice(q.from ?? 0, r.more) } else if (r.text && q.from) r.text = r.text.slice(q.from)
  return r
}
const whole = () => { const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)) as Bytes; let at = 0; for (const p of parts) { all.set(p, at); at += p.length } parts = []; return all }
let answer = ''
const vin = document.getElementById('v-in')!, vout = document.getElementById('v-out')!
let sides: { names: string[]; got: Map<string, Bytes>; ok(m: Map<string, Bytes>): void } | null = null
let parts: Bytes[] = [], coming: { name: string; light: boolean; readonly?: boolean; look?: boolean; back?: boolean; who?: string } | null = null
vin.addEventListener('vein', () => {
  const m = JSON.parse(vin.textContent || '{}')
  vin.textContent = ''; vout.textContent = 'ok'
  if (!hosted) { hosted = true; signal() }
  if (m.open) { coming = m.open; parts = []; root.classList.toggle('light', !!m.open.light); readOnly = !!m.open.readonly; look(!!m.open.look); if (m.open.who) owner = m.open.who; clear(); signal() }
  if (m.look !== undefined && !coming) look(!!m.look)
  // Each piece is whole by itself, so a large file never has to be one long text.
  if (m.part) parts.push(fromBase64(m.part))
  if (m.need && sides) vout.textContent = JSON.stringify(sides.names)
  if (m.beside !== undefined && sides) { sides.got.set(m.beside, whole()) }
  if (m.besides && sides) { const s = sides; sides = null; s.ok(s.got); signal() }
  if (m.done && coming) { const b = whole(); void open(coming.name, b, coming.back); coming = null }
  if (m.dirty) vout.textContent = now && !looking && now.revision() !== saved ? '1' : '0'
  if (m.light !== undefined) root.classList.toggle('light', !!m.light)
  if (m.name && m.saved === undefined) name = m.name
  if (m.take !== undefined) vout.textContent = outgoing ? outgoing.b64.slice(m.take, m.take + m.most) : ''
  if (m.to) vout.textContent = outgoing?.to ?? ''
  if (m.saved !== undefined) { if (outgoing?.to === DRAFT) { if (m.saved) kept = outgoing.rev } else if (m.saved) { if (outgoing?.whole) saved = outgoing.rev; if (outgoing?.own || (m.name && m.name !== name)) { if (m.name) name = m.name; frame.say(`Saved as ${name}. The file it came from is as it was.`) } else if (outgoing?.to) frame.say(`Saved ${outgoing.to}.`) } else frame.say('Not saved. ' + (m.why ?? '')); outgoing = null; draw(); signal(); if (again) { const a = again; again = null; void save(a.as, a.leave) } }
  if (m.save) void save(undefined, !!m.leave)
  if (m.order) { answer = ''; ordering = m.who || m.order.who || 'Agent'; void order(m.order).then((r) => { answer = JSON.stringify(r) }, (e) => { answer = JSON.stringify({ error: e instanceof Error ? e.message : String(e) }) }).finally(() => { ordering = null; frame.touch(); signal() }) }
  if (m.answer) vout.textContent = answer
  if (m.open?.paint ?? m.paint) tint(m.open?.paint ?? m.paint)
})

/** The colors a person gave Vein, each a variable of look.css. None are sent with Vein's own. */
let tinted: string[] = []
function tint(paint: Record<string, string>) {
  for (const k of tinted) root.style.removeProperty('--' + k)
  tinted = Object.keys(paint)
  root.classList.toggle('tinted', tinted.length > 0)
  for (const k of tinted) root.style.setProperty('--' + k, paint[k])
}

// Vein asks where its dictated words would land. The tools' own boxes speak for themselves.
vin.addEventListener('cursor', () => {
  const on = document.activeElement, own = !on || stage.contains(on) || on === document.body
  const before = own && !looking && !readOnly ? now?.cursor?.(!!vin.dataset.first) : undefined
  vin.dataset.cursor = JSON.stringify({ ...((looking || readOnly) && !(on && findBar.contains(on)) && { locked: true }), ...(before !== undefined && { before, line: true }) })
})

addEventListener('keydown', (e) => {
  const c = mac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase()
  if (!c || e.altKey) return
  if (k === 's') { e.preventDefault(); e.stopImmediatePropagation(); void save() }
  else if (k === 'f' && now?.find) { e.preventDefault(); e.stopImmediatePropagation(); openFind() }
  else if (k === 'p' && e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); allTools() }
}, true)
addEventListener('beforeunload', (e) => { if (!hosted && now && now.revision() !== saved) e.preventDefault() })

// Without Vein around it, the page opens files by itself. That is how it is tried out in a plain browser.
const own = async (f?: File) => { if (f) await open(f.name, new Uint8Array(await f.arrayBuffer())) }
addEventListener('dragover', (e) => { if (!hosted && e.dataTransfer?.types.includes('Files') && !now) e.preventDefault() })
addEventListener('drop', (e) => { if (!hosted && !now && e.dataTransfer?.files.length) { e.preventDefault(); void own(e.dataTransfer.files[0]) } })
over.hidden = saveButton.hidden = sideButton.hidden = true; side.hidden = true
root.classList.toggle('light', matchMedia('(prefers-color-scheme: light)').matches)
export function welcome() {
  stage.replaceChildren(h('div', { class: 'empty' }, h('h1', {}, 'Open a file to edit it'), 'Word, Excel, PowerPoint, CSV, Markdown, PDF, pictures, Photoshop files, 3D scenes, text and code. Files stay on this computer.', h('button', { class: 't main', onclick: async () => { const f = await frame.pick(''); if (f) await open(f.name, f.bytes) } }, 'Open a file')))
}
setTimeout(() => { if (!hosted && !now && !name) welcome() }, 700)
