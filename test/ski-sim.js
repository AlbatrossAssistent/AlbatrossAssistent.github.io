"use strict";
// A made-up day on skis for test/ski.js: rides, runs, queues and restaurant stops as the recorder would have written them, with
// wandering GPS, poor reception indoors and no reception in a tunnel.
const Area = require("../android/ski/src/main/assets/area.js");
module.exports = function sim(area, height, plan, opt = {}) {
  let seed = opt.seed || 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), g = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7;
  const P = Area.proj(area.lat0, area.lon0), out = [], truth = [];
  let t = opt.t0 || 1766220000, pos = null, ex = 0, ey = 0;
  const put = (x, y, v, noise = 3, acc = 5) => {
    ex = ex * .97 + g() * noise * .24; ey = ey * .97 + g() * noise * .24;
    const [la, lo] = P.ll(x + ex, y + ey), h = height(x, y);
    out.push([t.toFixed(1), la.toFixed(6), lo.toFixed(6), (h + 48 + g() * 5).toFixed(1), Math.max(0, v + g() * .25).toFixed(2), acc.toFixed(1), opt.baro === false ? "" : (h - 30 + (t % 86400) / 4000 + g() * .3).toFixed(1)].join(","));
    t++;
  };
  const still = (x, y, sec, noise, acc) => { for (let i = 0; i < sec; i++) put(x, y, 0, noise, acc); };
  const go = (line, speed) => { const s = Area.cum(line), L = s[s.length - 1]; let d = 0, i = 0; while (d < L) { const v = speed(d, L, i++); put(...Area.along(line, s, d), v); d += v; } pos = line[line.length - 1]; };
  const reach = (p, v = 1.4) => { if (pos && Math.hypot(pos[0] - p[0], pos[1] - p[1]) > 8) go([pos, p], () => v); pos = p; };
  for (const a of plan) {
    if (a.lift) {
      const L = area.lifts.find((l) => l.name === a.lift), line = a.down ? L.line.slice().reverse() : L.line; reach(line[0]);
      const q0 = t; still(line[0][0] + 6, line[0][1] + 5, a.wait || 20, 4, 6);
      const t0 = t, v = a.v || 5; let stop = 0;
      if (a.dark) { put(...line[0], 0); t += L.len / v; pos = line[line.length - 1]; put(...pos, 0); }
      else go(line, (d, l, i) => (a.stops && i > 60 && i < 90 ? (stop++, .01) : v));
      truth.push({ type: "lift", name: a.lift, t0, t1: t, queue: t0 - q0 });
    } else if (a.ski) {
      if (pos && Math.hypot(pos[0] - a.ski[0][0], pos[1] - a.ski[0][1]) > 8) reach(a.ski[0], 3);
      const t0 = t, top = a.v || 14, wide = []; const s = Area.cum(a.ski), L = s[s.length - 1];
      for (let d = 0, k = 0; d < L; d += 12, k++) { const p = Area.along(a.ski, s, d), q = Area.along(a.ski, s, Math.min(L, d + 5)), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, w = Math.sin(d / 28) * 9; wide.push([p[0] - (q[1] - p[1]) / l * w, p[1] + (q[0] - p[0]) / l * w]); }
      wide.push(a.ski[a.ski.length - 1]);
      go(wide, (d, l, i) => Math.max(3, Math.min(top, 2 + i * .8, 3 + (l - d) / 12) * (.8 + .2 * Math.sin(i / 17))));
      truth.push({ type: "run", t0, t1: t, v: top });
      if (a.pause) still(...pos, a.pause);
    } else if (a.eat) {
      const p = area.places.find((q) => q.name === a.eat); reach([p.x, p.y]);
      const t0 = t; still(p.x, p.y, a.sec, 14, 28); pos = [p.x, p.y]; truth.push({ type: "food", name: a.eat, t0, t1: t });
    } else if (a.rest) still(...pos, a.rest);
  }
  return { text: out.join("\n") + "\n", truth, end: t };
};
