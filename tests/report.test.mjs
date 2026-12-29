import test from "node:test"; import assert from "node:assert/strict"; import { report } from "../web/report.js";
const spot = { status: "reach", start: 50, likely: true, own: 48, rise: 1.1 }, range = [-1.3, 5.5], chance = [[12, .9], [30, .5], [45, .2], [50, .1], [56, .02]];
const go = (o = {}, c = {}) => report({ cell: { ...spot, ...c }, level: 55, week: 9, minor: 45, range, chance, ...o }), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const words = r => [r.title, r.text, ...r.steps.flatMap(s => [s.title, s.text])].join(" ").toLowerCase();
const numbers = (v, at = "report") => { if (typeof v === "number") assert.ok(Number.isFinite(v), `${at} is ${v}`); else if (typeof v === "string") assert.ok(!/NaN|undefined|null|Infinity/.test(v), `${at}: ${v}`); else if (v && typeof v === "object") for (const k in v) numbers(v[k], `${at}.${k}`); };
const NO_DEPTH = ["outside", "unmodeled", "levee", "water", "dry"], blank = { start: null, likely: false };

test("depth and range follow the rule", () => { const r = go(); assert.ok(r.wet); near(r.depth, 7 * 1.1); near(r.low, 7 * 1.1 - 1.3); near(r.high, 7 * 1.1 + 5.5); });
test("dry below the start level, wet exactly at it", () => { const a = go({ level: 49.9 }), b = go({ level: 50 }); assert.equal(a.wet, false); assert.equal(a.depth, null); assert.equal(b.wet, true); near(b.depth, 2.2); });
test("depth and low end never go below zero", () => { const r = go({ level: 50 }, { own: 53 }); assert.equal(r.depth, 0); assert.equal(r.low, 0); assert.ok(r.high >= r.depth); });
test("depth never falls as the river rises", () => { let last = 0; for (let l = 5; l <= 58; l += .5) { const r = go({ level: l }); assert.equal(r.wet, l >= 50); if (r.wet) { assert.ok(r.depth >= last, `at ${l}`); assert.ok(r.low <= r.depth && r.depth <= r.high); last = r.depth; } } });
test("the table of levels agrees with the rule and rises", () => { const r = go(), known = r.levels.filter(l => l.depth != null); assert.ok(r.levels.length >= 3 && known.length); for (const l of r.levels) { assert.ok(l.label); if (l.level < 50) assert.equal(l.depth, null); else near(l.depth, (l.level - 48) * 1.1); } });
for (const status of NO_DEPTH) test(`${status}: never a depth, always something to do`, () => {
  for (const level of [8, 45, 58]) for (const week of [9, 56]) for (const c of [blank, { start: 40, own: 30 }]) { const r = go({ level, week }, { status, ...c }); if (status === "dry" && c.start) continue; assert.equal(r.wet, false); assert.equal(r.depth, null); assert.ok(r.levels.every(l => l.depth == null)); assert.ok(r.steps.length); numbers(r); }
});
test("no result calls a place safe or promises anything", () => {
  for (const status of [...NO_DEPTH, "reach"]) for (const level of [8, 55]) { const t = words(go({ level }, status === "reach" ? {} : { status, ...blank })); assert.doesNotMatch(t, /\b(you are|you're|this (spot|place) is|it is|it's) safe\b|\bno risk\b|\bwill (not|never) flood\b|\bguaranteed\b|\bwon't flood\b/, status); }
  assert.match(words(go({}, { status: "dry", ...blank })), /not a (promise|guarantee)|can flood|misses/);
});
test("urgent only when this week's peak reaches the spot", () => { assert.equal(go({ week: 49.9 }).urgent, false); assert.equal(go({ week: 50 }).urgent, true); assert.equal(go({ week: 9, level: 58 }).urgent, false, "looking at a what-if level is not urgent"); assert.equal(go({ week: 56, level: 8 }).urgent, true, "still urgent while looking at a low level"); });
test("wet or urgent: don't drive through water, 911, official orders", () => { for (const r of [go(), go({ level: 50 }, { own: 50 }), go({ week: 56, level: 8 })]) { const t = r.steps.map(s => `${s.title} ${s.text}`).join(" "); assert.match(t, /never drive|don't drive/i); assert.match(t, /911/); assert.match(t, /National Weather Service|Fort Bend County/); } });
test("behind a levee: says it is assumed, and warns when the river is high", () => { const calm = go({}, { status: "levee", ...blank }), high = go({ week: 50 }, { status: "levee", ...blank }); assert.match(words(calm), /assume/); assert.notDeepEqual(calm.steps, high.steps); });
test("chance follows the level that reaches the spot", () => { near(go().chance, .1); near(go({}, { start: 53, own: 53 }).chance, .06); const c = go({}, { start: 58, own: 58 }).chance; assert.ok(c == null || c <= .02); });
test("missing forecast or chance never shows broken numbers", () => { for (const o of [{ chance: null }, { chance: [] }, { chance: undefined }, { week: null }, { week: undefined }, { week: null, chance: null }]) for (const level of [8, 55]) { const r = go({ ...o, level }); numbers(r); assert.equal(r.urgent && o.week == null && "week" in o, false); assert.ok(r.steps.length); } });
test("every step has a title and a plain explanation", () => { for (const r of [go(), go({ level: 8 }), go({}, { status: "levee", ...blank })]) for (const s of r.steps) assert.ok(s.title && s.text.length > 10); });

test("creek-only land is called less certain, and other land is not", () => {
  const cell = { status: "reach", start: 50, likely: false, own: 49, rise: 1 }, go = creek => report({ cell: { ...cell, creek }, level: 55, week: 9, minor: 45, range: [-1, 5], chance: null });
  assert.match(go(true).text, /less certain/); assert.doesNotMatch(go(false).text, /less certain/); assert.equal(go(true).depth, go(false).depth);
});
