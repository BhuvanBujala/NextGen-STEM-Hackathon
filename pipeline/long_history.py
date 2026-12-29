"""Longest usable record for the lower Brazos: Open-Meteo weather (ERA5) and USGS river flow, daily, 1966 on.

Saved point by point so a rate limit only pauses the download. Older gauges fill in before the newer ones opened.
"""
import datetime as dt, json, sys, time
import numpy as np, requests
from river_data import FLAT, RAW, S, gauge, get
A, B = "1966-01-01", "2025-12-31"; D = RAW / "long"; D.mkdir(exist_ok=True)
VARS = ["precipitation_sum", "et0_fao_evapotranspiration", "temperature_2m_mean"]
CHAIN = {"richmond": ["08114000"], "hempstead": ["08111500"], "bryan": ["08108700", "08109000"], "cameron": ["08106500"], "highbank": ["08098290"],
         "navasota": ["08110800", "08111000"], "yegua": ["08110000"], "waco": ["08096500"], "easterly": ["08110500"]}
def days():
    d0 = dt.date.fromisoformat(A); return [str(d0 + dt.timedelta(i)) for i in range((dt.date.fromisoformat(B) - d0).days + 1)]
def weather():
    for i, (k, p) in enumerate(FLAT):
        f = D / f"w{i}.npz"
        if f.exists(): continue
        while True:
            r = S.get("https://archive-api.open-meteo.com/v1/archive", timeout=180, params=dict(latitude=p[0], longitude=p[1], start_date=A, end_date=B,
                daily=",".join(VARS), precipitation_unit="inch", timezone="America/Chicago", models="era5_seamless"))
            if r.status_code == 429: print("waiting:", r.json().get("reason"), flush=True); time.sleep(65 if "inute" in r.text else 900); continue
            r.raise_for_status(); break
        d = r.json()["daily"]; np.savez(f, **{v: np.array([np.nan if x is None else x for x in d[v]], np.float32) for v in VARS}); print("weather", i, k, p, len(d["time"]), flush=True)
def rivers():
    ds = days(); idx = {d: i for i, d in enumerate(ds)}
    for k, sites in CHAIN.items():
        f = D / f"q_{k}.npz"
        if f.exists(): continue
        o = np.full(len(ds), np.nan)
        for s in sites: v = gauge(s, "00060", idx, A, B); o = np.where(np.isfinite(o), o, v)
        np.savez(f, q=o); print("flow", k, "missing", int(np.isnan(o).sum()), flush=True)
    np.savez(D / "stage.npz", mean=gauge("08114000", "00065", idx, A, B), top=gauge("08114000", "00065", idx, A, B, "00001"))
if __name__ == "__main__": rivers(); weather(); print("done")
