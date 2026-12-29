/* Draws the flood map on the graphics card. The page sends the river level; the card colors every square itself, so dragging stays smooth.
   data: RGBA per square = level when flooding is likely, level when it is possible, flags, rain that fills it */
const VS = `precision highp float; attribute vec2 a; uniform mat4 m; uniform vec4 box; varying vec2 uv;
void main() { uv = a; gl_Position = m * vec4(mix(box.xy, box.zw, a), 0., 1.); }`;
const FS = `precision highp float; varying vec2 uv; uniform sampler2D t; uniform vec2 size; uniform float level, rain, dpr, photo;
float bit(float f, float b) { return mod(floor(f / b), 2.); }
// x: likely, y: possible, z: behind a levee, w: not studied
vec4 cell(vec2 p) { vec4 v = floor(texture2D(t, (clamp(p, vec2(0.), size - 1.) + .5) / size) * 255. + .5); float lev = bit(v.b, 1.), dom = bit(v.b, 2.) * (1. - lev), likely = dom * step(v.r, min(level, 254.));
  return vec4(likely, max(likely, dom * step(v.g, min(level, 254.))), lev, (1. - lev) * (1. - bit(v.b, 2.)) * (1. - bit(v.b, 8.)) * (1. - bit(v.b, 16.))); }
float pool(vec2 p) { return rain > 0. ? step(texture2D(t, (clamp(p, vec2(0.), size - 1.) + .5) / size).a * 255., rain + .5) : 0.; }
void main() {
  vec2 p = uv * size - .5, i = floor(p), f = p - i; // blend the four nearest squares, then sharpen: smooth shorelines instead of stairs
  vec4 c = mix(mix(cell(i), cell(i + vec2(1., 0.)), f.x), mix(cell(i + vec2(0., 1.)), cell(i + 1.), f.x), f.y);
  float s = mix(mix(pool(i), pool(i + vec2(1., 0.)), f.x), mix(pool(i + vec2(0., 1.)), pool(i + 1.), f.x), f.y);
  c = smoothstep(.38, .62, c); s = smoothstep(.38, .62, s) * (1. - c.y);
  float h = step(mod((gl_FragCoord.x + gl_FragCoord.y) / dpr, 9.), 2.2) * c.z;
  vec4 o = vec4(LOUT, 1.) * AOUT * c.w * (1. - photo);
  o = mix(o, vec4(LLEV, 1.) * ALEV, h);
  o = mix(o, vec4(LPOS, 1.) * APOS, c.y); o = mix(o, vec4(LLIK, 1.) * ALIK, c.x); o = mix(o, vec4(LSTR, 1.) * ASTR, s);
  gl_FragColor = o;
}`;
export function floodLayer({ data, W, H, bounds: [w, s, e, n], rgb, hidden }) {
  const merc = (lon, lat) => { const c = maplibregl.MercatorCoordinate.fromLngLat([lon, lat]); return [c.x, c.y]; };
  const box = [...merc(w, n), ...merc(e, s)], still = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const S = { level: 0, rain: 0, photo: 0 }; let goal = null, map, prog, tex, buf, U, last = 0;
  const v3 = a => `vec3(${a.slice(0, 3).map(v => (v / 255).toFixed(4)).join(",")})`, al = a => (a[3] / 255).toFixed(4);
  const src = FS.replace("LOUT", v3(rgb.out)).replace("AOUT", al(rgb.out)).replace("LLEV", v3(rgb.levee)).replace("ALEV", al(rgb.levee)).replace("LPOS", v3(rgb.possible)).replace("APOS", al(rgb.possible)).replace("LLIK", v3(rgb.likely)).replace("ALIK", al(rgb.likely)).replace("LSTR", v3(rgb.street)).replace("ASTR", al(rgb.street));
  return {
    id: "flood", type: "custom", renderingMode: "2d",
    set(level, rain, photo, now) { if (goal == null || still || now) S.level = level; // now: the hand is on the slider, so follow it exactly
      goal = level; S.rain = rain; S.photo = photo ? 1 : 0; map?.triggerRepaint(); },
    onAdd(m, gl) {
      map = m; const sh = (t, c) => { const o = gl.createShader(t); gl.shaderSource(o, c); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(o)); return o; };
      prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, src)); gl.linkProgram(prog);
      U = Object.fromEntries(["m", "box", "t", "size", "level", "rain", "dpr", "photo"].map(k => [k, gl.getUniformLocation(prog, k)]));
      buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      const keep = [gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, gl.UNPACK_ALIGNMENT].map(k => [k, gl.getParameter(k)]); keep.forEach(([k], i) => gl.pixelStorei(k, i === 2 ? 4 : false));
      tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      keep.forEach(([k, v]) => gl.pixelStorei(k, v)); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    },
    render(gl, args) {
      if (hidden()) return; const now = performance.now(), dt = Math.min(50, now - last); last = now; // the water slides to a new level
      if (Math.abs(goal - S.level) > .02) { S.level += (goal - S.level) * (1 - Math.exp(-dt / 70)); map.triggerRepaint(); } else S.level = goal;
      gl.useProgram(prog); gl.uniformMatrix4fv(U.m, false, args.defaultProjectionData?.mainMatrix ?? args); gl.uniform4fv(U.box, box); gl.uniform2f(U.size, W, H); gl.uniform1f(U.level, S.level + .01); gl.uniform1f(U.rain, S.rain); gl.uniform1f(U.dpr, devicePixelRatio); gl.uniform1f(U.photo, S.photo);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(U.t, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); const a = gl.getAttribLocation(prog, "a"); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  };
}
