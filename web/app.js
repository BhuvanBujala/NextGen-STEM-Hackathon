"use strict";
import { decide, shouldNotify } from "./alert.js";
import { report, situation, roadsNear, higherGround, timeline, carLine, percent, chanceOf, ft, when, HARVEY, TOP } from "./report.js";
import { floodLayer } from "./floodlayer.js";
import { PLANS, FIRMS, SOURCES, CAR, ALERTS } from "./insurance.js";
import { Session, SAMPLE, header, link, spotFromUrl } from "./session.js";
const $ = id => document.getElementById(id), LO = 5, HI = 58, NONE = 255, INK = "#10212e", RIVER = "#0b5688", WATER = "#2a86bf", PALE = "#8fc3df", RED = "#a8261d";
const RGB = { likely: [11, 86, 136, 215], possible: [92, 168, 212, 170], levee: [75, 95, 110, 130], street: [104, 66, 150, 220], out: [230, 237, 241, 150] };
/* A day of rain. Yearly odds: NOAA Atlas 14, 24 hours at Richmond (4.9, 8.2 and 15.8 in.). Harvey: 16.07 in. on Aug 27, 2017 at Houston's Bush airport (NOAA). */
const STORMS = [{ name: "None", inches: 0 }, { name: "Heavy", inches: 5, odds: "About a 1 in 2 chance in any year." }, { name: "Extreme", inches: 8, odds: "About a 1 in 10 chance in any year." }, { name: "Like Harvey", inches: 16, odds: "About a 1 in 100 chance in any year. Houston's main airport got this much on Harvey's wettest day." }];
let meta, areas, fc, sat = null, official = [], flood, pond, depth, W, H, map, water, pin, homePin, highPin, spot = null, rise = [];
const S = { level: LO, storm: 1, tab: "people", sort: "people", area: null, all: false, now: null, touched: false, plan: "", firm: "", drag: false };
const el = (t, txt, cls) => { const e = document.createElement(t); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; };
const btn = (t, f, c) => { const b = el("button", t, c); b.type = "button"; b.onclick = f; return b; };
const out = (t, href, c) => { const a = el("a", t, c); a.href = href; return a; };
const pressed = (b, on) => { b.setAttribute("aria-pressed", !!on); return b; };
const num = v => v.toLocaleString("en-US"), pc = v => v > 0 && v < .005 ? "<1%" : `${Math.round(v * 100)}%`;
const day = d => new Date(d).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });
const phone = () => innerWidth <= 760;

async function pixels(url) {
  const i = new Image(); i.src = url; await i.decode();
  const c = document.createElement("canvas"); c.width = i.width; c.height = i.height;
  const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(i, 0, 0);
  return x.getImageData(0, 0, i.width, i.height).data;
}
const category = s => { const c = meta.categories; return s >= c.major ? "major flooding" : s >= c.moderate ? "moderate flooding" : s >= c.minor ? "minor flooding" : "below flood level"; };
const rain = () => S.tab === "storm" ? STORMS[S.storm].inches : 0;
/* ---------- map picture ---------- */
function paint() { water?.set(S.level * meta.q, rain() * 10, LAY.on === "color", S.drag); }

/* ---------- river gauge staff: the main control ---------- */
function staff() {
  const box = $("staff"), h = box.clientHeight, w = box.clientWidth, X = 42, PW = w - X - 10, top = 12, bot = h - 10; if (h < 60) return;
  const Y = v => bot - (v - LO) / (HI - LO) * (bot - top), y = Y(S.level);
  let s = `<svg width="${w}" height="${h}" aria-hidden="true"><rect x="${X}" y="${top}" width="${PW}" height="${bot - top}" fill="#e6edf1"/><rect x="${X}" y="${y}" width="${PW}" height="${bot - y}" fill="${WATER}"/>`;
  for (let v = LO; v <= HI; v++) s += `<path d="M${X - (v % 5 ? 5 : 10)} ${Y(v)}H${X}" stroke="${INK}" stroke-width="${v % 5 ? 1 : 1.5}"/>`;
  for (let v = 10; v < HI; v += 10) s += `<text x="${X - 15}" y="${Y(v) + 5}" text-anchor="end">${v}</text>`;
  const tick = (v, c, d) => `<path d="M${X} ${Y(v)}H${X + PW}" stroke="${c}" stroke-width="2"${d ? ' stroke-dasharray="4 3"' : ""}/>`; s += tick(meta.categories.minor, RED, true);
  if (S.now != null) s += tick(S.now, INK);
  s += `<rect x="${X - 4}" y="${y - 7}" width="${PW + 8}" height="14" rx="3" fill="${INK}"/><path d="M${X + PW / 2 - 8} ${y - 2}h16m-16 4h16" stroke="#fff" stroke-width="1.5"/></svg>`;
  box.innerHTML = s; box.setAttribute("aria-valuenow", S.level); box.setAttribute("aria-valuetext", `${ft(S.level)}, ${category(S.level)}`);
}
let later = 0;
/** The gauge and the water move at once; the lists follow in the same frame when there is time. */
function setLevel(v, exact) {
  S.touched = true; S.level = Math.min(HI, Math.max(LO, exact ? v : Math.round(v * 2) / 2)); paint(); staff(); dock(); if (spot) depths();
  cancelAnimationFrame(later); later = requestAnimationFrame(panel);
}
function wireStaff() {
  const b = $("staff");
  const go = e => { const r = b.getBoundingClientRect(); S.drag = true; setLevel(LO + (r.bottom - 10 - e.clientY) / (r.height - 22) * (HI - LO)); };
  b.onpointerdown = e => { b.setPointerCapture(e.pointerId); go(e); };
  b.onpointermove = e => S.drag && go(e);
  b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => S.drag = false;
  b.onkeydown = e => { const k = { ArrowUp: .5, ArrowRight: .5, ArrowDown: -.5, ArrowLeft: -.5, PageUp: 5, PageDown: -5 }[e.key]; if (k) { e.preventDefault(); setLevel(S.level + k); } else if (e.key === "Home" || e.key === "End") { e.preventDefault(); setLevel(e.key === "Home" ? LO : HI); } };
}
function dock() {
  $("docktitle").textContent = `River at ${ft(S.level)}: ${category(S.level)}`;
  document.querySelectorAll("[data-jumps] button").forEach(b => pressed(b, b.dataset.v ? S.touched && +b.dataset.v === S.level : !S.touched));
}

