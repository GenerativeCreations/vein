/**
 * An edited letter back into the Rich Text file it came from. What nobody changed stays letter for letter as it stood.
 * Where something changed, the old words go, and the marks that hold the rest of the file together stay.
 */
import type { Bytes } from './kit'
import { plainTables } from './odtnew'
import { att, kid, kids, Package } from './ooxml'
import { HEADS, rtfToDocx, WORDS, type Origin, type Range, type Region } from './rtfin'
import { blocks, cellsOf, DOC, markOf, Pool, rowsOf, Side, type Hooks, type Spot, type Thing } from './rtfside'
import { bytesOf, groups, nameOf, numOf, plain, starred, write, type Group } from './rtftok'

/** One change: a range of the file and what stands there now. Those that are `late` need to know what all others used. */
interface Splice extends Range { text: () => string; late?: 1 | 2 }
/** Words that are letters or end something. All others say how things look. */
const CONTENT = /^(par|cell|row|nestcell|nestrow|sect|tab|line|lbr|softline|page|softpage|column|softcol|chpgn|chftn|chatn|chdate|chdpl|chdpa|chtime|sectnum|u|emdash|endash|emspace|enspace|qmspace|bullet|[lr]d?[bq].*quote|[lr]quote|~|-|_|\||:|zwj|zwnj|zwbo|zwnbo|ltrmark|rtlmark|\*)$/
/** Words about one section. */
const SECT = /^(sect(d|linegrid|expand|defaultcl|specify.*)|sbk.*|pg[wh]sxn|marg[lrtb]sxn|guttersxn|lndscpsxn|headery|footery|cols|colsx|colno|colw|colsr|linebetcol|pgn(starts|cont|restart|dec|ucrm|lcrm|ucltr|lcltr)|titlepg|vertal[tbcj]|ltrsect|rtlsect|linemod|linex|linestarts|linerestart|lineppage|linecont|pgbrdr.*)$/, SHEET = /^(paper[wh]|marg[lrtb]|gutter|landscape)$/
/** Words that stand at the top of a file and are about all of it. */
const TOP = /^(rtf|ansi|mac|pc|pca|ansicpg|deff|deflang.*|adeflang|adeff|stshf.*|uc|fbidis|cocoa.*|themelang.*|noqfpromote)$/
const ROWS = /^(trowd|tr[a-z]+\w*|cl[a-z]+\w*|cellx|t(p|d)[a-z]+\w*|brdr\w*|lastrow|irow|irowband|ltrrow|rtlrow|tsrowd|brsp)$/
const val = (e: Element | null) => att(e, 'val')

export function docxToRtf(o: Origin, docx: Uint8Array, lost = new Set<string>(), opt: { fresh?: boolean; pngs?: Map<string, Uint8Array> } = {}): Bytes { return new Writer(o, docx, lost, opt).run() }

class Writer {
  private splices: Splice[] = []
  private pool = new Pool()
  private a: Side; private b: Side
  private text: string
  /** The regions of notes and boxes by where their group begins. */
  private regions = new Map<number, Region>()
  private gone = new Set<number>()
  private points = new Map<number, () => string>()
  private known = new Map<string, Thing>()
  private used = new Map<number, string>()
  private labelsAt: Group[] = []
  constructor(private o: Origin, docx: Uint8Array, private lost: Set<string>, private opt: { fresh?: boolean; pngs?: Map<string, Uint8Array> }) {
    this.text = o.text
    const hooks = (old: boolean): Hooks => ({ style: (id) => this.style(id), list: (n) => this.list(n, old), person: (n) => `\u0001p:${n}\u0002`, note: (id) => this.noteName(id), lost: (w) => { if (!old) lost.add(w) }, png: (p) => opt.pngs?.get(p), plainly: !!opt.fresh })
    this.a = new Side(new Package(o.docx), this.pool, hooks(true)); this.b = new Side(new Package(docx), this.pool, hooks(false))
    for (const r of o.parts.values()) this.regions.set(r.root.at, r)
  }

  // ---- names and numbers

