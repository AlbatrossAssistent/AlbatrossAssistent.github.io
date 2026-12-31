"use strict";
// Lifts, pistes and restaurants, cut out of our weekly copy of OpenStreetMap's data (tools/ski-data.js): within() gives what is in a box,
// for the map; lite() what is around a day's track, for analyze.js. And the search for a ski area by its name.
// Metres: x = east, y = north of a middle (proj); heights above sea level.
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.Area = make(); })(this, function () {
const RAD = Math.PI / 180, R = 6371008.8;
function proj(lat0, lon0) {
  const ky = RAD * R, kx = ky * Math.cos(lat0 * RAD);
  return { lat0, lon0, xy: (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky], ll: (x, y) => [lat0 + y / ky, lon0 + x / kx] };
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function cum(line) { const s = [0]; for (let i = 1; i < line.length; i++) s.push(s[i - 1] + dist(line[i - 1], line[i])); return s; }
/** nearest point of a line: [distance, metres along it] */
function near(line, s, x, y) {
  let best = Infinity, at = 0;
  for (let i = 1; i < line.length; i++) {
    const ax = line[i - 1][0], ay = line[i - 1][1], dx = line[i][0] - ax, dy = line[i][1] - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    const ex = x - ax - t * dx, ey = y - ay - t * dy, d = ex * ex + ey * ey;
    if (d < best) { best = d; at = s[i - 1] + t * Math.sqrt(l2); }
  }
  return [Math.sqrt(best), at];
}
/** the point `at` metres along a line */
function along(line, s, at) {
  let i = 1; while (i < line.length - 1 && s[i] < at) i++;
  const l = s[i] - s[i - 1], t = l ? Math.max(0, Math.min(1, (at - s[i - 1]) / l)) : 0;
  return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
}
function inside(poly, x, y) {
  let on = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) on = !on;
  }
  return on;
}
function bounds(line, m) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const p of line) { if (p[0] < a) a = p[0]; if (p[1] < b) b = p[1]; if (p[0] > c) c = p[0]; if (p[1] > d) d = p[1]; }
  return [a - (m || 0), b - (m || 0), c + (m || 0), d + (m || 0)];
}

// Race tracks: OpenStreetMap has no mark for them, so they are known by what they are called ("FIS-Abfahrt", "Rennstrecke", "Stade de slalom"),
// not the ways to them ("Raccordo", "Skiweg zur Weltcupabfahrt"), nor "slalombacke" (just a ski hill in Swedish); and some famous ones by name and place.
const RACE = /(^|[^a-z])fis([^a-z]|$)|renn(strecke|piste|hang)|(^|[^a-z])(race|racing)([^a-z]|$)|we?lt ?cup|world ?cup|coupe du monde|coppa (del mondo|europa)|slalom(?!ba[ck]k)|(^|[^a-z])(stade|stadio)([^a-z]|$)|(^|[^a-z])kandahar|zeit(mess|nehm)|speed ?-?(check|strecke|ski|test)|(^|[^a-z])(crono|chrono)|skimovie/i;
const NORACE = /raccord|verbindung|skiweg|umfahrung|zubringer|zur |acc[eè]s|liaison|retour|traverse|travers|d[ée]butant|ehem|(^|[^a-z])alt(e|er|es) |banked|chemin|collegamento/i;
const FAMOUS = [[/^(die )?streif/i, 47.43, 12.37], [/lauberhorn/i, 46.6, 7.94], [/^(pista )?stelvio/i, 46.46, 10.36], [/^saslong( a)?$/i, 46.55, 11.72], [/gran risa/i, 46.55, 11.88], [/miramonti/i, 46.22, 10.82], [/olimp?ia.*tofan|tofan.*olimp?ia/i, 46.54, 12.1], [/face de bellevarde|^la face$/i, 45.45, 6.96], [/chuenisb/i, 46.48, 7.55], [/^planai/i, 47.38, 13.71], [/^kandahar/i, 47.47, 11.06]];
/** is a slope a race track? The name it is known by as one, or "" (the map often gives several names, with commas) */
const race = (r) => (r.name || "").split(/\s*[,;]\s*/).find((n) => n && !NORACE.test(n) && (RACE.test(n) || FAMOUS.some(([k, a, b]) => k.test(n) && Math.hypot(r.g[0][0] - a, (r.g[0][1] - b) * .7) < .12))) || "";

