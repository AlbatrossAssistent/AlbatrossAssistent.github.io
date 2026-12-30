"use strict";
// What stands on the map's ground near the camera: huts and houses, trees and their shadows, snow cannons, and the shapes of the lifts (stations, pylons, cabins, chairs).
// new Scenery(map3d) · frame(now): builds a little of what is missing in each picture · forget(c): a chunk (a tile's lifts and slopes) goes.
// Real: where huts and houses stand, their outline, size, height, roof and colours as far as OpenStreetMap has them; the forest's edge
// (ESA WorldCover, 10 m); surveyed snow cannons. Made up, always the same way (a number from the place itself):
// each single tree, windows, balconies and terraces, the looks of buildings nobody described (as is usual in the Alps: stone below, wood above, a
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

/** snow cannons along the slopes nobody surveyed any at: [[x, y, angle]…], always the same; mapped: [[x, y]…] */
function cannons(runs, mapped) {
  const out = []; for (const r of runs) {
    if (r.area || !/^(novice|easy|intermediate)$/.test(r.d)) continue; const s = Area.cum(r.line), L = s[s.length - 1], id = r.id % 1e9; if (L < 250) continue; const step = 150 + 60 * dice(id, 1);
    for (let k = 0, at = step * (.4 + .5 * dice(id, 2)); at < L - 40; at += step, k++) { const p = Area.along(r.line, s, at), q = Area.along(r.line, s, at + 8), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, side = dice(id, 7) < .5 ? 1 : -1, x = p[0] - (q[1] - p[1]) / l * 17 * side, y = p[1] + (q[0] - p[0]) / l * 17 * side;
      if (mapped.some((m) => Math.hypot(m[0] - x, m[1] - y) < 400) || out.some((m) => Math.hypot(m[0] - x, m[1] - y) < 110)) continue; out.push([x, y, Math.atan2(q[1] - p[1], q[0] - p[0]) - side * .9]); }
  }
  return out;
}
const pure = { dice, parts, look, cannons, ROW }; if (!T) return pure;

