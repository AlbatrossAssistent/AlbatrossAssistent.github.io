"use strict";
// The Vault (Tools → Vault): files kept on your PC that only your vault password opens. Everything is encrypted here, in the
// browser, before it leaves this device; the PC (host/vault.js) only ever stores scrambled pieces and never sees the
// password, the key, the names or the contents. There is no way to reset the password: forgotten means gone.
//
//   password + salt --PBKDF2-SHA256, 600 000 rounds--> KEK (AES-GCM)    wraps the file key (DEK, 32 random bytes)
//   DEK --AES-256-GCM--> every 1 MB piece of every file; the piece's place is bound in (AAD "id|n|pieces"), so pieces can't be
//                        swapped, moved between files or cut off without the decryption failing
//   DEK --AES-256-GCM--> the list of files (names, sizes, types, dates)
//   DEK --HKDF--> a token the PC asks for before any change (it keeps only its SHA-256), so the PC's code alone can't change
//                 or delete what is in the vault
// A new password wraps the same DEK again, so nothing has to be encrypted twice. The unlocked key lives only in this page's
// memory (not extractable) and is dropped by Lock, after 15 minutes without use, and when the page closes.
// Files only go in or come out after a confirmation that lists them. Pictures open in a preview (decrypted here, in memory,
// never saved): arrows or ← → go through the vault's pictures.
// Uses the main page's helpers: $, esc, toast, pcCall.
(() => {
const ITER = 600000, PIECE = 1 << 20, IDLE = 15 * 60e3;
const te = new TextEncoder(), td = new TextDecoder();
const page = () => $("#vaultPage");
let V = null;          // unlocked: { dek: CryptoKey, hk: CryptoKey (HKDF), token, wrapped, rev, files }
let meta = null, busy = "", err = "", idleT = 0, sel = new Set(), armed = "";

// ---------- bytes ----------
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
function toB64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function fromB64(b) { const s = atob(b || ""), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, "0")).join("");
const newId = () => hex(rnd(16));

// ---------- crypto ----------
async function kekFrom(pass, salt, iter) {
  const base = await crypto.subtle.importKey("raw", te.encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function seal(key, data, aad) {
  const iv = rnd(12), ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: te.encode(aad) }, key, data));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out;
}
async function open(key, u8, aad) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u8.subarray(0, 12), additionalData: te.encode(aad) }, key, u8.subarray(12)));
}
// the file key in its two uses (encryption, the PC's token); the raw bytes are dropped right after
async function useDek(raw) {
  const dek = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  const hk = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveBits"]);
  raw.fill(0);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: te.encode("albatross-vault-auth") }, hk, 256));
  return { dek, token: hex(bits) };
}
const sha256hex = async (s) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode(s))));
const pieceAad = (id, n, count) => `albatross-vault-piece|${id}|${n}|${count}`;

// ---------- the PC ----------
const call = (op, body = {}) => pcCall("/pc/vault/" + op, V && !("token" in body) ? { ...body, token: V.token } : body);

async function loadIndex() {
  const j = await call("index");
  V.rev = j.rev;
  V.files = j.data ? JSON.parse(td.decode(await open(V.dek, fromB64(j.data), "albatross-vault-index"))).files || [] : [];
}
// change the list: fn changes V.files; if another device changed it meanwhile, load theirs and do it again
async function saveIndex(fn) {
  for (let i = 0; i < 5; i++) {
    fn(V.files);
    const data = toB64(await seal(V.dek, te.encode(JSON.stringify({ files: V.files })), "albatross-vault-index"));
    try { V.rev = (await call("setindex", { rev: V.rev, data })).rev; return; }
    catch (e) { if (!/changed on another device/.test(e.message)) throw e; await loadIndex(); }
  }
  throw new Error("The vault keeps changing on another device. Try again.");
}

