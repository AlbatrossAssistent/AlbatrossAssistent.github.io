"use strict";
// Moonbase Ski's screens. The app (MainActivity.kt) gives window.Ski: recording, files and the download proxy under net/. The
// recorder only writes positions; what they mean comes from analyze.js, the mountain from area.js, the picture from map3d.js.
(() => {
const $ = (s) => document.querySelector(s), esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const api = window.Ski, ask = (f, ...a) => { try { return JSON.parse(api[f](...a) || "null"); } catch { return null; } };
const light = new URLSearchParams(location.search).get("theme") === "light"; document.documentElement.classList.toggle("light", light);
const U = { view: "ski", st: ask("state") || {}, areas: ask("areas") || [], mph: api.pref("mph") === "1", live: null, day: null, dl: null, sel: null, sure: false, found: null };
const VER = 3;                                                                  // raise when analyze.js counts differently: the logbook's saved sums are redone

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
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>', x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>', play: '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M9 6v12M15 6v12"/></svg>', gear: '<svg viewBox="0 0 24 24"><path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.5"/><circle cx="8" cy="16" r="2.5"/></svg>',
};

// pistes often only have a number
const piste = (n) => (/^\d+[a-z]?$/i.test(n) ? "Piste " + n : n);

// ---------- ski areas on this phone ----------
const loaded = new Map();
async function area(id) {
  if (loaded.has(id)) return loaded.get(id);
  const p = (async () => {
    const [m, h] = await Promise.all([fetch(`area/${id}.json`).then((r) => { if (!r.ok) throw new Error("The map is missing"); return r.json(); }), fetch(`area/${id}.hgt`).then((r) => r.arrayBuffer())]);
    const grid = { w: m.grid.w, h: m.grid.h, step: m.grid.step, lo: m.grid.lo, hi: m.grid.hi, box: m.box, q: new Int16Array(h) };
    if (grid.q.length !== grid.w * grid.h) throw new Error("The map is damaged: delete and download it again");
    return { meta: m, grid, height: Area.sampler(grid) };
  })();
  loaded.set(id, p); p.catch(() => loaded.delete(id)); return p;
}
const covering = (lat, lon) => U.areas.filter((a) => Area.covers(a, lat, lon)).sort((a, b) => { const d = (m) => { const p = Area.proj(m.lat0, m.lon0).xy(lat, lon); return Math.hypot(p[0], p[1]); }; return d(a) - d(b); })[0] || null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function osm(q) {
  // OpenStreetMap's query servers are shared and often busy: try again before giving up
  let why = "";
  for (let i = 0; i < 5; i++) {
    if (i) await sleep(3000 * i);
    try {
      const r = await fetch("net/osm?try=" + i + "&data=" + encodeURIComponent(q)), t = await r.text();
      if (!r.ok) { why = r.status === 599 ? "No internet connection" : "The map server is busy"; continue; }
      const j = JSON.parse(t); if (j.remark && /error|timed out/i.test(j.remark)) { why = "The map server is busy"; continue; }
      return j;
    } catch { why = "The map server is busy"; }
  }
  throw new Error(why + ". Try again in a few minutes.");
}
/** our own copy of the lifts and pistes: null when it can't be reached (then OpenStreetMap is asked) */
async function pieces(names, newest) {
  try {
    const got = await Promise.all(names.map(async (n) => { const r = await fetch("net/piece/" + n + (newest ? "?fresh=1" : "")); if (r.ok) return r.json(); if (r.status === 404) return null; throw 0; }));
    if (got.some(Boolean)) return got.filter(Boolean);
    return (await fetch("net/piece/index")).ok ? [] : null;                      // no lifts there, or no copy
  } catch { return null; }
}
/** where no map is: the lifts and pistes around a place from the world's file on this phone (World.kt) */
let near = null; const world = () => U.st.world || {};
async function lite(lat, lon) {
  if (!world().at) return null;
  if (!near || near.at !== world().at || Math.hypot(...Area.proj(near.lat, near.lon).xy(lat, lon)) > 5000) { const got = await pieces(Area.pieceNames(lat, lon)); if (!got) return null; near = { lat, lon, at: world().at, m: Area.lite(got, lat, lon) }; }
  return near.m;
}
/** restaurants (and the surveyed pylons) follow when the map is already in use; tried again later when the server is busy */
let moreAt = 0, moreBusy = false;
async function moreOf() {
  const id = U.areas.map((a) => a).find((a) => a.more && (!U.st.lat || U.areas.length === 1 || Area.covers(a, U.st.lat, U.st.lon) || a.id === shown)); if (!id || moreBusy || !U.st.online || Date.now() - moreAt < 60000) return;
  moreBusy = true; moreAt = Date.now();
  try {
    const a = await area(id.id); await Area.more(a.meta, { osm });
    if (api.saveArea(a.meta.id, JSON.stringify(headOf(a.meta)), JSON.stringify(a.meta), "") !== "ok") throw 0;
    U.areas = ask("areas") || []; U.live = null; if (map && shown === a.meta.id) map.buildLabels(a.meta); live(true); if (U.day && U.day.area === a.meta.id && U.view === "log") openDay(U.day.id); paintCard();
  } catch { moreAt = Date.now() + 180000; }
  moreBusy = false;
}
const headOf = (m) => ({ id: m.id, name: m.name, lat0: m.lat0, lon0: m.lon0, box: m.box, at: m.at, more: !!m.more, lifts: m.lifts.length, runs: m.runs.length, places: m.places.length });
async function tile(z, x, y) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`net/terrain/${z}/${x}/${y}.png`); if (!r.ok) throw 0;
      const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), c = new OffscreenCanvas(256, 256).getContext("2d", { willReadFrequently: true });
      c.drawImage(b, 0, 0); b.close(); return c.getImageData(0, 0, 256, 256).data;
    } catch { if (i > 2) throw new Error("The mountain couldn't be downloaded. Check the connection."); await sleep(1200 * (i + 1)); }
  }
}
const b64 = (buf) => { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
/** o.id: the map to replace; o.region: a ski area of the list (all its lifts near here belong to the map) */
async function download(lat, lon, label, o = {}) {
  if (U.dl && !U.dl.err) return false;
  const R = o.region, nth = o.nth || "";
  U.dl = { text: "Finding the lifts", f: .02, label }; paintCard(); paint();
  try {
    const { meta, grid } = await Area.build(lat, lon, label, { osm, tile, pieces: (n) => pieces(n, o.fresh) }, (text, f) => { U.dl = { text: nth + text, f, label }; paintCard(); dlBar(); }, R && R[0]);
    // neighbouring maps of one region can share their oldest lift, which gives a map its id
    const there = (id) => { const a = U.areas.find((q) => q.id === id); return a && Math.hypot(...Area.proj(a.lat0, a.lon0).xy(meta.lat0, meta.lon0)) > 3000; };
    if (o.id) meta.id = o.id; else if (there(meta.id)) meta.id = meta.lifts.map((l) => "a" + l.id).find((id) => !there(id)) || meta.id;
    if (api.saveArea(meta.id, JSON.stringify(headOf(meta)), JSON.stringify(meta), b64(grid.q.buffer)) !== "ok") throw new Error("The map couldn't be saved. Is there space left on the phone?");
    loaded.delete(meta.id); U.areas = ask("areas") || []; U.dl = null; U.live = null; U.sel = null; api.setPref("area", meta.id); shown = ""; moreAt = 0;
    if (o.quiet !== true && U.view === "map") showArea(meta.id);
  } catch (e) { U.dl = { err: e.message || "The download failed", lat, lon, label, o, busy: !/No ski lifts/.test(e.message) }; }
  paintCard(); paint(); return !U.dl;
}
/** a whole ski region: one map, or several next to each other when it is wider than a map */
async function region(a, again) {
  const n = Area.parts(a), tried = []; let k = 0, first = "";                        // tried: a place just outside its own map isn't asked for twice
  for (let p = Area.nextPart(a, again ? U.areas : []); p && k < 30; p = Area.nextPart(a, U.areas.concat(tried))) {
    tried.push({ lat0: p[0], lon0: p[1], box: [-1500, -1500, 1500, 1500] }); k++;
    if (!await download(p[0], p[1], n > 1 && p[2] ? a[0] + " · " + p[2] : a[0], { region: a, quiet: k > 1, nth: n > 1 ? "Map " + k + " of about " + Math.max(n, k) + ": " : "" })) { if (U.dl) U.dl.region = a; return paintCard(); }
    if (!first) first = api.pref("area");
  }
  if (first) { api.setPref("area", first); U.pick = first; if (U.view === "map" && shown !== first) showArea(first); }
}
const dlBar = () => { const b = $("#view .bar i"); if (b && U.dl) { b.style.width = U.dl.f * 100 + "%"; $("#dlText").textContent = U.dl.text; } };
const dlHtml = () => (U.dl.err ? `<h3>No map yet</h3><p>${esc(U.dl.err)}</p><button class="go soft" data-a="again" style="margin-top:14px">Try again</button>` : `<h3>${esc(U.dl.label || "This ski area")}</h3><p id="dlText">${esc(U.dl.text)}</p><div class="bar"><i style="width:${U.dl.f * 100}%"></i></div>`);

/** all lifts and pistes of the world, kept on the phone */
function worldHtml() {
  const w = world(), d = w.at && new Date(w.at + "T12:00").toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
  return `<div class="row" id="world"><div>All lifts and pistes of the world<small>${esc(w.note ? w.note + (w.at ? ". The copy on this phone stays." : "") : (w.at ? `On this phone, from ${d} · ${(w.bytes / 1e6).toFixed(0)} MB` : "Names and search without reception. Comes by itself over Wi-Fi, about 8 MB"))}</small></div><button class="sm" data-a="world">${w.busy ? w.progress + " %" : w.at ? "Renew" : "Download"}</button></div>`;
}

// ---------- the copy of everything in the phone's Documents folder (Backup.kt) ----------
const fresh = () => !U.areas.length && !(ask("days") || []).length; U.fresh = fresh();
const when = (t) => { const d = new Date(t * 1000); return (d.toDateString() === new Date().toDateString() ? "today" : d.toLocaleDateString("en", { day: "numeric", month: "short" })) + " at " + clock(t); };
function backupHtml() {
  const b = U.st.backup || {};
  return (b.can ? `<div class="row"><div>Backup<small>${b.at ? `Saved ${esc(when(b.at))} in<br>${esc(b.file)}` : "Made by itself after your first day or map"}</small></div><button class="sm" data-a="backup">Save now</button></div>` : "")
    + `<div class="row"><div>Restore<small>${esc(b.note || "Brings back days and maps from a backup file")}</small></div><button class="sm" data-a="restore">Choose file</button></div>`;
}

// ---------- recorded days ----------
/** reads a day's file (only the new part of it while recording) and works it out with the map it belongs to */
async function readDay(id, old) {
  const from = old && old.id === id ? old.size : 0, r = await fetch(`day/${id}?from=${from}`); if (!r.ok) throw new Error("This day can't be read");
  const raw = new Uint8Array(await r.arrayBuffer()); let end = raw.lastIndexOf(10) + 1;                                  // only whole lines
  const fixes = An(new TextDecoder().decode(raw.subarray(0, end))), all = from ? old.fixes.concat(fixes.filter((f) => !old.fixes.length || f.t > old.fixes[old.fixes.length - 1].t)) : fixes;
  if (from && !end) return old;
  all.marks = (from ? old.fixes.marks || [] : []).concat(fixes.marks || []);
  const mid = all[all.length >> 1], last = all[all.length - 1], a = all.length ? covering(last.lat, last.lon) || covering(mid.lat, mid.lon) : null, m = a ? await area(a.id).catch(() => null) : null;
  const w = !m && all.length ? await lite(last.lat, last.lon) || await lite(mid.lat, mid.lon) : null;
  return Object.assign({ id, size: from + end, fixes: all, area: a && m ? a.id : "", areaName: a && m ? a.name : w ? w.name : "", lite: !!w }, { d: Analyze.day(all, m ? m.meta : w, m && m.height) });
}
const An = (t) => Analyze.parse(t);
function sum(x) { const s = x.d.stats; return { ver: VER, size: x.size, area: x.area, name: x.areaName, max: s.max, drop: s.drop, far: s.far, runs: s.runs, lifts: s.lifts, start: s.start, end: s.end, top: s.top, food: s.time.food, lift: s.time.lift, run: s.time.run }; }
let busyLive = false, liveAt = 0, liveGap = 4000;
async function live(force) {
  if (!U.st.id || busyLive || document.hidden || (!force && Date.now() - liveAt < liveGap)) return; busyLive = true; liveAt = Date.now();
  try { U.live = await readDay(U.st.id, U.live && (!U.live.area || U.areas.some((a) => a.id === U.live.area)) ? U.live : null); } catch {} busyLive = false; liveGap = Math.max(4000, (Date.now() - liveAt) * 15); paint(); if (U.view === "map" && !U.day) track();
}

// ---------- pieces ----------
function segRow(s, i) {
  const t = `<div class="n">${short(s.dur)}<small>${clock(s.t0)}</small></div>`, w = (a) => a.filter(Boolean).join(" · ");
  if (s.type === "run") return `<button class="row" data-seg="${i}"><span class="k run">${IC.run}</span><div><b>Run ${s.no}</b><small>${s.names.length ? `<i class="d ${esc(s.diff)}"></i>${esc(s.names.map(piste).join(", "))}<br>` : ""}${w([txt(far(s.far)), txt(high(s.drop)) + " down", "top " + kmh(s.max) + " " + su()])}</small></div>${t}</button>`;
  if (s.type === "lift") return `<button class="row" data-seg="${i}"><span class="k lift">${IC.lift}</span><div><b>${esc(s.name || KINDS[s.kind] || "Lift")}</b><small>${w([s.name && KINDS[s.kind], txt(high(Math.abs(s.rise))) + (s.down ? " down" : " up"), s.queue >= 45 && "waited " + mins(s.queue)])}</small></div>${t}</button>`;
  if (s.type === "food") return `<button class="row" data-seg="${i}"><span class="k food">${IC.food}</span><div><b>${esc(s.name)}</b><small>${w([FOOD[s.kind] || "Restaurant", clock(s.t0) + " to " + clock(s.t1)])}</small></div>${t}</button>`;
  return `<button class="row" data-seg="${i}"><span class="k rest">${IC.rest}</span><div><b>Break</b><small>${clock(s.t0)} to ${clock(s.t1)}</small></div>${t}</button>`;
}
/** the speed over the whole day: the fastest moment of every slice; a strip below says what was going on */
function chart(x, id) {
  const { D, segs } = x.d, N = 260, W = 520, H = 112, t0 = D.t[0], t1 = D.t[D.n - 1]; if (!(t1 - t0 > 60)) return "";
  const b = new Float32Array(N); for (let i = 0; i < D.n; i++) { const k = Math.min(N - 1, (D.t[i] - t0) / (t1 - t0) * N | 0); if (D.v[i] > b[k]) b[k] = D.v[i]; }
  const unit = U.mph ? 2.23694 : 3.6, top = Math.max(20, Math.ceil(Math.max(...b) * unit / 20) * 20), px = (t) => (t - t0) / (t1 - t0) * W, py = (v) => H - v * unit / top * H;
  let p = ""; b.forEach((v, i) => { p += (i ? "L" : "M") + (i / (N - 1) * W).toFixed(1) + "," + py(v).toFixed(1); });
  const col = { run: "var(--blue)", lift: "var(--grey)", food: "var(--amber)", rest: "var(--faint)" };
  x.bins = b; x.t0 = t0; x.t1 = t1;
  return `<div class="chart" id="${id}"><svg viewBox="0 0 ${W} 150" preserveAspectRatio="none" role="img" aria-label="Speed over the day, top ${kmh(x.d.stats.max)} ${su()}">
    ${[0, .5, 1].map((f) => `<line x1="0" x2="${W}" y1="${H * f}" y2="${H * f}" style="stroke:var(--line);stroke-width:1" vector-effect="non-scaling-stroke"/>`).join("")}
    <path d="${p}L${W},${H}L0,${H}Z" style="fill:var(--blue);opacity:.12;stroke:none"/><path d="${p}" style="stroke:var(--blue);stroke-width:2" vector-effect="non-scaling-stroke"/>
    ${segs.map((s) => `<rect x="${px(s.t0).toFixed(1)}" y="${H + 8}" width="${Math.max(1, px(s.t1) - px(s.t0) - 1).toFixed(1)}" height="6" rx="1.5" style="fill:${col[s.type]};stroke:none"/>`).join("")}</svg>
    <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:-14px"><span>${clock(t0)}</span><span>${clock(t1)}</span></div><div style="position:absolute;right:0;top:-17px;font-size:11px;color:var(--muted)">${top} ${su()}</div></div>`;
}
function touchChart(el, x) {
  const svg = el.querySelector("svg"); let tip = null, ln = null;
  const show = (e) => {
    const r = svg.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), t = x.t0 + f * (x.t1 - x.t0), v = x.bins[Math.min(x.bins.length - 1, f * x.bins.length | 0)], s = x.d.segs.find((q) => t >= q.t0 && t <= q.t1);
    if (!tip) { tip = document.createElement("div"); tip.className = "tip"; ln = document.createElement("div"); ln.style.cssText = "position:absolute;top:0;height:112px;width:1px;background:var(--muted);pointer-events:none"; el.append(ln, tip); }
    tip.textContent = `${clock(t)} · ${kmh(v)} ${su()}${s ? " · " + (s.type === "run" ? "Run " + s.no : s.type === "lift" ? s.name || "Lift" : s.type === "food" ? s.name : "Break") : ""}`; const w = tip.offsetWidth / 2; tip.style.left = Math.max(w, Math.min(r.width - w, f * r.width)) + "px"; ln.style.left = f * r.width + "px";
  };
  const hide = () => { if (tip) { tip.remove(); ln.remove(); tip = ln = null; } };
  el.onpointerdown = show; el.onpointermove = (e) => { if (e.pointerType === "mouse" || e.buttons) show(e); }; el.onpointerleave = el.onpointercancel = hide;
}
function split(st) {
  const T = st.time, total = st.end - st.start, rows = [["Skiing", T.run, "--blue"], ["On lifts", T.lift, "--grey"], ["Restaurants", T.food, "--amber"], ["Other", Math.max(0, total - T.run - T.lift - T.food), "--faint"]];
  return `<div class="split">${rows.filter((r) => r[1] > 0).map((r) => `<i style="flex:${r[1].toFixed(0)};background:var(${r[2]})"></i>`).join("")}</div><div class="leg">${rows.map((r) => `<div><i style="background:var(${r[2]})"></i>${r[0]}<b>${r[1] < 1 ? "0 min" : mins(r[1])}</b></div>`).join("")}</div>`;
}
const nums = (s) => `<div class="nums"><div><b>${kmh(s.max)}<i>${su()}</i></b>Top speed</div><div><b>${nu(high(s.drop))}</b>Vertical</div><div><b>${nu(far(s.far))}</b>Distance</div><div><b>${s.runs}</b>Runs</div><div><b>${s.lifts}</b>Lifts</div><div><b>${s.top ? nu(high(s.top)) : "0"}</b>Highest point</div></div>`;

