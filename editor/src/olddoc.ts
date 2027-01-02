/**
 * Word 97 files (.doc, .dot) as the .docx the editor works on. Such a file is the text in one long row, and lists of
 * small orders ("sprm") that hang on places in it. Each order has its counterpart in the new kind, so most of this is
 * a table of both. What the new file cannot take along is named by `docGone`.
 */
import { strToU8, zipSync } from 'fflate'
import type { Bytes } from './kit'
import { blipBytes, streams, type Streams } from './legacy'
import { NFC } from './rtfin'
import { artText, cropped, flag, flips, geometry, isLine, KIND, light, paint, readShape, turned, type Shape } from './oldart'

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const ansi = new TextDecoder('windows-1252'), wide = new TextDecoder('utf-16le')
const NAMES = ['', 'black', 'blue', 'cyan', 'green', 'magenta', 'red', 'yellow', 'white', 'darkBlue', 'darkCyan', 'darkGreen', 'darkMagenta', 'darkRed', 'darkYellow', 'darkGray', 'lightGray']
const ICO = ['auto', '000000', '0000FF', '00FFFF', '00FF00', 'FF00FF', 'FF0000', 'FFFF00', 'FFFFFF', '000080', '008080', '008000', '800080', '800000', '808000', '808080', 'C0C0C0']
const LINES: Record<number, string> = { 1: 'single', 2: 'words', 3: 'double', 4: 'dotted', 6: 'thick', 7: 'dash', 9: 'dotDash', 10: 'dotDotDash', 11: 'wave', 20: 'dottedHeavy', 23: 'dashedHeavy', 25: 'dashDotHeavy', 26: 'dashDotDotHeavy', 27: 'wavyHeavy', 39: 'dashLong', 43: 'wavyDouble', 55: 'dashLongHeavy' }
const EDGES = 'nil single thick double single single dotted dashed dotDash dotDotDash triple thinThickSmallGap thickThinSmallGap thinThickThinSmallGap thinThickMediumGap thickThinMediumGap thinThickThinMediumGap thinThickLargeGap thickThinLargeGap thinThickThinLargeGap wave doubleWave dashSmallGap dashDotStroked threeDEmboss threeDEngrave outset inset'.split(' ')
const TINTS = ['clear', 'solid', 'pct5', 'pct10', 'pct20', 'pct25', 'pct30', 'pct40', 'pct50', 'pct60', 'pct70', 'pct75', 'pct80', 'pct90', 'horzStripe', 'vertStripe', 'reverseDiagStripe', 'diagStripe', 'horzCross', 'diagCross', 'thinHorzStripe', 'thinVertStripe', 'thinReverseDiagStripe', 'thinDiagStripe', 'thinHorzCross', 'thinDiagCross']
const RPR = 'rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof vanish webHidden color spacing w kern position sz szCs highlight u bdr shd vertAlign rtl lang'.split(' ')
const PPR = 'pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens bidi spacing ind contextualSpacing mirrorIndents jc outlineLvl'.split(' ')
const JC = ['left', 'center', 'right', 'both', 'distribute', 'both', 'both', 'both', 'both'], on = (b: number | boolean) => (b ? '' : ' w:val="0"')
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/', HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

/** What Word calls its own styles in every language, by their number. */
const OWN: Record<number, string> = { 0: 'Normal', 28: 'Normal Indent', 29: 'footnote text', 30: 'annotation text', 31: 'header', 32: 'footer', 33: 'index heading', 34: 'caption', 35: 'table of figures', 36: 'envelope address', 37: 'envelope return', 38: 'footnote reference', 39: 'annotation reference', 40: 'line number', 41: 'page number', 42: 'endnote reference', 43: 'endnote text', 44: 'table of authorities', 45: 'macro', 46: 'toa heading', 47: 'List', 48: 'List Bullet', 49: 'List Number', 62: 'Title', 63: 'Closing', 64: 'Signature', 65: 'Default Paragraph Font', 66: 'Body Text', 67: 'Body Text Indent', 68: 'List Continue', 73: 'Message Header', 74: 'Subtitle', 75: 'Salutation', 76: 'Date', 77: 'Body Text First Indent', 78: 'Body Text First Indent 2', 79: 'Note Heading', 80: 'Body Text 2', 81: 'Body Text 3', 82: 'Body Text Indent 2', 83: 'Body Text Indent 3', 84: 'Block Text', 85: 'Hyperlink', 86: 'FollowedHyperlink', 87: 'Strong', 88: 'Emphasis', 89: 'Document Map', 90: 'Plain Text', 91: 'E-mail Signature' }
for (let i = 1; i < 10; i++) { OWN[i] = 'heading ' + i; OWN[9 + i] = 'index ' + i; OWN[18 + i] = 'toc ' + i }
for (let i = 2; i < 6; i++) { OWN[48 + i] = 'List ' + i; OWN[52 + i] = 'List Bullet ' + i; OWN[56 + i] = 'List Number ' + i; OWN[67 + i] = 'List Continue ' + i }

interface Op { op: number; b: Uint8Array; at: number; n: number }
/** The orders in a stretch of bytes. */
function* ops(b: Uint8Array, at: number, end: number): Generator<Op> {
  const v = dv(b); end = Math.min(end, b.length)
  while (at + 2 <= end) {
    const op = v.getUint16(at, true), spra = op >> 13; at += 2; let n = [1, 1, 2, 4, 2, 2, 0, 3][spra], from = at; if (at >= end) return
    if (spra === 6) { if (op === 0xd608) { n = v.getUint16(at, true) + 1; from = at + 2 } else { n = b[at] + 1; from = at + 1; if (op === 0xc615 && b[at] === 255) { const d = b[at + 1]; n = 2 + d * 4 + b[at + 2 + d * 4] * 3 + 1 } } }
    if (at + n > end) return
    yield { op, b, at: from, n: at + n - from }; at += n
  }
}
const brc80 = (b: Uint8Array, o: number): [string, number, number, string] => [EDGES[b[o + 1]] ?? 'single', b[o + 1] === 255 || !b[o + 1] ? 0 : b[o], b[o + 3] & 31, ICO[b[o + 2]] ?? 'auto']
const hex = (b: Uint8Array, o: number) => (b[o + 3] === 255 ? 'auto' : [0, 1, 2].map((i) => b[o + i].toString(16).padStart(2, '0')).join('').toUpperCase())
const brc = (b: Uint8Array, o: number): [string, number, number, string] => [EDGES[b[o + 5]] ?? 'single', !b[o + 5] || b[o + 5] === 255 ? 0 : b[o + 4], b[o + 6] & 31, hex(b, o)]
const edge = (tag: string, [val, sz, space, color]: [string, number, number, string]) => `<w:${tag} w:val="${sz || val === 'nil' ? val : 'nil'}"${sz ? ` w:sz="${sz}" w:space="${space}" w:color="${color}"` : ''}/>`
const shade = (b: Uint8Array, o: number, old: boolean): string | undefined => {
  if (old) { const x = b[o] | (b[o + 1] << 8); return x === 0xffff || !x ? undefined : `<w:shd w:val="${TINTS[x >> 10] ?? 'clear'}" w:color="${ICO[x & 31] ?? 'auto'}" w:fill="${ICO[(x >> 5) & 31] ?? 'auto'}"/>` }
  const k = b[o + 8] | (b[o + 9] << 8); return hex(b, o + 4) === 'auto' && (!k || k > 60) ? undefined : `<w:shd w:val="${TINTS[k] ?? 'clear'}" w:color="${hex(b, o)}" w:fill="${hex(b, o + 4)}"/>`
}
type Parts = Map<string, string>
interface Chars { x: Parts; fonts: Record<string, string>; pic?: number; data?: boolean; obj?: boolean; sym?: string; ins?: boolean; del?: boolean; who: number; when: number; whoDel: number; whenDel: number; style?: number; lang: Record<string, string> }
const TOGGLES: Record<number, string> = { 0x0835: 'b', 0x0836: 'i', 0x0837: 'strike', 0x0838: 'outline', 0x0839: 'shadow', 0x083a: 'smallCaps', 0x083b: 'caps', 0x083c: 'vanish', 0x0854: 'imprint', 0x0858: 'emboss', 0x085c: 'bCs', 0x085d: 'iCs', 0x2a53: 'dstrike', 0x0811: 'webHidden', 0x0875: 'noProof', 0x085a: 'rtl' }
interface Pars { x: Parts; style?: number; spacing: Record<string, number | string>; ind: Record<string, number>; edges: Record<string, [string, number, number, string]>; tabs: Map<number, string>; frame: Record<string, string | number>; lvl?: number; list?: number; table?: boolean; ttp?: boolean; depth?: number; cellEnd?: boolean; rowEnd?: boolean; rows: Op[]; sect?: string }
const pars = (): Pars => ({ x: new Map(), spacing: {}, ind: {}, edges: {}, tabs: new Map(), frame: {}, rows: [] })
const chars = (): Chars => ({ x: new Map(), fonts: {}, who: 0, when: 0, whoDel: 0, whenDel: 0, lang: {} })
const ordered = (x: Parts, order: string[]) => order.map((k) => x.get(k) ?? '').join('')

