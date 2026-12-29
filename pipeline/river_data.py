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
GAUGES = {"richmond": "08114000", "hempstead": "08111500", "bryan": "08108700", "cameron": "08106500", "highbank": "08098290", "navasota": "08110800", "yegua": "08110000"}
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

def by_group(js, idx):
    js = js if isinstance(js, list) else [js]; out = {}
    for (k, _), j in zip(FLAT, js):
        a = np.zeros(len(idx)); d = j["daily"]
        for t, v in zip(d["time"], d["precipitation_sum"]):
            if t in idx: a[idx[t]] = v or 0
        out.setdefault(k, []).append(a)
    return {k: np.mean(v, 0) for k, v in out.items()}

def rain(url, idx, **kw):
    p = dict(latitude=",".join(str(p[0]) for _, p in FLAT), longitude=",".join(str(p[1]) for _, p in FLAT), daily="precipitation_sum",
             precipitation_unit="inch", timezone="America/Chicago", **kw)
    return by_group(get(url, p), idx)

def gauge(site, param, idx, a, b, stat="00003"):
    o = np.full(len(idx), np.nan)
    j = get("https://waterservices.usgs.gov/nwis/dv/", dict(format="json", sites=site, parameterCd=param, statCd=stat, startDT=a, endDT=b))
    for s in j["value"]["timeSeries"]:
        for v in s["values"]:
            for x in v["value"]:
                if x["dateTime"][:10] in idx and float(x["value"]) > -900: o[idx[x["dateTime"][:10]]] = float(x["value"])
    return o

def history(a="2008-01-01", b="2025-12-31"):
    f = RAW / "river_history.npz"
    if f.exists(): return dict(np.load(f))
    d0, n = dt.date.fromisoformat(a), (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days + 1
    days = [str(d0 + dt.timedelta(i)) for i in range(n)]; idx = {d: i for i, d in enumerate(days)}
    with cf.ThreadPoolExecutor(8) as ex:
        R = ex.submit(rain, "https://archive-api.open-meteo.com/v1/archive", idx, start_date=a, end_date=b)
        G = {k: ex.submit(gauge, s, "00060", idx, a, b) for k, s in GAUGES.items()}
        st = ex.submit(gauge, GAUGES["richmond"], "00065", idx, a, b)
        out = {"days": np.array(days), "stage": st.result()} | {f"q_{k}": v.result() for k, v in G.items()} | {f"r_{k}": v for k, v in R.result().items()}
    np.savez(f, **out); return out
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

if __name__ == "__main__":
    h = history()
    for k, v in h.items():
        if k != "days": print(k, "missing", int(np.isnan(v).sum()), "median", round(float(np.nanmedian(v)), 2), "max", round(float(np.nanmax(v)), 2))
