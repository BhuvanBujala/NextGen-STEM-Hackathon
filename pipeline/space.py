"""Files for the "How it works" page, all in web/space/.

python pipeline/space.py river    # river line, gauges and travel times -> river.json
python pipeline/space.py passes   # radar pictures of past floods, read by the same water spotter as new passes -> flood_*.webp, passes.json
python pipeline/space.py block    # Harvey's radar picture and water, cut to the 3D valley block for the film
blender --background --python pipeline/space.py -- 1120 24 0 192 1   # film frames: width, samples, first, last, step
python pipeline/space.py film     # frames -> pass.mp4 and its poster
"""
import json, sys
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parent.parent; OUT = ROOT / "web" / "space"; D = ROOT / "data" / "raw" / "scene"; FR = ROOT / "data" / "raw" / "science" / "frames"; FPS, NF = 24, 192

# ---------- the river from Waco to Richmond ----------
SITES = {"waco": ("08096500", "Waco", -97.0733325, 31.53600056), "highbank": ("08098290", "Highbank", -96.8249826, 31.13407098), "cameron": ("08106500", "Little River", -96.9466512, 30.83519047), "bryan": ("08108700", "Bryan", -96.544135, 30.6268665),
         "yegua": ("08110000", "Yegua Creek", -96.5074683, 30.3218773), "navasota": ("08110800", "Navasota River", -96.2416274, 30.9737987), "hempstead": ("08111500", "Hempstead", -96.1877387, 30.12910626), "richmond": ("08114000", "Richmond", -95.7577275, 29.5824589)}  # positions from USGS
def km(a, b): return 6371 * 2 * np.arcsin(np.sqrt(np.sin(np.radians(b[1] - a[1]) / 2) ** 2 + np.cos(np.radians(a[1])) * np.cos(np.radians(b[1])) * np.sin(np.radians(b[0] - a[0]) / 2) ** 2))
def thin(L, tol=.004):
    """Douglas-Peucker."""
    L = np.asarray(L); keep = np.zeros(len(L), bool); keep[[0, -1]] = True; S = [(0, len(L) - 1)]
    while S:
        i, j = S.pop(); p, q = L[i], L[j]; v = q - p; w = L[i + 1:j] - p
        if len(w) == 0: continue
        d = np.abs(v[0] * w[:, 1] - v[1] * w[:, 0]) / max(np.hypot(*v), 1e-12) if np.hypot(*v) else np.hypot(*w.T); k = int(d.argmax())
        if d[k] > tol: keep[i + 1 + k] = True; S += [(i, i + 1 + k), (i + 1 + k, j)]
    return L[keep]
def travel(a, b, G=10):
    """Days for a change in flow at a to show up at b: the shift that lines up their daily changes best (cross-correlation), on the days around the highest tenth of flows at a."""
    A, B = [np.r_[np.nan, np.diff(np.sqrt(np.maximum(x, 0)))] for x in (a, b)]; m = np.zeros(len(A), bool); t = np.nanquantile(a, .9)
    for i in np.flatnonzero(a >= t): m[max(0, i - 3):i + 4] = True
    r = []
    for g in range(G): x, y = A[:len(A) - g], B[g:]; k = np.isfinite(x) & np.isfinite(y) & m[:len(A) - g]; r.append(np.corrcoef(x[k], y[k])[0, 1])
    j = int(np.argmax(r)); s = (r[j - 1] - r[j + 1]) / (2 * (r[j - 1] - 2 * r[j] + r[j + 1])) if 0 < j < G - 1 else 0; return round(j + s, 1), round(float(r[j]), 2)
