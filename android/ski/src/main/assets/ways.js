"use strict";
// Which slopes somebody skied, one after the other, worked out from the recorded positions and the map. Ways.kt does exactly the same while
// a day is recorded: change both, test/ski-ways.js holds them together. The rows of "Last slopes" and the slope somebody is on now come from it.
//   - every 8 metres the distances to the slopes around are compared. Another slope than the one before has to be clearly closer, and stay so for
//     a while (metres closer times metres skied): so a crossing, a slope side by side or a jumping GPS changes nothing. With weak GPS it takes longer.
//     Once it is clear, the change counts from where it began.
//   - further than about 45 m from every slope is "off the slopes": no name is guessed.
//   - going up is a lift, and the next slope begins at its top.
// Slopes only crossed or touched (less than 80 m) get no row; the map's pieces of one slope (the same number or name) are one.
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.Ways = make(); })(this, function () {
const EVERY = 8, SEE = 70, OFF = 45, SURE = 700, KY = 111195, SHORT = 80, WIDE = 300, BREAK = 600;
const number = (s) => /^[a-z]{0,2}\d{1,3}[a-z]?$/i.test(s);
/** a slope as the map has it: its number, its name (the first of several), every word it is known by */
function slope(name, ref, diff) {
  const all = (name || "").split(/\s*[,;]\s*/).filter(Boolean), no = (ref || "").trim() || all.find(number) || "";
  return { kind: "slope", no, name: all.find((n) => !number(n)) || "", diff: diff || "", words: new Set(all.concat(no || [])), key: [name, ref, diff].join("|") };
}
/** the same slope? A number or a name in common, and no two different numbers; without any, the same colour */
function same(a, b) {
  if (a.kind !== b.kind) return false; if (a.kind !== "slope") return true; if (!a.words.size || !b.words.size) return !a.words.size && !b.words.size && a.diff === b.diff;
  if (a.no && b.no) return a.no === b.no; for (const w of b.words) if (a.words.has(w)) return true; return false;
}
/** look(lat, lon) -> [{s: slope(...) or {kind: "lift", key}, d: metres}...] within 70 m */
function make(look) {
  const T = [], LA = [], LO = [], V = [], ACC = [], H = [], L = [], CUT = new Set(), JUMP = new Set(), off = { kind: "off" }, up = { kind: "up" }, lift = { kind: "lift" };
  let done = 0, cur = null, at = -1, free = 0, score = new Map(), rising = false, top = 0, cut = false, lt = 0, baro = false;
  const metres = (i, j) => Math.hypot((LA[i] - LA[j]) * KY, (LO[i] - LO[j]) * KY * Math.cos(LA[j] * Math.PI / 180));
  /** what comes next has nothing to do with what was before: another part of the day, or after the car */
  function part() { cut = true; }
  function add(f) {                                                                 // higher up after a while without reception: that was a lift
    if (!(f.acc <= 40) || f.t <= lt) return; const n = T.length, b = isFinite(f.baro), y = b ? f.baro : f.alt, since = n ? f.t - T[n - 1] : 0, fresh = cut || !n || since >= BREAK || since >= 20 && b === baro && y - H[n - 1] >= (b ? 20 : 40); if (fresh) { CUT.add(n); cut = false; } lt = f.t;
    T.push(f.t); LA.push(f.lat); LO.push(f.lon); ACC.push(f.acc); L.push(null);
    const dt = n ? f.t - T[n - 1] : 0; V.push(f.v >= 0 && f.v < 60 ? f.v : !fresh && dt > 0 && dt < 20 ? Math.min(60, metres(n, n - 1) / dt) : 0);
    // another height all at once is no lift: the sensor began, or changed
    const h = fresh ? NaN : H[n - 1], hop = isFinite(y) && !fresh && (b !== baro || Math.abs(y - h) > 60 && dt < 20); H.push(!isFinite(y) ? h : !isFinite(h) || hop ? y : h + (y - h) * (b ? .5 : .15)); if (hop) JUMP.add(n); if (isFinite(y)) baro = b;
  }
  function reset(i) { cur = null; at = i; free = 0; score = new Map(); }
  /** the slope at sample i, when it is not on the way up */
  function weigh(i) {
    L[i] = cur; const w = Math.min(60, metres(i, at)); if (w < EVERY) return; const from = at + 1; at = i; free += w;
    const seen = look(LA[i], LO[i]), wide = Math.max(0, ACC[i] - 10) * .5, far = OFF + wide, cost = (q) => q.d + (q.s.kind === "lift" ? 12 : q.s.words.size ? 0 : 3);
    let d = far; if (cur && cur !== off) { d = SEE + wide; for (const q of seen) if (same(cur, q.s)) { const c = cost(q); if (c < d) { d = c; if (cur.kind === "slope") { cur.no = cur.no || q.s.no; cur.name = cur.name || q.s.name; for (const x of q.s.words) cur.words.add(x); } } } }
    const now = new Map(); for (const q of seen) { if (cur && same(cur, q.s)) continue; const k = q.s.kind === "lift" ? "lift" : q.s.key, c = cost(q), o = now.get(k); if (!o || c < o.c) now.set(k, { c, s: q.s }); }
    if (cur !== off && cur) now.set("off", { c: far, s: off });
    for (const [k, o] of score) if (!now.has(k)) now.set(k, { c: SEE + wide, s: o.s });
    let best = null; const next = new Map();
    for (const [k, o] of now) { const was = score.get(k), g = Math.max(-20, Math.min(cur ? 20 : 45, d - o.c - 4)) * w, s = (was ? was.v : 0) + g; if (s <= 0) continue; const q = { v: s, from: was ? was.from : from, s: o.s }; next.set(k, q); if (!best || s > best.v) best = q; }
    score = next;
    // nothing known yet and two slopes about equally near: a little longer
    let two = 0; if (!cur && best) for (const o of next.values()) if (!same(o.s, best.s) && o.v > two) two = o.v; const sure = SURE * Math.max(1, ACC[i] / 8);
    if (best && best.v > sure && (best.v > two * 1.25 || best.v > 5 * sure)) { cur = best.s.kind === "slope" ? Object.assign({}, best.s, { words: new Set(best.s.words) }) : best.s.kind === "lift" ? lift : off; score = new Map(); for (let k = best.from; k <= i; k++) L[k] = cur; }
    else if (!cur && free >= 150 && !best) { cur = off; for (let k = i; k >= 0 && !L[k]; k--) { L[k] = off; if (CUT.has(k)) break; } }
  }
  /** goes on with the samples that came since; ready(lat, lon): is the map there already? */
  function run(ready) {
    for (; done < T.length; done++) {
      const i = done; if (ready && !ready(LA[i], LO[i])) return; if (CUT.has(i)) { rising = false; reset(i); }
      let j = i; while (j > 0 && !CUT.has(j) && !JUMP.has(j) && T[i] - T[j] < 40) j--;
      if (!rising) {
        if (T[i] - T[j] >= 40 && H[i] - H[j] >= Math.max(12, .3 * (T[i] - T[j]))) {                   // up for 40 seconds: since the lowest point of the last two minutes
          let low = i, k = i; while (k > 0 && !CUT.has(k) && !JUMP.has(k) && T[i] - T[k] < 120) { k--; if (L[k] === up) break; if (H[k] < H[low]) low = k; } rising = true; top = i; for (k = low + 1; k <= i; k++) L[k] = up;
        } else weigh(i);
      } else {
        L[i] = up; if (JUMP.has(i) || H[i] >= H[top]) top = i; else if (H[i] <= H[top] - 5) { rising = false; reset(top); for (let k = top + 1; k <= i; k++) weigh(k); }
      }
    }
  }
  /** the slopes so far, the oldest first: {no, name, diff, off, from, to, far, top}. off: away from the slopes of the map */
  function list() {
    const all = []; for (let i = 0; i < done; i++) { const s = L[i] || off, p = all[all.length - 1]; if (p && !CUT.has(i) && (p.s === s || same(p.s, s))) { p.b = i; p.part.push(s); } else all.push({ s, a: i, b: i, cut: CUT.has(i), part: [s] }); }
    const count = (q) => { let far = 0, t = 0, a = q.a, b = q.b; while (a < b && V[a] < 1) a++; while (b > a && V[b] < 1) b--; let p = a; for (let i = a; i <= b; i++) { if (T[i] - T[p] >= 3 || i === b) { const m = metres(i, p); if (m > 3) far += m; p = i; } if (ACC[i] < 20 && V[i] > t) t = V[i]; } return Object.assign(q, { a, b, far, top: t }); };
    const out = []; let wall = true;
    for (const q of all) {
      if (q.cut) wall = true; const s = q.s, o = count(q);
      if (s.kind === "up" ? H[q.b] - H[q.a] >= 20 : s.kind === "lift" && o.far >= 100) { wall = true; continue; }
      if (s.kind === "up" || s.kind === "lift" || o.top < 3 || (s.kind === "off" ? o.far < WIDE : o.far < SHORT || T[o.b] - T[o.a] < 8)) continue;
      const p = out[out.length - 1]; if (p && !wall && same(p.s, s) && T[o.a] - T[p.b] < BREAK) { p.b = o.b; p.part = p.part.concat(o.part); count(p); } else out.push(o); wall = false;
    }
    return out.map((q) => {
      const n = new Map(); let diff = "", no = "", name = ""; for (const s of q.part) if (s.kind === "slope") { no = no || s.no; name = name || s.name; n.set(s.diff, (n.get(s.diff) || 0) + 1); } let m = 0; for (const [k, v] of n) if (v > m) { m = v; diff = k; }
      return { no, name, diff, off: q.s.kind === "off", from: T[q.a], to: T[q.b], far: q.far, top: q.top };
    });
  }
  /** where somebody is now: a slope, off = away from all of them, null = on a lift, or not clear yet */
  const now = () => (!done || rising || !cur || cur.kind === "lift" ? null : { no: cur.no || "", name: cur.name || "", diff: cur.diff || "", off: cur === off });
  return { add, part, run, list, now };
}
/** in words */
const title = (q, known = true) => (q.off ? (known ? "Off the slopes" : "Slope not known") : q.name || (q.no ? "Slope " + q.no : "Slope without a name"));
return { make, slope, same, title };
});
