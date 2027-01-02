"use strict";
// Settings → Storage: where everything is kept. Four parts: this device (the browser's own storage), the PC (host/storage.js:
// folders with their sizes, a button that opens each one in Explorer, clean-ups, moving the big ones to another drive, and a warning
// when a drive gets full), backups (one file on the PC with the chats, vaults, tools and this device's settings) and online.
// Uses the main page's helpers: $, esc, toast, pcCall, connected, guestMode, chats, acctUid, models, store.
(() => {
const KB = 1024, MB = KB * 1024, GB = MB * 1024;
const size = (n) => n == null ? "…" : n >= GB ? (n / GB).toFixed(1) + " GB" : n >= MB ? (n / MB).toFixed(n >= 100 * MB ? 0 : 1) + " MB" : n >= KB ? Math.round(n / KB) + " KB" : n + " bytes";
let again = 0, moveTimer = 0;
const ago = (t) => { const d = Math.floor((Date.now() - t) / 86400e3); return d < 1 ? "today" : d === 1 ? "yesterday" : d + " days ago"; };
const day = (t) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const PHASE = { copying: "Copying", stopping: "Stopping the program for the last pass", checking: "Copying what changed and checking", switching: "Switching over", cleaning: "Deleting the old copy", done: "Done", failed: "Didn't work" };

// what this browser keeps under burrow.*, grouped by what it is (a character is two bytes in localStorage)
function deviceParts() {
  const groups = { settings: 0, chats: 0, conn: 0, other: 0 };
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i); if (!k || !k.startsWith("burrow.")) continue;
      const n = (k.length + (localStorage.getItem(k) || "").length) * 2, name = k.slice(7);
      if (name === "settings") groups.settings += n;
      else if (/^chats(\.|$)/.test(name)) groups.chats += n;     // chats.<account> when signed in
      else if (/^(conn|power|wake|deviceId|acct)/.test(name)) groups.conn += n;
      else groups.other += n;
    }
  } catch {}
  return groups;
}

async function paintDevice(box) {
  const g = deviceParts(), est = navigator.storage?.estimate ? await navigator.storage.estimate().catch(() => null) : null;
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted().catch(() => false) : false;
  const n = Array.isArray(chats) ? chats.length : 0;
  const where = window.albatrossDesktop ? "inside the Moonbase app's own browser, in its folder on this PC" : window.AlbatrossAndroid ? "inside the Moonbase app on this phone" : "in this browser, for " + location.host;
  const rows = [
    ["Settings, notes and lists", "Your settings, notes, the shopping list and the List's steps.", g.settings],
    ["Chats on this device", `${n} chat${n === 1 ? "" : "s"}. With a PC connected they are kept there too (see below); without one, only here.`, g.chats],
    ["Connection", "The PC's code, the turn-on link and Wake-on-LAN details, so this device can reach your PC.", g.conn],
    ["Everything else", "Small things: what you last opened, which tips you saw.", g.other],
    ["Beam files and transfers", "Files on their way to or from your devices, until they are saved.", null, "inside the total below"],
  ];
  box.innerHTML = `<h3 class="st-h">This device</h3><p class="st-sub">Kept ${esc(where)}. Clearing the site's data in the browser removes it.</p>` +
    rows.map(([t, what, n, note]) => `<div class="st-row"><span class="st-t"><b>${esc(t)}</b><small>${esc(what)}</small></span><span class="st-size">${note ? `<small>${esc(note)}</small>` : size(n)}</span></div>`).join("") +
    (est ? `<div class="st-row st-total"><span class="st-t"><b>In total</b><small>Including the app's own files for when you are offline. The browser allows up to ${size(est.quota)}.</small></span><span class="st-size">${size(est.usage)}</span></div>` : "") +
    `<div class="st-row"><span class="st-t"><b>${persisted ? "Kept safe" : "Not protected yet"}</b><small>${persisted ? "The browser won't clear this storage when the disk gets full." : "When the disk gets full, a browser may clear a site's storage by itself, chats included."}</small></span>${persisted ? '<span class="st-size ok">✓</span>' : '<button class="btn small" type="button" id="stPersist">Keep it safe</button>'}</div>`;
  const b = box.querySelector("#stPersist");
  if (b) b.onclick = async () => {
    const ok = navigator.storage?.persist ? await navigator.storage.persist().catch(() => false) : false;
    toast(ok ? "This browser keeps Moonbase's storage now" : "The browser said no. Installing Moonbase as an app (or bookmarking it) usually helps.");
    paintDevice(box);
  };
}

