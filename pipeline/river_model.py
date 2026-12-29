"""Weather -> river level. Predicts the Richmond stage 1-7 days ahead from basin rain and upstream gauges.

Average of a ridge model (can go beyond past levels) and XGBoost (learns non-linear runoff).
Both predict the change from today's level. Every test year is predicted by models that never saw it.
"""
import json, sys
import numpy as np, xgboost as xgb
from river_data import GAUGES, POINTS, history, archived_forecasts, RAW
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
LEADS = range(1, 8); GR = list(POINTS); QS = list(GAUGES)
P = dict(max_depth=4, eta=.06, subsample=.7, colsample_bytree=.6, min_child_weight=15, reg_lambda=8, tree_method="hist", nthread=2, seed=0)

def fill(a):
    a = a.copy(); i = np.arange(len(a)); k = np.isfinite(a); a[~k] = np.interp(i[~k], i[k], a[k]); return a
def msum(x, n): c = np.r_[0, np.cumsum(x)]; i = np.arange(len(x)) + 1; return c[i] - c[np.maximum(i - n, 0)]

def now_features(h):
    """Everything known on the forecast day. Row t uses data through day t only."""
    st = fill(h["stage"]); f = [st] + [np.r_[np.zeros(d), st[d:] - st[:-d]] for d in (1, 2)]
    for q in QS:
        l = np.log1p(fill(h[f"q_{q}"])); f += [l, np.r_[0, np.diff(l)]]
    f.append(np.sqrt(sum(fill(h[f"q_{q}"]) for q in ("hempstead", "navasota"))))
    for g in GR: f += [msum(h[f"r_{g}"], n) for n in (1, 3, 7, 14, 45)]
    return np.stack(f, 1), st

def with_rain(base, fut, L):
    """fut[g][t, d] = rain on day t+d. Adds total so far, last 2 days, and rain x soil wetness."""
    f = []
    for j, g in enumerate(GR):
        c = fut[g][:, 1:L + 1]; f += [c.sum(1), c[:, :max(1, L - 1)].sum(1), c.sum(1) * np.sqrt(base[:, -5 * len(GR) + 5 * j + 3])]
    return np.c_[base, np.stack(f, 1)]

def groups():
    """Plain name for each input column, in the order now_features and with_rain build them."""
    lv, up, wet, rain = "Richmond's level now and lately", "River flow upstream", "Rain that already fell", "Rain in the forecast"
    return [lv] * 3 + sum([[lv if q == "richmond" else up] * 2 for q in QS], []) + [up] + [wet] * (5 * len(GR)) + [rain] * (3 * len(GR))

def observed_future(h):
    o = {}
    for g in GR:
        r = h[f"r_{g}"]; a = np.full((len(r), 8), np.nan)
        for d in range(1, 8): a[:-d, d] = r[d:]
        o[g] = a
    return o

class Model:
    def fit(s, X, y, w):
        s.m, s.s = X.mean(0), X.std(0) + 1e-6; Z = np.c_[(X - s.m) / s.s, np.ones(len(X))]; A = Z * w[:, None]
        s.b = np.linalg.solve(A.T @ Z + 60 * np.eye(Z.shape[1]), A.T @ y); s.x = xgb.train(P, xgb.DMatrix(X, y, weight=w), 220); return s
    def predict(s, X): return .5 * (np.c_[np.clip((X - s.m) / s.s, -8, 8), np.ones(len(X))] @ s.b) + .5 * s.x.predict(xgb.DMatrix(X))

    def explain(s, X):
        """Feet each kind of input adds to the predicted change (row 0). Ridge terms plus XGBoost SHAP values; they sum to predict()."""
        c = s.x.predict(xgb.DMatrix(X[:1]), pred_contribs=True)[0]; r = np.clip((X[0] - s.m) / s.s, -8, 8) * s.b[:-1]
        o = {"start": .5 * float(s.b[-1] + c[-1])}
        for n, v in zip(groups(), .5 * (r + c[:-1])): o[n] = o.get(n, 0) + float(v)
        return o

def data(h, L, base, st, fut):
    X = with_rain(base, fut, L); y = np.r_[st[L:] - st[:-L], np.full(L, np.nan)]; k = np.isfinite(y) & np.isfinite(X).all(1); k[:45] = False
    return X, y, k
