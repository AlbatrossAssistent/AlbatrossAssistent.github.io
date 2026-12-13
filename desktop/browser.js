"use strict";
// Moonbase Browser: a real Chromium browser window in the Windows app, with tabs, Chrome extensions (from the Chrome Web Store or a
// folder) and the AI at the wheel.
//  - every tab is a WebContentsView in one window; the tab strip and toolbar are browser.html (browser-ui-preload.js)
//  - extensions: electron-chrome-extensions gives them chrome.tabs, popups, toolbar buttons, context menus; electron-chrome-web-store
//    makes "Add to Chrome" on chromewebstore.google.com work, and keeps store extensions up to date. Every install asks you first.
//  - its own profile (partition persist:moonbase-browser): logins, cookies and history stay here, apart from the Moonbase app
//  - the AI: this connects to the host on this PC (host/appbrowser.js, ws://127.0.0.1:4752, with the key only this Windows account can
//    read) and runs the host's page reading, clicking and typing on the tab you see, through Chromium's debugger. You watch every step;
//    the AI button in the toolbar pauses it. Adding or removing an extension always asks you in a window of this app.
const path = require("path");
const fs = require("fs");
const os = require("os");

const PARTITION = "persist:moonbase-browser";
const UI_PARTITION = "moonbase-browser-ui";
const HOME = "https://www.google.com/";
const LINK_PORT = Number(process.env.ALBATROSS_APPBROWSER_PORT) || 4752;
const KEY_FILE = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Albatross", "appbrowser.key");
const EXT_ID = /^[a-p]{32}$/;
// what the host's page reading listens for (the same as the Chrome extension forwards)
const EVENTS = /^Page\.(frameStartedLoading|frameStoppedLoading|loadEventFired|javascriptDialogOpening|javascriptDialogClosed|screencastFrame)$/;

