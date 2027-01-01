/** Picture files in and out. What the browser cannot write itself (BMP, ICO, GIF, Photoshop) is written here. */
import { readPsd, writePsd, type Layer, type Psd } from 'ag-psd'
import { PDFDocument } from '@cantoo/pdf-lib'
import { around, canvas, copyOf, ctxOf, draw, flat, soft, thing, type Group, type Leaf, type Pixels, type Thing } from './draw'
import { extOf, type Bytes } from './kit'
import { BLEND, drawn, groupMask, groupsOf, paint, pathOf, type Paint } from './layers'
import { openDds } from './dds'
import { gif, openGif } from './gif'
import { avif, jxl, openAvif, openHeic, openJxl, openRaw } from './later'
import { openExr, openHdr } from './light'
import { moving, newPng, openPng } from './png'
import { movingWebp, openWebp, stillWebp } from './webp'
import { openIcon, openNet, openQoi, openTga, icons, qoi, tga, type IconPart } from './rasters'
import type { Scan, Sheet } from './scan'
import { newTiff, openTiff } from './tiff'
import { hexOf, nameOf } from './tone'

const BACK = Object.fromEntries(Object.entries(BLEND).filter(([k]) => k !== 'pass through').map(([k, v]) => [v, k]))
export const BLENDS = Object.keys(BACK)

export interface Photo {
  leaves: Leaf[]; kind: string; psd?: Psd
  /** A file of a kind this page reads and writes itself. Its pages are only unpacked once they are looked at. */
  scan?: Scan
}
interface From { layer: Layer; was: Thing }
/** What our copy of the library adds (see build.mjs): the packed pixels as the file had them. */
type Kept = Layer & { asRead?: Layer['rawData']; hollow?: boolean; blendKey?: string }

