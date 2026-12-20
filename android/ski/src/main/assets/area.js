"use strict";
// A ski area, made from open data and kept on the phone: lifts, pistes and restaurants from OpenStreetMap (Overpass), the ground
// from the open terrain tiles (Terrarium PNGs). build() downloads once; afterwards the map and the day's analysis work offline.
// Metres everywhere: x = east, y = north of the area's middle; heights above sea level.
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.Area = make(); })(this, function () {
const RAD = Math.PI / 180, R = 6371008.8;
const LIFTS = "cable_car|gondola|mixed_lift|chair_lift|drag_lift|t-bar|j-bar|platter|rope_tow|magic_carpet";
const FOOD = "restaurant|cafe|fast_food|bar|pub|biergarten", isFood = new RegExp("^(" + FOOD + ")$");
const AROUND = 15000, LINK = 1800, HALF = 13000, MARGIN = 900;

function proj(lat0, lon0) {
  const ky = RAD * R, kx = ky * Math.cos(lat0 * RAD);
  return { lat0, lon0, xy: (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky], ll: (x, y) => [lat0 + y / ky, lon0 + x / kx] };
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function cum(line) { const s = [0]; for (let i = 1; i < line.length; i++) s.push(s[i - 1] + dist(line[i - 1], line[i])); return s; }
/** nearest point of a line: [distance, metres along it] */
function near(line, s, x, y) {
  let best = Infinity, at = 0;
  for (let i = 1; i < line.length; i++) {
    const ax = line[i - 1][0], ay = line[i - 1][1], dx = line[i][0] - ax, dy = line[i][1] - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    const ex = x - ax - t * dx, ey = y - ay - t * dy, d = ex * ex + ey * ey;
    if (d < best) { best = d; at = s[i - 1] + t * Math.sqrt(l2); }
  }
  return [Math.sqrt(best), at];
}
/** the point `at` metres along a line */
function along(line, s, at) {
  let i = 1; while (i < line.length - 1 && s[i] < at) i++;
  const l = s[i] - s[i - 1], t = l ? Math.max(0, Math.min(1, (at - s[i - 1]) / l)) : 0;
  return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
}
function inside(poly, x, y) {
  let on = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) on = !on;
  }
  return on;
}
function bounds(line, m) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const p of line) { if (p[0] < a) a = p[0]; if (p[1] < b) b = p[1]; if (p[0] > c) c = p[0]; if (p[1] > d) d = p[1]; }
  return [a - (m || 0), b - (m || 0), c + (m || 0), d + (m || 0)];
}

function q1(lat, lon) {
  const a = `(around:${AROUND},${lat.toFixed(4)},${lon.toFixed(4)})`;
  return `[out:json][timeout:60];(way["aerialway"~"^(${LIFTS})$"]${a};way["railway"="funicular"]${a};);out tags geom;`
    + `(way["landuse"="winter_sports"]["name"]${a};relation["landuse"="winter_sports"]["name"]${a};relation["site"="piste"]["name"]${a};node["place"~"^(town|village)$"]["name"]${a};);out tags center;`;
}
function q2(b) {
  const a = `(${b.map((v) => v.toFixed(4)).join(",")})`, both = (f) => `node${f}["name"]${a};way${f}["name"]${a};`;
  return `[out:json][timeout:60];(way["piste:type"="downhill"]${a};relation["piste:type"="downhill"]["name"]${a};`
    + both(`["amenity"~"^(${FOOD})$"]`) + both(`["tourism"="alpine_hut"]`) + `node["aerialway"="pylon"]${a};);out tags geom;`;
}

const pts = (w, P) => (w.geometry || []).filter(Boolean).map((g) => P.xy(g.lat, g.lon));
/** the lifts that belong together with the one nearest to the middle: chains of lifts whose lines come within LINK metres */
function cluster(ways, P) {
  const L = ways.map((w) => ({ w, line: pts(w, P) })).filter((l) => l.line.length > 1);
  if (!L.length) return [];
  for (const l of L) { l.s = cum(l.line); l.d = near(l.line, l.s, 0, 0)[0]; }
  const first = L.reduce((a, b) => (b.d < a.d ? b : a)), got = new Set([first]), todo = [first];
  while (todo.length) {
    const a = todo.pop();
    for (const b of L) if (!got.has(b)) {
      const close = a.line.some((p) => near(b.line, b.s, p[0], p[1])[0] < LINK) || b.line.some((p) => near(a.line, a.s, p[0], p[1])[0] < LINK);
      if (close && b.line.every((p) => Math.abs(p[0]) < AROUND && Math.abs(p[1]) < AROUND)) { got.add(b); todo.push(b); }
    }
  }
  return [...got];
}
function areaName(els, P, label) {
  const closest = (want, max) => {
    let name = "", bd = max;
    for (const e of els) { if (!e.tags || !want(e.tags)) continue; const c = e.center || e; if (c.lat == null) continue; const p = P.xy(c.lat, c.lon), d = Math.hypot(p[0], p[1]); if (d < bd) { bd = d; name = e.tags.name; } }
    return name;
  };
  return closest((t) => t.landuse === "winter_sports" || t.site === "piste", 6000) || label || closest((t) => t.place, 8000) || "Ski area";
}

