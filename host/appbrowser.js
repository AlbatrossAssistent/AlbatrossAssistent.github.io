// Moonbase Browser: the Windows app's own browser window (desktop/browser.js: Chromium with tabs and Chrome extensions), driven by
// the AI. The app connects here (ws://127.0.0.1:4752, only from this PC) and runs the same page reading, clicking and typing as the
// PC's hidden browser (browser.js) and the Chrome extension (browserext.js), through Chromium's debugger on the tab you see.
//
// Trust: a random key in <LocalAppData>\Albatross\appbrowser.key that only this Windows account can read; the app sends it first.
// Web pages can't connect: they always send an Origin header, and they can't read the key.
//
// Messages, as JSON:  PC → app  { id, type: "cdp", method, params } | { id, type: "open", url } | { id, type: "newtab", url }
//                               { id, type: "control", action } | { id, type: "console" } | { id, type: "tabs", action, ... }
//                               { id, type: "extensions", action, ext }   (id is always the request's own number)
//                     app → PC  { type: "hello", key, version, ua } | { id, ok, result | error } | { type: "event", method, params }
//                               { type: "state", open, paused, tab, tabs, vp }

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const WebSocket = require("ws");

const PORT = Number(process.env.ALBATROSS_APPBROWSER_PORT) || 4752;
const KEY_FILE = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Albatross", "appbrowser.key");

const X = { ws: null, info: null, id: 0, pend: new Map(), loading: false, paused: false, open: false, tab: null, tabs: [], dialog: null, note: () => {}, vp: { w: 1280, h: 800 }, frame: null, seq: 0, waiters: [] };
const wakeFrames = () => { for (const w of X.waiters.splice(0)) w(); };

function key() {
  try { const k = fs.readFileSync(KEY_FILE, "utf8").trim(); if (/^[a-f0-9]{64}$/.test(k)) return k; } catch {}
  const k = crypto.randomBytes(32).toString("hex");
  fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true });
  fs.writeFileSync(KEY_FILE, k, { mode: 0o600 });
  return k;
}
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

let server = null, busyTries = 0;
function listen(note) {
  if (note) X.note = note;
  if (server) return;
  try { key(); } catch (e) { console.log("Moonbase Browser link:", e.message); return; }
  server = new WebSocket.Server({
    host: "127.0.0.1", port: PORT, maxPayload: 32 * 1024 * 1024,
    // only programs on this PC: a web page always sends its Origin
    verifyClient: (info) => !info.origin || info.origin === "null",
  });
  // the port still held (a host handing over to a new version lets go of it within seconds): try again, for up to 3 minutes
  server.on("error", (e) => {
    if (!busyTries) console.log("Moonbase Browser link:", e.message);
    server = null;
    if (e.code === "EADDRINUSE" && ++busyTries <= 90) setTimeout(() => listen(), 2000);
  });
  server.on("listening", () => { if (busyTries) console.log("Moonbase Browser link: listening again"); busyTries = 0; });
  server.on("connection", (ws) => {
    let ok = false;
    const out = (o) => { try { ws.send(JSON.stringify(o)); } catch {} };
    const late = setTimeout(() => { if (!ok) try { ws.close(); } catch {} }, 5000);
    ws.on("message", (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.type === "hello") {
        if (!same(m.key || "", key())) { out({ type: "denied" }); try { ws.close(); } catch {} return; }
        ok = true; clearTimeout(late);
        if (X.ws && X.ws !== ws) { try { X.ws.close(); } catch {} }
        X.ws = ws; X.info = { ua: String(m.ua || "").slice(0, 300), version: String(m.version || "").slice(0, 20), since: Date.now() };
        state(m);
        out({ type: "welcome" });
        return;
      }
      if (!ok || X.ws !== ws) return;
      if (m.type === "state") { const changed = (X.tab && X.tab.id) !== (m.tab && m.tab.id); state(m); if (changed) X.frame = null; wakeFrames(); return; }
      if (m.type === "event") {
        const p = m.params || {};
        if (m.method === "Page.frameStartedLoading") X.loading = true;
        else if (m.method === "Page.frameStoppedLoading" || m.method === "Page.loadEventFired") X.loading = false;
        else if (m.method === "Page.javascriptDialogOpening") X.dialog = { type: p.type, message: String(p.message || "").slice(0, 1000) };
        else if (m.method === "Page.javascriptDialogClosed") X.dialog = null;
        else if (m.method === "Page.screencastFrame") {
          X.frame = { data: p.data, w: p.metadata && p.metadata.deviceWidth, h: p.metadata && p.metadata.deviceHeight }; X.seq++;
          call({ type: "cdp", method: "Page.screencastFrameAck", params: { sessionId: p.sessionId } }, 5000).catch(() => {});
        }
        wakeFrames();
        return;
      }
      if (m.id && X.pend.has(m.id)) { const q = X.pend.get(m.id); X.pend.delete(m.id); m.ok ? q.res(m.result || {}) : q.rej(new Error(m.error || "Moonbase Browser didn't do it")); }
    });
    ws.on("close", () => {
      clearTimeout(late);
      if (X.ws !== ws) return;
      X.ws = null; X.loading = false; X.open = false; X.tab = null; X.tabs = []; X.frame = null;
      for (const q of X.pend.values()) q.rej(new Error("The Moonbase app on the PC closed"));
      X.pend.clear(); wakeFrames();
    });
  });
}
function state(m) {
  X.open = !!m.open; X.paused = !!m.paused; X.tab = m.tab || null; X.tabs = Array.isArray(m.tabs) ? m.tabs.slice(0, 100) : [];
  if (m.vp) X.vp = m.vp;
}