  private styleNo = new Map<string, number>()
  private style = (id: string): { n: number; star: boolean } | null => {
    const k = this.o.styles.get(id); if (k) return k; const s = this.b.styles.get(id); if (!s || (s.kind !== 'paragraph' && s.kind !== 'character')) return null
    if (id === this.b.normal && ![...this.o.styles.values()].some((v) => !v.star && v.n === 0)) { const was = this.a.styles.get(id), no = (): number | null => null; if (this.opt.fresh || !was || this.a.styleWords(was, no) !== this.b.styleWords(s, no)) this.styleNo.set(id, 0); return { n: 0, star: false } }
    let n = this.styleNo.get(id); if (n === undefined) this.styleNo.set(id, (n = Math.max(this.opt.fresh ? 0 : 15, ...[...this.o.styles.values()].map((v) => v.n), ...this.styleNo.values()) + 1)); return { n, star: s.kind === 'character' }
  }
  private lists = new Map<string, number>()
  private same = new Map<string, boolean>()
  private list(n: string, old: boolean): { ls: number } | { pn: string } | null {
    const k = this.o.nums.get(n), ask = (): boolean => { let s = this.same.get(n); if (s === undefined) { const x = this.a.nums.get(n), y = this.b.nums.get(n), say = (q: typeof x) => (q ? JSON.stringify([q.levels, [...q.starts]]) : ''); this.same.set(n, (s = say(x) === say(y))) } return s }
    if (k && (old || ask())) return k.ls !== null ? { ls: k.ls } : { pn: k.pn }
    if (!(old ? this.a : this.b).nums.has(n)) return null; let ls = this.lists.get(n); if (ls === undefined) this.lists.set(n, (ls = Math.max(0, ...[...this.o.nums.values()].map((v) => v.ls ?? 0), ...this.lists.values()) + 1)); return { ls }
  }
  private names = new Map<string, string>()
  private noteName(id: string): string {
    const k = this.names.get(id) ?? this.o.said.get(id); if (k !== undefined && k[0] !== '#') return k
    const taken = new Set([...this.o.said.values(), ...this.names.values()]); let n = this.opt.fresh ? 1 : 1000; while (taken.has(String(n))) n++; this.names.set(id, String(n)); return String(n)
  }
  private fontNew: string[] = []; private fontNo = new Map<string, number>()
  private colorNew: string[] = []; private peopleNew: string[] = []; private people: string[] = []
  /** Fonts, colors and things become what the file has for them. */
  private settle(s: string): string {
    return s.replace(/\u0001([fcp]):([^\u0002]*)\u0002|\u0003(\d+)\u0004|[\u0005\u000e\u000f]/g, (_, k: string, v: string, t: string) => {
      if (t !== undefined) return this.thing(this.pool.things[Number(t)])
      if (k === 'f') { if (!v) return '0'; const was = this.o.fonts.get(v) ?? this.fontNo.get(v); if (was !== undefined) return String(was); const n = Math.max(-1, ...this.o.fonts.values(), ...groupsDeep(this.o.tables.get('fonttbl')).map((g) => numOf(g, 'f') ?? -1).filter((x) => x < 30000), ...this.fontNo.values()) + 1; this.fontNo.set(v, n); this.fontNew.push(`{\\f${n}\\fnil\\fcharset${/^(symbol|wingdings|webdings)/i.test(v) ? 2 : 0} ${write(v)};}`); return String(n) }
      if (k === 'c') { const i = this.o.colors.indexOf(v, 1); if (i > 0) return String(i); const j = this.colorNew.indexOf(v); return String(Math.max(1, this.o.colors.length) + (j < 0 ? this.colorNew.push(v) - 1 : j)) }
      if (k === 'p') { if (!this.people.length) { this.people.push('Unknown'); this.peopleNew.push('Unknown') } let i = this.people.indexOf(v); if (i < 0) { i = this.people.push(v) - 1; this.peopleNew.push(v) } return String(i) }
      return ''
    })
  }

  // ---- what stays as it stood

  /** A piece of the file with all changes in it. */
  private render(from: number, to: number): string {
    let s = '', at = from; const l = this.splices.filter((x) => x.at > from && x.end <= to && !(x.at === to && x.end === to)).sort(bySpot)
    for (const x of l) { if (x.at < at) continue; s += this.text.slice(at, x.at) + x.text(); at = x.end } return s + this.text.slice(at, to)
  }
  private thing(t: Thing): string {
    const r = t.mark >= 0 ? this.o.src[t.mark] : undefined, was = r && this.known.get(t.kind === 'keep' ? t.full : t.kind + t.mark); if (t.kind === 'keep') return r ? this.render(r.at, r.end) : ''
    if (r && was && was.shell === t.shell) {
      if (t.kind === 'inst') { const g = this.groupAt(r.at), q = g && find(g, 'fldinst'); if (!g || !q) return this.settle(t.make()); const words = g.l.filter((e) => e.k === 'w' && /^(flddirty|fldedit|fldlock|fldpriv)$/.test(e.w)).map((e) => this.text.slice(e.at, e.end)).join(''), text = this.text.slice(q.at, q.end); return words + text }
      const u = this.used.get(t.mark); if (was.full === t.full || u === t.full || (u === undefined && this.boxes(was, t))) { this.used.set(t.mark, t.full); return this.render(r.at, r.end) }
    }
    return this.settle(t.make())
  }
  /** Changes only the words in a box or a note. False when that cannot be done. */
  private boxes(was: Thing, now: Thing): boolean {
    const r = this.o.src[was.mark], h = this.groupAt(r.at), g = was.kind === 'comment' && h && nameOf(h) !== 'annotation' ? this.groupTo(r.end) : h; if (!g || was.boxes.length !== now.boxes.length) return false
    const l = was.kind === 'art' ? boxesIn(g) : [g]; if (l.length !== was.boxes.length) return false
    l.forEach((q, i) => { let k = 0; while (k < 3 && q.l[k]?.k === 'w' && (k === 0 || (q.l[k] as { w: string }).w === 'ftnalt' || (q.l[k - 1] as { w: string }).w === '*')) k++; this.flow(blocks(was.boxes[i]), blocks(now.boxes[i]), was.part, now.part, 0, '', this.regions.get(q.at) ?? { at: k ? q.l[k - 1].end : q.at + 1, end: q.end - 1, root: q }) }); return true
  }
  private byAt: Map<number, Group> | null = null
  private groupAt(at: number): Group | undefined { if (!this.byAt) { const m = (this.byAt = new Map<number, Group>()), go = (g: Group) => { m.set(g.at, g); for (const e of g.l) if (e.k === 'g') go(e) }; go(this.o.root) } return this.byAt.get(at) }

