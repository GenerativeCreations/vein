// A small reader and writer of Photoshop files for the tests. It shares nothing with the library Vein uses:
// what that library does not know, or gets wrong both ways, it cannot tell us.
const bytes = () => { const b = []; const o = { b, u8: (...v) => { for (const x of v) b.push(x & 255); return o }, u16: (v) => o.u8(v >> 8, v), u32: (v) => o.u8(v >>> 24, v >>> 16, v >>> 8, v), s: (t) => { for (const c of t) b.push(c.charCodeAt(0)); return o }, put: (a) => { for (const x of a) b.push(x); return o }, sized: (a) => o.u32(a.length).put(a) }; return o }
const pad = (a, n) => { while (a.length % n) a.push(0); return a }
/** Letters as Photoshop keeps them: a count, then two bytes each. */
const wide = (t) => { const o = bytes().u32(t.length); for (let i = 0; i < t.length; i++) o.u16(t.charCodeAt(i)); return pad(o.b, 4) }
const lsct = (type, blend) => bytes().u32(type).s('8BIM').s(blend).b
function shape(w, h, [x, y, u, v]) {
  const o = bytes().u32(3).u32(0), at = (n) => o.u32(Math.round(n * 0x1000000)), fill = (n) => o.put(Array(n).fill(0))
  o.u16(6); fill(24); o.u16(8); fill(24)
  o.u16(0).u16(4).u16(1).u16(1); fill(18)
  for (const [a, b] of [[x, y], [u, y], [u, v], [x, v]]) { o.u16(2); for (let i = 0; i < 3; i++) { at(b / h); at(a / w) } }
  return pad(o.b, 4)
}
/**
 * A file from a tree. A picture: { name, x, y, w, h, seed, blend, opacity, clip, hidden, fill, mask, vector, extra }.
 * A group: the same with `inside`, a list. Colors come from `seed`, so every layer has pixels of its own.
 */
