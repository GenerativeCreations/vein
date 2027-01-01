/** An Excel workbook as a new OpenDocument table: an empty one is written, and the workbook is put into it. */
import { strToU8, zipSync } from 'fflate'
import type { Bytes } from './kit'
import { digitOf } from './fonts'
import { NS, Package } from './ooxml'
import { ODF, Odf } from './odf'
import { SPACES } from './odtnew'
import { xlsxToOds } from './odsout'

/** A table with nothing in it. */
export function emptyOds(template = false, sheets = true, lang = navigator.language || 'en-US'): Bytes {
  const us = /^en-(US|CA)|^es-(MX|CO|CL)|^fil/.test(lang), kind = `application/vnd.oasis.opendocument.spreadsheet${template ? '-template' : ''}`, xml = (s: string) => strToU8('<?xml version="1.0" encoding="UTF-8"?>\n' + s), at = { mtime: new Date(2000, 0, 1) }, [l, c] = lang.split('-')
  const more = `${SPACES} xmlns:calcext="urn:org:documentfoundation:names:experimental:calc:xmlns:calcext:1.0" xmlns:tableooo="http://openoffice.org/2009/table" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2"`.replace(/( xmlns:(\w+)="[^"]*")(?=.* xmlns:\2=)/g, '')
  const face = '<office:font-face-decls><style:font-face style:name="Calibri" svg:font-family="Calibri"/></office:font-face-decls>'
  const styles = `<office:styles><style:default-style style:family="table-cell"><style:paragraph-properties style:tab-stop-distance="0.5in"/><style:text-properties style:font-name="Calibri" fo:font-size="11pt" fo:language="${(l || 'en').replace(/\W/g, '')}" fo:country="${(c || 'none').replace(/\W/g, '')}"/></style:default-style><style:style style:name="Default" style:family="table-cell"/></office:styles>`
  const page = `<office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="${us ? '8.5in' : '8.2681in'}" fo:page-height="${us ? '11in' : '11.6929in'}" style:print-orientation="portrait" fo:margin-top="0.75in" fo:margin-bottom="0.75in" fo:margin-left="0.7in" fo:margin-right="0.7in"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Default" style:page-layout-name="pm1"/></office:master-styles>`
  const auto = sheets ? '<office:automatic-styles><style:style style:name="co1" style:family="table-column"><style:table-column-properties fo:break-before="auto" style:column-width="48pt"/></style:style><style:style style:name="ro1" style:family="table-row"><style:table-row-properties style:row-height="15pt" fo:break-before="auto" style:use-optimal-row-height="true"/></style:style><style:style style:name="ta1" style:family="table" style:master-page-name="Default"><style:table-properties table:display="true" style:writing-mode="lr-tb"/></style:style></office:automatic-styles>' : '<office:automatic-styles/>'
  const body = sheets ? '<table:table table:name="Sheet1" table:style-name="ta1"><table:table-column table:style-name="co1" table:number-columns-repeated="16384" table:default-cell-style-name="Default"/><table:table-row table:style-name="ro1" table:number-rows-repeated="1048576"><table:table-cell table:number-columns-repeated="16384"/></table:table-row></table:table>' : ''
  return zipSync({
    mimetype: [strToU8(kind), { level: 0, ...at }],
    'content.xml': [xml(`<office:document-content ${more} office:version="1.3">${face}${auto}<office:body><office:spreadsheet>${body}</office:spreadsheet></office:body></office:document-content>`), at],
    'styles.xml': [xml(`<office:document-styles ${more} office:version="1.3">${face}${styles}${page}</office:document-styles>`), at],
    'meta.xml': [xml(`<office:document-meta ${SPACES} office:version="1.3"><office:meta><meta:generator>Vein</meta:generator><meta:creation-date>${new Date().toISOString().slice(0, 19)}</meta:creation-date></office:meta></office:document-meta>`), at],
    'settings.xml': [xml(`<office:document-settings ${SPACES} office:version="1.3"><office:settings/></office:document-settings>`), at],
    'META-INF/manifest.xml': [xml(`<manifest:manifest xmlns:manifest="${ODF.manifest}" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${kind}"/>${['content', 'styles', 'meta', 'settings'].map((p) => `<manifest:file-entry manifest:full-path="${p}.xml" manifest:media-type="text/xml"/>`).join('')}</manifest:manifest>`), at],
  }) as Bytes
}

export function newOds(xlsx: Uint8Array, show?: (pattern: string, v: number) => string, lost?: Set<string>): Bytes {
  // What it is compared with is the same workbook without its sheets.
  const p = new Package(xlsx).copy(), W = 'xl/workbook.xml', d = p.xml(W)?.cloneNode(true) as XMLDocument | undefined, s = p.has('xl/styles.xml') ? p.xml('xl/styles.xml')!.documentElement : null; if (!d) throw new Error('A part of this file is missing (xl/workbook.xml).'); for (const n of ['sheets', 'definedNames', 'bookViews']) for (const e of [...d.getElementsByTagNameNS(NS.s, n)]) e.remove(); p.put(W, d)
  return xlsxToOds({ odf: new Odf(emptyOds(false, false)), xlsx: p.pack(), grids: [], looks: ['Default'], out: (n) => n, digit: s ? digitOf(s) : 7, draws: [], pivots: [], named: [], rules: [], checks: new Map(), filters: new Map(), charts: new Map(), fresh: true }, xlsx, show, lost)
}
