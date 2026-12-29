"""The automatic job: read the weather and gauges, predict the river, write web/data/forecast.json.

python river_model.py, then skill.py, then: forecast.py train   # fit on all years, save river_model.json
python forecast.py         # every run (needs only numpy, requests, xgboost)
"""
import concurrent.futures as cf, datetime as dt, json, sys
from zoneinfo import ZoneInfo
import numpy as np, xgboost as xgb
import river_data as D, river_model as R
from chance import F as chance_inputs, LV, pr
ROOT = D.RAW.parent.parent; OUT = ROOT / "web" / "data"; MODEL = ROOT / "pipeline" / "river_model.json"; CT = ZoneInfo("America/Chicago")

def train():
    """Fit the four voters on every year and store them with the blend weights that skill.py found on unseen years."""
    from river_data import history
    h = history(); N = R.now_features(h); st = N["st"]; fut = R.observed_future(h); W = json.loads((ROOT / "pipeline" / "blend.json").read_text())
    def one(L):
        A, H, _, _ = R.with_rain(N, fut, L); y, qy = R.ahead(st, L) - st, R.ahead(N["q"]["richmond"], L) / 1e3; k = np.isfinite(y) & np.isfinite(A).all(1); k[:60] = False
        m = R.Model().fit(A[k], H[k], y[k], R.weights(st, L)[k], st[k], qy[k], h["rating"]); m.v = np.array(W[str(L)]); print("fitted day", L, flush=True); return str(L), m.pack()
    with cf.ThreadPoolExecutor(4) as ex: o = dict(ex.map(one, R.LEADS))
    MODEL.write_text(json.dumps(dict(soil=R.monthly(h, N), leads=o), separators=(",", ":"))); print("saved", MODEL.stat().st_size // 1024, "KB")

def band(L, v, now):
    """Range that held the real level 95% of the time on unseen years, for this kind of day."""
    lo, hi = json.loads((ROOT / "pipeline" / "river_metrics.json").read_text())[str(L)]["band"][int(np.digitize(max(v, now), [15, 25, 35]) * 2 + (abs(v - now) > 2))]; return min(lo, 0), max(hi, 0)

def chances(peak, now):
    """Calibrated chance that the river reaches each level within seven days."""
    b = np.array(json.loads((ROOT / "pipeline" / "chance.json").read_text())["b"]); p = np.where(LV <= now, 1, pr(chance_inputs(peak, now, LV), b))
    return [[int(l), round(float(v), 3)] for l, v in zip(LV, np.minimum.accumulate(p))]

def official():
    try: return [x["primary"] for x in D.get("https://api.water.noaa.gov/nwps/v1/gauges/RMOT2/stageflow/forecast", {})["data"] if x["primary"] > -100]
    except Exception as e: print("no official forecast", repr(e)[:80]); return []

def checks(s, stage, out, base, M, gauges, nws):
    """Automatic safety checks. They are published with the forecast, passed or not."""
    m = R.Model.unpack(M["1"]); z = np.abs((base[-1] - m.m[:base.shape[1]]) / m.s[:base.shape[1]]); odd = int((z > 8).sum()); lv = [stage] + [d["level"] for d in out]; jump = max(abs(b - a) for a, b in zip(lv, lv[1:])); top = max(lv[1:])
    c = [dict(name="All river gauges reported", ok=gauges == len(D.GAUGES), text=f"{gauges} of {len(D.GAUGES)} sent a reading in the last two days"),
         dict(name="Forecast is physically possible", ok=0 <= min(lv) and max(lv) < 65 and jump < 25, text=f"Biggest one-day change is {jump:.1f} ft"),
         dict(name="Conditions look like its training", ok=odd == 0, text="All readings are within the range it learned from" if not odd else f"{odd} readings are far outside what it learned from")]
    if nws: c.append(dict(name="Agrees with the Weather Service", ok=abs(max(nws) - top) < 3, text=f"Peaks are {abs(max(nws) - top):.1f} ft apart"))
    else: c.append(dict(name="Agrees with the Weather Service", ok=False, text="Their forecast didn't load, so we couldn't compare"))
    return c

def live():
    now = dt.datetime.now(CT); today = now.date(); n = 93; days = [str(today - dt.timedelta(n - 1 - i)) for i in range(n + 7)]; idx = {d: i for i, d in enumerate(days)}
    rn, ev = D.rain("https://api.open-meteo.com/v1/forecast", idx, evap=True, past_days=92, forecast_days=8)
    h = {f"r_{g}": v[:n] for g, v in rn.items()} | {f"e_{g}": v[:n] for g, v in ev.items()} | {"days": np.array(days[:n])}
    with cf.ThreadPoolExecutor(4) as ex:  # USGS can take over 10 s per request, so ask for everything at once
        iv = ex.submit(D.get, "https://waterservices.usgs.gov/nwis/iv/", dict(format="json", sites=",".join(D.GAUGES.values()), parameterCd="00060,00065", period="P2D"))
        daily = {q: ex.submit(D.gauge, s, "00060", idx, days[0], days[n - 1]) for q, s in D.GAUGES.items()}; past = ex.submit(D.gauge, D.GAUGES["richmond"], "00065", idx, days[0], days[n - 1])
        for q, a in daily.items(): h[f"q_{q}"] = a.result()[:n]
        iv, s = iv.result(), past.result()[:n]
    names = {s: q for q, s in D.GAUGES.items()}; stage = when = None; fresh = set()
    for t in iv["value"]["timeSeries"]:
        q, v = names[t["sourceInfo"]["siteCode"][0]["value"]], [x for x in t["values"][0]["value"] if float(x["value"]) > -900]
        if not v: continue
        fresh.add(q)
        if t["variable"]["variableCode"][0]["value"] == "00060": h[f"q_{q}"][-1] = float(v[-1]["value"])
        elif q == "richmond": stage, when = float(v[-1]["value"]), v[-1]["dateTime"]
    for q in D.GAUGES:
        if np.isfinite(h[f"q_{q}"]).sum() < 5: raise SystemExit(f"gauge {q} has no recent data; keeping the last forecast")
    if stage is None: raise SystemExit("no river level at Richmond; keeping the last forecast")
    if now - dt.datetime.fromisoformat(when) > dt.timedelta(hours=12): raise SystemExit("river reading is over 12 hours old; keeping the last forecast")
    s[-1] = stage; h["stage"] = s
    Z = json.loads(MODEL.read_text()); M, mo = Z["leads"], int(days[0][5:7]) - 1; N = R.now_features(h, start={g: v[mo] for g, v in Z["soil"].items()}); base = N["X"]
    fut = {g: np.vstack([np.full((n - 1, 8), np.nan), np.r_[np.nan, rn[g][n:n + 7]][None]]) for g in R.GR}; out = []
    for L in R.LEADS:
        m = R.Model.unpack(M[str(L)]); A, H, ga, gh = R.with_rain(N, fut, L); A, H = A[-1:], H[-1:]; v = float(m.predict(A, H)[0] + stage); lo, hi = band(L, v, stage)
        w = m.explain(A, H, ga, gh); start = w.pop("start"); assert abs(stage + start + sum(w.values()) - v) < .02
        out.append(dict(day=days[n - 1 + L], level=round(v, 1), low=round(max(v + lo, 0), 1), high=round(v + hi, 1), start=round(start, 2), why={k: round(a, 2) for k, a in w.items()}, votes={k: round(float(x) + stage, 1) for k, x in zip(R.MEMBERS, m.members(A, H)[0])}))
    j = D.get("https://api.open-meteo.com/v1/forecast", dict(latitude=29.58, longitude=-95.76, daily="precipitation_sum,precipitation_probability_max", precipitation_unit="inch", timezone="America/Chicago", forecast_days=8))["daily"]
    rain = [dict(day=a, inches=round(b or 0, 2), chance=c) for a, b, c in zip(j["time"], j["precipitation_sum"], j["precipitation_probability_max"])]
    up = float(np.mean([rn[g][n - 1:].sum() for g in R.GR if g != "richmond"]))
    flow = {q: R.fill(h[f"q_{q}"]) for q in D.GAUGES}
    read = dict(rain={g: round(float(rn[g][n:n + 7].sum()), 2) for g in R.GR}, flow={q: [round(float(a[-1])), round(float(a[-4]))] for q, a in flow.items()})
    peak = max(d["level"] for d in out); points = sum(len(p) for p in D.POINTS.values()) if hasattr(D, "POINTS") else 14
    got = [dict(name="Open-Meteo", what=f"Rain at {points} places, past 92 days and next 7", n=points * len(days), time=now.isoformat(timespec="minutes")),
           dict(name="USGS river gauges", what=f"Height and flow at {len(D.GAUGES)} gauges", n=int(sum(np.isfinite(h[f"q_{q}"]).sum() for q in D.GAUGES) + np.isfinite(s).sum()), time=when)]
    OUT.mkdir(parents=True, exist_ok=True); tmp = OUT / "forecast.tmp"
    tmp.write_text(json.dumps(dict(made=now.isoformat(timespec="minutes"), river=dict(level=stage, time=when), days=out, rain=rain, upstream_rain=round(up, 2), read=read, chance=chances(peak, stage), sources=got, checks=checks(s, stage, out, base, M, len(fresh), official())), indent=1)); tmp.replace(OUT / "forecast.json")
    print("river", stage, "forecast", [d["level"] for d in out], "local rain", [r["inches"] for r in rain], "upstream total", round(up, 2))

if __name__ == "__main__": dict(train=train).get(sys.argv[1] if len(sys.argv) > 1 else "", live)()
