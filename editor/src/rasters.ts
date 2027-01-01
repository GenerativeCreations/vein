/** Targa, QOI, Netpbm and icons, read and written. What a file says beyond its pixels stays, and so does the way it packs them. */
import type { Bytes } from './kit'
import { edges, exact, glue, needs, places, type Scan, type Sheet } from './scan'

const text = (b: Uint8Array) => String.fromCharCode(...b)
const bad = (what: string) => new Error(`This ${what} is damaged and did not open.`)
const fits = (w: number, h: number, what: string) => { if (!(w > 0 && h > 0)) throw bad(what); if (w * h > 150e6) throw new Error('This picture is larger than Vein can edit. The limit is 150 megapixels.') }

// ---- QOI

const QOI = (r: number, g: number, b: number, a: number) => ((r * 3 + g * 5 + b * 7 + a * 11) % 64) * 4
export function openQoi(b: Bytes): Scan {
  const v = new DataView(b.buffer, b.byteOffset, b.length), w = v.getUint32(4), h = v.getUint32(8)
  fits(w, h, 'QOI picture')
  const open = () => {
    const o = new Uint8ClampedArray(w * h * 4), t = new Uint8Array(256)
    let i = 14, r = 0, g = 0, l = 0, a = 255, run = 0
    for (let p = 0; p < o.length; p += 4) {
      if (run) run--
      else if (i < b.length - 8) {
        const c = b[i++]
        if (c === 254 || c === 255) { r = b[i++]; g = b[i++]; l = b[i++]; if (c === 255) a = b[i++] }
        else if (c < 64) { const k = c * 4; r = t[k]; g = t[k + 1]; l = t[k + 2]; a = t[k + 3] }
        else if (c < 128) { r = (r + ((c >> 4) & 3) - 2) & 255; g = (g + ((c >> 2) & 3) - 2) & 255; l = (l + (c & 3) - 2) & 255 }
        else if (c < 192) { const d = b[i++], k = (c & 63) - 32; r = (r + k - 8 + (d >> 4)) & 255; g = (g + k) & 255; l = (l + k - 8 + (d & 15)) & 255 }
        else run = c & 63
        const k = QOI(r, g, l, a); t[k] = r; t[k + 1] = g; t[k + 2] = l; t[k + 3] = a
      }
      o[p] = r; o[p + 1] = g; o[p + 2] = l; o[p + 3] = a
    }
    return o
  }
  return { kind: 'qoi', what: 'Page', list: [{ w, h, name: 'Picture' }], open, write: ([s]) => qoi({ ...s, rgba: ((c) => () => c)(exact(s, open())) }, b) }
}
export function qoi(s: Sheet, old?: Bytes): Bytes {
  const c = s.rgba(), o = new Uint8Array(22 + s.w * s.h * 5), v = new DataView(o.buffer), t = new Uint8Array(256)
  o.set([0x71, 0x6f, 0x69, 0x66]); v.setUint32(4, s.w); v.setUint32(8, s.h); o[12] = needs(s).clear ? 4 : (old?.[12] ?? 3); o[13] = old?.[13] ?? 0
  let i = 14, r = 0, g = 0, l = 0, a = 255, run = 0
  for (let p = 0; p < c.length; p += 4) {
    const R = c[p], G = c[p + 1], B = c[p + 2], A = c[p + 3]
    if (R === r && G === g && B === l && A === a) { if (++run === 62) { o[i++] = 253; run = 0 } continue }
    if (run) { o[i++] = 191 + run; run = 0 }
    const k = QOI(R, G, B, A)
    if (t[k] === R && t[k + 1] === G && t[k + 2] === B && t[k + 3] === A) o[i++] = k / 4
    else {
      t[k] = R; t[k + 1] = G; t[k + 2] = B; t[k + 3] = A
      const dr = ((R - r) << 24) >> 24, dg = ((G - g) << 24) >> 24, db = ((B - l) << 24) >> 24, x = dr - dg, y = db - dg
      if (A !== a) { o[i++] = 255; o[i++] = R; o[i++] = G; o[i++] = B; o[i++] = A }
      else if (dr > -3 && dr < 2 && dg > -3 && dg < 2 && db > -3 && db < 2) o[i++] = 64 | ((dr + 2) << 4) | ((dg + 2) << 2) | (db + 2)
      else if (dg > -33 && dg < 32 && x > -9 && x < 8 && y > -9 && y < 8) { o[i++] = 128 | (dg + 32); o[i++] = ((x + 8) << 4) | (y + 8) }
      else { o[i++] = 254; o[i++] = R; o[i++] = G; o[i++] = B }
    }
    r = R; g = G; l = B; a = A
  }
  if (run) o[i++] = 191 + run
  o[i + 7] = 1
  return o.slice(0, i + 8)
}

