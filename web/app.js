"use strict";
import { decide, shouldNotify } from "./alert.js";
import { facts, latest } from "./ai.js";
import { report } from "./report.js";
import { floodLayer } from "./floodlayer.js";
const $ = id => document.getElementById(id), LO = 5, HI = 58, NONE = 255;
const RGB = { likely: [7, 82, 143, 215], possible: [92, 168, 212, 170], levee: [120, 100, 70, 120], street: [122, 63, 152, 215], out: [234, 241, 244, 150] };
let meta, areas, fc, sat = null, official = [], flood, pond, depth, W, H, map, water, pin, spot = null;
const S = { level: LO, rain: 0, sort: "people", area: null, now: null, touched: false };
const ft = v => `${(+v).toFixed(1).replace(/\.0$/, "")} ft`;
const el = (t, txt, cls) => { const e = document.createElement(t); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; };
const day = d => new Date(d).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });
const clock = d => new Date(d).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" });

async function pixels(url) {
  const i = new Image(); i.src = url; await i.decode();
  const c = document.createElement("canvas"); c.width = i.width; c.height = i.height;
  const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(i, 0, 0);
  return x.getImageData(0, 0, i.width, i.height).data;
}
const category = s => { const c = meta.categories; return s >= c.major ? "major flooding" : s >= c.moderate ? "moderate flooding" : s >= c.minor ? "minor flooding" : "below flood level"; };
/* ---------- map picture ---------- */
function paint() { water?.set(S.level * meta.q, S.rain * 10, LAY.on === "color"); }

/* ---------- river gauge staff: the main control ---------- */
function staff() {
  const box = $("staff"), h = box.clientHeight, w = box.clientWidth, X = 44, PW = w - X - 8, top = 14, bot = h - 8; if (h < 60) return;
  const Y = v => bot - (v - LO) / (HI - LO) * (bot - top), lvl = S.level, y = Y(lvl), ink = "#0e2230";
  let s = `<svg width="${w}" height="${h}" aria-hidden="true"><rect x="${X}" y="${top}" width="${PW}" height="${bot - top}" fill="#eaf1f4"/><rect x="${X}" y="${y}" width="${PW}" height="${bot - y}" fill="#1b78bd"/>`;
  for (let v = LO; v < HI; v++) { const k = v % 5 ? 9 : 16; s += `<rect x="${X - k - 2}" y="${Y(v + .5)}" width="${k}" height="${Y(v) - Y(v + .5)}" fill="${ink}"/>`; }
  for (let v = 10; v < HI; v += 10) s += `<text x="${X - 21}" y="${Y(v) + 5}" font-size="15" text-anchor="end" fill="${ink}">${v}</text>`;
  const tick = (v, c) => `<path d="M${X} ${Y(v)}H${X + PW}" stroke="${c}" stroke-width="2.5" stroke-dasharray="4 3"/>`; s += tick(meta.categories.minor, "#b3261e");
  if (S.now != null) s += tick(S.now, ink);
  s += `<rect x="${X - 20}" y="${y - 6}" width="${PW + 25}" height="12" rx="2" fill="#ffd23f" stroke="${ink}" stroke-width="2"/></svg>`;
  box.innerHTML = s; box.setAttribute("aria-valuenow", lvl); box.setAttribute("aria-valuetext", `${ft(lvl)}, ${category(lvl)}`);
}
function setLevel(v) { S.touched = true; S.level = Math.min(HI, Math.max(LO, Math.round(v * 2) / 2)); draw(); }
function wireStaff() {
  const b = $("staff"); let on = false, raf = 0;
  const go = e => { const r = b.getBoundingClientRect(), v = LO + (r.bottom - 12 - e.clientY) / (r.height - 24) * (HI - LO); cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setLevel(v)); };
  b.onpointerdown = e => { on = true; b.setPointerCapture(e.pointerId); go(e); };
  b.onpointermove = e => on && go(e);
  b.onpointerup = b.onpointercancel = () => on = false;
  b.onkeydown = e => { const k = { ArrowUp: .5, ArrowRight: .5, ArrowDown: -.5, ArrowLeft: -.5, PageUp: 5, PageDown: -5 }[e.key]; if (k) { e.preventDefault(); setLevel(S.level + k); } else if (e.key === "Home" || e.key === "End") { e.preventDefault(); setLevel(e.key === "Home" ? LO : HI); } };
}

