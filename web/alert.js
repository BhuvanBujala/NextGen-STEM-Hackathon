/* Decides whether a saved address needs a flood alert. No page or network access, so it can be tested alone.
   spot: {level: river level (ft) that could reach it, or null, levee: bool, exit: level where its last dry way out closes, or null}
   now: current level or null. ours: our own forecast, [{day, level}]. official: [{time, level}]. minor: official flood level. */
const HOUR = 36e5;
export function decide({ spot, now, ours, ageHours, official, minor }) {
  const useOurs = ours?.length && ageHours <= 12, useOfficial = official?.length > 0;
  if (!useOurs && !useOfficial) return { state: "unknown" };
  // A spot the river map doesn't reach can still be cut off, or sit behind a levee, so warn at flood level.
  const nearby = spot.level == null, wet = nearby ? minor : Math.max(spot.level, minor > 20 ? 20 : minor), cut = spot.exit != null && spot.exit < wet, need = cut ? spot.exit : wet;
  const first = [
    ...(useOfficial ? [{ src: "official", hit: official.find(o => o.level >= need), top: Math.max(...official.map(o => o.level)) }] : []),
    ...(useOurs ? [{ src: "ours", hit: ours.find(d => d.level >= need), top: Math.max(...ours.map(d => d.level)) }] : [])];
  const hits = first.filter(f => f.hit), base = { need, nearby, cut, levee: !!spot.levee, partial: !(useOurs && useOfficial) };
  if (now != null && now >= need) return { state: "alert", when: null, peak: Math.max(now, ...first.map(f => f.top)), by: "now", ...base };
  if (!hits.length) return { state: "clear", peak: Math.max(...first.map(f => f.top)), ...base };
  const t = h => h.hit.time ?? `${h.hit.day}T12:00`, soon = hits.reduce((a, b) => new Date(t(b)) < new Date(t(a)) ? b : a);
  return { state: "alert", when: t(soon), peak: Math.max(...hits.map(h => h.top)), by: hits.length === 2 ? "both" : hits[0].src, ...base };
}
/** Notify on a new alert, a peak at least 1 ft higher than last time, or once a day while it lasts. */
export function shouldNotify(result, last, at = Date.now()) {
  return result.state === "alert" && (!last || result.peak >= last.peak + 1 || at - last.at >= 24 * HOUR);
}
