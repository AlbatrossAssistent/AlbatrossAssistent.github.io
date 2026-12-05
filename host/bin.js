// The app's own recycle bin: <Downloads>\Albatross\.Recycle bin (one per space, spaces.js). What lands here isn't listed anywhere
// else: not in PC files, not for the AI, not on the Monitor page, not on the website. From the bin it can be put back where it was,
// or deleted for good (that goes to the Windows Recycle Bin, so even then it can still be fetched back from Windows).
//
// What comes here:
//   - what the user deletes in the PC files window
//   - pictures from deleted chats: a picture in a Pictures folder that no chat of that space holds any more (compared by its bytes,
//     or named in a chat as "Pictures/<name>") is moved here. Checked a minute after the host starts, every 6 hours, and soon after a chat is deleted; a picture
//     younger than an hour is left alone (its chat may not be saved yet).
// index.json in the bin remembers, for each item, where it came from and when.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const spaces = require("./spaces");

const NAME = ".Recycle bin";
const IMG = /\.(png|jpe?g|webp|gif|bmp)$/i;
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
// delete for good: to the Windows Recycle Bin (toWindows comes from agent.js)
async function remove(space, id, toWindows) {
  const { idx, e, full } = itemPath(space, id);
  // under its own name, so the Windows Recycle Bin shows what it was
  const named = path.join(binDir(space), "_" + id); fs.mkdirSync(named); const target = path.join(named, e.name); fs.renameSync(full, target);
  try { await toWindows(target); } finally { try { fs.rmdirSync(named); } catch {} }
  delete idx[id]; writeIdx(space, idx);
  return { deleted: e.name };
}
async function empty(space, toWindows) { let n = 0; for (const it of list(space)) { try { await remove(space, it.id, toWindows); n++; } catch {} } return { deleted: n }; }

// ---------- pictures from deleted chats ----------
// A chat keeps its pictures inside itself (as base64), so a picture file belongs to a chat when the chat holds the same bytes.
// Fingerprints: sha1 of the base64 text. Chats are only read again when they changed.
const chatPrints = new Map();          // chat file -> { mt, prints:Set, names:Set }
const filePrints = new Map();          // picture file -> { mt, print }
const sha = (s) => crypto.createHash("sha1").update(s).digest("hex");
function printsOf(chatFile) {
  const mt = fs.statSync(chatFile).mtimeMs, hit = chatPrints.get(chatFile);
  if (hit && hit.mt === mt) return hit;
  const prints = new Set(), names = new Set(), text = fs.readFileSync(chatFile, "utf8");
  for (const m of text.matchAll(/Pictures\/([^"\\/\]\s)]+\.(?:png|jpe?g|webp|gif|bmp))/gi)) names.add(m[1].toLowerCase());
  const walk = (v) => {
    if (typeof v === "string") { if (v.length > 2000) prints.add(sha(v.replace(/^data:[^,]*,/, ""))); }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  try { walk(JSON.parse(text)); } catch {}
  const r = { mt, prints, names }; chatPrints.set(chatFile, r); return r;
}
// the spaces whose chats are kept on this PC: the owner's, and each signed-in account's (guests' chats aren't, so their pictures stay)
function spacesWithChats(chatsRoot) {
  const out = [{ space: "", chats: chatsRoot }];
  try { for (const uid of fs.readdirSync(path.join(spaces.BASE, "Accounts"))) { const c = path.join(chatsRoot, "accounts", uid); if (fs.existsSync(c)) out.push({ space: spaces.spaceOf(uid), chats: c }); } } catch {}
  return out;
}
// minAge: a picture that was just made may not be in its chat yet (the chat is saved after it arrives)
function sweep(chatsRoot, { minAge = 3600e3 } = {}) {
  let moved = 0;
  for (const { space, chats } of spacesWithChats(chatsRoot)) {
    const pics = path.join(spaces.baseOf(space), "Pictures");
    let files; try { files = fs.readdirSync(pics).filter((n) => IMG.test(n)); } catch { continue; }
    if (!files.length) continue;
    let chatFiles; try { chatFiles = fs.readdirSync(chats).filter((f) => f.endsWith(".json") && f !== "deleted.json").map((f) => path.join(chats, f)); } catch { continue; }
    const prints = new Set(), names = new Set();
    try { for (const f of chatFiles) { const r = printsOf(f); r.prints.forEach((p) => prints.add(p)); r.names.forEach((n) => names.add(n)); } } catch { continue; }     // a chat that can't be read: better leave everything
    for (const n of files) {
      const full = path.join(pics, n);
      try {
        const st = fs.statSync(full); if (!st.isFile() || Date.now() - st.mtimeMs < minAge) continue;
        if (names.has(n.toLowerCase())) continue;
        let fp = filePrints.get(full); if (!fp || fp.mt !== st.mtimeMs) { fp = { mt: st.mtimeMs, print: sha(fs.readFileSync(full).toString("base64")) }; filePrints.set(full, fp); }
        if (prints.has(fp.print)) continue;
        put(space, full, "pictures:" + n, "chat deleted"); filePrints.delete(full); moved++;
      } catch {}
    }
  }
  return moved;
}
// soon after a chat is deleted (a few deletions in a row are checked once), at start and every 6 hours
let soon = null;
function sweepSoon(chatsRoot, note, wait = 20000) {
  clearTimeout(soon);
  soon = setTimeout(() => { try { const n = sweep(chatsRoot); if (n && note) note(`Recycle bin: ${n} picture${n === 1 ? "" : "s"} from deleted chats moved in`); } catch {} }, wait);
  if (soon.unref) soon.unref();
}

module.exports = { NAME, put, list, restore, read, remove, empty, sweep, sweepSoon };