async function paintPC(box) {
  clearTimeout(again);
  if (guestMode) { box.innerHTML = `<h3 class="st-h">Your PC</h3><p class="st-sub">As a guest you don't see where the PC keeps things.</p>`; return; }
  if (!connected) { box.innerHTML = `<h3 class="st-h">Your PC</h3><p class="st-sub">Connect to your PC (Settings → Connection) to see its folders and how big they are.</p>`; return; }
  let j;
  try { j = await pcCall("/pc/storage", null, "GET"); }
  catch { box.innerHTML = `<h3 class="st-h">Your PC</h3><p class="st-sub">The PC didn't answer. Update the host (PC → Host → Update host) if it is older than this page.</p>`; return; }
  const groups = [...new Set(j.places.map((p) => p.group))];
  const total = j.places.reduce((t, p) => t + (p.bytes || 0), 0), counting = j.places.some((p) => p.exists && p.bytes == null);
  const low = (j.low || []).map((d) => `<div class="st-warn${d.full ? " full" : ""}"><b>Drive ${esc(d.drive)} is ${d.full ? "full" : "getting full"}: ${size(d.free)} free of ${size(d.total)}.</b> ${d.full ? "Downloads, pictures and chats can fail now." : "Downloads and new models can fail soon."} Clean up below, remove models you don't use, or move a big folder to another drive.</div>`).join("");
  const mv = j.move && !(j.move.done && Date.now() - j.move.at > 6 * 3600e3) ? j.move : null;
  const moving = mv ? `<div class="st-move${mv.phase === "failed" ? " bad" : ""}"><b>${esc(mv.title)} → ${esc(mv.to)}</b><small>${esc(PHASE[mv.phase] || mv.phase)}${mv.phase === "copying" && mv.total ? `: ${size(mv.copied)} of ${size(mv.total)}` : ""}${mv.error ? " · " + esc(mv.error) : ""}</small>${mv.done ? "" : `<progress max="${mv.total || 1}" value="${mv.copied || 0}"></progress>`}</div>` : "";
  box.innerHTML = `<h3 class="st-h">Your PC</h3>${low}${moving}<p class="st-sub">${j.disk ? `Drive ${esc(j.disk.drive)}: ${size(j.disk.free)} free of ${size(j.disk.total)}. ` : ""}Moonbase uses ${counting ? "at least " : ""}${size(total)}.${counting ? " Counting…" : ""}</p>` +
    groups.map((g) => `<div class="st-group">${esc(g)}</div>` + j.places.filter((p) => p.group === g).map((p) => `
      <div class="st-row${p.exists ? "" : " st-none"}" data-id="${esc(p.id)}">
        <span class="st-t"><b>${esc(p.title)}</b><small>${esc(p.what)}</small><code class="st-path" title="Click to copy">${esc(p.path)}</code>${p.real ? `<small class="st-real">Moved to <code>${esc(p.real)}</code></small>` : ""}
          ${p.exists && ((p.clean || []).length || p.movable || p.id === "ollama") ? `<span class="st-acts">${(p.clean || []).map((c) => `<button class="btn small" type="button" data-clean="${esc(c.task)}" title="${esc(c.what)}">${esc(c.title)}</button>`).join("")}${p.id === "ollama" ? '<button class="btn small" type="button" data-unused>Models you don\'t use</button>' : ""}${p.movable && !(mv && !mv.done) ? '<button class="btn small" type="button" data-move>Move to another drive</button>' : ""}</span><div class="st-panel" hidden></div>` : ""}</span>
        <span class="st-size">${p.exists ? size(p.bytes) + (p.more ? "+" : "") + (p.files ? `<small>${p.files.toLocaleString()} file${p.files === 1 ? "" : "s"}</small>` : "") : "<small>not there yet</small>"}</span>
        ${p.exists ? '<button class="btn small" type="button" data-open>Open</button>' : ""}
      </div>`).join("")).join("");
  box.querySelectorAll(".st-row[data-id]").forEach((r) => {
    const id = r.dataset.id, o = r.querySelector("[data-open]"), c = r.querySelector(".st-path");
    if (o) o.onclick = async () => { try { await pcCall("/pc/storage/open", { id }); toast("Opened on the PC"); } catch (e) { toast(e.message); } };
    if (c) c.onclick = async () => { try { await navigator.clipboard.writeText(c.textContent); toast("Path copied"); } catch { toast("Couldn't copy"); } };
    const place = j.places.find((x) => x.id === id), panel = r.querySelector(".st-panel");
    r.querySelectorAll("[data-clean]").forEach((b) => (b.onclick = () => cleanUp(place, b.dataset.clean, b, box)));
    const u = r.querySelector("[data-unused]"); if (u) u.onclick = () => togglePanel(panel, () => unusedModels(panel, box));
    const m = r.querySelector("[data-move]"); if (m) m.onclick = () => togglePanel(panel, () => movePanel(place, panel, box));
  });
  clearTimeout(moveTimer);
  if (mv && !mv.done && $("#settings").open) moveTimer = setTimeout(() => $("#storageBox").offsetParent && paintPC(box), 2000);
  if (counting && $("#settings").open && $("#storageBox").offsetParent) again = setTimeout(() => paintPC(box), 3000);    // sizes still being counted
}

