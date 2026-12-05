// Notices by e-mail: when a device connects to this PC for the first time (with the admin code, or as a guest), a short message
// goes out from your own mail account (the one on the Mail page) to the address you chose (yours by default). Settings in
// notify.json; guests' devices are remembered in notify-guests.json (they aren't in the owner's device list).
const fs = require("fs"), path = require("path");
const DIR = process.env.ALBATROSS_DATA || __dirname;
const FILE = path.join(DIR, "notify.json"), GUESTS = path.join(DIR, "notify-guests.json");
const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
let cfg = { on: false, to: "", guests: true }, guests = new Set(), note = () => {}, mail = null, name = "your PC";
try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(FILE, "utf8")) }; } catch {}
try { guests = new Set(JSON.parse(fs.readFileSync(GUESTS, "utf8"))); } catch {}
const okMail = (a) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(a || ""));
function start(d) { note = d.note || note; mail = d.mail; name = d.name || name; }
const when = () => new Date().toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
async function send(subject, text) {
  if (!cfg.on || !mail) return;
  const to = okMail(cfg.to) ? cfg.to : mail.mainAddress();
  if (!to) return note("New-device e-mail: no mail account set up (the Mail page)", "error");
  try { await mail.sendMain({ to, subject, text }); note(`E-mail sent to ${to}: ${subject}`); }
  catch (e) { note("New-device e-mail couldn't be sent: " + e.message, "error"); }
}
// a new device with the admin code (drops.see said it's new)
function newDevice(d) {
  send(`Albatross: a new device connected to ${name}`, `A device connected to ${name} for the first time with the admin code (full access):\n\n  ${d.name} (${d.kind})\n  ${when()}\n\nIf that wasn't you, make a new admin code: Settings → Connection on the website, or the control center on the PC.\n\n— Albatross`);
}
// a guest's device: told once per device
function guest(dev) {
  if (!dev || typeof dev.id !== "string" || !ID_RE.test(dev.id) || guests.has(dev.id)) return;
  guests.add(dev.id); try { fs.writeFileSync(GUESTS, JSON.stringify([...guests].slice(-2000))); } catch {}
  if (!cfg.guests) return;
  const n = String(dev.name || "Device").replace(/[\u0000-\u001f<>]/g, "").slice(0, 40);
  send(`Albatross: a new guest on ${name}`, `Someone connected to ${name} as a guest for the first time:\n\n  ${n}\n  ${when()}\n\nGuests can chat and make pictures, nothing on the PC itself. Guest mode can be switched off or given a new code in Settings → Connection.\n\n— Albatross`);
}
function get() { return { ...cfg, defaultTo: mail ? mail.mainAddress() : "", mailReady: !!(mail && mail.mainAddress()) }; }
function set(j) {
  cfg = { on: !!j.on, to: okMail(j.to) ? String(j.to).trim() : "", guests: j.guests !== false };
  try { fs.writeFileSync(FILE, JSON.stringify(cfg, null, 2)); } catch {}
  return get();
}
async function test() { if (!mail || !mail.mainAddress()) throw new Error("Set up a mail account on the Mail page first"); const was = cfg.on; cfg.on = true; await send(`Albatross: test message from ${name}`, "This is how Albatross tells you when a new device connects.\n\n— Albatross"); cfg.on = was; return get(); }
module.exports = { start, newDevice, guest, get, set, test };
