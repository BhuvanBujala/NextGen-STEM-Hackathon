/* Turns one map square plus the forecasts into a plain answer: how deep, by when, what to do. No page or network access, so it can be tested alone.
   cell: {status, start: river level that reaches it, likely, own: river level at ground height, rise: local feet per foot at the gauge, creek: true when the only path is a narrow creek} */
export const ft = v => `${(+v).toFixed(1).replace(/\.0$/, "")}\u00a0ft`; // the space keeps number and unit on one line
const HOUR = 36e5, TZ = "America/Chicago", about = v => v < 1 ? "Under 1 ft" : `About ${Math.round(v)} ft`, FRESH = 12, USABLE = 48;
export const HARVEY = 55.19, TOP = 58;

export function depthAt(cell, level) { return cell.status !== "reach" || cell.start == null || level < cell.start ? null : Math.max(0, (level - cell.own) * cell.rise); }
export function chanceOf(level, chance) {
  if (!chance?.length || level == null) return null; const [a, z] = [chance[0], chance.at(-1)]; if (level <= a[0]) return null; if (level >= z[0]) return z[1];
  const i = chance.findIndex(c => c[0] >= level), [l0, p0] = chance[i - 1], [l1, p1] = chance[i]; return p0 + (p1 - p0) * (level - l0) / (l1 - l0);
}
export const percent = p => p < .01 ? "under 1%" : p > .99 ? "over 99%" : `about ${Math.round(p * 100)}%`;
/** "FM 2759" is what the road signs say. */
export const roadName = n => n.replace(/^(?:East |West |North |South )?(?:US|U\.S\.) Highway /, "US ").replace(/^Farm[- ]to[- ]Market (?:Road )?(\d+)(?: Road)?/, "FM $1").replace(/^State Highway /, "SH ");

/** What the map says about this square at one river level. */
export function report({ cell, level, minor = 45, range = [0, 0], chance = null }) {
  const none = (title, text, more = {}) => ({ wet: false, depth: null, low: null, high: null, title, text, levels: [], chance: null, ...more });
  if (cell.status === "outside") return none("Outside our map", "FloodGuard covers the Brazos through Fort Bend County, from Simonton to Thompsons.");
  if (cell.status === "unmodeled") return none("We haven't studied this spot", "It is too far from the Brazos for our river map. Creeks and heavy rain can still flood it.");
  if (cell.status === "water") return none("Open water", "This is the river, a lake or a pond. Click on land nearby.");
  if (cell.status === "levee") return none("Behind a levee", "We assume the levee holds, so we can't give a depth here. If a levee fails, water can rise fast.");
  if (cell.status === "dry" || cell.start == null) return none("Our map doesn't show the river reaching here", `That holds for river levels up to ${TOP} ft, but it is not a promise. Our map misses some places that have flooded, and heavy rain can flood any street.`);
  const at = l => { const d = depthAt(cell, l); return d == null ? { depth: null, low: null, high: null } : { depth: d, low: Math.max(0, d + range[0]), high: d + range[1] }; };
  const now = at(level), wet = now.depth != null, start = Math.max(cell.start, 0);
  const levels = [["Minor", minor], ["Major", 50], ["Harvey", HARVEY], ["Beyond Harvey", TOP]].map(([label, l]) => ({ label, level: l, ...at(l) }));
  const notes = [...(cell.likely ? [] : ["The ground here is low enough to flood, but past floods don't clearly mark it as likely."]), ...(cell.creek ? ["This spot is less certain: water could only get here along a creek, and creeks can also flood on their own."] : [])];
  return { wet, ...now, start, title: wet ? `${about(now.depth)} of water here` : "Dry here at this river level", text: [wet ? `Expect somewhere from ${Math.floor(now.low)} to ${Math.ceil(now.high)} ft, measured from the ground.` : `Water could start reaching this spot when the river is near ${ft(start)}.`, ...notes].join(" "), levels, chance: chanceOf(cell.start, chance) };
}
/** What that much water does to a car. Depths from the National Weather Service: 6 in. to lose the road, 18 in. to be swept away. */
export const carLine = d => d == null ? null : d < .5 ? "Shallow, but don't drive through it: you can't see how deep it gets." : d < 1.5 ? "Deep enough for a car to lose its grip on the road." : "Deep enough to sweep a car away.";

