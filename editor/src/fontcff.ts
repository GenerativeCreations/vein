/** The letters of PostScript fonts (.otf): read one by one, and the whole table put together again when some changed. Also those that vary (CFF2). */
import type { Bytes } from './kit'
import { Out, viewOf } from './fontbox'

/** A point of an outline: on it (0), or what bends the line between two that are: 1 in the way of TrueType, 2 of PostScript. */
export interface Pt { x: number; y: number; k: 0 | 1 | 2 }
export type Line = Pt[]
type Dict = { op: number; raw: Uint8Array; n: number[] }[]
interface Font { dict: Dict; priv: Dict; subrs: Uint8Array[]; usual: number; base: number }

const NAMES = '.notdef space exclam quotedbl numbersign dollar percent ampersand quoteright parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore quoteleft a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde exclamdown cent sterling fraction yen florin section currency quotesingle quotedblleft guillemotleft guilsinglleft guilsinglright fi fl endash dagger daggerdbl periodcentered paragraph bullet quotesinglbase quotedblbase quotedblright guillemotright ellipsis perthousand questiondown grave acute circumflex tilde macron breve dotaccent dieresis ring cedilla hungarumlaut ogonek caron emdash AE ordfeminine Lslash Oslash OE ordmasculine ae dotlessi lslash oslash oe germandbls onesuperior logicalnot mu trademark Eth onehalf plusminus Thorn onequarter divide brokenbar degree thorn threequarters twosuperior registered minus eth multiply threesuperior copyright Aacute Acircumflex Adieresis Agrave Aring Atilde Ccedilla Eacute Ecircumflex Edieresis Egrave Iacute Icircumflex Idieresis Igrave Ntilde Oacute Ocircumflex Odieresis Ograve Otilde Scaron Uacute Ucircumflex Udieresis Ugrave Yacute Ydieresis Zcaron aacute acircumflex adieresis agrave aring atilde ccedilla eacute ecircumflex edieresis egrave iacute icircumflex idieresis igrave ntilde oacute ocircumflex odieresis ograve otilde scaron uacute ucircumflex udieresis ugrave yacute ydieresis zcaron exclamsmall Hungarumlautsmall dollaroldstyle dollarsuperior ampersandsmall Acutesmall parenleftsuperior parenrightsuperior twodotenleader onedotenleader zerooldstyle oneoldstyle twooldstyle threeoldstyle fouroldstyle fiveoldstyle sixoldstyle sevenoldstyle eightoldstyle nineoldstyle commasuperior threequartersemdash periodsuperior questionsmall asuperior bsuperior centsuperior dsuperior esuperior isuperior lsuperior msuperior nsuperior osuperior rsuperior ssuperior tsuperior ff ffi ffl parenleftinferior parenrightinferior Circumflexsmall hyphensuperior Gravesmall Asmall Bsmall Csmall Dsmall Esmall Fsmall Gsmall Hsmall Ismall Jsmall Ksmall Lsmall Msmall Nsmall Osmall Psmall Qsmall Rsmall Ssmall Tsmall Usmall Vsmall Wsmall Xsmall Ysmall Zsmall colonmonetary onefitted rupiah Tildesmall exclamdownsmall centoldstyle Lslashsmall Scaronsmall Zcaronsmall Dieresissmall Brevesmall Caronsmall Dotaccentsmall Macronsmall figuredash hypheninferior Ogoneksmall Ringsmall Cedillasmall questiondownsmall oneeighth threeeighths fiveeighths seveneighths onethird twothirds zerosuperior foursuperior fivesuperior sixsuperior sevensuperior eightsuperior ninesuperior zeroinferior oneinferior twoinferior threeinferior fourinferior fiveinferior sixinferior seveninferior eightinferior nineinferior centinferior dollarinferior periodinferior commainferior Agravesmall Aacutesmall Acircumflexsmall Atildesmall Adieresissmall Aringsmall AEsmall Ccedillasmall Egravesmall Eacutesmall Ecircumflexsmall Edieresissmall Igravesmall Iacutesmall Icircumflexsmall Idieresissmall Ethsmall Ntildesmall Ogravesmall Oacutesmall Ocircumflexsmall Otildesmall Odieresissmall OEsmall Oslashsmall Ugravesmall Uacutesmall Ucircumflexsmall Udieresissmall Yacutesmall Thornsmall Ydieresissmall 001.000 001.001 001.002 001.003 Black Bold Book Light Medium Regular Roman Semibold'.split(' ')
/** How the signs of the usual letters are called in the oldest list: what an accent letter is put together from. */
const STANDARD = (c: number) => (c >= 32 && c < 127 ? c - 31 : c >= 161 && c <= 251 ? ({ 161: 96, 162: 97, 163: 98, 164: 99, 165: 100, 166: 101, 167: 102, 168: 103, 169: 104, 170: 105, 171: 106, 172: 107, 173: 108, 174: 109, 175: 110, 177: 111, 178: 112, 179: 113, 180: 114, 182: 115, 183: 116, 184: 117, 185: 118, 186: 119, 187: 120, 188: 121, 189: 122, 191: 123, 193: 124, 194: 125, 195: 126, 196: 127, 197: 128, 198: 129, 199: 130, 200: 131, 202: 132, 203: 133, 205: 134, 206: 135, 207: 136, 208: 137, 225: 138, 227: 139, 232: 140, 233: 141, 234: 142, 235: 143, 241: 144, 245: 145, 248: 146, 249: 147, 250: 148, 251: 149 } as Record<number, number>)[c] ?? 0 : 0)