const togglePanel = (panel, fill) => { if (!panel) return; panel.hidden = !panel.hidden; if (!panel.hidden) fill(); };

// a clean-up: first what would go (counted on the PC), then asked, then done
async function cleanUp(place, task, btn, box) {
  const t = place.clean.find((c) => c.task === task); if (!t) return;
  btn.disabled = true; const was = btn.textContent; btn.textContent = "Counting…";
  try {
    const n = await pcCall("/pc/storage/clean", { id: place.id, task, dry: true });
    if (!n.files) { toast("Nothing to clean up there"); return; }
    if (!confirm(`${t.title}: ${n.files.toLocaleString()}${n.more ? "+" : ""} file${n.files === 1 ? "" : "s"}, ${size(n.bytes)}.\n\n${t.what}\n\nGo ahead?`)) return;
    btn.textContent = "Cleaning…";
    const r = await pcCall("/pc/storage/clean", { id: place.id, task });
    toast(`${r.files.toLocaleString()} file${r.files === 1 ? "" : "s"} ${r.bin ? "moved to the Recycle Bin" : "deleted"}${r.files < r.of ? ` (${r.of - r.files} in use stayed)` : ""}`);
    paintPC(box);
  } catch (e) { toast(e.message); }
  finally { btn.disabled = false; btn.textContent = was; }
}

