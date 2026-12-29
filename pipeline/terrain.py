"""Baseline: the lowest gauge stage (ft) at which the river can reach each cell.

1. Low-water river profile from LiDAR, sampled along the channel.
2. Height above the nearest river surface (HAND-style) for every cell.
3. Minimax path from the channel: water must climb over whatever is in the way,
   so low land behind a levee or ridge needs a higher river than its own height.
"""
import json
import numpy as np
from pyproj import Transformer
from scipy import ndimage as nd
from scipy.interpolate import LinearNDInterpolator, NearestNDInterpolator
from scipy.spatial import cKDTree
from rasterio.features import rasterize
from shapely.geometry import LineString, shape
from shapely import transform as _shp
from shapely.ops import linemerge
from skimage.morphology import reconstruction
from grid import *

T = Transformer.from_crs(4326, CRS, always_xy=True).transform

def load_dem():
    z = np.zeros((H, W), "f4")
    for f in RAW.glob("dem_*.npy"):
        r, c = map(int, f.stem.split("_")[1:]); a = np.load(f); z[r:r+a.shape[0], c:c+a.shape[1]] = a
    z[(z < -50) | (z > 500)] = np.nan
    return z

def burn(geoms, touched=True):
    return rasterize([(g, 1) for g in geoms if not g.is_empty], (H, W), transform=TRANSFORM, all_touched=touched, dtype="u1").astype(bool)

def river_line():
    f = RAW / "river.json"; m = linemerge([LineString([T(*p) for p in w]) for w in json.loads(f.read_text())])
    return max(m.geoms, key=lambda g: g.length) if m.geom_type == "MultiLineString" else m

def main():
    z = load_dem() / FT  # ft NAVD88
    print("dem missing", np.isnan(z).mean(), "range", np.nanpercentile(z, [0, 1, 50, 99, 100]).round(1))
    line = river_line()
    s = np.arange(0, line.length, 50.0)
    xy = np.array([line.interpolate(d).coords[0] for d in s])
    c, r = ((xy[:, 0] - X0) / RES).astype(int), ((Y1 - xy[:, 1]) / RES).astype(int)
    k = (r >= 0) & (r < H) & (c >= 0) & (c < W); s, xy, r, c = s[k], xy[k], r[k], c[k]
    zmin = nd.minimum_filter(np.where(np.isnan(z), 1e6, z), 7)[r, c]
    prof = nd.median_filter(zmin, 41, mode="nearest")
    if prof[0] < prof[-1]: s, xy, prof, zmin = s[::-1], xy[::-1], prof[::-1], zmin[::-1]
    prof = nd.gaussian_filter1d(np.minimum.accumulate(prof), 20, mode="nearest")
    i = np.argmin(np.hypot(*(xy - np.array(T(*GAUGE_LONLAT))).T))
    print(f"river {len(s)*50/1000:.1f} km, low water {prof[0]:.1f} -> {prof[-1]:.1f} ft; at gauge {prof[i]:.1f} ft = stage {prof[i]-GAUGE_ZERO_FT:.1f} ft")
    # stage at which the *local* low-water surface sits: offset converts height-above-river to gauge stage
    stage0 = prof[i] - GAUGE_ZERO_FT
    yy, xx = np.mgrid[0:H // AGG, 0:W // AGG]  # smooth fields, so work at 30 m and stretch to 10 m
    P = np.c_[X0 + (xx.ravel() + .5) * RES * AGG, Y1 - (yy.ravel() + .5) * RES * AGG]
    d, j = cKDTree(xy).query(P, k=8, workers=-1)
    wt = 1 / (d + 100) ** 2; big = lambda a: np.kron(a.reshape(yy.shape).astype("f4"), np.ones((AGG, AGG), "f4"))
    ref = big((prof[j] * wt).sum(1) / wt.sum(1)); dist = big(d[:, 0])
    # A flood surface is steeper than the low-water surface, so the river does not rise equally everywhere.
    # FEMA's 1% flood elevations give the high-water shape; stages in between are interpolated.
    pts, el = [], []
    for f in json.loads((RAW / "fema_xs.json").read_text())["features"]:
        p = f["properties"]
        if "brazos r" not in (p["WTR_NM"] or "").lower() or not p["WSEL_REG"] or p["WSEL_REG"] < 0: continue
        g = _shp(shape(f["geometry"]), T, interleaved=False)
        q = [g.interpolate(d).coords[0] for d in np.arange(0, g.length, 150.0)]; pts += q; el += [p["WSEL_REG"]] * len(q)
    pts, el = np.array(pts), np.array(el)
    st = 6; cy, cx = np.mgrid[0:H + st, 0:W + st][:, ::st, ::st]
    Q = np.c_[X0 + cx.ravel() * RES, Y1 - cy.ravel() * RES]
    hi = LinearNDInterpolator(pts, el)(Q); bad = np.isnan(hi); hi[bad] = NearestNDInterpolator(pts, el)(Q[bad])
    hi = nd.zoom(nd.gaussian_filter(hi.reshape(cy.shape), 5).astype("f4"), st, order=1)[:H, :W]
    hg = hi[r[i], c[i]]; stage1 = hg - GAUGE_ZERO_FT
    print(f"FEMA 1% flood at gauge {hg:.1f} ft = stage {stage1:.1f}; rise above low water upstream {hi[r[0],c[0]]-prof[0]:.1f}, gauge {hg-prof[i]:.1f}, downstream {hi[r[-1],c[-1]]-prof[-1]:.1f} ft")
    own = (stage0 + (z - ref) / np.maximum(hi - ref, 5) * (stage1 - stage0)).astype("f4")  # gauge stage that reaches the cell's own ground

    L = json.loads((RAW / "levees.json").read_text())
    G = lambda n: [_shp(shape(f["geometry"]), T, interleaved=False) for f in L[n]["features"] if f.get("geometry")]
    leveed = burn(G("Leveed Areas"), False)
    wall = burn(G("System_Routes") + G("Embankments") + G("Floodwalls"))
    for n in ("Leveed Areas",):
        for f in L[n]["features"]: print("  leveed:", {a: b for a, b in f["properties"].items() if "name" in a.lower()})
    chan = burn([line.buffer(40)])
    barrier = own.copy(); barrier[np.isnan(barrier)] = 999
    # LiDAR sampled at 10 m can slip between levee crest points, so use the local crest height along mapped levees
    crest = nd.maximum_filter(barrier, 5); barrier = np.where(wall & ~chan, np.maximum(barrier, crest), barrier)
    # Land behind an accredited levee is not modelled: assume the levee holds, and let the app say so.
    barrier[leveed & ~chan] = 999
    seed = np.full_like(barrier, barrier.max()); seed[chan] = barrier[chan]
    seed = np.maximum(seed, barrier)
    reach = reconstruction(seed, barrier, method="erosion").astype("f4")
    reach[chan] = np.minimum(reach[chan], 0)
    np.savez(RAW / "terrain.npz", z=z.astype("f4"), own=own.astype("f4"), reach=reach, dist=dist.astype("f4"),
             leveed=leveed, chan=chan, ref=ref.astype("f4"), hi=hi.astype("f4"), wall=wall,
             lohi=np.array([stage0, stage1]))
    ha = RES * RES / 1e4
    for q in (10, 20, 30, 40, 45, 48, 50, 53, 55, 58): print(f"stage {q}: {(reach <= q).sum()*ha:8.0f} ha flooded, inside levees {((reach <= q) & leveed).sum()*ha:6.0f} of {leveed.sum()*ha:.0f}")

if __name__ == "__main__": main()
