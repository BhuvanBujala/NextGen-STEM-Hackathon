"""Satellite water spotter: finds open water in radar, so each new Sentinel-1 pass can be checked for flooding.

python satellite.py train  # once: learn from ESA WorldCover's mapped water, test on land it never saw
python satellite.py        # every run: newest radar and color image -> web/data (needs only numpy, requests, xgboost, pillow)
"""
import datetime as dt, io, json, sys, time
from pathlib import Path
import numpy as np, requests, xgboost as xgb
from PIL import Image
ROOT = Path(__file__).resolve().parent.parent; OUT = ROOT / "web" / "data"; MODEL = ROOT / "pipeline" / "water_model.json"; REF = ROOT / "pipeline" / "water_ref.npz"
BOX = (-96.10, 29.34, -95.50, 29.80); W, H = 1200, 1056; PC = "https://planetarycomputer.microsoft.com/api"
S = requests.Session(); S.headers["User-Agent"] = "flood-map-research/1.0"
DRY = ["2017-08-12", "2017-08-18", "2018-03-28", "2018-04-09", "2024-04-25"]  # evening passes, like most new ones
DRY_AM = ["2016-04-12", "2018-04-14", "2021-05-16", "2024-04-30"]

def retry(f, n=4):
    for i in range(n):
        try: return f()
        except Exception:
            if i == n - 1: raise
            time.sleep(3 * (i + 1))
def search(col, when, n=20, **q):
    def go():
        r = S.post(f"{PC}/stac/v1/search", timeout=40, json=dict(collections=[col], bbox=BOX, datetime=when, limit=n, sortby=[dict(field="datetime", direction="desc")], **q)); r.raise_for_status(); return r.json()["features"]
    return retry(go)
def crop(col, item, params, ext):
    def go():
        r = S.get(f"{PC}/data/v1/item/bbox/{','.join(map(str, BOX))}/{W}x{H}.{ext}", timeout=90, params=[("collection", col), ("item", item), *params]); r.raise_for_status(); return r.content
    return retry(go)
def radar(items):
    """Mosaic the frames of one pass. Returns vv, vh in dB, NaN where the pass has no data."""
    o = np.full((2, H, W), np.nan, "f4")
    for it in items:
        a = np.load(io.BytesIO(crop("sentinel-1-rtc", it["id"], [("assets", "vv"), ("assets", "vh")], "npy"))).astype("f4")[:2]; a[~((a > 0) & (a < 1e3))] = np.nan
        o = np.where(np.isfinite(o), o, a)
    return 10 * np.log10(np.maximum(o, 1e-5))
def box(a, n):
    """Mean over n x n cells, ignoring gaps."""
    k = np.isfinite(a); r = n // 2
    def s(x):
        c = np.pad(np.cumsum(np.cumsum(np.pad(x.astype("f8"), r, mode="edge"), 0), 1), ((1, 0), (1, 0))); return c[n:, n:] - c[:-n, n:] - c[n:, :-n] + c[:-n, :-n]
    t = s(k); return np.where((t > 0) & k, s(np.where(k, a, 0)) / np.maximum(t, 1), np.nan)
def feats(d):
    vv, vh = d; a, b = box(vv, 3), box(vh, 3); return np.stack([vv, vh, a, b, a - b, box(vv, 7), box(vh, 7), np.sqrt(np.maximum(box(vv ** 2, 5) - box(vv, 5) ** 2, 0))], -1).astype("f4")
def by_pass(items):
    g = {}
    for i in items: g.setdefault((i["properties"]["datetime"][:10], i["properties"]["sat:orbit_state"]), []).append(i)
    return g
def predict(m, d):
    X = feats(d); k = np.isfinite(X).all(-1); p = np.full((H, W), np.nan, "f4"); p[k] = m.predict(xgb.DMatrix(X[k])); return p

