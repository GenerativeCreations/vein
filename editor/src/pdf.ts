/** PDF files. Pages are shown by pdf.js and written by pdf-lib; everything added is a real PDF note that other readers can move or remove. */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDocument, PDFName, PDFHexString, PDFArray, PDFDict, PDFNumber, PDFString, PDFRef, StandardFonts, PDFCheckBox, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFTextField, degrees, type PDFFont, type PDFPage as Page } from '@cantoo/pdf-lib'
import { around, canvas, ctxOf, draw, fontOf, head, linesOf, LINE, pixels, thing, type Leaf, type Pixels, type Thing } from './draw'
import { drawAll } from './layers'
import { blob } from './photo'
import { applyPatch, canWrite, readWords, type Sign, type Words } from './pdftext'
import { fromBase64, type Bytes, type Frame } from './kit'

export type Doc = pdfjs.PDFDocumentProxy
type M = [number, number, number, number, number, number]
export interface Source { bytes: Bytes; doc: Doc; password: string }
export interface Box { id: string; name: string; type: string; x: number; y: number; w: number; h: number; value: string; options?: { v: string; n: string }[]; many?: boolean; area?: boolean; on?: string; locked?: boolean; max?: number; size?: number }

let port: Worker | null = null, shared: pdfjs.PDFWorker | undefined
let extras: Promise<Record<string, string>> | null = null
/** Fonts, letter tables and picture decoders that some PDFs need. They come out of the page itself, never the network. */
class Shelf { async fetch({ filename }: { filename: string }) { const all = await (extras ??= window.VeinData('pdfdata').then((s) => JSON.parse(s))); if (!all[filename]) throw new Error('Missing ' + filename); return fromBase64(all[filename]) } }