  private groupTo(end: number): Group | undefined { this.groupAt(0); let g: Group | undefined; for (const x of this.byAt!.values()) if (x.end === end && nameOf(x) === 'annotation') g = x; return g }

  /** What has to stay of a range when its words go: brackets that belong to others, what was said for later words, and groups that are no words. */
  private skeleton(from: number, to: number): [string, string] {
    interface Bit { at: number; s: string; k: 'w' | '{' | '}' | 'g' | 'p' }
    const out: Bit[] = [], loose = !this.resets(to)
    const go = (g: Group) => {
      for (const e of g.l) {
        if (e.end <= from) continue; if (e.at >= to) break
        if (e.k === 'w') { if (e.at >= from && !CONTENT.test(e.w) && !this.gone.has(e.at) && (loose || e.at < this.place(0) || ROWS.test(e.w) || SECT.test(e.w) || SHEET.test(e.w) || /^(facingp|deftab|revisions|uc)$/.test(e.w))) out.push({ at: e.at, s: this.text.slice(e.at, e.end), k: 'w' }); continue }
        if (e.k !== 'g') continue
        const inside = e.at >= from && e.end <= to, n = nameOf(e), named = starred(e) || !!HEADS[n] || /^(info|fonttbl|colortbl|stylesheet|pntxta|pntxtb)$/.test(n)
        if (inside) { if ((named && !WORDS.has(n) && n !== 'shpinst' && (n !== 'fldinst' || g.end > to)) || (loose && n === 'pn')) { if (!this.gone.has(e.at)) out.push({ at: e.at, s: this.render(e.at, e.end), k: 'g' }) } else { const k = out.length; if (!named && (!n || /^(field|fldrslt|upr|ud)$/.test(n) || !WORDS.has(n))) go(e); for (let i = out.length - 1; i >= k; i--) if (out[i].k === 'w') out.splice(i, 1) } continue }
        if (e.at >= from) { out.push({ at: e.at, s: '{' + lead(e), k: '{' }); go(e) } else go(e)
        if (e.end <= to && this.text.charCodeAt(e.end - 1) === 0x7d) out.push({ at: e.end - 1, s: '}', k: '}' })
      }
    }
    go(this.o.root)
    for (const [p, f] of this.points) if (p > from && p < to) out.push({ at: p - 0.5, s: this.settle(f()), k: 'p' })
    out.sort((a, b) => a.at - b.at)
    let cut = out.findIndex((x) => x.k === '}'); if (cut < 0) cut = out.length
    // A word must not run into what follows it.
    const join = (l: Bit[]) => { let s = ''; for (const x of l) s += x.s; return /[\w*]$/.test(s) ? s + ' ' : s }
    return [join(out.slice(0, cut)), join(out.slice(cut))]
  }
  /** Whether what comes next says itself how it looks. */
  private resets(at: number): boolean {
    let p = false, l = false; const re = /[\s}]*(?:\\([a-z]+)-?\d* ?|$)/y; re.lastIndex = at
    for (let k = 0; k < 60; k++) { const m = re.exec(this.text); if (!m) return false; if (m[1] === undefined || m[1] === 'trowd') return true; if (CONTENT.test(m[1])) return false; if (m[1] === 'pard') p = true; if (m[1] === 'plain') l = true; if (p && l) return true }
    return false
  }

  // ---- what changed

  private ended(n: number): boolean { const r = this.o.src[n]; return /(\\(par|sect|cell|nestcell|row|nestrow)|\\\r?\n|\\\r)\s*[\s}]*$/.test(this.text.slice(Math.max(r.at, r.end - 400), r.end)) }
  private rangeOf(b: Element): Range | null { if (b.localName === 'p') { const r = this.o.src[markOf(b)], t = (this.head ??= this.top()); return r ? (r.at < t && r.end > t ? { at: t, end: r.end } : r) : null } const r = rowsOf(b), a = this.o.src[markOf(kid(r[0] ?? null, 'trPr'))], z = this.o.src[markOf(kid(r.at(-1) ?? null, 'trPr'))]; return a && z ? { at: a.at, end: z.end } : null }
  private head: number | null = null
  private add(at: number, end: number, text: () => string) { this.splices.push({ at, end, text }) }

  /** Puts the blocks of one place beside those that stood there. */
  private flow(A: Element[], B: Element[], pa: string, pb: string, deep: number, tail: Spot['end'], region: Range, events?: (e: { old?: Element; now?: Element }) => void) {
    // Word wants a paragraph after a table. The file may have had none there.
    const empty = (p: Element | undefined) => !!p && p.localName === 'p' && markOf(p) < 0 && !kids(p).some((c) => c.localName !== 'pPr')
    if (empty(A.at(-1))) { A = A.slice(0, -1); if (empty(B.at(-1)) && !this.opt.fresh) B = B.slice(0, -1) }
    const id = (b: Element) => (b.localName === 'p' ? markOf(b) : b.localName === 'tbl' ? markOf(kid(b, 'tblPr')) : -1), at = new Map<string, number>(); A.forEach((x, i) => { const k = id(x); if (k >= 0) at.set(x.localName + k, i) })
    const used = new Set<number>(), m = B.map((x) => { const i = at.get(x.localName + id(x)); if (i === undefined || used.has(i)) return -1; used.add(i); return i }), stay = rising(m)
    const last = A.at(-1), open = !!last && last.localName === 'p' && tail === '' && !this.ended(markOf(last)), spot = (l: Element[], i: number): Spot => ({ deep, end: i === l.length - 1 && tail ? tail : 'par' })
    let pos = (A.length ? this.rangeOf(A[0])?.at : undefined) ?? region.at, next = 0, fresh: [Element, number][] = [], closed = false
    const flush = (to: number) => {
      const news = fresh, gaps: Element[] = A.slice(next, to), end = to >= A.length; fresh = []
      // What is new comes before what goes, unless nothing stands there any more.
      if (news.length) { const first = open && end && next >= A.length && !closed, bare = open && end; if (first) this.add(pos, pos, () => '\\par '); this.add(pos, pos, () => this.fresh(news.map(([b, i]) => [b, bare && i === B.length - 1 && this.full(b, pb) ? { deep, end: '' } : spot(B, i)]), pb)) }
      for (const g of gaps) { events?.({ old: g }); const r = this.rangeOf(g); if (r) this.add(r.at, r.end, () => this.skeleton(r.at, r.end).join('')) }
    }
    B.forEach((b, j) => {
      if (!stay.has(j)) { fresh.push([b, j]); events?.({ now: b }); return }
      const i = m[j], a = A[i], r = this.rangeOf(a); flush(i); next = i + 1; events?.({ now: b }); events?.({ old: a }); if (!r) return; pos = r.end
      if (a.localName === 'tbl') return this.table(a, b, pa, pb, deep + 1)
      const sa = spot(A, i), sb = spot(B, j), x = this.a.para(a, pa, sa), y = this.b.para(b, pb, sb)
      if (x === y || this.inBoxes(x, y)) { const was = this.a.labels.get(a), now = this.b.labels.get(b); if (was !== now && now) { const g = this.labelIn(r); if (g) this.add(g.at, g.end, () => this.settle(now)) } return }
      const bare = open && i === A.length - 1 && j === B.length - 1 && this.full(b, pb); if (i === A.length - 1 && !bare) closed = true
      this.add(r.at, r.end, () => { const [pre, post] = this.skeleton(r.at, r.end), s = this.fresh([[b, bare ? { deep, end: '' } : sb]], pb, x); return bare ? pre + post + s : pre + s + post })
    })
    flush(A.length)
  }
  /** Whether a paragraph has anything in it. The last one of a file needs no end then. */
  private full(p: Element, part: string): boolean { return p.localName !== 'p' || !/^[^ ]* $/.test(this.b.para(p, part, { deep: 0, end: '' }).replace(/\u0001[^\u0002]*\u0002|\u0005/g, '')) }
  private labelIn(r: Range): Group | undefined { let lo = 0, hi = this.labelsAt.length; while (lo < hi) { const m = (lo + hi) >> 1; if (this.labelsAt[m].at < r.at) lo = m + 1; else hi = m } const g = this.labelsAt[lo]; return g && g.end <= r.end ? g : undefined }
  /** True when two paragraphs differ only by the words in their boxes and notes, which are then changed there. */
  private inBoxes(x: string, y: string): boolean {
    const X: Thing[] = [], Y: Thing[] = [], cut = (s: string, l: Thing[]) => s.replace(/\u0003(\d+)\u0004/g, (_, n) => { const t = this.pool.things[Number(n)]; l.push(t); return `\u0003${t.shell}\u0004` }); if (cut(x, X) !== cut(y, Y)) return false
    const l = Y.map((t, i) => [X[i], t] as const).filter(([a, b]) => a.full !== b.full); if (l.some(([a, b]) => a.mark < 0 || this.used.has(b.mark) || a.boxes.length !== b.boxes.length || (a.kind === 'art' && boxesIn(this.groupAt(this.o.src[a.mark].at)).length !== a.boxes.length))) return false
    for (const [a, b] of l) { this.used.set(b.mark, b.full); if (!this.boxes(a, b)) return false } return true
  }
  /** New blocks. `was` is what stood there: a field that runs over several paragraphs is still held by its old brackets. */
  private fresh(l: [Element, Spot][], part: string, was = ''): string {
    const say = ([b, s]: [Element, Spot]) => (b.localName === 'p' ? this.b.label(this.b.para(b, part, s), b) + this.after(b, part, s) : rowsOf(b).map((r) => this.b.rowOut(b, r, part, s.deep + 1)).join(''))
    let out = '', held = '', open = 0
    for (const x of l) {
      let s = say(x), up = 0; const tags = s.match(/\u000e[^\u000f]*\u000f/g) ?? []; const held0 = new Set(was.match(/\u000e[^\u000f]*\u000f/g) ?? [])
      for (const t of tags) { if (held0.has(t)) { s = s.replace(t, ''); continue } up += t[1] === '{' ? 1 : -1 }
      const bare = this.opt.fresh || (x[0].localName === 'p' && !x[1].end && !kid(kid(x[0], 'pPr'), 'sectPr'))
      if (!open && !up && !held) { out += bare || x[0].localName === 'tbl' ? s : `{${s}}`; continue }
      held += s; open += up; if (open <= 0) { out += open === 0 ? (this.opt.fresh ? held : `{${held}}`) : `{${held.replace(/\u000e[^\u000f]*\u000f/g, '')}}`; held = ''; open = 0 }
    }
    if (held) out += `{${held.replace(/\u000e[^\u000f]*\u000f/g, '')}}`
    return this.settle(out)
  }
  private table(a: Element, b: Element, pa: string, pb: string, d: number) {
    const A = rowsOf(a), B = rowsOf(b), id = (r: Element) => markOf(kid(r, 'trPr')), at = new Map(A.map((r, i) => [id(r), i])), used = new Set<number>(), m = B.map((r) => { const i = at.get(id(r)); if (i === undefined || id(r) < 0 || used.has(i)) return -1; used.add(i); return i }), stay = rising(m), tail = d > 1 ? 'nestcell' : 'cell'
    let pos = this.o.src[id(A[0])].at, next = 0, news: Element[] = []
    const flush = (to: number) => { const l = news; news = []; if (l.length) this.add(pos, pos, () => this.settle(l.map((r) => this.b.rowOut(b, r, pb, d)).join(''))); for (const g of A.slice(next, to)) { const r = this.o.src[id(g)]; this.add(r.at, r.end, () => this.skeleton(r.at, r.end).join('')) } }
    B.forEach((rb, j) => {
      if (!stay.has(j)) { news.push(rb); return }
      const ra = A[m[j]], r = this.o.src[id(ra)], ca = cellsOf(ra), cb = cellsOf(rb); flush(m[j]); next = m[j] + 1; pos = r.end
      if (this.a.rowSign(a, ra, pa, d) === this.b.rowSign(b, rb, pb, d)) return
      if (this.a.row(a, ra) === this.b.row(b, rb) && ca.length === cb.length && ca.every((c) => this.rangeOf(blocks(c)[0]))) { ca.forEach((c, k) => { const l = blocks(c), z = this.rangeOf(l[0])!; this.flow(l, blocks(cb[k]), pa, pb, d, tail, z) }); return }
      this.add(r.at, r.end, () => { const [pre, post] = this.skeleton(r.at, r.end); return pre + this.settle(this.b.rowOut(b, rb, pb, d)) + post })
    })
    flush(A.length)
  }

  // ---- sections

  /** What is said about the next section, right after a new end of one. */
  private after(p: Element, part: string, s: Spot): string { const e = part === DOC && !s.deep ? kid(kid(p, 'pPr'), 'sectPr') : null; return e ? this.inline.get(e)?.() ?? '' : '' }
  private inline = new Map<Element, () => string>()
  private headOut(path: string, kind: string, both: boolean): string {
    const [k, type] = kind.split('/'), word = k + (type === 'first' ? 'f' : type === 'even' ? 'l' : both ? 'r' : ''), r = this.o.parts.get(path), e = this.b.part(path)?.documentElement; if (!e) return ''
    return `{\\${word} ${r && this.a.pack.has(path) ? this.render(r.at - 1, r.end).slice(1) : this.settle(this.b.write(blocks(e), path, 0, ''))}}`
  }
  private sections(have: number[][]) {
    const A = this.a.sections(), B = this.b.sections(), both = this.even(this.b), ends = blocks(this.a.body).filter((b) => b.localName === 'p' && kid(kid(b, 'pPr'), 'sectPr')).map((b) => this.o.src[markOf(b)]?.end ?? 0), closers = blocks(this.b.body).filter((b) => b.localName === 'p').map((p) => kid(kid(p, 'pPr'), 'sectPr')).filter((x): x is Element => !!x)
    B.forEach((e, c) => {
      const now = this.b.sect(e), heads = this.b.heads(e), k = have[c]?.at(-1)
      if (k === undefined) { const before = closers[c - 1]; if (before) this.inline.set(before, () => now.own + [...heads].map(([q, p]) => this.headOut(p, q, both)).join('')); return }
      const old = A[k], was = this.a.sect(old), olds = this.a.heads(old), at = this.place(k); let s = '', heads2: [string, string][] = []
      if (was.own !== now.own) {
        const from = k ? ends[k - 1] : this.o.root.at, all = B.length === 1 && k === 0, go = (g: Group) => { for (const t of g.l) { if (t.end <= from || t.at >= at) continue; if (t.k === 'w' && (SECT.test(t.w) || (all && SHEET.test(t.w)))) this.drop(t); else if (t.k === 'g' && !nameOf(t).match(/^(header|footer)[lrf]?$/) && !starred(t) && (!nameOf(t) || g === this.o.root || SECT.test(nameOf(t)))) go(t) } }; go(this.o.root)
        s = (all ? now.all : '') + now.own
      }
      for (const [q, p] of heads) if (olds.get(q) !== p) heads2.push([q, p])
      for (const [q, p] of olds) if (!heads.has(q)) { const r = this.o.parts.get(p); if (r) this.drop(r.root) }
      if (s || heads2.length) this.points.set(at, () => s + (/\w$/.test(s) && !heads2.length ? ' ' : '') + heads2.map(([q, p]) => this.headOut(p, q, both)).join(''))
    })
  }
  /** Where more can be said about a section. */
  private place(k: number): number { return k ? this.o.sects[k] : (this.first ??= Math.max(this.o.sects[0], this.o.sects[0] === this.o.root.at + 1 ? this.top() : 0)) }
  private first: number | null = null
  private drop(t: Range) { if (this.gone.has(t.at)) return; this.gone.add(t.at); this.add(t.at, t.end, () => '') }
  private even(s: Side): boolean { const e = kid(s.part('word/settings.xml')?.documentElement ?? null, 'evenAndOddHeaders'); return !!e && !/^(0|false|off)$/.test(val(e) ?? '1') }

  // ---- all of it

  run(): Bytes {
    if (this.b.closed) this.lost.add('marks of finished comments')
    const o = this.o, root = o.root; for (const g of groups(o.tables.get('revtbl'))) this.people.push(plain(g, 'windows-1252').replace(/;\s*$/, ''))
    const labels = (g: Group) => { for (const e of g.l) if (e.k === 'g') { if (/^(listtext|pntext)$/.test(nameOf(e))) this.labelsAt.push(e); else labels(e) } }; labels(root)
    const parts = (s: Side) => [[s.part(DOC)!.documentElement, DOC], ...s.pack.order.filter((p) => /^word\/(header|footer)\d*\.xml$/.test(p)).map((p) => [s.part(p)?.documentElement ?? null, p])] as [Element | null, string][]
    this.a.count(parts(this.a)); this.b.count(parts(this.b))
    // Everything that stood in the file is known by its number before anything new is looked at.
    const A = blocks(this.a.body), B = blocks(this.b.body); this.a.sign(A, DOC); for (const [e, p] of parts(this.a).slice(1)) this.a.sign(blocks(e), p)
    for (const t of this.pool.things) if (t.mark >= 0) this.known.set(t.kind === 'keep' ? t.full : t.kind + t.mark, t)

    const have: number[][] = [[0]]; let sect = 0
    const doc = o.parts.get(DOC)!, ended = (b: Element) => b.localName === 'p' && !!kid(kid(b, 'pPr'), 'sectPr')
    this.flow(A, B, DOC, DOC, 0, '', { at: this.place(0), end: doc.end }, (e) => { if (e.now && ended(e.now)) have.push([]); if (e.old && ended(e.old)) have.at(-1)!.push(++sect) })
    for (const [path, r] of o.parts) if (/^word\/(header|footer)\d*\.xml$/.test(path) && this.b.part(path)) this.flow(blocks(this.a.part(path)!.documentElement), blocks(this.b.part(path)!.documentElement), path, path, 0, '', r)
    this.sections(have); for (const [at, f] of this.points) this.add(at, at, () => this.settle(f()))
    this.about()

    // First the words, as only they know which fonts, colors and lists are needed.
    const end = this.text.length, list = [...this.splices, ...this.tables()].sort(bySpot), out: (string | null)[] = [], todo: [number, Splice][] = []; let at = 0
    for (const x of list) { if (x.at < at) continue; out.push(this.text.slice(at, x.at)); at = x.end; if (x.late) { todo.push([out.length, x]); out.push(null) } else out.push(x.text()) }
    out.push(this.text.slice(at, end)); for (const k of [1, 2]) for (const [i, x] of todo) if (x.late === k) out[i] = x.text()
    return bytesOf(out.join(''))
  }
  /** Words about the whole file: facing pages, tracked changes, and how far apart tabs are. */
  private about() {
    const set = (s: Side, n: string) => kid(s.part('word/settings.xml')?.documentElement ?? null, n), word = (w: string, was: string | null, now: string | null) => { if (was === now) return; const go = (g: Group) => { for (const t of g.l) if (t.k === 'w' && t.w === w) this.drop(t); else if (t.k === 'g' && !nameOf(t)) go(t) }; go(this.o.root); if (now !== null) { const s = `\\${w}${now} `, at = this.top(); this.add(at, at, () => s) } }
    const on = (e: Element | null) => (e && !/^(0|false|off)$/.test(val(e) ?? '1') ? '' : null)
    word('facingp', this.even(this.a) ? '' : null, this.even(this.b) ? '' : null); word('revisions', on(set(this.a, 'trackRevisions')), on(set(this.b, 'trackRevisions'))); word('deftab', val(set(this.a, 'defaultTabStop')) ?? '720', val(set(this.b, 'defaultTabStop')) ?? '720')
  }
  /** Behind the words that open a file, and behind its tables of fonts and the like. */
  private top(): number {
    let at = this.start(), last = at; for (const g of this.o.tables.values()) last = Math.max(last, g.end)
    // Words that stand before one of the tables stay words.
    for (const e of this.o.root.l) { if (e.end <= at) continue; if (e.at >= last) break; if (e.k === 'w' ? !CONTENT.test(e.w) : e.k === 'g' ? starred(e) || [...this.o.tables.values()].includes(e) || /^(info|header|footer)/.test(nameOf(e)) : !/\S/.test(this.text.slice(e.at, e.end))) at = e.end; else break } return at
  }
  /** Behind the words that open a file. */
  private start(): number { let at = this.o.root.at + 1; for (const e of this.o.root.l) { if (e.k === 'w' && TOP.test(e.w)) at = e.end; else break } return at }
  /** What is added to the tables at the top. */
  private tables(): Splice[] {
    const o = this.o, out: Splice[] = [], order = ['fonttbl', 'colortbl', 'stylesheet', 'listtable', 'listoverridetable', 'revtbl'], head = this.start()
    const put = (name: string, late: 1 | 2, open: string, text: () => string) => {
      const g = o.tables.get(name); if (g) { const at = this.text.charCodeAt(g.end - 1) === 0x7d ? g.end - 1 : g.end; out.push({ at, end: at, late, text }); return }
      let at = head; for (const k of order.slice(0, order.indexOf(name))) { const q = o.tables.get(k); if (q) at = Math.max(at, q.end) } out.push({ at, end: at, late, text: () => { const s = text(); return s ? `{${open}${s}}` : '' } })
    }
    const no = (id: string) => this.style(id)?.n ?? null, listNo = (ls: number) => 710000000 + ls * 1117
    // Styles and lists name fonts and colors themselves, so they are said before those.
    for (const g of groups(o.tables.get('stylesheet'))) {
      const star = numOf(g, 's') === null && numOf(g, 'cs') !== null; if (numOf(g, 's') === null && !star && ['ts', 'ds', 'tsrowd'].some((k) => numOf(g, k) !== null)) continue
      const n = numOf(g, star ? 'cs' : 's') ?? 0, id = [...o.styles].find(([, v]) => v.star === star && v.n === n)?.[0], x = id !== undefined && this.a.styles.get(id), y = id !== undefined && this.b.styles.get(id)
      if (x && y && this.a.styleWords(x, no) !== this.b.styleWords(y, no)) out.push({ at: g.at, end: g.end, late: 1, text: () => this.settle(`{${this.b.styleWords(y, no)}}`) })
    }
    put('stylesheet', 1, '\\stylesheet', () => {
      let s = ''; const done = new Set<string>(); if (this.opt.fresh) for (const x of this.b.styles.values()) this.style(x.id)
      for (let n = -1; n !== done.size; ) { n = done.size; for (const id of [...this.styleNo.keys()]) if (!done.has(id)) { done.add(id); const x = this.b.styles.get(id)!; if (x.based) this.style(x.based); if (o.tables.has('stylesheet') || this.styleNo.get(id)) s += `{${this.b.styleWords(x, no)}}` } } return this.settle(s)
    })
    put('listtable', 1, '\\*\\listtable', () => this.settle([...this.lists].map(([n, ls]) => { const x = this.b.nums.get(n) ?? this.a.nums.get(n)!; return `{\\list\\listtemplateid${listNo(ls)}${this.b.listWords({ ...x, levels: x.levels.map((l, i) => (l && x.starts.has(i) ? { ...l, start: x.starts.get(i)! } : l)) })}{\\listname ;}\\listid${listNo(ls)}}` }).join('')))
    put('listoverridetable', 2, '\\*\\listoverridetable', () => [...this.lists.values()].map((ls) => `{\\listoverride\\listid${listNo(ls)}\\listoverridecount0\\ls${ls}}`).join(''))
    put('fonttbl', 2, '\\fonttbl', () => this.fontNew.join(''))
    put('colortbl', 2, '\\colortbl', () => (o.tables.has('colortbl') || !this.colorNew.length ? '' : ';') + this.colorNew.map((c) => `\\red${parseInt(c.slice(0, 2), 16)}\\green${parseInt(c.slice(2, 4), 16)}\\blue${parseInt(c.slice(4), 16)};`).join(''))
    put('revtbl', 2, '\\*\\revtbl', () => this.peopleNew.map((n) => `{${write(n)};}`).join('')); return out
  }
}

