/**
 * Pictures and PDFs. Both are pages with things on them: a photo is a page whose first thing is the picture, a PDF
 * is a row of pages with the file's own page underneath. So text, shapes, pens, layers and undo are the same in both.
 */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { adjusted, alike, soft, boxed, canvas, copyOf, ctxOf, draw, flat, fontOf, hit, inside, joined, moved, newId, pixels, strokeAt, tall, thing, turned, type Adjust, type Kind, type Leaf, type Pixels, type Stroke, type Thing } from './draw'
import { drawAll } from './layers'
import { BLENDS, blob, folded, inSquare, openPhoto, savePhoto, saveScan, unfold, type Photo } from './photo'
import { fault, boxes, leafOf, openSource, ours, paint, savePdf, viewOf, without, wordsAt, type Box, type Source } from './pdf'
import { lookOf, restyle, wordBox, wordPicture, type WordBox } from './pdfbox'
import { change, lettersFrom, lettersOf, patchOf, textOf, type Block, type Letter, type Over, type Piece, type Shift, type Words } from './pdftext'
import { begin, FILTERS, mended, type Brush } from './retouch'
import { autoLevels, colorFrom, FIXES, fixFrom, hexOf, histogram, nameOf, type Fix } from './tone'
import { tonePanel } from './tonepanel'
import { clamp, extOf, h, icon, mac, utf8, type Bytes, type Find, type Frame, type More, type Surface, type ToolId } from './kit'

interface State { leaves: Leaf[]; values: Record<string, string>; password: string | null; burnt: Set<number>; loops?: number }
interface View { el: HTMLElement; c: HTMLCanvasElement; over: HTMLElement; text: HTMLElement; form: HTMLElement; base: Pixels | null; key: string; seen: boolean; drawn: unknown; items?: { s: string; m: number[]; w: number; h: number }[]; busy?: boolean }

