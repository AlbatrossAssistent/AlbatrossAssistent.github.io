"use strict";
// The 3D map (three.js): one joined map of the mountains. The ground comes in tiles of three sizes (ground.js) that load around the camera
// and give way to finer ones nearby; pistes are thin lines, and every lift is built by itself from its type, seats, length and the
// ground below: stations, pylons, sagging cables and moving cabins. From further away lifts are lines, then only the ski areas' names.
// Huts, houses, trees and the lifts' shapes are in scenery.js.
// new Map3D(canvas, labelsBox, {light, onTap, index(), tile(name), land(name), pieces(names), areas()}) · go({lat, lon, dist}) · setTrack(day) · setMe(lat, lon) · run(true|false)
// Between the ski areas, and for all of Europe from far away, the ground comes from europe.png (a picture in the app); from far away the
// map bends down towards the horizon and its mountains stand out more (BEND).
// World: x = east, y = up, z = south (three.js is y-up), in metres from an anchor (this.P) that moves along with the camera. Every tile
// and every group of lifts is built in metres around its own middle and only put in its place by place(), so nothing is built again
// when the anchor moves.
(() => {
const T = THREE, RAD = Math.PI / 180;
const THEME = {
  light: { sky: 0xe6ecf1, park: 0x7a4fc0, lit: [.985, .99, .995], dark: [.66, .725, .80], line: [.40, .47, .55], wood: [[.36, .47, .40], [.66, .77, .67]], rock: [[.53, .54, .56], [.83, .825, .815]], side: 0xb9bcc0, lift: 0x59626d, glass: 0x55616e, sea: [[.77, .84, .90], [.66, .75, .84]], dot: 0x0066d6, edge: [1, 1, 1], route: 0x0066d6, runs: { novice: 0x24904f, easy: 0x1766c4, intermediate: 0xd12f2f, advanced: 0x1c1c1e, expert: 0x1c1c1e, extreme: 0x1c1c1e, freeride: 0xd07a1c, "": 0x868e98 }, track: [0xb48cff, 0x4a148c], ride: 0x6b7280 },
  dark: { sky: 0x0d0f12, park: 0x9a78e0, lit: [.335, .36, .40], dark: [.085, .098, .12], line: [.60, .65, .72], wood: [[.055, .085, .072], [.165, .235, .19]], rock: [[.10, .105, .115], [.30, .305, .315]], side: 0x17191c, lift: 0xa3abb6, glass: 0x1c2228, sea: [[.07, .10, .14], [.045, .065, .095]], dot: 0x409cff, edge: [.80, .82, .85], route: 0x409cff, runs: { novice: 0x3fae6c, easy: 0x3f84d6, intermediate: 0xd24e4a, advanced: 0x0c0d0f, expert: 0x0c0d0f, extreme: 0x0c0d0f, freeride: 0xd9923f, "": 0x8e98a6 }, track: [0x8a5cf0, 0xf0e4ff], ride: 0x9aa3af },
};
// the 2D map: quieter still, so that slopes, numbers and names stand out
const PAPER = {
  light: { sky: 0xf1f4f7, lit: [.97, .98, .99], dark: [.80, .845, .89], line: [.42, .50, .58], wood: [[.62, .735, .645], [.755, .85, .765]], rock: [[.74, .75, .765], [.885, .885, .885]], sea: [[.76, .85, .92], [.68, .79, .88]], lift: 0x4a525c },
  dark: { sky: 0x15171a, lit: [.185, .20, .222], dark: [.105, .115, .132], line: [.56, .62, .70], wood: [[.085, .12, .10], [.13, .18, .15]], rock: [[.14, .145, .155], [.235, .24, .25]], sea: [[.075, .115, .165], [.05, .08, .12]], lift: 0xb4bcc7 },
};
const TOP = 9500, KX = 111195 * .7, WRAP = 7200;      // 2D: the camera's height; metres of a degree of longitude for the trees' pattern (the same everywhere, so tiles fit); it repeats every WRAP metres
// how a lift of each kind looks: pylon height, distance between pylons, sag of the cable (share of the span), half the track
// width, metres between carriers, speed for the animation, carrier (shape), its size and how far it hangs down, the station's size.
// All larger than real ones, or nobody would see them; LARGE says how everything on a lift grows further with the distance, without a jump
const LOOK = {
  gondola: { up: 16, span: 190, sag: .022, half: 4.1, gap: 95, v: 6, car: "cabin", size: 1.55, hang: 4.8, hall: 1.3 }, mixed_lift: { up: 14, span: 160, sag: .02, half: 4.1, gap: 70, v: 5, car: "chair", size: 1.55, hang: 3.6, hall: 1.3 },
  cable_car: { up: 38, span: 900, sag: .04, half: 6.8, gap: 0, v: 10, car: "cabin", size: 2.7, hang: 4.8, hall: 1.7 }, chair_lift: { up: 12, span: 125, sag: .02, half: 3.9, gap: 42, v: 4.5, car: "chair", size: 1.55, hang: 3.6, hall: 1.3 },
  drag_lift: { up: 8.5, span: 95, sag: .01, half: 1.9, gap: 26, v: 3, car: "bar", size: 1.5, hang: 4.5, hall: 1.3 }, magic_carpet: { up: 0, v: 1 }, funicular: { up: 0, v: 9, car: "cabin", size: 2.7, hang: 4.8, hall: 1.7 },
};
const LARGE = (dist) => Math.max(1, Math.min(6.5, (dist / 480) ** .66));
/** farther away only every 2nd, 4th… stays, so they don't crowd: [every how many are drawn, how large those are that are about to go (1 to 0)] */
const THIN = (x) => { const n = 2 ** Math.max(0, Math.ceil(Math.log2(x) - .001)), go = n > 1 ? 1 - (x / (n / 2) - 1) / .3 : 0; return go > .02 ? [n / 2, go] : [n, 1]; };
for (const k of ["t-bar", "j-bar", "platter", "rope_tow"]) LOOK[k] = LOOK.drag_lift;

// ---------- shapes ----------
function merge(list) {
  const pos = [], nor = [], col = [], c = new T.Color();
  for (const [g0, hex] of list) { const g = g0.index ? g0.toNonIndexed() : g0; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); const cs = g.userData.col; c.set(hex); for (let i = 0; i < g.attributes.position.count; i++) if (cs) col.push(...cs(g.attributes.position, i)); else col.push(c.r, c.g, c.b); }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); g.setAttribute("color", new T.Float32BufferAttribute(col, 3)); return g;
}
const box = (w, h, d, x = 0, y = 0, z = 0) => new T.BoxGeometry(w, h, d).translate(x, y, z);
// ---------- lines with a width in pixels that also grow when near ----------
const LINE_V = `
attribute vec3 other, off, offo, color; attribute vec2 side; attribute float at;
uniform vec2 res; uniform float px, world, scale, bias, most, pull; varying vec3 vC; varying float vAt, vS, vD;
void main() {
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position + off * scale, 1.), b = projectionMatrix * modelViewMatrix * vec4(other + offo * scale, 1.);
  float n = .5; if (b.w < n) b = mix(a, b, (a.w - n) / max(a.w - b.w, 1e-5));
  vec2 d = (b.xy / b.w - a.xy / max(a.w, n)) * res * side.y; float l = length(d); d = l > 1e-4 ? d / l : vec2(1., 0.);
  float w = min(most, max(px, world * projectionMatrix[1][1] * res.y * .5 / max(a.w, n)));
  a.xy += (vec2(-d.y, d.x) * side.x - d * side.y * .35) * w / res * a.w;
  // as deep as a point a little nearer to the eye: far away the drawn ground is coarser than the one the line was laid on
  vec3 e = (modelViewMatrix * vec4(position + off * scale, 1.)).xyz; vD = length(e); vec4 q = projectionMatrix * vec4(e * (1. - min(.5, (pull + vD * .006) / max(vD, 1.))), 1.);
  if (a.w > n) a.z = q.z / q.w * a.w; a.z -= bias * a.w; gl_Position = a; vC = color; vAt = at; vS = side.x;
}`;
const LINE_F = `
uniform float alpha, dash, until, fade, ring; uniform vec3 paper, fogC, ringC; uniform vec2 fog; varying vec3 vC; varying float vAt, vS, vD;
void main() { if (vAt > until) discard; if (dash > 0. && fract(vAt / dash) > .55) discard; float e = abs(vS), w = fwidth(vS) * 1.4; vec3 c = ring > 0. ? mix(vC, ringC, smoothstep(ring - w, ring + w, e)) : vC; gl_FragColor = vec4(mix(mix(c, paper, fade), fogC, smoothstep(fog.x, fog.y, vD)), alpha * (1. - smoothstep(1. - w, 1., e))); }`;
/** what all materials share: the haze in the distance */
const HAZE = { c: { value: new T.Vector3(1, 1, 1) }, r: { value: new T.Vector2(1e6, 2e6) } };
/** strips: [{p: [[x,y,z]…], off?: [[x,y,z]…], at?: […], cell?: […], col: (i) => [r,g,b]}]; cell: which part of its tile each piece is in */
function lineMesh(strips, o) {
  let m = 0; for (const s of strips) m += s.p.length - 1; const V = (k) => new Float32Array(m * 4 * k), pos = V(3), oth = V(3), off = V(3), offo = V(3), side = V(2), col = V(3), at = V(1), cells = strips.length && strips[0].cell ? new Uint8Array(m) : null, O = [0, 0, 0]; let n = 0, q = 0;
  for (const s of strips) for (let i = 1; i < s.p.length; i++) {
    const a = s.p[i - 1], b = s.p[i], oa = s.off ? s.off[i - 1] : O, ob = s.off ? s.off[i] : O, ca = s.col(i - 1), cb = s.col(i), ta = s.at ? s.at[i - 1] : 0, tb = s.at ? s.at[i] : 0;
    for (let e = 0; e < 4; e++) { const f = e < 2; pos.set(f ? a : b, n * 3); oth.set(f ? b : a, n * 3); off.set(f ? oa : ob, n * 3); offo.set(f ? ob : oa, n * 3); col.set(f ? ca : cb, n * 3); side[n * 2] = e % 2 ? -1 : 1; side[n * 2 + 1] = f ? 1 : -1; at[n++] = f ? ta : tb; }
    if (cells) cells[q] = s.cell[i - 1]; q++;
  }
  const g = new T.BufferGeometry(), f = (k, a, w) => g.setAttribute(k, new T.BufferAttribute(a, w)); f("position", pos, 3); f("other", oth, 3); f("off", off, 3); f("offo", offo, 3); f("side", side, 2); f("color", col, 3); f("at", at, 1); g.setIndex(segIndex(m, cells, null));
  const u = { res: { value: new T.Vector2(1, 1) }, px: { value: o.px }, world: { value: o.world || 0 }, scale: { value: 1 }, bias: { value: o.bias || 0 }, pull: { value: o.pull || 0 }, alpha: { value: o.alpha == null ? 1 : o.alpha }, dash: { value: o.dash || 0 }, until: { value: 1e12 }, most: { value: 9 }, fade: { value: 0 }, paper: { value: new T.Color(.5, .5, .5) }, ring: { value: o.ring || 0 }, ringC: { value: new T.Vector3(...(o.ringC || [1, 1, 1])) }, fogC: HAZE.c, fog: HAZE.r };
  const M = new T.Mesh(g, new T.ShaderMaterial({ uniforms: u, vertexShader: LINE_V, fragmentShader: LINE_F, transparent: true, depthWrite: false, side: T.DoubleSide, depthTest: o.depth !== false }));
  M.frustumCulled = false; M.renderOrder = o.order || 1; M.userData = { line: o, m, cells }; return M;
}
/** the triangles of a line mesh of m pieces, without those in the hidden parts */
function segIndex(m, cells, hide) { const idx = new Uint32Array(m * 6); let k = 0; for (let i = 0; i < m; i++) { if (hide && cells && hide.has(cells[i])) continue; const n = i * 4; idx[k++] = n; idx[k++] = n + 1; idx[k++] = n + 2; idx[k++] = n + 2; idx[k++] = n + 1; idx[k++] = n + 3; } return new T.BufferAttribute(k === idx.length ? idx : idx.slice(0, k), 1); }
const rgb = (hex) => { const c = new T.Color(); c.setHex(hex, T.LinearSRGBColorSpace); return [c.r, c.g, c.b]; };   // the line shader writes screen colours

