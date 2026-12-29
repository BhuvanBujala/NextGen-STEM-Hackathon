"""Turn the model into small static files the web app reads."""
import json
import numpy as np, requests, xgboost as xgb
from PIL import Image
from rasterio.transform import from_origin, array_bounds
from rasterio.warp import calculate_default_transform, reproject, Resampling
from pyproj import Transformer
from grid import *
import train as M

T3 = Transformer.from_crs(4326, 3857, always_xy=True).transform
LL = Transformer.from_crs(3857, 4326, always_xy=True).transform
Q = 4  # stages stored in quarter feet
STAGES = np.arange(20, 58.01, 0.5)
SRC = from_origin(X0, Y1, 30, 30)

def likely_stage():
    """Lowest stage at which the Harvey-blind model calls each cell flooded."""
    m = xgb.Booster(); m.load_model(ROOT / "pipeline" / "model.json")
    t = json.loads((ROOT / "pipeline" / "metrics.json").read_text())["threshold"]
    k = M.g["dom"]; out = np.full(k.sum(), 99.0)
    for s in STAGES[::-1]: out[m.predict(xgb.DMatrix(M.X(s, k), feature_names=M.FEATURES)) >= t] = s
    a = np.full(k.shape, 99.0); a[k] = out; return a

def narrow():
    """Land the river could reach only by squeezing along a creek: no path at least 150 m wide from the river at the level the map shows it wet.
    In Harvey about 56% of it flooded, against 93% of the rest (USGS), so the site calls it less certain and leaves it out of the neighborhood ranking."""
    from scipy import ndimage as nd
    g = M.g; S = np.hypot(*np.mgrid[-2:3, -2:3]) <= 2.3; river = g["dist"] < 150; out = np.zeros(river.shape, bool)
    for lo, s in ((-1e9, 50), (50, 55), (55, 58)):
        w = (g["reach"] <= s) & g["dom"]; l, _ = nd.label(nd.binary_opening(w | river, S) | river, np.ones((3, 3))); q = np.unique(l[river]); near = nd.binary_dilation(np.isin(l, q[q > 0]), iterations=10, mask=w | river)
        out |= w & (g["reach"] > lo) & ~near
    return out & (g["dist"] >= 150)

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    g, L, c = M.g, M.L, M.c
    ai = likely_stage(); reach = np.where(g["dom"], np.maximum(g["reach"], 0), 99)
    enc = lambda s: np.where(s > 58, 255, np.clip(np.ceil(s * Q), 0, 254)).astype("u1")
    water = (c["water"] > .5) | (reach <= 0)
    thin = narrow(); np.save(RAW / "narrow30.npy", thin)
    # flags: 1 levee-protected, 2 modelled, 4 satellite can verify here, 8 permanent water, 16 inside the river corridor we study, 32 reached only along a creek
    flags = (g["lev"] * 1 + g["dom"] * 2 + (g["dom"] & (L["20170830"] != 255)) * 4 + water * 8 + (g["dist"] < 9000) * 16 + thin * 32).astype("u1")
    tf, W3, H3 = calculate_default_transform(CRS, "EPSG:3857", M.w, M.h, X0, Y0, X1, Y1, resolution=34)
    def warp(a):
        o = np.zeros((H3, W3), "u1"); reproject(a, o, src_transform=SRC, src_crs=CRS, dst_transform=tf, dst_crs="EPSG:3857", resampling=Resampling.nearest); return o
    A, R, F = warp(enc(ai)), warp(enc(reach)), warp(flags); A[F == 0] = 255; R[F == 0] = 255
    Image.fromarray(np.dstack([A, R, F])).save(OUT / "flood.png", optimize=True)
    t = np.load(RAW / "terrain.npz"); lo, s1 = t["lohi"]; med = lambda a: np.median(a.reshape(M.h, 3, M.w, 3), axis=(1, 3))
    # depth at level s = (s - level that reaches the ground) x local rise per foot at the gauge
    rise = med(np.maximum(t["hi"] - t["ref"], 5) / (s1 - lo)); np.save(RAW / "rise30.npy", rise.astype("f4"))
    Image.fromarray(np.dstack([warp(np.clip(np.round(g["own"] * Q), 0, 254).astype("u1")), warp(np.clip(np.round(rise * 100), 1, 255).astype("u1")), np.zeros_like(F)])).save(OUT / "depth.png", optimize=True)
    sat = [warp(np.where(~g["dom"], 2, np.where(L[d] == 255, 2, L[d])).astype("u1") + 1) for d in ("20170829", "20170830", "20170905")]
    Image.fromarray(np.dstack([np.where(s == 0, 3, s) for s in sat]).astype("u1") * 60).save(ROOT / "pipeline" / "harvey.png", optimize=True)

    b = array_bounds(H3, W3, tf); w0, s0 = LL(b[0], b[1]); e0, n0 = LL(b[2], b[3])
    met = json.loads((ROOT / "pipeline" / "metrics.json").read_text())
    for d, r in met["passes"].items():  # what the map shows: likely OR possible
        k = M.seen[d]; r["combined"] = M.score((g["reach"][k] <= r["stage"]) | (ai[k] <= r["stage"]), L[d][k] == 1)
        print(d, "union recall %.2f precision %.2f" % (r["combined"]["recall"], r["combined"]["precision"]))
    iv = requests.get("https://waterservices.usgs.gov/nwis/iv/?format=json&sites=08114000&parameterCd=00065&startDT=2017-08-25&endDT=2017-09-08", timeout=40).json()
    v = [(x["dateTime"], float(x["value"])) for x in iv["value"]["timeSeries"][0]["values"][0]["value"] if float(x["value"]) > 0]
    nws = requests.get("https://api.water.noaa.gov/nwps/v1/gauges/RMOT2", timeout=40).json()["flood"]

    def at(lon, lat):
        x, y = T3(lon, lat); i, j = int((x - tf.c) / 34), int((tf.f - y) / 34)
        return (A[j, i], R[j, i], F[j, i]) if 0 <= i < W3 and 0 <= j < H3 else (255, 255, 0)
    osm = RAW / "osm.json"
    if not osm.exists():
        bb = f"({SOUTH},{WEST},{NORTH},{EAST})"
        q = (f'[out:json][timeout:45];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"]["name"]{bb};'
             f'nwr["amenity"~"^(hospital|school|fire_station|police)$"]["name"]{bb};);out geom;')
        r = requests.post("https://overpass-api.de/api/interpreter", data={"data": q}, headers={"User-Agent": "flood-map-research/1.0"}, timeout=60); r.raise_for_status(); osm.write_text(r.text, encoding="utf-8")
    roads, places = {}, []
    for e in json.loads(osm.read_text(encoding="utf-8"))["elements"]:
        t = e["tags"]
        if "highway" in t:
            if t.get("bridge", "no") != "no": continue
            P = [(p["lon"], p["lat"]) for p in e["geometry"]]
            for (x1, y1), (x2, y2) in zip(P, P[1:]):
                n = max(1, int(np.hypot((x2 - x1) * 96800, (y2 - y1) * 111000) // 30))
                for q in range(n):
                    p = (x1 + (x2 - x1) * q / n, y1 + (y2 - y1) * q / n); a, r, f = at(*p)
                    if f & 2 and not f & 8: roads.setdefault(t["name"], []).append((int(a), int(r), *p))
        else:
            bb2 = e.get("bounds"); ce = dict(lon=(bb2["minlon"] + bb2["maxlon"]) / 2, lat=(bb2["minlat"] + bb2["maxlat"]) / 2) if bb2 else e; g0 = e.get("geometry"); lon, lat = ce.get("lon"), ce.get("lat")
            if lon is None and g0: lon, lat = np.mean([p["lon"] for p in g0]), np.mean([p["lat"] for p in g0])
            if lon is None: continue
            a, r, f = at(lon, lat)
            if f: places.append(dict(name=t["name"], kind=t["amenity"], lon=round(float(lon), 5), lat=round(float(lat), 5), likely=int(a), possible=int(r), levee=bool(f & 1)))
    rl = []
    for n, p in roads.items():
        # a road counts once about 300 m of it is in the zone, so one stray cell cannot trigger it
        a = sorted(p, key=lambda q: q[0]); r = sorted(p, key=lambda q: q[1])
        if len(p) >= 10 and min(a[9][0], r[9][1]) < 255: rl.append(dict(name=n, likely=a[9][0], possible=r[9][1], lon=round(r[4][2], 5), lat=round(r[4][3], 5)))
    us = json.loads((ROOT / "pipeline" / "usgs_metrics.json").read_text())
    meta = dict(depth_range=[us["depth"]["low"], us["depth"]["high"]], usgs=us, bounds=[w0, s0, e0, n0], merc=list(b), size=[W3, H3], q=Q, categories={k: x["stage"] for k, x in nws["categories"].items()}, impacts=nws["impacts"],
                harvey=[[x, y] for x, y in v[::8]], passes=met["passes"], importance=met["importance"], river_test={k: [round(v["real_high_mae"], 1), round(v["real_high_persist"], 1)] for k, v in json.loads((ROOT / "pipeline" / "river_metrics.json").read_text()).items()}, roads=sorted(rl, key=lambda r: min(r["possible"], r["likely"])), places=places)
    (OUT / "meta.json").write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8")
    print("size", W3, H3, "roads", len(rl), "places", len(places), {f.name: f.stat().st_size // 1024 for f in OUT.iterdir()})
    for r in meta["roads"][:14]: print(r["name"], r["likely"] / 4, r["possible"] / 4)
    for s in (45, 50, 53, 55): print(s, "likely ha", ((ai <= s) & g["dom"]).sum() * .09, "possible ha", ((reach <= s)).sum() * .09)
if __name__ == "__main__": main()
