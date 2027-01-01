/** GIFs, still and moving. Frames nobody changed keep the very bytes they had. */
import type { Bytes } from './kit'
import { changes, filmOf, type Shot } from './film'
import { exact, glue, type Scan, type Sheet } from './scan'

interface Piece { shot: Shot; bytes: Uint8Array }
export function openGif(b: Bytes): Scan | null {
  if (b.length < 14) return null
  const W = b[6] | (b[7] << 8), H = b[8] | (b[9] << 8), wide = b[10] & 128 ? 3 * (2 << (b[10] & 7)) : 0, all = b.subarray(13, 13 + wide), pieces: Piece[] = [], notes: Uint8Array[] = []
  let i = 13 + wide, loops: number | undefined, wait = 0, leave: Shot['leave'] = 'stay', clear = -1, from = i, said = false
  const skip = () => { while (i < b.length && b[i]) i += b[i] + 1; i++ }
  while (i < b.length && b[i] !== 0x3b) {
    const start = i
    if (b[i] === 0x21) {
      const kind = b[i + 1]; i += 2
      if (kind === 0xf9) { const f = b[i + 1], d = (f >> 2) & 7; wait = (b[i + 2] | (b[i + 3] << 8)) * 10; leave = d === 2 ? 'clear' : d === 3 ? 'back' : 'stay'; clear = f & 1 ? b[i + 4] : -1; from = start; said = true }
      const loop = kind === 0xff && String.fromCharCode(...b.subarray(i + 1, i + 12)) === 'NETSCAPE2.0'
      if (loop && b[i + 12] === 3) loops = b[i + 14] | (b[i + 15] << 8); if (loop && loops) loops++
      skip()
      if (kind === 0xfe || (kind === 0xff && !loop)) notes.push(b.subarray(start, i))
      continue
    }
    if (b[i] !== 0x2c) break
    if (!said) from = start
    const x = b[i + 1] | (b[i + 2] << 8), y = b[i + 3] | (b[i + 4] << 8), w = b[i + 5] | (b[i + 6] << 8), h = b[i + 7] | (b[i + 8] << 8), f = b[i + 9], own = f & 128 ? 3 * (2 << (f & 7)) : 0
    i += 10
    const map = own ? b.subarray(i, i + own) : all, hole = clear, at = i + own
    i = at + 1; skip()
    pieces.push({ shot: { x, y, w, h, wait, leave, over: true, open: () => unpacked(b, at, w, h, map, hole, (f & 64) !== 0) }, bytes: glue([...(said ? [b.subarray(from, from + 8)] : []), b.subarray(start, i)]) })
    wait = 0; leave = 'stay'; clear = -1; said = false
  }
  if (!pieces.length) return null
  // Some say a size of nothing and mean that of their first frame.
  const w = W || pieces[0].shot.w, h = H || pieces[0].shot.h, film = filmOf(w, h, pieces.map((p) => p.shot))
  return { ...film, kind: 'gif', loops: loops ?? (pieces.length > 1 ? 1 : 0), write: (list, n) => gif(list, n ?? loops, { top: b.subarray(0, 13 + wide), notes, pieces, open: film.open }) }
}
function unpacked(b: Uint8Array, at: number, w: number, h: number, map: Uint8Array, clear: number, woven: boolean): Uint8ClampedArray {
  if (w * h > 150e6) throw new Error('This picture is larger than Vein can edit. The limit is 150 megapixels.')
  const o = new Uint8ClampedArray(w * h * 4), least = b[at], n = b[at] > 0 && b[at] < 12 ? w * h : 0, px = new Uint8Array(n), pre = new Int16Array(4097), last = new Uint8Array(4097), stack = new Uint8Array(4097), stop = 1 << least
  let i = at + 1, left = b[i++], acc = 0, have = 0, wide = least + 1, next = stop + 2, old = -1, first = 0, k = 0
  for (let c = 0; c < stop && c < 256; c++) last[c] = c
  while (k < n) {
    while (have < wide) { if (!left) { left = b[i++]; if (!left || i >= b.length) break } acc |= b[i++] << have; have += 8; left-- }
    if (have < wide) break
    let c = acc & ((1 << wide) - 1); acc >>>= wide; have -= wide
    if (c === stop + 1) break
    if (c === stop) { wide = least + 1; next = stop + 2; old = -1; continue }
    const now = c
    let s = 0
    // A code for what is not known yet can only be the very next one. Others would lead in circles.
    if (c > next || (c >= next && old < 0)) break
    if (c === next) { stack[s++] = first; c = old }
    while (c > stop) { stack[s++] = last[c]; c = pre[c] }
    first = last[c]; stack[s++] = first
    if (old >= 0 && next < 4096) { pre[next] = old; last[next] = first; next++; if (next === 1 << wide && wide < 12) wide++ }
    old = now
    while (s && k < n) px[k++] = stack[--s]
  }
  const rows = woven ? [[0, 8], [4, 8], [2, 4], [1, 2]].flatMap(([a, d]) => { const r: number[] = []; for (let y = a; y < h; y += d) r.push(y); return r }) : null
  for (let y = 0, q = 0; y < h; y++) for (let x = 0, p = (rows ? rows[y] : y) * w * 4; x < w; x++, p += 4, q++) { if (q >= k) return o; const c = px[q]; if (c === clear) continue; o[p] = map[c * 3]; o[p + 1] = map[c * 3 + 1]; o[p + 2] = map[c * 3 + 2]; o[p + 3] = 255 }
  return o
}

