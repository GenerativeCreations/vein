/**
 * Word files. Every paragraph and table remembers the XML it came from. One that did not change is written back as
 * that XML, and one that did change starts from it, so what this editor has no word for survives.
 */
import { schema, PLAIN, layoutOf, fmtOf, fmtCss, paraCss, setFmt, type Chg, type Edges, type Fmt, type Note, type ParaAttrs, type Node, type Mark, type Trace } from './schema'
import { Package, NS, att, deep, kid, kids, place } from './ooxml'
import { fromBase64, type Bytes } from './kit'
import { TableMap } from 'prosemirror-tables'
import { DRAWN, Studio } from './worddraw'
import { formula } from './maths'
import { shown } from './meta'
import { dark, paraDeco, runDeco, shade, TableLook } from './worddeco'

const DOC = 'word/document.xml'
const PPR = 'pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange'.split(' ')
const RPR = 'rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange'.split(' ')
const SECT = 'headerReference footerReference footnotePr endnotePr type pgSz pgMar paperSrc pgBorders lnNumType pgNumType cols formProt vAlign noEndnote titlePg textDirection bidi rtlGutter docGrid printerSettings sectPrChange'.split(' ')
const SETTINGS = 'writeProtection view zoom removePersonalInformation removeDateAndTime doNotDisplayPageBoundaries displayBackgroundShape printPostScriptOverText printFractionalCharacterWidth printFormsData embedTrueTypeFonts embedSystemFonts saveSubsetFonts saveFormsData mirrorMargins alignBordersAndEdges bordersDoNotSurroundHeader bordersDoNotSurroundFooter gutterAtTop hideSpellingErrors hideGrammaticalErrors activeWritingStyle proofState formsDesign attachedTemplate linkStyles stylePaneFormatFilter stylePaneSortMethod documentType mailMerge revisionView trackRevisions doNotTrackMoves doNotTrackFormatting documentProtection autoFormatOverride styleLockTheme styleLockQFSet defaultTabStop autoHyphenation consecutiveHyphenLimit hyphenationZone doNotHyphenateCaps showEnvelope summaryLength clickAndTypeStyle defaultTableStyle evenAndOddHeaders bookFoldRevPrinting bookFoldPrinting bookFoldPrintingSheets drawingGridHorizontalSpacing drawingGridVerticalSpacing displayHorizontalDrawingGridEvery displayVerticalDrawingGridEvery doNotUseMarginsForDrawingGridOrigin drawingGridHorizontalOrigin drawingGridVerticalOrigin doNotShadeFormData noPunctuationKerning characterSpacingControl printTwoOnOne strictFirstAndLastChars noLineBreaksAfter noLineBreaksBefore savePreviewPicture doNotValidateAgainstSchema saveInvalidXml ignoreMixedContent alwaysShowPlaceholderText doNotDemarcateInvalidXml saveXmlDataOnly useXSLTWhenSaving saveThroughXslt showXMLTags alwaysMergeEmptyNamespace updateFields hdrShapeDefaults footnotePr endnotePr compat docVars rsids mathPr attachedSchema themeFontLang clrSchemeMapping doNotIncludeSubdocsInStats doNotAutoCompressPictures forceUpgrade captions readModeInkLockDown smartTagType schemaLibrary shapeDefaults doNotEmbedSmartTags decimalSymbol listSeparator'.split(' ')
const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml', W15 = 'http://schemas.microsoft.com/office/word/2012/wordml', MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
/** The section the end of the file belongs to. */
export const LAST = 'end'
export interface Stop { at: number; kind: 'left' | 'center' | 'right'; lead: string }
export interface Section { /** Columns: how far from the left margin, and how wide, in pixels. */ cols: { x: number; w: number }[]; type: string; start: number | null; fmt: string; head: number; foot: number }
const TCPR = 'cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText vAlign hideMark'.split(' ')
const HILITE: Record<string, string> = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff' }

export interface Style { id: string; name: string; based: string | null; kind: string; para: Partial<ParaAttrs>; fmt: Partial<Fmt>; css: string }
export interface Level { fmt: string; text: string; start: number; left: number; hang: number }
export interface Paper { w: number; h: number; top: number; right: number; bottom: number; left: number }

export class Docx {
  pack: Package
  xml: XMLDocument
  raws: Element[] = []
  /** What each top-level block was when it was opened. */
  first = new Map<number, Node>()
  styles = new Map<string, Style>()
  normal = ''
  base: Partial<Fmt> = {}
  basePara: Partial<ParaAttrs> = {}
  nums = new Map<string, Level[]>()
  paper: Paper = { w: 612, h: 792, top: 72, right: 72, bottom: 72, left: 72 }
  theme: Record<string, string> = {}
  doc: Node
  /** Headers and footers as pages of writing of their own. Numbers in `Edges.text` point in here. */
  sides: Node[] = []
  private notes: Note[] = []
  private margins: Edges = { text: {}, refs: {}, first: {}, even: false }
  private track = false
  private relMap = new Map<string, ReturnType<Package['rels']>>()
  /** The part being read or written: the text itself, or one header or footer. */
  private part = DOC
  private rawPart: string[] = []
  private styleEl = new Map<string, Element>()
  /** Comments whose range is open at this point of reading, and in which blocks the file says something about each. */
  private open = new Set<string>()
  private said = new Map<string, Set<number | null>>()
  private marked = new Set<string>()
  private buried = new Set<string>()
  private home: number | null = null
  private body: Element
  private end: Element | null
  private pics = new Map<string, string>()
  private art!: Studio
  private next = 0

  constructor(b: Bytes) {
    this.pack = new Package(b)
    const x = this.pack.xml(DOC)
    if (!x) throw new Error('This is not a Word file Vein knows.')
    this.xml = x
    this.body = kid(x.documentElement, 'body')!
    this.end = kids(this.body).at(-1)?.localName === 'sectPr' ? kids(this.body).at(-1)! : null
    this.readTheme(); this.readStyles(); this.readNumbers(); this.readPaper()
    this.art = new Studio(this.pack, DOC, (e, part) => this.apart(() => this.within(part, () => kids(e).flatMap((b) => this.block(b, false)))), this.paper)
    const set = this.pack.xml('word/settings.xml')?.documentElement
    this.old = +(att(deep(set, 'compatSetting').find((c) => att(c, 'name') === 'compatibilityMode'), 'val') ?? 12) < 15
    this.readNotes()
    const blocks = kids(this.body).filter((e) => e !== this.end).flatMap((e) => this.block(e, true))
    this.track = flag(kid(set, 'trackRevisions')) === true
    this.readFeet()
    this.readEdges(blocks, flag(kid(set, 'evenAndOddHeaders')) === true)
    this.doc = schema.nodes.doc.create({ notes: this.notes, track: this.track, edges: this.margins }, blocks.length ? blocks : [schema.nodes.paragraph.create()])
  }
  private raw(e: Element) { this.rawPart.push(this.part); this.raws.push(e); return this.raws.length - 1 }
  private get rels() { let r = this.relMap.get(this.part); if (!r) this.relMap.set(this.part, r = this.pack.rels(this.part)); return r }
  private within<T>(part: string, f: () => T): T { const was = this.part; this.part = part; try { return f() } finally { this.part = was } }

  /** Reads something only to show it, without a word about it in what is kept for writing. */
  private apart<T>(f: () => T): T { const o = this.open, s = this.said, m = this.marked, b = this.buried, h = this.home; this.open = new Set(); this.said = new Map(); this.marked = new Set(); this.buried = new Set(); try { return f() } finally { this.open = o; this.said = s; this.marked = m; this.buried = b; this.home = h } }

  // ---- comments

  private byType(type: string): string | null { for (const r of this.pack.rels(DOC).values()) if (r.type === type && !r.outside && this.pack.has(r.target)) return r.target; return null }
  private readNotes() {
    const p = this.byType('comments'), d = p && this.pack.xml(p)
    if (!d) return
    const ex = this.byType('commentsExtended'), more = new Map<string, { up: string | null; done: boolean }>(), ids = new Map<string, string>()
    if (ex) for (const e of kids(this.pack.xml(ex)!.documentElement)) more.set(att(e, 'paraId') ?? '', { up: att(e, 'paraIdParent'), done: on(att(e, 'done')) })
    const all = kids(d.documentElement).filter((e) => e.localName === 'comment')
    for (const e of all) { const last = kids(e).filter((c) => c.localName === 'p').at(-1), k = att(last, 'paraId'); if (k) ids.set(k, att(e, 'id') ?? '') }
    for (const e of all) {
      const m = more.get(att(kids(e).filter((c) => c.localName === 'p').at(-1), 'paraId') ?? '')
      this.notes.push({ id: att(e, 'id') ?? '', who: att(e, 'author') ?? '', when: att(e, 'date') ?? '', text: kids(e).filter((c) => c.localName === 'p').map(wordsOf).join('\n'), parent: (m?.up && ids.get(m.up)) || null, done: m?.done ?? false, x: this.raw(e) })
    }
  }
  private isReply(id: string) { return !!this.notes.find((n) => n.id === id)?.parent }
  private saw(id: string) { const s = this.said.get(id) ?? new Set(); s.add(this.home); this.said.set(id, s) }
  /** Everything that ends up in a paragraph comes through here, so words inside a comment know it. */
  private put(out: Node[], n: Node) {
    let m = n.marks
    for (const id of this.open) { m = schema.marks.note.create({ id }).addToSet(m); this.marked.add(id) }
    out.push(m === n.marks ? n : n.mark(m))
  }
  /** Where a comment begins, ends or is mentioned. True when `e` was one of those. */
  private range(e: Element, out: Node[] | null): boolean {
    const t = e.localName, ref = t === 'r' ? kid(e, 'commentReference') : null
    if (ref && kid(e, 'rPr')) this.looks.set(att(ref, 'id') ?? '', kid(e, 'rPr')!)
    if (!ref && t !== 'commentRangeStart' && t !== 'commentRangeEnd') return false
    if (ref && kids(e).some((c) => c !== ref && c.localName !== 'rPr')) return false
    const id = att(ref ?? e, 'id') ?? ''
    this.saw(id)
    if (this.isReply(id)) return true
    if (t === 'commentRangeStart') this.open.add(id)
    else if (t === 'commentRangeEnd') this.open.delete(id)
    else if (!this.marked.has(id) && out && this.notes.some((n) => n.id === id)) { this.marked.add(id); out.push(schema.nodes.bit.create({ note: id, label: '💬' })) }
    return true
  }

  // ---- headers and footers

