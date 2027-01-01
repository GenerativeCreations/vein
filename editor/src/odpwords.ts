/** Words of a slide on their way back: paragraphs that did not change keep their element, the others get the looks that differ. */
import { Base, type Where } from './odpbase'
import type { Deck } from './deck'
import { canon, get, type Props } from './odf'
import { att, deep, kid, kids, NS } from './ooxml'
import { PLAIN, levelOut, markOf, paraOut, runAll, runOut } from './odlook'
import { VEIN, linesOf, reach, type Line } from './odpin'
import { paraOf, readRun, type Para, type Source } from './slidepara'

/** One text on one of the two sides. */
export interface Text { body: Element; src: Source; deck: Deck; path: string }
export interface How {
  where: Where
  /** Its levels have styles of their own, as those of the text of a slide do. */
  outline: boolean
  /** The list that holds where a paragraph names none. */
  list?: Element
  /** What the styles the words will stand on already say of a level, for words that are new. Nothing: all has to be said. */
  under?(level: number): Para | null
  /** No level says anything of the words here, as in a table: what a run leaves open is what PowerPoint takes, not what the file takes. */
  bare?: boolean
  /** New lists name a style: LibreOffice gives one without its own small marks, whatever the master says. */
  named?: boolean
  /** The theme has other colors now. */
  toned: boolean
}
interface Spot { deep: number; list: string; bare: boolean; mute?: boolean; off: boolean; grp: number; lv: Element | null; start: number | null }
const TEXT = /^text:(p|h|list|section|numbered-paragraph)$/, RUN = /^(r|fld|br)$/
const PX = 0.75, near = (a: number, b: number) => Math.abs(a - b) < 0.06
/** A link has looks of its own in PowerPoint. Here the looks are only what the file said, where there was one. */
const unlinked = (e: Element | null): Element | null => { if (!e || !kid(e, 'hlinkClick')) return e; const c = e.cloneNode(true) as Element; kid(c, 'hlinkClick')!.remove(); return c }

export class Words extends Base {
  private get raw() { return !this.o.pptx.length }
  /** The same for both sides: without what is numbered anew, and with what a number in it stands for. */
  protected flat(e: Element, deck: Deck, path: string, more?: (c: Element) => void): string {
    const c = e.cloneNode(true) as Element, rels = deck.part(path)?.rels; more?.(c)
    for (const x of [c, ...c.getElementsByTagName('*')]) for (const a of [...x.attributes]) if (a.namespaceURI === VEIN || /^v:/.test(a.name)) x.removeAttributeNode(a); else if (a.namespaceURI === NS.r && a.value) a.value = rels?.get(a.value)?.target ?? a.value; else if (/^(dirty|err|smtClean|noProof|altLang)$/.test(a.name)) x.removeAttribute(a.name)
    return canon(c, (k) => /^(creationId|extLst)$/.test(k.localName) && !deep(k, 'media').length)
  }
  /** Where a link leads, in the file's own words. */
  protected linkOf(_h: Element, _deck: Deck, _path: string): string { return '' }

