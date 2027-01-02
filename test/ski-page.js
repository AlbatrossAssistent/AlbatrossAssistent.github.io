"use strict";
// Moonbase Ski's page in a headless Chrome of the size of a phone, with fingers, while a day is recorded and values change every second:
// the page and its sheets must stay where they were scrolled to. The app's side (window.Ski) is a stand-in.   node test/ski-page.js
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process"), { test } = require("node:test"), assert = require("node:assert/strict");
const CHROME = process.env.CHROME || ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium-browser", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => fs.existsSync(p));
const DIR = process.env.SKI_ASSETS || path.join(__dirname, "../android/ski/src/main/assets"), T = require("./ski-tracks.js").read(), all = T.tracks.find((t) => t.want.includes("lift")).text.trim().split("\n");
const ID = "2026-12-28", OLD = "2026-12-20", shift = Date.now() / 1000 - 2650 - +all[0].split(",")[0], line = (l, d) => { const i = l.indexOf(","); return (+l.slice(0, i) + d).toFixed(1) + l.slice(i); };
const began = Date.now(), grown = () => all.slice(0, 2650 + Math.floor((Date.now() - began) / 1000)).map((l) => line(l, shift)).join("\n") + "\n";
const NATIVE = `(() => {
  const prefs = {}, on = {}, size = ${JSON.stringify(all.join("\n").length)}; let n = 0;
  const state = () => ({ rec: true, id: "${ID}", gps: true, t: Date.now() / 1000, v: 5 + (++n % 9), online: true, version: "1", brk: window.brk || null, note: "Note " + n, world: { lifts: { here: true, at: "2026-12-29", v: 3, busy: true, progress: n % 100 }, alps: { here: true }, rest: {} }, backup: { can: true, at: Date.now() / 1000, file: "backup " + n, note: "Backup " + n } });
  const F = { state: () => JSON.stringify(state()), pref: (k) => prefs[k] || "", setPref: (k, v) => { prefs[k] = v; }, areas: () => "[]", days: () => JSON.stringify([{ id: "${ID}", size, sum: null }, { id: "${OLD}", size, sum: null }]),
    sugar: () => JSON.stringify({ text: "120", unit: "mg/dL", age: 1, range: "ok", arrow: "" }), auto: () => JSON.stringify({ on: true, background: true, note: "Looked " + n }), voices: () => JSON.stringify({ ready: true, list: [] }), nfc: () => "off",
    front: () => JSON.stringify({ on: true, notes: false, channel: true, full: false, over: false, missing: "notes", secure: true, dnd: true, maker: "xiaomi", testing: n % 2 > 0, last: { at: Date.now(), what: "Android refused " + n, ok: false, test: true } }), correct: (...a) => { (window.corrected = window.corrected || []).push(a); }, dayExport: (id) => { window.dayOut = id; }, shortcuts: () => false };
  window.Ski = new Proxy(F, { get: (o, k) => o[k] || (() => "") });
})();`;
const server = () => http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"), f = path.join(DIR, u.pathname === "/" ? "index.html" : u.pathname);
  if (u.pathname.startsWith("/day/")) { const b = Buffer.from(u.pathname.includes(ID) ? grown() : all.map((l) => line(l, 0)).join("\n") + "\n"); return r.end(b.subarray(+u.searchParams.get("from") || 0)); }
  if (u.pathname.startsWith("/net/piece/")) { r.setHeader("Content-Type", "application/json"); return u.pathname.endsWith("93_22") ? r.end(JSON.stringify(T.map)) : ((r.statusCode = 404), r.end()); }
  // an even slope of 50 % to the south in the fine heights (a small picture, drawn by the page itself below), and a week of cold weather
  if (u.pathname.startsWith("/net/fine/") && server.fine) { r.setHeader("Content-Type", "image/png"); return r.end(server.fine); }
  // the ski areas' reports: one area that calls every lift closed today (its lists: server.lifts)
  if (u.pathname.startsWith("/net/live/") && server.live) { r.setHeader("Content-Type", "application/json"); return r.end(JSON.stringify(u.pathname.endsWith("index") ? { resorts: [server.live] } : { fetched_at: new Date().toISOString(), updated_at: null, source: "https://www.intermaps.com/", lifts: server.lifts })); }
  if (u.pathname === "/net/snow") { server.asked = u.search; const d = new Date(Date.now() - 7 * 864e5), z = (n) => String(n).padStart(2, "0"), time = []; d.setHours(0); for (let i = 0; i < 192; i++) { time.push(d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + "T" + z(d.getHours()) + ":00"); d.setHours(d.getHours() + 1); } const a = (v) => time.map(() => v); r.setHeader("Content-Type", "application/json"); return r.end(JSON.stringify({ hourly: { time, temperature_2m: a(-7), snowfall: a(0), snow_depth: a(.5), rain: a(0), wind_speed_10m: a(5), shortwave_radiation: a(0) } })); }
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) { r.statusCode = 404; return r.end(); }
  r.setHeader("Content-Type", { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" }[path.extname(f)] || "application/octet-stream"); r.end(fs.readFileSync(f));
});
async function browser(port) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), "moonbase-ski-")), ch = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${prof}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const url = await new Promise((ok, no) => { let t = ""; ch.stderr.on("data", (d) => { t += d; const m = /ws:\/\/[^\s]+/.exec(t); if (m) ok(m[0]); }); setTimeout(() => no(new Error("Chrome didn't start")), 20000).unref(); });
  const target = (await (await fetch(url.replace("ws:", "http:").replace(/\/devtools.*/, "/json"))).json()).find((t) => t.type === "page"), ws = new WebSocket(target.webSocketDebuggerUrl), wait = new Map(), errors = []; let id = 0;
  await new Promise((r) => (ws.onopen = r)); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w[1](new Error(m.error.message)); else w[0](m.result); } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (js) => { const r = await send("Runtime.evaluate", { expression: js, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || js); return r.result.value; };
  await send("Runtime.enable"); await send("Page.enable"); await send("Emulation.setDeviceMetricsOverride", { width: 393, height: 780, deviceScaleFactor: 2, mobile: true }); await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: NATIVE }); await send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
  const until = async (js, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await run(js)) return true; await sleep(100); } throw new Error("never: " + js + "\n" + errors.join("\n")); };
  return { send, run, until, errors, close: async () => { ws.close(); ch.kill(); await new Promise((r) => (ch.exitCode !== null ? r() : ch.on("close", r))); try { fs.rmSync(prof, { recursive: true, force: true }); } catch {} } };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** a slow drag with a finger, down the page (up: back), with a rest in the middle while the finger stays; what the scroll position did, frame by frame */
