"""Checks on the files the web app ships. Run: python tests/test_data.py"""
import json
from pathlib import Path
import numpy as np
from PIL import Image
D = Path(__file__).resolve().parent.parent / "web" / "data"
m = json.loads((D / "meta.json").read_text(encoding="utf-8"))
f = np.array(Image.open(D / "flood.png")); s = np.array(Image.open(D.parent.parent / "pipeline" / "harvey.png"))
W, H = m["size"]; A, R, F = f[..., 0].astype(int), f[..., 1].astype(int), f[..., 2]

def test_shapes(): assert f.shape == s.shape == (H, W, 3)
def test_levee_land_is_never_predicted(): assert ((F & 1) > 0).any() and (A[(F & 1) > 0] == 255).all() and (R[((F & 1) > 0) & ((F & 8) == 0)] == 255).all()
def test_no_predictions_outside_model(): assert (A[(F & 2) == 0] == 255).all() and (R[(F & 2) == 0] == 255).all()
def test_flood_grows_with_level():
    n = [((np.minimum(A, R) <= q * m["q"]).sum()) for q in range(20, 59)]; assert all(b >= a for a, b in zip(n, n[1:])) and n[-1] > 3 * n[0]
def test_satellite_codes(): assert set(np.unique(s)) <= {60, 120, 180}
def test_map_scores_match_report():
    """Recount the Aug 30 Harvey score from the shipped pictures; reprojection shifts it slightly."""
    r = m["passes"]["20170830"]; y = s[..., 1]; p = A <= r["stage"] * m["q"]; tp, fp, fn = (p & (y == 120)).sum(), (p & (y == 60)).sum(), (~p & (y == 120)).sum()
    got = tp / (tp + fp + fn); print(f"   IoU from pictures {got:.3f}, reported {r['ai']['iou']:.3f}"); assert abs(got - r["ai"]["iou"]) < .02
def test_harvey_peak(): assert 55 < max(v for _, v in m["harvey"]) < 55.3
def test_harvey_held_out(): assert {r["event"] for r in m["passes"].values()} == {"2015", "2016", "2017", "2019", "2024"}
A2 = json.loads((D / "areas.json").read_text(encoding="utf-8")); FC = json.loads((D / "forecast.json").read_text())
PD = np.array(Image.open(D / "pond.png"))
def test_pond_picture(): assert PD.shape == (H, W) and (PD < 255).any() and (PD[(F & 8) > 0] == 255).all()
def test_area_tables_grow_and_fit():
    for r in A2["rows"]:
        for k in ("likely", "possible", "blikely", "bpossible", "pond", "bpond"):
            v = r[k]; assert all(b >= a for a, b in zip(v, v[1:])), (r["name"], k); assert v[-1] <= (r["bld"] if k[0] == "b" else r["pop"]) + 1
        assert all(p >= l for p, l in zip(r["possible"], r["likely"])) and len(r["possible"]) == len(A2["river"]) and len(r["pond"]) == len(A2["rain"])
def test_area_names_unique(): assert len({r["name"] for r in A2["rows"]}) == len(A2["rows"]) == len(A2["geo"]["features"])
def test_forecast_shape():
    for f in [FC]:
        assert len(f["days"]) == 7 and len(f["rain"]) == 8 and all(d["low"] <= d["level"] <= d["high"] and 0 <= d["level"] < 75 for d in f["days"]) and all(r["inches"] >= 0 for r in f["rain"])
def test_ai_reasons_add_up():
    """The feet shown for each reason must sum to the prediction."""
    for d in FC["days"]: assert abs(FC["river"]["level"] + d["start"] + sum(d["why"].values()) - d["level"]) < .1, d
def test_river_ai_beats_no_change(): assert all(a < b for a, b in m["river_test"].values())
if __name__ == "__main__":
    for n, t in list(globals().items()):
        if n.startswith("test_"): t(); print("ok", n)