/** OpenStreetMap's elements -> the area's lifts, runs and places (P: projection, height(x, y) optional) */
function features(liftWays, els, P, box, height) {
  const inBox = (p) => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3], r1 = (v) => Math.round(v * 10) / 10;
  const trim = (line) => line.map((p) => [r1(p[0]), r1(p[1])]);
  const masts = els.filter((e) => e.type === "node" && e.tags && e.tags.aerialway === "pylon").map((e) => P.xy(e.lat, e.lon));
  const lifts = liftWays.map((w) => {
    let line = pts(w, P).filter(inBox);
    if (line.length < 2) return null;
    if (height && height(...line[0]) > height(...line[line.length - 1]) + 5) line = line.slice().reverse();     // from the bottom up
    line = trim(line);
    const s = cum(line), len = s[s.length - 1], t = w.tags || {};
    if (len < 40) return null;
    const pylons = masts.map((m) => near(line, s, m[0], m[1])).filter((n) => n[0] < 6 && n[1] > 8 && n[1] < len - 8).map((n) => Math.round(n[1])).sort((a, b) => a - b);
    return { id: w.id, name: t.name || t.ref || "", type: t.railway === "funicular" ? "funicular" : t.aerialway, seats: parseInt(t["aerialway:occupancy"], 10) || 0, line, len: Math.round(len), pylons };
  }).filter(Boolean);
  const rel = {};
  for (const r of els) if (r.type === "relation" && r.tags && r.tags["piste:type"]) for (const m of r.members || []) rel[m.ref] = r.tags;
  const seen = new Set(), runs = [];
  const addRun = (id, t, line, area) => {
    if (seen.has(id) || line.length < 2 || !line.some(inBox)) return; seen.add(id);
    runs.push({ id, name: String(t.name || t["piste:name"] || "").slice(0, 80), ref: t["piste:ref"] || t.ref || "", diff: t["piste:difficulty"] || "", line: trim(line), area });
  };
  for (const w of els) if (w.type === "way" && w.tags && w.tags["piste:type"]) {
    const line = pts(w, P), shut = line.length > 3 && dist(line[0], line[line.length - 1]) < 1;
    addRun(w.id, Object.assign({}, rel[w.id] || {}, w.tags), line, shut && w.tags.area !== "no");
  }
  for (const r of els) if (r.type === "relation" && r.tags && r.tags["piste:type"] && r.tags.type !== "multipolygon")
    for (const m of r.members || []) if (m.type === "way" && m.geometry) addRun(m.ref, r.tags, pts(m, P), false);
  const LB = lifts.map((l) => [l.line, cum(l.line), bounds(l.line, 160)]).concat(runs.map((r) => [r.line, cum(r.line), bounds(r.line, 160)]));
  const places = [], had = new Map();
  for (const e of els) {
    const t = e.tags || {}; if (!t.name || !(t.tourism === "alpine_hut" || isFood.test(t.amenity || ""))) continue;
    const poly = e.type === "way" ? pts(e, P) : null; if (poly && !poly.length) continue;
    const c = poly ? [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length] : P.xy(e.lat, e.lon);
    if (!inBox(c)) continue;
    const same = had.get(t.name) || [], twin = same.find((q) => Math.hypot(q.x - c[0], q.y - c[1]) < 60);
    if (twin) { if (poly && !twin.poly) twin.poly = trim(poly); continue; }       // the hut's building and its restaurant: once
    const p = { id: e.id, name: t.name, kind: t.amenity || "hut", x: r1(c[0]), y: r1(c[1]), poly: poly ? trim(poly) : null };
    // up on the mountain (next to a piste or lift), or down in the village
    p.slope = LB.some(([l, s, b]) => p.x > b[0] && p.y > b[1] && p.x < b[2] && p.y < b[3] && near(l, s, p.x, p.y)[0] < 140);
    same.push(p); had.set(t.name, same); places.push(p);
  }
  return { lifts, runs, places };
}

