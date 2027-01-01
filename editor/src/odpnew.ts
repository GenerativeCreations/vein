/** A PowerPoint presentation as a new OpenDocument one: an empty one is written, and the slides are put into it. */
import { strToU8, zipSync } from 'fflate'
import type { Bytes } from './kit'
import { ODF, Odf } from './odf'
import { SPACES } from './odtnew'
import { pptxToOdpDyed, type Dye } from './odpout'

/** A presentation with nothing in it: no slides, no masters. */
export function emptyOdp(template = false): Bytes {
  const kind = `application/vnd.oasis.opendocument.presentation${template ? '-template' : ''}`, xml = (s: string) => strToU8('<?xml version="1.0" encoding="UTF-8"?>\n' + s), at = { mtime: new Date(2000, 0, 1) }
  const more = `${SPACES} xmlns:presentation="${ODF.presentation}" xmlns:anim="${ODF.anim}" xmlns:smil="${ODF.smil}" xmlns:script="urn:oasis:names:tc:opendocument:xmlns:script:1.0"`.replace(/( xmlns:(\w+)="[^"]*")(?=.* xmlns:\2=)/g, '')
  const base = '<style:graphic-properties draw:stroke="solid" svg:stroke-width="0pt" svg:stroke-color="#000000" draw:fill-color="#ffffff" fo:wrap-option="wrap"/><style:paragraph-properties fo:margin-left="0pt" fo:margin-right="0pt" fo:margin-top="0pt" fo:margin-bottom="0pt" fo:line-height="100%" fo:text-indent="0pt" style:tab-stop-distance="72pt"/><style:text-properties fo:color="#000000" fo:font-family="Calibri" fo:font-size="18pt" fo:font-weight="normal" fo:font-style="normal"/>'
  const styles = `<office:styles><style:default-style style:family="graphic">${base}</style:default-style><style:style style:name="standard" style:family="graphic">${base.replace('draw:stroke="solid"', 'draw:stroke="none" draw:fill="none"')}</style:style></office:styles><office:automatic-styles/><office:master-styles><draw:layer-set><draw:layer draw:name="layout"/><draw:layer draw:name="background"/><draw:layer draw:name="backgroundobjects"/><draw:layer draw:name="controls"/><draw:layer draw:name="measurelines"/></draw:layer-set></office:master-styles>`
  return zipSync({
    mimetype: [strToU8(kind), { level: 0, ...at }],
    'content.xml': [xml(`<office:document-content ${more} office:version="1.3"><office:automatic-styles/><office:body><office:presentation/></office:body></office:document-content>`), at],
    'styles.xml': [xml(`<office:document-styles ${more} office:version="1.3">${styles}</office:document-styles>`), at],
    'meta.xml': [xml(`<office:document-meta ${SPACES} office:version="1.3"><office:meta><meta:generator>Vein</meta:generator><meta:creation-date>${new Date().toISOString().slice(0, 19)}</meta:creation-date></office:meta></office:document-meta>`), at],
    'META-INF/manifest.xml': [xml(`<manifest:manifest xmlns:manifest="${ODF.manifest}" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${kind}"/>${['content', 'styles', 'meta'].map((p) => `<manifest:file-entry manifest:full-path="${p}.xml" manifest:media-type="text/xml"/>`).join('')}</manifest:manifest>`), at],
  }) as Bytes
}
/** `dye` paints a picture in two colors, for which OpenDocument has no words. */
export async function newOdp(pptx: Uint8Array, dye: Dye, lost: Set<string> = new Set(), template = false): Promise<Bytes> {
  return pptxToOdpDyed({ odf: new Odf(emptyOdp(template)), pptx: new Uint8Array() as Bytes, id: 'new', things: [], pages: [], masters: [], effects: [], bits: new Map(), media: new Map() }, pptx, lost, dye)
}
