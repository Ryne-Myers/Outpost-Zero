"""Run with Blender 4.x: blender -b -t 2 -P tools/render_sprites.py -- model.glb output.png
Only use owner-approved, license-cleared source models. No gameplay changes.
"""
import bpy
import sys
from pathlib import Path
from mathutils import Vector

args = sys.argv[sys.argv.index("--")+1:]
if len(args) != 2:
    raise SystemExit("Expected source GLTF/GLB and output PNG")
src, dst = map(lambda p: Path(p).resolve(), args)
if src.suffix.lower() not in (".glb", ".gltf") or dst.suffix.lower() != ".png":
    raise ValueError("Use GLB/GLTF input and PNG output")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(src))
scene = bpy.context.scene
meshes = [o for o in scene.objects if o.type == 'MESH']
if not meshes:
    raise ValueError("No imported meshes")
bpy.context.view_layer.update()
corners = [o.matrix_world @ Vector(v) for o in meshes for v in o.bound_box]
lo = Vector(tuple(min(v[i] for v in corners) for i in range(3)))
hi = Vector(tuple(max(v[i] for v in corners) for i in range(3)))
center = (lo + hi) / 2
span = max(hi-lo)
if span <= 0:
    raise ValueError("Degenerate model")
direction = Vector((1,-1,0.81649658)).normalized()
bpy.ops.object.camera_add(location=center+direction*span*4)
cam = bpy.context.object
cam.rotation_euler = (center-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.type = 'ORTHO'
rot = cam.rotation_euler.to_matrix().inverted()
projected = [rot @ (v-center) for v in corners]
cam.data.ortho_scale = 1.18*max(max(v[i] for v in projected)-min(v[i] for v in projected) for i in (0,1))
cam.data.clip_end = max(1000, span*20)
scene.camera = cam
for offset, energy, color in [((-3,-4,7),1100,(1,.88,.74)),((4,1,4),650,(.62,.79,1)),((0,5,5),850,(.85,.94,1))]:
    bpy.ops.object.light_add(type='AREA', location=center+Vector(offset)*span)
    light=bpy.context.object
    light.rotation_euler=(center-light.location).to_track_quat('-Z','Y').to_euler()
    light.data.energy=energy*span*span
    light.data.shape='DISK'
    light.data.size=span*3
    light.data.color=color
scene.world=bpy.data.worlds.new("Sprite ambient")
scene.world.use_nodes=True
scene.world.node_tree.nodes.get("Background").inputs[0].default_value=(.22,.27,.36,1)
scene.world.node_tree.nodes.get("Background").inputs[1].default_value=.45
scene.render.engine='CYCLES'
scene.cycles.samples=24
scene.cycles.use_denoising=True
scene.render.resolution_x=512
scene.render.resolution_y=512
scene.render.resolution_percentage=100
scene.render.film_transparent=True
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGBA'
dst.parent.mkdir(parents=True,exist_ok=True)
scene.render.filepath=str(dst)
bpy.ops.render.render(write_still=True)
