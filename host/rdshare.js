// Remote desktop's bottom tab: the clipboard and files between the device you watch from and this PC.
// Only devices with the PC's code get here (guests never reach /pc/, see host.js).
//
//   POST /pc/rdclip  {}                        -> { text }               this PC's clipboard (text)
//   POST /pc/rdclip  { set: "text" }           -> { ok }                 this PC's clipboard becomes that text
//   POST /pc/rdput   { id?, name, size, offset, data } -> { id, got, done, name }
//                                              a file from the device, in pieces (base64, up to 4 MB), into Downloads; when it is
//                                              complete Explorer shows it, so it appears on the screen you are watching
//   POST /pc/rdlist  {}                        -> { files: [{ where, name, size, time }] }   the newest files in Downloads and on the Desktop
//   POST /pc/rdget   { where, name, offset }   -> { size, data }         one of those files, in pieces of 2 MB

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFile } = require("child_process");

const ROOTS = { downloads: path.join(os.homedir(), "Downloads"), desktop: path.join(os.homedir(), "Desktop") };
const MAX_FILE = 2 * 1024 ** 3, MAX_IN = 4 * 1024 * 1024, MAX_OUT = 2 * 1024 * 1024, MAX_CLIP = 1024 * 1024;
const puts = new Map();      // id -> { full, size, got, time }

// PowerShell in the signed-in user's session (the host runs there): text goes as base64, so no character gets lost on the way
function ps(script, input) {
  return new Promise((ok, bad) => {
    const child = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-Command", script],
      { windowsHide: true, timeout: 10000, maxBuffer: 8 * MAX_CLIP }, (err, out) => err ? bad(new Error("The PC's clipboard couldn't be reached.")) : ok(String(out).trim()));
    if (input != null) child.stdin.end(input); else child.stdin.end();
  });
}
async function clip(j) {
  if (process.platform !== "win32") return [501, { error: "The clipboard is only set up for Windows." }];
  if (typeof j.set === "string") {
    if (j.set.length > MAX_CLIP) return [400, { error: "That is too much text for the clipboard (1 MB)." }];
    await ps("$b = [Console]::In.ReadToEnd().Trim(); Set-Clipboard -Value ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b)))", Buffer.from(j.set, "utf8").toString("base64"));
    return [200, { ok: true }];
  }
  const b = await ps("$t = Get-Clipboard -Raw; if ($t) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($t)) }");
  const text = b ? Buffer.from(b, "base64").toString("utf8") : "";
  return [200, { text: text.slice(0, MAX_CLIP) }];
}

function safeName(n) {
  let s = path.basename(String(n || "file")).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/^\.+/, "").replace(/[. ]+$/, "").slice(0, 180) || "file";
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)) s = "file_" + s;
  return s;
}
function put(j, reveal) {
  for (const [id, u] of puts) if (Date.now() - u.time > 3600e3) { puts.delete(id); try { fs.unlinkSync(u.full); } catch {} }
  const off = Number(j.offset) || 0, data = Buffer.from(String(j.data || ""), "base64");
  let u = typeof j.id === "string" ? puts.get(j.id) : null;
  if (!u) {
    if (off !== 0) return [409, { error: "The upload stopped. Send the file again." }];
    const size = Math.floor(Number(j.size));
    if (!(size >= 0) || size > MAX_FILE) return [400, { error: "Files can be up to 2 GB." }];
    fs.mkdirSync(ROOTS.downloads, { recursive: true });
    const name = safeName(j.name), ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
    let full = path.join(ROOTS.downloads, name); for (let i = 2; fs.existsSync(full); i++) full = path.join(ROOTS.downloads, `${stem} (${i})${ext}`);
    fs.writeFileSync(full, "");
    u = { id: crypto.randomUUID(), full, size, got: 0, time: Date.now() }; puts.set(u.id, u);
  }
  if (off !== u.got) return [200, { id: u.id, got: u.got }];
  if (data.length > MAX_IN || u.got + data.length > u.size) { puts.delete(u.id); try { fs.unlinkSync(u.full); } catch {} return [400, { error: "The file changed while it was being sent. Send it again." }]; }
  if (data.length) fs.appendFileSync(u.full, data);
  u.got += data.length; u.time = Date.now();
  const done = u.got === u.size;
  if (done) { puts.delete(u.id); if (reveal) try { reveal(u.full); } catch {} }
  return [200, { id: u.id, got: u.got, done, name: path.basename(u.full) }];
}

function list() {
  const files = [];
  for (const [where, dir] of Object.entries(ROOTS)) {
    let names = []; try { names = fs.readdirSync(dir); } catch {}
    for (const name of names) {
      if (/^desktop\.ini$/i.test(name) || name.startsWith(".")) continue;
      try { const st = fs.statSync(path.join(dir, name)); if (st.isFile()) files.push({ where, name, size: st.size, time: st.mtimeMs }); } catch {}
    }
  }
  return [200, { files: files.sort((a, b) => b.time - a.time).slice(0, 40) }];
}
function get(j) {
  const dir = ROOTS[j.where], name = String(j.name || "");
  if (!dir || !name || name !== path.basename(name) || name.startsWith(".")) return [400, { error: "That file can't be sent." }];
  const full = path.join(dir, name);
  let st; try { st = fs.statSync(full); } catch { return [404, { error: "That file isn't there anymore." }]; }
  if (!st.isFile() || st.size > MAX_FILE) return [400, { error: "That file can't be sent (files up to 2 GB)." }];
  const offset = Math.max(0, Number(j.offset) || 0), len = Math.min(MAX_OUT, Math.max(0, st.size - offset));
  const buf = Buffer.alloc(len);
  if (len) { const fd = fs.openSync(full, "r"); try { fs.readSync(fd, buf, 0, len, offset); } finally { fs.closeSync(fd); } }
  return [200, { size: st.size, data: buf.toString("base64") }];
}

async function handle(method, p, body, { reveal } = {}) {
  if (method !== "POST") return [405, { error: "Use POST" }];
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  if (p === "/pc/rdclip") return clip(j);
  if (p === "/pc/rdput") return put(j, reveal);
  if (p === "/pc/rdlist") return list();
  if (p === "/pc/rdget") return get(j);
  return [404, { error: "Unknown request" }];
}
module.exports = { handle };
