import { Session, SAMPLE, header, spotFromUrl } from "./session.js";
import * as R from "./router.js";
const $ = id => document.getElementById(id), user = header("evacuate.html"), still = matchMedia("(prefers-reduced-motion:reduce)").matches;
const el = (t, x, c) => { const e = document.createElement(t); if (x != null) e.textContent = x; if (c) e.className = c; return e; }, add = (p, ...k) => { p.append(...k.filter(Boolean)); return p; };
const ft = v => `${(Math.floor(v * 10 + 1e-6) / 10).toFixed(1).replace(/\.0$/, "")} ft`, clock = d => new Date(d).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "long", hour: "numeric" }), hour = d => new Date(d).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });
const miles = m => m < 160 ? `${Math.max(50, Math.round(m * 3.281 / 50) * 50)} ft` : `${(m / 1609.34).toFixed(1)} mi`, mins = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}`; };
const FEMA = "https://gis.fema.gov/arcgis/rest/services/NSS/OpenShelters/FeatureServer/0/query?where=1%3D1&outFields=*&f=json", HARVEY = 55.2, MAJOR = 50;
const url = spotFromUrl(), S = { from: url || user?.address || SAMPLE, pick: "week", now: null, week: null, series: [], chance: null, fema: null, choice: null, result: null };
let g = null, info = null, flood = null, meta = null, map = null, water = null, startPin, endPin, altPins = [], car = null, anim = 0;

/* ---------- what level we plan for ---------- */
const LEVELS = () => [...(url?.level && ![S.week, MAJOR, HARVEY].some(l => l != null && Math.abs(l - url.level) < .3) ? [["map", "From the map", url.level]] : []), ["week", "This week", S.week], ["major", "Major flood", MAJOR], ["harvey", "Harvey, 2017", HARVEY]];
const level = () => LEVELS().find(l => l[0] === S.pick)?.[2] ?? S.now ?? 10;
function levels() {
  const box = $("level-options"); if (box.children.length && box.contains(document.activeElement)) { for (const [k, , v] of LEVELS()) { const i = box.querySelector(`input[value=${k}]`); if (i) { i.checked = S.pick === k; i.parentElement.lastChild.textContent = v == null ? "checking" : ft(v); } } return; }
  box.replaceChildren(...LEVELS().map(([k, t, v]) => { const l = el("label"), i = el("input"); i.type = "radio"; i.name = "level"; i.value = k; i.checked = S.pick === k; i.onchange = () => { S.pick = k; S.auto = false; S.choice = null; plan(); }; return add(l, i, el("b", t), el("span", v == null ? "checking" : ft(v))); }));
}
async function river() {
  const [r, o, f] = await Promise.allSettled([Adapters.river(), Adapters.official(), Adapters.forecast()]), ok = x => x.status === "fulfilled" ? x.value : null, fc = ok(f), fresh = fc && Date.now() - new Date(fc.made) < 48 * 36e5, off = ok(o) || [];
  S.now = ok(r) && Date.now() - new Date(ok(r).time) < 12 * 36e5 ? ok(r).level : fresh ? fc.river.level : null; S.chance = fresh ? fc.chance : null;
  const days = fresh ? fc.days.map(d => ({ time: `${d.day}T18:00:00Z`, level: d.level })) : [], now = S.now != null ? [{ time: new Date().toISOString(), level: S.now }] : [];
  S.series = [[...now, ...off], [...now, ...days]]; const all = [...now, ...off, ...days].map(x => x.level); S.week = all.length ? Math.max(...all) : null;
  const e = $("outlook"), minor = meta?.categories.minor ?? 45; e.classList.toggle("alert", S.week >= minor);
  e.textContent = S.week == null ? "We can't reach the river forecast right now. Pick a river level below to see a route." : S.now >= minor ? `The Brazos is flooding now, at ${ft(S.now)}. Follow county evacuation orders.` : S.week >= minor ? `The river is forecast to reach ${ft(S.week)} this week. Flooding starts at ${ft(minor)}.` : `No river flooding is forecast this week: ${ft(S.week)} at most, and flooding starts at ${ft(minor)}. Pick a bigger flood below to see your route change.`;
  if (S.week == null && S.pick === "week") S.pick = "major"; levels();
}
async function shelters() {
  try {
    const r = await fetch(FEMA, { signal: AbortSignal.timeout(15000) }), d = await r.json(); if (!r.ok || d.error || !Array.isArray(d.features)) throw Error("no answer");
    const list = d.features.map(f => ({ ...Object.fromEntries(Object.entries(f.attributes).map(([k, v]) => [k.toLowerCase(), v])), x: f.geometry?.x, y: f.geometry?.y })).filter(a => /^open/i.test(a.shelter_status || "") && Number.isFinite(a.x ?? a.longitude) && Number.isFinite(a.y ?? a.latitude));
    S.fema = { at: new Date(), list: list.map(a => ({ name: a.shelter_name || "Official shelter", kind: "Official shelter", address: [a.address, a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", "), lon: a.x ?? a.longitude, lat: a.y ?? a.latitude, trust: 3, official: true, pets: a.pet_accommodations_code, access: a.wheelchair_accessible, room: a.evacuation_capacity, people: a.total_population })) };
  } catch (e) { console.warn("FEMA shelter list", e); S.fema = { at: new Date(), list: [], failed: true }; }
}

/* ---------- roads ---------- */
async function roads() {
  const box = $("bar"), [j, r] = await Promise.all([fetch(Adapters.file("roads.json")), fetch(Adapters.file("roads.bin"))]); if (!j.ok || !r.ok) throw Error("road files missing"); info = await j.json();
  const parts = []; let got = 0; for (const rd = r.body.getReader(); ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; box.value = Math.min(100, got / info.bytes * 100); $("load-text").textContent = `Loading the road map, ${Math.round(box.value)}%`; }
  let buf = new Blob(parts); const head = new Uint8Array(await buf.slice(0, 2).arrayBuffer()); // some servers unpack it on the way
  if (head[0] === 31 && head[1] === 139) buf = new Blob([await new Response(buf.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()]);
  g = R.decode(await buf.arrayBuffer(), info); info.places.forEach(p => { p.door = R.door(g, p); });
}
async function pixels(u) { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height).data; }
/** What the flood map says about the ground at a point */
function ground(lon, lat) {
  if (!flood) return null; const W = meta.size[0], H = meta.size[1], [w, s, e, n] = meta.merc, K = 20037508.342789244, x = lon * K / 180, y = Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * K / Math.PI, i = Math.floor((x - w) / (e - w) * W), j = Math.floor((n - y) / (n - s) * H); if (i < 0 || j < 0 || i >= W || j >= H) return null;
  const p = (j * W + i) * 4, F = flood[p + 2], v = Math.min(flood[p], flood[p + 1]); return { levee: !!(F & 1), water: !!(F & 8), level: F & 1 || !(F & 2) || v === 255 ? null : v / meta.q };
}

/* ---------- plan ---------- */
const MEET = "Meeting point on higher ground", trusted = p => p.official ? "Open now, per FEMA" : p.use || (p.trust ? "Public building" : "Hospital");
function options(from, L) { // every place we can reach at this level, with its score
  const r = R.reach(g, from, L); if (!r) return { near: [], out: [], care: null };
  const go = (p, t) => { const x = R.route(r, t); return x && { place: p, route: x, search: r, level: L, score: R.score({ route: x, place: p, level: L, chance: S.chance }) }; };
  const near = [...(S.fema?.list || []), ...info.places.filter(p => p.trust)].map(p => go(p, p.door ? { ...p.door, lon: p.lon, lat: p.lat } : p)).filter(x => x && x.route.end.meters < 700);
  const care = info.places.filter(p => !p.trust).map(p => go(p, p.door || p)).filter(Boolean).sort((a, b) => a.route.secs - b.route.secs)[0];
  const out = info.exits.map(e => { const t = R.exitAt(g, e, L), x = t && go({ name: e.city, exit: e, lon: t.point[0], lat: t.point[1], trust: 1 }, t); return x; }).filter(Boolean);
  return { near: R.rank(near), count: near.length, out, care };
}
function plan() {
  levels(); if (!g) return; const L = level(), f = S.from, from = R.begin(g, f.lon, f.lat, L), t0 = performance.now(); let o = { near: [], out: [], care: null }, state = "dry", cut = null;
  if (!from) state = "off"; else {
    if (!from.wet) o = options(from, L);
    if (!o.near.length && !o.out.length) { // cut off at this level: is there still time before the water gets there?
      cut = R.lastWay(g, info.places, f.lon, f.lat, S.now ?? 0, L); state = cut ? "early" : "none"; if (cut) o = options(cut.start, cut.level);
      if (cut && !o.near.length) state = "none";
    }
  }
  S.result = { state, L, from, cut, o, ms: performance.now() - t0 }; const all = [...o.near, ...o.out, ...(o.care ? [o.care] : [])]; S.choice = all.find(x => x.place.name === S.choice?.place.name) || o.near[0] || o.out[0] || null;
  show();
}
function why(c) {
  const { o } = S.result, best = c === o.near[0], a = [`it is a ${mins(c.route.secs)} drive`]; a.push(c.route.first == null ? "no road on the way floods on our map, even at 58 ft" : `its roads stay open until the river passes ${ft(c.route.first)}`); a.push(c.place.official ? "it is an open official shelter" : c.place.trust === 3 ? "the county has named or used it for emergencies" : c.place.trust === 2 ? "it was a shelter during Harvey" : "it is a public building");
  const t = `${a.slice(0, -1).join(", ")}, and ${a.at(-1)}.`; return best ? `The best of ${o.count} places we compared: ${t}` : t[0].toUpperCase() + t.slice(1);
}
function gauge(now, L, first) { // one line that shows how much room the route has
  const X = v => 8 + Math.min(58, Math.max(0, v)) / 58 * 404, ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), mk = (t, a, x) => { const e = document.createElementNS(ns, t); for (const k in a) e.setAttribute(k, a[k]); if (x) e.textContent = x; s.append(e); return e; }, end = v => v > 44 ? "end" : v < 12 ? "start" : "middle", at = v => end(v) === "end" ? X(v) + 6 : end(v) === "start" ? X(v) - 6 : X(v);
  s.setAttribute("viewBox", "0 0 420 74"); s.setAttribute("class", "gauge"); s.setAttribute("role", "img"); s.setAttribute("aria-label", `${now != null ? `River now ${ft(now)}. ` : ""}Planned for ${ft(L)}. ${first ? `First road closes at ${ft(first)}.` : "No road on the route floods up to 58 ft."}`);
  mk("rect", { x: 8, y: 32, width: 404, height: 10, fill: "#e4ebef" }); mk("rect", { x: 8, y: 32, width: X(L) - 8, height: 10, fill: "#8fc3df" }); if (now != null) mk("rect", { x: 8, y: 32, width: X(now) - 8, height: 10, fill: "#0b5688" });
  if (first) { mk("line", { x1: X(first), x2: X(first), y1: 26, y2: 48, stroke: "#a8261d", "stroke-width": 3 }); mk("text", { x: at(first), y: 18, "text-anchor": end(first) }, `First road closes, ${ft(first)}`); } else mk("text", { x: 412, y: 18, "text-anchor": "end" }, "No road closes, up to 58 ft");
  const same = now != null && Math.abs(L - now) < 3; if (now != null) mk("text", { x: at(now), y: 63, "text-anchor": end(now) }, same ? `River now ${ft(now)}, planned ${ft(L)}` : `River now ${ft(now)}`); if (!same) { mk("line", { x1: X(L), x2: X(L), y1: 28, y2: 46, stroke: "#10212e", "stroke-width": 2 }); mk("text", { x: at(L), y: 63, "text-anchor": end(L) }, `Planned ${ft(L)}`); } return s;
}
function leaveBy(first) { const t = S.series.map(s => R.reaches(s, first)).filter(Boolean).sort((a, b) => a - b)[0]; return t || null; } // shown to the hour, rounded down, so it never sounds more exact than it is
function show() {
  const { state, L, from, cut, o } = S.result, c = S.choice, box = $("result"), warn = (h, p, list) => { const w = el("div", null, "warn"); add(w, el("h2", h), el("p", p)); if (list) { const u = el("ul"); list.forEach(x => u.append(el("li", x))); w.append(u); } return w; };
  $("loading").hidden = true; box.hidden = false; box.replaceChildren(); $("from-name").textContent = S.from.name; stop();
  const soil = ground(S.from.lon, S.from.lat), note = $("from-note"); note.className = "small"; note.textContent = soil?.water ? "This point is on open water. Click the map to pick a place on land." : soil?.levee ? "This start is behind a levee. We assume it holds. If officials say it may fail, leave at once." : soil?.level != null ? `Water could reach this start when the river is near ${ft(soil.level)}.` : "";
  if (state === "off") box.append(warn("No road map here", "We cover Fort Bend County and nearby Katy, Stafford and southwest Houston. Pick a start inside the map, or call 211 for the nearest shelter."));
  if (state === "none") box.append(warn("We can't find a dry way out at this level", S.now != null && S.now + R.MARGIN < L ? "Roads around this start are already too close to the river, so no route stays safe." : "On our map, water covers the roads around this start.", ["If water is around you or someone is hurt, call 911.", "Go to the highest floor. Go onto the roof only if you must, and don't climb into a closed attic.", "Don't walk or drive into water."]));
  if (state === "early") { const t = leaveBy(cut.level); box.append(warn(t ? `Leave before ${clock(t)}` : `Leave before the river reaches ${ft(cut.level)}`, `At ${ft(L)}, ${from.wet ? "water covers the road here" : "water cuts off every way out"}. The route below works only until the river passes ${ft(cut.level)}; after that, the red stretches can go under.${S.now != null ? ` It is at ${ft(S.now)} now.` : ""} If you miss that, go up, not out, and call 911 if you are in danger.`)); }
  const okay = !!c; for (const id of ["steps-box", "others", "play", "go-bar"]) $(id).hidden = !okay; if (still) $("play").hidden = true;
  if (okay) {
    const p = c.place, x = p.exit, r = c.route, secs = r.secs + (x?.secs || 0), meters = r.meters + (x?.meters || 0), usual = R.route(R.reach(g, r.start, 0, true), r.end), steps = R.directions(g, r, x ? "the edge of our map" : p.name);
    const f = S.fema, none = !f ? "Still checking FEMA's list of open shelters." : f.failed ? "We couldn't check FEMA's list of open shelters. Call 211 to ask." : !o.near.some(n => n.place.official) ? "No official shelter is open right now near you." : "";
    if (none && !x && p.trust) { const n = el("p", none, "small"); if (f && !f.failed) n.append(` FEMA list checked at ${hour(f.at)}.`); box.append(n); }
    box.append(el("p", p.official ? "Official shelter, open now" : x ? "Leave the area" : p.trust ? MEET : "Hospital, for medical care", `kind${x ? " leave" : ""}`), el("h2", x ? `${p.name}, by ${x.by}` : p.name, "dest"), el("p", x ? "County hurricane advice is to move inland or west." : p.address, "addr"));
    if (x?.city === "Houston") box.lastChild.textContent = "Closest big city, but its bayous flood in heavy rain. Check conditions there first.";
    const d = el("dl", null, "facts"); for (const [a, b] of [["Drive", mins(secs)], ["Distance", miles(meters)], state === "early" ? ["Leave before", ft(cut.level)] : ["Stays open until", r.first == null ? "58 ft or more" : ft(r.first)]]) d.append(add(el("div"), el("dt", a), el("dd", b))); box.append(d);
    const words = el("p", x ? `We checked the first ${miles(r.meters)} against the river. Past the edge of our map, check DriveTexas.` : p.trust ? why(c) : "Go here only if someone needs medical care. For life-threatening emergencies, call 911.", "why");
    const link = R.mapsUrl({ lon: S.from.lon, lat: S.from.lat }, x ? { name: p.name, address: "TX" } : p, x ? [...R.waypoints(r, usual, 2), r.end.point] : R.waypoints(r, usual)), a = el("a", "Start in Google Maps", "btn go"), acts = el("div", null, "acts"); a.href = $("go-bar").href = link; a.target = "_blank"; a.rel = "noopener"; acts.append(a); box.append(acts, el("p", "Google may change the route. If it does, follow our road names.", "small"), gauge(S.now, L, r.first), words);
    const n = []; if (p.trust && !p.official && !x) n.push(["This is not an open shelter. Ask the county or 211 before you count on going inside."]); if (p.use && !p.official) n.push([`${p.use}. `, p.source]); if (p.official && p.people != null && p.room) n.push([`${p.people} people there, room for ${p.room}.`]);
    const t = r.first == null ? null : leaveBy(r.first), chance = r.first == null ? null : R.chanceOf(r.first, S.chance); if (t && state === "dry") n.push([`Leave by ${clock(t)}, when the river is forecast to reach the first road.`]); else if (chance != null && state === "dry") n.push([`Chance the river closes this route this week: ${chance < .01 ? "under 1%" : `${Math.round(chance * 100)}%`}.`]);
    for (const q of r.doubts.slice(0, 3)) n.push([q.kind === "bridge" ? `Less certain: roads at the bridge on ${q.road} flood near ${ft(q.level)}.` : `Less certain: a creek could put water on ${q.road} near ${ft(q.level)}.`]);
    if (r.levee > 800) n.push([`${miles(r.levee)} of this route runs behind levees. We assume they hold.`]); if (r.unstudied > 1600) n.push([`${miles(r.unstudied)} is outside our river study, so watch for creek and street flooding there.`]); if (r.toll) n.push(["Uses a toll road."]);
    const u = el("ul", null, "notes"); for (const [q, src] of n) { const li = el("li", q); if (src) { const s = el("a", "Source"); s.href = src; s.target = "_blank"; s.rel = "noopener"; li.append(s); } u.append(li); } box.append(u);
    $("steps").replaceChildren(...steps.map((s, k) => { const li = el("li"), b = el("button"); b.type = "button"; b.innerHTML = icon(s.turn); b.append(el("span", s.text), el("span", s.meters ? miles(s.meters) : "", "far")); b.onclick = () => { stop(); mark(k); map?.easeTo({ center: s.point, zoom: 15.5, duration: still ? 0 : 500 }); }; return add(li, b); }));
    $("steps-note").textContent = `${mins(r.secs)}, ${miles(r.meters)}${x ? " to the edge of our map" : ""}. Times leave out live traffic, which is heavy in an evacuation. Our map keeps every road here at least ${R.MARGIN} ft above a river level of ${ft(state === "early" ? cut.level : L)}.`;
    S.steps = steps; const say = n => { const q = n.place, e = q.exit, b = el("button"); b.type = "button"; b.setAttribute("aria-pressed", n === c); b.append(el("b", e ? `${q.name}, by ${e.by}` : q.name), el("span", mins(n.route.secs + (e?.secs || 0)), "t"), el("small", `${e ? miles(n.route.meters + e.meters) : trusted(q)}. ${n.route.first == null ? "No road closes up to 58 ft" : `Open until ${ft(n.route.first)}`}.`)); b.onclick = () => { S.choice = n; show(); $("options").querySelector("[aria-pressed=true]")?.focus({ preventScroll: true }); const h = $("answer").getBoundingClientRect(); if (h.top < 60) $("answer").scrollIntoView({ block: "start" }); }; return b; };
    const list = []; if (o.near.length) list.push(el("h3", o.near.some(n => n.place.official) ? "Shelters and meeting points" : "Meeting points on higher ground"), ...o.near.map(say)); if (o.out.length) list.push(el("h3", "Leave the area"), ...o.out.map(say)); if (o.care) list.push(el("h3", "Nearest hospital you can reach"), say(o.care));
    const far = f?.list.map(q => ({ q, d: R.dist([S.from.lon, S.from.lat], [q.lon, q.lat]) })).sort((a, b) => a.d - b.d)[0]; if (far && !o.near.some(n => n.place.official) && far.d < 160000) { const w = el("p", `The nearest open official shelter is ${far.q.name}, ${far.q.address}, about ${Math.round(far.d / 1609)} miles away. We have no checked route to it. `, "small"), h = el("a", "Open in Google Maps"); h.href = R.mapsUrl(S.from, far.q); h.target = "_blank"; h.rel = "noopener"; w.append(h); list.unshift(w); }
    $("options").replaceChildren(...list);
  }
  $("say").textContent = okay ? `Route to ${c.place.name}, ${mins(c.route.secs + (c.place.exit?.secs || 0))}.` : "No route found."; draw(true);
}
const icon = t => `<svg viewBox="0 0 28 28" aria-hidden="true">${{ start: '<circle cx="14" cy="14" r="6"/>', end: '<path d="M8 25V4h13l-3 5 3 5H8"/>', straight: '<path d="M14 25V4M7 11l7-7 7 7"/>', left: '<path d="M20 25V12H5M11 5l-7 7 7 7"/>', right: '<path d="M8 25V12h15M17 5l7 7-7 7"/>', "slight left": '<path d="M18 25v-9L8 6M8 14V6h8"/>', "slight right": '<path d="M10 25v-9L20 6M20 14V6h-8"/>', back: '<path d="M20 25V11a6 6 0 0 0-12 0v10M3 16l5 6 5-6"/>' }[t]}</svg>`;
const mark = k => { [...$("steps").children].forEach((e, i) => e.classList.toggle("on", i === k)); };

/* ---------- map ---------- */
const shape = (t, c, p = {}) => ({ type: "Feature", properties: p, geometry: { type: t, coordinates: c } }), many = f => ({ type: "FeatureCollection", features: f });
function closedRoads(L) { const o = []; for (let i = 0; i < g.from.length; i++) if (R.closed(g, i, L)) o.push(R.line(g, i)); return many([shape("MultiLineString", o)]); }
function draw(fit) {
  if (!map?.fg || !S.result && g) return; const c = S.choice, L = level(); water?.set(level() * meta.q, 0, false);
  if (!startPin) { const e = el("div", null, "start-pin"); e.title = "Start. Drag to move."; startPin = new maplibregl.Marker({ element: e, draggable: true }).setLngLat([S.from.lon, S.from.lat]).addTo(map); startPin.on("dragend", () => { const p = startPin.getLngLat(); move(p.lng, p.lat); }); } startPin.setLngLat([S.from.lon, S.from.lat]);
  altPins.forEach(p => p.remove()); altPins = []; endPin?.remove(); endPin = null; if (!g) return;
  map.getSource("closed").setData(closedRoads(L)); map.getSource("route").setData(many(c ? [shape("LineString", c.route.pts)] : []));
  const links = c ? [[S.from.lon, S.from.lat], c.route.start.point] : null; map.getSource("walk").setData(many(c && c.route.start.meters > 25 ? [shape("LineString", links)] : []));
  if (c) {
    const e = el("div", null, "end-pin"); e.append(el("span", c.place.exit ? `To ${c.place.name}` : c.place.name, `tag${c.route.end.point[0] > S.from.lon ? " left" : ""}`)); endPin = new maplibregl.Marker({ element: e }).setLngLat(c.route.end.point).addTo(map);
    for (const n of S.result.o.near) if (n !== c) { const b = el("button", null, "alt-pin"); b.type = "button"; b.title = `${n.place.name}, ${mins(n.route.secs)}`; b.setAttribute("aria-label", b.title); b.onclick = ev => { ev.stopPropagation(); S.choice = n; show(); }; altPins.push(new maplibregl.Marker({ element: b }).setLngLat([n.place.lon, n.place.lat]).addTo(map)); }
  }
  if (fit) { const b = new maplibregl.LngLatBounds(); (c ? c.route.pts : [[S.from.lon - .03, S.from.lat - .02], [S.from.lon + .03, S.from.lat + .02]]).forEach(p => b.extend(p)); b.extend([S.from.lon, S.from.lat]); const m = innerWidth <= 900 ? 44 : 90; map.fitBounds(b, { padding: { top: m + 20, bottom: m === 90 ? 150 : m, left: m, right: m + 30 }, maxZoom: 15, duration: still ? 0 : 600 }); }
}
async function startMap() {
  const box = [[-96.14, 29.30], [-95.41, 29.90]]; map = new maplibregl.Map({ container: "map", style: "https://tiles.openfreemap.org/styles/positron", center: [S.from.lon, S.from.lat], zoom: 12, maxBounds: box, cooperativeGestures: innerWidth <= 760, attributionControl: { compact: true } });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right"); map.dragRotate.disable(); map.touchZoomRotate.disableRotation(); map.getCanvas().style.cursor = "crosshair";
  map.on("click", e => move(e.lngLat.lng, e.lngLat.lat)); await new Promise((ok, no) => { map.once("load", ok); setTimeout(no, 20000, Error("The map background didn't load")); });
  const label = map.getStyle().layers.find(l => l.type === "symbol")?.id, line = (id, paint, layout = {}) => { map.addSource(id, { type: "geojson", data: many([]) }); if (id === "route") map.addLayer({ id: "route-edge", type: "line", source: id, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#fff", "line-width": 11 } }, label); map.addLayer({ id, type: "line", source: id, layout: { "line-join": "round", ...layout }, paint }, label); };
  line("walk", { "line-color": "#10212e", "line-width": 3, "line-dasharray": [.6, 1.4] }); line("route", { "line-color": "#10212e", "line-width": 6 }, { "line-cap": "round" }); line("closed", { "line-color": "#a8261d", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.4, 15, 4], "line-dasharray": [2, 1.4] }); map.fg = true;
}
async function floodMap() { // drawn by the same layer as the main map; the route still works without it
  flood = await pixels(Adapters.file("flood.png")); if (!map?.fg) return; const { floodLayer } = await import("./floodlayer.js"), data = Uint8Array.from(flood), RGB = { likely: [7, 82, 143, 215], possible: [92, 168, 212, 170], levee: [120, 100, 70, 120], street: [122, 63, 152, 215], out: [234, 241, 244, 0] };
  for (let i = 3; i < data.length; i += 4) data[i] = 255; water = floodLayer({ data, W: meta.size[0], H: meta.size[1], bounds: meta.bounds, rgb: RGB, hidden: () => false }); water.set(level() * meta.q, 0, false); map.addLayer(water, "route-edge");
}

/* ---------- playing the drive ---------- */
function stop() { cancelAnimationFrame(anim); anim = 0; car?.remove(); car = null; $("caption").hidden = true; $("play").textContent = "Play the drive"; mark(-1); }
$("play").onclick = () => {
  if (anim) return stop(); const p = S.choice.route.pts, D = [0]; for (let i = 1; i < p.length; i++) D.push(D[i - 1] + R.dist(p[i - 1], p[i])); const total = D.at(-1), T = Math.min(16000, 5000 + S.steps.length * 700), t0 = performance.now(); let at = 1, step = -1, sum = 0; const ends = S.steps.map(s => sum += s.meters);
  draw(true); car = new maplibregl.Marker({ element: el("div", null, "car") }).setLngLat(p[0]).addTo(map); $("play").textContent = "Stop"; $("caption").hidden = false;
  const tick = t => { const d = Math.min(1, (t - t0) / T) * total; while (at < p.length - 1 && D[at] < d) at++; const f = D[at] > D[at - 1] ? (d - D[at - 1]) / (D[at] - D[at - 1]) : 0; car.setLngLat([p[at - 1][0] + (p[at][0] - p[at - 1][0]) * f, p[at - 1][1] + (p[at][1] - p[at - 1][1]) * f]); const k = Math.min(S.steps.length - 1, ends.findIndex(e => d < e) < 0 ? S.steps.length - 1 : ends.findIndex(e => d < e)); if (k !== step) { step = k; $("caption").textContent = S.steps[k].text; mark(k); } if (d < total) anim = requestAnimationFrame(tick); else { anim = 0; $("play").textContent = "Play the drive"; } }; anim = requestAnimationFrame(tick);
};

/* ---------- choosing where to start ---------- */
function move(lon, lat, name = "The spot you picked") { S.from = { lon, lat, name }; S.choice = null; $("from-name").textContent = name; if (g) plan(); else draw(false); }
const tell = (t, bad) => { const n = $("from-note"); n.textContent = t; n.className = `small${bad ? " bad" : ""}`; };
$("find").onsubmit = async e => { e.preventDefault(); const q = $("where").value.trim(); if (!q) return $("where").focus(); tell("Looking for that address."); try { const p = await Adapters.place(q, info?.box || [-96.1, 29.34, -95.45, 29.86]); if (!p) return tell("We couldn't find that near Fort Bend County. Try the street and city, or click the map.", true); $("where").value = ""; move(p.lon, p.lat, p.name); } catch { tell("The address search isn't answering. Click the map to set your start.", true); } };
$("locate").onclick = () => { if (!navigator.geolocation) return tell("This browser can't share a location. Type an address instead.", true); tell("Asking your device where you are."); navigator.geolocation.getCurrentPosition(p => { const { longitude: x, latitude: y } = p.coords, b = info?.box || [-96.1, 29.34, -95.45, 29.86]; if (x < b[0] || y < b[1] || x > b[2] || y > b[3]) return tell("You are outside the area we cover. Pick a start on the map instead.", true); move(x, y, "Your location"); }, () => tell("We didn't get your location. Type an address or click the map.", true), { enableHighAccuracy: true, timeout: 12000 }); };
$("print").onclick = () => print();

/* ---------- start ---------- */
$("from-name").textContent = S.from.name; if (url?.level) S.pick = "map"; levels();
const settled = p => p.catch(e => console.warn(e));
async function boot() {
  const m = settled(Adapters.meta().then(d => { meta = d; })), mapUp = settled(startMap().then(() => draw(true))); mapUp.then(() => { if (!map?.fg) { $("map-note").hidden = false; $("map-note").textContent = "The map picture isn't loading. The route and directions still work."; } });
  const rv = m.then(() => river()), sh = shelters(); Promise.all([m, mapUp]).then(floodMap).then(() => { if (g) plan(); }).catch(e => console.warn("flood layer", e));
  try { await roads(); } catch (e) { console.error(e); $("loading").replaceChildren(el("p", "The road map didn't load, so we can't plan a route."), el("p", "Refresh to try again, or use the official links below. In danger now? Call 911.", "small")); return; }
  let done = false; const feeds = Promise.all([rv, sh]).then(() => { done = true; }); await Promise.race([feeds, new Promise(r => setTimeout(r, 2500))]);
  if (!done) { // slow feeds never hold up a route: plan for a major flood until the forecast is in
    if (S.week == null && S.pick === "week") { S.pick = "major"; S.auto = true; levels(); $("outlook").textContent = "Still checking the river forecast. Until it arrives, this route is for a major flood."; } plan(); await feeds; if (S.auto && S.week != null) { S.pick = "week"; levels(); }
  }
  if (url?.level && LEVELS()[0][0] !== "map") { const n = LEVELS().find(l => Math.abs(l[2] - url.level) < .3); S.pick = n?.[0] || "week"; } plan();
  setInterval(async () => { const w = S.week, k = S.fema.list.length; await Promise.all([river(), shelters()]); if (!anim && (w !== S.week || k !== S.fema.list.length)) plan(); }, 6e5);
}
boot();
