"""Checks on the files the web app ships. Run: python tests/test_data.py
Every check runs even when an earlier one fails, and the failures are listed together at the end."""
import datetime as dt, functools, gzip, json, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image
ROOT = Path(__file__).resolve().parent.parent; D = ROOT / "web" / "data"; P = ROOT / "pipeline"; V = ROOT / "web" / "valley"; NONE = 255

@functools.cache
def js(p): return json.loads(Path(p).read_text(encoding="utf-8"))
@functools.cache
def pic(p):
    with Image.open(p) as i: return np.array(i)
meta = lambda: js(D / "meta.json"); fc = lambda: js(D / "forecast.json"); areas = lambda: js(D / "areas.json"); sat = lambda: js(D / "satellite.json")
@functools.cache
def flood():
    """Likely level, possible level (both quarter feet) and flags."""
    f = pic(D / "flood.png"); return f[..., 0].astype(int), f[..., 1].astype(int), f[..., 2]
def when(s):
    t = dt.datetime.fromisoformat(s.replace("Z", "+00:00")); assert t.tzinfo, f"no time zone in {s}"; return t

# ---------- flood map ----------
def test_shapes(): W, H = meta()["size"]; assert pic(D / "flood.png").shape == pic(P / "harvey.png").shape == (H, W, 3)
def test_levee_land_is_never_predicted(): A, R, F = flood(); assert ((F & 1) > 0).any() and (A[(F & 1) > 0] == NONE).all() and (R[((F & 1) > 0) & ((F & 8) == 0)] == NONE).all()
def test_no_predictions_outside_model(): A, R, F = flood(); assert (A[(F & 2) == 0] == NONE).all() and (R[(F & 2) == 0] == NONE).all()
def test_flood_grows_with_level():
    A, R, _ = flood(); m = np.minimum(A, R); n = [(m <= q * meta()["q"]).sum() for q in range(20, 59)]; assert all(b >= a for a, b in zip(n, n[1:])) and n[-1] > 3 * n[0]
def test_modelled_land_is_inside_river_corridor(): _, _, F = flood(); assert ((F & 16) > 0).any() and ((F & 16)[(F & 2) > 0] > 0).all()
def test_flooding_follows_river_across_whole_map():
    """The old map cut flooding off in a box. Every 8 km band, both ways, must have land the river can flood at 50 ft."""
    A, R, F = flood(); w, s, e, n = meta()["bounds"]; H, W = R.shape; wet = (np.minimum(A, R) <= 50 * meta()["q"]) & ((F & 8) == 0)
    km = lambda deg, lat=False: deg * (110.85 if lat else 111.32 * np.cos(np.radians((s + n) / 2))); acres = km(e - w) * km(n - s, True) / (W * H) * 247.105
    for name, length, axis in (("west to east", km(e - w), 0), ("north to south", km(n - s, True), 1)):
        per = [float(b.sum() * acres) for b in np.array_split(wet.sum(axis), round(length / 8))]; print(f"   {name}, acres per 8 km band:", [round(a) for a in per])
        assert length > 45 and min(per) > 100, (name, [round(a) for a in per])
def test_map_covers_simonton_to_thompsons(): w, s, e, n = meta()["bounds"]; assert w < -96.05 and e > -95.52 and s < 29.36 and n > 29.75, meta()["bounds"]

# ---------- depth ----------
@functools.cache
def depth():
    d = pic(D / "depth.png"); return d[..., 0] / meta()["q"], d[..., 1] / 100
def test_depth_picture_is_sane():
    A, R, F = flood(); own, rise = depth(); k = (F & 2) > 0; W, H = meta()["size"]; assert own.shape == (H, W); assert own[k].max() < 63.5, own[k].max()
    print(f"   local rise per foot at the gauge: {np.percentile(rise[k], [0, 50, 100])}"); assert (rise[k] > .1).all() and rise[k].max() < 2 and .7 < np.median(rise[k]) < 1.3
