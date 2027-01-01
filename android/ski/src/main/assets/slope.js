"use strict";
// What there is to say about one slope: its side view, how steep it is along the way, where it begins and where it leads. Worked out on the
// phone from the map's lines and the ground's heights. Used by app.js (the card of a tapped slope).
//   whole(run, runs, P, height?) -> the slope from top to bottom: {line, s, len, runs}, its pieces on the map put together
//   profile(line, s, height) -> {n, step, h, deg, top, low, drop, mean, steep: {deg, at}, up}, or null while heights are missing
//   links(whole, {lifts, runs, places, sights}, P, height) -> {from, way, to}: [{kind, ...what, m}]
//   profile(..., FINE): with fine heights (a point every few metres) a point every 10 m and the steepness over 30 m
//   parts(profile) -> [metres up to 25 %, 25 to 40 %, over 40 %]: where blue, red and black slopes begin by the usual rule
// deg: how much the slope goes down, in degrees, over p.over metres (coarse heights: 60, and the steepest over 100).
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(require("./area.js"), require("./ways.js")); else root.Slope = make(root.Area, root.Ways); })(this, function (Area, Ways) {
const JOIN = 40, STATION = 130, SIDE = 45, COARSE = { step: 20, over: 60, steep: 100 }, FINE = { step: 10, over: 30, steep: 30 }, DEG = 180 / Math.PI;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), last = (l) => l[l.length - 1];
/** a run's line in metres, from the top down */
function down(r, P, height) {
  let l = r.g.map((p) => P.xy(p[0], p[1])); if (height) { const a = height(...l[0]), b = height(...last(l)); if (a != null && b != null && b > a + 10) l = l.reverse(); } return l;
}
const like = (a, b) => Ways.same(Ways.slope(a.name, a.ref, a.diff), Ways.slope(b.name, b.ref, b.diff)) && !!(a.name || a.ref || a.diff);
/** the way a line goes at its end (or its beginning), over about 40 metres */
function heading(l, end) { const s = Area.cum(l), L = last(s), a = end ? Area.along(l, s, Math.max(0, L - 40)) : l[0], b = end ? last(l) : Area.along(l, s, Math.min(L, 40)), d = dist(a, b) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; }
function whole(run, runs, P, height) {
  const all = runs.filter((r) => !r.area && r.key !== run.key && like(run, r)).map((r) => ({ r, l: down(r, P, height) })), used = new Set([run.key]), parts = [run]; let line = down(run, P, height);
  // the piece that goes on most straight, at the bottom and then at the top
  for (const end of [true, false]) for (let k = 0; k < 40; k++) {
    let best = null; const at = end ? last(line) : line[0], h = heading(line, end);
    for (const q of all) { if (used.has(q.r.key)) continue; const d = dist(at, end ? q.l[0] : last(q.l)); if (d > JOIN) continue; const g = heading(q.l, !end), v = g[0] * h[0] + g[1] * h[1] - d / 200; if (!best || v > best.v) best = { v, q }; }
    if (!best) break; used.add(best.q.r.key); parts.push(best.q.r); line = end ? line.concat(best.q.l) : best.q.l.concat(line);
  }
  const s = Area.cum(line); return { line, s, len: last(s), runs: parts };
}
/** the slope drawn as a line in the outline of another: the one of the same name, else the one that runs longest in it; null: none */
function inside(area, runs, P) {
  const o = area.g.map((g) => P.xy(g[0], g[1])); let best = null;
  for (const r of runs) { if (r.area) continue; const l = r.g.map((g) => P.xy(g[0], g[1])), s = Area.cum(l), L = last(s), n = Math.max(2, Math.ceil(L / 25)); let k = 0; for (let i = 0; i <= n; i++) { const q = Area.along(l, s, L * i / n); if (Area.inside(o, q[0], q[1])) k++; } const m = k / (n + 1) * L; if (m < 40) continue; const v = m + (like(area, r) ? 1e6 : 0); if (!best || v > best.v) best = { v, r }; }
  return best && best.r;
}
function profile(line, s, height, o = COARSE) {
  const L = last(s), n = Math.max(2, Math.min(1200, Math.round(L / o.step))), step = L / n, raw = []; if (!(L > 30)) return null;
  for (let i = 0; i <= n; i++) { const h = height(...Area.along(line, s, step * i)); if (h == null || !isFinite(h)) return null; raw.push(h); }
  const h = raw.map((v, i) => (i && i < n ? (raw[i - 1] + 2 * v + raw[i + 1]) / 4 : v));                    // a little softer: the ground's own steps are no bumps
  const over = (i, m) => { const k = Math.max(1, Math.round(m / step / 2)), a = Math.max(0, i - k), b = Math.min(n, i + k); return Math.atan((h[a] - h[b]) / ((b - a) * step)) * DEG; };
  const deg = h.map((_, i) => over(i, o.over)); let steep = { deg: -90, at: 0 }, up = 0; h.forEach((_, i) => { const d = over(i, o.steep); if (d > steep.deg) steep = { deg: d, at: i * step }; if (i) up += Math.max(0, h[i] - h[i - 1]); });
  return { n, step, len: L, over: o.steep, h, deg, top: Math.max(...h), low: Math.min(...h), drop: h[0] - h[n], mean: Math.atan((h[0] - h[n]) / L) * DEG, steep, up };
}
const pct = (deg) => Math.tan(deg / DEG) * 100, band = (deg) => { const p = pct(deg); return p > 40 ? 2 : p > 25 ? 1 : 0; };
function parts(p) { const m = [0, 0, 0]; for (let i = 0; i < p.n; i++) m[band((p.deg[i] + p.deg[i + 1]) / 2)] += p.step; return m; }
/** the profile at a share of the way (0..1) */
function at(p, f) { const x = Math.max(0, Math.min(1, f)) * p.n, i = Math.min(p.n - 1, x | 0), t = x - i; return { m: f * p.len, h: p.h[i] + (p.h[i + 1] - p.h[i]) * t, deg: p.deg[i] + (p.deg[i + 1] - p.deg[i]) * t }; }
function links(w, o, P, height) {
  const top = w.line[0], end = last(w.line), mine = new Set(w.runs.map((r) => r.key)), self = w.runs[0], from = [], way = [], to = [], had = new Set();
  const put = (list, q) => { const k = (list === from ? "a" : list === to ? "c" : "b") + q.kind + (q.name || q.ref || q.diff || "") + (q.kind === "lift" ? q.id : ""); if (had.has(k)) return; had.add(k); list.push(q); };
  for (const l of o.lifts) {
    const a = Area.lift(l, l.g.map((p) => P.xy(p[0], p[1])), [], height ? (x, y) => height(x, y) || 0 : null); if (!a) continue; const low = a.line[0], high = last(a.line), q = { kind: "lift", id: a.id, name: a.name, type: a.type };
    const up = dist(high, top), foot = dist(low, end), mid = Area.near(w.line, w.s, ...low); if (up < STATION) put(from, { ...q, m: up }); else { const n = Area.near(w.line, w.s, ...high); if (n[0] < SIDE * 1.5 && n[1] < w.len * .8) put(way, { ...q, m: n[1], here: "top" }); }
    if (foot < STATION) put(to, { ...q, m: foot }); else if (mid[0] < SIDE * 1.5 && mid[1] > w.len * .1) put(way, { ...q, m: mid[1], here: "foot" });
  }
  for (const r of o.runs) {
    if (r.area || mine.has(r.key) || like(self, r)) continue; const l = down(r, P, height), s = Area.cum(l), L = last(s); if (L < 40) continue; const q = { kind: "slope", key: r.key, name: r.name, ref: r.ref, diff: r.diff };
    const a = Area.near(l, s, ...top), b = Area.near(l, s, ...end); if (a[0] < SIDE && a[1] > 60) put(from, { ...q, m: a[0] }); else if (b[0] < SIDE && L - b[1] > 60) put(to, { ...q, m: b[0] });
    else { const n = Area.near(w.line, w.s, ...l[0]), e = Area.near(w.line, w.s, ...last(l)); if (n[0] < SIDE && n[1] > 60 && n[1] < w.len - 60) put(way, { ...q, m: n[1], here: "off" }); else if (e[0] < SIDE && e[1] > 60 && e[1] < w.len - 60) put(way, { ...q, m: e[1], here: "joins" }); }
  }
  for (const p of o.places) { const m = p.g.reduce((a, g) => { const q = P.xy(g[0], g[1]); return [a[0] + q[0] / p.g.length, a[1] + q[1] / p.g.length]; }, [0, 0]), n = Area.near(w.line, w.s, ...m); if (n[0] < 120) put(n[1] < 60 ? from : n[1] > w.len - 60 ? to : way, { kind: "place", name: p.name, food: p.kind, m: n[1] < 60 || n[1] > w.len - 60 ? n[0] : n[1] }); }
  // the village at the bottom, when the slope ends at one
  let v = null; for (const q of o.sights || []) if (/^(village|town|city)$/.test(q.kind)) { const d = dist(P.xy(q.lat, q.lon), end); if (d < 1500 && (!v || d < v.m)) v = { kind: "village", name: q.name, m: d }; } if (v) put(to, v);
  const order = { slope: 1, lift: 0, place: 2, village: 3 }; for (const l of [from, to]) l.sort((a, b) => order[a.kind] - order[b.kind] || a.m - b.m); way.sort((a, b) => a.m - b.m); return { from, way, to };
}
/** the compass direction a slope looks to, from its top to its bottom */
function faces(line) { const a = line[0], b = last(line); return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(((Math.atan2(b[0] - a[0], b[1] - a[1]) * DEG + 360) % 360) / 45) % 8]; }
return { whole, inside, profile, links, at, faces, down, parts, pct, band, FINE };
});
