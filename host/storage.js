"use strict";
// Settings → Storage: where Moonbase keeps things on this PC, with sizes, so you can find, back up, clean or move them.
//   GET  /pc/storage           { places: [{ id, group, title, what, path, real?, exists, bytes, files, more, clean: [...], movable }],
//                                disk, low, move, at }
//   POST /pc/storage/open      { id }                 opens that folder in Explorer
//   POST /pc/storage/clean     { id, task, dry }      a clean-up job of that place: dry counts what would go, else it goes
//   GET  /pc/storage/drives                           the drives a big folder can move to, with their free space
//   POST /pc/storage/move      { id, drive }          moves Ollama's models or ComfyUI to that drive (a job: see move in GET)
//   GET  /pc/storage/backups                          the backups in Downloads\Albatross\Backups
//   POST /pc/storage/backup    { device }             one .zip with the chats, vaults, your tools and the device's settings
//   POST /pc/storage/restore   { name, device }       puts a backup's things back, never deleting or overwriting newer ones
// Only places and jobs from the lists here: a page never sends a path. Guests never get here (/pc/ is closed to them).
// Sizes are counted in the background (a ComfyUI folder has tens of thousands of files) and kept for ten minutes; until
// they are ready a place has bytes: null, and the page asks again.
const fs = require("fs"), path = require("path"), os = require("os");
const { spawn, execFile } = require("child_process");

