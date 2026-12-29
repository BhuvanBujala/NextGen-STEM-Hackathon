"""Weather -> river level. Predicts the Richmond stage 1-7 days ahead from basin rain and upstream gauges.

Four models vote, and a small non-negative regression decides how much each vote counts at each lead time:
  ridge    straight-line trends, can go beyond past levels
  xgb      boosted trees, learns non-linear runoff
  net      three small neural networks
  runoff   a soil-bucket water balance routed downstream, in flow units, so it can follow record rain
Every test year is predicted by models that never saw it.
"""
import json, sys, time, warnings
import numpy as np, xgboost as xgb
from pathlib import Path
from river_data import GAUGES, POINTS, RAW, archived_forecasts, history, to_stage
ROOT = Path(__file__).resolve().parent.parent
LEADS = range(1, 8); GR = list(POINTS); QS = list(GAUGES); UP = [q for q in QS if q != "richmond"]
P = dict(max_depth=5, eta=.04, subsample=.7, colsample_bytree=.5, min_child_weight=20, reg_lambda=8, tree_method="hist", nthread=2, seed=0)
BUCKET = 7.0; LAGS = [(0, 1), (2, 3), (4, 6), (7, 10)]  # inches of soil storage; days between rain and its arrival
LV, UPS, WET, RAIN = "Richmond's level now and lately", "River flow upstream", "Rain that already fell", "Rain in the forecast"
MEMBERS = ["ridge", "xgb", "net", "runoff"]

def fill(a):
    a = a.copy(); i = np.arange(len(a)); k = np.isfinite(a); a[~k] = np.interp(i[~k], i[k], a[k]); return a
def msum(x, n): c = np.r_[0, np.cumsum(x)]; i = np.arange(len(x)) + 1; return c[i] - c[np.maximum(i - n, 0)]
def lag(x, n): return x if n == 0 else np.r_[np.full(n, x[0]), x[:-n]]

def soak(b, p, e):
    """One day of the soil bucket: wetter ground sheds more rain. Returns new storage and runoff, in inches."""
    w = np.clip(b / BUCKET, 0, 1); r = p * w ** 2; b = b + p - r; over = np.maximum(b - BUCKET, 0); b = np.maximum(np.minimum(b, BUCKET) - e * np.clip(b / BUCKET, 0, 1), 0); return b, r + over
def bucket(p, e, b0=3.0):
    b, B, R = b0, np.zeros(len(p)), np.zeros(len(p))
    for t in range(len(p)): b, R[t] = soak(b, p[t], e[t]); B[t] = b
    return B, R

def now_features(h, start=None):
    """Everything known on the forecast day. Row t uses data through day t only. start: soil storage on the first day, for short live windows."""
    st = fill(h["stage"]); q = {k: fill(h[f"q_{k}"]) for k in QS}; f, g = [], []
    def add(x, c): f.append(x); g.append(c)
    add(st, LV)
    for d in (1, 2, 3): add(st - lag(st, d), LV)
    for k in QS:
        l = np.log1p(q[k]); add(l, LV if k == "richmond" else UPS); add(l - lag(l, 1), LV if k == "richmond" else UPS)
        if k != "richmond": add(lag(l, 2), UPS)
    add(np.sqrt(q["hempstead"] + q["navasota"]), UPS)
    B, R = {}, {}
    for k in GR:
        B[k], R[k] = bucket(h[f"r_{k}"], h[f"e_{k}"], 3.0 if start is None else start[k])
        for n in (1, 3, 7, 14, 45): add(msum(h[f"r_{k}"], n), WET)
        add(B[k], WET); add(msum(R[k], 3), WET); add(msum(R[k], 10), WET)
    doy = np.array([int(d[5:7]) * 30.4 + int(d[8:]) for d in h["days"]]) / 365 * 2 * np.pi; add(np.sin(doy), WET); add(np.cos(doy), WET)
    e = {k: msum(h[f"e_{k}"], 7) / 7 for k in GR}
    return dict(X=np.stack(f, 1), g=g, st=st, q=q, B=B, R=R, e=e)