async function drag(b, box, up = false, by = 420) {
  await b.run(`(() => { const v = document.querySelector(${JSON.stringify(box)}); window.seen = { y: [v.scrollTop], changes: 0, what: [] }; const o = window.obs = new MutationObserver((l) => { for (const m of l) if (!m.target.closest || !m.target.closest("#v, #ch")) seen.what.push(Math.round(performance.now() - seen.t0) + " " + m.target.nodeName + "." + m.target.className + "#" + m.target.id); seen.changes += l.filter((m) => !m.target.closest || !m.target.closest("#v, #ch")).length; }); o.observe(v, { childList: true, subtree: true }); seen.t0 = performance.now(); window.going = true; const f = () => { if (!going) return; seen.y.push(v.scrollTop); requestAnimationFrame(f); }; f(); })()`);
  const from = up ? 200 : 620, dir = up ? 1 : -1, at = (y) => [{ x: 190, y }]; await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
  for (let k = 1; k <= 40; k++) { await b.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from + dir * by * k / 40) }); await sleep(k === 20 ? 1500 : 25); }
  const r = await b.run("(() => { const s = { y: seen.y.slice(), changes: seen.changes, what: seen.what }; return s; })()"); await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(1800); r.end = await b.run("(() => { going = false; obs.disconnect(); return seen.y; })()"); return r;
}
const smooth = (y, up) => { for (let i = 1; i < y.length; i++) if (up ? y[i] > y[i - 1] + 2 : y[i] < y[i - 1] - 2) return `jumped from ${y[i - 1]} to ${y[i]}`; return ""; };

