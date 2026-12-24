// Remote desktop on its own: a second small process with its own connection to the Moonbase server, so a host that is busy, stuck or
// being restarted (the AI, files, shortcuts ... all live in there) doesn't take remote desktop with it, and the other way round.
//
// It answers only remote desktop's own requests (PATHS), only from devices with the PC's own code (never with the guest code):
//   - its address on the server is made from the first half of the code (route()), so nobody has to enter a second code
//   - its key is made from the second half like the host's, but with its own salt: the server can't take a request meant for the one
//     and play it to the other
// The website uses it once the host has said that it is there (/pc/info { desk }) and goes through the host otherwise (public/app.js,
// deskFetch). The host itself hands these requests on to here too while this runs (forward), so only one program at a time works the
// screen and the sign-in service. Nothing changes on the server: to it this is one more PC.
//
// Started and looked after by two others that don't depend on each other: the host (background.js) and the Windows app (main.js), both
// with watch(). Only one runs at a time: it holds a port on 127.0.0.1, where it also says which version it is; a newer one, or one
// whose program folder still exists, takes over from an old one. <data>\deskhost.json has the port's secret (only for this Windows user).
const fs = require("fs"), path = require("path"), os = require("os"), http = require("http"), crypto = require("crypto");
const { spawn } = require("child_process");

const DATA = process.env.ALBATROSS_DATA || "";
const PORT = Number(process.env.MOONBASE_DESK_PORT) || 4753;
const PATHS = new Set(["/pc/desk", "/pc/deskstream", "/pc/rtc", "/pc/lock", "/pc/cover", "/pc/rdclip", "/pc/rdput", "/pc/rdlist", "/pc/rdget"]);
const ROOT = path.dirname(__dirname);
const version = (() => { try { return String(JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8")).version || "0"); } catch { return "0"; } })();
const cmp = (a, b) => { const x = String(a || "0").split(".").map(Number), y = String(b || "0").split(".").map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
const infoFile = (data) => path.join(data, "deskhost.json");

// ---------- who it is on the server (public/app.js makes the same two) ----------
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function route(code) { const h = crypto.createHash("sha256").update("moonbase-desk-v1|" + code).digest(); let s = ""; for (let i = 0; i < 8; i++) s += LETTERS[h[i] & 31]; return s.slice(0, 4) + "-" + s.slice(4); }
const keyFor = (key8, code) => crypto.pbkdf2Sync(key8, "burrow-e2e-v1|" + route(code), 600000, 32, "sha256");
function seal(key, text, aad) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, iv); c.setAAD(Buffer.from(aad));
  return Buffer.concat([iv, c.update(text, "utf8"), c.final(), c.getAuthTag()]).toString("base64");
}
function unseal(key, b64, aad) {
  const b = Buffer.from(b64, "base64"); if (b.length < 29) throw new Error("too short");
  const d = crypto.createDecipheriv("aes-256-gcm", key, b.subarray(0, 12)); d.setAAD(Buffer.from(aad)); d.setAuthTag(b.subarray(b.length - 16));
  return Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]).toString("utf8");
}

// ---------- for the two that look after it ----------
const token = (data) => { try { return JSON.parse(fs.readFileSync(infoFile(data), "utf8")).token; } catch { return ""; } };
async function status(app) {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/state`, { headers: app ? { "x-app": "1" } : {}, signal: AbortSignal.timeout(4000) }), j = await r.json();
    return j && j.app === "moonbase-desk" ? j : null;
  } catch { return null; }
}
async function stop(data = DATA) {
  try { return (await fetch(`http://127.0.0.1:${PORT}/stop`, { method: "POST", headers: { "x-token": token(data) }, signal: AbortSignal.timeout(4000) })).ok; } catch { return false; }
}
let lastStatus = null;
/** for /pc/info: false, or { direct }: whether the Windows app passes requests from a direct connection on to it */
const online = () => (lastStatus && lastStatus.online ? { direct: !!lastStatus.direct } : false);
/** hands one of PATHS to it: [status, answer], or null when it isn't there (the caller does it itself then) */
async function forward(method, p, body, data = DATA) {
  if (!lastStatus) return null;
  let r; try { r = await ask(method, p, body, data, AbortSignal.timeout(90e3)); } catch (e) { if (gone(e)) { lastStatus = null; return null; } throw e; }
  if (r.status === 403) return null;
  return [r.status, await r.json().catch(() => ({}))];
}
/** the same for the pictures: false when it isn't there */
async function forwardStream(j, write, signal, busy, data = DATA) {
  if (!lastStatus) return false;
  let r; try { r = await ask("POST", "/pc/deskstream", JSON.stringify(j), data, signal); } catch (e) { if (signal && signal.aborted) return true; if (gone(e)) { lastStatus = null; return false; } throw e; }
  if (r.status !== 200) return false;
  const dec = new TextDecoder();
  try { for await (const c of r.body) { write(dec.decode(c, { stream: true })); while (busy && busy() && !(signal && signal.aborted)) await new Promise((ok) => setTimeout(ok, 15)); } }      // not read: it skips frames
  catch (e) { if (!(signal && signal.aborted)) throw e; }
  return true;
}
const gone = (e) => !!e.cause && e.cause.code === "ECONNREFUSED";
const ask = (method, p, body, data, signal) => fetch(`http://127.0.0.1:${PORT}/local`, { method: "POST", headers: { "x-token": token(data), "x-method": method, "x-path": p }, body: body || "", signal });

/** starts it when it isn't there, or takes over from an older one. note: gets what it has to say; app: the Windows app is asking */
let heard = Date.now();
async function ensure({ data = DATA, log = () => {}, note = null, app = false } = {}) {
  const s = lastStatus = await status(app);
  if (s && note) for (const n of s.notes || []) if (n.t > heard) { heard = n.t; note(n.text); }
  if (s && s.files && cmp(version, s.version) <= 0) return false;
  if (!data || !fs.existsSync(path.join(data, "host-code.json"))) return false;        // the host hasn't made this PC's code yet
  if (s) { log(`Remote desktop: version ${s.version} makes room for ${version}`); await stop(data); }
  const child = spawn(process.execPath, [__filename], { cwd: ROOT, detached: true, stdio: "ignore", windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ALBATROSS_DATA: data, NODE_PATH: path.join(ROOT, "node_modules") } });
  child.on("error", (e) => log("Remote desktop didn't start: " + e.message)); child.unref();
  return true;
}
/** looks after it every 20 seconds; returns a function that ends that */
function watch(o = {}) {
  let busy = false; const look = async () => { if (busy || (o.off && o.off())) return; busy = true; try { if (await ensure(o)) setTimeout(look, 4000).unref?.(); } catch {} busy = false; };
  const first = setTimeout(look, 3000), t = setInterval(look, 20e3); first.unref?.(); t.unref?.();
  return () => { clearTimeout(first); clearInterval(t); };
}

