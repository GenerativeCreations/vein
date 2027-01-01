/**
 * An edited letter back into the OpenDocument file it came from. What nobody changed is copied as it stood; only
 * what changed is said anew, on top of the styles that were there.
 */
import { strToU8, zipSync, type Zippable } from 'fflate'
import type { Bytes } from './kit'
import { formula } from './maths'
import { att, kid, kids, NS, Package } from './ooxml'
import { get, inch, layoutOut, lettersIn, lettersOut, ODF, PLAINLY, props, pts, rprOf, tw, type Kind, type Props, type Scope } from './odf'
import type { Origin } from './odtin'

const DOC = 'word/document.xml', deep = (e: Element | Document | null, n: string): Element[] => (e ? [...e.getElementsByTagName('*')].filter((x) => x.localName === n) : [])
const val = (e: Element | null) => att(e, 'val'), on = (e: Element | null) => !!e && !/^(0|false|off|none)$/.test(val(e) ?? '1')
const numOf = (e: Element | null | undefined): number => { const v = e?.getAttribute('w:odf') ?? null; return v === null ? -1 : Number(v) }
/** A block says its number on itself, or on its properties. */
const idOf = (b: Element): number => (b.localName === 'p' ? numOf(b) : b.localName === 'tbl' ? numOf(kid(b, 'tblPr')) : b.localName === 'sdt' ? numOf(kid(b, 'sdtPr')) : -1)
const copy = (e: Element): Element => e.cloneNode(true) as Element
const sorted = (o: Props) => JSON.stringify(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)))

/** Bullets that are letters of a font for signs, as signs of their own. */
const MARKS: Record<string, string> = { '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf076': '❖', '\uf0a8': '◻', '\uf071': '❑', '\uf06c': '●', '\uf06e': '■', '\uf06f': '□', '\uf075': '◆', '\uf0e0': '→', '\uf0e8': '➔', '\uf0be': '–', '\uf02d': '−', '\uf0fb': '✗', '\uf0fe': '☑' }

/** One side of the comparison: the Word file as it was made, or as it came out of the editor. */
class Side {
  xml = new Map<string, XMLDocument | null>()
  private relsOf = new Map<string, ReturnType<Package['rels']>>()
  notes = new Map<string, Element>()
  said = new Map<string, Element>()
  more = new Map<string, { up: string | null; done: boolean }>()
  constructor(readonly pack: Package) {
    for (const k of ['footnote', 'endnote']) for (const e of kids(this.part(`word/${k}s.xml`)?.documentElement)) this.notes.set(k + att(e, 'id'), e)
    const keys = new Map<string, string>()
    for (const c of kids(this.part('word/comments.xml')?.documentElement)) { const id = att(c, 'id') ?? ''; this.said.set(id, c); const k = kids(c).filter((p) => p.localName === 'p').at(-1)?.getAttribute('w14:paraId'); if (k) keys.set(k, id) }
    for (const e of kids(this.part('word/commentsExtended.xml')?.documentElement)) { const a = (n: string) => e.getAttribute('w15:' + n), id = keys.get(a('paraId') ?? ''); if (id !== undefined) this.more.set(id, { up: keys.get(a('paraIdParent') ?? '') ?? null, done: a('done') === '1' }) }
  }
  part(p: string): XMLDocument | null { if (!this.xml.has(p)) this.xml.set(p, this.pack.has(p) ? this.pack.xml(p) : null); return this.xml.get(p)! }
  rel(p: string, id: string | null): string { let r = this.relsOf.get(p); if (!r) this.relsOf.set(p, r = this.pack.rels(p)); const t = r.get(id ?? ''); return t ? (t.outside ? '' : '/') + t.target : '' }

  private signs = new WeakMap<Element, string>()
  /** What a piece says, in words that stay the same when it is written in another way. */
  sign(e: Element, p: string): string { let s = this.signs.get(e); if (s === undefined) this.signs.set(e, s = this.say(e, p)); return s }
  private say(e: Element, p: string): string {
    const n = e.localName
    if (n === 'p') return `¶${this.plain(kid(e, 'pPr'), p)}|${this.line(e, p)}`
    if (n === 'tbl') return `▦${this.plain(kid(e, 'tblPr'), p)}[${kids(e).filter((c) => !/^tbl(Pr|Grid)$/.test(c.localName)).map((c) => this.sign(c, p)).join('')}]`
    if (n === 'tc') return `▫${this.plain(kid(e, 'tcPr'), p)}[${kids(e).filter((c) => c.localName !== 'tcPr').map((c) => this.sign(c, p)).join('')}]`
    if (/^(tr|sdt|sdtContent|hdr|ftr|footnote|endnote)$/.test(n)) return `${n}(${kids(e).map((c) => this.sign(c, p)).join('')})`
    if (n === 'comment') { const m = this.more.get(att(e, 'id') ?? ''); return `${att(e, 'author')}|${att(e, 'date')}|${m?.up ?? ''}|${m?.done ?? false}|${kids(e).filter((c) => c.localName === 'p').map((c) => textOf(c)).join('\n')}` }
    return this.plain(e, p)
  }
  /** Attributes and children in order of their names. Widths are measured elsewhere, and sections are written on their own. */
  plain(e: Element | null, p: string): string {
    if (!e || /^(sectPr|tcW|gridSpan|vMerge|rsid\w*|proofErr|lastRenderedPageBreak)$/.test(e.localName)) return ''
    const a = [...e.attributes].filter((x) => !/^xmlns(:|$)/.test(x.name) && !/^(rsid\w*|paraId|textId|space)$/.test(x.localName)).map((x) => (x.namespaceURI === NS.r ? `${x.localName}=${this.rel(p, x.value)}` : `${x.localName}=${x.value}`)).sort(), text = [...e.childNodes].filter((c) => c.nodeType === 3).map((c) => c.nodeValue).join('').trim()
    let c = kids(e).map((k) => (k.localName === 'p' ? this.sign(k, p) : this.plain(k, p))); if (/^(pPr|rPr|tcPr|tblPr|trPr|tcBorders)$/.test(e.localName)) c = c.filter(Boolean).sort()
    const inside = a.join(' ') + text + c.join('')
    return /^(pPr|rPr|tcPr|tblPr|trPr)$/.test(e.localName) && !inside ? '' : `<${e.localName} ${a.join(' ')}>${text}${c.join('')}</>`
  }
  /** The words of a paragraph: neighbours that look alike count as one. */
  private line(e: Element, p: string): string {
    const out: [string, string][] = [], add = (k: string, v: string) => { const l = out.at(-1); if (l && l[0] === k && k[0] !== '!') l[1] += v; else out.push([k, v]) }
    const go = (l: Element[], way: string) => {
      for (let i = 0; i < l.length; i++) {
        const c = l[i], n = c.localName
        if (/^(pPr|proofErr)$/.test(n)) continue
        const f = fieldAt(l, i)
        if (f) { add('!field', way + f.instr.trim() + '|' + f.text); i = f.end; continue }
        if (n === 'r') {
          const look = way + this.plain(kid(c, 'rPr'), p)
          for (const t of kids(c)) {
            const k = t.localName
            if (k === 'rPr' || k === 'lastRenderedPageBreak') continue
            if (k === 't' || k === 'delText') { if (t.textContent) add(look, t.textContent) } else if (k === 'tab' || (k === 'br' && !att(t, 'type')) || k === 'noBreakHyphen' || k === 'softHyphen') add(look, `<${k}>`)
            else if (/^(foot|end)noteReference$/.test(k)) { const b = this.notes.get(k.slice(0, -9) + att(t, 'id')); add('!note', k + (b ? numOf(b) + this.sign(b, `word/${k.slice(0, -9)}s.xml`) : '')) }
            else if (k === 'commentReference') continue
            else add('!' + k, look + this.plain(t, p))
          }
        } else if (/^commentRange/.test(n)) { const b = this.said.get(att(c, 'id') ?? ''); if (b) add('!' + n, att(c, 'id') + (n.endsWith('Start') ? this.sign(b, 'word/comments.xml') : '')) }
        else if (/^(ins|del|moveTo|moveFrom)$/.test(n)) go(kids(c), `${way}{${n}|${att(c, 'author')}|${att(c, 'date')}}`)
        else if (n === 'hyperlink') go(kids(c), `${way}{a ${numOf(c)} ${att(c, 'anchor') ? '#' + att(c, 'anchor') : this.rel(p, c.getAttributeNS(NS.r, 'id'))}}`)
        else if (n === 'sdt' || n === 'fldSimple' || n === 'smartTag') { add('!open', way + n + numOf(n === 'sdt' ? kid(c, 'sdtPr') : c) + (n === 'sdt' ? this.plain(kid(c, 'sdtPr'), p) : att(c, 'instr') ?? '')); go(n === 'sdt' ? kids(kid(c, 'sdtContent')) : kids(c), way); add('!shut', n) }
        else add('!' + n, way + this.plain(c, p))
      }
    }
    go(kids(e), '')
    return out.map(([k, v]) => `${k}:${v}`).join('§')
  }
}
/** A page number and the like, whole, however it is written. Only those the editor works out itself. */
function fieldAt(l: Element[], i: number): { instr: string; text: string; end: number; look: Element | null } | null {
  const c = l[i], known = (s: string) => /^\s*(PAGE|NUMPAGES)\b/.test(s), kind = (e: Element) => att(kid(e, 'fldChar'), 'fldCharType')
  if (c.localName === 'fldSimple') { const s = att(c, 'instr') ?? ''; return known(s) ? { instr: s, text: textOf(c), end: i, look: kid(kid(c, 'r'), 'rPr') } : null }
  if (c.localName !== 'r' || kind(c) !== 'begin') return null
  let instr = '', text = '', part = 0, j = i + 1, look: Element | null = kid(c, 'rPr')
  for (; j < l.length && l[j].localName === 'r'; j++) { const k = kind(l[j]); if (k === 'separate') part = 1; else if (k === 'end') return known(instr) ? { instr, text, end: j, look } : null; else if (part) { text += textOf(l[j]); look ??= kid(l[j], 'rPr') } else instr += kids(l[j]).filter((t) => /nstrText$/.test(t.localName)).map((t) => t.textContent).join('') }
  return null
}
const textOf = (e: Element): string => [...e.getElementsByTagName('*')].map((c) => (c.localName === 't' || c.localName === 'delText' ? c.textContent ?? '' : c.localName === 'tab' && c.parentElement?.localName === 'r' ? '\t' : c.localName === 'br' ? '\n' : '')).join('')

/** One file being written: its styles, and the changes noted in it. */
class Home {
  auto: Element
  private n = 0
  private made = new Map<string, string>()
  private known = new Map<string, string>()
  regions: Element | null = null
  /** The automatic styles by family and name. */
  autos = new Map<string, Element>()
  constructor(readonly doc: XMLDocument, readonly scope: Scope, readonly o: Origin, readonly out: Out) {
    this.auto = kid(doc.documentElement, 'automatic-styles') ?? this.el('office:automatic-styles')
    if (!this.auto.parentNode) doc.documentElement.insertBefore(this.auto, kid(doc.documentElement, 'master-styles') ?? kid(doc.documentElement, 'body'))
    for (const s of kids(this.auto)) if (s.nodeName === 'style:style') this.autos.set(get(s, 'style:family') + '/' + get(s, 'style:name'), s)
    for (const s of this.autos.values()) if (get(s, 'style:family') === 'text') { const k = this.textKey(get(s, 'style:parent-style-name'), props(kid(s, 'text-properties'))); if (!this.known.has(k)) this.known.set(k, get(s, 'style:name')) }
  }
  private textKey(up: string, t: Props) { return up + '|' + sorted(lettersOut(parse(rprOf(lettersIn(t, this.o.odf, 12))))) }
  el(name: string, a: Record<string, string | number | null | undefined> = {}, ...inside: (Element | string)[]): Element {
    const e = this.doc.createElementNS(ODF[name.split(':')[0] as keyof typeof ODF], name)
    for (const [k, v] of Object.entries(a)) if (v !== null && v !== undefined) this.set(e, k, String(v))
    e.append(...inside); return e
  }
  set(e: Element, k: string, v: string) { e.setAttributeNS(ODF[k.split(':')[0] as keyof typeof ODF], k, v) }
  /** A style with this content: one that was there, or a new one. */
  style(family: string, up: string, parts: [Kind | 'columns', Element][], more: Props = {}): string {
    const s = this.el('style:style', { 'style:family': family, ...(up ? { 'style:parent-style-name': up } : {}), ...more }, ...parts.map(([, e]) => e).filter((e) => e.attributes.length || e.childElementCount))
    const key = new XMLSerializer().serializeToString(s), old = this.made.get(key); if (old) return old
    let name: string; do name = `V${{ paragraph: 'P', text: 'T', table: 'Ta', 'table-column': 'Co', 'table-row': 'Ro', 'table-cell': 'Ce', graphic: 'Gr', section: 'Se' }[family] ?? 'S'}${++this.n}`; while (this.o.odf.style(family, name, 'content') || this.o.odf.style(family, name, 'styles'))
    this.set(s, 'style:name', name); this.auto.append(s); this.autos.set(family + '/' + name, s); this.made.set(key, name); return name
  }
  letters(t: Props): Element { return this.el('style:text-properties', this.real(t)) }
  /** Fonts are named once in the file, and styles use that name. */
  real(t: Props): Props {
    const o: Props = {}
    for (const [k, v] of Object.entries(t)) {
      const m = /^font(-asian|-complex)?$/.exec(k); if (!m) { o[k] = v; continue }
      let face = [...this.o.odf.faces].find(([, f]) => f === v)?.[0]
      const decls = kid(this.doc.documentElement, 'font-face-decls') ?? this.doc.documentElement.insertBefore(this.el('office:font-face-decls'), this.doc.documentElement.firstChild)
      face ??= v; if (!kids(decls).some((f) => get(f, 'style:name') === face)) decls.append(this.el('style:font-face', { 'style:name': face, 'svg:font-family': /\s/.test(v) ? `'${v}'` : v }))
      o['style:font-name' + (m[1] ?? '')] = face
    }
    return o
  }
  /** The style for letters that differ by `t` from what is around them, on top of a named one. */
  span(up: string, t: Props): string {
    if (!Object.keys(t).length) return up
    const k = up + '|' + sorted(t), old = this.known.get(k); if (old) return old
    const name = this.style('text', up, [['text', this.letters(t)]]); this.known.set(k, name); return name
  }
}
const parse = (inside: string): Element | null => new DOMParser().parseFromString(`<w:rPr xmlns:w="${NS.w}">${inside}</w:rPr>`, 'application/xml').documentElement

