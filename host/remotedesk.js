// Remote desktop: see the PC's screen live on another device and use its mouse and keyboard, end-to-end encrypted like
// everything else with your code. Only for the PC's owner (guests never reach /pc/). The pictures are taken and the inputs
// pressed by the desktop helper in the signed-in session (desktop.js → remotedesk.ps1); this passes them along.
//   POST /pc/deskstream { screen, fps, max, q }   newline-delimited JSON: { img, w, h, screen, screens } for each new picture
//                                                  (an unchanged screen sends nothing), { ka: 1 } now and then, { error }
//   POST /pc/desk { t, ... }                       t: screens | move | down | up | click | wheel | key | combo | text
//   POST /pc/desk { t: "app", app: "vscode", action: "open", w, h }   one app on its own (the VS Code tool): its window takes the
//        device's shape (w, h: the viewer's size) and its text a size that reads well there; it shows up as a screen named
//        "app:vscode" for /pc/deskstream and the inputs. action "zoom" { d: 1 | -1 } changes the text size, "close" gives it back.
//   signin: true in either: the Windows sign-in or lock screen instead of the desktop (signin.js, only where its service is on)
//        x, y are where in the picture, from 0 to 1 (so the device never needs to know the PC's resolution)
const pcDesk = require("./pcdesk");
const crypto = require("node:crypto");

function turnTicket() {
  const secret = process.env.ALBATROSS_TURN_SECRET;
  const urls = (process.env.ALBATROSS_TURN_URLS || "").split(/[\s,]+/).filter(url => /^turns?:[\w.:[\]-]+(?:\?transport=(?:udp|tcp))?$/i.test(url)).slice(0, 8);
  if (!secret || !urls.length) return undefined;
  const username = (Math.floor(Date.now() / 1000) + 12 * 3600) + ":" + crypto.randomBytes(12).toString("hex");
  return { urls, username, credential: crypto.createHmac("sha1", secret).update(username).digest("base64") };
}

const rd = (cmd, arg) => pcDesk.call("rd", { cmd, arg });
const inputListeners = new Set();
let screens = null, screensAt = 0, pendingScreens = null;
async function getScreens(fresh) {
  if (screens && !fresh && Date.now() - screensAt <= 1500) return screens;
  if (!pendingScreens) pendingScreens = rd("screens").then(async r => {
    const list = r.screens || [];
    if (lentApp) { const a = await appScreen().catch(() => null); if (a) list.push(a); }
    screens = list; screensAt = Date.now(); return screens;
  }).finally(() => { pendingScreens = null; });
  return pendingScreens;
}

