/**
 * The words that are already in a PDF. A page is a list of drawing orders; this finds the ones that draw words, puts
 * them together to lines and paragraphs, and writes a changed line in the place of the old one. Everything else on
 * the page stays as it was, letter for letter.
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, StandardFonts, decodePDFRawStream, type PDFFont, type PDFPage as Page } from '@cantoo/pdf-lib'
import { fromBase64, type Bytes } from './kit'

type M = [number, number, number, number, number, number]
const mul = (a: M, b: M): M => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]] // a first, then b
const n = (v: number) => String(Math.round(v * 1e4) / 1e4)

// ---- drawing orders

type Tok = number | string | Uint8Array | Tok[] // a name keeps its slash
interface Op { op: string; args: Tok[]; from: number; to: number }
const SPACE = new Set([0, 9, 10, 12, 13, 32]), STOP = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)))
function parse(b: Uint8Array): Op[] {
  const out: Op[] = []
  let i = 0, args: Tok[] = [], from = -1
  const skip = () => { for (;;) { while (SPACE.has(b[i])) i++; if (b[i] !== 37) return; while (i < b.length && b[i] !== 10 && b[i] !== 13) i++ } }
  const word = () => { const s = i; while (i < b.length && !SPACE.has(b[i]) && !STOP.has(b[i])) i++; return String.fromCharCode(...b.subarray(s, i)) }
  const value = (): Tok | null | undefined => {
    skip()
    const c = b[i]
    if (i >= b.length) return undefined
    if (c === 47) { i++; return '/' + word() }
    if (c === 40) {
      const s: number[] = []
      let deep = 1
      for (i++; i < b.length; i++) {
        let k = b[i]
        if (k === 92) {
          k = b[++i]
          const e = 'nrtbf'.indexOf(String.fromCharCode(k))
          if (e >= 0) s.push([10, 13, 9, 8, 12][e])
          else if (k >= 48 && k < 56) { let v = k - 48; for (let j = 0; j < 2 && b[i + 1] >= 48 && b[i + 1] < 56; j++) v = v * 8 + b[++i] - 48; s.push(v & 255) }
          else if (k === 13) { if (b[i + 1] === 10) i++ } else if (k !== 10) s.push(k)
          continue
        }
        if (k === 40) deep++; else if (k === 41 && !--deep) { i++; break }
        s.push(k)
      }
      return new Uint8Array(s)
    }
    if (c === 60 && b[i + 1] === 60) { i += 2; const all: Tok[] = ['<<']; for (;;) { skip(); if (b[i] === 62) { i += 2; return all } const v = value(); if (v === undefined) return all; if (v !== null) all.push(v) } }
    if (c === 60) { let h = ''; for (i++; i < b.length && b[i] !== 62; i++) if (!SPACE.has(b[i])) h += String.fromCharCode(b[i]); i++; if (h.length % 2) h += '0'; return new Uint8Array(h.match(/../g)?.map((x) => parseInt(x, 16)) ?? []) }
    if (c === 91) { i++; const all: Tok[] = []; for (;;) { skip(); if (b[i] === 93) { i++; return all } const v = value(); if (v === undefined) return all; if (v !== null) all.push(v) } }
    if (STOP.has(c)) { i++; return null }
    const w = word(), v = Number(w)
    return /^[-+.\d]/.test(w) ? (Number.isNaN(v) ? parseFloat(w.replace(/^-+/, '-')) || 0 : v) : '\0' + w
  }
  for (;;) {
    skip()
    const at = i, v = value()
    if (v === undefined) break
    if (from < 0) from = at
    if (typeof v === 'string' && v[0] === '\0') {
      const op = v.slice(1)
      if (op === 'true' || op === 'false' || op === 'null') { args.push(v); continue }
      if (op === 'BI') {
        // A picture inside the orders. Its bytes can look like anything, so its end is a lone EI with sensible bytes behind it.
        while (i < b.length && !(b[i] === 73 && b[i + 1] === 68 && SPACE.has(b[i + 2]))) i++
        for (i += 3; i < b.length; i++) if (b[i] === 69 && b[i + 1] === 73 && SPACE.has(b[i - 1]) && (i + 2 >= b.length || SPACE.has(b[i + 2])) && b.subarray(i + 2, i + 12).every((k) => (k >= 32 && k < 127) || SPACE.has(k))) { i += 2; break }
      }
      out.push({ op, args, from, to: i }); args = []; from = -1
    } else if (v !== null) args.push(v)
  }
  return out
}
const bytesOf = (s: PDFStream): Uint8Array => (s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents())
function contentOf(p: Page): Uint8Array {
  const c = p.node.Contents(), all = c instanceof PDFArray ? c.asArray().map((r) => p.doc.context.lookup(r)).filter((s): s is PDFStream => s instanceof PDFStream) : c ? [c] : []
  const parts = all.map(bytesOf), out = new Uint8Array(parts.reduce((s, q) => s + q.length + 1, 0))
  let at = 0
  for (const q of parts) { out.set(q, at); out[at + q.length] = 10; at += q.length + 1 }
  return out
}

// ---- words

/** What pdf.js knows about a letter. */
export interface Sign { unicode: string; width: number; isSpace: boolean }
export interface FontLook { name: string; bold: boolean; italic: boolean; odd: boolean }
type Codes = Map<string, { code: number; w: number }>
/** How letters are drawn: the font by its name on this page, and its size, slant and turn as one matrix. */
export interface Style { font: string; path: string; look: FontLook; m: [number, number, number, number]; color: string; mode: number; codes: Codes; two: boolean; over?: Over }
/** What was asked for beyond what the page has. */
export interface Over { font?: string; bold?: boolean; italic?: boolean; color?: string; size?: number }
interface Show { path: number[]; op: number; end: number; tail: string; head: string; back: number; parts: (number | Glyph)[]; prefix: string }
export interface Glyph { c: string; code: number; w: number; adv: number; x: number; y: number; st: number; show: Show | null; line: number }
export interface Line { glyphs: Glyph[]; x0: number; x1: number; base: number; size: number; ux: number; uy: number; path: string }
export interface Block { lines: Line[]; left: number; right: number; lead: number; align: 'left' | 'right' | 'center' | 'justify'; ux: number; uy: number; size: number }
export interface Words { blocks: Block[]; styles: Style[] }