export async function openSource(bytes: Bytes, frame: Frame): Promise<Source> {
  if (!port && !pdfjs.GlobalWorkerOptions.workerSrc) {
    // Where the browser refuses a worker, the same code runs in the page itself: slower, not broken.
    port = await new Promise<Worker | null>((ok) => { try { const w = new Worker(window.VeinWorker()); w.onerror = () => ok(null); w.onmessage = () => ok(w); setTimeout(() => ok(w), 3000) } catch { ok(null) } })
    if (port) shared = new pdfjs.PDFWorker({ port } as never)
    else await new Promise<void>((ok, no) => { const s = document.createElement('script'); s.src = window.VeinWorker(); s.onload = () => { pdfjs.GlobalWorkerOptions.workerSrc = 'here'; ok() }; s.onerror = () => no(new Error('The part that reads PDFs did not load.')); document.head.append(s) })
  }
  let password = '', wrong = false
  for (;;) {
    try {
      const doc = await pdfjs.getDocument({ data: bytes.slice(), password, worker: shared, BinaryDataFactory: Shelf, useWorkerFetch: false, cMapUrl: 'x/', standardFontDataUrl: 'x/', wasmUrl: 'x/', cMapPacked: true, isEvalSupported: false, verbosity: 0 } as never).promise
      // 8 is "may be changed". A file saved here has no such rule any more, so the person hears of it.
      const may = await doc.getPermissions()
      if (may && !may.has(8)) frame.say('The maker of this PDF asked for it not to be changed. A changed copy will not carry that lock.')
      return { bytes, doc, password }
    } catch (e) {
      if ((e as Error).name !== 'PasswordException') throw new Error('This PDF is damaged and did not open. ' + (e instanceof Error ? e.message : ''))
      const a = await frame.ask(wrong ? 'That password is not right' : 'This PDF has a password', [{ id: 'p', label: 'Password', kind: 'password' }], 'Open')
      if (!a) throw new Error('This PDF needs its password to open.')
      password = a.p; wrong = true
    }
  }
}
export async function leafOf(s: Source, doc: number, i: number, id: number): Promise<Leaf> {
  const p = await s.doc.getPage(i + 1), v = p.getViewport({ scale: 1 })
  return { id, w: v.width, h: v.height, things: [], pdf: { doc, page: i, rot: p.rotate, dx: 0, dy: 0, gone: [] } }
}
export const viewOf = async (s: Source, l: Leaf, scale: number) => (await s.doc.getPage(l.pdf!.page + 1)).getViewport({ scale, rotation: l.pdf!.rot, offsetX: -l.pdf!.dx * scale, offsetY: -l.pdf!.dy * scale })
export async function paint(s: Source, l: Leaf, scale: number): Promise<Pixels> {
  const page = await s.doc.getPage(l.pdf!.page + 1), c = canvas(l.w * scale, l.h * scale)
  await page.render({ canvas: c, canvasContext: ctxOf(c), viewport: await viewOf(s, l, scale), background: '#ffffff' }).promise
  return c
}
/** The boxes to fill in, and the notes other programs left. */
export async function boxes(s: Source, l: Leaf): Promise<{ fields: Box[]; notes: Thing[]; links: { x: number; y: number; w: number; h: number; url: string }[] }> {
  const page = await s.doc.getPage(l.pdf!.page + 1), v = await viewOf(s, l, 1), fields: Box[] = [], notes: Thing[] = [], links: { x: number; y: number; w: number; h: number; url: string }[] = []
  for (const a of await page.getAnnotations()) {
    if (!a.rect) continue
    const [[x0, y0], [x1, y1]] = [v.convertToViewportPoint(a.rect[0], a.rect[1]), v.convertToViewportPoint(a.rect[2], a.rect[3])], b = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }
    if (a.hidden) continue
    if (a.subtype === 'Widget') {
      if (!a.fieldName || a.fieldType === 'Sig' || a.pushButton) continue
      const val = a.fieldValue
      fields.push({ ...b, id: a.id, name: a.fieldName, type: a.fieldType === 'Tx' ? 'text' : a.fieldType === 'Ch' ? 'choice' : a.radioButton ? 'radio' : 'check', value: Array.isArray(val) ? val.join('\n') : String(val ?? ''), options: a.options?.map((o: { exportValue: string; displayValue: string }) => ({ v: o.exportValue, n: o.displayValue })), many: a.multiSelect, area: a.multiLine, on: a.exportValue ?? a.buttonValue, locked: a.readOnly, max: a.maxLen || undefined, size: a.defaultAppearanceData?.fontSize || undefined })
    } else if (a.subtype === 'Link') { if (a.url) links.push({ ...b, url: a.url }) } else if (a.subtype !== 'Popup' && b.w && b.h) notes.push(thing('kept', b.x, b.y, b.w, b.h, { name: a.contentsObj?.str || a.subtype, from: a.id }))
  }
  return { fields, notes, links }
}

const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]
const inv = (m: M): M => { const d = m[0] * m[3] - m[1] * m[2]; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d] }
const at = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
const n = (v: number) => String(Math.round(v * 1000) / 1000)
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
const col = (c: string, op: string) => rgb(c).map(n).join(' ') + ' ' + op + '\n'

const FONTS: Record<string, [StandardFonts, StandardFonts, StandardFonts, StandardFonts]> = {
  Helvetica: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  Times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  Courier: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
}
const familyOf = (f = '') => (/times|georgia|cambria|garamond|serif/i.test(f) && !/sans/i.test(f) ? 'Times' : /courier|mono|consol/i.test(f) ? 'Courier' : 'Helvetica')

