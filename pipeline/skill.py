"""Second stage of training: blend the four votes, set the 95% range, train the flood-chance model, and score everything.

Works only on predictions for years each model never saw (river_members.npz). Writes river_metrics.json, chance.json,
blend.json and web/data/skill.json. Scores use days with a measured river height (October 1998 on), not estimated ones.
"""
import datetime as dt, json
import numpy as np
from scipy.optimize import nnls
from chance import F, LV, fit, pr
from river_data import RAW
from river_model import FOLDS, LEADS, MEMBERS, ROOT, ahead, mix, share
OUT = ROOT / "web" / "data"; PIPE = ROOT / "pipeline"; FLOOD, WARN = 45, 44  # a forecast within 1 ft of flood level counts as a warning

def weigh(V, y, now):
    s = share(np.maximum(np.median(V, 1), now)); o = []
    for w in (1 - s, s):
        A = V * w[:, None] ** .5; lam = 30 * w.sum() ** .5; b = nnls(np.r_[A, np.full((1, 4), lam)], np.r_[y * w ** .5, lam])[0]; o.append(b / b.sum())
    return np.array(o)
def nse(p, a): return 1 - ((p - a) ** 2).sum() / ((a - a.mean()) ** 2).sum()
def kge(p, a): r = np.corrcoef(p, a)[0, 1]; return 1 - np.sqrt((r - 1) ** 2 + (p.std() / a.std() - 1) ** 2 + (p.mean() / a.mean() - 1) ** 2)
def auc(s, y): o = np.argsort(np.argsort(s, kind="stable"), kind="stable") + 1; n = y.sum(); return float((o[y].sum() - n * (n + 1) / 2) / (n * (~y).sum()))
r3 = lambda v, n=3: None if v is None or not np.isfinite(v) else round(float(v), n)