def with_rain(N, fut, L):
    """fut[k][t, d] = rain on day t+d. Returns inputs for the learners, inputs for the runoff model, and what kind each column is."""
    f, g, F = [], [], {}
    for k in GR:
        c = fut[k][:, 1:L + 1]; b = N["B"][k].copy(); r = np.zeros_like(c)
        for d in range(L): b, r[:, d] = soak(b, c[:, d], N["e"][k])
        F[k] = r; f += [c.sum(1), c[:, :max(1, L - 1)].sum(1), c.max(1), r.sum(1), r[:, :max(1, L - 1)].sum(1)]; g += [RAIN] * 5
    A = np.c_[N["X"], np.stack(f, 1)]; ga = N["g"] + g; H, gh = [N["q"]["richmond"] / 1e3], [LV]
    for k in UP:
        for s in (0, 1, 2): H.append(lag(N["q"][k], s) / 1e3); gh.append(UPS)
    for k in GR:
        for lo, hi in LAGS:
            past = sum((lag(N["R"][k], s - L) for s in range(max(lo, L), hi + 1)), np.zeros(len(A))); nxt = sum((F[k][:, L - s - 1] for s in range(lo, hi + 1) if L - s >= 1), np.zeros(len(A)))
            H += [past, nxt]; gh += [WET, RAIN]
    return A, np.stack(H, 1), ga, gh

def observed_future(h):
    o = {}
    for g in GR:
        r = h[f"r_{g}"]; a = np.full((len(r), 8), np.nan)
        for d in range(1, 8): a[:-d, d] = r[d:]
        o[g] = a
    return o

class Model:
    """fit on rows (A, H), predict the change in river level (ft)."""
    def fit(s, A, H, y, w, st, qy, r):
        from scipy.optimize import nnls
        from sklearn.neural_network import MLPRegressor
        s.r = np.asarray(r); s.m, s.s = A.mean(0), A.std(0) + 1e-6; Z = s.z(A); O = np.c_[Z, np.ones(len(Z))]; W = O * w[:, None]; s.b = np.linalg.solve(W.T @ O + 60 * np.eye(O.shape[1]), W.T @ y)
        s.x = xgb.train(P, xgb.DMatrix(A, y, weight=w), 420); s.hm = H.mean(0)
        v = np.sqrt(w) / (4 + qy) ** .5; s.h = nnls(H * v[:, None], qy * v, maxiter=5000)[0]
        i = np.repeat(np.arange(len(y)), np.where(w > 2, 3, 1)); s.ys = float(y.std()); s.n = []
        for seed in range(3):
            with warnings.catch_warnings():
                warnings.simplefilter("ignore"); m = MLPRegressor(hidden_layer_sizes=(48, 24), activation="tanh", alpha=3., batch_size=256, learning_rate_init=2e-3, max_iter=45, early_stopping=True, n_iter_no_change=8, random_state=seed).fit(np.clip(Z, -5, 5)[i], y[i] / s.ys)
            s.n.append([(a, b) for a, b in zip(m.coefs_, m.intercepts_)])
        s.v = np.full((2, 4), .25); return s
    def z(s, A): return np.clip((A - s.m) / s.s, -8, 8)
    def members(s, A, H):
        """The four votes, one column each. Column 0 of A is today's level, column 0 of H today's flow."""
        Z = s.z(A); o = []
        for net in s.n:
            a = np.clip(Z, -5, 5)
            for j, (c, b) in enumerate(net): a = a @ c + b; a = np.tanh(a) if j < len(net) - 1 else a
            o.append(a[:, 0] * s.ys)
        return np.stack([np.c_[Z, np.ones(len(Z))] @ s.b, s.x.predict(xgb.DMatrix(A)), np.mean(o, 0), to_stage(H @ s.h * 1e3, s.r) - to_stage(H[:, 0] * 1e3, s.r)], 1)
    def predict(s, A, H): return mix(s.members(A, H) + A[:, :1], A[:, 0], s.v) - A[:, 0]
    def explain(s, A, H, ga, gh):
        """Feet each kind of input adds to the predicted change (row 0): exact Shapley values over the four kinds, so they sum to predict()."""
        from itertools import combinations
        from math import factorial
        K = [LV, UPS, WET, RAIN]; ga, gh = np.array(ga), np.array(gh); val = {}
        sets = [c for n in range(5) for c in combinations(K, n)]; a, h = np.repeat(s.m[None], 16, 0), np.repeat(s.hm[None], 16, 0)
        for i, c in enumerate(sets): a[i, np.isin(ga, c)] = A[0, np.isin(ga, c)]; h[i, np.isin(gh, c)] = H[0, np.isin(gh, c)]
        val = dict(zip(sets, s.predict(a, h))); o = {"start": float(val[()])}
        for k in K: o[k] = float(sum(factorial(len(c)) * factorial(3 - len(c)) / 24 * (val[tuple(x for x in K if x in c or x == k)] - val[c]) for c in sets if k not in c))
        return o
    def pack(s): return dict(m=s.m.tolist(), s=s.s.tolist(), b=s.b.tolist(), h=s.h.tolist(), hm=s.hm.tolist(), ys=s.ys, v=np.asarray(s.v).tolist(), r=np.asarray(s.r).tolist(), n=[[(np.round(a, 5).tolist(), np.round(b, 5).tolist()) for a, b in net] for net in s.n], x=s.x.save_raw("json").decode())
    @staticmethod
    def unpack(o):
        s = Model(); s.m, s.s, s.b, s.h, s.hm, s.v, s.r = (np.array(o[k]) for k in ("m", "s", "b", "h", "hm", "v", "r")); s.ys = o["ys"]; s.n = [[(np.array(a), np.array(b)) for a, b in net] for net in o["n"]]
        s.x = xgb.Booster(); s.x.load_model(bytearray(o["x"], "utf-8")); return s