// ---------- shapes ----------
/** a house of one unit: every corner says which one it is, the shader puts it in its place. (side along, level, side across), face */
function houseShape(plain) {
  const p = [], f = [], tri = (a, b, c, k) => { p.push(...a, ...b, ...c); f.push(k, k, k); }, quad = (a, b, c, d, k) => { tri(a, b, c, k); tri(a, c, d, k); };
  for (const z of [1, -1]) quad([-1, 0, z], [1, 0, z], [1, 1, z], [-1, 1, z], 0); for (const x of [1, -1]) { quad([x, 0, -1], [x, 0, 1], [x, 1, 1], [x, 1, -1], 1); tri([x, 1, 1], [x, 1, -1], [x, 2, 0], 1); }
  for (const z of [1, -1]) { quad([-1, 4, z], [1, 4, z], [1, 6, 0], [-1, 6, 0], 2); quad([-1, 3, z], [1, 3, z], [1, 5, 0], [-1, 5, 0], 4); quad([-1, 3, z], [1, 3, z], [1, 4, z], [-1, 4, z], 3); for (const x of [1, -1]) quad([x, 3, z], [x, 4, z], [x, 6, 0], [x, 5, 0], 3); }
  for (const x of [1, -1]) tri([x, 7, 1], [x, 7, -1], [x, 8, 0], 2);              // the ends of a hipped roof
  // a balcony under the gable, or a terrace's railing: (out, 9 floor or 10 rail, side); a chimney: 11 and 12
  if (!plain) { quad([0, 9, -1], [1, 9, -1], [1, 9, 1], [0, 9, 1], 5); quad([1, 9, -1], [1, 9, 1], [1, 10, 1], [1, 10, -1], 6); for (const z of [1, -1]) quad([0, 9, z], [1, 9, z], [1, 10, z], [0, 10, z], 7);
  for (const z of [1, -1]) quad([-1, 11, z], [1, 11, z], [1, 12, z], [-1, 12, z], 8); for (const x of [1, -1]) quad([x, 11, -1], [x, 11, 1], [x, 12, 1], [x, 12, -1], 9); quad([-1, 12, -1], [1, 12, -1], [1, 12, 1], [-1, 12, 1], 10); }
  return { p: new Float32Array(p), f: new Float32Array(f) };
}
const COLOURS = `uniform vec3 lit, dark; uniform float paper, night; vec3 shone(vec3 c, vec3 n) { float s = clamp(.16 + .9 * max(0., dot(n, normalize(vec3(-.6, .75, -.45)))) + .12 * n.y, 0., 1.); return c * mix(dark * 1.12 + .05, lit, s); }`;
const HOUSE_V = `attribute float f; attribute vec4 a0, a1, a2; attribute vec3 a3; attribute vec4 a4; varying vec3 vL, vWall, vRoof; varying float vF, vSnow; varying vec4 vA, vB; varying vec2 vT;
void main() {
  float l = a1.x, w = a1.y, e = a1.z, r = a1.w, hip = a2.x, deck = step(8.5, a2.z), o = deck > .5 ? 0. : min(1.5, w * .24), th = deck > .5 ? .12 : .24 + .34 * a4.w, lv = position.y, sx = position.x, sz = position.z, ye = e - o * r / max(w, .1), top = max(0., l - hip); vec3 q;
  if (lv < .5) q = vec3(sx * l, -7., sz * w); else if (lv < 1.5) q = vec3(sx * l, e, sz * w); else if (lv < 2.5) q = vec3(sx * top, e + r, 0.);
  else if (lv < 3.5) q = vec3(sx * (l + o), ye, sz * (w + o)); else if (lv < 4.5) q = vec3(sx * (l + o), ye + th, sz * (w + o)); else if (lv < 5.5) q = vec3(sx * (hip > 0. ? top : l + o), e + r, 0.); else if (lv < 6.5) q = vec3(sx * (hip > 0. ? top : l + o), e + r + th, 0.);
  else if (lv > 8.5) {
    float own = step(.5, a2.z) * (1. - step(1.5, a2.z)) * step(.01, r);
    if (lv < 10.5) { if (deck > .5) q = vec3(sz * l, lv < 9.5 ? e : e + .95, sx > .5 ? w : -w); else if (own < .5 || e < 5. || e > 9. || hip > 0.) q = vec3(0., 0., 0.); else q = vec3(l + sx * 1.15, lv < 9.5 ? 2.72 : 3.68, sz * w * .84); }
    else if (own < .5) q = vec3(0.); else q = vec3(l * .38 + sx * .42, lv < 11.5 ? e + r * .4 : e + r + .75, w * .34 + sz * .36);
  }
  else if (hip <= 0.) q = vec3(0., e, 0.); else if (lv < 7.5) q = vec3(sx * (l + o), ye + th, sz * (w + o)); else q = vec3(sx * top, e + r + th, 0.);
  vL = q; vF = f; vA = a1; vB = a2; vWall = a3; vRoof = a4.rgb; vSnow = a4.a; vT = vec2(cos(a0.w), sin(a0.w)); gl_Position = projectionMatrix * modelViewMatrix * vec4(a0.x + q.x * vT.x + q.z * vT.y, a0.y + q.y, a0.z - q.x * vT.y + q.z * vT.x, 1.);
}`;
const HOUSE_F = `${COLOURS} uniform vec3 eye; varying vec3 vL, vWall, vRoof; varying float vF, vSnow; varying vec4 vA, vB; varying vec2 vT;
float hs(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float band(float v, float a, float b, float px) { return smoothstep(a - px * .5, a + px * .5, v) * (1. - smoothstep(b - px * .5, b + px * .5, v)); }
void main() {
  vec3 n = normalize(cross(dFdx(vL), dFdy(vL))); if (vF > 1.5 && vF < 2.5 && n.y < 0.) n = -n; if (vF < 1.5) n = vF < .5 ? vec3(0., 0., sign(vL.z)) : vec3(sign(vL.x), 0., 0.); else if (vF > 3.5 && vF < 4.5) n = vec3(0., -1., 0.); else if (vF > 2.5 && vF < 3.5) n = abs(vL.x) > vA.x + .05 && abs(vL.z) < vA.y ? vec3(sign(vL.x), 0., 0.) : vec3(0., .2, sign(vL.z)); else if (vF > 7.5) n = vF < 8.5 ? vec3(0., 0., sign(vL.z - vA.y * .34)) : vF < 9.5 ? vec3(sign(vL.x - vA.x * .38), 0., 0.) : vec3(0., 1., 0.);
  vec3 w, c; float px = max(fwidth(vL.x) + fwidth(vL.z), fwidth(vL.y)), glow = 0., deck = step(8.5, vB.z), near = 1. - smoothstep(.2, .8, px); vec3 timber = vWall.r > vWall.b * 1.45 ? vWall : vec3(.42, .29, .19);
  if (vF > 4.5 && vF < 7.5) {                                                    // a balcony, or the railing of a terrace: upright boards under a rail
    float u = vF > 6.5 ? (deck > .5 ? vL.z : vL.x) : deck > .5 ? vL.x : vL.z, y = deck > .5 ? vL.y - vA.z : vL.y - 2.72; n = vF < 5.5 ? vec3(0., 1., 0.) : vF > 6.5 ? (deck > .5 ? vec3(sign(vL.x), 0., 0.) : vec3(0., 0., sign(vL.z))) : deck > .5 ? vec3(0., 0., 1.) : vec3(1., 0., 0.);
    c = timber * .82; if (vF > 5.5) { c *= 1. - .5 * near * step(.72, fract(u / .26)); c = mix(c, timber * 1.08, step(.82, y)); } if (paper > .5) c = mix(dark, lit, .5) * .85;
    w = vec3(n.x * vT.x + n.z * vT.y, n.y, -n.x * vT.y + n.z * vT.x); gl_FragColor = vec4(paper > .5 ? c : shone(c, w), 1.); return;
  }
  w = vec3(n.x * vT.x + n.z * vT.y, n.y, -n.x * vT.y + n.z * vT.x);
  if (deck > .5) { c = vWall * (.9 + .1 * mix(.6, step(.14, fract(vL.z / .5)), near)); if (vF < 1.5) c = mix(vec3(.50, .47, .43), vWall * .55, step(vA.z - .5, vL.y)); gl_FragColor = vec4(shone(c, vF > 1.5 ? vec3(0., 1., 0.) : w), 1.); return; }              // a terrace on its wall
  if (vF < 1.5) {
    float gable = step(.5, vF), u = gable < .5 ? vL.x : vL.z, y = vL.y, half_ = gable < .5 ? vA.x : vA.y, up = gable < .5 ? vA.z : vA.z + vA.w * max(0., 1. - abs(vL.z) / vA.y); c = vWall; float wood = step(vWall.b * 1.6, vWall.r), big = step(1.5, vB.z);
    if (y < max(vB.y, -.2)) { vec2 st = vec2(u / .85 + .5 * mod(floor(y / .42), 2.) + .2 * hs(vec2(floor(y / .42), 3.)), y / .42); float h = hs(floor(st)); vec2 j = abs(fract(st) - .5); c = mix(vec3(.91, .88, .82), vec3(.60, .575, .54) * (.86 + .26 * h * near), step(.5, vB.w)); if (vB.w > .5) c *= 1. - .2 * near * step(.42, max(j.x * .96, j.y)); wood = 0.; }
    else if (wood > .5) { c *= 1. - .24 * near * (1. - smoothstep(.05, .14, fract(y / .28))); c *= .93 + .12 * mix(.5, hs(vec2(floor(y / .28), vB.w * 91.)), near); c = mix(c, c * .72, band(abs(u), half_ - .24, half_ + .1, px) * .8); c = mix(c, c * .66, band(y, vB.y, vB.y + .2, px) * step(.1, vB.y)); }
    if (vB.z > .5 && vB.z < 2.5) {
      float sp = mix(3.1, 3.6, big), k = max(1., floor((half_ * 2. - 1.) / sp)), g = half_ * 2. / k, a = (u + half_) / g, st = mix(2.85, 99., big), fl = floor(y / st), h = hs(vec2(floor(a) + vF * 17., fl + vB.w * 53.)); vec2 d = vec2((fract(a) - .5) * g, y - fl * st - mix(1.55, 4.6, big)), hf = mix(vec2(.50, .64), vec2(.5, 1.9), big);
      float ok = step(y + 1., up) * step(.2, y), show = (1. - smoothstep(.7, 2.2, px) * .55) * ok; vec2 fr = 1. - smoothstep(hf + .13 - px * .5, hf + .13 + px * .5, abs(d)), in_ = 1. - smoothstep(hf - px * .5, hf + px * .5, abs(d));
      if (vA.z > 9. && big < .5 && gable < .5 && fl > .5 && vB.w > .35) { float r = y - fl * st; c = mix(c, vec3(.46, .32, .21) * (1. - .25 * near * step(.7, fract(u / .3))), band(r, .05, .95, px) * .9); c *= 1. - .3 * band(r, -.4, .05, px); }     // a hotel's balconies
      if (big < .5) { float sh = band(abs(d.x), hf.x + .13, hf.x + .55, px) * (1. - smoothstep(hf.y - px * .5, hf.y + px * .5, abs(d.y))); vec3 paint = vB.w < .3 ? vec3(.30, .39, .31) : vB.w < .55 ? vec3(.47, .25, .20) : vec3(.36, .26, .18); c = mix(c, paint, sh * show * .9 * near); }          // shutters
      c = mix(c, vec3(.93, .91, .87), fr.x * fr.y * show * mix(.55, .9, near)); float win = in_.x * in_.y; vec3 glass = mix(vec3(.24, .28, .33), vec3(.50, .56, .63), clamp((d.y + hf.y) / hf.y * .5, 0., 1.) * (.4 + .6 * h)); glass *= 1. - .35 * smoothstep(hf.y - .28, hf.y, d.y);
      c = mix(c, glass, win * show); c = mix(c, vec3(.90, .88, .84), win * show * near * max(band(abs(d.x), -.1, .035, px * .5), band(abs(d.y - .12), -.1, .03, px * .5)) * (1. - big)); glow = win * ok * step(.46, h);
      if (gable > .5 && vL.x > 0. && big < .5) { float dr = band(abs(u), -1., .62, px) * band(y, -.2, 2.25, px); c = mix(c, vec3(.32, .21, .14), dr); glow *= 1. - dr; }           // the door
    } else if (vB.z > 2.5) { c = mix(vec3(.34, .43, .51), vec3(.75), step(.94, fract(u / 1.6))); glow = .5; }
    c *= 1. - .34 * (1. - smoothstep(.0, 1.5, up - y)); c = mix(c, vec3(.97, .98, 1.), smoothstep(-.9, -.5, y) * (1. - smoothstep(.1, .6, y + .3 * sin(u * .9 + vB.w * 40.))) * .8 * step(.5, vSnow));      // in the shade of the roof; snow blown against the wall
  } else if (vF > 7.5) { c = vF > 9.5 ? vec3(1.) : vec3(.58, .55, .51); if (paper > .5) { gl_FragColor = vec4(mix(dark, lit, .5) * .9, 1.); return; } }                // the chimney
  else {
    float snow = vF < 3.5 ? vSnow : 0.; vec3 bare = vRoof * (vF > 3.5 ? .6 : .9);
    if (paper > .5) { c = mix(dark, lit, .5) * mix(vec3(.80, .79, .78), vec3(1.7), night); c *= vF < 2.5 ? (dot(w.xz, vec2(-.8, -.6)) > 0. ? 1.06 : .92) : .8; gl_FragColor = vec4(c, 1.); return; }
    if (vF > 2.5 && vF < 3.5) { float h = vL.y - (vA.z + vA.w * (1. - abs(vL.z) / vA.y)); snow *= smoothstep(.17 - px * .3, .17 + px * .3, h); bare = mix(vRoof, timber, .6) * .75; }                     // the roof's edge: a board, and the snow lying on it
    c = mix(bare, vec3(1.), snow); if (vF < 2.5 && snow > .5) { c = mix(c, vec3(.90, .93, .98), smoothstep(vA.y - .2, vA.y + 1.4, abs(vL.z))); }
  }
  c = shone(c, w); c = mix(c, vec3(1., .80, .46), glow * night); gl_FragColor = vec4(c, 1.);
}`;
/** a conifer one metre high: tiers of hanging branches, long ones and short ones in turn. k: 0 at the trunk, 1 at a branch's tip */
function treeShape(tiers, n, trunk) {
  const p = [], k = []; for (let i = 0; i < tiers; i++) {
    const t = i / tiers, y = .07 + .86 * t, r = .185 * (1 - t) ** .8 + .012, top = Math.min(1, y + 1.95 / (tiers + .8) * (1 - t * .35)), turn = i * 2.4, at = (j) => { const a = (j % (2 * n) + .35 * dice(i, j % (2 * n))) / n * Math.PI + turn, o = j % 2; return [Math.cos(a) * r * (o ? .56 : .86 + .28 * dice(j % (2 * n), i)), y + (o ? .05 * (1 - t) + .012 : -.012 * dice(j % (2 * n), i + 9)), Math.sin(a) * r * (o ? .56 : .86 + .28 * dice(j % (2 * n), i))]; };
    for (let j = 0; j < 2 * n; j++) { p.push(...at(j), 0, i === tiers - 1 ? 1 : top, 0, ...at(j + 1)); k.push(j % 2 ? .55 : 1, 0, j % 2 ? 1 : .55); }
  }
  if (trunk) for (let j = 0; j < 3; j++) { const q = (a, y, r) => [Math.cos(a * 2.094) * r, y, Math.sin(a * 2.094) * r]; p.push(...q(j, 0, .02), ...q(j, .2, .016), ...q(j + 1, 0, .02)); k.push(-1, -1, -1); }
  return { p: new T.BufferAttribute(new Float32Array(p), 3), k: new T.BufferAttribute(new Float32Array(k), 1) };
}
// kinds by height as in the Alps: spruce; from 1,500 m also larch, brown and bare in winter, and stone pine with a round crown
const TREE_V = `attribute vec4 at; attribute float k; uniform float grow; varying vec3 vN; varying float vY, vS, vK, vKind;
void main() {
  float s = floor(at.w) / 10., f = fract(at.w), a = f * 6.2832, up = smoothstep(1500., 2050., at.y), u = fract(f * 57.31); vec2 r = vec2(cos(a), sin(a)); vS = fract(f * 13.7); vKind = u < .22 * up ? 1. : u > 1. - .26 * up ? 2. : 0.;
  vec3 q = vec3(position.x * r.x - position.z * r.y, position.y, position.x * r.y + position.z * r.x); vN = normalize(vec3(q.x, .02 + .05 * step(0., k), q.z)); vY = position.y; vK = k;
  if (vKind > 1.5) { q.xz *= .95 + 1.9 * q.y * (1.25 - q.y); q.y *= .74; } else if (vKind > .5) q.xz *= .72 + .5 * q.y; else q.xz *= .78 + .5 * vS;
  q *= s * grow; gl_Position = projectionMatrix * modelViewMatrix * vec4(at.xyz + q, 1.);
}`;
const TREE_F = `${COLOURS} uniform vec3 w0, w1; varying vec3 vN; varying float vY, vS, vK, vKind; void main() {
  vec3 n = normalize(vN); float s = clamp(.46 + .5 * dot(n, normalize(vec3(-.62, .42, -.5))), 0., 1.), tip = clamp(vK, 0., 1.); vec3 c = mix(w0, w1, .22 + .4 * vS); if (vKind > 1.5) c *= vec3(.86, .93, .96); else if (vKind > .5) c = dot(c, vec3(.36)) * vec3(1.06, .97, .86);
  c *= (.52 + .62 * s) * (.66 + .34 * tip) * (.80 + .28 * vY); float snow = smoothstep(.12, .45, tip) * (1. - .55 * smoothstep(.7, 1., tip)) * (.10 + .30 * vS) * (.5 + .5 * vY) * (vKind > .5 && vKind < 1.5 ? .5 : 1.); c = mix(c, mix(dark, lit, .32 + .68 * s), snow); if (vK < -.5) c = vec3(.30, .24, .20) * mix(.9, .45, night); gl_FragColor = vec4(c, 1.); }`;
