/**
 * BC6H and BC7, the two newer ways of graphics cards to pack blocks of 4 by 4 pixels. The tables are the ones of every
 * graphics card; they were taken from tex-decoder (MIT, Copyright (c) 2023 hearhellacopters).
 */
const hex = (s: string) => s.split(' ').map((x) => parseInt(x, 16))
/** Which of two or three groups each pixel is in, and the pixel of each later group whose place is one bit shorter. */
const TWO = hex('cccc 8888 eeee ecc8 c880 feec fec8 ec80 c800 ffec fe80 e800 ffe8 ff00 fff0 f000 f710 8e 7100 8ce 8c 7310 3100 8cce 88c 3110 6666 366c 17e8 ff0 718e 399c aaaa f0f0 5a5a 33cc 3c3c 55aa 9696 a55a 73ce 13c8 324c 3bdc 6996 c33c 9966 660 272 4e4 4e40 2720 c936 936c 39c6 639c 9336 9cc6 817e e718 ccf0 fcc 7744 ee22')
const THREE = hex('aa685050 6a5a5040 5a5a4200 5450a0a8 a5a50000 a0a05050 5555a0a0 5a5a5050 aa550000 aa555500 aaaa5500 90909090 94949494 a4a4a4a4 a9a59450 2a0a4250 a5945040 a425054 a5a5a500 55a0a0a0 a8a85454 6a6a4040 a4a45000 1a1a0500 50a4a4 aaa59090 14696914 69691400 a08585a0 aa821414 50a4a450 6a5a0200 a9a58000 5090a0a8 a8a09050 24242424 aa5500 24924924 24499224 50a50a50 500aa550 aaaa4444 66660000 a5a0a5a0 50a050a0 69286928 44aaaa44 66666600 aa444444 54a854a8 95809580 96969600 a85454a8 80959580 aa141414 96960000 aaaa1414 a05050a0 a0a5a5a0 96000000 40804080 a9a8a9a8 aaaaaa44 2a4a5254')
const A2 = hex('f f f f f f f f f f f f f f f f f 2 8 2 2 8 8 f 2 8 2 2 8 8 2 2 f f 6 8 2 8 f f 2 8 2 2 2 f f 6 6 2 6 8 f f 2 2 f f f f f 2 2 f')
const A3 = [hex('3 3 f f 8 3 f f 8 8 6 6 6 5 3 3 3 3 8 f 3 3 6 a 5 8 8 6 8 5 f f 8 f 3 5 6 a 8 f f 3 f 5 f f f f 3 f 5 5 5 8 5 a 5 a 8 d f c 3 3'), hex('f 8 8 3 f f 3 8 f f f f f f f 8 f 8 f 3 f 8 f 8 3 f 6 a f f a 8 f 3 f a a 8 9 a 6 f 8 f 3 6 6 8 f 3 f f f f f f f f f f 3 f f 8')]
export const STEPS = [[], [], [0, 21, 43, 64], [0, 9, 18, 27, 37, 46, 55, 64], [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64]]
/** Groups, bits for the groups, for the turn, for the choice of places, of colors, of see-through; a last bit for each end, one for both ends; bits of the places, and of the second ones. */
const BC7 = [[3, 4, 0, 0, 4, 0, 1, 0, 3, 0], [2, 6, 0, 0, 6, 0, 0, 1, 3, 0], [3, 6, 0, 0, 5, 0, 0, 0, 2, 0], [2, 6, 0, 0, 7, 0, 1, 0, 2, 0], [1, 0, 2, 1, 5, 6, 0, 0, 2, 3], [1, 0, 2, 0, 7, 8, 0, 0, 2, 2], [1, 0, 0, 0, 7, 7, 1, 0, 4, 0], [2, 6, 0, 0, 5, 5, 1, 0, 2, 0]]
/** Bits of the first end, and of what the others differ by in red, green and blue. */
const BC6: Record<number, number[]> = { 0: [10, 5, 5, 5], 1: [7, 6, 6, 6], 2: [11, 5, 4, 4], 6: [11, 4, 5, 4], 10: [11, 4, 4, 5], 14: [9, 5, 5, 5], 18: [8, 6, 5, 5], 22: [8, 5, 6, 5], 26: [8, 5, 5, 6], 30: [6, 6, 6, 6], 3: [10, 10, 10, 10], 7: [11, 9, 9, 9], 11: [12, 8, 8, 8], 15: [16, 4, 4, 4] }
/** How the ends lie in the bits: color, which end, how many bits, and where they belong. */
const LAY: Record<number, string> = {
  0: 'g214b214b314r0a0g0a0b0a0r150g314g240g150b310g340b150b311b240r250b312r350b313',
  1: 'g215g314g315r070b310b311b214g070b215b312g214b070b313b315b314r160g240g160g340b160b240r260r360',
  2: 'r0a0g0a0b0a0r150r01ag240g140g01ab310g340b140b01ab311b240r250b312r350b313',
  3: 'r0a0g0a0b0a0r1a0g1a0b1a0',
  6: 'r0a0g0a0b0a0r140r01ag314g240g150g01ag340b140b01ab311b240r240b310b312r340g214b313',
  7: 'r0a0g0a0b0a0r190r01ag190g01ab190b01a',
  10: 'r0a0g0a0b0a0r140r01ab214g240g140g01ab310g340b150b01ab240r240b311b312r340b314b313',
  11: 'r0a0g0a0b0a0r180r01br01ag180g01bg01ab180b01bb01a',
  14: 'r090b214g090g214b090b314r150g314g240g150b310g340b150b311b240r250b312r350b313',
  15: 'r0a0g0a0b0a0r140r01fr01er01dr01cr01br01ag140g01fg01eg01dg01cg01bg01ab140b01fb01eb01db01cb01bb01a',
  18: 'r080g314b214g080b312g214b080b313b314r160g240g150b310g340b150b311b240r260r360',
  22: 'r080b310b214g080g215g214b080g315b314r150g314g240g160g340b150b311b240r250b312r350b313',
  26: 'r080b311b214g080b215g214b080b315b314r150g314g240g150b310g340b160b240r250b312r350b313',
  30: 'r060g314b310b311b214g060g215b215b312g214b060g315b313b315b314r160g240g160g340b160b240r260r360',
}
/** Bits of a block, the lowest first. */
function bits(b: Uint8Array, at: number) {
  let i = at * 8
  return (n: number) => { let v = 0; for (let k = 0; k < n; ) { const r = i & 7, t = Math.min(8 - r, n - k); v += ((b[i >> 3] >> r) & ((1 << t) - 1)) * 2 ** k; k += t; i += t } return v }
}
export function bc7(b: Uint8Array, at: number, out: Uint8Array) {
  const take = bits(b, at)
  let mode = 0
  while (mode < 8 && !take(1)) mode++
  if (mode === 8) { out.fill(0); return }
  const [groups, gb, tb, sb, cb, ab, each, both, n1, n2] = BC7[mode], group = take(gb), turn = take(tb), swap = take(sb), end: number[][] = []
  for (let c = 0; c < 4; c++) { end.push([]); for (let i = 0; i < groups * 2; i++) end[c].push(c < 3 ? take(cb) : ab ? take(ab) : 255) }
  if (each || both) { let p = 0; for (let i = 0; i < groups * 2; i++) { if (each || !(i & 1)) p = take(1); for (let c = 0; c < (ab ? 4 : 3); c++) end[c][i] = end[c][i] * 2 + p } }
  const more = each || both ? 1 : 0, wide = (v: number, n: number) => { const s = (v << (8 - n)) & 255; return s | (s >> n) }
  for (let c = 0; c < (ab ? 4 : 3); c++) for (let i = 0; i < groups * 2; i++) end[c][i] = wide(end[c][i], (c < 3 ? cb : ab) + more)
  const of = (i: number) => (groups === 1 ? 0 : groups === 2 ? (TWO[group] >> i) & 1 : (THREE[group] >>> (i * 2)) & 3), first = (i: number, g: number) => i === (g === 0 ? 0 : groups === 2 ? A2[group] : A3[g - 1][group])
  const p1: number[] = [], p2: number[] = []
  for (let i = 0; i < 16; i++) p1.push(take(n1 - (first(i, of(i)) ? 1 : 0)))
  if (n2) for (let i = 0; i < 16; i++) p2.push(take(n2 - (i === 0 ? 1 : 0)))
  for (let i = 0; i < 16; i++) {
    const g = of(i) * 2, one = STEPS[n1][p1[i]], two = n2 ? STEPS[n2][p2[i]] : one, kc = swap ? two : one, ka = swap ? one : two, o = i * 4
    for (let c = 0; c < 4; c++) { const k = c < 3 ? kc : ka; out[o + c] = (end[c][g] * (64 - k) + end[c][g + 1] * k + 32) >> 6 }
    if (turn) { const t = out[o + 3]; out[o + 3] = out[o + turn - 1]; out[o + turn - 1] = t }
  }
}
/** The numbers come out as the sixteen bits of a half. */
export function bc6(b: Uint8Array, at: number, out: Uint16Array, signed: boolean) {
  const take = bits(b, at)
  let mode = take(2)
  if (mode > 1) mode += take(3) * 4
  const size = BC6[mode]
  if (!size) { for (let i = 0; i < 16; i++) { out.fill(0, i * 4, i * 4 + 3); out[i * 4 + 3] = 0x3c00 } return }
  const lay = LAY[mode], n = size[0], e = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], two = mode !== 3 && mode !== 7 && mode !== 11 && mode !== 15, mask = 2 ** n - 1
  for (let i = 0; i < lay.length; i += 4) e['rgb'.indexOf(lay[i])][+lay[i + 1]] += take(parseInt(lay[i + 2], 16)) * 2 ** parseInt(lay[i + 3], 16)
  const low = (v: number, k: number) => (v >= 2 ** (k - 1) ? v - 2 ** k : v)
  for (let c = 0; c < 3; c++) {
    const moved = mode !== 3 && mode !== 30
    if (signed) e[c][0] = low(e[c][0], n)
    for (let i = 1; i < (two ? 4 : 2); i++) { if (moved) { e[c][i] = (e[c][0] + low(e[c][i], size[c + 1])) & mask; if (signed) e[c][i] = low(e[c][i], n) } else if (signed) e[c][i] = low(e[c][i], n) }
    for (let i = 0; i < (two ? 4 : 2); i++) {
      const v = e[c][i]
      if (!signed) e[c][i] = n >= 15 || v === 0 ? v : v === mask ? 65535 : Math.floor((v * 65536 + 32768) / 2 ** n)
      else if (n < 16) { const a = Math.abs(v); e[c][i] = (v < 0 ? -1 : 1) * (a === 0 ? 0 : a >= 2 ** (n - 1) - 1 ? 32767 : Math.floor((a * 32768 + 16384) / 2 ** (n - 1))) }
    }
  }
  const group = two ? take(5) : 0, k = two ? 3 : 4
  for (let i = 0; i < 16; i++) {
    const g = two ? (TWO[group] >> i) & 1 : 0, t = STEPS[k][take(k - (i === (g ? A2[group] : 0) ? 1 : 0))]
    for (let c = 0; c < 3; c++) { const v = Math.floor((e[c][g * 2] * (64 - t) + e[c][g * 2 + 1] * t + 32) / 64); out[i * 4 + c] = signed ? (v < 0 ? 32768 + Math.floor((-v * 31) / 32) : Math.floor((v * 31) / 32)) : Math.floor((v * 31) / 64) }
    out[i * 4 + 3] = 0x3c00
  }
}

