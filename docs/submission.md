# FloodGuard submission draft

**Live site:** https://bhuvanbujala.github.io/NextGen-STEM-Hackathon/
**Code:** https://github.com/BhuvanBujala/NextGen-STEM-Hackathon

## One line
FloodGuard predicts the Brazos River a week ahead, then shows people in Fort Bend County, Texas how deep the water could get at their address, and the dry way out.

## Problem
When a storm is coming, people in Fort Bend County hear a number: "the river will reach 51 feet." That doesn't tell a family whether their street floods, or how deep. It doesn't tell a planner which neighborhood to check first. During Hurricane Harvey in 2017, the Brazos reached a record 55.19 feet at Richmond.

## What it does
- Predicts the river for seven days, with a range and the chance of reaching each level. It updates every three hours.
- Shows an expected depth, a range and what to do for any address along about 150 km of the Brazos.
- Finds a way out. Every road in the area is marked with the river level that puts it under water, so the route avoids flooded roads and says when to leave.
- Shows planners which neighborhoods, roads and schools the river reaches first.
- Lets anyone raise the river in a live 3D model of the valley.
- Shows its work: what the models read, why they chose each number, and every past flood they caught or missed.

## How we built it
We trained four models:
1. **River forecast.** A blend of ridge regression, XGBoost, neural networks and a soil-and-runoff simulation, trained on 60 years of weather and river records (21,915 days).
2. **Flood chance.** Logistic regression, on the river model's past predictions and what really happened.
3. **Flood map.** XGBoost, on Sentinel-1 radar images of past floods and LiDAR ground heights.
4. **Satellite spotter.** XGBoost, on known water and land, to find water in each new radar pass.

The evacuation router searches 125,010 road pieces in the browser. A scheduled job reads new weather, river and satellite data every three hours and runs the models. The 3D valley was lit in Blender from the same ground heights, and is drawn live with 101,706 building markers. The site is plain JavaScript, MapLibre and Three.js.

## Does it work?
Every model was tested on years, floods or land it had never seen.
- **River.** In 2024 and 2025, using only the weather forecasts available at the time, it was within 2 feet of the real level 99% of the time one day ahead and 95% two days ahead. Seven days ahead it was 78%. The range we show held on 95% or more of days.
- **Past floods.** Given the rain that fell, it warned of all ten floods since 1998 up to three days ahead, and 8 of 10 at five days.
- **Depth.** At 26 water marks USGS surveyed after Harvey, our water level was off by 1.6 feet on average. We never trained on those marks.
- **Area.** Our map found 86% of the land USGS mapped as flooded in Harvey, and 84% of what it marked was on the USGS map. Land the river could reach only along a creek matched just 56% of the time, so the site calls it less certain and leaves it out of the ranking.
- **Chance.** When it said about 60%, it happened 63% of the time.
- **Map AI.** On 12 satellite passes of floods it had never seen, it matched the flooding more closely than terrain alone on 10.

## What it gets wrong
- Five days before Harvey's crest, the river model expected 36 feet, even when given the rain that fell. The river reached 55.
- The flood map sorted 82% of the land correctly in Harvey. It is less exact than the river forecast.
- Its depths tend to be too shallow, so the site shows a range that leans deeper.
- It assumes levees hold.
- Radar can't see water well in towns or under trees, so we can't check the map as closely there.
- Creeks and storm drains can flood when the river doesn't. Our street water layer is experimental.
- It is a student prototype, not an official warning system. The site sends people to the National Weather Service and Fort Bend County.

## What we learned
Our first map covered only the area around Richmond. When we extended it down the river, the map AI got worse on floods it hadn't seen. Radar was showing rain-soaked farm fields, and the AI was learning them as river flooding. We left those fields out, retrained, and tested again.

## What's next
Storm drain data from the city and county, creek flooding, and a review with local emergency managers.

---

# Demo script (about 2 minutes)

| Time | Show | Say |
|---|---|---|
| 0:00 | First page, raise the river to Harvey | "This is the Brazos River valley in Fort Bend County, Texas. When a storm is coming, you hear a number, like 51 feet. But will your street flood?" |
| 0:15 | Continue as guest | "FloodGuard opens on a public school near the river, so you can try it right away." |
| 0:25 | Flood map, raise the river | "It shows how deep the water could get there, and which roads and neighborhoods go under first." |
| 0:45 | Get out | "Then it finds a way out. Every road knows the river level that floods it, so the route stays dry, and it tells you when to leave." |
| 1:05 | How it works | "Every three hours, it reads weather, nine river gauges and satellite passes. Four models turn that into a forecast." |
| 1:20 | Accuracy charts | "On real forecasts, it was within 2 feet 95% of the time two days ahead. We tested it on years it had never seen." |
| 1:35 | The limits | "Harvey is still hard. Five days out it expected 36 feet, and the river reached 55. We show that too." |
| 1:50 | First page | "FloodGuard doesn't replace official warnings. It helps people understand them sooner, and get out in time." |
