/**
 * Pictures that hold light and not only the 256 steps of a screen: Radiance and OpenEXR. They are shown with what is
 * brighter than white bent back softly, so lamps and skies keep their shape. Pixels nobody touched go back with the very
 * numbers they had. A touched one gets the light that shows as its new color, scaled by what the old color had rounded away.
 */
import { DataUtils, FloatType, HalfFloatType } from 'three'
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js'
import { unzlibSync, zlibSync } from 'fflate'
import type { Bytes } from './kit'
import { glue, needs, type Scan } from './scan'

const bad = (what: string) => new Error(`This ${what} is damaged and did not open.`)
const fits = (w: number, h: number, what: string) => { if (!(w > 0 && h > 0)) throw bad(what); if (w * h > 150e6) throw new Error('This picture is larger than Vein can edit. The limit is 150 megapixels.') }
const show = (v: number) => { if (!(v > 0)) return 0; const s = v === Infinity ? 1 : v > 0.8 ? 1 - 0.04 / (v - 0.6) : v; return Math.round(255 * (s <= 0.0031308 ? s * 12.92 : 1.055 * s ** (1 / 2.4) - 0.055)) }
/** The light that shows as each of the 256 steps. */
const LIGHT = Float64Array.from({ length: 256 }, (_, i) => { const c = Math.min(i, 254.5) / 255, s = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; return s > 0.8 ? 0.6 + 0.04 / (1 - s) : s })
/** For every half there is, the step it shows as. */
let halves: Uint8Array | null = null
export const shades = () => (halves ??= Uint8Array.from({ length: 65536 }, (_, i) => (i > 0x7c00 ? 0 : show(DataUtils.fromHalfFloat(i)))))
/** What a pixel holds once it shows as `now` instead of `was`, where it held `old`. The steps an even change of the whole picture would otherwise leave are not there this way. */
export function relit(now: number, was: number, old: number): number {
  if (now === was) return old
  if (!was || !(old > 0) || old === Infinity) return LIGHT[now]
  const r = old / LIGHT[was], near = Math.min(1.1, Math.max(0.9, r)), keep = Math.max(0, 1 - Math.abs(now - was) / 48)
  return LIGHT[now] * near * (r / near) ** keep
}

// ---- Radiance

