// Moonbase for Windows: its own app (Electron), not a browser tab.
//  - starts the Moonbase host if it isn't running yet (the part that talks to Ollama, your files, mail, the browser ...), using
//    the Node.js that is built into this app, so nothing else has to be installed
//  - installs Ollama by itself the first time if it's missing (models are Ollama's and stay in its folder; you pick them in the app)
//  - shows the app from the host on this PC (http://localhost:4747/app/): works offline, and needs no browser permissions
//  - lives in the tray next to the clock; can start with Windows (then it starts hidden, so the host is ready for your phone)
//  - can make the host start when the PC boots, before anyone signs in (control center → Start at boot)
//  - updates itself: new versions come from GitHub, download in the background and install when the app restarts
const { app, BrowserWindow, WebContentsView, Tray, Menu, shell, session, nativeImage, nativeTheme, dialog, ipcMain, Notification, screen, desktopCapturer, globalShortcut, clipboard, safeStorage, powerMonitor } = require("electron");
const { execFile } = require("child_process");
// Remote desktop's live video (rtc.js) tells the other device to show every frame the moment it's decoded instead of holding it in a
// buffer for smoothness (WebRTC's playout delay 0, what game streaming uses): measured here, 33 ms less buffer on the other side
app.commandLine.appendSwitch("force-fieldtrials", "WebRTC-ForcePlayoutDelay/min_ms:0,max_ms:0/");
// Electron 33 defaults to DXGI duplication, which can wait 500 ms per failed read.
// Prefer Windows Graphics Capture on machines that support it.
if (process.platform === "win32") {
  const enabled = app.commandLine.getSwitchValue("enable-features").split(",").filter(Boolean);
  app.commandLine.appendSwitch("enable-features", [...new Set([...enabled, "AllowWgcScreenCapturer"])].join(","));
}
let autoUpdater = null; try { autoUpdater = require("electron-updater").autoUpdater; } catch {}
const path = require("path");
const fs = require("fs");
const os = require("os");
const https = require("https");
const { spawn } = require("child_process");

if (process.platform === "win32") app.setAppUserModelId("app.albatross.desktop");
ipcMain.on("beam-device-id", (event, previous) => {
  const file = path.join(app.getPath("userData"), "beam-device-id");
  const valid = id => typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id);
  let id = valid(previous) ? previous : require("node:crypto").randomUUID();
  try {
    try { fs.writeFileSync(file, id, { flag: "wx" }); }
    catch (e) { if (e.code !== "EEXIST") throw e; }
    const saved = fs.readFileSync(file, "utf8").trim();
    if (valid(saved)) id = saved;
  } catch {}
  event.returnValue = id;
});
const PANEL = "http://localhost:4747";
const APP_URL = PANEL + "/app/";
const FILES = app.isPackaged ? path.join(process.resourcesPath, "albatross") : path.resolve(__dirname, "..");
const DATA = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Moonbase", "host");
const ICON = path.join(__dirname, "icon.png");
// hidden: started with Windows (or came back from a quiet update in the tray): no window, only the tray
const HIDDEN_MARK = path.join(DATA, ".relaunch-hidden");
let hidden = process.argv.includes("--hidden");
try { if (fs.existsSync(HIDDEN_MARK)) { fs.unlinkSync(HIDDEN_MARK); hidden = true; } } catch {}
let win = null, splash = null, splashReady = null, tray = null, quitting = false, update = null, starting = true;     // update: { version, ready }
let screenHelp = null, health = null, sidePanel = null, browser = null;     // screen help (looks at the desktop, draws the frames), the slowdown warning and the side panel: set up once the app is ready

