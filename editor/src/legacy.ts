/** Word and PowerPoint files from before 2007, as pages to read. Both are piles of records inside a small file system of their own. */
import { CFB } from '@e965/xlsx'
import { unzlibSync } from 'fflate'
import { h } from './kit'
import { shown } from './meta'

export interface Streams { get(name: string): Uint8Array | null }
export function streams(b: Uint8Array): Streams {
  let c: ReturnType<typeof CFB.read>; try { c = CFB.read(b as never, { type: 'array' }) } catch { throw new Error('This file is damaged, or it is not what its name says.') }
  return { get(name) { const e = CFB.find(c, '/' + name); return e?.content ? new Uint8Array(e.content as unknown as ArrayLike<number>) : null } }
}
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const ansi = new TextDecoder('windows-1252'), wide = new TextDecoder('utf-16le')

/** The picture in an Office drawing record, as an address. */
function blip(b: Uint8Array, at: number): string {
  const v = view(b); if (at + 8 > b.length) return ''
  let kind = v.getUint16(at + 2, true), len = v.getUint32(at + 4, true), from = at + 8
  if (kind === 0xf007) { from += 36; if (from + 8 > b.length) return ''; const name = b[at + 8 + 33]; return blip(b, from + name) }
  if (kind < 0xf01a || kind > 0xf029) return ''
  const inst = v.getUint16(at, true) >> 4, meta = kind <= 0xf01c, two = { 0xf01a: 0x3d5, 0xf01b: 0x217, 0xf01c: 0x543, 0xf01d: 0x46b, 0xf01e: 0x6e1, 0xf01f: 0x7a9, 0xf029: 0x6e5 }[kind] === inst || inst === 0x6e3
  const head = (two ? 32 : 16) + (meta ? 34 : 1), end = Math.min(b.length, from + len); let data = b.subarray(from + head, end)
  if (meta) {
    const r = from + (two ? 32 : 16), packed = b[r + 32] === 0; if (packed) try { data = unzlibSync(data) } catch { return '' }
    if (kind === 0xf01b) { const o = new Uint8Array(22 + data.length), w = view(o), x = [0, 1, 2, 3].map((i) => v.getInt32(r + 4 + i * 4, true)); w.setUint32(0, 0x9ac6cdd7, true); x.forEach((n, i) => w.setInt16(6 + i * 2, n, true)); w.setUint16(14, 1440, true); o.set(data, 22); data = o }
  }
  if (kind === 0xf01f) { const o = new Uint8Array(14 + data.length), w = view(o), d = view(data), n = d.getUint16(14, true), used = d.getUint32(32, true); o[0] = 0x42; o[1] = 0x4d; w.setUint32(2, o.length, true); w.setUint32(10, 14 + d.getUint32(0, true) + (n <= 8 ? (used || 1 << n) * 4 : 0), true); o.set(data, 14); data = o }
  return shown(data, '')
}

// ---- Word

interface Look { b?: boolean; i?: boolean; s?: boolean; gone?: boolean; u?: boolean; size?: number; color?: string; back?: string; font?: number; up?: string; pic?: number; spec?: boolean; data?: boolean }
interface Para { al?: number; left?: number; first?: number; right?: number; before?: number; after?: number; table?: boolean; ttp?: boolean; lvl?: number; list?: number; page?: boolean; edges?: number[]; cells?: number[]; depth?: number; edge?: Record<string, string>; close?: boolean; lined?: boolean }
const ICO = ['', '#000', '#00f', '#0ff', '#0f0', '#f0f', '#f00', '#ff0', '#fff', '#000080', '#008080', '#008000', '#800080', '#800000', '#808000', '#808080', '#c0c0c0']