  private readEdges(blocks: Node[], even: boolean) {
    this.margins.even = even
    const rels = this.pack.rels(DOC)
    for (const key of [...blocks.filter((b) => b.attrs.sect !== null && b.attrs.sect !== undefined).map((b) => String(b.attrs.sect)), LAST]) {
      const e = this.sectEl(key), refs: Edges['refs'][string] = { header: {}, footer: {} }
      for (const r of kids(e)) if (/^(header|footer)Reference$/.test(r.localName)) {
        const t = rels.get(att(r, 'id') ?? '')?.target
        if (!t || !this.pack.has(t)) continue
        refs[r.localName === 'headerReference' ? 'header' : 'footer'][att(r, 'type') ?? 'default'] = t
        if (this.margins.text[t] === undefined) this.margins.text[t] = this.side(this.within(t, () => kids(this.pack.xml(t)!.documentElement).flatMap((b) => this.block(b, false))))
      }
      this.margins.refs[key] = refs
      this.margins.first[key] = flag(kid(e, 'titlePg')) === true
    }
  }
  /** Footnotes and endnotes are kept as headers are: pages of writing of their own, by the part they are in and their number there. */
  private readFeet() {
    for (const kind of ['footnotes', 'endnotes']) {
      const p = this.byType(kind)
      if (!p) continue
      this.feet[kind[0]] = p
      for (const e of kids(this.pack.xml(p)!.documentElement)) if (/^(foot|end)note$/.test(e.localName) && !/separator|Notice/i.test(att(e, 'type') ?? '')) this.margins.text[`${p}#${att(e, 'id')}`] = this.side(this.within(p, () => kids(e).flatMap((b) => this.block(b, false))))
    }
  }
  newFoot(kind: 'f' | 'e', now: Edges): { id: number; part: string; ref: Node; own: Node } {
    const name = kind === 'f' ? 'footnote' : 'endnote', p = (this.feet[kind] ??= `word/${name}s.xml`), id = 1 + Math.max(0, ...Object.keys(now.text).filter((k) => k.startsWith(p + '#')).map((k) => +k.split('#')[1] || 0))
    const st = [...this.styles.values()].find((s) => s.name.toLowerCase() === name + ' reference')?.id, look = () => this.el('rPr', {}, st ? this.el('rStyle', { val: st }) : this.el('vertAlign', { val: 'superscript' })), bit = (r: Element, foot: string) => schema.nodes.bit.create({ label: '1', x: this.raw(r), foot }, null, this.look(kid(r, 'rPr'), []))
    return { id, part: `${p}#${id}`, ref: bit(this.el('r', {}, look(), this.el(name + 'Reference', { id: String(id) })), kind + id), own: bit(this.el('r', {}, look(), this.el(name + 'Ref')), 'no') }
  }
  /** A file without footnotes gets the part they live in, with the line above them that Word wants there. */
  private noteFile(p: string) {
    if (this.pack.has(p)) return
    const n = p.includes('foot') ? 'footnote' : 'endnote', line = (id: number, k: string) => `<w:${n} w:type="${k}" w:id="${id}"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:${k}/></w:r></w:p></w:${n}>`
    this.pack.put(p, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:${n}s xmlns:w="${NS.w}" xmlns:r="${NS.r}">${line(-1, 'separator')}${line(0, 'continuationSeparator')}</w:${n}s>`)
    this.pack.declare({ part: p }, TYPE + n + 's+xml'); this.pack.link(DOC, n + 's', p.replace('word/', ''))
  }
  /** The parts that hold footnotes (f) and endnotes (e). */
  feet: Record<string, string> = {}
  side(blocks: Node[]): number { this.sides.push(schema.nodes.doc.create(null, blocks.length ? blocks : [schema.nodes.paragraph.create()])); return this.sides.length - 1 }
  private sectEl(key: string): Element | null { return key === LAST ? this.end : this.raws[+key] ?? null }
  section(key: string): Section {
    const e = this.sectEl(key), m = kid(e, 'pgMar'), n = kid(e, 'pgNumType'), s = att(n, 'start')
    const c = kid(e, 'cols'), own = /^(0|false|off)$/.test(att(c, 'equalWidth') ?? '') ? kids(c).filter((q) => q.localName === 'col') : [], count = own.length || Math.min(20, +(att(c, 'num') ?? 1) || 1), space = tw(att(c, 'space')) ?? 36, all = this.paper.w - this.paper.left - this.paper.right
    let x = 0
    const cols = Array.from({ length: count }, (_, i) => { const w = own.length ? tw(att(own[i], 'w')) ?? 72 : (all - space * (count - 1)) / count, at = x; x += w + (own.length ? tw(att(own[i], 'space')) ?? 0 : space); return { x: at / 0.75, w: w / 0.75 } })
    return { cols, type: att(kid(e, 'type'), 'val') ?? 'nextPage', start: s === null ? null : +s, fmt: att(n, 'fmt') ?? 'decimal', head: tw(att(m, 'header')) ?? 36, foot: tw(att(m, 'footer')) ?? 36 }
  }
  /** A new section like the one it splits. */
  newSection(key: string): number { const e = (this.sectEl(key)?.cloneNode(true) as Element) ?? this.el('sectPr'); return this.raw(e) }
  /** The name for a header or footer that is not there yet. */
  newPart(kind: string, taken: Edges): string { let n = 1; while (this.pack.has(`word/${kind}${n}.xml`) || taken.text[`word/${kind}${n}.xml`] !== undefined) n++; return `word/${kind}${n}.xml` }
  /** Where the tabs of a paragraph stop, in points from the margin. */
  stops(a: ParaAttrs): Stop[] {
    const from: (Element | null)[] = [a.x === null ? null : kid(this.raws[a.x], 'pPr')], all = new Map<number, Stop>()
    for (let id: string | null = a.style || this.normal, i = 0; id && i < 20; i++) { const e: Element | undefined = this.styleEl.get(id); from.unshift(kid(e ?? null, 'pPr')); id = att(kid(e, 'basedOn'), 'val') }
    for (const p of from) for (const t of kids(kid(p, 'tabs'))) {
      const at = tw(att(t, 'pos')) ?? 0, kind = att(t, 'val') ?? 'left'
      if (kind === 'clear') all.delete(at); else if (kind !== 'bar') all.set(at, { at, kind: kind === 'center' ? 'center' : /^(right|end|decimal)$/.test(kind) ? 'right' : 'left', lead: (att(t, 'leader') ?? 'none').replace('none', '') })
    }
    return [...all.values()].sort((x, y) => x.at - y.at)
  }
  /** The signs a check box shows when it is on and off. */
  /** The choices of an old form's list, or nothing for its check boxes. Null when it is neither. */
  form(x: number | null): { list: string[]; at: number } | null { const f = x === null ? null : deep(this.raws[x], 'ffData')[0], d = kid(f, 'ddList'); return !f ? null : kid(f, 'checkBox') ? { list: [], at: +ticked(f) } : d ? { list: kids(d).filter((q) => q.localName === 'listEntry').map((q) => att(q, 'val') ?? ''), at: +(att(kid(d, 'result') ?? kid(d, 'default'), 'val') ?? 0) } : null }
  /** The same piece of a form with another answer. */
  answer(x: number, at: number): { x: number; label: string } {
    const e = this.raws[x].cloneNode(true) as Element, f = deep(e, 'ffData')[0], c = kid(f, 'checkBox'), d = kid(f, 'ddList'), name = c ? 'checked' : 'result', to = (c ?? d)!, v = this.el(name, { val: String(at) })
    kid(to, name)?.remove()
    if (c) to.append(v); else to.prepend(v)
    return { x: this.raw(e), label: sayForm(f) }
  }
  ticks(x: number): [string, string] { const c = kid(kid(this.raws[x], 'sdtPr'), 'checkbox'), s = (n: string, d: string) => String.fromCodePoint(parseInt(att(kid(c, n), 'val') ?? d, 16)); return [s('checkedState', '2612'), s('uncheckedState', '2610')] }
  /** What a table's style says about the paragraphs in it, unless their own style knows better. */
  private inTable(e: Element): string {
    const look: Partial<ParaAttrs> = {}, own = this.styles.get(this.normal)?.para ?? {}
    for (let id = att(kid(kid(e, 'tblPr'), 'tblStyle'), 'val'), i = 0; id && i < 20; i++) { const s: Element | undefined = this.styleEl.get(id), p = strip(this.para(kid(s ?? null, 'pPr'))); for (const [k, v] of Object.entries(p)) if (!(k in look)) (look as Record<string, unknown>)[k] = v; id = att(kid(s, 'basedOn'), 'val') }
    return (look.before !== undefined && own.before === undefined ? `--pb:${look.before}pt;` : '') + (look.after !== undefined && own.after === undefined ? `--pa:${look.after}pt;` : '') + (look.line && !look.line.endsWith('pt') && !own.line ? `--pl:calc(var(--nat)*${parseFloat(look.line)});` : '')
  }
  /** Whether a row of a table never goes on on the next sheet. */
  whole(x: number | null): boolean { const p = x === null ? null : kid(this.raws[x], 'trPr'); return flag(kid(p, 'cantSplit')) === true || att(kid(p, 'trHeight'), 'hRule') === 'exact' }
  /** Whether a row comes again on every sheet its table goes on on. */
  head(x: number | null): boolean { return x !== null && flag(kid(kid(this.raws[x], 'trPr'), 'tblHeader')) === true }
  /** How far apart lines stand on paper with a grid, in points. */
  get pitch(): number { const g = kid(this.end, 'docGrid'); return /^(lines|linesAndChars)$/.test(att(g, 'type') ?? '') ? (+(att(g, 'linePitch') ?? 0) || 0) / 20 : 0 }
  snaps(a: ParaAttrs): boolean { return flag(kid(kid(a.x === null ? null : this.raws[a.x], 'pPr'), 'snapToGrid')) !== false }
  /** The color of the paper. */
  get ground(): string | null { const b = kid(this.xml.documentElement, 'background'), c = att(b, 'color'); return c && /^[0-9a-f]{6}$/i.test(c) && flag(kid(this.pack.xml('word/settings.xml')?.documentElement ?? null, 'displayBackgroundShape')) ? '#' + c : null }
  /** Whether a paragraph stays together, or on one page with the next one. */
  holds(a: ParaAttrs, what: 'keepNext' | 'keepLines'): boolean {
    const own = flag(kid(a.x === null ? null : kid(this.raws[a.x], 'pPr'), what))
    if (own !== null) return own
    for (let id: string | null = a.style || this.normal, i = 0; id && i < 20; i++) { const e: Element | undefined = this.styleEl.get(id), v = flag(kid(kid(e ?? null, 'pPr'), what)); if (v !== null) return v; id = att(kid(e, 'basedOn'), 'val') }
    return what === 'keepNext' && /^Heading/.test(a.style) && !this.styleEl.has(a.style)
  }

  // ---- reading

  private readTheme() {
    const p = [...this.rels.values()].find((r) => r.type === 'theme')
    const t = p && this.pack.xml(p.target)
    if (!t) return
    for (const e of kids(deep(t.documentElement, 'clrScheme')[0])) this.theme[e.localName] = '#' + (att(e.firstElementChild, 'lastClr') ?? att(e.firstElementChild, 'val') ?? '000000').toLowerCase()
    this.theme.major = att(kid(deep(t.documentElement, 'majorFont')[0], 'latin'), 'typeface') ?? ''
    this.theme.minor = att(kid(deep(t.documentElement, 'minorFont')[0], 'latin'), 'typeface') ?? ''
  }
  private readStyles() {
    const d = this.pack.xml('word/styles.xml')
    if (!d) return
    const def = kid(d.documentElement, 'docDefaults')
    this.base = strip(this.fmt(kid(kid(def, 'rPrDefault'), 'rPr')))
    this.basePara = strip(this.para(kid(kid(def, 'pPrDefault'), 'pPr')))
    const raw = new Map<string, Element>()
    for (const e of kids(d.documentElement)) if (e.localName === 'style') {
      const id = att(e, 'styleId') ?? ''
      raw.set(id, e); this.styleEl.set(id, e)
      if (att(e, 'type') === 'paragraph' && on(att(e, 'default'))) this.normal = id
    }
    const make = (id: string, depth = 0): Style | null => {
      const e = raw.get(id)
      if (!e || depth > 20) return null
      const old = this.styles.get(id)
      if (old) return old
      const based = att(kid(e, 'basedOn'), 'val'), up = based ? make(based, depth + 1) : null
      const s: Style = { id, name: att(kid(e, 'name'), 'val') ?? id, based, kind: att(e, 'type') ?? '', para: { ...up?.para, ...strip(this.para(kid(e, 'pPr'))) }, fmt: { ...up?.fmt, ...strip(this.fmt(kid(e, 'rPr'))) }, css: '' }
      if (up?.para.deco && s.para.deco !== up.para.deco) s.para.deco = up.para.deco + (s.para.deco ?? '')
      if (up?.fmt.more && s.fmt.more !== up.fmt.more) s.fmt.more = up.fmt.more + (s.fmt.more ?? '')
      s.css = paraCss({ ...this.basePara, ...s.para }) + fmtCss({ ...s.fmt, u: s.fmt.u ?? null, hl: null })
      this.styles.set(id, s)
      return s
    }
    for (const id of raw.keys()) make(id)
  }
  private readNumbers() {
    const d = this.pack.xml('word/numbering.xml')
    if (!d) return
    const abs = new Map<string, Level[]>()
    const level = (l: Element): Level => { const i = kid(kid(l, 'pPr'), 'ind'); return { fmt: att(kid(l, 'numFmt'), 'val') ?? 'decimal', text: att(kid(l, 'lvlText'), 'val') ?? '', start: +(att(kid(l, 'start'), 'val') ?? 1), left: tw(att(i, 'left') ?? att(i, 'start')) ?? 0, hang: tw(att(i, 'hanging')) ?? 0 } }
    for (const e of kids(d.documentElement)) {
      if (e.localName === 'abstractNum') abs.set(att(e, 'abstractNumId')!, kids(e).filter((l) => l.localName === 'lvl').map(level))
      if (e.localName === 'num') {
        const ls = [...(abs.get(att(kid(e, 'abstractNumId'), 'val') ?? '') ?? [])]
        for (const o of kids(e)) if (o.localName === 'lvlOverride') { const i = +(att(o, 'ilvl') ?? 0), l = kid(o, 'lvl'), s = att(kid(o, 'startOverride'), 'val'); if (l) ls[i] = level(l); if (s && ls[i]) ls[i] = { ...ls[i], start: +s } }
        this.nums.set(att(e, 'numId')!, ls)
      }
    }
  }
  private readPaper() {
    const s = kid(this.end, 'pgSz'), m = kid(this.end, 'pgMar')
    const p = this.paper
    p.w = tw(att(s, 'w')) ?? p.w; p.h = tw(att(s, 'h')) ?? p.h
    for (const k of ['top', 'right', 'bottom', 'left'] as const) p[k] = Math.abs(tw(att(m, k)) ?? p[k])
  }
  setPaper(p: Partial<Paper>) {
    const old = { ...this.paper }
    Object.assign(this.paper, p)
    if (!this.end) { this.end = this.el('sectPr'); this.body.append(this.end) }
    const s = kid(this.end, 'pgSz') ?? this.el('pgSz'), m = kid(this.end, 'pgMar') ?? this.el('pgMar', { header: '720', footer: '720', gutter: '0' })
    this.set(s, { w: String(Math.round(this.paper.w * 20)), h: String(Math.round(this.paper.h * 20)), orient: this.paper.w > this.paper.h ? 'landscape' : 'portrait' })
    this.set(m, Object.fromEntries((['top', 'right', 'bottom', 'left'] as const).map((k) => [k, String(Math.round(this.paper[k] * 20))])))
    if (!s.parentNode) place(this.end, s, SECT)
    if (!m.parentNode) place(this.end, m, SECT)
    // Sections that had the same paper keep having the same paper.
    for (const e of deep(this.body, 'sectPr')) if (e !== this.end && this.raws.includes(e)) { const o = kid(e, 'pgSz'), q = kid(e, 'pgMar'); if (o && Math.abs((tw(att(o, 'w')) ?? 0) - old.w) < 1 && Math.abs((tw(att(o, 'h')) ?? 0) - old.h) < 1) { o.replaceWith(s.cloneNode(true)); const g = m.cloneNode(true) as Element; if (q) { for (const k of ['header', 'footer', 'gutter']) { const v = att(q, k); if (v !== null) this.set(g, { [k]: v }) } q.replaceWith(g) } } }
  }

  /** What a w:pPr says, in the editor's words. */
  para(p: Element | null): ParaAttrs {
    const ind = kid(p, 'ind'), sp = kid(p, 'spacing'), num = kid(p, 'numPr'), jc = att(kid(p, 'jc'), 'val')
    const hang = tw(att(ind, 'hanging')), first = tw(att(ind, 'firstLine')), line = att(sp, 'line'), rule = att(sp, 'lineRule')
    const id = att(kid(num, 'numId'), 'val'), auto = (k: string) => { const v = att(sp, k); return v === null ? null : on(v) }, autob = auto('beforeAutospacing'), autoa = auto('afterAutospacing')
    return {
      style: att(kid(p, 'pStyle'), 'val') ?? '', align: jc === 'both' || jc === 'distribute' ? 'justify' : jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : jc ? 'left' : null,
      left: tw(att(ind, 'left') ?? att(ind, 'start')), right: tw(att(ind, 'right') ?? att(ind, 'end')), first: hang !== null ? -hang : first,
      before: autob ? 14 : tw(att(sp, 'before')), after: autoa ? 14 : tw(att(sp, 'after')), line: line ? (rule === 'exact' || rule === 'atLeast' ? +line / 20 + 'pt' : String(Math.round((+line / 240) * 1000) / 1000)) : null,
      list: id || null, level: +(att(kid(num, 'ilvl'), 'val') ?? 0), checked: null, brk: flag(kid(p, 'pageBreakBefore')) === true, loose: false, src: null, x: null, pm: null, chg: null, sect: null,
      deco: paraDeco(p) || null, least: line ? rule === 'atLeast' : null, tight: flag(kid(p, 'contextualSpacing')), autob, autoa, box: null,
    }
  }
  /** What a w:rPr says. */
  fmt(r: Element | null): Fmt {
    if (!r) return { ...PLAIN }
    const f = kid(r, 'rFonts'), c = kid(r, 'color'), u = att(kid(r, 'u'), 'val'), cs = flag(kid(r, 'rtl')) === true || flag(kid(r, 'cs')) === true, sz = (cs && att(kid(r, 'szCs'), 'val')) || att(kid(r, 'sz'), 'val'), sh = att(kid(r, 'shd'), 'fill'), va = att(kid(r, 'vertAlign'), 'val')
    const th = att(f, 'asciiTheme'), tc = att(c, 'themeColor'), cv = att(c, 'val')
    const names: Record<string, string> = { text1: 'dk1', dark1: 'dk1', background1: 'lt1', light1: 'lt1', text2: 'dk2', dark2: 'dk2', background2: 'lt2', light2: 'lt2', hyperlink: 'hlink', followedHyperlink: 'folHlink' }
    return {
      b: flag(cs ? kid(r, 'bCs') ?? null : kid(r, 'b')), i: flag(cs ? kid(r, 'iCs') ?? null : kid(r, 'i')), u: u === null ? null : u !== 'none', s: flag(kid(r, 'strike')),
      color: cv && cv !== 'auto' ? '#' + cv.toLowerCase() : tc ? this.theme[names[tc] ?? tc] ?? null : null,
      font: (th && (th.startsWith('major') ? this.theme.major : this.theme.minor)) || (cs && att(f, 'cs')) || att(f, 'ascii') || att(f, 'hAnsi') || null,
      size: sz ? +sz / 2 : null, hl: HILITE[att(kid(r, 'highlight'), 'val') ?? ''] ?? (sh && /^[0-9a-f]{6}$/i.test(sh) ? '#' + sh.toLowerCase() : null),
      va: va === 'superscript' ? 'super' : va === 'subscript' ? 'sub' : null, caps: flag(kid(r, 'caps')), code: null, x: null, more: runDeco(r),
    }
  }

  private block(e: Element, top: boolean, box: string | null = null): Node[] {
    // A form control or another wrapper is no thing of its own here. What is in it knows it, and is written back into it.
    const inside = wrapped(e)
    if (inside && inside.length && inside.every((b) => /^(p|tbl|sdt|customXml|bookmarkStart|bookmarkEnd|proofErr|commentRangeStart|commentRangeEnd)$/.test(b.localName))) { const id = this.raw(e); return inside.flatMap((b) => this.block(b, top, box === null ? String(id) : `${box}/${id}`)) }
    if (/^commentRange(Start|End)$/.test(e.localName)) { const was = this.home; this.home = null; this.range(e, null); this.home = was; return [] }
    const src = top ? this.next++ : null
    if (top) this.home = src
    let n: Node | null = null
    if (e.localName === 'p') n = this.paragraph(e, src)
    else if (e.localName === 'tbl') n = this.table(e, src)
    if (!n) {
      const text = deep(e, 'p').map((p) => deep(p, 't').map((t) => t.textContent).join('')).join('\n').trim()
      const label = e.localName === 'sdt' ? 'Content control' : /^(bookmark|proof|perm|comment|move)/.test(e.localName) ? '' : 'Something Vein keeps as it is'
      for (const c of deep(e, 'commentReference')) this.buried.add(att(c, 'id') ?? '')
      n = schema.nodes.kept.create({ label, text, x: this.raw(e), src })
    }
    if (box !== null) n = n.type.create({ ...n.attrs, box }, n.content)
    if (src !== null) this.first.set(src, n)
    return [n]
  }
  private paragraph(e: Element, src: number | null): Node {
    const pPr = kid(e, 'pPr')
    const out: Node[] = []
    this.inlines(kids(e).filter((c) => c !== pPr), [], out)
    const s = src === null ? null : kid(pPr, 'sectPr'), rp = kid(pPr, 'rPr'), pm = kid(rp, 'ins') ?? kid(rp, 'del') ?? kid(rp, 'moveTo') ?? kid(rp, 'moveFrom'), c = kid(pPr, 'pPrChange')
    return schema.nodes.paragraph.create({
      ...this.para(pPr), src, x: this.raw(e), sect: s ? this.raw(s) : null,
      pm: pm ? { kind: /^(ins|moveTo)$/.test(pm.localName) ? 'ins' : 'del', ...whoOf(pm) } : null,
      chg: c ? { ...whoOf(c), was: layoutOf(this.para(kid(c, 'pPr'))), x: this.raw(c) } : null,
    }, out)
  }
  /** Pieces side by side. A page number is five of them in the file and one thing on the page. */
  private inlines(all: Element[], marks: readonly Mark[], out: Node[]) {
    for (let i = 0; i < all.length; i++) {
      const char = (e: Element | undefined) => (e?.localName === 'r' && kids(e).every((c) => /^(rPr|fldChar)$/.test(c.localName)) ? att(kid(e, 'fldChar'), 'fldCharType') : null)
      if (char(all[i]) === 'begin') {
        let j = i + 1, instr = '', text = '', part = 0, look: Element | null = null
        for (; j < all.length && all[j].localName === 'r'; j++) {
          const c = char(all[j])
          if (c === 'separate') part = 1; else if (c === 'end') { part = 2; break } else if (c) break
          else for (const t of kids(all[j])) if (t.localName === 'instrText') instr += t.textContent; else if (t.localName === 't' && part === 1) { text += t.textContent; look ??= all[j] } else if (t.localName !== 'rPr' && t.localName !== 'lastRenderedPageBreak') part = 9
          if (part === 9) break
        }
        if (part === 2 && FIELD.test(instr)) { this.field(instr, text, kid(look ?? all[i], 'rPr'), marks, out); i = j; continue }
      }
      if (all[i].localName === 'fldSimple' && FIELD.test(att(all[i], 'instr') ?? '') && kids(all[i]).every((r) => r.localName === 'r')) { this.field(att(all[i], 'instr')!, all[i].textContent ?? '', kid(kid(all[i], 'r'), 'rPr'), marks, out); continue }
      this.inline(all[i], marks, out)
    }
  }
  private field(instr: string, text: string, rPr: Element | null, marks: readonly Mark[], out: Node[]) { this.put(out, schema.nodes.bit.create({ field: instr.trim(), label: text || '1' }, null, this.look(rPr, marks))) }
  private keep(e: Element, label: string, marks: readonly Mark[], out: Node[], pic: number | null = null, math: string | null = null, foot: string | null = null) {
    for (const c of deep(e, 'commentReference')) this.buried.add(att(c, 'id') ?? '')
    this.put(out, schema.nodes.bit.create({ label, x: this.raw(e), pic, math, foot }, null, marks))
  }
  private inline(e: Element, marks: readonly Mark[], out: Node[]) {
    const t = e.localName
    if (this.range(e, out)) return
    if (t === 'r') return this.run(e, marks, out)
    if (t === 'hyperlink') {
      const r = this.rels.get(att(e, 'id') ?? ''), a = att(e, 'anchor')
      const m = schema.marks.link.create({ href: r?.target ?? (a ? '#' + a : ''), x: this.raw(e) })
      this.inlines(kids(e), m.addToSet(marks), out)
      return
    }
    if (/^(ins|del|moveTo|moveFrom)$/.test(t)) { this.inlines(kids(e), schema.marks[t === 'ins' || t === 'moveTo' ? 'ins' : 'del'].create({ ...whoOf(e), x: this.raw(e) }).addToSet(marks), out); return }
    if (t === 'proofErr') return
    const inside = wrapped(e) ?? (/^(smartTag|fldSimple|bdo|dir)$/.test(t) ? kids(e).filter((c) => !/Pr$/.test(c.localName)) : null)
    if (inside?.length) { this.inlines(inside, schema.marks.ctl.create({ x: this.raw(e), kind: kid(kid(e, 'sdtPr'), 'checkbox') ? 'check' : t === 'sdt' ? 'field' : '' }).addToSet(marks), out); return }
    const words = e.localName === 'oMath' || e.localName === 'oMathPara' || t === 'fldSimple' || t === 'sdt' || t === 'smartTag' ? e.textContent?.trim() ?? '' : ''
    this.keep(e, words, marks, out, null, /^oMath/.test(t) && words ? new XMLSerializer().serializeToString(formula(e)) : null)
  }
  private styled(rPr: Element | null): Fmt {
    // A character style shows through, and the raw run still says where the look came from.
    const f = { ...this.fmt(rPr), x: rPr ? this.raw(rPr) : null }, rs = att(kid(rPr, 'rStyle'), 'val')
    if (rs) for (const [k, v] of Object.entries(this.styles.get(rs)?.fmt ?? {})) if (f[k as keyof Fmt] === null) (f as Record<string, unknown>)[k] = v
    return f
  }
  private look(rPr: Element | null, marks: readonly Mark[]): readonly Mark[] {
    const m = setFmt(marks, this.styled(rPr)), c = kid(rPr, 'rPrChange')
    return c ? schema.marks.chg.create({ ...whoOf(c), was: this.styled(kid(c, 'rPr')), x: this.raw(c) }).addToSet(m) : m
  }
  private run(e: Element, marks: readonly Mark[], out: Node[]) {
    const rPr = kid(e, 'rPr'), m = this.look(rPr, marks)
    for (const c of kids(e)) {
      const t = c.localName
      if (c === rPr || t === 'lastRenderedPageBreak') continue
      if (t === 't' || t === 'delText') { if (c.textContent) this.put(out, schema.text(c.textContent, m)) }
      else if (t === 'tab') this.put(out, schema.text('\t', m))
      else if (t === 'noBreakHyphen') this.put(out, schema.text('\u2011', m))
      else if (t === 'ptab') this.put(out, schema.text('\t', schema.marks.ptab.create({ to: att(c, 'alignment') ?? 'left', x: this.raw(c) }).addToSet(m)))
      else if (t === 'softHyphen') this.put(out, schema.text('\u00ad', m))
      else if (t === 'cr' || (t === 'br' && (att(c, 'type') ?? 'textWrapping') === 'textWrapping')) this.put(out, schema.nodes.br.create(null, null, m))
      else if (t === 'br' && att(c, 'type') === 'page') this.put(out, schema.nodes.newpage.create(null, null, m))
      else if (t === 'br' && att(c, 'type') === 'column') this.put(out, schema.nodes.newpage.create({ col: true }, null, m))
      else if (t === 'drawing' && this.picture(c, m, out)) continue
      else {
        // The piece alone, still inside a run, so it can go back anywhere.
        const alone = e.cloneNode(false) as Element
        if (rPr) alone.append(rPr.cloneNode(true))
        alone.append(c.cloneNode(true))
        const form = t === 'fldChar' ? kid(c, 'ffData') : null
        if (form && (kid(form, 'checkBox') || kid(form, 'ddList'))) { this.keep(alone, sayForm(form), m, out); continue }
        if (t === 'ruby') { const say = (q: Element | null) => kids(q).map((r) => r.textContent).join(''), b = say(kid(c, 'rubyBase')); this.keep(alone, b, this.look(kid(kid(kid(c, 'rubyBase'), 'r'), 'rPr'), marks), out, null, `<ruby>${tidy(b)}<rt>${tidy(say(kid(c, 'rt')))}</rt></ruby>`); continue }
        const label = t === 'drawing' || t === 'AlternateContent' || t === 'pict' ? (deep(c, 'chart').length ? 'Chart' : 'Shape') : t === 'sym' ? '•' : t === 'object' ? 'Object' : ''
        if (/^(foot|end)noteReference$/.test(t)) { const f = t[0] + (att(c, 'id') ?? ''); this.keep(alone, on(att(c, 'customMarkFollows')) ? '' : '1', m, out, null, null, on(att(c, 'customMarkFollows')) ? f + '!' : f); continue }
        if (/^(foot|end)noteRef$/.test(t)) { this.keep(alone, '1', m, out, null, null, 'no'); continue }
        const see = /^(drawing|AlternateContent|pict|object)$/.test(t) ? this.art.draw(c, this.part) : null
        if (see) this.keep(alone, see.label, m, out, DRAWN.push(see) - 1); else this.keep(alone, label, marks, out)
      }
    }
  }
  private picture(d: Element, m: readonly Mark[], out: Node[]): boolean {
    const blip = deep(d, 'blip')[0], r = this.rels.get(att(blip, 'embed') ?? '')
    if (!r || r.outside || !this.pack.has(r.target) || deep(d, 'wgp').length || deep(d, 'blip').length > 1) return false
    if (!this.pics.has(r.target)) this.pics.set(r.target, shown(this.pack.files[r.target], r.target))
    if (!this.pics.get(r.target)) return false
    // A picture that is cut, turned, framed or not among the letters is drawn as Word has it.
    const top = kids(d)[0], sp = deep(d, 'spPr')[0], xf = kid(sp, 'xfrm'), plain = top?.localName !== 'anchor' && !deep(d, 'srcRect').some((c) => c.attributes.length) && !['rot', 'flipH', 'flipV'].some((k) => att(xf, k)) && /^(rect|)$/.test(att(kid(sp, 'prstGeom'), 'prst') ?? '') && !kid(sp, 'custGeom') && !kids(kid(sp, 'ln')).some((k) => /Fill$/.test(k.localName) && k.localName !== 'noFill') && !kids(kid(sp, 'effectLst')).length, see = plain ? null : this.art.draw(d, this.part)
    const x = deep(d, 'extent')[0]
    this.put(out, schema.nodes.image.create({ src: this.pics.get(r.target), w: Math.round(+(att(x, 'cx') ?? 0) / 9525) || null, h: Math.round(+(att(x, 'cy') ?? 0) / 9525) || null, alt: att(deep(d, 'docPr')[0], 'descr') ?? '', x: this.raw(d), pic: see ? DRAWN.push(see) - 1 : null }, null, m))
    return true
  }
  private table(e: Element, src: number | null): Node | null {
    const grid = kids(kid(e, 'tblGrid')).map((g) => tw(att(g, 'w')) ?? 0)
    if (!deep(e, 'tr').length || kids(e).some((r) => !/^(tr|tblPr|tblGrid|bookmarkStart|bookmarkEnd|tblPrEx|sdt|customXml|proofErr)$/.test(r.localName))) return null
    const list = unwrapped(kids(e), (x) => this.raw(x)).filter((r) => r.e.localName === 'tr'), rows = list.map((r) => r.e)
    if (!rows.length) return null
    const look = new TableLook(e, (id) => this.styleEl.get(id)), inner = this.inTable(e), mar = look.prop('tblCellMar')
    // A table without a grid of its own takes the widths of its cells.
    if (!grid.length) for (const c of kids(rows[0]).filter((k) => k.localName === 'tc')) for (let i = 0, n = +(att(kid(kid(c, 'tcPr'), 'gridSpan'), 'val') ?? 1); i < n; i++) grid.push((tw(att(kid(kid(c, 'tcPr'), 'tcW'), 'w')) ?? 0) / n)
    // Where each column's running merge began.
    const open: ({ attrs: Record<string, unknown>; rows: number } | null)[] = []
    type Cell = { at: number; attrs: Record<string, unknown>; body: Node[] }
    const table: { row: Element; cells: Cell[] }[] = []
    const count = rows.length, ends: number[] = []
    const gap = (at: number, span: number): Cell => { const w = grid.slice(at, at + span); return { at, attrs: { colspan: span, gap: true, colwidth: w.length === span && w.every(Boolean) ? w.map((n) => Math.round(n / 0.75)) : null }, body: [schema.nodes.paragraph.create()] } }
    for (const [ri, row] of rows.entries()) {
      const cells: Cell[] = []
      let col = +(att(kid(kid(row, 'trPr'), 'gridBefore'), 'val') ?? 0)
      if (col) cells.push(gap(0, col))
      for (const { e: c, box } of unwrapped(kids(row), (x) => this.raw(x))) {
        if (c.localName !== 'tc') continue
        const p = kid(c, 'tcPr'), span = +(att(kid(p, 'gridSpan'), 'val') ?? 1), v = kid(p, 'vMerge'), more = v && att(v, 'val') !== 'restart'
        if (more && open[col]) { (open[col]!.attrs.rowspan as number)++; col += span; continue }
        const fill = shade(kid(p, 'shd')), w = grid.slice(col, col + span)
        const attrs: Record<string, unknown> = { colspan: span, rowspan: 1, colwidth: w.length === span && w.every(Boolean) ? w.map((n) => Math.round(n / 0.75)) : null, fill, box, edge: inner + this.cellCss(look, e, p, mar, ri, col, count, grid.length, span), x: this.raw(c) }
        for (let i = 0; i < span; i++) open[col + i] = null
        open[col] = v ? { attrs, rows: 1 } : null
        const body = kids(c).filter((b) => b.localName !== 'tcPr').flatMap((b) => this.block(b, false))
        cells.push({ at: col, attrs, body: body.length ? body : [schema.nodes.paragraph.create()] })
        col += span
      }
      table.push({ row, cells }); ends.push(col)
    }
    if (table.some((r) => !r.cells.length)) return null
    // A row may start later or end sooner than the others. The empty place counts as a cell here, and not in the file.
    const wide = Math.max(...ends)
    table.forEach((r, i) => { if (ends[i] < wide) r.cells.push(gap(ends[i], wide - ends[i])) })
    const css = this.tableCss(e, look, grid.reduce((a, b) => a + b, 0)), high = (r: Element) => { const h = kid(kid(r, 'trPr'), 'trHeight'); return h && att(h, 'hRule') !== 'auto' ? tw(att(h, 'val')) : null }
    return schema.nodes.table.create({ src, x: this.raw(e), css }, table.map((r, i) => schema.nodes.table_row.create({ x: this.raw(r.row), pm: this.rowMark(r.row), box: list[i].box, high: high(r.row) }, r.cells.map((c) => schema.nodes.table_cell.create(c.attrs, c.body)))))
  }
  private rowMark(r: Element): Trace | null { const p = kid(r, 'trPr'), e = kid(p, 'ins') ?? kid(p, 'del'); return e ? { kind: e.localName as 'ins' | 'del', ...whoOf(e) } : null }
  /** Lines, ground, letters and room of a cell: what the table's style says, then the table, then the cell. */
  private cellCss(look: TableLook, tbl: Element, own: Element | null, mar: Element | null, r: number, c: number, R: number, C: number, span: number): string {
    const parts = look.parts(r, c, R, C), all = kid(kid(tbl, 'tblPr'), 'tblBorders'), last = c + span >= C, side = (b: Element | null, n: string) => kid(b, n) ?? (n === 'left' ? kid(b, 'start') : n === 'right' ? kid(b, 'end') : null)
    let s = '', bg: string | null = null, ink = ''
    for (const n of ['top', 'bottom', 'left', 'right']) {
      const inner = n === 'top' || n === 'bottom' ? 'insideH' : 'insideV', outer = n === 'top' ? r === 0 : n === 'bottom' ? r === R - 1 : n === 'left' ? c === 0 : last
      let e: Element | null = null
      for (const { part, el } of parts) {
        const b = part === 'wholeTable' ? kid(kid(el, 'tblPr'), 'tblBorders') : kid(kid(el, 'tcPr'), 'tcBorders') ?? kid(kid(el, 'tblPr'), 'tblBorders')
        // For a part of the table its own edge is the outer one.
        const edge = part === 'wholeTable' ? outer : outer || (/Row$|Horz$/.test(part) && inner === 'insideH') || (/Col$|Vert$/.test(part) && inner === 'insideV') || /Cell$/.test(part)
        e = side(b, edge ? n : inner) ?? e
        if (part === 'wholeTable') e = side(kid(kid(el, 'tcPr'), 'tcBorders'), n) ?? e
      }
      e = side(all, outer ? n : inner) ?? e; e = side(kid(own, 'tcBorders'), n) ?? e
      s += `border-${n}:${e ? edge(e) : 'none'};`
    }
    let f: Partial<Fmt> = {}
    for (const { el } of parts) { bg = shade(kid(kid(el, 'tcPr'), 'shd')) ?? bg; f = { ...f, ...strip(this.fmt(kid(el, 'rPr'))) } }
    if (f.color) ink = f.color; else if (bg && dark(bg)) ink = 'var(--auto,#fff)'
    const { color: _c, ...rest } = f; void _c
    // The letters of a paragraph without a style of its own follow the table's.
    if (Object.keys(rest).length) s += fmtCss(rest) + (f.size ? `--ts:${f.size}pt;` : '') + (f.font ? `--tf:"${f.font.replace(/["\\;{}<>]/g, '')}";` : '')
    if (bg) s += `background-color:${bg};`
    if (ink) s += `color:${ink};`
    const m = kid(own, 'tcMar'), pad = (n: string, d: number) => tw(att(side(m, n) ?? side(mar, n), 'w')) ?? d
    s += `padding:${pad('top', 0)}pt ${pad('right', 5.4)}pt ${pad('bottom', 0)}pt ${pad('left', 5.4)}pt;`
    const v = parts.reduce<string | null>((q, { el }) => att(kid(kid(el, 'tcPr'), 'vAlign'), 'val') ?? q, null), va = att(kid(own, 'vAlign'), 'val') ?? v, d = att(kid(own, 'textDirection'), 'val')
    if (va && va !== 'top') s += `vertical-align:${va === 'bottom' ? 'bottom' : 'middle'};`
    if (d && /^(btLr|tbRl|tbRlV|tbLrV)$/.test(d)) s += `writing-mode:${d === 'btLr' ? 'sideways-lr' : d === 'tbLrV' ? 'vertical-lr' : 'vertical-rl'};`
    return s
  }
  /** Where a table stands between the margins. */
  private tableCss(e: Element, look: TableLook, wide: number): string {
    const jc = att(look.prop('jc'), 'val') ?? 'left', ind = look.prop('tblInd'), rtl = flag(kid(kid(e, 'tblPr'), 'bidiVisual')) === true, side = rtl ? 'right' : 'left', f = kid(kid(e, 'tblPr'), 'tblpPr'), room = this.paper.w - this.paper.left - this.paper.right
    // Until Word 2013 the words of the first column stood at the margin, and the line left of them outside of it.
    const out = this.old ? tw(att(kid(look.prop('tblCellMar'), 'left') ?? kid(look.prop('tblCellMar'), 'start'), 'w')) ?? 5.4 : 0, t = att(ind, 'type') ?? 'dxa'
    let s = rtl ? 'direction:rtl;' : ''
    if (f) {
      // A table that stands at a place of its own has the words beside it when there is room, and below it when not.
      const xs = att(f, 'tblpXSpec'), g = (n: string) => tw(att(f, n)) ?? 0, y = g('tblpY'), from = att(f, 'vertAnchor') ?? 'page'
      if (wide && wide < room * 0.75 && xs !== 'center') { const at = g('tblpX') - (att(f, 'horzAnchor') === 'page' ? this.paper.left : 0), end = /^(right|outside)$/.test(xs ?? '') || (!xs && at + wide / 2 > room / 2); return s + `float:${end ? 'right' : 'left'};margin:${from === 'text' ? Math.max(0, y) : 0}pt ${end ? (xs ? 0 : Math.max(0, room - at - wide)) : g('rightFromText')}pt ${g('bottomFromText')}pt ${end ? g('leftFromText') : xs ? 0 : Math.max(-this.paper.left, at)}pt;` }
      if (from === 'page' && y > 0 && y < this.paper.top) s += `--lift:${y - this.paper.top}pt;`
    }
    if (f) { const x = att(f, 'tblpXSpec'), at = (tw(att(f, 'tblpX')) ?? 0) - (att(f, 'horzAnchor') === 'page' ? this.paper.left : 0); s += x === 'center' ? 'margin-left:auto;margin-right:auto;' : /^(right|outside)$/.test(x ?? '') ? 'margin-left:auto;' : `margin-left:${Math.max(-this.paper.left, x ? 0 : at)}pt;` }
    else if (jc === 'center') s += wide > room ? `margin-left:${(room - wide) / 2}pt;` : 'margin-left:auto;margin-right:auto;'
    else if (/^(right|end)$/.test(jc)) s += `margin-${side}:auto;margin-${rtl ? 'left' : 'right'}:0;`
    else s += `margin-${side}:${(t === 'dxa' ? tw(att(ind, 'w')) ?? 0 : 0) - out}pt;${rtl ? 'margin-left:auto;' : ''}`
    return s
  }
  /** Made for a Word from before 2013. */
  private old = true

  // ---- writing

  private el(name: string, at: Record<string, string> = {}, ...in_: Element[]): Element { const e = this.xml.createElementNS(NS.w, 'w:' + name); this.set(e, at); e.append(...in_); return e }
  private set(e: Element, at: Record<string, string>) { for (const [k, v] of Object.entries(at)) e.setAttributeNS(NS.w, 'w:' + k, v) }

  save(doc: Node): Bytes {
    // What the person made since opening needs parts of its own, once.
    const before = new Map(Object.entries(this.pack.files)), order = [...this.pack.order]
    const lists = new Map<string, string>()
    const body = this.body.cloneNode(false) as Element, notes = (doc.attrs.notes ?? []) as Note[], again = this.plan(doc, notes)
    this.wraps.clear(); const put = this.nest(body)
    doc.forEach((n, _, i) => put(again.has(i) ? this.write(n, lists) : (this.raws[n.attrs.x].cloneNode(true) as Element), n.attrs.box ?? null))
    for (const e of deep(body, 'showingPlcHdr')) { const s = e.parentElement!.parentElement!, was = this.raws.find((q) => q.localName === 'sdt' && att(kid(kid(q, 'sdtPr'), 'id'), 'val') === att(kid(e.parentElement, 'id'), 'val')); if (was && kid(was, 'sdtContent')?.textContent !== kid(s, 'sdtContent')?.textContent) e.remove() }
    for (const e of deep(body, 'checkbox')) { const s = e.parentElement!.parentElement!, t = kid(s, 'sdtContent')?.textContent?.trim() ?? '', c = kid(e, 'checked'), yes = String.fromCodePoint(parseInt(att(kid(e, 'checkedState'), 'val') ?? '2612', 16)), no = String.fromCodePoint(parseInt(att(kid(e, 'uncheckedState'), 'val') ?? '2610', 16)); if (c && (t === yes || t === no)) for (const a of [...c.attributes]) if (a.localName === 'val' && on(a.value) !== (t === yes)) a.value = t === yes ? '1' : '0' }
    if (this.end) body.append(this.end.cloneNode(true))
    const live = new Set(notes.map((n) => n.id))
    for (const old of this.notes) if (!live.has(old.id)) for (const t of ['commentRangeStart', 'commentRangeEnd', 'commentReference']) for (const e of deep(body, t)) if (att(e, 'id') === old.id) { const r = e.parentElement; e.remove(); if (t === 'commentReference' && r?.localName === 'r' && !kids(r).some((c) => c.localName !== 'rPr')) r.remove() }
    this.writeEdges(doc, body, lists); this.writeNotes(notes)
    if (doc.attrs.track !== this.track) this.setting('trackRevisions', doc.attrs.track)
    const x = this.xml.cloneNode(true) as XMLDocument
    kid(x.documentElement, 'body')!.replaceWith(x.importNode(body, true))
    this.pack.put(DOC, x)
    const out = this.pack.pack()
    this.pack.files = Object.fromEntries(before); this.pack.order = order
    return out
  }
  /**
   * Which blocks have to be written anew: those that changed, and those that hold an end of a comment whose other end
   * is in one of them, so that both ends are always written by the same hand.
   */
  private plan(doc: Node, notes: Note[]): Set<number> {
    const again = new Set<number>(), at = new Map<number, number>(), has: Set<string>[] = []
    this.total = new Map(); this.count = new Map(); this.replies = new Map()
    const roots = new Set(notes.filter((n) => !n.parent && !this.buried.has(n.id)).map((n) => n.id))
    for (const n of notes) if (n.parent) this.replies.set(n.parent, [...(this.replies.get(n.parent) ?? []), n.id])
    doc.forEach((n, _, i) => {
      const src = n.attrs.src as number | null, mine = new Set<string>()
      if (src === null || at.has(src) || n.attrs.x === undefined || n.attrs.x === null || !this.first.get(src)?.eq(n)) again.add(i)
      if (src !== null && !at.has(src)) at.set(src, i)
      n.descendants((c) => { if (c.isInline) for (const id of idsOf(c)) if (roots.has(id)) { mine.add(id); this.total.set(id, (this.total.get(id) ?? 0) + 1) } })
      has.push(mine)
    })
    const old = (id: string) => this.notes.filter((n) => n.parent === id).map((n) => n.id).join(), done = new Set<string>()
    const places = (id: string) => [...has.flatMap((s, i) => (s.has(id) ? [i] : [])), ...[...(this.said.get(id) ?? [])].flatMap((s) => (s !== null && at.has(s) ? [at.get(s)!] : []))]
    for (let more = true; more;) {
      more = false
      for (const id of new Set([...roots, ...this.said.keys()])) {
        if (done.has(id) || this.isReply(id) || this.buried.has(id)) continue
        const said = this.said.get(id)
        if (said && ![...said].some((s) => s === null || !at.has(s)) && (this.replies.get(id) ?? []).join() === old(id) && roots.has(id) && !places(id).some((i) => again.has(i))) continue
        done.add(id); more = true
        for (const i of places(id)) again.add(i)
      }
    }
    return again
  }
  private total = new Map<string, number>()
  private count = new Map<string, number>()
  private replies = new Map<string, string[]>()
  private looks = new Map<string, Element>()
  private edge(p: Element, id: string, start: boolean) {
    const look = (k: string) => { const e = this.looks.get(k) ?? this.looks.get(id) ?? [...this.looks.values()][0]; return e ? [this.xml.importNode(e, true)] : this.styleEl.has('CommentReference') ? [this.el('rPr', {}, this.el('rStyle', { val: 'CommentReference' }))] : [] }
    for (const k of [id, ...(this.replies.get(id) ?? [])]) if (start) p.append(this.el('commentRangeStart', { id: k })); else p.append(this.el('commentRangeEnd', { id: k }), this.el('r', {}, ...look(k), this.el('commentReference', { id: k })))
  }
  private setting(name: string, yes: boolean) {
    const p = this.byType('settings') ?? 'word/settings.xml'
    if (!this.pack.has(p)) { this.pack.put(p, `<w:settings xmlns:w="${NS.w}"/>`); this.pack.declare({ part: p }, TYPE + 'settings+xml'); this.pack.link(DOC, 'settings', 'settings.xml') }
    const d = this.pack.xml(p)!
    kid(d.documentElement, name)?.remove()
    if (yes) place(d.documentElement, d.createElementNS(NS.w, 'w:' + name), SETTINGS)
    this.pack.put(p, d)
  }
  private writeNotes(notes: Note[]) {
    if (JSON.stringify(notes) === JSON.stringify(this.notes)) return
    let p = this.byType('comments')
    if (!p) { p = 'word/comments.xml'; this.pack.put(p, `<w:comments xmlns:w="${NS.w}"/>`); this.pack.declare({ part: p }, TYPE + 'comments+xml'); this.pack.link(DOC, 'comments', 'comments.xml') }
    const d = this.pack.xml(p)!, root = d.documentElement, codes = new Map<string, string>(), used = new Set<string>()
    ignorable(root, 'w14', W14)
    for (const e of kids(root)) if (e.localName === 'comment') e.remove()
    for (const n of notes) {
      const was = n.x === null ? null : this.notes.find((o) => o.id === n.id), e = was ? (d.importNode(this.raws[n.x!], true) as Element) : d.createElementNS(NS.w, 'w:comment')
      const own = (k: string, v: string) => e.setAttributeNS(NS.w, 'w:' + k, v)
      if (!was) { own('id', n.id); own('author', n.who); if (n.when) own('date', n.when); own('initials', n.who.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 3).toUpperCase()) }
      if (was?.text !== n.text) {
        const look = this.styleEl.has('CommentText')
        e.replaceChildren(...n.text.split('\n').map((line, i) => {
          const q = this.el('p', {}, ...(look ? [this.el('pPr', {}, this.el('pStyle', { val: 'CommentText' }))] : []))
          if (!i) q.append(this.el('r', {}, ...(this.styleEl.has('CommentReference') ? [this.el('rPr', {}, this.el('rStyle', { val: 'CommentReference' }))] : []), this.el('annotationRef')))
          if (line) q.append(this.el('r', {}, this.words('t', clean(line))))
          return d.importNode(q, true)
        }))
      }
      let last = kids(e).filter((c) => c.localName === 'p').at(-1)
      if (!last) { last = d.createElementNS(NS.w, 'w:p'); e.append(last) }
      let code = att(last, 'paraId')
      while (!code || used.has(code)) code = (0x10000000 + Math.floor(Math.random() * 0x6fffffff)).toString(16).toUpperCase()
      used.add(code); last.setAttributeNS(W14, 'w14:paraId', code); codes.set(n.id, code)
      root.append(e)
    }
    this.pack.put(p, d)
    let x = this.byType('commentsExtended')
    if (!x && notes.some((n) => n.parent || n.done)) { x = 'word/commentsExtended.xml'; this.pack.put(x, `<w15:commentsEx xmlns:w15="${W15}"/>`); this.pack.declare({ part: x }, TYPE + 'commentsExtended+xml'); this.pack.link(DOC, 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended', 'commentsExtended.xml') }
    if (x) {
      const q = this.pack.xml(x)!
      q.documentElement.replaceChildren(...notes.map((n) => { const e = q.createElementNS(W15, 'w15:commentEx'); e.setAttributeNS(W15, 'w15:paraId', codes.get(n.id)!); if (n.parent && codes.has(n.parent)) e.setAttributeNS(W15, 'w15:paraIdParent', codes.get(n.parent)!); e.setAttributeNS(W15, 'w15:done', n.done ? '1' : '0'); return e }))
      this.pack.put(x, q)
    }
    // What newer Words keep beside each comment goes when the comment does.
    const ids = this.byType('commentsIds'), far = this.byType('commentsExtensible'), dead = new Set<string>()
    if (ids) { const q = this.pack.xml(ids)!; for (const e of kids(q.documentElement)) if (!used.has(att(e, 'paraId') ?? '')) { dead.add(att(e, 'durableId') ?? ''); e.remove() } this.pack.put(ids, q) }
    if (far && dead.size) { const q = this.pack.xml(far)!; for (const e of kids(q.documentElement)) if (dead.has(att(e, 'durableId') ?? '-')) e.remove(); this.pack.put(far, q) }
  }
  private writeEdges(doc: Node, body: Element, lists: Map<string, string>) {
    const now = (doc.attrs.edges ?? this.margins) as Edges
    if (JSON.stringify(now) === JSON.stringify(this.margins)) return
    for (const [part, i] of Object.entries(now.text)) {
      if (this.margins.text[part] === i) continue
      if (part.includes('#')) {
        const [p, id] = part.split('#'); this.noteFile(p); const d = this.pack.xml(p)!, e = kids(d.documentElement).find((q) => att(q, 'id') === id && !/separator/i.test(att(q, 'type') ?? ''))
        if (!e) { const n = d.createElementNS(NS.w, p.includes('foot') ? 'w:footnote' : 'w:endnote'); n.setAttributeNS(NS.w, 'w:id', id); d.documentElement.append(n) }
        this.within(p, () => { const box = this.el('x'), put = this.nest(box); this.sides[i].forEach((n) => put(this.write(n, lists), n.attrs.box ?? null)); (e ?? d.documentElement.lastElementChild!).replaceChildren(...kids(box).map((q) => d.importNode(q, true))) })
        this.pack.put(p, d); continue
      }
      const kind = Object.values(now.refs).some((r) => Object.values(r.header).includes(part)) ? 'header' : 'footer', name = kind === 'header' ? 'hdr' : 'ftr'
      if (!this.pack.has(part)) { this.pack.put(part, `<w:${name} xmlns:w="${NS.w}" xmlns:r="${NS.r}"/>`); this.pack.declare({ part }, TYPE + kind + '+xml') }
      const d = this.pack.xml(part)!, root = d.documentElement
      this.within(part, () => { const all: Element[] = []; const box = this.el('x'), put = this.nest(box); this.sides[i].forEach((n) => put(this.write(n, lists), n.attrs.box ?? null)); for (const e of kids(box)) all.push(d.importNode(e, true) as Element); root.replaceChildren(...all) })
      this.pack.put(part, d)
    }
    const keys: string[] = []
    doc.forEach((n) => { if (n.attrs.sect !== null && n.attrs.sect !== undefined) keys.push(String(n.attrs.sect)) })
    let end = kids(body).at(-1)
    if (end?.localName !== 'sectPr') { end = this.el('sectPr'); body.append(end) }
    const flat = (e: Element): Element[] => kids(e).flatMap((k) => { const w = wrapped(k); return w ? w.flatMap((b) => (wrapped(b) ? flat({ children: [b] } as unknown as Element) : [b])) : [k] })
    const all = [...flat(body).flatMap((p) => { const s = p.localName === 'p' ? kid(kid(p, 'pPr'), 'sectPr') : null; return s ? [s] : [] }), end]
    for (const [i, key] of [...keys, LAST].entries()) {
      const e = all[i], refs = now.refs[key]
      if (!e || !refs) continue
      if (JSON.stringify(refs) !== JSON.stringify(this.margins.refs[key])) {
        for (const r of kids(e)) if (/^(header|footer)Reference$/.test(r.localName)) r.remove()
        const made: Element[] = []
        for (const kind of ['header', 'footer'] as const) for (const [type, part] of Object.entries(refs[kind])) {
          const id = [...this.pack.rels(DOC)].find(([, r]) => r.target === part)?.[0] ?? this.pack.link(DOC, kind, part.replace(/^word\//, ''))
          const r = this.el(kind + 'Reference', { type }); r.setAttributeNS(NS.r, 'r:id', id); made.push(r)
        }
        e.prepend(...made)
      }
      if (now.first[key] !== (this.margins.first[key] ?? false)) { kid(e, 'titlePg')?.remove(); if (now.first[key]) place(e, this.el('titlePg'), SECT) }
    }
    if (now.even !== this.margins.even) this.setting('evenAndOddHeaders', now.even)
  }
  private traceEl(kind: string, t: { who: string; when: string }, ...in_: Element[]) { return this.el(kind, { id: String(90000 + this.next++), author: t.who || 'Vein', ...(t.when ? { date: t.when } : {}) }, ...in_) }
  private write(n: Node, lists: Map<string, string>): Element {
    if (n.type.name === 'kept') return n.attrs.x === null ? this.el('p') : (this.raws[n.attrs.x].cloneNode(true) as Element)
    if (n.type.name === 'table') return this.writeTable(n, lists)
    if (n.type.name === 'code' || n.type.name === 'rule') { const p = this.el('p'); if (n.textContent) p.append(this.el('r', {}, this.words('t', n.textContent))); return p }
    const old = n.attrs.x === null ? null : this.raws[n.attrs.x]
    const p = old ? (old.cloneNode(false) as Element) : this.el('p')
    const pPr = this.pPr(n.attrs as ParaAttrs, kid(old, 'pPr'), lists)
    if (pPr) p.append(pPr)
    // Neighbouring pieces inside the same link or tracked change share one wrapper.
    let at: Element = p, held: Mark[] = [], way: Element[] = [p]
    // A comment that begins or ends inside a content control does not cut it in two.
    const out = () => { if (held.some((m) => m.type.name === 'ctl')) return at; held = []; way = [p]; return (at = p) }
    n.forEach((c) => {
      const ids = idsOf(c).filter((id) => this.total.has(id))
      const opens = ids.filter((id) => !this.count.get(id))
      for (const id of ids) this.count.set(id, (this.count.get(id) ?? 0) + 1)
            const want = c.marks.filter((m) => /^(ctl|link|ins|del)$/.test(m.type.name)), inside = want.some((m) => m.type.name === 'ctl')
      if (opens.length && !inside) { at = p; held = []; way = [p]; for (const id of opens) this.edge(p, id, true) }
      if (want.length !== held.length || want.some((m, i) => !m.eq(held[i]))) {
        let same = 0; while (same < held.length && same < want.length && want[same].eq(held[same])) same++
        way.length = same + 1; at = way[same]; held = want
        for (const m of want.slice(same)) { const w = m.type.name === 'ctl' ? this.wrap(m.attrs.x) : this.wrapper(m); at.append(w); at = kid(w, 'sdtContent') ?? w; way.push(at) }
      }
      if (opens.length && inside) for (const id of opens) this.edge(at, id, true)
      if (c.attrs.note === undefined || c.attrs.note === null) this.writeInline(c, at, want.some((m) => m.type.name === 'del'))
      const shuts = ids.filter((id) => this.count.get(id) === this.total.get(id))
      if (shuts.length) { const to = out(); for (const id of shuts) this.edge(to, id, false) }
    })
    return p
  }
  /** A wrapper of the file without what was in it. A second one like it has no number of its own. */
  private wrap(x: number): Element {
    const old = this.raws[x], w = old.cloneNode(false) as Element
    for (const c of kids(old)) if (c.localName === 'sdtContent') w.append(c.cloneNode(false)); else if (/Pr$/.test(c.localName)) w.append(c.cloneNode(true))
    if (this.wraps.has(x)) for (const n of ['id', 'paraId']) kid(kid(w, 'sdtPr'), n)?.remove()
    this.wraps.add(x)
    return w
  }
  private wraps = new Set<number>()
  /** Puts things one after the other into `to`, and those that were in a wrapper into it. */
  private nest(to: Element): (e: Element, box: string | null) => void {
    let now: string[] = []; const at = [to]
    return (e, box) => {
      const want = box ? box.split('/') : []; let same = 0
      while (same < now.length && same < want.length && now[same] === want[same]) same++
      at.length = same + 1
      for (const x of want.slice(same)) { const w = this.wrap(+x); at.at(-1)!.append(w); at.push(kid(w, 'sdtContent') ?? w) }
      now = want; at.at(-1)!.append(e)
    }
  }
  private wrapper(m: Mark): Element {
    if (m.attrs.x !== null) { const w = this.raws[m.attrs.x].cloneNode(false) as Element; if (m.type.name !== 'link' || this.sameLink(m)) return w }
    if (m.type.name !== 'link') return this.traceEl(m.type.name, m.attrs as Chg)
    const w = this.el('hyperlink')
    if (m.attrs.href.startsWith('#')) this.set(w, { anchor: m.attrs.href.slice(1) })
    else w.setAttributeNS(NS.r, 'r:id', this.pack.link(this.part, 'hyperlink', m.attrs.href, true))
    return w
  }
  private sameLink(m: Mark) { if (this.rawPart[m.attrs.x] !== this.part) return false; const e = this.raws[m.attrs.x], r = this.rels.get(att(e, 'id') ?? ''), a = att(e, 'anchor'); return m.attrs.href === (r?.target ?? (a ? '#' + a : '')) }
  private words(tag: string, s: string): Element { const t = this.el(tag); t.textContent = s; if (/^\s|\s$/.test(s)) t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve'); return t }
  private writeInline(c: Node, to: Element, gone: boolean) {
    const chg = c.marks.find((m) => m.type.name === 'chg')?.attrs as { who: string; when: string; was: Fmt; x: number | null } | undefined
    if (c.type.name === 'bit') {
      if (c.attrs.field) {
        const run = (e: Element) => { const r = this.el('r'), p = this.rPr(fmtOf(c), chg); if (p) r.append(p); r.append(e); return r }
        to.append(run(this.el('fldChar', { fldCharType: 'begin' })), run(this.words(gone ? 'delInstrText' : 'instrText', ` ${c.attrs.field} `)), run(this.el('fldChar', { fldCharType: 'separate' })), run(this.words(gone ? 'delText' : 't', c.attrs.label)), run(this.el('fldChar', { fldCharType: 'end' })))
      } else if (c.attrs.x !== null) {
        const e = this.raws[c.attrs.x].cloneNode(true) as Element
        // Something that leans on another part of the file cannot follow a copy into this one.
        if (this.rawPart[c.attrs.x] !== this.part && [...e.querySelectorAll('*')].some((k) => [...k.attributes].some((a) => a.namespaceURI === NS.r))) return
        for (const k of gone ? deep(e, 'instrText') : deep(e, 'delInstrText')) k.replaceWith(this.words(gone ? 'delInstrText' : 'instrText', k.textContent ?? ''))
        to.append(e)
      }
      return
    }
    const r = this.el('r'), rPr = this.rPr(fmtOf(c), chg), far = c.marks.find((m) => m.type.name === 'ptab')
    if (rPr) r.append(rPr)
    if (far && far.attrs.x !== null && c.text === '\t') { r.append(this.raws[far.attrs.x].cloneNode(true)); to.append(r); return }
    if (c.isText) {
      for (const s of c.text!.split(/(\t|\u2011|\u00ad)/)) if (s === '\t') r.append(this.el('tab')); else if (s === '\u2011') r.append(this.el('noBreakHyphen')); else if (s === '\u00ad') r.append(this.el('softHyphen')); else if (s) r.append(this.words(gone ? 'delText' : 't', clean(s)))
    } else if (c.type.name === 'br') r.append(this.el('br'))
    else if (c.type.name === 'newpage') r.append(this.el('br', { type: c.attrs.col ? 'column' : 'page' }))
    else if (c.type.name === 'image') { const d = this.drawing(c); if (d) r.append(d) }
    to.append(r)
  }
  private pPr(a: ParaAttrs, old: Element | null, lists: Map<string, string>): Element | null {
    const was = this.para(old), p = old ? (old.cloneNode(true) as Element) : this.el('pPr')
    for (const k of ['sectPr', 'pPrChange']) kid(p, k)?.remove()
    const put = (e: Element | null, name: string) => { if (e) place(p, e, PPR); else kid(p, name)?.remove() }
    if (a.style !== was.style) put(a.style ? this.el('pStyle', { val: this.styleId(a.style) }) : null, 'pStyle')
    if (a.brk !== was.brk) put(a.brk ? this.el('pageBreakBefore') : null, 'pageBreakBefore')
    if (a.list !== was.list || a.level !== was.level) put(a.list ? this.el('numPr', {}, this.el('ilvl', { val: String(a.level) }), this.el('numId', { val: this.listId(a.list, lists) })) : this.styles.get(a.style)?.para.list ? this.el('numPr', {}, this.el('numId', { val: '0' })) : null, 'numPr')
    if (a.before !== was.before || a.after !== was.after || a.line !== was.line) {
      const e = (kid(p, 'spacing')?.cloneNode(true) as Element) ?? this.el('spacing')
      const one = (k: string, v: number | null) => { if (v === null) e.removeAttributeNS(NS.w, k); else this.set(e, { [k]: String(Math.round(v * 20)) }) }
      if (a.before !== was.before) { e.removeAttributeNS(NS.w, 'beforeAutospacing'); one('before', a.before) }
      if (a.after !== was.after) { e.removeAttributeNS(NS.w, 'afterAutospacing'); one('after', a.after) }
      if (a.line !== was.line) { if (!a.line) { e.removeAttributeNS(NS.w, 'line'); e.removeAttributeNS(NS.w, 'lineRule') } else this.set(e, a.line.endsWith('pt') ? { line: String(Math.round(parseFloat(a.line) * 20)), lineRule: 'exact' } : { line: String(Math.round(parseFloat(a.line) * 240)), lineRule: 'auto' }) }
      put(e.attributes.length ? e : null, 'spacing')
    }
    if (a.left !== was.left || a.right !== was.right || a.first !== was.first) {
      const e = (kid(p, 'ind')?.cloneNode(true) as Element) ?? this.el('ind')
      for (const k of ['left', 'start', 'right', 'end', 'hanging', 'firstLine']) e.removeAttributeNS(NS.w, k)
      const t = (v: number) => String(Math.round(v * 20))
      if (a.left !== null) this.set(e, { left: t(a.left) })
      if (a.right !== null) this.set(e, { right: t(a.right) })
      if (a.first !== null) this.set(e, a.first < 0 ? { hanging: t(-a.first) } : { firstLine: t(a.first) })
      put(e.attributes.length ? e : null, 'ind')
    }
    if (a.align !== was.align) put(a.align ? this.el('jc', { val: a.align === 'justify' ? 'both' : a.align }) : null, 'jc')
    // The mark at the end of the paragraph, the section it closes, and what its layout was.
    const mark = kid(p, 'rPr'), had = kids(mark).find((e) => /^(ins|del|moveTo|moveFrom)$/.test(e.localName))
    if (a.pm ? !had || /^(ins|moveTo)$/.test(had.localName) !== (a.pm.kind === 'ins') || whoOf(had).who !== a.pm.who : had) {
      had?.remove()
      if (a.pm) { const e = this.traceEl(a.pm.kind, a.pm); if (mark) mark.prepend(e); else place(p, this.el('rPr', {}, e), PPR) } else if (mark && !mark.childElementCount) mark.remove()
    }
    if (a.sect !== null) place(p, this.raws[a.sect].cloneNode(true) as Element, PPR)
    if (a.chg) {
      let e = a.chg.x === null ? null : (this.raws[a.chg.x].cloneNode(true) as Element)
      if (!e) {
        const base = (old?.cloneNode(true) as Element) ?? this.el('pPr')
        for (const k of ['rPr', 'sectPr', 'pPrChange']) kid(base, k)?.remove()
        e = this.traceEl('pPrChange', a.chg, this.pPr({ ...(a as ParaAttrs), ...a.chg.was, pm: null, chg: null, sect: null }, base, lists) ?? this.el('pPr'))
      }
      place(p, e, PPR)
    }
    return p.childElementCount ? p : null
  }
  private rPr(f: Fmt, chg?: { who: string; when: string; was: Fmt; x: number | null }): Element | null {
    const old = f.x === null ? null : this.raws[f.x], was = this.fmt(old), p = old ? (old.cloneNode(true) as Element) : this.el('rPr')
    kid(p, 'rPrChange')?.remove()
    const rs = this.styles.get(att(kid(old, 'rStyle'), 'val') ?? '')?.fmt ?? {}
    for (const [k, v] of Object.entries(rs)) if (was[k as keyof Fmt] === null) (was as unknown as Record<string, unknown>)[k] = v
    const put = (e: Element | null, ...names: string[]) => { for (const n of names) kid(p, n)?.remove(); if (e) place(p, e, RPR) }
    const sw = (k: 'b' | 'i' | 's' | 'caps', n: string) => { if (f[k] !== was[k]) put(f[k] === null ? null : f[k] ? this.el(n) : this.el(n, { val: '0' }), n) }
    if (flag(kid(p, 'rtl')) === true || flag(kid(p, 'cs')) === true) { sw('b', 'bCs'); sw('i', 'iCs') } else { sw('b', 'b'); sw('i', 'i') }
    sw('s', 'strike'); sw('caps', 'caps')
    if (f.u !== was.u) put(f.u === null ? null : this.el('u', { val: f.u ? 'single' : 'none' }), 'u')
    if (f.color !== was.color) put(f.color ? this.el('color', { val: f.color.slice(1).toUpperCase() }) : null, 'color')
    const font = f.code && !f.font ? 'Consolas' : f.font
    if (font !== was.font) put(font ? this.el('rFonts', { ascii: font, hAnsi: font, cs: font }) : null, 'rFonts')
    if (f.size !== was.size) { put(f.size ? this.el('sz', { val: String(Math.round(f.size * 2)) }) : null, 'sz'); put(f.size ? this.el('szCs', { val: String(Math.round(f.size * 2)) }) : null, 'szCs') }
    if (f.hl !== was.hl) { const n = Object.entries(HILITE).find(([, v]) => v === f.hl)?.[0]; put(null, 'highlight', 'shd'); if (f.hl) put(n ? this.el('highlight', { val: n }) : this.el('shd', { val: 'clear', color: 'auto', fill: f.hl.slice(1).toUpperCase() })) }
    if (f.va !== was.va) put(f.va ? this.el('vertAlign', { val: f.va === 'super' ? 'superscript' : 'subscript' }) : null, 'vertAlign')
    if (chg) place(p, chg.x !== null ? (this.raws[chg.x].cloneNode(true) as Element) : this.traceEl('rPrChange', chg, this.rPr(chg.was) ?? this.el('rPr')), RPR)
    return p.childElementCount ? p : null
  }
  /** Headings and quotes exist in every new file of Word's, but not in every file. */
  private styleId(id: string): string {
    if (this.styles.has(id)) return id
    const d = this.pack.xml('word/styles.xml'), h = /^Heading(\d)$/.exec(id)
    if (!d || (d.documentElement && kids(d.documentElement).some((s) => att(s, 'styleId') === id))) return id
    const size = h ? [32, 26, 24, 22, 22, 20][+h[1] - 1] : 22
    const s = new DOMParser().parseFromString(`<w:style xmlns:w="${NS.w}" w:type="paragraph" w:styleId="${id}"><w:name w:val="${h ? 'heading ' + h[1] : id}"/>${this.normal ? `<w:basedOn w:val="${this.normal}"/><w:next w:val="${this.normal}"/>` : ''}<w:qFormat/><w:pPr>${h ? `<w:keepNext/><w:spacing w:before="240" w:after="60"/><w:outlineLvl w:val="${+h[1] - 1}"/>` : '<w:ind w:left="720" w:right="720"/>'}</w:pPr><w:rPr>${h ? '<w:b/>' : '<w:i/>'}<w:sz w:val="${size}"/></w:rPr></w:style>`, 'application/xml').documentElement
    d.documentElement.append(d.importNode(s, true)); this.pack.put('word/styles.xml', d)
    return id
  }
  private listId(list: string, made: Map<string, string>): string {
    if (this.nums.has(list) || list === '0') return list
    const old = made.get(list)
    if (old) return old
    const p = 'word/numbering.xml'
    if (!this.pack.has(p)) {
      this.pack.put(p, `<w:numbering xmlns:w="${NS.w}"/>`)
      this.pack.declare({ part: p }, 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml'); this.pack.link(DOC, 'numbering', 'numbering.xml')
    }
    const d = this.pack.xml(p)!, all = kids(d.documentElement)
    const top = (n: string, a: string) => Math.max(0, ...all.filter((e) => e.localName === n).map((e) => +(att(e, a) ?? 0)))
    const abs = top('abstractNum', 'abstractNumId') + 1, id = top('num', 'numId') + 1, bullet = !list.startsWith('number')
    const lv = Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${bullet ? 'bullet' : ['decimal', 'lowerLetter', 'lowerRoman'][i % 3]}"/><w:lvlText w:val="${bullet ? ['•', '○', '▪'][i % 3] : `%${i + 1}.`}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('')
    const f = new DOMParser().parseFromString(`<w:x xmlns:w="${NS.w}"><w:abstractNum w:abstractNumId="${abs}"><w:multiLevelType w:val="hybridMultilevel"/>${lv}</w:abstractNum><w:num w:numId="${id}"><w:abstractNumId w:val="${abs}"/></w:num></w:x>`, 'application/xml').documentElement
    const [a, n] = kids(f).map((e) => d.importNode(e, true))
    const firstNum = all.find((e) => e.localName === 'num'), after = all.find((e) => e.localName === 'numIdMacAtCleanup')
    d.documentElement.insertBefore(a, firstNum ?? after ?? null); d.documentElement.insertBefore(n, after ?? null)
    this.pack.put(p, d); made.set(list, String(id))
    return String(id)
  }
  private drawing(c: Node): Element | null {
    const cx = String(Math.round((c.attrs.w ?? 200) * 9525)), cy = String(Math.round((c.attrs.h ?? 200) * 9525))
    const old = c.attrs.x === null ? null : (this.raws[c.attrs.x].cloneNode(true) as Element)
    if (old && this.rawPart[c.attrs.x] === this.part && c.attrs.src === this.pics.get(this.rels.get(att(deep(old, 'blip')[0], 'embed') ?? '')?.target ?? '')) {
      for (const e of [...deep(old, 'extent'), ...deep(old, 'ext').filter((x) => x.hasAttribute('cx'))]) { e.setAttribute('cx', cx); e.setAttribute('cy', cy) }
      const d = deep(old, 'docPr')[0]; if (d && (c.attrs.alt || d.hasAttribute('descr'))) d.setAttribute('descr', c.attrs.alt)
      return old
    }
    const m = /^data:image\/(\w+)[^,]*;base64,(.*)$/s.exec(c.attrs.src)
    if (!m) return null
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1]
    let n = 1
    while (this.pack.has(`word/media/vein${n}.${ext}`)) n++
    this.pack.put(`word/media/vein${n}.${ext}`, fromBase64(m[2])); this.pack.declare({ ext }, 'image/' + m[1])
    const id = this.pack.link(this.part, 'image', `media/vein${n}.${ext}`)
    if (old) { const b = deep(old, 'blip')[0]; b.setAttributeNS(NS.r, 'r:embed', id); for (const e of [...deep(old, 'extent'), ...deep(old, 'ext').filter((x) => x.hasAttribute('cx'))]) { e.setAttribute('cx', cx); e.setAttribute('cy', cy) } deep(old, 'srcRect')[0]?.remove(); return old }
    const num = 7000 + n, alt = c.attrs.alt.replace(/[<>&"]/g, '')
    const d = new DOMParser().parseFromString(`<w:drawing xmlns:w="${NS.w}" xmlns:wp="${NS.wp}" xmlns:a="${NS.a}" xmlns:pic="${NS.pic}" xmlns:r="${NS.r}"><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${num}" name="Picture ${n}" descr="${alt}"/><a:graphic><a:graphicData uri="${NS.pic}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${num}" name="Picture ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`, 'application/xml').documentElement
    return this.xml.importNode(d, true)
  }
  private writeTable(t: Node, lists: Map<string, string>): Element {
    const old = t.attrs.x === null ? null : this.raws[t.attrs.x], out = this.el('tbl'), map = TableMap.get(t)
    const pr = (kid(old, 'tblPr')?.cloneNode(true) as Element) ?? this.el('tblPr', {}, this.el('tblW', { w: '0', type: 'auto' }), this.el('tblBorders', {}, ...['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((n) => this.el(n, { val: 'single', sz: '4', space: '0', color: 'auto' }))))
    const width: number[] = Array(map.width).fill(0)
    t.descendants((n, pos) => {
      if (n.type.spec.tableRole !== 'cell' && n.type.spec.tableRole !== 'header_cell') return n.type.name === 'table_row'
      const r = map.findCell(pos)
      ;(n.attrs.colwidth as number[] | null)?.forEach((w, i) => { if (w) width[r.left + i] = w })
      return false
    })
    const even = (this.paper.w - this.paper.left - this.paper.right) / map.width / 0.75
    out.append(pr, this.el('tblGrid', {}, ...width.map((w) => this.el('gridCol', { w: String(Math.round((w || even) * 15)) }))))
    const rowsIn = this.nest(out)
    for (let r = 0; r < map.height; r++) {
      const row = t.child(r), oldRow = row.attrs.x === null ? null : this.raws[row.attrs.x]
      const tr = oldRow ? (oldRow.cloneNode(false) as Element) : this.el('tr')
      let trPr = kid(oldRow, 'trPr')?.cloneNode(true) as Element | undefined
      const mark = kid(trPr, 'ins') ?? kid(trPr, 'del'), pm = row.attrs.pm as Trace | null
      if (pm ? mark?.localName !== pm.kind || whoOf(mark).who !== pm.who : mark) { mark?.remove(); if (pm) { trPr ??= this.el('trPr'); const e = this.traceEl(pm.kind, pm), c = kid(trPr, 'trPrChange'); if (c) c.before(e); else trPr.append(e) } }
      const cells = this.nest(tr), ex = kid(oldRow, 'tblPrEx'), short: Record<string, number> = {}
      for (let c = 0; c < map.width;) {
        const pos = map.map[r * map.width + c], cell = t.nodeAt(pos)!, rect = map.findCell(pos), side = rect.left === 0 ? 'Before' : rect.right === map.width ? 'After' : ''
        if (cell.attrs.gap && side && rect.bottom - rect.top === 1 && rect.right - rect.left < map.width && cell.childCount === 1 && cell.firstChild!.isTextblock && !cell.firstChild!.childCount) { short[side] = rect.right - rect.left; c = rect.right; continue }
        const oldCell = cell.attrs.x === null ? null : this.raws[cell.attrs.x], isTop = rect.top === r
        const p = (kid(oldCell, 'tcPr')?.cloneNode(true) as Element) ?? this.el('tcPr')
        const w = width.slice(rect.left, rect.right).reduce((a, b) => a + (b || even), 0)
        place(p, this.el('tcW', { w: String(Math.round(w * 15)), type: 'dxa' }), TCPR)
        kid(p, 'gridSpan')?.remove(); kid(p, 'vMerge')?.remove()
        if (rect.right - rect.left > 1) place(p, this.el('gridSpan', { val: String(rect.right - rect.left) }), TCPR)
        if (rect.bottom - rect.top > 1) place(p, isTop ? this.el('vMerge', { val: 'restart' }) : this.el('vMerge'), TCPR)
        const was = shade(kid(p, 'shd'))
        if (cell.attrs.fill !== was) { kid(p, 'shd')?.remove(); if (cell.attrs.fill) place(p, this.el('shd', { val: 'clear', color: 'auto', fill: cell.attrs.fill.slice(1).toUpperCase() }), TCPR) }
        const tc = this.el('tc', {}, p)
        if (isTop) { const put = this.nest(tc); cell.forEach((b) => put(this.write(b, lists), b.attrs.box ?? null)) } else tc.append(this.el('p'))
        if (tc.lastElementChild?.localName !== 'p') tc.append(this.el('p')) // Word calls a cell that ends in a table damaged
        cells(tc, isTop ? cell.attrs.box ?? null : null)
        c = rect.right
      }
      for (const side of ['Before', 'After']) {
        const was = kid(trPr, 'grid' + side), n = short[side] ?? 0
        if (+(att(was, 'val') ?? 0) === n || (side === 'After' && n && oldRow && !was)) continue
        was?.remove(); kid(trPr, 'w' + side)?.remove()
        if (n) (trPr ??= this.el('trPr')).prepend(this.el('grid' + side, { val: String(n) }))
      }
      if (trPr) tr.prepend(trPr)
      if (ex) tr.prepend(ex.cloneNode(true))
      rowsIn(tr, row.attrs.box ?? null)
    }
    return out
  }
}

/** What a content control or a piece of custom XML holds, or null for anything else. */
const wrapped = (e: Element): Element[] | null => (e.localName === 'sdt' ? kids(kid(e, 'sdtContent')) : e.localName === 'customXml' ? kids(e).filter((c) => c.localName !== 'customXmlPr') : null)
/** Rows or cells, whatever they are wrapped in, with the numbers of the wrappers. */
const unwrapped = (all: Element[], raw: (e: Element) => number, box: string | null = null): { e: Element; box: string | null }[] => all.flatMap((e) => { const w = wrapped(e); if (!w) return [{ e, box }]; const id = raw(e); return unwrapped(w, raw, box === null ? String(id) : `${box}/${id}`) })
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.'
/** Fields that are worked out here. Others keep the words they have. */
const FIELD = /^\s*(PAGE|NUMPAGES|SECTIONPAGES|SECTION)\b/
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
const whoOf = (e: Element | null) => ({ who: att(e, 'author') ?? '', when: att(e, 'date') ?? '' })
const wordsOf = (p: Element): string => deep(p, 'r').flatMap((r) => kids(r)).map((c) => (c.localName === 't' ? c.textContent : c.localName === 'tab' ? '\t' : c.localName === 'br' ? ' ' : '')).join('')
const idsOf = (c: Node): string[] => [...c.marks.filter((m) => m.type.name === 'note').map((m) => m.attrs.id as string), ...(c.attrs.note ? [c.attrs.note as string] : [])]
/** Readers that do not know these words may skip them. */
function ignorable(root: Element, prefix: string, uri: string) {
  if (!root.lookupNamespaceURI(prefix)) root.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:' + prefix, uri)
  const list = (root.getAttributeNS(MC, 'Ignorable') ?? '').split(/\s+/).filter(Boolean)
  if (!list.includes(prefix)) root.setAttributeNS(MC, 'mc:Ignorable', [...list, prefix].join(' '))
}
const tw = (v: string | null): number | null => { if (v === null || v === '') return null; const m = /^(-?[\d.]+)(pt|in|cm|mm)?$/.exec(v); if (!m) return null; const n = parseFloat(m[1]); return m[2] === 'pt' ? n : m[2] === 'in' ? n * 72 : m[2] === 'cm' ? n * 28.3465 : m[2] === 'mm' ? n * 2.83465 : n / 20 }
const on = (v: string | null) => v === '1' || v === 'true' || v === 'on'
const ticked = (f: Element | null) => { const c = kid(f, 'checkBox'); return flag(kid(c, 'checked') ?? kid(c, 'default')) === true }
const sayForm = (f: Element) => { const d = kid(f, 'ddList'); return d ? att(kids(d).filter((q) => q.localName === 'listEntry')[+(att(kid(d, 'result') ?? kid(d, 'default'), 'val') ?? 0)] ?? null, 'val') ?? '' : ticked(f) ? '\u2612' : '\u2610' }
const tidy = (s: string) => s.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)
const flag = (e: Element | null): boolean | null => (e ? (att(e, 'val') === null ? true : on(att(e, 'val'))) : null)
function strip<T extends object>(o: T): Partial<T> { return Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== null && !['style', 'src', 'x', 'loose', 'checked'].includes(k) && !(k === 'level' && !v) && !(k === 'brk' && !v))) as Partial<T> }
function edge(e: Element): string { const v = att(e, 'val'); if (!v || v === 'nil' || v === 'none') return 'none'; const c = att(e, 'color'); return `${Math.max(1, Math.round((+(att(e, 'sz') ?? 4) / 8) * 1.33))}px ${v === 'double' ? 'double' : v === 'dotted' ? 'dotted' : v.startsWith('dash') ? 'dashed' : 'solid'} ${c && c !== 'auto' ? '#' + c : 'currentColor'}` }
