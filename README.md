# FloodGuard

FloodGuard predicts how high the Brazos River will get over the next seven days, shows how deep the water could be at an address in Fort Bend County, Texas, and finds a dry route out.

**Live site:** https://bhuvanbujala.github.io/NextGen-STEM-Hackathon/

It is for two groups. Residents can check an address. Emergency planners can see which neighborhoods, roads and schools the river would reach first.

> FloodGuard is a student research prototype. It is not an official warning system, and no agency has reviewed or approved it. For warnings and evacuation orders, follow the [National Weather Service](https://water.noaa.gov/gauges/rmot2) and [Fort Bend County](https://www.fbcoem.org/). In danger, call 911.

## What you can do

- **Go straight in as a guest**, or create an account. Accounts are saved only in your own browser, because the site has no server.
- **Click the flood map or type an address.** You get an expected depth, a range, how likely it is this week, and actions for that spot.
- **Evacuate.** The Evacuate page finds a route that avoids every road our map puts under water, says when to leave, and opens the route in Google Maps. Open FEMA shelters come first. When none are open, it offers public buildings that stay dry on our map, and says they are not confirmed shelters.
- **Raise the river in 3D.** The valley is drawn live, so the water follows the slider.
- **See how it works.** What the models read, why they chose each number, how they were tested, and every flood they caught or missed.
- **Watch one address.** While the page is open, it alerts you if either river forecast could flood that spot. There are no push alerts.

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
| River forecast | How high will the river get? | 21,915 days of rain, evaporation and river flow, 1966 to 2025 | 9,317 days from 1998 to 2025, each predicted by models that never saw that year |
| Flood chance | How likely is each level this week? | The river model's own past predictions and what happened | Years left out in turn |
| Flood map | Where is flooding likely at each level? | Radar images of past floods, plus terrain | Each flood left out in turn |
| Satellite spotter | Where is there water right now? | 590,904 points of known water and land in 9 radar images | Land it never saw |

The river forecast blends four methods: ridge regression, gradient-boosted trees (XGBoost), small neural networks, and a soil-and-runoff simulation that can follow record rain. How much each one counts depends on the lead time and on how high the river is.

River height was not recorded daily before October 1998, so earlier heights are estimated from measured flow. Those days are used for training, never for scores.

The three-hour updates give the models new data. They don't retrain them. We retrain when there is a new flood to learn from.

The map also shows **possible** flooding, which doesn't use AI. It comes from ground height and FEMA's flood profile, and follows water only where it has a path. Depth comes from the same data.

## Results

**River level.** Share of days the prediction was within 2 ft, and the average miss when the river was at 30 ft or more. Both use only the weather forecasts available at the time, in 2024 and 2025.

| Days ahead | Within 2 ft | Average miss in high water | Assuming no change, high water |
|---|---|---|---|
| 1 | 99.0% | 0.5 ft | 1.5 ft |
| 2 | 95.4% | 1.2 ft | 3.2 ft |
| 4 | 88.2% | 2.3 ft | 5.8 ft |
| 7 | 77.8% | 5.0 ft | 8.5 ft |

The river is low most of the time, so "within 2 ft" is easier on most days than in a flood. Look at both columns.

**The 95% range.** The range we show held the real level on 95% or more of those days, at every lead time. In high water a week ahead it held 88% of the time.

**Past floods.** Since 1998 the river has passed flood level ten times. Given the rain that fell, the model warned of all ten up to 3 days ahead, 8 of 10 at 5 days, and 4 of 10 at 7 days. A real forecast also has to guess the rain, so expect less.

**Flood chance.** When the model said about 60%, it happened 63% of the time. When it said about 5%, it happened 3% of the time.

**Routes.** No route uses a road that closes within 2 ft above the planned river level. Drive times on nine test routes were within 14% of a standard routing service, usually shorter. Live traffic isn't included.

**Water depth.** After Harvey, USGS surveyed water marks on the ground. We never trained on them. At 26 marks along our stretch, our water level was off by 1.6 ft on average, and by 8.2 ft at worst. Our map found 86% of the land USGS mapped as flooded, and 84% of what it marked was on the USGS map. Land the river could reach only along a creek matched just 56% of the time, so the site calls it less certain and leaves it out of the ranking. Our depths tended to be too shallow, so the site shows a range that leans deeper.

**Flood map AI.** In 10 of 12 satellite passes the model had never seen, it matched the flooding more closely than terrain alone. Pooled overlap was 37%, against 32% for terrain alone. Rain-soaked fields can look like river flooding to radar, so wet land more than 5 ft above what the river could reach is left out of training and scoring.

**Satellite spotter.** It found 95% of open water on land it never saw. 97% of what it marked was water.

## Limits

- **Extreme floods.** Five days before Harvey's crest, the river model expected 36 ft, even when given the rain that fell. The river reached 55.
- **Flood map.** Compared with the USGS map of Harvey, it sorted 82% of the land correctly as flooded or dry.
- **Routes.** They come from map data. They don't know about storm drain flooding, crashes or closures.
- **Levees.** We assume they hold, and don't model a failure.
- **Single buildings.** Each map square is about 30 m wide. Your floor may be higher or lower than the ground around it.
- **Towns and trees.** Radar can't see water well there, so we can't check the map as closely.
- **Creeks and storm drains.** They can flood when the Brazos doesn't. The street water layer is experimental: in one check, it found only 12% of the wet land radar saw.
- **Below flood level.** The map AI is weakest when the river is only a little high. It did worse than terrain alone on two passes, at 41 and 43 ft.
- **The 3D view.** Heights are stretched 20 times so the low valley shows. Houses are markers, not true sizes.

## Rebuild it

This downloads several gigabytes and needs a computer with about 16 GB of free memory. The 3D view also needs [Blender](https://www.blender.org/).

Two inputs are fetched separately. The river history comes from running `long_history.py`, which waits when the weather service limits it. The Harvey survey files go in `data/raw/usgs_harvey/`, from the [USGS data release](https://doi.org/10.5066/F7VH5N3N) (Brazos River: `Brazos_upper.zip`, `Brazos_lower.zip`, `Depth_Brazos_upper.zip`).

```
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt

# river model: 60 years of records, tests on unseen years, scoring and blending, final fit
.venv/Scripts/python pipeline/long_history.py
.venv/Scripts/python pipeline/river_model.py
.venv/Scripts/python pipeline/skill.py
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

# roads and safe places for the Evacuate page (rerun after export.py)
.venv/Scripts/python pipeline/osm.py
.venv/Scripts/python pipeline/roads.py

# live 3D valley (needs Blender)
.venv/Scripts/python pipeline/scene.py
blender --background --python pipeline/render.py -- 3072 160
.venv/Scripts/python pipeline/scene.py pack

# satellite section and its film (needs Blender and ffmpeg)
.venv/Scripts/python pipeline/space.py river
.venv/Scripts/python pipeline/space.py passes
.venv/Scripts/python pipeline/space.py block
blender --background --python pipeline/space.py -- 1120 24 0 192 1
.venv/Scripts/python pipeline/space.py film

# satellite spotter, site facts, first forecast
.venv/Scripts/python pipeline/satellite.py train
.venv/Scripts/python pipeline/facts.py
.venv/Scripts/python pipeline/skill.py
.venv/Scripts/python pipeline/satellite.py
.venv/Scripts/python pipeline/forecast.py
```

## Test it

```
.venv/Scripts/python tests/test_data.py
node --test tests/alert.test.mjs tests/report.test.mjs tests/router.test.mjs
```

`web/adapters.js` holds the outside data sources, so another backend can be plugged in without touching the interface.

## Data sources

Weather from [Open-Meteo](https://open-meteo.com/) (CC BY 4.0). River levels from USGS and the National Weather Service. Terrain from USGS 3DEP. Flood profile from FEMA. Levees from the US Army Corps of Engineers. Harvey water marks from [USGS](https://doi.org/10.5066/F7VH5N3N). Modified Copernicus Sentinel data via Microsoft Planetary Computer. Weather satellite images from NOAA GOES-East via NASA GIBS. Land cover from ESA WorldCover. Buildings from FEMA USA Structures. Vulnerability from CDC/ATSDR SVI 2022. Open shelters from FEMA. Roads, places and base map © OpenStreetMap contributors, via OpenFreeMap. Address search by Nominatim.
