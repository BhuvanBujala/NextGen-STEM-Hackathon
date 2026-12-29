/* Finds the quickest drive that stays off roads the river would cover. No page or network access, so it can be tested alone (tests/router.test.mjs).
   Levels are river heights at the Richmond gauge, in feet. A road piece "closes" at the lowest river level that puts part of it under water on our map. */
export const MARGIN = 2;            // ft kept between the planned river level and any road we use; our map misses measured Harvey water marks by 1.6 ft on average
export const NEAR = 3;              // ft above that: still open, but we avoid it when another road costs little more
export const MAX_SNAP = 1500;       // m from a road; farther than this we have no route to offer
export const ONEWAY = 1, BRIDGE = 2, LEVEE = 4, RAMP = 8, HIGHWAY = 16, ROUND = 32, TOLL = 64, UNSTUDIED = 128;
const NONE = 255, M = 111320, rad = Math.PI / 180;

/* ---------- reading the road file ---------- */
/** buf: roads.bin after gunzip (layout in pipeline/roads.py write()); info: roads.json */
export function decode(buf, info) {
  const u = new Uint8Array(buf), n = info.nodes, e = info.edges, s = info.bends, [w, so, ea, no] = info.box; let o = 0;
  const i32 = k => { const a = new Int32Array(k); for (let i = 0; i < k; i++) a[i] = u[o + i] | u[o + k + i] << 8 | u[o + 2 * k + i] << 16 | u[o + 3 * k + i] << 24; o += 4 * k; return a; }, u8 = k => u.slice(o, o += k);
  if (u.length !== 8 * n + 24 * e + 8 * s) throw Error("The road file is damaged or out of date.");
  const qx = i32(n), qy = i32(n), from = i32(e), to = i32(e), count = i32(e), bx = i32(s), by = i32(s), meters = i32(e), name = i32(e), closes = u8(e), creek = u8(e), mph = u8(e), flags = u8(e);
  for (let i = 1; i < n; i++) { qx[i] = qx[i] + qx[i - 1] & 65535; qy[i] = qy[i] + qy[i - 1] & 65535; }
  const X = q => w + q / 65535 * (ea - w), Y = q => so + q / 65535 * (no - so), lon = Float64Array.from(qx, X), lat = Float64Array.from(qy, Y), start = new Int32Array(e + 1), blon = new Float64Array(s), blat = new Float64Array(s);
  for (let i = 0, k = 0, a = 0; i < e; i++) { a += from[i]; from[i] = a; to[i] += a; start[i] = k; let x = qx[a], y = qy[a]; for (let j = 0; j < count[i]; j++, k++) { x += bx[k]; y += by[k]; blon[k] = X(x); blat[k] = Y(y); } start[i + 1] = k; }
  return graph({ lon, lat, from, to, start, blon, blat, meters, name, closes, creek, mph, flags, names: info.names, q: info.q });
}
/** Adds what the search needs: roads leaving each corner, risk on bridges, a grid for finding the nearest road. */
export function graph(g) {
  const n = g.lon.length, e = g.from.length, out = new Int32Array(n + 1), deg = new Uint8Array(n);
  for (let i = 0; i < e; i++) { out[g.from[i] + 1]++; if (!(g.flags[i] & ONEWAY)) out[g.to[i] + 1]++; deg[g.from[i]]++; deg[g.to[i]]++; }
  for (let i = 0; i < n; i++) out[i + 1] += out[i];
  const at = out.slice(), arc = new Int32Array(out[n]); // arc: road number x 2, +1 when driven backwards
  for (let i = 0; i < e; i++) { arc[at[g.from[i]]++] = i * 2; if (!(g.flags[i] & ONEWAY)) arc[at[g.to[i]]++] = i * 2 + 1; }
  // our map can't see a bridge deck, so a bridge gets the lowest closing level of the roads that lead onto it
  const low = new Uint8Array(n).fill(NONE), approach = new Uint8Array(e).fill(NONE);
  for (let i = 0; i < e; i++) if (!(g.flags[i] & BRIDGE)) for (const v of [g.from[i], g.to[i]]) low[v] = Math.min(low[v], g.closes[i], g.creek[i]);
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i < e; i++) if (g.flags[i] & BRIDGE) { const v = Math.min(low[g.from[i]], low[g.to[i]]); if (v < approach[i]) approach[i] = low[g.from[i]] = low[g.to[i]] = v; }
  const secs = new Float32Array(e); for (let i = 0; i < e; i++) secs[i] = g.meters[i] / (g.mph[i] * .44704) + (g.flags[i] & (HIGHWAY | RAMP) || deg[g.to[i]] < 3 ? 0 : CORNER);
  const cell = .004, box = [Math.min(...minmax(g.lon)), Math.min(...minmax(g.lat))], cols = Math.ceil((minmax(g.lon)[1] - box[0]) / cell) + 1, grid = new Map(), G = { ...g, out, arc, approach, secs, grid, cell, box, cols };
  for (let i = 0; i < e; i++) { const p = line(G, i); let last = -1; for (let k = 1; k < p.length; k++) { const [x0, y0] = p[k - 1], [x1, y1] = p[k], m = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) / cell * 2)); for (let j = 0; j <= m; j++) { const c = key(G, x0 + (x1 - x0) * j / m, y0 + (y1 - y0) * j / m); if (c !== last) { last = c; const a = grid.get(c); if (!a) grid.set(c, [i]); else if (a.at(-1) !== i) a.push(i); } } } }
  return G;
}
const CORNER = 2.5; // s lost at an ordinary street corner
const minmax = a => { let l = Infinity, h = -Infinity; for (const v of a) { if (v < l) l = v; if (v > h) h = v; } return [l, h]; };
const key = (g, x, y) => Math.floor((y - g.box[1]) / g.cell) * g.cols + Math.floor((x - g.box[0]) / g.cell);
/** Points along road piece i, from its start to its end */
export function line(g, i) { const p = [[g.lon[g.from[i]], g.lat[g.from[i]]]]; for (let k = g.start[i]; k < g.start[i + 1]; k++) p.push([g.blon[k], g.blat[k]]); p.push([g.lon[g.to[i]], g.lat[g.to[i]]]); return p; }
export const dist = ([a, b], [c, d]) => Math.hypot((c - a) * M * Math.cos((b + d) / 2 * rad), (d - b) * M);
const bearing = ([a, b], [c, d]) => (Math.atan2((c - a) * Math.cos(b * rad), d - b) / rad + 360) % 360;
const bend = (a, b) => ((b - a + 540) % 360) - 180; // -180..180, right is positive

