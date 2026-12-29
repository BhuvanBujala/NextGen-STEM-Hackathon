"""Independent check: our Harvey map and depths against the USGS survey made after the flood.

USGS measured high-water marks on the ground and mapped the depth between them (doi.org/10.5066/F7VH5N3N).
We never trained on it. python usgs_check.py prep  # once, resample the USGS depth maps;  python usgs_check.py  # score
"""
import json, struct, sys, zipfile
import numpy as np, rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from pyproj import Transformer
from grid import *
D = ROOT / "data" / "raw" / "usgs_harvey"; PEAK = 55.19; T = Transformer.from_crs(4326, CRS, always_xy=True).transform

def prep(part):
    with rasterio.open(f"/vsizip/{(D / f'Depth_Brazos_{part}.zip').as_posix()}/Depth_Brazos_{part}/brazos_lower_depth.tif") as s:
        print(part, s.crs.to_string()[:60], s.res, s.shape, s.nodata, s.dtypes, s.overviews(1), s.block_shapes, flush=True)
        with WarpedVRT(s, crs=CRS, transform=from_origin(X0, Y1, 30, 30), width=W // AGG, height=H // AGG, resampling=Resampling.nearest) as v: a = v.read(1, masked=True)
    np.save(D / f"depth_{part}.npy", np.where(a.mask, np.nan, a).astype("f4")); print(part, "wet share", float((~a.mask).mean()), np.nanpercentile(np.where(a.mask, np.nan, a), [1, 50, 99]))

def marks():
    out = []
    for part in ("upper", "lower"):
        b = zipfile.ZipFile(D / f"Brazos_{part}.zip").read(f"Brazos_{part}/brazos_{part}_hwm.dbf"); n, hl, rl = struct.unpack("<IHH", b[4:12]); F, o = [], 32
        while b[o] != 13: F.append((b[o:o + 11].split(b"\0")[0].decode(), b[o + 16])); o += 32
        for i in range(n):
            p, r = hl + i * rl + 1, {}
            for f, l in F: r[f] = b[p:p + l].decode("latin1").strip(); p += l
            out.append((float(r["longitude_"]), float(r["latitude_d"]), float(r["peak_stage"]), r["waterbody"]))
    return out

def mapped():
    """The area USGS mapped (they left out what they could not survey)."""
    from pyproj import CRS as C
    from rasterio.features import rasterize
    z = zipfile.ZipFile(D / "Brazos_upper.zip"); b = z.read("Brazos_upper/brazos_upper_bndy.shp"); tr = Transformer.from_crs(C.from_wkt(z.read("Brazos_upper/brazos_upper_bndy.prj").decode()), CRS, always_xy=True).transform
    o, rings = 100, []
    while o < len(b):
        n = struct.unpack(">i", b[o + 4:o + 8])[0] * 2; q = b[o + 8:o + 8 + n]; np_, nv = struct.unpack("<ii", q[36:44]); parts = [*struct.unpack(f"<{np_}i", q[44:44 + 4 * np_]), nv]; pts = np.frombuffer(q, "<f8", nv * 2, 44 + 4 * np_).reshape(-1, 2)
        rings += [np.c_[tr(*pts[i:j].T)] for i, j in zip(parts, parts[1:])]; o += 8 + n
    a = np.zeros((H // AGG, W // AGG), bool)
    for r in rings: a ^= rasterize([dict(type="Polygon", coordinates=[r.tolist()])], a.shape, transform=from_origin(X0, Y1, 30, 30)).astype(bool)
    return a

def main():
    t = np.load(RAW / "terrain.npz"); lo, s1 = t["lohi"]; ref, hi = t["ref"], t["hi"]; surf = ref + (PEAK - lo) / (s1 - lo) * np.maximum(hi - ref, 5); rep = {}  # our water surface at Harvey's peak, ft NAVD88
    e = []
    for x, y, el, wb in marks():
        c, r = int((T(x, y)[0] - X0) // RES), int((Y1 - T(x, y)[1]) // RES)
        if not (0 <= r < H and 0 <= c < W) or "brazos" not in wb.lower(): continue
        e.append(float(surf[r, c] - el)); print(f"  {wb[:22]:22} {x:.3f},{y:.3f} measured {el:.1f} ours {surf[r, c]:.1f} diff {e[-1]:+.1f}, {t['dist'][r, c] / 1000:.1f} km from river")
    e = np.array(e); rep["marks"] = dict(n=len(e), miss=round(float(np.abs(e).mean()), 2), bias=round(float(e.mean()), 2), worst=round(float(np.abs(e).max()), 1)); print(rep)
    u = np.stack([np.load(D / f"depth_{p}.npy") for p in ("upper",)]); u = np.where(np.isfinite(u).any(0), np.nanmax(np.where(np.isfinite(u), u, -9), 0), np.nan)
    g = np.load(RAW / "grid30.npz"); m = g["dom"] & ~g["lev"]; mine = g["reach"] <= PEAK; U = np.nan_to_num(u, nan=0) > .5
    med = lambda a: np.median(a.reshape(H // 3, 3, W // 3, 3), axis=(1, 3)); d = (med(surf) - med(t["z"])); near = m & mapped()
    rows = np.flatnonzero(U.any(1)); cols = np.flatnonzero(U.any(0)); print("usgs rows/cols", rows[[0, -1]], cols[[0, -1]], U.shape)
    a, b, c = (mine & U & near).sum(), (mine & ~U & near).sum(), (~mine & U & near).sum(); rep["area"] = dict(found=round(float(a / (a + c)), 3), right=round(float(a / (a + b)), 3), match=round(float(a / (a + b + c)), 3))
    k = mine & U & near & (g["dist"] > 150); q = (d - u)[k]; rep["depth"] = dict(miss=round(float(np.abs(q).mean()), 2), bias=round(float(q.mean()), 2), low=-round(max(float(np.percentile(q, 90)), 0), 1), high=round(max(-float(np.percentile(q, 10)), 0), 1))  # true depth lies between ours+low and ours+high in 8 of 10 places; print(rep)
    np.save(RAW / "usgs30.npy", u); (ROOT / "pipeline" / "usgs_metrics.json").write_text(json.dumps(rep, indent=1))
if __name__ == "__main__": prep(sys.argv[2]) if sys.argv[1:2] == ["prep"] else main()
