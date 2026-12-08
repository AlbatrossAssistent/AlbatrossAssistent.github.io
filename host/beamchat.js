// One roster per host and one private conversation per pair of signed-in accounts.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");

function openBeam(root) {
  const roster = path.join(root, "people.json");
  function read(file, empty) {
    try { return JSON.parse(fs.readFileSync(file, "utf8")); }
    catch (e) { if (e.code === "ENOENT") return empty; throw e; }
  }
  function write(file, value) {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(file + ".tmp", JSON.stringify(value));
    fs.renameSync(file + ".tmp", file);
  }
  const threadFile = (a, b) => path.join(root, crypto.createHash("sha256").update(JSON.stringify([a, b].sort())).digest("hex") + ".json");
  const thread = (a, b) => read(threadFile(a, b), { messages: [], seen: {} });
  return function handle(method, uid, body) {
    if (method !== "POST") return [405, { error: "Use POST" }];
    if (!uid) return [401, { error: "Sign in to chat with users of this PC." }];
    const j = JSON.parse(body || "{}"), now = Date.now();
    const people = read(roster, []);
    let self = people.find(p => p.id === uid);
    const name = String(j.name || "").trim().slice(0, 40) || "User " + uid.slice(0, 6);
    if (!self || self.name !== name || now - self.last >= 60000) {
      if (!self) { self = { id: uid }; people.push(self); }
      Object.assign(self, { name, last: now }); write(roster, people);
    }
    if (j.action === "list") {
      const users = people.filter(p => p.id !== uid).map(p => {
        const t = thread(uid, p.id);
        const seen = t.messages.findIndex(m => m.id === t.seen['u:' + uid] && m.from === p.id);
        return { ...p, unread: t.messages.slice(seen + 1).filter(m => m.from === p.id).length,
          updated: t.messages.at(-1)?.at || 0 };
      });
      return [200, { users }];
    }
    if (j.to === uid || !people.some(p => p.id === j.to)) return [404, { error: "Choose another user of this PC." }];
    const t = thread(uid, j.to);
    if (j.action === "send") {
      if (!/^[\w-]{8,64}$/.test(j.id || "") || typeof j.text !== "string" || !j.text.trim() || j.text.length > 2000)
        return [400, { error: "Enter a message of up to 2,000 characters." }];
      if (!t.messages.some(m => m.from === uid && m.id === j.id)) {
        t.messages.push({ id: j.id, from: uid, text: j.text.trim(), at: now });
        t.messages = t.messages.slice(-300);
        write(threadFile(uid, j.to), t);
      }
    } else if (j.action === "thread") {
      const last = t.messages.filter(m => m.from === j.to).at(-1);
      if (last && t.seen['u:' + uid] !== last.id) { t.seen['u:' + uid] = last.id; write(threadFile(uid, j.to), t); }
    } else return [400, { error: "Unknown chat action." }];
    return [200, { messages: t.messages }];
  };
}
const root = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Albatross", "Beam");
module.exports = { openBeam, handle: openBeam(root) };