// ---------- unlock, create, lock ----------
async function create(pass) {
  const salt = rnd(16), raw = rnd(32), kek = await kekFrom(pass, salt, ITER);
  const wrapped = toB64(await seal(kek, raw, "albatross-vault-key"));
  const { dek, token } = await useDek(raw);
  await pcCall("/pc/vault/init", { salt: toB64(salt), iter: ITER, wrapped, auth: await sha256hex(token) });
  V = { dek, token, wrapped, rev: 0, files: [] };
  meta = { exists: true, salt: toB64(salt), iter: ITER, wrapped };
}
async function unlock(pass) {
  meta = await pcCall("/pc/vault/meta", {});
  if (!meta.exists) throw new Error("There is no vault on this PC any more");
  const kek = await kekFrom(pass, fromB64(meta.salt), meta.iter);
  let raw; try { raw = await open(kek, fromB64(meta.wrapped), "albatross-vault-key"); } catch { throw new Error("That isn't the vault password"); }
  V = { ...(await useDek(raw)), wrapped: meta.wrapped, rev: 0, files: [] };
  await loadIndex();
  tidy();
}
function lock(why) {
  closeDialog(); closePreview();
  V = null; sel.clear(); armed = ""; clearTimeout(idleT);
  if (why) toast(why);
  if (page() && document.body.classList.contains("vault-view")) render();
}
function touch() { clearTimeout(idleT); if (V) idleT = setTimeout(() => lock("The vault locked itself after 15 minutes"), IDLE); }
// pieces of uploads that never finished (no entry in the list, a day old): away with them
async function tidy() {
  try {
    const { ids } = await call("ids");
    const known = new Set(V.files.map((f) => f.id));
    for (const x of ids) if (!known.has(x.id) && Date.now() - x.at > 864e5) await call("del", { id: x.id });
  } catch {}
}
async function rekey(oldPass, pass) {
  const kek0 = await kekFrom(oldPass, fromB64(meta.salt), meta.iter);
  let raw; try { raw = await open(kek0, fromB64(meta.wrapped), "albatross-vault-key"); } catch { throw new Error("The current password isn't right"); }
  const salt = rnd(16), kek = await kekFrom(pass, salt, ITER);
  const wrapped = toB64(await seal(kek, raw, "albatross-vault-key")); raw.fill(0);
  await call("rekey", { salt: toB64(salt), iter: ITER, wrapped });
  meta = { ...meta, salt: toB64(salt), iter: ITER, wrapped };
}

// ---------- files ----------
async function addFiles(list) {
  for (const file of list) {
    const id = newId(), count = Math.max(1, Math.ceil(file.size / PIECE));
    for (let n = 0; n < count; n++) {
      busy = `Locking away ${file.name} · ${Math.round((n / count) * 100)}%`; paintBusy();
      const plain = new Uint8Array(await file.slice(n * PIECE, (n + 1) * PIECE).arrayBuffer());
      await call("put", { id, n, data: toB64(await seal(V.dek, plain, pieceAad(id, n, count))) });
      touch();
    }
    await saveIndex((fs) => fs.push({ id, name: file.name, size: file.size, type: file.type || "", at: Date.now(), pieces: count }));
  }
  busy = "";
}
async function readFile(f) {
  const parts = [];
  for (let n = 0; n < f.pieces; n++) {
    busy = `Opening ${f.name} · ${Math.round((n / f.pieces) * 100)}%`; paintBusy();
    const j = await call("get", { id: f.id, n });
    try { parts.push(await open(V.dek, fromB64(j.data), pieceAad(f.id, n, f.pieces))); }
    catch { throw new Error(`${f.name} is damaged or was changed on the PC`); }
    touch();
  }
  return new Blob(parts, { type: f.type || "application/octet-stream" });
}
function saveBlob(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
}
async function removeFiles(ids) {
  await saveIndex((fs) => { for (let i = fs.length - 1; i >= 0; i--) if (ids.includes(fs[i].id)) fs.splice(i, 1); });
  for (const id of ids) { try { await call("del", { id }); } catch {} }
}