/* ---------- outlook: verdict and chart ---------- */
const short = d => new Date(`${d.slice(0, 10)}T12:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const weekday = d => new Date(`${d.slice(0, 10)}T12:00`).toLocaleDateString("en-US", { weekday: "short" });
const top = (a, k) => a.reduce((x, y) => y[k] > x[k] ? y : x);
const inch = v => v > 0 && v < .1 ? "under 0.1 in" : `${(+v).toFixed(1).replace(/\.0$/, "")} in`;
function freshness() {
  if (!fc) return $("fresh").textContent = "Forecast not available";
  const m = Math.max(0, Math.round((Date.now() - new Date(fc.made)) / 6e4)), t = m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`;
  $("fresh").textContent = `Forecast updated ${t}${m > 720 ? ". It is out of date." : ""}`;
}
function outlook() {
  const f = fc; freshness();
  if (!f) { $("verdict").textContent = "Our forecast isn't available right now"; $("live").textContent = "You can still try river levels on the map. Check water.noaa.gov for the official forecast."; return; }
  const p = top(f.days, "level"), r = top(f.rain, "inches"), minor = meta.categories.minor, o = official.length ? top(official, "level") : null, hi = Math.max(p.level, o?.level ?? 0), hrs = (Date.now() - new Date(f.made)) / 36e5;
  $("verdict").textContent = S.now >= minor ? "The Brazos is flooding now" : hi >= minor ? `River flooding possible by ${weekday(p.level >= minor ? f.days.find(d => d.level >= minor).day : official.find(x => x.level >= minor).time)}` : p.high >= minor ? "River flooding can't be ruled out this week" : r.inches >= 3 ? `Street flooding possible ${weekday(r.day)}` : o ? `No river flooding expected through ${short(f.days.at(-1).day)}` : `Our AI expects no river flooding through ${short(f.days.at(-1).day)}`;
  $("live").textContent = `${hrs > 12 ? `This forecast is ${Math.round(hrs)} hours old. ` : ""}The Brazos at Richmond is at ${ft(S.now ?? f.river.level)}. It floods at ${ft(minor)}. ${o ? "" : "The official forecast isn't loading, so check water.noaa.gov. "}${r.inches < .05 ? "No real rain is forecast here." : `The most rain in one day is ${inch(r.inches)}, on ${weekday(r.day)}.`}`;
  const pc = f.chance?.find(c => c[0] === minor)?.[1], hedge = pc == null ? "" : pc < .01 ? "under 1%" : pc > .99 ? "over 99%" : `${Math.round(pc * 100)}%`;
  if (hedge) $("live").textContent += ` Our AI puts the chance of river flooding this week at ${hedge}.`;
}
function follow() { const f = fc; if (!f) return; const o = official.length ? top(official, "level").level : 0, v = Math.max(top(f.days, "level").level, f.river.level, S.now ?? 0, o); S.touched = false; S.level = Math.min(HI, Math.max(LO, Math.round(v * 2) / 2)); S.rain = Math.min(20, Math.round(top(f.rain, "inches").inches)); }