export function openHdr(b: Bytes): Scan {
  let i = 0
  const line = () => { const f = i; while (i < b.length && b[i] !== 10) i++; return String.fromCharCode(...b.subarray(f, i++)).replace(/\r$/, '') }, head: string[] = []
  for (let l = line(); l.trim(); l = line()) { head.push(l); if (i >= b.length || head.length > 1000) throw bad('picture') }
  if (head.some((l) => /^FORMAT=.*xyze/i.test(l))) throw new Error('This picture has its colors in a form (XYZE) that Vein cannot edit yet.')
  const size = line().match(/^([+-][XY]) +(\d+) +([+-][XY]) +(\d+)/)
  if (!size || size[1][1] === size[3][1]) throw bad('picture')
  // Rows come first in nearly all of them. The other ways are turned or mirrored.
  const across = +size[4], down = +size[2], tall = size[1][1] === 'X', w = tall ? down : across, h = tall ? across : down, start = i
  fits(w, h, 'picture')
  let all: Uint8Array | null = null
  const read = () => {
    if (all) return all
    const o = new Uint8Array(w * h * 4), row = new Uint8Array(across * 4)
    i = start
    for (let y = 0; y < down; y++) {
      if (i + 4 > b.length) throw bad('picture')
      if (across > 7 && across < 32768 && b[i] === 2 && b[i + 1] === 2 && b[i + 2] < 128) {
        i += 4
        for (let c = 0; c < 4; c++) for (let x = 0; x < across; ) {
          const n = b[i++]
          if (n === undefined) throw bad('picture')
          if (n > 128) { const v = b[i++]; for (let k = n & 127; k-- && x < across; x++) row[x * 4 + c] = v } else for (let k = n; k-- && x < across; x++) row[x * 4 + c] = b[i++]
          if (!n) throw bad('picture')
        }
      } else for (let x = 0, shift = 0; x < across; ) {
        const p = i; i += 4
        if (p + 4 > b.length) throw bad('picture')
        if (b[p] === 1 && b[p + 1] === 1 && b[p + 2] === 1 && x) { for (let k = b[p + 3] << shift; k-- > 0 && x < across; x++) row.copyWithin(x * 4, x * 4 - 4, x * 4); shift += 8 }
        else { row.set(b.subarray(p, p + 4), x * 4); x++; shift = 0 }
      }
      if (!tall && size[1] === '-Y' && size[3] === '+X') { o.set(row, y * w * 4); continue }
      for (let x = 0; x < across; x++) { const u = tall ? y : x, v = tall ? x : y, X = (tall ? size[1] : size[3])[0] === '+' ? u : w - 1 - u, Y = (tall ? size[3] : size[1])[0] === '-' ? v : h - 1 - v; o.set(row.subarray(x * 4, x * 4 + 4), (Y * w + X) * 4) }
    }
    return (all = o)
  }
  const lights = (q: Uint8Array, p: number, c: number) => (q[p + 3] ? (q[p + c] + 0.5) * 2 ** (q[p + 3] - 136) : 0)
  const open = () => {
    const q = read(), o = new Uint8ClampedArray(w * h * 4), t = new Uint8Array(65536)
    for (let e = 1; e < 256; e++) for (let m = 0; m < 256; m++) t[e * 256 + m] = m ? show((m + 0.5) * 2 ** (e - 136)) : 0
    for (let p = 0; p < o.length; p += 4) { const e = q[p + 3] * 256; o[p] = t[e + q[p]]; o[p + 1] = t[e + q[p + 1]]; o[p + 2] = t[e + q[p + 2]]; o[p + 3] = 255 }
    return o
  }
  return {
    kind: 'hdr', what: 'Page', list: [{ w, h, name: '' }], solid: true, open,
    write([s]) {
      const q = read(), old = open(), c = s.rgba(), k = s.kept(), at = s.spot(), o = new Uint8Array(s.w * s.h * 4)
      for (let n = 0, p = 0; p < o.length; n++, p += 4) {
        const f = at ? at[n] * 4 : -1
        if (k?.[n]) { o[p] = q[f]; o[p + 1] = q[f + 1]; o[p + 2] = q[f + 2]; o[p + 3] = q[f + 3]; continue }
        const v = [0, 1, 2].map((x) => (f >= 0 ? relit(c[p + x], old[f + x], lights(q, f, x)) : LIGHT[c[p + x]])), top = Math.max(...v)
        if (top < 1e-32) continue
        const e = Math.floor(Math.log2(top)) + 1, m = 256 / 2 ** e
        for (let x = 0; x < 3; x++) o[p + x] = Math.min(255, Math.floor(v[x] * m))
        o[p + 3] = e + 128
      }
      return glue([new TextEncoder().encode([...head, '', `-Y ${s.h} +X ${s.w}`, ''].join('\n')), ...rows(o, s.w, s.h)])
    },
  }
}
function rows(q: Uint8Array, w: number, h: number): Uint8Array[] {
  if (w < 8 || w > 32767) return [q]
  const out: Uint8Array[] = []
  for (let y = 0; y < h; y++) {
    const r = new Uint8Array(4 + w * 4 + Math.ceil(w / 32)), at = y * w * 4
    let n = 4
    r[0] = r[1] = 2; r[2] = w >> 8; r[3] = w & 255
    for (let c = 0; c < 4; c++) {
      const v = (x: number) => q[at + x * 4 + c]
      for (let x = 0; x < w; ) {
        let run = 1
        while (x + run < w && run < 127 && v(x + run) === v(x)) run++
        if (run > 2) { r[n++] = 128 + run; r[n++] = v(x); x += run; continue }
        const f = n++; let m = 0
        while (x < w && m < 128 && !(x + 2 < w && v(x) === v(x + 1) && v(x) === v(x + 2))) { r[n++] = v(x++); m++ }
        r[f] = m
      }
    }
    out.push(r.slice(0, n))
  }
  return out
}

