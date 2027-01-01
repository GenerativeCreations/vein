// Scenes: opens every kind, moves and changes things by hand and as an agent would, and saves. check_scenes.py reads the results in Blender.
//   python test/make_scenes.py DIR && node test/scenes.mjs DIR && python test/check_scenes.py DIR
import { start, stop, mod } from './drive.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
const dir = process.argv[2] + '/scenes/', only = process.argv[3]
let bad = 0
const ok = (what, yes, more = '') => { if (!yes) { bad++; console.log('FAIL', what, more) } else console.log('ok  ', what) }
const put = (n, b) => writeFileSync(dir + 'out-' + n, b), set = (p, text, s) => p.order({ do: 'write', text, set: s }), read = (p) => p.order({ do: 'read' }), thing = async (p, n) => (await read(p)).things.find((t) => t.name === n)
const near = (a, b, e = 1e-3) => a.every((v, i) => Math.abs(v - b[i]) < e)
/** Saves as Vein does it, and says which name the page asked for. */
const store = async (p) => { let to = ''; const was = (await p.news()).save; await p.tell({ save: 1 }); for (let i = 0; i < 200 && (await p.news()).save === was; i++) await p.waitForTimeout(50); const n = await p.news(); to = await p.tell({ to: 1 }); let s = ''; while (s.length < n.size) s += await p.tell({ take: s.length, most: 900000 }); await p.tell({ saved: true, ...(to[0] === '/' && { name: to.slice(1) }) }); return { to, b: Buffer.from(s, 'base64') } }
const glb = (b) => { const n = b.readUInt32LE(12); return JSON.parse(b.subarray(20, 20 + n)) }
const jobs = {
  async hands(p) {
    await p.load(dir + 'yard.glb'); await p.order({ do: 'pick', text: 'Ball' }); await p.keyboard.press('f'); await p.waitForTimeout(300); await p.order({ do: 'pick', text: 'Camera' })
    const c = await p.locator('.scene canvas').boundingBox(), x = c.x + c.width / 2, y = c.y + c.height / 2
    await p.mouse.click(x, y); await p.waitForTimeout(150); ok('a click picks the thing under it', (await read(p)).picked.length === 1 && /Ball/.test(await p.locator('.foot').innerText()), await p.locator('.foot').innerText())
    const was = (await thing(p, 'Ball')).position; await p.mouse.move(x, y); await p.waitForTimeout(100); await p.mouse.down(); await p.mouse.move(x + 60, y, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(150)
    const now = (await thing(p, 'Ball')).position; ok('dragging the handle moves it', !near(was, now, 0.05), JSON.stringify([was, now])); ok('that is one change', (await p.news()).dirty === 1)
    await p.keyboard.press(mod + '+z'); await p.waitForTimeout(150); ok('undo puts it back, and nothing is unsaved', near(was, (await thing(p, 'Ball')).position, 1e-6) && (await p.news()).dirty === 0)
    await p.keyboard.press(mod + '+Shift+z'); await p.waitForTimeout(100); ok('redo', near(now, (await thing(p, 'Ball')).position, 1e-6))
    await p.mouse.click(c.x + 8, c.y + c.height - 8); await p.waitForTimeout(100); ok('a click beside everything picks nothing', (await read(p)).picked.length === 0)
    await p.locator('.node', { hasText: 'Crate' }).click(); await p.getByLabel('Place X').fill('-3'); await p.keyboard.press('Enter'); await p.waitForTimeout(100); ok('a number typed in the panel', near((await thing(p, 'Crate')).position, [-3, 0.5, 0]), JSON.stringify(await thing(p, 'Crate')))
    await p.getByLabel('Roughness').focus(); const v = (await p.news()).dirty; for (let i = 0; i < 5; i++) await p.keyboard.press('ArrowRight'); ok('a slider changes the material', Math.abs((await thing(p, 'Crate')).materials[0].rough - 0.55) < 0.011 && v === 1, JSON.stringify((await thing(p, 'Crate')).materials))
    await p.locator('.scene').focus(); await p.keyboard.press(mod + '+d'); await p.waitForTimeout(200); ok('a copy', !!(await thing(p, 'Crate 2'))); await p.keyboard.press('Delete'); await p.waitForTimeout(150); ok('deleted', !(await thing(p, 'Crate 2')))
  },
  async glb(p) {
    await p.load(dir + 'yard.glb'); const first = glb(readFileSync(dir + 'yard.glb')); let s = await store(p); ok('an untouched .glb is saved as it was', s.b.equals(readFileSync(dir + 'yard.glb')))
    await set(p, 'Crate', { position: [-2, 2, 0], turn: [0, 45, 0], scale: 2 }); s = await store(p); const g = glb(s.b), i = first.nodes.findIndex((n) => n.name === 'Crate'), same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
    ok('only the crate differs in the file', s.to === '' && Object.keys(first).every((k) => k === 'nodes' || same(first[k], g[k])) && first.nodes.every((n, k) => k === i || same(n, g.nodes[k])) && g.nodes[i].scale[0] === 2, JSON.stringify(g.nodes[i]))
    await set(p, 'Ball', { color: '#00ff00', metal: 1 }); await set(p, 'Post', { delete: true }); await set(p, 'Bones', { position: [3, 0, -2] })
    await p.order({ do: 'write', set: { add: 'cone', position: [0, 3, 0], color: '#0000ff', name: 'Hat' } }); await p.order({ do: 'write', set: { add: 'spot', name: 'Beam' } }); await p.order({ do: 'pick', text: 'Bones' }); await p.order({ tool: 'Duplicate' }); await set(p, 'Bones 2', { position: [5, 0, -2] })
    ok('a figure stands where its bones are', near((await thing(p, 'Bones 2')).box[0], [4.75, 0, -2.25], 0.3), JSON.stringify(await thing(p, 'Bones 2')))
    s = await store(p); put('yard.glb', s.b); const h = glb(s.b); ok('what was deleted is gone from the file', !h.nodes.some((n) => n.name === 'Post') && !h.materials.some((m) => m.name === 'Steel') && h.animations.length === 1 && h.skins.length === 2, JSON.stringify(h.nodes.map((n) => n.name)))
    await p.load(dir + 'out-yard.glb'); ok('it opens again', (await read(p)).things.some((t) => t.name === 'Hat'))
    await p.waitForTimeout(300); await p.screenshot({ path: dir + 'out-yard.png' })
  },
  async gltf(p) {
    await p.load(dir + 'yard.gltf'); ok('its picture is there', (await thing(p, 'Crate')).materials[0].picture); await set(p, 'Crate', { position: [-2, 2, 0] }); const s = await store(p), was = JSON.parse(readFileSync(dir + 'yard.gltf')), g = JSON.parse(s.b)
    ok('.gltf: one number changed, the files beside it still belong to it', JSON.stringify({ ...was, nodes: 0 }) === JSON.stringify({ ...g, nodes: 0 }) && g.nodes.find((n) => n.name === 'Crate').translation[1] === 2); put('yard.gltf', s.b)
    await p.order({ do: 'write', set: { add: 'box', name: 'New' } }); const t = JSON.parse((await store(p)).b); ok('.gltf: new shapes travel in the text', t.buffers.length > 1 && t.buffers.slice(1).every((b) => b.uri.startsWith('data:')) && t.buffers[0].uri === 'yard.bin')
    put('whole.glb', await p.store(() => p.order({ tool: 'Save a copy as GLB' })))
  },
  async obj(p) {
    const was = readFileSync(dir + 'yard.obj', 'latin1').split('\n'); await p.load(dir + 'yard.obj'); await set(p, 'Ball', { position: [0, 2.6, 0] }); let s = await store(p); const now = s.b.toString('latin1').split('\n')
    const odd = now.map((l, i) => [l, was[i]]).filter(([a, b]) => a !== b); ok('.obj: only the corners of the moved thing changed', s.to === '' && was.length === now.length && odd.length > 400 && odd.every(([a, b]) => { const x = a.split(' '), y = b.split(' '); return x[0] === 'v' && near([+x[1], +x[2] - 2, +x[3]], [+y[1], +y[2], +y[3]], 2e-6) }), JSON.stringify(odd.slice(0, 3)))
    await set(p, 'Crate', { delete: true }); await set(p, 'Post', { turn: [0, 0, 90], name: 'Log' }); s = await store(p); ok('.obj: turned, renamed, deleted', s.to === '' && !/^o Crate/m.test(s.b) && /^o Log/m.test(s.b)); put('yard.obj', s.b); writeFileSync(dir + 'out-yard.mtl', readFileSync(dir + 'yard.mtl'))
    await set(p, 'Ball', { color: '#00ff00' }); ok('the status line says what will happen', /a new \.glb beside it, because \.obj/.test(await p.locator('.foot').innerText()), await p.locator('.foot').innerText()); s = await store(p); ok('.obj: a new color goes into a .glb beside it', s.to === '/yard.glb' && s.b.subarray(0, 4).toString() === 'glTF', s.to); put('obj.glb', s.b)
    await p.waitForTimeout(100); ok('and that is the file being edited now', (await p.news()).dirty === 0); await set(p, 'Ball', { scale: 2 }); ok('so the next save goes over it', (await store(p)).to === '')
  },
  async single(p) {
    for (const f of ['post.stl', 'post-words.stl', 'post.ply', 'post-words.ply']) { const name = f.split('.')[0], tall = f.endsWith('stl'); await p.load(dir + f); ok(`${f} untouched`, (await store(p)).b.equals(readFileSync(dir + f)))
      const t = await thing(p, name); await set(p, name, { position: [t.position[0], t.position[1], t.position[2] + 5], turn: [0, 0, 90] }); const s = await store(p); ok(`${f} keeps its kind`, s.to === ''); put(f, s.b); void tall }
  },
  async others(p) {
    await p.load(dir + 'yard.fbx'); const r = await read(p); ok('.fbx: things, picture, movement', ['Crate', 'Ball', 'Post', 'Bones'].every((n) => r.things.some((t) => t.name === n)) && r.things.find((t) => t.name === 'Crate').materials[0].picture && r.movements.length > 0, JSON.stringify(r.movements))
    ok('.fbx: in meters', near((await thing(p, 'Crate')).box[0], [-2.5, 0, -0.5], 0.01), JSON.stringify(await thing(p, 'Crate'))); await set(p, 'Ball', { hidden: true }); const s = await store(p); ok('.fbx is saved as .glb', s.to === '/yard.glb'); put('fbx.glb', s.b)
    await p.load(dir + 'packed.glb'); await set(p, 'Crate', { position: [-2, 2, 0] }); put('packed.glb', (await store(p)).b)
    for (const e of ['obj', 'stl', 'ply', 'png']) put('copy.' + e, await p.store(() => p.order({ tool: `Save a copy as ${e.toUpperCase()}` })))
  },
  async cooked(p) {
    // Vein hands over a .blend as a scene under its own name, and so does a draft of an .obj that had become one.
    for (const name of ['yard.blend', 'yard.obj']) {
      await p.load(dir + 'yard.glb', name); await set(p, 'Crate', { position: [1, 2, 3] }); const s = await store(p); ok(name + ' holding a scene: saves beside it', s.to === '/yard.glb' && s.b.subarray(0, 4).toString() === 'glTF')
      await set(p, 'Crate', { position: [3, 2, 1] }); ok(name + ': goes on in the scene', (await store(p)).to === '')
    }
  },
  /** Each of these went wrong once. */
  async odd(p) {
    const three = (o) => [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]].map(([x, y, z]) => `v ${x + o} ${y} ${z}\n`).join(''), two = (first = '', tail = '') => `${three(0)}${first}o A\nf 1 2 3${tail}\nf 1 2 4\n${three(10)}o B\nf 5 6 7\nf 5 6 8\n`
    const open = async (n, text) => { writeFileSync(dir + n, text); await p.load(dir + n) }, text = async () => { const s = await store(p); return { to: s.to, s: s.b.toString('latin1'), b: s.b } }
    for (const [from, n] of [['yard.fbx', 'yard.fbx'], ['yard.glb', 'yard.blend'], ['yard.glb', 'yard.obj']]) { await p.load(dir + from, n); ok(`${n}: saved without a change, it is not written over`, (await store(p)).to === '/yard.glb') }
    await open('odd.obj', two()); ok('.obj: saved without a change, it is as it was', (await text()).s === two())
    await open('odd.obj', two('l 1 2\n')); await set(p, 'B', { delete: true }); let r = await text(); ok('.obj: a line before the first object shifts nothing', r.to === '' && /^o A/m.test(r.s) && !/^o B/m.test(r.s), r.s)
    for (const [what, tail] of [['a remark after a face', ' # 4 no corner'], ['a face that goes on in the next line', ' \\\n 4']]) { await open('odd.obj', two('', tail)); await set(p, 'B', { position: [20, 5, 0] }); r = await text(); ok('.obj: ' + what, r.to === '' && /^o B/m.test(r.s) && /^f 1 2 3/m.test(r.s)); await open('odd.obj', r.s); ok('.obj: and it has its faces', (await read(p)).triangles === (tail.includes('\\') ? 5 : 4)) }
    await open('odd.obj', two('', ' \\\n 4')); await set(p, 'A', { delete: true }); r = await text(); ok('.obj: deleting a face of two lines', /^f 1 2 3\s*$/m.test(r.s) && !/^\s*4/m.test(r.s), r.s)
    for (const n of ['B', ' ']) { await open('odd.obj', two()); await set(p, 'A', { name: n }); ok(`.obj: the name "${n}" does not fit`, (await text()).to === '/odd.glb') }
    await open('odd.obj', two()); await set(p, 'A', { scale: 0.00001 }); r = await text(); const v = r.s.split('\n').filter((l) => l[0] === 'v').slice(0, 4).map((l) => l.split(' ').slice(1).map(Number)); ok('.obj: small numbers keep their digits', Math.abs((v[1][0] - v[0][0]) / 1e-5 - 1) < 1e-3, JSON.stringify(v))
    await open('odd.stl', 'solid x\nfacet normal 0 0 1\nouter loop\nvertex 1.234568e-04 0 0\nvertex 3.333333e-05 2.765432e-04 0\nvertex 0 1.111111e-05 4.765400e-07\nendloop\nendfacet\nendsolid x\n'); await set(p, 'odd', { scale: 2 }); r = await text(); const e = r.s.split('\n').filter((l) => l.startsWith('vertex')).map((l) => l.split(' ').slice(1).map(Number)); ok('.stl: and so do powers of ten', r.to === '' && Math.abs((e[0][0] - e[2][0]) / 2.469136e-4 - 1) < 1e-5, JSON.stringify(e))
    const head = (n) => `ply\nformat binary_little_endian 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty char nx\nproperty char ny\nproperty char nz\n${n}element face 1\nproperty list uchar int vertex_indices\nend_header\n`, body = Buffer.alloc(45 + 13); [[0, 0, 0], [1, 0, 0], [0, 1, 0]].forEach((c, i) => { c.forEach((x, k) => body.writeFloatLE(x, i * 15 + k * 4)); body[i * 15 + 14] = 127 }); body[45] = 3; [0, 1, 2].forEach((x, k) => body.writeInt32LE(x, 46 + k * 4))
    await open('odd.ply', Buffer.concat([Buffer.from(head('')), body])); await set(p, 'odd', { turn: [90, 0, 0] }); ok('.ply: directions in whole numbers are not written over', (await text()).to === '/odd.glb')
    await open('odd.ply', Buffer.concat([Buffer.from(head('').replace('element vertex', 'element junk 99999999999999\nelement vertex')), body])); ok('.ply: a kind of nothing, very often', (await read(p)).of >= 1)
    // A slider that goes away and back to where it was.
    await p.load(dir + 'yard.glb'); const was = (await thing(p, 'Crate')).position; await set(p, 'Crate', { position: [9, 9, 9] }); await store(p); await p.order({ do: 'pick', text: 'Ball' });
    await p.getByLabel('Roughness').evaluate((el) => { const v = el.value; el.value = 90; el.dispatchEvent(new Event('input', { bubbles: true })); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })) }); await p.keyboard.press(mod + '+z'); await p.waitForTimeout(150); ok('undo after trying a slider', near(was, (await thing(p, 'Crate')).position, 1e-5) && (await p.news()).dirty === 1)
    const at = glb((await store(p)).b).nodes.find((n) => n.name === 'Crate'); ok('and that is what is saved', near(at.translation, was, 1e-5), JSON.stringify(at))
    const g = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1, 2] }], nodes: [{ name: 'Slant', matrix: [1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }, { name: 'Gone' }, { name: 'Head' }], extensions: { VRM: { node: 2 } } }
    await open('odd.obj', two() + 'cstype bezier\ndeg 3\ncurv 0 1 5 6 7 8\nend\n'); await set(p, 'A', { delete: true }); ok('.obj: nothing is cut from under a curve', (await text()).to === '/odd.glb')
    await open('odd.obj', '# from C:\\models\\\n' + two()); await set(p, 'B', { position: [20, 5, 0] }); r = await text(); ok('.obj: a remark ends with its line', r.s.startsWith('# from C:\\models\\\nv 0 0 0\n') && /^o A/m.test(r.s), r.s.slice(0, 60))
    await open('odd.obj', two().replace('v 0 0 0', 'v 0 0')); await set(p, 'A', { position: [3, 0, 0] }); r = await text(); ok('.obj: a point of two numbers stays a line', r.s.split('\n').length === two().split('\n').length, r.s)
    const splat = `ply\nformat ascii 1.0\nelement vertex 3\n${'x y z rot_0 rot_1 rot_2 rot_3 scale_0'.split(' ').map((n) => `property float ${n}\n`).join('')}end_header\n0 0 0 1 0 0 0 1\n1 0 0 1 0 0 0 1\n0 1 0 1 0 0 0 1\n`
    await open('odd.ply', splat); await set(p, 'odd', { position: [4, 0, 0] }); ok('.ply: splats are moved in place', (await text()).to === ''); await set(p, 'odd', { turn: [0, 90, 0] }); ok('.ply: and not turned there', (await text()).to === '/odd.glb')
    const far = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Slant', matrix: [1, 0, 0, 0, 3, 1, 0, 0, 0, 0, 1, 0, 60000, 0, 0, 1] }] }; await open('odd.gltf', JSON.stringify(far)); for (const a of [90, 180, 270, 0]) await set(p, 'Slant', { turn: [0, 0, a] }); const m4 = JSON.parse((await text()).s).nodes[0].matrix; ok('.gltf: a slanted thing turned once around is as before', !!m4 && near(m4, far.nodes[0].matrix, 1e-2), JSON.stringify(m4))
    await p.load(dir + 'yard.glb'); await p.order({ do: 'pick', text: 'Ball' }); await p.order({ tool: 'Duplicate' }); await p.order({ tool: 'Undo' }); ok('undo of a copy clears the panel', !(await p.locator('.sceneside').innerText()).includes('Ball 2') && await p.getByLabel('Name', { exact: true }).count() === 0)
    await p.order({ do: 'pick', text: 'Ball' }); await p.order({ tool: 'Duplicate' }); ok('a shared material is told', /share this material/.test((await p.order({ do: 'write', set: { color: '#00ff00' } })).note)); await p.order({ tool: 'Change only this one' }); ok('and not once it is one\'s own', (await p.order({ do: 'write', set: { color: '#0000ff' } })).note === undefined)
    const lacks = readFileSync(dir + 'yard.glb'), L = lacks.readUInt32LE(12), gj = JSON.parse(lacks.subarray(20, 20 + L)); gj.asset.extras = { veinLacks: ['pictures', 'movement'] }; let jt = JSON.stringify(gj); while (jt.length % 4) jt += ' '; const H = Buffer.alloc(20), rest = lacks.subarray(20 + L); H.write('glTF'); H.writeUInt32LE(2, 4); H.writeUInt32LE(20 + jt.length + rest.length, 8); H.writeUInt32LE(jt.length, 12); H.write('JSON', 16); writeFileSync(dir + 'odd.glb', Buffer.concat([H, Buffer.from(jt), rest]))
    await p.load(dir + 'odd.glb', 'odd.blend'); ok('what a .blend loses is said', /pictures and movement/.test((await read(p)).left_out)); ok('and not in the saved file', !glb((await store(p)).b).asset.extras)
    await p.load(dir + 'yard.glb'); const low = Math.min(...(await read(p)).things.filter((t) => t.box).map((t) => t.box[0][1])); await p.order({ do: 'write', set: { add: 'floor' } }); ok('a floor lies under everything', Math.abs((await thing(p, 'Floor')).box[0][1] - low) < 1e-3)
    await p.load(dir + 'yard.glb', 'yard.blend'); ok('the line below says where a .blend is saved', /saved as a new \.glb/.test(await p.locator('.foot').innerText()))
    await p.load(dir + 'yard.glb'); await p.order({ do: 'pick', text: 'Ball' }); await p.getByLabel('Roughness').evaluate((el) => { el.value = 90; el.dispatchEvent(new Event('input', { bubbles: true })) }); const held = glb((await store(p)).b); ok('a save while a slider is held has what it shows', held.materials.some((m) => Math.abs((m.pbrMetallicRoughness?.roughnessFactor ?? 1) - 0.9) < 0.01) && (await p.news()).dirty === 0)
    await open('odd.gltf', JSON.stringify(g)); await set(p, 'Slant', { position: [5, 6, 7] }); let j = JSON.parse((await text()).s); ok('.gltf: a slanted thing stays slanted', near(j.nodes[0].matrix, [1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1], 1e-5), JSON.stringify(j.nodes[0]))
    await set(p, 'Gone', { delete: true }); j = JSON.parse((await text()).s); ok('.gltf: what an unlisted extension counts on stays', j.nodes[j.extensions.VRM.node].name === 'Head')
  },
  async fresh(p) {
    writeFileSync(dir + 'new.glb', ''); await p.load(dir + 'new.glb'); ok('an empty file is a new scene with a sun', (await read(p)).things.map((t) => t.name).join() === 'Sun'); await p.order({ do: 'write', set: { add: 'floor' } }); await p.order({ do: 'write', set: { add: 'ball', color: '#e5566b' } }); await p.order({ do: 'write', set: { add: 'ring' } }); await p.order({ tool: 'Select everything' }); await p.order({ tool: 'Group' }); ok('a group', (await read(p)).things.find((t) => t.name === 'Group')); await p.order({ tool: 'Ungroup' }); put('new.glb', (await store(p)).b)
    await p.waitForTimeout(200); await p.screenshot({ path: dir + 'out-new.png' })
  },
}
for (const [n, j] of Object.entries(jobs)) { if (only && !only.split(',').includes(n)) continue; const p = await start(); try { await j(p) } catch (e) { bad++; console.log('FAIL', n, e.stack.slice(0, 600)) } if (p.problems.length) { bad++; console.log('FAIL', n, 'errors in the page:', p.problems.join('\n').slice(0, 900)) } await p.close() }
await stop(); console.log(bad ? bad + ' failed' : 'all good'); process.exit(bad ? 1 : 0)
