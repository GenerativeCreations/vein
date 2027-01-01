/** Brushes that work on the pixels of a picture, and the fill that makes something vanish. */
import { canvas, copyOf, ctxOf, soft, type Pixels } from './draw'
import { clamp } from './kit'

export type Brush = 'brush' | 'pencil' | 'heal' | 'clone' | 'blurs' | 'sharpens' | 'smudge' | 'dodge' | 'burn' | 'sponge' | 'redeye' | 'gradient' | 'drop'
export interface Stroke { to(x: number, y: number): void; end(): Pixels }
interface With { brush: Brush; r: number; hard: number; strength: number; color: string; from?: { dx: number; dy: number }; keep: Pixels | null; hide?: boolean }

/** A round brush, solid up to `hard` of its size and then fading out. */
const tips = new Map<string, Pixels>()
function tip(r: number, hard: number, color = '#000000'): Pixels {
  const key = [Math.round(r * 4), Math.round(hard * 20), color].join()
  let c = tips.get(key)
  if (c) return c
  const n = Math.max(2, Math.ceil(r * 2 + 2)), g = ctxOf((c = canvas(n, n))), f = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, Math.max(0.5, r)), solid = Math.min(hard, 1 - 1 / Math.max(2, r)), at = (a: number) => color + Math.round(a * 255).toString(16).padStart(2, '0')
  f.addColorStop(0, at(1)); f.addColorStop(solid, at(1))
  for (let i = 1; i <= 8; i++) f.addColorStop(solid + ((1 - solid) * i) / 8, at((Math.cos((i / 8) * Math.PI) + 1) / 2))
  g.fillStyle = f; g.fillRect(0, 0, n, n)
  if (tips.size > 40) tips.clear()
  tips.set(key, c)
  return c
}
const area = (c: Pixels, x: number, y: number, r: number) => { const x0 = clamp(Math.floor(x - r), 0, c.width), y0 = clamp(Math.floor(y - r), 0, c.height), x1 = clamp(Math.ceil(x + r), 0, c.width), y1 = clamp(Math.ceil(y + r), 0, c.height); return { x0, y0, w: x1 - x0, h: y1 - y0 } }

/**
 * One stroke. `src` stays as it is; the picture that comes out is a new one, shown while the stroke goes on.
 * `keep` holds the chosen area: outside of it nothing changes.
 */