const CELL = .5;
/** the map's Europe: from Iceland and Andalusia to the Caucasus, without North Africa, the Levant and Iran */
const EUROPE = [34.4, -25, 72, 45.5], europe = (lat, lon) => lat >= EUROPE[0] && lat <= EUROPE[2] && lon >= EUROPE[1] && lon <= EUROPE[3] && !(lat < 37 && lon < 11.6) && !(lat < 36.6 && lon > 34.2) && !(lat < 39.5 && lon > 44);
/** the names of the half-degree pieces a box of degrees touches */
function pieceNames(la0, lo0, la1, lo1) { const out = []; for (let i = Math.floor(la0 / CELL); i <= Math.floor(la1 / CELL); i++) for (let j = Math.floor(lo0 / CELL); j <= Math.floor(lo1 / CELL); j++) out.push(i + "_" + j); return out; }
const opened = new WeakMap();
/** a piece with its lines as [[lat, lon]…] (g) and their bounds (b: south, west, north, east); worked out once */
function open(p) {
  if (opened.has(p)) return opened.get(p);
  const line = (q) => { const g = []; let a = 0, b = 0; for (let i = 0; i < q.length; i += 2) { a += q[i]; b += q[i + 1]; g.push([a / 1e5, b / 1e5]); } return g; }, put = (o) => { o.b = bounds(o.g); return o; }, y = p.y || {};
  const o = {
    lifts: (p.l || []).map(([id, type, name, seats, area, l, also]) => put({ id, type, name: name || "", seats: seats || 0, areas: [area].concat(also || []).filter(Boolean), g: line(l), y: y[id] ? line(y[id]) : [] })).filter((l) => l.g.length > 1),
    runs: (p.r || []).map(([id, name, ref, diff, shut, l]) => put({ key: id + "/" + shut + "/" + l[0] + "/" + l[1], id, name: name || "", ref: ref || "", diff: diff || "", area: !!shut, g: line(l) })).filter((r) => r.g.length > 1),
    places: (p.p || []).map(([id, name, kind, l, info]) => put({ id, name, kind, info: info || {}, g: line(l) })).filter((f) => f.g.length),
    parks: (p.k || []).map(([id, name, shut, l]) => put({ id, name: name || "", area: !!shut, g: line(l) })).filter((k) => k.g.length > 1), sights: (p.s || []).map(([id, name, kind, lat, lon, h, info]) => ({ id, name, kind, lat, lon, h, info: info || {}, b: [lat, lon, lat, lon] })),
  };
  opened.set(p, o); return o;
}
/** everything of some pieces that fits(bounds), each once: {lifts, runs, places, parks, sights} */
function gather(list, fits) {
  const out = { lifts: [], runs: [], places: [], parks: [], sights: [] }, had = new Set(), huts = new Map(), once = (k) => !had.has(k) && !!had.add(k);
  for (const p of list) {
    const o = open(p); for (const k of o.parks) if (fits(k.b) && once("k" + k.id + "/" + k.g[0])) out.parks.push(k); for (const q of o.sights) if (fits(q.b) && once("s" + q.id)) out.sights.push(q); for (const l of o.lifts) if (fits(l.b) && once("l" + l.id + "/" + l.g[0])) out.lifts.push(l); for (const r of o.runs) if (fits(r.b) && once("r" + r.key)) out.runs.push(r);
    for (const f of o.places) if (fits(f.b) && once("p" + f.id + f.kind)) {
      // the hut's building and its restaurant: once, with the building's outline
      const same = huts.get(f.name) || [], i = same.findIndex((k) => Math.hypot(out.places[k].g[0][0] - f.g[0][0], (out.places[k].g[0][1] - f.g[0][1]) * .7) < .0006);
      if (i < 0) { huts.set(f.name, same.concat(out.places.length)); out.places.push(f); continue; }
      const t = out.places[same[i]]; out.places[same[i]] = Object.assign({}, f.g.length > 2 && t.g.length < 3 ? f : t, { kind: t.kind === "hut" ? f.kind : t.kind });
    }
  }
  return out;
}
const within = (list, q) => gather(list, (b) => b[0] <= q[2] && b[2] >= q[0] && b[1] <= q[3] && b[3] >= q[1]);

