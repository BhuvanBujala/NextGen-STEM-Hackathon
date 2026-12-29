# FloodGuard

FloodGuard reads the weather forecast, predicts how high the Brazos River will rise at Richmond, Texas over the next seven days, and maps which neighborhoods would be hit hardest.
It works for residents (check an address) and emergency planners (rank neighborhoods by people, vulnerability, depth or street water).

It is a student research prototype, not a warning system. Follow the National Weather Service and Fort Bend County for warnings.

## Run it

```
pip install -r pipeline/requirements-live.txt
python pipeline/serve.py
```

Open http://localhost:8123. The server reruns the forecast every three hours, and open pages load the new one by themselves. It needs internet access for weather, river data, the basemap and address search.

The `web/` folder is static files, so any static host also works. `.github/workflows/forecast.yml` runs the same forecast every three hours and publishes to GitHub Pages. GitHub may start scheduled runs late, and pauses them after 60 days without repository activity. On a web host such as Railway, run `serve.py` with `HOST=0.0.0.0`.

## How it works

1. **Read the weather.** Every three hours, `pipeline/forecast.py` pulls rain forecasts for 14 points across the Brazos basin from Open-Meteo, plus seven USGS river gauges. Rain far upstream matters most, because it takes days to reach Richmond.
2. **Predict the river.** Ridge regression and XGBoost, averaged, predict the Richmond level one to seven days ahead. They learned from 2008 to 2025. The site shows what pushed each prediction up or down, and always puts the National Weather Service forecast beside ours.
3. **Map the water.** "Possible" comes from USGS terrain and FEMA's surveyed flood profile, following water only where it has a path. "Likely" comes from an XGBoost model trained on Sentinel-1 radar images of past floods.
4. **Find street water (experimental).** Low spots in the terrain fill according to forecast rain.
5. **Rank the impact.** Flooded buildings are combined with people per building and the CDC vulnerability index.

**Address alert.** People can opt in for one saved address. The app checks every 15 minutes while it is open and alerts when either river forecast reaches a level that could flood it. The address stays in the browser. There are no push alerts.

`web/adapters.js` holds every outside data source, so a different backend can be plugged in without touching the interface.

## Results

### River forecast

Average miss when the river was at 30 ft or higher in 2024 and 2025. The model never trained on the year being tested, and used only weather forecasts available at the time.

| Days ahead | FloodGuard | Assuming no change |
|---|---|---|
| 1 | 0.6 ft | 1.5 ft |
| 2 | 1.2 ft | 3.2 ft |
| 4 | 3.0 ft | 5.8 ft |
| 7 | 5.1 ft | 8.5 ft |

It did poorly on Harvey, a record flood. Five days ahead it predicted about 26 ft and the river reached 52 ft.

### Flood map

Each flood was scored by a model that never trained on it. Overlap is intersection over union on open land where radar can see water.

| Harvey image (2017) | River level | Baseline overlap | AI overlap | AI found | AI + baseline found |
|---|---|---|---|---|---|
| Aug 28, evening | 49.7 ft | 9% | 15% | 20% | 22% |
| Aug 30 | 53.4 ft | 28% | 37% | 49% | 93% |
| Sept 5 | 42.8 ft | 38% | 49% | 53% | 72% |

The AI had better overlap than the baseline on all 12 images from five floods. Full numbers are in `pipeline/metrics.json`.

## Limits

- Street water is experimental. Marked spots were about five times as likely to look wet to radar on Aug 28, 2017, but they covered only a third of the wet land. Drain capacity is one guess for the whole city, and creeks are not modeled.
- Land behind levees is not modeled for river flooding.
- Radar can't check towns or land under trees, so predictions there are untested.
- Some places flood earlier than the map shows. The Weather Service lists FM 723 at 52 ft and Second St in Richmond at 51 ft; the map shows 57 to 58 ft.
- The satellite "answer key" has errors too. Wet fields and rain ponds can look like river flooding.

## Rebuild the data

`pipeline/download.py` gets most of it. Place names and the vulnerability file (`data/raw/names.json`, `data/raw/svi.json`) are not scripted yet.

```
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt
.venv/Scripts/python pipeline/download.py
.venv/Scripts/python pipeline/terrain.py
.venv/Scripts/python pipeline/labels.py
.venv/Scripts/python pipeline/train.py
.venv/Scripts/python pipeline/river_model.py
.venv/Scripts/python pipeline/export.py
.venv/Scripts/python pipeline/ponding.py
.venv/Scripts/python pipeline/impact.py
.venv/Scripts/python pipeline/forecast.py train
.venv/Scripts/python pipeline/forecast.py
.venv/Scripts/python pipeline/facts.py
.venv/Scripts/python tests/test_data.py
node --test tests/alert.test.mjs
```

## Data sources

Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0), FEMA USA Structures, CDC/ATSDR SVI 2022, USGS (gauge, 3DEP terrain), National Weather Service, FEMA, US Army Corps of Engineers levee database, modified Copernicus Sentinel data via Microsoft Planetary Computer, ESA WorldCover, © OpenStreetMap contributors, OpenFreeMap.
