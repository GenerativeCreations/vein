/**
 * A scene as glTF keeps it. This is what is edited and what is saved: the screen only follows it. Whatever a file has
 * that nobody here knows stays in it, because a change copies the part it touches and leaves every other part alone.
 */
import type { Bytes } from './kit'

export type Vec = number[]
export interface Ref { index: number; [k: string]: unknown }
interface Part { [ID]?: number; name?: string; extensions?: Record<string, any>; extras?: any }
export interface GNode extends Part { children?: number[]; mesh?: number; skin?: number; camera?: number; matrix?: Vec; translation?: Vec; rotation?: Vec; scale?: Vec; weights?: Vec }
export interface GPrim { attributes: Record<string, number>; indices?: number; material?: number; mode?: number; targets?: Record<string, number>[]; extensions?: Record<string, any> }
export interface GMesh extends Part { primitives: GPrim[]; weights?: Vec }
export interface GMaterial extends Part { pbrMetallicRoughness?: { baseColorFactor?: Vec; baseColorTexture?: Ref; metallicFactor?: number; roughnessFactor?: number; metallicRoughnessTexture?: Ref; [k: string]: unknown }; emissiveFactor?: Vec; emissiveTexture?: Ref; normalTexture?: Ref; alphaMode?: string; alphaCutoff?: number; doubleSided?: boolean }
export interface GAccessor extends Part { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean; min?: Vec; max?: Vec; sparse?: any }
export interface GView extends Part { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number }
export interface GBuffer extends Part { uri?: string; byteLength: number; [DATA]?: Uint8Array }
export interface GImage extends Part { uri?: string; bufferView?: number; mimeType?: string }
export interface GLight { type: 'directional' | 'point' | 'spot'; name?: string; color?: Vec; intensity?: number; range?: number; spot?: { innerConeAngle?: number; outerConeAngle?: number } }
export interface Gltf extends Part {
  asset: { version: string; generator?: string; [k: string]: unknown }
  scene?: number; scenes?: (Part & { nodes?: number[] })[]; nodes?: GNode[]; meshes?: GMesh[]; materials?: GMaterial[]; accessors?: GAccessor[]; bufferViews?: GView[]; buffers?: GBuffer[]
  images?: GImage[]; textures?: (Part & { source?: number; sampler?: number })[]; samplers?: Part[]; skins?: (Part & { joints: number[]; skeleton?: number; inverseBindMatrices?: number })[]
  cameras?: Part[]; animations?: (Part & { channels: any[]; samplers: any[] })[]; extensionsUsed?: string[]; extensionsRequired?: string[]
}
/** Kept on every part while it is open. Symbols are never written into a file. */
export const ID = Symbol('id'), DATA = Symbol('data')
const LISTS = ['nodes', 'meshes', 'materials', 'accessors', 'bufferViews', 'buffers', 'images', 'textures', 'samplers', 'skins', 'cameras', 'animations'] as const
type List = (typeof LISTS)[number]
const LIGHTS = 'KHR_lights_punctual'
let ids = 1
export const fresh = <T extends Part>(p: T): T => ({ ...p, [ID]: ids++ })
export const idOf = (p: Part | undefined) => p?.[ID] ?? 0

export interface Doc {
  g: Gltf
  /** The file it came from, which is what an unchanged scene is saved as. */
  raw: Bytes | null
  /** Chunks of a GLB other than the two everybody knows. */
  more: { type: number; data: Uint8Array }[]
}

// ---- reading

const JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942
export const isGlb = (b: Uint8Array) => b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46
function parse(text: string): Gltf {
  const g = JSON.parse(text.replace(/^\ufeff/, '')) as Gltf
  if (!g?.asset || !String(g.asset.version).startsWith('2')) throw new Error('This is a glTF file of the old version 1, which Vein cannot edit.')
  return mark(g)
}
function mark(g: Gltf): Gltf { for (const k of LISTS) if (g[k]) (g as any)[k] = (g[k] as Part[]).map(fresh); return g }
export function readGlb(b: Bytes): Doc {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (v.getUint32(4, true) !== 2) throw new Error('This is a glTF file of the old version 1, which Vein cannot edit.')
  const end = Math.min(b.length, v.getUint32(8, true)), more: Doc['more'] = []
  let g: Gltf | null = null, bin: Uint8Array | null = null
  for (let at = 12; at + 8 <= end;) {
    const n = v.getUint32(at, true), type = v.getUint32(at + 4, true), data = b.subarray(at + 8, at + 8 + n)
    if (data.length < n) throw new Error('The end of this file is missing.')
    if (type === JSON_CHUNK && !g) g = parse(new TextDecoder().decode(data)); else if (type === BIN_CHUNK && !bin) bin = data; else more.push({ type, data })
    at += 8 + n
  }
  if (!g) throw new Error('This 3D file is damaged.')
  if (bin && g.buffers?.[0] && !g.buffers[0].uri) g.buffers[0][DATA] = bin
  inline(g)
  return { g, raw: b, more }
}
export function readGltf(b: Bytes): Doc { const g = parse(new TextDecoder().decode(b)); inline(g); return { g, raw: b, more: [] } }
const fromUri = (u: string): Uint8Array => { const at = u.indexOf(','), t = u.slice(at + 1); return /;base64$/i.test(u.slice(0, at)) ? Uint8Array.from(atob(t), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(t)) }
function inline(g: Gltf) { for (const x of g.buffers ?? []) if (x.uri?.startsWith('data:')) x[DATA] = fromUri(x.uri) }

/** The names of the files that belong to this one and lie beside it. */
export const besides = (g: Gltf) => [...new Set([...(g.buffers ?? []), ...(g.images ?? [])].map((x) => x.uri).filter((u): u is string => !!u && !/^[a-z][a-z0-9+.-]*:/i.test(u)))]
export const nameOf = (uri: string) => { try { return decodeURIComponent(uri) } catch { return uri } }

// ---- who points at whom

type Map1 = (kind: List | 'lights', i: number) => number
const swap = <T extends object, K extends keyof T>(o: T, k: K, kind: List | 'lights', f: Map1) => { if (typeof o[k] === 'number') (o as any)[k] = f(kind, o[k] as number) }
const all = (o: Record<string, number>, f: Map1) => Object.fromEntries(Object.entries(o).map(([k, i]) => [k, f('accessors', i)]))
const textures = (o: any, f: Map1): any => {
  if (Array.isArray(o)) return o.map((x) => textures(x, f))
  if (!o || typeof o !== 'object') return o
  return Object.assign(Object.create(null), Object.fromEntries(Object.entries(o).map(([k, v]: [string, any]) => [k, k === 'extras' ? v : /Texture$/.test(k) && typeof v?.index === 'number' ? { ...v, index: f('textures', v.index) } : textures(v, f)])))
}
/** A copy of one part, with every number in it that means another part put through `f`. */
function refer(kind: List, p: any, f: Map1): any {
  const o = { ...p }, ext = (name: string, change: (e: any) => any) => { if (o.extensions?.[name]) o.extensions = { ...o.extensions, [name]: change({ ...o.extensions[name] }) } }
  if (kind === 'nodes') {
    swap(o, 'mesh', 'meshes', f); swap(o, 'skin', 'skins', f); swap(o, 'camera', 'cameras', f)
    if (o.children) o.children = o.children.map((i: number) => f('nodes', i))
    ext(LIGHTS, (e) => { swap(e, 'light', 'lights', f); return e })
    ext('EXT_mesh_gpu_instancing', (e) => ({ ...e, attributes: all(e.attributes ?? {}, f) }))
  } else if (kind === 'meshes') o.primitives = o.primitives.map((q: GPrim) => {
    const r: any = { ...q, attributes: all(q.attributes, f) }
    swap(r, 'indices', 'accessors', f); swap(r, 'material', 'materials', f)
    if (q.targets) r.targets = q.targets.map((t) => all(t, f))
    const d = q.extensions?.KHR_draco_mesh_compression, v = q.extensions?.KHR_materials_variants
    if (d) r.extensions = { ...r.extensions, KHR_draco_mesh_compression: { ...d, bufferView: f('bufferViews', d.bufferView) } }
    if (v) r.extensions = { ...r.extensions, KHR_materials_variants: { ...v, mappings: v.mappings?.map((m: any) => ({ ...m, material: f('materials', m.material) })) } }
    return r
  })
  else if (kind === 'materials') { const id = p[ID]; return Object.assign({ ...textures(p, f) }, { [ID]: id }) }
  else if (kind === 'accessors') { swap(o, 'bufferView', 'bufferViews', f); if (o.sparse) o.sparse = { ...o.sparse, indices: { ...o.sparse.indices, bufferView: f('bufferViews', o.sparse.indices.bufferView) }, values: { ...o.sparse.values, bufferView: f('bufferViews', o.sparse.values.bufferView) } } }
  else if (kind === 'bufferViews') { swap(o, 'buffer', 'buffers', f); for (const n of MESHOPT) ext(n, (e) => { swap(e, 'buffer', 'buffers', f); return e }) }
  else if (kind === 'images') swap(o, 'bufferView', 'bufferViews', f)
  else if (kind === 'textures') { swap(o, 'source', 'images', f); swap(o, 'sampler', 'samplers', f); for (const n of ['EXT_texture_webp', 'EXT_texture_avif', 'KHR_texture_basisu']) ext(n, (e) => { swap(e, 'source', 'images', f); return e }) }
  else if (kind === 'skins') { swap(o, 'inverseBindMatrices', 'accessors', f); swap(o, 'skeleton', 'nodes', f); o.joints = o.joints.map((i: number) => f('nodes', i)) }
  else if (kind === 'animations') {
    o.channels = o.channels.map((c: any) => ({ ...c, target: typeof c.target?.node === 'number' ? { ...c.target, node: f('nodes', c.target.node) } : c.target }))
    o.samplers = o.samplers.map((s: any) => ({ ...s, input: f('accessors', s.input), output: f('accessors', s.output) }))
  }
  return o
}
const MESHOPT = ['EXT_meshopt_compression', 'KHR_meshopt_compression']
/** Additions to glTF whose pointers `refer` knows, or that have none. With any other in the file nothing is ever renumbered. */
const KNOWN = new Set([LIGHTS, 'EXT_mesh_gpu_instancing', 'KHR_draco_mesh_compression', 'KHR_materials_variants', ...MESHOPT, 'EXT_texture_webp', 'EXT_texture_avif', 'KHR_texture_basisu', 'KHR_texture_transform', 'KHR_mesh_quantization', 'KHR_node_visibility',
  ...'anisotropy clearcoat dispersion emissive_strength ior iridescence sheen specular transmission unlit volume pbrSpecularGlossiness diffuse_transmission'.split(' ').map((n) => 'KHR_materials_' + n)])

