# FloodGuard

FloodGuard predicts how high the Brazos River will get over the next seven days, shows how deep the water could be at an address in Fort Bend County, Texas, and says what to do next.

**Live site:** https://bhuvanbujala.github.io/NextGen-STEM-Hackathon/

It is for two groups. Residents can check an address. Emergency planners can rank neighborhoods by people, vulnerability, depth or street water.

> FloodGuard is a student research prototype. It is not an official warning system, and no agency has reviewed or approved it. For warnings and evacuation orders, follow the [National Weather Service](https://water.noaa.gov/gauges/rmot2) and [Fort Bend County](https://www.fbcoem.org/). In danger, call 911.

## What you can do

- **Click the map or type an address.** You get an expected depth, a range, how likely it is this week, and next steps.
- **Follow the whole river.** The map covers about 150 km of the Brazos through Fort Bend County, from Simonton to Thompsons.
- **Watch the valley fill in 3D.** The 3D view is its own page, `valley.html`, made for a second screen. The river rises from 8 ft to Harvey's level around real neighborhoods and levees.
- **See recent satellite images.** Color photos, radar with water marked, and a weather satellite picture, each with the time it was taken.
- **See how the AI works.** What it read, why it predicted each level, how it was trained, and how often it is wrong.
- **Watch one address.** While the page is open, it checks every 15 minutes and alerts you if either river forecast could flood that spot. The address stays in your browser. There are no push alerts.

## Run it

```
pip install -r pipeline/requirements-live.txt
python pipeline/serve.py
```

Open http://localhost:8123. It needs internet access for weather, river data, the base map and address search.

## How it updates

`.github/workflows/forecast.yml` runs every three hours. It reads new weather and river data, runs the trained models, checks for a new satellite pass, and publishes the site to GitHub Pages. Open pages load the new forecast by themselves. `serve.py` does the same job on your own computer.

If the river gauge is down or its reading is over 12 hours old, the last forecast stays up and the page shows its age. GitHub may start scheduled runs late, and pauses them after 60 days without repository activity.

There is no chatbot and no paid AI service. The models are ours and run inside that job.

## The four models

| Model | Question it answers | Learned from | Tested on |
|---|---|---|---|
| River forecast | How high will the river get? | 6,527 days of rain, flow and river level, 2008 to 2025 | 2024 and 2025, with the weather forecasts available at the time |
| Flood chance | How likely is each level this week? | 6,523 past forecasts and what happened | Each year left out in turn |
| Flood map | Where is flooding likely at each level? | Radar images of past floods, plus terrain | Each flood left out in turn |
| Satellite spotter | Where is there water right now? | 590,904 points of known water and land in 9 radar images | Land it never saw |

The three-hour updates give the models new data. They don't retrain them. We retrain when there is a new flood to learn from.

The map also shows **possible** flooding, which doesn't use AI. It comes from ground height and FEMA's flood profile, and follows water only where it has a path. Depth comes from the same data.

## Results

**River level.** Average miss in 2024 and 2025 when the river was at 30 ft or more.

| Days ahead | FloodGuard | Assuming no change |
|---|---|---|
| 1 | 0.6 ft | 1.5 ft |
| 2 | 1.2 ft | 3.2 ft |
| 4 | 3.0 ft | 5.8 ft |
| 7 | 5.1 ft | 8.5 ft |

**Flood chance.** When the model said about 60%, it happened 60% of the time. When it said about 5%, it happened 5% of the time.

**Water depth.** After Harvey, USGS surveyed water marks on the ground. We never trained on them. At 26 marks along our stretch, our water level was off by 1.6 ft on average, and by 8.2 ft at worst. Our map found 86% of the land USGS mapped as flooded, and 84% of what it marked was on the USGS map. Land the river could reach only along a creek matched just 56% of the time, so the site calls it less certain and leaves it out of the ranking. Our depths tended to be too shallow, so the site shows a range that leans deeper.

**Flood map AI.** In 10 of 12 satellite passes the model had never seen, it matched the flooding more closely than terrain alone. Pooled overlap was 37%, against 32% for terrain alone. Rain-soaked fields can look like river flooding to radar, so wet land more than 5 ft above what the river could reach is left out of training and scoring.

**Satellite spotter.** It found 95% of open water on land it never saw. 97% of what it marked was water.

## Limits

- **Extreme floods.** Five days before Harvey, the river model expected about 26 ft. The river reached 52 ft that day.
- **Levees.** We assume they hold, and don't model a failure.
- **Single buildings.** Each map square is about 30 m wide. Your floor may be higher or lower than the ground around it.
- **Towns and trees.** Radar can't see water well there, so we can't check the map as closely.
- **Creeks and storm drains.** They can flood when the Brazos doesn't. The street water layer is experimental: in one check, it found only 12% of the wet land radar saw.
- **Below flood level.** The map AI is weakest when the river is only a little high. It did worse than terrain alone on two passes, at 41 and 43 ft.
- **The 3D view.** Heights are stretched 20 times so the low valley shows. Houses are markers, not true sizes.

## Rebuild it

This downloads several gigabytes and needs a computer with about 16 GB of free memory. The 3D view also needs [Blender](https://www.blender.org/).

Two inputs are fetched separately. The river history comes from running `river_model.py`. The Harvey survey files go in `data/raw/usgs_harvey/`, from the [USGS data release](https://doi.org/10.5066/F7VH5N3N) (Brazos River: `Brazos_upper.zip`, `Brazos_lower.zip`, `Depth_Brazos_upper.zip`).

```
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt

# river model
.venv/Scripts/python pipeline/river_model.py
.venv/Scripts/python pipeline/forecast.py train

# flood map
.venv/Scripts/python pipeline/download.py
.venv/Scripts/python pipeline/places.py
.venv/Scripts/python pipeline/terrain.py
.venv/Scripts/python pipeline/labels.py
.venv/Scripts/python pipeline/train.py
.venv/Scripts/python pipeline/usgs_check.py prep upper
.venv/Scripts/python pipeline/usgs_check.py
.venv/Scripts/python pipeline/export.py
.venv/Scripts/python pipeline/ponding.py
.venv/Scripts/python pipeline/impact.py

# 3D valley film (needs Blender and ffmpeg): 240 frames, then the town labels, then the video
.venv/Scripts/python pipeline/scene.py
blender --background --python pipeline/render.py -- 1920 40 anim 0 240 1
blender --background --python pipeline/render.py -- 1920 1 anim 0 1 1 labels
.venv/Scripts/python pipeline/scene.py film

# flood chance, satellite spotter, site facts, first forecast
.venv/Scripts/python pipeline/chance.py
.venv/Scripts/python pipeline/satellite.py train
.venv/Scripts/python pipeline/facts.py
.venv/Scripts/python pipeline/satellite.py
.venv/Scripts/python pipeline/forecast.py
```

## Test it

```
.venv/Scripts/python tests/test_data.py
node --test tests/alert.test.mjs tests/report.test.mjs
```

`web/adapters.js` holds the outside data sources, so another backend can be plugged in without touching the interface.

## Data sources

Weather from [Open-Meteo](https://open-meteo.com/) (CC BY 4.0). River levels from USGS and the National Weather Service. Terrain from USGS 3DEP. Flood profile from FEMA. Levees from the US Army Corps of Engineers. Harvey water marks from [USGS](https://doi.org/10.5066/F7VH5N3N). Modified Copernicus Sentinel data via Microsoft Planetary Computer. Weather satellite images from NOAA GOES-East via NASA GIBS. Land cover from ESA WorldCover. Buildings from FEMA USA Structures. Vulnerability from CDC/ATSDR SVI 2022. Roads, places and base map © OpenStreetMap contributors, via OpenFreeMap. Address search by Nominatim.