export async function openPhoto(name: string, bytes: Bytes): Promise<Photo> {
  if (bytes[0] === 0x38 && bytes[1] === 0x42) return openPsd(bytes)
  const e = extOf(name), kind = /^(cr2|nef|x3f)$/.test(e) && !/^(jpg|png)$/.test(kindOf(bytes)) ? e : (e === 'tga' && !/png|jpg|gif|tif/.test(kindOf(bytes)) ? 'tga' : kindOf(bytes)) || e, scan = await scanOf(kind, bytes)
  if (scan) {
    const leaves = scan.list.map((p, i): Leaf => ({ id: i + 1, w: p.w, h: p.h, back: scan.solid ? undefined : 'see', things: [], of: i, wait: p.wait })), photo = { kind: scan.kind, leaves, scan }
    await unfold(photo, leaves[0]); return photo
  }
  let bmp: ImageBitmap
  try { bmp = await createImageBitmap(new Blob([bytes])) } catch { throw new Error('This picture is damaged, or of a kind this computer cannot read.') }
  if (bmp.width * bmp.height > 150e6) throw new Error('This picture is larger than Vein can edit. The limit is 150 megapixels.')
  const c = canvas(bmp.width, bmp.height)
  ctxOf(c).drawImage(bmp, 0, 0); bmp.close()
  return { kind, leaves: [{ id: 1, w: c.width, h: c.height, back: 'see', things: [thing('image', 0, 0, c.width, c.height, { src: c, name: 'Picture' })] }] }
}
const see = async (b: Uint8Array) => {
  let bmp: ImageBitmap
  try { bmp = await createImageBitmap(new Blob([b as Bytes]), { imageOrientation: 'none' } as ImageBitmapOptions) } catch { throw new Error('This picture is damaged, or of a kind this computer cannot read.') }
  const c = canvas(bmp.width, bmp.height), g = ctxOf(c, true), { width: w, height: h } = bmp
  g.drawImage(bmp, 0, 0); bmp.close()
  const d = g.getImageData(0, 0, w, h).data
  for (let i = 3; i < d.length; i += 4) if (d[i] && d[i] < 255) return { w, h, c: (await bare(b, w, h)) ?? d }
  return { w, h, c: d }
}
/** Partly see-through colors as the file has them. A canvas rounds them; the graphics card hands them back as they came. */
async function bare(b: Uint8Array, w: number, h: number): Promise<Uint8ClampedArray | null> {
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    if (!gl || Math.max(w, h) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) return null
    const bmp = await createImageBitmap(new Blob([b as Bytes]), { imageOrientation: 'none', premultiplyAlpha: 'none' } as ImageBitmapOptions), o = new Uint8Array(w * h * 4)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp); bmp.close()
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer()); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, o); const fine = !gl.getError(); gl.getExtension('WEBGL_lose_context')?.loseContext()
    return fine ? new Uint8ClampedArray(o.buffer) : null
  } catch { return null }
}
const pixelsOf = (c: Uint8ClampedArray, w: number, h: number): Pixels => { const n = canvas(w, h); ctxOf(n).putImageData(new ImageData(c as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0); return n }
/** What went wrong in words of Vein. A damaged file trips readers in ways that say nothing to a person. */
const plainly = (e: unknown) => (e instanceof Error && e.name === 'Error' && /^[A-Z].*\.$/.test(e.message) ? e : new Error('This picture is damaged and did not open.'))
async function scanOf(kind: string, b: Bytes): Promise<Scan | null> {
  try { const s = await scanned(kind, b); return s && { ...s, open: async (i) => { try { return await s.open(i) } catch (e) { throw plainly(e) } } } } catch (e) { throw plainly(e) }
}
function scanned(kind: string, b: Bytes): Scan | null | Promise<Scan> {
  switch (kind) {
    case 'tif': case 'tiff': return openTiff(b, see)
    case 'tga': return openTga(b)
    case 'qoi': return openQoi(b)
    case 'png': return openPng(b)
    case 'gif': return openGif(b)
    case 'webp': return openWebp(b, see, (c, w, h) => blob(pixelsOf(c, w, h), 'image/webp', 0.95).catch(() => null))
    case 'ppm': case 'pgm': case 'pbm': case 'pnm': case 'pam': return openNet(b)
    case 'hdr': return openHdr(b)
    case 'exr': return openExr(b)
    case 'dds': return openDds(b)
    case 'avif': return openAvif(b, see)
    case 'jxl': return openJxl(b, see)
    case 'heic': case 'heif': return openHeic(b, see)
    case 'cr2': case 'nef': case 'x3f': return openRaw(kind, b, see)
    case 'ico': case 'cur': return openIcon(b, see, newPng)
  }
  return null
}
/** The pages that lie unpacked though nobody changed them. Only the last few stay. */
const open = new WeakMap<Photo, Leaf[]>()
export const folded = (p: Photo, l: Leaf) => !!p.scan && l.of !== undefined && !l.things.length && l.things === p.leaves[l.of].things
/** Unpacks a page before it is shown. All states of the undo history have the same list, so they all have it then. */
/** `hold`: none of the others is folded for it. */
export async function unfold(p: Photo, l: Leaf, hold = false): Promise<boolean> {
  if (!folded(p, l)) return false
  const at = p.leaves[l.of!], c = pixelsOf(await p.scan!.open(l.of!), at.w, at.h)
  if (at.things.length) return false
  at.things.push(thing('image', 0, 0, at.w, at.h, { src: c, name: 'Picture' }))
  const list = [...(open.get(p) ?? []).filter((x) => x !== at), at]
  let many = list.reduce((n, x) => n + x.w * x.h, 0)
  while (!hold && list.length > 2 && many > 120e6) { const x = list.shift()!; many -= x.w * x.h; x.things.length = 0 }
  open.set(p, list)
  return true
}
/** The pages as they go back into a file, with word of what stayed the same in each. */
async function sheets(leaves: Leaf[], p?: Photo, paper = '', all = false): Promise<Sheet[]> {
  const out: Sheet[] = []
  for (const q of leaves) {
    const was = p?.scan && q.of !== undefined ? p.leaves[q.of] : undefined, l = { ...q }, same = !!was && q.things === was.things && l.w === was.w && l.h === was.h && !l.move
    let old: Leaf | undefined
    // What is needed for writing is held on to here, whatever else is folded meanwhile.
    if (!same || !p?.scan || all) { if (p) await unfold(p, q); l.things = [...q.things]; if (was) { await unfold(p!, was); old = { ...was, things: [...was.things] } } }
    const w = Math.round(l.w), h = Math.round(l.h), m = l.move ?? [1, 0, 0, 1, 0, 0], det = m[0] * m[3] - m[1] * m[2], flatOf = (q: Leaf) => { const c = flat(q, 1, null, q.things, paper); return ctxOf(c).getImageData(0, 0, c.width, c.height).data }
    let mine: Uint8ClampedArray | undefined, at: Int32Array | null | undefined, kept: Uint8Array | null | undefined
    const s: Sheet = { from: l.of, same, w, h, wait: l.wait, rgba: () => (mine ??= flatOf(l)),
      spot() {
        if (at !== undefined) return at
        // Cropped, turned or mirrored by whole pixels, every pixel still has one it was. Sized anew, it has not.
        if (!was || Math.abs(Math.abs(det) - 1) > 1e-6 || m.some((x) => Math.abs(x - Math.round(x)) > 1e-6)) return (at = null)
        at = new Int32Array(w * h)
        for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const X = x + 0.5 - m[4], Y = y + 0.5 - m[5], u = Math.floor((m[3] * X - m[2] * Y) / det), v = Math.floor((m[0] * Y - m[1] * X) / det); at[i] = u >= 0 && v >= 0 && u < was.w && v < was.h ? v * was.w + u : -1 }
        return at
      },
      kept() {
        if (kept !== undefined) return kept
        const t = s.spot()
        if (!t) return (kept = null)
        const a = new Uint32Array(s.rgba().buffer), b = new Uint32Array(flatOf(old!).buffer)
        kept = new Uint8Array(a.length)
        for (let i = 0; i < a.length; i++) if (t[i] >= 0 && a[i] === b[t[i]]) kept[i] = 1
        return kept
      } }
    out.push(s)
  }
  return out
}
function kindOf(b: Uint8Array): string {
  const s = String.fromCharCode(...b.subarray(0, 12))
  return s.startsWith('\x89PNG') ? 'png' : s.startsWith('\xff\xd8\xff') ? 'jpg' : s.startsWith('GIF8') ? 'gif' : s.startsWith('RIFF') && s.endsWith('WEBP') ? 'webp' : s.startsWith('BM') ? 'bmp' : /^\0\0[\x01\x02]\0[^\0]/.test(s) ? 'ico' : /^(II[*+]\0|MM\0[*+])/.test(s) ? 'tif' : s.startsWith('qoif') ? 'qoi' : /^P[1-7]\s/.test(s) ? 'ppm' : s.startsWith('#?') ? 'hdr' : s.startsWith('v/1\x01') ? 'exr' : s.startsWith('DDS ') ? 'dds' : /^....ftypavi[fs]/s.test(s) ? 'avif' : /^....ftyp(hei[cxms]|hev[cx])/s.test(s) ? 'heic' : /^(\xff\x0a|\0\0\0\x0cJXL )/.test(s) ? 'jxl' : ''
}

