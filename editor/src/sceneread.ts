/**
 * Models of other kinds become a scene here: OBJ, STL, PLY and FBX. The first three can also take their places back:
 * where somebody only moved, turned, sized or deleted things, the old file is written again with just those numbers changed.
 */
import { LoadingManager, Matrix3, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3, type Material, type Object3D } from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { extOf, type Bytes } from './kit'
import { add, addBytes, addMesh, besides, empty, idOf, isGlb, isHidden, nameOf, pictureType, readGlb, readGltf, rootsOf, setRoots, walk, DATA, type Doc, type Gltf, type GMaterial, type GNode, type Shape } from './scenedoc'

/** The way back into the old file. `fits`: what changed is something such a file can say, as far as a quick look tells. `write` knows for sure, and answers null when it is not. */
export interface Back { fits(g: Gltf): boolean; write(g: Gltf): Bytes | null }
export interface Opened { doc: Doc; back: Back | null; files: Map<string, Uint8Array>; missing: string[]; note?: string }
export type Beside = (names: string[]) => Promise<Map<string, Uint8Array>>
export const MODELS = 'glb gltf vrm obj stl ply fbx blend'

export async function openScene(name: string, b: Bytes, beside: Beside): Promise<Opened> {
  const e = extOf(name), none = new Map<string, Uint8Array>()
  if (isGlb(b) || e === 'gltf') {
    const doc = isGlb(b) ? readGlb(b) : readGltf(b), want = besides(doc.g), files = want.length ? await beside(want.map(nameOf)) : none
    for (const x of doc.g.buffers ?? []) if (x.uri && !x[DATA]) { const d = files.get(nameOf(x.uri)); if (!d) throw new Error(`The shapes of this model are in ${nameOf(x.uri)}, which is not beside it.`); x[DATA] = d }
    return { doc, back: null, files, missing: want.map(nameOf).filter((n) => !files.has(n)) }
  }
  if (e === 'obj') return obj(b, beside)
  if (e === 'stl') return { ...stl(name, b), files: none, missing: [] }
  if (e === 'ply') return { ...ply(name, b), files: none, missing: [] }
  if (e === 'fbx') return fbx(b, beside)
  throw new Error(e === 'blend' ? 'This Blender file has no meshes Vein can read.' : 'This kind of 3D file cannot be edited in Vein yet.')
}

// ---- bytes

/** An array of numbers that grows. */
class Pile<T extends Float32Array | Int32Array | Uint32Array> {
  n = 0
  constructor(public a: T) {}
  push(v: number) { if (this.n === this.a.length) { const b = new (this.a.constructor as new (n: number) => T)(this.n * 2); b.set(this.a as never); this.a = b } this.a[this.n++] = v }
  done(): T { return this.a.slice(0, this.n) as T }
}
const f32 = () => new Pile(new Float32Array(1024)), i32 = () => new Pile(new Int32Array(1024)), u32 = () => new Pile(new Uint32Array(1024))
class Out {
  a: Uint8Array; n = 0
  constructor(size: number) { this.a = new Uint8Array(size + 1024) }
  room(k: number) { if (this.n + k > this.a.length) { const b = new Uint8Array(Math.max(this.a.length * 1.5, this.n + k)); b.set(this.a); this.a = b } }
  bytes(b: Uint8Array, from: number, to: number) { this.room(to - from); this.a.set(b.subarray(from, to), this.n); this.n += to - from }
  text(s: string) { this.room(s.length * 3); let plain = true; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c > 127) { plain = false; break } this.a[this.n + i] = c } this.n += plain ? s.length : new TextEncoder().encodeInto(s, this.a.subarray(this.n)).written }
  done() { return this.a.slice(0, this.n) as Bytes }
}
const TEN = Array.from({ length: 23 }, (_, i) => 10 ** i)
/** Reads words and numbers of a line without making a string of each. */
class Line {
  at = 0
  constructor(public b: Uint8Array, public end = 0) {}
  gap() { while (this.at < this.end && this.b[this.at] <= 32) this.at++; return this.at < this.end }
  skip() { while (this.at < this.end && this.b[this.at] > 32) this.at++ }
  word() { this.gap(); const from = this.at; this.skip(); return String.fromCharCode(...this.b.subarray(from, Math.min(this.at, from + 200))) }
  rest() { this.gap(); let to = this.end; while (to > this.at && this.b[to - 1] <= 32) to--; return new TextDecoder().decode(this.b.subarray(this.at, to)) }
  number(): number {
    this.gap(); const b = this.b, from = this.at; let i = from, less = false, v = 0, digits = 0, drop = 0
    if (b[i] === 45) { less = true; i++ } else if (b[i] === 43) i++
    for (; i < this.end && b[i] >= 48 && b[i] <= 57; i++) { v = v * 10 + b[i] - 48; digits++ }
    if (b[i] === 46) for (i++; i < this.end && b[i] >= 48 && b[i] <= 57; i++) { v = v * 10 + b[i] - 48; digits++; drop++ }
    // Long numbers and powers go the slow way, which is exact.
    if (digits > 15 || digits === 0 || drop > 22 || (i < this.end && b[i] > 32)) { this.skip(); const n = parseFloat(String.fromCharCode(...b.subarray(from, this.at))); return Number.isFinite(n) ? n : 0 }
    this.at = i; v /= TEN[drop]
    return less ? -v : v
  }
  /** How many digits stand behind the point of the number that comes next. */
  places() { this.gap(); let i = this.at; while (i < this.end && b10(this.b[i])) i++; if (this.b[i] !== 46) return 0; let n = 0; for (i++; i < this.end && b10(this.b[i]); i++) n++; return n }
}
const b10 = (c: number) => (c >= 48 && c <= 57) || c === 45 || c === 43
function lines(b: Uint8Array, from: number, each: (from: number, to: number) => boolean | void) { for (let at = from; at < b.length;) { let to = b.indexOf(10, at); to = to < 0 ? b.length : to + 1; if (each(at, to)) return; at = to } }
const digits = (v: number, n: number, least: number) => { let s = v.toFixed(n); if (n > least) { let to = s.length; while (to > s.length - (n - least) && s[to - 1] === '0') to--; s = s.slice(0, to) } return Object.is(parseFloat(s), -0) ? s.slice(1) : s }
/** Three numbers with at least so many places, and more when they are small, so that nine digits of the largest count. */
const trio = (l: number[], least: number) => { const big = Math.max(...l.map(Math.abs)), n = Math.min(20, Math.max(least, big ? 8 - Math.floor(Math.log10(big)) : 0)); return l.map((v) => digits(v, n, least)) }
/** The same file with lines that go on in the next one made into one line, or the file itself. */
function unbroken(b: Bytes): Bytes {
  let out: Bytes | null = null
  for (let i = b.indexOf(92); i >= 0; i = b.indexOf(92, i + 1)) { const n = b[i + 1] === 10 ? 2 : b[i + 1] === 13 && b[i + 2] === 10 ? 3 : 0; if (!n) continue; let from = b.lastIndexOf(10, i) + 1; while (b[from] <= 32) from++; if (b[from] !== 35) (out ??= b.slice() as Bytes).fill(32, i, i + n) }
  return out ?? b
}

