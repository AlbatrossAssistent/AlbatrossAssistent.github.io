"use strict";
// Phone at home: the screen of the phone at home that runs Moonbase Server, live on this device, to fix it from anywhere.
// Your PC reaches it over Android's wireless debugging and passes the pictures on (host/spare.js); you tap, swipe, use its
// buttons and type. Apps that keep their screen out of pictures (CamAPS FX does) show as text instead: what's on screen and where.
// A touch or typing in CamAPS FX (it doses insulin) always asks you first.
// Uses the main page's helpers: $, esc, toast, pcCall, setView.
(() => {
const S = { open: false, gen: 0, hash: "", w: 1080, h: 2400, black: false, mode: "auto", st: null, ui: null, uiAt: 0, uiBusy: false, kick: null, lastErr: "" };
const page = () => document.getElementById("sparePage");
const I = (d) => `<svg class="i" viewBox="0 0 24 24">${d}</svg>`;
const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); S.kick = () => { clearTimeout(t); r(); }; });
const APPS = { "com.camdiab.fx_alert.mgdl": "CamAPS FX", "io.github.albatrossassistent.server": "Moonbase Server", "io.github.albatrossassistent.glucoapp": "Gluco", "com.google.android.apps.nexuslauncher": "Home screen", "com.android.systemui": "System" };
const appName = (p) => APPS[p] || (/^com\.camdiab\./.test(p) ? "CamAPS FX" : p ? p.split(".").slice(-1)[0] : "");

const CSS = `
body:not(.spare-view) #sparePage { display: none; }
body.spare-view main > :not(#sparePage):not(.topbar) { display: none !important; }
body.spare-view #sparePage { position: fixed; inset: 0; z-index: 90; height: 100dvh; display: flex; flex-direction: column; gap: 8px; padding: max(8px, env(safe-area-inset-top)) 10px max(10px, env(safe-area-inset-bottom)); box-sizing: border-box; background: var(--bg); }
.sp-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sp-top b { font-size: 16px; }
.sp-pill { font-size: 12.5px; color: var(--muted); padding: 4px 10px; border-radius: 999px; background: var(--soft); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 60vw; }
.sp-sp { flex: 1; }
.sp-seg { display: inline-flex; padding: 3px; border-radius: 10px; background: var(--soft); gap: 2px; }
.sp-seg button { border: 0; background: none; color: inherit; font: inherit; font-size: 13px; padding: 5px 12px; border-radius: 8px; cursor: pointer; }
.sp-seg button[aria-pressed="true"] { background: var(--bg); box-shadow: 0 1px 3px rgba(0,0,0,.15); font-weight: 600; }
.sp-warn { font-size: 13px; padding: 8px 12px; border-radius: 12px; background: var(--danger-bg); color: var(--danger); }
.sp-warn[hidden] { display: none; }
.sp-body { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; }
.sp-phone { position: relative; height: 100%; max-width: 100%; aspect-ratio: var(--ar, 9 / 20); border-radius: 26px; border: 7px solid #1c1c1e; background: #000; overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; box-shadow: 0 14px 40px rgba(0,0,0,.25); cursor: pointer; }
.sp-phone img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; pointer-events: none; }
.sp-text { position: absolute; inset: 0; background: #101014; color: #f2f2f7; pointer-events: none; }
.sp-text[hidden] { display: none; }
/* opaque, in the screen's order: what's on top (a menu, a dialog) covers what's behind it, as on the phone */
.sp-text span { position: absolute; display: flex; align-items: center; justify-content: center; text-align: center; overflow: hidden; font-size: clamp(8px, 1.5vh, 13px); line-height: 1.15; border-radius: 6px; padding: 1px 2px; box-sizing: border-box; color: #d8d8de; background: #101014; }
.sp-text span.c { border: 1px solid rgba(10,132,255,.75); background: #0f2238; color: #fff; }
.sp-text span.c:empty { background: #141418; border-color: rgba(10,132,255,.3); }
.sp-text span.on { background: #12321c; border-color: rgba(52,199,89,.8); }
.sp-text .sp-note { position: absolute; left: 4%; right: 4%; bottom: 1.5%; font-size: 11px; color: #c7c7cc; text-align: center; background: rgba(0,0,0,.8); padding: 6px 8px; border-radius: 10px; }
.sp-msg { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; padding: 18px; color: #f2f2f7; background: rgba(0,0,0,.7); font-size: 14px; line-height: 1.45; pointer-events: none; }
.sp-msg[hidden] { display: none; }
.sp-dot { position: absolute; width: 34px; height: 34px; margin: -17px 0 0 -17px; border-radius: 50%; background: rgba(255,255,255,.45); border: 2px solid #fff; pointer-events: none; animation: spDot .45s ease-out forwards; }
@keyframes spDot { to { transform: scale(1.6); opacity: 0; } }
.sp-nav { display: flex; justify-content: center; gap: 10px; flex-wrap: wrap; }
.sp-nav button { min-width: 50px; height: 44px; border-radius: 14px; border: 1px solid var(--line); background: var(--glass-strong, var(--soft)); color: inherit; display: inline-grid; place-items: center; cursor: pointer; font: inherit; font-size: 12px; padding: 0 10px; }
.sp-nav button:active { transform: scale(.96); }
.sp-type { display: flex; gap: 6px; max-width: 520px; width: 100%; margin: 0 auto; }
.sp-type[hidden] { display: none; }
.sp-type input { flex: 1; min-width: 0; height: 40px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg); color: inherit; padding: 0 12px; font: inherit; }
`;