// ---------- Ski: recording ----------
function doing() {
  const s = U.st; if (!s.rec) return ""; if (s.brk) return `<em>Break</em> · ${short(Date.now() / 1000 - s.brk.since)} · ${s.brk.until ? "goes on at " + clock(s.brk.until) : "goes on when you ski off"}`; if (!s.gps) return "Location is off. Turn it on in Android's quick settings.";
  if (!s.t || Date.now() / 1000 - s.t > 20) return "Waiting for GPS";
  const n = U.live ? Analyze.now(U.live.d) : { type: "still" }, b = (t) => `<em>${esc(t)}</em>`;
  if (n.type === "lift") return `On ${b(n.seg.name || "a lift")} · ${short(n.dur)}`; if (n.type === "food") return `At ${b(n.seg.name)} · ${mins(n.dur)}`;
  if (n.type === "run" && s.v > 1) return `${b("Run " + n.seg.no)}${n.seg.names.length ? " · " + esc(piste(n.seg.names[n.seg.names.length - 1])) : ""}`; if (n.type === "rest") return `Break · ${mins(n.dur)}`; return s.v > 1.5 ? "Moving" : "Standing still";
}
function skiHtml() {
  const s = U.st, x = U.live && U.live.id === s.id ? U.live : null, up = s.update || {};
  const today = x && x.d.D.n > 1 ? x : null;
  let h = `<header>${JARVIS}<b>Moonbase Ski</b><span class="st"><span class="dot ${s.brk ? "brk" : s.rec ? "on" : ""}"></span>${s.brk ? "Break" : s.rec ? "Recording" : "Not recording"}</span><button class="ic" data-a="set" aria-label="Settings">${IC.gear}</button></header>`;
  if (s.rec) h += `<div class="speed"><b id="v">${kmh(s.v || 0)}</b><span>${su()}</span></div><div class="doing" id="doing">${doing()}</div>`;
  else h += `<div class="speed" style="padding-bottom:0"><b style="font-size:44px;letter-spacing:-.04em;line-height:1.05">${today ? "Today so far" : "Ready for the mountain"}</b></div>`;
  if (s.rec || today) h += nums(today ? today.d.stats : { max: 0, drop: 0, far: 0, runs: 0, lifts: 0, top: 0 });
  if (s.rec) h += `<button class="go" data-a="${s.brk ? "goon" : "break"}">${s.brk ? "Go on now" : "Take a break"}</button>`;
  if (s.rec) h += U.sure ? `<div class="two"><button class="go soft" data-a="no">Keep recording</button><button class="go red" data-a="stop">Finish</button></div>` : `<button class="go soft" data-a="sure">Finish the day</button>`;
  else h += `<button class="go" data-a="start">${today ? "Continue recording" : "Start recording"}</button>`;
  h += `<button class="row" data-a="auto" style="margin-top:10px"><div>Finish by itself<small>${esc(autoText())}</small></div><span class="n" style="color:var(--muted);font-size:20px">›</span></button>`;
  if (!s.rec && s.ended) h += `<div class="note">${esc(s.ended)}</div>`;
  if (U.told) h += `<div class="note">${esc(U.told)}</div>`;
  if (s.note) h += `<div class="note bad">${esc(s.note)}</div>`;
  if (!s.rec && !today) h += `<div class="note">Start it once and put the phone away. Speed, lifts, runs and restaurants are noted by themselves, also with the screen off.</div>`;
  if (!s.rec && U.fresh && !today && !U.areas.length) h += `<h2>Had the app before?</h2>${backupHtml()}`;
  if (U.dl) h += `<h2>Map</h2><div id="dlBox">${dlHtml().replace("<h3>", "<b>").replace("</h3>", "</b>")}</div>`;
  else if (s.lat && !covering(s.lat, s.lon) && s.rec) h += `<h2>Map</h2><div class="note">${x && x.lite ? "Lifts and pistes already have their names here. The map adds the mountain in 3D and the restaurants." : "There is no map for this place yet, so lifts and restaurants have no names. Recording works without one."}</div><button class="go soft" data-a="here" style="margin-top:14px">Download the ski area here</button>`;
  if (up.latest) h += `<h2>Update</h2><div class="row"><div>Version ${esc(up.latest)}<small>${esc(up.note || "A new version is ready")}</small></div><button class="sm on" data-a="update">${up.state === "downloading" ? up.progress + " %" : "Update"}</button></div>`;
  if (today) h += chart(today, "ch") + (today.d.segs.length ? `<h2>Today</h2>` + today.d.segs.map((q, i) => segRow(q, i)).reverse().join("") : "");
  return h;
}

