"use strict";
// Moonbase Ski's screens. The app (MainActivity.kt) gives window.Ski: recording, files and the download proxy under net/. The
// recorder only writes positions; what they mean comes from analyze.js, the lifts from area.js, the ground from ground.js, the picture from map3d.js.
(() => {
const $ = (s) => document.querySelector(s), esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const api = window.Ski, ask = (f, ...a) => { try { return JSON.parse(api[f](...a) || "null"); } catch { return null; } };
const light = new URLSearchParams(location.search).get("theme") === "light"; document.documentElement.classList.toggle("light", light);
const U = { view: "ski", st: ask("state") || {}, areas: ask("areas") || [], mph: api.pref("mph") === "1", live: null, day: null, sel: null, sure: false, found: null };
const VER = 9;                                                                  // raise when analyze.js counts differently: the logbook's saved sums are redone

// ---------- words and numbers ----------
const kmh = (v) => Math.round(v * (U.mph ? 2.23694 : 3.6)), su = () => (U.mph ? "mph" : "km/h");
const far = (m) => (U.mph ? [(m / 1609.34).toFixed(1), "mi"] : [(m / 1000).toFixed(m < 99500 ? 1 : 0), "km"]), high = (m) => (U.mph ? [Math.round(m * 3.28084).toLocaleString("en"), "ft"] : [Math.round(m).toLocaleString("en"), "m"]);
const txt = (a) => a[0] + " " + a[1], nu = (a) => `${a[0]}<i>${a[1]}</i>`;
const mins = (s) => { s = Math.round(s); if (s < 60) return s + " s"; const m = Math.round(s / 60); return m < 60 ? m + " min" : `${m / 60 | 0} h ${m % 60} min`; };
const short = (s) => { s = Math.round(s); return s < 3600 ? `${s / 60 | 0}:${String(s % 60).padStart(2, "0")}` : `${s / 3600 | 0}:${String((s % 3600) / 60 | 0).padStart(2, "0")} h`; };
const clock = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
const date = (id) => { const d = new Date(id + "T12:00:00"), p = (o) => d.toLocaleDateString("en-GB", o); return p({ weekday: "long" }) + ", " + p({ day: "numeric", month: "long" }); };
const KINDS = { gondola: "Gondola", cable_car: "Cable car", funicular: "Funicular", mixed_lift: "Chairs and cabins", chair_lift: "Chairlift", drag_lift: "Drag lift", "t-bar": "T-bar", "j-bar": "J-bar", platter: "Button lift", rope_tow: "Rope tow", magic_carpet: "Moving carpet" };
const FOOD = { restaurant: "Restaurant", cafe: "Café", fast_food: "Snacks", bar: "Bar", pub: "Pub", biergarten: "Beer garden", hut: "Mountain hut" };
const IC = {
  run: '<svg viewBox="0 0 24 24"><path d="M6 4c8 2 10 5 4 8s-2 6 8 8"/></svg>', lift: '<svg viewBox="0 0 24 24"><path d="M3 8l18-5M12 5.5V10"/><rect x="6" y="10" width="12" height="10" rx="3.5"/><path d="M6 15h12"/></svg>',
  food: '<svg viewBox="0 0 24 24"><path d="M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21V3c-3 2-4 6-3 10h3"/></svg>', rest: '<svg viewBox="0 0 24 24"><path d="M9 6v12M15 6v12"/></svg>',
  car: '<svg viewBox="0 0 24 24"><path d="M4 16v-4l2-5h12l2 5v4zM4 12h16M6.5 16v2M17.5 16v2"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21c4-5 6-8 6-11a6 6 0 1 0-12 0c0 3 2 6 6 11z"/><circle cx="12" cy="10" r="2"/></svg>', on: '<svg viewBox="0 0 24 24"><path d="M4 12h15M13 6l6 6-6 6"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>', x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>', play: '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M9 6v12M15 6v12"/></svg>', gear: '<svg viewBox="0 0 24 24"><path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.5"/><circle cx="8" cy="16" r="2.5"/></svg>',
};

// ---------- building blocks (C:/Burrow/Design/RULES.md): rows after each other become one group by themselves (ski.css) ----------
const ON = '<svg class="go-on" viewBox="0 0 9 15"><path d="M1.5 1.5l6 6-6 6"/></svg>', TICK = '<span class="pick"><svg viewBox="0 0 24 24"><path d="M5 12.5l5 5L19 7"/></svg></span>';
const set = (k, v) => `data-set="${k}" data-val="${v}"`;
/** a switch: yes and no are what a tap on it sets */
const sw = (on, yes, no, label) => `<button class="sw${on ? " on" : ""}" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" ${on ? no : yes}></button>`;
/** a choice of a few: [chosen, attributes, text] */
const seg = (l) => `<div class="seg">${l.map(([on, at, t]) => `<button class="${on ? "on" : ""}" aria-pressed="${!!on}" ${at}>${t}</button>`).join("")}</div>`;
const line = (t, sub, right = "") => `<div class="row"><div>${t}${sub ? `<small>${sub}</small>` : ""}</div>${right}</div>`;
const open = (t, sub, at) => `<button class="row" ${at}><div>${t}${sub ? `<small>${sub}</small>` : ""}</div>${ON}</button>`;
/** something to do, as a blue row (red when it can't be undone) */
const act1 = (t, at, bad, sub) => `<button class="row act${bad ? " bad" : ""}" ${at}><div>${t}${sub ? `<small>${sub}</small>` : ""}</div></button>`;
const top = (t) => `<header><b>${t}</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header>`;
const num = (n) => /^[a-z]{0,2}\d{1,3}[a-z]?$/i.test(n || "");
/** a run's slope: its number in its colour */
const sign = (r) => { const n = (r.names || []).find(num) || ""; return `<i class="s ${esc(r.diff || "")}${n.length > 2 ? " long" : ""}">${esc(n) || IC.run}</i>`; };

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
  const p = pack(k), mb = (b) => Math.max(1, Math.round(b / 1e6)) + " MB", text = p.busy ? (p.progress ? p.progress + " % of " + MB[k] + " MB" : "Starting") : p.note ? p.note + (p.here ? ". The copy on this phone stays." : "") : p.here ? "On this phone, " + mb(p.bytes) + (o.more || "") : p.part > 1e6 ? mb(p.part) + " of " + MB[k] + " MB are here, the rest follows over Wi-Fi" : idle;
  const b = p.busy ? "" : !p.here ? ["get", "Download"] : k === "lifts" ? ["get", "Renew"] : k === "europe" ? ["drop", U.delA === k ? "Sure?" : "Delete"] : "";
  return `<div class="row"><div>${name}<small>${esc(text)}</small>${p.busy ? `<div class="bar"><i style="width:${p.progress}%"></i></div>` : ""}</div>${b ? `<button class="sm ${b[0] === "drop" ? "bad" : ""}" data-${b[0]}="${k}">${b[1]}</button>` : ""}</div>`;
}
function packsHtml() {
  const at = pack("lifts").at, d = at && new Date(at + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }), old = U.areas.reduce((a, q) => a + q.bytes, 0);
  return '<div id="packs">' + packRow("alps", "The Alps", "Downloads by itself over Wi-Fi, " + MB.alps + " MB") + packRow("land", "Forests and houses of the Alps", "Downloads by itself over Wi-Fi, " + MB.land + " MB") + packRow("europe", "All other mountains of Europe", MB.europe + " MB. Without it those mountains need internet")
    + packRow("lifts", "Lifts, slopes, huts and sights", "Downloads by itself over Wi-Fi, " + MB.lifts + " MB", { more: ", from " + d })
    + (U.areas.length ? `<div class="row"><div>Old maps<small>${U.areas.length === 1 ? "1 map" : U.areas.length + " maps"}, ${(old / 1e6).toFixed(0)} MB. The joined map replaces them</small></div><button class="sm bad" data-drop="old">${U.delA === "old" ? "Sure?" : "Delete"}</button></div>` : "") + "</div>";
}

