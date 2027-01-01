/** A letter of Word said in the words of Rich Text, piece by piece, so that two of them can be compared and written. */
import { att, deep, kid, kids, NS, Package } from './ooxml'
import { edgeOf, edgeWords, groundOf, groundWords, hex, inkOf, inkWords, over, paraOf, paraWords, type Look, type Part, type Theme } from './rtflook'
import { mathOut } from './rtfmath'
import { NFC } from './rtfin'
import { cropOf, shapeOut, type Out } from './rtfshape'
import { write } from './rtftok'
import { modern, shapesIn, styleOf as cssOf } from './vml'

export const DOC = 'word/document.xml'
export const markOf = (e: Element | null | undefined): number => { const v = e?.getAttribute('w:odf') ?? null; return v === null ? -1 : Number(v) }
const val = (e: Element | null) => att(e, 'val'), on = (e: Element | null) => !!e && !/^(0|false|off|none)$/.test(val(e) ?? '1'), num = (v: string | null | undefined, d = 0) => { const n = parseFloat(v ?? ''); return Number.isFinite(n) ? Math.round(n) : d }
/** Blocks in a body, a cell or a note. Holders around some of them are looked through. */
export const blocks = (e: Element | null): Element[] => kids(e).flatMap((c) => (c.localName === 'p' || c.localName === 'tbl' ? [c] : /^(sdt|ins|del|customXml|smartTag)$/.test(c.localName) ? blocks(c.localName === 'sdt' ? kid(c, 'sdtContent') : c) : []))
export const rowsOf = (t: Element): Element[] => kids(t).flatMap((c) => (c.localName === 'tr' ? [c] : c.localName === 'sdt' ? kids(kid(c, 'sdtContent')).filter((x) => x.localName === 'tr') : []))
export const cellsOf = (r: Element): Element[] => kids(r).flatMap((c) => (c.localName === 'tc' ? [c] : c.localName === 'sdt' ? kids(kid(c, 'sdtContent')).filter((x) => x.localName === 'tc') : []))

/** Something among the letters that is written as a whole. `shell` is what it is without the words in it. */
export interface Thing { full: string; shell: string; mark: number; part: string; boxes: Element[]; kind: string; make(): string }
interface Sty { id: string; kind: string; name: string; based: string | null; next: string | null; hidden: boolean; para: Look; ink: Look; part: Part; own: Part }
export interface Level { fmt: string; text: string; start: number; jc: string; follow: string; ind: Part; ink: Part }
export interface Num { abs: string; levels: (Level | undefined)[]; starts: Map<number, number> }
/** Where a paragraph stands: how deep in tables, and the word it ends with. */
export interface Spot { deep: number; end: 'par' | 'cell' | 'nestcell' | '' }

const PLACE: [string, string, string][] = [['horzAnchor', 'margin', 'tphmrg'], ['horzAnchor', 'page', 'tphpg'], ['horzAnchor', 'text', 'tphcol'], ['vertAnchor', 'margin', 'tpvmrg'], ['vertAnchor', 'page', 'tpvpg'], ['vertAnchor', 'text', 'tpvpara'], ['tblpXSpec', 'center', 'tposxc'], ['tblpXSpec', 'left', 'tposxl'], ['tblpXSpec', 'right', 'tposxr'], ['tblpXSpec', 'inside', 'tposxi'], ['tblpXSpec', 'outside', 'tposxo'], ['tblpYSpec', 'top', 'tposyt'], ['tblpYSpec', 'center', 'tposyc'], ['tblpYSpec', 'bottom', 'tposyb'], ['tblpYSpec', 'inline', 'tposyil'], ['tblpYSpec', 'inside', 'tposyin'], ['tblpYSpec', 'outside', 'tposyout']]
const NFCN = new Map(Object.entries(NFC).reverse().map(([a, b]) => [b, Number(a)]))

/** What both sides of a comparison share: the same thing has the same number in both. */
export class Pool {
  things: Thing[] = []; private at = new Map<string, number>()
  put(t: Thing): string { let k = this.at.get(t.full); if (k === undefined) { k = this.things.push(t) - 1; this.at.set(t.full, k) } return `\u0003${k}\u0004` }
}
export interface Hooks { style(id: string): { n: number; star: boolean } | null; list(num: string): { ls: number } | { pn: string } | null; person(name: string): string; note(id: string): string; lost(what: string): void; png(path: string): Uint8Array | undefined; plainly: boolean }

export class Side {
  private xmls = new Map<string, XMLDocument | null>()
  private relsOf = new Map<string, ReturnType<Package['rels']>>()
  styles = new Map<string, Sty>()
  nums = new Map<string, Num>()
  normal = 'Normal'
  notes = new Map<string, Element>()
  said = new Map<string, Element>()
  /** Replies, and how many comments back stands what they answer. */
  ups = new Map<string, number>()
  closed = false
  theme: Theme & { color(name: string): string | null }
  compat = 12
  constructor(readonly pack: Package, readonly pool: Pool, readonly hooks: Hooks) {
    const th = this.part(`word/theme/theme1.xml`)?.documentElement ?? null, fs = deep(th, 'fontScheme')[0], face = (k: string, s: string) => kid(kid(fs, k), s)?.getAttribute('typeface') || null, cs = deep(th, 'clrScheme')[0]
    const names: Record<string, string> = { text1: 'dk1', dark1: 'dk1', tx1: 'dk1', background1: 'lt1', light1: 'lt1', bg1: 'lt1', text2: 'dk2', dark2: 'dk2', tx2: 'dk2', background2: 'lt2', light2: 'lt2', bg2: 'lt2', hyperlink: 'hlink', followedHyperlink: 'folHlink' }
    this.theme = { font: (n) => face(/^major/.test(n) ? 'majorFont' : 'minorFont', /EastAsia$/.test(n) ? 'ea' : /Bidi$/.test(n) ? 'cs' : 'latin'), color: (n) => { const c = kid(cs, names[n] ?? n), x = kids(c)[0]; return hex(x?.getAttribute('lastClr') ?? x?.getAttribute('val')) } }
    for (const s of deep(this.part('word/settings.xml')?.documentElement, 'compatSetting')) if (att(s, 'name') === 'compatibilityMode') this.compat = num(val(s), 12)
    this.readNums(); this.readStyles()
    for (const k of ['footnote', 'endnote']) for (const e of kids(this.part(`word/${k}s.xml`)?.documentElement)) this.notes.set(k + att(e, 'id'), e)
    const code = new Map<string, string>(), order: string[] = []
    for (const c of kids(this.part('word/comments.xml')?.documentElement)) { const id = att(c, 'id') ?? '', last = [...c.getElementsByTagNameNS(NS.w, 'p')].at(-1); this.said.set(id, c); order.push(id); const k = last && att(last, 'paraId'); if (k) code.set(k, id) }
    const ex = pack.order.find((p) => /^word\/commentsExtended\d*\.xml$/.test(p))
    for (const e of ex ? kids(this.part(ex)?.documentElement) : []) { const id = code.get(att(e, 'paraId') ?? ''), up = code.get(att(e, 'paraIdParent') ?? ''); if (id === undefined) continue; if (up !== undefined && order.indexOf(up) < order.indexOf(id)) this.ups.set(id, order.indexOf(up) - order.indexOf(id)); if (/^(1|true)$/.test(att(e, 'done') ?? '')) this.closed = true }
  }
  part(p: string): XMLDocument | null { if (!this.xmls.has(p)) this.xmls.set(p, this.pack.has(p) ? this.pack.xml(p) : null); return this.xmls.get(p)! }
  rel(p: string, id: string | null): { target: string; outside: boolean } | null { let r = this.relsOf.get(p); if (!r) this.relsOf.set(p, (r = this.pack.rels(p))); return r.get(id ?? '') ?? null }
  get body(): Element { return kid(this.part(DOC)!.documentElement, 'body')! }

