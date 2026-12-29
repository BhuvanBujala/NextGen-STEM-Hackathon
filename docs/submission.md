# FloodGuard submission draft

**Live site:** https://bhuvanbujala.github.io/NextGen-STEM-Hackathon/
**Code:** https://github.com/BhuvanBujala/NextGen-STEM-Hackathon

## One line
FloodGuard predicts the Brazos River a week ahead, then shows people in Fort Bend County, Texas how deep the water could get at their address and what to do next.

## Problem
When a storm is coming, people in Fort Bend County hear a number: "the river will reach 51 feet." That doesn't tell a family whether their street floods, or how deep. It doesn't tell a planner which neighborhood to check first. During Hurricane Harvey in 2017, the Brazos reached a record 55.19 feet at Richmond.

## What it does
- Gives an expected depth, a range and next steps for any address or spot on the map.
- Covers about 150 km of the Brazos, from Simonton to Thompsons.
- Predicts the river for seven days, with the chance of reaching each level. It updates every three hours.
- Ranks neighborhoods by people reached, vulnerability, depth and street water.
- Shows the valley filling up in 3D, on its own page for a second screen.
- Shows recent satellite images, and marks the water in them.
- Shows its work: what the AI read, why it chose each number, how it was trained and how often it is wrong.
- Alerts one saved address while the site is open.

## How we built it
We trained four models:
1. **River forecast.** Ridge regression and XGBoost, on 6,527 days of rain, flow and river records.
2. **Flood chance.** Logistic regression, on 6,523 past forecasts and what really happened.
3. **Flood map.** XGBoost, on Sentinel-1 radar images of past floods and LiDAR ground heights.
4. **Satellite spotter.** XGBoost, on known water and land, to find water in each new radar pass.

A scheduled job reads new weather, river and satellite data every three hours and runs the models. There is no chatbot and no paid AI service. The 3D valley was made in Blender from the same ground heights and water levels, with 101,594 buildings. The site is plain JavaScript and MapLibre.

## Does it work?
Every model was tested on years, floods or land it had never seen.
- **River.** In 2024 and 2025, when the river was at 30 feet or more, it missed by 1.2 feet on average two days ahead. Assuming no change missed by 3.2 feet.
- **Depth.** At 26 water marks USGS surveyed after Harvey, our water level was off by 1.6 feet on average. We never trained on those marks.
- **Area.** Our map found 86% of the land USGS mapped as flooded in Harvey, and 84% of what it marked was on the USGS map. Land the river could reach only along a creek matched just 56% of the time, so the site calls it less certain and leaves it out of the ranking.
- **Chance.** When it said about 60%, it happened 60% of the time.
- **Map AI.** On 12 satellite passes of floods it had never seen, it matched the flooding more closely than terrain alone on 10.

## What it gets wrong
- Five days before Harvey, the river model expected about 26 feet. The river reached 52 that day.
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
| 0:00 | 3D view, playing | "This is the Brazos River valley in Fort Bend County, Texas. When a storm is coming, you hear a number, like 51 feet. But will your street flood?" |
| 0:12 | 3D view at 55 ft | "This is what 55 feet looks like, about where Harvey peaked. These dry islands are neighborhoods behind levees." |
| 0:28 | Type an address | "Type an address, and FloodGuard shows how deep the water could get, and what to do." Use a public place, not your home. |
| 0:45 | Click a neighborhood in the ranking | "Planners see which neighborhoods would be hit hardest: how many people, how deep, and who may need help first." |
| 0:58 | How the AI works, first two lists | "Every three hours, it reads weather, seven river gauges and new satellite passes. Four models turn that into a forecast." |
| 1:12 | Pick a day in the forecast | "Here is why it chose that number." |
| 1:22 | The Brazos from space | "This is the latest satellite pass. The AI marks the water it finds." |
| 1:32 | How often are they right? | "We tested it on floods it had never seen. Against 26 water marks from Harvey, our water level was off by 1.6 feet on average." |
| 1:44 | When not to trust it | "It also expected 26 feet five days before Harvey, when the river reached 52. We show that too." |
| 1:54 | Top of the page | "FloodGuard doesn't replace official warnings. It helps people understand them sooner." |