// ---- places

export function matrixOf(n: GNode): Matrix4 {
  if (n.matrix) return new Matrix4().fromArray(n.matrix)
  return new Matrix4().compose(new Vector3(...(n.translation ?? [0, 0, 0])), new Quaternion(...(n.rotation ?? [0, 0, 0, 1])), new Vector3(...(n.scale ?? [1, 1, 1])))
}
export function worlds(g: Gltf): Map<number, Matrix4> { const m = new Map<number, Matrix4>(); walk(g, (i, up) => m.set(i, up < 0 ? matrixOf(g.nodes![i]) : m.get(up)!.clone().multiply(matrixOf(g.nodes![i])))); return m }

/** What happened to each thing of the old file: gone, or moved by a matrix in the file's own space, or nothing. `null` when something else changed too. */
function moved(was: Gltf, g: Gltf, things: number[], names: boolean, space?: Matrix4): Map<number, { gone?: boolean; by?: Matrix4; name?: string }> | null {
  for (const k of ['meshes', 'materials', 'images', 'textures', 'extensions', 'animations'] as const) if (was[k] !== g[k]) return null
  if (was.nodes!.length !== g.nodes!.length || was.scenes![0].extras !== g.scenes![0].extras) return null
  const a = worlds(was), b = worlds(g), out = new Map<number, { gone?: boolean; by?: Matrix4; name?: string }>()
  for (const [i, n] of g.nodes!.entries()) { const o = was.nodes![i]; if (idOf(o) !== idOf(n) || o.mesh !== n.mesh || (o.name !== n.name && !(names && things.includes(i))) || (b.has(i) && isHidden(n))) return null }
  for (const i of things) {
    const to = b.get(i); if (!to) { out.set(i, { gone: true }); continue }
    const by = to.clone().multiply(a.get(i)!.clone().invert()); if (space) by.premultiply(space.clone().invert()).multiply(space)
    if (by.determinant() <= 0) return null // inside out, which needs its corners in another order
    const still = by.elements.every((v, k) => Math.abs(v - (k % 5 ? 0 : 1)) < (k > 11 && k < 15 ? 1e-9 : 1e-7)), n = g.nodes![i].name
    out.set(i, { ...(!still && { by }), ...(n !== was.nodes![i].name && { name: n }) })
  }
  return [...out.values()].every((v) => v.gone) ? null : out
}
/** Moves a thing's corners so its own middle, at the foot, is where it is held. */
function foot(at: Float32Array[]): number[] {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const a of at) for (let i = 0; i < a.length; i++) { const k = i % 3; if (a[i] < lo[k]) lo[k] = a[i]; if (a[i] > hi[k]) hi[k] = a[i] }
  return lo[0] <= hi[0] ? [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] : [0, 0, 0]
}
function shift(a: Float32Array, c: number[]) { for (let i = 0; i < a.length; i++) a[i] -= c[i % 3] }
const doc = (g: Gltf, raw: Bytes): Doc => ({ g, raw, more: [] })

// ---- OBJ