function openPsd(bytes: Bytes): Photo {
  let psd: Psd
  try { psd = readPsd(bytes, { skipThumbnail: true, useRawThumbnail: false }) } catch (e) { throw new Error('This Photoshop file did not open: ' + (e instanceof Error ? e.message : e)) }
  const things: Thing[] = [], W = psd.width, H = psd.height
  const walk = (list: Layer[], within: Group[], hidden: boolean) => {
    for (const l of list) {
      const off = hidden || !!l.hidden, look = { name: l.name ?? '', opacity: l.opacity ?? 1, solid: l.fillOpacity, blend: BLEND[l.blendMode ?? 'normal'] ?? 'source-over', clip: !!l.clipping, style: l.effects }
      const add = (t: Thing) => { t.from = { layer: l, was: t } as From; things.push(t) }
      // A group with nothing in it stays a group.
      if (l.children && !l.children.length) { add(thing('kept', 0, 0, 0, 0, { ...look, name: l.name ?? 'Group', hidden: off, within })); continue }
      if (l.children) {
        const r = l.artboard?.rect, k = l.artboard?.backgroundType
        walk(l.children, [...within, { ...look, key: l, through: l.blendMode === 'pass through', mask: maskOf(l, 0, 0, W, H, W, H, true), rest: beyond(l), board: r && { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top, color: k === 1 ? '#ffffff' : k === 2 ? '#000000' : k === 3 ? '' : hexOf(l.artboard!.color) } }], off)
        continue
      }
      const own = l.canvas as Pixels | undefined, made = own?.width && own.height && !fuzzy(l) ? null : filling(l, psd), c = made?.c ?? own, x = made ? made.x : l.left ?? 0, y = made ? made.y : l.top ?? 0
      const more = { ...look, hidden: off, within, apart: l.blendClippendElements === false, inner: l.blendInteriorElements, whole: l.transparencyShapesLayer === false || undefined, maskOff: !!userMask(l)?.disabled && !cutOut(l) }
      add(l.adjustment ? thing('fix', 0, 0, W, H, { ...more, style: undefined, name: l.name || nameOf(l.adjustment), fix: l.adjustment, ink: psd.colorMode, mask: maskOf(l, 0, 0, W, H, W, H) })
        : c && c.width > 0 && c.height > 0 ? thing('image', x, y, c.width, c.height, { ...more, src: c, mask: maskOf(l, x, y, c.width, c.height, W, H), solidForm: l.effects && l.vectorFill && 'opacityStops' in l.vectorFill && l.vectorFill.opacityStops.some((s) => s.opacity < 1) && l.vectorMask?.paths.length ? part(drawn(l.vectorMask, W, H), x, y, c.width, c.height) : undefined })
        : thing('kept', 0, 0, 0, 0, { ...look, name: l.name ?? 'Layer', hidden: off, within }))
    }
  }
  if (psd.children?.length) walk(psd.children, [], false)
  else if (psd.canvas) things.push(thing('image', 0, 0, W, H, { src: psd.canvas as Pixels, name: 'Background' }))
  // Photoshop saves the finished picture next to the layers, unless it was told not to.
  const seen = psd.canvas && psd.children?.length && psd.imageResources?.versionInfo?.hasRealMergedData !== false ? { of: things, c: psd.canvas as Pixels } : undefined
  return { kind: bytes[5] === 2 ? 'psb' : 'psd', psd, leaves: [{ id: 1, w: W, h: H, back: 'see', things, seen, file: { patterns: psd.patterns, light: psd.imageResources?.globalAngle } }] }
}
/** The painted mask, where a vector mask took its place in the file. */
const userMask = (l: Layer): Layer['mask'] => (l.mask?.fromVectorData ? l.realMask : l.mask)
/** Has a vector mask that is not already in its pixels. */
const cutOut = (l: Layer) => !!l.vectorMask && !l.vectorMask.disable && (!!l.vectorMask.paths.length || !l.vectorMask.fillStartsWithAllPixels) && (!l.vectorFill || fuzzy(l))
/** A shape whose edge is softened or half let through is drawn anew: its pixels in the file have the hard edge. */
const fuzzy = (l: Layer) => !!l.vectorFill && ((l.mask?.vectorMaskDensity ?? 1) < 1 || !!l.mask?.vectorMaskFeather || !!l.mask?.userMaskFeather)
const beyond = (l: Layer) => { const m = userMask(l); return !cutOut(l) && (!m || m.disabled || m.defaultColor !== 0 || (m.userMaskDensity ?? 1) < 1) }
const part = (c: Pixels, x: number, y: number, w: number, h: number) => { const o = canvas(w, h); ctxOf(o).drawImage(c, -x, -y); return o }
/** Where a layer shows, as solid and see-through parts over a box. */
function maskOf(l: Layer, x: number, y: number, w: number, h: number, W: number, H: number, now = false): Pixels | undefined {
  const m = userMask(l), vector = cutOut(l), use = m && (!m.disabled || (!vector && !now)) && (m.canvas?.width || m.defaultColor === 0)
  if (!use && !vector) return
  const far = Math.ceil(Math.max(l.mask?.userMaskFeather ?? 0, l.mask?.vectorMaskFeather ?? 0) * 3), solid = (from: Pixels, dense = 1, feather = 0) => {
    const g = ctxOf(from), d = g.getImageData(0, 0, from.width, from.height), p = d.data
    if (feather) { for (let i = 0; i < p.length; i += 4) { p[i] = p[i + 1] = p[i + 2] = p[i + 3]; p[i + 3] = 255 } soft(p, from.width, from.height, Math.max(1, Math.round(feather))); for (let i = 0; i < p.length; i += 4) p[i + 3] = p[i] }
    for (let i = 0; i < p.length; i += 4) { p[i + 3] = 255 - dense * (255 - p[i + 3]); p[i] = p[i + 1] = p[i + 2] = 0 }
    g.putImageData(d, 0, 0)
    return from
  }
  // The softening stops at the edges of the page.
  const x0 = Math.max(Math.min(0, x), x - far), y0 = Math.max(Math.min(0, y), y - far), k = canvas(Math.min(Math.max(W, x + w), x + w + far) - x0, Math.min(Math.max(H, y + h), y + h + far) - y0), kg = ctxOf(k)
  kg.translate(-x0, -y0)
  if (use) {
    // Gray in the file; white is what shows.
    const c = m.canvas as Pixels | undefined
    if (m.defaultColor !== 0) kg.fillRect(x0, y0, k.width, k.height)
    if (c?.width) { const s = copyOf(c), d = ctxOf(s).getImageData(0, 0, s.width, s.height); for (let i = 0; i < d.data.length; i += 4) { d.data[i + 3] = d.data[i]; d.data[i] = d.data[i + 1] = d.data[i + 2] = 0 } ctxOf(s).putImageData(d, 0, 0); kg.clearRect(m.left ?? 0, m.top ?? 0, s.width, s.height); kg.drawImage(s, m.left ?? 0, m.top ?? 0) }
    solid(k, l.mask?.userMaskDensity, l.mask?.userMaskFeather)
  }
  if (vector) {
    const v = canvas(k.width, k.height), vg = ctxOf(v), full = drawn(l.vectorMask!, Math.max(W, x + w), Math.max(H, y + h))
    vg.drawImage(full, -x0, -y0); solid(v, l.mask?.vectorMaskDensity, l.mask?.vectorMaskFeather)
    if (use) { kg.setTransform(1, 0, 0, 1, 0, 0); kg.globalCompositeOperation = 'destination-in' } else kg.setTransform(1, 0, 0, 1, 0, 0)
    kg.drawImage(v, 0, 0)
  }
  return k.width === w && k.height === h ? k : part(k, x - x0, y - y0, w, h)
}
/** A layer of one color, gradient or pattern that the file holds no pixels for. */
function filling(l: Layer, psd: Psd): { c: Pixels; x: number; y: number } | null {
  if (!l.vectorFill) return null
  const W = psd.width, H = psd.height, c = canvas(W, H), g = ctxOf(c), s = l.vectorStroke, v = l.vectorMask, paths = v?.paths.filter((p) => p.knots.length) ?? []
  const box = { x: 0, y: 0, w: W, h: H }, lit = <T,>(p: T): T => (psd.bitsPerChannel === 32 ? (JSON.parse(JSON.stringify(p), (_, v) => (v && typeof v === 'object' && 'r' in v ? { r: 255 * (v.r / 255) ** (1 / 2.2), g: 255 * (v.g / 255) ** (1 / 2.2), b: 255 * (v.b / 255) ** (1 / 2.2) } : v)) as T) : p)
  if (paths.length) { const xs = paths.flatMap((p) => p.knots.map((k) => k.points[2])), ys = paths.flatMap((p) => p.knots.map((k) => k.points[3])); box.x = Math.min(...xs); box.y = Math.min(...ys); box.w = Math.max(...xs) - box.x || 1; box.h = Math.max(...ys) - box.y || 1 }
  if (s?.fillEnabled !== false) paint(g, lit(l.vectorFill) as Paint, box, psd.patterns, { x: 0, y: 0, w: W, h: H })
  if (v && !v.disable && paths.length && !fuzzy(l)) { g.globalCompositeOperation = 'destination-in'; g.drawImage(drawn(v, W, H), 0, 0); g.globalCompositeOperation = 'source-over' }
  if (s?.strokeEnabled && s.content && paths.length) {
    const e = canvas(W, H), eg = ctxOf(e), place = s.lineAlignment ?? 'center', path = pathOf(paths), k = s.lineWidth?.value ?? 1
    eg.lineWidth = place === 'center' ? k : k * 2; eg.lineCap = s.lineCapType ?? 'butt'; eg.lineJoin = s.lineJoinType ?? 'miter'; eg.setLineDash((s.lineDashSet ?? []).map((d) => d.value * k)); eg.stroke(path)
    if (place !== 'outside') eg.globalCompositeOperation = 'destination-in'; else eg.globalCompositeOperation = 'destination-out'
    if (place !== 'center') eg.drawImage(drawn(v!, W, H), 0, 0)
    eg.globalCompositeOperation = 'source-in'; const f = canvas(W, H); paint(ctxOf(f), lit(s.content) as Paint, box, psd.patterns, { x: 0, y: 0, w: W, h: H }); eg.drawImage(f, 0, 0)
    g.globalAlpha = s.opacity ?? 1; g.drawImage(e, 0, 0)
  }
  return { c, x: 0, y: 0 }
}
/** The mask of a thing the way Photoshop holds it: gray, white where the thing shows. */
function grayMask(t: Thing): Layer['mask'] {
  if (!t.mask) return undefined
  const a = around(t), x = Math.floor(a.x), y = Math.floor(a.y), c = canvas(Math.ceil(a.x + a.w) - x, Math.ceil(a.y + a.h) - y), g = ctxOf(c), w = copyOf(t.mask), wg = ctxOf(w)
  wg.globalCompositeOperation = 'source-in'; wg.fillStyle = '#fff'; wg.fillRect(0, 0, w.width, w.height)
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.translate(-x, -y)
  draw(g, { ...t, kind: 'image', src: w, adj: undefined, opacity: 1, blend: 'source-over', hidden: false })
  return { left: x, top: y, right: x + c.width, bottom: y + c.height, defaultColor: t.kind === 'fix' ? 255 : 0, disabled: !!t.maskOff, canvas: c }
}
const oldMask = (f: From, t: Thing): Layer['mask'] => (f.layer.mask && !!t.maskOff !== !!f.was.maskOff ? { ...f.layer.mask, disabled: !!t.maskOff } : f.layer.mask)
/** A group as the file had it, with its mask and artboard moved along when the page was cropped or turned. */
function groupAs(p: Group, l: Leaf, raw: (q: Layer) => Layer): Layer {
  const g = p.key as Layer
  if (!l.move) return { ...raw(g), children: [] }
  const c: Layer = { ...g, children: [] }
  if (p.mask) {
    const m = canvas(l.w, l.h), q = ctxOf(m); q.fillStyle = '#fff'
    q.fillRect(0, 0, m.width, m.height); q.globalCompositeOperation = 'destination-in'; q.drawImage(groupMask(q, p, l.move), 0, 0); q.globalCompositeOperation = 'destination-over'; q.fillStyle = '#000'; q.fillRect(0, 0, m.width, m.height)
    Object.assign(c, { mask: { left: 0, top: 0, right: m.width, bottom: m.height, defaultColor: p.rest ? 255 : 0, canvas: m }, realMask: undefined, vectorMask: undefined })
  }
  if (p.board && g.artboard) { const [a, b, C, d, e, f] = l.move, r = p.board, xs = [r.x, r.x + r.w].flatMap((x) => [r.y, r.y + r.h].map((y) => a * x + C * y + e)), ys = [r.x, r.x + r.w].flatMap((x) => [r.y, r.y + r.h].map((y) => b * x + d * y + f)); c.artboard = { ...g.artboard, rect: { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) } } }
  return c
}
function savePsd(l: Leaf, psd?: Psd, psb = false): Bytes {
  const root: Layer[] = [], groups = groupsOf(l.things)
  // Files of 256 colors, of two, or of grays cannot hold layers in any color, so they become RGB when they have to.
  const all = flat(l, 1, null)
  let mode = psd?.colorMode
  if (mode === 1) { const p = ctxOf(all).getImageData(0, 0, all.width, all.height).data; for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - p[i + 1]) > 2 || Math.abs(p[i] - p[i + 2]) > 2) { mode = 3; break } }
  const plain = mode === 0 || mode === 2 || mode !== psd?.colorMode ? { colorMode: 3, bitsPerChannel: 8, palette: undefined } : {}
  // A canvas rounds see-through pixels, and knows neither 16 bits nor print colors. Pixels nobody changed go back as they came.
  const raw = (q: Layer, mask = true): Layer => { const k = (q as Kept).asRead; return k && !('colorMode' in plain) && !!k.large === psb ? { ...q, rawData: mask ? k : ({ ...k, fresh: true } as typeof k) } : q }
  let open: { from: Group; to: Layer }[] = []
  for (const [i, t] of l.things.entries()) {
    const f = t.from as From | undefined, path = groups[i]
    let n = 0
    while (n < open.length && n < path.length && open[n].from === path[n]) n++
    open = open.slice(0, n)
    for (const g of path.slice(n)) { const c = groupAs(g, l, raw); (open.at(-1)?.to.children ?? root).push(c); open.push({ from: g, to: c }) }
    const list = open.at(-1)?.to.children ?? root
    if (f && t === f.was) { list.push(raw(f.layer)); continue }
    // Only what was changed is said anew. The rest stays what the file said, also where Vein knows no name for it.
    const said: Record<string, unknown> = { name: t.name || 'Layer', opacity: t.opacity, fillOpacity: t.solid, blendMode: BACK[t.blend] ?? 'normal', hidden: !!t.hidden, clipping: !!t.clip, effects: t.style }, sees = (q: Thing) => [q.name, q.opacity, q.solid, q.blend, !!q.hidden, !!q.clip, q.style]
    const base = (f ? { ...Object.fromEntries([...Object.keys(said), 'blendKey', 'blendingRanges', 'transparencyProtected', 'blendClippendElements', 'blendInteriorElements', 'knockout', 'transparencyShapesLayer'].map((k) => [k, (f.layer as unknown as Record<string, unknown>)[k]])), ...Object.fromEntries(Object.entries(said).filter((_, i) => sees(t)[i] !== sees(f.was)[i])), ...(t.blend !== f.was.blend && { blendKey: undefined }) } : said) as Layer
    const same = f && t.kind === f.was.kind && t.src === f.was.src && !t.adj && !t.rot && !t.fx && !t.fy && t.w === f.was.w && t.h === f.was.h
    const still = f && t.x === f.was.x && t.y === f.was.y, mask = f && t.mask === f.was.mask && same && still ? oldMask(f, t) : grayMask(t)
    if (t.kind === 'fix') { const own = f && t.mask === f.was.mask && still && t.w === f.was.w && t.h === f.was.h; list.push({ ...(own && f ? raw(f.layer, t.maskOff === f.was.maskOff) : f?.layer), ...base, adjustment: t.fix, mask: own ? oldMask(f, t) : grayMask(t), ...(!own && { realMask: undefined, vectorMask: undefined }) }); continue }
    if (t.kind === 'kept') { list.push({ ...raw(f!.layer), ...base }); continue }
    if (same && still) { list.push({ ...raw(f.layer, t.mask === f.was.mask), ...base, mask, ...(t.mask !== f.was.mask && { realMask: undefined, ...(cutOut(f.layer) && { vectorMask: undefined }) }) }); continue }
    const box = bounds(t, l)
    const small = canvas(box.w, box.h), g = ctxOf(small)
    g.translate(-box.x, -box.y); drawPlain(g, t)
    // Moved by whole pixels, they are still the file's pixels.
    const whole = same && t.src === f.layer.canvas && t.x % 1 === 0 && t.y % 1 === 0 && raw(f.layer, false).rawData
    list.push({ ...base, left: box.x, top: box.y, right: box.x + box.w, bottom: box.y + box.h, canvas: small, mask, ...(whole && { rawData: whole }) })
  }
  // The outer facts of the file (its resolution, guides, color profile) stay; the layers are the ones from here.
  return new Uint8Array(writePsd({ ...(psd ?? {}), ...plain, width: Math.round(l.w), height: Math.round(l.h), children: root, canvas: all, imageData: undefined, linkedFiles: psd?.linkedFiles } as Psd, { generateThumbnail: false, noBackground: true, psb })) as Bytes
}
const bounds = (t: Thing, l: Leaf) => { const a = around(t), pad = t.kind === 'image' ? 0 : t.width * 4 + 8, x = Math.max(-l.w, Math.floor(a.x - pad)), y = Math.max(-l.h, Math.floor(a.y - pad)); return { x, y, w: Math.min(l.w * 3, Math.ceil(a.x + a.w + pad)) - x, h: Math.min(l.h * 3, Math.ceil(a.y + a.h + pad)) - y } }
const drawPlain = (g: CanvasRenderingContext2D, t: Thing) => draw(g, { ...t, opacity: 1, blend: 'source-over', hidden: false })