/** In the order of the file. Tables at the top come before anything else that is put in at the same place. */
const bySpot = (a: Splice, b: Splice) => a.at - b.at || (a.end === a.at ? 0 : 1) - (b.end === b.at ? 0 : 1) || (a.late ? 0 : 1) - (b.late ? 0 : 1) || b.end - a.end
const memo = (f: () => string) => { let s: string | null = null; return () => (s ??= f()) }
const groupsDeep = (g: Group | undefined): Group[] => groups(g).flatMap((x) => [x, ...groupsDeep(x)])
const find = (g: Group, name: string): Group | undefined => { for (const e of g.l) if (e.k === 'g') { if (nameOf(e) === name) return e; const d = find(e, name); if (d) return d } return undefined }
/** The groups with words in a shape, in the order in which they are read. */
const boxesIn = (g: Group | undefined): Group[] => (g ? groups(g).flatMap((e) => (/^(shptxt|dptxbxtext)$/.test(nameOf(e)) ? [e] : nameOf(e) === 'shprslt' ? [] : boxesIn(e))) : [])
/** The words that make a group what it is, when its bracket stays. */
const lead = (g: Group): string => { const n = nameOf(g); if (!WORDS.has(n) && !starred(g)) return ''; return (starred(g) ? '\\*' : '') + (/^(field|fldrslt|fldinst|shppict|upr|ud|nesttableprops)$/.test(n) ? `\\${n}` : '') }
/** The longest run of places that only go up. */
function rising(m: number[]): Set<number> {
  const best: number[] = [], from = new Array<number>(m.length).fill(-1)
  m.forEach((v, j) => { if (v < 0) return; let lo = 0, hi = best.length; while (lo < hi) { const k = (lo + hi) >> 1; if (m[best[k]] < v) lo = k + 1; else hi = k } if (lo) from[j] = best[lo - 1]; best[lo] = j })
  const out = new Set<number>(); for (let j = best.at(-1) ?? -1; j >= 0; j = from[j]) out.add(j); return out
}

