"""Road network for the evacuation page: OpenStreetMap roads, each marked with the river level that would put it under water.

Reads the same flood picture the map draws (web/data/flood.png), so the route and the map always agree.
Output: web/data/roads.bin + roads.json (layout described in write(), read by web/router.js).
"""
import collections, gzip, json, math
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
ROOT = Path(__file__).resolve().parent.parent; OUT = ROOT / "web" / "data"; SRC = ROOT / "data" / "raw" / "roads"
MPH = dict(motorway=54, trunk=44, primary=42, secondary=37, tertiary=32, unclassified=27, residential=22, motorway_link=38, trunk_link=32, primary_link=28, secondary_link=26, tertiary_link=24)
W, S, E, N = -96.10, 29.34, -95.45, 29.86; NONE = 255
m = json.loads((OUT / "meta.json").read_text()); F = np.asarray(Image.open(OUT / "flood.png").convert("RGBA")).astype(int); Hh, Ww = F.shape[:2]; X0, Y0, X1, Y1 = m["merc"]; R = 20037508.342789244

def cells(lon, lat):
    x = np.radians(lon) * R / math.pi; y = np.log(np.tan(np.pi / 4 + np.radians(lat) / 2)) * R / math.pi
    i = np.floor((x - X0) / (X1 - X0) * Ww).astype(int); j = np.floor((Y1 - y) / (Y1 - Y0) * Hh).astype(int); return i, j, (i >= 0) & (j >= 0) & (i < Ww) & (j < Hh)
def levels(lon, lat):
    """River level (quarter feet) that reaches each point, split into sure and creek-only paths, plus: is it open water, is it studied."""
    i, j, ok = cells(lon, lat); f = F[np.clip(j, 0, Hh - 1), np.clip(i, 0, Ww - 1)]; v = np.minimum(f[:, 0], f[:, 1]); g = f[:, 2]
    v = np.where(ok & ((g & 1) == 0) & ((g & 2) > 0), v, NONE); creek = (g & 32) > 0; return np.where(creek, NONE, v), np.where(creek, v, NONE), ok & ((g & 8) > 0), ok & (((g & 2) | (g & 16)) > 0)

def behind(lon, lat): i, j, ok = cells(lon, lat); return ok & ((F[np.clip(j, 0, Hh - 1), np.clip(i, 0, Ww - 1), 2] & 1) > 0)

