"use strict";
/* Every outside source the app reads. To move to another backend, set window.FLOODGUARD_API to its address
   (it should serve the same files), or replace one function here and keep the shape it returns. */
const Adapters = (() => {
  const base = (window.FLOODGUARD_API || "data").replace(/\/$/, "");
  const json = async (u, ms = 15000) => { const r = await fetch(u, { signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error(`${r.status} from ${u}`); return r.json(); };
  /** Keeps an outside reading for five minutes, so moving between pages doesn't use up the service's hourly limit. */
  const keep = async (key, get) => {
    try { const k = JSON.parse(sessionStorage.getItem(key)); if (k && Date.now() - k.at < 3e5) return k.v; } catch { /* ask again */ }
    const v = await get(); try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), v })); } catch { /* storage is off */ } return v;
  };
  return {
    file: name => `${base}/${name}`,
    /** Map settings, roads, places, test scores */ meta: () => json(`${base}/meta.json`),
    /** Neighborhood tables and outlines */ areas: () => json(`${base}/areas.json`),
    /** {made, river:{level,time}, days:[{day,level,low,high}], rain:[{day,inches,chance}], upstream_rain, read:{rain,flow}}; each day also has why:{input: feet} */
    forecast: () => json(`${base}/forecast.json?t=${Math.floor(Date.now() / 6e5)}`),
    /** Training facts for the AI section */ software: () => json(`${base}/software.json`),
    /** Newest satellite passes: {radar:{time,new_acres,...}, color:{time,cloud}, box, checked} */ satellite: () => json(`${base}/satellite.json?t=${Math.floor(Date.now() / 6e5)}`),
    /** {level, time} from USGS */
    async river() {
      const d = await keep("fg-usgs", () => json("https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items?monitoring_location_id=USGS-08114000&parameter_code=00065&f=json"));
      const p = d.features?.[0]?.properties, level = parseFloat(p?.value); if (!Number.isFinite(level)) throw new Error("no reading"); return { level, time: p.time };
    },
    /** [{time, level}] from the National Weather Service */
    async official() {
      const d = await keep("fg-nws", () => json("https://api.water.noaa.gov/nwps/v1/gauges/RMOT2/stageflow/forecast"));
      return (d.data || []).filter(x => x.primary > -100 && new Date(x.validTime) > Date.now() - 36e5).map(x => ({ time: x.validTime, level: x.primary }));
    },
    /** {name, lon, lat} or null */
    async place(q, [w, s, e, n]) {
      const r = await json(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&bounded=1&viewbox=${w},${n},${e},${s}&q=${encodeURIComponent(q)}`);
      return r.length ? { name: r[0].display_name.split(",").slice(0, 3).join(","), lon: +r[0].lon, lat: +r[0].lat } : null;
    }
  };
})();