/* ---------- this week ---------- */
const short = d => new Date(`${d.slice(0, 10)}T12:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const weekday = d => new Date(`${d.slice(0, 10)}T12:00`).toLocaleDateString("en-US", { weekday: "short" });
const top = (a, k) => a.reduce((x, y) => y[k] > x[k] ? y : x);
const inch = v => v > 0 && v < .1 ? "under 0.1 in." : `${(+v).toFixed(1).replace(/\.0$/, "")} in.`;
const age = () => fc ? (Date.now() - new Date(fc.made)) / 36e5 : Infinity;
const peak = () => Math.max(S.now ?? 0, age() < 48 ? top(fc.days, "level").level : 0, official.length ? top(official, "level").level : 0) || null;
function freshness() {
  if (!fc) return $("fresh").textContent = "Our forecast isn't loading";
  const m = Math.max(0, Math.round(age() * 60)), t = m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`;
  $("fresh").textContent = `Forecast updated ${t}${m > 720 ? ". It is out of date." : ""}`; $("fresh").className = m > 720 ? "old" : "";
}
function outlook() {
  const f = fc, minor = meta.categories.minor; freshness(); week();
  if (!f) { $("verdict").textContent = "Our forecast isn't available right now"; $("live").textContent = "You can still try river levels on the map. Check water.noaa.gov for the official forecast."; return; }
  const p = top(f.days, "level"), r = top(f.rain, "inches"), o = official.length ? top(official, "level") : null, hi = Math.max(p.level, o?.level ?? 0), hrs = age(), c = chanceOf(minor, f.chance);
  $("verdict").textContent = S.now >= minor ? "The Brazos is flooding now" : hi >= minor ? `River flooding possible by ${weekday(p.level >= minor ? f.days.find(d => d.level >= minor).day : official.find(x => x.level >= minor).time)}` : hrs > 48 ? "Our forecast is out of date" : p.high >= minor ? "River flooding can't be ruled out this week" : r.inches >= 3 ? `Street flooding possible ${weekday(r.day)}` : `No river flooding expected through ${short(f.days.at(-1).day)}`;
  $("live").textContent = `${hrs > 12 ? `This forecast is ${Math.round(hrs)} hours old. ` : ""}The Brazos at Richmond is at ${ft(S.now ?? f.river.level)} and floods at ${ft(minor)}. ${c == null ? "" : `Chance of that this week: ${percent(c)}. `}${o ? "" : "The official forecast isn't loading, so check water.noaa.gov. "}${r.inches < .05 ? "No real rain is forecast." : `Most rain in a day: ${inch(r.inches)} on ${weekday(r.day)}.`}`;
}
/* seven days against flood level: how much room is left */
function week() {
  const fig = $("week"); fig.hidden = !fc; if (!fc) return;
  const D = fc.days, w = 392, h = 92, L = 0, R = 0, T = 6, B = 72, minor = meta.categories.minor, mx = Math.max(minor + 5, top(D, "high").high + 2), y = v => B - v / mx * (B - T), t0 = +new Date(fc.made), t1 = +new Date(`${D.at(-1).day}T23:00:00Z`), x = t => L + (t - t0) / (t1 - t0) * (w - L - R), at = d => x(+new Date(`${d.day}T18:00:00Z`));
  const P = [[0, S.now ?? fc.river.level, S.now ?? fc.river.level, S.now ?? fc.river.level], ...D.map(d => [at(d), d.level, d.low, d.high])], line = k => P.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${y(p[k]).toFixed(1)}`).join(""), pk = peak() ?? 0, gap = minor - pk, last = P.at(-1)[0];
  const off = official.filter(o => +new Date(o.time) <= t1).map((o, i) => `${i ? "L" : "M"}${Math.max(0, x(+new Date(o.time))).toFixed(1)} ${y(o.level).toFixed(1)}`).join("");
  fig.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="River forecast for seven days. Highest: ${ft(pk)}. Flood level: ${ft(minor)}."><path d="${line(3)}${P.slice().reverse().map(p => `L${p[0].toFixed(1)} ${y(p[2]).toFixed(1)}`).join("")}Z" fill="${PALE}" opacity=".55"/><path d="${line(1)}L${last} ${B}L0 ${B}Z" fill="${WATER}" opacity=".22"/><path d="M0 ${y(minor)}H${w}" stroke="${RED}" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${gap > 12 ? 0 : w}" y="${y(minor) + 15}" class="halo"${gap > 12 ? "" : ' text-anchor="end"'}>Floods at ${ft(minor)}</text>${gap > 12 ? `<path d="M${w - 6} ${y(minor) + 4}V${y(pk) - 5}m-4 -5l4 5l4 -5m-8 ${y(minor) - y(pk) + 14}l4 -5l4 5" fill="none" stroke="${INK}"/><text x="${w - 16}" y="${(y(minor) + y(pk)) / 2 + 4}" text-anchor="end">${ft(gap)} below flood level</text>` : ""}<path d="${line(1)}" fill="none" stroke="${RIVER}" stroke-width="2.5" stroke-linejoin="round"/>${off ? `<path d="${off}" fill="none" stroke="${INK}" stroke-width="1.5" stroke-dasharray="2 3"/>` : ""}<path d="M0 ${B}H${w}" stroke="${INK}"/>${D.map(d => `<text x="${Math.min(at(d), w - 13)}" y="${h - 4}" text-anchor="middle">${weekday(d.day)}</text>`).join("")}</svg><figcaption><span><i></i>Our forecast and likely range</span>${off ? `<span><i class="o"></i>Weather Service</span>` : ""}</figcaption>`;
}
function follow() { const v = peak(); S.touched = false; if (v != null) S.level = Math.min(HI, Math.max(LO, Math.round(v * 10) / 10)); }