window.VeinPart.board = async (name, bytes, frame: Frame): Promise<Surface> => {
  const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50
  const sources: Source[] = []
  let photo: Photo | null = null, refused = false
  let state: State = { leaves: [], values: {}, password: null, burnt: new Set() }
  if (isPdf) {
    const s = await openSource(bytes, frame)
    sources.push(s)
    const all: Leaf[] = []
    for (let i = 0; i < s.doc.numPages; i++) all.push(await leafOf(s, 0, i, newId()))
    state.leaves = await ours(s, all)
  } else { photo = await openPhoto(name, bytes); state.leaves = photo.leaves }
  const ready = async (l: Leaf) => { if (photo && (await unfold(photo, l)) && !closed) { panelKey = null; panel() } }

  const el = h('div', { class: 'board', tabindex: '0' }), side = h('div', { class: 'list' }), views = new Map<number, View>()
  let zoom = 1, page = photo?.scan?.what === 'Size' ? state.leaves.reduce((b, l, i) => (l.w > state.leaves[b].w ? i : b), 0) : 0, tool: ToolId = 'pointer', shape: Kind = 'rect', areaKind = 'rect', sel: number[] = [], area: { leaf: number; mask: Pixels; box: { x: number; y: number; w: number; h: number } } | null = null
  const tints: Record<string, string> = { text: isPdf ? '#111111' : '#e5566b', marker: '#ffd400', pen: '#c8324a', shape: '#e5566b' }
  const pen = { color: '#e5566b', fill: '', width: isPdf ? 2 : Math.max(2, Math.round(Math.max(state.leaves[0].w, state.leaves[0].h) / 300)), opacity: 1, font: 'Helvetica', size: isPdf ? 14 : Math.max(14, Math.round(state.leaves[0].h / 22)), bold: false, italic: false, under: false, align: 'left' as 'left' | 'center' | 'right' }
  /** The brush that retouches: what it does, how wide, how hard its edge, and where it copies from. */
  const brush = { kind: (photo?.scan?.what === 'Size' ? 'pencil' : 'heal') as Brush, size: Math.max(state.leaves[0].w, state.leaves[0].h) <= 256 && !isPdf ? (photo?.scan?.what === 'Size' ? 1 : 6) : Math.max(12, Math.round(Math.min(state.leaves[0].w, state.leaves[0].h) / 16)), hard: 50, from: null as [number, number] | null, away: null as { dx: number; dy: number } | null }
  /** Brush and eraser work on the mask of the chosen layer, not on its picture. */
  let onMask = false
  let typing: { t: Thing; leaf: number; box: HTMLTextAreaElement; fresh: boolean } | null = null
  /** Words of the page itself that are being changed. */
  let wording: { box: WordBox; leaf: number; words: Words; block: Block } | null = null, settling: Promise<void> = Promise.resolve()
  let closed = false, clip: Thing[] = [], hits: { p: number; x: number; y: number; w: number; h: number }[] = [], hitNow = -1, crop: { x: number; y: number; w: number; h: number } | null = null

  // ---- the one history

  const past: State[] = [], next: State[] = [], ids = new WeakMap<State, number>()
  let count = 0, fixed = '', warned = false
  ids.set(state, 0)
  if (isPdf && bytes.length < 6e7) setTimeout(() => void fault(sources[0]).then((why) => { if (closed) return; fixed = why; if (why) { frame.say(why); frame.touch() } }), 300)
  function commit(s: Partial<State>) {
    if (playing) { playing.stop(); playing = null }
    if (photo?.scan?.loses && !warned) { warned = true; frame.say(photo.scan.loses) }
    if (fixed) { frame.say(fixed); show(); return }
    past.push(state); next.length = 0
    state = { ...state, ...s }
    ids.set(state, ++count)
    // Each erased or filled picture is a full copy. Beyond about two gigabytes the oldest steps go.
    const big = new Set<Pixels>()
    let total = 0, cut = 0
    for (let i = past.length - 1; i >= 0; i--) { for (const l of past[i].leaves) for (const t of l.things) if (t.src && !big.has(t.src)) { big.add(t.src); total += t.src.width * t.src.height } if (total > 500e6 || past.length - i > 300) { cut = i; break } }
    past.splice(0, cut)
    show()
  }
  const now = () => state.leaves[page] ?? state.leaves[0]
  const setLeaf = (id: number, f: (l: Leaf) => Leaf) => commit({ leaves: state.leaves.map((l) => (l.id === id ? f(l) : l)) })
  const setThings = (f: (t: Thing) => Thing | null, which = sel) => commit({ leaves: state.leaves.map((l) => (l.things.some((t) => which.includes(t.id)) ? { ...l, things: l.things.flatMap((t) => { if (!which.includes(t.id)) return [t]; const n = f(t); return n ? [n] : [] }) } : l)) })
  const chosen = () => state.leaves.flatMap((l) => l.things.filter((t) => sel.includes(t.id)))
  const leafWith = (id: number) => state.leaves.find((l) => l.things.some((t) => t.id === id))
  /** The picture that erasing, filling and color changes work on. */
  const target = (): Thing | undefined => chosen().find((t) => t.kind === 'image') ?? (chosen()[0]?.kind === 'fix' && onMask ? chosen()[0] : undefined) ?? (isPdf ? undefined : [...now().things].reverse().find((t) => t.kind === 'image' && !t.hidden))

  // ---- showing

  const dpr = () => Math.min(2, devicePixelRatio || 1)
  let live: Map<number, Thing> | null = null, extra: { leaf: number; t: Thing } | null = null
  function viewFor(l: Leaf): View {
    let v = views.get(l.id)
    if (v) return v
    const c = h('canvas'), text = h('div', { class: 'textLayer' }), form = h('div'), over = h('div', { class: 'over', style: 'pointer-events:none' }), box = h('div', { class: 'leaf' + (l.back === 'see' ? ' see' : ''), 'data-leaf': String(l.id) }, c, text, form, over)
    v = { el: box, c, over, text, form, base: null, key: '', seen: false, drawn: null }
    views.set(l.id, v); watch.observe(box)
    return v
  }
  const watch = new IntersectionObserver((list) => { for (const e of list) { const v = views.get(+(e.target as HTMLElement).dataset.leaf!); if (v) { v.seen = e.isIntersecting; if (v.seen) void fresh(state.leaves.find((l) => l.id === +(e.target as HTMLElement).dataset.leaf!)) } } }, { root: el, rootMargin: '400px' })
  function show() {
    if (closed) return
    page = clamp(page, 0, state.leaves.length - 1)
    sel = sel.filter((id) => leafWith(id))
    // The pages of a PDF lie below each other. Of a picture with several, one is on the table at a time.
    const here = isPdf ? state.leaves : [now()]
    const want = here.map((l) => { const v = viewFor(l); v.el.style.width = l.w * zoom + 'px'; v.el.style.height = l.h * zoom + 'px'; return v.el })
    if (want.length !== el.childElementCount || want.some((w, i) => el.children[i] !== w)) { const top = el.scrollTop; el.replaceChildren(...want); el.scrollTop = top }
    for (const [id, v] of views) if (!here.some((l) => l.id === id)) { watch.unobserve(v.el); v.el.remove(); v.base = null; v.key = ''; if (!isPdf) views.delete(id) }
    for (const l of here) if (views.get(l.id)!.seen) void fresh(l)
    marks(); panel(); frame.touch()
  }
  async function fresh(l?: Leaf) {
    if (!l || closed) return
    if (photo && folded(photo, l)) {
      try { await ready(l) } catch (e) { return frame.say(e instanceof Error ? e.message : String(e)) }
      if (closed || l !== now()) return
    }
    const v = viewFor(l), k = Math.min(zoom * dpr(), Math.sqrt(40e6 / (l.w * l.h)))
    const key = l.pdf ? `${l.pdf.doc}/${l.pdf.page}/${l.pdf.rot}/${l.pdf.dx}/${l.pdf.dy}/${l.w}/${l.h}/${leanKey(l)}/${k.toFixed(3)}` : ''
    if (l.pdf && v.key !== key) {
      if (v.base) paintLeaf(l, v, k)
      v.key = key
      const src = await sourceFor(l), b = await paint(src, l, k)
      if (closed || v.key !== key) return
      v.base = b
      await words(l, v, src)
      if (v.key !== key) return
      const ln = state.leaves.find((q) => q.id === l.id)
      if (ln) { paintLeaf(ln, v, k); marks() }
      v.el.querySelectorAll('.words.old').forEach((q) => q.remove())
      return
    }
    paintLeaf(l, v, k)
  }
  /** The file to show a page from: a copy with the changed words, and without the notes that were taken out. */
  const patchIds = new WeakMap<object, number>()
  let patches = 0
  const leanKey = (l: Leaf) => l.pdf!.gone.join() + '|' + (l.pdf!.edits ?? []).map((p) => { if (!patchIds.has(p)) patchIds.set(p, ++patches); return patchIds.get(p) }).join()
  const lean = new Map<string, Promise<Source>>()
  function sourceFor(l: Leaf): Promise<Source> {
    const s = sources[l.pdf!.doc]
    if (!l.pdf!.gone.length && !l.pdf!.edits?.length) return Promise.resolve(s)
    const k = `${l.pdf!.doc}/${l.pdf!.page}/${leanKey(l)}`
    // Each is a whole copy of the file, so only the last few stay.
    if (lean.size > 12) { const [old, src] = [...lean][0]; lean.delete(old); void src.then((o) => setTimeout(() => o.doc.loadingTask.destroy(), 20000)) }
    if (!lean.has(k)) lean.set(k, without(s, l).then(async (b) => { const o = await openSource(b, frame); return { ...o, password: s.password } }))
    return lean.get(k)!
  }
  function paintLeaf(l: Leaf, v: View, k: number) {
    const w = Math.round(l.w * k), hh = Math.round(l.h * k), g = ctxOf(v.c)
    if (v.c.width !== w || v.c.height !== hh) { v.c.width = w; v.c.height = hh } else { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, hh) }
    if (!l.back) { g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh) }
    if (v.base) g.drawImage(v.base, 0, 0, w, hh)
    g.scale(w / l.w, hh / l.h)
    if (l.seen?.of === l.things && !live && !typing) g.drawImage(l.seen.c, 0, 0, l.w, l.h)
    else drawAll(g, l.things.map((t) => (t.id === typing?.t.id ? { ...t, hidden: true } : live?.get(t.id) ?? t)), l)
    if (extra?.leaf === l.id) draw(g, extra.t)
    g.setTransform(1, 0, 0, 1, 0, 0)
  }
  const again = (id?: number) => { for (const l of state.leaves) { const v = views.get(l.id); if (v?.seen && (id === undefined || l.id === id)) paintLeaf(l, v, v.c.width / l.w || 1) } }

  /** The page's own words, to select, copy, find and mark, and its boxes to fill in. */
  async function words(l: Leaf, v: View, src: Source) {
    const p = await src.doc.getPage(l.pdf!.page + 1), vp = await viewOf(src, l, zoom)
    v.text.replaceChildren(); v.text.style.setProperty('--total-scale-factor', String(zoom)); v.text.style.setProperty('--scale-factor', String(zoom))
    await new pdfjs.TextLayer({ textContentSource: await p.getTextContent(), container: v.text, viewport: vp } as never).render()
    v.text.removeAttribute('data-main-rotation'); v.text.style.width = l.w * zoom + 'px'; v.text.style.height = l.h * zoom + 'px'
    const b = await boxes(src, l)
    v.form.replaceChildren(...b.fields.map((f) => field(f)), ...b.links.map((k) => h('div', { title: k.url, style: place(k) + 'position:absolute;z-index:1;pointer-events:none' })))
    if (!kept.has(l.id)) {
      kept.add(l.id)
      const notes = b.notes.filter((q) => !l.pdf!.gone.includes(String(q.from)))
      // Notes from other programs can be picked and deleted. They were always there, so this is not an edit.
      if (notes.length) for (const s of [state, ...past, ...next]) { const q = s.leaves.find((x) => x.id === l.id); if (q) q.things.unshift(...notes) }
    }
  }
  const kept = new Set<number>()
  const place = (b: { x: number; y: number; w: number; h: number }) => `left:${b.x * zoom}px;top:${b.y * zoom}px;width:${b.w * zoom}px;height:${b.h * zoom}px;`
  function field(f: Box): HTMLElement {
    const v = state.values[f.name] ?? f.value, style = place(f) + `font-size:${Math.min(f.size || 99, f.h * 0.72, f.area ? 12 : 99) * zoom}px`
    const put = (x: string) => { if ((state.values[f.name] ?? f.value) !== x) { const y = document.activeElement; commit({ values: { ...state.values, [f.name]: x } }); refill(); (y as HTMLElement | null)?.focus?.() } }
    const set = { class: 'field', style, 'data-f': f.name, 'aria-label': f.name, title: f.name }
    if (f.type === 'check' || f.type === 'radio') { const i = h('input', { ...set, type: f.type === 'radio' ? 'radio' : 'checkbox', disabled: !!f.locked, onchange: () => put(i.checked ? f.on || 'Yes' : 'Off') }); i.dataset.on = f.on ?? 'Yes'; i.checked = f.type === 'radio' ? v === f.on : !!v && v !== 'Off'; return i }
    if (f.type === 'choice') { const s = h('select', { ...set, disabled: !!f.locked, multiple: !!f.many, onchange: () => put([...s.selectedOptions].map((o) => o.value).join('\n')) }, ...(v && !f.options?.some((o) => o.v === v) && !f.many ? [new Option(v, v)] : !f.many && !v ? [new Option('', '')] : []), ...(f.options ?? []).map((o) => new Option(o.n, o.v, false, v.split('\n').includes(o.v)))); return s }
    const i = f.area ? h('textarea', { ...set }) : h('input', { ...set, type: 'text' })
    if (f.max) i.maxLength = f.max
    i.readOnly = !!f.locked; i.value = v; i.addEventListener('change', () => put(i.value))
    return i
  }
  /** Boxes with one name show one value, also after an undo. */
  function refill() { for (const v of views.values()) for (const i of v.form.querySelectorAll<HTMLInputElement>('[data-f]')) { const x = state.values[i.dataset.f!]; if (x === undefined) { continue } if (i.type === 'checkbox') i.checked = !!x && x !== 'Off'; else if (i.type === 'radio') i.checked = x === i.dataset.on; else if (i.value !== x) i.value = x } }

  /** Frames, knobs, the chosen area, crop and what find found. */
  function marks() {
    for (const l of state.leaves) {
      const v = views.get(l.id)
      if (!v) continue
      const out: Node[] = [], my = l.things.filter((t) => sel.includes(t.id)).map((t) => live?.get(t.id) ?? t)
      for (const t of my) {
        if (t.kind === 'fix') continue
        const f = h('div', { class: 'frame', style: place(t) + `transform:rotate(${t.rot}deg)` })
        if (my.length === 1 && !typing && t.kind !== 'kept') {
          const knobs: [string, number, number][] = [['nw', 0, 0], ['ne', 1, 0], ['se', 1, 1], ['sw', 0, 1], ...(t.kind === 'text' ? [['e', 1, 0.5], ['w', 0, 0.5]] : t.w * zoom > 40 && t.h * zoom > 40 ? [['n', 0.5, 0], ['e', 1, 0.5], ['s', 0.5, 1], ['w', 0, 0.5]] : []) as [string, number, number][]]
          for (const [k, x, y] of knobs) f.append(h('div', { class: 'knob', 'data-k': k, style: `left:${x * 100}%;top:${y * 100}%;pointer-events:auto;cursor:${turnCursor(k, t.rot)}` }))
          f.append(h('div', { class: 'knob', 'data-k': 'turn', title: 'Turn', style: 'left:50%;top:-24px;pointer-events:auto;cursor:grab;background:var(--accent);border-color:#fff' }))
        }
        out.push(f)
      }
      if (area?.leaf === l.id) out.push(tint(area.mask), h('div', { class: 'marq', style: place(area.box) }))
      if (crop && l === now()) { out.push(h('div', { class: 'cropveil', style: place(crop) }), h('div', { class: 'marq', style: place(crop) }), ...[['nw', 0, 0], ['ne', 1, 0], ['se', 1, 1], ['sw', 0, 1]].map(([k, x, y]) => h('div', { class: 'knob', 'data-c': String(k), style: `left:${(crop!.x + crop!.w * +x) * zoom}px;top:${(crop!.y + crop!.h * +y) * zoom}px;pointer-events:auto` })), h('button', { class: 't main', style: `position:absolute;pointer-events:auto;z-index:6;left:${(crop.x + crop.w / 2) * zoom}px;top:${(crop.y + crop.h) * zoom - 40}px;transform:translateX(-50%)`, onclick: () => doCrop() }, 'Crop')) }
      v.el.classList.toggle('cropping', !!crop && l === now())
      hits.forEach((q, i) => { if (state.leaves[q.p] === l) out.push(h('div', { style: place(q) + `position:absolute;background:${i === hitNow ? 'rgba(255,130,0,.5)' : 'rgba(255,210,0,.38)'};border-radius:2px;mix-blend-mode:multiply` })) })
      v.over.replaceChildren(...out)
      v.text.style.pointerEvents = tool === 'pointer' || tool === 'marker' ? 'auto' : 'none'
      v.form.style.pointerEvents = tool === 'pointer' ? 'auto' : 'none'
      v.el.style.cursor = tool === 'pointer' ? '' : tool === 'text' ? 'text' : 'crosshair'
    }
  }
  const turnCursor = (k: string, rot: number) => ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'][(Math.round(rot / 45) + { n: 0, ne: 1, e: 2, se: 3, s: 0, sw: 1, w: 2, nw: 3 }[k]!) % 4]
  function tint(m: Pixels) { const c = canvas(m.width, m.height), g = ctxOf(c); g.drawImage(m, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = 'rgba(229,86,107,.35)'; g.fillRect(0, 0, c.width, c.height); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; return c }

  // ---- the pointer

  const spotOf = (e: { clientX: number; clientY: number }, l: Leaf): [number, number] => { const r = views.get(l.id)!.el.getBoundingClientRect(); return [(e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom] }
  function drag(e: PointerEvent, move: (e: PointerEvent) => void, up: (e: PointerEvent) => void) {
    e.preventDefault()
    const m = (q: PointerEvent) => move(q), u = (q: PointerEvent) => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); removeEventListener('pointercancel', u); up(q) }
    addEventListener('pointermove', m); addEventListener('pointerup', u); addEventListener('pointercancel', u)
  }
  el.addEventListener('pointerdown', (e) => {
    halt()
    if (e.button !== 0 || typing?.box.contains(e.target as Node) || wording?.box.el.contains(e.target as Node)) return
    const box = (e.target as HTMLElement).closest<HTMLElement>('.leaf')
    if (typing || wording) finish()
    if ((e.target as HTMLElement).closest('.field,button')) return
    if (!box) { if (e.target === el && e.offsetX < el.clientWidth && e.offsetY < el.clientHeight) { sel = []; marks(); panel(); frame.touch() } return }
    el.focus({ preventScroll: true })
    const l = state.leaves.find((q) => q.id === +box.dataset.leaf!)!, [x, y] = spotOf(e, l), near = 5 / zoom
    page = state.leaves.indexOf(l)
    const knob = (e.target as HTMLElement).dataset
    if (knob.k) return reshape(e, l, chosen()[0], knob.k)
    if (crop) return cropDrag(e, l, knob.c)
    if (tool === 'pointer') {
      const t = [...l.things].reverse().find((q) => hit(q, x, y, near) && !(isPdf ? false : q === l.things[0] && q.kind === 'image' && l.things.length > 1 && !sel.includes(q.id) && q.w >= l.w && q.h >= l.h))
      if (!t) { if (sel.length) { sel = []; marks(); panel() } frame.touch(); return }
      if (e.shiftKey) sel = sel.includes(t.id) ? sel.filter((i) => i !== t.id) : [...sel, t.id]; else if (!sel.includes(t.id)) sel = [t.id]
      getSelection()?.removeAllRanges()
      marks(); panel(); frame.touch()
      const was = chosen().filter((q) => q.kind !== 'kept')
      let moved = false
      return drag(e, (q) => {
        let [dx, dy] = [(q.clientX - e.clientX) / zoom, (q.clientY - e.clientY) / zoom]
        if (!moved && Math.hypot(dx, dy) * zoom < 4) return
        moved = true
        if (q.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
        if (was.length === 1 && !q.altKey) { const t = was[0], s = 5 / zoom; for (const [a, b] of [[t.x + dx, 0], [t.x + dx + t.w / 2, l.w / 2], [t.x + dx + t.w, l.w]]) if (Math.abs(a - b) < s) { dx += b - a; break } for (const [a, b] of [[t.y + dy, 0], [t.y + dy + t.h / 2, l.h / 2], [t.y + dy + t.h, l.h]]) if (Math.abs(a - b) < s) { dy += b - a; break } }
        live = new Map(was.map((t) => [t.id, { ...t, x: t.x + dx, y: t.y + dy }])); again(l.id); marks()
      }, () => { if (live) { const m = live; live = null; setThings((t) => m.get(t.id) ?? t) } })
    }
    if (tool === 'text') return startText(l, x, y, e)
    if (tool === 'marker' && isPdf && (e.target as HTMLElement).closest('.textLayer span')) return void addEventListener('pointerup', () => setTimeout(() => markWords(pen.color, 'mark')), { once: true })
    if (tool === 'pen' || tool === 'marker') return stroke(e, l, x, y)
    if (tool === 'eraser') return erase(e, l, x, y)
    if (tool === 'shape') {
      return drag(e, (q) => {
        let [u, v] = spotOf(q, l)
        const line = shape === 'line' || shape === 'arrow'
        if (q.shiftKey) { if (line) { const a = Math.round(Math.atan2(v - y, u - x) / (Math.PI / 4)) * (Math.PI / 4), d = Math.hypot(u - x, v - y); u = x + d * Math.cos(a); v = y + d * Math.sin(a) } else { const d = Math.max(Math.abs(u - x), Math.abs(v - y)); u = x + d * Math.sign(u - x || 1); v = y + d * Math.sign(v - y || 1) } }
        const look = { color: pen.color, width: pen.width, opacity: shape === 'cover' ? 1 : pen.opacity }
        extra = { leaf: l.id, t: line ? boxed(shape, [{ p: [x, y, u, v], c: pen.color, w: pen.width }], { ...look, name: shape === 'line' ? 'Line' : 'Arrow' }) : thing(shape, Math.min(x, u), Math.min(y, v), Math.abs(u - x), Math.abs(v - y), { ...look, fill: shape === 'cover' ? pen.fill || (isPdf ? '#ffffff' : '#000000') : pen.fill, name: { rect: 'Rectangle', ellipse: 'Ellipse', cover: 'Cover' }[shape as string] ?? '' }) }
        again(l.id)
      }, () => { const t = extra?.t; extra = null; if (t && (t.w > 2 || t.h > 2)) { sel = [t.id]; tool = 'pointer'; setLeaf(l.id, (q) => ({ ...q, things: [...q.things, t] })) } else again(l.id) })
    }
    if (tool === 'area') return pickArea(e, l, x, y)
    if (tool === 'retouch') return retouch(e, l, x, y)
  })
  // A ring as large as the brush goes with the pointer.
  const ring = h('div', { class: 'tipring', hidden: true })
  el.addEventListener('pointermove', (e) => {
    const box = (e.target as HTMLElement).closest<HTMLElement>('.leaf'), on = box && !isPdf && ((tool === 'retouch' && !/^(gradient|drop)$/.test(brush.kind)) || tool === 'eraser')
    ring.hidden = !on
    if (!on) return
    const l = state.leaves.find((q) => q.id === +box.dataset.leaf!)!, [x, y] = spotOf(e, l), d = (tool === 'retouch' || onMask ? brush.size : Math.max(pen.width * 6, 12 / zoom)) * zoom
    ring.style.cssText = `left:${x * zoom}px;top:${y * zoom}px;width:${d}px;height:${d}px`
    if (ring.parentElement !== box) box.append(ring)
  })
  el.addEventListener('pointerleave', () => { ring.hidden = true })
  function maskedThing(): Thing | undefined { return onMask ? chosen().find((t) => t.mask) : undefined }
  /** Paints on the mask: light colors show the layer, dark ones hide it. */
  function paintMask(e: PointerEvent, l: Leaf, x: number, y: number, t: Thing, hide: boolean) {
    const k = t.mask!.width / t.w, [u, v] = inside(t, x, y), keep = area?.leaf === l.id ? maskOn(t, t.mask!.width, t.mask!.height) : null
    const { out, stroke } = begin(t.mask!, u * k, v * k, { brush: 'brush', r: Math.max(1, (brush.size / 2) * k), hard: brush.hard / 100, strength: pen.opacity, color: '#000000', keep, hide })
    const see = () => { live = new Map([[t.id, { ...t, mask: out }]]); again(l.id) }
    see()
    drag(e, (q) => { for (const c of q.getCoalescedEvents?.() ?? [q]) { const [a, b] = inside(t, ...spotOf(c, l)); stroke.to(a * k, b * k) } see() }, () => { live = null; setThings((q) => ({ ...q, mask: out }), [t.id]) })
  }
  function retouch(e: PointerEvent, l: Leaf, x: number, y: number) {
    const kind = brush.kind, m = maskedThing()
    if (kind === 'drop' || (e.altKey && kind !== 'clone')) { const c = flat(l, 1, null), d = ctxOf(c).getImageData(clamp(Math.floor(x), 0, l.w - 1), clamp(Math.floor(y), 0, l.h - 1), 1, 1).data; e.preventDefault(); style({ color: '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('') }); return frame.touch() }
    if (m && (kind === 'brush' || kind === 'pencil')) { const d = [1, 3, 5].map((i) => parseInt(pen.color.slice(i, i + 2), 16)); return paintMask(e, l, x, y, m, d[0] * 0.3 + d[1] * 0.59 + d[2] * 0.11 < 128) }
    if (kind === 'gradient') {
      let end = [x, y]
      const make = (): Thing => { const c = canvas(l.w, l.h), g = ctxOf(c), f = g.createLinearGradient(x, y, end[0], end[1]); f.addColorStop(0, pen.color); f.addColorStop(1, pen.fill || pen.color + '00'); g.fillStyle = f; g.fillRect(0, 0, l.w, l.h); if (area?.leaf === l.id) { g.globalCompositeOperation = 'destination-in'; g.drawImage(area.mask, 0, 0) } return thing('image', 0, 0, l.w, l.h, { src: c, name: 'Gradient', opacity: pen.opacity }) }
      return drag(e, (q) => { end = spotOf(q, l); if (q.shiftKey) { if (Math.abs(end[0] - x) > Math.abs(end[1] - y)) end[1] = y; else end[0] = x } extra = { leaf: l.id, t: make() }; again(l.id) }, () => { const t = extra?.t; extra = null; if (!t) return; const i = sel[0]; sel = [t.id]; setLeaf(l.id, (q) => ({ ...q, things: above(q.things, i, t) })) })
    }
    const t = target()
    if (!t?.src || t.kind !== 'image') { e.preventDefault(); return frame.say('Choose a picture layer first.') }
    const src = pixels(t)!, k = src.width / t.w, [u, v] = inside(t, x, y)
    if (kind === 'clone') {
      if (e.altKey) { brush.from = [u * k, v * k]; brush.away = null; e.preventDefault(); return frame.say('Now paint where the copy goes.') }
      if (!brush.from) { e.preventDefault(); return frame.say(`Hold ${mac ? 'Option' : 'Alt'} and click the place to copy from.`) }
      brush.away ??= { dx: Math.round(brush.from[0] - u * k), dy: Math.round(brush.from[1] - v * k) }
    }
    const keep = area?.leaf === l.id ? maskOn(t, src.width, src.height) : null
    const { out, stroke } = begin(src, u * k, v * k, { brush: kind, r: Math.max(kind === 'pencil' ? 0.5 : 1, (brush.size / 2) * k), hard: brush.hard / 100, strength: pen.opacity, color: pen.color, from: brush.away ?? undefined, keep })
    const see = () => { live = new Map([[t.id, { ...t, src: out, adj: undefined }]]); again(l.id) }
    see()
    drag(e, (q) => { for (const c of q.getCoalescedEvents?.() ?? [q]) { const [a, b] = inside(t, ...spotOf(c, l)); stroke.to(a * k, b * k) } see() }, () => { live = null; const n = stroke.end(); setThings((q) => ({ ...q, src: n, adj: undefined }), [t.id]) })
  }
  /** The list with a new thing right above the one with this id, or on top. */
  const above = (list: Thing[], id: number | undefined, t: Thing) => { let i = list.findIndex((q) => q.id === id); if (i < 0) return [...list, t]; i++; if (!t.clip) while (list[i]?.clip) i++; return [...list.slice(0, i), t, ...list.slice(i)] }

  // ---- adjustment layers and masks

  function addFix(f: Fix, clip = false): Thing {
    const l = now(), t = thing('fix', 0, 0, l.w, l.h, { fix: f, name: nameOf(f), clip, mask: area?.leaf === l.id ? copyOf(area.mask) : undefined }), i = sel[0]
    area = null; onMask = false; sel = [t.id]; tool = 'pointer'
    setLeaf(l.id, (q) => ({ ...q, things: above(q.things, i, t) }))
    return t
  }
  /** What lies below a layer, small, to count its colors. */
  function below(t: Thing): Pixels { const l = leafWith(t.id)!, i = l.things.findIndex((q) => q.id === t.id); return flat(l, Math.min(1, 400 / Math.max(l.w, l.h)), null, l.things.slice(0, i)) }
  function addMask(how: 'area' | 'all' | 'none') {
    const t = chosen()[0] ?? target()
    if (!t || t.kind === 'kept') return frame.say('Choose a layer first.')
    const w = Math.max(1, Math.round(t.src?.width ?? t.w)), hh = Math.max(1, Math.round(t.src?.height ?? t.h)), m = how === 'area' ? maskOn(t, w, hh) : canvas(w, hh)
    if (how === 'all') ctxOf(m).fillRect(0, 0, w, hh)
    area = null; onMask = true; sel = [t.id]
    // Ready to paint: black hides, white shows.
    if (how !== 'area') { tool = 'retouch'; brush.kind = 'brush'; pen.color = how === 'all' ? '#000000' : '#ffffff' }
    setThings((q) => ({ ...q, mask: m, maskOff: false }), [t.id])
  }
  function invertMask(m: Pixels): Pixels { const n = canvas(m.width, m.height), g = ctxOf(n); g.fillRect(0, 0, n.width, n.height); g.globalCompositeOperation = 'destination-out'; g.drawImage(m, 0, 0); return n }
  /** One layer and the one below it become one picture. */
  function mergeDown() {
    const l = now(), i = l.things.findIndex((t) => t.id === sel[0])
    if (i < 1) return frame.say('There is no layer below this one.')
    let a = i - 1
    while (a > 0 && l.things[a].clip) a--
    const n = thing('image', 0, 0, l.w, l.h, { src: flat(l, 1, null, l.things.slice(a, i + 1)), name: l.things[a].name || 'Picture' })
    sel = [n.id]; setLeaf(l.id, (q) => ({ ...q, things: [...q.things.slice(0, a), n, ...q.things.slice(i + 1)] }))
  }
  /** Changes the chosen area: softer, larger or smaller. */
  async function areaBy(how: 'feather' | 'grow' | 'shrink') {
    if (!area) return
    const v = await frame.ask({ feather: 'Soften the edge of the area', grow: 'Make the area larger', shrink: 'Make the area smaller' }[how], [{ id: 'n', label: 'Pixels', kind: 'number', value: '10' }], 'Change'), n = Math.round(+(v?.n ?? 0))
    if (!v || !(n > 0) || !area) return
    const m = canvas(area.mask.width, area.mask.height), g = ctxOf(m)
    if (how === 'feather') { g.filter = `blur(${n / 2}px)`; g.drawImage(area.mask, 0, 0); if (g.filter === 'none' || g.filter === undefined) { g.clearRect(0, 0, m.width, m.height); g.drawImage(area.mask, 0, 0); const d = g.getImageData(0, 0, m.width, m.height); soft(d.data, m.width, m.height, Math.max(1, Math.round(n / 2))); g.putImageData(d, 0, 0) } }
    else { const from = how === 'grow' ? area.mask : invertMask(area.mask); g.drawImage(from, 0, 0); for (let r = n; r > 0; r -= Math.max(1, n / 4)) for (let i = 0; i < 32; i++) g.drawImage(from, Math.cos((i / 16) * Math.PI) * r, Math.sin((i / 16) * Math.PI) * r) }
    const d = how === 'shrink' ? invertMask(m) : m, p = n * (how === 'shrink' ? -1 : 1), b = area.box, x = clamp(b.x - p, 0, m.width), y = clamp(b.y - p, 0, m.height)
    area = { ...area, mask: d, box: { x, y, w: Math.max(1, Math.min(m.width - x, b.w + p * 2)), h: Math.max(1, Math.min(m.height - y, b.h + p * 2)) } }; marks()
  }
  function fillAround() {
    const t = target()
    if (!area || !t?.src) return frame.say('Select an area first.')
    const src = pixels(t)!, m = maskOn(t, src.width, src.height), k = src.width / t.w, [x, y] = inside(t, area.box.x, area.box.y), n = mended(src, m, { x: x * k, y: y * k, w: area.box.w * k, h: area.box.h * k })
    area = null; setThings((q) => ({ ...q, src: n, adj: undefined }), [t.id])
  }
  async function filter([, title, label, min, max, start, go]: (typeof FILTERS)[number]) {
    const t = target()
    if (!t?.src || t.kind !== 'image') return frame.say('Choose a picture layer first.')
    const src = pixels(t)!, id = leafWith(t.id)!.id, k = Math.min(1, 900 / Math.max(src.width, src.height)), small = k < 1 ? scaled(src, src.width * k, src.height * k) : src
    const done = (c: Pixels, v: number) => { const o = copyOf(c), g = ctxOf(o), d = g.getImageData(0, 0, o.width, o.height); go(d.data, o.width, o.height, v); g.putImageData(d, 0, 0); if (area?.leaf !== id) return o; const m = maskOn(t, o.width, o.height), mg = ctxOf(m); mg.globalCompositeOperation = 'source-in'; mg.drawImage(o, 0, 0); const n = copyOf(c); ctxOf(n).drawImage(m, 0, 0); return n }
    let due = 0
    const v = await frame.ask(title, [{ id: 'v', label, kind: 'range', min, max, value: String(start), live: (x) => { clearTimeout(due); due = window.setTimeout(() => { live = new Map([[t.id, { ...t, src: done(small, /pixels/.test(label) ? Math.max(1, +x * k) : +x), adj: undefined }]]); again(id) }, 30) } }], 'Apply')
    clearTimeout(due); live = null
    if (!v) return again(id)
    setThings((q) => ({ ...q, src: done(src, +v.v), adj: undefined }), [t.id])
  }
  async function dressUp(what: 'shadow' | 'outline' | 'glow' | 'cover') {
    const t = chosen()[0]
    if (!t || t.kind === 'kept' || t.kind === 'fix') return frame.say('Choose a layer first.')
    const s = t.style ?? {}, id = leafWith(t.id)!.id, px = (value: number) => ({ units: 'Pixels' as const, value }), a = s.dropShadow?.[0], b = s.stroke?.[0], c = s.outerGlow, d = s.solidFill?.[0]
    const F = { shadow: [['color', 'Color', hexOf(a?.color)], ['opacity', 'Strength', 100 * (a?.opacity ?? 0.6)], ['angle', 'Light from (degrees)', a?.angle ?? 120, 0, 360], ['distance', 'Distance', a?.distance?.value ?? 8, 0, 200], ['size', 'Softness', a?.size?.value ?? 12, 0, 200]], outline: [['color', 'Color', hexOf(b?.color)], ['opacity', 'Strength', 100 * (b?.opacity ?? 1)], ['size', 'Width', b?.size?.value ?? 4, 0, 100]], glow: [['color', 'Color', c ? hexOf(c.color) : '#ffe08a'], ['opacity', 'Strength', 100 * (c?.opacity ?? 0.8)], ['size', 'Size', c?.size?.value ?? 20, 0, 200]], cover: [['color', 'Color', hexOf(d?.color)], ['opacity', 'Strength', 100 * (d?.opacity ?? 1)]] }[what] as [string, string, string | number, number?, number?][]
    const now: Record<string, string> = Object.fromEntries(F.map(([k, , v]) => [k, typeof v === 'number' ? String(Math.round(v)) : v]))
    const make = (v: Record<string, string>): NonNullable<Thing['style']> => { const color = colorFrom(v.color), opacity = +v.opacity / 100, on = { enabled: opacity > 0, present: true, showInDialog: true }; return { ...s, disabled: false, scale: s.scale ?? 1, ...(what === 'shadow' ? { dropShadow: [{ ...a, ...on, color, opacity, angle: +v.angle, distance: px(+v.distance), size: px(+v.size), blendMode: a?.blendMode ?? 'multiply', choke: a?.choke ?? px(0), useGlobalLight: false }, ...(s.dropShadow?.slice(1) ?? [])] } : what === 'outline' ? { stroke: [{ ...b, ...on, enabled: on.enabled && +v.size > 0, color, opacity, size: px(+v.size), position: b?.position ?? 'outside', fillType: 'color', blendMode: b?.blendMode ?? 'normal' }, ...(s.stroke?.slice(1) ?? [])] } : what === 'glow' ? { outerGlow: { ...c, ...on, color, opacity, size: px(+v.size), blendMode: c?.blendMode ?? 'screen', choke: c?.choke ?? px(0) } } : { solidFill: [{ ...d, ...on, color, opacity, blendMode: 'normal' }] }) } }
    const v = await frame.ask({ shadow: 'Shadow', outline: 'Outline', glow: 'Glow', cover: 'Color over the layer' }[what], F.map(([k, label, , min = 0, max = 100]) => ({ id: k, label, kind: k === 'color' ? 'color' as const : 'range' as const, min, max, value: now[k], live: (x: string) => { now[k] = x; live = new Map([[t.id, { ...t, style: make(now) }]]); again(id) } })), 'Apply')
    live = null
    if (!v) return again(id)
    setThings((q) => ({ ...q, style: make(v) }), [t.id])
  }
  el.addEventListener('dblclick', (e) => {
    const box = (e.target as HTMLElement).closest<HTMLElement>('.leaf')
    if (!box || tool !== 'pointer') return
    const l = state.leaves.find((q) => q.id === +box.dataset.leaf!)!, [x, y] = spotOf(e, l), t = [...l.things].reverse().find((q) => hit(q, x, y, 4 / zoom))
    if (t?.kind === 'text') { getSelection()?.removeAllRanges(); type(l, t, false) } else if (!t && l.pdf && !wording) void openWords(l, x, y, true)
  })

  function reshape(e: PointerEvent, l: Leaf, t: Thing, k: string) {
    const [sx, sy] = spotOf(e, l), a = (t.rot * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a)
    drag(e, (q) => {
      const [u, v] = spotOf(q, l)
      let n: Thing
      if (k === 'turn') { let r = (Math.atan2(v - t.y - t.h / 2, u - t.x - t.w / 2) * 180) / Math.PI + 90; r = q.shiftKey ? Math.round(r / 15) * 15 : Math.abs(r - Math.round(r / 90) * 90) < 3 ? Math.round(r / 90) * 90 : r; n = { ...t, rot: (r + 360) % 360 } }
      else {
        const dx = (u - sx) * cos + (v - sy) * sin, dy = -(u - sx) * sin + (v - sy) * cos
        let w = t.w + (k.includes('e') ? dx : k.includes('w') ? -dx : 0), hh = t.h + (k.includes('s') ? dy : k.includes('n') ? -dy : 0)
        const corner = k.length === 2
        w = Math.max(4 / zoom, w); hh = Math.max(4 / zoom, hh)
        // Pictures and text keep their shape from a corner; shapes do it with Shift.
        if (corner && (t.kind === 'image' || t.kind === 'text') !== q.shiftKey) { const f = Math.max(w / t.w, hh / t.h); w = t.w * f; hh = t.h * f }
        n = { ...t, w, h: hh }
        if (t.kind === 'text') { if (corner) n.size = Math.max(2, (t.size! * hh) / t.h); n.h = tall(n) }
        // The opposite side stays where it is, also when turned.
        const ox = (k.includes('w') ? -1 : k.includes('e') ? 1 : 0) * (n.w - t.w) / 2, oy = (k.includes('n') ? -1 : k.includes('s') ? 1 : t.kind === 'text' ? 1 : 0) * (n.h - t.h) / 2
        const cx = t.x + t.w / 2 + ox * cos - oy * sin, cy = t.y + t.h / 2 + ox * sin + oy * cos
        n.x = cx - n.w / 2; n.y = cy - n.h / 2
      }
      live = new Map([[t.id, n]]); again(l.id); marks()
    }, () => { if (live) { const m = live; live = null; setThings((q) => m.get(q.id) ?? q) } })
  }

  function stroke(e: PointerEvent, l: Leaf, x: number, y: number) {
    const kind: Kind = tool === 'marker' ? 'marker' : 'ink', p = [x, y], s: Stroke = { p, c: pen.color, w: kind === 'marker' ? Math.max(pen.width * 4, isPdf ? 12 : 12) : pen.width }
    const look = { color: pen.color, width: pen.width, opacity: pen.opacity, name: kind === 'marker' ? 'Highlighter' : 'Pen', blend: kind === 'marker' ? 'multiply' : 'source-over' }
    const see = () => { extra = { leaf: l.id, t: boxed(kind, [s], look) }; again(l.id) }
    see()
    drag(e, (q) => { for (const c of q.getCoalescedEvents?.() ?? [q]) { const [u, v] = spotOf(c, l); if (q.shiftKey) { p.length = 2; p.push(u, v) } else if (Math.hypot(u - p[p.length - 2], v - p[p.length - 1]) * zoom > 1.5) p.push(u, v) } see() }, () => {
      extra = null
      setLeaf(l.id, (q) => { const top = q.things.at(-1); return top?.kind === kind && top.opacity === pen.opacity && !top.rot && !top.fx && !top.fy ? { ...q, things: [...q.things.slice(0, -1), joined(top, s)] } : { ...q, things: [...q.things, boxed(kind, [s], look)] } })
    })
  }
  function erase(e: PointerEvent, l: Leaf, x: number, y: number) {
    const mt = maskedThing()
    if (mt) return paintMask(e, l, x, y, mt, true)
    const t = target(), r = Math.max(pen.width * 3, 6 / zoom)
    if (!isPdf && t && (sel.includes(t.id) || !l.things.some((q) => /^(ink|marker)$/.test(q.kind) && hit(q, x, y, r / 2)))) {
      // On a picture it takes away pixels.
      const c = copyOf(pixels(t)!), g = ctxOf(c), k = c.width / t.w
      g.globalCompositeOperation = 'destination-out'; g.lineCap = g.lineJoin = 'round'; g.lineWidth = r * 2 * k
      let [a, b] = inside(t, x, y).map((v) => v * k)
      const to = (u: number, v: number) => { g.beginPath(); g.moveTo(a, b); g.lineTo(u + 0.01, v); g.stroke(); a = u; b = v; live = new Map([[t.id, { ...t, src: c, adj: undefined }]]); again(l.id) }
      to(a, b)
      return drag(e, (q) => { for (const s of q.getCoalescedEvents?.() ?? [q]) { const [u, v] = inside(t, ...spotOf(s, l)); to(u * k, v * k) } }, () => { live = null; setThings(() => ({ ...t, src: c, adj: undefined }), [t.id]) })
    }
    // On writing and drawing it takes away whole strokes.
    let work = l.things
    const rub = (u: number, v: number) => { for (const q of [...work].reverse()) if (/^(ink|marker|mark)$/.test(q.kind) && !q.hidden) { const i = strokeAt(q, ...inside(q, u, v), r / 2); if (i >= 0) { const s = q.strokes!.filter((_, j) => j !== i); work = work.flatMap((o) => (o === q ? (s.length ? [{ ...q, strokes: s }] : []) : [o])); live = new Map(l.things.map((o) => [o.id, work.find((n) => n.id === o.id) ?? { ...o, hidden: true }])); again(l.id); return } } }
    rub(x, y)
    drag(e, (q) => rub(...spotOf(q, l)), () => { live = null; if (work !== l.things) setLeaf(l.id, (q) => ({ ...q, things: work })); else again(l.id) })
  }
  function pickArea(e: PointerEvent, l: Leaf, x: number, y: number) {
    const m = canvas(l.w, l.h), g = ctxOf(m), add = e.shiftKey && area?.leaf === l.id ? area.mask : null
    const done = () => {
      if (add) g.drawImage(add, 0, 0)
      const d = g.getImageData(0, 0, m.width, m.height).data
      let x0 = m.width, y0 = m.height, x1 = 0, y1 = 0
      for (let i = 3, k = 0; i < d.length; i += 4, k++) if (d[i] > 127) { const u = k % m.width, v = (k - u) / m.width; if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v }
      area = x1 > x0 && y1 > y0 ? { leaf: l.id, mask: m, box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } } : null
      marks(); frame.touch()
    }
    if (areaKind === 'same') { const c = flat(l, 1, null); ctxOf(m).drawImage(alike(c, x, y, 28), 0, 0); e.preventDefault(); return done() }
    const p = [x, y]
    const path = (u: number, v: number) => { g.clearRect(0, 0, m.width, m.height); g.beginPath(); if (areaKind === 'rect') g.rect(Math.min(x, u), Math.min(y, v), Math.abs(u - x), Math.abs(v - y)); else if (areaKind === 'ellipse') g.ellipse((x + u) / 2, (y + v) / 2, Math.abs(u - x) / 2, Math.abs(v - y) / 2, 0, 0, 7); else { p.push(u, v); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]) } g.fill() }
    drag(e, (q) => { const [u, v] = spotOf(q, l); path(u, v); area = { leaf: l.id, mask: m, box: { x: Math.min(x, u), y: Math.min(y, v), w: Math.abs(u - x), h: Math.abs(v - y) } }; marks() }, done)
  }
  /** Changes the pixels of a picture where the area is, and only there. */
  function within(t: Thing, change: (g: CanvasRenderingContext2D, w: number, h: number) => void, mode: GlobalCompositeOperation = 'source-over'): Thing {
    const c = copyOf(pixels(t)!), g = ctxOf(c), k = maskOn(t, c.width, c.height), kg = ctxOf(k)
    kg.globalCompositeOperation = 'source-in'; change(kg, k.width, k.height)
    g.globalCompositeOperation = mode; g.drawImage(k, 0, 0)
    return { ...t, src: c, adj: undefined }
  }
  function maskOn(t: Thing, w: number, hh: number): Pixels {
    const k = canvas(w, hh), g = ctxOf(k)
    if (!area) { g.fillRect(0, 0, w, hh); return k }
    g.scale(w / t.w, hh / t.h); g.translate(t.w / 2, t.h / 2); g.scale(t.fx ? -1 : 1, t.fy ? -1 : 1); g.rotate((-t.rot * Math.PI) / 180); g.translate(-t.x - t.w / 2, -t.y - t.h / 2); g.drawImage(area.mask, 0, 0)
    return k
  }

  // ---- text

  function startText(l: Leaf, x: number, y: number, e: PointerEvent) {
    e.preventDefault()
    const t = [...l.things].reverse().find((q) => q.kind === 'text' && hit(q, x, y, 2))
    if (t) return type(l, t, false)
    if (l.pdf) {
      const w = read.get(readKey(l)), blank = () => newText(l, x, y)
      // Known already, as a rule: then the first key typed is not lost.
      if (w) { const b = blockAt(w.words, w.view, x, y); return b ? void openWords(l, x, y, false) : blank() }
      return void openWords(l, x, y, false).then((ok) => { if (!ok && !typing && !wording) blank() })
    }
    newText(l, x, y)
  }
  function newText(l: Leaf, x: number, y: number) {
    const s = pen.size, n = thing('text', x, y - s * 0.6, Math.max(s * 4, Math.min(s * 18, l.w - x - s * 0.5)), s * 1.25, { text: '', font: pen.font, size: s, bold: pen.bold, italic: pen.italic, under: pen.under, align: pen.align, color: pen.color, fill: '', opacity: pen.opacity, name: 'Text' })
    type(l, n, true)
  }
  function type(l: Leaf, t: Thing, isNew: boolean) {
    const box = h('textarea', { class: 'typing', spellcheck: 'true', 'aria-label': 'Text' })
    box.value = t.text ?? ''
    typing = { t, leaf: l.id, box, fresh: isNew }
    sel = []
    dress(); views.get(l.id)!.el.append(box); marks(); again(l.id); frame.touch()
    box.oninput = () => { if (typing) { typing.t = { ...typing.t, text: box.value }; dress() } }
    box.onkeydown = (e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.stopPropagation(); finish(); el.focus() } else if (!(e.metaKey || e.ctrlKey)) e.stopPropagation() }
    setTimeout(() => { box.focus(); box.select() })
  }

  // ---- words that are already on the page

  /** The words of pages that were read, with the way from the file's measure to the page's. */
  const read = new Map<string, { words: Words; view: number[] }>()
  const readKey = (l: Leaf) => `${l.pdf!.doc}/${l.pdf!.page}/${l.pdf!.rot}/${l.pdf!.dx}/${l.pdf!.dy}/${leanKey(l)}`
  async function readPage(l: Leaf) {
    const k = readKey(l)
    if (!read.has(k)) { const s = await sourceFor(l); read.set(k, { words: await wordsAt(s, l.pdf!.page), view: (await viewOf(s, l, 1)).transform as number[] }); if (read.size > 40) read.delete([...read.keys()][0]) }
    return read.get(k)!
  }
  /** Where a paragraph lies on the shown page. */
  function rectOf(b: Block, v: number[]) {
    const top = b.lines[0].base + b.size * 0.85, low = b.lines.at(-1)!.base - b.size * 0.25, left = Math.min(...b.lines.map((l) => l.x0))
    const p = [[left, top], [b.right, top], [left, low], [b.right, low]].map(([x, y]) => { const X = x * b.ux - y * b.uy, Y = x * b.uy + y * b.ux; return [X * v[0] + Y * v[2] + v[4], X * v[1] + Y * v[3] + v[5]] }), xs = p.map((q) => q[0]), ys = p.map((q) => q[1])
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
  }
  function blockAt(w: Words, v: number[], x: number, y: number): Block | undefined {
    const near = 3 / zoom
    return w.blocks.map((b) => ({ b, r: rectOf(b, v) })).filter(({ r }) => x > r.x - near && x < r.x + r.w + near && y > r.y - near && y < r.y + r.h + near).sort((a, b) => a.r.w * a.r.h - b.r.w * b.r.h)[0]?.b
  }
  async function openWords(l: Leaf, x: number, y: number, word: boolean): Promise<boolean> {
    let got: { words: Words; view: number[] }
    try { got = await readPage(l) } catch (err) { frame.say((err as Error).message); return true }
    const b = blockAt(got.words, got.view, x, y), v = views.get(l.id)!
    if (!b || typing || wording || closed || !state.leaves.includes(l)) return false
    const r = rectOf(b, got.view), g = v.base && ctxOf(v.base), k = v.base ? v.base.width / l.w : 1, d = g?.getImageData(clamp(Math.round((r.x - 1.5) * k), 0, v.base!.width - 1), clamp(Math.round((r.y + r.h / 2) * k), 0, v.base!.height - 1), 1, 1).data
    // Styles made in the box must not end up in what was read of the page.
    const words = { ...got.words, styles: [...got.words.styles] }
    const box = wordBox(words, b, got.view.map((q) => q * zoom), d ? `rgb(${d[0]},${d[1]},${d[2]})` : '#fff', () => frame.touch())
    wording = { box, leaf: l.id, words, block: b }
    sel = []; getSelection()?.removeAllRanges(); v.el.append(box.el); marks()
    box.text.onkeydown = (q) => { if (q.key === 'Escape' || (q.key === 'Enter' && (q.metaKey || q.ctrlKey))) { q.preventDefault(); q.stopPropagation(); finish(); el.focus() } else if ((q.metaKey || q.ctrlKey) && 'bi'.includes(q.key.toLowerCase())) { q.preventDefault(); q.stopPropagation(); surface.run(q.key.toLowerCase() === 'b' ? 'bold' : 'italic') } else if (!((q.metaKey || q.ctrlKey) && 's' === q.key.toLowerCase())) q.stopPropagation() }
    box.text.focus()
    // The letter of the page under the pointer; in the box the same letter can stand a little beside it.
    let n = 0, at = 0, far = Infinity
    const m = got.view, all = lettersOf(b), str = textOf(all)
    for (const q of all) {
      if (q.old) { const X = q.old.x + (q.old.adv / 2) * b.ux, Y = q.old.y + (q.old.adv / 2) * b.uy, dx = X * m[0] + Y * m[2] + m[4] - x, dy = X * m[1] + Y * m[3] + m[5] - y - r.h / b.lines.length / 4, d = Math.hypot(dx, dy * 4); if (d < far) { far = d; at = n + (dx < 0 && !word ? q.c.length : 0) } }
      n += q.c.length
    }
    let [a, z] = [at, at]
    if (word) { const w = /[\p{L}\p{N}'’_-]/u; while (a > 0 && w.test(str[a - 1])) a--; while (z < str.length && w.test(str[z])) z++; if (a === z) z++ }
    box.select(a, z)
    frame.touch()
    return true
  }
  function finishWords() {
    if (!wording) return
    const { box, leaf, words, block } = wording
    wording = null; tool = 'pointer'
    if (!box.changed()) { box.el.remove(); marks(); frame.touch(); return }
    const now = box.letters(), shift = box.shift()
    // It stays in sight until the page is drawn anew.
    box.el.classList.add('old'); box.text.contentEditable = 'false'
    settling = settling.then(async () => { if (!(await rewrite(leaf, words, [{ block, now, shift }]))) box.el.remove() }).catch((e) => { box.el.remove(); frame.say(e instanceof Error ? e.message : String(e)) })
  }
  /** Writes new words in the place of old ones, as one step that can be undone. */
  async function rewrite(leaf: number, w: Words, list: { block: Block; now: Letter[]; shift?: Shift | null }[]): Promise<boolean> {
    const all: Piece[] = []
    for (const q of list) { const p = await change(q.block, w.styles, q.now, q.shift ?? null, wordPicture); if (p) all.push(p) }
    if (all.length) setLeaf(leaf, (l) => ({ ...l, pdf: { ...l.pdf!, edits: [...(l.pdf!.edits ?? []), patchOf(all, w.styles)] } }))
    return all.length > 0
  }
  function dress() {
    if (!typing) return
    const t = (typing.t = { ...typing.t, h: tall(typing.t) })
    typing.box.style.cssText = `left:${t.x * zoom}px;top:${t.y * zoom}px;width:${t.w * zoom + 2}px;height:${t.h * zoom + 2}px;font:${fontOf({ ...t, size: t.size! * zoom })};line-height:1.25;color:${t.color};background:${t.fill || 'transparent'};text-align:${t.align ?? 'left'};transform-origin:50% 50%;transform:rotate(${t.rot}deg);text-decoration:${t.under ? 'underline' : 'none'};resize:none;overflow:hidden;opacity:${t.opacity}`
  }
  function finish() {
    if (wording) return finishWords()
    if (!typing) return
    const { t, leaf, box, fresh: isNew } = typing, old = leafWith(t.id)?.things.find((q) => q.id === t.id)
    typing = null; box.remove()
    if (!t.text?.trim()) { if (!isNew) setThings(() => null, [t.id]); else { tool = 'pointer'; again(leaf); marks(); frame.touch() } return }
    tool = 'pointer'; sel = [t.id]
    if (isNew) setLeaf(leaf, (l) => ({ ...l, things: [...l.things, t] })); else if (JSON.stringify(old) !== JSON.stringify(t)) setThings(() => t, [t.id]); else { again(leaf); marks(); frame.touch() }
  }

  /** Marks, underlines or strikes the words that are selected on a PDF page. */
  function markWords(color: string, how: 'mark' | 'under' | 'strike') {
    const s = getSelection()
    if (!s || s.isCollapsed) return false
    const out = new Map<number, Stroke[]>(), rects: DOMRect[] = []
    for (let i = 0; i < s.rangeCount; i++) rects.push(...s.getRangeAt(i).getClientRects())
    for (const l of state.leaves) {
      const v = views.get(l.id), b = v?.seen ? v.el.getBoundingClientRect() : null
      if (!b) continue
      for (const r of rects) { if (r.width < 1 || r.height < 2 || r.width > b.width * 0.98 || r.left < b.left - 1 || r.top < b.top - 1 || r.right > b.right + 1 || r.bottom > b.bottom + 1) continue; const p = [(r.left - b.left) / zoom, (r.top - b.top) / zoom, r.width / zoom, r.height / zoom], list = out.get(l.id) ?? []; if (!list.some((q) => Math.abs(q.p[0] - p[0]) < 1 && Math.abs(q.p[1] - p[1]) < 1 && Math.abs(q.p[2] - p[2]) < 1)) list.push({ p, c: color, w: 1 }); out.set(l.id, list) }
    }
    s.removeAllRanges()
    if (!out.size) return false
    commit({ leaves: state.leaves.map((l) => {
      const m = out.get(l.id)
      if (!m) return l
      if (how !== 'mark') return { ...l, things: [...l.things, boxed('ink', m.map(({ p }) => { const y = p[1] + p[3] * (how === 'under' ? 0.95 : 0.55); return { p: [p[0], y, p[0] + p[2], y], c: color, w: Math.max(0.7, p[3] / 16) } }), { name: how === 'under' ? 'Underline' : 'Strikethrough' })] }
      const x0 = Math.min(...m.map((q) => q.p[0])), y0 = Math.min(...m.map((q) => q.p[1])), x1 = Math.max(...m.map((q) => q.p[0] + q.p[2])), y1 = Math.max(...m.map((q) => q.p[1] + q.p[3]))
      return { ...l, things: [...l.things, thing('mark', x0, y0, x1 - x0, y1 - y0, { bw: x1 - x0, bh: y1 - y0, strokes: m.map((q) => ({ ...q, p: [q.p[0] - x0, q.p[1] - y0, q.p[2], q.p[3]] })), color, opacity: 0.45, blend: 'multiply', name: 'Highlight' })] }
    }) })
    return true
  }

  // ---- crop, turn, size

  /** All frames of a moving picture have one size, so they are cut and turned as one. */
  const together = () => (film() ? state.leaves : [now()])
  const setLeaves = (f: (l: Leaf) => Leaf) => { const which = new Set(together()); commit({ leaves: state.leaves.map((l) => (which.has(l) ? f(l) : l)) }) }
  /** What is done to a page needs its picture first. */
  const await0 = (go: () => void) => { const list = photo ? together().filter((l) => folded(photo!, l)) : []; if (!list.length) { go(); fit(); return } void (async () => { for (const l of list) await unfold(photo!, l, true); if (!closed) { go(); fit() } })() }

  function cropDrag(e: PointerEvent, l: Leaf, corner?: string) {
    if (l !== now()) return
    const c = crop!, [x, y] = spotOf(e, l), move = !corner && x > c.x && y > c.y && x < c.x + c.w && y < c.y + c.h, ax = corner ? (corner.includes('w') ? c.x + c.w : c.x) : x, ay = corner ? (corner.includes('n') ? c.y + c.h : c.y) : y
    drag(e, (q) => {
      let [u, v] = spotOf(q, l)
      if (move) crop = { ...c, x: clamp(c.x + u - x, 0, l.w - c.w), y: clamp(c.y + v - y, 0, l.h - c.h) }
      else { u = clamp(u, 0, l.w); v = clamp(v, 0, l.h); if (q.shiftKey) v = ay + (Math.sign(v - ay || 1) * Math.abs(u - ax) * c.h) / c.w; crop = { x: Math.min(ax, u), y: Math.min(ay, v), w: Math.max(4, Math.abs(u - ax)), h: Math.max(4, Math.abs(v - ay)) } }
      marks()
    }, () => {})
  }
  function doCrop() {
    if (!crop) return
    const l = now(), r = isPdf ? crop : { x: Math.round(crop.x), y: Math.round(crop.y), w: Math.max(1, Math.round(crop.w)), h: Math.max(1, Math.round(crop.h)) }
    crop = null; area = null; tool = 'pointer'
    await0(() => setLeaves((q) => ({ ...moved(q, [1, 0, 0, 1, -r.x, -r.y]), w: r.w, h: r.h, things: q.things.map((t) => ({ ...t, x: t.x - r.x, y: t.y - r.y })), pdf: q.pdf && { ...q.pdf, dx: q.pdf.dx + r.x, dy: q.pdf.dy + r.y } })))
  }
  async function turn(times: number, which = together()) {
    if (photo) for (const l of which) await unfold(photo, l, true)
    const done = new Map<number, Leaf>()
    for (const l of which) { let full: { w: number; h: number } | undefined; if (l.pdf) { const v = (await sources[l.pdf.doc].doc.getPage(l.pdf.page + 1)).getViewport({ scale: 1, rotation: l.pdf.rot }); full = { w: v.width, h: v.height } } done.set(l.id, turned(l, times, full)) }
    area = null
    commit({ leaves: state.leaves.map((l) => done.get(l.id) ?? l) })
  }
  function mirror(y: boolean) {
    await0(() => setLeaves((q) => ({ ...moved(q, y ? [1, 0, 0, -1, 0, q.h] : [-1, 0, 0, 1, q.w, 0]), things: q.things.map((t) => ({ ...t, x: y ? t.x : q.w - t.x - t.w, y: y ? q.h - t.y - t.h : t.y, rot: (360 - t.rot) % 360, fx: y ? t.fx : !t.fx, fy: y ? !t.fy : t.fy })) })))
  }
  async function resize() {
    const l = now(), v = await frame.ask('Picture size', [{ id: 'w', label: 'Width in pixels', kind: 'number', value: String(l.w) }, { id: 'h', label: 'Height in pixels (empty keeps the shape)', kind: 'number', value: '' }], 'Resize')
    if (!v || !(+v.w > 0)) return
    const w = Math.round(+v.w), hh = Math.round(+v.h > 0 ? +v.h : (l.h * w) / l.w), kx = w / l.w, ky = hh / l.h
    if (w * hh > 150e6) return frame.say('That is larger than 150 megapixels.')
    area = null
    await0(() => setLeaves((q) => ({ ...moved(q, [kx, 0, 0, ky, 0, 0]), w, h: hh, things: q.things.map((t) => ({ ...t, x: t.x * kx, y: t.y * ky, w: t.w * kx, h: t.h * ky, width: t.width * kx, size: t.size && t.size * ky, strokes: t.strokes?.map((s) => ({ ...s, w: s.w * kx })), src: t.src && t.kind === 'image' ? scaled(t.src, t.src.width * kx, t.src.height * ky) : t.src })) })))
  }
  /** Halving first keeps fine detail from flickering away when a picture gets much smaller. */
  function scaled(c: Pixels, w: number, hh: number): Pixels { while (c.width > w * 2 && c.height > hh * 2) { const n = canvas(c.width / 2, c.height / 2), g = ctxOf(n); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, n.width, n.height); c = n } const o = canvas(w, hh), g = ctxOf(o); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, o.width, o.height); return o }
  async function canvasSize() {
    const l = now(), v = await frame.ask('Canvas size', [{ id: 'w', label: 'Width in pixels', kind: 'number', value: String(Math.round(l.w)) }, { id: 'h', label: 'Height in pixels', kind: 'number', value: String(Math.round(l.h)) }], 'Change')
    if (!v || !(+v.w > 0) || !(+v.h > 0)) return
    const w = Math.round(+v.w), hh = Math.round(+v.h), dx = Math.round((w - l.w) / 2), dy = Math.round((hh - l.h) / 2)
    area = null; await0(() => setLeaves((q) => ({ ...moved(q, [1, 0, 0, 1, dx, dy]), w, h: hh, things: q.things.map((t) => ({ ...t, x: t.x + dx, y: t.y + dy })) })))
  }
  const SLIDES: [keyof Adjust, string, number][] = [['exposure', 'Exposure', -100], ['brightness', 'Brightness', -100], ['contrast', 'Contrast', -100], ['highlights', 'Highlights', -100], ['shadows', 'Shadows', -100], ['saturation', 'Saturation', -100], ['warmth', 'Warmth', -100], ['hue', 'Hue', -100], ['sharpen', 'Sharpen', 0], ['blur', 'Blur', 0]]
  async function adjust() {
    const t = target()
    if (!t?.src) return frame.say('Select a picture first.')
    // Sliders move over a small copy, so they keep up with a large photo.
    const k = Math.min(1, 1200 / Math.max(t.src.width, t.src.height)), small = k < 1 ? scaled(t.src, t.src.width * k, t.src.height * k) : t.src, a: Adjust = area ? {} : { ...t.adj }, id = leafWith(t.id)!.id
    let queued = false
    const see = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; live = new Map([[t.id, area ? { ...t, src: mix(small, a), adj: undefined } : { ...t, src: small, adj: { ...a } }]]); again(id) }) }
    const mix = (c: Pixels, x: Adjust) => { const n = copyOf(c), m = maskOn(t, c.width, c.height), g = ctxOf(m); g.globalCompositeOperation = 'source-in'; g.drawImage(adjusted(c, x), 0, 0); ctxOf(n).drawImage(m, 0, 0); return n }
    const v = await frame.ask('Adjust colors', SLIDES.map(([key, label, min]) => ({ id: key, label, kind: 'range' as const, min, max: 100, value: String(a[key] ?? 0), live: (x: string) => { a[key] = +x; see() } })), 'Apply')
    live = null
    if (!v) return again(id)
    for (const [key] of SLIDES) a[key] = +v[key]
    setThings((q) => (area ? { ...q, src: mix(pixels(q)!, a), adj: undefined } : { ...q, adj: a }), [t.id])
  }

  // ---- things in and out

  async function pixelsOf(b: Bytes): Promise<Pixels> { const i = await createImageBitmap(new Blob([b])), c = canvas(i.width, i.height); ctxOf(c).drawImage(i, 0, 0); return c }
  async function addPicture(b: Bytes, title = 'Picture') {
    let c: Pixels
    try { c = await pixelsOf(b) } catch { return frame.say('That picture did not open.') }
    const l = now(), k = Math.min(isPdf ? 0.5 : 1, (l.w * 0.9) / c.width, (l.h * 0.9) / c.height), w = c.width * k, hh = c.height * k, t = thing('image', (l.w - w) / 2, (l.h - hh) / 2, w, hh, { src: c, name: title })
    sel = [t.id]; tool = 'pointer'; setLeaf(l.id, (q) => ({ ...q, things: [...q.things, t] }))
  }
  function copyArea(cut: boolean, layer = true) {
    const t = target()
    if (!t || !area) return
    const { x, y, w, h: hh } = area.box, c = canvas(w, hh), g = ctxOf(c), whole = canvas(now().w, now().h), wg = ctxOf(whole)
    draw(wg, { ...t, opacity: 1, blend: 'source-over' }); wg.globalCompositeOperation = 'destination-in'; wg.drawImage(area.mask, 0, 0); g.drawImage(whole, -x, -y)
    const n = thing('image', x, y, w, hh, { src: c, name: 'Copy of ' + (t.name || 'picture') }), left = cut ? within(t, () => {}, 'destination-out') : t
    clip = [n]
    if (!layer) { if (cut) { setThings(() => left, [t.id]) } return }
    area = null; sel = [n.id]
    setLeaf(now().id, (l) => ({ ...l, things: l.things.flatMap((q) => (q.id === t.id ? [left, n] : [q])) }))
  }
  function remove() {
    if (area && target()) return setThings((t) => within(t, () => {}, 'destination-out'), [target()!.id])
    if (!sel.length) return
    const gone = chosen().filter((t) => t.kind === 'kept' && isPdf)
    if (!gone.length) return setThings(() => null)
    commit({ leaves: state.leaves.map((l) => { const g = l.things.filter((t) => sel.includes(t.id) && t.kind === 'kept').map((t) => String(t.from)); return { ...l, things: l.things.filter((t) => !sel.includes(t.id)), pdf: l.pdf && g.length ? { ...l.pdf, gone: [...l.pdf.gone, ...g] } : l.pdf } }) })
  }
  const paste = () => { if (!clip.length) return; const fresh = clip.map((t) => ({ ...t, id: newId(), x: t.x + 12 / zoom, y: t.y + 12 / zoom, from: undefined })); clip = fresh; sel = fresh.map((t) => t.id); setLeaf(now().id, (l) => ({ ...l, things: [...l.things, ...fresh] })) }
  function order(up: boolean, far = false) {
    const id = sel[0], l = leafWith(id)
    if (!l) return
    const a = [...l.things], i = a.findIndex((t) => t.id === id), [t] = a.splice(i, 1), j = far ? (up ? a.length : 0) : clamp(i + (up ? 1 : -1), 0, a.length)
    a.splice(j, 0, t); setLeaf(l.id, (q) => ({ ...q, things: a }))
  }

  // ---- PDF pages

  async function insertFile() {
    const f = await frame.pick('.pdf,image/*')
    if (!f) return
    try {
      let add: Leaf[] = []
      if (f.bytes[0] === 0x25) { const s = await openSource(f.bytes, frame), n = sources.push(s) - 1; for (let i = 0; i < s.doc.numPages; i++) add.push(await leafOf(s, n, i, newId())) }
      else { const c = await pixelsOf(f.bytes), k = Math.min(1, 842 / Math.max(c.width, c.height)), w = c.width * k, hh = c.height * k; add = [{ id: newId(), w, h: hh, things: [thing('image', 0, 0, w, hh, { src: c, name: f.name })] }] }
      const at = page + 1
      commit({ leaves: [...state.leaves.slice(0, at), ...add, ...state.leaves.slice(at)] }); goTo(at)
    } catch (e) { frame.say(e instanceof Error ? e.message : 'That file did not open.') }
  }
  function goTo(i: number) {
    if (playing) { playing.stop(); playing = null }
    if (!isPdf) { const was = now(); sel = []; area = null; crop = null; onMask = false; page = clamp(i, 0, state.leaves.length - 1); const l = now(); if (l.w !== was.w || l.h !== was.h) fit(); else show(); return }
    sel = []; page = clamp(i, 0, state.leaves.length - 1); const v = views.get(now().id); if (v) el.scrollTop = v.el.offsetTop - 16; panel(); frame.touch() }
  const wordsOn = async (l: Leaf) => (l.pdf ? (await (await (await sourceFor(l)).doc.getPage(l.pdf.page + 1)).getTextContent()).items as { str: string; transform: number[]; width: number; height: number; hasEOL: boolean }[] : [])

  // ---- the side panel

  let waits = false
  const soon = (id: number) => { if (waits) return; waits = true; requestAnimationFrame(() => { waits = false; again(id) }) }
  function maskIcon(m: Pixels) { const c = canvas(22, 22), g = ctxOf(c), w = copyOf(scaled(m, 22, 22)), q = ctxOf(w); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#fff'; q.fillRect(0, 0, 22, 22); g.drawImage(w, 0, 0); return c }

  let panelKey: unknown = null
  const thumbs = new Map<string, Pixels>()
  function panel() {
    const key = [state, sel.join(), page].join('|') + (ids.get(state) ?? 0)
    if (key === panelKey) return
    panelKey = key
    if (isPdf) return pagesPanel()
    const l = now(), one = chosen()[0], b = (id: string, tip: string, go: () => void) => h('button', { class: 't', title: tip, 'aria-label': tip, onclick: go }, icon(id))
    side.replaceChildren(...[...(photo?.scan && (state.leaves.length > 1 || /^(tif|ico|gif)$/.test(photo.kind)) ? [pageStrip()] : []), h('div', { class: 'head' }, h('span', {}, 'Layers'), b('plus', 'Add a picture as a layer', () => surface.run('picture')), b('half', 'Add an adjustment layer', () => void frame.ask('Adjustment layer', [{ id: 'k', label: 'It changes', kind: 'choice', options: FIXES.map(([, n]) => n), value: 'Levels' }], 'Add').then((v) => { const f = v && FIXES.find(([, n]) => n === v.k); if (f) addFix(f[2]()) })), b('mask', 'Add a mask', () => addMask(area ? 'area' : 'all')), b('up', 'Bring forward', () => order(true)), b('down', 'Send backward', () => order(false)), b('delete', 'Delete layer', () => { area = null; remove() })),
      ...[...l.things].reverse().map((t) => {
        const eye = h('span', { title: t.hidden ? 'Show' : 'Hide', role: 'button', 'aria-label': t.hidden ? 'Show' : 'Hide', style: t.hidden ? 'opacity:.3' : '', onclick: (e: Event) => { e.stopPropagation(); setThings((q) => ({ ...q, hidden: !q.hidden }), [t.id]) } }, icon('eye'))
        const chip = t.mask && h('span', { class: 'chip' + (onMask && sel.includes(t.id) ? ' on' : '') + (t.maskOff ? ' off' : ''), role: 'button', title: 'Mask: click to paint on it, Shift-click to turn it off', 'aria-label': 'Mask', onclick: (e: Event) => { e.stopPropagation(); if ((e as MouseEvent).shiftKey) return setThings((q) => ({ ...q, maskOff: !q.maskOff }), [t.id]); onMask = !(onMask && sel.includes(t.id)); sel = [t.id]; if (onMask) { tool = 'retouch'; brush.kind = 'brush' } panelKey = null; marks(); panel(); frame.touch() } }, maskIcon(t.mask))
        return h('button', { class: 'item' + (sel.includes(t.id) ? ' on' : '') + (t.clip ? ' clip' : ''), onclick: (e: Event) => { onMask = false; sel = (e as MouseEvent).shiftKey ? [...new Set([...sel, t.id])] : [t.id]; marks(); panel(); frame.touch() }, ondblclick: async () => { const v = await frame.ask('Name this layer', [{ id: 'n', label: 'Name', value: t.name }]); if (v) setThings((q) => ({ ...q, name: v.n }), [t.id]) } }, eye, t.kind === 'fix' && icon('half'), h('span', { class: 'n' }, t.kind === 'text' ? (t.text ?? '').slice(0, 40) : t.name || t.kind), chip, t.kind === 'kept' && h('span', { class: 'g', title: 'Kept in the file, not shown here' }, 'kept'))
      }),
      one && one.kind !== 'kept' && h('label', { class: 'slide' }, 'Opacity', h('input', { type: 'range', min: '0', max: '100', value: String(Math.round(one.opacity * 100)), oninput: (e: Event) => { live = new Map([[one.id, { ...one, opacity: +(e.target as HTMLInputElement).value / 100 }]]); again() }, onchange: (e: Event) => { live = null; setThings((q) => ({ ...q, opacity: +(e.target as HTMLInputElement).value / 100 }), [one.id]) } })),
      one && one.kind === 'image' && h('label', { class: 'slide', title: 'How solid the layer is; its shadow, outline and glow stay as they are' }, 'Fill', h('input', { type: 'range', min: '0', max: '100', value: String(Math.round((one.solid ?? 1) * 100)), oninput: (e: Event) => { live = new Map([[one.id, { ...one, solid: +(e.target as HTMLInputElement).value / 100 }]]); again() }, onchange: (e: Event) => { live = null; setThings((q) => ({ ...q, solid: +(e.target as HTMLInputElement).value / 100 }), [one.id]) } })),
      one && one.kind !== 'kept' && h('label', { class: 'slide' }, 'Blend', (() => { const s = h('select', { class: 'pickv', style: 'max-width:none', onchange: () => setThings((q) => ({ ...q, blend: s.value }), [one.id]) }, ...BLENDS.map((v) => new Option(v === 'source-over' ? 'Normal' : v === 'lighter' ? 'Add' : v[0].toUpperCase() + v.slice(1).replace('-', ' '), v))); s.value = one.blend; return s })()),
      one?.kind === 'fix' && one.fix && tonePanel(one.fix, () => { const c = below(one); return histogram(ctxOf(c).getImageData(0, 0, c.width, c.height).data) }, (f) => { live = new Map([[one.id, { ...one, fix: f }]]); soon(leafWith(one.id)!.id) }, (f) => { live = null; setThings((q) => ({ ...q, fix: f }), [one.id]) }, () => { panelKey = null; panel() })].filter((x) => x instanceof Node) as Node[])
  }
  let from = -1
  const sized = () => photo?.scan?.what === 'Size', film = () => photo?.scan?.what === 'Frame' || (/^(gif|png|webp)$/.test(photo?.kind ?? '') && state.leaves.length > 1), nameOfPage = (l: Leaf, i: number) => (sized() ? `${Math.round(l.w)} × ${Math.round(l.h)}` : film() ? `${i + 1}  ·  ${+((l.wait ?? 100) / 1000).toFixed(2)} s` : (l.of !== undefined && photo!.scan!.list[l.of].name) || `Page ${i + 1}`)
  /** Smaller views of every page, or of every size of an icon, above the layers of the one on the table. */
  function pageStrip(): HTMLElement {
    const b = (id: string, tip: string, go: () => void) => h('button', { class: 't', title: tip, 'aria-label': tip, onclick: go }, icon(id)), word = sized() ? 'size' : film() ? 'frame' : 'page'
    const strip = h('div', { class: 'strip' }, ...state.leaves.map((l, i) => {
      const c = h('canvas', { width: '1', height: '1' }), m = h('button', { class: 'mini' + (i === page ? ' on' : ''), draggable: 'true', 'data-i': String(i), title: nameOfPage(l, i), onclick: () => goTo(i) }, c, h('span', { class: 'n' }, nameOfPage(l, i)))
      m.ondragstart = () => { from = i }; m.ondragover = (e) => { e.preventDefault(); m.classList.add('drop') }; m.ondragleave = () => m.classList.remove('drop')
      m.ondrop = (e) => { e.preventDefault(); m.classList.remove('drop'); if (from >= 0 && from !== i) { const a = [...state.leaves], [x] = a.splice(from, 1); a.splice(i, 0, x); page = i; commit({ leaves: a }) } from = -1 }
      const k = Math.min(1, 72 / Math.max(l.w, l.h)); c.style.width = l.w * k + 'px'; c.style.height = l.h * k + 'px'
      peek.observe(m); (m as HTMLElement & { go?: () => void }).go = () => void tiny(l, c, k * dpr())
      return m
    }))
    requestAnimationFrame(() => strip.querySelector('.mini.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
    return h('div', { class: 'pages' }, h('div', { class: 'head' }, h('span', {}, sized() ? 'Sizes' : film() ? 'Frames' : 'Pages'), film() && state.leaves.length > 1 && b(playing ? 'pause' : 'play', playing ? 'Stop' : 'Play', () => play(!playing)), film() && b('clock', 'How long frames show', () => void setWait()), b('plus', film() ? 'Copy this frame' : `Add a ${word}`, () => (film() ? copyPage() : void addPage())), b('delete', `Delete this ${word}`, dropPage)), strip)
  }
  const copyPage = () => { const l = now(); commit({ leaves: [...state.leaves.slice(0, page + 1), { ...l, id: newId(), things: l.things.map((q) => ({ ...q, id: newId() })) }, ...state.leaves.slice(page + 1)] }); goTo(page + 1) }
  // ---- moving pictures
  let playing: { stop(): void } | null = null
  function play(on: boolean) {
    playing?.stop(); playing = null
    if (!on || state.leaves.length < 2) { panelKey = null; panel(); return }
    if (typing || wording) finish()
    sel = []; area = null; crop = null
    let gone = false, late = 0, left = state.loops ?? photo!.scan?.loops ?? 0
    const list = state.leaves
    playing = { stop() { gone = true; clearTimeout(late) } }
    if (page === list.length - 1) page = 0
    const step = async () => {
      const l = list[page], began = performance.now()
      if (photo && folded(photo, l)) await unfold(photo, l)
      if (gone || closed) return
      const v = views.values().next().value
      if (v) paintLeaf(l, v, v.c.width / l.w || 1)
      side.querySelectorAll('.strip .mini').forEach((m, j) => m.classList.toggle('on', j === page)); frame.touch()
      // Browsers show a frame that asks for nearly no time for a tenth of a second.
      const wait = (l.wait ?? 100) < 11 ? 100 : l.wait!
      late = window.setTimeout(() => { if (page === list.length - 1) { if (left && !--left) { play(false); show(); return } page = 0 } else page++; void step() }, Math.max(0, wait - (performance.now() - began)))
    }
    panelKey = null; panel(); void step()
  }
  /** Anything done by hand stops it where it is. */
  const halt = () => { if (playing) { play(false); show() } }
  async function setWait() {
    const v = await frame.ask('Time', [{ id: 's', label: 'Seconds a frame shows', kind: 'number', value: String((now().wait ?? 100) / 1000), min: 0 }, { id: 'w', label: 'For', kind: 'choice', options: ['This frame', 'All frames'], value: 'All frames' }, { id: 'n', label: 'Plays how often (0 is without end)', kind: 'number', value: String(state.loops ?? photo!.scan?.loops ?? 0), min: 0 }], 'Change'), ms = Math.round(+(v?.s ?? NaN) * 1000)
    if (!v || !(ms >= 0)) return
    commit({ leaves: state.leaves.map((l, i) => (v.w === 'All frames' || i === page ? { ...l, wait: ms } : l)), loops: Math.max(0, Math.round(+v.n || 0)) })
  }
  /** The chosen layers, at the same place in every frame. */
  function onAll() {
    const mine = now().things.filter((t) => sel.includes(t.id) && t.kind !== 'kept'), here = now().id
    if (!mine.length) return frame.say('Choose the layer first, such as a text. It then goes on every frame.')
    void (async () => { for (const l of state.leaves) if (photo) await unfold(photo, l, true); commit({ leaves: state.leaves.map((l) => (l.id === here ? l : { ...l, things: [...l.things, ...mine.map((t) => ({ ...t, id: newId() }))] })) }) })()
  }
  async function addFrames() {
    const f = await frame.pick('image/*,.tif,.tiff,.tga,.qoi,.psd')
    if (!f) return
    const p = await openPhoto(f.name, f.bytes), { w, h: hh } = now(), more: Leaf[] = []
    for (const l of p.leaves) { await unfold(p, l); const c = flat(l, 1, null), k = Math.min(w / l.w, hh / l.h); more.push({ id: newId(), w, h: hh, back: 'see', wait: l.wait ?? now().wait ?? 100, things: [thing('image', (w - l.w * k) / 2, (hh - l.h * k) / 2, l.w * k, l.h * k, { src: c, name: 'Picture' })] }) }
    commit({ leaves: [...state.leaves.slice(0, page + 1), ...more, ...state.leaves.slice(page + 1)] }); goTo(page + 1)
  }
  const tinies = new WeakMap<Thing[], Pixels>()
  let line: Promise<unknown> = Promise.resolve()
  function tiny(l: Leaf, c: HTMLCanvasElement, k: number): Promise<unknown> {
    // One after the other, and only while it is still wanted: a page of a scan takes a moment to unpack.
    return (line = line.then(async () => {
      if (closed || !c.isConnected) return
      let f = tinies.get(l.things)
      if (!f || !l.things.length) { const q = tinyOf.get(l.of ?? -1); f = !l.things.length && q ? q : undefined }
      if (!f) { if (folded(photo!, l)) { await new Promise((ok) => setTimeout(ok)); await unfold(photo!, l) } f = scaled(flat(l, 1, null), Math.max(1, l.w * k), Math.max(1, l.h * k)); if (l.of !== undefined && l.things === photo!.leaves[l.of].things) tinyOf.set(l.of, f); else tinies.set(l.things, f) }
      c.width = f.width; c.height = f.height; ctxOf(c).drawImage(f, 0, 0)
    }).catch((e) => console.warn(e)))
  }
  const tinyOf = new Map<number, Pixels>()
  async function addPage() {
    if (sized()) {
      const had = state.leaves.map((l) => Math.round(l.w)), v = await frame.ask('Add a size', [{ id: 'n', label: 'Width and height in pixels, up to 256', kind: 'number', value: String([256, 128, 64, 48, 32, 24, 16].find((n) => !had.includes(n)) ?? 96), min: 1, max: 256 }], 'Add'), n = Math.round(+(v?.n ?? 0))
      if (!v || !(n > 0)) return
      if (n > 256) return frame.say('An icon is 256 pixels wide at most.')
      return addSizes([n])
    }
    const f = await frame.pick('image/*,.tif,.tiff,.tga,.qoi,.psd')
    if (!f) return
    const p = await openPhoto(f.name, f.bytes), more: Leaf[] = []
    for (const l of p.leaves) { await unfold(p, l); more.push({ ...l, id: newId(), of: undefined, things: [...l.things] }) }
    commit({ leaves: [...state.leaves.slice(0, page + 1), ...more, ...state.leaves.slice(page + 1)] }); goTo(page + 1)
  }
  /** Draws these sizes of an icon from the one on the table. A size that is there already is drawn anew. */
  function addSizes(list: number[]) {
    const l = now(), c = flat(l, 1, null), made = list.map((n): Leaf => ({ id: newId(), w: n, h: n, back: 'see', things: [thing('image', 0, 0, n, n, { src: inSquare(c, n), name: 'Picture' })] }))
    const rest = state.leaves.filter((q) => q === l || !list.includes(Math.round(q.w))), all = [...rest, ...made].sort((a, b) => b.w - a.w)
    commit({ leaves: all }); goTo(all.indexOf(list.length === 1 ? made[0] : l))
  }
  function pagesPanel() {
    const b = (id: string, tip: string, go: () => void) => h('button', { class: 't', title: tip, 'aria-label': tip, onclick: go }, icon(id))
    side.replaceChildren(h('div', { class: 'head' }, h('span', {}, 'Pages'), b('plus', 'Add pages from a file', () => void insertFile()), b('rotate', 'Turn this page', () => void turn(1)), b('delete', 'Delete this page', () => dropPage())),
      ...state.leaves.map((l, i) => {
        const c = h('canvas', { width: '1', height: '1' }), m = h('button', { class: 'mini' + (i === page ? ' on' : ''), draggable: 'true', 'data-i': String(i), onclick: () => goTo(i) }, c, String(i + 1))
        m.ondragstart = () => { from = i }
        m.ondragover = (e) => { e.preventDefault(); m.classList.add('drop') }
        m.ondragleave = () => m.classList.remove('drop')
        m.ondrop = (e) => { e.preventDefault(); m.classList.remove('drop'); if (from >= 0 && from !== i) { const a = [...state.leaves], [x] = a.splice(from, 1); a.splice(i, 0, x); page = i; commit({ leaves: a }) } from = -1 }
        const k = 150 / l.w; c.style.width = Math.min(150, (190 * l.w) / l.h) + 'px'; c.style.aspectRatio = `${l.w}/${l.h}`; peek.observe(m); (m as HTMLElement & { go?: () => void }).go = () => void small(l, c, k * dpr())
        return m
      }))
    side.querySelector('.mini.on')?.scrollIntoView({ block: 'nearest' })
  }
  const peek = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) { peek.unobserve(e.target); (e.target as HTMLElement & { go?: () => void }).go?.() } }, { rootMargin: '200px' })
  async function small(l: Leaf, c: HTMLCanvasElement, k: number) {
    const key = l.pdf ? `${l.pdf.doc}/${l.pdf.page}/${l.pdf.rot}/${l.pdf.dx}/${l.pdf.dy}/${l.w}/${leanKey(l)}` : ''
    if (l.pdf && !thumbs.has(key)) thumbs.set(key, await paint(await sourceFor(l), l, k))
    const f = flat(l, k, thumbs.get(key) ?? null, l.things, '#ffffff')
    c.width = f.width; c.height = f.height; ctxOf(c).drawImage(f, 0, 0)
  }
  function dropPage() { if (state.leaves.length < 2) return frame.say(isPdf ? 'A PDF needs at least one page.' : sized() ? 'An icon needs at least one size.' : film() ? 'The picture needs at least one frame.' : 'The picture needs at least one page.'); commit({ leaves: state.leaves.filter((_, i) => i !== page) }); if (!isPdf) fit() }

  // ---- size on screen

  function fit(whole = !isPdf) {
    // A small picture, such as an icon, is shown with pixels large enough to hit.
    if (!isPdf && Math.max(now().w, now().h) <= 128) { const l = now(); return zoomTo(clamp(Math.floor(Math.min((el.clientWidth - 48) / l.w, (el.clientHeight - 48) / l.h)), 1, Math.max(2, Math.floor(640 / Math.max(l.w, l.h))))) }
    const l = now(), w = el.clientWidth - 48, hh = el.clientHeight - 48; zoomTo(clamp(Math.min(w / l.w, whole ? hh / l.h : isPdf ? 1.6 : 9), 0.02, whole ? 1 : 4)) }
  function zoomTo(z: number, x = el.clientWidth / 2, y = el.clientHeight / 2) {
    z = clamp(z, 0.02, 32)
    const v = views.get(now().id)?.el, px = v ? (el.scrollLeft + x - v.offsetLeft) / zoom : 0, py = v ? (el.scrollTop + y - v.offsetTop) / zoom : 0
    zoom = z; show(); dress()
    if (wording) void readPage(state.leaves.find((l) => l.id === wording!.leaf)!).then((r) => wording?.box.place(r.view.map((q) => q * zoom)))
    if (v) { el.scrollLeft = v.offsetLeft + px * z - x; el.scrollTop = v.offsetTop + py * z - y }
  }
  el.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const r = el.getBoundingClientRect(); zoomTo(zoom * Math.exp(-e.deltaY / (e.ctrlKey && Math.abs(e.deltaY) < 30 ? 90 : 400)), e.clientX - r.left, e.clientY - r.top) }, { passive: false })
  el.addEventListener('scroll', () => { if (!isPdf || state.leaves.length < 2) return; const mid = el.scrollTop + el.clientHeight / 3, i = state.leaves.findIndex((l) => { const v = views.get(l.id)!.el; return v.offsetTop + v.offsetHeight > mid }); if (i >= 0 && i !== page) { page = i; side.querySelectorAll('.mini').forEach((m, j) => m.classList.toggle('on', j === i)); side.querySelector('.mini.on')?.scrollIntoView({ block: 'nearest' }); frame.touch() } })

  const keys = (e: KeyboardEvent) => {
    if (closed || !el.isConnected || typing || wording || (e.target as HTMLElement).closest?.('input,textarea,select,.box')) return
    const c = mac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase()
    const arrows: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }
    if (k === ' ' && film() && state.leaves.length > 1) { e.preventDefault(); if (playing) halt(); else play(true); return }
    halt()
    if (c && k === 'z') surface.run(e.shiftKey ? 'redo' : 'undo')
    else if (c && k === 'y') surface.run('redo')
    else if (c && k === 'a') { if (isPdf && !sel.length) return; sel = now().things.filter((t) => t.kind !== 'kept' && !t.hidden).map((t) => t.id); marks(); panel() }
    else if (c && k === 'j') { if (area) copyArea(false); else { clip = chosen(); paste() } }
    else if (c && !isPdf && (k === 'l' || k === 'm')) addFix(FIXES.find(([n]) => n === (k === 'l' ? 'levels' : 'curves'))![2]())
    else if (c && k === 'e' && !isPdf) mergeDown()
    else if (c && k === 'd') { clip = chosen(); paste() }
    else if (c && (k === '=' || k === '+')) zoomTo(zoom * 1.25)
    else if (c && k === '-') zoomTo(zoom / 1.25)
    else if (c && k === '0') fit()
    else if (c && 'biu'.includes(k)) surface.run(k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline')
    else if (c || e.altKey) return
    else if (k === 'delete' || k === 'backspace') remove()
    else if (k === 'escape') { crop = null; area = null; sel = []; tool = 'pointer'; marks(); panel() }
    else if (k === 'enter' && crop) doCrop()
    else if (k === 'enter' && chosen()[0]?.kind === 'text') type(leafWith(sel[0])!, chosen()[0], false)
    else if (arrows[k] && sel.length) { const n = e.shiftKey ? 10 : 1; setThings((t) => (t.kind === 'kept' ? t : { ...t, x: t.x + arrows[k][0] * n, y: t.y + arrows[k][1] * n })) }
    else if (k === 'pagedown' && state.leaves.length > 1) goTo(page + 1)
    else if (k === 'pageup' && state.leaves.length > 1) goTo(page - 1)
    else if (k === 'home' && isPdf) goTo(0)
    else if (k === 'end' && isPdf) goTo(state.leaves.length - 1)
    else if ({ v: 1, t: 1, p: 1, h: 1, e: 1, m: 1, c: 1, b: 1, j: 1, s: 1 }[k] && k.length === 1) 'bjs'.includes(k) ? isPdf || surface.run('retouch', { b: 'brush', j: 'heal', s: 'clone' }[k]) : surface.run(({ v: 'pointer', t: 'text', p: 'pen', h: 'marker', e: 'eraser', m: 'area', c: 'crop' } as Record<string, ToolId>)[k], '')
    else if (k === '[' || k === ']') if (tool === 'retouch') brush.size = clamp(Math.round(brush.size * (k === ']' ? 1.25 : 0.8)), 1, 2000); else pen.width = clamp(Math.round(pen.width * (k === ']' ? 1.3 : 0.77)) || 1, 1, 400)
    else return
    e.preventDefault(); frame.touch()
  }
  addEventListener('keydown', keys)
  const inField = () => typing || wording || (document.activeElement as HTMLElement | null)?.closest?.('input,textarea,select')
  const onCopy = (e: ClipboardEvent) => {
    if (closed || inField() || (isPdf && !sel.length)) return
    if (area && target()) copyArea(e.type === 'cut', false); else if (sel.length) { clip = chosen().filter((t) => t.kind !== 'kept'); if (e.type === 'cut') remove() } else return
    e.preventDefault(); e.clipboardData?.setData('text/plain', clip.map((t) => t.text ?? '').join('\n')); mine = true
    const c = clip.length === 1 && clip[0].kind === 'image' ? pixels(clip[0]) : null
    if (c) void (async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Promise((ok) => c.toBlob((b) => ok(b!), 'image/png')) })]) } catch { /* the copy inside Vein still works */ } })()
  }
  let mine = false
  const onPaste = async (e: ClipboardEvent) => {
    if (closed || inField()) return
    const f = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))?.getAsFile(), s = e.clipboardData?.getData('text/plain')
    if (mine && clip.length && (!s || clip.some((t) => t.text))) { e.preventDefault(); return paste() }
    if (f) { e.preventDefault(); return addPicture(new Uint8Array(await f.arrayBuffer()), 'Pasted picture') }
    if (s) { e.preventDefault(); const l = now(), t = thing('text', l.w * 0.1, l.h * 0.1, l.w * 0.8, 0, { text: s, font: pen.font, size: pen.size, color: pen.color, name: 'Text' }); t.h = tall(t); sel = [t.id]; setLeaf(l.id, (q) => ({ ...q, things: [...q.things, t] })) } else if (clip.length) paste()
  }
  const away = () => { mine = false }
  addEventListener('copy', onCopy); addEventListener('cut', onCopy); addEventListener('paste', onPaste); addEventListener('blur', away)
  el.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() })
  el.addEventListener('drop', async (e) => { const f = e.dataTransfer?.files[0]; if (!f) return; e.preventDefault(); e.stopPropagation(); if (f.type.startsWith('image/')) await addPicture(new Uint8Array(await f.arrayBuffer()), f.name) })

  // ---- what the frame asks

  const kindNow = (): Thing | undefined => typing?.t ?? (wording ? thing('text', 0, 0, 0, 0, wording.box.look()) : undefined) ?? chosen().find((t) => t.kind !== 'kept')
  const style = (x: Partial<Thing>) => {
    Object.assign(pen, Object.fromEntries(Object.entries(x).filter(([k]) => k in pen)))
    if (x.color && !typing && !sel.length && tints[tool]) tints[tool] = x.color
    if (typing) { typing.t = { ...typing.t, ...x }; dress(); return }
    if (wording) { const o: Over = Object.fromEntries(Object.entries(x).filter(([k]) => /^(font|size|bold|italic|color)$/.test(k))); if (Object.keys(o).length) wording.box.style(o); return }
    if (sel.length) setThings((t) => { if (t.kind === 'kept') return t; const n = { ...t, ...x }; if (x.color !== undefined && t.strokes) n.strokes = t.strokes.map((s) => ({ ...s, c: x.color! })); if (x.width !== undefined && t.strokes) n.strokes = n.strokes!.map((s) => ({ ...s, w: x.width! })); if (t.kind === 'text') n.h = tall(n); return n })
  }
  const surface: Surface = {
    el, side,
    state(id) {
      const t = kindNow(), words = t?.kind === 'text' || (!t && tool === 'text'), drawing = /^(pen|marker|shape|eraser)$/.test(tool), stroked = !!t && /^(rect|ellipse|line|arrow|ink|marker)$/.test(t.kind)
      if (wording && /^(underline|left|center|right|fill|opacity)$/.test(id)) return undefined
      switch (id) {
        case 'undo': return { able: past.length > 0 || !!typing || !!wording }
        case 'redo': return { able: next.length > 0 }
        case 'zoom': return { value: Math.round(zoom * 100) + '%' }
        case 'pointer': case 'text': case 'pen': case 'marker': case 'eraser': case 'shape': return { on: tool === id }
        case 'retouch': return isPdf ? undefined : { on: tool === id }
        case 'hard': return tool === 'retouch' && !/^(gradient|drop|redeye|heal)$/.test(brush.kind) || (onMask && tool === 'eraser') ? { value: String(brush.hard) } : undefined
        case 'area': return isPdf ? undefined : { on: tool === id }
        case 'crop': return { on: !!crop }
        case 'width': if (tool === 'retouch' || (onMask && tool === 'eraser')) return /^(gradient|drop)$/.test(brush.kind) ? undefined : { value: String(brush.size) }; return drawing || stroked ? { value: String(t?.width ?? pen.width) } : undefined
        case 'opacity': return drawing || tool === 'retouch' || (t && isPdf) ? { value: String(Math.round((t?.opacity ?? pen.opacity) * 100)) } : undefined
        case 'font': return words ? { value: t?.font ?? pen.font } : undefined
        case 'size': return words ? { value: String(Math.round((t?.size ?? pen.size) * 10) / 10) } : undefined
        case 'bold': return words ? { on: !!(t ?? pen).bold } : undefined
        case 'italic': return words ? { on: !!(t ?? pen).italic } : undefined
        case 'underline': return words ? { on: !!(t ?? pen).under } : undefined
        case 'left': case 'center': case 'right': return words ? { on: ((t ?? pen).align ?? 'left') === id } : undefined
        case 'color': return tool === 'retouch' && /^(brush|pencil|gradient|drop)$/.test(brush.kind) ? { value: pen.color } : words || drawing || stroked ? { value: t?.color ?? pen.color } : undefined
        case 'fill': return tool === 'retouch' && brush.kind === 'gradient' ? { value: pen.fill } : words || tool === 'shape' || t?.kind === 'rect' || t?.kind === 'ellipse' || t?.kind === 'cover' || area ? { value: t?.fill ?? pen.fill } : undefined
        case 'rotate': return {}
        case 'flip': return isPdf && !t ? undefined : {}
        case 'adjust': return target() ? {} : undefined
        case 'front': case 'back': return isPdf && !t ? undefined : { able: sel.length === 1 }
        case 'delete': return { able: sel.length > 0 || !!area }
        case 'picture': return {}
      }
    },
    run(id, v = '') {
      const t = kindNow()
      const go = (x: ToolId) => { if (typing || wording) finish(); if (x === 'text' && now().pdf) void readPage(now()).catch(() => {}); crop = null; tool = tool === x && !v ? 'pointer' : x; if (x !== 'pointer') sel = []; if (tints[x]) { if ((tool === 'marker') !== (pen.opacity === 0.45)) pen.opacity = tool === 'marker' ? 0.45 : 1; pen.color = tints[x] } marks(); panel() }
      switch (id) {
        case 'undo': if (wording) { wording.box.el.remove(); wording = null; marks(); break } if (typing) { finish(); if (!past.length) break } if (past.length) { next.push(state); state = past.pop()!; crop = null; area = null; show(); refillAll() } break
        case 'redo': if (next.length) { past.push(state); state = next.pop()!; show(); refillAll() } break
        case 'pointer': case 'text': case 'pen': case 'marker': case 'eraser': if (id === 'marker' && isPdf && markWords(tool === 'marker' ? pen.color : '#ffd400', 'mark')) break; go(id); break
        case 'shape': if (v) shape = v as Kind; go(id); break
        case 'area': if (v) areaKind = v; go(id); break
        case 'crop': if (typing || wording) finish(); sel = []; crop = crop ? null : area?.leaf === now().id ? { ...area.box } : { x: 0, y: 0, w: now().w, h: now().h }; tool = 'pointer'; marks(); break
        case 'retouch': { if (v) brush.kind = v as Brush; const s = sel; go(id); sel = s; brush.from = v === 'clone' ? null : brush.from; if (v === 'clone') frame.say(`Hold ${mac ? 'Option' : 'Alt'} and click the place to copy from.`); marks(); panel(); break }
        case 'hard': brush.hard = +v; break
        case 'width': if (tool === 'retouch' || (onMask && tool === 'eraser')) { brush.size = +v; break } style({ width: +v }); break
        case 'opacity': style({ opacity: +v / 100 }); break
        case 'font': style({ font: v }); break
        case 'size': style({ size: +v }); break
        case 'bold': style({ bold: !(t ?? pen).bold }); break
        case 'italic': style({ italic: !(t ?? pen).italic }); break
        case 'underline': style({ under: !(t ?? pen).under }); break
        case 'left': case 'center': case 'right': style({ align: id }); break
        case 'color': style({ color: v || '#000000' }); break
        case 'fill': if (area && target()) setThings((q) => within(q, (g, w, hh) => { if (v) { g.fillStyle = v; g.fillRect(0, 0, w, hh) } }, v ? 'source-over' : 'destination-out'), [target()!.id]); else style({ fill: v }); break
        case 'rotate': { const n = Math.round(+(v || 90) / 90); if (t && !(t.kind === 'image' && !isPdf && now().things.length === 1)) setThings((q) => (q.kind === 'kept' ? q : { ...q, rot: (q.rot + n * 90 + 360) % 360 })); else void turn(n).then(() => { if (!isPdf) fit() }); break }
        case 'flip': if (t && !(t.kind === 'image' && !isPdf && now().things.length === 1)) setThings((q) => ({ ...q, ...(v === 'y' ? { fy: !q.fy } : { fx: !q.fx }) })); else mirror(v === 'y'); break
        case 'adjust': void adjust(); break
        case 'front': order(true); break
        case 'back': order(false); break
        case 'delete': remove(); break
        case 'picture': void frame.pick('image/*').then((f) => f && addPicture(f.bytes, f.name)); break
      }
      frame.touch()
    },
    more,
    formats: isPdf ? ['png', 'jpg', 'txt'] : ['png', 'jpg', 'webp', 'pdf', 'psd', 'gif', 'bmp', 'tif', 'tga', 'qoi', 'avif', 'jxl', 'ico'].filter((f) => f !== photo!.kind),
    copyOnly: () => (refused ? 'png' : undefined),
    saves: () => (photo?.scan?.to && photo.scan.kind === kindAs(extOf(frame.name)) && ids.get(state) ? photo.scan.to : undefined),
    async save(as) {
      if (typing || wording) finish()
      await settling
      if (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('field')) document.activeElement.blur()
      if (photo) {
        if (!as && !ids.get(state)) return bytes
        const kind = as ?? (kindAs(extOf(frame.name)) || photo.kind)
        // What can only be written as another kind leaves a copy when Vein closes.
        const fail = (e: unknown): never => { if (!as && kind !== 'psd' && kind !== 'psb') refused = true; throw e }
        if (!as && photo.scan && kind === photo.kind) return saveScan(photo, state.leaves, state.loops ?? photo.scan.loops).catch(fail)
        return savePhoto(now(), kind, bytes, photo.psd, state.leaves.length > 1 && !sized() && (!film() || /^(gif|png|webp)$/.test(kind)) ? state.leaves : undefined, photo, state.loops ?? photo.scan?.loops).catch(fail)
      }
      if (as === 'txt') { const out: string[] = []; for (const l of state.leaves) out.push((await wordsOn(l)).map((i) => i.str + (i.hasEOL ? '\n' : '')).join('')); return utf8(out.join('\n\n')) }
      if (as) { const l = now(), c = flat(l, 2, l.pdf ? await paint(await sourceFor(l), l, 2) : null, l.things, '#ffffff'); return blob(c, as === 'png' ? 'image/png' : 'image/jpeg', 0.92) }
      if (!ids.get(state)) return bytes
      return savePdf(sources, state, sourceFor)
    },
    busy: () => !!typing || !!wording || !!live,
    revision: () => (wording?.box.changed() ? -1 : typing && typing.box.value !== (typing.fresh ? '' : leafWith(typing.t.id)?.things.find((t) => t.id === typing!.t.id)?.text) ? -1 : ids.get(state)!),
    status() {
      const l = now(), t = chosen()
      const what = t.length > 1 ? `${t.length} things selected` : t[0] ? `${t[0].name || t[0].kind}, ${Math.round(t[0].w)} × ${Math.round(t[0].h)}` : area ? `Area, ${Math.round(area.box.w)} × ${Math.round(area.box.h)}` : ''
      return (isPdf ? `Page ${page + 1} of ${state.leaves.length}${fixed ? '  ·  Can only be shown' : ''}` : `${state.leaves.length > 1 ? `${sized() ? 'Size' : film() ? 'Frame' : 'Page'} ${page + 1} of ${state.leaves.length}  ·  ` : ''}${Math.round(l.w)} × ${Math.round(l.h)} pixels${photo?.scan?.note && l.of !== undefined ? '  ·  ' + photo.scan.note(l.of) : ''}`) + (what ? '  ·  ' + what : '')
    },
    ...(isPdf && {
      find(q: Find, step: -1 | 0 | 1) { void search(q, step); return { at: hits.length ? hitNow + 1 : 0, of: hits.length } },
      replace: replaceWords,
    }),
    async agent(q0) {
      const q = { ...q0, id: q0.id === undefined ? undefined : Number(q0.id) }, word = /^w(\d+)$/.exec(String(q0.id ?? ''))
      if (typing || wording) finish()
      await settling
      if (q.page) { if (!state.leaves[q.page - 1]) throw new Error(`There are ${state.leaves.length} pages.`); if (q.page - 1 !== page) goTo(q.page - 1); await ready(now()) }
      const l = now(), tell = (t: Thing) => ({ id: t.id, kind: t.kind, name: t.name || undefined, text: t.text, x: Math.round(t.x), y: Math.round(t.y), w: Math.round(t.w), h: Math.round(t.h), turned: t.rot || undefined, opacity: t.opacity, color: t.color, hidden: t.hidden, clip: t.clip || undefined, mask: t.mask ? (t.maskOff ? 'off' : 'on') : undefined, fix: t.fix, style: t.style })
      if (fixed && q.do === 'write') throw new Error(fixed)
      if (q.do === 'read') {
        const words: string[] = []
        if (isPdf) for (const p of q.page ? [l] : state.leaves) words.push((await wordsOn(p)).map((i) => i.str + (i.hasEOL ? '\n' : '')).join(''))
        const fields = isPdf ? (await Promise.all((q.page ? [l] : state.leaves).filter((p) => p.pdf).map(async (p) => (await boxes(await sourceFor(p), p)).fields))).flat().map((f) => ({ name: f.name, kind: f.type, value: state.values[f.name] ?? f.value, options: f.options?.map((o) => o.v), on: f.type === 'check' || f.type === 'radio' ? f.on : undefined })) : undefined
        return { kind: isPdf ? 'pdf' : 'picture', pages: isPdf || photo?.scan ? state.leaves.length : undefined, page: page + 1, w: Math.round(l.w), h: Math.round(l.h), words: q.page && l.pdf ? await readPage(l).then(tellWords, (e: Error) => e.message) : undefined, text: isPdf ? words.map((w, i) => (q.page ? w : `Page ${i + 1}\n${w}`)).join('\n\n') : undefined, fields, things: l.things.map(tell) }
      }
      if (word) {
        if (!l.pdf) throw new Error('This page has no words of its own.')
        const got = await readPage(l), b = got.words.blocks[+word[1] - 1], s = (q.set ?? {}) as Over & { text?: string; x?: number; y?: number; w?: number }, text = q.text ?? s.text
        if (!b) throw new Error('No words here have that id. Read the page again.')
        const styles = [...got.words.styles], was = lettersOf(b), r = rectOf(b, got.view), over: Over = Object.fromEntries(Object.entries({ size: q.size, color: q.color, ...s }).filter(([k, v]) => /^(font|size|bold|italic|color)$/.test(k) && v !== undefined))
        let to: Letter[] = was
        if (text !== undefined) {
          // Letters that stay keep their look; new ones take the look of what they replace.
          const o = textOf(was), st = was.flatMap((l) => Array(l.c.length).fill(l.st) as number[])
          let a = 0, z = 0
          while (a < o.length && a < text.length && o[a] === text[a]) a++
          while (z < o.length - a && z < text.length - a && o[o.length - 1 - z] === text[text.length - 1 - z]) z++
          to = lettersFrom(was, text.split('').map((c, i) => ({ c, st: i < a ? st[i] : i >= text.length - z ? st[o.length - text.length + i] : st[Math.min(a, o.length - 1)] })))
        }
        if (Object.keys(over).length) to = to.map((l) => ({ ...l, st: restyle(styles, l.st, over) }))
        const mx = q.x ?? s.x, my = q.y ?? s.y, mw = q.w ?? s.w, v = got.view, dx = mx === undefined ? 0 : mx - r.x, dy = my === undefined ? 0 : my - r.y, det = v[0] * v[3] - v[1] * v[2], X = (dx * v[3] - dy * v[2]) / det, Y = (dy * v[0] - dx * v[1]) / det
        const shift = dx || dy || mw ? { x: X * b.ux + Y * b.uy, y: -X * b.uy + Y * b.ux, w: mw ? mw - (b.right - b.left) : 0 } : null
        await rewrite(l.id, { ...got.words, styles }, [{ block: b, now: to, shift }])
        return { wrote: textOf(to), words: tellWords(await readPage(now())) }
      }
      if (q.do === 'pick') {
        if (q.x !== undefined && q.w) { const m = canvas(l.w, l.h); ctxOf(m).fillRect(q.x, q.y ?? 0, q.w, q.h ?? 1); area = { leaf: l.id, mask: m, box: { x: q.x, y: q.y ?? 0, w: q.w, h: q.h ?? 1 } }; marks(); return { picked: 'area' } }
        area = null; sel = q.all ? l.things.map((t) => t.id) : l.things.filter((t) => t.id === q.id || (q.text && (t.text ?? t.name) === q.text)).map((t) => t.id); marks(); panel()
        return { picked: chosen().map(tell) }
      }
      if (!isPdf && q.set?.fix && !q.id) { const t = addFix(fixFrom(q.set.fix as Record<string, unknown>), !!q.set.clip); return { wrote: tell(t) } }
      if (!isPdf && q.set?.stroke) {
        // A brush stroke: {kind, points, size, hard, opacity, color, from}.
        const s = q.set.stroke as { kind?: Brush; points: number[][]; size?: number; hard?: number; opacity?: number; color?: string; from?: number[] }, t = l.things.find((x) => x.id === q.id) ?? target()
        if (!t?.src || !s.points?.length) throw new Error('A stroke needs points and a picture layer.')
        const src = pixels(t)!, k = src.width / t.w, at = (p: number[]) => inside(t, p[0], p[1]).map((v) => v * k), [x, y] = at(s.points[0]), from = s.from && at(s.from)
        if (s.kind === 'clone' && !from) throw new Error('A clone stroke needs from: the place to copy.')
        const { stroke } = begin(src, x, y, { brush: s.kind ?? 'brush', r: Math.max(s.kind === 'pencil' ? 0.5 : 1, ((s.size ?? brush.size) / 2) * k), hard: (s.hard ?? brush.hard) / 100, strength: (s.opacity ?? 100) / 100, color: s.color ?? pen.color, from: from && { dx: Math.round(from[0] - x), dy: Math.round(from[1] - y) }, keep: area?.leaf === l.id ? maskOn(t, src.width, src.height) : null })
        for (const p of s.points.slice(1)) { const [u, v] = at(p); stroke.to(u, v) }
        const n = stroke.end(); setThings((q) => ({ ...q, src: n, adj: undefined }), [t.id]); return { wrote: tell(t) }
      }
      if (q.field) { commit({ values: { ...state.values, [q.field]: q.value ?? '' } }); refill(); return { wrote: q.field } }
      if (q.id) {
        const ok = new Set(['x', 'y', 'w', 'h', 'rot', 'opacity', 'blend', 'hidden', 'color', 'fill', 'width', 'text', 'font', 'size', 'bold', 'italic', 'under', 'align', 'name', 'adj', 'clip', 'maskOff']), set = Object.fromEntries(Object.entries(q.set ?? {}).filter(([k]) => ok.has(k)))
        if (!l.things.some((t) => t.id === q.id)) throw new Error('Nothing here has that id.')
        const f = q.set?.fix as Record<string, unknown> | undefined
        setThings((t) => { const n = { ...t, ...set, ...(f && t.fix && { fix: fixFrom(f, t.fix) }) } as Thing; if (n.kind === 'text') n.h = tall(n); return n }, [q.id])
        return { wrote: tell(leafWith(q.id)!.things.find((t) => t.id === q.id)!) }
      }
      const t = thing('text', q.x ?? l.w * 0.1, q.y ?? l.h * 0.1, q.w ?? Math.max(40, l.w - (q.x ?? l.w * 0.1) - l.w * 0.05), 0, { text: q.text ?? '', font: pen.font, size: q.size ?? pen.size, color: q.color ?? tints.text, name: 'Text' })
      t.h = tall(t); sel = [t.id]; setLeaf(l.id, (p) => ({ ...p, things: [...p.things, t] }))
      return { wrote: tell(t) }
    },
    focus: () => el.focus({ preventScroll: true }),
    close() { closed = true; playing?.stop(); watch.disconnect(); peek.disconnect(); removeEventListener('keydown', keys); removeEventListener('copy', onCopy); removeEventListener('cut', onCopy); removeEventListener('paste', onPaste); removeEventListener('blur', away); grow.disconnect(); for (const s of sources) void s.doc.loadingTask.destroy() },
  }
  const kindAs = (e: string) => ({ jpeg: 'jpg', jpe: 'jpg', jfif: 'jpg', tiff: 'tif', pgm: 'ppm', pbm: 'ppm', pnm: 'ppm', pam: 'ppm', cur: 'ico', heif: 'heic' } as Record<string, string>)[e] ?? e
  function refillAll() { for (const l of state.leaves) { const v = views.get(l.id); if (v) for (const i of v.form.querySelectorAll<HTMLInputElement>('[data-f]')) if (state.values[i.dataset.f!] === undefined) { v.key = ''; void fresh(l); break } } refill() }
  let sought = '', texts: Promise<{ s: string; x: number; y: number; w: number; h: number }[][]> | null = null, textsFor: Leaf[] | null = null
  async function search(q: Find, step: number) {
    const key = JSON.stringify(q)
    if (!q.text) { hits = []; hitNow = -1; sought = ''; return marks() }
    await settling
    if (textsFor !== state.leaves) { textsFor = state.leaves; texts = Promise.all(state.leaves.map(async (l) => { if (!l.pdf) return []; const v = await viewOf(sources[l.pdf.doc], l, 1); return (await wordsOn(l)).map((i) => { const [x, y] = v.convertToViewportPoint(i.transform[4], i.transform[5]), hh = Math.hypot(i.transform[2], i.transform[3]); return { s: i.str, x, y: y - hh * 0.85, w: i.width, h: hh * 1.1 } }) })); sought = '' }
    if (key !== sought) {
      sought = key
      const re = patternOf(q)
      hits = (await texts!).flatMap((p, n) => p.flatMap((i) => [...i.s.matchAll(re)].map((m) => ({ p: n, x: i.x + (i.w * m.index) / i.s.length, y: i.y, w: (i.w * m[0].length) / i.s.length, h: i.h }))))
      hitNow = hits.length ? Math.max(0, hits.findIndex((x) => x.p >= page)) : -1
    } else if (hits.length) hitNow = (hitNow + step + hits.length) % hits.length
    const x = hits[hitNow]
    if (x) { const v = views.get(state.leaves[x.p].id)!.el; page = x.p; el.scrollTop = v.offsetTop + x.y * zoom - el.clientHeight / 3 }
    marks(); frame.touch()
    const n = document.querySelector<HTMLElement>('.find span'); if (n) n.textContent = hits.length ? `${hitNow + 1} of ${hits.length}` : 'Not found'
  }
  const patternOf = (q: Find) => new RegExp((q.word ? '\\b' : '') + q.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (q.word ? '\\b' : ''), q.exact ? 'g' : 'gi')
  const tellWords = (got: { words: Words; view: number[] }) => got.words.blocks.map((b, i) => { const r = rectOf(b, got.view), s = lookOf(got.words.styles[b.lines[0].glyphs[0].st]); return { id: 'w' + (i + 1), text: textOf(lettersOf(b)), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h), ...s } })
  /** Replaces words of the pages, one or all, as one step. */
  async function replaceWords(q: Find, by: string, every: boolean): Promise<number> {
    if (!q.text) return 0
    if (typing || wording) finish()
    await settling
    const hit = every ? null : hits[hitNow], edits = new Map<number, NonNullable<Leaf['pdf']>['edits']>()
    if (!every && !hit) return 0
    let k = 0
    for (const [n, l] of state.leaves.entries()) {
      if (!l.pdf || (hit && hit.p !== n)) continue
      if (every && !patternOf(q).test((await wordsOn(l)).map((i) => i.str + (i.hasEOL ? ' ' : '')).join(''))) continue
      const { words: w, view: v } = await readPage(l), found: { b: Block; was: Letter[]; from: number; to: number; far: number }[] = []
      for (const b of w.blocks) {
        const was = lettersOf(b), starts: number[] = []
        for (const [i, x] of was.entries()) for (let j = 0; j < x.c.length; j++) starts.push(i)
        for (const m of textOf(was).matchAll(patternOf(q))) { const a = starts[m.index], g = was[a].old ?? was[a + 1]?.old, x = g ? g.x * v[0] + g.y * v[2] + v[4] : 0, y = g ? g.x * v[1] + g.y * v[3] + v[5] : 0; found.push({ b, was, from: a, to: starts[m.index + m[0].length - 1] + 1, far: hit ? Math.hypot(x - hit.x, y - hit.y - hit.h * 0.77) : 0 }) }
      }
      const mine = hit ? found.sort((a, b) => a.far - b.far).slice(0, 1) : found, pieces: Piece[] = []
      for (const b of new Set(mine.map((f) => f.b))) {
        const list = mine.filter((f) => f.b === b), was = list[0].was, to: Letter[] = []
        let at = 0
        for (const f of list) { to.push(...was.slice(at, f.from), ...by.split('').map((c) => ({ c, st: was[f.from].st, old: null }))); at = f.to }
        const p = await change(b, w.styles, [...to, ...was.slice(at)], null, wordPicture)
        if (p) pieces.push(p)
      }
      k += mine.length
      if (pieces.length) edits.set(l.id, [...(l.pdf.edits ?? []), patchOf(pieces, w.styles)])
    }
    if (edits.size) commit({ leaves: state.leaves.map((l) => (edits.has(l.id) ? { ...l, pdf: { ...l.pdf!, edits: edits.get(l.id) } } : l)) })
    return k
  }
  function more(): More[] {
    const at = (name: string, group: string, go: () => unknown, keys?: string): More => ({ name, group, keys, run: () => { void go(); frame.touch() } }), t = target(), one = chosen()[0]
    const view = [at('Fit to window', 'View', () => fit(true)), at('Real size', 'View', () => zoomTo(1)), at('Zoom in', 'View', () => zoomTo(zoom * 1.25)), at('Zoom out', 'View', () => zoomTo(zoom / 1.25))]
    const things = one ? [at('Duplicate', 'Edit', () => { clip = chosen(); paste() }), at('Bring to front', 'Edit', () => order(true, true)), at('Send to back', 'Edit', () => order(false, true)), at('Center on the page', 'Edit', () => setThings((q) => ({ ...q, x: (now().w - q.w) / 2, y: (now().h - q.h) / 2 })))] : []
    if (isPdf) return [...view, ...things,
      at('Change the words of the page', 'Edit', () => { surface.run('text', '1'); frame.say('Click the words you want to change. A double click does the same at any time.') }),
      at('Highlight the selected words', 'Marks', () => { if (!markWords('#ffd400', 'mark')) frame.say('Select words on the page first.') }), at('Underline the selected words', 'Marks', () => { if (!markWords('#c8324a', 'under')) frame.say('Select words on the page first.') }), at('Strike through the selected words', 'Marks', () => { if (!markWords('#c8324a', 'strike')) frame.say('Select words on the page first.') }),
      at('Sign: draw a signature', 'Marks', () => surface.run('pen')),
      at('Black out for good under the covers on this page', 'Pages', async () => { const l = now(); if (!l.things.some((q) => q.kind === 'cover')) return frame.say('First draw a Cover (under Shapes) over what has to go.'); if (await frame.ask('Black out for good? When you save, this page becomes a picture, so nothing under the covers can be read or copied. Words on the page can then no longer be selected.', [], 'Black out')) commit({ burnt: new Set([...state.burnt, l.id]) }) }),
      at('Add pages from a file', 'Pages', insertFile), at('Add an empty page', 'Pages', () => { const l = now(); commit({ leaves: [...state.leaves.slice(0, page + 1), { id: newId(), w: l.w, h: l.h, things: [] }, ...state.leaves.slice(page + 1)] }); goTo(page + 1) }),
      at('Copy this page', 'Pages', () => { const l = now(); commit({ leaves: [...state.leaves.slice(0, page + 1), { ...l, id: newId(), things: l.things.filter((q) => q.kind !== 'kept').map((q) => ({ ...q, id: newId() })) }, ...state.leaves.slice(page + 1)] }) }),
      at('Delete this page', 'Pages', dropPage), at('Turn all pages right', 'Pages', () => turn(1, state.leaves)), at('Move this page up', 'Pages', () => { if (page) { const a = [...state.leaves], [x] = a.splice(page, 1); a.splice(--page, 0, x); commit({ leaves: a }) } }), at('Move this page down', 'Pages', () => { if (page < state.leaves.length - 1) { const a = [...state.leaves], [x] = a.splice(page, 1); a.splice(++page, 0, x); commit({ leaves: a }) } }),
      at('Save some pages as their own PDF', 'Pages', async () => { const v = await frame.ask('Which pages?', [{ id: 'p', label: 'For example 1-3, 7', value: String(page + 1) }], 'Save'); if (!v) return; const set = pagesIn(v.p, state.leaves.length); if (!set.length) return frame.say('No such pages.'); frame.give(name.replace(/\.pdf$/i, '') + ` pages ${v.p.replace(/\s/g, '')}.pdf`, await savePdf(sources, { ...state, leaves: set.map((i) => state.leaves[i]) }, sourceFor)) }),
      at('Set a password', 'File', async () => { const v = await frame.ask('Password for this PDF', [{ id: 'p', label: 'Password', kind: 'password' }], 'Set'); if (v?.p) commit({ password: v.p }) }),
      ...(sources[0].password || state.password ? [at('Remove the password', 'File', () => commit({ password: '' }))] : []),
    ]
    return [...view, ...things,
      at('Picture size', 'Picture', resize), at('Canvas size', 'Picture', canvasSize),
      ...(area ? [at('Crop to the area', 'Area', () => { crop = { ...area!.box }; doCrop() }), at('Copy the area to a new layer', 'Area', () => copyArea(false), (mac ? '⌘' : 'Ctrl+') + 'J'), at('Cut the area to a new layer', 'Area', () => copyArea(true)), at('Everything but the area', 'Area', () => { const a = area!, m = canvas(a.mask.width, a.mask.height), g = ctxOf(m); g.fillRect(0, 0, m.width, m.height); g.globalCompositeOperation = 'destination-out'; g.drawImage(a.mask, 0, 0); area = { ...a, mask: m, box: { x: 0, y: 0, w: m.width, h: m.height } }; marks() }), at('Forget the area', 'Area', () => { area = null; marks() }), at('Fill the area from its surroundings', 'Area', fillAround), at('Soften the edge of the area', 'Area', () => areaBy('feather')), at('Make the area larger', 'Area', () => areaBy('grow')), at('Make the area smaller', 'Area', () => areaBy('shrink'))] : []),
      ...(t ? [at('Black and white', 'Colors', () => setThings((q) => ({ ...q, adj: { ...q.adj, gray: 100 } }), [t.id])), at('Invert colors', 'Colors', () => setThings((q) => ({ ...q, adj: { ...q.adj, invert: q.adj?.invert ? 0 : 100 } }), [t.id])), at('Auto contrast', 'Colors', () => setThings((q) => ({ ...q, src: stretch(pixels(q)!), adj: undefined }), [t.id])), at('Undo color changes of this layer', 'Colors', () => setThings((q) => ({ ...q, adj: undefined }), [t.id])), at('Make one color see-through', 'Colors', () => { areaKind = 'same'; surface.run('area', 'same'); frame.say('Click the color, then press Delete.') })] : []),
      ...FIXES.map(([k, n, f]) => at('Adjustment layer: ' + n, 'Colors', () => addFix(f()), k === 'levels' ? (mac ? '⌘' : 'Ctrl+') + 'L' : k === 'curves' ? (mac ? '⌘' : 'Ctrl+') + 'M' : undefined)),
      at('Auto levels', 'Colors', () => { const c = flat(now(), Math.min(1, 400 / Math.max(now().w, now().h)), null); addFix(autoLevels(histogram(ctxOf(c).getImageData(0, 0, c.width, c.height).data), false)) }), at('Auto color', 'Colors', () => { const c = flat(now(), Math.min(1, 400 / Math.max(now().w, now().h)), null); addFix(autoLevels(histogram(ctxOf(c).getImageData(0, 0, c.width, c.height).data), true)) }),
      ...FILTERS.map((f) => at(f[1], 'Filters', () => filter(f))),
      ...(one && one.kind !== 'kept' ? [
        ...(area ? [at('Mask: show only the area', 'Masks', () => addMask('area'))] : []), at('Mask: show everything', 'Masks', () => addMask('all')), at('Mask: hide everything', 'Masks', () => addMask('none')),
        ...(one.mask ? [at('Mask: turn around', 'Masks', () => setThings((q) => ({ ...q, mask: invertMask(q.mask!) }), [one.id])), at('Mask: remove', 'Masks', () => { onMask = false; setThings((q) => ({ ...q, mask: undefined, maskOff: undefined }), [one.id]) }), ...(one.kind === 'image' ? [at('Mask: make final', 'Masks', () => { onMask = false; setThings((q) => { const c = copyOf(pixels(q)!), g = ctxOf(c); g.globalCompositeOperation = 'destination-in'; g.drawImage(q.mask!, 0, 0, c.width, c.height); return { ...q, src: c, adj: undefined, mask: undefined } }, [one.id]) })] : [])] : []),
        at(one.clip ? 'Free from the layer below' : 'Clip to the layer below', 'Masks', () => setThings((q) => ({ ...q, clip: !q.clip }), [one.id])),
        ...(one.kind !== 'fix' ? [at('Shadow', 'Layer style', () => dressUp('shadow')), at('Outline', 'Layer style', () => dressUp('outline')), at('Glow', 'Layer style', () => dressUp('glow')), at('Color over the layer', 'Layer style', () => dressUp('cover')), ...(one.style ? [at('Remove the layer style', 'Layer style', () => setThings((q) => ({ ...q, style: undefined }), [one.id]))] : [])] : []),
        at('Merge with the layer below', 'Layers', mergeDown, (mac ? '⌘' : 'Ctrl+') + 'E'),
      ] : []),
      ...(sized() ? [at('Draw the usual sizes from this one (256, 128, 64, 48, 32, 24, 16)', 'Sizes', () => addSizes([256, 128, 64, 48, 32, 24, 16].filter((n) => n !== Math.round(now().w)))), at('Draw all other sizes from this one', 'Sizes', () => addSizes([...new Set(state.leaves.map((l) => Math.round(l.w)))].filter((n) => n !== Math.round(now().w)))), at('Add a size', 'Sizes', addPage), at('Delete this size', 'Sizes', dropPage)]
        : film() ? [at('Play or stop', 'Frames', () => play(!playing), 'Space'), at('Time and repeats', 'Frames', setWait), at('Copy this frame', 'Frames', copyPage), at('Add frames from a file', 'Frames', addFrames), at('Delete this frame', 'Frames', dropPage), at('Put the chosen layer on all frames', 'Frames', onAll), at('Delete every second frame', 'Frames', () => commit({ leaves: state.leaves.flatMap((l, i) => (i % 2 ? [] : [{ ...l, wait: (l.wait ?? 100) + (state.leaves[i + 1]?.wait ?? 0) }])) })), at('Play backwards', 'Frames', () => { commit({ leaves: [...state.leaves].reverse() }); goTo(0) }), at('Play forwards, then backwards', 'Frames', () => commit({ leaves: [...state.leaves, ...state.leaves.slice(1, -1).reverse().map((l) => ({ ...l, id: newId() }))] }))]
        : photo?.kind === 'tif' ? [at('Add a page from a file', 'Pages', addPage), at('Copy this page', 'Pages', copyPage), at('Delete this page', 'Pages', dropPage)] : []),
      at('Merge all layers', 'Layers', () => { const l = now(), c = flat(l, 1, null), n = thing('image', 0, 0, l.w, l.h, { src: c, name: 'Picture' }); sel = [n.id]; setLeaf(l.id, (q) => ({ ...q, things: [n] })) }),
      at('New empty layer', 'Layers', () => { const l = now(), n = thing('image', 0, 0, l.w, l.h, { src: canvas(l.w, l.h), name: 'Layer' }); sel = [n.id]; setLeaf(l.id, (q) => ({ ...q, things: [...q.things, n] })) }),
    ]
  }
  function stretch(c: Pixels): Pixels {
    const n = copyOf(c), g = ctxOf(n), d = g.getImageData(0, 0, n.width, n.height), p = d.data, H = new Uint32Array(256)
    let all = 0
    for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 8) { H[(p[i] * 77 + p[i + 1] * 150 + p[i + 2] * 29) >> 8]++; all++ }
    let lo = 0, hi = 255, k = 0
    while (lo < 255 && (k += H[lo]) < all * 0.005) lo++
    for (k = 0; hi > 0 && (k += H[hi]) < all * 0.005; ) hi--
    if (hi - lo < 8) return c
    for (let i = 0; i < p.length; i += 4) for (let a = 0; a < 3; a++) p[i + a] = ((p[i + a] - lo) * 255) / (hi - lo)
    g.putImageData(d, 0, 0); return n
  }
  const grow = new ResizeObserver(() => { if (first && el.clientWidth) { first = false; fit(); el.scrollTop = 0 } })
  let first = true
  grow.observe(el)
  requestAnimationFrame(show)
  return surface
}
function pagesIn(s: string, n: number): number[] { const out: number[] = []; for (const p of s.split(/[,;\s]+/)) { const m = /^(\d+)(?:-(\d+))?$/.exec(p); if (!m) continue; const a = +m[1], b = +(m[2] ?? m[1]); for (let i = a; i <= Math.min(b, n); i++) if (i > 0) out.push(i - 1) } return out }