/** Calls for each line of the file with the thing it belongs to. Files that name objects are split by those, others by their groups. */
function things(b: Uint8Array) {
  let objects = false
  lines(b, 0, (at) => (objects = b[at] === 111 && b[at + 1] <= 32))
  const mark = objects ? 111 : 103, ids = new Map<string, number>()
  return { ids, mark, name: (l: Line) => { l.at++; const n = l.rest() || 'Object'; if (!ids.has(n)) ids.set(n, ids.size); return ids.get(n)! } }
}
/** Whether the line goes on, and not with a remark. */
const more = (l: Line) => l.gap() && l.b[l.at] !== 35
interface Heap { corners: Pile<Int32Array>; paint: string }
async function obj(raw: Bytes, beside: Beside): Promise<Opened> {
  const b = unbroken(raw)
  const v = f32(), vt = f32(), vn = f32(), tint = f32(), libs: string[] = [], t = things(b), heaps = new Map<number, Map<string, Heap>>(), l = new Line(b)
  let on = -1, paint = '', heap: Heap | null = null, lone = 0
  const ring: number[] = [], index = (have: number) => { let less = false, n = 0; if (b[l.at] === 45) { less = true; l.at++ } while (l.at < l.end && b[l.at] >= 48 && b[l.at] <= 57) n = n * 10 + b[l.at++] - 48; const i = less ? have - n : n - 1; return n && i >= 0 && i < have ? i : -1 }
  lines(b, 0, (from, to) => {
    l.at = from; l.end = to; if (!l.gap()) return
    const c = b[l.at], d = b[l.at + 1]
    if (c === 118) {
      if (d <= 32) { l.at++; v.push(l.number()); v.push(l.number()); v.push(l.number()); if (more(l)) { const x = [l.number()]; while (more(l) && x.length < 4) x.push(l.number()); if (x.length >= 3) { while (tint.n < v.n - 3) tint.push(1); for (const k of x.slice(-3)) tint.push(k) } } }
      else if (d === 116) { l.at += 2; vt.push(l.number()); vt.push(1 - l.number()) } else if (d === 110) { l.at += 2; vn.push(l.number()); vn.push(l.number()); vn.push(l.number()) }
    } else if (c === 102 && d <= 32) {
      l.at++; ring.length = 0
      while (more(l)) { const p = index(v.n / 3); let q = -1, r = -1; if (b[l.at] === 47) { l.at++; if (b[l.at] !== 47) q = index(vt.n / 2); if (b[l.at] === 47) { l.at++; r = index(vn.n / 3) } } l.skip(); if (p >= 0) ring.push(p, q, r) }
      if (!heap) { if (on < 0) { t.ids.set('', on = t.ids.size); lone = 1 } let m = heaps.get(on); if (!m) heaps.set(on, m = new Map()); heap = m.get(paint) ?? null; if (!heap) m.set(paint, heap = { corners: i32(), paint }) }
      const h = heap!.corners
      for (let i = 6; i < ring.length; i += 3) { for (let k = 0; k < 3; k++) h.push(ring[k]); for (let k = i - 3; k < i + 3; k++) h.push(ring[k]) }
    } else if ((c === 108 || c === 112) && d <= 32) { if (on < 0) { t.ids.set('', on = t.ids.size); lone = 1 } }
    else if (c === t.mark && d <= 32) { on = t.name(l); heap = null }
    else if (c === 117 && d === 115) { l.skip(); paint = l.rest(); heap = null } else if (c === 109 && d === 116) { l.skip(); libs.push(l.rest()) }
  })
  if (!heaps.size) throw new Error('This model has no faces.')
  let g = empty(); const files = new Map<string, Uint8Array>(), missing: string[] = [], ids = new Map<string, number>()
  if (libs.length) {
    const own = await beside(libs), all: Mtl[] = []
    for (const n of libs) { const d = own.get(n); if (d) all.push(...mtl(new TextDecoder().decode(d))); else missing.push(n) }
    const used = new Set([...heaps.values()].flatMap((m) => [...m.keys()])), list = all.filter((m) => used.has(m.name)), maps = [...new Set(list.flatMap((m) => [m.map, m.bump]).filter((x): x is string => !!x))]
    if (maps.length) for (const [k, d] of await beside(maps)) files.set(k, d)
    missing.push(...maps.filter((n) => !files.has(n)))
    ;[g] = paints(g, list, files, ids)
  }
  for (const n of new Set([...heaps.values()].flatMap((m) => [...m.keys()]))) if (n && !ids.has(n)) { let k; [g, k] = add(g, 'materials', plain(n)); ids.set(n, k) }
  const nodes: number[] = [], owner: number[] = [], names = [...t.ids.keys()]
  for (const [k, shapes] of heaps) {
    const parts = [...shapes.values()].filter((h) => h.corners.n).map((h): Shape => ({ ...weld(h.corners, v.a, vt.a, vn.a, tint.n ? tint : null), ...(ids.has(h.paint) && { material: ids.get(h.paint) }) }))
    if (!parts.length) continue
    const mid = foot(parts.map((p) => p.at)); for (const p of parts) shift(p.at, mid)
    const name = names[k] || 'Object'; let m: number, n: number
    ;[g, m] = addMesh(g, name, parts); [g, n] = add(g, 'nodes', { name, mesh: m, translation: mid }); nodes.push(n); owner[k] = n
  }
  g = setRoots(g, nodes)
  // The way back is kept while the file is open, and would keep these along with it.
  const nv = v.n / 3, nn = vn.n / 3, nt = vt.n / 2; for (const p of [v, vt, vn, tint]) p.a = new Float32Array(0); heaps.clear(); heap = null
  const first = g, look = (now: Gltf) => {
    const p = moved(first, now, nodes, !lone), had = new Set(names); if (!p) return null
    // A name that is there already would make one thing out of two, and none at all is no name.
    for (const c of p.values()) if ('name' in c) { const n = (c.name ?? '').replace(/[\r\n]+/g, ' ').trim(); if (!n || n.endsWith('\\') || had.has(n)) return null; had.add(n); c.name = n }
    return p
  }
  return { doc: doc(g, raw), files, missing, back: { fits: (now) => !!look(now), write: (now) => { const p = look(now); return p && (![...p.values()].some((c) => c.gone || c.by || 'name' in c) ? raw : objPlan(b, nv, nn, nt, owner.map((n) => p.get(n) ?? {}))?.() ?? null) } } }
}
/** Corners that are alike in place, direction and picture become one. */
function weld(c: Pile<Int32Array>, v: Float32Array, vt: Float32Array, vn: Float32Array, tint: Pile<Float32Array> | null): Shape {
  const n = c.n / 3, a = c.a, face = new Uint32Array(n); let size = 16; while (size < n * 1.5) size *= 2
  const table = new Int32Array(size).fill(-1), first = u32(); let uv = true, up = true
  for (let i = 0; i < n; i++) {
    const p = a[i * 3], q = a[i * 3 + 1], r = a[i * 3 + 2]; if (q < 0) uv = false; if (r < 0) up = false
    let s = (Math.imul(p, 73856093) ^ Math.imul(q, 19349663) ^ Math.imul(r, 83492791)) & (size - 1)
    for (;;) { const k = table[s]; if (k < 0) { table[s] = first.n; face[i] = first.n; first.push(i * 3); break } const o = first.a[k]; if (a[o] === p && a[o + 1] === q && a[o + 2] === r) { face[i] = k; break } s = (s + 1) & (size - 1) }
  }
  const m = first.n, out: Shape = { at: new Float32Array(m * 3), face: m < 65536 ? new Uint16Array(face) : face }
  if (uv) out.uv = new Float32Array(m * 2); if (up) out.up = new Float32Array(m * 3); if (tint) out.tint = new Float32Array(m * 3).fill(1)
  for (let i = 0; i < m; i++) { const o = first.a[i], p = a[o] * 3, r = a[o + 2] * 3
    for (let k = 0; k < 3; k++) { out.at[i * 3 + k] = v[p + k]; if (tint && p + k < tint.n) out.tint![i * 3 + k] = Math.max(0, tint.a[p + k]) ** 2.2 }
    if (uv) { out.uv![i * 2] = vt[a[o + 1] * 2]; out.uv![i * 2 + 1] = vt[a[o + 1] * 2 + 1] }
    if (up) { const len = Math.hypot(vn[r], vn[r + 1], vn[r + 2]) || 1; for (let k = 0; k < 3; k++) out.up![i * 3 + k] = vn[r + k] / len } }
  return out
}
type Change = { gone?: boolean; by?: Matrix4; name?: string }
/** Works out which lines change, and answers with the writing of it, or with nothing when two things share a corner and go different ways. */
function objPlan(b: Uint8Array, nv: number, nn: number, nt: number, to: Change[]): (() => Bytes) | null {
  const own = [new Int32Array(nv).fill(-1), new Int32Array(nt).fill(-1), new Int32Array(nn).fill(-1)], have = [0, 0, 0], l = new Line(b), cut = to.some((t) => t.gone), turns = to.map((t) => { const s = t.by ? spin(t.by) : null; return s && near(s, null) ? null : s })
  let t = things(b), on = -1, good = true
  const same = (x: number, y: number, k: number) => x === y || (k === 1 ? !to[x]?.gone && !to[y]?.gone : !to[x]?.gone && !to[y]?.gone && (to[x]?.by ?? null) === (to[y]?.by ?? null)) || (k === 2 && !to[x]?.gone && !to[y]?.gone && near(turns[x], turns[y]))
  lines(b, 0, (from, end) => {
    l.at = from; l.end = end; if (!l.gap()) return; const c = b[l.at], d = b[l.at + 1]
    if (c === 118) { if (d <= 32) have[0]++; else if (d === 116) have[1]++; else if (d === 110) have[2]++ }
    else if (c === t.mark && d <= 32) on = t.name(l)
    // Curves and the like count on the numbers of points too.
    else if (cut && c !== 35 && !((c === 102 || c === 108 || c === 112 || c === 103 || c === 111 || c === 115) && d <= 32) && !/^(vp|usemtl|mtllib|usemap|maplib|mg|lod|bevel|c_interp|d_interp|shadow_obj|trace_obj)$/.test(l.word())) { good = false; return true }
    else if ((c === 102 || c === 108 || c === 112) && d <= 32) {
      if (on < 0) { t.ids.set('', on = t.ids.size) } l.at++
      for (; more(l); l.skip()) for (let k = 0; k < 3 && l.at < l.end && b[l.at] > 32; k++) {
        const less = b[l.at] === 45; if (less) l.at++; let n = 0, any = false; while (b[l.at] >= 48 && b[l.at] <= 57 && l.at < l.end) { n = n * 10 + b[l.at++] - 48; any = true }
        if (any) { if (less && cut) { good = false; return true } const i = less ? have[k] - n : n - 1, o = own[k]; if (i >= 0 && i < o.length) { if (o[i] < 0) o[i] = on; else if (!same(o[i], on, k)) { good = false; return true } } }
        if (b[l.at] === 47) l.at++; else break
      }
    }
  })
  if (!good) return null
  return () => {
    const less = own.map((o) => { if (!cut) return null; const s = new Uint32Array(o.length + 1); for (let i = 0; i < o.length; i++) s[i + 1] = s[i] + (to[o[i]]?.gone ? 1 : 0); return s }), out = new Out(b.length), at = [0, 0, 0], p = new Vector3(); let run = 0
    t = things(b); on = -1
    const keep = (upto: number, next: number) => { out.bytes(b, run, upto); run = next }
    lines(b, 0, (from, end) => {
      l.at = from; l.end = end; if (!l.gap()) return; const c = b[l.at], d = b[l.at + 1], start = l.at
      if (c === 118 && (d <= 32 || d === 110 || d === 116)) {
        const k = d <= 32 ? 0 : d === 116 ? 1 : 2, i = at[k]++, o = own[k][i], m = k === 1 || o < 0 || (k === 2 && !turns[o]) ? undefined : to[o]?.by
        if (o >= 0 && to[o]?.gone) { keep(from, end); return } if (!m) return
        l.at += k ? 2 : 1; l.gap(); const first = l.at; let n = 0, to2 = first; p.set(0, 0, 0); for (let j = 0; j < 3 && more(l); j++) { n = Math.max(n, l.places()); p.setComponent(j, l.number()); to2 = l.at }
        if (k) p.applyMatrix3(turns[o]!).normalize(); else p.applyMatrix4(m); n = Math.min(12, Math.max(n, k ? 4 : 6))
        keep(first, to2); out.text(trio(p.toArray(), n).join(' '))
      } else if (c === t.mark && d <= 32) {
        on = t.name(l); const w = to[on]; if (w?.gone) keep(from, end)
        else if (w?.name !== undefined) { keep(start + 1, end); out.text(' ' + w.name.replace(/[\r\n]+/g, ' ') + (b[end - 2] === 13 ? '\r\n' : '\n')) }
      } else if ((c === 102 || c === 108 || c === 112) && d <= 32) {
        if (on < 0) t.ids.set('', on = t.ids.size)
        if (to[on]?.gone) { keep(from, end); return } if (!cut) return
        l.at++
        for (; more(l); l.skip()) for (let k = 0; k < 3 && l.at < l.end && b[l.at] > 32; k++) {
          const f = l.at; let n = 0; while (b[l.at] >= 48 && b[l.at] <= 57 && l.at < l.end) n = n * 10 + b[l.at++] - 48
          if (l.at > f) { const s = less[k]![Math.min(n - 1, less[k]!.length - 1)]; if (s) { keep(f, l.at); out.text(String(n - s)) } }
          if (b[l.at] === 47) l.at++; else break
        }
      }
    })
    out.bytes(b, run, b.length)
    return out.done()
  }
}
const spin = (m: Matrix4) => new Matrix3().getNormalMatrix(m)
/** Two turns that leave a direction pointing the same way. */
const near = (a: Matrix3 | null, b: Matrix3 | null) => { const unit = (m: Matrix3 | null) => { const e = (m ?? new Matrix3()).elements, s = Math.cbrt(Math.abs((m ?? new Matrix3()).determinant())) || 1; return e.map((x) => x / s) }, x = unit(a), y = unit(b); return x.every((v, i) => Math.abs(v - y[i]) < 1e-6) }

