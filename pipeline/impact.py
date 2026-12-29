"""Neighborhood tables: buildings and people reached at every river level and rain amount, plus vulnerability."""
import concurrent.futures as cf, json, re
import numpy as np, requests
from PIL import Image
from pyproj import Transformer
from shapely.geometry import shape, Point
from shapely import STRtree, points
from grid import *
import train as M
from export import likely_stage, SRC, CRS
from rasterio.warp import reproject, Resampling
from rasterio.transform import from_origin
T = Transformer.from_crs(4326, CRS, always_xy=True).transform
U = "https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/USA_Structures_View/FeatureServer/0/query"
RIVER, RAIN = list(range(20, 59)), list(range(1, 21))

def buildings():
    f = RAW / "buildings.npz"
    if f.exists(): return dict(np.load(f))
    box = dict(where="FIPS LIKE '48157%'", geometry=f"{WEST},{SOUTH},{EAST},{NORTH}", geometryType="esriGeometryEnvelope", inSR=4326, spatialRel="esriSpatialRelIntersects", f="json")
    n = requests.get(U, params=box | dict(returnCountOnly="true"), timeout=60).json()["count"]
    def page(o):
        for i in range(5):
            try:
                r = requests.get(U, params=box | dict(outFields="LONGITUDE,LATITUDE,OCC_CLS,POP_MEDIAN,OUTBLDG", returnGeometry="false", orderByFields="OBJECTID", resultOffset=o, resultRecordCount=2000), timeout=60).json()
                return [a["attributes"] for a in r["features"]]
            except Exception:
                if i == 4: raise
    with cf.ThreadPoolExecutor(6) as ex: A = [a for p in ex.map(page, range(0, n, 2000)) for a in p]
    assert len(A) >= .98 * n, (len(A), n)
    o = dict(lon=np.array([a["LONGITUDE"] for a in A], float), lat=np.array([a["LATITUDE"] for a in A], float), pop=np.array([a["POP_MEDIAN"] or 0 for a in A], float),
             res=np.array([a["OCC_CLS"] == "Residential" for a in A]), out=np.array([a["OUTBLDG"] == "Y" for a in A]))
    np.savez(f, **o); return o