test("scrolling while the day is recorded: nothing jumps, nothing changes under the finger, rows stay the same rows", { skip: (!CHROME && "no Chrome") || (typeof WebSocket === "undefined" && "needs Node 22"), timeout: 120000 }, async () => {
  const s = server(); await new Promise((r) => s.listen(0, "127.0.0.1", r)); const b = await browser(s.address().port);
  try {
    await b.until(`document.querySelectorAll("#view .row[data-seg]").length >= 3`); await sleep(500);
    await b.run(`window.kept = [...document.querySelectorAll("#view .row[data-seg]")].slice(-3); window.names = kept.map((k) => k.textContent); 0`);
    const one = await drag(b, "#view"); assert.ok(one.y[one.y.length - 1] > 250, "the page scrolled: " + one.y[one.y.length - 1]); assert.equal(smooth(one.y), ""); assert.equal(one.changes, 0, "changes under the finger: " + one.what); assert.equal(smooth(one.end), "", "after letting go");
    await drag(b, "#view"); const low = await b.run(`document.querySelector("#view").scrollTop`), note = await b.run(`[...document.querySelectorAll("#view .note")].map((n) => n.textContent).find((t) => t.startsWith("Note"))`);
    await sleep(5500); const more = await b.run(`document.querySelector("#view").scrollTop`), note2 = await b.run(`[...document.querySelectorAll("#view .note")].map((n) => n.textContent).find((t) => t.startsWith("Note"))`);
    assert.ok(Math.abs(more - low) < 60, `it stayed: ${low} ${more}`); assert.notEqual(note, note2, "values go on changing at rest"); assert.ok(await b.run("kept.every((k) => k.isConnected)"), "the rows are the same elements");
    const back = await drag(b, "#view", true); assert.equal(smooth(back.y, true), ""); assert.equal(back.changes, 0, "going back: " + back.what);
    // something new above what is being read must not push it away
    const held = await b.run(`(() => { const v = document.querySelector("#view"), r = [...v.querySelectorAll(".row")].find((q) => q.getBoundingClientRect().top > 100), y = r.getBoundingClientRect().top, d = document.createElement("div"); const html = "<div>" + v.firstElementChild.innerHTML.replace("<header", '<div class="note" style="height:140px">new</div><header') + "</div>"; Morph.still(v, v, html); return Math.abs(r.getBoundingClientRect().top - y); })()`); assert.ok(held < 2, "moved by " + held);
    // each page keeps its own place
    await b.run(`document.querySelector("#view").scrollTop = 300; 0`); await sleep(400); await b.run(`document.querySelector('nav [data-v="log"]').click()`); await b.until(`document.querySelector('[data-day="${OLD}"]')`); assert.ok(await b.run(`document.querySelector("#view").scrollTop`) < 5);
    await b.run(`document.querySelector('nav [data-v="ski"]').click()`); assert.ok(Math.abs(await b.run(`document.querySelector("#view").scrollTop`) - 300) < 40, "back where it was");
    // the car and bus detection says whether it is at work and what it takes this for
    await b.until(`document.querySelector("#detOn")?.textContent === "Active"`); assert.match(await b.run(`document.querySelector("#det").textContent`), /skiing|lift|car/i);
    await b.run("window.brk = { since: Date.now() / 1000 - 60, until: 0 }; 0"); await b.until(`document.querySelector("#detOn")?.textContent === "Waiting" && document.querySelector("#det").textContent === "Paused during the break"`);
    await b.run("window.brk = null; 0"); await b.until(`document.querySelector("#detOn")?.textContent === "Active"`);
    // the sheets that change by themselves
    for (const [a, name] of [["set", "settings"], ["front", "lock screen"]]) {
      if (a === "front" && !(await b.run(`!!document.querySelector('#sheet [data-a="front"]')`))) continue; await b.run(`document.querySelector('${a === "set" ? "#view" : "#sheet"} [data-a="${a}"]').click()`); await sleep(400);
      const r = await drag(b, "#sheet > div", false, 200); assert.ok(r.y[r.y.length - 1] > 20, name + " scrolled " + r.y[r.y.length - 1]); assert.equal(smooth(r.y), "", name); assert.equal(r.changes, 0, name + " " + r.what); assert.equal(smooth(r.end), "", name + " after letting go"); const y = await b.run(`document.querySelector("#sheet > div").scrollTop`); await sleep(2500); assert.ok(Math.abs(await b.run(`document.querySelector("#sheet > div").scrollTop`) - y) < 40, name + " stays");
    }
    if (process.env.SHOTS) for (const [n, js] of [["front", ""], ["today", `document.querySelector('#sheet [data-a="close"]').click(); document.querySelector("#view").scrollTop = 0`], ["today2", `document.querySelector("#view").scrollTop = 700`], ["starts", `document.querySelector('[data-a="starts"]').click()`]]) { if (js) await b.run(js + ";0"); await sleep(500); fs.writeFileSync(path.join(process.env.SHOTS, n + ".png"), Buffer.from((await b.send("Page.captureScreenshot")).data, "base64")); }
    if (process.env.SHOTS) await b.run(`document.querySelector('#sheet [data-a="close"]')?.click(); 0`); else await b.run(`document.querySelector('#sheet [data-a="close"]').click(); 0`); await sleep(300);
    // a sheet closes when it is pulled down at its upper edge, and goes back when it is let go early
    const pull = async (by) => { const y = await b.run(`document.querySelector("#sheet header").getBoundingClientRect().top + 14`); await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 120, y }] }); for (let k = 1; k <= 12; k++) { await b.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 120, y: y + by * k / 12 }] }); await sleep(25); } await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(500); return b.run(`document.querySelector("#sheet").hidden`); };
    await b.run(`document.querySelector('#view [data-a="set"]')?.click(); 0`); await sleep(400); assert.equal(await pull(40), false, "a little is not enough"); assert.equal(await b.run(`document.querySelector("#sheet > div").style.transform`), ""); assert.equal(await pull(260), true, "pulled away");
    // corrected with the buttons of the row
    await b.run(`document.querySelector('nav [data-v="log"]').click(); document.querySelector('[data-day="${OLD}"]').click(); 0`); await b.until(`document.querySelector('#view [data-fix="s"]')`); await b.run(`document.querySelector('#view .fix [data-fix="s"]').click(); 0`); assert.equal((await b.run("window.corrected[0]")).at(-1), "s");
    await b.run(`document.querySelector('#view [data-a="dayout"]').click(); 0`); assert.equal(await b.run("window.dayOut"), OLD);
    assert.deepEqual(b.errors, []);
  } finally { await b.close(); s.close(); }
});