// ---- changing

export const sceneOf = (g: Gltf) => g.scene ?? 0
export const rootsOf = (g: Gltf) => g.scenes?.[sceneOf(g)]?.nodes ?? []
export const lightsOf = (g: Gltf): GLight[] => g.extensions?.[LIGHTS]?.lights ?? []
export const lightAt = (g: Gltf, n: GNode | undefined): number | undefined => n?.extensions?.[LIGHTS]?.light
export const isHidden = (n: GNode) => n.extensions?.KHR_node_visibility?.visible === false
/** Each node that is in the scene, with the one above it. */
export function walk(g: Gltf, f: (i: number, up: number, deep: number) => void) {
  const seen = new Set<number>(), go = (i: number, up: number, deep: number) => { if (seen.has(i) || !g.nodes?.[i]) return; seen.add(i); f(i, up, deep); for (const c of g.nodes[i].children ?? []) go(c, i, deep + 1) }
  for (const i of rootsOf(g)) go(i, -1, 0)
}
export const uses = (g: Gltf, ...names: string[]): Gltf => ({ ...g, extensionsUsed: [...new Set([...(g.extensionsUsed ?? []), ...names])] })
export const put = <K extends List>(g: Gltf, kind: K, i: number, p: NonNullable<Gltf[K]>[number]): Gltf => ({ ...g, [kind]: (g[kind] as Part[]).map((x, k) => (k === i ? { ...p, [ID]: x[ID] } : x)) })
export const add = <K extends List>(g: Gltf, kind: K, p: NonNullable<Gltf[K]>[number]): [Gltf, number] => [{ ...g, [kind]: [...((g[kind] as Part[]) ?? []), fresh(p as Part)] }, g[kind]?.length ?? 0]
export function addLight(g: Gltf, l: GLight): [Gltf, number] { const had = lightsOf(g); return [uses({ ...g, extensions: { ...g.extensions, [LIGHTS]: { ...g.extensions?.[LIGHTS], lights: [...had, l] } } }, LIGHTS), had.length] }
export const putLight = (g: Gltf, i: number, l: GLight): Gltf => ({ ...g, extensions: { ...g.extensions, [LIGHTS]: { ...g.extensions![LIGHTS], lights: lightsOf(g).map((x, k) => (k === i ? l : x)) } } })
export const withLight = (i: number) => ({ [LIGHTS]: { light: i } })
export function setRoots(g: Gltf, nodes: number[]): Gltf {
  const k = sceneOf(g), scenes = [...(g.scenes ?? [])]; while (scenes.length <= k) scenes.push({})
  scenes[k] = { ...scenes[k] }; if (nodes.length) scenes[k].nodes = nodes; else delete scenes[k].nodes
  return { ...g, scene: g.scene ?? 0, scenes }
}
/** Puts nodes under another one, or at the top with -1. `instead` empties the place they had. */
export function hang(g: Gltf, nodes: number[], up: number): Gltf {
  if (up < 0) return setRoots(g, [...rootsOf(g), ...nodes])
  return put(g, 'nodes', up, { ...g.nodes![up], children: [...(g.nodes![up].children ?? []), ...nodes] })
}
export function unhang(g: Gltf, gone: Set<number>): Gltf {
  const less = (l: number[]) => l.filter((i) => !gone.has(i))
  const roots = rootsOf(g); if (roots.some((i) => gone.has(i))) g = setRoots(g, less(roots))
  return { ...g, nodes: g.nodes!.map((n) => { if (!n.children?.some((i) => gone.has(i))) return n; const c = less(n.children), o = { ...n, children: c }; if (!c.length) delete (o as GNode).children; return o }) }
}
/** Another scene's parts, all of them, at the end of this one's. The answer is where its top nodes are now. */
export function join(g: Gltf, other: Gltf): [Gltf, number[]] {
  const from = Object.fromEntries(LISTS.map((k) => [k, g[k]?.length ?? 0])) as Record<List, number>, lamps = lightsOf(g).length, out: any = { ...g }
  const f: Map1 = (kind, i) => i + (kind === 'lights' ? lamps : from[kind])
  for (const k of LISTS) if (other[k]?.length) out[k] = [...((g[k] as Part[]) ?? []), ...(other[k] as Part[]).map((p) => fresh(refer(k, p, f)))]
  if (lightsOf(other).length) out.extensions = { ...g.extensions, [LIGHTS]: { lights: [...lightsOf(g), ...lightsOf(other)] } }
  // Other outfits of a model that is added have no list here to belong to.
  if (out.meshes && other.extensions?.KHR_materials_variants) out.meshes = out.meshes.map((m: GMesh, i: number) => (i < from.meshes ? m : { ...m, primitives: m.primitives.map((q) => { const { KHR_materials_variants: _, ...e } = q.extensions ?? {}; return { ...q, extensions: e } }) }))
  const used = (k: 'extensionsUsed' | 'extensionsRequired') => { const l = [...new Set([...(g[k] ?? []), ...(other[k] ?? []).filter((n) => n !== 'KHR_materials_variants')])]; if (l.length) out[k] = l }
  used('extensionsUsed'); used('extensionsRequired')
  return [out, rootsOf(other).map((i) => i + from.nodes)]
}
/** `other` again, with the ids its parts got when it joined `all`. They are the last ones there. */
export function named(other: Gltf, all: Gltf): Gltf {
  const out: any = { ...other }
  for (const k of LISTS) if (other[k]) { const from = all[k]!.length - other[k]!.length; out[k] = (other[k] as Part[]).map((p, i) => ({ ...p, [ID]: (all[k] as Part[])[from + i][ID] })) }
  return out
}
/** A second one of each node in `tops`, with all below it. Meshes and materials are shared. */
export function double(g: Gltf, tops: number[]): [Gltf, number[]] {
  const to = new Map<number, number>(), nodes = [...g.nodes!], skins = [...(g.skins ?? [])]
  const see = (i: number) => { to.set(i, nodes.length); nodes.push(fresh(g.nodes![i])); for (const c of g.nodes![i].children ?? []) see(c) }
  for (const i of tops) see(i)
  const at = (i: number) => to.get(i) ?? i, own = new Map<number, number>()
  for (const [, k] of to) {
    const n = (nodes[k] = { ...nodes[k] }); if (n.children) n.children = n.children.map(at)
    // A figure whose bones are doubled too hangs on its own bones.
    if (n.skin !== undefined && g.skins![n.skin].joints.some((j) => to.has(j))) { if (!own.has(n.skin)) { own.set(n.skin, skins.length); const s = g.skins![n.skin]; skins.push(fresh({ ...s, joints: s.joints.map(at), ...(s.skeleton !== undefined && { skeleton: at(s.skeleton) }) })) } n.skin = own.get(n.skin) }
  }
  return [{ ...g, nodes, ...(skins.length && { skins }) }, tops.map(at)]
}