/* ---------- neighborhoods ---------- */
const idx = (levels, v) => { let i = -1; levels.forEach((l, j) => { if (l <= v) i = j; }); return i; };
const reached = (a, lvl) => { const i = idx(areas.river, lvl), g = k => i < 0 ? 0 : a[k][i]; return { people: g("possible"), bld: g("bpossible"), depth: g("depth"), creek: g("bcreek") }; };
const deep = v => v < .5 ? "under 1 ft" : ft(v), need = a => a.old + a.dis + a.nocar;
const SORT = {
  people: { tab: "Most people", score: h => h.people, cols: [["People", h => num(h.people)], ["Typical depth", h => deep(h.depth)], ["No car", (h, a) => pc(a.nocar)]] },
  depth: { tab: "Deepest water", score: h => h.bld >= 3 ? h.depth + h.people * 1e-7 : 0, cols: [["Typical depth", h => deep(h.depth)], ["People", h => num(h.people)], ["No car", (h, a) => pc(a.nocar)]] },
  need: { tab: "Needs most help", help: "Where the most residents may need help leaving, with at least 25 people in reach.", score: (h, a) => h.people >= 25 ? need(a) : 0, cols: [["65 or older", (h, a) => pc(a.old)], ["Disability", (h, a) => pc(a.dis)], ["No car", (h, a) => pc(a.nocar)]] }
};
function ranking() {
  const few = innerHeight > 1000 && !phone() ? 8 : 6, s = SORT[S.sort], any = areas.rows.some(a => reached(a, S.level).people > 0), lvl = any ? S.level : HARVEY;
  $("level").textContent = any ? `Who the water could reach at ${ft(lvl)}` : `No homes in reach ${S.touched ? `at ${ft(S.level)}` : "this week"}. In a flood like Harvey (${ft(HARVEY)}):`;
  $("sort").replaceChildren(...Object.entries(SORT).map(([k, v]) => pressed(btn(v.tab, () => { S.sort = k; ranking(); $("sort").children[Object.keys(SORT).indexOf(k)].focus(); }), S.sort === k)));
  const rows = areas.rows.map((a, i) => ({ a, i, h: reached(a, lvl) })).map(r => ({ ...r, s: s.score(r.h, r.a) })).filter(r => r.s > 0).sort((x, y) => y.s - x.s), mx = rows[0]?.s || 1, tr = el("tr"); $("sorthelp").textContent = rows.length ? s.help ?? "" : "Fewer than 25 people are in reach in every neighborhood.";
  tr.append(...["Neighborhood", ...s.cols.map(c => c[0])].map(t => { const h = el("th", t); h.scope = "col"; return h; })); $("areas").tHead.replaceChildren(tr);
  const body = []; for (const r of rows.slice(0, S.all ? 99 : few)) {
    const t = el("tr"), th = el("th"), b = pressed(btn(r.a.name, () => { const same = S.area === r.i; S.area = same ? null : r.i; if (!same) { if (!any) setLevel(HARVEY, true); fly(r.a.lon, r.a.lat, 12.6); } ranking(); }), S.area === r.i); th.scope = "row";
    b.style.setProperty("--w", `${r.s / mx * 100}%`); th.append(b); t.append(th, ...s.cols.map(c => el("td", c[1](r.h, r.a)))); body.push(t); if (S.area === r.i) body.push(detail(r.a, r.h));
  }
  $("areas").tBodies[0].replaceChildren(...body); $("more").hidden = rows.length <= few; $("more").textContent = S.all ? "Show fewer" : `Show all ${rows.length} neighborhoods`;
  if (map?.getLayer("pick")) map.setFilter("pick", ["==", ["get", "i"], S.area ?? -1]);
}
function detail(a, h) {
  const t = el("tr", null, "detail"), d = el("td"), L = [`About ${num(h.bld)} of ${num(a.bld)} buildings in reach.`]; d.colSpan = 4;
  if (h.creek) L.push(`${num(h.creek)} more are less certain: water could reach them only along a creek.`);
  if (a.levee > .05) L.push(`${pc(a.levee)} of buildings are behind a levee, which we assume holds.`);
  if (S.sort !== "need") L.push(`${pc(a.old)} of residents are 65 or older and ${pc(a.dis)} have a disability.`);
  if (a.sites.length) L.push(`Schools and services: ${a.sites.slice(0, 5).join(", ")}${a.sites.length > 5 ? ` and ${a.sites.length - 5} more` : ""}.`);
  d.append(el("p", L.join(" ")), out("Plan a way out from here", link("evacuate.html", { lon: a.lon, lat: a.lat, name: a.name, level: S.level }), "text")); t.append(d); return t;
}

/* ---------- roads and schools, in the order the river reaches them ---------- */
function order() {
  rise = timeline({ roads: meta.roads, places: meta.places, impacts: meta.impacts, q: meta.q });
  $("rise").replaceChildren(...rise.map(g => {
    const li = el("li"), box = el("div"); li.dataset.level = g.level; li.append(btn(ft(g.level), () => setLevel(g.level === HI ? HI : g.level + .5), "lv"), box); li.firstChild.setAttribute("aria-label", `Set the river to ${ft(g.level)}`);
    const list = (title, items, max) => { if (!items.length) return; const p = el("p", null, "items"); p.append(el("b", title)); const add = r => { const b = btn(r.name, () => { setLevel(Math.max(S.level, Math.ceil(r.level * 2) / 2)); inspect(r.lon, r.lat, r.name); fly(r.lon, r.lat, 14); }); b.title = `From ${ft(r.level)}`; p.append(b); }; items.slice(0, max).forEach(add); if (items.length > max) { const m = btn(`${items.length - max} more`, () => { m.remove(); items.slice(max).forEach(add); }, "text"); p.append(m); } box.append(p); };
    list("Schools and services", g.items.filter(r => r.kind !== "road"), 9); list("Roads", g.items.filter(r => r.kind === "road"), 5);
    if (!g.items.length) box.append(el("p", "Low land and farm roads. No main road or school yet.", "small")); if (g.note) { const d = el("details"); d.append(el("summary", "What the Weather Service expects"), el("p", g.note)); box.append(d); } return li;
  }));
}
function orderState() {
  const lvl = S.level, all = rise.flatMap(g => g.items), hit = all.filter(r => r.level <= lvl), road = all.find(r => r.kind === "road"), next = all.find(r => r.level > lvl), roads = hit.filter(r => r.kind === "road").length, sites = hit.length - roads;
  $("orderlead").textContent = !hit.length ? `First main road to flood: ${road.name}, at ${ft(road.level)}` : `At ${ft(lvl)}: ${roads} main ${roads === 1 ? "road" : "roads"}${sites ? ` and ${sites} ${sites === 1 ? "school or service" : "schools and services"}` : ""} in reach`;
  const base = S.touched ? "the level you set" : "this week's highest level"; $("ordernote").textContent = !hit.length ? `That is ${ft(road.level - lvl)} above ${base}. Below is what the river reaches as it rises. Click a name to see it.` : next ? `Next: ${next.name}, at ${ft(next.level)}. Click any name to see it on the map.` : "Click any name to see it on the map.";
  [...$("rise").children].forEach(li => li.classList.toggle("wet", +li.dataset.level <= lvl));
}