  // ---- lists and styles

  private readNums() {
    const root = this.part('word/numbering.xml')?.documentElement, abs = new Map<string, { levels: Level[]; link: string | null }>(), L = (e: Element): Level => ({ fmt: val(kid(e, 'numFmt')) ?? 'decimal', text: val(kid(e, 'lvlText')) ?? '', start: num(val(kid(e, 'start')), 1), jc: val(kid(e, 'lvlJc')) ?? 'left', follow: val(kid(e, 'suff')) ?? 'tab', ind: paraOf(kid(e, 'pPr')), ink: inkOf(kid(e, 'rPr'), this.theme) })
    for (const a of kids(root).filter((e) => e.localName === 'abstractNum')) { const levels: Level[] = []; for (const l of kids(a).filter((e) => e.localName === 'lvl')) { levels[num(att(l, 'ilvl'))] = L(l); const s = val(kid(l, 'pStyle')); if (s) this.linked.set(s, num(att(l, 'ilvl'))) } abs.set(att(a, 'abstractNumId') ?? '', { levels, link: val(kid(a, 'numStyleLink')) }) }
    for (const n of kids(root).filter((e) => e.localName === 'num')) {
      const id = val(kid(n, 'abstractNumId')) ?? '', levels: (Level | undefined)[] = [...(abs.get(id)?.levels ?? [])], starts = new Map<number, number>()
      for (const o of kids(n).filter((e) => e.localName === 'lvlOverride')) { const i = num(att(o, 'ilvl')), l = kid(o, 'lvl'), s = kid(o, 'startOverride'); if (l) levels[i] = L(l); if (s) starts.set(i, num(val(s), 1)) }
      this.nums.set(att(n, 'numId') ?? '', { abs: id, levels, starts })
    }
  }
  private linked = new Map<string, number>()
  private readStyles() {
    const root = this.part('word/styles.xml')?.documentElement, d = kid(root ?? null, 'docDefaults'), all = new Map(kids(root).filter((e) => e.localName === 'style').map((e) => [att(e, 'styleId') ?? '', e])), T = this.theme
    const ink0 = over({ f: 'Times New Roman', fe: 'Times New Roman', fc: 'Times New Roman', fs: 20, fsc: 20 }, inkOf(kid(kid(d, 'rPrDefault'), 'rPr'), T)), para0 = over({ wid: 1 }, paraOf(kid(kid(d, 'pPrDefault'), 'pPr')))
    this.normal = [...all.values()].find((e) => att(e, 'type') === 'paragraph' && /^(1|true|on)$/.test(att(e, 'default') ?? ''))?.getAttribute('w:styleId') ?? 'Normal'
    const go = (id: string, d = 0): Sty => {
      const k = this.styles.get(id); if (k) return k
      const e = all.get(id), up = val(kid(e ?? null, 'basedOn')), kind = att(e ?? null, 'type') ?? 'paragraph', from = up && up !== id && all.has(up) && d < 40 ? go(up, d + 1) : null, pPr = kid(e ?? null, 'pPr'), own = inkOf(kid(e ?? null, 'rPr'), T)
      const base = from?.para ?? para0, p0 = paraOf(pPr, base.tabs); if (p0.ls && p0.ilvl === undefined && this.linked.has(id)) p0.ilvl = this.linked.get(id) || null
      const s: Sty = { id, kind, name: val(kid(e ?? null, 'name')) ?? id, based: from ? up : null, next: val(kid(e ?? null, 'next')), hidden: !!kid(e ?? null, 'semiHidden'), para: over(this.listed(base, p0), paraOf(pPr, base.tabs)), ink: over(from?.ink ?? ink0, own), part: { ...(from?.part ?? {}), ...own }, own }
      if (p0.ilvl && s.para.ilvl === undefined) s.para.ilvl = Number(p0.ilvl)
      this.styles.set(id, s); return s
    }
    for (const id of all.keys()) go(id); if (!this.styles.has(this.normal)) go(this.normal)
  }
  /** What a list says about a paragraph that is put into it. */
  private listed(base: Look, p: Part): Look { if (!p.ls) return base; const l = this.nums.get(String(p.ls))?.levels[Number(p.ilvl ?? 0)]; return l ? over(base, l.ind) : base }
  /** How a paragraph looks when everything is said. */
  look(p: Element): { st: Sty; para: Look; ink: Look } {
    const pPr = kid(p, 'pPr'), st = this.styles.get(val(kid(pPr, 'pStyle')) ?? this.normal) ?? this.styles.get(this.normal)!, own = paraOf(pPr, st.para.tabs), at = this.listed(st.para, own), rPr = kid(pPr, 'rPr')
    const para = over(at, at === st.para ? own : paraOf(pPr, at.tabs)); if (!para.ls) { delete para.ls; delete para.ilvl }
    return { st, para, ink: over(this.letters(st.ink, rPr), inkOf(rPr, this.theme)) }
  }
  private letters(base: Look, rPr: Element | null): Look { const id = val(kid(rPr, 'rStyle')), cs = id ? this.styles.get(id) : undefined; return cs && cs.kind === 'character' ? { ...over(base, cs.part), _cs: id! } : base }

  // ---- paragraphs

