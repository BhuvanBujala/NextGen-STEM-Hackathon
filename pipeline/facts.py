"""Facts for the software page, read from the trained models so the page cannot drift from the code."""
import datetime as dt, json
import numpy as np, xgboost as xgb
import river_data as D, river_model as R, train as M
from forecast import MODEL, OUT, load

PIPE = D.RAW.parent.parent / "pipeline"; read = lambda n: json.loads((PIPE / n).read_text())

def main():
    h = D.history(); base, st = R.now_features(h); fut = R.observed_future(h); X, y, k = R.data(h, 3, base, st, fut)
    names = R.groups()
    assert len(names) == X.shape[1]
    m = load(json.loads(MODEL.read_text())["3"]); hi = k & (np.r_[st[3:], np.zeros(3)] >= 30)
    c = np.abs(m.x.predict(xgb.DMatrix(X[hi]), pred_contribs=True)[:, :-1]) + np.abs((np.clip((X[hi] - m.m) / m.s, -8, 8)) * m.b[:-1])
    g = {n: float(c[:, [i for i, a in enumerate(names) if a == n]].sum()) for n in dict.fromkeys(names)}; t = sum(g.values())
    met = json.loads((D.RAW.parent.parent / "pipeline" / "metrics.json").read_text())
    b = xgb.Booster(); b.load_model(D.RAW.parent.parent / "pipeline" / "model.json")
    tr = [d for d in M.FLOODS if M.FLOODS[d][0] != "2017"]
    lab = dict(margin="River level minus the level that reaches this spot", own_margin="River level minus ground height", dist="Distance to the river", river_km="Position along the river", slope="Slope", relief="Higher or lower than its surroundings", barrier="Ridges in the way", tree="Tree cover", stage="River level", built="Buildings and pavement", wetland="Wetland")
    day = lambda n: str(dt.date.fromtimestamp((PIPE / n).stat().st_mtime))
    f = dict(trained=dict(river=day("river_model.json"), chance=day("chance.json"), map=day("model.json"), water=day("water_model.json")),
             chance={q: v for q, v in read("chance.json").items() if q != "b"}, water=read("water_metrics.json"), usgs=read("usgs_metrics.json"),
             river=dict(rows=int(k.sum()), features=X.shape[1], years=[int(h["days"][0][:4]), int(h["days"][-1][:4])], drivers=sorted([[n, round(v / t, 3)] for n, v in g.items()], key=lambda a: -a[1])),
             map=dict(rows=int(sum(len(M.D[d][1]) for d in tr)), images=len(tr), features=len(M.FEATURES), trees=b.num_boosted_rounds(), threshold=met["threshold"], floods=sorted({M.FLOODS[d][0] for d in tr}), drivers=[[lab.get(a, a), v] for a, v in list(met["importance"].items())[:6]]),
             passes=[dict(day=d, event=r["event"], stage=r["stage"], base=round(r["baseline"]["iou"], 3), ai=round(r["ai"]["iou"], 3)) for d, r in sorted(met["passes"].items())])
    (OUT / "software.json").write_text(json.dumps(f, indent=1)); print(json.dumps(f, indent=0)[:1800])
if __name__ == "__main__": main()
