/**
 * How letters and paragraphs look, in one set of words between Rich Text and Word. What is not said is off.
 * Colors are six digits, fonts are names, and lengths are twentieths of a point, as in both kinds of file.
 */
import { att, kid, kids } from './ooxml'
import { w } from './odf'

export type Look = Record<string, string | number | undefined>
/** As a piece of a file says it: `null` turns something off that was on. */
export type Part = Record<string, string | number | null>
/** A font or a color in what is being written. It becomes a number when all of them are known. */
export const ref = (kind: 'f' | 'c', v: string) => `\u0001${kind}:${v}\u0002`

// ---- names for the same things

const ULS: [string, string][] = [['ul', 'single'], ['uldb', 'double'], ['uld', 'dotted'], ['uldash', 'dash'], ['uldashd', 'dotDash'], ['uldashdd', 'dotDotDash'], ['ulth', 'thick'], ['ulw', 'words'], ['ulwave', 'wave'], ['ulhwave', 'wavyHeavy'], ['ululdbwave', 'wavyDouble'], ['ulthd', 'dottedHeavy'], ['ulthdash', 'dashedHeavy'], ['ulthdashd', 'dashDotHeavy'], ['ulthdashdd', 'dashDotDotHeavy'], ['ulldash', 'dashLong'], ['ulthldash', 'dashLongHeavy']]
const UL = new Map(ULS), ULW = new Map(ULS.map(([a, b]) => [b, a]))
const EDGES: [string, string][] = [['brdrs', 'single'], ['brdrdb', 'double'], ['brdrdot', 'dotted'], ['brdrdash', 'dashed'], ['brdrdashsm', 'dashSmallGap'], ['brdrdashd', 'dotDash'], ['brdrdashdd', 'dotDotDash'], ['brdrtriple', 'triple'], ['brdrtnthsg', 'thinThickSmallGap'], ['brdrthtnsg', 'thickThinSmallGap'], ['brdrtnthtnsg', 'thinThickThinSmallGap'], ['brdrtnthmg', 'thinThickMediumGap'], ['brdrthtnmg', 'thickThinMediumGap'], ['brdrtnthtnmg', 'thinThickThinMediumGap'], ['brdrtnthlg', 'thinThickLargeGap'], ['brdrthtnlg', 'thickThinLargeGap'], ['brdrtnthtnlg', 'thinThickThinLargeGap'], ['brdrwavy', 'wave'], ['brdrwavydb', 'doubleWave'], ['brdrdashdotstr', 'dashDotStroked'], ['brdremboss', 'threeDEmboss'], ['brdrengrave', 'threeDEngrave'], ['brdroutset', 'outset'], ['brdrinset', 'inset'], ['brdrth', 'thick'], ['brdrhair', 'single']]
const EDGE = new Map(EDGES), EDGEW = new Map(EDGES.slice().reverse().map(([a, b]) => [b, a]))
export const HILITE: Record<string, string> = { black: '000000', blue: '0000FF', cyan: '00FFFF', green: '00FF00', magenta: 'FF00FF', red: 'FF0000', yellow: 'FFFF00', white: 'FFFFFF', darkBlue: '000080', darkCyan: '008080', darkGreen: '008000', darkMagenta: '800080', darkRed: '800000', darkYellow: '808000', darkGray: '808080', lightGray: 'C0C0C0' }
const HL = new Map(Object.entries(HILITE).map(([k, v]) => [v, k]))
const GROUNDS: [string, string][] = [['horiz', 'thinHorzStripe'], ['vert', 'thinVertStripe'], ['fdiag', 'thinReverseDiagStripe'], ['bdiag', 'thinDiagStripe'], ['cross', 'thinHorzCross'], ['dcross', 'thinDiagCross'], ['dkhoriz', 'horzStripe'], ['dkvert', 'vertStripe'], ['dkfdiag', 'reverseDiagStripe'], ['dkbdiag', 'diagStripe'], ['dkcross', 'horzCross'], ['dkdcross', 'diagCross']]
const GROUND = new Map(GROUNDS), GROUNDW = new Map(GROUNDS.map(([a, b]) => [b, a]))
const LANGS = '1025 ar-SA 1026 bg-BG 1027 ca-ES 1028 zh-TW 1029 cs-CZ 1030 da-DK 1031 de-DE 1032 el-GR 1033 en-US 1034 es-ES_tradnl 1035 fi-FI 1036 fr-FR 1037 he-IL 1038 hu-HU 1039 is-IS 1040 it-IT 1041 ja-JP 1042 ko-KR 1043 nl-NL 1044 nb-NO 1045 pl-PL 1046 pt-BR 1048 ro-RO 1049 ru-RU 1050 hr-HR 1051 sk-SK 1052 sq-AL 1053 sv-SE 1054 th-TH 1055 tr-TR 1056 ur-PK 1057 id-ID 1058 uk-UA 1059 be-BY 1060 sl-SI 1061 et-EE 1062 lv-LV 1063 lt-LT 1065 fa-IR 1066 vi-VN 1069 eu-ES 1071 mk-MK 1078 af-ZA 1081 hi-IN 1086 ms-MY 1106 cy-GB 1110 gl-ES 2052 zh-CN 2055 de-CH 2057 en-GB 2058 es-MX 2060 fr-BE 2064 it-CH 2067 nl-BE 2068 nn-NO 2070 pt-PT 3076 zh-HK 3079 de-AT 3081 en-AU 3082 es-ES 3084 fr-CA 3098 sr-Cyrl-CS 4100 zh-SG 4105 en-CA 4108 fr-CH 5129 en-NZ 6153 en-IE 7177 en-ZA 11274 es-AR 16393 en-IN 1024 x-none'.split(' ')
const LANG = new Map(LANGS.flatMap((v, i) => (i % 2 ? [] : [[Number(v), LANGS[i + 1]] as const]))), LANGW = new Map([...LANG].map(([a, b]) => [b.toLowerCase(), a]))
const EMS: Record<string, string> = { accdot: 'dot', acccomma: 'comma', acccircle: 'circle', accunderdot: 'underDot' }
const ON: Record<string, string> = { b: 'b', i: 'i', ab: 'bc', ai: 'ic', outl: 'outl', shad: 'shad', embo: 'embo', impr: 'impr', v: 'v', caps: 'caps', scaps: 'scaps', strike: 'st', striked: 'dst', webhidden: 'webv', noproof: 'noproof' }
const ONX: [string, string][] = [['b', 'b'], ['bc', 'bCs'], ['i', 'i'], ['ic', 'iCs'], ['caps', 'caps'], ['scaps', 'smallCaps'], ['st', 'strike'], ['dst', 'dstrike'], ['outl', 'outline'], ['shad', 'shadow'], ['embo', 'emboss'], ['impr', 'imprint'], ['noproof', 'noProof'], ['v', 'vanish'], ['webv', 'webHidden'], ['rtl', 'rtl']]
const WORDOF = Object.fromEntries(Object.entries(ON).map(([a, b]) => [b, a]))

