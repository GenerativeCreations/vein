/** What a scene looks like. It follows the glTF it is given: every part has one thing on the screen, and only what changed is touched. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { Bytes } from './kit'
import { idOf, isHidden, lightAt, lightsOf, nameOf, sceneOf, walk, type GLight, type GMaterial, type GNode, type GPrim, type Gltf } from './scenedoc'

/** The unpacker for Draco shapes rides in the page, since nothing may come from the network. */
class Draco extends DRACOLoader {
  _loadLibrary(url: string): Promise<unknown> { return window.VeinData(/\.wasm$/.test(url) ? 'dracowasm' : 'dracojs').then((s) => (/\.wasm$/.test(url) ? Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer : s)) }
}
let draco: Draco | null = null
type Std = THREE.MeshStandardMaterial
interface Mold { geometry: THREE.BufferGeometry; like: THREE.Object3D }
const LINES = { 1: THREE.LineSegments, 2: THREE.LineLoop, 3: THREE.Line } as Record<number, new (g: THREE.BufferGeometry, m: THREE.Material) => THREE.Object3D>

/** Place, turn and size of a matrix. A slanted one has no true turn: the one given here turns along when the whole is turned. */
export function apart(m: THREE.Matrix4, p: THREE.Vector3, q: THREE.Quaternion, s: THREE.Vector3) {
  m.decompose(p, q, s); const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(); m.extractBasis(x, y, z); if (!s.x || !s.y || !s.z) { q.normalize(); return }
  x.divideScalar(s.x); y.addScaledVector(x, -y.dot(x)).normalize(); z.crossVectors(x, y); q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).normalize()
}
export class View {
  scene = new THREE.Scene(); world = new THREE.Group(); over = new THREE.Group()
  camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1000); draw: THREE.WebGLRenderer; orbit: OrbitControls; gizmo: TransformControls; pivot = new THREE.Object3D()
  objs = new Map<number, THREE.Object3D>(); node = new WeakMap<THREE.Object3D, number>(); clips: THREE.AnimationClip[] = []; triangles = 0
  private mats = new Map<number, Set<THREE.Material>>(); private pics = new Map<number, THREE.Texture>(); private molds = new Map<string, Mold>(); private binds = new Map<number, THREE.Matrix4[]>()
  private parts = new Map<number, THREE.Object3D[]>(); private lamps = new Map<number, THREE.Light>(); private icons = new Map<number, THREE.Sprite>(); private paint = new WeakMap<THREE.Object3D, number>()
  private seen = new Map<number, unknown[]>(); private seenMat = new Map<number, GMaterial>(); private live = new Set<number>(); private boxes = new THREE.Group(); private grid: THREE.GridHelper | null = null
  private due = 0; private watch: ResizeObserver; private links: string[] = []; private mixer: THREE.AnimationMixer | null = null; private clock = 0; private room: THREE.Texture
  constructor(public el: HTMLElement, private light: boolean) {
    try { this.draw = new THREE.WebGLRenderer({ antialias: true, alpha: false }) } catch { throw new Error('This computer cannot draw 3D in Vein: its graphics card or driver is missing.') }
    this.draw.toneMapping = THREE.NeutralToneMapping; this.draw.shadowMap.enabled = true; this.draw.shadowMap.type = THREE.PCFShadowMap
    this.draw.setPixelRatio(Math.min(2, devicePixelRatio)); el.append(this.draw.domElement)
    const pm = new THREE.PMREMGenerator(this.draw), r = new RoomEnvironment(); this.room = pm.fromScene(r, 0.04).texture; r.dispose(); pm.dispose(); this.scene.environment = this.room
    this.scene.add(this.world, this.over); this.over.add(this.boxes, this.pivot)
    this.orbit = new OrbitControls(this.camera, this.draw.domElement); this.orbit.addEventListener('change', () => this.touch())
    this.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: null as never }; this.orbit.zoomToCursor = true
    this.gizmo = new TransformControls(this.camera, this.draw.domElement); this.gizmo.setSize(0.85); this.over.add(this.gizmo.getHelper())
    this.gizmo.addEventListener('change', () => this.touch()); this.gizmo.addEventListener('dragging-changed', (e) => { this.orbit.enabled = !e.value })
    this.watch = new ResizeObserver(() => this.size()); this.watch.observe(el); this.size()
  }
  private size() { const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return; this.draw.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.touch() }
  /** Draws once, soon. Nothing is drawn while nothing changes. */
  touch() { this.due ||= requestAnimationFrame(() => { this.due = 0; this.frame() }) }
  private frame() {
    if (this.mixer) { const t = performance.now(); this.mixer.update(Math.min(0.1, (t - this.clock) / 1000)); this.clock = t; this.touch() }
    for (const [id, s] of this.icons) { const o = this.objs.get(id); if (!o) continue; o.getWorldPosition(s.position); s.scale.setScalar(s.position.distanceTo(this.camera.position) * 0.045); s.visible = this.live.has(id) && this.shownUp(o) }
    for (const b of this.boxes.children) { const o = this.objs.get(b.userData.id); if (o) this.fit(b as THREE.LineSegments, o) }
    this.draw.render(this.scene, this.camera)
  }
  private shownUp(o: THREE.Object3D | null): boolean { for (; o && o !== this.world; o = o.parent) if (!o.visible) return false; return true }

  // ---- taking a file in

  /** Loads the bytes of `g`, whose parts carry the ids they will have on the screen. */
  async load(g: Gltf, bytes: Bytes, files: Map<string, Uint8Array>) {
    const m = new THREE.LoadingManager(), nothing = 'data:,'
    m.setURLModifier((u) => { if (/^(blob|data):/.test(u)) return u; const d = files.get(nameOf(u)); if (!d) return nothing; const l = URL.createObjectURL(new Blob([d as Bytes])); this.links.push(l); return l })
    const loader = new GLTFLoader(m); loader.setMeshoptDecoder(MeshoptDecoder)
    if (g.extensionsUsed?.includes('KHR_draco_mesh_compression')) { draco ??= new Draco(); loader.setDRACOLoader(draco) }
    if (g.extensionsRequired?.includes('KHR_texture_basisu')) throw new Error('The pictures of this model are packed in the KTX2 format, which Vein cannot unpack yet.')
    const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer, got = await loader.parseAsync(whole, '')
    got.scene.updateMatrixWorld(true)
    const at = got.parser.associations as Map<unknown, { nodes?: number; meshes?: number; primitives?: number; materials?: number; textures?: number }>, found: [THREE.Object3D, number][] = []
    got.scene.traverse((o) => { const i = at.get(o)?.nodes; if (i !== undefined) found.push([o, i]) })
    const own = new Set(found.map(([o]) => o))
    for (const [o, i] of found) {
      const n = g.nodes![i], id = idOf(n); let here = o
      const parts = n.mesh === undefined ? [] : (o as THREE.Mesh).geometry ? [o] : o.children.flatMap((c) => (own.has(c) ? [] : (c as THREE.Mesh).geometry ? [c] : c.children.filter((d) => (d as THREE.Mesh).geometry)))
      // Lamps are made here, so that a file's own and a new one are the same.
      if (lightAt(g, n) !== undefined) { if ((o as THREE.Light).isLight) { here = new THREE.Object3D(); here.name = o.name; here.applyMatrix4(o.matrix); for (const c of o.children.filter((c) => own.has(c))) here.add(c); o.parent?.add(here); o.removeFromParent() } else for (const c of [...o.children]) if ((c as THREE.Light).isLight) o.remove(c) }
      parts.forEach((p, k) => {
        const q = g.meshes![n.mesh!].primitives[k] as GPrim | undefined, mesh = p as THREE.Mesh; if (!q) return
        if (p !== here) p.userData = { part: true }
        this.molds.set(this.key(g, q), { geometry: mesh.geometry, like: p }); const mat = q.material === undefined ? 0 : idOf(g.materials![q.material]); this.paint.set(p, mat)
        const m0 = mesh.material as Std, set = this.mats.get(mat) ?? new Set(); set.add(m0); this.mats.set(mat, set)
        if (q.material !== undefined) { const j = g.materials![q.material], t = j.pbrMetallicRoughness?.baseColorTexture; this.seenMat.set(mat, j); if (t && m0.map) this.pics.set(idOf(g.textures![t.index]) * 64 + ((t.texCoord as number) ?? 0), m0.map) }
        const s = p as THREE.SkinnedMesh; if (s.isSkinnedMesh && n.skin !== undefined) { const b = g.skins![n.skin].inverseBindMatrices; if (b !== undefined) this.binds.set(idOf(g.accessors![b]), s.skeleton.boneInverses) }
      })
      this.objs.set(id, here); this.node.set(here, id); this.parts.set(id, parts)
    }
    this.clips.push(...got.animations)
  }
  private key(g: Gltf, q: GPrim) { return `${idOf(g.accessors?.[q.attributes.POSITION])},${q.indices === undefined ? 0 : idOf(g.accessors?.[q.indices])},${q.mode ?? 4},${q.attributes.COLOR_0 === undefined ? 0 : idOf(g.accessors?.[q.attributes.COLOR_0])}` }
  async picture(id: number, data: Uint8Array, type: string) {
    const link = URL.createObjectURL(new Blob([data as Bytes], { type })); this.links.push(link)
    const t = await new THREE.TextureLoader().loadAsync(link).catch(() => { throw new Error('This picture did not open.') })
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; this.pics.set(id * 64, t)
  }

  // ---- following

  /** Some programs count light as the sun gives it, in thousands, and others as a screen shows it. A file made the first way is dimmed on the screen, and only there. */
  dim = 0
  private measure(g: Gltf) { const r = Math.max(1e-6, this.sphere().radius); let most = 0; walk(g, (i) => { const k = lightAt(g, g.nodes![i]); if (k !== undefined) { const l = lightsOf(g)[k]; most = Math.max(most, (l.intensity ?? 1) / (l.type === 'directional' ? 1 : r * r)) } }); this.dim = most > 15 ? 4 / most : 1 }
  follow(g: Gltf) {
    g.materials?.forEach((j) => { const id = idOf(j); if (this.seenMat.get(id) !== j) { this.seenMat.set(id, j); for (const m of this.mats.get(id) ?? []) this.apply(m as Std, j, g) } })
    if (!this.dim) { walk(g, (i, up) => { const o = this.objs.get(idOf(g.nodes![i])); if (o) (up < 0 ? this.world : this.objs.get(idOf(g.nodes![up]))!).add(o) }); this.world.updateMatrixWorld(true); this.measure(g) }
    const now = new Set<number>(), late: [THREE.SkinnedMesh, number][] = []
    walk(g, (i, up) => {
      const n = g.nodes![i], id = idOf(n); now.add(id)
      let o = this.objs.get(id); if (!o) { o = new THREE.Object3D(); this.objs.set(id, o); this.node.set(o, id); this.parts.set(id, []) }
      const lamp = lightAt(g, n), was = this.seen.get(id), key = [n, n.mesh === undefined ? 0 : g.meshes![n.mesh], lamp === undefined ? 0 : lightsOf(g)[lamp]]
      if (!was || was.some((x, k) => x !== key[k])) { this.seen.set(id, key); this.dress(g, n, o, late, i); if (lamp !== undefined) this.lamp(id, o, lightsOf(g)[lamp]); this.icon(id, lamp === undefined ? (n.camera === undefined ? '' : 'camera') : lightsOf(g)[lamp].type) }
      const parent = up < 0 ? this.world : this.objs.get(idOf(g.nodes![up]))!; if (o.parent !== parent) parent.add(o)
    })
    for (const id of this.live) if (!now.has(id)) this.objs.get(id)?.removeFromParent()
    this.live = now; this.world.updateMatrixWorld(true)
    for (const [m, i] of late) { const s = g.skins![g.nodes![i].skin!], b = s.inverseBindMatrices; m.bind(new THREE.Skeleton(s.joints.map((j) => this.objs.get(idOf(g.nodes![j]))! as THREE.Bone), b === undefined ? undefined : this.binds.get(idOf(g.accessors![b]))), new THREE.Matrix4()) }
    const set = g.scenes?.[sceneOf(g)]?.extras?.vein ?? {}
    this.scene.background = new THREE.Color(set.sky ?? (this.light ? '#dfe2e8' : '#1d1f25')); this.scene.environmentIntensity = set.around ?? (this.lamps.size ? 0.45 : 1)
    this.triangles = 0; this.world.traverse((o) => { const q = (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry; if (q) this.triangles += (q.index?.count ?? q.attributes.position?.count ?? 0) / 3 })
    this.shade(); this.floor(); this.touch()
  }
  place(o: THREE.Object3D, n: GNode) { if (n.matrix) { o.matrix.fromArray(n.matrix); apart(o.matrix, o.position, o.quaternion, o.scale) } else { o.position.fromArray(n.translation ?? [0, 0, 0]); o.quaternion.fromArray(n.rotation ?? [0, 0, 0, 1]); o.scale.fromArray(n.scale ?? [1, 1, 1]) } o.updateMatrix() }
  private dress(g: Gltf, n: GNode, o: THREE.Object3D, late: [THREE.SkinnedMesh, number][], i: number) {
    this.place(o, n); o.visible = !isHidden(n)
    const id = idOf(n), had = this.parts.get(id)!, want = n.mesh === undefined ? [] : g.meshes![n.mesh].primitives
    want.forEach((q, k) => {
      let p = had[k]
      if (!p) {
        const m = this.molds.get(this.key(g, q)); if (!m) return
        const like = m.like as THREE.Mesh, paint = like.material as THREE.Material, skinned = n.skin !== undefined && (like as unknown as THREE.SkinnedMesh).isSkinnedMesh
        p = skinned ? new THREE.SkinnedMesh(m.geometry, paint) : LINES[q.mode ?? 4] ? new LINES[q.mode!](m.geometry, paint) : q.mode === 0 ? new THREE.Points(m.geometry, paint) : new THREE.Mesh(m.geometry, paint)
        p.userData = { part: true }; this.paint.set(p, this.paint.get(like) ?? 0); o.add(p); had[k] = p
        const w = n.weights ?? g.meshes![n.mesh!].weights; if (w && (p as THREE.Mesh).morphTargetInfluences) (p as THREE.Mesh).morphTargetInfluences = [...w]
        if (skinned) late.push([p as THREE.SkinnedMesh, i])
      }
      const to = q.material === undefined ? 0 : idOf(g.materials![q.material]), mesh = p as THREE.Mesh
      if (this.paint.get(p) !== to) {
        const old = mesh.material as Std, set = this.mats.get(to) ?? new Set(); this.mats.set(to, set); let m = [...set].find((x) => x.type === old.type && (x as Std).vertexColors === old.vertexColors && (x as Std).flatShading === old.flatShading)
        if (!m) { const from = [...set][0] as Std | undefined; m = (from ?? old).clone(); (m as Std).vertexColors = old.vertexColors; (m as Std).flatShading = old.flatShading; if (q.material !== undefined) this.apply(m as Std, g.materials![q.material], g); set.add(m) }
        mesh.material = m; this.paint.set(p, to)
      }
      p.castShadow = p.receiveShadow = true
    })
  }
  private apply(m: Std, j: GMaterial, g: Gltf) {
    const p = j.pbrMetallicRoughness ?? {}, c = p.baseColorFactor ?? [1, 1, 1, 1], t = p.baseColorTexture, mode = j.alphaMode ?? 'OPAQUE'
    m.name = j.name ?? ''; m.color.setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace); m.opacity = mode === 'OPAQUE' ? 1 : c[3]; m.transparent = mode === 'BLEND'; m.depthWrite = mode !== 'BLEND'; m.alphaTest = mode === 'MASK' ? j.alphaCutoff ?? 0.5 : 0; m.side = j.doubleSided ? THREE.DoubleSide : THREE.FrontSide
    m.map = t ? this.pics.get(idOf(g.textures![t.index]) * 64 + ((t.texCoord as number) ?? 0)) ?? null : null
    if (m.emissive) { const e = j.emissiveFactor ?? [0, 0, 0]; m.metalness = p.metallicFactor ?? 1; m.roughness = p.roughnessFactor ?? 1; m.emissive.setRGB(e[0], e[1], e[2], THREE.LinearSRGBColorSpace); m.emissiveIntensity = j.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1 }
    m.needsUpdate = true
  }
  private lamp(id: number, o: THREE.Object3D, j: GLight) {
    let l = this.lamps.get(id)
    if (!l) { l = j.type === 'directional' ? new THREE.DirectionalLight() : j.type === 'spot' ? new THREE.SpotLight() : new THREE.PointLight(); l.userData = { part: true }; l.position.set(0, 0, 0); const t = (l as THREE.SpotLight).target; if (t) { t.userData = { part: true }; t.position.set(0, 0, -1); l.add(t) } o.add(l); this.lamps.set(id, l) }
    l.color.setRGB(...((j.color ?? [1, 1, 1]) as [number, number, number]), THREE.LinearSRGBColorSpace); l.intensity = (j.intensity ?? 1) * this.dim
    if (j.type !== 'directional') { (l as THREE.PointLight).distance = j.range ?? 0; (l as THREE.PointLight).decay = 2 }
    if (j.type === 'spot') { const a = j.spot?.outerConeAngle ?? Math.PI / 4; (l as THREE.SpotLight).angle = a; (l as THREE.SpotLight).penumbra = 1 - (j.spot?.innerConeAngle ?? 0) / a }
  }
  /** Shadows reach as far as the scene does. A very large scene does without, as it would be drawn twice. */
  private shade() {
    const s = this.sphere(), few = this.triangles < 2e6; let n = 0
    for (const [id, l] of this.lamps) {
      l.castShadow = few && this.live.has(id) && !(l as THREE.PointLight).isPointLight && n++ < 3; if (!l.castShadow) continue
      const sh = (l as THREE.DirectionalLight).shadow, c = sh.camera as unknown as THREE.OrthographicCamera & THREE.PerspectiveCamera; if (sh.mapSize.x !== 2048) { sh.mapSize.set(2048, 2048); sh.map?.dispose(); sh.map = null }
      sh.normalBias = s.radius * 0.0015; sh.bias = -0.0003
      if ((l as THREE.DirectionalLight).isDirectionalLight) { const p = l.getWorldPosition(new THREE.Vector3()), d = p.distanceTo(s.center) + s.radius; c.left = c.bottom = -d; c.right = c.top = d; c.near = -d - s.radius; c.far = d + s.radius } else { c.near = s.radius / 200; c.far = s.radius * 6 }
      c.updateProjectionMatrix()
    }
  }
  private icon(id: number, kind: string) {
    if (!kind || this.icons.has(id)) return
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: badge(kind), depthTest: false, sizeAttenuation: true, toneMapped: false })); s.renderOrder = 10; this.icons.set(id, s); this.over.add(s)
  }

  // ---- looking around

  /** A figure is as large as its bones hold it, wherever its own place is. */
  box(o: THREE.Object3D = this.world) {
    const b = new THREE.Box3(), figures: THREE.SkinnedMesh[] = [], inside = (x: THREE.Object3D | null) => { for (; x; x = x.parent) if (x === o) return true; return false }
    this.world.traverse((x) => { const s = x as THREE.SkinnedMesh; if (s.isSkinnedMesh && s.skeleton && (inside(s) || inside(s.skeleton.bones[0]))) { s.computeBoundingBox(); figures.push(s) } })
    b.setFromObject(o); for (const s of figures) b.union(s.boundingBox!.clone().applyMatrix4(s.matrixWorld)); return b
  }
  sphere(o?: THREE.Object3D[]) { const b = new THREE.Box3(); for (const x of o ?? [this.world]) { const k = this.box(x); if (k.isEmpty()) k.setFromCenterAndSize(x.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0.5, 0.5, 0.5)); b.union(k) } const s = b.getBoundingSphere(new THREE.Sphere()); if (!(s.radius > 0) || !Number.isFinite(s.radius)) { s.radius = 1; if (!Number.isFinite(s.center.x)) s.center.set(0, 0, 0) } return s }
  cell = 1
  private floor() { const r = this.sphere().radius, c = 10 ** Math.round(Math.log10(r / 4)); if (this.grid && c === this.cell) return; this.cell = c; this.grid?.removeFromParent(); this.grid?.dispose(); const g = (this.grid = new THREE.GridHelper(c * 60, 60, 0x8a8d99, 0x8a8d99)); const m = g.material as THREE.LineBasicMaterial; m.transparent = true; m.opacity = 0.28; m.depthWrite = false; this.over.add(g) }
  showGrid(on?: boolean) { if (this.grid) this.grid.visible = on ?? !this.grid.visible; this.touch() }
  look(o?: THREE.Object3D[], from?: THREE.Vector3) {
    const s = this.sphere(o), d = s.radius / Math.sin((this.camera.fov * Math.PI) / 360) / Math.min(1, this.camera.aspect) * 1.05, way = (from?.clone() ?? this.camera.position.clone().sub(this.orbit.target)).normalize()
    this.orbit.target.copy(s.center); this.camera.position.copy(s.center).addScaledVector(way.lengthSq() ? way : new THREE.Vector3(1, 0.7, 1).normalize(), d); this.reach(); this.orbit.update(); this.touch()
  }
  reach() { const s = this.sphere(), d = this.camera.position.distanceTo(s.center) + s.radius; this.camera.near = Math.max(d / 20000, Math.min(d / 200, this.camera.position.distanceTo(this.orbit.target) / 100)); this.camera.far = d * 30; this.camera.updateProjectionMatrix() }
  private ray = new THREE.Raycaster()
  aim(x: number, y: number) { const r = this.draw.domElement.getBoundingClientRect(); this.camera.updateMatrixWorld(); this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), this.camera); this.ray.params.Points.threshold = this.cell * 0.05; return this.ray }
  /** The node under the pointer, and the place where it was hit. */
  hit(x: number, y: number): { id: number; at: THREE.Vector3 } | null {
    const ray = this.aim(x, y), lamp = ray.intersectObjects([...this.icons.values()].filter((s) => s.visible), false)[0]; if (lamp) for (const [id, s] of this.icons) if (s === lamp.object) return { id, at: lamp.point }
    for (const h of ray.intersectObject(this.world, true)) { if (!this.shownUp(h.object)) continue; for (let o: THREE.Object3D | null = h.object; o; o = o.parent) { const id = this.node.get(o); if (id) return { id, at: h.point } } }
    return null
  }
  private fit(b: THREE.LineSegments, o: THREE.Object3D) { const k = this.box(o); b.visible = !k.isEmpty() && o.visible; if (b.visible) { k.getCenter(b.position); k.getSize(b.scale); b.scale.addScalar(this.cell * 0.004) } }
  outline(ids: number[]) { for (const b of this.boxes.children) { (b as THREE.LineSegments).geometry.dispose() } this.boxes.clear(); for (const id of ids) { const b = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xe5566b, toneMapped: false })); b.userData.id = id; this.boxes.add(b) } this.touch() }

  // ---- movement

  get playing() { return !!this.mixer }
  play(g: Gltf, n: number) { this.stop(g); this.mixer = new THREE.AnimationMixer(this.world); this.mixer.clipAction(this.clips[n]).play(); this.clock = performance.now(); this.touch() }
  stop(g: Gltf) { if (!this.mixer) return; this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.world); this.mixer = null; walk(g, (i) => { const o = this.objs.get(idOf(g.nodes![i])); if (o) this.place(o, g.nodes![i]) }); this.world.updateMatrixWorld(true); this.touch() }

  /** The picture as it is now, without handles and grid. */
  async shot(): Promise<Bytes> { const was = this.over.visible; this.over.visible = false; this.draw.render(this.scene, this.camera); const b = await new Promise<Blob | null>((ok) => this.draw.domElement.toBlob(ok)); this.over.visible = was; this.touch(); if (!b) throw new Error('The picture did not come out.'); return new Uint8Array(await b.arrayBuffer()) }
  close() {
    cancelAnimationFrame(this.due); this.watch.disconnect(); this.gizmo.detach(); this.gizmo.dispose(); this.orbit.dispose(); for (const m of this.molds.values()) m.geometry.dispose(); for (const t of this.pics.values()) t.dispose(); for (const s of this.mats.values()) for (const m of s) m.dispose()
    for (const l of this.links) URL.revokeObjectURL(l); this.room.dispose(); this.draw.dispose(); this.draw.forceContextLoss(); this.draw.domElement.remove()
  }
}
const badges = new Map<string, THREE.Texture>()
function badge(kind: string): THREE.Texture {
  if (!badges.has(kind)) {
    const c = document.createElement('canvas'), x = c.getContext('2d')!; c.width = c.height = 64; x.fillStyle = 'rgba(28,29,34,.82)'; x.beginPath(); x.arc(32, 32, 30, 0, 7); x.fill(); x.strokeStyle = x.fillStyle = kind === 'camera' ? '#9ec5ff' : '#ffd479'; x.lineWidth = 4; x.lineCap = 'round'; x.beginPath()
    if (kind === 'camera') { x.rect(14, 22, 24, 20); x.moveTo(40, 30); x.lineTo(51, 23); x.lineTo(51, 41); x.lineTo(40, 34) } else if (kind === 'spot') { x.moveTo(26, 16); x.lineTo(38, 16); x.lineTo(50, 46); x.lineTo(14, 46); x.closePath() } else { x.arc(32, 32, kind === 'point' ? 9 : 8, 0, 7); for (let i = 0; kind !== 'point' && i < 8; i++) { const a = (i * Math.PI) / 4; x.moveTo(32 + Math.cos(a) * 14, 32 + Math.sin(a) * 14); x.lineTo(32 + Math.cos(a) * 20, 32 + Math.sin(a) * 20) } }
    x.stroke(); if (kind === 'point') x.fill(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; badges.set(kind, t)
  }
  return badges.get(kind)!
}