// ---------- the copy of everything in the phone's Documents folder (Backup.kt) ----------
const fresh = () => !U.areas.length && !(ask("days") || []).length; U.fresh = fresh();
const when = (t) => { const d = new Date(t * 1000); return (d.toDateString() === new Date().toDateString() ? "today" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })) + " at " + clock(t); };
function backupHtml() {
  const b = U.st.backup || {};
  return (b.can ? line("Backup", b.at ? `Saved ${esc(when(b.at))} in ${esc(b.file)}` : "Made by itself after your first day", '<button class="sm" data-a="backup">Save now</button>') : "")
    + line("Restore", esc(b.note || "Brings back your days from a backup file"), '<button class="sm" data-a="restore">Choose file</button>');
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
const wh = (a) => esc(a.filter(Boolean).join(", "));
/** km on each colour of slope, as a bar */
function colours(diff) {
  const all = COLOURS.map(([k, n]) => [k, n, diff[k] || 0]).filter((c) => c[2] > 0), tot = all.reduce((a, c) => a + c[2], 0); if (!tot) return "";
  return `<div class="box"><div class="split">${all.map((c) => `<i class="${c[0]}" style="flex:${c[2].toFixed(0)}"></i>`).join("")}</div><div class="leg">${all.map((c) => `<div><i class="${c[0]}"></i>${c[1]}<b>${txt(far(c[2]))}</b></div>`).join("")}</div></div>`;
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
const askRow = (s, i) => (api.correct ? `<div class="fix">${seg([[s.type === "run", `data-fix="s" data-i="${i}"`, "Skiing"], [s.type === "car", `data-fix="c" data-i="${i}"`, "Car, bus, train"]])}<button class="sm" data-seg="${i}">Map</button></div>` : "");
async function correct(x, s, k) {
  api.correct(x.id, Math.floor(s.t0 * 10) / 10, Math.ceil(s.t1 * 10) / 10, k); Fx.say(k === "s" ? "Counts as skiing" : "Doesn't count");
  if (U.live && U.live.id === x.id) { while (busyLive) await new Promise((r) => setTimeout(r, 60)); await live(true); } if (U.day && U.day.id === x.id && U.view !== "map") { try { const y = await readDay(x.id); if (U.day && U.day.id === x.id) U.day = y; } catch {} } paint(); if (!U.st.rec || U.st.id !== x.id) sums();
}
const segName = (s) => (s.type === "run" ? "Run " + s.no : s.type === "lift" ? s.name || "Lift" : s.type === "food" ? s.name : s.type === "car" ? "Car, bus or train" : s.type === "part" ? "Went on" : "Break");
/** the row keeps its element while others come in above it */
const key = (s) => (s.type === "part" ? "p" : "s") + Math.round(s.t0);
/** the rows of the day; when it has several parts, the first one gets its line too */
function segRow(s, i) {
  const t = `<div class="n">${short(s.dur)}</div>`, w = (a) => a.filter(Boolean).join(", "), k = `data-k="${key(s)}"`, tap = `${k} data-seg="${i}"`;
  if (s.type === "run") {
    const name = esc(runName(s)), info = [name && "Run " + s.no, clock(s.t0), short(s.dur), txt(far(s.far)), txt(high(s.drop)) + " down", turnsText(s)], v = `<div class="n">${kmh(s.max)} ${su()}</div>`;
    if (!s.sure || s.own) return `<div class="row" ${k}>${sign(s)}<div><b>${s.own ? "" : "Not sure: "}Run ${s.no}${s.own ? "" : "?"}</b><small>${w([...info.slice(1), s.own ? "corrected by you" : "counts for now"])}</small>${askRow(s, i)}</div>${v}</div>`;
    return `<button class="row" ${tap}>${sign(s)}<div><b>${name || "Run " + s.no}</b><small>${w(info)}</small></div>${v}</button>`;
  }
  if (s.type === "lift") return `<button class="row" ${tap}><span class="k">${IC.lift}</span><div><b>${esc(s.name || KINDS[s.kind] || "Lift")}</b><small>${w([clock(s.t0), s.name && KINDS[s.kind], txt(high(Math.abs(s.rise))) + (s.down ? " down" : " up"), s.queue >= 45 && "waited " + mins(s.queue)])}</small></div>${t}</button>`;
  if (s.type === "food") return `<button class="row" ${tap}><span class="k">${IC.food}</span><div><b>${esc(s.name)}</b><small>${w([FOOD[s.kind] || "Restaurant", clock(s.t0) + " to " + clock(s.t1)])}</small></div>${t}</button>`;
  if (s.type === "part") return `<div class="row" ${k}><span class="k">${IC.on}</span><div><b>${esc(s.area ? "Went on in " + s.area : "Went on")}</b><small>${mins(s.t0 - s.from)} in between, the way there doesn't count</small></div><div class="n">${clock(s.t0)}</div></div>`;
  if (s.type === "car") return `<div class="row" ${k}><span class="k">${IC.car}</span><div><b>${s.sure ? "Car, bus or train" : "Not sure: car, bus or train?"}</b><small>${w([clock(s.t0), txt(far(s.far)), "top " + kmh(s.max) + " " + su(), s.own ? "corrected by you" : "doesn't count"])}</small>${askRow(s, i)}</div>${t}</div>`;
  return `<button class="row" ${tap}><span class="k">${IC.rest}</span><div><b>Break</b><small>${clock(s.t0)} to ${clock(s.t1)}</small></div>${t}</button>`;
}
const segRows = (x) => { const l = x.d.segs.map((q, i) => segRow(q, i)), p = x.d.parts || []; if (p.length > 1) l.unshift(`<div class="row"><span class="k">${IC.on}</span><div><b>${esc(p[0].area ? "Began in " + p[0].area : "The day began")}</b></div><div class="n">${clock(p[0].t0)}</div></div>`); return l; };
/** the speed over the whole day: the fastest moment of every slice; a strip below says what was going on */
function chart(x, id) {
  const { D, segs } = x.d, N = 260, W = 520, H = 112, t0 = D.t[0], t1 = D.t[D.n - 1]; if (!(t1 - t0 > 60)) return "";
  const b = new Float32Array(N); for (let i = 0; i < D.n; i++) { const k = Math.min(N - 1, (D.t[i] - t0) / (t1 - t0) * N | 0); if (D.v[i] > b[k]) b[k] = D.v[i]; }
  const unit = U.mph ? 2.23694 : 3.6, top = Math.max(20, Math.ceil(Math.max(...b) * unit / 20) * 20), px = (t) => (t - t0) / (t1 - t0) * W, py = (v) => H - v * unit / top * H;
  let p = ""; b.forEach((v, i) => { p += (i ? "L" : "M") + (i / (N - 1) * W).toFixed(1) + "," + py(v).toFixed(1); });
  const col = { run: "var(--blue)", lift: "var(--grey)", food: "var(--amber)", rest: "var(--faint)", car: "var(--faint)" };
  x.bins = b; x.t0 = t0; x.t1 = t1;
  return `<div class="chart" id="${id}"><svg viewBox="0 0 ${W} 150" preserveAspectRatio="none" role="img" aria-label="Speed over the day, top ${kmh(x.d.stats.max)} ${su()}">
    ${[0, .5, 1].map((f) => `<line x1="0" x2="${W}" y1="${H * f}" y2="${H * f}" style="stroke:var(--line);stroke-width:1" vector-effect="non-scaling-stroke"/>`).join("")}
    <path d="${p}L${W},${H}L0,${H}Z" style="fill:var(--blue);opacity:.12;stroke:none"/><path d="${p}" style="stroke:var(--blue);stroke-width:2" vector-effect="non-scaling-stroke"/>
    ${segs.filter((s) => s.type !== "part").map((s) => `<rect x="${px(s.t0).toFixed(1)}" y="${H + 8}" width="${Math.max(1, px(s.t1) - px(s.t0) - 1).toFixed(1)}" height="6" rx="1.5" style="fill:${col[s.type]};stroke:none"/>`).join("")}</svg>
    <div class="ax"><span>${clock(t0)}</span><span>${clock(t1)}</span></div><div class="mx">${top} ${su()}</div></div>`;
}
function touchChart(el, x) {
  el._x = x; if (el._on) return; el._on = true; let tip = null, ln = null;
  const show = (e) => {
    const x = el._x, r = el.querySelector("svg").getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), t = x.t0 + f * (x.t1 - x.t0), v = x.bins[Math.min(x.bins.length - 1, f * x.bins.length | 0)], s = x.d.segs.find((q) => t >= q.t0 && t <= q.t1);
    if (!tip) { tip = document.createElement("div"); tip.className = "tip"; ln = document.createElement("div"); ln.style.cssText = "position:absolute;top:26px;height:112px;width:1px;background:var(--muted);pointer-events:none"; tip._own = ln._own = true; el.append(ln, tip); }
    tip.textContent = `${clock(t)} · ${kmh(v)} ${su()}${s ? " · " + segName(s) : ""}`; const w = tip.offsetWidth / 2; const o = r.left - el.getBoundingClientRect().left; tip.style.left = o + Math.max(w, Math.min(r.width - w, f * r.width)) + "px"; ln.style.left = o + f * r.width + "px";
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
  const s = U.st; if (!s.rec) return ""; if (s.brk) return `<em>Break</em>, ${short(Date.now() / 1000 - s.brk.since)}, ${s.brk.until ? "goes on at " + clock(s.brk.until) : "goes on when you ski off"}`; if (!s.gps) return "Location is off. Turn it on in Android's quick settings.";
  if (!s.t || Date.now() / 1000 - s.t > 20) return "Waiting for GPS";
  const n = U.live ? Analyze.now(U.live.d) : { type: "still" }, b = (t) => `<em>${esc(t)}</em>`;
  if (n.type === "lift") return `On ${b(n.seg.name || "a lift")}, ${short(n.dur)}`; if (n.type === "car") return "In a car, bus or train"; if (n.type === "food") return `At ${b(n.seg.name)}, ${mins(n.dur)}`;
  // the slope, once it is clear which one (ways.js)
  const on = U.live && U.live.d.on; if ((n.type === "run" || n.type === "move" && on && !on.off) && s.v > 1) return on ? (on.off ? "" : slopeSign(on)) + b(Ways.title(on, U.live.named)) : b("Skiing"); if (n.type === "rest") return `Break, ${mins(n.dur)}`; return s.v > 1.5 ? "Moving" : "Standing still";
}
/** is the car and bus detection at work, and what does it take this for? [on, text] */
function detect() {
  const s = U.st; if (s.brk) return [false, "Paused during the break"]; if (!s.gps) return [false, "Waiting: location is off"]; if (!s.t || Date.now() / 1000 - s.t > 20) return [false, "Waiting for GPS"]; if (!U.live || U.live.id !== s.id) return [false, "Starting"];
  const n = Analyze.now(U.live.d), what = n.type === "car" ? "Car, bus or train right now. This doesn't count" : n.type === "lift" ? "You're on a lift" : n.type === "food" || n.type === "rest" || !(s.v > 1.5) ? "No car or bus right now" : "This counts as skiing";
  return [true, what + (U.live.named ? "" : ". Less sure here: no map of this place yet")];
}
const detRow = () => { const [on, t] = detect(); return line("Car and bus detection", `<span id="det">${esc(t)}</span>`, `<div class="n" id="detOn">${on ? "Active" : "Waiting"}</div>`); };
/** the main screen's numbers, the same as on the screen that comes up when the phone is taken out (Front.kt): top speed large, the others below each other */
function board(s, avg, label, wait) { const n = (v) => (wait ? "–" : v);   // wait: the day is still being read
  const r = (k, v) => `<div class="row"><div>${k}</div><div class="n">${v}</div></div>`;
  return `<div class="top"><span>${label}</span><b>${n(kmh(s.max || 0))}<i>${su()}</i></b></div>${r("Average", wait ? "–" : `${kmh(avg || 0)} ${su()}`)}${r("Runs", n(s.runs || 0))}${r("Length", wait ? "–" : txt(far(s.far || 0)))}`;
}
const slopeSign = (q) => sign({ names: [q.no], diff: q.off ? "" : q.diff });
/** the last slopes, the newest first: each one of a run for itself. A tap shows the run on the map */
function lastSlopes(x) {
  const l = x.d.slopes.slice(-5).reverse(); if (!l.length) return "";
  return `<h2>Last slopes</h2>${l.map((q) => { const m = (q.from + q.to) / 2, i = x.d.segs.findIndex((r) => m >= r.t0 && m <= r.t1); return `<button class="row" data-k="r${Math.round(q.from)}"${i < 0 ? "" : ` data-seg="${i}"`}>${slopeSign(q)}<div>${esc(Ways.title(q, x.named))}<small>${clock(q.from)}, ${txt(far(q.far))}</small></div><div class="n">${kmh(q.top)} ${su()}</div></button>`; }).join("")}`;
}
const lastDays = (l) => `<h2>Last days</h2>${l.slice(0, 4).map((d) => `<button class="row" data-day="${esc(d.id)}"><div>${esc(new Date(d.id + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }))}<small>${esc([d.sum.name, d.sum.runs + (d.sum.runs === 1 ? " run" : " runs")].filter(Boolean).join(", "))}</small></div><div class="n">${kmh(d.sum.max)} ${su()}</div>${ON}</button>`).join("")}`;
/** the value from Gluco, only to look at */
const ago = (m) => (m < 1 ? "just now" : m < 60 ? m + " min ago" : (m / 60 | 0) + " h ago");
const WAY = { "→": "steady", "↗": "rising slowly", "↑": "rising", "↘": "falling slowly", "↓": "falling" };
function sugarHtml() {
  const g = U.sugar; if (!g) return ""; const none = !g.text;
  return `<h2 hidden></h2><div class="row sugar ${g.old ? "old" : esc(g.range)}"><div>Glucose<small>${none ? "No value for " + ago(g.age).replace(" ago", "") + ". Look in CamAPS" : ago(g.age) + (g.old ? ", old. Look in CamAPS" : WAY[g.arrow] ? ", " + WAY[g.arrow] : "")}</small></div><div class="n">${none ? "–" : `${esc(g.text)} <i>${esc(g.unit)}</i>${g.arrow ? " " + esc(g.arrow) : ""}`}</div></div>`;
}
const place1 = (n) => String(n || "").split(/[,(]/)[0].trim();
function skiHtml() {
  const s = U.st, x = U.live && U.live.id === s.id ? U.live : null, up = s.update || {};
  const today = x && x.d.D.n > 1 ? x : null, past = s.rec || today ? [] : (ask("days") || []).filter((d) => d.sum && d.sum.runs).sort((a, b) => (a.id < b.id ? 1 : -1));
  let h = `<header><div><span class="cap">${esc(date(new Date().toLocaleDateString("sv")).replace(",", "") + (s.rec ? s.brk ? ", break" : ", recording" : ""))}</span><h1>${esc(today && place1(today.areaName) || "Today")}</h1></div><button class="ic" data-a="set" aria-label="Settings">${IC.gear}</button></header>`;
  if (s.rec) h += `<div class="now"><i class="dot ${s.brk ? "brk" : ""}"></i><span class="doing" id="doing">${doing()}</span><b><span id="v">${kmh(s.brk ? 0 : s.v || 0)}</span> ${su()}</b></div>` + detRow();
  if (s.rec || today) h += board(today ? today.d.stats : {}, today ? more(today).avg : 0, "Top speed", s.rec && !x) + (today ? lastSlopes(today) : "");
  else if (past.length) h += board(past[0].sum, past[0].sum.avg, "Top speed on " + date(past[0].id).replace(",", "")) + lastDays(past);
  else h += '<div class="note" style="margin-top:20px;padding:0 4px;font-size:17px">Start once and put the phone away. Speed, lifts, runs and restaurants are noted by themselves, also with the screen off.</div>';
  h += sugarHtml();
  if (!s.rec || s.brk) h += `<div class="acts"><button class="go" data-a="${s.brk ? "goon" : "start"}">${s.brk ? "Go on now" : today ? "Continue recording" : "Start recording"}</button></div>`;
  if (s.rec) h += "<h2 hidden></h2>" + (U.sure ? act1("Keep recording", 'data-a="no"') + act1("Finish the day now", 'data-a="stop"', true) : (s.brk ? "" : act1("Take a break", 'data-a="break"')) + act1("Finish the day", 'data-a="sure"', true));
  if (!s.rec && s.ended) h += `<div class="note">${esc(s.ended)}</div>`;
  if (U.told) h += `<div class="note">${esc(U.told)}</div>`;
  if (s.note) h += `<div class="note bad">${esc(s.note)}</div>`;
  h += "<h2 hidden></h2>"; if (today) { const q = today.d.stats, r = (k, v) => `<div class="row"><div>${k}</div><div class="n">${v}</div></div>`; h += r("Vertical", txt(high(q.drop))) + r("Lifts", q.lifts) + r("Highest point", q.top ? txt(high(q.top)) : "–") + "<h2 hidden></h2>"; }
  if (api.auto) h += open("Start by itself", esc(startText()), 'data-a="starts"');
  h += open("Finish by itself", esc(autoText()), 'data-a="auto"');
  if (!s.rec && U.fresh && !today) h += `<h2>Had the app before?</h2>${backupHtml()}`;
  if (s.rec && x && !x.named && x.fixes.length > 1 && !s.online && !pack("lifts").here && !pack("lifts").old) h += `<div class="note">Lifts and runs get their names as soon as the phone is online.</div>`;
  if (up.latest) h += `<h2>Update</h2>` + line("Version " + esc(up.latest), esc(up.note || "A new version is ready"), `<button class="sm" data-a="update">${up.state === "downloading" ? up.progress + " %" : "Update"}</button>`);
  if (today) h += (today.d.D.t[today.d.D.n - 1] - today.d.D.t[0] > 60 ? "<h2>Speed</h2>" : "") + chart(today, "ch") + (today.d.segs.length ? `<h2>The day so far</h2>` + [...segRows(today)].reverse().join("") : "");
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
  let h = `<header><div><span class="cap">${days.length ? days.length + (days.length === 1 ? " day" : " days") + " on skis" : "Moonbase Ski"}</span><h1>Days</h1></div><button class="ic" data-a="set" aria-label="Settings">${IC.gear}</button></header>`;
  if (!days.length) return h + '<div class="note" style="margin-top:20px;padding:0 4px;font-size:17px">Your days on the mountain will be here, each with its runs, lifts, restaurants and a 3D replay.</div>';
  for (const [k, list] of by) {
    const S = list.map((d) => d.sum).filter(Boolean), add = (f) => S.reduce((a, s) => a + (s[f] || 0), 0);
    h += `<h2>Season ${k}</h2>` + list.map((d) => { const s = d.sum; return `<button class="row" data-k="d${esc(d.id)}" data-day="${esc(d.id)}"><div><b>${esc(date(d.id))}</b><small>${s ? esc([s.name, s.runs + (s.runs === 1 ? " run" : " runs"), txt(high(s.drop)) + " down"].filter(Boolean).join(", ")) : "Working it out"}</small></div><div class="n">${s ? `${kmh(s.max)} ${su()}` : ""}</div>${ON}</button>`; }).join("");
    if (S.length) h += `<div class="nums"><div><b>${list.length}</b>${list.length === 1 ? "Day" : "Days"}</div><div><b>${nu(high(add("drop")))}</b>Vertical</div><div><b>${nu(far(add("far")))}</b>Distance</div><div><b>${add("runs")}</b>Runs</div><div><b>${add("lifts")}</b>Lifts</div><div><b>${kmh(Math.max(0, ...S.map((s) => s.max)))}<i>${su()}</i></b>Top speed</div></div>`;
    if (k === [...by.keys()][0]) h += allTime(days);
  }
  return h;
}
async function openDay(id) {
  U.day = { id, wait: true }; U.sure = false; delete spots["day " + id]; paint();
  try { const x = await readDay(id); if (U.day && U.day.id === id) U.day = x; } catch (e) { if (U.day) U.day = { id, err: e.message }; } paint();
}
function dayHtml() {
  const x = U.day, [wd, dm] = date(x.id).split(", "), back = `<button class="up" data-a="back" aria-label="Back to all days">${IC.back}Days</button>`, title = (sub) => `${back}<header><div><span class="cap">${esc(wd)}${sub ? ", " + esc(sub) : ""}</span><h1>${esc(dm)}</h1></div></header>`;
  if (x.wait) return title() + `<div class="note">Working it out</div>`; if (x.err) return title() + `<div class="note bad">${esc(x.err)}</div>`;
  const s = x.d.stats, lift = new Map(); for (const q of x.d.segs) if (q.type === "lift") { const k = q.name || "Unnamed lift", o = lift.get(k) || { n: 0, t: 0, w: 0 }; o.n++; o.t += q.dur; o.w += q.queue; lift.set(k, o); }
  return title(clock(s.start) + " to " + clock(s.end)) + (x.areaName ? `<div class="now">${esc(x.areaName)}</div>` : "") + nums(s)
    + (x.d.D.n > 1 ? `<button class="go" data-a="replay">See it in 3D</button>` : "") + (x.named ? "" : `<div class="note">${U.st.online ? "No lifts are known around here." : "Lifts and restaurants get their names as soon as the phone is online."}</div>`)
    + dayRecords(x) + "<h2>Speed</h2>" + chart(x, "ch") + `<h2>Where the time went</h2><div class="box">${split(s)}</div>`
    + (lift.size ? `<h2>Lifts</h2>` + [...lift].sort((a, b) => b[1].n - a[1].n).map(([k, o]) => `<div class="row"><div><b>${esc(k)}</b><small>${o.n === 1 ? "1 ride" : o.n + " rides"}${o.w >= 45 ? ", waited " + mins(o.w) : ""}</small></div><div class="n">${mins(o.t)}</div></div>`).join("") : "")
    + `<h2>The day</h2>` + (segRows(x).join("") || `<div class="note">No runs or lifts were found in this recording.</div>`) + "<h2 hidden></h2>" + (api.dayExport ? act1("Export this day", 'data-a="dayout"', false, "One file with the track. It shows where you were and when") : "")
    + (U.sure ? act1("Keep it", 'data-a="no"') + act1("Delete for good", 'data-a="delday"', true) : act1("Delete this day", 'data-a="sure"', true));
}
// ---------- Map ----------
let map = null, play = null, opened = false, drawn = null;
/** all of the Alps, as large as they fit on the screen */
const alps = () => ({ lat: 46, lon: 10.6, dist: 1270000 / Math.max(.4, Math.min(1.4, map.cam.aspect || 1)), az: 0, tilt: 70 });
function need3d() {
  if (map) return map;
  try { map = new Map3D($("#gl"), $("#labels"), {
    light, index: groundIndex, tile: groundOf, land: landOf, areas: skiAreas, pieces: async (n) => { const g = await pieces(n); if (!g) throw new Error("Failed"); return g; },
    onTap: (t) => { if (U.day) return; if (t && t.area) return goArea(t.area); if (t && t.tour) return Places.open(t.tour); if (U.route && U.route.pick && t && t.at) return pickSpot(spot(t)); if (t && t.slope) return openSlope(t.slope, t.at); U.sel = t; paintCard(); }, onMove: () => paintCard(),
  }); flat(pf("flat") === "1"); Places.ready(map); } catch { $("#mapCard").innerHTML = "<div><h3>No 3D here</h3><p>This phone's Android System WebView can't draw 3D. Update it in the Play Store.</p></div>"; }
  return map;
}
/** the 2D map (painted like a slope map, from above) or the 3D one; chosen in the sheet of what the map shows (places.js) */
function flat(on) { map.setFlat(on); }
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
// what the map knows of Europe's lifts (lifts.json, tools/ski-lifts.js): loaded when the first lift is tapped
let liftFacts = null;
const hourOf = (m) => (m / 60 | 0) + ":" + String(Math.round(m % 60)).padStart(2, "0");
// what the ski areas report today (live.js): read when a lift or slope is opened, at most once an hour
const reports = { at: 0, list: null, lifts: new Map() };
const report = (name) => fetch("/net/live/" + name).then((r) => { if (!r.ok) throw 0; return r.json(); });
async function areasNow() { if (!reports.list || Date.now() - reports.at > 36e5) { const o = await report("index"); reports.list = o.resorts || []; reports.at = Date.now(); reports.lifts.clear(); } return reports.list; }
/** the same lift in the lists of the ski areas around it */
async function liftNow(l, at) {
  const near = Live.near(await areasNow(), at, 20).filter((r) => r.details).slice(0, 4), get = (r) => { const k = r.country + "_" + r.id; if (!reports.lifts.has(k)) reports.lifts.set(k, report(k).catch(() => { reports.lifts.delete(k); return null; })); return reports.lifts.get(k); };
  return Live.lift((await Promise.all(near.map(get))).filter(Boolean), l, new Date());
}
function liftCard(l, n, t) {
  if (!t.asked) { t.asked = true; liftNow(l, t.at).then((r) => { t.now = r; if (r && U.sel === t) paintCard(); }, () => {}); }
  const now1 = t.now;
  if (!liftFacts) { liftFacts = {}; fetch("lifts.json").then((r) => r.json()).then((o) => { liftFacts = o; if (U.sel && U.sel.lift) paintCard(); }).catch(() => {}); }
  const f = liftFacts[l.id], d = new Date(), now = d.getHours() * 60 + d.getMinutes(), known = f && f[2] && Conditions.hours(f[2], d), u = Conditions.usual(l.type, d), row = (a, b) => `<dt>${a}</dt><dd>${b}</dd>`, s = Conditions.ride(l, f); let open = "", guess = false;
  if (known) open = known.open.length ? known.open.map((x) => hourOf(x[0]) + " to " + hourOf(x[1])).join(", ") + (known.open.some((x) => now >= x[0] && now < x[1]) ? "" : ", closed now") : "Closed today"; else if (f && f[2]) open = esc(f[2]); else if (u) { guess = true; open = "usually about " + hourOf(u[0]) + " to " + hourOf(u[1]) + (now < u[0] - 15 || now > u[1] + 15 ? ", probably closed now" : ""); } else { guess = true; open = "usually closed at this time of year"; }
  const q = (now1 && !now1.open) || (known && !known.open.length) ? null : Conditions.wait(l, f, d, known && known.open), mine = n.filter((x) => x.queue > 0 || x.queue === 0), own = mine.length ? mine.reduce((a, x) => a + x.queue, 0) / mine.length : null;
  return `<div class="facts"><dl>${now1 ? row("Reported", (now1.open ? "<b>Open</b>" : "<b>Closed</b>") + ", read " + now1.when) : ""}${row(now1 ? "Hours" : "Open today", now1 ? open.replace(/, (probably )?closed now$/, "") : open)}${q ? row("Waiting now", q.to < 2 ? "probably none" : "probably " + (q.from ? q.from + " to " + q.to : "up to " + q.to) + " min") : ""}${own != null ? row("You waited today", own < 45 ? "hardly at all" : "about " + mins(Math.round(own / 60) * 60)) : ""}${s ? row("Ride", "about " + mins(Math.round(s / 30) * 30)) : ""}${f && f[0] ? row("Carries", f[0].toLocaleString("en") + " people an hour") : ""}${f && f[3] ? row("Seats", ["", "with a weather cover", "heated", "heated, with a weather cover"][f[3]]) : ""}</dl></div><div class="src">${guess ? "The hours are those usual for such lifts this month; the map has none for this one. " : "The hours are from the map, not from the operator. "}${q ? "The waiting time is estimated from the day, the hour and how many people the lift carries, not measured: there is no free source of real waiting times for the Alps. " : ""}© OpenStreetMap contributors${now1 ? `. Open or closed is the ski area's own report${now1.url ? " (" + esc(now1.url) + ")" : ""}, by <a href="https://liftradar.eu/" target="_blank" rel="noopener">LiftRadar (liftradar.eu)</a>, CC BY 4.0` : ""}</div>`;
}
function paintCard() {
  if (U.view !== "map" || !map) return; const c = $("#mapCard"), here = !U.day && middle(), al = pack("alps"); { const b = $("#areaBtn"), a = b.children[1], n = b.children[2], t = U.day ? "Back to the day" : "Slopes, huts, lifts", w = here ? place1(here[0]) : ""; b.classList.toggle("day", !!U.day); if (a.textContent !== t) a.textContent = t; if (n.textContent !== w) n.textContent = w; }
  $("#mapSide").hidden = !map.index;
  if (!map.index) {
    const h = al.busy ? `<h3>Getting the Alps</h3><p>${al.progress} % of ${MB.alps} MB</p><div class="bar"><i style="width:${al.progress}%"></i></div>` : U.st.online ? "<h3>Opening the map</h3>" : "<h3>No map yet</h3><p>The Alps download by themselves as soon as the phone is on Wi-Fi. After that the map works without reception.</p>";
    if (U.card !== h) { U.card = h; card(h, "wait"); } return;
  }
  if (U.card) { U.card = ""; c.innerHTML = ""; }
  if (U.day && U.day.d) return paintReplay();
  if (U.lit && U.lit !== U.sel) { U.lit = null; map.mark(null); if (!U.route) map.setRoute(null); }
  if (!U.sel && U.route) return paintRoute(); U.cardRoute = ""; if (U.sel && U.sel.slope) return slopeCard(U.sel); if (U.sel && U.sel.park) return parkCard(U.sel);
  const t = U.sel || (map.lost() ? { lost: true, note: U.st.online ? "This mountain couldn't be loaded. Trying again." : "This mountain isn't on the phone and there is no internet. Download \"All other mountains of Europe\" in the settings to have it everywhere." } : null); if (!t) { Morph.drop("card"); if (c.firstChild) c.innerHTML = ""; return; } if (t.note) return card(`<div class="hd"><div><p>${esc(t.note)}</p></div>${t.lost ? "" : `<button class="ic" data-a="unsel" aria-label="Close">${IC.x}</button>`}</div>`, "note");
  const x = U.live && U.live.d, n = x ? x.segs.filter((s) => s.id === (t.lift || t.place).id) : [], sumT = n.reduce((q, s) => q + s.dur, 0), w = (l) => l.filter(Boolean).join(", ");
  card(`<div class="hd"><div><h3>${esc((t.lift || t.place).name || KINDS[(t.lift || {}).type] || "Lift")}</h3><p>${t.lift ? w([KINDS[t.lift.type], t.lift.seats && t.lift.seats + " seats", txt(far(t.lift.len)), t.lift.rise > 5 && txt(high(t.lift.rise)) + " up"]) : Places.kind(t.place)}${n.length ? `<br>Today: ${t.lift ? (n.length === 1 ? "1 ride" : n.length + " rides") + ", " : ""}${mins(sumT)}` : ""}</p></div><button class="ic" data-a="unsel" aria-label="Close">${IC.x}</button></div>${t.place ? Places.facts(t.place, map.ground(...t.at), (m) => txt(high(m))) : liftCard(t.lift, n, t)}<button class="go" data-a="rto">${t.place && t.place.kind === "tour" ? "Route to its start" : "Route here"}</button><button class="link" data-a="rfrom">Start a route here</button>`, "spot" + (t.lift || t.place).id);
}
// ---------- a tapped slope: its side view, how steep it is, where it begins and leads to (slope.js) ----------
const LEVEL = { novice: "Beginner", easy: "Easy", intermediate: "Medium", advanced: "Difficult", expert: "Very difficult", extreme: "Very difficult", freeride: "Ski route" };
const slopeName = (r) => { const q = Ways.slope(r.name, r.ref, r.diff); return q.name || (q.no ? "Slope " + q.no : (LEVEL[r.diff] || "") + (r.diff === "freeride" ? "" : r.diff ? " slope" : "Slope")); };
/** the ground's heights under some points, as fine as there are any: (x, y) -> metres, undefined where nothing is known */
async function heights(P, pts) {
  const L = Ground.LV[2], got = new Map(), need = new Map(); for (const p of pts) { const q = P.ll(p[0], p[1]), i = Math.floor(q[0] / L.a), j = Math.floor(q[1] / L.b); if (need.size < 24) need.set(i + "_" + j, [i, j]); }
  await Promise.all([...need].map(async ([k, [i, j]]) => { try { got.set(k, await fine(i, j).p); } catch {} }));
  return (x, y) => { const q = P.ll(x, y), u = q[1] / L.b, v = q[0] / L.a, i = Math.floor(v), j = Math.floor(u), t = got.get(i + "_" + j); return t ? Ground.sample(t, u - j, i + 1 - v) : map ? map.ground(q[0], q[1]) : undefined; };
}
// Fine heights for one slope: Mapterhorn's terrain tiles (the countries' own laser surveys where they are open), a point about every 3 m.
// Loaded only for the slope that is open; the phone keeps them. Without internet the coarser heights on the phone are used.
const FZ = 14, FN = 512, tileAt = (la, lo) => { const k = 2 ** FZ * FN, r = la * Math.PI / 180; return [(lo + 180) / 360 * k, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * k]; }, fineTiles = new Map();
function fineTile(k) {
  if (!fineTiles.has(k)) { const p = (async () => { const r = await fetch("/net/fine/" + FZ + "_" + k); if (!r.ok) throw 0; const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), c = document.createElement("canvas"); c.width = c.height = FN; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(b, 0, 0); const d = g.getImageData(0, 0, FN, FN).data, h = new Float32Array(FN * FN); for (let i = 0; i < h.length; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768; return h; })(); p.catch(() => fineTiles.delete(k)); fineTiles.set(k, p); if (fineTiles.size > 24) fineTiles.delete(fineTiles.keys().next().value); }
  return fineTiles.get(k);
}
/** (x, y) -> metres along a line, or null: not all of it could be loaded */
async function fineHeights(P, line, s) {
  const need = new Set(), L = s[s.length - 1]; for (let m = 0; m < L + 10; m += 10) { const q = P.ll(...Area.along(line, s, Math.min(m, L))), t = tileAt(q[0], q[1]); for (const a of [-1, 1]) for (const b of [-1, 1]) need.add(Math.floor((t[0] + a) / FN) + "_" + Math.floor((t[1] + b) / FN)); } if (need.size > 20) return null;
  const got = new Map(); try { await Promise.all([...need].map(async (k) => got.set(k, await fineTile(k)))); } catch { return null; }
  const g = (x, y) => { const i = Math.floor(x / FN), j = Math.floor(y / FN), t = got.get(i + "_" + j); return t ? t[(y - j * FN) * FN + (x - i * FN)] : NaN; };
  return (x, y) => { const q = P.ll(x, y), t = tileAt(q[0], q[1]), X = t[0] - .5, Y = t[1] - .5, i = Math.floor(X), j = Math.floor(Y), a = X - i, b = Y - j, h = (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; return h > -500 && h < 5000 ? h : undefined; };
}
/** the snow on it, estimated from the weather of the last week (Open-Meteo); only its middle is sent, to about a kilometre */
async function snowOf(t) {
  const m = t.P.ll(...Area.along(t.w.line, t.w.s, t.w.len / 2)), e = t.p ? Math.round((t.p.h[0] + t.p.h[t.p.n]) / 200) * 100 : Math.round((map.ground(...m) || 1500) / 100) * 100;
  const r = await fetch("/net/snow?at=" + m[0].toFixed(2) + "," + m[1].toFixed(2) + "&high=" + e); if (!r.ok) throw 0; const h = (await r.json()).hourly, d = new Date(), z = (n) => String(n).padStart(2, "0"), i = h.time.indexOf(d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + "T" + z(d.getHours()) + ":00"); return Conditions.snow(h, i, { faces: Slope.faces(t.w.line) });
}
async function openSlope(r, spotted) {
  const t = U.sel = { slope: r, at: spotted || r.g[0], busy: true }; paintCard();
  try {
    const m = .025, box = [r.b[0] - m, r.b[1] - m * 1.5, r.b[2] + m, r.b[3] + m * 1.5], list = await pieces(Area.pieceNames(...box)); if (!list) throw 0;
    const o = Area.within(list, box), P = Area.proj((r.b[0] + r.b[2]) / 2, (r.b[1] + r.b[3]) / 2);
    // only an outline was tapped: the slope drawn as a line inside it knows more
    if (r.area) { const l = Slope.inside(r, o.runs, P); if (!l) { t.busy = false; if (U.sel === t) paintCard(); return; } if (U.sel === t) return void openSlope(l, spotted); return; }
    const ends = o.runs.filter((q) => !q.area).flatMap((q) => [q.g[0], q.g[q.g.length - 1]]).concat(r.g).map((g) => P.xy(g[0], g[1]));
    let h = await heights(P, ends), w = Slope.whole(r, o.runs, P, h); h = await heights(P, w.line); w = Slope.whole(r, o.runs, P, h);
    t.w = w; t.P = P; const fh = await fineHeights(P, w.line, w.s); t.p = fh && Slope.profile(w.line, w.s, fh, Slope.FINE); t.fine = !!t.p; if (!t.p) t.p = Slope.profile(w.line, w.s, h); t.links = Slope.links(w, o, P, h); t.top = P.ll(...w.line[0]); t.race = w.runs.some(Area.race);
  } catch { t.failed = true; }
  t.busy = false; if (t.w) Promise.all([snowOf(t).then((s) => { t.snow = s; }, () => {}), areasNow().then((l) => { t.told = Live.snow(l, t.at, new Date()); }, () => {})]).then(() => { t.asked = true; if (U.sel === t) paintCard(); }); if (U.sel !== t) return; if (t.w && map && !U.route) { const l = t.w.line.map((p) => [...t.P.ll(p[0], p[1]), "run"]); U.lit = t; map.setRoute(l); paintCard(); return map.frameRoute(l, $("#mapCard").offsetHeight / map.H); } paintCard();
}
const VW = 330, VH = 104, VD = 64, PC = (d) => Math.round(Slope.pct(d)) + " %", BAND = ["easy", "intermediate", "advanced"], bandCol = (i) => (i === 2 ? "var(--fg)" : Map3D.runColour(BAND[i], light));
/** the side view, and under it the steepness along the way */
function slopeView(t) {
  const p = t.p, span = Math.max(60, p.top - p.low), X = (i) => (i / p.n * VW).toFixed(1), Y = (h) => (6 + (p.top - h) / span * (VH - 12)).toFixed(1), most = Math.max(30, Math.ceil(Slope.pct(Math.max(...p.deg)) / 10) * 10), Z = (d) => (VD - Math.max(0, Slope.pct(d)) / most * VD).toFixed(1), path = (l, f) => l.map((v, i) => (i ? "L" : "M") + X(i) + "," + f(v)).join("");
  const hill = path(p.h, Y), deg = path(p.deg, Z), a = Math.max(0, p.steep.at - p.over / 2) / p.len * VW, b = Math.min(p.len, p.steep.at + p.over / 2) / p.len * VW, col = Map3D.runColour(t.slope.diff, light), dark = /^(advanced|expert|extreme)$/.test(t.slope.diff);
  // the steepness, coloured like the slope it would be there
  const col3 = ["", "", ""]; for (let i = 0; i < p.n;) { const k = Slope.band((p.deg[i] + p.deg[i + 1]) / 2); let j = i + 1; while (j < p.n && Slope.band((p.deg[j] + p.deg[j + 1]) / 2) === k) j++; let d = "M" + X(i) + "," + VD; for (let q = i; q <= j; q++) d += "L" + X(q) + "," + Z(p.deg[q]); col3[k] += d + "L" + X(j) + "," + VD + "Z"; i = j; }
  const lines = [25, 40].filter((v) => v < most).map((v) => `<path class="grid" d="M0,${(VD - v / most * VD).toFixed(1)}H${VW}" vector-effect="non-scaling-stroke"/>`).join("");
  return `<div class="side" id="sl"><div class="lab"><span>Side view</span><span>${txt(high(p.h[0]))} to ${txt(high(p.h[p.n]))}</span></div><svg viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="none" style="height:${VH}px" role="img" aria-label="Side view from ${txt(high(p.h[0]))} down to ${txt(high(p.h[p.n]))}"><path class="hill" d="${hill}L${VW},${VH}L0,${VH}Z"/><path class="edge" d="${hill}" style="stroke:${dark || !col ? "var(--fg)" : col}" vector-effect="non-scaling-stroke"/></svg>
    <div class="lab"><span>Steepness</span><span>at most ${PC(p.steep.deg)}</span></div><svg viewBox="0 0 ${VW} ${VD}" preserveAspectRatio="none" style="height:${VD}px" role="img" aria-label="Steepness along the way, at most ${Math.round(Slope.pct(p.steep.deg))} percent over ${p.over} metres"><rect class="most" x="${a.toFixed(1)}" width="${Math.max(2, b - a).toFixed(1)}" y="0" height="${VD}"/>${col3.map((d, i) => (d ? `<path class="band" d="${d}" style="fill:${bandCol(i)}"/>` : "")).join("")}${lines}<path class="deg" d="${deg}" vector-effect="non-scaling-stroke"/></svg>
    <div class="ax"><span>Top</span><span>lines at 25 and 40 %</span><span>${txt(far(p.len))}</span></div></div>`;
}
const KM = (m) => (m < 950 && !U.mph ? Math.round(m / 10) * 10 + " m" : txt(far(m)));
function linkRow(q, k, i) {
  let s = q.kind === "slope" ? LEVEL[q.diff] || "Slope" : q.kind === "lift" ? KINDS[q.type] || "Lift" : q.kind === "village" ? "Village, " + KM(q.m) + " away" : FOOD[q.food] || "Restaurant";
  const name = q.kind === "slope" ? slopeName(q) : q.kind === "lift" ? q.name || KINDS[q.type] || "Lift" : q.name, no = q.kind === "slope" ? Ways.slope(q.name, q.ref, q.diff).no : "";
  if (name === s || name === s + " slope") s = "";        // without a name it is called what it is, once
  const more = k !== "way" ? "" : ", after " + KM(q.m) + (q.here === "top" ? ", ends here" : q.here === "foot" ? ", starts here" : q.here === "off" ? ", turns off" : q.here === "joins" ? ", joins" : ""), in_ = `${q.kind === "slope" ? sign({ names: [no], diff: q.diff }) : `<span class="k">${q.kind === "lift" ? IC.lift : IC.pin}</span>`}<div>${esc(name)}${s + more ? `<small>${esc(s ? s + more : more.replace(/^, a/, "A"))}</small>` : ""}</div>`;
  return q.kind === "slope" ? `<button class="row" data-sl="${k}${i}">${in_}${ON}</button>` : `<div class="row">${in_}</div>`;
}
function steepFacts(t, row) {
  const p = t.p, m = Slope.parts(p), both = (d) => PC(d) + " (" + Math.round(d) + "°)", i = Math.round(p.steep.at / p.step);
  return row("Steepest " + p.over + " m", both(p.steep.deg) + "<br><small>after " + KM(p.steep.at) + ", at " + txt(high(p.h[i])) + "</small>") + row("On average", both(p.mean))
    + ["Up to 25 %", "25 to 40 %", "Over 40 %"].map((n, k) => (m[k] >= 10 ? row(`<i class="d" style="background:${bandCol(k)}"></i>${n}`, KM(m[k])) : "")).join("");
}
function snowFacts(t) {
  const s = t.snow, m = t.told, told = m ? `<h4>Snow reported by ${esc(m.name)}</h4><p>${[m.top != null ? `<b>${m.top} cm</b> at the top` : "", m.valley != null ? `<b>${m.valley} cm</b> at the bottom` : "", m.fresh > 0 ? m.fresh + " cm new" : ""].filter(Boolean).join(", ")}, read ${m.when}.</p>` : ""; if (!s) return t.asked ? told : "<h4>Snow now</h4><p>Looking at the weather of the last days</p>";
  return told + `<h4>${m ? "How it probably feels here" : "Snow now, estimated"}</h4><p><b>${s.name}.</b> ${s.why}${s.later ? ` Probably ${s.later.name.toLowerCase()} from ${s.later.at}.` : ""}</p><p>${[s.temp + " °C", m && m.fresh != null ? "" : s.fresh > 0 ? s.fresh + " cm new in 24 hours" : "no new snow in 24 hours", s.depth != null && !m ? "about " + s.depth + " cm of natural snow" : ""].filter(Boolean).join(", ")}</p>`;
}
function slopeCard(t) {
  const r = t.slope, q = Ways.slope(r.name, r.ref, r.diff), all = U.live && U.live.d && U.live.d.slopes || [], n = all.filter((s) => !s.off && (s.no || s.name) && (s.no && q.no ? s.no === q.no : s.name && s.name === q.name)).length;
  const key = [t.busy, !!t.w, t.failed, n, U.mph, t.more, t.asked, !!t.snow, !!t.told, light].join(); if (t.key !== key) {
    t.key = key; const p = t.p, list = (k, h) => { const l = t.links[k], some = k === "way" && !t.more ? l.slice(0, 5) : l.slice(0, 14); return l.length ? `<h4>${h}</h4>${some.map((x) => linkRow(x, k, l.indexOf(x))).join("")}${some.length < l.length && !t.more ? `<button class="link left" data-sl="more">Show ${l.length - some.length} more</button>` : ""}` : ""; }, row = (a, b) => `<dt>${a}</dt><dd>${b}</dd>`;
    t.html = `<div class="hd">${sign({ names: [q.no], diff: r.diff })}<div><h3>${esc(slopeName(r))}</h3><p>${[LEVEL[r.diff] || "Slope", t.race || Area.race(r) ? "race track" : "", t.w ? txt(far(t.w.len)) : "", p ? txt(high(Math.max(0, p.drop))) + " down" : ""].filter(Boolean).join(", ")}${n ? "<br>Today: " + (n === 1 ? "once" : n + " times") : ""}</p></div><button class="ic" data-a="unsel" aria-label="Close">${IC.x}</button></div>`
      + (t.busy ? "<p>Working out its side view</p>" : t.failed ? "<p>The map around this slope couldn't be loaded.</p>" : r.area ? "<p>The map only has this slope's outline, so there is no side view of it.</p>" : "")
      + (t.w ? (p ? slopeView(t) + `<div class="facts"><dl>${steepFacts(t, row)}${row("Leads towards the", Slope.faces(t.w.line))}${p.up > 25 ? row("Uphill on the way", "about " + txt(high(Math.round(p.up / 5) * 5))) : ""}</dl></div>` : "<p>The mountain's heights aren't here yet, so there is no side view.</p>") + snowFacts(t) + list("from", "Where it begins") + list("way", "On the way") + list("to", "Where it leads") : "")
      + `<button class="go" data-a="rto">Route to its start</button><button class="link" data-a="rfrom">Start a route here</button>${t.w ? `<div class="src">${t.fine ? "Steepness worked out every 10 m from fine heights, over 30 m. A sign at the slope may use a shorter piece." : "The fine heights aren't here (no internet), so this uses a point about every 25 m: short steep pieces look gentler than they are."}${t.snow ? " The snow is estimated from the weather at this height and the way the slope faces; grooming and artificial snow aren't known." : ""}${t.race ? " Known as a race track by its name." : ""} Whether it is open isn't known. © OpenStreetMap contributors${t.fine ? ', heights <a href="https://mapterhorn.com/attribution" target="_blank" rel="noopener">© Mapterhorn</a>' : ""}${t.snow ? ', weather <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a>' : ""}${t.told ? `, snow depth${t.told.url ? " from " + esc(t.told.url) : ""} by <a href="https://liftradar.eu/" target="_blank" rel="noopener">LiftRadar (liftradar.eu)</a>, CC BY 4.0` : ""}</div>` : ""}`;
  }
  card(t.html, "slope" + r.key); const el = $("#sl"); if (el) touchSide(el, t);
}
/** a finger on the side view: height and steepness there, and a dot on the map */
function touchSide(el, t) {
  el._t = t; if (el._on) return; el._on = true; let tip = null, ln = null;
  const show = (e) => {
    const t = el._t, r = el.querySelector("svg").getBoundingClientRect(), b = el.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), q = Slope.at(t.p, f), o = r.left - b.left, g = t.P.ll(...Area.along(t.w.line, t.w.s, f * t.w.len));
    if (!tip) { tip = document.createElement("div"); tip.className = "tip"; ln = document.createElement("div"); ln.className = "ln"; tip._own = ln._own = true; el.append(ln, tip); }
    tip.textContent = `${KM(q.m)} · ${txt(high(q.h))} · ${PC(q.deg)} (${Math.round(q.deg)}°)`; const w = tip.offsetWidth / 2; tip.style.left = o + Math.max(w, Math.min(r.width - w, f * r.width)) + "px"; ln.style.left = o + f * r.width + "px"; if (map) map.mark(g[0], g[1]);
  };
  const hide = () => { if (tip) { tip.remove(); ln.remove(); tip = ln = null; } if (map) map.mark(null); };
  el.onpointerdown = show; el.onpointermove = (e) => { if (e.pointerType === "mouse" || e.buttons) show(e); }; el.onpointerup = (e) => { if (e.pointerType !== "mouse") hide(); }; el.onpointerleave = el.onpointercancel = hide;
}
function parkCard(t) {
  const k = t.park, P = Area.proj(k.g[0][0], k.g[0][1]), l = k.g.map((g) => P.xy(g[0], g[1])), s = Area.cum(l); let size = s[s.length - 1]; if (k.area) { size = 0; for (const a of l) for (const b of l) size = Math.max(size, Math.hypot(a[0] - b[0], a[1] - b[1])); }
  const h = map.ground(...t.at); card(`<div class="hd"><div><h3>${esc(k.name || "Snow park")}</h3><p>${k.name ? "Snow park, about" : "About"} ${KM(size)} long${h ? ", at " + txt(high(Math.round(h / 10) * 10)) : ""}</p></div><button class="ic" data-a="unsel" aria-label="Close">${IC.x}</button></div><button class="go" data-a="rto">Route here</button><button class="link" data-a="rfrom">Start a route here</button><div class="src">What is built in it and whether it is open isn't known. © OpenStreetMap contributors</div>`, "park" + k.id);
}
// the replay: the whole day in about a minute, pauses shortened
function paintReplay() {
  const c = $("#mapCard"), D = U.day.d.D; if (c.querySelector("#scrub")) return; Morph.drop("card");
  c.innerHTML = `<div><div class="hd"><div><h3 id="rpT"></h3><p id="rpS"></p></div></div><div id="rpF" class="fix" hidden></div><div class="play"><button class="ic" id="rpB" data-a="play" aria-label="Play">${IC.play}</button><input id="scrub" type="range" min="0" max="${D.n - 1}" value="${D.n - 1}" aria-label="Time of day"></div></div>`;
  $("#scrub").oninput = (e) => { stopPlay(); seek(+e.target.value); }; const p = U.seek; U.seek = null; seek(p == null ? D.n - 1 : p); if (p != null) map.go(Object.assign({ dist: 2600, tilt: 50 }, at(p)));
}
const at = (i) => { const D = U.day.d.D, p = D.P.ll(D.x[i], D.y[i]); return { lat: p[0], lon: p[1] }; };
/** the slope at a moment of a run */
const slopeAt = (x, t) => { const q = x.d.slopes.find((q) => t >= q.from && t <= q.to); return q ? Ways.title(q, x.named) : "Skiing"; };
function seek(i) {
  const { D, segs } = U.day.d, s = segs.find((q) => i >= q.a && i <= q.b), end = i >= D.n - 1; i = Math.min(D.n - 1, i | 0); U.pos = i;
  $("#scrub").value = i; map.until(end ? null : i); const q = at(i); map.setMe(end ? null : q.lat, q.lon);
  $("#rpT").textContent = end ? date(U.day.id) : s ? (s.type === "run" ? slopeAt(U.day, D.t[i]) : segName(s)) : "On the way";
  $("#rpS").textContent = end ? `${U.day.d.stats.runs} ${U.day.d.stats.runs === 1 ? "run" : "runs"} · ${txt(high(U.day.d.stats.drop))} · top ${kmh(U.day.d.stats.max)} ${su()}` : `${clock(D.t[i])} · ${kmh(D.v[i])} ${su()} · ${txt(high(D.h[i]))}`;
  // any run or ride can be corrected here, also one the app was sure of
  const f = $("#rpF"), on = !end && !play && s && api.correct && (s.type === "run" || s.type === "car"), k = on ? segs.indexOf(s) + s.type : ""; f.hidden = !on; if (f.dataset.k !== k) { f.dataset.k = k; f.innerHTML = on ? `<button class="link left" data-fix="${s.type === "run" ? "c" : "s"}" data-i="${segs.indexOf(s)}">${s.type === "run" ? "This was a car, bus or train" : "This was skiing"}</button>` : ""; }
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
const spot = (t) => (t.slope || t.park ? { lat: (t.top || t.at)[0], lon: (t.top || t.at)[1], name: t.slope ? slopeName(t.slope) : t.park.name || "Snow park" } : t.lift ? { lat: t.at[0], lon: t.at[1], name: t.lift.name || KINDS[t.lift.type] || "Lift", lift: t.lift.id } : { lat: t.at[0], lon: t.at[1], name: t.place.name || FOOD[t.place.kind] || "Restaurant" });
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
/** which way to turn where a step begins, from the way before and after it: "left", "right" or "" (straight on, or unclear) */
function turnAt(line, i) {
  const go = (d, want) => { let m = 0, k = i; while (line[k + d] && m < want) { m += Math.hypot(line[k + d][0] - line[k][0], line[k + d][1] - line[k][1]); k += d; } return m >= 15 ? [(line[k][0] - line[i][0]) * d, (line[k][1] - line[i][1]) * d] : null; };
  const a = line[i] && go(-1, 40), b = line[i] && go(1, 50); if (!a || !b) return ""; const w = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) * 57.2958; return Math.abs(w) < 35 || Math.abs(w) > 150 ? "" : w > 0 ? "left" : "right";
}
/** the same step when it begins, after it was announced: short, "Left here, slope 12." */
function nowStep(t, side) {
  const n = t.kind === "lift" ? t.name || "the " + (KINDS[t.type] || "lift").toLowerCase() : t.kind === "run" ? (/^\d+[a-z]?$/i.test(t.name || t.ref || "") ? "slope " + (t.name || t.ref) : t.name || t.ref || "the " + ((COLOUR[t.diff] || "") + " slope").trim()) : ""; if (!n) return "";
  return t.kind === "lift" ? "Here's " + n + "." : side ? side[0].toUpperCase() + side.slice(1) + " here, " + n + "." : "This is " + n + ".";
}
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
  api.navStart(JSON.stringify({ to: r.to ? r.to.name : "your goal", secs: s.secs, pts: s.line.map((p) => r.P.ll(p[0], p[1]).map((v) => +v.toFixed(6))), steps: s.steps.map((t, k) => { const i = Math.max(0, t.i0 || 0), side = k && t.kind === "run" ? turnAt(s.line, i) : "", m = t.kind === "lift" ? Math.round(t.secs / 60) : 0, say = sayStep(t, r.level); return { at: i, say: (side ? "Go " + side + " and t" + say.slice(1) : say) + (m > 2 ? " It's about " + m + " minutes up." : ""), now: nowStep(t, side) }; }) }));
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
  if (r.pick) h += `<p style="margin-top:10px">Tap the lift or restaurant to go ${r.pick === "from" ? "from" : "to"} on the map.</p>${r.pick === "from" && myPlace() ? '<button class="link" data-a="rme">From where I am</button>' : ""}`;
  else {
    h += seg(LEVELS.map((l, i) => [i === r.level, `data-lv="${i}"`, `<i class="d ${l[0]}"></i>${l[1]}`]));
    const tabs = [r.res && ["ski", "Skis " + mins(r.res.secs)], r.car && ["car", (r.leg ? "Skis + car " : "Car ") + mins(r.car.secs)], r.bus && r.bus.length && ["bus", (r.leg ? "Skis + bus " : "Bus ") + mins(r.bus[0].secs)]].filter(Boolean);
    if (tabs.length > 1) h += seg(tabs.map(([k, t]) => [r.show === k, `data-show="${k}"`, t]));
    if (r.busy) h += '<p style="margin-top:10px">Finding the way</p>';
    else if (r.show === "ski" && r.res) {
      const s = r.res, hd = harder(s), nv = U.nav && U.nav.on;
      h += `<p style="margin-top:10px"><b>${mins(s.secs)}</b>, ${txt(far(s.len))} on slopes and lifts${hd ? ` · <span class="warn">${esc(hd)}, no easier way</span>` : ""}</p>`;
      if (api.navStart) h += nv ? `<div class="note" style="margin-top:8px">${esc(U.nav.said || "Guiding you by voice")}</div><button class="link" data-a="navstop">Stop the voice</button>` : '<button class="go" data-a="navgo">Guide me by voice</button>';
      h += `<div class="steps">${rows(s.steps)}</div>`;
    } else if (r.show === "car" && r.car) {
      const L = r.leg; h += `<p style="margin-top:10px"><b>${mins(r.car.secs)}</b>, ${txt(far(r.car.len))} by car, without traffic${L ? needs(L.lv) : ""}</p>`;
      if (L) h += `<div class="steps">${L.skiA ? rows(L.skiA.steps) : ""}<div><span>Car to ${esc(L.y.self ? r.to.name : L.y.name)}</span><small>${mins(r.car.drive)}</small></div>${L.skiB ? `<div><span>Park, to the lift</span><small>${mins(PARK)}</small></div>` + rows(L.skiB.steps) : ""}</div>`;
    } else if (r.show === "bus" && r.bus && r.bus.length) { const L = r.leg; h += (L && L.skiA ? `<p style="margin-top:10px">On skis to ${esc(L.x.name)}, ${mins(L.skiA.secs)}${needs(L.lv)}</p>` : "") + busRows(r) + (L && L.skiB ? `<p style="margin-top:6px">Then from ${esc(L.y.name)} on skis and lifts, ${mins(L.skiB.secs)}:</p><div class="steps">${rows(L.skiB.steps)}</div>` : ""); }
    else h += `<p style="margin-top:10px">${r.none ? (r.g ? "Slopes and lifts don't connect these." : "Too far apart for slopes and lifts.") : ""} ${U.st.online ? (r.wait ? "Asking for car and bus routes." : r.car === false && r.bus === false ? "No car or bus route found." : "") : "Car and bus routes need the internet."}</p>`;
    if (r.car || (r.bus && r.bus.length)) h += `<div class="src">Car: FOSSGIS routing on © OpenStreetMap. Bus and train: Transitous (<a href="https://transitous.org/sources/">sources</a>). Only the places where the car or bus starts and ends are sent.</div>`;
  }
  if (U.cardRoute !== h || !c.firstChild) { U.cardRoute = h; card(h, "route"); }
}
function noRoute() { U.route = null; U.cardRoute = ""; if (map) map.setRoute(null); paintCard(); }
// ---------- sheets ----------
/** a sheet or the map's card follows the finger at its upper edge; far or fast enough it closes, else it goes back */
let pull = null;
document.addEventListener("touchstart", (e) => {
  const t = e.touches[0], c = e.target.closest("#mapCard > div"), hd = e.target.closest("#sheet header"); pull = null; if (e.touches.length > 1 || e.target.closest("button, input, a")) return;
  const el = hd ? $("#sheet > div") : c && c.scrollTop <= 0 && t.clientY < c.getBoundingClientRect().top + 60 && !U.day && (U.sel || U.route) ? c : null; if (el) pull = { el, y: t.clientY, at: performance.now(), by: 0, sheet: !!hd };
}, { passive: true });
document.addEventListener("touchmove", (e) => { if (!pull) return; pull.by = Math.max(0, e.touches[0].clientY - pull.y); if (pull.by && e.cancelable) e.preventDefault(); pull.el.classList.remove("back"); pull.el.style.transform = pull.by ? `translateY(${pull.by}px)` : ""; }, { passive: false });
for (const n of ["touchend", "touchcancel"]) document.addEventListener(n, () => {
  const p = pull; pull = null; if (!p || !p.by) return; p.el.classList.add("back"); const shut = n === "touchend" && (p.by > 110 || p.by > 24 && p.by / (performance.now() - p.at) > .5);
  if (!shut) { p.el.style.transform = ""; return; } p.el.style.transform = "translateY(100%)"; setTimeout(() => { if (!p.el.isConnected) return; if (p.sheet) act("close"); else { p.el.remove(); U.cardRoute = ""; if (U.sel) { U.sel = null; if (map) map.setTour(null); paintCard(); } else noRoute(); } }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200);
});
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
  sheet(`${top("Search")}<form class="find"><input id="q" placeholder="Slopes, huts, lifts, ski areas" autocomplete="off" enterkeyhint="search"><button>Search</button></form><div id="hits">${hitsHtml()}</div>
  <h2 hidden></h2>${act1("Go to where I am", 'data-a="here"')}<div class="gh">Colours on the map</div><div class="key"><span><i class="d" style="background:${Map3D.colour("", light)}"></i>Lifts</span>${[["novice", "Beginner"], ["easy", "Easy"], ["intermediate", "Medium"], ["advanced", "Difficult"], ["freeride", "Ski routes"], ["park", "Snow parks"]].map(([k, n]) => `<span><i class="d" style="background:${Map3D.runColour(k, light)}${k === "advanced" && !light ? ";box-shadow:0 0 0 1.5px #eee" : ""}"></i>${n}</span>`).join("")}</div><div class="gh">Maps on this phone</div>${packsHtml()}
  <div class="foot">Lifts, slopes and restaurants © OpenStreetMap contributors (ODbL), lifts and slopes through OpenSkiMap. Terrain: Terrain Tiles on AWS, from open survey data. Forests, lakes and glaciers © ESA WorldCover project 2021, contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium (CC BY 4.0). Short facts: Wikidata (CC0). Houses of the Alps: OpenStreetMap through Geofabrik. Single trees, terraces and windows are drawn in to look right, not surveyed. Searching something that isn't on this map asks OpenStreetMap's search for it; recordings stay on this phone.</div>`);
  $("#sheet form").onsubmit = async (e) => { e.preventDefault(); const q = $("#q").value.trim(); if (!q) return; $("#q").blur(); find(q); };
}
/** slopes, huts, lifts and sights by name or number, around the middle of the map (about 15 km), the nearest first */
async function findNear(q) {
  const w = map && map.index && map.where(); if (!w) return []; const m = .14, box = [w.lat - m, w.lon - m * 1.5, w.lat + m, w.lon + m * 1.5], list = await pieces(Area.pieceNames(...box)); if (!list) throw new Error("No data");
  const o = Area.within(list, box), P = Area.proj(w.lat, w.lon), out = [], n = plainName(q.replace(/^\s*(slope|piste|run|nr\.?|no\.?)\s+(?=\d)/i, "")), had = new Set(); if (!n) return [];
  const add = (name, ref, at, o) => { const a = plainName(name), r = plainName(ref); if (!at || !(name || ref)) return; const hit = r === n || a === n ? 0 : num(n) ? 9 : a.startsWith(n) || (" " + a).includes(" " + n) ? 1 : n.length > 3 && a.includes(n) ? 2 : 9; if (hit < 9) out.push(Object.assign({ hit, name: name || ref, at, m: Math.hypot(...P.xy(at[0], at[1])) }, o)); };
  for (const l of o.lifts) add(l.name, "", l.g[0], { lift: l, sub: KINDS[l.type] || "Lift" });
  for (const r of o.runs) add(r.name, r.ref, r.g[r.g.length >> 1], { slope: r, diff: r.diff, no: num(r.ref) ? r.ref : num(r.name) ? r.name : "", sub: "Slope" });
  for (const k of o.parks) add(k.name || "Snow park", "", k.g[0], { park: k, sub: "Snow park" });
  for (const p of o.places) add(p.name, "", p.g[0], { place: p, sub: Places.kind(p) }); for (const s of o.sights) add(s.name, "", [s.lat, s.lon], { place: Object.assign({ sight: true }, s), sub: Places.kind(s) });
  return out.sort((a, b) => a.hit - b.hit || a.m - b.m).filter((h) => { const k = h.name + "/" + h.sub + "/" + (h.no || ""); return !had.has(k) && had.add(k); }).slice(0, 12);
}
const plainName = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, " ").trim();
/** flies to something found and opens its page */
function openNear(h) {
  if (h.lift) { const P = Area.proj(h.at[0], h.at[1]), l = Area.lift(h.lift, h.lift.g.map((p) => P.xy(p[0], p[1])), [], null); U.sel = { lift: l || Object.assign({ len: 0 }, h.lift), at: h.at }; }
  else if (h.slope) { map.go({ lat: h.at[0], lon: h.at[1], dist: 2600, tilt: 48 }); return void openSlope(h.slope, h.at); } else U.sel = h.park ? { park: h.park, at: h.at } : { place: h.place, at: h.at }; map.go({ lat: h.at[0], lon: h.at[1], dist: 2600, tilt: 48 }); paintCard();
}
/** ski areas from our own list first; places (villages) after them, for a ski area without a name */
async function find(q) {
  const f = U.found = { wait: true, near: [], ski: [], places: [] }, show = () => { const b = $("#hits"); if (b && U.found === f) Morph.lay(b, hitsHtml()); }; let bad = 0; show();
  await Promise.all([
    (async () => { try { f.near = await findNear(q); } catch {} show(); })(),
    (async () => { try { f.ski = Area.search(await skiAreas(), q); } catch { bad++; } show(); })(),
  ]);
  // only what isn't on the phone's own map is asked of OpenStreetMap's search
  if (!f.near.length && !f.ski.length) try { const r = await fetch("net/search?q=" + encodeURIComponent(q)); if (!r.ok) throw 0; f.places = (await r.json()).slice(0, 4); } catch { bad++; }
  // streets and villages far from any lift are no help next to real ski areas
  if (skiList) f.places = f.places.filter((x) => skiList.some((a) => a[5].some((p) => Math.abs(p[0] / 100 - x.lat) < .14 && Math.hypot(...Area.proj(+x.lat, +x.lon).xy(p[0] / 100, p[1] / 100)) < 15000)));
  f.wait = false; f.bad = bad > 1 && !f.near.length; show();
}
const nearRow = (h, i) => `<button class="row" data-near="${i}">${h.slope ? sign({ names: [h.no], diff: h.diff }) : `<span class="k">${h.lift ? IC.lift : IC.pin}</span>`}<div><b>${esc(h.slope ? piste(h.name) : h.name)}</b><small>${esc(h.sub)}, ${dist(h.m)} away</small></div>${ON}</button>`;
const skiRow = (a, i) => `<button class="row" data-ski="${i}"><div><b>${esc(a[0])}</b><small>${esc([a[2], a[1], a[4] + (a[4] === 1 ? " lift" : " lifts")].filter(Boolean).join(", "))}</small></div>${ON}</button>`;
const hitsHtml = () => { const f = U.found; if (!f) return ""; if (f.bad) return '<div class="note bad">No answer. Check the connection.</div>'; const some = f.near.length || f.ski.length, none = !some && !f.places.length;
  return (f.near.length ? "<h2>On this part of the map</h2>" + f.near.map(nearRow).join("") : "") + (f.ski.length ? "<h2>Ski areas</h2>" + f.ski.map(skiRow).join("") : "") + (f.wait ? (some ? "" : '<div class="note">Searching</div>') : none ? '<div class="note">Nothing found. Slopes, huts and lifts are searched on the part of the map you look at.</div>' : "") + (f.places.length && !f.wait ? "<h2>The lifts near a place</h2>" : "") + (f.wait ? [] : f.places).map((x, i) => `<button class="row" data-hit="${i}"><div><b>${esc(x.name || x.display_name)}</b><small>${esc(x.display_name)}</small></div>${ON}</button>`).join(""); };
// ---------- breaks, and a day that finishes by itself ----------
const pf = (k) => api.pref(k) || "", still = () => pf("still") || "240", hours = (m) => (m < 60 ? m + " min" : m / 60 + (+m === 60 ? " hour" : " hours"));
const autoText = () => [pf("at") && "at " + pf("at"), pf("leave") !== "0" && "when you leave the ski area", pf("battery") === "1" && "at 10 % battery", "after " + hours(still()) + " without moving"].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase());
function breakSheet() {
  U.sheet = "break";
  sheet(`${top("Take a break")}<h2 hidden></h2>${[[0, "Until I go on"], [15, "15 minutes"], [30, "30 minutes"], [60, "1 hour"]].map(([m, t]) => act1(t, `data-break="${m}"`)).join("")}<div class="note">Measuring stops and saves battery. It goes on by itself after the time you choose, or as soon as you are 250 m away.</div>`);
}
/** starting by itself (Auto.kt): the "auto" setting is "08:30-16:30", or "off:" and the times it had */
const startTimes = () => (/(\d\d:\d\d)-(\d\d:\d\d)$/.exec(pf("auto")) || [0, "08:00", "17:00"]).slice(1), startOn = () => pf("auto") === "" || /^\d\d:\d\d-\d\d:\d\d$/.test(pf("auto"));
const startText = () => startOn() ? "Near a lift or slope between " + startTimes().join(" and ") : "Off";
function startSheet() {
  U.sheet = "starts"; const [a, b] = startTimes(), on = startOn(), st = ask("auto") || {};
  sheet(`${top("Start by itself")}<h2 hidden></h2>${line("Start by itself", "As soon as you are near a lift or a slope", sw(on, 'data-start="on"', 'data-start="off"', "Start by itself"))}
  <div class="row"><div>From</div><input class="time" id="stA" type="time" value="${esc(a)}" aria-label="From"></div>
  <div class="row"><div>Until</div><input class="time" id="stB" type="time" value="${esc(b)}" aria-label="Until"></div>
  ${on && !st.background ? line("Location all the time", "Android lets Moonbase Ski start only with the location allowed \"all the time\"", '<button class="sm" data-a="allowauto">Allow</button>') : ""}
  ${st.note ? `<div class="note">${esc(st.note)}</div>` : ""}
  <div class="foot">Between these times the phone looks where it is every 2 minutes near the slopes and every 10 minutes away from them (so the battery lasts), with the map that is on the phone, and at once when another app asks for the position. Near the slopes a quiet notification shows for some seconds while it looks. Within about 60 m of a lift or a slope the recording can begin, with a short tune. A car on the road beside a slope shouldn't start it: the phone looks at some seconds of the way first. Standing near a lift starts it at the second look, a minute later. Telling a car from skiing stays a guess. If it was wrong, change it in the day's list.<br><br>After you left the ski area it keeps looking. On the next lift or slope today, there or in another area, the day goes on as a new part. The way in between doesn't count. If you finish the day yourself, it waits until you have been 1 km away from all lifts and slopes. After a finish at a set time or with a low battery it doesn't start again that day.</div>`);
  const t = () => { const x = $("#stA").value, y = $("#stB").value; if (/^\d\d:\d\d$/.test(x) && /^\d\d:\d\d$/.test(y) && x < y) { api.setPref("auto", (startOn() ? "" : "off:") + x + "-" + y); startSheet(); paint(); } };
  $("#stA").onchange = t; $("#stB").onchange = t;
}
function autoSheet() {
  U.sheet = "auto";
  sheet(`${top("Finish by itself")}<h2 hidden></h2><div class="row"><div>At a time<small>When the lifts close, for example</small></div>${pf("at") ? `<button class="sm" ${set("at", "")}>Off</button>` : ""}<input class="time" id="atT" type="time" value="${esc(pf("at"))}" aria-label="Time"></div>
  ${line("When I leave the ski area", "8 minutes after you left its lifts and slopes, by bus or car too. What came after doesn't count. On the next lift or slope the day goes on, if it may start by itself", sw(pf("leave") !== "0", set("leave", "1"), set("leave", "0"), "When I leave the ski area"))}
  ${line("When the battery is low", "At 10 %, so the phone lasts until you are home", sw(pf("battery") === "1", set("battery", "1"), set("battery", "0"), "When the battery is low"))}
  <div class="row col"><div>Without moving for<small>A long lunch is fine: a break you take with the button never ends the day before 4 hours</small></div>${seg([["60", "1 h"], ["120", "2 h"], ["240", "4 h"]].map(([v, t]) => [still() === v, set("still", v), t]))}</div>`);
  $("#atT").onchange = (e) => { if (/^\d\d:\d\d$/.test(e.target.value)) { api.setPref("at", e.target.value); autoSheet(); paint(); } };
}
function setSheet() {
  U.sheet = "set"; const up = (U.st.update || {}), taps = ["wood", "soft", "0"].includes(pf("taps")) ? pf("taps") : "click";
  sheet(`${top("Settings")}<h2 hidden></h2>${window.Guides ? open(Guides.name, Guides.about, 'data-a="guides"') : ""}<div class="gh">Recording</div>${api.auto ? open("Start by itself", esc(startText()), 'data-a="starts"') : ""}${open("Finish by itself", esc(autoText()), 'data-a="auto"')}${api.front ? open("When I take out the phone", esc(frontText()), 'data-a="front"') : ""}${api.motion ? open("Help improve detection", esc(improveText()), 'data-a="improve"') : ""}
  <div class="gh">Sounds and voice</div>${line("Sounds", "A short tune when the day begins, and one for a new top speed on the next lift or stop", sw(pf("sounds") !== "0", set("sounds", "1"), set("sounds", "0"), "Sounds"))}
  <div class="row col"><div>New top speed</div>${seg([[pf("tone") !== "fanfare", set("tone", ""), "Message tone"], [pf("tone") === "fanfare", set("tone", "fanfare"), "Fanfare"]])}</div>
  <div class="row col"><div>Button sounds<small>Tap one to hear it</small></div>${seg([["click", "Click"], ["wood", "Wood"], ["soft", "Soft"], ["0", "Off"]].map(([k, n]) => [taps === k, set("taps", k), n]))}</div>
  ${api.hear ? `<div class="row col"><div>Listen<small>Plays one now, also with the sounds off</small></div><div class="chips">${HEAR}</div></div>` : ""}${api.voices ? open("Voice", "Choose who guides you", 'data-a="voice"') : ""}
  <div class="gh">Units and tools</div><div class="row col"><div>Units</div>${seg([[!U.mph, 'data-a="metric"', "km/h, m"], [U.mph, 'data-a="imperial"', "mph, ft"]])}</div>
  ${open("Ski areas", "Search one and fly there", 'data-a="areas"')}${api.nfc ? open("Ski passes", "Hold one to the phone to read it", 'data-a="passes"') : ""}${api.testCheck ? open("Test", "The sounds, the voice, starting and finishing by itself, every Moonbase Shortcuts trigger", 'data-a="tests"') : ""}
  <div class="gh">Maps on this phone</div>${packsHtml()}<div class="gh">Your days</div>${backupHtml()}
  <div class="gh">Moonbase Ski</div>${line("Version " + esc(U.st.version || ""), esc(up.note || (up.latest ? "Version " + up.latest + " is ready" : up.checked ? "Up to date" : "Moonbase Ski updates itself after you confirm")), `<button class="sm" data-a="${up.latest ? "update" : "check"}">${up.latest ? "Update" : "Check"}</button>`)}
  <div class="foot">GPS speed is usually right to within 1 or 2 km/h in the open, less so between rocks and trees. Map data © OpenStreetMap contributors (ODbL). Terrain: Terrain Tiles on AWS. Forests: © ESA WorldCover project 2021 (CC BY 4.0).</div>`);
}
const HEAR = '<button class="sm" data-hear="start">Start</button><button class="sm" data-hear="message">Message</button><button class="sm" data-hear="fanfare">Fanfare</button>';
/** the motion sensors' own readings, kept on the phone when somebody switches it on, and only exported by hand (Motion.kt) */
const size = (b) => (b < 1e6 ? Math.max(1, Math.round(b / 1e3)) + " kB" : Math.round(b / 1e6) + " MB");
const improveText = () => { const m = ask("motion") || {}; return (m.on ? "On" : "Off") + (m.bytes ? ", " + size(m.bytes) + " kept on this phone" : ""); };
function improveSheet() {
  U.sheet = "improve"; const m = ask("motion") || {};
  sheet(`${top("Help improve detection")}<h2 hidden></h2>
  ${m.accel ? line("Keep the motion signal", "From the next recording on, about 4 MB an hour and a little more battery", sw(m.on, set("improve", "1"), set("improve", "0"), "Keep the motion signal")) : '<div class="note">This phone has no motion sensor. Everything works from the positions alone.</div>'}
  ${m.accel && !m.gyro ? '<div class="note">This phone has no gyroscope, so turns can\'t be counted.</div>' : ""}
  ${m.full ? '<div class="note bad">There is no more room for it: 300 MB are kept, or the phone is nearly full. Export and delete it first.</div>' : ""}
  ${m.bytes ? "<h2 hidden></h2>" + act1("Export", 'data-a="motionout"', false, `${m.days === 1 ? "1 day" : m.days + " days"}, ${size(m.bytes)}. You choose where the file goes${m.note ? ". " + esc(m.note) : ""}`) + act1(U.delA === "motion" ? "Delete it for good?" : "Delete", 'data-a="motiondrop"', true, "Only the motion signal. Your days stay") : ""}
  <div class="foot">The car and bus detection always runs while a day is recorded, also with this off. Today shows what it thinks. This switch only keeps the sensors' readings, to make it better.</div>
  <div class="foot">Telling skis from a car, and counting turns, was only tried with made-up signals. The real ones of a ski day show what has to change. They stay on this phone, also out of the backup, until you export or delete them. The exported file also has the tracks of those days, so it shows where you were and when. Give it only to someone who may know that.</div>`);
}
/** the page over the lock screen (Front.kt): what it needs, what is missing, and trying it out */
const NEEDS = { notes: ["Notifications", "Android opens the page with a notification, and they are off for Moonbase Ski"], channel: ["Its own notification", "\"When you take out the phone\" is off or set to silent. Set it to default or high"], full: ["Full screen notifications", "Android 14 and newer ask you for that"] };
const frontText = () => { const f = ask("front") || {}; return !f.on ? "Off" : f.missing ? "Doesn't work yet: " + NEEDS[f.missing][0].toLowerCase() + " missing" : f.last && f.last.ok === false ? "Didn't open the last time. Look here" : "Your day comes up over the lock screen while recording"; };
/** some makers have switches of their own that no app can read */
const MAKER = { xiaomi: "Xiaomi, Redmi and Poco: under App settings > Other permissions allow \"Show on Lock screen\" and \"Display pop-up windows while running in the background\"", oppo: "Oppo, Realme and OnePlus: under App settings allow \"Display on lock screen\"", vivo: "Vivo: under App settings > Permissions allow \"Display on Lock screen\" and \"Display pop-up window\"", huawei: "Huawei and Honor: under App launch set Moonbase Ski to manual and allow everything" };
Object.assign(MAKER, { redmi: MAKER.xiaomi, poco: MAKER.xiaomi, realme: MAKER.oppo, oneplus: MAKER.oppo, honor: MAKER.huawei });
function frontSheet() {
  U.sheet = "front"; const f = ask("front") || {}, l = f.last, allow = (k, t = "Allow") => `<button class="sm" data-front="${k}">${t}</button>`;
  const bad = f.on ? ["notes", "channel", "full"].filter((k) => !f[k]) : [];
  sheet(`${top("When I take out the phone")}<h2 hidden></h2>${line("Show my day", "While recording, over the lock screen, until you tap it away. Glucose too, for anyone who sees the phone", sw(f.on, set("front", "1"), set("front", "0"), "Show my day"))}
  ${bad.map((k) => line(NEEDS[k][0], esc(NEEDS[k][1]), allow(k))).join("")}
  ${f.on && !bad.length ? `<div class="note">Android allows everything the page needs.</div>` : ""}
  ${f.on && !f.secure ? line("Screen lock", "The phone has no PIN, pattern or password. Without a lock screen there may be nothing to show the page on", allow("lock", "Open")) : ""}
  ${f.on && f.dnd ? `<div class="note">Do not disturb is on. It can hold the page back.</div>` : ""}
  <h2 hidden></h2>${act1(f.testing ? "Waiting for the screen" : "Try it", 'data-a="fronttry"', false, f.testing ? "Now lock the phone, wait a few seconds and switch the screen on" : "Press this, lock the phone, wait a few seconds and switch the screen on. Don't unlock it")}${act1("See how it looks", 'data-a="fronttest"')}
  ${l ? `<div class="note ${l.ok === false ? "bad" : ""}">${l.test ? "Test" : "Last time"}, ${esc(when(l.at / 1000))}: ${esc(l.what)}.</div>` : ""}
  ${f.on && !f.over ? line("Second way", "If everything above is allowed and it still doesn't open: let Moonbase Ski show over other apps. It uses that only for this page", allow("over")) : f.over ? `<div class="note">The second way (show over other apps) is allowed.</div>` : ""}
  ${MAKER[f.maker] ? line("This phone's own switches", esc(MAKER[f.maker]), allow("app", "Open")) : ""}
  <div class="foot">When the page can't open, the recording's notification shows your day on the lock screen instead. The page comes when the screen goes on, so not while the phone only shows its always-on display, and not when a finger or your face unlocks it at once.</div>`);
}
/** the English voices of the phone, the best first (Nav.kt); a press speaks a sentence with it */
const LAND = { GB: "British", US: "American", AU: "Australian", IN: "Indian", IE: "Irish", CA: "Canadian", NZ: "New Zealand", ZA: "South African", NG: "Nigerian" };
function voiceNames(l) { const n = {}; return l.map((v) => { const k = LAND[v.country] || "English"; n[k] = (n[k] || 0) + 1; return k + " " + n[k]; }); }
function voiceSheet() {
  U.sheet = "voice"; const o = U.voices = ask("voices") || {}, l = o.list || [], names = voiceNames(l), first = l[0], now = l.some((v) => v.id === o.now) ? o.now : first && first.id;
  sheet(`${top("Voice")}<div class="gh">Press one to hear it. The best ones are at the top.</div>
  ${!o.ready ? '<div class="note">Asking the phone for its voices</div>' : !l.length ? '<div class="note bad">This phone has no English voice yet. Get one in the voice settings.</div>' : l.map((v, i) => `<button class="row" data-voice="${esc(v.id)}" aria-pressed="${v.id === now}"><div>${esc(names[i])}${v.net ? "<small>Needs internet: the sentence goes to the maker of the voice, Google for example</small>" : ""}</div>${v.id === now ? TICK : ""}</button>`).join("")}
  <h2 hidden></h2>${act1("Get more voices", 'data-a="voiceset"')}<div class="foot">Opens Android's own voice settings. Under the settings of the speech engine you can install voices; the newer ones sound much more like a person.</div>`);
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
  sheet(`${top("Test")}<h2 hidden></h2><div class="row col"><div>Sounds<small>Also with the sounds off</small></div><div class="chips">${HEAR}</div></div>
  ${act1("Speak a sentence", 'data-a="tvoice"', false, "How the guide by voice sounds")}
  ${act1(c && !c.busy ? "Check again" : "Check starting and finishing", 'data-a="tcheck"', false, "Looks where you are now and checks what they need")}
  ${c ? `<div class="note">${checkLines(c).map(esc).join("<br>")}</div>` : ""}
  <div class="gh">Moonbase Shortcuts: ${sc ? "sends a made-up event, and the shortcuts waiting for it run now, whatever names, colours or numbers they ask for" : "it isn't on this phone"}</div>${sc ? TESTS.map(([k, t]) => act1(esc(t), `data-test="${k}"`)).join("") : ""}
  ${U.sent ? `<div class="note">${esc(U.sent)}</div>` : ""}`);
}
// ---------- ski passes (NFC, Pass.kt) ----------
/** U.pass: what the phone read last (until the sheet closes); U.nfc: none, off or on */
function passSheet() {
  U.sheet = "pass"; const p = U.pass, kept = Passes.list(pf("passes")), was = p && !p.error && Passes.find(pf("passes"), p.id), n = U.nfc;
  const hold = n === "none" ? `<div class="note">This phone has no NFC, so it can't read ski passes.</div>`
    : n === "off" ? line("NFC is off", "Turn it on to read a ski pass", '<button class="sm" data-a="nfcon">Turn on</button>')
    : `<div class="hold"><i><svg viewBox="0 0 24 34"><rect x="3" y="2" width="18" height="30" rx="3.5"/><path d="M10 28h4"/></svg></i><div><b>${p ? "Hold another one" : "Hold your ski pass to the back of the phone"}</b><small>Near the camera, still, for a second</small></div></div>`;
  const card = !p ? "" : p.error ? `<div class="note bad">${esc(p.error)}</div>`
    : `<div class="pcard"><b>${esc(was ? was.name : "Card read")}</b>${Passes.facts(p).map(([k, v]) => `<div><span>${esc(k)}</span><em>${esc(v)}</em></div>`).join("")}
      <p class="note">${esc(Passes.verdict(p))}</p>
      <form class="find" id="passF"><input id="passN" placeholder="Name, e.g. Ischgl season" maxlength="40" autocomplete="off" enterkeyhint="done" value="${esc(was ? was.name : "")}"><button>${was ? "Rename" : "Keep"}</button></form></div>`;
  sheet(`${top("Ski passes")}<h2 hidden></h2>${hold}${card}
  ${kept.length ? `<div class="gh">Kept</div>` + kept.map((x) => line(esc(x.name), `${esc(x.kind)}, ${esc(Passes.group(x.id))}${x.number ? ", " + esc(x.number) : ""}`, `<button class="sm bad" data-pdrop="${esc(x.id)}">${U.delP === x.id ? "Sure?" : "Delete"}</button>`)).join("") : ""}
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
  else if (a === "dayout") api.dayExport(U.day.id);
  else if (a === "delday") { api.deleteDay(U.day.id); if (U.live && U.live.id === U.day.id) U.live = null; U.day = null; Fx.say("Day deleted"); go("log"); }
  else if (a === "backup") { Fx.say("Saving a backup"); api.backup(); } else if (a === "restore") { api.restore(); }
  else if (a === "check") { api.checkUpdate(); setTimeout(() => { tick(); redo("set"); }, 2500); } else if (a === "update") { api.update(); setTimeout(tick, 500); }
}
document.addEventListener("click", (e) => {
  if (e.target.id === "sheet") return act("close"); const b = e.target.closest("button, [data-area]"); if (!b) return; const d = b.dataset; if (!d.hear && !d.voice && d.a !== "tvoice" && d.a !== "start" && d.set !== "taps") Fx.play(d.set || d.start ? (d.val === "0" || d.start === "off" ? "off" : "on") : "tap");
  if (d.v) { if (d.v !== "map" || !U.day) U.day = null; return go(d.v); }
  if (b.id === "areaBtn") { if (U.day) return go("log"); U.found = null; return areasSheet(); }
  if (d.flat) { if (map) { flat(d.flat === "1"); api.setPref("flat", d.flat); } return; }
  if (b.id === "homeBtn") { sheet(""); U.sheet = ""; if (U.day) map.frameTrack(); else if (map) { const w = map.where(), a = middle(), f = a && frameOf(a); if (f && (w.dist < f.dist * .7 || w.tilt > 75)) goArea(a); else map.go(w.lat > 43.2 && w.lat < 48.8 && w.lon > 4.8 && w.lon < 16.8 ? alps() : { dist: 400000, az: 0, tilt: 64 }); } return; }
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
  if (d.near) { const h = U.found.near[d.near]; sheet(""); U.sheet = ""; go("map"); return void (map && openNear(h)); }
  if (d.sl && U.sel && U.sel.slope) { const t = U.sel; if (d.sl === "more") { t.more = true; return paintCard(); } const m = /^([a-z]+)(\d+)$/.exec(d.sl), q = m && t.links && t.links[m[1]][m[2]]; if (q) (async () => { const b = t.slope.b, e = .03, l = await pieces(Area.pieceNames(b[0] - e, b[1] - e * 1.5, b[2] + e, b[3] + e * 1.5)), r = l && Area.within(l, [b[0] - e, b[1] - e * 1.5, b[2] + e, b[3] + e * 1.5]).runs.find((x) => x.key === q.key); if (r) { const g = r.g[r.g.length >> 1]; map.go({ lat: g[0], lon: g[1] }); openSlope(r, g); } })(); return; }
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
  if (U.view === "ski" && s.rec) { const v = $("#v"), d = $("#doing"), n = kmh(!s.brk && Date.now() / 1000 - s.t < 8 ? s.v || 0 : 0); if (v && v.textContent !== String(n)) v.textContent = n; if (d) Morph.calm("doing", () => d.isConnected && Morph.lay(d, doing())); const e = $("#det"), o = $("#detOn"); if (e && o) { const [on, t] = detect(), w = on ? "Active" : "Waiting"; if (e.textContent !== t) e.textContent = t; if (o.textContent !== w) o.textContent = w; } }
  if (wantHere && s.lat && s.t * 1000 > wantHere - 120000) { wantHere = 0; if (map && U.view === "map" && !U.day) { me(); toMe(6000); } } else if (wantHere && Date.now() - wantHere > 60000) wantHere = 0;
  if (s.rec) live(); if (U.view === "map") { if (!U.day) me(); paintCard(); }
}
/** Android's back button: true = the page used it */
window.back = () => { if (!$("#sheet").hidden) { if (U.sheet === "guide") { Guides.list(); return true; } act("close"); return true; } if (U.view === "map" && !U.day && U.route) { noRoute(); return true; } if (U.view === "map" && U.day) { const t = U.live === U.day; if (t) U.day = null; go(t ? "ski" : "log"); return true; } if (U.day) { act("back"); return true; } if (U.view !== "ski") { go("ski"); return true; } return false; };
document.addEventListener("visibilitychange", () => { if (document.hidden) keepView(); if (map) map.run(!document.hidden && U.view === "map"); if (!document.hidden) { tick(); live(true); } });
go("ski"); tick(); setInterval(tick, 1000);
window.skiUI = { U, map: () => map, go, sheet, paint: paintCard, top, sw, seg, act: act1, open, ON };
})();