interface Mtl { name: string; kd?: number[]; ke?: number[]; d?: number; ns?: number; pm?: number; pr?: number; map?: string; bump?: string }
function mtl(text: string): Mtl[] {
  const out: Mtl[] = []; let m: Mtl | null = null
  for (const row of text.split(/\r\n|\r|\n/)) {
    const w = row.trim().split(/\s+/), k = w[0]?.toLowerCase(), rest = row.trim().slice(w[0]?.length ?? 0).trim(), nums = () => w.slice(1, 4).map((x) => Math.min(1e4, Math.max(0, parseFloat(x) || 0)))
    // A picture's name comes after its settings, and may have spaces.
    const file = () => rest.replace(/^(-(o|s|t)(\s+-?[\d.]+){1,3}|-(mm)(\s+-?[\d.]+){2}|-(bm|boost|texres)\s+\S+|-(blendu|blendv|cc|clamp|imfchan|type)\s+\S+|\s+)+/i, '').trim().replace(/\\/g, '/')
    if (k === 'newmtl') out.push((m = { name: rest })); else if (!m) continue
    else if (k === 'kd') m.kd = nums(); else if (k === 'ke') m.ke = nums(); else if (k === 'd') m.d = parseFloat(w[1]); else if (k === 'tr') m.d = 1 - parseFloat(w[1]); else if (k === 'ns') m.ns = parseFloat(w[1]); else if (k === 'pm') m.pm = parseFloat(w[1]); else if (k === 'pr') m.pr = parseFloat(w[1])
    else if (k === 'map_kd') m.map = file(); else if (k === 'norm') m.bump = file()
  }
  return out
}
const plain = (name: string): GMaterial => ({ name, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.6, 0.6, 0.6, 1], metallicFactor: 0, roughnessFactor: 0.7 } })
const light = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), unit = (n: number | undefined, or: number) => (n !== undefined && n >= 0 && n <= 1 ? n : or)
function paints(g: Gltf, list: Mtl[], files: Map<string, Uint8Array>, ids: Map<string, number>): [Gltf] {
  const pics = new Map<string, number>()
  const picture = (n?: string) => {
    const d = n && files.get(n); if (!d || !/^(png|jpe?g|webp)$/.test(extOf(n))) return undefined
    if (!pics.has(n)) { let v, i, t; [g, v] = addBytes(g, d); [g, i] = add(g, 'images', { name: n, bufferView: v, mimeType: pictureType(d) }); [g, t] = add(g, 'textures', { source: i }); pics.set(n, t) }
    return { index: pics.get(n)! }
  }
  for (const m of list) {
    if (ids.has(m.name)) continue
    const a = unit(m.d, 1), map = picture(m.map), bump = picture(m.bump), kd = map ? [1, 1, 1] : (m.kd ?? [0.6, 0.6, 0.6]).map((c) => light(Math.min(1, c)))
    let k; [g, k] = add(g, 'materials', { name: m.name, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [...kd, a], metallicFactor: unit(m.pm, 0), roughnessFactor: unit(m.pr, m.ns === undefined ? 0.7 : Math.sqrt(2 / (Math.max(0, m.ns) + 2))), ...(map && { baseColorTexture: map }) },
      ...(bump && { normalTexture: bump }), ...(m.ke?.some((x) => x > 0) && { emissiveFactor: m.ke.map((x) => Math.min(1, x)) }), ...(a < 1 && { alphaMode: 'BLEND' }) })
    ids.set(m.name, k)
  }
  return [g]
}