// ---------- confirming what goes in and out ----------
let dlg = null;
function closeDialog(v = false) { if (!dlg) return; const d = dlg; dlg = null; d.el.remove(); removeEventListener("keydown", d.key, true); d.done(v); }
// a box listing the files; resolves true (the button) or false (Cancel, Esc, a click beside it)
function confirmFiles({ title, text, warn, files, ok }) {
  closeDialog();
  return new Promise((done) => {
    const el = document.createElement("div"); el.className = "vl-dim";
    const shown = files.slice(0, 8), more = files.length - shown.length, total = files.reduce((t, f) => t + (f.size || 0), 0);
    el.innerHTML = `<div class="vl-dialog" role="dialog" aria-modal="true" aria-labelledby="vlDlgT">
      <h3 id="vlDlgT">${esc(title)}</h3><p class="vl-muted">${esc(text)}</p>
      <ul class="vl-dlist">${shown.map((f) => `<li><span class="vl-name">${esc(f.name)}</span><span class="vl-muted">${size(f.size || 0)}</span></li>`).join("")}${more > 0 ? `<li class="vl-muted">and ${more} more</li>` : ""}</ul>
      <div class="vl-muted">${files.length} file${files.length === 1 ? "" : "s"} · ${size(total)}</div>
      ${warn ? `<p class="vl-warn">${warn}</p>` : ""}
      <div class="vl-row vl-end"><button class="btn small" data-no>Cancel</button><button class="btn small primary" data-yes>${esc(ok)}</button></div></div>`;
    const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); closeDialog(false); } };
    dlg = { el, key, done };
    el.onclick = (e) => { if (e.target === el) closeDialog(false); };
    el.querySelector("[data-no]").onclick = () => closeDialog(false);
    el.querySelector("[data-yes]").onclick = () => closeDialog(true);
    addEventListener("keydown", key, true);
    document.body.appendChild(el);
    el.querySelector("[data-yes]").focus();
  });
}
async function putIn(list) {
  if (!list.length || busy) return;
  const yes = await confirmFiles({ title: list.length === 1 ? "Lock this file away?" : `Lock these ${list.length} files away?`,
    text: "They're encrypted on this device and kept on your PC, where only the vault password opens them.",
    warn: "The originals stay where they are. Delete them yourself if only the vault should have them.", files: list, ok: list.length === 1 ? "Lock it away" : `Lock ${list.length} away` });
  if (yes) run(async () => { await addFiles(list); toast(list.length === 1 ? "Locked away in the vault" : `${list.length} files locked away in the vault`); });
}
async function takeOut(list) {
  if (!list.length || busy) return;
  const yes = await confirmFiles({ title: list.length === 1 ? "Take this file out?" : `Take these ${list.length} files out?`,
    text: "They're decrypted and saved to this device's downloads.",
    warn: "<b>The saved copies aren't protected.</b> Anyone who can use this device can open them. The vault keeps its own copy.", files: list, ok: list.length === 1 ? "Take it out" : `Take ${list.length} out` });
  if (yes) run(async () => { for (const f of list) saveBlob(await readFile(f), f.name); });
}