/* ---------- neighborhoods ---------- */
const idx = (levels, v) => { let i = -1; levels.forEach((l, j) => { if (l <= v) i = j; }); return i; };
function hits(a) {
  const i = idx(areas.river, S.level), j = idx(areas.rain, S.rain), g = (k, n) => n < 0 ? 0 : a[k][n];
  return { river: g("possible", i), likely: g("likely", i), street: g("pond", j), br: g("bpossible", i), bs: g("bpond", j), depth: g("depth", i) };
}
const SORT = {
  people: ["Estimated people in buildings the water could reach.", h => h.river + h.street, h => `${(h.river + h.street).toLocaleString()} people`],
  need: ["People reached, weighted up where more residents are older, disabled, on low incomes or without a car.", (h, a) => (h.river + h.street) * (.5 + (a.svi ?? .5)), (h, a) => a.svi == null ? "No index" : `Index ${Math.round(a.svi * 100)} of 100`],
  depth: ["Typical depth of river water at the buildings it reaches.", h => h.br >= 3 ? h.depth : 0, h => `${ft(h.depth)} deep`],
  street: ["People in buildings where rain could pool. Experimental.", h => h.street, h => `${h.street.toLocaleString()} people`]
};
function ranking(all) {
  const [help, score, label] = SORT[S.sort]; $("sorthelp").textContent = help;
  const R = areas.rows.map((a, i) => ({ a, i, h: hits(a) })).map(r => ({ ...r, s: score(r.h, r.a) })).filter(r => r.s > 0).sort((x, y) => y.s - x.s), mx = R[0]?.s;
  const li = R.slice(0, all ? 99 : 5).map(r => {
    const l = el("li"), b = el("button"), bar = el("span", null, "bar"), p = el("i"), q = el("i"), t = r.h.river + r.h.street || 1, w = r.s / mx * 100;
    const st = S.sort === "street" ? 1 : S.sort === "depth" ? 0 : r.h.street / t; p.style.width = `${w * (1 - st)}%`; q.style.width = `${w * st}%`; bar.append(p, q);
    b.append(el("span", r.a.name, "n"), el("span", label(r.h, r.a)), bar); b.setAttribute("aria-pressed", S.area === r.i); b.onclick = () => pick(r.i, true); l.append(b); return l;
  });
  if (!R.length) li.push(el("li", "No buildings are in reach at this level. Try a major flood above, or drag the river up.", "none")); $("sorthelp").hidden = !R.length;
  if (!all && R.length > 5) { const l = el("li"), b = el("button", `Show all ${R.length}`, "more"); b.onclick = () => ranking(true); l.append(b); li.push(l); }
  $("areas").replaceChildren(...li);
}
function detail() {
  const d = $("detail"), a = areas.rows[S.area]; d.hidden = !a; if (map?.getLayer("pick")) map.setFilter("pick", ["==", ["get", "i"], S.area ?? -1]); if (!a) return;
  const h = hits(a), pc = v => `${Math.round(v * 100)}%`, L = [];
  L.push(h.br ? `River: about ${h.br.toLocaleString()} of ${a.bld.toLocaleString()} buildings in reach, typically ${h.depth < .5 ? "under 1 ft" : ft(h.depth)} deep` : "River: no buildings in reach at this level");
  const ck = a.bcreek[idx(areas.river, S.level)] || 0; if (ck) L.push(`Less certain: about ${ck.toLocaleString()} more buildings that water could reach only along a creek`);
  L.push(S.rain ? `Street water (experimental): about ${h.bs.toLocaleString()} buildings near low spots` : "Street water: no rain set");
  if (a.levee > .05) L.push(`${pc(a.levee)} of buildings are behind a levee, which we assume holds`);
  L.push(`${pc(a.old)} are 65 or older, ${pc(a.dis)} have a disability, ${pc(a.nocar)} of homes have no car`);
  if (a.sites.length) L.push(`Schools and services here: ${a.sites.slice(0, 5).join(", ")}${a.sites.length > 5 ? ` and ${a.sites.length - 5} more` : ""}`);
  const u = el("ul"); u.append(...L.map(t => el("li", t))); const b = el("button", "Close"); b.onclick = () => { S.area = null; ranking(); detail(); };
  d.replaceChildren(el("h3", a.name), u, b);
}
function pick(i, fly) { S.area = i; ranking(); detail(); const a = areas.rows[i]; if (fly) { map.flyTo({ center: [a.lon, a.lat], zoom: 12.6 }); if (innerWidth <= 760) $("map-view").scrollIntoView(); } }