  words(box: Element, orig: Element | null, now: Text, old: Text | null, how: How) {
    const paras = (b: Element) => kids(b).filter((k) => k.localName === 'p'), np = paras(now.body), op = old ? paras(old.body) : [], first = orig ? linesOf(orig) : [], here = orig ? linesOf(box) : [], linked = !!old && first.length === op.length && here.length === first.length
    const list = (b: Text) => { const l = kid(b.body, 'lstStyle'); return l ? this.flat(l, b.deck, b.path) : '' }, moved = !!old && (how.toned || list(now) !== list(old)), tones = now.src.tones
    const key = (p: Element, t: Text) => this.flat(p, t.deck, t.path) + (moved ? JSON.stringify([...kids(p).map((r) => runAll(readRun(kid(r, 'rPr'), paraOf(kid(p, 'pPr'), t.src).run, t.src.tones))), paraOut(paraOf(kid(p, 'pPr'), t.src), null)]) : '')
    interface Ref { l: Line; o: Element; el: Element; P: Para; key: string; st: string; grp: number; used: boolean }
    const grpOf = (p: Element) => { let g: Element | null = null; for (let e: Element | null = p.parentElement; e && e !== orig; e = e.parentElement) if (e.nodeName === 'text:list') g = e; return g }, tops: (Element | null)[] = []
    const refs: Ref[] = linked ? here.map((l, i) => { const g = grpOf(first[i].p); let n = tops.indexOf(g); if (n < 0) n = tops.push(g) - 1; return { l, o: first[i].p, el: op[i], P: paraOf(kid(op[i], 'pPr'), old!.src), key: key(op[i], old!), st: get(first[i].p, 'text:style-name'), grp: n, used: false } }) : []

    // Which of the old paragraphs each one is, or comes from.
    const keys = np.map((p) => key(p, now)), same: number[] = Array(np.length).fill(-1), from: number[] = Array(np.length).fill(-1)
    let a = 0, z = 0; while (a < np.length && a < refs.length && keys[a] === refs[a].key) { same[a] = a; a++ } while (z < np.length - a && z < refs.length - a && keys[np.length - 1 - z] === refs[refs.length - 1 - z].key) { same[np.length - 1 - z] = refs.length - 1 - z; z++ }
    const N = np.length - a - z, M = refs.length - a - z
    if (N > 0 && M > 0 && N * M < 4e6) { const t = Array.from({ length: N + 1 }, () => new Uint32Array(M + 1)); for (let i = N - 1; i >= 0; i--) for (let j = M - 1; j >= 0; j--) t[i][j] = keys[a + i] === refs[a + j].key ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]); for (let i = 0, j = 0; i < N && j < M; ) if (keys[a + i] === refs[a + j].key) { same[a + i] = a + j; i++; j++ } else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++ }
    for (let i = 0, last = -1; i < np.length; i++) { if (same[i] >= 0) { last = from[i] = same[i]; continue } let next = refs.length; for (let j = i; j < np.length; j++) if (same[j] >= 0) { next = same[j]; break } if (last + 1 < next) from[i] = ++last; else from[i] = last >= 0 ? last : next < refs.length ? next : -1 }
    for (let i = 0; i < np.length; i++) if (from[i] >= 0 && same[i] < 0 && (refs[from[i]].used || same.includes(from[i]))) from[i] = ~from[i] - 1; else if (from[i] >= 0) refs[from[i]].used = true
    const refOf = (i: number): { r: Ref; own: boolean } | null => (from[i] >= 0 ? { r: refs[from[i]], own: true } : from[i] < -1 ? { r: refs[~(from[i] + 1)], own: false } : null)

    // In which list each one stands, and how deep.
    const P = np.map((p) => paraOf(kid(p, 'pPr'), now.src)), marks = P.map(markOf), lvOf = (l: string, n: number) => { const e = l ? this.list(l, how.where) ?? how.list : how.list; return kids(e).find((k) => get(k, 'text:level') === String(n)) ?? null }
    const offed = (r: Ref) => this.ways.line('paragraph', r.st, how.where, 'paragraph', false)['text:enable-numbering'] === 'false', spotOf = (r: Ref): Spot => { const n = Math.max(1, Math.min(9, r.l.deep)), off = offed(r); return { deep: r.l.deep, list: r.l.list, bare: r.l.bare, mute: r.l.mute, off, grp: r.grp, lv: r.l.deep && !r.l.bare && !off ? lvOf(r.l.list, n) : null, start: r.l.from } }
    const talks = (p: Element) => kids(kid(p, 'pPr')).some((k) => /^bu(None|Char|AutoNum|Blip|Clr|ClrTx|Font|FontTx|SzPct|SzPts|SzTx)$/.test(k.localName)), spots: Spot[] = []; let group = tops.length
    for (let i = 0; i < np.length; i++) {
      const q = refOf(i), prev = spots[i - 1], L = P[i].level; if (same[i] >= 0) { spots.push(spotOf(refs[same[i]])); continue }
      const like = q && q.r.P.level === L && markOf(q.r.P) === marks[i] ? q.r : refs.find((r) => r.P.level === L && markOf(r.P) === marks[i] && (marks[i] || !!r.l.deep === (how.outline || !!q?.r.l.deep)))
      if (like && !(how.outline && !like.l.deep)) { const s = spotOf(like); spots.push({ ...s, start: q?.own && q.r === like ? s.start : null, grp: q?.r === like ? s.grp : prev?.deep && prev.list === s.list ? prev.grp : s.grp }); continue }
      const lower = q ? null : how.under?.(L) ?? null; if (how.outline && !talks(np[i]) && (!lower || markOf(lower) === marks[i])) { const l = spots.findLast((s) => s.deep && !this.lists.has(s.list))?.list ?? (how.named && how.list ? this.copyOf(how.list, how.where) : ''); spots.push({ deep: L + 1, list: l, bare: false, off: false, grp: prev?.deep && prev.list === l ? prev.grp : group++, lv: lvOf(l, L + 1), start: null }); continue }
      if (!marks[i]) { spots.push(how.outline ? { deep: L + 1, list: prev?.deep ? prev.list : '', bare: false, off: true, grp: prev?.deep ? prev.grp : group++, lv: null, start: null } : { deep: 0, list: '', bare: false, off: false, grp: -1, lv: null, start: null }); continue }
      const base = q?.r.l.list ? this.list(q.r.l.list, how.where) : how.list, name = this.listStyle(base, prev?.deep ? prev.list : '', P[i], now, how.where); spots.push({ deep: L + 1, list: name, bare: false, off: false, grp: prev?.deep && prev.list === name ? prev.grp : group++, lv: lvOf(name, L + 1), start: null })
    }

    // A mark before nothing is not shown. An empty item that was there stays one.
    spots.forEach((s, i) => { if (!s.deep || same[i] >= 0) return; const q = refOf(i), dumb = !kids(np[i]).some((k) => RUN.test(k.localName)); s.mute = dumb && !(q?.own && !q.r.l.mute && !kids(q.r.el).some((k) => RUN.test(k.localName))) })

    // The runs of the old paragraphs, to take their styles and their fields from.
    const reuse = new Map<string, string[]>(), fields = new Map<string, Element>()
    for (const r of refs) {
      const bits = (this.o.bits.get(r.o) ?? []), runs = kids(r.el).filter((k) => RUN.test(k.localName)), parts = bits.filter((b) => b.t).flatMap((b) => (b.t === '\n' ? [b] : b.t.split('\n').flatMap((_, i) => (i ? [b, b] : [b])))), names = (e: Element | null) => { const o: string[] = []; for (let x = e; x && x !== r.o; x = x.parentElement) if (x.nodeName === 'text:span' && get(x, 'text:style-name')) o.unshift(get(x, 'text:style-name')); return o }
      if (!runs.length) { const end = kid(r.el, 'endParaRPr'); if (bits[0]?.el) reuse.set(`${r.st}|${this.look(end, old!)}`, names(bits[0].el)); continue } if (parts.length !== runs.length) continue
      runs.forEach((x, i) => { const k = `${r.st}|${this.look(kid(x, 'rPr'), old!)}`, b = parts[i]; if (!reuse.has(k)) reuse.set(k, names(b.el)); if (b.of) { const id = att(x, 'id'); fields.set(id ?? `${r.st}|${kid(x, 't')?.textContent}`, b.of) } })
    }

    const make = (i: number): Element => {
      const q = refOf(i), r = q?.r, p = np[i], pPr = kid(p, 'pPr'), s = spots[i], st = r?.st ?? '', lower = r ? null : how.under?.(P[i].level) ?? null, v: Props = {}, was = r ? paraOut(r.P, kid(r.el, 'pPr')) : lower ? paraOut(lower, null) : {}, is = paraOut(P[i], pPr)
      for (const [k, x] of Object.entries(is)) if (was[k] !== x && !(!r && k === '@tabs' && !x)) v[k] = x
      // Where it starts. The list has its share in that.
      const own = r ? this.ways.line('paragraph', st, how.where, 'paragraph', false) : {}, old0 = r && spotOf(r), still = r && old0!.deep === s.deep && old0!.list === s.list && old0!.lv === s.lv && near(r.P.left, P[i].left) && near(r.P.first, P[i].first), free = how.outline && !s.off && !(s.list && s.list === this.copied.get(how.list!)) && !att(pPr, 'marL') && !att(pPr, 'indent') && own['fo:margin-left'] === undefined && own['fo:margin'] === undefined && (!lower || (near(lower.left, P[i].left) && near(lower.first, P[i].first) && markOf(lower) === marks[i]))
      if (!still && !free) { const [l, f] = reach(s.lv), left = P[i].left * PX, in1 = P[i].first * PX, l0 = lower && !s.lv && !(how.outline && markOf(lower)) ? lower : null; if (!(l0 && near(l0.left, P[i].left) && near(l0.first, P[i].first)) || s.lv) { v['fo:margin-left'] = `${+(left - l).toFixed(2)}pt`; v['fo:text-indent'] = `${+(in1 - f).toFixed(2)}pt` } if (!r && v['fo:margin-left'] === '0pt' && v['fo:text-indent'] === '0pt' && s.lv && (how.outline && (!lower || !!markOf(lower)) || !lower || (near(lower.left, 0) && near(lower.first, 0)))) { delete v['fo:margin-left']; delete v['fo:text-indent'] } }
      if (s.off !== !!old0?.off) v['text:enable-numbering'] = String(!s.off)
      const name = Object.keys(v).length ? this.other(how.where, 'paragraph', st, { paragraph: v }, 'P') : st, e = this.el(r?.o.nodeName ?? 'text:p'); if (r) for (const x of [...r.l.p.attributes]) if (q.own || !/id$/.test(x.name)) e.setAttributeNS(x.namespaceURI, x.name, x.value); this.set(e, 'text:style-name', name || null)
      const lt = r ? this.ways.line('paragraph', st, how.where, 'text', false) : {}; this.runs(e, p, now, st, lt, P[i], lower, how, reuse, fields, !refs.length, how.toned && r ? r.P : null); return e
    }
    const els = np.map((_, i) => (same[i] >= 0 ? refs[same[i]].l.p : make(i)))

    // Only other words in the same lists: each goes where the old one was.
    const alike = (x: Spot, y: Spot) => x.deep === y.deep && x.list === y.list && x.bare === y.bare && !x.mute === !y.mute && x.grp === y.grp
    if (linked && np.length === refs.length && np.every((_, i) => (from[i] === i || same[i] === i) && alike(spots[i], spotOf(refs[i])))) { els.forEach((e, i) => { if (e !== refs[i].l.p) refs[i].l.p.replaceWith(e) }); return els }
    const had = kids(box).filter((k) => TEXT.test(k.nodeName)), anchor = had.length ? this.d.createComment('') : null; if (anchor) had[0].before(anchor)
    const out: Element[] = []; let stack: { list: Element; item: Element | null; style: string }[] = [], grp = -1
    spots.forEach((s, i) => {
      const p = els[i]; if (!s.deep) { stack = []; out.push(p); return } if (s.grp !== grp) stack = []; grp = s.grp
      while (stack.length > s.deep) stack.pop(); if (stack.length === s.deep && stack[stack.length - 1].style !== s.list) stack.pop()
      while (stack.length < s.deep) { const top = stack[stack.length - 1], l = this.el('text:list', { 'text:style-name': s.list && s.list !== top?.style ? s.list : null }); if (!top) { out.push(l); if (!s.list) this.nameless.add(l) } else { if (!top.item) { top.item = this.el('text:list-item'); top.list.append(top.item) } top.item.append(l) } stack.push({ list: l, item: null, style: s.list }) }
      const top = stack[stack.length - 1]; if (s.bare && top.item) { top.item.append(p); return } top.item = this.el(s.bare || s.mute ? 'text:list-header' : 'text:list-item', { 'text:start-value': s.start }); top.list.append(top.item); top.item.append(p)
    })
    had.forEach((e) => e.remove()); if (anchor) { anchor.before(...out); anchor.remove() } else { const next = kids(box).find((k) => /^draw:(enhanced-geometry|image-map)$/.test(k.nodeName)); if (next) next.before(...out); else box.append(...out) }
    return els
  }
  private looks = new WeakMap<Element, string>()
  private look(rPr: Element | null, t: Text): string { if (!rPr) return ''; let s = this.looks.get(rPr); if (s === undefined) this.looks.set(rPr, (s = this.flat((this.raw ? rPr : unlinked(rPr))!, t.deck, t.path).replace(/^<\w+/, ''))); return s === ' >>' ? '' : s }
  private list(name: string, w: Where): Element | undefined { return this.lists.get(name) ?? this.ready.get(name) ?? this.o.odf.list(name, w) }

  private runs(e: Element, p: Element, now: Text, st: string, lt: Props, P: Para, lower: Para | null, how: How, reuse: Map<string, string[]>, fields: Map<string, Element>, anew: boolean, before: Para | null) {
    const t = now.src.tones, fontOf = lt['style:font-name'] || lt['fo:font-family'] ? this.o.odf.font(lt) : null, base: Props = { ...lt, ...(fontOf ? { '@font': fontOf } : {}) }; let full: Props | null = null, cur: Element | null = null, sig = '', gap = true, last: Element | null = null
    const chain = (rPr: Element | null): string[] => {
      const k = `${anew ? P.level : ''}${st}|${this.look(rPr, now)}`, had = how.toned ? undefined : reuse.get(k); if (had) return had
      const o = runOut(this.raw ? rPr : unlinked(rPr), t); if (this.raw && kid(rPr, 'hlinkClick')) for (const [n, v] of Object.entries(runAll(readRun(rPr, P.run, t)))) if (/underline|color|opacity/.test(n) && !/background/.test(n)) o[n] = v; full ??= runAll(P.run)
      if (how.bare || anew) { const u = lower ? runAll(lower.run) : {}; for (const [n, v] of Object.entries(full)) if (!(n in o) && u[n] !== v) o[n] = v }
      if (before) { const u = runAll(before.run); for (const [n, v] of Object.entries(full)) if (!(n in o) && u[n] !== v) o[n] = v }
      for (const n of Object.keys(base)) if (!(n in o) && !(n === 'style:font-name' || n === 'fo:font-family')) { const v = full[n] ?? PLAIN[n]; if (v !== undefined) o[n] = v }
      for (const n of Object.keys(o)) if (base[n] === o[n]) delete o[n]
      if (o['@font']) for (const n of ['@font-asian', '@font-complex']) if (o[n] === undefined && lt['style:font-name' + n.slice(5)]) o[n] = o['@font']
      const list = Object.keys(o).length ? [this.span(how.where, o)] : []; reuse.set(k, list); return list
    }
    const into = (names: string[], link: string): Element => { const s = names.join() + '|' + link; if (cur && s === sig) return cur; sig = s; let x = e; if (link) { const a = this.el('text:a', { 'xlink:href': link, 'xlink:type': 'simple' }); x.append(a); x = a } for (const n of names) { const y = this.el('text:span', { 'text:style-name': n }); x.append(y); x = y } return (cur = x) }
    const say = (to: Element, s: string) => { for (const w of s.split(/(\t|\n|\v| +)/)) { if (!w) continue; if (w === '\t') { to.append(this.el('text:tab')); gap = true } else if (w === '\n' || w === '\v') { to.append(this.el('text:line-break')); gap = true } else if (w[0] === ' ') { const n = w.length - (gap ? 0 : 1); if (!gap) to.append(' '); if (n) to.append(this.el('text:s', { 'text:c': n > 1 ? n : null })); gap = true; last = to } else { to.append(w); gap = false; last = null } } }
    let any = false
    for (const r of kids(p)) {
      if (r.localName === 'AlternateContent' || r.localName === 'm') { this.lost.add('formulas in slides'); continue } if (!RUN.test(r.localName)) continue; any = true
      const rPr = kid(r, 'rPr'), h = kid(rPr, 'hlinkClick'), to = into(chain(rPr), h ? this.linkOf(h, now.deck, now.path) : '')
      if (r.localName === 'br') { to.append(this.el('text:line-break')); gap = true; continue } const s = kid(r, 't')?.textContent ?? '', id = att(r, 'id'), f = fields.get(id ?? `${st}|${s}`)
      if (f && (r.localName === 'fld' || !id)) { to.append(this.d.importNode(f, true)); gap = false; last = null; continue }
      const type = r.localName === 'fld' ? att(r, 'type') ?? '' : ''; if (type === 'slidenum') { to.append(this.el('text:page-number', {}, s || '<number>')); gap = false; last = null } else if (/^datetime/.test(type)) { to.append(this.el(+type.slice(8) >= 10 ? 'text:time' : 'text:date', {}, s)); gap = false; last = null } else say(to, s)
    }
    // A space at the very end would not be read again.
    if (last) { const l = (last as Element).lastChild; if (l?.nodeType === 3 && l.nodeValue === ' ') l.replaceWith(this.el('text:s')) }
    if (!any) { const end = chain(kid(p, 'endParaRPr')); let x = e; for (const n of end) { const y = this.el('text:span', { 'text:style-name': n }); x.append(y); x = y } }
  }

  /** New lists that name no style of their own. */
  protected nameless = new Set<Element>()
  private copied = new Map<Element, string>()
  private copyOf(l: Element, w: Where): string { let n = this.copied.get(l); if (!n) { n = this.fresh('L'); const c = this.d.importNode(l, true) as Element; this.set(c, 'style:name', n); c.removeAttributeNS('urn:oasis:names:tc:opendocument:xmlns:style:1.0', 'display-name'); this.part(w, 'office:automatic-styles').append(c); this.copied.set(l, n); this.ready.set(n, c) } return n }
  private ready = new Map<string, Element>();
  private lists = new Map<string, Element>(); private listMade = new Map<string, string>()
  /** A list like the one around it, with this mark at the level of the paragraph. `name`: the one made for the paragraph before, which may take another level. */
  private listStyle(base: Element | undefined, name: string, p: Para, t: Text, w: Where): string {
    const first = p.first * PX, left = p.left * PX, key = JSON.stringify([w, get(base, 'style:name'), markOf(p), left.toFixed(1), first.toFixed(1)]), had = this.listMade.get(key); if (had) return had; const lv = p.level + 1, prev = this.lists.get(name)
    let l = prev && !this.marked.has(name + lv) ? prev : undefined, n = name
    if (!l) { n = this.fresh('L'); l = base ? (this.d.importNode(base, true) as Element) : this.el('text:list-style'); this.set(l, 'style:name', n); l.removeAttributeNS('urn:oasis:names:tc:opendocument:xmlns:style:1.0', 'display-name'); this.part(w, 'office:automatic-styles').append(l); this.lists.set(n, l) }
    kids(l).filter((k) => get(k, 'text:level') === String(lv)).forEach((k) => k.remove()); const e = this.levelEl(p, lv, t); l.insertBefore(e, kids(l).find((k) => +get(k, 'text:level') > lv) ?? null); this.marked.add(n + lv); this.listMade.set(key, n); return n
  }
  private marked = new Set<string>()
  levelEl(p: Para, lv: number, t: Text): Element {
    const o = levelOut(p), first = p.first * PX, left = p.left * PX, e = this.el(o.name, { 'text:level': lv, ...o.a }); if (p.picture) { const r = this.rel(p.picture, t); if (r) this.put(e, { 'xlink:href': this.picture(r), 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad' }) }
    e.append(this.el('style:list-level-properties', { 'text:space-before': `${+(first < 0 ? left + first : left).toFixed(2)}pt`, 'text:min-label-width': first < 0 ? `${+(-first).toFixed(2)}pt` : null, ...(p.picture ? { 'style:vertical-pos': 'middle', 'style:vertical-rel': 'line', 'fo:width': `${(p.run.size * 0.5).toFixed(1)}pt`, 'fo:height': `${(p.run.size * 0.5).toFixed(1)}pt` } : {}) })); if (!p.picture) e.append(this.el('style:text-properties', o.text)); return e
  }
  protected rel(id: string, t: { deck: Deck; path: string }): string | null { const r = t.deck.part(t.path)?.rels.get(id); return r && !r.outside ? r.target : null }
}
