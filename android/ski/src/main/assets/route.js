"use strict";
// The way from one place on the mountain to another, on pistes and lifts, worked out on the phone (no internet needed). Used by app.js.
//   graph({lifts, runs}, P, height?) -> a graph in metres of P (area.js's proj); runs go downhill (as OpenStreetMap draws them, or by the
//   height when it is known), lifts uphill, and gondolas, cable cars and funiculars also down. Nearby pistes and lift stations are joined.
//   find(graph, from [x, y], to {x, y} | {lift: id}, level) -> {secs, len, steps, line} or null when skis and lifts don't get there.
//   level: the hardest pistes allowed, 0 green, 1 blue, 2 red, 3 black (and everything else).
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(root.Area || require("./area.js")); else root.Route = make(root.Area); })(this, function (Area) {
const RANK = { novice: 0, easy: 1, intermediate: 2, advanced: 3, expert: 3, extreme: 3, freeride: 3 }, rank = (d) => (RANK[d] != null ? RANK[d] : 2);   // a piste without a level counts as red
const SKI = [6, 8, 9, 8];                                       // metres a second on the way down, with the stops, by level
const RIDE = { gondola: 6, mixed_lift: 5, cable_car: 10, chair_lift: 4.5, drag_lift: 3, "t-bar": 3, "j-bar": 3, platter: 3, rope_tow: 2.5, magic_carpet: 1, funicular: 9 };
const WAIT = { cable_car: 240, funicular: 240 }, BOTH = new Set(["gondola", "cable_car", "funicular", "mixed_lift"]);
const STEP = 40, JOIN = 35, STATION = 80, CHANGE = 150, WALK = 1.2;   // metres between points of a piste; how near a piste joins another, a station, another lift; walking speed

function graph(o, P, height) {
  const x = [], y = [], out = [], at = (px, py) => { x.push(px); y.push(py); out.push([]); return x.length - 1; };
  const edges = [], edge = (a, b, secs, what, len) => { out[a].push(edges.length); edges.push({ a, b, secs, what, len }); };
  const things = [], runNodes = [];
  for (const r of o.runs || []) {
    if (r.area) continue; let line = (r.line || r.g.map((p) => P.xy(p[0], p[1])));
    if (height) { const h0 = height(...line[0]), h1 = height(...line[line.length - 1]); if (h0 != null && h1 != null && h1 > h0 + 10) line = line.slice().reverse(); }
    const s = Area.cum(line), L = s[s.length - 1]; if (L < 10) continue; const n = Math.max(1, Math.ceil(L / STEP)), k = rank(r.diff), what = things.push({ kind: "run", name: r.name, ref: r.ref || "", diff: r.diff || "", level: k }) - 1;
    let prev = -1; for (let i = 0; i <= n; i++) { const p = Area.along(line, s, L * i / n), id = at(p[0], p[1]); runNodes.push([id, what]); if (prev >= 0) edge(prev, id, L / n / SKI[k], what, L / n); prev = id; }
  }
  const lifts = [];
  for (const l of o.lifts || []) {
    const a = l.line ? l : Area.lift(l, l.g.map((p) => P.xy(p[0], p[1])), [], height ? (px, py) => height(px, py) || 0 : null); if (!a) continue;
    const v = RIDE[a.type] || 4, w = WAIT[a.type] || 60, what = things.push({ kind: "lift", name: a.name, type: a.type, id: a.id }) - 1, b = at(...a.line[0]), t = at(...a.line[a.line.length - 1]);
    edge(b, t, w + a.len / v, what, a.len); if (BOTH.has(a.type)) edge(t, b, w + a.len / v, what, a.len); lifts.push({ id: a.id, b, t });
  }
  // joins: a grid of 100 m squares
  const G = new Map(), key = (px, py) => Math.floor(px / 100) + "," + Math.floor(py / 100), put = (id, what) => { const k = key(x[id], y[id]); if (!G.has(k)) G.set(k, []); G.get(k).push([id, what]); };
  for (const [id, what] of runNodes) put(id, what);
  const near = (id, r, f) => { const i0 = Math.floor((x[id] - r) / 100), i1 = Math.floor((x[id] + r) / 100), j0 = Math.floor((y[id] - r) / 100), j1 = Math.floor((y[id] + r) / 100); for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const q of G.get(i + "," + j) || []) { const d = Math.hypot(x[q[0]] - x[id], y[q[0]] - y[id]); if (d <= r) f(q[0], q[1], d); } };
  for (const [id, what] of runNodes) near(id, JOIN, (q, w, d) => { if (w !== what) edge(id, q, 2 + d / 3, -1, d); });                  // onto another piste
  for (const l of lifts) for (const s of [l.b, l.t]) near(s, STATION, (q, w, d) => { edge(q, s, d / WALK, -1, d); edge(s, q, d / WALK, -1, d); });
  for (const a of lifts) for (const b of lifts) if (a !== b) for (const p of [a.b, a.t]) for (const q of [b.b, b.t]) { const d = Math.hypot(x[p] - x[q], y[p] - y[q]); if (d < CHANGE) edge(p, q, 15 + d / WALK, -1, d); }
  return { x, y, out, edges, things, lifts, G, near };
}
/** a small heap of [cost, node] */
function heap() { const h = []; return { get size() { return h.length; }, push(c, n) { h.push([c, n]); let i = h.length - 1; while (i) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } }, pop() { const top = h[0], e = h.pop(); if (h.length) { h[0] = e; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; [h[m], h[i]] = [h[i], h[m]]; i = m; } } return top; } }; }

