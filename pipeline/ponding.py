"""Experimental street-flooding layer: inches of rain in a day before water collects 6 inches deep in each low spot.

Fill-and-spill on LiDAR: each closed low spot gathers runoff from its own small catchment.
Storm drains and soil are a flat allowance, because drain capacity is not public. Not calibrated.
"""
import numpy as np
from scipy import ndimage as nd
from skimage.morphology import reconstruction
from skimage.segmentation import watershed
from grid import *
DRAIN_IN, DEEP = 2.0, 0.15  # inches lost to drains and soil; metres of water that counts

def main():
    z = np.load(RAW / "terrain.npz")["z"].astype("f8") * FT; lc = np.load(RAW / "worldcover.npy")
    z = nd.gaussian_filter(np.where(np.isnan(z), np.nanmax(z), z), .7)
    seed = np.full_like(z, z.max()); seed[0], seed[-1], seed[:, 0], seed[:, -1] = z[0], z[-1], z[:, 0], z[:, -1]
    full = reconstruction(seed, z, method="erosion"); dep = full - z
    lab, n = nd.label(dep > .05, np.ones((3, 3))); size = nd.sum_labels(dep > .05, lab, np.arange(n + 1)); mx = nd.maximum(dep, lab, np.arange(n + 1))
    keep = (size >= 6) & (mx >= DEEP); keep[0] = False; lab = np.where(keep[lab], lab, 0)
    basin = watershed(full, lab)  # land draining to each low spot
    coef = np.where(lc == 50, .85, np.where(lc == 80, 1, .4)); A = RES * RES
    runoff = np.bincount(basin.ravel(), (coef * A).ravel(), n + 1)
    i = np.flatnonzero(lab); l, zz = lab.ravel()[i], z.ravel()[i]; o = np.lexsort((zz, l)); i, l, zz = i[o], l[o], zz[o]
    first = np.r_[True, l[1:] != l[:-1]]; start = np.maximum.accumulate(np.where(first, np.arange(len(l)), 0)); k = np.arange(len(l)) - start
    cz = np.cumsum(zz); before = cz - zz; base = before[start]
    # volume when the pond surface stands DEEP above this cell, counting cells lower than it
    vol = ((zz + DEEP) * (k + 1) - (cz - base)) * A
    ok = full.ravel()[i] - zz >= DEEP; inch = DRAIN_IN + vol / np.maximum(runoff[l], A) / .0254
    out = np.full(z.size, 99.0); out[i[ok]] = inch[ok]; out = out.reshape(z.shape); out[lc == 80] = 99
    np.save(RAW / "pond.npy", out.astype("f4"))
    for r in (3, 5, 8, 12, 20): print(f"{r} in: {(out <= r).sum()*A/1e4:.0f} ha")
    # weak check: wet open land the radar saw on Aug 28, 2017 (after extreme rain, before the river spilled widely)
    from labels import agg
    p = agg((out <= 20).astype("f4")) >= .33; L = np.load(RAW / "labels.npz"); g = np.load(RAW / "grid30.npz")
    k = (L["20170829"] != 255) & (g["reach"] > 50) & ~g["lev"]; y = L["20170829"] == 1
    print(f"radar check: {y[k & p].mean():.1%} of marked low spots were wet vs {y[k & ~p].mean():.1%} elsewhere; finds {(p & y & k).sum() / (y & k).sum():.0%} of wet land")
if __name__ == "__main__": main()