// ---- OpenEXR

interface Chan { name: string; type: number; linear: number; sx: number; sy: number }
interface Attr { name: string; type: string; data: Uint8Array }
const SIZE = [4, 2, 4], PACKS = ['none', 'rle', 'zips', 'zip', 'piz', 'pxr24', 'b44', 'b44a', 'dwaa', 'dwab'], TALL = [1, 1, 1, 16]
type Plane = Uint16Array | Float32Array | Uint32Array
export function openExr(b: Bytes): Scan {
  const v = new DataView(b.buffer, b.byteOffset, b.length), flags = b[5], parts: Attr[][] = []
  let i = 8
  const word = () => { const f = i; while (b[i]) i++; if (i >= b.length) throw bad('picture'); return String.fromCharCode(...b.subarray(f, i++)) }
  do {
    const list: Attr[] = []
    while (b[i]) { const name = word(), type = word(), n = v.getUint32(i, true); i += 4; if (i + n > b.length) throw bad('picture'); list.push({ name, type, data: b.subarray(i, i + n) }); i += n }
    i++; parts.push(list)
  } while (flags & 16 && b[i])
  const head = parts[0], of = (n: string) => head.find((a) => a.name === n)?.data, box = (d: Uint8Array) => { const q = new DataView(d.buffer, d.byteOffset, 16); return [0, 4, 8, 12].map((x) => q.getInt32(x, true)) }
  const win = of('dataWindow'), list = of('channels'), pack = of('compression')?.[0] ?? 0
  if (!win || win.length < 16 || !list) throw bad('picture')
  const [x0, y0, x1, y1] = box(win), w = x1 - x0 + 1, h = y1 - y0 + 1
  fits(w, h, 'picture')
  const chans: Chan[] = []
  for (let p = 0, q = new DataView(list.buffer, list.byteOffset, list.length); list[p]; ) { let n = ''; while (list[p]) n += String.fromCharCode(list[p++]); p++; chans.push({ name: n, type: q.getInt32(p, true), linear: list[p + 4], sx: q.getInt32(p + 8, true), sy: q.getInt32(p + 12, true) }); p += 16 }
  const plain = !(flags & (2 | 8 | 16)) && chans.every((c) => c.sx === 1 && c.sy === 1 && SIZE[c.type]), packed = PACKS[pack] ?? ''
  // What makes the picture: the plain colors, or the ones of the first layer that has all three.
  const has = (n: string) => chans.find((c) => c.name === n), lead = has('R') || has('Y') ? '' : chans.find((c) => /(^|\.)R$/.test(c.name))?.name.slice(0, -1) ?? (chans.length === 1 && !has('A') ? chans[0].name : '')
  const one = chans.length === 1 && !has('R') ? chans[0].name : has('Y') && !has('R') ? 'Y' : ''
  const LOOK = one ? [one, one, one, has('A') ? 'A' : ''] : ['R', 'G', 'B', 'A'].map((c) => lead + c)
  const own = plain && (/^(none|rle|zips?)$/.test(packed) || (/^(piz|pxr24|b44a?)$/.test(packed) && chans.every((c) => c.type)))
  if (one && !own && one !== 'Y') throw new Error('Vein cannot read this kind of OpenEXR picture.')
  let planes: Map<string, Plane> | null = null
  const read = () => (planes ??= !own ? whole(b, w, h, chans.some((c) => c.type === 2 && LOOK.includes(c.name)) ? 2 : 1) : /^(none|rle|zips?)$/.test(packed) ? lines(b, i, chans, w, h, y0, packed) : passes(b, head, i, chans, w, h))
  const half = (p: Plane): Uint16Array => { if (p instanceof Uint16Array) return p; const o = new Uint16Array(p.length); for (let n = 0; n < o.length; n++) o[n] = DataUtils.toHalfFloat(Math.min(65504, Math.max(-65504, p[n]))); return o }
  const num = (p: Plane, n: number) => (p instanceof Uint16Array ? DataUtils.fromHalfFloat(p[n]) : p[n])
  const open = () => {
    const all = read(), t = shades(), o = new Uint8ClampedArray(w * h * 4), a = all.get(LOOK[3]), q = LOOK.slice(0, 3).map((n) => all.get(n))
    if (!q[0]) throw new Error('Vein cannot read this kind of OpenEXR picture.')
    for (let c = 0; c < 3; c++) { const s = q[c] && half(q[c]!); if (s) for (let n = 0, p = c; n < s.length; n++, p += 4) o[p] = t[s[n]] }
    if (!a) { for (let p = 3; p < o.length; p += 4) o[p] = 255; return o }
    // The colors are already thinned by how much can be seen through them.
    for (let n = 0, p = 0; p < o.length; n++, p += 4) { const k = num(a, n); o[p + 3] = Math.round(255 * Math.min(1, Math.max(0, k))); if (k > 0 && k < 1) for (let c = 0; c < 3; c++) if (q[c]) o[p + c] = show(num(q[c]!, n) / k) }
    return o
  }
  const rest = parts.length > 1 || flags & 8
  return {
    kind: 'exr', what: 'Page', list: [{ w, h, name: '' }], open,
    loses: rest ? 'This OpenEXR file holds more than this picture. Saving a change keeps only the picture as you see it here.' : !own && chans.some((c) => !LOOK.includes(c.name) && !/^(BY|RY|Y)$/.test(c.name)) ? 'This OpenEXR file also holds other layers that Vein cannot unpack. Saving a change keeps only the picture as you see it here.' : undefined,
    note: () => (own && chans.length > (one ? 1 : 3) + (has(LOOK[3]) ? 1 : 0) ? `${chans.length} channels` : ''),
    write([s]) {
      const all = read(), old = open(), c = s.rgba(), k = s.kept(), at = s.spot(), n = s.w * s.h, need = needs(s), now = new Map<string, Plane>(), info: Chan[] = own ? chans.map((x) => ({ ...x })) : [...all.entries()].map(([name, p]) => ({ name, type: p instanceof Uint16Array ? 1 : 2, linear: 0, sx: 1, sy: 1 }))
      const fresh = (name: string, like: Chan) => { info.push({ ...like, name }); const p: Plane = like.type === 1 ? new Uint16Array(n) : new Float32Array(n); now.set(name, p); return p }
      for (const x of info) { const p = all.get(x.name)!, q = new (p.constructor as Uint16ArrayConstructor)(n) as Plane; if (at) for (let m = 0; m < n; m++) if (at[m] >= 0) q[m] = p[at[m]]; now.set(x.name, q) }
      let names = LOOK
      const first = info.find((x) => x.name === LOOK[0])!
      if (one && need.color) { const y = now.get(one)!; info.splice(info.indexOf(first), 1); now.delete(one); names = ['R', 'G', 'B', LOOK[3]]; for (const x of 'RGB') fresh(x, first).set(y) }
      if ((need.clear || (at && at.includes(-1) && !s.same && c.some((x, p) => p % 4 === 3 && x < 255))) && !now.has(names[3] || 'A')) { const t = fresh((names = [...names.slice(0, 3), names[3] || 'A'])[3], first); t.fill(first.type === 1 ? 0x3c00 : 1) }
      const q = names.slice(0, names[1] === names[0] ? 1 : 3).map((x) => now.get(x)!), a = now.get(names[3]), set = (p: Plane, m: number, x: number) => { p[m] = p instanceof Uint16Array ? DataUtils.toHalfFloat(Math.min(65504, x)) : x }
      const src = LOOK.slice(0, 3).map((x) => all.get(x)!), oa = all.get(LOOK[3])
      for (let m = 0, p = 0; m < n; m++, p += 4) {
        if (k?.[m]) continue
        const f = at ? at[m] : -1, t = c[p + 3] === 255 ? 1 : c[p + 3] / 255, was = f < 0 ? 1 : oa ? num(oa, f) : 1, still = f >= 0 && old[f * 4 + 3] === c[p + 3]
        const thin = still ? Math.min(1, Math.max(0, was)) : t
        for (let x = 0; x < q.length; x++) set(q[x], m, thin * (f >= 0 && was > 0 && src[x] ? relit(c[p + x], old[f * 4 + x], num(src[x], f) / Math.min(1, was)) : LIGHT[c[p + x]]))
        if (a && !still) set(a, m, t)
      }
      return writeExr(head, info.sort((x, y) => (x.name < y.name ? -1 : 1)), now, s.w, s.h, s.w === w && s.h === h ? [x0, y0, x1, y1] : null)
    },
  }
}
/** Bytes that were first sorted into two halves and then written as the steps from one to the next. */
function unsort(r: Uint8Array): Uint8Array {
  for (let i = 1; i < r.length; i++) r[i] = (r[i - 1] + r[i] - 128) & 255
  const o = new Uint8Array(r.length), m = (r.length + 1) >> 1
  for (let i = 0, a = 0, b = m; i < o.length; ) { o[i++] = r[a++]; if (i < o.length) o[i++] = r[b++] }
  return o
}
function lines(b: Bytes, i: number, chans: Chan[], w: number, h: number, y0: number, pack: string): Map<string, Plane> {
  const v = new DataView(b.buffer, b.byteOffset, b.length), tall = TALL[PACKS.indexOf(pack)], row = chans.reduce((n, c) => n + SIZE[c.type] * w, 0), out = new Map<string, Plane>()
  for (const c of chans) out.set(c.name, c.type === 1 ? new Uint16Array(w * h) : c.type === 2 ? new Float32Array(w * h) : new Uint32Array(w * h))
  for (let k = 0, n = Math.ceil(h / tall); k < n; k++) {
    const at = Number(v.getBigUint64(i + k * 8, true)), y = v.getInt32(at, true) - y0, size = v.getUint32(at + 4, true), many = Math.min(tall, h - y)
    if (y < 0 || y >= h || at + 8 + size > b.length) throw bad('picture')
    let d: Uint8Array = b.slice(at + 8, at + 8 + size)
    if (size < many * row && pack !== 'none') {
      if (pack === 'rle') { const o = new Uint8Array(many * row); let p = 0, q = 0; while (p < size && q < o.length) { const c = (d[p++] << 24) >> 24; if (c < 0) { o.set(d.subarray(p, p - c).subarray(0, o.length - q), q); q -= c; p -= c } else { o.fill(d[p++], q, q + c + 1); q += c + 1 } } d = unsort(o) } else d = unsort(unzlibSync(d))
    }
    if (d.length < many * row) throw bad('picture')
    for (let l = 0, p = 0; l < many; l++) for (const c of chans) {
      const t = out.get(c.name)!, n = SIZE[c.type] * w
      new Uint8Array(t.buffer, (y + l) * n, n).set(d.subarray(p, p + n)); p += n
    }
  }
  return out
}
/** The loader of three knows the other ways to pack, but hands out only R, G, B and A. So each channel gets to be one of these for once. */
function passes(b: Bytes, head: Attr[], i: number, chans: Chan[], w: number, h: number): Map<string, Plane> {
  const out = new Map<string, Plane>(), body = b.subarray(i)
  const ask = (type: number, name: (c: Chan) => string) => load(glue([b.subarray(0, 8), header(head.map((a) => (a.name === 'channels' ? { ...a, data: chlist(chans.map((c, n) => ({ ...c, name: name(c) || 'x' + n }))) } : a))), body]), type, w, h)
  for (const type of [1, 2]) {
    const list = chans.filter((c) => c.type === type)
    for (let k = 0; k < list.length; k += 4) {
      // It takes red, green and blue together, or a single gray.
      const four = list.slice(k, k + 4)
      if (four.length < 3) for (const c of four) out.set(c.name, ask(type, (x) => (x === c ? 'Y' : ''))(0))
      else { const l = ask(type, (c) => 'RGBA'[four.indexOf(c)] ?? ''); four.forEach((c, n) => out.set(c.name, l(n))) }
    }
  }
  return out
}
function load(file: Bytes, type: number, w: number, h: number): (n: number) => Plane {
  const l = new EXRLoader(); l.setDataType(type === 1 ? HalfFloatType : FloatType)
  const t = l.parse(file.buffer) as unknown as { data: Uint16Array | Float32Array; width: number; height: number }, n = t.data.length / (w * h)
  if (t.width !== w || t.height !== h) throw bad('picture')
  return (c) => { const o = type === 1 ? new Uint16Array(w * h) : new Float32Array(w * h); for (let y = 0, k = 0; y < h; y++) for (let x = 0, p = (h - 1 - y) * w * n + c; x < w; x++, k++, p += n) o[k] = t.data[p]; return o }
}
/** Tiles, several parts, depth, colors of half the size: the picture as the loader makes it. */
function whole(b: Bytes, w: number, h: number, type: number): Map<string, Plane> { const l = load(b.slice(), type, w, h), out = new Map<string, Plane>(['R', 'G', 'B', 'A'].map((n, i) => [n, l(i)])); if ((out.get('A') as Uint16Array).every((x) => x === (type === 1 ? 0x3c00 : 1))) out.delete('A'); return out }
const zero = (s: string) => new TextEncoder().encode(s + '\0'), num32 = (...n: number[]) => new Uint8Array(new Int32Array(n).buffer)
const chlist = (l: Chan[]) => glue([...l.flatMap((c) => [zero(c.name), num32(c.type), new Uint8Array([c.linear, 0, 0, 0]), num32(c.sx, c.sy)]), new Uint8Array(1)])
const header = (l: Attr[]) => glue([...l.flatMap((a) => [zero(a.name), zero(a.type), num32(a.data.length), a.data]), new Uint8Array(1)])
function writeExr(head: Attr[], chans: Chan[], planes: Map<string, Plane>, w: number, h: number, win: number[] | null): Bytes {
  const put: Record<string, Uint8Array> = { channels: chlist(chans), compression: new Uint8Array([3]), lineOrder: new Uint8Array(1), ...(win ? {} : { dataWindow: num32(0, 0, w - 1, h - 1), displayWindow: num32(0, 0, w - 1, h - 1) }) }
  // The small preview inside would show the picture as it was.
  const keep = head.filter((a) => !/^(tiles|type|chunkCount|version|maxSamplesPerPixel|preview)$/.test(a.name)).map((a) => (put[a.name] ? { ...a, data: put[a.name] } : a))
  const long = keep.some((a) => a.name.length > 31) || chans.some((c) => c.name.length > 31), top = glue([new Uint8Array([0x76, 0x2f, 0x31, 1, 2, long ? 4 : 0, 0, 0]), header(keep)])
  const row = chans.reduce((n, c) => n + SIZE[c.type] * w, 0), many = Math.ceil(h / 16), table = new Uint8Array(many * 8), tv = new DataView(table.buffer), out: Uint8Array[] = [top, table], y0 = win?.[1] ?? 0
  let at = top.length + table.length
  for (let k = 0; k < many; k++) {
    const n = Math.min(16, h - k * 16), d = new Uint8Array(n * row), s = new Uint8Array(d.length), m = (d.length + 1) >> 1
    for (let l = 0, p = 0; l < n; l++) for (const c of chans) { const z = SIZE[c.type] * w; d.set(new Uint8Array(planes.get(c.name)!.buffer, (k * 16 + l) * z, z), p); p += z }
    for (let i = 0; i < d.length; i++) s[i & 1 ? m + (i >> 1) : i >> 1] = d[i]
    for (let i = s.length - 1; i > 0; i--) s[i] = (s[i] - s[i - 1] + 128) & 255
    const z = zlibSync(s, { level: 4 }), body = z.length < d.length ? z : d
    tv.setBigUint64(k * 8, BigInt(at), true); out.push(num32(y0 + k * 16, body.length), body); at += 8 + body.length
  }
  return glue(out)
}
