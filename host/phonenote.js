// Messages from this PC to the Moonbase app on the phone, also while the app is closed (PcNotes.kt fetches them).
// They wait in the server's mailbox (server.js /box), encrypted here with a key made from this PC's secret link (shortcuts.js), like
// Gluco's readings: the server only holds data it can't read. The phone looks about every 15 minutes, shows each message once and
// says so through the link (/hook/…/seen/<id>); until then the message is put back regularly, because the server forgets on a restart.
// POST /pc/phonenote {title, text} sends, {action: "clear"} takes back what is waiting, GET lists the last ones and whether they arrived.
const crypto = require("crypto"), fs = require("fs"), path = require("path");
const FILE = path.join(process.env.ALBATROSS_DATA || __dirname, "phone-notes.json");
const KEEP = 2 * 24 * 3600e3, AGAIN = 5 * 60e3;
let link = () => "", note = () => {}, list = [], timer = null, lastError = "";

const sha = (t) => crypto.createHash("sha256").update(t).digest();
const clean = (v, n) => String(v || "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, n);
const boxName = (l) => sha("albatross-notes-id:" + l).toString("hex").slice(0, 40);
function seal(l, plain) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", sha("albatross-notes-key:" + l), iv);
  const out = Buffer.concat([c.update(plain, "utf8"), c.final(), c.getAuthTag()]);
  return iv.toString("base64") + "." + out.toString("base64");
}
function save() { try { fs.writeFileSync(FILE, JSON.stringify(list)); } catch {} }
const waiting = () => list.filter((n) => !n.seen && Date.now() - n.at < KEEP);

// puts what is waiting (or an empty list) into the mailbox
async function post() {
  const l = link(); if (!l || !l.includes("/hook/")) throw new Error("This PC has no link yet: open Shortcuts in Moonbase once");
  const body = JSON.stringify({ data: seal(l, JSON.stringify({ notes: waiting().map(({ id, title, text, at }) => ({ id, title, text, at })) })) });
  const r = await fetch(l.slice(0, l.indexOf("/hook/")) + "/box/" + boxName(l), { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error("The server didn't take the message (" + r.status + ")");
}
async function push() {
  try { await post(); lastError = ""; } catch (e) { lastError = e.message; }
  clearTimeout(timer); timer = null;
  if (waiting().length) { timer = setTimeout(push, lastError ? 60e3 : AGAIN); timer.unref?.(); }
  return !lastError;
}
function start(d) {
  link = d.link || link; note = d.note || note;
  try { const j = JSON.parse(fs.readFileSync(FILE, "utf8")); if (Array.isArray(j)) list = j.filter((n) => n && typeof n.id === "string" && Date.now() - n.at < KEEP); } catch {}
  if (waiting().length) push();
}
const view = () => ({ notes: list.map((n) => ({ ...n })), error: lastError });
async function handle(method, body) {
  if (method === "GET") return [200, view()];
  if (method !== "POST") return [405, { error: "GET or POST" }];
  let j; try { j = JSON.parse(body || "{}"); } catch { return [400, { error: "Invalid request." }]; }
  if (!j || typeof j !== "object") return [400, { error: "Invalid request." }];
  if (j.action === "clear") { list = list.filter((n) => n.seen); save(); await push(); return [200, view()]; }
  const text = clean(j.text, 500); if (!text) return [400, { error: "The message has no text." }];
  const n = { id: crypto.randomBytes(8).toString("hex"), title: clean(j.title, 80) || "Your PC", text, at: Date.now(), seen: 0 };
  list = [...list, n].slice(-20); save();
  const ok = await push();
  note("Message for the phone: " + n.title);
  return [200, { id: n.id, ok, ...view() }];
}
// the phone showed it
function seen(id) {
  const n = list.find((x) => x.id === id); if (!n) return [200, { ok: true }];
  if (!n.seen) { n.seen = Date.now(); save(); push(); note("The phone showed the message: " + n.title); }
  return [200, { ok: true }];
}
module.exports = { start, handle, seen };
