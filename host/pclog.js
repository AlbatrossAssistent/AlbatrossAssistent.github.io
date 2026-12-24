"use strict";
// The Log page: who used this PC from another device, and what started, stopped or woke it.
// Two sources:
// - pclog.jsonl, next to the PC program's other settings: written here by the host and by remote desktop's own program (deskhost.js),
//   one line per thing that happened. Never what was typed, copied or opened, never a code, a key, a file name or a web address.
// - Windows' own event log, only read: start, shutdown, restart, sleep, sign-in. It isn't copied; Windows decides how far back it goes.
// Honest about names: a device proves that it has this PC's code, but its name is what it calls itself. Windows names a program or a
// wake-up source at best, never a person. Lines are kept for 90 days and at most 2 MB. Guests never get here: /pc/ is closed to them.
const fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto"), child = require("child_process");
const FILE = path.join(process.env.ALBATROSS_DATA || __dirname, "pclog.jsonl");
const MAX = 1e6, KEEP = 90 * 864e5, MIN = 60e3;
const plain = (s, n = 60) => String(s || "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

function create({ file = FILE, now = Date.now, viewing = async () => null, tick = 15e3, events = windowsEvents } = {}) {
  // ---------- writing ----------
  function add(o) {
    try {
      try { if (fs.statSync(file).size > MAX) fs.renameSync(file, file + ".old"); } catch {}
      fs.appendFileSync(file, JSON.stringify({ t: now(), ...o }) + "\n");
    } catch {}                                                         // a full disk never stops what was being logged
  }
  const who = (d, guest) => (d && d.local ? { name: "", here: true } : { name: plain(d && d.name, 40), kind: plain(d && d.kind, 12), ...(guest ? { guest: true } : {}) });
  const keyOf = (d, guest) => (guest ? "g:" : "") + String((d && d.id) || "?").slice(0, 100);

  // a device using this PC through Moonbase: once, and again after half an hour without it
  const last = new Map();
  function connected(d, guest) {
    const k = keyOf(d, guest), t = now(), was = last.get(k) || 0; last.delete(k); last.set(k, t);
    if (last.size > 500) last.delete(last.keys().next().value);
    if (t - was > 30 * MIN) add({ k: "connect", by: who(d, guest) });
  }
  // turned away: many in a row are one line with a number, so nobody can fill the log with them
  const refusals = new Map();
  function refused(message, where) {
    const why = /guest mode is turned off/i.test(message) ? "guestoff" : /wrong/i.test(message) ? "code" : /expired/i.test(message) ? "clock" : /repeated/i.test(message) ? "repeat" : "other", k = why + where, r = refusals.get(k), t = now();
    if (r && t - r.t < 10 * MIN) { r.n++; return; }
    if (r && r.n) add({ k: "refused", why, where, n: r.n, since: r.t });
    refusals.set(k, { t, n: 0 }); add({ k: "refused", why, where, n: 1 });
  }
  function flush() { const t = now(); for (const [k, r] of refusals) if (t - r.t >= 10 * MIN) { if (r.n) add({ k: "refused", why: k.replace(/(host|desk)$/, ""), where: /desk$/.test(k) ? "desk" : "host", n: r.n, since: r.t }); refusals.delete(k); } }

  // ---------- remote desktop: from the first picture until nobody looks anymore ----------
  const open = new Map();
  function session(d) {
    const k = keyOf(d); let s = open.get(k);
    if (!s) { s = { id: crypto.randomBytes(6).toString("hex"), start: now(), last: now(), noted: now(), streams: 0, live: false, used: false, did: new Set() }; open.set(k, s); add({ k: "remote", e: "start", s: s.id, by: who(d) }); }
    s.last = now(); return s;
  }
  async function look() {
    flush(); if (!open.size) return;
    let v = null; if ([...open.values()].some((s) => s.live)) v = await viewing().catch(() => null);
    for (const [k, s] of open) {
      if (s.live && v && v.on) { s.last = now(); if (v.used) s.used = true; } else if (s.live && v) s.live = false;
      if (s.streams > 0) s.last = now();
      const line = { k: "remote", s: s.id, used: s.used, did: [...s.did], until: s.last };
      if (now() - s.last > 45e3) { open.delete(k); add({ ...line, e: "end" }); }
      else if (now() - s.noted > 5 * MIN) { s.noted = now(); add({ ...line, e: "on" }); }                  // so a power cut still leaves how long it was
    }
  }
  const timer = tick ? setInterval(() => look().catch(() => {}), tick) : null; if (timer) timer.unref();
  /** pictures being sent; returns what to call when they stop */
  function watching(d) { if (!d) return () => {}; const s = session(d); s.streams++; let done = false; return () => { if (!done) { done = true; s.streams--; s.last = now(); } }; }

  // ---------- one request that reached the PC, after it was answered ----------
  function request(d, method, p, body, status, out) {
    if (!d || status !== 200 || method !== "POST") return;
    let j = {}; try { j = JSON.parse(body || "{}") || {}; } catch {}
    const by = who(d);
    if (p === "/pc/desk" || p === "/pc/rtc" || p === "/pc/cover" || p.startsWith("/pc/rd")) {
      if (d.local && !(p === "/pc/cover" && typeof j.on === "boolean")) return;                             // the PC's own page
      if (p === "/pc/cover") { if (typeof j.on === "boolean") add({ k: "did", a: j.on ? "cover" : "uncover", by }); return; }
      if (p === "/pc/desk" && ["screens", "windows"].includes(j.t)) return;
      const s = session(d);
      if (p === "/pc/rtc") { if (j.sdp) s.live = true; }
      else if (p === "/pc/desk") {
        if (j.t === "app") { if (j.action === "open") s.did.add("app"); } else if (j.t === "bringWindow") s.did.add("window");
        else { s.used = true; if (j.signin === true) s.did.add("signin"); }
      } else if (p === "/pc/rdput") s.did.add("put"); else if (p === "/pc/rdget") s.did.add("get"); else if (p === "/pc/rdclip") s.did.add("clip");
      return;
    }
    const a = { "/pc/shutdown": "shutdown", "/pc/sleep": "sleep", "/pc/cancel": "cancel", "/pc/lockpc": "lock", "/pc/openurl": "web", "/pc/launch": "launch" }[p]
      || (p === "/pc/guest" && { "new-code": "guestcode", "reset-guest-code": "guestcode", "new-admin-code": "newcode", "reset-admin-code": "newcode", toggle: j.enabled !== false ? "gueston" : "guestoff" }[j.action])
      || (p === "/pc/host" && { restart: "hostrestart", online: j.on !== false ? "online" : "offline", guest: j.on !== false ? "gueston" : "guestoff" }[j.action]);
    if (a) add({ k: "did", a, by, ...(a === "launch" ? { what: plain(out && out.name) } : {}), ...(a === "shutdown" ? { secs: Number(out && out.seconds) || 60 } : {}) });
  }
  /** something Moonbase did on its own: a schedule or a shortcut */
  const self = (a, by) => add({ k: "did", a, by: { name: "", self: plain(by, 20) } });

  // ---------- reading ----------
  function lines(since) {
    const out = [];
    for (const f of [file + ".old", file]) { let s = ""; try { s = fs.readFileSync(f, "utf8"); } catch { continue; } for (const l of s.split("\n")) if (l) try { const j = JSON.parse(l); if (j && j.t >= since) out.push(j); } catch {} }
    return out;
  }
  function own(since) {
    const out = [], by = new Map();
    for (const l of lines(Math.min(since, now() - KEEP))) {
      if (l.k !== "remote") { if (l.t >= since) out.push(l); continue; }
      if (l.e === "start") { const x = { k: "remote", t: l.t, by: l.by, until: l.t, used: false, did: [], state: "open" }; by.set(l.s, x); out.push(x); continue; }
      const x = by.get(l.s); if (x) Object.assign(x, { until: l.until, used: l.used, did: l.did || [], state: l.e === "end" ? "ended" : "open" });
    }
    // no end was written (the PC lost power, or the program was closed): not still open
    for (const x of by.values()) if (x.state === "open" && now() - x.until > 6 * MIN) x.state = "lost";
    return out.filter((x) => (x.until || x.t) >= since);
  }
  let cache = { t: 0, days: 0, v: null };
  async function list(days) {
    const since = now() - days * 864e5;
    if (!cache.v || cache.days !== days || now() - cache.t > MIN) { let v = null; try { v = pcEvents(await events(days)); } catch {} cache = { t: now(), days, v: v || [], bad: !v }; }
    const mine = own(since), pc = cache.v.filter((e) => e.t >= since).map((e) => ({ ...e }));
    // what was asked for from here shortly before says who it was
    const asked = mine.filter((x) => x.k === "did" && ["shutdown", "sleep"].includes(x.a)), wakes = mine.filter((x) => x.k === "wake");
    for (const e of pc) {
      if (e.a === "shutdown" || e.a === "sleep") { const x = asked.filter((x) => x.a === e.a && e.t >= x.t - 5e3 && e.t - x.t < (x.secs || 120) * 1000 + 3 * MIN).pop(); if (x && !mine.some((c) => c.k === "did" && c.a === "cancel" && c.t >= x.t && c.t < e.t)) e.by = x.by; }
      if (e.a === "start" || e.a === "wake") { const x = wakes.filter((x) => e.t >= x.t - 2 * MIN && e.t - x.t < 10 * MIN).pop(); if (x) e.by = x.by; }
    }
    return { items: [...mine.filter((x) => x.k !== "wake"), ...pc].sort((a, b) => b.t - a.t).slice(0, 1500), noWindows: cache.bad };
  }
  async function handle(method, body, d) {
    let j = {}; try { j = JSON.parse(body || "{}") || {}; } catch {}
    if (method !== "POST") return [405, { error: "POST" }];
    // the device that sent the wake-up signal says so once it is connected
    if (j.action === "woke") { const at = Number(j.at); if (d && at > now() - 864e5 && at <= now() + 2 * MIN) add({ k: "wake", t: Math.min(at, now()), by: who(d) }); return [200, { ok: true }]; }
    const v = await list([7, 30, 90].includes(+j.days) ? +j.days : 7), sig = crypto.createHash("sha1").update(JSON.stringify(v)).digest("hex").slice(0, 16);
    return [200, sig === j.sig ? { same: true } : { ...v, sig }];
  }
  // ---------- programs Moonbase starts: visible ones, and those that go on without it ----------
  // Its own small helpers would drown the rest, so they are left out. Only the program's name is kept, never what it was given.
  const HELPERS = /^(powershell|pwsh|cmd|conhost|wscript|nvidia-smi|query|shutdown|taskkill|tasklist|schtasks|wevtutil|fltmc|reg|curl|tar|where|whoami|netsh|icacls|attrib|ffmpeg|ffprobe|tailscale|node|electron|albatross|moonbase)(\.exe)?$/i;
  const started = new Map();
  function program(exe, o) {
    const name = path.win32.basename(String(exe || "").replace(/"/g, "")).slice(0, 60);
    if (!name || HELPERS.test(name) || String(exe) === process.execPath || !(o && (o.detached || o.windowsHide === false))) return;
    const t = now(); if (t - (started.get(name) || 0) < MIN) return; started.set(name, t);
    add({ k: "program", what: plain(name), ...(process.platform === "win32" && !process.env.SESSIONNAME ? { unseen: true } : {}) });      // started at boot: Windows shows nobody its windows
  }
  function watchPrograms() {
    const real = child.spawn; if (real.logged) return;
    child.spawn = function (exe, args, o) { try { program(exe, Array.isArray(args) ? o : args); } catch {} return real.apply(this, arguments); }; child.spawn.logged = true;
  }
  return { add, connected, refused, watching, request, self, handle, look, program, watchPrograms, close: () => clearInterval(timer) };
}

// ---------- Windows' event log ----------
const P = "Microsoft-Windows-";
function windowsEvents(days) {
  if (process.platform !== "win32") return Promise.reject(new Error("Windows only"));
  const names = ["Kernel-General", "Kernel-Boot", "Kernel-Power", "Winlogon", "Power-Troubleshooter"].map((n) => P + n).concat("User32", "EventLog").map((n) => `@Name='${n}'`).join(" or ");
  const q = `*[System[(${[1, 12, 27, 41, 42, 109, 1074, 6008, 7001, 7002].map((n) => "EventID=" + n).join(" or ")}) and TimeCreated[timediff(@SystemTime) <= ${days * 864e5}] and Provider[${names}]]]`;
  return new Promise((ok, no) => child.execFile(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "wevtutil.exe"), ["qe", "System", "/q:" + q, "/f:xml", "/rd:true", "/c:4000"], { windowsHide: true, timeout: 20e3, maxBuffer: 3e7 }, (e, out) => (e ? no(e) : ok(String(out)))));
}
const unxml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
/** Windows' many lines about one start or shutdown, as one each */
function pcEvents(xml) {
  const raw = [];
  for (const [e] of String(xml).matchAll(/<Event [\s\S]*?<\/Event>/g)) {
    const one = (r) => (r.exec(e) || [])[1] || "", d = {};
    for (const m of e.matchAll(/<Data Name=['"](\w+)['"]>([^<]*)</g)) d[m[1]] = unxml(m[2]);
    raw.push({ p: one(/Provider Name=['"]([^'"]+)/).replace(P, ""), id: +one(/<EventID[^>]*>(\d+)/), t: Date.parse(one(/SystemTime=['"]([^'"]+)/)), d });
  }
  raw.sort((a, b) => a.t - b.t);
  const out = [], near = (a, t, ms) => { for (let i = out.length - 1; i >= 0 && t - out[i].t < ms; i--) if (a.includes(out[i].a)) return out[i]; return null; };
  const make = (a, t, ms, o = {}, also = [a]) => { let x = near(also, t, ms); if (!x) { x = { k: "pc", a, t }; out.push(x); } return Object.assign(x, o); };
  for (const { p, id, t, d } of raw) {
    if (!t) continue;
    if (p === "User32" && id === 1074) {
      const exe = path.win32.basename((d.param1 || "").replace(/ \([^)]*\)$/, "")), again = /restart|reboot|neu ?start/i.test(d.param5 || "");
      make(again ? "restart" : "shutdown", t, 3 * MIN, { program: plain(exe), ...(/^winlogon\.exe$/i.test(exe) ? { windows: true } : {}) }, ["shutdown", "restart"]);
    } else if (p === "Kernel-Power" && id === 109) { const x = make("shutdown", t, 3 * MIN, {}, ["shutdown", "restart"]); if (d.ShutdownActionType === "5") x.a = "restart"; }
    else if (p === "Kernel-Power" && id === 42) { const s = +d.TargetState; if (s === 6) make("shutdown", t, 3 * MIN, {}, ["shutdown", "restart"]); else make("sleep", t, MIN, s === 5 ? { deep: true } : {}); }
    else if ((p === "Kernel-Power" && id === 41) || (p === "EventLog" && id === 6008)) { const s = near(["start"], t, 5 * MIN); if (s) s.crash = true; else make("start", t, MIN, { crash: true }); }
    else if (p === "Kernel-General" && id === 12) make("start", t, MIN);
    else if (p === "Kernel-Boot" && id === 27) { if (d.BootType === "2") make("wake", t, MIN); else make("start", t, MIN); }
    else if (p === "Power-Troubleshooter" && id === 1) {
      const x = near(["start", "wake"], t, MIN) || make("wake", t, MIN), src = +d.WakeSourceType;
      if (src === 1) x.source = "button"; else if (src === 6) x.source = "timer"; else if (src === 5) { x.source = "device"; x.program = plain(d.WakeSourceText); }
    } else if (p === "Winlogon") out.push({ k: "pc", a: id === 7001 ? "signin" : "signout", t });
  }
  // a sleep that was the first half of a shutdown, and a restart's own start, stay: both are what happened
  return out;
}
let one = null;
const main = () => one || (one = create({ viewing: rtcViewing }));
/** live video runs in the Windows app: is someone looking right now? null when it can't say (an older app) */
async function rtcViewing() {
  const info = JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA || "", "Albatross", "rtc.json"), "utf8"));
  const r = await fetch("http://127.0.0.1:" + info.port + "/viewing", { method: "POST", headers: { "x-token": info.token }, body: "{}", signal: AbortSignal.timeout(3000) });
  return r.ok ? r.json() : null;
}
module.exports = { create, pcEvents, main };
