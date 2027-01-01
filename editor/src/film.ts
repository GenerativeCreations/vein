/** Moving pictures: frames that lie on top of each other, and what changes from one to the next. */
import type { Scan } from './scan'

/** One frame as a file has it: a piece of the picture, and what happens to it before the next one comes. */
export interface Shot {
  x: number; y: number; w: number; h: number; wait: number
  leave: 'stay' | 'clear' | 'back'
  /** See-through parts show what was there before. */
  over: boolean
  open(): Uint8ClampedArray | Promise<Uint8ClampedArray>
}
/** Every frame as it is seen, one after the other or from anywhere. */
export function filmOf(W: number, H: number, shots: Shot[]): Pick<Scan, 'what' | 'list'> & { open(i: number): Promise<Uint8ClampedArray> } {
  if (W * H > 150e6) throw new Error('This picture is larger than Vein can edit. The limit is 150 megapixels.')
  let at = -1, under = new Uint8ClampedArray(W * H * 4), last = under, lane: Promise<unknown> = Promise.resolve()
  const step = async (i: number) => {
    const s = shots[i], p = await s.open(), o = under.slice()
    for (let y = Math.max(0, -s.y); y < s.h && s.y + y < H; y++) for (let x = Math.max(0, -s.x); x < s.w && s.x + x < W; x++) {
      const q = (y * s.w + x) * 4, t = ((s.y + y) * W + s.x + x) * 4, a = p[q + 3]
      if (!s.over || a === 255 || !o[t + 3]) { if (s.over && !a) continue; o[t] = p[q]; o[t + 1] = p[q + 1]; o[t + 2] = p[q + 2]; o[t + 3] = a; continue }
      if (!a) continue
      const b = o[t + 3], u = a * 255, v = (255 - a) * b, n = u + v
      for (let c = 0; c < 3; c++) o[t + c] = (u * p[q + c] + v * o[t + c]) / n
      o[t + 3] = n / 255
    }
    last = o; at = i
    // What the next one is laid on.
    if (s.leave === 'stay') under = o
    else if (s.leave === 'clear') { under = o.slice(); for (let y = Math.max(0, s.y); y < Math.min(H, s.y + s.h); y++) under.fill(0, (y * W + Math.max(0, s.x)) * 4, (y * W + Math.min(W, s.x + s.w)) * 4) }
  }
  const open = async (i: number) => { if (i < at) { at = -1; under = new Uint8ClampedArray(W * H * 4) } while (at < i) await step(at + 1); return last.slice() }
  return { what: 'Frame', list: shots.map((s, i) => ({ w: W, h: H, name: `Frame ${i + 1}`, wait: s.wait })), open: (i) => { const r = lane.then(() => open(i)); lane = r.catch(() => 0); return r } }
}
/** The smallest box that holds everything that differs. Nothing at all is one pixel. */
export function changes(a: Uint8ClampedArray, b: Uint8ClampedArray, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const p = new Uint32Array(a.buffer, a.byteOffset, w * h), q = new Uint32Array(b.buffer, b.byteOffset, w * h)
  let x0 = w, x1 = -1, y0 = -1, y1 = -1
  for (let y = 0; y < h; y++) { const r = y * w; let l = 0; while (l < w && p[r + l] === q[r + l]) l++; if (l === w) continue; let z = w - 1; while (p[r + z] === q[r + z]) z--; if (y0 < 0) y0 = y; y1 = y; if (l < x0) x0 = l; if (z > x1) x1 = z }
  return y0 < 0 ? { x: 0, y: 0, w: 1, h: 1 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}