/* ---------- storm test: rain that can't drain ---------- */
let net = null, boxes = null, roadNet = null;
/** The evacuation page's road file and safe places, loaded once, when first needed. */
const network = () => roadNet ??= (async () => {
  const [R, info, zip] = await Promise.all([import("./router.js"), fetch(Adapters.file("roads.json")).then(r => r.json()), fetch(Adapters.file("roads.bin")).then(r => r.blob())]), sig = new Uint8Array(await zip.slice(0, 2).arrayBuffer());
  const g = R.decode(await (sig[0] === 31 && sig[1] === 139 ? new Response(zip.stream().pipeThrough(new DecompressionStream("gzip"))) : zip).arrayBuffer(), info); info.places.forEach(p => { p.door = R.door(g, p); }); return { R, g, info }; // some servers unpack it on the way
})().catch(e => { roadNet = null; throw e; });
/** Works out where a spot's last dry way out closes, the same answer the evacuation page gives. s.exit: ft, null when none was found, undefined until known. */
async function wayOut(s) { if (s.exit !== undefined) return false; const { R, g, info } = await network(), w = R.lastWay(g, info.places, s.lon, s.lat, 0, TOP); s.exit = w ? Math.floor(w.level * 10 + 1e-6) / 10 : null; s.dry = !!w && w.level >= TOP; return true; }
const exitOf = s => s.exit == null || s.dry ? null : s.exit;
/** Named streets and how much rain puts them under water, worked out only when someone runs a storm. */
async function streets() {
  if (net) return net; const { R, g } = await network(), best = new Map(); // some servers unpack it on the way
  for (let i = 0; i < g.from.length; i++) { // walk every street in 20 m steps and note how much rain puts each step under water
    if (!g.name[i] || g.flags[i] & (R.HIGHWAY | R.BRIDGE | R.RAMP)) continue; const pts = R.line(g, i);
    for (let k = 1; k < pts.length; k++) { const [a, c] = [pts[k - 1], pts[k]], len = R.dist(a, c), m = Math.max(1, Math.round(len / 20)); for (let q = 0; q < m; q++) { const lon = a[0] + (c[0] - a[0]) * (q + .5) / m, lat = a[1] + (c[1] - a[1]) * (q + .5) / m, p = cell(lon, lat); if (p < 0 || pond[p] === NONE || !pond[p]) continue; let r = best.get(g.name[i]); if (!r) best.set(g.name[i], r = new Map()); if (r.has(p)) continue; const a0 = areaAt(lon, lat); if (a0 >= 0) r.set(p, [pond[p] / 10, a0, lon, lat]); } }
  }
  return net = [...best].map(([k, v]) => ({ name: g.names[k], steps: [...v.values()].sort((a, b) => a[0] - b[0]) }));
}
/** Which neighborhood holds a point, or -1 */
function areaAt(x, y) {
  boxes ??= areas.geo.features.map(f => { const P = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates, all = P.flatMap(p => p[0]), X = all.map(c => c[0]), Y = all.map(c => c[1]); return { P, b: [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)] }; });
  return boxes.findIndex(({ P, b }) => x >= b[0] && y >= b[1] && x <= b[2] && y <= b[3] && P.some(p => p.reduce((odd, ring) => { for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if (yi > y !== yj > y && x < (xj - xi) * (y - yi) / (yj - yi) + xi) odd = !odd; } return odd; }, false)));
}
function storm() {
  const t = STORMS[S.storm], n = t.inches, box = $("storm");
  $("storms").replaceChildren(...STORMS.map((q, i) => { const b = pressed(btn(q.name, () => { S.storm = i; paint(); legend(); storm(); $("storms").children[i].focus(); }), S.storm === i); b.append(el("small", q.inches ? `${q.inches} in.` : "0 in.")); return b; }));
  if (!n) { box.replaceChildren(el("p", "Pick a storm to see where rain could collect on streets, away from the river.")); return; }
  const j = idx(areas.rain, n), R = areas.rows.map(a => ({ a, people: a.pond[j], bld: a.bpond[j] })).filter(r => r.people).sort((x, y) => y.people - x.people), people = R.reduce((s, r) => s + r.people, 0), bld = R.reduce((s, r) => s + r.bld, 0), mx = R[0]?.people || 1;
  const ol = el("ol", null, "bars"); R.slice(0, 5).forEach(r => { const li = el("li"), b = btn(null, () => fly(r.a.lon, r.a.lat, 13.4)); b.style.setProperty("--w", `${r.people / mx * 100}%`); b.append(el("span", r.a.name), el("span", `${num(r.people)} people`)); li.append(b); ol.append(li); });
  const st = el("p", "Finding the streets…", "streets"); box.replaceChildren(el("p", `Water could pool 6 in. deep or more by about ${num(bld)} buildings, home to about ${num(people)} people.`, "answer"), el("p", `${n} in. in a day. ${t.odds}`, "small"), el("h3", "Neighborhoods with the most people affected"), ol, el("h3", "Streets with the most low spots"), st, el("p", "Experimental: it uses ground height and a guess at drainage, and hasn't been checked against past street floods. Purple on the map shows the low spots.", "small"));
  streets().then(all => { if (S.tab !== "storm" || STORMS[S.storm].inches !== n) return; const L = all.map(q => { const w = q.steps.filter(p => p[0] <= n); const by = {}; w.forEach(p => (by[p[1]] ??= []).push(p)); const most = Object.values(by).sort((a, b) => b.length - a.length)[0]; return { name: q.name, n: w.length, at: most?.[0], in: most && areas.rows[most[0][1]].name }; }).filter(q => q.n >= 3).sort((a, b) => b.n - a.n).slice(0, 6); st.replaceChildren(...(L.length ? L.map(q => { const b = btn(q.name, () => fly(q.at[2], q.at[3], 15)); b.append(el("small", q.in)); return b; }) : ["No long stretches at this amount of rain."])); }).catch(() => { st.textContent = "The street list didn't load. The map still shows the low spots."; });
}

/* ---------- side panel ---------- */
function tab(k, focus) {
  S.tab = k; for (const q of ["people", "order", "storm"]) { const t = $(`t-${q}`); t.setAttribute("aria-selected", q === k); t.tabIndex = q === k ? 0 : -1; $(`p-${q}`).hidden = q !== k; } if (focus) $(`t-${k}`).focus();
  if (k === "storm") storm(); paint(); legend(); panel();
}
function panel() { if ($("lower").hidden) return; if (S.tab === "people") ranking(); else if (S.tab === "order") orderState(); }
function jumps() {
  document.querySelectorAll("[data-jumps]").forEach(box => {
    const J = [["Minor flood", meta.categories.minor], ["Major flood", meta.categories.major], ["Harvey, 2017", HARVEY]].map(([t, v]) => { const b = btn(t, () => setLevel(v, true)); b.append(el("small", ft(v))); b.dataset.v = v; return b; });
    const f = btn("This week", () => { follow(); draw(); }); f.append(el("small", "forecast")); box.replaceChildren(f, ...J);
  });
}
function legend() {
  const c = a => `rgba(${a[0]},${a[1]},${a[2]},${a[3] / 255})`, hatch = `repeating-linear-gradient(135deg,${c(RGB.levee)} 0 3px,transparent 3px 8px)`;
  const L = [[c(RGB.likely), "Flooding likely"], [c(RGB.possible), "Flooding possible"], ...(rain() ? [[c(RGB.street), "Rain could pool"]] : []), [hatch, "Behind a levee, no depth"], [c([214, 224, 230, 255]), "Too far away to model"]];
  $("legend").replaceChildren(...L.map(([b, t]) => { const li = el("li"), i = el("i"); i.style.background = b; li.append(i, t); return li; }));
}
const LAY = { on: "map", names: { map: "Map", color: "Satellite", radar: "Radar" } };
let ready = false; // the map and the satellite feed can arrive in either order
function satellites() {
  if (!sat || !ready || LAY.on === "map") return; const [a, b, c, d] = sat.box, box = [[a, d], [c, d], [c, b], [a, b]];
  for (const [id, f] of [["color", "color.jpg"], ["radar", "radar.jpg"], ["water", "water.png"]]) if (!map.getSource(`sat-${id}`)) { map.addSource(`sat-${id}`, { type: "image", url: `${Adapters.file(f)}?t=${encodeURIComponent(sat[id === "color" ? "color" : "radar"]?.time || "")}`, coordinates: box }); map.addLayer({ id: `sat-${id}`, type: "raster", source: `sat-${id}`, layout: { visibility: "none" }, paint: { "raster-fade-duration": 0 } }, "flood"); }
}
function layers() {
  $("layers").replaceChildren(...Object.entries(LAY.names).filter(([k]) => k === "map" || sat?.[k]).map(([k, t]) => pressed(btn(t, () => { LAY.on = k; satellites(); layers(); [...$("layers").children].find(q => q.textContent === t).focus(); }), LAY.on === k)));
  const show = (id, v) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", v ? "visible" : "none"); show("sat-color", LAY.on === "color"); show("sat-radar", LAY.on === "radar"); show("sat-water", LAY.on === "radar"); paint(); map.triggerRepaint();
  const p = $("shot"); p.hidden = LAY.on === "map"; $("key-box").hidden = LAY.on === "radar"; if (LAY.on === "map") return;
  p.textContent = LAY.on === "color" ? `Photo from space, ${day(sat.color.time)}. Blue is our forecast map, not water in the photo.` : `Radar pass, ${day(sat.radar.time)}. Known water is blue and new water is red.`;
}
function draw() { staff(); dock(); legend(); panel(); paint(); if (spot) depths(); }
/** Before judging a saved address in high water, find where its way out closes. In a calm week nothing is loaded. */
async function exits() { if (home && Math.max(S.now ?? 0, ...(fc?.days ?? []).map(d => d.high ?? d.level), ...official.map(o => o.level)) >= 30) try { await wayOut(home); } catch { /* the river level alone still decides */ } }
function refresh() { if (!S.touched) follow(); draw(); outlook(); if (spot) place(); mine(); checkAlert(); }
function fly(lon, lat, zoom) { map.flyTo({ center: [lon, lat], zoom }); if (phone()) document.querySelector(".mapbox").scrollIntoView(); }