// ---------- Logbook ----------
let summing = false; const seen = () => (world().at ? U.areas.length + "w" : U.areas.length);      // what a day without a map was worked out with
async function sums() {
  if (summing) return; summing = true;
  for (const d of ask("days") || []) {
    const s = d.sum, ok = s && s.ver === VER && s.size === d.size && (!s.area || U.areas.some((a) => a.id === s.area)) && (s.area || s.seen === seen());
    if (ok || !d.size || (U.st.rec && d.id === U.st.id)) continue;
    try { const x = await readDay(d.id); api.saveDay(d.id, JSON.stringify(Object.assign(sum(x), { size: d.size, seen: seen() }))); if (U.view === "log" && !U.day) paint(); } catch {}
  }
  summing = false;
}
const season = (id) => { const [y, m] = id.split("-").map(Number), a = m >= 9 ? y : y - 1; return `${a}/${String(a + 1).slice(2)}`; };
function logHtml() {
  const days = (ask("days") || []).filter((d) => d.size).sort((a, b) => (a.id < b.id ? 1 : -1)), by = new Map();
  for (const d of days) { const k = season(d.id); by.set(k, (by.get(k) || []).concat(d)); }
  let h = `<header><b>Logbook</b><button class="ic" data-a="set" aria-label="Settings">${IC.gear}</button></header>`;
  if (!days.length) return h + `<div class="note" style="margin-top:28px">Your days on the mountain will be here, each with its runs, lifts, restaurants and a 3D replay.</div>`;
  for (const [k, list] of by) {
    const S = list.map((d) => d.sum).filter(Boolean), add = (f) => S.reduce((a, s) => a + (s[f] || 0), 0);
    h += `<h2>Season ${k}</h2><div class="nums" style="margin-top:12px"><div><b>${list.length}</b>${list.length === 1 ? "Day" : "Days"}</div><div><b>${nu(high(add("drop")))}</b>Vertical</div><div><b>${nu(far(add("far")))}</b>Distance</div><div><b>${add("runs")}</b>Runs</div><div><b>${add("lifts")}</b>Lifts</div><div><b>${kmh(Math.max(0, ...S.map((s) => s.max)))}<i>${su()}</i></b>Top speed</div></div><div style="margin-top:20px">`;
    h += list.map((d) => { const s = d.sum; return `<button class="row" data-day="${esc(d.id)}"><div><b>${esc(date(d.id))}</b><small>${s ? esc([s.name, s.runs + (s.runs === 1 ? " run" : " runs"), txt(high(s.drop))].filter(Boolean).join(" · ")) : "Working it out"}</small></div><div class="n">${s ? `${kmh(s.max)} ${su()}<small>top speed</small>` : ""}</div></button>`; }).join("") + "</div>";
  }
  return h;
}
async function openDay(id) {
  U.day = { id, wait: true }; U.sure = false; paint(); $("#view").scrollTop = 0;
  try { const x = await readDay(id); if (U.day && U.day.id === id) U.day = x; } catch (e) { if (U.day) U.day = { id, err: e.message }; } paint();
}
function dayHtml() {
  const x = U.day, h = `<header><button class="ic" data-a="back" aria-label="Back">${IC.back}</button><b>${esc(date(x.id))}</b></header>`;
  if (x.wait) return h + `<div class="note" style="margin-top:28px">Working it out</div>`; if (x.err) return h + `<div class="note bad">${esc(x.err)}</div>`;
  const s = x.d.stats, lift = new Map(); for (const q of x.d.segs) if (q.type === "lift") { const k = q.name || "Unnamed lift", o = lift.get(k) || { n: 0, t: 0, w: 0 }; o.n++; o.t += q.dur; o.w += q.queue; lift.set(k, o); }
  return h + `<div class="note">${esc([x.areaName, clock(s.start) + " to " + clock(s.end)].filter(Boolean).join(" · "))}</div>${nums(s)}`
    + (x.area ? `<button class="go" data-a="replay">See it in 3D</button>` : `<div class="note">${x.lite ? "The map adds the mountain in 3D and the restaurants of this day." : "There is no map for this day yet. With one, its lifts and restaurants get their names."}</div><button class="go soft" data-a="daymap" style="margin-top:14px">${U.dl && !U.dl.err ? "Downloading the map" : "Download its ski area"}</button>${U.dl && U.dl.err ? `<div class="note bad">${esc(U.dl.err)}</div>` : ""}`)
    + chart(x, "ch") + `<h2>Where the time went</h2>` + split(s)
    + (lift.size ? `<h2>Lifts</h2>` + [...lift].sort((a, b) => b[1].n - a[1].n).map(([k, o]) => `<div class="row"><div><b>${esc(k)}</b><small>${o.n === 1 ? "1 ride" : o.n + " rides"}${o.w >= 45 ? " · waited " + mins(o.w) : ""}</small></div><div class="n">${mins(o.t)}</div></div>`).join("") : "")
    + `<h2>The day</h2>` + (x.d.segs.map(segRow).join("") || `<div class="note">No runs or lifts were found in this recording.</div>`)
    + (U.sure ? `<div class="two"><button class="go soft" data-a="no">Keep it</button><button class="go red" data-a="delday">Delete for good</button></div>` : `<button class="go soft" data-a="sure">Delete this day</button>`);
}

