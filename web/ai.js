/* The "How the AI made this forecast" section: everything here is drawn from the latest run's own numbers. */
const $ = id => document.getElementById(id), n = v => Math.round(v).toLocaleString("en-US"), pc = v => `${Math.round(v * 100)}%`;
const ft = v => `${(+v).toFixed(1).replace(/\.0$/, "")} ft`, el = (t, x, c) => { const e = document.createElement(t); if (x != null) e.textContent = x; if (c) e.className = c; return e; };
const date = (d, o) => new Date(`${d.slice(0, 10)}T12:00`).toLocaleDateString("en-US", o), NONE = 255;
let picked = 0, cmp = 50;

/* Upstream to downstream. rain: which rain group sits there. */
const RIVER = [["highbank", "Highbank", "waco", "Rain near Waco"], ["cameron", "Little River", "little", "Rain nearby", 1], ["bryan", "Bryan", "bryan", "Rain nearby"], ["yegua", "Yegua Creek", null, "", 1], ["hempstead", "Hempstead", "hempstead", "Rain nearby"], ["navasota", "Navasota River", null, "", 1], ["richmond", "Richmond", "richmond", "Rain nearby"]];
function basin(f) {
  const r = f?.read; if (!r) return $("basin").replaceChildren(el("li", "The latest river readings aren't available."));
  $("basin").replaceChildren(...RIVER.map(([g, name, rain, label, trib]) => {
    const [now, before] = r.flow[g], w = Math.max(2, Math.min(44, Math.sqrt(now) / 4 + 2)), li = el("li", null, trib ? "trib" : ""), b = el("div", null, "flow"), i = el("i"); i.style.height = `${w}px`; i.style.setProperty("--w", `${w}px`); b.append(i);
    const c = now - before, d = Math.abs(c) < Math.max(5, before * .05) ? "steady" : c > 0 ? "rising" : "falling";
    li.append(b, el("strong", name), el("span", `${n(now)} cubic ft per second, ${d}`), el("span", rain ? `${label}: ${r.rain[rain].toFixed(1)} in this week` : "Joins the Brazos")); return li;
  }));
}