/* ---------- one spot ---------- */
function cell(lon, lat) {
  const R = 20037508.342789244, X = lon / 180 * R, Y = Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI * R, [w, s, e, n] = meta.merc;
  const i = Math.floor((X - w) / (e - w) * W), j = Math.floor((n - Y) / (n - s) * H);
  return i < 0 || j < 0 || i >= W || j >= H ? -1 : (j * W + i) * 4;
}
function cellAt(lon, lat) {
  const p = cell(lon, lat); if (p < 0) return { status: "outside" };
  const L = flood[p], P = Math.min(flood[p + 1], L), F = flood[p + 2], status = F & 1 ? "levee" : F & 8 ? "water" : !(F & 2) ? (F & 16 ? "dry" : "unmodeled") : P === NONE ? "dry" : "reach";
  return { status, start: P === NONE ? null : P / meta.q, likely: L !== NONE, own: depth[p] / meta.q, rise: depth[p + 1] / 100, checked: !!(F & 4), creek: !!(F & 32), pond: pond[p] === NONE ? null : Math.max(1, Math.round(pond[p] / 10)) };
}
function assess(s) {
  const c = cellAt(s.lon, s.lat), roads = roadsNear(meta.roads, s, meta.q);
  return { c, roads, s: situation({ cell: c, now: S.now, model: fc, official, chance: fc?.chance, minor: meta.categories.minor, road: roads.find(r => r.miles <= 2) ?? null, exit: exitOf(s) }) };
}
function upland(lon, lat) {
  const p = cell(lon, lat); if (p < 0) return null; const x0 = p / 4 % W, y0 = Math.floor(p / 4 / W);
  const h = higherGround((dx, dy) => { const x = x0 + dx, y = y0 + dy; if (x < 0 || y < 0 || x >= W || y >= H) return false; const q = (y * W + x) * 4, F = flood[q + 2]; return Math.min(flood[q], flood[q + 1]) === NONE && (F & 18) > 0 && !(F & 9); }, 34 * Math.cos(lat * Math.PI / 180));
  if (!h) return null; const [w, s, e, n] = meta.merc, R = 20037508.342789244, X = w + (x0 + h.dx + .5) / W * (e - w), Y = n - (y0 + h.dy + .5) / H * (n - s);
  return { ...h, lon: X / R * 180, lat: Math.atan(Math.sinh(Y / R * Math.PI)) * 180 / Math.PI };
}
/* water against a person and a car, to scale */
function figure(d, lo, hi) {
  const topv = Math.max(7, Math.ceil(hi) + 1), k = 150 / topv, g = 156, y = g - d * k, w = 392, r = w - 36;
  const person = `<g transform="translate(62 ${g}) scale(${k / 26})"><circle cy="-139" r="10"/><path d="M-13 -124q13 -8 26 0l3 55h-6l-2 -31v39l1 61h-8l-1 -55l-1 55h-8l1 -61v-39l-2 31h-6z"/></g>`;
  const car = `<g transform="translate(${k > 16 ? 140 : 116} ${g}) scale(${k / 26})"><path d="M4 -14v-36q2 -10 24 -13l26 -32q5 -6 16 -6h44q14 0 21 8l20 31q26 3 27 17v31z"/><g fill="${INK}" stroke="#fff" stroke-width="3"><circle cx="42" cy="-16" r="16"/><circle cx="142" cy="-16" r="16"/></g></g>`;
  let t = ""; for (let v = 0, st = topv > 14 ? 5 : topv > 8 ? 2 : 1; v <= topv; v += st) t += `<path d="M${r} ${g - v * k}h6" stroke="${INK}"/><text x="${r + 11}" y="${g - v * k + 4}">${v}</text>`;
  return `<svg viewBox="0 0 ${w} 164" role="img" aria-label="Water about ${d < 1 ? "1 foot or less" : `${Math.round(d)} feet`} deep next to a person and a car"><g fill="${INK}">${person}${car}</g><rect y="${g - hi * k}" width="${r}" height="${(hi - d) * k}" fill="${PALE}" opacity=".35"/><rect y="${y}" width="${r}" height="${d * k}" fill="${WATER}" opacity=".6"/><path d="M0 ${y}H${r}" stroke="${RIVER}" stroke-width="2.5"/><path d="M0 ${g}H${r + 6}" stroke="${INK}" stroke-width="1.5"/>${t}</svg>`;
}
/** Depth picture and the four floods to compare. Redrawn while the gauge is dragged. */
function depths() {
  const box = $("depths"); if (!box || !spot) return; const c = cellAt(spot.lon, spot.lat), lv = l => report({ cell: c, level: l, minor: meta.categories.minor, range: meta.depth_range }), here = lv(S.level);
  const f = here.wet ? S.level : HARVEY >= c.start ? HARVEY : TOP, r = here.wet ? here : lv(f), mx = Math.max(6, ...r.levels.map(l => l.high ?? 0));
  box.querySelector(".fig").innerHTML = r.wet ? figure(r.depth, r.low, r.high) : "";
  box.querySelector(".say").replaceChildren(el("strong", here.wet ? `${r.title} with the river at ${ft(f)}.` : `Dry at ${ft(S.level)}. ${r.wet ? `${r.title.replace(" of water here", "")} deep at ${ft(f)}${f === HARVEY ? ", as in Harvey" : ""}.` : ""}`), ` ${r.wet ? r.text : ""}`, ...(r.wet ? [" ", el("span", carLine(r.depth))] : []));
  box.querySelector(".floods").replaceChildren(...r.levels.map(l => {
    const b = pressed(btn(null, () => setLevel(l.level, true)), S.level === l.level), t = el("span", null, "tank"), hi = el("i"), d = el("i"); hi.style.height = `${(l.high ?? 0) / mx * 100}%`; d.style.height = `${(l.depth ?? 0) / mx * 100}%`; if (l.depth != null) t.append(hi, d);
    b.append(el("strong", l.depth == null ? "Dry" : l.depth < 1 ? "Under 1 ft" : `${Math.round(l.depth)} ft`), t, el("span", l.label), el("small", ft(l.level))); return b;
  }));
}
function place() {
  const { c, roads, s } = assess(spot), box = $("place"), N = [], danger = s.tone === "danger", mapped = !["outside", "water"].includes(c.status), high = c.status === "reach" ? upland(spot.lon, spot.lat) : null;
  N.push(btn("Back to all neighborhoods", close, "text back"), el("p", spot.name, "where"));
  const h = el("h2", s.title); h.tabIndex = -1; const head = el("div", null, `head ${s.tone}`); head.append(h, el("p", s.text)); if (s.next) head.append(el("p", s.next, "small")); N.push(head);
  if (mapped) {
    const act = el("div", null, "act"), lvl = Math.min(TOP, danger || s.state === "near" ? Math.max(s.peak ?? 0, s.need) : S.touched ? S.level : Math.max(s.need, c.status === "reach" ? s.need : HARVEY));
    act.append(out(s.late ? "Find a dry way out" : danger ? "Get out: see the route" : "Plan the way out", link("evacuate.html", { lon: spot.lon, lat: spot.lat, name: spot.name, level: lvl }), danger ? "btn danger" : "btn")); if (danger) act.append(out("Call 911 if trapped", "tel:911", "btn quiet")); N.push(act);
  }
  if (c.status === "reach") {
    const r = report({ cell: c, level: S.level, range: meta.depth_range, chance: fc?.chance }), dl = el("dl"); for (const [k, v] of [["Water starts here at", ft(r.start)], [S.now == null ? "Last river reading" : "River now", S.now != null ? ft(S.now) : fc ? ft(fc.river.level) : "Not available"], ["Chance this week", S.now >= r.start && S.now >= 20 ? "Already there" : r.chance == null || age() > 48 ? "Not available" : percent(r.chance)]]) { const d = el("div"); d.append(el("dt", k), el("dd", v)); dl.append(d); } N.push(dl);
    const d = el("section"); d.id = "depths"; d.append(el("h3", "How deep it could get here"), el("div", null, "fig"), el("p", null, "say"), el("div", null, "floods")); if (!c.checked) d.append(el("p", "Buildings or trees hide this spot from radar, so we couldn't check our map here.", "small")); N.push(d);
  }
  if (mapped && (roads.length || high || exitOf(spot) != null || spot.dry)) {
    const sec = el("section"), ol = el("ol", null, "near"); sec.append(el("h3", roads.length ? "Which nearby roads flood first" : "Getting out"));
    roads.forEach(r => { const li = el("li"), b = btn(null, () => { setLevel(Math.max(S.level, Math.ceil(r.level * 2) / 2)); map.flyTo({ center: [r.lon, r.lat], zoom: 14 }); }), wet = S.now != null && S.now >= r.level; b.append(el("strong", ft(r.level)), el("span", r.name), el("small", wet ? "May be under water now" : `${r.miles < .1 ? "Right here" : `${r.miles.toFixed(1)} mi away`}`)); if (wet) b.className = "wet"; li.append(b); ol.append(li); }); if (roads.length) sec.append(ol);
    const x = exitOf(spot); if (s.late) sec.append(el("p", "It may be too late to drive. Only use a road you can see is dry.")); else if (x != null) sec.append(el("p", `Drive out before the river reaches ${ft(x)}. That is 2 ft before our map shows water closing the last way out.`, "leave")); else if (spot.dry) sec.append(el("p", `Our map keeps a dry way out from here up to ${TOP} ft.`, "leave"));
    if (high) { const p = el("p", `Nearest ground our map keeps dry up to ${TOP} ft: ${high.miles < .1 ? "under 0.1" : high.miles.toFixed(1)} miles ${high.toward}, in a straight line. `); p.append(btn("Show it", () => map.flyTo({ center: [high.lon, high.lat], zoom: 14.5 }), "text")); sec.append(p); } N.push(sec);
  }
  if (c.pond && c.pond <= 20) N.push(el("p", `Rain alone could pool here from about ${c.pond} in. in a day (experimental).`, "small"));
  if (c.status !== "water") { const w = el("section"); w.id = "watch"; N.push(w); }
  if (!danger && mapped) { const i = el("section"); i.id = "cover"; N.push(i); }
  box.replaceChildren(...N); box.hidden = false; for (const id of ["status", "lower", "mine"]) $(id).hidden = true; depths(); watch(); mine(); if ($("cover")) cover();
  mark("high", high && high.miles >= .3 ? high : null); return s;
}
function close() { spot = null; pin?.remove(); pin = null; mark("high", null); $("place").hidden = true; $("status").hidden = $("lower").hidden = false; panel(); mine(); $("verdict").tabIndex = -1; $("verdict").focus({ preventScroll: true }); }
function mark(k, at) {
  if (k === "high") { highPin?.remove(); highPin = null; } else { homePin?.remove(); homePin = null; } if (!at || !map) return;
  const m = new maplibregl.Marker({ element: el("div", k === "high" ? "Higher ground" : null, k === "high" ? "tagpin" : "homepin"), anchor: k === "high" ? "bottom" : "center" }).setLngLat([at.lon, at.lat]).addTo(map); if (k === "high") highPin = m; else homePin = m;
}
function inspect(lon, lat, name) {
  const me = spot = { lon, lat, name: name || "The spot you picked" }; if (same(home, me) && home.exit !== undefined) Object.assign(me, { exit: home.exit, dry: home.dry }); const r = place(); wayOut(me).then(n => { if (!n || spot !== me) return; const at = document.activeElement, on = at?.closest?.("#place") && at.tagName === "H2"; place(); if (on) document.querySelector("#place h2").focus({ preventScroll: true }); }, () => { /* without roads the report still stands */ }); $("sheet").scrollTop = 0;
  if (!pin) { const e = el("div", null, "pin"); e.innerHTML = `<svg viewBox="0 0 40 52" aria-hidden="true"><path d="M20 50C6 32 3 26 3 19a17 17 0 0 1 34 0c0 7-3 13-17 31z" fill="${INK}" stroke="#fff" stroke-width="2.5"/><circle cx="20" cy="19" r="6" fill="#fff"/></svg>`; pin = new maplibregl.Marker({ element: e, anchor: "bottom" }).setLngLat([lon, lat]).addTo(map); } else pin.setLngLat([lon, lat]);
  return r;
}
function open(s, focus) { inspect(s.lon, s.lat, s.name); map.jumpTo({ center: [s.lon, s.lat], zoom: 13.4 }); if (phone() && focus) $("place").scrollIntoView(); if (focus) document.querySelector("#place h2").focus({ preventScroll: true }); }
const bare = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");
$("find").onsubmit = async e => {
  e.preventDefault(); const q = $("q").value.trim(), o = $("found"); if (!q) { $("q").focus(); return; }
  const known = [SAMPLE, home].find(k => k && bare(k.name) === bare(q)); if (known) { o.textContent = ""; return open(known, true); } o.textContent = "Searching…";
  try {
    const r = await Adapters.place(q, meta.bounds);
    if (!r) { o.textContent = "No match in this area. Try a street and city, or click the map."; return; }
    o.textContent = ""; open({ lon: r.lon, lat: r.lat, name: r.name.split(",").slice(0, /^\d/.test(r.name) ? 2 : 1).join("").trim() }, true);
  } catch { o.textContent = "Address search isn't responding. Click the spot on the map instead."; }
};
$("try").onclick = () => { $("q").value = SAMPLE.name; $("found").textContent = ""; open(SAMPLE, true); };