// soft shadows on the snow: of a tree (a leaf shape, lying along the ground) and of a house (its outline, drawn out away from the sun)
const LEAF_V = `attribute vec4 at; attribute vec2 fall; varying vec2 u; void main() { float s = floor(at.w) / 10.; u = position.xy; vec2 d = vec2(.8, .6), p = (d * (u.x * .5 + .34) * .95 + vec2(-d.y, d.x) * u.y * .2) * s; vec4 e = modelViewMatrix * vec4(at.x + p.x, at.y + .75 + dot(p, fall), at.z + p.y, 1.); e.xyz *= .997; gl_Position = projectionMatrix * e; }`;
const LEAF_F = `uniform vec3 dark; uniform float night; varying vec2 u; void main() { float w = mix(1., .25, clamp(u.x * .5 + .5, 0., 1.)), a = (1. - smoothstep(.35, 1., abs(u.y) / w)) * (1. - smoothstep(.2, 1., u.x)) * smoothstep(-1., -.6, u.x); gl_FragColor = vec4(dark * .62, a * mix(.34, .5, night)); }`;
const CAST_V = `attribute vec4 l; varying vec4 vL; void main() { vL = l; vec4 e = modelViewMatrix * vec4(position, 1.); e.xyz *= .997; gl_Position = projectionMatrix * e; }`;
const CAST_F = `uniform vec3 dark; uniform float night; varying vec4 vL; void main() { vec2 d = max(abs(vL.xy) - vL.zw + 1.2, 0.); float a = 1. - smoothstep(0., 3.6, length(d)); gl_FragColor = vec4(dark * .62, a * a * mix(.40, .55, night)); }`;