function shell() {
  if (!document.getElementById("spCss")) { const st = document.createElement("style"); st.id = "spCss"; st.textContent = CSS; document.head.appendChild(st); }
  page().innerHTML = `
    <div class="sp-top">
      <button class="icon-btn" type="button" id="spBack" title="Back" aria-label="Back">${I('<path d="M15 18l-6-6 6-6"/>')}</button>
      <b>Phone at home</b><span class="sp-pill" id="spStat">Connecting…</span><span class="sp-sp"></span>
      <div class="sp-seg" role="group" aria-label="Show"><button type="button" data-mode="auto" aria-pressed="true">Picture</button><button type="button" data-mode="text" aria-pressed="false">Text</button></div>
      <button class="icon-btn" type="button" id="spWake" title="Wake the screen" aria-label="Wake the screen">${I('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>')}</button>
    </div>
    <div class="sp-warn" id="spWarn" hidden>CamAPS FX is open on the phone. It doses insulin: every touch there asks you first.</div>
    <div class="sp-body"><div class="sp-phone" id="spPhone" aria-label="The phone's screen: tap, hold or swipe">
      <img id="spImg" alt="">
      <div class="sp-text" id="spText" hidden></div>
      <div class="sp-msg" id="spMsg">Connecting to the phone at home…</div>
    </div></div>
    <form class="sp-type" id="spType" hidden><input id="spTypeIn" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type on the phone (into the field you tapped)"><button class="btn small primary" type="submit">Type</button><button class="btn small" type="button" id="spEnter">Enter</button></form>
    <div class="sp-nav">
      <button type="button" data-k="back" title="Back" aria-label="Back">${I('<path d="M15 18l-6-6 6-6"/>')}</button>
      <button type="button" data-k="home" title="Home" aria-label="Home">${I('<circle cx="12" cy="12" r="7"/>')}</button>
      <button type="button" data-k="recents" title="Recent apps" aria-label="Recent apps">${I('<rect x="5" y="5" width="14" height="14" rx="2"/>')}</button>
      <button type="button" id="spKbd" title="Type" aria-label="Type">${I('<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>')}</button>
      <button type="button" data-k="voldown" title="Volume down" aria-label="Volume down">${I('<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 12h5"/>')}</button>
      <button type="button" data-k="volup" title="Volume up" aria-label="Volume up">${I('<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 12h5M18 9.5v5"/>')}</button>
      <button type="button" data-k="power" title="Power button (screen off / on)" aria-label="Power button">${I('<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>')}</button>
    </div>`;
  $("#spBack").onclick = () => setView("remote");
  $("#spWake").onclick = () => send({ t: "key", k: "wake" });
  page().querySelectorAll("[data-k]").forEach((b) => (b.onclick = () => send({ t: "key", k: b.dataset.k })));
  page().querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { S.mode = b.dataset.mode; paintMode(); if (showText()) loadUi(true); }));
  $("#spKbd").onclick = () => { const f = $("#spType"); f.hidden = !f.hidden; if (!f.hidden) $("#spTypeIn").focus(); };
  $("#spType").onsubmit = async (e) => { e.preventDefault(); const t = $("#spTypeIn").value; if (!t) return; if (await send({ t: "text", text: t })) $("#spTypeIn").value = ""; };
  $("#spEnter").onclick = () => send({ t: "key", k: "enter" });
  wireTouch();
}
const showText = () => S.mode === "text" || S.black;
function paintMode() {
  page().querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === S.mode)));
  $("#spText").hidden = !showText();
  if (showText() && S.ui) drawUi();
}
function msg(t) { const m = $("#spMsg"); if (!m) return; m.hidden = !t; m.textContent = t || ""; }

