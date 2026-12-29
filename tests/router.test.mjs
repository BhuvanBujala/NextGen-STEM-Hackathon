import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import zlib from "node:zlib"; import * as R from "../web/router.js";
/* ---------- a small made-up town ----------
   A --- B --- C      A-B-C is the short way; B-C closes at 50 ft
   |           |      A-D-C is the long way and never closes */
const Q = 4, N = 255, at = (x, y) => [-95.7 + x * .01, 29.6 + y * .01];
function town(roads, corners) {
  const n = corners.length, e = roads.length, names = [""], id = s => names.indexOf(s) < 0 ? names.push(s) - 1 : names.indexOf(s), P = corners.map(c => at(...c));
  return R.graph({ lon: Float64Array.from(P, p => p[0]), lat: Float64Array.from(P, p => p[1]), from: Int32Array.from(roads, r => r.a), to: Int32Array.from(roads, r => r.b), start: new Int32Array(e + 1), blon: new Float64Array(0), blat: new Float64Array(0),
    meters: Int32Array.from(roads, r => R.dist(P[r.a], P[r.b])), name: Int32Array.from(roads, r => id(r.name || "")), closes: Uint8Array.from(roads, r => r.closes ? r.closes * Q : N), creek: Uint8Array.from(roads, r => r.creek ? r.creek * Q : N), mph: Uint8Array.from(roads, r => r.mph || 30), flags: Uint8Array.from(roads, r => r.flags || 0), names, q: Q });
}
const A = 0, B = 1, C = 2, D = 3, square = (bc = {}, ab = {}) => town([{ a: A, b: B, name: "First Street", ...ab }, { a: B, b: C, name: "Second Street", ...bc }, { a: A, b: D, name: "Hill Road" }, { a: D, b: C, name: "Ridge Road" }], [[0, 0], [1, 0], [2, 0], [1, -3]]);
const p = (x, y) => { const [lon, lat] = at(x, y); return { lon, lat }; }, go = (g, a, b, l) => R.route(R.reach(g, a, l), b), roads = (g, r) => [...new Set(r.parts.map(x => g.names[g.name[x.edge]]))];

