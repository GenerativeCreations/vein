/** Pictures of the old Mac (PICT), as PowerPoint on a Mac kept them. Orders to draw with, often just one that holds a photo. */
import { toBase64 } from './kit'

/** Whether these are such a picture, without the empty half kilobyte a file of its own starts with. */
export const isPict = (b: Uint8Array) => b.length > 30 && ((b[10] === 0 && b[11] === 0x11 && b[12] === 2 && b[13] === 0xff) || (b[10] === 0x11 && b[11] === 1))
type Box = [number, number, number, number]

/** Bytes that repeat are written once, with how often. `unit` is how many bytes repeat together. */
function unpacked(b: Uint8Array, at: number, end: number, size: number, unit = 1): Uint8Array {
  const o = new Uint8Array(size); let n = 0
  while (at < end && n < size) { const c = b[at++]; if (c === 128) continue; if (c < 128) { const k = (c + 1) * unit; o.set(b.subarray(at, Math.min(end, at + k, at + size - n)), n); at += k; n += k } else { for (let i = 0; i < 257 - c; i++) for (let j = 0; j < unit && n < size; j++) o[n++] = b[at + j]; at += unit } }
  return o
}

/** An address the page can show, or '' when nothing in it can be drawn. */
export function pict(b: Uint8Array): string {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), two = b[10] === 0, box = (a: number): Box => [v.getInt16(a + 2), v.getInt16(a), v.getInt16(a + 6), v.getInt16(a + 4)]
  let at = two ? 14 : 12, frame = box(2); if (two && v.getUint16(at) === 0x0c00 && v.getInt16(at + 2) === -2) frame = box(at + 14)
  const w = frame[2] - frame[0], h = frame[3] - frame[1]; if (w <= 0 || h <= 0) return ''
  const s = Math.max(1, Math.min(4, 2000 / Math.max(w, h))), cv = document.createElement('canvas'); cv.width = Math.round(w * s); cv.height = Math.round(h * s); const g = cv.getContext('2d')!; g.scale(s, s); g.translate(-frame[0], -frame[1])
  let ink = '#000', paper = '#fff', pen = [1, 1], spot = [0, 0], words = [0, 0], size = 12, face = 0, drawn = false, last: Box = [0, 0, 0, 0], round = [0, 0], font = 'Geneva, Helvetica, Arial, sans-serif', photo = ''
  const rgb = (a: number) => `rgb(${b[a]},${b[a + 2]},${b[a + 4]})`, OLD: Record<number, string> = { 33: '#000', 30: '#fff', 205: '#f00', 341: '#0f0', 409: '#00f', 273: '#0ff', 137: '#f0f', 69: '#ff0' }
  const how = (k: number, path: Path2D) => { drawn = true; if (k === 0) { g.strokeStyle = ink; g.lineWidth = Math.max(pen[0], pen[1]); if (pen[0]) g.stroke(path) } else if (k !== 3) { g.fillStyle = k === 2 ? paper : ink; g.fill(path) } }
  const line = (x: number, y: number) => { const p = new Path2D(); p.moveTo(spot[0] + pen[0] / 2, spot[1] + pen[1] / 2); p.lineTo(x + pen[0] / 2, y + pen[1] / 2); g.lineCap = 'square'; how(0, p); spot = [x, y] }
  const text = (a: number, n: number) => { g.fillStyle = ink; g.font = `${face & 2 ? 'italic ' : ''}${face & 1 ? 'bold ' : ''}${size}px ${font}`; g.fillText(new TextDecoder('macintosh').decode(b.subarray(a, a + n)), words[0], words[1]); drawn = true }
  const oval = ([x, y, X, Y]: Box) => { const p = new Path2D(); p.ellipse((x + X) / 2, (y + Y) / 2, Math.abs(X - x) / 2, Math.abs(Y - y) / 2, 0, 0, 7); return p }, rect = ([x, y, X, Y]: Box, r = 0) => { const p = new Path2D(); if (r) p.roundRect(x, y, X - x, Y - y, r); else p.rect(x, y, X - x, Y - y); return p }
  /** Rows of dots. Gives where the next order starts. */
  const dots = (op: number, a: number): number => {
    const direct = op === 0x9a || op === 0x9b; if (direct) a += 4; const rb = v.getUint16(a), map = direct || (rb & 0x8000) !== 0, row = rb & 0x3fff, bounds = box(a + 2), W = bounds[2] - bounds[0], H = bounds[3] - bounds[1]; let bits = 1, pack = 0, parts = 3; const table: number[][] = [[255, 255, 255], [0, 0, 0]]; a += 10
    if (map) { pack = v.getUint16(a + 2); bits = v.getUint16(a + 18); parts = v.getUint16(a + 20); a += 36 } if (map && !direct) { const flags = v.getUint16(a + 4), n = v.getUint16(a + 6) + 1; a += 8; for (let i = 0; i < n; i++, a += 8) table[flags & 0x8000 ? i : v.getUint16(a) & 255] = [b[a + 2], b[a + 4], b[a + 6]] }
    const src = box(a), to = box(a + 8), mode = v.getUint16(a + 16); a += 18; if (op & 1) a += v.getUint16(a)
    if (W <= 0 || H <= 0 || W * H > 1e8) throw new Error('size'); const im = new ImageData(W, H), d = im.data, plain = row < 8 || (direct && pack === 1) || (direct && pack === 2)
    for (let y = 0; y < H; y++) {
      const wide = direct && pack === 2 ? W * 3 : row; let r: Uint8Array; if (plain) { r = b.subarray(a, a + wide); a += wide } else { const n = row > 250 ? v.getUint16(a) : b[a]; a += row > 250 ? 2 : 1; r = unpacked(b, a, a + n, bits === 32 ? W * parts : row, bits === 16 ? 2 : 1); a += n }
      for (let x = 0, o = y * W * 4; x < W; x++, o += 4) {
        let R: number, G: number, B: number; if (bits === 16) { const c = (r[x * 2] << 8) | r[x * 2 + 1]; R = ((c >> 10) & 31) * 8.226; G = ((c >> 5) & 31) * 8.226; B = (c & 31) * 8.226 }
        else if (bits >= 24) { if (plain) { const q = pack === 2 ? x * 3 : x * 4 + 1; R = r[q]; G = r[q + 1]; B = r[q + 2] } else { const q = parts === 4 ? W : 0; R = r[q + x]; G = r[q + W + x]; B = r[q + 2 * W + x] } }
        else { const c = table[(r[(x * bits) >> 3] >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1)] ?? [0, 0, 0]; [R, G, B] = c }
        d[o] = R; d[o + 1] = G; d[o + 2] = B; d[o + 3] = (mode & 63) === 36 && R + G + B === 765 ? 0 : 255
      }
    }
    const t = document.createElement('canvas'); t.width = W; t.height = H; t.getContext('2d')!.putImageData(im, 0, 0); g.drawImage(t, src[0] - bounds[0], src[1] - bounds[1], src[2] - src[0], src[3] - src[1], to[0], to[1], to[2] - to[0], to[3] - to[1]); drawn = true; return a
  }
  /** A photo some other program packed. Only those the browser knows too. */
  const other = (a: number, end: number) => { let q = a + 68; q += v.getUint32(a + 38) + v.getUint32(a + 64); if (q + 8 < end && b[q + 4] === 0x6a) { q += v.getUint32(q); photo ||= `data:image/jpeg;base64,${toBase64(b.subarray(q, end))}` } }
  try {
    for (let turns = 0; at + 2 <= b.length && turns < 2e5; turns++) {
      if (two && at & 1) at++; const op = two ? v.getUint16(at) : b[at]; at += two ? 2 : 1; if (op === 0xff) break; const k = op & 7, set = op >> 3
      if (op === 1) at += v.getUint16(at); else if (op === 3) at += 2; else if (op === 4) face = b[at++]; else if (op === 7) { pen = [v.getInt16(at + 2), v.getInt16(at)]; at += 4 } else if (op === 0xb) { round = [v.getInt16(at + 2), v.getInt16(at)]; at += 4 } else if (op === 0xc) { g.translate(-v.getInt16(at), -v.getInt16(at + 2)); at += 4 } else if (op === 0xd) { size = v.getUint16(at); at += 2 }
      else if (op === 0xe) { ink = OLD[v.getUint32(at)] ?? ink; at += 4 } else if (op === 0xf) { paper = OLD[v.getUint32(at)] ?? paper; at += 4 } else if (op === 0x1a) { ink = rgb(at); at += 6 } else if (op === 0x1b) { paper = rgb(at); at += 6 }
      else if (op === 0x20) { spot = [v.getInt16(at + 2), v.getInt16(at)]; line(v.getInt16(at + 6), v.getInt16(at + 4)); at += 8 } else if (op === 0x21) { line(v.getInt16(at + 2), v.getInt16(at)); at += 4 } else if (op === 0x22) { spot = [v.getInt16(at + 2), v.getInt16(at)]; line(spot[0] + v.getInt8(at + 4), spot[1] + v.getInt8(at + 5)); at += 6 } else if (op === 0x23) { line(spot[0] + v.getInt8(at), spot[1] + v.getInt8(at + 1)); at += 2 }
      else if (op === 0x28) { words = [v.getInt16(at + 2), v.getInt16(at)]; text(at + 5, b[at + 4]); at += 5 + b[at + 4] } else if (op === 0x29) { words[0] += b[at]; text(at + 2, b[at + 1]); at += 2 + b[at + 1] } else if (op === 0x2a) { words[1] += b[at]; text(at + 2, b[at + 1]); at += 2 + b[at + 1] } else if (op === 0x2b) { words[0] += b[at]; words[1] += b[at + 1]; text(at + 3, b[at + 2]); at += 3 + b[at + 2] }
      else if (op === 0x2c) { const n = b[at + 4]; font = `"${new TextDecoder('macintosh').decode(b.subarray(at + 5, at + 5 + n)).replace(/["\\]/g, '')}", Helvetica, Arial, sans-serif`; at += 2 + v.getUint16(at) } else if (op > 0x2c && op < 0x30) at += 2 + v.getUint16(at)
      else if (set >= 6 && set <= 11) { if (!(set & 1)) { last = box(at); at += 8 } if (k < 5) how(k, set < 8 ? rect(last) : set < 10 ? rect(last, Math.min(round[0], round[1]) / 2) : oval(last)) }
      else if (set === 12 || set === 13) { if (set === 12) { last = box(at); at += 8 } const a = v.getInt16(at), n = v.getInt16(at + 2), c = [(last[0] + last[2]) / 2, (last[1] + last[3]) / 2], p = new Path2D(), r = (q: number) => ((q - 90) * Math.PI) / 180; at += 4; if (k) p.moveTo(c[0], c[1]); p.ellipse(c[0], c[1], (last[2] - last[0]) / 2, (last[3] - last[1]) / 2, 0, r(Math.min(a, a + n)), r(Math.max(a, a + n))); if (k) p.closePath(); how(k, p) }
      else if (set === 14) { const n = v.getUint16(at), p = new Path2D(); for (let q = at + 10; q + 4 <= at + n; q += 4) p.lineTo(v.getInt16(q + 2), v.getInt16(q)); at += n; how(k, p) } else if (set === 16) { const n = v.getUint16(at); if (n === 10) how(k, rect(box(at + 2))); at += n } else if (set === 15 || set === 17) continue
      else if (op === 0x90 || op === 0x91 || (op >= 0x98 && op <= 0x9b)) at = dots(op, at)
      else if (op === 0xa0) at += 2; else if (op === 0xa1) at += 4 + v.getUint16(at + 2); else if (op === 0x8200) { const n = v.getUint32(at); other(at + 4, Math.min(b.length, at + 4 + n)); at += 4 + n } else if (op === 0xc00) at += 24
      else if (op > 0x8100) at += 4 + v.getUint32(at); else if (op >= 0x8000) continue; else if (op >= 0x100) at += (op >> 8) * 2; else if (op >= 0xd0) at += 4 + v.getUint32(at); else if (op >= 0xb0) continue
      else { const n = ({ 0: 0, 2: 8, 5: 2, 6: 4, 8: 2, 9: 8, 0xa: 8, 0x10: 8, 0x11: two ? 2 : 1, 0x15: 2, 0x16: 2, 0x1c: 0, 0x1d: 6, 0x1e: 0, 0x1f: 6 } as Record<number, number>)[op]; if (n === undefined) break; at += n }
    }
  } catch { /* then what was drawn until here */ }
  return photo || (drawn ? cv.toDataURL('image/png') : '')
}