const box = (w, h, d, x = 0, y = 0, z = 0) => new T.BoxGeometry(w, h, d).translate(x, y, z);
/** a closed body from cross-sections: [[x, half width, bottom, top, corner]…], each a rounded rectangle; colour(i, side) of every strip */
function loft(sec, seg, colour, caps = true) {
  const ring = ([x, w, y0, y1, r]) => { const o = []; for (const [cz, cy, a0] of [[w - r, y1 - r, 0], [-w + r, y1 - r, 1], [-w + r, y0 + r, 2], [w - r, y0 + r, 3]]) for (let i = 0; i <= seg; i++) { const a = (a0 + i / seg) * Math.PI / 2; o.push([x, cy + Math.sin(a) * r, cz + Math.cos(a) * r]); } return o; };
  const R = sec.map(ring), n = R[0].length, p = [], c = [], tint = new T.Color(), tri = (a, b, d, k) => { p.push(...a, ...d, ...b); tint.set(k); for (let i = 0; i < 3; i++) c.push(tint.r, tint.g, tint.b); };
  for (let i = 0; i + 1 < R.length; i++) for (let j = 0; j < n; j++) { const q = (j + 1) % n, k = colour(i, j); tri(R[i][j], R[i + 1][q], R[i + 1][j], k); tri(R[i][j], R[i][q], R[i + 1][q], k); }
  if (caps) for (const [r, i, turn] of [[R[0], -1, 0], [R[R.length - 1], R.length, 1]]) for (let j = 1; j + 1 < n; j++) turn ? tri(r[0], r[j], r[j + 1], colour(i, j)) : tri(r[0], r[j + 1], r[j], colour(i, j));
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); g.userData = { col: (_, i) => [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]] }; return g;
}
const rod = (r, l, n = 8) => new T.CylinderGeometry(r, r, l, n);
/** what moves on the rope, along x, hanging from y = 0, white where the lift's colour goes: {cabin, chair, bar}, near and far */
function carriers(merge, C) {
  const w = 0xffffff, glass = C.lift > 0x909090 ? 0x3c4854 : 0x46525e, pad = 0x8c8c8c, up = Math.PI / 2;
  // a cabin: turned on its side, so that its sections run from the floor to the roof: glass all round between slim corner posts
  const cabin = (seg) => { const S = [[-4.72, .82, -.98, .98, .3], [-4.58, .98, -1.16, 1.16, .34], [-3.95, 1.04, -1.24, 1.24, .34], [-3.88, 1.04, -1.24, 1.24, .34], [-2.72, .96, -1.12, 1.12, .32], [-2.5, .90, -1.05, 1.05, .32], [-2.34, .62, -.74, .74, .28]], g = loft(S, seg, (i, j) => (i === 3 ? (j % (seg + 1) === seg ? glass : w) : i === 2 ? pad : i === -1 ? pad : w)); g.rotateZ(up); return g; };
  const near = [[cabin(3), w], [box(.1, 1.7, .1, 0, -1.35, .18), pad], [box(.1, .12, .46, 0, -.52, .02), pad], [box(.1, .5, .1, 0, -.28, -.16), pad], [box(.9, .2, .22, 0, -.06, -.1), pad], [box(1.1, .1, .16, 0, -2.28, 0), pad]];
  for (const z of [1.1, -1.1]) near.push([box(.06, 1.75, .04, 0, -3.5, z), pad], [box(.55, .1, .2, -.72, -4.15, z), pad], [box(.55, .1, .2, .72, -4.15, z), pad]);
  const chair = [[rod(.055, 1.5), pad, 0, -.75], [box(.6, .16, .2, 0, -.04, 0), pad], [box(.09, .1, 2.5, 0, -1.52, 0), pad]].map(([g, c, x, y]) => [x == null ? g : g.translate(x, y, 0), c]);
  for (const z of [1.24, -1.24]) chair.push([box(.08, 1.55, .08, -.12, -2.25, z), pad], [box(.62, .07, .08, .2, -2.98, z), pad], [box(.55, .06, .07, .22, -2.5, z), pad]);
  for (let i = 0; i < 4; i++) { const z = (i - 1.5) * .6; chair.push([box(.55, .13, .54, .16, -2.93, z), w], [box(.13, .72, .54, 0, 0, 0).rotateZ(.2).translate(-.2, -2.5, z), w]); }
  chair.push([box(.05, .05, 2.44, .52, -2.48, 0), pad], [box(.05, .05, 2.0, .62, -3.5, 0), pad], [box(.04, 1.02, .04, .57, -3, 0), pad]);
  return {
    cabin: [merge(near), merge([[cabin(1), w], [box(.16, 2.3, .16, 0, -1.2, 0), pad]])],
    chair: [merge(chair), merge([[box(.12, 1.6, .12, 0, -.8, 0), pad], [box(.09, 1.45, 2.5, -.12, -2.25, 0).scale(1, .02, 1).translate(0, -1.5, 0), pad], [box(.5, .14, 2.5, .12, -2.95, 0), w], [box(.12, .85, 2.5, -.16, -2.5, 0), w]])],
    bar: [merge([[box(.3, .34, .3, 0, -.3, 0), pad], [box(.05, 3.9, .05, 0, -2.3, 0), pad], [box(.09, .09, 1.15, 0, -4.35, 0), w], [box(.07, .5, .07, 0, -4.1, 0), w]]), merge([[box(.07, 4.4, .07, 0, -2.2, 0), pad], [box(.1, .1, 1.1, 0, -4.4, 0), w]])],
  };
}
/** a pylon: its mast (one metre, stretched to its height) and its head at the rope (z in half widths of the lift), near and far */
function pylons(merge, C) {
  const steel = C.lift, night = C.lift > 0x909090, dim = night ? 0x7b838d : 0x8d959e, dark = night ? 0x5a626b : 0x59616b;
  const head = [[box(.42, .42, 2.1, 0, -.95, 0), steel], [box(.5, .16, .5, 0, -.7, 0), dim]];
  for (const z of [1, -1]) { head.push([box(3.4, .2, .05, 0, -.42, z), dim], [box(.3, .5, .07, 0, -.66, z), steel], [box(1.9, .06, .26, 0, -1.2, z * .82), dim], [box(.1, 1.25, .035, 0, -.15, z * .62), dim]); for (const x of [-1.35, -.45, .45, 1.35]) head.push([rod(.25, .06, 10).rotateX(Math.PI / 2).translate(x, -.27, z), dark]); }
  head.push([box(.12, .12, 1.35, 0, .5, 0), dim]);
  return { mast: [merge([[new T.CylinderGeometry(.40, .66, 1, 14).translate(0, .5, 0), steel], [new T.CylinderGeometry(1, 1.1, .045, 12).translate(0, .16, 0), dim], [box(.05, .84, .5, -.62, .57, 0), dim]]), merge([[new T.CylinderGeometry(.42, .7, 1, 6, 1, true).translate(0, .5, 0), steel]])], head: [merge(head), merge([[box(.5, .5, 2.2, 0, -.3, 0), steel]])] };
}
/** the lift stations, seen from the end of the line, which runs off along +x: {cabin, chair, drag}, near and far; the rope is 5 m up */
function stations(merge, C) {
  const night = C.lift > 0x909090, steel = night ? 0x4c535c : 0x7d8691, grey = night ? 0x4a5058 : 0xa9afb6, white = night ? 0x6d747d : 0xf6f8fa, floor = night ? 0x3b4046 : 0xb0b6bd, dark = night ? 0x2c3137 : 0x4b535c, wood = night ? 0x4c3a2c : 0x8a6446, wheel = (y, n = 24) => new T.CylinderGeometry(2.6, 2.6, .26, n).translate(-1.5, y, 0);
  // the cover over the wheel: a long smooth shell, drawn in at both ends, white above and grey below
  const cover = (x0, x1, w, y0, y1, seg) => { const l = x1 - x0; return loft([[0, .55, .3, .72], [.05, .8, .14, .9], [.16, .97, .03, 1], [.8, 1, 0, 1], [.93, .93, .06, .95], [1, .8, .16, .84]].map(([t, a, b, c]) => [x0 + l * t, w * a, y0 + (y1 - y0) * b, y0 + (y1 - y0) * c, (y1 - y0) * (c - b) * .42]), seg, (i, j) => { const s = Math.floor(j / (seg + 1)); return i < 0 || i > 4 ? dark : s === 2 || (s === 1 && j % (seg + 1) === seg) || (s === 3 && j % (seg + 1) === seg) ? grey : white; }); };
  const hut = (x, z) => [[box(3, .9, 2.6, x, .45, z), wood], [box(2.9, 1.3, 2.5, x, 1.5, z), C.glass], ...[[-1.45, -1.25], [1.45, -1.25], [-1.45, 1.25], [1.45, 1.25]].map(([a, b]) => [box(.12, 1.4, .12, x + a, 1.5, z + b), steel]), [box(3.6, .16, 3.2, x, 2.25, z), steel], [box(3.5, .3, 3.1, x, 2.45, z), white]];
  const hall = [[box(19, .7, 12, -1.5, .1, 0), floor], [box(15, 1, .25, -2.5, .9, 5.1), grey], [box(15, 1, .25, -2.5, .9, -5.1), grey], [box(15, 3.4, .12, -2.5, 3.1, 5.1), C.glass], [box(15, 3.4, .12, -2.5, 3.1, -5.1), C.glass], [box(.3, 4.6, 10.2, -10, 2.7, 0), wood], [box(.36, 2.5, 2.6, -10.05, 1.7, 0), dark], [cover(-12.2, 8.2, 6.4, 4.7, 7.5, 4), white], [wheel(4.6), steel]];
  for (let x = -10; x <= 5.1; x += 2.5) for (const z of [5.12, -5.12]) hall.push([box(.16, 4.4, .24, x, 2.6, z), steel]); for (const z of [5.12, -5.12]) hall.push([box(15.2, .12, .2, -2.5, 3.2, z), steel]);
  return {
    cabin: [merge(hall), merge([[box(17, .7, 11, -2, .1, 0), floor], [box(15, 4.6, 10.2, -2.5, 2.7, 0), C.glass], [cover(-12.2, 8.2, 6.4, 4.7, 7.5, 1), white]])],
    chair: [merge([[box(1.1, 4.6, 1.3, -2.8, 2.2, 0), grey], [box(.8, 4.6, .9, 2.6, 2.2, 0), grey], [wheel(4.7), steel], [cover(-6.4, 6, 2.7, 4.9, 7, 4), white], [box(10, .3, 6, 1, .05, 0), floor], ...hut(-2.6, 5.2), [box(.08, 1.1, .08, 4.6, .6, 2.6), steel], [box(.08, 1.1, .08, 4.6, .6, -2.6), steel], [box(.06, .1, 5.2, 4.6, 1.1, 0), steel]]), merge([[box(1.1, 4.6, 1.3, -2.8, 2.2, 0), grey], [box(.8, 4.6, .9, 2.6, 2.2, 0), grey], [cover(-6.4, 6, 2.7, 4.9, 7, 1), white], [box(3, 2.6, 2.6, -2.6, 1.2, 5.2), wood]])],
    drag: [merge([[rod(.32, 5.2, 10).translate(-.6, 2.5, 0), steel], [box(4.2, .4, .5, .6, 5.2, 0), steel], [box(1.5, .8, .9, -1, 5.75, 0), white], [new T.CylinderGeometry(1.4, 1.4, .2, 20).translate(1, 4.85, 0), dark], [new T.CylinderGeometry(.3, .3, .16, 8).translate(1, 4.75, 0), white], ...hut(-1.5, 3.6)]), merge([[box(.6, 5.4, .6, 0, 2.6, 0), steel], [box(3.6, .5, .6, .8, 5.2, 0), steel], [box(2.6, 2.4, 2.2, -1.5, 1.1, 3.4), wood], [box(3.1, .4, 2.7, -1.5, 2.5, 3.4), white]])],
  };
}
/** a snow cannon: a barrel with a wide rim, a ring of nozzles and a dark fan inside, in a fork on a post, with its control box; looks along +x */
const cannonShape = (merge) => {
  const turn = (g) => g.rotateZ(-Math.PI / 2).rotateZ(.42).translate(.05, 2.95, 0), pipe = (a, b, l, x, n = 18, open = true) => turn(new T.CylinderGeometry(a, b, l, n, 1, open).translate(0, x, 0));
  return merge([[pipe(.60, .56, 1.15, .1), 0xe4e6e8], [pipe(.68, .60, .22, .74), 0xc9ccd0], [turn(new T.TorusGeometry(.63, .05, 6, 18).rotateX(Math.PI / 2).translate(0, .87, 0)), 0x6b737c], [turn(new T.CircleGeometry(.57, 18).rotateX(-Math.PI / 2).translate(0, .3, 0)), 0x33393f], [turn(new T.SphereGeometry(.2, 10, 6).translate(0, .42, 0)), 0x8b9299], [pipe(.56, .34, .3, -.62, 18, false), 0x59616b],
    ...[.68, -.68].map((z) => [box(.14, .95, .07, .02, 2.62, z), 0x59616b]), [box(.2, .12, 1.44, .02, 2.16, 0), 0x59616b], [rod(.11, 1.9, 10).translate(0, 1.2, 0), 0x6b737c], [box(.42, .62, .34, -.32, 1.35, 0), 0xd3d6d9], ...[0, 2.094, 4.189].map((a) => [box(1.1, .1, .12, .5, .22, 0).rotateY(a), 0x59616b])]);
};
/** a snow lance: a thin tall pole leaning over the slope, with its head and the hydrant's box */
const lanceShape = (merge) => merge([[rod(.09, 2.4, 8).translate(0, 1.2, 0), 0x6b737c], [rod(.05, 7.4, 6).translate(0, 3.7, 0).rotateZ(-.24).translate(0, 1.6, 0), 0xb4b9be], [box(.34, .16, .16, 1.78, 8.75, 0), 0x59616b], [box(.5, .9, .5, -.5, .45, 0), 0xd3d6d9]]);
const shadeShape = (merge) => merge([[new T.CylinderGeometry(.04, .04, 2.5, 5).translate(0, 1.25, 0), 0xcfcfcf], [new T.ConeGeometry(1.7, .62, 8).translate(0, 2.55, 0), 0xffffff], [new T.CylinderGeometry(.55, .55, .08, 8).translate(.0, .78, 0), 0xa9794d]]);