/* ---------- insurance: before or after a flood, never during one ---------- */
function cover() {
  const box = $("cover"), pick = (id, label, first, opts, val, f) => { const d = el("div", null, "field"), l = el("label", label), s = el("select"); s.id = l.htmlFor = id; s.append(new Option(first, "")); opts.forEach(([v, t]) => s.append(new Option(t, v))); s.value = val; s.onchange = () => { f(s.value); cover(); $(id).focus(); }; d.append(l, s); return d; };
  const N = [el("h3", "Before or after a flood: your insurance"), pick("plan", "What do you have?", "Choose your policy", PLANS.map(p => [p.id, p.name]), S.plan, v => { S.plan = v; S.firm = ""; })], p = PLANS.find(q => q.id === S.plan);
  if (p) {
    const list = (t, L, c) => { const d = el("div", null, c), u = el("ul"); u.append(...L.map(x => el("li", x))); d.append(el("h4", t), u); return d; }, tel = n => out(n, `tel:+1${n.replace(/\D/g, "")}`);
    if (p.firm) N.push(pick("firm", "Company (optional)", "Choose your company", [...FIRMS.map(f => [f[0], f[0]]), ["other", "Another company"]], S.firm, v => S.firm = v));
    const f = FIRMS.find(q => q[0] === S.firm), call = el("p", null, "call"); if (f) call.append(`${f[0]} flood policies: `, tel(f[1])); else if (S.firm === "other") call.append("Use the claims number on your policy.");
    N.push(el("p", p.answer, "answer")); if (S.firm) N.push(call); const g = el("div", null, "cols"); g.append(list("Can pay for", p.covers, "yes"), list("Doesn't pay for", p.not, "no")); N.push(g, el("h4", "Waiting period"), el("p", p.wait), list("Do now, before a flood", p.before), list("After a flood", p.claim), el("p", CAR.text));
    const c = el("ul", null, "phones"); p.call.forEach(([n, w]) => { const li = el("li"); li.append(tel(n), ` ${w}`); c.append(li); }); N.push(el("h4", "Who to call"), c);
    const src = el("p", "Sources: ", "small"); [...new Set([...p.sources, CAR.source, ...(p.firm ? ["firms"] : [])])].forEach((k, i) => { if (i) src.append(", "); src.append(out(SOURCES[k][0], SOURCES[k][1])); }); src.append("."); N.push(src);
  }
  box.replaceChildren(...N);
}