// ---------- Map ----------
let map = null, shown = "", play = null;
function need3d() {
  if (map) return map;
  try { map = new Map3D($("#gl"), $("#labels"), { light, onTap: (t) => { if (U.day) return; U.sel = t; paintCard(); } }); } catch { $("#mapCard").innerHTML = "<div><h3>No 3D here</h3><p>This phone's Android System WebView can't draw 3D. Update it in the Play Store.</p></div>"; }
  return map;
}
async function showArea(id) {
  const m = need3d(); if (!m) return;
  if (shown !== id) { U.opening = true; paintCard(); try { const a = await area(id); m.setArea(a.meta, a.grid); shown = id; const v = (api.pref("view") || "").split(" "); if (v[0] === id && !U.day) m.look(v[1]); } catch (e) { U.dl = { err: e.message }; } U.opening = false; }
  track(); paintCard();
}
let drawn = null;
function track() {
  if (!map || !shown) return; const x = U.day && U.day.d ? U.day : U.live && U.st.id === U.live.id ? U.live : null, d = x && x.area === shown ? x.d : null;
  if (drawn !== (d || shown)) { map.setTrack(d); drawn = d || shown; if (U.day && d) map.frameTrack(); }
  if (!U.day) me();
}
function me() {
  const s = U.st, a = U.areas.find((q) => q.id === shown); if (!map || !a) return;
  if (s.lat && Area.covers(a, s.lat, s.lon)) { const p = Area.proj(a.lat0, a.lon0).xy(s.lat, s.lon); map.setMe(p[0], p[1]); } else map.setMe(null);
}
function openMap() {
  const want = U.day && U.day.area || (U.st.lat && (covering(U.st.lat, U.st.lon) || {}).id) || (U.areas.some((a) => a.id === api.pref("area")) ? api.pref("area") : "") || (U.areas[0] || {}).id;
  const id = U.pick && U.areas.some((a) => a.id === U.pick) && !U.day ? U.pick : want;
  if (id) showArea(id); else shown = ""; api.locate(); paintCard();
}
function paintCard() {
  if (U.view !== "map") return; const a = U.areas.find((q) => q.id === shown), c = $("#mapCard"); $("#areaBtn").textContent = U.day ? "Back to the day" : a ? a.name : "Ski areas"; $("#stage").style.visibility = a ? "" : "hidden"; $("#mapSide").hidden = !a;
  if (U.dl) { if (!$("#dlText") || U.dl.err || !c.contains($("#dlText"))) c.innerHTML = `<div>${dlHtml()}</div>`; else { $("#dlText").textContent = U.dl.text; c.querySelector(".bar i").style.width = U.dl.f * 100 + "%"; } return; }
  if (U.day && U.day.d && a) return paintReplay();
  if (!a && U.opening) { c.innerHTML = "<div><h3>Opening the map</h3></div>"; return; }
  if (!a) { c.innerHTML = `<div><h3>Download your ski area</h3><p>The mountain in 3D with its lifts, pistes and restaurants. It stays on the phone and works without reception.</p><button class="go" data-a="here" style="margin-top:16px">Use where I am</button><button class="go soft" data-a="areas" style="margin-top:10px">Search by name</button></div>`; return; }
  const t = U.sel; if (!t) { c.innerHTML = ""; return; }
  const x = U.live && U.live.d, n = x ? x.segs.filter((s) => s.id === (t.lift || t.place).id) : [], sumT = n.reduce((q, s) => q + s.dur, 0), w = (l) => l.filter(Boolean).join(" · ");
  c.innerHTML = `<div><div class="hd"><div><h3>${esc((t.lift || t.place).name || KINDS[(t.lift || {}).type] || "Lift")}</h3><p>${t.lift ? `<i class="d" style="background:${Map3D.colour(t.lift.type, light)}"></i>` + w([KINDS[t.lift.type], t.lift.seats && t.lift.seats + " seats", txt(far(t.lift.len)), rise(t.lift)]) : FOOD[t.place.kind] || "Restaurant"}${n.length ? `<br>Today: ${t.lift ? (n.length === 1 ? "1 ride" : n.length + " rides") + ", " : ""}${mins(sumT)}` : ""}</p></div><button class="ic" data-a="unsel" aria-label="Close">${IC.x}</button></div></div>`;
}
const rise = (l) => { const p = l.line, q = p[p.length - 1], r = Math.round(map.h(q[0], q[1]) - map.h(p[0][0], p[0][1])); return r > 5 ? txt(high(r)) + " up" : ""; };
// the replay: the whole day in about a minute, pauses shortened
function paintReplay() {
  const c = $("#mapCard"), D = U.day.d.D; if (c.querySelector("#scrub")) return;
  c.innerHTML = `<div><div class="hd"><div><h3 id="rpT"></h3><p id="rpS"></p></div></div><div class="play"><button class="ic" id="rpB" data-a="play" aria-label="Play">${IC.play}</button><input id="scrub" type="range" min="0" max="${D.n - 1}" value="${D.n - 1}" aria-label="Time of day"></div></div>`;
  $("#scrub").oninput = (e) => { stopPlay(); seek(+e.target.value); }; const p = U.seek; U.seek = null; seek(p == null ? D.n - 1 : p); if (p != null) map.fly(Object.assign({ dist: 2600 }, at(p)));
}
const at = (i) => ({ x: U.day.d.D.x[i], y: U.day.d.D.y[i] });
function seek(i) {
  const { D, segs } = U.day.d, s = segs.find((q) => i >= q.a && i <= q.b), end = i >= D.n - 1; i = Math.min(D.n - 1, i | 0); U.pos = i;
  $("#scrub").value = i; map.until(end ? null : i); map.setMe(end ? null : D.x[i], D.y[i]);
  $("#rpT").textContent = end ? date(U.day.id) : s ? (s.type === "run" ? "Run " + s.no + (s.names.length ? " · " + piste(s.names[0]) : "") : s.type === "lift" ? s.name || "Lift" : s.type === "food" ? s.name : "Break") : "On the way";
  $("#rpS").textContent = end ? `${U.day.d.stats.runs} ${U.day.d.stats.runs === 1 ? "run" : "runs"} · ${txt(high(U.day.d.stats.drop))} · top ${kmh(U.day.d.stats.max)} ${su()}` : `${clock(D.t[i])} · ${kmh(D.v[i])} ${su()} · ${txt(high(D.h[i]))}`;
}
function stopPlay() { if (play) { cancelAnimationFrame(play); play = null; const b = $("#rpB"); if (b) b.innerHTML = IC.play; } }
function startPlay() {
  const { D, segs } = U.day.d, kind = new Float32Array(D.n).fill(.15); for (const s of segs) kind.fill(s.type === "run" ? 1 : s.type === "lift" ? .35 : .02, s.a, s.b + 1);
  let total = 0; for (let i = 1; i < D.n; i++) total += Math.min(30, D.t[i] - D.t[i - 1]) * kind[i]; const rate = total / Math.min(90, Math.max(12, total / 40));
  let i = U.pos >= D.n - 1 ? 0 : U.pos, last = 0, left = 0, paintAt = 0; $("#rpB").innerHTML = IC.pause;
  const f = (n) => { if (U.view !== "map" || !U.day) return stopPlay(); left += last ? Math.min(.1, (n - last) / 1000) * rate : 0; last = n; while (i < D.n - 1) { const c = Math.min(30, D.t[i + 1] - D.t[i]) * kind[i + 1]; if (left < c) break; left -= c; i++; }
    if (i >= D.n - 1) { seek(i); stopPlay(); map.frameTrack(); return; } if (n - paintAt > 30) { paintAt = n; seek(i); map.fly(Object.assign({ dist: Math.min(map.to.dist, 3800) }, at(i))); } play = requestAnimationFrame(f); };
  play = requestAnimationFrame(f);
}