/* ---------- when ---------- */
const parts = d => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", hour: "numeric", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(d)).map(p => [p.type, p.value]));
export const weekday = d => parts(d).weekday;
/** "Thursday evening", or "this evening" when it is today. */
export function when(d, at = Date.now()) {
  const p = parts(d), n = parts(at), h = +p.hour % 24, k = h < 5 ? "early" : h < 12 ? "morning" : h < 17 ? "afternoon" : h < 21 ? "evening" : "night", same = p.year + p.month + p.day === n.year + n.month + n.day;
  return same ? k === "night" ? "tonight" : k === "early" ? "early this morning" : `this ${k}` : k === "early" ? `early ${p.weekday}` : `${p.weekday} ${k}`;
}
/** First time each forecast reaches a level. The Weather Service gives hours; ours gives days, so we count from the night before to stay early. */
export function crossing(level, { ours, official }) {
  const o = [], i = official?.findIndex(x => x.level >= level) ?? -1, d = ours?.find(x => x.level >= level);
  if (i === 0) o.push({ by: "official", time: +new Date(official[0].time) });
  if (i > 0) { const a = official[i - 1], b = official[i], t0 = +new Date(a.time), t1 = +new Date(b.time); o.push({ by: "official", time: t0 + (t1 - t0) * (level - a.level) / (b.level - a.level) }); }
  if (d) o.push({ by: "ours", time: +new Date(`${d.day}T03:00:00Z`), day: d.day });
  if (!o.length) return null; const f = o.reduce((a, b) => b.time < a.time ? b : a); return { ...f, by: o.length === 2 ? "both" : f.by };
}
export function nextUpdate(made, at = Date.now()) {
  const h = (+new Date(made) + 3 * HOUR - at) / HOUR; return !(h > -9) ? null : h < .25 ? "New forecast due any minute." : h < 1 ? "Next forecast in under an hour." : `Next forecast in about ${Math.round(h)} ${Math.round(h) === 1 ? "hour" : "hours"}.`;
}
/** One plain answer for a spot: do I need to act, and by when?
    model: {days:[{day, level, high}], made, rain:[{day, inches}]} or null. official: [{time, level}]. road: {name, level} = first main road to flood nearby, or null.
    exit: river level where the last dry way out closes (router.js lastWay), or null when not known or never.
    tone: danger (act now or by a deadline), watch, calm, unknown. */
