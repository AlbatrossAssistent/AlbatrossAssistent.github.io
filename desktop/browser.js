"use strict";
// Moonbase Browser: a real Chromium browser in the Windows app, with tabs, Chrome extensions (from the Chrome Web Store or a folder),
// protection from tracking, and the AI at the wheel.
//  - every tab is a WebContentsView. The browser's tabs live in its own window (tab strip and toolbar: browser.html), or docked into
//    Moonbase's side panel (the Browser view hands over where it is on the screen: dock()); they move between the two as you open them
//  - private windows: each has a profile in memory only (nothing is written to disk) and is wiped when it closes; no extensions, no AI
//  - extensions: electron-chrome-extensions gives them chrome.tabs, popups, toolbar buttons, context menus; electron-chrome-web-store
//    makes "Add to Chrome" on chromewebstore.google.com work, and keeps store extensions up to date. Every install asks you first.
//  - not tracked: trackers and ads blocked (Ghostery's open-source blocker and its lists), a private search engine (DuckDuckGo unless
//    you pick another), no cookies sent to third parties, "Global Privacy Control" and "Do Not Track" on every request, tracking
//    parameters (utm_, fbclid, gclid ...) taken off links, and encrypted DNS (Quad9), so the network doesn't see which sites you look up
//  - its own profile (partition persist:moonbase-browser): logins, cookies and history stay here, apart from the Moonbase app. In the
//    installed app cookies are encrypted with Windows' key for your account (the EnableCookieEncryption fuse, set in afterpack.js)
//  - the AI: this connects to the host on this PC (host/appbrowser.js, ws://127.0.0.1:4752, with the key only this Windows account can
//    read) and runs the host's page reading, clicking and typing on the tab you see, through Chromium's debugger. You watch every step;
//    the AI button pauses it. Adding or removing an extension always asks you in a window of this app.
const path = require("path");
const fs = require("fs");
const os = require("os");

const PARTITION = "persist:moonbase-browser";
const UI_PARTITION = "moonbase-browser-ui";
const LINK_PORT = Number(process.env.ALBATROSS_APPBROWSER_PORT) || 4752;
const KEY_FILE = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Albatross", "appbrowser.key");
const EXT_ID = /^[a-p]{32}$/;
// what the host's page reading listens for (the same as the Chrome extension forwards)
const EVENTS = /^Page\.(frameStartedLoading|frameStoppedLoading|loadEventFired|javascriptDialogOpening|javascriptDialogClosed|screencastFrame)$/;
const ENGINES = {
  duckduckgo: { name: "DuckDuckGo", home: "https://duckduckgo.com/", q: "https://duckduckgo.com/?q=" },
  startpage: { name: "Startpage", home: "https://www.startpage.com/", q: "https://www.startpage.com/do/search?q=" },
  brave: { name: "Brave Search", home: "https://search.brave.com/", q: "https://search.brave.com/search?q=" },
  google: { name: "Google", home: "https://www.google.com/", q: "https://www.google.com/search?q=" },
};
// link parameters that only exist to follow you from site to site
const TRACK_PARAMS = /^(utm_[a-z_]+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|igshid|igsh|yclid|twclid|ttclid|li_fat_id|_hsenc|_hsmi|__hssc|__hstc|__hsfp|hsctatracking|mkt_tok|oly_anon_id|oly_enc_id|vero_id|wickedid|_openstat|rb_clickid|s_cid|ref_src|ref_url|si|spm|scm|epik)$/i;
function cleanUrl(u) {
  try {
    const x = new URL(u); if (!/^https?:$/.test(x.protocol)) return u;
    let gone = false;
    for (const k of [...x.searchParams.keys()]) if (TRACK_PARAMS.test(k) && !(k === "si" && !/(youtube|youtu\.be|spotify)/.test(x.hostname))) { x.searchParams.delete(k); gone = true; }
    return gone ? x.toString() : u;
  } catch { return u; }
}