// ---------- sheets ----------
function sheet(h) { const s = $("#sheet"); s.hidden = !h; s.innerHTML = h ? `<div>${h}</div>` : ""; }
function areasSheet() {
  U.sheet = "areas";
  sheet(`<header><b>Ski areas</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header><form class="find"><input id="q" placeholder="Search a ski area or village" autocomplete="off" enterkeyhint="search"><button>Search</button></form><div id="hits">${hitsHtml()}</div>
  <button class="go soft" data-a="here" style="margin-top:16px">Download where I am</button>${worldHtml()}${U.areas.length ? `<h2>Lifts on the map</h2><div class="key">${[["cable_car", "Cable cars, funiculars"], ["gondola", "Gondolas"], ["chair_lift", "Chairlifts"], ["drag_lift", "Drag lifts"], ["magic_carpet", "Moving carpets"]].map(([k, n]) => `<span><i class="d" style="background:${Map3D.colour(k, light)}"></i>${n}</span>`).join("")}</div><h2>On this phone</h2>` : ""}${U.areas.map((a) => `<div class="row"><div data-area="${esc(a.id)}"><b>${esc(a.name)}</b><small>${a.lifts} lifts · ${a.runs} pistes · ${a.more ? "restaurants follow" : a.places + " restaurants"}<br>${(a.bytes / 1e6).toFixed(1)} MB · from ${new Date(a.at).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })}</small></div><button class="sm" data-renew="${esc(a.id)}">Renew</button><button class="sm bad" data-del="${esc(a.id)}">${U.delA === a.id ? "Sure?" : "Delete"}</button></div>`).join("")}
  <div class="foot">Lifts, pistes and restaurants © OpenStreetMap contributors (ODbL), lifts and pistes through OpenSkiMap. Terrain: Terrain Tiles on AWS, from open survey data. Downloading sends the place you look for to these services; recordings stay on this phone.</div>`);
  $("#sheet form").onsubmit = async (e) => { e.preventDefault(); const q = $("#q").value.trim(); if (!q) return; $("#q").blur(); find(q); };
}
/** ski areas from our own list first; places (villages) after them, for a ski area without a name */
let skiList = null;
async function find(q) {
  const f = U.found = { wait: true, ski: [], places: [] }, show = () => { const b = $("#hits"); if (b && U.found === f) b.innerHTML = hitsHtml(); }; let bad = 0; show();
  await Promise.all([
    (async () => { try { if (!skiList) { const r = await fetch("net/piece/areas"); if (!r.ok) throw 0; skiList = await r.json(); } f.ski = Area.search(skiList, q); } catch { bad++; } show(); })(),
    (async () => { try { const r = await fetch("net/search?q=" + encodeURIComponent(q)); if (!r.ok) throw 0; f.places = (await r.json()).slice(0, 4); } catch { bad++; } })(),
  ]);
  // streets and villages far from any lift are no help next to real ski areas
  if (f.ski.length) f.places = f.places.filter((x) => skiList.some((a) => a[5].some((p) => Math.abs(p[0] / 100 - x.lat) < .14 && Math.hypot(...Area.proj(+x.lat, +x.lon).xy(p[0] / 100, p[1] / 100)) < 15000)));
  f.wait = false; f.bad = bad > 1; show();
}
const skiRow = (a, i) => { const n = Area.parts(a); return `<button class="row" data-ski="${i}"><div><b>${esc(a[0])}</b><small>${esc([a[2], a[1]].filter(Boolean).join(", "))}<br>${a[4]} ${a[4] === 1 ? "lift" : "lifts"}${n > 1 ? " · about " + n + " maps" : ""}</small></div></button>`; };
const hitsHtml = () => { const f = U.found; if (!f) return ""; if (f.bad) return '<div class="note bad">No answer. Check the connection.</div>'; const none = !f.ski.length && !f.places.length;
  return (f.ski.length ? "<h2>Ski areas</h2>" + f.ski.map(skiRow).join("") : "") + (f.wait ? (f.ski.length ? "" : '<div class="note">Searching</div>') : none ? '<div class="note">Nothing found. Try another name or a village.</div>' : "") + (f.places.length && !f.wait ? "<h2>The lifts near a place</h2>" : "") + (f.wait ? [] : f.places).map((x, i) => `<button class="row" data-hit="${i}"><div><b>${esc(x.name || x.display_name)}</b><small>${esc(x.display_name)}</small></div></button>`).join(""); };