function find(g, from, to, level = 3) {
  const N = g.x.length; if (!N) return null; const start = N, goal = N + 1, cost = new Float64Array(N + 2).fill(Infinity), back = new Int32Array(N + 2).fill(-1), via = new Int32Array(N + 2).fill(-1);
  // the start: the points of pistes and stations nearest to it, on foot
  const first = [], last = new Map(), all = (px, py, r, f) => { for (let i = 0; i < N; i++) { const d = Math.hypot(g.x[i] - px, g.y[i] - py); if (d <= r) f(i, d); } };
  for (const r of [120, 400, 1500]) { all(from[0], from[1], r, (i, d) => first.push([i, d])); if (first.length) break; } if (!first.length) return null;
  if (to.lift != null) { for (const l of g.lifts) if (l.id === to.lift) last.set(l.b, 0); } else for (const r of [80, 250, 800]) { all(to.x, to.y, r, (i, d) => last.set(i, d)); if (last.size) break; }
  if (!last.size) return null;
  const q = heap(); for (const [i, d] of first) if (d / WALK < cost[i]) { cost[i] = d / WALK; back[i] = start; q.push(cost[i], i); }
  while (q.size) {
    const [c, n] = q.pop(); if (c > cost[n]) continue; if (n === goal) break;
    if (last.has(n)) { const e = c + last.get(n) / WALK; if (e < cost[goal]) { cost[goal] = e; back[goal] = n; q.push(e, goal); } }
    for (const k of g.out[n]) { const e = g.edges[k], t = e.what >= 0 ? g.things[e.what] : null; if (t && t.kind === "run" && t.level > level) continue; const v = c + e.secs; if (v < cost[e.b]) { cost[e.b] = v; back[e.b] = n; via[e.b] = k; q.push(v, e.b); } }
  }
  if (back[goal] < 0) return null;
  const path = []; for (let n = back[goal]; n !== start && n >= 0; n = back[n]) path.push(n); path.reverse();
  // the steps: one for each piste or lift, short walks between them left out
  const steps = [], line = [[from[0], from[1], "walk"]]; let len = 0;
  for (let i = 0; i < path.length; i++) {
    const n = path[i], k = via[n], e = k >= 0 ? g.edges[k] : null, t = e && e.what >= 0 ? g.things[e.what] : null, kind = t ? t.kind : "walk";
    line.push([g.x[n], g.y[n], kind]); if (!e) continue; len += e.len;
    const s = steps[steps.length - 1], same = s && t && s.kind === t.kind && (t.kind === "lift" ? s.what === e.what : s.what === e.what || (t.name || t.ref) === (s.name || s.ref));      // one piece of a piste after another: one step
    if (same && t.kind === "run" && t.level > s.level) { s.level = t.level; s.diff = t.diff; }
    if (same || (!t && s)) { s.secs += e.secs; s.len += e.len; if (!t) s.walk = (s.walk || 0) + e.len; continue; }
    steps.push(Object.assign({ what: e.what, secs: e.secs, len: e.len }, t || { kind: "walk" }, t && t.kind === "lift" ? { down: g.lifts.find((l) => l.id === t.id && l.t === e.a) != null } : {}));
  }
  const end = to.lift != null ? null : [to.x, to.y]; if (end) line.push([end[0], end[1], "walk"]);
  return { secs: cost[goal], len, steps: steps.filter((s) => s.kind !== "walk" || s.len > 60), line };
}
return { graph, find, rank };
});