/** `signs`: the letters of every order that draws words, in order, as pdf.js reads them. */
export function readWords(p: Page, signs: Sign[][]): Words {
  const styles: Style[] = [], keys = new Map<string, number>(), all: Glyph[][] = [], codes = new Map<string, Codes>(), looks = new Map<string, FontLook>()
  const seen = new Set<string>()
  let turn = 0
  const walk = (b: Uint8Array, res: PDFDict | undefined, start: M, path: number[], ink: string, depth: number) => {
    const ops = parse(b), stack: S[] = []
    type S = { ctm: M; font: string; size: number; tc: number; tw: number; th: number; tl: number; rise: number; mode: number; color: string; space: string }
    let s: S = { ctm: start, font: '', size: 1, tc: 0, tw: 0, th: 1, tl: 0, rise: 0, mode: 0, color: ink, space: '' }, tm: M = [1, 0, 0, 1, 0, 0], tlm = tm
    const move = (x: number, y: number) => { tlm = mul([1, 0, 0, 1, x, y], tlm); tm = tlm }
    for (const [i, o] of ops.entries()) {
      const a = o.args as number[]
      switch (o.op) {
        case 'q': stack.push({ ...s }); break
        case 'Q': s = stack.pop() ?? s; break
        case 'cm': s.ctm = mul(a as unknown as M, s.ctm); break
        case 'BT': tm = tlm = [1, 0, 0, 1, 0, 0]; break
        case 'Tc': s.tc = a[0]; break
        case 'Tw': s.tw = a[0]; break
        case 'Tz': s.th = a[0] / 100; break
        case 'TL': s.tl = a[0]; break
        case 'Ts': s.rise = a[0]; break
        case 'Tr': s.mode = a[0]; break
        case 'Tf': s.font = String(o.args[0]).slice(1); s.size = a[1]; break
        case 'Td': move(a[0], a[1]); break
        case 'TD': s.tl = -a[1]; move(a[0], a[1]); break
        case 'Tm': tm = tlm = a as unknown as M; break
        case 'T*': move(0, -s.tl); break
        case 'g': case 'rg': case 'k': s.color = a.map(n).join(' ') + ' ' + o.op; break
        case 'cs': s.space = String(o.args[0]) + ' cs '; s.color = s.space; break
        case 'sc': case 'scn': s.color = s.space + o.args.map((v) => (typeof v === 'number' ? n(v) : String(v))).join(' ') + ' ' + o.op; break
        case 'Do': {
          const f = res?.lookupMaybe(PDFName.of('XObject'), PDFDict)?.lookup(PDFName.of(String(o.args[0]).slice(1)))
          if (!(f instanceof PDFStream) || String(f.dict.get(PDFName.of('Subtype'))) !== '/Form' || depth > 8) break
          const m = f.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray)?.asArray().map((v) => (v as PDFNumber).asNumber()) as M | undefined
          walk(bytesOf(f), f.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) ?? res, m ? mul(m, s.ctm) : s.ctm, [...path, i], s.color, depth + 1)
          break
        }
        case 'Tj': case 'TJ': case "'": case '"': {
          if (o.op === '"') { s.tw = a[0]; s.tc = a[1] }
          if (o.op === "'" || o.op === '"') move(0, -s.tl)
          const mine = signs[turn++], list = o.op === 'TJ' ? (o.args[0] as Tok[]) : [o.args.at(-1)!]
          if (!mine) throw new Error(ODD)
          const len = list.reduce((k: number, v) => k + (v instanceof Uint8Array ? v.length : 0), 0), two = mine.length > 0 && len === mine.length * 2
          if (!two && len !== mine.length) throw new Error(ODD)
          const of = path.join() + '|' + s.font
          if (!looks.has(of)) { const f = res?.lookupMaybe(PDFName.of('Font'), PDFDict)?.lookupMaybe(PDFName.of(s.font), PDFDict); looks.set(of, lookOf(f)); codes.set(of, f ? codesOf(f, two) : new Map()) }
          const look = looks.get(of)!, full = mul([s.size * s.th, 0, 0, s.size, 0, s.rise], mul(tm, s.ctm)), m = full.slice(0, 4) as Style['m']
          const key = [path.join(), s.font, s.color, s.mode, ...m.map((v) => Math.round(v * 100))].join('|')
          if (!keys.has(key)) { keys.set(key, styles.length); styles.push({ font: s.font, path: path.join(), look, m, color: s.color, mode: s.mode, codes: codes.get(of)!, two }) }
          const st = keys.get(key)!, known = codes.get(of)!, unit = s.size * s.th || 1
          let end = i
          while (end < ops.length - 1 && ops[end].op !== 'ET') end++
          const show: Show = { path, op: i, end, parts: [], head: o.op === "'" ? 'T* ' : o.op === '"' ? `${n(a[0])} Tw ${n(a[1])} Tc T* ` : '', tail: '', back: 1000 / unit, prefix: '' }
          const row: Glyph[] = []
          let k = 0
          const step = (tx: number) => { tm = mul([1, 0, 0, 1, tx, 0], tm) }
          for (const v of list) {
            if (typeof v === 'number') { show.parts.push(v); const d = (-v / 1000) * s.size * s.th; step(d); const g = row.at(-1); if (g) g.adv += d; continue }
            if (!(v instanceof Uint8Array)) continue
            for (let j = 0; j < v.length; j += two ? 2 : 1) {
              const g = mine[k++], code = two ? v[j] * 256 + v[j + 1] : v[j], adv = ((g.width / 1000) * s.size + s.tc + (g.isSpace ? s.tw : 0)) * s.th, at = mul([1, 0, 0, 1, 0, s.rise], mul(tm, s.ctm))
              const c = g.unicode || String.fromCharCode(0xe000 + (code % 6400)) // no meaning known: it still can be kept
              const q: Glyph = { c, code, w: g.width, adv, x: at[4], y: at[5], st, show, line: 0 }
              if (!seen.has(of + c)) { seen.add(of + c); known.set(c, { code, w: g.width }) }
              row.push(q); show.parts.push(q); step(adv)
            }
          }
          // From the text's own measure to the page's.
          const k2 = Math.hypot(m[0], m[1]) / Math.abs(unit)
          for (const g of row) { (g as Glyph & { tx: number }).tx = g.adv; g.adv *= k2 * Math.sign(unit) }
          if (row.length && s.mode !== 3 && s.mode !== 7 && !look.odd && Math.hypot(m[0], m[1]) > 0.5) all.push(row)
        }
      }
    }
  }
  walk(contentOf(p), p.node.Resources(), [1, 0, 0, 1, 0, 0], [], '0 g', 0)
  if (turn !== signs.length) throw new Error(ODD)
  return { blocks: blocksOf(all, styles), styles }
}
function lookOf(f?: PDFDict): FontLook {
  const sub = f?.lookupMaybe(PDFName.of('DescendantFonts'), PDFArray)?.lookupMaybe(0, PDFDict), d = (sub ?? f)?.lookupMaybe(PDFName.of('FontDescriptor'), PDFDict), num = (k: string) => { const v = d?.lookup(PDFName.of(k)); return v instanceof PDFNumber ? v.asNumber() : 0 }
  const name = String(f?.get(PDFName.of('BaseFont')) ?? '').slice(1).replace(/^[A-Z]{6}\+/, ''), flags = num('Flags')
  return { name, bold: /bold|black|heavy|semibold|demi/i.test(name) || !!(flags & 262144) || num('FontWeight') > 550, italic: /italic|oblique/i.test(name) || !!(flags & 64) || num('ItalicAngle') !== 0, odd: !f || String(f.get(PDFName.of('Subtype'))) === '/Type3' || /-V$/.test(String(f.lookup(PDFName.of('Encoding')))) }
}
/** Every letter a font in the file can draw, also those this page does not use yet. */
function codesOf(f: PDFDict, two: boolean): Codes {
  const out: Codes = new Map(), num = (d: PDFDict | undefined, k: string, or: number) => { const v = d?.lookup(PDFName.of(k)); return v instanceof PDFNumber ? v.asNumber() : or }
  const sub = f.lookupMaybe(PDFName.of('DescendantFonts'), PDFArray)?.lookupMaybe(0, PDFDict), wide = new Map<number, number>()
  if (sub) {
    const w = sub.lookupMaybe(PDFName.of('W'), PDFArray), at = (i: number) => w!.lookup(i)
    for (let i = 0; w && i < w.size();) { const a = (at(i) as PDFNumber).asNumber(), b = at(i + 1); if (b instanceof PDFArray) { b.asArray().forEach((_, k) => wide.set(a + k, (b.lookup(k) as PDFNumber).asNumber())); i += 2 } else { for (let k = a; k <= (b as PDFNumber).asNumber(); k++) wide.set(k, (at(i + 2) as PDFNumber).asNumber()); i += 3 } }
    if (!/Identity/.test(String(f.lookup(PDFName.of('Encoding'))))) return out
  } else { const w = f.lookupMaybe(PDFName.of('Widths'), PDFArray), a = num(f, 'FirstChar', 0); w?.asArray().forEach((_, i) => { const v = w.lookup(i); if (v instanceof PDFNumber && v.asNumber() > 0) wide.set(a + i, v.asNumber()) }) }
  const put = (code: number, c: string) => { const w = wide.get(code) ?? (sub ? num(sub, 'DW', 1000) : 0); if (w > 0 && c && c !== '\0' && !out.has(c)) out.set(c, { code, w }) }
  const map = f.lookup(PDFName.of('ToUnicode'))
  if (map instanceof PDFStream) {
    let s = ''
    for (const b of bytesOf(map)) s += String.fromCharCode(b)
    const code = (h: string) => parseInt(h.replace(/\s/g, ''), 16), text = (h: string) => (h.replace(/\s/g, '').match(/.{4}/g) ?? [h.padStart(4, '0')]).map((x) => String.fromCharCode(parseInt(x, 16))).join('')
    for (const m of s.matchAll(/beginbfchar([^]*?)endbfchar/g)) for (const q of m[1].matchAll(/<([\da-f\s]+)>\s*<([\da-f\s]*)>/gi)) put(code(q[1]), text(q[2]))
    for (const m of s.matchAll(/beginbfrange([^]*?)endbfrange/g)) for (const q of m[1].matchAll(/<([\da-f\s]+)>\s*<([\da-f\s]+)>\s*(?:<([\da-f\s]+)>|\[([^\]]*)\])/gi)) {
      const a = code(q[1]), b = Math.min(code(q[2]), a + 65535)
      if (q[3]) { const t = text(q[3]); for (let k = a; k <= b; k++) put(k, t.slice(0, -1) + String.fromCharCode(t.charCodeAt(t.length - 1) + k - a)) } else [...q[4].matchAll(/<([\da-f\s]*)>/gi)].forEach((x, k) => put(a + k, text(x[1])))
    }
  } else if (!two && !sub && !/^\/[A-Z]{6}\+/.test(String(f.get(PDFName.of('BaseFont'))))) {
    // A whole font with a plain alphabet. Of a cut down font without a table, only the letters seen on the page are sure.
    const e = f.lookup(PDFName.of('Encoding')), base = String(e instanceof PDFDict ? e.get(PDFName.of('BaseEncoding')) : e), own = new Set<number>()
    if (e instanceof PDFDict) { let k = 0; for (const v of e.lookupMaybe(PDFName.of('Differences'), PDFArray)?.asArray() ?? []) if (v instanceof PDFNumber) k = v.asNumber(); else own.add(k++) }
    const set = base === '/WinAnsiEncoding' ? 'windows-1252' : base === '/MacRomanEncoding' ? 'macintosh' : ''
    if (set) for (let k = 32; k < 256; k++) if (!own.has(k)) put(k, new TextDecoder(set).decode(new Uint8Array([k])))
  }
  return out
}
const ODD = 'The words of this page are put together in a way Vein cannot change.'
const txOf = (g: Glyph) => (g as Glyph & { tx: number }).tx

