"use strict";
// Moonbase Browser's tab strip and toolbar: draws what desktop/browser.js sends (mbb-state) and sends your clicks back (mb.call).
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const SVG = (d) => `<svg class="i" viewBox="0 0 24 24">${d}</svg>`;
const IC = {
  reload: SVG('<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>'),
  stop: SVG('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  x: SVG('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  lock: SVG('<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
  search: SVG('<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>'),
  globe: SVG('<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>'),
  vol: SVG('<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>'),
  mute: SVG('<path d="M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298z"/><path d="m16.5 14.5 5-5"/><path d="m16.5 9.5 5 5"/>'),
  puzzle: SVG('<path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z"/>'),
};
let S = null, editing = false;

// ---------- drawing ----------
function paint(s) {
  S = s;
  const tabs = $("#tabs"), keep = new Map([...tabs.children].map((el) => [Number(el.dataset.id), el]));
  const order = [];
  for (const t of s.tabs) {
    let el = keep.get(t.id);
    if (!el) { el = document.createElement("div"); el.className = "tab"; el.dataset.id = t.id; el.setAttribute("role", "tab"); el.draggable = true; }
    keep.delete(t.id);
    const fav = t.crashed ? IC.x : t.loading ? '<span class="spin"></span>' : t.favicon ? `<img src="${esc(t.favicon)}" alt="">` : IC.globe;
    const sig = JSON.stringify([t.title, fav, t.audible, t.muted, t.id === s.active, t.ai]);
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig;
      el.classList.toggle("on", t.id === s.active); el.classList.toggle("ai", !!t.ai);
      el.setAttribute("aria-selected", String(t.id === s.active));
      el.title = t.title + (t.ai ? " · the AI is working here" : "");
      el.innerHTML = `<span class="fav">${fav}</span><span class="t">${esc(t.crashed ? "This tab crashed · reload" : t.title)}</span>${t.audible || t.muted ? `<button class="snd" data-mute title="${t.muted ? "Unmute" : "Mute"}">${t.muted ? IC.mute : IC.vol}</button>` : ""}<button class="x" data-close title="Close tab (Ctrl+W)" aria-label="Close tab">${IC.x}</button>`;
      const img = el.querySelector(".fav img"); if (img) img.onerror = () => { img.replaceWith(document.createRange().createContextualFragment(IC.globe)); };
    }
    order.push(el);
  }
  for (const el of keep.values()) el.remove();
  order.forEach((el, i) => { if (tabs.children[i] !== el) tabs.insertBefore(el, tabs.children[i] || null); });

  $("#back").disabled = !s.back; $("#fwd").disabled = !s.fwd;
  $("#reload").innerHTML = s.loading ? IC.stop : IC.reload; $("#reload").title = s.loading ? "Stop" : "Reload (Ctrl+R)";
  if (!editing) $("#url").value = shown(s.url);
  $("#lock").innerHTML = /^https:/.test(s.url) ? IC.lock : s.url && !/^about:/.test(s.url) ? IC.globe : IC.search;
  $("#zoom").hidden = s.zoom === 100; $("#zoom").textContent = s.zoom + "%";
  const sh = s.shield || {}, sb = $("#shield");
  sb.className = sh.on ? "" : "off"; $("#shieldN").textContent = sh.on && sh.blocked ? String(sh.blocked) : "";
  sb.title = sh.on ? `${sh.blocked || 0} trackers and ads blocked on this page · searches go to ${sh.search}` : `Tracker blocking is off · searches go to ${sh.search}`;
  url.placeholder = `Search ${sh.search || "the web"} or type an address`;
  $("#priv").hidden = !s.private;
  const v = s.vpn || { state: "off" }, vb = $("#vpn");
  vb.className = v.state === "off" ? "" : v.state;
  $("#vpnText").textContent = v.state === "on" ? (v.mode === "tor" ? "Tor" : "VPN") : v.state === "connecting" ? "VPN…" : v.state === "error" ? "VPN off!" : "VPN";
  vb.title = vpnLine(v);
  if (!$("#vpnPanel").hidden) paintVpn(v);
  const ai = $("#ai");
  if (s.ai) ai.className = [s.ai.linked && "linked", s.ai.paused && "paused", s.ai.busy && !s.ai.paused && "busy"].filter(Boolean).join(" ");
  if (s.ai) $("#aiText").textContent = s.ai.paused ? "AI paused" : s.ai.busy ? "AI working" : "AI";
  if (s.ai) ai.title = !s.ai.linked ? "Moonbase isn't connected yet: the AI can't use this browser right now" : s.ai.paused ? "The AI is paused here. Click to let it work in this browser again." : "The AI can use this browser (Moonbase → Settings → Tools → Browser). Click to pause it.";
  const d = s.download;
  $("#dl").hidden = !d;
  if (d) { $("#dlName").textContent = d.name; $("#dlState").textContent = d.state === "completed" ? "Downloaded" : d.state === "progressing" ? (d.pct >= 0 ? d.pct + "%" : "Downloading…") : d.state === "cancelled" ? "Cancelled" : "Failed"; $("#dlShow").hidden = d.state !== "completed"; }
  if (s.find && !$("#find").hidden) $("#findN").textContent = s.find.text ? (s.find.matches ? `${s.find.at} of ${s.find.matches}` : "No results") : "";
  document.body.style.display = s.full ? "none" : "";
}
// a search shows as the words you searched for (on any of the search engines)
const SEARCH = /^https:\/\/(?:duckduckgo\.com\/\?(?:.*&)?q=|www\.startpage\.com\/do\/search\?(?:.*&)?q=|search\.brave\.com\/search\?(?:.*&)?q=|www\.google\.com\/search\?(?:.*&)?q=)([^&#]*).*$/;
const shown = (u) => (!u || u === "about:blank" ? "" : u.replace(SEARCH, (_m, q) => { try { return decodeURIComponent(q.replace(/\+/g, " ")); } catch { return q; } }));
// the page starts under the toolbar (and the find bar when it's open)
function sendLayout() { mb.call("layout", { top: Math.round($("#top").getBoundingClientRect().height) }); $("#panel").style.top = $("#top").getBoundingClientRect().height + "px"; }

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
$("#tabs").addEventListener("dblclick", (e) => { if (!e.target.closest(".tab")) mb.call("newtab"); });
let dragId = 0;
$("#tabs").addEventListener("dragstart", (e) => { const el = e.target.closest(".tab"); dragId = el ? Number(el.dataset.id) : 0; e.dataTransfer.effectAllowed = "move"; });
$("#tabs").addEventListener("dragover", (e) => { if (dragId) e.preventDefault(); });
$("#tabs").addEventListener("drop", (e) => {
  e.preventDefault(); if (!dragId) return;
  const els = [...$("#tabs").children], to = els.findIndex((el) => e.clientX < el.getBoundingClientRect().left + el.offsetWidth / 2);
  mb.call("move", { id: dragId, to: to < 0 ? els.length - 1 : to }); dragId = 0;
});
$("#newTab").onclick = () => { mb.call("newtab"); focusAddress(); };

// ---------- toolbar ----------
$("#back").onclick = () => mb.call("back");
$("#fwd").onclick = () => mb.call("forward");
$("#reload").onclick = (e) => mb.call("reload", { hard: e.shiftKey || e.ctrlKey });
const url = $("#url");
function focusAddress() { setTimeout(() => { url.focus(); url.select(); }, 30); }
url.onfocus = () => { editing = true; setTimeout(() => url.select(), 0); };
url.onblur = () => { editing = false; if (S) url.value = shown(S.url); };
url.onkeydown = (e) => {
  if (e.key === "Enter") { e.preventDefault(); const t = url.value.trim(); if (t) mb.call(e.altKey ? "newtab" : "go", e.altKey ? { url: t } : { text: t }); url.blur(); }
  else if (e.key === "Escape") { url.value = S ? shown(S.url) : ""; url.blur(); mb.call("overlay", { on: false }); }
};
$("#ai").onclick = () => mb.call("ai");
$("#menu").onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); mb.call("menu", { x: r.right - 220, y: r.bottom + 4 }); };
$("#shield").onclick = (e) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); mb.call("shield", { x: r.left, y: r.bottom + 4 }); };
$("#zoom").onclick = () => mb.call("zoom", { dir: 0 });
$("#dlShow").onclick = () => S && S.download && mb.call("download-show", { path: S.download.path });
$("#dlX").onclick = () => mb.call("download-clear");

