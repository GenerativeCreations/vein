/**
 * PowerPoint 97 files (.ppt, .pps, .pot) as the .pptx the slide editor works on. Such a file is a tree of records;
 * every save adds to its end, and a list says where the newest of each lies. Words keep only what differs from the
 * master, as in the new kind, so each looks up the other's place: master, layout, slide. `pptGone` names what stays behind.
 */
import { strToU8, zipSync } from 'fflate'
import type { Bytes } from './kit'
import { blipBytes, streams } from './legacy'
import { artText, cropped, flag, flips, geometry, isLine, KIND, light, paint, readShape, turned, type Shape } from './oldart'
import { summary } from './olddoc'
import { signOf, signs } from './signs'

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
const ansi = new TextDecoder('windows-1252'), wide = new TextDecoder('utf-16le')
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/', PKG = 'http://schemas.openxmlformats.org/package/2006/'
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const E = (n: number) => Math.round(n * 1587.5)
/** The eight colors of an old scheme, by the names the new kind has for them. */
const TONES = ['bg1', 'tx1', 'bg2', 'tx2', 'accent1', 'accent2', 'hlink', 'folHlink']
const SYSTEM: Record<number, number> = { 1: 0, 5: 0xffffff, 8: 0, 9: 0xffffff, 13: 0x800000, 14: 0xffffff, 15: 0xc0c0c0, 16: 0x808080, 17: 0x808080, 18: 0, 20: 0xffffff }
const AUTO = 'alphaLcPeriod alphaUcPeriod arabicParenR arabicPeriod romanLcParenBoth romanLcParenR romanLcPeriod romanUcPeriod alphaLcParenBoth alphaLcParenR alphaUcParenBoth alphaUcParenR arabicParenBoth arabicPlain romanUcParenBoth romanUcParenR ea1ChsPlain ea1ChsPeriod circleNumDbPlain circleNumWdWhitePlain circleNumWdBlackPlain'.split(' ')
const WARPS = 'textPlain textStop textTriangle textTriangleInverted textChevron textChevronInverted textRingInside textRingOutside textArchUp textArchDown textCircle textButton textArchUpPour textArchDownPour textCirclePour textButtonPour textCurveUp textCurveDown textCascadeUp textCascadeDown textWave1 textWave2 textDoubleWave1 textWave4 textInflate textDeflate textInflateBottom textDeflateBottom textInflateTop textDeflateTop textDeflateInflate textDeflateInflateDeflate textFadeRight textFadeLeft textFadeUp textFadeDown textSlantUp textSlantDown textCanUp textCanDown'.split(' ')
const LAYOUTS: Record<number, [string, string]> = { 0: ['title', 'Title Slide'], 1: ['tx', 'Title and Text'], 2: ['title', 'Title Master'], 7: ['titleOnly', 'Title Only'], 8: ['twoColTx', 'Title and 2-Column Text'], 9: ['twoObj', 'Title and Two Rows'], 10: ['txAndObj', 'Title, Text and Object'], 11: ['txAndTwoObj', 'Title, Text and Two Objects'], 13: ['twoObjAndTx', 'Title, Two Objects and Text'], 14: ['fourObj', 'Title and Four Objects'], 15: ['objOnly', 'Object'], 16: ['blank', 'Blank'], 17: ['vertTitleAndTx', 'Vertical Title and Text'] }
const PH: Record<number, string> = { 13: ' type="title"', 14: ' type="body"', 15: ' type="ctrTitle"', 16: ' type="subTitle"', 17: ' type="title" orient="vert"', 18: ' type="body" orient="vert"', 19: '', 20: ' type="chart"', 21: ' type="tbl"', 22: ' type="clipArt"', 23: ' type="dgm"', 24: ' type="media"', 25: ' orient="vert"', 26: ' type="pic"' }

interface Rec { kind: number; inst: number; at: number; end: number }
interface Txt { kind: number; text: string; style?: Rec; extra: Rec[] }
interface Pf { lvl?: number; al?: number; dot?: boolean; ownFont?: boolean; ownColor?: boolean; ownSize?: boolean; char?: string; font?: number; size?: number; color?: number[]; tall?: number; gap?: number; after?: number; left?: number; first?: number; tab?: number; tabs?: [number, number][]; rtl?: boolean }
interface Cf { b?: boolean; i?: boolean; u?: boolean; shadow?: boolean; emboss?: boolean; font?: number; ea?: number; sym?: number; size?: number; color?: number[]; up?: number; nine?: number }
interface Level { pf: Pf; cf: Cf }
type Kind = 'master' | 'layout' | 'slide' | 'notes'
/** A file being written, with what it is tied to. */
interface Page { kind: Kind; path: string; ties: string[]; words: Txt[]; scheme: number[]; master: Map<number, Shape>; /** How words of a kind look on this master. */ usual(kind: number): Level[]; ids: number; /** What a placeholder is called here, or nothing when it is none. */ ph(s: Shape, p: { id: number; at: number }): string | undefined; /** The kind of words a placeholder passes on. */ passes(ph: string): number; numbers?: Map<number, Nine[]> }
interface Nine { auto?: boolean; type?: number; start?: number }