function create({ app, BrowserWindow, WebContentsView, session, ipcMain, Menu, shell, dialog, clipboard, nativeTheme, safeStorage, assetsDir, filesDir, log }) {
  const STORE_FILE = path.join(app.getPath("userData"), "moonbase-browser.json");
  const EXT_DIR = path.join(app.getPath("userData"), "Browser extensions");
  const BLOCK_CACHE = path.join(app.getPath("userData"), "moonbase-browser-blocklists.bin");
  let store = { unpacked: [], perms: {}, session: [], privacy: {} };
  try { store = { ...store, ...JSON.parse(fs.readFileSync(STORE_FILE, "utf8")) }; } catch {}
  store.privacy = { block: true, search: "duckduckgo", thirdParty: true, doh: true, ...(store.privacy || {}) };
  store.vpn = { mode: "off", country: "", proxy: "", wgName: "", ...(store.vpn || {}) };
  const save = () => { try { fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2)); } catch {} };
  const engine = () => ENGINES[store.privacy.search] || ENGINES.duckduckgo;
  const home = () => engine().home;

  let exts = null, webStore = null, ready = null, blocker = null, getDomain = null;
  const downloads = new Set();
  const X = () => M.ses.extensions || M.ses;    // Electron 36+ has session.extensions
  const instances = new Set();
  // one browser: its session, its tabs, and where the tabs are shown (its own window, or docked into Moonbase's side panel)
  const make = (kind, ses) => ({ kind, ses, win: null, dock: null, tabs: [], active: 0, top: 84, overlay: false, htmlFull: false, closed: [], ui: { download: null, find: null } });
  const M = make("main", null);   // the normal browser (extensions, the AI, docking); private windows are made as they're opened
  instances.add(M);
  // the VPN (desktop/vpn.js): every window of the browser goes the same way
  const vpn = require("./vpn").create({ app, dialog, safeStorage, log });
  vpn.onChange(() => { for (const I of instances) paint(I); });
  const vpnRoute = () => vpn.status().rules;
  const proxyOf = (rules) => (rules ? { proxyRules: rules } : { mode: "direct" });
  async function applyRoute(rules) {
    for (const I of instances) if (I.ses) { try { await I.ses.setProxy(proxyOf(rules)); await I.ses.closeAllConnections(); } catch (e) { log("browser: proxy: " + e.message); } }
    for (const I of instances) for (const t of I.tabs) webrtc(t.wc);
  }
  // with a VPN, WebRTC (calls, some games) may only go through it, so it can't give away your own address
  const webrtc = (wc) => { try { wc.setWebRTCIPHandlingPolicy(vpnRoute() ? "disable_non_proxied_udp" : "default"); } catch {} };
  async function vpnSet(cfg, parent) {
    store.vpn = { ...store.vpn, ...cfg }; save();
    await vpn.start(store.vpn, parent, applyRoute);
    if (vpn.status().state === "on") vpn.check(M.ses || session.fromPartition(PARTITION));
    return vpnInfo();
  }
  async function vpnFile(parent) {
    const r = await dialog.showOpenDialog(parent || undefined, { title: "Your VPN's WireGuard file", filters: [{ name: "WireGuard", extensions: ["conf"] }, { name: "All files", extensions: ["*"] }], properties: ["openFile"] });
    if (r.canceled || !r.filePaths[0]) return null;
    try { const text = fs.readFileSync(r.filePaths[0], "utf8").slice(0, 20000); store.vpn.wgName = path.basename(r.filePaths[0]) + " · " + vpn.saveWg(text); save(); return store.vpn.wgName; }
    catch (e) { dialog.showErrorBox("Moonbase Browser · VPN", e.message); return null; }
  }
  const vpnInfo = () => ({ ...vpn.status(), country: store.vpn.country, proxy: store.vpn.proxy, wgName: vpn.hasWg() ? store.vpn.wgName || "your WireGuard file" : "", countries: vpn.COUNTRIES });
  function vpnItems(I) {
    const v = vpn.status(), w = host(I);
    const label = v.state === "on" ? `VPN on · ${v.mode === "tor" ? "Tor" : v.mode === "wireguard" ? "your VPN" : "proxy"}${v.ip ? " · sites see " + v.ip : ""}` : v.state === "connecting" ? "VPN connecting… " + (v.progress || "") : v.state === "error" ? "VPN not connected: " + v.error : "VPN off · sites see your own address";
    return [
      { label, enabled: false },
      { label: "Off", type: "radio", checked: store.vpn.mode === "off", click: () => vpnSet({ mode: "off" }, w) },
      { label: "Tor (free, most private)", type: "radio", checked: store.vpn.mode === "tor", click: () => vpnSet({ mode: "tor" }, w) },
      { label: "Tor location", submenu: Object.entries(vpn.COUNTRIES).map(([k, n]) => ({ label: n, type: "radio", checked: (store.vpn.country || "") === k, click: () => vpnSet({ mode: "tor", country: k }, w) })) },
      { label: vpn.hasWg() ? "Your VPN (" + (store.vpn.wgName || "WireGuard") + ")" : "Your VPN (WireGuard file)…", type: "radio", checked: store.vpn.mode === "wireguard", click: async () => { if (vpn.hasWg() || (await vpnFile(w))) vpnSet({ mode: "wireguard" }, w); else paint(I); } },
      ...(vpn.hasWg() ? [{ label: "Choose another WireGuard file…", click: async () => { if (await vpnFile(w)) vpnSet({ mode: "wireguard" }, w); } }] : []),
      { label: "Proxy server and more…", click: async () => { const B = I.win ? I : M; if (!B.win) await openWindow(B, true); setTimeout(() => B.win && B.win.webContents.send("mbb-key", "vpn"), 300); } },
      ...(v.state === "on" ? [{ label: "Check my address", click: () => vpn.check(I.ses) }] : []),
    ];
  }

  // ---------- the profile, extensions, the Web Store and the tracker blocker (once, the first time the browser is needed) ----------
  function init() {
    if (ready) return ready;
    ready = (async () => {
      const ses = M.ses = session.fromPartition(PARTITION);
      try { getDomain = require("tldts-experimental").getDomain; } catch (e) { log("browser: tldts: " + e.message); }
      privacyFor(ses);
      if (store.privacy.doh) dns(true);
      if (store.vpn.mode !== "off") { await ses.setProxy(proxyOf("socks5://127.0.0.1:9")); vpn.start(store.vpn, null, applyRoute).then(() => vpnRoute() && vpn.status().state === "on" && vpn.check(ses)); }
      const { ElectronChromeExtensions } = require("electron-chrome-extensions");
      exts = new ElectronChromeExtensions({
        session: ses,
        createTab: async (d) => { await showMain(); const t = newTab(M, d.url || home(), d.active !== false); return [t.wc, host(M)]; },
        selectTab: (wc) => { const t = byWc(wc); if (t) select(M, t.id); },
        removeTab: (wc) => { const t = byWc(wc); if (t) closeTab(M, t.id); },
        createWindow: async (d) => { await showMain(); for (const u of [].concat(d.url || home())) newTab(M, u, true); return host(M); },
        removeWindow: (w) => { if (w === M.win) w.close(); },
      });
      ElectronChromeExtensions.handleCRXProtocol(session.fromPartition(UI_PARTITION));     // the extension icons in the toolbar
      webStore = require("electron-chrome-web-store");
      await webStore.installChromeWebStore({
        session: ses, extensionsPath: EXT_DIR, autoUpdate: true,
        beforeInstall: async (d) => ({ action: (await confirmExt("add", d.localizedName || d.id, d.browserWindow)) ? "allow" : "deny" }),
      }).catch((e) => log("browser: web store: " + e.message));
      for (const dir of store.unpacked) { try { await X().loadExtension(dir, { allowFileAccess: true }); } catch (e) { log("browser: extension " + dir + ": " + e.message); } }
      ses.extensions?.on?.("extension-loaded", () => paint(M));
      ses.extensions?.on?.("extension-unloaded", () => paint(M));
      // the blocklists: from the cache on disk, refreshed from Ghostery's servers; pages can start before they're ready
      await Promise.race([startBlocker(), new Promise((r) => setTimeout(r, 4000))]);
    })();
    return ready;
  }
  function privacyFor(ses) {
    ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|albatross-desktop|Albatross|Moonbase)\/\S+/gi, ""));   // look like the Chrome it is
    ses.on("will-download", (e, item, wc) => onDownload(instanceOf(wc) || M, item));
    ses.setPermissionRequestHandler(onPermission);
    ses.setPermissionCheckHandler((_wc, perm, origin) => ALWAYS.has(perm) || store.perms[origin + "|" + perm] === true || /^chrome-extension:/.test(origin || ""));
    // every request says "don't track or sell my data" (Global Privacy Control, Do Not Track); third parties get no cookies
    ses.webRequest.onBeforeSendHeaders((d, cb) => {
      const h = d.requestHeaders; h["Sec-GPC"] = "1"; h["DNT"] = "1";
      if (store.privacy.thirdParty && d.resourceType !== "mainFrame" && thirdParty(d)) { delete h.Cookie; delete h.cookie; }
      cb({ requestHeaders: h });
    });
  }
  function thirdParty(d) {
    if (!getDomain) return false;
    let top = "";
    const t = tabByWcId(d.webContentsId); if (t) top = t.wc.getURL();
    if (!top || !/^https?:/.test(top) || !/^https?:/.test(d.url)) return false;
    const a = getDomain(new URL(top).hostname), b = getDomain(new URL(d.url).hostname);
    return !!(a && b && a !== b);
  }
  function dns(on) {
    // encrypted DNS: which sites you look up is hidden from the network (and with it, Chromium can hide the site name from it too)
    try { app.configureHostResolver(on ? { secureDnsMode: "automatic", secureDnsServers: ["https://dns.quad9.net/dns-query"] } : { secureDnsMode: "off" }); } catch (e) { log("browser: dns: " + e.message); }
  }
  async function startBlocker() {
    if (!store.privacy.block) return;
    try {
      if (!blocker) {
        const { ElectronBlocker } = require("@ghostery/adblocker-electron");
        blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, { path: BLOCK_CACHE, read: fs.promises.readFile, write: fs.promises.writeFile });
        blocker.on("request-blocked", (r) => { const t = tabByWcId(r.tabId); if (t) { t.blocked = (t.blocked || 0) + 1; paint(instanceOfTab(t)); } });
      }
      for (const I of instances) blockIn(I.ses, true);
    } catch (e) { log("browser: blocker: " + e.message); }
  }
  // the main profile gets everything (also hiding ad boxes in pages); private windows the network part (the blocker's page part can
  // only be switched on once per app)
  function blockIn(ses, on) {
    if (!ses || !blocker) return;
    if (ses === M.ses) { try { on ? blocker.enableBlockingInSession(ses) : blocker.disableBlockingInSession(ses); } catch {} return; }
    if (on) { ses.webRequest.onBeforeRequest({ urls: ["<all_urls>"] }, (d, cb) => blocker.onBeforeRequest(d, cb)); ses.webRequest.onHeadersReceived({ urls: ["<all_urls>"] }, (d, cb) => blocker.onHeadersReceived(d, cb)); }
    else { ses.webRequest.onBeforeRequest(null); ses.webRequest.onHeadersReceived(null); }
  }
  function setPrivacy(k, v) {
    store.privacy[k] = v; save();
    if (k === "block") { if (v) startBlocker(); else for (const I of instances) blockIn(I.ses, false); }
    if (k === "doh") dns(v);
    for (const I of instances) paint(I);
  }

  // ---------- windows ----------
  const dark = () => nativeTheme.shouldUseDarkColors;
  const bar = (I) => (I.kind === "private" ? { color: "#1e1b2e", symbolColor: "#f5f5f7", height: 40 } : dark() ? { color: "#1c1c1e", symbolColor: "#f5f5f7", height: 40 } : { color: "#f2f2f7", symbolColor: "#1d1d1f", height: 40 });
  function makeWindow(I, show = true) {
    const w = I.win = new BrowserWindow({
      width: 1280, height: 860, minWidth: 420, minHeight: 300, title: I.kind === "private" ? "Moonbase Browser · Private" : "Moonbase Browser", icon: path.join(assetsDir, "icon.png"), show: false,
      backgroundColor: bar(I).color, titleBarStyle: "hidden", titleBarOverlay: bar(I), autoHideMenuBar: true,
      webPreferences: { partition: UI_PARTITION, contextIsolation: true, sandbox: false, preload: path.join(assetsDir, "browser-ui-preload.js"), additionalArguments: I.kind === "private" ? ["--mbb-private"] : [] },
    });
    w.removeMenu();
    w.loadFile(path.join(assetsDir, "browser.html"), { query: I.kind === "private" ? { private: "1" } : {} });
    w.webContents.on("will-navigate", (e) => e.preventDefault());
    w.on("page-title-updated", (e) => e.preventDefault());       // keeps "Moonbase Browser" / "· Private" in the taskbar
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("before-input-event", (e, i) => { if (keys(I, i)) e.preventDefault(); });
    w.once("ready-to-show", () => { if (show) w.show(); else w.showInactive(); });
    w.on("resize", () => layout(I));
    w.on("enter-full-screen", () => layout(I)); w.on("leave-full-screen", () => layout(I));
    w.on("close", () => { if (I === M) { store.session = I.tabs.map((t) => t.wc.getURL()).filter((u) => /^https?:/.test(u)).slice(0, 30); save(); } });
    w.on("closed", () => {
      if (I.win !== w) return;
      I.win = null; I.htmlFull = false;
      // the Browser view in Moonbase is showing it right now: the tabs go back there
      if (I === M && I.dock && I.dock.rect && !I.dock.win.isDestroyed()) { for (const t of I.tabs) attach(I, t); layout(I); linkState(); return; }
      for (const t of I.tabs) dropTab(I, t);
      I.tabs = []; I.active = 0;
      if (I.kind === "private") { instances.delete(I); I.ses.clearStorageData().catch(() => {}); I.ses.clearCache().catch(() => {}); }
      linkState();
    });
    const theme = () => { if (!w.isDestroyed()) { try { w.setTitleBarOverlay(bar(I)); } catch {} w.setBackgroundColor(bar(I).color); } };
    nativeTheme.on("updated", theme); w.on("closed", () => nativeTheme.off("updated", theme));
    return w;
  }
  // where a browser's tabs are shown: its own window, else the side panel it's docked in, else nowhere yet
  const host = (I) => (I.win && !I.win.isDestroyed() ? I.win : I.dock && !I.dock.win.isDestroyed() ? I.dock.win : null);
  function attach(I, t) {
    const h = host(I);
    if (t.host === h) return;
    if (t.host && !t.host.isDestroyed()) { try { t.host.contentView.removeChildView(t.view); } catch {} }
    t.host = h;
    if (h) { h.contentView.addChildView(t.view); if (I === M) extWindow(t.wc, h); }
  }
  // the extension system learns which window a tab is in now (re-adding the tab would watch it twice; removing it closes it)
  function extWindow(wc, w) {
    const st = exts && exts.ctx && exts.ctx.store;
    try { if (st && st.tabs && st.tabs.has(wc)) { st.tabToWindow.set(wc, w); st.addWindow(w); } else exts.addTab(wc, w); } catch {}
  }
  const cur = (I) => I.tabs.find((t) => t.id === I.active) || null;
  const byWc = (wc) => M.tabs.find((t) => t.wc === wc) || null;
  const tabByWcId = (id) => { for (const I of instances) { const t = I.tabs.find((x) => x.id === id); if (t) return t; } return null; };
  const instanceOfTab = (t) => [...instances].find((I) => I.tabs.includes(t)) || M;
  const instanceOf = (wc) => { const t = wc && tabByWcId(wc.id); return t ? instanceOfTab(t) : null; };
  function layout(I) {
    const h = host(I);
    for (const t of I.tabs) {
      let on = !!h && t.id === I.active && !(I.win && I.overlay);
      let b = null;
      if (on && I.win && h === I.win) { const [w, hh] = h.getContentSize(), y = I.htmlFull ? 0 : I.top; b = { x: 0, y, width: w, height: Math.max(0, hh - y) }; }
      else if (on && I.htmlFull) { const [w, hh] = h.getContentSize(); b = { x: 0, y: 0, width: w, height: hh }; }
      else if (on && I.dock) { const r = I.dock.rect; if (!r) on = false; else b = r; }
      t.view.setVisible(on);
      if (b) t.view.setBounds(b);
      else if (!h) t.view.setBounds({ x: 0, y: 0, width: 1280, height: 800 });    // nowhere to show it yet: pages still lay out at a normal size
    }
  }

  // ---------- tabs ----------
  function newTab(I, url, activate = true, at) {
    const view = new WebContentsView({ webPreferences: { session: I.ses, sandbox: true, contextIsolation: true, spellcheck: true } });
    const wc = view.webContents;
    const t = { id: wc.id, view, wc, favicon: "", crashed: false, blocked: 0, host: null };
    webrtc(wc);
    if (at == null) { const i = I.tabs.findIndex((x) => x.id === I.active); I.tabs.splice(i < 0 ? I.tabs.length : i + 1, 0, t); } else I.tabs.splice(at, 0, t);
    attach(I, t);
    if (I === M && !t.host && BrowserWindow.getAllWindows()[0]) extWindow(wc, BrowserWindow.getAllWindows()[0]);
    wc.setWindowOpenHandler(({ url: u, disposition, features }) => {
      // a sign-in or payment popup (window.open with a size): a small window of its own, so the site can talk to it
      if (disposition === "new-window" && features) return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, webPreferences: { session: I.ses, sandbox: true, contextIsolation: true } } };
      newTab(I, cleanUrl(u), disposition !== "background-tab"); return { action: "deny" };
    });
    wc.on("did-create-window", (child) => { if (I === M) { try { exts.addTab(child.webContents, child); } catch {} } child.removeMenu(); });
    // tracking parameters come off a link before the page loads
    wc.on("will-navigate", (e) => { const c = cleanUrl(e.url); if (c !== e.url && e.isMainFrame !== false) { e.preventDefault(); wc.loadURL(c).catch(() => {}); } });
    wc.on("did-start-navigation", (e) => { if (e.isMainFrame && !e.isSameDocument) { t.blocked = 0; } });
    wc.on("before-input-event", (e, i) => { if (keys(I, i, t)) e.preventDefault(); });
    wc.on("context-menu", (_e, p) => contextMenu(I, t, p));
    for (const ev of ["did-start-loading", "did-stop-loading", "did-navigate", "did-navigate-in-page", "page-title-updated", "audio-state-changed", "media-started-playing", "media-paused"]) wc.on(ev, () => { if (ev === "did-start-loading") t.crashed = false; paint(I); if (I === M) linkState(); });
    wc.on("page-favicon-updated", (_e, icons) => { t.favicon = (icons || [])[0] || ""; paint(I); });
    wc.on("found-in-page", (_e, r) => { if (t.id === I.active) { I.ui.find = { ...(I.ui.find || {}), matches: r.matches, at: r.activeMatchOrdinal }; paint(I); } });
    wc.on("enter-html-full-screen", () => { I.htmlFull = true; const h = host(I); if (h) h.setFullScreen(true); layout(I); paint(I); });
    wc.on("leave-html-full-screen", () => { I.htmlFull = false; const h = host(I); if (h) h.setFullScreen(false); layout(I); paint(I); });
    wc.on("render-process-gone", () => { t.crashed = true; paint(I); });
    wc.on("zoom-changed", (_e, dir) => zoom(I, dir === "in" ? 1 : -1, t));
    wc.loadURL(cleanUrl(url || home())).catch(() => {});
    if (activate || !I.active) select(I, t.id); else { layout(I); paint(I); }
    return t;
  }
  function dropTab(I, t) {
    if (I === M) { if (ai.tab === t.id) detachAi(); try { exts.removeTab(t.wc); } catch {} }
    if (t.host && !t.host.isDestroyed()) { try { t.host.contentView.removeChildView(t.view); } catch {} }
    try { t.wc.close(); } catch {}
  }
  function select(I, id) {
    const t = I.tabs.find((x) => x.id === id); if (!t) return;
    if (I === M && ai.tab && ai.tab !== id) detachAi();
    I.active = id; I.ui.find = null;
    if (I === M) { try { exts.selectTab(t.wc); } catch {} }
    layout(I); paint(I); if (I === M) linkState();
    if (!I.overlay && t.view.getVisible()) t.wc.focus();
  }
  function closeTab(I, id) {
    const i = I.tabs.findIndex((x) => x.id === id); if (i < 0) return;
    const t = I.tabs[i];
    const u = t.wc.getURL(); if (/^https?:/.test(u) && I.kind === "main") I.closed = [u, ...I.closed].slice(0, 20);
    I.tabs.splice(i, 1);
    dropTab(I, t);
    if (!I.tabs.length) { if (I.win && !I.win.isDestroyed()) { I.win.close(); return; } if (I.dock) newTab(I, home(), true); }
    if (I.active === id && I.tabs.length) select(I, I.tabs[Math.min(i, I.tabs.length - 1)].id); else { paint(I); if (I === M) linkState(); }
  }
  const tabInfo = (I, t) => ({ id: t.id, title: t.wc.getTitle() || t.wc.getURL(), url: t.wc.getURL(), active: t.id === I.active });

  // ---------- what the toolbar shows ----------
  function snapshot(I) {
    const t = cur(I), nav = t && t.wc.navigationHistory;
    return {
      private: I.kind === "private", docked: !!(I.dock && !I.win),
      tabs: I.tabs.map((x) => ({ id: x.id, title: x.wc.getTitle() || "New tab", url: x.wc.getURL(), favicon: x.favicon, loading: x.wc.isLoading(), audible: x.wc.isCurrentlyAudible(), muted: x.wc.isAudioMuted(), crashed: x.crashed, ai: I === M && ai.tab === x.id })),
      active: I.active, url: t ? t.wc.getURL() : "", loading: !!(t && t.wc.isLoading()),
      back: !!(nav && nav.canGoBack()), fwd: !!(nav && nav.canGoForward()),
      zoom: t ? Math.round(t.wc.getZoomFactor() * 100) : 100, full: I.htmlFull,
      ai: I === M ? { linked: link.open, paused: ai.paused, tab: ai.tab, busy: Date.now() - ai.at < 4000 } : null,
      shield: { on: !!(store.privacy.block && blocker), blocked: t ? t.blocked || 0 : 0, search: engine().name },
      vpn: vpnInfo(),
      download: I.ui.download, find: I.ui.find, dark: dark(),
    };
  }
  function paint(I) {
    if (!I || !I.win || I.win.isDestroyed() || I.paintT) return;
    I.paintT = setTimeout(() => { I.paintT = 0; if (I.win && !I.win.isDestroyed()) I.win.webContents.send("mbb-state", snapshot(I)); }, 30);
  }

  // ---------- the toolbar's requests (browser.html, in any of the browser's windows) ----------
  ipcMain.handle("mbb", async (e, cmd, a = {}) => {
    const I = [...instances].find((x) => x.win && !x.win.isDestroyed() && x.win.webContents === e.sender);
    if (!I) return null;
    return toolbar(I, cmd, a);
  });
  async function toolbar(I, cmd, a) {
    const t = cur(I);
    switch (cmd) {
      case "state": return snapshot(I);
      case "layout": I.top = Math.max(0, Math.min(200, Number(a.top) || 84)); layout(I); return true;
      case "overlay": I.overlay = !!a.on; layout(I); if (!I.overlay && cur(I)) cur(I).wc.focus(); return true;
      case "go": if (t) t.wc.loadURL(fixUrl(a.text)).catch(() => {}); else newTab(I, fixUrl(a.text), true); t && t.wc.focus(); return true;
      case "back": t && t.wc.navigationHistory.goBack(); return true;
      case "forward": t && t.wc.navigationHistory.goForward(); return true;
      case "reload": if (t) { if (t.wc.isLoading()) t.wc.stop(); else if (a.hard) t.wc.reloadIgnoringCache(); else t.wc.reload(); } return true;
      case "newtab": newTab(I, a.url ? fixUrl(a.url) : home(), true); return true;
      case "select": select(I, Number(a.id)); return true;
      case "close": closeTab(I, Number(a.id)); return true;
      case "move": { const i = I.tabs.findIndex((x) => x.id === Number(a.id)); if (i >= 0) { const [m] = I.tabs.splice(i, 1); I.tabs.splice(Math.max(0, Math.min(I.tabs.length, Number(a.to))), 0, m); paint(I); } return true; }
      case "mute": { const m = I.tabs.find((x) => x.id === Number(a.id)); if (m) { m.wc.setAudioMuted(!m.wc.isAudioMuted()); paint(I); } return true; }
      case "tabmenu": tabMenu(I, Number(a.id)); return true;
      case "menu": mainMenu(I, a.x, a.y); return true;
      case "shield": shieldMenu(I, a.x, a.y); return true;
      case "zoom": zoom(I, a.dir, t); return true;
      case "find": find(I, a); return true;
      case "download-show": if (downloads.has(a.path)) shell.showItemInFolder(a.path); return true;
      case "download-clear": I.ui.download = null; paint(I); return true;
      case "ai": if (I !== M) return true; ai.paused = !ai.paused; if (ai.paused) detachAi(); paint(M); linkState(); return true;
      case "extensions": return I === M ? listExtensions() : [];
      case "ext-remove": return removeExtension(a.id, false);
      case "ext-options": { const x = X().getExtension(a.id); const o = x && (x.manifest.options_ui?.page || x.manifest.options_page); if (o) newTab(M, x.url + o, true); return true; }
      case "ext-load": return loadUnpacked();
      case "store": newTab(M, "https://chromewebstore.google.com/", true); return true;
      case "vpn": return vpnInfo();
      case "vpn-set": { const c = { mode: ["off", "tor", "wireguard", "proxy"].includes(a.mode) ? a.mode : "off" }; if (typeof a.country === "string" && a.country in vpn.COUNTRIES) c.country = a.country; if (typeof a.proxy === "string") c.proxy = a.proxy.trim().slice(0, 300); return vpnSet(c, I.win); }
      case "vpn-file": await vpnFile(I.win); return vpnInfo();
      case "vpn-check": await vpn.check(I.ses); return vpnInfo();
    }
    return null;
  }

  function keys(I, i, t) {
    if (i.type !== "keyDown") return false;
    const c = i.control || i.meta, k = i.key.length === 1 ? i.key.toLowerCase() : i.key, tab = t || cur(I);
    const send = (what) => I.win && !I.win.isDestroyed() && I.win.webContents.send("mbb-key", what);
    if (c && i.shift && k === "n") { openPrivate(); return true; }
    if (c && k === "t" && !i.shift) { newTab(I, home(), true); send("address"); return true; }
    if (c && k === "t" && i.shift) { if (I.closed.length) newTab(I, I.closed.shift(), true); return true; }
    if (c && (k === "w" || k === "F4")) { if (tab) closeTab(I, tab.id); return true; }
    if ((c && k === "l") || (i.alt && k === "d") || k === "F6") { send("address"); return !!I.win; }
    if ((c && k === "r") || k === "F5") { if (tab) (i.shift || (c && k === "F5")) ? tab.wc.reloadIgnoringCache() : tab.wc.reload(); return true; }
    if (c && k === "Tab") { const n = I.tabs.findIndex((x) => x.id === I.active) + (i.shift ? -1 : 1); if (I.tabs.length) select(I, I.tabs[(n + I.tabs.length) % I.tabs.length].id); return true; }
    if (c && /^[1-9]$/.test(k)) { const x = k === "9" ? I.tabs[I.tabs.length - 1] : I.tabs[Number(k) - 1]; if (x) select(I, x.id); return true; }
    if (i.alt && k === "ArrowLeft") { tab && tab.wc.navigationHistory.goBack(); return true; }
    if (i.alt && k === "ArrowRight") { tab && tab.wc.navigationHistory.goForward(); return true; }
    if (c && k === "f" && I.win) { send("find"); return true; }
    if (c && (k === "+" || k === "=")) { zoom(I, 1, tab); return true; }
    if (c && k === "-") { zoom(I, -1, tab); return true; }
    if (c && k === "0") { zoom(I, 0, tab); return true; }
    if (k === "F11" && I.win) { if (I.htmlFull && tab) tab.wc.executeJavaScript("document.exitFullscreen && document.exitFullscreen()").catch(() => {}); else I.win.setFullScreen(!I.win.isFullScreen()); return true; }
    if (k === "F12" || (c && i.shift && k === "i")) { tab && tab.wc.toggleDevTools(); return true; }
    if (k === "Escape" && I.ui.find && t) { find(I, { stop: true }); send("find-close"); return false; }
    return false;
  }
  function zoom(I, dir, t) {
    if (!t) return;
    const steps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
    const f = t.wc.getZoomFactor(), i = steps.findIndex((s) => s >= f - 0.001);
    t.wc.setZoomFactor(dir === 0 ? 1 : steps[Math.max(0, Math.min(steps.length - 1, (i < 0 ? 7 : i) + (dir > 0 ? 1 : -1)))]);
    paint(I);
  }
  function find(I, a) {
    const t = cur(I); if (!t) return;
    if (a.stop || !a.text) { t.wc.stopFindInPage("clearSelection"); I.ui.find = a.stop ? null : { text: "", matches: 0, at: 0 }; paint(I); return; }
    const again = I.ui.find && I.ui.find.text === a.text;
    I.ui.find = { text: a.text, matches: I.ui.find?.matches || 0, at: I.ui.find?.at || 0 };
    t.wc.findInPage(a.text, { forward: !a.back, findNext: !again });
  }
  function fixUrl(s) {
    s = String(s || "").trim(); if (!s) return home();
    if (/^(https?|file|chrome-extension):/i.test(s) || /^about:blank$/i.test(s)) return cleanUrl(s);
    if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(s)) return "http://" + s;
    if (!/\s/.test(s) && /^[^/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(s)) return cleanUrl("https://" + s);
    return engine().q + encodeURIComponent(s);
  }

  // ---------- menus ----------
  function contextMenu(I, t, p) {
    const wc = t.wc, items = [];
    if (p.misspelledWord) { for (const s of (p.dictionarySuggestions || []).slice(0, 5)) items.push({ label: s, click: () => wc.replaceMisspelling(s) }); if (items.length) items.push({ type: "separator" }); }
    if (p.linkURL) items.push({ label: "Open link in new tab", click: () => newTab(I, cleanUrl(p.linkURL), false) }, ...(I === M ? [{ label: "Open link in private window", click: () => openPrivate(cleanUrl(p.linkURL)) }] : []), { label: "Copy link address", click: () => clipboard.writeText(cleanUrl(p.linkURL)) }, { type: "separator" });
    if (p.mediaType === "image" && p.srcURL) items.push({ label: "Open image in new tab", click: () => newTab(I, p.srcURL, false) }, { label: "Save image as…", click: () => wc.downloadURL(p.srcURL) }, { label: "Copy image", click: () => wc.copyImageAt(p.x, p.y) }, { label: "Copy image address", click: () => clipboard.writeText(p.srcURL) }, { type: "separator" });
    if (p.isEditable) items.push({ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }, { type: "separator" });
    else if (p.selectionText) { const s = p.selectionText.trim(); items.push({ role: "copy" }, { label: `Search ${engine().name} for “${s.slice(0, 30)}${s.length > 30 ? "…" : ""}”`, click: () => newTab(I, engine().q + encodeURIComponent(s), true) }, { type: "separator" }); }
    if (!p.linkURL && !p.isEditable && !p.selectionText && p.mediaType !== "image") items.push({ label: "Back", enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() }, { label: "Forward", enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() }, { label: "Reload", click: () => wc.reload() }, { type: "separator" });
    let extra = []; if (I === M) { try { extra = exts.getContextMenuItems(wc, p); } catch {} }
    const { MenuItem } = require("electron");
    const menu = Menu.buildFromTemplate(items);
    for (const m of extra) menu.append(m);
    if (extra.length) menu.append(new MenuItem({ type: "separator" }));
    menu.append(new MenuItem({ label: "Inspect", click: () => wc.inspectElement(p.x, p.y) }));
    menu.popup({ window: host(I) || undefined });
  }
  function tabMenu(I, id) {
    const t = I.tabs.find((x) => x.id === id); if (!t) return;
    Menu.buildFromTemplate([
      { label: "New tab to the right", click: () => newTab(I, home(), true, I.tabs.indexOf(t) + 1) },
      { label: "Reload", click: () => t.wc.reload() },
      { label: "Duplicate", click: () => newTab(I, t.wc.getURL(), true, I.tabs.indexOf(t) + 1) },
      { label: t.wc.isAudioMuted() ? "Unmute site" : "Mute site", click: () => { t.wc.setAudioMuted(!t.wc.isAudioMuted()); paint(I); } },
      { type: "separator" },
      { label: "Close tab", click: () => closeTab(I, id) },
      { label: "Close other tabs", enabled: I.tabs.length > 1, click: () => { for (const x of I.tabs.filter((x) => x.id !== id)) closeTab(I, x.id); } },
      { label: "Reopen closed tab", enabled: I.closed.length > 0, click: () => newTab(I, I.closed.shift(), true) },
    ]).popup({ window: I.win });
  }
  function privacyItems() {
    const p = store.privacy;
    return [
      { label: "Block trackers and ads", type: "checkbox", checked: !!p.block, click: (i) => setPrivacy("block", i.checked) },
      { label: "No cookies for third parties", type: "checkbox", checked: !!p.thirdParty, click: (i) => setPrivacy("thirdParty", i.checked) },
      { label: "Encrypted DNS (Quad9)", type: "checkbox", checked: !!p.doh, click: (i) => setPrivacy("doh", i.checked) },
      { label: "Search engine", submenu: Object.entries(ENGINES).map(([k, e]) => ({ label: e.name + (k === "google" ? " (tracks your searches)" : ""), type: "radio", checked: p.search === k, click: () => setPrivacy("search", k) })) },
    ];
  }
  function shieldMenu(I, x, y) {
    const t = cur(I), n = t ? t.blocked || 0 : 0;
    Menu.buildFromTemplate([
      { label: store.privacy.block ? (blocker ? `${n} tracker${n === 1 ? "" : "s"} and ad${n === 1 ? "" : "s"} blocked on this page` : "The blocklists are still loading") : "Tracker blocking is off", enabled: false },
      { type: "separator" },
      ...privacyItems(),
      { label: "VPN", submenu: vpnItems(I) },
    ]).popup({ window: I.win || undefined, x: Math.round(x || 0), y: Math.round(y || 0) });
  }
  function mainMenu(I, x, y, win) {
    const t = cur(I), w = win || I.win;
    const inWindow = !!(I.win && w === I.win);
    Menu.buildFromTemplate([
      { label: "New tab", accelerator: "Ctrl+T", click: () => newTab(I, home(), true) },
      { label: "New private window", accelerator: "Ctrl+Shift+N", click: () => openPrivate() },
      ...(I === M && !inWindow ? [{ label: "Open in its own window", click: () => showMain() }] : []),
      { label: "Reopen closed tab", accelerator: "Ctrl+Shift+T", enabled: I.closed.length > 0, click: () => newTab(I, I.closed.shift(), true) },
      { type: "separator" },
      ...(inWindow ? [{ label: "Find on page…", accelerator: "Ctrl+F", click: () => I.win.webContents.send("mbb-key", "find") }] : []),
      { label: "Zoom in", accelerator: "Ctrl+Plus", click: () => zoom(I, 1, t) },
      { label: "Zoom out", accelerator: "Ctrl+-", click: () => zoom(I, -1, t) },
      { label: "Actual size", accelerator: "Ctrl+0", click: () => zoom(I, 0, t) },
      ...(inWindow ? [{ label: "Full screen", accelerator: "F11", click: () => I.win.setFullScreen(!I.win.isFullScreen()) }] : []),
      { type: "separator" },
      { label: "Privacy", submenu: privacyItems() },
      { label: "VPN", submenu: vpnItems(I) },
      ...(I === M ? [
        { label: "Extensions", click: async () => { await showMain(); setTimeout(() => M.win && M.win.webContents.send("mbb-key", "extensions"), 300); } },
        { label: "Chrome Web Store", click: () => newTab(M, "https://chromewebstore.google.com/", true) },
      ] : []),
      { label: "Downloads folder", click: () => shell.openPath(app.getPath("downloads")) },
      { type: "separator" },
      { label: "Developer tools", accelerator: "F12", enabled: !!t, click: () => t && t.wc.toggleDevTools() },
      ...(I === M ? [{ label: "Clear browsing data…", click: clearData }] : []),
    ]).popup({ window: w || undefined, x: Math.round(x || 0), y: Math.round(y || 0) });
  }
  async function clearData() {
    const r = await dialog.showMessageBox(host(M) || undefined, { type: "warning", buttons: ["Clear everything", "Cancel"], defaultId: 1, cancelId: 1, title: "Clear browsing data", message: "Clear history, cookies, sign-ins and cached files of Moonbase Browser?", detail: "You'll be signed out of every site in this browser. Extensions stay." });
    if (r.response !== 0) return;
    await M.ses.clearStorageData(); await M.ses.clearCache();
    for (const t of M.tabs) t.wc.navigationHistory.clear();
    paint(M);
  }

  // ---------- downloads and permissions ----------
  function onDownload(I, item) {
    const dir = app.getPath("downloads"), name = item.getFilename().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") || "download";
    const ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
    let p = path.join(dir, name); for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${stem} (${i})${ext}`);
    item.setSavePath(p); downloads.add(p);
    I.ui.download = { name: path.basename(p), path: p, state: "progressing", pct: 0 }; paint(I);
    item.on("updated", () => { const tot = item.getTotalBytes(); if (I.ui.download && I.ui.download.path === p) { I.ui.download.pct = tot ? Math.round(item.getReceivedBytes() / tot * 100) : -1; paint(I); } });
    item.once("done", (_e2, state) => { if (I.ui.download && I.ui.download.path === p) { I.ui.download.state = state; paint(I); } });
  }
  const ALWAYS = new Set(["fullscreen", "pointerLock", "clipboard-sanitized-write", "keyboardLock"]);
  const ASK = { media: "use your camera and microphone", geolocation: "know your location", notifications: "show notifications", "clipboard-read": "see text and images you copied", midiSysex: "use your MIDI devices", "idle-detection": "know when you're away", "speaker-selection": "choose your speakers" };
  async function onPermission(wc, perm, cb, d) {
    if (ALWAYS.has(perm)) return cb(true);
    let origin = ""; try { origin = new URL(d.requestingUrl || wc.getURL()).origin; } catch {}
    if (/^chrome-extension:/.test(origin) && (perm === "notifications" || perm === "clipboard-read")) return cb(true);
    if (!ASK[perm] || !origin || origin === "null") return cb(false);
    const I = instanceOf(wc) || M, k = origin + "|" + perm;
    if (I === M && k in store.perms) return cb(store.perms[k]);
    const r = await dialog.showMessageBox(host(I) || undefined, { type: "question", buttons: ["Allow", "Block"], defaultId: 0, cancelId: 1, title: "Moonbase Browser", message: `${new URL(origin).host} wants to ${ASK[perm]}`, ...(I === M ? { checkboxLabel: "Remember for this site", checkboxChecked: true } : {}) });
    const ok = r.response === 0;
    if (I === M && r.checkboxChecked) { store.perms[k] = ok; save(); }
    cb(ok);
  }

  // ---------- private windows ----------
  let privateN = 0;
  async function openPrivate(url) {
    await init();
    const I = make("private", session.fromPartition("moonbase-private-" + (++privateN) + "-" + Date.now()));   // no "persist:": in memory only
    instances.add(I);
    privacyFor(I.ses);
    await I.ses.setProxy(proxyOf(vpnRoute()));
    if (store.privacy.block) blockIn(I.ses, true);
    makeWindow(I, true);
    newTab(I, url ? fixUrl(url) : home(), true);
    return true;
  }

  // ---------- extensions ----------
  function listExtensions() {
    if (!M.ses) return [];
    return X().getAllExtensions().map((x) => {
      const m = x.manifest || {}, sizes = Object.keys(m.icons || {}).map(Number).sort((a, b) => b - a), file = sizes.length ? m.icons[sizes.find((s) => s <= 64) || sizes[sizes.length - 1]] : "";
      let icon = ""; try { if (file) icon = "data:image/png;base64," + fs.readFileSync(path.join(x.path, file)).toString("base64"); } catch {}
      const msg = (s) => String(s || "").startsWith("__MSG_") ? x.name : String(s || "");
      return { id: x.id, name: x.name, version: x.version, description: msg(m.description).slice(0, 200), icon, options: !!(m.options_ui?.page || m.options_page), unpacked: store.unpacked.includes(x.path) };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }
  async function confirmExt(kind, name, parent) {
    const add = kind === "add";
    const r = await dialog.showMessageBox(parent && !parent.isDestroyed() ? parent : host(M) || undefined, {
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
    if (!host(M)) await openWindow(M, !askedByAi);
    // the name for the question: from the store page's title when we can, else the id
    let name = id;
    try { const r = await fetch("https://chromewebstore.google.com/detail/" + id, { signal: AbortSignal.timeout(8000) }); const h = await r.text(); const m = /<title>([^<]+?)(?: - Chrome Web Store)?<\/title>/i.exec(h); if (m) name = m[1].trim(); } catch {}
    if (!(await confirmExt("add", name + (askedByAi ? " (the AI asks to add it)" : "")))) throw new Error("The user declined adding the extension.");
    await webStore.installExtension(id, { session: M.ses, extensionsPath: EXT_DIR });
    paint(M);
    return { installed: name, extensions: listExtensions() };
  }
  async function removeExtension(id, askedByAi) {
    await init();
    const x = X().getExtension(String(id || ""));
    if (!x) throw new Error("No extension with that id is installed.");
    if (!(await confirmExt("remove", x.name + (askedByAi ? " (the AI asks to remove it)" : "")))) return askedByAi ? Promise.reject(new Error("The user kept the extension.")) : listExtensions();
    if (store.unpacked.includes(x.path)) { X().removeExtension(x.id); store.unpacked = store.unpacked.filter((p) => p !== x.path); save(); }
    else await webStore.uninstallExtension(x.id, { session: M.ses, extensionsPath: EXT_DIR });
    paint(M);
    return listExtensions();
  }
  async function loadUnpacked() {
    const r = await dialog.showOpenDialog(M.win || undefined, { title: "Load an unpacked extension (the folder with manifest.json)", properties: ["openDirectory"] });
    if (r.canceled || !r.filePaths[0]) return listExtensions();
    const dir = r.filePaths[0];
    if (!fs.existsSync(path.join(dir, "manifest.json"))) { dialog.showErrorBox("Moonbase Browser", "That folder has no manifest.json: choose the extension's own folder."); return listExtensions(); }
    let name = path.basename(dir); try { name = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).name || name; } catch {}
    if (!(await confirmExt("add", name))) return listExtensions();
    try { await X().loadExtension(dir, { allowFileAccess: true }); if (!store.unpacked.includes(dir)) { store.unpacked.push(dir); save(); } }
    catch (e) { dialog.showErrorBox("Moonbase Browser", "The extension didn't load: " + e.message); }
    return listExtensions();
  }

  // ---------- the main browser: its own window, or docked in Moonbase's side panel ----------
  async function openWindow(I, show = true) {
    await init();
    if (I.win && !I.win.isDestroyed()) { if (show) { if (I.win.isMinimized()) I.win.restore(); I.win.show(); } return I.win; }
    makeWindow(I, show);
    for (const t of I.tabs) attach(I, t);            // tabs that were in the side panel come along
    layout(I); paint(I);
    return I.win;
  }
  // you open it (tray, the app, Settings): the last session's tabs come back; with an address, that page in a new tab
  async function showMain(url) {
    const fresh = !M.tabs.length;
    await openWindow(M, true);
    if (url) newTab(M, fixUrl(url), true);
    else if (fresh) restore();
    return true;
  }
  function restore() { const s = store.session.length ? store.session : [home()]; s.forEach((u, i) => newTab(M, u, i === 0)); }
  // the Browser view in Moonbase's side panel (or full page) shows the browser right there: rect is where (CSS pixels of that
  // window), or null to hide it (the panel closed, a menu or dialog is over it). The browser's own window closes: one place at a time.
  async function dock(win, rect) {
    await init();
    if (!win || win.isDestroyed()) return false;
    if (!rect) { if (M.dock && M.dock.win === win) { M.dock.rect = null; layout(M); } return true; }
    const z = win.webContents.getZoomFactor() || 1;
    const r = { x: Math.round(rect.x * z), y: Math.round(rect.y * z), width: Math.max(1, Math.round(rect.w * z)), height: Math.max(1, Math.round(rect.h * z)) };
    // the view was just opened (claim): the browser comes here, also out of its own window
    if (!M.dock || M.dock.win !== win || (rect.claim && M.win && !M.win.isDestroyed())) {
      M.dock = { win, rect: r };
      if (!win.__mbbHooked) {
        win.__mbbHooked = true;
        // the app reloads or goes elsewhere: hide until the Browser view says where again; the window goes: take the tabs out first
        win.webContents.on("did-start-navigation", (e) => { if (e.isMainFrame && !e.isSameDocument && M.dock && M.dock.win === win) { M.dock.rect = null; layout(M); } });
        // closing Moonbase only hides it to the tray: hide the page too (the Browser view says where again when it's back)
        win.on("hide", () => { if (M.dock && M.dock.win === win) { M.dock.rect = null; layout(M); } });
        win.on("closed", () => { if (M.dock && M.dock.win === win) M.dock = null; for (const t of M.tabs) if (t.host === win) t.host = null; });
      }
      if (M.win && !M.win.isDestroyed()) {          // out of its own window (the tabs stay alive: views outlive their window)
        const w = M.win; store.session = M.tabs.map((t) => t.wc.getURL()).filter((u) => /^https?:/.test(u)).slice(0, 30); save();
        for (const t of M.tabs) { try { w.contentView.removeChildView(t.view); } catch {} t.host = null; }
        M.win = null; w.close();
      }
      for (const t of M.tabs) attach(M, t);
      if (!M.tabs.length) restore();
    } else M.dock.rect = r;
    layout(M); linkState();
    return true;
  }
  // the Browser view's toolbar, when the browser is docked under it: the same answers as the host's /browser/* (state of the tabs)
  function dockState() {
    const t = cur(M), nav = t && t.wc.navigationHistory;
    return { app: true, docked: !!(M.dock && !(M.win && !M.win.isDestroyed())), private: false, url: t ? t.wc.getURL() : "", title: t ? t.wc.getTitle() : "", back: !!(nav && nav.canGoBack()), fwd: !!(nav && nav.canGoForward()), loading: !!(t && t.wc.isLoading()), dialog: null, download: "", active: M.active, tabs: M.tabs.map((x) => ({ id: x.id, title: x.wc.getTitle() || x.wc.getURL() || "New tab", url: x.wc.getURL() })), shield: snapshot(M).shield, vpn: vpnInfo() };
  }
  async function dockDo(p, j = {}) {
    await init();
    const t = cur(M);
    if (p === "/browser/nav") {
      if (j.action === "back") t && t.wc.navigationHistory.goBack();
      else if (j.action === "forward") t && t.wc.navigationHistory.goForward();
      else if (j.action === "reload") t && t.wc.reload();
      else if (j.action === "stop") t && t.wc.stop();
      else if (t) t.wc.loadURL(fixUrl(j.url)).catch(() => {}); else newTab(M, fixUrl(j.url), true);
    } else if (p === "/browser/tab") {
      if (j.action === "new") newTab(M, j.url ? fixUrl(j.url) : home(), true);
      else if (j.action === "close") closeTab(M, Number(j.id));
      else if (j.action === "switch") select(M, Number(j.id));
    } else if (p === "/browser/menu") { mainMenu(M, j.x, j.y, M.dock && M.dock.win); }
    else if (p === "/browser/shield") { const w = M.dock && M.dock.win; Menu.buildFromTemplate([{ label: `${(cur(M) && cur(M).blocked) || 0} trackers and ads blocked on this page`, enabled: false }, { type: "separator" }, ...privacyItems()]).popup({ window: w || undefined, x: Math.round(j.x || 0), y: Math.round(j.y || 0) }); }
    else if (p === "/browser/vpn") { const w = M.dock && M.dock.win; Menu.buildFromTemplate(vpnItems(M)).popup({ window: w || undefined, x: Math.round(j.x || 0), y: Math.round(j.y || 0) }); }
    else if (p === "/browser/window") { await showMain(); }
    else if (p === "/browser/private") { await openPrivate(); }
    await new Promise((r) => setTimeout(r, 120));
    return dockState();
  }

  // ---------- the AI (in the main browser, wherever it's shown) ----------
  const ai = { tab: 0, paused: false, at: 0 };
  let busyT = 0;
  const touch = () => { ai.at = Date.now(); paint(M); clearTimeout(busyT); busyT = setTimeout(() => paint(M), 4200); };
  function aiTab() { const t = cur(M); if (!t) throw new Error("Moonbase Browser has no tab open: open a page first (browser_open)."); return t; }
  async function attachAi(t) {
    if (ai.tab === t.id && t.wc.debugger.isAttached()) return;
    if (ai.tab && ai.tab !== t.id) detachAi();
    if (!t.wc.debugger.isAttached()) {
      try { t.wc.debugger.attach("1.3"); } catch (e) { throw new Error("Couldn't take over the tab (close its developer tools first): " + e.message); }
    }
    if (!t.hooked) {     // once per tab: the events the host's page reading needs, and noticing when the debugger lets go
      t.hooked = true;
      t.wc.debugger.on("message", (_e, method, params) => { if (ai.tab === t.id && EVENTS.test(method)) link.send({ type: "event", method, params }); });
      t.wc.debugger.on("detach", () => { if (ai.tab === t.id) { ai.tab = 0; paint(M); linkState(); } });
    }
    ai.tab = t.id;
    t.wc.setBackgroundThrottling(false);      // keeps working while the window is behind others
    await t.wc.debugger.sendCommand("Page.enable");
    linkState(); paint(M);
  }
  function detachAi() {
    const t = M.tabs.find((x) => x.id === ai.tab);
    ai.tab = 0;
    if (t) { try { t.wc.debugger.detach(); } catch {} try { t.wc.setBackgroundThrottling(true); } catch {} }
    paint(M);
  }
  const settle = (wc, ms = 20000) => new Promise((res) => {
    let done = false; const fin = () => { if (done) return; done = true; clearTimeout(tm); wc.off("did-stop-loading", fin); setTimeout(res, 150); };
    const tm = setTimeout(fin, ms); wc.on("did-stop-loading", fin);
    setTimeout(() => { if (!wc.isLoading()) fin(); }, 400);
  });
  const vp = () => { const t = cur(M); if (!t) return null; const b = t.view.getBounds(); return { w: b.width || 1280, h: b.height || 800 }; };
  // somewhere for the AI's page: the window or side panel it's in; the side panel when the app is opening it right now; else the window
  async function aiPlace() {
    await init();
    if (host(M)) return;
    for (let i = 0; i < 12 && !host(M); i++) await new Promise((r) => setTimeout(r, 100));
    if (!host(M)) await openWindow(M, false);
  }
  async function forAi(m) {
    if (m.type === "control") {
      if (m.action === "pause") { ai.paused = true; detachAi(); }
      else if (m.action === "resume") ai.paused = false;
      else if (m.action === "detach") detachAi();
      else if (m.action === "show") await showMain();
      paint(M); linkState(); return { paused: ai.paused };
    }
    if (m.type === "extensions") {
      if (m.action === "list") { await init(); return { extensions: listExtensions() }; }
      if (m.action === "install") return installExtension(m.ext || m.query, true);
      if (m.action === "remove") return { extensions: await removeExtension(m.ext, true) };
      throw new Error("Unknown extensions action (list, install or remove).");
    }
    if (m.type === "tabs" && m.action === "list") return { tabs: M.tabs.map((t) => tabInfo(M, t)), active: M.active };
    if (ai.paused) throw new Error("The AI is paused in Moonbase Browser. Resume it there (the AI button in its toolbar).");
    if (m.type === "open" || m.type === "newtab") {
      await aiPlace();
      let t = cur(M);
      if (!t || m.type === "newtab") t = newTab(M, m.url, true); else t.wc.loadURL(cleanUrl(m.url)).catch(() => {});
      touch(); await attachAi(t); await settle(t.wc); touch(); linkState();
      return { tab: tabInfo(M, t), vp: vp() };
    }
    if (m.type === "tabs") {
      await aiPlace();
      const pick = () => M.tabs.find((x) => x.id === Number(m.tab)) || (m.index != null ? M.tabs[Number(m.index)] : null);
      if (m.action === "new") { const t = newTab(M, fixUrl(m.url), true); await settle(t.wc); }
      else if (m.action === "switch") { const t = pick(); if (!t) throw new Error("No such tab: list the tabs first."); select(M, t.id); }
      else if (m.action === "close") { const t = pick(); if (!t) throw new Error("No such tab: list the tabs first."); closeTab(M, t.id); }
      else throw new Error("Unknown tab action (list, new, switch or close).");
      touch(); return { tabs: M.tabs.map((t) => tabInfo(M, t)), active: M.active };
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

  // ---------- the link to the host ----------
  const link = { ws: null, open: false, timer: 0, send: (o) => { if (link.ws && link.open) { try { link.ws.send(JSON.stringify(o)); } catch {} } } };
  function stateMsg() { const t = cur(M), v = vpn.status(); return { open: !!host(M), paused: ai.paused, vpn: v.state === "on" ? v.mode : v.state === "off" ? "off" : v.state, tab: t ? tabInfo(M, t) : null, tabs: M.tabs.map((x) => tabInfo(M, x)), vp: vp() }; }
  let stateT = 0;
  function linkState() { if (stateT) return; stateT = setTimeout(() => { stateT = 0; link.send({ type: "state", ...stateMsg() }); }, 50); }
  function connect() {
    clearTimeout(link.timer);
    if (link.ws || typeof WebSocket !== "function") return;
    let key = ""; try { key = fs.readFileSync(KEY_FILE, "utf8").trim(); } catch {}
    if (!key) { link.timer = setTimeout(connect, 5000); return; }
    const ws = new WebSocket("ws://127.0.0.1:" + LINK_PORT);
    link.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: "hello", key, version: app.getVersion(), ua: M.ses ? M.ses.getUserAgent() : "", ...stateMsg() }));
    ws.onmessage = async (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === "welcome") { link.open = true; paint(M); return; }
      if (m.type === "denied") { log("browser: the host didn't accept the key"); return; }
      if (!m.id) return;
      try { link.send({ id: m.id, ok: true, result: await forAi(m) }); }
      catch (err) { link.send({ id: m.id, ok: false, error: String((err && err.message) || err) }); }
    };
    ws.onclose = () => { if (link.ws === ws) { link.ws = null; link.open = false; detachAi(); paint(M); link.timer = setTimeout(connect, 3000); } };
    ws.onerror = () => {};
  }

  return {
    // the link to the host starts with the app; the browser itself (profile, extensions, blocklists) only when it's first needed
    start() { connect(); },
    open: showMain,
    openPrivate,
    dock, dockDo, dockState,
    vpn: { set: vpnSet, info: vpnInfo },
    close() { vpn.stop(); clearTimeout(link.timer); try { link.ws && link.ws.close(); } catch {} for (const I of [...instances]) if (I.win && !I.win.isDestroyed()) I.win.close(); },
  };
}
module.exports = { create, cleanUrl };
