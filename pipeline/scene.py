"""The live 3D valley around Richmond: real ground height, river levels, land cover, streets and buildings.
1: python pipeline/scene.py            # -> data/raw/scene: the scene and a painted map of the ground
2: blender --background --python pipeline/render.py -- 3072 160   # lights it in Cycles -> top.png
3: python pipeline/scene.py pack       # -> web/valley: ground.webp, valley.bin, homes.bin, valley.json"""
import gzip, json, sys
import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy import ndimage as nd
from grid import *
T = Transformer.from_crs(4326, CRS, always_xy=True).transform; I = Transformer.from_crs(CRS, 4326, always_xy=True).transform
A = (-95.865, 29.505, -95.60, 29.665); D = ROOT / "data" / "raw" / "scene"; ST = 3; TW = 3072  # 30 m grid; width of the ground picture
TOWNS = {"Richmond": (-95.7608, 29.5822), "Rosenberg": (-95.8086, 29.5572), "Sugar Land": (-95.6350, 29.6190), "Pecan Grove": (-95.7316, 29.6261), "Greatwood": (-95.6810, 29.5440)}
ROADS = dict(motorway=44, trunk=36, primary=30, secondary=24, tertiary=19, unclassified=13, residential=11)  # drawn width in metres, a little wide so streets read from above

