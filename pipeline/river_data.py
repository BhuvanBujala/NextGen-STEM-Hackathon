"""Weather and river history for the whole lower Brazos basin (daily)."""
import concurrent.futures as cf, datetime as dt, json, time
from pathlib import Path
import numpy as np, requests

RAW = Path(__file__).resolve().parent.parent / "data" / "raw"
S = requests.Session(); S.headers["User-Agent"] = "flood-map-research/1.0"
# Rain sampling points, grouped from local to far upstream
POINTS = {"richmond": [(29.58, -95.76), (29.80, -96.05)], "hempstead": [(30.13, -96.19), (30.20, -96.60), (30.35, -95.95)],
          "bryan": [(30.63, -96.54), (30.45, -96.95), (31.00, -96.20)], "little": [(30.85, -96.95), (31.05, -97.40), (30.70, -97.60)],
          "waco": [(31.30, -96.95), (31.55, -97.13), (31.80, -97.60)]}
GAUGES = {"richmond": "08114000", "hempstead": "08111500", "bryan": "08108700", "cameron": "08106500", "highbank": "08098290", "navasota": "08110800", "yegua": "08110000", "waco": "08096500", "easterly": "08110500"}
FLAT = [(k, p) for k, v in POINTS.items() for p in v]

def get(url, params, n=4):
    for i in range(n):
        try:
            r = S.get(url, params=params, timeout=60)
            if r.status_code == 429: raise RuntimeError("rate limited")
            r.raise_for_status(); return r.json()
        except Exception:
            if i == n - 1: raise
            time.sleep(4 * (i + 1))

def by_group(js, idx, var="precipitation_sum"):
    js = js if isinstance(js, list) else [js]; out = {}
    for (k, _), j in zip(FLAT, js):
        a = np.zeros(len(idx)); d = j["daily"]
        for t, v in zip(d["time"], d[var]):
            if t in idx: a[idx[t]] = v or 0
        out.setdefault(k, []).append(a)
    return {k: np.mean(v, 0) for k, v in out.items()}

def rain(url, idx, evap=False, **kw):
    """Daily rain per group, in inches. evap=True also returns how much water the air could take back."""
    E = "et0_fao_evapotranspiration"; js = get(url, dict(latitude=",".join(str(p[0]) for _, p in FLAT), longitude=",".join(str(p[1]) for _, p in FLAT), daily="precipitation_sum" + ("," + E if evap else ""), precipitation_unit="inch", timezone="America/Chicago", **kw))
    if not evap: return by_group(js, idx)
    assert js[0]["daily_units"][E] == "inch", js[0]["daily_units"]; return by_group(js, idx), by_group(js, idx, E)

def gauge(site, param, idx, a, b, stat="00003"):
    o = np.full(len(idx), np.nan)
    j = get("https://waterservices.usgs.gov/nwis/dv/", dict(format="json", sites=site, parameterCd=param, statCd=stat, startDT=a, endDT=b))
    for s in j["value"]["timeSeries"]:
        for v in s["values"]:
            for x in v["value"]:
                if x["dateTime"][:10] in idx and float(x["value"]) > -900: o[idx[x["dateTime"][:10]]] = float(x["value"])
    return o

def rating(q, st, bins=60):
    """Usual river height for each flow, from the years with both measured. Used for the years before height was recorded."""
    k = np.isfinite(q) & np.isfinite(st) & (q > 50); x, y = np.log(q[k]), st[k]; e = np.quantile(x, np.linspace(0, 1, bins + 1)); e = np.unique(np.r_[e, np.linspace(x.max() - 1.2, x.max(), 9)])
    m = [(x[a], y[a]) for a in ((x >= l) & (x <= h) for l, h in zip(e, e[1:])) if a.sum() > 4]; return np.array([a.mean() for a, _ in m]), np.maximum.accumulate([np.median(b) for _, b in m])
def to_stage(q, r):
    x = np.log(np.maximum(q, 50)); a, b = r; hi = (b[-1] - b[-6]) / (a[-1] - a[-6]); return np.interp(x, a, b) + np.maximum(x - a[-1], 0) * hi

def infill(G):
    """Long gaps (a gauge that closed for years) are estimated from the other gauges; short gaps are joined up later."""
    L = {k: np.log1p(v) for k, v in G.items()}; O = {k: v.copy() for k, v in G.items()}
    full = [k for k in G if np.isfinite(G[k]).mean() > .985]; Z = np.stack([np.nan_to_num(np.r_[np.full(s, L[k][0]), L[k][:len(L[k]) - s]], nan=np.nanmedian(L[k])) for k in full for s in (0, 1, 2)] + [np.ones(len(L[full[0]]))], 1)
    for k in G:
        m = ~np.isfinite(G[k])
        if m.mean() < .015: continue
        b = np.linalg.lstsq(Z[~m], L[k][~m], rcond=None)[0]; O[k][m] = np.expm1(np.clip(Z[m] @ b, 0, 13))
    return O

def history():
    """1966 to 2025. Measured river height starts in October 1998; earlier heights come from measured flow."""
    from long_history import CHAIN, D, days
    ds = np.array(days()); G = infill({k: np.load(D / f"q_{k}.npz")["q"] for k in CHAIN}); st = np.load(D / "stage.npz")["mean"]
    W = {}
    for v, s in (("precipitation_sum", "r"), ("et0_fao_evapotranspiration", "e")):
        for g in POINTS: W[f"{s}_{g}"] = np.mean([np.nan_to_num(np.load(D / f"w{i}.npz")[v].astype(float)) for i, (k, _) in enumerate(FLAT) if k == g], 0) 
    r = rating(G["richmond"], st); est = to_stage(G["richmond"], r); measured = np.isfinite(st)
    return {"days": ds, "stage": np.where(measured, st, est), "measured": measured, "rating": np.stack(r)} | {f"q_{k}": v for k, v in G.items()} | W
def archived_forecasts(a="2024-02-01", b="2025-12-31"):
    """Rain as weather models predicted it 1-7 days ahead, so the test does not use hindsight."""
    f = RAW / "rain_forecasts.npz"
    if f.exists(): return dict(np.load(f))
    ks = list(POINTS); lat, lon = zip(*[POINTS[k][0] for k in ks])
    d0, n = dt.date.fromisoformat(a), (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days + 1
    out = {k: np.full((n, 8), np.nan) for k in ks}
    def one(L):
        return L, get("https://previous-runs-api.open-meteo.com/v1/forecast", dict(latitude=",".join(map(str, lat)), longitude=",".join(map(str, lon)),
            hourly=f"precipitation_previous_day{L}", start_date=a, end_date=b, precipitation_unit="inch", timezone="America/Chicago"))
    with cf.ThreadPoolExecutor(4) as ex:
        for L, js in ex.map(one, range(1, 8)):
            for k, j in zip(ks, js):
                v = np.array([np.nan if x is None else x for x in j["hourly"][f"precipitation_previous_day{L}"]], float)
                out[k][:, L] = v[:n * 24].reshape(n, 24).sum(1)
    out["days"] = np.array([str(d0 + dt.timedelta(i)) for i in range(n)])
    np.savez(f, **out); return out