const HOME = os.homedir();
const LOCAL = process.env.LOCALAPPDATA || path.join(HOME, "AppData", "Local");
const ALB = path.join(LOCAL, "Albatross");
const DATA = process.env.ALBATROSS_DATA || __dirname;
const FILES = path.resolve(process.env.ALBATROSS_FILES || path.join(HOME, "Downloads", "Albatross"));
const BACKUPS = path.join(FILES, "Backups");
const DAY = 86400e3;
const from = (mod, key, fallback) => { try { return require(mod)[key] || fallback; } catch { return fallback; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const subdirs = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(p, e.name)); } catch { return []; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WIN = process.platform === "win32";
const SYS = (exe) => (WIN ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", exe) : exe);

function ollamaModels() {
  const here = path.join(path.dirname(path.dirname(__dirname)), "Ollama", "models");   // <Moonbase folder>\Ollama\models, see background.js
  if (process.env.OLLAMA_MODELS && fs.existsSync(process.env.OLLAMA_MODELS)) return process.env.OLLAMA_MODELS;
  return fs.existsSync(here) ? here : path.join(HOME, ".ollama", "models");
}
const chatsRoot = () => from("./chats", "ROOT", path.join(ALB, "Chats"));
const vaultsRoot = () => from("./vault", "ROOT", path.join(DATA, "vaults"));
const toolsRoot = () => process.env.ALBATROSS_TOOLS || path.join(DATA, "my-tools");

// [id, group, title, what it holds, path, flat]. flat: only the files right in it count (its folders are on this list themselves)
function places() {
  return [
    ["chats", "Your things", "Chats", "Every chat kept on the PC, one file each, per account. Your devices sync with these.", chatsRoot()],
    ["vaults", "Your things", "Vaults", "The vault files (.mbvault). Encrypted: only Moonbase and the vault password open them.", vaultsRoot()],
    ["files", "Your things", "Files and pictures", "Files sent to the PC, pictures it made (Pictures), code projects (Code), backups (Backups) and the browser's downloads.", FILES],
    ["songs", "Your things", "Songs", "Songs made with the song model.", process.env.ALB_SONG_DIR || path.join(ALB, "songs")],
    ["beam", "Your things", "Beam", "Beam chats and the files sent with them.", path.join(ALB, "Beam")],
    ["docs", "Your things", "Documents index", "What the AI has read from the folders you picked under Documents. Your files themselves stay where they are.", process.env.ALB_DOCS_DIR || path.join(ALB, "docs")],
    ["tools", "Your things", "My tools", "Tools you made for the AI, scripts and mcp.json.", toolsRoot()],
    ["ollama", "Models and add-ons", "Chat models (Ollama)", "The AI models you downloaded. Usually the biggest folder.", ollamaModels()],
    ["comfy", "Models and add-ons", "Picture engine (ComfyUI)", "ComfyUI with its picture, 3D and song models.", from("./comfy", "COMFY_DIR", "")],
    ["kokoro", "Models and add-ons", "Natural voice (Kokoro)", "The Kokoro voice add-on.", process.env.ALB_KOKORO_DIR || path.join(ALB, "kokoro")],
    ["qwentts", "Models and add-ons", "Designed voice (Qwen3-TTS)", "The Qwen3-TTS voice add-on.", process.env.ALB_QWENTTS_DIR || path.join(ALB, "qwentts")],
    ["clone", "Models and add-ons", "Your own voice (Chatterbox)", "The Chatterbox add-on and the voices you recorded.", process.env.ALB_CLONE_DIR || path.join(ALB, "voiceclone")],
    ["searxng", "Models and add-ons", "Web search (SearXNG)", "The SearXNG search add-on.", process.env.ALB_SEARXNG_DIR || path.join(ALB, "searxng")],
    ["soundfonts", "Models and add-ons", "Sound banks", "Instrument sounds for music cards.", process.env.ALB_SF_DIR || path.join(ALB, "soundfonts")],
    ["host", "Settings and logs", "Host data", "The PC's code, guest and Wake-on-LAN settings, and the logs (background.log, comfyui.log, selftest.log).", DATA, true],
    ["app", "Settings and logs", "Moonbase on this PC", "Mail accounts, the paired Chrome extension, picture settings and other small files.", ALB, true],
    ["browser", "Settings and logs", "The AI's browser", "The Chrome profile the AI browses with: its sign-ins and cookies.", process.env.ALBATROSS_BROWSER_PROFILE || path.join(ALB, "Browser")],
  ].filter((p) => p[4]).map(([id, group, title, what, p, flat]) => ({ id, group, title, what, path: path.resolve(p), flat: !!flat }));
}
const placeOf = (id) => places().find((x) => x.id === id);

// size of a folder: walks it without blocking for long. limit: stops after 300k files or 20 s (then "more": the real size is larger)
async function measure(dir, flat, limit = true) {
  const out = { bytes: 0, files: 0, more: false }, until = Date.now() + 20000, stack = [dir];
  let n = 0;
  while (stack.length) {
    const d = stack.pop();
    let list = [];
    try { list = await fs.promises.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of list) {
      const f = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (!flat) stack.push(f); continue; }
      try { out.bytes += (await fs.promises.stat(f)).size; out.files++; } catch {}
      if (++n % 500 === 0) await new Promise((r) => setImmediate(r));
      if (limit && (out.files >= 300000 || Date.now() > until)) { out.more = true; return out; }
    }
  }
  return out;
}

const sizes = new Map();       // path -> { bytes, files, more, at }
let counting = null;
function countAll(list) {
  if (counting) return counting;
  counting = (async () => {
    for (const p of list) {
      const old = sizes.get(p.path);
      if (old && Date.now() - old.at < 10 * 60e3) continue;
      let st = null; try { st = fs.statSync(p.path); } catch {}
      sizes.set(p.path, { ...(st ? (st.isDirectory() ? await measure(p.path, p.flat) : { bytes: st.size, files: 1, more: false }) : { bytes: 0, files: 0, more: false }), at: Date.now() });
    }
  })().finally(() => { counting = null; });
  return counting;
}

const driveOf = (p) => path.parse(path.resolve(p)).root;
function space(root) {
  try { const st = fs.statfsSync(root); return { drive: root, free: st.bavail * st.bsize, total: st.blocks * st.bsize }; } catch { return null; }
}
const disk = () => space(WIN ? driveOf(DATA) : "/");

// ---------- the disk-space warning: every drive Moonbase keeps things on, when it gets full ----------
// low: under 10 GB or 5 % free; full: under 3 GB (downloads, pictures and chats start failing there)
function lowDisk() {
  const roots = new Set();
  for (const p of places()) { let r = p.path; try { r = fs.realpathSync(p.path); } catch {} roots.add(WIN ? driveOf(r) : "/"); }
  const out = [];
  for (const r of roots) {
    const s = space(r);
    if (s && s.total > 0 && (s.free < 10 * 2 ** 30 || s.free / s.total < 0.05)) out.push({ ...s, full: s.free < 3 * 2 ** 30 });
  }
  return out;
}

// ---------- clean-up: fixed jobs per place. Your own things go to the Recycle Bin, caches and leftovers are deleted ----------
function pictureDirs() {          // every Pictures folder of the Files place: the owner's, each account's and each guest's (spaces.js)
  const bases = [FILES, path.join(FILES, "Guests"), ...subdirs(path.join(FILES, "Accounts")), ...subdirs(path.join(FILES, "Guests"))];
  return bases.map((b) => path.join(b, "Pictures")).filter(isDir);
}
function comfyDir(...p) { const c = from("./comfy", "COMFY_DIR", ""); return c ? path.join(c, "ComfyUI", ...p) : ""; }
function browserCaches() {
  const b = process.env.ALBATROSS_BROWSER_PROFILE || path.join(ALB, "Browser");
  const profiles = [path.join(b, "Default"), ...subdirs(b).filter((d) => /^Profile \d+$/.test(path.basename(d)))];
  return [...profiles.flatMap((p) => ["Cache", "Code Cache", "GPUCache", path.join("Service Worker", "CacheStorage")].map((c) => path.join(p, c))),
    path.join(b, "ShaderCache"), path.join(b, "GrShaderCache"), path.join(b, "component_crx_cache")].filter(isDir);
}
const CLEAN = {
  files: [{ task: "old-pictures", title: "Pictures older than 30 days", what: "In every Pictures folder (yours, your accounts' and guests'). They go to the Recycle Bin.", dirs: pictureDirs, days: 30, bin: true }],
  comfy: [
    { task: "comfy-temp", title: "ComfyUI's temp files", what: "Previews ComfyUI keeps while it works. Deleted.", dirs: () => [comfyDir("temp")].filter(isDir), days: 0 },
    { task: "comfy-output", title: "ComfyUI's output older than 30 days", what: "Moonbase keeps its own copies under Files; these are leftovers. They go to the Recycle Bin.", dirs: () => [comfyDir("output")].filter(isDir), days: 30, bin: true },
  ],
  host: [{ task: "old-logs", title: "Old logs", what: "Logs that were already set aside (.old). Deleted.", dirs: () => [DATA], flat: true, match: /\.old$/i, days: 0 }],
  app: [{ task: "old-logs-app", title: "Old logs", what: "Logs that were already set aside (.old). Deleted.", dirs: () => [ALB], flat: true, match: /\.old$/i, days: 0 }],
  browser: [{ task: "browser-cache", title: "The browser's cache", what: "Saved copies of web pages: sign-ins and cookies stay. Deleted; files the open browser is using stay.", dirs: browserCaches, days: 0 }],
};
const cleanTasks = (id) => (CLEAN[id] || []).map(({ task, title, what }) => ({ task, title, what }));

async function scan(t, cap = 200000) {
  const out = { files: [], bytes: 0, more: false }, before = t.days ? Date.now() - t.days * DAY : Infinity;
  for (const dir of t.dirs()) {
    const stack = [dir];
    while (stack.length) {
      const d = stack.pop();
      let list = []; try { list = await fs.promises.readdir(d, { withFileTypes: true }); } catch { continue; }
      for (const e of list) {
        const f = path.join(d, e.name);
        if (e.isSymbolicLink()) continue;
        if (e.isDirectory()) { if (!t.flat) stack.push(f); continue; }
        if (t.match && !t.match.test(e.name)) continue;
        let st; try { st = await fs.promises.stat(f); } catch { continue; }
        if (st.mtimeMs >= before) continue;
        out.files.push(f); out.bytes += st.size;
        if (out.files.length % 500 === 0) await new Promise((r) => setImmediate(r));
        if (out.files.length >= cap) { out.more = true; return out; }
      }
    }
  }
  return out;
}
// to the Recycle Bin, a file at a time (Windows' own call, like Explorer's Delete); elsewhere deleted
function toBin(files) {
  if (!WIN) return Promise.all(files.map((f) => fs.promises.rm(f, { force: true }).then(() => 1, () => 0))).then((r) => r.reduce((a, b) => a + b, 0));
  const list = path.join(os.tmpdir(), "moonbase-bin-" + process.pid + "-" + Date.now() + ".txt");
  fs.writeFileSync(list, files.join("\n"), "utf8");
  const ps = "Add-Type -AssemblyName Microsoft.VisualBasic; $n = 0; Get-Content -LiteralPath $env:ALB_LIST -Encoding UTF8 | ForEach-Object { try { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($_, 'OnlyErrorDialogs', 'SendToRecycleBin'); $n++ } catch {} }; $n";
  return new Promise((res) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, timeout: 30 * 60e3, env: { ...process.env, ALB_LIST: list } },
    (_e, out) => { try { fs.rmSync(list, { force: true }); } catch {} res(parseInt(String(out).trim().split(/\s+/).pop(), 10) || 0); }));
}
let cleaning = false;
async function clean(id, task, dry) {
  const t = (CLEAN[id] || []).find((x) => x.task === task);
  if (!t) return [404, { error: "No such clean-up" }];
  if (cleaning && !dry) return [409, { error: "A clean-up is already running" }];
  const found = await scan(t);
  if (dry) return [200, { files: found.files.length, bytes: found.bytes, more: found.more }];
  cleaning = true;
  try {
    let done = 0;
    if (t.bin) done = await toBin(found.files);
    else for (const f of found.files) { try { await fs.promises.rm(f, { force: true }); done++; } catch {} }
    const p = placeOf(id); if (p) sizes.delete(p.path);
    return [200, { files: done, of: found.files.length, bytes: found.bytes, bin: !!t.bin }];
  } finally { cleaning = false; }
}

