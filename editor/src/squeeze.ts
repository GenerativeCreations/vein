/** The ways a TIFF packs its pixels, in and out: LZW, PackBits, and the codes of fax machines that most scanned papers use. */

export function unlzw(b: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size), at = new Int32Array(4097), len = new Int32Array(4097)
  // Very old files have the bits the other way around.
  const old6 = b[0] === 0 && (b[1] & 1) === 1
  let n = 0, bits = 0, have = 0, i = 0, wide = 9, next = 258, old = -1, lastAt = 0
  while (n < size) {
    while (have < wide && i < b.length) { bits = old6 ? bits | (b[i++] << have) : ((bits << 8) | b[i++]) & 0x3ffffff; have += 8 }
    if (have < wide) break
    const c = (old6 ? bits : bits >> (have - wide)) & ((1 << wide) - 1); have -= wide
    if (old6) bits >>>= wide
    if (c === 257) break
    if (c === 256) { wide = 9; next = 258; old = -1; continue }
    const from = n
    if (c < 256) out[n++] = c
    else if (c < next) { for (let k = 0; k < len[c] && n < size; k++) out[n++] = out[at[c] + k] }
    else { if (old < 0) break; const s = old < 256 ? 1 : len[old], q = lastAt; for (let k = 0; k < s && n < size; k++) out[n++] = out[q + k]; if (n < size) out[n++] = out[q] }
    if (old >= 0 && next < 4096) { at[next] = lastAt; len[next] = (old < 256 ? 1 : old < next ? len[old] : 1) + 1; next++ }
    if (next + (old6 ? 0 : 1) >= 1 << wide && wide < 12) wide++
    old = c; lastAt = from
  }
  return out
}
export function lzw(b: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(b.length * 1.5) + 16), keys = new Int32Array(16384).fill(-1), codes = new Uint16Array(16384)
  let n = 0, acc = 0, have = 0, wide = 9, next = 258, cur = -1
  const put = (v: number) => { acc = ((acc << wide) | v) >>> 0; have += wide; while (have >= 8) { have -= 8; out[n++] = (acc >>> have) & 255 } acc &= (1 << have) - 1 }
  put(256)
  for (const c of b) {
    if (cur < 0) { cur = c; continue }
    const key = (cur << 8) | c
    let h = ((c << 6) ^ (cur * 5)) & 16383
    while (keys[h] !== key && keys[h] !== -1) h = (h + 1) & 16383
    if (keys[h] === key) { cur = codes[h]; continue }
    put(cur); keys[h] = key; codes[h] = next++; cur = c
    if (next === 4094) { put(256); keys.fill(-1); wide = 9; next = 258 } else if (next + 1 > 1 << wide) wide++
  }
  if (cur >= 0) { put(cur); next++; if (next === 4094) { put(256); wide = 9 } else if (next + 1 > 1 << wide) wide++ }
  put(257)
  if (have) out[n++] = (acc << (8 - have)) & 255
  return out.slice(0, n)
}
export function unpackBits(b: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size)
  for (let i = 0, n = 0; i < b.length && n < size;) { const c = (b[i++] << 24) >> 24; if (c >= 0) { for (let k = 0; k <= c && n < size; k++) out[n++] = b[i++] } else if (c !== -128) { const v = b[i++]; for (let k = 0; k <= -c && n < size; k++) out[n++] = v } }
  return out
}
/** Each row by itself, as the format asks. */
export function packBits(b: Uint8Array, row: number): Uint8Array {
  const out: number[] = []
  for (let r = 0; r < b.length; r += row) for (let i = r, end = Math.min(b.length, r + row); i < end;) {
    let k = 1
    while (i + k < end && k < 128 && b[i + k] === b[i]) k++
    if (k > 1) { out.push(257 - k, b[i]); i += k; continue }
    while (i + k < end && k < 128 && !(b[i + k] === b[i + k + 1] && i + k + 1 < end)) k++
    out.push(k - 1, ...b.subarray(i, i + k)); i += k
  }
  return new Uint8Array(out)
}

const WHITE = '00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 110100 110101 101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 0101011 0010011 0100100 0011000 00000010 00000011 00011010 00011011 00010010 00010011 00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 00101101 00000100 00000101 00001010 00001011 01010010 01010011 01010100 01010101 00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 00110011 00110100'
const BLACK = '0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 00000100 00000111 000011000 0000010111 0000011000 0000001000 00001100111 00001101000 00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 000011001100 000011001101 000001101000 000001101001 000001101010 000001101011 000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 000001010110 000001010111 000001100100 000001100101 000001010010 000001010011 000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 000001011001 000000101011 000000101100 000001011010 000001100110 000001100111'
const LONG = '00000001000 00000001100 00000001101 000000010010 000000010011 000000010100 000000010101 000000010110 000000010111 000000011100 000000011101 000000011110 000000011111'
const CODES = [
  [WHITE, '11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 011001100 011001101 011010010 011010011 011010100 011010101 011010110 011010111 011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011'],
  [BLACK, '0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 0000001001101 0000001110010 0000001110011 0000001110100 0000001110101 0000001110110 0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 0000001011011 0000001100100 0000001100101'],
].map(([a, b]) => [...a.split(' '), ...`${b} ${LONG}`.split(' ')])
const runOf = (i: number) => (i < 64 ? i : (i - 63) * 64), codeOf = (run: number) => (run < 64 ? run : 63 + run / 64)
/** For the next 13 bits: how long the run is and how many bits said so. */
const LOOK = CODES.map((list) => { const t = new Uint16Array(8192); list.forEach((c, i) => { const from = parseInt(c, 2) << (13 - c.length); t.fill((runOf(i) << 4) | c.length, from, from + (1 << (13 - c.length))) }); return t })