interface Ctx { home: Home; part: string }
/** The paragraph being written, while several of Word's may become one. */
interface Line { el: Element; space: boolean; base: Props; under: string; size: number; span: { key: string; el: Element } | null; own: Props }

export function docxToOdt(o: Origin, b: Uint8Array, lost?: Set<string>): Bytes { const t = new Out(o, new Package(b)), f = t.file(); if (lost) for (const x of t.lost) lost.add(x); return f }

class Out {
  private old: Side
  private now: Side
  private was = new Map<number, { e: Element; part: string }>()
  private content: Home
  private stylesDoc: Home | null = null
  private files = new Map<string, Uint8Array>()
  private ids = 0
  private usedIds = new Set<number>()
  private lists = new Map<string, string>()
  private lastList = new Map<string, Element>()
  private newStyles = new Map<string, string>()
  constructor(private o: Origin, b: Package) {
    this.old = new Side(new Package(o.docx)); this.now = new Side(b)
    if (!o.fresh) for (const p of this.old.pack.order) if (/^word\/[^/]+\.xml$/.test(p)) for (const e of this.old.part(p)!.getElementsByTagName('*')) { const n = numOf(e); if (n >= 0 && (!this.was.has(n) || e.localName === 'p')) this.was.set(n, { e, part: p }) }
    this.content = new Home(o.odf.content.cloneNode(true) as XMLDocument, 'content', o, this)
    if (o.fresh) this.defaults()
  }
  private get styles(): Home { return (this.stylesDoc ??= new Home(this.o.odf.styles!.cloneNode(true) as XMLDocument, 'styles', this.o, this)) }

  private usual = ''
  /** Before Word 2013 a table stood out to the left, so that its words lined up with those around it. */
  private sticks = false
  private defaults() {
    const mode = kids(kid(this.now.part('word/settings.xml')?.documentElement ?? null, 'compat')).find((e) => att(e, 'name') === 'compatibilityMode'); this.sticks = Number(att(mode ?? null, 'val') ?? 12) < 15
    const d = this.now.part('word/styles.xml')?.documentElement ?? null, of = kid(d, 'docDefaults'), st = this.styles, e = kids(kid(st.doc.documentElement, 'styles')).find((x) => get(x, 'style:family') === 'paragraph'); this.usual = att(kids(d).find((s) => att(s, 'type') === 'paragraph' && /^(1|true|on)$/.test(att(s, 'default') ?? '')) ?? null, 'styleId') ?? ''
    if (!e) return
    const p = kid(e, 'paragraph-properties')!, t = kid(e, 'text-properties')!, stop = val(kid(this.now.part('word/settings.xml')?.documentElement ?? null, 'defaultTabStop'))
    for (const [k, v] of Object.entries(layoutOut(kid(kid(of, 'pPrDefault'), 'pPr')))) if (k !== 'tabs') st.set(p, k, v)
    if (stop) st.set(p, 'style:tab-stop-distance', inch(Number(stop)))
    const letters = { font: 'Times New Roman', 'fo:font-size': '10pt', ...lettersOut(kid(kid(of, 'rPrDefault'), 'rPr'), this.theme) }; for (const [k, v] of Object.entries(st.real(letters))) st.set(t, k, v)
    this.named('paragraph', this.usual)
  }

  file(): Bytes {
    const d = this.content.doc, body = kid(kid(d.documentElement, 'body'), 'text')!, c: Ctx = { home: this.content, part: DOC }, to = body.cloneNode(false) as Element, src = this.o.odf.body
    const first = kids(src).find((e) => this.holds(e)), lead = kids(src).slice(0, first ? kids(src).indexOf(first) : undefined), tail = kids(src).slice(first ? kids(src).findLastIndex((e) => this.holds(e)) + 1 : kids(src).length)
    for (const e of lead) if (!this.stray(e)) to.append(d.importNode(e, true))
    this.content.regions = kid(to, 'tracked-changes')
    const blocks = kids(kid(this.now.part(DOC)!.documentElement, 'body')), before = kids(kid(this.old.part(DOC)!.documentElement, 'body'))
    this.sects = sections(blocks)
    const at = to.childNodes.length
    this.flow(blocks, before, src, to, c)
    for (const e of tail) if (!this.stray(e)) to.append(d.importNode(e, true))
    body.replaceWith(to)
    this.pages(to)
    this.edges()
    this.tracking(to, at)
    this.repair(to)
    return this.pack()
  }
  /** Whether a piece at the top of the file stands among the words, or is something like a list of variables. */
  private holds(e: Element) { return /^(text:(p|h|list|section|numbered-paragraph|change|change-start|change-end|soft-page-break|table-of-content|illustration-index|table-index|object-index|user-index|alphabetical-index|bibliography)|table:table)$/.test(e.nodeName) }
  /** A picture that hangs on a page and was shown in the first paragraph. It goes when it was deleted there. */
  private stray(e: Element): boolean { const n = this.o.src.indexOf(e); return n >= 0 && this.o.loose.has(n) && !deep(this.now.part(DOC), 'docPr').some((p) => numOf(p) === n) }

  // ---- blocks

  private sects: Sect[] = []
  private sect = 0
  private starts: { el: Element; k: number }[] = []
  private open = true
  /** Notes the first piece of each section, where a page style is said. */
  private begins(el: Element, c: Ctx) { if (c.part === DOC && this.top && this.open) { this.starts.push({ el, k: this.sect }); this.open = false } }
  private ends(b: Element, c: Ctx) { if (c.part === DOC && this.top) for (let i = (b.localName === 'p' ? [b] : deep(b, 'p')).filter((p) => kid(kid(p, 'pPr'), 'sectPr')).length; i > 0; i--) { this.sect++; this.open = true } }
  private top = true