/* ---------- which roads are open ---------- */
/** Closed when the planned level plus the margin reaches it. Bridges have no level of their own: see approach. */
export const closed = (g, i, level) => !(g.flags[i] & BRIDGE) && g.closes[i] <= (level + MARGIN) * g.q;
const doubt = (g, i, level) => (g.flags[i] & BRIDGE ? g.approach[i] : g.creek[i]) <= (level + MARGIN) * g.q;
/** Nearest road to a point: {edge, t (0-1 along it), point, meters} or null. ok(edge) can rule roads out. */
export function snap(g, lon, lat, ok = () => true, max = MAX_SNAP) {
  const kx = M * Math.cos(lat * rad); let best = null, bd = max;
  const cx = Math.floor((lon - g.box[0]) / g.cell), cy = Math.floor((lat - g.box[1]) / g.cell), reach = Math.ceil(max / (g.cell * kx));
  for (let r = 0; r <= reach; r++) {
    if (best && (r - 1) * g.cell * kx > bd) break;
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x += Math.abs(y - cy) === r ? 1 : Math.max(1, 2 * r)) {
      if (x < 0 || x >= g.cols) continue;
      for (const i of g.grid.get(y * g.cols + x) || []) {
        if (!ok(i)) continue; const p = line(g, i); let run = 0, hit = null; // distance to each stretch of the road
        for (let k = 1; k < p.length; k++) { const ax = (p[k - 1][0] - lon) * kx, ay = (p[k - 1][1] - lat) * M, dx = (p[k][0] - p[k - 1][0]) * kx, dy = (p[k][1] - p[k - 1][1]) * M, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0, d = Math.hypot(ax + t * dx, ay + t * dy), seg = Math.sqrt(L); if (d < bd) { bd = d; hit = [run + t * seg, [lon + (ax + t * dx) / kx, lat + (ay + t * dy) / M]]; } run += seg; }
        if (hit) best = { edge: i, t: run ? hit[0] / run : 0, point: hit[1], meters: bd };
      }
    }
  }
  return best;
}