test("takes the short way when it is dry, the long way when it closes", () => {
  const g = square({ closes: 50 }); assert.deepEqual(roads(g, go(g, p(.02, 0), p(1.98, 0), 20)), ["First Street", "Second Street"]);
  const wet = go(g, p(.02, 0), p(1.5, -1.5), 50); assert.ok(!roads(g, wet).includes("Second Street"));
});
test("keeps the margin: a road closing at exactly level + margin is shut, a little above is open", () => {
  const g = square({ closes: 50 }), e = 1; assert.equal(R.closed(g, e, 50 - R.MARGIN), true); assert.equal(R.closed(g, e, 50 - R.MARGIN - .25), false);
});
test("no way out: route is null, and early() says how high the river can get before that", () => {
  const g = town([{ a: 0, b: 1, name: "Only Road", closes: 45 }, { a: 1, b: 2, name: "High Road" }], [[0, 0], [1, 0], [2, 0]]), from = { ...R.snap(g, ...at(.1, 0)) }, to = [p(1.9, 0)];
  assert.equal(R.begin(g, ...at(.1, 0), 45).wet, true); assert.equal(R.reach(g, from, 45), null);
  const e = R.early(g, from, to, 10, 50); assert.equal(e.level, 45 - R.MARGIN - .25); assert.ok(e.route.first === 45); assert.equal(R.early(g, from, to, 44, 50), null, "too late now");
});
test("starts beside a closed road only when an open one is really close", () => {
  const g = town([{ a: 0, b: 1, closes: 40, name: "Low" }, { a: 2, b: 3, name: "High" }], [[0, 0], [1, 0], [0, .03], [1, .03]]), far = town([{ a: 0, b: 1, closes: 40, name: "Low" }, { a: 2, b: 3, name: "High" }], [[0, 0], [1, 0], [0, .5], [1, .5]]);
  const near = R.begin(g, ...at(.5, 0), 50); assert.equal(near.wet, false); assert.equal(g.names[g.name[near.edge]], "High"); const no = R.begin(far, ...at(.5, 0), 50); assert.equal(no.wet, true); assert.equal(no.closes, 40);
});
test("a start off the road map has no route", () => { const g = square(); assert.equal(R.begin(g, -97, 30, 20), null); assert.equal(R.reach(g, { lon: -97, lat: 30 }, 20), null); });
test("one-way streets are only driven forward", () => {
  const g = town([{ a: 0, b: 1, name: "One Way", flags: R.ONEWAY }, { a: 1, b: 2, name: "Back" }, { a: 2, b: 0, name: "Around" }], [[0, 0], [1, 0], [.5, 2]]);
  assert.deepEqual(roads(g, go(g, p(.1, 0), p(.9, 0), 10)), ["One Way"]); const back = go(g, p(.9, 0), p(.1, 0), 10); assert.deepEqual(back.parts.map(x => g.names[g.name[x.edge]]), ["One Way", "Back", "Around", "One Way"]); assert.ok(back.parts.every(x => !(g.flags[x.edge] & R.ONEWAY) || !x.back));
});
test("bridges stay open but are marked when the roads onto them flood", () => {
  const g = town([{ a: 0, b: 1, name: "Bank" }, { a: 1, b: 2, name: "River Bridge", flags: R.BRIDGE, closes: 20 }, { a: 2, b: 3, name: "Far Bank" }, { a: 1, b: 4, name: "River Lane", closes: 48 }], [[0, 0], [1, 0], [2, 0], [3, 0], [1, 1]]);
  assert.equal(R.closed(g, 1, 57), false); assert.equal(g.approach[1] / Q, 48); assert.equal(go(g, p(0, 0), p(3, 0), 20).doubts.length, 0);
  const r = go(g, p(0, 0), p(3, 0), 50); assert.deepEqual(r.doubts, [{ road: "River Bridge", kind: "bridge", level: 48 }]);
});
test("creek-only roads stay usable but another way is preferred", () => {
  const g = square({ creek: 40 }), r = go(g, p(.02, 0), p(1.5, -1.5), 45); assert.ok(!roads(g, r).includes("Second Street"));
  const only = town([{ a: 0, b: 1, name: "Creek Road", creek: 40 }], [[0, 0], [1, 0]]), q = go(only, p(.1, 0), p(.9, 0), 45); assert.equal(q.doubts[0].kind, "creek");
});
test("a start behind a levee still gets a route, and the levee length is counted", () => { const g = square({}, { flags: R.LEVEE }), r = go(g, p(.5, 0), p(1.98, 0), 57); assert.ok(r.levee > 100); });
test("start and end on the same road", () => { const g = square(), r = go(g, p(.2, 0), p(.8, 0), 10); assert.equal(r.parts.length, 1); assert.ok(Math.abs(r.meters - .6 * g.meters[0]) < 5); });
test("an open official shelter always comes first; the rest are ranked and spread out", () => {
  const r = { secs: 600, meters: 9000, first: null, doubts: [], unstudied: 0 }, mk = (name, x, mins, more) => { const place = { name, ...p(x, 0), trust: 1, ...more }, route = { ...r, secs: mins * 60 }; return { place, route, score: R.score({ route, place, level: 50, chance: null }) }; };
  const list = R.rank([mk("near", 0, 5), mk("twin", .1, 6), mk("far", 6, 9), mk("shelter", 9, 40, { official: true, trust: 3 })]); assert.deepEqual(list.map(x => x.place.name), ["shelter", "near", "far"]);
  const thin = R.score({ route: { ...r, first: 52.5 }, place: { trust: 1 }, level: 50, chance: [[50, .4], [60, .1]] }), safe = R.score({ route: r, place: { trust: 1 }, level: 50, chance: [[50, .4], [60, .1]] }); assert.ok(thin.total > safe.total); assert.equal(thin.margin, 2.5);
});
test("time the river reaches a level is read between forecasts", () => {
  const s = [{ time: "2026-01-01T00:00:00Z", level: 40 }, { time: "2026-01-02T00:00:00Z", level: 50 }]; assert.equal(R.reaches(s, 45).toISOString(), "2026-01-01T12:00:00.000Z"); assert.equal(R.reaches(s, 51), null); assert.equal(R.reaches([], 1), null);
});
test("directions name the turns", () => { const g = square(), s = R.directions(g, go(g, p(.2, 0), p(1.5, -1.5), 10), "the school"); assert.equal(s[0].text, "Head east on First Street"); assert.ok(s.some(x => /^Turn right onto Ridge Road/.test(x.text)), JSON.stringify(s.map(x => x.text))); assert.equal(s.at(-1).text, "Arrive at the school"); });
test("Google Maps link needs no key and holds at most three stops", () => { const u = new URL(R.mapsUrl({ lon: -95.7, lat: 29.6 }, { lon: -95.8, lat: 29.7 }, [[-95.75, 29.65]])); assert.equal(u.searchParams.get("origin"), "29.60000,-95.70000"); assert.equal(u.searchParams.get("waypoints"), "29.65000,-95.75000"); assert.equal(u.searchParams.get("api"), "1"); });