def train():
    import concurrent.futures as cf
    wc = search("esa-worldcover", "2021-01-01T00:00:00Z/2021-12-31T23:59:59Z"); lc = np.zeros((H, W), "u1")
    for i in wc: a = np.load(io.BytesIO(crop("esa-worldcover", i["id"], [("assets", "map")], "npy")))[0]; lc = np.maximum(lc, np.where(a <= 100, a, 0).astype("u1"))
    def day(d): return radar(search("sentinel-1-rtc", f"{d}T00:00:00Z/{d}T23:59:59Z"))
    with cf.ThreadPoolExecutor(4) as ex: D = dict(zip([*DRY, *DRY_AM], ex.map(day, [*DRY, *DRY_AM])))
    ref = {n: np.nanmedian(np.stack([D[d][0] for d in L]), 0) for n, L in (("descending", DRY_AM), ("ascending", DRY))}
    for d in D: print(d, "covered %.2f" % np.isfinite(D[d][0]).mean())
    water = lc == 80; edge = box(water.astype("f4"), 3); pure = (edge > .99) | (edge < .01); rng = np.random.default_rng(0)
    yy, xx = np.mgrid[0:H, 0:W]; fold = ((yy // 132) + (xx // 150)) % 5; X, y, f = [], [], []
    for d in D.values():
        a = feats(d); k = np.isfinite(a).all(-1) & pure & (lc > 0); i = np.flatnonzero(k & water); j = rng.choice(np.flatnonzero(k & ~water), 60000, replace=False); i = np.r_[i, j]
        X.append(a.reshape(-1, a.shape[-1])[i]); y.append(water.ravel()[i]); f.append(fold.ravel()[i])
    X, y, f = map(np.concatenate, (X, y, f)); P = dict(objective="binary:logistic", max_depth=5, eta=.1, subsample=.7, min_child_weight=20, tree_method="hist", nthread=6, seed=0); p = np.zeros(len(y))
    for q in range(5): p[f == q] = xgb.train(P, xgb.DMatrix(X[f != q], y[f != q]), 120).predict(xgb.DMatrix(X[f == q]))
    r = p >= .5; rep = dict(examples=int(len(y)), water=int(y.sum()), images=len(D), found=round(float(r[y].mean()), 3), false_alarm=round(float(r[~y].mean()), 4), right=round(float((r & y).sum() / r.sum()), 3)); print(rep)
    m = xgb.train(P, xgb.DMatrix(X, y), 120); m.save_model(MODEL)
    np.savez_compressed(REF, water=np.packbits(water), **{n: np.clip(np.nan_to_num(v, nan=-40) * -5, 0, 255).astype("u1") for n, v in ref.items()}, box=np.array(BOX))
    (ROOT / "pipeline" / "water_metrics.json").write_text(json.dumps(rep, indent=1))

def newwater(m, d, orbit):
    """Water now that is not water in dry weather: spotted by the model and clearly darker than this orbit's dry median."""
    z = np.load(REF); base = z[orbit] / -5.0; was = np.unpackbits(z["water"])[:H * W].reshape(H, W).astype(bool); p = predict(m, d)
    seen = np.isfinite(p) & (base > -39); new = (p >= .5) & ~was & (base - box(d[0], 3) > 3) & (base > -14); new &= box(new.astype("f4"), 3) > .4
    return p, new & seen, seen, was

def main():
    m = xgb.Booster(); m.load_model(MODEL); now = dt.datetime.now(dt.timezone.utc); span = f"{(now - dt.timedelta(45)).isoformat(timespec='seconds').replace('+00:00', 'Z')}/{now.isoformat(timespec='seconds').replace('+00:00', 'Z')}"; o = {}
    old = json.loads((OUT / "satellite.json").read_text()) if (OUT / "satellite.json").exists() else {}
    for (_, orbit), items in sorted(by_pass(search("sentinel-1-rtc", span, 40)).items(), reverse=True):
        t = min(i["properties"]["datetime"] for i in items)
        if old.get("radar", {}).get("time") == t: o["radar"] = old["radar"]; break
        d = radar(items)
        if np.isfinite(d[0]).mean() < .9: continue  # partial pass
        p, new, seen, was = newwater(m, d, orbit); acre = (BOX[2] - BOX[0]) * 111320 * np.cos(np.radians(29.57)) / W * (BOX[3] - BOX[1]) * 110850 / H / 4046.86
        im = np.zeros((H, W, 4), "u1"); im[(p >= .5) & was] = (10, 90, 148, 230); im[new] = (214, 40, 90, 255); Image.fromarray(im).save(OUT / "water.png", optimize=True)
        g = np.clip((np.nan_to_num(d[0], nan=-25) + 22) / 20 * 255, 0, 255).astype("u1"); Image.fromarray(g).save(OUT / "radar.jpg", quality=80)
        o["radar"] = dict(time=t, orbit=orbit, new_acres=round(float(new.sum() * acre)), water_acres=round(float(((p >= .5) & was).sum() * acre)), seen=round(float(seen.mean()), 3)); break
    for (_, _), items in sorted({(i["properties"]["datetime"][:10], ""): [j for j in L if j["properties"]["datetime"][:10] == i["properties"]["datetime"][:10]] for L in [search("sentinel-2-l2a", span, 60)] for i in L}.items(), reverse=True):
        if np.mean([i["properties"]["eo:cloud_cover"] for i in items]) > 25: continue
        t = min(i["properties"]["datetime"] for i in items)
        if old.get("color", {}).get("time") == t: o["color"] = old["color"]; break
        a = np.zeros((H, W, 3), "u1")
        for i in items:
            b = np.array(Image.open(io.BytesIO(crop("sentinel-2-l2a", i["id"], [("assets", "visual"), ("asset_bidx", "visual|1,2,3"), ("nodata", "0")], "png"))).convert("RGB")); a = np.where(a.max(-1, keepdims=True) > 0, a, b)
        cover = float((a.max(-1) > 0).mean())
        if cover < .98: continue
        Image.fromarray(np.clip(a * 1.25, 0, 255).astype("u1")).save(OUT / "color.jpg", quality=82); o["color"] = dict(time=t, cloud=round(float(np.mean([i["properties"]["eo:cloud_cover"] for i in items])))); break
    o = {**{k: old[k] for k in ("radar", "color") if k in old}, **o, "box": BOX, "checked": now.isoformat(timespec="minutes")}
    tmp = OUT / "satellite.tmp"; tmp.write_text(json.dumps(o, indent=1)); tmp.replace(OUT / "satellite.json"); print(o)

if __name__ == "__main__": train() if sys.argv[1:] == ["train"] else main()