def test_possible_flooding_starts_above_the_ground():
    """Water can't arrive before the river is as high as the ground. Allow a quarter foot for rounding and a little for averaging."""
    A, R, F = flood(); own, _ = depth(); k = ((F & 2) > 0) & ((F & 8) == 0) & (R != NONE) & (R > 0); bad = R[k] / meta()["q"] < own[k] - 1; print(f"   exceptions {bad.mean():.2%}"); assert bad.mean() < .02
def test_depth_never_falls_as_river_rises():
    A, R, F = flood(); own, rise = depth(); k = ((F & 2) > 0) & ((F & 8) == 0); st, o, r = np.minimum(A, R)[k] / meta()["q"], own[k], rise[k]; last = np.zeros(st.shape); mean = []
    for lv in (20, 30, 40, 45, 48, 50, 53, 55.19, 58):
        d = np.where((st <= lv), np.maximum(lv - o, 0) * r, 0); assert (d >= last - 1e-6).all(), lv; last = d
        if lv == 55.19: x = d[(st <= lv)]; print(f"   depth in Harvey's flood: middle {np.median(x):.1f} ft, 95% under {np.percentile(x, 95):.1f} ft"); assert .5 < np.median(x) < 15
def test_depth_range_and_ground_check():
    lo, hi = meta()["depth_range"]; assert -5 < lo <= 0 <= hi < 12; u = meta()["usgs"]; assert u["marks"]["n"] >= 20 and 0 < u["marks"]["miss"] < 4 and abs(u["marks"]["bias"]) < 2, u
    assert all(0 < u["area"][k] <= 1 for k in ("found", "right", "match")) and u["depth"]["low"] == lo and u["depth"]["high"] == hi
    if (P / "usgs_metrics.json").exists(): assert u == js(P / "usgs_metrics.json"), "meta.json is older than usgs_metrics.json; run export.py"

# ---------- test scores ----------
def test_satellite_codes(): assert set(np.unique(pic(P / "harvey.png"))) <= {60, 120, 180}
def test_map_scores_match_report():
    """Recount the Aug 30 Harvey score from the shipped pictures; reprojection shifts it slightly."""
    A = flood()[0]; r = meta()["passes"]["20170830"]; y = pic(P / "harvey.png")[..., 1]; p = A <= r["stage"] * meta()["q"]; tp, fp, fn = (p & (y == 120)).sum(), (p & (y == 60)).sum(), (~p & (y == 120)).sum()
    got = tp / (tp + fp + fn); print(f"   overlap from pictures {got:.3f}, reported {r['ai']['iou']:.3f}"); assert abs(got - r["ai"]["iou"]) < .02
def test_scores_are_from_latest_training():
    a, b = meta()["passes"], js(P / "metrics.json")["passes"]; assert a.keys() == b.keys() and all(a[d][k]["iou"] == b[d][k]["iou"] for d in a for k in ("ai", "baseline")), "run export.py"
def test_harvey_peak(): assert 55 < max(v for _, v in meta()["harvey"]) < 55.3
def test_harvey_held_out(): assert {r["event"] for r in meta()["passes"].values()} == {"2015", "2016", "2017", "2019", "2024"}
def test_river_ai_beats_no_change(): assert all(a < b for a, b in meta()["river_test"].values())

# ---------- neighborhoods and street water ----------
def test_pond_picture(): W, H = meta()["size"]; p = pic(D / "pond.png"); assert p.shape == (H, W); assert (p < NONE).any() and (p[(flood()[2] & 8) > 0] == NONE).all()
def test_area_tables_grow_and_fit():
    a = areas()
    for r in a["rows"]:
        for k in ("likely", "possible", "blikely", "bpossible", "pond", "bpond"):
            v = r[k]; assert all(y >= x for x, y in zip(v, v[1:])), (r["name"], k); assert v[-1] <= (r["bld"] if k[0] == "b" else r["pop"]) + 1
        assert all(p >= l for p, l in zip(r["possible"], r["likely"])) and len(r["possible"]) == len(r["depth"]) == len(a["river"]) and len(r["pond"]) == len(a["rain"])
