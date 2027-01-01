"use strict";
// Gluco's page (android/gluco/src/main/assets/gluco.html) in a real browser with made-up values: it never jumps while scrolling, keeps what is
// typed and open, and still shows a new value, its age, a lost connection and an alarm at once. GLUCO_ASSETS=folder tests another copy of the page.
const { test, before, after } = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), http = require("http"), os = require("os"), path = require("path"), { spawn } = require("child_process"), WebSocket = require("ws");
const CHROME = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium-browser", "/usr/bin/chromium"].find((f) => f && fs.existsSync(f));
const skip = !CHROME && "no Chrome", DIRS = [process.env.GLUCO_ASSETS || path.join(__dirname, "../android/gluco/src/main/assets"), path.join(__dirname, "../public/button-feedback")];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// the phone's side, made up: M is what it says; every reading, alarm and error changes tick(), as in Glucose.stamp / CamapsPeer.stamp
function phone() {
  const M = window.M = { last: 142, lag: 60e3, alarming: false, error: "", refuse: false, finger: false, more: {}, perms: {}, listening: true, cam: {}, rules: { urgent: 55, under: 70, underMin: 60, high: 250, hold: 120, nodata: 120 }, on: true, dnd: true, log: [], tones: 0 };
  const real = Date.now.bind(Date), start = real(); M.ahead = 0; Date.now = () => real() + M.ahead; M.at = start - M.lag;
  const rs = []; for (let i = 600; i > 0; i--) rs.push([start - M.lag - i * 300e3, Math.round(140 + 40 * Math.sin(i / 15))]);
  M.read = (v) => { M.last = v; M.at = Date.now(); rs.push([M.at, v]); };
  const o = (value) => ({ value, seenAt: start - 180e3, spare: true });
  const state = () => ({ on: M.on, dnd: M.dnd, listening: M.listening, now: Date.now(), last: M.last, lastAt: M.at, readings: [...rs, [M.at, M.last]].slice(-60), rules: M.rules, defaults: { urgent: 55, under: 70, underMin: 60, high: 250, hold: 120 }, alarming: M.alarming, kind: "low", eatG: null,
    perms: { notifaccess: true, notifications: true, fullscreen: true, overlay: true, exact: true, dnd: true, battery: true, aod: true, ...M.perms }, lock: { unit: "mgdl", hook: "x", pcAt: start }, sounds: { trill: "Rising trill", bell: "Bell" }, soundHigh: "trill", soundLow: "trill",
    custom: [], insulin: [], update: { current: "1.9.0" }, carbs: { on: true }, move: {},
    camapsScreen: { enabled: true, companion: false, inspected: start, readings: {}, latest: { activeInsulin: o(1.35), reservoirUnits: o(83), pumpBatteryPercent: o(60) }, latestTexts: {}, doing: "", log: [], canCapture: true, capturedAt: M.picture ? start : 0, entries: { sessions: [], count: 0, patientUnitsToday: 0 },
      wide: { chart: null, events: [], status: "", rates: { delivered: [], usual: [], readAt: start - 180e3 }, basal: { changes: [], added3h: 0, removed3h: 0 } },
      peer: { paired: true, sentAt: M.error ? start - 5 * 3600e3 : Date.now(), error: M.error, dataAt: Date.now(), dataValues: true, doing: "", doingAt: start }, ...M.cam }, ...M.more });
  const set = (j) => { const x = JSON.parse(j); M.log.push(x); if (M.refuse) return; if ("dnd" in x) M.dnd = x.dnd; if ("on" in x) M.on = x.on; if (x.levels) M.rules = { ...M.rules, under: Math.max(60, x.levels.under), urgent: x.levels.urgent }; };
  window.Gluco = new Proxy({ state: () => JSON.stringify(state()), tick: () => [M.last, M.at, M.alarming, M.error, M.on, M.listening].join("/"), history: (a, b) => JSON.stringify(rs.filter(([t]) => t >= a && t <= b)), set, spareNotes: () => "[]", sparePicture: () => "", quiet: () => false, touching: () => M.finger, here: () => "{}", stop: () => (M.alarming = false), chartImage: () => M.picture },
    { get: (t, p) => (p in t ? t[p] : () => {}) });
  const cs = AudioContext.prototype.createBufferSource; AudioContext.prototype.createBufferSource = function () { M.tones++; return cs.call(this); };
}
let ch, server, base, port, profile, cdp;
async function open(o = {}) {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json(), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => ws.once("open", r));
  let id = 0; const asked = new Map(), errors = [];
  ws.on("message", (m) => { const j = JSON.parse(m); if (j.id) { asked.get(j.id)(j); asked.delete(j.id); } else if (j.method === "Runtime.exceptionThrown") errors.push(j.params.exceptionDetails.exception?.description || j.params.exceptionDetails.text); });
  const send = (method, params = {}) => new Promise((ok, no) => { asked.set(++id, (j) => (j.error ? no(new Error(method + ": " + j.error.message)) : ok(j.result))); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (f, ...args) => { const r = await send("Runtime.evaluate", { expression: typeof f === "string" ? f : `(${f})(${args.map((a) => JSON.stringify(a)).join()})`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  await send("Runtime.enable"); await send("Page.enable"); await send("Emulation.setDeviceMetricsOverride", { width: o.width || 400, height: o.height || 800, deviceScaleFactor: 2, mobile: true }); await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(${phone})();${o.first ? `(${o.first})();` : ""}` + (o.lang ? `Object.defineProperty(navigator,"language",{get:()=>"${o.lang}"});` : "") }); await send("Page.navigate", { url: base + "/gluco.html?theme=" + (o.theme || "dark") });
  for (let i = 0; i < 100 && !(await run("!!document.querySelector('#app .now')").catch(() => false)); i++) await wait(50);
  await wait(300);
  const until = async (f, ms, ...a) => { const end = Date.now() + ms; for (;;) { if (await run(f, ...a)) return true; if (Date.now() > end) return false; await wait(40); } };
  const touch = async (type, x, y) => { await run((on) => { M.finger = on; }, type !== "touchEnd"); await send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] }); };
  const tap = async (sel) => { const p = await run((s) => { const e = document.querySelector(s); e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel); await wait(250); await touch("touchStart", ...p); await touch("touchEnd"); };
  // a finger moves [dy] pixels in [ms] and lets go while moving
  const swipe = async (dy, ms) => { const y0 = dy < 0 ? 700 : 100, n = Math.round(ms / 16), t0 = Date.now(); await touch("touchStart", 200, y0); for (let i = 1; i <= n; i++) { await touch("touchMove", 200, y0 + dy * i / n); await wait(Math.max(0, t0 + i * 16 - Date.now())); } await touch("touchEnd"); };
  return { send, run, until, touch, tap, swipe, errors, close: () => { ws.close(); return fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {}); } };
}
before(async () => {
  if (skip) return;
  server = http.createServer((q, r) => { const f = DIRS.map((d) => path.join(d, path.basename(q.url.split("?")[0]))).find((x) => fs.existsSync(x)); if (!f) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css" }[path.extname(f)] || "application/octet-stream" }); r.end(fs.readFileSync(f)); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); base = "http://127.0.0.1:" + server.address().port;
  profile = fs.mkdtempSync(path.join(os.tmpdir(), "gluco-page-"));
  ch = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--mute-audio", "--autoplay-policy=no-user-gesture-required", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  const f = path.join(profile, "DevToolsActivePort"); for (let i = 0; i < 200 && !(fs.existsSync(f) && fs.readFileSync(f, "utf8").includes("\n")); i++) await wait(50); port = +fs.readFileSync(f, "utf8").split("\n")[0];
});
after(async () => { if (!ch) return; const gone = new Promise((r) => ch.once("exit", r)); ch.kill(); await gone; server.close(); try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} });
const page = (name, f, o) => test(name, { skip, timeout: 90000 }, async () => { const p = await open(o); try { await f(p); assert.deepEqual(p.errors, [], "no script errors"); } finally { await p.close(); } });


// where the user scrolls: the long pages
const LONG = [["today", ""], ["alarms", "Alarm screens"], ["alarms", "Your own alarms"]];
const show = (tab, name) => { document.querySelector(`[data-tab=${tab}]`).click(); if (name) openPage(name); };
for (const [tab, name] of LONG) page("scrolling with a finger, " + (name || tab) + ": it never jumps while new values come in, also on a slow phone", async ({ run, swipe, send }) => {
  await run(show, tab, name); await send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await run(() => { window.POS = []; window.KEEP = [...document.querySelectorAll("#app section")]; const mark = [...document.querySelectorAll("#hero > *, section:not([hidden]) > *")].find((e) => e.offsetHeight && getComputedStyle(e).position !== "sticky"); const f = () => { POS.push(Math.round(-mark.getBoundingClientRect().top));
      requestAnimationFrame(f); }; f();
    let i = 0; window.FEED = setInterval(() => { M.read(140 + (i++ % 9)); paint(); }, 120); });
  for (let i = 0; i < 3; i++) { await swipe(-600, 450); await wait(300); }
  await wait(900);
  const down = await run(() => { const p = POS; POS = []; return p; }), back = down.slice(1).map((y, i) => y - down[i]).filter((d) => d < -2);
  assert.ok(down.at(-1) - down[0] > 200, `scrolled down by ${down.at(-1) - down[0]}`); assert.deepEqual(back, [], "never back up on the way down");
  await swipe(600, 450); await wait(900);
  const up = await run(() => { clearInterval(FEED); return POS; }), jumps = up.slice(1).map((y, i) => y - up[i]).filter((d) => d > 2 || d < -200);
  assert.deepEqual(jumps, [], "nor on the way up");
  assert.equal(await run(() => KEEP.every((s) => s.isConnected)), true, "the sections are still the same ones");
});
for (const [tab, name] of LONG) page("resting in the middle of the page, " + (name || tab) + ": it stays exactly there over many redraws", async ({ run }) => {
  await run(show, tab, name); await run(() => scrollTo(0, 250)); await wait(300);
  const top = () => { const e = [...document.querySelectorAll("#hero > *, section:not([hidden]) .row")].filter((x) => x.offsetHeight).at(-1); return e.getBoundingClientRect().top; }, at = await run(top);
  for (let i = 0; i < 8; i++) { await run((n) => { M.read(150 + n * (n % 2 ? 9 : -9)); paint(); }, i); await wait(60); }
  const now = await run(top); assert.ok(Math.abs(now - at) < 1, `moved from ${at} to ${now}`);
});
page("at the end of the page, under a picture: it doesn't jump up when it is drawn again", async ({ run }) => {
  await run(() => { const c = document.createElement("canvas"); c.width = 400; c.height = 1400; const x = c.getContext("2d"); for (let i = 0; i < 1400; i += 7) { x.fillStyle = `hsl(${i},80%,50%)`; x.fillRect(0, i, 400, 7); } M.picture = c.toDataURL().split(",")[1]; document.querySelector("[data-tab=phones]").click(); openPage("Advanced"); paint(); });
  await wait(500); await run(() => scrollTo(0, 1e6)); await wait(300); const at = await run(() => Math.round(scrollY)); assert.ok(at > 100);
  await run(() => { window.LOW = scrollY; const f = () => { LOW = Math.min(LOW, scrollY); requestAnimationFrame(f); }; f(); });
  for (let i = 0; i < 6; i++) { await run((n) => { M.read(150 + n); paint(); }, i); await wait(120); }
  const low = await run(() => Math.round(LOW)); assert.ok(at - low < 40, `jumped from ${at} up to ${low}`);
});

// ---------- safety: a calm look must never make a stale or dangerous value look fine ----------
// what is really readable now: inside the window, above the bar at the bottom, and nothing on top of it
const seen = (sel) => { const e = document.querySelector(sel); if (!e || !e.offsetHeight) return null; const r = e.getBoundingClientRect(), bar = document.querySelector("#tabs").getBoundingClientRect().top;
  const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return { text: e.innerText.replace(/\s+/g, " ").trim(), inside: r.top >= 0 && r.bottom <= Math.min(innerHeight, bar) && r.left >= 0 && r.right <= innerWidth + 1, free: !!hit && (e.contains(hit) || hit.contains(e)), size: parseFloat(getComputedStyle(e).fontSize), colour: getComputedStyle(e).color, h: r.height }; };
const hue = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map(Number); return Math.max(r, g, b) - Math.min(r, g, b) < 40 ? "plain" : g > r && g > b ? "green" : b > r ? "blue" : g > r * .43 ? "orange" : "red"; };
const ok = (x, re, what) => { assert.ok(x, what + ": is there"); assert.match(x.text, re, what); assert.ok(x.inside, what + ": without scrolling"); assert.ok(x.free, what + ": nothing covers it"); };
const SCREENS = [[400, 800, "a usual phone"], [360, 640, "a small phone"]];
for (const [width, height, name] of SCREENS) for (const theme of ["light", "dark"]) {
  page(`first page, ${name}, ${theme}: normal, low, urgent and high are in the number's colour and in words, with their age`, async ({ run, until }) => {
    for (const [v, word, colour] of [[118, /In range/, "plain"], [66, /Low/, "red"], [50, /Urgent low/, "red"], [290, /High/, "orange"]]) {
      await run((x) => { M.read(x); paint(); }, v); await wait(150);
      const n = await run(seen, ".now b"), w = await run(seen, ".now .say"), a = await run(seen, ".now .age");
      ok(n, new RegExp("^" + v + "$"), "the value"); assert.equal(hue(n.colour), colour, v + " " + n.colour); assert.ok(n.size >= 72, "large");
      ok(w, word, "in words"); if (v !== 118) assert.equal(hue(w.colour), colour); ok(a, /just now|min ago/, "its age"); assert.ok(a.size >= 14, "readable");
    }
    await run(() => { M.ahead += 6 * 60e3; }); assert.ok(await until(() => /6 min ago/.test(document.querySelector(".now .age").innerText), 1500));
  }, { width, height, theme });
  page(`first page, ${name}, ${theme}: an old value is grey, has no arrow and says so`, async ({ run }) => {
    for (const v of [118, 60, 300]) {
      await run((x) => { M.read(x); M.ahead += 25 * 60e3; paint(); }, v); await wait(700);
      const n = await run(seen, ".now b"), w = await run(seen, ".now .say"), a = await run(seen, ".now .age");
      ok(w, /Old reading/, "says so"); assert.notEqual(hue(w.colour), "green"); ok(a, /no new reading for 25 min/i, "how old"); assert.equal(hue(n.colour), "plain"); assert.equal(await run(() => !!document.querySelector(".arr")), false, "no arrow");
      assert.doesNotMatch(await run(() => document.querySelector(".now").innerText), /In range|steady/);
      assert.equal(await run(() => { const p = getComputedStyle(document.querySelector(".now b")).color, f = getComputedStyle(document.body).color; return p !== f; }), true, "not the colour of a fresh value");
    }
  }, { width, height, theme });
  page(`first page, ${name}, ${theme}: lost connection, missing permission, alarm off and a ringing alarm are all in sight`, async ({ run }) => {
    await run(() => { M.error = "can't reach it"; paint(); }); await wait(150);
    ok(await run(seen, "#notes .warn"), /spare phone doesn’t answer.*Go by CamAPS or your pump/i, "no connection");
    await run(() => { M.error = ""; M.perms = { exact: false }; paint(); }); await wait(150);
    ok(await run(seen, "#notes .miss"), /may not ring.*Alarms on time/i, "a missing permission"); assert.ok(await run(() => !!document.querySelector("#notes .miss [data-ask=exact]")), "with its Allow button");
    await run(() => { M.perms = { exact: false, notifications: false, fullscreen: false }; M.error = "x"; M.read(300); M.ahead += 30 * 60e3; paint(); }); await wait(700);
    ok(await run(seen, "#notes .miss"), /Alarms on time/, "also with everything else going on"); ok(await run(seen, ".now .say"), /Old reading/, "old");
    await run(() => { M.perms = {}; M.error = ""; M.on = false; paint(); }); await wait(150); ok(await run(seen, "#notes .offnote"), /alarm is off/i, "switched off");
    await run(() => { M.on = true; M.listening = false; M.perms = { notifaccess: false }; paint(); }); await wait(150); ok(await run(seen, "#notes .miss"), /Read CamAPS FX/, "no access");
    await run(() => { M.listening = true; M.perms = { exact: false }; M.error = "x"; M.read(50); M.alarming = true; paint(); }); await wait(300);
    ok(await run(seen, ".now .say"), /Alarm ringing/, "ringing"); const b = await run(seen, "#stop"); ok(b, /^Stop alarm$/, "its button"); assert.ok(b.h >= 50);
  }, { width, height, theme });
}
page("large text: value, age, words, warnings and Stop are still in sight, and nothing is wider than the phone", async ({ run }) => {
  await run(() => { document.documentElement.style.setProperty("--zoom", "1.3"); M.read(50); M.alarming = true; M.perms = { exact: false }; paint(); }); await wait(300);
  for (const s of [".now b", ".now .say", ".now .age", "#stop"]) ok(await run(seen, s), /./, s);
  for (const n of await run(() => ["today", "alarms", "phones", ...[...document.querySelectorAll("section[data-page]")].map((s) => s.dataset.page)])) {
    const wide = await run((n) => { if (/^[a-z]/.test(n)) document.querySelector(`[data-tab=${n}]`).click(); else openPage(n); return [document.documentElement.scrollWidth - innerWidth, [...document.querySelectorAll("#app *")].filter((e) => e.offsetWidth && !e.closest(".sc-scroll, .segs, svg, .lc-phone") && e.getBoundingClientRect().right > innerWidth + 1).slice(0, 3).map((e) => e.outerHTML.slice(0, 120))]; }, n);
    assert.ok(wide[0] <= 0 && !wide[1].length, n + ": " + JSON.stringify(wide));
  }
}, { width: 360, height: 640 });
page("away from the first page: a ringing alarm, a low, an old value and a missing permission stay in sight, with Stop", async ({ run, until }) => {
  for (const [tab, name] of [["alarms", ""], ["phones", ""], ["alarms", "Alarm levels"], ["phones", "CamAPS"]]) {
    await run(show, tab, name); await run(() => { M.alarming = false; M.perms = {}; M.read(118); paint(); }); await wait(150);
    assert.equal(await run(() => document.querySelector("#strip").innerText.trim()), "", "quiet while all is well");
    await run(() => { M.read(50); M.alarming = true; }); assert.ok(await until(() => /50.*Alarm ringing/s.test(document.querySelector("#strip").innerText), 1500));
    await run(() => scrollTo(0, 1e6)); await wait(200); ok(await run(seen, "#strip .stop"), /^Stop alarm$/, "Stop, also scrolled down");
    await run(() => document.querySelector("#strip .stop").click()); assert.ok(await until(() => !document.querySelector("#strip .stop"), 1500), "it stops");
    ok(await run(seen, "#strip"), /50.*Urgent low/, "the low"); await run(() => { M.read(118); M.ahead += 30 * 60e3; paint(); }); await wait(600); ok(await run(seen, "#strip"), /Old reading.*30 min/, "an old value");
    await run(() => { M.read(118); M.perms = { battery: false }; paint(); }); await wait(100); ok(await run(seen, "#strip"), /may not ring/, "a missing permission");
  }
});
page("the alarm page shows the real settings, and every problem before “Everything is ready to ring”", async ({ run }) => {
  await run(show, "alarms", ""); const rows = () => run(() => document.querySelector("#rules").innerText.replace(/\s+/g, " ")), ready = () => run(() => document.querySelector("#ready").innerText.replace(/\s+/g, " ").trim());
  assert.match(await ready(), /^Everything is ready to ring\.$/); assert.match(await rows(), /Urgent low, under 55 At once.*Low, under 70 After 1 hour.*High, over 250 After 2 hours.*No reading After 2 hours/i);
  await run(() => { M.rules = { ...M.rules, urgent: 60, under: 80, underMin: 25, high: 220, hold: 90, nodata: 45 }; paint(); }); await wait(100);
  assert.match(await rows(), /Urgent low, under 60 At once.*Low, under 80 After 25 min.*High, over 220 After 1 h 30 min.*No reading After 45 min/i);
  await run(() => { M.more = { lock: { unit: "mmol" } }; paint(); }); await wait(100); assert.match(await rows(), /under 3\.3.*under 4\.4.*over 12\.2/); await run(() => { M.more = {}; });
  const bad = [[() => { M.on = false; }, /alarm is off/i], [() => { M.on = true; M.perms = { exact: false }; }, /Alarms on time/], [() => { M.perms = {}; M.listening = false; }, /can’t read CamAPS/i], [() => { M.listening = true; M.more = { alarmHigh: false }; }, /high alarm is off/i],
    [() => { M.more = { alarmNodata: false }; }, /no-sensor alarm is off/i], [() => { M.more = { alarmModes: { low: ["off", "off"] } }; }, /Low.*off/], [() => { M.more = { alarmHours: { low: [480, 1200] }, alarmModes: { low: ["sound", "off"] } }; }, /Low.*08:00.*20:00/], [() => { M.more = { alarmModes: { high: ["silent", "off"] } }; }, /High.*without sound/],
    [() => { M.more = { looks: { low: { ring: "light" } } }; }, /Low.*without sound/], [() => { M.more = { quietUntil: Date.now() + 30 * 60e3 }; }, /quiet until/i], [() => { M.more = {}; M.ahead += 25 * 60e3; }, /No new reading for/i]];
  for (const [f, re] of bad) { await run(f); await run(() => paint()); await wait(600); const t = await ready(); assert.match(t, re); assert.doesNotMatch(t, /ready to ring/i); }
  await run(() => { M.read(120); paint(); }); await wait(300); assert.match(await ready(), /ready to ring/); assert.match(await rows(), /under 80/, "still the real limits");
});
page("the note that CamAPS or the pump decides is on the first page, and values from the spare phone say so", async ({ run }) => {
  const t = await run(() => document.querySelector("#hero").innerText.replace(/\s+/g, " ")); assert.match(t, /For treatment, always go by CamAPS or the pump/); assert.match(t, /read on the spare phone/); assert.match(t, /not for dosing/);
  await run(() => { M.cam = { latest: { activeInsulin: { value: 2, seenAt: Date.now() - 50 * 60e3, spare: true } } }; paint(); }); await wait(100); assert.match(await run(() => document.querySelector("#pump").innerText), /read 50 min ago/, "an old pump value says its age");
});
// ---------- every function that was there before 1.10 ----------
page("a value the spare phone no longer knows is N/A, never the old number", async ({ run }) => {
  await run(() => { const o = { na: true, spare: true, seenAt: Date.now() - 5 * 3600e3 }, latest = {}; for (const k of ["activeInsulin", "infusionRate", "lastBolusUnits", "reservoirUnits", "pumpBatteryPercent", "sensorEndsInMinutes", "insulinToday", "insulinYesterday", "autoMode", "pumpContactMinutesAgo"]) latest[k] = o; M.cam = { latest, latestTexts: { loopMode: o } }; paint(); }); await wait(100);
  const main = await run(() => [...document.querySelectorAll("#pump .row")].map((r) => r.innerText.replace(/\s+/g, " "))); assert.equal(main.length, 9);
  for (const r of main) assert.match(r, /last read 5 h ago on the spare phone N\/A$/);
  const sub = await run(() => { openPage("Pump and sensor"); return [...document.querySelectorAll('[data-page="Pump and sensor"] .row')].map((r) => r.innerText.replace(/\s+/g, " ")); }); assert.equal(sub.length, 11);
  for (const r of sub) assert.match(r, /last read 5 h ago on the spare phone N\/A$/);
  assert.doesNotMatch(await run(() => document.querySelector("#app").textContent), /NaN|undefined/);
});
page("nothing was dropped: every switch, box and button of 1.9.1 is still there and can be reached", async ({ run }) => {
  const missing = await run((ids) => { M.more = { custom: [{ id: "a", name: "Night", kind: "level", below: true, level: 90, min: 0, on: true, sound: "bell", screen: "blue" }], ownLevels: true, screenShare: false, albatross: true, insulin: [[Date.now() - 3600e3, 2]] };
    M.cam = { canCapture: true, capturedAt: 1, adbWifi: { allowed: true, on: false, developer: true } }; paint(); return ids.filter((q) => !document.querySelector(q)); },
    ["on", "dnd", "soundHigh", "volHigh", "soundLow", "volLow", "vibrate", "keyStop", "repeat", "quiet", "test", "testlow", "hoursKey", "hoursMode", "insideMode", "outsideMode", "hoursStart", "hoursEnd", "hoursSave", "fallOn", "fallRate", "testFall", "sportLen", "sportGo", "eatNow", "eatTarget", "eatPerG", "eatSport", "eatRound", "eatOut",
      "ownName", "ownKind", "ownLevel", "ownWhere", "ownPlaceName", "ownHere", "ownMap", "ownDisplay", "ownScreen", "ownSound", "ownQuiet", "ownMessage", "ownAdd", "lookKey", "lkPrev", "lkFree", "lkCanvas", "lkSnap", "lkPal", "lkTitle", "lkMsg", "lkBg", "lkBg2", "lkFg", "lkBtn", "lkBtnText", "lkBlink", "lkSize", "lkRing", "lkStop", "lkAddBtn", "lkVolUp", "lkVolDown", "lkShowStop", "lkSnooze", "lkFont", "lkTitleSize", "lkBtnSize", "lkBtnShape", "lkStopMode", "lkVib", "lkRule", "lkEat", "lkAgo", "lkHint", "lkOpen", "lkClock", "lkGraph", "lkBright", "lkTorch", "lkTry", "lkNTitle", "lkNText", "lkNColor", "lkNPop", "lkNVib", "lkNSound", "lkNTimeout", "lkNBig", "lkNSticky", "lkPop", "lkSave",
      "alarmHigh", "alarmNodata", "lvUrgent", "lvUnder", "lvUnderMin", "lvHigh", "lvHold", "lvNodata", "lvSave", "lvReset", "aod", "aodSize", "aodY", "aodDim", "aodArrow", "aodTime", "aodColour", "aodShift", "preview", "live", "unit", "fxOn", "camapsCompanion", "camapsBlackout", "peerWake", "peerForget", "peerOutside", "peerOutsideSave", "spareNotesNow", "peerAdbOn", "peerAdbOff", "peerUpdate", "camapsSignal", "adbWifi", "captureChart", "clearChart", "chartCapture", "screenShare", "notificationShare", "pcoff", "pcscan", "carbsOn", "carbsGem", "carbsGemSave", "carbsKey", "carbsKeySave", "check", "alb", "grRange", "fullOpen", "setupMore"].map((x) => "#" + x).concat("[data-snd=soundHigh]", "[data-snd=soundLow]", "[data-own-edit]", "[data-own-look]", "[data-own-on]", "[data-own-del]", "[data-ask=screenReader]"));
  assert.deepEqual(missing, []);
  const lost = await run(() => [...document.querySelectorAll("section[data-page]")].map((s) => s.dataset.page).filter((n) => ![...document.querySelectorAll("[data-open]")].some((b) => b.dataset.open === n))); assert.deepEqual(lost, [], "every page has a row that opens it");
});
page("pages: a row opens one, Back and the phone's back key close it, each tab stays where it was", async ({ run, tap }) => {
  await run(() => document.querySelector("[data-tab=phones]").click()); await run(() => scrollTo(0, 60)); await wait(100); await tap("[data-open='Always-on display']"); await wait(350);
  assert.deepEqual(await run(() => [...document.querySelectorAll("section:not([hidden])")].map((s) => s.dataset.page)), ["Always-on display"]); assert.equal(await run(() => scrollY), 0);
  assert.equal(await run(() => goBack()), true); assert.equal(await run(() => [...document.querySelectorAll("section:not([hidden])")].length), 0); assert.ok(await run(() => scrollY) >= 0);
  assert.equal(await run(() => goBack()), true, "to the first page"); assert.equal(await run(() => document.body.dataset.view), "today"); assert.equal(await run(() => goBack()), false, "then out of the app");
});
page("German: every text of every page has its translation, and the numbers stay the same", async ({ run }) => {
  const left = await run(() => { M.read(118); M.more = { custom: [{ id: "a", name: "Zzname", kind: "level", below: true, level: 90, min: 0, on: true, sound: "bell", screen: "blue" }], ownLevels: true, sugarEatenAt: Date.now() - 36e5, sportUntil: Date.now() + 36e5 }; M.cam = { canCapture: true, capturedAt: 1, adbWifi: { allowed: true, on: false, developer: true } }; paint();
    for (const f of [() => { M.error = "Zz"; M.perms = { exact: false, dnd: false, overlay: false, notifications: false, fullscreen: false, battery: false, notifaccess: false }; }, () => { M.perms = {}; M.error = ""; M.on = false; }, () => { M.on = true; M.read(50); }, () => { M.read(300); M.alarming = true; }, () => { M.alarming = false; M.ahead += 30 * 60e3; }, () => { M.read(130); M.perms = { aod: false, notifaccess: false }; M.listening = false; },
      () => { M.listening = true; M.perms = {}; M.cam = { enabled: false }; }, () => { M.cam = { companion: true, peer: { qr: "x", code: "1234", heardAt: Date.now() - 6e4 } }; }, () => { M.cam = { peer: {} }; }, () => { M.cam = { peer: { pending: true } }; }, ...["Asking the spare phone", "The spare phone looks for the update", "The spare phone loads Gluco 1.14.0: 40 %", "The spare phone loads Gluco 1.14.0", "Tap Install once on the spare phone", ""].map((update) => () => { M.cam = { peer: { paired: true, version: "1.13.0", update } }; }), () => { M.more = { lock: { unit: "mgdl" }, update: { current: "1.9.1", latest: "1.10.0", note: "" } }; }]) { f(); paint(); }
    showSetup(); showRange(); showPin({ s: { kind: "meal", start: 1, units: 2, carbs: 30, confirmed: true, parts: {} } }); openFull(); note("Alarm levels saved"); for (const t of ["Gluco on the spare phone is now 1.14.0", "The spare phone already has the newest Gluco: 1.13.0", "The update on the spare phone didn't work. Try again", "The spare phone needs Gluco 1.13.0 first: install it there once by hand", "The spare phone didn't say that the update is done. Look at it there"]) note(t); return [...I18N.miss].filter((x) => !/Zz/.test(x)); });
  assert.deepEqual(left, []); assert.match(await run(() => document.querySelector("#tabs").innerText), /Heute[^]*Alarme[^]*Telefone/); assert.match(await run(() => document.querySelector(".now").innerText), /130/);
}, { lang: "de-DE" });
page("with a finger on the screen: new value, its age, no connection, old reading and alarm still appear at once", async ({ run, until, touch }) => {
  await run(() => { scrollTo(0, 150); }); await wait(300);
  await touch("touchStart", 200, 500);
  await run(() => { window.SVG = document.querySelector("#smallChart .sc-scroll svg"); M.read(187); });
  assert.ok(await until(() => document.querySelector(".now b").textContent === "187", 1500), "new value within 1.5 s"); assert.match(await run(() => document.querySelector(".now .age").textContent), /just now/);
  await run(() => { M.ahead += 5 * 60e3; }); assert.ok(await until(() => /5 min ago/.test(document.querySelector(".now .age").textContent), 1500), "its age");
  await run(() => { M.error = "can't reach it"; }); assert.ok(await until(() => /doesn’t answer/.test(document.querySelector("#notes .warn")?.textContent), 1500), "no connection");
  await run(() => { M.perms = { exact: false }; paint(); }); assert.ok(await until(() => /may not ring/.test(document.querySelector("#notes .miss")?.textContent), 1500), "a permission taken away");
  await run(() => { M.ahead += 16 * 60e3; }); assert.ok(await until(() => /Old reading/.test(document.querySelector(".now .say").textContent) && document.querySelector("#hero").classList.contains("stale") && !document.querySelector(".arr"), 1500), "an old value says so and has no arrow");
  await run(() => { M.read(52); M.alarming = true; }); assert.ok(await until(() => /Alarm ringing/.test(document.querySelector(".now .say").textContent) && document.querySelector("#hero").classList.contains("urgent") && !!document.querySelector("#stop"), 1500), "alarm and its Stop button");
  assert.equal(await run(() => SVG.isConnected), true, "the graph waits for the finger");
  await touch("touchEnd"); assert.ok(await until(() => !SVG.isConnected, 1500), "and is drawn when it is gone");
  await run(() => { document.querySelector("#stop").click(); }); assert.ok(await until(() => !document.querySelector("#stop"), 1500), "Stop works");
});
page("while something is typed the values stay fresh, and the text stays", async ({ run, until, send }) => {
  await run(show, "alarms", "Alarm levels"); await run(() => { const e = document.querySelector("#lvUnder"); e.scrollIntoView({ block: "center" }); e.focus(); e.select(); }); await send("Input.insertText", { text: "8" });
  await run(() => { M.read(290); }); assert.ok(await until(() => document.querySelector(".now b").textContent === "290" && /290/.test(document.querySelector("#strip").innerText), 1500), "the new value is there, and a high one says so on this page too");
  await run(() => { M.read(77); paint(); }); await send("Input.insertText", { text: "5" }); await wait(200);
  assert.deepEqual(await run(() => [document.activeElement.id, document.querySelector("#lvUnder").value]), ["lvUnder", "85"]);
  await run(() => { document.activeElement.blur(); paint(); }); assert.equal(await run(() => document.querySelector("#lvUnder").value), "85", "also after leaving the box");
  await run(() => { document.querySelector("#lvUnder").value = "20"; document.querySelector("#lvSave").click(); }); assert.ok(await until(() => document.querySelector("#lvUnder").value === "60", 1500), "after saving it shows what is really set");
  await run(() => { document.querySelector("#lvUnder").value = "20"; document.querySelector("#lvSave").click(); }); assert.ok(await until(() => document.querySelector("#lvUnder").value === "60", 1500), "also when that didn't change");
});
page("switches show what is really set, the open page and a half-filled alarm stay", async ({ run, until }) => {
  await run(() => { M.refuse = true; document.querySelector("#dnd").click(); }); assert.equal(await run(() => document.querySelector("#dnd").checked), false); assert.ok(await until(() => document.querySelector("#dnd").checked, 1500), "refused: back on");
  await run(() => { M.refuse = false; document.querySelector("#dnd").click(); }); await wait(500); assert.equal(await run(() => document.querySelector("#dnd").checked), false, "saved: off");
  await run(show, "alarms", "Your own alarms"); await run(() => { const n = document.querySelector("#ownName"); n.value = "Before bed"; n.dispatchEvent(new Event("input", { bubbles: true })); });
  for (let i = 0; i < 3; i++) await run((n) => { M.read(120 + n); paint(); }, i);
  assert.equal(await run(() => document.querySelector("section:not([hidden])").dataset.page), "Your own alarms"); assert.equal(await run(() => document.querySelector("#ownName").value), "Before bed");
  await run(() => document.querySelector("#ownAdd").click()); await wait(500); assert.equal(await run(() => document.querySelector("#ownName").value), "", "saved: the form is empty again"); assert.equal(await run(() => M.log.at(-1).custom[0].name), "Before bed");
});
page("button sounds are the struck ones, and never during an alarm", async ({ run, until, tap }) => {
  assert.equal(await run("typeof TUNES"), "undefined"); await run(show, "alarms", ""); await tap("#on + i"); assert.ok(await until(() => M.tones > 0, 1500), "a press is heard");
  await run(() => { M.alarming = true; paint(); M.tones = 0; note("x", "bad"); document.querySelector("[data-tab=phones]").click(); }); await wait(300); assert.equal(await run(() => M.tones), 0);
});
// spare phone care (Caretaker.kt)
const careOf = (o) => ({ on: true, log: [], needs: "", way: "", silent: false, ...o });
page("the care for the spare phone: its battery, what it needs, what was done, one switch", async ({ run }) => {
  const text = () => run(() => { openPage("Two phones"); return document.querySelector('[data-page="Two phones"]').innerText.replace(/\s+/g, " "); });
  const say = (c) => run((c) => { const n = Date.now(); if (c.report) c.report.at = n - 12e4; for (const x of [...c.log, ...(c.report?.log || [])]) x.at = n - x.at; M.more = { care: c }; paint(); }, c);
  await say(careOf({ report: null })); assert.match(await text(), /Not known yet\. The spare phone needs Gluco 1\.10\.0/);
  await say(careOf({ log: [{ at: 1e5, p: "address", d: "search", ok: -1 }], report: { level: 14, charging: false, needs: "reader", log: [{ at: 5e5, p: "listener", d: "restart", ok: 1 }, { at: 9e5, p: "zz", d: "zz", ok: 0 }] } }));
  let x = await text(); for (const w of [/Not charging · 2 min ago ?14 %/, /Its screen reader is off/, /Not found at its address.*Looked for it on the Wi-Fi.*Didn’t help/, /Started listening again.*Works again/, /Something else/, /never an alarm/]) assert.match(x, w);
  assert.equal(await run(() => document.querySelectorAll('[data-page="Two phones"] div.row.bad').length), 2, "low and needing someone stand out");
  await say(careOf({ way: "offline", report: { level: 80, charging: true, needs: "", log: [] } })); x = await text(); assert.match(x, /This phone has no internet/); assert.match(x, /Nothing was needed yet/);
  await run(() => { const f = Gluco; window.Gluco = new Proxy({}, { get: (_, p) => p === "careOn" ? (v) => { M.care = v; } : f[p] }); });
  await say(careOf({ on: false, report: null })); assert.doesNotMatch(await text(), /WHAT THE CARE DID|What the care did/i);
  await run(() => { M.cam = { companion: true, peer: { qr: "x", code: "1234", heardAt: Date.now() - 6e4 } }; }); await say(careOf({ own: { level: 9, charging: false }, needs: "locked" })); x = await text(); assert.match(x, /tells the main phone when it can’t/); assert.match(x, /9 %/); assert.match(x, /Unlock it once/);
});
page("battery protection: one switch on the spare phone, and the main phone says that it rests and can end it", async ({ run }) => {
  const text = () => run(() => document.querySelector("#app").textContent), say = (c) => run((c) => { if (c.report) c.report.at = Date.now(); M.more = { care: c }; paint(); }, c);
  await run(() => { window.DID = []; for (const p of ["peerGuardOff", "guardOn"]) window.Gluco[p] = (v) => { DID.push([p, v === undefined ? 1 : v]); }; });
  await say(careOf({ report: { level: 9, charging: false, guard: true, needs: "", log: [] } })); assert.match(await text(), /It rests until 80 %, so that it doesn’t switch off\. No pump values/); await run(() => document.querySelector("#peerGuardOff").click());
  await say(careOf({ report: { level: 50, charging: false, needs: "", log: [] } })); assert.equal(await run(() => !!document.querySelector("#peerGuardOff, #guardOn")), false);
  await run(() => { M.cam = { companion: true, peer: { qr: "x", code: "1234" } }; }); await say(careOf({ guard: true, own: { level: 9, charging: false, guard: true } })); assert.match(await text(), /Glucose alarms still ring/); assert.equal(await run(() => document.querySelector("#guardOn").checked), true);
  await run(() => document.querySelector("#guardOn").click()); assert.deepEqual(await run(() => DID), [["peerGuardOff", 1], ["guardOn", false]]);
});
page("the care in German", async ({ run }) => {
  const miss = await run(() => { for (const cam of [{}, { companion: true, peer: { qr: "x", code: "1234", heardAt: Date.now() - 6e4 } }]) for (const way of ["none", "offline", "asleep"]) { M.cam = cam;
    const log = Object.keys(CARE_WRONG).flatMap((p) => Object.keys(CARE_DID).concat("itself").map((d, i) => ({ at: Date.now(), p, d, ok: i % 3 - 1 }))), needs = Object.keys(CARE_NEED).join();
    for (let i = 0; i < log.length; i += 12) { M.more = { care: { on: true, way, needs, log: log.slice(i, i + 12), own: { level: 9, charging: !i, guard: !i }, report: { at: Date.now(), level: 9, charging: !i, guard: !i, needs, log: [] } } }; paint(); } M.more = { care: { on: true, way, needs: "", log: [], own: {}, report: null } }; paint(); }
    M.cam = {}; M.more = { care: { on: true, way: "", needs: "", log: [], report: { at: Date.now() - 12e4, level: 50, charging: false, needs: "", log: [] } } }; paint(); openPage("Two phones");
    return [[...I18N.miss], document.querySelector('[data-page="Two phones"]').innerText.replace(/\s+/g, " ")]; });
  assert.deepEqual(miss[0], []); assert.match(miss[1], /Lädt nicht · vor 2 min/);
}, { lang: "de-DE" });

// an entry in CamAPS that was stopped or that nothing proves: never called given, and a stopped one shows only what CamAPS reported
const ENTRIES = () => { const t = Date.now() - 20 * 60e3, e = (o) => ({ start: t, end: t, kind: "meal", carbs: 30, carbsFirst: 30, calculated: 3, units: 3, addedByPatient: 0, corrections: 0, delivering: 3, planned: null, short: false, confirmed: false, deliveredAt: null, typing: false, trail: [], parts: {}, glucose: 140, ...o });
  M.cam = { entries: { sessions: [e({}), e({ start: t - 36e5, end: t - 36e5, short: true, delivering: 1.1 }), e({ start: t - 72e5, end: t - 72e5, deliveredAt: t - 72e5, confirmed: true, planned: 3, units: 1.2, carbs: null, carbsSet: 30 }), e({ start: t - 108e5, end: t - 108e5, deliveredAt: t - 108e5, confirmed: true, units: 2.5 })], patientUnitsToday: 3.7, addedByPatientToday: 0, count: 2 } }; };
for (const [lang, want] of [["en", ["not confirmed", "1.1 U seen", "stopped or left, not confirmed", "1.2 of 3 U", "stopped, partly given", "30 g typed", "given"]], ["de", ["nicht bestätigt", "1.1 U gesehen", "gestoppt oder verlassen, nicht bestätigt", "1.2 von 3 U", "gestoppt, teilweise gegeben", "30 g getippt", "gegeben"]]])
  page("entries in CamAPS: stopped and unproven ones say so, " + lang, async ({ run }) => {
    const text = await run(() => { document.querySelector("[data-tab=more]")?.click(); openPage("Meals and graph"); return document.querySelector("#app").innerText; });
    for (const w of want) assert.ok(text.includes(w), `${w} in: ${text.slice(0, 900)}`);
    assert.ok(!/maybe cancelled|not seen as given/.test(text));
  }, { first: ENTRIES, lang });

// ---------- the animated guides (guides.js, played by guide.js) ----------
const ASSETS = path.join(__dirname, "../android/gluco/src/main/assets"), JAVA = path.join(__dirname, "../android/gluco/src/main/java/io/github/albatrossassistent/gluco");
test("the guide player is the same file as in Shortcuts", () => { for (const f of ["guide.js", "guide.css"]) assert.equal(fs.readFileSync(path.join(ASSETS, f), "utf8").replace(/\r/g, ""), fs.readFileSync(path.join(__dirname, "../android/shortcuts/src/main/assets", f), "utf8").replace(/\r/g, ""), f); });
test("the photo guide says what the window over CamAPS says, in both languages", () => {
  const src = ["CarbCard.kt", "CamapsScreen.kt"].map((f) => fs.readFileSync(path.join(JAVA, f), "utf8")).join("\n"), de = fs.readFileSync(path.join(ASSETS, "de.js"), "utf8"), g = fs.readFileSync(path.join(ASSETS, "guides.js"), "utf8");
  for (const w of ["Carbs from photo", "Take photo", "Recognising the meal", "Estimate from the photo"]) { assert.ok(src.includes(`"${w}"`) && g.includes(`"${w}"`), w); const d = de.match(new RegExp(`"${w}": "([^"]+)"`))[1]; assert.ok(src.includes(`"${d}"`), d); }
  assert.ok(src.includes("entered. Check it, then go on in CamAPS.")); assert.ok(src.includes("g of it"));
});
test("the alarm guide's times are those of the code", () => {
  const k = fs.readFileSync(path.join(__dirname, "../android/glucose/src/io/github/albatrossassistent/app/Glucose.kt"), "utf8"), n = (x) => +k.match(new RegExp(`const val ${x} = (\\d+)`))[1];
  assert.deepEqual(["DEF_URGENT", "DEF_UNDER", "DEF_UNDER_MIN", "DEF_HIGH", "DEF_HOLD", "DEF_NODATA", "DROP", "DROP_MIN", "URGENT_QUIET_MIN", "DEF_QUIET", "STALE_MIN"].map(n), [55, 70, 60, 250, 120, 120, 27, 30, 15, 60, 20]);
  assert.match(k, /"fallQuietUntil", now \+ 30 \* MIN/); assert.match(fs.readFileSync(path.join(JAVA, "SpareValues.kt"), "utf8"), /STALE = 30 \* 60_000L/);
});
const STILL = () => { const m = window.matchMedia.bind(window); window.matchMedia = (q) => (/reduced-motion/.test(q) ? { matches: true, addEventListener() {} } : m(q)); };
const guideOpen = async (run, name) => { await run(() => { M.log = []; document.querySelector("[data-tab=phones]").click(); document.querySelector('#phonesTab [data-open="Guides"]').click(); }); await wait(60); await run((n) => document.querySelector(`section[data-page="Guides"] [data-open="${n}"]`).click(), name); await wait(60); };
const guideFit = () => { const b = document.querySelector(".gu-stage").getBoundingClientRect(), out = [];
  for (const e of document.querySelectorAll(".gu-in > :not(.gu-dot), .gu-in span:not(.gu-dot)")) { const r = e.getBoundingClientRect(); if (r.width && (r.bottom > b.bottom + 1 || r.top < b.top - 1 || r.right > b.right + 1)) out.push(e.textContent); }
  const [k, n] = [...document.querySelectorAll(".gu-b")].map((x) => x.getBoundingClientRect()); if (Math.abs(k.top - n.top) > 1 || Math.abs(k.height - n.height) > 1) out.push("the buttons are not side by side"); if (n.bottom > innerHeight) out.push("the buttons are below the screen");
  const c = document.elementFromPoint(n.x + n.width / 2, n.bottom - 4); if (!c || !c.closest(".gu-b")) out.push("something covers the buttons"); if (document.documentElement.scrollWidth > innerWidth) out.push("wider than the page"); if (document.querySelector(".gu-in .off")) out.push("something stays hidden"); return out; };
const SHOTS = process.env.GUIDE_SHOTS;
for (const o of [{ theme: "light", width: 372, height: 800 }, { theme: "dark", width: 372, height: 800, lang: "de-DE" }, { theme: "light", width: 320, height: 640, lang: "de-DE" }, { theme: "dark", width: 320, height: 640 }])
  page(`every guide, step by step, without animations: ${o.lang ? "German" : "English"}, ${o.theme}, ${o.width} wide`, async ({ run, send }) => {
    const names = await run(() => GUIDES.map((x) => x.name)); assert.equal(names.length, 5);
    for (const [gi, name] of names.entries()) {
      await guideOpen(run, name); const n = await run(() => document.querySelectorAll(".gu-bars i").length); assert.ok(n >= 3 && n <= 6, name);
      for (let i = 0; i < n; i++) {
        await wait(40); const s = await run(() => ({ say: document.querySelector(".gu-say").textContent, all: document.querySelector(".gu-in").textContent })), at = `${name} ${i + 1}`;
        assert.deepEqual(await run(guideFit), [], at); assert.ok(s.say.length > 10 && s.say.length < 115, at + ": " + s.say.length);
        if (/\d/.test(s.all.replace(/Android 16/, "")) ) assert.match(s.all, /Example|Beispiel/, at + " is marked as an example");
        if (i === n - 1) assert.match(s.say, o.lang ? /gilt immer CamAPS oder die Pumpe/ : /always go by CamAPS or the pump/, at);
        if (gi === 1 && i === 1) assert.match(s.all, o.lang ? /um mindestens 27 mg\/dL in den letzten 30 Minuten/ : /by 27 mg\/dL or more in the last 30 minutes/, "the numbers in the right place");
        if (SHOTS) fs.writeFileSync(path.join(SHOTS, `${o.lang ? "de" : "en"}-${o.theme}-${o.width}-${gi + 1}${i + 1}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
        await run(() => document.querySelector(".gu-foot .main").click());
      }
      await wait(60); assert.equal(await run(() => VIEW.page), "Guides", "Done goes back to the list");
    }
    assert.deepEqual(await run(() => [...I18N.miss]), []); assert.deepEqual(await run(() => M.log), [], "nothing was set");
  }, { ...o, first: STILL });
page("the guides play to their end with animations, without a word to the phone", async ({ run, until }) => {
  await run(() => { window.CALLED = []; const g = window.Gluco; for (const f of ["peerWake", "peerScan", "careOn", "test", "preview", "set", "ask", "stop"]) { const was = g[f]; Object.defineProperty(g, f, { value: (...a) => { CALLED.push(f); return was && was(...a); }, configurable: true }); } });
  for (const name of ["The alarms", "The spare phone"]) {
    await guideOpen(run, name); const n = await run(() => document.querySelectorAll(".gu-bars i").length);
    for (let i = 0; i < n; i++) { assert.ok(await until(() => !document.querySelector(".gu-again").classList.contains("off"), 9000), name + " " + (i + 1)); assert.deepEqual(await run(guideFit), []); if (i < n - 1) await run(() => document.querySelector(".gu-foot .main").click()); }
    await run(() => goBack());
  }
  assert.deepEqual(await run(() => [...M.log, ...CALLED]), []);
});
page("the alarm guide says the levels this phone rings at", async ({ run }) => {
  await run(() => { M.rules = { urgent: 60, under: 80, underMin: 30, high: 220, hold: 90, nodata: 120 }; M.more = { quiet: 120 }; paint(); }); await wait(100); await guideOpen(run, "The alarms");
  const s = []; for (let i = 0; i < 5; i++) { await wait(40); s.push(await run(() => document.querySelector(".gu-in").textContent)); await run(() => document.querySelector(".gu-foot .main").click()); }
  assert.match(s[0], /under 60.*At once.*under 80.*After 30 min/); assert.match(s[1], /over 220.*After 1 h 30 min.*27 mg\/dL or more in the last 30/); assert.match(s[4], /15 min.*2 h/);
}, { first: STILL });
for (const finger of [false, true]) page(`an alarm closes an open guide at once and stays in front, ${finger ? "also with a finger on the screen" : "nothing touched"}`, async ({ run, until }) => {
  await guideOpen(run, "The alarms"); await run(() => { M.tones = 0; }); await wait(900); assert.equal(await run(() => M.tones), 0, "the guide is silent");
  await run((f) => { M.finger = f; M.read(50); M.alarming = true; }, finger);
  assert.ok(await until(() => { const b = document.querySelector("#stop"), r = b && b.getBoundingClientRect(); return !document.querySelector(".gu") && !VIEW.page && r && r.height > 40 && r.top >= 0 && r.bottom <= innerHeight && /50/.test(document.querySelector("#hero .val").innerText) && b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }, 1600), "gone, with the value and Stop alarm in sight");
  await run(() => openPage("The alarms")); await wait(100); assert.ok(await run(() => !document.querySelector(".gu")), "no guide opens while it rings");
  await run(() => { M.finger = false; M.alarming = false; M.read(120); }); await wait(1300); assert.ok(await run(() => !document.querySelector(".gu") && !VIEW.page), "and it doesn't come back by itself");
});
page("a new value goes on under a guide, back closes it", async ({ run, until }) => {
  await guideOpen(run, "The alarms"); await run(() => { window.WAS = document.querySelector(".gu-stage"); M.read(151); }); await wait(1300);
  assert.ok(await run(() => WAS.isConnected && S.last === 151), "the guide isn't drawn again"); await run(() => { M.read(64); }); assert.ok(await until(() => /64/.test(document.querySelector("#strip").innerText), 1500), "the real low value stands above it");
  assert.equal(await run(() => goBack() && VIEW.page), "Guides"); assert.ok(await run(() => !document.querySelector(".gu"))); assert.equal(await run(() => goBack() && VIEW.page + VIEW.tab), "phones");
});
