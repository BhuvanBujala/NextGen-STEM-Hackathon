/* Turns one map square into "how deep" and "what next". No page or network access, so it can be tested alone.
   cell: {status, start: river level that reaches it, likely, own: river level at ground height, rise: local feet per foot at the gauge, creek: true when the only path is a narrow creek} */
export const ft = v => `${(+v).toFixed(1).replace(/\.0$/, "")} ft`;
const about = v => v < 1 ? "Under 1 ft" : `About ${Math.round(v)} ft`, S = (title, text) => ({ title, text });
const DRIVE = S("Never drive or walk through floodwater", "One foot of moving water can sweep a car away. Six inches can knock you down."),
  OFFICIAL = S("Check for official orders", "Follow evacuation orders from Fort Bend County and warnings from the National Weather Service."),
  HELP = S("In danger? Call 911", "If water traps you inside, go to the highest floor. Don't go into a closed attic. Call 211 for shelter information.");
const PLAN = [S("Know your way out", "Pick two routes that stay away from the river, and a place to stay on higher ground."),
  S("Check your flood insurance", "Home insurance rarely covers floods, and new flood policies often take 30 days to start."),
  S("Get official alerts", "Sign up for Fort Bend County emergency alerts, and keep phone alerts switched on.")];

export function depthAt(cell, level) { return cell.status !== "reach" || cell.start == null || level < cell.start ? null : Math.max(0, (level - cell.own) * cell.rise); }
export function chanceOf(level, chance) {
  if (!chance?.length || level == null) return null; const [a, z] = [chance[0], chance.at(-1)]; if (level <= a[0]) return null; if (level >= z[0]) return z[1];
  const i = chance.findIndex(c => c[0] >= level), [l0, p0] = chance[i - 1], [l1, p1] = chance[i]; return p0 + (p1 - p0) * (level - l0) / (l1 - l0);
}
export function report({ cell, level, week = null, minor = 45, range = [0, 0], chance = null }) {
  const none = (title, text, steps, more = {}) => ({ wet: false, depth: null, low: null, high: null, title, text, urgent: false, steps, levels: [], chance: null, ...more });
  if (cell.status === "outside") return none("Outside our map", "FloodGuard covers the Brazos through Fort Bend County, from Simonton to Thompsons.", [OFFICIAL, DRIVE]);
  if (cell.status === "unmodeled") return none("We haven't studied this spot", "It is too far from the Brazos for our river map. Creeks and heavy rain can still flood it.", [OFFICIAL, DRIVE]);
  if (cell.status === "water") return none("Open water", "This is the river, a lake or a pond.", [OFFICIAL, DRIVE]);
  const near = week != null && week >= minor;
  if (cell.status === "levee") return none("Behind a levee", "We assume the levee holds, so we can't give a depth here. If a levee fails, water can rise fast.", [...(near ? [S("Be ready to leave", "The river is forecast to reach flood level. Follow your levee district and Fort Bend County closely.")] : []), OFFICIAL, DRIVE, PLAN[0]]);
  if (cell.status === "dry" || cell.start == null) return none("Our map doesn't show the river reaching here", "That holds for river levels up to 58 ft, but it is not a promise. Our map misses some places that have flooded, and heavy rain can flood any street.", [OFFICIAL, DRIVE, PLAN[1]]);
  const at = l => { const d = depthAt(cell, l); return d == null ? { depth: null, low: null, high: null } : { depth: d, low: Math.max(0, d + range[0]), high: d + range[1] }; };
  const now = at(level), wet = now.depth != null, urgent = week != null && week >= Math.max(cell.start, 20), p = chanceOf(cell.start, chance);
  const levels = [...(week != null ? [["This week's peak", week]] : []), ["Minor flood", minor], ["Major flood", 50], ["Hurricane Harvey", 55.19]].map(([label, l]) => ({ label, level: l, ...at(l) }));
  const start = `Water could start reaching this spot when the river is near ${ft(Math.max(cell.start, 0))}.${cell.likely ? "" : " Our AI map doesn't mark it as likely, but the ground is low enough."}`;
  const creek = cell.creek ? " This spot is less certain: water could only get here along a creek, and creeks can also flood on their own." : "";
  const title = wet ? `${about(now.depth)} of water here` : "Dry here at this river level", text = wet ? `Expect somewhere from ${Math.floor(now.low)} to ${Math.ceil(now.high)} ft, measured from the ground. ${start}${creek}` : start + creek;
  const deep = now.depth ?? 0, act = [S(deep >= 1 || !wet ? "Leave before the water arrives" : "Move cars and valuables up now", deep >= 1 || !wet ? "Roads near the river flood first, so go early. Take medicine, papers, phones and pets." : "Shallow water still ruins cars and gets into homes. Be ready to leave if it rises."), OFFICIAL, DRIVE, HELP];
  const steps = urgent || wet ? act : [...PLAN, DRIVE];
  return { wet, ...now, title, text, urgent, steps, levels, chance: p };
}