/* ---------- the real road map ---------- */
const info = JSON.parse(fs.readFileSync(new URL("../web/data/roads.json", import.meta.url))), bin = fs.readFileSync(new URL("../web/data/roads.bin", import.meta.url)), g = R.decode(zlib.gunzipSync(bin), info), places = info.places.filter(x => x.trust), BOWIE = { lon: -95.71786, lat: 29.6263 };
let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, starts = n => { const o = []; while (o.length < n) { const s = { lon: -96 + rnd() * .5, lat: 29.42 + rnd() * .35 }; if (R.snap(g, s.lon, s.lat)) o.push(s); } return o; };
test("the road file matches its description", () => { assert.equal(bin.length, info.bytes); assert.equal(g.from.length, info.edges); assert.ok(g.from.every(v => v >= 0 && v < info.nodes) && g.to.every(v => v >= 0 && v < info.nodes)); assert.throws(() => R.decode(new Uint8Array(100), info)); });
test("no route uses a closed road or drives a one-way street backwards, from 40 starts at 5 levels", () => {
  let routes = 0; for (const s of starts(40)) for (const L of [8.5, 45, 50, 53, 55.2]) { const b = R.begin(g, s.lon, s.lat, L); if (!b || b.wet) continue; const r = R.reach(g, b, L); for (const to of places) { const x = R.route(r, to); if (!x) continue; routes++;
    for (const q of x.parts) { assert.equal(R.closed(g, q.edge, L), false); assert.ok(!(q.back && g.flags[q.edge] & R.ONEWAY)); } assert.ok(x.first == null || x.first > L + R.MARGIN);
    for (let i = 1; i < x.parts.length; i++) assert.ok(R.dist(x.parts[i - 1].pts.at(-1), x.parts[i].pts[0]) < 1, "pieces join"); } } assert.ok(routes > 2000, `${routes} routes`);
});
test("the early way out is open up to the level it names", () => { const from = R.snap(g, BOWIE.lon, BOWIE.lat), e = R.early(g, from, places, 8.5, 55.2); assert.ok(e.level > 45 && e.level < 55.2); assert.ok(e.route.parts.every(q => !R.closed(g, q.edge, e.level))); });
test("the sample route changes when roads go under water", () => { const to = places.find(x => /Cinco Ranch Junior/.test(x.name)), f = L => R.route(R.reach(g, R.begin(g, BOWIE.lon, BOWIE.lat, L), L), to).parts.map(q => q.edge).join(); assert.notEqual(f(8.5), f(50)); });
test("a search takes well under 150 ms", () => { const s = starts(10).map(x => R.begin(g, x.lon, x.lat, 45)).filter(x => x && !x.wet); R.reach(g, s[0], 45); const t = performance.now(); s.forEach(x => R.reach(g, x, 45)); assert.ok((performance.now() - t) / s.length < 150); });
test("every place has an address, a dry street to stop on, and a source for any claim about past use", () => { for (const x of info.places) { assert.match(x.address, /^\d+ .+, .+, TX \d{5}$/); assert.ok(R.door(g, x, 55.75) || R.snap(g, x.lon, x.lat, i => !R.closed(g, i, 55.75), 700), x.name); assert.equal(!!x.use, !!x.source); } });
test("each way out of the area leads to a highway lane", () => { for (const x of info.exits) assert.ok(R.exitAt(g, x), x.city); });
test("lastWay: one answer for every page, whatever level is being planned for", () => { const at = top => R.lastWay(g, info.places.map(p => ({ ...p, door: R.door(g, p) })), BOWIE.lon, BOWIE.lat, 0, top); const a = at(53.5), b = at(58); assert.equal(a.level, b.level); assert.ok(a.level > 45 && a.level < 53.5); assert.ok(!a.start.wet); });