/* ---------- side panel ---------- */
function row(name, item) {
  const li = el("li"), b = el("button"), likely = item.likely <= S.level * meta.q;
  b.append(el("span", name), el("span", likely ? "Likely" : "Possible", likely ? "likely" : ""));
  b.onclick = () => { map.flyTo({ center: [item.lon, item.lat], zoom: 14 }); inspect(item.lon, item.lat, name); };
  li.append(b); return li;
}
function panel() {
  const lvl = S.level, q = lvl * meta.q, hit = r => Math.min(r.likely, r.possible) <= q;
  $("level").textContent = `Hardest hit with the river at ${ft(lvl)}`; $("rain").value = S.rain; $("rain").style.setProperty("--p", `${S.rain * 5}%`); $("docktitle").textContent = `River at ${ft(lvl)}: ${category(lvl)}`; $("rainout").textContent = S.rain ? `${S.rain} in` : "None";
  const imp = meta.impacts.filter(i => i.stage <= lvl).sort((a, b) => b.stage - a.stage)[0], p = $("impact"); $("d-nws").hidden = !imp;
  if (imp) { $("nws").textContent = `Weather Service: what floods at ${ft(imp.stage)}`; p.textContent = imp.statement.trim(); }
  document.querySelectorAll("[data-jumps] button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v ? S.touched && +b.dataset.v === lvl : !S.touched));
  const fill = (id, items, one, many) => { $(id).replaceChildren(...items); $(`d-${id}`).querySelector("summary").textContent = items.length ? `${items.length} ${items.length > 1 ? many : one} the river could reach` : `No ${many} in the river's reach`; };
  fill("roads", meta.roads.filter(hit).map(r => row(r.name, r)), "main road", "main roads");
  fill("places", meta.places.filter(r => !r.levee && hit(r)).map(r => row(r.name, r)), "school or emergency service", "schools and emergency services");
  ranking(); detail();
}
function jumps() {
  document.querySelectorAll("[data-jumps]").forEach(box => {
    const J = [["Minor flood", meta.categories.minor], ["Major flood", meta.categories.major], ["Harvey", 55, 55.19]].map(([t, v, r]) => { const b = el("button", t); b.append(el("small", ft(r ?? v))); b.dataset.v = v; b.onclick = () => setLevel(v); return b; });
    const f = el("button", "This week"); f.append(el("small", "forecast")); f.onclick = () => { follow(); draw(); }; box.replaceChildren(f, ...J);
  });
}
function legend() {
  const c = a => `rgba(${a[0]},${a[1]},${a[2]},${a[3] / 255})`, hatch = `repeating-linear-gradient(135deg,${c(RGB.levee)} 0 3px,transparent 3px 8px)`;
  const L = [[c(RGB.likely), "Flooding likely", true], [c(RGB.possible), "Flooding possible"], ...(S.rain ? [[c(RGB.street), "Rain could pool (experimental)"]] : []), [hatch, "Behind a levee, no depth"], [c([200, 212, 219, 255]), "Too far away to model"]];
  $("legend").replaceChildren(...L.map(([b, t, ai]) => { const li = el("li"), i = el("i"); i.style.background = b; li.append(i, t); if (ai) li.append(el("b", "AI", "ai")); return li; }));
}
const LAY = { on: "map", names: { map: "Map", color: "Satellite", radar: "Radar" } };
let ready = false; // the map and the satellite feed can arrive in either order
function satellites() {
  if (!sat || !ready || LAY.on === "map") return; const [a, b, c, d] = sat.box, box = [[a, d], [c, d], [c, b], [a, b]];
  for (const [id, f] of [["color", "color.jpg"], ["radar", "radar.jpg"], ["water", "water.png"]]) if (!map.getSource(`sat-${id}`)) { map.addSource(`sat-${id}`, { type: "image", url: `${Adapters.file(f)}?t=${encodeURIComponent(sat[id === "color" ? "color" : "radar"]?.time || "")}`, coordinates: box }); map.addLayer({ id: `sat-${id}`, type: "raster", source: `sat-${id}`, layout: { visibility: "none" }, paint: { "raster-fade-duration": 0 } }, "flood"); }
}
function layers() {
  $("layers").replaceChildren(...Object.entries(LAY.names).filter(([k]) => k === "map" || sat?.[k]).map(([k, t]) => { const b = el("button", t); b.setAttribute("aria-pressed", LAY.on === k); b.onclick = () => { LAY.on = k; satellites(); layers(); [...$("layers").children].find(q => q.textContent === t).focus(); }; return b; }));
  const show = (id, v) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", v ? "visible" : "none"); show("sat-color", LAY.on === "color"); show("sat-radar", LAY.on === "radar"); show("sat-water", LAY.on === "radar"); paint(); map.triggerRepaint();
  const p = $("shot"); p.hidden = LAY.on === "map"; $("key-box").hidden = LAY.on === "radar"; if (LAY.on === "map") return;
  p.textContent = LAY.on === "color" ? `Photo from space taken ${day(sat.color.time)}. The blue is our forecast map, not water in the photo.` : `Radar pass on ${day(sat.radar.time)}. AI marked known water in blue and new water in red.`;
}
function draw() { staff(); legend(); panel(); paint(); if (spot) place(); }
function refresh() { if (!S.touched) follow(); draw(); outlook(); latest({ fc, official, now: S.now, minor: meta.categories.minor, sat }); alertPanel(); checkAlert(); }

/* ---------- look up a spot ---------- */
function cell(lon, lat) {
  const m = maplibregl.MercatorCoordinate.fromLngLat([lon, lat]), R = 20037508.342789244, X = m.x * 2 * R - R, Y = R - m.y * 2 * R, [w, s, e, n] = meta.merc;
  const i = Math.floor((X - w) / (e - w) * W), j = Math.floor((n - Y) / (n - s) * H);
  return i < 0 || j < 0 || i >= W || j >= H ? -1 : (j * W + i) * 4;
}
function cellAt(lon, lat) {
  const p = cell(lon, lat); if (p < 0) return { status: "outside" };
  const L = flood[p], P = Math.min(flood[p + 1], L), F = flood[p + 2], status = F & 1 ? "levee" : F & 8 ? "water" : !(F & 2) ? (F & 16 ? "dry" : "unmodeled") : P === NONE ? "dry" : "reach";
  return { status, start: P === NONE ? null : P / meta.q, likely: L !== NONE, own: depth[p] / meta.q, rise: depth[p + 1] / 100, checked: !!(F & 4), creek: !!(F & 32), pond: pond[p] === NONE ? null : Math.max(1, Math.round(pond[p] / 10)) };
}
/* water against a person and a car, to scale */
function figure(d, lo, hi) {
  const top = Math.max(7, Math.ceil(hi) + 1), k = 168 / top, g = 176, y = g - d * k, w = 350, r = w - 40;
  const person = `<g transform="translate(58 ${g}) scale(${k / 26})"><circle cy="-139" r="10"/><path d="M-13 -124q13 -8 26 0l3 55h-6l-2 -31v39l1 61h-8l-1 -55l-1 55h-8l1 -61v-39l-2 31h-6z"/></g>`;
  const car = `<g transform="translate(${k > 18 ? 120 : 100} ${g}) scale(${k / 26})"><path d="M4 -14v-36q2 -10 24 -13l26 -32q5 -6 16 -6h44q14 0 21 8l20 31q26 3 27 17v31z"/><g fill="#0e2230" stroke="#fff" stroke-width="3"><circle cx="42" cy="-16" r="16"/><circle cx="142" cy="-16" r="16"/></g></g>`;
  let t = ""; for (let v = 0, st = top > 14 ? 5 : top > 8 ? 2 : 1; v <= top; v += st) t += `<path d="M${r} ${g - v * k}h10" stroke="#0e2230" stroke-width="2"/><text x="${r + 15}" y="${g - v * k + 4}">${v}</text>`;
  const f = el("figure"); f.innerHTML = `<svg viewBox="0 0 ${w} 184" role="img" aria-label="${d == null ? "" : `Water about ${Math.round(d)} feet deep next to a person and a car`}"><g fill="#0e2230">${person}${car}</g><rect x="0" y="${g - hi * k}" width="${r}" height="${(hi - d) * k}" fill="#74b5d8" opacity=".3"/><rect x="0" y="${y}" width="${r}" height="${d * k}" fill="#1b78bd" opacity=".6"/><path d="M0 ${y}H${r}" stroke="#07528f" stroke-width="3"/><path d="M0 ${g}H${r + 10}" stroke="#0e2230" stroke-width="2.5"/>${t}</svg>`; return f;
}
const pct = p => p < .01 ? "under 1%" : p > .99 ? "over 99%" : `about ${Math.round(p * 100)}%`;
function place() {
  const c = cellAt(spot.lon, spot.lat), wk = fc && Date.now() - new Date(fc.made) < 48 * 36e5 ? Math.max(top(fc.days, "level").level, S.now ?? 0, official.length ? top(official, "level").level : 0) : official.length ? top(official, "level").level : null;
  const r = report({ cell: c, level: S.level, week: wk, minor: meta.categories.minor, range: meta.depth_range, chance: fc?.chance }), box = $("place"), N = [];
  const x = el("button", "Back to the forecast", "back"); x.onclick = () => { spot = null; pin?.remove(); pin = null; box.hidden = true; $("home").hidden = false; candidate = null; if (!home) alertPanel(); };
  N.push(x, el("p", spot.name || "The spot you picked", "where"), el("h2", r.title)); if (r.urgent) N.push(el("p", "This week's forecast is high enough to reach this spot.", "urgent"));
  if (c.status === "reach") {
    N.push(el("p", `With the river at ${ft(S.level)}${S.touched ? "" : ", this week's highest level"}.`, "small"));
    const show = r.wet ? r : null; if (show) N.push(figure(show.depth, show.low, show.high), el("p", "Paler water shows how much deeper it could be.", "small"));
  }
  N.push(el("p", r.text)); if (r.chance != null) { const p = el("p", ` There is ${/^(under|over)/.test(pct(r.chance)) ? "an" : "a"} ${pct(r.chance)} chance of the river getting that high in the next seven days.`.replace("an under", "an under")); p.prepend(el("b", "AI", "ai")); p.lastChild.textContent = `Chance of the river getting that high in the next seven days: ${pct(r.chance)}.`; N.push(p); }
  if (r.levels.length) {
    const t = el("table", null, "levels"), b = el("tbody"); r.levels.forEach(l => { const q = el("tr"), th = el("th", `${l.label}, ${ft(l.level)}`), v = l.depth == null ? "Dry" : `${Math.floor(l.low)} to ${Math.ceil(l.high)} ft`; th.scope = "row"; q.append(th, el("td", v)); b.append(q); }); t.append(b); N.push(el("h3", "How deep it could get here"), t);
  }
  if (c.pond) N.push(el("p", `Rain could also pool here, from about ${c.pond} in. in a day (experimental).`, "small"));
  if (c.status === "reach" && !c.checked) N.push(el("p", "Buildings or trees hide this spot from radar, so we couldn't check our map here.", "small"));
  const ol = el("ol", null, "steps"); r.steps.forEach(s => { const li = el("li"), d = el("div"); d.append(el("strong", s.title), s.text); li.append(d); ol.append(li); });
  N.push(el("h3", r.urgent ? "What to do now" : r.wet ? "What to do if this is forecast" : "What to do next"), ol);
  const off = el("p", null, "small"), a = el("a", "National Weather Service"), f2 = el("a", "Fort Bend County"); a.href = "https://water.noaa.gov/gauges/rmot2"; f2.href = "https://www.fbcoem.org/"; off.append("Student prototype, not an official warning. Always check the ", a, " and ", f2, "."); N.push(off);
  box.replaceChildren(...N); box.hidden = false; $("home").hidden = true; return r;
}
function inspect(lon, lat, name) {
  spot = { lon, lat, name }; const r = place(); $("sheet").scrollTop = 0;
  if (!pin) { const e = el("div", null, "pin"); e.innerHTML = `<svg viewBox="0 0 40 52" aria-hidden="true"><path d="M20 50C6 32 3 26 3 19a17 17 0 0 1 34 0c0 7-3 13-17 31z" fill="#ffd23f" stroke="#0e2230" stroke-width="3"/><circle cx="20" cy="19" r="6" fill="#0e2230"/></svg>`; pin = new maplibregl.Marker({ element: e, anchor: "bottom" }); pin.setLngLat([lon, lat]).addTo(map); } else pin.setLngLat([lon, lat]);
  candidate = !["outside", "water", "unmodeled"].includes(cellAt(lon, lat).status) ? { name: name || "the spot you picked", lon, lat } : null; if (!home) alertPanel(); return r;
}
$("find").onsubmit = async e => {
  e.preventDefault(); const q = $("q").value.trim(), out = $("found"); if (!q) return; out.textContent = "Searching…"; candidate = null;
  try {
    const r = await Adapters.place(q, meta.bounds);
    if (!r) { out.textContent = "No match in this area. Try a street and city, or click the map."; return; }
    const nm = r.name.split(",").slice(0, 2).join("").replace(/^(\d+),?\s+/, "$1 ").trim(), q0 = inspect(r.lon, r.lat, nm);
    map.jumpTo({ center: [r.lon, r.lat], zoom: 14 }); out.textContent = ""; (innerWidth <= 760 ? $("place") : $("map-view")).scrollIntoView();
  } catch { out.textContent = "Address search isn't responding. Click the spot on the map instead."; }
};
/* ---------- address alert: only while the app is open ---------- */
const store = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } } };
let candidate = null, home = store.get("fg-home"), last = store.get("fg-last");
function spotAt(lon, lat) { const p = cell(lon, lat); if (p < 0) return null; const v = Math.min(flood[p], flood[p + 1]); return { level: flood[p + 2] & 1 || v === NONE ? null : v / meta.q, levee: !!(flood[p + 2] & 1) }; }
function status() {
  const spot = spotAt(home.lon, home.lat), minor = meta.categories.minor;
  return decide({ spot, now: S.now, ai: fc?.days, aiAgeHours: fc ? (Date.now() - new Date(fc.made)) / 36e5 : Infinity, official, minor });
}
function words(r) {
  const who = { both: "Our AI and the National Weather Service both expect", ai: "Our AI expects", official: "The National Weather Service expects" }[r.by], by = r.when ? ` by ${day(r.when)}` : "";
  const title = r.nearby ? `River flooding forecast near ${home.name}${by}` : r.when ? `Flooding possible at ${home.name}${by}` : `The river is high enough to reach ${home.name}`;
  const why = r.when ? `${who} the Brazos to reach about ${ft(r.peak)}.` : `The Brazos is at a level that could cause flooding there.`;
  return [title, `${why} ${r.nearby ? (r.levee ? "This address is behind a levee, which we assume holds." : "Our map doesn't show water reaching this address, but roads nearby could flood.") : `Water could reach this address from about ${ft(r.need)}.`}`];
}
function showAlert(title, body, tag) {
  const b = $("alarm"), n = el("p", "Check with officials before you act: "), a = el("a", "National Weather Service"), c = el("a", "Fort Bend County"), x = el("button", "Dismiss");
  a.href = "https://water.noaa.gov/gauges/rmot2"; c.href = "https://www.fbcoem.org/"; n.append(a, " and ", c, "."); x.onclick = () => { b.hidden = true; };
  b.replaceChildren(...(tag ? [el("p", tag, "tag")] : []), el("strong", title), el("p", body), n, x); b.hidden = false;
}
function notify(title, body) {
  if (!("Notification" in window) || Notification.permission !== "granted") return false;
  try { const n = new Notification(title, { body: `${body} Check official warnings.`, tag: "floodguard" }); n.onclick = () => { focus(); n.close(); }; return true; } catch { return false; }  // some phones block this; the alert on the page still shows
}
function checkAlert() {
  if (!home || !flood) return; const r = status();
  if (r.state === "unknown" || (last && r.state === "clear" && r.partial)) return;  // only both forecasts together can clear an alert
  if (r.state !== "alert") { if (last) store.set("fg-last", last = null); $("alarm").hidden = true; return; }
  const [t, b] = words(r);
  const fresh = shouldNotify(r, last); if (fresh) { last = { peak: r.peak, at: Date.now() }; store.set("fg-last", last); notify(t, b); }
  if (fresh || !checkAlert.shown) { checkAlert.shown = true; showAlert(t, b); }
}
function alertPanel() {
  const box = $("watch"), btn = (t, f, c) => { const b = el("button", t, c); b.type = "button"; b.onclick = f; return b; };
  if (home) {
    const r = status(), seen = "Notification" in window ? Notification.permission : "none", spot = spotAt(home.lon, home.lat);
    const say = r.state === "unknown" ? "We can't check right now because the forecasts aren't loading. This is not an all clear." : r.state === "alert" ? words(r)[0] + "." : last && r.partial ? "An earlier alert still stands. One of our two forecasts isn't loading, so we can't clear it." : `No alert now. The river is forecast to peak at ${ft(r.peak)}; we alert at ${ft(r.need)}.${r.partial ? " Only one of our two forecasts is loading." : ""}`;
    box.replaceChildren(el("h3", `Watching ${home.name}`), el("p", say), el("p", `Works only while FloodGuard is open in this browser. ${seen === "granted" ? "Your browser will notify you." : "Browser notifications are off, so alerts show on this page only."}${spot.levee || spot.level == null ? " River water isn't mapped at this address, so we alert at flood level." : ""}`, "small"),
      btn("Send a test alert", () => { const t = "Test alert", b = `This is how an alert for ${home.name} would look. No flooding is forecast by this message.`; notify(t, b); showAlert(t, b, "Test only"); }), btn("Stop watching", () => { home = last = null; store.set("fg-home", null); store.set("fg-last", null); $("alarm").hidden = true; alertPanel(); }, "plain"));
  } else if (candidate) {
    box.replaceChildren(el("p", "Get an alert here if the forecast reaches a level that could flood this address. It works only while FloodGuard is open, and the address stays in this browser.", "small"), btn("Alert me for this spot", async () => {
      home = candidate; last = null; checkAlert.shown = false; const saved = store.set("fg-home", home); store.set("fg-last", null);
      if ("Notification" in window && Notification.permission === "default") try { await Notification.requestPermission(); } catch { /* page alerts still work */ }
      alertPanel(); checkAlert(); if (!saved) $("watch").append(el("p", "This browser won't save the address, so it is forgotten when you close the page.", "small"));
    }));
  } else box.replaceChildren();
}

