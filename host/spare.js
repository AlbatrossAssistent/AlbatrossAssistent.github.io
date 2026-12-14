// Phone at home: the screen of the phone at home that runs Moonbase Server (android/server), on any of your devices, with its
// touchscreen and buttons. Only for the PC's owner (guests never reach /pc/). This PC talks to the phone over Android's wireless
// debugging (adb, paired once with this PC; the phone keeps it on, see Gluco → Two phones), so it works while you're away:
//   POST /pc/spare/status                    -> { model, battery, charging, awake, app, camaps, w, h }
//   POST /pc/spare/screen { last }           -> { img: data URL (JPEG), w, h, hash, black } or { same: true } when nothing changed
//   POST /pc/spare/ui                        -> { w, h, nodes: [{ t, x, y, w, h, click }] } what's on screen as text, from Android's
//                                               accessibility tree: it works for apps that keep their screen out of screenshots
//   POST /pc/spare/input { t, ... }          t: tap {x, y} | long {x, y} | swipe {x, y, x2, y2, ms} | key {k} | text {text}
//        x, y are where on the screen, from 0 to 1. Touches and text in CamAPS FX (it doses insulin) need { confirm: true }:
//        without it the answer is 409 { camaps: true }, so the page asks you first.
const fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto");
const { execFile, spawn } = require("child_process");

const SERVER_APP = "io.github.albatrossassistent.server";   // how the phone at home is told apart from other phones adb can reach
const CAMAPS = /^com\.camdiab\./;
const KEYS = { back: 4, home: 3, recents: 187, power: 26, wake: 224, enter: 66, del: 67, volup: 24, voldown: 25, up: 19, down: 20, left: 21, right: 22, tab: 61, escape: 111 };

function findAdb() {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const exe = process.platform === "win32" ? "adb.exe" : "adb";
  for (const dir of [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(local, "Android", "Sdk")].filter(Boolean)) {
    const p = path.join(dir, "platform-tools", exe); if (fs.existsSync(p)) return p;
  }
  for (const dir of (process.env.PATH || "").split(path.delimiter)) { const p = path.join(dir, exe); if (dir && fs.existsSync(p)) return p; }
  return null;
}
let ADB = undefined;
const adbBin = () => (ADB === undefined || ADB === null ? (ADB = findAdb()) : ADB);
function adb(args, { ms = 15000, bin = false } = {}) {
  const exe = adbBin();
  if (!exe) return Promise.reject(Object.assign(new Error("This PC has no adb (Android platform-tools), so it can't reach the phone at home."), { code: 501 }));
  return new Promise((ok, fail) => execFile(exe, args, { windowsHide: true, timeout: ms, maxBuffer: 64e6, encoding: bin ? "buffer" : "utf8" }, (e, out, err) => {
    if (e) return fail(new Error((String(err || "").trim().split(/\r?\n/).filter(Boolean).pop() || e.message).slice(0, 300)));
    ok(out);
  }));
}

// ---------- which device is the phone at home ----------
let serial = "", findP = null;
const devices = async () => (await adb(["devices"], { ms: 10000 })).split(/\r?\n/).slice(1).map((l) => l.split("\t")).filter((x) => x.length === 2 && x[1].trim() === "device").map((x) => x[0].trim());
async function isServer(s) { try { return /package:/.test(await adb(["-s", s, "shell", "pm", "path", SERVER_APP], { ms: 8000 })); } catch { return false; } }
async function find() {
  if (serial) { try { if ((await adb(["-s", serial, "get-state"], { ms: 6000 })).trim() === "device") return serial; } catch {} serial = ""; }
  if (findP) return findP;
  findP = (async () => {
    for (const s of await devices()) if (await isServer(s)) return (serial = s);
    // not connected: wireless debugging announces itself on the home network (its port changes when it's switched on again)
    let services = ""; try { services = await adb(["mdns", "services"], { ms: 8000 }); } catch {}
    const addrs = [...new Set([...services.matchAll(/_adb-tls-connect\._tcp\.?\s+([\d.]+:\d+)/g)].map((m) => m[1]))];
    for (const a of addrs) { try { await adb(["connect", a], { ms: 8000 }); } catch {} }
    for (const s of await devices()) if (await isServer(s)) return (serial = s);
    throw Object.assign(new Error("Can't reach the phone at home. Wireless debugging is probably off on it (it switches off when the phone restarts): turn it on from your phone in Gluco → Two phones, then try again."), { code: 503 });
  })().finally(() => { findP = null; });
  return findP;
}
const sh = async (cmd, o) => adb(["-s", await find(), "shell", cmd], o);

