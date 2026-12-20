// Remote desktop at the Windows sign-in and lock screen: talks to the small Windows service that can show it (desktop/SigninScreen.cs,
// off until it is switched on in the app's tray menu). Without the service everything here says "not there" and nothing changes.
// What is typed there can be a Windows password: it is passed on and never kept or logged.
const net = require("net");
const PIPE = process.env.MOONBASE_SIGNIN_PIPE || "\\\\.\\pipe\\MoonbaseSignin";      // (the tests use their own)
const PROTOCOL = 1;

let sock = null, opening = null, buf = "", waiting = null, queue = Promise.resolve(), idle = 0;
function drop(e) {
  const s = sock, w = waiting; sock = null; waiting = null; buf = "";
  if (s) s.destroy();
  if (w) { clearTimeout(w.t); w.no(e || new Error("The sign-in screen service stopped.")); }
}
function open() {
  if (sock) return Promise.resolve();
  if (!opening) opening = new Promise((ok, no) => {
    const s = net.connect(PIPE);
    const t = setTimeout(() => s.destroy(new Error("The sign-in screen service doesn't answer.")), 3000);
    s.setEncoding("latin1");
    s.once("connect", () => { clearTimeout(t); sock = s; buf = ""; ok(); });
    s.on("data", (d) => {
      if (s !== sock) return;
      const from = buf.length; buf += d;
      const k = buf.indexOf("\n", from); if (k < 0) return;
      const line = buf.slice(0, k), w = waiting; buf = buf.slice(k + 1); waiting = null;
      if (w) { clearTimeout(w.t); w.ok(line); }
    });
    s.on("error", (e) => { clearTimeout(t); no(e); if (s === sock) drop(); });
    s.on("close", () => { clearTimeout(t); no(new Error("closed")); if (s === sock) drop(); });
  }).finally(() => { opening = null; });
  return opening;
}
// one line there, one line back, one after the other
function ask(line) {
  const r = queue.then(async () => {
    await open();
    clearTimeout(idle); idle = setTimeout(() => { if (!waiting) drop(); }, 40000); idle.unref?.();      // unused: let go, the service ends its helper
    return new Promise((ok, no) => {
      waiting = { ok, no, t: setTimeout(() => drop(new Error("The sign-in screen took too long.")), 12000) };
      sock.write(line + "\n");
    });
  });
  queue = r.catch(() => {});
  return r;
}

// null: the service isn't there. Otherwise { mode }: "signin" (nobody signed in), "locked", "open" (in use), "busy", "none"
let cache = { t: 0, v: null }, asking = null;
function state() {
  if (process.platform !== "win32") return Promise.resolve(null);
  if (Date.now() - cache.t < (cache.v ? 1000 : 5000)) return Promise.resolve(cache.v);
  if (!asking) asking = ask("state").then((r) => { const m = /^ok (\d+) (\w+)$/.exec(r); return m && Number(m[1]) === PROTOCOL ? { mode: m[2] } : null; }, () => null)
    .then((v) => { cache = { t: Date.now(), v }; return v; }).finally(() => { asking = null; });
  return asking;
}
const shown = (s) => !!s && (s.mode === "signin" || s.mode === "locked" || s.mode === "busy");