/** The same kind of file again, with all its pages. */
export async function saveScan(p: Photo, leaves: Leaf[], loops?: number): Promise<Bytes> {
  const s = p.scan!, most = s.most
  if (most && leaves.some((l) => l.w > most || l.h > most)) throw new Error(s.what === 'Size' ? 'An icon is 256 pixels wide at most. Make the picture smaller first.' : `A picture of this kind is at most ${most} pixels wide and high.`)
  return s.write(await sheets(leaves, p, s.solid ? '#ffffff' : ''), loops)
}
/** `all`: every page of the picture, for the kinds that can hold them. */
export async function savePhoto(l: Leaf, kind: string, old: Bytes | null, psd?: Psd, all: Leaf[] = [l], p?: Photo, loops = 0): Promise<Bytes> {
  if (p) await unfold(p, l)
  if (kind === 'tif') return newTiff((await sheets(all, p, '', true)).map((s) => ({ ...s, from: undefined, same: false, spot: () => null, kept: () => null })))
  if (kind === 'tga' || kind === 'qoi') { const [s] = await sheets([l]); return kind === 'tga' ? tga({ ...s, same: false }) : qoi(s) }
  // A moving picture stays one where the other kind can move too.
  const film = p?.scan?.what === 'Frame' && all.length > 1, anew = async (list: Leaf[]) => (await sheets(list, p, '', true)).map((s) => ({ ...s, from: undefined, same: false, spot: () => null, kept: () => null }))
  if (kind === 'gif') return gif(await anew(film ? all : [l]), loops)
  if (film && kind === 'png') return moving(await anew(all), () => new Uint8ClampedArray(), loops)
  if (film && kind === 'webp') return movingWebp(await anew(all), () => new Uint8ClampedArray(), loops)
  if (kind === 'psd' || kind === 'psb') return savePsd(l, psd, kind === 'psb')
  const solid = /^(jpe?g|jpe|jfif|bmp)$/.test(kind), c = flat(l, 1, null, l.things, solid ? '#ffffff' : '')
  if (kind === 'avif' || kind === 'jxl') return (kind === 'avif' ? avif : jxl)(ctxOf(c).getImageData(0, 0, c.width, c.height).data, c.width, c.height)
  if (kind === 'pdf') { const d = await PDFDocument.create(); for (const q of all) { if (p) await unfold(p, q); const g = d.addPage([q.w * 0.75, q.h * 0.75]), i = await d.embedPng(await blob(q === l ? c : flat(q, 1, null), 'image/png')); g.drawImage(i, { x: 0, y: 0, width: q.w * 0.75, height: q.h * 0.75 }) } return (await d.save()) as Bytes }
  if (kind === 'bmp') return bmp(c)
  if (kind === 'ico') return icons(await iconSizes(c, p?.scan?.what === 'Size' ? [c.width] : [256, 128, 64, 48, 32, 24, 16].filter((n) => n <= Math.max(c.width, c.height) || n === 16)))
  if (/^jp/.test(kind) || kind === 'jfif') { const b = await blob(c, 'image/jpeg', 0.95); const was = p?.scan?.from ?? old; return was && was[0] === 0xff ? keepJpeg(b, was) : b }
  if (kind === 'webp') return blob(c, 'image/webp', 0.95).catch(() => stillWebp(ctxOf(c).getImageData(0, 0, c.width, c.height).data, c.width, c.height))
  if (kind === 'png') return newPng(ctxOf(c).getImageData(0, 0, c.width, c.height).data, c.width, c.height)
  throw new Error(`Vein cannot write ${kind.toUpperCase()} pictures. Save a copy as PNG instead, under "All tools".`)
}
export async function blob(c: Pixels, type: string, q?: number): Promise<Bytes> {
  const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, type, q))
  if (!b) throw new Error('The picture is too large to write.')
  if (b.type !== type) throw new Error(`This computer's web engine cannot write ${type.split('/')[1].toUpperCase()}. Save a copy as PNG instead, under "All tools".`)
  return new Uint8Array(await b.arrayBuffer())
}
const join = (...p: Uint8Array[]): Bytes => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length } return o }