def river():
    import requests
    def nav(site, mode, dist): r = requests.get(f"https://api.water.usgs.gov/nldi/linked-data/nwissite/USGS-{site}/navigation/{mode}/flowlines", params=dict(distance=dist), timeout=90); r.raise_for_status(); return [np.array(f["geometry"]["coordinates"]) for f in r.json()["features"]]
    W = np.array(SITES["waco"][2:]); main = np.concatenate([x for x in reversed(nav(SITES["richmond"][0], "UM", 700))]); i = int(np.argmin(np.hypot(*((main - W) * [.86, 1]).T))); j = int(np.argmin(np.hypot(*((main - np.array(SITES["richmond"][2:])) * [.87, 1]).T))); main = main[i:j + 1]
    along = np.r_[0, np.cumsum([km(a, b) for a, b in zip(main, main[1:])])]; trib = {}
    for k in ("cameron", "yegua", "navasota"):  # from the gauge down to where it joins the Brazos
        L = np.concatenate(nav(SITES[k][0], "DM", 250)); d = np.array([np.hypot(*((main - p) * [.86, 1]).T).min() for p in L]); e = int(np.argmax(d < .0015)); trib[k] = thin(L[:e + 1]).round(4).tolist(); join = int(np.argmin(np.hypot(*((main - L[e]) * [.86, 1]).T))); trib[k + "_km"] = round(float(along[-1] - along[join]))
    q = {k: np.load(ROOT / "data" / "raw" / "long" / f"q_{k}.npz")["q"] for k in SITES}; G = []
    for k, (s, n, x, y) in SITES.items():
        t, r = (0, 1) if k == "richmond" else travel(q[k], q["richmond"]); i = int(np.argmin(np.hypot(*((main - [x, y]) * [.86, 1]).T))); g = dict(id=k, site=s, name=n, at=[x, y], km=trib.get(k + "_km", round(float(along[-1] - along[i]))))
        if k in trib: g["trib"] = True
        if r > .3 and (t > .5 or k == "richmond"): g["days"] = t; g["fit"] = r  # dam releases hide the travel time on some creeks: leave those out
        G.append(g)
    OUT.mkdir(exist_ok=True); (OUT / "river.json").write_text(json.dumps(dict(line=thin(main, .0012).round(4).tolist(), tribs={k: v for k, v in trib.items() if not k.endswith("_km")}, gauges=G, record=["1966", "2025"]), separators=(",", ":"))); print(G, len(thin(main)))

# ---------- past floods from the radar satellite ----------
PAST = {"2017-08-30": ("Harvey, 2017", 53.35), "2016-06-06": ("June 2016", 50.66), "2015-05-31": ("May 2015", 49.51), "2019-05-10": ("May 2019", 47.99), "2024-05-12": ("May 2024", 45.9)}  # river level USGS recorded when each pass was made
def passes():
    import xgboost as xgb
    from PIL import Image
    import satellite as S
    m = xgb.Booster(); m.load_model(S.MODEL); OUT.mkdir(exist_ok=True); L = []; B = S.BOX; acre = (B[2] - B[0]) * 111320 * np.cos(np.radians(29.57)) / S.W * (B[3] - B[1]) * 110850 / S.H / 4046.86
    for day, (name, stage) in PAST.items():
        its = S.search("sentinel-1-rtc", f"{day}T00:00:00Z/{day}T23:59:59Z"); orbit = its[0]["properties"]["sat:orbit_state"]; d = S.radar(its); p, new, seen, was = S.newwater(m, d, orbit); f = f"flood_{day.replace('-', '')}"
        g = np.clip((np.nan_to_num(d[0], nan=-25) + 22) / 20 * 255, 0, 255).astype("u1"); Image.fromarray(g).save(OUT / f"{f}.webp", quality=62, method=6)  # same gray scale as radar.jpg
        im = np.zeros((S.H, S.W, 4), "u1"); im[(p >= .5) & was] = (10, 90, 148, 230); im[new] = (214, 40, 90, 255); Image.fromarray(im).save(OUT / f"{f}_water.png", optimize=True)
        L.append(dict(name=name, time=min(i["properties"]["datetime"] for i in its), stage=stage, orbit=orbit, new_acres=round(float(new.sum() * acre)), water_acres=round(float(((p >= .5) & was).sum() * acre)), seen=round(float(seen.mean()), 3), picture=f"{f}.webp", water=f"{f}_water.png")); print(L[-1], flush=True)
    (OUT / "passes.json").write_text(json.dumps(L, indent=1))

