"""Satellite answer key. 1 = flooded, 0 = seen dry, 255 = radar cannot tell.

Thresholds are fixed in advance (not tuned on Harvey): a cell is flooded when it is
as dark as open water and at least 3 dB darker than the same orbit's dry-weather median.
"""
import concurrent.futures as cf
import numpy as np, rasterio, requests
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from scipy import ndimage as nd
from grid import *

PC = "https://planetarycomputer.microsoft.com/api"
RAIN_FT = 5
h, w = H // AGG, W // AGG
def agg(a, f=np.nanmean): return f(a.reshape(h, AGG, w, AGG), axis=(1, 3))

def worldcover():
    f = RAW / "worldcover.npy"
    if not f.exists():
        tok = requests.get(f"{PC}/sas/v1/token/esa-worldcover", timeout=30).json()["token"]
        its = requests.post(f"{PC}/stac/v1/search", timeout=40, json=dict(collections=["esa-worldcover"], bbox=[WEST, SOUTH, EAST, NORTH])).json()["features"]
        yr = max(i["properties"]["start_datetime"] for i in its); o = np.zeros((H, W), "u1")
        for it in its:  # the area can span several map tiles
            if it["properties"]["start_datetime"] != yr: continue
            with rasterio.open(it["assets"]["map"]["href"] + "?" + tok) as s, WarpedVRT(s, crs=CRS, transform=TRANSFORM, width=W, height=H, resampling=Resampling.nearest) as v: o = np.maximum(o, v.read(1))
        np.save(f, o)
    return np.load(f)

def load(d):
    a = np.load(RAW / f"s1_{d}.npz")
    def smooth(x):  # average of the cells the pass actually covered; uncovered cells stay unknown, never "water"
        k = np.isfinite(x); s = nd.uniform_filter(np.where(k, x, 0), 3) / np.maximum(nd.uniform_filter(k.astype("f4"), 3), 1e-6); return np.where(k, s, np.nan)
    return {p: smooth(a[p]) for p in ("vv", "vh")}

def main():
    lc = worldcover()
    frac = {n: agg((lc == c).astype("f4")) for n, c in dict(tree=10, built=50, water=80, wetland=90).items()}
    with cf.ThreadPoolExecutor(4) as ex: S = dict(zip([*FLOODS, *DRY], ex.map(load, [*FLOODS, *DRY])))
    dbl = lambda x: 10 * np.log10(np.maximum(x, 1e-5))
    ref = {o: {p: np.nanmedian([S[d][p] for d in DRY if (d in ASC) == o], 0) for p in ("vv", "vh")} for o in (True, False)}
    out = {}
    for d in FLOODS:
        r = ref[d in ASC]; vv, rv = dbl(S[d]["vv"]), dbl(r["vv"])
        wet = (vv < -14) & (rv - vv > 3)
        wet = nd.binary_opening(wet, np.ones((2, 2)))
        unk = (frac["tree"] > .4) | (frac["built"] > .4) | (frac["water"] > .2) | (rv < -14) | np.isnan(vv) | np.isnan(rv)
        y = wet.astype("u1"); y[unk] = 255; out[d] = y
    np.savez_compressed(RAW / "cover.npz", **frac)

    t = np.load(RAW / "terrain.npz")
    reach, own, dist = agg(t["reach"], np.median), agg(t["own"], np.median), agg(t["dist"])
    lev = agg(t["leveed"].astype("f4")) > .3
    # Scored area: open land the Brazos could plausibly reach, fixed before looking at scores
    dom = (own < 62) & (dist < 9000) & ~lev
    np.savez_compressed(RAW / "grid30.npz", reach=reach, own=own, dist=dist, lev=lev, dom=dom)
    print("domain ha", dom.sum() * .09)
    for d, (_, st) in FLOODS.items():
        # Wet land more than RAIN_FT above what the river could reach is rain on fields, not the Brazos: leave it out of training and scoring.
        rain = (out[d] == 1) & (reach > st + RAIN_FT); out[d][rain] = 255; print(d, "rain-soaked land left out:", int((rain & dom).sum()), "of", int(((out[d] == 1) & dom).sum() + (rain & dom).sum()))
    np.savez_compressed(RAW / "labels.npz", **out)
    for d, (ev, st) in FLOODS.items():
        y = out[d]; k = dom & (y != 255); p = reach <= st
        tp, fp, fn = ((p & (y == 1) & k).sum(), (p & (y == 0) & k).sum(), (~p & (y == 1) & k).sum())
        print(d, ev, st, f"seen={k.sum()} wet={(y[k]==1).sum()} P={tp/max(tp+fp,1):.2f} R={tp/max(tp+fn,1):.2f} IoU={tp/max(tp+fp+fn,1):.2f}  wet behind levee={((y==1)&lev).sum()}")
if __name__ == "__main__": main()