def main():
    Z = np.load(RAW / "river_members.npz"); st, days, meas = Z["st"], Z["days"], Z["measured"]; n = len(st); yr = np.array([int(d[:4]) for d in days]); fo = yr % FOLDS
    B, PB, RB, WT = {}, {}, {}, {}
    for L in LEADS:
        V, a = Z[f"m{L}"], ahead(st, L); k = np.isfinite(V).all(1) & np.isfinite(a); p = np.full(n, np.nan)
        for f in range(FOLDS): t = k & (fo != f); q = k & (fo == f); p[q] = mix(V[q], st[q], weigh(V[t], a[t], st[t]))
        B[L] = p; WT[L] = weigh(V[k], a[k], st[k]); q = Z[f"q{L}"]; j = np.isfinite(q).all(1); r = np.full(n, np.nan); r[j] = mix(q[j], st[j], WT[L]); RB[L] = r
    Y = np.stack([ahead(st, L) for L in LEADS], 1); P = np.stack([B[L] for L in LEADS], 1); R = np.stack([RB[L] for L in LEADS], 1); OK = np.stack([ahead(meas.astype(float), L) == 1 for L in LEADS], 1) & meas[:, None] & np.isfinite(P) & np.isfinite(Y)
    # ---- 95% range: how wide must it be, by how high the river is headed and how fast it is changing
    met, lead = {}, []
    def edges(p, now): return np.digitize(np.maximum(p, now), [15, 25, 35]) * 2 + (np.abs(p - now) > 2)
    cover, width = [], []
    for i, L in enumerate(LEADS):
        k = OK[:, i]; p, a, now = P[k, i], Y[k, i], st[k]; e = a - p; g = edges(p, now); f = fo[k]; lo, hi = np.zeros(len(p)), np.zeros(len(p)); T = []
        for c in range(8):
            m = g == c; T.append([r3(x, 2) for x in np.quantile(e[m], [.025, .975])] if m.sum() > 40 else None)
            for q in range(FOLDS):
                t = m & (f != q); u = m & (f == q)
                if t.sum() > 40: lo[u], hi[u] = np.quantile(e[t], [.025, .975])
                else: t = f != q; lo[u], hi[u] = np.quantile(e[t & (p > 20)], [.025, .975])
        for c in range(8): T[c] = T[c] or T[max(0, c - 2)] or T[c - 1]
        # With real weather forecasts, high water several days out is harder than with known rain: widen the range to what 2024-25 showed
        rk = np.isfinite(R[:, i]) & OK[:, i]; re, rg, ra = (Y[:, i] - R[:, i])[rk], edges(R[rk, i], st[rk]), Y[rk, i]; m = (rg >= 4) | (ra >= 30)
        if m.sum() > 20:
            a_, b_ = np.quantile(re[m], [.025, .975])
            for c in range(4, 8): T[c] = [r3(min(T[c][0], a_), 2), r3(max(T[c][1], b_), 2)]
            for c in (1, 3): T[c] = [T[c][0], r3(max(T[c][1], np.quantile(re[(rg == c)], .975) if (rg == c).sum() > 20 else 0), 2)]
        bl = np.array(T)[rg]; rc = (re >= np.minimum(bl[:, 0], 0)) & (re <= np.maximum(bl[:, 1], 0))
        cover.append(r3(((e >= lo) & (e <= hi)).mean())); width.append(r3(np.mean(hi - lo), 1)); V = Z[f"m{L}"][k]; h = a >= 30; b = a - now; rh = rk & (Y[:, i] >= 30); err = np.abs(e)
        boot = [np.mean(err[np.isin(f * 0 + yr[k], s)]) for s in (np.random.default_rng(j).choice(np.unique(yr[k]), len(np.unique(yr[k]))) for j in range(200))]
        lead.append(dict(lead=L, n=int(k.sum()), mae=r3(err.mean(), 2), ci=[r3(x, 2) for x in np.quantile(boot, [.025, .975])], rmse=r3(np.sqrt((e ** 2).mean()), 2), nse=r3(nse(p, a)), kge=r3(kge(p, a)), within1=r3((err <= 1).mean()), within2=r3((err <= 2).mean()), persist=dict(mae=r3(np.abs(b).mean(), 2), nse=r3(nse(now, a)), within2=r3((np.abs(b) <= 2).mean())),
            high=dict(n=int(h.sum()), mae=r3(err[h].mean(), 2), within2=r3((err[h] <= 2).mean()), persist_mae=r3(np.abs(b[h]).mean(), 2)), real=dict(n=int(rh.sum()), mae=r3(np.abs(R[:, i] - Y[:, i])[rh].mean(), 2), persist_mae=r3(np.abs(st - Y[:, i])[rh].mean(), 2), nse=r3(nse(R[rk, i], Y[rk, i])), within2=r3((np.abs(R[:, i] - Y[:, i])[rk] <= 2).mean()), days=int(rk.sum()), within1=r3((np.abs(R[:, i] - Y[:, i])[rk] <= 1).mean()), cover=r3(rc.mean()), cover_high=r3(rc[ra >= 30].mean())),
            members={m: r3(np.abs(V[:, j] - a)[h].mean(), 2) for j, m in enumerate(MEMBERS)}, blend={m: r3(WT[L][1][j], 2) for j, m in enumerate(MEMBERS)}))
        met[L] = dict(band=T, mae=lead[-1]["mae"], high_mae=lead[-1]["high"]["mae"], high_persist=lead[-1]["high"]["persist_mae"], real_mae=r3(np.abs(R[:, i] - Y[:, i])[rk].mean(), 2), real_high_mae=lead[-1]["real"]["mae"], real_high_persist=lead[-1]["real"]["persist_mae"], real_high_days=int(rh.sum()))
        x = lead[-1]; print(f"day {L}: miss {x['mae']} NSE {x['nse']} within 2 ft {x['within2']:.1%} (no-change {x['persist']['within2']:.1%}) | high {x['high']['mae']} (no-change {x['high']['persist_mae']}) votes {x['members']} blend {x['blend']} | real 2024-25 high {x['real']['mae']} ({x['real']['persist_mae']}) | within 2 ft {x['real']['within2']:.1%} | 95% range covers {cover[-1]:.1%}, real {x['real']['cover']:.1%}, real high {x['real']['cover_high']:.1%}")
    # ---- flood chance, trained on all years, scored on measured ones
    K = np.isfinite(P).all(1) & np.isfinite(Y).all(1); M = K & OK.all(1); pk, ac = P.max(1), Y.max(1); X = F(np.where(K, pk, 0)[:, None], st[:, None], LV[None]); T = (ac[:, None] >= LV) & (st[:, None] < LV); use = (st[:, None] < LV) & K[:, None]
    b = fit(X[use], T[use].astype(float), np.ones(use.sum())); cv = np.full(T.shape, np.nan)
    for q in range(FOLDS): u = use & (fo != q)[:, None]; v = K & (fo == q); cv[v] = pr(X[v], fit(X[u], T[u].astype(float), np.ones(u.sum())))
    um = use & M[:, None]; q, o = cv[um], T[um].astype(float); brier, base = float(((q - o) ** 2).mean()), float(((o.mean() - o) ** 2).mean()); bins = []
    for a, c in zip([0, .02, .1, .3, .5, .7, .9], [.02, .1, .3, .5, .7, .9, 1.01]): m = (q >= a) & (q < c); bins.append(dict(lo=a, hi=min(c, 1), said=r3(q[m].mean()), happened=r3(o[m].mean()), n=int(m.sum())))
    j = list(LV).index(FLOOD); m = um[:, j]; s, ev = cv[m, j], T[m, j]; al = s >= .3; thr = np.quantile(s[~ev], np.linspace(0, 1, 60)); roc = sorted({(r3((s[~ev] >= t).mean(), 4), r3((s[ev] >= t).mean(), 4)) for t in np.r_[thr, 0, 2, np.quantile(s[ev], np.linspace(0, 1, 30))]})
    ch = dict(days=int(M.sum()), brier=brier, brier_base=base, bins=bins, flood_days=int(ev.sum()), flood45=dict(caught=int((al & ev).sum()), missed=int((~al & ev).sum()), false=int((al & ~ev).sum()), quiet=int((~al & ~ev).sum())), b=[round(float(v), 5) for v in b])
    # ---- every flood as an event: was it forecast at each lead time?
    pkday = [int(i) for i in np.flatnonzero((st >= FLOOD) & meas)]; ev_ = []
    for i in pkday:
        if ev_ and i - ev_[-1][-1] <= 15: ev_[-1].append(i)
        else: ev_.append([i])
    E, hits = [], []
    for g in ev_:
        t = max(g, key=lambda i: st[i]); first = g[0]; row = [bool(max((P[d - L, L - 1] for d in range(first - 1, g[-1] + 2) if d < n and np.isfinite(P[d - L, L - 1])), default=0) >= WARN) if first - L > 0 else None for L in LEADS]; hits.append(row)
        w = range(max(8, first - 12), min(n - 1, t + 14)); E.append(dict(name={"2017": "Hurricane Harvey", "2015": "Memorial Day", "2016": "Memorial Day"}.get(str(days[t])[:4], ""), date=str(days[t]), peak=r3(st[t], 1), row=row, days=[str(days[d]) for d in w], actual=[r3(st[d], 1) for d in w], **{f"p{L}": [r3(P[d - L, L - 1], 1) for d in w] for L in LEADS}))
    warned = []
    for i, L in enumerate(LEADS):
        k = OK[:, i] & (st < FLOOD); a, p = Y[k, i] >= FLOOD, P[k, i] >= WARN; warned.append(dict(lead=L, caught=int((a & p).sum()), missed=int((a & ~p).sum()), false=int((~a & p).sum()), quiet=int((~a & ~p).sum())))
    au = [r3(auc(P[OK[:, i] & (st < FLOOD), i], Y[OK[:, i] & (st < FLOOD), i] >= FLOOD), 4) for i in range(7)]
    rng = np.random.default_rng(0); sc = {}
    for L in (1, 3, 7):
        k = np.flatnonzero(OK[:, L - 1]); hi = k[Y[k, L - 1] >= 25]; k = np.r_[rng.choice(k, 500, False), rng.choice(hi, min(500, len(hi)), False)]; sc[str(L)] = [[r3(P[x, L - 1], 1), r3(Y[x, L - 1], 1)] for x in k]
    sw = json.loads((OUT / "software.json").read_text()); my = yr[OK[:, 0]]
    out = dict(made=str(dt.date.today()), river=dict(years=f"{yr[0]} to {yr[-1]}", train_days=int(n), test_days=int(OK[:, 0].sum()), test_years=[int(my.min()), int(my.max())], leads=lead, scatter=sc, events=E), range=dict(target=.95, coverage=cover, width=width),
        flood=dict(level=FLOOD, warn_at=WARN, auc=au, auc_week=r3(auc(s, ev), 4), brier=r3(brier, 4), brier_skill=r3(1 - brier / base), bins=[dict(said=x["said"], happened=x["happened"], n=x["n"]) for x in bins], roc=roc, warned=warned, week=ch["flood45"], events=dict(total=len(E), caught_by_lead=[sum(bool(r[i]) for r in hits) for i in range(7)])),
        map=dict(passes=[dict(date=p["day"], stage=p["stage"], terrain=p["base"], model=p["ai"]) for p in sw["passes"]], usgs=sw["usgs"]), spotter=dict(water_found=sw["water"]["found"], false_alarm=sw["water"]["false_alarm"]))
    (OUT / "skill.json").write_text(json.dumps(out, separators=(",", ":"))); (PIPE / "river_metrics.json").write_text(json.dumps(met, indent=1)); (PIPE / "chance.json").write_text(json.dumps(ch, indent=1)); (PIPE / "blend.json").write_text(json.dumps({L: WT[L].tolist() for L in LEADS})); np.savez(RAW / "river_cv.npz", **{f"p{L}": B[L] for L in LEADS}, **{f"r{L}": RB[L] for L in LEADS})
    f = out["flood"]; print("chance: Brier skill", f["brier_skill"], "AUC", f["auc"], "week", f["auc_week"], ch["flood45"]); print("floods", len(E), "caught by lead", f["events"]["caught_by_lead"], [(e["date"], e["peak"], "".join("x" if x else "." for x in e["row"])) for e in E])
    for x in warned: print(x)
if __name__ == "__main__": main()