// ---------- picture preview ----------
const PIC = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
const isPic = (f) => /^image\//.test(f.type || "") || PIC.test(f.name);
let pv = null;     // { el, url, id, key }
function closePreview() { if (!pv) return; URL.revokeObjectURL(pv.url || ""); removeEventListener("keydown", pv.key, true); pv.el.remove(); pv = null; }
async function preview(f) {
  const pics = [...V.files].sort((a, b) => b.at - a.at).filter(isPic), at = pics.findIndex((x) => x.id === f.id);
  if (!pv) {
    const el = document.createElement("div"); el.className = "vl-dim vl-pv";
    const key = (e) => {
      if (dlg) return;
      if (e.key === "Escape") { e.stopPropagation(); closePreview(); }
      else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); step(e.key === "ArrowRight" ? 1 : -1); }
    };
    pv = { el, key, url: "", id: "" };
    el.onclick = (e) => { if (e.target === el || e.target.classList.contains("vl-pvimg")) closePreview(); };
    addEventListener("keydown", key, true);
    document.body.appendChild(el);
  }
  const step = (d) => { const list = [...V.files].sort((a, b) => b.at - a.at).filter(isPic), i = list.findIndex((x) => x.id === pv.id); if (list.length > 1) preview(list[(i + d + list.length) % list.length]); };
  pv.id = f.id;
  pv.el.innerHTML = `<div class="vl-pvbar"><span class="vl-name">${esc(f.name)}</span><span class="vl-muted">${size(f.size)} · ${at + 1} of ${pics.length}</span><span class="vl-sp"></span>
    <button class="btn small" data-out>${IC.down}Take out</button><button class="btn small" data-x>Close</button></div>
    <div class="vl-pvimg"><span class="vl-muted">Decrypting…</span></div>
    ${pics.length > 1 ? `<button class="vl-pvnav l" data-prev aria-label="Previous picture">‹</button><button class="vl-pvnav r" data-next aria-label="Next picture">›</button>` : ""}`;
  pv.el.querySelector("[data-x]").onclick = closePreview;
  pv.el.querySelector("[data-out]").onclick = () => takeOut([f]);
  pv.el.querySelector("[data-prev]")?.addEventListener("click", () => step(-1));
  pv.el.querySelector("[data-next]")?.addEventListener("click", () => step(1));
  const want = f.id;
  try {
    const blob = await readFile(f); busy = ""; paintBusy();
    if (!pv || pv.id !== want) return;
    URL.revokeObjectURL(pv.url || ""); pv.url = URL.createObjectURL(blob);
    const img = new Image(); img.alt = f.name; img.src = pv.url;
    img.onerror = () => { const b = pv && pv.el.querySelector(".vl-pvimg"); if (b) b.innerHTML = '<span class="vl-muted">This picture can\'t be shown here. Take it out to open it.</span>'; };
    const box = pv.el.querySelector(".vl-pvimg"); box.innerHTML = ""; box.appendChild(img);
    touch();
  } catch (e) { busy = ""; paintBusy(); const b = pv && pv.id === want && pv.el.querySelector(".vl-pvimg"); if (b) b.innerHTML = `<span class="vl-err">${esc(e.message)}</span>`; }
}