// ---------- the ground ----------
const tx = (lon, z) => (lon + 180) / 360 * 2 ** z, ty = (lat, z) => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * 2 ** z;
/** bilinear height of a grid {w, h, step, box, q: Int16Array of quarter metres, row 0 in the north} */
function sampler(g) {
  return (x, y) => {
    const u = Math.max(0, Math.min(g.w - 1.001, (x - g.box[0]) / g.step)), v = Math.max(0, Math.min(g.h - 1.001, (g.box[3] - y) / g.step));
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * g.w + i, q = g.q;
    return ((q[k] * (1 - fu) + q[k + 1] * fu) * (1 - fv) + (q[k + g.w] * (1 - fu) + q[k + g.w + 1] * fu) * fv) / 4;
  };
}
/** tile(z, x, y) -> Promise<RGBA bytes of a 256 px tile> */
async function ground(P, box, tile, say) {
  const span = Math.max(box[2] - box[0], box[3] - box[1]), step = Math.max(12, span / 960);
  const w = Math.floor((box[2] - box[0]) / step) + 1, h = Math.floor((box[3] - box[1]) / step) + 1;
  const [la0, lo0] = P.ll(box[0], box[1]), [la1, lo1] = P.ll(box[2], box[3]);
  let z = 13; while (z > 10 && (tx(lo1, z) - tx(lo0, z) + 1) * (ty(la0, z) - ty(la1, z) + 1) > 110) z--;
  const x0 = Math.floor(tx(lo0, z)), x1 = Math.floor(tx(lo1, z)), y0 = Math.floor(ty(la1, z)), y1 = Math.floor(ty(la0, z)), W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256;
  const px = new Float32Array(W * H), list = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) list.push([x, y]);
  let done = 0; const all = list.length;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (list.length) {
      const [x, y] = list.pop(), d = await tile(z, x, y), ox = (x - x0) * 256, oy = (y - y0) * 256;
      for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const k = (j * 256 + i) * 4; px[(oy + j) * W + ox + i] = d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768; }
      if (say) say(++done / all);
    }
  }));
  const raw = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    const la = P.ll(0, box[3] - j * step)[0], v = Math.max(0, Math.min(H - 1.001, (ty(la, z) - y0) * 256 - .5)), b = v | 0, fv = v - b;
    for (let i = 0; i < w; i++) {
      const lo = P.ll(box[0] + i * step, 0)[1], u = Math.max(0, Math.min(W - 1.001, (tx(lo, z) - x0) * 256 - .5)), a = u | 0, fu = u - a, k = b * W + a;
      raw[j * w + i] = (px[k] * (1 - fu) + px[k + 1] * fu) * (1 - fv) + (px[k + W] * (1 - fu) + px[k + W + 1] * fu) * fv;
    }
  }
  // one light 3x3 blur takes the steps out of the survey data
  const q = new Int16Array(w * h); let lo = Infinity, hi = -Infinity;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let sum = 0, n = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const y = j + b, x = i + a; if (x < 0 || y < 0 || x >= w || y >= h) continue; const k = (a ? 1 : 2) * (b ? 1 : 2); sum += raw[y * w + x] * k; n += k; }
    const m = sum / n; if (m < lo) lo = m; if (m > hi) hi = m; q[j * w + i] = Math.round(m * 4);
  }
  return { w, h, step, box, lo: Math.round(lo), hi: Math.round(hi), q };
}

/**
 * Downloads and builds the ski area around a point. net = { osm(query) -> Promise<json>, tile(z, x, y) }, say(text, 0..1).
 * Returns { meta (plain JSON), grid }.
 */
async function build(lat, lon, label, net, say) {
  say("Finding the lifts", .03);
  const one = (await net.osm(q1(lat, lon))).elements || [], A = proj(lat, lon), ways = one.filter((e) => e.type === "way" && e.tags && (e.tags.aerialway || e.tags.railway));
  const L = cluster(ways, A);
  if (!L.length) throw new Error("No ski lifts within 15 km of here");
  const b = bounds([].concat(...L.map((l) => l.line)));
  // big linked areas: at most 26 x 26 km, as near to the asked place as fits
  const fit = (a, c) => {
    a -= MARGIN; c += MARGIN; const m = (a + c) / 2;
    if (c - a < 3000) return [m - 1500, m + 1500];
    if (c - a <= 2 * HALF) return [a, c];
    const k = Math.max(a + HALF, Math.min(c - HALF, 0)); return [k - HALF, k + HALF];
  };
  const [x0, x1] = fit(b[0], b[2]), [y0, y1] = fit(b[1], b[3]), [la, lo] = A.ll((x0 + x1) / 2, (y0 + y1) / 2);
  const P = proj(la, lo), box = [-(x1 - x0) / 2, -(y1 - y0) / 2, (x1 - x0) / 2, (y1 - y0) / 2].map(Math.round), sw = P.ll(box[0], box[1]), ne = P.ll(box[2], box[3]);
  say("Downloading the mountain", .2);
  const osm = net.osm(q2([sw[0], sw[1], ne[0], ne[1]])); osm.catch(() => {});
  const grid = await ground(P, box, net.tile, (f) => say("Downloading the mountain", .2 + f * .5));
  say("Getting pistes and restaurants", .75);
  const two = (await osm).elements || [];
  say("Building the lifts", .95);
  const f = features(L.map((l) => l.w), two, P, box, sampler(grid));
  const meta = { v: 1, id: "a" + L.reduce((m, l) => Math.min(m, l.w.id), Infinity), name: areaName(one, A, label), lat0: la, lon0: lo, box, grid: { w: grid.w, h: grid.h, step: grid.step, lo: grid.lo, hi: grid.hi }, at: Date.now() };
  return { meta: Object.assign(meta, f), grid };
}
/** is a position inside an area's box (m needs lat0, lon0, box) */
function covers(m, lat, lon) { const p = proj(m.lat0, m.lon0).xy(lat, lon); return p[0] > m.box[0] && p[0] < m.box[2] && p[1] > m.box[1] && p[1] < m.box[3]; }
return { proj, cum, near, along, inside, bounds, cluster, features, ground, sampler, build, covers, areaName };
});