// ---- Netpbm: P1 to P6 in words or in bytes, P7 with any number of channels

interface Net { kind: number; w: number; h: number; top: number; ch: number; head: [number, number]; at: number; end: number; type: string }
function nets(b: Bytes): Net[] {
  const out: Net[] = []
  let i = 0
  const space = (c: number) => c === 32 || (c > 8 && c < 14)
  const word = () => { for (;;) { while (i < b.length && space(b[i])) i++; if (b[i] !== 35) break; while (i < b.length && b[i] !== 10) i++ } const a = i; while (i < b.length && !space(b[i]) && b[i] !== 35) i++; return text(b.subarray(a, i)) }
  while (i < b.length) {
    const from = i, k = word(), kind = +k[1]
    if (!/^P[1-7]$/.test(k)) { if (out.length) break; throw bad('picture') }
    let w = 0, h = 0, top = 1, ch = kind === 3 || kind === 6 ? 3 : 1, type = ''
    if (kind === 7) { for (let n = word(); n && n !== 'ENDHDR'; n = word()) { const x = word(); if (n === 'WIDTH') w = +x; else if (n === 'HEIGHT') h = +x; else if (n === 'DEPTH') ch = +x; else if (n === 'MAXVAL') top = +x; else if (n === 'TUPLTYPE') type = x } } else { w = +word(); h = +word(); if (kind !== 1 && kind !== 4) top = +word() }
    fits(w, h, 'picture'); if (!(top > 0 && top < 65536 && ch > 0 && ch < 17)) throw bad('picture')
    const at = kind < 4 ? i : i + 1
    if (kind < 4) { for (let n = w * h * ch; n > 0 && i < b.length;) { if (b[i] === 35) while (i < b.length && b[i] !== 10) i++; else if (space(b[i])) i++; else { n--; i++; if (kind !== 1) while (i < b.length && !space(b[i])) i++ } } }
    else { const size = kind === 4 ? ((w + 7) >> 3) * h : w * h * ch * (top > 255 ? 2 : 1); if (at + size > b.length) throw bad('picture'); i = at + size }
    out.push({ kind, w, h, top, ch, head: [from, at], at, end: i, type })
    while (i < b.length && space(b[i]) && kind < 4) i++
    if (b[i] !== 80) break
  }
  if (!out.length) throw bad('picture')
  return out
}
export function openNet(b: Bytes): Scan {
  const all = nets(b)
  const numbers = (n: Net) => {
    const o = new Uint16Array(n.w * n.h * n.ch)
    if (n.kind === 4) { const row = (n.w + 7) >> 3; for (let y = 0, k = 0; y < n.h; y++) for (let x = 0; x < n.w; x++) o[k++] = 1 - ((b[n.at + y * row + (x >> 3)] >> (7 - (x & 7))) & 1) }
    else if (n.kind > 4) for (let k = 0, i = n.at, wide = n.top > 255; k < o.length; k++) { o[k] = wide ? (b[i] << 8) | b[i + 1] : b[i]; i += wide ? 2 : 1 }
    else for (let k = 0, i = n.at; k < o.length && i < n.end;) { const c = b[i]; if (c === 35) { while (i < n.end && b[i] !== 10) i++; continue } if (c < 48 || c > 57) { i++; continue } if (n.kind === 1) { o[k++] = 49 - c; i++; continue } let x = 0; while (i < n.end && b[i] > 47 && b[i] < 58) x = x * 10 + b[i++] - 48; o[k++] = x }
    return o
  }
  const clear = (n: Net) => (n.kind === 7 && /ALPHA/.test(n.type) ? n.ch - 1 : -1), tones = (n: Net) => (n.ch - +(clear(n) >= 0) < 3 ? 1 : 3)
  return {
    kind: 'ppm', what: 'Page', list: all.map((n, i) => ({ w: n.w, h: n.h, name: `Page ${i + 1}` })), solid: all.every((n) => n.kind !== 7),
    note: (i) => (all[i].top === 1 ? 'black and white' : all[i].top > 255 ? '16 bits' : '8 bits'),
    open(i) { const n = all[i], d = numbers(n), o = new Uint8ClampedArray(n.w * n.h * 4), k = 255 / n.top, a = clear(n), c = tones(n); for (let p = 0, q = 0; p < o.length; p += 4, q += n.ch) { for (let s = 0; s < 3; s++) o[p + s] = d[q + (c === 3 ? s : 0)] * k; o[p + 3] = a < 0 ? 255 : d[q + a] * k } return o },
    write(list) {
      const parts: Uint8Array[] = []
      for (const s of list) {
        const n = s.from === undefined ? null : all[s.from]
        if (n && s.same) { parts.push(b.subarray(n.head[0], n.end)); if (n.kind < 4) parts.push(new Uint8Array([10])); continue }
        const c = s.rgba(), k = s.kept(), at = s.spot(), need = needs(s), was = n && numbers(n), a = n ? clear(n) : -1
        if (n?.top === 1 && need.tones && !need.color && edges(s)) need.tones = false
        let kind = n?.kind ?? 6, top = n?.top ?? 255, ch = n?.ch ?? 3, t = n ? tones(n) : 3
        if (kind !== 7) { if (need.color && t === 1) { kind = kind < 4 ? 3 : 6; ch = t = 3 } else if (top === 1 && need.tones) kind = kind < 4 ? 2 : 5; if (top === 1 && kind !== 1 && kind !== 4) top = 255 }
        else if ((need.color && t === 1) || (need.clear && a < 0) || (top === 1 && need.tones)) { t = need.color || t === 3 ? 3 : 1; ch = t + +(need.clear || a >= 0); if (top === 1) top = 255 }
        const d = new Uint16Array(s.w * s.h * ch), up = top / (n?.top ?? 255), same = n && ch === n.ch
        for (let i = 0, p = 0; p < c.length; i++, p += 4) {
          const q = i * ch, o = k?.[i] ? at![i] * n!.ch : -1, nt = n ? tones(n) : 3
          if (same && at && at[i] >= 0) for (let j = t; j < ch; j++) d[q + j] = was![at[i] * ch + j]
          for (let j = 0; j < t; j++) d[q + j] = o >= 0 ? was![o + (nt === 3 ? j : 0)] * up : Math.round((c[p + j] * top) / 255)
          if (kind === 7 && ch > t && (a >= 0 || !same)) d[q + ch - 1] = o >= 0 && a >= 0 ? was![o + a] * up : Math.round((c[p + 3] * top) / 255)
        }
        parts.push(head(n ? b.subarray(...n.head) : null, kind, s.w, s.h, top, ch, n && ch === n.ch ? n.type : `${t === 3 ? 'RGB' : 'GRAYSCALE'}${ch > t ? '_ALPHA' : ''}`))
        if (kind < 4) { let line = '', out = ''; for (const x of d) { const w = String(kind === 1 ? 1 - x : x); if (line.length + w.length > 68) { out += line + '\n'; line = '' } line += (line && kind !== 1 ? ' ' : '') + w } parts.push(bytesOf(out + line + '\n')) }
        else if (kind === 4) { const row = (s.w + 7) >> 3, o = new Uint8Array(row * s.h); for (let y = 0, i = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (!d[i++]) o[y * row + (x >> 3)] |= 128 >> (x & 7); parts.push(o) }
        else { const wide = top > 255, o = new Uint8Array(d.length * (wide ? 2 : 1)); for (let i = 0; i < d.length; i++) if (wide) { o[i * 2] = d[i] >> 8; o[i * 2 + 1] = d[i] & 255 } else o[i] = d[i]; parts.push(o) }
      }
      return glue(parts)
    },
  }
}
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
/** The first lines, with the remarks people left in them. */
function head(old: Uint8Array | null, kind: number, w: number, h: number, top: number, ch: number, type: string): Uint8Array {
  const said = old ? [...old].map((c) => String.fromCharCode(c)).join('').split('\n').flatMap((l) => (l.includes('#') ? [l.slice(l.indexOf('#'))] : [])) : []
  const rest = kind === 7 ? [`WIDTH ${w}`, `HEIGHT ${h}`, `DEPTH ${ch}`, `MAXVAL ${top}`, ...(type ? [`TUPLTYPE ${type}`] : []), 'ENDHDR'] : [`${w} ${h}`, ...(kind === 1 || kind === 4 ? [] : [String(top)])]
  return bytesOf([`P${kind}`, ...said, ...rest].join('\n') + '\n')
}

// ---- Targa

export function openTga(b: Bytes): Scan {
  const v = new DataView(b.buffer, b.byteOffset, b.length), type = b[2] & 7, packed = b[2] > 8, w = v.getUint16(12, true), h = v.getUint16(14, true), deep = b[16], how = b[17], n = deep === 15 ? 2 : deep >> 3
  if (b.length < 18 || !(type >= 1 && type <= 3) || b[2] > 11 || ![1, 2, 3, 4].includes(n)) throw new Error('This file is no Targa picture Vein can read.')
  fits(w, h, 'Targa picture')
  const first = v.getUint16(3, true), many = b[1] ? v.getUint16(5, true) : 0, md = (b[7] + 1) >> 3, mapAt = 18 + b[0], at = mapAt + many * md, right = (how & 16) !== 0, down = (how & 32) !== 0
  // In files that say nothing of it and have only zeros there, the fourth number means nothing.
  let blind = false
  /** The bytes of every pixel, from the top left on. */
  const numbers = () => {
    const d = new Uint8Array(w * h * n), o = new Uint8Array(d.length)
    if (!packed) d.set(b.subarray(at, at + d.length)); else for (let i = at, k = 0; k < d.length && i < b.length;) { const c = b[i++], m = ((c & 127) + 1) * n; if (c & 128) { for (let j = 0; j < m && k < d.length; j++) d[k++] = b[i + (j % n)]; i += n } else { for (let j = 0; j < m && k < d.length; j++) d[k++] = b[i++] } }
    for (let y = 0; y < h; y++) { const to = (down ? y : h - 1 - y) * w; if (!right) o.set(d.subarray(y * w * n, (y + 1) * w * n), to * n); else for (let x = 0; x < w; x++) for (let j = 0; j < n; j++) o[(to + w - 1 - x) * n + j] = d[(y * w + x) * n + j] }
    return o
  }
  const color = (d: Uint8Array, q: number, n: number): [number, number, number, number] => { if (n > 2) return [d[q + 2], d[q + 1], d[q], n === 4 && !blind ? d[q + 3] : 255]; const x = d[q] | (d[q + 1] << 8), f = (s: number) => { const c = (x >> s) & 31; return (c << 3) | (c >> 2) }; return [f(10), f(5), f(0), (how & 15) === 1 && !(x & 32768) ? 0 : 255] }
  const table = (i: number) => color(b, mapAt + i * md, md)
  const look = (d: Uint8Array) => { blind = type === 2 && n === 4; for (let q = 3; blind && q < d.length; q += 4) if (d[q]) blind = false; return d }
  return {
    kind: 'tga', what: 'Page', list: [{ w, h, name: 'Picture' }], note: () => (type === 1 ? 'color table' : type === 3 ? 'grays' : `${deep} bits`), most: 65535,
    open() { const d = look(numbers()), o = new Uint8ClampedArray(w * h * 4); for (let p = 0, q = 0; p < o.length; p += 4, q += n) { if (type === 3) { o[p] = o[p + 1] = o[p + 2] = d[q]; o[p + 3] = n === 2 ? d[q + 1] : 255 } else o.set(type === 1 ? table((n === 2 ? d[q] | (d[q + 1] << 8) : d[q]) - first) : color(d, q, n), p) } return o },
    write([s]) { const d = look(numbers()); return tga(s, { b, type, n, packed, right, down, blind, d, map: b.subarray(mapAt, at), places: () => (type === 1 && n === 1 && !first ? places(s, (a) => d[a], table, many) : null) }) },
  }
}
interface OldTga { b: Bytes; type: number; n: number; packed: boolean; right: boolean; down: boolean; blind: boolean; d: Uint8Array; map: Uint8Array; places(): Uint8Array | null }
export function tga(s: Sheet, old?: OldTga): Bytes {
  if (s.w > 65535 || s.h > 65535) throw new Error('A Targa picture is at most 65,535 pixels wide and high.')
  const c = s.rgba(), k = s.kept(), at = s.spot(), need = needs(s), { w, h } = s, row = (y: number) => (old?.down ? y : h - 1 - y)
  let type = old?.type ?? 2, n = old?.n ?? 3, map: Uint8Array = new Uint8Array(), d: Uint8Array
  const index = old?.places() ?? null
  if (index) { d = index; map = old!.map } else {
    if (type === 1 || (type === 3 && (need.color || (need.clear && n < 2)))) { type = 2; n = 3 }
    if (type === 2 && need.clear && n !== 4) n = 4
    d = new Uint8Array(w * h * n)
    const same = old && old.type === type && old.n === n, blind = old?.blind && !need.clear
    for (let i = 0, p = 0, q = 0; i < w * h; i++, p += 4, q += n) {
      if (same && k?.[i]) { const a = at![i] * n; for (let j = 0; j < n; j++) d[q + j] = old.d[a + j]; if (old.blind && n === 4) d[q + 3] = blind ? 0 : 255; continue }
      if (type === 3) { d[q] = c[p]; if (n === 2) d[q + 1] = c[p + 3] } else if (n === 2) { const x = ((c[p] >> 3) << 10) | ((c[p + 1] >> 3) << 5) | (c[p + 2] >> 3) | (c[p + 3] > 127 ? 32768 : 0); d[q] = x & 255; d[q + 1] = x >> 8 } else { d[q] = c[p + 2]; d[q + 1] = c[p + 1]; d[q + 2] = c[p]; if (n === 4) d[q + 3] = blind ? 0 : c[p + 3] }
    }
  }
  const b = old?.b, top = new Uint8Array(18), v = new DataView(top.buffer), id = b ? b.subarray(18, 18 + b[0]) : new Uint8Array()
  top[0] = id.length; top[2] = type + (old?.packed ? 8 : 0); if (map.length) top.set(b!.subarray(3, 8), 3), top[1] = 1
  if (b) top.set(b.subarray(8, 12), 8)
  v.setUint16(12, w, true); v.setUint16(14, h, true); top[16] = old && old.n === n && old.type === type ? b![16] : n * 8; top[17] = (old ? (old.n === n && old.type === type ? b![17] & 15 : 0) | (old.right ? 16 : 0) | (old.down ? 32 : 0) : 0) || (n === 4 ? 8 : 0) | (old?.right ? 16 : 0) | (old?.down ? 32 : 0)
  if (n === 4 && need.clear) top[17] = (top[17] & 48) | 8
  const rows: Uint8Array[] = []
  for (let y = 0; y < h; y++) {
    let r = d.subarray(row(y) * w * n, (row(y) + 1) * w * n)
    if (old?.right) { const t = new Uint8Array(r.length); for (let x = 0; x < w; x++) for (let j = 0; j < n; j++) t[(w - 1 - x) * n + j] = r[x * n + j]; r = t }
    rows.push(old?.packed ? runs(r, n) : r)
  }
  const data = glue([top, id, map, ...rows]), end = b && b.length > 44 && text(b.subarray(b.length - 18, b.length - 2)) === 'TRUEVISION-XFILE' ? b.length - 26 : 0, ext = end ? new DataView(b!.buffer, b!.byteOffset).getUint32(end, true) : 0
  if (!end) return data
  // Who made it, when and with what. The small picture and the tables that lie elsewhere in the file go.
  const more = ext && ext + 495 <= b!.length ? b!.slice(ext, ext + 495) : new Uint8Array(), foot = b!.slice(end), f = new DataView(foot.buffer)
  if (more.length) { more.fill(0, 482, 494); if (n !== old!.n) more[494] = n === 4 ? 3 : 0 }
  f.setUint32(0, more.length ? data.length : 0, true); f.setUint32(4, 0, true)
  return glue([data, more, foot])
}
/** Runs of equal pixels, never over the end of a row. */
function runs(r: Uint8Array, n: number): Uint8Array {
  const out = new Uint8Array(r.length * 2 + 1), m = r.length / n, eq = (a: number, b: number) => { for (let j = 0; j < n; j++) if (r[a * n + j] !== r[b * n + j]) return false; return true }
  let o = 0
  for (let i = 0; i < m;) {
    let k = 1
    while (i + k < m && k < 128 && eq(i, i + k)) k++
    if (k > 1) { out[o++] = 127 + k; out.set(r.subarray(i * n, (i + 1) * n), o); o += n; i += k; continue }
    while (i + k < m && k < 128 && !(i + k + 1 < m && eq(i + k, i + k + 1))) k++
    out[o++] = k - 1; out.set(r.subarray(i * n, (i + k) * n), o); o += k * n; i += k
  }
  return out.slice(0, o)
}

// ---- Icons and pointers: one picture in several sizes

export function openIcon(b: Bytes, see: (png: Uint8Array) => Promise<{ w: number; h: number; c: Uint8ClampedArray }>, pack: (c: Uint8ClampedArray, w: number, h: number) => Promise<Uint8Array>): Scan {
  const open = async (i: number) => (all[i].png ? (await see(all[i].d)).c : draw(all[i]))
  const v = new DataView(b.buffer, b.byteOffset, b.length), point = v.getUint16(2, true) === 2
  const all = Array.from({ length: v.getUint16(4, true) }, (_, i) => 6 + i * 16).filter((e) => e + 16 <= b.length).flatMap((e) => {
    const long = v.getUint32(e + 8, true), at = v.getUint32(e + 12, true)
    if (at + 24 > b.length) return []
    const d = b.subarray(at, at + long), q = new DataView(d.buffer, d.byteOffset, d.length), png = d[0] === 0x89
    const w = png ? q.getUint32(16) : q.getInt32(4, true), h = png ? q.getUint32(20) : Math.abs(q.getInt32(8, true)) >> 1, bits = png ? 32 : q.getUint16(14, true)
    return w > 0 && h > 0 && w <= 4096 && h <= 4096 ? [{ e, d, q, png, w, h, bits, x: v.getUint16(e + 4, true), y: v.getUint16(e + 6, true) }] : []
  })
  if (!all.length) throw bad('icon')
  const draw = (t: (typeof all)[number]) => {
    const { d, q, w, h, bits } = t, head = q.getUint32(0, true), many = bits < 16 ? q.getUint32(32, true) || 1 << bits : 0, at = head + many * 4, row = Math.ceil((w * bits) / 32) * 4, mask = at + row * h, mrow = Math.ceil(w / 32) * 4, o = new Uint8ClampedArray(w * h * 4)
    if (![1, 4, 8, 16, 24, 32].includes(bits) || at + row * h > d.length) throw bad('icon')
    let some = false
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const r = at + (h - 1 - y) * row, p = (y * w + x) * 4
      if (bits < 16) { const k = head + ((d[r + ((x * bits) >> 3)] >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1)) * 4; o[p] = d[k + 2]; o[p + 1] = d[k + 1]; o[p + 2] = d[k] }
      else if (bits === 16) { const n = q.getUint16(r + x * 2, true); for (let j = 0; j < 3; j++) { const c = (n >> (10 - j * 5)) & 31; o[p + j] = (c << 3) | (c >> 2) } }
      else { const k = r + (x * bits) / 8; o[p] = d[k + 2]; o[p + 1] = d[k + 1]; o[p + 2] = d[k]; if (bits === 32) { o[p + 3] = d[k + 3]; some ||= d[k + 3] > 0 } }
    }
    if (!some) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[(y * w + x) * 4 + 3] = (d[mask + (h - 1 - y) * mrow + (x >> 3)] >> (7 - (x & 7))) & 1 ? 0 : 255
    return o
  }
  return {
    kind: 'ico', what: 'Size', most: 256,
    list: all.map((t) => ({ w: t.w, h: t.h, name: `${t.w} × ${t.h}` + (t.bits < 24 && all.some((u) => u !== t && u.w === t.w && u.h === t.h) ? `, ${1 << t.bits} colors` : '') })),
    open,
    async write(list) { return icons(await Promise.all(list.map(async (s) => { const t = s.from === undefined ? undefined : all[s.from], c = s.same ? null : exact(s, t ? await open(s.from!) : null); return { w: s.w, h: s.h, d: s.same && t ? t.d : s.w > 255 || s.h > 255 || t?.png ? await pack(c!, s.w, s.h) : dib(c!, s.w, s.h), bits: s.same && t ? t.bits : 32, x: Math.min(t?.x ?? 0, s.w - 1), y: Math.min(t?.y ?? 0, s.h - 1) } })), point) },
  }
}
function dib(c: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const mrow = Math.ceil(w / 32) * 4, o = new Uint8Array(40 + w * h * 4 + mrow * h), v = new DataView(o.buffer)
  v.setUint32(0, 40, true); v.setInt32(4, w, true); v.setInt32(8, h * 2, true); v.setUint16(12, 1, true); v.setUint16(14, 32, true); v.setUint32(20, w * h * 4 + mrow * h, true)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = (y * w + x) * 4, k = 40 + ((h - 1 - y) * w + x) * 4; o[k] = c[p + 2]; o[k + 1] = c[p + 1]; o[k + 2] = c[p]; o[k + 3] = c[p + 3]; if (!c[p + 3]) o[40 + w * h * 4 + (h - 1 - y) * mrow + (x >> 3)] |= 128 >> (x & 7) }
  return o
}
export interface IconPart { w: number; h: number; d: Uint8Array; bits: number; x: number; y: number }
export function icons(list: IconPart[], point = false): Bytes {
  if (list.some((s) => s.w > 256 || s.h > 256)) throw new Error('An icon is 256 pixels wide at most. Make the picture smaller first.')
  const o = new Uint8Array(6 + list.length * 16), v = new DataView(o.buffer)
  let at = o.length
  v.setUint16(2, point ? 2 : 1, true); v.setUint16(4, list.length, true)
  list.forEach((s, i) => { const e = 6 + i * 16; o[e] = s.w & 255; o[e + 1] = s.h & 255; if (s.bits < 8) o[e + 2] = 1 << s.bits; v.setUint16(e + 4, point ? s.x : 1, true); v.setUint16(e + 6, point ? s.y : s.bits, true); v.setUint32(e + 8, s.d.length, true); v.setUint32(e + 12, at, true); at += s.d.length })
  return glue([o, ...list.map((s) => s.d)])
}
