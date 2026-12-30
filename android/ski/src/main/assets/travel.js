"use strict";
// Car, bus and train against skiing. Travel.kt does exactly the same while a day is recorded: change both, test/ski-tracks holds them together.
// Whoever records is skiing until something else is clear: a run lost to a car is the worse fault. Every five seconds of a day become one sample,
// each sample gets a number: above 0 it speaks for a vehicle, below 0 for skis, and 0 where nobody knows (weak GPS, no map, no sensors).
//   - the map: along a road or railway with the slope beside it speaks for a vehicle; on or near a slope, or where the known roads are elsewhere, for skis.
//   - an engine: a skier loses height or speed all the time (friction, wind). Whoever keeps going fast on the flat or uphill is driven. Wind on the
//     phone's barometer looks the same, so this counts little, and nothing on a slope.
//   - the motion sensors (#m lines, Motion.kt), where the phone has them: legs and snow speak for skis, a smooth ride a little for a vehicle.
//   - steep ground (more than 17 %) and swinging from side to side speak for skis; along a lift's cable is a lift.
// Then the likeliest order of stretches is searched for. Nobody changes between skis and a seat without standing, so a change costs little at a stop
// and very much on the way, more into a vehicle than out of it, most of all soon after a lift went up. What comes out as a vehicle must last, and must have
// been on roads (spans). It stays a guess: what is close is marked as not sure, and what somebody corrects by hand (#k in the file) always wins.
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.Travel = make(); })(this, function () {
const STEP = 5, KY = 111195, G2 = 19.62;

// the prices: into a vehicle at a stop, on the way, and more within 10 minutes of the top of a lift; back on skis at a stop, on the way; at the start
const IN = 14, ONWAY = 45, LIFTED = 12, OUT = 5, BACK = 16, FIRST = 6, LONG = 100, FAR = 90;

/** near(lat, lon) -> metres to the nearest [slope, lift, road or railway] (Infinity: none close); near.slopes, near.roads: does the map know any at all? */
/** what the motion sensors say: -1 skis, 1 a smooth ride, 0 nobody knows. Motion.kt has the same limits. They come from made-up signals, not from a slope yet */
const lively = (r, g) => (g < 0 ? r > 3.5 : r > 1.6 && g > 30), calm = (r, g) => g >= 0 && g <= 8 && r < .6;
/** motion: Map(second -> [second, rough, tilt or -1, the turns]), every two seconds */
function moved(motion, a, b) { let r = 0, g = 0, n = 0; if (motion && motion.size) for (let k = Math.floor(a / 2) * 2; k <= b; k += 2) { const m = motion.get(k); if (m) { r += m[1]; g += m[2]; n++; } } return !n ? 0 : lively(r / n, g / n) ? -1 : calm(r / n, g / n) ? 1 : 0; }
function make(near, motion) {
  const T = [], X = [], Y = [], HB = [], HA = [], V = [], ACC = [], W = [], S = [], LA = [], LO = [], S0 = [], S1 = []; const M = [];          // one entry per sample
  let bin = null, last = null, kx = 0, la0 = 0, lo0 = 0, head = NaN, e = null, eng = null, R = null, UP = null;             // R: 1 on a road, 2 far from everything the map has; UP: on a lift going up
  function close() {
    const b = bin; bin = null; if (!b || !b.n) return; const k = T.length, x = b.x / b.n, y = b.y / b.n; S0.push(b.s0); S1.push(b.s1);
    T.push(b.t / b.n); X.push(x); Y.push(y); HB.push(b.nb === b.n ? b.hb / b.nb : NaN); HA.push(b.na ? b.ha / b.na : NaN); V.push(b.nv ? b.v / b.nv : 0); ACC.push(b.acc / b.n); W.push(b.swing - Math.abs(b.turn));
    LA.push(b.la / b.n); LO.push(b.lo / b.n); S.push(k ? S[k - 1] + (T[k] - T[k - 1] > 15 ? 0 : Math.hypot(x - X[k - 1], y - Y[k - 1])) : 0); e = null;
  }
  /** one position, as parse() gives it */
  function add(f) {
    if (!(f.acc <= 40)) return; if (!kx) { la0 = f.lat; lo0 = f.lon; kx = KY * Math.cos(la0 * Math.PI / 180); }
    const x = (f.lon - lo0) * kx, y = (f.lat - la0) * KY, dt = last ? f.t - last.t : 0, d = last ? Math.hypot(x - last.x, y - last.y) : 0;
    if (bin && f.t - bin.from >= STEP) close(); if (!bin) bin = { from: f.t, n: 0, t: 0, x: 0, y: 0, la: 0, lo: 0, hb: 0, nb: 0, ha: 0, na: 0, v: 0, nv: 0, acc: 0, swing: 0, turn: 0, s0: 0, s1: 0 };
    const v = f.v >= 0 && f.v < 60 ? f.v : dt > 0 && dt < 20 && d / dt < 60 ? d / dt : NaN, b = bin; if (v < .5) { b.s0 = b.s0 || f.t; b.s1 = f.t; }
    b.n++; b.t += f.t; b.x += x; b.y += y; b.la += f.lat; b.lo += f.lon; b.acc += f.acc; if (isFinite(f.baro)) { b.hb += f.baro; b.nb++; } if (isFinite(f.alt)) { b.ha += f.alt; b.na++; } if (isFinite(v)) { b.v += v; b.nv++; }
    // the swing: turning left and right again; a hairpin only turns one way
    if (d > 3 && dt < 4) { const h = Math.atan2(x - last.x, y - last.y) * 180 / Math.PI; if (isFinite(head)) { const q = ((h - head + 540) % 360) - 180; b.swing += Math.abs(q); b.turn += q; } head = h; } else if (dt >= 4) head = NaN;
    last = { t: f.t, x, y };
  }
  /** the samples that were driven by an engine: over 400 or 1200 m less height and speed was lost than skis need */
  function engines() {
    const n = T.length, on = new Uint8Array(n);
    for (const w of [400, 1200]) for (let k = 1, i = 0, hole = 0; k < n; k++) {
      if (T[k] - T[k - 1] > 15) hole = k; if (i < hole) i = hole; while (i < k && S[k] - S[i + 1] >= w) i++;
      const d = S[k] - S[i]; if (d < w || d / (T[k] - T[i]) < 6) continue;
      // wind and a tight jacket shift the pressure with the speed, so a change of speed makes the barometer unsure, and GPS always is
      const dv = V[i] * V[i] - V[k] * V[k], speed = dv / G2, need = .012 * d, b = HB[i] - HB[k] + speed, a = HA[i] - HA[k] + speed;
      if (isFinite(b) ? b < need - 5 - .04 * Math.abs(dv) && !(a > need + 2) : a < need - 15) on.fill(1, i, k + 1);
    }
    return on;
  }
  /** the number of each sample */
  function weigh() {
    if (e) return e; const n = T.length, o = new Float64Array(n); eng = engines(); R = new Uint8Array(n); UP = new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      if (V[k] < 1.5) continue; if (!M[k]) M[k] = near ? near(LA[k], LO[k]) : [Infinity, Infinity, Infinity]; const [s, l, r] = M[k], tol = Math.min(ACC[k], 20) * .4, road = r < 8 + tol, slope = s < 45 && !(road && s > r + 12);
      let i = k; while (i > 0 && S[k] - S[i] < 80 && T[k] - T[i - 1] < 60) i--; const d = S[k] - S[i], H = isFinite(HB[i]) && isFinite(HB[k]) ? HB : HA, g = d >= 60 ? (H[i] - H[k]) / d : 0, up = T[k] > T[i] ? (H[k] - H[i]) / (T[k] - T[i]) : 0;
      if (l < 14 + tol && l <= r + 5) { o[k] = -.5; if (up > .5) UP[k] = 1; continue; }
      if (eng[k] && !road && up >= .45) continue;                                // up without a road: a lift the map doesn't have
      let q = 0; R[k] = r < 14 + tol && !(s < 12) ? 1 : s > FAR && r > FAR ? 2 : 0;
      if (road && !slope) q = eng[k] ? 2 : 1.2;
      else if (s < 45) q = -1.2;
      else if (near && near.roads && r <= FAR) q = r > 60 ? -.8 : r > 14 + tol ? -.4 : 0;                       // the roads are known here, and this isn't one
      else if (eng[k]) q = .8;
      if (Math.abs(g) > .17) q -= 2; else if (s < 45 && g > .1) q -= .4;
      if (V[k] > 4 && W[k] + (k ? W[k - 1] : 0) > 120 && ACC[k] < 10) q -= .8;
      // the sensors only help: they never outweigh the map or steep ground
      if (V[k] > 3) { const m = moved(motion, T[k] - STEP / 2, T[k] + STEP / 2); if (m < 0) q -= .8; else if (m > 0 && V[k] > 4 && q > 0) q += .4; }
      o[k] = q;
    }
    return (e = o);
  }
  const mean = (a, b) => { let s = 0, m = 0, on = 0; const o = weigh(); for (let k = 0; k < T.length; k++) if (T[k] >= a && T[k] <= b && V[k] >= 1.5) { s += o[k]; m++; if (o[k] > 0) on += o[k]; } return { mean: m ? s / m : 0, sum: s, plus: on, n: m }; };
  /** where one may have changed: after 15 seconds of standing or walking, or a hole of more than a minute */
  function gates() {
    const n = T.length, g = new Uint8Array(n); let slow = 0;
    for (let k = 0; k < n; k++) { if (k && T[k] - T[k - 1] > 60) { g[k] = 1; slow = 0; } if (slow >= 3) g[k] = 1; slow = V[k] < 2 ? slow + 1 : V[k] < 4 && slow >= 3 ? slow : 0; }
    return g;
  }
  /** one gets in and out standing: the second at which a stretch begins and ends at the nearest stop up to a minute away, if nothing on the way there looks like skis */
  function edge(o, k, by) {
    for (let i = k, p = k + by; p >= 0 && p < T.length && Math.abs(T[p] - T[k]) <= 60 && Math.abs(T[p] - T[i]) <= 15; i = p, p += by) { const z = by < 0 ? S1[p] : S0[p]; if (z) return z; if (V[p] < 1.5) return T[i] + by * STEP / 2; if (o[p] <= -.8) break; }
    return T[k] + by * STEP / 2;
  }
  /** was it driven? Mostly on roads, where the map has them; else mostly by an engine and away from the slopes */
  function driven(i, j) {
    let n = 0, on = 0, off = 0, by = 0; for (let k = i; k <= j; k++) { if (V[k] < 1.5) continue; n++; if (R[k] === 1) on++; else if (R[k] !== 2) off++; if (eng[k]) by++; }
    return near && near.roads && on + off > 0 ? on >= .6 * (on + off) && (on >= 8 || by >= .4 * n) : near && near.slopes ? by >= .5 * n && off <= .4 * n : by >= .85 * n && S[j] - S[i] >= 1500;
  }
  /** the stretches in a vehicle: [{a, b, sure}], seconds; open: the last one still goes on */
  function spans() {
    if (bin && bin.n && last && last.t - bin.from >= STEP - 1.5) close(); const o = weigh(), n = T.length, back = [new Uint8Array(n), new Uint8Array(n)], gate = gates(); let c = [0, FIRST], top = -1e9;
    for (let k = 0; k < n; k++) {
      if (UP[k]) top = T[k]; const g = k > 0 && gate[k], into = (g ? IN : ONWAY) + (T[k] - top < 600 ? LIFTED : 0), out = g ? OUT : BACK, a = c[1] + out < c[0], b = c[0] + into < c[1];
      back[0][k] = a ? 1 : 0; back[1][k] = b ? 0 : 1; c = [(a ? c[1] + out : c[0]) + Math.max(0, o[k]), (b ? c[0] + into : c[1]) + Math.max(0, -o[k])];
    }
    const out = []; let s = c[1] < c[0] ? 1 : 0, to = n - 1;
    for (let k = n - 1; k >= 0; k--) { const p = back[s][k]; if (p !== s || k === 0) { if (s === 1) { const from = p === 1 ? 0 : k; out.unshift({ i: from, j: to }); } to = k - 1; s = p; } }
    return out.map((q) => {
      while (q.i < q.j && V[q.i] < 1.5) q.i++; const open = q.j === n - 1; while (q.j > q.i && V[q.j] < 1.5) q.j--; const a = T[q.i] - STEP / 2, b = T[q.j] + STEP / 2, m = mean(a, b);
      return { a: edge(o, q.i, -1), b: open ? b : edge(o, q.j, 1), sure: m.sum >= 25 && m.mean >= .6, open, far: S[q.j] - S[q.i], long: b - a, ok: driven(q.i, q.j) };
    }).filter((q) => q.long >= LONG && q.far >= 500 && q.ok).map(({ long, ok, ...q }) => q);
  }
  /** is it clear that this stretch was skied? */
  const skied = (a, b) => { const m = mean(a, b); return !(near && (near.slopes || near.roads)) ? m.plus < 6 : m.mean < -.25 || m.plus < 2; };
  return { add, spans, skied };
}
/** what somebody corrected by hand goes over the guess. fixes: [[from, to, "c" vehicle or "s" skis]...], the later one counts */
function correct(spans, fixes) {
  let out = spans.slice(), ski = []; const cut = (l, a, b) => l.flatMap((q) => (q.b <= a || q.a >= b ? [q] : [Object.assign({}, q, { b: a, open: false }), Object.assign({}, q, { a: b })].filter((p) => p.b - p.a > 1)));
  for (const [a, b, k] of fixes || []) { out = cut(out, a, b); ski = cut(ski, a, b); if (k === "c") out.push({ a, b, sure: true, own: true }); else ski.push({ a, b }); }
  return { spans: out.sort((p, q) => p.a - q.a), ski };
}
return { make, correct, moved };
});