// ---------- one app on its own: the VS Code tool ----------
const os = require("os"), { spawn } = require("child_process");
const APPS = {
  vscode: { name: "VS Code", process: "Code", title: "Visual Studio Code",
    exe: () => [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Programs", "Microsoft VS Code", "Code.exe"),
      ...[process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].filter(Boolean).map((d) => path.join(d, "Microsoft VS Code", "Code.exe"))].find((f) => fs.existsSync(f)) },
};
const APP_SCREEN = 90;
let lentApp = null, appBackTimer = 0, appStreams = 0;      // lentApp: { app, key, rect: { x, y, w, h, dpi, front }, zoom }
async function appScreen() {
  if (!lentApp) return null;
  let r = await rd("appRect", { key: lentApp.key });
  if (!r.w) { await rd("appFront", { key: lentApp.key }).catch(() => {}); r = await rd("appRect", { key: lentApp.key }); }   // minimized on the PC
  if (!r.w) return null;                                   // closed
  lentApp.rect = r;
  return { i: APP_SCREEN, name: "app:" + lentApp.app, x: r.x, y: r.y, w: r.w, h: r.h, app: APPS[lentApp.app].name };
}
// how many VS Code zoom steps (each 20% larger) make its 14 px text about 13 px on the other device: the window is f PC pixels per
// pixel of the viewer, and Windows' scaling (dpi) already makes it larger on the PC
function zoomFor(rect, cssW) {
  const f = rect.w / Math.max(100, cssW), scale = (rect.dpi || 96) / 96;
  return Math.max(-2, Math.min(6, Math.round(Math.log(13 * f / (14 * scale)) / Math.log(1.2))));
}
const ZOOM_IN = [0x11, 0x6B], ZOOM_OUT = [0x11, 0x6D], ZOOM_RESET = [0x11, 0x60];      // Ctrl+Numpad +, -, 0: the same on every keyboard layout
async function zoomTo(n) {
  if (!lentApp) return;
  await rd("appFront", { key: lentApp.key });
  const r = await rd("appRect", { key: lentApp.key });
  if (!r.front) return false;                              // keys would go to another app
  await rd("combo", { vks: ZOOM_RESET });
  for (let i = 0; i < Math.abs(n); i++) await rd("combo", { vks: n > 0 ? ZOOM_IN : ZOOM_OUT });
  lentApp.zoom = n; return true;
}
async function giveBack() {
  clearTimeout(appBackTimer);
  if (!lentApp) return 0;
  const zoomed = lentApp.zoom; lentApp = null; screens = null;
  if (zoomed) { await rd("combo", { vks: ZOOM_RESET }).catch(() => {}); }
  return (await rd("appBack").catch(() => ({ back: 0 }))).back || 0;
}
async function appAction(j, note) {
  const action = j.action;
  if (action === "close") return [200, { back: await giveBack() }];
  if (action === "zoom") {
    if (!lentApp) return [409, { error: "Open VS Code first." }];
    const ok = await zoomTo(Math.max(-4, Math.min(8, (lentApp.zoom || 0) + (Number(j.d) > 0 ? 1 : -1))));
    return ok === false ? [409, { error: "VS Code isn't in front on the PC. Tap into it, then try again." }] : [200, { zoom: lentApp.zoom }];
  }
  if (action !== "open") return [400, { error: "Unknown action" }];
  const def = APPS[j.app]; if (!def) return [400, { error: "Unknown app" }];
  const w = Math.round(Number(j.w) || 0), h = Math.round(Number(j.h) || 0);
  if (w < 200 || h < 200 || w > 10000 || h > 10000) return [400, { error: "Bad size" }];
  clearTimeout(appBackTimer);
  let key = lentApp && lentApp.app === j.app ? lentApp.key : (await rd("appFind", { process: def.process, title: def.title })).key;
  if (!key) {
    const exe = def.exe(); if (!exe) return [404, { error: def.name + " isn't installed on the PC. Get it from code.visualstudio.com." }];
    // the host may run as Node inside the Windows app (ELECTRON_RUN_AS_NODE): VS Code, also Electron, must not inherit that
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_PATH;
    const c = spawn(exe, [], { detached: true, stdio: "ignore", windowsHide: false, env }); c.on("error", () => {}); c.unref();
    if (note) note(def.name + " started for remote use");
    for (let i = 0; i < 40 && !key; i++) { await new Promise((r) => setTimeout(r, 500)); key = (await rd("appFind", { process: def.process, title: def.title })).key; }
    if (!key) return [504, { error: def.name + " didn't open a window in 20 seconds." }];
    await new Promise((r) => setTimeout(r, 1500));          // its first layout
  }
  if (lentApp && lentApp.key !== key) await giveBack();
  const r = await rd("appFit", { key, w, h });
  if (r.error) return [500, { error: r.error }];
  if (!r.w) return [409, { error: def.name + "'s window closed." }];
  const first = !lentApp;
  lentApp = { app: j.app, key, rect: r, zoom: lentApp ? lentApp.zoom : 0 };
  screens = null;
  if (first && note) note(def.name + "'s window is shown on another device");
  const want = zoomFor(r, w), zoomed = want === lentApp.zoom ? true : await zoomTo(want);
  const list = await getScreens(true);
  const scr = list.find((x) => x.i === APP_SCREEN);
  return [200, { screen: APP_SCREEN, display: "app:" + j.app, rect: scr, zoom: lentApp.zoom, zoomed: zoomed !== false, screens: list }];
}
// a viewer that went away without closing (a phone put away): the window goes back after two minutes
function appStreamEnded() {
  if (--appStreams > 0 || !lentApp) return;
  clearTimeout(appBackTimer); appBackTimer = setTimeout(() => { if (!appStreams) giveBack().catch(() => {}); }, 120000);
}
function pick(list, index, name) {
  if (name) return list.find(s => s.name === name);
  return (index != null && list.find(s => s.i === Number(index))) || list.find(s => s.primary) || list[0];
}

