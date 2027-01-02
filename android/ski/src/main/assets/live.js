"use strict";
// What the ski areas report themselves: snow depth and which lifts run (LiftRadar, liftradar.eu, CC BY 4.0). Pure functions, used by app.js.
// Nobody publishes waiting times for the Alps, so those stay an estimate (conditions.js).
//   near(resorts, at, km)  -> the ski areas around [lat, lng], nearest first, with .km
//   snow(resorts, at, now) -> {name, top, valley, fresh, when, url} or null: the nearest area that measured its snow today or yesterday
//   lift(details, l, now)  -> {open, name, when, url} or null: that lift in the areas' own lists; only if name, kind and length fit
//   when(iso, now)         -> "at 9:41", "yesterday at 13:40" or "" when older
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.Live = make(); })(this, function () {
const far = (a, p) => { const y = (a[0] - p.lat) * 111.2, x = (a[1] - p.lon) * 111.2 * Math.cos(a[0] / 57.3); return Math.hypot(x, y); };
function near(resorts, at, km) { return (resorts || []).filter((r) => r.location).map((r) => ({ ...r, km: far(at, r.location) })).filter((r) => r.km <= km).sort((a, b) => a.km - b.km); }
const day = (d) => Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
function when(iso, now) {
  const d = new Date(iso || NaN), n = day(now) - day(d); if (!(n === 0 || n === 1) || d - now > 6e5) return "";
  return (n ? "yesterday " : "") + "at " + d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
}
const source = (r) => { const l = (r.source_details && r.source_details.conditions) || [], s = l.find((x) => x.attribution_required === true) || l[0]; return s ? String(s.url).replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "") : ""; };
function snow(resorts, at, now) {
  for (const r of near(resorts, at, 8)) {
    const s = r.snow || {}, w = when(r.checked_at, now); if (r.status === "no_report" || !w || (s.mountain_cm == null && s.valley_cm == null)) continue;
    return { name: r.name, top: s.mountain_cm, valley: s.valley_cm, fresh: s.fresh_cm, when: w, url: source(r) };
  }
  return null;
}
const KIND = { gondola: "cabin", cable_car: "cabin", funicular: "cabin", mixed_lift: "cabin", chair_lift: "chair", chairlift: "chair", drag_lift: "drag", "t-bar": "drag", "j-bar": "drag", platter: "drag", rope_tow: "drag", carpet: "carpet", magic_carpet: "carpet" };
// "4er Gefrorene Wand 3b" and "Gefrorene Wand 3b": the words that only say what kind of lift it is don't count
const words = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/(sessel|schlepp|gondel|kabinen|seil)?(bahn|lift)\b/g, " ").replace(/\b(\d+er|\d+ ?(cld?|sb)|telesiege|telecabine|teleski|telepherique|seggiovia|cabinovia|sciovia|funivia|tsd?|tk|tc|express|de|la|le|les|du|des|der|die|das|l|d)\b/g, " ").split(/[^a-z0-9]+/).filter(Boolean);
function same(a, b) {
  const x = words(a), y = words(b); if (!x.length || !y.length) return 0; const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.every((w) => l.includes(w)) && s.some((w) => w.length > 2) ? s.length / l.length : 0;
}
function lift(details, l, now) {
  let best = null, tie = false;
  for (const d of details || []) {
    const w = when(d.fetched_at, now); if (!w || (d.updated_at && now - new Date(d.updated_at) > 2 * 864e5)) continue;      // a list nobody has touched for days says nothing about today
    for (const q of d.lifts || []) {
      if (q.status !== "open" && q.status !== "closed") continue; const a = KIND[l.type], b = KIND[q.type]; if (a && b && a !== b) continue;
      let p = same(l.name, q.name); if (!p) continue; const len = q.map_length_m || q.length_m;
      if (len && l.len) { const off = Math.abs(len - l.len) / Math.max(len, l.len); if (off > .2) continue; p += 1 - off; } else if (p < 1) continue;
      if (best && Math.abs(best.p - p) < .05 && best.open !== (q.status === "open")) tie = true; else if (!best || p > best.p) { best = { p, open: q.status === "open", name: q.name, when: w, url: String(d.source || "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "") }; tie = false; }
    }
  }
  return best && !tie ? best : null;
}
return { near, snow, lift, when, same };
});