/** The camera's notes (date, place, lens) move over. The turn is taken out, because the pixels are upright now. */
function keepJpeg(b: Bytes, old: Bytes): Bytes {
  const keep: Uint8Array[] = []
  for (let i = 2; i < old.length - 4 && old[i] === 0xff && old[i + 1] !== 0xda; ) {
    const n = (old[i + 2] << 8) + old[i + 3], seg = old.slice(i, i + 2 + n)
    if (seg[1] === 0xe1) { if (seg[4] === 0x45 && seg[5] === 0x78) upright(seg); keep.push(seg) } else if (seg[1] === 0xed || seg[1] === 0xfe) keep.push(seg)
    i += 2 + n
  }
  return join(b.subarray(0, 2), ...keep, b.subarray(2))
}
function upright(s: Uint8Array) {
  const v = new DataView(s.buffer, s.byteOffset, s.byteLength), t = 10, le = s[t] === 0x49
  if (s.length < 20) return
  const at = t + v.getUint32(t + 4, le)
  if (at + 2 > s.length) return
  for (let k = 0, n = v.getUint16(at, le); k < n && at + 14 + k * 12 <= s.length; k++) if (v.getUint16(at + 2 + k * 12, le) === 0x112) v.setUint16(at + 10 + k * 12, 1, le)
}
function bmp(c: Pixels): Bytes {
  const w = c.width, h = c.height, p = ctxOf(c).getImageData(0, 0, w, h).data, row = Math.ceil((w * 3) / 4) * 4, o = new Uint8Array(54 + row * h), v = new DataView(o.buffer)
  o[0] = 0x42; o[1] = 0x4d; v.setUint32(2, o.length, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true); v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, row * h, true); v.setInt32(38, 3780, true); v.setInt32(42, 3780, true)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, k = 54 + (h - 1 - y) * row + x * 3; o[k] = p[i + 2]; o[k + 1] = p[i + 1]; o[k + 2] = p[i] }
  return o
}
/** The picture in each of these sizes, in the middle of a square. */
async function iconSizes(c: Pixels, list: number[]): Promise<IconPart[]> {
  return Promise.all(list.map(async (n) => { const s = inSquare(c, n); return { w: n, h: n, d: await blob(s, 'image/png'), bits: 32, x: 0, y: 0 } }))
}
export function inSquare(c: Pixels, n: number): Pixels {
  const k = n / Math.max(c.width, c.height), o = canvas(n, n), g = ctxOf(o), w = Math.max(1, Math.round(c.width * k)), h = Math.max(1, Math.round(c.height * k))
  while (c.width > w * 2 && c.height > h * 2) { const q = canvas(c.width / 2, c.height / 2), z = ctxOf(q); z.imageSmoothingQuality = 'high'; z.drawImage(c, 0, 0, q.width, q.height); c = q }
  g.imageSmoothingQuality = 'high'; g.imageSmoothingEnabled = k < 1 || k % 1 !== 0
  g.drawImage(c, Math.floor((n - w) / 2), Math.floor((n - h) / 2), w, h); return o
}