/** A Rich Text file with nothing in it. */
export function emptyRtf(): Bytes {
  const us = typeof navigator === 'undefined' || /^en-(US|CA)|^es-(MX|CO|CL)|^fil/.test(navigator.language || 'en-US')
  const head = (n: number, size: number, c: number, after = '') => `{\\s${n}\\ql\\keepn\\widctlpar\\sb${n === 1 ? 240 : 160}\\sa80\\sl259\\slmult1\\outlinelevel${n - 1}\\f0\\fs${size}\\cf${c}${after}\\sbasedon0\\snext0 heading ${n};}`
  return bytesOf(`{\\rtf1\\ansi\\ansicpg1252\\uc1\\deff0{\\fonttbl{\\f0\\fswiss\\fcharset0 Calibri;}}{\\colortbl;\\red47\\green84\\blue150;\\red31\\green55\\blue99;}\n{\\stylesheet{\\s0\\ql\\widctlpar\\sa160\\sl259\\slmult1\\f0\\fs22 Normal;}${head(1, 40, 1)}${head(2, 32, 1)}${head(3, 26, 2)}}\n\\${us ? 'paperw12240\\paperh15840' : 'paperw11906\\paperh16838'}\\margl1440\\margr1440\\margt1440\\margb1440\\widowctrl\n\\sectd\\${us ? 'pgwsxn12240\\pghsxn15840' : 'pgwsxn11906\\pghsxn16838'}\\marglsxn1440\\margrsxn1440\\margtsxn1440\\margbsxn1440\\pard\\plain\\s0\\ql\\widctlpar\\sa160\\sl259\\slmult1\\f0\\fs22 \\par}`)
}
/** Pictures that no reader of Rich Text knows, by their place in the Word file. */
export const foreign = (docx: Uint8Array): { path: string; bytes: Uint8Array }[] => { const p = new Package(docx); return p.order.filter((x) => /^word\/media\/.*\.(gif|webp|svg|tiff?|avif)$/i.test(x)).map((path) => ({ path, bytes: p.files[path] })) }
/** A letter of Word as a new Rich Text file. */
export function newRtf(docx: Uint8Array, lost?: Set<string>, pngs?: Map<string, Uint8Array>): Bytes {
  const o = rtfToDocx(bytesOf('{\\rtf1\\ansi\\ansicpg1252\\uc1\\deff0{\\fonttbl{\\f0\\froman\\fcharset0 Times New Roman;}}{\\colortbl;}\n{\\stylesheet}\n\\widowctrl\n}'))
  // Rich Text has styles for tables too, but hardly a program reads them: what they say is written on the cells.
  const p = new Package(docx); plainTables(p); return docxToRtf({ ...o, styles: new Map() }, p.pack(), lost, { fresh: true, pngs })
}