export function begin(src: Pixels, x: number, y: number, o: With): { out: Pixels; stroke: Stroke } {
  const out = copyOf(src), g = ctxOf(out, true), whole = o.brush === 'pencil', step = whole ? 1 : Math.max(1, o.r / (o.brush === 'smudge' ? 6 : 4))
  // Brushes that paint gather the stroke first, so its strength does not add up where the dabs overlap.
  const paint = whole || o.brush === 'brush' || o.brush === 'clone' || o.brush === 'heal', layer = paint ? canvas(src.width, src.height) : null, lg = layer && ctxOf(layer)
  let held: Pixels | null = null, last: [number, number] = [x, y], box = [Infinity, Infinity, -Infinity, -Infinity]
  const show = (r: { x0: number; y0: number; w: number; h: number }) => {
    if (!layer || !r.w || !r.h) return
    const t = canvas(r.w, r.h), q = ctxOf(t)
    if (o.brush === 'clone') { q.drawImage(src, r.x0 + o.from!.dx, r.y0 + o.from!.dy, r.w, r.h, 0, 0, r.w, r.h); q.globalCompositeOperation = 'destination-in' }
    q.drawImage(layer, -r.x0, -r.y0)
    if (o.keep) { q.globalCompositeOperation = 'destination-in'; q.drawImage(o.keep, -r.x0, -r.y0) }
    g.globalCompositeOperation = 'copy'; g.save(); g.beginPath(); g.rect(r.x0, r.y0, r.w, r.h); g.clip(); g.drawImage(src, 0, 0); g.globalCompositeOperation = o.hide ? 'destination-out' : 'source-over'; g.globalAlpha = o.brush === 'heal' ? 0.45 : o.strength; g.drawImage(t, r.x0, r.y0); g.restore()
  }
  const dab = (x: number, y: number) => {
    // A pencil fills whole pixels, with no soft edge.
    if (whole) {
      const n = Math.max(1, Math.round(o.r * 2)), x0 = Math.floor(x - (n - 1) / 2), y0 = Math.floor(y - (n - 1) / 2), r = area(out, x0 + n / 2, y0 + n / 2, n / 2 + 1)
      box = [Math.min(box[0], r.x0), Math.min(box[1], r.y0), Math.max(box[2], r.x0 + r.w), Math.max(box[3], r.y0 + r.h)]
      lg!.fillStyle = o.color; lg!.fillRect(x0, y0, n, n); return r
    }
    const r = area(out, x, y, o.r + 1), c = tip(o.r, o.brush === 'heal' ? 0.9 : o.hard, o.brush === 'brush' ? o.color : o.brush === 'heal' ? '#3aa0ff' : '#000000'), half = c.width / 2
    box = [Math.min(box[0], r.x0), Math.min(box[1], r.y0), Math.max(box[2], r.x0 + r.w), Math.max(box[3], r.y0 + r.h)]
    if (!r.w || !r.h) return r
    if (lg) { lg.drawImage(c, x - half, y - half); return r }
    if (o.brush === 'smudge') {
      const n = Math.ceil(o.r * 2 + 2), pick = canvas(n, n), q = ctxOf(pick)
      if (held) {
        const t = canvas(n, n), tq = ctxOf(t)
        tq.drawImage(held, 0, 0); tq.globalCompositeOperation = 'destination-in'; tq.drawImage(tip(o.r, o.hard), 0, 0, n, n)
        if (o.keep) tq.drawImage(o.keep, -(x - n / 2), -(y - n / 2))
        g.globalAlpha = 0.35 + o.strength * 0.6; g.drawImage(t, x - n / 2, y - n / 2); g.globalAlpha = 1
      }
      q.drawImage(out, -(x - n / 2), -(y - n / 2)); held = pick
      return r
    }
    // The rest changes what is under the brush, a little more with each dab.
    const d = g.getImageData(r.x0, r.y0, r.w, r.h), p = d.data, m = ctxOf(c, true).getImageData(0, 0, c.width, c.height).data, k = o.keep ? ctxOf(o.keep, true).getImageData(r.x0, r.y0, r.w, r.h).data : null, f = o.strength * 0.22
    const b = o.brush === 'blurs' || o.brush === 'sharpens' ? new Uint8ClampedArray(p) : null
    if (b) soft(b, r.w, r.h, o.brush === 'blurs' ? Math.max(1, Math.round(o.r / 10)) : 1)
    for (let v = 0, i = 0; v < r.h; v++) for (let u = 0; u < r.w; u++, i += 4) {
      const mx = Math.round(u + r.x0 - x + half), my = Math.round(v + r.y0 - y + half), a = mx >= 0 && my >= 0 && mx < c.width && my < c.height ? (m[(my * c.width + mx) * 4 + 3] / 255) * (k ? k[i + 3] / 255 : 1) * f : 0
      if (!a) continue
      if (o.brush === 'blurs') for (let q = 0; q < 4; q++) p[i + q] += (b![i + q] - p[i + q]) * Math.min(1, a * 3)
      else if (o.brush === 'sharpens') for (let q = 0; q < 3; q++) p[i + q] += (p[i + q] - b![i + q]) * a * 2
      else if (o.brush === 'dodge') for (let q = 0; q < 3; q++) p[i + q] = 255 * (p[i + q] / 255) ** (1 - a * 0.7)
      else if (o.brush === 'burn') for (let q = 0; q < 3; q++) p[i + q] = 255 * (p[i + q] / 255) ** (1 + a * 0.7)
      else if (o.brush === 'sponge') { const l = p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114; for (let q = 0; q < 3; q++) p[i + q] += (l - p[i + q]) * Math.min(1, a * 1.5) }
      else if (o.brush === 'redeye') { const R = p[i], other = (p[i + 1] + p[i + 2]) / 2; if (R > other * 1.4 && R > 60) p[i] = R + (other * 0.9 - R) * Math.min(1, (a / f) * 1.2) }
    }
    g.putImageData(d, r.x0, r.y0)
    return r
  }
  const line = (x: number, y: number) => {
    const dx = x - last[0], dy = y - last[1], far = Math.hypot(dx, dy)
    let a = [Infinity, Infinity, -Infinity, -Infinity], n = Math.floor(far / step)
    for (let i = 1; i <= n; i++) { const r = dab(last[0] + (dx * i * step) / far, last[1] + (dy * i * step) / far); a = [Math.min(a[0], r.x0), Math.min(a[1], r.y0), Math.max(a[2], r.x0 + r.w), Math.max(a[3], r.y0 + r.h)] }
    if (n) { last = [last[0] + (dx * n * step) / far, last[1] + (dy * n * step) / far]; show({ x0: a[0], y0: a[1], w: a[2] - a[0], h: a[3] - a[1] }) }
  }
  show(dab(x, y))
  return { out, stroke: { to: line, end() {
    if (o.brush !== 'heal' || box[2] <= box[0]) return out
    if (o.keep) { lg!.globalCompositeOperation = 'destination-in'; lg!.drawImage(o.keep, 0, 0) }
    return mended(src, layer!, { x: box[0], y: box[1], w: box[2] - box[0], h: box[3] - box[1] })
  } } }
}