function blocksOf(rows: Glyph[][], styles: Style[]): Block[] {
  // ---- pieces: letters that follow each other without a jump
  const lines: Line[] = []
  for (const row of rows) {
    const m = styles[row[0].st].m, sx = Math.hypot(m[0], m[1]), ux = m[0] / sx, uy = m[1] / sx, size = Math.abs(m[0] * m[3] - m[1] * m[2]) / sx
    let cur: Line | null = null
    for (const g of row) {
      const x = g.x * ux + g.y * uy, base = -g.x * uy + g.y * ux
      if (!cur || x - cur.x1 > size * 1.2 || x < cur.x1 - size * 0.6) { cur = { glyphs: [], x0: x, x1: x, base, size, ux, uy, path: g.show!.path.join() }; lines.push(cur) }
      cur.glyphs.push(g); cur.x1 = Math.max(cur.x1, x + (g.w / 1000) * sx)
      if (g.c.trim() === '' && g.adv > size * 1.2) cur = null
    }
  }
  // ---- pieces side by side make a line
  const done: Line[] = []
  for (const l of lines.sort((a, b) => b.size - a.size)) {
    const o = done.find((q) => q.path === l.path && Math.abs(q.ux - l.ux) + Math.abs(q.uy - l.uy) < 0.02 && Math.abs(q.base - l.base) < q.size * (l.size < q.size * 0.8 ? 0.5 : 0.2) && l.x0 - q.x1 < q.size * 1.2 && q.x0 - l.x1 < q.size * 1.2 && (l.x0 > q.x1 - q.size * 0.6 || l.x1 < q.x0 + q.size * 0.6 || l.glyphs.every((g) => !g.c.trim())))
    if (o) { o.glyphs.push(...l.glyphs); o.x0 = Math.min(o.x0, l.x0); o.x1 = Math.max(o.x1, l.x1) } else done.push(l)
  }
  for (let again = true; again;) {
    again = false
    for (let i = 0; i < done.length && !again; i++) for (let j = i + 1; j < done.length; j++) {
      const q = done[i], l = done[j]
      if (q.path === l.path && Math.abs(q.ux - l.ux) + Math.abs(q.uy - l.uy) < 0.02 && Math.abs(q.base - l.base) < q.size * 0.2 && l.x0 - q.x1 < q.size * 1.2 && q.x0 - l.x1 < q.size * 1.2) { q.glyphs.push(...l.glyphs); q.x0 = Math.min(q.x0, l.x0); q.x1 = Math.max(q.x1, l.x1); done.splice(j, 1); again = true; break }
    }
  }
  const real = done.filter((l) => l.glyphs.some((g) => g.c.trim()))
  for (const l of real) {
    const at = (g: Glyph) => g.x * l.ux + g.y * l.uy
    l.glyphs.sort((a, b) => at(a) - at(b))
    // A gap without a space in it is a space all the same.
    for (let i = l.glyphs.length - 1; i > 0; i--) {
      const a = l.glyphs[i - 1], b = l.glyphs[i], wide = (a.w / 1000) * Math.hypot(...(styles[a.st].m.slice(0, 2) as [number, number])), gap = at(b) - at(a) - wide
      a.adv = at(b) - at(a)
      if (gap > l.size * 0.18 && a.c.trim() && b.c.trim()) { l.glyphs.splice(i, 0, { c: ' ', code: -1, w: 0, adv: gap, x: a.x + wide * l.ux, y: a.y + wide * l.uy, st: a.st, show: null, line: 0 }); a.adv = wide }
    }
    while (l.glyphs.length > 1 && !l.glyphs.at(-1)!.c.trim()) l.glyphs.pop()
    while (l.glyphs.length > 1 && !l.glyphs[0].c.trim()) l.glyphs.shift()
    const z = l.glyphs.at(-1)!
    l.x0 = at(l.glyphs[0]); l.x1 = at(z) + (z.w / 1000) * Math.hypot(styles[z.st].m[0], styles[z.st].m[1])
  }
  // ---- lines below each other make a paragraph
  real.sort((a, b) => b.base - a.base || a.x0 - b.x0)
  // Columns set with spaces are not running text.
  const column = (l: Line) => / {3}/.test(l.glyphs.map((g) => g.c).join(''))
  const blocks: Block[] = [], taken = new Set<Line>()
  for (const l of real) {
    if (taken.has(l)) continue
    taken.add(l)
    const mine = [l]
    for (;;) {
      const a = mine.at(-1)!, lead = mine.length > 1 ? mine[0].base - mine[1].base : 0, right = Math.max(...mine.map((q) => q.x1))
      const b = real.find((q) => !taken.has(q) && q.path === l.path && Math.abs(q.ux - a.ux) + Math.abs(q.uy - a.uy) < 0.02 && Math.abs(q.size - a.size) < a.size * 0.12 && a.base - q.base > a.size * 0.7 && a.base - q.base < a.size * 1.75 && (!lead || Math.abs(a.base - q.base - lead) < a.size * 0.12) && q.x0 < a.x1 && q.x1 > a.x0)
      if (!b || column(a) || column(b)) break
      const from = Math.min(...mine.slice(mine.length > 1 ? 1 : 0).map((q) => q.x0)), near = a.size * 0.35
      const left = Math.abs(b.x0 - from) < near || (mine.length === 1 && b.x0 < a.x0 && a.x0 - b.x0 < a.size * 4), mid = Math.abs((b.x0 + b.x1) / 2 - (a.x0 + a.x1) / 2) < near, end = Math.abs(b.x1 - a.x1) < near
      if (!left && !mid && !end) break
      // When the next word had fitted on this line, someone ended the paragraph here.
      let first = 0
      for (const g of b.glyphs) { if (!g.c.trim()) break; first += g.adv }
      if (left && !(mid && Math.abs(b.x0 - a.x0) > near) && a.x1 + first + a.size * 0.3 < Math.max(right, b.x1) - a.size * 0.5) break
      if (/^\s*([•▪◦‣·–-]|\(?\d{1,3}[.)])\s/.test(b.glyphs.map((g) => g.c).join('')) && Math.abs(b.x0 - a.x0) < near && /^\s*([•▪◦‣·–-]|\(?\d{1,3}[.)])\s/.test(a.glyphs.map((g) => g.c).join(''))) break
      mine.push(b); taken.add(b)
    }
    const rest = mine.length > 1 ? mine.slice(1) : mine, near = l.size * 0.35, all = (f: (q: Line) => number, qs = mine) => Math.max(...qs.map(f)) - Math.min(...qs.map(f)) < near
    const straight = all((q) => q.x0, rest), ends = mine.length > 2 && all((q) => q.x1, mine.slice(0, -1))
    mine.forEach((q, i) => q.glyphs.forEach((g) => { g.line = i }))
    blocks.push({ lines: mine, left: Math.min(...rest.map((q) => q.x0)), right: Math.max(...mine.map((q) => q.x1)), lead: mine.length > 1 ? (mine[0].base - mine.at(-1)!.base) / (mine.length - 1) : l.size * 1.2, align: straight ? (ends ? 'justify' : 'left') : mine.length > 1 && all((q) => q.x1) ? 'right' : mine.length > 1 && all((q) => (q.x0 + q.x1) / 2) ? 'center' : 'left', ux: l.ux, uy: l.uy, size: l.size })
  }
  return blocks
}