async function live() {
  S.checked = Date.now(); const [r, o, f, z] = await Promise.allSettled([Adapters.river(), Adapters.official(), Adapters.forecast(), Adapters.satellite()]);
  sat = z.status === "fulfilled" ? z.value : sat;
  if (r.status === "fulfilled" && Date.now() - new Date(r.value.time) < 12 * 36e5) S.now = r.value.level;
  else S.now = null; official = o.status === "fulfilled" ? o.value : []; if (f.status === "fulfilled") fc = f.value;
}
async function start() {
  const files = Promise.all([Adapters.meta(), Adapters.areas(), Adapters.software().catch(() => null), ...["flood.png", "pond.png", "depth.png"].map(n => pixels(Adapters.file(n)))]), feeds = live();
  let sw; [meta, areas, sw, flood, pond, depth] = await files;
  [W, H] = meta.size;
  const [w, s, e, n] = meta.bounds;
  map = new maplibregl.Map({ container: "map", style: "https://tiles.openfreemap.org/styles/positron", bounds: [[-95.90, 29.50], [-95.60, 29.66]], maxBounds: [[w, s], [e, n]], cooperativeGestures: innerWidth <= 760, attributionControl: { compact: true } });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right"); layers(); map.dragRotate.disable(); map.touchZoomRotate.disableRotation();
  map.on("load", () => {
    const label = map.getStyle().layers.find(l => l.type === "symbol")?.id;
    const mix = new Uint8Array(flood.length); for (let p = 0; p < mix.length; p += 4) { mix[p] = flood[p]; mix[p + 1] = flood[p + 1]; mix[p + 2] = flood[p + 2]; mix[p + 3] = pond[p]; }
    water = floodLayer({ data: mix, W, H, bounds: meta.bounds, rgb: RGB, hidden: () => LAY.on === "radar" }); paint(); map.addLayer(water, label);
    ready = true; satellites(); layers();
    map.addSource("areas", { type: "geojson", data: areas.geo });
    map.addLayer({ id: "hit", type: "fill", source: "areas", paint: { "fill-opacity": 0 } }, label);
    map.addLayer({ id: "pick", type: "line", source: "areas", filter: ["==", ["get", "i"], S.area ?? -1], paint: { "line-color": "#16303c", "line-width": 3 } }, label);
  });
  map.on("click", ev => { inspect(ev.lngLat.lng, ev.lngLat.lat); const f = map.getLayer("hit") && map.queryRenderedFeatures(ev.point, { layers: ["hit"] })[0]; if (f) pick(f.properties.i); });
  $("sort").onchange = e => { S.sort = e.target.value; ranking(); };
  $("rain").oninput = e => { S.touched = true; S.rain = +e.target.value; draw(); };
  $("open3d").onclick = async e => { // second monitor, when there is one and the browser allows it
    if (!window.getScreenDetails || !screen.isExtended) return; e.preventDefault();
    let at = ""; try { const d = await getScreenDetails(), o = d.screens.find(q => q !== d.currentScreen); if (o) at = `popup,left=${o.availLeft},top=${o.availTop},width=${o.availWidth},height=${o.availHeight}`; } catch { /* not allowed: a normal tab */ }
    if (!window.open("valley.html", "fg3d", at)) location.href = "valley.html";
  };
  if (innerWidth <= 760) $("key-box").open = false;
  wireStaff(); new ResizeObserver(staff).observe($("staff")); jumps(); draw(); facts({ meta, sw, flood, W, H }); await feeds; layers(); refresh(); setInterval(freshness, 6e4);
  setInterval(async () => { await live(); refresh(); }, 9e5);
  document.addEventListener("visibilitychange", async () => { if (!document.hidden && Date.now() - S.checked > 9e5) { await live(); refresh(); } });
}
start().catch(e => { console.error(e); $("verdict").textContent = "The map data didn't load"; $("live").textContent = "Refresh the page to try again."; });
