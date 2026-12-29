"""XGBoost correction to the terrain baseline, always tested on floods it never saw."""
import json, sys
import numpy as np, xgboost as xgb
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from grid import *
from labels import h, w, agg
from terrain import river_line

FEATURES = ["margin", "own_margin", "stage", "barrier", "dist", "slope", "relief", "tree", "built", "wetland"]
# More water can never make a cell less likely to flood, so the slider always behaves sensibly.
MONO = (1, 1, 1, 0, 0, 0, 0, 0, 0, 0)
PARAMS = dict(objective="binary:logistic", max_depth=5, eta=0.08, subsample=0.7, colsample_bytree=0.8, min_child_weight=30,
              reg_lambda=5, tree_method="hist", monotone_constraints=MONO, nthread=8, seed=0)
ROUNDS = 200

g = np.load(RAW / "grid30.npz"); c = np.load(RAW / "cover.npz"); L = np.load(RAW / "labels.npz")

def static():
    f = RAW / "static.npz"
    if f.exists() and f.stat().st_mtime > (RAW / "grid30.npz").stat().st_mtime: return dict(np.load(f))
    z = agg(np.load(RAW / "terrain.npz")["z"])
    line = river_line(); s = np.arange(0, line.length, 100.0)
    xy = np.array([line.interpolate(d).coords[0] for d in s])
    if xy[0, 0] > xy[-1, 0]: xy = xy[::-1]
    yy, xx = np.mgrid[0:h, 0:w]
    _, j = cKDTree(xy).query(np.c_[X0 + (xx.ravel() + .5) * 30, Y1 - (yy.ravel() + .5) * 30], workers=-1)
    gy, gx = np.gradient(z)
    o = dict(river_km=(j * .1).reshape(h, w).astype("f4"), slope=np.hypot(gx, gy).astype("f4"), relief=(z - nd.uniform_filter(z, 21)).astype("f4"))
    np.savez(f, **o); return o
st = static()

def X(stage, k):
    r, o = np.clip(g["reach"][k], 0, 80), g["own"][k]
    return np.c_[stage - r, stage - o, np.full(r.shape, stage), np.clip(r - o, -5, 40), g["dist"][k], st["slope"][k],
                 st["relief"][k], c["tree"][k], c["built"][k], c["wetland"][k]].astype("f4")
seen = {d: g["dom"] & (L[d] != 255) for d in FLOODS}
D = {d: (X(FLOODS[d][1], seen[d]), (L[d][seen[d]] == 1)) for d in FLOODS}
base = {d: (g["reach"][seen[d]] <= FLOODS[d][1]) for d in FLOODS}

def fit(days):
    w = np.concatenate([np.full(len(D[d][1]), 1 / len(D[d][1]), "f4") for d in days]); w /= w.mean()  # every image counts the same
    return xgb.train(PARAMS, xgb.DMatrix(np.vstack([D[d][0] for d in days]), np.concatenate([D[d][1] for d in days]), weight=w, feature_names=FEATURES), ROUNDS)
def pred(m, d): return m.predict(xgb.DMatrix(D[d][0], feature_names=FEATURES))
def score(p, y):
    tp, fp, fn = int((p & y).sum()), int((p & ~y).sum()), int((~p & y).sum())
    return dict(precision=tp / max(tp + fp, 1), recall=tp / max(tp + fn, 1), iou=tp / max(tp + fp + fn, 1), tp=tp, fp=fp, fn=fn)

def heldout(event):
    """Train without `event`; pick the cut-off using only the training floods (each predicted by a model that skipped it)."""
    tr = [d for d in FLOODS if FLOODS[d][0] != event]; ps, ys = [], []
    for e in sorted({FLOODS[d][0] for d in tr}):
        m = fit([d for d in tr if FLOODS[d][0] != e])
        for d in tr:
            if FLOODS[d][0] == e: ps.append(pred(m, d)); ys.append(D[d][1])
    p, y = np.concatenate(ps), np.concatenate(ys); T = np.arange(.05, .8, .025)
    t = float(T[np.argmax([score(p >= q, y)["iou"] for q in T])])
    return fit(tr), t

if __name__ == "__main__":
    rep = {}
    for e in sorted({v[0] for v in FLOODS.values()}):
        m, t = heldout(e); days = [d for d in FLOODS if FLOODS[d][0] == e]
        for d in days:
            rep[d] = dict(event=e, stage=FLOODS[d][1], threshold=t, seen=int(seen[d].sum()), wet=int(D[d][1].sum()), baseline=score(base[d], D[d][1]), ai=score(pred(m, d) >= t, D[d][1]))
            b, a = rep[d]["baseline"], rep[d]["ai"]
            print(f"{d} {FLOODS[d][1]:5} t={t:.2f} base P={b['precision']:.2f} R={b['recall']:.2f} IoU={b['iou']:.2f} | AI P={a['precision']:.2f} R={a['recall']:.2f} IoU={a['iou']:.2f}", flush=True)
        if e == "2017":
            m.save_model(ROOT / "pipeline" / "model.json"); gain = m.get_score(importance_type="total_gain"); s = sum(gain.values())
            imp = {k: round(v / s, 3) for k, v in sorted(gain.items(), key=lambda q: -q[1])}; print(imp); th = t
    for n in ("baseline", "ai"):
        q = [sum(r[n][k] for r in rep.values()) for k in ("tp", "fp", "fn")]; print(n, "pooled IoU", round(q[0] / sum(q), 3))
    (ROOT / "pipeline" / "metrics.json").write_text(json.dumps(dict(threshold=th, importance=imp, passes=rep), indent=1))