const PATCH = 8, STEP = 9, GROW = [1, 1.5, 2.2], CAP = 26000, GUNS = 1800, TREES = 6500, SHADE = 2200, FINE = [220, 340, 640], PLAIN = 1700;
class Scenery {
  constructor(m) {
    this.m = m; const s = houseShape(), s1 = houseShape(true), u = this.u = { lit: { value: new T.Vector3() }, dark: { value: new T.Vector3() }, w0: { value: new T.Vector3() }, w1: { value: new T.Vector3() }, paper: { value: 0 }, night: { value: m.light ? 0 : 1 } };
    this.hp = new T.BufferAttribute(s.p, 3); this.hf = new T.BufferAttribute(s.f, 1); this.hp1 = new T.BufferAttribute(s1.p, 3); this.hf1 = new T.BufferAttribute(s1.f, 1); this.plain = false; this.house = new T.ShaderMaterial({ uniforms: u, vertexShader: HOUSE_V, fragmentShader: HOUSE_F, side: T.DoubleSide });
    this.fir = [treeShape(6, 4, true), treeShape(4, 3), treeShape(3, 3), treeShape(2, 3)]; this.leaf = new T.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3); const soft = (a, b) => new T.ShaderMaterial({ uniforms: u, vertexShader: a, fragmentShader: b, transparent: true, depthWrite: false, side: T.DoubleSide }); this.leaves = soft(LEAF_V, LEAF_F); this.cast = soft(CAST_V, CAST_F);
    this.trees = GROW.map((g) => new T.ShaderMaterial({ uniforms: Object.assign({ grow: { value: g } }, u), vertexShader: TREE_V, fragmentShader: TREE_F, side: T.DoubleSide }));
    this.paint = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, color: m.light ? 0xffffff : 0x7c828a }); this.frustum = new T.Frustum(); this.mx = new T.Matrix4(); this.count = 0; this.cap = CAP; this.slow = 0; this.eye = new T.Vector3(); this.tint();
  }
  tint() { const C = this.m.pal(), u = this.u; u.lit.value.set(...C.lit); u.dark.value.set(...C.dark); u.w0.value.set(...C.wood[0]); u.w1.value.set(...C.wood[1]); u.paper.value = this.m.flat ? 1 : 0; this.flat = this.m.flat; }
  /** builds what belongs to a chunk: its houses, huts and cannons */
  build(c) {
    const m = this.m, t = m.tiles[2].get(m.key(c.i, c.j)), S = c.scn = { group: new T.Group(), dispose: [], homes: [], extra: [], patches: new Map(), mask: null }, rows = [], decks = [], taken = []; c.group.add(S.group);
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
    S.boxes = rows.map((r) => [r[0], -r[2], r[4], r[5], r[3]]); m.built = 0;
    if (rows.length > huts) { const M = this.houses(rows.slice(huts), S); S.extra.push(M); S.group.add(M); }
    if (decks.length) { const M = new T.InstancedMesh(this.shade || (this.shade = shadeShape(m.merge)), this.paint, decks.length), x = new T.Matrix4(), col = new T.Color(); decks.forEach(([a, b, d, s], n) => { M.setMatrixAt(n, x.makeTranslation(a, b, -d)); M.setColorAt(n, col.setRGB(...[[.93, .91, .86], [.86, .83, .76], [.96, .95, .92], [.72, .72, .70]][s * 4 | 0])); }); S.shades = M; S.dispose.push(M); S.group.add(M); M.frustumCulled = false; }
    this.shadows(c, rows, S); this.guns(c, S);
    m.dirty = 2;
  }
  /** the houses' shadows, lying on the ground (three by three points each) */
  shadows(c, rows, S) {
    const p = [], l = [], ix = []; for (const r of rows) {
      const [x, , z, a, L, W, eh, rise] = r, H = r[10] > 8.5 ? 1.2 : eh + rise * .6, co = Math.cos(a), si = Math.sin(a), sx = .8 * H * .5, sy = -.6 * H * .5, lx = Math.abs(sx * co + sy * si) / 2, lw = Math.abs(sy * co - sx * si) / 2, X = x + sx / 2, Y = -z + sy / 2, hl = L + lx + 3, hw = W + lw + 3, n = p.length / 3;
      for (const j of [-1, 0, 1]) for (const i of [-1, 0, 1]) { const u = X + i * hl * co - j * hw * si, v = Y + i * hl * si + j * hw * co; p.push(u, c.h(u, v) + .45, -v); l.push(i * hl, j * hw, L + lx, W + lw); }
      for (const q of [0, 1, 3, 4]) ix.push(n + q, n + q + 1, n + q + 4, n + q, n + q + 4, n + q + 3);
    }
    if (!ix.length) return; const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setAttribute("l", new T.Float32BufferAttribute(l, 4)); g.setIndex(ix); const M = new T.Mesh(g, this.cast); M.frustumCulled = false; M.visible = false; S.shade = M; S.dispose.push(g); S.group.add(M);
  }
  houses(rows, S) {
    const g = new T.InstancedBufferGeometry(), d = new Float32Array(rows.length * ROW); rows.forEach((r, i) => d.set(r, i * ROW)); const b = new T.InstancedInterleavedBuffer(d, ROW); g.instanceCount = rows.length;
    g.setAttribute("position", this.plain ? this.hp1 : this.hp); g.setAttribute("f", this.plain ? this.hf1 : this.hf); S.homes.push(g); [["a0", 4, 0], ["a1", 4, 4], ["a2", 4, 8], ["a3", 3, 12], ["a4", 4, 15]].forEach(([k, n, o]) => g.setAttribute(k, new T.InterleavedBufferAttribute(b, n, o)));
    const M = new T.Mesh(g, this.house); M.frustumCulled = false; S.dispose.push(g); return M;
  }
  guns(c, S) {
    S.runs = (c.runs || []).filter((r) => !r.area).map((r) => { let line = r.g.map((p) => c.P.xy(p[0], p[1])); if (c.h(...line[0]) < c.h(...line[line.length - 1]) - 10) line = line.slice().reverse(); return { id: r.id, d: r.diff, line }; });
    const real = (c.cannons || []).map((p) => c.P.xy(p[0], p[1])), mine = cannons(S.runs, real), all = real.map((p) => { let a = 0, d = 1e9; for (const r of S.runs) { const s = Area.cum(r.line), n = Area.near(r.line, s, p[0], p[1]); if (n[0] < d) { d = n[0]; const q = Area.along(r.line, s, n[1]); a = Math.atan2(q[1] - p[1], q[0] - p[0]); } } return [p[0], p[1], a]; }).concat(mine).filter((p) => { const g = c.P.ll(p[0], p[1]); return g[0] >= c.box[0] && g[0] < c.box[2] && g[1] >= c.box[1] && g[1] < c.box[3]; }).slice(0, 900); if (!all.length) return;
    S.real = real.length; const x = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), p = new T.Vector3(), z = new T.Vector3(1.15, 1.15, 1.15), put = (list, g) => { if (!list.length) return null; const M = new T.InstancedMesh(g, this.paint, list.length); list.forEach(([X, Y, a], n) => M.setMatrixAt(n, x.compose(p.set(X, c.h(X, Y), -Y), q.setFromEuler(e.set(0, a, 0)), z))); M.frustumCulled = false; S.dispose.push(M); S.group.add(M); return M; };
    const thin = (g) => dice(Math.round(g[0] / 900) + c.i * 7, Math.round(g[1] / 900) + c.j * 7) < .35; S.guns = put(all.filter((g) => !thin(g)), this.gun || (this.gun = cannonShape(this.m.merge))); S.lances = put(all.filter(thin), this.lance || (this.lance = lanceShape(this.m.merge)));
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
    const G = Ground.LV[2], w = G.b * 111194.93 * Math.cos(c.lat * RAD), h = G.a * 111194.93, S = c.scn, W = Ground.N + 1, mask = S.mask || (S.mask = this.maskOf(c)), fall = [], nx = Math.round(w / PATCH / STEP), ny = Math.round(h / PATCH / STEP), k = 1 << lv, out = [], real = t.real, tint = [0, 0, 0]; let lo = 1e9, hi = -1e9;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (k > 1 && dice(px * nx + i + 5 + c.j * 613, py * ny + j + 3 + c.i * 419) * k * k > 1) continue;                              // by chance, so that they stand in no rows
      const a = (px * nx + i) * 1 + c.j * 613, b = (py * ny + j) + c.i * 419, r = dice(a, b), u = (px + (i + dice(a, b + 7919)) / nx) / PATCH, v = (py + (j + dice(a + 7919, b)) / ny) / PATCH, wood = t.d[(Math.round(v * Ground.N) * W + Math.round(u * Ground.N)) * 4 + 3] / 255;
      if (r > (real ? wood * 1.25 - .18 : wood * .62) || mask[Math.min(511, v * 512 | 0) * 512 + Math.min(511, u * 512 | 0)]) continue;
      const x = (u - .5) * w, y = (.5 - v) * h, g = c.h(x, y), s = 7.5 + 15 * dice(a + 31, b + 17) ** .8, hh = g > 1900 ? s * .72 : s; out.push(x, g - .4, -y, Math.round(hh * 10) + dice(b, a) * .96); lo = Math.min(lo, g); hi = Math.max(hi, g); if (!lv) fall.push((c.h(x + 6, y) - g) / 6, (c.h(x, y - 6) - g) / 6);
    }
    const n = out.length / 4, P = { n, lv, mesh: null, used: 0 }; if (!n) return P; const g = new T.InstancedBufferGeometry(); const at = new T.InstancedBufferAttribute(new Float32Array(out), 4), F = this.fir[lv === 2 ? 3 : 2]; g.setAttribute("position", F.p); g.setAttribute("k", F.k); g.setAttribute("at", at); g.instanceCount = n;
    g.boundingSphere = new T.Sphere(new T.Vector3(((px + .5) / PATCH - .5) * w, (lo + hi) / 2, ((py + .5) / PATCH - .5) * h), Math.hypot(w / PATCH, h / PATCH, hi - lo) / 2 + 30); P.mesh = new T.Mesh(g, this.trees[lv]); P.mesh.visible = false; S.group.add(P.mesh);
    if (!lv) { const q = new T.InstancedBufferGeometry(); q.setAttribute("position", this.leaf); q.setAttribute("at", at); q.setAttribute("fall", new T.InstancedBufferAttribute(new Float32Array(fall), 2)); q.instanceCount = n; q.boundingSphere = g.boundingSphere; P.leaf = new T.Mesh(q, this.leaves); P.leaf.visible = false; S.group.add(P.leaf); }
    return P;
  }
  drop(P) { if (P.mesh) { P.mesh.parent.remove(P.mesh); P.mesh.geometry.dispose(); } if (P.leaf) { P.leaf.parent.remove(P.leaf); P.leaf.geometry.dispose(); } }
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
      if (!l[want]) { if (made < 2) { l[want] = this.patch(c, t, px, py, want); made++; m.dirty = 2; } else wait = true; } const P = l[want] || l.find((q) => q); if (!P) continue; if (count + P.n > this.cap) break; count += P.n; P.used = now; if (P.mesh) { shown.add(P); if (!P.lv) { const more = P.form == null ? 0 : 50, form = far < FINE[0] + (P.form === 0 ? more : 0) ? 0 : far < FINE[1] + (P.form < 2 ? more : 0) ? 1 : far < FINE[2] + (P.form < 3 ? more : 0) ? 2 : 3, soft = far < 480; if (form !== P.form) { P.form = form; const F = this.fir[form]; P.mesh.geometry.setAttribute("position", F.p); P.mesh.geometry.setAttribute("k", F.k); m.dirty = 2; } P.soft = soft; } }
    }
    this.count = count; for (const c of m.near.values()) if (c.scn) for (const l of c.scn.patches.values()) for (let i = 0; i < 3; i++) { const P = l[i]; if (!P) continue; const s = shown.has(P); if (P.mesh && P.mesh.visible !== s) { P.mesh.visible = s; m.dirty = 2; } if (P.leaf) P.leaf.visible = s && !!P.soft; if (!s && now - P.used > 12000) { this.drop(P); l[i] = null; } }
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
    const plain = m.flat || d > PLAIN; if (plain !== this.plain) { this.plain = plain; for (const c of m.near.values()) if (c.scn) for (const g of c.scn.homes) { g.setAttribute("position", plain ? this.hp1 : this.hp); g.setAttribute("f", plain ? this.hf1 : this.hf); } }
    for (const c of m.near.values()) { const S = c.scn; if (!S || !c.group.visible) continue; const all = !(m.hide && m.hide.has("house")); if (S.group.userData.all !== all) { S.group.userData.all = all; for (const o of S.extra || []) o.visible = all; }
      if (S.guns) S.guns.visible = all && !m.flat && d < GUNS; if (S.lances) S.lances.visible = all && !m.flat && d < GUNS; if (S.shade) S.shade.visible = !m.flat && d < SHADE; if (S.shades) S.shades.visible = !m.flat && d < GUNS; }
  }
}
/** is a point inside a turned rectangle [x, y, half length, half width, angle] (or up to `more` metres around it)? */
function inBox(b, x, y, more = 0) { const c = Math.cos(b[4]), s = Math.sin(b[4]), dx = x - b[0], dy = y - b[1]; return Math.abs(dx * c + dy * s) < b[2] + more && Math.abs(dy * c - dx * s) < b[3] + more; }
return Object.assign(pure, { inBox, Scenery, stations, carriers, pylons });
});