// ---- STL and PLY: one thing in the whole file

const STAND = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]
function single(name: string, b: Bytes, s: Shape, tall: boolean, write: (by: Matrix4) => Bytes, stiff = false): { doc: Doc; back: Back } {
  let g = empty(), m: number, n: number, w: number, c: number; const stem = name.replace(/\.[^.]+$/, ''), mid = foot([s.at]); shift(s.at, mid)
  ;[g, c] = add(g, 'materials', { ...plain(stem), ...(s.tint && { pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.7 } }) }); s.material = c
  ;[g, m] = addMesh(g, stem, [s]); [g, n] = add(g, 'nodes', { name: stem, mesh: m, translation: mid })
  // Printers and scanners call height z.
  if (tall) { [g, w] = add(g, 'nodes', { name: stem + ' (standing up)', rotation: STAND, children: [n] }); g = setRoots(g, [w]) } else g = setRoots(g, [n])
  const space = tall ? matrixOf({ rotation: STAND }) : undefined, first = g, plan = (now: Gltf) => { const p = moved(first, now, [n], false, space), by = p?.get(n)?.by; return stiff && by?.elements.some((v, k) => k < 12 && Math.abs(v - (k % 5 ? 0 : 1)) > 1e-7) ? null : p }
  return { doc: doc(g, b), back: { fits: (now) => !!plan(now), write: (now) => { const p = plan(now), by = p?.get(n)?.by; return !p ? null : by ? write(by) : b } } }
}
function stl(name: string, b: Bytes) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = b.length >= 84 ? v.getUint32(80, true) : 0, l = new Line(b), p = new Vector3()
  if (n && 84 + n * 50 <= b.length && (84 + n * 50 === b.length || b[0] !== 115)) {
    const at = new Float32Array(n * 9); for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) { const x = v.getFloat32(96 + i * 50 + k * 4, true); at[i * 9 + k] = Number.isFinite(x) ? x : 0 }
    return single(name, b, { at }, true, (by) => {
      const o = b.slice() as Bytes, w = new DataView(o.buffer), t = spin(by)
      for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const q = 84 + i * 50 + k * 12; p.set(v.getFloat32(q, true), v.getFloat32(q + 4, true), v.getFloat32(q + 8, true)); if (k) p.applyMatrix4(by); else if (p.lengthSq()) p.applyMatrix3(t).normalize(); w.setFloat32(q, p.x, true); w.setFloat32(q + 4, p.y, true); w.setFloat32(q + 8, p.z, true) }
      return o
    })
  }
  const at = f32(), row = (each: (corner: boolean) => void) => lines(b, 0, (from, to) => { l.at = from; l.end = to; if (!l.gap()) return; const c = b[l.at] | 32; if (c === 118) { l.skip(); each(true) } else if (c === 102 && (b[l.at + 1] | 32) === 97) { l.skip(); l.gap(); l.skip(); each(false) } })
  row((corner) => { if (corner) for (let k = 0; k < 3; k++) at.push(l.number()) })
  if (at.n < 9) throw new Error('This model has no faces.')
  return single(name, b, { at: at.a.slice(0, at.n - (at.n % 9)) }, true, (by) => {
    const out = new Out(b.length), t = spin(by); let run = 0
    row((corner) => { l.gap(); const first = l.at; let n = 6; for (let j = 0; j < 3; j++) { n = Math.max(n, l.places()); p.setComponent(j, l.number()) } if (corner) p.applyMatrix4(by); else if (p.lengthSq()) p.applyMatrix3(t).normalize(); out.bytes(b, run, first); run = l.at; out.text(trio(p.toArray(), Math.min(n, 12)).join(' ')) })
    out.bytes(b, run, b.length); return out.done()
  })
}