const VK = { ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, win: 0x5B, meta: 0x5B, enter: 0x0D, tab: 0x09, esc: 0x1B, escape: 0x1B, space: 0x20, backspace: 0x08,
  delete: 0x2E, insert: 0x2D, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27, capslock: 0x14, printscreen: 0x2C, menu: 0x5D };
for (let i = 1; i <= 12; i++) VK["f" + i] = 0x6F + i;
// keys whose character depends on the keyboard layout, by position (KeyboardEvent.code) -> the PC keyboard's scan code (set 1).
// Sent as a scan code, the PC's own layout makes the character (Y and Z, digits, ö ä ü ß, symbols land where they are printed).
const SCAN = { Minus: 0x0C, Equal: 0x0D, BracketLeft: 0x1A, BracketRight: 0x1B, Backslash: 0x2B, Semicolon: 0x27, Quote: 0x28, Backquote: 0x29, Comma: 0x33,
  Period: 0x34, Slash: 0x35, IntlBackslash: 0x56, IntlRo: 0x73, IntlYen: 0x7D };
"QWERTYUIOP".split("").forEach((c, i) => { SCAN["Key" + c] = 0x10 + i; });
"ASDFGHJKL".split("").forEach((c, i) => { SCAN["Key" + c] = 0x1E + i; });
"ZXCVBNM".split("").forEach((c, i) => { SCAN["Key" + c] = 0x2C + i; });
for (let d = 1; d <= 9; d++) SCAN["Digit" + d] = 0x01 + d;
SCAN.Digit0 = 0x0B;
const scanOf = (code) => SCAN[String(code || "")] || 0;
// a browser's KeyboardEvent.code (or a name) -> a Windows key code
function vkOf(k) {
  const s = String(k || "");
  let m;
  if ((m = /^Key([A-Z])$/.exec(s))) return m[1].charCodeAt(0);
  if ((m = /^Digit(\d)$/.exec(s))) return 0x30 + Number(m[1]);
  if ((m = /^Numpad(\d)$/.exec(s))) return 0x60 + Number(m[1]);
  const named = { ControlLeft: 0xA2, ControlRight: 0xA3, ShiftLeft: 0xA0, ShiftRight: 0xA1, AltLeft: 0xA4, AltRight: 0xA5, MetaLeft: 0x5B, MetaRight: 0x5C, ArrowUp: 0x26, ArrowDown: 0x28,
    ArrowLeft: 0x25, ArrowRight: 0x27, Minus: 0xBD, Equal: 0xBB, BracketLeft: 0xDB, BracketRight: 0xDD, Backslash: 0xDC, Semicolon: 0xBA, Quote: 0xDE, Comma: 0xBC, Period: 0xBE,
    Slash: 0xBF, Backquote: 0xC0, IntlBackslash: 0xE2, NumpadEnter: 0x0D, NumpadAdd: 0x6B, NumpadSubtract: 0x6D, NumpadMultiply: 0x6A, NumpadDivide: 0x6F, NumpadDecimal: 0x6E, ContextMenu: 0x5D };
  if (named[s]) return named[s];
  const low = s.toLowerCase();
  if (VK[low]) return VK[low];
  if (/^[a-z0-9]$/.test(low)) return low.toUpperCase().charCodeAt(0);
  return 0;
}

