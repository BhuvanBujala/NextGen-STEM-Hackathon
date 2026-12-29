"use strict";
import { decide, shouldNotify } from "./alert.js";
import { facts, latest } from "./ai.js";
const $ = id => document.getElementById(id), LO = 5, HI = 58, NONE = 255;
const RGB = { likely: [10, 90, 148, 205], possible: [116, 181, 216, 175], levee: [138, 122, 92, 110], street: [122, 63, 152, 215] };
let meta, areas, fc, official = [], flood, pond, W, H, map, src, ctx, img, popup;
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
function paint() {
  if (!ctx) return;
  const d = img.data, q = S.level * meta.q, rain = S.rain * 10;
  for (let p = 0, y = 0; y < H; y++) for (let x = 0; x < W; x++, p += 4) {
    const L = flood[p], P = flood[p + 1], F = flood[p + 2]; let c = null;
    const likely = L !== NONE && L <= q, poss = P !== NONE && P <= q;
    if (F & 1) c = (x + y) % 6 < 2 ? RGB.levee : null;
    else if (F & 2) c = likely ? RGB.likely : poss ? RGB.possible : null;
    if (rain && pond[p] <= rain && !likely && !poss) c = RGB.street;
    if (c) { d[p] = c[0]; d[p + 1] = c[1]; d[p + 2] = c[2]; d[p + 3] = c[3]; } else d[p + 3] = 0;
  }
  ctx.putImageData(img, 0, 0);
  if (src) { src.play(); map.once("render", () => src.pause()); map.triggerRepaint(); }
}