// the chat models, least recently used first, each with Remove (the PC's own model removal, as in Settings → Models)
async function unusedModels(panel, box) {
  panel.innerHTML = "<small>Looking…</small>";
  let used = {}; try { used = (await pcCall("/pc/loadtimes", null, "GET")).used || {}; } catch {}
  const list = (Array.isArray(models) ? models : []).filter((m) => !m.cloud && m.size).map((m) => ({ ...m, last: used[m.name] || 0 })).sort((a, b) => a.last - b.last || b.size - a.size);
  if (!list.length) { panel.innerHTML = "<small>No downloaded models.</small>"; return; }
  const since = used.since ? day(used.since) : "";
  panel.innerHTML = `<small>Least used first. ${since ? "Moonbase notes when a model is used since " + esc(since) + "." : ""}</small>` + list.map((m) => `
    <div class="st-model" data-name="${esc(m.name)}"><span><b>${esc(m.name)}</b><small>${m.last ? "used " + ago(m.last) : since ? "not used since " + esc(since) : "no use noted yet"}</small></span><span class="st-size">${size(m.size)}</span><button class="btn small" type="button">Remove</button></div>`).join("");
  panel.querySelectorAll(".st-model").forEach((row) => (row.querySelector("button").onclick = async (e) => {
    const name = row.dataset.name;
    if (!confirm(`Remove ${name} from the PC? It frees ${size(list.find((m) => m.name === name).size)}. You can download it again later.`)) return;
    e.target.disabled = true;
    try { await pcCall("/pc/modeldelete", { name }); toast(name + " removed"); row.remove(); if (window.connect) connect(true); }
    catch (err) { toast(err.message); e.target.disabled = false; }
  }));
}

// moving Ollama's models or ComfyUI: pick a drive with room; the PC copies, checks, switches (the old path keeps working)
async function movePanel(place, panel, box) {
  panel.innerHTML = "<small>Looking at the drives…</small>";
  let d; try { d = await pcCall("/pc/storage/drives", null, "GET"); } catch (e) { panel.innerHTML = `<small>${esc(e.message)}</small>`; return; }
  const now = (place.real || place.path).slice(0, 3).toUpperCase(), home = place.path.slice(0, 3).toUpperCase();
  const others = (d.drives || []).filter((x) => x.drive.toUpperCase() !== now);
  if (!others.length) { panel.innerHTML = "<small>There is no other drive in this PC to move it to.</small>"; return; }
  panel.innerHTML = `<small>${place.real ? "It is on " + esc(now) + " now." : ""} Moonbase copies it, checks the copy, and leaves a link at the old place, so everything keeps finding it. ${esc(place.id === "ollama" ? "Ollama" : "ComfyUI")} stops for a moment at the end.${place.bytes ? " Needs " + size(place.bytes) + "." : ""}</small>
    <div class="st-drives">${others.map((x) => `<button class="btn small" type="button" data-drive="${esc(x.drive)}" ${place.bytes && x.free < place.bytes * 1.05 + 2 ** 30 ? "disabled" : ""}>${x.drive.toUpperCase() === home ? "Back to " : "To "}${esc(x.drive)}<small>${size(x.free)} free</small></button>`).join("")}</div>`;
  panel.querySelectorAll("[data-drive]").forEach((b) => (b.onclick = async () => {
    if (!confirm(`Move ${place.title} to ${b.dataset.drive}?\n\nThis can take a while (${size(place.bytes)}). The PC keeps working; keep it on until it says Done here. A USB drive must stay plugged in afterwards.`)) return;
    try { await pcCall("/pc/storage/move", { id: place.id, drive: b.dataset.drive }); toast("Moving started"); paintPC(box); }
    catch (e) { toast(e.message); }
  }));
}