  private memo = new WeakMap<Element, Map<string, string>>()
  /** A paragraph from \pard to the word that ends it. `\u0005` is where the number of a list goes. */
  para(p: Element, part: string, spot: Spot): string {
    const key = spot.deep + spot.end; let m = this.memo.get(p); if (!m) this.memo.set(p, (m = new Map())); let s = m.get(key); if (s === undefined) m.set(key, (s = this.paraNow(p, part, spot))); return s
  }
  private paraNow(p: Element, part: string, spot: Spot): string {
    const { st, para, ink } = this.look(p), o = { ...para }, no = this.hooks.style(st.id), list = o.ls ? this.hooks.list(String(o.ls)) : null, lv = Number(o.ilvl ?? 0); delete o.ls; delete o.ilvl
    const mark = this.hooks.plainly ? even(ink) : ink, sect = part === DOC && spot.deep === 0 && !!kid(kid(p, 'pPr'), 'sectPr'), end = sect ? '\\sect ' : spot.end ? `\\${spot.end} ` : ''
    const head = `\\pard\\plain${spot.deep ? '\\intbl' : ''}${spot.deep > 1 ? `\\itap${spot.deep}` : ''}${no && no.n ? `\\s${no.n}` : ''}${paraWords(o)}${list && 'ls' in list ? `${lv ? `\\ilvl${lv}` : ''}\\ls${list.ls}` : ''}\\uc1${inkWords(mark)}`
    const t = kid(kid(p, 'pPr'), 'rPr'), ins = kid(t, 'ins'), del = kid(t, 'del'), trace = this.trace(ins, del)
    return `${head} ${list && 'pn' in list ? `\u0005${list.pn}` : list ? '\u0005' : ''}${this.line(p, part, mark, st.ink)}${trace ? `{${trace}${end || ' '}}` : end}`
  }
  private trace(ins: Element | null, del: Element | null): string {
    const at = (e: Element) => { const d = /^(\d+)-(\d+)-(\d+)(?:T(\d+):(\d+))?/.exec(att(e, 'date') ?? ''); if (!d) return 0; const [y, mo, da, h, mi] = d.slice(1).map((x) => Number(x ?? 0)); return ((mi | (h << 6) | (da << 11) | (mo << 16) | ((y - 1900) << 20) | (new Date(Date.UTC(y, mo - 1, da)).getUTCDay() << 29)) | 0) }
    let s = ''; if (ins) s += `\\revised\\revauth${this.hooks.person(att(ins, 'author') ?? 'Unknown')}\\revdttm${at(ins)}`; if (del) s += `\\deleted\\revauthdel${this.hooks.person(att(del, 'author') ?? 'Unknown')}\\revdttmdel${at(del)}`; return s
  }
  /** Everything in a paragraph, where letters that look alike are said together. */
  line(p: Element, part: string, mark: Look, base: Look): string {
    interface Bit { key: string; words: string; s: string }
    let out: Bit[] = []; const plain = JSON.stringify(mark)
    interface Field { inst: Bit[]; res: Bit[]; second: boolean; mark: number; form: Element | null; up: Bit[] }
    const fields: Field[] = []
    const add = (words: string, key: string, s: string) => { const l = out.at(-1); if (l && l.key === key && key !== '!') l.s += s; else out.push({ key, words, s }) }, raw = (s: string) => out.push({ key: '!', words: '', s })
    const show = (l: Bit[]) => l.map((b) => (b.key === '!' || b.key === plain || !b.words ? b.s : `{${b.words} ${b.s}}`)).join('')
    const shut = (f: Field) => { out = f.up; const inst = show(f.inst), form = f.form ? formWords(f.form) : '', full = `inst:${inst}|${form}`; raw(`{\\field${this.pool.put({ full, shell: full, mark: f.mark, part, boxes: [], kind: 'inst', make: () => `{\\*\\fldinst{${inst}}${form}}` })}{\\fldrslt{${show(f.res)}}}}`) }
    // A note with a sign of its own stands behind that sign.
    let owed = ''
    const go = (l: Element[], ins: Element | null, del: Element | null) => {
      for (const c of l) {
        const n = c.localName
        if (n === 'r') {
          const rPr = kid(c, 'rPr'); if (kid(rPr, 'rPrChange')) this.hooks.lost('marks of changed looks'); let look = over(this.letters(base, rPr), inkOf(rPr, this.theme)); if (this.hooks.plainly && !/[\u0590-\u08ff\u2e80-\ud7ff\uf900-\uffef]/.test(c.textContent ?? '')) look = even(look)
          const tr = this.trace(ins ?? kid(rPr, 'ins'), del ?? kid(rPr, 'del')), key = JSON.stringify(look) + tr; let words = ''
          const put = (s: string) => {
            // Words that stand before the line between a field's order and its result belong in front of it.
            const f = fields.find((x) => !x.second); if (f && !del && !kid(rPr, 'del')) { const o = out; out = f.up; if (key !== plain) words ||= this.runWords(look, mark) + tr; add(words, key, s); out = o; return }
            if (key !== plain) words ||= this.runWords(look, mark) + tr; add(words, key, s) }
          for (const t of kids(c)) {
            const k = t.localName
            switch (k) {
              case 't': case 'delText': put(write(t.textContent ?? '')); if (owed) { put(owed); owed = '' } break
              case 'tab': put('\\tab '); break
              case 'cr': put('\\line '); break
              case 'br': put({ page: '\\page ', column: '\\column ' }[att(t, 'type') ?? ''] ?? '\\line '); break
              case 'noBreakHyphen': put('\\_'); break
              case 'softHyphen': put('\\-'); break
              case 'ptab': put('\\tab '); break
              case 'sym': { const f = att(t, 'font'), q = f ? { ...look, f, fc: f, fe: f } : look; add(this.runWords(q, mark) + tr, JSON.stringify(q) + tr, write(String.fromCharCode(parseInt(att(t, 'char') ?? '20', 16)))); break }
              case 'footnoteRef': case 'endnoteRef': put('\\chftn '); break
              case 'annotationRef': put('\\chatn '); break
              case 'footnoteReference': case 'endnoteReference': { const own = /^(1|true|on)$/.test(att(t, 'customMarkFollows') ?? ''), s = this.noted(k.slice(0, -9), att(t, 'id') ?? ''); if (own) owed += s; else put('\\chftn ' + s); break }
              case 'commentReference': { const s = this.comment(att(t, 'id') ?? ''); if (s) raw(s); break }
              case 'fldChar': {
                const y = att(t, 'fldCharType'), f = fields.at(-1)
                if (y === 'begin') { fields.push({ inst: [], res: [], second: false, mark: markOf(t), form: kid(t, 'ffData'), up: out }); out = fields.at(-1)!.inst }
                else if (y === 'separate') { if (f && !f.second) { f.second = true; out = f.res } }
                else if (y === 'end') { if (f) { fields.pop(); shut(f) } else raw('\u000e}}}\u000f') }
                break
              }
              case 'instrText': case 'delInstrText': if (fields.length) raw(write(t.textContent ?? '')); break
              case 'drawing': { const s = this.drawing(t, part); if (s) put(s); break }
              case 'pict': case 'object': { const s = this.pict(t, part); if (s) put(s); break }
              case 'AlternateContent': { const d = deep(kid(t, 'Choice'), 'drawing')[0], f = deep(kid(t, 'Fallback'), 'pict')[0], s = (d && this.drawing(d, part, !!f)) || (f && this.pict(f, part)); if (s) put(s); break }
            }
          }
        } else if (/^(ins|moveTo)$/.test(n)) go(kids(c), c, del); else if (/^(del|moveFrom)$/.test(n)) go(kids(c), ins, c)
        else if (n === 'hyperlink') {
          const r = this.rel(part, c.getAttributeNS(NS.r, 'id')), a = att(c, 'anchor'), tip = att(c, 'tooltip'), q = (s: string) => write(s.replace(/\\/g, '\\\\').replace(/"/g, '%22'))
          const open = `{\\field{\\*\\fldinst{HYPERLINK${r ? ` "${q(r.target)}"` : ''}${a ? ` \\\\l "${q(a)}"` : ''}${tip ? ` \\\\o "${q(tip)}"` : ''}}}{\\fldrslt{`, own = kids(c), marks = (e: Element) => !!kid(e, 'fldChar') || !!kid(e, 'instrText'), link = (l: Element[]) => { const up = out; out = []; go(l, ins, del); const s = show(out); out = up; raw(open + s + '}}}') }
          // A link around half a field cannot be said. Each piece of words between its marks gets its own.
          if (own.filter((e) => marks(e) && att(kid(e, 'fldChar'), 'fldCharType') === 'begin').length === own.filter((e) => att(kid(e, 'fldChar'), 'fldCharType') === 'end').length && !fields.some((f) => !f.second)) link(own)
          else { let l: Element[] = []; const flush = () => { if (l.length) link(l); l = [] }; for (const e of own) if (marks(e)) { flush(); go([e], ins, del) } else l.push(e); flush() }
        } else if (n === 'fldSimple') { const up = out; out = []; go(kids(c), ins, del); const res = out; out = up; shut({ inst: [{ key: '!', words: '', s: write(att(c, 'instr') ?? '') }], res, second: true, mark: markOf(c), form: null, up }) }
        else if (n === 'sdt') go(kids(kid(c, 'sdtContent')), ins, del); else if (/^(smartTag|customXml|dir|bdo)$/.test(n)) go(kids(c), ins, del)
        else if (n === 'bookmarkStart') { const name = att(c, 'name') ?? '', keep = /^_rtf(\d+)$/.exec(name); if (keep) { const full = 'keep:' + keep[1]; raw(this.pool.put({ full, shell: full, mark: Number(keep[1]), part, boxes: [], kind: 'keep', make: () => '' })) } else if (name) raw(`{\\*\\bkmkstart ${write(name)}}`) }
        else if (n === 'bookmarkEnd') { const s = this.marks(part).get(att(c, 'id') ?? ''); if (s && !/^_rtf\d+$/.test(s)) raw(`{\\*\\bkmkend ${write(s)}}`) }
        else if (n === 'commentRangeStart' || n === 'commentRangeEnd') { if (this.said.has(att(c, 'id') ?? '')) raw(`{\\*\\atrf${n.endsWith('Start') ? 'start' : 'end'} ${this.hooks.note(att(c, 'id')!)}}`) }
        else if (n === 'oMath' || n === 'oMathPara') { const full = 'math:' + this.plain(c, part); const tr = this.trace(ins, del); raw((tr ? `{${tr} ` : '') + this.pool.put({ full, shell: full, mark: markOf(c), part, boxes: [], kind: 'math', make: () => mathOut(c) }) + (tr ? '}' : '')) }
      }
    }
    go(kids(p), null, null); if (owed) raw(owed)
    // A field that goes on in the next paragraph is opened here, and closed there.
    while (fields.length) { const f = fields.pop()!, res = f.res; out = f.up; if (!f.second) continue; raw(`\u000e{\\field{\\*\\fldinst{${show(f.inst)}}}{\\fldrslt{\u000f`); out.push(...res) }
    return show(out)
  }
  private runWords(look: Look, mark: Look): string { const id = look._cs as string | undefined, cs = id && id !== mark._cs ? this.hooks.style(id) : null; return (cs ? `\\cs${cs.n}` : '') + inkWords(look, mark) }
  private names = new Map<string, Map<string, string>>()
  private marks(part: string) { let m = this.names.get(part); if (!m) this.names.set(part, (m = new Map(deep(this.part(part)?.documentElement, 'bookmarkStart').map((e) => [att(e, 'id') ?? '', att(e, 'name') ?? ''])))); return m }

  // ---- things

  private sums = new Map<string, string>()
  private media(p: string): string { let s = this.sums.get(p); if (s === undefined) { const b = this.pack.files[p]; let h = 0; if (b) for (let i = 0; i < b.length; i++) h = (Math.imul(h, 31) + b[i]) | 0; this.sums.set(p, (s = `${b?.length ?? 0}.${h}`)) } return s }
  /** An element with its attributes in order, and with what it refers to in place of numbers. Words in boxes are left out. */
  private plain(e: Element, part: string, words = true): string {
    if (e.localName === 'txbxContent') return words ? `□${this.sign(blocks(e), part)}` : '□'
    const a = [...e.attributes].filter((x) => x.prefix !== 'xmlns' && x.name !== 'xmlns' && !/^(rsid\w*|paraId|textId|odf)$/.test(x.localName) && !(x.localName === 'id' && /^(docPr|cNvPr|shape)$/.test(e.localName))).map((x) => { const r = x.namespaceURI === NS.r ? this.rel(part, x.value) : null; return `${x.localName}=${r ? (r.outside ? r.target : this.media(r.target)) : /^c[xy]$/.test(x.localName) ? Math.round(+x.value / 9525) : x.value}` }).sort()
    return `<${e.localName} ${a.join(' ')}>${kids(e).length ? kids(e).map((c) => this.plain(c, part, words)).join('') : e.textContent}</>`
  }
  /** What blocks say, to compare them. */
  sign(l: Element[], part: string, deepness = 0, end: Spot['end'] = 'par'): string { return l.map((b, i) => (b.localName === 'p' ? this.para(b, part, { deep: deepness, end: i === l.length - 1 ? end : 'par' }) : this.table(b, part, deepness + 1))).join('\n') }
  table(t: Element, part: string, d: number): string { return rowsOf(t).map((r) => this.rowSign(t, r, part, d)).join('') }
  rowSign(t: Element, r: Element, part: string, d: number): string { return `▤${this.row(t, r)}${cellsOf(r).map((c) => '▫' + this.sign(blocks(c), part, d, d > 1 ? 'nestcell' : 'cell')).join('')}` }
  private boxes(e: Element): Element[] { const o: Element[] = [], go = (x: Element) => { for (const c of kids(x)) if (c.localName === 'txbxContent') o.push(c); else go(c) }; go(e); return o }
  private drawing(d: Element, part: string, more = false): string {
    const top = kids(d)[0], mark = markOf(kid(top ?? null, 'docPr')); let made: string | null = null; const make = () => (made ??= shapeOut(d, this.tools(part)))
    if (mark < 0 && !make()) { if (!more) this.hooks.lost(/chart/.test(deep(d, 'graphicData')[0]?.getAttribute('uri') ?? '') ? 'charts' : /diagram/.test(deep(d, 'graphicData')[0]?.getAttribute('uri') ?? '') ? 'SmartArt' : 'some drawings'); return '' }
    return this.pool.put({ full: `art${mark}:${this.plain(d, part)}`, shell: `art${mark}:${this.plain(d, part, false)}`, mark, part, boxes: this.boxes(d), kind: 'art', make: () => { const pic = deep(d, 'pic')[0]; return top?.localName === 'inline' && pic && kids(deep(d, 'graphicData')[0])[0] === pic ? this.inline(top, pic, part) : make() } })
  }
  private inline(top: Element, pic: Element, part: string): string {
    const x = kid(top, 'extent'), id = deep(pic, 'blip')[0]?.getAttributeNS(NS.r, 'embed') ?? '', alt = kid(top, 'docPr')?.getAttribute('descr'), g = this.picture(part, id, Number(x?.getAttribute('cx') ?? 0), Number(x?.getAttribute('cy') ?? 0), cropOf(pic), alt ?? ''); return g && `{\\*\\shppict${g}}`
  }
  private tools(part: string): Out { return { words: (e) => this.write(blocks(e), part, 0, ''), picture: (id, w, h, crop) => this.picture(part, id, w, h, crop), theme: (n) => this.theme.color(n), text: write } }
  private picture(part: string, id: string, w: number, h: number, crop: number[], alt = ''): string {
    const r = this.rel(part, id), b = r && !r.outside ? this.hooks.png(r.target) ?? this.pack.files[r.target] : undefined; if (!b) return ''
    let d = b, kind = b[0] === 0x89 && b[1] === 0x50 ? 'pngblip' : b[0] === 0xff && b[1] === 0xd8 ? 'jpegblip' : b[0] === 0xd7 && b[1] === 0xcd ? 'wmetafile8' : b[0] === 1 && b[1] === 0 && b.length > 44 && b[40] === 0x20 && b[41] === 0x45 ? 'emfblip' : b[0] === 1 && b[1] === 0 ? 'wmetafile8' : b[0] === 0x42 && b[1] === 0x4d ? 'dibitmap0' : ''
    if (!kind) { this.hooks.lost('some pictures'); return '' } if (kind === 'wmetafile8' && b[0] === 0xd7) d = b.subarray(22); if (kind === 'dibitmap0') d = b.subarray(14)
    const W = Math.round(w / 635 / Math.max(0.01, 1 - (crop[0] + crop[2]) / 1e5)), H = Math.round(h / 635 / Math.max(0.01, 1 - (crop[1] + crop[3]) / 1e5)), q = new DataView(b.buffer, b.byteOffset, b.length), px = kind === 'pngblip' ? [q.getUint32(16), q.getUint32(20)] : [Math.round((W * 2540) / 1440), Math.round((H * 2540) / 1440)], cut = ['l', 't', 'r', 'b'].map((k, i) => (crop[i] ? `\\piccrop${k}${Math.round((crop[i] / 1e5) * (i % 2 ? H : W))}` : '')).join('')
    const hexes: string[] = []; for (let i = 0; i < d.length; i += 64) { let s = ''; for (let k = i; k < Math.min(d.length, i + 64); k++) s += HEX[d[k]]; hexes.push(s) }
    return `{\\pict${alt ? `{\\*\\picprop{\\sp{\\sn wzDescription}{\\sv ${write(alt)}}}}` : ''}\\picscalex100\\picscaley100${cut}\\picw${Math.min(32767, px[0])}\\pich${Math.min(32767, px[1])}\\picwgoal${W}\\pichgoal${H}\\${kind}\n${hexes.join('\n')}}`
  }
  /** Drawings from before Word 2007. */
  private pict(t: Element, part: string): string {
    const l = shapesIn(t), mark = l.length ? markOf(l[0]) : -1; if (!l.length) return ''
    const make = () => l.map((e) => {
      const o = modern(e, (id) => [...(this.part(part)?.documentElement.getElementsByTagName('v:shapetype') ?? [])].find((x) => x.getAttribute('id') === id) ?? null), st = o.style, px = (n: number) => Math.round(n * 15), wrap = kid(e, 'wrap')?.getAttribute('type') ?? ''
      const side = (k: 'horizontal' | 'vertical', names: string[], d: number) => { const i = names.indexOf(st[`mso-position-${k}-relative`] ?? ''); return i < 0 ? d : i }, at = (k: 'horizontal' | 'vertical', names: string[]) => Math.max(0, names.indexOf(st[`mso-position-${k}`] ?? '-')), sp = (n: string, v: string | number) => `{\\sp{\\sn ${n}}{\\sv ${v}}}`, rh = side('horizontal', ['margin', 'page', 'text', 'char'], 2), rv = side('vertical', ['margin', 'page', 'text', 'line'], 2)
      if (o.art) {
        const spt = num(att(e, 'spt') ?? /t(\d+)$/.exec(e.getAttribute('type') ?? '')?.[1], 136), fill = hex((e.getAttribute('fillcolor') ?? '').replace('#', '')) ?? ({ silver: 'C0C0C0', gray: '808080', red: 'FF0000', black: '000000', blue: '0000FF' } as Record<string, string>)[(e.getAttribute('fillcolor') ?? '').split(' ')[0]] ?? 'C0C0C0', bgr = parseInt(fill.slice(4) + fill.slice(2, 4) + fill.slice(0, 2), 16), thin = parseFloat(kid(e, 'fill')?.getAttribute('opacity') ?? '1'), css = cssOf(kid(e, 'textpath'))
        return `{\\shp{\\*\\shpinst\\shpleft${px(o.x)}\\shptop${px(o.y)}\\shpright${px(o.x + o.w)}\\shpbottom${px(o.y + o.h)}\\shpfhdr0\\shpbx${['margin', 'page', 'column', 'column'][rh]}\\shpbxignore\\shpby${['margin', 'page', 'para', 'para'][rv]}\\shpbyignore\\shpwr3\\shpwrk0\\shpfblwtxt${/^-/.test(st['z-index'] ?? '') ? 1 : 0}\\shpz0${sp('shapeType', spt)}${o.rot ? sp('rotation', Math.round(o.rot * 65536)) : ''}${sp('gtextUNICODE', write(o.art.text))}${sp('gtextFont', write((css['font-family'] ?? 'Calibri').replace(/["']/g, '')))}${sp('fGtext', 1)}${/bold/.test(css['font-weight'] ?? '') ? sp('gtextFBold', 1) : ''}${sp('fillColor', bgr)}${thin < 1 ? sp('fillOpacity', Math.round((/f$/.test(kid(e, 'fill')?.getAttribute('opacity') ?? '') ? thin / 65536 : thin) * 65536)) : ''}${/^(f|false)$/.test(e.getAttribute('stroked') ?? '') ? sp('fLine', 0) : ''}${sp('wzName', write(e.getAttribute('id') ?? 'WordArt'))}${sp('posh', at('horizontal', ['', 'left', 'center', 'right']))}${sp('posrelh', rh)}${sp('posv', at('vertical', ['', 'top', 'center', 'bottom']))}${sp('posrelv', rv)}${sp('fBehindDocument', /^-/.test(st['z-index'] ?? '') ? 1 : 0)}}}`
      }
      const img = kid(e, 'imagedata'); if (img && o.kind === 'picture' && st.position !== 'absolute') return `{\\*\\shppict${this.picture(part, img.getAttributeNS(NS.r, 'id') ?? '', o.w * 9525, o.h * 9525, ['cropleft', 'croptop', 'cropright', 'cropbottom'].map((k) => { const v = img.getAttribute(k) ?? '0', n = parseFloat(v) || 0; return Math.round((/f$/.test(v) ? n / 65536 : n) * 1e5) }))}}`
      if (o.kind === 'group') { this.hooks.lost('some old drawings'); return '' }
      const E = (n: number) => Math.round(n * 9525), tx = o.box ? deep(o.box, 'txbxContent')[0] : undefined, names = { H: ['margin', 'page', 'column', 'character'][rh], V: ['margin', 'page', 'paragraph', 'line'][rv] }, ah = ['', 'left', 'center', 'right'][at('horizontal', ['', 'left', 'center', 'right'])], av = ['', 'top', 'center', 'bottom'][at('vertical', ['', 'top', 'center', 'bottom'])]
      const d = new DOMParser().parseFromString(`<w:drawing xmlns:w="${NS.w}" xmlns:wp="${NS.wp}" xmlns:a="${NS.a}"><wp:anchor behindDoc="${/^-/.test(st['z-index'] ?? '') ? 1 : 0}" relativeHeight="1"><wp:positionH relativeFrom="${names.H}">${ah ? `<wp:align>${ah}</wp:align>` : `<wp:posOffset>${E(o.x)}</wp:posOffset>`}</wp:positionH><wp:positionV relativeFrom="${names.V}">${av ? `<wp:align>${av}</wp:align>` : `<wp:posOffset>${E(o.y)}</wp:posOffset>`}</wp:positionV><wp:extent cx="${E(o.w)}" cy="${E(o.h)}"/>${{ topAndBottom: '<wp:wrapTopAndBottom/>', square: '<wp:wrapSquare wrapText="bothSides"/>', tight: '<wp:wrapSquare wrapText="bothSides"/>', through: '<wp:wrapSquare wrapText="bothSides"/>' }[wrap] ?? '<wp:wrapNone/>'}<wp:docPr id="1" name=""/><a:graphic><a:graphicData uri=""/></a:graphic></wp:anchor></w:drawing>`, 'application/xml')
      const el = d.importNode(o.el, true); if (tx) { const b = d.createElementNS(NS.w, 'w:txbx'); b.append(d.importNode(tx, true)); el.append(b) } deep(d.documentElement, 'graphicData')[0].append(el); return shapeOut(d.documentElement, this.tools(part))
    }).join('')
    if (t.localName === 'object' && mark < 0) this.hooks.lost('embedded files')
    return this.pool.put({ full: `old${mark}:${this.plain(t, part)}`, shell: `old${mark}:${this.plain(t, part, false)}`, mark, part, boxes: this.boxes(t), kind: 'art', make })
  }
  private noted(kind: string, id: string): string {
    const e = this.notes.get(kind + id); if (!e) return ''; const part = `word/${kind}s.xml`, mark = markOf(e)
    return this.pool.put({ full: `${kind}${mark}:${this.sign(blocks(e), part)}`, shell: kind + mark, mark, part, boxes: [e], kind, make: () => `{\\footnote${kind === 'endnote' ? '\\ftnalt' : ''}${this.write(blocks(e), part, 0, '')}}` })
  }
  private comment(id: string): string {
    const c = this.said.get(id); if (!c) return ''; const d = /^(\d+)-(\d+)-(\d+)(?:T(\d+):(\d+))?/.exec(att(c, 'date') ?? ''), n = d ? this.trace(c, null).replace(/^.*\\revdttm/, '') : ''
    const part = 'word/comments.xml', up = this.ups.get(id), mark = markOf(c), shell = ['comment', mark, this.hooks.note(id), att(c, 'author'), att(c, 'initials'), n, up ?? ''].join('|')
    return this.pool.put({ full: `${shell}:${this.sign(blocks(c), part)}`, shell, mark, part, boxes: [c], kind: 'comment', make: () => `{\\*\\atnid ${write(att(c, 'initials') ?? (att(c, 'author') ?? '').split(/\s+/).map((w) => w[0] ?? '').join(''))}}{\\*\\atnauthor ${write(att(c, 'author') ?? '')}}\\chatn {\\*\\annotation{\\*\\atnref ${this.hooks.note(id)}}${n ? `{\\*\\atndate ${n}}` : ''}${up ? `{\\*\\atnparent ${up}}` : ''}${this.write(blocks(c), 'word/comments.xml', 0, '')}}` })
  }

  // ---- tables

  private rowsMemo = new WeakMap<Element, string>()
  /** Where each column begins, from the left. */
  private grid(t: Element): number[] {
    const pr = kid(t, 'tblPr'), cols = kids(kid(t, 'tblGrid')).map((c) => num(att(c, 'w'))), ind = kid(pr, 'tblInd'), pad = kid(kid(pr, 'tblCellMar'), 'left') ?? kid(kid(pr, 'tblCellMar'), 'start')
    const x = (att(ind, 'type') ?? 'dxa') === 'dxa' ? num(att(ind, 'w')) : 0, g = [this.compat >= 15 ? x : x - num(att(pad, 'w'), 108)]; for (const c of cols) g.push(g.at(-1)! + Math.max(1, c)); return g
  }
  /** The words that say how a row looks. */
  row(t: Element, r: Element): string { let s = this.rowsMemo.get(r); if (s === undefined) this.rowsMemo.set(r, (s = this.rowNow(t, r))); return s }
  private rowNow(t: Element, r: Element): string {
    const pr = kid(t, 'tblPr'), tr = kid(r, 'trPr'), g = this.grid(t), mar = kid(pr, 'tblCellMar'), m = (e: Element | null, k: string) => { const x = kid(e, k) ?? (k === 'left' ? kid(e, 'start') : k === 'right' ? kid(e, 'end') : null); return x ? num(att(x, 'w')) : null }, pads = ['top', 'left', 'bottom', 'right'].map((k) => m(mar, k) ?? (mar || this.hooks.plainly === false ? 0 : /^[lr]/.test(k) ? 108 : 0))
    const before = num(val(kid(tr, 'gridBefore'))), jc = val(kid(tr, 'jc')) ?? val(kid(pr, 'jc')), h = kid(tr, 'trHeight'), high = num(val(h)), rows = rowsOf(t), i = rows.indexOf(r), rim = kid(pr, 'tblBorders'), fp = kid(pr, 'tblpPr')
    let s = `\\trowd\\trgaph${Math.round((pads[1] + pads[3]) / 2)}\\trleft${g[Math.min(before, g.length - 1)]}${jc === 'center' ? '\\trqc' : jc === 'right' || jc === 'end' ? '\\trqr' : ''}${high ? `\\trrh${att(h, 'hRule') === 'exact' ? -high : high}` : ''}${on(kid(tr, 'tblHeader')) ? '\\trhdr' : ''}${on(kid(tr, 'cantSplit')) ? '\\trkeep' : ''}${on(kid(pr, 'bidiVisual')) ? '\\rtlrow' : ''}`
    if (fp) { for (const [k, v, word] of PLACE) if (att(fp, k) === v) s += '\\' + word; for (const [k, word] of [['tblpX', 'tposx'], ['tblpY', 'tposy'], ['leftFromText', 'tdfrmtxtLeft'], ['rightFromText', 'tdfrmtxtRight'], ['topFromText', 'tdfrmtxtTop'], ['bottomFromText', 'tdfrmtxtBottom']]) { const v = att(fp, k); if (v !== null && v !== '0') s += `\\${Number(v) < 0 && /^tpos/.test(word) ? word.replace('tpos', 'tposneg') : word}${num(v)}` } }
    s += [['l', 1], ['t', 0], ['b', 2], ['r', 3]].map(([k, j]) => `\\trpadd${k}${pads[j as number]}`).join('') + '\\trpaddfl3\\trpaddft3\\trpaddfb3\\trpaddfr3'
    let c = before; const cs = cellsOf(r)
    for (const tc of cs) {
      const p = kid(tc, 'tcPr'), span = Math.max(1, num(val(kid(p, 'gridSpan')), 1)), vm = kid(p, 'vMerge'), va = val(kid(p, 'vAlign')), own = kid(p, 'tcBorders'), dir = val(kid(p, 'textDirection')), shd = groundOf(kid(p, 'shd')), mine = kid(p, 'tcMar'), to = Math.min(g.length - 1, c + span)
      s += (vm ? (val(vm) === 'restart' ? '\\clvmgf' : '\\clvmrg') : '') + (va === 'center' ? '\\clvertalc' : va === 'bottom' ? '\\clvertalb' : '\\clvertalt')
      for (const [k, n] of [['t', 'top'], ['l', 'left'], ['b', 'bottom'], ['r', 'right']]) { const side = (e: Element | null, x: string) => kid(e, x) ?? (x === 'left' ? kid(e, 'start') : x === 'right' ? kid(e, 'end') : null), e = side(own, n) ?? side(rim, n === 'top' ? (i ? 'insideH' : 'top') : n === 'bottom' ? (i < rows.length - 1 ? 'insideH' : 'bottom') : n === 'left' ? (c ? 'insideV' : 'left') : to < g.length - 1 ? 'insideV' : 'right'), v = edgeOf(e); if (v) s += `\\clbrdr${k}${edgeWords(v)}` }
      if (shd) s += groundWords(shd, 'cl', ['clshdng', 'clcfpat', 'clcbpat'])
      if (dir) s += { btLr: '\\cltxbtlr', tbRl: '\\cltxtbrl', tbRlV: '\\cltxtbrlv', lrTbV: '\\cltxlrtbv' }[dir] ?? ''; if (on(kid(p, 'noWrap'))) s += '\\clNoWrap'
      // Word crosses the names of the room above and to the left.
      for (const [k, n] of [['l', 'top'], ['t', 'left'], ['b', 'bottom'], ['r', 'right']]) { const v = m(mine, n); if (v !== null) s += `\\clpad${k}${v}\\clpadf${k}3` }
      const end = c + span < g.length ? g[c + span] : (g[c] ?? g.at(-1)!) + Math.max(20, num(att(kid(p, 'tcW'), 'w'), 1440)); s += `\\clftsWidth3\\clwWidth${end - (g[c] ?? g.at(-1)!)}\\cellx${end}`; c += span; if (c >= g.length) g[c] = end
    }
    return s
  }
  /** Blocks written from nothing. The last one ends with `end`. */
  write(l: Element[], part: string, d: number, end: Spot['end'], after: (p: Element) => string = () => ''): string {
    return l.map((b, i) => (b.localName === 'p' ? this.label(this.para(b, part, { deep: d, end: i === l.length - 1 ? end : 'par' }), b) + after(b) : rowsOf(b).map((r) => this.rowOut(b, r, part, d + 1)).join(''))).join('')
  }
  rowOut(t: Element, r: Element, part: string, d: number): string {
    const words = this.row(t, r), inside = cellsOf(r).map((c) => this.write(blocks(c), part, d, d > 1 ? 'nestcell' : 'cell')).join('')
    return d > 1 ? `{${inside}{\\*\\nesttableprops${words}\\nestrow}{\\nonesttables\\par }}` : `{${words}${inside}\\row }`
  }
  labels = new WeakMap<Element, string>()
  label(s: string, p: Element): string { return s.replace('\u0005', () => this.labels.get(p) ?? '') }
  /** Counts all lists, in the order of the words. */
  count(roots: [Element | null, string][]) {
    for (const [root] of roots) {
      const at = new Map<string, number[]>(), used = new Set<string>()
      for (const p of root?.getElementsByTagNameNS(NS.w, 'p') ?? []) {
        if (!kid(kid(p, 'pPr'), 'numPr') && !this.styles.get(val(kid(kid(p, 'pPr'), 'pStyle')) ?? this.normal)?.para.ls) continue
        const { para } = this.look(p), id = String(para.ls ?? ''), n = this.nums.get(id), lv = Number(para.ilvl ?? 0), l = n?.levels[lv]; if (!n || !l) continue
        let c = at.get(n.abs); if (!c) at.set(n.abs, (c = [])); if (!used.has(id)) { used.add(id); for (const [i, v] of n.starts) c[i] = v - 1 }
        c[lv] = (c[lv] ?? l.start - 1) + 1; for (let i = lv + 1; i < c.length; i++) delete c[i]; const now = c
        const text = l.fmt === 'bullet' ? l.text : l.fmt === 'none' ? l.text.replace(/%\d/g, '') : l.text.replace(/%(\d)/g, (_, d) => counted(now[+d - 1] ?? n.levels[+d - 1]?.start ?? 1, n.levels[+d - 1]?.fmt ?? 'decimal')), list = this.hooks.list(id)
        this.labels.set(p, `{\\${list && 'pn' in list ? 'pntext' : 'listtext'}\\pard\\plain${partWords(l.ink)} ${write(text)}${l.follow === 'nothing' ? '' : l.follow === 'space' ? ' ' : '\\tab '}}`)
      }
    }
  }
  /** A list as the table of lists says it. */
  listWords(n: Num): string {
    return Array.from({ length: Math.max(1, Math.min(9, n.levels.length)) }, (_, i) => {
      const l = n.levels[i] ?? { fmt: 'none', text: '', start: 1, jc: 'left', follow: 'tab', ind: {}, ink: {} }, nfc = NFCN.get(l.fmt) ?? 0, jc = { center: 1, right: 2, end: 2 }[l.jc] ?? 0, spots: number[] = []; let text = '', k = 0
      for (let j = 0; j < l.text.length; j++) { const d = l.text[j] === '%' && /\d/.test(l.text[j + 1] ?? '') ? Number(l.text[++j]) : 0; k++; if (d) { spots.push(k); text += `\\'0${d - 1}` } else text += write(l.text[j]) }
      const two = (x: number) => `\\'${x.toString(16).padStart(2, '0')}`, tabs = paraWords(over({}, { tabs: l.ind.tabs ?? null })).replace(/^.*widctlpar/, '')
      return `{\\listlevel\\levelnfc${nfc}\\levelnfcn${nfc}\\leveljc${jc}\\leveljcn${jc}\\levelfollow${{ space: 1, nothing: 2 }[l.follow] ?? 0}\\levelstartat${l.start}\\levelspace0\\levelindent0{\\leveltext${two(k)}${text};}{\\levelnumbers${spots.map(two).join('')};}${partWords(l.ink)}${'fi' in l.ind ? `\\fi${l.ind.fi ?? 0}` : ''}${'li' in l.ind ? `\\li${l.ind.li ?? 0}\\lin${l.ind.li ?? 0}` : ''}${tabs}}`
    }).join('')
  }
  /** A style as the table of styles says it, without its braces. */
  styleWords(s: Sty, no: (id: string) => number | null): string {
    const n = no(s.id), up = s.based ? no(s.based) : null, next = s.next ? no(s.next) : null
    return s.kind === 'character' ? `\\*\\cs${n}\\additive${partWords(s.part)}${up !== null ? `\\sbasedon${up}` : ''}${s.hidden ? '\\ssemihidden' : ''} ${write(s.name)};` : `\\s${n}${paraWords({ ...s.para, ls: undefined, ilvl: undefined })}${s.para.ls ? (() => { const l = this.hooks.list(String(s.para.ls)); return l && 'ls' in l ? `${s.para.ilvl ? `\\ilvl${s.para.ilvl}` : ''}\\ls${l.ls}` : '' })() : ''}${inkWords(this.hooks.plainly ? even(s.ink) : s.ink)}${up !== null ? `\\sbasedon${up}` : ''}\\snext${next ?? n}${s.hidden ? '\\ssemihidden' : ''} ${write(s.name)};`
  }

  // ---- sections

  sections(): Element[] { return [...kids(this.body).flatMap((b) => blocks({ children: [b] } as unknown as Element)).filter((b) => b.localName === 'p').map((p) => kid(kid(p, 'pPr'), 'sectPr')).filter((x): x is Element => !!x), ...[kid(this.body, 'sectPr')].filter((x): x is Element => !!x)] }
  /** The words of a section, and those that an older reader takes for the whole file. */
  sect(e: Element | null): { own: string; all: string } {
    const sz = kid(e, 'pgSz'), ma = kid(e, 'pgMar'), v = (x: Element | null, k: string, d: number) => num(att(x, k), d), W = v(sz, 'w', 12240), H = v(sz, 'h', 15840), M = [['l', 'left'], ['r', 'right'], ['t', 'top'], ['b', 'bottom']].map(([a, b]) => [a, v(ma, b, 1440)] as const), wide = att(sz, 'orient') === 'landscape', gut = v(ma, 'gutter', 0)
    const ty = val(kid(e, 'type')) ?? 'nextPage', cols = kid(e, 'cols'), list = kids(cols), nc = v(cols, 'num', list.length || 1), pg = kid(e, 'pgNumType'), ln = kid(e, 'lnNumType'), va = val(kid(e, 'vAlign')), rim = kid(e, 'pgBorders'), grid = kid(e, 'docGrid')
    let s = `\\sectd\\${{ continuous: 'sbknone', nextColumn: 'sbkcol', evenPage: 'sbkeven', oddPage: 'sbkodd' }[ty] ?? 'sbkpage'}\\pgwsxn${W}\\pghsxn${H}${M.map(([a, n]) => `\\marg${a}sxn${Math.abs(n)}`).join('')}${gut ? `\\guttersxn${gut}` : ''}${wide ? '\\lndscpsxn' : ''}\\headery${v(ma, 'header', 720)}\\footery${v(ma, 'footer', 720)}`
    if (nc > 1 || list.length) s += `\\cols${nc}\\colsx${v(cols, 'space', 720)}${/^(1|true|on)$/.test(att(cols, 'sep') ?? '') ? '\\linebetcol' : ''}${/^(0|false|off)$/.test(att(cols, 'equalWidth') ?? '') ? list.map((c, i) => `\\colno${i + 1}\\colw${v(c, 'w', 0)}${v(c, 'space', 0) ? `\\colsr${v(c, 'space', 0)}` : ''}`).join('') : ''}`
    const fmt = { upperRoman: 'pgnucrm', lowerRoman: 'pgnlcrm', upperLetter: 'pgnucltr', lowerLetter: 'pgnlcltr' }[att(pg, 'fmt') ?? '']; if (fmt) s += '\\' + fmt; if (att(pg, 'start') !== null) s += `\\pgnrestart\\pgnstarts${v(pg, 'start', 1)}`
    if (on(kid(e, 'titlePg'))) s += '\\titlepg'; if (va && va !== 'top') s += { center: '\\vertalc', bottom: '\\vertalb', both: '\\vertalj' }[va] ?? ''; if (on(kid(e, 'bidi'))) s += '\\rtlsect'
    if (ln) s += `\\linemod${v(ln, 'countBy', 1)}\\linex${v(ln, 'distance', 0)}\\linestarts${v(ln, 'start', 0) + 1}${{ newSection: '\\linerestart', continuous: '\\linecont' }[att(ln, 'restart') ?? ''] ?? '\\lineppage'}`
    if (rim) s += `\\pgbrdropt${att(rim, 'offsetFrom') === 'page' ? 32 : 0}` + [['t', 'top'], ['l', 'left'], ['b', 'bottom'], ['r', 'right']].map(([k, n]) => { const x = edgeOf(kid(rim, n)); return x ? `\\pgbrdr${k}${edgeWords(x)}` : '' }).join('')
    if (grid) s += `\\sectlinegrid${v(grid, 'linePitch', 360)}${att(grid, 'charSpace') ? `\\sectexpand${v(grid, 'charSpace', 0)}` : ''}${{ lines: '\\sectspecifyl', linesAndChars: '\\sectspecifycl', snapToChars: '\\sectspecifygen' }[att(grid, 'type') ?? ''] ?? '\\sectdefaultcl'}`
    return { own: s, all: `\\paperw${W}\\paperh${H}${M.map(([a, n]) => `\\marg${a}${Math.abs(n)}`).join('')}${gut ? `\\gutter${gut}` : ''}${wide ? '\\landscape' : ''}` }
  }
  /** Headers and footers of a section by what they are for. */
  heads(e: Element | null): Map<string, string> { const m = new Map<string, string>(); for (const c of kids(e)) if (/^(header|footer)Reference$/.test(c.localName)) { const r = this.rel(DOC, c.getAttributeNS(NS.r, 'id')); if (r) m.set(`${c.localName.slice(0, 6)}/${att(c, 'type') ?? 'default'}`, r.target) } return m }
}
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))
/** Only those words about letters that a piece says itself. */
const partWords = (p: Part): string => { const q: Look = {}; for (const k in p) if (p[k] !== null && !/^(fc|fe|fsc|bc|ic|lang)$/.test(k)) q[k] = p[k]!; const none: Look = { f: '', fs: 0 }; return inkWords({ ...none, ...q }, none) }
/** Letters without what is only said for writing that runs to the left, or that of East Asia. */
const even = (o: Look): Look => { const r = { ...o }; if (r.rtl) return r; r.fc = r.fe = r.f; r.fsc = r.fs; for (const [a, b] of [['b', 'bc'], ['i', 'ic']]) { if (r[a]) r[b] = r[a]; else delete r[b] } return r }
function formWords(f: Element): string {
  const name = val(kid(f, 'name')) ?? '', box = kid(f, 'checkBox'), list = kid(f, 'ddList'), t = kid(f, 'textInput'), q = (k: string, s: string) => (s ? `{\\*\\${k} ${write(s)}}` : '')
  const type = box ? 1 : list ? 2 : 0, now = box ? (on(kid(box, 'checked') ?? kid(box, 'default')) ? 1 : 0) : list ? num(val(kid(list, 'result'))) : null, usual = box ? (on(kid(box, 'default')) ? 1 : 0) : list ? num(val(kid(list, 'default'))) : null
  return `{\\*\\formfield{\\fftype${type}\\ffownhelp0\\ffownstat0${list ? '\\ffhaslistbox1' : ''}\\fftypetxt0${box ? `\\ffhps${num(val(kid(box, 'size')), 20)}` : ''}${now !== null ? `\\ffres${now}` : ''}${usual !== null ? `\\ffdefres${usual}` : ''}${q('ffname', name)}${t ? q('ffdeftext', val(kid(t, 'default')) ?? '') : ''}${kids(list).filter((e) => e.localName === 'listEntry').map((e) => q('ffl', val(e) ?? '')).join('')}}}`
}
/** A number in a list as letters. */
export function counted(n: number, how: string): string {
  if (how === 'lowerLetter' || how === 'upperLetter') { const s = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1); return how[0] === 'u' ? s.toUpperCase() : s }
  if (how === 'lowerRoman' || how === 'upperRoman') { let s = '', k = n; for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as [number, string][]) while (k >= v) { s += r; k -= v } return how[0] === 'u' ? s.toUpperCase() : s }
  return how === 'decimalZero' && n < 10 ? '0' + n : String(n)
}
