# Makes ci/models/*, the files models_tests.blood reads. Needs Blender's own Python package: pip install bpy.
# python make_models.py OUT TAG     Prints what Blender itself shows, which is what the tests ask for.
import bpy, sys
out, tag = sys.argv[1], sys.argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
def paint(name, rgb):
    m = bpy.data.materials.new(name); m.use_nodes = True
    for n in m.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            n.inputs['Base Color'].default_value = (*rgb, 1); n.inputs['Roughness'].default_value = .25; n.inputs['Metallic'].default_value = .75
    return m
add = bpy.ops.mesh
# a box in two colors, with a cone hanging on it
add.primitive_cube_add(location=(0, 0, 1)); box = bpy.context.object; box.name = 'Box'; box.scale = (1, .6, 1.4)
box.data.materials.append(paint('Red', (1, 0, 0))); box.data.materials.append(paint('Blue', (0, 0, 1)))
for p in box.data.polygons[:2]: p.material_index = 1
add.primitive_cone_add(location=(0, 0, 2), vertices=8); cone = bpy.context.object; cone.name = 'Cone'; cone.parent = box
cone.rotation_mode = 'QUATERNION'; cone.rotation_quaternion = (.8, .6, 0, 0)
# half a ball, mirrored and rounded, and a row of planks
add.primitive_cube_add(location=(4, 0, 0)); half = bpy.context.object; half.name = 'Half'
for v in half.data.vertices: v.co.x = max(0, v.co.x)
half.modifiers.new('M', 'MIRROR'); half.modifiers.new('S', 'SUBSURF').levels = 2
add.primitive_cube_add(location=(-4, 0, 0), size=.5); row = bpy.context.object; row.name = 'Row'
r = row.modifiers.new('A', 'ARRAY'); r.count = 4; r.relative_offset_displace = (0, 1.5, 0)
# an arm on two bones, bent
bpy.ops.object.armature_add(location=(0, 4, 0)); rig = bpy.context.object; rig.name = 'Rig'; bpy.ops.object.mode_set(mode='EDIT')
e = rig.data.edit_bones; a = e[0]; a.name = 'upper'; a.head = (0, 0, 0); a.tail = (0, 0, 2); b = e.new('lower'); b.head = a.tail; b.tail = (0, 0, 4); b.parent = a
bpy.ops.object.mode_set(mode='POSE'); p = rig.pose.bones['lower']; p.rotation_mode = 'XYZ'; p.rotation_euler = (1.1, 0, .3); bpy.ops.object.mode_set(mode='OBJECT')
add.primitive_cylinder_add(vertices=8, radius=.4, depth=4, location=(0, 4, 2)); arm = bpy.context.object; arm.name = 'Arm'
for n in ('upper', 'lower'): arm.vertex_groups.new(name=n)
for v in arm.data.vertices: arm.vertex_groups['lower' if v.co.z > 0 else 'upper'].add([v.index], 1, 'REPLACE')
arm.modifiers.new('A', 'ARMATURE').object = rig
# copies of a collection, things that are switched off, and a lamp
kit = bpy.data.collections.new('Kit'); add.primitive_ico_sphere_add(location=(.5, 0, 0), subdivisions=1); ico = bpy.context.object; ico.name = 'Ico'
bpy.context.collection.objects.unlink(ico); kit.objects.link(ico); kit.instance_offset = (.5, 0, 0)
many = bpy.data.objects.new('Many', None); many.instance_type = 'COLLECTION'; many.instance_collection = kit; many.location = (0, -3, 0); many.scale = (.5, .5, 1); bpy.context.collection.objects.link(many)
add.primitive_cube_add(location=(20, 0, 0)); bpy.context.object.hide_set(True)
add.primitive_cube_add(location=(0, 20, 0)); bpy.context.object.hide_viewport = True
bpy.ops.object.light_add(type='SUN', location=(5, 5, 5)); bpy.context.object.name = 'Sun'; bpy.context.object.data.energy = 3
bpy.context.view_layer.update()
bpy.context.preferences.filepaths.file_preview_type = 'NONE'
if tag == '42': bpy.data.libraries.write(f'{out}/bench_{tag}.blend', {bpy.context.scene}, compress=True)
else: bpy.ops.wm.save_as_mainfile(filepath=f'{out}/bench_{tag}.blend', compress=True)
if tag == '42': bpy.ops.export_scene.fbx(filepath=f'{out}/bench.fbx', object_types={'MESH', 'EMPTY', 'ARMATURE'}, use_visible=True, bake_anim=False)
dg = bpy.context.evaluated_depsgraph_get(); faces = 0; area = 0; pts = []
for i in dg.object_instances:
    if i.object.type != 'MESH': continue
    m = i.object.to_mesh(); w = i.matrix_world.copy(); m.transform(w); m.calc_loop_triangles()
    faces += len(m.loop_triangles); area += sum(p.area for p in m.polygons); pts += [v.co.copy() for v in m.vertices]
print('TRUTH', faces, round(area, 3), [round(min(p[k] for p in pts), 3) for k in range(3)], [round(max(p[k] for p in pts), 3) for k in range(3)])