  /** `old`: what stood in the same place. `src`: the element of the old file that held it. */
  private flow(blocks: Element[], old: Element[], src: Element | null, to: Element, c: Ctx) {
    const topOf = (b: Element): Element | null => { const n = idOf(b); let e: Element | null = n >= 0 ? this.o.src[n] ?? null : null; while (e && e.parentElement !== src) e = e.parentElement; return e }
    const groups = new Map<Element, Element[]>(), part = c.part
    if (src) for (const b of old) { const t = topOf(b); if (t) groups.set(t, [...(groups.get(t) ?? []), b]) }
    blocks = blocks.filter((b) => b.localName !== 'sectPr')
    const whole = new Map<number, { top: Element; n: number }>(), used = new Set<Element>()
    for (let i = 0; i < blocks.length; i++) {
      const t = topOf(blocks[i]), g = t && groups.get(t); if (!t || !g || used.has(t)) continue
      if (g[0] !== undefined && g.every((x, j) => blocks[i + j] && idOf(x) === idOf(blocks[i + j]) && this.alike(x, blocks[i + j], part))) { whole.set(i, { top: t, n: g.length }); used.add(t); i += g.length - 1 }
    }
    // What begins in one piece and ends in another is written by one hand: both stay, or both are said anew.
    const ends = new Map<string, Element[]>(), halves = new Map<string, number>()
    for (const t of groups.keys()) for (const e of [t, ...t.getElementsByTagName('*')]) { const m = /^(text:change|office:annotation|text:bookmark|text:reference-mark)(-start|-end)?$/.exec(e.nodeName), k = m && (get(e, 'text:change-id') || get(e, 'office:name') || get(e, 'text:name')); if (m && k) { const key = m[1] + k; if (m[2]) halves.set(key, (halves.get(key) ?? 0) + 1); ends.set(key, [...(ends.get(key) ?? []), t]) } }
    // So does all that stands between the two ends of a change. If one end is somewhere else, that place is said anew already.
    for (const t of groups.keys()) for (const k of this.within(t)) { ends.set(k, [...(ends.get(k) ?? []), t]); halves.set(k, halves.get(k) ?? 1) }
    for (const [k, l] of ends) if (k.startsWith('text:change') && halves.get(k) === 1) for (const [i, x] of whole) if (l.includes(x.top)) whole.delete(i)
    for (let more = true; more;) { more = false; const kept = new Set([...whole.values()].map((x) => x.top)); for (const l of ends.values()) if (l.some((t) => kept.has(t)) && l.some((t) => !kept.has(t))) for (const [i, x] of whole) if (l.includes(x.top)) { whole.delete(i); more = true } }
    const list: Listing = { stack: [], nums: [], from: null, last: null }
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i], w = whole.get(i)
      if (w) {
        this.settle(to, c); list.stack = []
        const e = c.home.doc.importNode(w.top, true) as Element; to.append(e)
        if (this.shut) { const p = firstLine(e); if (p) p.prepend(this.shut); else to.insertBefore(c.home.el('text:p', {}, this.shut), e); this.shut = null }
        this.begins(firstBlock(e), c)
        for (let j = 0; j < w.n; j++) { const n = idOf(blocks[i + j]), at = n >= 0 ? this.o.lists.get(n) : undefined; this.usedIds.add(n); this.ends(blocks[i + j], c); if (at && e.nodeName === 'text:list') { const num = numId(blocks[i + j]); if (num) { if (!j) this.goesOn(e, num, c.home); this.lastList.set(num, e) } } }
        i += w.n - 1; continue
      }
      if (b.localName === 'p') this.paragraph(b, to, c, list)
      else if (b.localName === 'tbl') { this.settle(to, c); list.stack = []; list.nums = []; const t = this.table(b, c); to.append(t); this.begins(t, c); this.ends(b, c) }
      else if (b.localName === 'sdt' || b.localName === 'customXml') { this.settle(to, c); list.stack = []; list.nums = []; this.wrapper(b, to, c) }
      else if (/^bookmark(Start|End)$/.test(b.localName)) continue
      else { const t = textOf(b); if (t) to.append(c.home.el('text:p', {}, t)) }
    }
    this.settle(to, c)
  }
  private around = new Map<Element, string[]>()
  private walked = new Set<Document>()
  /** The changes that are open where a piece begins. */
  private within(t: Element): string[] {
    const d = t.ownerDocument
    if (!this.walked.has(d)) { this.walked.add(d); const now = new Set<string>(); for (const e of d.getElementsByTagName('*')) { if (e.nodeName === 'text:change-start') now.add('text:change' + get(e, 'text:change-id')); else if (e.nodeName === 'text:change-end') now.delete('text:change' + get(e, 'text:change-id')); else if (now.size && /^(text:(p|h|list|section|table-of-content|[\w-]+-index)|table:table)$/.test(e.nodeName)) this.around.set(e, [...now]) } }
    return this.around.get(t) ?? []
  }
  private alike(x: Element, y: Element, part: string): boolean {
    if (this.old.sign(x, part) !== this.now.sign(y, part)) return false
    const g = (e: Element) => [e, ...deep(e, 'tbl')].flatMap((t) => kids(kid(t, 'tblGrid')).map((c) => Number(att(c, 'w')))), a = g(x), b = g(y), s = (e: Element) => deep(e, 'tcPr').map((p) => `${val(kid(p, 'gridSpan')) ?? 1}${kid(p, 'vMerge') ? val(kid(p, 'vMerge')) ?? 'c' : ''}`).join()
    return a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 24) && s(x) === s(y)
  }
  private wrapper(b: Element, to: Element, c: Ctx) {
    const n = idOf(b), src = n >= 0 ? this.o.src[n] : null, inside = kids(kid(b, 'sdtContent') ?? b).filter((e) => !/Pr$/.test(e.localName)), was = this.was.get(n)?.e, before = was ? kids(kid(was, 'sdtContent')) : []
    if (!src) return this.flow(inside, before, null, to, c)
    const shell = c.home.doc.importNode(src, false) as Element, body = src.nodeName === 'text:section' || src.nodeName === 'text:index-title' ? null : kids(src).find((e) => e.nodeName === 'text:index-body')
    if (this.usedIds.has(n)) c.home.set(shell, 'text:name', get(src, 'text:name') + ' ' + ++this.ids); this.usedIds.add(n)
    if (get(src, 'text:display') === 'none') { to.append(c.home.doc.importNode(src, true)); return }
    let hold = shell
    for (const e of kids(src)) if (e === body) { hold = c.home.doc.importNode(e, false) as Element; shell.append(hold) } else if (!this.holds(e) && e.nodeName !== 'text:index-title') shell.append(c.home.doc.importNode(e, true))
    to.append(shell); this.flow(inside, before, body ?? src, hold, c)
  }

  // ---- paragraphs

  /** A paragraph whose mark was deleted goes on in the next one. */
  private joined: { line: Line; region: Element } | null = null
  /** Words being added: who, and what closes them. */
  private adding: { key: string; id: string; line: Line } | null = null
  private shut: Element | null = null
  private settle(to: Element, c: Ctx) {
    this.joined = null
    if (this.adding && !this.shut) { this.shut = c.home.el('text:change-end', { 'text:change-id': this.adding.id }); this.adding = null }
  }
  private paragraph(p: Element, to: Element, c: Ctx, list: Listing) {
    const before = this.joined, h = c.home, n = numOf(p), pPr = kid(p, 'pPr'), mark = kid(pPr, 'rPr'), gone = kid(mark, 'del') ?? kid(mark, 'moveFrom'), added = kid(mark, 'ins') ?? kid(mark, 'moveTo')
    let line: Line
    {
      const src = n >= 0 && /^text:(p|h)$/.test(this.o.src[n]?.nodeName ?? '') ? this.o.src[n] : null, was = this.was.get(n), again = this.usedIds.has(n); this.usedIds.add(n)
      const styleId = val(kid(pPr, 'pStyle')), deepness = this.depth(pPr, styleId), head = deepness !== null
      const free = !!this.o.lists.get(n)?.bare && !(list.stack.length && list.last), name = this.paraStyle(pPr, was ? kid(was.e, 'pPr') : null, src, c, again, free), el = h.el(head ? 'text:h' : 'text:p')
      if (src) for (const a of src.attributes) if (!(again && /:(id|name)$/.test(a.name)) && !/^text:(style-name|outline-level|is-list-header)$/.test(a.name)) el.setAttributeNS(a.namespaceURI, a.name, a.value)
      if (name.name) h.set(el, 'text:style-name', name.name)
      if (head) { h.set(el, 'text:outline-level', String(deepness)); if (val(kid(kid(pPr, 'numPr'), 'numId')) === '0') h.set(el, 'text:is-list-header', 'true') }
      line = { el, space: true, base: name.letters, under: name.under, size: this.o.odf.size('paragraph', name.under, h.scope), span: null, own: name.letters }
      // What was before the deleted end of the last paragraph goes on in this one, which says how the two look together.
      if (before) {
        const o = before.line.el, up = o.parentElement; el.append(...o.childNodes); o.remove(); for (let u: Element | null = up; u && u !== to && /^text:list/.test(u.nodeName) && !u.childElementCount;) { const q: Element | null = u.parentElement; u.remove(); const i = list.stack.indexOf(u); if (i >= 0) { list.stack.length = i; list.nums.length = i; list.last = null } u = q }
        before.region.append(h.el('text:p', name.name ? { 'text:style-name': name.name } : {})); line.space = false; for (const x of this.starts) if (x.el === o) x.el = el
      }
      this.place(el, pPr, n, to, c, list, head)
      this.begins(el, c)
      if (this.shut) { el.append(this.shut); this.shut = null }
      if (this.adding) this.adding.line = line
    }
    this.ends(p, c)
    this.inline(kids(p).filter((e) => e.localName !== 'pPr'), line, c, { ins: null, del: null, link: '' })
    if (this.restyled) { line.el.append(h.el('text:change-end', { 'text:change-id': this.restyled.id })); line.span = null; this.restyled = null }
    if (gone) { const r = this.region(c, 'deletion', gone); r.region.append(this.ended(line.el, pPr, c)); line.el.append(h.el('text:change', { 'text:change-id': r.id })); line.span = null; this.joined = { line, region: r.region } } else this.joined = null
    if (added) this.adds(added, line, c); else if (this.adding) this.stopAdding(line, c)
  }
  /** A paragraph that ended in something deleted: only its look and its place in a list. */
  private ended(el: Element, pPr: Element | null, c: Ctx): Element {
    const h = c.home, [num, lv] = this.numOf(pPr), g = num ? this.o.nums.get(num) : null, e = h.el(el.nodeName); for (const a of ['text:style-name', 'text:outline-level']) if (el.hasAttribute(a)) h.set(e, a, get(el, a))
    if (!num || num === '0' || g?.outline) return e
    let out = h.el('text:list-item', {}, e); for (let i = lv; i > 0; i--) out = h.el('text:list-item', {}, h.el('text:list', {}, out))
    return h.el('text:list', { 'text:style-name': g ? g.list : this.listStyle(num, c) }, out)
  }
  private depth(pPr: Element | null, id: string | null): number | null {
    const own = val(kid(pPr, 'outlineLvl')); if (own !== null) return Number(own) < 9 ? Number(own) + 1 : null
    for (let i = 0; id && i < 20; i++) { const s = this.styleEl(id), v = val(kid(kid(s, 'pPr'), 'outlineLvl')); if (v !== null) return Number(v) < 9 ? Number(v) + 1 : null; id = val(kid(s, 'basedOn')) }
    return null
  }
  private styleEl(id: string): Element | null { return kids(this.now.part('word/styles.xml')?.documentElement).find((s) => att(s, 'styleId') === id) ?? null }
  /** What a style of the Word file is called here. Those the editor added are added to the file. */
  private named(family: 'paragraph' | 'text', id: string | null): string {
    if (!id && this.o.fresh && family === 'paragraph') id = this.usual
    if (!id) return family === 'paragraph' && this.o.styles.get('Normal') ? 'Standard' : ''
    const old = this.o.styles.get(id); if (old && old.family === family) return old.name
    const made = this.newStyles.get(family + id); if (made !== undefined) return made
    const s = this.styleEl(id); if (!s) return ''
    const label = val(kid(s, 'name')) ?? id, h = /^heading (\d)$/i.exec(label), say = h ? `Heading ${h[1]}` : label
    let name = this.o.fresh && id === this.usual ? 'Standard' : h ? `Heading_20_${h[1]}` : { Quote: 'Quotations', FootnoteText: 'Footnote', EndnoteText: 'Endnote', Hyperlink: 'Internet_20_link', Title: 'Title', Subtitle: 'Subtitle', Caption: 'Caption', Header: 'Header', Footer: 'Footer' }[id] ?? say.replace(/[^\w.-]/g, (x) => `_${x.charCodeAt(0).toString(16)}_`)
    this.newStyles.set(family + id, name)
    if (this.o.odf.style(family, name, 'content')) return name
    if (/^\d/.test(name)) name = '_' + name; this.newStyles.set(family + id, name)
    const st = this.styles, up = this.named(family, val(kid(s, 'basedOn'))), lay = layoutOut(kid(s, 'pPr')), tabs = lay.tabs; delete lay.tabs
    const e = st.el('style:style', { 'style:name': name, 'style:display-name': say === name ? null : say, 'style:family': family, 'style:parent-style-name': up || null, 'style:default-outline-level': h?.[1] })
    if (family === 'paragraph' && (Object.keys(lay).length || tabs)) { const p = st.el('style:paragraph-properties', lay); this.tabs(p, tabs, st); e.append(p) }
    const t = lettersOut(kid(s, 'rPr'), this.theme); if (Object.keys(t).length) e.append(st.letters(t))
    ;(kid(st.doc.documentElement, 'styles') ?? st.auto).append(e); return name
  }
  /** Colors and fonts that a Word file only names. */
  private theme = (name: string): string | null => {
    const d = this.now.part('word/theme/theme1.xml'); if (!d) return null
    const f = /^(major|minor)/.exec(name); if (f) return deep(deep(d, f[1] + 'Font')[0], 'latin')[0]?.getAttribute('typeface') || null
    const c = deep(d, 'clrScheme')[0], e = kid(c, { text1: 'dk1', text2: 'dk2', background1: 'lt1', background2: 'lt2', hyperlink: 'hlink', followedHyperlink: 'folHlink' }[name] ?? name)?.firstElementChild; return e?.getAttribute('lastClr') ?? e?.getAttribute('val') ?? null
  }
  private tabs(p: Element, json: string | undefined, h: Home) { if (!json) return; p.append(h.el('style:tab-stops', {}, ...(JSON.parse(json) as { at: number; kind: string; lead: string }[]).map((t) => h.el('style:tab-stop', { 'style:position': inch(t.at), 'style:type': { center: 'center', right: 'right', end: 'right', decimal: 'char' }[t.kind], ...(t.kind === 'decimal' ? { 'style:char': '.' } : {}), ...(t.lead ? { 'style:leader-style': t.lead === 'dot' ? 'dotted' : 'solid', 'style:leader-text': { dot: '.', hyphen: '-', middleDot: '·' }[t.lead] ?? '_' } : {}) })))) }
  /** The style of a paragraph: the one it had, or that one with what changed. */
  private paraStyle(pPr: Element | null, was: Element | null, src: Element | null, c: Ctx, again: boolean, free: boolean): { name: string; letters: Props; under: string } {
    const h = c.home, odf = this.o.odf, bare = (e: Element | null) => { const k = e ? copy(e) : null; for (const x of ['rPr', 'sectPr', 'numPr', 'pPrChange', 'outlineLvl']) kid(k, x)?.remove(); return k }
    const a = bare(pPr), b = bare(was), old = get(src, 'text:style-name'), ownText = old ? odf.own('paragraph', old, h.scope, 'text') : {}, letters = lettersOut(parse(rprOf(lettersIn(ownText, odf, odf.size('paragraph', odf.under('paragraph', old, h.scope), h.scope)))))
    if (free) kid(b, 'ind')?.remove() // The list said how far in it stood, and it is in no list now.
    const auto = odf.style('paragraph', old, h.scope), master = auto?.el.getAttribute('style:master-page-name')
    if (src && this.old.plain(b, c.part) === this.now.plain(a, c.part) && !(again && (master || get(odf.part(auto, 'para'), 'fo:break-before')))) return { name: old, letters, under: odf.under('paragraph', old, h.scope) }
    const id = val(kid(a, 'pStyle')), same = src && id === val(kid(b, 'pStyle')), under = same ? odf.under('paragraph', old, h.scope) || (auto ? '' : old) : this.named('paragraph', id)
    const from = odf.setting('TabsRelativeToIndent') !== 'false' ? Number(att(kid(a, 'ind'), 'left') ?? 0) || 0 : 0, l1 = layoutOut(a, from), l0 = layoutOut(b, from), own = wide(src ? odf.own('paragraph', old, h.scope, 'para') : {})
    for (const k of new Set([...Object.keys(l1), ...Object.keys(l0)])) if (k !== 'tabs' && l1[k] !== l0[k]) { if (l1[k] !== undefined) own[k] = l1[k]; else delete own[k] }
    const wasTabs = src ? odf.chain('paragraph', old, h.scope).filter((s) => s.auto).map((s) => kid(odf.part(s, 'para'), 'tab-stops')).find(Boolean) : null, kept = kids(src ? odf.part(auto, 'para') : null).filter((e) => e.nodeName !== 'style:tab-stops')
    if (again) { delete own['fo:break-before']; if (l1['fo:break-before'] === 'page') own['fo:break-before'] = 'page'; delete own['style:page-number'] }
    const para = h.el('style:paragraph-properties', own)
    if (l1.tabs !== l0.tabs && !(from && l1.tabs && l0.tabs)) this.tabs(para, l1.tabs ?? '[]', h); else if (wasTabs) para.append(h.doc.importNode(wasTabs, true))
    for (const e of kept) para.append(h.doc.importNode(e, true))
    const text = h.el('style:text-properties', ownText), list = auto?.auto ? get(auto.el, 'style:list-style-name') : ''
    if (!para.attributes.length && !para.childElementCount && !text.attributes.length && !(master && !again)) return { name: under, letters, under }
    return { name: h.style('paragraph', under, [['para', para], ['text', text]], { ...(list ? { 'style:list-style-name': list } : {}), ...(master && !again ? { 'style:master-page-name': master } : {}) }), letters, under }
  }

  /** Puts a paragraph where it belongs: on the page, or into a list as deep as it says. */
  private place(el: Element, pPr: Element | null, n: number, to: Element, c: Ctx, list: Listing, head: boolean) {
    const [num, lv] = this.numOf(pPr), was = this.o.lists.get(n), h = c.home
    const bare = !num && was?.bare && list.stack.length > 0 && list.last !== null, g = num ? this.o.nums.get(num) : null
    if ((!num || num === '0' || (head && g?.outline)) && !bare) { list.stack = []; list.nums = []; to.append(el); return }
    const level = bare ? Math.min(was!.level, list.stack.length - 1) : lv, src = n >= 0 ? this.o.src[n] : null, item = src?.parentElement && /^text:list-(item|header)$/.test(src.parentElement.nodeName) ? src.parentElement : null
    const from: Element[] = []; for (let x: Element | null = item; x && /^text:list(-item|-header)?$/.test(x.nodeName); x = x.parentElement) if (x.nodeName === 'text:list') from.unshift(x)
    if (bare) { while (list.stack.length > level + 1) { list.stack.pop(); list.nums.pop() } (list.stack.at(-1)!.lastElementChild ?? list.stack.at(-1)!.appendChild(h.el('text:list-item'))).append(el); return }
    // A list of another kind may stand inside an item, if that is where it stood.
    const same = (i: number) => this.sameList(list.nums[i], num!) || (i < level && !!from[0] && from[0] === list.from)
    let keep = 0; while (keep < Math.min(list.stack.length, level + 1) && same(keep)) keep++
    list.stack.length = keep; list.nums.length = keep
    while (list.stack.length < level + 1) {
      const i = list.stack.length, outer = list.stack.at(-1), style = g ? g.list : this.listStyle(num!, c), old = from.length === level + 1 && (i < level || this.o.lists.get(n)?.list === g?.list) ? from[i] : undefined, kin = !!outer && this.sameList(list.nums[i - 1], num!)
      let e: Element
      if (old && !this.usedLists.has(old) && (kin || i > 0 || get(old, 'text:style-name') === style)) { e = h.doc.importNode(old, false) as Element; this.usedLists.add(old) } else {
        e = h.el('text:list', kin ? {} : { 'text:style-name': style })
      }
      if (!outer) this.goesOn(e, num!, h)
      if (outer) (outer.lastElementChild ?? outer.appendChild(h.el('text:list-item'))).append(e); else { to.append(e); this.lastList.set(num!, e) }
      list.stack.push(e); list.nums.push(num!)
    }
    list.from = from[0] ?? null
    const li = h.el('text:list-item'); if (item?.nodeName === 'text:list-item' && !this.usedLists.has(item) && kids(item).find((x) => /^text:(p|h)$/.test(x.nodeName)) === src) { this.usedLists.add(item); for (const a of item.attributes) li.setAttributeNS(a.namespaceURI, a.name, a.value) }
    li.append(el); list.stack.at(-1)!.append(li); list.last = li
  }
  /** A list that was interrupted counts on. */
  private goesOn(e: Element, num: string, h: Home) {
    const before = this.lastList.get(num); if (!before || e.hasAttribute('text:continue-list') || get(e, 'text:continue-numbering') === 'true') return
    let x = before.getAttribute('xml:id'); if (!x) { x = 'vl' + ++this.ids; before.setAttributeNS(ODF.xml, 'xml:id', x) } h.set(e, 'text:continue-list', x)
  }
  /** Which list, and how deep. In a letter from Word the style may say so. */
  private numOf(pPr: Element | null): [string | null, number] {
    let n = kid(pPr, 'numPr'); const own = val(kid(n, 'ilvl')); let id = val(kid(pPr, 'pStyle')), num = val(kid(n, 'numId'))
    if (this.o.fresh && num === null) for (let i = 0; id && i < 20 && num === null; i++) { const s = this.styleEl(id); n = kid(kid(s, 'pPr'), 'numPr'); num = val(kid(n, 'numId')); if (num === null) id = val(kid(s, 'basedOn')) }
    if (own !== null || n === kid(pPr, 'numPr')) return [num, Number(own ?? 0)]
    // The list may say which of its levels this style is.
    const d = this.now.part('word/numbering.xml')?.documentElement, a = kids(d).find((e) => e.localName === 'abstractNum' && att(e, 'abstractNumId') === val(kid(kids(d).find((e) => e.localName === 'num' && att(e, 'numId') === num) ?? null, 'abstractNumId'))), l = kids(a).find((e) => val(kid(e, 'pStyle')) === id)
    return [num, Number(val(kid(n, 'ilvl')) ?? att(l ?? null, 'ilvl') ?? 0)]
  }
  private usedLists = new Set<Element>()
  private sameList(a: string | undefined, b: string) { if (a === b) return true; if (!a) return false; const x = this.o.nums.get(a), y = this.o.nums.get(b); return !!x && !!y && x.list === y.list && x.group === y.group }
  /** A list the editor made, as a list style. */
  private listStyle(num: string, c: Ctx): string {
    const h = c.home, key = h.scope + num, old = this.lists.get(key); if (old) return old
    const d = this.now.part('word/numbering.xml')?.documentElement, n = kids(d).find((e) => e.localName === 'num' && att(e, 'numId') === num), a = kids(d).find((e) => e.localName === 'abstractNum' && att(e, 'abstractNumId') === val(kid(n, 'abstractNumId')))
    let name: string; do name = 'VL' + ++this.ids; while (this.o.odf.list(name, 'content') || this.o.odf.list(name, 'styles'))
    const st = h.el('text:list-style', { 'style:name': name })
    for (const l0 of kids(a).filter((e) => e.localName === 'lvl')) {
      const l = kid(kids(n).find((x) => x.localName === 'lvlOverride' && att(x, 'ilvl') === att(l0, 'ilvl')) ?? null, 'lvl') ?? l0, i = Number(att(l0, 'ilvl')) + 1, fmt = val(kid(l, 'numFmt')) ?? 'decimal', text = val(kid(l, 'lvlText')) ?? '', ind = kid(kid(l, 'pPr'), 'ind'), left = Number(att(ind, 'left') ?? att(ind, 'start') ?? 0), hang = Number(att(ind, 'hanging') ?? 0) - Number(att(ind, 'firstLine') ?? 0), start = val(kid(kids(n).find((x) => x.localName === 'lvlOverride' && att(x, 'ilvl') === String(i - 1)), 'startOverride')) ?? val(kid(l, 'start')) ?? '1', m = /^(.*?)((?:%\d[^%]*)*%\d)(.*)$/.exec(text)
      const e = fmt === 'bullet' ? h.el('text:list-level-style-bullet', { 'text:level': i, 'text:bullet-char': MARKS[text] ?? (/^[\ue000-\uf8ff]/.test(text) ? '•' : text || '•') }) : h.el('text:list-level-style-number', { 'text:level': i, 'style:num-format': { none: '', lowerLetter: 'a', upperLetter: 'A', lowerRoman: 'i', upperRoman: 'I' }[fmt] ?? '1', 'style:num-prefix': m?.[1] || null, 'style:num-suffix': m ? m[3] || null : text || null, 'text:start-value': start === '1' ? null : start, 'text:display-levels': m && m[2].split('%').length > 2 ? m[2].split('%').length - 1 : null })
      e.append(h.el('style:list-level-properties', { 'text:list-level-position-and-space-mode': 'label-alignment', 'fo:text-align': { right: 'end', end: 'end', center: 'center' }[val(kid(l, 'lvlJc')) ?? ''] }, h.el('style:list-level-label-alignment', { 'text:label-followed-by': { space: 'space', nothing: 'nothing' }[val(kid(l, 'suff')) ?? ''] ?? 'listtab', 'text:list-tab-stop-position': inch(left), 'fo:text-indent': inch(-hang), 'fo:margin-left': inch(left) })))
      const t = lettersOut(kid(l, 'rPr'), this.theme); if (/^[\ue000-\uf8ff]/.test(text)) for (const k of ['font', 'font-asian', 'font-complex']) delete t[k]; if (Object.keys(t).length) e.append(h.letters(t)); st.append(e)
    }
    h.auto.append(st); this.lists.set(key, name); return name
  }

  // ---- words

  private say(line: Line, c: Ctx, t: string, rPr: Element | null, way: Way) {
    const to = this.spanFor(line, c, rPr, way)
    for (const s of t.split(/(\t|\n| +)/)) {
      if (!s) continue
      if (s === '\t') { to.append(c.home.el('text:tab')); line.space = false } else if (s === '\n') { to.append(c.home.el('text:line-break')); line.space = true }
      else if (s[0] === ' ') { const k = line.space ? s.length : s.length - 1; if (!line.space) to.append(' '); if (k) to.append(c.home.el('text:s', k > 1 ? { 'text:c': k } : {})); line.space = true }
      else { to.append(s); line.space = false }
    }
  }
  /** The span for letters that look like this, or the paragraph itself when nothing sets them apart. */
  private spanFor(line: Line, c: Ctx, rPr: Element | null, way: Way): Element {
    const odf = this.o.odf, t = lettersOut(rPr, this.theme), id = val(kid(rPr, 'rStyle')), up = id ? this.named('text', id) : '', d: Props = {}
    const base = line.base, below = () => odf.full('paragraph', line.under, c.home.scope, 'text')
    for (const [k, v] of Object.entries(t)) if (base[k] !== v) d[k] = v
    for (const k of Object.keys(base)) if (t[k] === undefined) { const f = k.startsWith('font') ? odf.font(below()) : k.endsWith('font-size') || k.startsWith('style:font-size') ? line.size + 'pt' : k === 'fo:color' ? below()['fo:color'] ?? null : below()[k] ?? PLAINLY[k]; if (f) d[k] = f; else if (k === 'fo:color') d['style:use-window-font-color'] = 'true' }
    // Inside a link that looks its own way, what looks like the rest has to say so.
    if (way.link && way.link !== 'Internet_20_link' && up !== way.link) for (const [k, v] of Object.entries(odf.full('text', way.link, c.home.scope, 'text'))) if (d[k] === undefined && t[k] !== v) { const f = t[k] ?? below()[k] ?? PLAINLY[k]; if (f) d[k] = f }
    if (d['fo:color'] === undefined && t['fo:color'] && d['style:use-window-font-color'] === 'false') delete d['style:use-window-font-color']
    const name = way.link && up === way.link && !Object.keys(d).length ? '' : c.home.span(up, d), to = way.to ?? line.el
    if (!name) { line.span = null; return to }
    if (line.span && line.span.key === name && line.span.el === to.lastChild) return line.span.el
    const e = c.home.el('text:span', { 'text:style-name': name }); to.append(e); line.span = { key: name, el: e }; return e
  }
  private inline(l: Element[], line: Line, c: Ctx, way: Way) {
    const h = c.home, put = (e: Element) => { (way.to ?? line.el).append(e); line.span = null }
    for (let i = 0; i < l.length; i++) {
      const e = l[i], n = e.localName, id = numOf(e), src = id >= 0 ? this.o.src[id] : null
      if (!way.del && (n === 'r' || n === 'fldSimple' || n === 'hyperlink' || n === 'sdt' || n === 'oMath') && !way.to) { const by = way.ins ?? (n === 'hyperlink' || n === 'sdt' ? deep(e, 'ins')[0] : null); if (by) this.adds(by, line, c); else if (this.adding) this.stopAdding(line, c) }
      const f = fieldAt(l, i)
      if (f) { const g = h.el(/NUMPAGES/.test(f.instr) ? 'text:page-count' : 'text:page-number', /NUMPAGES/.test(f.instr) ? {} : { 'text:select-page': 'current' }, f.text || '1'); this.spanFor(line, c, f.look, way).append(g); line.space = false; i = f.end; continue }
      if (n === 'r') {
        const by = way.del ? null : kid(kid(e, 'rPr'), 'rPrChange'), key = by ? `${att(by, 'author')}|${att(by, 'date')}` : ''
        if (this.restyled && this.restyled.key !== key) { put(h.el('text:change-end', { 'text:change-id': this.restyled.id })); this.restyled = null }
        if (by && !this.restyled) { const g = this.region(c, 'format-change', by); put(h.el('text:change-start', { 'text:change-id': g.id })); this.restyled = { key, id: g.id } }
        this.run(e, line, c, way)
      }
      else if (n === 'ins' || n === 'moveTo') this.inline(kids(e), line, c, { ...way, ins: e })
      else if (n === 'del' || n === 'moveFrom') this.removed(e, line, c, way)
      else if (n === 'hyperlink') {
        const to = att(e, 'anchor') ? '#' + att(e, 'anchor') : this.now.rel(c.part, e.getAttributeNS(NS.r, 'id')), a = src?.nodeName === 'text:a' ? (h.doc.importNode(src, false) as Element) : h.el('text:a', { 'xlink:type': 'simple' })
        if (!(att(e, 'anchor') && src)) h.set(a, 'xlink:href', to); put(a); this.inline(kids(e), line, c, { ...way, to: a, link: get(a, 'text:style-name') || 'Internet_20_link' }); line.span = null
      } else if (n === 'fldSimple') { const was = src ? textOf(this.was.get(id)!.e) : '', t = textOf(e), look = kid(kid(e, 'r'), 'rPr'), one = kids(e).every((x) => x.localName === 'r' && this.now.plain(kid(x, 'rPr'), c.part) === this.now.plain(look, c.part)); if (src && one && (t === was || (was && (t.startsWith(was) || t.endsWith(was))))) {
        // Words typed right beside a field belong to the line, not to the field.
        if (!t.startsWith(was)) this.say(line, c, t.slice(0, -was.length), look, way)
        this.spanFor(line, c, look, way).append(h.doc.importNode(src, true)); line.space = false; if (t.startsWith(was) && t !== was) this.say(line, c, t.slice(was.length), look, way)
      } else if (src) this.inline(kids(e), line, c, way); else { const g = this.field(att(e, 'instr') ?? '', textOf(e), h); if (g) { this.spanFor(line, c, kid(kid(e, 'r'), 'rPr'), way).append(g); line.space = false } else this.inline(kids(e), line, c, way) } }
      else if (n === 'sdt' || n === 'smartTag' || n === 'customXml') {
        const k = n === 'sdt' ? numOf(kid(e, 'sdtPr')) : id, s = k >= 0 ? this.o.src[k] : null, inside = n === 'sdt' ? kids(kid(e, 'sdtContent')) : kids(e).filter((x) => !/Pr$/.test(x.localName))
        if (!s) { this.inline(inside, line, c, way); continue }
        const g = h.doc.importNode(s, false) as Element, tick = kid(kid(e, 'sdtPr'), 'checkbox'); if (tick) h.set(g, 'loext:checked', String(/^(1|true)$/.test(kid(tick, 'checked')?.getAttribute('w14:val') ?? '')))
        for (const x of kids(s)) if (/^loext:list-item$/.test(x.nodeName)) g.append(h.doc.importNode(x, true)); put(g); this.inline(inside, line, c, { ...way, to: g }); line.span = null
      } else if (n === 'bookmarkStart') { if (src) { const m = h.doc.importNode(src, !/-start$/.test(src.nodeName)) as Element; put(m) } else if (att(e, 'name') && !att(e, 'name')!.startsWith('_GoBack')) put(h.el('text:bookmark-start', { 'text:name': att(e, 'name') })) ; this.markNames.set(att(e, 'id') ?? '', { name: att(e, 'name') ?? '', src }) }
      else if (n === 'bookmarkEnd') { const m = this.markNames.get(att(e, 'id') ?? ''); if (src) put(h.doc.importNode(src, true) as Element); else if (m && !m.src && m.name && !m.name.startsWith('_GoBack')) put(h.el('text:bookmark-end', { 'text:name': m.name })) }
      else if (n === 'commentRangeStart') this.comment(att(e, 'id') ?? '', put, h)
      else if (n === 'commentRangeEnd') { const k = this.opened.get(att(e, 'id') ?? ''); if (k && k.at.nextSibling) put(h.el('office:annotation-end', { 'office:name': k.name })) }
      else if (n === 'oMath' || n === 'oMathPara') { const m = n === 'oMath' ? e : kid(e, 'oMath'), s = this.o.src[numOf(m)]; if (s) put(h.doc.importNode(s, true) as Element); else put(this.formula(m ?? e, h)); line.space = false }
      else if (n !== 'proofErr' && n !== 'pPr' && kids(e).length) this.inline(kids(e), line, c, way)
    }
  }
  private restyled: { key: string; id: string } | null = null
  private markNames = new Map<string, { name: string; src: Element | null }>()
  private field(instr: string, text: string, h: Home): Element | null {
    const k = instr.trim().split(/\s+/)[0]?.toUpperCase(), arg = instr.trim().split(/\s+/)[1]?.replace(/"/g, '') ?? ''
    const n = { DATE: 'text:date', TIME: 'text:time', TITLE: 'text:title', SUBJECT: 'text:subject', AUTHOR: 'text:initial-creator', FILENAME: 'text:file-name', CREATEDATE: 'text:creation-date', SAVEDATE: 'text:modification-date', NUMWORDS: 'text:word-count', NUMCHARS: 'text:character-count' }[k ?? '']
    if (n) return h.el(n, {}, text)
    return k === 'REF' || k === 'PAGEREF' ? h.el('text:bookmark-ref', { 'text:reference-format': k === 'REF' ? 'text' : 'page', 'text:ref-name': arg }, text) : null
  }
  private run(r: Element, line: Line, c: Ctx, way: Way) {
    const rPr = kid(r, 'rPr'), h = c.home, put = (e: Element) => { this.spanFor(line, c, e.nodeName === 'text:note' ? null : rPr, e.nodeName === 'text:note' ? { ...way, link: '' } : way).append(e); line.space = false }
    for (const e of kids(r)) {
      const n = e.localName
      if (n === 't' || n === 'delText') this.say(line, c, (e.textContent ?? '').replace(/[\r\n]+/g, ' '), rPr, way)
      else if (n === 'tab' || n === 'ptab') this.say(line, c, '\t', rPr, way)
      else if (n === 'br' || n === 'cr') { const t = att(e, 'type'); if (t === 'page' || t === 'column') this.breaks(line, c, t, !rest(e)); else this.say(line, c, '\n', rPr, way) }
      else if (n === 'commentReference') { const id = att(e, 'id') ?? ''; if (!this.opened.has(id)) this.comment(id, (x) => { (way.to ?? line.el).append(x); line.span = null }, h) }
      else if (n === 'fldChar' && kid(kid(e, 'ffData'), 'checkBox')) { const k = kid(kid(e, 'ffData'), 'checkBox'); this.say(line, c, on(kid(k, 'checked') ?? kid(k, 'default')) ? '☒' : '☐', rPr, way) }
      else if (n === 'noBreakHyphen') this.say(line, c, '\u2011', rPr, way)
      else if (n === 'softHyphen') this.say(line, c, '\u00ad', rPr, way)
      else if (n === 'sym') this.say(line, c, String.fromCharCode(parseInt(att(e, 'char') ?? '2022', 16)), rPr, way)
      else if (/^(foot|end)noteReference$/.test(n)) put(this.note(n.slice(0, -9), att(e, 'id') ?? '', att(e, 'customMarkFollows') ? textOf(r) : '', h))
      else if (n === 'ruby') { const s = this.o.src[numOf(e)]; if (s) put(h.doc.importNode(s, true) as Element); else this.say(line, c, textOf(kid(e, 'rubyBase') ?? e), rPr, way) }
      else if (n === 'drawing' || n === 'pict' || n === 'AlternateContent' || n === 'object') { const d = this.drawn(e, c); if (d) { (way.to ?? line.el).append(d); line.span = null; line.space = false } }
      if (n === 'footnoteReference' || n === 'endnoteReference') if (att(e, 'customMarkFollows')) break
    }
  }
  /** A new page in the middle of a paragraph: the rest goes into one of its own. */
  private breaks(line: Line, c: Ctx, kind: string, last: boolean) {
    const h = c.home, style = get(line.el, 'text:style-name')
    const like = (more: Props) => { const s = h.autos.get('paragraph/' + style), p = h.el('style:paragraph-properties', { ...props(kid(s ?? null, 'paragraph-properties')), ...more }); for (const k of kids(kid(s ?? null, 'paragraph-properties'))) p.append(copy(k)); const t = kid(s ?? null, 'text-properties'); return h.style('paragraph', s ? get(s, 'style:parent-style-name') : style, [['para', p], ...(t ? [['text', copy(t)] as [Kind, Element]] : [])], s && get(s, 'style:list-style-name') ? { 'style:list-style-name': get(s, 'style:list-style-name') } : {}) }
    const s0 = h.autos.get('paragraph/' + style)
    if (last) { h.set(line.el, 'text:style-name', like({ 'fo:break-after': kind })); return }
    if (!line.el.childNodes.length) { h.set(line.el, 'text:style-name', like({ 'fo:break-before': kind })); return }
    const e = line.el.cloneNode(false) as Element; e.removeAttributeNS(ODF.xml, 'id'); if (e.nodeName === 'text:h') h.set(e, 'text:is-list-header', 'true'); h.set(e, 'text:style-name', like({ 'fo:break-before': kind, 'fo:margin-top': '0in', ...(line.el.parentElement?.nodeName === 'text:list-item' && !kid(s0 ?? null, 'paragraph-properties')?.hasAttribute('fo:text-indent') ? {} : { 'fo:text-indent': '0in' }) })); line.el.after(e); line.el = e; line.span = null; line.space = true
  }

  // ---- changes, comments, notes

  private region(c: Ctx, kind: 'insertion' | 'deletion' | 'format-change', by: Element): { id: string; region: Element } {
    const h = c.home, id = 'vc' + ++this.ids, region = h.el('text:' + kind, {}, h.el('office:change-info', {}, h.el('dc:creator', {}, att(by, 'author') ?? ''), h.el('dc:date', {}, (att(by, 'date') ?? '').replace(/Z$/, '') || new Date().toISOString().slice(0, 19))))
    h.regions ??= h.el('text:tracked-changes'); const r = h.el('text:changed-region', { 'text:id': id }, region); r.setAttributeNS(ODF.xml, 'xml:id', id); h.regions.append(r); return { id, region }
  }
  private adds(by: Element, line: Line, c: Ctx) {
    const key = `${att(by, 'author')}|${att(by, 'date')}`; if (this.adding?.key === key) return
    if (this.adding) this.stopAdding(line, c)
    const { id } = this.region(c, 'insertion', by); line.el.append(c.home.el('text:change-start', { 'text:change-id': id })); line.span = null; this.adding = { key, id, line }
  }
  private stopAdding(line: Line, c: Ctx) { if (!this.adding) return; line.el.append(c.home.el('text:change-end', { 'text:change-id': this.adding.id })); line.span = null; this.adding = null }
  private removed(e: Element, line: Line, c: Ctx, way: Way) {
    if (this.adding && !way.ins) this.stopAdding(line, c)
    const h = c.home, r = this.region(c, 'deletion', e), p = h.el('text:p', get(line.el, 'text:style-name') ? { 'text:style-name': get(line.el, 'text:style-name') } : {}); r.region.append(p)
    ;(way.to ?? line.el).append(h.el('text:change', { 'text:change-id': r.id })); line.span = null
    this.inline(kids(e), { ...line, el: p, span: null, space: true }, c, { ins: null, del: e, link: '' })
  }
  private opened = new Map<string, { at: Element; name: string }>()
  private comment(id: string, put: (e: Element) => void, h: Home) {
    const k = this.now.said.get(id); if (!k) return
    const n = numOf(k), src = n >= 0 ? this.o.src[n] : null, was = this.old.said.get(id), more = this.now.more.get(id), nameOf = (i: string): string => { const q = this.now.said.get(i), s = this.o.src[numOf(q)]; return get(s, 'office:name') || 'vein' + i }
    let a: Element
    if (src && was && this.old.sign(was, 'word/comments.xml') === this.now.sign(k, 'word/comments.xml')) a = h.doc.importNode(src, true) as Element
    else {
      const ps = kids(k).filter((p) => p.localName === 'p'), same = src && was && kids(was).map(textOf).join('\n') === ps.map(textOf).join('\n')
      a = src ? (h.doc.importNode(src, false) as Element) : h.el('office:annotation', {}); const who = att(k, 'author') ?? '', short = att(k, 'initials') ?? ''
      a.append(h.el('dc:creator', {}, who), h.el('dc:date', {}, (att(k, 'date') ?? '').replace(/Z$/, '') || new Date().toISOString().slice(0, 19))); if (short) a.append(h.el('meta:creator-initials', {}, short))
      if (same) for (const p of kids(src).filter((x) => x.nodeName.startsWith('text:'))) a.append(h.doc.importNode(p, true)); else for (const p of ps) { const l: Line = { el: h.el('text:p'), space: true, base: {}, under: '', size: 12, span: null, own: {} }; this.say(l, { home: h, part: DOC }, textOf(p), null, { ins: null, del: null, link: '' }); a.append(l.el) }
      if (more?.done) h.set(a, 'loext:resolved', 'true'); else a.removeAttribute('loext:resolved')
      if (more?.up) h.set(a, 'loext:parent-name', nameOf(more.up))
    }
    h.set(a, 'office:name', nameOf(id)); put(a); this.opened.set(id, { at: a, name: nameOf(id) })
  }
  private note(kind: string, id: string, mark: string, h: Home): Element {
    const b = this.now.notes.get(kind + id), n = numOf(b), src = n >= 0 ? this.o.src[n] : null, part = `word/${kind}s.xml`, was = this.was.get(n)?.e, twice = this.usedIds.has(n); if (n >= 0) this.usedIds.add(n)
    if (src && b && was && this.old.sign(was, part) === this.now.sign(b, part) && !twice) return h.doc.importNode(src, true) as Element
    const e = h.el('text:note', { 'text:id': src && !twice ? get(src, 'text:id') : 'vn' + ++this.ids, 'text:note-class': kind }), cite = kid(src, 'note-citation'), body = h.el('text:note-body')
    e.append(cite ? h.doc.importNode(cite, true) : h.el('text:note-citation', mark ? { 'text:label': mark } : {}, mark || id), body)
    const keep = [this.joined, this.adding, this.shut, this.top] as const; this.joined = null; this.adding = null; this.shut = null; this.top = false
    if (b) this.flow(kids(b), was ? kids(was) : [], src ? kid(src, 'note-body') : null, body, { home: h, part })
    ;[this.joined, this.adding, this.shut, this.top] = keep
    if (!body.childElementCount) body.append(h.el('text:p')); return e
  }

  // ---- pictures

  /** What could not go along. */
  lost = new Set<string>()

  private picture(path: string): string {
    const b = this.now.pack.files[path.replace(/^\//, '')]
    const name = path.split('/').pop()!; let to = 'Pictures/' + name; for (let n = 1; this.o.odf.zip.has(to) || (this.files.has(to) && this.files.get(to) !== b); n++) to = `Pictures/vein${n}-${name}`
    this.files.set(to, b); return to
  }
  private drawn(e: Element, c: Ctx): Element | null {
    const h = c.home, pr = deep(e, 'docPr')[0], n = numOf(pr), src = n >= 0 ? this.o.src[n] : null, was = this.was.get(n), wasD = was?.e.parentElement?.parentElement ?? null, ext = deep(e, 'extent')[0], cx = Number(ext?.getAttribute('cx') ?? 0), cy = Number(ext?.getAttribute('cy') ?? 0), blip = deep(e, 'blip')[0], img = blip ? this.now.rel(c.part, blip.getAttributeNS(NS.r, 'embed')) : '', size = (x: number) => `${+(x / 914400).toFixed(4)}in`, alt = pr?.getAttribute('descr') ?? ''
    // The other shapes of a group come along with its first.
    if (n < -1) { const g = this.o.src[-2 - n]; if (!g || this.usedIds.has(-2 - n) || this.o.loose.has(-2 - n)) return null; this.usedIds.add(-2 - n); return h.doc.importNode(g, true) as Element }
    if (this.o.loose.has(n) && src?.parentElement === this.o.odf.body) return null
    if (src && wasD) {
      const d = h.doc.importNode(src, true) as Element, f = d.nodeName === 'draw:a' ? kids(d)[0] : d
      if (this.usedIds.has(n)) { h.set(f, 'draw:name', (get(f, 'draw:name') || 'Object') + ' ' + ++this.ids); f.removeAttributeNS(ODF.xml, 'id') } this.usedIds.add(n)
      if (this.old.plain(wasD, was!.part) === this.now.plain(e, c.part)) return d
      const x0 = deep(wasD, 'extent')[0], ox = Number(x0?.getAttribute('cx')), oy = Number(x0?.getAttribute('cy'))
      if (Math.abs(ox - cx) > 9525 || Math.abs(oy - cy) > 9525) { h.set(f, 'svg:width', size(cx)); h.set(f, 'svg:height', size(cy)); for (const k of ['style:rel-width', 'style:rel-height']) f.removeAttributeNS(ODF.style, k.slice(6)) }
      if (img && this.old.rel(was!.part, deep(wasD, 'blip')[0]?.getAttributeNS(NS.r, 'embed') ?? '') !== img) { for (const i of kids(f)) if (i.nodeName === 'draw:image') i.remove(); f.prepend(h.el('draw:image', { 'xlink:href': this.picture(img), 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad' })) }
      if (alt !== (deep(wasD, 'docPr')[0]?.getAttribute('descr') ?? '')) { kid(f, 'desc')?.remove(); if (alt) f.append(h.el('svg:desc', {}, alt)) }
      const tx = deep(e, 'txbxContent')[0], t0 = deep(wasD, 'txbxContent')[0], hold = kid(f, 'text-box') ?? f, from = src.nodeName === 'draw:frame' ? kid(src, 'text-box') : src
      if (tx && t0 && from && this.old.plain(t0, was!.part) !== this.now.plain(tx, c.part)) { for (const k of kids(hold)) if (this.holds(k)) k.remove(); const top = this.top; this.top = false; this.flow(kids(tx), kids(t0), from, hold, c); this.top = top }
      return d
    }
    const words = deep(e, 'txbxContent')[0], old = deep(e, 'imagedata')[0], drawnBy = old?.parentElement?.getAttribute('style') ?? '', side0 = (k: string) => { const m = new RegExp(`(?:^|;)\\s*${k}:([\\d.]+)(pt|in|cm|mm|px)`).exec(drawnBy); return m ? (pts(m[1] + m[2]) ?? 0) * 12700 : 0 }
    // Pictures as Word had them before 2007, and what other programs left in the letter.
    if (!img && !words && old) { const at = this.now.rel(c.part, old.getAttributeNS(NS.r, 'id')); if (at && side0('width') && side0('height')) return h.el('draw:frame', { 'draw:style-name': h.style('graphic', '', [['graf', h.el('style:graphic-properties', { 'style:vertical-pos': 'top', 'style:vertical-rel': 'baseline' })]]), 'draw:name': 'Picture ' + ++this.ids, 'text:anchor-type': 'as-char', 'svg:width': size(side0('width')), 'svg:height': size(side0('height')), 'draw:z-index': 0 }, h.el('draw:image', { 'xlink:href': this.picture(at), 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad' })) }
    if ((!img && !words) || !cx) { this.lost.add(deep(e, 'chart').length ? 'charts' : e.localName === 'object' ? 'objects' : 'shapes'); const t = textOf(e); return t ? h.el('text:span', {}, t) : null }
    const a = deep(e, 'anchor')[0], side = (k: string) => deep(a ?? e, 'position' + k)[0], at = (k: string) => Number(kid(side(k), 'posOffset')?.textContent ?? 0), al = (k: string) => kid(side(k), 'align')?.textContent ?? '', wrap = a ? (deep(a, 'wrapSquare')[0] || deep(a, 'wrapTight')[0] || deep(a, 'wrapThrough')[0] ? 'parallel' : deep(a, 'wrapTopAndBottom')[0] ? 'none' : 'run-through') : null
    const st = h.style('graphic', this.o.odf.style('graphic', 'Graphics', h.scope) ? 'Graphics' : '', [['graf', h.el('style:graphic-properties', a ? { 'style:wrap': wrap, 'style:run-through': a.getAttribute('behindDoc') === '1' ? 'background' : 'foreground', 'style:horizontal-pos': al('H') || 'from-left', 'style:horizontal-rel': side('H')?.getAttribute('relativeFrom') === 'page' ? 'page' : 'paragraph', 'style:vertical-pos': { center: 'middle' }[al('V')] ?? (al('V') || 'from-top'), 'style:vertical-rel': side('V')?.getAttribute('relativeFrom') === 'page' ? 'page' : 'paragraph' } : { 'style:vertical-pos': 'top', 'style:vertical-rel': 'baseline' })]].map(([k, g]) => { if (words) this.boxLook(e, g as Element, h); return [k, g] as [Kind, Element] }))
    if (words) {
      const box = h.el('draw:text-box', {}), held = this.top; this.top = false; this.flow(kids(words), [], null, box, c); this.top = held
      return h.el('draw:frame', { 'draw:style-name': st, 'draw:name': (pr?.getAttribute('name') || 'Box') + ' ' + ++this.ids, 'text:anchor-type': a ? 'paragraph' : 'as-char', ...(a ? { 'svg:x': size(at('H')), 'svg:y': size(at('V')) } : {}), 'svg:width': size(cx), 'svg:height': size(cy), 'draw:z-index': 0 }, box)
    }
    return h.el('draw:frame', { 'draw:style-name': st, 'draw:name': (pr?.getAttribute('name') || 'Picture') + ' ' + ++this.ids, 'text:anchor-type': a ? 'paragraph' : 'as-char', ...(a ? { 'svg:x': size(at('H')), 'svg:y': size(at('V')) } : {}), 'svg:width': size(cx), 'svg:height': size(cy), 'draw:z-index': 0 }, h.el('draw:image', { 'xlink:href': this.picture(img), 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad' }), ...(alt ? [h.el('svg:desc', {}, alt)] : []))
  }

  /** The ground, the line and the room inside of a box with words. */
  private boxLook(e: Element, g: Element, h: Home) {
    const sp = deep(e, 'spPr')[0], ln = kid(sp, 'ln'), ink = (f: Element | null) => { const c = kid(f, 'srgbClr') ?? kid(f, 'schemeClr'), v = c?.getAttribute('val') ?? ''; return !c ? null : c.localName === 'srgbClr' ? '#' + v.toLowerCase() : ((t) => (t ? '#' + t.toLowerCase() : null))(this.theme({ tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' }[v] ?? v)) }, body = deep(e, 'bodyPr')[0]
    const fill = ink(kid(sp, 'solidFill')), line = kid(ln, 'noFill') ? null : ink(kid(ln, 'solidFill')) ?? (ln ? '#000000' : null)
    h.set(g, 'draw:fill', fill ? 'solid' : 'none'); if (fill) { h.set(g, 'draw:fill-color', fill); h.set(g, 'fo:background-color', fill) }
    h.set(g, 'fo:border', line ? `${+(Number(ln?.getAttribute('w') ?? 9525) / 12700).toFixed(2)}pt solid ${line}` : 'none')
    for (const [k, n, v] of [['left', 'lIns', 91440], ['top', 'tIns', 45720], ['right', 'rIns', 91440], ['bottom', 'bIns', 45720]] as const) h.set(g, 'fo:padding-' + k, `${+(Number(body?.getAttribute(n) ?? v) / 914400).toFixed(4)}in`)
  }
  /** A formula is a small file of its own inside the letter. */
  private formula(m: Element, h: Home): Element {
    let name: string; do name = 'Formula ' + ++this.ids; while (this.o.odf.zip.has(name + '/content.xml'))
    this.files.set(name + '/content.xml', strToU8('<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(formula(m)).replace(/ style="font-weight:bold"/g, ' mathvariant="bold"'))); this.files.set(name + '/', new Uint8Array())
    return h.el('draw:frame', { 'draw:style-name': h.style('graphic', '', [['graf', h.el('style:graphic-properties', { 'style:vertical-pos': 'middle', 'style:vertical-rel': 'text' })]]), 'draw:name': name, 'text:anchor-type': 'as-char', 'draw:z-index': 0 }, h.el('draw:object', { 'xlink:href': './' + name, 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad' }))
  }

  // ---- tables

  private table(t: Element, c: Ctx): Element {
    const h = c.home, odf = this.o.odf, n = idOf(t), src = n >= 0 ? this.o.src[n] : null, was = this.was.get(n)?.e.parentElement ?? null, twice = this.usedIds.has(n); this.usedIds.add(n)
    const grid = (e: Element | null) => kids(kid(e, 'tblGrid')).map((g) => Number(att(g, 'w')) || 0), g = grid(t), g0 = grid(was), same = g.length === g0.length && g.every((w, i) => Math.abs(w - g0[i]) < 24), sum = g.reduce((a, b) => a + b, 0), sum0 = g0.reduce((a, b) => a + b, 0)
    const e = src ? (h.doc.importNode(src, false) as Element) : h.el('table:table', { 'table:name': 'Table' + ++this.ids }); if (src && twice) h.set(e, 'table:name', get(src, 'table:name') + ' ' + ++this.ids)
    const p = kid(t, 'tblPr'), jc = val(kid(p, 'jc')), look = src ? odf.full('table', get(src, 'table:style-name'), h.scope, 'table') : {}, ind = Number(att(kid(p, 'tblInd'), 'w') ?? 0), align = { center: 'center', right: 'right', end: 'right' }[jc ?? ''] ?? null, changed = this.now.plain(p, c.part) !== this.old.plain(kid(was, 'tblPr'), c.part)
    if (!src || Math.abs(sum - sum0) > 30 || changed) { const own: Props = { ...look, 'style:width': inch(sum), 'table:align': align ?? (look['table:align'] && !changed && look['table:align'] !== 'margins' ? look['table:align'] : 'left') }; delete own['style:rel-width']; if (!src && !align && (ind || this.sticks)) own['fo:margin-left'] = inch(ind - (this.sticks ? Number(att(kid(kid(p, 'tblCellMar'), 'left'), 'w') ?? 108) : 0)); const st = h.style('table', '', [['table', h.el('style:table-properties', own)]], src ? this.master('table', get(src, 'table:style-name'), h.scope) : {}); h.set(e, 'table:style-name', st) }
    if (src && same) for (const k of kids(src)) { if (/^(table:table-column|table:table-columns|table:table-header-columns|table:table-column-group|table:title|table:desc|text:soft-page-break|office:forms)$/.test(k.nodeName)) e.append(h.doc.importNode(k, true)) } else for (const w of g) e.append(h.el('table:table-column', { 'table:style-name': h.style('table-column', '', [['col', h.el('style:table-column-properties', { 'style:column-width': inch(w) })]]) }))
    const rows = kids(t).flatMap(function open(r: Element): Element[] { return r.localName === 'tr' ? [r] : r.localName === 'sdt' ? kids(kid(r, 'sdtContent')).flatMap(open) : [] }), cells = (r: Element) => kids(r).flatMap(function open(x: Element): Element[] { return x.localName === 'tc' ? [x] : x.localName === 'sdt' ? kids(kid(x, 'sdtContent')).flatMap(open) : [] })
    const layout = rows.map((r) => { let at = Number(val(kid(kid(r, 'trPr'), 'gridBefore')) ?? 0); return cells(r).map((x) => { const q = kid(x, 'tcPr'), span = Number(val(kid(q, 'gridSpan')) ?? 1), m = kid(q, 'vMerge'), k = { x, at, span, goes: !!m && val(m) !== 'restart', starts: !!m && val(m) === 'restart', down: 1 }; at += span; return k }) })
    for (let r = 0; r < rows.length; r++) for (const k of layout[r]) if (k.starts) for (let q = r + 1; q < rows.length && layout[q].some((y) => y.goes && y.at === k.at && y.span === k.span); q++) k.down++
    const held = this.top; this.top = false
    let head: Element | null = null
    for (let r = 0; r < rows.length; r++) {
      const tr = rows[r], rn = numOf(tr), rs = rn >= 0 ? this.o.src[rn] : null, old = this.was.get(rn)?.e, isHead = !!kid(kid(tr, 'trPr'), 'tblHeader') && (r === 0 || !!head), times = Math.max(1, Number(get(rs, 'table:number-rows-repeated') || 1)); let out: Element
      const sameRow = (y: Element | undefined, i: number) => !!y && !!old && numOf(y) === rn && this.old.sign(old, c.part) === this.now.sign(y, c.part) && this.spans(old) === this.spans(y) && i >= 0
      if (rs && same && Array.from({ length: times }, (_, i) => sameRow(rows[r + i], i)).every(Boolean) && !this.usedRows.has(rs)) { 
        out = h.doc.importNode(rs, true) as Element; this.usedRows.add(rs)
        // A cell that reaches down may reach further now, or less far.
        const tall = layout[r].filter((k) => k.starts); kids(out).filter((x) => Number(get(x, 'table:number-rows-spanned') || 1) > 1).forEach((x, i) => { const d = tall[i]?.down ?? 1; if (d > 1) h.set(x, 'table:number-rows-spanned', String(d)); else x.removeAttributeNS(ODF.table, 'number-rows-spanned') })
        r += times - 1
      }
      else {
        out = rs ? (h.doc.importNode(rs, false) as Element) : h.el('table:table-row'); out.removeAttributeNS(ODF.table, 'number-rows-repeated')
        const tp = kid(tr, 'trPr'), ht = kid(tp, 'trHeight'), keep = on(kid(tp, 'cantSplit')); if (!rs && (ht || keep)) h.set(out, 'table:style-name', h.style('table-row', '', [['row', h.el('style:table-row-properties', { [att(ht, 'hRule') === 'exact' ? 'style:row-height' : 'style:min-row-height']: ht ? inch(Number(val(ht))) : null, 'fo:keep-together': keep ? 'always' : null })]]))
        const before = Number(val(kid(tp, 'gridBefore')) ?? 0); for (let i = 0; i < before; i++) out.append(h.el('table:table-cell', {}, h.el('text:p')))
        for (const k of layout[r]) { if (k.goes && this.above(layout, r, k)) { for (let i = 0; i < k.span; i++) out.append(h.el('table:covered-table-cell')); continue } out.append(this.cell(k, t, c)); for (let i = 1; i < k.span; i++) out.append(h.el('table:covered-table-cell')) }
        const wide = layout[r].reduce((a, k) => Math.max(a, k.at + k.span), before); for (let i = wide; i < g.length; i++) out.append(h.el('table:table-cell', {}, h.el('text:p')))
      }
      if (isHead) { if (!head) e.append(head = h.el('table:table-header-rows')); head.append(out) } else { head = null; e.append(out) }
    }
    this.top = held; return e
  }
  private usedRows = new Set<Element>()
  private spans(r: Element) { return deep(r, 'tcPr').map((p) => `${val(kid(p, 'gridSpan')) ?? 1}${kid(p, 'vMerge') ? val(kid(p, 'vMerge')) ?? 'c' : ''}`).join() }
  private above(l: { at: number; span: number; goes: boolean; starts: boolean }[][], r: number, k: { at: number; span: number }) { for (let q = r - 1; q >= 0; q--) { const y = l[q].find((z) => z.at === k.at && z.span === k.span); if (!y) return false; if (y.starts) return true; if (!y.goes) return false } return false }
  private cell(k: { x: Element; span: number; down: number }, t: Element, c: Ctx): Element {
    const h = c.home, odf = this.o.odf, tp = kid(k.x, 'tcPr'), n = numOf(tp), src = n >= 0 && this.o.src[n]?.nodeName === 'table:table-cell' ? this.o.src[n] : null, was = this.was.get(n)?.e ?? null, old = was?.parentElement ?? null, twice = this.usedIds.has(n); this.usedIds.add(n)
    const spans = (e: Element) => { for (const [a, v] of [['columns', k.span], ['rows', k.down]] as const) if (v > 1) h.set(e, `table:number-${a}-spanned`, String(v)); else e.removeAttributeNS(ODF.table, `number-${a}-spanned`); e.removeAttributeNS(ODF.table, 'number-columns-repeated'); return e }
    const row = src?.parentElement, st = get(src, 'table:style-name') || get(row, 'table:default-cell-style-name')
    if (src && old && !twice && this.old.sign(old, c.part) === this.now.sign(k.x, c.part)) return spans(h.doc.importNode(src, true) as Element)
    const e = src ? (h.doc.importNode(src, false) as Element) : h.el('table:table-cell', { 'office:value-type': 'string' }), look = (p: Element | null, whole: Element | null): Props => {
      const o: Props = {}, b = kid(p, 'tcBorders') ?? kid(kid(whole, 'tblPr'), 'tblBorders'), m = kid(p, 'tcMar') ?? kid(kid(whole, 'tblPr'), 'tblCellMar'), f = att(kid(p, 'shd'), 'fill'), v = val(kid(p, 'vAlign'))
      for (const s of ['top', 'left', 'bottom', 'right']) { const x = kid(b, s) ?? kid(b, s === 'left' ? 'start' : s === 'right' ? 'end' : '-') ?? kid(b, /top|bottom/.test(s) ? 'insideH' : 'insideV'); if (x) o['fo:border-' + s] = layoutOut(parse(new XMLSerializer().serializeToString(wrapBorder(x, s))))['fo:border-' + s] ?? 'none'; const y = att(kid(m, s), 'w'); if (y !== null) o['fo:padding-' + s] = inch(Number(y)) }
      if (f && /^[0-9a-f]{6}$/i.test(f)) o['fo:background-color'] = '#' + f.toLowerCase(); if (v && v !== 'top') o['style:vertical-align'] = v === 'center' ? 'middle' : 'bottom'
      return o
    }
    if (!src || (was && this.old.plain(was, c.part) !== this.now.plain(tp, c.part))) {
      const a = look(tp, t), b = look(was, null), own = wide(src ? odf.full('table-cell', st, h.scope, 'cell') : { 'fo:padding': '0.0382in' }); for (const q of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[q] !== b[q]) { if (a[q] !== undefined) own[q] = a[q]; else delete own[q] }
      h.set(e, 'table:style-name', h.style('table-cell', '', [['cell', h.el('style:table-cell-properties', own)]]))
    }
    const inside = kids(k.x).filter((b) => b.localName !== 'tcPr'), last = inside.at(-1); if (inside.length > 1 && last?.localName === 'p' && numOf(last) < 0 && !kids(last).length && inside.at(-2)!.localName !== 'p') inside.pop()
    const typed = old && textOf(old) !== textOf(k.x); if (typed && src?.hasAttribute('office:value-type')) h.set(e, 'office:value-type', 'string')
    if (typed) for (const a of ['office:value', 'office:date-value', 'office:time-value', 'office:boolean-value', 'office:string-value', 'table:formula', 'calcext:value-type']) e.removeAttribute(a)
    this.flow(inside, old ? kids(old).filter((b) => b.localName !== 'tcPr') : [], src, spans(e), c); if (!e.childElementCount) e.append(h.el('text:p')); return e
  }

  // ---- pages

  private master(family: string, style: string, scope: Scope): Props { const m = this.o.odf.style(family, style, scope)?.el.getAttribute('style:master-page-name'); return m ? { 'style:master-page-name': m } : {} }
  private masterFor: string[] = []
  /** Says at the first piece of every section which kind of page it starts, and takes that away where no section starts any more. */
  private pages(to: Element) {
    const h = this.content, odf = this.o.odf, used = new Map<string, string>(), all = [...odf.masters.keys()], lead = odf.masters.has('Standard') ? 'Standard' : all[0] ?? '', starts = new Map(this.starts.map((s) => [s.el, s.k]))
    let flowing = lead
    for (const [k, s] of this.sects.entries()) {
      const n = numOf(s.el), was = this.o.sects.get(n), before = this.was.get(n)?.e ?? null, el = this.starts.find((x) => x.k === k)?.el, sign = pageSign(s.el)
      let m = was?.first ?? was?.master ?? flowing
      if (!s.el) { this.masterFor[k] = m; continue }
      const target = was?.master ?? m, cols = Number(att(kid(s.el, 'cols'), 'num') ?? 1)
      const flows = val(kid(s.el, 'type')) === 'continuous' && k > 0
      if (flows) { if (cols > 1 && was?.wrap === null && el && el.parentElement === to) this.columns(s, k, to, el); m = flowing; this.masterFor[k] = this.masterFor[k - 1] ?? target; continue }
      if (odf.styles && sign !== (used.get(target) ?? pageSign(before))) {
        if (used.has(target) || (!was && !this.o.fresh)) { const t = this.newMaster(target, s.el); this.masterFor[k] = t; m = t } else { this.layout(target, s.el, before); if (was?.first) this.layout(was.first, s.el, before); this.masterFor[k] = target }
      } else this.masterFor[k] = target
      if (!used.has(target)) used.set(target, sign)
      if (el && (k > 0 || m !== lead)) this.turn(el, m, h); flowing = m
    }
    // Pieces that started a page style and now stand somewhere else.
    for (const e of to.getElementsByTagName('*')) { if (!/^(text:(p|h)|table:table)$/.test(e.nodeName)) continue; const fam = e.nodeName === 'table:table' ? 'table' : 'paragraph', st = this.autoStyle(fam, get(e, fam === 'table' ? 'table:style-name' : 'text:style-name')), at = starts.get(e); if (st && st.getAttribute('style:master-page-name') && at === undefined) this.turn(e, null, h) }
  }
  private autoStyle(family: string, name: string): Element | null { return this.content.autos.get(family + '/' + name) ?? null }
  private turn(e: Element, master: string | null, h: Home) {
    const fam = e.nodeName === 'table:table' ? 'table' : 'paragraph', attr = fam === 'table' ? 'table:style-name' : 'text:style-name', name = get(e, attr), s = this.autoStyle(fam, name); if ((s?.getAttribute('style:master-page-name') ?? null) === master) return
    const more: Props = {}; if (s) for (const a of s.attributes) if (!/^style:(name|family|parent-style-name|master-page-name)$/.test(a.name) && !a.name.startsWith('xmlns')) more[a.name] = a.value
    if (master) more['style:master-page-name'] = master
    const parts = s ? kids(s).map(copy) : []; for (const p of parts) if (p.nodeName === 'style:paragraph-properties') { if (master) p.removeAttributeNS(ODF.fo, 'break-before'); else p.removeAttributeNS(ODF.style, 'page-number') }
    h.set(e, attr, h.style(fam, s ? get(s, 'style:parent-style-name') : name, parts.map((p) => ['para', p]), more))
  }
  private newMaster(from: string, s: Element): string {
    const st = this.styles, box = kid(st.doc.documentElement, 'master-styles')!, src = kids(box).find((m) => get(m, 'style:name') === from)!, m = copy(src); let name: string; do name = `Vein${++this.ids}`; while (this.o.odf.masters.has(name))
    st.set(m, 'style:name', name); m.removeAttributeNS(ODF.style, 'display-name'); m.removeAttributeNS(ODF.style, 'next-style-name'); src.after(m)
    const lay = kids(st.auto).find((l) => l.nodeName === 'style:page-layout' && get(l, 'style:name') === get(src, 'style:page-layout-name')); if (lay) { const l = copy(lay); st.set(l, 'style:name', name); lay.after(l); st.set(m, 'style:page-layout-name', name) }
    this.layout(name, s, null); return name
  }
  /** Paper, margins and columns of a kind of page, as the section says them. */
  private layout(master: string, s: Element, was: Element | null) {
    const st = this.styles, m = kids(kid(st.doc.documentElement, 'master-styles')).find((x) => get(x, 'style:name') === master), l = kids(st.auto).find((x) => x.nodeName === 'style:page-layout' && get(x, 'style:name') === get(m, 'style:page-layout-name')); if (!l) return
    let p = kid(l, 'page-layout-properties'); if (!p) l.prepend(p = st.el('style:page-layout-properties'))
    for (const k of ['margin', 'padding', 'border']) { const v = p.getAttribute('fo:' + k); if (v && k === 'margin') { p.removeAttributeNS(ODF.fo, k); for (const d of ['top', 'right', 'bottom', 'left']) if (!p.hasAttribute(`fo:margin-${d}`)) st.set(p, `fo:margin-${d}`, v) } }
    const a = (e: Element | null, k: string, n: string) => Number(att(kid(e, k), n) ?? 0), is = (k: string, n: string) => a(s, k, n) !== a(was, k, n)
    if (is('pgSz', 'w') || is('pgSz', 'h')) { st.set(p, 'fo:page-width', inch(a(s, 'pgSz', 'w'))); st.set(p, 'fo:page-height', inch(a(s, 'pgSz', 'h'))); st.set(p, 'style:print-orientation', a(s, 'pgSz', 'w') > a(s, 'pgSz', 'h') ? 'landscape' : 'portrait') }
    for (const k of ['left', 'right']) if (is('pgMar', k)) st.set(p, 'fo:margin-' + k, inch(a(s, 'pgMar', k)))
    for (const [k, edge] of [['top', 'header'], ['bottom', 'footer']] as const) if (is('pgMar', k) || is('pgMar', edge)) {
      const has = kids(m).some((e) => e.nodeName === 'style:' + edge && get(e, 'style:display') !== 'false'), from = Math.abs(a(s, 'pgMar', k)), near = a(s, 'pgMar', edge)
      st.set(p, 'fo:margin-' + k, inch(has ? Math.min(near, from) : from)); if (has) this.edgeRoom(l, edge, Math.max(0, from - near), st)
    }
    const cols = kid(s, 'cols'), n = Number(att(cols, 'num') ?? 1); if (this.now.plain(cols, DOC) !== this.old.plain(kid(was, 'cols'), DOC)) { kid(p, 'columns')?.remove(); if (n > 1) p.append(this.cols(cols!, st)) }
  }
  private edgeRoom(l: Element, edge: 'header' | 'footer', room: number, st: Home) {
    let box = kid(l, edge + '-style'); if (!box) { box = st.el(`style:${edge}-style`); if (edge === 'header') (kid(l, 'page-layout-properties') ?? l.firstElementChild)!.after(box); else l.append(box) }
    let q = kid(box, 'header-footer-properties'); if (!q) box.append(q = st.el('style:header-footer-properties', { [edge === 'header' ? 'fo:margin-bottom' : 'fo:margin-top']: inch(Math.min(283, Math.max(0, room - 280))) }))
    if (q.hasAttribute('svg:height')) st.set(q, 'svg:height', inch(room)); else st.set(q, 'fo:min-height', inch(room))
    const gap = edge === 'header' ? 'fo:margin-bottom' : 'fo:margin-top'; if ((tw(q.getAttribute(gap)) ?? 0) + 280 > room) st.set(q, gap, inch(Math.max(0, room - 280)))
  }
  private cols(c: Element, h: Home): Element { const n = Number(att(c, 'num') ?? 1), each = kids(c).filter((x) => x.localName === 'col'), gap = Number(att(c, 'space') ?? 720), e = h.el('style:columns', { 'fo:column-count': n, 'fo:column-gap': inch(gap) }); if (on(c) && /^(1|true|on)$/.test(att(c, 'sep') ?? '')) e.append(h.el('style:column-sep', { 'style:width': '0.0071in', 'style:color': '#000000', 'style:height': '100%' })); for (let i = 0; i < n; i++) { const w = Number(att(each[i] ?? null, 'w') ?? 1000), sp = each[i] ? Number(att(each[i], 'space') ?? 0) : gap, sb = each[i - 1] ? Number(att(each[i - 1], 'space') ?? 0) : gap; e.append(h.el('style:column', { 'style:rel-width': `${each[i] ? w : 1000}*`, 'fo:start-indent': inch(i ? sb / 2 : 0), 'fo:end-indent': inch(i < n - 1 ? sp / 2 : 0) })) } return e }
  /** Columns in the middle of a page are a section here. */
  private columns(s: Sect, k: number, to: Element, el: Element) {
    const h = this.content, p = h.el('style:section-properties', {}, this.cols(kid(s.el, 'cols')!, h)), box = h.el('text:section', { 'text:style-name': h.style('section', '', [['section', p]]), 'text:name': 'Section ' + ++this.ids }), next = this.starts.find((x) => x.k === k + 1)?.el; el.before(box)
    for (let e: Element | null = el; e && e !== next;) { const n: Element | null = e.nextElementSibling; box.append(e); e = n } void to
  }

  // ---- headers and footers

  private edges() {
    if (!this.o.odf.styles) return
    const done = new Set<string>()
    for (const [k, s] of this.sects.entries()) {
      const master = this.masterFor[k]; if (!s.el || !master) continue
      const was = this.was.get(numOf(s.el))?.e ?? null, first = this.o.sects.get(numOf(s.el))?.first
      for (const edge of ['header', 'footer'] as const) for (const type of ['default', 'even', 'first'] as const) {
        const ref = (x: Element | null, side: Side) => { const r = kids(x).find((e) => e.localName === edge + 'Reference' && (att(e, 'type') ?? 'default') === type); return r ? side.rel(DOC, r.getAttributeNS(NS.r, 'id')).slice(1) : '' }
        const part = ref(s.el, this.now), before = ref(was, this.old), origin = part ? this.o.edges.get(part) : undefined, a = part ? this.now.part(part) : null, b = part ? this.old.part(part) : null
        if (!part && !before) continue
        const to = type === 'first' && first ? first : origin && this.masterFor.includes(origin.master) ? origin.master : master, el = type === 'first' && first ? 'style:' + edge : `style:${edge}${{ default: '', even: '-left', first: '-first' }[type]}`, key = to + el
        if (done.has(key)) continue
        const shown = type !== 'first' || on(kid(s.el, 'titlePg')), wasShown = type !== 'first' || on(kid(was, 'titlePg'))
        if (part && part === before && a && b && this.old.sign(b.documentElement, part) === this.now.sign(a.documentElement, part) && shown === wasShown && to === (origin?.master ?? to)) continue
        done.add(key)
        const st = this.styles, m = kids(kid(st.doc.documentElement, 'master-styles')).find((x) => get(x, 'style:name') === to); if (!m) continue
        const old = kids(m).find((e) => e.nodeName === el) ?? null, src = origin && origin.n >= 0 ? this.o.src[origin.n] : null
        if (!part || !a || !shown) { if (old) st.set(old, 'style:display', 'false'); continue }
        if (origin && origin.n < 0 && !textOf(a.documentElement) && !deep(a, 'drawing').length) continue
        const e = old ? (old.cloneNode(false) as Element) : st.el(el); e.removeAttributeNS(ODF.style, 'display')
        st.regions = null; this.top = false; this.flow(kids(a.documentElement), b ? kids(b.documentElement) : [], src, e, { home: st, part })
        const keep = new Set([...e.getElementsByTagName('*')].map((x) => get(x, 'text:change-id')).filter(Boolean)), oldR = src ? kid(src, 'tracked-changes') : null, reg = st.el('text:tracked-changes'); for (const r of [...kids(oldR), ...kids(st.regions)]) if (keep.has(get(r, 'text:id') || get(r, 'xml:id'))) reg.append(st.doc.importNode(r, true)); if (reg.childElementCount) e.prepend(reg); st.regions = null
        this.repair(e)
        if (old) old.replaceWith(e); else { const order = ['style:header', 'style:header-left', 'style:header-first', 'style:footer', 'style:footer-left', 'style:footer-first'], next = kids(m).find((x) => order.indexOf(x.nodeName) > order.indexOf(el)); m.insertBefore(e, next ?? kids(m).find((x) => !order.includes(x.nodeName)) ?? null) }
        if (!old && !kids(m).some((x) => x !== e && x.nodeName.startsWith('style:' + edge))) {
          const l = kids(st.auto).find((x) => x.nodeName === 'style:page-layout' && get(x, 'style:name') === get(m, 'style:page-layout-name')), p = kid(l, 'page-layout-properties'), side = edge === 'header' ? 'top' : 'bottom', mar = kid(s.el, 'pgMar'), from = Math.abs(Number(att(mar, side) ?? 1440)), near = Math.min(from, Number(att(mar, edge) ?? 720))
          if (l && p) { const v = p.getAttribute('fo:margin'); if (v) { p.removeAttributeNS(ODF.fo, 'margin'); for (const d of ['top', 'right', 'bottom', 'left']) if (!p.hasAttribute('fo:margin-' + d)) st.set(p, 'fo:margin-' + d, v) } st.set(p, 'fo:margin-' + side, inch(near)); this.edgeRoom(l, edge, from - near, st) }
        }
        // A page that differs by left and right needs both said.
        if (type === 'even' && !kids(m).some((x) => x.nodeName === 'style:' + edge)) m.insertBefore(st.el('style:' + edge, {}, st.el('text:p')), e)
      }
    }
  }

  // ---- the last touches

  private tracking(to: Element, at: number) {
    const h = this.content, on = !!kid(this.now.part('word/settings.xml')?.documentElement ?? null, 'trackRevisions'), was = !!kid(this.old.part('word/settings.xml')?.documentElement ?? null, 'trackRevisions')
    const ids = new Set([...to.getElementsByTagName('*')].map((x) => get(x, 'text:change-id')).filter(Boolean)); let r = h.regions
    for (const x of kids(r)) if (!ids.has(get(x, 'text:id') || get(x, 'xml:id'))) x.remove()
    if (on && !r) r = h.regions = h.el('text:tracked-changes')
    if (!r) return
    if (on !== was) { if (on) r.removeAttributeNS(ODF.text, 'track-changes'); else h.set(r, 'text:track-changes', 'false') } else if (!on && !r.hasAttribute('text:track-changes')) h.set(r, 'text:track-changes', 'false')
    if (!r.childElementCount && !on) { r.remove(); return }
    if (!r.parentNode) { const f = kids(to).find((e) => !/^(office:forms|office:annotation)$/.test(e.nodeName)); to.insertBefore(r, f ?? null) }
  }
  /** What lost its other half goes. */
  private repair(to: Element) {
    const all = [...to.getElementsByTagName('*')]
    for (const [a, b, k] of [['text:change-start', 'text:change-end', 'text:change-id'], ['text:bookmark-start', 'text:bookmark-end', 'text:name'], ['text:reference-mark-start', 'text:reference-mark-end', 'text:name']]) {
      const s = all.filter((e) => e.nodeName === a), t = all.filter((e) => e.nodeName === b), S = new Set<string>(), T = new Set<string>(t.map((e) => get(e, k)))
      for (const e of s) { const n = get(e, k); if (S.has(n) || !T.has(n)) { if (a === 'text:change-start' && !T.has(n) && !S.has(n)) { let p = e.parentElement; while (p && !/^text:(p|h)$/.test(p.nodeName)) p = p.parentElement; p?.append(e.ownerDocument.createElementNS(ODF.text, b)); (p?.lastElementChild as Element | undefined)?.setAttributeNS(ODF.text, k, n); S.add(n); T.add(n) } else e.remove() } else S.add(n) }
      const D = new Set<string>(); for (const e of t) { const n = get(e, k); if (!S.has(n) || D.has(n)) e.remove(); D.add(n) }
    }
    const A = new Set(all.filter((e) => e.nodeName === 'office:annotation').map((e) => get(e, 'office:name'))); for (const e of all) if (e.nodeName === 'office:annotation-end' && !A.has(get(e, 'office:name'))) e.remove()
  }
  private pack(): Bytes {
    const z = this.o.odf.zip.copy(); z.put('content.xml', this.content.doc); if (this.stylesDoc) z.put('styles.xml', this.stylesDoc.doc)
    if (this.files.size) { const m = z.xml('META-INF/manifest.xml'); for (const [p, b] of this.files) { if (!p.endsWith('/')) z.put(p, b); if (m) { const e = m.createElementNS(ODF.manifest, 'manifest:file-entry'); e.setAttributeNS(ODF.manifest, 'manifest:full-path', p); e.setAttributeNS(ODF.manifest, 'manifest:media-type', p.endsWith('/') ? 'application/vnd.oasis.opendocument.formula' : p.endsWith('.xml') ? 'text/xml' : `image/${{ jpg: 'jpeg', svg: 'svg+xml' }[p.split('.').pop()!] ?? p.split('.').pop()}`); m.documentElement.append(e) } } if (m) z.put('META-INF/manifest.xml', m) }
    return packOdf(z)
  }
}
/** The kind of file must come first, and as it is. */
export function packOdf(z: Package): Bytes { const o: Zippable = {}, t = new Date(2000, 0, 1); for (const p of ['mimetype', ...z.order.filter((x) => x !== 'mimetype')]) if (z.files[p]) o[p] = [z.files[p], { level: p === 'mimetype' || /\.(png|jpe?g|gif|webp)$/i.test(p) ? 0 : 6, mtime: t }]; return zipSync(o) as Bytes }

interface Way { ins: Element | null; del: Element | null; link: string; to?: Element }
interface Listing { stack: Element[]; nums: string[]; from: Element | null; last: Element | null }
interface Sect { el: Element }
const sections = (blocks: Element[]): Sect[] => blocks.flatMap((b) => (b.localName === 'sectPr' ? [b] : (b.localName === 'p' ? [b] : deep(b, 'p')).flatMap((p) => { const s = kid(kid(p, 'pPr'), 'sectPr'); return s ? [s] : [] }))).map((el) => ({ el }))
const pageSign = (s: Element | null): string => { const a = (k: string, n: string) => Math.round(Math.abs(Number(att(kid(s, k), n) ?? 0)) / 12), c = kid(s, 'cols'); return s ? [a('pgSz', 'w'), a('pgSz', 'h'), ...['top', 'right', 'bottom', 'left', 'header', 'footer'].map((n) => a('pgMar', n)), att(c, 'num') ?? 1, att(c, 'num') ? att(c, 'space') : '', kids(c).map((x) => att(x, 'w')).join()].join('|') : '' }
const numId = (p: Element) => val(kid(kid(kid(p, 'pPr'), 'numPr'), 'numId'))
const firstLine = (e: Element): Element | null => (/^text:(p|h)$/.test(e.nodeName) ? e : [...e.getElementsByTagName('*')].find((x) => /^text:(p|h)$/.test(x.nodeName)) ?? null)
/** The paragraph or table that says which page a piece starts on. */
const firstBlock = (e: Element): Element => (e.nodeName === 'table:table' ? e : [...[e], ...e.getElementsByTagName('*')].find((x) => /^(text:(p|h)|table:table)$/.test(x.nodeName)) ?? e)
/** Whether anything to see comes after this in its paragraph. */
const rest = (e: Element): boolean => { for (let x: Element = e; x.localName !== 'p'; x = x.parentElement!) { for (let q = x.nextElementSibling; q; q = q.nextElementSibling) if ([q, ...q.getElementsByTagName('*')].some((k) => /^(t|delText|tab|br|drawing|pict|object|sym|oMath|\w+noteReference|noBreakHyphen)$/.test(k.localName) && !/^(tabs)$/.test(k.parentElement!.localName))) return true; if (!x.parentElement) break } return false }
/** "All four sides" said for each. */
function wide(p: Props): Props { const o = { ...p }; for (const k of ['fo:margin', 'fo:border', 'fo:padding']) if (o[k]) { for (const s of ['top', 'right', 'bottom', 'left']) o[`${k}-${s}`] ??= o[k]; delete o[k] } return o }
function wrapBorder(x: Element, side: string): Element { const d = x.ownerDocument, b = d.createElementNS(NS.w, 'w:pBdr'), e = d.createElementNS(NS.w, 'w:' + side); for (const a of x.attributes) e.setAttributeNS(a.namespaceURI, a.name, a.value); b.append(e); return b }
