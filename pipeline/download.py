"""Fetch terrain, radar, river and levee data. Re-running skips finished files."""
import concurrent.futures as cf, json, sys, time
import numpy as np, rasterio, requests
from rasterio.enums import Resampling
from rasterio.io import MemoryFile
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from grid import *

S = requests.Session(); S.headers["User-Agent"] = "flood-map-research/1.0"
PC = "https://planetarycomputer.microsoft.com/api"
NLD = "https://geospatial.sec.usace.army.mil/dls/rest/services/NLD/Public/FeatureServer"

def retry(fn, n=4):
    for i in range(n):
        try: return fn()
        except Exception as e:
            if i == n - 1: raise
            time.sleep(2 * (i + 1))

def dem_tile(r0, c0, n=600):
    f = RAW / f"dem_{r0}_{c0}.npy"
    if f.exists(): return
    h, w = min(n, H - r0), min(n, W - c0)
    x, y = X0 + c0 * RES, Y1 - r0 * RES
    def go():
        r = S.get("https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage", timeout=60, params=dict(
            bbox=f"{x},{y-h*RES},{x+w*RES},{y}", bboxSR=32615, imageSR=32615, size=f"{w},{h}", format="tiff",
            pixelType="F32", interpolation="RSP_BilinearInterpolation", f="image"))
        r.raise_for_status()
        with MemoryFile(r.content) as m, m.open() as d: a = d.read(1)
        assert a.shape == (h, w)
        return a
    np.save(f, retry(go))

def scene(day, token):
    f = RAW / f"s1_{day}.npz"
    if f.exists(): return
    d = f"{day[:4]}-{day[4:6]}-{day[6:]}"
    items = retry(lambda: S.post(f"{PC}/stac/v1/search", timeout=40, json=dict(collections=["sentinel-1-rtc"],
        bbox=[WEST, SOUTH, EAST, NORTH], datetime=f"{d}T00:00:00Z/{d}T23:59:59Z")).json())["features"]
    out = {}
    for p in ("vv", "vh"):
        acc = np.full((H // AGG, W // AGG), np.nan, "f4")  # 30 m is what the labels use
        for it in items:
            def go():
                with rasterio.open(it["assets"][p]["href"] + "?" + token) as src, WarpedVRT(src, crs=CRS, transform=from_origin(X0, Y1, RES * AGG, RES * AGG),
                        width=W // AGG, height=H // AGG, resampling=Resampling.average, nodata=src.nodata) as v:
                    return v.read(1, masked=True).filled(np.nan)
            a = retry(go); a[~(a > 0)] = np.nan
            acc = np.where(np.isnan(acc), a, acc)
        out[p] = acc
    np.savez_compressed(f, **out)
    return f"{day} scenes={len(items)} covered={np.isfinite(out['vv']).mean():.2f}"

def river():
    f = RAW / "river.json"
    if f.exists(): return
    q = f'[out:json][timeout:40];(way["waterway"="river"]["name"~"Brazos"]({SOUTH-.05},{WEST-.05},{NORTH+.05},{EAST+.05}););out geom;'
    d = retry(lambda: S.post("https://overpass-api.de/api/interpreter", data={"data": q}, timeout=60).json())
    f.write_text(json.dumps([[(p["lon"], p["lat"]) for p in e["geometry"]] for e in d["elements"]]))
    return f"river ways {len(d['elements'])}"

def levees():
    f = RAW / "levees.json"
    if f.exists(): return
    meta = S.get(NLD, params={"f": "json"}, timeout=40).json()
    res = {}
    for l in meta["layers"]:
        if l["name"] not in ("Leveed Areas", "System_Routes", "Embankments", "Floodwalls"): continue
        seen, n = {}, 3
        for i in range(n):
            for j in range(n):
                q = (WEST + (EAST - WEST) * i / n, SOUTH + (NORTH - SOUTH) * j / n, WEST + (EAST - WEST) * (i + 1) / n, SOUTH + (NORTH - SOUTH) * (j + 1) / n); off = 0
                while True:
                    def go():
                        d = S.get(f"{NLD}/{l['id']}/query", timeout=60, params=dict(where="1=1", geometry=",".join(map(str, q)), geometryType="esriGeometryEnvelope", inSR=4326,
                            spatialRel="esriSpatialRelIntersects", outFields="*", outSR=4326, resultOffset=off, f="geojson")).json(); assert "features" in d, d; return d
                    d = retry(go)
                    for x in d["features"]: seen[json.dumps(x["geometry"])] = x
                    if not (d.get("exceededTransferLimit") or d.get("properties", {}).get("exceededTransferLimit")) or not d["features"]: break
                    off += len(d["features"])
        res[l["name"]] = {"features": list(seen.values())}
    f.write_text(json.dumps(res))
    return "levees " + str({k: len(v.get("features", [])) for k, v in res.items()})

def fema():
    """1%-annual-chance flood elevations at surveyed cross-sections (independent of our satellite labels)."""
    f = RAW / "fema_xs.json"
    if f.exists(): return
    def tile(b):
      def go():
        r = S.get("https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/14/query", timeout=40, params=dict(
            geometry=",".join(map(str, b)), geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326,
            spatialRel="esriSpatialRelIntersects", where="1=1", outFields="WTR_NM,WSEL_REG,XS_LTR,V_DATUM,STREAM_STN", f="geojson"))
        d = r.json(); assert "features" in d; return d["features"]
      return retry(go, 6)
    xs, ys = np.linspace(WEST - .03, EAST + .03, 4), np.linspace(SOUTH - .03, NORTH + .03, 4); seen = {}
    for a, b in zip(xs, xs[1:]):
        for c, e in zip(ys, ys[1:]):
            for x in tile((a, c, b, e)): seen[json.dumps(x["geometry"])] = x
    d = {"features": list(seen.values())}; f.write_text(json.dumps(d))
    return f"fema cross-sections {len(d['features'])}"

if __name__ == "__main__":
    RAW.mkdir(parents=True, exist_ok=True)
    print("grid", W, H, X0, Y1, flush=True)
    tok = S.get(f"{PC}/sas/v1/token/sentinel-1-rtc", timeout=30).json()["token"]
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY=3, GDAL_HTTP_TIMEOUT=60), cf.ThreadPoolExecutor(12) as ex:
        jobs = {ex.submit(river): "river", ex.submit(levees): "levees", ex.submit(fema): "fema"}
        jobs |= {ex.submit(dem_tile, r, c): f"dem{r},{c}" for r in range(0, H, 600) for c in range(0, W, 600)}
        jobs |= {ex.submit(scene, d, tok): d for d in [*FLOODS, *DRY]}
        bad = 0
        for j in cf.as_completed(jobs):
            try: m = j.result(); m and print(m, flush=True)
            except Exception as e: bad += 1; print("FAILED", jobs[j], repr(e)[:200], flush=True)
    sys.exit(bool(bad))
