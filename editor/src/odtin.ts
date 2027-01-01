/**
 * An OpenDocument letter as a Word file in memory, so the one word processor here edits both. Every piece of the Word
 * file carries the number of the piece it was made from. What comes back unchanged is then written as it was.
 */
import { zipSync, strToU8 } from 'fflate'
import type { Bytes } from './kit'
import { kid, kids, mime, NS } from './ooxml'
import { over, emu, esc, get, layoutIn, lettersIn, lineIn, Odf, pprOf, props, pts, rprOf, tabsOf, tw, w, type Bits, type Props, type Scope, type Tab } from './odf'
import { outlines } from './open'
import { shown } from './meta'
import { mathIn } from './mathml'

const R = NS.r, T = 'application/vnd.openxmlformats-officedocument.wordprocessingml.', WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
const SPACE = `xmlns:w="${NS.w}" xmlns:r="${R}" xmlns:wp="${NS.wp}" xmlns:a="${NS.a}" xmlns:pic="${NS.pic}" xmlns:wps="${WPS}" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"`
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

/** What is needed to write an edited letter back into the file it came from. */
export interface Origin {
  odf: Odf
  docx: Bytes
  /** The pieces by number. */
  src: Element[]
  scope: Scope[]
  /** Paragraphs that stand in a list: its style, how deep, and whether they carry no number of their own. */
  lists: Map<number, { list: string; level: number; bare: boolean }>
  nums: Map<string, { list: string; outline: boolean; group: string }>
  styles: Map<string, { family: string; name: string }>
  /** Which master page each header or footer part was made from, and where in it. */
  edges: Map<string, { master: string; kind: string; n: number }>
  sects: Map<number, { master: string; first?: string; wrap: number | null }>
  /** Things that hang on a page and stand outside of every paragraph. */
  loose: Set<number>
  /** Nothing in the letter came from this file, which is only what it is put into. */
  fresh?: boolean
}

interface Para { p: Bits; mark: Bits; runs: string; n: number; sect: string }
interface Place { scope: Scope; rels: string[]; list: { style: string; level: number; num: string } | null; wrap: number | null }
export const LEVEL = (e: Element | undefined, at: number) => kids(e).find((x) => get(x, 'text:level') === String(at))