const r1 = (v) => Math.round(v * 10) / 10, trim = (line) => line.map((p) => [r1(p[0]), r1(p[1])]);
/** a lift in metres, from the bottom up: pylons = metres along it; height(x, y) may be missing. null = too short to be one */
function lift(l, pts, masts, height) {
  let line = trim(pts); const turn = height && height(...line[0]) > height(...line[line.length - 1]) + 5; if (turn) line.reverse();
  const s = cum(line), len = s[s.length - 1]; if (len < 40) return null;
  return { id: l.id, name: l.name, type: l.type, seats: l.seats, areas: l.areas, line, len: Math.round(len), pylons: masts.map((m) => near(line, s, m[0], m[1])).filter((n) => n[0] < 6 && n[1] > 8 && n[1] < len - 8).map((n) => Math.round(n[1])).sort((a, b) => a - b) };
}
const GRID = 100;                                                                // squares of 1/100 degree
/** the squares somebody was in, and those next to them; track: [[lat, lon]…] */
function squares(track) { const s = new Set(); for (const p of track) { const i = Math.floor(p[0] * GRID), j = Math.floor(p[1] * GRID); if (s.has(i + "_" + j + "!")) continue; s.add(i + "_" + j + "!"); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) s.add(i + a + "_" + (j + b)); } return s; }
/** the lifts, pistes and restaurants along a track, as analyze.js wants them; null = no lift near it */
function lite(list, track, at = squares(track)) {
  const near1 = (b) => { for (let i = Math.floor(b[0] * GRID); i <= Math.floor(b[2] * GRID); i++) for (let j = Math.floor(b[1] * GRID); j <= Math.floor(b[3] * GRID); j++) if (at.has(i + "_" + j)) return true; return false; }, o = gather(list, near1); if (!o.lifts.length) return null;
  const mid = (k) => track.map((p) => p[k]).sort((a, b) => a - b)[track.length >> 1], P = proj(mid(0), mid(1)), pts = (g) => g.map((p) => P.xy(p[0], p[1])), b = bounds(pts(track), 2000);
  const lifts = o.lifts.map((l) => lift(l, pts(l.g), [], null)).filter(Boolean), runs = o.runs.map((r) => ({ id: r.id, name: r.name, ref: r.ref, diff: r.diff, area: r.area, line: trim(pts(r.g)) }));
  const places = o.places.map((f) => { const g = pts(f.g), n = g.length; return { id: f.id, name: f.name, kind: f.kind, x: r1(g.reduce((a, p) => a + p[0], 0) / n), y: r1(g.reduce((a, p) => a + p[1], 0) / n), poly: n > 2 ? trim(g) : null }; });
  return { lat0: P.lat0, lon0: P.lon0, box: b, lifts, runs, places };
}
/** the ski area most of these lifts belong to */
function areaName(lifts) { const n = new Map(); for (const l of lifts) if (l.areas && l.areas[0]) n.set(l.areas[0], (n.get(l.areas[0]) || 0) + 1); const best = [...n].sort((a, b) => b[1] - a[1])[0]; return best ? best[0] : ""; }
// ---------- searching a ski area by its name ----------
const plain = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ß/g, "ss").replace(/ø/g, "o").replace(/æ/g, "ae").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const SAME = { trois: "3", three: "3", drei: "3", tre: "3", quatre: "4", four: "4", vier: "4" }, EMPTY = /^(the|les|le|la|ski|skigebiet|skiregion|region|resort|area|gebiet|domaine|skiing|of|in|de|du|der|die|das)$/;
/** list: tools/ski-data.js's areas.json; the best matches first: by name, then by village, region or country, the big ones first */
function search(list, text, max = 12) {
  const all = plain(text).split(" ").filter(Boolean).map((w) => SAME[w] || w), words = all.some((w) => !EMPTY.test(w)) ? all.filter((w) => !EMPTY.test(w)) : all; if (!words.length) return [];
  const has = (t, w, loose) => t.some((x) => (w.length < 3 ? x === w : x.startsWith(w) || (loose && w.length > 4 && x.startsWith(w.slice(0, Math.max(4, w.length - 2))))));
  const run = (loose) => {
    const out = [];
    for (const a of list) {
      const n = a.n_ || (a.n_ = plain(a[0]).split(" ").map((w) => SAME[w] || w)), o = a.o_ || (a.o_ = plain(a.slice(1, 4).join(" ")).split(" "));
      const inName = words.filter((w) => has(n, w, loose)).length, whole = words.filter((w) => n.includes(w) || o.includes(w)).length; if (!words.every((w) => has(n, w, loose) || has(o, w, loose))) continue;
      out.push([inName / words.length * 1.6 + whole / words.length + (inName === words.length && n.filter((w) => !EMPTY.test(w)).length === words.length ? 2 : 0) + Math.log10(1 + a[4]) * 1.2, a]);
    }
    return out.sort((p, q) => q[0] - p[0]).slice(0, max).map((p) => p[1]);
  };
  const r = run(false); return r.length > 3 ? r : r.concat(run(true).filter((a) => !r.includes(a))).slice(0, max);
}
return { race, EUROPE, europe, proj, cum, near, along, inside, bounds, pieceNames, within, lift, squares, lite, areaName, search };
});