function onChar(c: Chars, { op, b, at, n }: Op, font: (i: number) => string, base: (k: string) => boolean) {
  const v = dv(b), one = b[at], two = n > 1 ? v.getUint16(at, true) : one, int = n > 1 ? v.getInt16(at, true) : one, set = (k: string, s: string) => c.x.set(k, `<w:${k}${s}/>`), val = (k: string, s: string | number) => set(k, ` w:val="${s}"`)
  const t = TOGGLES[op]; if (t) { set(t, on(one === 0x81 ? !base(t) : one === 0x80 ? base(t) : one)); return }
  switch (op) {
    case 0x0800: c.del = one > 0; break
    case 0x0801: c.ins = one > 0; break
    case 0x4804: c.who = two; break
    case 0x6805: c.when = v.getUint32(at, true); break
    case 0x4863: c.whoDel = two; break
    case 0x6864: c.whenDel = v.getUint32(at, true); break
    case 0x0806: c.data = one > 0; break
    case 0x080a: c.obj = one > 0; break
    case 0x6a03: c.pic = v.getUint32(at, true); break
    case 0x6a09: c.sym = `<w:sym w:font="${esc(font(two))}" w:char="${v.getUint16(at + 2, true).toString(16).toUpperCase().padStart(4, '0')}"/>`; break
    case 0x4a30: c.style = two; break
    case 0x2a33: c.x.clear(); c.fonts = {}; break
    case 0x2a0c: val('highlight', NAMES[one] || 'none'); break
    case 0x2a3e: val('u', LINES[one] ?? 'none'); break
    case 0x8840: val('spacing', int); break
    case 0x2a42: val('color', ICO[one] ?? 'auto'); break
    case 0x6870: val('color', hex(b, at)); break
    case 0x4a43: val('sz', two); break
    case 0x4a61: val('szCs', two); break
    case 0x4845: val('position', int); break
    case 0x484b: val('kern', two); break
    case 0x4852: val('w', two); break
    case 0x2a48: val('vertAlign', ['baseline', 'superscript', 'subscript'][one] ?? 'baseline'); break
    case 0x4a4f: c.fonts.ascii = font(two); break
    case 0x4a50: c.fonts.eastAsia = font(two); break
    case 0x4a51: c.fonts.hAnsi = font(two); break
    case 0x4a5e: c.fonts.cs = font(two); break
    case 0x4873: case 0x486d: c.lang.val = tongue(two); break
    case 0x4874: case 0x486e: c.lang.eastAsia = tongue(two); break
    case 0x485f: c.lang.bidi = tongue(two); break
    case 0x4866: { const s = shade(b, at, true); if (s) c.x.set('shd', s); break }
    case 0xca71: { const s = shade(b, at, false); if (s) c.x.set('shd', s); break }
    case 0x6865: c.x.set('bdr', edge('bdr', brc80(b, at))); break
    case 0xca72: c.x.set('bdr', edge('bdr', brc(b, at))); break
  }
}
const TONGUES: Record<number, string> = { 0x409: 'en-US', 0x809: 'en-GB', 0xc09: 'en-AU', 0x1009: 'en-CA', 0x407: 'de-DE', 0xc07: 'de-AT', 0x807: 'de-CH', 0x40c: 'fr-FR', 0xc0c: 'fr-CA', 0x40a: 'es-ES', 0xc0a: 'es-ES', 0x80a: 'es-MX', 0x410: 'it-IT', 0x413: 'nl-NL', 0x416: 'pt-BR', 0x816: 'pt-PT', 0x419: 'ru-RU', 0x415: 'pl-PL', 0x405: 'cs-CZ', 0x40e: 'hu-HU', 0x41d: 'sv-SE', 0x414: 'nb-NO', 0x406: 'da-DK', 0x40b: 'fi-FI', 0x41f: 'tr-TR', 0x408: 'el-GR', 0x411: 'ja-JP', 0x412: 'ko-KR', 0x804: 'zh-CN', 0x404: 'zh-TW', 0x40d: 'he-IL', 0x401: 'ar-SA' }
const tongue = (n: number) => TONGUES[n] ?? ''
const charXml = (c: Chars, name?: (i: number) => string | undefined) => {
  const x = new Map(c.x), f = Object.entries(c.fonts).filter(([, s]) => s), l = Object.entries(c.lang).filter(([, s]) => s), s = c.style !== undefined ? name?.(c.style) : undefined
  if (f.length) x.set('rFonts', `<w:rFonts${f.map(([k, s]) => ` w:${k}="${esc(s)}"`).join('')}/>`); if (l.length) x.set('lang', `<w:lang${l.map(([k, s]) => ` w:${k}="${s}"`).join('')}/>`); if (s) x.set('rStyle', `<w:rStyle w:val="${s}"/>`)
  const t = ordered(x, RPR); return t ? `<w:rPr>${t}</w:rPr>` : ''
}
function onPar(p: Pars, o: Op) {
  const { op, b, at, n } = o, v = dv(b), one = b[at], two = n > 1 ? v.getUint16(at, true) : one, int = n > 1 ? v.getInt16(at, true) : one, flag = (k: string) => p.x.set(k, `<w:${k}${on(one)}/>`), side = ['top', 'left', 'bottom', 'right', 'between']
  const tab = (pos: number, t: number) => p.tabs.set(pos, `<w:tab w:val="${['left', 'center', 'right', 'decimal', 'bar', '', 'num'][t & 7] || 'left'}"${(t >> 3) & 7 ? ` w:leader="${['', 'dot', 'hyphen', 'underscore', 'heavy', 'middleDot'][(t >> 3) & 7] ?? 'dot'}"` : ''} w:pos="${pos}"/>`)
  if (op >> 10 === 0x35 || op >> 13 === 2 && ((op >> 10) & 7) === 5 || ((op >> 10) & 7) === 5) { p.rows.push(o); return }
  switch (op) {
    case 0x2403: p.x.set('jc', `<w:jc w:val="${JC[one] ?? 'left'}"/>`); break
    case 0x2461: p.x.set('jc', `<w:jc w:val="${JC[one] ?? 'left'}"/>`); break
    case 0x2405: flag('keepLines'); break
    case 0x2406: flag('keepNext'); break
    case 0x2407: flag('pageBreakBefore'); break
    case 0x240c: flag('suppressLineNumbers'); break
    case 0x242a: flag('suppressAutoHyphens'); break
    case 0x2431: flag('widowControl'); break
    case 0x2441: flag('bidi'); break
    case 0x246d: flag('contextualSpacing'); break
    case 0x2470: flag('mirrorIndents'); break
    case 0x2640: if (one < 9) p.x.set('outlineLvl', `<w:outlineLvl w:val="${one}"/>`); break
    case 0x260a: p.lvl = one; break
    case 0x460b: p.list = two; break
    case 0x840e: case 0x845d: p.ind.right = int; break
    case 0x840f: case 0x845e: p.ind.left = int; break
    case 0x8411: case 0x8460: p.ind.first = int; break
    case 0x6412: { const mult = v.getInt16(at + 2, true); p.spacing.line = Math.abs(int); p.spacing.lineRule = mult ? 'auto' : int < 0 ? 'exact' : 'atLeast'; if (!int) { delete p.spacing.line; delete p.spacing.lineRule } break }
    case 0xa413: p.spacing.before = two; break
    case 0xa414: p.spacing.after = two; break
    case 0x245b: p.spacing.beforeAutospacing = one; break
    case 0x245c: p.spacing.afterAutospacing = one; break
    case 0x2416: p.table = one > 0; break
    case 0x2417: p.ttp = one > 0; break
    case 0x244b: p.cellEnd = one > 0; break
    case 0x244c: p.rowEnd = one > 0; break
    case 0x6649: p.depth = v.getUint32(at, true); break
    case 0x8418: if (int) { if (int === -4) p.frame.xAlign = 'center'; else if (int === -8) p.frame.xAlign = 'right'; else p.frame.x = int } break
    case 0x8419: if (int === -4 || int === -8 || int === -12) p.frame.yAlign = int === -4 ? 'top' : int === -8 ? 'center' : 'bottom'; else if (int) p.frame.y = int; break
    case 0x841a: if (two) p.frame.w = two; break
    case 0x261b: p.frame.hAnchor = ['text', 'margin', 'page'][one >> 6] ?? 'text'; p.frame.vAnchor = ['margin', 'page', 'text'][(one >> 4) & 3] ?? 'text'; break
    case 0x842f: if (two) p.frame.hSpace = two; break
    case 0x842e: if (two) p.frame.vSpace = two; break
    case 0x442b: if (two & 0x7fff) { p.frame.h = two & 0x7fff; p.frame.hRule = two & 0x8000 ? 'atLeast' : 'exact' } break
    case 0x6424: case 0x6425: case 0x6426: case 0x6427: case 0x6428: p.edges[side[op - 0x6424]] = brc80(b, at); break
    case 0xc64e: case 0xc64f: case 0xc650: case 0xc651: case 0xc652: p.edges[side[op - 0xc64e]] = brc(b, at); break
    case 0x442d: { const s = shade(b, at, true); if (s) p.x.set('shd', s); break }
    case 0xc64d: { const s = shade(b, at, false); if (s) p.x.set('shd', s); break }
    case 0xc60d: case 0xc615: {
      const old = op === 0xc60d, d = b[at], del = at + 1, a = del + d * (old ? 2 : 4); for (let i = 0; i < d; i++) { const pos = v.getInt16(del + i * 2, true); p.tabs.set(pos, `<w:tab w:val="clear" w:pos="${pos}"/>`) }
      const c = b[a]; for (let i = 0; i < c && a + 1 + c * 2 + i < at + n; i++) tab(v.getInt16(a + 1 + i * 2, true), b[a + 1 + c * 2 + i]); break
    }
  }
}
const parXml = (p: Pars, style?: string, more = '') => {
  const x = new Map(p.x), at = (o: Record<string, number | string>) => Object.entries(o).map(([k, s]) => ` w:${k}="${s}"`).join('')
  if (style) x.set('pStyle', `<w:pStyle w:val="${style}"/>`)
  if (Object.keys(p.spacing).length) x.set('spacing', `<w:spacing${at(p.spacing)}/>`)
  const { left, right, first } = p.ind; if (left !== undefined || right !== undefined || first !== undefined) x.set('ind', `<w:ind${left !== undefined ? ` w:left="${left}"` : ''}${right !== undefined ? ` w:right="${right}"` : ''}${first === undefined ? '' : first < 0 ? ` w:hanging="${-first}"` : ` w:firstLine="${first}"`}/>`)
  const e = ['top', 'left', 'bottom', 'right', 'between'].filter((k) => p.edges[k]); if (e.length) x.set('pBdr', `<w:pBdr>${e.map((k) => edge(k, p.edges[k])).join('')}</w:pBdr>`)
  if (p.tabs.size) x.set('tabs', `<w:tabs>${[...p.tabs].sort((a, b) => a[0] - b[0]).map((t) => t[1]).join('')}</w:tabs>`)
  if (p.frame.w || p.frame.x || p.frame.xAlign || p.frame.y) x.set('framePr', `<w:framePr${at({ wrap: 'around', ...p.frame })}/>`)
  if (p.list !== undefined || p.lvl !== undefined) x.set('numPr', `<w:numPr>${p.lvl !== undefined && p.list !== 0 ? `<w:ilvl w:val="${Math.min(8, p.lvl)}"/>` : ''}${p.list !== undefined ? `<w:numId w:val="${p.list > 2000 ? 0 : p.list}"/>` : ''}</w:numPr>`)
  const t = ordered(x, PPR) + more; return t ? `<w:pPr>${t}</w:pPr>` : ''
}

