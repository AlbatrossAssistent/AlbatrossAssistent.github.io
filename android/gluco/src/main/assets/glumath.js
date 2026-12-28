// What Gluco works out from what it has (gluco.html): how fast the glucose moves, how the day went, when the reservoir and the
// sensor run out. Only for showing: no alarm uses it, and none of it is a basis for a dose. Tested in test/gluco-math.js.
// Readings are [[time, mg/dL], …], oldest first.
(function (root) {
  const MIN = 60000, H = 60 * MIN, DAY = 24 * H;

  // mg/dL per minute: a line laid through the last 15 minutes (as GlucoseLive.slope), so one jumpy reading doesn't swing it
  function slope(rs) {
    if (!rs || rs.length < 2) return null;
    const last = rs[rs.length - 1], near = rs.filter(([t]) => last[0] - t >= 0 && last[0] - t <= 15.5 * MIN);
    if (near.length < 2 || last[0] - near[0][0] < 4.75 * MIN) return null;
    const xs = near.map(([t]) => (t - last[0]) / MIN), mx = xs.reduce((a, b) => a + b) / xs.length, my = near.reduce((a, r) => a + r[1], 0) / near.length;
    const d = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    return d > 0 ? xs.reduce((a, x, i) => a + (x - mx) * (near[i][1] - my), 0) / d : null;
  }
  // the arrow turns with the speed: level at 0, 45° at 1.5, straight up or down from 3 mg/dL per minute
  const angle = (s) => (s == null ? null : Math.max(-90, Math.min(90, s * 30)));

  // the change over the last [ms], against the reading nearest to then (within 6 minutes)
  function change(rs, ms) {
    if (!rs || rs.length < 2) return null;
    const last = rs[rs.length - 1], want = last[0] - ms; let best = null;
    for (const r of rs) if (Math.abs(r[0] - want) <= 6 * MIN && (!best || Math.abs(r[0] - want) < Math.abs(best[0] - want))) best = r;
    return best && best !== last ? last[1] - best[1] : null;
  }

  // a stretch of time: average, lowest, highest, shares below 70 / 70–180 / above 180 and how much it moves about. Each reading counts
  // until the next one, 15 minutes at most, so a gap or a busier hour doesn't weigh wrongly. [covered]: the share of the time with readings
  function stats(rs, from, to) {
    const l = (rs || []).filter(([t]) => t >= from && t < to); if (!l.length) return null;
    let w = 0, sum = 0, sq = 0, low = 0, high = 0, lo = l[0], hi = l[0];
    l.forEach((r, i) => {
      const k = Math.min(15 * MIN, (i + 1 < l.length ? l[i + 1][0] : to) - r[0]), v = r[1]; if (k <= 0) return;
      w += k; sum += k * v; sq += k * v * v; if (v < 70) low += k; else if (v > 180) high += k;
      if (v < lo[1]) lo = r; if (v > hi[1]) hi = r;
    });
    if (!w) return null;
    const avg = sum / w, sd = Math.sqrt(Math.max(0, sq / w - avg * avg));
    return { average: avg, lowest: lo, highest: hi, low: (low / w) * 100, high: (high / w) * 100, range: ((w - low - high) / w) * 100, cv: (sd / avg) * 100, covered: w / (to - from) };
  }
  // the lab value the average stands for (GMI, Bergenstal 2018), in percent: only worth showing over enough days
  const gmi = (avg) => 3.31 + 0.02392 * avg;

  // when the reservoir is empty: what was in it when it was read, used up at [perDay] units a day
  function reservoirEmpty(units, seenAt, perDay) { return units >= 0 && perDay > 0 ? seenAt + (units / perDay) * DAY : null; }
  // units a day: yesterday's total; without it today's, once 8 hours of the day are over
  function perDay(yesterday, today, todayAt, midnight) {
    if (yesterday > 0) return { units: yesterday, from: "yesterday" };
    const h = (todayAt - midnight) / H;
    return today > 0 && h >= 8 && h <= 24 ? { units: (today / h) * 24, from: "today" } : null;
  }
  // the basal given between two times, from the rates of CamAPS's graph; null when under 90 % of that time is known
  function basalUnits(rates, from, to) {
    let u = 0, known = 0;
    for (const g of rates || []) { if (g.planned) continue; const a = Math.max(from, g.start), b = Math.min(to, g.end); if (b > a) { known += b - a; u += ((b - a) / H) * g.rate; } }
    return to > from && known >= 0.9 * (to - from) ? u : null;
  }
  // the newest reading under [level] (null: none in what is kept)
  function lastUnder(rs, level) { for (let i = (rs || []).length - 1; i >= 0; i--) if (rs[i][1] < level) return rs[i][0]; return null; }

  const api = { slope, angle, change, stats, gmi, reservoirEmpty, perDay, basalUnits, lastUnder };
  if (typeof module !== "undefined") module.exports = api; else root.GluMath = api;
})(typeof window !== "undefined" ? window : this);