function call(o, ms = 25000) {
  return new Promise((res, rej) => {
    if (!X.ws || X.ws.readyState !== WebSocket.OPEN) return rej(new Error("Moonbase Browser isn't available: it's part of the Moonbase app for Windows, which has to be running on the PC. Or switch the AI to the PC browser in Settings → Tools."));
    if (X.paused && o.type !== "control" && o.type !== "extensions" && !(o.type === "tabs" && o.action === "list")) return rej(new Error("The AI is paused in Moonbase Browser. Resume it there (the AI button in its toolbar) or in the app."));
    const id = ++X.id; X.pend.set(id, { res, rej });
    X.ws.send(JSON.stringify({ ...o, id }));
    setTimeout(() => { if (X.pend.has(id)) { X.pend.delete(id); rej(new Error((o.method || o.type) + " took too long in Moonbase Browser")); } }, ms);
  });
}

// what browser.js needs to run its page reading and clicking here
const driver = {
  dom: true,      // clicks and typing inside the page: works while the window is behind others or minimized
  send: (method, params = {}) => call({ type: "cdp", method, params }),
  loading: () => X.loading,
  vp: () => X.vp,
  dialog: () => X.dialog,
  open: async (url) => { const r = await call({ type: "open", url }, 40000); if (r.vp) X.vp = r.vp; return r; },
  newTab: async (url) => { const r = await call({ type: "newtab", url }, 40000); if (r.vp) X.vp = r.vp; return r; },
};

function status() {
  return { connected: !!(X.ws && X.ws.readyState === WebSocket.OPEN), open: X.open, paused: X.paused, tab: X.tab, tabs: X.tabs, info: X.info, dialog: X.dialog, port: PORT };
}

// Settings → Tools → Browser → Moonbase Browser, and the AI's tab and extension tools
async function handle(j) {
  switch (j.action) {
    case "status": return status();
    case "pause": case "resume": case "show": case "detach":
      await call({ type: "control", action: j.action }, 8000); return status();
    case "tabs": return call({ type: "tabs", action: "list" }, 8000);
    case "tab": return call({ type: "tabs", action: String(j.do || ""), tab: j.id, index: j.index, url: j.url }, 40000);
    // installing or removing asks you on the PC first (a window of the app): the AI can't add an extension on its own
    case "extensions": return call({ type: "extensions", action: String(j.do || "list"), ext: j.id, query: j.query }, String(j.do || "list") === "list" ? 8000 : 180000);
  }
  throw new Error("Unknown Moonbase Browser request");
}

// for browser.js' mirror: the newest picture, and waiting for the next one (or anything else that changed)
const mirror = {
  frame: () => ({ frame: X.frame, seq: X.seq }),
  wait: (ms, signal) => new Promise((res) => { const t = setTimeout(res, ms); const w = () => { clearTimeout(t); res(); }; X.waiters.push(w); if (signal) signal.addEventListener("abort", w, { once: true }); }),
};
async function consoleLog() {
  if (!status().connected) throw Error("Open the Moonbase app on the PC to read the tab's console.");
  return call({ type: "console" });
}
module.exports = { listen, driver, status, handle, mirror, consoleLog, KEY_FILE, PORT };