/** One letter as it stands in the box where the words are changed. `old` is the letter on the page it still is. */
export interface Letter { c: string; st: number; old: Glyph | null }
/** The words of a block as one text. Lines that only end because the paper does are joined by a space. */
export function lettersOf(b: Block): Letter[] {
  return b.lines.flatMap((l, i) => {
    const all: Letter[] = l.glyphs.map((g) => ({ c: g.c || '\ufffd', st: g.st, old: g }))
    if (i < b.lines.length - 1 && !/[-\u00ad\u2010]$/.test(l.glyphs.at(-1)!.c)) all.push({ c: ' ', st: l.glyphs.at(-1)!.st, old: null })
    return all
  })
}

// ---- changing them

/** A change to the orders of a page. It is plain data, so it can be done again on another copy of the file. */
export interface Patch { parts: Part[]; fonts: Record<string, string>; pics: Record<string, string> }
interface Part { path: number[]; swap: [number, string][]; put: [number, string][] }
/** What changing one paragraph takes. Several of them make one patch. */
export interface Piece { gone: Set<Glyph>; path: number[]; after: number; put: string; fonts: Record<string, string>; pics: Record<string, string> }
const STANDARD: Record<string, [StandardFonts, StandardFonts, StandardFonts, StandardFonts]> = {
  Helvetica: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  Times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  Courier: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
}
export const kindOf = (f: string) => (/courier|mono|consol|typewriter|cmtt/i.test(f) ? 'Courier' : /sans|gothic|grotesk/i.test(f) ? 'Helvetica' : /times|roman|serif|georgia|cambria|garamond|minion|book|palat|cmr|cmb|caladea|antiqua|century/i.test(f) ? 'Times' : 'Helvetica')
const spare = new Map<string, Promise<PDFFont>>()
let blank: Promise<PDFDocument> | null = null
/** Whether a font has all these letters. It would write a question mark for the others. */
export const canWrite = (f: PDFFont, s: string) => { const set = new Set(f.getCharacterSet()); return [...s].every((c) => set.has(c.codePointAt(0)!)) }
const standard = (f: string) => { if (!spare.has(f)) spare.set(f, (blank ??= PDFDocument.create()).then((d) => d.embedFont(f as StandardFonts))); return spare.get(f)! }