export function makePsd(W, H, tree) {
  const records = [], pixels = []
  const layer = (l, blocks, dots) => {
    const o = bytes(), w = dots ? l.w : 0, h = dots ? l.h : 0, chan = dots ? [-1, 0, 1, 2] : [], data = chan.map((c) => Array.from({ length: w * h }, (_, i) => (c < 0 ? 255 - ((i * l.seed) % 90) : (l.seed * (c + 3) + i * (c + 1)) % 256)))
    const m = l.mask
    if (m) { chan.push(-2); data.push(Array.from({ length: m.w * m.h }, (_, i) => (i * 7 + l.seed) % 256)) }
    o.u32(dots ? l.y : 0).u32(dots ? l.x : 0).u32(dots ? l.y + h : 0).u32(dots ? l.x + w : 0).u16(chan.length)
    chan.forEach((c, i) => o.u16(c).u32(data[i].length + 2))
    o.s('8BIM').s(l.inside && l.blend === 'pass' ? 'norm' : l.blend ?? 'norm').u8(l.opacity ?? 255, l.clip ? 1 : 0, 8 | (l.hidden ? 2 : 0) | (dots ? 0 : 16), 0)
    const x = bytes(), mm = bytes()
    if (m) mm.u32(m.y).u32(m.x).u32(m.y + m.h).u32(m.x + m.w).u8(m.around, (m.off ? 2 : 0) | (m.dense === undefined ? 0 : 16)).put(m.dense === undefined ? [0, 0] : [1, m.dense])
    x.sized(mm.b).u32(0); x.put(pad(bytes().u8(l.name.length).s(l.name).b, 4))
    for (const [k, v] of [['luni', wide(l.name)], ...blocks]) x.s('8BIM').s(k).sized(v)
    records.push(o.sized(x.b).b); for (const d of data) pixels.push(bytes().u16(0).put(d).b)
  }
  const walk = (list) => { for (const l of list) {
    const blocks = []
    if (l.vector) blocks.push(['vmsk', shape(W, H, l.vector)])
    if (l.fill !== undefined) blocks.push(['iOpa', [l.fill, 0, 0, 0]])
    if (l.extra) blocks.push([l.extra, [1, 2, 3, l.seed & 255]])
    if (!l.inside) { layer(l, blocks, l.w > 0); continue }
    layer({ name: '</Layer group>', seed: 1 }, [['lsct', bytes().u32(3).b]], false); walk(l.inside); layer(l, [['lsct', lsct(l.closed ? 2 : 1, l.blend ?? 'pass')], ...blocks], false)
  } }
  walk(tree)
  const info = pad(bytes().u16(records.length).put(records.flat()).put(pixels.flat()).b, 4)
  return Buffer.from(bytes().s('8BPS').u16(1).put([0, 0, 0, 0, 0, 0]).u16(3).u32(H).u32(W).u16(8).u16(3).u32(0).u32(0).sized(bytes().sized(info).u32(0).b).u16(0).put(Array(W * H * 3).fill(77)).b)
}
/** Every layer record of a file, bottom to top, with all it says as plain values. */
export function readPsd(b) {
  let i = 26
  const u8 = () => b[i++], u16 = () => ((i += 2), b.readUInt16BE(i - 2)), i16 = () => ((i += 2), b.readInt16BE(i - 2)), u32 = () => ((i += 4), b.readUInt32BE(i - 4)), i32 = () => ((i += 4), b.readInt32BE(i - 4)), s = (n) => ((i += n), b.toString('latin1', i - n, i)), hex = (n) => ((i += n), b.toString('hex', i - n, i))
  if (b.toString('latin1', 0, 4) !== '8BPS' || b.readUInt16BE(4) !== 1) throw new Error('not a Photoshop file')
  for (let k = 0; k < 2; k++) { const n = u32(); i += n }
  u32(); u32()
  const list = Array.from({ length: Math.abs(i16()) }, () => {
    const l = { rect: [i32(), i32(), i32(), i32()] }, chan = Array.from({ length: u16() }, () => [i16(), u32()])
    if (s(4) !== '8BIM') throw new Error('a layer starts at the wrong place')
    Object.assign(l, { blend: s(4), opacity: u8(), clip: u8(), flags: u8() }); i++
    const end = u32() + i, m = u32(), at = i
    l.mask = m ? { rect: [i32(), i32(), i32(), i32()], around: u8(), flags: u8(), more: hex(at + m - i) } : null; i = at + m
    const ranges = u32(); i += ranges
    const from = i, n = u8(); l.name = s(n); i = from + Math.ceil((n + 1) / 4) * 4
    l.blocks = {}
    while (i < end - 11) { if (!/^8B(IM|64)$/.test(s(4))) throw new Error(`a part of "${l.name}" starts at the wrong place`); const k = s(4), z = u32(); l.blocks[k] = hex(z) }
    i = end; l.chan = chan
    return l
  })
  for (const l of list) {
    const size = (id) => { const [t, x, d, r] = id < -1 ? l.mask?.rect ?? [0, 0, 0, 0] : l.rect; return [r - x, d - t] }
    l.dots = {}
    for (const [id, n] of l.chan) {
      const end = i + n, [w, h] = size(id), kind = n > 1 ? u16() : 0, out = []
      if (kind === 0) out.push(...b.subarray(i, i + w * h))
      else if (kind === 1) { i += h * 2; while (i < end && out.length < w * h) { const c = b.readInt8(i++); if (c >= 0) { out.push(...b.subarray(i, i + c + 1)); i += c + 1 } else if (c > -128) { const v = b[i++]; for (let k = 0; k <= -c; k++) out.push(v) } } } else throw new Error('pixels packed in a way this reader does not know')
      l.dots[id] = Buffer.from(out).toString('hex'); i = end
    }
    delete l.chan
  }
  return list
}