def test_creek_only_land():
    _, P_, F = flood(); k = (F & 32) > 0; assert k.any() and (P_[k] != NONE).all() and ((F & 2)[k] > 0).all(); assert k.sum() < .5 * ((P_ != NONE) & ((F & 2) > 0)).sum()
    for r in areas()["rows"]: assert len(r["bcreek"]) == len(r["bpossible"]) and max(a + b for a, b in zip(r["bcreek"], r["bpossible"])) <= r["bld"], r["name"]
def test_area_names_unique(): a = areas(); assert len({r["name"] for r in a["rows"]}) == len(a["rows"]) == len(a["geo"]["features"])
def test_areas_cover_the_longer_river(): lon = [r["lon"] for r in areas()["rows"]]; print(f"   {len(lon)} neighborhoods, {min(lon):.2f} to {max(lon):.2f}"); assert min(lon) < -95.88 and max(lon) > -95.6

# ---------- forecast ----------
def test_forecast_shape():
    f = fc(); assert len(f["days"]) == 7 and len(f["rain"]) == 8 and all(d["low"] <= d["level"] <= d["high"] and 0 <= d["level"] < 75 for d in f["days"]) and all(r["inches"] >= 0 for r in f["rain"]); when(f["made"]); when(f["river"]["time"])
def test_ai_reasons_add_up():
    """The feet shown for each reason must sum to the prediction."""
    for d in fc()["days"]: assert abs(fc()["river"]["level"] + d["start"] + sum(d["why"].values()) - d["level"]) < .1, d
def test_flood_chance():
    c = fc()["chance"]; L, p = zip(*c); assert all(b > a for a, b in zip(L, L[1:])) and L[0] <= 20 and L[-1] >= 55; assert all(0 <= x <= 1 for x in p) and all(b <= a for a, b in zip(p, p[1:])), "a higher level can't be more likely"
    assert all(x == 1 for l, x in c if l <= fc()["river"]["level"])
def test_safety_checks_and_sources():
    f = fc(); assert len(f["checks"]) >= 4 and all(isinstance(c["ok"], bool) and c["name"] and c["text"] for c in f["checks"]); assert len({c["name"] for c in f["checks"]}) == len(f["checks"])
    assert len(f["sources"]) >= 2 and all(s["name"] and s["what"] and s["n"] > 0 and when(s["time"]) for s in f["sources"])

def test_four_votes(): assert all(set(d["votes"]) == {"ridge", "xgb", "net", "runoff"} for d in fc()["days"])

# ---------- how good the models are ----------
def test_skill_report():
    """What the site claims about accuracy must be in the scores, and on years the models never saw."""
    s = js(D / "skill.json"); L = s["river"]["leads"]; m = js(P / "river_metrics.json"); c = js(P / "chance.json"); assert s["river"]["train_days"] > 21000 and s["river"]["test_days"] > 8000 and len(L) == 7
    for x in L: assert x["mae"] < x["persist"]["mae"] and x["high"]["mae"] < x["high"]["persist_mae"] and x["real"]["mae"] < x["real"]["persist_mae"] and x["mae"] == m[str(x["lead"])]["mae"], x["lead"]
    assert L[0]["real"]["within2"] >= .95 and all(x["real"]["cover"] >= .94 for x in L) and all(.93 <= v <= .97 for v in s["range"]["coverage"]), [x["real"] for x in L]
    assert abs(s["flood"]["brier"] - c["brier"]) < 1e-3 and s["flood"]["events"]["total"] == len(s["river"]["events"]) >= 8

