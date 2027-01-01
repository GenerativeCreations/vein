"""Opens what test/scenes.mjs saved in Blender, which is what other programs will see: python check_scenes.py DIR"""
import bpy, sys
from mathutils import Vector
d = sys.argv[1] + '/scenes/'; bad = 0
def ok(what, yes, more=''):
    global bad; bad += not yes; print('ok  ' if yes else 'FAIL', what, '' if yes else more)
def load(f):
    bpy.ops.wm.read_factory_settings(use_empty=True); e = f.rsplit('.', 1)[1]
    {'glb': bpy.ops.import_scene.gltf, 'gltf': bpy.ops.import_scene.gltf, 'obj': bpy.ops.wm.obj_import, 'stl': bpy.ops.wm.stl_import, 'ply': bpy.ops.wm.ply_import}[e](filepath=d + f)
    bpy.context.view_layer.update(); return bpy.data.objects
def box(*names):
    p = [o.matrix_world @ Vector(c) for o in (bpy.data.objects[n] for n in names) for c in (v.co for v in o.data.vertices)]
    return [round(f(v[i] for v in p), 3) for f in (min, max) for i in range(3)]
def near(a, b, e=.01): return len(a) == len(b) and all(abs(x - y) < e for x, y in zip(a, b))
def base(m): return m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value[:3]
def out(name):  # every face of a closed shape looks outwards
    o = bpy.data.objects[name]; m = o.matrix_world; c = sum((m @ v.co for v in o.data.vertices), Vector()) / len(o.data.vertices); n = m.to_3x3().inverted().transposed()
    return all((n @ p.normal).dot(m @ p.center - c) > 0 for p in o.data.polygons)
o = load('out-yard.glb'); names = set(o.keys())
ok('.glb: names', {'Crate', 'Ball', 'Hat', 'Beam', 'Lantern', 'Camera', 'Bones 2'} <= names and 'Post' not in names, names)
r = 2 ** .5; ok('.glb: crate moved, turned, doubled', near(box('Crate'), [-2 - r, -r, 1, -2 + r, r, 3]), box('Crate'))
ok('.glb: ball is green metal', near(base(o['Ball'].data.materials[0]), (0, 1, 0))); ok('.glb: the picture is still there', any(i.size[0] == 64 for i in bpy.data.images)); ok('.glb: movement', len(bpy.data.actions) >= 1)
ok('.glb: lights', o['Beam'].data.type == 'SPOT' and o['Sun'].data.type == 'SUN')
o = load('out-yard.gltf'); ok('.gltf with its files', near(box('Crate'), [-2.5, -.5, 1.5, -1.5, .5, 2.5]), box('Crate'))
o = load('out-whole.glb'); ok('.gltf as one .glb, pictures inside', 'New' in o and any(i.size[0] == 64 for i in bpy.data.images), o.keys())
o = load('out-yard.obj'); ok('.obj', set(o.keys()) == {'Ball', 'Log'} and near(box('Ball'), [-.6, -.6, 2, .6, .6, 3.2]) and near(box('Log'), [1.25, -.4, .35, 2.75, .4, 1.15]), (o.keys(), box(*o.keys())))
ok('.obj: materials and faces', len(o['Log'].data.materials) == 2 and out('Log') and out('Ball'))
for f in ('post.stl', 'post-words.stl', 'post.ply', 'post-words.ply'):
    o = load('out-' + f); n = o.keys()[0]; b = box(n)
    # Moved by 5 along the axis it was turned about.
    ok(f, near(b, [1.6, -.4, 5, 2.4, .4, 6.5]) and out(n), b)
o = load('out-obj.glb'); ok('.obj as .glb', near(base(o['Ball'].data.materials[0]), (0, 1, 0)) and {'Ball', 'Log'} <= set(o.keys()), o.keys())
o = load('out-fbx.glb'); ok('.fbx as .glb', near(box('Crate'), [-2.5, -.5, 0, -1.5, .5, 1], .02) and near(box('Post'), [1.6, -.4, 0, 2.4, .4, 1.5], .02), (box('Crate'), box('Post')))
o = load('out-packed.glb'); ok('packed shapes stay packed and whole', near(box('Crate'), [-2.5, -.5, 1.5, -1.5, .5, 2.5]), box('Crate'))
for e in ('obj', 'stl', 'ply'): o = load('out-copy.' + e); b = box(*[x.name for x in o if x.type == 'MESH']); want = [-2.5, 0, -2.25, 2.4, 2.5, .6] if e == 'ply' else [-2.5, -.6, 0, 2.4, 2.25, 2.5]; ok('a copy as ' + e, near(b, want), b)
o = load('out-new.glb'); ok('a new scene', {'Floor', 'Ball', 'Ring', 'Sun'} <= set(o.keys()), o.keys()); ok('new shapes look outwards', out('Ball'))
print('all good' if not bad else f'{bad} failed'); sys.exit(bool(bad))
