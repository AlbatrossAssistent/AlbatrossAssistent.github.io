// Deleting means deleting (the user, 2026-12-18): what the user deletes is removed for good at once, not kept anywhere.
//   - a file or folder deleted in the PC files window (agent.js: gone())
//   - the pictures and 3D models of a deleted chat, or of deleted messages: when a chat is deleted or saved without some of its
//     messages, host.js tells forget() what those messages held; the files are removed a few seconds later, unless another chat
//     of that space still holds them.
// The app's own recycle bin, <Downloads>\Albatross\.Recycle bin (one per space, spaces.js), is now only for pictures nobody deleted on
// purpose: a picture in a Pictures folder that no chat holds and whose chat is unknown (its chat was deleted while the host was off,
// say). The sweep finds those an hour after they were made at the earliest (a minute after start, every 6 hours); they wait in the bin
// for 7 days, in case, then are removed for good. index.json in the bin remembers where each item came from and when.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const spaces = require("./spaces");

const NAME = ".Recycle bin";
const IMG = /\.(png|jpe?g|webp|gif|bmp)$/i;
const KEEP_DAYS = 7;
// removed for good: no recycle bin, not the Windows one either
function gone(full) { fs.rmSync(full, { recursive: true, force: true }); }
const binDir = (space) => path.join(spaces.baseOf(space), NAME);
const idxFile = (space) => path.join(binDir(space), "index.json");
const readIdx = (space) => { try { return JSON.parse(fs.readFileSync(idxFile(space), "utf8")); } catch { return {}; } };
function writeIdx(space, idx) { fs.mkdirSync(binDir(space), { recursive: true }); const f = idxFile(space), tmp = f + ".part"; fs.writeFileSync(tmp, JSON.stringify(idx)); fs.renameSync(tmp, f); }
// a move that also works across drives (the Code folder can be elsewhere)
function mv(a, b) {
  try { fs.renameSync(a, b); } catch (e) { if (e.code !== "EXDEV") throw e; fs.cpSync(a, b, { recursive: true, errorOnExist: true, force: false }); fs.rmSync(a, { recursive: true, force: true }); }
}

// put a file or folder in the bin; from: how it is shown ("pictures:x.png")
function put(space, full, from, why) {
  const st = fs.lstatSync(full);
  const id = Date.now().toString(36) + "-" + crypto.randomBytes(3).toString("hex");
  fs.mkdirSync(binDir(space), { recursive: true });
  mv(full, path.join(binDir(space), id));
  const idx = readIdx(space);
  idx[id] = { name: path.basename(full), from, full, at: Date.now(), dir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, why: why || "deleted" };
  writeIdx(space, idx);
  return id;
}
function list(space) {
  const idx = readIdx(space), out = [];
  for (const [id, e] of Object.entries(idx)) { if (fs.existsSync(path.join(binDir(space), id))) out.push({ id, ...e, full: undefined }); }
  return out.sort((a, b) => b.at - a.at);
}
function itemPath(space, id) {
  if (!/^[a-z0-9]+-[a-f0-9]{6}$/.test(String(id))) throw new Error("Not in the recycle bin.");
  const idx = readIdx(space), e = idx[id], full = path.join(binDir(space), id);
  if (!e || !fs.existsSync(full)) throw new Error("Not in the recycle bin any more.");
  return { idx, e, full };
}
// back where it was (next to it as "name (2)" if something new has the name now)
function restore(space, id) {
  const { idx, e, full } = itemPath(space, id);
  const base = spaces.baseOf(space), code = path.resolve(process.env.ALBATROSS_CODE || path.join(base, "Code"));
  let to = path.resolve(String(e.full || ""));
  const inside = (d) => to.startsWith(path.resolve(d) + path.sep);
  if (!inside(base) && !inside(code)) throw new Error("It can't be put back there.");
  if (to.split(path.sep).includes(NAME)) throw new Error("It can't be put back there.");
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const ext = e.dir ? "" : path.extname(to), stem = to.slice(0, to.length - ext.length);
  for (let i = 2; fs.existsSync(to); i++) to = `${stem} (${i})${ext}`;
  mv(full, to);
  delete idx[id]; writeIdx(space, idx);
  return { restored: e.from, name: path.basename(to) };
}
// for the picture viewer
function read(space, id, max = 20 * 1024 * 1024) {
  const { e, full } = itemPath(space, id);
  if (e.dir) throw new Error("That is a folder.");
  const st = fs.statSync(full); if (st.size > max) throw new Error("That file is bigger than 20 MB.");
  return { name: e.name, size: st.size, b64: fs.readFileSync(full).toString("base64") };
}
// delete for good
async function remove(space, id) {
  const { idx, e, full } = itemPath(space, id);
  gone(full);
  delete idx[id]; writeIdx(space, idx);
  return { deleted: e.name };
}
async function empty(space) { let n = 0; for (const it of list(space)) { try { await remove(space, it.id); n++; } catch {} } return { deleted: n }; }
// what has waited KEEP_DAYS in a bin goes for good (and index entries whose file is already gone are dropped)
function expire(space) {
  const idx = readIdx(space); let n = 0, changed = false;
  for (const [id, e] of Object.entries(idx)) {
    const full = path.join(binDir(space), id);
    if (!fs.existsSync(full)) { delete idx[id]; changed = true; continue; }
    if (Date.now() - (e.at || 0) > KEEP_DAYS * 864e5) { try { gone(full); delete idx[id]; changed = true; n++; } catch {} }
  }
  if (changed) writeIdx(space, idx);
  return n;
}

