"use strict";
// What a lift and a slope are probably like now: opening hours, waiting time and snow. Pure functions, used by app.js. Everything that is not
// written in the map is an estimate and is shown as one.
//   hours(text, date) -> {open: [[from, to]…] in minutes of the day} or null: a way of writing that isn't read here
//   usual(type, date) -> [from, to] or null: a lift's usual hours in that month, null outside the winter
//   wait(lift, fact, date) -> {from, to} minutes, or null: closed then, or a lift nobody waits at
//   ride(lift, fact) -> seconds or 0: the mapped time, if it fits the lift's length
//   snow(hourly, now, slope) -> {name, why, depth, fresh, temp, later} or null     hourly: Open-Meteo's, now: its index, slope: {faces}
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.Conditions = make(); })(this, function () {
const DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const inside = (v, a, b) => (a <= b ? v >= a && v <= b : v >= a || v <= b);
/** OpenStreetMap's opening hours, as far as lifts use them: rules with months or dates, weekdays and times; a later rule replaces an earlier one */
function hours(text, date) {
  let open = null, any = false; const md = (date.getMonth() + 1) * 100 + date.getDate(), wd = date.getDay();
  for (let r of String(text || "").split(";").map((s) => s.trim()).filter(Boolean)) {
    r = r.replace(/"[^"]*"/g, "").replace(/–/g, "-").replace(/\s*-\s*/g, "-").replace(/\s*,\s*/g, ",").trim(); let hit = true;
    if (/^PH\b(?!,)/.test(r)) continue;                                             // only about public holidays: which days those are isn't known here
    const D = "(?:" + MON.join("|") + ")(?: \\d{1,2})?", dates = new RegExp("^(" + D + "(?:-(?:" + D + "|\\d{1,2}))?(?:," + D + "(?:-(?:" + D + "|\\d{1,2}))?)*):?(?= |$)").exec(r);
    if (dates) {
      r = r.slice(dates[0].length).trim();
      hit = dates[1].split(",").some((x) => { const [a, b] = x.split("-"), n = (s, end, m) => { const q = /^([A-Z][a-z]{2})?(?: ?(\d{1,2}))?$/.exec(s), k = q[1] ? MON.indexOf(q[1]) + 1 : m; return [k * 100 + (q[2] ? +q[2] : end ? 31 : 1), k]; }, f = n(a, false), t = b ? n(b, true, f[1]) : n(a, true); return inside(md, f[0], t[0]); });
    }
    const days = /^((?:Mo|Tu|We|Th|Fr|Sa|Su|PH)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?(?:,(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)*)(?= |$)/.exec(r);
    if (days) { r = r.slice(days[0].length).trim(); hit = hit && days[1].split(",").some((x) => { if (x === "PH") return false; const [a, b] = x.split("-").map((d) => DAYS.indexOf(d)); return b == null ? a === wd : inside(wd, a, b); }); }
    if (/^(off|closed)$/.test(r)) { if (hit) { open = []; } any = true; continue; }
    const t = /^(\d{1,2}:\d{2}-\d{1,2}:\d{2}(?:,\d{1,2}:\d{2}-\d{1,2}:\d{2})*)(?: open)?$/.exec(r); if (!t) return null;
    any = true; if (hit) open = t[1].split(",").map((x) => x.split("-").map((c) => { const [h, m] = c.split(":").map(Number); return h * 60 + m; }));
  }
  return any ? { open: open || [] } : null;
}
const CABIN = /^(gondola|cable_car|funicular|mixed_lift)$/;
function usual(type, date) {
  const m = date.getMonth() + 1; if (m > 4 && m < 11) return null; const early = CABIN.test(type) ? 510 : 525;
  return [early, m === 11 || m === 12 || m === 1 ? 960 : m === 2 ? 975 : 990];
}
/** Christmas to Epiphany, the February holidays and the week around Easter: when it is full on weekdays too */
function busy(date) {
  const y = date.getFullYear(), md = (date.getMonth() + 1) * 100 + date.getDate(); if (md >= 1226 || md <= 106 || (md >= 206 && md <= 307)) return true;
  const a = y % 19, b = y / 100 | 0, c = y % 100, d = (19 * a + b - (b >> 2) - ((b - ((b + 8) / 25 | 0) + 1) / 3 | 0) + 15) % 30, e = (32 + 2 * (b % 4) + 2 * (c >> 2) - d - c % 4) % 7, f = (a + 11 * d + 22 * e) / 451 | 0, g = d + e - 7 * f + 114, easter = new Date(y, (g / 31 | 0) - 1, g % 31 + 1);
  const n = Math.round((new Date(y, date.getMonth(), date.getDate()) - easter) / 864e5); return n >= -8 && n <= 7;
}
/** people an hour: mapped, or what such a lift usually carries */
function carries(lift, fact) {
  if (fact && fact[0]) return fact[0]; const s = +lift.seats || 0;
  if (lift.type === "chair_lift") return s >= 8 ? 3600 : s >= 6 ? 2800 : s >= 4 ? 2100 : s === 3 ? 1600 : 1100;
  return { gondola: 2400, cable_car: 900, funicular: 1500, mixed_lift: 2600, drag_lift: 900, "t-bar": 1100, "j-bar": 800, platter: 800 }[lift.type] || 900;
}
function wait(lift, fact, date, open) {
  const t = date.getHours() * 60 + date.getMinutes(), u = open && open.length ? [open[0][0], open[open.length - 1][1]] : usual(lift.type, date); if (!u || t < u[0] - 15 || t > u[1]) return null;
  const hour = t < 540 ? .5 : t < 600 ? .9 : t < 720 ? 1 : t < 810 ? .55 : t < 900 ? .75 : .35, day = busy(date) ? 1.5 : [1, .4, .4, .4, .4, .5, .8][date.getDay()], kind = { cable_car: 1.3, drag_lift: .4, "t-bar": .4, "j-bar": .35, platter: .35, rope_tow: .15, magic_carpet: .15 }[lift.type] || 1;
  const m = 4.5 * hour * day * kind * Math.min(2, Math.max(.6, (2400 / carries(lift, fact)) ** .6)); return { from: Math.floor(m * .5), to: Math.max(1, Math.ceil(m * 1.6)) };
}
function ride(lift, fact) { const s = fact && fact[1], v = s ? lift.len / s : 0; return v > .6 && v < 13 ? s : 0; }

// ---- snow: from the weather of the last days at the slope's height and the way it faces. What the groomers and snow guns did isn't known ----
const SUN = { north: .05, "north-east": .25, "north-west": .25, east: .6, west: .6, "south-east": .9, "south-west": .9, south: 1 };
function snow(h, now, slope) {
  const T = h && h.temperature_2m; if (!T || !(now >= 24) || T[now] == null) return null; const f = SUN[slope.faces] != null ? SUN[slope.faces] : .5, v = (k, i) => (h[k] && h[k][i]) || 0, sum = (k, a, b) => { let s = 0; for (let i = Math.max(0, a + 1); i <= b; i++) s += v(k, i); return s; };
  const felt = (i) => T[i] + (T[i] > -4 ? v("shortwave_radiation", i) / 250 * f : 0);
  const at = (i) => {
    const fresh = sum("snowfall", i - 24, i), rain = sum("rain", i - 24, i), wet = felt(i) > 1.5; let melted = false, got = 0;      // did it melt since the last real snowfall?
    for (let k = i; k > Math.max(0, i - 96); k--) { got += v("snowfall", k); if (got >= 6) break; if (felt(k) > 1.5 || v("rain", k) > .2) { melted = true; break; } }
    let wind = 0; for (let k = Math.max(0, i - 24); k <= i; k++) wind = Math.max(wind, v("wind_speed_10m", k));
    if (rain > 1 && T[i] > 0) return ["Wet and heavy", "It rained in the last day."];
    if (wet && felt(i) > 6) return ["Slushy", "It is warm, and the sun softens it."]; if (wet) return ["Soft, a little wet", T[i] > 1.5 ? "It is above freezing." : "The sun softens it."];
    if (fresh >= 15) return wind > 45 ? ["Deep and wind-blown", "Much new snow, and strong wind."] : ["Fresh powder", "Much new snow in the last day."];
    if (melted) return rain > 1 || T[i] < -5 ? ["Hard, icy in places", "It was wet and froze again."] : ["Hard", "It thawed in the last days and froze again."];
    if (fresh >= 4) return wind > 45 ? ["Wind-packed", "New snow, and strong wind."] : ["Fresh snow on top", "New snow in the last day."];
    return T[i] < -12 ? ["Cold and dry", "Very cold, so it slides slowly."] : ["Firm with good grip", "It stayed below freezing."];
  };
  const [name, why] = at(now), d = h.snow_depth && h.snow_depth[now]; let later = null; const day = (i) => String(h.time[i]).slice(0, 10);
  for (let i = now + 1; i < T.length && T[i] != null && day(i) === day(now) && +String(h.time[i]).slice(11, 13) <= 16; i++) { const q = at(i)[0]; if (q !== name) { later = { name: q, at: String(h.time[i]).slice(11, 16) }; break; } }
  return { name, why, fresh: Math.round(sum("snowfall", now - 24, now)), depth: d == null ? null : Math.round(d * 100), temp: Math.round(T[now]), later };
}
return { hours, usual, busy, wait, ride, snow, carries };
});