/**
 * Takes what is under the mask away and fills the gap from around it. Small places on a calm ground take one patch from
 * nearby, fitted to the edge; larger ones are put together from many small patches, coarse to fine.
 */
export function mended(src: Pixels, mask: Pixels, b: { x: number; y: number; w: number; h: number }): Pixels {
  const pad = Math.ceil(Math.max(24, Math.max(b.w, b.h) * 1.2)), x0 = clamp(Math.floor(b.x - pad), 0, src.width), y0 = clamp(Math.floor(b.y - pad), 0, src.height), w = clamp(Math.ceil(b.x + b.w + pad), 0, src.width) - x0, h = clamp(Math.ceil(b.y + b.h + pad), 0, src.height) - y0
  const out = copyOf(src), g = ctxOf(out), d = g.getImageData(x0, y0, w, h), m = ctxOf(mask).getImageData(x0, y0, w, h).data, hole = new Uint8Array(w * h)
  let any = 0
  for (let i = 0; i < hole.length; i++) if (m[i * 4 + 3] > 20) { hole[i] = 1; any++ }
  if (!any || any === hole.length) return out
  // The picture in steps of half the size.
  const levels: { w: number; h: number; p: Float32Array; hole: Uint8Array }[] = [{ w, h, p: Float32Array.from(d.data), hole }]
  while (Math.min(levels.at(-1)!.w, levels.at(-1)!.h) > 24 && levels.length < 9) {
    const a = levels.at(-1)!, W = a.w >> 1, H = a.h >> 1, p = new Float32Array(W * H * 4), q = new Uint8Array(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let n = 0
      const o = (y * W + x) * 4
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const i = (y * 2 + v) * a.w + x * 2 + u; if (a.hole[i]) continue; n++; for (let c = 0; c < 4; c++) p[o + c] += a.p[i * 4 + c] }
      if (n) for (let c = 0; c < 4; c++) p[o + c] /= n; else q[y * W + x] = 1
    }
    levels.push({ w: W, h: H, p, hole: q })
    if (!q.includes(1)) break
  }
  let field: Int32Array | null = null, fw = 0, fh = 0, seed = 7
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff), R = 3
  for (let L = levels.length - 1; L >= 0; L--) {
    const { w: W, h: H, p, hole: q } = levels[L], todo: number[] = [], good: number[] = []
    // A patch may be taken only where it is whole.
    const sum = new Int32Array((W + 1) * (H + 1))
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) sum[(y + 1) * (W + 1) + x + 1] = q[y * W + x] + sum[y * (W + 1) + x + 1] + sum[(y + 1) * (W + 1) + x] - sum[y * (W + 1) + x]
    const holes = (x: number, y: number) => { const a = Math.max(0, x - R), b = Math.max(0, y - R), c = Math.min(W, x + R + 1), e = Math.min(H, y + R + 1); return sum[e * (W + 1) + c] - sum[b * (W + 1) + c] - sum[e * (W + 1) + a] + sum[b * (W + 1) + a] }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const n = holes(x, y); if (n) todo.push(y * W + x); else if (x >= R && y >= R && x < W - R && y < H - R) good.push(y * W + x) }
    if (!todo.length) { continue }
    if (!good.length) { if (L) continue; return out }
    const ok = new Uint8Array(W * H); for (const i of good) ok[i] = 1
    const nn = new Int32Array(W * H).fill(-1)
    for (const i of todo) {
      const x = i % W, y = (i - x) / W
      let j = -1
      if (field) { const u = Math.min(fw - 1, x >> 1), v = Math.min(fh - 1, y >> 1), f = field[v * fw + u]; if (f >= 0) { const X = (f % fw) * 2 + (x & 1), Y = Math.floor(f / fw) * 2 + (y & 1); if (X < W && Y < H && ok[Y * W + X]) j = Y * W + X } }
      nn[i] = j >= 0 ? j : good[Math.floor(rnd() * good.length) % good.length]
    }
    if (!field) {
      // The first guess is a smooth blend from the edges.
      const left = new Uint8Array(q)
      for (let again = true; again;) { again = false; const next: [number, number[]][] = []; for (const i of todo) if (left[i]) { const x = i % W, y = (i - x) / W, s = [0, 0, 0, 0]; let n = 0; for (const [u, v] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const X = x + u, Y = y + v; if (X >= 0 && Y >= 0 && X < W && Y < H && !left[Y * W + X]) { n++; for (let c = 0; c < 4; c++) s[c] += p[(Y * W + X) * 4 + c] } } if (n) next.push([i, s.map((z) => z / n)]) } for (const [i, s] of next) { left[i] = 0; again = true; for (let c = 0; c < 4; c++) p[i * 4 + c] = s[c] } }
    }
    const cost = (i: number, j: number, best: number) => {
      const x = i % W, y = (i - x) / W, X = j % W, Y = (j - X) / W
      let s = 0
      for (let v = -R; v <= R; v++) { if (y + v < 0 || y + v >= H) continue; for (let u = -R; u <= R; u++) { if (x + u < 0 || x + u >= W) continue; const a = ((y + v) * W + x + u) * 4, b = ((Y + v) * W + X + u) * 4, r = p[a] - p[b], g = p[a + 1] - p[b + 1], e = p[a + 2] - p[b + 2]; s += (r * r + g * g + e * e) * (q[a / 4] ? 1 : 3) } if (s > best) return s }
      return s
    }
    const vote = () => {
      const s = new Float32Array(W * H * 4), n = new Float32Array(W * H)
      for (const i of todo) { const x = i % W, y = (i - x) / W, j = nn[i], X = j % W, Y = (j - X) / W, k = 1 / (1 + cost(i, j, Infinity) / 4000); for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) { const a = x + u, b = y + v; if (a < 0 || b < 0 || a >= W || b >= H || !q[b * W + a]) continue; const o = b * W + a, z = ((Y + v) * W + X + u) * 4, f = k * k; n[o] += f; for (let c = 0; c < 4; c++) s[o * 4 + c] += p[z + c] * f } }
      for (let i = 0; i < n.length; i++) if (n[i]) for (let c = 0; c < 4; c++) p[i * 4 + c] = s[i * 4 + c] / n[i]
    }
    if (field) vote()
    const rounds = L === 0 ? (todo.length > 300000 ? 0 : todo.length > 60000 ? 1 : 2) : L === 1 ? 3 : 6
    for (let t = 0; t < rounds; t++) {
      const back = t % 2 === 1, side = back ? 1 : -1, n = todo.length
      for (let z = 0; z < n; z++) {
        const i = todo[back ? n - 1 - z : z], x = i % W, y = (i - x) / W
        let best = nn[i], c = cost(i, best, Infinity)
        const test = (j: number) => { if (j >= 0 && j < W * H && ok[j] && j !== best) { const k = cost(i, j, c); if (k < c) { c = k; best = j } } }
        if (x + side >= 0 && x + side < W && nn[i + side] >= 0) test(nn[i + side] - side)
        if (y + side >= 0 && y + side < H && nn[i + side * W] >= 0) test(nn[i + side * W] - side * W)
        for (let r = Math.max(W, H); r >= 1; r /= 2) { const X = (best % W) + Math.round((rnd() * 2 - 1) * r), Y = Math.floor(best / W) + Math.round((rnd() * 2 - 1) * r); if (X >= 0 && Y >= 0 && X < W && Y < H) test(Y * W + X) }
        nn[i] = best
      }
      vote()
    }
    // Averages lose the grain. In the end each place takes the middle of its best patch as it is.
    if (!L) for (const i of todo) if (q[i]) for (let c = 0; c < 4; c++) p[i * 4 + c] = p[nn[i] * 4 + c]
    field = nn; fw = W; fh = H
  }
  const p = levels[0].p
  light(p, d.data, hole, w, h)
  seam(p, d.data, hole, w, h)
  for (let i = 0; i < hole.length; i++) if (hole[i]) for (let c = 0; c < 4; c++) d.data[i * 4 + c] = p[i * 4 + c]
  g.putImageData(d, x0, y0)
  return out
}
/** Patches come from places a little lighter or darker. In the large, the filling gets the light of what lies around it. */
function light(p: Float32Array, d: Uint8ClampedArray, hole: Uint8Array, w: number, h: number) {
  const s = Math.max(1, Math.ceil(Math.max(w, h) / 48)), W = Math.ceil(w / s), H = Math.ceil(h / s), around = new Float32Array(W * H * 3), mine = new Float32Array(W * H * 3), n = new Float32Array(W * H), m = new Float32Array(W * H)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, o = Math.floor(y / s) * W + Math.floor(x / s), [a, b, z] = hole[i] ? [mine, m, p] as const : [around, n, d] as const; b[o]++; for (let c = 0; c < 3; c++) a[o * 3 + c] += z[i * 4 + c] }
  for (let i = 0; i < n.length; i++) for (let c = 0; c < 3; c++) { if (n[i]) around[i * 3 + c] /= n[i]; if (m[i]) mine[i * 3 + c] /= m[i] }
  // Whole cells inside the gap get what a smooth surface over it would have there.
  const inner: number[] = []
  for (let i = 0; i < n.length; i++) if (n[i] < (s * s) / 3 && m[i]) inner.push(i)
  let first = true
  for (let t = 0; t < 400; t++) { for (const i of t % 2 ? inner.toReversed() : inner) { const x = i % W; for (let c = 0; c < 3; c++) { let a = 0, k = 0; for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n.length && (!first || n[j] || m[j] === 0 || j < i)) { a += around[j * 3 + c]; k++ } if (k) around[i * 3 + c] = a / k } } first = false }
  const lift = new Float32Array(W * H * 3)
  for (let i = 0; i < n.length; i++) if (m[i]) for (let c = 0; c < 3; c++) { const v = around[i * 3 + c] - mine[i * 3 + c]; lift[i * 3 + c] = v * Math.max(0, 1 - Math.abs(v) / 70) }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!hole[i]) continue; const u = clamp(x / s - 0.5, 0, W - 1), v = clamp(y / s - 0.5, 0, H - 1), X = Math.min(W - 1, Math.floor(u)), Y = Math.min(H - 1, Math.floor(v)), a = u - X, b = v - Y; for (let c = 0; c < 3; c++) { let q = 0, k = 0; for (const [dx, dy, f] of [[0, 0, (1 - a) * (1 - b)], [1, 0, a * (1 - b)], [0, 1, (1 - a) * b], [1, 1, a * b]]) { const j = Math.min(H - 1, Y + dy) * W + Math.min(W - 1, X + dx); if (m[j]) { q += lift[j * 3 + c] * f; k += f } } p[i * 4 + c] += k ? q / k : 0 } }
}
/** Lifts or lowers the filling until it meets the picture at the edge without a step. */
function seam(p: Float32Array, d: Uint8ClampedArray, hole: Uint8Array, w: number, h: number): boolean {
  const e = new Float32Array(w * h * 3), known = new Uint8Array(w * h)
  let any = false
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x
    if (hole[i]) continue
    let n = 0
    for (const j of [i - 1, i + 1, i - w, i + w]) if (hole[j]) { n++; for (let c = 0; c < 3; c++) e[i * 3 + c] += d[i * 4 + c] - p[j * 4 + c] }
    if (n) { known[i] = 1; any = true; for (let c = 0; c < 3; c++) e[i * 3 + c] = clamp(e[i * 3 + c] / n, -24, 24) }
  }
  if (!any) return false
  for (let t = 0; t < 60; t++) for (let k = 0; k < w * h; k++) { const i = t % 2 ? w * h - 1 - k : k; if (!hole[i]) continue; const x = i % w; if (!x || x === w - 1 || i < w || i >= w * (h - 1)) continue; for (let c = 0; c < 3; c++) { let s = 0, n = 0; for (const j of [i - 1, i + 1, i - w, i + w]) if (hole[j] || known[j]) { s += e[j * 3 + c]; n++ } e[i * 3 + c] = n ? s / n : 0 } }
  for (let i = 0; i < hole.length; i++) if (hole[i]) for (let c = 0; c < 3; c++) p[i * 4 + c] += e[i * 3 + c]
  return true
}

