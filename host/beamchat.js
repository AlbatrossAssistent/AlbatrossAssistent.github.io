// The PC verifies the account before calling this handler. Conversation and file paths use
// both participants, and attachments also use the sender so identical message IDs stay separate.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");

const MAX_FILE = 25 * 1024 * 1024, CHUNK = 48 * 1024;
const validId = id => typeof id === "string" && /^[\w-]{8,64}$/.test(id);
const hash = parts => crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
function fileInfo(file) {
  if (!file || typeof file.name !== "string" || !file.name.trim() || !Number.isSafeInteger(file.size) || file.size < 0 || file.size > MAX_FILE) return null;
  return { name: file.name.trim().slice(0, 180), size: file.size };
}
function openBeam(root) {
  const roster = path.join(root, "people.json"), files = path.join(root, "files");
  let nextSweep = 0;
  function read(file, empty) {
    try { return JSON.parse(fs.readFileSync(file, "utf8")); }
    catch (e) { if (e.code === "ENOENT") return empty; throw e; }
  }
  function write(file, value) {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(file + ".tmp", JSON.stringify(value));
    fs.renameSync(file + ".tmp", file);
  }
  const threadFile = (a, b) => path.join(root, hash([a, b].sort()) + ".json");
  const thread = (a, b) => read(threadFile(a, b), { messages: [], seen: {} });
  const attachment = (author, recipient, id) => path.join(files, hash([author, recipient, id]));
  const sizeOf = file => fs.statSync(file, { throwIfNoEntry: false })?.size || 0;
  function cleanUploads(now) {
    if (now < nextSweep) return;
    fs.mkdirSync(files, { recursive: true });
    for (const f of fs.readdirSync(files)) {
      if (f.endsWith(".part") && now - fs.statSync(path.join(files, f)).mtimeMs > 86400000) fs.unlinkSync(path.join(files, f));
    }
    nextSweep = now + 3600000;
  }
  // Old hosts recorded a high-water mark for each reader. Keep it when upgrading.
  function mark(t, reader, sender, id, prop, now) {
    const end = t.messages.findIndex(m => m.from === sender && m.id === id);
    let changed = false;
    for (const m of t.messages.slice(0, end + 1)) {
      if (m.from === sender && !m[prop]) { m[prop] = now; changed = true; }
    }
    if (prop === "readAt" && end >= 0) {
      const key = "u:" + reader;
      const previous = t.messages.findIndex(m => m.from === sender && m.id === t.seen[key]);
      if (end > previous) { t.seen[key] = id; changed = true; }
    }
    return changed;
  }
  return function handle(method, uid, body) {
    if (method !== "POST") return [405, { error: "Use POST" }];
    if (!uid) return [401, { error: "Sign in to chat with users of this PC." }];
    const j = JSON.parse(body || "{}"), now = Date.now(), people = read(roster, []);
    let self = people.find(p => p.id === uid);
    const name = String(j.name || "").trim().slice(0, 40) || "User " + uid.slice(0, 6);
    if (!self || self.name !== name || now - self.last >= 60000) {
      if (!self) { self = { id: uid }; people.push(self); }
      Object.assign(self, { name, last: now }); write(roster, people);
    }
    if (j.action === "list") {
      const users = people.filter(p => p.id !== uid).map(p => {
        const t = thread(uid, p.id), incoming = t.messages.filter(m => m.from === p.id);
        const migrated = mark(t, uid, p.id, t.seen["u:" + uid], "readAt", now);
        if (mark(t, uid, p.id, incoming.at(-1)?.id, "deliveredAt", now) || migrated) write(threadFile(uid, p.id), t);
        const last = t.messages.filter(m => !m.hiddenFrom?.includes(uid)).at(-1);
        return { ...p, unread: incoming.filter(m => !m.deleted && !m.readAt && !m.hiddenFrom?.includes(uid)).length, updated: last?.at || 0,
          preview: last ? (last.deleted ? "Message deleted" : last.text || last.file?.name || "").slice(0, 100) : "" };
      });
      return [200, { users, features: ["files", "receipts", "delete"] }];
    }
    if (j.to === uid || !people.some(p => p.id === j.to)) return [404, { error: "Choose another user of this PC." }];
    const t = thread(uid, j.to), mine = t.messages.find(m => m.from === uid && m.id === j.id);
    const incoming = t.messages.filter(m => m.from === j.to);
    if (j.action === "thread" || j.action === "read") {
      let changed = mark(t, uid, j.to, t.seen["u:" + uid], "readAt", now);
      const last = incoming.at(-1)?.id;
      if (mark(t, uid, j.to, last, "deliveredAt", now)) changed = true;
      if (j.action === "read" || j.markRead !== false) {
        if (mark(t, uid, j.to, j.action === "read" ? j.id : last, "readAt", now)) changed = true;
      }
      if (changed) write(threadFile(uid, j.to), t);
    } else {
      if (!validId(j.id)) return [400, { error: "Invalid message ID." }];
      const disk = attachment(uid, j.to, j.id);
      if (j.action === "upload") {
        const file = fileInfo(j.file);
        if (!file || !Number.isSafeInteger(j.offset) || j.offset < 0 || typeof j.data !== "string" || j.data.length > CHUNK * 4 / 3)
          return [400, { error: "Invalid file or chunk. The file limit is 25 MB." }];
        if (mine) return mine.file && !mine.deleted ? [200, { offset: mine.file.size }] : [409, { error: "This message already exists." }];
        cleanUploads(now);
        const bytes = Buffer.from(j.data, "base64"), part = disk + ".part", at = sizeOf(part);
        if (j.offset !== at) return [200, { offset: at }];
        if (bytes.length + at > file.size || (!bytes.length && file.size !== 0)) return [400, { error: "Unexpected chunk size." }];
        fs.appendFileSync(part, bytes);
        return [200, { offset: at + bytes.length }];
      }
      if (j.action === "download") {
        const m = t.messages.find(m => m.id === j.id && m.from === j.author && m.file && !m.deleted && !m.hiddenFrom?.includes(uid));
        if (!m || !Number.isSafeInteger(j.offset) || j.offset < 0 || j.offset > m.file.size) return [404, { error: "File unavailable." }];
        const buffer = Buffer.alloc(Math.min(CHUNK, m.file.size - j.offset));
        const fd = fs.openSync(attachment(m.from, m.from === uid ? j.to : uid, m.id) + ".bin", "r");
        try {
          const n = fs.readSync(fd, buffer, 0, buffer.length, j.offset);
          if (n !== buffer.length) return [409, { error: "The stored file is incomplete." }];
        } finally { fs.closeSync(fd); }
        return [200, { data: buffer.toString("base64") }];
      }
      if (j.action === "hide") {
        const m = t.messages.find(m => m.id === j.id && m.from === j.author);
        if (!m) return [404, { error: "Message unavailable." }];
        if (!m.hiddenFrom?.includes(uid)) { (m.hiddenFrom ||= []).push(uid); write(threadFile(uid, j.to), t); }
      } else if (j.action === "delete") {
        if (!mine) return [404, { error: "You can only delete your own messages." }];
        mine.deleted = true; mine.text = ""; delete mine.file;
        write(threadFile(uid, j.to), t);
        fs.rmSync(disk + ".bin", { force: true });
      } else if (j.action === "send") {
        const file = fileInfo(j.file);
        if (typeof j.text !== "string" || j.text.length > 2000 || (!file && !j.text.trim()) || (j.file && !file))
          return [400, { error: "Enter a message or attach a file up to 25 MB." }];
        if (!mine) {
          if (file) {
            if (fs.existsSync(disk + ".part") && sizeOf(disk + ".part") === file.size) fs.renameSync(disk + ".part", disk + ".bin");
            if (!fs.existsSync(disk + ".bin") || sizeOf(disk + ".bin") !== file.size) return [409, { error: "Finish uploading the file first." }];
          }
          t.messages.push({ id: j.id, from: uid, text: j.text.trim(), at: now, ...(file && { file }) });
          const expired = t.messages.splice(0, Math.max(0, t.messages.length - 300));
          write(threadFile(uid, j.to), t);
          for (const m of expired) if (m.file) fs.rmSync(attachment(m.from, m.from === uid ? j.to : uid, m.id) + ".bin", { force: true });
        }
      } else return [400, { error: "Unknown chat action." }];
    }
    return [200, { messages: t.messages.filter(m => !m.hiddenFrom?.includes(uid)).map(({ hiddenFrom, ...message }) => message) }];
  };
}
const root = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Albatross", "Beam");
module.exports = { openBeam, handle: openBeam(root) };