interface Old { top: Uint8Array; notes: Uint8Array[]; pieces: Piece[]; open: Scan['open'] }
/** A GIF knows only solid and nothing. */
const firm = (c: Uint8ClampedArray) => { const o = c.slice(); for (let p = 0; p < o.length; p += 4) if (o[p + 3] < 128) o[p] = o[p + 1] = o[p + 2] = o[p + 3] = 0; else o[p + 3] = 255; return o }
export async function gif(list: Sheet[], loops?: number, old?: Old): Promise<Bytes> {
  const { w, h } = list[0], body: Uint8Array[] = [], sized = old && (old.top[6] | (old.top[7] << 8)) === w && (old.top[8] | (old.top[9] << 8)) === h
  if (w > 65535 || h > 65535) throw new Error('A GIF is at most 65,535 pixels wide and high.')
  const seen = async (s: Sheet) => firm(exact(s, s.from === undefined || !old ? null : await old.open(s.from)))
  let was: Uint8ClampedArray | null = null, mine = -2, tidy = true
  for (let i = 0; i < list.length; i++) {
    const s = list[i], wait = s.wait ?? 100
    // The bytes of the file will do when what they are laid on is what they were laid on before.
    const next = list[i + 1], fits = sized && s.same && s.from !== undefined && (s.from === 0 ? i === 0 : mine === s.from - 1 && tidy)
    // And where the next one is not the one that came after it, that must not need a clean table.
    if (fits && (!next || (next.same && next.from === s.from! + 1) || old.pieces[s.from!].shot.leave !== 'stay' || !empties(await seen(s), await seen(next)))) {
      const p = old.pieces[s.from!], b = p.bytes.slice()
      if (wait !== p.shot.wait) { if (b[0] === 0x21) { b[4] = (wait / 10) & 255; b[5] = (wait / 10) >> 8; body.push(b) } else body.push(new Uint8Array([0x21, 0xf9, 4, 0, (wait / 10) & 255, (wait / 10) >> 8, 0, 0]), b) } else body.push(b)
      mine = s.from!; was = null; tidy = true; continue
    }
    const c = await seen(s)
    if (!was && i > 0) { const q = list[i - 1], shot = old!.pieces[q.from!].shot; was = await seen(q); if (shot.leave !== 'stay') { const u = was.slice(); if (shot.leave === 'clear') for (let y = shot.y; y < Math.min(h, shot.y + shot.h); y++) u.fill(0, (y * w + shot.x) * 4, (y * w + Math.min(w, shot.x + shot.w)) * 4); else u.set(firm(await under(old!, q.from!))); was = u } }
    // Where the next frame has nothing and this one had something, this one has to go first.
    const then = next ? await seen(next) : null
    const gone = !!then && empties(c, then)
    const r = gone || !was ? { x: 0, y: 0, w, h } : changes(was, c, w, h)
    body.push(frame(c, was, w, r, Math.round(wait / 10), gone))
    mine = s.same && s.from !== undefined ? s.from : -2
    tidy = mine >= 0 && !gone && old!.pieces[mine].shot.leave === 'stay'
    was = gone ? new Uint8ClampedArray(c.length) : c
  }
  const top = old ? old.top.slice() : new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0x70, 0, 0])
  top[4] = 0x39; top[6] = w & 255; top[7] = w >> 8; top[8] = h & 255; top[9] = h >> 8
  const turns = loops ? loops - 1 : 0, turn = list.length > 1 && loops !== 1 ? [new Uint8Array([0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((x) => x.charCodeAt(0)), 3, 1, turns & 255, turns >> 8, 0])] : []
  return glue([top, ...turn, ...(old?.notes ?? []), ...body, new Uint8Array([0x3b])])
}
const empties = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { for (let p = 3; p < a.length; p += 4) if (a[p] && !b[p]) return true; return false }
/** What lay there before frame `i` came. */
async function under(old: Old, i: number): Promise<Uint8ClampedArray> { let k = i - 1; while (k >= 0 && old.pieces[k].shot.leave === 'back') k--; const c = k < 0 ? new Uint8ClampedArray((await old.open(0)).length) : (await old.open(k) as Uint8ClampedArray); if (k >= 0 && old.pieces[k].shot.leave === 'clear') { const s = old.pieces[k].shot, W = old.top[6] | (old.top[7] << 8); for (let y = s.y; y < s.y + s.h; y++) c.fill(0, (y * W + s.x) * 4, (y * W + s.x + s.w) * 4) } return c }
function frame(c: Uint8ClampedArray, was: Uint8ClampedArray | null, W: number, r: { x: number; y: number; w: number; h: number }, wait: number, gone: boolean): Uint8Array {
  const n = r.w * r.h, a = new Uint32Array(c.buffer, c.byteOffset), b = was && new Uint32Array(was.buffer, was.byteOffset), px = new Uint32Array(n)
  // What stays is left out: fewer colors to fit in, and fewer bytes.
  let hole = false
  for (let y = 0, i = 0; y < r.h; y++) for (let x = 0, q = (r.y + y) * W + r.x; x < r.w; x++, i++, q++) { const v = b && b[q] === a[q] ? 0 : a[q]; px[i] = v; if (!v) hole = true }
  const { pal, of } = colorsOf(px, hole ? 255 : 256), deep = Math.max(1, Math.ceil(Math.log2(pal.length / 3 + +hole))), size = 1 << deep, none = pal.length / 3, map = new Uint8Array(size * 3)
  map.set(pal)
  const at = new Uint8Array(n); for (let i = 0; i < n; i++) at[i] = px[i] ? of(px[i]) : none
  const head = new Uint8Array([0x21, 0xf9, 4, (gone ? 8 : 4) | +hole, wait & 255, wait >> 8, hole ? none : 0, 0, 0x2c, r.x & 255, r.x >> 8, r.y & 255, r.y >> 8, r.w & 255, r.w >> 8, r.h & 255, r.h >> 8, 0x80 | (deep - 1)])
  return glue([head, map, packed(at, Math.max(2, deep))])
}
/** A little too many colors: those that matter least become their nearest, so what was there hardly changes. */
function merged(px: Uint32Array, most: number): { pal: Uint8Array; of(v: number): number } {
  const count = new Map<number, number>()
  for (const v of px) if (v) count.set(v, (count.get(v) ?? 0) + 1)
  const all = [...count].map(([v, n]) => ({ v, n, r: v & 255, g: (v >> 8) & 255, b: (v >> 16) & 255, to: -1, cost: 0, gone: false })), n = all.length
  const near = (i: number) => { const a = all[i]; let d = Infinity; for (let j = 0; j < n; j++) { const b = all[j]; if (j === i || b.gone) continue; const q = (a.r - b.r) ** 2 * 2 + (a.g - b.g) ** 2 * 4 + (a.b - b.b) ** 2; if (q < d) { d = q; a.to = j } } a.cost = d * a.n }
  for (let i = 0; i < n; i++) near(i)
  for (let left = n; left > most; left--) { let k = -1; for (let i = 0; i < n; i++) if (!all[i].gone && (k < 0 || all[i].cost < all[k].cost)) k = i; all[k].gone = true; all[all[k].to].n += all[k].n; all[all[k].to].cost = (all[all[k].to].cost / (all[all[k].to].n - all[k].n)) * all[all[k].to].n; for (let i = 0; i < n; i++) if (!all[i].gone && all[i].to === k) near(i) }
  const stay = all.filter((c) => !c.gone), pal = new Uint8Array(stay.length * 3), at = new Map<number, number>()
  stay.forEach((c, i) => { pal[i * 3] = c.r; pal[i * 3 + 1] = c.g; pal[i * 3 + 2] = c.b; at.set(all.indexOf(c), i) })
  const of = new Map(all.map((c, i) => { while (all[i].gone) i = all[i].to; return [c.v, at.get(i)!] }))
  return { pal, of: (v) => of.get(v)! }
}
/** Up to `most` colors: the very ones when there are so few, else picked by splitting the box of colors where it is widest. */
function colorsOf(px: Uint32Array, most: number): { pal: Uint8Array; of(v: number): number } {
  const few = new Map<number, number>()
  for (const v of px) if (v && !few.has(v)) { few.set(v, few.size); if (few.size > 1200) break }
  if (few.size > most && few.size <= 1200) return merged(px, most)
  if (few.size <= most) { const pal = new Uint8Array(few.size * 3); for (const [v, i] of few) { pal[i * 3] = v & 255; pal[i * 3 + 1] = (v >> 8) & 255; pal[i * 3 + 2] = (v >> 16) & 255 } return { pal, of: (v) => few.get(v)! } }
  const key = (v: number) => (((v & 255) >> 2) << 12) | (((v >> 10) & 63) << 6) | ((v >> 18) & 63), ch = (k: number, a: number) => (k >> (12 - a * 6)) & 63, count = new Uint32Array(1 << 18), sum = new Float64Array(most * 4), where = new Uint8Array(1 << 18)
  for (const v of px) if (v) count[key(v)]++
  const keys: number[] = []; count.forEach((n, k) => { if (n) keys.push(k) })
  const boxes = [keys]
  while (boxes.length < most) {
    let best = -1, axis = 0, wide = 0
    boxes.forEach((b, i) => { if (b.length > 1) for (let a = 0; a < 3; a++) { let lo = 63, hi = 0; for (const k of b) { const x = ch(k, a); if (x < lo) lo = x; if (x > hi) hi = x } if (hi - lo > wide) { wide = hi - lo; best = i; axis = a } } })
    if (best < 0) break
    const b = boxes[best].sort((x, y) => ch(x, axis) - ch(y, axis)), all = b.reduce((n, k) => n + count[k], 0)
    let n = 0, cut = 1
    for (let i = 0; i < b.length - 1; i++) { n += count[b[i]]; cut = i + 1; if (n * 2 >= all) break }
    boxes.splice(best, 1, b.slice(0, cut), b.slice(cut))
  }
  boxes.forEach((b, i) => b.forEach((k) => (where[k] = i)))
  for (const v of px) if (v) { const i = where[key(v)] * 4; sum[i] += v & 255; sum[i + 1] += (v >> 8) & 255; sum[i + 2] += (v >> 16) & 255; sum[i + 3]++ }
  const pal = new Uint8Array(boxes.length * 3); boxes.forEach((_, i) => { for (let a = 0; a < 3; a++) pal[i * 3 + a] = Math.round(sum[i * 4 + a] / (sum[i * 4 + 3] || 1)) })
  return { pal, of: (v) => where[key(v)] }
}
function packed(px: Uint8Array, least: number): Uint8Array {
  const stop = 2 ** least
  const out = new Uint8Array(px.length * 2 + 64), keys = new Int32Array(16384).fill(-1), codes = new Uint16Array(16384)
  let o = 1, acc = 0, have = 0, size = least + 1, next = stop + 2, cur = -1, count = 0
  const byte = (v: number) => { if (count === 255) { out[o] = 255; o += 256; count = 0 } out[o + 1 + count++] = v }
  const put = (v: number) => { acc |= v << have; have += size; while (have >= 8) { byte(acc & 255); acc >>>= 8; have -= 8 } }
  out[0] = least; put(stop)
  for (const c of px) {
    if (cur < 0) { cur = c; continue }
    const key = (cur << 8) | c
    let q = ((c << 6) ^ (cur * 5)) & 16383
    while (keys[q] !== key && keys[q] !== -1) q = (q + 1) & 16383
    if (keys[q] === key) { cur = codes[q]; continue }
    put(cur)
    if (next < 4096) { keys[q] = key; codes[q] = next; if (next === 1 << size && size < 12) size++; next++ } else { put(stop); keys.fill(-1); size = least + 1; next = stop + 2 }
    cur = c
  }
  put(cur); if (next === 1 << size && size < 12) size++
  put(stop + 1); if (have) byte(acc & 255)
  if (count) { out[o] = count; o += count + 1 }
  out[o++] = 0
  return out.slice(0, o)
}
