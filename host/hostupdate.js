// Update host: a new version of the host while this one keeps running, then a handover with about a second without it.
//
// 1. Looks at the newest GitHub release of the Windows app; next to the installer it has albatross-host.tar.gz (the host, the
//    website, the Chrome extension and the host's packages, as packed into the app; desktop/prepare.js) and its SHA-256.
// 2. Downloads and checks it, unpacks it into <data>\versions\<version> and checks that every file of the new host parses.
//    All this time this host answers as usual.
// 3. Waits until nothing is being answered (at most 3 minutes), then starts the new host next to this one with a one-time token.
//    The new host loads everything, finds the port taken and asks this one to step aside (POST /pc/handover with the token): this one
//    closes its port and its connection to the server and stops reconnecting; the new one takes the port and connects.
// 4. When the new host answers on the port with the new version, <data>\versions\current.json points at it and this one ends. If it
//    doesn't within a minute, this one takes the port and the connection back and the new one is stopped: nothing changed.
// background.js asks pick() at every start, so the newest of the app's own host and the updated one runs (after a restart, at boot,
// and after the app itself updates to something newer).
// Only for the host of the Windows app (ALBATROSS_DATA set); a host run from the source folder is updated with git.
//
// Through updates of the Windows app (bridge): the installer replaces the app's folder, and the host runs on that folder's program,
// so the update used to stop the host and start it again. With "Keep the host running during app updates" on (the default) the app
// first asks this host to move: the program is copied to <data>\runtime\<n> as albatross-host.exe (the installer ends every
// Albatross.exe, not this one), the release's host package goes to <data>\versions as above, and the usual handover switches to it.
// The install folder is then free and the host keeps answering through the whole update. If anything fails, the app updates the old
// way. At the next start of the PC the app's own host runs again (pick() only prefers a newer one).

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const vm = require("vm");
const { spawn, execFile } = require("child_process");

const REPO = "AlbatrossAssistent/AlbatrossAssistent.github.io";
const ASSET = "albatross-host.tar.gz";
const DATA = process.env.ALBATROSS_DATA || "";
const VERS = DATA ? path.join(DATA, "versions") : "";
const CURRENT = VERS ? path.join(VERS, "current.json") : "";
// the token of a handover this process was started for (read once: processes this one starts don't inherit it)
const TAKEOVER = process.env.ALBATROSS_TAKEOVER || ""; delete process.env.ALBATROSS_TAKEOVER;
const PREFS = DATA ? path.join(DATA, "hostupdate.json") : "";
const RUNTIMES = DATA ? path.join(DATA, "runtime") : "";
const EXE = "albatross-host.exe";
const prefs = () => { try { return JSON.parse(fs.readFileSync(PREFS, "utf8")) || {}; } catch { return {}; } };
const savePrefs = (o) => { try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(PREFS, JSON.stringify({ ...prefs(), ...o }, null, 2)); } catch {} };
const bridgeOn = () => prefs().bridge !== false;
const inside = (file, dir) => !!dir && path.resolve(file).toLowerCase().startsWith(path.resolve(dir).toLowerCase() + path.sep);

const ROOT = path.dirname(__dirname);           // the folder with host/, public/, node_modules/ and version.json
function versionOf(root) { try { return String(JSON.parse(fs.readFileSync(path.join(root, "version.json"), "utf8")).version || ""); } catch { return ""; } }
const own = versionOf(ROOT);
// running from the app's own folder (not moved): its program is the one to copy when moving, remembered here (never taken from a request)
const fromApp = () => !!DATA && !inside(ROOT, VERS) && !inside(process.execPath, RUNTIMES);
if (fromApp() && path.basename(process.execPath).toLowerCase() !== "node.exe" && prefs().app !== process.execPath) savePrefs({ app: process.execPath });
const cmp = (a, b) => { const x = String(a || "0").split(".").map(Number), y = String(b || "0").split(".").map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };

// background.js: a newer updated host to run instead of the one in hostDir's folder, or null
function pick(hostDir) {
  if (!CURRENT) return null;
  try {
    const c = JSON.parse(fs.readFileSync(CURRENT, "utf8")), root = path.dirname(path.resolve(hostDir));
    const bg = path.join(c.dir, "host", "background.js");
    if (path.resolve(c.dir) === root || !fs.existsSync(bg) || cmp(c.version, versionOf(root)) <= 0) return null;
    return bg;
  } catch { return null; }
}

let st = { state: "idle", current: own, latest: "", progress: -1, note: "", error: "", bridge: bridgeOn() };
const set = (o) => { st = { ...st, ...o }; if (ctx.changed) try { ctx.changed(); } catch {} };
let ctx = {}, busy = false, handover = null;

async function latest(version) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/${version ? "tags/v" + version : "latest"}`, { headers: { "User-Agent": "Albatross-host", Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error("GitHub didn't answer (" + r.status + ")");
  const j = await r.json(), a = (j.assets || []).find((x) => x.name === ASSET), h = (j.assets || []).find((x) => x.name === ASSET + ".sha256");
  return { version: String(j.tag_name || "").replace(/^v/, ""), url: a && a.browser_download_url, size: a ? a.size : 0, sumUrl: h && h.browser_download_url };
}
async function check() {
  if (!DATA) { set({ state: "error", error: "Only the host of the Windows app updates itself. This one runs from its source folder: update it with git." }); return null; }
  set({ state: "checking", error: "", note: "Looking for a new version…" });
  const l = await latest();
  if (!l.url) { set({ state: "idle", latest: l.version, note: "The newest release (" + l.version + ") has no host package yet." }); return null; }
  const newer = cmp(l.version, own) > 0 || !own;
  set({ state: newer ? "ready" : "idle", latest: l.version, note: newer ? `Version ${l.version} is ready to install (this is ${own || "an older one"}).` : `Up to date (${own}).` });
  return newer ? l : null;
}

async function download(l, file) {
  const r = await fetch(l.url, { headers: { "User-Agent": "Albatross-host" }, redirect: "follow" });
  if (!r.ok || !r.body) throw new Error("The download didn't start (" + r.status + ")");
  const total = Number(r.headers.get("content-length")) || l.size || 0, hash = crypto.createHash("sha256"), out = fs.createWriteStream(file);
  let got = 0;
  for await (const chunk of r.body) {
    hash.update(chunk); got += chunk.length;
    if (!out.write(chunk)) await new Promise((ok) => out.once("drain", ok));
    if (total) set({ progress: Math.round(got / total * 100), note: `Downloading ${l.version}… ${Math.round(got / total * 100)}%` });
  }
  await new Promise((ok, bad) => out.end((e) => (e ? bad(e) : ok())));
  if (l.sumUrl) {
    const want = (await (await fetch(l.sumUrl, { headers: { "User-Agent": "Albatross-host" } })).text()).trim().split(/\s+/)[0].toLowerCase();
    if (want && want !== hash.digest("hex")) throw new Error("The download is damaged (its checksum doesn't match). Try again.");
  }
}
// every .js of the new host has to parse, or nothing changes
function parses(hostDir) {
  for (const f of fs.readdirSync(hostDir).filter((x) => x.endsWith(".js"))) {
    try { new vm.Script("(function (exports, require, module, __filename, __dirname) {" + fs.readFileSync(path.join(hostDir, f), "utf8").replace(/^#!.*/, "") + "\n})", { filename: f }); }
    catch (e) { throw new Error(`The new host's ${f} doesn't load: ${e.message}`); }
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function update() {
  if (busy) return st;
  busy = true;
  try {
    const l = await check(); if (!l) return st;
    await install(l, process.execPath, 180);
  } catch (e) { set({ state: "error", progress: -1, error: e.message, note: "" }); if (ctx.note) ctx.note("Host update failed: " + e.message, "error"); }
  finally { busy = false; }
  return st;
}

// the release's host package into its own new folder, then the handover to it, run on exec; waits up to waitS for running answers
async function install(l, exec, waitS) {
  {
    const dir = path.join(VERS, l.version + "-" + Date.now()), file = dir + ".tar.gz", tmp = dir + ".tmp";
    fs.mkdirSync(VERS, { recursive: true });
    set({ state: "downloading", progress: 0, note: `Downloading ${l.version}…` });
    await download(l, file);
    set({ state: "unpacking", progress: -1, note: "Unpacking…" });
    fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
    await new Promise((ok, bad) => execFile(process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar", ["-xzf", file, "-C", tmp], { windowsHide: true, timeout: 300000 }, (e) => (e ? bad(new Error("Unpacking failed: " + e.message)) : ok())));
    fs.rmSync(file, { force: true });
    parses(path.join(tmp, "host"));
    if (!fs.existsSync(path.join(tmp, "host", "background.js"))) throw new Error("The package has no host in it.");
    fs.rmSync(dir, { recursive: true, force: true }); fs.renameSync(tmp, dir);
    // nothing being answered: a running answer would be cut off by the handover
    for (let i = 0; ctx.active && ctx.active() > 0 && i < waitS; i++) { set({ state: "waiting", note: `Ready. Waiting for ${ctx.active()} running answer${ctx.active() > 1 ? "s" : ""} to finish…` }); await sleep(1000); }
    await switchTo(l.version, dir, exec);
  }
}

// a copy of the app's program (and the files next to it) outside its folder, so an app update can replace the folder meanwhile.
// The same program copied before is used again.
async function runtimeCopy() {
  const app = prefs().app;
  if (!app || !fs.existsSync(app)) throw new Error("The Windows app's program wasn't found. Restart Moonbase once, then it works.");
  const src = path.dirname(app), s = fs.statSync(app), stamp = `${app} ${s.size} ${s.mtimeMs}`;
  fs.mkdirSync(RUNTIMES, { recursive: true });
  for (const d of fs.readdirSync(RUNTIMES)) {
    try { if (fs.readFileSync(path.join(RUNTIMES, d, "copied-from.txt"), "utf8") === stamp && fs.existsSync(path.join(RUNTIMES, d, EXE))) return path.join(RUNTIMES, d, EXE); } catch {}
  }
  const dir = path.join(RUNTIMES, String(Date.now()));
  fs.mkdirSync(dir);
  for (const f of fs.readdirSync(src, { withFileTypes: true })) {
    if (!f.isFile() || /^(unins|licenses?\b)/i.test(f.name)) continue;
    await fs.promises.copyFile(path.join(src, f.name), path.join(dir, f.name === path.basename(app) ? EXE : f.name));
  }
  fs.writeFileSync(path.join(dir, "copied-from.txt"), stamp);
  return path.join(dir, EXE);
}
// the copies of the program nothing runs on any more (a minute after the start, when the host before has ended)
function cleanRuntimes() {
  if (!RUNTIMES || busy) return;
  try { for (const d of fs.readdirSync(RUNTIMES)) { const full = path.join(RUNTIMES, d); if (!inside(process.execPath, full)) fs.rmSync(full, { recursive: true, force: true }); } } catch {}
}

// POST /pc/hostupdate { action: "bridge", version } from the Windows app, just before it installs version: move out of its folder
function bridge(version) {
  if (!DATA) return [400, { error: "Only the host of the Windows app moves" }];
  if (!bridgeOn()) return [409, { error: "Keeping the host running during app updates is off" }];
  if (!/^\d{1,4}(\.\d{1,6}){1,3}$/.test(version)) return [400, { error: "Bad version" }];
  if (busy) return [409, { error: "Busy" }];
  busy = true;
  (async () => {
    try {
      set({ state: "checking", error: "", progress: -1, note: `The app updates to ${version}: moving the host so it keeps running…` });
      const l = await latest(version);
      if (!l.url) throw new Error("Release " + version + " has no host package");
      set({ state: "copying", note: "Copying the program…" });
      const exec = await runtimeCopy();
      await install(l, exec, 30);
    } catch (e) { set({ state: "error", progress: -1, error: e.message, note: "" }); if (ctx.note) ctx.note("Couldn't keep the host running through the update: " + e.message, "error"); }
    finally { busy = false; }
  })();
  return [200, st];
}

async function switchTo(version, dir, exec = process.execPath) {
  set({ state: "switching", note: `Switching to ${version}…` });
  const token = crypto.randomBytes(24).toString("hex");
  handover = { token, done: false };
  const child = spawn(exec, [path.join(dir, "host", "background.js")], {
    cwd: dir, detached: true, stdio: "ignore", windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ALBATROSS_DATA: DATA, NODE_PATH: path.join(dir, "node_modules"), ALBATROSS_TAKEOVER: token, ALBATROSS_NO_REDIRECT: "1" },
  });
  let exited = false;
  child.on("error", () => { exited = true; }); child.on("exit", () => { exited = true; }); child.unref();
  // the new host answers on the port with its version: it took over
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    if (exited) break;                           // it stopped (before or after asking): no need to wait
    if (!handover.done) continue;
    try {
      const j = await (await fetch(`http://127.0.0.1:${ctx.port}/pc/hostversion`, { signal: AbortSignal.timeout(1500) })).json();
      if (j.version === version && j.pid !== process.pid) {
        fs.writeFileSync(CURRENT, JSON.stringify({ version, dir, at: Date.now() }, null, 2));
        if (ctx.note) ctx.note(`Host updated to ${version}`);
        // the old versions that aren't running or the app's own: away
        try { for (const d of fs.readdirSync(VERS)) { const full = path.join(VERS, d); if (d !== "current.json" && full !== dir && full !== ROOT) fs.rmSync(full, { recursive: true, force: true }); } } catch {}
        setTimeout(() => process.exit(0), 1500);
        set({ state: "done", note: `Updated to ${version}.` });
        return;
      }
    } catch {}
  }
  // it didn't come: stop it, take everything back
  try { process.kill(child.pid); } catch {}
  const stepped = handover.done; handover = null;
  if (stepped && ctx.unretire) ctx.unretire();       // only if this one had stepped aside
  throw new Error(`The new host (${version}) didn't start, so this one (${own}) keeps running.`);
}