def share(top): return 1 / (1 + np.exp(-(top - 25) / 2.5))  # 0 in ordinary water, 1 in high water
def mix(V, now, W):
    """Blend four predicted levels. W has weights for ordinary and for high water; the higher the river is or may get, the more the second set counts."""
    s = share(np.maximum(np.median(V, 1), now))[:, None]; return (V * ((1 - s) * W[0] + s * W[1])).sum(1)
def monthly(h, N):
    """Usual soil storage in each month: where the live 92-day window starts from."""
    mo = np.array([int(d[5:7]) for d in h["days"]]); return {k: [round(float(N["B"][k][mo == m].mean()), 2) for m in range(1, 13)] for k in GR}

def ahead(x, L): return np.r_[x[L:], np.full(L, np.nan)]
def weights(st, L): return 1 + 3 * (np.r_[st[L:], st[-L:]] > 30)
FOLDS = 6

def state(steps):
    try: (RAW / "train_state.json").write_text(json.dumps(steps))
    except OSError: pass

if __name__ == "__main__":
    import concurrent.futures as cf
    from scipy.optimize import nnls
    t0 = time.time(); h = history(); N = now_features(h); st = N["st"]; fut = observed_future(h); yr = np.array([int(d[:4]) for d in h["days"]]); n = len(st); real_day = h["measured"]
    af = archived_forecasts(); off = {d: i for i, d in enumerate(h["days"])}[str(af["days"][0])]; real = {g: np.full((n, 8), np.nan) for g in GR}
    for g in GR:
        for d in range(1, 8):
            v = af[g][:, d]; real[g][off - d:off - d + len(v), d] = v
    print(f"{n:,} days, {yr[0]} to {yr[-1]}, {N['X'].shape[1]} inputs a day; measured height on {int(real_day.sum()):,}", flush=True)
    done = [0]
    def job(a):
        L, fo = a; A, H, _, _ = with_rain(N, fut, L); y, qy = ahead(st, L) - st, ahead(N["q"]["richmond"], L) / 1e3; k = np.isfinite(y) & np.isfinite(A).all(1); k[:60] = False
        te = yr % FOLDS == fo; near = te.copy()
        for s in range(1, 12): near |= np.r_[near[s:], np.zeros(s, bool)] | np.r_[np.zeros(s, bool), near[:-s]]
        tr = k & ~near; m = Model().fit(A[tr], H[tr], y[tr], weights(st, L)[tr], st[tr], qy[tr], h["rating"]); p = np.full((n, 4), np.nan); i = k & te; p[i] = m.members(A[i], H[i]) + st[i, None]
        q = np.full((n, 4), np.nan); A, H, _, _ = with_rain(N, real, L); j = te & np.isfinite(A).all(1); j[:60] = False
        if j.any(): q[j] = m.members(A[j], H[j]) + st[j, None]
        done[0] += 1; state([["River model tests on unseen years", done[0], 7 * FOLDS]]); print(f"day {L}, test group {fo + 1} of {FOLDS} done, {time.time() - t0:.0f} s", flush=True); return L, p, q
    M, Q = {L: np.full((n, 4), np.nan) for L in LEADS}, {L: np.full((n, 4), np.nan) for L in LEADS}
    with cf.ThreadPoolExecutor(6) as ex:
        for L, p, q in ex.map(job, [(L, f) for L in LEADS for f in range(FOLDS)]): M[L] = np.where(np.isfinite(p), p, M[L]); Q[L] = np.where(np.isfinite(q), q, Q[L])
    np.savez(RAW / "river_members.npz", st=st, days=h["days"], measured=real_day, **{f"m{L}": M[L] for L in LEADS}, **{f"q{L}": Q[L] for L in LEADS}); print(f"saved, {time.time() - t0:.0f} s", flush=True)