def weights(st, L): return 1 + 3 * (np.r_[st[L:], st[-L:]] > 30)

if __name__ == "__main__":
    import concurrent.futures as cf
    h = history(); base, st = now_features(h); fut = observed_future(h); yr = np.array([int(d[:4]) for d in h["days"]]); n = len(st)
    folds = [(2008, 2014, 2020), (2009, 2015, 2021), (2010, 2016, 2022), (2011, 2017, 2023), (2012, 2018, 2024), (2013, 2019, 2025)]
    af = archived_forecasts(); off = {d: i for i, d in enumerate(h["days"])}[str(af["days"][0])]
    real = {g: np.full((n, 8), np.nan) for g in GR}
    for g in GR:
        for d in range(1, 8):
            v = af[g][:, d]; real[g][off - d:off - d + len(v), d] = v
    def job(a):
        L, fo = a; X, y, k = data(h, L, base, st, fut); te = np.isin(yr, fo); near = np.isin(yr, fo)
        for s in range(1, 9): near |= np.r_[near[s:], np.zeros(s, bool)]  # no training targets that fall inside a test year
        m = Model().fit(X[k & ~near], y[k & ~near], weights(st, L)[k & ~near]); p = np.full(n, np.nan); i = k & te; p[i] = m.predict(X[i]) + st[i]
        q = np.full(n, np.nan); XR = with_rain(base, real, L); j = i & np.isfinite(XR).all(1)
        if j.any(): q[j] = m.predict(XR[j]) + st[j]
        return L, p, q
    PR, RE = {L: np.full(n, np.nan) for L in LEADS}, {L: np.full(n, np.nan) for L in LEADS}
    with cf.ThreadPoolExecutor(6) as ex:
        for L, p, q in ex.map(job, [(L, f) for L in LEADS for f in folds]):
            PR[L] = np.where(np.isfinite(p), p, PR[L]); RE[L] = np.where(np.isfinite(q), q, RE[L])
    rep = {}
    for L in LEADS:
        act = np.r_[st[L:], np.full(L, np.nan)]; mae = lambda a, k: float(np.abs(a - act)[k].mean()); hi = np.isfinite(PR[L]) & (act >= 35); ok = np.isfinite(PR[L]) & np.isfinite(act)
        r = np.isfinite(RE[L]) & np.isfinite(act); rh = r & (act >= 30)
        rep[L] = dict(mae=mae(PR[L], ok), high_mae=mae(PR[L], hi), high_persist=mae(st, hi), real_mae=mae(RE[L], r), real_high_mae=mae(RE[L], rh), real_high_persist=mae(st, rh), real_high_days=int(rh.sum()))
        e = (act - RE[L]); lv = RE[L]; rep[L]["band"] = [[float(x) for x in np.quantile(e[r & ((lv >= 20) == c)], [.1, .9])] for c in (False, True)]
        print(f"day {L}: all {rep[L]['mae']:.2f} ft | high water {rep[L]['high_mae']:.2f} (no-change guess {rep[L]['high_persist']:.2f}) | REAL forecasts 2024-25, high {rep[L]['real_high_mae']:.2f} (no-change {rep[L]['real_high_persist']:.2f}, n={rh.sum()})")
    ix = {d: i for i, d in enumerate(h["days"])}
    for ev, a, b in (("Harvey", "2017-08-24", "2017-09-03"), ("May 2024", "2024-05-02", "2024-05-13")):
        print(ev); 
        for i in range(ix[a], ix[b], 2): print("  issued", h["days"][i], f"river {st[i]:.1f}", "pred d1-7", np.round([PR[L][i] for L in LEADS], 1), "actual", np.round(st[i + 1:i + 8], 1), *( ["real-fc", np.round([RE[L][i] for L in LEADS], 1)] if np.isfinite(RE[1][i]) else []))
    np.savez(RAW / "river_cv.npz", **{f"p{L}": PR[L] for L in LEADS}, **{f"r{L}": RE[L] for L in LEADS})
    (ROOT / "pipeline" / "river_metrics.json").write_text(json.dumps(rep, indent=1))