// POST /pc/handover from the new host on this PC: step aside (the token proves this process started it)
function stepAside(token) {
  if (!handover || !token || token.length !== handover.token.length || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(handover.token))) return [403, { error: "No handover" }];
  handover.done = true;
  if (ctx.retire) ctx.retire();
  return [200, { ok: true }];
}

// the new host, at its start: the port is taken by the old one. Ask it once to step aside, then try the port until it is free.
let asked = false, tries = 0;
function takeover(port, relisten) {
  if (!TAKEOVER) return false;
  const again = () => { if (++tries > 80) { console.log("  Couldn't take over the port: stopping"); process.exit(1); } setTimeout(relisten, 250); };
  if (asked) { again(); return true; }
  asked = true;
  fetch(`http://127.0.0.1:${port}/pc/handover`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: TAKEOVER }), signal: AbortSignal.timeout(5000) })
    .then((r) => { if (!r.ok) throw new Error("refused " + r.status); console.log("  The old host stepped aside: taking over"); again(); })
    .catch((e) => { console.log("  Handover failed:", e.message); process.exit(1); });
  return true;
}

// GET /pc/hostupdate → state; POST { action: "check" | "update" }
async function handle(method, body) {
  if (method === "GET") return [200, st];
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  if (j.action === "check") { try { await check(); } catch (e) { set({ state: "error", error: e.message, note: "" }); } return [200, st]; }
  if (j.action === "update") { update(); await sleep(300); return [200, st]; }
  if (j.action === "bridge") return bridge(String(j.version || ""));
  if (j.action === "bridgeSetting") { savePrefs({ bridge: j.on === true }); set({ bridge: bridgeOn() }); return [200, st]; }
  return [400, { error: "Unknown action" }];
}

module.exports = { pick, handle, stepAside, takeover, init: (c) => { ctx = c; if (DATA) setTimeout(cleanRuntimes, 60000).unref(); }, version: () => own, moved: () => !!DATA && !fromApp(), takingOver: () => !!TAKEOVER, _switchTo: switchTo, _runtimeCopy: runtimeCopy };