function sprms(b: Uint8Array, at: number, end: number, look: Look, par: Para, base: Look) {
  const v = view(b)
  while (at + 2 <= end) {
    const op = v.getUint16(at, true), spra = op >> 13; at += 2
    let n = [1, 1, 2, 4, 2, 2, 0, 3][spra], from = at
    if (spra === 6) { if (op === 0xd608) { n = v.getUint16(at, true) + 1; from = at + 2 } else { n = b[at] + 1; from = at + 1; if (op === 0xc615 && b[at] === 255) { const d = b[at + 1]; n = 2 + d * 4 + 1 + b[at + 2 + d * 4] * 3 } } }
    if (at + n > end) return
    const one = b[from], two = n > 1 ? v.getUint16(from, true) : one, signed = n > 1 ? v.getInt16(from, true) : one, flip = (k: 'b' | 'i' | 's' | 'gone') => { look[k] = one === 0x81 ? !base[k] : one === 0x80 ? base[k] : one === 1 }
    switch (op) {
      case 0x0835: flip('b'); break
      case 0x0836: flip('i'); break
      case 0x0837: flip('s'); break
      case 0x083c: flip('gone'); break
      case 0x0855: look.spec = one === 1; break
      case 0x0806: look.data = one === 1; break
      case 0x2a3e: look.u = one > 0; break
      case 0x4a43: look.size = two / 2; break
      case 0x2a42: look.color = ICO[one] ?? ''; break
      case 0x6870: look.color = b[from + 3] === 255 ? '' : `rgb(${b[from]},${b[from + 1]},${b[from + 2]})`; break
      case 0x2a0c: look.back = ICO[one] ?? ''; break
      case 0x4a4f: look.font = two; break
      case 0x2a48: look.up = ['', 'super', 'sub'][one] ?? ''; break
      case 0x6a03: look.pic = v.getUint32(from, true); look.spec = true; break
      case 0x2403: case 0x2461: par.al = one; break
      case 0x2416: par.table = one > 0; break
      case 0x2417: par.ttp = one > 0; break
      case 0x6649: par.depth = v.getUint32(from, true); break
      case 0x845e: case 0x840f: par.left = signed; break
      case 0x8460: case 0x8411: par.first = signed; break
      case 0x845d: case 0x840e: par.right = signed; break
      case 0xa413: par.before = two; break
      case 0xa414: par.after = two; break
      case 0x246d: par.close = one > 0; break
      case 0x6424: case 0x6425: case 0x6426: case 0x6427: case 0xc64e: case 0xc64f: case 0xc650: case 0xc651: { const old = op < 0x7000, side = ['top', 'left', 'bottom', 'right'][old ? op - 0x6424 : op - 0xc64e], w = b[from + (old ? 0 : 4)], kind = b[from + (old ? 1 : 5)], c = old ? ICO[b[from + 2]] || '#000' : b[from + 3] === 255 ? '#000' : `rgb(${b[from]},${b[from + 1]},${b[from + 2]})`; par.edge = { ...par.edge, [side]: kind && kind !== 255 ? `${Math.max(0.75, w / 8)}pt ${kind === 3 ? 'double' : kind === 6 ? 'dotted' : kind === 7 ? 'dashed' : 'solid'} ${c}` : '' }; break }
      case 0xd605: case 0xd613: { const step = op === 0xd605 ? 4 : 8, type = op === 0xd605 ? 1 : 5; par.lined = false; for (let i = 0; i < 6 && i * step + type < n; i++) if (b[from + i * step + type]) par.lined = true; break }
      case 0x2407: par.page = one > 0; break
      case 0x260a: par.lvl = one; break
      case 0x460b: par.list = two; break
      case 0xd608: { const m = one; par.edges = []; par.cells = []; for (let i = 0; i <= m; i++) par.edges.push(v.getInt16(from + 1 + i * 2, true)); for (let i = 0; i < m; i++) { const o = from + 3 + m * 2 + i * 20; par.cells.push(o + 2 <= at + n ? v.getUint16(o, true) : 0); if (o + 20 <= at + n) for (const q of [4, 8, 12, 16]) if (b[o + q + 1] && b[o + q + 1] !== 255) par.lined = true } break }
    }
    at += n
  }
}