# ---------- satellite ----------
def test_satellite_pictures():
    s = sat(); assert s["box"] == [-96.1, 29.34, -95.5, 29.8]; size = set()
    for n in ("color.jpg", "radar.jpg", "water.png"):
        with Image.open(D / n) as i: size.add(i.size)
    assert len(size) == 1, size; made = when(s["checked"]); assert when(s["radar"]["time"]) <= made and when(s["color"]["time"]) <= made; r = s["radar"]; assert r["seen"] > .85 and r["water_acres"] > 1000 and r["new_acres"] >= 0 and 0 <= s["color"]["cloud"] <= 25

# ---------- 3D valley ----------
def test_valley_files():
    for n in ("poster.webp", "ground.webp"):
        with Image.open(V / n) as i: assert i.width >= 1200, n
    assert sum(p.stat().st_size for p in V.rglob("*") if p.is_file()) < 12e6, "3D files too heavy for the first page"

# ---------- roads ----------
@functools.cache
def roads():
    """Unpacks roads.bin the way router.js does; the layout is described in pipeline/roads.py."""
    m, z = js(D / "roads.json"), (D / "roads.bin").read_bytes(); assert len(z) == m["bytes"]; b = gzip.decompress(z); at = 0; o = {}; n, e, k = m["nodes"], m["edges"], m["bends"]
    for key, c, w in (("nx", n, 4), ("ny", n, 4), ("a", e, 4), ("ba", e, 4), ("ns", e, 4), ("bx", k, 4), ("by", k, 4), ("len", e, 4), ("name", e, 4), ("shut", e, 1), ("creek", e, 1), ("mph", e, 1), ("flag", e, 1)):
        v = np.frombuffer(b, "u1", c * w, at); at += c * w; o[key] = v.reshape(w, c).T.copy().view("<i4")[:, 0].astype(int) if w > 1 else v.astype(int)
    assert at == len(b), "roads.bin doesn't match roads.json; run roads.py"
    o["nx"], o["ny"], o["a"] = np.cumsum(o["nx"]) & 65535, np.cumsum(o["ny"]) & 65535, np.cumsum(o["a"]); o["b"] = o["a"] + o["ba"]; o["so"] = np.r_[0, np.cumsum(o["ns"])]; return m, o
def path(r, i):
    s = slice(r["so"][i], r["so"][i + 1]); c = [np.cumsum(np.r_[r[n][r["a"][i]], (r[b][s] + 32768) % 65536 - 32768]) for n, b in (("nx", "bx"), ("ny", "by"))]; e = r["b"][i]; return np.vstack([np.stack(c, 1), [r["nx"][e], r["ny"][e]]]) / 65535
def test_road_file():
    m, r = roads(); assert m["nodes"] > 50000 and 0 <= min(r["a"].min(), r["b"].min()) and max(r["a"].max(), r["b"].max()) < m["nodes"] and r["name"].max() < len(m["names"]) and r["ns"].min() >= 0 and r["so"][-1] == m["bends"] and (r["len"] > 0).all() and 3 <= r["mph"].min() and (r["mph"] < 12).mean() < .001 and r["mph"].max() <= 75
def test_meeting_points_stay_dry():
    """Nowhere we send people may flood at 58 ft on our own map, or sit behind a levee."""
    m, _ = roads(); A, R, F = flood(); H, W = R.shape; x0, y0, x1, y1 = meta()["merc"]; RR = 20037508.342789244; assert len(m["places"]) >= 15
    for p in m["places"]:
        lon, lat = (p["lon"], p["lat"]) if isinstance(p, dict) else p[2:4]; X = lon / 180 * RR; Y = np.log(np.tan(np.pi / 4 + np.radians(lat) / 2)) * RR / np.pi; i, j = int((X - x0) / (x1 - x0) * W), int((y1 - Y) / (y1 - y0) * H)
        if 0 <= i < W and 0 <= j < H: assert min(A[j, i], R[j, i]) == NONE and not F[j, i] & 1, p
