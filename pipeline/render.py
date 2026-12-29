"""Blender: light the painted ground from straight above, with real shadows from banks, trees and buildings. The browser drapes the result over the 3D valley.
Heights are real (USGS LiDAR) but stretched 20 times so the low valley shows. Buildings and trees are markers, not true sizes.
blender --background --python pipeline/render.py -- <width> <samples>"""
import sys
from pathlib import Path
import bpy, numpy as np
from mathutils import Vector
D = Path(__file__).resolve().parent.parent / "data" / "raw" / "scene"; a = sys.argv[sys.argv.index("--") + 1:]; W, SPP = int(a[0]), int(a[1])
S = np.load(D / "scene.npz"); z10 = S["z10"]; H1, W1 = z10.shape; w, h = W1 // 3, H1 // 3; K, FT, Z0 = .03, .3048 / 1000 * 20, 40  # 1 unit is 1 km
gx, gy = lambda i: (i - (w - 1) / 2) * K, lambda j: ((h - 1) / 2 - j) * K; X, Y = gx((np.arange(W1) - 1) / 3), gy((np.arange(H1) - 1) / 3); XW, YH = gx(w - 1) - gx(0), gy(0) - gy(h - 1)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene

def mesh(name, V, F, mat, smooth=False, uv=None):
    m = bpy.data.meshes.new(name); n = F.shape[1]; m.vertices.add(len(V)); m.vertices.foreach_set("co", V.astype("f4").ravel()); m.loops.add(F.size); m.loops.foreach_set("vertex_index", F.astype("i4").ravel()); m.polygons.add(len(F)); m.polygons.foreach_set("loop_start", np.arange(0, F.size, n, dtype="i4"))
    if uv is not None: m.uv_layers.new(name="UVMap").data.foreach_set("uv", uv[F.ravel()].astype("f4").ravel())
    m.polygons.foreach_set("use_smooth", np.full(len(F), smooth)); m.update(calc_edges=True); o = bpy.data.objects.new(name, m); m.materials.append(mat); sc.collection.objects.link(o); return o
def mat(name, color, rough=.9):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Specular IOR Level"].default_value = .1; return m, b

# ground, with tree crowns as bumps where the land cover says trees
rng = np.random.default_rng(4); tree = S["tree"]; crown = np.where(tree, rng.random(tree.shape) ** 1.5 * .022 + .006, 0); xx, yy = np.meshgrid(X, Y); zz = (z10 - Z0) * FT + crown
idx = np.arange(H1 * W1).reshape(H1, W1); G = np.stack([idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:], idx[:-1, :-1]], -1).reshape(-1, 4)
land, b = mat("land", (1, 1, 1), .95); nt = land.node_tree; im = nt.nodes.new("ShaderNodeTexImage"); im.image = bpy.data.images.load(str(D / "paint.png")); im.extension = "EXTEND"; nt.links.new(im.outputs["Color"], b.inputs["Base Color"])
mesh("land", np.c_[xx.ravel(), yy.ravel(), zz.ravel()], G, land, True, np.c_[xx.ravel() / XW + .5, yy.ravel() / YH + .5])
# buildings: same size and place as the ones the browser draws, so the shadows meet them
walls, _ = mat("homes", (.86, .84, .79), .7); bi, bj = S["bi"], S["bj"]; bz = (S["z"][np.round(bj).astype(int), np.round(bi).astype(int)] - Z0) * FT; big = np.clip(np.sqrt(S["bp"]) * .1, .12, 2.1); hw, ht = .0052 + .0052 * big, .012 + .02 * big
q = np.array([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], "f4"); V = np.stack([gx(bi)[:, None] + q[None, :, 0] * hw[:, None], gy(bj)[:, None] + q[None, :, 1] * hw[:, None], bz[:, None] - .01 + q[None, :, 2] * (ht + .01)[:, None]], -1).reshape(-1, 3)
f = np.array([[4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]); mesh("homes", V, (f[None] + 8 * np.arange(len(bi))[:, None, None]).reshape(-1, 4), walls)

sc.render.engine = "CYCLES"; pr = bpy.context.preferences.addons["cycles"].preferences
for kind in ("OPTIX", "CUDA"):
    try: pr.compute_device_type = kind; pr.get_devices(); [setattr(d, "use", d.type == kind) for d in pr.devices]; sc.cycles.device = "GPU"; break
    except TypeError: pass
sc.render.threads_mode = "FIXED"; sc.render.threads = 2; sc.cycles.samples = SPP; sc.cycles.use_denoising = False; sc.render.resolution_x, sc.render.resolution_y = W, round(W * YH / XW); sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"; sc.view_settings.exposure = .2
wd = bpy.data.worlds.new("sky"); sc.world = wd; wd.use_nodes = True; bg = wd.node_tree.nodes["Background"]; bg.inputs[0].default_value = (.74, .86, 1, 1); bg.inputs[1].default_value = .8
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 3.6; sun.data.angle = .03; sun.data.color = (1, .94, .84); sun.rotation_euler = Vector((-.75, -.55, .72)).to_track_quat("Z", "Y").to_euler(); sc.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); cam.data.type = "ORTHO"; cam.data.ortho_scale = XW; cam.location = (0, 0, 20); sc.collection.objects.link(cam); sc.camera = cam
sc.render.filepath = str(D / "top.png"); bpy.ops.render.render(write_still=True); print("rendered", flush=True)