// ---------- status ----------
let size = null;   // the screen as the last picture had it (it turns with the phone), else what wm size says
async function status() {
  const out = await sh("getprop ro.product.model; wm size; dumpsys power | grep -m1 mWakefulness=; dumpsys window | grep -m1 mCurrentFocus; dumpsys battery | grep -m3 -E 'level:|AC powered:|USB powered:'", { ms: 15000 });
  const m = (re) => (out.match(re) || [])[1];
  const ws = m(/Override size: (\d+x\d+)/) || m(/Physical size: (\d+x\d+)/) || "";
  if (!size && ws) { const [w, h] = ws.split("x").map(Number); size = { w, h }; }
  const app = m(/mCurrentFocus=Window\{\S+ \S+ ([\w.]+)/) || "";
  return { model: (out.split(/\r?\n/)[0] || "").trim(), battery: Number(m(/level: (\d+)/)) || null, charging: /powered: true/.test(out), awake: m(/mWakefulness=(\w+)/) === "Awake", app, camaps: CAMAPS.test(app), w: size && size.w, h: size && size.h };
}
async function foreground() { try { return (((await sh("dumpsys window | grep -m1 mCurrentFocus", { ms: 8000 })).match(/mCurrentFocus=Window\{\S+ \S+ ([\w.]+)/)) || [])[1] || ""; } catch { return ""; } }

// ---------- the picture: PNG from the phone, made a smaller JPEG here (PowerShell's System.Drawing, kept running) ----------
let ps = null, psQueue = Promise.resolve(), psWait = null, psBuf = "";
function startPs() {
  ps = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "spare.ps1")], { windowsHide: true });
  ps.stdout.setEncoding("ascii");
  ps.stdout.on("data", (d) => { psBuf += d; let i; while ((i = psBuf.indexOf("\n")) >= 0) { const line = psBuf.slice(0, i).trim(); psBuf = psBuf.slice(i + 1); const w = psWait; psWait = null; if (w) w(line); } });
  ps.on("exit", () => { ps = null; psBuf = ""; const w = psWait; psWait = null; if (w) w("err the picture helper stopped"); });
  ps.stdin.on("error", () => {});
}
function toJpeg(png, maxH = 1400, q = 60) {
  const job = psQueue.then(() => new Promise((ok) => {
    if (process.platform !== "win32") return ok(null);
    if (!ps) startPs();
    const t = setTimeout(() => { if (psWait) { psWait = null; try { ps.kill(); } catch {} ok(null); } }, 20000);
    psWait = (line) => { clearTimeout(t); const p = line.split(" "); ok(p[0] === "ok" ? { w: Number(p[1]), h: Number(p[2]), black: p[3] === "1", b64: p[4] } : null); };
    ps.stdin.write(`${maxH} ${q} ${png.toString("base64")}\n`);
  }));
  psQueue = job.catch(() => {});
  return job;
}
let stopT = 0;
const idleStop = () => { clearTimeout(stopT); stopT = setTimeout(() => { if (ps) try { ps.kill(); } catch {} }, 60000); };