// ---------- breaks, and a day that finishes by itself ----------
const pf = (k) => api.pref(k) || "", still = () => pf("still") || "240", hours = (m) => (m < 60 ? m + " min" : m / 60 + (+m === 60 ? " hour" : " hours"));
const autoText = () => [pf("at") && "at " + pf("at"), pf("leave") === "1" && "when you leave the ski area", pf("battery") === "1" && "at 10 % battery", "after " + hours(still()) + " without moving"].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase());
function breakSheet() {
  U.sheet = "break";
  sheet(`<header><b>Take a break</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header><div class="note">Measuring stops and saves battery. It goes on by itself after the time you choose, or as soon as you are 250 m away.</div>
  ${[[0, "Until I go on"], [15, "15 minutes"], [30, "30 minutes"], [60, "1 hour"]].map(([m, t], i) => `<button class="go ${i ? "soft" : ""}" data-break="${m}" style="margin-top:${i ? 10 : 18}px">${t}</button>`).join("")}`);
}
function autoSheet() {
  U.sheet = "auto"; const on = (k, v, t) => `<button class="sm ${(k === "still" ? still() : pf(k)) === v ? "on" : ""}" data-set="${k}" data-val="${v}">${t}</button>`, sw = (k) => on(k, "1", "On") + (pf(k) === "1" ? on(k, "0", "Off") : `<button class="sm on" data-set="${k}" data-val="0">Off</button>`);
  sheet(`<header><b>Finish by itself</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header>
  <div class="row" style="margin-top:8px"><div>At a time<small>When the lifts close, for example</small></div><input class="sm time" id="atT" type="time" value="${esc(pf("at"))}" aria-label="Time"><button class="sm ${pf("at") ? "" : "on"}" data-set="at" data-val="">Off</button></div>
  <div class="row"><div>When I leave the ski area<small>10 minutes after you are off its map</small></div>${sw("leave")}</div>
  <div class="row"><div>When the battery is low<small>At 10 %, so the phone lasts until you are home</small></div>${sw("battery")}</div>
  <div class="row col"><div>Without moving for<small>A long lunch is fine: a break you take with the button never ends the day before 4 hours</small></div><div class="chips">${[["60", "1 h"], ["120", "2 h"], ["240", "4 h"]].map(([v, t]) => on("still", v, t)).join("")}</div></div>`);
  $("#atT").onchange = (e) => { if (/^\d\d:\d\d$/.test(e.target.value)) { api.setPref("at", e.target.value); autoSheet(); paint(); } };
}
function setSheet() {
  U.sheet = "set"; const up = (U.st.update || {});
  sheet(`<header><b>Settings</b><button class="ic" data-a="close" aria-label="Close">${IC.x}</button></header><div class="row" style="margin-top:8px"><div>Units</div><button class="sm ${U.mph ? "" : "on"}" data-a="metric">km/h, m</button><button class="sm ${U.mph ? "on" : ""}" data-a="imperial">mph, ft</button></div>
  <button class="row" data-a="auto"><div>Finish by itself<small>${esc(autoText())}</small></div></button>
  <button class="row" data-a="areas"><div>Ski areas<small>${U.areas.length ? U.areas.length + " on this phone" : "None downloaded yet"}</small></div></button>
  ${worldHtml()}${backupHtml()}
  <div class="row"><div>Version ${esc(U.st.version || "")}<small>${esc(up.note || (up.latest ? "Version " + up.latest + " is ready" : up.checked ? "Up to date" : "Moonbase Ski updates itself after you confirm"))}</small></div><button class="sm" data-a="${up.latest ? "update" : "check"}">${up.latest ? "Update" : "Check"}</button></div>
  <div class="foot">GPS speed is usually right to within 1 or 2 km/h in the open, less so between rocks and trees. Map data © OpenStreetMap contributors (ODbL). Terrain: Terrain Tiles on AWS.</div>`);
}

