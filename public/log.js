"use strict";
// Log: who used the PC from another device, and what started, stopped or woke it (host/pclog.js keeps and reads it on the PC).
// Uses the main page's helpers: $, $$, esc, pcCall, connected, store.
(() => {
let data = null, sig = "", timer = 0, err = "", run = 0, pc = "", show = "", days = 7, shown = 100;
const page = () => $("#logPage"), here = () => document.body.classList.contains("log-view");
const lang = () => document.documentElement.lang || undefined;
const clock = (t) => new Date(t).toLocaleTimeString(lang(), { hour: "2-digit", minute: "2-digit" });
function day(t) {
  const d = new Date(t), n = new Date(), y = new Date(n); y.setDate(n.getDate() - 1);
  if (d.toDateString() === n.toDateString()) return "Today";
  return d.toDateString() === y.toDateString() ? "Yesterday" : d.toLocaleDateString(lang(), { weekday: "long", day: "numeric", month: "long" });
}
function long(ms) {
  const m = Math.round(ms / 6e4);
  return m < 1 ? "less than a minute" : { raw: m < 60 ? m + " min" : Math.floor(m / 60) + " h" + (m % 60 ? " " + (m % 60) + " min" : "") };
}

const PC = { start: "PC started", shutdown: "PC shut down", restart: "PC restarted", sleep: "PC went to sleep", wake: "PC woke up", signin: "Someone signed in to Windows", signout: "Signed out of Windows" };
const DID = { cover: "Screen covered", uncover: "Screen cover taken off", shutdown: "Shutdown requested", sleep: "Sleep requested", cancel: "Shutdown cancelled", lock: "PC locked", web: "Web page opened on the PC", launch: "Program opened from the Hub",
  guestcode: "New guest code made", newcode: "New PC code made", gueston: "Guest mode turned on", guestoff: "Guest mode turned off", hostrestart: "Moonbase restarted", online: "Remote access turned on", offline: "Remote access turned off" };
const DONE = { app: "opened VS Code", window: "moved a window", signin: "used the sign-in screen", put: "sent files to the PC", get: "took files from the PC", clip: "used the clipboard" };
const WHY = { code: "wrong code", guestoff: "guest code used while guest mode was off", clock: "the device's clock was wrong", repeat: "a request was sent twice", other: "not a valid request" };
const REMOTE = ["remote", "connect", "refused", "did"];

// what happened, as [title, details]; a detail is a fixed text, or { raw } for a name or number that is never translated
function tell(x) {
  const by = x.by, d = [];
  if (by) d.push(by.here ? "on the PC itself" : by.self ? (by.self === "schedule" ? "by its schedule" : "by a shortcut") : by.name ? { raw: by.name } : "a device without a name");
  if (by && by.guest) d.push("with the guest code");
  if (x.k === "remote") {
    d.push(x.state === "open" ? "still open" : long(x.until - x.t));
    if (x.state === "lost") d.push("no end recorded");
    d.push(x.used ? "used the mouse or keyboard" : "only watched");
    for (const a of x.did) if (DONE[a]) d.push(DONE[a]);
    return ["Remote desktop", d];
  }
  if (x.k === "connect") return ["Device connected to Moonbase", d];
  if (x.k === "refused") {
    d.push(WHY[x.why] || WHY.other, "device unknown");
    if (x.n > 1) d.push({ raw: x.n + "×" });
    return [x.where === "desk" ? "Remote desktop refused" : "Connection refused", d];
  }
  if (x.k === "program") { d.push({ raw: x.what }); if (x.unseen) d.push("in the background, not visible on the screen"); return ["Moonbase started a program", d]; }
  if (x.k === "did") { if (x.what) d.push({ raw: x.what }); return [DID[x.a] || "Something else", d]; }
  if (x.a === "start" || x.a === "wake") {
    if (by) d.push("sent the wake-up signal shortly before");
    else d.push(x.source === "button" ? "power button" : x.source === "timer" ? "a timer in Windows" : x.source === "device" ? "a connected device" : "Windows didn't record by what");
    if (x.program) d.push({ raw: x.program });
    if (x.crash) d.push("it wasn't shut down properly before");
  } else if ((x.a === "shutdown" || x.a === "restart") && !by) {
    if (x.windows) d.push("from Windows itself, for example the Start menu or the power button");
    else if (x.program) d.push("by a program", { raw: x.program });
    else d.push("Windows didn't record by what");
  } else if (x.a === "sleep" && !by) d.push("Windows didn't record by what");
  return [PC[x.a] || "Something else", d];
}

function render() {
  const p = page(); if (!p) return;
  if (!show) { show = store.get("logShow", "all"); days = +store.get("logDays", 7) || 7; }
  p.innerHTML = `<div class="mon-wrap tk-wrap">
    <div class="hub-bar"><h1>Log</h1><span class="hub-sub">Who used your PC, and what started or stopped it</span></div>
    <div class="home-card"><div class="tk-tools"><div class="seg" id="lgShow"><button type="button" data-s="all">All</button><button type="button" data-s="remote">Remote access</button><button type="button" data-s="pc">This PC</button></div><span style="flex:1"></span>
      <select id="lgDays" aria-label="How far back"><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option></select></div>
      <p class="tk-empty" id="lgState" role="status" hidden></p><div id="lgList"></div></div>
    <p class="tk-note">A name is what a device calls itself. The log can't tell who was holding it. Windows records some causes, but never who pressed the power button. Remote access is logged from the day your PC got this version, for 90 days. What was typed, opened or copied is never logged.</p></div>`;
  for (const b of $$("#lgShow button")) b.onclick = () => { show = b.dataset.s; store.set("logShow", show); shown = 100; draw(); };
  $("#lgDays").value = String(days);
  $("#lgDays").onchange = (e) => { days = +e.target.value; store.set("logDays", days); sig = ""; shown = 100; refresh(); };
  p.onclick = (e) => { if (e.target.closest("#lgMore")) { shown += 200; draw(); } };
  draw(); refresh();
}
async function refresh() {
  clearTimeout(timer); const mine = ++run; if (!here()) return;
  const now = S.conn.mode + "|" + S.conn.code;
  if (now !== pc) { pc = now; data = null; sig = ""; draw(); }         // another PC: its own log
  if (!document.hidden) {
    if (!connected) { err = "Not connected to your PC"; draw(); }
    else try {
      const r = await pcCall("/pc/log", { days, sig }); if (mine !== run) return;
      if (!r.same) { data = r; sig = r.sig || ""; }
      if (!r.same || err) { err = ""; draw(); }
    } catch (e) {
      if (mine !== run) return;
      err = /unknown|not found|404/i.test(e.message) ? "Update Moonbase on your PC to see the log" : e.message.slice(0, 120); draw();
    }
  }
  timer = setTimeout(refresh, 15000);
}
function draw() {
  const el = $("#lgList"), st = $("#lgState"); if (!el) return;
  for (const b of $$("#lgShow button")) { b.classList.toggle("on", b.dataset.s === show); b.setAttribute("aria-pressed", b.dataset.s === show); }
  const l = data ? data.items.filter((x) => show === "all" || (show === "remote") === REMOTE.includes(x.k)) : [];
  const text = err || (!data ? "Loading…" : data.noWindows && show !== "remote" ? "Windows' own log couldn't be read, so starts and shutdowns are missing." : !l.length ? "Nothing in this time." : "");
  st.textContent = text; st.hidden = !text;
  let was = "", html = "";
  for (const x of l.slice(0, shown)) {
    const d = day(x.t), [title, parts] = tell(x);
    if (d !== was) { was = d; html += `<h3 class="lg-day">${esc(d)}</h3>`; }
    const bits = parts.map((t) => (t.raw !== undefined ? `<span translate="no">${esc(t.raw)}</span>` : `<span>${esc(t)}</span>`)).join("");
    html += `<div class="lg-row${x.k === "refused" || x.crash ? " lg-bad" : ""}"><time>${esc(clock(x.t))}</time><div><b>${title}</b><p>${bits}</p></div></div>`;
  }
  el.innerHTML = html + (l.length > shown ? `<button class="btn small" type="button" id="lgMore">Show more</button>` : "");
}
window.logOpen = render;
window.logClose = () => { clearTimeout(timer); run++; };
// a guest, or someone connected to another PC, never sees what was loaded before
window.logForget = () => { run++; clearTimeout(timer); data = null; sig = ""; if (page()) page().innerHTML = ""; };
window.addEventListener("albatrosslanguage", () => { if (here()) draw(); });      // the dates, too
document.addEventListener("visibilitychange", () => { if (!document.hidden && here()) refresh(); });
})();