export function situation({ cell, now = null, model = null, official = [], chance = null, minor = 45, road = null, exit = null, at = Date.now() }) {
  const age = model ? (at - new Date(model.made)) / HOUR : Infinity, ours = age <= USABLE && model.days?.length ? model.days : null, fresh = !!ours && age <= FRESH, off = official?.length ? official : null;
  const reach = cell.status === "reach" && cell.start != null, need = reach ? Math.max(cell.start, 20) : minor, peak = Math.max(now ?? 0, ...(ours ?? []).map(d => d.level), ...(off ?? []).map(o => o.level)), next = fresh ? nextUpdate(model.made, at) : null;
  const say = (tone, state, title, text, more = {}) => ({ tone, state, title, text, need, peak: peak || null, leaveBy: null, next, ...more }), who = { both: "Both forecasts expect", ours: "Our forecast expects", official: "The National Weather Service expects" };
  if (["outside", "water", "unmodeled"].includes(cell.status)) { const r = report({ cell, level: 0 }); return say("unknown", "unmapped", r.title, r.text, { next: null }); }
  const wet = fresh && model.rain?.find(r => r.inches >= 3), street = wet && `${+(+wet.inches).toFixed(1)} in. of rain is forecast that day.`, wetTitle = wet && `Watch for street flooding ${weekday(`${wet.day}T18:00:00Z`)}`;
  const cross = crossing(need, { ours, official: off }), limited = `${fresh ? "" : ours ? ` Our own forecast is ${Math.round(age)} hours old.` : " Our own forecast isn't loading."}${off ? "" : " The official forecast isn't loading, so check water.noaa.gov."}`;
  const out = exit != null && exit < need ? exit : null, shut = out && crossing(out, { ours, official: off });
  if (out && now != null && now >= out && !(reach && now >= need)) return say("danger", "cut", "Leave now, by a dry road", `The Brazos is at ${ft(now)}. Our map keeps a dry way out only up to ${ft(out)}, so water may already be on your roads. If every road out is wet, stay high and call 911.${limited}`, { leaveBy: at });
  if (shut && !(reach && cross)) return say("danger", "leave", shut.time - at <= FRESH * HOUR ? "Leave now" : `You have until about ${when(shut.time, at)}`, `The last dry road out could close by then. ${who[shut.by]} the Brazos to pass ${ft(out)}.${reach ? "" : " Water may not reach this spot itself, but you could be cut off."}${limited}`, { leaveBy: shut.time });
  if (!reach) {
    const lev = cell.status === "levee", wall = lev ? "This spot is behind a levee. We assume it holds, but if a levee fails water can rise fast." : `Our map doesn't show the river reaching here up to ${TOP} ft, but that is not a promise.`;
    if (now != null && now >= need) return say("watch", "near", lev ? "The Brazos is flooding. Be ready to leave" : "The Brazos is flooding nearby", `${wall} Roads around you may be closed.${limited}`);
    if (cross) return say("watch", "near", lev ? `Be ready to leave: flood level forecast ${when(cross.time, at)}` : `River flooding forecast nearby from ${when(cross.time, at)}`, `${wall} Roads around you could close.${limited}`);
    if (!fresh && !off) return say("unknown", "unknown", "We can't check this week's river right now", `This is not an all clear. ${wall} Check water.noaa.gov.`);
    if (wet) return say("watch", "rain", wetTitle, `${street} The river itself should stay below flood level. ${wall}${limited}`);
    return say("calm", "clear", clearTitle(fresh, off), `The river is forecast to peak at ${ft(peak)}, and it floods at ${ft(minor)}. ${wall}${limited}`);
  }
  if (now != null && now >= need) return say("danger", "now", "Water could already be here", `The Brazos is at ${ft(now)}, and it can reach this spot from ${ft(need)}. If your road is dry, leave now. If water is on the road, don't drive: go to the highest floor, not a closed attic, and call 911.${limited}`, { late: true });
  const first = road && road.level < need ? road : null;
  if (first && now != null && now >= first.level && cross) return say("danger", "cut", "Leave now, by a dry road", `${first.name} nearby may already be under water, and the river is forecast to reach this spot ${when(cross.time, at)}. If every road out is wet, stay high and call 911.${limited}`, { leaveBy: at });
  if (cross) {
    const rc = first && crossing(first.level, { ours, official: off }), by = Math.min(cross.time, rc?.time ?? Infinity, shut?.time ?? Infinity), soon = by - at <= FRESH * HOUR, early = ours?.find(d => (d.high ?? d.level) >= need), sooner = early && cross.day && early.day < cross.day;
    return say("danger", "leave", soon ? "Leave now" : `You have until about ${when(by, at)}`, `${who[cross.by]} the Brazos to reach ${ft(need)}, where water can get to this spot, by ${cross.by === "official" ? when(cross.time, at) : weekday(cross.day ? `${cross.day}T18:00:00Z` : cross.time)}.${shut && shut.time < cross.time ? ` The last dry road out could close first, once the river passes ${ft(out)}.` : rc && rc.time < cross.time ? ` ${first.name} nearby can flood first, from ${ft(first.level)}.` : ""}${sooner ? ` Water could get here as early as ${weekday(`${early.day}T18:00:00Z`)}.` : ""}${soon ? "" : " Forecasts days ahead can be off by several feet, so earlier is better."}${limited}`, { leaveBy: by });
  }
  if (!fresh && !off) return say("unknown", "unknown", "We can't check this week's river right now", `This is not an all clear. Water can reach this spot from ${ft(need)}. Check water.noaa.gov.`);
  const high = Math.max(0, ...(ours ?? []).map(d => d.high ?? d.level)), p = chanceOf(need, chance);
  if (high >= need || p >= .05) return say("watch", "watch", "Get ready. The river could come close", `The forecast peaks at ${ft(peak)}, but it could run ${high >= need ? `as high as ${ft(high)}` : "higher"}. Water can reach this spot from ${ft(need)}. Pack, fill the tank and check back today.${limited}`);
  if (first && now != null && now >= first.level) return say("watch", "roads", "Roads near here may be closed", `The Brazos is at ${ft(now)}, high enough to reach ${first.name}. Water can reach this spot from ${ft(need)}, and neither the river nor the forecast is there.${limited}`);
  if (wet) return say("watch", "rain", wetTitle, `${street} The river itself should stay ${ft(need - peak)} below the level that reaches this spot.${limited}`);
  return say("calm", "clear", clearTitle(fresh, off), `The river is forecast to peak at ${ft(peak)}. It would have to rise ${ft(need - peak)} more to reach this spot.${limited}`);
}
const clearTitle = (fresh, off) => fresh && off ? "No action needed this week" : `No river flooding forecast here through ${fresh ? "this week" : weekday(off.at(-1).time)}`.replace("through this week", "this week");