def main():
    x0, y0 = T(A[0], A[1]); x1, y1 = T(A[2], A[3]); c0, c1 = int((x0 - X0) // RES), int((x1 - X0) // RES); r0, r1 = int((Y1 - y1) // RES), int((Y1 - y0) // RES)
    c0, c1, r0, r1 = (v - v % ST for v in (c0, c1, r0, r1))  # the same 30 m squares as the flood map
    s = np.s_[r0:r1, c0:c1]; t = np.load(RAW / "terrain.npz")
    ag = lambda a, f=np.mean: f(a.reshape(a.shape[0] // ST, ST, a.shape[1] // ST, ST), axis=(1, 3))
    z10 = t["z"][s]; z, reach, ref, hi = ag(z10), ag(t["reach"][s], np.median), ag(t["ref"][s]), ag(t["hi"][s]); lev = ag(t["leveed"][s].astype("f4")) > .5; chan = ag(t["chan"][s].astype("f4")) > .3
    h, w = z.shape; xs, ys = X0 + (c0 + (np.arange(w) + .5) * ST) * RES, Y1 - (r0 + (np.arange(h) + .5) * ST) * RES
    b = np.load(RAW / "buildings.npz"); bx, by = T(b["lon"], b["lat"]); i, j = (bx - xs[0]) / 30, (ys[0] - by) / 30; k = (i > 1) & (j > 1) & (i < w - 2) & (j < h - 2) & ~b["out"]
    lc = np.load(RAW / "worldcover.npy")[s]; paint(lc, xs, ys, h, w).save(D / "paint.png")
    tx, ty = np.array([T(*p) for p in TOWNS.values()]).T
    np.savez(D / "scene.npz", names=np.array(list(TOWNS)), ni=(tx - xs[0]) / 30, nj=(ys[0] - ty) / 30, z=z.astype("f4"), z10=z10.astype("f4"), tree=lc == 10, reach=reach.astype("f4"), ref=ref.astype("f4"), hi=hi.astype("f4"), lev=lev, chan=chan, lohi=t["lohi"], bi=i[k].astype("f4"), bj=j[k].astype("f4"), bp=b["pop"][k].astype("f4")); print(h, w, "buildings", int(k.sum()), "ground", np.percentile(z, [0, 1, 50, 99, 100]).round())

def paint(lc, xs, ys, h, w):
    """Ground color from the satellite photo, sharpened with 10 m land cover and OpenStreetMap streets."""
    TH = round(TW * (h - 1) / (w - 1)); C = Image.open(OUT / "color.jpg"); B = (-96.10, 29.34, -95.50, 29.80); gx, gy = np.meshgrid(np.linspace(xs[0], xs[-1], TW), np.linspace(ys[0], ys[-1], TH)); lo_, la = I(gx, gy); a = np.array(C).astype("f4")
    px, py = (lo_ - B[0]) / (B[2] - B[0]) * C.width - .5, (B[3] - la) / (B[3] - B[1]) * C.height - .5; tex = np.stack([nd.map_coordinates(nd.gaussian_filter(a[..., q], .7), [py, px], order=1) for q in range(3)], -1) / 255
    lum = tex.mean(-1, keepdims=True); tex = (lum + (tex - lum) * .55) * 1.25 + .1  # calmer than the raw photo
    Hs, Ws = lc.shape; q = [np.linspace(1, Hs - 2, TH), np.linspace(1, Ws - 2, TW)]; m = np.meshgrid(*q, indexing="ij"); K = {10: ((.27, .36, .25), .72), 30: ((.60, .65, .46), .5), 40: ((.66, .62, .46), .35), 50: ((.80, .78, .72), .7), 60: ((.78, .71, .58), .45), 80: ((.13, .30, .40), .95), 90: ((.45, .55, .42), .6)}
    W_ = np.stack([nd.map_coordinates(nd.gaussian_filter((lc == c).astype("f4"), .6), m, order=1) for c in K], -1); W_ /= W_.sum(-1, keepdims=True).clip(.01)
    col, mix = np.array([v[0] for v in K.values()]), np.array([v[1] for v in K.values()]); f = (W_ @ mix)[..., None]; g = tex * (1 - f) + (W_ * mix) @ col
    S = 2; mask = Image.new("L", (TW * S, TH * S)); d = ImageDraw.Draw(mask); casing = Image.new("L", mask.size); e = ImageDraw.Draw(casing); pm = TW * S / (xs[-1] - xs[0]); seen = set()
    ways = [x for f in sorted((ROOT / "data" / "raw" / "roads").glob("r*.json")) for x in json.loads(f.read_text(encoding="utf-8"))["elements"] if x["type"] == "way" and "geometry" in x]
    for x in sorted(ways, key=lambda x: ROADS.get(x["tags"].get("highway", "").replace("_link", ""), 0)):
        v = ROADS.get(x["tags"].get("highway", "").replace("_link", ""));
        if not v or x["id"] in seen: continue
        seen.add(x["id"]); v *= .7 if "_link" in x["tags"]["highway"] else 1; X, Y = T([p["lon"] for p in x["geometry"]], [p["lat"] for p in x["geometry"]]); P = [((u - xs[0]) * pm, (ys[0] - n) * pm) for u, n in zip(X, Y)]
        if max(p[0] for p in P) < 0 or max(p[1] for p in P) < 0 or min(p[0] for p in P) > TW * S or min(p[1] for p in P) > TH * S: continue
        e.line(P, 255, max(2, round((v + 10) * pm)), "curve"); d.line(P, 255 if v > 15 else 205, max(2, round(v * pm)), "curve")
    r = lambda im: np.asarray(im.resize((TW, TH), Image.BOX)).astype("f4")[..., None] / 255
    g = g * (1 - .22 * r(casing)); g = g * (1 - r(mask)) + np.array([.93, .91, .86]) * r(mask); print("streets", len(seen)); return Image.fromarray((g.clip(0, 1) * 255).astype("u1"))

def pack():
    """Numbers for the browser. Each plane is stored as differences between neighbors, then gzipped: small, and exact to 0.1 ft of ground and 0.25 ft of river."""
    V = ROOT / "web" / "valley"; V.mkdir(exist_ok=True); S = np.load(D / "scene.npz"); z, reach, ref, hi = S["z"], S["reach"], S["ref"], S["hi"]; h, w = z.shape; lo, s1 = map(float, S["lohi"])
    zq = np.round((z - 20) * 10).astype("i4"); rq = np.where(S["chan"], 0, np.where(reach > 58, 255, np.ceil(np.maximum(reach, 0) * 4).clip(0, 254))).astype("u1")  # quarter feet and rounding up, as the flood map does
    dz = np.diff(zq, axis=1, prepend=0).astype("<i2").view("u1").reshape(-1, 2); ST2 = 10; g = lambda a: np.round(a[::ST2, ::ST2] * 100).astype("<u2").tobytes()  # the river's slope is smooth, so every 10th cell is enough
    pad = lambda a: np.pad(a, ((0, ST2), (0, ST2)), mode="edge"); R, H = pad(ref), pad(np.maximum(hi - ref, 5)); assert min(R.min(), H.min()) > 0 and R[::ST2, ::ST2].shape == H[::ST2, ::ST2].shape
    raw = dz[:, 0].tobytes() + dz[:, 1].tobytes() + rq.tobytes() + g(R) + g(H); (V / "valley.bin").write_bytes(gzip.compress(raw, 9, mtime=0))
    bi, bj, bp = S["bi"], S["bj"], S["bp"]; key = np.lexsort((bi, (bj / 4).astype(int))); u, v = np.round(bi[key] * 64).astype("<u2"), np.round(bj[key] * 64).astype("<u2"); sz = np.clip(np.sqrt(bp[key]) * 10, 0, 255).astype("u1"); n = len(u)
    d2 = lambda a: np.diff(a, prepend=a[:1] * 0).astype("<u2").view("u1").reshape(-1, 2); parts = [d2(u), d2(v)]; (V / "homes.bin").write_bytes(gzip.compress(b"".join(p[:, q].tobytes() for p in parts for q in (0, 1)) + sz.tobytes(), 9, mtime=0))
    (V / "valley.json").write_text(json.dumps(dict(w=w, h=h, step=ST2, gw=R[::ST2, ::ST2].shape[1], gh=R[::ST2, ::ST2].shape[0], lo=round(lo, 4), top=round(s1, 4), homes=n, stretch=20, towns=[[str(a), round(float(b), 1), round(float(c), 1)] for a, b, c in zip(S["names"], S["ni"], S["nj"])]), separators=(",", ":")))
    Image.open(D / "top.png").convert("RGB").save(V / "ground.webp", quality=80, method=6); print({f.name: f.stat().st_size // 1024 for f in V.iterdir()}, "KB")
if __name__ == "__main__": pack() if sys.argv[1:] == ["pack"] else main()
