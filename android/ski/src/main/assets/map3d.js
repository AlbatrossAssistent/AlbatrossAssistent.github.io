"use strict";
// The 3D map (three.js): the mountain as a plain sculpted block, pistes as thin lines, and every lift built by itself from its
// type, seats, length and the ground below: stations, pylons where the cable needs them, sagging cables and moving cabins.
// new Map3D(canvas, labelsBox, {light}) · setArea(meta, grid) · setTrack(day, i) · setMe(x, y) · fly({...}) · run(true|false)
// World: x = east, y = up, z = south (three.js is y-up); Area's x/y metres go in as (x, height, -y).
(() => {
const T = THREE, RAD = Math.PI / 180;
const THEME = {
  light: { sky: 0xe4eefa, lit: [0.985, 0.99, 1.0], dark: [0.42, 0.57, 0.80], line: [0.30, 0.40, 0.56], wood: [[0.10, 0.25, 0.19], [0.50, 0.70, 0.47]], rock: [[0.28, 0.24, 0.25], [0.74, 0.66, 0.58]], side: 0xb9a48f, lift: 0x2b313b, glass: 0x2f3d4d, types: { air: 0x7048e8, cabin: 0xd6246e, chair: 0x0a8f9e, drag: 0x8a5230, belt: 0x6b7280 }, runs: { novice: 0x2f9e5f, easy: 0x1c7ed6, intermediate: 0xe03131, advanced: 0x15181d, expert: 0x15181d, freeride: 0xe8890c, "": 0x7d8896 }, track: [0xffc078, 0x9c2a00], ride: 0x6b7280 },
  dark: { sky: 0x060a12, lit: [0.50, 0.57, 0.70], dark: [0.04, 0.07, 0.14], line: [0.60, 0.67, 0.78], wood: [[0.02, 0.07, 0.05], [0.17, 0.33, 0.21]], rock: [[0.07, 0.055, 0.05], [0.38, 0.31, 0.27]], side: 0x1d1713, lift: 0xe9edf3, glass: 0x1c232d, types: { air: 0xa58bff, cabin: 0xff5c9c, chair: 0x35d0df, drag: 0xd49a6a, belt: 0xa3adba }, runs: { novice: 0x40c07a, easy: 0x4a9bf5, intermediate: 0xff5d5d, advanced: 0xf1f3f5, expert: 0xf1f3f5, freeride: 0xe39a3b, "": 0x8e98a6 }, track: [0x9a4a12, 0xffd8a8], ride: 0x9aa3af },
};
// how a lift of each kind looks: pylon height, distance between pylons, sag of the cable (share of the span), half the track
// width, metres between carriers, speed for the animation, carrier (shape), its size
const LOOK = {
  gondola: { up: 14, span: 190, sag: .022, half: 3, gap: 95, v: 6, car: "cabin", size: 1 }, mixed_lift: { up: 12, span: 160, sag: .02, half: 3, gap: 70, v: 5, car: "chair", size: 1 },
  cable_car: { up: 34, span: 900, sag: .04, half: 5, gap: 0, v: 10, car: "cabin", size: 2.1 }, chair_lift: { up: 10, span: 125, sag: .02, half: 2.7, gap: 42, v: 4.5, car: "chair", size: 1 },
  drag_lift: { up: 7, span: 95, sag: .01, half: 1.3, gap: 26, v: 3, car: "bar", size: 1 }, magic_carpet: { up: 0, v: 1 }, funicular: { up: 0, v: 9, car: "cabin", size: 2.1 },
};
/** the colour group of a lift: away from the colours of the pistes (green, blue, red, black, orange) */
const GROUP = { cable_car: "air", funicular: "air", gondola: "cabin", mixed_lift: "cabin", chair_lift: "chair", magic_carpet: "belt" }, group = (t) => GROUP[t] || "drag";
for (const k of ["t-bar", "j-bar", "platter", "rope_tow"]) LOOK[k] = LOOK.drag_lift;

// ---------- shapes ----------
function merge(list) {
  const pos = [], nor = [], col = [], c = new T.Color();
  for (const [g0, hex] of list) { const g = g0.index ? g0.toNonIndexed() : g0; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); const cs = g.userData.col; c.set(hex); for (let i = 0; i < g.attributes.position.count; i++) if (cs) col.push(...cs(g.attributes.position, i)); else col.push(c.r, c.g, c.b); }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); g.setAttribute("color", new T.Float32BufferAttribute(col, 3)); return g;
}
const box = (w, h, d, x = 0, y = 0, z = 0) => new T.BoxGeometry(w, h, d).translate(x, y, z);
/** a rounded box (a superellipsoid) */
function pebble(w, h, d, e = .38) {
  const g = new T.SphereGeometry(1, 20, 14), p = g.attributes.position, f = (v) => Math.sign(v) * Math.abs(v) ** e;
  for (let i = 0; i < p.count; i++) { const l = Math.max(Math.abs(p.getX(i)), Math.abs(p.getY(i)), Math.abs(p.getZ(i))) || 1; p.setXYZ(i, f(p.getX(i) / l) * Math.hypot(p.getX(i), p.getY(i), p.getZ(i)) * w / 2, f(p.getY(i)) * h / 2, f(p.getZ(i) / l) * d / 2); }
  g.computeVertexNormals(); return g;
}
function carriers(C) {                                                          // along x, hanging from y = 0
  C = { cabin: 0xffffff, glass: C.glass };                                      // white: every carrier gets its lift's colour
  const cab = pebble(2.5, 2.4, 2.2).translate(0, -3.5, 0), body = new T.Color(C.cabin), win = new T.Color(C.glass);
  cab.userData = { col: (p, i) => { const k = p.getY(i) > -3.75 && p.getY(i) < -2.65 ? win : body; return [k.r, k.g, k.b]; } };
  return {
    cabin: merge([[cab, C.cabin], [box(.16, 2.3, .16, 0, -1.2, 0), C.cabin]]),
    chair: merge([[box(.12, 2.5, .12, 0, -1.25, 0), C.cabin], [box(.5, .14, 2.6, .12, -2.95, 0), C.cabin], [box(.12, .85, 2.6, -.16, -2.5, 0), C.cabin]]),
    bar: merge([[box(.07, 4.4, .07, 0, -2.2, 0), C.cabin], [box(.1, .1, 1.1, 0, -4.4, 0), C.cabin]]),
  };
}
function stationShape(C) {                                                      // a barrel roof on a low hall, 1 unit = 1 m
  const roof = new T.CylinderGeometry(3.6, 3.6, 13, 20, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
  roof.computeBoundingBox(); roof.translate(0, 3.2 - roof.boundingBox.min.y, 0);
  return merge([[roof, 0xffffff], [box(11, 3.2, 6, 0, 1.6, 0), C.glass]]);
}

// ---------- lines with a width in pixels that also grow when near ----------
const LINE_V = `
attribute vec3 other, off, offo, color; attribute vec2 side; attribute float at;
uniform vec2 res; uniform float px, world, scale, bias, most; varying vec3 vC; varying float vAt, vS;
void main() {
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position + off * scale, 1.), b = projectionMatrix * modelViewMatrix * vec4(other + offo * scale, 1.);
  float n = .5; if (b.w < n) b = mix(a, b, (a.w - n) / max(a.w - b.w, 1e-5));
  vec2 d = (b.xy / b.w - a.xy / max(a.w, n)) * res * side.y; float l = length(d); d = l > 1e-4 ? d / l : vec2(1., 0.);
  float w = min(most, max(px, world * projectionMatrix[1][1] * res.y * .5 / max(a.w, n)));
  a.xy += (vec2(-d.y, d.x) * side.x - d * side.y * .35) * w / res * a.w;
  a.z -= bias * a.w; gl_Position = a; vC = color; vAt = at; vS = side.x;
}`;
const LINE_F = `
uniform float alpha, dash, until, fade; uniform vec3 paper; varying vec3 vC; varying float vAt, vS;
void main() { if (vAt > until) discard; if (dash > 0. && fract(vAt / dash) > .55) discard; float e = abs(vS), w = fwidth(vS) * 1.4; gl_FragColor = vec4(mix(vC, paper, fade), alpha * (1. - smoothstep(1. - w, 1., e))); }`;
/** strips: [{p: [[x,y,z]…], off?: [[x,y,z]…], at?: […], col: (i) => [r,g,b]}] */
function lineMesh(strips, o) {
  const pos = [], oth = [], off = [], offo = [], side = [], col = [], at = [], idx = []; let n = 0; const O = [0, 0, 0];
  for (const s of strips) for (let i = 1; i < s.p.length; i++) {
    const a = s.p[i - 1], b = s.p[i], oa = s.off ? s.off[i - 1] : O, ob = s.off ? s.off[i] : O, ca = s.col(i - 1), cb = s.col(i), ta = s.at ? s.at[i - 1] : 0, tb = s.at ? s.at[i] : 0;
    for (const [p, q, u, v, c, e, w] of [[a, b, oa, ob, ca, ta, 1], [b, a, ob, oa, cb, tb, -1]]) for (const k of [1, -1]) { pos.push(...p); oth.push(...q); off.push(...u); offo.push(...v); side.push(k, w); col.push(...c); at.push(e); }
    idx.push(n, n + 1, n + 2, n + 2, n + 1, n + 3); n += 4;
  }
  const g = new T.BufferGeometry(), f = (a, k) => new T.Float32BufferAttribute(a, k);
  g.setAttribute("position", f(pos, 3)); g.setAttribute("other", f(oth, 3)); g.setAttribute("off", f(off, 3)); g.setAttribute("offo", f(offo, 3)); g.setAttribute("side", f(side, 2)); g.setAttribute("color", f(col, 3)); g.setAttribute("at", f(at, 1)); g.setIndex(idx);
  const u = { res: { value: new T.Vector2(1, 1) }, px: { value: o.px }, world: { value: o.world || 0 }, scale: { value: 1 }, bias: { value: o.bias || 0 }, alpha: { value: o.alpha == null ? 1 : o.alpha }, dash: { value: o.dash || 0 }, until: { value: 1e12 }, most: { value: 9 }, fade: { value: 0 }, paper: { value: new T.Color(.5, .5, .5) } };
  const m = new T.Mesh(g, new T.ShaderMaterial({ uniforms: u, vertexShader: LINE_V, fragmentShader: LINE_F, transparent: true, depthWrite: false, side: T.DoubleSide, depthTest: o.depth !== false }));
  m.frustumCulled = false; m.renderOrder = o.order || 1; m.userData.line = o; return m;
}
const rgb = (hex) => { const c = new T.Color(); c.setHex(hex, T.LinearSRGBColorSpace); return [c.r, c.g, c.b]; };   // the line shader writes screen colours

const css = (hex) => "#" + hex.toString(16).padStart(6, "0");
class Map3D {
  constructor(canvas, labels, o = {}) {
    T.ColorManagement.enabled = false;
    this.cv = canvas; this.lb = labels; this.light = !!o.light; this.C = this.light ? THEME.light : THEME.dark; this.onTap = o.onTap;
    const r = this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    r.outputColorSpace = T.LinearSRGBColorSpace; r.setClearColor(this.C.sky); r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.cam = new T.PerspectiveCamera(38, 1, 10, 60000); this.scene = new T.Scene(); this.lines = []; this.track = null;
    this.scene.add(new T.HemisphereLight(0xffffff, this.light ? 0xb9c2cf : 0x555c66, 2.1)); const sun = new T.DirectionalLight(0xffffff, 1.6); sun.position.set(-.6, .8, -.3); this.scene.add(sun);
    this.at = { x: 0, y: 0, dist: 9000, az: 20, tilt: 42 }; this.to = Object.assign({}, this.at); this.s = 1; this.dirty = 2; this.clock = 0; this.hot = 0;
    this.puck = this.makePuck(); this.scene.add(this.puck); this.gestures();
    new ResizeObserver(() => this.size()).observe(canvas.parentElement); this.size();
  }
  size() { const b = this.cv.parentElement.getBoundingClientRect(); if (!b.width || !b.height) return; this.W = b.width; this.H = b.height; this.r.setSize(b.width, b.height, false); this.cam.aspect = b.width / b.height; this.cam.updateProjectionMatrix(); this.dirty = 2; }
  run(on) { if (on === !!this.raf) return; if (!on) { cancelAnimationFrame(this.raf); this.raf = 0; return; } this.last = 0; const f = (t) => { this.raf = requestAnimationFrame(f); this.frame(t); }; this.raf = requestAnimationFrame(f); }

  // ---------- the mountain ----------
  setArea(meta, grid) {
    if (this.world) { this.scene.remove(this.world); this.world.traverse((m) => { if (m.geometry) m.geometry.dispose(); if (m.material) m.material.dispose(); }); this.nmap && this.nmap.dispose(); }
    this.lines = []; this.area = meta; this.grid = grid; this.world = new T.Group(); this.scene.add(this.world); this.setTrack(null);
    const b = meta.box, span = Math.max(b[2] - b[0], b[3] - b[1]), cell = Math.max(grid.step, span / 360), nx = Math.round((b[2] - b[0]) / cell) + 1, ny = Math.round((b[3] - b[1]) / cell) + 1;
    const H = Area.sampler(grid), hh = new Float32Array(nx * ny), cx = (b[2] - b[0]) / (nx - 1), cy = (b[3] - b[1]) / (ny - 1);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) hh[j * nx + i] = H(b[0] + i * cx, b[3] - j * cy);
    // the height of the drawn surface itself, so that lines lie on it
    this.h = (x, y) => {
      const u = Math.max(0, Math.min(nx - 1.001, (x - b[0]) / cx)), v = Math.max(0, Math.min(ny - 1.001, (b[3] - y) / cy)), i = u | 0, j = v | 0, p = u - i, q = v - j, k = j * nx + i;
      return p + q < 1 ? hh[k] + (hh[k + 1] - hh[k]) * p + (hh[k + nx] - hh[k]) * q : hh[k + nx + 1] + (hh[k + nx] - hh[k + nx + 1]) * (1 - p) + (hh[k + 1] - hh[k + nx + 1]) * (1 - q);
    };
    const pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2), idx = new Uint32Array((nx - 1) * (ny - 1) * 6); let n = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; pos.set([b[0] + i * cx, hh[k], -(b[3] - j * cy)], k * 3); uv.set([i / (nx - 1), j / (ny - 1)], k * 2); }
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const k = j * nx + i; idx.set([k, k + nx, k + 1, k + 1, k + nx, k + nx + 1], n); n += 6; }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setAttribute("uv", new T.BufferAttribute(uv, 2)); g.setIndex(new T.BufferAttribute(idx, 1));
    this.world.add(new T.Mesh(g, this.snow(grid, meta)));
    // the cut sides of the block
    const floor = this.floor = grid.lo - Math.max(160, span * .025), sp = [], si = []; let m = 0;
    const edge = (list) => { for (const k of list) { sp.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2], pos[k * 3], floor, pos[k * 3 + 2]); } for (let i = 0; i < list.length - 1; i++) { const a = m + i * 2; si.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } m += list.length * 2; };
    const row = (j) => Array.from({ length: nx }, (_, i) => j * nx + i), colm = (i) => Array.from({ length: ny }, (_, j) => j * nx + i);
    edge(row(0)); edge(row(ny - 1)); edge(colm(0)); edge(colm(nx - 1));
    const sg = new T.BufferGeometry(); sg.setAttribute("position", new T.Float32BufferAttribute(sp, 3)); sg.setIndex(si);
    this.world.add(new T.Mesh(sg, new T.MeshBasicMaterial({ color: this.C.side, side: T.DoubleSide })));
    this.buildRuns(meta); this.buildLifts(meta); this.buildLabels(meta);
    this.home = { x: 0, y: 0, dist: span * .6 / Math.tan(this.cam.fov / 2 * RAD) / Math.min(1, this.cam.aspect), az: 18, tilt: 56 }; this.at = Object.assign({}, this.home, { dist: this.home.dist * 1.25, az: -8 }); this.to = Object.assign({}, this.home); this.dirty = 2;
  }
  /** where the forest ends, in metres: by the latitude, kept between this area's valley and its tops */
  treeLine(lo, hi) { return Math.max(lo + (hi - lo) * .22, Math.min(lo + (hi - lo) * .6, 4700 - 60 * Math.abs(this.area.lat0))); }
  /** the ground: forest in the valley, rock where it is steep, snow above, in soft light from the north-west, out of the full survey grid (finer than the mesh), with faint height lines */
  snow(g, meta) {
    const { w, h, q, step } = g, d = new Uint8Array(w * h * 4), R = Math.max(3, Math.round(260 / step)), blur = new Float32Array(w * h), tmp = new Float32Array(w * h);
    for (let j = 0; j < h; j++) { let s = 0; for (let i = -R; i < w; i++) { s += q[j * w + Math.min(w - 1, i + R)]; if (i - R - 1 >= -R) s -= q[j * w + Math.max(0, i - R - 1)]; if (i >= 0) tmp[j * w + i] = s / Math.min(2 * R + 1, i + R + 1 + 0); } }
    for (let i = 0; i < w; i++) { let s = 0, c = 0; for (let j = 0; j < h + R; j++) { if (j < h) { s += tmp[j * w + i]; c++; } if (j - 2 * R - 1 >= 0) { s -= tmp[(j - 2 * R - 1) * w + i]; c--; } if (j - R >= 0) blur[(j - R) * w + i] = s / c; } }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i, a = (q[j * w + Math.min(w - 1, i + 1)] - q[j * w + Math.max(0, i - 1)]) / 8 / step, b = (q[Math.min(h - 1, j + 1) * w + i] - q[Math.max(0, j - 1) * w + i]) / 8 / step, l = Math.hypot(a, b, 1);
      d[k * 4] = (-a / l * .5 + .5) * 255; d[k * 4 + 1] = (-b / l * .5 + .5) * 255; d[k * 4 + 2] = Math.max(0, Math.min(255, 128 + (q[k] - blur[k]) / 4 * 1.1)); d[k * 4 + 3] = 255;
    }
    const tex = this.nmap = new T.DataTexture(d, w, h, T.RGBAFormat); tex.magFilter = T.LinearFilter; tex.minFilter = T.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true;
    const C = this.C, v = (a) => new T.Vector3(...a);
    return new T.ShaderMaterial({
      uniforms: { n: { value: tex }, lit: { value: v(C.lit) }, dark: { value: v(C.dark) }, ink: { value: v(C.line) }, lo: { value: meta.grid.lo }, hi: { value: meta.grid.hi }, tree: { value: this.treeLine(meta.grid.lo, meta.grid.hi) }, w0: { value: v(C.wood[0]) }, w1: { value: v(C.wood[1]) }, r0: { value: v(C.rock[0]) }, r1: { value: v(C.rock[1]) } },
      vertexShader: "varying vec2 u; varying float h; void main() { u = uv; h = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: `uniform sampler2D n; uniform vec3 lit, dark, ink, w0, w1, r0, r1; uniform float lo, hi, tree; varying vec2 u; varying float h;
        float ring(float e) { float f = h / e, w = fwidth(f); return (1. - smoothstep(0., 1.3, abs(fract(f - .5) - .5) / max(w, 1e-6))) * (1. - smoothstep(.12, .45, w)); }
        void main() {
          vec4 t = texture2D(n, u); vec3 m = vec3(t.r * 2. - 1., t.g * 2. - 1., 0.); m.z = sqrt(max(0., 1. - dot(m.xy, m.xy)));
          float a = dot(m, normalize(vec3(-.62, -.55, .72))), b = dot(m, normalize(vec3(.7, -.1, .75)));
          float s = .96 * clamp(.02 + .74 * smoothstep(-.15, 1.1, a) + .16 * b + (t.b - .5) * .45 + (h - lo) / (hi - lo) * .1, 0., 1.);
          vec3 c = mix(dark, lit, s); float steep = 1. - m.z, e = h + (t.b - .5) * 520.;
          c = mix(c, mix(w0, w1, s), .86 * (1. - smoothstep(tree - 260., tree + 110., e)) * (1. - smoothstep(.22, .42, steep)));
          c = mix(c, mix(r0, r1, s), .85 * smoothstep(.17, .36, steep)); c = mix(c, ink, ring(100.) * .13 + ring(500.) * .14); gl_FragColor = vec4(c, 1.);
        }`,
    });
  }
  on(x, y, up = 0) { return [x, this.h(x, y) + up, -y]; }
  /** a line laid on the ground with a point at least every `every` metres */
  drape(line, every = 18, up = 2) {
    const s = Area.cum(line), L = s[s.length - 1], n = Math.max(1, Math.ceil(L / every)), out = [], b = this.area.box;
    for (let i = 0; i <= n; i++) { const p = Area.along(line, s, L * i / n); if (p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]) out.push(this.on(p[0], p[1], up)); }
    return out;
  }
  addLine(strips, o) { const m = lineMesh(strips.filter((s) => s.p.length > 1), o); this.world.add(m); this.lines.push(m); return m; }
  buildRuns(meta) {
    const hex = (d) => rgb(this.C.runs[d] != null ? this.C.runs[d] : this.C.runs[""]);
    const make = (r) => { const c = hex(r.diff); return { p: this.drape(r.line), col: () => c }; };
    const areas = meta.runs.filter((r) => r.area), rows = meta.runs.filter((r) => !r.area);
    if (areas.length) this.addLine(areas.map(make), { px: 1, world: 1.5, alpha: .22, bias: .00025, order: 1 });
    if (rows.length) this.runLines = this.addLine(rows.map(make), { px: 1.7, world: 6, bias: .0003, order: 2 });
    if (this.runLines) this.runLines.material.uniforms.paper.value.setRGB(...this.C.lit.map((v, i) => v * .7 + this.C.dark[i] * .3));
  }

  // ---------- lifts, built by themselves ----------
  buildLifts(meta) {
    const C = this.C, strips = [], rails = [], towers = [], halls = []; this.lifts = []; this.cars = [];
    const shapes = carriers(C), mat = new T.MeshLambertMaterial({ vertexColors: true });
    for (const L of meta.lifts) {
      const k = LOOK[L.type] || LOOK.chair_lift, s = Area.cum(L.line), len = s[s.length - 1], pt = (d) => Area.along(L.line, s, d);
      const dir = (d) => { const a = pt(Math.max(0, d - 6)), b = pt(Math.min(len, d + 6)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
      const o = { id: L.id, L, k, s, len, path: null, hex: C.types[group(L.type)] }, cable = rgb(o.hex);
      if (!k.up) {                                                              // on the ground: carpets and funiculars
        const p = this.drape(L.line, 15, 3); rails.push({ p, col: () => cable });
        if (L.type === "funicular") { o.path = { d: p.map((_, i) => len * i / (p.length - 1)), g: p, up: p.map(() => 4) }; o.cars = 2; }
      } else {
        // pylons: the surveyed ones where the map knows them, else spread evenly; more wherever the cable would touch the ground
        const top = k.up, sagOf = (l) => k.sag * l * (l / 1000 + .6);
        let m = [0].concat(L.pylons.length >= 2 || (L.pylons.length && L.type === "cable_car") ? L.pylons : Array.from({ length: Math.max(0, Math.round(len / k.span) - 1) }, (_, i, n = Math.round(len / k.span)) => len * (i + 1) / n)).concat(len);
        m = m.filter((d, i) => !i || d - m[i - 1] > 12 || i === m.length - 1);
        const g = new Map(), high = (d) => { if (!g.has(d)) g.set(d, this.h(...pt(d))); return g.get(d) + (d === 0 || d === len ? Math.min(top, 5) : top); };
        for (let round = 0; round < 7; round++) {
          const more = [];
          for (let i = 1; i < m.length; i++) {
            const a = m[i - 1], b = m[i], l = b - a, sag = sagOf(l); let worst = 0, wd = 0;
            for (let e = 1; e < 12; e++) { const f = e / 12, d = a + l * f, c = this.h(...pt(d)) + Math.min(4.5, top * .5) - (high(a) + (high(b) - high(a)) * f - 4 * sag * f * (1 - f)); if (c > worst) { worst = c; wd = d; } }
            if (worst > 0 && l > 50) more.push(Math.max(a + 25, Math.min(b - 25, wd)));
          }
          if (!more.length) break; m = m.concat(more).sort((a, b) => a - b);
        }
        const d = [], gr = [], up = [];
        for (let i = 1; i < m.length; i++) {
          const a = m[i - 1], b = m[i], l = b - a, sag = sagOf(l), n = Math.max(4, Math.min(16, Math.round(l / 22)));
          for (let e = i === 1 ? 0 : 1; e <= n; e++) { const f = e / n, at = a + l * f, p = pt(at), y0 = g.get(a) + (g.get(b) - g.get(a)) * f; d.push(at); gr.push([p[0], y0 - 4 * sag * f * (1 - f), -p[1]]); up.push((a ? top : Math.min(top, 5)) * (1 - f) + (b < len ? top : Math.min(top, 5)) * f); }
        }
        o.path = { d, g: gr, up };
        for (const w of [1, -1]) strips.push({ p: gr, off: gr.map((_, i) => { const r = dir(d[i]); return [r[1] * k.half * w, up[i], r[0] * k.half * w]; }), col: () => cable });
        m.slice(1, -1).forEach((at, i) => { const p = pt(at), r = dir(at); towers.push({ i, x: p[0], y: g.get(at), z: -p[1], rot: Math.atan2(r[1], r[0]), up: top, half: k.half, span: len / m.length }); });
        o.cars = k.gap ? 0 : 2;
      }
      if (L.type !== "magic_carpet" && L.type !== "rope_tow") for (const e of [0, len]) { const p = pt(e), r = dir(e), z = k === LOOK.drag_lift ? .45 : L.type === "chair_lift" ? .8 : 1.1; halls.push({ x: p[0], y: this.h(...p), z: -p[1], rot: Math.atan2(r[1], r[0]), z0: z, hex: o.hex }); }
      o.mid = pt(len * .5); o.phase = (L.id % 997) / 997 * 300; this.lifts.push(o);
    }
    if (rails.length) this.addLine(rails, { px: 1.6, world: 3, alpha: .9, bias: .0004, order: 3 });
    if (strips.length) this.cables = this.addLine(strips, { px: 1.7, world: .16, alpha: .95, bias: .0002, order: 3 });
    const inst = (g, n) => { const m = new T.InstancedMesh(g, mat, Math.max(1, n)); m.frustumCulled = false; m.count = 0; this.world.add(m); return m; };
    this.towers = towers; this.halls = halls;
    this.mTower = inst(merge([[new T.CylinderGeometry(.42, .7, 1, 8).translate(0, .5, 0), C.lift]]), towers.length);
    this.mArm = inst(merge([[box(.5, .5, 1), C.lift]]), towers.length); this.mHall = inst(stationShape(C), halls.length);
    this.mCars = {}; for (const c of ["cabin", "chair", "bar"]) this.mCars[c] = inst(shapes[c], 2600);
    this.built = 0;
  }
  /** lifts keep a readable size from far away: everything on the cable grows with the distance */
  placeLifts(s) {
    const m = new T.Matrix4(), e = new T.Euler(), q = new T.Quaternion(), p = new T.Vector3(), z = new T.Vector3(), tint = new T.Color(); let n = 0;
    const put = (mesh, i, x, y, zz, rot, sx, sy, sz) => { mesh.setMatrixAt(i, m.compose(p.set(x, y, zz), q.setFromEuler(e.set(0, rot, 0)), z.set(sx, sy, sz))); };
    for (const t of this.towers) { if (t.i % Math.ceil(30 * s / t.span)) continue; put(this.mTower, n, t.x, t.y - 2, t.z, t.rot, s * .8, t.up * s + 2, s * .8); put(this.mArm, n, t.x, t.y + t.up * s, t.z, t.rot, s * .8, s * .8, t.half * 2.3 * s); n++; }
    this.mTower.count = this.mArm.count = n; n = 0;
    for (const t of this.halls) { const k = t.z0 * Math.min(s, 6); this.mHall.setColorAt(n, tint.setHex(t.hex)); put(this.mHall, n++, t.x, t.y - .6 * k, t.z, t.rot, k, k, k); } this.mHall.count = n; if (this.mHall.instanceColor) this.mHall.instanceColor.needsUpdate = true;
    for (const a of [this.mTower, this.mArm, this.mHall]) a.instanceMatrix.needsUpdate = true;
  }
  placeCars(s) {
    const m = new T.Matrix4(), e = new T.Euler(), q = new T.Quaternion(), p = new T.Vector3(), z = new T.Vector3(), tint = new T.Color(), n = { cabin: 0, chair: 0, bar: 0 };
    for (const o of this.lifts) {
      if (!o.path || !o.k.car) continue;
      const { d, g, up } = o.path, kind = o.k.car, mesh = this.mCars[kind], size = o.k.size * (kind === "cabin" && o.L.seats >= 16 ? 1.3 : 1), c0 = tint.setHex(o.hex), wide = kind === "chair" ? Math.max(.5, (o.L.seats || 4) / 4) : 1, ground = o.L.type === "funicular";
      const one = (at, w, back) => {
        let i = 1; { let a = 1, b = d.length - 1; while (a < b) { const c = (a + b) >> 1; if (d[c] < at) a = c + 1; else b = c; } i = a; }
        if (n[kind] >= 2600) return; const f = (at - d[i - 1]) / (d[i] - d[i - 1] || 1), a = g[i - 1], b = g[i], dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, h = (up[i - 1] + (up[i] - up[i - 1]) * f) * s, off = o.k.half ? o.k.half * w * s : 0;
        const k = s * size; p.set(a[0] + dx * f - dz / l * off, a[1] + (b[1] - a[1]) * f + h, a[2] + dz * f + dx / l * off);
        mesh.setColorAt(n[kind], c0); mesh.setMatrixAt(n[kind]++, m.compose(p, q.setFromEuler(e.set(0, Math.atan2(-dz, dx) + (back ? Math.PI : 0), 0)), z.set(k, k, k * wide)));
      };
      const go = this.clock * o.k.v;
      if (o.cars) { const c = (go / o.len + o.phase) % 2, u = c < 1 ? c : 2 - c, ease = u * u * (3 - 2 * u); one(ease * o.len, 1, false); one((1 - ease) * o.len, ground ? 1 : -1, true); }
      else { const gap = Math.max(o.k.gap, 24 * s) , c = Math.max(1, Math.floor(o.len / gap)), step = o.len / c; for (let i = 0; i < c; i++) { const at = (i * step + (go + o.phase) % step); one(at, 1, false); one(o.len - at, -1, true); } }
    }
    for (const k in n) { this.mCars[k].count = n[k]; this.mCars[k].instanceMatrix.needsUpdate = true; if (this.mCars[k].instanceColor) this.mCars[k].instanceColor.needsUpdate = true; }
  }

  // ---------- the day's track and the position ----------
  /** day: Analyze.day()'s result (or null); only: show one part of the day [from, to] */
  setTrack(day, only) {
    for (const m of this.track || []) { this.world.remove(m); m.geometry.dispose(); m.material.dispose(); this.lines = this.lines.filter((l) => l !== m); } this.track = null;
    if (this.runLines) this.runLines.material.uniforms.fade.value = day ? .6 : 0;
    if (!day || !day.D.n || !this.world) { this.day = null; this.dirty = 2; return; }
    this.day = day; const D = day.D, [c0, c1] = this.C.track.map(rgb), ride = rgb(this.C.ride), top = Math.max(8, day.stats.max), b = this.area.box, ski = [], up = [];
    const kind = new Uint8Array(D.n); for (const s of day.segs) kind.fill(s.type === "lift" ? 1 : s.type === "run" ? 2 : 3, s.a, s.b + 1);
    let cur = null, was = -1;
    const start = only ? only[0] : 0, end = only ? only[1] : D.n - 1;
    for (let i = start; i <= end; i++) {
      const k = kind[i]; if (k === 3) { cur = null; was = -1; continue; }
      if (D.x[i] < b[0] || D.x[i] > b[2] || D.y[i] < b[1] || D.y[i] > b[3]) { cur = null; was = -1; continue; }
      if (k !== was || (i && D.t[i] - D.t[i - 1] > 60 && k !== 1)) { const prev = cur && cur.p[cur.p.length - 1], pv = cur && cur.at[cur.at.length - 1]; cur = { p: prev && k !== was ? [prev] : [], at: prev && k !== was ? [pv] : [], c: prev && k !== was ? [k === 2 ? c0 : ride] : [] }; const q = cur; cur.col = (j) => q.c[j]; (k === 2 ? ski : up).push(cur); was = k; }
      else if (i < end && cur.p.length && Math.hypot(D.x[i] - cur.lx, D.y[i] - cur.ly) < 4) continue;
      const f = Math.min(1, D.v[i] / top); cur.p.push(this.on(D.x[i], D.y[i], 3)); cur.lx = D.x[i]; cur.ly = D.y[i]; cur.at.push(i); cur.c.push(k === 2 ? c0.map((v, j) => v + (c1[j] - v) * f) : ride);
    }
    this.track = [];
    if (up.length) this.track.push(this.addLine(up, { px: 1.6, world: 2, bias: .0006, order: 5 }));
    if (ski.length) this.track.push(this.addLine(ski, { px: 3.2, world: 5, alpha: 1, bias: .0007, order: 6 }));
    this.dirty = 2;
  }
  /** draws the track only up to the i-th position (the replay) */
  until(i) { for (const m of this.track || []) m.material.uniforms.until.value = i == null ? 1e12 : i; this.dirty = 2; }
  frameTrack() {
    const D = this.day && this.day.D; if (!D) return; const b = this.area.box; let a = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < D.n; i++) { const x = D.x[i], y = D.y[i]; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; a = [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)]; }
    if (a[2] >= a[0]) this.fly({ x: (a[0] + a[2]) / 2, y: (a[1] + a[3]) / 2, dist: Math.max(1200, Math.max(a[2] - a[0], a[3] - a[1]) * .62 / Math.tan(this.cam.fov / 2 * RAD) / Math.min(1, this.cam.aspect)), tilt: 50 });
  }
  makePuck() {
    const g = new T.Group(), c = this.light ? 0xffffff : 0x000000;
    const disc = (r, hex, o, n) => { const m = new T.Mesh(new T.CircleGeometry(r, 40), new T.MeshBasicMaterial({ color: hex, transparent: true, opacity: o, depthTest: false, depthWrite: false })); m.renderOrder = n; g.add(m); return m; };
    g.halo = disc(22, 0x0a84ff, .18, 20); disc(10.5, c, 1, 21); disc(7.5, 0x0a84ff, 1, 22); g.visible = false; return g;
  }
  setMe(x, y) { if (x == null || !this.area) { this.puck.visible = false; this.me = null; } else { this.me = [x, y]; this.puck.visible = true; } this.dirty = 2; }

  // ---------- names ----------
  buildLabels(meta) {
    const rows = []; this.lb.textContent = ""; this.laid = 0;
    for (const o of this.lifts) if (o.L.name) rows.push({ t: o.L.name, c: "lf", hex: o.hex, p: o.mid, up: 12, w: 60 + Math.min(60, o.len / 40) });
    for (const p of meta.places) rows.push({ t: p.name, c: "fd", p: [p.x, p.y], up: 5, w: p.slope ? 50 : 8, near: p.slope ? 5200 : 2200 });
    rows.sort((a, b) => b.w - a.w); this.labels = rows;
  }
  layLabels() {
    const max = this.at.dist > 14000 ? 9 : this.at.dist > 7000 ? 14 : 22, done = [], v = new T.Vector3(), eye = this.cam.position; let n = 0;
    for (const l of this.labels || []) {
      let show = n < max && (!l.near || this.at.dist < l.near);
      if (show) {
        const g = this.h(l.p[0], l.p[1]); v.set(l.p[0], g + l.up * this.s, -l.p[1]); const far = v.distanceTo(eye);
        if (this.hides(eye, v)) show = false; else { v.project(this.cam); const x = (v.x + 1) / 2 * this.W, y = (1 - v.y) / 2 * this.H; if (v.z > 1 || far > 45000 || x < 20 || y < 60 || x > this.W - 20 || y > this.H - 30) show = false; else { const w = Math.min(170, l.t.length * 6.4 + 26), r = [x - w / 2 - 4, y - 26, x + w / 2 + 4, y + 2]; if (done.some((d) => r[0] < d[2] && r[2] > d[0] && r[1] < d[3] && r[3] > d[1])) show = false; else { done.push(r); n++; l.x = x; l.y = y; } } }
      }
      if (show && !l.el) { const e = document.createElement("div"); e.className = "lb " + l.c; e.textContent = l.t; if (l.hex != null) e.style.setProperty("--c", css(l.hex)); this.lb.append(e); l.el = e; }
      if (l.el) { l.el.classList.toggle("on", show); l.on = show; }
    }
  }
  moveLabels() { const v = new T.Vector3(); for (const l of this.labels || []) if (l.on && l.el) { v.set(l.p[0], this.h(l.p[0], l.p[1]) + l.up * this.s, -l.p[1]).project(this.cam); l.el.style.transform = `translate(${((v.x + 1) / 2 * this.W).toFixed(1)}px,${((1 - v.y) / 2 * this.H).toFixed(1)}px) translate(-50%,-100%)`; } }
  /** is the mountain in the way between the eye and a point? */
  hides(a, b) { for (let i = 1; i < 26; i++) { const f = i / 26 * .985, x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, y = a.y + (b.y - a.y) * f, B = this.area.box; if (x < B[0] || x > B[2] || -z < B[1] || -z > B[3]) continue; if (this.h(x, -z) > y + 6) return true; } return false; }

  // ---------- the camera ----------
  fly(o) { Object.assign(this.to, o); this.clamp(); this.slow = 1; this.dirty = 2; }
  /** the view as text, to come back to it later */
  view() { const t = this.to; return [t.x, t.y, t.dist, t.az % 360, t.tilt].map((v) => Math.round(v)).join(","); }
  look(v) { const q = String(v).split(",").map(Number); if (q.length !== 5 || !q.every(Number.isFinite)) return; [this.to.x, this.to.y, this.to.dist, this.to.az, this.to.tilt] = q; this.clamp(); this.at = Object.assign({}, this.to); this.gy = null; this.dirty = 2; }
  clamp() {
    const t = this.to, b = this.area && this.area.box; if (!b) return;
    t.x = Math.max(b[0], Math.min(b[2], t.x)); t.y = Math.max(b[1], Math.min(b[3], t.y)); t.dist = Math.max(220, Math.min((this.home ? this.home.dist : 9000) * 1.7, t.dist)); t.tilt = Math.max(12, Math.min(88, t.tilt));
  }
  gestures() {
    const el = this.cv, P = new Map(); let moved = 0, two = null, at0 = 0;
    const pan = (dx, dy) => { const m = 2 * this.to.dist * Math.tan(this.cam.fov / 2 * RAD) / this.H, a = this.to.az * RAD, f = dy / Math.max(.35, Math.sin(this.to.tilt * RAD)), rx = -dx * m, ry = f * m; this.to.x += rx * Math.cos(a) + ry * Math.sin(a); this.to.y += -rx * Math.sin(a) + ry * Math.cos(a); this.clamp(); };
    const touch = () => { this.slow = 0; this.dirty = 2; this.hot = performance.now(); if (this.onMove) this.onMove(); };
    const pair = () => { const [a, b] = [...P.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), r: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
    el.addEventListener("pointerdown", (e) => { try { el.setPointerCapture(e.pointerId); } catch {} if (!P.size) { moved = 0; at0 = e.timeStamp; } P.set(e.pointerId, { x: e.clientX, y: e.clientY }); two = P.size === 2 ? pair() : null; });
    el.addEventListener("pointermove", (e) => {
      const p = P.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; moved += Math.abs(dx) + Math.abs(dy); p.x = e.clientX; p.y = e.clientY;
      if (P.size === 1) { if (e.buttons === 2 || e.shiftKey) { this.to.az += dx * .35; this.to.tilt += dy * .3; this.clamp(); } else if (moved > 5) pan(dx, dy); }
      else if (P.size === 2 && two) {
        const n = pair(); let r = (n.r - two.r) / RAD; if (r > 180) r -= 360; if (r < -180) r += 360;
        this.to.dist *= two.d / Math.max(20, n.d); this.to.az -= r; this.to.tilt += (n.y - two.y) * .28; pan(n.x - two.x, 0); two = n; this.clamp();
      }
      touch();
    });
    const up = (e) => { if (!P.delete(e.pointerId)) return; two = P.size === 2 ? pair() : null; if (!P.size && moved < 8 && e.timeStamp - at0 < 400 && e.type === "pointerup") this.tap(e); };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", (e) => { e.preventDefault(); this.to.dist *= Math.exp(e.deltaY * .0012); this.clamp(); touch(); }, { passive: false });
    el.addEventListener("contextmenu", (e) => e.preventDefault());
  }
  /** a tap: the lift or restaurant nearest to the finger */
  tap(e) {
    if (!this.area || !this.onTap) return; const r = this.cv.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top, v = new T.Vector3(); let best = null, bd = 30;
    const at = (x, y, up) => { v.set(x, this.h(x, y) + up, -y).project(this.cam); return v.z < 1 ? [(v.x + 1) / 2 * this.W, (1 - v.y) / 2 * this.H] : null; };
    for (const p of this.area.places) { if (!p.slope && this.at.dist > 2200) continue; const q = at(p.x, p.y, 5); if (q) { const d = Math.hypot(q[0] - X, q[1] - Y - 10); if (d < bd) { bd = d; best = { place: p }; } } }
    for (const o of this.lifts) { let a = null; for (let i = 0; i <= 12; i++) { const p = Area.along(o.L.line, o.s, o.len * i / 12), q = at(p[0], p[1], (o.k.up || 2) * this.s); if (a && q) { const dx = q[0] - a[0], dy = q[1] - a[1], l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((X - a[0]) * dx + (Y - a[1]) * dy) / l)), d = Math.hypot(X - a[0] - t * dx, Y - a[1] - t * dy) + 4; if (d < bd) { bd = d; best = { lift: o.L }; } } a = q; } }
    this.onTap(best);
  }
  frame(now) {
    if (!this.area || !this.W) return;
    const idle = now - this.hot > 900 && !this.dirty; if (idle && now - this.last < 32) return;       // 30 pictures a second are enough for the cabins
    const dt = Math.min(.1, (now - (this.last || now)) / 1000); this.last = now; this.clock += dt;
    const a = this.at, t = this.to, f = 1 - Math.exp(-dt * (this.slow ? 3.2 : 16)); let move = 0;
    for (const k of ["x", "y", "az", "tilt"]) { const d = t[k] - a[k]; a[k] += d * f; move += Math.abs(d) / (k === "x" || k === "y" ? a.dist / 1000 : 1); }
    a.dist *= Math.exp(Math.log(t.dist / a.dist) * f); move += Math.abs(Math.log(t.dist / a.dist)) * 100; this.dirty = move > .04 ? 2 : Math.max(0, this.dirty - 1);
    const y0 = this.gy == null ? this.h(a.x, a.y) : this.gy + (this.h(a.x, a.y) - this.gy) * Math.min(1, dt * 6); this.gy = y0;
    const c = this.cam, ti = a.tilt * RAD, az = a.az * RAD, r = a.dist * Math.cos(ti), ex = a.x - Math.sin(az) * r, ey = a.y - Math.cos(az) * r;
    c.position.set(ex, Math.max(y0 + a.dist * Math.sin(ti), this.h(ex, ey) + 40), -ey); c.lookAt(a.x, y0, -a.y); c.near = Math.max(4, a.dist / 60); c.far = a.dist * 4 + 45000; c.updateProjectionMatrix(); c.updateMatrixWorld();
    const s = Math.max(1, Math.min(6, a.dist / 600)); if (Math.abs(s / this.built - 1) > .015 || !this.built) { this.built = s; this.s = s; this.placeLifts(s); if (this.cables) this.cables.material.uniforms.scale.value = s; }
    this.placeCars(this.s);
    const pr = this.r.getPixelRatio(); for (const m of this.lines) { const u = m.material.uniforms; u.res.value.set(this.W * pr, this.H * pr); u.px.value = m.userData.line.px * pr; u.most.value = Math.max(m.userData.line.px, 6) * pr; }
    if (this.puck.visible) { const g = this.h(...this.me); this.puck.position.set(this.me[0], g + 4, -this.me[1]); this.puck.quaternion.copy(c.quaternion); const k = this.puck.position.distanceTo(c.position) * 2 * Math.tan(c.fov / 2 * RAD) / this.H; this.puck.scale.setScalar(k); this.puck.halo.scale.setScalar(1 + .25 * Math.sin(this.clock * 2.5)); }
    this.r.render(this.scene, c);
    if (now - (this.laid || 0) > 220) { this.laid = now; this.layLabels(); } this.moveLabels();
  }
}
Map3D.colour = (type, light) => css((light ? THEME.light : THEME.dark).types[group(type)]);
window.Map3D = Map3D;
})();