const number = (v: number): number[] => { v = Math.round(v); return v >= -107 && v <= 107 ? [v + 139] : v >= 108 && v <= 1131 ? [247 + ((v - 108) >> 8), (v - 108) & 255] : v <= -108 && v >= -1131 ? [251 + ((-v - 108) >> 8), (-v - 108) & 255] : [28, (v >> 8) & 255, v & 255] }
const five = (v: number) => [29, (v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
/** A number of a letter's outline, with a part behind the dot where it has one. */
const spot = (v: number): number[] => { const r = Math.round(v * 65536) / 65536; if (Number.isInteger(r) && Math.abs(r) < 32768) return number(r); const w = Math.round(v * 65536); return [255, (w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255] }

export class Cff {
  two: boolean; private b: Bytes; private head: Bytes; names: Uint8Array[] = []; private top: Dict; strings: Uint8Array[] = []; private gsubrs: Uint8Array[]; private chars: Uint8Array[]; private fonts: Font[] = []; private choose: Uint8Array | null = null; private sids: number[] = []; private coding: Bytes | null = null; private vary: Bytes | null = null; private regions: number[] = []
  cid = false
  constructor(b: Bytes) {
    this.b = b; this.two = b[0] === 2; let o = b[2]; this.head = b.slice(0, o)
    if (this.two) { const n = (b[3] << 8) | b[4]; this.top = this.dict(o, o + n); o += n } else { let r = this.index(o); this.names = r.l; r = this.index(r.end); if (r.l.length !== 1) throw new Error('This font is damaged.'); this.top = this.dictOf(r.l[0]); r = this.index(r.end); this.strings = r.l; o = r.end }
    this.gsubrs = this.index(o).l; const at = (op: number) => this.top.find((e) => e.op === op)?.n, chars = at(17); if (!chars) throw new Error('This font is damaged.'); this.chars = this.index(chars[0]).l; const n = this.chars.length
    const fonts = at(1236); this.cid = !!at(1230)
    if (fonts) { for (const d of this.index(fonts[0]).l) this.fonts.push(this.font(this.dictOf(d))); const s = at(1237); if (s) this.choose = this.who(s[0], n) } else this.fonts.push(this.font(this.top))
    const store = at(24); if (store) { const len = (b[store[0]] << 8) | b[store[0] + 1], v = viewOf(b); this.vary = b.slice(store[0], store[0] + 2 + len); const s = store[0] + 2; for (let i = 0; i < v.getUint16(s + 6); i++) this.regions.push(v.getUint16(s + v.getUint32(s + 8 + i * 4) + 4)) }
    if (this.two) return
    const set = at(15)?.[0] ?? 0, v = viewOf(b); this.sids = [0]; if (set > 2) { let p = set; const f = b[p++]; while (this.sids.length < n) { const s = v.getUint16(p); p += 2; if (!f) this.sids.push(s); else { const k = f === 1 ? b[p++] : ((p += 2), v.getUint16(p - 2)); for (let i = 0; i <= k && this.sids.length < n; i++) this.sids.push(s + i) } } } else for (let i = 1; i < n; i++) this.sids.push(i)
    const e = at(16)?.[0] ?? 0; if (e > 1) { const f = b[e], k = b[e + 1]; let len = 2 + k * (f & 127 ? 2 : 1); if (f & 128) len += 1 + b[e + len] * 3; this.coding = b.slice(e, e + len) }
  }
  get count() { return this.chars.length }
  name(i: number): string { const s = this.sids[i] ?? 0; return this.two ? '' : this.cid ? 'cid' + String(s).padStart(5, '0') : this.string(s) }
  private string(s: number) { return s < 391 ? NAMES[s] : new TextDecoder('latin1').decode(this.strings[s - 391] ?? new Uint8Array(0)) }
  /** What the table itself says about the font, such as its full name. */
  say(op: number): string { const n = this.top.find((e) => e.op === op)?.n[0]; return n === undefined ? '' : this.string(n) }
  private index(o: number): { l: Uint8Array[]; end: number } {
    const v = viewOf(this.b), n = this.two ? v.getUint32(o) : v.getUint16(o); o += this.two ? 4 : 2; if (!n) return { l: [], end: o }; const s = this.b[o++], at = (i: number) => { let x = 0; for (let k = 0; k < s; k++) x = x * 256 + this.b[o + i * s + k]; return x }, base = o + (n + 1) * s - 1, l: Uint8Array[] = []; if (s > 4 || base > this.b.length) throw new Error('This font is damaged.')
    for (let i = 0; i < n; i++) l.push(this.b.subarray(base + at(i), base + at(i + 1))); return { l, end: base + at(n) }
  }
  private put(o: Out, l: Uint8Array[]) { if (this.two) o.u32(l.length); else o.u16(l.length); if (!l.length) return; let n = 1; for (const x of l) n += x.length; const s = n < 256 ? 1 : n < 65536 ? 2 : n < 1 << 24 ? 3 : 4, off = (v: number) => { for (let k = s - 1; k >= 0; k--) o.u8(v >>> (k * 8)) }; o.u8(s); n = 1; off(1); for (const x of l) off((n += x.length)); for (const x of l) o.put(x) }
  private dict(a: number, b: number) { return this.dictOf(this.b.subarray(a, b)) }
  private dictOf(b: Uint8Array): Dict {
    const out: Dict = []; let n: number[] = [], from = 0
    for (let i = 0; i < b.length;) { const c = b[i++]; if (c <= 24) { const end = i - 1, op = c === 12 ? 1200 + b[i++] : c; out.push({ op, raw: b.subarray(from, end), n }); n = []; from = i } else if (c === 28) { n.push(((b[i] << 8) | b[i + 1]) << 16 >> 16); i += 2 } else if (c === 29) { n.push((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]); i += 4 } else if (c === 30) { let s = ''; for (let end = false; !end && i < b.length;) { const x = b[i++]; for (const q of [x >> 4, x & 15]) { if (q === 15) { end = true; break } s += ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', 'E', 'E-', '', '-'][q] } } n.push(parseFloat(s)) } else if (c >= 32 && c <= 246) n.push(c - 139); else if (c >= 247 && c <= 250) n.push((c - 247) * 256 + b[i++] + 108); else if (c >= 251 && c <= 254) n.push(-(c - 251) * 256 - b[i++] - 108) }
    return out
  }
  private bytes(d: Dict, now: Map<number, number[]>): Uint8Array { const o = new Out(); for (const e of d) { const v = now.get(e.op); if (!v && !e.raw.length) continue; if (v) for (const x of v) o.u8(...five(x)); else o.put(e.raw); if (e.op >= 1200) o.u8(12, e.op - 1200); else o.u8(e.op) } return o.done() }
  private font(dict: Dict): Font { const p = dict.find((e) => e.op === 18)?.n, priv = p ? this.dict(p[1], p[1] + p[0]) : [], s = priv.find((e) => e.op === 19)?.n, get = (op: number) => priv.find((e) => e.op === op)?.n[0] ?? 0; return { dict, priv, subrs: p && s ? this.index(p[1] + s[0]).l : [], usual: get(20), base: get(21) } }
  private who(o: number, n: number): Uint8Array { const v = viewOf(this.b), out = new Uint8Array(n), f = this.b[o]; if (!f) out.set(this.b.subarray(o + 1, o + 1 + n)); else if (f === 3) { const k = v.getUint16(o + 1); for (let i = 0; i < k; i++) out.fill(this.b[o + 5 + i * 3], v.getUint16(o + 3 + i * 3), v.getUint16(o + 6 + i * 3)) } else if (f === 4) { const k = v.getUint32(o + 1); for (let i = 0; i < k; i++) out.fill(v.getUint16(o + 9 + i * 6), v.getUint32(o + 5 + i * 6), v.getUint32(o + 11 + i * 6)) } return out }
  private of(i: number) { return this.fonts[this.choose?.[i] ?? 0] ?? this.fonts[0] }

  /** The outline of a letter, how wide it says it is, and the two letters an old accent letter is made of. */
  outline(i: number): { lines: Line[]; wide: number; /** Where the width stands in the letter's own bytes. */ plain: number } {
    const lines: Line[] = [], f = this.of(i), st: number[] = []; let x = 0, y = 0, hints = 0, wide: number | undefined, first = true, line: Line = [], deep = 0, done = false, plain = -1, vs = f.priv.find((e) => e.op === 22)?.n[0] ?? 0, steps = 0; const keep: number[] = [], main = this.chars[i]
    let said = false; const take = (odd: boolean) => { if (first) { first = false; if (!this.two && odd) { wide = f.base + st.shift()!; said = true } else if (!this.two) wide = f.usual } }, close = () => { if (line.length > 1) { const a = line[0], z = line[line.length - 1]; if (z.k === 0 && a.x === z.x && a.y === z.y) line.pop() } if (line.length) lines.push(line); line = [] }
    const to = (dx: number, dy: number) => { x += dx; y += dy; line.push({ x, y, k: 0 }) }, bend = (a: number, b: number, c: number, d: number, e: number, g: number) => { line.push({ x: (x += a), y: (y += b), k: 2 }, { x: (x += c), y: (y += d), k: 2 }); to(e, g) }, move = (dx: number, dy: number) => { close(); x += dx; y += dy; line = [{ x, y, k: 0 }] }
    const run = (b: Uint8Array) => {
      if (++deep > 12) return
      for (let p = 0; p < b.length && !done;) {
        if (++steps > 4e5) throw new Error('This letter is damaged.'); const c = b[p++]
        if (c >= 32 || c === 28) { if (c === 28) { st.push(((b[p] << 8) | b[p + 1]) << 16 >> 16); p += 2 } else if (c <= 246) st.push(c - 139); else if (c <= 250) st.push((c - 247) * 256 + b[p++] + 108); else if (c <= 254) st.push(-(c - 251) * 256 - b[p++] - 108); else { st.push(((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) / 65536); p += 4 } if (b === main && plain < 0) plain = p; continue }
        switch (c) {
          case 1: case 3: case 18: case 23: take(st.length % 2 === 1); hints += st.length >> 1; st.length = 0; break
          case 19: case 20: take(st.length % 2 === 1); hints += st.length >> 1; st.length = 0; p += (hints + 7) >> 3; break
          case 21: take(st.length > 2); move(st[0] ?? 0, st[1] ?? 0); st.length = 0; break
          case 22: take(st.length > 1); move(st[0] ?? 0, 0); st.length = 0; break
          case 4: take(st.length > 1); move(0, st[0] ?? 0); st.length = 0; break
          case 5: for (let q = 0; q + 1 < st.length; q += 2) to(st[q], st[q + 1]); st.length = 0; break
          case 6: case 7: { let hor = c === 6; for (const v of st) { if (hor) to(v, 0); else to(0, v); hor = !hor } st.length = 0; break }
          case 8: for (let q = 0; q + 5 < st.length; q += 6) bend(st[q], st[q + 1], st[q + 2], st[q + 3], st[q + 4], st[q + 5]); st.length = 0; break
          case 24: { let q = 0; for (; q + 7 < st.length; q += 6) bend(st[q], st[q + 1], st[q + 2], st[q + 3], st[q + 4], st[q + 5]); to(st[q], st[q + 1]); st.length = 0; break }
          case 25: { let q = 0; for (; q + 7 < st.length; q += 2) to(st[q], st[q + 1]); bend(st[q], st[q + 1], st[q + 2], st[q + 3], st[q + 4], st[q + 5]); st.length = 0; break }
          case 26: { let q = 0, e = 0; if (st.length % 4) e = st[q++]; for (; q + 3 < st.length; q += 4) { bend(e, st[q], st[q + 1], st[q + 2], 0, st[q + 3]); e = 0 } st.length = 0; break }
          case 27: { let q = 0, e = 0; if (st.length % 4) e = st[q++]; for (; q + 3 < st.length; q += 4) { bend(st[q], e, st[q + 1], st[q + 2], st[q + 3], 0); e = 0 } st.length = 0; break }
          case 30: case 31: { let q = 0, hor = c === 31; for (; q + 3 < st.length; q += 4) { const z = st.length - q === 5 ? st[q + 4] : 0; if (hor) bend(st[q], 0, st[q + 1], st[q + 2], z, st[q + 3]); else bend(0, st[q], st[q + 1], st[q + 2], st[q + 3], z); hor = !hor } st.length = 0; break }
          case 10: case 29: { if (first && st.length < 2) plain = -2; const l = c === 10 ? f.subrs : this.gsubrs, s = l[(st.pop() ?? 0) + (l.length < 1240 ? 107 : l.length < 33900 ? 1131 : 32768)]; if (s) run(s); break }
          case 11: deep--; return
          case 15: if (this.two) vs = st.pop() ?? 0; break
          case 16: { const n = st.pop() ?? 0, k = this.regions[vs] ?? 0; st.length = Math.max(0, st.length - n * k); break }
          case 14: take(st.length === 1 || st.length === 5); if (st.length >= 4) { const [dx, dy, a, z] = st.slice(-4); close(); for (const [s, mx, my] of [[a, 0, 0], [z, dx, dy]]) { const g = this.sids.indexOf(STANDARD(s)); if (g > 0 && g !== i) for (const l of this.outline(g).lines) lines.push(l.map((q) => ({ ...q, x: q.x + mx, y: q.y + my }))) } } done = true; break
          case 12: {
            const op = b[p++], s = st
            if (op === 35) { bend(s[0], s[1], s[2], s[3], s[4], s[5]); bend(s[6], s[7], s[8], s[9], s[10], s[11]); s.length = 0 } else if (op === 34) { bend(s[0], 0, s[1], s[2], s[3], 0); bend(s[4], 0, s[5], -s[2], s[6], 0); s.length = 0 } else if (op === 36) { bend(s[0], s[1], s[2], s[3], s[4], 0); bend(s[5], 0, s[6], s[7], s[8], -(s[1] + s[3] + s[7])); s.length = 0 }
            else if (op === 37) { const dx = s[0] + s[2] + s[4] + s[6] + s[8], dy = s[1] + s[3] + s[5] + s[7] + s[9], hor = Math.abs(dx) > Math.abs(dy); bend(s[0], s[1], s[2], s[3], s[4], s[5]); bend(s[6], s[7], s[8], s[9], hor ? s[10] : -dx, hor ? -dy : s[10]); s.length = 0 }
            else { const z = s.pop() ?? 0, two = (g: (a: number, b: number) => number) => s.push(g(s.pop() ?? 0, z)); if (op === 3) two((a, b) => +(!!a && !!b)); else if (op === 4) two((a, b) => +(!!a || !!b)); else if (op === 5) s.push(+!z); else if (op === 9) s.push(Math.abs(z)); else if (op === 10) two((a, b) => a + b); else if (op === 11) two((a, b) => a - b); else if (op === 12) two((a, b) => a / b); else if (op === 14) s.push(-z); else if (op === 15) two((a, b) => +(a === b)); else if (op === 18) { /* gone */ } else if (op === 20) keep[z] = s.pop() ?? 0; else if (op === 21) s.push(keep[z] ?? 0); else if (op === 22) { const v1 = s.pop() ?? 0, s2 = s.pop() ?? 0, s1 = s.pop() ?? 0; s.push(v1 <= z ? s1 : s2) } else if (op === 23) s.push(0.5); else if (op === 24) two((a, b) => a * b); else if (op === 26) s.push(Math.sqrt(z)); else if (op === 27) s.push(z, z); else if (op === 28) { const a = s.pop() ?? 0; s.push(z, a) } else if (op === 29) s.push(s[s.length - 1 - Math.max(0, z)] ?? 0); else if (op === 30) { const n = s.pop() ?? 0, l = s.splice(s.length - n), k = ((z % n) + n) % n; s.push(...l.slice(n - k), ...l.slice(0, n - k)) } }
            break
          }
          default: st.length = 0
        }
      }
      deep--
    }
    run(main); close(); return { lines, wide: wide ?? f.usual, plain: said ? plain : 0 }
  }

  /** A letter's bytes for an outline. */
  private draw(i: number, lines: Line[], wide: number): Uint8Array {
    const f = this.of(i), o = new Out(); let x = 0, y = 0, op = 0, held: number[] = []; const flush = () => { if (op) { for (const v of held) o.u8(...spot(v)); o.u8(op) } held = []; op = 0 }, go = (k: number, ...v: number[]) => { if (k !== op || held.length + v.length > 42 || k === 21) flush(); op = k; held.push(...v) }, near = (v: number) => Math.round(v * 65536) / 65536, to = (p: Pt): [number, number] => { const d: [number, number] = [near(p.x - x), near(p.y - y)]; x = near(x + d[0]); y = near(y + d[1]); return d }
    if (!this.two && wide !== f.usual) o.u8(...spot(wide - f.base))
    for (const l of lines) { const s = cubic(l); if (!s.length) continue; go(21, ...to(s[0])); for (let k = 1; k < s.length;) if (s[k].k === 2) { go(8, ...to(s[k]), ...to(s[k + 1]), ...to(s[k + 2] ?? s[0])); k += 3 } else go(5, ...to(s[k++])) }
    flush(); if (!this.two) o.u8(14); return o.done()
  }
  /** The table with these letters in place of the old ones. A letter past the last is a new one. `names`: what the font is called. */
  write(now: Map<number, { lines?: Line[]; wide: number; name: string }>, names?: { ps?: string; full?: string; family?: string; weight?: string }): Bytes {
    const chars = [...this.chars], sids = [...this.sids], strings = [...this.strings], said = (s: string) => { const k = NAMES.indexOf(s); if (k >= 0) return k; const b = new TextEncoder().encode(s), q = strings.findIndex((x) => x.length === b.length && x.every((v, i) => v === b[i])); return 391 + (q >= 0 ? q : strings.push(b) - 1) }, choose = this.choose ? [...this.choose] : null
    for (const [i, g] of [...now].sort((a, b) => a[0] - b[0])) {
      if (i >= this.chars.length) { chars[i] = new Uint8Array(0); choose?.push(choose[choose.length - 1] ?? 0); if (!this.two) sids[i] = this.cid ? Math.max(...sids.slice(0, i)) + 1 : said(g.name) } else if (!this.two && !this.cid && g.name !== this.name(i)) sids[i] = said(g.name)
      if (g.lines) { const was = this.choose; if (i >= this.chars.length && choose) this.choose = Uint8Array.from(choose); chars[i] = this.draw(i, g.lines, g.wide); this.choose = was }
      else if (!this.two) { const r = this.outline(i), f = this.of(i); if (r.wide !== g.wide && r.plain < 0) chars[i] = this.draw(i, r.lines, g.wide); else if (r.wide !== g.wide) { const o = new Out(); o.u8(...spot(g.wide - f.base)).put(this.chars[i].subarray(r.plain)); chars[i] = o.done() } }
    }
    const top = new Map<number, number[]>(), o = new Out(), has = (op: number) => this.top.some((e) => e.op === op); if (names && !this.two) for (const [k, op] of [['full', 2], ['family', 3], ['weight', 4]] as const) { const v = names[k]; if (v && has(op)) top.set(op, [said(v)]) }
    const ps = names?.ps, heads = ps && this.names.length ? [new TextEncoder().encode(ps)] : this.names
    // Three times the same way: to learn what there is, where it comes to lie once every place takes five bytes, and then with these places.
    const fonts = this.fonts.map((f) => ({ f, at: [0, 0] })); let bytes = new Uint8Array(0) as Bytes
    for (let round = 0; round < 3; round++) {
      o.n = 0; o.put(this.head); const t = this.bytes(this.top, top)
      if (this.two) { o.b[3] = t.length >> 8; o.b[4] = t.length; o.put(t) } else { this.put(o, heads); this.put(o, [t]); this.put(o, strings) } this.put(o, this.gsubrs)
      if (!this.two && ((this.top.find((e) => e.op === 15)?.n[0] ?? 0) > 2 || sids.some((s, i) => s !== this.sids[i]))) { if (!has(15)) { this.top.push({ op: 15, raw: new Uint8Array(0), n: [] }); round = -1; top.set(15, [0]); continue } top.set(15, [o.n]); o.u8(2); for (let i = 1; i < sids.length;) { let k = i + 1; while (k < sids.length && sids[k] === sids[k - 1] + 1) k++; o.u16(sids[i], k - i - 1); i = k } }
      if (this.coding) { top.set(16, [o.n]); o.put(this.coding) }
      if (this.vary) { top.set(24, [o.n]); o.put(this.vary) }
      if (choose) { top.set(1237, [o.n]); const r: number[][] = []; choose.forEach((c, i) => { if (!i || choose[i - 1] !== c) r.push([i, c]) }); o.u8(3).u16(r.length); for (const [i, c] of r) o.u16(i).u8(c); o.u16(choose.length) }
      top.set(17, [o.n]); this.put(o, chars)
      if (has(1236)) { top.set(1236, [o.n]); this.put(o, fonts.map((x) => this.bytes(x.f.dict, new Map([[18, x.at]])))) }
      for (const x of fonts) { if (!x.f.dict.some((e) => e.op === 18)) continue; const own = new Map<number, number[]>(), len = this.bytes(x.f.priv, new Map([[19, [0]]])).length; if (x.f.subrs.length) own.set(19, [len]); const p = this.bytes(x.f.priv.filter((e) => e.op !== 19 || x.f.subrs.length > 0), own); x.at = [p.length, o.n]; o.put(p); if (x.f.subrs.length) this.put(o, x.f.subrs) }
      if (!has(1236)) top.set(18, fonts[0].at); bytes = o.done()
    }
    return bytes
  }
}

/** An outline that starts on a point and bends only in the way of PostScript. */
export function cubic(l: Line): Line {
  if (!l.length) return []; let s = l.findIndex((p) => p.k === 0), k = l; if (s < 0) { const a = l[l.length - 1], b = l[0]; k = [{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, k: 0 }, ...l]; s = 0 }
  const r = [...k.slice(s), ...k.slice(0, s)], out: Line = [r[0]], n = r.length
  for (let i = 1; i < n;) { const p = r[i], a = out[out.length - 1]; if (p.k === 0) { out.push(p); i++ } else if (p.k === 2) { const q = r[i + 1]; if (q?.k !== 2) { const e = r[i + 1] ?? r[0]; out.push(p, { ...p }, { ...e, k: 0 }); i += 2; continue } const e = r[i + 2] ?? r[0]; out.push(p, q, { ...e, k: 0 }); i += 3 } else { const q = r[i + 1] ?? r[0], e: Pt = q.k === 0 ? q : { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, k: 0 }; out.push({ x: a.x + ((p.x - a.x) * 2) / 3, y: a.y + ((p.y - a.y) * 2) / 3, k: 2 }, { x: e.x + ((p.x - e.x) * 2) / 3, y: e.y + ((p.y - e.y) * 2) / 3, k: 2 }, e); i += q.k === 0 ? 2 : 1 } }
  // The way back to the start is drawn by itself; a bend that ends there stays.
  return out
}
