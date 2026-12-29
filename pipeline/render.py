"""Blender: the Brazos valley as a 3D model, with the river at each level given after `--`.
Heights are real (USGS LiDAR) but stretched 20 times so the low valley is visible. Buildings are markers, not true sizes."""
import sys
from pathlib import Path
import bpy, numpy as np
from mathutils import Vector
D = Path(__file__).resolve().parent.parent / "data" / "raw" / "scene"; a = sys.argv[sys.argv.index("--") + 1:]; W, SPP = int(a[0]), int(a[1]); ANIM = a[2] == "anim"
# still pictures: a list of levels. animation: "anim <first> <last> <step>" over 240 frames, slower where the valley floods
def level_at(f): return float(np.interp(f, [0, 60, 210, 239], [8, 40, 55.2, 55.2]))
LEVELS = [(f, level_at(f)) for f in range(int(a[3]), int(a[4]), int(a[5]))] if ANIM else [(None, float(v)) for v in a[2:]]
S = np.load(D / "scene.npz"); z, reach, ref, hi = S["z"], S["reach"], S["ref"], S["hi"]; lo, s1 = S["lohi"]; h, w = z.shape; K, FT = .03, .3048 / 1000 * 20; Z0 = 40; X, Y = (np.arange(w) - w / 2) * K, (h / 2 - np.arange(h)) * K
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene

def mesh(name, V, F, mat, smooth=False, uv=None):
    m = bpy.data.meshes.new(name); n = F.shape[1]; m.vertices.add(len(V)); m.vertices.foreach_set("co", V.astype("f4").ravel()); m.loops.add(F.size); m.loops.foreach_set("vertex_index", F.astype("i4").ravel()); m.polygons.add(len(F)); m.polygons.foreach_set("loop_start", np.arange(0, F.size, n, dtype="i4"))
    if uv is not None: m.uv_layers.new(name="UVMap").data.foreach_set("uv", uv[F.ravel()].astype("f4").ravel())
    m.polygons.foreach_set("use_smooth", np.full(len(F), smooth)); m.update(calc_edges=True); m.validate(); o = bpy.data.objects.new(name, m); m.materials.append(mat); sc.collection.objects.link(o); return o
def mat(name, color, rough=.8, **k):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough
    for q, v in k.items(): b.inputs[q.replace("_", " ")].default_value = v
    return m, b
idx = np.arange(h * w).reshape(h, w); G = np.stack([idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:], idx[:-1, :-1]], -1).reshape(-1, 4); xx, yy = np.meshgrid(X, Y)
land, b = mat("land", (1, 1, 1), .95); nt = land.node_tree; im = nt.nodes.new("ShaderNodeTexImage"); im.image = bpy.data.images.load(str(D / "photo.png")); hs = nt.nodes.new("ShaderNodeHueSaturation"); hs.inputs["Saturation"].default_value = .8; hs.inputs["Value"].default_value = 1.7
nt.links.new(im.outputs["Color"], hs.inputs["Color"]); nt.links.new(hs.outputs["Color"], b.inputs["Base Color"])
zz = (z - Z0) * FT; mesh("land", np.c_[xx.ravel(), yy.ravel(), zz.ravel()], G, land, True, np.c_[(xx.ravel() - X[0]) / (X[-1] - X[0]), (yy.ravel() - Y[-1]) / (Y[0] - Y[-1])])
earth, _ = mat("earth", (.10, .052, .03)); base = -.55  # cut sides of the block
def skirt(name, line, m, floor=None):
    n = len(line); mesh(name, np.r_[line, np.c_[line[:, :2], np.full(n, base) if floor is None else floor]], np.stack([np.arange(n - 1), np.arange(1, n), np.arange(1, n) + n, np.arange(n - 1) + n], -1), m)