// "Albatross.exe --selftest": only runs the self-check against the host on this PC, prints the result and exits (1 = problems)
const SELFTEST_ONLY = process.argv.includes("--selftest");
// quiet mode (tools/quiet.js): while Moonbase is being worked on (tests, builds, host restarts), the app stays out of sight: no
// window from a second start, no slowdown warning, no notifications
const QUIET_FILE = path.join(DATA, ".quiet-until");
const quiet = () => { try { return Number(fs.readFileSync(QUIET_FILE, "utf8")) > Date.now(); } catch { return false; } };
// a copy started from the source folder (development, tests) has its own profile, so it never collides with the installed app
if (!app.isPackaged) app.setPath("userData", path.join(app.getPath("appData"), "Albatross-dev"));
if (!SELFTEST_ONLY && !app.requestSingleInstanceLock({ hidden })) { app.quit(); }
// another start while Moonbase runs opens the window, but only when you started it: not a hidden start (Windows sign-in, the
// relaunch after a quiet update), not a self-check, not during quiet mode
app.on("second-instance", (_e, argv, _cwd, data) => {
  const vf = vaultArg(argv); if (vf) return takeVault(vf);     // a .mbvault file double-clicked while Moonbase runs
  if ((data && data.hidden) || argv.includes("--hidden") || argv.includes("--selftest") || quiet()) return;
  show();
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Vault files (.mbvault, host/vault.js): Windows opens them with Moonbase (registerVaultFiles, for this Windows user). The file
// is copied to the host's vaults\_incoming; the page then takes it into the account's vaults and shows it, asking for its
// password (vaultOpenFile in public/vault.js). The same file opened twice stays one vault.
const VAULT_IN = path.join(DATA, "vaults", "_incoming");
const vaultArg = (argv) => (argv || []).find((a) => /\.mbvault$/i.test(String(a)) && fs.existsSync(String(a)));
let pendingVault = null, deliveringVault = false;
function takeVault(file) {
  try {
    const name = path.basename(file), dst = path.join(VAULT_IN, name);
    fs.mkdirSync(VAULT_IN, { recursive: true });
    if (path.resolve(file).toLowerCase() !== path.resolve(dst).toLowerCase()) fs.copyFileSync(file, dst);
    pendingVault = name;
    deliverVault();
  } catch (e) { dialog.showErrorBox("Moonbase", "Couldn't open the vault file: " + e.message); }
}
// hands it to the page once the page is there (at a first start that can take a few minutes: update check, host start)
async function deliverVault() {
  if (deliveringVault) return;
  deliveringVault = true;
  try {
    for (let i = 0; i < 600 && pendingVault; i++) {
      if (app.isReady() && !starting) show();
      if (win && !win.isDestroyed()) {
        const ready = await win.webContents.executeJavaScript("typeof window.vaultOpenFile === 'function' && typeof window.setView === 'function'").catch(() => false);
        if (ready) { const n = pendingVault; pendingVault = null; await win.webContents.executeJavaScript(`vaultOpenFile(${JSON.stringify(n)})`).catch(() => {}); return; }
      }
      await sleep(1000);
    }
  } finally { deliveringVault = false; }
}
// .mbvault → "Moonbase vault", opened by this Albatross.exe (only the installed app; written at every start, so it follows the install folder)
function registerVaultFiles() {
  if (!app.isPackaged || /win-unpacked/i.test(process.execPath) || process.platform !== "win32") return;
  const C = "HKCU\\Software\\Classes\\", exe = process.execPath;
  const add = (key, val) => new Promise((r) => execFile("reg.exe", ["add", C + key, "/ve", "/d", val, "/f"], { windowsHide: true }, () => r()));
  (async () => {
    await add(".mbvault", "Moonbase.Vault");
    await add("Moonbase.Vault", "Moonbase vault");
    await add("Moonbase.Vault\\DefaultIcon", `"${exe}",0`);
    await add("Moonbase.Vault\\shell\\open\\command", `"${exe}" "%1"`);
  })();
}
const reachable = (url, ms = 1500) => fetch(url, { signal: AbortSignal.timeout(ms) }).then((r) => r.status < 500, () => false);
const ollamaUp = () => reachable("http://127.0.0.1:11434/api/version");
const ollamaExe = () => [path.join(process.env.LOCALAPPDATA || "", "Programs", "Ollama", "ollama.exe")].find((f) => fs.existsSync(f));

// the opening / updating screen (splash.html): calls wait until it has loaded, and keep their order
function splashJs(code) {
  if (!splash || splash.isDestroyed()) return;
  const w = splash;
  splashReady.then(() => { if (!w.isDestroyed()) w.webContents.executeJavaScript(code).catch(() => {}); });
}
const status = (text, pct) => splashJs(`setStatus(${JSON.stringify(text)}, ${pct == null ? "null" : Number(pct)})`);
const step = (id, state) => splashJs(`setStep(${JSON.stringify(id)}, ${JSON.stringify(state)})`);

// ---------- Ollama: installed the first time, from ollama.com ----------
function download(url, file, onPct) {
  return new Promise((resolve, reject) => {
    const get = (u, hops = 0) => https.get(u, { headers: { "User-Agent": "Albatross-Desktop" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) { res.resume(); return get(new URL(res.headers.location, u).href, hops + 1); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error("Download failed (" + res.statusCode + ")")); }
      const total = Number(res.headers["content-length"]) || 0; let got = 0;
      const out = fs.createWriteStream(file);
      res.on("data", (c) => { got += c.length; if (total) onPct(Math.floor(got / total * 100)); });
      res.pipe(out); out.on("finish", () => out.close(resolve)); out.on("error", reject);
    }).on("error", reject);
    get(url);
  });
}
async function ensureOllama() {
  if ((await ollamaUp()) || ollamaExe()) return;
  status("Installing Ollama, the engine your AI runs on…", 0);
  const file = path.join(os.tmpdir(), "OllamaSetup.exe");
  await download("https://ollama.com/download/OllamaSetup.exe", file, (p) => status("Downloading Ollama…", p));
  status("Installing Ollama…", null);
  await new Promise((resolve) => { const p = spawn(file, ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"], { windowsHide: true }); p.on("exit", resolve); p.on("error", resolve); });
  // Ollama's installer starts its own tray app; the host takes over from here
  for (let i = 0; i < 30 && !ollamaExe(); i++) await sleep(1000);
  if (!ollamaExe()) throw new Error("Ollama couldn't be installed. Install it from ollama.com, then open Moonbase again.");
}

// ---------- the host ----------
// start-host.cmd: how the boot task (and anyone) starts the host with this app's Node; rewritten at every start so it follows
// the app after updates
const START_CMD = path.join(DATA, "start-host.cmd");
function writeStartCmd() {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(START_CMD, ["@echo off", "set ELECTRON_RUN_AS_NODE=1", `set "ALBATROSS_DATA=${DATA}"`, `cd /d "${FILES}"`, `"${process.execPath}" "${path.join(FILES, "host", "background.js")}"`, ""].join("\r\n"));
}
const taskExists = () => new Promise((r) => execFile("schtasks", ["/Query", "/TN", "Burrow host"], { windowsHide: true }, (err) => r(!err)));
// control center → Start at boot: the scheduled task is made with admin rights (Windows asks) and your password (Windows asks)
async function setBootStart(on) {
  if (!app.isPackaged) return { error: "Only in the installed app." };
  writeStartCmd();
  const ps1 = path.join(FILES, "host", "autostart-app.ps1");
  const inner = `-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${ps1}" ${on ? "install" : "uninstall"} -Cmd "${START_CMD}" -WorkDir "${FILES}"`;
  const code = await new Promise((r) => execFile("powershell.exe", ["-NoProfile", "-Command", `try { $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '${inner.replace(/'/g, "''")}'; exit $p.ExitCode } catch { exit 3 }`], { windowsHide: true }, (err) => r(err ? (err.code ?? 1) : 0)));
  const now = await taskExists();
  if (on && !now) {
    let why = code === 3 ? "Windows' admin question was declined." : code === 2 ? "The password was cancelled." : "";
    try { why = why || fs.readFileSync(path.join(os.tmpdir(), "albatross-autostart-error.txt"), "utf8").trim(); } catch {}
    return { error: "Start at boot wasn't turned on" + (why ? ": " + why : ".") };
  }
  return { on: now };
}
// Remote desktop's own program (host/deskhost.js): this app looks after it too, so it is there also when the host isn't
const deskHost = () => require(path.join(FILES, "host", "deskhost.js"));
function watchDesk() { try { deskHost().watch({ data: DATA, app: true, off: () => quitting || !app.isPackaged, log: (t) => console.log("[albatross] " + t) }); } catch (e) { console.log("[albatross] remote desktop: " + e.message); } }
// before an update: it runs on this app's program, which the installer replaces. A host that moved away starts it again from its own place.
async function freeDesk(version, moved) {
  try {
    const d = deskHost();
    for (let i = 0; moved && i < 30; i++) { const s = await d.status(); if (s && s.version === version) return; await sleep(1000); }
    await d.stop(DATA);
  } catch {}
}
async function ensureHost() {
  if (await reachable(PANEL + "/")) return;            // already running (started at boot, or by an older install)
  status("Starting Moonbase on this PC…", null);
  fs.mkdirSync(DATA, { recursive: true });
  // the host runs on the Node.js inside this app, on its own: closing the window doesn't stop it
  const child = spawn(process.execPath, [path.join(FILES, "host", "background.js")], {
    cwd: FILES, detached: true, stdio: "ignore", windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ALBATROSS_DATA: DATA, NODE_PATH: path.join(FILES, "node_modules") },
  });
  child.unref();
  for (let i = 0; i < 90; i++) { if (await reachable(PANEL + "/")) return; await sleep(1000); }
  throw new Error("Moonbase didn't start on this PC. Its log is in " + DATA);
}

// ---------- windows ----------
function show() {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  if (!hidden || app.isReady()) openMain();
}
function openMain() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 380, minHeight: 520, title: "Moonbase", icon: ICON, show: false, backgroundColor: "#ffffff", autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: true, preload: path.join(__dirname, "preload.js") },
  });
  win.removeMenu();
  win.loadURL(APP_URL);
  win.once("ready-to-show", () => { win.show(); if (splash && !splash.isDestroyed()) splash.close(); });
  // links to other sites open in the normal browser; the app itself stays here
  // links that leave the app open in the normal browser (or mail program); only web and mail links: other kinds (file:, ms-msdt:,
  // search-ms: and the like) can start programs on Windows, so they are never handed on
  const outside = (url) => { if (/^(https?:\/\/|mailto:)/i.test(url)) shell.openExternal(url).catch(() => {}); };
  win.webContents.setWindowOpenHandler(({ url }) => { if (!url.startsWith(PANEL)) outside(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(PANEL)) { e.preventDefault(); outside(url); } });
  win.on("close", (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });     // closing keeps it in the tray
  // an update that's ready installs quietly once the window has been in the tray for a minute
  win.on("hide", () => { if (update && update.ready && !quitting) setTimeout(() => { if (update && update.ready && !quitting && win && !win.isDestroyed() && !win.isVisible()) installUpdate({ hidden: true }); }, 60e3); });
}
function openSplash() {
  splash = new BrowserWindow({ width: 480, height: 340, frame: false, resizable: false, maximizable: false, show: true, center: true, icon: ICON, title: "Moonbase", backgroundColor: nativeTheme.shouldUseDarkColors ? "#000000" : "#ffffff", webPreferences: { contextIsolation: true, sandbox: true } });
  splashReady = new Promise((r) => splash.webContents.once("did-finish-load", r));
  splash.loadFile(path.join(__dirname, "splash.html"));
  // the version at the bottom; "just updated" the first time a new version starts
  let last = ""; try { last = fs.readFileSync(LAST_VER, "utf8").trim(); } catch {}
  splashJs(`setVersion(${JSON.stringify("Version " + app.getVersion() + (last && last !== app.getVersion() ? " · just updated" : ""))})`);
  try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(LAST_VER, app.getVersion()); } catch {}
}
// the updating screen: the same window, in its "update" look; the main window steps aside
function showUpdating(title, percent, detail) {
  if (!splash || splash.isDestroyed()) openSplash();
  if (win && !win.isDestroyed()) win.hide();
  splash.show();
  paintUpdate(title, percent, detail);
}
function paintUpdate(title, percent, detail, speed) {
  splashJs(`setUpdate(${JSON.stringify({ title, percent, detail, speed, current: app.getVersion(), target: update?.version })})`);
}
let signin = null;      // Remote desktop at the Windows sign-in screen (signin.js)
function makeTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip("Moonbase");
  const menu = () => Menu.buildFromTemplate([
    { label: "Open Moonbase", click: () => show() },
    { label: "Moonbase Browser", click: () => browser && browser.open() },
    { label: "New private window", click: () => browser && browser.openPrivate() },
    { label: "Side panel (explain, control my PC)", accelerator: "CommandOrControl+Alt+Space", registerAccelerator: false, click: () => sidePanel && sidePanel.toggle() },
    { type: "separator" },
    { label: "WhatsApp for Windows", submenu: [
      { label: "Get link code", click: async () => {
        try {
          const code = require(path.join(FILES, "host", "whatsapp-windows")).offer();
          await dialog.showMessageBox({type:"info",title:"Link WhatsApp for Windows",message:code.match(/.{4}/g).join("-"),
            detail:"Open WhatsApp in Moonbase, select Windows app and enter this code within five minutes. Getting a new code replaces the previous link."});
        } catch { dialog.showErrorBox("WhatsApp for Windows","The link code could not be created."); }
      }},
      { label: "Disconnect", click: () => { try { require(path.join(FILES,"host","whatsapp-windows")).revoke(); }
        catch { dialog.showErrorBox("WhatsApp for Windows","The link could not be removed."); } }}
    ]},
    ...(process.platform === "win32" && signin ? [{ label: "Sign-in screen in Remote desktop", type: "checkbox", checked: signin.on(), click: (i) => { const want = i.checked; tray.setContextMenu(menu()); signin.set(want); } }] : []),
    { label: "Start with Windows", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin, click: (i) => { app.setLoginItemSettings({ openAtLogin: i.checked, args: ["--hidden"] }); tray.setContextMenu(menu()); } },
    { label: "Slowdown warnings", type: "checkbox", checked: !health || health.enabled(), click: (i) => { if (health) health.setEnabled(i.checked); } },
    { label: "Clear highlights", click: () => { if (screenHelp) screenHelp.clear(); } },
    { label: "Run self-check", click: () => runSelfTest("tray") },
    { label: "Control center", click: () => { show(); setTimeout(() => win && win.webContents.executeJavaScript("window.openControlCenter && openControlCenter()").catch(() => {}), 400); } },
    ...(update && update.ready ? [{ label: "Restart to update (" + update.version + ")", click: () => installUpdate() }] : []),
    { type: "separator" },
    { label: "Quit Moonbase", click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on("click", () => show());
  makeTray.refresh = () => tray.setContextMenu(menu());
  if (process.platform === "win32" && !signin) signin = require("./signin").create({ exe: path.join(FILES, "host", "native", "MoonbaseSignin.exe"), changed: () => makeTray.refresh(), log: (t) => console.log(t) });
  makeTray.refresh();
}

// ---------- updates (GitHub releases of AlbatrossAssistent.github.io) ----------
// - at every start Moonbase first looks for a new version (a few seconds at most); if there is one, it downloads and installs right
//   there on the updating screen, and opens again by itself
// - while it runs, it looks every 4 hours; a new version downloads in the background. In the tray it installs quietly (and comes back
//   in the tray); with the window open it waits for "Restart to update", or until the window is closed to the tray
const LAST_VER = path.join(DATA, ".last-version");
const canUpdate = () => !!autoUpdater && app.isPackaged && !/win-unpacked/i.test(process.execPath);
// If an update fails (the check, the download, or an install that never happened), this says so: updateError is set to
// { message, version, at } (the page and "Check for updates" can read it), the details go to update-error.log next to the host's
// data, and a notification tells you once per problem. A good update (or a good check) clears it.
let updateError = null;
const UPDATE_LOG = path.join(DATA, "update-error.log"), UPDATE_TARGET = path.join(DATA, ".update-target");
function noteUpdateError(err, version) {
  const message = String((err && err.message) || err || "unknown error").split(/\r?\n/)[0].slice(0, 300);
  const same = updateError && updateError.message === message;
  updateError = { message, version: version || (update && update.version) || "", at: Date.now() };
  try { fs.mkdirSync(DATA, { recursive: true }); fs.appendFileSync(UPDATE_LOG, "[" + new Date().toLocaleString() + "] (running " + app.getVersion() + ") " + message + "\n"); } catch {}
  if (win && !win.isDestroyed()) win.webContents.send("update-error", updateError);
  makeTray.refresh && makeTray.refresh();
  if (!same && Notification.isSupported()) {
    const n = new Notification({ title: "Moonbase couldn't update", body: message + " You are on version " + app.getVersion() + ". Click for the details." });
    n.on("click", () => { try { shell.openPath(UPDATE_LOG); } catch {} }); n.show();
  }
}
const clearUpdateError = () => { updateError = null; if (win && !win.isDestroyed()) win.webContents.send("update-error", null); };
// Keep the host running during app updates (host/hostupdate.js, bridge): before the installer runs, the host moves out of this app's
// folder and keeps answering. True when it did; false (off, an old host, a failure): update the old way, stopping it.
async function moveHost(version) {
  const get = async (p) => (await fetch(PANEL + p, { signal: AbortSignal.timeout(3000) })).json();
  try {
    const st = await get("/pc/hostupdate");
    if (!st || st.bridge !== true) return false;
    const r = await fetch(PANEL + "/pc/hostupdate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "bridge", version }), signal: AbortSignal.timeout(5000) });
    if (!r.ok) return false;
    for (let i = 0; i < 240; i++) {
      await sleep(1000);
      let v = null; try { v = await get("/pc/hostversion"); } catch { continue; }      // away for a moment during the handover
      if (v && v.moved && v.version === version) return true;
      try { if ((await get("/pc/hostupdate")).state === "error") return false; } catch {}
    }
  } catch {}
  return false;
}
function installUpdate(opts = {}) {
  if (!canUpdate() || !(update && update.ready) || installUpdate.busy) return;
  installUpdate.busy = true; quitting = true;
  try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(UPDATE_TARGET, update.version); } catch {}     // checked at the next start: did it really install?
  if (opts.hidden) { try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(HIDDEN_MARK, "1"); } catch {} }
  else showUpdating("Installing update", null, "Moonbase will reopen automatically.");
  // the host started at boot runs with admin rights and holds the install folder; the installer can't end it, ending its task
  // can (this app runs as you, which is enough). The new version starts the host again right after.
  // With the host moved out of the folder (moveHost) none of that is needed: the host before it ends by itself within 2 seconds.
  const go = () => autoUpdater.quitAndInstall(true, true);
  const stopHost = async () => { await freeDesk(update.version, false); execFile("schtasks", ["/End", "/TN", "Burrow host"], { windowsHide: true, timeout: 8000 }, () => setTimeout(go, opts.hidden ? 300 : 1200)); };
  moveHost(update.version).then(async (moved) => { if (!moved) return stopHost(); await Promise.all([sleep(3000), freeDesk(update.version, true)]); go(); }).catch(stopHost);
}
function updateAtStart() {
  if (!canUpdate()) return Promise.resolve(false);
  return new Promise((resolve) => {
    let found = false, timer = 0;
    const end = (v) => { clearTimeout(timer); for (const [e, fn] of on) autoUpdater.removeListener(e, fn); resolve(v); };
    const on = [
      ["update-not-available", () => { clearUpdateError(); end(false); }],
      ["error", (e) => { noteUpdateError(e); end(false); }],
      ["update-available", (i) => {
        found = true; clearTimeout(timer); update = { version: i.version, ready: false };
        if (!hidden) showUpdating("Downloading update", 0);
        timer = setTimeout(() => end(false), 10 * 60e3);
      }],
      ["download-progress", (p) => {
        if (hidden || !update) return;
        const mb = bytes => (bytes / 1e6).toLocaleString(undefined, { maximumFractionDigits: 1 });
        const detail = Number.isFinite(p.transferred) && p.total > 0 ? `${mb(p.transferred)} of ${mb(p.total)} MB` : "";
        const speed = p.bytesPerSecond > 0 ? `${mb(p.bytesPerSecond)} MB/s` : "";
        paintUpdate("Downloading update", p.percent, detail, speed);
      }],
      ["update-downloaded", (i) => { update = { version: i.version, ready: true }; end(true); }],
    ];
    for (const [e, fn] of on) autoUpdater.on(e, fn);
    timer = setTimeout(() => { if (!found) end(false); }, 8000);
    autoUpdater.checkForUpdates().catch((e) => { noteUpdateError(e); end(false); });
  });
}
function startUpdates() {
  if (!canUpdate()) return;
  autoUpdater.autoDownload = true; autoUpdater.autoInstallOnAppQuit = true;
  const tell = () => { if (win && !win.isDestroyed()) win.webContents.send("update", update); makeTray.refresh && makeTray.refresh(); };
  autoUpdater.on("update-available", (i) => { if (!update || update.version !== i.version) update = { version: i.version, ready: false }; tell(); });
  autoUpdater.on("update-downloaded", (i) => {
    update = { version: i.version, ready: true }; tell();
    if (starting) return;                                   // the start takes care of it (updating screen)
    if (!win || win.isDestroyed() || !win.isVisible()) return installUpdate({ hidden: true });    // in the tray: right away, quietly
    if (!quiet() && Notification.isSupported()) { const n = new Notification({ title: "Moonbase " + i.version + " is ready", body: "Click to update now (takes a few seconds), or it updates when you close the window." }); n.on("click", () => installUpdate()); n.show(); }
  });
  autoUpdater.on("error", (e) => noteUpdateError(e));
  autoUpdater.on("update-not-available", () => clearUpdateError());
  // a new version should arrive within minutes, not hours: a look every 5 minutes (one small request to GitHub), and right away
  // when you come back to the window (at most every 2 minutes)
  let lastLook = Date.now();
  const look = () => { if (update && update.ready) return; lastLook = Date.now(); autoUpdater.checkForUpdates().catch((e) => noteUpdateError(e)); };
  setInterval(look, 5 * 60e3);
  app.on("browser-window-focus", () => { if (Date.now() - lastLook > 2 * 60e3) look(); });
  // A downloaded update with the window open used to wait until the window was closed, sometimes for days (and no newer one came
  // meanwhile). Now it installs by itself once nobody uses Moonbase: nothing touched on the PC for 10 minutes, or the window not in
  // front for 20. Never during a remote desktop session. An open window comes back after the update; one in the tray stays there.
  let lastUsed = Date.now();
  setInterval(() => {
    if (win && !win.isDestroyed() && win.isFocused()) lastUsed = Date.now();
    if (!(update && update.ready) || installUpdate.busy || starting) return;
    if (rtc && rtc.active && rtc.active()) return;
    let idle = 0; try { idle = powerMonitor.getSystemIdleTime(); } catch {}
    const away = Date.now() - lastUsed >= 20 * 60e3;
    if (idle < 600 && !away) return;
    console.log("[albatross] installing the waiting update " + update.version + " (" + (idle >= 600 ? "the PC is idle" : "the window isn't in use") + ")");
    installUpdate({ hidden: !(win && !win.isDestroyed() && win.isVisible()) });
  }, 60e3);
}
// ---------- the self-check after every update ----------
// The first time a new version starts, Moonbase runs its self-check (public/selftest.js, the same checks as the developer smoke
// test) in a hidden window with a throwaway in-memory profile: the user's chats, settings and connection are never touched.
// The result goes into selftest.log next to the host's data; if something is broken, a notification says so (click: the log).
// The tray menu can run it any time.
const SELFTEST_LOG = path.join(DATA, "selftest.log");
async function runSelfTest(reason) {
  if (runSelfTest.busy) return null;
  runSelfTest.busy = true;
  const w = new BrowserWindow({
    show: false, width: 1280, height: 800, useContentSize: true,
    webPreferences: { partition: "selftest-" + Date.now(), contextIsolation: false, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, "selftest-preload.js") },
  });
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  let r;
  try {
    await w.loadURL(APP_URL);
    await sleep(2500);
    r = await Promise.race([
      w.webContents.executeJavaScript(`new Promise((ok, no) => { const s = document.createElement("script"); s.src = "selftest.js?t=" + Date.now();
        s.onload = () => window.albatrossSelfTest(window).then(ok, no); s.onerror = () => no(new Error("selftest.js is missing")); document.head.appendChild(s); })`),
      sleep(120e3).then(() => { throw new Error("the self-check didn't finish within 2 minutes"); }),
    ]);
  } catch (e) { r = { checks: [{ name: "self-check ran", ok: false, info: e.message || String(e) }], errors: [] }; }
  finally { if (!w.isDestroyed()) w.destroy(); runSelfTest.busy = false; }
  const bad = r.checks.filter((c) => !c.ok).length + r.errors.length;
  const lines = [`=== ${new Date().toISOString()} · version ${app.getVersion()} · ${reason} · ${bad ? bad + " problem(s)" : "all " + r.checks.length + " checks passed"}`,
    ...r.checks.map((c) => `${c.ok ? "  ok  " : "  FAIL"} ${c.name}${c.ok || !c.info ? "" : " — " + c.info}`), ...r.errors.map((e) => "  ERROR " + e), ""];
  try {
    fs.mkdirSync(DATA, { recursive: true });
    let old = ""; try { old = fs.readFileSync(SELFTEST_LOG, "utf8"); } catch {}
    fs.writeFileSync(SELFTEST_LOG, (old + lines.join("\r\n") + "\r\n").slice(-200e3));   // keeps the newest runs
  } catch {}
  if ((bad || reason === "tray") && (reason === "tray" || !quiet()) && Notification.isSupported()) {
    const n = new Notification({ title: bad ? `Moonbase ${app.getVersion()}: the self-check found ${bad} problem${bad > 1 ? "s" : ""}` : "Moonbase self-check: all good",
      body: bad ? "Something may not work right. Click to see what failed." : `All ${r.checks.length} checks passed.` });
    n.on("click", () => shell.openPath(SELFTEST_LOG));
    n.show();
  }
  return { bad, total: r.checks.length };
}

