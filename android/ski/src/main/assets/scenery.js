"use strict";
// What stands on the map's ground near the camera: huts and houses, trees, slope signs, snow cannons, and the shapes of the lift stations.
// new Scenery(map3d) · frame(now): builds a little of what is missing in each picture · forget(c): a chunk (a tile's lifts and slopes) goes.
// Real: where huts and houses stand, their outline, size, height, roof and colours as far as OpenStreetMap has them; the forest's edge
// (ESA WorldCover, 10 m); slope numbers and colours; surveyed snow cannons. Made up, always the same way (a number from the place itself):
// each single tree, windows and terraces, the looks of buildings nobody described (as is usual in the Alps: stone below, wood above, a
// wide roof with snow), and snow cannons along slopes where none is mapped within 400 m.
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(root.Area || require("./area.js"), null); else { const o = make(root.Area, root.THREE); root.Scenery = o.Scenery; root.Huts = o; } })(this, function (Area, T) {
const RAD = Math.PI / 180;
/** 0..1 from two whole numbers, the same on every phone */
const dice = (a, b = 0) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const num = (s) => { const m = /\d+(?:[.,]\d+)?/.exec(s || ""); return m ? +m[0].replace(",", ".") : 0; };

// ---------- buildings ----------
/** an outline in metres -> its parts: rectangles {x, y (middle), l, w (half length and width), a (angle of the length)}, the largest first */
function parts(line) {
  let p = line.slice(); if (p.length > 2 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < .3) p.pop(); if (p.length < 3) return [];
  let best = null; const n = p.length;
  for (let i = 0; i < n; i++) {
    const q = p[(i + 1) % n], a = Math.atan2(q[1] - p[i][1], q[0] - p[i][0]); if (Math.hypot(q[0] - p[i][0], q[1] - p[i][1]) < .8) continue; const c = Math.cos(a), s = Math.sin(a), b = Area.bounds(p.map((o) => [o[0] * c + o[1] * s, o[1] * c - o[0] * s])), f = (b[2] - b[0]) * (b[3] - b[1]);
    if (!best || f < best.f - .01) best = { f, a, b };
  }
  if (!best) return []; const c = Math.cos(best.a), s = Math.sin(best.a), r = p.map((o) => [o[0] * c + o[1] * s, o[1] * c - o[0] * s]); let area = 0; for (let i = 0; i < n; i++) { const q = r[(i + 1) % n]; area += r[i][0] * q[1] - q[0] * r[i][1]; } area = Math.abs(area / 2);
  const put = ([x0, y0, x1, y1]) => { const u = (x0 + x1) / 2, v = (y0 + y1) / 2, l = (x1 - x0) / 2, w = (y1 - y0) / 2; return { x: u * c - v * s, y: u * s + v * c, l: Math.max(l, w), w: Math.min(l, w), a: l >= w ? best.a : best.a + Math.PI / 2 }; };
  if (area > best.f * .86) return [put(best.b)];
  // a grid through all corners, then the largest rectangle of cells inside, again and again
  const cuts = (k) => { const v = r.map((o) => o[k]).sort((a, b) => a - b), out = [v[0]]; for (const x of v) if (x - out[out.length - 1] > 1.6) out.push(x); return out; }, X = cuts(0), Y = cuts(1), W = X.length - 1, H = Y.length - 1; if (W < 1 || H < 1 || W * H > 400) return [put(best.b)];
  const on = Array.from({ length: H }, (_, j) => Array.from({ length: W }, (_, i) => Area.inside(r, (X[i] + X[i + 1]) / 2, (Y[j] + Y[j + 1]) / 2))), out = [];
  for (let k = 0; k < 6; k++) {
    let top = null; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let e = W; for (let b = j; b < H && on[b][i]; b++) { let q = i; while (q < e && on[b][q]) q++; e = q; const f = (X[e] - X[i]) * (Y[b + 1] - Y[j]); if (!top || f > top.f) top = { f, i, j, e, b }; } }
    if (!top || top.f < Math.max(9, area * .06)) break; for (let j = top.j; j <= top.b; j++) for (let i = top.i; i < top.e; i++) on[j][i] = false; out.push(put([X[top.i], Y[top.j], X[top.e], Y[top.b + 1]]));
  }
  return out.length ? out : [put(best.b)];
}
const WALL = { wood: [.50, .33, .20], timber_framing: [.50, .33, .20], stone: [.62, .59, .55], brick: [.62, .36, .28], plaster: [.93, .90, .83], concrete: [.72, .72, .71], glass: [.42, .53, .60], metal: [.60, .63, .66], steel: [.60, .63, .66] };
const ROOF = { roof_tiles: [.55, .27, .19], tile: [.55, .27, .19], slate: [.27, .29, .33], metal: [.44, .47, .50], copper: [.36, .55, .47], wood: [.38, .29, .22], shingle: [.38, .29, .22], stone: [.47, .46, .44], concrete: [.55, .55, .55], grass: [.42, .50, .30], tar_paper: [.25, .25, .27], gravel: [.52, .51, .49], glass: [.45, .55, .62] };
const WOODS = [[.45, .29, .17], [.54, .36, .22], [.36, .235, .15], [.60, .43, .28]];
const MODERN = /flat|round|dome|skillion/;
/** how a building looks: its walls to the eaves (eh), the roof's rise, colours…; i: what the map knows (tools/ski-places.js, INFO), kind: 0 house, 1 large, 2 of wood, 3 church, 4 hall */
function look(kind, p, i, seed, hue) {
  const lv = num(i.l), rl = num(i.rl), H = num(i.h) || (lv ? lv * 2.9 + (rl ? rl * 2.4 : 1.2) : 0), shape = i.rs || (kind === 4 ? "flat" : "gabled"), flat = shape === "flat", c = (v) => { const q = v && hue ? hue(v) : null; return q; };
  let rise = flat ? 0 : Math.min(p.w * (kind === 3 ? 1.05 : .42 + .1 * dice(seed, 5)), kind === 3 ? 9 : 4.6); if (/^(hipped|pyramidal)$/.test(shape)) rise *= .95; if (shape === "skillion") rise *= .5;
  const full = H || (kind === 1 ? 11 + 3 * dice(seed, 1) : kind === 2 ? 4.2 + dice(seed, 1) : kind === 3 ? 12 : kind === 4 ? 7 : Math.min(9.5, 5.6 + p.w * .35 + 1.5 * dice(seed, 1))); if (rise > full * .5) rise = full * .5;
  const eh = Math.max(2.2, full - rise), known = c(i.bc) || WALL[i.bm], timber = WOODS[dice(seed, 2) * 4 | 0], wood = i.bm === "wood" || kind === 2;
  return { eh, rise, hip: shape === "pyramidal" ? 99 : shape === "hipped" ? p.w * .9 : shape === "half-hipped" ? p.w * .35 : 0, wall: known || (kind === 1 || kind === 3 ? [.94, .91, .85] : kind === 4 ? [.70, .71, .72] : wood ? timber : dice(seed, 3) < .55 ? timber : [.94, .91, .85]),
    // stone or white plaster below, up to this height; the rest is wood where nothing else is known
    base: known || kind === 3 || kind === 4 ? 0 : kind === 2 ? .7 : kind === 1 ? 0 : Math.min(eh - .6, 1.1 + 1.9 * (dice(seed, 4) < .5 ? 1 : .2)), roof: c(i.rc) || ROOF[i.rm] || (kind === 4 ? [.50, .52, .55] : [.33, .25, .20]), snow: kind === 4 ? .8 : 1, win: kind === 2 ? 0 : kind === 3 ? 2 : MODERN.test(shape) && i.bm === "glass" ? 3 : 1, seed: dice(seed, 9) };
}
/** colour words and codes of the map -> [r, g, b]; null = none */
function hue(v) { const s = String(v).trim().toLowerCase().replace(/^(light|dark)[ _-]/, "$1"); if (!/^(#[0-9a-f]{3}|#[0-9a-f]{6}|[a-z]{3,20})$/.test(s) || typeof CSS === "undefined" || !CSS.supports("color", s) || /^(inherit|initial|unset|transparent|currentcolor|revert)$/.test(s)) return null; const c = new T.Color(); c.setStyle(s, T.LinearSRGBColorSpace); return [c.r, c.g, c.b].map((x) => .06 + x * .88); }
const SMALL = [9, 6.5];
/** the row of numbers a building is drawn from */
const row = (x, y, z, a, l, w, k) => [x, y, z, a, l, w, k.eh, k.rise, Math.min(k.hip || 0, l), k.base || 0, k.win || 0, k.seed || 0, ...k.wall, ...k.roof, k.snow];
const ROW = 19;

/** where signs belong: at the top of every slope and where slopes meet, all slopes at one post: [{x, y, at: [{t, d}]}]; runs: [{t, d, line}] in metres, downhill */
function posts(runs, gap = 45) {
  const out = [], add = (x, y, r, w) => { let p = out.find((q) => Math.hypot(q.x - x, q.y - y) < gap); if (!p) out.push(p = { x, y, at: [], w: 0 }); p.w = Math.max(p.w, w); if (!p.at.some((q) => q.t === r.t && q.d === r.d) && p.at.length < 4) p.at.push({ t: r.t, d: r.d }); return p; };
  const S = runs.map((r) => ({ r, s: Area.cum(r.line), b: Area.bounds(r.line, 40) }));
  for (const { r, s } of S) {
    if (s[s.length - 1] < 90) continue; const a = r.line[0], joins = S.filter((q) => q.r !== r && a[0] > q.b[0] && a[1] > q.b[1] && a[0] < q.b[2] && a[1] < q.b[3] && (([d, m]) => d < 38 && m < q.s[q.s.length - 1] - 60)(Area.near(q.r.line, q.s, a[0], a[1])));
    // the piece before belongs to the same slope: no new sign in its middle, only where another one comes in
    if (joins.length && joins.every((q) => q.r.t === r.t && q.r.d === r.d)) continue; if (runs.some((q) => q !== r && q.t === r.t && q.d === r.d && Math.hypot(q.line[q.line.length - 1][0] - a[0], q.line[q.line.length - 1][1] - a[1]) < 15) && !joins.length) continue;
    const p = add(...Area.along(r.line, s, 12), r, 1); for (const q of joins) add(p.x, p.y, q.r, 2);
  }
  return out;
}
/** snow cannons along the slopes nobody surveyed any at: [[x, y, angle]…], always the same; mapped: [[x, y]…] */
function cannons(runs, mapped) {
  const out = []; for (const r of runs) {
    if (r.area || !/^(novice|easy|intermediate)$/.test(r.d)) continue; const s = Area.cum(r.line), L = s[s.length - 1], id = r.id % 1e9; if (L < 250) continue; const step = 150 + 60 * dice(id, 1);
    for (let k = 0, at = step * (.4 + .5 * dice(id, 2)); at < L - 40; at += step, k++) { const p = Area.along(r.line, s, at), q = Area.along(r.line, s, at + 8), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, side = dice(id, 7) < .5 ? 1 : -1, x = p[0] - (q[1] - p[1]) / l * 17 * side, y = p[1] + (q[0] - p[0]) / l * 17 * side;
      if (mapped.some((m) => Math.hypot(m[0] - x, m[1] - y) < 400) || out.some((m) => Math.hypot(m[0] - x, m[1] - y) < 110)) continue; out.push([x, y, Math.atan2(q[1] - p[1], q[0] - p[0]) - side * .9]); }
  }
  return out;
}
const pure = { dice, parts, look, posts, cannons, ROW }; if (!T) return pure;

// ---------- shapes ----------
/** a house of one unit: every corner says which one it is, the shader puts it in its place. (side along, level, side across), face */
function houseShape() {
  const p = [], f = [], tri = (a, b, c, k) => { p.push(...a, ...b, ...c); f.push(k, k, k); }, quad = (a, b, c, d, k) => { tri(a, b, c, k); tri(a, c, d, k); };
  for (const z of [1, -1]) quad([-1, 0, z], [1, 0, z], [1, 1, z], [-1, 1, z], 0); for (const x of [1, -1]) { quad([x, 0, -1], [x, 0, 1], [x, 1, 1], [x, 1, -1], 1); tri([x, 1, 1], [x, 1, -1], [x, 2, 0], 1); }
  for (const z of [1, -1]) { quad([-1, 4, z], [1, 4, z], [1, 6, 0], [-1, 6, 0], 2); quad([-1, 3, z], [1, 3, z], [1, 5, 0], [-1, 5, 0], 4); quad([-1, 3, z], [1, 3, z], [1, 4, z], [-1, 4, z], 3); for (const x of [1, -1]) quad([x, 3, z], [x, 4, z], [x, 6, 0], [x, 5, 0], 3); }
  for (const x of [1, -1]) tri([x, 7, 1], [x, 7, -1], [x, 8, 0], 2);              // the ends of a hipped roof
  return { p: new Float32Array(p), f: new Float32Array(f) };
}
const COLOURS = `uniform vec3 lit, dark; uniform float paper, night; vec3 shone(vec3 c, vec3 n) { float s = clamp(.16 + .9 * max(0., dot(n, normalize(vec3(-.6, .75, -.45)))) + .12 * n.y, 0., 1.); return c * mix(dark * 1.12 + .05, lit, s); }`;
const HOUSE_V = `attribute float f; attribute vec4 a0, a1, a2; attribute vec3 a3; attribute vec4 a4; varying vec3 vL, vWall, vRoof; varying float vF, vSnow; varying vec4 vA, vB; varying vec2 vT;
void main() {
  float l = a1.x, w = a1.y, e = a1.z, r = a1.w, hip = a2.x, deck = step(8.5, a2.z), o = deck > .5 ? 0. : min(1.25, w * .2), th = deck > .5 ? .12 : .22 + .3 * a4.w, lv = position.y, sx = position.x, sz = position.z, ye = e - o * r / max(w, .1), top = max(0., l - hip); vec3 q;
  if (lv < .5) q = vec3(sx * l, -7., sz * w); else if (lv < 1.5) q = vec3(sx * l, e, sz * w); else if (lv < 2.5) q = vec3(sx * top, e + r, 0.);
  else if (lv < 3.5) q = vec3(sx * (l + o), ye, sz * (w + o)); else if (lv < 4.5) q = vec3(sx * (l + o), ye + th, sz * (w + o)); else if (lv < 5.5) q = vec3(sx * (hip > 0. ? top : l + o), e + r, 0.); else if (lv < 6.5) q = vec3(sx * (hip > 0. ? top : l + o), e + r + th, 0.);
  else if (hip <= 0.) q = vec3(0., e, 0.); else if (lv < 7.5) q = vec3(sx * (l + o), ye + th, sz * (w + o)); else q = vec3(sx * top, e + r + th, 0.);
  vL = q; vF = f; vA = a1; vB = a2; vWall = a3; vRoof = a4.rgb; vSnow = a4.a; vT = vec2(cos(a0.w), sin(a0.w)); gl_Position = projectionMatrix * modelViewMatrix * vec4(a0.x + q.x * vT.x + q.z * vT.y, a0.y + q.y, a0.z - q.x * vT.y + q.z * vT.x, 1.);
}`;
const HOUSE_F = `${COLOURS} uniform vec3 eye; varying vec3 vL, vWall, vRoof; varying float vF, vSnow; varying vec4 vA, vB; varying vec2 vT;
float hs(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 n = normalize(cross(dFdx(vL), dFdy(vL))); if (vF > 1.5 && vF < 2.5 && n.y < 0.) n = -n; if (vF < 1.5) n = vF < .5 ? vec3(0., 0., sign(vL.z)) : vec3(sign(vL.x), 0., 0.); if (vF > 3.5) n = vec3(0., -1., 0.); if (vF > 2.5 && vF < 3.5) n = abs(vL.x) > vA.x + .05 && abs(vL.z) < vA.y ? vec3(sign(vL.x), 0., 0.) : vec3(0., .2, sign(vL.z));
  vec3 w = vec3(n.x * vT.x + n.z * vT.y, n.y, -n.x * vT.y + n.z * vT.x), c; float px = max(fwidth(vL.x) + fwidth(vL.z), fwidth(vL.y)), glow = 0.;
  if (vB.z > 8.5) { c = vWall * (.86 + .14 * step(.12, fract(vL.x / .8))); if (vF < 1.5) c *= .62; gl_FragColor = vec4(shone(c, vF > 1.5 ? vec3(0., 1., 0.) : w), 1.); return; }              // a terrace
  if (vF < 1.5) {
    float u = vF < .5 ? vL.x : vL.z, y = vL.y, half_ = vF < .5 ? vA.x : vA.y, up = vF < .5 ? vA.z : vA.z + vA.w * max(0., 1. - abs(vL.z) / vA.y), near = 1. - smoothstep(.25, .9, px); c = vWall;
    bool low = y < vB.y; if (low) { c = mix(vec3(.90, .87, .81), vec3(.60, .57, .53), step(.5, vB.w)); c *= 1. - .16 * near * step(.5, hs(floor(vec2(u / .7 + step(.5, fract(y / .9)) * .5, y / .45)))); }
    else if (vWall.r > vWall.b * 1.6) c *= 1. - .2 * near * (1. - smoothstep(.06, .16, fract(y / .32))) - .08 * hs(vec2(floor(y / .32), vB.w * 91.));                        // boards
    if (vB.z > .5 && vB.z < 2.5) {
      float big = step(1.5, vB.z), sp = mix(2.9, 3.6, big), k = max(1., floor((half_ * 2. - 1.) / sp)), g = half_ * 2. / k, a = (u + half_) / g, st = mix(2.85, 99., big), fl = floor(y / st); vec2 d = vec2((fract(a) - .5) * g, y - fl * st - mix(1.55, 4.6, big)), hf = mix(vec2(.52, .62), vec2(.5, 1.9), big);
      vec2 in_ = 1. - smoothstep(hf - px * .5, hf + px * .5, abs(d)), fr = 1. - smoothstep(hf + .16 - px * .5, hf + .16 + px * .5, abs(d)); float ok = step(y + .9, up) * step(.2, y); c = mix(c, vec3(.96, .95, .92), fr.x * fr.y * ok * .85); float win = in_.x * in_.y * ok; c = mix(c, vec3(.18, .23, .30), win); glow = win * step(.42, hs(vec2(floor(a) + vF * 17., fl + vB.w * 53.)));
      if (big < .5 && vF > .5 && vA.z > 5. && abs(y - 3.25) < .5) { c = mix(vWall * .62, c, .25); glow = 0.; }                          // the balcony under the gable
    } else if (vB.z > 2.5) { c = mix(vec3(.30, .40, .48), vec3(.75), step(.94, fract(u / 1.6))); glow = .5; }
  } else {
    float snow = vF < 2.5 ? vSnow : vF < 3.5 ? step(vA.z - 9., vL.y) * .0 + vSnow * .75 : 0.; vec3 bare = vRoof * (vF > 3.5 ? .55 : .9); vec3 white = vec3(1.); c = mix(bare, white, snow * (1. - paper));
    if (paper > .5) { c = mix(dark, lit, .5) * mix(vec3(.80, .79, .78), vec3(1.7), night); c *= vF < 2.5 ? (dot(w.xz, vec2(-.8, -.6)) > 0. ? 1.06 : .92) : .8; gl_FragColor = vec4(c, 1.); return; }
    if (vF < 2.5 && snow > .5) { float edge = smoothstep(vA.y + .15, vA.y + 1.2, abs(vL.z)); c = mix(c, vec3(.93, .95, .99), edge); }
  }
  c = shone(c, w); c = mix(c, vec3(1., .80, .46), glow * night); gl_FragColor = vec4(c, 1.);
}`;
/** a slim fir, one metre high: branches in three tiers, every second one shorter and higher, so its edge is uneven as a real one's */
function treeShape() {
  const p = [], N = 6; [[.05, .58, .165, 0], [.30, .80, .125, .5], [.56, 1, .08, .2]].forEach(([y0, y1, r, t]) => { const at = (i) => { const a = (i + t) / N * 6.2832, k = i % 2 ? .66 : 1; return [Math.cos(a) * r * k, y0 + (i % 2 ? .07 : 0), Math.sin(a) * r * k]; }; for (let i = 0; i < N; i++) p.push(...at(i), 0, y1, 0, ...at((i + 1) % N)); });
  return new T.BufferAttribute(new Float32Array(p), 3);
}
const TREE_V = `attribute vec4 at; uniform float grow; varying vec3 vN; varying float vY, vS; void main() { float s = floor(at.w) / 10., k = fract(at.w) * 6.2832; vec2 r = vec2(cos(k), sin(k)); vec3 q = vec3(position.x * r.x - position.z * r.y, position.y, position.x * r.y + position.z * r.x); vN = normalize(vec3(q.x, .12, q.z)); vY = position.y; vS = fract(at.w * 7.31); q *= s * grow; q.xz *= .8 + .45 * vS; gl_Position = projectionMatrix * modelViewMatrix * vec4(at.xyz + q, 1.); }`;
const TREE_F = `${COLOURS} uniform vec3 w0, w1; varying vec3 vN; varying float vY, vS; void main() { vec3 n = normalize(vN); float s = clamp(.5 + .5 * dot(n, normalize(vec3(-.7, .3, -.6))), 0., 1.); vec3 c = mix(w0 * .74, mix(w0, w1, .55) * (.9 + .16 * vS), s * (.3 + .6 * vY)); c = mix(c, mix(dark, lit, .3 + .6 * s), .16 * smoothstep(.35, 1., vY) * vS); gl_FragColor = vec4(c, 1.); }`;
const NUMBER_V = `attribute vec4 at, cell; uniform vec2 right; uniform float grow; varying vec2 u; varying float vK; void main() { u = cell.xy + (position.xy + .5) * cell.zw; vK = at.w; float h = (1.75 + at.w * .98) * grow; vec3 p = at.xyz + vec3(right.x, 0., right.y) * position.x * .94 * grow + vec3(0., h + position.y * .94 * grow, 0.); vec4 e = modelViewMatrix * vec4(p, 1.); e.xyz *= 1. - min(.02, .5 / max(1., -e.z)); gl_Position = projectionMatrix * e; }`;
const NUMBER_F = `uniform sampler2D map; varying vec2 u; void main() { vec4 t = texture2D(map, u); if (t.a < .5) discard; gl_FragColor = vec4(t.rgb, 1.); }`;

const box = (w, h, d, x = 0, y = 0, z = 0) => new T.BoxGeometry(w, h, d).translate(x, y, z);
/** the lift stations, seen from the end of the line, which runs off along +x: {cabin, chair, drag}; the rope is 5 m up */
function stations(merge, C) {
  const night = C.lift > 0x909090, steel = night ? 0x4c535c : 0x7d8691, grey = night ? 0x4a5058 : 0xb9bfc6, white = night ? 0x6d747d : 0xf6f8fa, floor = night ? 0x3b4046 : 0xb0b6bd, shell = (r, l, h, flat) => { const g = new T.CylinderGeometry(r, r, l, 18, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, flat, 1); g.computeBoundingBox(); g.translate(0, h - g.boundingBox.min.y, 0); g.computeVertexNormals(); return g; };
  const wheel = (y) => new T.CylinderGeometry(2.6, 2.6, .28, 20).translate(-1.5, y, 0);
  return {
    // a hall with glass sides, open towards the rope
    cabin: merge([[box(17, .7, 11, -2, .1, 0), floor], [box(15, 5, .3, -2.5, 3, 5), C.glass], [box(15, 5, .3, -2.5, 3, -5), C.glass], [box(.4, 5.4, 10.3, -10, 3, 0), grey], ...[-9.6, -5, -.5, 4.6].flatMap((x) => [5.1, -5.1].map((z) => [box(.45, 6, .45, x, 3, z), steel])), [box(16.4, .5, 11.4, -2.4, 6, 0), steel], [shell(5.9, 17, 6.2, .42).translate(-2.4, 0, 0), white], [wheel(5.1), steel]]),
    // a bull wheel under a cover on two legs, with the attendant's cabin
    chair: merge([[box(1.1, 5, 1.1, -2.6, 2.4, 0), steel], [box(.8, 5, .8, 2.2, 2.4, 0), steel], [wheel(5), steel], [shell(2.5, 9.5, 5.4, .55), white], [box(9.5, .4, 4.9, 0, 5.3, 0), steel], [box(3, 2.7, 2.6, -2.6, 1.3, 5), C.glass], [box(3.5, .4, 3.1, -2.6, 2.85, 5), white], [box(9, .4, 5.6, 1, .05, 0), floor]]),
    drag: merge([[box(.6, 5.4, .6, 0, 2.6, 0), steel], [box(3.6, .5, .6, .8, 5.2, 0), steel], [new T.CylinderGeometry(1.4, 1.4, .22, 16).translate(1, 4.9, 0), steel], [box(2.6, 2.4, 2.2, -1.5, 1.1, 3.4), 0x8a6446], [box(3.1, .4, 2.7, -1.5, 2.5, 3.4), white]]),
  };
}
const cannonShape = (merge) => { const drum = new T.CylinderGeometry(.62, .5, 1.5, 12, 1, true).rotateZ(-Math.PI / 2).rotateZ(.5).translate(.1, 3.05, 0), back = new T.CylinderGeometry(.5, .5, .1, 12).rotateZ(-Math.PI / 2).rotateZ(.5).translate(-.5, 2.72, 0); return merge([[drum, 0xe9ecef], [back, 0x4a525b], [new T.CylinderGeometry(.13, .17, 2.7, 8).translate(0, 1.3, 0), 0x59616b], [box(1, .3, 1, 0, .1, 0), 0x59616b], [box(.5, .8, .4, -.35, 1.4, 0), 0xd8dce1]]); };
const shadeShape = (merge) => merge([[new T.CylinderGeometry(.04, .04, 2.5, 5).translate(0, 1.25, 0), 0xcfcfcf], [new T.ConeGeometry(1.7, .62, 8).translate(0, 2.55, 0), 0xffffff], [new T.CylinderGeometry(.55, .55, .08, 8).translate(.0, .78, 0), 0xa9794d]]);

const PATCH = 8, STEP = 9, GROW = [1, 1.5, 2.2], CAP = 26000, SIGNS = 1500, GUNS = 1800, TREES = 6500;
class Scenery {
  constructor(m) {
    this.m = m; const s = houseShape(), u = this.u = { lit: { value: new T.Vector3() }, dark: { value: new T.Vector3() }, w0: { value: new T.Vector3() }, w1: { value: new T.Vector3() }, paper: { value: 0 }, night: { value: m.light ? 0 : 1 } };
    this.hp = new T.BufferAttribute(s.p, 3); this.hf = new T.BufferAttribute(s.f, 1); this.house = new T.ShaderMaterial({ uniforms: u, vertexShader: HOUSE_V, fragmentShader: HOUSE_F, side: T.DoubleSide });
    this.tp = treeShape(); this.trees = GROW.map((g) => new T.ShaderMaterial({ uniforms: Object.assign({ grow: { value: g } }, u), vertexShader: TREE_V, fragmentShader: TREE_F, side: T.DoubleSide }));
    this.cv = Object.assign(document.createElement("canvas"), { width: 1024, height: 1024 }); this.cells = new Map(); const t = this.atlas = new T.CanvasTexture(this.cv); t.flipY = false; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 4; t.colorSpace = T.NoColorSpace;
    this.sign = new T.ShaderMaterial({ uniforms: { map: { value: t }, right: { value: new T.Vector2(1, 0) }, grow: { value: 1 } }, vertexShader: NUMBER_V, fragmentShader: NUMBER_F, side: T.DoubleSide }); this.pole = new T.MeshLambertMaterial({ color: 0x5d646e }); this.poleG = new T.CylinderGeometry(.045, .045, 1, 6).translate(0, .5, 0);
    this.paint = new T.MeshLambertMaterial({ vertexColors: true, color: m.light ? 0xffffff : 0x7c828a }); this.frustum = new T.Frustum(); this.mx = new T.Matrix4(); this.count = 0; this.cap = CAP; this.slow = 0; this.eye = new T.Vector3(); this.tint();
  }
  tint() { const C = this.m.pal(), u = this.u; u.lit.value.set(...C.lit); u.dark.value.set(...C.dark); u.w0.value.set(...C.wood[0]); u.w1.value.set(...C.wood[1]); u.paper.value = this.m.flat ? 1 : 0; this.flat = this.m.flat; }
  /** builds what belongs to a chunk: its houses, huts, signs and cannons */
  build(c) {
    const m = this.m, t = m.tiles[2].get(m.key(c.i, c.j)), S = c.scn = { group: new T.Group(), dispose: [], extra: [], patches: new Map(), mask: null }, rows = [], decks = [], taken = []; c.group.add(S.group);
    const at = (x, y) => c.h(x, y), stand = (x, y, l, w, a) => { const q = Math.cos(a), s = Math.sin(a); let sum = 0, top = -1e9; for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const g = at(x + i * l * q - j * w * s, y + i * l * s + j * w * q); sum += g / 4; top = Math.max(top, g); } return (sum + top) / 2; };
    // huts and restaurants
    for (const p of c.places) {
      const id = Number(p.id) || 0, i = p.info || {}, town = !p.slope; let ps = p.line && p.line.length > 2 ? parts(p.line) : [], real = ps.length > 0; if (!real) { if (town) continue; const e = 6, dx = at(p.x0 + e, p.y0) - at(p.x0 - e, p.y0), dy = at(p.x0, p.y0 + e) - at(p.x0, p.y0 - e); ps = [{ x: p.x0, y: p.y0, l: SMALL[0], w: SMALL[1], a: Math.atan2(dy, dx) }]; }
      const kind = p.kind === "hut" ? 0 : ps[0].l * ps[0].w * 4 > 420 ? 1 : 0, k0 = look(kind, ps[0], i, id, hue), y0 = stand(ps[0].x, ps[0].y, ps[0].l, ps[0].w, ps[0].a);
      if (!i.bc && !i.bm && !town) { k0.wall = WOODS[dice(id, 2) * 4 | 0]; k0.base = Math.min(k0.eh - .8, 1.2 + 1.7 * dice(id, 4)); }
      ps.forEach((q, n) => { const k = n ? Object.assign({}, k0, { eh: k0.eh * (q.l * q.w < ps[0].l * ps[0].w * .35 ? .72 : .92), rise: Math.min(k0.rise, q.w * .48), seed: dice(id, 20 + n) }) : k0; rows.push(row(q.x, y0, -q.y, q.a, q.l, q.w, k)); taken.push([q.x, q.y, q.l, q.w, q.a]); });
      p.top = k0.eh + k0.rise; const lb = c.labels.find((l) => l.place === p); if (lb) { lb.roof = p.top; }
      // the terrace: on the side towards the valley or the sun, wood, with tables and sunshades
      if (!town && i.t !== "no") {
        const q = ps[0], e = 14, gx = at(q.x + e, q.y) - at(q.x - e, q.y), gy = at(q.x, q.y + e) - at(q.x, q.y - e); let best = null;
        for (const [ux, uy, r, w] of [[Math.cos(q.a), Math.sin(q.a), q.l, q.w], [-Math.cos(q.a), -Math.sin(q.a), q.l, q.w], [-Math.sin(q.a), Math.cos(q.a), q.w, q.l], [Math.sin(q.a), -Math.cos(q.a), q.w, q.l]]) { const v = -(ux * gx + uy * gy) * .25 - uy * .8 + ux * .2, d = 3.6; const X = q.x + ux * (r + d), Y = q.y + uy * (r + d); if (ps.slice(1).some((o) => Math.hypot(o.x - X, o.y - Y) < d + o.w)) continue; if (!best || v > best.v) best = { v, X, Y, w: Math.min(w, 11), d, a: Math.atan2(uy, ux) + Math.PI / 2 }; }
        if (best) { rows.push(row(best.X, y0, -best.Y, best.a, best.w, best.d, { eh: .35, rise: 0, win: 9, wall: [.66, .49, .33], roof: [.66, .49, .33], snow: 0 })); taken.push([best.X, best.Y, best.w, best.d, best.a]); const n = Math.max(1, Math.floor(best.w * 2 / 4.2)); for (let k = 0; k < n; k++) for (const z of best.d > 3 ? [-1.75, 1.75] : [0]) { if (dice(id, 40 + k * 2 + (z > 0)) < .25) continue; const u = (k + .5) / n * 2 * best.w - best.w; decks.push([best.X + u * Math.cos(best.a) - z * Math.sin(best.a), y0 + .45, best.Y + u * Math.sin(best.a) + z * Math.cos(best.a), dice(id, 60)]); } }
      }
    }
    const huts = rows.length; if (huts) S.group.add(this.houses(rows, S));
    // the houses around
    const H = t && t.houses, G = Ground.LV[2], w = G.b * 111194.93 * Math.cos(c.lat * RAD), h = G.a * 111194.93; S.halls = [];
    if (H) for (let o = 0; o + 8 < H.length; o += 9) {
      const x = ((H[o] | H[o + 1] << 8) / 65535 - .5) * w, y = (.5 - (H[o + 2] | H[o + 3] << 8) / 65535) * h, q = { x, y, l: H[o + 4] / 4, w: H[o + 5] / 4, a: H[o + 6] / 256 * Math.PI }, kind = H[o + 8], seed = H[o] * 7 + H[o + 1] * 1801 + H[o + 2] * 131 + H[o + 3] * 5003;
      if (taken.some((e) => Math.abs(e[0] - x) < e[2] + 3 && Math.abs(e[1] - y) < e[2] + 3 && inBox(e, x, y, 1))) continue;
      const k = look(kind, q, H[o + 7] ? { h: String(H[o + 7] / 2) } : {}, seed, hue), y0 = stand(x, y, q.l, q.w, q.a); if (kind === 4) S.halls.push([x, y, q.l, q.w, q.a]);
      rows.push(row(x, y0, -y, q.a, q.l, q.w, k));
      if (kind === 3 && q.l > 5) { const tw = Math.min(3.2, q.w * .55), side = dice(seed, 6) < .5 ? 1 : -1; rows.push(row(x + Math.cos(q.a) * side * (q.l + tw * .6), y0, -(y + Math.sin(q.a) * side * (q.l + tw * .6)), q.a, tw, tw, { eh: k.eh * 1.9, rise: tw * 3.2, hip: 99, base: 0, win: 0, seed: .3, wall: k.wall, roof: [.30, .32, .36], snow: .25 })); }
    }
    S.boxes = rows.map((r) => [r[0], -r[2], r[4], r[5], r[3]]);
    if (rows.length > huts) { const M = this.houses(rows.slice(huts), S); S.extra.push(M); S.group.add(M); }
    if (decks.length) { const M = new T.InstancedMesh(this.shade || (this.shade = shadeShape(m.merge)), this.paint, decks.length), x = new T.Matrix4(), col = new T.Color(); decks.forEach(([a, b, d, s], n) => { M.setMatrixAt(n, x.makeTranslation(a, b, -d)); M.setColorAt(n, col.setRGB(...[[.93, .91, .86], [.86, .83, .76], [.96, .95, .92], [.72, .72, .70]][s * 4 | 0])); }); S.shades = M; S.dispose.push(M); S.group.add(M); M.frustumCulled = false; }
    this.signs(c, S); this.guns(c, S);
    m.dirty = 2;
  }
  houses(rows, S) {
    const g = new T.InstancedBufferGeometry(), d = new Float32Array(rows.length * ROW); rows.forEach((r, i) => d.set(r, i * ROW)); const b = new T.InstancedInterleavedBuffer(d, ROW); g.instanceCount = rows.length;
    g.setAttribute("position", this.hp); g.setAttribute("f", this.hf); [["a0", 4, 0], ["a1", 4, 4], ["a2", 4, 8], ["a3", 3, 12], ["a4", 4, 15]].forEach(([k, n, o]) => g.setAttribute(k, new T.InterleavedBufferAttribute(b, n, o)));
    const M = new T.Mesh(g, this.house); M.frustumCulled = false; S.dispose.push(g); return M;
  }
  /** a slope's number (or the start of its name) on its colour, as a picture in the atlas: [u, v, width, height] */
  cell(t, d) {
    const k = t + "/" + d; if (this.cells.has(k)) return this.cells.get(k); const n = this.cells.size; if (n >= 255) return null; const X = n % 16 * 64, Y = (n >> 4) * 64, x = this.cv.getContext("2d"), C = { novice: "#1f8547", easy: "#1766c4", intermediate: "#cc2b2b", advanced: "#1c1c1e", expert: "#1c1c1e", extreme: "#1c1c1e", freeride: "#b8650f" }[d] || "#6b7480";
    x.clearRect(X, Y, 64, 64); x.fillStyle = "#fff"; x.beginPath(); x.arc(X + 32, Y + 32, 31, 0, 7); x.fill(); x.fillStyle = C; x.beginPath(); x.arc(X + 32, Y + 32, 28, 0, 7); x.fill(); x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "middle"; const s = t.length < 2 ? 38 : t.length < 3 ? 33 : t.length < 4 ? 24 : 18; x.font = `700 ${s}px system-ui, sans-serif`; x.fillText(t, X + 32, Y + 34);
    this.atlas.needsUpdate = true; const r = [X / 1024, (Y + 64) / 1024, 64 / 1024, -64 / 1024]; this.cells.set(k, r); return r;
  }
  signs(c, S) {
    const runs = (c.runs || []).filter((r) => !r.area).map((r) => { let line = r.g.map((p) => c.P.xy(p[0], p[1])); if (c.h(...line[0]) < c.h(...line[line.length - 1]) - 10) line = line.slice().reverse(); return { id: r.id, t: r.ref && r.ref.length < 5 ? r.ref : /^\d{1,3}[a-z]?$/i.test(r.name) ? r.name : "", d: r.diff, line }; }); S.runs = runs;
    const at = [], uv = [], poles = [], half = [c.box[2] - c.lat, c.box[3] - c.lon];
    for (const p of posts(runs.filter((r) => r.t))) {
      const g = c.P.ll(p.x, p.y); if (Math.abs(g[0] - c.lat) >= half[0] || Math.abs(g[1] - c.lon) >= half[1]) continue; let r = null, best = 1e9; for (const q of runs) { const d = Area.near(q.line, Area.cum(q.line), p.x, p.y); if (d[0] < best) { best = d[0]; r = [q.line, d[1]]; } }
      // beside the slope, not in the middle of it
      const s = Area.cum(r[0]), a = Area.along(r[0], s, r[1]), b = Area.along(r[0], s, r[1] + 10), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = p.x - (b[1] - a[1]) / l * 14, y = p.y + (b[0] - a[0]) / l * 14, h = c.h(x, y); poles.push([x, h, -y, p.at.length]); p.at.forEach((q, n) => { const e = this.cell(q.t, q.d); if (e) { at.push(x, h, -y, n); uv.push(...e); } });
    }
    if (!at.length) return; const g = new T.InstancedBufferGeometry(), q = new T.PlaneGeometry(1, 1); g.setIndex(q.index); g.setAttribute("position", q.attributes.position); g.setAttribute("at", new T.InstancedBufferAttribute(new Float32Array(at), 4)); g.setAttribute("cell", new T.InstancedBufferAttribute(new Float32Array(uv), 4)); g.instanceCount = at.length / 4;
    const M = new T.Mesh(g, this.sign), P = new T.InstancedMesh(this.poleG, this.pole, poles.length); M.frustumCulled = P.frustumCulled = false; S.dispose.push(g, P); S.poles = poles; S.pole = P; S.sign = new T.Group(); S.sign.add(M, P); S.group.add(S.sign); S.grown = 0;
  }
  guns(c, S) {
    const real = (c.cannons || []).map((p) => c.P.xy(p[0], p[1])), mine = cannons(S.runs, real), all = real.map((p) => { let a = 0, d = 1e9; for (const r of S.runs) { const s = Area.cum(r.line), n = Area.near(r.line, s, p[0], p[1]); if (n[0] < d) { d = n[0]; const q = Area.along(r.line, s, n[1]); a = Math.atan2(q[1] - p[1], q[0] - p[0]); } } return [p[0], p[1], a]; }).concat(mine).filter((p) => { const g = c.P.ll(p[0], p[1]); return g[0] >= c.box[0] && g[0] < c.box[2] && g[1] >= c.box[1] && g[1] < c.box[3]; }).slice(0, 900); if (!all.length) return;
    S.real = real.length; const M = new T.InstancedMesh(this.gun || (this.gun = cannonShape(this.m.merge)), this.paint, all.length), x = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), p = new T.Vector3(), z = new T.Vector3(1.15, 1.15, 1.15); all.forEach(([X, Y, a], n) => M.setMatrixAt(n, x.compose(p.set(X, c.h(X, Y), -Y), q.setFromEuler(e.set(0, a, 0)), z))); M.frustumCulled = false; S.guns = M; S.dispose.push(M); S.group.add(M);
  }
  /** no trees on slopes, under lifts and in houses: a picture of the chunk with 1 where nothing may grow */
  maskOf(c) {
    const n = 512, cv = this.mc || (this.mc = Object.assign(document.createElement("canvas"), { width: n, height: n })), x = cv.getContext("2d", { willReadFrequently: true }), G = Ground.LV[2], w = G.b * 111194.93 * Math.cos(c.lat * RAD), h = G.a * 111194.93, X = (a) => (a / w + .5) * n, Y = (b) => (.5 - b / h) * n, m = n / h; x.clearRect(0, 0, n, n); x.lineJoin = x.lineCap = "round"; x.strokeStyle = x.fillStyle = "#fff";
    const path = (l) => { x.beginPath(); l.forEach((p, i) => (i ? x.lineTo(X(p[0]), Y(p[1])) : x.moveTo(X(p[0]), Y(p[1])))); }; for (const r of c.runs || []) { path(r.g.map((p) => c.P.xy(p[0], p[1]))); if (r.area) { x.closePath(); x.fill(); } x.lineWidth = (r.diff === "freeride" ? 10 : r.area ? 8 : 40) * m; x.stroke(); }
    for (const l of c.lifts) { path(l.L.line); x.lineWidth = 17 * m; x.stroke(); } for (const b of c.scn.boxes || []) { x.save(); x.translate(X(b[0]), Y(b[1])); x.rotate(-b[4]); x.fillRect(-(b[2] + 4) * m, -(b[3] + 4) * m, (b[2] + 4) * 2 * m, (b[3] + 4) * 2 * m); x.restore(); }
    const d = x.getImageData(0, 0, n, n).data, out = new Uint8Array(n * n); for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] > 60 ? 1 : 0; return out;
  }
  /** the trees of one patch (a 64th of a chunk), every tree at its own place whatever the level; coarser levels leave three of four out */
  patch(c, t, px, py, lv) {
    const G = Ground.LV[2], w = G.b * 111194.93 * Math.cos(c.lat * RAD), h = G.a * 111194.93, S = c.scn, W = Ground.N + 1, mask = S.mask || (S.mask = this.maskOf(c)), nx = Math.round(w / PATCH / STEP), ny = Math.round(h / PATCH / STEP), k = 1 << lv, out = [], real = t.real, tint = [0, 0, 0]; let lo = 1e9, hi = -1e9;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (k > 1 && dice(px * nx + i + 5 + c.j * 613, py * ny + j + 3 + c.i * 419) * k * k > 1) continue;                              // by chance, so that they stand in no rows
      const a = (px * nx + i) * 1 + c.j * 613, b = (py * ny + j) + c.i * 419, r = dice(a, b), u = (px + (i + dice(a, b + 7919)) / nx) / PATCH, v = (py + (j + dice(a + 7919, b)) / ny) / PATCH, wood = t.d[(Math.round(v * Ground.N) * W + Math.round(u * Ground.N)) * 4 + 3] / 255;
      if (r > (real ? wood * 1.25 - .18 : wood * .62) || mask[Math.min(511, v * 512 | 0) * 512 + Math.min(511, u * 512 | 0)]) continue;
      const x = (u - .5) * w, y = (.5 - v) * h, g = c.h(x, y), s = 11 + 11 * dice(a + 31, b + 17), hh = g > 1900 ? s * .72 : s; out.push(x, g - .4, -y, Math.round(hh * 10) + dice(b, a) * .96); lo = Math.min(lo, g); hi = Math.max(hi, g);
    }
    const n = out.length / 4, P = { n, lv, mesh: null, used: 0 }; if (!n) return P; const g = new T.InstancedBufferGeometry(); g.setAttribute("position", this.tp); g.setAttribute("at", new T.InstancedBufferAttribute(new Float32Array(out), 4)); g.instanceCount = n;
    g.boundingSphere = new T.Sphere(new T.Vector3(((px + .5) / PATCH - .5) * w, (lo + hi) / 2, ((py + .5) / PATCH - .5) * h), Math.hypot(w / PATCH, h / PATCH, hi - lo) / 2 + 30); P.mesh = new T.Mesh(g, this.trees[lv]); P.mesh.visible = false; S.group.add(P.mesh); return P;
  }
  drop(P) { if (P.mesh) { P.mesh.parent.remove(P.mesh); P.mesh.geometry.dispose(); } }
  forget(c) { const S = c.scn; if (!S) return; for (const d of S.dispose) d.dispose(); for (const l of S.patches.values()) for (const P of l) if (P) this.drop(P); c.group.remove(S.group); c.scn = null; }
  /** the forest around: near patches with every tree, further ones with every fourth or sixteenth, larger ones */
  forest(now, eye, d) {
    const m = this.m, on = !m.flat && d < TREES && !(m.hide && m.hide.has("tree")), R = on ? d * 1.55 + 500 : 0, G = Ground.LV[2]; this.reach = R; let made = 0, count = 0, wait = false; const list = [], v = new T.Vector3(), ball = new T.Sphere();
    if (on) for (const c of m.near.values()) if (c.group.visible && c.scn) {
      const t = m.tiles[2].get(m.key(c.i, c.j)); if (!t || !t.d) continue; const w = G.b * 111194.93 * Math.cos(c.lat * RAD), h = G.a * 111194.93, y = c.mid == null ? (c.mid = c.h(0, 0)) : c.mid;
      for (let py = 0; py < PATCH; py++) for (let px = 0; px < PATCH; px++) { const k = py * PATCH + px, g = c.scn.high || (c.scn.high = []); if (g[k] == null) g[k] = c.h(((px + .5) / PATCH - .5) * w, (.5 - (py + .5) / PATCH) * h); v.set(c.ox + ((px + .5) / PATCH - .5) * w * c.sx, g[k], c.oz + ((py + .5) / PATCH - .5) * h); const far = v.distanceTo(eye); if (far > R + 350) continue; ball.center.copy(v); ball.radius = 520; if (far > 600 && !this.frustum.intersectsSphere(ball)) continue; list.push([far, c, t, px, py, k]); }
    }
    list.sort((a, b) => a[0] - b[0]); const shown = new Set();
    for (const [far, c, t, px, py, k] of list) {
      const want = far < 1500 ? 0 : far < 3400 ? 1 : 2; let l = c.scn.patches.get(k); if (!l) c.scn.patches.set(k, l = [null, null, null]);
      if (!l[want]) { if (made < 2) { l[want] = this.patch(c, t, px, py, want); made++; m.dirty = 2; } else wait = true; } const P = l[want] || l.find((q) => q); if (!P) continue; if (count + P.n > this.cap) break; count += P.n; P.used = now; if (P.mesh) shown.add(P);
    }
    this.count = count; for (const c of m.near.values()) if (c.scn) for (const l of c.scn.patches.values()) for (let i = 0; i < 3; i++) { const P = l[i]; if (!P) continue; const s = shown.has(P); if (P.mesh && P.mesh.visible !== s) { P.mesh.visible = s; m.dirty = 2; } if (!s && now - P.used > 12000) { this.drop(P); l[i] = null; } }
    this.waiting = wait || made > 0;
  }
  /** a phone that can't keep up gets fewer trees, then fewer pixels; ms: time since the picture before, while the map moves */
  pace(ms) {
    if (ms > 250) return; this.slow += ((ms > 48 ? 1 : 0) - this.slow) * .03; if (this.slow < .7) return; this.slow = 0;
    if (this.cap > 7000) { this.cap /= 2; this.at = 0; } else if (this.m.r.getPixelRatio() > 1.3) { this.m.r.setPixelRatio(Math.max(1.25, this.m.r.getPixelRatio() * .8)); this.m.size(); }
  }
  /** in every picture: builds one chunk's things, shows what is near enough */
  frame(now, s) {
    const m = this.m, d = m.at.dist, eye = m.cam.position; if (this.flat !== m.flat) { this.tint(); this.at = 0; } if (d > 14000) { this.reach = 0; this.busy = false; return; }
    const todo = [...m.near.values()].find((c) => c.group.visible && !c.scn); if (todo) this.build(todo); this.busy = !!todo || this.waiting;
    this.frustum.setFromProjectionMatrix(this.mx.multiplyMatrices(m.cam.projectionMatrix, m.cam.matrixWorldInverse));
    if (now - (this.at || 0) > 120 || this.waiting) { this.at = now; this.forest(now, eye, d); }
    const g = Math.max(1.6, Math.min(9, d / 150)), e = m.cam.matrixWorld.elements, l = Math.hypot(e[0], e[2]) || 1; this.sign.uniforms.right.value.set(e[0] / l, e[2] / l); this.sign.uniforms.grow.value = g; let x = null;
    for (const c of m.near.values()) { const S = c.scn; if (!S || !c.group.visible) continue; const all = !(m.hide && m.hide.has("house")); if (S.group.userData.all !== all) { S.group.userData.all = all; for (const o of S.extra || []) o.visible = all; }
      if (S.sign) { S.sign.visible = all && !m.flat && d < SIGNS; if (S.sign.visible && Math.abs(S.grown / g - 1) > .03) { S.grown = g; x = x || new T.Matrix4(); S.poles.forEach((p, n) => S.pole.setMatrixAt(n, x.makeScale(g, (1.45 + p[3] * .98) * g, g).setPosition(p[0], p[1], p[2]))); S.pole.instanceMatrix.needsUpdate = true; } }
      if (S.guns) S.guns.visible = all && !m.flat && d < GUNS; if (S.shades) S.shades.visible = !m.flat && d < GUNS; }
  }
}
/** is a point inside a turned rectangle [x, y, half length, half width, angle] (or up to `more` metres around it)? */
function inBox(b, x, y, more = 0) { const c = Math.cos(b[4]), s = Math.sin(b[4]), dx = x - b[0], dy = y - b[1]; return Math.abs(dx * c + dy * s) < b[2] + more && Math.abs(dy * c - dx * s) < b[3] + more; }
return Object.assign(pure, { Scenery, stations });
});