e = lambda r, c, q: np.c_[xx[r, c], yy[r, c], q[r, c]]
edges = [(-1, slice(None)), (slice(None), -1), (0, slice(None)), (slice(None), 0)]
for i, (r, c) in enumerate(edges): skirt(f"side{i}", e(r, c, zz), earth)
white, _ = mat("homes", (.93, .9, .84), .6); bi, bj = S["bi"], S["bj"]; r0, c0 = bj.astype(int), bi.astype(int); bz = zz[r0, c0]; x, y = (bi - w / 2) * K, (h / 2 - bj) * K; big = np.clip(np.sqrt(S["bp"]) / 9, .5, 2.2); hw, ht = .0085 * (1 + .35 * big), .034 * big + .014
q = np.array([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], "f4"); V = np.stack([x[:, None] + q[None, :, 0] * hw[:, None], y[:, None] + q[None, :, 1] * hw[:, None], bz[:, None] - .01 + q[None, :, 2] * ht[:, None]], -1).reshape(-1, 3)
f = np.array([[4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]); mesh("homes", V, (f[None] + 8 * np.arange(len(x))[:, None, None]).reshape(-1, 4), white)
water, _ = mat("water", (.004, .075, .23), .16, Specular_IOR_Level=.35, Alpha=.9)

sc.render.engine = "CYCLES"; pr = bpy.context.preferences.addons["cycles"].preferences
for kind in ("OPTIX", "CUDA"):
    try: pr.compute_device_type = kind; pr.get_devices(); [setattr(d, "use", d.type == kind) for d in pr.devices]; sc.cycles.device = "GPU"; break
    except TypeError: pass
sc.cycles.samples = SPP; sc.cycles.use_denoising = True; sc.render.film_transparent = True; sc.render.resolution_x, sc.render.resolution_y = W, W * 9 // 16; sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"; sc.render.use_persistent_data = True
wd = bpy.data.worlds.new("sky"); sc.world = wd; wd.use_nodes = True; bg = wd.node_tree.nodes["Background"]; bg.inputs[0].default_value = (.72, .84, 1, 1); bg.inputs[1].default_value = .75
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 4.2; sun.data.angle = .02; sun.data.color = (1, .93, .82); sun.rotation_euler = Vector((-.75, -.55, .62)).to_track_quat("Z", "Y").to_euler(); sc.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); cam.data.lens = 47; cam.location = (4.5, -31, 24); cam.rotation_euler = (Vector((.25, -.75, 0)) - cam.location).to_track_quat("-Z", "Y").to_euler(); sc.collection.objects.link(cam); sc.camera = cam

import json
from bpy_extras.object_utils import world_to_camera_view as project
bpy.context.view_layer.update(); lab = []
for n, i, j in zip(S["names"], S["ni"], S["nj"]):
    p = project(sc, cam, Vector(((i - w / 2) * K, (h / 2 - j) * K, zz[int(j), int(i)]))); lab.append([str(n), round(p.x, 4), round(1 - p.y, 4)])
ANIM or (D / "labels.json").write_text(json.dumps(lab))

def aim(f):  # slow sweep and descent
    t = f / 239; t = t * t * (3 - 2 * t); ang = np.radians(-16 + 32 * t); d = 46 - 2 * t; cam.location = (np.sin(ang) * d * .78, -np.cos(ang) * d * .78, d * (.66 - .1 * t)); cam.rotation_euler = (Vector((.3 - .6 * t, -.9, 0)) - cam.location).to_track_quat("-Z", "Y").to_euler()
if ANIM and "labels" in a:  # where each town sits in every frame, for the page to draw names on
    tr = []
    for f in range(240):
        aim(f); bpy.context.view_layer.update(); tr.append([[round(q.x, 4), round(1 - q.y, 4)] for i, j in zip(S["ni"], S["nj"]) for q in [project(sc, cam, Vector(((i - w / 2) * K, (h / 2 - j) * K, zz[int(j), int(i)])))]])
    (D / "track.json").write_text(json.dumps(dict(names=[str(n) for n in S["names"]], levels=[round(level_at(f), 2) for f in range(240)], at=tr))); LEVELS = []
for num, lv in LEVELS:
    if ANIM: (D / "anim").mkdir(exist_ok=True); aim(num); sc.world.node_tree.nodes["Background"].inputs[0].default_value = (.72, .84, 1, 1)
    for o in [o for o in bpy.data.objects if o.name.startswith("wet")]: bpy.data.objects.remove(o)
    surf = (ref + (max(lv, lo - 2) - lo) / (s1 - lo) * np.maximum(hi - ref, 5) - Z0) * FT; wet = (reach <= lv) | S["chan"]; ws = np.where(wet, surf, zz - .012)
    V = np.c_[xx.ravel(), yy.ravel(), ws.ravel()]; near = wet.copy(); near[1:] |= wet[:-1]; near[:-1] |= wet[1:]; near[:, 1:] |= wet[:, :-1]; near[:, :-1] |= wet[:, 1:]; F = G[near.ravel()[G].all(1)]; mesh("wet", V, F, water, True)
    for i, (r, c) in enumerate(edges): skirt(f"wetside{i}", e(r, c, np.where(wet, np.maximum(surf, zz), zz)) + np.array([[0, -.004, 0], [.004, 0, 0], [0, .004, 0], [-.004, 0, 0]][i]), water, zz[r, c])
    sc.render.filepath = str(D / "anim" / f"{num:04d}.png") if ANIM else str(D / f"valley_{lv:g}.png"); bpy.ops.render.render(write_still=True); print("rendered", lv, flush=True)