// ---------- backups ----------
const deviceForBackup = () => { const out = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith("burrow.")) out[k] = localStorage.getItem(k); } } catch {} return out; };
async function paintBackup(box) {
  if (guestMode || !connected) { box.innerHTML = `<h3 class="st-h">Backups</h3><p class="st-sub">${guestMode ? "Backups are for the PC's owner." : "Connect to your PC to make or restore a backup."}</p>`; return; }
  let j; try { j = await pcCall("/pc/storage/backups", null, "GET"); } catch { box.innerHTML = `<h3 class="st-h">Backups</h3><p class="st-sub">The PC didn't answer. Update the host (PC → Host → Update host) if it is older than this page.</p>`; return; }
  box.innerHTML = `<h3 class="st-h">Backups</h3><p class="st-sub">One file on the PC with your chats, vaults (still encrypted), your tools, and this device's settings and notes (never the PC's code). Copy it to a USB stick or a cloud folder to keep it safe.</p>
    <div class="st-row"><span class="st-t"><b>Back up now</b><small>Saved in <code>${esc(j.folder)}</code></small></span><button class="btn small" type="button" id="stBackupNow">Back up</button><button class="btn small ghost" type="button" id="stBackupOpen">Open</button></div>` +
    (j.backups || []).slice(0, 8).map((b) => `<div class="st-row" data-name="${esc(b.name)}"><span class="st-t"><b>${esc(day(b.at))}, ${esc(new Date(b.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }))}</b><small>${esc(b.name)}</small></span><span class="st-size">${size(b.bytes)}</span><button class="btn small ghost" type="button" data-restore>Restore</button></div>`).join("") +
    ((j.backups || []).length ? "" : '<p class="st-sub">No backups yet. A backup from another PC can go into that folder too, then it shows here.</p>');
  $("#stBackupOpen").onclick = async () => { try { await pcCall("/pc/storage/open", { id: "backups" }); toast("Opened on the PC"); } catch (e) { toast(e.message); } };
  $("#stBackupNow").onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = "Backing up…";
    try { const r = await pcCall("/pc/storage/backup", { device: deviceForBackup() }); toast(`Backed up: ${r.parts.chats} chat files, ${r.parts.vaults} vault files, ${size(r.bytes)}`); }
    catch (err) { toast(err.message); }
    paintBackup(box);
  };
  box.querySelectorAll("[data-restore]").forEach((b) => (b.onclick = async () => {
    const name = b.closest("[data-name]").dataset.name;
    if (!confirm(`Restore from ${name}?\n\nChats, vaults and tools that aren't on the PC come back; newer chats here stay. Nothing is deleted, and a vault that differs comes in next to yours as "(restored)".`)) return;
    const dev = confirm("Also put back this device's settings and notes from the backup? They replace the ones here (the connection to the PC stays). The page reloads.");
    b.disabled = true; b.textContent = "Restoring…";
    try {
      const r = await pcCall("/pc/storage/restore", { name, device: dev });
      toast(`Restored ${r.got.chats} chat, ${r.got.vaults} vault and ${r.got.tools} tool files`);
      if (dev && r.device) {
        const keep = store.get("settings", {});
        for (const [k, v] of Object.entries(r.device)) {
          if (k === "burrow.settings") { try { const s = JSON.parse(v); s.conn = keep.conn; s.connections = keep.connections; localStorage.setItem(k, JSON.stringify(s)); } catch {} }
          else localStorage.setItem(k, v);
        }
        setTimeout(() => location.reload(), 1200);
      } else { if (window.chatSyncSoon) chatSyncSoon(100); paintBackup(box); }
    } catch (e) { toast(e.message); b.disabled = false; b.textContent = "Restore"; }
  }));
}

function paintOnline(box) {
  const signed = !!acctUid;
  box.innerHTML = `<h3 class="st-h">Online</h3>
    <div class="st-row"><span class="st-t"><b>Your Moonbase account${signed ? "" : " (not signed in)"}</b><small>Your settings, so your devices share them. The PC's code and turn-on link only encrypted with your passphrase, and your vaults' account key. Never your chats or files. On Google Firebase.</small></span><span class="st-size"><small>${signed ? "Settings → Account to delete it" : "nothing"}</small></span></div>
    <div class="st-row"><span class="st-t"><b>The Moonbase server</b><small>Passes end-to-end encrypted messages between your devices and the PC, and keeps nothing of them. It only holds Beam names and friend requests, and Gluco's newest reading, encrypted, while your PC is off.</small></span><span class="st-size"><small>no chats</small></span></div>`;
}

window.paintStorage = () => {
  const box = $("#storageBox"); if (!box) return;
  if (!box.children.length) box.innerHTML = '<div id="stDevice"></div><div id="stPC"></div><div id="stBackup"></div><div id="stOnline"></div>';
  paintDevice($("#stDevice")); paintPC($("#stPC")); paintBackup($("#stBackup")); paintOnline($("#stOnline"));
};
})();
