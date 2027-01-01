"""Makes one small scene in Blender and saves it as every kind of 3D file. Needs bpy: python make_scenes.py DIR"""
import bpy, math, os, sys
d = os.path.join(sys.argv[1], 'scenes'); os.makedirs(d, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
img = bpy.data.images.new('checks', 64, 64); img.pixels = [v for y in range(64) for x in range(64) for v in ((.9, .5, .1, 1) if (x // 8 + y // 8) % 2 else (.1, .3, .6, 1))]
img.filepath_raw = os.path.join(d, 'checks.png'); img.file_format = 'PNG'; img.save()
def mat(name, c, pic=False, metal=0, rough=.5):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    if pic: t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img; m.node_tree.links.new(t.outputs[0], b.inputs['Base Color'])
    return m
red, wood, steel = mat('Red', (.8, .05, .05)), mat('Checks', (1, 1, 1), True), mat('Steel', (.7, .7, .75), metal=1, rough=.25)
def last(name, m): o = bpy.context.object; o.name = name; o.data.name = name; o.data.materials.append(m); return o
bpy.ops.mesh.primitive_cube_add(size=1, location=(-2, 0, .5)); last('Crate', wood)
bpy.ops.mesh.primitive_uv_sphere_add(radius=.6, location=(0, 0, .6)); last('Ball', red); bpy.ops.object.shade_smooth()
bpy.ops.mesh.primitive_cylinder_add(radius=.4, depth=1.5, location=(2, 0, .75)); c = last('Post', steel); c.data.materials.append(red); c.data.polygons[0].material_index = 1
plain = [bpy.data.objects[n] for n in ('Crate', 'Ball', 'Post')]
def only(l):
    bpy.ops.object.select_all(action='DESELECT')
    for o in l: o.select_set(True)
    bpy.context.view_layer.objects.active = l[0]
only(plain)
bpy.ops.wm.obj_export(filepath=d + '/yard.obj', export_selected_objects=True, path_mode='RELATIVE')
only([bpy.data.objects['Post']])
bpy.ops.wm.stl_export(filepath=d + '/post.stl', export_selected_objects=True)
bpy.ops.wm.stl_export(filepath=d + '/post-words.stl', export_selected_objects=True, ascii_format=True)
bpy.ops.wm.ply_export(filepath=d + '/post.ply', export_selected_objects=True, export_normals=True)
bpy.ops.wm.ply_export(filepath=d + '/post-words.ply', export_selected_objects=True, export_normals=True, ascii_format=True)
# A figure of two bones that bows, a lamp and a camera.
bpy.ops.mesh.primitive_cylinder_add(radius=.25, depth=2, location=(0, 2, 1), vertices=12); f = last('Figure', red)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.subdivide(number_cuts=6); bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.armature_add(location=(0, 2, 0)); a = bpy.context.object; a.name = 'Bones'
bpy.ops.object.mode_set(mode='EDIT'); e = a.data.edit_bones; e[0].name = 'Low'; e[0].tail = (0, 0, 1); b = e.new('High'); b.head = (0, 0, 1); b.tail = (0, 0, 2); b.parent = e['Low']; bpy.ops.object.mode_set(mode='OBJECT')
f.select_set(True); bpy.ops.object.parent_set(type='ARMATURE_AUTO')
p = a.pose.bones['High']; p.rotation_mode = 'XYZ'
for t, r in ((1, 0), (24, 1)): p.rotation_euler = (r, 0, 0); p.keyframe_insert('rotation_euler', frame=t)
bpy.ops.object.light_add(type='SUN', location=(3, -3, 5), rotation=(.6, .4, 0)); bpy.context.object.data.energy = 3
bpy.ops.object.light_add(type='POINT', location=(-1, -2, 2)); bpy.context.object.data.energy = 100; bpy.context.object.name = 'Lantern'
bpy.ops.object.camera_add(location=(0, -8, 3), rotation=(1.3, 0, 0))
g = dict(export_lights=True, export_cameras=True, export_extras=True)
bpy.ops.export_scene.gltf(filepath=d + '/yard.glb', export_format='GLB', **g)
bpy.ops.export_scene.gltf(filepath=d + '/yard.gltf', export_format='GLTF_SEPARATE', **g)
try: bpy.ops.export_scene.gltf(filepath=d + '/packed.glb', export_format='GLB', export_draco_mesh_compression_enable=True, **g)
except Exception as x: print('no draco', x)
bpy.ops.export_scene.fbx(filepath=d + '/yard.fbx', path_mode='COPY', embed_textures=True)
bpy.ops.wm.save_as_mainfile(filepath=d + '/yard.blend', compress=True)
