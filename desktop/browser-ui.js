"use strict";
// Moonbase Browser's tab strip and toolbar: draws what desktop/browser.js sends (mbb-state) and sends your clicks back (mb.call).
// Menus and panels (the ⋯ menu, trackers, the site, the VPN, downloads, the address bar's suggestions) are popovers that
// desktop/browser.js shows above the page (browser-pop.html); the buttons here say where they are.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const SVG = (d) => `<svg class="i" viewBox="0 0 24 24">${d}</svg>`;
const IC = {
  reload: SVG('<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>'),
  stop: SVG('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  x: SVG('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  lock: SVG('<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
  warn: SVG('<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>'),
  search: SVG('<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>'),
  moon: SVG('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>'),
  globe: SVG('<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>'),
  vol: SVG('<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>'),
  mute: SVG('<path d="M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298z"/><path d="m16.5 14.5 5-5"/><path d="m16.5 9.5 5 5"/>'),
};
let S = null, editing = false, typed = "", lastDl = 0;
const url = $("#url");
const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
const hue = (s) => { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

// ---------- drawing ----------
function paint(s) {
  S = s;
  document.documentElement.dataset.theme = s.private ? "private" : s.dark ? "dark" : "light";
  const tabs = $("#tabs"), keep = new Map([...tabs.children].map((el) => [Number(el.dataset.id), el]));
  const narrow = s.tabs.length && ($("#strip").clientWidth - 140) / s.tabs.length < 96;
  const order = [];
  for (const t of s.tabs) {
    let el = keep.get(t.id);
    if (!el) { el = document.createElement("div"); el.className = "tab"; el.dataset.id = t.id; el.setAttribute("role", "tab"); el.draggable = true; }
    keep.delete(t.id);
    const fav = t.crashed ? IC.warn : t.loading ? '<span class="spin"></span>' : t.favicon ? `<img src="${esc(t.favicon)}" alt="">` : /^moonbase:/.test(t.url) ? IC.moon : IC.globe;
    const title = /^moonbase:\/\/newtab/.test(t.url) ? "New tab" : /^moonbase:\/\/settings/.test(t.url) ? "Settings" : t.title;
    const sig = JSON.stringify([title, fav, t.audible, t.muted, t.id === s.active, t.ai, narrow]);
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig;
      el.classList.toggle("on", t.id === s.active); el.classList.toggle("ai", !!t.ai); el.classList.toggle("narrow", !!narrow);
      el.setAttribute("aria-selected", String(t.id === s.active));
      el.title = title + (t.ai ? " · the AI is working here" : "");
      el.innerHTML = `<span class="hov"></span><span class="fav">${fav}</span><span class="t">${esc(t.crashed ? "This tab crashed · reload" : title)}</span>${t.audible || t.muted ? `<button class="snd" data-mute title="${t.muted ? "Unmute" : "Mute"}">${t.muted ? IC.mute : IC.vol}</button>` : ""}<button class="x" data-close title="Close tab (Ctrl+W)" aria-label="Close tab">${IC.x}</button>`;
      const img = el.querySelector(".fav img"); if (img) img.onerror = () => { img.replaceWith(document.createRange().createContextualFragment(IC.globe)); };
    }
    order.push(el);
  }
  for (const el of keep.values()) el.remove();
  order.forEach((el, i) => { if (tabs.children[i] !== el) tabs.insertBefore(el, tabs.children[i] || null); });

  $("#back").disabled = !s.back; $("#fwd").disabled = !s.fwd;
  $("#reload").innerHTML = s.loading ? IC.stop : IC.reload; $("#reload").title = s.loading ? "Stop" : "Reload (Ctrl+R)";
  if (!editing) url.value = shown(s.url);
  const sh = s.shield || {};
  url.placeholder = `Search ${sh.search || "the web"} or type an address`;
  const site = $("#site"), internal = /^moonbase:/.test(s.url);
  site.innerHTML = internal ? IC.moon : /^https:/.test(s.url) ? IC.lock : /^http:/.test(s.url) ? IC.warn : IC.search;
  site.className = "ab" + (/^http:/.test(s.url) ? " warn" : "") + (site.classList.contains("open") ? " open" : "");
  site.title = internal ? "Moonbase Browser's own page" : /^https:/.test(s.url) ? "Connection is secure · about this site" : /^http:/.test(s.url) ? "Not secure: this site doesn't use encryption" : "Search or type an address";
  $("#zoom").hidden = s.zoom === 100; $("#zoom").textContent = s.zoom + "%";
  const star = $("#star"); star.hidden = !/^(https?|moonbase):/.test(s.url) || /^moonbase:\/\/newtab/.test(s.url);
  star.classList.toggle("on", !!s.bookmarked); star.title = s.bookmarked ? "Remove bookmark (Ctrl+D)" : "Bookmark this page (Ctrl+D)";
  const shb = $("#shield");
  shb.className = "ab" + (!sh.on ? " off" : sh.allowed ? " paused" : "") + (shb.classList.contains("open") ? " open" : "");
  $("#shieldN").textContent = sh.on && !sh.allowed && sh.blocked ? String(Math.min(999, sh.blocked)) : "";
  shb.title = !sh.on ? "Tracker blocking is off" : sh.allowed ? "Tracker blocking is off for this site" : `${sh.blocked || 0} trackers and ads blocked on this page`;
  // the VPN chip
  const v = s.vpn || { state: "off" }, vb = $("#vpn");
  vb.className = "chip" + (v.state === "off" ? "" : " " + v.state) + (vb.classList.contains("open") ? " open" : "");
  $("#vpnText").textContent = v.state === "on" ? (v.mode === "tor" ? "Tor" : "VPN") : v.state === "connecting" ? "VPN…" : v.state === "error" ? "VPN off!" : "VPN";
  vb.title = v.state === "on" ? `VPN on${v.ip ? " · sites see " + v.ip : ""}` : v.state === "connecting" ? "VPN connecting… " + (v.progress || "") : v.state === "error" ? "VPN not connected: " + v.error : "VPN off · sites see your own address";
  $("#priv").hidden = !s.private;
  const ai = $("#ai");
  if (s.ai) {
    ai.className = "chip" + [s.ai.linked && " linked", s.ai.paused && " paused", s.ai.busy && !s.ai.paused && " busy"].filter(Boolean).join("");
    $("#aiText").textContent = s.ai.paused ? "AI paused" : s.ai.busy ? "AI working" : "AI";
    ai.title = !s.ai.linked ? "Moonbase isn't connected yet: the AI can't use this browser right now" : s.ai.paused ? "The AI is paused here. Click to let it work in this browser again." : "The AI can use this browser. Click to pause it.";
  }
  // downloads: the button shows up with the first one, with a ring while they're running
  const d = s.dl || { n: 0 }, db = $("#dlBtn");
  db.hidden = !d.n;
  db.classList.toggle("active", d.active > 0);
  db.querySelector(".fg").style.strokeDashoffset = String(69.1 * (1 - (d.active ? Math.max(0.04, (d.pct >= 0 ? d.pct : 30) / 100) : 0)));
  if (d.last && d.last !== lastDl) { if (lastDl) { db.classList.remove("new"); void db.offsetWidth; db.classList.add("new"); } lastDl = d.last; }
  db.title = d.active ? `Downloading ${d.active} file${d.active > 1 ? "s" : ""}${d.pct >= 0 ? " · " + d.pct + "%" : ""}` : "Downloads (Ctrl+J)";
  paintBar(s.bar);
  if (s.find && !$("#find").hidden) $("#findN").textContent = s.find.text ? (s.find.matches ? `${s.find.at} of ${s.find.matches}` : "No results") : "";
  document.body.style.display = s.full ? "none" : "";
}
// the address as shown: searches as the words you searched for, addresses without https:// (all of it while you edit)
const SEARCH = /^https:\/\/(?:duckduckgo\.com\/\?(?:.*&)?q=|www\.startpage\.com\/do\/search\?(?:.*&)?q=|search\.brave\.com\/search\?(?:.*&)?q=|www\.google\.com\/search\?(?:.*&)?q=)([^&#]*).*$/;
function shown(u, full) {
  if (!u || u === "about:blank" || /^moonbase:\/\/newtab/.test(u)) return "";
  const ins = /^moonbase:\/\/insecure\?u=([^&#]*)/.exec(u); if (ins) { try { return decodeURIComponent(ins[1]); } catch {} }      // the no-secure-version page: the site you were going to
  const m = SEARCH.exec(u); if (m) { try { return decodeURIComponent(m[1].replace(/\+/g, " ")); } catch { return m[1]; } }
  return full ? u : u.replace(/^https:\/\/(www\.)?/, "").replace(/^([^/?#]+)\/$/, "$1");
}
let barSig = "";
function paintBar(list) {
  const bar = $("#bmBar"), on = Array.isArray(list);
  $("#top").classList.toggle("hasbar", on);
  if (bar.hidden !== !on) bar.hidden = !on;
  const sig = JSON.stringify(list || null); if (sig === barSig) return; barSig = sig;
  if (!on) return;
  bar.innerHTML = list.length ? list.map((b) => { const h = hostOf(b.u) || "moonbase"; return `<button class="bm" data-u="${esc(b.u)}" title="${esc(b.t)}\n${esc(b.u)}"><span class="av" style="background:hsl(${hue(h)} 55% 52%)">${esc((h[0] || "?").toUpperCase())}</span><span>${esc(b.t || h)}</span></button>`; }).join("") : `<span class="hint">Bookmark pages with the star in the address bar to see them here.</span>`;
}
// the page starts under the toolbar (and the bookmarks bar and find bar when they're open)
let lastTop = -1;
function sendLayout() { const h = Math.round($("#top").getBoundingClientRect().height); if (h !== lastTop) { lastTop = h; mb.call("layout", { top: h }); } }

// ---------- popovers ----------
const closedAt = {};
const POP_BTN = { menu: "#menu", shield: "#shield", site: "#site", vpn: "#vpn", dl: "#dlBtn" };
function pop(kind, e) {
  if (e) { e.preventDefault(); e.stopPropagation(); }
  if (Date.now() - (closedAt[kind] || 0) < 350) return;          // the click that closed it doesn't open it again
  const el = $(POP_BTN[kind]); el.classList.add("open");
  mb.call("pop", { kind, anchor: rect(el) });
}
$("#menu").onclick = (e) => pop("menu", e);
$("#shield").onclick = (e) => pop("shield", e);
$("#site").onclick = (e) => { if (S && /^https?:/.test(S.url)) pop("site", e); else { e.preventDefault(); url.focus(); } };
$("#vpn").onclick = (e) => pop("vpn", e);
$("#dlBtn").onclick = (e) => pop("dl", e);
$("#star").onclick = (e) => { e.preventDefault(); mb.call("bm-toggle"); };
$("#zoom").onclick = (e) => { e.preventDefault(); mb.call("zoom", { dir: 0 }); };
$("#ai").onclick = () => mb.call("ai");
$("#extBtn").onclick = () => mb.call("settings-open", { section: "extensions" });

// ---------- tabs ----------
$("#tabs").addEventListener("mousedown", (e) => {
  const el = e.target.closest(".tab"); if (!el) return;
  const id = Number(el.dataset.id);
  if (e.button === 1) { e.preventDefault(); mb.call("close", { id }); return; }
  if (e.button === 0 && !e.target.closest("button")) mb.call("select", { id });
});
$("#tabs").addEventListener("click", (e) => {
  const el = e.target.closest(".tab"); if (!el) return;
  const id = Number(el.dataset.id);
  if (e.target.closest("[data-close]")) mb.call("close", { id });
  else if (e.target.closest("[data-mute]")) mb.call("mute", { id });
});
$("#tabs").addEventListener("contextmenu", (e) => { const el = e.target.closest(".tab"); if (el) { e.preventDefault(); mb.call("tabmenu", { id: Number(el.dataset.id) }); } });
$("#strip").addEventListener("dblclick", (e) => { if (e.target === $("#tabs")) mb.call("newtab"); });
let dragId = 0;
$("#tabs").addEventListener("dragstart", (e) => { const el = e.target.closest(".tab"); dragId = el ? Number(el.dataset.id) : 0; e.dataTransfer.effectAllowed = "move"; });
$("#tabs").addEventListener("dragover", (e) => { if (dragId) e.preventDefault(); });
$("#tabs").addEventListener("drop", (e) => {
  e.preventDefault(); if (!dragId) return;
  const els = [...$("#tabs").children], to = els.findIndex((el) => e.clientX < el.getBoundingClientRect().left + el.offsetWidth / 2);
  mb.call("move", { id: dragId, to: to < 0 ? els.length - 1 : to }); dragId = 0;
});
$("#newTab").onclick = () => { mb.call("newtab"); focusAddress(); };

// ---------- the bookmarks bar ----------
$("#bmBar").addEventListener("click", (e) => { const b = e.target.closest(".bm"); if (b) mb.call("open", { u: b.dataset.u, tab: e.ctrlKey || e.metaKey }); });
$("#bmBar").addEventListener("auxclick", (e) => { const b = e.target.closest(".bm"); if (b && e.button === 1) mb.call("open", { u: b.dataset.u, tab: true }); });
$("#bmBar").addEventListener("contextmenu", (e) => { const b = e.target.closest(".bm"); if (b) { e.preventDefault(); mb.call("bm-menu", { u: b.dataset.u }); } });

// ---------- toolbar and the address bar (with suggestions) ----------
$("#back").onclick = () => mb.call("back");
$("#fwd").onclick = () => mb.call("forward");
$("#reload").onclick = (e) => mb.call("reload", { hard: e.shiftKey || e.ctrlKey });
function focusAddress() { setTimeout(() => { url.focus(); url.select(); }, 30); }
url.onfocus = () => { editing = true; if (S) url.value = shown(S.url, true); typed = url.value; setTimeout(() => url.select(), 0); };
url.onblur = () => { editing = false; if (S) url.value = shown(S.url); setTimeout(() => { if (!editing) mb.call("omni-close"); }, 220); };
url.oninput = () => { typed = url.value; mb.call("omni", { text: url.value, anchor: rect($("#addr")) }); };
url.onkeydown = async (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const it = await mb.call("omni-move", { d: e.key === "ArrowDown" ? 1 : -1 });
    url.value = it ? (it.kind === "search" ? it.t : it.u) : typed;
  } else if (e.key === "Enter") {
    e.preventDefault();
    const t = url.value.trim(); if (!t) return;
    await mb.call("omni-go", { text: t, alt: e.altKey });
    url.blur();
  } else if (e.key === "Escape") {
    if (url.value !== typed) url.value = typed;
    else { url.value = S ? shown(S.url, true) : ""; url.blur(); }
    mb.call("omni-close");
  }
};

// ---------- find ----------
function openFind() { $("#find").hidden = false; sendLayout(); const f = $("#findIn"); f.focus(); f.select(); if (f.value) mb.call("find", { text: f.value }); }
function closeFind() { $("#find").hidden = true; mb.call("find", { stop: true }); sendLayout(); }
$("#findIn").oninput = (e) => mb.call("find", { text: e.target.value });
$("#findIn").onkeydown = (e) => { if (e.key === "Enter") mb.call("find", { text: e.target.value, back: e.shiftKey }); else if (e.key === "Escape") closeFind(); };
$("#findUp").onclick = () => mb.call("find", { text: $("#findIn").value, back: true });
$("#findDown").onclick = () => mb.call("find", { text: $("#findIn").value });
$("#findX").onclick = closeFind;

// ---------- keys and notes from desktop/browser.js ----------
mb.onKey((k) => {
  if (k === "address") focusAddress();
  else if (k === "find") openFind();
  else if (k === "find-close") { $("#find").hidden = true; sendLayout(); }
  else if (k === "downloads") { if (S && S.dl && S.dl.n) pop("dl"); else mb.call("dl-folder"); }
  else if (k === "omni-done") url.blur();
  else if (k === "extensions" || k === "vpn") mb.call("settings-open", { section: k });
  else if (k.startsWith("pop-closed:")) { const kind = k.slice(11); closedAt[kind] = Date.now(); const el = POP_BTN[kind] && $(POP_BTN[kind]); if (el) el.classList.remove("open"); }
});
if (/[?&]private=1/.test(location.search)) document.documentElement.dataset.theme = "private";
mb.onState(paint);
mb.call("state").then((s) => s && paint(s));
new ResizeObserver(() => { sendLayout(); if (S) paint(S); }).observe($("#top"));
sendLayout();