/** Effects that change a whole picture, by name, with the slider each has. */
export const FILTERS: [string, string, string, number, number, number, (p: Uint8ClampedArray, w: number, h: number, v: number) => void][] = [
  ['blur', 'Soft blur', 'Radius in pixels', 1, 200, 6, (p, w, h, v) => soft(p, w, h, Math.max(1, Math.round(v / 1.6)))],
  ['motion', 'Motion blur', 'Length in pixels', 2, 200, 20, (p, w, h, v) => { const s = new Uint8ClampedArray(p), r = Math.round(v / 2); for (let y = 0; y < h; y++) for (let c = 0; c < 4; c++) { const o = y * w * 4 + c; let sum = 0; for (let x = -r; x <= r; x++) sum += s[o + clamp(x, 0, w - 1) * 4]; for (let x = 0; x < w; x++) { p[o + x * 4] = sum / (2 * r + 1); sum += s[o + Math.min(w - 1, x + r + 1) * 4] - s[o + Math.max(0, x - r) * 4] } } }],
  ['unsharp', 'Unsharp mask', 'Strength in percent', 10, 400, 100, (p, w, h, v) => { const b = new Uint8ClampedArray(p); soft(b, w, h, 2); for (let i = 0; i < p.length; i++) if (i % 4 !== 3) p[i] += ((p[i] - b[i]) * v) / 100 }],
  ['clarity', 'Clarity', 'Strength in percent', 5, 100, 35, (p, w, h, v) => { const b = new Uint8ClampedArray(p); soft(b, w, h, Math.max(4, Math.round(Math.min(w, h) / 40))); for (let i = 0; i < p.length; i += 4) { const l = p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11, d = ((l - (b[i] * 0.3 + b[i + 1] * 0.59 + b[i + 2] * 0.11)) * v * (1 - Math.abs(l / 127.5 - 1))) / 70; p[i] += d; p[i + 1] += d; p[i + 2] += d } }],
  ['noise', 'Add grain', 'Strength in percent', 1, 100, 12, (p, _w, _h, v) => { for (let i = 0; i < p.length; i += 4) { const n = (Math.random() + Math.random() + Math.random() - 1.5) * v * 1.7; p[i] += n; p[i + 1] += n; p[i + 2] += n } }],
  ['calm', 'Reduce noise', 'Radius in pixels', 1, 8, 2, (p, w, h, v) => {
    // Neighbors count the more, the more they look alike, so edges stay.
    const s = new Uint8ClampedArray(p), r = Math.round(v), T = Float32Array.from({ length: 766 }, (_, i) => Math.exp(-((i / 60) ** 2)))
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; let a = 0, b = 0, c = 0, n = 0; for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r); v++) for (let u = Math.max(0, x - r); u <= Math.min(w - 1, x + r); u++) { const j = (v * w + u) * 4, k = T[Math.abs(s[i] - s[j]) + Math.abs(s[i + 1] - s[j + 1]) + Math.abs(s[i + 2] - s[j + 2])]; a += s[j] * k; b += s[j + 1] * k; c += s[j + 2] * k; n += k } p[i] = a / n; p[i + 1] = b / n; p[i + 2] = c / n }
  }],
  ['dust', 'Dust and scratches', 'Radius in pixels', 1, 6, 2, (p, w, h, v) => { const s = new Uint8ClampedArray(p), r = Math.round(v), l: number[] = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { l.length = 0; for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r); v++) for (let u = Math.max(0, x - r); u <= Math.min(w - 1, x + r); u++) l.push(s[(v * w + u) * 4 + c]); l.sort((a, b) => a - b); p[(y * w + x) * 4 + c] = l[l.length >> 1] } }],
  ['pixels', 'Pixelate', 'Block in pixels', 2, 100, 12, (p, w, h, v) => { const n = Math.round(v); for (let y = 0; y < h; y += n) for (let x = 0; x < w; x += n) { const s = [0, 0, 0, 0], X = Math.min(w, x + n), Y = Math.min(h, y + n), k = (X - x) * (Y - y); for (let b = y; b < Y; b++) for (let a = x; a < X; a++) for (let c = 0; c < 4; c++) s[c] += p[(b * w + a) * 4 + c]; for (let b = y; b < Y; b++) for (let a = x; a < X; a++) for (let c = 0; c < 4; c++) p[(b * w + a) * 4 + c] = s[c] / k } }],
  ['vignette', 'Dark corners', 'Strength in percent', 5, 100, 45, (p, w, h, v) => { for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const d = ((x / w - 0.5) ** 2 + (y / h - 0.5) ** 2) * 2, k = 1 - (v / 100) * clamp((d - 0.15) / 0.85, 0, 1) ** 1.2; p[i] *= k; p[i + 1] *= k; p[i + 2] *= k } }],
  ['highpass', 'High pass', 'Radius in pixels', 1, 100, 6, (p, w, h, v) => { const b = new Uint8ClampedArray(p); soft(b, w, h, Math.max(1, Math.round(v / 1.6))); for (let i = 0; i < p.length; i++) if (i % 4 !== 3) p[i] = 128 + p[i] - b[i] }],
  ['emboss', 'Emboss', 'Strength in percent', 20, 300, 100, (p, w, h, v) => { const s = new Uint8ClampedArray(p), L = (x: number, y: number) => { const i = (clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)) * 4; return s[i] * 0.3 + s[i + 1] * 0.59 + s[i + 2] * 0.11 }; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) p[i] = p[i + 1] = p[i + 2] = 128 + ((L(x + 1, y + 1) - L(x - 1, y - 1)) * v) / 100 }],
  ['edges', 'Find edges', 'Strength in percent', 20, 300, 100, (p, w, h, v) => { const s = new Uint8ClampedArray(p); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) for (let c = 0; c < 3; c++) { const a = (u: number, t: number) => s[(clamp(y + t, 0, h - 1) * w + clamp(x + u, 0, w - 1)) * 4 + c]; p[i + c] = 255 - (Math.hypot(a(1, 0) - a(-1, 0), a(0, 1) - a(0, -1)) * v) / 100 } }],
]