/** The highway lane that leaves the map in the right direction: exit {lon, lat, heading} from roads.json */
export const exitAt = (g, x, level = 0) => snap(g, x.lon, x.lat, i => { if (!(g.flags[i] & HIGHWAY) || !(g.flags[i] & ONEWAY) || closed(g, i, level)) return false; const p = line(g, i); return Math.abs(bend(x.heading, bearing(p[0], p.at(-1)))) < 45; }, 600);
const WORDS = { fwy: "freeway", blvd: "boulevard", rd: "road", dr: "drive", st: "street", ave: "avenue", ln: "lane", pkwy: "parkway", s: "south", n: "north", w: "west", e: "east" };
const tidy = t => t.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
/** Where to pull up at a place: on the street in its address when that street passes close by, else on the nearest road. */
export function door(g, p, level = 0) {
  const st = tidy((p.address || "").split(",")[0].replace(/^\d+\s+/, "")), full = st.map((w, i) => i && WORDS[w] || (st.length > 1 && !i && WORDS[w]) || w).join(" "), raw = st.join(" "), hit = new Map();
  const ok = i => { const n = g.name[i]; if (!hit.has(n)) { const t = tidy(g.names[n]).join(" "); hit.set(n, !!raw && (t.includes(raw) || t.includes(full))); } return hit.get(n) && !(g.flags[i] & (RAMP | HIGHWAY)) && !closed(g, i, level); };
  return snap(g, p.lon, p.lat, ok, 600);
}
/** Where the drive starts: the nearest road. wet: that road is under water at this level and no open road is close enough to walk to. */
export function begin(g, lon, lat, level) {
  const any = snap(g, lon, lat); if (!any) return null; if (!closed(g, any.edge, level)) return { ...any, wet: false };
  const dry = snap(g, lon, lat, i => !closed(g, i, level), any.meters + 60); return dry ? { ...dry, wet: false } : { ...any, wet: true, closes: g.closes[any.edge] / g.q };
}

/* ---------- search ---------- */
/** Quickest time from one start to every corner it can reach at this river level (Dijkstra, binary heap in typed arrays).
    free: ignore the river (used to see what the usual route would be). Returns null when no open road is near the start. */
export function reach(g, start, level, free = false) {
  const ok = free ? () => true : i => !closed(g, i, level), s = start.edge != null ? start : snap(g, start.lon, start.lat, ok); if (!s || !ok(s.edge)) return null;
  const n = g.lon.length, cost = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n); let H = new Int32Array(4096), P = new Float64Array(4096), size = 0;
  const push = (v, p) => { if (size === H.length) { const h = new Int32Array(size * 2), q = new Float64Array(size * 2); h.set(H); q.set(P); H = h; P = q; } let i = size++; while (i) { const u = i - 1 >> 1; if (P[u] <= p) break; H[i] = H[u]; P[i] = P[u]; i = u; } H[i] = v; P[i] = p; };
  const pop = () => { const v = H[0], x = H[--size], p = P[size]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= size) break; if (c + 1 < size && P[c + 1] < P[c]) c++; if (P[c] >= p) break; H[i] = H[c]; P[i] = P[c]; i = c; } H[i] = x; P[i] = p; return v; };
  const price = i => g.secs[i] * (free ? 1 : weight(g, i, level)), first = (v, p, a) => { if (p < cost[v]) { cost[v] = p; prev[v] = a; push(v, p); } }, w = price(s.edge);
  first(g.to[s.edge], w * (1 - s.t), -2 - s.edge * 2); if (!(g.flags[s.edge] & ONEWAY)) first(g.from[s.edge], w * s.t, -3 - s.edge * 2);
  while (size) {
    const v = pop(); if (done[v]) continue; done[v] = 1;
    for (let k = g.out[v]; k < g.out[v + 1]; k++) { const a = g.arc[k], i = a >> 1; if (!free && closed(g, i, level)) continue; const u = a & 1 ? g.from[i] : g.to[i], c = cost[v] + price(i); if (c < cost[u]) { cost[u] = c; prev[u] = a; push(u, c); } }
  }
  return { g, start: s, level, free, cost, prev };
}
/** How much worse than its driving time a road counts: water near it, or only a narrow creek path to it, makes us look for another way. */
function weight(g, i, level) { const near = (g.flags[i] & BRIDGE ? NONE : g.closes[i]) <= (level + MARGIN + NEAR) * g.q; return doubt(g, i, level) ? 4 : near ? 1.6 : 1; }