// ---------- moving a big folder to another drive ----------
// The folder is copied to <drive>:\Moonbase\<name>, checked, and the old place becomes a junction pointing there, so everything that
// knows the old path (Ollama, ComfyUI, the host, older hosts) keeps working without being told. Moving it to the drive it came from
// puts it back as a real folder. The program using it is stopped for the last pass only (the first copy runs while it works).
const MOVABLE = {
  ollama: {
    name: "Ollama models", program: "Ollama",
    async stop() {
      hold.ollama = true;
      for (const im of ["ollama app.exe", "ollama.exe"]) await run(SYS("taskkill.exe"), ["/IM", im, "/T", "/F"]).catch(() => {});
      for (let i = 0; i < 20 && (await up("http://127.0.0.1:11434/api/version")); i++) await sleep(500);
    },
    start() { hold.ollama = false; try { global.albatrossStartOllama && global.albatrossStartOllama(); } catch {} },
  },
  comfy: {
    name: "ComfyUI", program: "ComfyUI",
    async stop() { hold.comfy = true; try { await require("./comfy").stop(); } catch {} },
    start() { hold.comfy = false; },
  },
};
// background.js and comfy.js don't start their program while it is held here (the move's last pass and swap)
const hold = (global.albatrossHold = global.albatrossHold || {});
const up = (url) => fetch(url, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);
const run = (exe, args) => new Promise((res, rej) => {
  const c = spawn(exe, args, { windowsHide: true }); let out = "";
  c.stdout && c.stdout.on("data", (d) => (out = (out + d).slice(-3000)));
  c.on("error", rej); c.on("close", (code) => res({ code, out }));
});
async function copyTree(src, dst, mirror) {
  if (!WIN) { if (mirror) await fs.promises.rm(dst, { recursive: true, force: true }); await fs.promises.cp(src, dst, { recursive: true, preserveTimestamps: true }); return; }
  const r = await run(SYS("Robocopy.exe"), [src, dst, mirror ? "/MIR" : "/E", "/COPY:DAT", "/DCOPY:DAT", "/R:2", "/W:2", "/MT:16", "/XJ", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"]);
  if (r.code >= 8) throw new Error("Copying failed (robocopy " + r.code + "): " + r.out.trim().slice(-300));
}
function drives() {
  const out = [];
  if (!WIN) return out;
  for (let c = 67; c <= 90; c++) {                       // C: to Z:
    const root = String.fromCharCode(c) + ":\\";
    if (!fs.existsSync(root)) continue;
    const s = space(root); if (s && s.total > 0) out.push(s);
  }
  return out;
}
let move = null;                     // { id, title, from, to, phase, total, copied, error, done, at }
const moveState = () => move && { ...move, copied: move.phase === "copying" && move.destFree0 != null ? Math.max(0, Math.min(move.total, move.destFree0 - (space(driveOf(move.to)) || {}).free)) : move.copied, destFree0: undefined };
async function startMove(id, drive, note = () => {}, opts = {}) {
  const p = placeOf(id), m = opts.mover || MOVABLE[id];
  if (!p || !m) return [404, { error: "Only the chat models and ComfyUI can move to another drive" }];
  if (move && !move.done) return [409, { error: "A folder is already being moved" }];
  if (!fs.existsSync(p.path)) return [404, { error: "That folder isn't there yet" }];
  // opts.to (tests only): straight to that folder, without the drive checks
  const root = opts.to ? driveOf(opts.to) : /^[A-Za-z]:\\?$/.test(String(drive)) ? String(drive).slice(0, 2).toUpperCase() + "\\" : "";
  if (!root || !fs.existsSync(root)) return [400, { error: "Choose a drive" }];
  const src = fs.realpathSync(p.path), home = opts.to ? opts.to === p.path : driveOf(p.path).toUpperCase() === root.toUpperCase();
  if (!opts.to && driveOf(src).toUpperCase() === root.toUpperCase()) return [409, { error: "It is on that drive already" }];
  const to = opts.to || (home ? p.path : path.join(root, "Moonbase", m.name));
  if (!home && fs.existsSync(to)) return [409, { error: to + " is there already. Move or rename it first." }];
  const total = (await measure(src, false, false)).bytes, free = (space(root) || {}).free || 0;
  if (free < total * 1.05 + 2 ** 30) return [409, { error: `${root} has ${Math.floor(free / 2 ** 30)} GB free; this needs ${Math.ceil((total * 1.05) / 2 ** 30) + 1} GB.` }];
  move = { id, title: p.title, from: src, to, phase: "copying", total, copied: 0, error: "", done: false, at: Date.now(), destFree0: free };
  const job = (async () => {
    const stage = to + ".moving";
    let stopped = false, swapped = false;
    try {
      note(`Storage: moving ${p.title} from ${src} to ${to}`);
      fs.mkdirSync(path.dirname(stage), { recursive: true });
      await copyTree(src, stage, false);                                  // while it is in use: most of the time goes here
      move.phase = "stopping"; move.copied = total; move.destFree0 = null;
      await m.stop(); stopped = true;
      move.phase = "checking";
      await copyTree(src, stage, true);                                   // what changed meanwhile, with it stopped
      const a = await measure(src, false, false), b = await measure(stage, false, false);
      if (a.bytes !== b.bytes || a.files !== b.files) throw new Error(`The copy doesn't match (${b.files} of ${a.files} files). Nothing was changed.`);
      move.phase = "switching";
      let trash;
      if (fs.lstatSync(p.path).isSymbolicLink()) { fs.unlinkSync(p.path); trash = src; }        // moved before: drop the old junction
      else { trash = p.path + ".moved-away"; fs.renameSync(p.path, trash); }
      try {
        fs.renameSync(stage, to);
        if (to !== p.path) fs.symlinkSync(to, p.path, "junction");
      } catch (e) {                                                       // put it back the way it was
        try { if (fs.existsSync(to) && !fs.existsSync(stage) && to !== p.path) fs.renameSync(to, stage); } catch {}
        try { if (trash === src) fs.symlinkSync(src, p.path, "junction"); else fs.renameSync(trash, p.path); } catch {}
        throw e;
      }
      swapped = true;
      m.start(); stopped = false;
      move.phase = "cleaning";
      await fs.promises.rm(trash, { recursive: true, force: true }).catch((e) => { move.error = "Moved; the old copy couldn't be deleted completely (" + e.code + "): " + trash; });
      move.phase = "done";
      note(`Storage: ${p.title} is now in ${to}`);
    } catch (e) {
      move.phase = "failed"; move.error = e.message || String(e);
      note("Storage: moving " + p.title + " failed: " + move.error);
      if (!swapped) await fs.promises.rm(stage, { recursive: true, force: true }).catch(() => {});
    } finally {
      if (stopped) m.start();
      sizes.clear(); move.done = true; move.copied = move.phase === "done" ? total : move.copied;
    }
  })();
  if (opts.wait) await job;
  return [200, { move: moveState() }];
}

// ---------- backup and restore: one file with the chats, vaults, your tools and the device's settings and notes ----------
const TAR = () => SYS("tar.exe");
const BACKUP_NAME = /^[^\\/:*?"<>|]{1,120}\.zip$/;
function backups() {
  let list = []; try { list = fs.readdirSync(BACKUPS); } catch {}
  return list.filter((n) => BACKUP_NAME.test(n)).map((name) => { const st = fs.statSync(path.join(BACKUPS, name)); return { name, bytes: st.size, at: st.mtimeMs }; }).sort((a, b) => b.at - a.at);
}
// the device's part: only burrow.* keys with text, at most 20 MB, never the connection to this PC (that stays on each device)
function cleanDevice(d) {
  const out = {}; let n = 0;
  if (!d || typeof d !== "object") return out;
  for (const [k, v] of Object.entries(d)) {
    if (!/^burrow\.[\w.-]{1,80}$/.test(k) || typeof v !== "string" || /^burrow\.(connSecrets|acct|deviceId|power|wake|chats)/.test(k)) continue;
    let val = v;
    if (k === "burrow.settings") { try { const s = JSON.parse(v); delete s.conn; delete s.connections; val = JSON.stringify(s); } catch { continue; } }
    if ((n += k.length + val.length) > 20e6) break;
    out[k] = val;
  }
  return out;
}
const copyIn = (from, to, skip = () => false) => { if (isDir(from)) fs.cpSync(from, to, { recursive: true, preserveTimestamps: true, filter: (s) => !/\.part$/i.test(s) && !skip(s) }); };
async function backup(device) {
  const stamp = new Date(), two = (n) => String(n).padStart(2, "0");
  const name = `Moonbase backup ${stamp.getFullYear()}-${two(stamp.getMonth() + 1)}-${two(stamp.getDate())} ${two(stamp.getHours())}-${two(stamp.getMinutes())}-${two(stamp.getSeconds())}.zip`;
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "moonbase-backup-"));
  try {
    const dev = cleanDevice(device);
    copyIn(chatsRoot(), path.join(stage, "chats"));
    copyIn(vaultsRoot(), path.join(stage, "vaults"), (s) => path.basename(s) === "_incoming");
    copyIn(toolsRoot(), path.join(stage, "tools"));
    fs.writeFileSync(path.join(stage, "device.json"), JSON.stringify(dev));
    const count = (d) => { let n = 0; const walk = (p) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) e.isDirectory() ? walk(path.join(p, e.name)) : n++; }; if (isDir(d)) walk(d); return n; };
    const parts = { chats: count(path.join(stage, "chats")), vaults: count(path.join(stage, "vaults")), tools: count(path.join(stage, "tools")), device: Object.keys(dev).length };
    fs.writeFileSync(path.join(stage, "manifest.json"), JSON.stringify({ kind: "moonbase-backup", v: 1, at: stamp.getTime(), pc: os.hostname(), parts }, null, 1));
    fs.mkdirSync(BACKUPS, { recursive: true });
    const out = path.join(BACKUPS, name), r = await run(TAR(), ["-a", "-c", "-f", out, "-C", stage, "."]);
    if (r.code !== 0 || !fs.existsSync(out)) throw new Error("Couldn't write the backup (tar " + r.code + ")");
    sizes.delete(FILES);
    return { name, bytes: fs.statSync(out).size, parts, folder: BACKUPS };
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}
// back: what isn't here is put back; a chat or tool that is here stays unless the backup's copy is newer (chats) - a vault that is
// here and differs is kept, and the backup's one comes in next to it as "... (restored).mbvault". Nothing is deleted.
async function restore(name, withDevice) {
  if (!BACKUP_NAME.test(name) || !fs.existsSync(path.join(BACKUPS, name))) return [404, { error: "No such backup in " + BACKUPS }];
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "moonbase-restore-"));
  try {
    const r = await run(TAR(), ["-x", "-f", path.join(BACKUPS, name), "-C", stage]);
    let man = null; try { man = JSON.parse(fs.readFileSync(path.join(stage, "manifest.json"), "utf8")); } catch {}
    if (r.code !== 0 || !man || man.kind !== "moonbase-backup") return [400, { error: "That isn't a Moonbase backup" }];
    const got = { chats: 0, vaults: 0, tools: 0 };
    const merge = (part, root, rule) => {
      const base = path.join(stage, part);
      const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const f = path.join(d, e.name), rel = path.relative(base, f);
          if (e.isSymbolicLink() || rel.startsWith("..") || path.isAbsolute(rel)) continue;
          if (e.isDirectory()) { walk(f); continue; }
          let target = path.join(root, rel);
          if (fs.existsSync(target)) { target = rule(f, target); if (!target) continue; }
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.copyFileSync(f, target); const st = fs.statSync(f); fs.utimesSync(target, st.atime, st.mtime);
          got[part]++;
        }
      };
      if (isDir(base)) walk(base);
    };
    const same = (a, b) => { const x = fs.statSync(a), y = fs.statSync(b); return x.size === y.size && fs.readFileSync(a).equals(fs.readFileSync(b)); };
    merge("chats", chatsRoot(), (f, t) => (fs.statSync(f).mtimeMs > fs.statSync(t).mtimeMs + 1000 ? t : null));
    merge("vaults", vaultsRoot(), (f, t) => {
      if (same(f, t)) return null;
      const ext = path.extname(t), base = t.slice(0, -ext.length);
      for (let i = 1; i < 100; i++) { const c = `${base} (restored${i > 1 ? " " + i : ""})${ext}`; if (!fs.existsSync(c)) return c; if (same(f, c)) return null; }
      return null;
    });
    merge("tools", toolsRoot(), () => null);
    let device = null;
    if (withDevice) { try { device = cleanDevice(JSON.parse(fs.readFileSync(path.join(stage, "device.json"), "utf8"))); } catch { device = {}; } }
    sizes.clear();
    return [200, { got, device, at: man.at, pc: man.pc }];
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}