interface Bit { c: string; st: number; w: number; adv: number; out: string; font: string; std: PDFFont | null; dy: number; pic?: { png: string; w: number } }
/** How wide and tall a style is, after what was asked for on top. */
const matrixOf = (s: Style): Style['m'] => { const k = s.over?.size ? s.over.size / sizeOf(s) : 1; return s.m.map((v) => v * k) as Style['m'] }
const family = (f: string) => f.replace(/[-,]?(bold|italic|oblique|regular|roman|medium|semibold|demi|black|heavy|mt|ps)/gi, '')
export const sizeOf = (s: Style) => Math.abs(s.m[0] * s.m[3] - s.m[1] * s.m[2]) / Math.hypot(s.m[0], s.m[1])

/** Moves a paragraph, and makes it wider. */
export interface Shift { x: number; y: number; w: number }
/**
 * The change that turns `was` into `now`. Lines before the first difference are not touched, nor are those after the
 * point where the words break as they did before.
 */
export async function change(b: Block, styles: Style[], now: Letter[], shift: Shift | null, picture: (s: string, st: Style) => { png: string; w: number }): Promise<Piece | null> {
  const was = lettersOf(b)
  let a = 0, z = 0
  while (a < was.length && a < now.length && was[a].c === now[a].c && was[a].st === now[a].st) a++
  while (z < was.length - a && z < now.length - a && was[was.length - 1 - z].c === now[now.length - 1 - z].c && was[was.length - 1 - z].st === now[now.length - 1 - z].st) z++
  if (a === was.length && a === now.length && !shift) return null
  const lineAt = (i: number) => { for (let k = Math.min(i, was.length - 1); k >= 0; k--) if (was[k].old) return was[k].old!.line; return 0 }
  const starts = b.lines.map((_, i) => was.findIndex((l) => l.old?.line === i))
  const sized = now.some((l) => styles[l.st].over?.size), right = b.right + (shift?.w ?? 0), wrap = b.lines.length > 1 || !!shift?.w
  const j = shift ? 0 : lineAt(a), begin = starts[j], limit = now.length - z
  // ---- what each letter is drawn with
  const letters = now.slice(begin).map((l, i) => ({ ...l, old: begin + i < a ? was[begin + i].old : begin + i >= limit ? was[was.length - (now.length - begin - i)].old : l.old }))
  const bits: Bit[] = []
  for (let i = 0; i < letters.length;) {
    let e = i + 1
    if (letters[i].c !== '\n' && letters[i].c !== ' ') while (e < letters.length && !/[\n ]/.test(letters[e].c) && letters[e].st === letters[i].st) e++
    const st = letters[i].st, s = styles[st], m = matrixOf(s), wide = Math.hypot(m[0], m[1]), word = letters.slice(i, e), own = !s.over?.font && s.over?.bold === undefined && s.over?.italic === undefined
    // Another look: a font that is in the file already and has these letters comes before a standard one.
    // A space has no look, so it stays the old one, and stays in the file as a space.
    const f1 = own || (word[0].c === ' ' && s.codes.has(' ')) ? s : s.over?.font ? undefined : styles.find((q) => q.path === s.path && family(q.look.name) === family(s.look.name) && q.look.bold === (s.over?.bold ?? s.look.bold) && q.look.italic === (s.over?.italic ?? s.look.italic) && word.every((l) => q.codes.has(l.c)))
    const known = word.map((l) => (own && l.old && l.old.code >= 0 ? { code: l.old.code, w: l.old.w } : f1?.codes.get(l.c)))
    const grow = s.over?.size ? s.over.size / sizeOf(s) : 1
    if (word[0].c === '\n') bits.push({ c: '\n', st, w: 0, adv: 0, out: '', font: '', std: null, dy: 0 })
    else if (known.every(Boolean)) word.forEach((l, k) => { const q = known[k]!, w = (q.w / 1000) * wide; bits.push({ c: l.c, st, w, adv: own && l.old && (l.c !== ' ' || (b.align !== 'justify' && l.old.adv < b.size * 3)) ? l.old.adv * grow : w, out: q.code.toString(16).padStart(f1!.two ? 4 : 2, '0'), font: f1!.font, std: null, dy: rise(b, l.old) * grow }) })
    else if (word[0].c === ' ') bits.push({ c: ' ', st, w: wide * 0.25, adv: word[0].old && b.align !== 'justify' ? word[0].old.adv * grow : wide * 0.25, out: '', font: s.font, std: null, dy: 0 })
    else {
      const bold = s.over?.bold ?? s.look.bold, italic = s.over?.italic ?? s.look.italic, name = STANDARD[s.over?.font ? kindOf(s.over.font) : kindOf(s.look.name)][(bold ? 1 : 0) + (italic ? 2 : 0)], f = await standard(name)
      if (canWrite(f, word.map((l) => l.c).join(''))) for (const l of word) { const w = f.widthOfTextAtSize(l.c, 1) * wide; bits.push({ c: l.c, st, w, adv: w, out: f.encodeText(l.c).asString(), font: name, std: f, dy: rise(b, l.old) }) }
      else { const pic = picture(word.map((l) => l.c).join(''), s), w = pic.w * wide; bits.push({ c: word.map((l) => l.c).join(''), st, w, adv: w, out: '', font: '', std: null, dy: 0, pic }) }
    }
    i = e
  }
  // ---- lines
  const room = right - b.left, slack = b.size * 0.06, rows: { bits: Bit[]; hard: boolean }[] = []
  // Where in `now` each bit starts, to see when the old line breaks are back.
  let at = begin, i = 0, stop = b.lines.length, tail = ''
  while (i < bits.length) {
    const k = j + rows.length, w0 = room - (k === 0 && b.lines.length > 1 && b.align !== 'center' && b.align !== 'right' ? b.lines[0].x0 - b.left : 0)
    let e = i, good = -1, x = 0
    for (; e < bits.length; e++) {
      const q = bits[e]
      if (q.c === '\n') { good = e; break }
      if (q.c === ' ') good = e
      x += e + 1 < bits.length && !/[\n ]/.test(bits[e + 1].c) ? q.adv : q.w
      if (q.c !== ' ' && x > w0 + slack && wrap) break
      if (/[-\u00ad\u2010]/.test(q.c) && e + 1 < bits.length && bits[e + 1].c !== ' ') good = e + 1
    }
    const over = e < bits.length, cut = !over ? e : good > i ? good : Math.max(i + 1, e), hard = bits[cut]?.c === '\n'
    const row = bits.slice(i, cut)
    while (row.at(-1)?.c === ' ') row.pop()
    rows.push({ bits: row, hard: hard || cut >= bits.length })
    const next = cut + (bits[cut]?.c === ' ' || hard ? 1 : 0)
    at += bits.slice(i, next).reduce((s, q) => s + q.c.length, 0); i = next
    const m = j + rows.length // the old line that would come now
    if (!shift && !sized && at >= limit && m < b.lines.length && now.length - at === was.length - starts[m]) { stop = m; tail = 'same'; break }
  }
  if (!rows.length) rows.push({ bits: [], hard: true })
  // ---- the orders
  const gone = new Set<Glyph>(b.lines.slice(j, tail ? stop : b.lines.length).flatMap((l) => l.glyphs).filter((g) => g.show)), shows = new Set([...gone].map((g) => g.show!))
  const first = [...shows].sort((x, y) => y.end - x.end)[0], fonts: Patch['fonts'] = {}, pics: Patch['pics'] = {}
  let put = '\nq 0 Tc 0 Tw 100 Tz 0 Ts\n'
  let base = 0
  for (const [r, row] of rows.entries()) {
    const k = j + r, big = sized ? Math.max(...row.bits.map((q) => (styles[q.st].over?.size ?? b.size) / b.size), 0) || 1 : 1
    base = r === 0 ? b.lines[k].base : b.lines[k] && !sized ? b.lines[k].base : base - b.lead * big
    if (!row.bits.length) continue
    const natural = row.bits.reduce((s, q, i) => s + (i === row.bits.length - 1 ? q.w : q.adv), 0), gaps = row.bits.filter((q) => q.c === ' ').length
    const last = row.hard && !tail, stretch = b.align === 'justify' && !last && gaps ? Math.max(-b.size * 0.1, (room - natural - (k === 0 ? b.lines[0].x0 - b.left : 0)) / gaps) : 0
    let x = b.align === 'right' ? right - natural : b.align === 'center' ? (b.left + right - natural) / 2 : k === 0 ? b.lines[0].x0 : b.left
    for (let p = 0; p < row.bits.length;) {
      const q = row.bits[p], s = styles[q.st], m = matrixOf(s), wide = Math.hypot(m[0], m[1])
      let e = p + 1
      while (e < row.bits.length && row.bits[e].st === q.st && row.bits[e].font === q.font && Math.abs(row.bits[e].dy - q.dy) < 0.01 && !row.bits[e].pic && !q.pic) e++
      const bx = x + (shift?.x ?? 0), by = base + q.dy + (shift?.y ?? 0), X = bx * b.ux - by * b.uy, Y = bx * b.uy + by * b.ux
      if (q.pic) { const id = `VeinI${Math.random().toString(36).slice(2, 9)}`; pics[id] = q.pic.png; put += `q ${[q.pic.w * m[0], q.pic.w * m[1], 1.4 * m[2], 1.4 * m[3], X - 0.35 * m[2], Y - 0.35 * m[3]].map(n).join(' ')} cm /${id} Do Q\n`; x += q.adv; p = e; continue }
      let tj = '', run = '', total = 0
      for (let i = p; i < e; i++) {
        const t = row.bits[i], step = t.adv + (t.c === ' ' ? stretch : 0), own = t.out ? t.w : 0, off = ((step - own) / wide) * 1000
        run += t.out; total += step
        if (Math.abs(off) > 0.05 && i < e - 1) { if (run) tj += `<${run}>`; run = ''; tj += n(-off) + ' ' }
      }
      if (run) tj += `<${run}>`
      let font = q.font
      if (q.std) { font = 'Vein' + q.font.replace(/\W/g, ''); fonts[font] = q.font }
      const color = s.over?.color ? [1, 3, 5].map((i) => n(parseInt(s.over!.color!.slice(i, i + 2), 16) / 255)).join(' ') + ' rg' : s.color
      put += `${color} BT ${s.over?.color ? 0 : s.mode} Tr /${font} 1 Tf ${[...m, X, Y].map(n).join(' ')} Tm [${tj}] TJ ET\n`
      x += total; p = e
    }
  }
  return { gone, path: first.path, after: first.end, put: put + 'Q\n', fonts, pics }
}
/** Puts changes of one page together. All of them have to come from the same reading of the page. */
export function patchOf(list: Piece[], styles: Style[]): Patch {
  const gone = new Set(list.flatMap((p) => [...p.gone])), shows = new Set([...gone].map((g) => g.show!)), parts = new Map<string, Part>()
  const part = (path: number[]) => { const k = path.join(); if (!parts.has(k)) parts.set(k, { path, swap: [], put: [] }); return parts.get(k)! }
  for (const s of shows) part(s.path).swap.push(swapped(s))
  for (const p of list) part(p.path).put.push([p.after, p.put])
  return { parts: [...parts.values()], fonts: Object.assign({}, ...list.map((p) => p.fonts)), pics: Object.assign({}, ...list.map((p) => p.pics)) }
  function swapped(s: Show): [number, string] {
    let out = '', run = '', skip = 0, last = false // was the letter before this taken out? Then its step holds the numbers behind it too
    const st = (g: Glyph) => (styles[g.st].two ? 4 : 2), flush = () => { if (run) { out += `<${run}>`; run = '' } }
    for (const q of s.parts) if (typeof q === 'number') { if (!last) { flush(); out += n(q) + ' ' } } else if ((last = gone.has(q))) { flush(); skip -= txOf(q) * s.back } else { if (skip) { out += n(skip) + ' '; skip = 0 } run += q.code.toString(16).padStart(st(q), '0') }
    flush(); if (skip) out += n(skip)
    return [s.op, `${s.head}[${out}] TJ`]
  }
}
/** How far a letter stands above its line, for raised and lowered ones. */
const rise = (b: Block, g: Glyph | null) => (g ? -g.x * b.uy + g.y * b.ux - b.lines[g.line].base : 0)