const css = (hex) => "#" + hex.toString(16).padStart(6, "0");
// the pistes nearby are painted into a picture of their tile of ground (PS x PS), as wide as they are: from the bottom up the orange ski
// routes, the black, red, blue and green pistes. Each colour is one layer (its edges first, then its fill), so pistes of one colour flow
// into each other and a piste of another colour lies cleanly on top, with its edge between them: nothing is drawn twice or flickers
const PS = 1024, LAYERS = [["freeride"], [""], ["advanced", "expert", "extreme"], ["intermediate"], ["easy"], ["novice"]];
/** a piste's width in metres: OpenStreetMap draws most pistes as a line down their middle */
const WIDE = { novice: 34, easy: 34, intermediate: 32, advanced: 28, expert: 26, extreme: 22, freeride: 9, "": 16 };
const NONE = new T.DataTexture(new Uint8Array(4), 1, 1, T.RGBAFormat); NONE.needsUpdate = true;
const EU = Ground.EU, WW = EU.w, WH = EU.h, BASE = 200, ALL = 5.2e6;                  // europe.png; steps a side of the ground between the ski areas; furthest out (m)
// from far away: narrower towards the north as the Earth is, falling away to the horizon, the mountains higher. x, y: the camera's middle, z: the latitude of the anchor, w: how much
const BEND = { value: new T.Vector4(0, 0, 0, 0) }, ERTH = 6371008.8, TALL = 5;
const BENDER = `uniform vec4 bend; vec4 bent(vec4 p) { if (bend.w <= 0.) return p; float k = cos(clamp(bend.z - p.z / 6371008.8, -1.4, 1.4)) / cos(bend.z); p.x = bend.x + (p.x - bend.x) * mix(1., k, bend.w); vec2 d = p.xz - bend.xy; p.y = p.y * (1. + ${TALL}. * bend.w) - dot(d, d) / 12742017.6 * bend.w; return p; }`;
const bent = (v) => { const b = BEND.value; if (b.w <= 0) return v; const k = Math.cos(Math.max(-1.4, Math.min(1.4, b.z - v.z / ERTH))) / Math.cos(b.z); v.x = b.x + (v.x - b.x) * (1 + (k - 1) * b.w); v.y = v.y * (1 + TALL * b.w) - ((v.x - b.x) ** 2 + (v.z - b.y) ** 2) / 2 / ERTH * b.w; return v; };
// mountains, for the overview: [name, latitude, longitude, seen from (km), to]
const RANGES = [["Alps", 46.65, 9.9, 1300, 9e9], ["Pyrenees", 42.7, .8, 700, 9e9], ["Carpathians", 48.6, 23.8, 900, 9e9], ["Scandinavian Mountains", 63.6, 12.6, 700, 9e9], ["Apennines", 43.1, 12.9, 700, 9e9], ["Dinaric Alps", 43.9, 17.3, 700, 9e9], ["Caucasus", 43, 43.2, 700, 9e9], ["Balkan Mountains", 42.8, 24.8, 600, 4000], ["Massif Central", 45.2, 2.9, 600, 4000], ["Tatras", 49.2, 20.1, 250, 1500], ["Sudetes", 50.6, 16.2, 400, 3000], ["Jura", 46.8, 6.2, 350, 1500], ["Vosges", 48.05, 7, 300, 1500], ["Black Forest", 48.1, 8.2, 300, 1500], ["Bohemian Forest", 49, 13.4, 300, 1500], ["Harz", 51.75, 10.6, 300, 2000], ["Sierra Nevada", 37.05, -3.2, 500, 9e9], ["Cantabrian Mountains", 43.1, -5, 600, 4000], ["Scottish Highlands", 57.1, -4.6, 600, 9e9], ["Pindus", 39.9, 21.2, 500, 4000], ["Rila", 42.1, 23.5, 350, 1500], ["Dolomites", 46.45, 11.9, 200, 700], ["Ötztal Alps", 46.85, 10.8, 200, 600], ["Hohe Tauern", 47.1, 12.8, 200, 600], ["Bernese Alps", 46.5, 7.9, 200, 600], ["Valais Alps", 46.02, 7.6, 200, 600], ["Graian Alps", 45.45, 7, 200, 600], ["Dauphiné Alps", 44.9, 6.3, 200, 600], ["Glarus Alps", 46.85, 9, 200, 600]];
const TOWNS = [["Innsbruck", 47.27, 11.4, 1100], ["Munich", 48.14, 11.58, 3500], ["Zürich", 47.37, 8.54, 2500], ["Geneva", 46.2, 6.14, 1800], ["Milan", 45.46, 9.19, 3500], ["Turin", 45.07, 7.69, 1300], ["Lyon", 45.76, 4.84, 1800], ["Grenoble", 45.19, 5.72, 800], ["Salzburg", 47.8, 13.04, 1000], ["Vienna", 48.21, 16.37, 4500], ["Graz", 47.07, 15.44, 1100], ["Ljubljana", 46.05, 14.51, 1100], ["Venice", 45.44, 12.33, 1300], ["Bolzano", 46.5, 11.35, 700], ["Bern", 46.95, 7.45, 900], ["Nice", 43.7, 7.27, 1300], ["Prague", 50.08, 14.43, 2500], ["Berlin", 52.52, 13.4, 9000], ["Paris", 48.86, 2.35, 9000], ["Rome", 41.9, 12.5, 9000], ["Madrid", 40.42, -3.7, 9000], ["Barcelona", 41.39, 2.17, 2500], ["London", 51.51, -.13, 9000], ["Warsaw", 52.23, 21.01, 9000], ["Kraków", 50.06, 19.94, 1500], ["Budapest", 47.5, 19.04, 3500], ["Bucharest", 44.43, 26.1, 9000], ["Sofia", 42.7, 23.32, 3500], ["Athens", 37.98, 23.73, 9000], ["Oslo", 59.91, 10.75, 9000], ["Stockholm", 59.33, 18.07, 9000], ["Helsinki", 60.17, 24.94, 9000], ["Copenhagen", 55.68, 12.57, 3500], ["Hamburg", 53.55, 9.99, 3500], ["Amsterdam", 52.37, 4.9, 3500], ["Brussels", 50.85, 4.35, 2500], ["Kyiv", 50.45, 30.52, 9000], ["Istanbul", 41.01, 28.98, 9000], ["Moscow", 55.76, 37.62, 9000], ["Reykjavík", 64.15, -21.94, 9000], ["Dublin", 53.35, -6.26, 9000], ["Edinburgh", 55.95, -3.19, 3500], ["Trondheim", 63.43, 10.4, 3500], ["Tbilisi", 41.72, 44.79, 9000], ["Sarajevo", 43.86, 18.41, 2500], ["Belgrade", 44.79, 20.45, 3500]];
const SEE = { value: 1 };                                                         // up close in 3D the snow shows through a slope's colour
const STAND = { value: 0 };                                                       // how far from the eye single trees stand (scenery.js): there the ground shows none of its own
const KY = RAD * 6371008.8, KEY = (i, j) => (i + 5000) * 20000 + j + 10000;
const MESH = [128, 128, 256], CELLS = [16, 4, 1], DROP = [900, 300, 90];         // of each level: steps a side, parts a side that can give way to finer tiles, depth of its skirt
/** the triangles of a tile (with only every e-th point from very far away), part by part, each with a skirt so no gap shows where a finer tile meets a coarser one */
const shapeOf = (() => {
  const had = {}; return (n, c, e = 1) => had[n + "/" + c + "/" + e] || (had[n + "/" + c + "/" + e] = (() => {
    const W = n + 1, s = n / c, from = [], parts = [];
    for (let y = 0; y < c; y++) for (let x = 0; x < c; x++) {
      const idx = []; for (let j = y * s; j < y * s + s; j += e) for (let i = x * s; i < x * s + s; i += e) { const k = j * W + i; idx.push(k, k + W * e, k + e, k + e, k + W * e, k + W * e + e); }
      const ring = []; for (let i = 0; i < s; i++) ring.push((y * s) * W + x * s + i); for (let j = 0; j < s; j++) ring.push((y * s + j) * W + x * s + s); for (let i = s; i > 0; i--) ring.push((y * s + s) * W + x * s + i); for (let j = s; j > 0; j--) ring.push((y * s + j) * W + x * s);
      const a = W * W + from.length; from.push(...ring); for (let i = 0; i < ring.length; i += e) { const t = (i + e) % ring.length; idx.push(ring[i], ring[t], a + i, ring[t], a + t, a + i); } parts.push(new Uint32Array(idx));
    }
    const join = (hide) => { let m = 0; parts.forEach((p, i) => { if (!hide || !hide.has(i)) m += p.length; }); const out = new Uint32Array(m); m = 0; parts.forEach((p, i) => { if (!hide || !hide.has(i)) { out.set(p, m); m += p.length; } }); return out; };
    return { from: new Uint32Array(from), join, all: new T.BufferAttribute(join(null), 1) };
  })());
})();

