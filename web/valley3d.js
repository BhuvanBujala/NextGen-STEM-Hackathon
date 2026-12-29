/* The Brazos valley around Richmond, drawn live. The river level is one number sent to the graphics card, so the water moves in the same frame as the slider.
   Data and its layout: pipeline/scene.py. The ground picture was lit in Blender: pipeline/render.py. */
const K = .03, FT = .3048 / 1000 * 20, Z0 = 40, FLOOR = -.8, AT = new URL("valley/", import.meta.url), SKY = [.914, .941, .957]; // 1 unit is 1 km; heights are stretched 20 times
const VIEWS = { block: { az: -.42, pol: .86, dist: 0, x: -.2, z: 3.1, fog: [0, 0] }, valley: { az: .9, pol: 1.03, dist: 9.5, x: -.4, z: -.7, fog: [10, 30] } };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = t => t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
// Long loops hand the page back every few milliseconds, so typing never waits for the 3D.
const chan = new MessageChannel(), queue = []; chan.port1.onmessage = () => queue.shift()?.(); const rest = () => new Promise(r => { queue.push(r); chan.port2.postMessage(0); });
async function rows(n, f) { let t = performance.now(); for (let j = 0; j < n; j++) { f(j); if (performance.now() - t > 6) { await rest(); t = performance.now(); } } }
const get = async n => { const r = await fetch(new URL(n, AT)); if (!r.ok) throw Error(`${r.status} ${n}`); return r; };
const unzip = async n => new Uint8Array(await new Response((await get(n)).body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());

const LEVEL = `uniform float level,lo,top;
float surface(vec3 w){return w.x+(max(level,lo-2.)-lo)/(top-lo)*w.y;}                       // height of the river surface here, ft
float wet(vec3 w){return w.z<=level?smoothstep(0.,.5,level-w.z):0.;}                         // same rule as the flood map: the level that reaches this land
float waterY(vec3 w,float g){float s=surface(w);return mix(min(s,g-.4),s,w.z>63.?1.:wet(w));}`;
const HAZE = `uniform vec2 fog;uniform vec3 sky;vec3 haze(vec3 c,float d){return fog.y>0.?mix(c,sky,smoothstep(fog.x,fog.y,d)):c;}`;
const Y = `#define YY(ft) (((ft)-${Z0.toFixed(1)})*${FT.toFixed(7)})\n`;

const CSS = `.v3-canvas,.v3-still{position:absolute;inset:0;width:100%;height:100%;display:block}.v3-canvas{opacity:0;transition:opacity .5s}.v3-canvas.ready{opacity:1}.v3-canvas:focus-visible{outline-offset:-4px}.v3-still{object-fit:cover}
.v3-town{position:absolute;left:0;top:0;border:0;background:#fff;color:#10212e;border-radius:3px;font:600 .8125rem/1 "Public Sans",system-ui,sans-serif;padding:6px 8px;white-space:nowrap;will-change:transform;user-select:none;margin-top:-13px}.v3-town::after{content:"";position:absolute;left:50%;top:100%;height:13px;border-left:1.5px solid #fff}button.v3-town{cursor:pointer}button.v3-town:hover{color:#0b5688}span.v3-town{pointer-events:none}`;
/** view: "block" shows the whole model, "valley" flies low over the river. onlevel(ft) runs whenever the drawn level changes. pad: [right, bottom] px covered by panels. */
export async function valley(target, { level = 8.5, drift = true, controls = true, labels = true, view = "block", pad = [0, 0], onlevel = null, onready = null } = {}) {
  const box = target.tagName === "CANVAS" ? target.parentElement : target, canvas = target.tagName === "CANVAS" ? target : document.createElement("canvas"), still = matchMedia("(prefers-reduced-motion:reduce)"), lite = matchMedia("(pointer:coarse)").matches || innerWidth < 700;
  if (!document.getElementById("v3-css")) { const e = document.createElement("style"); e.id = "v3-css"; e.textContent = CSS; document.head.append(e); }
  let R, T; 
  const none = () => { const i = new Image(); i.src = new URL("poster.webp", AT); i.alt = "The Brazos valley around Richmond, seen from above"; i.className = "v3-still"; canvas.remove(); box.prepend(i); return { ok: false, setLevel() {}, flyTo() {}, reset() {}, setPad() {}, homes: () => null, destroy() { i.remove(); } }; };
  try { T = await import("./vendor/three.module.min.js"); R = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" }); } catch (e) { console.warn("No 3D here, showing a picture instead:", e.message); return none(); }
  let D, bin, pic; try { [D, bin, pic] = await Promise.all([get("valley.json").then(r => r.json()), unzip("valley.bin"), get("ground.webp").then(r => r.blob()).then(b => createImageBitmap(b, { imageOrientation: "flipY" }))]); } catch (e) { R.dispose(); console.error(e); return none(); }

  /* ---- numbers ---- */
  const { w, h } = D, N = w * h, ground = new Float32Array(N), reach = new Float32Array(N), slow = new Uint16Array(bin.slice(3 * N).buffer), G = D.gw * D.gh;
  await rows(h, j => { let v = 0; for (let i = 0, p = j * w; i < w; i++, p++) { v += (bin[p] | bin[N + p] << 8) << 16 >> 16; ground[p] = v / 10 + 20; reach[p] = bin[2 * N + p] / 4; } });
  const river = (i, j) => { const x = i / D.step, y = j / D.step, a = Math.min(D.gw - 2, x | 0), b = Math.min(D.gh - 2, y | 0), u = x - a, v = y - b, p = b * D.gw + a, q = o => (slow[o + p] * (1 - u) + slow[o + p + 1] * u) * (1 - v) + (slow[o + p + D.gw] * (1 - u) + slow[o + p + D.gw + 1] * u) * v; return [q(0) / 100, q(G) / 100]; };
  const X = i => (i - (w - 1) / 2) * K, Z = j => (j - (h - 1) / 2) * K, yy = ft => (ft - Z0) * FT, HX = X(w - 1), HZ = Z(h - 1);

  // Land the river can't reach although it is low enough lies behind a levee. Softening that mask draws the water's edge there as a line instead of 30 m steps.
  let dry = new Float32Array(N); await rows(h, j => { for (let i = 0; i < w; i++) { const p = j * w + i, [r, u] = river(i, j); dry[p] = reach[p] > 63 && r + (56 - D.lo) / (D.top - D.lo) * u > ground[p] ? 1 : 0; } });
  const hard = dry.slice(); for (const o of [1, w, 1, w]) { const a = dry, b = a.slice(); await rows(h - 2, j => { for (let p = (j + 1) * w + 1, e = p + w - 2; p < e; p++) b[p] = (a[p - o] + 2 * a[p] + a[p + o]) / 4; }); dry = b; }

  /* ---- ground and water share one grid ---- */
  const st = lite ? 2 : 1, cols = [], lines = []; for (let i = 0; i < w - 1; i += st) cols.push(i); cols.push(w - 1); for (let j = 0; j < h - 1; j += st) lines.push(j); lines.push(h - 1);
  const c = cols.length, l = lines.length, pos = new Float32Array(c * l * 3), info = new Float32Array(c * l * 4), shut = new Float32Array(c * l), all = new Uint32Array((c - 1) * (l - 1) * 6), some = new Uint32Array(all.length); let na = 0, ns = 0;
  await rows(l, b => { for (let a = 0; a < c; a++) { const i = cols[a], j = lines[b], p = b * c + a, s = j * w + i, [r, u] = river(i, j); pos[3 * p] = X(i); pos[3 * p + 1] = yy(ground[s]); pos[3 * p + 2] = Z(j); info[4 * p] = r; info[4 * p + 1] = u; info[4 * p + 2] = reach[s]; info[4 * p + 3] = ground[s]; shut[p] = (hard[s] + dry[s]) / 2; } });
  await rows(l - 1, b => { for (let a = 0; a < c - 1; a++) { const p = b * c + a, q = p + c, low = Math.min(info[4 * p + 2], info[4 * p + 6], info[4 * q + 2], info[4 * q + 6]) < 60; for (const k of [p, q, p + 1, p + 1, q, q + 1]) { all[na++] = k; if (low) some[ns++] = k; } } });

  /* ---- scene ---- */
  const tall = view === "block" && box.clientWidth < box.clientHeight, V = tall ? { ...VIEWS.block, az: -1.12, pol: .72, x: 0, z: .2 } : VIEWS[view], U = { level: { value: level }, lo: { value: D.lo }, top: { value: D.top }, time: { value: 0 }, sky: { value: new T.Vector3(...SKY) }, fog: { value: new T.Vector2(...V.fog) }, sun: { value: new T.Vector3(-.65, .62, .47).normalize() } };
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, .1, 200); scene.background = new T.Color().setRGB(...SKY); R.outputColorSpace = T.LinearSRGBColorSpace; // colors here are already as they should look on screen
  const tex = new T.Texture(pic); tex.flipY = false; tex.generateMipmaps = true; tex.minFilter = T.LinearMipmapLinearFilter; tex.anisotropy = Math.min(lite ? 4 : 16, R.capabilities.getMaxAnisotropy()); tex.needsUpdate = true;
  const n = 256, wave = new Uint8Array(n * n * 4), W = Array.from({ length: 26 }, (_, k) => { const a = k * 2.399, f = 3 + k * .9; return [Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f), k * k * 1.7, 1 / (2 + f * .5)]; }); // small tiling ripple picture: slopes in red and green
  await rows(n, y => { for (let x = 0; x < n; x++) { let u = 0, v = 0; for (const [a, b, p, m] of W) { const s = Math.cos((a * x + b * y) / n * 6.28318 + p) * m; u += s * a; v += s * b; } const q = (y * n + x) * 4; wave[q] = clamp(128 + u * 5, 0, 255); wave[q + 1] = clamp(128 + v * 5, 0, 255); wave[q + 3] = 255; } });
  const rip = new T.DataTexture(wave, n, n); rip.wrapS = rip.wrapT = T.RepeatWrapping; rip.magFilter = T.LinearFilter; rip.minFilter = T.LinearMipmapLinearFilter; rip.generateMipmaps = true; rip.anisotropy = 4; rip.needsUpdate = true;
  const mat = (vs, fs, more = {}, o = {}) => new T.ShaderMaterial({ uniforms: { ...U, ...more }, vertexShader: Y + LEVEL + vs, fragmentShader: Y + LEVEL + HAZE + fs, ...o });
  const Pa = new T.BufferAttribute(pos, 3), Ia = new T.BufferAttribute(info, 4), geo = (ix, extra) => { const g = new T.BufferGeometry(); g.setAttribute("position", Pa); if (extra) { g.setAttribute("info", Ia); g.setAttribute("shut", new T.BufferAttribute(shut, 1)); } g.setIndex(new T.BufferAttribute(ix, 1)); return g; }, add = (g, m, order = 0) => { const o = new T.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; scene.add(o); return o; };
  add(geo(all), mat(`varying vec2 u;varying float d;void main(){u=vec2(position.x/${(2 * HX).toFixed(4)}+.5,.5-position.z/${(2 * HZ).toFixed(4)});vec4 p=modelViewMatrix*vec4(position,1.);d=-p.z;gl_Position=projectionMatrix*p;}`,
    `uniform sampler2D map;varying vec2 u;varying float d;void main(){gl_FragColor=vec4(haze(texture2D(map,u).rgb,d),1.);}`, { map: { value: tex } }));
  add(geo(some.slice(0, ns), true), mat(`attribute vec4 info;attribute float shut;varying vec3 at;varying float d,deep,on,levee,bed;void main(){bed=1.-smoothstep(0.,6.,info.z);float y=waterY(info.xyz,info.w);deep=y-info.w;on=info.z>63.?1.:max(wet(info.xyz),smoothstep(0.,-.4,surface(info.xyz)-info.w));levee=shut;at=vec3(position.x,YY(y),position.z);vec4 p=modelViewMatrix*vec4(at,1.);d=-p.z;gl_Position=projectionMatrix*p;}`,
    `uniform sampler2D rip;uniform float time;uniform vec3 sun;varying vec3 at;varying float d,deep,on,levee,bed;
    void main(){float bank=fwidth(levee)+.001;if(deep<=0.||levee>.5+bank)discard;
      vec2 r=(texture2D(rip,at.xz*.31+vec2(time*.006,-time*.004)).rg+texture2D(rip,mat2(.8,.6,-.6,.8)*at.xz*.83+vec2(-time*.011,time*.008)).rg+texture2D(rip,mat2(.45,-.89,.89,.45)*at.xz*2.1+vec2(time*.02,time*.013)).rg-1.506)*(.3+.7*smoothstep(18.,5.,d));
      vec3 n=normalize(vec3(r.x*.16,1.,r.y*.16)),v=normalize(cameraPosition-at),q=reflect(-v,n);
      float k=smoothstep(0.,14.,deep),f=.03+.75*pow(1.-max(dot(v,n),0.),4.);
      vec3 c=mix(vec3(.36,.62,.76),vec3(.06,.32,.50),max(k,bed*.75));c*=1.+dot(r,sun.xz)*-.5;
      c=mix(c,mix(vec3(.86,.92,.95),vec3(.50,.70,.84),clamp(q.y*1.6,0.,1.)),f);c+=vec3(1.,.96,.88)*pow(max(dot(q,sun),0.),220.)*.8;
      float w=min(fwidth(deep)*1.6,.9),edge=(1.-smoothstep(0.,max(w,.12),deep))*smoothstep(26.,7.,d);
      gl_FragColor=vec4(haze(mix(c,vec3(.93,.97,.98),edge*.75),d),max(mix(.66,.95,max(k,bed)),edge*.8)*smoothstep(0.,.25,on)*smoothstep(.5+bank,.5-bank,levee));}`, { rip: { value: rip } }, { transparent: true }), 2);

  /* ---- cut sides of the block, and its shadow on the table ---- */
  const ring = []; for (let a = 0; a < c; a++) ring.push((l - 1) * c + a); for (let b = l - 1; b >= 0; b--) ring.push(b * c + c - 1); for (let a = c - 1; a >= 0; a--) ring.push(a); for (let b = 0; b < l; b++) ring.push(b * c);
  const sp = new Float32Array(ring.length * 6), si = new Float32Array(ring.length * 8), sf = new Float32Array(ring.length * 2), sx = []; ring.forEach((p, k) => { for (const t of [0, 1]) { sp.set(pos.subarray(3 * p, 3 * p + 3), (2 * k + t) * 3); si.set(info.subarray(4 * p, 4 * p + 4), (2 * k + t) * 4); sf[2 * k + t] = t; } if (k) sx.push(2 * k - 2, 2 * k - 1, 2 * k, 2 * k, 2 * k - 1, 2 * k + 1); });
  const side = new T.BufferGeometry(); side.setAttribute("position", new T.BufferAttribute(sp, 3)); side.setAttribute("info", new T.BufferAttribute(si, 4)); side.setAttribute("foot", new T.BufferAttribute(sf, 1)); side.setIndex(sx);
  add(side, mat(`attribute vec4 info;attribute float foot;varying float y,g,d;varying vec3 at;void main(){g=position.y;y=foot>.5?${FLOOR.toFixed(2)}:max(g,YY(waterY(info.xyz,info.w)));at=vec3(position.x,y,position.z);vec4 p=modelViewMatrix*vec4(at,1.);d=-p.z;gl_Position=projectionMatrix*p;}`,
    `varying float y,g,d;varying vec3 at;void main(){vec3 n=normalize(cross(dFdx(at),dFdy(at)));float s=.86+.14*abs(n.z),t=g-y;vec3 c=y>g+.0004?vec3(.10,.38,.56):mix(vec3(.42,.36,.29),mix(vec3(.66,.58,.48),vec3(.56,.48,.39),smoothstep(.1,.75,t)),smoothstep(.0,.05,t));gl_FragColor=vec4(haze(c*s,d),1.);}`, {}, { side: T.DoubleSide }));
  const table = new T.PlaneGeometry(HX * 4, HZ * 5); table.rotateX(-Math.PI / 2); table.translate(0, FLOOR - .02, 0);
  if (view === "block") add(table, mat(`varying vec2 p2;void main(){p2=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`, `varying vec2 p2;void main(){vec2 q=abs(p2-vec2(.5,-.2))-vec2(${HX.toFixed(3)},${HZ.toFixed(3)});float s=length(max(q,0.));gl_FragColor=vec4(.06,.14,.2,.34*exp(-s*1.1));}`, {}, { transparent: true, depthWrite: false }), 1);

  /* ---- camera ---- */
  const S = { az: V.az, pol: V.pol, dist: V.dist, x: V.x, z: V.z }, eye = new T.Vector3(); let fit = 30, W2 = 1, H2 = 1, idle = 0, phase = 0, spin = 0, fly = null, dirty = true, alive = true, seen = true, ratio = Math.min(2, devicePixelRatio || 1), cheap = false;
  const lim = () => { S.pol = clamp(S.pol, .12, view === "block" ? 1.38 : 1.3); S.dist = clamp(S.dist, 3, fit * 1.35); S.x = clamp(S.x, -HX, HX); S.z = clamp(S.z, -HZ, HZ); };
  const look = () => { lim(); eye.set(S.x + S.dist * Math.sin(S.pol) * Math.sin(S.az), .2 + S.dist * Math.cos(S.pol), S.z + S.dist * Math.sin(S.pol) * Math.cos(S.az)); cam.position.copy(eye); cam.near = Math.max(.05, S.dist * .04); cam.far = S.dist + 60; cam.lookAt(S.x, .2, S.z); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); };
  const size = () => { W2 = box.clientWidth || 1; H2 = box.clientHeight || 1; R.setPixelRatio(ratio); R.setSize(W2, H2, false); cam.aspect = W2 / H2; pad[0] || pad[1] ? cam.setViewOffset(W2, H2, pad[0] / 2, pad[1] / 2, W2, H2) : cam.clearViewOffset(); const free = Math.max(.3, (W2 - pad[0]) / H2), first = fit === 30 && !S.dist; const o = fit; fit = clamp((tall ? Math.max(9.4 / free, 9.4) : Math.max(13.8 / free, 9.2)) / Math.tan(Math.PI / 12), 24, 90); if (view === "block") S.dist = first ? fit * 1.03 : S.dist * fit / o; else fit = 26; dirty = true; };
  const ro = new ResizeObserver(size), io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; last = 0; }); let last = 0; if (!canvas.isConnected) box.prepend(canvas); canvas.className = "v3-canvas"; size(); ro.observe(box); io.observe(box);

  /* ---- town names ---- */
  const tags = labels ? D.towns.map(([name, i, j]) => { const e = document.createElement(controls === true ? "button" : "span"); e.className = "v3-town"; e.textContent = name; if (controls === true) { e.type = "button"; e.title = `Fly to ${name}`; e.onclick = () => api.flyTo(name); } box.append(e); const p = Math.round(j) * w + Math.round(i); return { e, at: new T.Vector3(X(i), yy(ground[p]) + .05, Z(j)), wide: e.offsetWidth }; }) : [], P = new T.Vector3();
  const place = () => { for (const t of tags) { P.copy(t.at); const far = P.distanceTo(cam.position); P.project(cam); const x = (P.x + 1) / 2 * W2, y = (1 - P.y) / 2 * H2, on = P.z < 1 && x > t.wide / 2 + 6 && x < W2 - pad[0] - t.wide / 2 - 6 && y > 40 && y < H2 - 10 && (!V.fog[1] || far < V.fog[1] * .72); t.e.style.visibility = on ? "" : "hidden"; if (on) t.e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`; } };

  /* ---- frames ---- */
  let move = null, ema = 8, count = 0; const stats = { frames: 0, last: 0 };
  const setL = v => { U.level.value = level = v; dirty = true; onlevel?.(v); };
  function frame(t) {
    if (!alive) return; requestAnimationFrame(frame); if (!seen || document.hidden) { last = 0; return; }
    const dt = last ? Math.min(.1, (t - last) / 1000) : .016, real = last ? t - last : 0; last = t; const calm = still.matches || cheap;
    if (move) { const k = clamp((t - (move.t0 ??= t)) / move.ms, 0, 1); setL(move.a + (move.b - move.a) * move.f(k)); if (k === 1) { const m = move; move = null; m.done(true); } }
    if (fly) { const k = clamp((t - (fly.t0 ??= t)) / fly.ms, 0, 1), e = ease(k); for (const q in fly.b) S[q] = fly.a[q] + (fly.b[q] - fly.a[q]) * e; if (k === 1) fly = null; dirty = true; }
    if (spin) { S.az += spin * dt; spin *= Math.exp(-dt * 5); if (Math.abs(spin) < .004) spin = 0; dirty = true; }
    if (!calm) { U.time.value += dt; if (drift && !held && !fly && (idle += dt) > 2.5) { phase += dt; S.az += Math.cos(phase * .11) * .011 * Math.min(1, (idle - 2.5) / 3) * dt * (view === "block" ? 1.6 : 1); } dirty = true; }
    if (!dirty) return; dirty = false; look(); R.render(scene, cam); stats.last = performance.now(); if (tags.length) place(); stats.frames++;
    if (real && real < 400) { ema += (real - ema) * .06; if (++count > 50 && ema > 24) { count = 0; if (ratio > .7) { ratio = Math.max(.7, ratio * .8); size(); } else if (ema > 60) cheap = true; ema = 12; } }
  }

  /* ---- hands ---- */
  const ps = new Map(); let held = false, gap = 0, mid = null, prev = 0; const off = new AbortController(), on = (e, f, o = {}) => canvas.addEventListener(e, f, { signal: off.signal, ...o });
  const pan = (dx, dy) => { const s = S.dist * .55 / H2, a = Math.sin(S.az), b = Math.cos(S.az), v = dy / Math.max(.35, Math.cos(S.pol)); S.x -= (dx * b + v * a) * s; S.z -= (-dx * a + v * b) * s; dirty = true; };
  if (controls) {
    const touch = controls === "page" ? "pan-y" : "none"; canvas.style.touchAction = touch; canvas.style.cursor = "grab";
    on("pointerdown", e => { ps.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); held = true; idle = spin = 0; fly = null; gap = 0; prev = e.timeStamp; canvas.style.cursor = "grabbing"; });
    on("pointermove", e => { const p = ps.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY;
      if (ps.size === 2) { const [a, b] = [...ps.values()], g = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (gap) { S.dist *= gap / g; pan(m[0] - mid[0], m[1] - mid[1]); } gap = g; mid = m; }
      else if (e.buttons & 2 || e.shiftKey) pan(dx, dy);
      else { S.az -= dx * .005; if (e.pointerType !== "touch" || touch === "none") S.pol -= dy * .004; const s = Math.max(.004, (e.timeStamp - prev) / 1000); spin = clamp(-dx * .005 / s, -2.5, 2.5); } prev = e.timeStamp; dirty = true; });
    const up = e => { ps.delete(e.pointerId); gap = 0; held = ps.size > 0; idle = 0; if (e.timeStamp - prev > 60 || still.matches) spin = 0; canvas.style.cursor = "grab"; }; on("pointerup", up); on("pointercancel", up); on("contextmenu", e => e.preventDefault());
    on("wheel", e => { e.preventDefault(); fly = null; idle = 0; S.dist *= Math.exp(clamp(e.deltaY * (e.deltaMode ? 20 : 1), -160, 160) * .0014); dirty = true; }, { passive: false });
    if (controls !== "page") { canvas.tabIndex = 0; canvas.setAttribute("role", "application"); on("keydown", e => { const k = { ArrowLeft: () => S.az -= .08, ArrowRight: () => S.az += .08, ArrowUp: () => S.pol -= .06, ArrowDown: () => S.pol += .06, "+": () => S.dist *= .9, "=": () => S.dist *= .9, "-": () => S.dist *= 1.1, 0: () => api.reset() }[e.key]; if (!k || e.ctrlKey || e.metaKey) return; e.preventDefault(); idle = 0; fly = null; k(); dirty = true; }); }
  }
  canvas.setAttribute("aria-label", "3D model of the Brazos valley around Richmond" + (controls && controls !== "page" ? ". Arrow keys turn it, plus and minus zoom, 0 resets the view." : ""));
  const go = (b, ms = 1400) => { idle = spin = 0; if (still.matches) { Object.assign(S, b); dirty = true; } else fly = { a: { ...S }, b, ms }; };

  /* ---- buildings load after the first picture ---- */
  let count2 = null;
  async function homes() {
    const b = await unzip("homes.bin"), m = D.homes, sk = lite ? 3 : 1, M = Math.ceil(m / sk), A = new Float32Array(M * 4), B = new Float32Array(M * 3), hist = new Uint32Array(257); let u = 0, v = 0;
    await rows(Math.ceil(m / 500), r => { for (let k = r * 500; k < Math.min(m, r * 500 + 500); k++) { u = u + (b[k] | b[m + k] << 8) & 65535; v = v + (b[2 * m + k] | b[3 * m + k] << 8) & 65535; const i = u / 64, j = v / 64, p = Math.round(j) * w + Math.round(i); hist[Math.round(reach[p] * 4)]++; if (k % sk) continue; const q = k / sk, [x, y] = river(i, j); A.set([X(i), ground[p], Z(j), clamp(b[4 * m + k] / 100, .12, 2.1)], q * 4); B.set([x, y, reach[p]], q * 3); } });
    let sum = 0; count2 = hist.map(x => sum += x); if (!alive) return;
    const g = new T.InstancedBufferGeometry(), f = [[[0, 1, 0], [-1, 1, 1, 1, 1, 1, 1, 1, -1, -1, 1, -1]], [[0, 0, 1], [-1, 0, 1, 1, 0, 1, 1, 1, 1, -1, 1, 1]], [[1, 0, 0], [1, 0, 1, 1, 0, -1, 1, 1, -1, 1, 1, 1]], [[0, 0, -1], [1, 0, -1, -1, 0, -1, -1, 1, -1, 1, 1, -1]], [[-1, 0, 0], [-1, 0, -1, -1, 0, 1, -1, 1, 1, -1, 1, -1]]];
    g.setAttribute("position", new T.Float32BufferAttribute(f.flatMap(x => x[1]), 3)); g.setAttribute("normal", new T.Float32BufferAttribute(f.flatMap(x => [...x[0], ...x[0], ...x[0], ...x[0]]), 3)); g.setIndex(f.flatMap((_, k) => [0, 1, 2, 0, 2, 3].map(x => x + 4 * k))); g.setAttribute("spot", new T.InstancedBufferAttribute(A, 4)); g.setAttribute("info", new T.InstancedBufferAttribute(B, 3)); g.instanceCount = M;
    add(g, mat(`attribute vec4 spot;attribute vec3 info;uniform vec3 sun;varying vec3 col;varying float d;void main(){float s=spot.w;vec3 p=vec3(spot.x,YY(spot.y)-.004,spot.z)+position*vec3(.0052+.0052*s,.016+.02*s,.0052+.0052*s);
      float in_=wet(info)*smoothstep(-.2,.6,surface(info)-spot.y);col=mix(vec3(.965,.955,.93),vec3(.80,.20,.15),in_)*(normal.y>.5?1.:.62+.3*max(dot(normal,sun),0.));vec4 q=modelViewMatrix*vec4(p,1.);d=-q.z;gl_Position=projectionMatrix*q;}`, `varying vec3 col;varying float d;void main(){gl_FragColor=vec4(haze(col,d),1.);}`), 1); dirty = true; onlevel?.(level);
  }

  const api = {
    ok: true, stats, canvas, get level() { return level; },
    /** Moves the river. animate: true, or how long in ms. Resolves true when it arrives, false if something else moved it first. */
    setLevel(ft, { animate = false, linear = false } = {}) { move?.done(false); move = null; ft = clamp(ft, 5, 58); if (!animate || still.matches) { setL(ft); return Promise.resolve(true); } return new Promise(done => { move = { a: level, b: ft, ms: animate === true ? 600 + Math.abs(ft - level) * 45 : animate, f: linear ? x => x : ease, done }; }); },
    stop() { move?.done(false); move = null; },
    flyTo(name) { const t = D.towns.find(t => t[0] === name); if (t) go({ x: X(t[1]), z: Z(t[2]), dist: 7, pol: 1.02 }); },
    reset() { go({ az: V.az, pol: V.pol, dist: V.dist || fit * 1.03, x: V.x, z: V.z }); },
    setPad(px) { pad = px; size(); },
    zoom(k) { go({ dist: clamp(S.dist * k, 3, fit * 1.35) }, 350); },
    /** Buildings in this model on land the river reaches at ft, or null while loading. */ homes: ft => count2 && count2[clamp(Math.floor(ft * 4), 0, 254)],
    camera: S,
    destroy() { alive = false; off.abort(); ro.disconnect(); io.disconnect(); tags.forEach(t => t.e.remove()); scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); tex.dispose(); rip.dispose(); R.dispose(); if (canvas !== target) canvas.remove(); }
  };
  look(); try { await R.compileAsync(scene, cam); } catch {} await rest(); R.render(scene, cam); place(); canvas.classList.add("ready"); onlevel?.(level); requestAnimationFrame(frame); homes().catch(e => console.warn("Buildings didn't load", e)); onready?.(api); return api;
}