async function handle(method, body, note) {
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  if (j?.t === "screens") return [200, { screens: await getScreens(true) }];
  if (j?.t === "app") return method === "POST" ? appAction(j, note) : [405, { error: "POST" }];
  if (j?.t === "windows") return [200, await rd("windows")];
  if (j?.t === "bringWindow") {
    if (method !== "POST" || typeof j.key !== "string" || !/^\d{1,10}-\d{1,20}$/.test(j.key) || typeof j.display !== "string" || !j.display)
      return [400, { error: "Choose an open window and a screen." }];
    const display = pick(await getScreens(true), null, j.display);
    if (!display) return [409, { error: "The selected display disconnected. Choose a screen again." }];
    const result = await rd("bringWindow", { key: j.key, display: display.name });
    for (const notify of inputListeners) notify(display.i);
    return [200, result];
  }
  if (j?.t !== "batch") return applyInput(j || {});
  const events = j.events;
  if (!Array.isArray(events) || !events.length || events.length > 32 ||
      !events.every(e => ["move", "down", "up", "click", "wheel", "key", "text", "combo", "sas"].includes(e?.t))) {
    return [400, { error: "Invalid remote input batch" }];
  }
  let failure;
  for (const event of events) {
    // Keep processing releases after an individual input fails. Replaying a
    // partially applied batch could duplicate text or clicks.
    try {
      const result = await applyInput(event);
      if (result[0] !== 200) failure ??= result;
    } catch (e) { failure ??= [500, { error: e.message }]; }
  }
  return failure || [200, { ok: true }];
}

async function applyInput(j) {
  const t = j.t;
  if (j.signin === true) return require("./signin").input(j, { vkOf, scanOf });      // the Windows sign-in or lock screen (signin.js)
  const list = await getScreens(), s = pick(list, j.screen, j.display);
  if (!s) return [500, { error: "No screen found on the PC." }];
  const fx = Math.max(0, Math.min(1, Number(j.x) || 0)), fy = Math.max(0, Math.min(1, Number(j.y) || 0));
  const x = Math.round(s.x + fx * (s.w - 1)), y = Math.round(s.y + fy * (s.h - 1));
  const button = ["left", "right", "middle"].includes(j.button) ? j.button : "left";
  const input = async (cmd, arg) => {
    await rd(cmd, arg);
    for (const notify of inputListeners) notify(s.i);
  };
  if (t === "move" || t === "down" || t === "up") { await input(t, { x, y, button }); return [200, { ok: true }]; }
  if (t === "click") { await input("click", { x, y, button, count: Math.max(1, Math.min(3, Number(j.count) || 1)) }); return [200, { ok: true }]; }
  if (t === "wheel") { await input("wheel", { x, y, dy: Math.max(-2400, Math.min(2400, Math.round(Number(j.dy) || 0))), horizontal: !!j.horizontal }); return [200, { ok: true }]; }
  if (t === "key" && j.scan && scanOf(j.code)) { await input("scan", { sc: scanOf(j.code), down: !!j.down }); return [200, { ok: true }]; }
  if (t === "key") { const vk = vkOf(j.code || j.key); if (!vk) return [200, { ignored: true }]; await input("key", { vk, down: !!j.down }); return [200, { ok: true }]; }
  if (t === "combo") {
    const vks = String(j.combo || "").split("+").map((p) => vkOf(p.trim())).filter(Boolean).slice(0, 4);
    if (!vks.length) return [400, { error: "Unknown keys" }];
    await input("combo", { vks }); return [200, { ok: true }];
  }
  if (t === "text") { await input("text", { text: String(j.text || "").slice(0, 2000) }); return [200, { ok: true }]; }
  return [400, { error: "Unknown remote desktop action" }];
}

