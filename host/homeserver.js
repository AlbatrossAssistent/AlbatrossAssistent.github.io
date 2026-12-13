// The home server: Moonbase Server, an Android app on a phone at home (android/server), does what the Moonbase server on Render does
// for this PC's codes, over the home's own internet. This finds it on the home network (it answers /hello on port 48630), registers
// the PC's codes there as well (the connection to Render stays: it is the fallback), and tells host.js its address, which the PC
// passes to Render, so browsers that ask Render for this PC learn to try the phone first. Requests through it are the same
// end-to-end encrypted requests as through Render.
const https = require("https");
const os = require("os");
const WebSocket = require("ws");

const PORT = 48630;
let opts = null, ws = null, found = null, registered = false, timer = 0, retry = 5000, stopped = false, connecting = false;

// ask one address whether the Moonbase Server is there (its certificate is for its DuckDNS name, not for the IP: unchecked here,
// the real connection below checks it against the name)
function hello(ip) {
  return new Promise((done) => {
    const r = https.get({ host: ip, port: PORT, path: "/hello", rejectUnauthorized: false, timeout: 1500 }, (res) => {
      let b = ""; res.on("data", (c) => { b += c; if (b.length > 4000) r.destroy(); });
      res.on("end", () => { try { const j = JSON.parse(b); done(j.server === "moonbase" && /^https:\/\/[a-z0-9.-]+:\d+$/i.test(j.url || "") ? { ip, url: j.url } : null); } catch { done(null); } });
    });
    r.on("timeout", () => { r.destroy(); done(null); });
    r.on("error", () => done(null));
  });
}

// every address on this PC's home networks (/24), the last place it was found first
async function search() {
  if (opts.last && opts.last.ip) { const f = await hello(opts.last.ip); if (f) return f; }
  const nets = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || [])
    if (a.family === "IPv4" && !a.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(a.address)) nets.push(a.address.split(".").slice(0, 3).join("."));
  for (const net of [...new Set(nets)]) {
    const ips = Array.from({ length: 254 }, (_, i) => `${net}.${i + 1}`);
    for (let i = 0; i < ips.length; i += 64) {
      const hit = (await Promise.all(ips.slice(i, i + 64).map(hello))).find(Boolean);
      if (hit) return hit;
    }
  }
  return null;
}

function url() { return registered && found ? found.url : ""; }

async function connect() {
  clearTimeout(timer);
  if (stopped || ws || connecting) return;
  const codes = opts.codes();
  if (!codes.length) return;
  connecting = true;
  try { found = await search().catch(() => null); } finally { connecting = false; }
  if (stopped || ws) return;
  if (!found) { timer = setTimeout(connect, 15 * 60e3); timer.unref?.(); return; }
  if (!opts.last || opts.last.ip !== found.ip || opts.last.url !== found.url) opts.remember(found);
  const host = new URL(found.url).hostname, ip = found.ip;
  // to the phone's address on this network, the certificate checked against its name
  const sock = new WebSocket(found.url.replace(/^https/, "wss") + "/host", {
    maxPayload: 80 * 1024 * 1024, servername: host,
    lookup: (h, o, cb) => (o && o.all ? cb(null, [{ address: ip, family: 4 }]) : cb(null, ip, 4)),
  });
  ws = sock;
  const send = (o) => { if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(o)); };
  let alive = true, heart = 0;
  const mine = new Set();     // requests that came through here, so a lost connection stops only those
  sock.on("open", () => {
    retry = 5000;
    for (const c of codes) send({ type: "register", code: c.code, secret: c.secret, name: c.name, noBan: !!c.noBan });
    heart = setInterval(() => { if (!alive) return sock.terminate(); alive = false; try { sock.ping(); } catch {} }, 20e3);
  });
  sock.on("pong", () => { alive = true; });
  sock.on("ping", () => { alive = true; });
  sock.on("message", async (raw) => {
    alive = true;
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === "registered") {
      if (!registered) { registered = true; opts.note("Connected to the home server (" + host + "): devices go through it when they can reach it"); opts.changed(url()); }
      return;
    }
    if (msg.type === "error") { opts.note("Home server: " + msg.error, "error"); return; }
    if (msg.type === "abort") { opts.abort(msg.id); return; }
    if (msg.type !== "req") return;
    const c = codes.find((x) => x.code === msg.code);
    if (!c) return send({ type: "fail", id: msg.id, error: "Unknown code" });
    mine.add(msg.id);
    try { await opts.request(send, sock, msg, !!c.guest); } finally { mine.delete(msg.id); }
  });
  sock.on("close", () => {
    clearInterval(heart);
    for (const id of mine) opts.abort(id);
    if (ws !== sock) return;
    ws = null;
    if (registered) { registered = false; opts.note("Lost the home server, devices use the Moonbase server meanwhile", "error"); opts.changed(""); }
    if (stopped) return;
    timer = setTimeout(connect, retry); timer.unref?.();
    retry = Math.min(retry * 2, 5 * 60e3);
  });
  sock.on("error", () => {});
}

module.exports = {
  // { codes: () => [{code, secret, name, guest, noBan}], request(send, ws, msg, guest), abort(id), note, changed(url), last, remember(found) }
  start(o) { opts = o; stopped = false; setTimeout(connect, 3000).unref?.(); setInterval(() => { if (!ws) connect(); }, 15 * 60e3).unref?.(); },
  // codes changed, guest mode or going online/offline: connect again with the new ones
  refresh() { if (!opts) return; const old = ws; ws = null; if (old) try { old.close(); } catch {} if (registered) { registered = false; opts.changed(""); } setTimeout(connect, 500); },
  // handing over to a new host version: let go of it; resume() if the handover didn't happen
  stop() { stopped = true; clearTimeout(timer); const old = ws; ws = null; if (old) try { old.close(); } catch {} if (registered && opts) { registered = false; opts.changed(""); } },
  resume() { if (!opts) return; stopped = false; connect(); },
  options(noBan) { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "options", noBan })); },
  url,
};
