"""Flood-chance model: how likely is the river to reach level X in the next seven days?

Logistic regression on the river model's own past predictions (each made by a model that never saw that year),
so it learns how wrong those forecasts tend to be. Checked by leaving out one year at a time.
"""
import json
import numpy as np
from river_data import RAW
from river_model import LEADS, ROOT, fill, history
LV = np.arange(12, 57, 1.0)

def F(peak, now, x):
    """peak = highest predicted level, now = level today, x = level of interest."""
    peak, now, x = np.broadcast_arrays(peak, now, x); d = peak - x; s = 1 + np.maximum(peak - now, 0) * .15 + np.maximum(peak, x) * .04  # misses grow with rise and with river height
    return np.stack([np.ones_like(d), d / s, np.maximum(d, 0) / s, np.maximum(peak - now, 0) / 10, (x - now) / 10], -1)
def fit(X, y, w, n=40):
    b = np.zeros(X.shape[1])
    for _ in range(n):
        p = 1 / (1 + np.exp(-np.clip(X @ b, -30, 30))); g = X.T @ (w * (p - y)) + .5 * b; H = (X * (w * p * (1 - p))[:, None]).T @ X + .5 * np.eye(len(b)); b -= np.linalg.solve(H, g)
    return b
pr = lambda X, b: 1 / (1 + np.exp(-np.clip(X @ b, -30, 30)))

if __name__ == "__main__":
    h = history(); cv = np.load(RAW / "river_cv.npz"); st = fill(h["stage"]); n = len(st); yr = np.array([int(d[:4]) for d in h["days"]])
    P = np.stack([cv[f"p{L}"] for L in LEADS], 1); A = np.stack([np.r_[st[L:], np.full(L, np.nan)] for L in LEADS], 1); k = np.isfinite(P).all(1) & np.isfinite(A).all(1)
    pk, ac, now, yy = P[k].max(1), A[k].max(1), st[k], yr[k]
    X = F(pk[:, None], now[:, None], LV[None]); Y = (ac[:, None] >= LV) & (now[:, None] < LV); use = now[:, None] < LV  # only levels not already reached
    b = fit(X[use], Y[use].astype(float), np.ones(use.sum())); cvp = np.full(Y.shape, np.nan)
    for y in np.unique(yy): t = yy != y; u = use & t[:, None]; cvp[~t] = pr(X[~t], fit(X[u], Y[u].astype(float), np.ones(u.sum())))
    q, o = cvp[use], Y[use].astype(float); rep = dict(days=int(k.sum()), brier=float(((q - o) ** 2).mean()), brier_base=float(((o.mean() - o) ** 2).mean()), bins=[])
    for a, c in zip([0, .02, .1, .3, .5, .7, .9], [.02, .1, .3, .5, .7, .9, 1.01]):
        m = (q >= a) & (q < c); rep["bins"].append(dict(lo=a, hi=min(c, 1), said=round(float(q[m].mean()), 3), happened=round(float(o[m].mean()), 3), n=int(m.sum())))
    j = list(LV).index(45); m = use[:, j]; rep["flood_days"] = int(Y[m, j].sum()); al = cvp[m, j] >= .3; ev = Y[m, j]
    rep["flood45"] = dict(caught=int((al & ev).sum()), missed=int((~al & ev).sum()), false=int((al & ~ev).sum()), quiet=int((~al & ~ev).sum()))
    rep["b"] = [round(float(v), 5) for v in b]; (ROOT / "pipeline" / "chance.json").write_text(json.dumps(rep, indent=1)); print(json.dumps(rep, indent=0))
