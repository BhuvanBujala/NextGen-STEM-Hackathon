/* The "How the AI works" section: everything here is drawn from the latest run's own numbers. */
const $ = id => document.getElementById(id), n = v => Math.round(v).toLocaleString("en-US"), pc = v => `${Math.round(v * 100)}%`;
const ft = v => `${(+v).toFixed(1).replace(/\.0$/, "")} ft`, el = (t, x, c) => { const e = document.createElement(t); if (x != null) e.textContent = x; if (c) e.className = c; return e; };
const date = (d, o) => new Date(`${d.slice(0, 10)}T12:00`).toLocaleDateString("en-US", o), NONE = 255, TZ = "America/Chicago";
const when = d => new Date(d).toLocaleString("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const onDay = (d, month = "long") => new Date(d).toLocaleDateString("en-US", { timeZone: TZ, month, day: "numeric" });
const ago = d => { const m = Math.max(0, Math.round((Date.now() - new Date(d)) / 6e4)); return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`; };
const table = (id, head, rows, foot) => {
  const tr = (cells, t) => { const r = el("tr"); r.append(...cells.map(c => el(t, c))); return r; }, h = el("thead"), b = el("tbody"); h.append(tr(head, "th")); b.append(...rows.map(r => tr(r, "td")));
  if (foot) { const r = el("tr"), c = el("td", foot); c.colSpan = head.length; r.append(c); b.append(r); } $(id).replaceChildren(h, b);
};
let picked = 0, acres = null, view = "color", satNow = null, shotRun = 0, goes = null;

/* ---------- what the models read and said ---------- */
function reads(f, official, sat) {
  const src = k => f?.sources?.find(s => s.name.startsWith(k)), om = src("Open-Meteo"), us = src("USGS"), L = [];
  const count = s => s?.n ? `${n(s.n)} readings` : "", t = d => d ? `Read ${ago(d)}` : "Not available";
  L.push(["Open-Meteo weather", om?.what ?? "Past and forecast rain along the river", om ? t(om.time) : t(f?.made), count(om)]);
  L.push(["USGS river gauges", us?.what ?? "Height and flow at seven gauges", us?.time ?? f?.river?.time ? `Measured ${ago(us?.time ?? f.river.time)}` : "Not available", count(us)]);
  L.push(["National Weather Service", "The official river forecast, to compare with ours", official?.length ? "Read when this page loaded" : "Not loading now", ""]);
  L.push(["Sentinel-1 radar", "Sees water at night and through cloud", sat?.radar ? `Passed ${onDay(sat.radar.time, "short")}` : "Not available", ""]);
  L.push(["Sentinel-2 camera", "Color photo from space", sat?.color ? `Passed ${onDay(sat.color.time, "short")}` : "Not available", ""]);
  L.push(["GOES-East weather satellite", "Clouds over Texas, to look at. The models don't use it.", "New picture about every 10 min", ""]);
  L.push(["Terrain, flood profile and levees", "USGS LiDAR, FEMA and the Army Corps of Engineers", "Built in ahead of time", ""]);
  $("reads").replaceChildren(...L.map(([a, b, c, d]) => { const li = el("li"); li.append(el("strong", a), el("span", c, "t"), el("span", d ? `${b}. ${d}.` : b, "w")); return li; }));
}
function chanceOf(f, level) { const c = f?.chance?.find(x => x[0] === Math.round(level)); return c ? c[1] : null; }
const sure = p => p < .01 ? "Under 1%" : p > .99 ? "Over 99%" : pc(p);
function models(f, now, minor, sat) {
  const peak = f ? Math.max(now ?? 0, ...f.days.map(d => d.level)) : null, p = now >= minor ? 1 : chanceOf(f, minor), r = sat?.radar;
  const L = [["River forecast", "The highest the Brazos should get at Richmond in seven days", peak == null ? "No data" : ft(peak)],
    ["Flood chance", `The chance it reaches flood level, ${ft(minor)}, in seven days`, p == null ? "No data" : now >= minor ? "Flooding now" : sure(p)],
    ["Flood map", "Land likely to flood if the river reaches 50 ft, a major flood", acres == null ? "No data" : `${n(Math.round(acres / 100) * 100)} acres`],
    ["Satellite spotter", r ? `New water in the ${onDay(r.time)} radar pass. It can include wet fields and ponds, so it doesn't always mean flooding.` : "The latest radar pass isn't available.", r ? `${n(r.new_acres)} acres` : "No data"]];
  $("models").replaceChildren(...L.map(([a, b, v]) => { const li = el("li"), h = el("strong", a); h.prepend(el("b", "AI", "ai")); li.append(h, el("span", v, "big"), el("span", b)); return li; }));
}

/* Upstream to downstream. rain: which rain group sits there. */
const RIVER = [["highbank", "Highbank", "waco", "Rain near Waco"], ["cameron", "Little River", "little", "Rain nearby", 1], ["bryan", "Bryan", "bryan", "Rain nearby"], ["yegua", "Yegua Creek", null, "", 1], ["hempstead", "Hempstead", "hempstead", "Rain nearby"], ["navasota", "Navasota River", null, "", 1], ["richmond", "Richmond", "richmond", "Rain nearby"]];
function basin(f) {
  const r = f?.read; if (!r?.flow || !r?.rain) return $("basin").replaceChildren(el("li", "The latest river readings aren't available."));
  $("basin").replaceChildren(...RIVER.map(([g, name, rain, label, trib]) => {
    const [now, before] = r.flow[g], w = Math.max(2, Math.min(44, Math.sqrt(now) / 4 + 2)), li = el("li", null, trib ? "trib" : ""), b = el("div", null, "flow"), i = el("i"); i.style.height = `${w}px`; i.style.setProperty("--w", `${w}px`); b.append(i);
    const c = now - before, d = Math.abs(c) < Math.max(5, before * .05) ? "steady" : c > 0 ? "rising" : "falling";
    li.append(b, el("strong", name), el("span", `${n(now)} cubic ft per second, ${d}`), el("span", rain ? `${label}: ${r.rain[rain].toFixed(1)} in this week` : "Joins the Brazos")); return li;
  }));
}

function days(f, official, now, minor) {
  if (!f) { $("days").replaceChildren(); $("reasons").textContent = "The latest forecast isn't available."; $("chart").replaceChildren(); $("key").replaceChildren(); return; }
  $("days").replaceChildren(...f.days.map((d, i) => {
    const b = el("button"), r = f.rain.find(x => x.day === d.day); b.setAttribute("aria-pressed", i === picked);
    b.append(`${date(d.day, { weekday: "short" })} ${date(d.day, { day: "numeric" })}`, el("strong", ft(d.level)), el("small", r?.inches >= .05 ? `${r.inches.toFixed(1)} in rain here` : "No rain here")); b.onclick = () => { picked = i; days(f, official, now, minor); $("days").children[i].focus(); }; return b;
  }));
  chart(f, official, now, minor); reasons(f);
}
function chart(f, official, now, minor) {
  const x = i => 44 + i * 72, y = v => 244 - Math.min(v, 60) / 60 * 226, L = [now, ...f.days.map(d => d.level)], P = a => a.map(q => q.map(v => v.toFixed(1)).join(" ")).join("L");
  let s = [0, 15, 30, 60].map(v => `<path d="M44 ${y(v)}H552" stroke="#c9d6dd"/><text x="36" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("");
  s += `<path d="M44 ${y(minor)}H552" stroke="#b3261e" stroke-width="2"/><text x="36" y="${y(minor) + 4}" text-anchor="end">${minor}</text><text x="552" y="${y(minor) - 7}" text-anchor="end">Flooding starts</text>`;
  s += `<path d="M${P([[x(0), y(now)], ...f.days.map((d, i) => [x(i + 1), y(d.high)]), ...f.days.map((d, i) => [x(i + 1), y(d.low)]).reverse()])}Z" fill="#74b5d8" opacity=".55"/><path d="M${P(L.map((v, i) => [x(i), y(v)]))}" fill="none" stroke="#07528f" stroke-width="3.5"/>`;
  const t0 = +new Date(`${f.rain[0].day}T12:00`), o = official.map(q => [x(Math.max(0, (new Date(q.time) - t0) / 864e5)), y(q.level)]).filter(q => q[0] <= 552);
  if (o.length) s += `<path d="M${P(o)}" fill="none" stroke="#0e2230" stroke-width="2" stroke-dasharray="7 4"/>`;
  s += `<circle cx="${x(picked + 1)}" cy="${y(f.days[picked].level)}" r="7" fill="#ffd23f" stroke="#0e2230" stroke-width="2.5"/>`;
  s += ["Today", ...f.days.map(d => date(d.day, { weekday: "short" }))].map((t, i) => `<text x="${x(i)}" y="268" text-anchor="middle">${t}</text>`).join("");
  $("chart").innerHTML = s; $("chart").setAttribute("aria-label", `AI river forecast: ${f.days.map(d => `${date(d.day, { month: "short", day: "numeric" })} ${ft(d.level)}`).join(", ")}`);
  const k = (c, st, t) => { const e = el("span"), i = el("i"); i.style.borderColor = c; i.style.borderTopStyle = st; e.append(i, t); return e; };
  $("key").replaceChildren(k("#07528f", "solid", "AI forecast in ft, usual range shaded"), ...(o.length ? [k("#0e2230", "dashed", "National Weather Service")] : []));
}
function reasons(f) {
  const d = f.days[picked], box = $("reasons"), name = date(d.day, { weekday: "long" }); if (!d.why) return box.replaceChildren();
  const W = Object.entries(d.why).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])), mx = Math.max(2, ...W.map(w => Math.abs(w[1]))), sg = v => Math.abs(v) < .05 ? "0 ft" : `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)} ft`;
  const change = d.level - f.river.level;
  box.replaceChildren(el("h4", `Why ${ft(d.level)} on ${name}?`),
    el("p", `The river is at ${ft(f.river.level)}. ${Math.abs(change) < .15 ? "The model expects almost no change." : `The model expects it to ${change > 0 ? "rise" : "fall"} about ${ft(Math.abs(change))}.`} Here is what pushed that number up or down, compared with an average day:`),
    ...W.map(([t, v]) => { const r = el("div", null, "push"), k = el("div", null, "track"), i = el("i", null, v < 0 ? "down" : ""), w = Math.abs(v) / mx * 50; i.style.width = `${w}%`; i.style.left = v < 0 ? `${50 - w}%` : "50%"; k.append(i); r.append(el("span", t), el("span", sg(v)), k); return r; }),
    el("p", `The model predicts how much the river will change. On an average day that is ${sg(d.start)}, and these pushes add to it. Small gaps are rounding.`));
}

/* ---------- satellite pictures ---------- */
const GIBS = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi";
const goesUrl = (t, w, h) => `${GIBS}?${new URLSearchParams({ SERVICE: "WMS", VERSION: "1.1.1", REQUEST: "GetMap", LAYERS: "GOES-East_ABI_GeoColor", STYLES: "", SRS: "EPSG:4326", BBOX: "-103,25,-91,35.56", WIDTH: w, HEIGHT: h, FORMAT: "image/jpeg", TIME: t })}`;
function picture(url, cors) { return new Promise((ok, no) => { const i = new Image(), t = setTimeout(() => { i.src = ""; no(new Error("slow")); }, 12000); if (cors) i.crossOrigin = "anonymous"; i.onload = () => { clearTimeout(t); ok(i); }; i.onerror = () => { clearTimeout(t); no(new Error("failed")); }; i.src = url; }); }
/** NASA answers "OK" with an all-black picture for times it doesn't have yet, so look at a small copy first. */
async function hasPicture(t) {
  const i = await picture(goesUrl(t, 60, 53), true), c = document.createElement("canvas"); c.width = 60; c.height = 53; const x = c.getContext("2d"); x.drawImage(i, 0, 0);
  const d = x.getImageData(0, 0, 60, 53).data; let lit = 0; for (let p = 0; p < d.length; p += 4) if (d[p] + d[p + 1] + d[p + 2] > 24) lit++; return lit > 160;
}
async function newestGoes() {
  if (goes && Date.now() - goes.at < 6e5) return goes.time;
  const step = 6e5, first = Math.floor((Date.now() - 24e5) / step) * step;
  for (let k = 0; k < 18; k += 3) {  // three at a time, newest wins
    const T = [0, 1, 2].map(j => new Date(first - (k + j) * step).toISOString().slice(0, 19) + "Z"), R = await Promise.all(T.map(t => hasPicture(t).catch(() => false))), j = R.indexOf(true);
    if (j >= 0) { goes = { time: T[j], at: Date.now() }; return T[j]; }
  }
  throw new Error("no picture");
}
async function show(v) {
  view = v; const run = ++shotRun, img = $("spaceimg"), top = $("spacetop"), say = t => { if (run === shotRun) $("spacetext").textContent = t; }, s = satNow;
  [...$("spacepick").children].forEach(b => b.setAttribute("aria-pressed", b.dataset.v === v));
  const put = (src, alt, over) => { if (run !== shotRun) return; img.crossOrigin = "anonymous"; img.src = src; img.alt = alt; img.hidden = false; top.hidden = !over; if (over) top.src = over; };
  const none = t => { if (run !== shotRun) return; img.hidden = top.hidden = true; img.removeAttribute("src"); say(t); }, file = (name, t) => `${Adapters.file(name)}?t=${encodeURIComponent(t)}`;
  if (v === "color") {
    if (!s?.color) return none("The latest color photo isn't available.");
    put(file("color.jpg", s.color.time), "Color satellite photo of the Brazos River from Simonton to Thompsons"); say(`Sentinel-2 took this photo on ${when(s.color.time)}${s.color.cloud == null ? "" : `, with ${s.color.cloud < 1 ? "almost no" : `${s.color.cloud}%`} cloud`}. It is the newest clear photo, not a live view.`);
  } else if (v === "radar") {
    if (!s?.radar) return none("The latest radar pass isn't available.");
    put(file("radar.jpg", s.radar.time), "Radar picture of the same area, with water marked by the AI", file("water.png", s.radar.time)); say(`Sentinel-1 made this radar picture on ${when(s.radar.time)}. The AI marked known water in blue and new water in red. New water can be a flood, a wet field or a pond. It is the newest pass, not a live view.`);
  } else {
    say("Looking for the newest picture…"); img.hidden = top.hidden = true;
    try { const t = await newestGoes(); if (run !== shotRun) return; const u = goesUrl(t, 1200, 1056); await picture(u, true); if (run !== shotRun) return; put(u, "Weather satellite picture of clouds over Texas"); await img.decode(); say(`GOES-East took this picture of Texas ${ago(t)}, on ${when(t)}. It is the closest to live. It shows clouds and storms, but not flooding. At night it adds city lights.`); }
    catch { none("The weather satellite picture isn't loading. Try again in a few minutes."); }
  }
}
function space(sat) {
  const old = satNow; satNow = sat; const P = [["color", "Color photo", sat?.color ? onDay(sat.color.time) : "Not available"], ["radar", "Radar water map", sat?.radar ? onDay(sat.radar.time) : "Not available"], ["goes", "Clouds over Texas", "Usually about an hour old"]];
  const had = $("spacepick").contains(document.activeElement);
  $("spacepick").replaceChildren(...P.map(([v, t, s]) => { const b = el("button", t); b.type = "button"; b.dataset.v = v; b.append(el("small", s)); b.setAttribute("aria-pressed", v === view); b.onclick = () => show(v); return b; }));
  if (had) [...$("spacepick").children].find(b => b.dataset.v === view)?.focus();
  if (!shotRun || JSON.stringify(old) !== JSON.stringify(sat)) show(view);
}
$("spaceimg").onerror = () => { if (!$("spaceimg").getAttribute("src")) return; $("spaceimg").hidden = $("spacetop").hidden = true; $("spacetext").textContent = "This picture isn't loading. Try another one."; };

/* ---------- safety checks ---------- */
function checks(f, sat) {
  const L = (f?.checks ?? []).map(c => [c.ok, c.name, c.text]);
  if (!f) L.push([false, "Forecast loaded", "Our forecast isn't loading, so there is nothing to check"]);
  else {
    const h = (Date.now() - new Date(f.made)) / 36e5; L.unshift([h <= 12, "Forecast is recent", `Made ${ago(f.made)}`]);
    if (!f.checks) L.push([false, "Other checks", "This forecast came without its check results"]);
  }
  const t = sat?.radar?.time, d = t ? (Date.now() - new Date(t)) / 864e5 : null; L.push([d != null && d <= 14, "Satellite pass is recent", t ? `The newest radar pass is from ${onDay(t)}` : "No radar pass is available"]);
  const icon = ok => {
    const N = "http://www.w3.org/2000/svg", s = document.createElementNS(N, "svg"), p = document.createElementNS(N, "path"); s.setAttribute("viewBox", "0 0 22 22"); s.setAttribute("role", "img"); s.setAttribute("aria-label", ok ? "Passed" : "Needs care");
    p.setAttribute("d", ok ? "M3 12l5 5L19 5" : "M11 2L21 20H1zM11 8v6M11 16.5v1.5"); p.setAttribute("fill", "none"); p.setAttribute("stroke", ok ? "#07528f" : "#b3261e"); p.setAttribute("stroke-width", ok ? 3.5 : 2.2); s.append(p); return s;
  };
  $("checks").replaceChildren(...L.map(([ok, a, b]) => { const li = el("li"), x = el("div"); x.append(el("strong", ok ? a : `${a}: needs care`), el("span", b)); li.append(icon(ok), x); return li; }));
}

/* ---------- training and test results ---------- */
function trained(sw, meta) {
  const ps = Object.values(meta.passes ?? {}), better = ps.filter(r => r.ai.iou > r.baseline.iou).length, rt = meta.river_test ?? {}, r = sw?.river, c = sw?.chance, m = sw?.map, w = sw?.water, on = k => sw?.trained?.[k] ? ` Trained ${date(sw.trained[k], { month: "short", day: "numeric", year: "numeric" })}.` : "";
  const list = a => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`;
  table("trained", ["Model", "Learned from", "Tested on", "Result"], [
    ["River forecast", `${r ? `${n(r.rows)} days` : "Years"} of rain, flow and river height${r?.years ? `, ${r.years[0]} to ${r.years[1]}` : ""}.${on("river")}`, "Years left out of training. For 2024 and 2025, with the weather forecasts available at the time.", rt[2] && rt[7] ? `When the river was high, it missed by ${ft(rt[2][0])} two days ahead and ${ft(rt[7][0])} seven days ahead.` : "See the table below."],
    ["Flood chance", `${c ? `${n(c.days)} of` : ""} the river model's own past forecasts, and what the river then did.${on("chance")}`.replace(/^ the/, "The"), "Each year left out in turn.", c?.bins ? (b => b ? `When it said about ${pc(b.said)}, it happened ${pc(b.happened)} of the time.` : "See the table below.")(c.bins.find(b => b.lo === .5)) : "See the table below."],
    ["Flood map", m ? `${n(m.rows)} map squares in ${m.images} radar images of ${m.floods ? `the ${list(m.floods)} floods` : "past floods"}, plus terrain.${on("map")}` : "Radar images of past floods, plus terrain.", "Each flood left out in turn. The map on this site never trained on Harvey.", ps.length ? `Closer to the satellite than terrain alone on ${better} of ${ps.length} passes.` : "Not available."],
    ["Satellite spotter", w ? `${n(w.examples)} points of known water and dry land in ${w.images} radar images.${on("water")}` : "Known water and dry land in radar images.", "Land it had not seen.", w ? `Found ${pc(w.found)} of open water. It wrongly marked ${(w.false_alarm * 100).toFixed(1)}% of dry land as water.` : "Not available."]]);
}
function chanceTable(c) {
  if (!c?.bins) return $("t-chance").replaceChildren(el("caption", "These results aren't loading."));
  const say = v => v > 0 && v < .01 ? "Under 1%" : pc(v), f = c.flood45;
  table("t-chance", ["Chance it gave", "How often it happened", "Cases"], c.bins.map(b => [b.lo === 0 ? `Under ${pc(b.hi)}` : b.hi >= 1 ? `${pc(b.lo)} or more` : `${pc(b.lo)} to ${pc(b.hi)}`, say(b.happened), n(b.n)]),
    `Cases cover many river levels on ${n(c.days)} days.${f ? ` It still misses floods: it gave a 30% chance or more on only ${f.caught} of the ${f.caught + f.missed} days that came before a flood.` : ""}`);
}
function passes(meta) {
  const ps = Object.entries(meta.passes ?? {}).sort(), top = Math.max(.4, Math.ceil(Math.max(...ps.flatMap(([, r]) => [r.ai.iou, r.baseline.iou]), 0) * 5) / 5), X = v => 130 + v / top * 290, ticks = Array.from({ length: Math.round(top / .2) + 1 }, (_, i) => i * .2);
  $("passes").innerHTML = ticks.map(v => `<path d="M${X(v)} 8V300" stroke="#c9d6dd"/><text x="${X(v)}" y="320" text-anchor="middle">${pc(v)}</text>`).join("") + ps.map(([d, r], i) => { const y = 20 + i * 24.5, t = date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`, { month: "short", day: "numeric", year: "numeric" }); return `<text x="0" y="${y + 4}">${t}</text><path d="M${X(r.baseline.iou)} ${y}H${X(r.ai.iou)}" stroke="#07528f" stroke-width="3"/><circle cx="${X(r.baseline.iou)}" cy="${y}" r="5" fill="#fff" stroke="#0e2230" stroke-width="2"/><circle cx="${X(r.ai.iou)}" cy="${y}" r="6" fill="#07528f"/>`; }).join("");
  $("passes").setAttribute("aria-label", `Match with the satellite, terrain only then with AI: ${ps.map(([d, r]) => `${d} ${pc(r.baseline.iou)} then ${pc(r.ai.iou)}`).join("; ")}`);
}
function usgs(u) {
  if (!u?.marks) return $("usgs").replaceChildren(el("p", "These results aren't loading."));
  const [lo, hi] = [u.depth.low, u.depth.high], t = el("table"), b = el("tbody"); t.append(b);
  const row = (a, c) => { const r = el("tr"); r.append(el("td", a), el("td", c)); b.append(r); };
  row("Average miss in water height", ft(u.marks.miss)); row("Biggest miss", ft(u.marks.worst)); row("Harvey flooding our map found", pc(u.area.found)); row("Land we marked that USGS mapped as flooded", pc(u.area.right));
  $("usgs").replaceChildren(el("p", `After Harvey, USGS measured how high the water got at ${u.marks.n} places in our area. We compared our water height with theirs. We never trained on their survey.`), t,
    el("p", `Our depths often run shallow. In 8 of 10 places, the real depth was between ${ft(Math.abs(lo))} less and ${ft(hi)} more than ours. That is why the map gives a range.`));
}

/** Drawn once: test results and training facts. */
export function facts({ meta, sw, flood, W, H }) {
  const [w, s, e, nn] = meta.bounds, one = (e - w) * 111320 * Math.cos((s + nn) / 2 * Math.PI / 180) / W * (nn - s) * 110850 / H / 4046.86, q = 50 * meta.q; let k = 0;
  for (let p = 0; p < W * H * 4; p += 4) if (flood[p] !== NONE && flood[p] <= q && flood[p + 2] & 2 && !(flood[p + 2] & 8)) k++;
  acres = k * one; if (last) models(last.fc, last.now, last.minor, last.sat);
  trained(sw, meta); chanceTable(sw?.chance); passes(meta); usgs(meta.usgs ?? sw?.usgs);
  table("t-river", ["Days ahead", "Our AI", "Assuming no change"], Object.entries(meta.river_test ?? {}).map(([d, v]) => [d, ft(v[0]), ft(v[1])]));
}
let last = null;
/** Redrawn whenever new data arrives. */
export function latest({ fc, official = [], now, minor, sat = null }) {
  last = { fc, now, minor, sat };
  const tail = "Here is what they read, how they were trained, and how often they are wrong.";
  $("ran").textContent = fc ? `Every three hours they get new data and predict again. The last run was ${new Date(fc.made).toLocaleString("en-US", { timeZone: TZ, weekday: "long", hour: "numeric", minute: "2-digit" })}. ${tail}` : `Every three hours they get new data and predict again. The latest run isn't loading right now. ${tail}`;
  reads(fc, official, sat); models(fc, now, minor, sat); basin(fc); days(fc, official, fc ? now ?? fc.river.level : null, minor); space(sat); checks(fc, sat);
}