/* ---------- river gauge staff: the main control ---------- */
function staff() {
  const box = $("staff"), h = box.clientHeight, w = box.clientWidth, X = 46, PW = 40, top = 12, bot = h - 12;
  const Y = v => bot - (v - LO) / (HI - LO) * (bot - top), lvl = S.level, y = Y(lvl);
  let s = `<svg width="${w}" height="${h}" aria-hidden="true"><rect x="${X}" y="${top - 6}" width="${PW}" height="${bot - top + 12}" rx="3" fill="#fff" stroke="#16303c" stroke-width="1.5"/>`;
  for (let v = LO; v < HI; v++) s += `<rect x="${X + PW - (v % 5 ? 11 : 17)}" y="${Y(v + .5)}" width="${v % 5 ? 11 : 17}" height="${Y(v) - Y(v + .5)}" fill="#16303c"/>`;
  for (let v = 10; v < HI; v += 5) s += `<text x="${X + 4}" y="${Y(v) + 5}" font-size="17" fill="#16303c">${v}</text>`;
  s += `<rect x="${X - 6}" y="${y}" width="${PW + 12}" height="${bot + 6 - y}" fill="#0a5a94" opacity=".45"/>`;
  const mark = (v, t, c, dy = 0) => `<path d="M${X - 5} ${Y(v)}h5" stroke="${c}" stroke-width="3"/><text x="${X - 8}" y="${Y(v) + 4 + dy}" font-size="13" text-anchor="end" fill="#fff">${t}</text>`;
  s += mark(meta.categories.minor, "Minor", "#ffc72c", 5) + mark(meta.categories.major, "Major", "#ff7a6b", 3) + mark(55.19, "Harvey", "#cda5e2", -2);
  if (S.now != null) s += mark(S.now, "Now", "#74b5d8");
  s += `<path d="M${X - 6} ${y}H${X + PW + 6}" stroke="#fff" stroke-width="3"/><path d="M${X + PW + 3} ${y}l7 -11h22v22h-22z" fill="#fff"/><text x="${X + PW + 11}" y="${y + 5}" font-size="15" fill="#12303f">${lvl.toFixed(lvl % 1 ? 1 : 0)}</text></svg>`;
  box.innerHTML = s;
  box.setAttribute("aria-valuenow", lvl); box.setAttribute("aria-valuetext", `${ft(lvl)}, ${category(lvl)}`);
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
  const f = fc, box = $("peaks"); freshness(); box.replaceChildren();
  if (!f) { $("verdict").textContent = "Our forecast isn't available right now"; $("live").textContent = "You can still drag the river to explore. Check water.noaa.gov for the official forecast."; return; }
  const p = top(f.days, "level"), r = top(f.rain, "inches"), minor = meta.categories.minor, o = official.length ? top(official, "level") : null, hi = Math.max(p.level, o?.level ?? 0), hrs = (Date.now() - new Date(f.made)) / 36e5;
  $("verdict").textContent = S.now >= minor ? "The Brazos is flooding now" : hi >= minor ? `River flooding possible by ${weekday(p.level >= minor ? f.days.find(d => d.level >= minor).day : official.find(x => x.level >= minor).time)}` : p.high >= minor ? "River flooding can't be ruled out this week" : r.inches >= 3 ? `Street flooding possible ${weekday(r.day)}` : o ? `No river flooding expected through ${short(f.days.at(-1).day)}` : `Our AI expects no river flooding through ${short(f.days.at(-1).day)}`;
  $("live").textContent = `${hrs > 12 ? `This forecast is ${Math.round(hrs)} hours old. ` : ""}The Brazos at Richmond is at ${ft(S.now ?? f.river.level)}. It floods at ${ft(minor)}. ${o ? "" : "The official forecast isn't loading, so check water.noaa.gov. "}${r.inches < .05 ? "No real rain is forecast here." : `The most rain in one day is ${inch(r.inches)}, on ${weekday(r.day)}.`}`;
  const item = (v, t, ai) => { const d = el("div"), a = el("dt", t), b = el("dd"); if (ai) a.prepend(el("b", "AI", "ai")); b.textContent = v; d.append(a, b); return d; };
  box.append(item(ft(Math.max(p.level, S.now ?? 0)), "highest this week", true), item(o ? ft(o.level) : "No data", "Weather Service forecast"));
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
  L.push(h.br ? `River: about ${h.br.toLocaleString()} of ${a.bld.toLocaleString()} buildings in reach, typically ${ft(h.depth)} deep` : "River: no buildings in reach at this level");
  L.push(S.rain ? `Street water (experimental): about ${h.bs.toLocaleString()} buildings near low spots` : "Street water: no rain set");
  if (a.levee > .05) L.push(`${pc(a.levee)} of buildings are behind a levee, which we assume holds`);
  L.push(`${pc(a.old)} are 65 or older, ${pc(a.dis)} have a disability, ${pc(a.nocar)} of homes have no car`);
  if (a.sites.length) L.push(`Schools and services here: ${a.sites.slice(0, 5).join(", ")}${a.sites.length > 5 ? ` and ${a.sites.length - 5} more` : ""}`);
  const u = el("ul"); u.append(...L.map(t => el("li", t))); const b = el("button", "Close"); b.onclick = () => { S.area = null; ranking(); detail(); };
  d.replaceChildren(el("h3", a.name), u, b);
}
function pick(i, fly) { S.area = i; ranking(); detail(); const a = areas.rows[i]; if (fly) { popup?.remove(); map.flyTo({ center: [a.lon, a.lat], zoom: 12.6 }); if (innerWidth <= 820) scrollTo({ top: 0 }); } }