/** Route from a finished search to a point: null when it can't be reached. to: {lon, lat} or {edge, t, point} */
export function route(r, to) {
  if (!r) return null; const { g, level, free } = r, ok = i => (free || !closed(g, i, level)) && (Number.isFinite(r.cost[g.from[i]]) || i === r.start.edge || !(g.flags[i] & ONEWAY) && Number.isFinite(r.cost[g.to[i]])), d = to.edge != null && ok(to.edge) ? to : to.lon != null ? snap(g, to.lon, to.lat, ok) : null; if (!d) return null;
  const i = d.edge, W = g.secs[i] * (free ? 1 : weight(g, i, level)), two = !(g.flags[i] & ONEWAY), s = r.start, opts = [];
  if (i === s.edge && (d.t >= s.t || two)) opts.push([Math.abs(d.t - s.t) * W, null]);
  opts.push([r.cost[g.from[i]] + d.t * W, g.from[i], 0]); if (two) opts.push([r.cost[g.to[i]] + (1 - d.t) * W, g.to[i], 1]);
  const b = opts.sort((x, y) => x[0] - y[0])[0]; if (!Number.isFinite(b[0])) return null;
  const legs = []; // [road, backwards, from t, to t] with t measured along the stored direction
  if (b[1] == null) legs.push([i, d.t < s.t ? 1 : 0, s.t, d.t]);
  else { legs.push([i, b[2], b[2] ? 1 : 0, d.t]); let v = b[1]; for (;;) { const a = r.prev[v]; if (a <= -2) { const k = -2 - a, j = k >> 1; legs.push([j, k & 1, s.t, k & 1 ? 0 : 1]); break; } const j = a >> 1, back = a & 1; legs.push([j, back, back ? 1 : 0, back ? 0 : 1]); v = back ? g.to[j] : g.from[j]; } legs.reverse(); }
  return measure(g, legs, level, s, d);
}
function cut(p, a, b) { // part of a line between two fractions, a may be past b
  if (a > b) return cut([...p].reverse(), 1 - a, 1 - b); if (a <= 0 && b >= 1) return p; const L = [0]; for (let k = 1; k < p.length; k++) L.push(L[k - 1] + dist(p[k - 1], p[k])); const T = L.at(-1) || 1, o = [];
  const at = f => { const x = f * T; let k = 1; while (k < p.length - 1 && L[k] < x) k++; const q = L[k] - L[k - 1] ? (x - L[k - 1]) / (L[k] - L[k - 1]) : 0; return [p[k - 1][0] + (p[k][0] - p[k - 1][0]) * q, p[k - 1][1] + (p[k][1] - p[k - 1][1]) * q]; };
  o.push(at(a)); for (let k = 1; k < p.length - 1; k++) if (L[k] > a * T && L[k] < b * T) o.push(p[k]); o.push(at(b)); return o;
}
function measure(g, legs, level, s, d) {
  let secs = 0, meters = 0, first = NONE, firstLeg = null, levee = 0, unstudied = 0, toll = false; const pts = [], doubts = new Map(), parts = [];
  for (const [i, back, a, b] of legs) {
    const f = Math.abs(b - a), m = g.meters[i] * f, p = cut(line(g, i), a, b); secs += g.secs[i] * f; meters += m;
    if (!(g.flags[i] & BRIDGE) && g.closes[i] < first) { first = g.closes[i]; firstLeg = i; }
    if (g.flags[i] & LEVEE) levee += m; if (g.flags[i] & UNSTUDIED) unstudied += m; if (g.flags[i] & TOLL) toll = true;
    if (doubt(g, i, level)) { const k = `${g.names[g.name[i]].replace(/^>.*/, "") || "an unnamed road"}|${g.flags[i] & BRIDGE ? "bridge" : "creek"}`, x = (g.flags[i] & BRIDGE ? g.approach[i] : g.creek[i]) / g.q; doubts.set(k, Math.min(doubts.get(k) ?? 99, x)); }
    parts.push({ edge: i, back, meters: m, secs: g.secs[i] * f, pts: p }); for (const q of p) if (!pts.length || pts.at(-1)[0] !== q[0] || pts.at(-1)[1] !== q[1]) pts.push(q);
  }
  return { secs, meters, pts, parts, level, start: s, end: d, first: first === NONE ? null : first / g.q, firstRoad: firstLeg == null ? null : g.names[g.name[firstLeg]].replace(/^>.*/, "") || "an unnamed road", levee, unstudied, toll, doubts: [...doubts].map(([k, l]) => ({ road: k.split("|")[0], kind: k.split("|")[1], level: l })) };
}
/** When no road stays dry at the planned level: the highest level at which there still is a way out to one of the places, so people know how early to leave.
    Returns {level, route, to} or null when even `now` is too high. */