// ---------- the page ----------
const size = (b) => b < 1024 ? b + " B" : b < 1048576 ? (b / 1024).toFixed(b < 10240 ? 1 : 0) + " KB" : b < 1073741824 ? (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + " MB" : (b / 1073741824).toFixed(1) + " GB";
const when = (t) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const svg = (d) => `<svg class="i" viewBox="0 0 24 24">${d}</svg>`;
const IC = {
  lock: svg('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  add: svg('<path d="M12 5v14M5 12h14"/>'),
  down: svg('<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>'),
  del: svg('<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  key: svg('<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3"/>'),
};
const shell = (body) => `<div class="vl-wrap"><div class="vl-head"><span class="vl-ico">${IC.lock}</span><div><h2>Vault</h2><div class="vl-muted">Files on your PC that only your vault password opens</div></div></div>${body}</div>`;
const msg = () => (err ? `<div class="vl-err" role="alert">${esc(err)}</div>` : "") + `<div class="vl-busy" aria-live="polite">${esc(busy)}</div>`;
function paintBusy() { const b = page()?.querySelector(".vl-busy"); if (b) b.textContent = busy; }

async function run(fn) {
  if (busy) return;
  err = ""; busy = "Working…"; render();
  try { await fn(); } catch (e) { err = e.message || String(e); }
  busy = ""; render();
}

function render() {
  const el = page(); if (!el) return;
  if (!meta) {
    el.innerHTML = shell(`<p class="vl-muted">Asking your PC…</p>${msg()}`);
    pcCall("/pc/vault/meta", {}).then((m) => { meta = m; render(); }, (e) => { meta = { failed: true }; err = e.message; render(); });
    return;
  }
  if (meta.failed) {
    el.innerHTML = shell(`${msg()}<p><button class="btn small" id="vlRetry">Try again</button></p>`);
    el.querySelector("#vlRetry").onclick = () => { meta = null; err = ""; render(); };
    return;
  }
  if (!meta.exists) {
    el.innerHTML = shell(`<form class="vl-card" id="vlForm" autocomplete="off">
      <h3>Make your vault</h3>
      <p class="vl-muted">Choose a password just for the vault. Your files are encrypted on this device before they go to your PC, and only this password opens them again.</p>
      <p class="vl-warn"><b>Nobody can reset it.</b> If you forget the password, the files in the vault can't be opened by anyone, not even you.</p>
      <label>Vault password<input class="hub-in" type="password" id="vlP1" autocomplete="new-password" minlength="8" required></label>
      <label>Again<input class="hub-in" type="password" id="vlP2" autocomplete="new-password" required></label>
      <div class="vl-row"><button class="btn primary" type="submit">Make the vault</button></div>${msg()}</form>`);
    el.querySelector("#vlForm").onsubmit = (e) => {
      e.preventDefault();
      const a = el.querySelector("#vlP1").value, b = el.querySelector("#vlP2").value;
      if (a.length < 8) { err = "Use at least 8 characters"; return render(); }
      if (a !== b) { err = "The two passwords aren't the same"; return render(); }
      run(async () => { await create(a); touch(); toast("Your vault is ready"); });
    };
    el.querySelector("#vlP1").focus();
    return;
  }
  if (!V) {
    el.innerHTML = shell(`<form class="vl-card" id="vlForm" autocomplete="off">
      <h3>Locked</h3>
      <label>Vault password<input class="hub-in" type="password" id="vlPass" autocomplete="current-password" required></label>
      <div class="vl-row"><button class="btn primary" type="submit">${IC.lock}Unlock</button></div>${msg()}</form>`);
    el.querySelector("#vlForm").onsubmit = (e) => { e.preventDefault(); const p = el.querySelector("#vlPass").value; run(async () => { busy = "Unlocking…"; paintBusy(); await unlock(p); touch(); }); };
    el.querySelector("#vlPass").focus();
    return;
  }
  const files = [...V.files].sort((a, b) => b.at - a.at), total = files.reduce((t, f) => t + f.size, 0);
  el.innerHTML = shell(`
    <div class="vl-bar">
      <button class="btn small primary" id="vlAdd">${IC.add}Add files</button>
      <span class="vl-muted">${files.length} file${files.length === 1 ? "" : "s"} · ${size(total)}</span><span class="vl-sp"></span>
      ${sel.size ? `<button class="btn small" id="vlGetSel">${IC.down}Take out ${sel.size}</button><button class="btn small danger" id="vlDelSel">${IC.del}${armed === "sel" ? "Click again to delete" : "Delete " + sel.size}</button>` : ""}
      <button class="btn small ghost" id="vlRekey">${IC.key}Password</button>
      <button class="btn small" id="vlLock">${IC.lock}Lock</button>
      <input type="file" id="vlPick" multiple hidden>
    </div>
    <div id="vlRekeyBox"></div>
    ${msg()}
    <div class="vl-drop" id="vlDrop">${files.length ? `<div class="vl-list" role="list">${files.map((f) => `
      <div class="vl-file${sel.has(f.id) ? " on" : ""}" role="listitem" data-id="${f.id}">
        <input type="checkbox" aria-label="Select ${esc(f.name)}"${sel.has(f.id) ? " checked" : ""}>
        ${isPic(f) ? `<button class="vl-name vl-link" data-view title="Preview ${esc(f.name)}">${esc(f.name)}</button>` : `<span class="vl-name" title="${esc(f.name)}">${esc(f.name)}</span>`}
        <span class="vl-muted">${size(f.size)}</span><span class="vl-muted vl-date">${when(f.at)}</span>
        ${isPic(f) ? `<button class="icon-btn" data-view title="Preview">${IC.eye}</button>` : `<span class="icon-btn vl-gap" aria-hidden="true">${IC.eye}</span>`}<button class="icon-btn" data-get title="Take out (download)">${IC.down}</button>
        <button class="icon-btn${armed === f.id ? " vl-armed" : ""}" data-del title="${armed === f.id ? "Click again to delete" : "Delete"}">${IC.del}</button>
      </div>`).join("")}</div>` : `<p class="vl-empty">Drop files here, or use Add files.<br><span class="vl-muted">They're encrypted on this device before they go to your PC.</span></p>`}</div>`);
  const $$ = (s) => el.querySelector(s);
  $$("#vlLock").onclick = () => lock();
  $$("#vlAdd").onclick = () => $$("#vlPick").click();
  $$("#vlPick").onchange = (e) => { const l = [...e.target.files]; e.target.value = ""; putIn(l); };
  const drop = $$("#vlDrop");
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); putIn([...(e.dataTransfer?.files || [])]); };
  const byId = (id) => V.files.find((f) => f.id === id);
  el.querySelectorAll(".vl-file").forEach((row) => {
    const id = row.dataset.id, f = byId(id);
    row.querySelector("input").onchange = (e) => { e.target.checked ? sel.add(id) : sel.delete(id); armed = ""; render(); };
    row.querySelector("[data-get]").onclick = () => takeOut([f]);
    row.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => preview(f)));
    row.querySelector("[data-del]").onclick = () => {
      if (armed !== id) { armed = id; render(); setTimeout(() => { if (armed === id) { armed = ""; render(); } }, 4000); return; }
      armed = ""; sel.delete(id); run(() => removeFiles([id]));
    };
  });
  if (sel.size) {
    $$("#vlGetSel").onclick = () => takeOut([...sel].map(byId).filter(Boolean));
    $$("#vlDelSel").onclick = () => {
      if (armed !== "sel") { armed = "sel"; render(); setTimeout(() => { if (armed === "sel") { armed = ""; render(); } }, 4000); return; }
      armed = ""; const ids = [...sel]; sel.clear(); run(() => removeFiles(ids));
    };
  }
  $$("#vlRekey").onclick = () => {
    const box = $$("#vlRekeyBox");
    if (box.innerHTML) { box.innerHTML = ""; return; }
    box.innerHTML = `<form class="vl-card" id="vlRk" autocomplete="off"><h3>New vault password</h3>
      <label>Current password<input class="hub-in" type="password" id="vlR0" autocomplete="current-password" required></label>
      <label>New password<input class="hub-in" type="password" id="vlR1" autocomplete="new-password" minlength="8" required></label>
      <label>Again<input class="hub-in" type="password" id="vlR2" autocomplete="new-password" required></label>
      <div class="vl-row"><button class="btn small primary" type="submit">Change it</button></div></form>`;
    box.querySelector("#vlRk").onsubmit = (e) => {
      e.preventDefault();
      const o = box.querySelector("#vlR0").value, a = box.querySelector("#vlR1").value, b = box.querySelector("#vlR2").value;
      if (a.length < 8) { err = "Use at least 8 characters"; return render(); }
      if (a !== b) { err = "The two new passwords aren't the same"; return render(); }
      run(async () => { busy = "Changing the password…"; paintBusy(); await rekey(o, a); toast("The vault has its new password"); });
    };
    box.querySelector("#vlR0").focus();
  };
}

window.vaultOpen = () => { err = ""; meta = V ? meta : null; render(); touch(); };
window.vaultClose = () => { closeDialog(); closePreview(); };
addEventListener("pagehide", () => { V = null; });
window.Vault = { _test: { create, unlock, lock, rekey, addFiles, readFile, removeFiles, render, putIn, takeOut, preview, isPic, pieceAad, toB64, fromB64, get state() { return { V, meta }; }, reset() { V = null; meta = null; err = ""; busy = ""; sel.clear(); armed = ""; } } };
})();
