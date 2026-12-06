"use strict";
// Albatross Remote's own screen (the Android app; app.js loads this only there, once it is connected to a PC). Like Albatross Gluco:
// black or white, flat lists. It shows the PC, whether it answers and how fast (the ping, measured every 2 seconds with a small
// request to the PC, end-to-end encrypted like everything else), the way the connection goes, a big "Show desktop" button, the
// desktop's options (remote.js reads them when it opens) and the app's updates. The desktop itself is remote.js; Back comes back here.
// Uses the main page's helpers: $, esc, toast, pcCall, setView, S, saveSettings, connected, remotePC.
(() => {
const A = window.AlbatrossRemote;
const FACE = "M9,3H19A6,6 0,0 1,25 9V19A6,6 0,0 1,19 25H9A6,6 0,0 1,3 19V9A6,6 0,0 1,9 3ZM9.91,10.47H10.85A1.88,1.88 0,0 1,12.73 12.35V15.12A1.88,1.88 0,0 1,10.85 17H9.91A1.88,1.88 0,0 1,8.02 15.12V12.35A1.88,1.88 0,0 1,9.91 10.47ZM17.15,10.47H18.09A1.88,1.88 0,0 1,19.98 12.35V15.12A1.88,1.88 0,0 1,18.09 17H17.15A1.88,1.88 0,0 1,15.27 15.12V12.35A1.88,1.88 0,0 1,17.15 10.47Z";
const CSS = `
#raHome { --bg: #000; --fg: #F5F5F7; --muted: #8E8E93; --line: rgba(255,255,255,.1); --soft: rgba(255,255,255,.06); --green: #30D158; --amber: #FF9F0A; --red: #FF453A; --violet: #5E5CE6;
  position: fixed; inset: 0; z-index: 55; overflow-y: auto; background: var(--bg); color: var(--fg); padding: 20px 22px 48px; box-sizing: border-box;
  font-family: "google-sans", "Google Sans", "Google Sans Text", system-ui, Roboto, sans-serif; -webkit-font-smoothing: antialiased; color-scheme: dark; }
@media (prefers-color-scheme: light) { #raHome { --bg: #fff; --fg: #111; --muted: #8A8A8E; --line: rgba(0,0,0,.08); --soft: rgba(0,0,0,.04); --green: #16A34A; --amber: #D97706; --red: #E5484D; color-scheme: light; } }
#raHome[hidden] { display: none; }
#raHome * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
#raHome header { display: flex; align-items: center; gap: 10px; }
#raHome .logo { width: 28px; height: 28px; border-radius: 8px; background: var(--violet); display: grid; place-items: center; } #raHome .logo svg { width: 18px; height: 18px; }
#raHome header b { font-size: 16px; font-weight: 600; flex: 1; }
#raHome .state { font-size: 13px; color: var(--muted); display: flex; align-items: center; gap: 6px; }
#raHome .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--muted); display: inline-block; flex: none; }
#raHome .dot.ok { background: var(--green); } #raHome .dot.bad { background: var(--red); } #raHome .dot.slow { background: var(--amber); }
#raHome .hero { padding: 28px 0 4px; }
#raHome .pc { font-size: 15px; color: var(--muted); }
#raHome .val { display: flex; align-items: baseline; gap: 8px; margin-top: 6px; }
#raHome .val b { font-size: 60px; font-weight: 600; letter-spacing: -.04em; line-height: 1; font-variant-numeric: tabular-nums; }
#raHome .val span { font-size: 22px; color: var(--muted); }
#raHome .sub { margin-top: 10px; font-size: 14px; color: var(--muted); } #raHome .sub em { font-style: normal; color: var(--fg); }
#raHome .chart svg { display: block; width: 100%; height: 90px; margin-top: 16px; overflow: visible; }
#raHome .chart text { font-size: 11px; fill: var(--muted); font-family: inherit; }
#raHome .go { margin-top: 22px; width: 100%; height: 56px; border: 0; border-radius: 16px; background: var(--fg); color: var(--bg); font: inherit; font-size: 17px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 10px; }
#raHome .go:active { transform: scale(.98); } #raHome .go svg { width: 20px; height: 20px; }
#raHome section { margin-top: 34px; }
#raHome h2 { margin: 0 0 4px; font-size: 13px; font-weight: 500; color: var(--muted); }
#raHome .row { display: flex; align-items: center; gap: 14px; min-height: 54px; padding: 10px 0; border-bottom: 1px solid var(--line); font-size: 16px; }
#raHome .row > div:first-child { flex: 1; min-width: 0; }
#raHome .row small { display: block; color: var(--muted); font-size: 13px; margin-top: 3px; line-height: 1.35; }
#raHome .row.col { flex-direction: column; align-items: stretch; gap: 10px; }
#raHome .sw { position: relative; width: 46px; height: 28px; flex: none; }
#raHome .sw input { opacity: 0; position: absolute; inset: 0; margin: 0; z-index: 1; }
#raHome .sw i { position: absolute; inset: 0; border-radius: 99px; background: var(--soft); outline: 1px solid var(--line); transition: background .2s; }
#raHome .sw i::after { content: ""; position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 50%; background: var(--fg); transition: transform .2s; }
#raHome .sw input:checked + i { background: var(--fg); } #raHome .sw input:checked + i::after { background: var(--bg); transform: translateX(18px); }
#raHome .seg { display: flex; padding: 2px; border-radius: 10px; background: var(--soft); }
#raHome .seg button { flex: 1; border: 0; background: none; color: var(--muted); font: inherit; font-size: 14px; font-weight: 500; padding: 7px 8px; border-radius: 8px; }
#raHome .seg button.on { background: var(--fg); color: var(--bg); }
#raHome .btn { border: 1px solid var(--line); background: none; color: var(--fg); font: inherit; font-size: 14px; font-weight: 500; padding: 8px 14px; border-radius: 99px; white-space: nowrap; }
#raHome .btn.solid { background: var(--fg); color: var(--bg); border-color: transparent; }
#raHome .btn.danger { color: var(--red); }`;

const R = { pings: [], name: "", fails: 0, timer: 0, desk: false, up: {}, armed: 0 };
const ls = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

function el() {
  let h = document.getElementById("raHome"); if (h) return h;
  const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  h = document.createElement("div"); h.id = "raHome"; document.body.appendChild(h);
  h.addEventListener("click", onClick); h.addEventListener("change", onChange);
  return h;
}

// the ping: one small request to the PC (GET /pc/info), its round trip in ms
async function ping() {
  if (R.desk || document.hidden) return;
  const t0 = performance.now();
  try {
    const j = await pcCall("/pc/info", null, "GET");
    R.name = (j && j.name) || R.name; R.fails = 0;
    R.pings.push(Math.round(performance.now() - t0));
  } catch { R.fails++; R.pings.push(null); }
  if (R.pings.length > 60) R.pings.shift();
  paint();
}
const quality = (ms) => ms == null ? ["bad", "No answer"] : ms < 60 ? ["ok", "Very fast"] : ms < 150 ? ["ok", "Good"] : ms < 300 ? ["slow", "Slow"] : ["bad", "Very slow"];

function chart() {
  const W = Math.max(260, (document.getElementById("raHome")?.clientWidth || 360) - 44), H = 90, n = 60;
  const pts = R.pings.map((v, i) => [i + (n - R.pings.length), v]).filter(([, v]) => v != null);
  if (pts.length < 2) return "";
  const hi = Math.max(100, ...pts.map(([, v]) => v)) * 1.15, x = (i) => (i / (n - 1)) * W, y = (v) => H - 14 - (v / hi) * (H - 20);
  const d = pts.map(([i, v], k) => (k ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join(" ");
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><text x="0" y="${H - 1}">2 min ago</text><text x="${W}" y="${H - 1}" text-anchor="end">now</text></svg></div>`;
}

function paint() {
  const h = el(); if (h.hidden) return;
  const last = R.pings.length ? R.pings[R.pings.length - 1] : undefined, ok = R.pings.filter((v) => v != null);
  const avg = ok.length ? Math.round(ok.slice(-15).reduce((a, b) => a + b, 0) / Math.min(15, ok.length)) : null;
  const [cls, word] = last === undefined ? ["", "Connecting…"] : quality(last);
  const q = ls("burrow.rdQuality", "auto"), up = R.up = (() => { try { return JSON.parse(A.update()); } catch { return {}; } })();
  const route = remotePC() ? "through the Albatross server, end-to-end encrypted" : "on this network";
  const scroll = h.scrollTop;
  h.innerHTML = `
  <header><span class="logo"><svg viewBox="0 0 28 28"><path fill="#fff" fill-rule="evenodd" d="${FACE}"/></svg></span><b>Albatross Remote</b>
    <span class="state"><span class="dot ${cls}"></span>${last === undefined ? "Connecting" : last == null ? "Offline" : "Connected"}</span></header>
  <div class="hero">
    <div class="pc">${esc(R.name || "Your PC")}</div>
    <div class="val"><b>${last == null ? "–" : last}</b><span>${last == null ? "" : "ms ping"}</span></div>
    <div class="sub"><em>${word}</em>${avg != null ? " · average " + avg + " ms" : ""} · ${route}</div>
    ${chart()}
    <button class="go" type="button" data-a="desk"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>Show desktop</button>
  </div>
  <section><h2>Desktop</h2>
    <div class="row col"><div>Picture<small>Auto adapts to the connection; Sharp for text, Fast for movement</small></div>
      <div class="seg">${[["auto", "Auto"], ["sharp", "Sharp"], ["normal", "Normal"], ["fast", "Fast"]].map(([v, l]) => `<button type="button" data-q="${v}" class="${v === q ? "on" : ""}">${l}</button>`).join("")}</div></div>
    <div class="row"><div>Turn the PC's screen off<small>While you control it, the PC shows “Under operation of Albatross”</small></div><label class="sw"><input type="checkbox" data-k="burrow.rdCover"${ls("burrow.rdCover", false) ? " checked" : ""}><i></i></label></div>
    <div class="row"><div>Fit to this screen<small>The PC's desktop takes this phone's shape</small></div><label class="sw"><input type="checkbox" data-k="burrow.rdFit"${ls("burrow.rdFit", false) ? " checked" : ""}><i></i></label></div>
  </section>
  <section><h2>PC</h2>
    <div class="row"><div>${esc(R.name || "Your PC")}<small>Remote code ${esc(String(S.conn.code || "").slice(0, 4))}-••••-••••-••••</small></div><button class="btn danger" type="button" data-a="forget">${Date.now() - R.armed < 4000 ? "Tap again" : "Disconnect"}</button></div>
  </section>
  <section><h2>App</h2>
    <div class="row"><div>Version ${esc(up.current || A.version())}<small>${up.state === "downloading" ? "Downloading " + (up.progress >= 0 ? up.progress + "%" : "…") : up.state === "installing" ? "Installing…" : up.note ? esc(up.note) : up.latest ? "Version " + esc(up.latest) + " is ready" : "Up to date"}</small></div>
      ${up.latest && up.state !== "downloading" && up.state !== "installing" ? '<button class="btn solid" type="button" data-a="update">Update</button>' : '<button class="btn" type="button" data-a="check">Check for updates</button>'}</div>
    ${A.hasAlbatross() ? '<div class="row"><div>Albatross<small>The main app, on this phone</small></div><button class="btn" type="button" data-a="albatross">Open</button></div>' : ""}
  </section>`;
  h.scrollTop = scroll;
}

function onClick(e) {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.q) { lsSet("burrow.rdQuality", b.dataset.q); return paint(); }
  const a = b.dataset.a;
  if (a === "desk") return showDesk();
  if (a === "check") { A.checkUpdate(); toast("Looking for updates…"); setTimeout(paint, 2500); return; }
  if (a === "update") { A.installUpdate(); setTimeout(paint, 500); return; }
  if (a === "albatross") return A.openAlbatross();
  if (a === "forget") {
    if (Date.now() - R.armed > 4000) { R.armed = Date.now(); paint(); setTimeout(paint, 4100); return; }
    S.conn = { ...S.conn, mode: "local", code: "" }; saveSettings(); location.reload();
  }
}
function onChange(e) { const k = e.target.dataset && e.target.dataset.k; if (k) lsSet(k, e.target.checked); }

// the desktop (remote.js) over this screen; Back (Android) comes back here and the desktop stops
function showDesk() {
  R.desk = true; el().hidden = true;
  history.pushState({ raDesk: 1 }, "");
  setView("remote");
}
function showHome() {
  R.desk = false; el().hidden = false;
  if (window.remoteClose) window.remoteClose();
  setView("home");
  paint(); ping();
}
addEventListener("popstate", () => { if (R.desk) showHome(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && !R.desk) ping(); });
// the update's progress while it downloads
setInterval(() => { if (!R.desk && (R.up.state === "downloading" || R.up.state === "installing")) paint(); }, 1000);

el(); paint(); ping();
R.timer = setInterval(ping, 2000);
})();