def main():
    b = buildings(); k = ~b["out"]; b = {a: v[k] for a, v in b.items()}
    x, y = T(b["lon"], b["lat"]); c, r = ((x - X0) / 30).astype(int), ((Y1 - y) / 30).astype(int); inside = (c >= 0) & (c < M.w) & (r >= 0) & (r < M.h)
    c10, r10 = np.clip(((x - X0) / 10).astype(int), 0, W - 1), np.clip(((Y1 - y) / 10).astype(int), 0, H - 1); r, c = np.clip(r, 0, M.h - 1), np.clip(c, 0, M.w - 1)
    ai = likely_stage(); reach = np.where(M.g["dom"], np.maximum(M.g["reach"], 0), 99); own = M.g["own"]; pond = np.load(RAW / "pond.npy")
    thin = np.load(RAW / "narrow30.npy")[r, c]; CK = np.where(thin, np.minimum(reach, ai)[r, c], 99)  # land reached only along a creek is counted apart
    LK, PO, OW, PD, LV = np.where(thin, 99, ai[r, c]), np.where(thin, 99, np.minimum(reach, ai)[r, c]), own[r, c], pond[r10, c10], M.g["lev"][r, c]
    P = pond.reshape(M.h, 3, M.w, 3).transpose(0, 2, 1, 3).reshape(M.h, M.w, 9); p30 = np.sort(P, 2)[..., 2]
    meta = json.loads((OUT / "meta.json").read_text(encoding="utf-8")); W3, H3 = meta["size"]; mb = meta["merc"]
    o = np.zeros((H3, W3), "u1"); reproject(np.where(p30 > 20, 255, np.clip(np.ceil(p30 * 10), 0, 254)).astype("u1"), o, src_transform=SRC, src_crs=CRS, dst_transform=from_origin(mb[0], mb[3], 34, 34), dst_crs="EPSG:3857", resampling=Resampling.nearest, init_dest_nodata=False)
    fl = np.array(Image.open(OUT / "flood.png")); o[(fl[..., 2] & 8) > 0] = 255; o[(fl[..., 0] == 255) & (fl[..., 2] == 0) & (o == 0)] = 255
    Image.fromarray(o).save(OUT / "pond.png", optimize=True)

    near = (M.g["dom"] | M.g["lev"])[r, c]; rise = np.load(RAW / "rise30.npy")[r, c]
    names = {}
    for e in json.loads((RAW / "names.json").read_text(encoding="utf-8"))["elements"]:
        n, q = re.sub(r"\s*(First-Section| - .*)$", "", e["tags"]["name"]), e.get("center") or e
        if not re.search("Apartment|Villas|Lofts|Henry|Elan ", n): names.setdefault(n, (n, q["lon"], q["lat"]))
    names = list(names.values()); from scipy.spatial import cKDTree
    owner = cKDTree([(n[1] * .87, n[2]) for n in names]).query(np.c_[b["lon"] * .87, b["lat"]])[1]
    sites = meta["places"]; pts = points(b["lon"], b["lat"]); tree = STRtree(pts); used, rows, feats = {}, [], []
    for f in json.loads((RAW / "svi.json").read_text())["features"]:
        g, p = shape(f["geometry"]), f["properties"]; i = tree.query(g, predicate="contains"); i = i[inside[i]]
        if b["pop"][i].sum() < 200 or near[i].mean() < .3: continue  # skip tracts mostly beyond the modeled river corridor
        ctr = np.median(b["lon"][i]), np.median(b["lat"][i])
        # name the area after where most of its people live
        share = np.bincount(owner[i], b["pop"][i], len(names)); top = np.argsort(-share)[:2]
        nm = names[top[0]][0] + (f" and {names[top[1]][0]}" if share[top[1]] > .25 * share.sum() else "")
        used.setdefault(nm, []).append(len(rows))
        pop, tot = b["pop"][i], max(p["E_TOTPOP"], 1); per = lambda q: round(max(p.get(q) or 0, 0) / tot, 3)
        cum = lambda key, levels, w: [int(round(w[key <= s].sum())) for s in levels]
        one = np.ones(len(i))
        rows.append(dict(id=p["FIPS"], name=nm, lon=round(float(ctr[0]), 5), lat=round(float(ctr[1]), 5), pop=int(pop.sum()), bld=len(i), levee=round(float(LV[i].mean()), 2),
            svi=round(p["RPL_THEMES"], 2) if p["RPL_THEMES"] >= 0 else None, old=per("E_AGE65"), nocar=round(max(p["E_NOVEH"], 0) / max(p["E_HU"], 1), 3), poor=per("E_POV150"), dis=per("E_DISABL"),
            likely=cum(LK[i], RIVER, pop), possible=cum(PO[i], RIVER, pop), blikely=cum(LK[i], RIVER, one), bpossible=cum(PO[i], RIVER, one), bcreek=cum(CK[i], RIVER, one), pond=cum(PD[i], RAIN, pop), bpond=cum(PD[i], RAIN, one),
            depth=[round(float(np.median((np.maximum(s - OW[i], 0) * rise[i])[PO[i] <= s])), 1) if (PO[i] <= s).any() else 0 for s in RIVER],
            sites=[s["name"] for s in sites if g.contains(Point(s["lon"], s["lat"]))]))
        gs = g.simplify(.0004); feats.append(dict(type="Feature", id=len(rows) - 1, properties=dict(i=len(rows) - 1, name=nm), geometry=json.loads(json.dumps(gs.__geo_interface__), parse_float=lambda v: round(float(v), 5))))
    for nm, js in used.items():
        if len(js) > 1:
            mid = np.mean([rows[j]["lon"] for j in js]), np.mean([rows[j]["lat"] for j in js]); seen = {}
            for j in js:
                dx, dy = (rows[j]["lon"] - mid[0]) * .87, rows[j]["lat"] - mid[1]; q = ("east" if dx > 0 else "west") if abs(dx) > abs(dy) else ("north" if dy > 0 else "south")
                seen[q] = seen.get(q, 0) + 1; rows[j]["name"] = feats[j]["properties"]["name"] = f"{nm}, {q}" + (f" {seen[q]}" if seen[q] > 1 else "")
    assert len({r["name"] for r in rows}) == len(rows)
    (OUT / "areas.json").write_text(json.dumps(dict(river=RIVER, rain=RAIN, rows=rows, geo=dict(type="FeatureCollection", features=feats)), separators=(",", ":")), encoding="utf-8")
    print(len(rows), "areas", sum(r["pop"] for r in rows), "people", sum(r["bld"] for r in rows), "buildings", (OUT / "areas.json").stat().st_size // 1024, "KB")
    print([r["name"] for r in rows])
    for s in (50, 53, 55): j = RIVER.index(s); print(s, "people likely/possible", sum(r["likely"][j] for r in rows), sum(r["possible"][j] for r in rows), "top", [(r["name"], r["possible"][j], r["svi"]) for r in sorted(rows, key=lambda r: -r["possible"][j])[:5]])
    for s in (3, 5, 8, 12): j = RAIN.index(s); print(s, "in", sum(r["pond"][j] for r in rows), [(r["name"], r["pond"][j]) for r in sorted(rows, key=lambda r: -r["pond"][j])[:4]])
if __name__ == "__main__": main()
