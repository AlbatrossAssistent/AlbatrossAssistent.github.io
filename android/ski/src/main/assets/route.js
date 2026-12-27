"use strict";
// The way from one place on the mountain to another, on pistes and lifts, worked out on the phone (no internet needed). Used by app.js.
//   graph({lifts, runs}, P, height?) -> a graph in metres of P (area.js's proj); runs go downhill (as OpenStreetMap draws them, or by the
//   height when it is known), lifts uphill, and gondolas, cable cars and funiculars also down. Nearby pistes and lift stations are joined.
//   find(graph, from [x, y], to {x, y} | {lift: id}, level) -> {secs, len, steps, line} or null when skis and lifts don't get there.
//   level: the hardest pistes allowed, 0 green, 1 blue, 2 red, 3 black (and everything else). soft: harder ones may be used where there is
//   no other way, but as little as possible (each second on them counts many times over).
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(root.Area || require("./area.js")); else root.Route = make(root.Area); })(this, function (Area) {
const RANK = { novice: 0, easy: 1, intermediate: 2, advanced: 3, expert: 3, extreme: 3, freeride: 3 }, rank = (d) => (RANK[d] != null ? RANK[d] : 2);   // a piste without a level counts as red
const SKI = [6, 8, 9, 8];                                       // metres a second on the way down, with the stops, by level
const RIDE = { gondola: 6, mixed_lift: 5, cable_car: 10, chair_lift: 4.5, drag_lift: 3, "t-bar": 3, "j-bar": 3, platter: 3, rope_tow: 2.5, magic_carpet: 1, funicular: 9 };
const WAIT = { cable_car: 240, funicular: 240 }, BOTH = new Set(["gondola", "cable_car", "funicular", "mixed_lift"]);
const STEP = 40, JOIN = 35, STATION = 80, CHANGE = 150, WALK = 1.2;   // metres between points of a piste; how near a piste joins another, a station, another lift; walking speed

function graph(o, P, height) {
  const x = [], y = [], out = [], at = (px, py) => { x.push(px); y.push(py); out.push([]); return x.length - 1; };
  const edges = [], edge = (a, b, secs, what, len) => { out[a].push(edges.length); edges.push({ a, b, secs, what, len }); };
  const things = [], runNodes = [], ends = [];
  for (const r of o.runs || []) {
    if (r.area) continue; let line = (r.line || r.g.map((p) => P.xy(p[0], p[1])));
    if (height) { const h0 = height(...line[0]), h1 = height(...line[line.length - 1]); if (h0 != null && h1 != null && h1 > h0 + 10) line = line.slice().reverse(); }
    const s = Area.cum(line), L = s[s.length - 1]; if (L < 10) continue; const n = Math.max(1, Math.ceil(L / STEP)), k = rank(r.diff), what = things.push({ kind: "run", name: r.name, ref: r.ref || "", diff: r.diff || "", level: k }) - 1;
    let prev = -1; for (let i = 0; i <= n; i++) { const p = Area.along(line, s, L * i / n), id = at(p[0], p[1]); runNodes.push([id, what]); if (prev >= 0) edge(prev, id, L / n / SKI[k], what, L / n); prev = id; }
    ends.push([prev, what]);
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
  return { x, y, out, edges, things, lifts, ends, G, near };
}
/** a small heap of [cost, node] */
function heap() { const h = []; return { get size() { return h.length; }, push(c, n) { h.push([c, n]); let i = h.length - 1; while (i) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } }, pop() { const top = h[0], e = h.pop(); if (h.length) { h[0] = e; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; [h[m], h[i]] = [h[i], h[m]]; i = m; } } return top; } }; }

const all = (g, px, py, r, f) => { for (let i = 0; i < g.x.length; i++) { const d = Math.hypot(g.x[i] - px, g.y[i] - py); if (d <= r) f(i, d); } };
/** where a way from [x, y] starts: the nearest points of pistes and stations, with the metres on foot */
function starts(g, from) { const first = []; for (const r of [120, 400, 1500]) { all(g, from[0], from[1], r, (i, d) => first.push([i, d])); if (first.length) break; } return first; }
/** where a way ends: a lift's valley station ({lift}), a point ({node}) or the points near {x, y} */
function goals(g, to) {
  const last = new Map(); if (to.node != null) last.set(to.node, 0); else if (to.lift != null) { for (const l of g.lifts) if (l.id === to.lift) last.set(l.b, 0); }
  else for (const r of [80, 250, 800]) { all(g, to.x, to.y, r, (i, d) => last.set(i, d)); if (last.size) break; }
  return last;
}
const allowed = (g, e, level) => { const t = e.what >= 0 ? g.things[e.what] : null; return !(t && t.kind === "run" && t.level > level); };
/** the seconds from a place to every point (or, with back, from every point to a goal), at a level */
function reach(g, at, level = 3, back = false) {
  const N = g.x.length, cost = new Float64Array(N).fill(Infinity), q = heap(), seeds = back ? [...goals(g, at)] : starts(g, at);
  if (back && !g.inn) { g.inn = g.x.map(() => []); g.edges.forEach((e, k) => g.inn[e.b].push(k)); }
  for (const [i, d] of seeds) if (d / WALK < cost[i]) { cost[i] = d / WALK; q.push(cost[i], i); }
  const adj = back ? g.inn : g.out;
  while (q.size) { const [c, n] = q.pop(); if (c > cost[n]) continue; for (const k of adj[n]) { const e = g.edges[k]; if (!allowed(g, e, level)) continue; const m = back ? e.a : e.b, v = c + e.secs; if (v < cost[m]) { cost[m] = v; q.push(v, m); } } }
  return cost;
}
/** the bottoms of the area, where a road can be: valley stations and the ends of pistes that go no further down on skis.
 *  The road itself isn't known on the phone: the car routing says how far each is from one. */
function valleys(g) {
  const out = [], sink = (s) => {           // less than 300 m more of piste below
    const d = new Map([[s, 0]]), q = heap(); q.push(0, s);
    while (q.size) { const [c, n] = q.pop(); if (c > d.get(n)) continue; if (c >= 300) return false;
      for (const k of g.out[n]) { const e = g.edges[k], t = e.what >= 0 ? g.things[e.what] : null; if (t && t.kind === "lift") continue; const v = c + (t ? e.len : 0); if (!(d.get(e.b) <= v)) { d.set(e.b, v); q.push(v, e.b); } } }
    return true;
  };
  const cand = [...g.lifts.map((l) => [l.b, g.things.find((t) => t.kind === "lift" && t.id === l.id)]), ...g.ends.map(([n, w]) => [n, g.things[w]])];
  for (const [n, t] of cand) { if (out.some((o) => Math.hypot(g.x[o.node] - g.x[n], g.y[o.node] - g.y[n]) < 250)) continue; if (sink(n)) out.push({ node: n, x: g.x[n], y: g.y[n], name: t ? t.name || t.ref || "" : "", lift: t && t.kind === "lift" }); }
  return out;
}
/** two pieces of the same piste: a name in common ("Idalpe" and "Idalpe, Mittelstation") */
const names = (t) => (t.name || t.ref || "").split(/\s*[,;]\s*/).filter(Boolean), alike = (a, b) => { const n = names(b), m = names(a); return !n.length && !m.length ? a.diff === b.diff : m.some((x) => n.includes(x)); };
const HARD = 40;                                                 // a second on a piste one level too hard counts like 40, two levels 320, three 2560
function find(g, from, to, level = 3, soft = false) {
  const N = g.x.length; if (!N) return null; const start = N, goal = N + 1, cost = new Float64Array(N + 2).fill(Infinity), back = new Int32Array(N + 2).fill(-1), via = new Int32Array(N + 2).fill(-1);
  // the start: the points of pistes and stations nearest to it, on foot
  const first = starts(g, from), last = goals(g, to); if (!first.length || !last.size) return null;
  const q = heap(); for (const [i, d] of first) if (d / WALK < cost[i]) { cost[i] = d / WALK; back[i] = start; q.push(cost[i], i); }
  while (q.size) {
    const [c, n] = q.pop(); if (c > cost[n]) continue; if (n === goal) break;
    if (last.has(n)) { const e = c + last.get(n) / WALK; if (e < cost[goal]) { cost[goal] = e; back[goal] = n; q.push(e, goal); } }
    for (const k of g.out[n]) {
      const e = g.edges[k], ok = allowed(g, e, level); if (!ok && !soft) continue;
      const v = c + (ok ? e.secs : e.secs * (1 + HARD * Math.pow(8, g.things[e.what].level - level - 1))); if (v < cost[e.b]) { cost[e.b] = v; back[e.b] = n; via[e.b] = k; q.push(v, e.b); }
    }
  }
  if (back[goal] < 0) return null;
  const path = []; for (let n = back[goal]; n !== start && n >= 0; n = back[n]) path.push(n); path.reverse();
  // the steps: one for each piste or lift, short walks between them left out
  const steps = [], line = [[from[0], from[1], "walk"]]; let len = 0, secs = path.length ? cost[path[0]] + cost[goal] - cost[back[goal]] : cost[goal];
  for (let i = 0; i < path.length; i++) {
    const n = path[i], k = via[n], e = k >= 0 ? g.edges[k] : null, t = e && e.what >= 0 ? g.things[e.what] : null, kind = t ? t.kind : "walk";
    line.push([g.x[n], g.y[n], kind]); if (!e) continue; len += e.len; secs += e.secs;
    const s = steps[steps.length - 1], same = s && t && s.kind === t.kind && (t.kind === "lift" ? s.what === e.what : s.what === e.what || alike(t, s));      // one piece of a piste after another: one step
    if (same && t.kind === "run" && t.level > s.level) { s.level = t.level; s.diff = t.diff; }
    if (same || (!t && s)) { s.secs += e.secs; s.len += e.len; if (!t) s.walk = (s.walk || 0) + e.len; continue; }
    steps.push(Object.assign({ what: e.what, secs: e.secs, len: e.len, i0: line.length - 2 }, t || { kind: "walk" }, t && t.kind === "lift" ? { down: g.lifts.find((l) => l.id === t.id && l.t === e.a) != null } : {}));
  }
  const end = to.lift != null ? null : [to.x, to.y]; if (end) line.push([end[0], end[1], "walk"]);
  // a bit of piste under 60 m between others goes into the step before
  const out = []; for (const s of steps) { const p = out[out.length - 1]; if (p && s.kind === "run" && p.kind === "run" && (s.len < 60 || alike(s, p))) { p.secs += s.secs; p.len += s.len; if (s.level > p.level) { p.level = s.level; p.diff = s.diff; } continue; } out.push(s); }
  return { secs, len, steps: out.filter((s) => s.kind !== "walk" || s.len > 60), line };
}
return { graph, find, reach, valleys, rank };
});