/** Black and white rows as a fax sends them. `how`: 2 rows by themselves, 3 with marks between them, 4 each told by the one above. */
export function unfax(b: Uint8Array, w: number, rows: number, how: number, mixed: boolean): Uint8Array {
  const row = (w + 7) >> 3, out = new Uint8Array(row * rows), end = b.length * 8
  let pos = 0, ref: number[] = []
  const peek = (n: number) => { const i = pos >> 3; return (((((b[i] ?? 0) << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8)) << (pos & 7)) >>> 0) >>> (32 - n) }
  const run = (black: number) => { for (let sum = 0; ;) { const e = LOOK[black][peek(13)]; if (!e) return -1; pos += e & 15; const r = e >> 4; sum += r; if (r < 64) return sum } }
  for (let y = 0; y < rows && pos < end; y++) {
    let flat = how !== 4, black = 0, a = 0
    const cur: number[] = []
    if (how === 2) pos = (pos + 7) & ~7
    if (how === 3) {
      let marks = 0
      while (pos < end && peek(11) === 0) { while (pos < end && !peek(1)) pos++; pos++; marks++; if (mixed) flat = !!peek(1), pos++ }
      if (marks > 1) break
    }
    if (flat) while (a < w) { const r = run(black); if (r < 0) break; a += r; cur.push(a); black ^= 1 }
    else {
      a = -1
      let i = 0
      for (; a < w;) {
        i = Math.max(0, i - 2); while (i < ref.length && (ref[i] <= a || (i & 1) !== black)) i++
        const b1 = ref[i] ?? w, b2 = ref[i + 1] ?? w, v = peek(7)
        let d = 9
        if (v >> 6) { pos += 1; d = 0 } else if (v >> 4 === 3) { pos += 3; d = 1 } else if (v >> 4 === 2) { pos += 3; d = -1 }
        else if (v >> 4 === 1) { pos += 3; const p = run(black), q = run(black ^ 1); if (p < 0 || q < 0) break; const s = Math.max(a, 0); cur.push(s + p, s + p + q); a = s + p + q; continue }
        else if (v >> 3 === 1) { pos += 4; a = b2; continue } else if (v >> 1 === 3) { pos += 6; d = 2 } else if (v >> 1 === 2) { pos += 6; d = -2 } else if (v === 3) { pos += 7; d = 3 } else if (v === 2) { pos += 7; d = -3 }
        else { if (how === 4) return out; break }
        a = b1 + d; cur.push(a); black ^= 1
      }
    }
    for (let i = 0; i < cur.length; i += 2) for (let x = Math.max(0, cur[i]), z = Math.min(w, cur[i + 1] ?? w); x < z;) if (!(x & 7) && z - x >= 8) { out[y * row + (x >> 3)] = 255; x += 8 } else { out[y * row + (x >> 3)] |= 128 >> (x & 7); x++ }
    ref = cur
  }
  return out
}
/** The same as group 4, the kind every program for scans reads. Black is 1. */
export function fax(b: Uint8Array, w: number): Uint8Array {
  const row = (w + 7) >> 3, out: number[] = []
  let acc = 0, have = 0, ref: number[] = []
  const put = (s: string) => { for (let i = 0; i < s.length; i++) { acc = (acc << 1) | (s.charCodeAt(i) & 1); if (++have === 8) { out.push(acc); acc = have = 0 } } }
  const run = (black: number, n: number) => { while (n >= 2560) { put(CODES[black][codeOf(2560)]); n -= 2560 } if (n >= 64) { put(CODES[black][codeOf(n - (n % 64))]); n %= 64 } put(CODES[black][n]) }
  for (let y = 0; y < b.length; y += row) {
    const cur: number[] = []
    for (let x = 0, was = 0; x < w; x++) { if (!(x & 7)) { const v = b[y + (x >> 3)]; if (v === (was ? 255 : 0) && x + 8 <= w) { x += 7; continue } } const v = (b[y + (x >> 3)] >> (7 - (x & 7))) & 1; if (v !== was) { cur.push(x); was = v } }
    let a = -1, black = 0, i = 0, j = 0
    while (a < w) {
      i = Math.max(0, i - 2); while (i < ref.length && (ref[i] <= a || (i & 1) !== black)) i++
      const b1 = ref[i] ?? w, b2 = ref[i + 1] ?? w
      while (j < cur.length && (cur[j] <= a && a >= 0 || (j & 1) !== black)) j++
      const a1 = cur[j] ?? w, a2 = cur[j + 1] ?? w, d = a1 - b1
      if (b2 < a1) { put('0001'); a = b2 } else if (Math.abs(d) <= 3) { put(['0000010', '000010', '010', '1', '011', '000011', '0000011'][d + 3]); a = a1; black ^= 1 }
      else { put('001'); run(black, a1 - Math.max(a, 0)); run(black ^ 1, a2 - a1); a = a2 }
    }
    ref = cur
  }
  put('000000000001000000000001'); if (have) out.push(acc << (8 - have))
  return new Uint8Array(out)
}
