"use strict";
// Settings → Storage: where everything is kept. Three places: this device (the browser's own storage), the PC (host/storage.js:
// folders with their sizes, and a button that opens each one in Explorer) and online (the account and the Moonbase server).
// Uses the main page's helpers: $, esc, toast, pcCall, connected, guestMode, chats, acctUid.
(() => {
const KB = 1024, MB = KB * 1024, GB = MB * 1024;
const size = (n) => n == null ? "…" : n >= GB ? (n / GB).toFixed(1) + " GB" : n >= MB ? (n / MB).toFixed(n >= 100 * MB ? 0 : 1) + " MB" : n >= KB ? Math.round(n / KB) + " KB" : n + " bytes";
let again = 0;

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
  box.innerHTML = `<h3 class="st-h">Your PC</h3><p class="st-sub">${j.disk ? `Drive ${esc(j.disk.drive)}: ${size(j.disk.free)} free of ${size(j.disk.total)}. ` : ""}Moonbase uses ${counting ? "at least " : ""}${size(total)}.${counting ? " Counting…" : ""}</p>` +
    groups.map((g) => `<div class="st-group">${esc(g)}</div>` + j.places.filter((p) => p.group === g).map((p) => `
      <div class="st-row${p.exists ? "" : " st-none"}" data-id="${esc(p.id)}">
        <span class="st-t"><b>${esc(p.title)}</b><small>${esc(p.what)}</small><code class="st-path" title="Click to copy">${esc(p.path)}</code></span>
        <span class="st-size">${p.exists ? size(p.bytes) + (p.more ? "+" : "") + (p.files ? `<small>${p.files.toLocaleString()} file${p.files === 1 ? "" : "s"}</small>` : "") : "<small>not there yet</small>"}</span>
        ${p.exists ? '<button class="btn small" type="button" data-open>Open</button>' : ""}
      </div>`).join("")).join("");
  box.querySelectorAll(".st-row[data-id]").forEach((r) => {
    const id = r.dataset.id, o = r.querySelector("[data-open]"), c = r.querySelector(".st-path");
    if (o) o.onclick = async () => { try { await pcCall("/pc/storage/open", { id }); toast("Opened on the PC"); } catch (e) { toast(e.message); } };
    if (c) c.onclick = async () => { try { await navigator.clipboard.writeText(c.textContent); toast("Path copied"); } catch { toast("Couldn't copy"); } };
  });
  if (counting && $("#settings").open && $("#storageBox").offsetParent) again = setTimeout(() => paintPC(box), 3000);    // sizes still being counted
}

function paintOnline(box) {
  const signed = !!acctUid;
  box.innerHTML = `<h3 class="st-h">Online</h3>
    <div class="st-row"><span class="st-t"><b>Your Moonbase account${signed ? "" : " (not signed in)"}</b><small>Your settings, so your devices share them. The PC's code and turn-on link only encrypted with your passphrase, and your vaults' account key. Never your chats or files. On Google Firebase.</small></span><span class="st-size"><small>${signed ? "Settings → Account to delete it" : "nothing"}</small></span></div>
    <div class="st-row"><span class="st-t"><b>The Moonbase server</b><small>Passes end-to-end encrypted messages between your devices and the PC, and keeps nothing of them. It only holds Beam names and friend requests, and Gluco's newest reading, encrypted, while your PC is off.</small></span><span class="st-size"><small>no chats</small></span></div>`;
}

window.paintStorage = () => {
  const box = $("#storageBox"); if (!box) return;
  if (!box.children.length) box.innerHTML = '<div id="stDevice"></div><div id="stPC"></div><div id="stOnline"></div>';
  paintDevice($("#stDevice")); paintPC($("#stPC")); paintOnline($("#stOnline"));
};
})();