const said = (r) => {
  if (r === "ok" || r.startsWith("ok ")) return r;
  cache.t = 0;
  const why = r.slice(3), e = new Error(why === "busy" ? "Windows is asking for an administrator's approval. Only someone at the PC can answer that."
    : why === "open" ? "The PC is unlocked." : why === "none" ? "The PC's screen is off." : "The PC couldn't show its sign-in screen.");
  e.status = 409; e.over = why === "open"; throw e;
};
const button = (b) => (b === "right" ? 1 : b === "middle" ? 2 : 0);
const place = (j) => ["x", "y"].map((k) => Math.round(Math.max(0, Math.min(1, Number(j[k]) || 0)) * 65535)).join(" ");
// the same inputs as remote desktop's /pc/desk; vkOf and scanOf come from there
async function input(j, { vkOf, scanOf }) {
  const send = async (l) => said(await ask(l)), b = button(j.button);
  if (j.t === "sas") await send("sas");
  else if (j.t === "move") await send("move " + place(j));
  else if (j.t === "down" || j.t === "up") { await send("move " + place(j)); await send(`button ${b} ${j.t === "down" ? 1 : 0}`); }
  else if (j.t === "click") { await send("move " + place(j)); for (let i = Math.max(1, Math.min(3, Number(j.count) || 1)); i > 0; i--) { await send(`button ${b} 1`); await send(`button ${b} 0`); } }
  else if (j.t === "wheel") { await send("move " + place(j)); await send(`wheel ${Math.max(-2400, Math.min(2400, Math.round(Number(j.dy) || 0)))} ${j.horizontal ? 1 : 0}`); }
  else if (j.t === "key" && j.scan && scanOf(j.code)) await send(`sc ${scanOf(j.code)} ${j.down ? 1 : 0}`);
  else if (j.t === "key") { const vk = vkOf(j.code || j.key); if (vk) await send(`vk ${vk} ${j.down ? 1 : 0}`); }
  else if (j.t === "combo") {
    const vks = String(j.combo || "").split("+").map((x) => vkOf(x.trim())).filter(Boolean).slice(0, 4);
    for (const vk of vks) await send(`vk ${vk} 1`);
    for (const vk of vks.reverse()) await send(`vk ${vk} 0`);
  } else if (j.t === "text") { const t = String(j.text || "").slice(0, 2000); if (t) await send("text " + Buffer.from(t).toString("base64")); }
  else return [400, { error: "Unknown remote desktop action" }];
  changed?.();
  return [200, { ok: true }];
}

let changed = null;      // an input came: the next picture right away
// like remote desktop's pictures (remotedesk.js, stream), of the sign-in screen; { signinOver: true } when someone has signed in
async function stream(j, write, signal, busy, note) {
  const gap = 1000 / Math.max(1, Math.min(12, Number(j.fps) || 8));
  const max = Math.max(480, Math.min(2560, Math.round(Number(j.max) || 1280))), q = Math.max(25, Math.min(90, Math.round(Number(j.q) || 60)));
  if (note) note("Remote desktop: someone with your code is viewing this PC's sign-in screen");
  let since = "-", size = "", lastKa = Date.now(), dirty = false, wake = null;
  const mine = changed = () => { dirty = true; wake?.(); };
  try {
    while (!signal?.aborted) {
      const t0 = Date.now(); dirty = false;
      if (!(busy && busy())) {
        try {
          const r = await ask(`shot ${max} ${q} ${since}`);
          if (r !== "same") {
            const [, w, h, id, img] = said(r).split(" ");
            if (size !== w + h) { size = w + h; write(JSON.stringify({ screens: [{ i: 0, name: "signin", x: 0, y: 0, w: +w, h: +h, primary: true }], screen: 0, inputBatch: true }) + "\n"); }
            since = id; lastKa = Date.now();
            write(JSON.stringify({ img, w: +w, h: +h, screen: 0 }) + "\n");
          }
        } catch (e) {
          if (e.over) { write(JSON.stringify({ signinOver: true }) + "\n"); return; }
          since = "-"; write(JSON.stringify({ error: e.message }) + "\n");
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
      if (Date.now() - lastKa > 15000) { lastKa = Date.now(); write(JSON.stringify({ ka: 1 }) + "\n"); }
      if (!dirty) await new Promise((ok) => { const t = setTimeout(ok, Math.max(15, gap - (Date.now() - t0))); wake = () => { clearTimeout(t); ok(); }; });
      wake = null;
      if (dirty) await new Promise((r) => setTimeout(r, 30));
    }
  } finally { if (changed === mine) changed = null; if (note) note("Remote desktop: nobody is viewing the sign-in screen anymore"); }
}
module.exports = { state, shown, input, stream, close: () => drop() };