function list() {
  const ps = places();
  countAll(ps).catch(() => {});
  return {
    places: ps.map((p) => {
      const s = sizes.get(p.path); let real = ""; try { real = fs.realpathSync(p.path); } catch {}
      return { ...p, real: real && real.toLowerCase() !== p.path.toLowerCase() ? real : "", exists: fs.existsSync(p.path), bytes: s ? s.bytes : null, files: s ? s.files : null, more: !!(s && s.more), clean: cleanTasks(p.id), movable: !!MOVABLE[p.id] && WIN };
    }),
    disk: disk(), low: lowDisk(), move: moveState(), at: Date.now(),
  };
}

function open(id) {
  const p = id === "backups" ? { path: BACKUPS } : placeOf(id);
  if (!p) return [404, { error: "No such place" }];
  if (!fs.existsSync(p.path)) return [404, { error: "That folder isn't there yet: Moonbase makes it the first time it is needed" }];
  if (!WIN) return [501, { error: "Opening folders works on Windows" }];
  const c = spawn("explorer.exe", [p.path], { detached: true, stdio: "ignore", windowsHide: true });
  c.on("error", () => {}); c.unref();
  return [200, { ok: true }];
}

async function handle(method, p, body, note) {
  let j = {}; if (method === "POST") { try { j = JSON.parse(body || "{}") || {}; } catch {} }
  const str = (v) => String(v == null ? "" : v);
  if (method === "GET" && p === "/pc/storage") return [200, list()];
  if (method === "POST" && p === "/pc/storage/open") return open(str(j.id));
  if (method === "POST" && p === "/pc/storage/clean") return clean(str(j.id), str(j.task), !!j.dry);
  if (method === "GET" && p === "/pc/storage/drives") return [200, { drives: drives(), move: moveState() }];
  if (method === "POST" && p === "/pc/storage/move") return startMove(str(j.id), str(j.drive), note);
  if (method === "GET" && p === "/pc/storage/backups") return [200, { backups: backups(), folder: BACKUPS }];
  if (method === "POST" && p === "/pc/storage/backup") { try { return [200, await backup(j.device)]; } catch (e) { return [500, { error: e.message }]; } }
  if (method === "POST" && p === "/pc/storage/restore") { try { return await restore(str(j.name), !!j.device); } catch (e) { return [500, { error: e.message }]; } }
  return null;
}

module.exports = { list, open, places, handle, lowDisk, backups, _test: { measure, clean, scan, CLEAN, startMove, backup, restore, cleanDevice, BACKUPS, get move() { return move; } } };