// ---------- find ----------
function openFind() { $("#find").hidden = false; sendLayout(); const f = $("#findIn"); f.focus(); f.select(); if (f.value) mb.call("find", { text: f.value }); }
function closeFind() { $("#find").hidden = true; mb.call("find", { stop: true }); sendLayout(); }
$("#findIn").oninput = (e) => mb.call("find", { text: e.target.value });
$("#findIn").onkeydown = (e) => { if (e.key === "Enter") mb.call("find", { text: e.target.value, back: e.shiftKey }); else if (e.key === "Escape") closeFind(); };
$("#findUp").onclick = () => mb.call("find", { text: $("#findIn").value, back: true });
$("#findDown").onclick = () => mb.call("find", { text: $("#findIn").value });
$("#findX").onclick = closeFind;

// ---------- extensions ----------
async function openPanel() { if (!$("#vpnPanel").hidden) closeVpn(); $("#panel").hidden = false; await mb.call("overlay", { on: true }); renderExt(await mb.call("extensions")); }
function closePanel() { $("#panel").hidden = true; mb.call("overlay", { on: false }); }
function renderExt(list) {
  const box = $("#extList");
  if (!list || !list.length) { box.innerHTML = `<div class="empty">No extensions yet. Open the Chrome Web Store, pick one and click “Add to Chrome”.</div>`; return; }
  box.innerHTML = list.map((x) => `<div class="ext">${x.icon ? `<img src="${esc(x.icon)}" alt="">` : `<span class="noimg">${IC.puzzle}</span>`}<span class="t"><b>${esc(x.name)}</b> <small>${esc(x.description || "")}${x.description ? " · " : ""}Version ${esc(x.version)}${x.unpacked ? " · from a folder" : ""}</small></span>${x.options ? `<button class="btn" data-opt="${esc(x.id)}">Options</button>` : ""}<button class="btn" data-rm="${esc(x.id)}">Remove</button></div>`).join("");
  box.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = async () => renderExt(await mb.call("ext-remove", { id: b.dataset.rm }))));
  box.querySelectorAll("[data-opt]").forEach((b) => (b.onclick = () => { closePanel(); mb.call("ext-options", { id: b.dataset.opt }); }));
}
$("#extBtn").onclick = () => ($("#panel").hidden ? openPanel() : closePanel());
$("#panelX").onclick = closePanel;
$("#store").onclick = () => { closePanel(); mb.call("store"); };
$("#unpacked").onclick = async () => renderExt(await mb.call("ext-load"));