// ---- lines

/** A line while its words are being read. */
export interface Edge { style?: string; w?: number; space?: number; color?: string | null; shadow?: boolean }
export function edgeWord(e: Edge, word: string, n: number | null, color: (n: number) => string | null): boolean {
  const s = EDGE.get(word); if (s) { e.style = s; if (word === 'brdrhair') e.w ??= 1; return true }
  if (word === 'brdrw') e.w = n ?? 0; else if (word === 'brsp') e.space = n ?? 0; else if (word === 'brdrcf') e.color = color(n ?? 0); else if (word === 'brdrsh') e.shadow = true; else if (word === 'brdrnone' || word === 'brdrnil' || word === 'brdrtbl') e.style = 'nil'; else return word === 'brdrframe'
  return true
}
/** A line as one word: its kind, eighths of a point, points of room, color. */
export const edgeIs = (e: Edge | undefined): string | undefined => { if (!e || (!e.style && !e.w)) return undefined; if (e.style === 'nil' || (e.w === 0 && e.style)) return 'nil'; const thick = e.style === 'thick'; return [thick ? 'single' : e.style ?? 'single', Math.max(2, Math.round((e.w ?? 15) * 0.4 * (thick ? 2 : 1))), Math.round((e.space ?? 0) / 20), e.color ?? 'auto', ...(e.shadow ? ['s'] : [])].join() }
export const edgeXml = (n: string, v: string | undefined) => { if (!v || v === 'nil') return w(n, { val: 'nil' }); const [val, sz, space, color, shadow] = v.split(','); return w(n, { val, sz, space, color, shadow: shadow ? 1 : null }) }
export const edgeOf = (e: Element | null): string | undefined => { if (!e) return undefined; const v = att(e, 'val') ?? 'single'; return /^(nil|none)$/.test(v) ? 'nil' : [v === 'thick' ? 'single' : v, Math.round(Number(att(e, 'sz') ?? 4)) * (v === 'thick' ? 1 : 1), att(e, 'space') ?? 0, hex(att(e, 'color')) ?? 'auto', ...(/^(1|true|on)$/.test(att(e, 'shadow') ?? '') ? ['s'] : [])].join() }
export const edgeWords = (v: string | undefined): string => { if (!v || v === 'nil') return '\\brdrnil'; const [val, sz, space, color, shadow] = v.split(','), word = EDGEW.get(val) ?? 'brdrs', wide = Math.round(Number(sz) * 2.5); return `\\${word}${shadow ? '\\brdrsh' : ''}\\brdrw${Math.min(255, wide)}${Number(space) ? `\\brsp${Number(space) * 20}` : ''}${color !== 'auto' ? `\\brdrcf${ref('c', color)}` : ''}` }
export const hex = (v: string | null | undefined): string | null => (v && /^[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : null)

// ---- ground

const PCT = [5, 10, 12, 15, 20, 25, 30, 35, 37, 40, 45, 50, 55, 60, 62, 65, 70, 75, 80, 85, 87, 90, 95], more = (p: number) => (/^(12|37|62|87)$/.test(String(p)) ? p * 100 + 50 : p * 100)
/** The ground behind something as one word: its pattern, the color of that, and the color under it. */
export function groundIs(o: Look, n: string, c: string, b: string, kind: string): string | undefined {
  const p = Number(o[n] ?? 0), name = o[kind] as string | undefined, fore = o[c] as string | undefined, back = o[b] as string | undefined
  if (name) return [name, fore ?? 'auto', back ?? 'auto'].join()
  if (p >= 10000) return ['solid', fore ?? 'auto', back ?? 'auto'].join()
  if (p > 0) return [`pct${PCT.reduce((a, x) => (Math.abs(more(x) - p) < Math.abs(more(a) - p) ? x : a))}`, fore ?? 'auto', back ?? 'auto'].join()
  return back && back !== 'auto' ? ['clear', 'auto', back].join() : undefined
}
export const groundXml = (v: string) => { const [val, color, fill] = v.split(','); return w('shd', { val, color, fill }) }
export function groundOf(e: Element | null): string | undefined {
  if (!e) return undefined
  const v = att(e, 'val') ?? 'clear', f = hex(att(e, 'fill')), c = hex(att(e, 'color'))
  return v === 'nil' || (v === 'clear' && !f) ? undefined : [v, v === 'clear' ? 'auto' : c ?? 'auto', f ?? 'auto'].join()
}
export function groundWords(v: string, pre: string, words: [string, string, string]): string {
  const [val, c, f] = v.split(','), g = GROUNDW.get(val), p = val === 'solid' ? 10000 : /^pct/.test(val) ? more(Number(val.slice(3))) : 0, [n, fore, back] = words
  return `${g ? `\\${pre}bg${g}` : `\\${n}${p}`}${c !== 'auto' ? `\\${fore}${ref('c', c)}` : ''}${f !== 'auto' ? `\\${back}${ref('c', f)}` : ''}`
}
export const groundWord = (o: Look, pre: string, kind: string, word: string): boolean => { const g = word.startsWith(pre + 'bg') ? GROUND.get(word.slice(pre.length + 2)) : undefined; if (g) o[kind] = g; return !!g }

// ---- letters

export interface Env { font(n: number): { name: string; page: string } | undefined; color(n: number): string | null }
/** One word about letters. Names that begin with a line are only for reading. */
export function inkWord(c: Look, word: string, n: number | null, env: Env): boolean {
  const key = ON[word], set = (k: string, v: string | number | null | undefined) => { if (v === null || v === undefined) delete c[k]; else c[k] = v }
  if (key) { if (n === 0) { if (/^[bi]c$/.test(key)) c[key] = 0; else delete c[key] } else c[key] = 1; return true }
  const u = UL.get(word); if (u) { set('ul', n === 0 ? null : u); return true }
  switch (word) {
    case 'f': { const f = env.font(n ?? 0); if (f) { c.f = f.name; c._page = f.page } return true }
    case 'af': { const f = env.font(n ?? 0); if (!f) return true; if (c._w === 'lo') { c.f = f.name; c._page = f.page } else if (c._w === 'db') { c.fe = f.name; c._pageE = f.page } else if (c._w !== 'hi') c.fc = f.name; return true }
    case 'fs': c.fs = n && n > 0 ? n : 24; return true
    case 'afs': c.fsc = n && n > 0 ? n : 24; return true
    case 'loch': c._w = 'lo'; return true
    case 'hich': c._w = 'hi'; return true
    case 'dbch': c._w = 'db'; return true
    case 'rtlch': case 'ltrch': delete c._w; if (word === 'rtlch') c._rtl = 1; else delete c._rtl; return true
    case 'fcs': return true
    case 'ulnone': delete c.ul; return true
    case 'ulc': set('ulc', env.color(n ?? 0)); return true
    case 'cf': set('color', env.color(n ?? 0)); return true
    case 'highlight': { const h = n ? env.color(n) ?? '000000' : null, name = h && HL.get(h); delete c.hl; delete c._hl; if (name) c.hl = name; else if (h) c._hl = h; return true }
    case 'cb': set('_cb', n ? env.color(n) : null); return true
    case 'chcbpat': set('_back', n ? env.color(n) : null); return true
    case 'chcfpat': set('_fore', env.color(n ?? 0)); return true
    case 'chshdng': set('_pct', n); return true
    case 'super': case 'sub': set('va', n === 0 ? null : word); return true
    case 'nosupersub': delete c.va; return true
    case 'up': case 'dn': set('up', n === 0 ? null : (word === 'up' ? 1 : -1) * (n ?? 6)); return true
    case 'expnd': set('sp', n ? n * 5 : null); return true
    case 'expndtw': set('sp', n || null); return true
    case 'kerning': set('kern', n || null); return true
    case 'charscalex': set('scale', n && n !== 100 ? n : null); return true
    case 'lang': set('lang', LANG.get(n ?? 0)); return true
    case 'langnp': if (c.lang === 'x-none' || c.lang === undefined) set('lang', LANG.get(n ?? 0)); return true
    case 'accnone': delete c.em; return true
    case 'langfe': case 'langfenp': case 'alang': case 'insrsid': case 'charrsid': case 'cgrid': case 'animtext': case 'g': case 'gcw': case 'gridtbl': case 'nosectexpand': case 'nosnaplinegrid': return true
  }
  if (EMS[word]) { c.em = EMS[word]; return true }
  return groundWord(c, 'ch', '_kind', word)
}
/** What a state of reading looks like, with everything said. */
export function inkIs(c: Look): Look {
  const o: Look = {}, rtl = !!c._rtl
  for (const k in c) if (k[0] !== '_') o[k] = c[k]
  for (const [a, b] of [['f', 'fc'], ['fs', 'fsc'], ['b', 'bc'], ['i', 'ic']]) { const x = c[a], y = c[b]; o[a] = rtl ? y ?? x : x; o[b] = rtl ? x : y ?? x; if (!o[a]) delete o[a]; if (!o[b]) delete o[b] }
  o.fe ??= o.f; if (rtl) o.rtl = 1
  const shd = groundIs({ _back: c._back ?? c._cb ?? c._hl, _fore: c._fore, _pct: c._pct, _kind: c._kind }, '_pct', '_fore', '_back', '_kind'); if (shd) o.shd = shd
  const b = edgeIs(c._edge as unknown as Edge); if (b && b !== 'nil') o.brd = b
  return o
}

const RPR = 'rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof vanish webHidden color spacing w kern position sz szCs highlight u bdr shd vertAlign rtl cs em lang'.split(' ')
const PPR = 'pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens bidi snapToGrid spacing ind contextualSpacing jc textAlignment outlineLvl rPr sectPr'.split(' ')
const inOrder = (o: Record<string, string>, by: string[]) => by.map((k) => o[k] ?? '').join('')
export const pOrder = (o: Record<string, string>) => inOrder(o, PPR)

/** What a run says in a Word file, when it stands on something that looks like `base`. */
export function inkXml(o: Look, base: Look, first: Record<string, string> = {}): string {
  const x: Record<string, string> = { ...first }, ne = (k: string) => o[k] !== base[k]
  if (ne('f') || ne('fe') || ne('fc')) x.rFonts = w('rFonts', { ascii: ne('f') ? o.f ?? 'Times New Roman' : null, hAnsi: ne('f') ? o.f ?? 'Times New Roman' : null, eastAsia: ne('fe') ? o.fe ?? 'Times New Roman' : null, cs: ne('fc') ? o.fc ?? 'Times New Roman' : null })
  for (const [k, n] of ONX) if (ne(k)) x[n] = w(n, o[k] ? {} : { val: 0 })
  if (ne('fs')) x.sz = w('sz', { val: o.fs ?? 24 })
  if (ne('fsc')) x.szCs = w('szCs', { val: o.fsc ?? 24 })
  if (ne('color')) x.color = w('color', { val: o.color ?? 'auto' })
  if (ne('sp')) x.spacing = w('spacing', { val: o.sp ?? 0 })
  if (ne('scale')) x.w = w('w', { val: o.scale ?? 100 })
  if (ne('kern')) x.kern = w('kern', { val: o.kern ?? 0 })
  if (ne('up')) x.position = w('position', { val: o.up ?? 0 })
  if (ne('hl')) x.highlight = w('highlight', { val: o.hl ?? 'none' })
  if (ne('ul') || ne('ulc')) x.u = w('u', { val: o.ul ?? 'none', color: o.ul && o.ulc ? o.ulc : null })
  if (ne('brd')) x.bdr = edgeXml('bdr', o.brd as string | undefined)
  if (ne('shd')) x.shd = o.shd ? groundXml(String(o.shd)) : w('shd', { val: 'clear', color: 'auto', fill: 'auto' })
  if (ne('va')) x.vertAlign = w('vertAlign', { val: o.va === 'super' ? 'superscript' : o.va === 'sub' ? 'subscript' : 'baseline' })
  if (ne('em')) x.em = w('em', { val: o.em ?? 'none' })
  if (ne('lang') && o.lang) x.lang = w('lang', { val: o.lang })
  return inOrder(x, RPR)
}
const on = (e: Element | null) => (e ? !/^(0|false|off|none)$/.test(att(e, 'val') ?? '1') : null)
/** The fonts and colors of a document by the names they have in its theme. */
export interface Theme { font(name: string): string | null }
export function inkOf(r: Element | null, t?: Theme): Part {
  const o: Part = {}; if (!r) return o
  const val = (n: string) => att(kid(r, n), 'val'), f = kid(r, 'rFonts'), num = (k: string, n: string, none = 0) => { const v = val(n); if (v !== null && Number.isFinite(parseFloat(v))) o[k] = Math.round(parseFloat(v)) === none ? null : Math.round(parseFloat(v)) }
  if (f) for (const [k, ...at] of [['f', 'ascii', 'hAnsi'], ['fe', 'eastAsia'], ['fc', 'cs']]) { const v = at.map((a) => { const th = att(f, a === 'cs' ? 'cstheme' : a + 'Theme'); return (th && t?.font(th)) || att(f, a) }).find(Boolean); if (v) o[k] = v }
  for (const [k, n] of ONX) { const v = on(kid(r, n)); if (v !== null) o[k] = v ? 1 : null }
  num('fs', 'sz', -1); num('fsc', 'szCs', -1); num('sp', 'spacing'); num('scale', 'w', 100); num('kern', 'kern'); num('up', 'position')
  const c = kid(r, 'color'); if (c) o.color = hex(att(c, 'val'))
  const h = val('highlight'); if (h) o.hl = HILITE[h] ? h : null
  const u = kid(r, 'u'); if (u) { const v = att(u, 'val') ?? 'single'; o.ul = v === 'none' ? null : ULW.has(v) ? v : 'single'; o.ulc = o.ul ? hex(att(u, 'color')) : null }
  const b = kid(r, 'bdr'); if (b) { const v = edgeOf(b); o.brd = v === 'nil' ? null : v ?? null }
  if (kid(r, 'shd')) o.shd = groundOf(kid(r, 'shd')) ?? null
  const v = val('vertAlign'); if (v) o.va = v === 'superscript' ? 'super' : v === 'subscript' ? 'sub' : null
  const em = val('em'); if (em) o.em = em === 'none' ? null : em
  const l = val('lang'); if (l && LANGW.has(l.toLowerCase())) o.lang = LANG.get(LANGW.get(l.toLowerCase())!)!
  return o
}
/** Puts what a piece says on top of what was there. */
export function over(o: Look, p: Part): Look { const r = { ...o }; for (const k in p) { const v = p[k]; if (v === null) delete r[k]; else r[k] = v } return r }

const mixed = (o: Look) => (o.fc ?? o.f) !== o.f || (o.fe ?? o.f) !== o.f || (o.fsc ?? o.fs) !== o.fs || !!o.bc !== !!o.b || !!o.ic !== !!o.i || !!o.rtl
/** The words that make letters look like `o` where they look like `was` now. Without `was`, after \plain. */
export function inkWords(o: Look, was?: Look): string {
  let s = ''
  if (mixed(o) || (was && mixed(was))) {
    if (was) s += '\\plain'; was = undefined
    const side = (f: unknown, z: unknown, b: unknown, i: unknown, a: string) => `\\${a}f${ref('f', String(f ?? 'Times New Roman'))}\\${a}fs${z ?? 24}${b ? `\\${a}b` : a ? `\\${a}b0` : ''}${i ? `\\${a}i` : a ? `\\${a}i0` : ''}`
    const east = o.fe && o.fe !== o.f ? `\\loch\\af${ref('f', String(o.f))}\\hich\\af${ref('f', String(o.f))}\\dbch\\af${ref('f', String(o.fe))}` : ''
    s += o.rtl ? `\\ltrch\\fcs1${side(o.f, o.fs, o.b, o.i, 'a')}\\rtlch\\fcs0${side(o.fc ?? o.f, o.fsc ?? o.fs, o.bc, o.ic, '')}` : `\\rtlch\\fcs1${side(o.fc ?? o.f, o.fsc ?? o.fs, o.bc, o.ic, 'a')}\\ltrch\\fcs0${side(o.f, o.fs, o.b, o.i, '')}${east}`
  } else {
    if (!was || o.f !== was.f) s += `\\f${ref('f', String(o.f ?? 'Times New Roman'))}`
    if (!was || o.fs !== was.fs) s += `\\fs${o.fs ?? 24}`
    for (const k of ['b', 'i']) if (!!o[k] !== !!was?.[k]) s += `\\${k}${o[k] ? '' : '0'}`
  }
  const ne = (k: string) => o[k] !== was?.[k]
  for (const k of ['caps', 'scaps', 'st', 'dst', 'outl', 'shad', 'embo', 'impr', 'v', 'webv', 'noproof']) if (ne(k)) s += `\\${WORDOF[k]}${k === 'dst' ? (o[k] ? 1 : 0) : o[k] ? '' : '0'}`
  if (ne('ul')) s += o.ul ? `\\${ULW.get(String(o.ul)) ?? 'ul'}` : '\\ulnone'
  if (ne('ulc')) s += `\\ulc${o.ulc ? ref('c', String(o.ulc)) : 0}`
  if (ne('color')) s += `\\cf${o.color ? ref('c', String(o.color)) : 0}`
  if (ne('hl')) s += `\\highlight${o.hl ? ref('c', HILITE[String(o.hl)]) : 0}`
  if (ne('shd')) s += o.shd ? groundWords(String(o.shd), 'ch', ['chshdng', 'chcfpat', 'chcbpat']) + (/^clear,/.test(String(o.shd)) ? `\\cb${ref('c', String(o.shd).split(',')[2])}` : '') : '\\chshdng0\\chcbpat0\\cb0'
  if (ne('brd')) s += '\\chbrdr' + edgeWords(o.brd as string | undefined)
  if (ne('va')) s += o.va ? `\\${o.va}` : '\\nosupersub'
  if (ne('up')) s += Number(o.up ?? 0) < 0 ? `\\dn${-Number(o.up)}` : `\\up${o.up ?? 0}`
  if (ne('sp')) s += `\\expnd${Math.round(Number(o.sp ?? 0) / 5)}\\expndtw${o.sp ?? 0}`
  if (ne('kern')) s += `\\kerning${o.kern ?? 0}`
  if (ne('scale')) s += `\\charscalex${o.scale ?? 100}`
  if (ne('em')) s += `\\${Object.entries(EMS).find(([, v]) => v === o.em)?.[0] ?? 'accnone'}`
  if (ne('lang') && o.lang) s += `\\lang${LANGW.get(String(o.lang).toLowerCase())}`
  return s
}

// ---- paragraphs

export interface Tab { at: number; kind: string; lead: string }
const SIDES: Record<string, string> = { brdrt: 'bt', brdrl: 'bl', brdrb: 'bb', brdrr: 'br', brdrbtw: 'bn', brdrbar: 'bx' }, SIDEX: [string, string][] = [['bt', 'top'], ['bl', 'left'], ['bb', 'bottom'], ['br', 'right'], ['bn', 'between'], ['bx', 'bar']], SIDEW = Object.fromEntries(Object.entries(SIDES).map(([a, b]) => [b, a]))
const KINDS: Record<string, string> = { tqc: 'center', tqr: 'right', tqdec: 'decimal' }, LEADS: Record<string, string> = { tldot: 'dot', tlmdot: 'middleDot', tlhyph: 'hyphen', tlul: 'underscore', tlth: 'heavy' }
const KINDW: Record<string, string> = Object.fromEntries(Object.entries(KINDS).map(([a, b]) => [b, a])), LEADW: Record<string, string> = Object.fromEntries(Object.entries(LEADS).map(([a, b]) => [b, a]))
const FLAGS: Record<string, string> = { keep: 'keep', keepn: 'keepn', pagebb: 'pb', noline: 'noline', contextualspace: 'ctx' }, FLAGX: [string, string][] = [['keepn', 'keepNext'], ['keep', 'keepLines'], ['pb', 'pageBreakBefore'], ['noline', 'suppressLineNumbers'], ['ctx', 'contextualSpacing']], FLAGW = Object.fromEntries(Object.entries(FLAGS).map(([a, b]) => [b, a]))
const FRAMES: Record<string, [string, string]> = { phmrg: ['hAnchor', 'margin'], phpg: ['hAnchor', 'page'], phcol: ['hAnchor', 'text'], pvmrg: ['vAnchor', 'margin'], pvpg: ['vAnchor', 'page'], pvpara: ['vAnchor', 'text'], posxc: ['xAlign', 'center'], posxl: ['xAlign', 'left'], posxr: ['xAlign', 'right'], posxi: ['xAlign', 'inside'], posxo: ['xAlign', 'outside'], posyt: ['yAlign', 'top'], posyc: ['yAlign', 'center'], posyb: ['yAlign', 'bottom'], posyil: ['yAlign', 'inline'], posyin: ['yAlign', 'inside'], posyout: ['yAlign', 'outside'], nowrap: ['wrap', 'notBeside'], wraparound: ['wrap', 'around'], wraptight: ['wrap', 'tight'], wrapthrough: ['wrap', 'through'] }
const FRAMEN: Record<string, string> = { absw: 'w', posx: 'x', posnegx: 'x', posy: 'y', posnegy: 'y', dfrmtxtx: 'hSpace', dfrmtxty: 'vSpace', dropcapli: 'lines' }, ALIGNY: Record<string, string> = { faauto: '', fahang: 'top', facenter: 'center', faroman: 'baseline', favar: '', fafixed: 'bottom' }
const frame = (o: Look, k: string, v: string | number) => { const m = new Map(String(o.fr ?? '').split(';').filter(Boolean).map((x) => x.split('=') as [string, string])); m.set(k, String(v)); o.fr = [...m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([a, b]) => `${a}=${b}`).join(';') }
/** One word about a paragraph. Lines around it are read by `edgeWord`, into what `side` gives back. */
export function paraWord(p: Look, word: string, n: number | null, env: Env, side: (e: Edge, k: string) => void): boolean {
  const set = (k: string, v: string | number | null | undefined) => { if (v === null || v === undefined) delete p[k]; else p[k] = v }
  if (FLAGS[word]) { set(FLAGS[word], n === 0 ? null : 1); return true }
  if (SIDES[word]) { side({}, SIDES[word]); return true }
  if (KINDS[word]) { p._tk = KINDS[word]; return true }
  if (LEADS[word]) { p._tl = LEADS[word]; return true }
  if (FRAMES[word]) { frame(p, ...FRAMES[word]); return true }
  if (FRAMEN[word]) { frame(p, FRAMEN[word], n ?? 0); return true }
  if (word in ALIGNY) { set('fa', ALIGNY[word] || null); return true }
  switch (word) {
    case 'ql': case 'qc': case 'qr': case 'qj': case 'qd': set('jc', word === 'ql' ? null : word[1]); return true
    case 'li': case 'lin': set('li', n || null); return true
    case 'ri': case 'rin': set('ri', n || null); return true
    case 'fi': set('fi', n || null); return true
    case 'sb': set('sb', n || null); return true
    case 'sa': set('sa', n || null); return true
    case 'sbauto': set('sba', n || null); return true
    case 'saauto': set('saa', n || null); return true
    case 'sl': set('_sl', n); return true
    case 'slmult': set('_mult', n); return true
    case 'widctlpar': set('wid', n === 0 ? null : 1); return true
    case 'nowidctlpar': delete p.wid; return true
    case 'hyphpar': set('nohyph', n === 0 ? 1 : null); return true
    case 'nosnaplinegrid': p.nosnap = 1; return true
    case 'rtlpar': p.bidi = 1; return true
    case 'ltrpar': delete p.bidi; return true
    case 'outlinelevel': set('out', n !== null && n < 9 ? n : null); return true
    case 'ilvl': set('ilvl', n || null); return true
    case 'ls': set('ls', n || null); return true
    case 'cbpat': set('_back', n ? env.color(n) : null); return true
    case 'cfpat': set('_fore', env.color(n ?? 0)); return true
    case 'shading': set('_pct', n); return true
    case 'tx': case 'tb': { const t: Tab = { at: n ?? 0, kind: word === 'tb' ? 'bar' : String(p._tk ?? 'left'), lead: String(p._tl ?? '') }; p.tabs = (p.tabs ? p.tabs + ';' : '') + [t.at, t.kind, t.lead].join(); delete p._tk; delete p._tl; return true }
    case 'absh': if (n) { frame(p, 'h', Math.abs(n)); frame(p, 'hRule', n < 0 ? 'exact' : 'atLeast') } return true
    case 'dxfrtext': frame(p, 'hSpace', n ?? 0); frame(p, 'vSpace', n ?? 0); return true
    case 'dropcapt': frame(p, 'dropCap', n === 2 ? 'margin' : 'drop'); return true
    case 'box': for (const k of ['bt', 'bl', 'bb', 'br']) side({}, k); return true
  }
  return groundWord(p, '', '_kind', word)
}
export const tabsIn = (v: unknown): Tab[] => String(v ?? '').split(';').filter(Boolean).map((x) => { const [at, kind, lead] = x.split(','); return { at: Number(at), kind, lead } })
const tabsIs = (l: Tab[]) => [...new Map(l.map((t) => [t.at, t])).values()].sort((a, b) => a.at - b.at).map((t) => [t.at, t.kind, t.lead].join()).join(';') || undefined
export function paraIs(p: Look): Look {
  const o: Look = {}; for (const k in p) if (k[0] !== '_') o[k] = p[k]
  const sl = Number(p._sl ?? 0), line = !sl || (sl === 240 && p._mult) ? undefined : p._mult ? `${Math.abs(sl)},auto` : sl < 0 ? `${-sl},exact` : `${sl},atLeast`; if (line) o.sl = line
  const shd = groundIs(p, '_pct', '_fore', '_back', '_kind'); if (shd) o.shd = shd
  for (const [k] of SIDEX) { const e = edgeIs(p['_' + k] as unknown as Edge); if (e && e !== 'nil') o[k] = e }
  const t = tabsIs(tabsIn(p.tabs)); if (t) o.tabs = t; else delete o.tabs
  // To the left is where the words begin in Word, also for those that run to the left.
  if (o.bidi) { if (o.jc === undefined) o.jc = 'r'; else if (o.jc === 'r') delete o.jc }
  return o
}
const JC: Record<string, string> = { c: 'center', r: 'right', j: 'both', d: 'distribute' }, JCW: Record<string, string> = { center: 'c', right: 'r', end: 'r', both: 'j', distribute: 'd' }
/** What a paragraph says in a Word file, in pieces still to be put in order. */
export function paraXml(o: Look, base: Look): Record<string, string> {
  const x: Record<string, string> = {}, ne = (k: string) => o[k] !== base[k]
  for (const [k, n] of FLAGX) if (ne(k)) x[n] = w(n, o[k] ? {} : { val: 0 })
  if (ne('wid')) x.widowControl = w('widowControl', o.wid ? {} : { val: 0 })
  if (ne('nohyph')) x.suppressAutoHyphens = w('suppressAutoHyphens', o.nohyph ? {} : { val: 0 })
  if (ne('nosnap')) x.snapToGrid = w('snapToGrid', { val: o.nosnap ? 0 : 1 })
  if (ne('bidi')) x.bidi = w('bidi', o.bidi ? {} : { val: 0 })
  if (ne('jc')) x.jc = w('jc', { val: JC[String(o.jc)] ?? 'left' })
  if (ne('fa')) x.textAlignment = w('textAlignment', { val: o.fa ?? 'auto' })
  if (ne('out')) x.outlineLvl = w('outlineLvl', { val: o.out ?? 9 })
  const fi = Number(o.fi ?? 0); if (ne('li') || ne('ri') || ne('fi')) x.ind = w('ind', { left: ne('li') ? o.li ?? 0 : null, right: ne('ri') ? o.ri ?? 0 : null, ...(ne('fi') ? (fi < 0 ? { hanging: -fi } : { firstLine: fi }) : {}) })
  if (['sb', 'sa', 'sba', 'saa', 'sl'].some(ne)) { const [line, rule] = String(o.sl ?? '240,auto').split(','); x.spacing = w('spacing', { before: ne('sb') ? o.sb ?? 0 : null, beforeAutospacing: ne('sba') ? o.sba ?? 0 : null, after: ne('sa') ? o.sa ?? 0 : null, afterAutospacing: ne('saa') ? o.saa ?? 0 : null, line: ne('sl') ? line : null, lineRule: ne('sl') ? rule : null }) }
  if (SIDEX.some(([k]) => ne(k))) x.pBdr = w('pBdr', {}, SIDEX.map(([k, n]) => (o[k] ? edgeXml(n, String(o[k])) : base[k] ? w(n, { val: 'nil' }) : '')).join(''))
  if (ne('shd')) x.shd = o.shd ? groundXml(String(o.shd)) : w('shd', { val: 'clear', color: 'auto', fill: 'auto' })
  if (ne('tabs')) { const now = tabsIn(o.tabs), at = new Set(now.map((t) => t.at)), all = [...now, ...tabsIn(base.tabs).filter((t) => !at.has(t.at)).map((t) => ({ ...t, kind: 'clear', lead: '' }))].sort((a, b) => a.at - b.at); x.tabs = w('tabs', {}, all.map((t) => w('tab', { val: t.kind, leader: t.lead || null, pos: t.at })).join('')) }
  if (ne('fr') && o.fr) x.framePr = w('framePr', Object.fromEntries(String(o.fr).split(';').map((v) => v.split('='))))
  if (ne('ls') || ne('ilvl')) x.numPr = w('numPr', {}, w('ilvl', { val: o.ilvl ?? 0 }) + w('numId', { val: o.ls ?? 0 }))
  return x
}
export function paraOf(p: Element | null, tabs: unknown = undefined): Part {
  const o: Part = {}; if (!p) return o
  const val = (n: string) => att(kid(p, n), 'val'), num = (k: string, v: string | null) => { if (v !== null && Number.isFinite(parseFloat(v))) o[k] = Math.round(parseFloat(v)) || null }
  for (const [k, n] of [...FLAGX, ['wid', 'widowControl'], ['nohyph', 'suppressAutoHyphens'], ['bidi', 'bidi']]) { const v = on(kid(p, n)); if (v !== null) o[k] = v ? 1 : null }
  const snap = on(kid(p, 'snapToGrid')); if (snap !== null) o.nosnap = snap ? null : 1
  const jc = val('jc'); if (jc) o.jc = JCW[jc] ?? null
  const fa = val('textAlignment'); if (fa) o.fa = fa === 'auto' ? null : fa
  const out = val('outlineLvl'); if (out) o.out = Number(out) < 9 ? Number(out) : null
  const i = kid(p, 'ind'); num('li', att(i, 'left') ?? att(i, 'start')); num('ri', att(i, 'right') ?? att(i, 'end')); num('fi', att(i, 'firstLine')); if (att(i, 'hanging')) o.fi = -Math.round(Number(att(i, 'hanging'))) || null
  const s = kid(p, 'spacing'); num('sb', att(s, 'before')); num('sa', att(s, 'after')); for (const [k, n] of [['sba', 'beforeAutospacing'], ['saa', 'afterAutospacing']]) { const v = att(s, n); if (v !== null) o[k] = /^(1|true|on)$/.test(v) ? 1 : null }
  const line = att(s, 'line'); if (line) { const r = att(s, 'lineRule') ?? 'auto'; o.sl = r === 'auto' && Math.round(Number(line)) === 240 ? null : `${Math.round(Number(line))},${r}` }
  const b = kid(p, 'pBdr'); if (b) for (const [k, n] of SIDEX) { const e = edgeOf(kid(b, n) ?? (n === 'left' ? kid(b, 'start') : n === 'right' ? kid(b, 'end') : null)); if (e) o[k] = e === 'nil' ? null : e }
  if (kid(p, 'shd')) o.shd = groundOf(kid(p, 'shd')) ?? null
  const t = kid(p, 'tabs'); if (t) { const m = new Map(tabsIn(tabs).map((x) => [x.at, x])); for (const e of kids(t)) { const at = Math.round(Number(att(e, 'pos') ?? 0)), kind = att(e, 'val') ?? 'left', lead = att(e, 'leader') ?? ''; if (kind === 'clear') m.delete(at); else m.set(at, { at, kind: kind === 'start' || kind === 'num' ? 'left' : kind === 'end' ? 'right' : kind, lead: lead === 'none' ? '' : lead }) } o.tabs = tabsIs([...m.values()]) ?? null }
  const f = kid(p, 'framePr'); if (f) { const all = [...f.attributes].filter((a) => a.prefix !== 'xmlns').map((a) => [a.localName, a.value] as const).sort(([a], [c]) => (a < c ? -1 : 1)); o.fr = all.map(([k, v]) => `${k}=${v}`).join(';') || null }
  const n = kid(p, 'numPr'); if (n) { const id = att(kid(n, 'numId'), 'val'); if (id !== null) o.ls = id === '0' ? null : Number(id); const lv = att(kid(n, 'ilvl'), 'val'); if (lv !== null) o.ilvl = Number(lv) || null }
  return o
}
/** The words for a paragraph after \pard. */
export function paraWords(o: Look): string {
  let s = o.bidi ? '\\rtlpar' : ''
  const jc = o.bidi ? (o.jc === undefined ? 'r' : o.jc === 'r' ? 'l' : o.jc) : o.jc ?? 'l', li = o.li ?? 0, ri = o.ri ?? 0
  s += `\\q${jc}\\li${o.bidi ? ri : li}\\ri${o.bidi ? li : ri}\\fi${o.fi ?? 0}\\lin${li}\\rin${ri}`
  if (o.sb) s += `\\sb${o.sb}`; if (o.sa) s += `\\sa${o.sa}`; if (o.sba) s += '\\sbauto1'; if (o.saa) s += '\\saauto1'
  if (o.sl) { const [line, rule] = String(o.sl).split(','); s += `\\sl${rule === 'exact' ? '-' : ''}${line}\\slmult${rule === 'auto' ? 1 : 0}` }
  s += o.wid ? '\\widctlpar' : '\\nowidctlpar'
  for (const [k] of FLAGX) if (o[k]) s += `\\${FLAGW[k]}`
  if (o.nohyph) s += '\\hyphpar0'; if (o.nosnap) s += '\\nosnaplinegrid'
  if (o.fa) s += `\\${Object.entries(ALIGNY).find(([, v]) => v === o.fa)?.[0] ?? 'faauto'}`
  if (o.out !== undefined) s += `\\outlinelevel${o.out}`
  for (const [k] of SIDEX) if (o[k]) s += `\\${SIDEW[k]}${edgeWords(String(o[k]))}`
  if (o.shd) s += groundWords(String(o.shd), '', ['shading', 'cfpat', 'cbpat'])
  for (const t of tabsIn(o.tabs)) s += t.kind === 'bar' ? `\\tb${t.at}` : `${KINDW[t.kind] ? `\\${KINDW[t.kind]}` : ''}${LEADW[t.lead] ? `\\${LEADW[t.lead]}` : ''}\\tx${t.at}`
  if (o.fr) {
    const m = new Map(String(o.fr).split(';').map((v) => v.split('=') as [string, string]))
    for (const [word, [k, v]] of Object.entries(FRAMES)) if (m.get(k) === v) s += `\\${word}`
    for (const [word, k] of Object.entries(FRAMEN)) { const v = m.get(k); if (v !== undefined && !word.startsWith('posneg') && !(k === 'x' && m.has('xAlign')) && !(k === 'y' && m.has('yAlign'))) s += `\\${Number(v) < 0 && /^pos/.test(word) ? word.replace('pos', 'posneg') : word}${v}` }
    const h = m.get('h'); if (h && m.get('hRule') !== 'auto') s += `\\absh${m.get('hRule') === 'exact' ? '-' : ''}${h}`
    const d = m.get('dropCap'); if (d && d !== 'none') s += `\\dropcapt${d === 'margin' ? 2 : 1}`
  }
  return s
}