/* ---------- address watch: only while the page is open ---------- */
const store = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } } };
let home = null, last = store.get("fg-last");
const same = (a, b) => a && b && Math.abs(a.lon - b.lon) < 1e-4 && Math.abs(a.lat - b.lat) < 1e-4;
function spotAt(lon, lat) { const c = cellAt(lon, lat); return { level: c.status === "reach" ? c.start : null, levee: c.status === "levee" }; }
const status = () => decide({ spot: { ...spotAt(home.lon, home.lat), exit: exitOf(home) }, now: S.now, ours: fc?.days, ageHours: age(), official, minor: meta.categories.minor });
const nick = s => s.name.split(",")[0];
function words(r) {
  const who = { both: "Our forecast and the National Weather Service both expect", ours: "Our forecast expects", official: "The National Weather Service expects" }[r.by], by = r.when ? ` by ${day(r.when)}` : "", n = nick(home);
  const title = r.cut ? (r.when ? `Your way out of ${n} could close${by}` : `Your way out of ${n} may already be closed`) : r.nearby ? `River flooding forecast near ${n}${by}` : r.when ? `Flooding possible at ${n}${by}` : `The river is high enough to reach ${n}`;
  const why = r.when ? `${who} the Brazos to reach about ${ft(r.peak)}.` : `The Brazos is at a level that could ${r.cut ? "close the roads out" : "cause flooding there"}.`;
  return [title, `${why} ${r.cut ? `Our map keeps a dry way out only up to ${ft(r.need)}.` : r.nearby ? (r.levee ? "This address is behind a levee, which we assume holds." : "Our map doesn't show water reaching this address, but roads nearby could flood.") : `Water could reach this address from about ${ft(r.need)}.`}`];
}
function showAlert(title, body, test) {
  const b = $("alarm"), n = el("p", "Check with officials before you act: ", "small"), a = el("div", null, "act"); n.append(out("National Weather Service", "https://water.noaa.gov/gauges/rmot2"), " and ", out("Fort Bend County", "https://www.fbcoem.org/"), ".");
  if (!test && home) a.append(btn("See what to do", () => { b.hidden = true; open(home, true); }, "btn danger")); a.append(btn("Dismiss", () => { b.hidden = true; }, "btn quiet"));
  b.replaceChildren(...(test ? [el("p", "Test only", "tag")] : []), el("strong", title), el("p", body), a, n); b.hidden = false;
}
function notify(title, body) {
  if (!("Notification" in window) || Notification.permission !== "granted") return false;
  try { const n = new Notification(title, { body: `${body} Check official warnings.`, tag: "floodguard" }); n.onclick = () => { focus(); n.close(); }; return true; } catch { return false; }  // some phones block this; the alert on the page still shows
}
function checkAlert() {
  if (!home || !flood) return; const r = status();
  if (r.state === "unknown" || (last && r.state === "clear" && r.partial)) return;  // only both forecasts together can clear an alert
  if (r.state !== "alert") { if (last) store.set("fg-last", last = null); $("alarm").hidden = true; return; }
  const [t, b] = words(r), fresh = shouldNotify(r, last); if (fresh) { last = { peak: r.peak, at: Date.now() }; store.set("fg-last", last); notify(t, b); }
  if ((fresh || !checkAlert.shown) && !same(spot, home)) showAlert(t, b); checkAlert.shown = true;
}
function setHome(s) { home = s; last = null; checkAlert.shown = false; store.set("fg-last", null); $("alarm").hidden = true; mark("home", s); return Session.setAddress(s && { lon: s.lon, lat: s.lat, name: s.name }); }
/** The saved address on the front page: its answer, one click from the details. */
function mine() {
  const box = $("mine"); box.hidden = !home || !!spot; $("try").hidden = same(home, SAMPLE) || same(spot, SAMPLE); if (!home || spot) return; const { s } = assess(home), b = btn(null, () => open(home, true), `card ${s.tone}`);
  b.append(el("span", nick(home), "where"), el("strong", s.title), el("span", s.tone === "calm" ? "See details" : "What to do", "go")); box.replaceChildren(b);
}
function watch(note) {
  const box = $("watch"); if (!box) return; const on = same(home, spot), r = on ? status() : null, seen = "Notification" in window ? Notification.permission : "none", N = [el("h3", "Get warned")], t = spotAt(spot.lon, spot.lat);
  const act = el("div", null, "act"); act.append(out("Sign up for county alerts", ALERTS.county, "btn quiet"));
  N.push(el("p", `Fort Bend County sends official emergency alerts by phone, text and email. You can also text ${ALERTS.text[0]} to ${ALERTS.text[1]}.`), act);
  if (on) {
    const say = r.state === "unknown" ? "We can't check right now because the forecasts aren't loading. This is not an all clear." : r.state === "alert" ? words(r)[0] + "." : last && r.partial ? "An earlier alert still stands. One of our two forecasts isn't loading, so we can't clear it." : `No alert now. The river is forecast to peak at ${ft(r.peak)}; we alert at ${ft(r.need)}.${r.partial ? " Only one of our two forecasts is loading." : ""}`;
    N.push(el("p", `We are watching ${nick(home)}. ${say}`), el("p", `This check works only while FloodGuard is open in this browser. ${seen === "granted" ? "Your browser will notify you." : "Browser notifications are off, so alerts show on this page only."}${t.level == null ? " River water isn't mapped at this address, so we alert at flood level." : ""}`, "small"));
    const a = el("div", null, "act"); a.append(btn("Send a test alert", () => { const q = "Test alert", b = `This is how an alert for ${nick(home)} would look. No flooding is forecast by this message.`; notify(q, b); showAlert(q, b, true); }, "btn quiet"), btn("Stop watching", () => { setHome(null); watch(); }, "text")); N.push(a);
  } else if (!["outside", "unmodeled"].includes(cellAt(spot.lon, spot.lat).status)) {
    act.append(btn("Watch this address here", async () => {
      const ok = setHome({ ...spot }); if ("Notification" in window && Notification.permission === "default") try { await Notification.requestPermission(); } catch { /* page alerts still work */ }
      watch(ok ? null : "This browser won't save the address, so it is forgotten when you close the page."); checkAlert();
    }, "btn quiet"));
    N.push(el("p", `Watching compares each new forecast with this address while FloodGuard is open.${home ? ` It replaces ${nick(home)}.` : ""}`, "small"));
  }
  if (note) N.push(el("p", note, "small")); box.replaceChildren(...N);
}