export function doc(bytes: Uint8Array): HTMLElement {
  const all = streams(bytes), b = all.get('WordDocument'); if (!b || b.length < 0x200) throw new Error('This is not a Word file, or it is damaged.')
  const v = view(b), flags = v.getUint16(10, true)
  if (flags & 0x100) throw new Error('This document has a password. Vein cannot open those yet.')
  if (v.getUint16(2, true) < 193) throw new Error('This document is from a Word older than 1997. Vein cannot read those yet.')
  const t = all.get(flags & 0x200 ? '1Table' : '0Table'), data = all.get('Data'); if (!t) throw new Error('This document is damaged.')
  const tv = view(t), fc = (i: number): [number, number] => [v.getUint32(0x9a + i * 8, true), v.getUint32(0x9e + i * 8, true)], total = v.getUint32(0x4c, true)
  // The text lies in pieces, some with one byte a letter and some with two.
  const pieces: { cp: number; end: number; at: number; w: number }[] = []
  { let [o, n] = fc(33); const end = o + n
    while (o < end && t[o] === 1) o += 3 + tv.getUint16(o + 1, true)
    if (t[o] !== 2) throw new Error('This document is damaged.')
    const size = tv.getUint32(o + 1, true), c = (size - 4) / 12; o += 5
    for (let i = 0; i < c; i++) { const f = tv.getUint32(o + (c + 1) * 4 + i * 8 + 2, true), thin = (f & 0x40000000) !== 0; pieces.push({ cp: tv.getUint32(o + i * 4, true), end: Math.min(total, tv.getUint32(o + i * 4 + 4, true)), at: thin ? (f & 0x3fffffff) >> 1 : f & 0x3fffffff, w: thin ? 1 : 2 }) } }
  // Looks of letters and of paragraphs hang on places in the file, in pages of 512 bytes.
  const runs = (i: number, step: number) => {
    const [o, n] = fc(i), c = (n - 4) / 8, out: { from: number; to: number; at: number }[] = []
    for (let k = 0; k < c; k++) { const p = (tv.getUint32(o + (c + 1) * 4 + k * 4, true) & 0x3fffff) * 512; if (p + 512 > b.length) continue; const m = b[p + 511]; for (let j = 0; j < m; j++) { const w = b[p + (m + 1) * 4 + j * step] * 2; out.push({ from: v.getUint32(p + j * 4, true), to: v.getUint32(p + j * 4 + 4, true), at: w ? p + w : 0 }) } }
    return out.sort((x, y) => x.from - y.from)
  }
  const chp = runs(12, 1), pap = runs(13, 13)
  const seek = (l: { from: number; to: number; at: number }[], at: number) => { let a = 0, z = l.length - 1; while (a <= z) { const m = (a + z) >> 1; if (at < l[m].from) z = m - 1; else if (at >= l[m].to) a = m + 1; else return l[m] } return null }
  // Styles, each on top of the one it is based on.
  interface Sty { name: string; look: Look; par: Para; base: number; raw: [number, number][]; kind: number; done?: boolean }
  const styles: (Sty | null)[] = []
  { const [o, n] = fc(1); if (n > 4) { const head = tv.getUint16(o, true), count = tv.getUint16(o + 2, true), size = tv.getUint16(o + 4, true); let at = o + 2 + head
    for (let i = 0; i < count && at + 2 <= o + n; i++) {
      const len = tv.getUint16(at, true), s = at + 2; at = s + len; if (len < size + 2) { styles.push(null); continue }
      const kb = tv.getUint16(s + 2, true), cu = tv.getUint16(s + 4, true) & 15, ln = tv.getUint16(s + size, true); let q = s + size + 2 + ln * 2 + 2; const raw: [number, number][] = []
      for (let u = 0; u < cu && q + 2 <= at; u++) { const l = tv.getUint16(q, true); raw.push([q + 2, q + 2 + l]); q += 2 + l + (l & 1) }
      styles.push({ name: wide.decode(t.subarray(s + size + 2, s + size + 2 + ln * 2)), look: {}, par: {}, base: kb >> 4, kind: kb & 15, raw })
    } } }
  const style = (i: number, deep = 0): Sty | null => {
    const s = styles[i]; if (!s || s.done || deep > 12) return s ?? null
    const up = s.base !== 0xfff && s.base !== i ? style(s.base, deep + 1) : null; s.done = true; s.look = { ...up?.look }; s.par = { ...up?.par }
    const base = { ...s.look }; if (s.kind === 1) { if (s.raw[0]) sprms(t, s.raw[0][0] + 2, s.raw[0][1], s.look, s.par, base); if (s.raw[1]) sprms(t, s.raw[1][0], s.raw[1][1], s.look, s.par, base) } else if (s.kind === 2 && s.raw[0]) sprms(t, s.raw[0][0], s.raw[0][1], s.look, s.par, base)
    return s
  }
  const fonts: string[] = []
  { const [o, n] = fc(15); if (n > 4) { let at = o + 4; const c = tv.getUint16(o, true); for (let i = 0; i < c && at < o + n; i++) { const l = t[at]; let s = ''; for (let q = at + 40; q + 1 < at + 1 + l; q += 2) { const u = tv.getUint16(q, true); if (!u) break; s += String.fromCharCode(u) } fonts.push(s); at += 1 + l } } }
  // Numbered and dotted lists.
  const lists = new Map<number, { start: number; kind: number; text: string }[]>(), lfo: number[] = [], counts = new Map<string, number>()
  try { const [o, n] = fc(73); if (n > 2) { const c = tv.getInt16(o, true); let at = o + 2 + c * 28; for (let i = 0; i < c; i++) { const r = o + 2 + i * 28, one = t[r + 26] & 1, l = []; for (let k = 0; k < (one ? 1 : 9); k++) { const a = t[at + 24], z = t[at + 25], q = at + 28 + a + z, len = tv.getUint16(q, true); l.push({ start: tv.getUint32(at, true), kind: t[at + 4], text: wide.decode(t.subarray(q + 2, q + 2 + len * 2)) }); at = q + 2 + len * 2 } lists.set(tv.getInt32(r, true), l) } }
    const [p, m] = fc(74); if (m > 4) for (let i = 0; i < tv.getUint32(p, true); i++) lfo.push(tv.getInt32(p + 4 + i * 16, true)) } catch { /* then the lines stand without their numbers */ }
  const number = (n: number, kind: number) => kind === 1 || kind === 2 ? roman(n, kind === 1) : kind === 3 || kind === 4 ? String.fromCharCode((kind === 3 ? 65 : 97) + ((n - 1) % 26)).repeat(Math.ceil(n / 26)) : String(n)
  const mark = (par: Para): string => {
    if (!par.list || par.list > lfo.length) return ''; const id = lfo[par.list - 1], l = lists.get(id), at = Math.min(par.lvl ?? 0, (l?.length ?? 1) - 1), d = l?.[at]; if (!d) return ''
    if (d.kind === 23) return /[\u00b7\uf0b7]/.test(d.text) ? '•' : /^[\uf000-\uf0ff]/.test(d.text) ? '▪' : d.text
    if (d.kind === 255) return ''
    const key = (k: number) => id + ':' + k; counts.set(key(at), counts.has(key(at)) ? counts.get(key(at))! + 1 : d.start); for (let k = at + 1; k < 9; k++) counts.delete(key(k))
    return [...d.text].map((c) => { const k = c.charCodeAt(0); return k < 9 ? number(counts.get(key(k)) ?? l![k]?.start ?? 1, l![k]?.kind ?? 0) : c }).join('')
  }
  const picture = (at: number): HTMLElement | null => {
    if (!data || at + 0x44 > data.length) return null; const d = view(data), len = d.getInt32(at, true), head = d.getUint16(at + 4, true), w = (d.getUint16(at + 0x1c, true) * d.getUint16(at + 0x20, true)) / 1000 / 20, hh = (d.getUint16(at + 0x1e, true) * d.getUint16(at + 0x22, true)) / 1000 / 20
    for (let o = at + head; o + 8 < at + len && o + 8 < data.length;) { const src = blip(data, o); if (src) return h('img', { src, style: w > 1 ? `width:${w}pt;height:${hh}pt` : '' }); o += 8 + d.getUint32(o + 4, true) }
    return null
  }
  const out = h('div', { class: 'read' }); let line: (HTMLElement | Text)[] = [], cell: HTMLElement[] = [], row: HTMLElement[] = [], table: HTMLTableElement | null = null, field: ('code' | 'text')[] = [], n = 0, fresh = false, before: unknown = null, last: HTMLElement | null = null
  const endPar = (fcAt: number, kind: string) => {
    const r = seek(pap, fcAt), look: Look = {}, par: Para = {}; let s: Sty | null = null
    if (r?.at) { let o = r.at, l = b[o]; if (l === 0) { l = b[o + 1] * 2; o += 2 } else { l = l * 2 - 1; o += 1 } s = style(v.getUint16(o, true)); Object.assign(par, s?.par); sprms(b, o + 2, Math.min(o + l, b.length), look, par, {}) } else s = style(0)
    const head = /^heading ([1-6])/i.exec(s?.name ?? '')?.[1] ?? (/^title$/i.test(s?.name ?? '') ? '1' : ''), pt = (x: number) => x / 20 + 'pt', m = par.ttp ? '' : mark(par)
    if (par.ttp) { const e = par.edges; row.forEach((c, i) => { if (e && e[i + 1] > e[i]) c.style.width = pt(e[i + 1] - e[i]); if ((par.cells?.[i] ?? 0) & 0x20 && !((par.cells?.[i] ?? 0) & 0x40)) c.style.borderTop = '0' }); if (!table) out.append(table = h('table')); table.append(h('tr', { class: par.lined ? undefined : 'unlined' }, ...row)); row = []; cell = []; line = []; return }
    const css = [par.al && `text-align:${['', 'center', 'right', 'justify'][par.al] ?? 'justify'}`, par.left && `margin-left:${pt(par.left)}`, par.right && `margin-right:${pt(par.right)}`, par.first && `text-indent:${pt(par.first)}`, par.before !== undefined && `margin-top:${pt(par.before)}`, par.after !== undefined && `margin-bottom:${pt(par.after)}`, ...Object.entries(par.edge ?? {}).map(([k, v]) => v && `border-${k}:${v}`)].filter(Boolean).join(';')
    const e = h((head ? 'h' + head : 'p') as 'p', { style: css, class: fresh || par.page ? 'fresh' : undefined }, m && h('span', { class: 'mark' }, m + '\u2002'), ...line); if (!line.length && !m) e.append(h('br')); line = []; fresh = false
    // Neighbours of one style stand close when the style asks for it.
    if (par.close && s === before) { e.style.marginTop = '0'; if (last) last.style.marginBottom = '0' } before = par.close ? s : null; last = e
    if (par.table || kind === '\x07') { cell.push(e); if (kind === '\x07') { row.push(h('td', {}, ...cell)); cell = [] } } else { table = null; out.append(e) }
  }
  const dress = (s: string, l: Look, kind: Look) => {
    const a = { ...kind, ...l }; if (a.gone || !s) return; const deco = [a.u && 'underline', a.s && 'line-through'].filter(Boolean).join(' '), f = a.font !== undefined ? fonts[a.font] : ''
    const css = [a.b !== undefined && `font-weight:${a.b ? 'bold' : 'normal'}`, a.i && 'font-style:italic', deco && 'text-decoration:' + deco, a.size && `font-size:${a.size}pt`, a.color && 'color:' + a.color, a.back && 'background:' + a.back, f && `font-family:"${f.replace(/["\\]/g, '')}",serif`, a.up && `vertical-align:${a.up};font-size:smaller`].filter(Boolean).join(';')
    line.push(css ? h('span', { style: css }, s) : document.createTextNode(s))
  }
  for (const p of pieces) {
    for (let cp = p.cp; cp < p.end;) {
      const at = p.at + (cp - p.cp) * p.w, r = seek(chp, at), q = seek(pap, at), stop = Math.min(p.end, r ? cp + Math.max(1, Math.ceil((r.to - at) / p.w)) : p.end, q ? cp + Math.max(1, Math.ceil((q.to - at) / p.w)) : p.end), s = (p.w === 1 ? ansi : wide).decode(b.subarray(at, p.at + (stop - p.cp) * p.w))
      let base: Look = {}; if (q?.at) { const o = q.at + (b[q.at] === 0 ? 2 : 1); base = style(v.getUint16(o, true))?.look ?? {} } else base = style(0)?.look ?? {}
      const look: Look = {}; if (r?.at) sprms(b, r.at + 1, r.at + 1 + b[r.at], look, {}, base)
      let part = ''; const put = () => { if (part && field[field.length - 1] !== 'code') dress(part, look, base); part = '' }
      for (let i = 0; i < s.length; i++) {
        const c = s[i], code = c.charCodeAt(0)
        if (code >= 32) { part += c; continue }
        if (c === '\t' || c === '\x0b') { part += c === '\t' ? '\t' : '\n'; continue }
        put()
        if (c === '\x13') field.push('code'); else if (c === '\x14') { if (field.length) field[field.length - 1] = 'text' } else if (c === '\x15') field.pop()
        else if (c === '\x01') { const e = look.pic !== undefined && !look.data ? picture(look.pic) : null; if (e && field[field.length - 1] !== 'code') line.push(e) }
        else if (c === '\x1e') part += '\u2011'
        else if (c === '\r' || c === '\x07' || c === '\x0c') { endPar(at + i * p.w, c); if (c === '\x0c') fresh = true; if (++n > 40000) { out.append(h('p', {}, 'This document goes on. Open it in Word to see the rest.')); return out } }
      }
      put(); cp = stop
    }
  }
  if (line.length) out.append(h('p', {}, ...line))
  return out
}
function roman(n: number, big: boolean) { let s = ''; for (const [k, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as [number, string][]) while (n >= k) { s += r; n -= k } return big ? s.toUpperCase() : s }

// ---- PowerPoint

interface Rec { kind: number; inst: number; at: number; end: number }
export function ppt(bytes: Uint8Array): { w: number; h: number; slides: HTMLElement[] } {
  const all = streams(bytes), own = all.get('PP97_DUALSTORAGE/PowerPoint Document') ? 'PP97_DUALSTORAGE/' : '', b = all.get(own + 'PowerPoint Document'), user = all.get(own + 'Current User'), pics = all.get(own + 'Pictures'); if (!b) throw new Error('This is not a PowerPoint file, or it is damaged.')
  const v = view(b), inside = (r: Rec): Rec[] => { const out: Rec[] = []; for (let o = r.at; o + 8 <= r.end;) { const k = v.getUint16(o + 2, true), n = v.getUint32(o + 4, true); if (o + 8 + n > r.end) break; out.push({ kind: k, inst: v.getUint16(o, true) >> 4, at: o + 8, end: o + 8 + n }); o += 8 + n } return out }
  const rec = (o: number): Rec => ({ kind: v.getUint16(o + 2, true), inst: v.getUint16(o, true) >> 4, at: o + 8, end: Math.min(b.length, o + 8 + v.getUint32(o + 4, true)) }), kid = (r: Rec | undefined, k: number) => r && inside(r).find((x) => x.kind === k)
  // Every save adds to the end of the file. The newest list of places comes first, so a place already known stays.
  const places = new Map<number, number>(); let main = 0
  if (user && user.length >= 20) { let o = view(user).getUint32(16, true); if (view(user).getUint32(12, true) === 0xf3d1c4df) throw new Error('This presentation has a password. Vein cannot open those yet.')
    for (let turns = 0; o && o + 28 <= b.length && turns < 2000; turns++) { const r = rec(o); if (r.kind !== 4085) break; if (!main) main = v.getUint32(r.at + 16, true); const d = rec(v.getUint32(r.at + 12, true)); for (let q = d.at; q + 4 <= d.end;) { const x = v.getUint32(q, true), id = x & 0xfffff, n = x >>> 20; q += 4; for (let i = 0; i < n && q + 4 <= d.end; i++, q += 4) if (!places.has(id + i)) places.set(id + i, v.getUint32(q, true)) } o = v.getUint32(r.at + 8, true) } }
  const at = places.get(main), docu = at !== undefined ? rec(at) : inside({ kind: 0, inst: 0, at: 0, end: b.length }).find((r) => r.kind === 1000); if (!docu || docu.kind !== 1000) throw new Error('This presentation is damaged.')
  const size = kid(docu, 1001), W = size ? v.getInt32(size.at, true) : 5760, H = size ? v.getInt32(size.at + 4, true) : 4320, k = 960 / W
  const fonts = inside(kid(kid(docu, 1010), 2005) ?? { kind: 0, inst: 0, at: 0, end: 0 }).filter((r) => r.kind === 4023).map((r) => wide.decode(b.subarray(r.at, r.at + 64)).split('\0')[0])
  const store = inside(kid(kid(docu, 1035), 0xf000) ?? { kind: 0, inst: 0, at: 0, end: 0 }).find((r) => r.kind === 0xf001), art = store ? inside(store).map((r) => (pics && r.end - r.at >= 36 ? v.getUint32(r.at + 28, true) : -1)) : []
  const image = (n: number) => { const o = art[n - 1]; return pics && o !== undefined && o >= 0 && o < pics.length ? blip(pics, o) : '' }
  interface Txt { kind: number; text: string; style?: Rec }
  const texts = (list: Rec[]): Txt[] => { const out: Txt[] = []; for (const r of list) { if (r.kind === 3999) out.push({ kind: v.getUint32(r.at, true), text: '' }); else if (r.kind === 4000 || r.kind === 4008) { if (!out.length || out[out.length - 1].text) out.push({ kind: 4, text: '' }); out[out.length - 1].text = (r.kind === 4000 ? wide : ansi).decode(b.subarray(r.at, r.end)) } else if (r.kind === 4001 && out.length) out[out.length - 1].style = r } return out }
  // Words of titles and points may stand in the list of slides instead of on the slide.
  const line: { ref: number; id: number; texts: Txt[] }[] = [], masters = new Map<number, number>()
  for (const l of inside(docu).filter((r) => r.kind === 4080)) { let run: Rec[] = []; const end = () => { if (line.length && run.length) line[line.length - 1].texts = texts(run); run = [] }
    for (const r of inside(l)) { if (r.kind !== 1011) { run.push(r); continue } const ref = v.getUint32(r.at, true); if (l.inst === 0) { end(); line.push({ ref, id: v.getUint32(r.at + 12, true), texts: [] }) } else if (l.inst === 1) masters.set(v.getUint32(r.at + 12, true), ref) } if (l.inst === 0) end() }
  const scheme = (s: Rec | undefined) => { const r = s && inside(s).find((x) => x.kind === 2032 && x.inst === 1); return r ? Array.from({ length: 8 }, (_, i) => `rgb(${b[r.at + i * 4]},${b[r.at + i * 4 + 1]},${b[r.at + i * 4 + 2]})`) : null }
  const tint = (n: number, c: string[]) => (n >>> 24 === 8 || (n >>> 24) & 0x08 ? c[n & 255] ?? '' : `rgb(${n & 255},${(n >> 8) & 255},${(n >> 16) & 255})`)
  interface Pf { al?: number; dot?: boolean; left?: number; first?: number; char?: string; gap?: number; tall?: number }
  const pf = (o: number): [Pf, number] => {
    const m = v.getUint32(o, true), q: Pf = {}; o += 4; if (m & 15) { const f = v.getUint16(o, true); if (m & 1) q.dot = (f & 1) !== 0; o += 2 } if (m & 0x80) { q.char = String.fromCharCode(v.getUint16(o, true)); o += 2 } for (const bit of [0x10, 0x40]) if (m & bit) o += 2; if (m & 0x20) o += 4
    if (m & 0x800) { q.al = v.getUint16(o, true); o += 2 } if (m & 0x1000) { q.tall = v.getInt16(o, true); o += 2 } if (m & 0x2000) { q.gap = v.getInt16(o, true); o += 2 } if (m & 0x4000) o += 2; if (m & 0x100) { q.left = v.getInt16(o, true); o += 2 } if (m & 0x400) { q.first = v.getInt16(o, true); o += 2 } if (m & 0x8000) o += 2; if (m & 0x100000) o += 2 + v.getUint16(o, true) * 4; if (m & 0x10000) o += 2; if (m & 0xe0000) o += 2; if (m & 0x200000) o += 2
    return [q, o]
  }
  const cf = (o: number, c: string[]): [string, number] => {
    const m = v.getUint32(o, true), css: string[] = []; o += 4
    if (m & 0xffff) { const f = v.getUint16(o, true); o += 2; if (m & 1) css.push('font-weight:' + (f & 1 ? 'bold' : 'normal')); if (m & 2) css.push('font-style:' + (f & 2 ? 'italic' : 'normal')); if (m & 4) css.push('text-decoration:' + (f & 4 ? 'underline' : 'none')) }
    if (m & 0x10000) { const f = fonts[v.getUint16(o, true)]; if (f) css.push(`font-family:"${f.replace(/["\\]/g, '')}",sans-serif`); o += 2 } for (const bit of [0x200000, 0x400000, 0x800000]) if (m & bit) o += 2
    if (m & 0x20000) { css.push(`font-size:${v.getUint16(o, true) * 8 * k}px`); o += 2 } if (m & 0x40000) { const at = b[o + 3], q = at < 8 ? c[at] : at === 0xfe ? `rgb(${b[o]},${b[o + 1]},${b[o + 2]})` : ''; if (q) css.push('color:' + q); o += 4 } if (m & 0x80000) { const q = v.getInt16(o, true); if (q) css.push(`vertical-align:${q > 0 ? 'super' : 'sub'}`); o += 2 }
    return [css.join(';'), o]
  }
  // What the master says about titles, points and the rest, level by level.
  let master: Rec[] = []; const levels = new Map<string, { pf: Pf; css: string }[]>(), general = inside(kid(docu, 1010) ?? { kind: 0, inst: 0, at: 0, end: 0 }).filter((r) => r.kind === 4003)
  const usual = (kind: number, c: string[]): { pf: Pf; css: string }[] => {
    const r = master.find((x) => x.inst === kind) ?? master.find((x) => x.inst === ({ 5: 1, 7: 1, 8: 1, 6: 0 }[kind] ?? kind)) ?? general.find((x) => x.inst === kind); if (!r) return []
    const key = r.at + c.join(), was = levels.get(key); if (was) return was; const out: { pf: Pf; css: string }[] = []; levels.set(key, out)
    try { let o = r.at + 2; for (let i = 0; i < Math.min(5, v.getUint16(r.at, true)) && o < r.end; i++) { if (r.inst >= 5) o += 2; const [q, a] = pf(o), [css, z] = cf(a, c); o = z; out.push({ pf: { ...out[i - 1]?.pf, ...q }, css: (out[i - 1]?.css ?? '') + ';' + css }) } } catch { /* then it stays plain */ }
    return out
  }
  const write = (t: Txt, c: string[], box: HTMLElement) => {
    const title = t.kind === 0 || t.kind === 6, body = t.kind === 1 || t.kind === 5 || t.kind === 7 || t.kind === 8, n = t.text.length + 1; interface Run { n: number; css: string } const pars: { n: number; al: number; lvl: number; dot: boolean | null; own: Pf }[] = [], runs: Run[] = []
    const r = t.style; if (r) { let o = r.at, left = n
      while (left > 0 && o + 10 <= r.end) { const len = v.getUint32(o, true), lvl = v.getUint16(o + 4, true), [q, to] = pf(o + 6); o = to; pars.push({ n: len, al: q.al ?? -1, lvl, dot: q.dot ?? null, own: q }); left -= len }
      left = n; while (left > 0 && o + 8 <= r.end) { const len = v.getUint32(o, true), [css, to] = cf(o + 4, c); o = to; runs.push({ n: len, css }); left -= len } }
    const base = usual(t.kind, c)
    box.style.fontSize = (title ? 44 : body ? 32 : 18) * 8 * k + 'px'; box.style.color = c[title ? 3 : 1] ?? ''; if (title) box.style.textAlign = 'center'
    let from = 0, pi = 0, pu = 0, ri = 0, ru = 0
    for (const s of t.text.replace(/\r$/, '').split('\r')) {
      const p = pars[pi], lv = base[p?.lvl ?? 0] ?? base[0], gap = p?.own.gap ?? lv?.pf.gap ?? 0, tall = p?.own.tall ?? lv?.pf.tall ?? 0, al = p && p.al >= 0 ? p.al : lv?.pf.al ?? -1, dot = p?.dot ?? lv?.pf.dot ?? body, left = lv?.pf.left !== undefined && (body || dot) ? `${lv.pf.left * k}px` : `${(p?.lvl ?? 0) * 1.1 + (dot ? 1 : 0)}em`, e = h('p', { style: [lv?.css, al >= 0 && `text-align:${['left', 'center', 'right', 'justify'][al] ?? 'left'}`, `margin-left:${left}`, gap > 0 ? `margin-top:${gap / 100}em` : gap < 0 && `margin-top:${-gap * k}px`, tall > 0 ? `line-height:${(tall / 100) * 1.17}` : tall < 0 && `line-height:${-tall * k}px`].filter(Boolean).join(';') }); if (dot && s) { const c0 = lv?.pf.char ?? '•'; e.append(h('span', { class: 'dotted' }, /[\x20-\uefff]/.test(c0) && !/[§Øüv]/.test(c0) ? c0 : '•')) }
      for (let i = 0; i < s.length;) { const q = runs[ri], take = q ? Math.min(s.length - i, q.n - ru) : s.length - i; if (take <= 0) { ri++; ru = 0; if (ri > runs.length) break; continue } e.append(h('span', { style: q?.css ?? '' }, s.slice(i, i + take).replace(/\x0b/g, '\n'))); i += take; ru += take }
      ru++; if (runs[ri] && ru >= runs[ri].n) { ru -= runs[ri].n; ri++ } pu += s.length + 1; if (p && pu >= p.n) { pu -= p.n; pi++ } from += s.length + 1; if (!s) e.append(h('br')); box.append(e)
    }
  }
  const draw = (slide: Rec, words: Txt[], c: string[], into: HTMLElement, master: boolean, ground = true, things = true) => {
    const fill = (p: Map<number, number>, d: string) => { const a = (p.has(385) ? tint(p.get(385)!, c) : '') || d, kind = p.get(384) ?? 0; if (kind < 4 || kind > 7) return a; const z = (p.has(387) ? tint(p.get(387)!, c) : '') || '#fff', turn = ((p.get(395) ?? 0) | 0) / 65536, focus = (p.get(396) ?? 0) | 0; return kind === 5 || kind === 6 ? `radial-gradient(${z},${a})` : `linear-gradient(${180 - turn}deg,${focus === 50 ? `${a},${z},${a}` : focus === -50 ? `${z},${a},${z}` : focus === 100 ? `${a},${z}` : `${z},${a}`})` }
    const dg = kid(kid(slide, 1036), 0xf002); if (!dg) return
    const back = (r: Rec | undefined) => { const p = r && props(r), f = p?.get(385), pic = p?.get(390); if (!p) return; if (pic && (p.get(384) ?? 0) > 1) { const src = image(pic); if (src) into.style.background = `url(${src}) center/100% 100%` } else if (f !== undefined && ((p.get(447) ?? 0x10) & 0x10)) into.style.background = fill(p, '') }
    const props = (sp: Rec) => { const m = new Map<number, number>(); for (const r of inside(sp).filter((x) => x.kind === 0xf00b)) for (let i = 0; i < r.inst && r.at + i * 6 + 6 <= r.end; i++) m.set(v.getUint16(r.at + i * 6, true) & 0x3fff, v.getUint32(r.at + i * 6 + 2, true)); return m }
    if (ground) back(inside(dg).find((r) => r.kind === 0xf004))
    if (!things) return
    const group = (g: Rec, map: (x: number, y: number) => [number, number], top: boolean) => { let inner = map, first = true
      for (const s of inside(g)) {
        if (s.kind === 0xf003) { group(s, inner, false); continue } if (s.kind !== 0xf004) continue
        const q = inside(s), fsp = q.find((r) => r.kind === 0xf00a), an = q.find((r) => r.kind === 0xf010), ch = q.find((r) => r.kind === 0xf00f), fl = fsp ? v.getUint32(fsp.at + 4, true) : 0; if (fl & 8) continue
        let box: [number, number, number, number] | null = null
        if (an) { const wide4 = an.end - an.at >= 16, n = [0, 1, 2, 3].map((i) => (wide4 ? v.getInt32(an.at + i * 4, true) : v.getInt16(an.at + i * 2, true))); box = [n[1], n[0], n[2], n[3]] } else if (ch) { const [x, y, X, Y] = [0, 1, 2, 3].map((i) => v.getInt32(ch.at + i * 4, true)), a = map(x, y), z = map(X, Y); box = [a[0], a[1], z[0], z[1]] }
        if (first) { first = false; const gr = q.find((r) => r.kind === 0xf009); if (gr && box && !top) { const [x, y, X, Y] = [0, 1, 2, 3].map((i) => v.getInt32(gr.at + i * 4, true)), B = box, sx = (B[2] - B[0]) / (X - x || 1), sy = (B[3] - B[1]) / (Y - y || 1); inner = (px, py) => [B[0] + (px - x) * sx, B[1] + (py - y) * sy] } continue }
        if (!box) continue
        const data = q.find((r) => r.kind === 0xf011), holder = data && inside(data).some((r) => r.kind === 3011), tb = q.find((r) => r.kind === 0xf00d); if (master && holder) continue
        const p = props(s), kind = fsp?.inst ?? 0, e = h('div', { class: 'shape', style: `left:${Math.min(box[0], box[2]) * k}px;top:${Math.min(box[1], box[3]) * k}px;width:${Math.abs(box[2] - box[0]) * k}px;height:${Math.abs(box[3] - box[1]) * k}px` }), turn = p.get(4); if (turn) e.style.transform = `rotate(${(turn | 0) / 65536}deg)`
        const fills = p.get(447), lines = p.get(511), text = kind === 202 || holder || kind === 75 || kind === 0, filled = fills !== undefined && fills & 0x100000 ? (fills & 16) !== 0 : !text, lined = lines !== undefined && lines & 0x80000 ? (lines & 8) !== 0 : !text
        const ink = p.has(448) ? tint(p.get(448)!, c) : c[1], lw = Math.max(1, ((p.get(459) ?? 9525) / 12700) * 8 * k)
        if (kind === 20 || (kind >= 32 && kind <= 40)) { const w = Math.abs(box[2] - box[0]) * k, hh = Math.abs(box[3] - box[1]) * k, up = ((fl >> 6) & 1) !== ((fl >> 7) & 1), g = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), l = document.createElementNS('http://www.w3.org/2000/svg', 'line'); g.setAttribute('style', 'overflow:visible;position:absolute;inset:0;width:100%;height:100%'); for (const [a, n] of Object.entries({ x1: 0, y1: up ? hh : 0, x2: w, y2: up ? 0 : hh, stroke: ink, 'stroke-width': lw })) l.setAttribute(a, String(n)); g.append(l); e.append(g) }
        else { if (filled && kind !== 75) e.style.background = fill(p, c[4]); if (lined && kind !== 75) e.style.border = `${lw}px solid ${ink}`; if (kind === 3) e.style.borderRadius = '50%'; if (kind === 2) e.style.borderRadius = '12%' }
        const pic = p.get(260) ?? (((p.get(384) ?? 0) > 1 && p.get(390)) || 0); if (pic) { const src = image(pic); if (src) e.append(h('img', { src })) }
        if (tb) { const own = inside(tb), ref = own.find((r) => r.kind === 3998), t = ref ? words[v.getUint32(ref.at, true)] : undefined, l = texts(own), o = h('div', { class: 'says' }); const anchor = p.get(135) ?? 0; o.style.justifyContent = anchor === 1 || anchor === 4 ? 'center' : anchor === 2 || anchor === 5 ? 'flex-end' : ''; if (ref && t) { if (l[0]?.style) t.style = l[0].style; write(t, c, o) } else for (const x of l) write(x, c, o); e.append(o) }
        if (e.childNodes.length || e.style.background || e.style.border) into.append(e)
      } }
    for (const g of inside(dg).filter((r) => r.kind === 0xf003)) group(g, (x, y) => [x, y], true)
  }
  const slides = line.slice(0, 2000).flatMap((s) => { const o = places.get(s.ref); if (o === undefined) return []; const r = rec(o), a = kid(r, 1007), mid = a ? v.getUint32(a.at + 12, true) : 0, fl = a ? v.getUint16(a.at + 20, true) : 7, mo = places.get(masters.get(mid) ?? -1), m = mo !== undefined ? rec(mo) : undefined
    const c = (!(fl & 2) && scheme(r)) || scheme(m) || scheme(r) || ['#fff', '#000', '#888', '#000', '#bbe0e3', '#333399', '#009999', '#99cc00'], e = h('div', { class: 'leaflet', style: `width:960px;height:${H * k}px;background:${c[0]}` }); master = m ? inside(m).filter((x) => x.kind === 4003) : []; try { if (m && fl & 5) draw(m, [], c, e, true, (fl & 4) !== 0, (fl & 1) !== 0); draw(r, s.texts, c, e, false, !(fl & 4)) } catch (x) { console.warn('slide', x) } return [e] })
  return { w: 960, h: H * k, slides }
}