// ---------- VPN ----------
const vpnLine = (v) => v.state === "on" ? `Connected through ${v.mode === "tor" ? "Tor" : v.mode === "wireguard" ? "your VPN" : "the proxy"}${v.ip ? ` · sites see ${v.ip}${v.tor ? " (a Tor address)" : ""}` : ""}`
  : v.state === "connecting" ? "Connecting… " + (v.progress || "") : v.state === "error" ? "Not connected: " + v.error : "Off · sites see your own address";
let vpnMode = "";
function paintVpn(v) {
  const box = $("#vpnState"); box.className = "vstate " + (v.state || "off"); box.textContent = vpnLine(v);
  const sel = $("#vpnCountry");
  if (!sel.options.length) sel.innerHTML = Object.entries(v.countries || {}).map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join("");
  if (document.activeElement !== sel) sel.value = v.country || "";
  if (!vpnMode) { vpnMode = v.mode || "off"; document.querySelector(`input[name=vm][value="${vpnMode}"]`).checked = true; }
  if (document.activeElement !== $("#vpnProxy")) $("#vpnProxy").value = v.proxy || "";
  $("#vpnWgName").textContent = v.wgName || "No file chosen yet";
  $("#vpnGo").textContent = vpnMode === "off" ? "Switch off" : v.state === "on" && v.mode === vpnMode ? "Reconnect" : "Connect";
  $("#vpnCheck").disabled = v.state !== "on";
}
async function openVpn() { if (!$("#panel").hidden) closePanel(); vpnMode = ""; $("#vpnPanel").hidden = false; $("#vpnPanel").style.top = $("#top").getBoundingClientRect().height + "px"; await mb.call("overlay", { on: true }); paintVpn(await mb.call("vpn")); }
function closeVpn() { $("#vpnPanel").hidden = true; mb.call("overlay", { on: false }); }
$("#vpn").onclick = () => ($("#vpnPanel").hidden ? openVpn() : closeVpn());
$("#vpnX").onclick = closeVpn;
document.querySelectorAll("input[name=vm]").forEach((r) => (r.onchange = () => { vpnMode = r.value; if (S) paintVpn(S.vpn || {}); }));
$("#vpnCountry").onchange = () => { vpnMode = "tor"; document.querySelector('input[name=vm][value="tor"]').checked = true; if (S) paintVpn(S.vpn || {}); };
$("#vpnProxy").oninput = () => { vpnMode = "proxy"; document.querySelector('input[name=vm][value="proxy"]').checked = true; };
$("#vpnWg").onclick = async (e) => { e.preventDefault(); const v = await mb.call("vpn-file"); vpnMode = "wireguard"; document.querySelector('input[name=vm][value="wireguard"]').checked = true; paintVpn(v); };
$("#vpnGo").onclick = async () => {
  const m = vpnMode || "off";
  if (m === "wireguard" && S && S.vpn && !S.vpn.wgName) { const v = await mb.call("vpn-file"); if (!v.wgName) return; }
  $("#vpnGo").disabled = true;
  try { paintVpn(await mb.call("vpn-set", { mode: m, country: $("#vpnCountry").value, proxy: $("#vpnProxy").value })); } finally { $("#vpnGo").disabled = false; }
};
$("#vpnCheck").onclick = async () => { $("#vpnCheck").disabled = true; paintVpn(await mb.call("vpn-check")); };

// ---------- keys from the pages (desktop/browser.js) and here ----------
mb.onKey((k) => {
  if (k === "address") { if (!$("#panel").hidden) closePanel(); focusAddress(); }
  else if (k === "find") openFind();
  else if (k === "find-close") { $("#find").hidden = true; sendLayout(); }
  else if (k === "extensions") openPanel();
  else if (k === "vpn") openVpn();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#panel").hidden) closePanel();
  if (e.key === "Escape" && !$("#vpnPanel").hidden) closeVpn();
});
if (/[?&]private=1/.test(location.search)) document.body.classList.add("private");
mb.onState(paint);
mb.call("state").then((s) => s && paint(s));
new ResizeObserver(sendLayout).observe($("#top"));
sendLayout();