/* ---------- side panel ---------- */
function row(name, item) {
  const li = el("li"), b = el("button"), likely = item.likely <= S.level * meta.q;
  b.append(el("span", name), el("span", likely ? "Likely" : "Possible", likely ? "likely" : ""));
  b.onclick = () => { map.flyTo({ center: [item.lon, item.lat], zoom: 14 }); inspect(item.lon, item.lat, name); };
  li.append(b); return li;
}
function panel() {
  const lvl = S.level, q = lvl * meta.q, hit = r => Math.min(r.likely, r.possible) <= q;
  $("level").textContent = `At ${ft(lvl)}: ${category(lvl)}`; $("rain").value = S.rain; $("rainout").textContent = S.rain ? `${S.rain} in` : "None";
  const imp = meta.impacts.filter(i => i.stage <= lvl).sort((a, b) => b.stage - a.stage)[0], p = $("impact"); p.hidden = !imp;
  if (imp) p.textContent = `National Weather Service, at ${ft(imp.stage)}: ${imp.statement.trim()}`;
  document.querySelectorAll("#jumps button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v ? S.touched && +b.dataset.v === lvl : !S.touched));
  const fill = (id, items, one, many) => { $(id).replaceChildren(...items); $(`d-${id}`).querySelector("summary").textContent = items.length ? `${items.length} ${items.length > 1 ? many : one} the river could reach` : `No ${many} in the river's reach`; };
  fill("roads", meta.roads.filter(hit).map(r => row(r.name, r)), "main road", "main roads");
  fill("places", meta.places.filter(r => !r.levee && hit(r)).map(r => row(r.name, r)), "school or emergency service", "schools and emergency services");
  ranking(); detail();
}
function jumps() {
  const J = [["Minor", meta.categories.minor], ["Major", meta.categories.major], ["Harvey", 55, 55.19]].map(([t, v, r]) => { const b = el("button", t); b.append(el("small", ft(r ?? v))); b.dataset.v = v; b.onclick = () => setLevel(v); return b; });
  const f = el("button", "Now"); f.append(el("small", "this week")); f.onclick = () => { follow(); draw(); }; $("jumps").replaceChildren(f, ...J);
}
function legend() {
  const c = a => `rgba(${a[0]},${a[1]},${a[2]},${a[3] / 255})`, hatch = `repeating-linear-gradient(135deg,${c(RGB.levee)} 0 3px,transparent 3px 8px)`;
  const L = [[c(RGB.likely), "Flooding likely", true], [c(RGB.possible), "Flooding possible"], [c(RGB.street), "Rain could pool (experimental)"], [hatch, "Behind a levee, not modeled"]];
  $("legend").replaceChildren(...L.map(([b, t, ai]) => { const li = el("li"), i = el("i"); i.style.background = b; li.append(i, t); if (ai) li.append(el("b", "AI", "ai")); return li; }));
}
function draw() { staff(); panel(); paint(); }
function refresh() { if (!S.touched) follow(); draw(); outlook(); latest({ fc, official, now: S.now, minor: meta.categories.minor }); alertPanel(); checkAlert(); }

/* ---------- look up a spot ---------- */
function cell(lon, lat) {
  const m = maplibregl.MercatorCoordinate.fromLngLat([lon, lat]), R = 20037508.342789244, X = m.x * 2 * R - R, Y = R - m.y * 2 * R, [w, s, e, n] = meta.merc;
  const i = Math.floor((X - w) / (e - w) * W), j = Math.floor((n - Y) / (n - s) * H);
  return i < 0 || j < 0 || i >= W || j >= H ? -1 : (j * W + i) * 4;
}
function verdict(lon, lat) {
  const p = cell(lon, lat);
  if (p < 0) return ["Outside our map", "FloodGuard covers the Brazos River around Richmond, Rosenberg and Sugar Land."];
  const L = flood[p], P = Math.min(flood[p + 1], L), F = flood[p + 2];
  const K = pond[p], wet = K !== NONE ? ` Rain could pool here at about ${Math.max(1, Math.round(K / 10))} in a day (experimental).` : "";
  if (F & 1) return ["Behind a levee", "We assume the levee holds and don't model the river here. Follow your levee district and official warnings." + wet];
  if (F & 8) return ["River or other open water", ""];
  if (!(F & 2) || P === NONE) return ["Our map doesn't show the river reaching here", `That is for levels up to ${HI} ft. It is not a guarantee: the map misses some places that have flooded, and heavy rain can flood streets anywhere.${wet}`];
  const a = Math.max(P / meta.q, LO), now = S.now != null ? ` The river is at ${ft(S.now)} now.` : "";
  return [L !== NONE ? `Flooding likely from about ${ft(L / meta.q)}` : `Flooding possible from about ${ft(a)}`,
    (L !== NONE ? (P < L ? `Possible from about ${ft(a)}.` : "") : "The AI model did not mark it as likely.") + now + (F & 4 ? "" : " Radar can't check this spot, so treat it with extra caution.") + wet];
}
function inspect(lon, lat, name) {
  if (innerWidth <= 820 && scrollY > 40) scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const [a, b] = verdict(lon, lat), d = el("div"); if (name) d.append(el("span", name)); d.append(el("strong", a), el("span", b));
  popup?.remove(); popup = new maplibregl.Popup({ maxWidth: `${Math.min(270, $("map").clientWidth - 40)}px`, anchor: innerWidth <= 820 ? "bottom" : undefined }).setLngLat([lon, lat]).setDOMContent(d).addTo(map); return a;
}
$("find").onsubmit = async e => {
  e.preventDefault(); const q = $("q").value.trim(), out = $("found"); if (!q) return; out.textContent = "Searching…"; candidate = null;
  try {
    const r = await Adapters.place(q, meta.bounds);
    if (!r) { out.textContent = "No match in this area. Try a street and city, or click the map."; return; }
    map.flyTo({ center: [r.lon, r.lat], zoom: 14 }); out.textContent = `${r.name}: ${inspect(r.lon, r.lat)}.`;
    candidate = spotAt(r.lon, r.lat) ? { name: r.name.split(",").slice(0, 2).join("").replace(/^(\d+),?\s+/, "$1 ").trim(), lon: r.lon, lat: r.lat } : null; if (!home) alertPanel();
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
    box.replaceChildren(el("p", "Get an alert here if the forecast reaches a level that could flood this address. It works only while FloodGuard is open, and the address stays in this browser.", "small"), btn("Alert me for this address", async () => {
      home = candidate; last = null; checkAlert.shown = false; const saved = store.set("fg-home", home); store.set("fg-last", null);
      if ("Notification" in window && Notification.permission === "default") try { await Notification.requestPermission(); } catch { /* page alerts still work */ }
      alertPanel(); checkAlert(); if (!saved) $("watch").append(el("p", "This browser won't save the address, so it is forgotten when you close the page.", "small"));
    }));
  } else box.replaceChildren();
}

async function live() {
  S.checked = Date.now(); const [r, o, f] = await Promise.allSettled([Adapters.river(), Adapters.official(), Adapters.forecast()]);
  if (r.status === "fulfilled" && Date.now() - new Date(r.value.time) < 12 * 36e5) S.now = r.value.level;
  else S.now = null; official = o.status === "fulfilled" ? o.value : []; if (f.status === "fulfilled") fc = f.value;
}
async function start() {
  const files = Promise.all([Adapters.meta(), Adapters.areas(), Adapters.software().catch(() => null), ...["flood.png", "pond.png"].map(n => pixels(Adapters.file(n)))]), lv = live();
  let sw; [meta, areas, sw, flood, pond] = await files; await lv;
  [W, H] = meta.size; const cv = document.createElement("canvas"); cv.width = W; cv.height = H; ctx = cv.getContext("2d"); img = ctx.createImageData(W, H);
  const [w, s, e, n] = meta.bounds;
  map = new maplibregl.Map({ container: "map", style: "https://tiles.openfreemap.org/styles/positron", bounds: [[-95.835, 29.525], [-95.645, 29.635]], maxBounds: [[w - .15, s - .12], [e + .15, n + .12]], attributionControl: { compact: true } });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right"); map.dragRotate.disable(); map.touchZoomRotate.disableRotation();
  map.on("load", () => {
    const label = map.getStyle().layers.find(l => l.type === "symbol")?.id;
    map.addSource("flood", { type: "canvas", canvas: cv, animate: false, coordinates: [[w, n], [e, n], [e, s], [w, s]] });
    map.addLayer({ id: "flood", type: "raster", source: "flood", paint: { "raster-fade-duration": 0, "raster-resampling": "nearest" } }, label);
    map.addSource("areas", { type: "geojson", data: areas.geo });
    map.addLayer({ id: "hit", type: "fill", source: "areas", paint: { "fill-opacity": 0 } }, label);
    map.addLayer({ id: "pick", type: "line", source: "areas", filter: ["==", ["get", "i"], S.area ?? -1], paint: { "line-color": "#16303c", "line-width": 3 } }, label);
    src = map.getSource("flood"); paint();
  });
  map.on("click", ev => { inspect(ev.lngLat.lng, ev.lngLat.lat); const f = map.getLayer("hit") && map.queryRenderedFeatures(ev.point, { layers: ["hit"] })[0]; if (f) pick(f.properties.i); });
  $("sort").onchange = e => { S.sort = e.target.value; ranking(); };
  $("rain").oninput = e => { S.touched = true; S.rain = +e.target.value; draw(); };
  wireStaff(); new ResizeObserver(staff).observe($("staff")); jumps(); legend(); refresh(); facts({ meta, sw, flood, W, H }); setInterval(freshness, 6e4);
  setInterval(async () => { await live(); refresh(); }, 9e5);
  document.addEventListener("visibilitychange", async () => { if (!document.hidden && Date.now() - S.checked > 9e5) { await live(); refresh(); } });
}
start().catch(e => { console.error(e); $("verdict").textContent = "The map data didn't load"; $("live").textContent = "Refresh the page to try again."; });
