/** Files of other programs, lent to the editors for Word, Excel and PowerPoint, and taken back. Unpacked when first needed. */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { Bytes } from './kit'
import { odtToDocx } from './odtin'
import { emptyOdt, newOdt } from './odtnew'
import { odsToXlsx, VEIN } from './odsin'
import { emptyOds, newOds } from './odsnew'
import { xlsxToOds } from './odsout'
import { docxToOdt } from './odtout'
import { odpToPptx } from './odpin'
import { newOdp } from './odpnew'
import { pptxToOdpDyed } from './odpout'
import { rtfToDocx } from './rtfin'
import { docxToRtf, emptyRtf, foreign, newRtf } from './rtfout'

export interface Lent { docx: Bytes; back(docx: Uint8Array, lost?: Set<string>): Bytes | Promise<Bytes> }
/** The same for tables. `show` writes a number the way a pattern says. */
export interface LentTable { xlsx: Bytes; back(xlsx: Uint8Array, show?: (pattern: string, v: number) => string, lost?: Set<string>): Bytes }
/** The same for slides. */
export interface LentDeck { pptx: Bytes; back(pptx: Uint8Array, lost?: Set<string>): Promise<Bytes> }
export interface Hub { odp(b: Uint8Array): LentDeck; toOdp(pptx: Uint8Array, lost?: Set<string>, template?: boolean): Promise<Bytes>; ods(b: Uint8Array): LentTable; odt(b: Uint8Array): Lent; rtf(b: Uint8Array): Lent; toRtf(docx: Uint8Array, lost?: Set<string>): Promise<Bytes>; clean(docx: Uint8Array): Bytes; toOdt(docx: Uint8Array, lost?: Set<string>): Bytes; toOds(xlsx: Uint8Array, show?: (pattern: string, v: number) => string, lost?: Set<string>): Bytes; blank(ext: string): Bytes | null }
/** A picture in two colors, from the dark one to the light one, as PowerPoint paints it. */
async function dye(b: Uint8Array, dark: string, light: string): Promise<Uint8Array | null> {
  const i = await createImageBitmap(new Blob([b as Bytes])), c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d')!; g.drawImage(i, 0, 0); i.close()
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data, rgb = (s: string) => [1, 3, 5].map((k) => parseInt(s.slice(k, k + 2), 16)), A = rgb(dark), B = rgb(light)
  for (let k = 0; k < p.length; k += 4) { const l = (p[k] * 0.2126 + p[k + 1] * 0.7152 + p[k + 2] * 0.0722) / 255; for (let q = 0; q < 3; q++) p[k + q] = A[q] + (B[q] - A[q]) * l }
  g.putImageData(d, 0, 0); return new Uint8Array(await (await c.convertToBlob({ type: b[0] === 0xff ? 'image/jpeg' : 'image/png', quality: 0.92 })).arrayBuffer())
}
/** Kinds of picture that Rich Text does not know become PNG. */
async function pngs(docx: Uint8Array): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>()
  for (const { path, bytes } of foreign(docx)) try {
    const svg = /\.svg$/i.test(path), u = URL.createObjectURL(new Blob([bytes as Bytes], svg ? { type: 'image/svg+xml' } : {})), i = new Image(); i.src = u; await i.decode(); const k = svg ? Math.max(1, 1200 / (i.naturalWidth || 600)) : 1
    const c = new OffscreenCanvas(Math.max(1, Math.round((i.naturalWidth || 600) * k)), Math.max(1, Math.round((i.naturalHeight || 400) * k))); c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); out.set(path, new Uint8Array(await (await c.convertToBlob()).arrayBuffer()))
  } catch { /* It is named among what was lost. */ }
  return out
}
window.VeinHub = {
  rtf(b) { const o = rtfToDocx(b); return { docx: o.docx, back: async (d, lost) => docxToRtf(o, d, lost, { pngs: await pngs(d) }) } },
  toRtf: async (b, lost) => newRtf(b, lost, await pngs(b)),
  toOdp: (b, lost, template) => newOdp(b, dye, lost, template),
  odp(b) { const o = odpToPptx(b); return { pptx: o.pptx, back: (d, lost = new Set()) => pptxToOdpDyed(o, d, lost, dye) } },
  toOdt: newOdt, toOds: newOds,
  blank: (e) => (e === 'rtf' ? emptyRtf() : /^o[dt]t$/.test(e) ? emptyOdt(e === 'ott') : /^o[dt]s$/.test(e) ? emptyOds(e === 'ots') : null),
  odt(b) { const o = odtToDocx(b); return { docx: o.docx, back: (d, lost) => docxToOdt(o, d, lost) } },
  ods(b) { const o = odsToXlsx(b); return { xlsx: o.xlsx, back: (x, show, lost) => xlsxToOds(o, x, show, lost) } },
  /** Without the numbers that say where each piece came from. Word does not know them. */
  clean(docx) { const f = unzipSync(docx), v = new RegExp(` xmlns:\\w+="${VEIN}"| v:(?:o|f|fit|kind|a|like|r|c)="[^"]*"`, 'g'); for (const p of Object.keys(f)) if (/^(word|xl|xl\/(worksheets|drawings|pivotTables)|ppt\/slide(s|Masters|Layouts))\/[^/]+\.xml$/.test(p)) f[p] = strToU8(strFromU8(f[p]).replace(/ w:odf="-?\d+"/g, '').replace(v, '')); return zipSync(f) as Bytes },
}