function days(f, official, now, minor) {
  if (!f) { $("days").replaceChildren(); $("reasons").textContent = "The latest forecast isn't available."; $("chart").replaceChildren(); return; }
  $("days").replaceChildren(...f.days.map((d, i) => {
    const b = el("button"), r = f.rain.find(x => x.day === d.day); b.setAttribute("aria-pressed", i === picked);
    b.append(`${date(d.day, { weekday: "short" })} ${date(d.day, { day: "numeric" })}`, el("strong", ft(d.level)), el("small", r?.inches >= .05 ? `${r.inches.toFixed(1)} in rain here` : "No rain here")); b.onclick = () => { picked = i; days(f, official, now, minor); $("days").children[i].focus(); }; return b;
  }));
  chart(f, official, now, minor); reasons(f);
}
function chart(f, official, now, minor) {
  const x = i => 44 + i * 72, y = v => 244 - Math.min(v, 60) / 60 * 226, L = [now, ...f.days.map(d => d.level)], P = a => a.map(q => q.map(v => v.toFixed(1)).join(" ")).join("L");
  let s = [0, 15, 30, 60].map(v => `<path d="M44 ${y(v)}H552" stroke="#c8d6dc"/><text x="36" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("");
  s += `<path d="M44 ${y(minor)}H552" stroke="#c22f2f" stroke-width="2"/><text x="36" y="${y(minor) + 4}" text-anchor="end">${minor}</text><text x="552" y="${y(minor) - 7}" text-anchor="end">Flooding starts</text>`;
  s += `<path d="M${P([[x(0), y(now)], ...f.days.map((d, i) => [x(i + 1), y(d.high)]), ...f.days.map((d, i) => [x(i + 1), y(d.low)]).reverse()])}Z" fill="#74b5d8" opacity=".55"/><path d="M${P(L.map((v, i) => [x(i), y(v)]))}" fill="none" stroke="#0a5a94" stroke-width="3.5"/>`;
  const t0 = +new Date(`${f.rain[0].day}T12:00`), o = official.map(q => [x(Math.max(0, (new Date(q.time) - t0) / 864e5)), y(q.level)]).filter(q => q[0] <= 552);
  if (o.length) s += `<path d="M${P(o)}" fill="none" stroke="#12303f" stroke-width="2" stroke-dasharray="7 4"/>`;
  s += `<circle cx="${x(picked + 1)}" cy="${y(f.days[picked].level)}" r="7" fill="#ffc72c" stroke="#072a3d" stroke-width="2.5"/>`;
  s += ["Today", ...f.days.map(d => date(d.day, { weekday: "short" }))].map((t, i) => `<text x="${x(i)}" y="268" text-anchor="middle">${t}</text>`).join("");
  $("chart").innerHTML = s; $("chart").setAttribute("aria-label", `AI river forecast: ${f.days.map(d => `${date(d.day, { month: "short", day: "numeric" })} ${ft(d.level)}`).join(", ")}`);
  const k = (c, st, t) => { const e = el("span"), i = el("i"); i.style.borderColor = c; i.style.borderTopStyle = st; e.append(i, t); return e; };
  $("key").replaceChildren(k("#0a5a94", "solid", "AI forecast in ft, usual range shaded"), ...(o.length ? [k("#12303f", "dashed", "National Weather Service")] : []));
}
function reasons(f) {
  const d = f.days[picked], box = $("reasons"), name = date(d.day, { weekday: "long" }); if (!d.why) return box.replaceChildren();
  const W = Object.entries(d.why).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])), mx = Math.max(2, ...W.map(w => Math.abs(w[1]))), sg = v => Math.abs(v) < .05 ? "0 ft" : `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)} ft`;
  const change = d.level - f.river.level;
  box.replaceChildren(el("h4", `Why ${ft(d.level)} on ${name}?`),
    el("p", `The river is at ${ft(f.river.level)}. ${Math.abs(change) < .15 ? "The model expects almost no change." : `The model expects it to ${change > 0 ? "rise" : "fall"} about ${ft(Math.abs(change))}.`} Here is what pushed that number up or down, compared with an average day:`),
    ...W.map(([t, v]) => { const r = el("div", null, "push"), k = el("div", null, "track"), i = el("i", null, v < 0 ? "down" : ""), w = Math.abs(v) / mx * 50; i.style.width = `${w}%`; i.style.left = v < 0 ? `${50 - w}%` : "50%"; k.append(i); r.append(el("span", t), el("span", sg(v)), k); return r; }),
    el("p", `The model starts from an average day (${sg(d.start)}) and adds these pushes to get its answer. Small gaps are rounding.`));
}

function compare(c) {
  const { flood, W, H, meta } = c, q = cmp * meta.q, [w, s, e, nn] = meta.bounds, lat = (s + nn) / 2 * Math.PI / 180;
  const acres = (e - w) * 111320 * Math.cos(lat) / W * (nn - s) * 110850 / H / 4046.86; let a = 0, b = 0;
  const cv = [$("before"), $("after")], im = cv.map(v => { v.width = W; v.height = H; return v.getContext("2d").createImageData(W, H); });
  const set = (d, p, r) => { d[p] = r[0]; d[p + 1] = r[1]; d[p + 2] = r[2]; d[p + 3] = 255; };
  for (let p = 0; p < W * H * 4; p += 4) {
    const L = flood[p], P = flood[p + 1], F = flood[p + 2];
    if (F & 8) { set(im[0].data, p, [18, 48, 63]); set(im[1].data, p, [18, 48, 63]); continue; }
    if (F & 1) { set(im[0].data, p, [214, 208, 196]); set(im[1].data, p, [214, 208, 196]); continue; }
    if (!(F & 2)) continue;
    if (P !== NONE && P <= q) { set(im[0].data, p, [116, 181, 216]); a++; }
    if (L !== NONE && L <= q) { set(im[1].data, p, [10, 90, 148]); b++; }
  }
  cv.forEach((v, i) => v.getContext("2d").putImageData(im[i], 0, 0));
  const cap = (id, k, t) => $(id).replaceChildren(el("strong", `${n(Math.round(k * acres / 100) * 100)} acres`), t);
  cap("cap-before", a, "could flood, from terrain alone"); cap("cap-after", b, "marked likely by the AI");
  $("cmp").replaceChildren(...[["Minor flood", 45], ["Major flood", 50], ["Harvey's peak", 55]].map(([t, v]) => { const x = el("button", `${t}, ${v} ft`); x.setAttribute("aria-pressed", v === cmp); x.onclick = () => { cmp = v; compare(c); [...$("cmp").children].find(z => z.textContent === x.textContent).focus(); }; return x; }));
}

/** Drawn once: test results and training facts. */
export function facts(c) {
  const { meta, sw } = c; compare(c);
  const row = (a, t) => { const r = el("tr"); r.append(...a.map(x => el(t, x))); return r; }, h = el("thead"), b = el("tbody");
  h.append(row(["Days ahead", "Our AI", "Assuming no change"], "th")); b.append(...Object.entries(meta.river_test).map(([k, v]) => row([k, ft(v[0]), ft(v[1])], "td"))); $("t-river").replaceChildren(h, b);
  if (sw) { $("n-days").textContent = n(sw.river.rows); $("n-images").textContent = `${sw.map.images} radar images of`; }
  const X = v => 130 + v / .6 * 290, ps = Object.entries(meta.passes).sort();
  $("passes").innerHTML = [0, .2, .4, .6].map(v => `<path d="M${X(v)} 8V300" stroke="#c8d6dc"/><text x="${X(v)}" y="320" text-anchor="middle">${pc(v)}</text>`).join("") + ps.map(([d, r], i) => { const y = 20 + i * 24.5, t = date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`, { month: "short", day: "numeric", year: "numeric" }); return `<text x="0" y="${y + 4}">${t}</text><path d="M${X(r.baseline.iou)} ${y}H${X(r.ai.iou)}" stroke="#0a5a94" stroke-width="3"/><circle cx="${X(r.baseline.iou)}" cy="${y}" r="5" fill="#fff" stroke="#12303f" stroke-width="2"/><circle cx="${X(r.ai.iou)}" cy="${y}" r="6" fill="#0a5a94"/>`; }).join("");
  $("passes").setAttribute("aria-label", `Match with the satellite, terrain only then with AI: ${ps.map(([d, r]) => `${d} ${pc(r.baseline.iou)} then ${pc(r.ai.iou)}`).join("; ")}`);
}
/** Redrawn whenever new data arrives. */
export function latest({ fc, official, now, minor }) {
  if (fc) { const t = new Date(fc.made).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "long", hour: "numeric", minute: "2-digit" }); $("ran").textContent = `Two machine learning models do the predicting. One forecasts the river. The other marks where the water is likely to go. This is what they did on ${t}.`; }
  basin(fc); days(fc, official, fc ? now ?? fc.river.level : null, minor);
}