let watchers = 0;
// The rainbow light around the monitor someone is looking at (desktop/ring.js), also without live video: the Windows app keeps it on
// for 12 seconds each time. Never waited for, and nothing happens when the app isn't open.
function ring(s) {
  try {
    const info = JSON.parse(fs.readFileSync(RTC_INFO, "utf8"));
    fetch("http://127.0.0.1:" + info.port + "/ring", { method: "POST", headers: { "Content-Type": "application/json", "x-token": info.token }, body: JSON.stringify({ rect: { x: s.x, y: s.y, w: s.w, h: s.h } }), signal: AbortSignal.timeout(5000) }).catch(() => {});
  } catch {}      // a light never costs the picture
}
async function stream(j, write, signal, busy, note) {
  if (j.signin === true) return require("./signin").stream(j, write, signal, busy, note);
  const fps = Math.max(1, Math.min(24, Number(j.fps) || 8)), gap = 1000 / fps;
  const max = Math.max(480, Math.min(2560, Math.round(Number(j.max) || 1280))), q = Math.max(25, Math.min(90, Math.round(Number(j.q) || 55)));
  const appView = typeof j.display === "string" && j.display.startsWith("app:");     // one app (VS Code): never a whole screen instead
  if (appView) { appStreams++; clearTimeout(appBackTimer); }
  watchers++;
  if (watchers === 1 && note) note("Remote desktop: someone with your code is viewing this PC's screen");
  let since = "", last = "", lastKa = Date.now(), fails = 0, ringAt = 0;
  let screenId, dirty = false, wake = null;
  const notify = id => { if (screenId === id) { dirty = true; wake?.(); } };
  inputListeners.add(notify);
  try {
    write(JSON.stringify({ rtcTrickle: true, turn: turnTicket() }) + "\n");
    let list = await getScreens(true);
    let s = pick(list, j.screen, j.display) || (appView ? null : pick(list, null));
    const announce = () => write(JSON.stringify({ screens: list, screen: s?.i, inputBatch: true }) + "\n");
    announce();
    while (!(signal && signal.aborted)) {
      const t0 = Date.now();
      screenId = s?.i; dirty = false;
      if (!(busy && busy())) {
        try {
          const fresh = await getScreens();
          if (fresh !== list) {
            const next = pick(fresh, s?.i, s?.name) || (appView ? null : pick(fresh, null));
            const changed = JSON.stringify(fresh) !== JSON.stringify(list);
            list = fresh; s = next; screenId = s?.i;
            if (changed) { since = ""; last = ""; announce(); }
          }
          if (!s) throw Error(appView ? "The window isn't open on the PC anymore. Go back and open it again." : "No display is connected.");
          const r = await rd("shot", { x: s.x, y: s.y, w: s.w, h: s.h, max, q, since });
          fails = 0;
          if (!appView && Date.now() - ringAt > 4000) { ringAt = Date.now(); ring(s); }
          // an unchanged screen sends nothing: a still desktop costs no data
          if (r.img && (r.id || r.img !== last)) {
            write(JSON.stringify({ img: r.img, w: r.w, h: r.h, screen: s.i }) + "\n");
            since = r.id || ""; last = since ? "" : r.img; lastKa = Date.now();
          }
        } catch (e) {
          if (++fails >= 3) { write(JSON.stringify({ error: e.message }) + "\n"); await new Promise((r) => setTimeout(r, 2000)); }
          screens = null;
        }
      }
      if (Date.now() - lastKa > 15000) { lastKa = Date.now(); write(JSON.stringify({ ka: 1 }) + "\n"); }
      // Input received during a capture also gets a fresh picture. Keep the
      // existing backpressure check and allow one display refresh for repaint.
      if (signal?.aborted) break;
      if (!dirty) await new Promise(resolve => {
        const timer = setTimeout(resolve, Math.max(15, gap - (Date.now() - t0)));
        wake = () => { clearTimeout(timer); resolve(); };
      });
      wake = null;
      if (dirty) await new Promise(r => setTimeout(r, 16));
    }
  } finally { if (appView) appStreamEnded(); inputListeners.delete(notify); watchers--; if (watchers === 0 && note) note("Remote desktop: nobody is viewing the screen anymore"); }
}
// POST /pc/rtc { sdp, screen, maxW, fps }: remote desktop as live video (WebRTC). The offer goes to the Windows app (desktop/rtc.js,
// which captures the screen in your session) through its server on 127.0.0.1, and its answer comes back with the list of screens.
// The screen is named by its place, from the same list as the mouse and keyboard, so clicks land where the picture shows.
const fs = require("fs"), path = require("path");
const RTC_INFO = path.join(process.env.LOCALAPPDATA || "", "Albatross", "rtc.json");
async function rtc(body) {
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  let info; try { info = JSON.parse(fs.readFileSync(RTC_INFO, "utf8")); } catch { return [503, { error: "The Albatross app isn't open on the PC (live video needs it)." }]; }
  const headers = { "Content-Type": "application/json", "x-token": info.token };
  if (j.iceSession) {
    if (!/^[a-f0-9]{32}$/.test(j.iceSession)) return [400, { error: "Invalid live session" }];
    const r = await fetch("http://127.0.0.1:" + info.port + "/ice", { method: "POST", headers, body: JSON.stringify(j), signal: AbortSignal.timeout(4000) }).catch(() => null);
    return r ? [r.status, await r.json()] : [503, { error: "Windows app unavailable" }];
  }
  let list = []; try { list = await getScreens(true); } catch {}
  const s = pick(list, j.screen, j.display);
  if (!s && j.display) return [409, { error: "The selected display disconnected." }];
  const r = await fetch("http://127.0.0.1:" + info.port + "/offer", {
    method: "POST", headers, signal: AbortSignal.timeout(25000),
    body: JSON.stringify({ sdp: String(j.sdp || "").slice(0, 100000), trickle: j.trickle === true, turn: turnTicket(), screen: s ? s.i : 0, display: s?.name, rect: s ? { x: s.x, y: s.y, w: s.w, h: s.h } : null, maxW: j.maxW, fps: j.fps, bitrate: j.bitrate, fit: j.fit && typeof j.fit === "object" ? { w: Number(j.fit.w) || 0, h: Number(j.fit.h) || 0 } : null }),
  }).catch(() => null);
  if (!r) return [503, { error: "The Albatross app on the PC doesn't answer (live video needs it open, also in the tray)." }];
  const out = await r.json().catch(() => ({}));
  if (!r.ok || !out.sdp) return [502, { error: out.error || "HTTP " + r.status }];
  if (s) list = await getScreens(true).catch(() => list);
  const selected = pick(list, s?.i, s?.name);
  if (s && !selected) return [409, { error: "The selected display disconnected during setup." }];
  return [200, { sdp: out.sdp, iceSession: out.iceSession, screens: list, screen: selected?.i ?? 0 }];
}
// POST /pc/cover { on: true | false } (or nothing: just ask): the Monitor page's "Disable screen", the cover on the PC's monitors,
// done by the Windows app (desktop/rtc.js)
async function cover(body) {
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  let info; try { info = JSON.parse(fs.readFileSync(RTC_INFO, "utf8")); } catch { return [503, { error: "The Albatross app isn't open on the PC (it shows the cover)." }]; }
  const r = await fetch("http://127.0.0.1:" + info.port + "/cover", { method: "POST", headers: { "Content-Type": "application/json", "x-token": info.token }, body: JSON.stringify({ on: typeof j.on === "boolean" ? j.on : undefined }), signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (!r || !r.ok) return [503, { error: r && r.status === 404 ? "Update the Albatross app on the PC for this." : "The Albatross app on the PC doesn't answer." }];
  return [200, await r.json()];
}
// POST /direct/offer { sdp }: a device asks for a direct connection to this PC (a WebRTC data channel, desktop/direct.js), so its
// requests stop going through the Albatross server. The offer reaches here end-to-end encrypted; the Windows app makes the answer.
async function directOffer(body) {
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  if (typeof j.sdp !== "string" || !j.sdp || j.sdp.length > 100000) return [400, { error: "Missing offer" }];
  let info; try { info = JSON.parse(fs.readFileSync(RTC_INFO, "utf8")); } catch { return [503, { error: "The Albatross app isn't open on the PC (direct connections need it)." }]; }
  const r = await fetch("http://127.0.0.1:" + info.port + "/direct", { method: "POST", headers: { "Content-Type": "application/json", "x-token": info.token },
    body: JSON.stringify({ sdp: j.sdp, turn: turnTicket() }), signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!r) return [503, { error: "The Albatross app on the PC doesn't answer." }];
  const out = await r.json().catch(() => ({}));
  if (!r.ok || !out.sdp) return [r.status === 404 ? 501 : 502, { error: out.error || (r.status === 404 ? "Update the Albatross app on the PC for direct connections." : "HTTP " + r.status) }];
  return [200, { sdp: out.sdp, turn: turnTicket() }];
}
module.exports = { handle, stream, rtc, cover, directOffer, vkOf, scanOf, giveBack, _test: { zoomFor } };