export function odtToDocx(b: Uint8Array): Origin {
  const odf = new Odf(b), src: Element[] = [], scopes: Scope[] = [], lists: Origin['lists'] = new Map(), nums: Origin['nums'] = new Map(), styles: Origin['styles'] = new Map(), edges: Origin['edges'] = new Map(), sects: Origin['sects'] = new Map(), loose = new Set<number>()
  const files: Record<string, Uint8Array> = {}, types: string[] = [], exts = new Set<string>(), media = new Map<string, string>()
  const note = (e: Element, scope: Scope) => { scopes.push(scope); return src.push(e) - 1 }
  const newPlace = (scope: Scope): Place => ({ scope, rels: [], list: null, wrap: null })
  const rel = (at: Place, type: string, target: string, outside = false) => { const id = `rId${at.rels.length + 1}`; at.rels.push(`<Relationship Id="${id}" Type="${R}/${type}" Target="${esc(target)}"${outside ? ' TargetMode="External"' : ''}/>`); return id }
  const put = (p: string, s: string) => { files[p] = strToU8(HEAD + s) }
  const relsFile = (p: string, at: Place) => { if (at.rels.length) { const i = p.lastIndexOf('/'); put(`${p.slice(0, i)}/_rels/${p.slice(i + 1)}.rels`, `<Relationships xmlns="${NS.rel}">${at.rels.join('')}</Relationships>`) } }
  const main = newPlace('content')

  // ---- styles

  const ids = new Map<string, string>(), taken = new Set<string>()
  const idOf = (family: 'paragraph' | 'text', name: string): string => {
    const key = family + '/' + name, old = ids.get(key)
    if (old !== undefined) return old
    const h = /^Heading_20_(\d)$/.exec(name)
    let id = family === 'paragraph' ? (h ? 'Heading' + h[1] : { Standard: 'Normal', Quotations: 'Quote' }[name]) : name === 'Internet_20_link' || name === 'Internet_20_Link' ? 'Hyperlink' : undefined
    id ??= name.replace(/_[0-9a-f]{2}_/gi, '').replace(/[^\w]/g, '') || 'Style'
    if (family === 'text' && taken.has(id)) id += 'Char'
    while (taken.has(id)) id += '1'
    taken.add(id); ids.set(key, id); styles.set(id, { family, name })
    return id
  }
  const has = (family: 'paragraph' | 'text', name: string) => { const s = odf.style(family, name, 'content'); return !!s && !s.auto }
  /** A style the file names but does not describe. Every program has these. */
  const KNOWN: Record<string, string> = { Title: '<w:pPr><w:spacing w:before="240" w:after="120"/><w:jc w:val="center"/></w:pPr><w:rPr><w:rFonts w:ascii="Liberation Sans" w:hAnsi="Liberation Sans"/><w:b/><w:sz w:val="56"/></w:rPr>', Subtitle: '<w:pPr><w:spacing w:before="60" w:after="120"/><w:jc w:val="center"/></w:pPr><w:rPr><w:rFonts w:ascii="Liberation Sans" w:hAnsi="Liberation Sans"/><w:sz w:val="36"/></w:rPr>', ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`Heading_20_${i}`, `<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${i - 1}"/></w:pPr><w:rPr><w:rFonts w:ascii="Liberation Sans" w:hAnsi="Liberation Sans"/><w:b/><w:sz w:val="${[36, 32, 28, 26, 24, 24][i - 1]}"/></w:rPr>`])) }, extraStyles = new Map<string, string>()
  const unknown = (name: string): string => { if (!name || !KNOWN[name]) return ''; const id = idOf('paragraph', name); extraStyles.set(id, `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${/^Heading/.test(id) ? 'heading ' + id.slice(7) : name}"/><w:basedOn w:val="Normal"/><w:qFormat/>${KNOWN[name]}</w:style>`); return name }
  const standard = has('paragraph', 'Standard') ? 'Standard' : ''
  if (standard) idOf('paragraph', 'Standard'); else { taken.add('Normal'); ids.set('paragraph/', 'Normal') }
  const fromIndent = odf.setting('TabsRelativeToIndent') !== 'false'

  // ---- lists

  const numbering: string[] = [], instances: string[] = [], abstracts = new Map<string, number>(), lastOf = new Map<string, string>(), byId = new Map<string, string>()
  const FMT: Record<string, string> = { '1': 'decimal', a: 'lowerLetter', A: 'upperLetter', i: 'lowerRoman', I: 'upperRoman' }
  const abstract = (key: string, e: Element | undefined, scope: Scope): number => {
    const old = abstracts.get(scope + '/' + key)
    if (old !== undefined) return old
    const lv = Array.from({ length: 9 }, (_, i) => {
      const l = LEVEL(e, i + 1), lp = kid(l ?? null, 'list-level-properties'), la = kid(lp, 'list-level-label-alignment'), number = l && /number$|outline-level-style$/.test(l.nodeName), format = number ? get(l, 'style:num-format') : ''
      const left = la ? tw(get(la, 'fo:margin-left')) ?? 0 : (tw(get(lp, 'text:space-before')) ?? 0) + (tw(get(lp, 'text:min-label-width')) ?? 0), hang = la ? -(tw(get(la, 'fo:text-indent')) ?? 0) : tw(get(lp, 'text:min-label-width')) ?? 0
      let text = '•', rPr = ''
      if (number) {
        const own = get(l, 'loext:num-list-format')
        if (own) text = own.replace(/%(\d+)%/g, '%$1')
        else { const deep = Number(get(l, 'text:display-levels') || 1); text = format ? get(l, 'style:num-prefix') + Array.from({ length: deep }, (_, k) => `%${i + 2 - deep + k}`).join('.') + get(l, 'style:num-suffix') : get(l, 'style:num-prefix') + get(l, 'style:num-suffix') }
      } else if (l && l.nodeName === 'text:list-level-style-bullet') { const c = get(l, 'text:bullet-char'); text = !c ? '' : /[\ue000-\uf8ff]/.test(c) ? { '\uf0a7': '▪', '\uf06f': '○', '\uf0fc': '✓', '\uf0d8': '➢', '\uf0be': '–' }[c] ?? '•' : c }
      if (l && get(l, 'text:style-name')) { const t = odf.full('text', get(l, 'text:style-name'), scope, 'text'); rPr = rprOf(pick(lettersIn(t, odf, 11), ['b', 'i', 'color', 'sz', 'u'])) } 
      const own = props(kid(l ?? null, 'text-properties')); if (!number) { delete own['style:font-name']; delete own['fo:font-family'] } rPr ||= rprOf(lettersIn(own, odf, 11))
      const follow = la ? { space: 'space', nothing: 'nothing' }[get(la, 'text:label-followed-by')] : undefined
      return w('lvl', { ilvl: i }, w('start', { val: get(l, 'text:start-value') || 1 }) + w('numFmt', { val: number ? FMT[format] ?? (format ? 'decimal' : 'none') : 'bullet' }) + (follow ? w('suff', { val: follow }) : '') + w('lvlText', { val: text }) + w('lvlJc', { val: { center: 'center', end: 'right', right: 'right' }[get(lp, 'fo:text-align')] ?? 'left' }) + w('pPr', {}, w('ind', { left, ...(hang >= 0 ? { hanging: hang } : { firstLine: -hang }) })) + (rPr ? w('rPr', {}, rPr) : ''))
    }).join('')
    const id = numbering.push(lv) - 1
    numbering[id] = w('abstractNum', { abstractNumId: id }, w('multiLevelType', { val: 'multilevel' }) + lv)
    abstracts.set(scope + '/' + key, id); return id
  }
  const used = new Set<number>()
  const instance = (key: string, e: Element | undefined, scope: Scope, group: string, start?: { level: number; at: number }): string => {
    const a = abstract(key, e, scope), id = String(instances.length + 1), again = used.has(a); used.add(a)
    const over = start ? w('lvlOverride', { ilvl: start.level }, w('startOverride', { val: start.at })) : again ? Array.from({ length: 9 }, (_, i) => w('lvlOverride', { ilvl: i }, w('startOverride', { val: get(LEVEL(e, i + 1), 'text:start-value') || 1 }))).join('') : ''
    instances.push(w('num', { numId: id }, w('abstractNumId', { val: a }) + over)); nums.set(id, { list: key, outline: key === '*outline', group }); return id
  }
  const numbered = kids(odf.outline).filter((l) => get(l, 'style:num-format')).map((l) => Number(get(l, 'text:level'))), outlineNum = numbered.length ? instance('*outline', odf.outline ?? undefined, 'styles', '*outline') : ''

  const styleXml: string[] = []
  {
    const d = odf.basis('paragraph'), t = props(odf.part(d, 'text')), z = pts(t['fo:font-size']) ?? 12
    styleXml.push(w('docDefaults', {}, w('rPrDefault', {}, w('rPr', {}, rprOf({ sz: w('sz', { val: z * 2 }), szCs: w('szCs', { val: z * 2 }), ...lettersIn({ ...t, 'fo:font-size': z + 'pt' }, odf, z) }))) + w('pPrDefault', {}, w('pPr', {}, pprOf(layoutIn(props(odf.part(d, 'para')), tabsOf(odf.part(d, 'para'))))))))
    if (!standard) styleXml.push(`<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>`)
    for (const s of odf.named('paragraph')) {
      const id = idOf('paragraph', s.name), tp = props(odf.part(s, 'text')), pp = props(odf.part(s, 'para')), up = s.up && has('paragraph', s.up) ? idOf('paragraph', s.up) : '', next = get(s.el, 'style:next-style-name'), lvl = Number(get(s.el, 'style:default-outline-level')) || 0, name = get(s.el, 'style:display-name') || s.name.replace(/_([0-9a-f]{2})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
      const bits = layoutIn(pp, tabsOf(odf.part(s, 'para')), tabsUnder(s.up, 'content'), fromIndent ? tw(odf.full('paragraph', s.name, 'content', 'para')['fo:margin-left']) ?? 0 : 0)
      if (lvl) { bits.outlineLvl = w('outlineLvl', { val: lvl - 1 }); if (outlineNum && numbered.includes(lvl)) bits.numPr = w('numPr', {}, w('ilvl', { val: lvl - 1 }) + w('numId', { val: outlineNum })) }
      const plain = id === 'Normal' ? 'Normal' : /^Heading\d$/.test(id) ? 'heading ' + id.slice(7) : id === 'Quote' ? 'Quote' : name, rPr = rprOf(lettersIn(tp, odf, odf.size('paragraph', s.up, 'content'))), pPr = pprOf(bits)
      styleXml.push(`<w:style w:type="paragraph"${id === 'Normal' ? ' w:default="1"' : ''} w:styleId="${id}">` + w('name', { val: plain }) + (up ? w('basedOn', { val: up }) : '') + (next && has('paragraph', next) ? w('next', { val: idOf('paragraph', next) }) : '') + '<w:qFormat/>' + (pPr ? w('pPr', {}, pPr) : '') + (rPr ? w('rPr', {}, rPr) : '') + '</w:style>')
    }
    for (const s of odf.named('text')) { const id = idOf('text', s.name), r = rprOf(lettersIn(props(odf.part(s, 'text')), odf, odf.size('text', s.up, 'content'))), up = s.up && has('text', s.up) ? idOf('text', s.up) : ''; styleXml.push(w('style', { type: 'character', styleId: id }, w('name', { val: id === 'Hyperlink' ? 'Hyperlink' : get(s.el, 'style:display-name') || s.name }) + (up ? w('basedOn', { val: up }) : '') + (r ? w('rPr', {}, r) : ''))) }
  }
  function tabsUnder(name: string, scope: Scope): Tab[] { for (const s of odf.chain('paragraph', name, scope)) { const t = tabsOf(odf.part(s, 'para')); if (t) return t } return [] }

  // ---- changes, comments, notes

  const regions = new Map<string, { kind: 'ins' | 'del' | 'fmt'; who: string; when: string; el: Element }>()
  for (const r of [odf.content, odf.styles].flatMap((d) => [...(d?.getElementsByTagName('text:changed-region') ?? [])])) { const c = kids(r)[0], i = kid(c, 'change-info'); if (c) regions.set(get(r, 'text:id') || get(r, 'xml:id'), { kind: c.localName === 'insertion' ? 'ins' : c.localName === 'deletion' ? 'del' : 'fmt', who: kid(i, 'creator')?.textContent ?? '', when: (kid(i, 'date')?.textContent ?? '').replace(/(\.\d+)?Z?$/, 'Z'), el: c }) }
  let trace = 0
  const traced = (kind: 'ins' | 'del', r: { who: string; when: string }, inside = '') => w(kind, { id: 90000 + trace++, author: r.who || 'Unknown', date: r.when.length > 1 ? r.when : null }, inside)
  let inserting: string | null = null, restyled: string | null = null
  const comments: { id: number; who: string; when: string; short: string; paras: string[]; parent: string; done: boolean; name: string; n: number }[] = [], notes = { footnote: [] as string[], endnote: [] as string[] }, noteRels = { footnote: newPlace('content'), endnote: newPlace('content') }
  const ends = new Set([...odf.content.getElementsByTagName('office:annotation-end')].map((e) => get(e, 'office:name')))
  let bookmarks = 1
  const marks = new Map<string, number>()

  // ---- words

  const parts = (p: Para | undefined) => p!
  interface Flow { out: Para[]; make: () => Para; at: Place; tail: boolean }
  interface Say { own: Props; style: string; named?: string; size: number }
  const rPrOf = (s: Say) => { const b = lettersIn(s.own, odf, s.size); if (s.style) b.rStyle = w('rStyle', { val: s.style }); return rprOf(b) }
  /** A changed look is only known to have changed, not from what. So what it was is what it is. */
  const looked = (r: string) => { const g = restyled ? regions.get(restyled) : null; return g ? r + w('rPrChange', { id: 90000 + trace++, author: g.who || 'Unknown', date: g.when.length > 1 ? g.when : null }, `<w:rPr>${r}</w:rPr>`) : r }
  function emit(f: Flow, s: Say, inside: string) { const r = looked(rPrOf(s)), run = `<w:r>${r ? `<w:rPr>${r}</w:rPr>` : ''}${inside}</w:r>`, g = inserting ? regions.get(inserting) : null; f.out.at(-1)!.runs += g ? traced('ins', g, run) : run }
  const said = (t: string, del = false) => `<w:${del ? 'delText' : 't'} xml:space="preserve">${esc(t)}</w:${del ? 'delText' : 't'}>`
  /** What a wrapper holds, as its own runs. */
  function inner(f: Flow, run: () => void): string { const p = f.out.at(-1)!, was = p.runs; p.runs = ''; run(); const r = f.out.at(-1) === p ? p.runs : ''; if (f.out.at(-1) === p) p.runs = was; return r }
  const FIELDS: Record<string, (e: Element) => string> = {
    'text:page-number': () => 'PAGE', 'text:page-count': () => 'NUMPAGES', 'text:date': () => 'DATE', 'text:time': () => 'TIME', 'text:title': () => 'TITLE', 'text:subject': () => 'SUBJECT', 'text:keywords': () => 'KEYWORDS', 'text:description': () => 'COMMENTS', 'text:initial-creator': () => 'AUTHOR', 'text:author-name': () => 'AUTHOR', 'text:creator': () => 'LASTSAVEDBY', 'text:file-name': () => 'FILENAME', 'text:creation-date': () => 'CREATEDATE', 'text:modification-date': () => 'SAVEDATE', 'text:print-date': () => 'PRINTDATE', 'text:word-count': () => 'NUMWORDS', 'text:character-count': () => 'NUMCHARS', 'text:chapter': () => 'STYLEREF 1',
    'text:sequence': (e) => `SEQ ${get(e, 'text:name')} \\* ARABIC`, 'text:bookmark-ref': (e) => `${get(e, 'text:reference-format') === 'page' ? 'PAGEREF' : 'REF'} ${get(e, 'text:ref-name')} \\h`, 'text:reference-ref': (e) => `REF ${get(e, 'text:ref-name')} \\h`, 'text:sequence-ref': (e) => `REF ${get(e, 'text:ref-name')} \\h`, 'text:note-ref': (e) => `NOTEREF ${get(e, 'text:ref-name')} \\h`, 'text:user-defined': (e) => `DOCPROPERTY "${get(e, 'text:name')}"`,
  }
  function words(e: Element, f: Flow, s: Say) {
    for (const c of [...e.childNodes]) {
      if (c.nodeType === 3) { let t = (c.nodeValue ?? '').replace(/[ \t\r\n]+/g, ' '); if (f.tail && t[0] === ' ') t = t.slice(1); if (t) { f.tail = t.endsWith(' '); emit(f, s, said(t)) } continue }
      if (c.nodeType !== 1) continue
      const k = c as Element, n = k.nodeName, kept = () => ({ odf: note(k, f.at.scope) })
      switch (n) {
        case 'text:span': { const name = get(k, 'text:style-name'), under = odf.under('text', name, f.at.scope), base = under ? idOf('text', under) : s.style; words(k, f, { own: over({ ...s.own, ...(under && s.style && base !== s.style ? odf.full('text', s.named ?? '', f.at.scope, 'text') : {}) }, odf.own('text', name, f.at.scope, 'text')), style: base, named: under || s.named, size: s.size }); break }
        case 'text:s': { const t = ' '.repeat(Math.min(1000, Number(get(k, 'text:c') || 1))); f.tail = false; emit(f, s, said(t)); break }
        case 'text:tab': f.tail = false; emit(f, s, '<w:tab/>'); break
        case 'text:line-break': f.tail = true; emit(f, s, '<w:br/>'); break
        case 'text:a': { const id = rel(f.at, 'hyperlink', get(k, 'xlink:href'), true), to = get(k, 'xlink:href'), a = kept(), look = has('text', get(k, 'text:style-name') || 'Internet_20_link') ? idOf('text', get(k, 'text:style-name') || 'Internet_20_link') : '', r = inner(f, () => words(k, f, { ...s, style: look || s.style, ...(look && { named: get(k, 'text:style-name') || 'Internet_20_link' }) })); parts(f.out.at(-1)).runs += `<w:hyperlink ${to.startsWith('#') ? `w:anchor="${esc(to.slice(1).split('|')[0])}"` : `r:id="${id}"`} w:odf="${a.odf}">${r}</w:hyperlink>`; break }
        case 'text:note': {
          const kind = get(k, 'text:note-class') === 'endnote' ? 'endnote' : 'footnote', own = get(kid(k, 'note-citation'), 'text:label'), at = noteRels[kind]; at.scope = f.at.scope
          const id = notes[kind].push('') + 1, was = inserting; inserting = null; const body = blocks(kid(k, 'note-body')!, at, `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr>${own ? said(own) : `<w:${kind}Ref/>`}</w:r>`); inserting = was
          notes[kind][id - 2] = w(kind, { id, ...kept() }, body || '<w:p/>'); f.tail = false
          emit(f, { ...s, own: { ...s.own, 'style:text-position': 'super 58%' } }, w(kind + 'Reference', { id, ...(own ? { customMarkFollows: 1 } : {}) }) + (own ? said(own) : '')); break }
        case 'office:annotation': {
          const id = comments.length, name = get(k, 'office:name') || `#${id}`, ps = kids(k).filter((x) => /^text:(p|h|list)$/.test(x.nodeName)).flatMap((x) => (x.localName === 'list' ? [...x.getElementsByTagName('text:p')] : [x])).map((x) => plainOf(x))
          comments.push({ id, who: kid(k, 'creator')?.textContent ?? '', when: (kid(k, 'date')?.textContent ?? '').replace(/(\.\d+)?Z?$/, 'Z'), short: kid(k, 'creator-initials')?.textContent ?? '', paras: ps, parent: get(k, 'loext:parent-name'), done: get(k, 'loext:resolved') === 'true', name, ...{ n: kept().odf } }); marks.set(name, id)
          const p = f.out.at(-1)!; p.runs += w('commentRangeStart', { id }); if (!ends.has(name)) p.runs += w('commentRangeEnd', { id }) + `<w:r>${w('commentReference', { id })}</w:r>`; break }
        case 'office:annotation-end': { const id = marks.get(get(k, 'office:name')); if (id !== undefined) f.out.at(-1)!.runs += w('commentRangeEnd', { id }) + `<w:r>${w('commentReference', { id })}</w:r>`; break }
        case 'text:change-start': { const id = get(k, 'text:change-id'), g = regions.get(id); if (g?.kind === 'ins') inserting = id; else if (g?.kind === 'fmt') restyled = id; break }
        case 'text:change-end': if (inserting === get(k, 'text:change-id')) inserting = null; else if (restyled === get(k, 'text:change-id')) restyled = null; break
        case 'text:change': { const g = regions.get(get(k, 'text:change-id')); if (g?.kind === 'del') gone(g, f, s); break }
        case 'text:bookmark': case 'text:reference-mark': { const id = bookmarks++; f.out.at(-1)!.runs += w('bookmarkStart', { id, name: get(k, 'text:name'), ...kept() }) + w('bookmarkEnd', { id }); break }
        case 'text:bookmark-start': case 'text:reference-mark-start': { const id = bookmarks++; marks.set('b/' + get(k, 'text:name'), id); f.out.at(-1)!.runs += w('bookmarkStart', { id, name: get(k, 'text:name'), ...kept() }); break }
        case 'text:bookmark-end': case 'text:reference-mark-end': { const id = marks.get('b/' + get(k, 'text:name')); if (id !== undefined) f.out.at(-1)!.runs += w('bookmarkEnd', { id, ...kept() }); break }
        case 'text:soft-page-break': break
        case 'text:ruby': { const b = kid(k, 'ruby-base'), t = kid(k, 'ruby-text'), r = (q: Element | null, small: boolean) => { const g: Flow = { ...f, out: [{ p: {}, mark: {}, runs: '', n: -1, sect: '' }], tail: false }; if (q) words(q, g, small ? { ...s, own: { ...s.own, 'fo:font-size': '50%' } } : s); return g.out.map((x) => x.runs).join('') }; emit(f, s, `<w:ruby w:odf="${kept().odf}"><w:rubyPr><w:rubyAlign w:val="center"/></w:rubyPr><w:rt>${r(t, true)}</w:rt><w:rubyBase>${r(b, false)}</w:rubyBase></w:ruby>`); break }
        case 'loext:content-control': { const a = kept(), check = get(k, 'loext:checkbox') === 'true', r = inner(f, () => words(k, f, s)); f.out.at(-1)!.runs += `<w:sdt><w:sdtPr w:odf="${a.odf}">${get(k, 'loext:alias') ? w('alias', { val: get(k, 'loext:alias') }) : ''}${get(k, 'loext:tag') ? w('tag', { val: get(k, 'loext:tag') }) : ''}${check ? `<w14:checkbox><w14:checked w14:val="${get(k, 'loext:checked') === 'true' ? 1 : 0}"/></w14:checkbox>` : get(k, 'loext:plain-text') ? '<w:text/>' : ''}</w:sdtPr><w:sdtContent>${r || '<w:r><w:t/></w:r>'}</w:sdtContent></w:sdt>`; break }
        default: {
          if (/^(draw|dr3d):/.test(n)) { const g = drawn(k, f.at); if (g) { f.tail = false; if (g.startsWith('<m:')) f.out.at(-1)!.runs += g; else emit(f, s, g) } break }
          const field = FIELDS[n]
          if (field || (n.startsWith('text:') && k.childNodes.length && !/^text:(meta|numbered-paragraph)$/.test(n))) { const a = kept(), r = inner(f, () => words(k, f, s)); f.tail = false; f.out.at(-1)!.runs += `<w:fldSimple w:instr=" ${esc(field ? field(k) : 'QUOTE')} " w:odf="${a.odf}">${r || `<w:r>${said(k.textContent ?? '')}</w:r>`}</w:fldSimple>` }
          else if (k.childNodes.length) words(k, f, s)
          else if (!/^text:(change|toc-mark|alphabetical-index-mark|user-index-mark)/.test(n)) { const id = bookmarks++; f.out.at(-1)!.runs += w('bookmarkStart', { id, name: '_odf' + id, ...kept() }) + w('bookmarkEnd', { id }) }
        }
      }
    }
  }
  /** Words somebody deleted, at the place where they were. */
  function gone(g: { who: string; when: string; el: Element }, f: Flow, s: Say) {
    const ps = kids(g.el).filter((x) => !/change-info$/.test(x.nodeName)).flatMap((x) => (/^text:(p|h)$/.test(x.nodeName) ? [x] : [...x.getElementsByTagName('text:p')]))
    // The paragraphs that ended in there looked their own way, and may have been in a list. The last one is the one around.
    const looks: Para[] = []; if (ps.length > 1) { const was = f.at.list, c0 = { ...cur }, i0 = inserting, r0 = restyled, t: (Para | string)[] = []; inserting = restyled = null; f.at.list = null; for (const x of kids(g.el)) if (x.nodeName === 'text:list') list(x, t, f.at, () => ''); else if (/^text:(p|h)$/.test(x.nodeName)) one(x, t, f.at, false, () => ''); f.at.list = was; cur = c0; inserting = i0; restyled = r0; for (const x of t) if (typeof x !== 'string') looks.push(x) }
    ps.forEach((p, i) => {
      if (i && looks.length === ps.length) { const q = f.out.at(-1)!; q.p = looks[i - 1].p; q.mark = looks[i - 1].mark }
      if (i) { f.out.at(-1)!.mark.del = traced('del', g); const q = f.make(); f.out.push(q) }
      const was = inserting; inserting = null
      const h: Flow = { ...f, out: [{ p: {}, mark: {}, runs: '', n: -1, sect: '' }], tail: false }
      words(p, h, { ...s, own: over({ ...s.own }, odf.own('paragraph', get(p, 'text:style-name'), f.at.scope, 'text')) }); inserting = was
      const r = h.out.map((x) => x.runs).join('').replace(/<w:t( [^>]*)?>/g, '<w:delText$1>').replace(/<\/w:t>/g, '</w:delText>'); if (r) f.out.at(-1)!.runs += traced('del', g, r)
    })
  }
  const plainOf = (e: Element): string => { let t = ''; for (const c of e.childNodes) if (c.nodeType === 3) t += (c.nodeValue ?? '').replace(/\s+/g, ' '); else if (c.nodeName === 'text:s') t += ' '.repeat(Number(get(c as Element, 'text:c') || 1)); else if (c.nodeName === 'text:tab') t += '\t'; else if (c.nodeName === 'text:line-break') t += '\n'; else if (c.nodeType === 1) t += plainOf(c as Element); return t }

  // ---- pictures, frames and shapes

  let drawings = 1
  const image = (i: Element, at: Place): string | null => {
    const href = decodeURIComponent(get(i, 'xlink:href')).replace(/^\.\//, ''), own = kid(i, 'binary-data')
    if (/^https?:/.test(href)) return null
    let b = odf.zip.files[href]; if (!b && own) b = Uint8Array.from(atob((own.textContent ?? '').replace(/\s/g, '')), (c) => c.charCodeAt(0))
    if (!b) return null
    const s = shown(b, href || 'x.png'); if (!s) return null
    let to = media.get(href || String(media.size))
    if (!to) { const k = b[0] === 0x89 ? 'png' : b[0] === 0xff ? 'jpg' : b[0] === 0x47 ? 'gif' : (href.split('.').pop() ?? 'png').toLowerCase(), m = mime('x.' + k) ? k : /^data:image\/svg/.test(s) ? 'svg' : 'png'; to = `media/image${media.size + 1}.${m}`; media.set(href || to, to); files['word/' + to] = b; exts.add(m) }
    return rel(at, 'image', to)
  }
  function drawn(e: Element, at: Place, place?: { x: number; y: number }): string {
    if (e.nodeName === 'draw:a') { const k = kids(e)[0]; return k ? drawn(k, at) : '' }
    const n = note(e, at.scope), st = get(e, 'draw:style-name') || get(e, 'presentation:style-name'), g = odf.full('graphic', st, at.scope, 'graf'), anchor = place ? 'paragraph' : get(e, 'text:anchor-type') || g['text:anchor-type'] || 'paragraph'
    let cx = emu(get(e, 'svg:width') || g['svg:width'] || g['fo:min-width']), cy = emu(get(e, 'svg:height') || g['svg:height'] || get(kid(e, 'text-box'), 'fo:min-height') || g['fo:min-height']), x = emu(get(e, 'svg:x')), y = emu(get(e, 'svg:y')), turn = 0
    const t = get(e, 'draw:transform'); if (t) { const r = /rotate\s*\(\s*(-?[\d.e-]+)/.exec(t), q = /translate\s*\(\s*(-?[\d.]+\w*)[\s,]+(-?[\d.]+\w*)/.exec(t); if (q) { x = emu(q[1]); y = emu(q[2]) } if (r) { const a = -Number(r[1]); turn = Math.round((a * 180) / Math.PI * 60000); const mx = (cx / 2) * Math.cos(a) - (cy / 2) * Math.sin(a), my = (cx / 2) * Math.sin(a) + (cy / 2) * Math.cos(a); x += mx - cx / 2; y += my - cy / 2 } }
    const alt = kid(e, 'desc')?.textContent || kid(e, 'title')?.textContent || '', id = drawings++
    if (e.nodeName === 'draw:g') { const all = kids(e).filter((k) => /^draw:/.test(k.nodeName)).map((k) => drawn(k, at)).join('').replace(/ w:odf="(\d+)"/g, ''); let k = 0; return all.replace(/<wp:docPr /g, () => `<wp:docPr w:odf="${k++ ? -2 - n : n}" `) }
    const formula = kids(e).find((k) => k.nodeName === 'draw:object'), folder = formula ? get(formula, 'xlink:href').replace(/^\.\/|\/$/g, '') : ''
    if (formula) { const m = kid(formula, 'math') ?? (/math/i.test(odf.zip.text(folder + '/content.xml').slice(0, 600)) ? odf.zip.xml(folder + '/content.xml')?.documentElement ?? null : null); if (m) { const r = mathIn(m, n); if (r) return r } }
    const color = (c: string | undefined) => (/^#[0-9a-f]{6}$/i.test(c ?? '') ? `<a:srgbClr val="${c!.slice(1).toUpperCase()}"/>` : '')
    const box = kid(e, 'text-box'), frame = e.nodeName === 'draw:frame', line = /^draw:(line|connector|measure)$/.test(e.nodeName)
    if (line) { const q = ['x1', 'y1', 'x2', 'y2'].map((k) => emu(get(e, 'svg:' + k))); x = Math.min(q[0], q[2]); y = Math.min(q[1], q[3]); cx = Math.abs(q[2] - q[0]); cy = Math.abs(q[3] - q[1]); turn = 0 }
    const pics = kids(e).filter((k) => k.nodeName === 'draw:image'), pic = pics.find((k) => image(k, newPlace(at.scope))) ?? null, pid = pic ? image(pic, at) : null
    const f = g['draw:fill'], filled = frame && !box ? '' : f === 'none' ? '<a:noFill/>' : f === 'gradient' && odf.extra.get(g['draw:fill-gradient-name'] ?? '') ? gradient(odf.extra.get(g['draw:fill-gradient-name'])!, color) : f === 'solid' || (!frame && !f && !line) ? `<a:solidFill>${color(g['draw:fill-color']) || '<a:srgbClr val="729FCF"/>'}</a:solidFill>` : six(g['fo:background-color']) ? `<a:solidFill>${color(g['fo:background-color'])}</a:solidFill>` : '<a:noFill/>'
    const bm = /^([\d.]+\w+)\s+(\w+)\s+(#\w+)/.exec(g['fo:border'] ?? g['fo:border-top'] ?? ''), sk = g['draw:stroke'], ln = frame ? (bm && bm[2] !== 'none' ? `<a:ln w="${emu(bm[1])}"><a:solidFill>${color(bm[3])}</a:solidFill></a:ln>` : '<a:ln><a:noFill/></a:ln>') : sk === 'none' ? '<a:ln><a:noFill/></a:ln>' : `<a:ln w="${Math.max(3175, emu(g['svg:stroke-width']))}"><a:solidFill>${color(g['svg:stroke-color']) || '<a:srgbClr val="3465A4"/>'}</a:solidFill>${sk === 'dash' ? '<a:prstDash val="dash"/>' : ''}${g['draw:marker-start'] ? '<a:headEnd type="triangle"/>' : ''}${g['draw:marker-end'] ? '<a:tailEnd type="triangle"/>' : ''}</a:ln>`
    cx = Math.max(line ? 0 : 1, Math.round(cx)); cy = Math.max(line ? 0 : 1, Math.round(cy))
    const geo = kid(e, 'enhanced-geometry'), type = get(geo, 'draw:type'), path = geo ? null : get(e, 'svg:d') ? { d: get(e, 'svg:d'), box: get(e, 'svg:viewBox') } : get(e, 'draw:points') ? { d: 'M' + get(e, 'draw:points').trim().replace(/\s+/g, 'L') + (e.nodeName === 'draw:polygon' ? 'Z' : ''), box: get(e, 'svg:viewBox') } : null
    const made = geo ? (/^(rectangle|ellipse|round-rectangle|mso-spt202)$/.test(type) ? '' : customs(outlines(geo, emu(get(e, 'svg:width')) / 360, emu(get(e, 'svg:height')) / 360))) : path ? custom(path.d, path.box) : '', flip = line ? (Number(emu(get(e, 'svg:x1')) > emu(get(e, 'svg:x2'))) ^ Number(emu(get(e, 'svg:y1')) > emu(get(e, 'svg:y2'))) ? ' flipH="1"' : '') : ''
    const geom = made || `<a:prstGeom prst="${line ? 'line' : /ellipse|circle/.test(e.nodeName + type) ? 'ellipse' : /round/.test(type) || pts(get(e, 'draw:corner-radius')) ? 'roundRect' : 'rect'}"><a:avLst/></a:prstGeom>`
    const spPr = `<a:xfrm${turn ? ` rot="${((turn % 21600000) + 21600000) % 21600000}"` : ''}${flip}><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>${geom}`
    let graphic: string
    if (frame && pid) graphic = `<a:graphicData uri="${NS.pic}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${esc(get(e, 'draw:name') || 'Picture ' + id)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${pid}"/>${crop(g['fo:clip'], cx, cy)}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr>${spPr}${bm && bm[2] !== 'none' ? ln : ''}</pic:spPr></pic:pic></a:graphicData>`
    else {
      const was = at.list; at.list = null
      const inside = box ? blocks(box, at) : frame ? `<w:p><w:r>${said(formula ? (odf.zip.has(folder + '/content.xml') && /office:chart/.test(odf.zip.text(folder + '/content.xml')) ? 'Chart' : 'Object') : get(e, 'draw:name') || 'Object')}</w:r></w:p>` : kids(e).some((k) => /^text:/.test(k.nodeName)) ? blocks(e, at) : ''
      at.list = was
      const pad = (k: string, usual: string) => Math.max(0, emu(g['fo:padding-' + k] ?? g['fo:padding'] ?? (frame ? '0cm' : usual))), v = { middle: 'ctr', bottom: 'b' }[g['draw:textarea-vertical-align'] ?? ''] ?? (frame ? 't' : g['draw:textarea-vertical-align'] ? 't' : 'ctr')
      graphic = `<a:graphicData uri="${WPS}"><wps:wsp><wps:cNvSpPr${box ? ' txBox="1"' : ''}/><wps:spPr>${spPr}${filled}${ln}</wps:spPr>${inside ? `<wps:txbx><w:txbxContent>${inside}</w:txbxContent></wps:txbx>` : ''}<wps:bodyPr lIns="${pad('left', '0.25cm')}" tIns="${pad('top', '0.125cm')}" rIns="${pad('right', '0.25cm')}" bIns="${pad('bottom', '0.125cm')}" anchor="${v}"/></wps:wsp></a:graphicData>`
    }
    const say = `<wp:docPr id="${id}" name="${esc(get(e, 'draw:name') || 'Object ' + id)}"${alt ? ` descr="${esc(alt)}"` : ''} w:odf="${n}"/>`, body = `<a:graphic>${graphic}</a:graphic>`
    if (anchor === 'as-char') return `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>${say}${body}</wp:inline></w:drawing>`
    const wrap = g['style:wrap'] ?? 'none', through = wrap === 'run-through', behind = through && g['style:run-through'] === 'background', hp = g['style:horizontal-pos'] ?? 'from-left', hr = g['style:horizontal-rel'] ?? 'paragraph', vp = g['style:vertical-pos'] ?? 'from-top', vr = g['style:vertical-rel'] ?? 'paragraph', gap = (k: string) => Math.max(0, emu(g['fo:margin-' + k] ?? g['fo:margin'] ?? '0cm'))
    const hw = /^page-(start|end)|^page$/.test(hr) ? 'page' : /^page-content$/.test(hr) ? 'margin' : /char/.test(hr) ? 'character' : 'column', vw = vr === 'page' ? 'page' : vr === 'page-content' ? 'margin' : vr === 'line' ? 'line' : 'paragraph', H = { center: 'center', right: 'right', left: 'left', outside: 'outside', inside: 'inside' }[hp], V = { top: 'top', middle: 'center', bottom: 'bottom' }[vp]
    return `<w:drawing><wp:anchor distT="${gap('top')}" distB="${gap('bottom')}" distL="${gap('left')}" distR="${gap('right')}" simplePos="0" relativeHeight="${Number(get(e, 'draw:z-index') || 0) + 1}" behindDoc="${behind ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="${hw}">${H ? `<wp:align>${H}</wp:align>` : `<wp:posOffset>${Math.round(x)}</wp:posOffset>`}</wp:positionH><wp:positionV relativeFrom="${vw}">${V ? `<wp:align>${V}</wp:align>` : `<wp:posOffset>${Math.round(y)}</wp:posOffset>`}</wp:positionV><wp:extent cx="${cx}" cy="${cy}"/>${through || (!frame && !g['style:wrap']) ? '<wp:wrapNone/>' : wrap === 'none' ? '<wp:wrapTopAndBottom/>' : `<wp:wrapSquare wrapText="${{ left: 'left', right: 'right' }[wrap] ?? 'bothSides'}"/>`}${say}<wp:cNvGraphicFramePr/>${body}</wp:anchor></w:drawing>`
  }

  // ---- paragraphs, lists, tables

  let cur: { master: string; cols: Element | null; start: string; type: string } = { master: '', cols: null, start: '', type: 'nextPage' }
  let begun = false
  function paragraph(e: Element, out: (Para | string)[], at: Place, bare: boolean, lead: string) {
    const name = get(e, 'text:style-name'), own = odf.own('paragraph', name, at.scope, 'para'), under = odf.under('paragraph', name, at.scope) || unknown(odf.chain('paragraph', name, at.scope).at(-1)?.up || name), n = note(e, at.scope), autos = odf.chain('paragraph', name, at.scope).filter((s) => s.auto), tabs = autos.map((s) => tabsOf(odf.part(s, 'para'))).find(Boolean) ?? null, full = odf.full('paragraph', name, at.scope, 'para')
    const master = at === main ? odf.chain('paragraph', name, at.scope).map((s) => s.el.getAttribute('style:master-page-name')).find((m) => m !== null) : null
    if (at === main) { if (!begun) { cur.master = master || ''; cur.start = own['style:page-number'] ?? ''; begun = true } else if (master) { close(out); cur = { master, cols: null, start: own['style:page-number'] ?? '', type: 'nextPage' } } }
    const make = (): Para => {
      const p = layoutIn(own, tabs, tabs ? tabsUnder(under, at.scope) : [], fromIndent ? tw(full['fo:margin-left']) ?? 0 : 0), id = under ? idOf('paragraph', under) : ''
      if (id && id !== 'Normal') p.pStyle = w('pStyle', { val: id })
      if (at.list) {
        const lv = at.list.level, st = odf.list(at.list.style, at.scope), l = LEVEL(st, lv + 1), la = kid(kid(l ?? null, 'list-level-properties'), 'list-level-label-alignment')
        if (bare) { if (!own['fo:margin-left'] && !p.ind) p.ind = w('ind', { left: la ? tw(get(la, 'fo:margin-left')) ?? 0 : (tw(get(kid(l ?? null, 'list-level-properties'), 'text:space-before')) ?? 0) + (tw(get(kid(l ?? null, 'list-level-properties'), 'text:min-label-width')) ?? 0), firstLine: 0 }) }
        else if (at.list.num) p.numPr = w('numPr', {}, w('ilvl', { val: Math.min(8, lv) }) + w('numId', { val: at.list.num }))
        lists.set(n, { list: at.list.style, level: lv, bare })
      } else if (e.nodeName === 'text:h') { const lvl = Number(get(e, 'text:outline-level') || 1), st = Number(get(odf.style('paragraph', under, at.scope)?.el, 'style:default-outline-level')) || 0; if (st !== lvl) p.outlineLvl = w('outlineLvl', { val: Math.min(9, lvl) - 1 }); if (outlineNum && get(e, 'text:is-list-header') === 'true') p.numPr = w('numPr', {}, w('numId', { val: 0 })) }
      return { p, mark: lettersIn(text, odf, size), runs: '', n, sect: '' }
    }
    const text = odf.own('paragraph', name, at.scope, 'text'), size = odf.size('paragraph', under, at.scope), f: Flow = { out: [make()], make, at, tail: true }
    f.out[0].runs = lead
    if (own['fo:break-before'] === 'column') f.out[0].runs += '<w:r><w:br w:type="column"/></w:r>'
    words(e, f, { own: text, style: '', size })
    if (own['fo:break-after'] === 'page') f.out.at(-1)!.runs += '<w:r><w:br w:type="page"/></w:r>'
    if (inserting && regions.has(inserting)) f.out.at(-1)!.mark.ins = traced('ins', regions.get(inserting)!)
    out.push(...f.out)
  }
  function list(e: Element, out: (Para | string)[], at: Place, lead: () => string) {
    const was = at.list, level = was ? was.level + 1 : 0, style = get(e, 'text:style-name') || was?.style || '', st = odf.list(style, at.scope), id = get(e, 'xml:id')
    let num = was && was.style === style ? was.num : ''
    if (!num) { const on = get(e, 'text:continue-list'); num = (on && byId.get(on)) || (get(e, 'text:continue-numbering') === 'true' && lastOf.get(style)) || instance(style, st, at.scope, id || 'l' + instances.length) }
    lastOf.set(style, num); if (id) byId.set(id, num)
    for (const i of kids(e)) {
      if (!/^text:list-(item|header)$/.test(i.nodeName)) continue
      const v = get(i, 'text:start-value'); if (v) { num = instance(style, st, at.scope, '', { level, at: Number(v) }); lastOf.set(style, num) }
      at.list = { style, level, num }
      let first = i.nodeName === 'text:list-item'
      for (const k of kids(i)) if (k.nodeName === 'text:list') { list(k, out, at, lead); at.list = { style, level, num } } else { one(k, out, at, !first, lead); if (/^text:(p|h)$/.test(k.nodeName)) first = false }
    }
    at.list = was
  }
  /** How wide the words of a page may run. */
  const room = () => { const p = props(kid(odf.layouts.get(get(odf.masters.get(cur.master || 'Standard') ?? [...odf.masters.values()][0], 'style:page-layout-name')) ?? null, 'page-layout-properties')), m = (k: string) => tw(p['fo:margin-' + k] ?? p['fo:margin']) ?? 1134; return Math.max(1000, (tw(p['fo:page-width']) ?? 11906) - m('left') - m('right')) }
  function table(t: Element, at: Place): string {
    const sn = get(t, 'table:style-name'), tp = odf.full('table', sn, at.scope, 'table'), cols: { w: number; cell: string }[] = [], n = note(t, at.scope), was = at.list; at.list = null
    const colsIn = (x: Element) => { for (const c of kids(x)) if (/columns$|column-group$/.test(c.localName)) colsIn(c); else if (c.nodeName === 'table:table-column') { const p = odf.full('table-column', get(c, 'table:style-name'), at.scope, 'col'); for (let i = 0; i < Math.min(200, Number(get(c, 'table:number-columns-repeated') || 1)); i++) cols.push({ w: tw(p['style:column-width']) ?? 0, cell: get(c, 'table:default-cell-style-name') }) } }
    colsIn(t)
    const wide = tw(tp['style:width']) ?? (tp['style:rel-width'] || !tp['table:align'] || tp['table:align'] === 'margins' || cols.every((c) => !c.w) ? Math.round((room() * (parseFloat(tp['style:rel-width'] ?? '') || 100)) / 100) : null) ?? cols.reduce((a, c) => a + c.w, 0), missing = cols.filter((c) => !c.w).length, left = Math.max(0, (wide || 9000) - cols.reduce((a, c) => a + c.w, 0)); for (const c of cols) c.w ||= Math.round(left / missing) || 1000
    let out = ''; const open = new Map<number, { rows: number; span: number; look: string; at: Element }>()
    const rows = (x: Element, head: boolean) => { for (const r of kids(x)) {
      if (/rows$|row-group$/.test(r.localName)) { rows(r, head || r.localName === 'table-header-rows'); continue }
      if (r.nodeName !== 'table:table-row') continue
      const rp = odf.full('table-row', get(r, 'table:style-name'), at.scope, 'row'), many = Math.min(500, Number(get(r, 'table:number-rows-repeated') || 1)), rn = note(r, at.scope)
      for (let q = 0; q < many; q++) {
        let c = 0, cells = ''
        for (const d of kids(r)) {
          if (!/table-cell$/.test(d.nodeName)) continue
          const rep = Math.min(200, Number(get(d, 'table:number-columns-repeated') || 1))
          if (d.nodeName === 'table:covered-table-cell') { for (let i = 0; i < rep; i++) { const o = open.get(c); if (o && o.rows > 0 && o.at !== r) { cells += `<w:tc>${w('tcPr', { odf: note(d, at.scope) }, w('tcW', { w: cols.slice(c, c + o.span).reduce((a, x) => a + x.w, 0), type: 'dxa' }) + (o.span > 1 ? w('gridSpan', { val: o.span }) : '') + w('vMerge') + o.look)}<w:p/></w:tc>`; o.rows-- } c++ } continue }
          for (let i = 0; i < rep; i++) {
            const span = Math.max(1, Math.min(cols.length - c || 1, Number(get(d, 'table:number-columns-spanned') || 1))), down = Number(get(d, 'table:number-rows-spanned') || 1), cp = odf.full('table-cell', get(d, 'table:style-name') || get(r, 'table:default-cell-style-name') || cols[c]?.cell || '', at.scope, 'cell'), side = (['top', 'left', 'bottom', 'right'] as const).map((s) => lineIn(s, cp['fo:border-' + s] ?? cp['fo:border'] ?? 'none')).join('')
            if (down > 1) open.set(c, { rows: down - 1, span, at: r, look: w('tcBorders', {}, side) + (six(cp['fo:background-color']) ? w('shd', { val: 'clear', color: 'auto', fill: six(cp['fo:background-color'])! }) : '') }); else open.delete(c)
            const mar = (['top', 'left', 'bottom', 'right'] as const).map((s) => w(s, { w: tw(cp['fo:padding-' + s] ?? cp['fo:padding']) ?? 0, type: 'dxa' })).join(''), va = { middle: 'center', bottom: 'bottom' }[cp['style:vertical-align'] ?? ''], fill = six(cp['fo:background-color'])
            const keepLists = at.list; at.list = null; const inside = blocks(d, at); at.list = keepLists
            cells += `<w:tc>${w('tcPr', { odf: note(d, at.scope) }, w('tcW', { w: cols.slice(c, c + span).reduce((a, x) => a + x.w, 0), type: 'dxa' }) + (span > 1 ? w('gridSpan', { val: span }) : '') + (down > 1 ? w('vMerge', { val: 'restart' }) : '') + w('tcBorders', {}, side) + (fill ? w('shd', { val: 'clear', color: 'auto', fill }) : '') + w('tcMar', {}, mar) + (/^tb/.test(cp['style:writing-mode'] ?? '') ? w('textDirection', { val: 'tbRl' }) : '') + (va ? w('vAlign', { val: va }) : ''))}${/<\/w:p>$|<w:p\/>$|<w:p [^>]*\/>$/.test(inside) ? inside : inside + '<w:p/>'}</w:tc>`
            c++
          }
        }
        const h = tw(rp['style:row-height']), m = tw(rp['style:min-row-height'])
        out += `<w:tr w:odf="${rn}">${rp['fo:keep-together'] === 'always' || h || m || head ? w('trPr', {}, (rp['fo:keep-together'] === 'always' ? w('cantSplit') : '') + (h ?? m ? w('trHeight', { val: h ?? m, hRule: h ? 'exact' : 'atLeast' }) : '') + (head ? w('tblHeader') : '')) : ''}${cells}</w:tr>`
      }
    } }
    rows(t, false); at.list = was
    const al = tp['table:align'], ind = tw(tp['fo:margin-left'] ?? tp['fo:margin'])
    return `<w:tbl>${w('tblPr', { odf: n }, w('tblW', { w: wide || cols.reduce((a, c) => a + c.w, 0), type: 'dxa' }) + (al === 'center' ? w('jc', { val: 'center' }) : al === 'right' ? w('jc', { val: 'right' }) : '') + (ind && al !== 'center' && al !== 'right' ? w('tblInd', { w: ind, type: 'dxa' }) : '') + w('tblLayout', { type: 'fixed' }) + w('tblCellMar', {}, w('left', { w: 0, type: 'dxa' }) + w('right', { w: 0, type: 'dxa' })))}${w('tblGrid', {}, cols.map((c) => w('gridCol', { w: c.w })).join(''))}${out}</w:tbl>`
  }
  function one(e: Element, out: (Para | string)[], at: Place, bare: boolean, lead: () => string) {
    const n = e.nodeName
    if (n === 'text:p' || n === 'text:h') paragraph(e, out, at, bare, lead())
    else if (n === 'text:list') list(e, out, at, lead)
    else if (n === 'text:numbered-paragraph') { const was = at.list, st = get(e, 'text:style-name'), lv = Number(get(e, 'text:level') || 1) - 1, key = st + '/' + get(e, 'text:list-id'); let num = lastOf.get(key); if (!num) lastOf.set(key, num = instance(st, odf.list(st, at.scope), at.scope, '')); at.list = { style: st, level: lv, num }; for (const k of kids(e)) one(k, out, at, false, lead); at.list = was }
    else if (n === 'table:table') out.push(table(e, at))
    else if (/^text:(section|table-of-content|illustration-index|table-index|object-index|user-index|alphabetical-index|bibliography|index-title)$/.test(n)) {
      const id = note(e, at.scope), body = n === 'text:section' || n === 'text:index-title' ? e : kid(e, 'index-body') ?? e, sec = odf.style('section', get(e, 'text:style-name'), at.scope), c = kid(odf.part(sec, 'section'), 'columns'), many = Number(get(c, 'fo:column-count') || 1) > 1, hidden = get(e, 'text:display') === 'none'
      if (hidden) { out.push(`<w:sdt><w:sdtPr w:odf="${id}"/><w:sdtContent/></w:sdt>`); return }
      const was = cur, w0 = at.wrap; at.wrap = id
      if (many && at === main) { if (begun && out.length) close(out); begun = true; cur = { ...was, cols: c, type: 'continuous', start: '' } }
      const mine: (Para | string)[] = []; for (const k of kids(body)) one(k, mine, at, false, lead)
      if (many && at === main) { close(mine); cur = { ...cur, cols: null, type: 'continuous', start: '' } }
      at.wrap = w0
      out.push(`<w:sdt><w:sdtPr w:odf="${id}"><w:id w:val="${70000 + id}"/></w:sdtPr><w:sdtContent>${mine.map(print).join('') || '<w:p/>'}</w:sdtContent></w:sdt>`)
    } else if (n === 'text:change') { const g = regions.get(get(e, 'text:change-id')); if (g?.kind === 'del') { const id = note(e, at.scope), make = (): Para => ({ p: {}, mark: {}, runs: '', n: id, sect: '' }), f: Flow = { out: [make()], make, at, tail: true }; gone(g, f, { own: {}, style: '', size: 12 }); f.out.at(-1)!.mark.del = traced('del', g); out.push(...f.out) } }
    else if (n === 'text:change-start') { if (regions.get(get(e, 'text:change-id'))?.kind === 'ins') inserting = get(e, 'text:change-id') } else if (n === 'text:change-end') { if (inserting === get(e, 'text:change-id')) inserting = null }
    else if (/^draw:(frame|a|g|custom-shape|rect|ellipse|circle|line|polyline|polygon|path|regular-polygon|connector|caption|measure|control)$/.test(n)) pending.push(e)
    else if (n.startsWith('draw:')) return
    else if (n === 'text:soft-page-break' || /-decls$|^text:tracked-changes$|^office:forms$|^table:(table-column|table-row)/.test(n)) return
    else if (kids(e).some((k) => /^(text:(p|h|list|section)|table:table)$/.test(k.nodeName))) for (const k of kids(e)) one(k, out, at, bare, lead)
  }
  const pending: Element[] = []
  const print = (p: Para | string): string => { if (typeof p === 'string') return p; const m = (p.mark.ins ?? '') + (p.mark.del ?? '') + rprOf(p.mark); const pp = pprOf({ ...p.p, ...(m ? { rPr: w('rPr', {}, m) } : {}), sectPr: p.sect }); return `<w:p${p.n >= 0 ? ` w:odf="${p.n}"` : ' w:odf="-1"'}>${pp ? `<w:pPr>${pp}</w:pPr>` : ''}${p.runs}</w:p>` }
  function blocks(e: Element, at: Place, lead = ''): string { const out: (Para | string)[] = []; let first = lead; for (const k of kids(e)) one(k, out, at, false, () => { const l = first; first = ''; return l }); return out.map(print).join('') }

  // ---- pages

  const made = new Map<string, string>()
  let evens = false, heads = 0
  const edge = (master: string, el: string): string | null => {
    const m = odf.masters.get(master), e = kids(m).find((k) => k.nodeName === el); if (!e || get(e, 'style:display') === 'false') return null
    const key = master + '/' + el, old = made.get(key); if (old) return old
    const top = el.includes('header'), at = newPlace('styles'), file = `${top ? 'header' : 'footer'}${++heads}.xml`, n = note(e, 'styles'), was = inserting; inserting = null
    let inside = blocks(e, at); inserting = was
    // Older files say left, middle and right.
    if (!inside) { const r = ['region-left', 'region-center', 'region-right'].map((k) => kid(e, k)).filter(Boolean); inside = r.map((k) => blocks(k!, at)).join('') }
    put('word/' + file, `<w:${top ? 'hdr' : 'ftr'} ${SPACE} w:odf="${n}">${inside || '<w:p/>'}</w:${top ? 'hdr' : 'ftr'}>`); relsFile('word/' + file, at); types.push(`<Override PartName="/word/${file}" ContentType="${T}${top ? 'header' : 'footer'}+xml"/>`)
    edges.set('word/' + file, { master, kind: el, n }); const id = rel(main, top ? 'header' : 'footer', file); made.set(key, id); return id
  }
  const hadEdge = new Set<string>()
  const blank = (master: string, k: 'header' | 'footer'): string => {
    const el = 'style:' + k, key = master + '/' + el, old = made.get(key); if (old) return old
    const file = `${k}${++heads}.xml`; put('word/' + file, `<w:${k === 'header' ? 'hdr' : 'ftr'} ${SPACE}><w:p/></w:${k === 'header' ? 'hdr' : 'ftr'}>`); types.push(`<Override PartName="/word/${file}" ContentType="${T}${k}+xml"/>`)
    edges.set('word/' + file, { master, kind: el, n: -1 }); const id = rel(main, k, file); made.set(key, id); return id
  }
  const sectPr = (): string => {
    const name = odf.masters.has(cur.master) ? cur.master : odf.masters.has('Standard') ? 'Standard' : [...odf.masters.keys()][0] ?? '', m = odf.masters.get(name), next = get(m, 'style:next-style-name'), then = next && next !== name && odf.masters.has(next) ? next : name, first = then !== name, lay = odf.layouts.get(get(odf.masters.get(then), 'style:page-layout-name')), lp = kid(lay ?? null, 'page-layout-properties'), p = props(lp), mar = (k: string) => tw(p['fo:margin-' + k] ?? p['fo:margin']) ?? 1134
    const refs = (from: string, type: string, suffix: string) => (['header', 'footer'] as const).map((k) => { const id = edge(from, `style:${k}${suffix}`) ?? (suffix === '-first' ? edge(from, `loext:${k}-first`) : null) ?? (type === 'default' && hadEdge.has(k) ? blank(from, k) : null); if (id) hadEdge.add(k); return id ? `<w:${k}Reference w:type="${type}" r:id="${id}"/>` : '' }).join('')
    const d = refs(then, 'default', ''), ev = refs(then, 'even', '-left'), f1 = first ? refs(name, 'first', '') : refs(then, 'first', '-first'), any = (k: string) => kids(odf.masters.get(then)).some((e) => e.nodeName.startsWith('style:' + k) && get(e, 'style:display') !== 'false')
    if (ev) evens = true
    const room = (k: string) => { if (!any(k)) return 0; const h = kid(kid(lay ?? null, k + '-style'), 'header-footer-properties'); // The height said there holds the gap as well.
      if (get(h, 'svg:height')) return tw(get(h, 'svg:height')) ?? 0
      const least = tw(get(h, 'fo:min-height')) ?? 0, gap = tw(get(h, k === 'header' ? 'fo:margin-bottom' : 'fo:margin-top')) ?? 0, lines = kids(kids(odf.masters.get(then)).find((e) => e.nodeName === 'style:' + k) ?? null).length || 1
      return get(h, 'style:dynamic-spacing') === 'true' ? Math.max(least, lines * 280) : Math.max(least, gap + lines * 280) }
    const pw = tw(p['fo:page-width']) ?? 11906, ph = tw(p['fo:page-height']) ?? 16838, cols = cur.cols ?? kid(lp, 'columns'), n = Number(get(cols, 'fo:column-count') || 1), gap = tw(get(cols, 'fo:column-gap')) ?? 0, each = kids(cols).filter((c) => c.nodeName === 'style:column'), all = each.reduce((a, c) => a + parseFloat(get(c, 'style:rel-width')), 0), room0 = pw - mar('left') - mar('right')
    const colsXml = n > 1 ? w('cols', { num: n, space: gap || (each.length ? (tw(get(each[0], 'fo:end-indent')) ?? 0) * 2 : 0), ...(kid(cols, 'column-sep') ? { sep: 1 } : {}), ...(each.length === n && new Set(each.map((c) => get(c, 'style:rel-width'))).size > 1 ? { equalWidth: 0 } : {}) }, each.length === n && new Set(each.map((c) => get(c, 'style:rel-width'))).size > 1 ? each.map((c) => { const e = tw(get(c, 'fo:end-indent')) ?? 0, s = tw(get(c, 'fo:start-indent')) ?? 0; return w('col', { w: Math.round((parseFloat(get(c, 'style:rel-width')) / all) * room0) - e - s, space: e * 2 }) }).join('') : '') : ''
    const id = note(lay ?? odf.body, 'styles'); sects.set(id, { master: then, first: first ? name : undefined, wrap: cur.cols ? main.wrap : null })
    const numbered = Number(cur.start), fmt = FMT[p['style:num-format'] ?? '1']
    return `<w:sectPr w:odf="${id}">${f1}${d}${ev}${w('type', { val: cur.type })}${w('pgSz', { w: pw, h: ph, ...(pw > ph ? { orient: 'landscape' } : {}) })}${w('pgMar', { top: mar('top') + room('header'), right: mar('right'), bottom: mar('bottom') + room('footer'), left: mar('left'), header: any('header') ? mar('top') : 720, footer: any('footer') ? mar('bottom') : 720, gutter: 0 })}${numbered > 0 || (fmt && fmt !== 'decimal') ? w('pgNumType', { fmt: fmt ?? null, start: numbered > 0 ? numbered : null }) : ''}${colsXml}${f1 || (first && !f1) ? w('titlePg') : ''}</w:sectPr>`
  }
  function close(out: (Para | string)[]) { let p = out.at(-1); if (typeof p === 'string' || !p || p.sect) { p = { p: {}, mark: {}, runs: '', n: -1, sect: '' }; out.push(p) } p.sect = sectPr() }

  // ---- and together

  const out: (Para | string)[] = []
  for (const e of kids(odf.body)) one(e, out, main, false, () => '')
  for (const e of pending) { const p = out.find((x): x is Para => typeof x !== 'string'); const d = drawn(e, main); if (p && d) { p.runs = `<w:r>${d}</w:r>` + p.runs; for (const m of d.matchAll(/w:odf="(\d+)"/g)) loose.add(Number(m[1])) } }
  const last = sectPr()
  put('word/document.xml', `<w:document ${SPACE}><w:body>${out.map(print).join('') || '<w:p/>'}${last}</w:body></w:document>`)
  put('word/styles.xml', `<w:styles xmlns:w="${NS.w}">${styleXml.join('')}${[...extraStyles.values()].join('')}</w:styles>`); rel(main, 'styles', 'styles.xml'); types.push(`<Override PartName="/word/styles.xml" ContentType="${T}styles+xml"/>`)
  if (instances.length) { put('word/numbering.xml', `<w:numbering xmlns:w="${NS.w}">${numbering.join('')}${instances.join('')}</w:numbering>`); rel(main, 'numbering', 'numbering.xml'); types.push(`<Override PartName="/word/numbering.xml" ContentType="${T}numbering+xml"/>`) }
  const tracking = get(kid(odf.body, 'tracked-changes'), 'text:track-changes'), on = !!kid(odf.body, 'tracked-changes') && tracking !== 'false', stop = tw(props(odf.part(odf.basis('paragraph'), 'para'))['style:tab-stop-distance']) ?? 709
  put('word/settings.xml', `<w:settings xmlns:w="${NS.w}">${on ? '<w:trackRevisions/>' : ''}${w('defaultTabStop', { val: stop })}${evens ? '<w:evenAndOddHeaders/>' : ''}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`); rel(main, 'settings', 'settings.xml'); types.push(`<Override PartName="/word/settings.xml" ContentType="${T}settings+xml"/>`)
  for (const k of ['footnote', 'endnote'] as const) if (notes[k].length) { const p = `word/${k}s.xml`; put(p, `<w:${k}s ${SPACE}><w:${k} w:type="separator" w:id="0"><w:p><w:r><w:separator/></w:r></w:p></w:${k}><w:${k} w:type="continuationSeparator" w:id="1"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:${k}>${notes[k].join('')}</w:${k}s>`); relsFile(p, noteRels[k]); rel(main, k + 's', k + 's.xml'); types.push(`<Override PartName="/${p}" ContentType="${T}${k}s+xml"/>`) }
  if (comments.length) {
    const key = (n: number) => (0x20000000 + n).toString(16).toUpperCase()
    put('word/comments.xml', `<w:comments ${SPACE}>${comments.map((c) => w('comment', { id: c.id, author: c.who, date: c.when.length > 1 ? c.when : null, initials: c.short, odf: c.n }, (c.paras.length ? c.paras : ['']).map((t, i, a) => `<w:p${i === a.length - 1 ? ` w14:paraId="${key(c.id)}"` : ''}>${t ? `<w:r>${said(t)}</w:r>` : ''}</w:p>`).join(''))).join('')}</w:comments>`); rel(main, 'comments', 'comments.xml'); types.push(`<Override PartName="/word/comments.xml" ContentType="${T}comments+xml"/>`)
    if (comments.some((c) => c.parent || c.done)) { const W15 = 'http://schemas.microsoft.com/office/word/2012/wordml', up = (c: (typeof comments)[0]) => { const p = comments.find((x) => x.name === c.parent); return p ? ` w15:paraIdParent="${key(p.id)}"` : '' }; put('word/commentsExtended.xml', `<w15:commentsEx xmlns:w15="${W15}">${comments.map((c) => `<w15:commentEx w15:paraId="${key(c.id)}"${up(c)} w15:done="${c.done ? 1 : 0}"/>`).join('')}</w15:commentsEx>`); main.rels.push(`<Relationship Id="rId${main.rels.length + 1}" Type="http://schemas.microsoft.com/office/2011/relationships/commentsExtended" Target="commentsExtended.xml"/>`); types.push(`<Override PartName="/word/commentsExtended.xml" ContentType="${T}commentsExtended+xml"/>`) }
  }
  relsFile('word/document.xml', main)
  put('_rels/.rels', `<Relationships xmlns="${NS.rel}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`)
  put('[Content_Types].xml', `<Types xmlns="${NS.ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...exts].map((x) => `<Default Extension="${x}" ContentType="${mime('x.' + x)}"/>`).join('')}<Override PartName="/word/document.xml" ContentType="${T}document.main+xml"/>${types.join('')}</Types>`)
  return { odf, docx: zipSync(files, { level: 1 }) as Bytes, src, scope: scopes, lists, nums, styles, edges, sects, loose }
}
const six = (s: string | undefined) => { const m = /^#([0-9a-f]{6})$/i.exec(s ?? ''); return m ? m[1].toUpperCase() : null }
const pick = (b: Bits, by: string[]): Bits => Object.fromEntries(Object.entries(b).filter(([k]) => by.includes(k)))
/** A cut picture: how much of each side is missing, where the frame shows what is left. */
function crop(s: string | undefined, cx: number, cy: number): string {
  const m = /rect\(([^)]*)\)/.exec(s ?? ''); if (!m) return ''
  const [t, r, b, l] = m[1].split(/[\s,]+/).map((x) => Math.max(0, emu(x))); if (!(t + r + b + l)) return ''
  const W = cx + l + r, H = cy + t + b, p = (x: number, y: number) => Math.round((x / y) * 100000)
  return `<a:srcRect l="${p(l, W)}" t="${p(t, H)}" r="${p(r, W)}" b="${p(b, H)}"/>`
}
function gradient(e: Element, color: (c: string | undefined) => string): string {
  const a = color(get(e, 'draw:start-color')), b = color(get(e, 'draw:end-color')), turn = parseFloat(get(e, 'draw:angle') || '0'), deg = get(e, 'draw:angle').endsWith('deg') ? turn : turn / 10
  return `<a:gradFill><a:gsLst><a:gs pos="0">${a}</a:gs><a:gs pos="100000">${b}</a:gs></a:gsLst>${/radial|ellipsoid/.test(get(e, 'draw:style')) ? '<a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>' : `<a:lin ang="${Math.round((((90 - deg) % 360) + 360) % 360) * 60000}" scaled="0"/>`}</a:gradFill>`
}
/** An outline in the words of SVG as one in Word's. */
export function custom(d: string, box: string): string { return customs([{ d, box, fill: true, line: true }]) }
export function customs(all: { d: string; box: string; fill: boolean; line: boolean }[]): string { const l = all.map((p) => curve(p.d, p.box).replace('<a:path ', `<a:path${p.fill ? '' : ' fill="none"'}${p.line ? '' : ' stroke="0"'} `)).filter(Boolean); return l.length ? `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>${l.join('')}</a:pathLst></a:custGeom>` : '' }
function curve(d: string, box: string): string {
  const [l, t, W, H] = (box || '0 0 1000 1000').split(/[\s,]+/).map(Number), q = Math.max(1, 100000 / Math.max(W, H, 1)), P = (x: number, y: number) => `<a:pt x="${Math.round((x - l) * q)}" y="${Math.round((y - t) * q)}"/>`
  const s: string[] = [], tok = d.match(/[a-z]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []
  let i = 0, c = '', x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0; const n = () => Number(tok[i++])
  while (i < tok.length) {
    if (/^[a-z]$/i.test(tok[i])) c = tok[i++]
    const r = c === c.toLowerCase(), C = c.toUpperCase(), X = () => n() + (r ? x : 0), Y = () => n() + (r ? y : 0)
    if (C === 'Z') { s.push('<a:close/>'); x = sx; y = sy; c = ''; continue }
    if (i >= tok.length || !C) break
    if (C === 'M') { const a = X(), b = Y(); x = sx = a; y = sy = b; s.push(`<a:moveTo>${P(x, y)}</a:moveTo>`); c = r ? 'l' : 'L' }
    else if (C === 'L' || C === 'H' || C === 'V') { const a = C === 'V' ? x : X(), b = C === 'H' ? y : Y(); x = a; y = b; s.push(`<a:lnTo>${P(x, y)}</a:lnTo>`) }
    else if (C === 'C' || C === 'S') { const a = C === 'C' ? [X(), Y()] : [2 * x - px, 2 * y - py], b = [X(), Y()], e = [X(), Y()]; s.push(`<a:cubicBezTo>${P(a[0], a[1])}${P(b[0], b[1])}${P(e[0], e[1])}</a:cubicBezTo>`); px = b[0]; py = b[1]; x = e[0]; y = e[1]; continue }
    else if (C === 'Q') { const a = [X(), Y()], e = [X(), Y()]; s.push(`<a:quadBezTo>${P(a[0], a[1])}${P(e[0], e[1])}</a:quadBezTo>`); x = e[0]; y = e[1] }
    else if (C === 'A') {
      const rx = Math.abs(n()), ry = Math.abs(n()), turn = (n() * Math.PI) / 180, big = n(), sweep = n(), ex = X(), ey = Y()
      for (const b of arc(x, y, rx, ry, turn, !!big, !!sweep, ex, ey)) s.push(`<a:cubicBezTo>${P(b[0], b[1])}${P(b[2], b[3])}${P(b[4], b[5])}</a:cubicBezTo>`)
      x = ex; y = ey
    } else break
    px = x; py = y
  }
  return s.length ? `<a:path w="${Math.round(W * q)}" h="${Math.round(H * q)}">${s.join('')}</a:path>` : ''
}
/** A piece of an ellipse as curves. */
function arc(x1: number, y1: number, rx: number, ry: number, turn: number, big: boolean, sweep: boolean, x2: number, y2: number): number[][] {
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return x1 === x2 && y1 === y2 ? [] : [[x1, y1, x2, y2, x2, y2]]
  const C = Math.cos(turn), S = Math.sin(turn), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, u = C * dx + S * dy, v = -S * dx + C * dy, k = Math.max(1, Math.sqrt((u * u) / (rx * rx) + (v * v) / (ry * ry))); rx *= k; ry *= k
  const a = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * v * v - ry * ry * u * u) / (rx * rx * v * v + ry * ry * u * u))) * (big === sweep ? -1 : 1), cu = (a * rx * v) / ry, cv = (-a * ry * u) / rx, cx = C * cu - S * cv + (x1 + x2) / 2, cy = S * cu + C * cv + (y1 + y2) / 2, t0 = Math.atan2((v - cv) / ry, (u - cu) / rx); let dt = Math.atan2((-v - cv) / ry, (-u - cu) / rx) - t0
  if (sweep && dt < 0) dt += 2 * Math.PI; if (!sweep && dt > 0) dt -= 2 * Math.PI
  const n = Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9) || 1, h = dt / n, q = (4 / 3) * Math.tan(h / 4), at = (X: number, Y: number) => [cx + C * rx * X - S * ry * Y, cy + S * rx * X + C * ry * Y], out: number[][] = []
  for (let i = 0; i < n; i++) { const a0 = t0 + i * h, a1 = a0 + h; out.push([...at(Math.cos(a0) - q * Math.sin(a0), Math.sin(a0) + q * Math.cos(a0)), ...at(Math.cos(a1) + q * Math.sin(a1), Math.sin(a1) - q * Math.cos(a1)), ...at(Math.cos(a1), Math.sin(a1))]) }
  return out
}