test("a tapped slope with fine heights and weather: percent first, its parts, and the snow; a tapped lift: hours and waiting", { skip: (!CHROME && "no Chrome") || (typeof WebSocket === "undefined" && "needs Node 22"), timeout: 60000 }, async () => {
  const s = server(); await new Promise((r) => s.listen(0, "127.0.0.1", r)); const b = await browser(s.address().port);
  try {
    await b.until("!!window.skiUI"); await b.run(`skiUI.go("map")`); await b.until("!!skiUI.map()"); await b.run("skiUI.map().index = [new Set(), new Set(), new Set()]; 0");
    server.fine = Buffer.from(await b.run(`(() => { const c = document.createElement("canvas"); c.width = c.height = 512; const g = c.getContext("2d"), d = g.createImageData(512, 512); for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const h = 32768 + 2000 - y * 1.63, i = (y * 512 + x) * 4; d.data[i] = h >> 8; d.data[i + 1] = h & 255; d.data[i + 2] = (h % 1) * 256; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); return c.toDataURL("image/png").split(",")[1]; })()`), "base64");
    await b.run(`(async () => { const o = Area.within([await (await fetch("/net/piece/93_22")).json()], [40, 0, 50, 20]), r = o.runs.find((q) => !q.area && q.g.length > 4); window.L = o.lifts[0]; window.R = r; skiUI.map().onTap({ slope: r, at: r.g[0] }); return 0; })()`);
    await b.until(`/Snow now, estimated/.test(document.querySelector("#mapCard").innerText)`); const t = await b.run(`document.querySelector("#mapCard").innerText`);
    assert.match(t, /Firm with good grip/); assert.match(t, /Steepest 30 m\s+\d+ % \(\d+°\)/); assert.match(t, /(Up to 25|25 to 40|Over 40) %/); assert.match(t, /about 50 cm of natural snow/); assert.match(t, /Mapterhorn/); assert.match(t, /Open-Meteo/); assert.doesNotMatch(t, /undefined|NaN/); assert.match(server.asked, /^\?at=-?\d+\.\d\d,-?\d+\.\d\d&high=\d+$/);
    await b.run(`document.querySelector('#mapCard [data-a="unsel"]').click()`); await b.run(`skiUI.map().onTap({ lift: Object.assign({ len: 1500, rise: 400 }, L), at: L.g[0] }); 0`); await b.until(`/Open today/.test(document.querySelector("#mapCard").innerText)`); const q = await b.run(`document.querySelector("#mapCard").innerText`); assert.match(q, /Open today\s+(usually|\d)/); assert.doesNotMatch(q, /undefined|NaN/); assert.doesNotMatch(q, /Reported|LiftRadar/);
    // the same two with a report
    const g = JSON.parse(await b.run("JSON.stringify(L.g[0])")); server.live = { id: "here", country: "at", name: "Test <b>area", location: { lat: g[0], lon: g[1] }, status: "open", checked_at: new Date().toISOString(), snow: { mountain_cm: 180, valley_cm: 60, fresh_cm: 15 }, details: "x", source_details: { conditions: [{ url: "https://www.intermaps.com/", attribution_required: true }] } }; server.lifts = [{ name: "8er Report", type: "", status: "closed", map_length_m: 1480 }];
    const open = async (what, re) => { await b.run(`document.querySelector('#mapCard [data-a="unsel"]').click()`); await b.run(what + "; 0"); await b.until(`${re}.test(document.querySelector("#mapCard").innerText)`); return b.run(`document.querySelector("#mapCard").innerText`); };
    const c = await open("skiUI.map().onTap({ lift: Object.assign({}, L, { name: 'Report', len: 1500, rise: 400 }), at: L.g[0] })", "/Reported/"); assert.match(c, /Reported\s+Closed, read at \d+:\d\d/); assert.doesNotMatch(c, /Waiting now|undefined|NaN/); assert.match(c, /LiftRadar \(liftradar\.eu\), CC BY 4\.0/);
    const w = await open("skiUI.map().onTap({ slope: R, at: L.g[0] })", "/Snow reported by/"); assert.match(w, /Snow reported by Test <b>area/); assert.match(w, /180 cm at the top, 60 cm at the bottom, 15 cm new, read at/); assert.match(w, /How it probably feels here/); assert.doesNotMatch(w, /natural snow|in 24 hours|undefined|NaN/); assert.deepEqual(b.errors, []);
  } finally { server.fine = server.live = null; await b.close(); s.close(); }
});
test("a tapped slope: its page opens, says where it leads, and closes again", { skip: (!CHROME && "no Chrome") || (typeof WebSocket === "undefined" && "needs Node 22"), timeout: 60000 }, async () => {
  const s = server(); await new Promise((r) => s.listen(0, "127.0.0.1", r)); const b = await browser(s.address().port);
  try {
    await b.until("!!window.skiUI"); await b.run(`skiUI.go("map")`); await b.until("!!skiUI.map()"); await b.run("skiUI.map().index = [new Set(), new Set(), new Set()]; 0"); const r = JSON.parse(await b.run(`(async () => { const o = Area.within([await (await fetch("/net/piece/93_22")).json()], [40, 0, 50, 20]), r = o.runs.find((q) => !q.area); skiUI.map().onTap({ slope: r, at: r.g[0] }); return JSON.stringify({ name: r.name, ref: r.ref }); })()`));
    await b.until(`/Route to its start/.test(document.querySelector("#mapCard").innerText) && !/Working out/.test(document.querySelector("#mapCard").innerText)`); const t = await b.run(`document.querySelector("#mapCard").innerText`);
    if (r.name) assert.ok(t.includes(r.name.split(/[,;]/)[0].trim()), t); assert.match(t, /Side view|no side view/); assert.doesNotMatch(t, /undefined|NaN|couldn't be loaded/); assert.deepEqual(b.errors, []);
    await b.run(`document.querySelector('#mapCard [data-a="unsel"]').click()`); await b.until(`!skiUI.U.sel`);
  } finally { await b.close(); s.close(); }
});
