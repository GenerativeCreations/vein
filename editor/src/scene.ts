/** The editor for 3D scenes: things are picked, moved, turned and resized right where they stand, and the panel says the same in numbers. */
import * as THREE from 'three'
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js'
import { PLYExporter } from 'three/examples/jsm/exporters/PLYExporter.js'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { extOf, h, icon, mac, type Ask, type Bytes, type Frame, type More, type Surface, type ToolId, type ToolState } from './kit'
import { Panel } from './panel'
import { add, addBytes, addLight, addMesh, double, empty, fresh, hang, idOf, isHidden, join, lightAt, lightsOf, named, pictureType, put, putLight, rootsOf, sceneOf, setRoots, takeIn, unhang, uses, walk, withLight, writeGlb, writeGltf, type Doc, type GLight, type GMaterial, type GNode, type Gltf } from './scenedoc'
import { matrixOf, MODELS, openScene, worlds } from './sceneread'
import { apart, View } from './sceneview'

const SHAPES: [string, string][] = [['box', 'Box'], ['ball', 'Ball'], ['cylinder', 'Cylinder'], ['cone', 'Cone'], ['ring', 'Ring'], ['floor', 'Floor']]
const LIGHTS: [string, string][] = [['directional', 'Sun'], ['point', 'Lamp'], ['spot', 'Spotlight']]
const turn = (q: number[]) => { const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...(q as [number, number, number, number]))); return [e.x, e.y, e.z].map((a) => (a * 180) / Math.PI) }
const unturn = (d: number[]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...(d.map((a) => (a * Math.PI) / 180) as [number, number, number]))).toArray()
const hex = (c: number[] | undefined, or = 1) => '#' + new THREE.Color().setRGB(c?.[0] ?? or, c?.[1] ?? or, c?.[2] ?? or, THREE.LinearSRGBColorSpace).getHexString()
const rgb = (s: string) => { const c = new THREE.Color(s); return [c.r, c.g, c.b].map((v) => +v.toFixed(6)) }
const near = (v: number) => +v.toPrecision(7)
type Three = 'position' | 'turn' | 'scale'