// ---- and back: always the plainest of their ways, one line of colors with sixteen steps

/** The two ends of the line that fits the points best, and how far along it each of them is. `n` numbers a point. */
export function line(p: ArrayLike<number>, n: number, many: number, skip?: (i: number) => boolean): [number[], number[]] {
  const mid = Array(n).fill(0), use: number[] = []
  for (let i = 0; i < many; i++) if (!skip?.(i)) { use.push(i); for (let c = 0; c < n; c++) mid[c] += p[i * n + c] }
  if (!use.length) return [mid, mid]
  for (let c = 0; c < n; c++) mid[c] /= use.length
  const m = Array.from({ length: n }, () => Array(n).fill(0))
  for (const i of use) for (let a = 0; a < n; a++) for (let b = a; b < n; b++) m[a][b] += (p[i * n + a] - mid[a]) * (p[i * n + b] - mid[b])
  for (let a = 0; a < n; a++) for (let b = 0; b < a; b++) m[a][b] = m[b][a]
  let big = 0
  for (let a = 1; a < n; a++) if (m[a][a] > m[big][big]) big = a
  let d = m[big].slice()
  for (let t = 0; t < 8; t++) { const q = m.map((r) => r.reduce((s, x, i) => s + x * d[i], 0)), l = Math.max(...q.map(Math.abs)); if (l < 1e-9) break; d = q.map((x) => x / l) }
  const l2 = d.reduce((s, x) => s + x * x, 0)
  if (l2 < 1e-12) return [mid.slice(), mid.slice()]
  let lo = Infinity, hi = -Infinity
  for (const i of use) { let t = 0; for (let c = 0; c < n; c++) t += (p[i * n + c] - mid[c]) * d[c]; t /= l2; if (t < lo) lo = t; if (t > hi) hi = t }
  return [mid.map((x, c) => x + d[c] * lo), mid.map((x, c) => x + d[c] * hi)]
}
function put(o: Uint8Array, at: number) {
  let i = at * 8
  return (v: number, n: number) => { for (let k = 0; k < n; k++, i++) if (Math.floor(v / 2 ** k) & 1) o[i >> 3] |= 1 << (i & 7) }
}
function places(p: ArrayLike<number>, n: number, a: number[], b: number[]): number[] {
  const d = a.map((x, c) => b[c] - x), l = d.reduce((s, x) => s + x * x, 0) || 1, out: number[] = []
  for (let i = 0; i < 16; i++) { let t = 0; for (let c = 0; c < n; c++) t += (p[i * n + c] - a[c]) * d[c]; t = (t / l) * 64; let k = 0; while (k < 15 && Math.abs(STEPS[4][k + 1] - t) < Math.abs(STEPS[4][k] - t)) k++; out.push(k) }
  return out
}
export function toBc7(p: Uint8Array, o: Uint8Array, at: number) {
  let [a, b] = line(p, 4, 16)
  // Seven bits and a last one that all four share. Solid and plain colors matter most, so 255 must be reached.
  const near = (q: number[]): [number[], number] => { let best: [number[], number] = [[], 0], e = Infinity; for (const k of [1, 0]) { const v = q.map((x) => Math.min(127, Math.max(0, Math.round((x - k) / 2)))), d = v.reduce((s, x, c) => s + (x * 2 + k - Math.min(255, Math.max(0, q[c]))) ** 2, 0) + (q[3] > 254.5 && !k ? 1e6 : 0); if (d < e) { e = d; best = [v, k] } } return best }
  let [x, pa] = near(a), [y, pb] = near(b); a = x.map((v) => v * 2 + pa); b = y.map((v) => v * 2 + pb)
  let w = places(p, 4, a, b)
  if (w[0] > 7) { [x, y] = [y, x]; [pa, pb] = [pb, pa]; w = w.map((k) => 15 - k) }
  const t = put(o, at); t(64, 7); for (let c = 0; c < 4; c++) { t(x[c], 7); t(y[c], 7) } t(pa, 1); t(pb, 1); w.forEach((k, i) => t(k, i ? 4 : 3))
}
/** `p`: three numbers a pixel, each the sixteen bits of a half that is not below zero. */
export function toBc6(p: Float64Array, o: Uint8Array, at: number, signed: boolean) {
  const top = signed ? 511 : 1023, scale = signed ? 32768 * 31 / 32 : 65536 * 31 / 64, small = (v: number) => Math.min(top, Math.max(0, Math.round((v / scale) * (top + 1) - 0.5))), back = (v: number) => (v === 0 ? 0 : v === top ? scale : ((v + 0.5) / (top + 1)) * scale)
  const [a, b] = line(p, 3, 16)
  let x = a.map(small), y = b.map(small), w = places(p, 3, x.map(back), y.map(back))
  if (w[0] > 7) { [x, y] = [y, x]; w = w.map((k) => 15 - k) }
  const t = put(o, at); t(3, 5); for (const q of [x, y]) for (const v of q) t(v, 10); w.forEach((k, i) => t(k, i ? 4 : 3))
}