// ---------- pictures from deleted chats ----------
// A chat keeps its pictures inside itself (as base64), so a picture file belongs to a chat when the chat holds the same bytes.
// Fingerprints: sha1 of the base64 text. Chats are only read again when they changed.
const chatPrints = new Map();          // chat file -> { mt, prints:Set, names:Set }
const filePrints = new Map();          // picture file -> { mt, print }
const sha = (s) => crypto.createHash("sha1").update(s).digest("hex");
// prints: big strings (pictures as base64); names: "Pictures/<name>" and "3D Models/<name>.glb" (lower case, with the folder)
function printsOfValue(v, prints = new Set(), names = new Set()) {
  const walk = (v) => {
    if (typeof v === "string") {
      if (v.length > 2000) prints.add(sha(v.replace(/^data:[^,]*,/, "")));
      else for (const m of v.matchAll(/(Pictures|3D Models)\/([^"\\/\]\n)]+\.(?:png|jpe?g|webp|gif|bmp|glb))/gi)) names.add((m[1] + "/" + m[2]).toLowerCase());
    }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(v); return { prints, names };
}
function printsOf(chatFile) {
  const mt = fs.statSync(chatFile).mtimeMs, hit = chatPrints.get(chatFile);
  if (hit && hit.mt === mt) return hit;
  let r = { prints: new Set(), names: new Set() };
  r = printsOfValue(JSON.parse(fs.readFileSync(chatFile, "utf8")));     // a chat that can't be read throws: the sweep then leaves everything
  r.mt = mt; chatPrints.set(chatFile, r); return r;
}
// What a chat's messages held that the new version of it doesn't (newChat null: the chat was deleted). A message counts as still there
// when one with the same time and words is: a device that keeps a chat without its pictures (to save room) doesn't delete them.
const msgKey = (m) => [m.role, m.genAt || "", String(m.prompt || m.content || "").slice(0, 200)].join("|");
function droppedFrom(oldChat, newChat) {
  const keep = new Set((newChat && Array.isArray(newChat.messages) ? newChat.messages : []).map(msgKey));
  const lost = (oldChat && Array.isArray(oldChat.messages) ? oldChat.messages : []).filter((m) => !keep.has(msgKey(m)));
  return printsOfValue(lost);
}
// the spaces whose chats are kept on this PC: the owner's, and each signed-in account's (guests' chats aren't, so their pictures stay)
function spacesWithChats(chatsRoot) {
  const out = [{ uid: "", space: "", chats: chatsRoot }];
  try { for (const uid of fs.readdirSync(path.join(spaces.BASE, "Accounts"))) { const c = path.join(chatsRoot, "accounts", uid); if (fs.existsSync(c)) out.push({ uid, space: spaces.spaceOf(uid), chats: c }); } } catch {}
  return out;
}
// what deleted chats and messages held, per account ("" = no account), until the next sweep removes it
const dropped = new Map();
function forget(uid, d, chatsRoot, note) {
  if (!d.prints.size && !d.names.size) return;
  const cur = dropped.get(uid || "") || { prints: new Set(), names: new Set() };
  d.prints.forEach((x) => cur.prints.add(x)); d.names.forEach((x) => cur.names.add(x));
  dropped.set(uid || "", cur);
  sweepSoon(chatsRoot, note, 3000);
}
// minAge: a picture that was just made may not be in its chat yet (the chat is saved after it arrives)
function sweep(chatsRoot, { minAge = 3600e3 } = {}) {
  let moved = 0, deleted = 0;
  for (const { uid, space, chats } of spacesWithChats(chatsRoot)) {
    const drop = dropped.get(uid); dropped.delete(uid);
    try { deleted += expire(space); } catch {}
    const base = spaces.baseOf(space), pics = path.join(base, "Pictures"), models = path.join(base, "3D Models");
    const list = (dir, re, folder) => { try { return fs.readdirSync(dir).filter((n) => re.test(n)).map((n) => ({ n, folder, full: path.join(dir, n) })); } catch { return []; } };
    // 3D models only go when a deleted chat or message held them (the Nodes board makes ones no chat holds)
    const files = [...list(pics, IMG, "Pictures"), ...(drop ? list(models, /\.glb$/i, "3D Models") : [])];
    if (!files.length) continue;
    let chatFiles; try { chatFiles = fs.readdirSync(chats).filter((f) => f.endsWith(".json") && f !== "deleted.json").map((f) => path.join(chats, f)); } catch { continue; }
    const prints = new Set(), names = new Set();
    try { for (const f of chatFiles) { const r = printsOf(f); r.prints.forEach((p) => prints.add(p)); r.names.forEach((n) => names.add(n)); } } catch { if (drop) dropped.set(uid, drop); continue; }     // a chat that can't be read: better leave everything
    for (const { n, folder, full } of files) {
      try {
        const st = fs.statSync(full); if (!st.isFile()) continue;
        const name = (folder + "/" + n).toLowerCase();
        if (names.has(name)) continue;
        let print = null;
        const fingerprint = () => { if (print) return print; let fp = filePrints.get(full); if (!fp || fp.mt !== st.mtimeMs) { fp = { mt: st.mtimeMs, print: sha(fs.readFileSync(full).toString("base64")) }; filePrints.set(full, fp); } return (print = fp.print); };
        // a deleted chat or message held it: gone for good, however new it is
        if (drop && (drop.names.has(name) || (folder === "Pictures" && drop.prints.has(fingerprint())))) {
          if (folder === "Pictures" && prints.has(fingerprint())) continue;     // another chat still shows the same picture
          gone(full); filePrints.delete(full); deleted++; continue;
        }
        if (folder !== "Pictures" || Date.now() - st.mtimeMs < minAge) continue;
        if (prints.has(fingerprint())) continue;
        put(space, full, "pictures:" + n, "no chat holds it"); filePrints.delete(full); moved++;
      } catch {}
    }
  }
  return { moved, deleted };
}
// soon after a chat is deleted (a few deletions in a row are checked once), at start and every 6 hours
let soon = null;
function sweepSoon(chatsRoot, note, wait = 20000) {
  clearTimeout(soon);
  soon = setTimeout(() => {
    try {
      const { moved, deleted } = sweep(chatsRoot);
      if (deleted && note) note(`Deleted ${deleted} file${deleted === 1 ? "" : "s"} of deleted chats and messages for good`);
      if (moved && note) note(`Recycle bin: ${moved} picture${moved === 1 ? "" : "s"} no chat holds moved in (removed for good after ${KEEP_DAYS} days)`);
    } catch {}
  }, wait);
  if (soon.unref) soon.unref();
}

module.exports = { NAME, put, gone, list, restore, read, remove, empty, sweep, sweepSoon, forget, droppedFrom, KEEP_DAYS };