type Kind = 'i1' | 'u1' | 'i2' | 'u2' | 'i4' | 'u4' | 'f4' | 'f8'
const KINDS: Record<string, Kind> = { char: 'i1', int8: 'i1', uchar: 'u1', uint8: 'u1', short: 'i2', int16: 'i2', ushort: 'u2', uint16: 'u2', int: 'i4', int32: 'i4', uint: 'u4', uint32: 'u4', float: 'f4', float32: 'f4', double: 'f8', float64: 'f8' }
function ply(name: string, b: Bytes) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), elements: { name: string; n: number; props: { name: string; kind: Kind; list?: Kind }[] }[] = []; let from = 0, how = ''
  lines(b, 0, (at, to) => { const w = new TextDecoder().decode(b.subarray(at, Math.min(to, at + 400))).trim().split(/\s+/); from = to
    if (w[0] === 'format') how = w[1]; else if (w[0] === 'element') elements.push({ name: w[1], n: +w[2] || 0, props: [] }); else if (w[0] === 'property') elements[elements.length - 1]?.props.push(w[1] === 'list' ? { name: w[4], kind: KINDS[w[3]] ?? 'i4', list: KINDS[w[2]] ?? 'u1' } : { name: w[2], kind: KINDS[w[1]] ?? 'f4' })
    return w[0] === 'end_header' })
  const little = how !== 'binary_big_endian', words = how === 'ascii', l = new Line(b, b.length); let at = from; l.at = from
  const size = (k: Kind) => +k[1], read = (k: Kind, o: number) => (k === 'f4' ? v.getFloat32(o, little) : k === 'f8' ? v.getFloat64(o, little) : k === 'u1' ? b[o] : k === 'i1' ? v.getInt8(o) : k === 'u2' ? v.getUint16(o, little) : k === 'i2' ? v.getInt16(o, little) : k === 'u4' ? v.getUint32(o, little) : v.getInt32(o, little))
  const next = (k: Kind) => { if (words) return l.number(); const x = read(k, at); at += size(k); return x }
  const pos = f32(), up = f32(), tint = f32(), uv = f32(), face = u32(); let first = 0, first4 = 0
  const damaged = () => new Error('This model is damaged: it ends too early.')
  try { for (const e of elements) {
    const find = (...n: string[]) => n.map((x) => e.props.findIndex((p) => p.name === x)), P = find('x', 'y', 'z'), N = find('nx', 'ny', 'nz'), C = find('red', 'green', 'blue'), T = e.props.some((p) => p.name === 's') ? find('s', 't') : find('u', 'v'), on = (l: number[]) => l.every((i) => i >= 0), corner = e.name === 'vertex', row = new Float64Array(e.props.length), whole = C[0] >= 0 && !/^f/.test(e.props[C[0]].kind)
    if (corner) { first = at; first4 = l.at; if (!on(P)) throw new Error('This file has no places for its points.') }
    if (e.props.length) for (let i = 0; i < e.n; i++) {
      if (words ? !l.gap() : at >= b.length) throw damaged()
      for (let k = 0; k < e.props.length; k++) { const p = e.props[k]; if (!p.list) { row[k] = next(p.kind); continue } const n = next(p.list); if (n > 1e6) throw damaged(); const a = next.bind(null, p.kind); if (e.name === 'face' && /^vertex_ind/.test(p.name)) { const o = n ? a() : 0; let q = n > 1 ? a() : 0; for (let j = 2; j < n; j++) { const r = a(); face.push(o); face.push(q); face.push(r); q = r } } else for (let j = 0; j < n; j++) a() }
      if (corner) { for (const k of P) pos.push(row[k]); if (on(N)) for (const k of N) up.push(row[k]); if (on(C)) for (const k of C) tint.push(light(whole ? row[k] / 255 : row[k])); if (on(T)) { uv.push(row[T[0]]); uv.push(1 - row[T[1]]) } }
    }
  } } catch (e) { throw e instanceof RangeError ? damaged() : e }
  const count = pos.n / 3; if (!count) throw new Error('This model has no points.'); for (let i = 0; i < face.n; i++) if (face.a[i] >= count) throw new Error('This model is damaged: a face has a corner that is not there.')
  if (up.n) for (let i = 0; i < up.n; i += 3) { const s = Math.hypot(up.a[i], up.a[i + 1], up.a[i + 2]); if (s) for (let k = 0; k < 3; k++) up.a[i + k] /= s; else up.a[i + 1] = 1 }
  const E = elements.find((e) => e.name === 'vertex')!, listed = E.props.some((p) => p.list)
  const shape: Shape = { at: pos.done(), ...(up.n && { up: up.done() }), ...(tint.n && { tint: tint.done() }), ...(uv.n && { uv: uv.done() }), ...(face.n ? { face: face.done() } : { points: true }) }
  const one = single(name, b, shape, false, (by) => {
    const t = spin(by), p = new Vector3(), sets = [['x', 'y', 'z'], ['nx', 'ny', 'nz']].map((s) => s.map((n) => E.props.findIndex((q) => q.name === n))).filter((s) => s.every((i) => i >= 0)), go = (k: number) => (k ? p.applyMatrix3(t).normalize() : p.applyMatrix4(by))
    if (!words) {
      const o = b.slice() as Bytes, w = new DataView(o.buffer), off: number[] = []; let step = 0; for (const q of E.props) { off.push(step); step += size(q.kind) }
      for (let i = 0; i < E.n; i++) sets.forEach((s, k) => { const q = s.map((j) => first + i * step + off[j]); p.set(read(E.props[s[0]].kind, q[0]), read(E.props[s[1]].kind, q[1]), read(E.props[s[2]].kind, q[2])); go(k); s.forEach((j, c) => (E.props[j].kind === 'f8' ? w.setFloat64(q[c], p.getComponent(c), little) : w.setFloat32(q[c], p.getComponent(c), little))) })
      return o
    }
    const out = new Out(b.length); let run = first4; out.bytes(b, 0, first4); l.at = first4
    for (let i = 0; i < E.n; i++) { const spots: [number, number][] = [], row: number[] = []; let n = 6; for (let j = 0; j < E.props.length; j++) { l.gap(); const s = l.at; if (sets.some((q) => q.includes(j))) n = Math.max(n, l.places()); row.push(l.number()); spots.push([s, l.at]) }
      const now = new Map<number, string>(); sets.forEach((s, k) => { p.set(row[s[0]], row[s[1]], row[s[2]]); go(k); const t3 = trio(p.toArray(), Math.min(n, 12)); s.forEach((j, c) => now.set(j, t3[c])) }); for (const [j, x] of [...now].sort((a, c) => a[0] - c[0])) { out.bytes(b, run, spots[j][0]); run = spots[j][1]; out.text(x) } }
    out.bytes(b, run, b.length); return out.done()
    // Splats, tangents and the like have a turn and a size of their own, which only a plain move leaves right.
  }, elements.some((e) => e.props.some((q) => /^(rot|scale|f_rest)_|tangent|binormal|^[tv][xyz]$|radius|curvature/i.test(q.name) || (e !== E && /^n[xyz]$/.test(q.name)))))
  return listed || E.props.some((p) => ['x', 'y', 'z', 'nx', 'ny', 'nz'].includes(p.name) && p.kind[0] !== 'f') ? { doc: { ...one.doc, raw: null }, back: null } : one
}