const latin = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b }
/** Does a change to a page of the file. */
export async function applyPatch(p: Page, t: Patch): Promise<void> {
  const d = p.doc, c = d.context
  const own = (dict: PDFDict, key: string, from?: PDFDict): PDFDict => { const old = dict.lookupMaybe(PDFName.of(key), PDFDict) ?? from, q = c.obj({}) as PDFDict; for (const [k, v] of old?.entries() ?? []) q.set(k, v); dict.set(PDFName.of(key), q); return q }
  const rewrite = async (b: Uint8Array, holder: PDFDict, res: PDFDict | undefined, here: number[], ctm: M): Promise<Uint8Array> => {
    const ops = parse(b), at = new Map<number, string>(), mine = own(holder, 'Resources', res), deep = here.length, inside = t.parts.filter((p) => here.every((v, i) => p.path[i] === v))
    for (const i of new Set(inside.filter((p) => p.path.length > deep).map((p) => p.path[deep]))) {
      const all = own(mine, 'XObject'), f = all.lookup(PDFName.of(String(ops[i].args[0]).slice(1))) as PDFStream, dict = c.obj({}) as PDFDict
      for (const [k, v] of f.dict.entries()) if (!/^\/(Length|Filter|DecodeParms)$/.test(String(k))) dict.set(k, v)
      const m = f.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray)?.asArray().map((v) => (v as PDFNumber).asNumber()) as M | undefined
      const body = await rewrite(bytesOf(f), dict, f.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) ?? mine, [...here, i], mul(m ?? [1, 0, 0, 1, 0, 0], ctmAt(ops, i, ctm)))
      const s = c.flateStream(body as never), id = `VeinX${Math.random().toString(36).slice(2, 9)}`
      for (const [k, v] of dict.entries()) s.dict.set(k, v)
      all.set(PDFName.of(id), c.register(s)); at.set(i, `/${id} Do`)
    }
    for (const p of inside.filter((q) => q.path.length === deep)) {
      for (const [i, s] of p.swap) at.set(i, s)
      for (const [i, s] of p.put) {
        // The new words are placed on the page itself, whatever the orders before them did to its measure.
        const m = ctmAt(ops, i, ctm), q = m[0] * m[3] - m[1] * m[2], back = [m[3] / q, -m[1] / q, -m[2] / q, m[0] / q, (m[2] * m[5] - m[3] * m[4]) / q, (m[1] * m[4] - m[0] * m[5]) / q]
        at.set(i, (at.get(i) ?? String.fromCharCode(...b.subarray(ops[i].from, ops[i].to))) + s.replace('\nq ', `\nq ${back.map((v) => String(Math.round(v * 1e7) / 1e7)).join(' ')} cm `))
      }
      if (Object.keys(t.fonts).length) { const f = own(mine, 'Font'); for (const [k, v] of Object.entries(t.fonts)) f.set(PDFName.of(k), (await fontIn(d, v)).ref) }
      if (Object.keys(t.pics).length) { const f = own(mine, 'XObject'); for (const [k, v] of Object.entries(t.pics)) f.set(PDFName.of(k), (await d.embedPng(fromBase64(v))).ref) }
    }
    const parts: Uint8Array[] = []
    let last = 0
    for (const [i, s] of [...at].sort((x, y) => x[0] - y[0])) { parts.push(b.subarray(last, ops[i].from), latin(s)); last = ops[i].to }
    parts.push(b.subarray(last))
    const out = new Uint8Array(parts.reduce((s, q) => s + q.length, 0))
    let k = 0
    for (const q of parts) { out.set(q, k); k += q.length }
    return out
  }
  const b = await rewrite(contentOf(p), p.node, p.node.Resources(), [], [1, 0, 0, 1, 0, 0])
  p.node.set(PDFName.of('Contents'), c.register(c.flateStream(b as never)))
}
const made = new WeakMap<PDFDocument, Map<string, Promise<PDFFont>>>()
function fontIn(d: PDFDocument, f: string) { let m = made.get(d); if (!m) made.set(d, m = new Map()); if (!m.has(f)) m.set(f, d.embedFont(f as StandardFonts)); return m.get(f)! }
function ctmAt(ops: Op[], end: number, start: M): M { let m = start; const stack: M[] = []; for (let i = 0; i < end; i++) { const o = ops[i]; if (o.op === 'q') stack.push(m); else if (o.op === 'Q') m = stack.pop() ?? m; else if (o.op === 'cm') m = mul(o.args as unknown as M, m) } return m }
export type { Bytes, PDFRef }

/** Turns the text someone typed back into letters: those they did not touch stay the letters of the page. */
export function lettersFrom(was: Letter[], text: { c: string; st: number }[]): Letter[] {
  const same = (l: Letter, at: number) => at >= 0 && [...Array(l.c.length).keys()].every((k) => text[at + k]?.c === l.c[k] && text[at + k].st === l.st)
  let a = 0, i = 0, z = was.length, e = text.length
  while (a < was.length && same(was[a], i)) i += was[a++].c.length
  while (z > a && e - was[z - 1].c.length >= i && same(was[z - 1], e - was[z - 1].c.length)) e -= was[--z].c.length
  return [...was.slice(0, a), ...text.slice(i, e).map((t) => ({ ...t, old: null })), ...was.slice(z)]
}
export const textOf = (l: Letter[]) => l.map((q) => q.c).join('')