// ---- writing

/**
 * Leaves out what was deleted, so a smaller scene is a smaller file. What the file never used to begin with stays, as it may be there for a reason.
 */
function tidy(g: Gltf, was: Gltf): Gltf {
  // Something unknown may count on the order of things, also when the file forgets to say that it is there.
  const odd = (x: unknown): boolean => !!x && typeof x === 'object' && !ArrayBuffer.isView(x) && (Array.isArray(x) ? x.some(odd) : Object.entries(x).some(([k, v]) => (k === 'extensions' ? Object.keys(v ?? {}).some((n) => !KNOWN.has(n)) || odd(Object.values(v ?? {})) : k !== 'extras' && odd(v))))
  if ((g.extensionsUsed ?? []).some((n) => !KNOWN.has(n)) || odd(g)) return g
  const reach = (d: Gltf, also: (kind: List, p: Part) => boolean) => {
    const live = Object.fromEntries(LISTS.map((k) => [k, new Set<number>()])) as Record<List, Set<number>>, todo: [List, number][] = []
    const see: Map1 = (kind, i) => { if (kind !== 'lights' && d[kind]?.[i] && !live[kind].has(i)) { live[kind].add(i); todo.push([kind, i]) } return i }
    const run = () => { while (todo.length) { const [k, i] = todo.pop()!; refer(k, d[k]![i], see) } }
    for (const s of d.scenes ?? []) for (const i of s.nodes ?? []) see('nodes', i)
    for (const k of LISTS) d[k]?.forEach((p, i) => { if (k !== 'animations' && also(k, p)) see(k, i) })
    run()
    // A movement lives as long as something it moves. Others have no target here, and stay.
    d.animations?.forEach((a, i) => { if (also('animations', a) || a.channels.some((c) => c.target?.node === undefined || live.nodes.has(c.target.node))) live.animations.add(i) })
    return { live, see, run }
  }
  const old = reach(was, () => false), unused = new Set<number>()
  for (const k of LISTS) was[k]?.forEach((p, i) => { if (!old.live[k].has(i)) unused.add(idOf(p)) })
  const now = reach(g, (_, p) => unused.has(idOf(p)))
  const anims = (g.animations ?? []).map((a, i) => {
    if (!now.live.animations.has(i)) return a
    const ch = a.channels.filter((c) => c.target?.node === undefined || now.live.nodes.has(c.target.node) || !old.live.animations.size), smp = [...new Set(ch.map((c) => c.sampler as number))]
    return ch.length === a.channels.length ? a : { ...a, channels: ch.map((c) => ({ ...c, sampler: smp.indexOf(c.sampler) })), samplers: smp.map((s) => a.samplers[s]) }
  })
  g = { ...g, ...(g.animations && { animations: anims }) }
  for (const i of now.live.animations) refer('animations', anims[i], now.see); now.run()
  if (LISTS.every((k) => now.live[k].size === (g[k]?.length ?? 0))) return g
  const to = Object.fromEntries(LISTS.map((k) => [k, new Map([...now.live[k]].sort((a, b) => a - b).map((i, n) => [i, n]))])) as Record<List, Map<number, number>>
  const f: Map1 = (kind, i) => (kind === 'lights' ? i : to[kind].get(i) ?? i), out: any = { ...g }
  for (const k of LISTS) if (g[k]) { out[k] = (g[k] as Part[]).filter((_, i) => now.live[k].has(i)).map((p) => refer(k, p, f)); if (!out[k].length) delete out[k] }
  out.scenes = g.scenes?.map((s) => (s.nodes ? { ...s, nodes: s.nodes.map((i) => f('nodes', i)) } : s))
  return out
}