class Writer {
  private fonts = new Map<string, PDFFont>()
  constructor(readonly doc: PDFDocument) {}
  private async font(t: Thing): Promise<PDFFont> {
    const f = FONTS[familyOf(t.font)][(t.bold ? 1 : 0) + (t.italic ? 2 : 0)]
    if (!this.fonts.has(f)) this.fonts.set(f, await this.doc.embedFont(f))
    return this.fonts.get(f)!
  }
  /** Puts a thing on a page. `m` turns places on the shown page into places in the file. */
  async note(page: Page, t: Thing, m: M) {
    const c = this.doc.context, res: Record<string, Record<string, unknown>> = { ExtGState: { G: { Type: 'ExtGState', ca: t.opacity, CA: t.opacity, BM: t.kind === 'mark' || t.kind === 'marker' ? 'Multiply' : 'Normal' } } }
    let body = '/G gs\n', type = 'Square'
    const a = (t.rot * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), own = mul(mul([1, 0, 0, 1, t.x + t.w / 2, t.y + t.h / 2], [cos, sin, -sin, cos, 0, 0]), mul([t.fx ? -1 : 1, 0, 0, t.fy ? -1 : 1, 0, 0], [1, 0, 0, 1, -t.w / 2, -t.h / 2]))
    const kx = t.w / (t.bw || 1), ky = t.h / (t.bh || 1), extra: Record<string, unknown> = {}
    const spot = (x: number, y: number) => at(m, ...at(own, x, y))
    body += `${own.map(n).join(' ')} cm 1 J 1 j\n`
    if (t.kind === 'text') {
      const font = await this.font(t), size = t.size ?? 16
      const plain = canWrite(font, (t.text ?? '').replace(/\n/g, ''))
      if (t.fill) body += col(t.fill, 'rg') + `-2 -1 ${n(t.w + 4)} ${n(t.h + 2)} re f\n`
      if (plain) {
        res.Font = { F: font.ref }
        body += col(t.color, 'rg')
        for (const [i, l] of linesOf(t).entries()) {
          if (!l.s) continue
          // The same width on paper as on screen, whichever font the screen had.
          const w = font.widthOfTextAtSize(l.s, size), y = i * size * LINE + size * 0.96
          body += `BT /F ${n(size)} Tf ${n(w ? (l.w / w) * 100 : 100)} Tz 1 0 0 -1 ${n(l.x)} ${n(y)} Tm ${font.encodeText(l.s).toString()} Tj ET\n`
          if (t.under) body += `${n(l.x)} ${n(y + size * 0.1)} ${n(l.w)} ${n(Math.max(0.5, size * 0.06))} re f\n`
        }
      } else body += await this.image(textPicture(t), t.w, t.h, res)
      type = 'FreeText'
      extra.DA = PDFString.of(`/Helv ${n(size)} Tf ${rgb(t.color).map(n).join(' ')} rg`)
    } else if (t.kind === 'image') { body += await this.image(pixels(t)!, t.w, t.h, res); type = 'Stamp' }
    else if (t.kind === 'cover') body += col(t.fill || '#000000', 'rg') + `0 0 ${n(t.w)} ${n(t.h)} re f\n`
    else if (t.kind === 'rect' || t.kind === 'ellipse') {
      if (t.fill) body += col(t.fill, 'rg')
      if (t.color && t.width) body += col(t.color, 'RG') + n(t.width) + ' w\n'
      if (t.kind === 'rect') body += `0 0 ${n(t.w)} ${n(t.h)} re`
      else { const k = 0.5523, x = t.w / 2, y = t.h / 2; body += `${n(t.w)} ${n(y)} m ${[t.w, y + y * k, x + x * k, t.h, x, t.h].map(n).join(' ')} c ${[x - x * k, t.h, 0, y + y * k, 0, y].map(n).join(' ')} c ${[0, y - y * k, x - x * k, 0, x, 0].map(n).join(' ')} c ${[x + x * k, 0, t.w, y - y * k, t.w, y].map(n).join(' ')} c h`; type = 'Circle' }
      body += t.fill ? (t.color && t.width ? ' B\n' : ' f\n') : ' S\n'
      extra.C = rgb(t.color || '#000000'); if (t.fill) extra.IC = rgb(t.fill)
      extra.BS = { W: t.width }
    } else {
      const lines: number[][] = []
      for (const s of t.strokes ?? []) {
        if (t.kind === 'mark') { const [x, y, w, h] = [s.p[0] * kx, s.p[1] * ky, s.p[2] * kx, s.p[3] * ky]; body += col(s.c, 'rg') + [x, y, w, h].map(n).join(' ') + ' re f\n'; lines.push([...spot(x, y), ...spot(x + w, y), ...spot(x, y + h), ...spot(x + w, y + h)]); continue }
        const q = s.p.map((v, i) => v * (i % 2 ? ky : kx))
        body += col(s.c, 'RG') + col(s.c, 'rg') + `${n(s.w)} w ${t.kind === 'marker' ? 0 : 1} J\n`
        if (t.kind === 'arrow') { const h = head(q, s.w); body += `${n(h[0])} ${n(h[1])} m ${n(h[2])} ${n(h[3])} l ${n(h[4])} ${n(h[5])} l h f ${n(q[0])} ${n(q[1])} m ${n((h[2] + h[4]) / 2)} ${n((h[3] + h[5]) / 2)} l S\n` }
        else {
          body += `${n(q[0])} ${n(q[1])} m `
          if (q.length === 2) body += `${n(q[0] + 0.01)} ${n(q[1])} l `
          let x = q[0], y = q[1]
          for (let i = 2; i < q.length - 2; i += 2) { const ex = (q[i] + q[i + 2]) / 2, ey = (q[i + 1] + q[i + 3]) / 2; body += `${[x + (2 * (q[i] - x)) / 3, y + (2 * (q[i + 1] - y)) / 3, ex + (2 * (q[i] - ex)) / 3, ey + (2 * (q[i + 1] - ey)) / 3, ex, ey].map(n).join(' ')} c `; x = ex; y = ey }
          body += `${n(q[q.length - 2])} ${n(q[q.length - 1])} l S\n`
        }
        lines.push(q.map((_, i) => spot(q[i - (i % 2)], q[i - (i % 2) + 1])[i % 2]))
      }
      if (t.kind === 'mark') { type = 'Highlight'; extra.QuadPoints = lines.flat() } else if (t.kind === 'line' || t.kind === 'arrow') { type = 'Line'; extra.L = lines[0]; if (t.kind === 'arrow') extra.LE = ['None', 'ClosedArrow'] } else { type = 'Ink'; extra.InkList = lines }
      extra.C = rgb(t.strokes?.[0]?.c ?? t.color)
      extra.BS = { W: t.strokes?.[0]?.w ?? t.width }
    }
    const b = around(t), pad = t.kind === 'image' || t.kind === 'cover' || t.kind === 'mark' ? 0 : t.kind === 'text' ? 3 : (t.strokes?.reduce((w, s) => Math.max(w, s.w), 0) ?? t.width) * (t.kind === 'arrow' ? 4 : 1) + (t.kind === 'arrow' ? 8 : 1)
    const bb = [b.x - pad, b.y - pad, b.x + b.w + pad, b.y + b.h + pad], p0 = at(m, bb[0], bb[1]), p1 = at(m, bb[2], bb[3])
    const form = c.register(c.flateStream(body, { Type: 'XObject', Subtype: 'Form', FormType: 1, BBox: bb, Matrix: m, Resources: c.obj(res as never) as never, Group: { S: 'Transparency' } as never }))
    const { src: _s, from: _f, adj: _a, mask: _m, ...rest } = t
    const dict = c.obj({ Type: 'Annot', Subtype: type, Rect: [Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.max(p0[0], p1[0]), Math.max(p0[1], p1[1])], F: 4, NM: PDFString.of(`vein-${t.id}-${Date.now().toString(36)}`), M: PDFString.fromDate(new Date()), CA: t.opacity, AP: { N: form }, ...extra } as never) as unknown as PDFDict
    if (t.text) dict.set(PDFName.of('Contents'), PDFHexString.fromText(t.text))
    if (t.kind !== 'image') dict.set(PDFName.of('VeinThing'), PDFHexString.fromText(JSON.stringify({ ...rest, m: m.map((v) => Math.round(v * 1e4) / 1e4) })))
    page.node.addAnnot(c.register(dict))
  }
  private async image(p: Pixels, w: number, h: number, res: Record<string, Record<string, unknown>>): Promise<string> {
    const d = ctxOf(p).getImageData(0, 0, p.width, p.height).data
    let solid = true
    for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) { solid = false; break }
    // Photos stay small as JPEG; anything see-through or tiny is kept exactly.
    const i = solid && p.width * p.height > 90000 ? await this.doc.embedJpg(await blob(p, 'image/jpeg', 0.92)) : await this.doc.embedPng(await blob(p, 'image/png'))
    res.XObject = { ...(res.XObject ?? {}), I: i.ref }
    return `q ${n(w)} 0 0 ${n(-h)} 0 ${n(h)} cm /I Do Q\n`
  }
  async page(size: [number, number], picture?: Pixels): Promise<Page> {
    const p = this.doc.addPage(size)
    if (picture) await this.fillWith(p, picture, [0, 0, ...size])
    return p
  }
  async fillWith(p: Page, picture: Pixels, r: number[]) { const i = await this.doc.embedJpg(await blob(picture, 'image/jpeg', 0.92)); p.drawImage(i, { x: r[0], y: r[1], width: r[2], height: r[3] }) }
}
function textPicture(t: Thing): Pixels { const k = 3, c = canvas(t.w * k, t.h * k), g = ctxOf(c); g.scale(k, k); g.font = fontOf(t); draw(g, { ...t, x: 0, y: 0, rot: 0, opacity: 1, fill: '', fx: false, fy: false }); return c }