def main():
    ways = {}
    for f in sorted(SRC.glob("r*.json")):
        for w in json.loads(f.read_text(encoding="utf-8"))["elements"]: ways[w["id"]] = w
    use = collections.Counter()
    for w in ways.values():
        for k, n in enumerate(w["nodes"]): use[n] += 2 if k in (0, len(w["nodes"]) - 1) else 1
    xy, edges, names, nid = {}, [], {"": 0}, {}
    M = 111320.; cosl = math.cos(math.radians(29.6))
    for w in ways.values():
        t = w["tags"]; ns, g = w["nodes"], [(p["lon"], p["lat"]) for p in w["geometry"]]
        if t.get("access") in ("private", "no") or t.get("motor_vehicle") == "no": continue
        one = 1 if t.get("oneway") in ("yes", "1", "true") or t["highway"] == "motorway" or t.get("junction") == "roundabout" else -1 if t.get("oneway") == "-1" else 0
        try: mph = int(t.get("maxspeed", "").split()[0]) * .8
        except (ValueError, IndexError): mph = MPH[t["highway"]]
        hw = t["highway"]; link = hw.endswith("_link"); nm = t.get("name") or t.get("ref", ""); ref = t.get("ref", "").split(";")[0]
        if ref and hw in ("motorway", "trunk", "primary") and ref not in nm: nm = f"{nm} ({ref})" if nm and nm != ref else ref
        if link and not t.get("name"): nm = ">" + ", ".join([x.strip() for x in f'{t.get("destination:ref", "")};{t.get("destination", "")}'.split(";") if x.strip()][:3]) if t.get("destination") or t.get("destination:ref") else nm
        fl = (1 if one else 0) | (2 if t.get("bridge", "no") != "no" else 0) | (8 if link else 0) | (16 if hw in ("motorway", "trunk") else 0) | (32 if t.get("junction") == "roundabout" else 0) | (64 if t.get("toll") == "yes" else 0)
        nm = names.setdefault(nm, len(names)); a = 0
        for b in range(1, len(ns)):
            if use[ns[b]] > 1 or b == len(ns) - 1:
                if ns[a] != ns[b] or b - a > 2:
                    pts = g[a:b + 1]; u, v = ns[a], ns[b]
                    if one == -1: pts, u, v = pts[::-1], v, u
                    for q, p in ((u, pts[0]), (v, pts[-1])): nid.setdefault(q, len(nid)); xy[q] = p
                    edges.append((nid[u], nid[v], pts, mph, fl, nm))
                a = b
    # sample every 15 m
    LO, LA, eid = [], [], []; length = np.zeros(len(edges))
    for i, e in enumerate(edges):
        p = np.array(e[2]); d = np.hypot(np.diff(p[:, 0]) * M * cosl, np.diff(p[:, 1]) * M); c = np.r_[0, np.cumsum(d)]; length[i] = c[-1]; s = np.linspace(0, c[-1], max(3, int(c[-1] // 15) + 1)); LO.append(np.interp(s, c, p[:, 0])); LA.append(np.interp(s, c, p[:, 1])); eid.append(np.full(len(s), i))
    LO, LA, eid = map(np.concatenate, (LO, LA, eid)); sure, creek, water, seen = levels(LO, LA); lev = behind(LO, LA)
    thr, warn = np.full(len(edges), NONE), np.full(len(edges), NONE); fl = np.array([e[4] for e in edges])
    st = np.r_[0, np.flatnonzero(np.diff(eid)) + 1, len(eid)]
    for i, (a, b) in enumerate(zip(st, st[1:])):
        if lev[a:b].mean() >= .5: fl[i] |= 4
        if not seen[a:b].any() and not lev[a:b].any(): fl[i] |= 128
        if fl[i] & 2: continue  # on a bridge the ground below says nothing about the road
        for arr, o in ((np.where(water[a:b], NONE, sure[a:b]), thr), (np.where(water[a:b], NONE, creek[a:b]), warn)):
            o[i] = np.maximum(arr[:-1], arr[1:]).min()  # two samples in a row, so a culvert or one odd square doesn't close a road
    # keep the largest part where every corner can reach every other, one-way streets included, so a route can't start in a dead end
    n = len(nid); f, t = np.array([e[:2] for e in edges]).T; two = (fl & 1) == 0; r = connected_components(coo_matrix((np.ones(len(f) + two.sum()), (np.r_[f, t[two]], np.r_[t, f[two]])), (n, n)), True, "strong")[1]
    big = np.bincount(r).argmax(); keep = np.flatnonzero((r[f] == big) & (r[t] == big)); P = np.array([xy[k] for k in nid])
    used = np.unique(np.r_[f[keep], t[keep]]); q = q16(P[used, 0], P[used, 1]).astype(int); z = sum((((q[:, 0] >> b) & 1) << (2 * b)) | (((q[:, 1] >> b) & 1) << (2 * b + 1)) for b in range(16))
    used = used[np.argsort(z)]; new = np.full(n, -1); new[used] = np.arange(len(used)); keep = keep[np.lexsort((new[t[keep]], new[f[keep]]))]  # neighbors on the ground sit together in the file
    write([edges[i] for i in keep], new[f[keep]], new[t[keep]], P[used], length[keep], thr[keep], warn[keep], fl[keep], names); return seen
def q16(lon, lat): return np.stack([np.round((np.asarray(lon) - W) / (E - W) * 65535), np.round((np.asarray(lat) - S) / (N - S) * 65535)], -1).clip(0, 65535).astype("<u2")
def simplify(p, tol=2.5):
    """Drop bends smaller than tol metres (Douglas-Peucker)."""
    a = np.array(p); x = a * [111320 * math.cos(math.radians(29.6)), 111320]; keep = np.zeros(len(a), bool); keep[[0, -1]] = True; todo = [(0, len(a) - 1)]
    while todo:
        i, j = todo.pop()
        if j - i < 2: continue
        d = x[j] - x[i]; k = np.arange(i + 1, j); v = x[k] - x[i]; L = d @ d; w = v - np.outer(np.clip(v @ d / L, 0, 1), d) if L else v; e = np.hypot(*w.T); m = e.argmax()
        if e[m] > tol: keep[k[m]] = True; todo += [(i, k[m]), (k[m], j)]
    return a[keep]
def write(ed, f, t, P, length, thr, warn, fl, names):
    """gzip of these arrays in order, each number split into its low bytes, then its high bytes:
    node x, node y (u16, change from the node before); from (u16, change); to - from (i32); bends in each edge (u16); bend x, bend y (i16, change from the point before, starting at "from");
    metres u16; name u16; then u8 each: closes, creek, mph, flags (1 one-way, 2 bridge, 4 behind a levee, 8 ramp, 16 highway, 32 roundabout, 64 toll, 128 outside the river study)"""
    q = q16(P[:, 0], P[:, 1]).astype(int); ns, bx = [], []
    for i, e in enumerate(ed): s = q16(*simplify(e[2])[1:-1].T.reshape(2, -1)).astype(int); ns.append(len(s)); bx.append(np.diff(np.vstack([q[f[i]], s]), axis=0))
    bx = np.concatenate(bx); used = np.unique([e[5] for e in ed]); nn = np.zeros(len(names), int); nn[used] = np.arange(len(used)); words = list(names); names = [words[i] for i in used]
    def planes(a, k): return np.asarray(a).astype(f"<i{k}" if k > 1 else "u1").view("u1").reshape(-1, k).T.tobytes()
    u16 = lambda a: np.asarray(a).astype(np.int64).astype("<u2").astype("<i4")
    parts = [planes(u16(np.diff(q[:, 0], prepend=0)), 4), planes(u16(np.diff(q[:, 1], prepend=0)), 4), planes(np.diff(f, prepend=0), 4), planes(t - f, 4), planes(ns, 4), planes(bx[:, 0], 4), planes(bx[:, 1], 4), planes(np.clip(np.round(length), 1, 65535), 4), planes([nn[e[5]] for e in ed], 4), planes(thr, 1), planes(warn, 1), planes([min(75, round(e[3])) for e in ed], 1), planes(fl, 1)]
    raw = b"".join(parts); b = gzip.compress(raw, 9, mtime=0); (OUT / "roads.bin").write_bytes(b)
    (OUT / "roads.json").write_text(json.dumps(dict(box=[W, S, E, N], nodes=len(P), edges=len(ed), bends=len(bx), bytes=len(b), q=m["q"], names=names, places=places(), exits=[dict(zip(("city", "by", "lon", "lat", "heading", "secs", "meters"), x)) for x in EXITS]), separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    c = [int((thr <= l * m["q"]).sum()) for l in (40, 45, 50, 55)]; print("nodes", len(P), "edges", len(ed), "bends", len(bx), "names", len(names), "MB", round(len(b) / 1e6, 2), "road pieces under water at 40/45/50/55 ft", c)

AKC, PATCH = "https://www.akc.org/expert-advice/news/hurricane-harvey-pet-friendly-shelters/", "https://patch.com/texas/houston/hurricane-harvey-houston-area-shelter-list-30-000-displaced-floods"
KATY = "https://communityimpact.com/houston/katy/environment/2017/08/30/storm-katy-area-shelter-round"; HARVEY = "Listed as a shelter during Hurricane Harvey in 2017"
MEGA = "https://communityimpact.com/sugar-land-missouri-city/government/fort-bend-county-establishes-partnership-with-epicenter-for-mega-shelter/"
MEDICAL = "https://agendalink.fortbendcountytx.gov/docs/2019/CCTR/20190514_3201/35465%5FAward%5FLetter%5F%2D%5FFort%5FBend%5FCounty%5Fv2%2Epdf"; BERYL = "https://pressreleases.fortbendcountytx.gov/County_Judge/2024/2024-07-09_Fort_Bend_County_Cooling_Centers_and_Shelter.pdf"
# name, kind, address, lon, lat, trust (3 the county has named or used it, 2 Harvey shelter, 1 public building), past use, source. Positions and most addresses: OpenStreetMap.
# Left out on purpose: Kempner High School was a Harvey shelter too, but our map shows creek water beside it at 53 ft; George Ranch High School floods beside it at 57.5 ft.
PLACES = [
 ("Fort Bend Epicenter", "Public event center", "28505 Southwest Fwy, Rosenberg, TX 77471", -95.8159, 29.52977, 3, "Named by the county in 2026 as a large emergency shelter site", MEGA),
 ("Bud O'Shieles Community Center", "County community center", "1330 Band Rd, Rosenberg, TX 77471", -95.80943, 29.51706, 3, "The county's main site for medical sheltering", MEDICAL),
 ("Fort Bend County Fairgrounds", "County fairgrounds", "4310 Highway 36 S, Rosenberg, TX 77471", -95.8112, 29.5183, 3, "County shelter after Hurricane Beryl in 2024", BERYL),
 ("B. F. Terry High School", "Public high school", "5500 Avenue N, Rosenberg, TX 77471", -95.77488, 29.54501, 2, HARVEY, PATCH),
 ("George Junior High School", "Public school", "4601 Airport Ave, Rosenberg, TX 77471", -95.77902, 29.54452, 2, HARVEY, PATCH),
 ("Fulshear High School", "Public high school", "9302 Charger Way, Fulshear, TX 77441", -95.8858, 29.69793, 2, HARVEY, KATY),
 ("Cinco Ranch High School", "Public high school", "23440 Cinco Ranch Blvd, Katy, TX 77494", -95.7787, 29.74669, 2, HARVEY, KATY),
 ("Cinco Ranch Junior High", "Public school", "23420 Cinco Ranch Blvd, Katy, TX 77494", -95.78019, 29.74225, 2, HARVEY, AKC),
 ("Morton Ranch High School", "Public high school", "21000 Franz Rd, Katy, TX 77449", -95.74497, 29.80471, 2, HARVEY, PATCH),
 ("Stafford High School", "Public high school", "1625 Staffordshire Rd, Stafford, TX 77477", -95.54156, 29.60204, 2, HARVEY, AKC),
 ("Thurgood Marshall High School", "Public high school", "1220 Buffalo Run, Missouri City, TX 77489", -95.52161, 29.61317, 2, HARVEY, AKC),
 ("Westside High School", "Public high school", "14201 Briar Forest Dr, Houston, TX 77077", -95.63764, 29.75316, 2, HARVEY, PATCH),
 ("Lamar Consolidated High School", "Public high school", "4606 Mustang Ave, Rosenberg, TX 77471", -95.78039, 29.56043, 1, "", ""),
 ("Dr. Thomas E. Randle High School", "Public high school", "7600 Koeblen Rd, Richmond, TX 77469", -95.75204, 29.49705, 1, "", ""),
 ("Tomas High School", "Public high school", "24945 Easton Ramsey Way, Richmond, TX 77406", -95.80817, 29.67736, 1, "", ""),
 ("Seven Lakes High School", "Public high school", "9251 S Fry Rd, Katy, TX 77494", -95.8072, 29.70632, 1, "", ""),
 ("Tompkins High School", "Public high school", "4400 Falcon Landing Blvd, Katy, TX 77494", -95.81544, 29.73393, 1, "", ""),
 ("Leonard E. Merrell Center", "Public event center", "6301 S Stadium Ln, Katy, TX 77494", -95.83195, 29.78036, 1, "", ""),
 ("Bush High School", "Public high school", "6707 FM 1464, Richmond, TX 77407", -95.68463, 29.70556, 1, "", ""),
 ("Dulles High School", "Public high school", "550 Dulles Ave, Sugar Land, TX 77478", -95.58467, 29.62018, 1, "", ""),
 ("Hightower High School", "Public high school", "3333 Hurricane Ln, Missouri City, TX 77459", -95.49754, 29.53194, 1, "", ""),
 ("Almeta Crawford High School", "Public high school", "801 Caldwell Ranch Blvd, Rosharon, TX 77583", -95.46385, 29.47507, 1, "", ""),
 ("Needville High School", "Public high school", "16400 Fritzella Rd, Needville, TX 77461", -95.79855, 29.37006, 1, "", ""),
 ("Brazos High School", "Public high school", "227 Educator Ln, Wallis, TX 77485", -96.03533, 29.61805, 1, "", ""),
 ("OakBend Medical Center", "Hospital", "1705 Jackson St, Richmond, TX 77469", -95.77042, 29.57675, 0, "", ""),
 ("Memorial Hermann Katy Hospital", "Hospital", "23900 Katy Fwy, Katy, TX 77494", -95.78477, 29.78743, 0, "", ""),
 ("Houston Methodist West Hospital", "Hospital", "18500 Katy Fwy, Houston, TX 77094", -95.69805, 29.78724, 0, "", ""),
 ("Memorial Hermann Southwest Hospital", "Hospital", "7600 Beechnut St, Houston, TX 77074", -95.52248, 29.69385, 0, "", "")]
# where the main ways out leave our road map: city, road, lon, lat, heading there, then the rest of the drive (seconds, metres; OSRM, 29 Dec 2026). The county says to move inland or west.
EXITS = [("San Antonio", "I-10 west", -96.043, 29.7699, 275, 9561, 245936), ("Austin", "Grand Parkway north and US 290", -95.769, 29.8196, 32, 9458, 226647), ("Houston", "I-69 north", -95.4685, 29.726, 85, 679, 11850)]
def places():
    """The list above, each checked against the flood map: no water within about 120 m at 58 ft, not behind a levee."""
    o, d = [], [(x, y) for x in (-.0012, 0, .0012) for y in (-.0012, 0, .0012)]
    for n, k, a, lo, la, trust, use, src in PLACES:
        x, y = lo + np.array([v[0] for v in d]), la + np.array([v[1] for v in d]); sure, creek, _, seen = levels(x, y)
        assert sure.min() == NONE and creek.min() == NONE and not behind(x, y).any(), f"{n}: the map shows water or a levee here"
        o.append(dict(name=n, kind=k, address=a, lon=lo, lat=la, studied=bool(seen[4]), trust=trust, use=use, source=src))
    return o
if __name__ == "__main__": main()