export function pptToPptx(bytes: Uint8Array, like = 'presentation'): Bytes {
  const all = streams(bytes), own = all.get('PP97_DUALSTORAGE/PowerPoint Document') ? 'PP97_DUALSTORAGE/' : '', b = all.get(own + 'PowerPoint Document')!, user = all.get(own + 'Current User'), pics = all.get(own + 'Pictures')
  if (!b) throw new Error(all.get('PP40') || all.get('PowerPoint 4.0') ? 'This presentation is from a PowerPoint older than 1997. Vein cannot read those yet.' : 'This is not a PowerPoint file, or it is damaged.')
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), none: Rec = { kind: 0, inst: 0, at: 0, end: 0 }
  const inside = (r: Rec | undefined): Rec[] => { const out: Rec[] = []; if (r) for (let o = r.at; o + 8 <= r.end;) { const k = v.getUint16(o + 2, true), n = v.getUint32(o + 4, true); if (o + 8 + n > r.end) break; out.push({ kind: k, inst: v.getUint16(o, true) >> 4, at: o + 8, end: o + 8 + n }); o += 8 + n } return out }
  const rec = (o: number): Rec => (o + 8 > b.length ? none : { kind: v.getUint16(o + 2, true), inst: v.getUint16(o, true) >> 4, at: o + 8, end: Math.min(b.length, o + 8 + v.getUint32(o + 4, true)) }), kid = (r: Rec | undefined, k: number, inst?: number) => inside(r).find((x) => x.kind === k && (inst === undefined || x.inst === inst)), str = (r: Rec | undefined) => (r ? wide.decode(b.subarray(r.at, r.end)).replace(/\0.*$/s, '') : '')

  // ---- where everything lies
  const places = new Map<number, number>(); let main = 0
  if (user && user.length >= 20) {
    const u = new DataView(user.buffer, user.byteOffset, user.byteLength); if (u.getUint32(12, true) === 0xf3d1c4df) throw new Error('This presentation has a password. Vein cannot open those yet.')
    let o = u.getUint32(16, true); for (let turns = 0; o && o + 28 <= b.length && turns < 2000; turns++) { const r = rec(o); if (r.kind !== 4085) break; if (!main) main = v.getUint32(r.at + 16, true); const d = rec(v.getUint32(r.at + 12, true)); for (let q = d.at; q + 4 <= d.end;) { const x = v.getUint32(q, true), id = x & 0xfffff, n = x >>> 20; q += 4; for (let i = 0; i < n && q + 4 <= d.end; i++, q += 4) if (!places.has(id + i)) places.set(id + i, v.getUint32(q, true)) } o = v.getUint32(r.at + 8, true) }
  }
  const at = places.get(main), docu = at !== undefined ? rec(at) : inside({ kind: 0, inst: 0, at: 0, end: b.length }).find((r) => r.kind === 1000); if (!docu || docu.kind !== 1000) throw new Error('This presentation is damaged.')
  const find = (ref: number | undefined) => { const o = places.get(ref ?? -1); return o === undefined ? undefined : rec(o) }
  const size = kid(docu, 1001), W = size ? v.getInt32(size.at, true) : 5760, H = size ? v.getInt32(size.at + 4, true) : 4320, first = size && size.end - size.at >= 34 ? v.getUint16(size.at + 32, true) : 1, bare = size && size.end - size.at >= 38 ? b[size.at + 37] === 1 : false
  const env = kid(docu, 1010), faces = inside(kid(env, 2005)).filter((r) => r.kind === 4023).map((r) => ({ name: wide.decode(b.subarray(r.at, r.at + 64)).split('\0')[0], sign: b[r.at + 64] === 2, set: b[r.at + 64], pitch: b[r.at + 67] }))
  const dgg = kid(kid(docu, 1035), 0xf000), store = kid(dgg, 0xf001), blips = inside(store)
  const blip = (n: number): Uint8Array | null => { const r = blips[n - 1]; if (!r) return null; const o = r.end - r.at >= 36 ? v.getUint32(r.at + 28, true) : -1; return (pics && o >= 0 && o < pics.length ? blipBytes(pics, o) : null) ?? (r.end - r.at > 44 ? blipBytes(b, r.at - 8) : null) }

  // ---- words
  const texts = (list: Rec[]): Txt[] => { const out: Txt[] = []; for (const r of list) { const l = out[out.length - 1]; if (r.kind === 3999) out.push({ kind: v.getUint32(r.at, true), text: '', extra: [] }); else if (r.kind === 4000 || r.kind === 4008) { const s = (r.kind === 4000 ? wide : ansi).decode(b.subarray(r.at, r.end)); if (!l || l.text) out.push({ kind: 4, text: s, extra: [] }); else l.text = s } else if (r.kind === 4001 && l) l.style = r; else if (l) l.extra.push(r) } return out }
  const line: { ref: number; id: number; texts: Txt[] }[] = [], masters = new Map<number, number>(), notes = new Map<number, number>()
  for (const l of inside(docu).filter((r) => r.kind === 4080)) {
    let run: Rec[] = []; const end = () => { if (line.length && run.length) line[line.length - 1].texts = texts(run); run = [] }
    for (const r of inside(l)) { if (r.kind !== 1011) { run.push(r); continue } const ref = v.getUint32(r.at, true), id = v.getUint32(r.at + 12, true); if (l.inst === 0) { end(); line.push({ ref, id, texts: [] }) } else (l.inst === 1 ? masters : notes).set(id, ref) } if (l.inst === 0) end()
  }
  const color = (o: number) => [b[o], b[o + 1], b[o + 2], b[o + 3]]
  const readPf = (o: number): [Pf, number] => {
    const m = v.getUint32(o, true), q: Pf = {}, two = () => { o += 2; return v.getInt16(o - 2, true) }; o += 4
    if (m & 15) { const f = two(); if (m & 1) q.dot = (f & 1) !== 0; if (m & 2) q.ownFont = (f & 2) !== 0; if (m & 4) q.ownColor = (f & 4) !== 0; if (m & 8) q.ownSize = (f & 8) !== 0 }
    if (m & 0x80) q.char = String.fromCharCode(two() & 0xffff); if (m & 0x10) q.font = two(); if (m & 0x40) q.size = two(); if (m & 0x20) { q.color = color(o); o += 4 }
    if (m & 0x800) q.al = two(); if (m & 0x1000) q.tall = two(); if (m & 0x2000) q.gap = two(); if (m & 0x4000) q.after = two(); if (m & 0x100) q.left = two(); if (m & 0x400) q.first = two(); if (m & 0x8000) q.tab = two(); if (m & 0x100000) [q.tabs, o] = readTabs(o)
    if (m & 0x10000) o += 2; if (m & 0xe0000) o += 2; if (m & 0x200000) q.rtl = two() === 1
    return [q, o]
  }
  const readTabs = (o: number): [[number, number][], number] => { const n = v.getUint16(o, true); return [Array.from({ length: Math.min(n, 60) }, (_, i) => [v.getInt16(o + 2 + i * 4, true), v.getUint16(o + 4 + i * 4, true)] as [number, number]), o + 2 + n * 4] }
  const readCf = (o: number): [Cf, number] => {
    const m = v.getUint32(o, true), q: Cf = {}, two = () => { o += 2; return v.getInt16(o - 2, true) }; o += 4
    if (m & 0xffff) { const f = two(); if (m & 1) q.b = (f & 1) !== 0; if (m & 2) q.i = (f & 2) !== 0; if (m & 4) q.u = (f & 4) !== 0; if (m & 16) q.shadow = (f & 16) !== 0; if (m & 512) q.emboss = (f & 512) !== 0; if (m & 0x3c00) q.nine = (f >> 10) & 15 }
    if (m & 0x10000) q.font = two(); if (m & 0x200000) q.ea = two(); if (m & 0x400000) two(); if (m & 0x800000) q.sym = two(); if (m & 0x20000) q.size = two(); if (m & 0x40000) { q.color = color(o); o += 4 } if (m & 0x80000) q.up = two()
    return [q, o]
  }
  /** How words look by their kind, level by level, as a master says it. Centred titles and halves of a page start from titles and points. */
  const readLevels = (list: Rec[]): Map<number, Level[]> => {
    const out = new Map<number, Level[]>(), from = (k: number) => out.get(({ 5: 1, 7: 1, 8: 1, 6: 0 } as Record<number, number>)[k] ?? -1)
    for (const r of [...list].sort((x, y) => x.inst - y.inst)) {
      const l: Level[] = [], base = from(r.inst); let pf: Pf = {}, cf: Cf = {}
      try { let o = r.at + 2; const n = v.getUint16(r.at, true); for (let i = 0; i < Math.min(5, n) && o < r.end; i++) { if (r.inst >= 5) o += 2; const [q, x] = readPf(o), [c, y] = readCf(x); o = y; pf = { ...pf, ...q }; cf = { ...cf, ...c }; l.push({ pf: { ...base?.[i]?.pf, ...pf }, cf: { ...base?.[i]?.cf, ...cf } }) } } catch { /* then what was read */ }
      if (base) for (let i = l.length; i < base.length; i++) l.push(base[i]); out.set(r.inst, l)
    }
    for (const k of [5, 7, 8, 6]) if (!out.has(k) && from(k)) out.set(k, from(k)!)
    return out
  }
  const general = readLevels(inside(env).filter((r) => r.kind === 4003)), SIZES: Record<number, number> = { 0: 44, 6: 44, 1: 32, 5: 32, 7: 28, 8: 24, 2: 12, 4: 18 }
  /** The numbers and the words' own extras that PowerPoint 2000 added. */
  const nines = (r: Rec | undefined): Nine[] => { const out: Nine[] = []; if (r) try { for (let o = r.at; o + 12 <= r.end;) { const m = v.getUint32(o, true), q: Nine = {}; o += 4; if (m & 0x800000) o += 2; if (m & 0x2000000) { q.auto = v.getInt16(o, true) !== 0; o += 2 } if (m & 0x1000000) { q.type = v.getUint16(o, true); q.start = v.getUint16(o + 2, true); o += 4 } const c = v.getUint32(o, true); o += 4; if (c & 0x100000) o += 4; const s = v.getUint32(o, true); o += 4; for (const [bit, n] of [[1, 2], [2, 2], [4, 2], [0x20, 4], [0x40, 2]]) if (s & bit) o += n; if (s & 0x200) { const n = v.getUint32(o, true); o += 4 + n * 4 } out.push(q) } } catch { /* then what was read */ } return out }
  const extras = (r: Rec | undefined, name: string): Rec[] => inside(r).filter((x) => x.kind === 5000).flatMap((x) => inside(x)).filter((x) => x.kind === 5002 && str(kid(x, 4026)) === name).flatMap((x) => inside(kid(x, 5003)))
  const outlineNines = new Map<string, Rec>(); { let key = ''; for (const r of extras(kid(docu, 2000), '___PPT9').filter((x) => x.kind === 4014).flatMap((x) => inside(x))) if (r.kind === 4015) key = v.getUint32(r.at, true) + ':' + v.getUint32(r.at + 4, true); else if (r.kind === 4012 && key) outlineNines.set(key, r) }

  // ---- what is written
  const files: Record<string, Uint8Array> = {}, parts: [string, string][] = [], kinds = new Map<string, string>([['rels', `application/vnd.openxmlformats-package.relationships+xml`], ['xml', 'application/xml']]), had = new Map<number, string>(), slideNo = new Map(line.map((s, i) => [s.id, i + 1]))
  const P = 'application/vnd.openxmlformats-officedocument.presentationml.', put = (path: string, type: string, xml: string, ties: string[]) => { files[path] = strToU8(HEAD + xml); parts.push([path, type]); if (ties.length) files[path.replace(/([^/]+)$/, '_rels/$1.rels')] = strToU8(`${HEAD}<Relationships xmlns="${PKG}relationships">${ties.join('')}</Relationships>`) }
  const tie = (p: { ties: string[] }, type: string, to: string, out = false) => { const body = `Type="${REL}${type}" Target="${esc(to)}"${out ? ' TargetMode="External"' : ''}/>`, was = p.ties.findIndex((x) => x.endsWith(body)); if (was >= 0) return `rId${was + 1}`; p.ties.push(`<Relationship Id="rId${p.ties.length + 1}" ${body}`); return `rId${p.ties.length}` }
  const media = (p: Page, n: number) => { let f = had.get(n); if (!f) { const d = blip(n); if (!d?.length) return ''; const [ext, type] = KIND(d); kinds.set(ext, type); f = `media/image${had.size + 1}.${ext}`; files['ppt/' + f] = d; had.set(n, f) } return tie(p, 'image', '../' + f) }
  /** An 8 by 8 pattern, as the one of the new kind that has as many dots. */
  const pattern = (n: number) => { const d = blip(n); if (!d || d[0] !== 0x42) return 'pct50'; let on = 0; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) on += (d[d.length - 32 + y * 4] >> x) & 1; const part = 100 - (on / 64) * 100; return 'pct' + [5, 10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90].reduce((a, k) => (Math.abs(k - part) < Math.abs(a - part) ? k : a)) }
  const hex = (n: number) => `<a:srgbClr val="${[n & 255, (n >> 8) & 255, (n >> 16) & 255].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()}"/>`
  /** A color of a shape. Some are another one of the same shape, darker or lighter. */
  const inkOf = (s: Shape) => { const ink = (n: number, deep = 0): string => {
    const hi = n >>> 24; if (hi & 0x10 && deep < 3) { const i = n & 255, how = (n >> 8) & 15, by = Math.round((((n >> 16) & 255) / 255) * 1e5), from = ({ 0xf0: 385, 0xf1: 385, 0xf2: 448, 0xf3: 513, 0xf5: 387, 0xf6: 450, 0xf7: 385 } as Record<number, number>)[i], c = from ? ink(s.props.get(from) ?? 0xffffff, deep + 1) : hex(SYSTEM[i] ?? 0); return how === 1 || how === 2 ? c.replace(/^<a:(\w+) ([^>]*)\/>$/, (_, t, a) => `<a:${t} ${a}><a:gamma/><a:${how === 1 ? 'shade' : 'tint'} val="${by}"/><a:invGamma/></a:${t}>`) : c }
    return hi & 8 && !(hi & 0xf0) ? `<a:schemeClr val="${TONES[n & 7]}"/>` : hex(n)
  }; return (n: number) => ink(n) }
  const toneOf = (c: number[] | undefined) => (!c || c[3] === 255 ? '' : c[3] < 8 ? `<a:schemeClr val="${TONES[c[3]]}"/>` : hex(c[0] | (c[1] << 8) | (c[2] << 16)))

  const face = (tag: string, n: number | undefined) => { const f = n === undefined ? undefined : faces[n]; return f?.name ? `<a:${tag} typeface="${esc(f.name)}"${f.sign ? ' pitchFamily="2" charset="2"' : ''}/>` : '' }
  const rPr = (tag: string, c: Cf, more = '', last = '') => { const t = toneOf(c.color); return `<a:${tag}${more}${c.size ? ` sz="${Math.max(100, Math.min(400000, c.size * 100))}"` : ''}${c.b === undefined ? '' : ` b="${+c.b}"`}${c.i === undefined ? '' : ` i="${+c.i}"`}${c.u === undefined ? '' : ` u="${c.u ? 'sng' : 'none'}"`}${c.up === undefined ? '' : ` baseline="${c.up * 1000}"`}>${t && `<a:solidFill>${t}</a:solidFill>`}${c.shadow ? '<a:effectLst><a:outerShdw dist="38100" dir="2700000" algn="tl" rotWithShape="0"><a:srgbClr val="C0C0C0"/></a:outerShdw></a:effectLst>' : c.shadow === false ? '<a:effectLst/>' : ''}${face('latin', c.font)}${face('ea', c.ea)}${face('sym', c.sym)}${last}</a:${tag}>` }
  const gapXml = (tag: string, n: number | undefined) => (n === undefined ? '' : `<a:${tag}>${n >= 0 ? `<a:spcPct val="${n * 1000}"/>` : `<a:spcPts val="${Math.round(-n * 12.5)}"/>`}</a:${tag}>`)
  /** The look of a paragraph. `base` is what it would be without this. */
  const pPr = (tag: string, q: Pf, base: Pf | undefined, last = '', nine?: Nine, lvl = 0) => {
    const all = { ...base, ...q }, dot = all.dot, left = q.left ?? (q.first !== undefined ? base?.left : undefined), firstAt = all.first ?? all.left
    const touched = q.dot !== undefined || q.char !== undefined || q.font !== undefined || q.size !== undefined || q.color !== undefined || q.ownFont !== undefined || q.ownColor !== undefined || q.ownSize !== undefined || nine
    let mark = ''; if (touched) {
      if (!dot && !nine?.auto) mark = '<a:buNone/>'
      else { const c = all.ownColor ? toneOf(all.color) : ''; mark = `${c ? `<a:buClr>${c}</a:buClr>` : q.ownColor === false ? '<a:buClrTx/>' : ''}${all.ownSize && all.size ? (all.size > 0 ? `<a:buSzPct val="${Math.max(25, Math.min(400, all.size)) * 1000}"/>` : `<a:buSzPts val="${-all.size * 100}"/>`) : ''}${all.ownFont && !nine?.auto ? face('buFont', all.font) : q.ownFont === false ? '<a:buFontTx/>' : ''}${nine?.auto ? `<a:buAutoNum type="${AUTO[nine.type ?? 3] ?? 'arabicPeriod'}"${(nine.start ?? 1) > 1 ? ` startAt="${nine.start}"` : ''}/>` : `<a:buChar char="${esc(all.char && all.char > ' ' ? all.char : '•')}"/>`}` }
    }
    const tabs = q.tabs?.length ? `<a:tabLst>${q.tabs.map(([x, k]) => `<a:tab pos="${E(x)}" algn="${['l', 'ctr', 'r', 'dec'][k] ?? 'l'}"/>`).join('')}</a:tabLst>` : ''
    const body = `${gapXml('lnSpc', q.tall)}${gapXml('spcBef', q.gap)}${gapXml('spcAft', q.after)}${mark}${tabs}${last}`, attrs = `${left !== undefined ? ` marL="${Math.max(0, E(left))}" indent="${E((firstAt ?? 0) - left)}"` : ''}${lvl ? ` lvl="${Math.min(8, lvl)}"` : ''}${q.al !== undefined ? ` algn="${['l', 'ctr', 'r', 'just', 'dist', 'thaiDist', 'justLow'][q.al] ?? 'l'}"` : ''}${q.tab ? ` defTabSz="${E(q.tab)}"` : ''}${q.rtl !== undefined ? ` rtl="${+q.rtl}"` : ''}`
    return body || attrs || tag !== 'pPr' ? `<a:${tag}${attrs}>${body}</a:${tag}>` : ''
  }
  const levelsXml = (l: Level[], kind: number, all = false) => (l.length ? l : [{ pf: {}, cf: {} }]).concat(all && l.length ? Array(9 - l.length).fill(l[l.length - 1]) : []).map((x, i) => pPr(`lvl${i + 1}pPr`, { left: 0, first: 0, dot: false, al: 0, ...x.pf }, undefined, rPr('defRPr', { size: SIZES[kind] ?? 18, color: [0, 0, 0, kind === 0 || kind === 6 ? 3 : 1], ...x.cf }))).join('')

  /** Where a click leads. */
  const links = new Map<number, { to: string; spot: string }>(); for (const x of inside(kid(docu, 1033)).filter((r) => r.kind === 4055)) { const a = kid(x, 4051); if (a) links.set(v.getUint32(a.at, true), { to: str(kid(x, 4026, 1)), spot: str(kid(x, 4026, 3)) }) }
  const click = (p: Page, r: Rec | undefined, tag = 'hlinkClick'): string => {
    const a = kid(r, 4083); if (!a) return ''; const act = b[a.at + 8], jump = b[a.at + 10], go = (s: string) => `<a:${tag} r:id="" action="ppaction://hlinkshowjump?jump=${s}"/>`
    if (act === 3) { const j = ['', 'nextslide', 'previousslide', 'firstslide', 'lastslide', 'lastslideviewed', 'endshow'][jump]; return j ? go(j) : '' } if (act !== 4) return ''
    const l = links.get(v.getUint32(a.at + 4, true)); if (!l) return ''; const n = /^(\d+),/.exec(l.spot), to = n && !l.to ? slideNo.get(+n[1]) : undefined
    if (to) return `<a:${tag} r:id="${tie(p, 'slide', `../slides/slide${to}.xml`)}" action="ppaction://hlinksldjump"/>`
    const url = l.to + (l.spot && !n ? '#' + l.spot : ''); return url ? `<a:${tag} r:id="${tie(p, 'hyperlink', /[\\ ]/.test(url) ? encodeURI(url.replace(/\\/g, '/')) : url, true)}"/>` : ''
  }

  /** The paragraphs of a text, and the levels its ruler sets. */
  const say = (p: Page, t: Txt, nine: Nine[], base: Level[], more: Partial<Record<'ftr' | 'dt', string>> = {}): string => {
    const text = t.text, n = text.length + 1, pars: { to: number; pf: Pf; lvl: number }[] = [], runs: { to: number; cf: Cf; nine: number }[] = [], r = t.style
    if (r) try {
      let o = r.at, sum = 0; while (sum < n && o + 10 <= r.end) { const len = v.getUint32(o, true), lvl = v.getUint16(o + 4, true), [q, z] = readPf(o + 6); o = z; sum += len; pars.push({ to: sum, pf: q, lvl: Math.min(4, lvl) }) }
      sum = 0; let block = 0, last = -1; while (sum < n && o + 8 <= r.end) { const len = v.getUint32(o, true), [q, z] = readCf(o + 4); o = z; sum += len; const k = q.nine ?? (last <= 0 || last === 15 ? 0 : -1); if (k >= 0) { if (k < last) block++; last = k } runs.push({ to: sum, cf: q, nine: k < 0 ? -1 : k + block * 16 }) /* Nought is not written out. */ }
    } catch { /* then what was read */ }
    const marks = new Map<number, string>(), cuts = new Set(runs.map((x) => x.to)), ties: { from: number; to: number; xml: string }[] = []
    for (const [i, x] of t.extra.entries()) {
      const pos = x.end - x.at >= 4 ? v.getUint32(x.at, true) : 0
      if (x.kind === 4056) marks.set(pos, 'slidenum'); else if (x.kind === 4087) marks.set(pos, 'datetime' + (b[x.at + 4] + 1)); else if (x.kind === 4088) marks.set(pos, 'dt'); else if (x.kind === 4090) marks.set(pos, 'ftr'); else if (x.kind === 4089) marks.set(pos, 'hdr')
      else if (x.kind === 4082 && x.inst === 0 && t.extra[i + 1]?.kind === 4063) { const a = v.getUint32(t.extra[i + 1].at, true), z = v.getUint32(t.extra[i + 1].at + 4, true), xml = click(p, x); if (xml && z > a) { ties.push({ from: a, to: z, xml }); cuts.add(a); cuts.add(z) } }
    }
    for (const m of marks.keys()) { cuts.add(m); cuts.add(m + 1) }
    let from = 0, out = ''
    for (const s of text.replace(/\r$/, '').split('\r')) {
      const par = pars.find((x) => from < x.to) ?? pars[pars.length - 1], end = from + s.length, runAt = (i: number) => runs.find((x) => i < x.to) ?? runs[runs.length - 1], lvl = par?.lvl ?? 0, num = nine[runAt(from)?.nine ?? -1]; let line = ''
      const at = [from, ...[...cuts].filter((c) => c > from && c < end).sort((x, y) => x - y), end]
      for (let i = 0; i < at.length - 1; i++) {
        if (at[i] === at[i + 1]) continue; let x = text.slice(at[i], at[i + 1]), cf = runAt(at[i])?.cf ?? {}; const odd = [cf.font, cf.sym].map((k) => faces[k ?? -1]?.name ?? '').find(signs), far = (c: string) => c >= '\uf000' && c < '\uf100'; if (odd && (signs(faces[cf.font ?? -1]?.name ?? '') || [...x].some(far))) { /* Signs of a font few have become signs of their own. */ const own = signs(faces[cf.font ?? -1]?.name ?? ''); x = [...x].map((c) => (c > ' ' && (own || far(c)) ? signOf(odd, c) : c)).join(''); cf = { ...cf, font: own ? undefined : cf.font, sym: undefined } } const link = ties.find((l) => at[i] >= l.from && at[i] < l.to)?.xml ?? '', look = rPr('rPr', cf, '', link), m = marks.get(at[i])
        if (m === 'ftr' || m === 'dt' || m === 'hdr') { const w = m === 'hdr' ? '' : more[m] ?? ''; if (w) line += `<a:r>${look}<a:t>${esc(w)}</a:t></a:r>`; continue }
        if (m) { line += `<a:fld id="{00000000-0000-4000-8000-${String(at[i]).padStart(12, '0')}}" type="${m}">${look}<a:t>${m === 'slidenum' ? '‹#›' : new Date().toLocaleDateString()}</a:t></a:fld>`; continue }
        x.split('\x0b').forEach((w, k) => { if (k) line += `<a:br>${look}</a:br>`; if (w) line += `<a:r>${look}<a:t>${esc(w)}</a:t></a:r>` })
      }
      const tail = runAt(end)?.cf; out += `<a:p>${pPr('pPr', par?.pf ?? {}, base[lvl]?.pf, '', num?.auto ? num : undefined, lvl)}${line}${tail && Object.keys(tail).length ? rPr('endParaRPr', tail) : ''}</a:p>`; from = end + 1
    }
    return out || '<a:p/>'
  }
  const ruler = (t: Txt): { pf: Pf }[] => {
    const r = t.extra.find((x) => x.kind === 4006), out: { pf: Pf }[] = []; if (!r) return out; try { const m = v.getUint32(r.at, true); let o = r.at + 4; const all: Pf = {}; if (m & 2) o += 2; if (m & 1) { all.tab = v.getInt16(o, true); o += 2 } if (m & 4) [all.tabs, o] = readTabs(o)
      for (let i = 0; i < 5; i++) { const q: Pf = { ...all }; if (m & (8 << i)) { q.left = v.getInt16(o, true); o += 2 } if (m & (256 << i)) { q.first = v.getInt16(o, true); o += 2 } out.push({ pf: q }) } } catch { /* then what was read */ } return out
  }

  // ---- shapes
  const group = (g: Rec): Shape[] => { const l: Shape[] = []; for (const r of inside(g)) { if (r.kind === 0xf004) l.push(readShape(b, r.at, r.end)); else if (r.kind === 0xf003) { const k = group(r), top = k.shift(); if (top) { top.kids = k; l.push(top) } } } return l }
  const shapesOf = (r: Rec | undefined): { list: Shape[]; back?: Shape; rules?: Rec } => { const dg = kid(kid(r, 1036), 0xf002), g = kid(dg, 0xf003), bg = kid(dg, 0xf004); return { list: g ? group(g).slice(1) : [], back: bg ? readShape(b, bg.at, bg.end) : undefined } }
  /** What a shape does not say comes from the one on the master it belongs to. What the presentation has for new shapes does not count: PowerPoint writes it out into each. */
  const full = (s: Shape, ...under: (Shape | undefined)[]): Shape => { const o: Shape = { ...s, props: new Map(s.props), more: new Map(s.more) }; for (const u of under) if (u) for (const [k, x] of u.props) { const was = o.props.get(k); if (was === undefined) { o.props.set(k, x); const m = u.more.get(k); if (m) o.more.set(k, m) } else if ((k & 63) === 63) { const on = was >>> 16; o.props.set(k, (x & ~(on | (on << 16))) | was) } } return o }
  const anchor = (s: Shape): number[] | null => { const r = s.rest.find((x) => x.kind === 0xf010); if (!r) return s.child ?? null; const four = r.end - r.at >= 16, n = [0, 1, 2, 3].map((i) => (four ? v.getInt32(r.at + i * 4, true) : v.getInt16(r.at + i * 2, true))); return [n[1], n[0], n[2], n[3]] }
  const dataOf = (s: Shape) => s.rest.find((x) => x.kind === 0xf011) as Rec | undefined
  const holder = (s: Shape): { id: number; at: number } | undefined => { const r = kid(dataOf(s), 3011); return r && { id: b[r.at + 4], at: v.getInt32(r.at, true) } }
  const wordsOf = (s: Shape, p: Page): { t: Txt; nine: Nine[] }[] => {
    const tb = s.rest.find((x) => x.kind === 0xf00d) as Rec | undefined; if (!tb) return []; const l = inside(tb), ref = l.find((r) => r.kind === 3998), own = texts(l), nine = nines(extras(dataOf(s), '___PPT9').find((x) => x.kind === 4012))
    if (!ref) return own.map((t) => ({ t, nine })); const i = v.getUint32(ref.at, true), t = p.words[i]; if (!t) return []; const late = l.filter((r) => /^(4006|4056|4082|4063|4087|4088|4089|4090)$/.test(String(r.kind)))
    return [{ t: { ...t, style: own[0]?.style ?? t.style, extra: [...t.extra, ...late] }, nine: nine.length ? nine : p.numbers?.get(t.kind) ?? [] }]
  }
  const shade = (s: Shape, ink: (n: number) => string) => { if (!flag(s, 575, 2, false)) return ''; const p = s.props, x = p.get(517) ?? 25400, y = p.get(518) ?? 25400, a = p.get(516); return `<a:effectLst><a:outerShdw${p.get(540) ? ` blurRad="${p.get(540)}"` : ''} dist="${Math.round(Math.hypot(x, y))}" dir="${Math.round(((((Math.atan2(y, x) * 180) / Math.PI) % 360) + 360) % 360 * 60000)}" algn="ctr" rotWithShape="0">${ink(p.get(513) ?? 0x808080).replace(/^<a:(\w+) ([^>]*)\/>$/, (m, t, q) => (a === undefined || a === 65536 ? m : `<a:${t} ${q}><a:alpha val="${Math.round((a / 65536) * 1e5)}"/></a:${t}>`))}</a:outerShdw></a:effectLst>` }
  const look = (s: Shape, p: Page, ownOnly = false) => {
    const ink = inkOf(s), fills = (s.props.get(447) ?? 0) & 0x100000, lines = (s.props.get(511) ?? 0) & 0x80000, plain = s.kind === 75, xml = paint(s, ink, flag(s, 447, 16, !plain), flag(s, 511, 8, !plain), (n) => media(p, n), pattern), cut = xml.indexOf('<a:ln'), fill = xml.slice(0, cut), ln = xml.slice(cut)
    return ownOnly ? `${fills && (s.props.has(385) || !flag(s, 447, 16, true)) ? fill : ''}${lines && (s.props.has(448) || !flag(s, 511, 8, true)) ? ln : ''}${shade(s, ink)}` : fill + ln + shade(s, ink)
  }
  const bodyPr = (s: Shape, own: boolean, turned = '') => {
    const q = s.props, side = (k: number, n: string, d: number) => { const x = q.get(k); return x === undefined ? (own ? '' : ` ${n}="${d}"`) : ` ${n}="${x}"` }, an = q.get(135), flow = q.get(136)
    return `<a:bodyPr${turned}${flow ? ({ 1: ' vert="eaVert"', 2: ' vert="vert270"', 3: ' vert="vert"', 4: ' vert="eaVert"', 5: ' vert="wordArtVert"' } as Record<number, string>)[flow] ?? '' : ''}${q.has(133) || !own ? ` wrap="${q.get(133) === 2 ? 'none' : 'square'}"` : ''}${side(129, 'lIns', 91440)}${side(130, 'tIns', 45720)}${side(131, 'rIns', 91440)}${side(132, 'bIns', 45720)}${an !== undefined ? ` anchor="${['t', 'ctr', 'b', 't', 'ctr', 'b', 't', 'b', 't', 'b'][an] ?? 't'}"${an >= 3 && an <= 5 || an > 7 ? ' anchorCtr="1"' : ''}` : ''}>${flag(s, 191, 2, false) ? '<a:spAutoFit/>' : ''}</a:bodyPr>`
  }
  const nameOf = (s: Shape, id: number, d: string) => { const r = s.more.get(896), t = s.more.get(897); return `<p:cNvPr id="${id}" name="${esc(r ? wide.decode(r).replace(/\0.*$/s, '') : '') || `${d} ${id}`}"${t ? ` descr="${esc(wide.decode(t).replace(/\0.*$/s, ''))}"` : ''}` }
  const KEEP: Record<number, string> = { 7: 'dt', 8: 'sldNum', 9: 'ftr', 10: 'hdr' }

  function draw(s0: Shape, p: Page, place?: (b: number[]) => number[]): string {
    if (s0.flags & 8) return ''; const ph0 = holder(s0), ph = ph0 && p.ph(s0, ph0), mine = s0, s = ph !== undefined ? s0 : full(s0, p.master.get(s0.props.get(769) ?? -1)), raw = anchor(s0), box = raw && place ? place(raw) : raw, id = ++p.ids
    let [x, y, X, Y] = box ?? [0, 0, 0, 0]; if (X < x) [x, X] = [X, x]; if (Y < y) [y, Y] = [Y, y]
    const turn = turned(s), lie = ((turn % 180) + 180) % 180; if (lie >= 45 && lie < 135 && box) { const cx = (x + X) / 2, cy = (y + Y) / 2, a = (X - x) / 2, c = (Y - y) / 2; x = cx - c; X = cx + c; y = cy - a; Y = cy + a }
    const rot = Math.round((((turn % 360) + 360) % 360) * 60000), frame = (more = '') => (box ? `<a:xfrm${rot ? ` rot="${rot}"` : ''}${flips(s)}><a:off x="${E(x)}" y="${E(y)}"/><a:ext cx="${E(X - x)}" cy="${E(Y - y)}"/>${more}</a:xfrm>` : '')
    const shapeXml = geometry(s, X - x, Y - y), upright = s.kind === 8 && !(s.flags & 0x80) ? ' rot="10800000"' : ''
    const press = click(p, inside(dataOf(s0)).find((r) => r.kind === 4082 && r.inst === 0)), over = click(p, inside(dataOf(s0)).find((r) => r.kind === 4082 && r.inst === 1), 'hlinkHover'), named = (d: string) => { const t = nameOf(s, id, d), hide = flag(s, 959, 2, false) ? ' hidden="1"' : ''; return press || over ? `${t}${hide}>${press}${over}</p:cNvPr>` : `${t}${hide}/>` }
    if (s.kids) {
      if (!box) return ''; if ((s.props.get(927) ?? 0) & 1) { const t = table(s, p, [x, y, X, Y], id); if (t) return t }
      // What is in it counts in a measure of its own, which can be far too fine for the new kind. So everything is put where it really is.
      const g = s.group ?? [x, y, X, Y], kx = (X - x) / (g[2] - g[0] || 1), ky = (Y - y) / (g[3] - g[1] || 1), at = (b: number[]) => [x + (b[0] - g[0]) * kx, y + (b[1] - g[1]) * ky, x + (b[2] - g[0]) * kx, y + (b[3] - g[1]) * ky]
      return `<p:grpSp><p:nvGrpSpPr>${named('Group')}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${frame(`<a:chOff x="${E(x)}" y="${E(y)}"/><a:chExt cx="${E(X - x)}" cy="${E(Y - y)}"/>`)}</p:grpSpPr>${s.kids.map((k) => draw(k, p, at)).join('')}</p:grpSp>`
    }
    if (!box && ph === undefined) return ''
    const pib = s.props.get(260), image = pib ? media(p, pib) : '', said = wordsOf(s0, p)
    if (image && !said.some((w) => w.t.text)) return `<p:pic><p:nvPicPr>${named('Picture')}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr>${ph !== undefined ? `<p:ph${ph}/>` : ''}</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${image}">${light(s.props)}</a:blip>${cropped(s.props)}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${frame()}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${s.props.has(447) || s.props.has(511) ? look(full({ ...s, kind: 75 }), p) : ''}</p:spPr></p:pic>`
    if (isLine(s) && ph === undefined && !said.length) return X === x && Y === y ? '' : `<p:cxnSp><p:nvCxnSpPr>${named('Line')}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${frame()}${shapeXml}${look(s, p)}</p:spPr></p:cxnSp>`
    const art = artText(s)
    if (art && ph === undefined) {
      const ink = inkOf(s), paintXml = paint(s, ink, flag(s, 447, 16, true), flag(s, 511, 8, true), (n) => media(p, n), pattern), cut = paintXml.indexOf('<a:ln'), f = s.more.get(197), bits = s.props.get(255) ?? 0, points = Math.max(8, Math.min(400, Math.round(((Y - y) / 8 / art.split(/[\r\n]+/).length) * 0.8)))
      return `<p:sp><p:nvSpPr>${named('WordArt')}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${frame()}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" fromWordArt="1"><a:prstTxWarp prst="${WARPS[s.kind - 136]}"><a:avLst/></a:prstTxWarp></a:bodyPr><a:lstStyle/>${art.split(/\r\n?|\n/).map((w) => `<a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="${points * 100}"${bits & 32 ? ' b="1"' : ''}${bits & 16 ? ' i="1"' : ''}>${paintXml.slice(cut)}${paintXml.slice(0, cut)}${shade(s, ink)}${f ? `<a:latin typeface="${esc(wide.decode(f).replace(/\0.*$/s, ''))}"/>` : ''}</a:rPr><a:t>${esc(w)}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`
    }
    const w = said[0], passes = ph !== undefined ? p.passes(ph) : 4, kind = w?.t.kind ?? passes, own = ph !== undefined && p.kind !== 'master', foot = ph0 && KEEP[ph0.id]
    const rules = w ? ruler(w.t) : [], usual = p.usual(kind), base = usual.map((l, i) => ({ ...l, pf: { ...l.pf, ...rules[i]?.pf } })), foreign = ph === undefined ? kind !== 4 && kind !== 2 : kind !== passes && !foot
    const list = foreign && usual.length ? levelsXml(base, kind) : foot && p.kind !== 'slide' && w ? levelsXml([{ pf: {}, cf: { size: 14 } }], 4) : rules.map((q, i) => (q.pf.left !== undefined || q.pf.first !== undefined || q.pf.tabs || q.pf.tab ? pPr(`lvl${i + 1}pPr`, q.pf, usual[i]?.pf) : '')).join('')
    const empty = !said.some((q) => q.t.text), body = w || ph !== undefined ? `<p:txBody>${bodyPr(s, own, upright)}<a:lstStyle>${list}</a:lstStyle>${said.length && !(empty && p.kind !== 'slide') ? said.map((q) => say(p, q.t, q.nine, base)).join('') : '<a:p/>'}</p:txBody>` : `<p:txBody>${bodyPr(s, false)}<a:lstStyle/><a:p/></p:txBody>`
    const shape = own ? `${frame()}${s.kind > 1 && s.kind !== 202 ? shapeXml : ''}${look(mine, p, true)}` : `${frame()}${shapeXml}${look(s, p)}`
    return `<p:sp><p:nvSpPr>${named(ph !== undefined ? 'Placeholder' : s.kind === 202 ? 'Text' : 'Shape')}<p:cNvSpPr${s.kind === 202 && ph === undefined ? ' txBox="1"' : ''}>${ph !== undefined ? '<a:spLocks noGrp="1"/>' : ''}</p:cNvSpPr><p:nvPr>${ph !== undefined ? `<p:ph${ph}/>` : ''}</p:nvPr></p:nvSpPr><p:spPr>${shape}</p:spPr>${body}</p:sp>`
  }
  /** Tables are groups of boxes and lines there. Here they become tables again. */
  function table(s: Shape, p: Page, [x, y, X, Y]: number[], id: number): string {
    const g = s.group ?? [x, y, X, Y], kx = (X - x) / (g[2] - g[0] || 1), ky = (Y - y) / (g[3] - g[1] || 1), flat = s.kids!.filter((k) => !k.kids && k.child).map((k) => { const c = k.child!; return { s: k, line: isLine(k), x: Math.min(c[0], c[2]), y: Math.min(c[1], c[3]), X: Math.max(c[0], c[2]), Y: Math.max(c[1], c[3]) } }), cells = flat.filter((c) => !c.line && c.X > c.x && c.Y > c.y), edges = flat.filter((c) => c.line)
    const near = (l: number[]) => { const o: number[] = []; for (const n of [...l].sort((a, c) => a - c)) if (!o.length || n - o[o.length - 1] > 3) o.push(n); return o }, xs = near(cells.flatMap((c) => [c.x, c.X])), ys = near(cells.flatMap((c) => [c.y, c.Y])), ix = (l: number[], n: number) => l.reduce((a, q, i) => (Math.abs(q - n) < Math.abs(l[a] - n) ? i : a), 0)
    if (xs.length < 2 || ys.length < 2 || xs.length * ys.length > 4000) return ''
    const grid: string[][] = ys.slice(1).map(() => xs.slice(1).map(() => '')), side = (tag: string, up: boolean, at: number, mid: number) => { const e = edges.find((q) => (up ? Math.abs(q.x - at) <= 3 && q.X - q.x <= 3 && q.y <= mid && q.Y >= mid : Math.abs(q.y - at) <= 3 && q.Y - q.y <= 3 && q.x <= mid && q.X >= mid)); if (!e) return ''; const xml = paint(e.s, inkOf(e.s), false, flag(e.s, 511, 8, true), () => ''); return xml.slice(xml.indexOf('<a:ln')).replace(/^<a:ln/, '<a:' + tag).replace(/<\/a:ln>$/, `</a:${tag}>`) }
    for (const c of cells) {
      const a = ix(xs, c.x), z = Math.max(a + 1, ix(xs, c.X)), t = ix(ys, c.y), d = Math.max(t + 1, ix(ys, c.Y)), q = c.s.props, said = wordsOf(c.s, p), mx = (c.x + xs[a + 1]) / 2, my = (c.y + ys[t + 1]) / 2, xml = paint(c.s, inkOf(c.s), flag(c.s, 447, 16, false), false, (n) => media(p, n), pattern), an = q.get(135) ?? 0, w = said[0]
      const rules = w ? ruler(w.t) : [], list = w && w.t.kind !== 4 ? levelsXml(p.usual(w.t.kind), w.t.kind) : rules.map((r, i) => (r.pf.left !== undefined || r.pf.first !== undefined ? pPr(`lvl${i + 1}pPr`, r.pf, undefined) : '')).join('')
      for (let r = t; r < d; r++) for (let k = a; k < z; k++) if (grid[r]?.[k] === '') grid[r][k] = r === t && k === a ? `<a:tc${z - a > 1 ? ` gridSpan="${z - a}"` : ''}${d - t > 1 ? ` rowSpan="${d - t}"` : ''}><a:txBody><a:bodyPr/><a:lstStyle>${list}</a:lstStyle>${said.map((o) => say(p, o.t, o.nine, p.usual(o.t.kind))).join('') || '<a:p/>'}</a:txBody><a:tcPr marL="${q.get(129) ?? 91440}" marR="${q.get(131) ?? 91440}" marT="${q.get(130) ?? 45720}" marB="${q.get(132) ?? 45720}"${an ? ` anchor="${['t', 'ctr', 'b', 't', 'ctr', 'b'][an] ?? 't'}"` : ''}>${side('lnL', true, c.x, my)}${side('lnR', true, c.X, my)}${side('lnT', false, c.y, mx)}${side('lnB', false, c.Y, mx)}${xml.slice(0, xml.indexOf('<a:ln'))}</a:tcPr></a:tc>` : `<a:tc${k > a ? ' hMerge="1"' : ''}${r > t ? ' vMerge="1"' : ''}><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>`
    }
    const none = '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>'
    return `<p:graphicFrame><p:nvGraphicFramePr>${nameOf(s, id, 'Table')}/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${E(x)}" y="${E(y)}"/><a:ext cx="${E(X - x)}" cy="${E(Y - y)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>${xs.slice(1).map((q, i) => `<a:gridCol w="${E((q - xs[i]) * kx)}"/>`).join('')}</a:tblGrid>${grid.map((r, i) => `<a:tr h="${E((ys[i + 1] - ys[i]) * ky)}">${r.map((c) => c || none).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
  }
  const ground = (back: Shape | undefined, p: Page): string => { if (!back) return ''; const xml = paint(back, inkOf(back), flag(back, 447, 16, true), false, (n) => media(p, n), pattern); return `<p:bg><p:bgPr>${xml.slice(0, xml.indexOf('<a:ln'))}<a:effectLst/></p:bgPr></p:bg>` }
  const tree = (bg: string, body: string, name = '') => `<p:cSld${name ? ` name="${esc(name)}"` : ''}>${bg}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${body}</p:spTree></p:cSld>`

  // ---- masters and layouts
  const schemeOf = (r: Rec | undefined): number[] | undefined => { const c = kid(r, 2032, 1); return c && c.end - c.at >= 32 ? [...b.subarray(c.at, c.at + 32)] : undefined }, PLAIN = [255, 255, 255, 0, 0, 0, 0, 0, 128, 128, 128, 0, 0, 0, 0, 0, 187, 224, 227, 0, 51, 51, 153, 0, 0, 153, 153, 0, 153, 204, 0, 0]
  const atomOf = (r: Rec | undefined) => { const a = kid(r, 1007); return a && a.end - a.at >= 22 ? { geom: v.getUint32(a.at, true), master: v.getUint32(a.at + 12, true), notes: v.getUint32(a.at + 16, true), flags: v.getUint16(a.at + 20, true) } : { geom: 16, master: 0, notes: 0, flags: 7 } }
  interface Master { n: number; page: Page; rec?: Rec; levels: Map<number, Level[]>; list: Shape[]; layouts: { id: number; n: number }[]; byId: Map<number, Shape>; xml: () => string; feet: Map<number, Shape> }
  interface Layout { n: number; page: Page; feet: Map<number, Shape>; kinds: Map<string, number>; idx: Map<number, string>; master: Master; byId: Map<number, Shape> }
  const made = new Map<string, Master>(), layouts = new Map<string, Layout>(); let nId = 2147483647, nLayout = 0
  const mapOf = (l: Shape[]) => { const m = new Map<number, Shape>(), go = (s: Shape) => { m.set(s.id, s); s.kids?.forEach(go) }; l.forEach(go); return m }
  const themeXml = (c: number[], lv: Map<number, Level[]>) => { const at = (i: number) => `<a:srgbClr val="${[0, 1, 2].map((k) => c[i * 4 + k].toString(16).padStart(2, '0')).join('').toUpperCase()}"/>`, font = (k: number) => esc(faces[lv.get(k)?.[0]?.cf.font ?? lv.get(4)?.[0]?.cf.font ?? 0]?.name || 'Arial'), ln = '<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>', fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    return `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Design"><a:themeElements><a:clrScheme name="Design"><a:dk1>${at(1)}</a:dk1><a:lt1>${at(0)}</a:lt1><a:dk2>${at(3)}</a:dk2><a:lt2>${at(2)}</a:lt2><a:accent1>${at(4)}</a:accent1><a:accent2>${at(5)}</a:accent2><a:accent3>${at(2)}</a:accent3><a:accent4>${at(3)}</a:accent4><a:accent5>${at(6)}</a:accent5><a:accent6>${at(7)}</a:accent6><a:hlink>${at(6)}</a:hlink><a:folHlink>${at(7)}</a:folHlink></a:clrScheme><a:fontScheme name="Design"><a:majorFont><a:latin typeface="${font(0)}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${font(1)}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Design"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${ln.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>` }
  const masterPh = (q: { id: number }): string | undefined => ({ 1: ' type="title"', 2: ' type="body" idx="1"', 3: ' type="ctrTitle"', 4: ' type="subTitle" idx="1"', 7: ' type="dt" sz="half" idx="2"', 8: ' type="sldNum" sz="quarter" idx="4"', 9: ' type="ftr" sz="quarter" idx="3"' } as Record<number, string>)[q.id], passes = (ph: string) => (/"title"/.test(ph) ? 0 : /"ctrTitle"/.test(ph) ? 6 : /"subTitle"/.test(ph) ? 5 : /"(dt|ftr|sldNum)"/.test(ph) ? 4 : 1)
  const feetOf = (l: Shape[]) => new Map(l.flatMap((s) => { const q = holder(s); return q && KEEP[q.id] ? [[q.id, s] as [number, Shape]] : [] }))
  const masterOf = (r: Rec | undefined, scheme: number[]): Master => {
    const key = (r?.at ?? 0) + ':' + scheme.join(), was = made.get(key); if (was) return was; const levels = readLevels(inside(r).filter((x) => x.kind === 4003)), { list, back } = shapesOf(r), n = made.size + 1, usual = (k: number) => levels.get(k) ?? general.get(k) ?? general.get(4) ?? []; for (const [k, l] of general) if (!levels.has(k)) levels.set(k, l)
    const page: Page = { kind: 'master', path: '', ties: [], words: [], scheme, master: new Map(), usual, ids: 1, ph: (_, q) => masterPh(q), passes }, m: Master = { n, page, rec: r, levels, list, layouts: [], byId: mapOf(list), feet: feetOf(list), xml: () => '' }
    const id = ++nId, body = ground(back, page), shapes = list.map((s) => draw(s, page)).join('')
    m.xml = () => `<p:sldMaster ${NS}>${tree(body || '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>', shapes)}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${m.layouts.map((l) => `<p:sldLayoutId id="${l.id}" r:id="${tie(page, 'slideLayout', `../slideLayouts/slideLayout${l.n}.xml`)}"/>`).join('')}</p:sldLayoutIdLst><p:hf/><p:txStyles><p:titleStyle>${levelsXml(usual(0), 0, true)}</p:titleStyle><p:bodyStyle>${levelsXml(usual(1), 1, true)}</p:bodyStyle><p:otherStyle>${levelsXml(general.get(4) ?? [], 4, true)}</p:otherStyle></p:txStyles></p:sldMaster>`.replace('<p:hf/>', '')
    tie(page, 'theme', `../theme/theme${n}.xml`); put(`ppt/theme/theme${n}.xml`, 'application/vnd.openxmlformats-officedocument.theme+xml', themeXml(scheme, levels), []); made.set(key, m); ids.set(m, id); return m
  }
  const ids = new Map<Master, number>()
  /** The layout for a slide: what stands on it, in which order, and the title master when it has one. */
  const layoutOf = (m: Master, top: Rec | undefined, geom: number, holders: { s: Shape; id: number; at: number; kind: number }[]): Layout => {
    const own = top ? shapesOf(top) : undefined, key = [m.n, top?.at ?? 0, geom, ...holders.map((q) => `${q.id}.${q.kind}`)].join('|'), was = layouts.get(key); if (was) return was
    const flags = top ? atomOf(top).flags : 0, idx = new Map<number, string>(), kinds = new Map<string, number>(), page: Page = { kind: 'layout', path: '', ties: [], words: [], scheme: m.page.scheme, master: m.byId, usual: m.page.usual, ids: 1, ph: (_, q) => masterPh(q), passes }, [type, name] = LAYOUTS[geom] ?? ['', 'Layout'], n = ++nLayout, near = own ? own.list.filter((s) => holder(s)) : [], used = new Set<number>()
    let shapes = own ? own.list.filter((s) => !holder(s)).map((s) => draw(s, page)).join('') : '', k = 0
    for (const q of holders) {
      const ph = (PH[q.id] ?? '') + (/^(13|15|17)$/.test(String(q.id)) ? '' : ` idx="${++k}"`); idx.set(q.at, ph); kinds.set(ph, q.kind)
      const from = near.find((s) => { const h = holder(s)!; return !used.has(s.id) && ((q.id === 15 || q.id === 13) ? h.id === 3 || h.id === 1 : q.id === 16 || q.id === 14 ? h.id === 4 || h.id === 2 : false) }); if (from) used.add(from.id)
      const box = anchor(from ?? q.s), only = !from && ((q.id === 13) || (holders.filter((o) => !/^(13|15|17)$/.test(String(o.id))).length === 1 && q.id === 14)), base = m.page.usual(q.kind), i = ++page.ids, text = /title/i.test(ph) ? 'Click to add a title' : 'Click to add text', same = q.kind === (/title"/i.test(ph) ? 0 : 1)
      shapes += `<p:sp><p:nvSpPr><p:cNvPr id="${i}" name="${/itle/.test(ph) ? 'Title' : 'Content'} ${i}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${ph}/></p:nvPr></p:nvSpPr><p:spPr>${only || !box ? '' : `<a:xfrm><a:off x="${E(Math.min(box[0], box[2]))}" y="${E(Math.min(box[1], box[3]))}"/><a:ext cx="${E(Math.abs(box[2] - box[0]))}" cy="${E(Math.abs(box[3] - box[1]))}"/></a:xfrm>`}${from ? look(from, page, true) : ''}</p:spPr><p:txBody>${from ? bodyPr(from, true) : '<a:bodyPr/>'}<a:lstStyle>${same ? '' : levelsXml(base, q.kind)}</a:lstStyle><a:p><a:r><a:rPr/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`
    }
    const feet = new Map([...m.feet, ...feetOf(near)]); for (const s of feetOf(near).values()) shapes += draw(s, page); for (const id of [7, 9, 8]) if (m.feet.has(id) && !feetOf(near).has(id)) { const i = ++page.ids; shapes += `<p:sp><p:nvSpPr><p:cNvPr id="${i}" name="Placeholder ${i}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${masterPh({ id })}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${id === 8 ? '<a:p><a:fld id="{00000000-0000-4000-8000-000000000008}" type="slidenum"><a:rPr/><a:t>‹#›</a:t></a:fld></a:p>' : '<a:p/>'}</p:txBody></p:sp>` }
    tie(page, 'slideMaster', `../slideMasters/slideMaster${m.n}.xml`); const bg = own && !(flags & 4) ? ground(own.back, page) : ''
    put(`ppt/slideLayouts/slideLayout${n}.xml`, P + 'slideLayout+xml', `<p:sldLayout ${NS}${own && !(flags & 1) ? ' showMasterSp="0"' : ''}${type ? ` type="${type}"` : ''} preserve="1">${tree(bg, shapes, name)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`, page.ties)
    m.layouts.push({ id: ++nId, n }); const l: Layout = { n, page, feet, kinds, idx, master: m, byId: own ? new Map([...m.byId, ...mapOf(own.list)]) : m.byId }; layouts.set(key, l); return l
  }

  // ---- slides
  const feetWords = (r: Rec | undefined) => { const a = kid(r, 4058); if (!a) return undefined; const f = v.getUint16(a.at + 2, true); return { date: (f & 1) !== 0, today: (f & 2) !== 0, fmt: v.getInt16(a.at, true), num: (f & 8) !== 0, foot: (f & 32) !== 0, dateText: str(kid(r, 4026, 0)), footText: str(kid(r, 4026, 2)) } }
  const usualFeet = feetWords(inside(docu).find((r) => r.kind === 4057 && r.inst === 3)), deck = { ties: [] as string[] }, sld: string[] = [], writers = new Map<string, number>(), remarks = new Map<number, string>(); let nNote = 0, noteMaster = false
  const notePh = (q: { id: number }): string | undefined => (q.id === 11 ? ' type="sldImg"' : q.id === 12 ? ' type="body" idx="1"' : undefined)
  const shows = line.slice(0, 5000)
  for (const [i, s] of shows.entries()) {
    const r = find(s.ref), a = atomOf(r), over = find(masters.get(a.master)), title = over?.kind === 1006 ? over : undefined, main = title ? find(masters.get(atomOf(title).master)) ?? find([...masters.values()].find((x) => find(x)?.kind === 1016)) : over ?? find([...masters.values()].find((x) => find(x)?.kind === 1016))
    const scheme = (!(a.flags & 2) && schemeOf(r)) || (title && !(atomOf(title).flags & 2) && schemeOf(title)) || schemeOf(main) || schemeOf(r) || PLAIN, m = masterOf(main, scheme), { list, back } = shapesOf(r), flat = (l: Shape[]): Shape[] => l.flatMap((x) => [x, ...flat(x.kids ?? [])])
    const page: Page = { kind: 'slide', path: '', ties: [], words: s.texts, scheme, master: m.byId, usual: m.page.usual, ids: 1, ph: () => undefined, passes }
    page.numbers = new Map(s.texts.flatMap((t) => { const q = outlineNines.get(`${s.id}:${t.kind}`); return q ? [[t.kind, nines(q)] as [number, Nine[]]] : [] }))
    const holders = flat(list).flatMap((x) => { const h = holder(x); return h && PH[h.id] !== undefined ? [{ s: x, ...h, kind: wordsOf(x, page)[0]?.t.kind ?? ({ 13: 0, 15: 6, 16: 5, 17: 0 } as Record<number, number>)[h.id] ?? 1 }] : [] }).sort((x, y) => x.at - y.at), lay = layoutOf(m, title, a.geom, holders)
    page.master = lay.byId; page.ph = (_, q) => (PH[q.id] !== undefined ? lay.idx.get(q.at) : masterPh(q)); page.passes = (ph) => lay.kinds.get(ph) ?? passes(ph)
    tie(page, 'slideLayout', `../slideLayouts/slideLayout${lay.n}.xml`); let body = ''; for (const x of list) try { body += draw(x, page) } catch (e) { console.warn('shape', e) }
    const feet = feetWords(kid(r, 4057)) ?? usualFeet, seen = new Set(flat(list).map((x) => holder(x)?.id)); if (feet && a.flags & 1 && !(bare && a.geom === 0)) for (const [id, on] of [[7, feet.date], [9, feet.foot], [8, feet.num]] as [number, boolean][]) {
      const q = lay.feet.get(id); if (!on || !q || seen.has(id) || (id === 7 && !feet.today && !feet.dateText) || (id === 9 && !feet.footText)) continue; const n = ++page.ids, words = wordsOf(q, page)[0], today = `<a:fld id="{00000000-0000-4000-8000-000000000007}" type="datetime${feet.fmt + 1}"><a:rPr/><a:t>${esc(new Date().toLocaleDateString())}</a:t></a:fld>`
      const text = id === 8 ? (words ? say(page, { ...words.t, style: undefined }, [], []) : '<a:p/>') : id === 7 ? `<a:p>${feet.today ? today : feet.dateText ? `<a:r><a:rPr/><a:t>${esc(feet.dateText)}</a:t></a:r>` : ''}</a:p>` : `<a:p>${feet.footText ? `<a:r><a:rPr/><a:t>${esc(feet.footText)}</a:t></a:r>` : ''}</a:p>`
      body += `<p:sp><p:nvSpPr><p:cNvPr id="${n}" name="Placeholder ${n}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${masterPh({ id })}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${text}</p:txBody></p:sp>`
    }
    const path = `ppt/slides/slide${i + 1}.xml`, show = kid(r, 1017), flags = show ? v.getUint16(show.at + 10, true) : 0
    // What is said about it, and what others said.
    const note = find(notes.get(a.notes)); if (note) { const inNote: Page = { kind: 'notes', path: '', ties: [], words: [], scheme, master: new Map(), usual: () => general.get(2) ?? [], ids: 1, ph: (_, q) => notePh(q), passes: () => 2 }, l = shapesOf(note).list.filter((x) => { const h = holder(x); return h && notePh(h) }), said = l.some((x) => holder(x)!.id === 12 && wordsOf(x, inNote).some((w) => w.t.text.trim()))
      if (said) { noteMaster = true; nNote++; const xml = l.map((x) => (holder(x)!.id === 11 ? `<p:sp><p:nvSpPr><p:cNvPr id="${++inNote.ids}" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>` : draw({ ...x, props: new Map(), rest: x.rest.filter((q) => q.kind !== 0xf010), child: undefined }, inNote))).join(''); tie(inNote, 'notesMaster', '../notesMasters/notesMaster1.xml'); tie(inNote, 'slide', `../slides/slide${i + 1}.xml`); put(`ppt/notesSlides/notesSlide${nNote}.xml`, P + 'notesSlide+xml', `<p:notes ${NS}>${tree('', xml)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`, inNote.ties); tie(page, 'notesSlide', `../notesSlides/notesSlide${nNote}.xml`) } }
    const said = extras(r, '___PPT10').filter((x) => x.kind === 12000).flatMap((x) => { const q = kid(x, 12001); if (!q) return []; const who = str(kid(x, 4026, 0)) || 'Unknown', short = str(kid(x, 4026, 2)), key = who + '\0' + short; if (!writers.has(key)) writers.set(key, writers.size); const d = Array.from({ length: 7 }, (_, k) => v.getUint16(q.at + 4 + k * 2, true)), two = (n: number) => String(n).padStart(2, '0'); return [`<p:cm authorId="${writers.get(key)}" dt="${d[0]}-${two(d[1])}-${two(d[3])}T${two(d[4])}:${two(d[5])}:${two(d[6])}.000" idx="${v.getUint32(q.at, true)}"><p:pos x="${v.getInt32(q.at + 20, true)}" y="${v.getInt32(q.at + 24, true)}"/><p:text>${esc(str(kid(x, 4026, 1)))}</p:text></p:cm>`] })
    if (said.length) { remarks.set(i, ''); put(`ppt/comments/comment${i + 1}.xml`, P + 'comments+xml', `<p:cmLst ${NS}>${said.join('')}</p:cmLst>`, []); tie(page, 'comments', `../comments/comment${i + 1}.xml`) }
    put(path, P + 'slide+xml', `<p:sld ${NS}${flags & 4 ? ' show="0"' : ''}${a.flags & 1 ? '' : ' showMasterSp="0"'}>${tree(a.flags & 4 ? '' : ground(back, page), body)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${show ? change(show, flags) : ''}</p:sld>`, page.ties)
    sld.push(`<p:sldId id="${Math.max(256, s.id) }" r:id="@${i + 1}"/>`)
  }
  if (!made.size) masterOf(find([...masters.values()][0]), schemeOf(find([...masters.values()][0])) ?? PLAIN)
  // So that new slides have the usual ones to choose from.
  { const m = [...made.values()][0], have = new Set([...layouts.keys()].filter((k) => k.startsWith(m.n + '|')).map((k) => k.split('|')[2])), fake = (x: number, y: number, X: number, Y: number): Shape => ({ kind: 1, id: 0, flags: 0, props: new Map(), more: new Map(), order: 0, rest: [], child: [x, y, X, Y] }), body = m.list.find((s) => holder(s)?.id === 2), t = m.list.find((s) => holder(s)?.id === 1), B = (body && anchor(body)) ?? [W * 0.05, H * 0.27, W * 0.95, H * 0.9], T = (t && anchor(t)) ?? [W * 0.05, H * 0.06, W * 0.95, H * 0.2], half = (B[0] + B[2]) / 2, gap = W * 0.01, top = { s: fake(T[0], T[1], T[2], T[3]), id: 13, at: 0, kind: 0 }
    if (!have.has('0')) layoutOf(m, find([...masters.values()].find((x) => find(x)?.kind === 1006 && atomOf(find(x)).master !== 0)), 0, [{ s: fake(W * 0.075, H * 0.31, W * 0.925, H * 0.52), id: 15, at: 0, kind: 6 }, { s: fake(W * 0.15, H * 0.57, W * 0.85, H * 0.82), id: 16, at: 1, kind: 5 }])
    if (!have.has('1')) layoutOf(m, undefined, 1, [top, { s: fake(B[0], B[1], B[2], B[3]), id: 14, at: 1, kind: 1 }]); if (!have.has('8')) layoutOf(m, undefined, 8, [top, { s: fake(B[0], B[1], half - gap, B[3]), id: 14, at: 1, kind: 7 }, { s: fake(half + gap, B[1], B[2], B[3]), id: 14, at: 2, kind: 7 }]); if (!have.has('7')) layoutOf(m, undefined, 7, [top]); if (!have.has('16')) layoutOf(m, undefined, 16, []) }
  /** How one slide follows the other. */
  function change(r: Rec, flags: number): string {
    const time = v.getInt32(r.at, true), dir = b[r.at + 8], kind = b[r.at + 9], speed = ['slow', 'med', 'fast'][b[r.at + 12]] ?? 'fast', four = ['l', 'u', 'r', 'd', 'lu', 'ru', 'ld', 'rd'][dir] ?? 'l', hv = dir ? 'vert' : 'horz'
    const x = ({ 0: dir ? '<p:cut thruBlk="1"/>' : flags & 0x400 || kind ? '<p:cut/>' : '', 1: '<p:random/>', 2: `<p:blinds dir="${dir ? 'horz' : 'vert'}"/>`, 3: `<p:checker dir="${hv}"/>`, 4: `<p:cover dir="${four}"/>`, 5: '<p:dissolve/>', 6: '<p:fade thruBlk="1"/>', 7: `<p:pull dir="${four}"/>`, 8: `<p:randomBar dir="${hv}"/>`, 9: `<p:strips dir="${/../.test(four) ? four : 'lu'}"/>`, 10: `<p:wipe dir="${four[0]}"/>`, 11: `<p:zoom dir="${dir ? 'in' : 'out'}"/>`, 13: `<p:split orient="${dir < 2 ? 'horz' : 'vert'}" dir="${dir & 1 ? 'in' : 'out'}"/>`, 17: '<p:diamond/>', 18: '<p:plus/>', 19: '<p:wedge/>', 20: `<p:push dir="${four[0]}"/>`, 21: `<p:comb dir="${hv}"/>`, 22: '<p:newsflash/>', 23: '<p:fade/>', 26: `<p:wheel spokes="${dir || 4}"/>`, 27: '<p:circle/>' } as Record<number, string>)[kind] ?? ''
    return x || flags & 0x400 ? `<p:transition spd="${speed}"${flags & 1 ? '' : ' advClick="0"'}${flags & 0x400 ? ` advTm="${Math.max(0, time)}"` : ''}>${x}</p:transition>` : ''
  }

  // ---- the presentation itself
  for (const m of made.values()) { const xml = m.xml(); put(`ppt/slideMasters/slideMaster${m.n}.xml`, P + 'slideMaster+xml', xml, m.page.ties) }
  const mine = [...made.values()].map((m) => `<p:sldMasterId id="${ids.get(m)}" r:id="${tie(deck, 'slideMaster', `slideMasters/slideMaster${m.n}.xml`)}"/>`).join(''), slidesXml = sld.map((s, i) => s.replace(`@${i + 1}`, tie(deck, 'slide', `slides/slide${i + 1}.xml`))).join(''); let noteXml = ''
  if (noteMaster) { const n = made.size + 1, p = { ties: [] as string[] }, ph = (id: number, name: string, t: string, [x, y, w, h]: number[], body: string) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${t}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>${body}</p:sp>`; tie(p, 'theme', `../theme/theme${n}.xml`); put(`ppt/theme/theme${n}.xml`, 'application/vnd.openxmlformats-officedocument.theme+xml', themeXml(PLAIN, general), [])
    put('ppt/notesMasters/notesMaster1.xml', P + 'notesMaster+xml', `<p:notesMaster ${NS}>${tree('<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>', ph(2, 'Slide', 'type="sldImg" idx="2"', [1143000, 685800, 4572000, 3429000], '') + ph(3, 'Notes', 'type="body" sz="quarter" idx="3"', [685800, 4343400, 5486400, 4114800], '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>'))}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:notesStyle>${levelsXml(general.get(2) ?? [], 2, true)}</p:notesStyle></p:notesMaster>`, p.ties); noteXml = `<p:notesMasterIdLst><p:notesMasterId r:id="${tie(deck, 'notesMaster', 'notesMasters/notesMaster1.xml')}"/></p:notesMasterIdLst>` }
  tie(deck, 'theme', 'theme/theme1.xml'); if (writers.size) { put('ppt/commentAuthors.xml', P + 'commentAuthors+xml', `<p:cmAuthorLst ${NS}>${[...writers].map(([k, i]) => { const [who, short] = k.split('\0'); return `<p:cmAuthor id="${i}" name="${esc(who)}" initials="${esc(short || who[0])}" lastIdx="1" clrIdx="${i}"/>` }).join('')}</p:cmAuthorLst>`, []); tie(deck, 'commentAuthors', 'commentAuthors.xml') }
  put('ppt/presProps.xml', P + 'presProps+xml', `<p:presentationPr ${NS}/>`, []); tie(deck, 'presProps', 'presProps.xml')
  put('ppt/presentation.xml', P + like + '.main+xml', `<p:presentation ${NS}${first !== 1 ? ` firstSlideNum="${first}"` : ''}${bare ? ' showSpecialPlsOnTitleSld="0"' : ''} saveSubsetFonts="1"><p:sldMasterIdLst>${mine}</p:sldMasterIdLst>${noteXml}${slidesXml ? `<p:sldIdLst>${slidesXml}</p:sldIdLst>` : ''}<p:sldSz cx="${E(W)}" cy="${E(H)}"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle>${levelsXml(general.get(4) ?? [], 4, true)}</p:defaultTextStyle></p:presentation>`, deck.ties)
  const about = summary(all), tag = (n: string, s?: string) => (s ? `<${n}>${esc(s)}</${n}>` : ''); files['docProps/core.xml'] = strToU8(`${HEAD}<cp:coreProperties xmlns:cp="${PKG}metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">${tag('dc:title', about[2])}${tag('dc:subject', about[3])}${tag('dc:creator', about[4])}${tag('cp:keywords', about[5])}${tag('dc:description', about[6])}</cp:coreProperties>`)
  parts.push(['docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'])
  files['_rels/.rels'] = strToU8(`${HEAD}<Relationships xmlns="${PKG}relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="${PKG}relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`)
  const types = strToU8(`${HEAD}<Types xmlns="${PKG}content-types">${[...kinds].map(([e, k]) => `<Default Extension="${e}" ContentType="${k}"/>`).join('')}${parts.map(([p, k]) => `<Override PartName="/${p}" ContentType="${k}"/>`).join('')}</Types>`)
  return zipSync({ '[Content_Types].xml': types, ...files }) as Bytes
}

/** What stays behind in the old file. */
export function pptGone(bytes: Uint8Array): string[] {
  const all = streams(bytes), b = all.get('PowerPoint Document'), out: string[] = []; if (!b) return out
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), seen = new Set<number>(), go = (at: number, end: number, deep: number) => { for (let o = at; o + 8 <= end;) { const k = v.getUint16(o + 2, true), n = v.getUint32(o + 4, true); if (o + 8 + n > end) break; seen.add(k); if (k === 1023 && o + 16 <= end && !(v.getUint16(o, true) & 15)) seen.add(-1); if ((v.getUint16(o, true) & 15) === 15 && deep < 12) go(o + 8, o + 8 + n, deep + 1); o += 8 + n } }; go(0, b.length, 0)
  if (seen.has(1023)) out.push('macros'); if (seen.has(4081) || seen.has(0xf144)) out.push('animations'); if (seen.has(4044) || seen.has(4049) || seen.has(2022)) out.push('objects of other programs inside it (their pictures come along)'); if (seen.has(4100) || seen.has(4101) || seen.has(4102) || seen.has(4110) || seen.has(4111) || seen.has(4112)) out.push('sounds and films')
  return out
}
