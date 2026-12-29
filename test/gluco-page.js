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
  const M = window.M = { last: 142, lag: 60e3, alarming: false, error: "", refuse: false, finger: false, rules: { urgent: 55, under: 70, underMin: 60, high: 250, hold: 120, nodata: 120 }, on: true, dnd: true, log: [], tones: 0 };
  const real = Date.now.bind(Date), start = real(); M.ahead = 0; Date.now = () => real() + M.ahead; M.at = start - M.lag;
  const rs = []; for (let i = 600; i > 0; i--) rs.push([start - M.lag - i * 300e3, Math.round(140 + 40 * Math.sin(i / 15))]);
  M.read = (v) => { M.last = v; M.at = Date.now(); rs.push([M.at, v]); };
  const o = (value) => ({ value, seenAt: start - 180e3, spare: true });
  const state = () => ({ on: M.on, dnd: M.dnd, listening: true, now: Date.now(), last: M.last, lastAt: M.at, readings: [...rs, [M.at, M.last]].slice(-60), rules: M.rules, defaults: {}, alarming: M.alarming, kind: "low", eatG: null,
    perms: { notifaccess: true, notifications: true, fullscreen: true, overlay: true, exact: true, dnd: true, battery: true, aod: true }, lock: { unit: "mgdl", hook: "x", pcAt: start }, sounds: { trill: "Rising trill", bell: "Bell" }, soundHigh: "trill", soundLow: "trill",
    custom: [], insulin: [], update: { current: "1.9.0" }, carbs: { on: true }, move: {},
    camapsScreen: { enabled: true, companion: false, inspected: start, readings: {}, latest: { activeInsulin: o(1.35), reservoirUnits: o(83), pumpBatteryPercent: o(60) }, latestTexts: {}, doing: "", log: [], canCapture: true, capturedAt: M.picture ? start : 0, entries: { sessions: [], count: 0, patientUnitsToday: 0 },
      wide: { chart: null, events: [], status: "", rates: { delivered: [], usual: [], readAt: start - 180e3 }, basal: { changes: [], added3h: 0, removed3h: 0 } },
      peer: { paired: true, sentAt: M.error ? start - 5 * 3600e3 : Date.now(), error: M.error, dataAt: Date.now(), dataValues: true, doing: "", doingAt: start } } });
  const set = (j) => { const x = JSON.parse(j); M.log.push(x); if (M.refuse) return; if ("dnd" in x) M.dnd = x.dnd; if ("on" in x) M.on = x.on; if (x.levels) M.rules = { ...M.rules, under: Math.max(60, x.levels.under), urgent: x.levels.urgent }; };
  window.Gluco = new Proxy({ state: () => JSON.stringify(state()), tick: () => [M.last, M.at, M.alarming, M.error].join("/"), history: (a, b) => JSON.stringify(rs.filter(([t]) => t >= a && t <= b)), set, spareNotes: () => "[]", sparePicture: () => "", quiet: () => false, touching: () => M.finger, here: () => "{}", stop: () => (M.alarming = false), chartImage: () => M.picture },
    { get: (t, p) => (p in t ? t[p] : () => {}) });
  const cs = AudioContext.prototype.createBufferSource; AudioContext.prototype.createBufferSource = function () { M.tones++; return cs.call(this); };
}
let ch, server, base, port, profile, cdp;
async function open() {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json(), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => ws.once("open", r));
  let id = 0; const asked = new Map(), errors = [];
  ws.on("message", (m) => { const j = JSON.parse(m); if (j.id) { asked.get(j.id)(j); asked.delete(j.id); } else if (j.method === "Runtime.exceptionThrown") errors.push(j.params.exceptionDetails.exception?.description || j.params.exceptionDetails.text); });
  const send = (method, params = {}) => new Promise((ok, no) => { asked.set(++id, (j) => (j.error ? no(new Error(method + ": " + j.error.message)) : ok(j.result))); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (f, ...args) => { const r = await send("Runtime.evaluate", { expression: typeof f === "string" ? f : `(${f})(${args.map((a) => JSON.stringify(a)).join()})`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  await send("Runtime.enable"); await send("Page.enable"); await send("Emulation.setDeviceMetricsOverride", { width: 400, height: 800, deviceScaleFactor: 2, mobile: true }); await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(${phone})()` }); await send("Page.navigate", { url: base + "/gluco.html?theme=dark" });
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
const page = (name, f) => test(name, { skip, timeout: 60000 }, async () => { const p = await open(); try { await f(p); assert.deepEqual(p.errors, [], "no script errors"); } finally { await p.close(); } });

for (const tab of ["Alarms", "Display", "Connections"]) page("scrolling with a finger, " + tab + ": it never jumps while new values come in, also on a slow phone", async ({ run, swipe, send }) => {
  await run((t) => document.querySelector(`[data-settings-group=${t}]`).click(), tab); await send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await run(() => { window.POS = []; window.KEEP = [...document.querySelectorAll("#app section")]; const f = () => { POS.push(Math.round(-document.querySelector(".glu-groups").getBoundingClientRect().top));      // where things are on the screen, not the browser's scroll number: that one is corrected when a line above gets shorter
      requestAnimationFrame(f); }; f();
    let i = 0; window.FEED = setInterval(() => { M.read(140 + (i++ % 9)); paint(); }, 120); });
  for (let i = 0; i < 3; i++) { await swipe(-600, 450); await wait(300); }
  await wait(900);
  const down = await run(() => { const p = POS; POS = []; return p; }), back = down.slice(1).map((y, i) => y - down[i]).filter((d) => d < -2);
  assert.ok(down.at(-1) - down[0] > 1000, `scrolled down by ${down.at(-1) - down[0]}`); assert.deepEqual(back, [], "never back up on the way down");
  await swipe(600, 450); await wait(900);
  const up = await run(() => { clearInterval(FEED); return POS; }), jumps = up.slice(1).map((y, i) => y - up[i]).filter((d) => d > 2 || d < -200);
  assert.deepEqual(jumps, [], "nor on the way up");
  assert.equal(await run(() => KEEP.every((s) => s.isConnected)), true, "the sections are still the same ones");
});
for (const tab of ["Alarms", "Display", "Connections"]) page("resting in the middle of the page, " + tab + ": it stays exactly there over many redraws", async ({ run }) => {
  await run((t) => { document.querySelector(`[data-settings-group=${t}]`).click(); document.querySelector(".glu-groups").scrollIntoView(); scrollBy(0, 60); }, tab); await wait(300);
  const at = await run(() => document.querySelector("[data-settings]:not([hidden]) h2").getBoundingClientRect().top);
  for (let i = 0; i < 8; i++) { await run((n) => { M.read(150 + n * (n % 2 ? 9 : -9)); paint(); }, i); await wait(60); }
  const now = await run(() => document.querySelector("[data-settings]:not([hidden]) h2").getBoundingClientRect().top); assert.ok(Math.abs(now - at) < 1, `moved from ${at} to ${now}`);
});
page("at the end of the page, under a picture: it doesn't jump up when it is drawn again", async ({ run }) => {
  await run(() => { const c = document.createElement("canvas"); c.width = 400; c.height = 1400; const x = c.getContext("2d"); for (let i = 0; i < 1400; i += 7) { x.fillStyle = `hsl(${i},80%,50%)`; x.fillRect(0, i, 400, 7); } M.picture = c.toDataURL().split(",")[1]; document.querySelector("[data-settings-group=Connections]").click(); paint(); });
  await wait(500); await run(() => scrollTo(0, 1e6)); await wait(300); const at = await run(() => Math.round(scrollY));
  await run(() => { window.LOW = scrollY; const f = () => { LOW = Math.min(LOW, scrollY); requestAnimationFrame(f); }; f(); });
  for (let i = 0; i < 6; i++) { await run((n) => { M.read(150 + n); paint(); }, i); await wait(120); }
  const low = await run(() => Math.round(LOW)); assert.ok(at - low < 40, `jumped from ${at} up to ${low}`);
});
page("with a finger on the screen: new value, its age, no connection, old reading and alarm still appear at once", async ({ run, until, touch }) => {
  await run(() => { scrollTo(0, 150); }); await wait(300);
  await touch("touchStart", 200, 500);
  await run(() => { window.SVG = document.querySelector("#smallChart .sc-scroll svg"); M.read(187); });
  assert.ok(await until(() => document.querySelector(".now b").textContent === "187", 1500), "new value within 1.5 s"); assert.match(await run(() => document.querySelector(".now .sub").textContent), /just now/);
  await run(() => { M.ahead += 5 * 60e3; }); assert.ok(await until(() => /5 min ago/.test(document.querySelector(".now .sub").textContent), 1500), "its age");
  await run(() => { M.error = "can't reach it"; }); assert.ok(await until(() => /doesn’t answer/.test(document.querySelector("#app .warn")?.textContent), 1500), "no connection");
  await run(() => { M.ahead += 16 * 60e3; }); assert.ok(await until(() => /Old reading/.test(document.querySelector(".now .sub").textContent) && document.querySelector("#hero").classList.contains("stale") && !document.querySelector(".arr"), 1500), "an old value says so and has no arrow");
  await run(() => { M.read(52); M.alarming = true; }); assert.ok(await until(() => /Alarm ringing/.test(document.querySelector(".now .sub").textContent) && document.querySelector("#hero").classList.contains("urgent") && !!document.querySelector("#stop"), 1500), "alarm and its Stop button");
  assert.equal(await run(() => SVG.isConnected), true, "the graph waits for the finger");
  await touch("touchEnd"); assert.ok(await until(() => !SVG.isConnected, 1500), "and is drawn when it is gone");
  await run(() => { document.querySelector("#stop").click(); }); assert.ok(await until(() => !document.querySelector("#stop"), 1500), "Stop works");
});
page("while something is typed the values stay fresh, and the text stays", async ({ run, until, send }) => {
  await run(() => { document.querySelector("[data-settings-group=Alarms]").click(); const e = document.querySelector("#lvUnder"); e.scrollIntoView({ block: "center" }); e.focus(); e.select(); }); await send("Input.insertText", { text: "8" });
  await run(() => { M.read(201); }); assert.ok(await until(() => document.querySelector(".now b").textContent === "201", 1500), "the value on top is new");
  await run(() => { M.read(77); paint(); }); await send("Input.insertText", { text: "5" }); await wait(200);
  assert.deepEqual(await run(() => [document.activeElement.id, document.querySelector("#lvUnder").value]), ["lvUnder", "85"]);
  await run(() => { document.activeElement.blur(); paint(); }); assert.equal(await run(() => document.querySelector("#lvUnder").value), "85", "also after leaving the box");
  await run(() => { document.querySelector("#lvUnder").value = "20"; document.querySelector("#lvSave").click(); }); assert.ok(await until(() => document.querySelector("#lvUnder").value === "60", 1500), "after saving it shows what is really set");
  await run(() => { document.querySelector("#lvUnder").value = "20"; document.querySelector("#lvSave").click(); }); assert.ok(await until(() => document.querySelector("#lvUnder").value === "60", 1500), "also when that didn't change");
});
page("switches show what is really set, folded sections and a half-filled alarm stay", async ({ run, until }) => {
  await run(() => { M.refuse = true; document.querySelector("#dnd").click(); }); assert.equal(await run(() => document.querySelector("#dnd").checked), false); assert.ok(await until(() => document.querySelector("#dnd").checked, 1500), "refused: back on");
  await run(() => { M.refuse = false; document.querySelector("#dnd").click(); }); await wait(500); assert.equal(await run(() => document.querySelector("#dnd").checked), false, "saved: off");
  const fold = () => [...document.querySelectorAll("section")].find((s) => /^Alarm hours/.test(s.textContent)).classList.contains("shut");
  await run(() => { [...document.querySelectorAll("section > h2")].find((h) => h.textContent.trim() === "Alarm hours").click(); const n = document.querySelector("#ownName"); n.value = "Before bed"; n.dispatchEvent(new Event("input", { bubbles: true })); });
  for (let i = 0; i < 3; i++) await run((n) => { M.read(120 + n); paint(); }, i);
  assert.equal(await run(fold), true); assert.equal(await run(() => document.querySelector("#ownName").value), "Before bed");
  await run(() => document.querySelector("#ownAdd").click()); await wait(500); assert.equal(await run(() => document.querySelector("#ownName").value), "", "saved: the form is empty again"); assert.equal(await run(() => M.log.at(-1).custom[0].name), "Before bed");
  assert.equal(await run(() => document.querySelectorAll("section[data-settings] > h2 > :first-child svg, section[data-settings] > h2 > svg").length <= document.querySelectorAll("section[data-settings] > h2").length), true, "one picture per section");
});
page("button sounds are the struck ones, and never during an alarm", async ({ run, until, tap }) => {
  assert.equal(await run("typeof TUNES"), "undefined"); await tap("#dnd + i"); assert.ok(await until(() => M.tones > 0, 1500), "a press is heard");
  await run(() => { M.alarming = true; paint(); M.tones = 0; note("x", "bad"); document.querySelector("[data-settings-group=Display]").click(); }); await wait(300); assert.equal(await run(() => M.tones), 0);
});