const pad = (n: number) => (n + 3) & ~3
/** One buffer out of several. With `squeeze` only what a view still shows of them is taken. */
function onePile(g: Gltf, take: (b: GBuffer) => boolean, squeeze: boolean): { g: Gltf; pile: Uint8Array[]; size: number } {
  const own = (g.buffers ?? []).map((b, i) => (take(b) && b[DATA] ? i : -1)).filter((i) => i >= 0), pile: Uint8Array[] = []
  if (!own.length || (own.length === 1 && own[0] === 0 && !squeeze)) { const d = own.length ? g.buffers![0][DATA]! : null; return { g, pile: d ? [d] : [], size: d?.length ?? 0 } }
  let size = 0; const push = (d: Uint8Array) => { const at = size; pile.push(d); size += d.length; if (pad(size) !== size) { pile.push(new Uint8Array(pad(size) - size)); size = pad(size) } return at }
  const rest = g.buffers!.map((_, i) => i).filter((i) => !own.includes(i)), to = (i: number) => (own.includes(i) ? 0 : rest.indexOf(i) + 1), whole = new Map<number, number>(), bits = new Map<string, number>()
  const place = (v: any) => {
    if (!own.includes(v.buffer)) return { ...v, buffer: to(v.buffer) }
    const from = v.byteOffset ?? 0, d = g.buffers![v.buffer][DATA]!
    let at: number
    if (squeeze) { const key = `${v.buffer},${from},${v.byteLength}`; if (!bits.has(key)) bits.set(key, push(d.subarray(from, from + v.byteLength))); at = bits.get(key)! }
    else { if (!whole.has(v.buffer)) whole.set(v.buffer, push(d)); at = whole.get(v.buffer)! + from }
    return { ...v, buffer: 0, byteOffset: at }
  }
  const views = (g.bufferViews ?? []).map((v) => { const packed = MESHOPT.find((n) => v.extensions?.[n]); const o = packed && !g.buffers![v.buffer][DATA] ? { ...v, buffer: to(v.buffer) } : place(v); if (packed) o.extensions = { ...v.extensions, [packed]: place(v.extensions![packed]) }; return o })
  return { g: { ...g, bufferViews: views, buffers: [{ ...g.buffers![own[0]], uri: undefined, byteLength: size }, ...rest.map((i) => g.buffers![i])] }, pile, size }
}
export function writeGlb(d: Doc, was: Gltf, clean = true): Bytes {
  const t = clean ? tidy(d.g, was) : d.g, { g, pile, size } = onePile(t, (b) => !b.uri || !!b[DATA], t !== d.g)
  const own = g.buffers?.[0] && size ? { ...g, buffers: [{ ...g.buffers[0], uri: undefined, byteLength: pile.length === 1 ? g.buffers[0].byteLength : size }, ...g.buffers.slice(1)] } : g
  const text = new TextEncoder().encode(JSON.stringify(own)), jn = pad(text.length), bn = pad(size), total = 12 + 8 + jn + (size ? 8 + bn : 0) + d.more.reduce((n, c) => n + 8 + c.data.length, 0)
  const out = new Uint8Array(total) as Bytes, v = new DataView(out.buffer); let at = 12
  v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, total, true)
  v.setUint32(at, jn, true); v.setUint32(at + 4, JSON_CHUNK, true); out.fill(32, at + 8 + text.length, at + 8 + jn); out.set(text, at + 8); at += 8 + jn
  if (size) { v.setUint32(at, bn, true); v.setUint32(at + 4, BIN_CHUNK, true); let to = at + 8; for (const p of pile) { out.set(p, to); to += p.length } at += 8 + bn }
  for (const c of d.more) { v.setUint32(at, c.data.length, true); v.setUint32(at + 4, c.type, true); out.set(c.data, at + 8); at += 8 + c.data.length }
  return out
}
/** As text. Files beside it stay as they are: what is new travels inside the text. */
export function writeGltf(d: Doc): Bytes {
  const had = d.raw ? new TextDecoder().decode(d.raw.subarray(0, 4096)) : '', gap = /^\ufeff?\s*\{\r?\n([ \t]+)/.exec(had)?.[1]
  const g = { ...d.g, ...(d.g.buffers && { buffers: d.g.buffers.map((b) => (b.uri || !b[DATA] ? b : { ...b, uri: 'data:application/octet-stream;base64,' + base64(b[DATA]!) })) }) }
  return new TextEncoder().encode(JSON.stringify(g, null, gap)) as Bytes
}
function base64(b: Uint8Array) { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s) }
/** Takes the pictures that lie beside the file into it. */
export function takeIn(g: Gltf, files: Map<string, Uint8Array>): Gltf {
  for (const [i, im] of (g.images ?? []).entries()) {
    const d = im.uri?.startsWith('data:') ? fromUri(im.uri) : im.uri ? files.get(nameOf(im.uri)) : undefined
    if (!d) continue
    let v: number; [g, v] = addBytes(g, d)
    const { uri, ...rest } = im; g = put(g, 'images', i, { ...rest, bufferView: v, mimeType: im.mimeType ?? pictureType(d) })
  }
  return g
}
export const pictureType = (d: Uint8Array) => (d[0] === 0x89 ? 'image/png' : d[0] === 0xff ? 'image/jpeg' : d[0] === 0x52 ? 'image/webp' : 'image/png')
export function addBytes(g: Gltf, d: Uint8Array, target?: number): [Gltf, number] {
  let b: number; [g, b] = add(g, 'buffers', { byteLength: d.length, [DATA]: d })
  return add(g, 'bufferViews', { buffer: b, byteLength: d.length, ...(target && { target }) })
}
const F32 = 5126, U32 = 5125, U16 = 5123
export function addNumbers(g: Gltf, d: Float32Array, type: 'VEC2' | 'VEC3' | 'VEC4', box = false): [Gltf, number] {
  const n = { VEC2: 2, VEC3: 3, VEC4: 4 }[type]; let v: number; [g, v] = addBytes(g, new Uint8Array(d.buffer, d.byteOffset, d.byteLength), 34962)
  const a: GAccessor = { bufferView: v, componentType: F32, count: d.length / n, type }
  if (box) { const lo = Array(n).fill(Infinity), hi = Array(n).fill(-Infinity); for (let i = 0; i < d.length; i++) { const k = i % n; if (d[i] < lo[k]) lo[k] = d[i]; if (d[i] > hi[k]) hi[k] = d[i] } a.min = lo; a.max = hi }
  return add(g, 'accessors', a)
}
export function addCorners(g: Gltf, d: Uint32Array | Uint16Array): [Gltf, number] { let v: number; [g, v] = addBytes(g, new Uint8Array(d.buffer, d.byteOffset, d.byteLength), 34963); return add(g, 'accessors', { bufferView: v, componentType: d instanceof Uint16Array ? U16 : U32, count: d.length, type: 'SCALAR' }) }
export const empty = (): Gltf => ({ asset: { version: '2.0', generator: 'Vein' }, scene: 0, scenes: [{}] })
export interface Shape { at: Float32Array; up?: Float32Array; uv?: Float32Array; tint?: Float32Array; face?: Uint32Array | Uint16Array; material?: number; points?: boolean }
export function addMesh(g: Gltf, name: string, shapes: Shape[]): [Gltf, number] {
  const primitives: GPrim[] = []
  for (const s of shapes) {
    const q: GPrim = { attributes: {} }, lay = (k: string, d: Float32Array | undefined, t: 'VEC2' | 'VEC3' | 'VEC4', box = false) => { if (d) [g, q.attributes[k]] = addNumbers(g, d, t, box) }
    lay('POSITION', s.at, 'VEC3', true); lay('NORMAL', s.up, 'VEC3'); lay('TEXCOORD_0', s.uv, 'VEC2'); lay('COLOR_0', s.tint, 'VEC3')
    if (s.face) [g, q.indices] = addCorners(g, s.face)
    if (s.material !== undefined) q.material = s.material
    if (s.points) q.mode = 0
    primitives.push(q)
  }
  return add(g, 'meshes', { name, primitives })
}
