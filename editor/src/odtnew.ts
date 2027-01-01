/** A Word letter as a new OpenDocument file: an empty one is written, and the letter is put into it. */
import { strToU8, zipSync } from 'fflate'
import type { Bytes } from './kit'
import { att, kid, kids, NS, Package } from './ooxml'
import { esc, ODF } from './odf'
import { odtToDocx } from './odtin'
import { docxToOdt } from './odtout'
import { TableLook } from './worddeco'

export const SPACES = Object.entries(ODF).filter(([k]) => k !== 'xml' && k !== 'manifest').map(([k, v]) => `xmlns:${k}="${v}"`).join(' ')
/** An OpenDocument letter with nothing in it. `looks`: with the styles that a new file should have. */
export function emptyOdt(template = false, looks = true, sums = false, lang = navigator.language || 'en-US'): Bytes {
  const us = /^en-(US|CA)|^es-(MX|CO|CL)|^fil/.test(lang), kind = `application/vnd.oasis.opendocument.text${template ? '-template' : ''}`, [l, c] = lang.split('-')
  const para = (name: string, up: string, p: string, t: string, more = '') => `<style:style style:name="${name.replace(/ /g, '_20_')}"${/ /.test(name) ? ` style:display-name="${name}"` : ''} style:family="paragraph" style:parent-style-name="${up}" style:next-style-name="Text_20_body" style:class="text"${more}><style:paragraph-properties ${p}/><style:text-properties ${t}/></style:style>`
  const head = (n: number, size: number, color: string) => para('Heading ' + n, 'Heading', `fo:margin-top="${n === 1 ? 0.25 : 0.14}in" fo:margin-bottom="0.055in"`, `fo:font-size="${size}pt" fo:color="${color}"${n > 2 ? ' fo:font-weight="bold"' : ''}`, ` style:default-outline-level="${n}"`)
  const styles = `<office:styles><style:default-style style:family="paragraph"><style:paragraph-properties style:tab-stop-distance="0.5in" style:writing-mode="page"/><style:text-properties style:font-name="Calibri" fo:font-size="11pt" fo:language="${esc(l)}" fo:country="${esc(c ?? 'none')}"/></style:default-style>${looks ? `<style:style style:name="Standard" style:family="paragraph" style:class="text"><style:paragraph-properties fo:margin-top="0in" fo:margin-bottom="0.11in" fo:line-height="108%"/></style:style><style:style style:name="Text_20_body" style:display-name="Text body" style:family="paragraph" style:parent-style-name="Standard" style:class="text"/>${para('Heading', 'Standard', 'fo:keep-with-next="always"', 'fo:font-size="14pt"')}${head(1, 20, '#2f5496')}${head(2, 16, '#2f5496')}${head(3, 13, '#1f3763')}${head(4, 11, '#2f5496')}${para('Title', 'Standard', 'fo:margin-bottom="0.05in"', 'fo:font-size="28pt"')}${para('Subtitle', 'Standard', 'fo:margin-bottom="0.11in"', 'fo:font-size="14pt" fo:color="#5a5a5a"')}${para('Quotations', 'Standard', 'fo:margin-left="0.5in" fo:margin-right="0.5in"', 'fo:font-style="italic"')}<style:style style:name="Header" style:family="paragraph" style:parent-style-name="Standard" style:class="extra"/><style:style style:name="Footer" style:family="paragraph" style:parent-style-name="Standard" style:class="extra"/>` : ''}</office:styles>`
  const page = `<office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="${us ? '8.5in' : '8.2681in'}" fo:page-height="${us ? '11in' : '11.6929in'}" style:print-orientation="portrait" fo:margin-top="1in" fo:margin-bottom="1in" fo:margin-left="1in" fo:margin-right="1in" style:writing-mode="lr-tb"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles>`
  const face = '<office:font-face-decls><style:font-face style:name="Calibri" svg:font-family="Calibri"/></office:font-face-decls>', xml = (s: string) => strToU8('<?xml version="1.0" encoding="UTF-8"?>\n' + s), at = { mtime: new Date(2000, 0, 1) }
  return zipSync({
    mimetype: [strToU8(kind), { level: 0, ...at }],
    'content.xml': [xml(`<office:document-content ${SPACES} office:version="1.3">${face}<office:automatic-styles/><office:body><office:text>${looks ? '<text:p text:style-name="Standard"/>' : ''}</office:text></office:body></office:document-content>`), at],
    'styles.xml': [xml(`<office:document-styles ${SPACES} office:version="1.3">${face}${styles}${page}</office:document-styles>`), at],
    'meta.xml': [xml(`<office:document-meta ${SPACES} office:version="1.3"><office:meta><meta:generator>Vein</meta:generator><meta:creation-date>${new Date().toISOString().slice(0, 19)}</meta:creation-date></office:meta></office:document-meta>`), at],
    // Gaps before and after are counted, and tabs lie where they lie in Word.
    'settings.xml': [xml(`<office:document-settings ${SPACES} office:version="1.3"><office:settings><config:config-item-set config:name="ooo:configuration-settings">${[['TabsRelativeToIndent', 'false'], ['ParaSpaceMax', String(sums)], ['AddParaTableSpacing', 'true'], ['UseOldNumbering', 'false']].map(([k, v]) => `<config:config-item config:name="${k}" config:type="boolean">${v}</config:config-item>`).join('')}</config:config-item-set></office:settings></office:document-settings>`), at],
    'META-INF/manifest.xml': [xml(`<manifest:manifest xmlns:manifest="${ODF.manifest}" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${kind}"/>${['content', 'styles', 'meta', 'settings'].map((p) => `<manifest:file-entry manifest:full-path="${p}.xml" manifest:media-type="text/xml"/>`).join('')}</manifest:manifest>`), at],
  }) as Bytes
}