/* ---------- around the spot ---------- */
const MI = 69.05, dist = (a, b) => Math.hypot((a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180), a.lat - b.lat) * MI;
/** Main roads near a spot, the first to flood on top. level: river level where water could first be on the road. */
export function roadsNear(roads, spot, q = 4, { miles = 3, count = 4, none = 255 } = {}) {
  const seen = new Set(); return roads.map(r => ({ name: roadName(r.name), level: Math.min(r.likely, r.possible) / q, miles: dist(spot, r), lon: r.lon, lat: r.lat })).filter(r => r.level < none / q && r.level <= TOP && r.miles <= miles).sort((a, b) => a.level - b.level || a.miles - b.miles).filter(r => !seen.has(r.name) && seen.add(r.name)).slice(0, count);
}
const POINTS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
/** Nearest patch the river map keeps dry at every level it covers. dry(dx, dy): is that square dry? x runs east, y runs south, metres = size of a square. */
export function higherGround(dry, metres, far = 500) {
  const patch = (x, y) => { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (!dry(x + i, y + j)) return false; return true; };
  if (patch(0, 0)) return null;
  for (let r = 3; r <= far; r += 2) for (let k = 0, n = Math.ceil(6.3 * r / 3); k < n; k++) { const a = k / n * 2 * Math.PI, x = Math.round(r * Math.sin(a)), y = -Math.round(r * Math.cos(a)); if (patch(x, y)) return { dx: x, dy: y, miles: Math.hypot(x, y) * metres / 1609.34, toward: POINTS[Math.round(a / (Math.PI / 4)) % 8] }; }
  return null;
}
/** Roads, schools and services in the order the river reaches them, grouped by whole foot. */
export function timeline({ roads, places, impacts = [], q = 4 }) {
  const seen = new Set(), all = [...roads.map(r => ({ ...r, kind: "road", name: roadName(r.name) })), ...places.filter(p => !p.levee)].map(r => ({ name: r.name, kind: r.kind, lon: r.lon, lat: r.lat, level: Math.min(r.likely, r.possible) / q, likely: r.likely / q })).filter(r => r.level <= TOP).sort((a, b) => a.level - b.level).filter(r => !seen.has(r.kind + r.name) && seen.add(r.kind + r.name));
  const by = new Map(), get = l => by.get(l) ?? by.set(l, { level: l, items: [], note: null }).get(l); all.forEach(r => get(Math.floor(r.level)).items.push(r)); impacts.filter(i => i.stage >= 45 && Number.isInteger(i.stage)).forEach(i => { get(i.stage).note = i.statement.trim(); });
  return [...by.values()].sort((a, b) => a.level - b.level);
}