function create({ app, BrowserWindow, WebContentsView, session, ipcMain, Menu, shell, dialog, clipboard, nativeTheme, assetsDir, filesDir, log }) {
  const STORE_FILE = path.join(app.getPath("userData"), "moonbase-browser.json");
  const EXT_DIR = path.join(app.getPath("userData"), "Browser extensions");
  let store = { unpacked: [], perms: {}, session: [] };
  try { store = { ...store, ...JSON.parse(fs.readFileSync(STORE_FILE, "utf8")) }; } catch {}
  const save = () => { try { fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2)); } catch {} };

  let ses = null, exts = null, webStore = null, ready = null;
  let win = null, tabs = [], active = 0, top = 84, overlay = false, htmlFull = false, closed = [];
  const downloads = new Set();
  const ui = { download: null, find: null };
  const X = () => ses.extensions || ses;    // Electron 36+ has session.extensions

  // ---------- the profile, extensions and the Web Store (once, the first time it's needed) ----------
  function init() {
    if (ready) return ready;
    ready = (async () => {
      ses = session.fromPartition(PARTITION);
      // look like the Chrome it is: sites treat unknown browsers differently
      ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|albatross-desktop|Albatross|Moonbase)\/\S+/gi, ""));
      const { ElectronChromeExtensions } = require("electron-chrome-extensions");
      exts = new ElectronChromeExtensions({
        session: ses,
        createTab: async (d) => { await openWindow(); const t = newTab(d.url || HOME, d.active !== false); return [t.wc, win]; },
        selectTab: (wc) => { const t = byWc(wc); if (t) select(t.id); },
        removeTab: (wc) => { const t = byWc(wc); if (t) closeTab(t.id); },
        createWindow: async (d) => { await openWindow(); for (const u of [].concat(d.url || HOME)) newTab(u, true); return win; },
        removeWindow: (w) => { if (w === win) win.close(); },
      });
      ElectronChromeExtensions.handleCRXProtocol(session.fromPartition(UI_PARTITION));     // the extension icons in the toolbar
      webStore = require("electron-chrome-web-store");
      await webStore.installChromeWebStore({
        session: ses, extensionsPath: EXT_DIR, autoUpdate: true,
        beforeInstall: async (d) => ({ action: (await confirmExt("add", d.localizedName || d.id, d.browserWindow)) ? "allow" : "deny" }),
      }).catch((e) => log("browser: web store: " + e.message));
      for (const dir of store.unpacked) { try { await X().loadExtension(dir, { allowFileAccess: true }); } catch (e) { log("browser: extension " + dir + ": " + e.message); } }
      ses.on("will-download", onDownload);
      ses.setPermissionRequestHandler(onPermission);
      ses.setPermissionCheckHandler((_wc, perm, origin) => ALWAYS.has(perm) || store.perms[origin + "|" + perm] === true || /^chrome-extension:/.test(origin || ""));
      ses.extensions?.on?.("extension-loaded", () => paint());
      ses.extensions?.on?.("extension-unloaded", () => paint());
    })();
    return ready;
  }

  // ---------- the window ----------
  const dark = () => nativeTheme.shouldUseDarkColors;
  const bar = () => (dark() ? { color: "#1c1c1e", symbolColor: "#f5f5f7", height: 40 } : { color: "#f2f2f7", symbolColor: "#1d1d1f", height: 40 });
  async function openWindow(show = true) {
    await init();
    if (win && !win.isDestroyed()) { if (show) { if (win.isMinimized()) win.restore(); win.show(); } return win; }
    win = new BrowserWindow({
      width: 1280, height: 860, minWidth: 420, minHeight: 300, title: "Moonbase Browser", icon: path.join(assetsDir, "icon.png"), show: false,
      backgroundColor: dark() ? "#1c1c1e" : "#f2f2f7", titleBarStyle: "hidden", titleBarOverlay: bar(), autoHideMenuBar: true,
      webPreferences: { partition: UI_PARTITION, contextIsolation: true, sandbox: false, preload: path.join(assetsDir, "browser-ui-preload.js") },
    });
    win.removeMenu();
    const w = win;
    w.loadFile(path.join(assetsDir, "browser.html"));
    w.webContents.on("will-navigate", (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("before-input-event", (e, i) => { if (keys(i)) e.preventDefault(); });
    w.once("ready-to-show", () => { if (show) w.show(); else w.showInactive(); });
    w.on("resize", layout);
    w.on("enter-full-screen", layout); w.on("leave-full-screen", layout);
    w.on("close", () => { store.session = tabs.map((t) => t.wc.getURL()).filter((u) => /^https?:/.test(u)).slice(0, 30); save(); });
    w.on("closed", () => { for (const t of tabs) { try { exts.removeTab(t.wc); } catch {} try { t.wc.close(); } catch {} } tabs = []; active = 0; win = null; htmlFull = false; linkState(); });
    const theme = () => { if (!w.isDestroyed()) { try { w.setTitleBarOverlay(bar()); } catch {} w.setBackgroundColor(bar().color); } };
    nativeTheme.on("updated", theme); w.on("closed", () => nativeTheme.off("updated", theme));
    return w;
  }
  const cur = () => tabs.find((t) => t.id === active) || null;
  const byWc = (wc) => tabs.find((t) => t.wc === wc) || null;
  function layout() {
    if (!win || win.isDestroyed()) return;
    const [w, h] = win.getContentSize(), y = htmlFull ? 0 : top;
    for (const t of tabs) {
      const on = t.id === active && !overlay;
      t.view.setVisible(on);
      if (on) t.view.setBounds({ x: 0, y, width: w, height: Math.max(0, h - y) });
    }
  }

  // ---------- tabs ----------
  function newTab(url, activate = true, at) {
    const view = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, spellcheck: true } });
    const wc = view.webContents;
    const t = { id: wc.id, view, wc, favicon: "", crashed: false };
    if (at == null) { const i = tabs.findIndex((x) => x.id === active); tabs.splice(i < 0 ? tabs.length : i + 1, 0, t); } else tabs.splice(at, 0, t);
    win.contentView.addChildView(view);
    exts.addTab(wc, win);
    wc.setWindowOpenHandler(({ url: u, disposition, features }) => {
      // a sign-in or payment popup (window.open with a size): a small window of its own, so the site can talk to it
      if (disposition === "new-window" && features) return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true } } };
      newTab(u, disposition !== "background-tab"); return { action: "deny" };
    });
    wc.on("did-create-window", (child) => { try { exts.addTab(child.webContents, child); } catch {} child.removeMenu(); });
    wc.on("before-input-event", (e, i) => { if (keys(i, t)) e.preventDefault(); });
    wc.on("context-menu", (_e, p) => contextMenu(t, p));
    for (const ev of ["did-start-loading", "did-stop-loading", "did-navigate", "did-navigate-in-page", "page-title-updated", "audio-state-changed", "media-started-playing", "media-paused"]) wc.on(ev, () => { if (ev === "did-start-loading") t.crashed = false; paint(); linkState(); });
    wc.on("page-favicon-updated", (_e, icons) => { t.favicon = (icons || [])[0] || ""; paint(); });
    wc.on("found-in-page", (_e, r) => { if (t.id === active) { ui.find = { ...(ui.find || {}), matches: r.matches, at: r.activeMatchOrdinal }; paint(); } });
    wc.on("enter-html-full-screen", () => { htmlFull = true; win.setFullScreen(true); layout(); paint(); });
    wc.on("leave-html-full-screen", () => { htmlFull = false; win.setFullScreen(false); layout(); paint(); });
    wc.on("render-process-gone", () => { t.crashed = true; paint(); });
    wc.on("zoom-changed", (_e, dir) => zoom(dir === "in" ? 1 : -1, t));
    wc.loadURL(url || HOME).catch(() => {});
    if (activate || !active) select(t.id); else { layout(); paint(); }
    return t;
  }
  function select(id) {
    const t = tabs.find((x) => x.id === id); if (!t) return;
    if (ai.tab && ai.tab !== id) detachAi();
    active = id; ui.find = null;
    try { exts.selectTab(t.wc); } catch {}
    layout(); paint(); linkState();
    if (!overlay) t.wc.focus();
  }
  function closeTab(id) {
    const i = tabs.findIndex((x) => x.id === id); if (i < 0) return;
    const t = tabs[i];
    const u = t.wc.getURL(); if (/^https?:/.test(u)) closed = [u, ...closed].slice(0, 20);
    if (ai.tab === id) detachAi();
    tabs.splice(i, 1);
    try { exts.removeTab(t.wc); } catch {}
    try { win.contentView.removeChildView(t.view); } catch {}
    try { t.wc.close(); } catch {}
    if (!tabs.length) { win.close(); return; }
    if (active === id) select(tabs[Math.min(i, tabs.length - 1)].id); else { paint(); linkState(); }
  }
  const tabInfo = (t) => ({ id: t.id, title: t.wc.getTitle() || t.wc.getURL(), url: t.wc.getURL(), active: t.id === active });

  // ---------- what the toolbar shows ----------
  function snapshot() {
    const t = cur(), nav = t && t.wc.navigationHistory;
    return {
      tabs: tabs.map((x) => ({ id: x.id, title: x.wc.getTitle() || "New tab", url: x.wc.getURL(), favicon: x.favicon, loading: x.wc.isLoading(), audible: x.wc.isCurrentlyAudible(), muted: x.wc.isAudioMuted(), crashed: x.crashed, ai: ai.tab === x.id })),
      active, url: t ? t.wc.getURL() : "", loading: !!(t && t.wc.isLoading()),
      back: !!(nav && nav.canGoBack()), fwd: !!(nav && nav.canGoForward()),
      zoom: t ? Math.round(t.wc.getZoomFactor() * 100) : 100, full: htmlFull,
      ai: { linked: link.open, paused: ai.paused, tab: ai.tab, busy: Date.now() - ai.at < 4000 },
      download: ui.download, find: ui.find, dark: dark(),
    };
  }
  let paintT = 0;
  function paint() {
    if (!win || win.isDestroyed() || paintT) return;
    paintT = setTimeout(() => { paintT = 0; if (win && !win.isDestroyed()) win.webContents.send("mbb-state", snapshot()); }, 30);
  }

  // ---------- the toolbar's requests ----------
  ipcMain.handle("mbb", async (e, cmd, a = {}) => {
    if (!win || e.sender !== win.webContents) return null;
    const t = cur();
    switch (cmd) {
      case "state": return snapshot();
      case "layout": top = Math.max(0, Math.min(200, Number(a.top) || 84)); layout(); return true;
      case "overlay": overlay = !!a.on; layout(); if (!overlay && cur()) cur().wc.focus(); return true;
      case "go": if (t) t.wc.loadURL(fixUrl(a.text)).catch(() => {}); t && t.wc.focus(); return true;
      case "back": t && t.wc.navigationHistory.goBack(); return true;
      case "forward": t && t.wc.navigationHistory.goForward(); return true;
      case "reload": if (t) { if (t.wc.isLoading()) t.wc.stop(); else if (a.hard) t.wc.reloadIgnoringCache(); else t.wc.reload(); } return true;
      case "newtab": newTab(a.url || HOME, true); return true;
      case "select": select(Number(a.id)); return true;
      case "close": closeTab(Number(a.id)); return true;
      case "move": { const i = tabs.findIndex((x) => x.id === Number(a.id)); if (i >= 0) { const [m] = tabs.splice(i, 1); tabs.splice(Math.max(0, Math.min(tabs.length, Number(a.to))), 0, m); paint(); } return true; }
      case "mute": { const m = tabs.find((x) => x.id === Number(a.id)); if (m) { m.wc.setAudioMuted(!m.wc.isAudioMuted()); paint(); } return true; }
      case "tabmenu": tabMenu(Number(a.id)); return true;
      case "menu": mainMenu(a.x, a.y); return true;
      case "zoom": zoom(a.dir, t); return true;
      case "find": find(a); return true;
      case "download-show": if (downloads.has(a.path)) shell.showItemInFolder(a.path); return true;
      case "download-clear": ui.download = null; paint(); return true;
      case "ai": ai.paused = !ai.paused; if (ai.paused) detachAi(); paint(); linkState(); return true;
      case "extensions": return listExtensions();
      case "ext-remove": return removeExtension(a.id, false);
      case "ext-options": { const x = X().getExtension(a.id); const o = x && (x.manifest.options_ui?.page || x.manifest.options_page); if (o) { newTab(x.url + o, true); } return true; }
      case "ext-load": return loadUnpacked();
      case "store": newTab("https://chromewebstore.google.com/", true); return true;
    }
    return null;
  });

  function keys(i, t) {
    if (i.type !== "keyDown") return false;
    const c = i.control || i.meta, k = i.key.length === 1 ? i.key.toLowerCase() : i.key, tab = t || cur();
    const send = (what) => win && win.webContents.send("mbb-key", what);
    if (c && k === "t" && !i.shift) { newTab(HOME, true); send("address"); return true; }
    if (c && k === "t" && i.shift) { if (closed.length) newTab(closed.shift(), true); return true; }
    if (c && (k === "w" || k === "F4")) { if (tab) closeTab(tab.id); return true; }
    if ((c && k === "l") || (i.alt && k === "d") || k === "F6") { send("address"); return true; }
    if ((c && k === "r") || k === "F5") { if (tab) (i.shift || c && k === "F5") ? tab.wc.reloadIgnoringCache() : tab.wc.reload(); return true; }
    if (c && k === "Tab") { const n = tabs.findIndex((x) => x.id === active) + (i.shift ? -1 : 1); if (tabs.length) select(tabs[(n + tabs.length) % tabs.length].id); return true; }
    if (c && /^[1-9]$/.test(k)) { const x = k === "9" ? tabs[tabs.length - 1] : tabs[Number(k) - 1]; if (x) select(x.id); return true; }
    if (i.alt && k === "ArrowLeft") { tab && tab.wc.navigationHistory.goBack(); return true; }
    if (i.alt && k === "ArrowRight") { tab && tab.wc.navigationHistory.goForward(); return true; }
    if (c && k === "f") { send("find"); return true; }
    if (c && (k === "+" || k === "=")) { zoom(1, tab); return true; }
    if (c && k === "-") { zoom(-1, tab); return true; }
    if (c && k === "0") { zoom(0, tab); return true; }
    if (k === "F11") { if (htmlFull && tab) tab.wc.executeJavaScript("document.exitFullscreen && document.exitFullscreen()").catch(() => {}); else win.setFullScreen(!win.isFullScreen()); return true; }
    if (k === "F12" || (c && i.shift && k === "i")) { tab && tab.wc.toggleDevTools(); return true; }
    if (k === "Escape" && ui.find && t) { find({ stop: true }); send("find-close"); return false; }
    return false;
  }
  function zoom(dir, t) {
    if (!t) return;
    const steps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
    const f = t.wc.getZoomFactor(), i = steps.findIndex((s) => s >= f - 0.001);
    t.wc.setZoomFactor(dir === 0 ? 1 : steps[Math.max(0, Math.min(steps.length - 1, (i < 0 ? 7 : i) + (dir > 0 ? 1 : -1)))]);
    paint();
  }
  function find(a) {
    const t = cur(); if (!t) return;
    if (a.stop || !a.text) { t.wc.stopFindInPage("clearSelection"); ui.find = a.stop ? null : { text: "", matches: 0, at: 0 }; paint(); return; }
    const again = ui.find && ui.find.text === a.text;
    ui.find = { text: a.text, matches: ui.find?.matches || 0, at: ui.find?.at || 0 };
    t.wc.findInPage(a.text, { forward: a.back ? false : true, findNext: !again });
  }
  function fixUrl(s) {
    s = String(s || "").trim(); if (!s) return HOME;
    if (/^(https?|file|chrome-extension):/i.test(s) || /^about:blank$/i.test(s)) return s;
    if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(s)) return "http://" + s;
    if (!/\s/.test(s) && /^[^/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(s)) return "https://" + s;
    return "https://www.google.com/search?q=" + encodeURIComponent(s);
  }

  // ---------- menus ----------
  function contextMenu(t, p) {
    const wc = t.wc, items = [];
    if (p.misspelledWord) { for (const s of (p.dictionarySuggestions || []).slice(0, 5)) items.push({ label: s, click: () => wc.replaceMisspelling(s) }); if (items.length) items.push({ type: "separator" }); }
    if (p.linkURL) items.push({ label: "Open link in new tab", click: () => newTab(p.linkURL, false) }, { label: "Copy link address", click: () => clipboard.writeText(p.linkURL) }, { type: "separator" });
    if (p.mediaType === "image" && p.srcURL) items.push({ label: "Open image in new tab", click: () => newTab(p.srcURL, false) }, { label: "Save image as…", click: () => wc.downloadURL(p.srcURL) }, { label: "Copy image", click: () => wc.copyImageAt(p.x, p.y) }, { label: "Copy image address", click: () => clipboard.writeText(p.srcURL) }, { type: "separator" });
    if (p.isEditable) items.push({ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }, { type: "separator" });
    else if (p.selectionText) items.push({ role: "copy" }, { label: `Search Google for “${p.selectionText.trim().slice(0, 30)}${p.selectionText.trim().length > 30 ? "…" : ""}”`, click: () => newTab("https://www.google.com/search?q=" + encodeURIComponent(p.selectionText.trim()), true) }, { type: "separator" });
    if (!p.linkURL && !p.isEditable && !p.selectionText && p.mediaType !== "image") items.push({ label: "Back", enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() }, { label: "Forward", enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() }, { label: "Reload", click: () => wc.reload() }, { type: "separator" });
    let extra = []; try { extra = exts.getContextMenuItems(wc, p); } catch {}
    const { MenuItem } = require("electron");
    const menu = Menu.buildFromTemplate(items);
    for (const m of extra) menu.append(m);
    if (extra.length) menu.append(new MenuItem({ type: "separator" }));
    menu.append(new MenuItem({ label: "Inspect", click: () => wc.inspectElement(p.x, p.y) }));
    menu.popup({ window: win });
  }
  function tabMenu(id) {
    const t = tabs.find((x) => x.id === id); if (!t) return;
    Menu.buildFromTemplate([
      { label: "New tab to the right", click: () => newTab(HOME, true, tabs.indexOf(t) + 1) },
      { label: "Reload", click: () => t.wc.reload() },
      { label: "Duplicate", click: () => newTab(t.wc.getURL(), true, tabs.indexOf(t) + 1) },
      { label: t.wc.isAudioMuted() ? "Unmute site" : "Mute site", click: () => { t.wc.setAudioMuted(!t.wc.isAudioMuted()); paint(); } },
      { type: "separator" },
      { label: "Close tab", click: () => closeTab(id) },
      { label: "Close other tabs", enabled: tabs.length > 1, click: () => { for (const x of tabs.filter((x) => x.id !== id)) closeTab(x.id); } },
      { label: "Reopen closed tab", enabled: closed.length > 0, click: () => newTab(closed.shift(), true) },
    ]).popup({ window: win });
  }
  function mainMenu(x, y) {
    const t = cur();
    Menu.buildFromTemplate([
      { label: "New tab", accelerator: "Ctrl+T", click: () => newTab(HOME, true) },
      { label: "Reopen closed tab", accelerator: "Ctrl+Shift+T", enabled: closed.length > 0, click: () => newTab(closed.shift(), true) },
      { type: "separator" },
      { label: "Find on page…", accelerator: "Ctrl+F", click: () => win.webContents.send("mbb-key", "find") },
      { label: "Zoom in", accelerator: "Ctrl+Plus", click: () => zoom(1, t) },
      { label: "Zoom out", accelerator: "Ctrl+-", click: () => zoom(-1, t) },
      { label: "Actual size", accelerator: "Ctrl+0", click: () => zoom(0, t) },
      { label: "Full screen", accelerator: "F11", click: () => win.setFullScreen(!win.isFullScreen()) },
      { type: "separator" },
      { label: "Extensions", click: () => win.webContents.send("mbb-key", "extensions") },
      { label: "Chrome Web Store", click: () => newTab("https://chromewebstore.google.com/", true) },
      { label: "Downloads folder", click: () => shell.openPath(app.getPath("downloads")) },
      { type: "separator" },
      { label: "Developer tools", accelerator: "F12", enabled: !!t, click: () => t && t.wc.toggleDevTools() },
      { label: "Clear browsing data…", click: clearData },
    ]).popup({ window: win, x: Math.round(x || 0), y: Math.round(y || 0) });
  }
  async function clearData() {
    const r = await dialog.showMessageBox(win, { type: "warning", buttons: ["Clear everything", "Cancel"], defaultId: 1, cancelId: 1, title: "Clear browsing data", message: "Clear history, cookies, sign-ins and cached files of Moonbase Browser?", detail: "You'll be signed out of every site in this browser. Extensions stay." });
    if (r.response !== 0) return;
    await ses.clearStorageData(); await ses.clearCache();
    for (const t of tabs) t.wc.navigationHistory.clear();
    paint();
  }

  // ---------- downloads and permissions ----------
  function onDownload(_e, item) {
    const dir = app.getPath("downloads"), name = item.getFilename().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") || "download";
    const ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
    let p = path.join(dir, name); for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${stem} (${i})${ext}`);
    item.setSavePath(p); downloads.add(p);
    ui.download = { name: path.basename(p), path: p, state: "progressing", pct: 0 }; paint();
    item.on("updated", () => { const tot = item.getTotalBytes(); if (ui.download && ui.download.path === p) { ui.download.pct = tot ? Math.round(item.getReceivedBytes() / tot * 100) : -1; paint(); } });
    item.once("done", (_e2, state) => { if (ui.download && ui.download.path === p) { ui.download.state = state; paint(); } });
  }
  const ALWAYS = new Set(["fullscreen", "pointerLock", "clipboard-sanitized-write", "keyboardLock"]);
  const ASK = { media: "use your camera and microphone", geolocation: "know your location", notifications: "show notifications", "clipboard-read": "see text and images you copied", midiSysex: "use your MIDI devices", "idle-detection": "know when you're away", "speaker-selection": "choose your speakers" };
  async function onPermission(wc, perm, cb, d) {
    if (ALWAYS.has(perm)) return cb(true);
    let origin = ""; try { origin = new URL(d.requestingUrl || wc.getURL()).origin; } catch {}
    if (/^chrome-extension:/.test(origin) && (perm === "notifications" || perm === "clipboard-read")) return cb(true);
    if (!ASK[perm] || !origin || origin === "null") return cb(false);
    const k = origin + "|" + perm;
    if (k in store.perms) return cb(store.perms[k]);
    const r = await dialog.showMessageBox(win, { type: "question", buttons: ["Allow", "Block"], defaultId: 0, cancelId: 1, title: "Moonbase Browser", message: `${new URL(origin).host} wants to ${ASK[perm]}`, checkboxLabel: "Remember for this site", checkboxChecked: true });
    const ok = r.response === 0;
    if (r.checkboxChecked) { store.perms[k] = ok; save(); }
    cb(ok);
  }

  // ---------- extensions ----------
  function listExtensions() {
    if (!ses) return [];
    return X().getAllExtensions().map((x) => {
      const m = x.manifest || {}, sizes = Object.keys(m.icons || {}).map(Number).sort((a, b) => b - a), file = sizes.length ? m.icons[sizes.find((s) => s <= 64) || sizes[sizes.length - 1]] : "";
      let icon = ""; try { if (file) icon = "data:image/png;base64," + fs.readFileSync(path.join(x.path, file)).toString("base64"); } catch {}
      const msg = (s) => String(s || "").startsWith("__MSG_") ? x.name : String(s || "");
      return { id: x.id, name: x.name, version: x.version, description: msg(m.description).slice(0, 200), icon, options: !!(m.options_ui?.page || m.options_page), unpacked: store.unpacked.includes(x.path) };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }
  async function confirmExt(kind, name, parent) {
    const add = kind === "add";
    const r = await dialog.showMessageBox(parent && !parent.isDestroyed() ? parent : win && !win.isDestroyed() ? win : undefined, {
      type: "question", buttons: [add ? "Add extension" : "Remove", "Cancel"], defaultId: 1, cancelId: 1, title: "Moonbase Browser",
      message: `${add ? "Add" : "Remove"} “${name}”${add ? " to Moonbase Browser" : ""}?`,
      detail: add ? "An extension can read and change the pages you visit in this browser. Only add extensions you trust." : "It is removed from Moonbase Browser with its settings.",
    });
    return r.response === 0;
  }
  async function installExtension(spec, askedByAi) {
    await init();
    const id = (String(spec || "").match(/[a-p]{32}/) || [])[0];
    if (!id || !EXT_ID.test(id)) throw new Error("Give the extension's Chrome Web Store address or its 32-letter id.");
    if (X().getExtension(id)) return { already: true, extensions: listExtensions() };
    await openWindow(!askedByAi);
    // the name for the question: from the store page's title when we can, else the id
    let name = id;
    try { const r = await fetch("https://chromewebstore.google.com/detail/" + id, { signal: AbortSignal.timeout(8000) }); const h = await r.text(); const m = /<title>([^<]+?)(?: - Chrome Web Store)?<\/title>/i.exec(h); if (m) name = m[1].trim(); } catch {}
    if (!(await confirmExt("add", name + (askedByAi ? " (the AI asks to add it)" : "")))) throw new Error("The user declined adding the extension.");
    await webStore.installExtension(id, { session: ses, extensionsPath: EXT_DIR });
    paint();
    return { installed: name, extensions: listExtensions() };
  }
  async function removeExtension(id, askedByAi) {
    await init();
    const x = X().getExtension(String(id || ""));
    if (!x) throw new Error("No extension with that id is installed.");
    if (!(await confirmExt("remove", x.name + (askedByAi ? " (the AI asks to remove it)" : "")))) return askedByAi ? Promise.reject(new Error("The user kept the extension.")) : listExtensions();
    if (store.unpacked.includes(x.path)) { X().removeExtension(x.id); store.unpacked = store.unpacked.filter((p) => p !== x.path); save(); }
    else await webStore.uninstallExtension(x.id, { session: ses, extensionsPath: EXT_DIR });
    paint();
    return listExtensions();
  }
  async function loadUnpacked() {
    const r = await dialog.showOpenDialog(win, { title: "Load an unpacked extension (the folder with manifest.json)", properties: ["openDirectory"] });
    if (r.canceled || !r.filePaths[0]) return listExtensions();
    const dir = r.filePaths[0];
    if (!fs.existsSync(path.join(dir, "manifest.json"))) { dialog.showErrorBox("Moonbase Browser", "That folder has no manifest.json: choose the extension's own folder."); return listExtensions(); }
    let name = path.basename(dir); try { name = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).name || name; } catch {}
    if (!(await confirmExt("add", name))) return listExtensions();
    try { await X().loadExtension(dir, { allowFileAccess: true }); if (!store.unpacked.includes(dir)) { store.unpacked.push(dir); save(); } }
    catch (e) { dialog.showErrorBox("Moonbase Browser", "The extension didn't load: " + e.message); }
    return listExtensions();
  }

  // ---------- the AI ----------
  const ai = { tab: 0, paused: false, at: 0 };
  let busyT = 0;
  const touch = () => { ai.at = Date.now(); paint(); clearTimeout(busyT); busyT = setTimeout(paint, 4200); };
  function aiTab() { const t = cur(); if (!t) throw new Error("Moonbase Browser has no tab open: open a page first (browser_open)."); return t; }
  async function attachAi(t) {
    if (ai.tab === t.id && t.wc.debugger.isAttached()) return;
    if (ai.tab && ai.tab !== t.id) detachAi();
    if (!t.wc.debugger.isAttached()) {
      try { t.wc.debugger.attach("1.3"); } catch (e) { throw new Error("Couldn't take over the tab (close its developer tools first): " + e.message); }
    }
    if (!t.hooked) {     // once per tab: the events the host's page reading needs, and noticing when the debugger lets go
      t.hooked = true;
      t.wc.debugger.on("message", (_e, method, params) => { if (ai.tab === t.id && EVENTS.test(method)) link.send({ type: "event", method, params }); });
      t.wc.debugger.on("detach", () => { if (ai.tab === t.id) { ai.tab = 0; paint(); linkState(); } });
    }
    ai.tab = t.id;
    t.wc.setBackgroundThrottling(false);      // keeps working while the window is behind others
    await t.wc.debugger.sendCommand("Page.enable");
    linkState(); paint();
  }
  function detachAi() {
    const t = tabs.find((x) => x.id === ai.tab);
    ai.tab = 0;
    if (t) { try { t.wc.debugger.detach(); } catch {} try { t.wc.setBackgroundThrottling(true); } catch {} }
    paint();
  }
  const settle = (wc, ms = 20000) => new Promise((res) => {
    let done = false; const fin = () => { if (done) return; done = true; clearTimeout(tm); wc.off("did-stop-loading", fin); setTimeout(res, 150); };
    const tm = setTimeout(fin, ms); wc.on("did-stop-loading", fin);
    setTimeout(() => { if (!wc.isLoading()) fin(); }, 400);
  });
  const vp = () => { const t = cur(); if (!t) return null; const b = t.view.getBounds(); return { w: b.width || 1280, h: b.height || 800 }; };
  async function forAi(m) {
    if (m.type === "control") {
      if (m.action === "pause") { ai.paused = true; detachAi(); }
      else if (m.action === "resume") ai.paused = false;
      else if (m.action === "detach") detachAi();
      else if (m.action === "show") await openBrowser("");
      paint(); linkState(); return { paused: ai.paused };
    }
    if (m.type === "extensions") {
      if (m.action === "list") return { extensions: listExtensions() };
      if (m.action === "install") return installExtension(m.ext || m.query, true);
      if (m.action === "remove") return { extensions: await removeExtension(m.ext, true) };
      throw new Error("Unknown extensions action (list, install or remove).");
    }
    if (m.type === "tabs" && m.action === "list") return { tabs: tabs.map(tabInfo), active };
    if (ai.paused) throw new Error("The AI is paused in Moonbase Browser. Resume it there (the AI button in its toolbar).");
    if (m.type === "open" || m.type === "newtab") {
      const fresh = !win || win.isDestroyed();
      await openWindow(false);
      let t = fresh ? null : cur();
      if (!t || m.type === "newtab") t = newTab(m.url, true); else t.wc.loadURL(m.url).catch(() => {});
      touch(); await attachAi(t); await settle(t.wc); touch(); linkState();
      return { tab: tabInfo(t), vp: vp() };
    }
    if (m.type === "tabs") {
      await openWindow(false);
      const pick = () => tabs.find((x) => x.id === Number(m.tab)) || (m.index != null ? tabs[Number(m.index)] : null);
      if (m.action === "new") { const t = newTab(fixUrl(m.url), true); await settle(t.wc); }
      else if (m.action === "switch") { const t = pick(); if (!t) throw new Error("No such tab: list the tabs first."); select(t.id); }
      else if (m.action === "close") { const t = pick(); if (!t) throw new Error("No such tab: list the tabs first."); closeTab(t.id); }
      else throw new Error("Unknown tab action (list, new, switch or close).");
      touch(); return { tabs: tabs.map(tabInfo), active };
    }
    if (m.type === "console") {
      const t = aiTab(); await attachAi(t);
      const { readTabConsole } = require(path.join(filesDir, "extension", "console-log.js"));
      return readTabConsole((method, params) => t.wc.debugger.sendCommand(method, params || {}), (cb) => {
        const h = (_e, method, params) => cb(method, params || {}); t.wc.debugger.on("message", h); return () => t.wc.debugger.off("message", h);
      });
    }
    if (m.type === "cdp") {
      const t = aiTab(); await attachAi(t);
      // the Browser view's mirror polls and acks pictures all the time: only real steps light up the AI badge
      if (!/^Page\.(screencastFrameAck|startScreencast|stopScreencast|getNavigationHistory)$/.test(m.method)) touch();
      return (await t.wc.debugger.sendCommand(m.method, m.params || {})) || {};
    }
    throw new Error("Unknown request");
  }

  // you open it (tray, the app, Settings): the last session's tabs come back; with an address, that page in a new tab.
  // (A window the AI opens starts with just its own tab.)
  async function openBrowser(url) {
    const fresh = !win || win.isDestroyed();
    await openWindow(true);
    if (url) newTab(fixUrl(url), true);
    else if (fresh) { const s = store.session.length ? store.session : [HOME]; s.forEach((u, i) => newTab(u, i === 0)); }
    else if (!tabs.length) newTab(HOME, true);
    return true;
  }

  // ---------- the link to the host ----------
  const link = { ws: null, open: false, timer: 0, send: (o) => { if (link.ws && link.open) { try { link.ws.send(JSON.stringify(o)); } catch {} } } };
  function stateMsg() { const t = cur(); return { open: !!(win && !win.isDestroyed()), paused: ai.paused, tab: t ? tabInfo(t) : null, tabs: tabs.map(tabInfo), vp: vp() }; }
  let stateT = 0;
  function linkState() { if (stateT) return; stateT = setTimeout(() => { stateT = 0; link.send({ type: "state", ...stateMsg() }); }, 50); }
  function connect() {
    clearTimeout(link.timer);
    if (link.ws || typeof WebSocket !== "function") return;
    let key = ""; try { key = fs.readFileSync(KEY_FILE, "utf8").trim(); } catch {}
    if (!key) { link.timer = setTimeout(connect, 5000); return; }
    const ws = new WebSocket("ws://127.0.0.1:" + LINK_PORT);
    link.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: "hello", key, version: app.getVersion(), ua: ses ? ses.getUserAgent() : "", ...stateMsg() }));
    ws.onmessage = async (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === "welcome") { link.open = true; paint(); return; }
      if (m.type === "denied") { log("browser: the host didn't accept the key"); return; }
      if (!m.id) return;
      try { link.send({ id: m.id, ok: true, result: await forAi(m) }); }
      catch (err) { link.send({ id: m.id, ok: false, error: String((err && err.message) || err) }); }
    };
    ws.onclose = () => { if (link.ws === ws) { link.ws = null; link.open = false; detachAi(); paint(); link.timer = setTimeout(connect, 3000); } };
    ws.onerror = () => {};
  }

  return {
    // the link to the host starts with the app; the browser itself (profile, extensions) only when it's first opened
    start() { connect(); },
    open: openBrowser,
    close() { clearTimeout(link.timer); try { link.ws && link.ws.close(); } catch {} if (win && !win.isDestroyed()) win.close(); },
  };
}
module.exports = { create };