# ---------- the film: a radar satellite passes over the valley, and its picture of Harvey appears through the cloud ----------
def block():
    from PIL import Image
    from pyproj import Transformer
    from scipy import ndimage as nd
    from grid import CRS, RAW, RES, X0, Y1
    T = Transformer.from_crs(4326, CRS, always_xy=True).transform; I = Transformer.from_crs(CRS, 4326, always_xy=True).transform; A = (-95.865, 29.505, -95.60, 29.665); h, w = np.load(D / "scene.npz")["z"].shape  # the area scene.py cuts out
    x0, y0 = T(A[0], A[1]); x1, y1 = T(A[2], A[3]); c0, r0 = int((x0 - X0) // RES), int((Y1 - y1) // RES); n = 2; gx, gy = np.meshgrid((np.arange(w * n) + .5) / n, (np.arange(h * n) + .5) / n); x, y = X0 + (c0 + gx * 3) * RES, Y1 - (r0 + gy * 3) * RES
    vv = np.load(RAW / "s1_20170830.npz")["vv"]; k = np.where(np.isfinite(vv), vv, np.nanmedian(vv)); db = 10 * np.log10(np.maximum(nd.map_coordinates(nd.uniform_filter(k, 2), [(Y1 - y) / 30 - .5, (x - X0) / 30 - .5], order=1), 1e-5)); g = np.clip((db + 21) / 19, 0, 1)
    lo, la = I(x, y); m = np.array(Image.open(OUT / "flood_20170830_water.png"))[..., 3] > 0; B = (-96.10, 29.34, -95.50, 29.80); wet = nd.map_coordinates(m.astype("f4"), [(B[3] - la) / (B[3] - B[1]) * m.shape[0] - .5, (lo - B[0]) / (B[2] - B[0]) * m.shape[1] - .5], order=1)
    FR.parent.mkdir(exist_ok=True); Image.fromarray((np.stack([g, wet.clip(0, 1), g * 0], -1) * 255).astype("u1")).save(FR.parent / "block.png"); print("water covers %.0f%% of the block" % (100 * (wet > .5).mean()))

def frames(W, SPP, first, last, step):
    import bpy
    from mathutils import Vector
    S = np.load(D / "scene.npz"); z, chan = S["z"], S["chan"]; h, w = z.shape; K, FT, Z0 = .03, .3048 / 1000 * 20, 40; X, Y = (np.arange(w) - w / 2) * K, (h / 2 - np.arange(h)) * K; xx, yy = np.meshgrid(X, Y); zz = (z - Z0) * FT  # heights stretched 20 times, as in the 3D view
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
    def mesh(name, V, F, mat, uv=None, smooth=False):
        m = bpy.data.meshes.new(name); m.from_pydata(np.asarray(V, float).tolist(), [], np.asarray(F).tolist())
        if uv is not None: m.uv_layers.new(name="UVMap").data.foreach_set("uv", uv[np.asarray(F).ravel()].astype("f4").ravel())
        m.polygons.foreach_set("use_smooth", np.full(len(F), smooth)); m.materials.append(mat); o = bpy.data.objects.new(name, m); sc.collection.objects.link(o); return o
    def mat(name): m = bpy.data.materials.new(name); m.use_nodes = True; return m, m.node_tree, m.node_tree.nodes["Principled BSDF"]
    def solid(name, c, rough=.6, metal=0): m, _, b = mat(name); b.inputs["Base Color"].default_value = (*c, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal; return m
    dials = []  # one pair of numbers per material: where the scan line is, how strongly the radar picture shows
    def behind(nt, soft):
        """1 on the side the satellite has already passed, times how much of the picture is showing."""
        N, L = nt.nodes, nt.links; g = N.new("ShaderNodeNewGeometry"); sx = N.new("ShaderNodeSeparateXYZ"); L.new(g.outputs["Position"], sx.inputs[0]); a, b = N.new("ShaderNodeValue"), N.new("ShaderNodeValue"); dials.append((a, b))
        d = N.new("ShaderNodeMath"); d.operation = "SUBTRACT"; L.new(a.outputs[0], d.inputs[0]); L.new(sx.outputs[0], d.inputs[1]); r = N.new("ShaderNodeMapRange"); r.inputs["From Min"].default_value = 0; r.inputs["From Max"].default_value = soft; L.new(d.outputs[0], r.inputs["Value"])
        q = N.new("ShaderNodeMath"); q.operation = "MULTIPLY"; L.new(r.outputs[0], q.inputs[0]); L.new(b.outputs[0], q.inputs[1]); return q.outputs[0], d.outputs[0], b.outputs[0]
    land, nt, b = mat("land"); N, L = nt.nodes, nt.links; b.inputs["Roughness"].default_value = .95; b.inputs["Specular IOR Level"].default_value = .1
    def tex(f, cs): t = N.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(str(f)); t.image.colorspace_settings.name = cs; return t
    photo, rad = tex(D / "photo.png", "sRGB"), tex(FR.parent / "block.png", "Non-Color"); hs = N.new("ShaderNodeHueSaturation"); hs.inputs["Saturation"].default_value = .8; hs.inputs["Value"].default_value = 1.15; L.new(photo.outputs["Color"], hs.inputs["Color"])
    sp = N.new("ShaderNodeSeparateColor"); L.new(rad.outputs["Color"], sp.inputs[0]); gray = N.new("ShaderNodeValToRGB"); gray.color_ramp.elements[0].color = (.004, .008, .012, 1); gray.color_ramp.elements[1].color = (.17, .22, .26, 1); gray.color_ramp.elements[0].position = .3; gray.color_ramp.elements[1].position = .95; L.new(sp.outputs[0], gray.inputs[0])
    def mix(f, a, c, kind="RGBA"): m = N.new("ShaderNodeMix"); m.data_type = kind; L.new(f, m.inputs[0]); i = [q for q in m.inputs if q.type == kind]; [L.new(v, s) if hasattr(v, "is_linked") else setattr(s, "default_value", v) for v, s in ((a, i[0]), (c, i[1]))]; return [q for q in m.outputs if q.type == kind][0]
    pic = mix(sp.outputs[1], gray.outputs[0], (.002, .07, .30, 1)); on, dist, show = behind(nt, .5); L.new(mix(on, hs.outputs[0], pic), b.inputs["Base Color"])
    glow = mix(sp.outputs[1], (0, 0, 0, 1), (.002, .085, .30, 1)); L.new(mix(on, (0, 0, 0, 1), glow), b.inputs["Emission Color"]); b.inputs["Emission Strength"].default_value = 1
    idx = np.arange(h * w).reshape(h, w)[::2, ::2]; G = np.stack([idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:], idx[:-1, :-1]], -1).reshape(-1, 4); uv = np.c_[(xx.ravel() - X[0]) / (X[-1] - X[0]), (yy.ravel() - Y[-1]) / (Y[0] - Y[-1])]; mesh("land", np.c_[xx.ravel(), yy.ravel(), zz.ravel()], G, land, uv, True)
    R, C = 2 * ((h - 1) // 2), 2 * ((w - 1) // 2); earth = solid("earth", (.02, .03, .038), .95)
    for r, c in ((R, slice(0, C + 1)), (slice(0, R + 1), C), (0, slice(0, C + 1)), (slice(0, R + 1), 0)): e = np.c_[xx[r, c], yy[r, c], zz[r, c]]; n = len(e); mesh("side", np.r_[e, np.c_[e[:, :2], np.full(n, -.7)]], np.stack([np.arange(n - 1), np.arange(1, n), np.arange(1, n) + n, np.arange(n - 1) + n], -1), earth)
    # cloud: hides the valley from a camera, and thins out behind the radar beam
    x0, x1, y0, y1 = X[0], X[C], Y[R], Y[0]
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, 1.75), scale=(x1 - x0 - .3, y1 - y0 - .3, 1.5)); cl = bpy.context.object; m = bpy.data.materials.new("cloud"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N, L = nt.nodes, nt.links
    out, vol, g = N.new("ShaderNodeOutputMaterial"), N.new("ShaderNodeVolumePrincipled"), N.new("ShaderNodeNewGeometry"); vol.inputs["Color"].default_value = (.95, .97, 1, 1); vol.inputs["Anisotropy"].default_value = .35; vol.inputs["Emission Color"].default_value = (.75, .87, 1, 1); vol.inputs["Emission Strength"].default_value = 0; L.new(vol.outputs[0], out.inputs["Volume"])
    ns = N.new("ShaderNodeTexNoise"); ns.inputs["Scale"].default_value = .33; ns.inputs["Detail"].default_value = 7; ns.inputs["Roughness"].default_value = .58; mv = N.new("ShaderNodeMapping"); L.new(g.outputs["Position"], mv.inputs[0]); L.new(mv.outputs[0], ns.inputs["Vector"])
    sx = N.new("ShaderNodeSeparateXYZ"); L.new(g.outputs["Position"], sx.inputs[0]); hp = N.new("ShaderNodeFloatCurve"); zr = N.new("ShaderNodeMapRange"); zr.inputs["From Min"].default_value = 1.0; zr.inputs["From Max"].default_value = 2.5; L.new(sx.outputs[2], zr.inputs["Value"]); L.new(zr.outputs[0], hp.inputs["Value"]); cv = hp.mapping.curves[0]; cv.points[0].location = (0, 0); cv.points[1].location = (1, 0); cv.points.new(.25, 1); cv.points.new(.55, .8); hp.mapping.update()
    def op(kind, a, c): q = N.new("ShaderNodeMath"); q.operation = kind; [L.new(v, q.inputs[i]) if hasattr(v, "is_linked") else setattr(q.inputs[i], "default_value", v) for i, v in enumerate((a, c))]; return q.outputs[0]
    edge = N.new("ShaderNodeMapRange"); edge.inputs["From Min"].default_value = .40; edge.inputs["From Max"].default_value = .62; L.new(op("SUBTRACT", ns.outputs[0], op("MULTIPLY", op("SUBTRACT", 1, hp.outputs[0]), .22)), edge.inputs["Value"])
    on, _, _ = behind(nt, 1.6); L.new(op("MULTIPLY", op("MULTIPLY", edge.outputs[0], 8.0), op("SUBTRACT", 1, op("MULTIPLY", on, 1.0))), vol.inputs["Density"]); cl.data.materials.append(m)
    # the satellite: a body, one long radar antenna and two solar wings, like Sentinel-1 (not to scale)
    sat = bpy.data.objects.new("sat", None); sc.collection.objects.link(sat); gold, gray_, panel, white = solid("foil", (.62, .40, .12), .35, 1), solid("antenna", (.55, .58, .6), .4, .6), solid("cells", (.012, .03, .11), .22, .3), solid("frame", (.8, .82, .84), .5)
    def part(loc, size, mt, rot=(0, 0, 0)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot, scale=size); o = bpy.context.object; o.data.materials.append(mt); o.parent = sat; bv = o.modifiers.new("b", "BEVEL"); bv.width = .012; bv.segments = 2
    part((0, 0, 0), (.62, .42, .5), gold); part((0, -.27, -.2), (2.5, .06, .36), gray_, (.55, 0, 0)); [part((i * .5 - 1, -.305, -.222), (.47, .012, .32), white, (.55, 0, 0)) for i in range(5)]
    for s in (-1, 1):
        part((0, s * .5 + .08, .12), (.04, .7, .04), white)
        for i in range(4): part((0, s * (.95 + i * .52) + .08, .12), (.62, .49, .02), panel, (0, .5, 0)); part((0, s * (.95 + i * .52) + .08, .112), (.64, .51, .012), white, (0, .5, 0))
    sat.scale = (1.25,) * 3
    # its radar beam: a thin sheet from the antenna down to one line of ground
    bm = bpy.data.materials.new("beam"); bm.use_nodes = True; nt = bm.node_tree; nt.nodes.clear(); N, L = nt.nodes, nt.links; out, ad, tr, em = [N.new(f"ShaderNode{k}") for k in ("OutputMaterial", "MixShader", "BsdfTransparent", "Emission")]; em.inputs[0].default_value = (.36, .74, 1, 1); bs = N.new("ShaderNodeValue"); L.new(bs.outputs[0], ad.inputs[0]); L.new(tr.outputs[0], ad.inputs[1]); L.new(em.outputs[0], ad.inputs[2]); L.new(ad.outputs[0], out.inputs[0])
    lm = bpy.data.materials.new("line"); lm.use_nodes = True; nt = lm.node_tree; nt.nodes.clear(); N, L = nt.nodes, nt.links; out, ad, tr, em = [N.new(f"ShaderNode{k}") for k in ("OutputMaterial", "MixShader", "BsdfTransparent", "Emission")]; em.inputs[0].default_value = (.55, .85, 1, 1); ls = N.new("ShaderNodeValue"); em.inputs[1].default_value = 2.5; L.new(ls.outputs[0], ad.inputs[0]); L.new(tr.outputs[0], ad.inputs[1]); L.new(em.outputs[0], ad.inputs[2]); L.new(ad.outputs[0], out.inputs[0])

    sc.render.engine = "CYCLES"; pr = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try: pr.compute_device_type = kind; pr.get_devices(); [setattr(d, "use", d.type == kind) for d in pr.devices]; sc.cycles.device = "GPU"; break
        except TypeError: pass
    sc.cycles.samples = SPP; sc.cycles.use_denoising = True; sc.cycles.volume_bounces = 2; sc.cycles.volume_biased = True; sc.cycles.volume_step_rate = 3; sc.cycles.adaptive_threshold = .03; sc.cycles.transparent_max_bounces = 16; sc.render.resolution_x, sc.render.resolution_y = W, W * 9 // 16; sc.render.threads_mode = "FIXED"; sc.render.threads = 2; sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"; sc.render.use_persistent_data = True
    wd = bpy.data.worlds.new("sky"); sc.world = wd; wd.use_nodes = True; bg = wd.node_tree.nodes["Background"]; bg.inputs[0].default_value = (.62, .78, 1, 1); bg.inputs[1].default_value = .85
    N, L = wd.node_tree.nodes, wd.node_tree.links; back = N.new("ShaderNodeBackground"); back.inputs[0].default_value = (0.01430, 0.03168, 0.05339, 1); lp, mx = N.new("ShaderNodeLightPath"), N.new("ShaderNodeMixShader"); L.new(lp.outputs["Is Camera Ray"], mx.inputs[0]); L.new(bg.outputs[0], mx.inputs[1]); L.new(back.outputs[0], mx.inputs[2]); L.new(mx.outputs[0], N["World Output"].inputs[0])  # shows as #0d2433, the page's band color
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 5; sun.data.angle = .03; sun.data.color = (1, .95, .87); sun.rotation_euler = Vector((-.6, -.6, .75)).to_track_quat("Z", "Y").to_euler(); sc.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); cam.data.lens = 47; cam.location = (0, -36.5, 24.5); cam.rotation_euler = (Vector((0, .5, 1.9)) - cam.location).to_track_quat("-Z", "Y").to_euler(); sc.collection.objects.link(cam); sc.camera = cam
    FR.mkdir(parents=True, exist_ok=True); smooth = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(min(max((v - a) / (b - a), 0), 1))
    for f in range(first, last, step):  # 0-5.4 s the pass, then hold the picture, then the cloud comes back: the last frame meets the first
        t = f / NF; at = -20 + 40 * min(t / .7, 1); show = 1 - smooth(.86, .995, t)
        for a, b in dials: a.outputs[0].default_value = at; b.outputs[0].default_value = show
        mv.inputs[1].default_value = (.5 * np.cos(2 * np.pi * t), .25 * np.sin(2 * np.pi * t), 0); sat.location = (at, 3.2, 7.4); sat.hide_render = abs(at) > 19.9
        for o in [o for o in bpy.data.objects if o.name.startswith("scan")]: bpy.data.objects.remove(o)
        inside = x0 < at < x1; fade = smooth(x0 - .1, x0 + 1.2, at) * (1 - smooth(x1 - 1.2, x1 + .1, at)); bs.outputs[0].default_value = .36 * fade; ls.outputs[0].default_value = .95 * fade
        if inside:
            j = int(np.clip(round(at / K + w / 2), 0, w - 1)); g = np.c_[np.full(R + 1, at), yy[:R + 1, j], zz[:R + 1, j] + .03][::3]; n = len(g); top = np.array([[at, 2.85, 7.12]]); mesh("scanbeam", np.r_[g, top], np.stack([np.arange(n - 1), np.arange(1, n), np.full(n - 1, n)], -1), bm)
            mesh("scanline", np.r_[g - [.05, 0, 0], g + [.05, 0, .0]], np.stack([np.arange(n - 1), np.arange(1, n), np.arange(1, n) + n, np.arange(n - 1) + n], -1), lm)
        sc.render.filepath = str(FR / f"{f:04d}.png"); bpy.ops.render.render(write_still=True); print("rendered", f, flush=True)

def film():
    import subprocess
    from PIL import Image
    assert len(list(FR.glob("*.png"))) == NF, f"render all {NF} frames first"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-framerate", str(FPS), "-i", str(FR / "%04d.png"), "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", str(OUT / "pass.mp4")], check=True)
    Image.open(FR / f"{int(NF * .40):04d}.png").convert("RGB").save(OUT / "pass.webp", quality=80, method=6); print({f.name: f.stat().st_size // 1024 for f in OUT.iterdir()}, "KB")

if "--" in sys.argv: frames(*map(int, sys.argv[sys.argv.index("--") + 1:]))
elif __name__ == "__main__" and sys.argv[1:] and sys.argv[1] in ("river", "passes", "block", "film"): globals()[sys.argv[1]]()
