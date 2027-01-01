/** What a new, still empty file starts as. An empty text is nothing, but an empty Word file has to say a lot. */
import { strToU8, zipSync } from 'fflate'
import { h, type Bytes } from './kit'
import { add, addLight, empty, setRoots, withLight, writeGlb, writeGltf } from './scenedoc'

const O = 'http://schemas.openxmlformats.org/', R = O + 'officeDocument/2006/relationships', A = O + 'drawingml/2006/main', P = O + 'presentationml/2006/main', W = O + 'wordprocessingml/2006/main', S = O + 'spreadsheetml/2006/main', T = 'application/vnd.openxmlformats-officedocument.'
const NSS = `xmlns:a="${A}" xmlns:r="${R}" xmlns:p="${P}"`
const letter = /^en-(US|CA)|^es-(MX|CO|CL)|^fil/.test(navigator.language)
const rels = (l: [string, string][]) => `<Relationships xmlns="${O}package/2006/relationships">${l.map(([t, to], i) => `<Relationship Id="rId${i + 1}" Type="${t.startsWith('http') ? t : R + '/' + t}" Target="${to}"/>`).join('')}</Relationships>`
function pack(main: string, types: [string, string][], files: Record<string, string>): Bytes {
  const now = new Date().toISOString().slice(0, 19) + 'Z'
  const all: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="${O}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.map(([p, t]) => `<Override PartName="/${p}" ContentType="${T}${t}+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    '_rels/.rels': rels([['officeDocument', main], [O + 'package/2006/relationships/metadata/core-properties', 'docProps/core.xml']]),
    'docProps/core.xml': `<cp:coreProperties xmlns:cp="${O}package/2006/metadata/core-properties" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`, ...files,
  }
  return zipSync(Object.fromEntries(Object.entries(all).map(([k, v]) => [k, strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + v)]))) as Bytes
}
const COLORS: [string, string][] = [['dk1', '000000'], ['lt1', 'FFFFFF'], ['dk2', '1F2A44'], ['lt2', 'EEF0F4'], ['accent1', '2F6FDE'], ['accent2', 'E5566B'], ['accent3', '2FA37A'], ['accent4', 'F2A33A'], ['accent5', '7B5CD6'], ['accent6', '2BA6C4'], ['hlink', '1F5FD0'], ['folHlink', '7B4FA3']]
const flat = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', face = (f: string) => `<a:latin typeface="${f}"/><a:ea typeface=""/><a:cs typeface=""/>`
const theme = `<a:theme xmlns:a="${A}" name="Vein"><a:themeElements><a:clrScheme name="Vein">${COLORS.map(([n, c]) => `<a:${n}><a:srgbClr val="${c}"/></a:${n}>`).join('')}</a:clrScheme><a:fontScheme name="Vein"><a:majorFont>${face('Calibri')}</a:majorFont><a:minorFont>${face('Calibri')}</a:minorFont></a:fontScheme><a:fmtScheme name="Vein"><a:fillStyleLst>${flat.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${[6350, 12700, 19050].map((w) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${flat}<a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>`).join('')}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${flat.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`

function word(kind: string): Bytes {
  const style = (id: string, name: string, p: string, r: string, base = 'Normal', next = 'Normal') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${base}"/><w:next w:val="${next}"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr>${p}</w:pPr><w:rPr>${r}</w:rPr></w:style>`
  const head = (n: number, size: number, color: string) => style('Heading' + n, 'heading ' + n, `<w:keepNext/><w:keepLines/><w:spacing w:before="${n === 1 ? 360 : 200}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/>`, `<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi" w:eastAsiaTheme="majorEastAsia" w:cstheme="majorBidi"/>${n > 2 ? '<w:b/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`)
  const styles = `<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:eastAsiaTheme="minorHAnsi" w:cstheme="minorBidi"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="${navigator.language || 'en-US'}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>${head(1, 40, '1F2A44')}${head(2, 32, '1F2A44')}${head(3, 26, '2F6FDE')}${head(4, 22, '2F6FDE')}${style('Title', 'Title', '<w:spacing w:after="80" w:line="240" w:lineRule="auto"/><w:contextualSpacing/>', '<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/><w:spacing w:val="-10"/><w:kern w:val="28"/><w:sz w:val="56"/><w:szCs w:val="56"/>')}${style('Subtitle', 'Subtitle', '', '<w:color w:val="595959"/><w:sz w:val="28"/><w:szCs w:val="28"/>')}${style('Quote', 'Quote', '<w:spacing w:before="160"/><w:ind w:left="720" w:right="720"/>', '<w:i/><w:color w:val="404040"/>')}${style('ListParagraph', 'List Paragraph', '<w:ind w:left="720"/><w:contextualSpacing/>', '', 'Normal', 'ListParagraph')}<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1F5FD0"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`).join('')}</w:tblBorders></w:tblPr></w:style></w:styles>`
  return pack('word/document.xml', [['word/document.xml', `wordprocessingml.${kind === 'dotx' ? 'template' : 'document'}.main`], ['word/styles.xml', 'wordprocessingml.styles'], ['word/settings.xml', 'wordprocessingml.settings'], ['word/theme/theme1.xml', 'theme']], {
    'word/document.xml': `<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body><w:p/><w:sectPr><w:pgSz w:w="${letter ? 12240 : 11906}" w:h="${letter ? 15840 : 16838}"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    'word/_rels/document.xml.rels': rels([['styles', 'styles.xml'], ['settings', 'settings.xml'], ['theme', 'theme/theme1.xml']]), 'word/styles.xml': styles, 'word/theme/theme1.xml': theme,
    'word/settings.xml': `<w:settings xmlns:w="${W}"><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
  })
}

function book(kind: string): Bytes {
  return pack('xl/workbook.xml', [['xl/workbook.xml', `spreadsheetml.${kind === 'xltx' ? 'template' : 'sheet'}.main`], ['xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet'], ['xl/styles.xml', 'spreadsheetml.styles'], ['xl/theme/theme1.xml', 'theme']], {
    'xl/workbook.xml': `<workbook xmlns="${S}" xmlns:r="${R}"><bookViews><workbookView/></bookViews><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([['worksheet', 'worksheets/sheet1.xml'], ['styles', 'styles.xml'], ['theme', 'theme/theme1.xml']]), 'xl/theme/theme1.xml': theme,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${S}"><sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData/><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`,
    'xl/styles.xml': `<styleSheet xmlns="${S}"><fonts count="1"><font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  })
}

type At = [number, number, number, number]
function slides(kind: string): Bytes {
  let n = 1; const e = (v: number) => Math.round(v * 9525), top: Record<string, string> = { title: 'Click to add a title', body: 'Click to add text' }
  const box = (a?: At) => (a ? `<a:xfrm><a:off x="${e(a[0])}" y="${e(a[1])}"/><a:ext cx="${e(a[2])}" cy="${e(a[3])}"/></a:xfrm>` : '')
  const levels = '<a:p><a:pPr lvl="0"/><a:r><a:rPr/><a:t>Click to add text</a:t></a:r></a:p>' + ['Second level', 'Third level', 'Fourth level', 'Fifth level'].map((t, i) => `<a:p><a:pPr lvl="${i + 1}"/><a:r><a:rPr/><a:t>${t}</a:t></a:r></a:p>`).join('')
  const ph = (name: string, type: string, idx: number, a?: At, o: { body?: string; list?: string; text?: string; geom?: boolean } = {}) => `<p:sp><p:nvSpPr><p:cNvPr id="${++n}" name="${name} ${n}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${type ? ` type="${type}"` : ''}${idx ? ` idx="${idx}"` : ''}${/dt|ftr|sldNum/.test(type) ? ' sz="quarter"' : ''}/></p:nvPr></p:nvSpPr><p:spPr>${box(a)}${o.geom ? '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' : ''}</p:spPr><p:txBody>${o.body ?? '<a:bodyPr/>'}<a:lstStyle>${o.list ?? ''}</a:lstStyle>${type === 'dt' ? '<a:p><a:fld id="{5B2E1C5A-6B5E-4B52-9D8B-0A8D6C1F0001}" type="datetime1"><a:rPr/><a:t>1/1/2026</a:t></a:fld><a:endParaRPr/></a:p>' : type === 'sldNum' ? '<a:p><a:fld id="{5B2E1C5A-6B5E-4B52-9D8B-0A8D6C1F0002}" type="slidenum"><a:rPr/><a:t>‹#›</a:t></a:fld><a:endParaRPr/></a:p>' : type === 'ftr' ? '<a:p><a:endParaRPr/></a:p>' : o.text ? `<a:p><a:r><a:rPr/><a:t>${o.text}</a:t></a:r></a:p>` : levels}</p:txBody></p:sp>`
  const tree = (s: string, name = '') => `<p:cSld${name ? ` name="${name}"` : ''}>${name ? '' : '<p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>'}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${s}</p:spTree></p:cSld>`
  const feet = (own = false) => ph('Date', 'dt', 10, own ? [88, 667, 288, 38] : undefined, own ? { geom: true, body: '<a:bodyPr anchor="ctr"/>', list: small('l') } : {}) + ph('Footer', 'ftr', 11, own ? [424, 667, 432, 38] : undefined, own ? { geom: true, body: '<a:bodyPr anchor="ctr"/>', list: small('ctr') } : {}) + ph('Number', 'sldNum', 12, own ? [904, 667, 288, 38] : undefined, own ? { geom: true, body: '<a:bodyPr anchor="ctr"/>', list: small('r') } : {})
  const small = (align: string) => `<a:lvl1pPr algn="${align}"><a:defRPr sz="1200"><a:solidFill><a:schemeClr val="tx1"><a:tint val="65000"/></a:schemeClr></a:solidFill></a:defRPr></a:lvl1pPr>`
  const plain = (size: number, more = '', color = '<a:schemeClr val="tx1"><a:tint val="75000"/></a:schemeClr>') => `<a:lvl1pPr marL="0" indent="0"${more}><a:buNone/><a:defRPr sz="${size}"><a:solidFill>${color}</a:solidFill></a:defRPr></a:lvl1pPr>`, mid = '<a:bodyPr anchor="b"/>', big = (size: number, more = '') => `<a:lvl1pPr${more}><a:defRPr sz="${size}"/></a:lvl1pPr>`, bold = '<a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="2400" b="1"/></a:lvl1pPr>', T1 = top.title, B1 = top.body
  const layouts: [string, string, () => string][] = [
    ['title', 'Title Slide', () => ph('Title', 'ctrTitle', 0, [160, 118, 960, 251], { body: mid, list: big(6000, ' algn="ctr"'), text: T1 }) + ph('Subtitle', 'subTitle', 1, [160, 378, 960, 174], { list: plain(2400, ' algn="ctr"'), text: 'Click to add a subtitle' })],
    ['obj', 'Title and Content', () => ph('Title', 'title', 0, undefined, { text: T1 }) + ph('Content', '', 1)],
    ['secHead', 'Section Header', () => ph('Title', 'title', 0, [87, 179, 1104, 300], { body: mid, list: big(6000), text: T1 }) + ph('Text', 'body', 1, [87, 482, 1104, 157], { list: plain(2400), text: B1 })],
    ['twoObj', 'Two Content', () => ph('Title', 'title', 0, undefined, { text: T1 }) + ph('Content', '', 1, [88, 192, 544, 457]) + ph('Content', '', 2, [648, 192, 544, 457])],
    ['twoTxTwoObj', 'Comparison', () => ph('Title', 'title', 0, [90, 38, 1104, 139], { text: T1 }) + ph('Text', 'body', 1, [90, 176, 541, 87], { body: mid, list: bold, text: B1 }) + ph('Content', '', 2, [90, 263, 541, 387]) + ph('Text', 'body', 3, [648, 176, 544, 87], { body: mid, list: bold, text: B1 }) + ph('Content', '', 4, [648, 263, 544, 387])],
    ['titleOnly', 'Title Only', () => ph('Title', 'title', 0, undefined, { text: T1 })], ['blank', 'Blank', () => ''],
    ['objTx', 'Content with Caption', () => ph('Title', 'title', 0, [90, 48, 413, 168], { body: mid, list: big(3200), text: T1 }) + ph('Content', '', 1, [544, 104, 648, 512]) + ph('Text', 'body', 2, [90, 216, 413, 400], { list: plain(1600), text: B1 })],
    ['picTx', 'Picture with Caption', () => ph('Title', 'title', 0, [90, 48, 413, 168], { body: mid, list: big(3200), text: T1 }) + ph('Picture', 'pic', 1, [544, 104, 648, 512], { list: plain(3200), text: 'Click to add a picture' }) + ph('Text', 'body', 2, [90, 216, 413, 400], { list: plain(1600), text: B1 })],
  ]
  const files: Record<string, string> = {}, types: [string, string][] = [['ppt/presentation.xml', `presentationml.${kind === 'potx' ? 'template' : kind === 'ppsx' ? 'slideshow' : 'presentation'}.main`], ['ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster'], ['ppt/slides/slide1.xml', 'presentationml.slide'], ['ppt/theme/theme1.xml', 'theme'], ['ppt/presProps.xml', 'presentationml.presProps']]
  layouts.forEach(([type, name, make], i) => { n = 1; const p = `ppt/slideLayouts/slideLayout${i + 1}.xml`; types.push([p, 'presentationml.slideLayout']); files[p] = `<p:sldLayout ${NSS} type="${type}" preserve="1">${tree(make() + feet(), name)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`; files[`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`] = rels([['slideMaster', '../slideMasters/slideMaster1.xml']]) })
  n = 1; const fill = '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill>', font = (k: string) => `<a:latin typeface="+${k}-lt"/><a:ea typeface="+${k}-ea"/><a:cs typeface="+${k}-cs"/>`
  const body = [2800, 2400, 2000, 1800, 1800, 1800, 1800, 1800, 1800].map((z, i) => `<a:lvl${i + 1}pPr marL="${228600 + i * 457200}" indent="-228600" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPts val="${i ? 500 : 1000}"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="${z}" kern="1200">${fill}${font('mn')}</a:defRPr></a:lvl${i + 1}pPr>`).join('')
  const other = (k = '') => Array.from({ length: 9 }, (_, i) => `<a:lvl${i + 1}pPr marL="${i * 457200}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1800" kern="1200">${fill}${font('mn')}</a:defRPr></a:lvl${i + 1}pPr>`).join('') + k
  files['ppt/slideMasters/slideMaster1.xml'] = `<p:sldMaster ${NSS}>${tree(ph('Title', 'title', 0, [88, 38, 1104, 139], { geom: true, body: '<a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="ctr"><a:normAutofit/></a:bodyPr>', text: T1 }) + ph('Text', 'body', 1, [88, 192, 1104, 457], { geom: true, body: '<a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"><a:normAutofit/></a:bodyPr>' }) + feet(true).replace('idx="10"', 'idx="2"').replace('idx="11"', 'idx="3"').replace('idx="12"', 'idx="4"'))}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${layouts.map((_, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="4400" kern="1200">${fill}${font('mj')}</a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${body}</p:bodyStyle><p:otherStyle>${other()}</p:otherStyle></p:txStyles></p:sldMaster>`
  n = 1; const start = (type: string, idx: number, name: string) => `<p:sp><p:nvSpPr><p:cNvPr id="${++n}" name="${name} ${n}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${type}"${idx ? ` idx="${idx}"` : ''}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>`
  Object.assign(files, {
    'ppt/slides/slide1.xml': `<p:sld ${NSS}>${tree(start('ctrTitle', 0, 'Title') + start('subTitle', 1, 'Subtitle'), ' ').replace(' name=" "', '')}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`, 'ppt/slides/_rels/slide1.xml.rels': rels([['slideLayout', '../slideLayouts/slideLayout1.xml']]),
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([...layouts.map((_, i): [string, string] => ['slideLayout', `../slideLayouts/slideLayout${i + 1}.xml`]), ['theme', '../theme/theme1.xml']]), 'ppt/theme/theme1.xml': theme, 'ppt/presProps.xml': `<p:presentationPr ${NSS}/>`,
    'ppt/presentation.xml': `<p:presentation ${NSS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle>${other()}</p:defaultTextStyle></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels([['slideMaster', 'slideMasters/slideMaster1.xml'], ['slide', 'slides/slide1.xml'], ['presProps', 'presProps.xml'], ['theme', 'theme/theme1.xml']]),
  })
  return pack('ppt/presentation.xml', types, files)
}

function paper(): Bytes {
  const w = letter ? 612 : 595.28, H = letter ? 792 : 841.89, parts = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Count 1/Kids[3 0 R]>>', `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${H}]/Resources<<>>/Contents 4 0 R>>`, '<</Length 0>>\nstream\n\nendstream']
  let s = '%PDF-1.7\n'; const at = parts.map((p, i) => { const k = s.length; s += `${i + 1} 0 obj\n${p}\nendobj\n`; return k }), x = s.length
  return strToU8(s + `xref\n0 5\n0000000000 65535 f \n${at.map((k) => String(k).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size 5/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`) as Bytes
}
async function picture(type: string): Promise<Bytes> {
  const c = h('canvas', { width: 1600, height: 1200 }) as HTMLCanvasElement, g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 1600, 1200)
  return new Uint8Array(await (await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This kind of picture cannot be made here.'))), type, 0.95))).arrayBuffer())
}
/** A Photoshop file of one white layer: head, no resources, one layer, and the picture itself packed row by row. */
function shop(): Bytes {
  const W = 1600, H = 1200, out: number[] = [], u = (n: number, v: number) => { for (let i = n - 1; i >= 0; i--) out.push(Math.floor(v / 256 ** i) & 255) }, t = (s: string) => { for (const c of s) out.push(c.charCodeAt(0)) }
  const row: number[] = []; for (let x = W; x > 0; x -= 128) row.push((1 - Math.min(128, x)) & 255, 255)
  const plane = (rows: number) => { for (let y = 0; y < rows; y++) u(2, row.length); for (let y = 0; y < rows; y++) for (const b of row) out.push(b) }, one = 2 + H * 2 + H * row.length
  t('8BPS'); u(2, 1); u(6, 0); u(2, 3); u(4, H); u(4, W); u(2, 8); u(2, 3); u(4, 0); u(4, 0)
  const name = 'Background', extra = 4 + 4 + 12, head = 16 + 2 + 4 * 6 + 12 + 4 + extra, info = 2 + head + 4 * one, pad = info % 2
  u(4, 4 + info + pad + 4); u(4, info + pad); u(2, 1); u(4, 0); u(4, 0); u(4, H); u(4, W); u(2, 4); for (const id of [0xffff, 0, 1, 2]) { u(2, id); u(4, one) }
  t('8BIMnorm'); out.push(255, 0, 0, 0); u(4, extra); u(4, 0); u(4, 0); out.push(name.length); t(name); out.push(0)
  for (let i = 0; i < 4; i++) { u(2, 1); plane(H) } if (pad) out.push(0); u(4, 0); u(2, 1); plane(H * 3)
  return Uint8Array.from(out) as Bytes
}

/** The first contents of a new file, or nothing for the kinds that may be empty. */
/** A new scene: the sun, and nothing yet to shine on. */
function scene(ext: string): Bytes {
  let g = empty(), l: number, n: number
  ;[g, l] = addLight(g, { type: 'directional', name: 'Sun', color: [1, 0.96, 0.9], intensity: 3 }); [g, n] = add(g, 'nodes', { name: 'Sun', translation: [3, 5, 4], rotation: [-0.404, 0.302, 0.143, 0.852], extensions: withLight(l) }); g = setRoots(g, [n])
  return ext === 'glb' ? writeGlb({ g, raw: null, more: [] }, g) : writeGltf({ g, raw: null, more: [] })
}
export async function blank(ext: string): Promise<Bytes | null> {
  if (/^(docx|docm|dotx)$/.test(ext)) return word(ext); if (/^(xlsx|xlsm|xltx)$/.test(ext)) return book(ext); if (/^(pptx|pptm|potx|ppsx)$/.test(ext)) return slides(ext)
  if (ext === 'pdf') return paper(); if (ext === 'png') return picture('image/png'); if (/^(jpe?g|jpe|jfif)$/.test(ext)) return picture('image/jpeg'); if (ext === 'webp') return picture('image/webp'); if (/^ps[db]$/.test(ext)) return ext === 'psd' ? shop() : null
  if (ext === 'svg') return strToU8('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200" viewBox="0 0 1600 1200"></svg>\n') as Bytes
  if (/^(glb|gltf)$/.test(ext)) return scene(ext)
  return null
}