// ---------- the process itself ----------
function run() {
  // everything it needs is loaded now: after an update its folder may be gone
  const pcLog = require("./pclog").main(); pcLog.watchPrograms();      // before the others, which start programs
  const WebSocket = require("ws"), desk = require("./remotedesk"), share = require("./rdshare"), signin = require("./signin"), session = require("./windows-session");
  const LOG = path.join(DATA, "deskhost.log");
  try { if (fs.statSync(LOG).size > 1e6) fs.renameSync(LOG, LOG + ".old"); } catch {}
  const log = (t) => { try { fs.appendFileSync(LOG, `[${new Date().toLocaleString()}] ${t}\n`); } catch {} };
  const notes = [], note = (t) => { log(t); notes.push({ t: Math.max(Date.now(), (notes.at(-1)?.t || 0) + 1), text: t }); if (notes.length > 20) notes.shift(); };      // for the control center, see ensure()
  process.on("uncaughtException", (e) => { log("Crashed: " + (e.stack || e)); process.exit(1); });        // started again within 20 seconds
  process.on("unhandledRejection", (e) => log("Problem: " + (e && e.message || e)));
  try { os.setPriority(os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch {}      // a busy PC is when remote desktop is needed most

  const readState = () => { try { const s = JSON.parse(fs.readFileSync(path.join(DATA, "host-code.json"), "utf8")); return s.code && s.key && s.secret ? s : null; } catch { return null; } };
  let st = null, key = null, ws = null, up = false, retry = 1000, again = 0, ended = false;
  const same = (a, b) => ["code", "key", "secret", "server", "sharingOff", "noBan"].every((k) => (a || {})[k] === (b || {})[k]);

  const seen = new Map(), running = new Map();
  setInterval(() => { for (const [id, t] of seen) if (Date.now() - t > 11 * 60e3) seen.delete(id); }, 60e3);
  function open(msg) {
    if (msg.method !== "POST" || msg.path !== "/e2e") throw new Error("This PC only accepts encrypted connections.");
    let r; try { r = JSON.parse(unseal(key, String(msg.body || "").trim(), "req")); } catch { throw new Error("Wrong code. Check the last 8 characters."); }
    if (typeof r.id !== "string" || !(Math.abs(Date.now() - r.t) < 10 * 60e3)) throw new Error("Request expired. Check that the clock on your device is right.");
    if (seen.has(r.id)) throw new Error("Repeated request rejected");
    seen.set(r.id, Date.now()); tell(r.dev); return r;
  }
  // the host keeps the list of devices and says when a new one connects: it hears about the ones that only come here too
  const told = new Map(); let waiting = [];
  function tell(d) {
    if (!d || typeof d.id !== "string" || d.id.length > 100 || Date.now() - (told.get(d.id) || 0) < 10 * 60e3) return;
    told.set(d.id, Date.now()); waiting = waiting.filter((x) => x.id !== d.id).concat(d).slice(-50); pass();
  }
  async function pass() {
    while (waiting.length) {
      try { const r = await fetch(`http://127.0.0.1:${Number(process.env.BURROW_PANEL_PORT) || 4747}/pc/devices`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ me: waiting[0] }), signal: AbortSignal.timeout(8000) }); if (!r.ok) return; waiting.shift(); } catch { return; }
    }
  }
  setInterval(pass, 60e3);

  const reveal = (p) => { if (process.platform !== "win32") return; const c = spawn("explorer.exe", ["/select," + p], { detached: true, stdio: "ignore", windowsHide: true }); c.on("error", () => {}); c.unref(); };
  async function answer(method, p, body) {
    if (p === "/pc/desk") return desk.handle(method, body, note);
    if (p === "/pc/rtc") return method === "POST" ? desk.rtc(body) : [405, { error: "POST" }];
    if (p === "/pc/cover") return desk.cover(body);
    if (p === "/pc/lock") {
      const s = await signin.state(); if (s) return [200, { locked: signin.shown(s), signin: signin.shown(s), nobody: s.mode === "signin", rdp: null }];
      const locked = await session.isSessionLocked(); return [200, { locked, rdp: locked ? await session.rdpAddress() : null }];
    }
    return share.handle(method, p, body, { reveal });
  }
  async function request(sock, send, msg) {
    const { id } = msg; let r; try { r = open(msg); } catch (e) { pcLog.refused(e.message, "desk"); return send({ type: "fail", id, error: e.message }); }
    const k = key; let seq = 0; const reply = (frame) => send({ type: "chunk", id, data: seal(k, JSON.stringify(frame), `${r.id}:${seq++}`) + "\n" });
    send({ type: "head", id, status: 200, contentType: "text/plain; charset=utf-8" });
    if (r.path === "/pc/deskstream") {
      const ctrl = new AbortController(), left = pcLog.watching(r.dev || {}); running.set(id, ctrl);
      try {
        reply({ k: "m", s: 200, c: "application/x-ndjson" }); let j = {}; try { j = JSON.parse(r.body || "{}"); } catch {}
        await desk.stream(j, (t) => reply({ k: "d", d: t }), ctrl.signal, () => sock.bufferedAmount > 256e3, note); reply({ k: "e" });
      } catch (e) { reply({ k: "d", d: JSON.stringify({ error: e.message }) + "\n" }); reply({ k: "e" }); } finally { running.delete(id); left(); }
      return send({ type: "end", id });
    }
    let code = 500, out;
    if (!PATHS.has(r.path)) { code = 404; out = { error: "Only remote desktop is here." }; }
    else try { [code, out] = await answer(r.method, r.path, r.body); } catch (e) { code = e.status || 500; out = { error: e.message }; }
    pcLog.request(r.dev || {}, r.method, r.path, r.body, code, out);
    reply({ k: "m", s: code, c: "application/json" }); reply({ k: "d", d: JSON.stringify(out) }); reply({ k: "e" }); send({ type: "end", id });
  }

  function connect() {
    clearTimeout(again); if (ended || ws || !st || st.sharingOff) return;
    const sock = ws = new WebSocket(String(st.server || "https://burrow-72h3.onrender.com").replace(/\/+$/, "").replace(/^http/, "ws") + "/host", { maxPayload: 80 * 1024 * 1024, handshakeTimeout: 20e3 });
    const send = (o) => { if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(o)); }; let alive = true, tick = Date.now(), heart = 0;
    sock.on("open", () => {
      send({ type: "register", code: route(st.code), secret: crypto.createHmac("sha256", st.secret).update("moonbase-desk").digest("hex"), name: os.hostname() + " (Remote desktop)", noBan: !!st.noBan });
      heart = setInterval(() => { const gap = Date.now() - tick; tick = Date.now(); if (gap > 90e3 || !alive) return sock.terminate(); alive = false; try { sock.ping(); } catch {} }, 20e3);
    });
    for (const e of ["ping", "pong"]) sock.on(e, () => { alive = true; });
    sock.on("message", (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.type === "registered") { up = true; retry = 1000; log("Connected: remote desktop is reachable"); }
      else if (m.type === "error") { log("Server: " + m.error); retry = 60e3; sock.close(); }
      else if (m.type === "abort") { running.get(m.id)?.abort(); running.delete(m.id); }
      else if (m.type === "req") request(sock, send, m).catch((e) => log("Problem: " + e.message));
    });
    sock.on("close", () => {
      clearInterval(heart); if (ws !== sock) return; ws = null; for (const c of running.values()) c.abort(); running.clear();
      if (up) log("Lost the connection, trying again"); up = false; again = setTimeout(connect, retry); retry = Math.min(retry * 2, 60e3);
    });
    sock.on("error", (e) => log("Connection problem: " + e.message));
  }
  // a new code, sharing switched off or on: the host writes it into its file, this follows
  function follow() {
    const n = readState(); if (!n || same(n, st)) return; const newKey = !st || st.code !== n.code || st.key !== n.key; st = n; if (newKey) key = keyFor(n.key, n.code);
    const old = ws; ws = null; up = false; retry = 1000; for (const c of running.values()) c.abort(); running.clear(); if (old) try { old.close(); } catch {} connect();
  }

  const token = crypto.randomBytes(24).toString("hex"); let appAt = 0;
  function end() { ended = true; clearTimeout(again); try { ws && ws.close(); } catch {} setTimeout(() => process.exit(0), 300); }
  const server = http.createServer((req, res) => {
    const say = (s, j) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(j)); };
    if (req.headers.origin || !/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host || "")) return say(403, {});
    if (req.headers["x-app"]) appAt = Date.now();
    if (req.method === "GET" && req.url === "/state") return say(200, { app: "moonbase-desk", version, pid: process.pid, online: up, direct: Date.now() - appAt < 90e3, notes, files: fs.existsSync(__filename), memMB: Math.round(process.memoryUsage().rss / 1e6) });
    if (req.method === "POST" && req.url === "/stop" && req.headers["x-token"] === token) { say(200, { ok: true }); log("Asked to stop"); return end(); }
    // a direct connection's request from the Windows app (desktop/direct.js), sealed with the code like those through the server
    const sealed = req.method === "POST" && req.url === "/e2e", local = req.method === "POST" && req.url === "/local";
    if (!sealed && !local) return say(404, {});
    if (local && req.headers["x-token"] !== token) return say(403, {});      // from the host on this PC
    const parts = []; let size = 0;
    req.on("data", (c) => { size += c.length; if (size > 80 * 1024 * 1024) return req.destroy(); parts.push(c); });
    req.on("end", async () => {
      const body = Buffer.concat(parts).toString("utf8");
      if (local) {
        const p = String(req.headers["x-path"] || ""), ctrl = new AbortController(); res.on("close", () => ctrl.abort());
        if (!PATHS.has(p)) return say(404, { error: "Only remote desktop is here." });
        try {
          if (p !== "/pc/deskstream") return say(...await answer(String(req.headers["x-method"] || "GET"), p, body));
          let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
          res.writeHead(200, { "Content-Type": "application/x-ndjson" });
          await desk.stream(j, (t) => res.write(t), ctrl.signal, () => res.writableLength > 256e3, note); return res.end();
        } catch (e) { return res.headersSent ? res.end() : say(e.status || 500, { error: e.message }); }
      }
      if (!key || !st || st.sharingOff) return say(503, { error: "Not ready" });
      const id = "direct-" + crypto.randomUUID(); let done = false;
      res.on("close", () => { if (!done) { running.get(id)?.abort(); running.delete(id); } });
      request({ get bufferedAmount() { return res.writableLength; } }, (m) => {
        if (done || res.destroyed) return;
        if (m.type === "head") res.writeHead(200, { "Content-Type": m.contentType, "Cache-Control": "no-store" });
        else if (m.type === "chunk") res.write(m.data);
        else if (m.type === "end") { done = true; res.end(); }
        else if (m.type === "fail") { done = true; say(403, { error: m.error }); }
      }, { id, method: "POST", path: "/e2e", body }).catch(() => res.destroy());
    });
  });
  let tries = 0;
  server.on("error", () => { if (++tries > 20) process.exit(0); setTimeout(() => server.listen(PORT, "127.0.0.1"), 500); });      // the one before is ending
  server.listen(PORT, "127.0.0.1", () => {
    fs.writeFileSync(infoFile(DATA), JSON.stringify({ token, pid: process.pid, version })); log(`Remote desktop ${version} started`);
    follow(); setInterval(follow, 3000);
  });
}

module.exports = { route, keyFor, status, stop, ensure, watch, online, forward, forwardStream, PATHS, PORT };
if (require.main === module) run();
