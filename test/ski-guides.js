"use strict";
// Moonbase Ski's animated guides (assets/guides.js): the player is the one of Shortcuts, every word of a scene is on the real page, everything can be read in
// German, and in a headless Chrome each guide plays to its end, fits a small phone and changes nothing.   node --test test/ski-guides.js   (SHOTS=folder: pictures)
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), vm = require("vm"), { spawn } = require("child_process"), { test } = require("node:test"), assert = require("node:assert/strict");
const DIR = path.join(__dirname, "../android/ski/src/main/assets"), CUTS = path.join(__dirname, "../android/shortcuts/src/main/assets"), KT = path.join(__dirname, "../android/ski/src/main/java/io/github/albatrossassistent/ski");
const read = (f, d = DIR) => fs.readFileSync(path.join(d, f), "utf8"), plain = (s) => s.replace(/\r\n/g, "\n");
const load = (lang) => { const w = {}, c = vm.createContext({ window: w, navigator: { language: lang }, document: { addEventListener() {} } }); vm.runInContext(read("guides-de.js"), c); vm.runInContext(read("guides.js"), c); return w; };
const parts = (l) => l.flatMap((p) => [p, ...parts(p.parts || [])]);

test("the player is the same as in Shortcuts, and the app serves every file", () => {
  for (const f of ["guide.js", "guide.css"]) assert.equal(plain(read(f)), plain(read(f, CUTS)), f);
  const files = /FILES = setOf\(([^)]*)\)/.exec(read("MainActivity.kt", KT))[1]; for (const f of ["guide.js", "guide.css", "guides.js", "guides.css", "guides-de.js"]) { assert.ok(files.includes(`"${f}"`), f); assert.ok(read("index.html").includes(`"${f}"`), f + " is loaded"); }
});
test("six guides of three to six steps, one or two short sentences each; what is hidden comes up, and every tap has its place", () => {
  const G = load("en-GB").Guides.all; assert.deepEqual([...G].map((g) => g.id), ["day", "car", "lock", "map", "route", "short"]);
  for (const g of G) { const S = g.steps(); assert.ok(S.length >= 3 && S.length <= 6, g.id);
    S.forEach((s, i) => { const at = `${g.id} ${i + 1}`, all = parts(s.scene), ids = new Set(all.map((p) => p.id).filter(Boolean)), used = s.play.filter((a) => !["wait", "toast"].includes(a[0]));
      assert.ok(s.say.length <= 95 && !/piste/i.test(s.say), `${at}: ${s.say.length}`); for (const a of used) assert.ok(ids.has(a[1]), `${at}: ${a}`);
      for (const p of all.filter((p) => p.off)) assert.ok(used.some((a) => ["show", "type"].includes(a[0]) && a[1] === p.id), `${at}: ${p.id} stays hidden`);
      for (const [, id] of used.filter((a) => a[0] === "hide")) assert.ok(all.some((p) => p.k === "group" && p.parts[0].k === "swap" && p.parts.some((q) => q.id === id)), `${at}: ${id} leaves a hole`); }); }
});
test("the words of the scenes are the ones of the real pages", () => {
  const ski = ["app.js", "places.js", "ways.js"].map((f) => read(f)).join("\n") + read("Front.kt", KT), cuts = ["catalog.js", "ready.js", "app.js"].map((f) => read(f, CUTS)).join("\n");
  // names, numbers and lines that a page puts together from made-up things
  const made = [/^[\d.,:%]+$/, /^[\d.,:]+ (km\/h|km|min)$/, /^Slope \d+$/, /^(Run \d+, )?\d\d:\d\d, [\d.]+ km(, top \d+ km\/h)?(, (doesn't count|corrected by you))?$/, /^\d\d:\d\d · \d+ km\/h · [\d,]+ m$/, /^Run \d$/, /^Moon Hut$/, /^Moonlift$/, /^On Moonlift, \d:\d\d$/, /^To Moon Hut$/, /^Slope, \d+ m away$/, /^(British|American) \d$/, /^Sent “On a lift” to Moonbase Shortcuts\.$/, /^Downloads by itself over Wi-Fi, (49|13) MB$/, /^On this phone, (49|13|91) MB$/, /^91 MB\. Without it those mountains need internet$/, /^Take slope 7, the blue one\.$/, /^Android 14 and newer ask you for that$/, /^From Where I am$/];
  for (const g of load("en").Guides.all) g.steps().forEach((s, i) => { const T = [...parts(s.scene).flatMap((p) => [p.text, p.small, p.value]), ...s.play.filter((a) => ["type", "toast"].includes(a[0])).map((a) => a.at(-1))].filter(Boolean), where = g.id === "short" && i < 4 ? cuts : ski;
    for (const t of T) assert.ok(made.some((r) => r.test(t)) || where.includes(t) || where.includes(t.replace(/"/g, '\\"')), `${g.id} ${i + 1}: “${t}” is on no page`);
    for (const [, q] of s.say.matchAll(/“([^”]+)”/g)) assert.ok((g.id === "short" ? cuts + ski : ski).includes(q), `${g.id} ${i + 1}: ${q}`); });
  for (const t of ["MB = { alps: 49, land: 25, europe: 91, lifts: 13 }", '" MB. Without it those mountains need internet"', '"Where I am"', '"From " + esc(a.name)', '["lifton", "On a lift"]', "British", "American"]) assert.ok(ski.includes(t), t);
});
test("everything can be read in German; words from Shortcuts are the ones of its German pages", () => {
  const w = load("de-AT"), DE = w.GUIDES_DE, need = new Set([...(read("guides.js") + read("guide.js").replace(/\bt\("/g, 'T("')).matchAll(/\bT\("((?:[^"\\]|\\.)*)"/g)].map((m) => m[1])), C = require(path.join(CUTS, "de.js"));
  for (const s of need) assert.ok(DE[s], s); for (const s of Object.keys(DE)) assert.ok(need.has(s), "not used: " + s);
  for (const s of Object.keys(DE)) if (C[s]) assert.equal(DE[s], C[s], s);
  assert.equal(w.Guides.name, "Anleitungen"); assert.equal(load("en-US").Guides.name, "Guides"); assert.equal(load("den").Guides.name, "Guides");
  for (const g of w.Guides.all) for (const s of g.steps()) { assert.ok(s.say.length <= 118, s.say); for (const [, q] of s.say.matchAll(/„([^“]+)“/g)) assert.ok(Object.values(C).includes(q) || read("app.js").includes(q), q); }
});

// ---------- in a browser ----------
const CHROME = process.env.CHROME || ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium-browser", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => fs.existsSync(p));
const skip = (!CHROME && "no Chrome") || (typeof WebSocket === "undefined" && "needs Node 22"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NATIVE = `(() => { const calls = window.CALLS = [], F = { state: () => JSON.stringify({ rec: false, gps: true, online: true, version: "1", world: {}, backup: {} }), pref: () => "", areas: () => "[]", days: () => "[]", auto: () => JSON.stringify({ on: true, background: true }), front: () => "{}", motion: () => "{}", voices: () => JSON.stringify({ ready: true, list: [] }), nfc: () => "off" };
  window.Ski = new Proxy(F, { get: (o, k) => (...a) => { if (!["state", "pref", "areas", "days", "auto", "front", "motion", "voices", "nfc", "sugar", "checkMap", "nav"].includes(k)) calls.push(k); return o[k] ? o[k](...a) : ""; } }); })();`;
const PLAY = String.raw`(async (fast) => { const w = (n) => new Promise((r) => setTimeout(r, n)), bad = [], ok = (n, x) => { if (!x) bad.push(n); }, q = (s) => document.querySelector("#sheet " + s), n0 = CALLS.length;
  document.querySelector('#view [data-a="set"]').click(); await w(300); q('[data-a="guides"]').click(); await w(300); const box = () => q("*"), wide = (n) => ok(n + " is wider than the screen", document.querySelector("#sheet > div").scrollWidth <= innerWidth); wide("the list"); ok("six guides", document.querySelectorAll("[data-guide]").length === 6);
  for (const g of Guides.all) { q('[data-guide="' + g.id + '"]').click(); const steps = g.steps(); ok(g.id + " begins without Back", q(".gu-b").disabled);
    for (let i = 0; i < steps.length; i++) { const at = g.id + " " + (i + 1), hid = steps[i].play.filter((a) => a[0] === "hide").length;
      if (!fast) { for (let k = 0; k < 150 && q(".gu-again").classList.contains("off"); k++) await w(100); ok(at + " ends", !q(".gu-again").classList.contains("off")); } else await w(30);
      ok(at + ": hidden at the end", document.querySelectorAll(".gu-in .off").length === hid); wide(at);
      const st = q(".gu-stage").getBoundingClientRect(), out = [...document.querySelectorAll(".gu-in *:not(.gu-dot)")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && !e.closest(".off") && (r.right > st.right + 1 || r.left < st.left - 1 || r.bottom > st.bottom + 1 || r.top < st.top - 1 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline"); }); ok(at + " sticks out: " + (out[0] && out[0].className + " " + out[0].textContent), !out.length);
      const pin = [...document.querySelectorAll(".gu-pin")].map((e) => e.getBoundingClientRect()), hit = pin.some((a, k) => pin.some((b, m) => m > k && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)); ok(at + ": names on the map cover each other", !hit);
      if (window.SHOT) await SHOT(at); if (i < steps.length - 1) q(".gu-foot .main").click(); }
    q(".gu-foot .gu-b").click(); ok(g.id + " goes one back", document.querySelectorAll(".gu-bars .on").length === steps.length - 1); q(".gu-foot .main").click(); q(".gu-foot .main").click(); await w(50); ok(g.id + ": Done shows the list", !!q("[data-guide]")); }
  q('[data-guide="day"]').click(); await w(400); ok("back button", window.back() === true && !!q("[data-guide]")); await w(900); window.back(); ok("closed", document.querySelector("#sheet").hidden);
  const done = CALLS.slice(n0).filter((c) => c !== "locate"); ok("the app did: " + done, !done.length); return bad.join("\n") || "all guides play"; })`;
async function page(o) {
  const s = http.createServer((q, r) => { const u = new URL(q.url, "http://x"), f = path.join(DIR, u.pathname === "/" ? "index.html" : u.pathname); if (!fs.existsSync(f) || !fs.statSync(f).isFile()) { r.statusCode = 404; return r.end(); } r.setHeader("Content-Type", { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" }[path.extname(f)] || "text/plain"); r.end(fs.readFileSync(f)); });
  await new Promise((r) => s.listen(0, "127.0.0.1", r)); const prof = fs.mkdtempSync(path.join(os.tmpdir(), "moonbase-guides-")), ch = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=0", "--lang=" + o.lang, `--user-data-dir=${prof}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const url = await new Promise((ok, no) => { let t = ""; ch.stderr.on("data", (d) => { t += d; const m = /ws:\/\/[^\s]+/.exec(t); if (m) ok(m[0]); }); setTimeout(() => no(new Error("Chrome didn't start")), 20000).unref(); });
  const target = (await (await fetch(url.replace("ws:", "http:").replace(/\/devtools.*/, "/json"))).json()).find((t) => t.type === "page"), ws = new WebSocket(target.webSocketDebuggerUrl), wait = new Map(), errors = []; let id = 0;
  await new Promise((r) => (ws.onopen = r)); const send = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = async (e) => { const m = JSON.parse(e.data); if (m.id) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w[1](new Error(m.error.message)); else w[0](m.result); } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    else if (m.method === "Runtime.bindingCalled") { fs.writeFileSync(path.join(process.env.SHOTS, `${o.name}-${m.params.payload.replace(" ", "-")}.png`), Buffer.from((await send("Page.captureScreenshot")).data, "base64")); await send("Runtime.evaluate", { expression: "window.shotDone()" }); } };
  try {
    await send("Runtime.enable"); await send("Page.enable"); await send("Emulation.setDeviceMetricsOverride", { width: o.width, height: 780, deviceScaleFactor: 2, mobile: true }); if (o.still) await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `Object.defineProperty(navigator, "language", { get: () => "${o.lang}" });` + NATIVE + (process.env.SHOTS ? "window.SHOT = (n) => new Promise((r) => { window.shotDone = r; shot(n); });" : "") }); if (process.env.SHOTS) await send("Runtime.addBinding", { name: "shot" });
    await send("Page.navigate", { url: `http://127.0.0.1:${s.address().port}/?theme=${o.theme || "dark"}` }); await sleep(1500);
    const r = await send("Runtime.evaluate", { expression: PLAY + `(${!!o.still})`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); assert.deepEqual(errors, []); return r.result.value;
  } finally { ws.close(); ch.kill(); await new Promise((r) => (ch.exitCode !== null ? r() : ch.on("close", r))); s.close(); try { fs.rmSync(prof, { recursive: true, force: true }); } catch {} }
}
for (const o of [{ name: "light", lang: "en-GB", width: 393, theme: "light" }, { name: "german", lang: "de-DE", width: 393 }]) test(`every guide plays to its end (${o.name}), and the app does nothing`, { skip, timeout: 240000 }, async () => assert.equal(await page(o), "all guides play"));
for (const o of [{ name: "small", lang: "en-GB", width: 320, still: true }, { name: "small-german", lang: "de-DE", width: 320, still: true, theme: "light" }]) test(`without animations each step shows its end, on a very small phone (${o.name})`, { skip, timeout: 120000 }, async () => assert.equal(await page(o), "all guides play"));
