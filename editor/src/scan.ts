/** Pictures whose files browsers do not know, as pages that can be read, changed and written back: what every kind of them shares. */
import type { Bytes } from './kit'

/** A page on its way back into its file. Pixels that look as they did can go back exactly as the file had them. */
export interface Sheet {
  /** Which page of the file it was, and whether nothing in it changed. */
  from?: number; same: boolean
  w: number; h: number
  rgba(): Uint8ClampedArray
  /** Of a frame: how long it shows, in thousandths of a second. */
  wait?: number
  /** For every pixel, where it was on the page of the file, or -1 for a new one. */
  spot(): Int32Array | null
  /** 1 for every pixel whose color is still the one of its old place. */
  kept(): Uint8Array | null
}
export interface Scan {
  kind: string
  what: 'Page' | 'Size' | 'Frame'
  list: { w: number; h: number; name: string; wait?: number }[]
  /** How often a moving picture plays; 0 is without end. */
  loops?: number
  open(i: number): Uint8ClampedArray | Promise<Uint8ClampedArray>
  write(list: Sheet[], loops?: number): Bytes | Promise<Bytes>
  /** It can hold nothing see-through. */
  solid?: boolean
  /** What the file has and a changed copy will not. Said before the first change. */
  loses?: string
  /** The largest side a page may have. */
  most?: number
  /** The file itself cannot be written. What changes goes into a new one of this kind beside it. */
  to?: string
  /** The JPEG the picture came out of, with what the camera noted. */
  from?: Bytes
  /** Said at the foot of the window. */
  note?(i: number): string
}

export const gray = (c: Uint8ClampedArray, p: number) => c[p] === c[p + 1] && c[p] === c[p + 2]
/** What the changed pixels of a page need: color at all, more than black and white, see-through ones. */
export function needs(s: Sheet): { color: boolean; tones: boolean; clear: boolean } {
  const c = s.rgba(), k = s.kept()
  let color = false, tones = false, clear = false
  for (let i = 0, p = 0; p < c.length; i++, p += 4) {
    if (c[p + 3] < 255) clear = true
    if (k?.[i]) continue
    if (!gray(c, p)) color = tones = true
    else if (c[p] !== 0 && c[p] !== 255) tones = true
  }
  return { color, tones, clear }
}
/** Whether the grays among the changed pixels are only the soft edges of black and white things, which a page of two colors does without. */
export function edges(s: Sheet): boolean {
  const c = s.rgba(), k = s.kept()
  let soft = 0, all = 0
  for (let i = 0, p = 0; p < c.length; i++, p += 4) if (!k?.[i]) { all++; if (c[p] !== 0 && c[p] !== 255) soft++ }
  return !!k && soft * 2 < all
}
/** Colors a file has in a table: the place of each, or null when one of the new ones is not in it. */
export function places(s: Sheet, old: (at: number) => number, table: (i: number) => [number, number, number, number], n: number): Uint8Array | null {
  const c = s.rgba(), k = s.kept(), at = s.spot(), of = new Map<number, number>(), out = new Uint8Array(s.w * s.h)
  for (let i = n - 1; i >= 0; i--) { const [r, g, b, a] = table(i); of.set(((r << 24) | (g << 16) | (b << 8) | a) >>> 0, i) }
  for (let i = 0, p = 0; p < c.length; i++, p += 4) {
    const v = k?.[i] ? old(at![i]) : of.get(((c[p] << 24) | (c[p + 1] << 16) | (c[p + 2] << 8) | c[p + 3]) >>> 0)
    if (v === undefined) return null
    out[i] = v
  }
  return out
}
export const glue = (parts: Uint8Array[]): Bytes => { const o = new Uint8Array(parts.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of parts) { o.set(x, i); i += x.length } return o }
/** A browser rounds colors that are partly see-through. Those nobody touched go back as they were. */
export function exact(s: Sheet, old: Uint8ClampedArray | null): Uint8ClampedArray {
  if (s.same && old) return old
  const c = s.rgba(), k = old && s.kept(), at = s.spot()
  if (!k) return c
  const a = new Uint32Array(c.slice().buffer), b = new Uint32Array(old.buffer, old.byteOffset, old.length >> 2)
  for (let i = 0; i < k.length; i++) if (k[i]) a[i] = b[at![i]]
  return new Uint8ClampedArray(a.buffer)
}
const through = async (b: Uint8Array, s: { readable: ReadableStream; writable: WritableStream }) => new Uint8Array(await new Response(new Blob([b as Bytes]).stream().pipeThrough(s as ReadableWritablePair)).arrayBuffer())
/** The browser's own, which is many times faster than a script. */
export const squash = (b: Uint8Array) => through(b, new CompressionStream('deflate'))
export const unsquash = (b: Uint8Array) => through(b, new DecompressionStream('deflate'))
