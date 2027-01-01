/**
 * A Rich Text letter as a Word file in memory, so the one word processor here edits both. Every piece of the Word file
 * carries a number, and with it the place in the file it was made from. What comes back unchanged is written as it was.
 */
import { strToU8, zipSync } from 'fflate'
import type { Bytes } from './kit'
import { shown } from './meta'
import { esc, w } from './odf'
import { mime, NS } from './ooxml'
import { edgeIs, edgeWord, edgeXml, groundIs, groundWord, groundXml, inkIs, inkWord, inkXml, over, paraIs, paraWord, paraXml, pOrder, type Edge, type Env, type Look, type Part } from './rtflook'
import { mathIn } from './rtfmath'
import { oldShapes, shapeIn } from './rtfshape'
import { decode, groups, has, latin, nameOf, numOf, pageOf, parse, plain, setOf, SIGNS, starred, type Group, type Tok, type Word } from './rtftok'

const R = NS.r, T = 'application/vnd.openxmlformats-officedocument.wordprocessingml.'
const SPACE = `xmlns:w="${NS.w}" xmlns:r="${R}" xmlns:wp="${NS.wp}" xmlns:a="${NS.a}" xmlns:pic="${NS.pic}" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"`
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

export interface Range { at: number; end: number }
/** What a header, a note or the letter itself was read from. */
export interface Region extends Range { root: Group }
export interface Level { part: Part; xml: string }
/** What is needed to write an edited letter back into the file it came from. */
export interface Origin {
  text: string
  root: Group
  docx: Bytes
  /** Places by number: paragraphs, rows, pictures and whatever else has one. */
  src: Range[]
  /** Rows that say themselves how they look. */
  rows: Map<number, boolean>
  /** Parts of the Word file by name, and notes by part and number. */
  parts: Map<string, Region>
  /** Where more can be said about each section. */
  sects: number[]
  /** Tables at the top of the file: fonts, colors, styles, lists. */
  tables: Map<string, Group>
  styles: Map<string, { star: boolean; n: number }>
  /** Lists by their number in the Word file. Those from before Word 97 are said in each paragraph. */
  nums: Map<string, { ls: number | null; pn: string }>
  fonts: Map<string, number>
  colors: string[]
  /** Comments by their number in the Word file, with what they are called here. */
  said: Map<string, string>
}

/** Groups that are part of the words. All others stay where they are when the words around them change. */
export const WORDS = new Set('field fldrslt pict shppict nonshppict shp shpgrp object do footnote annotation atnid atnauthor atnicn atntime atnref atndate atnparent atrfstart atrfend bkmkstart bkmkend listtext pntext pn nesttableprops nonesttables mmath moMath moMathPara upr ud tc tcn xe txe rxe ftnalt NeXTGraphic'.split(' '))
/** Groups that say nothing in the text itself. */
const QUIET = new Set('fonttbl colortbl stylesheet listtable listoverridetable listpicture revtbl rsidtbl info generator filetbl fldinst nonshppict listtext pntext nonesttables pntxta pntxtb ftnsep ftnsepc ftncn aftnsep aftnsepc aftncn bkmkcolf private template title subject author keywords comment operator objdata objclass objname result shprslt themedata colorschememapping latentstyles datastore'.split(' '))
export const HEADS: Record<string, [string, string]> = { header: ['header', 'default'], headerr: ['header', 'default'], headerl: ['header', 'even'], headerf: ['header', 'first'], footer: ['footer', 'default'], footerr: ['footer', 'default'], footerl: ['footer', 'even'], footerf: ['footer', 'first'] }
/** Words that are only said about a section or the whole file, so that what follows is the first paragraph. */
const ABOVE = /^(paper[wh]|marg[lrtb](sxn)?|gutter(sxn)?|landscape|facingp|viewkind|viewscale|viewzk|sect(d|unlocked|default|line.*|spec.*|rsid|expandnoparens)|sbk.*|pg[wh]sxn|pgn.*|lndscpsxn|cols?|colsx|colno|colw|colsr|linebetcol|headery|footery|titlepg|vertal.*|ltrsect|rtlsect|line(x|mod|start.*|restart|ppage|cont)|ftn.*|aftn.*|aenddoc|endnhere|deftab|rtf|ansi|mac|pc|pca|ansicpg|deff|deflang(fe)?|adeflang|adeff|stshf.*|uc|widowctrl|revisions|formshade|horzdoc|dghspace|dgvspace|dghorigin|dgvorigin|dghshow|dgvshow|jexpand|viewbksp|nolnhtadjtbl|hyph(auto|hotz|consec|caps)|enddoc|endnotes|fet|doc.*|view[wh]|cocoa.*|vieww|notabind|lyt.*|splytwnine|htmautsp|useltbaln|alntblind|noxlattoyen|expshrtn|noultrlspc|dntblnsbdb|nospaceforul|hwelev|ignoremixedcontent|saveinvalidxml|showplaceholdtext|show.*|validatexml|donot.*|relyonvml|track.*|wrppunct|asianbrkrule|newtblstyruls|nogrowautofit|use.*|feature.*|ilfomacatclnup|rempersonalinfo|noqfpromote|no.*compat|hich|loch|dbch|itap)$/
/** What Word keeps in a run of its own. */
const LONE = /<w:(fldChar|instrText|footnoteRef|endnoteRef|commentReference)/
const PNS: Record<string, string> = { pndec: 'decimal', pnucltr: 'upperLetter', pnlcltr: 'lowerLetter', pnucrm: 'upperRoman', pnlcrm: 'lowerRoman', pnord: 'ordinal', pncard: 'cardinalText', pnordt: 'ordinalText' }
export const NFC: Record<number, string> = { ...'decimal upperRoman lowerRoman upperLetter lowerLetter ordinal cardinalText ordinalText hex chicago ideographDigital japaneseCounting aiueo iroha decimalFullWidth decimalHalfWidth japaneseLegal japaneseDigitalTenThousand decimalEnclosedCircle decimalFullWidth2 aiueoFullWidth irohaFullWidth decimalZero bullet ganada chosung decimalEnclosedFullstop decimalEnclosedParen decimalEnclosedCircleChinese ideographEnclosedCircle ideographTraditional ideographZodiac ideographZodiacTraditional taiwaneseCounting ideographLegalTraditional taiwaneseCountingThousand taiwaneseDigital chineseCounting chineseLegalSimplified chineseCountingThousand decimal koreanDigital koreanCounting koreanLegal koreanDigital2 hebrew1 arabicAlpha hebrew2 arabicAbjad hindiVowels hindiConsonants hindiNumbers hindiCounting thaiLetters thaiNumbers thaiCounting vietnameseCounting numberInDash russianLower russianUpper'.split(' '), 255: 'none' }

/** The state of reading. A look that something uses is never changed any more, only copied. */
class State {
  c: Look; p: Look; uc = 1
  private held = false; private heldP = false
  constructor(c: Look, p: Look) { this.c = c; this.p = p }
  copy(): State { const s = new State(this.c, this.p); s.uc = this.uc; this.held = this.heldP = s.held = s.heldP = true; return s }
  hold(): Look { this.held = true; return this.c }
  get ink(): Look { if (this.held) { this.c = { ...this.c }; this.held = false } return this.c }
  get par(): Look { if (this.heldP) { this.p = { ...this.p }; this.heldP = false } return this.p }
  plain(c: Look) { this.c = c; this.held = true }
  pard() { this.p = {}; this.heldP = false }
}
interface Link { href: string; anchor: string; tip: string }
interface Item { look?: Look; inner?: string; xml?: string; link: Link | null }
interface Cell { right: number; h: '' | 'first' | 'more'; v: '' | 'first' | 'more'; look: Look; edges: Record<string, Edge>; pad: Record<string, number>; va: string; dir: string; tight: boolean }
interface Row { own: boolean; left: number; cells: Cell[]; edges: Record<string, Edge>; pad: Record<string, number>; gap: number | null; jc: string; high: number; head: boolean; whole: boolean; rtl: boolean; place: Record<string, string | number>; next: Cell }
const newCell = (): Cell => ({ right: 0, h: '', v: '', look: {}, edges: {}, pad: {}, va: '', dir: '', tight: false }), newRow = (own: boolean): Row => ({ own, left: 0, cells: [], edges: {}, pad: {}, gap: null, jc: '', high: 0, head: false, whole: false, rtl: false, place: {}, next: newCell() })
interface Depth { out: string[]; cells: string[][]; rows: { cells: string[][]; row: Row; n: number }[]; at: number; row: Row }
interface Flow { part: string; rels: string[]; root: Group; main: boolean; mark: number; begun: boolean; deep: Depth[]; items: Item[]; link: Link | null; auto: boolean; note: string; lastPn: { key: string; num: string } | null }
type Sect = Record<string, number | string | undefined>