async function openIt(name: string, bytes: Bytes, frame: Frame): Promise<Surface> {
  const got = await openScene(name, bytes, (n) => frame.beside(n)), first = got.doc.g, back = got.back, doc: Doc = got.doc
  const glb = extOf(name) === 'gltf' || !doc.raw || back ? writeGlb({ ...doc, g: takeIn(first, got.files) }, first, false) : doc.raw
  // What a .blend holds and Vein does not read. Vein says so in the scene it makes of it.
  const lacks = ((first.asset.extras as { veinLacks?: string[] })?.veinLacks ?? []).filter((x) => typeof x === 'string'); if (lacks.length) { const a = { ...first.asset }; delete a.extras; first.asset = a }
  const lacking = lacks.length ? `The ${lacks.join(' and ')} in this Blender file ${lacks.join() === 'movement' ? 'is' : 'are'} not shown here, and will not be in the .glb.` : ''
  const stage = h('div', { class: 'scene', tabindex: '0' }), view = new View(stage, frame.light)
  try { await view.load(first, glb, got.files); view.follow(first) } catch (e) { view.close(); throw e }

  // ---- what is in here, and how it got there
  let g = first, rev = 0, last = 0, picks: number[] = [], live: Gltf | null = null, mode: 'translate' | 'rotate' | 'scale' = 'translate', snap = false
  const past: { g: Gltf; rev: number }[] = [], next: { g: Gltf; rev: number }[] = []
  const there = () => { const s = new Set<number>(); walk(g, (i) => s.add(i)); return s }
  const show = () => { view.follow(g); hold(); frame.touch(); list(); fill() }
  function edit(to: Gltf, done = true) {
    if (!done) { live ??= g; g = to; view.follow(g); frame.touch(); return }
    past.push({ g: live ?? g, rev }); if (past.length > 200) past.shift(); next.length = 0; live = null; g = to; rev = ++last; show()
  }
  /** A slider that came back to where it began says nothing, so what it tried out ends here. */
  function settle() { if (live) { g = live; live = null; show() } }
  function step(from: typeof past, to: typeof past) { settle(); const s = from.pop(); if (!s) return; to.push({ g, rev }); const ids = picks.map((i) => idOf(nodes()[i])); g = s.g; rev = s.rev; const t = there(); picks = ids.map(indexOf).filter((i) => t.has(i)); build(); show() }
  const nodes = () => g.nodes ?? [], obj = (i: number) => view.objs.get(idOf(nodes()[i]))!, indexOf = (id: number) => nodes().findIndex((n) => idOf(n) === id)
  const ups = () => { const m = new Map<number, number>(); walk(g, (i, up) => m.set(i, up)); return m }
  /** Without those that lie inside another one that is picked. */
  const tops = (l = picks) => { const m = ups(); return l.filter((i) => { for (let u = m.get(i) ?? -1; u >= 0; u = m.get(u) ?? -1) if (l.includes(u)) return false; return m.has(i) }) }
  const called = (i: number) => nodes()[i].name || (nodes()[i].mesh !== undefined && g.meshes![nodes()[i].mesh!].name) || `Part ${i + 1}`
  function pick(l: number[], open = true) { picks = [...new Set(l)]; if (open) { const m = ups(); for (const i of picks) for (let u = m.get(i) ?? -1; u >= 0; u = m.get(u) ?? -1) opened.add(idOf(nodes()[u])) } hold(); list(); build(); frame.touch() }
  /** What a click means: the whole thing, not the one screw that was hit. Files often have a few wrappers around everything, which do not count. */
  function whole(i: number): number {
    const m = ups(); let top = rootsOf(g), box = -1; if (skinned(i)) { const j = g.skins![nodes()[i].skin!].joints[0]; if (m.has(j)) i = j }
    while (top.length === 1 && nodes()[top[0]].mesh === undefined && lightAt(g, nodes()[top[0]]) === undefined && nodes()[top[0]].children?.length && !bony(top[0])) { box = top[0]; top = nodes()[box].children! }
    let at = i; while ((m.get(at) ?? -1) !== box && (m.get(at) ?? -1) >= 0) at = m.get(at)!
    return at
  }
  /** A figure and its bones move together or not at all. */
  const bony = (i: number): boolean => (nodes()[i].children ?? []).some((c) => nodes()[c].skin !== undefined)
  const skinned = (i: number) => nodes()[i].skin !== undefined
  const moving = (i: number) => (skinned(i) ? whole(i) : i)
  /** Figures whose bones are among these, but which lie elsewhere themselves. */
  const figures = (l: number[]) => { const m = ups(), inside = (i: number) => { for (let u = i; u >= 0; u = m.get(u) ?? -1) if (l.includes(u)) return true; return false }; return [...m.keys()].filter((i) => skinned(i) && !inside(i) && inside(g.skins![nodes()[i].skin!].joints[0])) }

  // ---- hands on the thing itself
  const { gizmo, pivot, orbit } = view; let start: { at: THREE.Matrix4; all: [number, THREE.Matrix4, THREE.Matrix4][] } | null = null
  function hold() {
    const l = tops(); view.outline(l.map((i) => idOf(nodes()[i]))); if (!l.length || frame.looking) { gizmo.detach(); return }
    if (l.length === 1) { const o = obj(l[0]); o.updateWorldMatrix(true, false); o.matrixWorld.decompose(pivot.position, pivot.quaternion, new THREE.Vector3()) }
    else { pivot.quaternion.identity(); pivot.position.copy(view.sphere(l.map(obj)).center) }
    pivot.scale.set(1, 1, 1); pivot.updateMatrixWorld(); gizmo.attach(pivot); gizmo.setMode(mode); gizmo.setSpace(mode === 'translate' ? 'world' : 'local'); steps()
  }
  function steps() { const c = view.cell / 10; gizmo.setTranslationSnap(snap ? c : null); gizmo.setRotationSnap(snap ? Math.PI / 12 : null); gizmo.setScaleSnap(snap ? 0.1 : null) }
  gizmo.addEventListener('mouseDown', () => { start = { at: pivot.matrixWorld.clone(), all: tops().map((i) => { const o = obj(i); return [i, o.matrixWorld.clone(), o.parent!.matrixWorld.clone().invert()] }) } })
  gizmo.addEventListener('objectChange', () => {
    if (!start) return
    // Several things keep their shape only when every side grows alike.
    if (mode === 'scale' && start.all.length > 1) { const s = pivot.scale, k = [s.x, s.y, s.z].sort((a, b) => Math.abs(Math.log(Math.abs(b) || 1e-6)) - Math.abs(Math.log(Math.abs(a) || 1e-6)))[0]; s.setScalar(k) }
    for (const k of ['x', 'y', 'z'] as const) if (Math.abs(pivot.scale[k]) < 1e-4) pivot.scale[k] = 1e-4
    pivot.updateMatrix(); const by = pivot.matrix.clone().multiply(start.at.clone().invert())
    for (const [i, was, up] of start.all) { const o = obj(i), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); up.clone().multiply(by.clone().multiply(was)).decompose(p, q, s); o.position.copy(p); if (mode === 'rotate') o.quaternion.copy(q); if (mode === 'scale') o.scale.copy(s) }
    view.world.updateMatrixWorld(true); fill(); view.touch()
  })
  gizmo.addEventListener('mouseUp', () => { if (!start) return; const all = start.all; start = null; let to = g; for (const [i] of all) { const o = obj(i); to = placed(to, i, { ...(mode === 'translate' && { translation: o.position.toArray() }), ...(mode === 'rotate' && { translation: o.position.toArray(), rotation: o.quaternion.toArray() }), ...(mode === 'scale' && { translation: o.position.toArray(), scale: o.scale.toArray() }) }) } if (!all.length || JSON.stringify(all.map(([i]) => to.nodes![i])) === JSON.stringify(all.map(([i]) => g.nodes![i]))) return hold(); edit(to) })
  /** A node with a new place. One that had its place as a table of 16 numbers gets it in three parts. */
  function placed(to: Gltf, i: number, by: Pick<GNode, 'translation' | 'rotation' | 'scale'>): Gltf {
    const n = { ...to.nodes![i] }; if (n.matrix) {
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), was = matrixOf(n); apart(was, p, q, s); const parts = new THREE.Matrix4().compose(p, q, s), big = Math.max(...was.elements.slice(0, 11).map(Math.abs))
      // A slanted one does not come apart into place, turn and size. It stays a table, and is moved as a whole.
      if (parts.determinant() && was.elements.some((v, k) => k < 12 && Math.abs(v - parts.elements[k]) > 1e-5 * big)) { const by2 = matrixOf({ translation: p.toArray(), rotation: q.toArray(), scale: s.toArray(), ...by }); return put(to, 'nodes', i, { ...n, matrix: by2.multiply(parts.invert()).multiply(was).toArray().map((v, k) => (k % 4 === 3 ? +(k === 15) : near(v))) }) }
      n.translation = p.toArray(); n.rotation = q.toArray(); n.scale = s.toArray(); delete n.matrix }
    for (const k of ['translation', 'rotation', 'scale'] as const) if (by[k]) n[k] = by[k]!.map(near)
    return put(to, 'nodes', i, n)
  }
  let down: [number, number] | null = null, flying = false; const held = new Set<string>()
  stage.addEventListener('pointerdown', (e) => {
    stage.focus({ preventScroll: true }); down = e.button === 0 && !gizmo.axis ? [e.clientX, e.clientY] : null
    if (e.button === 2) { flying = true; orbit.enabled = false; stage.setPointerCapture(e.pointerId); fly() }
  })
  stage.addEventListener('pointermove', (e) => { if (!flying) return; const d = view.camera.position.distanceTo(orbit.target), way = new THREE.Euler().setFromQuaternion(view.camera.quaternion, 'YXZ'); way.y -= e.movementX * 0.003; way.x = Math.max(-1.55, Math.min(1.55, way.x - e.movementY * 0.003)); view.camera.quaternion.setFromEuler(way); orbit.target.copy(view.camera.position).add(new THREE.Vector3(0, 0, -d).applyQuaternion(view.camera.quaternion)); view.touch() })
  const land = () => { if (flying) { flying = false; held.clear(); orbit.enabled = true; view.reach() } }
  stage.addEventListener('pointerup', (e) => {
    if (e.button === 2) return land()
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) { down = null; return } down = null
    const hit = view.hit(e.clientX, e.clientY); if (!hit) { if (!e.shiftKey) pick([]); return }
    const i = whole(indexOf(hit.id)); pick(e.shiftKey ? (picks.includes(i) ? picks.filter((x) => x !== i) : [...picks, i]) : [i])
  })
  // A double click goes one step into what is picked.
  stage.addEventListener('dblclick', (e) => { const hit = view.hit(e.clientX, e.clientY); if (!hit) return; const m = ups(), path: number[] = []; for (let i = indexOf(hit.id); i >= 0; i = m.get(i) ?? -1) path.unshift(i); const at = path.indexOf(before), i = path[Math.min(path.length - 1, at + 1)]; pick([moving(i)]); before = i })
  let before = -1; stage.addEventListener('click', () => { if (picks.length === 1 && !picks.includes(before)) { const m = ups(); let u = before; while (u >= 0 && u !== picks[0]) u = m.get(u) ?? -1; if (u < 0) before = picks[0] } })
  stage.addEventListener('contextmenu', (e) => e.preventDefault()); stage.addEventListener('pointercancel', land); stage.addEventListener('blur', land)
  let flew = 0
  function fly() { flew = performance.now(); const go = () => { if (!flying) return; const t = performance.now(), s = Math.min(0.1, (t - flew) / 1000) * view.sphere().radius * (held.has('shift') ? 2.4 : 0.8); flew = t; const v = new THREE.Vector3(+held.has('d') - +held.has('a'), +held.has('e') - +held.has('q'), +held.has('s') - +held.has('w')); if (v.lengthSq()) { v.multiplyScalar(s).applyQuaternion(view.camera.quaternion); view.camera.position.add(v); orbit.target.add(v); view.touch() } requestAnimationFrame(go) }; go() }
  stage.addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()))
  stage.addEventListener('keydown', (e) => {
    const c = mac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(); if (flying) { held.add(k); e.preventDefault(); return }
    if (c && k === 'z') (e.shiftKey ? redo : undo)(); else if (c && k === 'y') redo(); else if (frame.looking) { if (k === 'f' && !c) view.look(); else return }
    else if (c && k === 'd') copy(); else if (c && k === 'a') pick([...new Set(rootsOf(g).length ? [...there()].filter((i) => whole(i) === i) : [])]); else if (c && k === 'g') e.shiftKey ? ungroup() : group(); else if (c && k === 'c') { clip = tops(); return } else if (c && k === 'v') copy(clip.filter((i) => there().has(i)))
    else if (c || e.altKey) return; else if (k === 'w' || k === 'g') set('translate'); else if (k === 'e') set('rotate'); else if (k === 'r' || k === 's') set('scale'); else if (k === 'f') look(); else if (k === 'delete' || k === 'backspace') remove(); else if (k === 'escape') pick([]); else if (k === 'h') hide()
    else if (k.startsWith('arrow') && picks.length) nudge(k, e.shiftKey); else return
    e.preventDefault(); e.stopPropagation()
  })
  let clip: number[] = []
  const undo = () => step(past, next), redo = () => step(next, past), set = (m: typeof mode) => { mode = m; hold(); frame.touch() }, look = () => view.look(picks.length ? tops().map(obj) : undefined)
  /** Along the floor, as seen from here. */
  function nudge(k: string, far: boolean) { const d = view.camera.getWorldDirection(new THREE.Vector3()), side = Math.abs(d.x) > Math.abs(d.z), f = side ? new THREE.Vector3(Math.sign(d.x), 0, 0) : new THREE.Vector3(0, 0, Math.sign(d.z) || -1), r = new THREE.Vector3(-f.z, 0, f.x), v = (k === 'arrowup' ? f : k === 'arrowdown' ? f.negate() : k === 'arrowright' ? r : r.negate()).multiplyScalar((view.cell / 10) * (far ? 10 : 1)); shiftBy(() => v) }
  function shiftBy(by: (i: number) => THREE.Vector3) { const w = worlds(g), m = ups(); let to = g; for (const i of tops()) { const p = new THREE.Vector3().setFromMatrixPosition(w.get(i)!).add(by(i)); const u = m.get(i)!; if (u >= 0) p.applyMatrix4(w.get(u)!.clone().invert()); to = placed(to, i, { translation: p.toArray() }) } if (to !== g) edit(to) }
  function remove() { const l = [...tops(), ...figures(tops())]; if (!l.length) return; picks = []; edit(unhang(g, new Set(l))); build() }
  function copy(l = tops()) { if (!l.length) return; const m = ups(), lead = l.length; l = [...l, ...figures(l)]; let to: Gltf, made: number[]; [to, made] = double(g, l); made.forEach((i, k) => { to = hang(to, [i], m.get(l[k]) ?? -1); to = put(to, 'nodes', i, { ...to.nodes![i], name: free(called(l[k])) }) }); edit(to); made = made.slice(0, lead); pick(made); frame.say(made.length > 1 ? `${made.length} copies stand in the same place. Drag them away.` : 'The copy stands in the same place. Drag it away.') }
  const free = (n: string) => { const had = new Set(nodes().map((x) => x.name)), s = n.replace(/ \d+$/, ''); let k = 2; while (had.has(`${s} ${k}`)) k++; return had.has(n) ? `${s} ${k}` : n }
  function hide(l = picks) { if (!l.length) return; l = [...l, ...figures(l)]; const on = l.every((i) => isHidden(nodes()[i])); let to = uses(g, 'KHR_node_visibility'); for (const i of l) { const { KHR_node_visibility: _, ...e } = to.nodes![i].extensions ?? {}, n: GNode = { ...to.nodes![i], extensions: on ? e : { ...e, KHR_node_visibility: { visible: false } } }; if (!Object.keys(n.extensions!).length) delete n.extensions; to = put(to, 'nodes', i, n) } edit(to) }
  /** Puts things under another one, and leaves them where they are seen. */
  function under(to: Gltf, l: number[], up: number): Gltf { const w = worlds(to), inv = up < 0 ? new THREE.Matrix4() : w.get(up)!.clone().invert(); to = hang(unhang(to, new Set(l)), l, up); for (const i of l) { const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); inv.clone().multiply(w.get(i)!).decompose(p, q, s); to = placed(to, i, { translation: p.toArray(), rotation: q.toArray(), scale: s.toArray() }) } return to }
  function group() { const l = tops(); if (!l.length) return; const m = ups(), up = m.get(l[0]) ?? -1, c = view.sphere(l.map(obj)).center; if (up >= 0) c.applyMatrix4(worlds(g).get(up)!.clone().invert()); let to: Gltf, n: number; [to, n] = add(g, 'nodes', { name: free('Group'), translation: c.toArray().map(near) }); to = under(hang(to, [n], up), l, n); edit(to); pick([n]) }
  function ungroup() { const i = picks[0], kids = i === undefined ? [] : nodes()[i].children ?? []; if (!kids.length || nodes()[i].mesh !== undefined || lightAt(g, nodes()[i]) !== undefined || bony(i)) { frame.say('Pick a group first.'); return } edit(unhang(under(g, kids, ups().get(i)!), new Set([i]))); pick(kids) }
  function ground() { shiftBy((i) => { const b = view.box(obj(i)); return new THREE.Vector3(0, b.isEmpty() ? 0 : -b.min.y, 0) }) }
  function centre() { const l = tops(); if (!l.length) return; const c = view.sphere(l.map(obj)).center; shiftBy(() => new THREE.Vector3(-c.x, 0, -c.z)) }

  // ---- new things
  /** Where the middle of the view meets something, or the floor. */
  function spot(x?: number, y?: number): THREE.Vector3 { const r = stage.getBoundingClientRect(), a = x ?? r.left + r.width / 2, b = y ?? r.top + r.height / 2, hit = view.hit(a, b); if (hit && lightAt(g, nodes()[indexOf(hit.id)]) === undefined) return hit.at; const p = view.aim(a, b).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()); return p && p.distanceTo(view.camera.position) < view.sphere().radius * 12 + 20 ? p : orbit.target.clone() }
  const good = () => { const empty = !nodes().some((n) => n.mesh !== undefined), v = view.camera.position.distanceTo(orbit.target) / 5, p = 10 ** Math.floor(Math.log10(v)); return empty ? 1 : v / p >= 5 ? 5 * p : v / p >= 2 ? 2 * p : p }
  async function put3(kind: string, at?: THREE.Vector3): Promise<number> {
    // A floor lies under everything, whatever is in the middle of the view.
    if (kind === 'floor' && !at) { const all = view.box(view.world); if (!all.isEmpty()) { at = all.getCenter(new THREE.Vector3()); at.y = all.min.y } }
    const size = good(), where = at ?? spot(), light = LIGHTS.find(([k]) => k === kind); let to = g, n: number, k: number
    if (light) {
      // Brightness falls off with distance, so a larger scene needs a stronger lamp.
      const r = view.sphere().radius, power = kind === 'directional' ? 3 : near(Math.max(1, +(r * r * 12).toPrecision(2)))
      ;[to, k] = addLight(to, { type: kind as GLight['type'], name: light[1], color: [1, 1, 1], intensity: near(power / view.dim), ...(kind === 'spot' && { spot: { innerConeAngle: 0.4, outerConeAngle: 0.6 } }) })
      const q = new THREE.Object3D(); q.position.copy(where).add(new THREE.Vector3(r * 0.5, r * 1.1, r * 0.6)); q.up.set(0, 1, 0); q.rotation.copy(new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().lookAt(q.position, where, q.up)))
      ;[to, n] = add(to, 'nodes', { name: free(light[1]), translation: q.position.toArray().map(near), ...(kind !== 'point' && { rotation: q.quaternion.toArray().map(near) }), extensions: withLight(k) })
    } else {
      const s = size / 2, geo = kind === 'ball' ? new THREE.SphereGeometry(s, 48, 32) : kind === 'cylinder' ? new THREE.CylinderGeometry(s, s, size, 48) : kind === 'cone' ? new THREE.ConeGeometry(s, size, 48) : kind === 'ring' ? new THREE.TorusGeometry(s * 0.7, s * 0.3, 24, 64).rotateX(Math.PI / 2) : kind === 'floor' ? new THREE.PlaneGeometry(size * 10, size * 10).rotateX(-Math.PI / 2) : new THREE.BoxGeometry(size, size, size)
      const name = free(SHAPES.find(([v]) => v === kind)?.[1] ?? 'Box'), tall = kind === 'ring' ? s * 0.3 : kind === 'floor' ? 0 : s, a = geo.attributes
      let o = empty(), c: number, made: number[]; [o, c] = add(o, 'materials', { name, pbrMetallicRoughness: { baseColorFactor: kind === 'floor' ? [0.35, 0.36, 0.38, 1] : [0.6, 0.6, 0.62, 1], metallicFactor: 0, roughnessFactor: 0.6 } })
      ;[o, k] = addMesh(o, name, [{ at: a.position.array as Float32Array, up: a.normal.array as Float32Array, uv: a.uv.array as Float32Array, face: new Uint16Array(geo.index!.array), material: c }]); [o, n] = add(o, 'nodes', { name, mesh: k, translation: [where.x, where.y + tall, where.z].map(near) })
      ;[to, made] = await insert(setRoots(o, [n])); n = made[0]; geo.dispose()
    }
    to = hang(to, [n], -1); edit(to); pick([n]); if (!frame.looking && view.triangles < 20000 && past.length === 1 && !first.meshes) view.look()
    return n
  }
  /** Another scene joins this one. What it shows goes through the same door as a file does, under the numbers it has in here. */
  async function insert(other: Gltf): Promise<[Gltf, number[]]> {
    const [to, tops] = join(g, other)
    await view.load(named(other, to), writeGlb({ g: other, raw: null, more: [] }, other, false), new Map())
    return [to, tops]
  }
  async function model(file?: { name: string; bytes: Bytes } | null, at?: THREE.Vector3) {
    file ??= await frame.pick(MODELS.split(' ').filter((e) => e !== 'blend').map((e) => '.' + e).join()); if (!file) return
    try {
      const o = await openScene(file.name, file.bytes, async () => new Map()), where = at ?? spot(), stem = file.name.replace(/\.[^.]+$/, ''); let to: Gltf, tops: number[], n: number
      ;[to, tops] = await insert(o.doc.g); [to, n] = add(to, 'nodes', { name: free(stem), children: tops })
      to = hang(to, [n], -1); edit(to); const b = view.box(obj(n)); if (!b.isEmpty()) { const c = b.getCenter(new THREE.Vector3()); g = placed(g, n, { translation: [where.x - c.x, where.y - b.min.y, where.z - c.z] }); show() }
      pick([n]); if (o.missing.length) frame.say(`${file.name} is in, without ${lack(o.missing)}. Put it into the scene's folder and edit it there first to keep those.`)
    } catch (e) { frame.say(`${file.name} was not added. ` + (e instanceof Error ? e.message : e)) }
  }
  stage.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files') && !frame.looking) e.preventDefault() })
  stage.addEventListener('drop', async (e) => { const f = e.dataTransfer?.files[0]; if (!f || frame.looking) return; e.preventDefault(); e.stopPropagation(); const bytes = new Uint8Array(await f.arrayBuffer()); if (/^image\//.test(f.type)) { const hit = view.hit(e.clientX, e.clientY); if (hit) { pick([indexOf(hit.id)]); await cover(bytes, f.name) } } else await model({ name: f.name, bytes }, spot(e.clientX, e.clientY)) })

  // ---- what things are made of
  let part = 0
  const prims = (i = picks[0]) => (i === undefined || nodes()[i]?.mesh === undefined ? [] : g.meshes![nodes()[i].mesh!].primitives)
  const matOf = (i = picks[0]) => prims(i)[Math.min(part, prims(i).length - 1)]?.material, mat = (): GMaterial => { const m = matOf(); return m === undefined ? {} : g.materials![m] }
  const shared = () => { const m = matOf(); let n = 0; if (m !== undefined) walk(g, (i) => { if (prims(i).some((q) => q.material === m)) n++ }); return n }
  function paint(change: (m: GMaterial) => GMaterial, done = true, from = g) { let to = from, m = matOf(); if (!prims().length) return; if (m === undefined) { const k = nodes()[picks[0]].mesh!; [to, m] = add(to, 'materials', { name: called(picks[0]) }); const at = Math.min(part, prims().length - 1); to = put(to, 'meshes', k, { ...to.meshes![k], primitives: to.meshes![k].primitives.map((q, i) => (i === at ? { ...q, material: m } : q)) }) } const n = shared(), id = idOf(g.materials?.[m] ?? {}); edit(put(to, 'materials', m, change(to.materials![m])), done); if (done && n > 1 && !told.has(id)) { told.add(id); frame.say(`${n} things share this material, so all of them changed.`) } }
  const told = new Set<number>()
  const pbr = (m: GMaterial, p: object): GMaterial => ({ ...m, pbrMetallicRoughness: { ...m.pbrMetallicRoughness, ...p } }), base = () => mat().pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1]
  /** This one alone gets a material, and a list of shapes that names it, of its own. */
  function own() { const i = picks[0], m = matOf(); if (i === undefined || m === undefined) return; const k = nodes()[i].mesh!, at = Math.min(part, prims().length - 1); let to: Gltf, c: number, s: number; [to, c] = add(g, 'materials', { ...fresh(g.materials![m]), name: free2(g.materials![m].name || called(i)) }); [to, s] = add(to, 'meshes', { ...to.meshes![k], primitives: to.meshes![k].primitives.map((q, j) => (j === at ? { ...q, material: c } : q)) }); edit(put(to, 'nodes', i, { ...to.nodes![i], mesh: s })); build() }
  const free2 = (n: string) => { const had = new Set(g.materials!.map((x) => x.name)); let k = 2; while (had.has(`${n} ${k}`)) k++; return `${n} ${k}` }
  async function cover(bytes?: Bytes, name = 'Picture') {
    if (!bytes) { const f = await frame.pick('.png,.jpg,.jpeg'); if (!f) return; bytes = f.bytes; name = f.name }
    const kind = pictureType(bytes); if (!prims().length) return; if (bytes[0] !== 0x89 && bytes[0] !== 0xff) { frame.say('Only PNG and JPEG pictures fit on a 3D model.'); return }
    if (prims()[Math.min(part, prims().length - 1)].attributes.TEXCOORD_0 === undefined) { frame.say('This shape does not say how a picture lies on it, so it cannot take one.'); return }
    let to: Gltf, v: number, im: number, t: number; [to, v] = addBytes(g, bytes); [to, im] = add(to, 'images', { name, bufferView: v, mimeType: kind }); [to, t] = add(to, 'textures', { source: im })
    try { await view.picture(idOf(to.textures![t]), bytes, kind) } catch (e) { frame.say((e as Error).message); return }
    paint((m) => pbr(m, { baseColorTexture: { index: t }, baseColorFactor: [1, 1, 1, base()[3]] }), true, to); build()
  }
  const lightIx = () => (picks.length ? lightAt(g, nodes()[picks[0]]) : undefined), lamp = () => lightsOf(g)[lightIx()!]
  const shine = (by: Partial<GLight>, done = true) => edit(putLight(g, lightIx()!, { ...lamp(), ...by }), done)
  const world = () => g.scenes?.[sceneOf(g)]?.extras?.vein ?? {}, air = (by: object, done = true) => { let to = g.scenes?.length ? g : setRoots(g, rootsOf(g)); const k = sceneOf(to); edit({ ...to, scenes: to.scenes!.map((s, i) => (i === k ? { ...s, extras: { ...s.extras, vein: { ...world(), ...by } } } : s)) }, done) }

  // ---- the panel
  const pn = new Panel(), tree = h('div', { class: 'scenetree', role: 'tree', 'aria-label': 'What is in the scene', tabindex: '0' }), body = h('div', { class: 'look' }), side = h('div', { class: 'sceneside' }, tree, body), opened = new Set<number>()
  let painted = '', shut = new Map<number, HTMLElement>()
  function list() {
    const rows: { i: number; deep: number; kids: boolean }[] = [], go = (i: number, deep: number) => { const n = nodes()[i]; if (!n || rows.length >= 1500) return; const kids = !!n.children?.length; rows.push({ i, deep, kids }); if (kids && opened.has(idOf(n))) for (const c of n.children!) go(c, deep + 1) }
    for (const i of rootsOf(g)) go(i, 0)
    const now = rows.map((r) => `${r.i},${r.deep},${r.kids},${called(r.i)},${isHidden(nodes()[r.i])},${opened.has(idOf(nodes()[r.i]))}`).join('|')
    if (now !== painted) {
      painted = now; shut = new Map()
      tree.replaceChildren(...rows.map(({ i, deep, kids }) => {
        const n = nodes()[i], id = idOf(n), lit = lightAt(g, n) !== undefined
        const row = h('div', { class: 'node' + (isHidden(n) ? ' off' : ''), role: 'treeitem', draggable: 'true', style: `padding-left:${6 + deep * 13}px`, title: called(i),
          onclick: (e: MouseEvent) => { const j = indexOf(id); pick(e.shiftKey || (mac ? e.metaKey : e.ctrlKey) ? (picks.includes(j) ? picks.filter((x) => x !== j) : [...picks, j]) : [j]); before = j }, ondblclick: () => look(),
          ondragstart: (e: DragEvent) => { if (!picks.includes(indexOf(id))) pick([indexOf(id)]); e.dataTransfer!.setData('text/x-node', String(id)) }, ondragover: (e: DragEvent) => { if (e.dataTransfer!.types.includes('text/x-node')) { e.preventDefault(); row.classList.add('into') } }, ondragleave: () => row.classList.remove('into'), ondrop: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); row.classList.remove('into'); into(indexOf(id)) } },
          h('span', { class: 'twist', onclick: (e: Event) => { if (!kids) return; e.stopPropagation(); opened.has(id) ? opened.delete(id) : opened.add(id); list() } }, kids ? (opened.has(id) ? '▾' : '▸') : ''), h('span', { class: 'kind' }, lit ? '☀' : n.mesh !== undefined ? '◆' : n.camera !== undefined ? '◎' : '▢'), h('span', { class: 'nm' }, called(i)),
          h('button', { class: 'eye', title: isHidden(n) ? 'Show' : 'Hide', 'aria-label': isHidden(n) ? 'Show' : 'Hide', onclick: (e: Event) => { e.stopPropagation(); hide([indexOf(id)]) } }, icon('eye')))
        shut.set(i, row); return row
      }), ...(rows.length >= 1500 ? [h('div', { class: 'node' }, 'Only the first 1,500 are listed.')] : []))
    }
    for (const [i, r] of shut) { const on = picks.includes(i); r.classList.toggle('on', on); r.setAttribute('aria-selected', String(on)) }
    if (picks.length === 1) shut.get(picks[0])?.scrollIntoView({ block: 'nearest' })
  }
  tree.addEventListener('dragover', (e) => e.preventDefault()); tree.addEventListener('drop', () => into(-1))
  function into(up: number) { const m = ups(); for (let u = up; u >= 0; u = m.get(u) ?? -1) if (picks.includes(u)) return; const l = tops().filter((i) => m.get(i) !== up); if (!l.length) return; if (up >= 0) opened.add(idOf(nodes()[up])); edit(under(g, l, up)) }
  tree.addEventListener('keydown', (e) => { const l = [...shut.keys()], at = l.indexOf(picks[0]), to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : -1; if (to >= 0 && to < l.length) pick([l[to]], false); else if (e.key === 'ArrowRight' && at >= 0) { opened.add(idOf(nodes()[l[at]])); list() } else if (e.key === 'ArrowLeft' && at >= 0) { opened.delete(idOf(nodes()[l[at]])); list() } else if (e.key === 'Delete' || e.key === 'Backspace') remove(); else return; e.preventDefault(); e.stopPropagation() })
  /** What is on the screen counts, also in the middle of a drag. */
  const read = (k: Three): number[] => { const i = picks[0], o = i === undefined ? undefined : obj(i); if (!o) return [0, 0, 0]; return k === 'position' ? o.position.toArray() : k === 'scale' ? o.scale.toArray() : turn(o.quaternion.toArray()) }
  const write = (i: number, k: Three, v: number[]) => { if (v.some((x) => !Number.isFinite(x)) || (k === 'scale' && v.some((x) => x === 0))) return; edit(placed(g, i, k === 'position' ? { translation: v } : k === 'scale' ? { scale: v } : { rotation: unturn(v) })) }
  const trio = (label: string, k: Three, unit: string) => h('div', { class: 'trio', role: 'group', 'aria-label': label }, h('span', {}, label), ...[0, 1, 2].map((a) => pn.text(`${label} ${'XYZ'[a]}${unit}`, () => String(+read(k)[a].toFixed(6) && +read(k)[a].toPrecision(5)), (t) => { const r = read(k), v = parseFloat(t.replace(',', '.')); if (!Number.isFinite(v)) return fill(); r[a] = v; write(picks[0], k, r) }).querySelector('input')!))
  function fill() { pn.fill() }
  function build() {
    pn.clear(); const i = picks[0], out: (HTMLElement | null)[] = []; part = 0
    if (i === undefined) {
      out.push(pn.head('Surroundings'), pn.row('Sky', pn.color('Sky color', () => '#' + (view.scene.background as THREE.Color).getHexString(), (v) => air({ sky: v }))), pn.slide('Light from all around', 0, 200, () => Math.round(view.scene.environmentIntensity * 100), (v, d) => air({ around: v / 100 }, d)),
        lacking ? h('p', { class: 'small' }, lacking) : null, h('p', { class: 'small' }, 'Other programs may not show the sky and this light. Lamps and the sun they do.'), h('p', { class: 'small' }, `Click a thing to pick it, double-click to go deeper. Drag to look around, ${mac ? 'hold shift' : 'hold Shift'} to slide, scroll to come closer. Hold the right button and use W A S D to walk.`))
    } else if (picks.length > 1) out.push(pn.head(`${picks.length} things`), pn.button('Group them', group), pn.button('Duplicate', () => copy()), pn.button('Stand on the floor', ground), pn.button('Delete', remove))
    else {
      out.push(pn.text('Name', () => called(i), (v) => edit(put(g, 'nodes', i, { ...nodes()[i], name: v }))))
      if (skinned(i)) out.push(h('p', { class: 'small' }, 'A figure moves with its bones. Pick what it lies in to move it.')); else out.push(trio('Place', 'position', ''), trio('Turn', 'turn', ', degrees'), trio('Size', 'scale', ', times'))
      if (lightIx() !== undefined) {
        const l = lamp(), high = Math.max(10, (l.intensity ?? 1) * 4); out.push(pn.head(LIGHTS.find(([k]) => k === l.type)?.[1] ?? 'Light'), pn.row('Color', pn.color('Light color', () => hex(lamp().color), (v) => shine({ color: rgb(v) }))), pn.slide('Brightness', 0, 100, () => Math.round(((lamp().intensity ?? 1) / high) * 100), (v, d) => shine({ intensity: near((v / 100) * high) }, d)))
        if (l.type === 'spot') out.push(pn.slide('Width of the beam', 2, 89, () => Math.round(((lamp().spot?.outerConeAngle ?? Math.PI / 4) * 180) / Math.PI), (v, d) => { const o = lamp().spot?.outerConeAngle ?? Math.PI / 4, r = (v * Math.PI) / 180; shine({ spot: { ...lamp().spot, outerConeAngle: r, innerConeAngle: ((lamp().spot?.innerConeAngle ?? 0) / o) * r } }, d) }), pn.slide('Soft edge', 0, 100, () => Math.round(100 * (1 - (lamp().spot?.innerConeAngle ?? 0) / (lamp().spot?.outerConeAngle ?? Math.PI / 4))), (v, d) => shine({ spot: { ...lamp().spot, innerConeAngle: near((lamp().spot?.outerConeAngle ?? Math.PI / 4) * (1 - v / 100) * 0.9999) } }, d)))
      }
      if (prims().length) out.push(...stuff())
      out.push(pn.two(pn.button('Duplicate', () => copy()), pn.button('Delete', remove)), pn.button('Stand on the floor', ground))
    }
    body.replaceChildren(...out.filter((x): x is HTMLElement => !!x)); fill()
  }
  function stuff(): (HTMLElement | null)[] {
    const q = prims(), n = shared(), glow = () => mat().extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1, bright = () => Math.max(...(mat().emissiveFactor ?? [0]))
    return [pn.head('Material'),
      n > 1 ? h('p', { class: 'small' }, `${n} things share this material, so all of them change.`) : null, n > 1 ? pn.button('Change only this one', own) : null,
      q.length > 1 ? pn.row('Part', pn.pick('Part', q.map((p, k): [string, string] => [String(k), (p.material !== undefined && g.materials![p.material].name) || `Part ${k + 1}`]), () => String(part), (v) => { const k = +v; build(); part = k; fill() })) : null,
      pn.row('Color', pn.color('Color', () => hex(base()), (v) => paint((m) => pbr(m, { baseColorFactor: [...rgb(v), base()[3]] })))),
      pn.two(pn.button(mat().pbrMetallicRoughness?.baseColorTexture ? 'Other picture' : 'Put a picture on it', () => void cover()), mat().pbrMetallicRoughness?.baseColorTexture ? pn.button('Take it off', () => { paint((m) => { const { baseColorTexture: _, ...p } = m.pbrMetallicRoughness!; return { ...m, pbrMetallicRoughness: p } }); build() }) : null),
      pn.slide('Metal', 0, 100, () => Math.round((mat().pbrMetallicRoughness?.metallicFactor ?? 1) * 100), (v, d) => paint((m) => pbr(m, { metallicFactor: v / 100 }), d)),
      pn.slide('Roughness', 0, 100, () => Math.round((mat().pbrMetallicRoughness?.roughnessFactor ?? 1) * 100), (v, d) => paint((m) => pbr(m, { roughnessFactor: v / 100 }), d)),
      pn.slide('See-through', 0, 100, () => (mat().alphaMode === 'BLEND' ? Math.round((1 - base()[3]) * 100) : 0), (v, d) => paint((m) => { const o = pbr(m, { baseColorFactor: [...base().slice(0, 3), 1 - v / 100] }); if (v) o.alphaMode = 'BLEND'; else if (o.alphaMode === 'BLEND') delete o.alphaMode; return o }, d)),
      pn.row('Glow color', pn.color('Glow color', () => hex(mat().emissiveFactor, 0), (v) => paint((m) => ({ ...m, emissiveFactor: rgb(v) })))),
      pn.slide('Glow', 0, 100, () => (bright() ? Math.round(glow() * 10) : 0), (v, d) => paint((m) => ({ ...m, emissiveFactor: bright() ? m.emissiveFactor : [1, 1, 1], extensions: { ...m.extensions, KHR_materials_emissive_strength: { emissiveStrength: v / 10 } } }), d, v ? uses(g, 'KHR_materials_emissive_strength') : g))]
  }

  side.addEventListener('pointerup', () => setTimeout(settle, 50))

  // ---- saving
  const native = () => /^(glb|gltf)$/.test(extOf(frame.name))
  let ready: { rev: number; bytes: Bytes } | null = null
  const lack = (l: string[]) => (l.length === 1 ? l[0] : `${l.length} files that belong to it`)
  const shapes = () => { const c = new THREE.Group(); view.world.updateMatrixWorld(true); view.world.traverseVisible((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; let q = m.geometry; if ((m as THREE.SkinnedMesh).isSkinnedMesh || m.morphTargetInfluences?.length) { const p = q.attributes.position, a = new Float32Array(p.count * 3), v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) m.getVertexPosition(i, v).toArray(a, i * 3); q = q.clone(); q.morphAttributes = {}; q.setAttribute('position', new THREE.BufferAttribute(a, 3)); q.computeVertexNormals() } const k = new THREE.Mesh(q, m.material); k.name = called(indexOf(view.node.get(m) ?? view.node.get(m.parent!) ?? 0)) || 'Object'; k.applyMatrix4(m.matrixWorld); c.add(k) }); c.updateMatrixWorld(true); if (!c.children.length) throw new Error('There are no shapes to save.'); return c }
  async function save(as?: string): Promise<Bytes> {
    const e = as ?? extOf(frame.name), now = g
    if (as === 'png') return view.shot()
    if (as === 'obj' && extOf(frame.name) !== 'obj') return new TextEncoder().encode(new OBJExporter().parse(shapes())) as Bytes
    if (as === 'stl') { const c = shapes(); c.rotation.x = Math.PI / 2; c.updateMatrixWorld(true); const v = new STLExporter().parse(c, { binary: true }); return new Uint8Array(v.buffer as ArrayBuffer, v.byteOffset, v.byteLength) }
    if (as === 'ply') return new Uint8Array(await new Promise<ArrayBuffer>((ok) => new PLYExporter().parse(shapes(), (r) => ok(r as ArrayBuffer), { binary: true, littleEndian: true })))
    if (as === 'obj') return new TextEncoder().encode(new OBJExporter().parse(shapes())) as Bytes
    if (e === 'gltf') return now === first && doc.raw ? doc.raw : writeGltf({ ...doc, g: now })
    if (e === 'glb' || e === 'vrm' || !back) { if (now === first && doc.raw && extOf(name) === e) return doc.raw; return writeGlb({ ...doc, g: takeIn(now, got.files) }, first) }
    if (ready?.rev === rev) return ready.bytes
    const b = now === first ? doc.raw : back.write(now); if (!b) throw new Error('This change does not fit into the file.'); return b
  }
  const fits = () => native() || extOf(frame.name) === 'vrm' || (!!back && (g === first || back.fits(g)))
  const surface: Surface = {
    el: stage, side,
    state(id: ToolId): ToolState | undefined {
      if (id === 'undo') return { able: past.length > 0 }; if (id === 'redo') return { able: next.length > 0 }
      if (id === 'add') return { options: [...SHAPES, ...LIGHTS, ['model', 'Another 3D file…']] }
      if (id === 'move') return { on: mode === 'translate' }; if (id === 'turn') return { on: mode === 'rotate' }; if (id === 'scale') return { on: mode === 'scale' }
      if (id === 'snap') return { on: snap }; if (id === 'focus') return {}; if (id === 'delete') return { able: picks.length > 0 }
      return undefined
    },
    run(id, v) {
      if (id === 'undo') undo(); else if (id === 'redo') redo(); else if (id === 'move') set('translate'); else if (id === 'turn') set('rotate'); else if (id === 'scale') set('scale'); else if (id === 'snap') { snap = !snap; steps() } else if (id === 'focus') look(); else if (id === 'delete') remove()
      else if (id === 'add') { if (v === 'model') void model(); else if (v) void put3(v) } stage.focus({ preventScroll: true })
    },
    more(): More[] {
      const on = (name: string, run: () => void, keys?: string, group = 'Scene'): More => ({ name, group, keys, run }), from = (name: string, x: number, y: number, z: number) => on(`Look from ${name}`, () => view.look(undefined, new THREE.Vector3(x, y, z)), undefined, 'View'), cmd = mac ? '⌘' : 'Ctrl+'
      return [...(picks.length ? [on('Duplicate', () => copy(), cmd + 'D'), ...(shared() > 1 ? [on('Change only this one', own)] : []), on('Group', group, cmd + 'G'), on('Ungroup', ungroup, mac ? '⇧⌘G' : 'Ctrl+Shift+G'), on('Hide or show', () => hide(), 'H'), on('Stand on the floor', ground), on('Move to the middle of the scene', centre)] : []), on('Select everything', () => pick([...there()].filter((i) => whole(i) === i)), cmd + 'A'),
        from('the front', 0, 0, 1), from('the back', 0, 0, -1), from('the left', -1, 0, 0), from('the right', 1, 0, 0), from('above', 0, 1, 0.0001), from('a corner', 1, 0.7, 1), on('Show or hide the grid', () => view.showGrid(), undefined, 'View'),
        ...view.clips.map((c, i) => on(`Play the movement ${c.name || i + 1}`, () => { pick([]); view.play(g, i) }, undefined, 'View')), ...(view.playing ? [on('Stop the movement', () => view.stop(g), undefined, 'View')] : [])]
    },
    save, formats: ['glb', 'obj', 'stl', 'ply', 'png'],
    saves() { if (live) edit(g); if (native() || extOf(frame.name) === 'vrm') return undefined; if (back && g === first) return undefined; const b = back?.write(g); ready = b ? { rev, bytes: b } : null; return b ? undefined : 'glb' },
    busy: () => !!start || !!live, revision: () => (live ? -1 : rev),
    status() { const n = there().size, t = Math.round(view.triangles); return [picks.length === 1 && nodes()[picks[0]] ? called(picks[0]) : picks.length ? `${picks.length} picked` : `${n} thing${n === 1 ? '' : 's'}`, `${t.toLocaleString('en')} triangles`, frame.looking || fits() ? '' : back ? `Will be saved as a new .glb beside it, because .${extOf(frame.name)} cannot hold this change` : `Will be saved as a new .glb beside it. ${frame.name} stays as it is`].filter(Boolean).join('   ') },
    find(q, d) { const t = q.exact ? q.text : q.text.toLowerCase(), l = q.text ? [...there()].filter((i) => (q.exact ? called(i) : called(i).toLowerCase()).includes(t)) : []; if (!l.length) return { at: 0, of: 0 }; const k = l.indexOf(picks[0]), to = d === 0 ? Math.max(0, k) : (k + d + l.length) % l.length; pick([l[to]]); return { at: to + 1, of: l.length } },
    async agent(q: Ask) {
      const find = () => { if (q.id !== undefined) return there().has(+q.id) ? +q.id : -1; if (!q.text) return picks[0] ?? -1; return [...there()].filter((i) => called(i).toLowerCase() === q.text!.toLowerCase())[q.nth ?? 0] ?? -1 }
      const say = (i: number, up: number) => { const n = nodes()[i], l = lightAt(g, n), b = view.box(obj(i)), m = prims(i).map((p) => (p.material === undefined ? undefined : g.materials![p.material])), r = (v: number[]) => v.map((x) => +x.toPrecision(5)); const o = obj(i); return { id: i, name: called(i), ...(up >= 0 && { in: up }), position: r(o.position.toArray()), turn: r(turn(o.quaternion.toArray())), scale: r(o.scale.toArray()), ...(!b.isEmpty() && { box: [r(b.min.toArray()), r(b.max.toArray())] }), ...(m.length && { materials: m.map((x) => x && { name: x.name, color: hex(x.pbrMetallicRoughness?.baseColorFactor), metal: x.pbrMetallicRoughness?.metallicFactor ?? 1, rough: x.pbrMetallicRoughness?.roughnessFactor ?? 1, picture: !!x.pbrMetallicRoughness?.baseColorTexture }) }), ...(l !== undefined && { light: { ...lightsOf(g)[l], color: hex(lightsOf(g)[l].color) } }), ...(isHidden(n) && { hidden: true }) } }
      if (q.do === 'read') { const l: unknown[] = []; walk(g, (i, up) => { if (l.length < 400) l.push(say(i, up)) }); return { things: l, of: there().size, triangles: Math.round(view.triangles), picked: picks, movements: view.clips.map((c) => c.name), ...(lacking && { left_out: lacking }), up: 'y', saves_as: fits() ? extOf(frame.name) : 'glb' } }
      if (q.do === 'pick') { const i = find(); if (i < 0) throw new Error('There is no such thing in the scene.'); pick([i]); return say(i, ups().get(i)!) }
      const s = (q.set ?? {}) as Record<string, any>, three = (v: unknown, what: string) => { const l = (typeof v === 'number' && what === 'scale' ? [v, v, v] : v) as number[]; if (!Array.isArray(l) || l.length !== 3 || l.some((x) => typeof x !== 'number' || !Number.isFinite(x)) || (what === 'scale' && l.includes(0))) throw new Error(`${what} takes three numbers.`); return l }
      const KEYS = 'add name position turn scale hidden color metal rough delete in brightness'.split(' '), odd = Object.keys(s).filter((k) => !KEYS.includes(k)); if (odd.length || !Object.keys(s).length) throw new Error(`set takes: ${KEYS.join(', ')}. ${odd.length ? 'Not ' + odd.join(', ') + '.' : ''}`)
      if (s.add !== undefined && ![...SHAPES, ...LIGHTS].some(([k]) => k === s.add)) throw new Error('add takes: ' + [...SHAPES, ...LIGHTS].map(([k]) => k).join(', '))
      for (const k of ['position', 'turn', 'scale']) if (s[k] !== undefined) three(s[k], k); if (s.color !== undefined && !/^#[0-9a-f]{6}$/i.test(s.color)) throw new Error('color is written like #ff8800.')
      let i = s.add ? await put3(s.add) : find(); if (i < 0) throw new Error('Say which thing: its id, or its name as text.'); pick([i])
      if (s.delete) { remove(); return { deleted: i } }
      if (s.in !== undefined && (s.in === -1 || there().has(+s.in))) into(+s.in)
      if (s.name !== undefined) edit(put(g, 'nodes', i, { ...nodes()[i], name: String(s.name) }))
      for (const k of ['position', 'turn', 'scale'] as const) if (s[k] !== undefined) write(i, k, three(s[k], k))
      if (s.hidden !== undefined && !!s.hidden !== isHidden(nodes()[i])) hide([i])
      if (s.color !== undefined) { if (lightIx() !== undefined) shine({ color: rgb(s.color) }); else paint((m) => pbr(m, { baseColorFactor: [...rgb(s.color), base()[3]] })) }
      if (s.metal !== undefined) paint((m) => pbr(m, { metallicFactor: Math.min(1, Math.max(0, +s.metal || 0)) })); if (s.rough !== undefined) paint((m) => pbr(m, { roughnessFactor: Math.min(1, Math.max(0, +s.rough || 0)) }))
      if (s.brightness !== undefined && lightIx() !== undefined) shine({ intensity: Math.max(0, +s.brightness || 0) })
      build(); const many = s.color !== undefined || s.metal !== undefined || s.rough !== undefined ? shared() : 1
      return { ...say(i, ups().get(i)!), ...(many > 1 && { note: `${many} things share this material, so all of them changed. Pick one and run "Change only this one" first to change it alone.` }) }
    },
    focus() { stage.focus({ preventScroll: true }) }, look() { hold() }, close() { land(); view.close() },
  }
  for (const i of rootsOf(g).slice(0, 40)) if (rootsOf(g).length < 6) opened.add(idOf(nodes()[i]))
  list(); build(); queueMicrotask(() => view.look(undefined, new THREE.Vector3(1, 0.65, 1.25)))
  if (lacking && !frame.looking) setTimeout(() => frame.say(lacking), 300)
  if (got.missing.length && !frame.looking) setTimeout(() => frame.say(`Not found beside this file: ${lack(got.missing)}. What it is for shows plain.`), 300)
  return surface
}
;(window.VeinPart ??= {}).scene = openIt
