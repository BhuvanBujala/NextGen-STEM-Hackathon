"""Names, roads, schools and census tracts for the study area (OpenStreetMap, CDC/ATSDR SVI 2022)."""
import json, time
import requests
from grid import *
S = requests.Session(); S.headers["User-Agent"] = "flood-map-research/1.0"
BB = f"({SOUTH},{WEST},{NORTH},{EAST})"
Q = {"names": f'[out:json][timeout:60];(way["landuse"="residential"]["name"]{BB};relation["landuse"="residential"]["name"]{BB};node["place"~"^(city|town|village|suburb|neighbourhood|hamlet)$"]{BB};);out center tags;',
     "osm": f'[out:json][timeout:60];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"]["name"]{BB};nwr["amenity"~"^(hospital|school|fire_station|police)$"]["name"]{BB};);out geom;'}
def retry(f, n=5):
    for i in range(n):
        try: return f()
        except Exception:
            if i == n - 1: raise
            time.sleep(4 * (i + 1))
def osm(k):
    def go(): r = S.post("https://overpass-api.de/api/interpreter", data={"data": Q[k]}, timeout=90); r.raise_for_status(); assert r.json()["elements"]; return r.text
    f = RAW / f"{k}.json"; f.exists() or f.write_text(retry(go), encoding="utf-8")
def svi():
    f = RAW / "svi.json"; U = "https://onemap.cdc.gov/onemapservices/rest/services/SVI/CDC_ATSDR_Social_Vulnerability_Index_2022_USA/FeatureServer/2/query"
    if f.exists(): return
    out, off = [], 0
    while True:
        def go():
            d = S.get(U, timeout=60, params=dict(where="FIPS LIKE '48157%'", outSR=4326, outFields="*", resultOffset=off, resultRecordCount=60, orderByFields="FIPS", f="geojson")).json(); assert "features" in d, d; return d["features"]
        p = retry(go); out += p; off += len(p)
        if not p: break
    f.write_text(json.dumps(dict(features=out)))
if __name__ == "__main__":
    import concurrent.futures as cf
    with cf.ThreadPoolExecutor(3) as ex: [j.result() for j in [ex.submit(osm, "names"), ex.submit(osm, "osm"), ex.submit(svi)]]
    print({k: len(json.loads((RAW / f"{k}.json").read_text(encoding="utf-8")).get(q)) for k, q in (("names", "elements"), ("osm", "elements"), ("svi", "features"))})
