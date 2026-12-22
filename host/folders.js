"use strict";
// Where Windows really keeps Downloads, Pictures and Videos. They can be moved to another drive (folder Properties → Location), and
// then C:\Users\<name>\Downloads is only a leftover: files saved there fill up C: and aren't where the person looks for them.
const fs = require("fs"), path = require("path"), os = require("os");
const { execFileSync } = require("child_process");

const KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders";
const NAMES = { "{374DE290-123F-4565-9164-39C4925E467B}": "Downloads", "My Pictures": "Pictures", "My Video": "Videos" };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// "reg query" output -> { Downloads: "E:\\Downloads", ... }, with %USERPROFILE% and the like filled in
function parse(text, env = process.env) {
  const out = {}, vars = {};
  for (const k of Object.keys(env)) vars[k.toLowerCase()] = env[k];
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s+(.+?)\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/.exec(line);
    if (m && NAMES[m[1]]) out[NAMES[m[1]]] = m[2].replace(/%([^%]+)%/g, (all, v) => vars[v.toLowerCase()] ?? all);
  }
  return out;
}
let known = null;
function read() {
  if (known) return known;
  known = {};
  if (process.platform === "win32") {
    try {
      const reg = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe");
      known = parse(execFileSync(reg, ["query", KEY], { windowsHide: true, timeout: 5000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
    } catch {}
  }
  return known;
}
// The folder Windows uses. When it isn't there (a drive that is unplugged), the one in the user's own folder.
function real(name) {
  const p = read()[name];
  return p && path.isAbsolute(p) && isDir(p) ? path.resolve(p) : path.join(os.homedir(), name);
}
function hasFiles(dir) {
  let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
  return list.some((e) => !e.isDirectory()) || list.some((e) => e.isDirectory() && hasFiles(path.join(dir, e.name)));
}
// Albatross's own folder. Older versions always used the one in the user's folder: while it still holds files it stays in use, so
// nothing disappears from the app. Once those files are moved, new ones go where Windows keeps downloads.
function pick(old, now) { return old.toLowerCase() !== now.toLowerCase() && hasFiles(old) ? old : now; }
let mine = "";
const albatross = () => process.env.ALBATROSS_FILES || (mine = mine || pick(path.join(os.homedir(), "Downloads", "Albatross"), path.join(real("Downloads"), "Albatross")));

module.exports = { downloads: () => real("Downloads"), pictures: () => real("Pictures"), videos: () => real("Videos"), albatross, _parse: parse, _pick: pick };