class Map3D {
  constructor(canvas, labels, o = {}) {
    T.ColorManagement.enabled = false;
    canvas.parentElement.style.isolation = "isolate"; /* the labels stay below every button and card, whatever their own order */ this.cv = canvas; this.lb = labels; this.o = o; this.light = !!o.light; this.C = this.light ? THEME.light : THEME.dark; this.onTap = o.onTap;
    const r = this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    r.autoClear = false; r.outputColorSpace = T.LinearSRGBColorSpace; r.setClearColor(this.C.sky); this.quick = Math.min(devicePixelRatio || 1, 2); this.best = Math.min(devicePixelRatio || 1, 3); r.setPixelRatio(this.quick); this.fine = Math.min(8, r.capabilities.getMaxAnisotropy()); HAZE.c.value.set(...rgb(this.C.sky));
    this.cam = new T.PerspectiveCamera(38, 1, 10, 60000); this.scene = new T.Scene(); this.lines = new Set(); this.track = null;
    this.scene.add(new T.HemisphereLight(0xffffff, this.light ? 0xb9c2cf : 0x555c66, 2.1)); const sun = new T.DirectionalLight(0xffffff, 1.6); sun.position.set(-.6, .8, -.3); this.scene.add(sun);
    this.P = Area.proj(46.6, 10.4); this.over = RANGES.map(([t, lat, lon, a, b]) => ({ t, c: "rg", lat, lon, up: 0, w: 900 - a / 10, from: a * 1000, to: b * 1000 })).concat(TOWNS.map(([t, lat, lon, b]) => ({ t, c: "tw", lat, lon, up: 0, w: 100 + b / 100, from: 130000, to: b * 1000 }))); this.at = { x: 0, y: 0, dist: 620000, az: 0, tilt: 62 }; this.to = Object.assign({}, this.at); this.s = 1; this.dirty = 2; this.clock = 0; this.hot = 0;
    this.index = null; this.tiles = [new Map(), new Map(), new Map()]; this.near = new Map(); this.far = new Map(); this.labels = []; this.names = []; this.lifts = []; this.jobs = new Map(); this.job = 0; this.failed = new Map(); this.open = 0;
    this.makeDots(); this.loadEurope(); this.makeCarriers(); this.sc = new Scenery(this); this.puck = this.makePuck(); this.scene.add(this.puck); this.gestures(); this.start();
    new ResizeObserver(() => this.size()).observe(canvas.parentElement); this.size();
  }
  size() { const b = this.cv.parentElement.getBoundingClientRect(); if (!b.width || !b.height) return; this.W = b.width; this.H = b.height; this.r.setSize(b.width, b.height, false); this.cam.aspect = b.width / b.height; this.cam.updateProjectionMatrix(); this.dirty = 2; }
  /** every point of the screen while the map stands still, fewer while it moves, so that it stays quick. ms: the time since the picture before */
  sharp(still, ms) {
    if (still && this.still && ms < 250) { this.late = (this.late || 0) + ((ms > 70 ? 1 : 0) - (this.late || 0)) * .05; if (this.late > .6) { this.late = 0; this.best = Math.max(this.quick, this.best * .8); } }     // the cabins go on moving: a slow phone gets fewer again
    this.still = still; const want = still ? this.best : this.quick; if (Math.abs(this.r.getPixelRatio() - want) > .01) this.r.setPixelRatio(want);
  }
  run(on) { if (on === !!this.raf) return; if (!on) { cancelAnimationFrame(this.raf); this.raf = 0; return; } this.last = 0; const f = (t) => { this.raf = requestAnimationFrame(f); this.frame(t); }; this.raf = requestAnimationFrame(f); }
  /** which tiles there are; asked again until the phone has them or is online */
  async start() {
    if ((this.index && !this.part) || this.asking) return; this.asking = true;
    try { const parts = await this.o.index(this.out); this.index = [0, 1, 2].map((z) => { const s = new Set(); for (const p of parts) if (p) for (let k = 0; k < p[z].length; k += 2) s.add(KEY(p[z][k], p[z][k + 1])); return s; }); this.part = parts.some((p) => !p); this.picked = 0; this.failed.clear(); this.dirty = 2; if (this.onMove) this.onMove(); } catch {} this.asking = false;
  }
  /** there is more on the phone, or the internet is back */
  renew(all) {
    this.part = true; this.failed.clear(); if (all || !this.names.length) this.named = false;
    if (all) { for (const m of [this.near, this.far]) { for (const c of m.values()) this.forget(c); m.clear(); } this.lifts = []; this.towers = []; this.halls = []; this.relabel([]); for (const z of [0, 1, 2]) for (const t of [...this.tiles[z].values()]) if (t.hh) this.drop(z, t); this.built = 0; this.picked = 0; }
    this.start();
  }
  /** the ski areas as labels: each at the one of its places that is nearest to its middle */
  async nameAreas() {
    if (this.named) return; this.named = true;
    try {
      this.names = (await this.o.areas()).filter((a) => a[4] > 1).map((a) => {
        const c = a[5].reduce((q, p) => [q[0] + p[0] / a[5].length, q[1] + p[1] / a[5].length], [0, 0]), off = (p, q) => Math.hypot(p[0] - q[0], (p[1] - q[1]) * .7), m = a[5].reduce((p, q) => (off(q, c) < off(p, c) ? q : p));
        return { t: a[0].split(/[,(]/)[0].trim(), c: "ar", area: a, lat: m[0] / 100, lon: m[1] / 100, up: 60, w: 100 + a[4], wide: Math.max(...a[5].map((p) => off(p, m))) * 1112 };
      });
    } catch { setTimeout(() => { this.named = false; }, 4000); }
  }

  // ---------- places ----------
  place(c) { const p = this.P.xy(c.lat, c.lon), k = Math.cos(this.P.lat0 * RAD) / Math.cos(c.lat * RAD); c.ox = p[0]; c.oz = -p[1]; c.sx = k; if (c.group) { c.group.position.set(p[0], 0, -p[1]); c.group.scale.set(k, 1, 1); c.group.updateMatrixWorld(true); } return c; }
  /** the anchor follows the camera: positions stay exact near it, and numbers small */
  anchor(lat, lon) {
    const old = this.P; this.P = Area.proj(lat, lon); for (const v of [this.at, this.to]) { const q = old.ll(v.x, v.y); [v.x, v.y] = this.P.xy(q[0], q[1]); } if (this.base) this.base.at = null;
    for (const z of this.tiles) for (const t of z.values()) if (t.group) this.place(t); for (const c of this.near.values()) this.place(c); for (const c of this.far.values()) this.place(c); if (this.track) this.place(this.track); if (this.route) this.place(this.route); if (this.tour) this.place(this.tour); this.placeDots(); this.built = 0; this.dirty = 2;
  }
  /** the height of the drawn ground (metres, of the finest tile that is here); undefined = none yet */
  ground(lat, lon, most = 2) {
    for (let z = most; z >= 0; z--) {
      const L = Ground.LV[z], i = Math.floor(lat / L.a), j = Math.floor(lon / L.b), t = this.tiles[z].get(KEY(i, j)); if (!t || !t.hh) continue;
      const n = MESH[z], W = n + 1, u = Math.min(n - 1e-4, (lon / L.b - j) * n), v = Math.min(n - 1e-4, (i + 1 - lat / L.a) * n), x = u | 0, y = v | 0, p = u - x, q = v - y, k = y * W + x, h = t.hh;
      return p + q < 1 ? h[k] + (h[k + 1] - h[k]) * p + (h[k + W] - h[k]) * q : h[k + W + 1] + (h[k + W] - h[k + W + 1]) * (1 - p) + (h[k + 1] - h[k + W + 1]) * (1 - q);
    }
  }
  /** there is ground in the middle of the map, but it can't be had now */
  lost() { const c = this.P.ll(this.to.x, this.to.y), i = Math.floor(c[0] / Ground.LV[0].a), j = Math.floor(c[1] / Ground.LV[0].b); return this.has(0, i, j) && this.failed.has("0/" + KEY(i, j)) && this.ground(c[0], c[1]) == null; }
  h(x, y) { const p = this.P.ll(x, y), g = this.ground(p[0], p[1]); return g == null ? this.wh(p[0], p[1]) : g; }

  // ---------- the ground ----------
  worker(msg, buf) {
    if (!this.wk) { this.wk = new Worker("ground.js"); this.wk.onmessage = (e) => { const j = this.jobs.get(e.data.id); this.jobs.delete(e.data.id); if (j) e.data.err ? j[1](new Error(e.data.err)) : j[0](e.data); }; this.wk.onerror = () => { for (const j of this.jobs.values()) j[1](new Error("worker")); this.jobs.clear(); }; }
    return new Promise((ok, no) => { const id = ++this.job; this.jobs.set(id, [ok, no]); this.wk.postMessage(Object.assign({ id }, msg), [buf]); });
  }
  has(z, i, j) { return !!this.index && this.index[z].has(KEY(i, j)); }
  /** a tile's heights and picture: a promise, the same one for everybody who asks */
  load(z, i, j) {
    const k = KEY(i, j), had = this.tiles[z].get(k); if (had) return had.p;
    const L = Ground.LV[z], t = { z, i, j, k, lat: (i + .5) * L.a, lon: (j + .5) * L.b, used: performance.now(), hide: "" }; this.tiles[z].set(k, t);
    t.p = (async () => {
      this.open++;
      try {
        const nm = Ground.name(z, i, j), [raw, land] = await Promise.all([this.o.tile(nm), this.o.land ? this.o.land(nm).catch(() => null) : null]), d = await this.worker({ z, lat: t.lat, lon: t.lon, raw, land }, raw); if (this.tiles[z].get(k) !== t) throw new Error("gone");
        const n = MESH[z], W = n + 1, f = Ground.N / n, hh = new Float32Array(W * W); for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) hh[y * W + x] = d.h[(y * f + 1) * Ground.M + x * f + 1];
        this.gen = (this.gen || 0) + 1; t.d = d.d; t.hh = hh; t.wt = d.w; t.houses = d.houses; t.real = !!d.w; this.picked = 0; this.dirty = 2; return t;
      } catch (e) { if (this.tiles[z].get(k) === t) { this.tiles[z].delete(k); this.failed.set(z + "/" + k, performance.now()); } throw e; } finally { this.open--; }
    })(); t.p.catch(() => {}); return t.p;
  }
  build(t) {
    const L = Ground.LV[t.z], n = MESH[t.z], W = n + 1, S = shapeOf(n, CELLS[t.z]), m = W * W, all = m + S.from.length, pos = new Float32Array(all * 3), uv = new Float32Array(all * 2), w = L.b * KY * Math.cos(t.lat * RAD), h = L.a * KY;
    for (let y = 0, k = 0; y < W; y++) for (let x = 0; x < W; x++, k++) { pos[k * 3] = (x / n - .5) * w; pos[k * 3 + 1] = t.hh[k]; pos[k * 3 + 2] = (y / n - .5) * h; uv[k * 2] = (x / n * Ground.N + .5) / (Ground.N + 1); uv[k * 2 + 1] = (y / n * Ground.N + .5) / (Ground.N + 1); }
    S.from.forEach((k, i) => { const o = m + i; pos[o * 3] = pos[k * 3]; pos[o * 3 + 1] = pos[k * 3 + 1] - DROP[t.z]; pos[o * 3 + 2] = pos[k * 3 + 2]; uv[o * 2] = uv[k * 2]; uv[o * 2 + 1] = uv[k * 2 + 1]; });
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setAttribute("uv", new T.BufferAttribute(uv, 2)); g.setIndex(S.all);
    const tex = new T.DataTexture(t.d, Ground.N + 1, Ground.N + 1, T.RGBAFormat); tex.magFilter = T.LinearFilter; tex.minFilter = T.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = this.fine; tex.needsUpdate = true;
    if (t.wt) { const w = t.wat = new T.DataTexture(t.wt, Ground.N + 1, Ground.N + 1, T.RGFormat); w.magFilter = T.LinearFilter; w.minFilter = T.LinearMipmapLinearFilter; w.generateMipmaps = true; w.unpackAlignment = 1; w.needsUpdate = true; }
    t.mesh = new T.Mesh(g, this.snow(tex, t)); t.tex = tex; t.group = new T.Group(); t.group.add(t.mesh); t.group.visible = false; this.scene.add(t.group); this.place(t); if (t.z === 2) this.pisteOn(t.k);
  }
  /** the ground's colours: forest in the valleys, rock where it is steep, snow above, in soft light from the north-west, with faint height lines, and haze far away */
  snow(tex, t) {
    const v = (a) => ({ value: new T.Vector3(...a) }), L = Ground.LV[t.z], w = L.b * KY * Math.cos(t.lat * RAD), md = (x) => ((x % WRAP) + WRAP) % WRAP, has = this.index && this.index[t.z], no = (i, j) => (has && !has.has(KEY(t.i + i, t.j + j)) ? 1 : 0);
    const m = new T.ShaderMaterial({
      uniforms: { stand: STAND, see: SEE, bend: BEND, wat: { value: t.wat || NONE }, real: { value: t.wat ? 1 : 0 }, n: { value: tex }, wmap: { value: NONE }, won: { value: 0 }, miss: { value: new T.Vector4(no(0, -1), no(0, 1), no(1, 0), no(-1, 0)) }, last: { value: t.z ? 0 : 1 }, sea: v([0, 0, 0]), lit: v([0, 0, 0]), dark: v([0, 0, 0]), ink: v([0, 0, 0]), w0: v([0, 0, 0]), w1: v([0, 0, 0]), r0: v([0, 0, 0]), r1: v([0, 0, 0]), paper: { value: 0 }, pist: { value: NONE }, pon: { value: 0 }, geo: { value: new T.Vector4((t.i + 1) * L.a, t.j * L.b, L.a, L.b) }, raise: { value: [2.6, 1.6, 1][t.z] }, fogC: HAZE.c, fog: HAZE.r,
        span: { value: new T.Vector4(w, L.a * KY, L.b * KX, L.a * KY) }, wo: { value: new T.Vector2(md(t.j * L.b * KX), md(-(t.i + 1) * L.a * KY)) } },
      vertexShader: `${BENDER} uniform vec4 geo, span; uniform vec2 wo; varying vec2 u, wp, pu; varying float h, vD, tree, gone; varying vec4 stone;
        ${Ground.ROCK_GLSL}
        void main() {
          u = uv; pu = vec2(position.x / span.x + .5, position.z / span.y + .5); h = position.y; vec4 p = viewMatrix * bent(modelMatrix * vec4(position, 1.)); vD = length(p.xyz); gl_Position = projectionMatrix * p;
          wp = wo + vec2(position.x / span.x + .5, position.z / span.y + .5) * span.zw;          // metres on one pattern for all tiles: east, south
          // where the forest ends: lower towards the poles, higher in dry North America, lower in snowy Japan
          float la = abs(geo.x - uv.y * geo.z), lo = geo.y + uv.x * geo.w;
          tree = clamp(4700. - 60. * la + 900. * smoothstep(-121., -116., lo) * (1. - smoothstep(-104., -98., lo)) - 1050. * smoothstep(125., 133., lo) * (1. - smoothstep(148., 155., lo)), 350., 3600.);
          gone = 0.; stone = rockAt(geo.x - uv.y * geo.z, lo);
        }`,
      fragmentShader: `uniform vec4 geo; uniform sampler2D wmap; uniform float won, last; uniform vec4 miss; uniform sampler2D n, pist, wat; uniform float real; uniform vec3 sea, lit, dark, ink, w0, w1, r0, r1, fogC; uniform vec2 fog; uniform float raise, paper, pon, stand, see; varying vec2 u, wp, pu; varying float h, vD, tree, gone; varying vec4 stone;
        float ring(float e) { float f = h / e, w = fwidth(f); return (1. - smoothstep(0., 1.3, abs(fract(f - .5) - .5) / max(w, 1e-6))) * (1. - smoothstep(.12, .45, w)); }
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        // the pattern repeats every 7200 m (wp is kept small for the phone's GPU): n squares of it a side
        float hm(vec2 p, float n) { return hash(mod(p, n)); }
        float noise(vec2 p, float n) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hm(i, n), hm(i + vec2(1., 0.), n), f.x), mix(hm(i + vec2(0., 1.), n), hm(i + 1., n), f.x), f.y); }
        // the forest: one quiet green with soft lighter and darker places; where single trees stand (3D, near) the snow shows between them
        vec3 forest(vec3 snow, vec3 green, float fw) {
          float soft = 0.; if (fw < 40.) soft = (noise(wp / 60., 120.) - .5) * (1. - smoothstep(14., 40., fw));
          vec3 c = mix(snow, green * (1. + .16 * soft), .94); return stand > 0. ? mix(mix(snow, green, .42), c, smoothstep(stand * .6, stand, vD)) : c;
        }
        // rock up close: level layers where the stone has them (stone.a), upright cracks elsewhere, on the side the wall faces. -1 to 1
        float side(float x, float k) {
          float lay = noise(vec2(x / 180., h / 15.), 40.) - .5 + k * .8 * (noise(vec2(x / 60., h / 4.5), 120.) - .5), crack = noise(vec2(x / 24., h / 90.), 300.) - .5 + k * .8 * (noise(vec2(x / 7.5, h / 34.), 960.) - .5);
          return mix(crack, lay, .15 + .7 * stone.a);
        }
        // seen from the east and from the south, blended where a wall turns: never one place read at the average of two
        float wall(vec3 m, float fw) {
          float k = 1. - smoothstep(4., 13., fw), w = smoothstep(-.14, .14, abs(m.x) - abs(m.y));
          return 1.5 * (w < .001 ? side(wp.x, k) : w > .999 ? side(wp.y, k) : mix(side(wp.x, k), side(wp.y, k), w)) * (1. - smoothstep(16., 46., fw));
        }
        void main() {
          // towards a side without a neighbour as fine as this tile it gets as soft as what is drawn there
          vec4 sd = (1. - smoothstep(vec4(0.), vec4(.22), vec4(u.x, 1. - u.x, u.y, 1. - u.y))) * miss; float ed = max(max(sd.x, sd.y), max(sd.z, sd.w));
          vec4 t = texture2D(n, u, ed * 4.5); vec3 m = vec3(t.r * 2. - 1., t.g * 2. - 1., 0.); m.z = sqrt(max(.02, 1. - dot(m.xy, m.xy)));
          float a = dot(m, normalize(vec3(-.62, -.55, .72))), b = dot(m, normalize(vec3(.7, -.1, .75)));
          float s = .96 * clamp(.02 + .74 * smoothstep(-.15, 1.1, a) + .16 * b + (t.b - .5) * .45 + smoothstep(300., 3400., h) * .1, 0., 1.);
          s = mix(s, clamp(.93 + (a - .67) * 1.8 + (t.b - .5) * .4, 0., 1.), paper);                            // 2D: white where the light falls, a clear shadow behind
          vec3 c = mix(dark, lit, s); float steep = (1. - m.z) * mix(1., raise, .5), e = h + (t.b - .5) * 520.;
          float wood = t.a; vec3 green = mix(w0, w1, s); green = mix(green, w1 * 1.12, .45 * (1. - smoothstep(.0005, .012, 1. - m.z)));
          float fw = max(length(fwidth(wp)), 1e-3), rock = smoothstep(.17, .36, steep), rough = 0.; if (paper < .5 && fw < 46. && steep > .07) { rough = wall(m, fw) * (1. - .6 * wood); float cl = 1. - smoothstep(5., 30., fw); rock = smoothstep(.17 + .05 * cl, .36 - .05 * cl, steep + rough * .11); }
          if (real < .5) wood *= mix(1., smoothstep(.3, .52, noise(wp / 240., 30.) * .7 + noise(wp / 80., 90.) * .3), .8 * (1. - smoothstep(25., 70., fw)));        // clearings, only where they don't turn into speckles
          if (fw < 10.) c *= 1. + (noise(wp / 24., 300.) - .5) * .05 * (1. - smoothstep(3., 10., fw));                                  // grain in the snow up close
          vec3 snow = c; c = mix(c, wood > .02 ? forest(snow, green, fw) : green, .86 * wood); // the colour of the region's stone, a little warmer in places where it is dolomite, with the light on its layers and cracks
          vec3 tint = mix(vec3(1.), stone.rgb, mix(1., .45, paper)); if (paper < .5) tint *= mix(vec3(1.), vec3(1.015, .975, .925), smoothstep(.75, 1., stone.a) * smoothstep(.55, .85, noise(vec2(wp.x + wp.y, h * 3.) / 240., 30.)));
          c = mix(c, mix(r0, r1, clamp(s * (1. + rough * .55) + rough * .10, 0., 1.)) * tint, mix(.8, .92, 1. - paper) * rock);
          // lakes lie frozen, glaciers are a little bluer than the snow around them
          if (real > .5) { vec2 q = texture2D(wat, u, ed * 4.5).rg; float ice = smoothstep(.3, .7, q.g), lake = smoothstep(.38, .62, q.r) * (1. - smoothstep(.03, .1, 1. - m.z));
            c = mix(c, mix(dark, lit, min(1., s + .05)) * vec3(.93, .98, 1.02), ice * .8);
            c = mix(c, mix(sea, lit, .28 + .1 * noise(wp / 60., 120.)), lake * .92); }
          // the pistes, as wide as they are, in the light of the slope; a sharp edge up close (the picture is about 5 m a point)
          if (pon > 0.) { vec4 q = texture2D(pist, pu); if (q.a > .004) { float fa = fwidth(q.a), al = mix(clamp((q.a - .5) / max(fa * 1.3, 1e-3) + .5, 0., 1.), q.a, smoothstep(.1, .35, fa));
            c = mix(c, q.rgb / q.a * mix(.80 + .24 * s, 1., paper), al * pon * mix(.92 * see, 1., paper)); } } c = mix(c, ink, (ring(100.) * .13 + ring(500.) * .14) * (1. - smoothstep(4e4, 1.6e5, vD))); // from far away low land and sea take the colours of the world around the ski areas, so that no edges show
          vec3 water = sea; if (won > 0.) { float far = max(smoothstep(60., 260., fw), ed * last); if (far > 0.) {
            vec4 q = texture2D(wmap, vec2((geo.y + u.x * geo.w + 27.) / 75., (73. - geo.x + u.y * geo.z) / 40.)); vec3 land = (q.rgb - (1. - q.a) * sea) / max(q.a, .35);
            c = mix(c, land, far * smoothstep(.3, .7, q.a) * (1. - smoothstep(tree * .28, tree * .62, h) * (1. - ed * last)) * (1. - .75 * rock * (1. - ed * last))); water = mix(sea, mix(q.rgb, sea, q.a), far); } }
          c = mix(c, water, 1. - smoothstep(.3, 1.5, h));
          gl_FragColor = vec4(mix(c, fogC, max(gone, smoothstep(fog.x, fog.y, vD))), 1.);
        }`,
    });
    this.tint(m); return m;
  }
  /** the colours the ground is painted in: the theme's, or the 2D map's */
  pal() { return this.flat ? this.map2() : this.C; }
  map2() { return this.light ? PAPER.light : PAPER.dark; }
  tint(m) { const C = this.pal(), u = m.uniforms; u.sea.value.set(...C.sea[0]); u.lit.value.set(...C.lit); u.dark.value.set(...C.dark); u.ink.value.set(...C.line); u.w0.value.set(...C.wood[0]); u.w1.value.set(...C.wood[1]); u.r0.value.set(...C.rock[0]); u.r1.value.set(...C.rock[1]); u.paper.value = this.flat ? 1 : 0; const w = this.flat && this.wtexP ? this.wtexP : this.wtex; u.wmap.value = w || NONE; u.won.value = w ? 1 : 0; }
  /** the 2D map: from straight above, north up, painted as the piste maps are; or back to 3D */
  setFlat(on) {
    on = !!on; if (on === !!this.flat) return; this.flat = on; const P = this.pal(); this.r.setClearColor(P.sky); HAZE.c.value.set(...rgb(P.sky));
    for (const z of [0, 1, 2]) for (const t of this.tiles[z].values()) if (t.mesh) { this.tint(t.mesh.material); t.hide = "-"; }
    for (const m of this.carrying()) m.visible = !on;
    if (on) { this.back = this.to.tilt; this.to.az = this.at.az = 0; this.to.tilt = this.at.tilt = 90; } else this.to.tilt = this.at.tilt = Math.min(60, this.back || 50);
    this.lb.classList.toggle("flat", on); this.clamp(); this.worldPaper(); this.laid = 0; this.picked = 0; this.gy = null; this.dirty = 2;
  }
  /** a near tile's ground shows its painted pistes, if they are there */
  pisteOn(k) { const t = this.tiles[2].get(k), c = this.near.get(k); if (!t || !t.mesh) return; const u = t.mesh.material.uniforms, x = c && c.ptex; u.pist.value = x || NONE; u.pon.value = x ? (this.track ? .68 : 1) : 0; this.dirty = 2; }
  /** paints a near chunk's pistes (c.runs: [{diff, area, g: [[lat, lon]…]}]) into a picture of its tile */
  paint(c) {
    const L = Ground.LV[2], cv = this.pcv || (this.pcv = Object.assign(document.createElement("canvas"), { width: PS, height: PS })), x = cv.getContext("2d", { willReadFrequently: true });
    const m = (L.a * KY + L.b * KY * Math.cos(c.lat * RAD)) / 2 / PS, top = (c.i + 1) * L.a, left = c.j * L.b, X = (g) => (g[1] - left) / L.b * PS, Y = (g) => (top - g[0]) / L.a * PS;
    x.clearRect(0, 0, PS, PS); x.lineJoin = x.lineCap = "round"; const C = this.C, e = Math.max(1.5, 5 / m);
    const path = (r) => { x.beginPath(); r.g.forEach((g, i) => (i ? x.lineTo(X(g), Y(g)) : x.moveTo(X(g), Y(g)))); if (r.area) x.closePath(); };
    for (const kinds of LAYERS) {
      const list = c.runs.filter((r) => kinds.includes(r.diff) || (!kinds[0] && !(r.diff in WIDE))); if (!list.length) continue;
      const hex = C.runs[kinds[0]] != null ? C.runs[kinds[0]] : C.runs[""], black = this.black(kinds[0]), edge = css(new T.Color(...C.edge).getHex()), dash = kinds[0] === "freeride";
      for (const pass of black || this.light ? [0, 1] : [1]) for (const r of list) {
        const w = (WIDE[r.diff] != null ? WIDE[r.diff] : 16) / m; path(r); x.setLineDash(dash ? [w * 2.2, w * 1.6] : []);
        if (pass === 0) { x.strokeStyle = edge; x.lineWidth = (r.area ? 0 : w) + e * 2; x.stroke(); }
        else { x.fillStyle = x.strokeStyle = css(hex); if (r.area) x.fill(); else { x.lineWidth = w; x.stroke(); } }
      }
    }
    // race tracks: a broken white line down their middle; snow parks: their ground, seen through, with an edge
    const off = (k) => this.hide && this.hide.has(k); x.strokeStyle = "#fff"; x.lineCap = "butt";
    if (!off("race")) for (const r of c.runs) if (!r.area && Area.race(r)) { path(r); x.lineWidth = Math.max(1.6, 8 / m); x.setLineDash([26 / m, 22 / m]); x.stroke(); }
    x.setLineDash([]); x.lineCap = "round"; const pk = css(C.park);
    if (!off("park")) for (const k of c.parks || []) { path(k); x.strokeStyle = x.fillStyle = pk; if (k.area) { x.globalAlpha = .62; x.fill(); x.globalAlpha = 1; x.lineWidth = Math.max(2, 6 / m); } else x.lineWidth = 22 / m; x.stroke(); }
    const d = x.getImageData(0, 0, PS, PS).data;
    for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a < 255) { d[i] = d[i] * a / 255; d[i + 1] = d[i + 1] * a / 255; d[i + 2] = d[i + 2] * a / 255; } }     // premultiplied: the edges blend without dark seams
    const t = new T.DataTexture(new Uint8Array(d.buffer), PS, PS, T.RGBAFormat); t.flipY = false; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = this.fine; t.needsUpdate = true;
    if (c.ptex) c.ptex.dispose(); c.ptex = t; this.pisteOn(KEY(c.i, c.j));
  }
  repaint() { for (const c of this.near.values()) if (c.ptex) this.paint(c); }
  unpaint(c) { if (!c.ptex) return; c.ptex.dispose(); c.ptex = null; this.pisteOn(KEY(c.i, c.j)); }
  drop(z, t) { this.tiles[z].delete(t.k); if (t.group) { this.scene.remove(t.group); t.mesh.geometry.index = null; t.mesh.geometry.dispose(); t.mesh.material.dispose(); t.tex.dispose(); if (t.wat) t.wat.dispose(); } }

  /** which tiles and lifts belong on the screen now: loads, shows, hides and forgets */
  pick(now) {
    if (!this.index || this.part) { if (now - (this.asked || 0) > (this.index ? 60000 : 4000)) { this.asked = now; this.start(); } if (!this.index) return; }
    this.nameAreas(); const c = this.P.ll(this.to.x, this.to.y), d = this.to.dist, kx = KY * Math.cos(c[0] * RAD), eye = this.cam.position, look = this.cam.getWorldDirection(new T.Vector3()), fl = Math.floor;
    const around = (z, r, f) => {
      const L = Ground.LV[z], i0 = fl((c[0] - r / KY) / L.a), i1 = fl((c[0] + r / KY) / L.a), j0 = fl((c[1] - r / kx) / L.b), j1 = fl((c[1] + r / kx) / L.b), half = Math.hypot(L.a * KY, L.b * kx) / 2, out = [];
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (f(i, j)) {
        const x = ((j + .5) * L.b - c[1]) * kx, y = ((i + .5) * L.a - c[0]) * KY, far = Math.hypot(Math.max(0, Math.abs(x) - L.b * kx / 2), Math.max(0, Math.abs(y) - L.a * KY / 2)); if (far > r) continue;
        const p = this.P.xy((i + .5) * L.a, (j + .5) * L.b), ahead = (p[0] - eye.x) * look.x + (-p[1] - eye.z) * look.z; if (far > 0 && ahead < -half) continue;       // behind the camera
        out.push([far + Math.hypot(x, y) * .01, i, j]);
      }
      return out.sort((a, b) => a[0] - b[0]);
    };
    const R = [Math.min(1200000, d * 1.5 + 70000), d < 150000 ? d * .8 + 22000 : 0, d < 17000 ? d * .75 + 4500 : 0], most = [120, 30, 26], want = R.map((r, z) => (r ? around(z, r, (i, j) => this.has(z, i, j)).slice(0, most[z]) : []));
    // coarse ones first: there is always something to see
    for (const z of [0, 1, 2]) for (const [, i, j] of want[z]) { const t = this.tiles[z].get(KEY(i, j)); if (t) t.used = now; else if (this.open < 8 && now - (this.failed.get(z + "/" + KEY(i, j)) || -1e9) > 6000) this.load(z, i, j).catch(() => {}); }
    const shown = [new Set(), new Set(), new Set()]; let made = 0, later = false;
    for (const z of [0, 1, 2]) for (const [, i, j] of want[z]) { const t = this.tiles[z].get(KEY(i, j)); if (!t || !t.hh) continue; if (!t.group) { if (made > 2) { later = true; continue; } made++; this.build(t); this.dirty = 2; } shown[z].add(t); }
    if (later) this.picked = 0;
    // a coarser tile leaves out the parts a finer one draws: m x m of its n x n parts, from row i0 (from the south) and column j0
    const hide = new Map(), cut = (z, i, j, i0, j0, m) => { const t = this.tiles[z].get(KEY(i, j)), n = CELLS[z]; if (!t || !shown[z].has(t)) return; if (!hide.has(t)) hide.set(t, new Set()); const s = hide.get(t); for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) s.add((n - 1 - i0 - y) * n + j0 + x); };
    for (const t of shown[1]) cut(0, fl(t.i / 4), fl(t.j / 4), (t.i - fl(t.i / 4) * 4) * 4, (t.j - fl(t.j / 4) * 4) * 4, 4);
    for (const t of shown[2]) { cut(1, fl(t.i / 4), fl(t.j / 4), t.i - fl(t.i / 4) * 4, t.j - fl(t.j / 4) * 4, 1); cut(0, fl(t.i / 16), fl(t.j / 16), t.i - fl(t.i / 16) * 16, t.j - fl(t.j / 16) * 16, 1); }
    this.cover(shown[0]); const fine = new Map(want[2].map(([f, i, j]) => [KEY(i, j), f]));
    for (const z of [0, 1, 2]) for (const t of this.tiles[z].values()) if (t.group) {
      t.mesh.frustumCulled = d < 250000; const on = shown[z].has(t); if (t.group.visible !== on) { t.group.visible = on; this.dirty = 2; } if (!on) continue;
      const s = hide.get(t), e = z === 2 ? (!this.flat && fine.get(t.k) < d * .45 + 1800 ? 1 : 2) : z ? 1 : d > 900000 ? 4 : d > 250000 ? 2 : 1, k = (s ? [...s].sort((a, b) => a - b).join() : "") + (e > 1 ? "/" + e : ""); if (k !== t.hide) { const S = shapeOf(MESH[z], CELLS[z], e); t.hide = k; t.mesh.geometry.setIndex(s ? new T.BufferAttribute(S.join(s), 1) : S.all); this.dirty = 2; }
    }
    for (const [z, max] of [[0, 130], [1, 60], [2, 44]]) if (this.tiles[z].size > max) for (const t of [...this.tiles[z].values()].filter((t) => t.hh && !shown[z].has(t) && now - t.used > 8000).sort((a, b) => a.used - b.used).slice(0, this.tiles[z].size - max)) this.drop(z, t);
    this.pickLifts(now, d, around);
  }

  // ---------- lifts and pistes ----------
  /** nearby: everything built; further away: lines, by the squares of the medium tiles */
  pickLifts(now, d, around) {
    const N = d < 13500 ? around(2, d * .75 + 2500, (i, j) => this.has(2, i, j)).slice(0, 20) : [], F = d < 110000 ? around(1, d * .75 + 14000, (i, j) => this.slopes(i, j)).slice(0, 26) : [], on = new Set(), onF = new Set();
    for (const [, i, j] of N) { const k = KEY(i, j), c = this.near.get(k); if (c) { c.used = now; on.add(c); } else if (!this.making) this.makeNear(k, i, j, now); }
    for (const [, i, j] of F) { const k = KEY(i, j), c = this.far.get(k); if (c) { c.used = now; onF.add(c); } else if (!this.drawing) this.makeFar(k, i, j, now); }
    let turned = false; for (const c of this.near.values()) if (c.group.visible !== on.has(c)) { c.group.visible = on.has(c); turned = true; }
    for (const c of this.far.values()) {
      if (c.group.visible !== onF.has(c)) { c.group.visible = onF.has(c); this.dirty = 2; } if (!onF.has(c)) continue;
      const s = new Set(); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const q = this.near.get(KEY(c.i * 4 + y, c.j * 4 + x)); if (q && on.has(q)) s.add((3 - y) * 4 + x); }
      const k = [...s].join(); if (k !== c.hide) { c.hide = k; for (const m of c.lines) m.geometry.setIndex(segIndex(m.userData.m, m.userData.cells, s)); this.dirty = 2; }
    }
    const fk = [...onF].map((c) => c.i + "_" + c.j).join(); if (fk !== this.farOf) { this.farOf = fk; this.farLabels = [...onF].flatMap((c) => c.labels).sort((a, b) => b.w - a.w); }
    let painted = 0; for (const c of this.near.values()) { if (c.group.visible && !c.ptex && c.runs && painted++ < 1) this.paint(c); else if (!c.group.visible && c.ptex && now - c.used > 8000) this.unpaint(c); }
    if (turned) { const all = (k) => [...on].flatMap((c) => c[k]); this.lifts = all("lifts"); this.towers = all("towers"); this.halls = all("halls"); this.relabel(all("labels")); this.built = 0; this.dirty = 2; }
    for (const [m, most] of [[this.near, 34], [this.far, 44]]) if (m.size > most) for (const [k, c] of [...m].filter(([, c]) => !c.group.visible && now - c.used > 6000).sort((a, b) => a[1].used - b[1].used).slice(0, m.size - most)) { m.delete(k); this.forget(c); }
  }
  forget(c) { this.sc.forget(c); if (c.ptex) { c.ptex.dispose(); c.ptex = null; this.pisteOn(KEY(c.i, c.j)); } this.scene.remove(c.group); for (const l of c.lines) { l.geometry.dispose(); l.material.dispose(); this.lines.delete(l); } for (const l of c.labels || []) if (l.el) l.el.remove(); }
  slopes(i, j) { if (this.has(1, i, j)) return true; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (this.has(2, i * 4 + y, j * 4 + x)) return true; return false; }
  chunk(z, i, j) {
    const L = Ground.LV[z], c = { i, j, lat: (i + .5) * L.a, lon: (j + .5) * L.b, group: new T.Group(), lines: [], lifts: [], towers: [], halls: [], labels: [], places: [], hide: "", used: performance.now() }; c.P = Area.proj(c.lat, c.lon); c.box = [i * L.a, j * L.b, (i + 1) * L.a, (j + 1) * L.b];
    c.h = (x, y) => { const p = c.P.ll(x, y), g = this.ground(p[0], p[1], z); return g == null ? 0 : g; }; c.group.visible = false; this.place(c); this.scene.add(c.group); return c;
  }
  line(c, strips, o) { const m = lineMesh(strips, o); c.group.add(m); c.lines.push(m); this.lines.add(m); return m; }
  /**
   * lays a line on the ground with a point at least every `every` metres: a list of strips. With cut only the stretches inside that box of
   * degrees, and for every piece of a strip (strip.cell) which of the tile's 4 x 4 parts it is in
   */
  drape(c, line, every, up, cut) {
    const s = Area.cum(line), L = s[s.length - 1], n = Math.max(1, Math.ceil(L / every)), out = []; let cur = null, was = null, q = 1;
    for (let i = 0; i <= n; i++) {
      const d = L * i / n; while (q < line.length - 1 && s[q] < d) q++; const l = s[q] - s[q - 1], f = l ? Math.max(0, Math.min(1, (d - s[q - 1]) / l)) : 0, x = line[q - 1][0] + (line[q][0] - line[q - 1][0]) * f, y = line[q - 1][1] + (line[q][1] - line[q - 1][1]) * f, p = [x, c.h(x, y) + up, -y];
      const g = cut && c.P.ll(x, y);
      if (!cut || (g[0] >= cut[0] && g[0] < cut[2] && g[1] >= cut[1] && g[1] < cut[3])) {
        if (!cur) { out.push(cur = []); cur.cell = []; if (was) cur.push(was); }
        if (cut && cur.length) cur.cell.push(Math.min(3, (cut[2] - g[0]) / (cut[2] - cut[0]) * 4 | 0) * 4 + Math.min(3, (g[1] - cut[1]) / (cut[3] - cut[1]) * 4 | 0)); cur.push(p);
      } else cur = null;
      was = p;
    }
    return out.filter((r) => r.length > 1);
  }
  black(d) { return d === "advanced" || d === "expert" || d === "extreme"; }
  runHex(d) { return rgb(this.C.runs[d] != null ? this.C.runs[d] : this.C.runs[""]); }
  async makeNear(k, i, j, now) {
    if (now - (this.failed.get("n" + k) || -1e9) < 6000) return; this.making = true; let c = null;
    try {
      const L = Ground.LV[2], box = [i * L.a, j * L.b, (i + 1) * L.a, (j + 1) * L.b], wide = [box[0] - .001, box[1] - .0015, box[2] + .001, box[3] + .0015], all = await this.o.pieces(Area.pieceNames(...wide)), got = Area.within(all, box);
      // a lift belongs to the tile its middle is in
      const mine = got.lifts.filter((l) => { const x = (l.b[0] + l.b[2]) / 2, y = (l.b[1] + l.b[3]) / 2; return x >= box[0] && x < box[2] && y >= box[1] && y < box[3]; });
      // the ground under all of it has to be here first
      const need = new Map([[k, [i, j]]]); for (const l of mine) for (let a = Math.floor(l.b[0] / L.a); a <= Math.floor(l.b[2] / L.a); a++) for (let b = Math.floor(l.b[1] / L.b); b <= Math.floor(l.b[3] / L.b); b++) if (this.has(2, a, b)) need.set(KEY(a, b), [a, b]);
      await Promise.all([...need.values()].map(([a, b]) => this.load(2, a, b)));
      c = this.chunk(2, i, j); const pts = (g) => g.map((p) => c.P.xy(p[0], p[1]));
      { const w = Area.within(all, wide); c.runs = w.runs; c.parks = w.parks; } this.paint(c);
      this.buildLifts(c, mine.map((l) => Area.lift(l, pts(l.g), pts(l.y), c.h)).filter(Boolean)); this.labelsOf(c, got, pts);
      this.near.set(k, c); this.pisteOn(k); this.fade(); this.picked = 0;
    } catch (e) { if (c) this.forget(c); this.failed.set("n" + k, performance.now()); if (e instanceof TypeError && !/fetch/i.test(e.message)) console.warn("lifts", e); }
    this.making = false;
  }
  async makeFar(k, i, j, now) {
    if (now - (this.failed.get("f" + k) || -1e9) < 6000) return; this.drawing = true; let c = null;
    try {
      const L = Ground.LV[1], box = [i * L.a, j * L.b, (i + 1) * L.a, (j + 1) * L.b], z = this.has(1, i, j) ? 1 : 0, got = Area.within(await this.o.pieces(Area.pieceNames(...box)), box);
      await this.load(z, z ? i : Math.floor(i / 4), z ? j : Math.floor(j / 4));
      c = this.chunk(1, i, j); const pts = (g) => g.map((p) => c.P.xy(p[0], p[1])), runs = [], lifts = [], blacks = [];
      for (const r of got.runs) if (!r.area) { const col = this.runHex(r.diff); for (const p of this.drape(c, pts(r.g), 130, 5, box)) (this.black(r.diff) ? blacks : runs).push({ p, cell: p.cell, col: () => col }); }
      for (const l of got.lifts) if (l.type !== "magic_carpet") { const col = rgb(this.C.lift); for (const p of this.drape(c, pts(l.g), 220, 14, box)) lifts.push({ p, cell: p.cell, col: () => col }); }
      if (runs.length) this.line(c, runs, { px: 2.6, world: 9, order: 2, run: true, pull: 60, far: true, ring: .62, ringC: this.light ? this.C.edge : [.09, .095, .105] }); if (blacks.length) this.line(c, blacks, { px: 2.6, world: 10, order: 2, run: true, pull: 60, far: true, ring: .6, ringC: this.C.edge }); if (lifts.length) { this.line(c, lifts, { px: 1.2, world: 2, order: 3, pull: 70, far: true, only: "3d" }); const ink = rgb(this.map2().lift); this.line(c, lifts.map((q) => ({ p: q.p, cell: q.cell, col: () => ink })), { px: 1.6, world: 3, order: 3, pull: 70, far: true, only: "flat" }); }
      this.sights(c, got.sights, true); this.far.set(k, c); this.fade(); this.picked = 0;
    } catch (e) { if (c) this.forget(c); this.failed.set("f" + k, performance.now()); if (e instanceof TypeError && !/fetch/i.test(e.message)) console.warn("lines", e); }
    this.drawing = false;
  }
  /** with a day's track on the map the pistes step back */
  fade() { for (const k of this.near.keys()) this.pisteOn(k); for (const m of this.lines) if (m.userData.line.run) { m.material.uniforms.fade.value = this.track ? .6 : 0; m.material.uniforms.paper.value.setRGB(...this.C.lit.map((v, i) => v * .7 + this.C.dark[i] * .3)); } }
  /** lifts, built by themselves: stations, pylons, cables; c: the chunk they belong to */
  buildLifts(c, list) {
    const C = this.C, strips = [], rails = [], towers = [], halls = []; c.lifts = [];
    for (const L of list) {
      const k = LOOK[L.type] || LOOK.chair_lift, s = Area.cum(L.line), len = s[s.length - 1], pt = (d) => Area.along(L.line, s, d);
      const dir = (d) => { const a = pt(Math.max(0, d - 6)), b = pt(Math.min(len, d + 6)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
      const o = { id: L.id, L, k, s, len, path: null, hex: C.lift }, cable = rgb(o.hex);
      if (!k.up) {                                                              // on the ground: carpets and funiculars
        const p = this.drape(c, L.line, 15, 3)[0]; rails.push({ p, col: () => cable });
        if (L.type === "funicular") { o.path = { d: p.map((_, i) => len * i / (p.length - 1)), g: p, up: p.map(() => 4), low: p.map(() => 3) }; o.cars = 2; }
      } else {
        // pylons: the surveyed ones where the map knows them, else spread evenly; more wherever the cable would touch the ground
        const top = k.up, end = Math.min(top, 5 * k.hall), sagOf = (l) => k.sag * l * (l / 1000 + .6);
        let m = [0].concat(L.pylons.length >= 2 || (L.pylons.length && L.type === "cable_car") ? L.pylons : Array.from({ length: Math.max(0, Math.round(len / k.span) - 1) }, (_, i, n = Math.round(len / k.span)) => len * (i + 1) / n)).concat(len);
        m = m.filter((d, i) => !i || d - m[i - 1] > 12 || i === m.length - 1);
        const g = new Map(), high = (d) => { if (!g.has(d)) g.set(d, c.h(...pt(d))); return g.get(d) + (d === 0 || d === len ? end : top); };
        for (let round = 0; round < 7; round++) {
          const more = [];
          for (let i = 1; i < m.length; i++) {
            const a = m[i - 1], b = m[i], l = b - a, sag = sagOf(l); let worst = 0, wd = 0;
            for (let e = 1; e < 12; e++) { const f = e / 12, d = a + l * f, y = c.h(...pt(d)) + Math.min(4.5, top * .5) - (high(a) + (high(b) - high(a)) * f - 4 * sag * f * (1 - f)); if (y > worst) { worst = y; wd = d; } }
            if (worst > 0 && l > 50) more.push(Math.max(a + 25, Math.min(b - 25, wd)));
          }
          if (!more.length) break; m = m.concat(more).sort((a, b) => a - b);
        }
        const d = [], gr = [], up = [], low = [];
        for (let i = 1; i < m.length; i++) {
          const a = m[i - 1], b = m[i], l = b - a, sag = sagOf(l), n = Math.max(4, Math.min(16, Math.round(l / 22)));
          for (let e = i === 1 ? 0 : 1; e <= n; e++) { const f = e / n, at = a + l * f, p = pt(at), y0 = g.get(a) + (g.get(b) - g.get(a)) * f; d.push(at); const y = y0 - 4 * sag * f * (1 - f); gr.push([p[0], y, -p[1]]); low.push(y - c.h(...p)); up.push((a ? top : end) * (1 - f) + (b < len ? top : end) * f); }
        }
        o.path = { d, g: gr, up, low };                                       // low: how high the line without its pylons' height is over the ground
        for (const w of [1, -1]) strips.push({ p: gr, off: gr.map((_, i) => { const r = dir(d[i]); return [r[1] * k.half * w, up[i], r[0] * k.half * w]; }), col: () => cable });
        m.slice(1, -1).forEach((at, i) => { const p = pt(at), r = dir(at); towers.push({ i, x: p[0], y: g.get(at), z: -p[1], rot: Math.atan2(r[1], r[0]), up: top, half: k.half, span: len / m.length }); });
        o.cars = k.gap ? 0 : 2;
      }
      if (L.type !== "magic_carpet" && L.type !== "rope_tow") for (const e of [0, len]) { const p = pt(e), r = dir(e), kind = k === LOOK.drag_lift ? "drag" : L.type === "chair_lift" ? "chair" : "cabin"; halls.push({ x: p[0], y: c.h(...p), z: -p[1], rot: Math.atan2(r[1], r[0]) + (e ? Math.PI : 0), kind, z0: k.hall }); }
      o.mid = pt(len * .5); o.phase = (L.id % 997) / 997 * 300; o.c = c; c.lifts.push(o);
    }
    if (rails.length) this.line(c, rails, { px: 1.6, world: 3, alpha: .9, bias: .0004, order: 3, only: "3d" });
    if (strips.length) this.line(c, strips, { px: 1.1, world: .2, alpha: .85, bias: .0002, order: 3, cable: true, only: "3d" });
    const flat = this.flatLifts(c, list.filter((L) => L.type !== "magic_carpet")); if (flat.length) this.line(c, flat, { px: 1.6, world: 4, bias: .0005, order: 4, only: "flat" });
    for (const t of towers) t.c = c; for (const t of halls) t.c = c; c.towers = towers; c.halls = halls;
  }
  /** the 2D map's lifts: straight dark lines, with a short bar across at each end */
  flatLifts(c, list) {
    const col = rgb(this.map2().lift), out = [];
    for (const L of list) {
      const p = this.drape(c, L.line, 40, 3)[0]; if (!p) continue; out.push({ p, col: () => col });
      for (const [a, b] of [[L.line[0], L.line[1]], [L.line[L.line.length - 1], L.line[L.line.length - 2]]]) { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * 11, ny = dx / l * 11, y = c.h(a[0], a[1]) + 3; out.push({ p: [[a[0] + nx, y, -(a[1] + ny)], [a[0] - nx, y, -(a[1] - ny)]], col: () => col }); }
    }
    return out;
  }
  /** all pylons, stations and cabins nearby: of each a detailed mesh for what is close to the middle of the picture and a plain one for the rest */
  makeCarriers() {
    const C = this.C, mat = new T.MeshLambertMaterial({ vertexColors: true }), inst = (g, n) => { const m = new T.InstancedMesh(g, mat, n); m.frustumCulled = false; m.count = 0; this.scene.add(m); return m; }, two = (g, n) => [inst(g[0], Math.min(n, 700)), inst(g[1], n)];
    const py = Huts.pylons(merge, C), st = Huts.stations(merge, C), car = Huts.carriers(merge, C), each = (o, n) => Object.fromEntries(Object.entries(o).map(([k, g]) => [k, two(g, n)]));
    this.towers = []; this.halls = []; this.merge = merge; this.key = KEY; this.built = 0; this.mTower = two(py.mast, 5000); this.mArm = two(py.head, 5000); this.mHalls = each(st, 900); this.mCars = each(car, 2600);
    for (const m of Object.values(this.mCars).flat()) m.setColorAt(0, new T.Color(1, 1, 1));
  }
  carrying() { return [this.mTower, this.mArm, ...Object.values(this.mHalls), ...Object.values(this.mCars)].flat(); }
  /** is this place near enough for the detailed shapes? */
  close(x, z) { return this.at.dist < 1500 && Math.hypot(x - this.at.x, z + this.at.y) < 350 + this.at.dist * .5; }
  /** lifts keep a readable size from far away: everything on the cable grows with the distance */
  placeLifts(s) {
    const m = new T.Matrix4(), e = new T.Euler(), q = new T.Quaternion(), p = new T.Vector3(), z = new T.Vector3(), all = [...this.mTower, ...this.mArm, ...Object.values(this.mHalls).flat()]; for (const a of all) a.count = 0;
    const put = (pair, t, y, sx, sy, sz) => { const x = t.c.ox + t.x * t.c.sx, Z = t.c.oz + t.z, near = pair[0], M = near.count < near.instanceMatrix.count && this.close(x, Z) ? near : pair[1]; if (M.count < M.instanceMatrix.count) M.setMatrixAt(M.count++, m.compose(p.set(x, y, Z), q.setFromEuler(e.set(0, t.rot, 0)), z.set(sx, sy, sz))); };
    // does the real building stand here? Each place is compared with a piece's buildings only once; stations also look across the border into the next piece
    const near = [...new Set(this.halls.map((t) => t.c))], over = (t, c, room) => {
      const B = (c.scn || 0).boxes; if (!B) return false; const seen = t.seen || (t.seen = new WeakMap());
      if (!seen.has(B)) { const x = (t.c.ox + t.x * t.c.sx - c.ox) / c.sx, y = c.oz - t.c.oz - t.z; seen.set(B, B.some((b) => b[2] > 6 && Huts.inBox(b, x, y, b[2] > 14 ? room * 2 - 1 : room))); } return seen.get(B);
    };
    for (const t of this.towers) { const [n, go] = THIN(58 * s / t.span); if (over(t, t.c, 1) || t.i % n) continue; const w = s * 1.2 * (t.i % (n * 2) ? go : 1); put(this.mTower, t, t.y - 2, w, t.up * s + 2, w); put(this.mArm, t, t.y + t.up * s, w, w, t.half * s * (w / s / 1.2)); }
    for (const t of this.halls) { if (near.some((c) => over(t, c, 5 * t.z0))) continue; const k = t.z0 * s; put(this.mHalls[t.kind], t, t.y - .2 * k, k, k, k); }
    for (const a of all) a.instanceMatrix.needsUpdate = true; this.placed = { x: this.at.x, y: this.at.y, d: this.at.dist };
  }
  placeCars(s) {
    const m = new T.Matrix4(), e = new T.Euler(), q = new T.Quaternion(), p = new T.Vector3(), z = new T.Vector3(), tint = new T.Color(), reach = this.at.dist * 1.3 + 3000;
    const cars = Object.values(this.mCars).flat(), had = cars.map((c) => c.count); for (const c of cars) c.count = 0;
    for (const o of this.lifts) {
      const C = o.c; if (!o.path || !o.k.car || Math.hypot(C.ox + o.mid[0] - this.at.x, C.oz - o.mid[1] + this.at.y) > reach) continue;
      const { d, g, up, low } = o.path, kind = o.k.car, pair = this.mCars[kind], size = o.k.size * (kind === "cabin" && o.L.seats >= 16 ? 1.3 : 1), c0 = tint.setHex(o.hex), wide = kind === "chair" ? Math.max(.6, Math.min((o.k.half - .95) / (1.27 * size), (o.L.seats || 4) / 4)) : 1, ground = o.L.type === "funicular";
      const one = (at, w, back, part = 1) => {
        let i = 1, b = d.length - 1; while (i < b) { const c = (i + b) >> 1; if (d[c] < at) i = c + 1; else b = c; }
        const f = (at - d[i - 1]) / (d[i] - d[i - 1] || 1), A = g[i - 1], B = g[i], dx = B[0] - A[0], dz = B[2] - A[2], l = Math.hypot(dx, dz) || 1, h = (up[i - 1] + (up[i] - up[i - 1]) * f) * s, off = o.k.half ? o.k.half * w * s : 0;
        const k = s * size * part, over = low[i - 1] + (low[i] - low[i - 1]) * f + h, rise = Math.max(0, o.k.hang * k + .4 - over);          // never into the ground
        p.set(C.ox + (A[0] + dx * f - dz / l * off) * C.sx, A[1] + (B[1] - A[1]) * f + h + rise, C.oz + A[2] + dz * f + dx / l * off);
        const M = pair[0].count < pair[0].instanceMatrix.count && this.close(p.x, p.z) ? pair[0] : pair[1]; if (M.count >= M.instanceMatrix.count) return;
        M.setColorAt(M.count, c0); M.setMatrixAt(M.count++, m.compose(p, q.setFromEuler(e.set(0, Math.atan2(-dz, dx) + (back ? Math.PI : 0), 0)), z.set(k, k, k * wide)));
      };
      const go = this.clock * o.k.v;
      if (o.cars) { const c = (go / o.len + o.phase) % 2, u = c < 1 ? c : 2 - c, ease = u * u * (3 - 2 * u); one(ease * o.len, 1, false); one((1 - ease) * o.len, ground ? 1 : -1, true); }
      else { const n = Math.max(1, Math.floor(o.len / o.k.gap)), [every, small] = THIN(30 * s / o.k.gap), step = o.len / n * every, ph = go + o.phase, odd = Math.floor(ph / step) % 2, c = Math.max(1, Math.ceil(o.len / step - .001)), last = o.len; for (let i = 0; i < c; i++) { const at = i * step + ph % step, part = (i + odd) % 2 ? small : 1; if (at > last) continue; one(at, 1, false, part); one(last - at, -1, true, part); } }
    }
    cars.forEach((c, i) => { if (!c.count && !had[i]) return; c.instanceMatrix.needsUpdate = true; c.instanceColor.needsUpdate = true; });
  }

  // ---------- the day's track and the position ----------
  /** day: Analyze.day()'s result (or null); its metres are around day.D.P */
  async setTrack(day) {
    const id = this.trackId = (this.trackId || 0) + 1, clear = () => { if (this.track) { this.forget(this.track); this.track = null; } };
    const out = !!(day && day.D.n && !Area.europe(day.D.P.lat0, day.D.P.lon0)); if (out !== !!this.out) { this.out = out; if (out) { this.home = this.view(); this.index = null; await this.start(); } else if (!this.look(this.home)) this.go({ lat: 46.6, lon: 10.4, dist: 1e6 }, true); }
    if (!day || !day.D.n) { clear(); this.day = null; this.upto = null; this.fade(); this.dirty = 2; return; }
    this.day = day; const D = day.D, [c0, c1] = this.C.track.map(rgb), ride = rgb(this.C.ride), top = Math.max(8, day.stats.max), ski = [], up = [], P = D.P, kind = new Uint8Array(D.n); for (const s of day.segs) kind.fill(s.type === "lift" ? 1 : s.type === "run" ? 2 : 3, s.a, s.b + 1);
    if (!this.index) await this.start(); const L = Ground.LV[2], need = new Map(); for (let i = 0; i < D.n; i += 5) if (kind[i] === 1 || kind[i] === 2) { const p = P.ll(D.x[i], D.y[i]), a = Math.floor(p[0] / L.a), b = Math.floor(p[1] / L.b); if (this.has(2, a, b)) need.set(KEY(a, b), [a, b]); }
    await Promise.all([...need.values()].slice(0, 60).map(([a, b]) => this.load(2, a, b).catch(() => {}))); if (id !== this.trackId) return; clear();
    const t = { lat: P.lat0, lon: P.lon0, group: new T.Group(), lines: [] }, h = (i) => { const p = P.ll(D.x[i], D.y[i]), g = this.ground(p[0], p[1]); return (g == null ? D.h[i] : g) + 3; }; let cur = null, was = -1;
    for (let i = 0; i < D.n; i++) {
      const k = kind[i]; if (k === 3) { cur = null; was = -1; continue; }
      if (k !== was || (i && D.t[i] - D.t[i - 1] > 60 && k !== 1)) { const prev = cur && cur.p[cur.p.length - 1], pv = cur && cur.at[cur.at.length - 1]; cur = { p: prev && k !== was ? [prev] : [], at: prev && k !== was ? [pv] : [], c: prev && k !== was ? [k === 2 ? c0 : ride] : [] }; const q = cur; cur.col = (j) => q.c[j]; (k === 2 ? ski : up).push(cur); was = k; }
      else if (i < D.n - 1 && cur.p.length && Math.hypot(D.x[i] - cur.lx, D.y[i] - cur.ly) < 4) continue;
      const f = Math.min(1, D.v[i] / top); cur.p.push([D.x[i], h(i), -D.y[i]]); cur.lx = D.x[i]; cur.ly = D.y[i]; cur.at.push(i); cur.c.push(k === 2 ? c0.map((v, j) => v + (c1[j] - v) * f) : ride);
    }
    this.scene.add(t.group); const good = (l) => l.filter((s) => s.p.length > 1); this.track = this.place(t);
    if (good(up).length) this.line(t, good(up), { px: 1.6, world: 2, bias: .0006, order: 5, pull: 8 }); if (good(ski).length) this.line(t, good(ski), { px: 4.4, world: 7, bias: .0007, order: 6, pull: 10, ring: .3, ringC: this.C.edge });
    this.until(this.upto); this.fade(); this.dirty = 2;
  }
  /** the way somewhere: [[lat, lon, kind]…] (kind: run, lift, walk, car, bus); null takes it away */
  setRoute(pts) {
    if (this.route) { this.forget(this.route); this.route = null; } this.dirty = 2; if (!pts || pts.length < 2) return;
    const m = pts[pts.length >> 1], P = Area.proj(m[0], m[1]), t = { lat: m[0], lon: m[1], group: new T.Group(), lines: [], what: pts, gen: this.gen, at: performance.now() }, col = rgb(this.C.route), strips = [];
    const hy = (lat, lon) => { const g = this.ground(lat, lon); return g == null ? this.wh(lat, lon) : g; }; let cur = null, kind = null;
    for (let i = 0; i < pts.length; i++) {
      const [lat, lon, k] = pts[i], p = P.xy(lat, lon), q = i ? P.xy(pts[i - 1][0], pts[i - 1][1]) : p, n = i ? Math.max(1, Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / (k === "car" || k === "bus" ? 300 : 25))) : 1, up = k === "lift" ? 10 : 4;
      if (!cur || (k === "lift") !== (kind === "lift")) { const last = cur && cur.p[cur.p.length - 1]; cur = { p: last ? [last] : [], col: () => col }; strips.push(cur); kind = k; }
      for (let s = i ? 1 : 0; s <= n; s++) { const x = q[0] + (p[0] - q[0]) * s / n, y = q[1] + (p[1] - q[1]) * s / n, g = P.ll(x, y), h = k === "lift" ? (hy(...P.ll(...q)) * (1 - s / n) + hy(lat, lon) * s / n) : hy(g[0], g[1]); cur.p.push([x, h + up, -y]); }
    }
    this.scene.add(t.group); this.route = this.place(t); this.line(t, strips.filter((s) => s.p.length > 1), { px: 5, world: 14, bias: .0009, order: 7, pull: 14, ring: .5, ringC: this.C.edge }); this.fade(); this.dirty = 2;
  }
  /** the known tours: their names where they start */
  setTours(list) { for (const l of this.tours || []) if (l.el) l.el.remove(); this.tours = list.map((t) => ({ t: t.name, c: "tr", cat: "tour", tour: t.id, hex: t.colour, lat: t.at[0], lon: t.at[1], up: 30, w: 90 })); this.laid = 0; }
  /** draws a tour on the ground (Places.tour()), or takes it away; drawn again when finer ground has come */
  setTour(t) {
    if (this.tour) { this.forget(this.tour); this.tour = null; } this.dirty = 2; if (!t) return; const P = Area.proj((t.box[0] + t.box[2]) / 2, (t.box[1] + t.box[3]) / 2), g = { lat: P.lat0, lon: P.lon0, group: new T.Group(), lines: [], what: t, gen: this.gen }, col = rgb(t.colour);
    const strips = t.lines.map((l) => { const p = []; l.forEach((q, i) => { const b = P.xy(q[0], q[1]), a = i ? P.xy(l[i - 1][0], l[i - 1][1]) : b, n = i ? Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 40)) : 1; for (let s = i ? 1 : 0; s <= n; s++) { const x = a[0] + (b[0] - a[0]) * s / n, y = a[1] + (b[1] - a[1]) * s / n, e = P.ll(x, y), h = this.ground(e[0], e[1]); p.push([x, (h == null ? this.wh(e[0], e[1]) : h) + 5, -y]); } }); return { p, col: () => col }; }).filter((s) => s.p.length > 1);
    this.scene.add(g.group); this.tour = this.place(g); this.line(g, strips, { px: 5, world: 16, bias: .0008, order: 6, pull: 16, ring: .55, ringC: this.C.edge });
  }
  /** shows all of a route */
  /** shows the whole way, in the part of the screen above what covers its bottom (low: how much of it, 0 to .6) */
  frameRoute(pts, low = 0) {
    const P = Area.proj(pts[0][0], pts[0][1]), q = pts.map((p) => P.xy(p[0], p[1])), b = Area.bounds(q), f = Math.min(.6, Math.max(0, low)), tilt = 52, t = Math.tan(this.cam.fov / 2 * RAD);
    const dist = Math.max(1800, (b[2] - b[0]) * .7 / t / Math.min(1, this.cam.aspect), (b[3] - b[1]) * 1.3 * .7 / t / (1 - f)), az = this.to.az * RAD, off = f * dist * t / Math.sin(tilt * RAD);   // looked at nearer the camera, so the way shows higher up
    const c = P.ll((b[0] + b[2]) / 2 - Math.sin(az) * off, (b[1] + b[3]) / 2 - Math.cos(az) * off);
    this.go({ lat: c[0], lon: c[1], dist, tilt });
  }
  /** draws the track only up to the i-th position (the replay) */
  until(i) { this.upto = i; for (const m of this.track ? this.track.lines : []) m.material.uniforms.until.value = i == null ? 1e12 : i; this.dirty = 2; }
  frameTrack(now) {
    const D = this.day && this.day.D; if (!D) return; const b = [Infinity, Infinity, -Infinity, -Infinity], add = (i) => { b[0] = Math.min(b[0], D.x[i]); b[1] = Math.min(b[1], D.y[i]); b[2] = Math.max(b[2], D.x[i]); b[3] = Math.max(b[3], D.y[i]); };
    // the skiing itself, not the way home
    for (const s of this.day.segs) if (s.type === "run" || s.type === "lift") for (let i = s.a; i <= s.b; i += 3) add(i); if (b[2] < b[0]) for (let i = 0; i < D.n; i++) add(i);
    const p = D.P.ll((b[0] + b[2]) / 2, (b[1] + b[3]) / 2); this.go({ lat: p[0], lon: p[1], dist: Math.max(1200, Math.max(b[2] - b[0], b[3] - b[1]) * .62 / Math.tan(this.cam.fov / 2 * RAD) / Math.min(1, this.cam.aspect)), tilt: 50 }, now);
  }
  makePuck() {
    const g = new T.Group(), c = this.light ? 0xffffff : 0x000000;
    const disc = (r, hex, o, n) => { const m = new T.Mesh(new T.CircleGeometry(r, 40), new T.MeshBasicMaterial({ color: hex, transparent: true, opacity: o, depthTest: false, depthWrite: false })); m.renderOrder = n; g.add(m); return m; };
    g.halo = disc(22, 0x0a84ff, .18, 20); disc(10.5, c, 1, 21); disc(7.5, 0x0a84ff, 1, 22); g.visible = false; return g;
  }
  setMe(lat, lon) { if (lat == null) { this.puck.visible = false; this.me = null; } else { this.me = [lat, lon]; this.puck.visible = true; } this.dirty = 2; }

  // ---------- names ----------
  labelsOf(c, got, pts) {
    for (const o of c.lifts) { const r = o.L.line; o.L.rise = Math.round(c.h(...r[r.length - 1]) - c.h(...r[0])); if (o.L.name) c.labels.push({ t: o.L.name, c: "lf", cat: "lift", hex: o.hex, ch: c, x0: o.mid[0], y0: o.mid[1], g: c.h(...o.mid), up: 12, w: 44 + Math.min(40, o.len / 60), near: 8000 }); }
    const near = got.places.length ? [...got.lifts, ...got.runs].map((l) => { const p = pts(l.g); return [p, Area.cum(p), Area.bounds(p, 160)]; }) : [];
    for (const f of got.places) {
      const p = pts(f.g), m = p.reduce((a, q) => [a[0] + q[0] / p.length, a[1] + q[1] / p.length], [0, 0]), l = c.P.ll(...m); if (l[0] < c.box[0] || l[0] >= c.box[2] || l[1] < c.box[1] || l[1] >= c.box[3]) continue;
      const q = { id: f.id, name: f.name, kind: f.kind, info: f.info, line: p.length > 2 ? p : null, x0: m[0], y0: m[1], g: c.h(...m), slope: near.some(([g, s, b]) => m[0] > b[0] && m[1] > b[1] && m[0] < b[2] && m[1] < b[3] && Area.near(g, s, m[0], m[1])[0] < 140) };
      c.places.push(q); c.labels.push({ t: q.name, c: "fd", cat: "food", place: q, ch: c, x0: q.x0, y0: q.y0, g: q.g, up: 5, w: q.slope ? 50 : 8, near: q.slope ? 5200 : 2200, nearF: q.slope ? 9000 : 4500 });
    }
    this.sights(c, got.sights, false); this.numbers(c, got, pts);
    const here = (x, y) => { const g = c.P.ll(x, y); return g[0] >= c.box[0] && g[0] < c.box[2] && g[1] >= c.box[1] && g[1] < c.box[3]; }, had = new Set();
    for (const k of got.parks) { const p = pts(k.g), b = Area.bounds(p), s = Area.cum(p), m = k.area ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : Area.along(p, s, s[s.length - 1] / 2); if (here(...m)) c.labels.push({ t: k.name || "Snow park", c: "pk", cat: "park", park: k, ch: c, x0: m[0], y0: m[1], g: c.h(...m), up: 4, w: 60, near: 5200, nearF: 9000 }); }
    for (const r of got.runs) if (!r.area && Area.race(r) && !had.has(Area.race(r))) { const p = pts(r.g), s = Area.cum(p), L = s[s.length - 1], m = Area.along(p, s, L * .3); if (L < 150 || !here(...m)) continue; had.add(Area.race(r)); c.labels.push({ t: Area.race(r), c: "rc", cat: "race", run: r, ch: c, x0: m[0], y0: m[1], g: c.h(...m), up: 4, w: 58, near: 5200, nearF: 9000 }); }
  }
  /** peaks, viewpoints, sights and villages; far: only what matters from further away */
  sights(c, list, far) {
    for (const s of list) {
      if (s.lat < c.box[0] || s.lat >= c.box[2] || s.lon < c.box[1] || s.lon >= c.box[3]) continue; const k = Places.weight(s); if (far && k < 1.9) continue; const p = c.P.xy(s.lat, s.lon), near = far ? Math.min(120000, 13500 + (k - 1.7) * 42000) : Math.min(13500, 2300 + k * 4200);
      c.labels.push(Object.assign(Places.label(s), { sight: s, ch: c, x0: p[0], y0: p[1], g: c.h(p[0], p[1]), up: far ? 0 : 4, w: 34 + k * (Places.group(s.kind) === "village" ? 24 : 17), near, nearF: near * 1.2 }));
    }
  }
  /** the piste numbers, in 2D and 3D: one for each number in a chunk, in the middle of its longest piece */
  numbers(c, got, pts) {
    const best = new Map();
    for (const r of got.runs) {
      if (r.area) continue; const t = r.ref || (/^\d{1,3}[a-z]?$/i.test(r.name || "") ? r.name : ""); if (!t || t.length > 4) continue;
      const p = pts(r.g), s = Area.cum(p), L = s[s.length - 1], k = t + "/" + r.diff; if (L < 120 || (best.get(k) || { L: 0 }).L >= L) continue;
      const m = Area.along(p, s, L / 2), g = c.P.ll(...m); if (g[0] < c.box[0] || g[0] >= c.box[2] || g[1] < c.box[1] || g[1] >= c.box[3]) continue;
      best.set(k, { L, l: { t, run: r, c: "pn " + (this.black(r.diff) ? "advanced" : r.diff || "intermediate"), cat: "number", ch: c, x0: m[0], y0: m[1], g: c.h(...m), up: 3, w: 90, near: 7000, nearF: 13500, sign: true } });
    }
    for (const b of best.values()) c.labels.push(b.l);
  }
  relabel(list) { const had = new Set(list); for (const l of this.labels) if (!had.has(l) && l.el) { l.el.remove(); l.el = null; l.on = false; } this.labels = list.sort((a, b) => b.w - a.w); this.laid = 0; }
  /** where a label is in the world */
  spot(l, v) { if (l.ch) return v.set(l.ch.ox + l.x0 * l.ch.sx, l.g + (l.roof ? l.roof + 2 : l.up * this.s), l.ch.oz - l.y0); const p = this.P.xy(l.lat, l.lon); return bent(v.set(p[0], this.h(...p) + l.up, -p[1])); }
  /** where buttons and cards lie over the map: [left, top, right, bottom] on it */
  covers() {
    const st = this.cv.parentElement, o = st.getBoundingClientRect(), out = [];
    for (const box of st.parentElement ? st.parentElement.children : []) if (box !== st) for (const e of box.children) { const r = e.getBoundingClientRect(); if (r.width && r.height) out.push([r.left - o.left - 4, r.top - o.top - 4, r.right - o.left + 4, r.bottom - o.top + 4]); }
    return out;
  }
  layLabels() {
    const d = this.at.dist, done = this.covers(), v = new T.Vector3(), q = new T.Vector3(), cam = this.cam, eye = cam.position, max = this.flat ? (d > 7000 ? 26 : 34) : d > 14000 ? 15 : d > 7000 ? 16 : 24, c = this.P.ll(this.at.x, this.at.y), r = (d * 1.4 + 9000) / KY; let n = 0;
    // from far away the ski areas, the big ones first; a wide region's name only while it fits on the screen
    const land = d > 130000 ? this.over.filter((l) => d >= l.from && d <= l.to && Math.abs(l.lat - c[0]) < r * 1.5 && Math.abs(l.lon - c[1]) < r * 2.6) : [], areas = d > 6500 && d < 2.4e6 ? this.names.filter((l) => Math.abs(l.lat - c[0]) < r && Math.abs(l.lon - c[1]) < r * 1.6 && l.wide < d * 1.2 && (d > 250000 || d < 25000 + l.w * 4500)) : [], tours = d < 140000 && d > 5000 ? (this.tours || []).filter((l) => Math.abs(l.lat - c[0]) < r && Math.abs(l.lon - c[1]) < r * 1.6) : [], rows = (d > 13500 ? land.filter((l) => l.c === "rg").concat(areas.slice(0, d > 700000 ? 9 : 400), d < 130000 ? this.farLabels || [] : [], tours, land.filter((l) => l.c === "tw")) : tours.concat(this.labels, areas.slice(0, 5))).filter((l) => !l.cat || !this.hide || !this.hide.has(l.cat)), now = new Set(rows);
    for (const l of this.up || []) if (!now.has(l) && l.el) { l.on = false; l.el.classList.remove("on"); }
    for (const l of rows) {
      let show = n < max && (!l.near || d < (this.flat && l.nearF || l.near));
      if (show) {
        this.spot(l, v); const far = v.distanceTo(eye); q.copy(v).project(cam); const x = (q.x + 1) / 2 * this.W, y = (1 - q.y) / 2 * this.H;
        if (q.z > 1 || far > d * 3 + 30000 || y < 30 || Math.min(x, this.W - x) < Math.min(170, l.t.length * 6.4 + 26) / 2 - 14 || y > this.H - 30 || (!this.flat && d < 60000 && this.hides(eye, v))) show = false;
        else { const w = l.sign ? 24 + Math.max(0, l.t.length - 2) * 7 : Math.min(170, l.t.length * 6.4 + 26), b = l.sign ? [x - w / 2 - 3, y - 16, x + w / 2 + 3, y + 16] : [x - w / 2 - 4, y - 26, x + w / 2 + 4, y + 2]; if (done.some((e) => b[0] < e[2] && b[2] > e[0] && b[1] < e[3] && b[3] > e[1])) show = false; else { done.push(b); n++; } }
      }
      if (show && !l.el) { const e = document.createElement("div"); e.className = "lb " + l.c; e.textContent = l.t; if (l.hex != null) e.style.setProperty("--c", css(l.hex)); this.lb.append(e); l.el = e; }
      if (l.el) { l.el.classList.toggle("on", show); l.on = show; }
    }
    this.up = rows.filter((l) => l.on);
  }
  /** a dot at a place, while a finger is on a slope's side view; without a place it goes */
  mark(lat, lon) {
    if (lat == null) { if (this.dotAt) { this.dotAt.el.remove(); this.dotAt = null; } return; }
    if (!this.dotAt) { const el = document.createElement("div"); el.className = "lbdot"; this.lb.append(el); this.dotAt = { el, up: 4 }; } this.dotAt.lat = lat; this.dotAt.lon = lon; this.dirty = 2;
  }
  moveLabels() { const v = new T.Vector3(), cam = this.cam; if (this.dotAt) { this.spot(this.dotAt, v).project(cam); this.dotAt.el.style.transform = `translate(${((v.x + 1) / 2 * this.W).toFixed(1)}px,${((1 - v.y) / 2 * this.H).toFixed(1)}px) translate(-50%,-50%)`; } for (const l of this.up || []) if (l.on && l.el) { this.spot(l, v).project(cam); l.sx = (v.x + 1) / 2 * this.W; l.sy = (1 - v.y) / 2 * this.H; l.el.style.transform = `translate(${l.sx.toFixed(1)}px,${l.sy.toFixed(1)}px) translate(-50%,-100%)`; } }
  /** is the mountain in the way between the eye and a point? */
  hides(a, b) { for (let i = 4; i < 26; i++) { const f = i / 26 * .985, y = a.y + (b.y - a.y) * f; if (y < 4900 && this.h(a.x + (b.x - a.x) * f, -a.z - (b.z - a.z) * f) > y + 6 + this.at.dist * .004) return true; } return false; }

  // ---------- the camera ----------
  /** goes to a place: {lat, lon, dist, az, tilt}, each if wanted; now = without the flight */
  go(o, now) {
    const q = Object.assign({}, o); delete q.lat; delete q.lon;
    if (o.lat != null) { const p = this.P.xy(o.lat, o.lon); if (Math.hypot(p[0] - this.at.x, p[1] - this.at.y) > Math.max(60000, this.at.dist * 4)) now = true; [q.x, q.y] = p; }      // too far to fly: be there
    Object.assign(this.to, q); this.clamp(); if (now) { Object.assign(this.at, this.to); this.gy = null; const c = this.P.ll(this.at.x, this.at.y); this.anchor(c[0], c[1]); } this.slow = 1; this.dirty = 2; if (now) this.picked = 0;
  }
  /** what the camera looks at */
  where() { const t = this.to, p = this.P.ll(t.x, t.y); return { lat: p[0], lon: p[1], dist: t.dist, az: t.az, tilt: t.tilt }; }
  /** the view as text, to come back to it later */
  view() { const t = this.where(); return ["w", t.lat.toFixed(5), t.lon.toFixed(5), Math.round(t.dist), Math.round(t.az % 360), Math.round(t.tilt)].join(","); }
  look(v) { const q = String(v).split(","), n = q.slice(1).map(Number); if (q[0] !== "w" || n.length !== 5 || !n.every(Number.isFinite) || !Area.europe(n[0], n[1])) return false; this.go({ lat: n[0], lon: n[1], dist: n[2], az: n[3], tilt: n[4] }, true); return true; }
  /** furthest out: Europe from top to bottom */
  farthest() { return ALL; }
  clamp() {
    const t = this.to, s = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); }; t.dist = Math.max(220, Math.min(this.farthest(), t.dist));
    t.tilt = Math.max(t.dist > 60000 ? Math.min(88, Math.min(56, 12 + (t.dist - 60000) / 4000) + 10 * s(1.5e6, 4e6, t.dist)) : 12, Math.min(88, t.tilt));
    if (this.flat) { t.az = 0; t.tilt = 90; t.dist = Math.min(t.dist, 1600000); }
    if (!this.out) { const E = Area.EUROPE, [x0, y0] = this.P.xy(E[0], E[1]), [x1, y1] = this.P.xy(E[2], E[3]); t.x = Math.max(x0, Math.min(x1, t.x)); t.y = Math.max(y0, Math.min(y1, t.y)); }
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
  /** a tap: a ski area's name, or the lift or restaurant nearest to the finger */
  tap(e) {
    if (!this.onTap) return; const r = this.cv.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top, v = new T.Vector3(); let best = null, bd = 30;
    for (const l of this.up || []) if ((l.area || l.sight || l.tour) && l.on && Math.abs(l.sx - X) < Math.min(170, l.t.length * 6.4 + 26) / 2 + 6 && Y > l.sy - 34 && Y < l.sy + 12) return this.onTap(l.area ? { area: l.area } : l.tour ? { tour: l.tour } : { place: Object.assign({ sight: true }, l.sight), at: [l.sight.lat, l.sight.lon] });
    for (const l of this.up || []) if ((l.run || l.park) && l.on && Math.abs(l.sx - X) < (l.sign ? 18 : Math.min(170, l.t.length * 6.4 + 26) / 2 + 4) && Y > l.sy - (l.sign ? 20 : 30) && Y < l.sy + (l.sign ? 18 : 8)) return this.onTap(Object.assign(l.run ? { slope: l.run } : { park: l.park }, { at: l.ch.P.ll(l.x0, l.y0) }));
    const at = (c, x, h, y) => { v.set(c.ox + x * c.sx, h, c.oz - y).project(this.cam); return v.z < 1 ? [(v.x + 1) / 2 * this.W, (1 - v.y) / 2 * this.H] : null; };
    if (this.at.dist < 13500) for (const c of this.near.values()) if (c.group.visible) {
      for (const p of c.places) { if (!p.slope && this.at.dist > 2200) continue; const q = at(c, p.x0, p.g + 5, p.y0); if (q) { const d = Math.hypot(q[0] - X, q[1] - Y - 10); if (d < bd) { bd = d; best = { place: p, at: c.P.ll(p.x0, p.y0) }; } } }
      for (const o of c.lifts) { let a = null; for (let i = 0; i <= 12; i++) { const p = Area.along(o.L.line, o.s, o.len * i / 12), q = at(c, p[0], c.h(p[0], p[1]) + (o.k.up || 2) * this.s, p[1]); if (a && q) { const dx = q[0] - a[0], dy = q[1] - a[1], l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((X - a[0]) * dx + (Y - a[1]) * dy) / l)), d = Math.hypot(X - a[0] - t * dx, Y - a[1] - t * dy) + 4; if (d < bd) { bd = d; best = { lift: o.L, at: c.P.ll(...o.L.line[0]), top: c.P.ll(...o.L.line[o.L.line.length - 1]) }; } } a = q; } }
    }
    if (this.at.dist < 13500) {
      const had = new Set(), seen = (c, g) => { const p = c.P.xy(g[0], g[1]); return at(c, p[0], c.h(p[0], p[1]) + 3, p[1]); }; let flat = null;
      for (const c of this.near.values()) if (c.group.visible) for (const r of c.runs || []) {
        if (had.has(r.key)) continue; had.add(r.key); if (r.area) { const q = r.g.map((g) => seen(c, g)); if (r.name && q.every((p) => p) && Area.inside(q, X, Y)) flat = r; continue; }
        let a = null, from = null; for (const g of r.g) { const q = seen(c, g); if (a && q) { const dx = q[0] - a[0], dy = q[1] - a[1], l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((X - a[0]) * dx + (Y - a[1]) * dy) / l)), d = Math.hypot(X - a[0] - t * dx, Y - a[1] - t * dy) + 6; if (d < bd) { bd = d; best = { slope: r, at: [from[0] + (g[0] - from[0]) * t, from[1] + (g[1] - from[1]) * t] }; } } a = q; from = g; }
      }
      if (!best && flat) best = { slope: flat, at: flat.g[0] };
      if ((!best || best.slope) && !(this.hide && this.hide.has("park"))) for (const c of this.near.values()) if (c.group.visible) for (const k of c.parks || []) if (k.area) { const q = k.g.map((g) => seen(c, g)); if (q.every((p) => p) && Area.inside(q, X, Y)) best = { park: k, at: k.g[0] }; }
    }
    this.onTap(best);
  }
  // ---------- all of Europe ----------
  /** europe.png: its grey values here (for heights), its colours (painted by the worker) between the ski areas and from far away */
  async loadEurope() {
    try {
      const b = await (await fetch("europe.png")).blob(), im = await createImageBitmap(b, { colorSpaceConversion: "none", premultiplyAlpha: "none" }), cv = document.createElement("canvas"); cv.width = WW; cv.height = WH;
      const x = cv.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0); const px = x.getImageData(0, 0, WW, WH).data, v = new Uint8Array(WW * WH); for (let i = 0; i < v.length; i++) v[i] = px[i * 4]; im.close && im.close();
      this.wv = v; this.wtex = await this.painted(this.C); this.makeBase(); this.worldPaper(); this.dirty = 2;
    } catch (e) { console.log("europe.png: " + (e && e.message)); }
  }
  async painted(C) {
    const buf = this.wv.buffer.slice(0), got = await this.worker({ world: buf, W: WW, H: WH, C: { lit: C.lit, dark: C.dark, wood: C.wood, rock: C.rock, sea: C.sea } }, buf);
    const tex = new T.DataTexture(got.d, WW, WH, T.RGBAFormat); tex.magFilter = T.LinearFilter; tex.minFilter = T.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = this.fine; tex.needsUpdate = true; return tex;
  }
  /** europe.png in the 2D map's colours, painted the first time it is needed */
  async worldPaper() {
    const b = this.base; if (!b) return; const u = b.mesh.material.uniforms;
    if (this.flat && !this.wtexP && this.wv && !this.painting) { this.painting = true; try { this.wtexP = await this.painted(this.map2()); } catch {} this.painting = false; }
    u.map.value = this.flat && this.wtexP ? this.wtexP : this.wtex; u.sea.value.set(...this.pal().sea[0]); for (const l of this.tiles) for (const t of l.values()) if (t.mesh) this.tint(t.mesh.material); this.dirty = 2;
  }
  /** height of Europe's ground (metres, 0 at sea and outside), between the four nearest of its points */
  wh(lat, lon) {
    const v = this.wv, X = (lon - EU.west) / EU.step - .5, Y = (EU.north - lat) / EU.step - .5; if (!v || X < 0 || Y < 0 || X >= WW - 1 || Y >= WH - 1) return 0;
    const i = Math.floor(X), j = Math.floor(Y), p = X - i, q = Y - j, k = j * WW + i, L = Ground.land; return (L(v[k]) * (1 - p) + L(v[k + 1]) * p) * (1 - q) + (L(v[k + WW]) * (1 - p) + L(v[k + WW + 1]) * p) * q;
  }
  /** the ground between the ski areas: one grid around the camera, made again when the camera has gone far enough; it leaves out the cells the coarse tiles draw */
  makeBase() {
    const n = BASE, W = n + 1, idx = new Uint32Array(n * n * 6); let k = 0; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = y * W + x; idx.set([a, a + W, a + 1, a + 1, a + W, a + W + 1], k); k += 6; }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(new Float32Array(W * W * 3), 3)); g.setAttribute("uv", new T.BufferAttribute(new Float32Array(W * W * 2), 2)); g.setIndex(new T.BufferAttribute(idx, 1));
    const mask = new T.DataTexture(new Uint8Array(300 * 226 * 4), 300, 226, T.RGBAFormat); mask.magFilter = mask.minFilter = T.NearestFilter; mask.needsUpdate = true;
    const m = new T.ShaderMaterial({
      uniforms: { bend: BEND, map: { value: this.wtex }, mask: { value: mask }, sea: { value: new T.Vector3(...this.C.sea[0]) }, fogC: HAZE.c, fog: HAZE.r }, extensions: { derivatives: true },
      vertexShader: `${BENDER} varying vec2 u; varying float vD; void main() { u = uv; vec4 p = viewMatrix * bent(modelMatrix * vec4(position, 1.)); vD = length(p.xyz); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `uniform sampler2D map, mask; uniform vec3 sea, fogC; uniform vec2 fog; varying vec2 u; varying float vD;
        // the coast: halfway between land and sea points, and the colours of each side taken apart again
        vec3 coast(sampler2D map, vec2 u, vec3 sea) { vec4 t = texture2D(map, u); float w = max(fwidth(t.a), .02), L = smoothstep(.5 - w, .5 + w, t.a); vec3 land = (t.rgb - (1. - t.a) * sea) / max(t.a, .35); return mix(mix(t.rgb, sea, t.a), land, L); }
        void main() {
          float lat = 73. - u.y * 40., lon = u.x * 75. - 27.;
          vec2 q = vec2(lon / 1.2, lat / .8), k = floor(q), w = fwidth(q) * 1.6, i = q - k;
          if (texture2D(mask, (k + vec2(150.5, 113.5)) / vec2(300., 226.)).r > .5 && all(greaterThan(i, w)) && all(lessThan(i, 1. - w))) discard;      // a tile of the ski areas is here; a hair over its edge, so no line shows
          vec2 e = min(u, 1. - u); float edge = 1. - smoothstep(0., .035, min(e.x, e.y));          // the picture ends in the haze
          gl_FragColor = vec4(mix(coast(map, clamp(u, 0., 1.), sea), fogC, max(edge, smoothstep(fog.x, fog.y, vD))), 1.);
        }`,
    });
    this.base = { mesh: new T.Mesh(g, m), mask, at: null, cells: "" }; this.base.mesh.frustumCulled = false; this.scene.add(this.base.mesh);
  }
  placeBase() {
    const b = this.base; if (!b) return; const a = this.at, R = Math.min(6e6, a.dist * 2.7 + 60000), o = b.at;
    if (o && Math.hypot(a.x - o.x, a.y - o.y) < o.R * .1 && R / o.R > .8 && R / o.R < 1.25) return;
    const n = BASE, W = n + 1, pos = b.mesh.geometry.attributes.position.array, uv = b.mesh.geometry.attributes.uv.array;
    for (let y = 0, k = 0; y < W; y++) for (let x = 0; x < W; x++, k++) {
      const px = a.x + (x / n * 2 - 1) * R, py = a.y + (1 - y / n * 2) * R, q = this.P.ll(px, py), lat = Math.max(-89.9, Math.min(89.9, q[0]));
      pos[k * 3] = px; pos[k * 3 + 1] = this.wh(lat, q[1]); pos[k * 3 + 2] = -py; uv[k * 2] = (q[1] - EU.west) / (WW * EU.step); uv[k * 2 + 1] = (EU.north - lat) / (WH * EU.step);
    }
    b.mesh.geometry.attributes.position.needsUpdate = true; b.mesh.geometry.attributes.uv.needsUpdate = true; b.at = { x: a.x, y: a.y, R }; this.dirty = 2;
  }
  /** the coarse tiles on the screen: their cells are theirs */
  cover(shown) {
    const b = this.base; if (!b) return; const ks = [...shown].map((t) => t.k).sort().join(); if (ks === b.cells) return; b.cells = ks;
    const d = b.mask.image.data; d.fill(0); for (const t of shown) { const i = t.i + 113, j = ((t.j + 150) % 300 + 300) % 300; if (i >= 0 && i < 226) d[(i * 300 + j) * 4] = 255; } b.mask.needsUpdate = true; this.dirty = 2;
  }
  /** a dot on every ski area, seen from far away */
  makeDots() {
    const m = new T.ShaderMaterial({ uniforms: { bend: BEND, c: { value: new T.Vector3(...rgb(this.C.dot)) }, a: { value: 0 }, k: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: `${BENDER} attribute float size; uniform float k; void main() { gl_Position = projectionMatrix * viewMatrix * bent(modelMatrix * vec4(position, 1.)); gl_PointSize = size * k; }`,
      fragmentShader: `uniform vec3 c; uniform float a; void main() { float d = length(gl_PointCoord - .5); float w = fwidth(d); gl_FragColor = vec4(mix(c, vec3(1.), smoothstep(.36 - w, .36 + w, d)), a * (1. - smoothstep(.5 - w * 1.5, .5, d))); }` });
    this.dots = new T.Points(new T.BufferGeometry(), m); this.dots.visible = false; this.dots.frustumCulled = false; this.dots.renderOrder = 4; this.scene.add(this.dots);
  }
  placeDots() {
    const n = this.names.length, g = this.dots.geometry; if (!n || !this.wv) return; if (!g.attributes.position || g.attributes.position.count !== n) { g.setAttribute("position", new T.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute("size", new T.BufferAttribute(Float32Array.from(this.names, (l) => Math.min(11, 4.4 + Math.sqrt(l.area[4]) * .42)), 1)); }
    const p = g.attributes.position; this.names.forEach((l, i) => { const q = this.P.xy(l.lat, l.lon); p.setXYZ(i, q[0], this.wh(l.lat, l.lon), -q[1]); }); p.needsUpdate = true; this.dots.userData.on = true;
  }
  frame(now) {
    if (!this.W) return; if (!this.picked || now - this.picked > 400) { this.picked = now; this.pick(now); }
    const moving = (this.lifts.length && this.at.dist < 13500) || this.puck.visible, idle = now - this.hot > 900 && !this.dirty; if (idle && now - this.last < (moving ? 32 : 400)) return; const ms = now - (this.last || now);       // 30 pictures a second are enough for the cabins
    if (this.last && this.dirty && !this.sc.busy && !this.open && !this.making && !this.drawing) this.sc.pace(now - this.last); const dt = Math.min(.1, (now - (this.last || now)) / 1000); this.last = now; this.clock += dt;
    const a = this.at, t = this.to, f = 1 - Math.exp(-dt * (this.slow ? 3.2 : 16)); let move = 0;
    for (const k of ["x", "y", "az", "tilt"]) { const d = t[k] - a[k]; a[k] += d * f; move += Math.abs(d) / (k === "x" || k === "y" ? a.dist / 1000 : 1); }
    a.dist *= Math.exp(Math.log(t.dist / a.dist) * f); move += Math.abs(Math.log(t.dist / a.dist)) * 100; this.dirty = move > .04 ? 2 : Math.max(0, this.dirty - 1);
    if (this.route && this.route.gen !== this.gen && !this.open && now - this.route.at > 700) this.setRoute(this.route.what);        // finer ground has come: laid onto it again
    this.sharp(now - this.hot > 350 && move <= .04 && !this.sc.busy, ms);
    const off = Math.hypot(a.x, a.y); if (off > 300000 || (off > 25000 && a.dist < 80000)) { const p = this.P.ll(a.x, a.y); this.anchor(p[0], p[1]); }
    const g0 = this.h(a.x, a.y), y1 = this.gy == null ? g0 : this.gy + (g0 - this.gy) * Math.min(1, dt * 6); this.gy = y1; let y0 = y1; if (Math.abs(g0 - y1) > a.dist * .0005) this.dirty = 2;
    const c = this.cam, ti = a.tilt * RAD, az = a.az * RAD, r = a.dist * Math.cos(ti), ex = a.x - Math.sin(az) * r, ey = a.y - Math.cos(az) * r;
    if (this.flat) { BEND.value.w = 0; c.up.set(0, 0, -1); c.position.set(a.x, TOP, -a.y); c.lookAt(a.x, 0, -a.y); c.near = 1; c.far = TOP + 1500; HAZE.r.value.set(1e9, 2e9); c.updateProjectionMatrix(); const hh = a.dist * Math.tan(c.fov / 2 * RAD), hw = hh * c.aspect; c.projectionMatrix.makeOrthographic(-hw, hw, hh, -hh, c.near, c.far); c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); }
    else { c.up.set(0, 1, 0); const u = Math.max(0, Math.min(1, (a.dist - 250000) / 900000)); BEND.value.set(a.x, -a.y, this.P.lat0 * RAD, u * u * (3 - 2 * u)); if (u > 0) y0 *= 1 + TALL * BEND.value.w; c.position.set(ex, Math.max(y0 + a.dist * Math.sin(ti), this.h(ex, ey) + 40), -ey); c.lookAt(a.x, y0, -a.y); c.near = Math.max(4, a.dist / 40); c.far = a.dist * 3 + 130000; HAZE.r.value.set(a.dist * 1.3 + 25000, a.dist * 2.5 + 100000); c.updateProjectionMatrix(); }
    c.updateMatrixWorld();
    const s = LARGE(a.dist); const L = this.placed, moved = L && Math.min(a.dist, L.d) < 1500 && (Math.hypot(a.x - L.x, a.y - L.y) > 120 || Math.abs(a.dist / L.d - 1) > .2); if (Math.abs(s / this.built - 1) > .015 || !this.built || moved) { this.built = s; this.s = s; this.placeLifts(s); }
    if (!this.flat) this.placeCars(this.s);
    const pr = this.r.getPixelRatio(), thin = Math.max(.8, Math.min(1, 30000 / a.dist)); for (const m of this.lines) { const o = m.userData.line; m.visible = !o.only || (o.only === "flat") === !!this.flat; if (!m.parent.visible || !m.visible) continue; const u = m.material.uniforms; u.res.value.set(this.W * pr, this.H * pr); u.px.value = o.px * (o.far ? thin : 1) * (this.flat && o.run ? 1.5 : 1) * pr; u.most.value = Math.max(o.px, 6) * pr; if (o.cable) u.scale.value = this.s; }
    if (this.puck.visible) { const p = this.P.xy(...this.me), g = this.h(...p); this.puck.position.set(p[0], g + 4, -p[1]); this.puck.quaternion.copy(c.quaternion); const k = (this.flat ? a.dist : this.puck.position.distanceTo(c.position)) * 2 * Math.tan(c.fov / 2 * RAD) / this.H; this.puck.scale.setScalar(k); this.puck.halo.scale.setScalar(1 + .25 * Math.sin(this.clock * 2.5)); }
    if (this.tour && this.tour.gen !== this.gen && !this.open && now - (this.tourAt || 0) > 900) { this.tourAt = now; this.setTour(this.tour.what); }
    if (!this.dots.userData.on && this.names.length) this.placeDots(); const da = Math.max(0, Math.min(1, (a.dist - 160000) / 200000)); this.dots.visible = da > 0; this.dots.material.uniforms.a.value = da; this.dots.material.uniforms.k.value = this.r.getPixelRatio() * (this.flat ? 1 : 1.05);
    this.sc.frame(now, this.s); { const u = Math.max(0, Math.min(1, (a.dist - 500) / 2200)); SEE.value = .56 + .44 * u; } STAND.value = this.sc.count > 200 && !this.flat ? this.sc.reach : 0; this.placeBase(); this.r.clear(); this.r.render(this.scene, c);
    if (now - (this.laid || 0) > 220) { this.laid = now; this.layLabels(); } this.moveLabels();
  }
}
Map3D.colour = (type, light) => css((light ? THEME.light : THEME.dark).lift);
Map3D.runColour = (diff, light) => { const C = light ? THEME.light : THEME.dark; return css(diff === "park" ? C.park : C.runs[diff] != null ? C.runs[diff] : C.runs[""]); };
window.Map3D = Map3D;
})();