// ---------- touches: tap, hold, swipe; where on the screen from 0 to 1 ----------
function wireTouch() {
  const el = $("#spPhone"); let d = null;
  const at = (e) => { const r = el.getBoundingClientRect(), b = 7; return { x: Math.max(0, Math.min(1, (e.clientX - r.left - b) / (r.width - 2 * b))), y: Math.max(0, Math.min(1, (e.clientY - r.top - b) / (r.height - 2 * b))), px: e.clientX, py: e.clientY }; };
  el.onpointerdown = (e) => { if (e.button > 0) return; el.setPointerCapture(e.pointerId); d = { ...at(e), t: Date.now() }; };
  el.onpointerup = (e) => {
    if (!d) return; const u = at(e), dur = Date.now() - d.t, moved = Math.hypot(u.px - d.px, u.py - d.py), s = d; d = null;
    if (moved < 12) { dot(s); send(dur > 550 ? { t: "long", x: s.x, y: s.y } : { t: "tap", x: s.x, y: s.y }); }
    else send({ t: "swipe", x: s.x, y: s.y, x2: u.x, y2: u.y, ms: Math.max(80, Math.min(1500, dur)) });
  };
  el.onpointercancel = () => { d = null; };
  el.oncontextmenu = (e) => e.preventDefault();
}
function dot(p) { const el = $("#spPhone"), r = el.getBoundingClientRect(), k = document.createElement("i"); k.className = "sp-dot"; k.style.left = (p.px - r.left) + "px"; k.style.top = (p.py - r.top) + "px"; el.appendChild(k); setTimeout(() => k.remove(), 500); }
async function send(o) {
  try { await pcCall("/pc/spare/input", o); }
  catch (e) {
    if (!/CamAPS/.test(e.message)) { toast(e.message); return false; }
    const what = o.t === "text" ? "Type this into CamAPS FX" : o.t === "swipe" ? "Send this swipe to CamAPS FX" : "Send this touch to CamAPS FX";
    if (!confirm(`CamAPS FX is open on the phone at home. A touch there can change insulin delivery (Boost, Ease-off, Auto mode, a bolus).\n\n${what}?`)) return false;
    try { await pcCall("/pc/spare/input", { ...o, confirm: true }); } catch (e2) { toast(e2.message); return false; }
  }
  S.uiAt = 0; setTimeout(() => S.kick && S.kick(), 250);
  return true;
}

// ---------- the screen as text (for apps that keep themselves out of pictures, or when you pick Text) ----------
async function loadUi(now) {
  if (S.uiBusy || (!now && Date.now() - S.uiAt < 3500)) return;
  S.uiBusy = true;
  try { S.ui = await pcCall("/pc/spare/ui", {}); S.uiAt = Date.now(); if (showText()) drawUi(); }
  catch (e) { S.uiAt = Date.now(); if (showText() && !S.ui) $("#spText").innerHTML = `<div class="sp-note">${esc(e.message)}</div>`; }
  S.uiBusy = false;
}
function drawUi() {
  const u = S.ui; if (!u) return;
  const pct = (v) => (v * 100).toFixed(2) + "%";
  $("#spText").innerHTML = u.nodes.map((n) => `<span class="${n.click ? "c" : ""}${n.on ? " on" : ""}" style="left:${pct(n.x)};top:${pct(n.y)};width:${pct(n.w)};height:${pct(n.h)}">${esc(n.t)}</span>`).join("")
    + (S.black ? `<div class="sp-note">This app keeps its screen out of pictures, so it's shown as text: what's on screen and where. Blue parts can be tapped.</div>` : "");
}

// ---------- the picture and the status, while the page is open ----------
async function loop(gen) {
  let n = 0;
  while (S.open && gen === S.gen) {
    if (document.hidden) { await sleep(1000); continue; }
    try {
      if (n++ % 10 === 0) status();
      const r = await pcCall("/pc/spare/screen", { last: S.hash, max: Math.min(2400, Math.round(innerHeight * (devicePixelRatio || 1))) });
      if (gen !== S.gen) return;
      if (!r.same) {
        S.hash = r.hash; S.w = r.w; S.h = r.h;
        if (r.img) $("#spImg").src = r.img;
        $("#spPhone").style.setProperty("--ar", `${r.w} / ${r.h}`);
        if (S.black !== !!r.black) { S.black = !!r.black; paintMode(); }
        S.uiAt = 0;
      }
      if (S.lastErr) { S.lastErr = ""; status(); }
      msg("");
      if (showText()) loadUi();
      await sleep(S.black ? 1500 : 600);
    } catch (e) {
      if (gen !== S.gen) return;
      S.lastErr = e.message; msg(e.message); $("#spStat").textContent = "Not connected";
      await sleep(5000);
    }
  }
}
async function status() {
  try {
    const s = S.st = await pcCall("/pc/spare/status", {});
    $("#spStat").textContent = [s.model, s.battery != null ? s.battery + "%" + (s.charging ? " ⚡" : "") : "", !s.awake ? "screen off" : appName(s.app)].filter(Boolean).join(" · ");
    $("#spWarn").hidden = !s.camaps;
  } catch {}
}

window.spareOpen = () => {
  if (S.open) return;
  S.open = true; S.gen++; S.hash = ""; S.ui = null;
  shell(); paintMode(); loop(S.gen);
};
window.spareClose = () => { if (!S.open) return; S.open = false; S.gen++; if (S.kick) S.kick(); };
})();
