"use strict";
// What a day on skis was made of, worked out from the recorded positions and the lifts around them: which lifts (and how long
// each ride and its queue took), which runs, which restaurants and for how long. A pure function of the two: it runs again
// whenever either changes, so a map that arrives in the evening still names the day's lifts. height(x, y) is NaN where the ground isn't known.
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(require("./area.js")); else root.Analyze = make(root.Area); })(this, function (Area) {
// speed along the line in m/s: [slowest believable ride, fastest, people also ride it down]
const KIND = { gondola: [1.3, 9, 1], cable_car: [1.5, 14, 1], funicular: [1.5, 16, 1], mixed_lift: [1.3, 8, 1], chair_lift: [1, 7, 1], drag_lift: [.9, 6, 0], "t-bar": [.9, 6, 0], "j-bar": [.9, 6, 0], platter: [.9, 6, 0], rope_tow: [.5, 5, 0], magic_carpet: [.3, 2.5, 0] };
const STAY = 90, MEAL = 300, LONG = 600;       // seconds: standing still (a break, also on the piste), a restaurant visit, a break that ends a run

/** the recorder's lines: seconds, lat, lon, altitude, speed, accuracy, barometer altitude (empty = unknown) */
function parse(text) {
  const out = []; out.marks = [];
  for (const l of text.split("\n")) {
    if (l[0] === "#") { const m = /^#([pre]),(\d+(?:\.\d+)?)$/.exec(l.trim()); if (m && m[1] === "e") { out.end = Math.min(out.end || Infinity, +m[2]); continue; } if (m) out.marks.push([m[1], +m[2]]); continue; }       // a break: #p starts it, #r ends it
    const c = l.split(","); if (c.length < 7) continue;                       // a line cut off by a flat battery
    const n = (i) => (c[i].trim() === "" ? NaN : +c[i]), f = { t: n(0), lat: n(1), lon: n(2), alt: n(3), v: n(4), acc: n(5), baro: n(6) };
    if (!(f.t > 0) || !isFinite(f.lat) || !isFinite(f.lon)) continue;
    if (out.length && f.t <= out[out.length - 1].t) continue;
    out.push(f);
  }
  // the day finished by itself after the bus or car ride away (#e): what came after it doesn't count
  if (out.end) { const keep = out.filter((f) => f.t <= out.end); keep.marks = out.marks; return keep; }
  return out;
}
const median = (a) => { const s = a.filter(isFinite).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };

function prepare(fixes, area, height) {
  const F = fixes.filter((f) => !(f.acc > 80)), n = F.length;
  const P = area ? Area.proj(area.lat0, area.lon0) : n ? Area.proj(F[0].lat, F[0].lon) : null;
  const A = () => new Float64Array(n), D = { n, P, t: A(), x: A(), y: A(), h: A(), v: A(), acc: A() };
  for (let i = 0; i < n; i++) { const p = P.xy(F[i].lat, F[i].lon); D.t[i] = F[i].t; D.x[i] = p[0]; D.y[i] = p[1]; D.acc[i] = isFinite(F[i].acc) ? F[i].acc : 15; }
  // height: the barometer's shape, pulled slowly towards GPS (the weather moves it); without one, GPS smoothed
  let off = NaN, last = NaN;
  // a barometer that stays put while GPS climbs is broken
  const range = (k) => { let a = Infinity, b = -Infinity; for (const f of F) if (isFinite(f[k])) { if (f[k] < a) a = f[k]; if (f[k] > b) b = f[k]; } return b - a; };
  const useBaro = F.some((f) => isFinite(f.baro)) && !(range("baro") < 8 && range("alt") > 120);
  for (let i = 0; i < n; i++) {
    const a = F[i].alt, b = useBaro ? F[i].baro : NaN;
    if (isFinite(b)) {
      if (isFinite(a)) { if (!isFinite(off)) off = median(F.slice(i, i + 60).map((f) => f.alt - f.baro)); else off += (a - b - off) * Math.min(.02, (D.t[i] - D.t[i - 1]) / 600); }
      last = b + (isFinite(off) ? off : 0);
    } else if (isFinite(a)) last = a;
    D.h[i] = last;
  }
  if (!useBaro) {
    const raw = D.h.slice();
    for (let i = 0; i < n; i++) { const w = []; for (let k = Math.max(0, i - 5); k <= Math.min(n - 1, i + 5); k++) if (Math.abs(D.t[k] - D.t[i]) < 12) w.push(raw[k]); D.h[i] = median(w); }
  }
  let first = 0; while (first < n && !isFinite(D.h[first])) first++;
  for (let i = 0; i < first; i++) D.h[i] = first < n ? D.h[first] : 0;
  // GPS counts height from another zero than maps do (up to 50 m apart in the Alps): line the day up with the ground
  if (height && n) {
    const d = [], b = area.box;
    for (let i = 0; i < n; i += Math.max(1, n / 600 | 0)) if (D.x[i] > b[0] && D.x[i] < b[2] && D.y[i] > b[1] && D.y[i] < b[3]) d.push(height(D.x[i], D.y[i]) - D.h[i]);
    const m = median(d); if (isFinite(m)) for (let i = 0; i < n; i++) D.h[i] += m;
  }
  // speed: the GPS chip's own (Doppler) where there is one; no single wild reading counts
  const raw = A();
  for (let i = 0; i < n; i++) {
    const dt = i ? D.t[i] - D.t[i - 1] : 0;
    raw[i] = F[i].v >= 0 ? F[i].v : dt > 0 && dt < 20 ? Math.hypot(D.x[i] - D.x[i - 1], D.y[i] - D.y[i - 1]) / dt : 0;
    if (D.acc[i] > 30 || raw[i] > 60) raw[i] = NaN;
    // some phones send the last position once more, with speed 0
    if (i && raw[i] === 0 && dt < 2 && D.x[i] === D.x[i - 1] && D.y[i] === D.y[i - 1] && raw[i - 1] > 1) raw[i] = NaN;
  }
  for (let i = 0; i < n; i++) { const m = median([i ? raw[i - 1] : NaN, raw[i], i < n - 1 ? raw[i + 1] : NaN]); D.v[i] = isFinite(m) ? m : 0; }
  return D;
}

/** the breaks somebody took with the button, as a set of the positions they came after */
function pauses(D, marks) {
  const own = new Set(); let from = 0;
  for (const [k, at] of marks || []) { if (k === "p") from = from || at; else if (from) { for (let i = 0; i < D.n - 1; i++) if (D.t[i + 1] > from && D.t[i] <= at && D.t[i + 1] - D.t[i] > 20 && Math.min(D.t[i + 1], at) - Math.max(D.t[i], from) > .5 * (D.t[i + 1] - D.t[i])) own.add(i); from = 0; } }
  return own;
}

// ---------- lifts ----------
function rides(D, area) {
  const { n, t, x, y, h, acc } = D, found = [];
  for (const L of area.lifts) {
    const k = KIND[L.type] || KIND.chair_lift, s = Area.cum(L.line), len = s[s.length - 1], bx = Area.bounds(L.line), pts = [];
    for (let i = 0; i < n; i++) {
      const tol = 26 + Math.min(acc[i], 30);
      if (x[i] < bx[0] - tol || x[i] > bx[2] + tol || y[i] < bx[1] - tol || y[i] > bx[3] + tol) continue;
      const q = Area.near(L.line, s, x[i], y[i]); if (q[0] <= tol) pts.push([i, q[1], q[0]]);
    }
    // stretches close to the cable; a hole without any signal (cabin, tunnel) doesn't end one, skiing off somewhere else does
    for (let from = 0, j = 1; j <= pts.length; j++) {
      if (j < pts.length) { const a = pts[j - 1][0], b = pts[j][0], dt = t[b] - t[a]; if (b - a > 4 ? dt <= 45 : dt <= 1500) continue; }
      legs(pts.slice(from, j)); from = j;
    }
    // up, down, up again beside the same cable: cut where the direction turns by more than 45 m
    function legs(p) {
      let a = 0, ext = 0, dir = 0, low = 0, high = 0;
      for (let j = 1; j < p.length; j++) {
        if (!dir) {
          if (p[j][1] <= p[low][1]) low = j; if (p[j][1] >= p[high][1]) high = j;
          if (p[high][1] - p[low][1] > 45) { dir = high > low ? 1 : -1; a = Math.min(low, high); ext = j; }
          continue;
        }
        const d = (p[j][1] - p[ext][1]) * dir;
        if (d >= 0) ext = j; else if (d < -45) { check(p, a, ext, dir); a = ext; dir = -dir; ext = j; }
      }
      if (dir) check(p, a, ext, dir);
    }
    function check(p, a, b, dir) {
      // without the wait at the bottom and the standing around at the top
      const s0 = p[a][1], s1 = p[b][1];
      for (let j = a, stop = b; j <= stop; j++) { const g = (p[j][1] - s0) * dir; if (g < 15) a = j; else if (g > 60) break; }
      for (let j = a; j <= b; j++) if ((s1 - p[j][1]) * dir <= 12) { b = j; break; }
      const i0 = p[a][0], i1 = p[b][0], go = Math.abs(p[b][1] - p[a][1]), dur = t[i1] - t[i0]; if (dur < 12 || b <= a) return;
      const v = go / dur, cover = go / len, down = h[i1] - h[i0] < -15;
      const ends = Math.min(p[a][1], len - p[a][1]) < 90 || Math.min(p[b][1], len - p[b][1]) < 90;
      if (v < k[0] * .75 || v > k[1] * 1.15) return;
      if (cover < .5 && !(go > 300 && ends)) return;
      let off = 0; for (let j = a; j <= b; j++) off += p[j][2]; off /= b - a + 1;
      if (down) {
        // riding down is steady and exactly under the cable; skiing down beside it is neither
        if (!k[2] || cover < .85 || off > 12 + median([...acc.slice(i0, i1 + 1)]) * .6) return;
        const st = []; for (let j = a, c = a; j <= b; j++) { const dt = t[p[j][0]] - t[p[c][0]]; if (dt >= 12) { st.push(Math.abs(p[j][1] - p[c][1]) / dt); c = j; } }
        const mv = st.filter((q) => q > .5), m = mv.reduce((q, w) => q + w, 0) / (mv.length || 1), sd = Math.sqrt(mv.reduce((q, w) => q + (w - m) ** 2, 0) / (mv.length || 1));
        if (mv.length > 3 && sd / m > .25) return;
        const sp = [...D.v.slice(i0, i1 + 1)].filter((q) => q > .5).sort((q, w) => q - w);
        if (sp.length > 20 && (sp[sp.length * 3 >> 2] - sp[sp.length >> 2]) / sp[sp.length >> 1] > .22) return;
      }
      found.push({ type: "lift", a: i0, b: i1, lift: L, down, score: Math.min(1, cover) * 60 - off * 1.5, gone: go });
    }
  }
  // two cables side by side: the one that fits best
  found.sort((p, q) => q.score - p.score);
  const keep = [];
  for (const f of found) {
    for (const k of keep) { if (f.a < k.a && f.b > k.b) f.b = f.a; else { if (f.a >= k.a && f.a < k.b) f.a = k.b; if (f.b > k.a && f.b <= k.b) f.b = k.a; } }
    if (f.b - f.a < 1 || t[f.b] - t[f.a] < .75 * f.gone / (KIND[f.lift.type] || KIND.chair_lift)[1]) continue;
    keep.push(f);
  }
  return keep;
}

/** going up straight and fast without a known lift: one the map doesn't have (or no map yet) */
function unknownLifts(D, a, b) {
  const { t, x, y, h } = D, out = []; let lo = a, hi = a;
  const flush = () => {
    const up = h[hi] - h[lo], dur = t[hi] - t[lo], far = Math.hypot(x[hi] - x[lo], y[hi] - y[lo]);
    if (up < 40 || dur < 30 || up / dur < .45 || far / dur < 1 || far / dur > 16) return;
    let path = 0, p = lo; for (let i = lo + 1; i <= hi; i++) if (t[i] - t[p] >= 15 || i === hi) { path += Math.hypot(x[i] - x[p], y[i] - y[p]); p = i; }
    if (far / path > .9) out.push({ type: "lift", a: lo, b: hi, lift: null, down: false, gone: far });
  };
  for (let i = a + 1; i <= b; i++) {
    if (h[i] > h[hi]) hi = i;
    if (h[i] < h[hi] - 10 || t[i] - t[hi] > 400) { flush(); lo = hi = i; }
    else if (h[i] <= h[lo] + 2 && hi - lo < 2) lo = hi = i;
    else if (h[i] <= h[lo] + 2 && h[hi] - h[lo] < 10) lo = hi = i;              // still at the bottom: the wait isn't the ride
  }
  flush(); return out;
}

// ---------- standing still ----------
function stays(D, a, b) {
  const { t, x, y, acc, own } = D, still = [];
  const put = (i, j) => { const l = still[still.length - 1]; if (l && i <= l[1]) l[1] = Math.max(l[1], j); else still.push([i, j]); };
  for (let i = a, j = a; i < b; i++) {
    const gap = t[i + 1] - t[i];
    if (own.has(i)) { put(i, i + 1); continue; }
    if (gap > 150) { if (Math.hypot(x[i + 1] - x[i], y[i + 1] - y[i]) < 90) put(i, i + 1); continue; }      // no signal inside, out again next to it
    if (j < i) j = i; while (j < b && t[j] < t[i] + 45 && t[j + 1] - t[j] <= 150) j++;
    const l = still[still.length - 1];
    if (t[j] - t[i] < 40) { if (l && l[1] >= i) put(i, j); continue; }
    if (Math.hypot(x[j] - x[i], y[j] - y[i]) < 22 + Math.min(acc[i], 45) * .8) put(i, j);
  }
  const mid = (p, q) => { const xs = [], ys = [], ac = [], e = Math.max(1, (q - p) / 400 | 0); for (let i = p; i <= q; i += e) { xs.push(x[i]); ys.push(y[i]); ac.push(acc[i]); } return [median(xs), median(ys), median(ac)]; };
  const out = [];
  for (const s of still) {
    const c = mid(s[0], own.has(s[1] - 1) && s[1] > s[0] ? s[1] - 1 : s[1]), l = out[out.length - 1];
    if (l && t[s[0]] - t[l.b] < 90 && Math.hypot(c[0] - l.c[0], c[1] - l.c[1]) < 60) { l.b = Math.max(l.b, s[1]); l.c = mid(l.a, l.b); }
    else out.push({ a: s[0], b: s[1], c });
  }
  for (const s of out) for (const i of own) if (i >= s.a && i < s.b) s.own = true;
  return out.filter((s) => s.own || t[s.b] - t[s.a] >= STAY);
}
/** the restaurant at a position c = [x, y, accuracy]: {p, d} with d = metres from its walls */
function placeAt(area, c) {
  let best = null, bd = 25 + Math.min(c[2], 30) * .8;
  for (const p of area ? area.places : []) {
    if (Math.abs(p.x - c[0]) > 250 || Math.abs(p.y - c[1]) > 250) continue;
    const poly = p.poly && p.poly.length > 2;
    const d = poly ? (Area.inside(p.poly, c[0], c[1]) ? 0 : Area.near(p.poly, Area.cum(p.poly), c[0], c[1])[0]) : Math.max(0, Math.hypot(p.x - c[0], p.y - c[1]) - 15);
    if (d < bd || (best && d === bd && poly && !best.p.poly)) { bd = d; best = { p, d }; }
  }
  return best;
}

// ---------- runs ----------
function runStats(D, a, b) {
  const { t, x, y, h, v } = D; let far = 0, drop = 0, top = h[a], max = 0, maxAt = a, idle = 0, p = a, skiFar = 0, skiSecs = 0;
  for (let i = a + 1; i <= b; i++) {
    if (t[i] - t[p] >= 3 || i === b) { const d = Math.hypot(x[i] - x[p], y[i] - y[p]); if (d > 3) far += d; p = i; }
    if (h[i] > top) top = h[i]; else if (top - h[i] > 4 || i === b) { drop += top - h[i]; top = h[i]; }
    if (v[i] > max) { max = v[i]; maxAt = i; }
    if (v[i] < .8) idle += t[i] - t[i - 1];
    if (v[i] >= 2.5) { const s = Math.min(5, t[i] - t[i - 1]); skiFar += v[i] * s; skiSecs += s; }   // the average speed: without walking to the lift and standing (Link.kt does the same)
  }
  return { far, drop, max, maxAt, idle, skiFar, skiSecs };
}
const lines = new WeakMap();
function pistes(D, area, a, b) {
  const { x, y } = D, hit = new Map(), every = Math.max(1, Math.round((b - a) / 120)); let n = 0, on = 0;
  if (!lines.has(area)) lines.set(area, area.runs.filter((r) => !r.area).map((r) => ({ r, s: Area.cum(r.line), b: Area.bounds(r.line, 40) })));
  for (let i = a; i <= b; i += every) {
    let best = null, bd = 38; n++;
    for (const q of lines.get(area)) { if (x[i] < q.b[0] || y[i] < q.b[1] || x[i] > q.b[2] || y[i] > q.b[3]) continue; const d = Area.near(q.r.line, q.s, x[i], y[i])[0]; if (d < bd) { bd = d; best = q.r; } }
    if (best) { on++; const name = best.name || best.ref, k = name + "|" + best.diff, e = hit.get(k) || { name, diff: best.diff, n: 0 }; e.n++; hit.set(k, e); }
  }
  const all = [...hit.values()], main = all.slice().sort((p, q) => q.n - p.n)[0];
  return { share: on / Math.max(1, n), names: [...new Set(all.filter((e) => e.name && e.n >= Math.max(2, n * .14)).map((e) => e.name))].slice(0, 3), diff: main ? main.diff : "" };
}

function day(fixes, area, height) {
  const D = prepare(fixes, area, height); D.own = pauses(D, fixes.marks); const { n, t, h, x, y } = D, segs = [];
  const st = { max: 0, maxAt: 0, drop: 0, far: 0, runs: 0, lifts: 0, start: 0, end: 0, top: 0, time: { run: 0, lift: 0, queue: 0, food: 0, rest: 0 } }, out = { segs, D, stats: st };
  if (n < 2) return out;
  const by = (p, q) => p.a - q.a;
  const gaps = (list, a, b) => { const r = []; let at = a; for (const s of list) { if (s.a > at) r.push([at, s.a]); at = Math.max(at, s.b); } if (at < b) r.push([at, b]); return r; };
  let L = area ? rides(D, area).sort(by) : [];
  for (const [a, b] of gaps(L, 0, n - 1)) L = L.concat(unknownLifts(D, a, b));
  L.sort(by);
  const S = [];
  for (const [a, b] of gaps(L, 0, n - 1)) {
    const here = [];
    for (const s of stays(D, a, b)) {
      const f = placeAt(area, s.c), dur = t[s.b] - t[s.a], next = L.find((l) => l.a >= s.b), l = here[here.length - 1];
      // standing at the bottom of the lift that is taken next is its queue, also with a restaurant next door
      let line = false;
      if (next && t[next.a] - t[s.b] < 120 && dur < 1200) { const p = [x[next.a], y[next.a]], q = next.lift && next.lift.line, o = (c) => Math.hypot(c[0] - p[0], c[1] - p[1]), e = q ? (o(q[0]) <= o(q[q.length - 1]) ? q[0] : q[q.length - 1]) : p; line = Math.hypot(e[0] - s.c[0], e[1] - s.c[1]) < 45; }
      const food = f && dur >= MEAL && !(line && f.d > 0) ? f.p : null;
      if (l && food && l.place === food && t[s.a] - t[l.b] < 420) { l.b = s.b; continue; }
      here.push({ type: food ? "food" : "rest", a: s.a, b: s.b, place: food, line: line && !s.own, own: s.own });
    }
    S.push(...here.filter((s) => s.type === "food" || s.own || !s.line));                       // a stop on the piste is a break too
  }
  const fixed = L.concat(S).sort(by);
  // the queue: from coming to a stop near the station until boarding
  fixed.forEach((l, k) => {
    if (l.type !== "lift") return;
    const from = k ? fixed[k - 1].b : 0; let i = l.a;
    while (i > from && t[l.a] - t[i - 1] < 20 && D.v[i] > 1) i--;                // the first metres of the ride itself
    while (i > from && t[l.a] - t[i - 1] < 3600 && Math.hypot(x[i - 1] - x[l.a], y[i - 1] - y[l.a]) < 70 && D.v[i - 1] < 2.2) i--;
    l.q = i; l.queue = t[l.a] - t[i];
  });
  const runs = [];
  for (const [a, b] of gaps(fixed.map((s) => ({ a: s.type === "lift" ? s.q : s.a, b: s.b })), 0, n - 1)) {
    const parts = []; let from = a;                                             // not recorded for a while: nothing is known about that time
    for (let i = a + 1; i <= b; i++) if (t[i] - t[i - 1] > 180) { parts.push([from, i - 1]); from = i; }
    parts.push([from, b]);
    for (let [c, d] of parts) {
      while (c < d && D.v[c] < 1) c++; while (d > c && D.v[d] < 1) d--;
      if (d - c < 5) continue;
      const r = runStats(D, c, d), dur = t[d] - t[c];
      if (r.drop < 20 || r.max < 2.5) continue;
      if (r.far > 2500 && r.drop / r.far < .03 && r.far / dur > 6) continue;     // the bus or car along the valley
      const ps = area ? pistes(D, area, c, d) : { names: [], diff: "", share: 1 };
      if (area && area.runs.length && ps.share < .2 && r.drop / Math.max(1, r.far) < .12) continue;   // away from the pistes and as gentle as a road: the bus or car
      runs.push(Object.assign({ type: "run", a: c, b: d }, r, ps));
    }
  }
  const T = st.time;
  for (const s of fixed.concat(runs).sort(by)) {
    const o = { type: s.type, a: s.a, b: s.b, t0: t[s.a], t1: t[s.b], dur: t[s.b] - t[s.a] };
    if (s.type === "run") {
      // after a short stop on the way down it is the same run, not a new one
      const prev = segs[segs.length - 1], same = prev && prev.type === "rest" && prev.dur < LONG && segs.length > 1 && segs[segs.length - 2].type === "run";
      Object.assign(o, { no: same ? segs[segs.length - 2].no : ++st.runs, names: s.names, diff: s.diff, far: s.far, drop: s.drop, max: s.max, maxAt: s.maxAt, avg: s.far / Math.max(1, o.dur - s.idle), idle: s.idle, skiFar: s.skiFar, skiSecs: s.skiSecs });
      st.far += s.far; st.drop += s.drop; T.run += o.dur; if (s.max > st.max) { st.max = s.max; st.maxAt = s.maxAt; }
    } else if (s.type === "lift") {
      Object.assign(o, { name: s.lift ? s.lift.name : "", kind: s.lift ? s.lift.type : "", id: s.lift ? s.lift.id : 0, down: s.down, queue: s.queue, rise: s.lift && height && isFinite(height(x[s.b], y[s.b]) - height(x[s.a], y[s.a])) ? height(x[s.b], y[s.b]) - height(x[s.a], y[s.a]) : h[s.b] - h[s.a], far: s.gone });
      st.lifts++; T.lift += o.dur; T.queue += o.queue;
    } else if (s.type === "food") { Object.assign(o, { name: s.place.name, kind: s.place.kind, id: s.place.id }); T.food += o.dur; }
    else T.rest += o.dur;
    segs.push(o);
  }
  st.start = t[0]; st.end = t[n - 1]; st.top = Math.round(h.reduce((m, q) => Math.max(m, q), -Infinity));
  return out;
}

/** what is happening right now: the last thing of the day if it is still going on */
function now(d) {
  const { D, segs } = d, i = D.n - 1; if (i < 0) return { type: "wait" };
  const s = segs[segs.length - 1], t = D.t[i];
  if (s && t - s.t1 < 25 && (s.type !== "run" || D.v[i] > .8)) return { type: s.type, seg: s, dur: t - s.t0 };
  return { type: D.v[i] > 1.5 ? "move" : "still" };
}
return { parse, prepare, day, now, KIND };
});