// ---- FBX

async function fbx(b: Bytes, beside: Beside): Promise<Opened> {
  const asked = new Set<string>(), files = new Map<string, Uint8Array>(), links: string[] = []
  const leaf = (u: string) => nameOf(u.replace(/\\/g, '/').split('/').pop() ?? '')
  const read = () => new Promise<Object3D>((ok, no) => {
    let o: Object3D | null = null, left = 0
    const m = new LoadingManager(), done = () => { if (o && !left) ok(o) }
    m.onLoad = () => { left = 0; done() }; m.onStart = () => { left = 1 }
    m.setURLModifier((u) => { if (/^(blob|data):/.test(u)) return u; const n = leaf(u), d = files.get(n); if (!d) { asked.add(n); return NOTHING } const l = URL.createObjectURL(new Blob([d as Bytes])); links.push(l); return l })
    m.addHandler(/\.tga$/i, new TGALoader(m))
    try { o = new FBXLoader(m).parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, ''); setTimeout(done) } catch (e) { no(new Error('This FBX file did not open. ' + (e instanceof Error ? e.message.replace(/^THREE\.FBXLoader: /, '') : ''))) }
  })
  let o = await read()
  // The first time says which pictures it wants. If they are there, it is read once more with them.
  if (asked.size) { const names = [...asked].filter(Boolean); for (const where of ['', 'textures/', 'Textures/', 'maps/']) { const want = names.filter((n) => !files.has(n)); if (!want.length) break; for (const [k, d] of await beside(want.map((n) => where + n))) files.set(k.slice(where.length), d) } if (files.size) o = await read() }
  const size = (o.userData.unitScaleFactor as number | undefined) ?? 1, mats = new Map<Material, Material>()
  // Such files count in centimeters, glTF in meters.
  o.name ||= 'Model'; o.scale.multiplyScalar(size / 100); o.updateMatrixWorld(true); let any = false
  o.traverse((x) => { const m = x as Mesh; if (!m.isMesh) return; any = true; m.material = Array.isArray(m.material) ? m.material.map((k) => standard(k, mats)) : standard(m.material, mats) })
  if (!any) throw new Error('This FBX file has no meshes.')
  const out = (await new GLTFExporter().parseAsync(o, { binary: true, animations: o.animations, onlyVisible: false })) as ArrayBuffer
  for (const l of links) URL.revokeObjectURL(l)
  return { doc: { ...readGlb(new Uint8Array(out)), raw: null }, back: null, files: new Map(), missing: [...asked].filter((n) => n && !files.has(n)) }
}
const NOTHING = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='
/** The older way to say how a surface shines, in today's words. */
function standard(m: any, had: Map<Material, Material>): Material {
  if (m.isMeshStandardMaterial) return m
  if (!had.has(m)) {
    const s = new MeshStandardMaterial({ name: m.name, color: m.color, map: m.map ?? null, normalMap: m.normalMap ?? null, emissive: m.emissive ?? 0, emissiveMap: m.emissiveMap ?? null, emissiveIntensity: m.emissiveIntensity ?? 1, opacity: m.opacity, transparent: m.opacity < 1 || !!m.alphaMap, side: m.side, vertexColors: m.vertexColors, metalness: 0, roughness: m.shininess !== undefined ? Math.sqrt(2 / (m.shininess + 2)) : 0.7 })
    had.set(m, s)
  }
  return had.get(m)!
}