ipcMain.handle("version", () => ({ app: app.getVersion(), update }));
ipcMain.handle("boot", (_e, on) => setBootStart(on));
ipcMain.handle("update-check", async () => { if (!autoUpdater || !app.isPackaged) return { error: "Updates work in the installed app." }; try { const r = await autoUpdater.checkForUpdates(); return { latest: r && r.updateInfo && r.updateInfo.version, current: app.getVersion(), update, lastError: updateError }; } catch (e) { noteUpdateError(e); return { error: e.message, lastError: updateError }; } });
ipcMain.handle("update-error", () => updateError);
ipcMain.handle("update-install", () => { installUpdate(); return { ok: !!(update && update.ready) }; });

// ---------- help with my screen, and the slowdown warning ----------
// Both are windows in front of every other app, so they live here. Screen help also reads the desktop, which only this app (in
// your signed-in session) can do: the host may run in the background session at boot, where it would see nothing.
let rtc = null, direct = null;
function setUpHelpers() {
  const log = (t) => console.log("[albatross] " + t);
  screenHelp = require("./screenhelp").create({ BrowserWindow, screen, scriptDir: path.join(FILES, "host"), assetsDir: __dirname, log });
  ipcMain.handle("screen-available", () => screenHelp.available());
  ipcMain.handle("screen-look", (_e, opts) => screenHelp.look(opts || {}));
  ipcMain.handle("screen-show", (_e, items, seconds) => screenHelp.show(items, seconds));
  ipcMain.handle("screen-clear", () => { screenHelp.clear(); return true; });
  // the side panel: explain what you pick on the screen, or let the AI work the mouse and keyboard (desktop/sidepanel.js)
  sidePanel = require("./sidepanel").create({ BrowserWindow, screen, ipcMain, desktopCapturer, globalShortcut, assetsDir: __dirname, panel: PANEL, dataDir: DATA, screenHelp,
    input: require("./pcinput").create({ log }), showMain: () => show(), log });
  ipcMain.handle("panel-open", () => { sidePanel.open(); return true; });
  try { globalShortcut.register("CommandOrControl+Alt+Space", () => sidePanel.toggle()); } catch {}
  health = require("./health").create({ BrowserWindow, screen, ipcMain, assetsDir: __dirname, panel: PANEL, dataDir: DATA, showMain: () => show(), quiet, log });
  health.start();
  // the glucose dot: a too-low or too-high reading from the phone, for a few seconds in the corner (desktop/glucose.js)
  try { require("./glucose").create({ BrowserWindow, screen, assetsDir: __dirname, panel: PANEL, quiet, log }).start(); } catch (e) { log("glucose dot: " + e.message); }
  // remote desktop as live video over WebRTC, straight to the other device (desktop/rtc.js); the old pictures stay as the fallback
  // direct connections: devices talk to this PC over WebRTC instead of through the server (desktop/direct.js)
  try { direct = require("./direct").create({ BrowserWindow, ipcMain, assetsDir: __dirname, log }); } catch (e) { log("direct connections: " + e.message); }
  try { rtc = require("./rtc").create({ directConn: direct, BrowserWindow, screen, desktopCapturer, ipcMain, globalShortcut, assetsDir: __dirname, scriptDir: path.join(FILES, "host"), dataDir: DATA, log }); } catch (e) { log("remote desktop video: " + e.message); }
  // Moonbase Browser: Chromium with tabs and Chrome extensions, which the AI can use too (desktop/browser.js). Its link to the host
  // starts now (so the AI can open it); the browser itself only when it's first opened.
  try {
    browser = require("./browser").create({ app, BrowserWindow, WebContentsView, session, ipcMain, Menu, shell, dialog, clipboard, nativeTheme, safeStorage, assetsDir: __dirname, filesDir: FILES, log });
    browser.start();
  } catch (e) { log("browser: " + e.message); }
  ipcMain.handle("browser-open", (_e, url) => (browser ? browser.open(typeof url === "string" ? url.slice(0, 4000) : "") : false));
  // the Browser view docks the browser into this window (rect in CSS pixels, null to hide it), and runs its toolbar through here
  const rectOf = (r) => (r && typeof r === "object" ? { x: +r.x || 0, y: +r.y || 0, w: Math.max(1, +r.w || 0), h: Math.max(1, +r.h || 0), claim: !!r.claim } : null);
  ipcMain.handle("browser-dock", (e, r) => (browser ? browser.dock(BrowserWindow.fromWebContents(e.sender), rectOf(r)) : false));
  ipcMain.handle("browser-do", (_e, p, j) => (browser && /^\/browser\/(nav|tab|menu|shield|vpn|window|private|state)$/.test(String(p)) ? browser.dockDo(String(p), j && typeof j === "object" ? j : {}) : null));
  ipcMain.handle("browser-private", () => (browser ? browser.openPrivate() : false));
  makeTray.refresh && makeTray.refresh();
}
app.whenReady().then(async () => {
  if (SELFTEST_ONLY) {
    const r = (await reachable(PANEL + "/")) ? await runSelfTest("command line") : null;
    if (!r) console.log("selftest: Moonbase isn't running on this PC (" + PANEL + ")");
    else { try { console.log(fs.readFileSync(SELFTEST_LOG, "utf8").split(/\r?\n=== /).pop()); } catch {} }
    return app.exit(r && !r.bad ? 0 : 1);
  }
  // the microphone (voice) and notifications for the app from this PC; nothing for other sites
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => cb(String(d.requestingUrl || wc.getURL()).startsWith(PANEL) && ["media", "notifications", "clipboard-read", "clipboard-sanitized-write", "fullscreen", "keyboardLock"].includes(perm)));
  // the version that ran last time (read before the splash writes the new one): different means this start follows an update
  let prevVer = ""; try { prevVer = fs.readFileSync(LAST_VER, "utf8").trim(); } catch {}
  const justUpdated = !!prevVer && prevVer !== app.getVersion();
  try {
    const target = fs.existsSync(UPDATE_TARGET) ? fs.readFileSync(UPDATE_TARGET, "utf8").trim() : "";
    if (target) { fs.unlinkSync(UPDATE_TARGET); if (target !== app.getVersion()) setTimeout(() => noteUpdateError(new Error("Version " + target + " was downloaded, but it did not install (still on " + app.getVersion() + ")."), target), 6000); }
  } catch {}
  makeTray();
  setUpHelpers();
  registerVaultFiles();
  { const vf = vaultArg(process.argv); if (vf) takeVault(vf); }
  if (app.isPackaged && !/win-unpacked/i.test(process.execPath) && !app.getLoginItemSettings().openAtLogin && !fs.existsSync(path.join(DATA, ".asked-autostart"))) {
    // first start: start with Windows by default (the host is then ready for your phone); can be switched off in the tray menu
    app.setLoginItemSettings({ openAtLogin: true, args: ["--hidden"] });
    fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, ".asked-autostart"), "1");
  }
  if (!hidden) openSplash();
  if (app.isPackaged) writeStartCmd();
  startUpdates();
  step("update", "active"); status("Looking for a new version…");
  const fresh = await updateAtStart();
  starting = false;
  if (fresh) return installUpdate({ hidden });
  step("update", canUpdate() ? "done" : "skip");
  try {
    step("ollama", "active"); status("Checking Ollama…");
    await ensureOllama();
    step("ollama", "done"); step("host", "active"); status("Connecting to Moonbase on this PC…");
    watchDesk();
    await ensureHost();
    step("host", "done");
    if (!hidden) { step("open", "active"); status("Opening…"); openMain(); }
    // after an update (also a quiet one in the tray): check the new version once, in the background
    try { fs.writeFileSync(LAST_VER, app.getVersion()); } catch {}
    if (justUpdated) {
      function announceInstalled() {
        if (quiet()) { setTimeout(announceInstalled, 60000).unref(); return; }
        if (!Notification.isSupported()) return;
        const n = new Notification({ title: "Moonbase updated to " + app.getVersion(), body: "Click to open Moonbase." });
        n.on("click", show); n.show();
      }
      announceInstalled();
      setTimeout(() => runSelfTest("after update from " + prevVer), 8000);
    }
  } catch (e) {
    if (splash && !splash.isDestroyed()) splash.close();
    dialog.showErrorBox("Moonbase", e.message || String(e));
  }
});
app.on("window-all-closed", (e) => { /* keep running in the tray */ });
app.on("before-quit", () => { quitting = true; if (browser) browser.close(); if (rtc) rtc.close(); if (direct) direct.close(); if (sidePanel) { sidePanel.stop(); sidePanel.release(); } });
app.on("will-quit", () => { try { globalShortcut.unregisterAll(); } catch {} });