async function screen(j) {
  const png = await adb(["-s", await find(), "exec-out", "screencap", "-p"], { ms: 20000, bin: true });
  if (!png || png.length < 100 || png.readUInt32BE(0) !== 0x89504e47) throw new Error("The phone sent no picture.");
  const hash = crypto.createHash("md5").update(png).digest("hex").slice(0, 16);
  size = { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
  if (j && j.last === hash) return { same: true, hash, w: size.w, h: size.h };
  idleStop();
  const jpg = await toJpeg(png, Math.max(480, Math.min(2400, Number(j && j.max) || 1400)), Math.max(30, Math.min(90, Number(j && j.q) || 60)));
  if (jpg) return { img: "data:image/jpeg;base64," + jpg.b64, w: size.w, h: size.h, hash, black: jpg.black };
  return { img: "data:image/png;base64," + png.toString("base64"), w: size.w, h: size.h, hash, black: false };
}

// ---------- what's on screen as text (Android's accessibility tree) ----------
const unxml = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
async function ui() {
  const f = "/sdcard/moonbase-ui.xml";
  const out = (await adb(["-s", await find(), "shell", `uiautomator dump ${f} >/dev/null 2>&1; cat ${f}; rm -f ${f}`], { ms: 25000, bin: true })).toString("utf8");
  if (!/<hierarchy/.test(out)) throw new Error("The phone didn't say what's on its screen (it may be changing right now): try again.");
  if (!size) await status().catch(() => {});
  const W = (size && size.w) || 1080, H = (size && size.h) || 2400, nodes = [];
  for (const m of out.matchAll(/<node\b[^>]*>/g)) {
    const a = (k) => { const r = new RegExp(`\\b${k}="([^"]*)"`).exec(m[0]); return r ? unxml(r[1]) : ""; };
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(a("bounds")); if (!b) continue;
    const [x1, y1, x2, y2] = b.slice(1).map(Number); if (x2 <= x1 || y2 <= y1) continue;
    const t = a("text") || a("content-desc"), click = a("clickable") === "true" || a("long-clickable") === "true", on = a("checked") === "true";
    if (!t && !click) continue;
    nodes.push({ t: t.slice(0, 200), x: x1 / W, y: y1 / H, w: (x2 - x1) / W, h: (y2 - y1) / H, click, on, edit: /EditText/.test(a("class")) });
  }
  return { w: W, h: H, nodes: nodes.slice(0, 400) };
}

// ---------- touches, buttons and text ----------
const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
async function input(j) {
  const t = String(j.t || "");
  if (!["tap", "long", "swipe", "key", "text"].includes(t)) return [400, { error: "Unknown input." }];
  if (t === "key" && !(j.k in KEYS)) return [400, { error: "Unknown button." }];
  // CamAPS FX doses insulin: a touch or typing there only when you said yes to it on your device
  if (t !== "key" && !j.confirm) { const app = await foreground(); if (CAMAPS.test(app)) return [409, { camaps: true, app, error: "CamAPS FX is open on the phone at home: a touch there can change insulin delivery." }]; }
  if (!size) await status().catch(() => {});
  const W = (size && size.w) || 1080, H = (size && size.h) || 2400, X = (v) => Math.round(clamp01(v) * (W - 1)), Y = (v) => Math.round(clamp01(v) * (H - 1));
  let cmd;
  if (t === "tap") cmd = `input tap ${X(j.x)} ${Y(j.y)}`;
  else if (t === "long") cmd = `input swipe ${X(j.x)} ${Y(j.y)} ${X(j.x)} ${Y(j.y)} 700`;
  else if (t === "swipe") cmd = `input swipe ${X(j.x)} ${Y(j.y)} ${X(j.x2)} ${Y(j.y2)} ${Math.max(60, Math.min(3000, Math.round(Number(j.ms) || 250)))}`;
  else if (t === "key") cmd = `input keyevent ${KEYS[j.k]}`;
  else {
    const text = String(j.text || "").slice(0, 500);
    if (!text) return [400, { error: "No text." }];
    if (/[^\x20-\x7e]/.test(text)) return [400, { error: "Only plain letters, digits and symbols can be typed this way (no umlauts or emoji)." }];
    cmd = `input text '${text.replace(/ /g, "%s").replace(/'/g, `'\\''`)}'`;
  }
  await sh(cmd, { ms: 15000 });
  return [200, { ok: true }];
}

async function handle(method, p, body, note) {
  if (method !== "POST") return [405, { error: "Use POST." }];
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  try {
    if (p === "/pc/spare/status") return [200, await status()];
    if (p === "/pc/spare/screen") return [200, await screen(j)];
    if (p === "/pc/spare/ui") return [200, await ui()];
    if (p === "/pc/spare/input") { const r = await input(j); if (r[0] === 200 && j.confirm && note) note("Phone at home: a touch in CamAPS FX, confirmed on your device"); return r; }
    return [404, { error: "Unknown." }];
  } catch (e) { return [e.code || 502, { error: e.message }]; }
}

module.exports = { handle, _test: { find, status, screen, ui, input, toJpeg } };