export interface Change { leaves: Leaf[]; values: Record<string, string>; password: string | null; burnt: Set<number> }
export const load = async (s: Source) => { try { const d = await PDFDocument.load(s.bytes, { password: s.password, updateMetadata: false, throwOnInvalidObject: false } as never); d.getPages(); return d } catch (e) { console.warn(e); throw new Error('This PDF is built in a way that can be shown here, but not changed.') } }

/** Why this file cannot be saved with changes, found out before anyone works on it. Nothing when it can. */
export async function fault(s: Source): Promise<string> {
  try { const all = (await load(s)).getPages(); if (all.length < s.doc.numPages) throw 0; for (const p of all) p.node.normalize(); return '' }
  catch { return 'This PDF is built in a way that can be shown here, but not changed.' }
}

/** `shown`: the file a page is shown from, with its changes. */
export async function savePdf(sources: Source[], ch: Change, shown: (l: Leaf) => Promise<Source>): Promise<Bytes> {
  const main = sources[0], out = await load(main), w = new Writer(out), first = out.getPages(), used = new Set<number>()
  if (Object.keys(ch.values).length) fill(out, ch.values)
  const others = new Map<number, PDFDocument>(), pages: Page[] = []
  for (const l of ch.leaves) {
    let p: Page
    if (!l.pdf) p = await w.page([l.w, l.h])
    else if (l.pdf.doc === 0 && !used.has(l.pdf.page)) { p = first[l.pdf.page]; used.add(l.pdf.page) }
    else { if (!others.has(l.pdf.doc)) others.set(l.pdf.doc, l.pdf.doc ? await load(sources[l.pdf.doc]) : await load(main)); [p] = await out.copyPages(others.get(l.pdf.doc)!, [l.pdf.page]) }
    pages.push(p)
  }
  for (const [i, l] of ch.leaves.entries()) {
    const p = pages[i]
    let m: M = [1, 0, 0, -1, 0, l.h]
    if (l.pdf) {
      const src = sources[l.pdf.doc], pp = await src.doc.getPage(l.pdf.page + 1), v = await viewOf(src, l, 1), full = pp.getViewport({ scale: 1, rotation: l.pdf.rot })
      m = inv(v.transform as M)
      if (l.pdf.rot !== pp.rotate) p.setRotation(degrees(l.pdf.rot))
      if (l.pdf.dx || l.pdf.dy || Math.abs(l.w - full.width) > 0.01 || Math.abs(l.h - full.height) > 0.01) { const a = at(m, 0, 0), b = at(m, l.w, l.h); p.setCropBox(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) }
      if (l.pdf.gone.length) drop(p, l.pdf.gone)
      for (const t of l.pdf.edits ?? []) await applyPatch(p, t)
    }
    if (ch.burnt.has(l.id)) {
      // Blacked out for good: the page becomes a picture, so nothing under the black can be copied out of it.
      const base = l.pdf ? await paint(await shown(l), l, 200 / 72) : canvas(l.w * 2.8, l.h * 2.8), g = ctxOf(base)
      g.scale(base.width / l.w, base.height / l.h)
      drawAll(g, l.things)
      const had = p.node.Annots()?.asArray().map((r) => out.context.lookup(r)) ?? [], form = had.length ? out.getForm() : null
      for (const f of form?.getFields() ?? []) if (f.acroField.getWidgets().some((q) => had.includes(q.dict))) form!.removeField(f)
      for (const k of ['Contents', 'Resources', 'Annots', 'Thumb', 'StructParents', 'B', 'AA', 'Metadata', 'PieceInfo', 'Rotate', 'CropBox', 'BleedBox', 'TrimBox', 'ArtBox', 'UserUnit']) p.node.delete(PDFName.of(k))
      p.node.set(PDFName.of('MediaBox'), out.context.obj([0, 0, l.w, l.h]))
      p.node.set(PDFName.of('Rotate'), PDFNumber.of(0))
      const f = await w.page([l.w, l.h], base)
      for (const k of ['Contents', 'Resources']) { const v = f.node.get(PDFName.of(k)); if (v) p.node.set(PDFName.of(k), v) }
      continue
    }
    for (const t of l.things) if (t.kind !== 'kept' && !t.hidden) await w.note(p, t, m)
  }
  // Only a changed order touches the list of pages.
  const same = out.getPageCount() === pages.length && pages.every((p, i) => p === first[i])
  if (!same) {
    const root = out.catalog.Pages(), ref = out.catalog.get(PDFName.of('Pages'))!
    for (const p of pages) {
      for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) { const v = p.node.get(PDFName.of(k)) ?? p.node.getInheritableAttribute(PDFName.of(k)); if (v) p.node.set(PDFName.of(k), v) }
      p.node.set(PDFName.of('Parent'), ref)
    }
    root.set(PDFName.of('Kids'), out.context.obj(pages.map((p) => p.ref)))
    root.set(PDFName.of('Count'), PDFNumber.of(pages.length))
    for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) root.delete(PDFName.of(k))
  }
  if (!same || ch.burnt.size || ch.leaves.some((l) => l.pdf?.edits?.length)) sweep(out)
  const pass = ch.password ?? main.password
  if (pass) out.encrypt({ userPassword: pass, ownerPassword: pass, permissions: { modifying: true, copying: true, printing: 'highResolution' } } as never)
  return (await out.save({ useObjectStreams: false, updateFieldAppearances: false } as never)) as Bytes
}
/** Leaves out every object nothing points to any more, so words that were blacked out or changed are not still lying in the file. */
function sweep(d: PDFDocument) {
  const seen = new Set<string>(), c = d.context, todo: unknown[] = [c.trailerInfo.Root, c.trailerInfo.Info, c.trailerInfo.Encrypt, c.trailerInfo.ID]
  while (todo.length) {
    const o = todo.pop()
    if (o instanceof PDFRef) { if (!seen.has(o.toString())) { seen.add(o.toString()); todo.push(c.lookup(o)) } }
    else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) todo.push(o.get(i))
    else if (o instanceof PDFDict) for (const [, v] of o.entries()) todo.push(v)
    else if (o && typeof o === 'object' && 'dict' in o) todo.push((o as { dict: PDFDict }).dict)
  }
  for (const [r] of c.enumerateIndirectObjects()) if (!seen.has(r.toString())) c.delete(r)
}
function drop(p: Page, ids: string[]) {
  const list = p.node.Annots()
  if (!list) return
  for (let i = list.size() - 1; i >= 0; i--) { const r = list.get(i); if (r instanceof PDFRef && ids.includes(`${r.objectNumber}R${r.generationNumber || ''}`)) { list.remove(i) } }
}
function fill(d: PDFDocument, values: Record<string, string>) {
  const form = d.getForm()
  for (const [k, v] of Object.entries(values)) {
    const f = form.getFieldMaybe(k)
    if (!f) continue
    if (f instanceof PDFTextField) f.setText(v || undefined)
    else if (f instanceof PDFCheckBox) { if (v && v !== 'Off') f.check(); else f.uncheck() }
    else if (f instanceof PDFRadioGroup) { if (!v || v === 'Off') f.clear(); else { const o = f.getOptions(), i = o.indexOf(v); f.select(i >= 0 ? v : o[+v] ?? o[0]) } }
    else if (f instanceof PDFDropdown || f instanceof PDFOptionList) { if (v) f.select(v.split('\n')); else f.clear() }
  }
  form.updateFieldAppearances()
}
/** The words of a page as they stand in the file, to be changed. */
export async function wordsAt(s: Source, page: number): Promise<Words> {
  const ops = await (await s.doc.getPage(page + 1)).getOperatorList({ annotationMode: 0 }), signs: Sign[][] = []
  ops.fnArray.forEach((f, i) => { if (f === pdfjs.OPS.showText) signs.push((ops.argsArray[i][0] as (Sign | number)[]).filter((g): g is Sign => typeof g === 'object' && !!g)) })
  return readWords((await load(s)).getPages()[page], signs)
}
/** The same file with the changes to one page's words, and without the notes that were taken out, to show that page. */
export async function without(s: Source, l: Leaf): Promise<Bytes> { const d = await load(s), p = d.getPages()[l.pdf!.page]; drop(p, l.pdf!.gone); for (const t of l.pdf!.edits ?? []) await applyPatch(p, t); if (s.password) d.encrypt({ userPassword: s.password, ownerPassword: s.password } as never); return (await d.save({ useObjectStreams: false, updateFieldAppearances: false } as never)) as Bytes }

