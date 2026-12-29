# FloodGuard submission draft

## One line
FloodGuard turns the weather forecast into a map of which Richmond, Texas neighborhoods the Brazos River could flood, up to seven days ahead.

## Problem
When a storm is coming, people in Fort Bend County hear a number: "the river will reach 51 feet." That doesn't tell a family whether their street floods, or tell a planner which neighborhood to check first. During Hurricane Harvey in 2017, the Brazos reached a record 55.19 feet at Richmond.

## What it does
- Reads rain forecasts across the Brazos basin and seven river gauges, and predicts Richmond's river level for the next seven days.
- Maps where that water could go.
- Ranks neighborhoods by people reached, vulnerability, depth and street water.
- Lets anyone check an address or drag the river gauge to ask "what if?"
- Shows its work: what the AI read, and what pushed each day's prediction up or down.
- Alerts a saved address while the site is open.

## How we built it
Python, XGBoost and scikit-image for the models. Open-Meteo for weather, USGS and the National Weather Service for the river, Sentinel-1 radar for past floods, FEMA and USGS for terrain and flood elevations. The site is plain JavaScript and MapLibre. The forecast reruns every three hours.

## Does it work?
- In 2024 and 2025, when the river was at 30 feet or higher, the forecast missed by 1.2 feet on average two days ahead. Assuming no change missed by 3.2 feet.
- The map AI beat our terrain-only map on overlap for all 12 satellite images, from five floods. Each was scored by a model that hadn't seen that flood.
- On Aug 30, 2017, our "likely or possible" areas covered 93% of the open land the satellite saw flooded. They also over-warned: 29% of the marked land was flooded.

## What it gets wrong
- It under-called Harvey five days ahead: about 26 feet, when the river reached 52.
- Satellites can't check towns or land under trees, so predictions there are untested.
- Street flooding is experimental.
- It is a research prototype, not a warning system.

## What's next
Storm drain data from the city and county, creek flooding, and a review with local emergency managers.

---

# Demo video script (about 2 minutes)

| Time | Show | Say |
|---|---|---|
| 0:00 | Top of the page | "This is the Brazos River at Richmond, Texas. When a storm is coming, you hear a number, like 51 feet. But will your street flood?" |
| 0:15 | The AI section, forecast chart | "FloodGuard reads the rain forecast across the river basin and predicts the river a week ahead. Today it's calm, and our AI and the Weather Service agree." |
| 0:30 | Drag the river gauge to 55 | "Drag the river up, and you see where the water could go." |
| 0:45 | Ranking, then click a neighborhood | "Planners see which neighborhoods would be hit hardest: how many people, how deep, and who may need help first." |
| 1:00 | Type an address | "Residents can check their own address." Use a public place, not your home. |
| 1:10 | The AI section: pick a day, then the two maps | "Here is why the AI chose that number: upstream flow, rain, and the river itself. A second model learned from radar images of past floods, and marks where water is likely." |
| 1:35 | "How often is it right?" | "We tested it on floods it had never seen. It beat the terrain map on all 12 satellite images. It badly missed how big Harvey would get five days out, and we show that too." |
| 1:50 | Top of the page | "FloodGuard doesn't replace official warnings. It helps people understand them sooner." |