export function newOdt(docx: Uint8Array, lost?: Set<string>): Bytes {
  const b = new Package(docx), o = odtToDocx(emptyOdt(false, false, /<w:doNotUseHTMLParagraphAutoSpacing\/>/.test(b.text('word/settings.xml')))); plainTables(b)
  return docxToOdt({ ...o, fresh: true, styles: new Map(), lists: new Map(), nums: new Map(), edges: new Map(), sects: new Map(), loose: new Set() }, b.pack(), lost)
}

const first = (l: (Element | null)[]) => l.find(Boolean) ?? null
/** What a table gets from its style is written on its cells, as OpenDocument has no such styles. */
export function plainTables(b: Package) {
  const S = b.has('word/styles.xml') ? b.xml('word/styles.xml')! : null, byId = new Map(kids(S?.documentElement).map((s) => [att(s, 'styleId') ?? '', s])), normal = kids(S?.documentElement).find((s) => att(s, 'type') === 'paragraph' && att(s, 'default') === '1')
  const chain = (id: string | null): Element[] => { const o: Element[] = []; for (let s = id ? byId.get(id) : undefined; s && o.length < 20; s = byId.get(att(kid(s, 'basedOn'), 'val') ?? '')) if (s !== normal) o.push(s); return o }
  for (const path of b.order.filter((p) => /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(p))) {
    const d = b.xml(path), tables = d ? [...d.getElementsByTagNameNS(NS.w, 'tbl')] : []; if (!d || !tables.length) continue
    const el = (n: string) => d.createElementNS(NS.w, 'w:' + n), put = (to: Element, e: Element) => { kid(to, e.localName)?.remove(); to.append(d.importNode(e, true)) }
    for (const t of tables) {
      const look = new TableLook(t, (id) => byId.get(id)), rows = kids(t).filter((r) => r.localName === 'tr'), C = kids(kid(t, 'tblGrid')).length, R = rows.length, edges = look.prop('tblBorders'), pad = look.prop('tblCellMar')
      rows.forEach((tr, r) => {
        let c = Number(att(kid(kid(tr, 'trPr'), 'gridBefore'), 'val') ?? 0)
        for (const tc of kids(tr).filter((x) => x.localName === 'tc')) {
          let pr = kid(tc, 'tcPr'); if (!pr) tc.prepend(pr = el('tcPr')); const span = Number(att(kid(pr, 'gridSpan'), 'val') ?? 1), parts = look.parts(r, c, R, C), own = kid(pr, 'tcBorders'), B = el('tcBorders')
          let end = r; if (att(kid(pr, 'vMerge'), 'val') === 'restart') while (end + 1 < R && kids(rows[end + 1]).some((x) => x.localName === 'tc' && kid(kid(x, 'tcPr'), 'vMerge') && att(kid(kid(x, 'tcPr'), 'vMerge'), 'val') !== 'restart')) end++
          for (const side of ['top', 'left', 'bottom', 'right'] as const) {
            const row = /top|bottom/.test(side), rim = { top: r === 0, bottom: end === R - 1, left: c === 0, right: c + span >= C }[side], ask = (e: Element | null, out: boolean) => (out ? kid(e, side) ?? kid(e, side === 'left' ? 'start' : side === 'right' ? 'end' : '-') : kid(e, row ? 'insideH' : 'insideV'))
            let x = ask(edges, rim)
            for (const { part, el: s } of parts) { if (part === 'wholeTable') { x = ask(kid(kid(s, 'tcPr'), 'tcBorders'), rim) ?? x; continue } const line = /Row$|Horz$/.test(part), col = /Col$|Vert$/.test(part); x = ask(kid(kid(s, 'tcPr'), 'tcBorders'), line ? row || rim : col ? !row || rim : true) ?? x }
            x = kid(own, side) ?? kid(own, side === 'left' ? 'start' : side === 'right' ? 'end' : '-') ?? x; if (x) { const e = el(side); for (const a of x.attributes) e.setAttributeNS(a.namespaceURI, a.name, a.value); B.append(e) }
          }
          if (B.childElementCount) put(pr, B)
          for (const n of ['shd', 'vAlign']) if (!kid(pr, n)) { const x = first([...parts].reverse().map(({ el: s }) => kid(kid(s, 'tcPr'), n))); if (x) put(pr, x) }
          if (!kid(pr, 'tcMar') && pad) { const m = el('tcMar'); for (const x of kids(pad)) m.append(d.importNode(x, true)); pr.append(m) }
          const letters = parts.flatMap(({ el: s }) => kids(kid(s, 'rPr'))), lines = parts.flatMap(({ el: s }) => kids(kid(s, 'pPr')))
          if (letters.length || lines.length) for (const p of kids(tc).filter((x) => x.localName === 'p')) {
            let pp = kid(p, 'pPr'); const up = chain(att(kid(pp, 'pStyle'), 'val'))
            for (const x of lines) if (!up.some((s) => kid(kid(s, 'pPr'), x.localName))) { if (!pp) p.prepend(pp = el('pPr')); const was = kid(pp, x.localName); if (!was) { const e = d.importNode(x, true) as Element; e.setAttribute('x', ''); pp.append(e) } else if (was.hasAttribute('x')) put(pp, x); else for (const a of x.attributes) if (!was.hasAttributeNS(a.namespaceURI, a.localName)) was.setAttributeNS(a.namespaceURI, a.name, a.value) }
            for (const q of [...p.getElementsByTagNameNS(NS.w, 'r')]) { let rp = kid(q, 'rPr'); const mine = new Set(kids(rp).map((x) => x.localName)), named = [...chain(att(kid(rp, 'rStyle'), 'val')), ...up]; for (const x of letters) if (!mine.has(x.localName) && !named.some((s) => kid(kid(s, 'rPr'), x.localName))) { if (!rp) q.prepend(rp = el('rPr')); put(rp, x) } }
          }
          c += span
        }
      })
    }
    b.put(path, d)
  }
}