export function early(g, start, tos, now, level) {
  const q = g.q, look = l => { const at = typeof start === "function" ? start(l / q) : start, r = at && reach(g, at, l / q); if (!r) return null; let best = null; tos.forEach((t, k) => { const x = route(r, t); if (x && (!best || x.secs < best.route.secs)) best = { route: x, to: k }; }); return best; };
  let lo = Math.ceil(now * q), hi = Math.floor(level * q), got = look(lo); if (!got) return null; let at = lo;
  while (lo < hi) { const mid = lo + hi + 1 >> 1, x = look(mid); if (x) { lo = at = mid; got = x; } else hi = mid - 1; }
  return { level: at / q, ...got };
}

/** The highest river level at which a drive from this spot still stays dry all the way to a safe place. The map report, the alerts and the evacuation page all use this one answer.
    places: from roads.json, each with its door(). Returns {level, route, to, start} or null when there is no such drive even at `now`. */
export function lastWay(g, places, lon, lat, now, top) {
  const from = l => { const s = begin(g, lon, lat, l); return s && !s.wet ? s : null; }, e = early(g, from, places.filter(p => p.trust).map(p => p.door || p), now ?? 0, top); return e && { ...e, start: from(e.level) };
}

/* ---------- choosing ---------- */
/** Chance (0-1) that the river gets to `level` this week, from forecast.json `chance`; null when it can't be said. */
export function chanceOf(level, chance) {
  if (!chance?.length || level == null) return null; const a = chance[0], z = chance.at(-1); if (level <= a[0]) return level === a[0] ? a[1] : null; if (level >= z[0]) return z[1];
  const i = chance.findIndex(c => c[0] >= level), [l0, p0] = chance[i - 1], [l1, p1] = chance[i]; return p0 + (p1 - p0) * (level - l0) / (l1 - l0);
}
/** Lower is better, in minutes: the drive, plus minutes for thin margin, chance the river closes it, doubtful roads, and places nobody has used as a shelter. An open official shelter always comes first. */
export function score({ route: r, place, level, chance }) {
  const margin = r.first == null ? 99 : r.first - level, p = r.first == null ? 0 : chanceOf(r.first, chance) ?? 0;
  const parts = { drive: r.secs / 60, margin: Math.max(0, 6 - margin) * 2, chance: p * 60, roads: r.doubts.length * 3 + (r.unstudied > r.meters / 2 ? 2 : 0), place: [12, 8, 3, 0][place.trust ?? 1] };
  return { total: Object.values(parts).reduce((a, b) => a + b, 0) - (place.official ? 1000 : 0), margin: r.first == null ? null : margin, parts };
}
/** Best place first, then others that are really different choices (at least `apart` metres from each other). */
export function rank(options, count = 4, apart = 2500) {
  const o = [...options].sort((a, b) => a.score.total - b.score.total), pick = [];
  for (const x of o) if (pick.length < count && (x.place.official || pick.every(y => dist([x.place.lon, x.place.lat], [y.place.lon, y.place.lat]) > apart))) pick.push(x); return pick;
}
/** First time the river is forecast to reach `level`: series [{time, level}] in time order. null when it stays below. */
export function reaches(series, level) {
  for (let i = 0; i < series.length; i++) { const b = series[i]; if (b.level < level) continue; const a = series[i - 1]; if (!a) return new Date(b.time); const f = (level - a.level) / (b.level - a.level), t0 = +new Date(a.time), t1 = +new Date(b.time); return new Date(t0 + (t1 - t0) * f); } return null;
}