def test_roads_close_as_the_river_rises():
    m, r = roads(); q = m["q"]; n = [int((r["shut"] <= l * q).sum()) for l in (30, 45, 50, 55, 58)]; print("   road pieces under water at 30/45/50/55/58 ft:", n); assert n == sorted(n) and n[0] < 200 and n[-2] > 500 and n[-1] < .2 * m["edges"]
def test_roads_agree_with_the_flood_map():
    """Middle of every closing road piece must sit on or beside land the flood map covers at that level."""
    m, r = roads(); A, R, F = flood(); lv = np.minimum(A, R); w, s, e, n = m["box"]; x0, y0, x1, y1 = meta()["merc"]; H, W = R.shape; k = np.flatnonzero(r["shut"] < NONE); ok = 0; RR = 20037508.342789244; k = k[:: max(1, len(k) // 800)]
    for i in k:
        p = path(r, i); t = np.linspace(0, len(p) - 1, 80); p = np.stack([np.interp(t, range(len(p)), p[:, c]) for c in (0, 1)], 1)
        lon, lat = w + p[:, 0] * (e - w), s + p[:, 1] * (n - s); X = lon / 180 * RR; Y = np.log(np.tan(np.pi / 4 + np.radians(lat) / 2)) * RR / np.pi
        a, b = ((X - x0) / (x1 - x0) * W).astype(int), ((y1 - Y) / (y1 - y0) * H).astype(int); z = (a >= 1) & (b >= 1) & (a < W - 1) & (b < H - 1); ok += any(lv[c - 1:c + 2, d - 1:d + 2].min() <= r["shut"][i] for c, d in zip(b[z], a[z]))
    print(f"   {ok} of {len(k)} agree"); assert ok >= .99 * len(k)

# ---------- facts shown on the site ----------
def test_training_facts_match_the_models():
    """software.json is what the page prints, so any score it shares with a model's own report must be the same."""
    sw = js(D / "software.json"); assert sw["river"]["rows"] > 5000 and sw["map"]["images"] == 9 and abs(sw["map"]["threshold"] - js(P / "metrics.json")["threshold"]) < 1e-6, "run facts.py"
    def same(a, b, at):
        if isinstance(a, dict) and isinstance(b, dict): [same(a[k], b[k], f"{at}.{k}") for k in a.keys() & b.keys()]
        else: assert a == b, f"{at}: page says {a}, model says {b}; run facts.py"
    for key, f in (("chance", "chance.json"), ("water", "water_metrics.json"), ("usgs", "usgs_metrics.json")):
        assert (P / f).exists(), f
        if key in sw: same(sw[key], js(P / f), key)
        else: print(f"   note: software.json has no '{key}' facts")
def test_chance_model_is_calibrated():
    c = js(P / "chance.json"); assert c["brier"] < .7 * c["brier_base"]; assert all(abs(b["said"] - b["happened"]) < .08 for b in c["bins"] if b["n"] > 500), c["bins"]

# ---------- nothing private ----------
def test_nothing_private_ships():
    files = [ROOT / "README.md", *(p for d in ("web", "docs", "pipeline") for p in (ROOT / d).rglob("*") if p.is_file() and "__pycache__" not in p.parts)]
    bad = [f"{p.relative_to(ROOT)}: {w}" for p in files for b in [p.read_bytes().lower()] for w in ("gmail", ".docx") if w.encode() in b or p.name.lower().endswith(".docx")]; assert not bad, bad
    r = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True); assert r.returncode or not [f for f in r.stdout.splitlines() if f.lower().endswith(".docx") or f.startswith("data/raw/")]

if __name__ == "__main__":
    bad = []; T = [(n, t) for n, t in list(globals().items()) if n.startswith("test_")]
    for n, t in T:
        try: t(); print("ok  ", n)
        except Exception as e: bad.append(n); print("FAIL", n, "-", f"{type(e).__name__} {e}".strip()[:300])
    print(f"\n{len(T) - len(bad)} of {len(T)} passed" + (f". Failed: {', '.join(bad)}" if bad else "")); sys.exit(bool(bad))