async function live() {
  S.checked = Date.now(); const [r, o, f, z] = await Promise.allSettled([Adapters.river(), Adapters.official(), Adapters.forecast(), Adapters.satellite()]);
  sat = z.status === "fulfilled" ? z.value : sat;
  if (r.status === "fulfilled" && Date.now() - new Date(r.value.time) < 12 * 36e5) S.now = r.value.level;
  else S.now = null; official = o.status === "fulfilled" ? o.value : []; if (f.status === "fulfilled") fc = f.value;
}
async function start() {
  const user = header("map.html"); home = user?.address ?? store.get("fg-home"); const asked = spotFromUrl(); if (home) $("q").value = home.name; else if (!user) $("q").value = "";
  const files = Promise.all([Adapters.meta(), Adapters.areas(), ...["flood.png", "pond.png", "depth.png"].map(n => pixels(Adapters.file(n)))]), feeds = live();
  [meta, areas, flood, pond, depth] = await files; [W, H] = meta.size; S.level = LO;
  const [w, s, e, n] = meta.bounds;
  map = new maplibregl.Map({ container: "map", style: "https://tiles.openfreemap.org/styles/positron", bounds: [[-95.90, 29.50], [-95.60, 29.66]], maxBounds: [[w, s], [e, n]], cooperativeGestures: phone(), attributionControl: { compact: true } });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right"); layers(); map.once("error", e => { if (!ready && /styles\//.test(e.error?.url ?? e.error?.message ?? "")) map.setStyle({ version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#f1f5f7" } }] }); }); // no street map: still show the flood map
  map.dragRotate.disable(); map.touchZoomRotate.disableRotation();
  map.on("load", () => {
    const label = map.getStyle().layers.find(l => l.type === "symbol")?.id;
    const mix = new Uint8Array(flood.length); for (let p = 0; p < mix.length; p += 4) { mix[p] = flood[p]; mix[p + 1] = flood[p + 1]; mix[p + 2] = flood[p + 2]; mix[p + 3] = pond[p]; }
    water = floodLayer({ data: mix, W, H, bounds: meta.bounds, rgb: RGB, hidden: () => LAY.on === "radar" }); paint(); map.addLayer(water, label);
    ready = true; satellites(); layers();
    map.addSource("areas", { type: "geojson", data: areas.geo });
    map.addLayer({ id: "pick", type: "line", source: "areas", filter: ["==", ["get", "i"], S.area ?? -1], paint: { "line-color": INK, "line-width": 2.5 } }, label);
  });
  map.on("click", ev => { $("q").value = ""; $("found").textContent = ""; inspect(ev.lngLat.lng, ev.lngLat.lat); });
  const T = ["people", "order", "storm"]; T.forEach((k, i) => { $(`t-${k}`).onclick = () => tab(k); $(`t-${k}`).onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); tab(T[(i + d + 3) % 3], true); } }; });
  $("more").onclick = () => { S.all = !S.all; ranking(); };
  if (phone()) $("key-box").open = false;
  wireStaff(); new ResizeObserver(staff).observe($("staff")); jumps(); order(); tab("people"); mark("home", home); await feeds; layers(); await exits(); const urgent = !asked && home && assess(home).s.tone === "danger"; if (urgent) { follow(); open(home); } refresh(); // a report that is already open says it all: no pop-up on top
  if (asked) { if (asked.level != null) setLevel(asked.level, true); open(asked, true); }
  setInterval(freshness, 6e4); setInterval(async () => { await live(); await exits(); refresh(); }, 9e5);
  document.addEventListener("visibilitychange", async () => { if (!document.hidden && Date.now() - S.checked > 9e5) { await live(); await exits(); refresh(); } });
}
start().catch(e => { console.error(e); $("verdict").textContent = "The map data didn't load"; $("live").textContent = "Refresh the page to try again."; });
