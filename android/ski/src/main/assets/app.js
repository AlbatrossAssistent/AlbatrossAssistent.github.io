"use strict";
// Moonbase Ski's screens. The app (MainActivity.kt) gives window.Ski: recording, files and the download proxy under net/. The
// recorder only writes positions; what they mean comes from analyze.js, the lifts from area.js, the ground from ground.js, the picture from map3d.js.
(() => {
const $ = (s) => document.querySelector(s), esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const api = window.Ski, ask = (f, ...a) => { try { return JSON.parse(api[f](...a) || "null"); } catch { return null; } };
const light = new URLSearchParams(location.search).get("theme") === "light"; document.documentElement.classList.toggle("light", light);
const U = { view: "ski", st: ask("state") || {}, areas: ask("areas") || [], mph: api.pref("mph") === "1", live: null, day: null, sel: null, sure: false, found: null };
const VER = 8;                                                                  // raise when analyze.js counts differently: the logbook's saved sums are redone

// ---------- words and numbers ----------
const kmh = (v) => Math.round(v * (U.mph ? 2.23694 : 3.6)), su = () => (U.mph ? "mph" : "km/h");
const far = (m) => (U.mph ? [(m / 1609.34).toFixed(1), "mi"] : [(m / 1000).toFixed(m < 99500 ? 1 : 0), "km"]), high = (m) => (U.mph ? [Math.round(m * 3.28084).toLocaleString("en"), "ft"] : [Math.round(m).toLocaleString("en"), "m"]);
const txt = (a) => a[0] + " " + a[1], nu = (a) => `${a[0]}<i>${a[1]}</i>`;
const mins = (s) => { s = Math.round(s); if (s < 60) return s + " s"; const m = Math.round(s / 60); return m < 60 ? m + " min" : `${m / 60 | 0} h ${m % 60} min`; };
const short = (s) => { s = Math.round(s); return s < 3600 ? `${s / 60 | 0}:${String(s % 60).padStart(2, "0")}` : `${s / 3600 | 0}:${String((s % 3600) / 60 | 0).padStart(2, "0")} h`; };
const clock = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
const date = (id) => new Date(id + "T12:00:00").toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" });
const KINDS = { gondola: "Gondola", cable_car: "Cable car", funicular: "Funicular", mixed_lift: "Chairs and cabins", chair_lift: "Chairlift", drag_lift: "Drag lift", "t-bar": "T-bar", "j-bar": "J-bar", platter: "Button lift", rope_tow: "Rope tow", magic_carpet: "Moving carpet" };
const FOOD = { restaurant: "Restaurant", cafe: "Café", fast_food: "Snacks", bar: "Bar", pub: "Pub", biergarten: "Beer garden", hut: "Mountain hut" };
const JARVIS = '<svg class="jv" viewBox="26 26 56 56" style="stroke:none"><circle cx="54" cy="57" r="23" fill="#fff"/><g transform="translate(27.2 33) scale(1.9167)"><path fill="#10151D" d="M9.91 10.47H10.85A1.88 1.88 0 0 1 12.73 12.35V15.12A1.88 1.88 0 0 1 10.85 17H9.91A1.88 1.88 0 0 1 8.02 15.12V12.35A1.88 1.88 0 0 1 9.91 10.47ZM17.15 10.47H18.09A1.88 1.88 0 0 1 19.98 12.35V15.12A1.88 1.88 0 0 1 18.09 17H17.15A1.88 1.88 0 0 1 15.27 15.12V12.35A1.88 1.88 0 0 1 17.15 10.47Z"/></g><path fill="#10151D" d="M28.2,60C26.5,41 38,28 54,28S81.5,41 79.8,60C79.6,63 75.6,63.2 75,60.2C74.2,56 72.5,52.6 69.5,51C60,47.6 48,47.6 38.5,51C35.5,52.6 33.8,56 33,60.2C32.4,63.2 28.4,63 28.2,60Z"/><rect x="39.2" y="35.7" width="29.6" height="9.1" rx="4.5" fill="#FFB454"/></svg>';
const IC = {
  run: '<svg viewBox="0 0 24 24"><path d="M6 4c8 2 10 5 4 8s-2 6 8 8"/></svg>', lift: '<svg viewBox="0 0 24 24"><path d="M3 8l18-5M12 5.5V10"/><rect x="6" y="10" width="12" height="10" rx="3.5"/><path d="M6 15h12"/></svg>',
  food: '<svg viewBox="0 0 24 24"><path d="M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21V3c-3 2-4 6-3 10h3"/></svg>', rest: '<svg viewBox="0 0 24 24"><path d="M9 6v12M15 6v12"/></svg>',
  car: '<svg viewBox="0 0 24 24"><path d="M4 16v-4l2-5h12l2 5v4zM4 12h16M6.5 16v2M17.5 16v2"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>', x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>', play: '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M9 6v12M15 6v12"/></svg>', gear: '<svg viewBox="0 0 24 24"><path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.5"/><circle cx="8" cy="16" r="2.5"/></svg>',
};

// slopes often only have a number
const piste = (n) => (/^\d+[a-z]?$/i.test(n) ? "Slope " + n : n);

// ---------- the map's data: on the phone (World.kt), or piece by piece over the internet ----------
const world = () => U.st.world || {}, pack = (k) => world()[k] || {}, MB = { alps: 49, land: 25, europe: 91, lifts: 13 };
const cache = new Map(); let cacheOf = "";
/** the piece's address: Europe's, or for a recorded day elsewhere the old ones of the whole world */
const pieceAt = (n) => { const [i, j] = n.split("_").map((v) => (+v + .5) / 2); return (Area.europe(i, j) ? "net/piece/" : "net/world/") + n; };
/** pieces of lifts and slopes (tools/ski-data.js) by their names; null = they can't be had now */
async function pieces(names) {
  if (cacheOf !== pack("lifts").at) { cache.clear(); cacheOf = pack("lifts").at; }
  const one = (n) => { let p = cache.get(n); cache.delete(n); if (!p) { p = fetch(pieceAt(n)).then((r) => { if (r.ok) return r.json(); if (r.status === 404) return null; throw 0; }); p.catch(() => cache.delete(n)); } cache.set(n, p); return p; };
  try {
    const got = await Promise.all(names.map(one)); while (cache.size > Math.max(40, names.length)) cache.delete(cache.keys().next().value);
    return got.filter(Boolean);
  } catch { return null; }
}
let skiList = null;
/** all ski areas of Europe: [name, country, region, villages, lifts, [[lat, lon, village]…]], the positions in 1/100 degree */
async function skiAreas() { if (!skiList) { const r = await fetch("net/piece/areas"); if (!r.ok) throw new Error("No connection"); skiList = (await r.json()).filter((a) => a[5].some((p) => Area.europe(p[0] / 100, p[1] / 100))); } return skiList; }
const groundOf = async (k) => { const r = await fetch("net/ground/" + k); if (!r.ok) throw new Error("No ground"); return r.arrayBuffer(); };
const landOf = async (k) => { const r = await fetch("net/land/" + k); return r.ok ? r.arrayBuffer() : null; };       // forests, lakes and houses of a tile, where there are any
const tiles = new Map();
/** the fine ground somebody skied on: a tile with heights, or null where there is none */
function fine(i, j) {
  const k = Ground.name(2, i, j); let t = tiles.get(k); tiles.delete(k);
  if (!t) { t = { p: groundOf(k).then((b) => Ground.decode(2, new Uint8Array(b))).then((g) => (t.g = g)) }; t.p.catch(() => tiles.delete(k)); } tiles.set(k, t); while (tiles.size > 60) tiles.delete(tiles.keys().next().value); return t;
}
let around = null;
/** the lifts, slopes and restaurants along a day's track, and the height of the ground there: {m, height}, or null without data */
async function along(fixes) {
  const every = Math.max(1, fixes.length / 4000 | 0), track = fixes.filter((f, i) => i % every === 0 || i === fixes.length - 1).map((f) => [f.lat, f.lon]), at = Area.squares(track), key = at.size + "/" + [...at].pop() + "/" + track[0] + "/" + JSON.stringify([pack("lifts").at, pack("alps").here, pack("europe").here]);
  if (around && around.key === key) return around;
  const names = new Set(track.flatMap((p) => Area.pieceNames(p[0] - .02, p[1] - .02, p[0] + .02, p[1] + .02))); if (names.size > 60) return null;
  const list = await pieces([...names]); if (!list) return null;
  const m = Area.lite(list, track, at); if (!m) return null; m.roads = Analyze.roads(list, m, at);
  const L = Ground.LV[2], P = Area.proj(m.lat0, m.lon0), got = new Map(), need = new Map(); let whole = true;
  for (const l of m.lifts) for (const p of l.line) { const q = P.ll(p[0], p[1]), i = Math.floor(q[0] / L.a), j = Math.floor(q[1] / L.b); need.set(i + "_" + j, [i, j]); } for (const q of track) { const i = Math.floor(q[0] / L.a), j = Math.floor(q[1] / L.b); if (need.size < 60) need.set(i + "_" + j, [i, j]); }
  let net = true; await Promise.all([...need].slice(0, 60).map(async ([k, [i, j]]) => { try { got.set(k, await fine(i, j).p); } catch { if (!hasFine || hasFine.has(k)) whole = net = false; } }));
  const height = (x, y) => { const q = P.ll(x, y), u = q[1] / L.b, v = q[0] / L.a, i = Math.floor(v), j = Math.floor(u), t = got.get(i + "_" + j); return t ? Ground.sample(t, u - j, i + 1 - v) : NaN; };
  const r = { key, m, height: got.size ? height : null }; if (whole) around = r; return r;
}
let hasFine = null;                                                             // the fine tiles there are
/** which tiles there are: [the Alps', the others'] and with `all` those outside Europe, null for a list that can't be had now */
async function groundIndex(all) {
  const a = await (await fetch("net/ground/" + (all ? "all" : "index"))).json(); if (!a.some(Boolean)) throw new Error("No connection");
  if (a.every(Boolean)) { hasFine = new Set(); for (const p of a) for (let k = 0; k < p[2].length; k += 2) hasFine.add(p[2][k] + "_" + p[2][k + 1]); } return a;
}

/** what is on the phone, and what could be */
function packRow(k, name, idle, o = {}) {
  const p = pack(k), mb = (b) => Math.max(1, Math.round(b / 1e6)) + " MB", text = p.busy ? (p.progress ? p.progress + " % of " + MB[k] + " MB" : "Starting") : p.note ? p.note + (p.here ? ". The copy on this phone stays." : "") : p.here ? "On this phone · " + mb(p.bytes) + (o.more || "") : p.part > 1e6 ? mb(p.part) + " of " + MB[k] + " MB are here, the rest follows over Wi-Fi" : idle;
  const b = p.busy ? "" : !p.here ? ["get", "Download"] : k === "lifts" ? ["get", "Renew"] : k === "europe" ? ["drop", U.delA === k ? "Sure?" : "Delete"] : "";
  return `<div class="row"><div>${name}<small>${esc(text)}</small>${p.busy ? `<div class="bar"><i style="width:${p.progress}%"></i></div>` : ""}</div>${b ? `<button class="sm ${b[0] === "drop" ? "bad" : ""}" data-${b[0]}="${k}">${b[1]}</button>` : ""}</div>`;
}
function packsHtml() {
  const at = pack("lifts").at, d = at && new Date(at + "T12:00").toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" }), old = U.areas.reduce((a, q) => a + q.bytes, 0);
  return '<div id="packs">' + packRow("alps", "The Alps", "Downloads by itself over Wi-Fi, " + MB.alps + " MB") + packRow("land", "Forests and houses of the Alps", "Downloads by itself over Wi-Fi, " + MB.land + " MB") + packRow("europe", "All other mountains of Europe", MB.europe + " MB. Without it those mountains need internet")
    + packRow("lifts", "Lifts, slopes, huts and sights", "Downloads by itself over Wi-Fi, " + MB.lifts + " MB", { more: ", from " + d })
    + (U.areas.length ? `<div class="row"><div>Old maps<small>${U.areas.length === 1 ? "1 map" : U.areas.length + " maps"}, ${(old / 1e6).toFixed(0)} MB. The joined map replaces them</small></div><button class="sm bad" data-drop="old">${U.delA === "old" ? "Sure?" : "Delete"}</button></div>` : "") + "</div>";
}

// ---------- the copy of everything in the phone's Documents folder (Backup.kt) ----------
const fresh = () => !U.areas.length && !(ask("days") || []).length; U.fresh = fresh();
const when = (t) => { const d = new Date(t * 1000); return (d.toDateString() === new Date().toDateString() ? "today" : d.toLocaleDateString("en", { day: "numeric", month: "short" })) + " at " + clock(t); };
function backupHtml() {
  const b = U.st.backup || {};
  return (b.can ? `<div class="row"><div>Backup<small>${b.at ? `Saved ${esc(when(b.at))} in<br>${esc(b.file)}` : "Made by itself after your first day"}</small></div><button class="sm" data-a="backup">Save now</button></div>` : "")
    + `<div class="row"><div>Restore<small>${esc(b.note || "Brings back your days from a backup file")}</small></div><button class="sm" data-a="restore">Choose file</button></div>`;
}

// ---------- recorded days ----------
/** reads a day's file (only the new part of it while recording) and works it out with the lifts and the ground around its track */
async function readDay(id, old) {
  const from = old && old.id === id ? old.size : 0, r = await fetch(`day/${id}?from=${from}`); if (!r.ok) throw new Error("This day can't be read");
  const raw = new Uint8Array(await r.arrayBuffer()); let end = raw.lastIndexOf(10) + 1;                                  // only whole lines
  if (from && !end) return old; const all = Analyze.parse(new TextDecoder().decode(raw.subarray(0, end)), from ? old.fixes : null);
  const w = all.length ? await along(all) : null, d = Analyze.day(all, w && w.m, w && w.height), rode = new Set(d.segs.filter((q) => q.type === "lift" && q.id).map((q) => q.id));
  // each part of the day has its own ski area; the day is called after all of them
  const names = d.parts.map((p) => { if (!w) return ""; const ids = new Set(d.segs.filter((q) => q.type === "lift" && q.id && q.a >= p.a && q.b <= p.b).map((q) => q.id)); return Area.areaName(w.m.lifts.filter((l) => ids.has(l.id))); }), all1 = [...new Set(names.filter(Boolean))];
  d.parts.forEach((p, k) => (p.area = names[k])); d.segs.filter((q) => q.type === "part").forEach((q, k) => (q.area = (d.parts.find((p) => p.a === q.a) || {}).area || ""));
  return { id, size: from + end, fixes: all, named: !!w, areaName: w ? all1.join(", ") || Area.areaName(w.m.lifts.filter((l) => rode.has(l.id))) || Area.areaName(w.m.lifts) : "", d };
}
function sum(x) { const s = x.d.stats; return Object.assign({ ver: VER, size: x.size, name: x.areaName, max: s.max, drop: s.drop, far: s.far, runs: s.runs, lifts: s.lifts, start: s.start, end: s.end, top: s.top, food: s.time.food, lift: s.time.lift, run: s.time.run }, more(x)); }
const COLOURS = [["novice", "Green"], ["easy", "Blue"], ["intermediate", "Red"], ["advanced", "Black"], ["other", "Unknown"]];
const dk = (d) => (d === "expert" || d === "extreme" || d === "freeride" ? "advanced" : COLOURS.some((c) => c[0] === d) ? d : "other");
const runName = (r) => (r && r.names && r.names.length ? r.names.map(piste).join(", ") : "");
/** a day's records: where the top speed was, the longest and steepest runs, metres up by lift, the slopes and lifts by name */
function more(x) {
  const s = x.d.stats, D = x.d.D, runs = x.d.segs.filter((q) => q.type === "run"), lifts = x.d.segs.filter((q) => q.type === "lift");
  const best = (f) => runs.reduce((m, r) => (!m || f(r) > f(m) ? r : m), null), one = (r, v) => r && { v, name: runName(r), t: r.t0, diff: dk(r.diff) };
  const fast = runs.find((r) => r.maxAt === s.maxAt) || best((r) => r.max), long = best((r) => r.far), steep = best((r) => r.drop), quick = best((r) => r.avg);
  const diff = {}, liftN = {}, runN = {}; for (const r of runs) { const k = dk(r.diff); diff[k] = (diff[k] || 0) + r.far; for (const n of new Set(r.names)) runN[n] = (runN[n] || 0) + 1; }
  for (const l of lifts) if (l.name) liftN[l.name] = (liftN[l.name] || 0) + 1;
  let low = Infinity; for (let i = 0; i < D.n; i++) if (D.h[i] < low) low = D.h[i];
  return { maxName: runName(fast), maxT: D.n ? D.t[Math.min(D.n - 1, s.maxAt)] : 0, maxAt: s.maxAt, longest: one(long, long && long.far), steep: one(steep, steep && steep.drop), quick: one(quick, quick && quick.avg),
    up: lifts.reduce((a, l) => a + (l.down ? 0 : Math.max(0, l.rise || 0)), 0), queue: s.time.queue, avg: runs.reduce((a, r) => a + r.skiFar, 0) / Math.max(1, runs.reduce((a, r) => a + r.skiSecs, 0)), diff, liftN, runN, turns: turnsOf(runs), low: isFinite(low) ? Math.round(low) : 0 };
}
const rec = (k, v, sub, attr) => `<${attr ? "button" : "div"} class="row"${attr ? " " + attr : ""}><div><b>${k}</b>${sub ? `<small>${sub}</small>` : ""}</div><div class="n">${v}</div></${attr ? "button" : "div"}>`;
/** turns are only counted from the motion sensors, and only where their signal was good enough (analyze.js): always "about" */
const turnsText = (r) => (r.turns && r.turns.n > 1 ? "about " + r.turns.n + " turns" : "");
function turnsOf(runs) { const l = runs.filter((r) => r.turns), a = (f) => l.reduce((q, r) => q + r.turns[f], 0); return l.length ? { n: a("n"), left: a("left"), right: a("right"), on: l.length } : null; }
const wh = (a) => esc(a.filter(Boolean).join(" · "));
/** km on each colour of slope, as a bar */
function colours(diff) {
  const all = COLOURS.map(([k, n]) => [k, n, diff[k] || 0]).filter((c) => c[2] > 0), tot = all.reduce((a, c) => a + c[2], 0); if (!tot) return "";
  return `<div class="split">${all.map((c) => `<i class="${c[0]}" style="flex:${c[2].toFixed(0)}"></i>`).join("")}</div><div class="leg">${all.map((c) => `<div><i class="${c[0]}"></i>${c[1]}<b>${txt(far(c[2]))}</b></div>`).join("")}</div>`;
}
/** the records of one day; the top speed opens the replay at that moment */
function dayRecords(x) {
  const s = x.d.stats, m = more(x); if (!s.runs) return "";
  return `<h2>Records</h2>` + rec("Top speed", kmh(s.max) + " " + su(), wh([m.maxName, "at " + clock(m.maxT)]), x.d.D.n > 1 ? `data-at="${m.maxAt}"` : "")
    + (m.longest ? rec("Longest run", txt(far(m.longest.v)), wh([m.longest.name, "at " + clock(m.longest.t)])) : "")
    + (m.steep ? rec("Most vertical in one run", txt(high(m.steep.v)), wh([m.steep.name, "at " + clock(m.steep.t)])) : "")
    + (m.quick ? rec("Fastest run on average", kmh(m.quick.v) + " " + su(), wh([m.quick.name, "at " + clock(m.quick.t)])) : "")
    + rec("Average speed on skis", kmh(m.avg) + " " + su(), "without walking and standing")
    + (m.turns && m.turns.n > 1 ? rec("Turns", "about " + (m.turns.n > 100 ? Math.round(m.turns.n / 10) * 10 : m.turns.n), wh([m.turns.left + " left, " + m.turns.right + " right", m.turns.on < s.runs && "counted on " + m.turns.on + " of " + s.runs + " runs"])) : "")
    + (m.up ? rec("Up by lift", txt(high(m.up))) : "") + (m.queue >= 60 ? rec("Waiting at lifts", mins(m.queue)) : "") + (m.low ? rec("Lowest point", txt(high(m.low))) : "")
    + (Object.keys(m.diff).length ? `<h2>Slopes by colour</h2>` + colours(m.diff) : "");
}
/** everything ever recorded */
function allTime(days) {
  const S = days.filter((d) => d.sum && d.sum.ver === VER); if (!S.length) return "";
  const add = (f) => S.reduce((a, d) => a + (d.sum[f] || 0), 0), top = (f) => S.reduce((m, d) => (!m || (d.sum[f] || 0) > (m.sum[f] || 0) ? d : m), null);
  const most = (k) => { const n = {}; for (const d of S) for (const [a, c] of Object.entries(d.sum[k] || {})) n[a] = (n[a] || 0) + c; return Object.entries(n).sort((a, b) => b[1] - a[1])[0]; };
  const runBest = (k) => S.reduce((m, d) => (d.sum[k] && (!m || d.sum[k].v > m.r.v) ? { d, r: d.sum[k] } : m), null);
  const diff = {}; for (const d of S) for (const [k, v] of Object.entries(d.sum.diff || {})) diff[k] = (diff[k] || 0) + v;
  const fast = top("max"), big = top("drop"), farD = top("far"), many = top("runs"), long = runBest("longest"), lift = most("liftN"), run = most("runN"), areas = new Set(S.map((d) => d.sum.name).filter(Boolean));
  const on = (d) => `data-day="${esc(d.id)}"`, day = (d) => date(d.id).replace(/^\w+, /, "");
  return `<h2>All time</h2><div class="nums" style="margin-top:12px"><div><b>${days.length}</b>${days.length === 1 ? "Day" : "Days"}</div><div><b>${nu(high(add("drop")))}</b>Vertical</div><div><b>${nu(far(add("far")))}</b>Distance</div><div><b>${add("runs")}</b>Runs</div><div><b>${add("lifts")}</b>Lifts</div><div><b>${kmh(fast.sum.max)}<i>${su()}</i></b>Top speed</div><div><b>${Math.round(add("run") / 360) / 10}<i>h</i></b>On skis</div><div><b>${nu(high(add("up")))}</b>Up by lift</div><div><b>${areas.size}</b>${areas.size === 1 ? "Ski area" : "Ski areas"}</div></div><div style="margin-top:14px">`
    + rec("Top speed", kmh(fast.sum.max) + " " + su(), wh([fast.sum.maxName, fast.sum.name, day(fast)]), on(fast))
    + rec("Biggest day", txt(high(big.sum.drop)), wh([big.sum.name, day(big)]), on(big)) + rec("Longest day", txt(far(farD.sum.far)), wh([farD.sum.name, day(farD)]), on(farD))
    + rec("Most runs in a day", String(many.sum.runs), wh([many.sum.name, day(many)]), on(many)) + (long ? rec("Longest run", txt(far(long.r.v)), wh([long.r.name, long.d.sum.name, day(long.d)]), on(long.d)) : "")
    + (lift ? rec("Most ridden lift", lift[1] + (lift[1] === 1 ? " ride" : " rides"), esc(lift[0])) : "") + (run ? rec("Favourite slope", run[1] + (run[1] === 1 ? " run" : " runs"), esc(piste(run[0]))) : "")
    + (add("queue") >= 60 ? rec("Waiting at lifts", mins(add("queue"))) : "") + (add("food") >= 60 ? rec("Time in restaurants", mins(add("food"))) : "")
    + `</div>` + (Object.keys(diff).length ? `<h2>Slopes by colour</h2>` + colours(diff) : "");
}
let busyLive = false, liveAt = 0, liveGap = 4000;
async function live(force) {
  if (!U.st.id || busyLive || document.hidden || (!force && Date.now() - liveAt < liveGap)) return; busyLive = true; liveAt = Date.now();
  try { U.live = await readDay(U.st.id, U.live); } catch {} busyLive = false; liveGap = Math.max(4000, (Date.now() - liveAt) * 15); paint(); if (U.view === "map" && !U.day) track();
}

// ---------- pieces ----------
/** what a stretch was, corrected by hand (kept in the day's file): the button that is lit is what counts now */
const askRow = (s, i) => (api.correct ? `<div class="fix"><button class="sm ${s.type === "run" ? "on" : ""}" data-fix="s" data-i="${i}">Skiing</button><button class="sm ${s.type === "car" ? "on" : ""}" data-fix="c" data-i="${i}">Car, bus, train</button><button class="sm" data-seg="${i}">Map</button></div>` : "");
async function correct(x, s, k) {
  api.correct(x.id, Math.floor(s.t0 * 10) / 10, Math.ceil(s.t1 * 10) / 10, k); Fx.say(k === "s" ? "Counts as skiing" : "Doesn't count");
  if (U.live && U.live.id === x.id) { while (busyLive) await new Promise((r) => setTimeout(r, 60)); await live(true); } if (U.day && U.day.id === x.id && U.view !== "map") { try { const y = await readDay(x.id); if (U.day && U.day.id === x.id) U.day = y; } catch {} } paint(); if (!U.st.rec || U.st.id !== x.id) sums();
}
const segName = (s) => (s.type === "run" ? "Run " + s.no : s.type === "lift" ? s.name || "Lift" : s.type === "food" ? s.name : s.type === "car" ? "Car, bus or train" : s.type === "part" ? "Went on" : "Break");
/** the row keeps its element while others come in above it */
const key = (s) => (s.type === "part" ? "p" : "s") + Math.round(s.t0);
/** the rows of the day; when it has several parts, the first one gets its line too */
function segRow(s, i) {
  const t = `<div class="n">${short(s.dur)}<small>${clock(s.t0)}</small></div>`, w = (a) => a.filter(Boolean).join(" · ");
  if (s.type === "run" && (!s.sure || s.own)) return `<div class="row" data-k="${key(s)}"><span class="k run">${IC.run}</span><div><b>${s.own ? "" : "Not sure: "}Run ${s.no}${s.own ? "" : "?"}</b><small>${w([txt(far(s.far)), txt(high(s.drop)) + " down", "top " + kmh(s.max) + " " + su(), turnsText(s), s.own ? "corrected by you" : "counts for now"])}</small>${askRow(s, i)}</div>${t}</div>`;
  if (s.type === "run") return `<button class="row" data-k="${key(s)}" data-seg="${i}"><span class="k run">${IC.run}</span><div><b>Run ${s.no}</b><small>${s.names.length ? `<i class="d ${esc(s.diff)}"></i>${esc(s.names.map(piste).join(", "))}<br>` : ""}${w([txt(far(s.far)), txt(high(s.drop)) + " down", "top " + kmh(s.max) + " " + su(), turnsText(s)])}</small></div>${t}</button>`;
  if (s.type === "lift") return `<button class="row" data-k="${key(s)}" data-seg="${i}"><span class="k lift">${IC.lift}</span><div><b>${esc(s.name || KINDS[s.kind] || "Lift")}</b><small>${w([s.name && KINDS[s.kind], txt(high(Math.abs(s.rise))) + (s.down ? " down" : " up"), s.queue >= 45 && "waited " + mins(s.queue)])}</small></div>${t}</button>`;
  if (s.type === "food") return `<button class="row" data-k="${key(s)}" data-seg="${i}"><span class="k food">${IC.food}</span><div><b>${esc(s.name)}</b><small>${w([FOOD[s.kind] || "Restaurant", clock(s.t0) + " to " + clock(s.t1)])}</small></div>${t}</button>`;
  if (s.type === "part") return `<div class="row part" data-k="${key(s)}"><span class="k start">${IC.play}</span><div><b>${esc(s.area ? "Went on in " + s.area : "Went on")}</b><small>${mins(s.t0 - s.from)} in between, the way there doesn't count</small></div>${`<div class="n">${clock(s.t0)}</div>`}</div>`;
  if (s.type === "car") return `<div class="row" data-k="${key(s)}"><span class="k rest">${IC.car}</span><div><b>${s.sure ? "Car, bus or train" : "Not sure: car, bus or train?"}</b><small>${w([txt(far(s.far)), "top " + kmh(s.max) + " " + su(), s.own ? "corrected by you" : "doesn't count"])}</small>${askRow(s, i)}</div>${t}</div>`;
  return `<button class="row" data-k="${key(s)}" data-seg="${i}"><span class="k rest">${IC.rest}</span><div><b>Break</b><small>${clock(s.t0)} to ${clock(s.t1)}</small></div>${t}</button>`;
}
const segRows = (x) => { const l = x.d.segs.map((q, i) => segRow(q, i)), p = x.d.parts || []; if (p.length > 1) l.unshift(`<div class="row part"><span class="k start">${IC.play}</span><div><b>${esc(p[0].area ? "Began in " + p[0].area : "The day began")}</b></div><div class="n">${clock(p[0].t0)}</div></div>`); return l; };
/** the speed over the whole day: the fastest moment of every slice; a strip below says what was going on */
function chart(x, id) {
  const { D, segs } = x.d, N = 260, W = 520, H = 112, t0 = D.t[0], t1 = D.t[D.n - 1]; if (!(t1 - t0 > 60)) return "";
  const b = new Float32Array(N); for (let i = 0; i < D.n; i++) { const k = Math.min(N - 1, (D.t[i] - t0) / (t1 - t0) * N | 0); if (D.v[i] > b[k]) b[k] = D.v[i]; }
  const unit = U.mph ? 2.23694 : 3.6, top = Math.max(20, Math.ceil(Math.max(...b) * unit / 20) * 20), px = (t) => (t - t0) / (t1 - t0) * W, py = (v) => H - v * unit / top * H;
  let p = ""; b.forEach((v, i) => { p += (i ? "L" : "M") + (i / (N - 1) * W).toFixed(1) + "," + py(v).toFixed(1); });
  const col = { run: "var(--blue)", lift: "var(--grey)", food: "var(--amber)", rest: "var(--faint)", car: "var(--muted)" };
  x.bins = b; x.t0 = t0; x.t1 = t1;
  return `<div class="chart" id="${id}"><svg viewBox="0 0 ${W} 150" preserveAspectRatio="none" role="img" aria-label="Speed over the day, top ${kmh(x.d.stats.max)} ${su()}">
    ${[0, .5, 1].map((f) => `<line x1="0" x2="${W}" y1="${H * f}" y2="${H * f}" style="stroke:var(--line);stroke-width:1" vector-effect="non-scaling-stroke"/>`).join("")}
    <path d="${p}L${W},${H}L0,${H}Z" style="fill:var(--blue);opacity:.12;stroke:none"/><path d="${p}" style="stroke:var(--blue);stroke-width:2" vector-effect="non-scaling-stroke"/>
    ${segs.filter((s) => s.type !== "part").map((s) => `<rect x="${px(s.t0).toFixed(1)}" y="${H + 8}" width="${Math.max(1, px(s.t1) - px(s.t0) - 1).toFixed(1)}" height="6" rx="1.5" style="fill:${col[s.type]};stroke:none"/>`).join("")}</svg>
    <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:-14px"><span>${clock(t0)}</span><span>${clock(t1)}</span></div><div style="position:absolute;right:0;top:-17px;font-size:11px;color:var(--muted)">${top} ${su()}</div></div>`;
}
function touchChart(el, x) {
  el._x = x; if (el._on) return; el._on = true; let tip = null, ln = null;
  const show = (e) => {
    const x = el._x, r = el.querySelector("svg").getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), t = x.t0 + f * (x.t1 - x.t0), v = x.bins[Math.min(x.bins.length - 1, f * x.bins.length | 0)], s = x.d.segs.find((q) => t >= q.t0 && t <= q.t1);
    if (!tip) { tip = document.createElement("div"); tip.className = "tip"; ln = document.createElement("div"); ln.style.cssText = "position:absolute;top:0;height:112px;width:1px;background:var(--muted);pointer-events:none"; tip._own = ln._own = true; el.append(ln, tip); }
    tip.textContent = `${clock(t)} · ${kmh(v)} ${su()}${s ? " · " + segName(s) : ""}`; const w = tip.offsetWidth / 2; tip.style.left = Math.max(w, Math.min(r.width - w, f * r.width)) + "px"; ln.style.left = f * r.width + "px";
  };
  const hide = () => { if (tip) { tip.remove(); ln.remove(); tip = ln = null; } };
  el.onpointerdown = show; el.onpointermove = (e) => { if (e.pointerType === "mouse" || e.buttons) show(e); }; el.onpointerleave = el.onpointercancel = hide;
}
function split(st) {
  const T = st.time, total = st.end - st.start - (st.away || 0), rows = [["Skiing", T.run, "--blue"], ["On lifts", T.lift, "--grey"], ["Restaurants", T.food, "--amber"], ...(T.car ? [["Car, bus, train", T.car, "--muted"]] : []), ["Other", Math.max(0, total - T.run - T.lift - T.food - (T.car || 0)), "--faint"]];
  return `<div class="split">${rows.filter((r) => r[1] > 0).map((r) => `<i style="flex:${r[1].toFixed(0)};background:var(${r[2]})"></i>`).join("")}</div><div class="leg">${rows.map((r) => `<div><i style="background:var(${r[2]})"></i>${r[0]}<b>${r[1] < 1 ? "0 min" : mins(r[1])}</b></div>`).join("")}</div>`;
}
const nums = (s) => `<div class="nums"><div><b>${kmh(s.max)}<i>${su()}</i></b>Top speed</div><div><b>${nu(high(s.drop))}</b>Vertical</div><div><b>${nu(far(s.far))}</b>Distance</div><div><b>${s.runs}</b>Runs</div><div><b>${s.lifts}</b>Lifts</div><div><b>${s.top ? nu(high(s.top)) : "0"}</b>Highest point</div></div>`;

// ---------- Ski: recording ----------
function doing() {
  const s = U.st; if (!s.rec) return ""; if (s.brk) return `<em>Break</em> · ${short(Date.now() / 1000 - s.brk.since)} · ${s.brk.until ? "goes on at " + clock(s.brk.until) : "goes on when you ski off"}`; if (!s.gps) return "Location is off. Turn it on in Android's quick settings.";
  if (!s.t || Date.now() / 1000 - s.t > 20) return "Waiting for GPS";
  const n = U.live ? Analyze.now(U.live.d) : { type: "still" }, b = (t) => `<em>${esc(t)}</em>`;
  if (n.type === "lift") return `On ${b(n.seg.name || "a lift")} · ${short(n.dur)}`; if (n.type === "car") return "In a car, bus or train"; if (n.type === "food") return `At ${b(n.seg.name)} · ${mins(n.dur)}`;
  if (n.type === "run" && s.v > 1) return `${b("Run " + n.seg.no)}${n.seg.names.length ? " · " + esc(piste(n.seg.names[n.seg.names.length - 1])) : ""}`; if (n.type === "rest") return `Break · ${mins(n.dur)}`; return s.v > 1.5 ? "Moving" : "Standing still";
}
/** the main screen's numbers, the same as on the screen that comes up when the phone is taken out (Front.kt): top speed large, the others below each other */
function board(s, avg, label, wait) { const n = (v) => (wait ? "–" : v);   // wait: the day is still being read
  const line = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  return `<div class="top"><span>${label}</span><b>${n(kmh(s.max || 0))}<i>${su()}</i></b></div><div class="col">${line("Average speed", `${n(kmh(avg || 0))}<i>${su()}</i>`)}${line("Runs", n(s.runs || 0))}${line("Length", wait ? "–" : nu(far(s.far || 0)))}</div>`;
}
/** a few runs, the newest first */
function lastRuns(x) {
  const l = x.d.segs.map((q, i) => [q, i]).filter((q) => q[0].type === "run").slice(-3).reverse(); if (!l.length) return "";
  return `<h2>Last runs</h2><div class="hist">${l.map(([r, i]) => `<button data-k="r${Math.round(r.t0)}" data-seg="${i}"><i class="d ${esc(r.diff)}"></i><span>${esc(runName(r) || "Run " + r.no)}</span><small>${txt(far(r.far))}</small><b>${kmh(r.max)} ${su()}</b></button>`).join("")}</div>`;
}
const lastDays = (l) => `<h2>Last days</h2><div class="hist">${l.slice(0, 4).map((d) => `<button data-day="${esc(d.id)}"><span>${esc(new Date(d.id + "T12:00:00").toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short" }))}</span><small>${d.sum.runs} ${d.sum.runs === 1 ? "run" : "runs"}</small><b>${kmh(d.sum.max)} ${su()}</b></button>`).join("")}</div>`;
/** the value from Gluco, only to look at */
const ago = (m) => (m < 1 ? "just now" : m < 60 ? m + " min ago" : (m / 60 | 0) + " h ago");
function sugarHtml() {
  const g = U.sugar; if (!g) return ""; const none = !g.text;
  return `<div class="sugar ${g.old ? "old" : esc(g.range)}"><div>Glucose<small>${none ? "No value for " + ago(g.age).replace(" ago", "") + ". Look in CamAPS" : ago(g.age) + (g.old ? ", old. Look in CamAPS" : "")}</small></div><b>${none ? "–" : esc(g.text) + (g.arrow ? " " + esc(g.arrow) : "")}${none ? "" : `<i>${esc(g.unit)}</i>`}</b></div>`;
}
function skiHtml() {
  const s = U.st, x = U.live && U.live.id === s.id ? U.live : null, up = s.update || {};
  const today = x && x.d.D.n > 1 ? x : null, past = s.rec || today ? [] : (ask("days") || []).filter((d) => d.sum && d.sum.runs).sort((a, b) => (a.id < b.id ? 1 : -1));
  let h = `<header>${JARVIS}<b>Moonbase Ski</b><span class="st"><span class="dot ${s.brk ? "brk" : s.rec ? "on" : ""}"></span>${s.brk ? "Break" : s.rec ? "Recording" : "Not recording"}</span><button class="ic" data-a="set" aria-label="Settings">${IC.gear}</button></header>`;
  if (s.rec) h += `<div class="now"><span class="doing" id="doing">${doing()}</span><b><span id="v">${kmh(s.v || 0)}</span> ${su()}</b></div>`;
  if (s.rec || today) h += board(today ? today.d.stats : {}, today ? more(today).avg : 0, "Top speed", s.rec && !x) + (today ? lastRuns(today) : "");
  else if (past.length) h += board(past[0].sum, past[0].sum.avg, "Top speed on " + date(past[0].id).replace(/,.*/, "") + ", " + date(past[0].id).replace(/^\w+, /, "")) + lastDays(past);
  else h += `<div class="ready">Ready for the mountain</div><div class="note">Start it once and put the phone away. Speed, lifts, runs and restaurants are noted by themselves, also with the screen off.</div>`;
  h += sugarHtml() + '<div class="acts">';
  if (s.rec) h += U.sure ? `<div class="two"><button class="go soft" data-a="no">Keep recording</button><button class="go red" data-a="stop">Finish</button></div>` : `<div class="two"><button class="go ${s.brk ? "green" : "amber"}" data-a="${s.brk ? "goon" : "break"}">${s.brk ? "Go on now" : "Take a break"}</button><button class="go soft" data-a="sure">Finish the day</button></div>`;
  else h += `<button class="go green" data-a="start">${today ? "Continue recording" : "Start recording"}</button>`;
  h += "</div>";
  if (!s.rec && s.ended) h += `<div class="note">${esc(s.ended)}</div>`;
  if (U.told) h += `<div class="note">${esc(U.told)}</div>`;
  if (s.note) h += `<div class="note bad">${esc(s.note)}</div>`;
  if (today) { const q = today.d.stats; h += `<div class="nums"><div><b>${nu(high(q.drop))}</b>Vertical</div><div><b>${q.lifts}</b>Lifts</div><div><b>${q.top ? nu(high(q.top)) : "0"}</b>Highest point</div></div>`; }
  if (api.auto) h += `<button class="row" data-a="starts" style="margin-top:14px"><span class="k start">${IC.play}</span><div>Start by itself<small>${esc(startText())}</small></div><span class="n" style="color:var(--muted);font-size:20px">›</span></button>`;
  h += `<button class="row" data-a="auto" style="margin-top:${api.auto ? 0 : 14}px"><span class="k end">${IC.pause}</span><div>Finish by itself<small>${esc(autoText())}</small></div><span class="n" style="color:var(--muted);font-size:20px">›</span></button>`;
  if (!s.rec && U.fresh && !today) h += `<h2>Had the app before?</h2>${backupHtml()}`;
  if (s.rec && x && !x.named && x.fixes.length > 1 && !s.online && !pack("lifts").here && !pack("lifts").old) h += `<div class="note">Lifts and runs get their names as soon as the phone is online.</div>`;
  if (up.latest) h += `<h2>Update</h2><div class="row"><div>Version ${esc(up.latest)}<small>${esc(up.note || "A new version is ready")}</small></div><button class="sm on" data-a="update">${up.state === "downloading" ? up.progress + " %" : "Update"}</button></div>`;
  if (today) h += chart(today, "ch") + (today.d.segs.length ? `<h2>Today</h2>` + [...segRows(today)].reverse().join("") : "");
  return h;
}

// ---------- Logbook ----------
let summing = false; const seen = () => "m" + [pack("lifts").at ? pack("lifts").v || 1 : 0, +!!pack("alps").here, +!!pack("europe").here].join("");      // what a day was worked out with
async function sums() {
  if (summing) return; summing = true;
  for (const d of ask("days") || []) {
    const s = d.sum, ok = s && s.ver === VER && s.size === d.size && s.seen === seen();
    if (ok || !d.size || (U.st.rec && d.id === U.st.id)) continue;
    try { const was = seen(), x = await readDay(d.id), n = sum(x), keep = s && s.size === d.size && s.name && !n.name;       // outside Europe the names are only online: what is known stays
      api.saveDay(d.id, JSON.stringify(Object.assign(keep ? Object.assign({}, s, { ver: VER }) : n, { size: d.size, seen: was }))); if (U.view === "log" && !U.day) paint(); } catch {}
  }
  summing = false;
}
const season = (id) => { const [y, m] = id.split("-").map(Number), a = m >= 9 ? y : y - 1; return `${a}/${String(a + 1).slice(2)}`; };
function logHtml() {
  const days = (ask("days") || []).filter((d) => d.size).sort((a, b) => (a.id < b.id ? 1 : -1)), by = new Map();
  for (const d of days) { const k = season(d.id); by.set(k, (by.get(k) || []).concat(d)); }
  let h = `<header><b>Logbook</b><button class="ic" data-a="set" aria-label="Settings">${IC.gear}</button></header>`;
  if (!days.length) return h + `<div class="note" style="margin-top:28px">Your days on the mountain will be here, each with its runs, lifts, restaurants and a 3D replay.</div>`;
  h += allTime(days);
  for (const [k, list] of by) {
    const S = list.map((d) => d.sum).filter(Boolean), add = (f) => S.reduce((a, s) => a + (s[f] || 0), 0);
    h += `<h2>Season ${k}</h2><div class="nums" style="margin-top:12px"><div><b>${list.length}</b>${list.length === 1 ? "Day" : "Days"}</div><div><b>${nu(high(add("drop")))}</b>Vertical</div><div><b>${nu(far(add("far")))}</b>Distance</div><div><b>${add("runs")}</b>Runs</div><div><b>${add("lifts")}</b>Lifts</div><div><b>${kmh(Math.max(0, ...S.map((s) => s.max)))}<i>${su()}</i></b>Top speed</div></div><div style="margin-top:20px">`;
    h += list.map((d) => { const s = d.sum; return `<button class="row" data-k="d${esc(d.id)}" data-day="${esc(d.id)}"><div><b>${esc(date(d.id))}</b><small>${s ? esc([s.name, s.runs + (s.runs === 1 ? " run" : " runs"), txt(high(s.drop))].filter(Boolean).join(" · ")) : "Working it out"}</small></div><div class="n">${s ? `${kmh(s.max)} ${su()}<small>top speed</small>` : ""}</div></button>`; }).join("") + "</div>";
  }
  return h;
}
async function openDay(id) {
  U.day = { id, wait: true }; U.sure = false; delete spots["day " + id]; paint();
  try { const x = await readDay(id); if (U.day && U.day.id === id) U.day = x; } catch (e) { if (U.day) U.day = { id, err: e.message }; } paint();
}
function dayHtml() {
  const x = U.day, h = `<header><button class="ic" data-a="back" aria-label="Back">${IC.back}</button><b>${esc(date(x.id))}</b></header>`;
  if (x.wait) return h + `<div class="note" style="margin-top:28px">Working it out</div>`; if (x.err) return h + `<div class="note bad">${esc(x.err)}</div>`;
  const s = x.d.stats, lift = new Map(); for (const q of x.d.segs) if (q.type === "lift") { const k = q.name || "Unnamed lift", o = lift.get(k) || { n: 0, t: 0, w: 0 }; o.n++; o.t += q.dur; o.w += q.queue; lift.set(k, o); }
  return h + `<div class="note">${esc([x.areaName, clock(s.start) + " to " + clock(s.end)].filter(Boolean).join(" · "))}</div>${nums(s)}`
    + (x.d.D.n > 1 ? `<button class="go" data-a="replay">See it in 3D</button>` : "") + (x.named ? "" : `<div class="note">${U.st.online ? "No lifts are known around here." : "Lifts and restaurants get their names as soon as the phone is online."}</div>`)
    + dayRecords(x) + chart(x, "ch") + `<h2>Where the time went</h2>` + split(s)
    + (lift.size ? `<h2>Lifts</h2>` + [...lift].sort((a, b) => b[1].n - a[1].n).map(([k, o]) => `<div class="row"><div><b>${esc(k)}</b><small>${o.n === 1 ? "1 ride" : o.n + " rides"}${o.w >= 45 ? " · waited " + mins(o.w) : ""}</small></div><div class="n">${mins(o.t)}</div></div>`).join("") : "")
    + `<h2>The day</h2>` + (segRows(x).join("") || `<div class="note">No runs or lifts were found in this recording.</div>`)
    + (U.sure ? `<div class="two"><button class="go soft" data-a="no">Keep it</button><button class="go red" data-a="delday">Delete for good</button></div>` : `<button class="go soft" data-a="sure">Delete this day</button>`);
}

// ---------- Map ----------
let map = null, play = null, opened = false, drawn = null;
/** all of the Alps, as large as they fit on the screen */
const alps = () => ({ lat: 46, lon: 10.6, dist: 1270000 / Math.max(.4, Math.min(1.4, map.cam.aspect || 1)), az: 0, tilt: 70 });
function need3d() {
  if (map) return map;
  try { map = new Map3D($("#gl"), $("#labels"), {
    light, index: groundIndex, tile: groundOf, land: landOf, areas: skiAreas, pieces: async (n) => { const g = await pieces(n); if (!g) throw new Error("Failed"); return g; },
    onTap: (t) => { if (U.day) return; if (t && t.area) return goArea(t.area); if (t && t.tour) return Places.open(t.tour); if (U.route && U.route.pick && t && t.at) return pickSpot(spot(t)); U.sel = t; paintCard(); }, onMove: () => paintCard(),
  }); flat(pf("flat") === "1"); Places.ready(map); } catch { $("#mapCard").innerHTML = "<div><h3>No 3D here</h3><p>This phone's Android System WebView can't draw 3D. Update it in the Play Store.</p></div>"; }
  return map;
}
/** the 2D map (painted like a slope map, from above) or the 3D one; the button names the other */
function flat(on) { map.setFlat(on); const b = $("#flatBtn"); b.textContent = on ? "3D" : "2D"; b.setAttribute("aria-label", on ? "3D map" : "2D map"); }
/** the view that shows a whole ski area */
function frameOf(a) {
  const k = Math.cos(a[5][0][0] / 100 * Math.PI / 180) * 1.112, b = Area.bounds(a[5]), w = Math.max((b[2] - b[0]) * 1.112, (b[3] - b[1]) * k) + 5; return { lat: (b[0] + b[2]) / 200, lon: (b[1] + b[3]) / 200, dist: Math.max(9000, Math.min(60000, w * 1150 / Math.min(1, map.cam.aspect || 1))), az: 0, tilt: 46 };
}
function goArea(a) { U.sel = null; map.go(frameOf(a)); paintCard(); }
/** the ski area in the middle of the map */
function middle() {
  const w = map && map.index && map.where(); if (!w || !skiList || w.dist > 62000) return null; let best = null, bd = 6 + w.dist / 9000; const k = Math.cos(w.lat * Math.PI / 180);
  for (const a of skiList) for (const p of a[5]) { const d = Math.hypot(p[0] / 100 - w.lat, (p[1] / 100 - w.lon) * k) * 111.2 - Math.min(1.2, a[4] / 40); if (d < bd) { bd = d; best = a; } }
  return best;
}
function track() {
  if (!map) return; const x = U.day && U.day.d ? U.day : U.live && U.st.id === U.live.id ? U.live : null, d = x ? x.d : null;
  if (drawn !== d) { map.setTrack(d); drawn = d; if (U.day && d) map.frameTrack(!opened); }
  if (!U.day) me();
}
function me() { const s = U.st; if (map) map.setMe(s.lat || null, s.lon); }
/** flies to a position; where there are no mountains, to the nearest ski area */
async function toMe(dist, quiet) {
  if (U.sel && U.sel.note) { U.sel = null; paintCard(); }
  const s = U.st, t0 = Date.now(); while (!map.index && Date.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 100)); if (!map.index || U.view !== "map" || U.day) return;
  const on = (z) => { const L = Ground.LV[z]; return map.has(z, Math.floor(s.lat / L.a), Math.floor(s.lon / L.b)); }; if (on(0)) return map.go({ lat: s.lat, lon: s.lon, dist: on(2) ? dist : Math.max(dist, 30000), tilt: 50 }, quiet);
  if (quiet) return; const l = await skiAreas().catch(() => null); if (!l) return; let best = null, bd = Infinity; const P = Area.proj(s.lat, s.lon);
  for (const a of l) if (a[4] > 2) for (const p of a[5]) { const d = Math.hypot(...P.xy(p[0] / 100, p[1] / 100)); if (d < bd) { bd = d; best = a; } } if (!best) return; goArea(best);
  U.sel = { note: "There are no ski lifts where you are. This is the nearest ski area, " + txt(far(bd)) + " away." }; paintCard();
}
function openMap() {
  if (!map) return; if (map.index) skiAreas().catch(() => {}); const s = U.st;
  if (!U.day && !opened) {
    // where the map was left; while recording, where one is
    const v = api.pref("view") || "", p = v.split(","), off = s.rec && s.lat && (p[0] !== "w" || Math.hypot(+p[1] - s.lat, (+p[2] - s.lon) * .7) > .2);
    if (off || !map.look(v)) { map.go(alps(), true); if (off) toMe(9000, true); }
  }
  track(); opened = true; api.locate(); paintCard();
}
function paintCard() {
  if (U.view !== "map" || !map) return; const c = $("#mapCard"), here = !U.day && middle(), al = pack("alps"); $("#areaBtn").textContent = U.day ? "Back to the day" : here ? here[0].split(/[,(]/)[0].trim() : "Ski areas";
  $("#mapSide").hidden = !map.index;
  if (!map.index) {
    const h = al.busy ? `<h3>Getting the Alps</h3><p>${al.progress} % of ${MB.alps} MB</p><div class="bar"><i style="width:${al.progress}%"></i></div>` : U.st.online ? "<h3>Opening the map</h3>" : "<h3>No map yet</h3><p>The Alps download by themselves as soon as the phone is on Wi-Fi. After that the map works without reception.</p>";
    if (U.card !== h) { U.card = h; card(h, "wait"); } return;
  }
  if (U.card) { U.card = ""; c.innerHTML = ""; }
  if (U.day && U.day.d) return paintReplay();
  if (!U.sel && U.route) return paintRoute(); U.cardRoute = "";
  const t = U.sel || (map.lost() ? { lost: true, note: U.st.online ? "This mountain couldn't be loaded. Trying again." : "This mountain isn't on the phone and there is no internet. Download \"All other mountains of Europe\" in the settings to have it everywhere." } : null); if (!t) { Morph.drop("card"); if (c.firstChild) c.innerHTML = ""; return; } if (t.note) return card(`<div class="hd"><div><p>${esc(t.note)}</p></div>${t.lost ? "" : `<button class="ic" data-a="unsel" aria-label="Close">${IC.x}</button>`}</div>`, "note");
  const x = U.live && U.live.d, n = x ? x.segs.filter((s) => s.id === (t.lift || t.place).id) : [], sumT = n.reduce((q, s) => q + s.dur, 0), w = (l) => l.filter(Boolean).join(" · ");
  card(`<div class="hd"><div><h3>${esc((t.lift || t.place).name || KINDS[(t.lift || {}).type] || "Lift")}</h3><p>${t.lift ? `<i class="d" style="background:${Map3D.colour(t.lift.type, light)}"></i>` + w([KINDS[t.lift.type], t.lift.seats && t.lift.seats + " seats", txt(far(t.lift.len)), t.lift.rise > 5 && txt(high(t.lift.rise)) + " up"]) : Places.kind(t.place)}${n.length ? `<br>Today: ${t.lift ? (n.length === 1 ? "1 ride" : n.length + " rides") + ", " : ""}${mins(sumT)}` : ""}</p></div><button class="ic" data-a="unsel" aria-label="Close">${IC.x}</button></div>${t.place ? Places.facts(t.place, map.ground(...t.at), (m) => txt(high(m))) : ""}<div class="chips rt"><button class="sm" data-a="rto">${t.place && t.place.kind === "tour" ? "Route to its start" : "Route here"}</button><button class="sm" data-a="rfrom">Start here</button></div>`, "spot" + (t.lift || t.place).id);
}
// the replay: the whole day in about a minute, pauses shortened
function paintReplay() {
  const c = $("#mapCard"), D = U.day.d.D; if (c.querySelector("#scrub")) return; Morph.drop("card");
  c.innerHTML = `<div><div class="hd"><div><h3 id="rpT"></h3><p id="rpS"></p></div></div><div id="rpF" class="fix" hidden></div><div class="play"><button class="ic" id="rpB" data-a="play" aria-label="Play">${IC.play}</button><input id="scrub" type="range" min="0" max="${D.n - 1}" value="${D.n - 1}" aria-label="Time of day"></div></div>`;
  $("#scrub").oninput = (e) => { stopPlay(); seek(+e.target.value); }; const p = U.seek; U.seek = null; seek(p == null ? D.n - 1 : p); if (p != null) map.go(Object.assign({ dist: 2600, tilt: 50 }, at(p)));
}
const at = (i) => { const D = U.day.d.D, p = D.P.ll(D.x[i], D.y[i]); return { lat: p[0], lon: p[1] }; };
function seek(i) {
  const { D, segs } = U.day.d, s = segs.find((q) => i >= q.a && i <= q.b), end = i >= D.n - 1; i = Math.min(D.n - 1, i | 0); U.pos = i;
  $("#scrub").value = i; map.until(end ? null : i); const q = at(i); map.setMe(end ? null : q.lat, q.lon);
  $("#rpT").textContent = end ? date(U.day.id) : s ? (s.type === "run" ? "Run " + s.no + (s.names.length ? " · " + piste(s.names[0]) : "") : segName(s)) : "On the way";
  $("#rpS").textContent = end ? `${U.day.d.stats.runs} ${U.day.d.stats.runs === 1 ? "run" : "runs"} · ${txt(high(U.day.d.stats.drop))} · top ${kmh(U.day.d.stats.max)} ${su()}` : `${clock(D.t[i])} · ${kmh(D.v[i])} ${su()} · ${txt(high(D.h[i]))}`;
  // any run or ride can be corrected here, also one the app was sure of
  const f = $("#rpF"), on = !end && !play && s && api.correct && (s.type === "run" || s.type === "car"), k = on ? segs.indexOf(s) + s.type : ""; f.hidden = !on; if (f.dataset.k !== k) { f.dataset.k = k; f.innerHTML = on ? `<button class="sm" data-fix="${s.type === "run" ? "c" : "s"}" data-i="${segs.indexOf(s)}">${s.type === "run" ? "This was a car, bus or train" : "This was skiing"}</button>` : ""; }
}
function stopPlay() { if (play) { cancelAnimationFrame(play); play = null; const b = $("#rpB"); if (b) b.innerHTML = IC.play; } }
function startPlay() {
  const { D, segs } = U.day.d, kind = new Float32Array(D.n).fill(.15); for (const s of segs) kind.fill(s.type === "run" ? 1 : s.type === "lift" ? .35 : s.type === "car" ? .06 : .02, s.a, s.b + 1);
  let total = 0; for (let i = 1; i < D.n; i++) total += Math.min(30, D.t[i] - D.t[i - 1]) * kind[i]; const rate = total / Math.min(90, Math.max(12, total / 40));
  let i = U.pos >= D.n - 1 ? 0 : U.pos, last = 0, left = 0, paintAt = 0; $("#rpB").innerHTML = IC.pause;
  const f = (n) => { if (U.view !== "map" || !U.day) return stopPlay(); left += last ? Math.min(.1, (n - last) / 1000) * rate : 0; last = n; while (i < D.n - 1) { const c = Math.min(30, D.t[i + 1] - D.t[i]) * kind[i + 1]; if (left < c) break; left -= c; i++; }
    if (i >= D.n - 1) { seek(i); stopPlay(); map.frameTrack(); return; } if (n - paintAt > 30) { paintAt = n; seek(i); map.go(Object.assign({ dist: Math.min(map.to.dist, 3800) }, at(i))); } play = requestAnimationFrame(f); };
  play = requestAnimationFrame(f);
}

// ---------- the way somewhere: on slopes and lifts (route.js, on the phone), by car or bus when online ----------
const LEVELS = [["novice", "Green"], ["easy", "Blue"], ["intermediate", "Red"], ["advanced", "Black"]];
/** where the phone is, when it knows it from the last quarter of an hour */
const myPlace = () => { const s = U.st; return s.lat && Date.now() / 1000 - (s.t || 0) < 900 ? { lat: s.lat, lon: s.lon, name: "Where I am", me: true } : null; };
/** a tapped lift (its valley station) or restaurant */
const spot = (t) => (t.lift ? { lat: t.at[0], lon: t.at[1], name: t.lift.name || KINDS[t.lift.type] || "Lift", lift: t.lift.id } : { lat: t.at[0], lon: t.at[1], name: t.place.name || FOOD[t.place.kind] || "Restaurant" });
const level = () => { const v = +pf("level"); return pf("level") !== "" && v >= 0 && v <= 3 ? v : 3; };
function routeEnd(k, p) {
  const r = U.route = Object.assign(U.route || { level: level() }, { [k]: p, car: null, bus: null, res: null, g: null, show: "ski" }); U.sel = null;
  if (k === "to" && !r.from) r.from = myPlace(); r.pick = !r.from ? "from" : !r.to ? "to" : null; if (r.pick) { if (map) map.setRoute(null); return paintCard(); } plan();
}
function pickSpot(p) { const r = U.route; routeEnd(r.pick, p); }
const metres = (a, b) => { const P = Area.proj(a.lat, a.lon); return Math.hypot(...P.xy(b.lat, b.lon)); };
async function plan() {
  const r = U.route, id = r.id = (r.id || 0) + 1, a = r.from, b = r.to, d = metres(a, b); r.busy = true; r.none = false; paintCard();
  if (d < 40000) try {
    const m = .03, box = [Math.min(a.lat, b.lat) - m, Math.min(a.lon, b.lon) - m * 1.5, Math.max(a.lat, b.lat) + m, Math.max(a.lon, b.lon) + m * 1.5], list = await pieces(Area.pieceNames(...box));
    if (list && U.route === r && r.id === id) { const P = r.P = Area.proj((a.lat + b.lat) / 2, (a.lon + b.lon) / 2), h = map ? (x, y) => map.ground(...P.ll(x, y)) : null; r.g = Route.graph(Area.within(list, box), P, h); r.start = P.xy(a.lat, a.lon); r.goal = b.lift != null ? { lift: b.lift } : ((q) => ({ x: q[0], y: q[1] }))(P.xy(b.lat, b.lon)); }
  } catch {}
  if (U.route !== r || r.id !== id) return; r.busy = false; ski(r); r.show = r.res ? "ski" : "car"; drawRoute(true); paintCard();
  if (U.st.online && (!r.res || d > 3000)) online(r, id);
}
/** the way on skis at the level chosen; when there is none, at the easiest level that has one */
function ski(r) {
  r.res = null; r.used = null;
  // at the level chosen; when there is no such way, harder slopes only where there is no other way, as little as possible
  if (r.g) { r.res = Route.find(r.g, r.start, r.goal, r.level) || Route.find(r.g, r.start, r.goal, r.level, true); if (r.res) r.used = Math.max(r.level, ...r.res.steps.filter((s) => s.kind === "run").map((s) => s.level)); }
  r.none = !r.res;
}
/** the slopes harder than chosen on a way: "300 m red" */
const harder = (s) => { const lv = U.route.level, m = new Map(); for (const t of s.steps) if (t.kind === "run" && t.level > lv) m.set(t.level, (m.get(t.level) || 0) + t.len); return [...m].sort((a, b) => a[0] - b[0]).map(([l, x]) => far(x) + " " + LEVELS[l][1].toLowerCase()).join(", "); };
const COLOUR = { novice: "green", easy: "blue", intermediate: "red", advanced: "black", expert: "black", extreme: "black", freeride: "ski route" };
/** what the voice says for a step */
function sayStep(t, lv) {
  // as somebody next to you would say it: "Take the Gratbahn chairlift.", "Take slope 12, the red one."
  if (t.kind === "lift") { const k = (KINDS[t.type] || "lift").toLowerCase(); return "Take the " + (t.name ? t.name + (/bahn|lift|gondel|télé|gondola|express/i.test(t.name) && t.type !== "chair_lift" ? "" : " " + k) : k) + (t.down ? " down" : "") + "."; }
  if (t.kind === "run") {
    const c = COLOUR[t.diff] || "", n = t.name || t.ref || "", no = /^\d+[a-z]?$/i.test(n);
    return (c === "ski route" ? "Take the ski route" + (n ? " " + n : "") : !n ? "Take the " + (c ? c + " " : "") + "slope" : "Take " + (no ? "slope " + n : n) + (c ? ", the " + c + (no ? " one" : " slope") : "")) + "." + (t.level > lv ? " Careful, there's no easier way here." : "");
  }
  return "Walk about " + Math.max(10, Math.round(t.len / 10) * 10) + " metres.";
}
/** the plan for the voice (Nav.kt): the way's points and where each step begins on it */
function navGo(r) {
  const s = r.res; if (!s || !r.P || !api.navStart) return;
  api.navStart(JSON.stringify({ to: r.to ? r.to.name : "your goal", secs: s.secs, pts: s.line.map((p) => r.P.ll(p[0], p[1]).map((v) => +v.toFixed(6))), steps: s.steps.map((t) => ({ at: Math.max(0, t.i0 || 0), say: sayStep(t, r.level) })) }));
  U.nav = { on: true }; paintRoute();
}
function drawRoute(frame) {
  const r = U.route; if (!map) return; const pts = !r ? null : r.show === "car" && r.car ? r.car.pts : r.show === "bus" && r.bus && r.bus[0] ? r.bus[0].pts : r.res && r.show === "ski" ? r.res.line.map(([x, y, k]) => [...r.P.ll(x, y), k]) : null;
  map.setRoute(pts); if (pts && frame) { paintCard(); const c = $("#mapCard"), h = c && c.getBoundingClientRect(); map.frameRoute(pts, h && h.height ? (innerHeight - h.top) / innerHeight : 0); }
}
/** Google's way of writing a line (polyline), with 5 or 6 places after the point */
function unline(s, k = 6) { const out = []; let i = 0, a = 0, b = 0, f = 10 ** k; const one = () => { let v = 0, sh = 0, c; do { c = s.charCodeAt(i++) - 63; v |= (c & 31) << sh; sh += 5; } while (c >= 32 && i < s.length); return v & 1 ? ~(v >> 1) : v >> 1; }; while (i < s.length) { a += one(); b += one(); out.push([a / f, b / f]); } return out; }
const CAR = 25, PARK = 300, ROAD = 300;      // metres a second guessed before the routing answers; seconds to park and get to the lift; how far from a road the car may start or end
const ll = (p) => p.lat.toFixed(5) + "," + p.lon.toFixed(5);
/** the slopes and lifts around one place, and their valleys */
async function areaOf(p) {
  const m = .05, box = [p.lat - m, p.lon - m * 1.5, p.lat + m, p.lon + m * 1.5], list = await pieces(Area.pieceNames(...box)); if (!list) return null;
  const P = Area.proj(p.lat, p.lon), h = map ? (x, y) => map.ground(...P.ll(x, y)) : null, g = Route.graph(Area.within(list, box), P, h);
  return g.x.length ? { g, P, valleys: Route.valleys(g) } : null;
}
const goalIn = (S, b) => (b.lift != null ? { lift: b.lift } : ((q) => ({ x: q[0], y: q[1] }))(S.P.xy(b.lat, b.lon)));
/** where the car can start: the start itself, or a valley it reaches on skis; and where it can end: the goal, or a valley with lifts up to it */
async function sides(r) {
  const a = r.from, b = r.to, [A, B] = await Promise.all([areaOf(a), areaOf(b)]), ex = [{ lat: a.lat, lon: a.lon, name: a.name, secs: 0, self: true }], en = [{ lat: b.lat, lon: b.lon, name: b.name, secs: 0, self: true }];
  const add = (S, list, cost, lv, other) => { const P0 = Area.proj(other.lat, other.lon);
    const v = S.valleys.filter((x) => isFinite(cost[x.node])).map((x) => { const p = S.P.ll(x.x, x.y); return { lat: p[0], lon: p[1], node: x.node, lv, secs: cost[x.node], name: x.lift ? x.name : x.name ? "end of " + piste(x.name) : "the valley", guess: cost[x.node] + Math.hypot(...P0.xy(p[0], p[1])) / CAR }; });
    v.sort((p, q) => p.guess - q.guess); list.push(...v.slice(0, 6)); return v.length; };
  if (A) for (let lv = r.level; lv <= 3; lv++) if (add(A, ex, Route.reach(A.g, A.P.xy(a.lat, a.lon), lv), lv, b)) break;
  if (B) for (let lv = r.level; lv <= 3; lv++) if (add(B, en, Route.reach(B.g, goalIn(B, b), lv, true), lv, a)) break;
  return { A, B, ex, en };
}
/** the quickest pair of a start and an end for the car, from one table of the car routing; null without one near a road */
async function bestPair(S) {
  const t = await (await fetch("net/table?n=" + S.ex.length + "&pts=" + [...S.ex, ...S.en].map(ll).join(";"))).json(); let best = null;
  S.ex.forEach((x, i) => S.en.forEach((y, j) => { const d = t.durations && t.durations[i] && t.durations[i][j], sa = t.sources[i].distance, sb = t.destinations[j].distance;
    if (d == null || sa > ROAD || sb > ROAD) return; const v = x.secs + sa / 1.2 + d + sb / 1.2 + y.secs; if (!best || v < best.v) best = { v, x, y }; }));
  return best;
}
async function online(r, id) {
  const still = () => U.route === r && r.id === id; r.wait = 2; r.car = r.bus = null; r.leg = null; paintCard();
  let x = { lat: r.from.lat, lon: r.from.lon, self: true }, y = { lat: r.to.lat, lon: r.to.lon, self: true }, S = null;
  try { S = await sides(r); if (!still()) return; if (S.ex.length > 1 || S.en.length > 1) { const p = await bestPair(S); if (p) { x = p.x; y = p.y; await new Promise((k) => setTimeout(k, 1000)); } } } catch {}   // the car routing asks for at most one question a second
  if (!still()) return;
  const skiA = x.self ? null : Route.find(S.A.g, S.A.P.xy(r.from.lat, r.from.lon), { node: x.node }, x.lv), skiB = y.self ? null : Route.find(S.B.g, S.B.P.xy(y.lat, y.lon), goalIn(S.B, r.to), y.lv);
  const line = (res, A) => (res ? res.line.map(([px, py, k]) => [...A.P.ll(px, py), k]) : []), before = skiA ? skiA.secs : 0, after = skiB ? PARK + skiB.secs : 0, la = line(skiA, S && S.A), lb = line(skiB, S && S.B);
  r.leg = (skiA || skiB) ? { x, y, skiA, skiB, lv: Math.max(skiA ? x.lv : 0, skiB ? y.lv : 0) } : null;
  const q = "from=" + ll(x) + "&to=" + ll(y), go = before > 60 ? "&time=" + new Date(Date.now() + before * 1000).toISOString().slice(0, 19) + "Z" : "";
  const done = () => { r.wait--; if (!still()) return; if (r.show !== "ski" && !(r.show === "car" ? r.car : r.bus)) r.show = r.car ? "car" : r.bus && r.bus.length ? "bus" : r.show; drawRoute(r.wait === 0 && !r.res); paintCard(); };
  fetch("net/drive?" + q).then((x) => x.json()).then((j) => { const t = j.routes && j.routes[0]; r.car = t ? { secs: before + t.duration + after, drive: t.duration, len: t.distance, pts: [...la, ...unline(t.geometry).map((p) => [p[0], p[1], "car"]), ...lb] } : false; }).catch(() => { r.car = false; }).finally(done);
  fetch("net/transit?" + q + go).then((x) => x.json()).then((j) => {
    r.bus = (j.itineraries || []).slice(0, 3).map((t) => ({ secs: before + t.duration + (skiB ? skiB.secs : 0), start: Date.parse(t.startTime) / 1000, end: Date.parse(t.endTime) / 1000, changes: t.transfers,
      legs: t.legs.map((l) => ({ mode: l.mode, name: l.routeShortName || "", head: l.headsign || "", from: l.from.name, to: l.to.name, start: Date.parse(l.startTime) / 1000, secs: l.duration })),
      pts: [...la, ...t.legs.flatMap((l) => (l.legGeometry ? unline(l.legGeometry.points, l.legGeometry.precision || 6).map((p) => [p[0], p[1], l.mode === "WALK" ? "walk" : "bus"]) : [])), ...lb] }));
  }).catch(() => { r.bus = false; }).finally(done);
}
const MODE = { BUS: "Bus", COACH: "Coach", TRAM: "Tram", SUBWAY: "Metro", RAIL: "Train", REGIONAL_RAIL: "Train", REGIONAL_FAST_RAIL: "Train", HIGHSPEED_RAIL: "Train", LONG_DISTANCE: "Train", NIGHT_RAIL: "Night train", METRO: "Metro", FERRY: "Ferry", AERIAL_LIFT: "Cable car", FUNICULAR: "Funicular", AIRPLANE: "Plane", ODM: "On demand", WALK: "Walk" };
/** the steps of a way on skis, one row each */
const rows = (steps) => steps.map((t) =>
        t.kind === "lift" ? `<div><span><i class="d" style="background:${Map3D.colour(t.type, light)}"></i>${esc(t.name || KINDS[t.type] || "Lift")}${t.down ? " (down)" : ""}</span><small>${mins(t.secs)}</small></div>`
        : t.kind === "run" ? `<div><span><i class="d ${esc(t.diff)}"></i>${esc(piste(t.name || t.ref) || "Slope")}${U.route && t.level > U.route.level ? ' <small class="warn">no easier way</small>' : ""}</span><small>${txt(far(t.len))}</small></div>` : `<div><span>Walk</span><small>${txt(far(t.len))}</small></div>`).join("");
/** the bus and train ways, up to three */
const busRows = (r) => `<div class="steps">${r.bus.map((t, i) => `<div style="display:block"><b>${clock(t.start)}–${clock(t.end)}</b> <small>${mins(t.secs)}${t.changes ? " · " + t.changes + (t.changes === 1 ? " change" : " changes") : ""}</small><br><small style="white-space:normal">${t.legs.filter((l) => l.mode !== "WALK").map((l) => esc((MODE[l.mode] || "Bus") + (l.name ? " " + l.name : "") + " " + clock(l.start) + " " + l.from + " → " + l.to)).join("<br>")}</small></div>`).join("")}</div>`;
const needs = (lv) => (U.route && lv > U.route.level ? ` · <span class="warn">needs ${LEVELS[lv][1].toLowerCase()}</span>` : "");
function paintRoute() {
  const r = U.route, c = $("#mapCard"), a = r.from, b = r.to; let h = `<div class="hd"><div><h3>${b ? "To " + esc(b.name) : "Route"}</h3><p>${a ? "From " + esc(a.name) : "Where from?"}</p></div><button class="ic" data-a="noroute" aria-label="Close">${IC.x}</button></div>`;
  if (r.pick) h += `<p style="margin-top:10px">Tap the lift or restaurant to go ${r.pick === "from" ? "from" : "to"} on the map.</p>${r.pick === "from" && myPlace() ? '<div class="chips rt"><button class="sm" data-a="rme">Where I am</button></div>' : ""}`;
  else {
    h += `<div class="chips lv">${LEVELS.map((l, i) => `<button class="sm${i === r.level ? " on" : ""}" data-lv="${i}"><i class="d ${l[0]}"></i>${l[1]}</button>`).join("")}</div>`;
    const tabs = [r.res && ["ski", "Skis " + mins(r.res.secs)], r.car && ["car", (r.leg ? "Skis + car " : "Car ") + mins(r.car.secs)], r.bus && r.bus.length && ["bus", (r.leg ? "Skis + bus " : "Bus ") + mins(r.bus[0].secs)]].filter(Boolean);
    if (tabs.length > 1) h += `<div class="chips way">${tabs.map(([k, t]) => `<button class="sm${r.show === k ? " on" : ""}" data-show="${k}">${t}</button>`).join("")}</div>`;
    if (r.busy) h += '<p style="margin-top:10px">Finding the way</p>';
    else if (r.show === "ski" && r.res) {
      const s = r.res, hd = harder(s), nv = U.nav && U.nav.on;
      h += `<p style="margin-top:10px"><b>${mins(s.secs)}</b> · ${txt(far(s.len))} on slopes and lifts${hd ? ` · <span class="warn">${esc(hd)}, no easier way</span>` : ""}</p>`;
      if (api.navStart) h += nv ? `<div class="note" style="margin-top:8px">${esc(U.nav.said || "Guiding you by voice")}</div><div class="chips rt"><button class="sm" data-a="navstop">Stop the voice</button></div>` : '<div class="chips rt"><button class="sm on" data-a="navgo">Guide me by voice</button></div>';
      h += `<div class="steps">${rows(s.steps)}</div>`;
    } else if (r.show === "car" && r.car) {
      const L = r.leg; h += `<p style="margin-top:10px"><b>${mins(r.car.secs)}</b> · ${txt(far(r.car.len))} by car, without traffic${L ? needs(L.lv) : ""}</p>`;
      if (L) h += `<div class="steps">${L.skiA ? rows(L.skiA.steps) : ""}<div><span>Car to ${esc(L.y.self ? r.to.name : L.y.name)}</span><small>${mins(r.car.drive)}</small></div>${L.skiB ? `<div><span>Park, to the lift</span><small>${mins(PARK)}</small></div>` + rows(L.skiB.steps) : ""}</div>`;
    } else if (r.show === "bus" && r.bus && r.bus.length) { const L = r.leg; h += (L && L.skiA ? `<p style="margin-top:10px">On skis to ${esc(L.x.name)}, ${mins(L.skiA.secs)}${needs(L.lv)}</p>` : "") + busRows(r) + (L && L.skiB ? `<p style="margin-top:6px">Then from ${esc(L.y.name)} on skis and lifts, ${mins(L.skiB.secs)}:</p><div class="steps">${rows(L.skiB.steps)}</div>` : ""); }
    else h += `<p style="margin-top:10px">${r.none ? (r.g ? "Slopes and lifts don't connect these." : "Too far apart for slopes and lifts.") : ""} ${U.st.online ? (r.wait ? "Asking for car and bus routes." : r.car === false && r.bus === false ? "No car or bus route found." : "") : "Car and bus routes need the internet."}</p>`;
    if (r.car || (r.bus && r.bus.length)) h += `<div class="src">Car: FOSSGIS routing on © OpenStreetMap. Bus and train: Transitous (<a href="https://transitous.org/sources/">sources</a>). Only the places where the car or bus starts and ends are sent.</div>`;
  }
  if (U.cardRoute !== h || !c.firstChild) { U.cardRoute = h; card(h, "route"); }
}
function noRoute() { U.route = null; U.cardRoute = ""; if (map) map.setRoute(null); paintCard(); }
// ---------- sheets ----------
/** a sheet that is open already is only brought up to date */
function sheet(h) {
  const s = $("#sheet"), on = !s.hidden && h && s.dataset.of === U.sheet && s.firstElementChild; s.hidden = !h; s.dataset.of = h ? U.sheet : "";
  if (on) Morph.still(s.firstElementChild, s.firstElementChild, h); else s.innerHTML = h ? `<div>${h}</div>` : "";
}
const SHEETS = { improve: improveSheet, areas: () => areasSheet(), break: () => breakSheet(), starts: () => startSheet(), auto: () => autoSheet(), set: () => setSheet(), front: () => frontSheet(), voice: () => voiceSheet(), test: () => testSheet(), pass: () => passSheet() };
/** brings the open sheet up to date once the page rests, when it is still the same one */
function redo(k) { Morph.calm("sheet", () => { if (U.sheet === k && !$("#sheet").hidden) SHEETS[k](); }); }
const packsNow = () => Morph.calm("packs", () => { const b = $("#packs"); if (b) { const t = document.createElement("template"); t.innerHTML = packsHtml(); Morph.lay(b, t.content.firstElementChild.innerHTML); } });
/** the card on the map; the same card is brought up to date and keeps its scroll position */
function card(h, of) { const c = $("#mapCard"), d = c.firstElementChild; Morph.calm("card", () => { if (d && d === c.firstElementChild && c.dataset.of === of) Morph.still(d, d, h); else { c.innerHTML = `<div>${h}</div>`; c.dataset.of = of; } }); }
function areasSheet() {
  U.sheet = "areas";
  sheet(`<header><b>Ski areas</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header><form class="find"><input id="q" placeholder="Search a ski area or village" autocomplete="off" enterkeyhint="search"><button>Search</button></form><div id="hits">${hitsHtml()}</div>
  <button class="go soft" data-a="here" style="margin-top:16px">Go to where I am</button><h2>On the map</h2><div class="key"><span><i class="d" style="background:${Map3D.colour("", light)}"></i>Lifts</span>${[["novice", "Beginner"], ["easy", "Easy"], ["intermediate", "Medium"], ["advanced", "Difficult"], ["freeride", "Ski routes"]].map(([k, n]) => `<span><i class="d" style="background:${Map3D.runColour(k, light)}${k === "advanced" && !light ? ";box-shadow:0 0 0 1.5px #eee" : ""}"></i>${n}</span>`).join("")}</div><h2>On this phone</h2>${packsHtml()}
  <div class="foot">Lifts, slopes and restaurants © OpenStreetMap contributors (ODbL), lifts and slopes through OpenSkiMap. Terrain: Terrain Tiles on AWS, from open survey data. Forests, lakes and glaciers © ESA WorldCover project 2021, contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium (CC BY 4.0). Short facts: Wikidata (CC0). Houses of the Alps: OpenStreetMap through Geofabrik. Single trees, terraces, windows and most snow cannons are drawn in to look right, not surveyed. Searching a village asks OpenStreetMap's search for it; recordings stay on this phone.</div>`);
  $("#sheet form").onsubmit = async (e) => { e.preventDefault(); const q = $("#q").value.trim(); if (!q) return; $("#q").blur(); find(q); };
}
/** ski areas from our own list first; places (villages) after them, for a ski area without a name */
async function find(q) {
  const f = U.found = { wait: true, ski: [], places: [] }, show = () => { const b = $("#hits"); if (b && U.found === f) Morph.lay(b, hitsHtml()); }; let bad = 0; show();
  await Promise.all([
    (async () => { try { f.ski = Area.search(await skiAreas(), q); } catch { bad++; } show(); })(),
    (async () => { try { const r = await fetch("net/search?q=" + encodeURIComponent(q)); if (!r.ok) throw 0; f.places = (await r.json()).slice(0, 4); } catch { bad++; } })(),
  ]);
  // streets and villages far from any lift are no help next to real ski areas
  if (skiList) f.places = f.places.filter((x) => skiList.some((a) => a[5].some((p) => Math.abs(p[0] / 100 - x.lat) < .14 && Math.hypot(...Area.proj(+x.lat, +x.lon).xy(p[0] / 100, p[1] / 100)) < 15000)));
  f.wait = false; f.bad = bad > 1; show();
}
const skiRow = (a, i) => `<button class="row" data-ski="${i}"><div><b>${esc(a[0])}</b><small>${esc([a[2], a[1]].filter(Boolean).join(", "))}<br>${a[4]} ${a[4] === 1 ? "lift" : "lifts"}</small></div></button>`;
const hitsHtml = () => { const f = U.found; if (!f) return ""; if (f.bad) return '<div class="note bad">No answer. Check the connection.</div>'; const none = !f.ski.length && !f.places.length;
  return (f.ski.length ? "<h2>Ski areas</h2>" + f.ski.map(skiRow).join("") : "") + (f.wait ? (f.ski.length ? "" : '<div class="note">Searching</div>') : none ? '<div class="note">Nothing found. Try another name or a village.</div>' : "") + (f.places.length && !f.wait ? "<h2>The lifts near a place</h2>" : "") + (f.wait ? [] : f.places).map((x, i) => `<button class="row" data-hit="${i}"><div><b>${esc(x.name || x.display_name)}</b><small>${esc(x.display_name)}</small></div></button>`).join(""); };
// ---------- breaks, and a day that finishes by itself ----------
const pf = (k) => api.pref(k) || "", still = () => pf("still") || "240", hours = (m) => (m < 60 ? m + " min" : m / 60 + (+m === 60 ? " hour" : " hours"));
const autoText = () => [pf("at") && "at " + pf("at"), pf("leave") !== "0" && "when you leave the ski area", pf("battery") === "1" && "at 10 % battery", "after " + hours(still()) + " without moving"].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase());
function breakSheet() {
  U.sheet = "break";
  sheet(`<header><b>Take a break</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header><div class="note">Measuring stops and saves battery. It goes on by itself after the time you choose, or as soon as you are 250 m away.</div>
  ${[[0, "Until I go on"], [15, "15 minutes"], [30, "30 minutes"], [60, "1 hour"]].map(([m, t], i) => `<button class="go ${i ? "soft" : ""}" data-break="${m}" style="margin-top:${i ? 10 : 18}px">${t}</button>`).join("")}`);
}
/** starting by itself (Auto.kt): the "auto" setting is "08:30-16:30", or "off:" and the times it had */
const startTimes = () => (/(\d\d:\d\d)-(\d\d:\d\d)$/.exec(pf("auto")) || [0, "08:00", "17:00"]).slice(1), startOn = () => pf("auto") === "" || /^\d\d:\d\d-\d\d:\d\d$/.test(pf("auto"));
const startText = () => startOn() ? "Near a lift or slope between " + startTimes().join(" and ") : "Off";
function startSheet() {
  U.sheet = "starts"; const [a, b] = startTimes(), on = startOn(), st = ask("auto") || {}, set = (v) => `data-start="${v}"`;
  sheet(`<header><b>Start by itself</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header>
  <div class="row" style="margin-top:8px"><div>Start by itself<small>As soon as you are near a lift or a slope</small></div><button class="sm ${on ? "on" : ""}" ${set("on")}>On</button><button class="sm ${on ? "" : "on"}" ${set("off")}>Off</button></div>
  <div class="row"><div>From<small>The phone only looks between these times</small></div><input class="sm time" id="stA" type="time" value="${esc(a)}" aria-label="From"></div>
  <div class="row"><div>Until</div><input class="sm time" id="stB" type="time" value="${esc(b)}" aria-label="Until"></div>
  ${on && !st.background ? `<div class="row"><div>Location all the time<small>Android lets Moonbase Ski start only with the location allowed "all the time"</small></div><button class="sm" data-a="allowauto">Allow</button></div>` : ""}
  ${st.note ? `<div class="note">${esc(st.note)}</div>` : ""}
  <div class="foot">Between these times the phone looks where it is every 2 minutes near the slopes and every 10 minutes away from them (so the battery lasts), with the map that is on the phone, and at once when another app asks for the position. Near the slopes a quiet notification shows for some seconds while it looks. Within about 60 m of a lift or a slope the recording can begin, with a short tune. A car on the road beside a slope shouldn't start it: the phone looks at some seconds of the way first. Standing near a lift starts it at the second look, a minute later. Telling a car from skiing stays a guess. If it was wrong, change it in the day's list.<br><br>After you left the ski area it keeps looking. On the next lift or slope today, there or in another area, the day goes on as a new part. The way in between doesn't count. If you finish the day yourself, it waits until you have been 1 km away from all lifts and slopes. After a finish at a set time or with a low battery it doesn't start again that day.</div>`);
  const t = () => { const x = $("#stA").value, y = $("#stB").value; if (/^\d\d:\d\d$/.test(x) && /^\d\d:\d\d$/.test(y) && x < y) { api.setPref("auto", (startOn() ? "" : "off:") + x + "-" + y); startSheet(); paint(); } };
  $("#stA").onchange = t; $("#stB").onchange = t;
}
function autoSheet() {
  U.sheet = "auto"; const on = (k, v, t) => `<button class="sm ${(k === "still" ? still() : pf(k)) === v ? "on" : ""}" data-set="${k}" data-val="${v}">${t}</button>`, sw = (k) => on(k, "1", "On") + (pf(k) === "1" ? on(k, "0", "Off") : `<button class="sm on" data-set="${k}" data-val="0">Off</button>`);
  sheet(`<header><b>Finish by itself</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header>
  <div class="row" style="margin-top:8px"><div>At a time<small>When the lifts close, for example</small></div><input class="sm time" id="atT" type="time" value="${esc(pf("at"))}" aria-label="Time"><button class="sm ${pf("at") ? "" : "on"}" data-set="at" data-val="">Off</button></div>
  <div class="row"><div>When I leave the ski area<small>8 minutes after you left its lifts and slopes, by bus or car too. What came after doesn't count. On the next lift or slope the day goes on, if it may start by itself</small></div><button class="sm ${pf("leave") !== "0" ? "on" : ""}" data-set="leave" data-val="1">On</button><button class="sm ${pf("leave") === "0" ? "on" : ""}" data-set="leave" data-val="0">Off</button></div>
  <div class="row"><div>When the battery is low<small>At 10 %, so the phone lasts until you are home</small></div>${sw("battery")}</div>
  <div class="row col"><div>Without moving for<small>A long lunch is fine: a break you take with the button never ends the day before 4 hours</small></div><div class="chips">${[["60", "1 h"], ["120", "2 h"], ["240", "4 h"]].map(([v, t]) => on("still", v, t)).join("")}</div></div>`);
  $("#atT").onchange = (e) => { if (/^\d\d:\d\d$/.test(e.target.value)) { api.setPref("at", e.target.value); autoSheet(); paint(); } };
}
function setSheet() {
  U.sheet = "set"; const up = (U.st.update || {});
  sheet(`<header><b>Settings</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header><div class="row" style="margin-top:8px"><div>Units</div><button class="sm ${U.mph ? "" : "on"}" data-a="metric">km/h, m</button><button class="sm ${U.mph ? "on" : ""}" data-a="imperial">mph, ft</button></div>
  <div class="row"><div>Sounds<small>A short tune when the day begins, and one for a new top speed on the next lift or stop</small></div><button class="sm ${pf("sounds") !== "0" ? "on" : ""}" data-set="sounds" data-val="1">On</button><button class="sm ${pf("sounds") === "0" ? "on" : ""}" data-set="sounds" data-val="0">Off</button></div>
  <div class="row"><div>New top speed</div><button class="sm ${pf("tone") !== "fanfare" ? "on" : ""}" data-set="tone" data-val="">Message tone</button><button class="sm ${pf("tone") === "fanfare" ? "on" : ""}" data-set="tone" data-val="fanfare">Fanfare</button></div>
  <div class="row"><div>Button sounds<small>Tap one to hear it</small></div>${[["click", "Click"], ["wood", "Wood"], ["soft", "Soft"], ["0", "Off"]].map(([k, n]) => `<button class="sm ${(["wood", "soft", "0"].includes(pf("taps")) ? pf("taps") : "click") === k ? "on" : ""}" data-set="taps" data-val="${k}">${n}</button>`).join("")}</div>
  ${api.front ? `<button class="row" data-a="front"><div>When I take out the phone<small>${esc(frontText())}</small></div><span class="n" style="color:var(--muted);font-size:20px">›</span></button>` : ""}
  ${api.voices ? '<button class="row" data-a="voice"><div>Voice<small>Choose who guides you</small></div><span class="n" style="color:var(--muted);font-size:20px">›</span></button>' : ""}
  ${api.hear ? `<div class="row"><div>Listen<small>Plays one now, also with the sounds off</small></div><button class="sm" data-hear="start">Start</button><button class="sm" data-hear="message">Message</button><button class="sm" data-hear="fanfare">Fanfare</button></div>` : ""}
  <button class="row" data-a="auto"><div>Finish by itself<small>${esc(autoText())}</small></div></button>
  <button class="row" data-a="areas"><div>Ski areas<small>Search one and fly there</small></div></button>
  ${api.testCheck ? '<button class="row" data-a="tests"><div>Test<small>The sounds, the voice, starting and finishing by itself, every Moonbase Shortcuts trigger</small></div></button>' : ""}
  ${api.motion ? `<button class="row" data-a="improve"><div>Help improve detection<small>${esc(improveText())}</small></div><span class="n" style="color:var(--muted);font-size:20px">›</span></button>` : ""}
  ${api.nfc ? `<button class="row" data-a="passes"><div>Ski passes<small>Hold one to the phone to read it</small></div></button>` : ""}
  ${packsHtml()}${backupHtml()}
  <div class="row"><div>Version ${esc(U.st.version || "")}<small>${esc(up.note || (up.latest ? "Version " + up.latest + " is ready" : up.checked ? "Up to date" : "Moonbase Ski updates itself after you confirm"))}</small></div><button class="sm" data-a="${up.latest ? "update" : "check"}">${up.latest ? "Update" : "Check"}</button></div>
  <div class="foot">GPS speed is usually right to within 1 or 2 km/h in the open, less so between rocks and trees. Map data © OpenStreetMap contributors (ODbL). Terrain: Terrain Tiles on AWS. Forests: © ESA WorldCover project 2021 (CC BY 4.0).</div>`);
}

/** the motion sensors' own readings, kept on the phone when somebody switches it on, and only exported by hand (Motion.kt) */
const size = (b) => (b < 1e6 ? Math.max(1, Math.round(b / 1e3)) + " kB" : Math.round(b / 1e6) + " MB");
const improveText = () => { const m = ask("motion") || {}; return (m.on ? "On" : "Off") + (m.bytes ? ", " + size(m.bytes) + " kept on this phone" : ""); };
function improveSheet() {
  U.sheet = "improve"; const m = ask("motion") || {}, sw = (v, t) => `<button class="sm ${!!m.on === (v === "1") ? "on" : ""}" data-set="improve" data-val="${v}">${t}</button>`;
  sheet(`<header><b>Help improve detection</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header>
  ${m.accel ? `<div class="row" style="margin-top:8px"><div>Keep the motion signal<small>From the next recording on, about 4 MB an hour and a little more battery</small></div>${sw("1", "On")}${sw("0", "Off")}</div>` : '<div class="note">This phone has no motion sensor. Everything works from the positions alone.</div>'}
  ${m.accel && !m.gyro ? '<div class="note">This phone has no gyroscope, so turns can\'t be counted.</div>' : ""}
  ${m.full ? '<div class="note bad">There is no more room for it: 300 MB are kept, or the phone is nearly full. Export and delete it first.</div>' : ""}
  ${m.bytes ? `<div class="row"><div>Export<small>${m.days === 1 ? "1 day" : m.days + " days"}, ${size(m.bytes)}. You choose where the file goes${m.note ? "<br>" + esc(m.note) : ""}</small></div><button class="sm" data-a="motionout">Export</button></div>
  <div class="row"><div>Delete<small>Only the motion signal. Your days stay</small></div><button class="sm bad" data-a="motiondrop">${U.delA === "motion" ? "Sure?" : "Delete"}</button></div>` : ""}
  <div class="foot">Telling skis from a car, and counting turns, was only tried with made-up signals. The real ones of a ski day show what has to change. They stay on this phone, also out of the backup, until you export or delete them. The exported file also has the tracks of those days, so it shows where you were and when. Give it only to someone who may know that.</div>`);
}

/** the page over the lock screen (Front.kt): what it needs, what is missing, and trying it out */
const NEEDS = { notes: ["Notifications", "Android opens the page with a notification, and they are off for Moonbase Ski"], channel: ["Its own notification", "\"When you take out the phone\" is off or set to silent. Set it to default or high"], full: ["Full screen notifications", "Android 14 and newer ask you for that"] };
const frontText = () => { const f = ask("front") || {}; return !f.on ? "Off" : f.missing ? "Doesn't work yet: " + NEEDS[f.missing][0].toLowerCase() + " missing" : f.last && f.last.ok === false ? "Didn't open the last time. Look here" : "Your day comes up over the lock screen while recording"; };
/** some makers have switches of their own that no app can read */
const MAKER = { xiaomi: "Xiaomi, Redmi and Poco: under App settings > Other permissions allow \"Show on Lock screen\" and \"Display pop-up windows while running in the background\"", oppo: "Oppo, Realme and OnePlus: under App settings allow \"Display on lock screen\"", vivo: "Vivo: under App settings > Permissions allow \"Display on Lock screen\" and \"Display pop-up window\"", huawei: "Huawei and Honor: under App launch set Moonbase Ski to manual and allow everything" };
Object.assign(MAKER, { redmi: MAKER.xiaomi, poco: MAKER.xiaomi, realme: MAKER.oppo, oneplus: MAKER.oppo, honor: MAKER.huawei });
function frontSheet() {
  U.sheet = "front"; const f = ask("front") || {}, sw = (v, t) => `<button class="sm ${f.on === (v === "1") ? "on" : ""}" data-set="front" data-val="${v}">${t}</button>`, l = f.last, need = (k) => `<div class="row"><div>${NEEDS[k][0]}<small>${esc(NEEDS[k][1])}</small></div><button class="sm on" data-front="${k}">Allow</button></div>`;
  const bad = f.on ? ["notes", "channel", "full"].filter((k) => !f[k]) : [];
  sheet(`<header><b>When I take out the phone</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header>
  <div class="row" style="margin-top:8px"><div>Show my day<small>While recording, over the lock screen, until you tap it away. Glucose too, for anyone who sees the phone</small></div>${sw("1", "On")}${sw("0", "Off")}</div>
  ${bad.map(need).join("")}
  ${f.on && !bad.length ? `<div class="note">Android allows everything the page needs.</div>` : ""}
  ${f.on && !f.secure ? `<div class="row"><div>Screen lock<small>The phone has no PIN, pattern or password. Without a lock screen there may be nothing to show the page on</small></div><button class="sm" data-front="lock">Open</button></div>` : ""}
  ${f.on && f.dnd ? `<div class="note">Do not disturb is on. It can hold the page back.</div>` : ""}
  <div class="row"><div>Try it<small>${f.testing ? "Now lock the phone, wait a few seconds and switch the screen on" : "Press Try, lock the phone, wait a few seconds and switch the screen on. Don't unlock it"}</small></div><button class="sm" data-a="fronttry">${f.testing ? "Waiting" : "Try"}</button><button class="sm" data-a="fronttest">Look</button></div>
  ${l ? `<div class="note ${l.ok === false ? "bad" : ""}">${l.test ? "Test" : "Last time"}, ${esc(when(l.at / 1000))}: ${esc(l.what)}.</div>` : ""}
  ${f.on && !f.over ? `<div class="row"><div>Second way<small>If everything above is allowed and it still doesn't open: let Moonbase Ski show over other apps. It uses that only for this page</small></div><button class="sm" data-front="over">Allow</button></div>` : f.over ? `<div class="note">The second way (show over other apps) is allowed.</div>` : ""}
  ${MAKER[f.maker] ? `<div class="row"><div>This phone's own switches<small>${esc(MAKER[f.maker])}</small></div><button class="sm" data-front="app">Open</button></div>` : ""}
  <div class="foot">When the page can't open, the recording's notification shows your day on the lock screen instead. The page comes when the screen goes on, so not while the phone only shows its always-on display, and not when a finger or your face unlocks it at once.</div>`);
}

/** the English voices of the phone, the best first (Nav.kt); a press speaks a sentence with it */
const LAND = { GB: "British", US: "American", AU: "Australian", IN: "Indian", IE: "Irish", CA: "Canadian", NZ: "New Zealand", ZA: "South African", NG: "Nigerian" };
function voiceNames(l) { const n = {}; return l.map((v) => { const k = LAND[v.country] || "English"; n[k] = (n[k] || 0) + 1; return k + " " + n[k]; }); }
function voiceSheet() {
  U.sheet = "voice"; const o = U.voices = ask("voices") || {}, l = o.list || [], names = voiceNames(l), first = l.find((v) => !v.net) || l[0], now = l.some((v) => v.id === o.now) ? o.now : first && first.id;
  sheet(`<header><b>Voice</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header><div class="note">Press one to hear it. The best ones are at the top.</div>
  ${!o.ready ? '<div class="note">Asking the phone for its voices</div>' : !l.length ? '<div class="note bad">This phone has no English voice yet. Get one in the voice settings.</div>' : l.map((v, i) => `<button class="row" data-voice="${esc(v.id)}"><span class="k voice">${IC.play}</span><div>${esc(names[i])}${v.net ? "<small>Needs internet: the sentence goes to the maker of the voice, Google for example</small>" : ""}</div>${v.id === now ? '<span class="pick">Chosen</span>' : ""}</button>`).join("")}
  <button class="go soft" data-a="voiceset">Get more voices</button><div class="foot">Opens Android's own voice settings. Under the settings of the speech engine you can install voices; the newer ones sound much more like a person.</div>`);
}

// ---------- Settings > Test: the sounds, the voice, starting and finishing by itself, and every trigger of Moonbase Shortcuts ----------
const TESTS = [["start", "A day begins"], ["end", "The day is finished"], ["break", "Break (button)"], ["goon", "On after a break"], ["run", "A run begins"], ["lift", "A lift ride begins"], ["top", "New top speed"], ["still", "Standing still"],
  ["lifton", "On a lift"], ["liftoff", "Off a lift"], ["summit", "Top of a lift"], ["queue", "Waiting at a lift"], ["pisteon", "Onto a slope"], ["pisteoff", "Off a slope"], ["newpiste", "A new slope"], ["hut", "At a hut"], ["hutoff", "Leaving a hut"],
  ["fast", "Fast on a run"], ["clock", "Last lift soon"], ["fall", "Sudden stop"]];
/** a made-up event that passes every limit a shortcut may have set (from 0 to very much) */
const testEvent = (k) => ({ on: k, from: "0", to: k === "clock" ? "1440" : k === "still" || k === "queue" ? "600" : "999999", name: "Test", piste: "medium", kind: "restaurant", height: "2300", down: "12", runs: "3", lifts: "4", top: "72", drop: "1200", test: "1" });
const dist = (m) => (m < 1000 ? Math.round(m / 10) * 10 + " m" : txt(far(m)));
function checkLines(c) {
  if (c.busy) return ["Looking where you are…"];
  const o = [], start = c.on ? "on, " + String(c.window || "").replace("-", " to ") + (c.inside ? ", now within these times" : ", now outside these times, so it doesn't look") : "off";
  o.push("Start by itself: " + start);
  o.push("Location: " + (!c.location ? "not allowed" : c.background ? "allowed all the time" : "only while the app is open, so it can't start by itself"));
  o.push("Exact alarms: " + (c.exact ? "allowed" : "not allowed, so it looks less often"));
  if (c.after === "left") o.push("Today was recorded and you left the ski area: it goes on once you ride a lift or ski");
  if (c.after === "hand") o.push("You finished today yourself: it waits until you have been 1 km away from all lifts and slopes");
  if (c.after === "over") o.push("Today finished at the set time or with a low battery: it starts again tomorrow");
  if (c.recording) o.push("A day is being recorded now");
  if (c.acc == null) o.push("The phone didn't find where it is" + (c.error ? " (" + c.error + ")" : ""));
  else if (!c.lines || c.m < 0) o.push("No lifts or slopes on the map around you");
  else {
    o.push(`${dist(c.m)} from the ${c.kind === "lift" ? "lift" : "slope"}${c.name ? " " + c.name : ""}${c.area ? " (" + c.area + ")" : ""}, position ±${Math.round(c.acc)} m`);
    o.push(c.close ? "Near enough. It starts when you stay near it for a minute, ride the lift or ski" : "Not near enough: it starts within about 60 m");
    o.push("Finish when leaving: " + (!c.leave ? "off" : c.m < 200 ? "on, and you are in the ski area" : "on, and you are away from the slopes: while recording it would finish after 8 minutes like this"));
  }
  if (c.note) o.push("Last look: " + c.note);
  return o;
}
function testSheet() {
  U.sheet = "test"; const c = U.check, sc = api.shortcuts ? api.shortcuts() : false;
  sheet(`<header><b>Test</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header>
  <div class="row" style="margin-top:8px"><div>Sounds<small>Also with the sounds off</small></div><button class="sm" data-hear="start">Start</button><button class="sm" data-hear="message">Message</button><button class="sm" data-hear="fanfare">Fanfare</button></div>
  <div class="row"><div>Voice<small>How the guide by voice sounds</small></div><button class="sm" data-a="tvoice">Speak</button></div>
  <div class="row"><div>Start and finish by itself<small>Looks where you are now and checks what they need</small></div><button class="sm" data-a="tcheck">${c && !c.busy ? "Again" : "Check"}</button></div>
  ${c ? `<div class="note">${checkLines(c).map(esc).join("<br>")}</div>` : ""}
  <div class="row col"><div>Moonbase Shortcuts<small>${sc ? "Sends a made-up event: the shortcuts waiting for it run now, whatever names, colours or numbers they ask for" : "Moonbase Shortcuts isn't on this phone"}</small></div>${sc ? `<div class="chips tests">${TESTS.map(([k, t]) => `<button class="sm" data-test="${k}">${esc(t)}</button>`).join("")}</div>` : ""}</div>
  ${U.sent ? `<div class="note">${esc(U.sent)}</div>` : ""}`);
}

// ---------- ski passes (NFC, Pass.kt) ----------
/** U.pass: what the phone read last (until the sheet closes); U.nfc: none, off or on */
function passSheet() {
  U.sheet = "pass"; const p = U.pass, kept = Passes.list(pf("passes")), was = p && !p.error && Passes.find(pf("passes"), p.id), n = U.nfc;
  const hold = n === "none" ? `<div class="note">This phone has no NFC, so it can't read ski passes.</div>`
    : n === "off" ? `<div class="row"><div>NFC is off<small>Turn it on to read a ski pass</small></div><button class="sm" data-a="nfcon">Turn on</button></div>`
    : `<div class="hold"><i></i><div><b>${p ? "Hold another one" : "Hold your ski pass to the back of the phone"}</b><small>Near the camera, still, for a second</small></div></div>`;
  const card = !p ? "" : p.error ? `<div class="note bad">${esc(p.error)}</div>`
    : `<div class="pcard"><b>${esc(was ? was.name : "Card read")}</b>${Passes.facts(p).map(([k, v]) => `<div><span>${esc(k)}</span><em>${esc(v)}</em></div>`).join("")}
      <p class="note">${esc(Passes.verdict(p))}</p>
      <form class="find" id="passF"><input id="passN" placeholder="Name, e.g. Ischgl season" maxlength="40" autocomplete="off" enterkeyhint="done" value="${esc(was ? was.name : "")}"><button>${was ? "Rename" : "Keep"}</button></form></div>`;
  sheet(`<header><b>Ski passes</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header>${hold}${card}
  ${kept.length ? `<h4 class="ph">Kept</h4>` + kept.map((x) => `<div class="row"><div>${esc(x.name)}<small>${esc(x.kind)} · ${esc(Passes.group(x.id))}${x.number ? " · " + esc(x.number) : ""}</small></div><button class="sm" data-pdrop="${esc(x.id)}">${U.delP === x.id ? "Sure?" : "Delete"}</button></div>`).join("") : ""}
  <div class="foot">The phone only reads the card, never writes to it, and tries no keys but the ones every new chip has. Ski passes keep your rides at the resort, not on the card: most resorts lock the card's own data.</div>`);
  const fm = $("#passF"); if (fm) fm.onsubmit = (e) => { e.preventDefault(); $("#passN").blur(); api.setPref("passes", Passes.keep(pf("passes"), p, $("#passN").value, Math.floor(Date.now() / 1000))); passSheet(); };
}
function openPasses() { U.pass = null; U.delP = ""; U.nfc = api.nfcStart(); passSheet(); }
function closePasses() { if (U.sheet === "pass") api.nfcStop(); }
window.skiPass = (j) => { let p; try { p = JSON.parse(j); } catch { return; } U.pass = p; U.delP = ""; if (navigator.vibrate) navigator.vibrate(30); if (U.sheet === "pass" && !$("#sheet").hidden) passSheet(); };

// ---------- the app ----------
/** where a page was scrolled to: each view and each day has its own place */
const where = () => (U.view === "log" && U.day ? "day " + U.day.id : U.view), spots = {}; let shown = "";
Morph.watch(document); $("#view").addEventListener("scroll", () => { const v = $("#view"); if (!v.hidden && v.offsetHeight && shown === where()) spots[shown] = v.scrollTop; }, { passive: true });
/** shows the page as it is now. Only what changed is touched, and nothing while a finger is on it or it scrolls (morph.js) */
function paint() { if (U.view !== "map") { if (shown !== where()) Morph.tapped(); Morph.calm("view", paintNow); } }
function paintNow() {
  if (U.view === "map") return; const v = $("#view"), w = where(), html = `<div>${U.view === "ski" ? skiHtml() : U.day ? dayHtml() : logHtml()}</div>`;
  if (shown === w && v.firstElementChild) Morph.still(v, v, html); else { shown = ""; v.innerHTML = html; v.scrollTop = spots[w] || 0; shown = w; }
  const c = $("#ch"), x = U.view === "ski" ? U.live : U.day; if (c && x && x.bins) touchChart(c, x);
}
/** the map opens next time where it was left */
function keepView() { if (map && opened && U.view === "map" && !U.day) api.setPref("view", map.view()); }
function go(v) {
  keepView(); const back = U.day && U.day.back; if (v !== "map" && back) { U.day.back = null; if (map) map.look(back); }
  stopPlay(); U.view = v; U.sure = false; document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.v === v)); $("#map").hidden = v !== "map"; $("#view").hidden = v === "map";
  if (v !== "map" && spots[where()] && shown === where()) $("#view").scrollTop = spots[shown];
  if (v === "map") { const m = need3d(); if (m && opened && U.day && !U.day.back) U.day.back = map.view(); if (m) { m.size(); m.run(true); } openMap(); } else { if (map) map.run(false); paint(); if (v === "log" && !U.day) sums().then(() => U.view === "log" && !U.day && paint()); if (v === "ski") live(true); }
}
let wantHere = false;
function here() { wantHere = Date.now(); api.locate(); sheet(""); U.sheet = ""; go("map"); }
async function act(a) {
  if (a === "start") { U.st.note = ""; Fx.play("go"); api.start(); setTimeout(tick, 300); }
  else if (a === "voice") voiceSheet(); else if (a === "voiceset") api.voiceSettings(); else if (a === "fronttest") api.frontTest(); else if (a === "front") frontSheet(); else if (a === "improve") { U.delA = ""; improveSheet(); } else if (a === "motionout") api.motionExport(); else if (a === "motiondrop") { if (U.delA === "motion") { U.delA = ""; api.motionClear(); } else U.delA = "motion"; improveSheet(); } else if (a === "fronttry") { api.frontTry(); setTimeout(() => redo("front"), 500); }
  else if (a === "sure") { U.sure = true; paint(); } else if (a === "no") { U.sure = false; paint(); }
  else if (a === "stop") { U.sure = false; api.stop(); Fx.say("Day finished and saved"); setTimeout(() => { tick(); live(true); }, 400); }
  else if (a === "break") breakSheet(); else if (a === "goon") { Fx.say("Measuring again"); api.goOn(); setTimeout(tick, 400); } else if (a === "auto") autoSheet();
  else if (a === "set") setSheet(); else if (a === "close") { closePasses(); U.sheet = ""; U.delA = ""; sheet(""); } else if (a === "areas") { U.found = null; areasSheet(); }
  else if (a === "metric" || a === "imperial") { U.mph = a === "imperial"; api.setPref("mph", U.mph ? "1" : "0"); setSheet(); paint(); }
  else if (a === "here") here();
  else if (a === "starts") startSheet(); else if (a === "allowauto") api.allowAuto();
  else if (a === "passes") openPasses(); else if (a === "nfcon") api.nfcSettings();
  else if (a === "back") { U.day = null; go("log"); } else if (a === "replay") go("map"); else if (a === "unsel") { U.sel = null; paintCard(); }
  else if (a === "rto" || a === "rfrom") { if (U.sel && U.sel.at) routeEnd(a === "rto" ? "to" : "from", spot(U.sel)); } else if (a === "rme") { const p = myPlace(); if (p && U.route) pickSpot(p); } else if (a === "tests") { U.check = null; U.sent = ""; testSheet(); } else if (a === "tvoice") { if (api.testVoice) api.testVoice(); } else if (a === "tcheck") { U.check = { busy: true }; api.testCheck(); testSheet(); }
  else if (a === "noroute") { if (U.nav && U.nav.on && api.navStop) { api.navStop(); U.nav = null; } noRoute(); }
  else if (a === "navgo") { if (U.route) navGo(U.route); } else if (a === "navstop") { if (api.navStop) api.navStop(); U.nav = null; if (U.route) paintRoute(); }
  else if (a === "play") { if (play) stopPlay(); else startPlay(); }
  else if (a === "delday") { api.deleteDay(U.day.id); if (U.live && U.live.id === U.day.id) U.live = null; U.day = null; Fx.say("Day deleted"); go("log"); }
  else if (a === "backup") { Fx.say("Saving a backup"); api.backup(); } else if (a === "restore") { api.restore(); }
  else if (a === "check") { api.checkUpdate(); setTimeout(() => { tick(); redo("set"); }, 2500); } else if (a === "update") { api.update(); setTimeout(tick, 500); }
}
document.addEventListener("click", (e) => {
  if (e.target.id === "sheet") return act("close"); const b = e.target.closest("button, [data-area]"); if (!b) return; const d = b.dataset; if (!d.hear && !d.voice && d.a !== "tvoice" && d.a !== "start" && d.set !== "taps") Fx.play(d.set || d.start ? (d.val === "0" || d.start === "off" ? "off" : "on") : "tap");
  if (d.v) { if (d.v !== "map" || !U.day) U.day = null; return go(d.v); }
  if (b.id === "areaBtn") { if (U.day) return go("log"); U.found = null; return areasSheet(); }
  if (b.id === "flatBtn") { if (map) { flat(!map.flat); api.setPref("flat", map.flat ? "1" : "0"); } return; }
  if (b.id === "homeBtn") { if (U.day) map.frameTrack(); else if (map) { const w = map.where(), a = middle(), f = a && frameOf(a); if (f && (w.dist < f.dist * .7 || w.tilt > 75)) goArea(a); else map.go(w.lat > 43.2 && w.lat < 48.8 && w.lon > 4.8 && w.lon < 16.8 ? alps() : { dist: 400000, az: 0, tilt: 64 }); } return; }
  if (b.id === "meBtn") { api.locate(); if (map && map.me) toMe(2400); else wantHere = Date.now(); return; }
  if (d.front) return void api.frontAllow(d.front);
  if (d.voice) { api.setPref("voice", d.voice); voiceSheet(); return void api.testVoice(); }
  if (d.break) { Fx.say("Break started", "break"); api.pause(+d.break); sheet(""); U.sheet = ""; return void setTimeout(tick, 400); }
  if (d.hear) { if (api.hear) api.hear(d.hear); return; }
  if (d.test) { const n = (TESTS.find((x) => x[0] === d.test) || [0, d.test])[1]; U.sent = api.testEvent(JSON.stringify(testEvent(d.test))) ? `Sent “${n}” to Moonbase Shortcuts.` : "Moonbase Shortcuts didn't take it. Is version 1.8 or newer on this phone?"; return testSheet(); }
  if (d.set) { api.setPref(d.set, d.val); if (d.set === "taps") Fx.play("ok"); (U.sheet === "set" ? setSheet : U.sheet === "front" ? frontSheet : U.sheet === "improve" ? improveSheet : autoSheet)(); return paint(); }
  if (d.start) { const [x, y] = startTimes(); api.setPref("auto", (d.start === "on" ? "" : "off:") + x + "-" + y); startSheet(); return paint(); }
  if (d.pdrop) { if (U.delP !== d.pdrop) U.delP = d.pdrop; else { U.delP = ""; api.setPref("passes", Passes.drop(pf("passes"), d.pdrop)); } return passSheet(); }
  if (d.fix) { const x = U.day && U.day.d ? U.day : U.live, s = x && x.d.segs[+d.i]; if (!s) return; if ((d.fix === "s") === (s.type === "run") && !(s.type === "run" && !s.sure)) return; if (U.view === "map") { const t = U.live === U.day; if (t) U.day = null; go(t ? "ski" : "log"); } return void correct(x, s, d.fix); }
  if (d.a) return void act(d.a); if (d.day) return void openDay(d.day);
  if (d.lv && U.route) { const r = U.route; r.level = +d.lv; api.setPref("level", d.lv); ski(r); if (r.leg && U.st.online) { clearTimeout(r.again); const id = ++r.id; r.again = setTimeout(() => online(r, id), 700); } /* the valleys may change with the level */ if (r.show === "ski" || r.res) r.show = r.res ? "ski" : r.show; U.cardRoute = ""; drawRoute(false); return paintCard(); }
  if (d.show && U.route) { U.route.show = d.show; U.cardRoute = ""; drawRoute(true); return paintCard(); }
  if (d.at != null && U.day && U.day.d) { U.seek = Math.min(U.day.d.D.n - 1, +d.at); $("#mapCard").innerHTML = ""; drawn = null; return go("map"); }
  if (d.seg) { const x = U.view === "ski" ? U.live : U.day; if (!x || x.d.D.n < 2) return; U.day = x; U.seek = x.d.segs[d.seg].b === x.d.D.n - 1 ? x.d.segs[d.seg].a : x.d.segs[d.seg].b; $("#mapCard").innerHTML = ""; drawn = null; return go("map"); }
  if (d.ski) { const a = U.found.ski[d.ski]; sheet(""); U.sheet = ""; go("map"); return void (map && goArea(a)); }
  if (d.hit) { const h = U.found.places[d.hit]; sheet(""); U.sheet = ""; go("map"); U.sel = null; return void (map && map.go({ lat: +h.lat, lon: +h.lon, dist: 12000, az: 0, tilt: 48 })); }
  if (d.get) { api.getMap(d.get); return void setTimeout(tick, 300); }
  if (d.drop) {
    if (U.delA !== d.drop) U.delA = d.drop; else { U.delA = ""; if (d.drop === "old") { for (const a of U.areas) api.deleteArea(a.id); U.areas = ask("areas") || []; } else api.dropMap(d.drop); setTimeout(tick, 300); }
    packsNow();
  }
});
let checked = 0;
function tick() {
  if (document.hidden) return;
  if (api.sugar && Date.now() - (U.sugarAt || 0) > 20000) { U.sugarAt = Date.now(); const g = ask("sugar"); if (JSON.stringify(g) !== JSON.stringify(U.sugar || null)) { U.sugar = g; if (U.view === "ski") paint(); } }
  if (U.sheet === "voice" && U.voices && !U.voices.ready) redo("voice");
  if (U.sheet === "test" && U.check && U.check.busy) { const c = ask("testChecked"); if (c && !c.busy) { U.check = c; redo("test"); } }
  if (U.sheet === "improve" && api.motion) { const k = api.motion(); if (k !== U.motionK) { U.motionK = k; redo("improve"); } }
  if (U.sheet === "front" && api.front) { const k = api.front(); if (k !== U.frontK) { U.frontK = k; redo("front"); } }
  if (U.nav && api.nav) { const n = ask("nav") || {}; if (n.said !== U.nav.said || n.on !== U.nav.on) { U.nav = n.on ? n : null; if (U.route) paintRoute(); } } if (Date.now() - checked > 60000) { checked = Date.now(); api.checkMap(); } const was = U.st, s = U.st = ask("state") || {};
  if (was.rec !== s.rec || !!was.brk !== !!s.brk || was.ended !== s.ended || was.note !== s.note || was.id !== s.id || JSON.stringify(was.update) !== JSON.stringify(s.update)) { if (was.id !== s.id) U.live = null; paint(); }
  const B = s.backup || {}, A = was.backup || {};
  if (B.restored !== A.restored && A.restored != null) { drawn = null; U.live = null; U.areas = ask("areas") || []; U.mph = api.pref("mph") === "1"; U.fresh = U.fresh && fresh(); U.told = B.note; if (U.view === "map") openMap(); else go(U.view); }
  if (JSON.stringify(was.world) !== JSON.stringify(s.world)) {
    const b = $("#packs"), w = was.world || {}, on = (k) => !!((w[k] || {}).here) !== !!pack(k).here || (w[k] || {}).at !== pack(k).at; if (b) packsNow();
    if (on("lifts") || on("alps") || on("europe") || on("land")) { if (on("lifts")) skiList = null; U.live = null; around = null; live(true); if (map) map.renew(on("land") || on("europe") || on("lifts")); if (U.view === "log" && !U.day) sums().then(() => U.view === "log" && !U.day && paint()); }
  }
  if (!was.online !== !s.online && map) map.renew();
  if (U.sheet === "starts" && !$("#sheet").hidden && api.auto) { const k = api.auto(); if (k !== U.autoK) { U.autoK = k; redo("starts"); } }
  if (U.sheet === "pass" && !$("#sheet").hidden && api.nfc) { const n = api.nfc(); if (n !== U.nfc) { U.nfc = n === "on" ? api.nfcStart() : n; redo("pass"); } } // NFC switched in the phone's settings
  if (JSON.stringify(A) !== JSON.stringify(B)) { if (U.sheet === "set" && !$("#sheet").hidden) redo("set"); else if (U.view === "ski" && (U.fresh || U.told)) paint(); }
  if (U.view === "ski" && s.rec) { const v = $("#v"), d = $("#doing"), n = kmh(!s.brk && Date.now() / 1000 - s.t < 8 ? s.v || 0 : 0); if (v && v.textContent !== String(n)) v.textContent = n; if (d) Morph.calm("doing", () => d.isConnected && Morph.lay(d, doing())); }
  if (wantHere && s.lat && s.t * 1000 > wantHere - 120000) { wantHere = 0; if (map && U.view === "map" && !U.day) { me(); toMe(6000); } } else if (wantHere && Date.now() - wantHere > 60000) wantHere = 0;
  if (s.rec) live(); if (U.view === "map") { if (!U.day) me(); paintCard(); }
}
/** Android's back button: true = the page used it */
window.back = () => { if (!$("#sheet").hidden) { act("close"); return true; } if (U.view === "map" && !U.day && U.route) { noRoute(); return true; } if (U.view === "map" && U.day) { const t = U.live === U.day; if (t) U.day = null; go(t ? "ski" : "log"); return true; } if (U.day) { act("back"); return true; } if (U.view !== "ski") { go("ski"); return true; } return false; };
document.addEventListener("visibilitychange", () => { if (document.hidden) keepView(); if (map) map.run(!document.hidden && U.view === "map"); if (!document.hidden) { tick(); live(true); } });
go("ski"); tick(); setInterval(tick, 1000);
window.skiUI = { U, map: () => map, go, sheet, paint: paintCard };
})();