/** Notes Vein made earlier come back as things that can be edited again. */
export async function ours(s: Source, leaves: Leaf[]): Promise<Leaf[]> {
  const mark = [...'VeinThing'].map((c) => c.charCodeAt(0)), b = s.bytes
  let found = false
  for (let i = b.length - 9; i >= 0 && !found; i--) if (b[i] === 86 && mark.every((c, k) => b[i + k] === c)) found = true
  if (!found) return leaves
  const d = await load(s), pages = d.getPages()
  return Promise.all(leaves.map(async (l, i) => {
    const list = pages[i].node.Annots(), things: Thing[] = [], gone: string[] = []
    for (let k = 0; k < (list?.size() ?? 0); k++) {
      const r = list!.get(k), a = list!.lookup(k)
      if (!(r instanceof PDFRef) || !(a instanceof PDFDict)) continue
      const v = a.lookup(PDFName.of('VeinThing'))
      if (!(v instanceof PDFHexString)) continue
      try {
        const { m, ...t } = JSON.parse(v.decodeText()) as Thing & { m: M }, now = inv((await viewOf(s, l, 1)).transform as M)
        // Moved or turned by another program: then its place in the file counts, and it stays a plain note.
        const box = a.lookup(PDFName.of('Rect'), PDFArray).asArray().map((x) => (x as PDFNumber).asNumber()), c = at(m, t.x + t.w / 2, t.y + t.h / 2)
        if (m.some((x, j) => Math.abs(x - now[j]) > 0.01) || Math.abs((box[0] + box[2]) / 2 - c[0]) > 1 || Math.abs((box[1] + box[3]) / 2 - c[1]) > 1) continue
        things.push({ ...thing(t.kind, 0, 0, 0, 0), ...t, id: thing(t.kind, 0, 0, 0, 0).id }); gone.push(`${r.objectNumber}R${r.generationNumber || ''}`)
      } catch { /* not one of ours after all */ }
    }
    return things.length ? { ...l, things, pdf: { ...l.pdf!, gone } } : l
  }))
}