/** What the file tells about itself: title, author and so on. */
export function summary(all: Streams): Record<number, string> {
  const b = all.get('\x05SummaryInformation'), out: Record<number, string> = {}; if (!b || b.length < 48) return out
  try { const v = dv(b), o = v.getUint32(44, true), n = v.getUint32(o + 4, true), props = [...Array(Math.min(n, 99)).keys()].map((i) => [v.getUint32(o + 8 + i * 8, true), o + v.getUint32(o + 12 + i * 8, true)]), cp = props.find((p) => p[0] === 1), page = cp ? v.getUint16(cp[1] + 4, true) : 1252; for (const [id, q] of props) if (v.getUint32(q, true) === 30) { const s = b.subarray(q + 8, q + 8 + v.getUint32(q + 4, true)); let d = ansi; try { d = new TextDecoder(page === 65001 ? 'utf-8' : page === 932 ? 'shift_jis' : page === 936 ? 'gbk' : page === 1200 ? 'utf-16le' : 'windows-' + page) } catch { /* as it is */ } out[id] = d.decode(s).replace(/\0.*$/s, '') } } catch { /* then without */ }
  return out
}

export function docToDocx(bytes: Uint8Array): Bytes {
  const all = streams(bytes), b = all.get('WordDocument')!; if (!b || b.length < 0x200) throw new Error('This is not a Word file, or it is damaged.')
  const v = dv(b), flags = v.getUint16(10, true)
  if (flags & 0x100) throw new Error('This document has a password. Vein cannot open those yet.')
  if (v.getUint16(2, true) < 193) throw new Error('This document is from a Word older than 1997. Vein cannot read those yet.')
  const t = all.get(flags & 0x200 ? '1Table' : '0Table')!, data = all.get('Data'); if (!t) throw new Error('This document is damaged.')
  const tv = dv(t), count = v.getUint16(0x98, true), fc = (i: number): [number, number] => { if (i >= count || 0xa2 + i * 8 > b.length) return [0, 0]; const o = v.getUint32(0x9a + i * 8, true), n = v.getUint32(0x9e + i * 8, true); return n && o + n <= t.length ? [o, n] : [0, 0] }
  const long = [0x4c, 0x50, 0x54, 0x58, 0x5c, 0x60, 0x64, 0x68].map((o) => v.getUint32(o, true)), starts: number[] = []; long.reduce((a, n) => (starts.push(a), a + n), 0); const total = starts[7] + long[7]
  const [TEXT, NOTE, HEADER, , ANNO, END, BOX, HBOX] = starts

  interface Piece { cp: number; end: number; at: number; w: number; prm: number }
  const pieces: Piece[] = [], extra: [number, number][] = []
  { let [o, n] = fc(33); const end = o + n
    while (o < end && t[o] === 1) { const l = tv.getUint16(o + 1, true); extra.push([o + 3, o + 3 + l]); o += 3 + l }
    if (t[o] !== 2) throw new Error('This document is damaged.')
    const c = (tv.getUint32(o + 1, true) - 4) / 12; o += 5
    for (let i = 0; i < c; i++) { const q = o + (c + 1) * 4 + i * 8, f = tv.getUint32(q + 2, true), thin = (f & 0x40000000) !== 0; pieces.push({ cp: tv.getUint32(o + i * 4, true), end: tv.getUint32(o + i * 4 + 4, true), at: thin ? (f & 0x3fffffff) >> 1 : f & 0x3fffffff, w: thin ? 1 : 2, prm: tv.getUint16(q + 6, true) }) } }
  interface Run { from: number; to: number; at: number }
  const runs = (i: number, step: number) => {
    const [o, n] = fc(i), c = (n - 4) / 8, out: Run[] = []
    for (let k = 0; k < c; k++) { const p = (tv.getUint32(o + (c + 1) * 4 + k * 4, true) & 0x3fffff) * 512; if (p + 512 > b.length) continue; const m = b[p + 511], lo = tv.getUint32(o + k * 4, true), hi = tv.getUint32(o + k * 4 + 4, true); for (let j = 0; j < m; j++) { const w = b[p + (m + 1) * 4 + j * step] * 2, from = Math.max(lo, v.getUint32(p + j * 4, true)), to = Math.min(hi, v.getUint32(p + j * 4 + 4, true)); if (to > from) out.push({ from, to, at: w ? p + w : 0 }) } }
    return out.sort((x, y) => x.from - y.from)
  }
  const chp = runs(12, 1), pap = runs(13, 13)
  const seek = (l: Run[], at: number) => { let a = 0, z = l.length - 1; while (a <= z) { const m = (a + z) >> 1; if (at < l[m].from) z = m - 1; else if (at >= l[m].to) a = m + 1; else return l[m] } return null }
  const pieceAt = (cp: number) => { let a = 0, z = pieces.length - 1; while (a <= z) { const m = (a + z) >> 1; if (cp < pieces[m].cp) z = m - 1; else if (cp >= pieces[m].end) a = m + 1; else return pieces[m] } return null }

  // ---- styles, fonts, lists
  const fonts: string[] = [], font = (i: number) => fonts[i] ?? ''
  { const [o, n] = fc(15); if (n > 4) { let at = o + 4; const c = tv.getUint16(o, true); for (let i = 0; i < c && at < o + n; i++) { const l = t[at]; let s = ''; for (let q = at + 40; q + 1 < at + 1 + l; q += 2) { const u = tv.getUint16(q, true); if (!u) break; s += String.fromCharCode(u) } fonts.push(s); at += 1 + l } } }
  interface Sty { own: boolean; id: string; name: string; base: number; next: number; kind: number; par: Pars; look: Chars }
  const styles: (Sty | null)[] = [], ids = new Set<string>(); let base = ''
  { const [o, n] = fc(1); if (n > 4) { const head = tv.getUint16(o, true), c = tv.getUint16(o + 2, true), size = tv.getUint16(o + 4, true); let at = o + 2 + head
    if (head >= 18) { const f = [14, 16, 18].map((k) => font(tv.getUint16(o + k, true))); base = `<w:rFonts${[['ascii', f[0]], ['hAnsi', f[2]], ['eastAsia', f[1]]].filter((x) => x[1]).map(([k, s]) => ` w:${k}="${esc(s)}"`).join('')}/>` }
    for (let i = 0; i < c && at + 2 <= o + n; i++) {
      const len = tv.getUint16(at, true), s = at + 2; at = s + len; if (len < size + 2) { styles.push(null); continue }
      const kb = tv.getUint16(s + 2, true), cu = tv.getUint16(s + 4, true), ln = tv.getUint16(s + size, true), sti = tv.getUint16(s, true) & 0xfff, name = OWN[sti] ?? wide.decode(t.subarray(s + size + 2, s + size + 2 + ln * 2)).split(',')[0], raw: [number, number][] = []; let q = s + size + 2 + ln * 2 + 2
      for (let u = 0; u < (cu & 15) && q + 2 <= at; u++) { const l = tv.getUint16(q, true); raw.push([q + 2, q + 2 + l]); q += 2 + l + (l & 1) }
      let id = name.replace(/(^|\s)(\S)/g, (_, _b, x) => x.toUpperCase()).replace(/[^\w]/g, '') || 'Style' + i; while (ids.has(id)) id += i; ids.add(id)
      const y: Sty = { id, name, own: sti !== 0xffe, base: kb >> 4, next: cu >> 4, kind: kb & 15, par: pars(), look: chars() }, kind = y.kind
      const p = kind === 1 && raw[0] ? [raw[0][0] + 2, raw[0][1]] : null, k = kind === 1 ? raw[1] : kind === 2 ? raw[0] : null
      if (p) for (const x of ops(t, p[0], p[1])) onPar(y.par, x); if (k) for (const x of ops(t, k[0], k[1])) onChar(y.look, x, font, () => false)
      styles.push(y)
    } } }
  const toggled = (i: number | undefined, k: string, deep = 0): boolean => { const s = i === undefined ? null : styles[i]; if (!s || deep > 12) return false; const x = s.look.x.get(k); return x ? !x.includes('"0"') : s.base !== 0xfff && toggled(s.base, k, deep + 1) }
  const idOf = (i: number) => styles[i]?.id, normal = styles[0]?.id
  const styleXml = () => `${HEAD}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr>${base}<w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>${styles.map((s, i) => (s && (s.kind === 1 || s.kind === 2) ? `<w:style w:type="${s.kind === 1 ? 'paragraph' : 'character'}"${i === 0 || (s.kind === 2 && /^default paragraph font$/i.test(s.name)) ? ' w:default="1"' : ''}${s.own ? '' : ' w:customStyle="1"'} w:styleId="${s.id}"><w:name w:val="${esc(s.name)}"/>${s.base !== 0xfff && s.base !== i && idOf(s.base) ? `<w:basedOn w:val="${idOf(s.base)}"/>` : ''}${s.kind === 1 && s.next !== i && idOf(s.next) ? `<w:next w:val="${idOf(s.next)}"/>` : ''}<w:qFormat/>${s.kind === 1 ? parXml(s.par) : ''}${charXml(s.look)}</w:style>` : '')).join('')}<w:style w:type="table" w:default="1" w:styleId="TableNormal0"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`
  let numbering = ''
  try {
    const [o, n] = fc(73), known = new Map<number, number>()
    const level = (at: number, k: number): [string, number] => {
      const nf = t[at + 4], info = t[at + 5], a = t[at + 24], z = t[at + 25], q = at + 28 + a + z, len = tv.getUint16(q, true), raw = wide.decode(t.subarray(q + 2, q + 2 + len * 2)), p = pars(), c = chars(); for (const x of ops(t, at + 28, at + 28 + z)) onPar(p, x); for (const x of ops(t, at + 28 + z, q)) onChar(c, x, font, () => false)
      // The papx comes first in some files and last in others; the one with sense in it wins.
      const text = [...raw].map((x) => (x.charCodeAt(0) < 9 ? `%${x.charCodeAt(0) + 1}` : x === '%' ? '%' : x)).join('')
      return [`<w:lvl w:ilvl="${k}"><w:start w:val="${tv.getUint32(at, true)}"/><w:numFmt w:val="${nf === 255 ? 'none' : NFC[nf] ?? 'decimal'}"/>${info & 4 ? '<w:isLgl/>' : ''}<w:suff w:val="${['tab', 'space', 'nothing'][t[at + 15]] ?? 'tab'}"/><w:lvlText w:val="${esc(text)}"/><w:lvlJc w:val="${['left', 'center', 'right'][info & 3] ?? 'left'}"/>${parXml(p)}${charXml(c)}</w:lvl>`, q + 2 + len * 2]
    }
    if (n > 2) {
      const c = tv.getInt16(o, true); let at = o + 2 + c * 28, kinds = ''
      for (let i = 0; i < c; i++) { const r = o + 2 + i * 28, one = t[r + 26] & 1; let s = ''; for (let k = 0; k < (one ? 1 : 9); k++) { const [x, to] = level(at, k); s += x; at = to } known.set(tv.getInt32(r, true), i); kinds += `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="${one ? 'singleLevel' : t[r + 26] & 16 ? 'hybridMultilevel' : 'multilevel'}"/>${s}</w:abstractNum>` }
      const [p, m] = fc(74), nums = m > 4 ? tv.getUint32(p, true) : 0; let q = p + 4 + nums * 16, list = ''
      for (let i = 0; i < nums; i++) {
        const l = p + 4 + i * 16, over = t[l + 12]; let s = ''; if (q + 4 <= p + m + 1e5) { q += 4; for (let k = 0; k < over; k++) { const f = tv.getUint32(q + 4, true), lv = f & 15; const start = tv.getUint32(q, true); q += 8; let x = ''; if (f & 32) { [x, q] = level(q, lv) } if (lv < 9) s += `<w:lvlOverride w:ilvl="${lv}">${f & 16 && !(f & 32) ? `<w:startOverride w:val="${start}"/>` : ''}${x}</w:lvlOverride>` } }
        const id = known.get(tv.getInt32(l, true)); if (id !== undefined) list += `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${id}"/>${s}</w:num>`
      }
      numbering = `${HEAD}<w:numbering ${NS}>${kinds}${list}</w:numbering>`
    }
  } catch { numbering = '' }

  // ---- parts of the new file
  const files: Record<string, Uint8Array> = {}, kinds = new Map<string, string>([['rels', 'application/vnd.openxmlformats-package.relationships+xml'], ['xml', 'application/xml']]), parts: [string, string][] = []
  /** The ties of the part being written: pictures, heads and feet. */
  let ties: string[] = [], ids2 = 0
  const tie = (type: string, target: string, ext = false) => { const id = `rId${ties.length + 1}`; ties.push(`<Relationship Id="${id}" Type="${REL}${type}" Target="${esc(target)}"${ext ? ' TargetMode="External"' : ''}/>`); return id }
  const had = new Map<string, string>()
  const media = (d: Uint8Array, key: string) => { let p = had.get(key); if (!p) { const [ext, type] = KIND(d); kinds.set(ext, type); p = `media/image${had.size + 1}.${ext}`; files['word/' + p] = d; had.set(key, p) } const was = ties.findIndex((x) => x.includes(`"${p}"`)); return was >= 0 ? `rId${was + 1}` : tie('image', p) }
  const picXml = (rid: string, w: number, hh: number, crop = '', turn = 0, n = ++ids2, glow = '') => `<pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="Picture ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"${glow ? `>${glow}</a:blip>` : '/>'}${crop}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm${turn ? ` rot="${turn}"` : ''}><a:off x="0" y="0"/><a:ext cx="${w}" cy="${hh}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`
  const graphic = (kind: string, s: string) => `<a:graphic><a:graphicData uri="${kind}">${s}</a:graphicData></a:graphic>`, PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture', WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
  const inline = (at: number): string => {
    if (!data || at + 0x44 > data.length) return ''; const d = dv(data), len = d.getInt32(at, true), head = d.getUint16(at + 4, true), g = [0x1c, 0x1e].map((k) => d.getUint16(at + k, true)), m = [0x20, 0x22].map((k) => d.getUint16(at + k, true) || 1000), stop = Math.min(data.length, at + len)
    const props = new Map<number, number>(), name = d.getUint16(at + 6, true) === 0x66 ? 1 + data[at + head] : 0
    for (let o = at + head + name; o + 8 < stop;) {
      const kind = d.getUint16(o + 2, true), n = d.getUint32(o + 4, true); if (kind === 0xf004) { for (let q = o + 8; q + 8 < o + 8 + n && q + 8 < stop; q += 8 + d.getUint32(q + 4, true)) if (d.getUint16(q + 2, true) === 0xf00b) for (let i = 0; i < d.getUint16(q, true) >> 4 && q + 14 + i * 6 <= stop; i++) props.set(d.getUint16(q + 8 + i * 6, true) & 0x3fff, d.getInt32(q + 10 + i * 6, true)) }
      const f = blipBytes(data, o)
      if (f?.length) {
        const crop = cropped(props), cut = [0x24, 0x26, 0x28, 0x2a].map((k) => d.getInt16(at + k, true)), w = Math.max(1, Math.round((g[0] - cut[0] - cut[2]) * m[0] / 1000) * 635), hh = Math.max(1, Math.round((g[1] - cut[1] - cut[3]) * m[1] / 1000) * 635), rid = media(f, 'd' + o), n2 = ++ids2
        return `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${hh}"/><wp:docPr id="${n2}" name="Picture ${n2}"/>${graphic(PIC, picXml(rid, w, hh, crop, 0, n2, light(props)))}</wp:inline></w:drawing>`
      }
      o += 8 + n
    }
    return ''
  }
  /** A box to tick, a list or a field to fill in. */
  const form = (at: number): string => {
    if (!data || at + 90 > data.length) return ''; const d = dv(data); let o = at + d.getUint16(at + 4, true); if (d.getUint32(o, true) !== 0xffffffff) return ''
    const bits = d.getUint16(o + 4, true), type = bits & 3, res = (bits >> 2) & 31, size = d.getUint16(o + 8, true), str = () => { const n = d.getUint16(o, true), s = wide.decode(data.subarray(o + 2, o + 2 + n * 2)); o += 4 + n * 2; return s }; o += 10
    const name = str(), def = type ? 0 : str(), usual = type ? d.getUint16(o, true) : 0, head = `<w:name w:val="${esc(name)}"/><w:enabled/>`
    return `<w:ffData>${head}${type === 1 ? `<w:checkBox>${bits & 0x400 && size ? `<w:size w:val="${size}"/>` : '<w:sizeAuto/>'}<w:default w:val="${usual ? 1 : 0}"/>${res === 25 ? '' : `<w:checked w:val="${res ? 1 : 0}"/>`}</w:checkBox>` : type === 2 ? `<w:ddList>${res === 25 ? '' : `<w:result w:val="${res}"/>`}</w:ddList>` : `<w:textInput>${def ? `<w:default w:val="${esc(String(def))}"/>` : ''}</w:textInput>`}</w:ffData>`
  }

  // ---- things that float: pictures, boxes with words, lines and shapes
  const shapes = new Map<number, Shape>(), blips: (Uint8Array | null)[] = []
  try {
    const [o, n] = fc(50), end = o + n
    const group = (at: number, to: number): Shape[] => { const l: Shape[] = []; for (let q = at; q + 8 <= to; q += 8 + tv.getUint32(q + 4, true)) { const k = tv.getUint16(q + 2, true), z = Math.min(to, q + 8 + tv.getUint32(q + 4, true)); if (k === 0xf004) l.push(readShape(t, q + 8, z)); else if (k === 0xf003) { const g = group(q + 8, z), top = g.shift(); if (top) { top.kids = g; l.push(top) } } } return l }
    if (n > 8) {
      const z = o + 8 + tv.getUint32(o + 4, true)
      for (let q = o + 8; q + 8 <= z; q += 8 + tv.getUint32(q + 4, true)) if (tv.getUint16(q + 2, true) === 0xf001) for (let e = q + 8, to = q + 8 + tv.getUint32(q + 4, true); e + 8 <= to; e += 8 + tv.getUint32(e + 4, true)) { const far = tv.getUint32(e + 8 + 28, true), size = tv.getUint32(e + 4, true); blips.push(size > 36 + t[e + 41] ? blipBytes(t, e) : far < b.length ? blipBytes(b, far) : null) }
      for (let q = z; q + 9 < end;) { q++; const to = Math.min(end, q + 8 + tv.getUint32(q + 4, true)); if (tv.getUint16(q + 2, true) !== 0xf002) break; for (let k = q + 8; k + 8 <= to; k += 8 + tv.getUint32(k + 4, true)) if (tv.getUint16(k + 2, true) === 0xf003) for (const s of group(k + 8, k + 8 + tv.getUint32(k + 4, true))) { const put = (x: Shape) => { x.order = shapes.size + 1; shapes.set(x.id, x); x.kids?.forEach(put) }; put(s) } q = to }
    }
  } catch { /* what was read until here */ }
  const places = (i: number, from: number, size: number) => { const [o, n] = fc(i), c = Math.floor((n - 4) / (4 + size)), m = new Map<number, number>(); for (let k = 0; k < c; k++) m.set(from + tv.getUint32(o + k * 4, true), o + (c + 1) * 4 + k * size); return m }
  const cps = (i: number, size: number) => { const [o, n] = fc(i), c = n > 4 ? Math.floor((n - 4) / (4 + size)) : -1; return Array.from({ length: c + 1 }, (_, k) => tv.getUint32(o + k * 4, true)) }
  const spots = new Map([...places(40, TEXT, 26), ...places(41, HEADER, 26)]), boxes = cps(56, 22), hboxes = cps(58, 22)
  const ink = (n: number) => `<a:srgbClr val="${[n & 255, (n >> 8) & 255, (n >> 16) & 255].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()}"/>`
  /** A color that lets the paper through, as the color one sees. */
  const faded = (n: number, a = 65536) => [0, 8, 16].reduce((s, k) => s | (Math.round(255 - (255 - ((n >> k) & 255)) * (Math.max(0, Math.min(65536, a)) / 65536)) << k), 0)
  const floating = (cp: number, within = false): string => {
    const at = spots.get(cp); if (at === undefined) return ''; const s = shapes.get(tv.getUint32(at, true)); if (!s) return ''
    const r = [1, 2, 3, 4].map((k) => tv.getInt32(at + k * 4, true)), f = tv.getUint16(at + 20, true), bx = (f >> 1) & 3, by = (f >> 3) & 3, wr = (f >> 5) & 15, side = (f >> 9) & 15, whole = s, tied = (k: number, d: number) => { const x = s.props.get(k); return x === undefined ? d : x }, under = ((f >> 14) & 1) !== 0 || flag(s, 959, 32, false)
    // Newer files of this kind say better where a thing stands.
    const overH = ['margin', 'page', 'column', 'character'][tied(912, -1)] ?? ['margin', 'page', 'column'][bx] ?? 'column', overV = ['margin', 'page', 'paragraph', 'line'][tied(914, -1)] ?? ['margin', 'page', 'paragraph'][by] ?? 'paragraph', alignH = ['', 'left', 'center', 'right', 'inside', 'outside'][tied(911, 0)] ?? '', alignV = ['', 'top', 'center', 'bottom', 'inside', 'outside'][tied(913, 0)] ?? ''
    const one = (s: Shape, x: number, y: number, X: number, Y: number): string => {
      if (s.kids) { const g = s.group ?? [0, 0, 1, 1], kx = (X - x) / (g[2] - g[0] || 1), ky = (Y - y) / (g[3] - g[1] || 1); return s.kids.map((c) => { const q = c.child ?? [0, 0, 0, 0]; return one(c, x + (q[0] - g[0]) * kx, y + (q[1] - g[1]) * ky, x + (q[2] - g[0]) * kx, y + (q[3] - g[1]) * ky) }).join('') }
      const p = s.props, E = (n: number) => Math.round(n * 635), lie = ((((p.get(4) ?? 0) / 65536) % 180) + 180) % 180; if (lie >= 45 && lie < 135) { const cx = (x + X) / 2, cy = (y + Y) / 2, a = Math.abs(X - x) / 2, c = Math.abs(Y - y) / 2; x = cx - c; X = cx + c; y = cy - a; Y = cy + a } // Lying on its side, the place given is that of the standing one.
      const w = E(Math.abs(X - x)), hh = E(Math.abs(Y - y)), n = ++ids2, pib = p.get(260), img = pib ? blips[pib - 1] : null, tx = p.get(128) ? p.get(128)! >>> 16 : 0, story = cp >= HEADER && cp < HEADER + long[2] ? hboxes : boxes, from = cp >= HEADER && cp < HEADER + long[2] ? HBOX : BOX
      const turn = Math.round(turned(s) * 60000); let inner = ''
      if (img?.length) inner = graphic(PIC, picXml(media(img, 'b' + pib), w, hh, cropped(p), turn, n, light(p)))
      else {
        if (!w && !hh) return ''
        const art = artText(s), filled = flag(s, 447, 16, s.kind !== 75), lined = flag(s, 511, 8, s.kind !== 75), points = Math.max(8, Math.min(Math.round((Math.abs(Y - y) / 20) * 0.8), Math.round((Math.abs(X - x) / 20 / Math.max(1, art.length)) * 1.7)))
        const words = art ? `<wps:txbx><w:txbxContent><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="${/val="(\w+)"/.exec(ink(faded(p.get(385) ?? 0, p.get(386))))![1]}"/><w:sz w:val="${points * 2}"/></w:rPr><w:t>${esc(art)}</w:t></w:r></w:p></w:txbxContent></wps:txbx>` : tx && story[tx] !== undefined ? `<wps:txbx><w:txbxContent>${tell(from + story[tx - 1], from + story[tx]) || '<w:p/>'}</w:txbxContent></wps:txbx>` : ''
        if (!filled && !lined && !words) return ''
        inner = graphic(WPS, `<wps:wsp><wps:cNvPr id="${n}" name="Shape ${n}"/><wps:cNvSpPr${words ? ' txBox="1"' : ''}/><wps:spPr><a:xfrm${turn ? ` rot="${turn}"` : ''}${flips(s)}><a:off x="0" y="0"/><a:ext cx="${w}" cy="${hh}"/></a:xfrm>${art ? '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln>' : geometry(s, w, hh) + paint(s, ink, filled, lined, (k) => (blips[k - 1]?.length ? media(blips[k - 1]!, 'b' + k) : ''))}</wps:spPr>${words}<wps:bodyPr lIns="${art ? 0 : p.get(129) ?? 91440}" tIns="${art ? 0 : p.get(130) ?? 45720}" rIns="${art ? 0 : p.get(131) ?? 91440}" bIns="${art ? 0 : p.get(132) ?? 45720}" anchor="t">${flag(s, 191, 2, false) ? '<a:spAutoFit/>' : ''}</wps:bodyPr></wps:wsp>`)
      }
      const wrap = wr === 1 ? '<wp:wrapTopAndBottom/>' : wr === 3 ? '<wp:wrapNone/>' : `<wp:wrapSquare wrapText="${['bothSides', 'left', 'right', 'largest'][side] ?? 'bothSides'}"/>`
      const d = `<w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="${1000 + s.order}" behindDoc="${under ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="${overH}">${alignH && s === whole ? `<wp:align>${alignH}</wp:align>` : `<wp:posOffset>${E(Math.min(x, X))}</wp:posOffset>`}</wp:positionH><wp:positionV relativeFrom="${overV}">${alignV && s === whole ? `<wp:align>${alignV}</wp:align>` : `<wp:posOffset>${E(Math.min(y, Y))}</wp:posOffset>`}</wp:positionV><wp:extent cx="${w}" cy="${hh}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>${wrap}<wp:docPr id="${n}" name="${img ? 'Picture' : 'Shape'} ${n}"/><wp:cNvGraphicFramePr/>${inner}</wp:anchor></w:drawing>`
      if (within && !whole.kids) { const e = `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${hh}"/><wp:docPr id="${n}" name="${img ? 'Picture' : 'Shape'} ${n}"/><wp:cNvGraphicFramePr/>${inner}</wp:inline></w:drawing>`; return `<w:r>${img ? e : `<mc:AlternateContent><mc:Choice Requires="wps">${e}</mc:Choice></mc:AlternateContent>`}</w:r>` }
      return `<w:r>${img ? d : `<mc:AlternateContent><mc:Choice Requires="wps">${d}</mc:Choice></mc:AlternateContent>`}</w:r>`
    }
    return one(s, r[0], r[1], r[2], r[3])
  }

  // ---- marks at places in the text
  const sttb = (i: number): string[] => { const [o, n] = fc(i), l: string[] = []; if (n < 6) return l; const two = tv.getUint16(o, true) === 0xffff; let at = o + (two ? 2 : 0); const c = tv.getUint16(at, true), ex = tv.getUint16(at + 2, true); at += 4; for (let k = 0; k < c && at < o + n; k++) { const len = two ? tv.getUint16(at, true) : t[at]; at += two ? 2 : 1; l.push((two ? wide : ansi).decode(t.subarray(at, at + len * (two ? 2 : 1)))); at += len * (two ? 2 : 1) + ex } return l }
  const people = sttb(51), marks = new Map<number, string>(), mark = (cp: number, s: string) => marks.set(cp, (marks.get(cp) ?? '') + s)
  { const names = sttb(21), [a, n] = fc(22), [z, m] = fc(23), c = Math.floor((n - 4) / 8), ce = (m - 4) / 4; for (let i = 0; i < c && i < names.length; i++) { const to = tv.getUint16(a + (c + 1) * 4 + i * 4, true); if (to >= ce) continue; mark(tv.getUint32(a + i * 4, true), `<w:bookmarkStart w:id="${i}" w:name="${esc(names[i])}"/>`); mark(tv.getUint32(z + to * 4, true), `<w:bookmarkEnd w:id="${i}"/>`) } }
  const noteAt = new Map([...places(2, TEXT, 2).keys()].map((cp, i) => [cp, i + 1])), endAt = new Map([...places(46, TEXT, 2).keys()].map((cp, i) => [cp, i + 1])), annoAt = [...places(4, TEXT, 30)], anno = new Map(annoAt.map(([cp], i) => [cp, i]))
  const time = (n: number) => { const p = (x: number) => String(x).padStart(2, '0'); return n ? `${1900 + ((n >> 20) & 511)}-${p((n >> 16) & 15)}-${p((n >> 11) & 31)}T${p((n >> 6) & 31)}:${p(n & 63)}:00Z` : '' }
  const ends = new Map<number, string>()

  /** The words from one place to another, with all that hangs on them. */
  function tell(from: number, to: number): string {
    interface Row { cells: string[]; p: Pars }
    const levels: { rows: Row[]; cells: string[]; body: string }[] = [{ rows: [], cells: [], body: '' }], top = () => levels[levels.length - 1]
    const shut = (d: number) => { while (levels.length - 1 > d) { const l = levels.pop()!; if (l.body) l.cells.push(l.body); if (l.cells.length) l.rows.push({ cells: l.cells, p: pars() }); top().body += l.rows.length ? table(l.rows) : '' } }
    let line = '', run = '', look = '', wrap: [string, string] = ['', ''], lastRow = false; const field: boolean[] = [], forms: number[] = [], codes: string[] = []
    const flush = () => { if (run) line += wrap[0] + `<w:r>${look}${run}</w:r>` + wrap[1]; run = '' }
    const parOf = (fcAt: number, pc: Piece): Pars => {
      const r = seek(pap, fcAt), p = pars(); p.style = 0
      const eat = (src: Uint8Array, at: number, end: number) => { for (const x of ops(src, at, end)) { if (x.op === 0x4600) { p.style = dv(x.b).getUint16(x.at, true); continue } if ((x.op === 0x6645 || x.op === 0x6646) && data) { const o = dv(x.b).getUint32(x.at, true); if (o + 2 < data.length) eat(data, o + 2, o + 2 + dv(data).getUint16(o, true)); continue } onPar(p, x) } }
      if (r?.at) { let o = r.at, l = b[o]; if (l === 0) { l = b[o + 1] * 2; o += 2 } else { l = l * 2 - 1; o += 1 } p.style = v.getUint16(o, true); eat(b, o + 2, o + l) }
      if (pc.prm & 1 && extra[pc.prm >> 1]) { const [x, y] = extra[pc.prm >> 1]; for (const q of ops(t!, x, y)) if (((q.op >> 10) & 7) !== 2) { if (q.op === 0x4600) p.style = dv(q.b).getUint16(q.at, true); else onPar(p, q) } }
      return p
    }
    const endPar = (fcAt: number, pc: Piece, c: string, cp: number, mark: string) => {
      flush(); const p = parOf(fcAt, pc), depth = p.table || p.depth ? Math.max(1, p.depth ?? 1) : 0, row = p.ttp || p.rowEnd, cell = !row && depth > 0 && (c === '\x07' || (p.cellEnd && depth > 1))
      if (row) { shut(depth); while (levels.length - 1 < depth) levels.push({ rows: [], cells: [], body: '' }); const l = top(); if (l.body) { l.cells.push(l.body); l.body = '' } l.rows.push({ cells: l.cells, p }); l.cells = []; line = ''; lastRow = true; return }
      shut(depth); while (levels.length - 1 < depth) levels.push({ rows: [], cells: [], body: '' })
      const s = idOf(p.style!) === normal ? undefined : idOf(p.style!), sect = cp < TEXT + long[0] ? ends.get(cp + 1) ?? '' : ''
      top().body += `<w:p>${parXml(p, s, mark + sect)}${line}</w:p>`; line = ''; lastRow = false
      if (cell) { const l = top(); l.cells.push(l.body); l.body = '' }
    }
    for (let cp = from; cp < to;) {
      const pc = pieceAt(cp); if (!pc) break
      const at = pc.at + (cp - pc.cp) * pc.w, r = seek(chp, at), stop = Math.min(to, pc.end, r ? cp + Math.max(1, Math.ceil((r.to - at) / pc.w)) : pc.end), s = (pc.w === 1 ? ansi : wide).decode(b!.subarray(at, pc.at + (stop - pc.cp) * pc.w)), q = seek(pap, at)
      const style = q?.at ? v.getUint16(q.at + (b![q.at] === 0 ? 2 : 1), true) : 0, c = chars(), eat = (x: Op) => onChar(c, x, font, (k) => toggled(c.style, k) !== toggled(style, k)); if (r?.at) for (const x of ops(b!, r.at + 1, r.at + 1 + b![r.at])) eat(x)
      if (pc.prm & 1 && extra[pc.prm >> 1]) { const [x, y] = extra[pc.prm >> 1]; for (const o of ops(t!, x, y)) if (((o.op >> 10) & 7) === 2) eat(o) }
      const now = charXml(c, idOf), tag = (k: string, who: number, when: number): [string, string] => [`<w:${k} w:id="${9000 + ++ids2}" w:author="${esc(people[who] ?? 'Unknown')}"${time(when) ? ` w:date="${time(when)}"` : ''}>`, `</w:${k}>`], outer: [string, string] = c.del ? tag('del', c.whoDel || c.who, c.whenDel || c.when) : c.ins ? tag('ins', c.who, c.when) : ['', '']
      if (now !== look || outer[0] || wrap[0]) { flush(); look = now; wrap = outer }
      let text = ''; const say = (x: string) => { put(); run += x }, alone = (x: string) => { put(); flush(); run = x; flush() }, put = () => { if (text) { if (field[field.length - 1]) codes[codes.length - 1] += text; const k = field[field.length - 1] ? 'instrText' : c.del ? 'delText' : 't'; run += `<w:${k} xml:space="preserve">${esc(text)}</w:${k}>` } text = '' }
      for (let i = 0; i < s.length; i++) {
        const ch = s[i], code = ch.charCodeAt(0), here = cp + i, m = marks.get(here)
        if (m) { put(); flush(); line += m }
        if (code >= 32) { if (ch === '(' && c.sym) say(c.sym); else text += ch; continue }
        switch (code) {
          case 9: say('<w:tab/>'); break
          case 11: say('<w:br/>'); break
          case 14: say('<w:br w:type="column"/>'); break
          case 30: say('<w:noBreakHyphen/>'); break
          case 31: say('<w:softHyphen/>'); break
          case 0x13: alone('<w:fldChar w:fldCharType="begin"/>'); forms.push(line.length); codes.push(''); field.push(true); break
          case 0x14: if (field.length) { alone('<w:fldChar w:fldCharType="separate"/>'); field[field.length - 1] = false } break
          case 0x15: if (field.length) { alone('<w:fldChar w:fldCharType="end"/>'); field.pop(); forms.pop(); codes.pop() } break
          case 1: if (c.pic !== undefined && c.data && field[field.length - 1]) { const f = form(c.pic), at = forms[forms.length - 1], mark = '<w:fldChar w:fldCharType="begin"/>', i = line.lastIndexOf(mark, at); if (f && i >= 0) line = line.slice(0, i) + `<w:fldChar w:fldCharType="begin">${f}</w:fldChar>` + line.slice(i + mark.length) } else if (c.pic !== undefined && !c.data) { const d = inline(c.pic); if (d && !field[field.length - 1]) say(d) } break
          case 2: { const n = noteAt.get(here), e = endAt.get(here); say(n ? `<w:footnoteReference w:id="${n}"/>` : e ? `<w:endnoteReference w:id="${e}"/>` : here >= END && here < END + long[5] ? '<w:endnoteRef/>' : '<w:footnoteRef/>'); break }
          case 3: say('<w:separator/>'); break
          case 4: say('<w:continuationSeparator/>'); break
          case 5: { const n = anno.get(here); if (n !== undefined) { put(); flush(); line += `<w:commentRangeStart w:id="${n}"/><w:commentRangeEnd w:id="${n}"/>`; say(`<w:commentReference w:id="${n}"/>`) } break }
          case 8: { put(); flush(); line += floating(here, /^\s*SHAPE\b/.test(codes[codes.length - 1] ?? '')); break }
          case 12: if (!ends.has(here + 1) || here >= TEXT + long[0]) { say('<w:br w:type="page"/>'); break } // falls through
          case 7: case 13: put(); endPar(at + i * pc.w, pc, ch, here, (c.del ? now.replace('<w:rPr>', `<w:rPr>${outer[0].replace(/>$/, '/>')}`) || `<w:rPr>${outer[0].replace(/>$/, '/>')}</w:rPr>` : c.ins ? now.replace('<w:rPr>', `<w:rPr>${outer[0].replace(/>$/, '/>')}`) || `<w:rPr>${outer[0].replace(/>$/, '/>')}</w:rPr>` : now))
        }
      }
      put(); cp = stop
    }
    flush(); shut(0); if (line) top().body += `<w:p>${line}</w:p>`; else if (lastRow) top().body += '<w:p/>'
    return levels[0].body
  }

  /** Rows that follow each other, as a table. */
  const table = (rows: { cells: string[]; p: Pars }[]): string => {
    interface Def { edges: number[]; cells: number[]; brd: ([string, number, number, string] | null)[][]; shd: (string | undefined)[]; va: (string | undefined)[]; vm: number[]; pad: string[]; x: string; tbl: string; grid: string; head: string }
    const SIDES = ['top', 'left', 'bottom', 'right'], read = (r: { cells: string[]; p: Pars }): Def => {
      const d: Def = { edges: [], cells: [], brd: [], shd: [], va: [], vm: [], pad: [], x: '', tbl: '', grid: '', head: '' }; let gap: number | undefined, all6 = '', jc = '', left: number | undefined, wid = '', fixed = true, mar = '', height = ''
      for (const { op, b, at, n } of r.p.rows) {
        const v = dv(b), one = b[at], two = n > 1 ? v.getUint16(at, true) : one, int = n > 1 ? v.getInt16(at, true) : one, run = (from: number, to: number, f: (i: number) => void) => { for (let i = from; i < Math.min(to, 64); i++) f(i) }
        switch (op) {
          case 0xd608: { const m = one; d.edges = []; d.cells = []; d.brd = []; for (let i = 0; i <= m && at + 3 + i * 2 <= at + n; i++) d.edges.push(v.getInt16(at + 1 + i * 2, true)); for (let i = 0; i < m; i++) { const o = at + 3 + m * 2 + i * 20, ok = o + 20 <= at + n; d.cells.push(o + 2 <= at + n ? v.getUint16(o, true) : 0); d.brd.push(ok ? [4, 8, 12, 16].map((q) => (b[o + q + 1] === 255 || (!b[o + q] && !b[o + q + 1]) ? null : brc80(b, o + q))) : []) } break }
          case 0xd605: case 0xd613: { const old = op === 0xd605; all6 = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((k, i) => (at + (i + 1) * (old ? 4 : 8) <= at + n ? edge(k, old ? brc80(b, at + i * 4) : brc(b, at + i * 8)) : '')).join(''); break }
          case 0x5400: case 0x548a: jc = ['', 'center', 'right'][two] ?? ''; break
          case 0x9601: { const by = int - (d.edges[0] ?? 0); if (d.edges.length) d.edges = d.edges.map((x) => x + by); left = int; break }
          case 0x9602: gap = int; break
          case 0x3403: case 0x3466: if (one) d.x = '<w:cantSplit/>'; break
          case 0x3404: if (one) d.head = '<w:tblHeader/>'; break
          case 0x9407: if (int) height = `<w:trHeight w:val="${Math.abs(int)}"${int < 0 ? ' w:hRule="exact"' : ' w:hRule="atLeast"'}/>`; break
          case 0xf614: if (one === 2 || one === 3) wid = `<w:tblW w:w="${v.getUint16(at + 1, true)}" w:type="${one === 2 ? 'pct' : 'dxa'}"/>`; break
          case 0x3615: fixed = !one; break
          case 0xd609: for (let i = 0; i * 2 + 2 <= n; i++) d.shd[i] = shade(b, at + i * 2, true) ?? d.shd[i]; break
          case 0xd612: case 0xd616: case 0xd60c: { const from = op === 0xd612 ? 0 : op === 0xd616 ? 22 : 44; for (let i = 0; i * 10 + 10 <= n; i++) d.shd[from + i] = shade(b, at + i * 10, false); break }
          case 0xd62b: d.vm[b[at]] = b[at + 1]; break
          case 0xd62c: run(b[at], b[at + 1], (i) => { d.va[i] = ['top', 'center', 'bottom'][b[at + 2]] }); break
          case 0xd62f: { const e = brc(b, at + 3); run(b[at], b[at + 1], (i) => SIDES.forEach((_, k) => { if (b[at + 2] & (1 << k)) (d.brd[i] ??= [])[k] = e })); break }
          case 0xd620: { const e = brc80(b, at + 3); run(b[at], b[at + 1], (i) => SIDES.forEach((_, k) => { if (b[at + 2] & (1 << k)) (d.brd[i] ??= [])[k] = e })); break }
          case 0xd634: SIDES.forEach((k, i) => { if (b[at + 2] & (1 << i) && b[at + 3] === 3) mar += `<w:${k} w:w="${v.getUint16(at + 4, true)}" w:type="dxa"/>` }); break
          case 0xd632: run(b[at], b[at + 1], (c) => SIDES.forEach((k, i) => { if (b[at + 2] & (1 << i) && b[at + 3] === 3) d.pad[c] = (d.pad[c] ?? '') + `<w:${k} w:w="${v.getUint16(at + 4, true)}" w:type="dxa"/>` })); break
          case 0x5624: run(b[at] + 1, b[at + 1], (i) => { d.cells[i] = (d.cells[i] ?? 0) | 2 }); if (d.cells[b[at]] !== undefined) d.cells[b[at]] |= 1; break
        }
      }
      if (!d.edges.length) d.edges = r.cells.map((_, i) => i * 2000).concat(r.cells.length * 2000)
      while (d.edges.length <= r.cells.length) d.edges.push(d.edges[d.edges.length - 1] + 1000)
      const pads = SIDES.map((k) => new RegExp(`<w:${k} [^>]*>`).exec(mar)?.[0] ?? (gap !== undefined && gap !== 108 && (k === 'left' || k === 'right') ? `<w:${k} w:w="${Math.max(0, gap)}" w:type="dxa"/>` : '')), sorted = pads.join(''), inset = +(/w:w="(\d+)"/.exec(pads[1])?.[1] ?? 108)
      d.x = `${d.x}${height}${d.head}`; d.tbl = `${wid || '<w:tblW w:w="0" w:type="auto"/>'}${jc ? `<w:jc w:val="${jc}"/>` : ''}<w:tblInd w:w="${(left ?? d.edges[0]) + inset}" w:type="dxa"/>${all6 ? `<w:tblBorders>${all6}</w:tblBorders>` : ''}${fixed ? '<w:tblLayout w:type="fixed"/>' : ''}${sorted ? `<w:tblCellMar>${sorted}</w:tblCellMar>` : ''}`; return d
    }
    const defs = rows.map(read), lines: number[] = []; for (const x of [...new Set(defs.flatMap((d) => d.edges))].sort((a, b) => a - b)) if (!lines.length || x - lines[lines.length - 1] > 12) lines.push(x)
    const col = (x: number) => { let k = 0; while (k < lines.length - 1 && lines[k + 1] <= x + 12) k++; return k }
    const body = rows.map((r, i) => {
      const d = defs[i], lead = col(d.edges[0]), tail = lines.length - 1 - col(d.edges[r.cells.length] ?? d.edges[d.edges.length - 1]); let out = ''
      for (let k = 0; k < r.cells.length; k++) {
        const tc = d.cells[k] ?? 0; if (tc & 2 && !(tc & 1) && k) continue
        let to = k + 1; while (to < r.cells.length && (d.cells[to] ?? 0) & 2 && !((d.cells[to] ?? 0) & 1)) to++
        const span = Math.max(1, col(d.edges[to]) - col(d.edges[k])), vm = d.vm[k] ?? (tc & 0x20 ? (tc & 0x40 ? 3 : 1) : 0), e = SIDES.map((s, j) => { const q = d.brd[j === 3 ? to - 1 : k]?.[j]; return q ? edge(s, q) : '' }).join(''), va = d.va[k] ?? ['', 'center', 'bottom'][(tc >> 7) & 3], pad = d.pad[k] ? SIDES.map((s) => new RegExp(`<w:${s} [^>]*>`).exec(d.pad[k])?.[0] ?? '').join('') : '', dir = (tc >> 2) & 7
        out += `<w:tc><w:tcPr><w:tcW w:w="${Math.max(0, d.edges[to] - d.edges[k])}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${vm ? `<w:vMerge${vm === 3 ? ' w:val="restart"' : ''}/>` : ''}${e ? `<w:tcBorders>${e}</w:tcBorders>` : ''}${d.shd[k] ?? ''}${pad ? `<w:tcMar>${pad}</w:tcMar>` : ''}${dir === 1 ? '<w:textDirection w:val="tbRl"/>' : dir === 3 ? '<w:textDirection w:val="btLr"/>' : ''}${va ? `<w:vAlign w:val="${va}"/>` : ''}</w:tcPr>${/<\/w:p>$|<w:p\/>$/.test(r.cells[k]) ? r.cells[k] : r.cells[k] + '<w:p/>'}</w:tc>`
      }
      return `<w:tr>${d.x || lead || tail > 0 ? `<w:trPr>${lead ? `<w:gridBefore w:val="${lead}"/>` : ''}${tail > 0 ? `<w:gridAfter w:val="${tail}"/>` : ''}${d.x}</w:trPr>` : ''}${out || '<w:tc><w:p/></w:tc>'}</w:tr>`
    }).join('')
    return `<w:tbl><w:tblPr>${defs[0].tbl}</w:tblPr><w:tblGrid>${lines.slice(1).map((x, i) => `<w:gridCol w:w="${x - lines[i]}"/>`).join('')}</w:tblGrid>${body}</w:tbl>`
  }

  // ---- sections with their heads and feet
  const mainTies = ties, part = (name: string, type: string, rel: string, xml: () => string) => { ties = []; const s = xml(); files[`word/${name}.xml`] = strToU8(HEAD + s); if (ties.length) files[`word/_rels/${name}.xml.rels`] = strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${ties.join('')}</Relationships>`); ties = mainTies; parts.push([`/word/${name}.xml`, `application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml`]); return tie(rel, name + '.xml') }
  const heads = cps(11, 0), story = (i: number) => (heads[i + 1] > heads[i] && heads[i + 1] - heads[i] > 1 ? [HEADER + heads[i], HEADER + heads[i + 1] - 1] : null); let even = false, tabs = 720, apart = true, lastSect = '', nHead = 0
  { const [o, n] = fc(31); if (n > 12) { even = (t[o] & 1) !== 0; tabs = tv.getUint16(o + 10, true) || 720; apart = n < 514 || (tv.getUint32(o + 510, true) & 4) !== 0 } }
  { const at = cps(6, 12), [o] = fc(6), c = at.length - 1
    for (let i = 0; i < c; i++) {
      const sepx = tv.getUint32(o + (c + 1) * 4 + i * 12 + 2, true), g: Record<string, number> = { w: 12240, h: 15840, l: 1800, r: 1800, t: 1440, b: 1440, gut: 0, hd: 720, ft: 720, kind: 2, cols: 0, gap: 720, even: 1 }, cw: number[] = [], cs: number[] = []; let more = '', title = false, fmt = '', rows = ''
      if (sepx !== 0xffffffff && sepx + 2 < b.length) for (const { op, b: src, at: q, n } of ops(b, sepx + 2, sepx + 2 + v.getUint16(sepx, true))) {
        const w = dv(src), one = src[q], two = n > 1 ? w.getUint16(q, true) : one, int = n > 1 ? w.getInt16(q, true) : one, key = ({ 0xb01f: 'w', 0xb020: 'h', 0xb021: 'l', 0xb022: 'r', 0x9023: 't', 0x9024: 'b', 0xb025: 'gut', 0xb017: 'hd', 0xb018: 'ft', 0x3009: 'kind', 0x500b: 'cols', 0x900c: 'gap', 0x301d: 'dir', 0x3005: 'even', 0x3019: 'line', 0x3011: 're', 0x501c: 'start' } as Record<number, string>)[op]
        if (key) g[key] = op === 0x9023 || op === 0x9024 ? int : two; else if (op === 0x300a) title = one > 0; else if (op === 0x300e) fmt = NFC[one] ?? ''; else if (op === 0xf203) cw[one] = w.getUint16(q + 1, true); else if (op === 0xf204) cs[one] = w.getUint16(q + 1, true); else if (op === 0x301a && one) more += `<w:vAlign w:val="${['top', 'center', 'both', 'bottom'][one] ?? 'top'}"/>`; else if (op === 0x5015 && two) rows = `<w:lnNumType w:countBy="${two}"/>`
      }
      const refs = ([[0, 'header', 'even'], [1, 'header', 'default'], [2, 'footer', 'even'], [3, 'footer', 'default'], [4, 'header', 'first'], [5, 'footer', 'first']] as [number, string, string][]).map(([k, kind, type]) => { const s = story(6 + i * 6 + k); if (!s) return ''; const id = part(`${kind}${++nHead}`, kind, kind, () => `<w:${kind === 'header' ? 'hdr' : 'ftr'} ${NS}>${tell(s[0], s[1]) || '<w:p/>'}</w:${kind === 'header' ? 'hdr' : 'ftr'}>`); return `<w:${kind}Reference w:type="${type}" r:id="${id}"/>` }).join('')
      const cols = g.cols ? (g.even || cw.length <= g.cols ? `<w:cols w:num="${g.cols + 1}" w:space="${g.gap}"${g.line ? ' w:sep="1"' : ''}/>` : `<w:cols w:num="${g.cols + 1}" w:equalWidth="0"${g.line ? ' w:sep="1"' : ''}>${cw.map((x, k) => `<w:col w:w="${x}"${cs[k] !== undefined ? ` w:space="${cs[k]}"` : ''}/>`).join('')}</w:cols>`) : '<w:cols w:space="720"/>'
      const s = `<w:sectPr>${refs}<w:type w:val="${['continuous', 'nextColumn', 'nextPage', 'evenPage', 'oddPage'][g.kind] ?? 'nextPage'}"/><w:pgSz w:w="${g.w}" w:h="${g.h}"${g.dir === 2 || g.w > g.h ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${g.t}" w:right="${g.r}" w:bottom="${g.b}" w:left="${g.l}" w:header="${g.hd}" w:footer="${g.ft}" w:gutter="${g.gut}"/>${rows}${fmt && fmt !== 'decimal' || g.re ? `<w:pgNumType${fmt && fmt !== 'decimal' ? ` w:fmt="${fmt}"` : ''}${g.re ? ` w:start="${g.start ?? 1}"` : ''}/>` : ''}${cols}${more}${title ? '<w:titlePg/>' : ''}</w:sectPr>`
      if (i === c - 1) lastSect = s; else ends.set(at[i + 1], s)
    } }

  const body = tell(TEXT, TEXT + long[0])
  const notes = (ref: Map<number, number>, text: number, from: number, name: string, one: string) => { if (!ref.size) return; const at = cps(text, 0); part(name, name, name, () => `<w:${name} ${NS}><w:${one} w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:${one}><w:${one} w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:${one}>${[...ref.values()].map((id) => `<w:${one} w:id="${id}">${at[id] > at[id - 1] ? tell(from + at[id - 1], from + at[id]) || '<w:p/>' : '<w:p/>'}</w:${one}>`).join('')}</w:${name}>`) }
  notes(noteAt, 3, NOTE, 'footnotes', 'footnote'); notes(endAt, 47, END, 'endnotes', 'endnote')
  if (annoAt.length) {
    const at = cps(5, 0), who: string[] = []; { const [o, n] = fc(36); for (let q = o; q + 2 <= o + n;) { const l = tv.getUint16(q, true); who.push(wide.decode(t.subarray(q + 2, q + 2 + l * 2))); q += 2 + l * 2 } }
    part('comments', 'comments', 'comments', () => `<w:comments ${NS}>${annoAt.map(([, o], i) => `<w:comment w:id="${i}" w:author="${esc(who[tv.getUint16(o + 20, true)] || 'Unknown')}" w:initials="${esc(wide.decode(t.subarray(o + 2, o + 2 + Math.min(9, tv.getUint16(o, true)) * 2)))}">${at[i + 1] > at[i] ? tell(ANNO + at[i], ANNO + at[i + 1]) || '<w:p/>' : '<w:p/>'}</w:comment>`).join('')}</w:comments>`)
  }
  part('styles', 'styles', 'styles', () => styleXml().slice(HEAD.length)); if (numbering) part('numbering', 'numbering', 'numbering', () => numbering.slice(HEAD.length))
  part('settings', 'settings', 'settings', () => `<w:settings ${NS}><w:defaultTabStop w:val="${tabs}"/>${even ? '<w:evenAndOddHeaders/>' : ''}<w:compat>${apart ? '<w:doNotUseHTMLParagraphAutoSpacing/>' : ''}<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="12"/></w:compat></w:settings>`)
  files['word/document.xml'] = strToU8(`${HEAD}<w:document ${NS}><w:body>${body || '<w:p/>'}${lastSect}</w:body></w:document>`)
  files['word/_rels/document.xml.rels'] = strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${mainTies.join('')}</Relationships>`)
  const about = summary(all), tag = (n: string, s?: string) => (s ? `<${n}>${esc(s)}</${n}>` : ''); files['docProps/core.xml'] = strToU8(`${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">${tag('dc:title', about[2])}${tag('dc:subject', about[3])}${tag('dc:creator', about[4])}${tag('cp:keywords', about[5])}${tag('dc:description', about[6])}</cp:coreProperties>`)
  files['_rels/.rels'] = strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`)
  files['[Content_Types].xml'] = strToU8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${[...kinds].map(([e, k]) => `<Default Extension="${e}" ContentType="${k}"/>`).join('')}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${parts.map(([p, k]) => `<Override PartName="${p}" ContentType="${k}"/>`).join('')}</Types>`)
  void total; return zipSync({ '[Content_Types].xml': files['[Content_Types].xml'], ...files }) as Bytes
}
/** What stays behind in the old file. */
export function docGone(bytes: Uint8Array): string[] {
  const all = streams(bytes), out: string[] = []; if (all.get('_VBA_PROJECT') || all.get('Macros/VBA/_VBA_PROJECT') || all.get('VBA/_VBA_PROJECT')) out.push('macros')
  const b = all.get('WordDocument'); if (b && new TextDecoder('latin1').decode(b).match(/E\0?M\0?B\0?E\0?D\0? /)) out.push('objects of other programs inside it (their pictures come along)')
  return out
}