/* ---------- directions ---------- */
const plain = n => n.replace(/ Toll(?=\)|$)/, "").replace(/;.*(?=\)|$)/, ""), road = n => plain(n).match(/\(([^)]+)\)$/)?.[1] ?? plain(n);
const WIND = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
/** [{text, road, meters, secs, point, turn}] turn: left, right, slight left, slight right, straight, back, start, end */
export function directions(g, r, place = "your destination") {
  const runs = []; // stretches with the same name
  for (const p of r.parts) {
    if (p.meters < 1 && r.parts.length > 1) continue; const f = g.flags[p.edge], nm = plain(g.names[g.name[p.edge]]), kind = f & ROUND ? "round" : f & RAMP ? "ramp" : "road", l = runs.at(-1);
    if (l && l.kind === kind && (l.nm === nm || kind !== "road")) { l.parts.push(p); if (!l.nm) l.nm = nm; } else runs.push({ nm, kind, parts: [p] });
  }
  for (let k = 0; k < runs.length; k++) runs[k].meters = runs[k].parts.reduce((a, p) => a + p.meters, 0);
  for (let k = 1; k < runs.length - 1; k++) { const a = runs[k - 1], b = runs[k], c = runs[k + 1]; // a short unnamed link inside one road is not a turn
    if (b.kind !== "ramp" && b.meters < 60 && a.kind === "road" && c.kind === "road" && a.nm === c.nm) { a.parts.push(...b.parts, ...c.parts); a.meters += b.meters + c.meters; runs.splice(k, 2); k--; } }
  for (let k = 1; k < runs.length; k++) { const b = runs[k]; if (b.kind === "road" && !b.nm && b.meters < 40) { runs[k - 1].parts.push(...b.parts); runs[k - 1].meters += b.meters; runs.splice(k--, 1); } }
  const len = u => u.parts.reduce((a, p) => a + p.meters, 0), turn = (a, b) => { const p = a.parts.at(-1).pts, q = b.parts[0].pts; return Math.abs(bend(bearing(p.at(-2) ?? p[0], p.at(-1)), bearing(q[0], q[1] ?? q[0]))); };
  for (let k = 1; k < runs.length; k++) { const a = runs[k - 1], b = runs[k], flat = turn(a, b) < 25; // the same highway under another name, or a few steps straight ahead, needs no instruction
    if (a.kind === "road" && b.kind === "road" && flat && (b.nm && road(a.nm) === road(b.nm) || len(b) < 160 && k < runs.length - 1)) { if (len(b) > len(a) && road(a.nm) === road(b.nm)) a.nm = b.nm; a.parts.push(...b.parts); runs.splice(k--, 1); } }
  if (runs.length > 1 && runs.at(-1).kind === "road" && len(runs.at(-1)) < 40) runs.at(-2).parts.push(...runs.pop().parts);
  for (const b of runs) b.meters = len(b);
  const steps = [], ends = p => { const q = p.flatMap(x => x.pts); return q; };
  let was = null, round = false;
  runs.forEach((b, k) => {
    const pts = ends(b.parts), far = (list, back) => { let d = 0, i = back ? list.length - 1 : 0; const z = back ? -1 : 1, s = list[i]; while (list[i + z] && d < 25) { i += z; d = dist(s, list[i]); } return back ? bearing(list[i], s) : bearing(s, list[i]); };
    const inb = was ? far(was, true) : null, outb = far(pts, false), a = was ? bend(inb, outb) : 0, on = b.nm.replace(/^>/, ""), secs = b.parts.reduce((x, p) => x + p.secs, 0); was = pts;
    if (b.kind === "round") { round = true; if (steps.length) { steps.at(-1).meters += b.meters; steps.at(-1).secs += secs; } else steps.push({ turn: "start", text: "Go around the roundabout", road: "", meters: b.meters, secs, point: pts[0] }); return; }
    const m = Math.abs(a), side = a > 0 ? "right" : "left", turn = !k ? "start" : m < 20 ? "straight" : m < 50 ? `slight ${side}` : m < 155 ? side : "back";
    const text = !k ? `Head ${WIND[Math.round(outb / 45) % 8]}${on ? ` on ${on}` : ""}` : round ? `At the roundabout, take the exit${on ? ` for ${on}` : ""}` : b.kind === "ramp" ? `${turn === "left" || turn === "right" ? `Turn ${side} onto` : "Take"} the ramp${b.nm.startsWith(">") ? ` toward ${on}` : ""}` : turn === "straight" ? `Continue ${on ? `on ${on}` : "straight"}` : turn === "back" ? `Make a U-turn${on ? ` onto ${on}` : ""}` : `${turn.startsWith("slight") ? `Keep ${side}` : `Turn ${side}`}${on ? ` onto ${on}` : " at the unnamed road"}`;
    round = false; steps.push({ turn, text: runs[k - 1]?.kind === "ramp" && b.kind === "road" && m < 50 && on ? `Merge onto ${on}` : text, road: on, meters: b.meters, secs, point: pts[0] });
  });
  steps.push({ turn: "end", text: `Arrive at ${place}`, road: "", meters: 0, secs: 0, point: r.pts.at(-1) }); return steps;
}
/** Up to `max` points that hold another map app to our route: the middle of the longest stretches the usual fastest route would not take, then of our longest roads. */
export function waypoints(r, usual, max = 3) {
  const same = new Set((usual?.parts || []).map(p => p.edge)), runs = []; let at = 0;
  for (const p of r.parts) { const off = !same.has(p.edge), l = runs.at(-1); if (l && l.off === off) { l.parts.push(p); l.meters += p.meters; } else runs.push({ off, parts: [p], meters: p.meters, at }); at += p.meters; }
  const mid = u => { let half = u.meters / 2, d = 0; for (const p of u.parts) { if (d + p.meters >= half) { const f = p.meters ? (half - d) / p.meters : 0, c = cut(p.pts, 0, Math.max(.01, f)); return { point: c.at(-1), at: u.at + half }; } d += p.meters; } };
  const off = runs.filter(u => u.off && u.meters > 150).sort((a, b) => b.meters - a.meters), pick = [];
  if (off.length) for (const u of off.slice(0, max)) pick.push(mid(u));
  if (off.length && off.length < max && off[0].meters > 4000) { const u = off[0], half = []; let d = 0; for (const p of u.parts) { (d < u.meters / 2 ? half[0] ??= { parts: [], meters: 0, at: u.at } : half[1] ??= { parts: [], meters: 0, at: u.at + d }).parts.push(p); const h = half.at(-1); h.meters += p.meters; d += p.meters; } if (half.length === 2) { pick.shift(); pick.push(...half.map(mid)); } } // one long detour: hold it at two points
  return pick.sort((a, b) => a.at - b.at).slice(0, max).map(p => p.point);
}
/** Google Maps address that needs no key: https://developers.google.com/maps/documentation/urls/get-started */
export function mapsUrl(from, to, via = []) {
  const f = ([x, y]) => `${y.toFixed(5)},${x.toFixed(5)}`, p = new URLSearchParams({ api: "1", origin: f([from.lon, from.lat]), destination: to.address ? `${to.name}, ${to.address}` : f([to.lon, to.lat]), travelmode: "driving" });
  if (via.length) p.set("waypoints", via.map(f).join("|")); return `https://www.google.com/maps/dir/?${p}`;
}