export function rtfToDocx(b: Uint8Array): Origin {
  const text = latin(b), root = parse(text)
  if (!/^[\s\0]*(\u00ef\u00bb\u00bf)?\s*\{\s*\\rtf/.test(text.slice(0, 200))) throw new Error('This is not a Rich Text file, or it is damaged.')
  const src: Range[] = [], rows: Origin['rows'] = new Map(), parts: Origin['parts'] = new Map(), sects: number[] = [], tables: Origin['tables'] = new Map(), styles: Origin['styles'] = new Map(), nums: Origin['nums'] = new Map(), fontNo: Origin['fonts'] = new Map(), colors: string[] = []
  const files: Record<string, Uint8Array> = {}, types: string[] = [], exts = new Set<string>()
  const put = (p: string, s: string) => { files[p] = strToU8(HEAD + s) }
  const note = (at: number, end: number) => src.push({ at, end }) - 1
  const relsFile = (p: string, rels: string[]) => { if (rels.length) { const i = p.lastIndexOf('/'); put(`${p.slice(0, i)}/_rels/${p.slice(i + 1)}.rels`, `<Relationships xmlns="${NS.rel}">${rels.join('')}</Relationships>`) } }
  const rel = (rels: string[], type: string, target: string, outside = false) => { const id = `rId${rels.length + 1}`; rels.push(`<Relationship Id="${id}" Type="${R}/${type}" Target="${esc(target)}"${outside ? ' TargetMode="External"' : ''}/>`); return id }

  // ---- what stands before the words: fonts, colors, people

  let page = 'windows-1252', deff = 0, lang: number | null = null
  for (const e of root.l) if (e.k === 'w') { if (e.w === 'ansicpg') page = pageOf(e.n ?? 1252); else if (e.w === 'mac') page = 'macintosh'; else if (e.w === 'pc') page = pageOf(437); else if (e.w === 'pca') page = pageOf(850); else if (e.w === 'deff') deff = e.n ?? 0; else if (e.w === 'deflang') lang = e.n }
  const first = (g: Group) => { for (const e of g.l) if (e.k === 'g') { const n = nameOf(e); if (/^(fonttbl|colortbl|stylesheet|listtable|listoverridetable|revtbl)$/.test(n) && !tables.has(n)) tables.set(n, e); else if (!starred(e) && !HEADS[n] && g === root) first(e) } }
  first(root)
  const fonts = new Map<number, { name: string; page: string }>()
  {
    let n: number | null = null, set: number | null = null, cpg: number | null = null, name = ''
    const done = () => {
      const m = name.replace(/;[^]*$/, '').trim(); if (n === null || (!m && fonts.has(n))) return
      const tail = / (CE|Cyr|Greek|Tur|\(Hebrew\)|\(Arabic\)|Baltic|\(Vietnamese\))$/.exec(m)?.[1]; if (tail && set === null && cpg === null) set = { CE: 238, Cyr: 204, Greek: 161, Tur: 162, '(Hebrew)': 177, '(Arabic)': 178, Baltic: 186, '(Vietnamese)': 163 }[tail] ?? null
      const own = setOf(set) ?? (cpg !== null ? pageOf(cpg) : page), clean = decode(m, own === 'symbol' ? page : own).replace(/"/g, '')
      fonts.set(n, { name: (set ? clean.replace(/ (CE|Cyr|Greek|Tur|\(Hebrew\)|\(Arabic\)|Baltic|\(Vietnamese\))$/, '') : clean) || 'Times New Roman', page: own === 'symbol' || set !== null || cpg !== null ? own : page }); if (!fontNo.has(fonts.get(n)!.name)) fontNo.set(fonts.get(n)!.name, n); n = null; name = ''
    }
    const go = (g: Group) => { for (const e of g.l) if (e.k === 'g') { if (!starred(e)) go(e) } else if (e.k === 't') { const i = e.s.indexOf(';'); if (i >= 0) { name += e.s.slice(0, i); done() } else name += e.s } else if (e.k === 'w') { if (e.w === 'f') { done(); n = e.n ?? 0; set = cpg = null; name = '' } else if (e.w === 'fcharset') set = e.n; else if (e.w === 'cpg') cpg = e.n; else if (e.w === 'u') name += String.fromCharCode((e.n ?? 63) & 0xffff) } done() }
    const g = tables.get('fonttbl'); if (g) go(g)
  }
  {
    let c: (number | null)[] = [null, null, null]
    for (const e of tables.get('colortbl')?.l ?? []) if (e.k === 'w') { const i = ['red', 'green', 'blue'].indexOf(e.w); if (i >= 0) c[i] = Math.max(0, Math.min(255, e.n ?? 0)) } else if (e.k === 't') for (const x of e.s) if (x === ';') { colors.push(c.every((v) => v === null) ? '' : c.map((v) => (v ?? 0).toString(16).padStart(2, '0')).join('').toUpperCase()); c = [null, null, null] }
  }
  const people = groups(tables.get('revtbl')).map((g) => plain(g, page).replace(/;\s*$/, ''))
  const env: Env = { font: (n) => fonts.get(n), color: (n) => colors[n] || null }
  const usual = fonts.get(deff) ?? { name: 'Times New Roman', page }, PLAIN: Look = { f: usual.name, _page: usual.page, fs: 24 }; if (lang) inkWord(PLAIN, 'lang', lang, env)
  let edge: Edge | null = null

  // ---- lists

  const abstracts: string[] = [], instances: string[] = [], levelsOf = new Map<string, (Part | undefined)[]>()
  interface Lv { fmt: string; text: string; start: number; jc: number; follow: number; ink: string; ind: Part; tabs: string }
  const levelXml = (l: Lv, i: number) => w('lvl', { ilvl: i }, w('start', { val: l.start }) + w('numFmt', { val: l.fmt }) + (l.follow ? w('suff', { val: l.follow === 1 ? 'space' : 'nothing' }) : '') + w('lvlText', { val: l.text }) + w('lvlJc', { val: ['left', 'center', 'right'][l.jc] ?? 'left' }) + (Object.keys(l.ind).length || l.tabs ? w('pPr', {}, pOrder(paraXml(over({ tabs: l.tabs || undefined }, l.ind), {})) ) : '') + (l.ink ? w('rPr', {}, l.ink) : ''))
  const levelOf = (g: Group): Lv => {
    const c: Look = {}, p: Look = {}, own: Part = {}, v = (k: string, k2 = k) => numOf(g, k2) ?? numOf(g, k) ?? 0
    for (const e of g.l) if (e.k === 'w') { if (/^(li|lin|fi)$/.test(e.w)) { own[e.w === 'fi' ? 'fi' : 'li'] = e.n || null } else if (/^(jclist|tx|tq.*|tl.*)$/.test(e.w)) paraWord(p, e.w, e.n, env, () => {}); else if (!/^(level.*|s|ri|rin)$/.test(e.w)) inkWord(c, e.w, e.n, env) }
    const fmt = NFC[v('levelnfc', 'levelnfcn')] ?? 'decimal', tg = groups(g, 'leveltext')[0], raw = tg ? plain(tg, fmt === 'bullet' ? String(c._page ?? page) : page, 1) : '', size = raw.charCodeAt(0), body = raw.length > 1 ? raw.slice(1, size > 0 && size < 32 ? 1 + size : undefined).replace(size > 0 && size < 32 && raw.length > size + 1 ? /$/ : /;$/, '') : ''
    const t = [...body].map((x) => (x.charCodeAt(0) < 9 ? `%${x.charCodeAt(0) + 1}` : x === '%' ? '%' : x)).join(''), ink = { ...inkIs(c) }; delete ink.lang
    return { fmt, text: fmt === 'bullet' && body.length === 1 && body.charCodeAt(0) >= 0xf000 && !/symbol|dings/i.test(String(c.f ?? 'symbol')) ? body : t, start: numOf(g, 'levelstartat') ?? 1, jc: v('leveljc', 'leveljcn'), follow: v('levelfollow'), ink: inkXml(ink, {}), ind: own, tabs: String(paraIs(p).tabs ?? '') }
  }
  const addAbstract = (ls: Lv[]) => abstracts.push(w('abstractNum', { abstractNumId: abstracts.length }, w('multiLevelType', { val: ls.length > 1 ? 'multilevel' : 'singleLevel' }) + ls.slice(0, 9).map(levelXml).join(''))) - 1
  const lists = new Map<number, { at: number; ls: Lv[] }>()
  for (const g of groups(tables.get('listtable'), 'list')) { const ls = groups(g, 'listlevel').map(levelOf); lists.set(numOf(g, 'listid') ?? 0, { at: addAbstract(ls), ls }) }
  let topNum = 0
  for (const g of groups(tables.get('listoverridetable'), 'listoverride')) {
    const ls = numOf(g, 'ls'), of = lists.get(numOf(g, 'listid') ?? 0); if (!ls || !of) continue
    const own = [...of.ls], more = groups(g, 'lfolevel').map((o, i) => { const l = groups(o, 'listlevel')[0], lv = l && has(o, 'listoverrideformat') ? levelOf(l) : null, at = has(o, 'listoverridestartat') ? (numOf(o, 'levelstartat') ?? (l ? numOf(l, 'levelstartat') : null)) : null; if (lv) own[i] = lv; return at !== null || lv ? w('lvlOverride', { ilvl: i }, (at !== null ? w('startOverride', { val: at }) : '') + (lv ? levelXml(lv, i) : '')) : '' }).join('')
    instances.push(w('num', { numId: ls }, w('abstractNumId', { val: of.at }) + more)); nums.set(String(ls), { ls, pn: '' }); levelsOf.set(String(ls), own.map((l) => l.ind)); topNum = Math.max(topNum, ls)
  }
  /** Lists from before Word 97, which each paragraph describes again. */
  const pns = new Map<string, { at: number; text: string; same: string }>()
  const pnOf = (g: Group): string => {
    if (has(g, 'pnlvlcont')) return ''
    const c: Look = {}; let fmt = has(g, 'pnlvlblt') ? 'bullet' : 'decimal'; for (const e of g.l) if (e.k === 'w') { if (PNS[e.w]) { if (fmt !== 'bullet') fmt = PNS[e.w] } else if (/^pn(f|fs|b|i|cf)$/.test(e.w)) inkWord(c, e.w.slice(2), e.n, env) }
    const say = (n: string) => { const t = groups(g, n)[0]; return t ? plain(t, String(c._page ?? page)) : '' }, b = say('pntxtb'), a = say('pntxta'); let ind: Part = {}
    const hang = numOf(g, 'pnindent'); if (hang) ind = { li: hang, fi: has(g, 'pnhang') ? -hang : null }
    const key = JSON.stringify([fmt, b, a, numOf(g, 'pnstart') ?? 1, c.f, ind]); if (!pns.has(key)) pns.set(key, { at: addAbstract([{ fmt, text: fmt === 'bullet' ? b || a || '•' : `${b}%1${a}`, start: numOf(g, 'pnstart') ?? 1, jc: 0, follow: 0, ink: inkXml(inkIs(c), {}), ind, tabs: '' }]), text: text.slice(g.at, g.end), same: '' }); return key
  }
  const pnNum = (key: string, f: Flow): string => {
    const p = pns.get(key)!; if (f.lastPn?.key === key) return f.lastPn.num
    if (p.same && JSON.parse(key)[0] === 'bullet') { f.lastPn = { key, num: p.same }; return p.same }
    const num = String(++topNum); instances.push(w('num', { numId: num }, w('abstractNumId', { val: p.at }) + w('lvlOverride', { ilvl: 0 }, w('startOverride', { val: JSON.parse(key)[3] })))); nums.set(num, { ls: null, pn: p.text }); levelsOf.set(num, [JSON.parse(key)[5] as Part]); p.same = num; f.lastPn = { key, num }; return num
  }
  /** What a list says about a paragraph in it. */
  const listed = (base: Look, o: Look): Look => { if (!o.ls || (o.ls === base.ls && (o.ilvl ?? 0) === (base.ilvl ?? 0))) return base; const l = levelsOf.get(String(o.ls))?.[Number(o.ilvl ?? 0)]; return l ? over(base, l) : base }

  // ---- styles

  const ROOT: Look = { f: usual.name, fe: usual.name, fc: usual.name, fs: 24, fsc: 24 }; if (PLAIN.lang) ROOT.lang = PLAIN.lang
  interface Sty { id: string; para: Look; ink: Look; part: Part }
  const byS = new Map<number, Sty>(), byC = new Map<number, Sty>(), styleXml: string[] = []
  {
    const taken = new Set(['Normal']), all: { n: number; star: string; name: string; id: string; g: Group; c: Look; p: Look }[] = []
    for (const g of groups(tables.get('stylesheet'))) {
      const kind = numOf(g, 's') !== null ? 's' : numOf(g, 'cs') !== null ? 'cs' : numOf(g, 'ts') !== null || numOf(g, 'ds') !== null || numOf(g, 'tsrowd') !== null ? '' : 's'; if (!kind) continue
      const n = numOf(g, kind) ?? 0, c: Look = kind === 's' ? { ...PLAIN } : {}, p: Look = {}, name = plain(g, page).replace(/;\s*$/, '').trim() || (n ? 'Style ' + n : 'Normal')
      for (const e of g.l) if (e.k === 'w') { if (edge && edgeWord(edge, e.w, e.n, env.color)) continue; if (e.w === 'chbrdr') { c._edge = (edge = {}) as never; continue } if (paraWord(p, e.w, e.n, env, (x, k) => { edge = x; p['_' + k] = x as never })) continue; inkWord(c, e.w, e.n, env) }
      edge = null
      let id = kind === 's' && n === 0 ? 'Normal' : name.replace(/^heading (\d)$/i, 'Heading$1').replace(/[^\w]/g, '') || 'Style' + n; if (kind === 's' && n === 0) taken.delete('Normal'); if (kind === 'cs' && taken.has(id)) id += 'Char'; while (taken.has(id)) id += '1'; taken.add(id)
      all.push({ n, star: kind, name, id, g, c, p })
    }
    for (const s of all) { const ink = inkIs(s.c); if (s.star === 's') { const para = paraIs(s.p); byS.set(s.n, { id: s.id, para, ink, part: {} }); styles.set(s.id, { star: false, n: s.n }) } else { byC.set(s.n, { id: s.id, para: {}, ink: {}, part: ink as Part }); styles.set(s.id, { star: true, n: s.n }) } }
    for (const s of all) {
      const up = numOf(s.g, 'sbasedon'), next = numOf(s.g, 'snext'), at = s.star === 's' ? byS : byC, me = at.get(s.n)!, over_ = up !== null && up !== s.n && up !== 222 ? at.get(up) : undefined, name = s.id === 'Normal' ? 'Normal' : s.name.replace(/^Heading (\d)$/, 'heading $1'); if (me.id !== s.id) continue
      if (s.star === 'cs' && /^Default Paragraph Font$/i.test(s.name)) { byC.delete(s.n); continue }
      const ink = s.star === 's' ? inkXml(me.ink, over_?.ink ?? ROOT) : inkXml(me.part as Look, {}), pPr = s.star === 's' ? pOrder(paraXml(me.para, listed(over_?.para ?? {}, me.para))) : ''
      styleXml.push(`<w:style w:type="${s.star === 's' ? 'paragraph' : 'character'}"${s.id === 'Normal' ? ' w:default="1"' : ''} w:styleId="${esc(s.id)}">` + w('name', { val: name }) + (over_ ? w('basedOn', { val: over_.id }) : '') + (next !== null && next !== s.n && s.star === 's' && byS.get(next) ? w('next', { val: byS.get(next)!.id }) : '') + (has(s.g, 'ssemihidden') ? '<w:semiHidden/>' : '') + '<w:qFormat/>' + (pPr ? w('pPr', {}, pPr) : '') + (ink ? w('rPr', {}, ink) : '') + '</w:style>')
    }
    if (!styles.has('Normal')) styleXml.unshift('<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>')
  }
  const styleOf = (p: Look): Sty => byS.get(Number(p._s ?? 0)) ?? { id: p._s ? 'Normal' : 'Normal', para: byS.get(0)?.para ?? {}, ink: byS.get(0)?.ink ?? ROOT, part: {} }

  // ---- words

  let trace = 90000, marks = 1, drawings = 1, heads = 0, pictures = 0
  const when = (v: unknown): string | null => { const n = Number(v ?? 0) >>> 0; if (!n) return null; const d = (a: number, k: number) => String((n >>> a) & k).padStart(2, '0'); return `${1900 + ((n >>> 20) & 511)}-${d(16, 15)}-${d(11, 31)}T${d(6, 31)}:${d(0, 63)}:00Z` }
  const said = (t: string, gone: boolean) => t.split(/([\t\n\u0002-\u0004\u2011\u00ad])/).map((s) => (s === '\t' ? '<w:tab/>' : s === '\n' ? '<w:br/>' : s === '\u0002' ? '<w:br w:type="page"/>' : s === '\u0003' ? '<w:br w:type="column"/>' : s === '\u2011' ? '<w:noBreakHyphen/>' : s === '\u00ad' ? '<w:softHyphen/>' : s ? `<w:${gone ? 'delText' : 't'} xml:space="preserve">${esc(s)}</w:${gone ? 'delText' : 't'}>` : '')).join('')
  const say = (f: Flow, s: State, inner: string) => { const l = f.items.at(-1); f.begun = true; if (l && l.look === s.c && l.link === f.link && l.inner !== undefined && !LONE.test(inner) && !LONE.test(l.inner)) l.inner += inner; else f.items.push({ look: s.hold(), inner, link: f.link }) }
  const letters = (f: Flow, s: State, t: string) => { if (t) say(f, s, said(t, !!s.c._del)) }
  const raw = (f: Flow, xml: string) => f.items.push({ xml, link: null })
  const keep = (f: Flow, g: Range) => { const n = note(g.at, g.end), id = marks++; raw(f, w('bookmarkStart', { id, name: `_rtf${n}`, odf: n }) + w('bookmarkEnd', { id })) }

  const inkCache = new Map<Look, Map<Sty, string>>()
  const rPr = (c: Look, st: Sty): string => {
    let m = inkCache.get(c); if (!m) inkCache.set(c, (m = new Map())); let r = m.get(st); if (r !== undefined) return r
    const cs = byC.get(Number(c._cs ?? -1)), base = cs ? over(st.ink, cs.part) : st.ink; r = inkXml(inkIs(c), base, cs ? { rStyle: w('rStyle', { val: cs.id }) } : {}); m.set(st, r); return r
  }
  const traced = (kind: string, who: unknown, at: unknown, inside = '') => w(kind, { id: trace++, author: people[Number(who ?? 0)] || 'Unknown', date: when(at) }, inside)
  const runs = (f: Flow, st: Sty): string => {
    let out = '', link: Link | null = null, held = ''
    const shut = () => { if (link && held) { const id = link.href ? rel(f.rels, 'hyperlink', link.href, true) : null; out += `<w:hyperlink${id ? ` r:id="${id}"` : ''}${link.anchor ? ` w:anchor="${esc(link.anchor)}"` : ''}${link.tip ? ` w:tooltip="${esc(link.tip)}"` : ''}>${held}</w:hyperlink>` } else out += held; held = '' }
    for (let i = 0; i < f.items.length; i++) {
      const it = f.items[i]; if (it.link !== link) { shut(); link = it.link }
      if (it.xml !== undefined) { held += it.xml; continue }
      const r = rPr(it.look!, st), c = it.look!; let inner = it.inner!
      while (i + 1 < f.items.length) { const n = f.items[i + 1]; if (n.xml !== undefined || n.link !== link || LONE.test(inner) || LONE.test(n.inner!) || rPr(n.look!, st) !== r || ['_ins', '_insWho', '_insAt', '_del', '_delWho', '_delAt'].some((k) => n.look![k] !== c[k])) break; inner += n.inner; i++ }
      let run = `<w:r>${r ? `<w:rPr>${r}</w:rPr>` : ''}${inner}</w:r>`
      if (c._del) run = traced('del', c._delWho, c._delAt, run); if (c._ins) run = traced('ins', c._insWho, c._insAt, run)
      held += run
    }
    shut(); f.items = []; return out
  }

  // ---- paragraphs, tables, sections

  const frames: { g: Group; i: number }[] = []
  /** The end of a piece, with the brackets that close right behind it if they opened within it. */
  const reach = (end: number, from: number, f: Flow): number => { for (let k = frames.length - 1; k >= 0; k--) { const { g, i } = frames[k]; if (g === f.root || g.at < from || i < g.l.length - 1 || text.charCodeAt(g.end - 1) !== 0x7d) break; end = g.end } return end }
  const depthOf = (p: Look) => Number(p._itap ?? (p._intbl ? 1 : 0))
  const newDepth = (at: number): Depth => ({ out: [], cells: [], rows: [], at, row: newRow(false) })
  const pages: Sect = {}, sheet = { pw: 12240, ph: 15840, ml: 1800, mr: 1800, mt: 1440, mb: 1440, gut: 0 } as Sect
  let sec: Sect = {}, refs: Record<string, string> = {}, even = false, tracking = false, tab: number | null = null, sectOpen = true
  sects.push(root.at + 1)
  const sectXml = (rels: string[], n: number): string => {
    const v = (k: string) => Number(sec[k] ?? pages[k] ?? sheet[k] ?? 0), cols = Number(sec.cols ?? 1), list = String(sec.colno ?? '').split(';').filter(Boolean).map((c) => c.split(',').map(Number))
    let h = ''; for (const [k, part] of Object.entries(refs)) { const [kind, type] = k.split('/'); h += `<w:${kind}Reference w:type="${type}" r:id="${rel(rels, kind, part.replace('word/', ''))}"/>` }
    refs = {}
    const line = Number(sec.ln ?? 0), e = (k: string) => edgeIs(sec['_' + k] as unknown as Edge), rim = ['pt', 'pl', 'pb', 'pr'].some((k) => e(k)) ? w('pgBorders', { offsetFrom: sec.pgoff ? 'page' : null }, [['pt', 'top'], ['pl', 'left'], ['pb', 'bottom'], ['pr', 'right']].map(([k, n]) => (e(k) ? edgeXml(n, e(k)) : '')).join('')) : ''
    return `<w:sectPr w:odf="${n}">${h}${w('type', { val: sec.type ?? 'nextPage' })}${w('pgSz', { w: v('pw'), h: v('ph'), orient: sec.land ?? (pages.land && !sec.pw) ? 'landscape' : null })}${w('pgMar', { top: v('mt'), right: v('mr'), bottom: v('mb'), left: v('ml'), header: sec.hy ?? 720, footer: sec.fy ?? 720, gutter: v('gut') })}${rim}${line ? w('lnNumType', { countBy: line, start: sec.lnstart ? Number(sec.lnstart) - 1 : null, distance: sec.lnx ?? null, restart: sec.lnre ?? null }) : ''}${sec.pgre ? w('pgNumType', { fmt: sec.pgfmt, start: sec.pgstart ?? 1 }) : sec.pgfmt ? w('pgNumType', { fmt: sec.pgfmt }) : ''}${cols > 1 || sec.colsx !== undefined ? w('cols', { num: cols, space: sec.colsx ?? 720, sep: sec.colln ? 1 : null, equalWidth: list.length ? 0 : null }, list.map(([cw, sp]) => w('col', { w: cw, space: sp || null })).join('')) : ''}${sec.va ? w('vAlign', { val: sec.va }) : ''}${sec.title ? '<w:titlePg/>' : ''}${sec.rtl ? '<w:bidi/>' : ''}${sec.grid || sec.snap ? w('docGrid', { type: sec.snap || null, linePitch: sec.grid ?? 360, charSpace: sec.gridx ?? null }) : ''}</w:sectPr>`
  }
  function shape(f: Flow, p: Look): { xml: Record<string, string>; st: Sty } {
    const st = styleOf(p), o = paraIs(p); delete o.ls; if (p.ls && nums.has(String(p.ls))) o.ls = p.ls; else if (!p._pn) delete o.ilvl
    if (p._pn) { o.ls = Number(pnNum(String(p._pn), f)); delete o.ilvl } else f.lastPn = null
    const xml = paraXml(o, listed(st.para, o)); if (st.id !== 'Normal') xml.pStyle = w('pStyle', { val: st.id }); return { xml, st }
  }
  /** A paragraph is over. `how` is the word that ended it. */
  function end(f: Flow, s: State, how: string, to: number) {
    let d = depthOf(s.p); if (how === 'cell') d = 1; else if (how === 'nestcell') d = Math.max(2, d); else if (how === 'sect') d = 0; else if (d > 20) d = 20
    settle(f, d, f.mark)
    const n = note(f.mark, to), { xml, st } = shape(f, s.p), body = runs(f, st); let mark = rPr(s.c, st)
    if (s.c._del) mark = traced('del', s.c._delWho, s.c._delAt) + mark; if (s.c._ins) mark = traced('ins', s.c._insWho, s.c._insAt) + mark
    if (mark) xml.rPr = w('rPr', {}, mark)
    if (how === 'sect') { xml.sectPr = sectXml(f.rels, sects.length - 1) }
    const pPr = pOrder(xml), at = f.deep[d]; at.out.push(`<w:p w:odf="${n}">${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${body}</w:p>`)
    if (how === 'cell' || how === 'nestcell') { at.cells.push(at.out); at.out = [] }
    f.mark = to; f.begun = false
  }
  /** Tables that are deeper than what comes now are complete. */
  function settle(f: Flow, d: number, at: number) {
    while (f.deep.length - 1 > d) { const t = f.deep.at(-1)!; if (t.out.length) { t.cells.push(t.out); t.out = [] } if (t.cells.length) rowEnd(t, at, t.row); f.deep.pop(); const x = tableXml(t); if (x) f.deep.at(-1)!.out.push(x) }
    while (f.deep.length - 1 < d) f.deep.push(newDepth(at))
  }
  function rowEnd(t: Depth, to: number, row: Row) { const n = note(t.at, to); rows.set(n, row.own); t.rows.push({ cells: t.cells, row, n }); t.cells = []; t.at = to; row = { ...row, own: false }; t.row = row }
  function tableXml(t: Depth): string {
    if (!t.rows.length) return ''
    const usualWide = 1440, all = t.rows.map(({ cells, row }) => {
      if (row.cells.length && row.cells.at(-1)!.right <= row.left + 20 * row.cells.length) row.cells.forEach((c, i) => { c.right = row.left + usualWide * (i + 1) })
      // Cells that were joined with the one before them are one cell, and the words of the first are kept.
      const list: { l: number; r: number; d: Cell; body: string[] }[] = []; let x = row.left
      cells.forEach((body, i) => { const d = row.cells[i] ?? { ...newCell(), right: (row.cells.at(-1)?.right ?? row.left) + usualWide * (i + 1 - row.cells.length) }, r = Math.max(x + 15, d.right), l = list.at(-1); if (d.h === 'more' && l) { l.r = r } else list.push({ l: x, r, d, body }); x = r }); return list
    })
    const xs = [...new Set(all.flatMap((l) => l.flatMap((c) => [c.l, c.r])))].sort((a, b) => a - b), grid: number[] = []; for (const x of xs) if (!grid.length || x - grid.at(-1)! > 9) grid.push(x)
    const at = (x: number) => { let b = 0; for (let i = 1; i < grid.length; i++) if (Math.abs(grid[i] - x) < Math.abs(grid[b] - x)) b = i; return b }
    const one = t.rows[0].row, pad = (r: Row, k: string) => r.pad[k] ?? (k === 'left' || k === 'right' ? r.gap ?? 0 : 0), edges = (o: Record<string, Edge>, names: [string, string][]) => names.map(([k, n]) => { const v = edgeIs(o[k]); return v ? edgeXml(n, v) : '' }).join('')
    const body = t.rows.map(({ row, n }, i) => {
      const before = at(all[i][0]?.l ?? grid[0]); let c = before
      const tcs = all[i].map(({ r, d, body }) => {
        const to = Math.max(c + 1, at(r)), span = to - c, wide = (grid[to] ?? r) - grid[c]; c = to
        const b = edges(d.edges, [['t', 'top'], ['l', 'left'], ['b', 'bottom'], ['r', 'right']]), shd = groundIs(d.look, 'pct', 'fore', 'back', 'kind'), m = Object.entries({ top: d.pad.top, left: d.pad.left, bottom: d.pad.bottom, right: d.pad.right }).filter(([, v]) => v !== undefined).map(([k, v]) => w(k, { w: v, type: 'dxa' })).join('')
        if (!/<w:p[ >]/.test(body.at(-1) ?? '') || /<\/w:tbl>$/.test(body.at(-1)!)) body.push('<w:p/>')
        return `<w:tc><w:tcPr>${w('tcW', { w: wide || 0, type: 'dxa' })}${span > 1 ? w('gridSpan', { val: span }) : ''}${d.v ? w('vMerge', { val: d.v === 'first' ? 'restart' : null }) : ''}${b ? w('tcBorders', {}, b) : ''}${shd ? groundXml(shd) : ''}${d.tight ? '<w:noWrap/>' : ''}${m ? w('tcMar', {}, m) : ''}${d.dir ? w('textDirection', { val: d.dir }) : ''}${d.va ? w('vAlign', { val: d.va }) : ''}</w:tcPr>${body.join('')}</w:tc>`
      }).join('')
      const tr = (before ? w('gridBefore', { val: before }) : '') + (grid.length - 1 > c ? w('gridAfter', { val: grid.length - 1 - c }) : '') + (row.whole ? '<w:cantSplit/>' : '') + (row.high ? w('trHeight', { val: Math.abs(row.high), hRule: row.high < 0 ? 'exact' : 'atLeast' }) : '') + (row.head ? '<w:tblHeader/>' : '')
      return `<w:tr><w:trPr w:odf="${n}">${tr}</w:trPr>${tcs}</w:tr>`
    }).join('')
    // Each cell says its own lines. Those of the row count for nothing, as in other readers.
    const place = Object.keys(one.place).length ? w('tblpPr', one.place) : ''
    return `<w:tbl><w:tblPr w:odf="${t.rows[0].n}">${place}${one.rtl ? '<w:bidiVisual/>' : ''}${w('tblW', { w: grid.at(-1)! - grid[0], type: 'dxa' })}${one.jc ? w('jc', { val: one.jc }) : ''}${w('tblInd', { w: grid[0], type: 'dxa' })}<w:tblLayout w:type="fixed"/>${w('tblCellMar', {}, ['top', 'left', 'bottom', 'right'].map((k) => w(k, { w: pad(one, k), type: 'dxa' })).join(''))}</w:tblPr>${w('tblGrid', {}, grid.slice(1).map((x, i) => w('gridCol', { w: x - grid[i] })).join(''))}${body}</w:tbl>`
  }
  const SIDE: Record<string, string> = { t: 'top', l: 'left', b: 'bottom', r: 'right' }, PLACE: Record<string, [string, string]> = { tphmrg: ['horzAnchor', 'margin'], tphpg: ['horzAnchor', 'page'], tphcol: ['horzAnchor', 'text'], tpvmrg: ['vertAnchor', 'margin'], tpvpg: ['vertAnchor', 'page'], tpvpara: ['vertAnchor', 'text'], tposxc: ['tblpXSpec', 'center'], tposxl: ['tblpXSpec', 'left'], tposxr: ['tblpXSpec', 'right'], tposxi: ['tblpXSpec', 'inside'], tposxo: ['tblpXSpec', 'outside'], tposyt: ['tblpYSpec', 'top'], tposyc: ['tblpYSpec', 'center'], tposyb: ['tblpYSpec', 'bottom'], tposyil: ['tblpYSpec', 'inline'], tposyin: ['tblpYSpec', 'inside'], tposyout: ['tblpYSpec', 'outside'] }, PLACEN: Record<string, string> = { tposx: 'tblpX', tposnegx: 'tblpX', tposy: 'tblpY', tposnegy: 'tblpY', tdfrmtxtLeft: 'leftFromText', tdfrmtxtRight: 'rightFromText', tdfrmtxtTop: 'topFromText', tdfrmtxtBottom: 'bottomFromText' }
  let row = newRow(false)
  function rowWord(k: string, n: number | null): boolean {
    const c = row.next, into = (o: Record<string, Edge>, s: string) => { o[s] = edge = {}; return true }
    let m = /^trbrdr([tlbrhv])$/.exec(k); if (m) return into(row.edges, m[1])
    m = /^clbrdr([tlbr])$/.exec(k); if (m) return into(c.edges, m[1])
    m = /^trpadd([tlbr])$/.exec(k); if (m) { row.pad[SIDE[m[1]]] = n ?? 0; return true }
    // The names of these two are crossed in all Words.
    m = /^clpad([tlbr])$/.exec(k); if (m) { c.pad[SIDE[{ t: 'l', l: 't' }[m[1]] ?? m[1]]] = n ?? 0; return true }
    if (PLACE[k]) { row.place[PLACE[k][0]] = PLACE[k][1]; return true } if (PLACEN[k]) { row.place[PLACEN[k]] = n ?? 0; return true }
    if (groundWord(c.look, 'cl', 'kind', k)) return true
    switch (k) {
      case 'trowd': row = newRow(true); return true
      case 'trgaph': row.gap = Math.max(0, n ?? 0); return true
      case 'trleft': row.left = n ?? 0; return true
      case 'trql': row.jc = ''; return true
      case 'trqc': row.jc = 'center'; return true
      case 'trqr': row.jc = 'right'; return true
      case 'trrh': row.high = n ?? 0; return true
      case 'trhdr': row.head = true; return true
      case 'trkeep': row.whole = true; return true
      case 'rtlrow': case 'taprtl': row.rtl = true; return true
      case 'ltrrow': row.rtl = false; return true
      case 'cellx': c.right = n ?? 0; row.cells.push(c); row.next = newCell(); return true
      case 'clmgf': c.h = 'first'; return true
      case 'clmrg': c.h = 'more'; return true
      case 'clvmgf': c.v = 'first'; return true
      case 'clvmrg': c.v = 'more'; return true
      case 'clvertalt': c.va = ''; return true
      case 'clvertalc': c.va = 'center'; return true
      case 'clvertalb': c.va = 'bottom'; return true
      case 'clcbpat': if (n && colors[n]) c.look.back = colors[n]; return true
      case 'clcfpat': if (n && colors[n]) c.look.fore = colors[n]; return true
      case 'clshdng': c.look.pct = n ?? 0; return true
      case 'cltxbtlr': c.dir = 'btLr'; return true
      case 'cltxtbrl': c.dir = 'tbRl'; return true
      case 'cltxtbrlv': c.dir = 'tbRlV'; return true
      case 'cltxlrtbv': c.dir = 'lrTbV'; return true
      case 'clNoWrap': c.tight = true; return true
    }
    return /^(cl|tr|tp|tc)[a-z]/i.test(k) && !/^(tx|tq)/.test(k)
  }
  const SNAP: Record<string, string> = { sectdefaultcl: '', sectspecifyl: 'lines', sectspecifycl: 'linesAndChars', sectspecifygen: 'snapToChars' }, KIND: Record<string, string> = { sbknone: 'continuous', sbkcol: 'nextColumn', sbkpage: 'nextPage', sbkeven: 'evenPage', sbkodd: 'oddPage' }, NUMS: Record<string, string> = { pgwsxn: 'pw', pghsxn: 'ph', marglsxn: 'ml', margrsxn: 'mr', margtsxn: 'mt', margbsxn: 'mb', guttersxn: 'gut', headery: 'hy', footery: 'fy', cols: 'cols', colsx: 'colsx', linemod: 'ln', linex: 'lnx', linestarts: 'lnstart', pgnstarts: 'pgstart', sectlinegrid: 'grid' }, SHEET: Record<string, string> = { paperw: 'pw', paperh: 'ph', margl: 'ml', margr: 'mr', margt: 'mt', margb: 'mb', gutter: 'gut' }, PGN: Record<string, string> = { pgndec: '', pgnucrm: 'upperRoman', pgnlcrm: 'lowerRoman', pgnucltr: 'upperLetter', pgnlcltr: 'lowerLetter' }
  let col: number[] = []
  function sectWord(k: string, n: number | null): boolean {
    const m = /^pgbrdr([tlbr])$/.exec(k); if (m) { sec['_p' + m[1]] = (edge = {}) as never; return true }
    if (KIND[k]) { sec.type = KIND[k]; return true } if (k in SNAP) { sec.snap = SNAP[k] || undefined; return true } if (k === 'sectexpand') { sec.gridx = n ?? 0; return true } if (NUMS[k]) { sec[NUMS[k]] = Math.abs(n ?? 0); return true } if (SHEET[k]) { pages[SHEET[k]] = Math.abs(n ?? 0); return true } if (k in PGN) { sec.pgfmt = PGN[k] || undefined; return true }
    switch (k) {
      case 'sectd': sec = {}; col = []; return true
      case 'lndscpsxn': sec.land = 1; return true
      case 'landscape': pages.land = 1; return true
      case 'linebetcol': sec.colln = 1; return true
      case 'colno': col = [n ?? 1]; return true
      case 'colw': case 'colsr': { const l = String(sec.colno ?? '').split(';').filter(Boolean).map((c) => c.split(',').map(Number)), i = Math.max(0, Math.min(40, (col[0] ?? 1) - 1)); while (l.length <= i) l.push([0, 0]); l[i][k === 'colw' ? 0 : 1] = n ?? 0; sec.colno = l.map((c) => c.join()).join(';'); return true }
      case 'titlepg': sec.title = n === 0 ? undefined : 1; return true
      case 'pgnrestart': sec.pgre = 1; return true
      case 'pgncont': sec.pgre = undefined; return true
      case 'vertalb': sec.va = 'bottom'; return true
      case 'vertalc': sec.va = 'center'; return true
      case 'vertalj': sec.va = 'both'; return true
      case 'vertalt': sec.va = undefined; return true
      case 'rtlsect': sec.rtl = 1; return true
      case 'pgbrdropt': sec.pgoff = (n ?? 0) & 32 ? 1 : undefined; return true
      case 'linerestart': sec.lnre = 'newSection'; return true
      case 'lineppage': sec.lnre = 'newPage'; return true
      case 'linecont': sec.lnre = 'continuous'; return true
      case 'facingp': even = true; return true
      case 'revisions': tracking = true; return true
      case 'deftab': tab = n; return true
    }
    return false
  }

  // ---- what stands among the words

  const comments: string[] = [], commentIds = new Map<string, number>(), commentRels: string[] = [], notes: Record<string, string[]> = { footnote: [], endnote: [] }, noteRels: Record<string, string[]> = { footnote: [], endnote: [] }
  let who = '', short = '', seen = new Set<number>()
  const commentId = (k: string) => { let n = commentIds.get(k); if (n === undefined) commentIds.set(k, (n = commentIds.size)); return n }
  const newFlow = (part: string, g: Group, rels: string[], main = false): Flow => ({ part, rels, root: g, main, mark: g.l[0]?.at ?? g.end, begun: false, deep: [newDepth(g.at + 1)], items: [], link: null, auto: false, note: '', lastPn: null })
  /** The words of a group of their own: a header, a note, what stands in a shape. */
  function apart(g: Group, part: string, rels: string[], noteKind = ''): { xml: string; at: number } {
    const f = newFlow(part, g, rels), held = frames.splice(0), e0 = edge, r0 = row, s = new State(PLAIN, {}); f.note = noteKind; row = newRow(false); edge = null
    s.plain(PLAIN); let i = 0; while (i < 3 && g.l[i]?.k === 'w' && ((g.l[i] as Word).w === '*' || i === 0 || (g.l[i] as Word).w === 'ftnalt' || (g.l[i - 1] as Word).w === '*')) i++
    f.mark = i ? (g.l[i - 1] as Tok).end : f.mark; const at = f.mark
    walk(g, f, s, i); close(f, s, g); frames.push(...held); edge = e0; row = r0
    return { xml: f.deep[0].out.join(''), at }
  }
  function close(f: Flow, s: State, g: Group) {
    const to = text.charCodeAt(g.end - 1) === 0x7d ? g.end - 1 : g.end
    if (f.items.length || !(f.deep.length > 1 || f.deep[0].out.length)) { if (depthOf(s.p) && f.deep.length === 1) s.par._itap = 0; end(f, s, 'end', to) }
    settle(f, 0, f.mark); if (!/<\/w:p>$/.test(f.deep[0].out.at(-1) ?? '')) f.deep[0].out.push('<w:p/>')
  }
  const field = (f: Flow, s: State, instr: string, n: number | null, form = '') => { say(f, s, `<w:fldChar w:fldCharType="begin"${n === null ? '' : ` w:odf="${n}"`}>${form}</w:fldChar>`); say(f, s, `<w:instrText xml:space="preserve">${esc(instr)}</w:instrText>`); say(f, s, '<w:fldChar w:fldCharType="separate"/>') }, fieldEnd = (f: Flow, s: State) => say(f, s, '<w:fldChar w:fldCharType="end"/>')
  const media = (b: Uint8Array, ext: string, rels: string[]) => { const p = `media/image${++pictures}.${ext}`; files['word/' + p] = b; exts.add(ext); return rel(rels, 'image', p) }
  /** A picture as it is in the file, with its size in twentieths of a point. */
  function picture(g: Group): { b: Uint8Array; ext: string; w: number; h: number; crop: number[] } | null {
    let hexes = '', b: Uint8Array | null = null, kind = '', map = 0; const v: Record<string, number> = {}
    const go = (q: Group) => { for (const e of q.l) if (e.k === 't') hexes += e.s; else if (e.k === 'b') { b = new Uint8Array(e.end - e.from); for (let i = 0; i < b.length; i++) b[i] = text.charCodeAt(e.from + i) } else if (e.k === 'w') { if (/^(pngblip|jpegblip|emfblip|wmetafile|dibitmap|wbitmap|macpict|pmmetafile)$/.test(e.w)) { kind = e.w; map = e.n ?? 0 } else v[e.w] = e.n ?? 1 } }
    go(g)
    if (!b) { const s = hexes.replace(/[^0-9a-f]/gi, ''); b = new Uint8Array(s.length >> 1); for (let i = 0; i < b.length; i++) b[i] = parseInt(s.substr(i * 2, 2), 16) }
    let d: Uint8Array = b; if (d.length < 8) return null
    let ext = d[0] === 0x89 && d[1] === 0x50 ? 'png' : d[0] === 0xff && d[1] === 0xd8 ? 'jpg' : d[0] === 0x47 && d[1] === 0x49 ? 'gif' : d[0] === 0x42 && d[1] === 0x4d && kind !== 'dibitmap' ? 'bmp' : d[0] === 0x49 && d[1] === 0x49 ? 'tif' : kind === 'emfblip' ? 'emf' : kind === 'wmetafile' ? 'wmf' : kind === 'dibitmap' ? 'bmp' : ''
    if (!ext) return null
    if (ext === 'bmp' && kind === 'dibitmap' && !(d[0] === 0x42 && d[1] === 0x4d && d.length > 54 && d[14] === 40)) { const q = new DataView(d.buffer, d.byteOffset, d.length), head = q.getUint32(0, true), bits = head === 12 ? q.getUint16(10, true) : q.getUint16(14, true), used = head === 12 ? 0 : q.getUint32(32, true), pal = bits <= 8 ? (used || 1 << bits) * (head === 12 ? 3 : 4) : head >= 40 && q.getUint32(16, true) === 3 && head === 40 ? 12 : 0, o = new Uint8Array(14 + d.length), z = new DataView(o.buffer); o[0] = 0x42; o[1] = 0x4d; z.setUint32(2, o.length, true); z.setUint32(10, 14 + head + pal, true); o.set(d, 14); d = o }
    let W = v.picwgoal || 0, H = v.pichgoal || 0
    if (ext === 'wmf' && !(d[0] === 0xd7 && d[1] === 0xcd)) { const o = new Uint8Array(22 + d.length), q = new DataView(o.buffer), px = Math.min(32000, W || v.picw || 9600), py = Math.min(32000, H || v.pich || 7200); q.setUint32(0, 0x9ac6cdd7, true); q.setInt16(10, px, true); q.setInt16(12, py, true); q.setUint16(14, 1440, true); let sum = 0; for (let i = 0; i < 20; i += 2) sum ^= q.getUint16(i, true); q.setUint16(20, sum, true); o.set(d, 22); d = o }
    if (!W || !H) { const meta = /^(wmf|emf)$/.test(ext) && map === 8, k = meta ? 1440 / 2540 : 15; W ||= Math.round((v.picw ?? 0) * k); H ||= Math.round((v.pich ?? 0) * k); if ((!W || !H) && ext === 'png' && d.length > 24) { const q = new DataView(d.buffer, d.byteOffset); W = q.getUint32(16) * 15; H = q.getUint32(20) * 15 } }
    const crop = ['piccropl', 'piccropt', 'piccropr', 'piccropb'].map((k) => v[k] ?? 0), W0 = W || 1440, H0 = H || 1440; W = Math.max(20, W0 - crop[0] - crop[2]); H = Math.max(20, H0 - crop[1] - crop[3])
    return { b: d, ext, w: Math.round((W * (v.picscalex || 100)) / 100), h: Math.round((H * (v.picscaley || 100)) / 100), crop: crop.map((c, i) => Math.round((c / (i % 2 ? H0 : W0)) * 100000)) }
  }
  const blip = (p: NonNullable<ReturnType<typeof picture>>, rels: string[], spPr: string, tone = '') => { const id = drawings++, c = p.crop; return `<pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${media(p.b, p.ext, rels)}"${tone ? `>${tone}</a:blip>` : '/>'}${c.some(Boolean) ? `<a:srcRect l="${c[0]}" t="${c[1]}" r="${c[2]}" b="${c[3]}"/>` : ''}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr>${spPr}</pic:spPr></pic:pic>` }
  /** A picture among the letters. */
  function placed(f: Flow, g: Group, n: number): string {
    const p = picture(g); if (!p || !shown(p.b, 'x.' + p.ext)) return ''
    const cx = p.w * 635, cy = p.h * 635, id = drawings++, alt = groups(groups(g, 'picprop')[0], 'sp').find((q) => plain(groups(q, 'sn')[0] ?? q, page) === 'wzDescription'), say = alt ? plain(groups(alt, 'sv')[0] ?? alt, page) : ''
    return `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}"${say ? ` descr="${esc(say)}"` : ''} w:odf="${n}"/><a:graphic><a:graphicData uri="${NS.pic}">${blip(p, f.rels, `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`)}</a:graphicData></a:graphic></wp:inline></w:drawing>`
  }
  const inside = (g: Group, name: string): Group | undefined => { for (const e of g.l) if (e.k === 'g') { if (nameOf(e) === name) return e; const d = inside(e, name); if (d) return d } return undefined }
  function formOf(g: Group | undefined): string {
    const q = g && inside(g, 'formfield'); if (!q) return ''
    const t = numOf(q, 'fftype') ?? inNum(q, 'fftype') ?? 0, name = plain(groups(inner(q), 'ffname')[0] ?? { k: 'g', l: [], at: 0, end: 0 }, page), res = inNum(q, 'ffres'), def = inNum(q, 'ffdefres') ?? 0, at = res === null || res === 25 ? def : res
    if (t === 1) return `<w:ffData>${w('name', { val: name })}<w:enabled/><w:checkBox><w:sizeAuto/>${w('default', { val: def })}${w('checked', { val: at ? 1 : 0 })}</w:checkBox></w:ffData>`
    if (t === 2) return `<w:ffData>${w('name', { val: name })}<w:enabled/><w:ddList>${w('result', { val: at })}${groups(inner(q), 'ffl').map((e) => w('listEntry', { val: plain({ ...e, l: e.l.filter((x) => !(x.k === 'w' && x.w === '*')) }, page) })).join('')}</w:ddList></w:ffData>`
    return `<w:ffData>${w('name', { val: name })}<w:enabled/><w:textInput/></w:ffData>`
  }
  const shows = (q: Group): string => q.l.map((e) => (e.k === 'g' ? (nameOf(e) === 'field' ? plain(groups(e, 'fldrslt')[0] ?? { ...e, l: [] }, page) : nameOf(e) === 'formfield' ? '' : shows(e)) : plain({ ...q, l: e.k === 'w' && e.w === '*' ? [] : [e] }, page))).join('')
  const inner = (q: Group) => groups(q).find((e) => !starred(e)) ?? q, inNum = (q: Group, k: string) => numOf(inner(q), k) ?? numOf(q, k)
  const dated = (g: Group) => g.l.find((e) => e.k === 'w' && e.w === 'atndate' && e.n !== null) ? numOf(g, 'atndate') : Number(plain({ ...g, l: g.l.filter((e) => !(e.k === 'w' && /^(\*|atndate)$/.test(e.w))) }, page))

  /** A group with a name of its own. False when its words are words like all others. */
  function named(g: Group, f: Flow, s: State): boolean {
    const k = nameOf(g), star = starred(g)
    if (HEADS[k] && !star) {
      const [kind, type] = HEADS[k], part = `word/${kind}${++heads}.xml`, rels: string[] = [], { xml, at } = apart(g, part, rels)
      put(part, `<w:${kind === 'header' ? 'hdr' : 'ftr'} ${SPACE}>${xml}</w:${kind === 'header' ? 'hdr' : 'ftr'}>`); relsFile(part, rels); types.push(`/${part}|${T}${kind}+xml`); parts.set(part, { at, end: g.end - 1, root: g }); refs[`${kind}/${type}`] = part
      if (!f.begun && !f.items.length) { f.mark = g.end; if (f.main && sectOpen) sects[sects.length - 1] = g.end } return true
    }
    if (QUIET.has(k)) { if (k === 'nonshppict') { const l = src.at(-1); if (l && l.end <= g.at && !text.slice(l.end, g.at).trim()) l.end = g.end } else if (!WORDS.has(k) && !f.begun && !f.items.length && f.main && !f.deep[0].out.length && f.deep.length === 1) f.mark = g.end; return true }
    switch (k) {
      case 'field': {
        const q = inside(g, 'fldinst'), r = groups(g, 'fldrslt')[0], instr = q ? plain({ ...q, l: q.l.filter((e) => !(e.k === 'w' && e.w === '*') && !(e.k === 'g' && nameOf(e) === 'formfield')) }, page) : '', m = /^\s*HYPERLINK\b([^]*)$/i.exec(instr)
        const go = () => { if (!r) return; frames.push({ g, i: g.l.indexOf(r) }); walk(r, f, s.copy()); frames.pop() }
        if (m) {
          const a = /\\l\s*"([^"]*)"|\\l\s+(\S+)/i.exec(m[1]), tip = /\\o\s*"([^"]*)"/i.exec(m[1])?.[1] ?? '', href = /^\s*"([^"]*)"|^\s*([^\s\\]\S*)/.exec(m[1].replace(/\\\\/g, '\\')), was = f.link, to = href?.[1] ?? href?.[2] ?? ''
          f.link = to || a ? { href: to, anchor: a?.[1] ?? a?.[2] ?? '', tip } : null; go(); f.link = was; return true
        }
        const y = /^\s*SYMBOL\s+(0x[\da-f]+|\d+)(?:[^]*\\f\s+"?([^"\\]+)"?)?/i.exec(instr)
        if (y && (!r || !plain(r, page).trim())) { const code = Number(y[1]), c: Look = { ...s.c }; if (y[2]) c.f = y[2].trim(); const size = /\\s\s+(\d+)/.exec(instr); if (size) c.fs = Number(size[1]) * 2; const t = new State(c, s.p); letters(f, t, y[2] && /symbol|dings/i.test(y[2]) ? String.fromCharCode(0xf000 + (code & 255)) : /\\u\b/.test(instr) ? String.fromCharCode(code) : decode(String.fromCharCode(code & 255), page)); return true }
        if (!instr.trim()) { go(); return true }
        // A button shows the words in its own text, and a field in there shows what it found.
        const b = !r && q ? /^\s*(GOTOBUTTON|MACROBUTTON)\s+\S+\s*([^]*)$/i.exec(shows(q)) : null; if (b) { field(f, s, instr, note(g.at, g.end)); letters(f, s, b[2].trim()); fieldEnd(f, s); return true }
        field(f, s, instr, note(g.at, g.end), formOf(q)); const known = !r && /^\s*(TITLE|SUBJECT|AUTHOR|KEYWORDS|COMMENTS|PAGE|NUMPAGES)\b/i.exec(instr)?.[1].toLowerCase()
        if (known) { const i = groups(root, 'info')[0], v = groups(i, { comments: 'doccomm' }[known] ?? known)[0]; letters(f, s, /pages?$/.test(known) ? '1' : v ? plain({ ...v, l: v.l.filter((e, k) => k > 1 || e.k !== 'w' || e.w === 'u') }, page) : '') } else go(); fieldEnd(f, s); return true
      }
      case 'shppict': { const p = inside(g, 'pict'); if (!p) return true; const n = note(g.at, g.end), x = placed(f, p, n); if (x) say(f, s, x); else keep(f, g); return true }
      case 'pict': { const n = note(g.at, g.end), x = placed(f, g, n); if (x) say(f, s, x); else keep(f, g); return true }
      case 'object': { const r = groups(g, 'result')[0], p = r && inside(r, 'pict'), n = note(g.at, g.end), x = p ? placed(f, p, n) : ''; if (x) say(f, s, x); else { keep(f, g); if (r) { frames.push({ g, i: g.l.indexOf(r) }); walk(r, f, s.copy(), 1); frames.pop() } } return true }
      case 'shp': case 'shpgrp': case 'shpinst': { const n = note(g.at, g.end), x = shapeIn(g, n, tools(f)); if (x) say(f, s, x); else keep(f, g); return true }
      case 'do': { const n = note(g.at, g.end), x = oldShapes(g, n, tools(f)); if (x.length) for (const d of x) say(f, s, d); else keep(f, g); return true }
      case 'tc': case 'tcn': case 'xe': case 'NeXTGraphic': keep(f, g); return true
      case 'footnote': {
        const kind = has(g, 'ftnalt') ? 'endnote' : 'footnote', id = notes[kind].push(''), n = note(g.at, g.end), a = apart(g, `word/${kind}s.xml`, noteRels[kind], kind); notes[kind][id - 1] = w(kind, { id, odf: n }, a.xml); parts.set(`word/${kind}s.xml#${id}`, { at: a.at, end: g.end - 1, root: g })
        // A sign of its own stands right before the note, and Word wants it after.
        const l = f.auto || s.c.va !== 'super' ? undefined : f.items.at(-1), own = l && l.look?.va === 'super' && l.link === f.link ? /(<w:t xml:space="preserve">[^<]{1,10}<\/w:t>)$/.exec(l.inner ?? '') : null
        if (own) { l!.inner = l!.inner!.slice(0, -own[1].length); if (!l!.inner) f.items.pop() }
        say(f, s, w(kind + 'Reference', { id, customMarkFollows: own ? 1 : null }) + (own ? own[1] : '')); f.auto = false; return true
      }
      case 'atnid': short = plain({ ...g, l: g.l.slice(star ? 1 : 0) }, page).trim(); since = g.at; return true
      case 'atnauthor': if (since < 0) since = g.at; who = plain({ ...g, l: g.l.slice(star ? 1 : 0) }, page).trim(); return true
      case 'atrfstart': case 'atrfend': { const id = commentId(plain({ ...g, l: g.l.slice(star ? 1 : 0) }, page).trim()); raw(f, w(k === 'atrfstart' ? 'commentRangeStart' : 'commentRangeEnd', { id })); return true }
      case 'annotation': {
        const r = groups(g, 'atnref')[0], id = commentId(r ? plain({ ...r, l: r.l.slice(1) }, page).trim() : '#' + g.at), d = groups(g, 'atndate')[0] ?? groups(g, 'atntime')[0]; if (seen.has(id)) return true; seen.add(id)
        { const u = groups(g, 'atnparent')[0], n = u ? Number(plain({ ...u, l: u.l.filter((e) => !(e.k === 'w' && /^(\*|atnparent)$/.test(e.w))) }, page).trim() || (u.l.find((e) => e.k === 'w' && e.w === 'atnparent') as { n?: number } | undefined)?.n || NaN) : NaN, up = Number.isNaN(n) ? undefined : n < 0 ? order[order.length + n] : commentIds.get(String(n)); if (up !== undefined && up !== id) ups.set(id, up); order.push(id) }
        comments.push(w('comment', { id, author: who || 'Unknown', initials: short || null, date: when(d ? dated(d) : numOf(g, 'atndate')), odf: note(since >= 0 && level(text.slice(since, g.at)) ? since : g.at, g.end) }, apart(g, 'word/comments.xml', commentRels, 'comment').xml)); who = short = ''; since = -1
        say(f, s, w('commentReference', { id })); return true
      }
      case 'bkmkstart': case 'bkmkend': { const name = plain({ ...g, l: g.l.filter((e) => e.k !== 'w' || !/^(\*|bkmk.*)$/.test(e.w)) }, page).trim(); if (k === 'bkmkstart') { const id = marks++; open.set(name, id); raw(f, w('bookmarkStart', { id, name })) } else { const id = open.get(name); if (id !== undefined) { open.delete(name); raw(f, w('bookmarkEnd', { id })) } } return true }
      case 'pn': { const key = pnOf(g); if (key) s.par._pn = key; else delete s.par._pn; return true }
      case 'nesttableprops': frames.push({ g, i: 0 }); frames.pop(); { const outer = row; walk(g, f, s.copy(), 2); row = outer } return true
      case 'upr': { const u = inside(g, 'ud'); if (u) { frames.push({ g, i: g.l.indexOf(u) }); walk(u, f, s.copy(), 2); frames.pop() } return true }
      case 'mmath': case 'moMath': case 'moMathPara': { const n = note(g.at, g.end), x = mathIn(g, page, n); if (x) { let y = x; if (s.c._del) y = traced('del', s.c._delWho, s.c._delAt, y); if (s.c._ins) y = traced('ins', s.c._insWho, s.c._insAt, y); raw(f, y) } else keep(f, g); return true }
    }
    if (star) { if (!f.begun && !f.items.length && f.main && !f.deep[0].out.length && f.deep.length === 1) f.mark = g.end; return true }
    return false
  }
  /** Whether every bracket that opens in a piece of the file also closes there. */
  const level = (s: string) => { let d = 0; for (const c of s.match(/\\[^]|[{}]/g) ?? []) { if (c === '{') d++; else if (c === '}' && --d < 0) return false } return !d }
  let since = -1
  const order: number[] = [], ups = new Map<number, number>()
  const open = new Map<string, number>()
  const tools = (f: Flow) => ({ page, colors, picture: (p: Group) => picture(p), media: (p: NonNullable<ReturnType<typeof picture>>, sp: string, tone?: string) => blip(p, f.rels, sp, tone), words: (t: Group) => apart(t, f.part, f.rels).xml, next: () => drawings++ })

  function walk(g: Group, f: Flow, s: State, from = 0) {
    const at = { g, i: 0 }; frames.push(at); let eat = 0
    for (let i = from; i < g.l.length; i++) {
      const e = g.l[i]; at.i = i
      if (e.k === 't') {
        let t = e.s; if (eat) { const n = Math.min(eat, t.length); eat -= n; t = t.slice(n); if (!t) continue }
        const pg = String((s.c._w === 'db' ? s.c._pageE : undefined) ?? s.c._page ?? page); letters(f, s, decode(t, pg)); continue
      }
      if (e.k === 'g') { eat = 0; if (!named(e, f, s)) { const c = s.copy(); walk(e, f, c) } continue }
      if (e.k !== 'w') continue
      const k = e.w, n = e.n
      if (k === 'u') { letters(f, s, String.fromCharCode((n ?? 63) & 0xffff)); eat = s.uc; continue }
      if (eat && !/^(par|cell|row|pard|plain|sect)$/.test(k)) { eat--; if (SIGNS[k] !== undefined) continue }
      if (SIGNS[k] !== undefined) { letters(f, s, SIGNS[k]); continue }
      switch (k) {
        case 'par': if (f.note === 'comment' && i === g.l.length - 1 && g === f.root && !f.items.length) { f.mark = e.end; continue } end(f, s, 'par', reach(e.end, f.mark, f)); continue
        case 'cell': end(f, s, 'cell', reach(e.end, f.mark, f)); continue
        case 'nestcell': end(f, s, 'nestcell', reach(e.end, f.mark, f)); continue
        case 'row': case 'nestrow': { const d = k === 'row' ? 1 : Math.max(2, depthOf(s.p)); if (f.deep.length - 1 < d) { if (k === 'row') { f.mark = Math.max(f.mark, reach(e.end, f.mark, f)) } continue } settle(f, d, e.end); const t = f.deep[d], to = reach(e.end, t.at, f); if (t.out.length) { t.cells.push(t.out); t.out = [] } if (t.cells.length) rowEnd(t, to, row); row = { ...row, own: false }; f.mark = to; f.begun = false; continue }
        case 'sect': if (!f.main) continue; end(f, s, 'sect', reach(e.end, f.mark, f)); sects.push(f.mark); sectOpen = true; continue
        case 'tab': letters(f, s, '\t'); continue
        case 'line': case 'lbr': letters(f, s, '\n'); continue
        case 'page': letters(f, s, '\u0002'); continue
        case 'column': letters(f, s, '\u0003'); continue
        case '-': letters(f, s, '\u00ad'); continue
        case '_': letters(f, s, '\u2011'); continue
        case 'pard': s.pard(); continue
        case 'plain': s.plain(PLAIN); continue
        case 'uc': s.uc = Math.max(0, n ?? 1); continue
        case 's': s.par._s = n ?? 0; continue
        case 'cs': s.ink._cs = n ?? 0; continue
        case 'intbl': s.par._intbl = 1; continue
        case 'itap': s.par._itap = Math.max(0, n ?? 0); continue
        case 'chpgn': field(f, s, ' PAGE ', null); letters(f, s, '1'); fieldEnd(f, s); continue
        case 'sectnum': field(f, s, ' SECTION ', null); letters(f, s, '1'); fieldEnd(f, s); continue
        case 'chdate': case 'chdpl': case 'chdpa': field(f, s, ' DATE ', null); letters(f, s, new Date().toLocaleDateString()); fieldEnd(f, s); continue
        case 'chtime': field(f, s, ' TIME ', null); letters(f, s, new Date().toLocaleTimeString()); fieldEnd(f, s); continue
        case 'chftn': if (/note$/.test(f.note)) say(f, s, `<w:${f.note}Ref/>`); else f.auto = true; continue
        case 'chatn': if (f.note === 'comment') say(f, s, '<w:annotationRef/>'); continue
        case 'chbrdr': s.ink._edge = (edge = {}) as never; continue
        case 'revised': if (n === 0) delete s.ink._ins; else s.ink._ins = 1; continue
        case 'deleted': if (n === 0) delete s.ink._del; else s.ink._del = 1; continue
        case 'revauth': s.ink._insWho = n ?? 0; continue
        case 'revdttm': s.ink._insAt = n ?? 0; continue
        case 'revauthdel': s.ink._delWho = n ?? 0; continue
        case 'revdttmdel': s.ink._delAt = n ?? 0; continue
      }
      if (edge && /^br/.test(k) && edgeWord(edge, k, n, env.color)) continue
      const above = f.main && !f.begun && !f.items.length && ABOVE.test(k)
      if (f.main && sectWord(k, n)) { if (above) { if (sectOpen) sects[sects.length - 1] = e.end; if (frames.length === 1) f.mark = f.deep.length === 1 && !f.deep[0].out.length ? e.end : f.mark } continue }
      if (above && frames.length === 1 && f.deep.length === 1 && !f.deep[0].out.length) f.mark = e.end
      if (rowWord(k, n)) continue
      const par = s.par; if (paraWord(par, k, n, env, (x, q) => { edge = x; par['_' + q] = x as never })) continue
      inkWord(s.ink, k, n, env)
    }
    frames.pop()
  }

  const main = newFlow('word/document.xml', root, [], true), s0 = new State(PLAIN, {}); s0.plain(PLAIN)
  walk(root, main, s0); void seen; close(main, s0, root)
  const body = main.deep[0].out.join('') + sectXml(main.rels, sects.length - 1)
  parts.set('word/document.xml', { at: -1, end: text.charCodeAt(root.end - 1) === 0x7d ? root.end - 1 : root.end, root })

  // ---- the Word file

  // The color of the paper: a shape that is as large as the page, and a word that says whether it is shown.
  const paper = groups(root, 'background')[0], dyed = paper && /\{\s*\\sn\s+fillColor\}\s*\{\s*\\sv\s+(\d+)/.exec(text.slice(paper.at, paper.end)), tone = dyed && numOf(root, 'viewbksp') ? [0, 8, 16].map((k) => ((Number(dyed[1]) >> k) & 255).toString(16).padStart(2, '0')).join('').toUpperCase() : ''
  put('word/document.xml', `<w:document ${SPACE}>${tone ? w('background', { color: tone }) : ''}<w:body>${body}</w:body></w:document>`)
  const more = (name: string, type: string, xml: string) => { put(`word/${name}.xml`, xml); types.push(`/word/${name}.xml|${T}${type}+xml`); rel(main.rels, name, name + '.xml') }
  more('styles', 'styles', `<w:styles ${SPACE}>${w('docDefaults', {}, w('rPrDefault', {}, w('rPr', {}, inkXml(ROOT, {}))) + w('pPrDefault', {}, w('pPr', {}, w('widowControl', { val: 0 }))))}${styleXml.join('')}</w:styles>`)
  more('settings', 'settings', `<w:settings ${SPACE}>${tone ? '<w:displayBackgroundShape/>' : ''}${tracking ? '<w:trackRevisions/>' : ''}${w('defaultTabStop', { val: tab ?? 720 })}${even ? '<w:evenAndOddHeaders/>' : ''}${['footnote', 'endnote'].map((k) => (notes[k].length ? w(k + 'Pr', {}, w(k, { id: -1 }) + w(k, { id: 0 })) : '')).join('')}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`)
  if (instances.length) more('numbering', 'numbering', `<w:numbering ${SPACE}>${abstracts.join('')}${instances.join('')}</w:numbering>`)
  // A reply names the last paragraph of what it answers.
  if (ups.size) {
    const code = (id: number) => (0x10000000 + id).toString(16).toUpperCase(), last = (x: string) => { const at = x.lastIndexOf('<w:p'), m = at >= 0 && /^<w:p(?=[ >\/])/.test(x.slice(at)) ? at : Math.max(x.lastIndexOf('<w:p '), x.lastIndexOf('<w:p>')); return m }
    order.forEach((id, i) => { const k = last(comments[i]); if (k >= 0) comments[i] = comments[i].slice(0, k + 4) + ` w14:paraId="${code(id)}"` + comments[i].slice(k + 4) })
    const W15 = 'http://schemas.microsoft.com/office/word/2012/wordml'; put('word/commentsExtended.xml', `<w15:commentsEx xmlns:w15="${W15}">${order.map((id) => `<w15:commentEx w15:paraId="${code(id)}"${ups.has(id) ? ` w15:paraIdParent="${code(ups.get(id)!)}"` : ''} w15:done="0"/>`).join('')}</w15:commentsEx>`)
    types.push(`/word/commentsExtended.xml|${T}commentsExtended+xml`); main.rels.push(`<Relationship Id="rId${main.rels.length + 1}" Type="http://schemas.microsoft.com/office/2011/relationships/commentsExtended" Target="commentsExtended.xml"/>`)
  }
  if (comments.length) { more('comments', 'comments', `<w:comments ${SPACE}>${comments.join('')}</w:comments>`); relsFile('word/comments.xml', commentRels) }
  for (const k of ['footnote', 'endnote']) if (notes[k].length) { const l = (id: number, t: string) => `<w:${k} w:type="${t}" w:id="${id}"><w:p><w:r><w:${t}/></w:r></w:p></w:${k}>`; more(k + 's', k + 's', `<w:${k}s ${SPACE}>${l(-1, 'separator')}${l(0, 'continuationSeparator')}${notes[k].join('')}</w:${k}s>`); relsFile(`word/${k}s.xml`, noteRels[k]) }
  relsFile('word/document.xml', main.rels)
  put('_rels/.rels', `<Relationships xmlns="${NS.rel}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`)
  put('[Content_Types].xml', `<Types xmlns="${NS.ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...exts].map((e) => `<Default Extension="${e}" ContentType="${{ jpg: 'image/jpeg', emf: 'image/x-emf', wmf: 'image/x-wmf' }[e] ?? mime('x.' + e) ?? 'image/' + e}"/>`).join('')}<Override PartName="/word/document.xml" ContentType="${T}document.main+xml"/>${types.map((t) => { const [p, c] = t.split('|'); return `<Override PartName="${p}" ContentType="${c}"/>` }).join('')}</Types>`)
  const docx = zipSync(files, { level: 1 }) as Bytes
  return { text, root, docx, src, rows, parts, sects, tables, styles, nums, fonts: fontNo, colors, said: new Map([...commentIds].map(([k, n]) => [String(n), k])) }
}