// ---------- the app ----------
function paint() {
  if (U.view === "map") return; const v = $("#view"), y = v.scrollTop;
  v.innerHTML = `<div>${U.view === "ski" ? skiHtml() : U.day ? dayHtml() : logHtml()}</div>`; v.scrollTop = y;
  const c = $("#ch"), x = U.view === "ski" ? U.live : U.day; if (c && x && x.bins) touchChart(c, x);
}
/** the map opens next time where it was left */
function keepView() { if (map && shown && U.view === "map" && !U.day) api.setPref("view", shown + " " + map.view()); }
function go(v) {
  keepView();
  stopPlay(); U.view = v; U.sure = false; document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.v === v)); $("#map").hidden = v !== "map"; $("#view").hidden = v === "map";
  if (v === "map") { const m = need3d(); if (m) { m.size(); m.run(true); } openMap(); } else { if (map) map.run(false); paint(); if (v === "log" && !U.day) sums().then(() => U.view === "log" && !U.day && paint()); if (v === "ski") live(true); }
}
let wantHere = false;
function here() { wantHere = Date.now(); U.dl = { text: "Finding where you are", f: .01, label: "" }; api.locate(); sheet(""); if (U.view === "map") { $("#mapCard").innerHTML = ""; paintCard(); } else paint(); }
async function act(a) {
  if (a === "start") { U.st.note = ""; api.start(); setTimeout(tick, 300); }
  else if (a === "sure") { U.sure = true; paint(); } else if (a === "no") { U.sure = false; paint(); }
  else if (a === "stop") { U.sure = false; api.stop(); setTimeout(() => { tick(); live(true); }, 400); }
  else if (a === "break") breakSheet(); else if (a === "goon") { api.goOn(); setTimeout(tick, 400); } else if (a === "auto") autoSheet();
  else if (a === "set") setSheet(); else if (a === "close") { U.sheet = ""; U.delA = ""; sheet(""); } else if (a === "areas") { U.found = null; areasSheet(); }
  else if (a === "metric" || a === "imperial") { U.mph = a === "imperial"; api.setPref("mph", U.mph ? "1" : "0"); setSheet(); paint(); }
  else if (a === "here") here(); else if (a === "again") { const d = U.dl; U.dl = null; if (d.region) region(d.region, true); else if (d.lat) download(d.lat, d.lon, d.label, d.o); else here(); }
  else if (a === "back") { U.day = null; go("log"); } else if (a === "replay") go("map"); else if (a === "unsel") { U.sel = null; paintCard(); }
  else if (a === "play") { if (play) stopPlay(); else startPlay(); }
  else if (a === "daymap") { const f = U.day.fixes, m = f[f.length >> 1], id = U.day.id; if (!m) return; await download(m.lat, m.lon, ""); if (U.day && U.day.id === id) openDay(id); }
  else if (a === "delday") { api.deleteDay(U.day.id); if (U.live && U.live.id === U.day.id) U.live = null; U.day = null; go("log"); }
  else if (a === "backup") { api.backup(); } else if (a === "restore") { api.restore(); }
  else if (a === "world") { if (!world().busy) { api.getWorld(); setTimeout(tick, 300); } }
  else if (a === "check") { api.checkUpdate(); setTimeout(() => { tick(); if (U.sheet === "set") setSheet(); }, 2500); } else if (a === "update") { api.update(); setTimeout(tick, 500); }
}
document.addEventListener("click", (e) => {
  if (e.target.id === "sheet") return act("close"); const b = e.target.closest("button, [data-area]"); if (!b) return; const d = b.dataset;
  if (d.v) { if (d.v !== "map" || !U.day) U.day = null; return go(d.v); }
  if (b.id === "areaBtn") { if (U.day) return go("log"); U.found = null; return areasSheet(); }
  if (b.id === "homeBtn") { if (U.day) map.frameTrack(); else if (map.home) map.fly(map.home); return; }
  if (b.id === "meBtn") { api.locate(); if (map.me) map.fly({ x: map.me[0], y: map.me[1], dist: 2400 }); return; }
  if (d.break) { api.pause(+d.break); sheet(""); U.sheet = ""; return void setTimeout(tick, 400); }
  if (d.set) { api.setPref(d.set, d.val); autoSheet(); return paint(); }
  if (d.a) return void act(d.a); if (d.day) return void openDay(d.day);
  if (d.seg) { const x = U.view === "ski" ? U.live : U.day; if (!x || !x.area) return; U.day = x; U.seek = x.d.segs[d.seg].b === x.d.D.n - 1 ? x.d.segs[d.seg].a : x.d.segs[d.seg].b; $("#mapCard").innerHTML = ""; drawn = null; return go("map"); }
  if (d.ski) { const a = U.found.ski[d.ski]; sheet(""); U.sheet = ""; go("map"); $("#mapCard").innerHTML = ""; return void region(a); }
  if (d.hit) { const h = U.found.places[d.hit]; sheet(""); U.sheet = ""; go("map"); $("#mapCard").innerHTML = ""; return void download(+h.lat, +h.lon, h.name || ""); }
  if (d.renew) { const a = U.areas.find((q) => q.id === d.renew); sheet(""); U.sheet = ""; go("map"); return void download(a.lat0, a.lon0, a.name, { id: a.id, fresh: true }); }
  if (d.del) { if (U.delA !== d.del) { U.delA = d.del; return areasSheet(); } api.deleteArea(d.del); loaded.delete(d.del); U.delA = ""; U.areas = ask("areas") || []; if (shown === d.del) { shown = ""; U.pick = ""; } areasSheet(); if (U.view === "map") openMap(); return; }
  if (d.area) { U.pick = d.area; api.setPref("area", d.area); U.sel = null; sheet(""); U.sheet = ""; go("map"); }
});
let auto = null;                                                                // where and when the map was last tried by itself
function tick() {
  if (document.hidden) return; const was = U.st, s = U.st = ask("state") || {};
  if (was.rec !== s.rec || !!was.brk !== !!s.brk || was.ended !== s.ended || was.note !== s.note || was.id !== s.id || JSON.stringify(was.update) !== JSON.stringify(s.update)) { if (was.id !== s.id) U.live = null; paint(); }
  const B = s.backup || {}, A = was.backup || {};
  if (B.restored !== A.restored && A.restored != null) { loaded.clear(); shown = ""; drawn = null; U.live = null; U.areas = ask("areas") || []; U.mph = api.pref("mph") === "1"; U.fresh = U.fresh && fresh(); U.told = B.note; if (U.view === "map") openMap(); else go(U.view); }
  if (JSON.stringify(was.world) !== JSON.stringify(s.world)) {
    const b = $("#world"); if (b) b.outerHTML = worldHtml();
    if ((was.world || {}).at !== world().at) { skiList = null; U.live = null; live(true); if (U.view === "log" && !U.day) sums().then(() => U.view === "log" && !U.day && paint()); }
  }
  if (JSON.stringify(A) !== JSON.stringify(B)) { if (U.sheet === "set" && !$("#sheet").hidden) setSheet(); else if (U.view === "ski" && (U.fresh || U.told)) paint(); }
  if (U.view === "ski" && s.rec) { const v = $("#v"), d = $("#doing"); if (v) v.textContent = kmh(!s.brk && Date.now() / 1000 - s.t < 8 ? s.v || 0 : 0); if (d) d.innerHTML = doing(); }
  if (wantHere && s.lat && s.t * 1000 > wantHere - 120000) { wantHere = 0; U.dl = null; download(s.lat, s.lon, ""); } else if (wantHere && (Date.now() - wantHere > 60000 || s.note)) { wantHere = 0; U.dl = { err: s.note || "Your position wasn't found. Go outside, or search by name." }; paintCard(); paint(); }
  // a recording in a new place gets its map by itself; one started at home tries again nearer to the mountain, or after a while
  if (s.rec && s.lat && (!U.dl || U.dl.err) && s.online && Date.now() / 1000 - s.t < 60 && !covering(s.lat, s.lon)) {
    const far = auto && Math.hypot(...Area.proj(auto.lat, auto.lon).xy(s.lat, s.lon));
    if (!auto || far > 4000 || (U.dl && U.dl.busy && Date.now() - auto.at > 300000)) { auto = { lat: s.lat, lon: s.lon, at: Date.now() }; U.dl = null; download(s.lat, s.lon, ""); }
  }
  moreOf(); if (s.rec) live(); if (U.view === "map" && !U.day) me();
}
/** Android's back button: true = the page used it */
window.back = () => { if (!$("#sheet").hidden) { act("close"); return true; } if (U.view === "map" && U.day) { const t = U.live === U.day; if (t) U.day = null; go(t ? "ski" : "log"); return true; } if (U.day) { act("back"); return true; } if (U.view !== "ski") { go("ski"); return true; } return false; };
document.addEventListener("visibilitychange", () => { if (document.hidden) keepView(); if (map) map.run(!document.hidden && U.view === "map"); if (!document.hidden) { tick(); live(true); } });
go("ski"); tick(); setInterval(tick, 1000);
window.skiUI = { U, map: () => map, go };
})();
