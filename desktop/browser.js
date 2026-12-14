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
  store.privacy = { cleanLinks: true, httpsOnly: true, hideIp: true, warnRisky: true, clearOnClose: false, ...store.privacy, allow: Array.isArray(store.privacy.allow) ? store.privacy.allow : [] };
  // theme of the browser's own parts; the bookmarks bar; what opens at the start and in a new tab; the default page zoom; downloads
  store.settings = { theme: "system", bar: false, startup: "restore", newtab: "moonbase", zoom: 1, askDownload: false, downloadDir: "", ...(store.settings || {}) };
  store.bookmarks = Array.isArray(store.bookmarks) ? store.bookmarks : [];
  store.stats = { blocked: 0, since: Date.now(), ...(store.stats || {}) };
  const save = () => { try { fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2)); } catch {} };
  let saveT = 0; const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(save, 3000); };
  const engine = () => ENGINES[store.privacy.search] || ENGINES.duckduckgo;
  const NEWTAB = "moonbase://newtab/";
  const home = () => (store.settings.newtab === "engine" ? engine().home : NEWTAB);
  const T = require("./browser-tools");
  const httpOk = new Set();          // sites you chose to open without encryption (this session only)
  const upgraded = new Map();        // https address tried → the http one it came from (HTTPS-only)
  const secure = (u) => { if (!store.privacy.httpsOnly) return u; const x = T.upgrade(u, httpOk); if (x !== u) { upgraded.set(x, u); if (upgraded.size > 200) upgraded.delete(upgraded.keys().next().value); } return x; };
  const clean = (u) => secure(store.privacy.cleanLinks === false ? u : cleanUrl(u));
  const certs = new Map();           // the certificate each site showed (for the site panel)
  const isBm = (u) => !!u && store.bookmarks.some((b) => b.u === u);
  const data = require("./browser-data").create({ app, assetsDir });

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
  vpn.onChange(() => { for (const I of instances) paint(I); pagesState(); });
  const vpnRoute = () => vpn.status().rules;
  const proxyOf = (rules) => (rules ? { proxyRules: rules } : { mode: "direct" });
  async function applyRoute(rules) {
    for (const I of instances) if (I.ses) { try { await I.ses.setProxy(proxyOf(rules)); await I.ses.closeAllConnections(); } catch (e) { log("browser: proxy: " + e.message); } }
    for (const I of instances) for (const t of I.tabs) webrtc(t.wc);
  }
  // with a VPN, WebRTC (calls, some games) may only go through it, so it can't give away your own address
  // without one, it doesn't tell sites your address inside your home network (Hide my IP address)
  const webrtc = (wc) => { try { wc.setWebRTCIPHandlingPolicy(vpnRoute() ? "disable_non_proxied_udp" : store.privacy.hideIp ? "default_public_interface_only" : "default"); } catch {} };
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

  // ---------- the profile, extensions, the Web Store and the tracker blocker (once, the first time the browser is needed) ----------
  function init() {
    if (ready) return ready;
    ready = (async () => {
      const ses = M.ses = session.fromPartition(PARTITION);
      try { getDomain = require("tldts-experimental").getDomain; } catch (e) { log("browser: tldts: " + e.message); }
      privacyFor(ses);
      if (store.privacy.clearOnClose) await wipe(ses);        // closed last time without the chance to finish: wiped now, before anything loads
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
    pagesFor(ses);
    ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|albatross-desktop|Albatross|Moonbase)\/\S+/gi, ""));   // look like the Chrome it is
    ses.on("will-download", (e, item, wc) => onDownload(instanceOf(wc) || M, item));
    ses.setPermissionRequestHandler(onPermission);
    // Chromium checks every certificate as always (-3); the site panel shows who vouched for the site and until when
    try { ses.setCertificateVerifyProc((r, cb) => { try { certs.set(r.hostname, { issuer: r.certificate.issuerName, org: (r.certificate.issuer && r.certificate.issuer.organizations || [])[0] || "", until: r.certificate.validExpiry * 1000, ok: r.verificationResult === "net::OK" }); if (certs.size > 300) certs.delete(certs.keys().next().value); } catch {} cb(-3); }); } catch (e) { log("browser: certificates: " + e.message); }
    ses.setPermissionCheckHandler((_wc, perm, origin) => ALWAYS.has(perm) || store.perms[origin + "|" + perm] === true || /^chrome-extension:/.test(origin || ""));
    // every request says "don't track or sell my data" (Global Privacy Control, Do Not Track); third parties get no cookies
    ses.webRequest.onBeforeSendHeaders((d, cb) => {
      const h = d.requestHeaders; h["Sec-GPC"] = "1"; h["DNT"] = "1";
      if (store.privacy.thirdParty && d.resourceType !== "mainFrame" && thirdParty(d)) { delete h.Cookie; delete h.cookie; }
      cb({ requestHeaders: h });
    });
  }
  // moonbase://newtab and moonbase://settings/...: the browser's own pages, served from the app (nothing from the internet)
  function pagesFor(ses) {
    try {
      ses.protocol.handle("moonbase", (req) => {
        const u = new URL(req.url), page = u.hostname;
        const html = page === "newtab" ? data.newtab(newtabData(ses)) : page === "insecure" ? T.insecurePage(u.searchParams.get("u") || "", dark() || ses !== M.ses) : page === "settings" ? readPage("settings.html").replace('<html lang="en">', `<html lang="en" class="${dark() || ses !== M.ses ? "dark" : ""}${ses !== M.ses ? " private" : ""}">`) : "";
        return new Response(html || "Not found", { status: html ? 200 : 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
      });
    } catch (e) { log("browser: moonbase pages: " + e.message); }
    try { ses.registerPreloadScript({ type: "frame", filePath: path.join(assetsDir, "browser-page-preload.js") }); } catch (e) { log("browser: page bridge: " + e.message); }
  }
  const readPage = (f) => { try { return fs.readFileSync(path.join(assetsDir, f), "utf8"); } catch { return ""; } };
  function newtabData(ses) {
    const priv = !M.ses || ses !== M.ses, v = vpn.status();
    return { private: priv, dark: dark(), httpsOnly: !!store.privacy.httpsOnly, engine: { name: engine().name, action: engine().q.replace(/\?q=$/, "") }, top: priv ? [] : data.top(8), bookmarks: priv ? [] : store.bookmarks.slice(0, 12), block: !!store.privacy.block, blocked: store.stats.blocked, vpn: v.state === "on" ? (v.mode === "tor" ? "Tor" : v.mode === "wireguard" ? "your VPN" : "proxy") : "" };
  }
  const siteOf = (u) => { try { const h = new URL(u).hostname; return (getDomain && getDomain(h)) || h; } catch { return ""; } };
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
        blocker.on("request-blocked", (r) => {
          store.stats.blocked++; saveSoon();
          const t = tabByWcId(r.tabId); if (!t) return;
          t.blocked = (t.blocked || 0) + 1;
          const h = siteOf(r.url); if (h) { t.hosts = t.hosts || new Map(); t.hosts.set(h, (t.hosts.get(h) || 0) + 1); }
          paint(instanceOfTab(t));
        });
        // tracker blocking switched off for a site (the shield): its pages load everything again
        const allowed = (id, url) => { if (!store.privacy.allow.length) return false; const t = tabByWcId(id); return store.privacy.allow.includes(siteOf(t ? t.wc.getURL() : url)); };
        const ob = blocker.onBeforeRequest, oh = blocker.onHeadersReceived, oc = blocker.onInjectCosmeticFilters;
        blocker.onBeforeRequest = (d, cb) => (allowed(d.webContentsId, d.url) ? cb({}) : ob(d, cb));
        blocker.onHeadersReceived = (d, cb) => (allowed(d.webContentsId, d.url) ? cb({}) : oh(d, cb));
        blocker.onInjectCosmeticFilters = (ev, url, msg) => (allowed(ev.sender && ev.sender.id, url) ? undefined : oc(ev, url, msg));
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
    if (k === "hideIp") for (const I of instances) for (const t of I.tabs) webrtc(t.wc);
    if (k === "httpsOnly" && !v) httpOk.clear();
    for (const I of instances) paint(I);
  }

  // ---------- windows ----------
  const dark = () => store.settings.theme === "dark" || (store.settings.theme !== "light" && nativeTheme.shouldUseDarkColors);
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
    w.on("close", () => { if (I === M) { store.session = store.privacy.clearOnClose ? [] : I.tabs.map((t) => t.wc.getURL()).filter((u) => /^https?:/.test(u)).slice(0, 30); save(); if (store.privacy.clearOnClose && !I.dock) wipe(I.ses); } });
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
    const theme = I.retheme = () => { if (!w.isDestroyed()) { try { w.setTitleBarOverlay(bar(I)); } catch {} w.setBackgroundColor(bar(I).color); paint(I); } };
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
    const view = new WebContentsView({ webPreferences: { session: I.ses, sandbox: true, contextIsolation: true, spellcheck: true, zoomFactor: Number(store.settings.zoom) || 1 } });
    const wc = view.webContents;
    const t = { id: wc.id, view, wc, favicon: "", crashed: false, blocked: 0, host: null };
    webrtc(wc);
    if (at == null) { const i = I.tabs.findIndex((x) => x.id === I.active); I.tabs.splice(i < 0 ? I.tabs.length : i + 1, 0, t); } else I.tabs.splice(at, 0, t);
    attach(I, t);
    if (I === M && !t.host && BrowserWindow.getAllWindows()[0]) extWindow(wc, BrowserWindow.getAllWindows()[0]);
    wc.setWindowOpenHandler(({ url: u, disposition, features }) => {
      // a sign-in or payment popup (window.open with a size): a small window of its own, so the site can talk to it
      if (disposition === "new-window" && features) return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, webPreferences: { session: I.ses, sandbox: true, contextIsolation: true } } };
      if (/^moonbase:/i.test(u) && !/^moonbase:/i.test(wc.getURL())) return { action: "deny" };
      newTab(I, clean(u), disposition !== "background-tab"); return { action: "deny" };
    });
    wc.on("did-create-window", (child) => { if (I === M) { try { exts.addTab(child.webContents, child); } catch {} } child.removeMenu(); });
    // tracking parameters come off a link before the page loads
    wc.on("will-navigate", (e) => {
      if (/^moonbase:/i.test(e.url) && !/^moonbase:/i.test(wc.getURL())) { e.preventDefault(); return; }     // sites can't open the browser's own pages
      // "Continue (not secure)" on the no-secure-version page: this site may load without encryption until the browser closes
      if (/^moonbase:\/\/insecure-go\b/i.test(e.url)) {
        e.preventDefault();
        if (!/^moonbase:\/\/insecure\b/i.test(wc.getURL())) return;
        let to = ""; try { to = new URL(e.url).searchParams.get("u") || ""; } catch {}
        const m = /^http:\/\/([^/?#:]+)/i.exec(to); if (!m) return;
        httpOk.add(m[1].toLowerCase()); wc.loadURL(to).catch(() => {}); return;
      }
      const c = clean(e.url); if (c !== e.url && e.isMainFrame !== false) { e.preventDefault(); wc.loadURL(c).catch(() => {}); }
    });
    wc.on("did-start-navigation", (e) => { if (e.isMainFrame && !e.isSameDocument) { t.blocked = 0; t.hosts = null; } });
    // HTTPS-only: a site sending you to its http:// address is tried with https:// (if that's where you came from, it has none)
    wc.on("will-redirect", (e) => {
      if (!store.privacy.httpsOnly || e.isMainFrame === false || !/^http:/i.test(e.url)) return;
      const up = secure(e.url); if (up === e.url) return;
      e.preventDefault();
      if (t.redirUp === up) { t.redirUp = ""; wc.loadURL("moonbase://insecure?u=" + encodeURIComponent(e.url)).catch(() => {}); return; }
      t.redirUp = up; wc.loadURL(up).catch(() => {});
    });
    wc.on("did-navigate", () => { t.redirUp = ""; });
    wc.on("did-fail-load", (_e, code, _desc, u, main) => {
      if (!main || !upgraded.has(u) || !T.NO_HTTPS(code)) return;
      wc.loadURL("moonbase://insecure?u=" + encodeURIComponent(upgraded.get(u))).catch(() => {});
    });
    // the history of the normal browser (private windows keep none)
    if (I === M) {
      wc.on("did-navigate", (_e, u) => data.visit(u, wc.getTitle()));
      wc.on("did-navigate-in-page", (_e, u, main) => { if (main) data.visit(u, wc.getTitle()); });
      wc.on("page-title-updated", (_e, title) => data.title(wc.getURL(), title));
    }
    wc.on("before-input-event", (e, i) => { if (keys(I, i, t)) e.preventDefault(); });
    wc.on("context-menu", (_e, p) => contextMenu(I, t, p));
    for (const ev of ["did-start-loading", "did-stop-loading", "did-navigate", "did-navigate-in-page", "page-title-updated", "audio-state-changed", "media-started-playing", "media-paused"]) wc.on(ev, () => { if (ev === "did-start-loading") t.crashed = false; paint(I); if (I === M) linkState(); });
    wc.on("page-favicon-updated", (_e, icons) => { t.favicon = (icons || [])[0] || ""; paint(I); });
    wc.on("found-in-page", (_e, r) => { if (t.id === I.active) { I.ui.find = { ...(I.ui.find || {}), matches: r.matches, at: r.activeMatchOrdinal }; paint(I); } });
    wc.on("enter-html-full-screen", () => { I.htmlFull = true; const h = host(I); if (h) h.setFullScreen(true); layout(I); paint(I); });
    wc.on("leave-html-full-screen", () => { I.htmlFull = false; const h = host(I); if (h) h.setFullScreen(false); layout(I); paint(I); });
    wc.on("render-process-gone", () => { t.crashed = true; paint(I); });
    wc.on("zoom-changed", (_e, dir) => zoom(I, dir === "in" ? 1 : -1, t));
    wc.loadURL(clean(url || home())).catch(() => {});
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
      shield: { on: !!(store.privacy.block && blocker), blocked: t ? t.blocked || 0 : 0, search: engine().name, allowed: !!(t && store.privacy.allow.includes(siteOf(t.wc.getURL()))) },
      vpn: vpnInfo(),
      bookmarked: !!(t && isBm(t.wc.getURL())), bar: store.settings.bar ? store.bookmarks.slice(0, 60) : null,
      dl: dlSummary(), find: I.ui.find, dark: dark(), theme: store.settings.theme,
    };
  }
  function paint(I) {
    if (I && !I.win && I.dock) { if (!I.paintT) I.paintT = setTimeout(() => { I.paintT = 0; refreshPops(I); }, 30); return; }
    if (!I || !I.win || I.win.isDestroyed() || I.paintT) return;
    I.paintT = setTimeout(() => { I.paintT = 0; if (I.win && !I.win.isDestroyed()) I.win.webContents.send("mbb-state", snapshot(I)); refreshPops(I); }, 30);
  }

  // ---------- the toolbar's requests (browser.html, in any of the browser's windows) ----------
  ipcMain.handle("mbb", async (e, cmd, a = {}) => {
    const p = [...pops.values()].find((x) => x.view.webContents === e.sender);
    if (p) {
      if (cmd === "pop-size") { sizePop(p, a.w, a.h); return true; }
      if (cmd === "pop-close") { if (p.kind !== "toast") closePop(p); return true; }      // (a tool's note may already be showing in this view)
      if (cmd === "pop-refresh") { if (p.open && p.I && p.kind !== "omni") p.view.webContents.send("mbb-pop", { kind: p.kind, data: await popData(p.I, p.kind), dark: dark() || p.I.kind === "private", private: p.I.kind === "private", update: true }); return true; }
      if (!p.I || !POP_CMDS.has(cmd)) return null;
      const r = await toolbar(p.I, cmd, a, p);
      return r;
    }
    const I = [...instances].find((x) => x.win && !x.win.isDestroyed() && x.win.webContents === e.sender);
    if (!I) return null;
    return toolbar(I, cmd, a);
  });
  // the browser's own pages (moonbase://settings ...): only what they need, and only from a moonbase:// page
  const PAGE_CMDS = new Set(["settings", "set", "allow-del", "perm-set", "history", "history-del", "history-clear", "bm-del", "bm-rename", "open", "clear-data", "dl-dir", "dl-folder", "vpn", "vpn-set", "vpn-file", "vpn-check", "vpn-new", "extensions", "ext-remove", "ext-options", "ext-load", "store", "ai-set"]);
  const POP_CMDS = new Set(["newtab", "private", "reopen", "zoom", "find-open", "print", "fullscreen", "settings-open", "devtools", "own-window", "bm-toggle", "open", "allow-site", "set", "site-clear", "perm-set", "vpn-set", "vpn-file", "vpn-check", "dl-open", "dl-show", "dl-cancel", "dl-clear", "dl-folder", "downloads", "omni-pick", "vpn-new", "shot", "pdf", "reader", "pip", "copy-link", "duplicate", "mute-tab"]);
  ipcMain.handle("mbb-page", async (e, cmd, a = {}) => {
    const url = (e.senderFrame && e.senderFrame.url) || "";
    if (!/^moonbase:\/\/settings\b/.test(url) || !PAGE_CMDS.has(cmd)) return null;
    const t = tabByWcId(e.sender.id), I = t ? instanceOfTab(t) : M;
    return toolbar(I, cmd, a, null, t);
  });
  async function toolbar(I, cmd, a, pop, pageTab) {
    const t = cur(I), w = host(I);
    const closeIt = () => { if (pop) closePop(pop); };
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
      // popovers (browser-pop.html): the window's buttons say where they are
      case "pop": if (I.win && /^(menu|shield|site|vpn|dl)$/.test(a.kind)) showPop(I, I.win, a.kind, rectOf(a.anchor), a.kind === "menu" || a.kind === "dl" || a.kind === "vpn" ? "right" : "left"); return true;
      case "omni": return omni(I, a);
      case "omni-move": return omniMove(I, Number(a.d) || 0);
      case "omni-go": return omniGo(I, a);
      case "omni-pick": omniPick(I, Number(a.i), !!a.alt); if (I.win) I.win.webContents.send("mbb-key", "omni-done"); return true;
      case "omni-close": for (const p of popsOf(I)) if (p.kind === "omni") closePop(p, false); I.omni = null; return true;
      case "private": closeIt(); openPrivate(); return true;
      case "reopen": closeIt(); if (I.closed.length) newTab(I, I.closed.shift(), true); return true;
      case "find-open": closeIt(); if (I.win) I.win.webContents.send("mbb-key", "find"); return true;
      case "print": closeIt(); t && t.wc.print({}, () => {}); return true;
      case "fullscreen": closeIt(); if (I.win) I.win.setFullScreen(!I.win.isFullScreen()); return true;
      case "devtools": closeIt(); t && t.wc.toggleDevTools(); return true;
      case "own-window": closeIt(); if (I === M) showMain(); return true;
      case "settings-open": closeIt(); openSettings(I, a.section); return true;
      case "home": if (t) t.wc.loadURL(home()).catch(() => {}); return true;
      // bookmarks
      case "bm-toggle": {
        const u = a.u || (t && t.wc.getURL()), title = a.t || (t && t.wc.getTitle()) || u;
        if (!u || !/^(https?|moonbase):/.test(u)) return false;
        if (isBm(u)) store.bookmarks = store.bookmarks.filter((b) => b.u !== u); else store.bookmarks.unshift({ u, t: String(title).slice(0, 200), at: Date.now() });
        save(); paintAll(); return isBm(u);
      }
      case "bm-del": store.bookmarks = store.bookmarks.filter((b) => b.u !== a.u); save(); paintAll(); return store.bookmarks;
      case "bm-rename": { const b = store.bookmarks.find((x) => x.u === a.u); if (b && typeof a.t === "string") { b.t = a.t.slice(0, 200); save(); paintAll(); } return store.bookmarks; }
      case "bm-menu": bmMenu(I, a.u); return true;
      case "open": { closeIt(); const u = fixUrl(a.u); if (a.tab || !t || pageTab) newTab(I, u, true); else t.wc.loadURL(u).catch(() => {}); return true; }
      // trackers on this site, the site's data and permissions
      case "allow-site": {
        const site = t && siteOf(t.wc.getURL()); if (!site) return false;
        store.privacy.allow = store.privacy.allow.filter((x) => x !== site); if (a.on) store.privacy.allow.push(site);
        save(); t.wc.reload(); paintAll(); return true;
      }
      case "allow-del": store.privacy.allow = store.privacy.allow.filter((x) => x !== a.site); save(); paintAll(); return settingsState(I);
      case "site-clear": { if (!t) return false; let o = ""; try { o = new URL(t.wc.getURL()).origin; } catch {} if (!/^https?:/.test(o)) return false; await I.ses.clearStorageData({ origin: o }); closeIt(); t.wc.reload(); return true; }
      case "perm-set": { if (typeof a.key !== "string" || !(a.key in store.perms) && a.v == null) return settingsState(I); if (a.v == null) delete store.perms[a.key]; else store.perms[a.key] = !!a.v; save(); refreshPops(I); return settingsState(I); }
      // settings
      case "settings": return settingsState(I);
      case "set": return setSetting(I, a.group, a.k, a.v);
      case "history": return data.list(a.q, 500);
      case "history-del": data.remove(String(a.u || "")); return data.list(a.q, 500);
      case "history-clear": { const r = await dialog.showMessageBox(w || undefined, { type: "warning", buttons: ["Clear history", "Cancel"], defaultId: 1, cancelId: 1, title: "Moonbase Browser", message: "Clear all of Moonbase Browser's history?" }); if (r.response === 0) { data.clear(); for (const x of M.tabs) x.wc.navigationHistory.clear(); } return data.list("", 500); }
      case "clear-data": return clearData(a);
      case "dl-dir": { const r = await dialog.showOpenDialog(w || undefined, { title: "Where downloads go", properties: ["openDirectory", "createDirectory"], defaultPath: dlDir() }); if (!r.canceled && r.filePaths[0]) { store.settings.downloadDir = r.filePaths[0]; save(); } return settingsState(I); }
      case "ai-set": if (I === M) { ai.paused = !!a.paused; if (ai.paused) detachAi(); paint(M); linkState(); } return settingsState(I);
      // downloads
      case "dl-open": { const d = dls.find((x) => x.id === Number(a.id)); if (d && d.state === "completed") shell.openPath(d.path); closeIt(); return true; }
      case "dl-show": { const d = dls.find((x) => x.id === Number(a.id)); if (d && d.state === "completed") shell.showItemInFolder(d.path); closeIt(); return true; }
      case "dl-cancel": { const d = dls.find((x) => x.id === Number(a.id)); if (d && d.item) d.item.cancel(); return true; }
      case "dl-clear": for (let i = dls.length - 1; i >= 0; i--) if (dls[i].state !== "progressing") dls.splice(i, 1); paintAll(); return true;
      case "dl-folder": closeIt(); shell.openPath(dlDir()); return true;
      case "downloads": closeIt(); if (I.win && dls.length) I.win.webContents.send("mbb-key", "downloads"); else shell.openPath(dlDir()); return true;
      case "zoom": zoom(I, a.dir, t); return true;
      case "find": find(I, a); return true;
      case "ai": if (I !== M) return true; ai.paused = !ai.paused; if (ai.paused) detachAi(); paint(M); linkState(); return true;
      case "extensions": return I === M ? listExtensions() : [];
      case "ext-remove": return removeExtension(a.id, false);
      case "ext-options": { const x = X().getExtension(a.id); const o = x && (x.manifest.options_ui?.page || x.manifest.options_page); if (o) newTab(M, x.url + o, true); return true; }
      case "ext-load": return loadUnpacked();
      case "store": if (I === M) newTab(M, "https://chromewebstore.google.com/", true); return true;
      case "vpn": return vpnInfo();
      case "vpn-set": { const c = { mode: ["off", "tor", "wireguard", "proxy"].includes(a.mode) ? a.mode : "off" }; if (typeof a.country === "string" && a.country in vpn.COUNTRIES) c.country = a.country; if (typeof a.proxy === "string") c.proxy = a.proxy.trim().slice(0, 300); if (c.mode === "proxy" && !c.proxy && !store.vpn.proxy) { closeIt(); openSettings(I, "vpn"); return vpnInfo(); } if (c.mode === "wireguard" && !vpn.hasWg() && !(await vpnFile(w))) return vpnInfo(); return vpnSet(c, w); }
      case "vpn-file": await vpnFile(w); return vpnInfo();
      case "vpn-check": await vpn.check(I.ses); return vpnInfo();
      case "vpn-new": if (await vpn.newRoute()) { for (const x of instances) if (x.ses) { try { await x.ses.closeAllConnections(); } catch {} } await vpn.check(I.ses); toast(I, "New Tor route" + (vpn.status().ip ? ": sites now see " + vpn.status().ip : "")); } return vpnInfo();
      // tools (the ⋯ menu)
      case "shot": {
        closeIt(); if (!t) return false;
        await new Promise((r) => setTimeout(r, 120));                  // the menu is gone from the picture
        const img = await t.wc.capturePage(); if (img.isEmpty()) return false;
        await copyImage(img.toPNG()).catch((e) => log("browser: copy picture: " + e.message));
        const p = savedFile(I, "Screenshot " + stamp() + ".png", img.toPNG(), t);
        toast(I, `Screenshot copied and saved to ${path.basename(path.dirname(p))}`); return true;
      }
      case "pdf": {
        closeIt(); if (!t || !/^https?:|^file:/.test(t.wc.getURL())) return false;
        const name = (t.wc.getTitle() || "Page").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 120).trim() + ".pdf";
        const r = await dialog.showSaveDialog(w || undefined, { title: "Save page as PDF", defaultPath: path.join(dlDir(), name), filters: [{ name: "PDF", extensions: ["pdf"] }] });
        if (r.canceled || !r.filePath) return false;
        const pdf = await t.wc.printToPDF({ printBackground: true, margins: { marginType: "default" } });
        savedFile(I, r.filePath, pdf, t, true); toast(I, "Saved as PDF"); return true;
      }
      case "reader": case "pip": {
        closeIt(); if (!t || !/^https?:/.test(t.wc.getURL())) { toast(I, cmd === "reader" ? "The reader view works on web pages" : "Picture in picture works on web pages"); return false; }
        const r = await t.wc.executeJavaScript(cmd === "reader" ? T.READER : T.PIP, true).catch(() => "none");
        if (r === "none") toast(I, cmd === "reader" ? "No article found on this page" : "No video on this page");
        return r;
      }
      case "copy-link": { closeIt(); if (!t) return false; clipboard.writeText(cleanUrl(t.wc.getURL())); toast(I, "Link copied, without tracking tags"); return true; }
      case "duplicate": closeIt(); if (t) newTab(I, t.wc.getURL(), true, I.tabs.indexOf(t) + 1); return true;
      case "mute-tab": if (t) { t.wc.setAudioMuted(!t.wc.isAudioMuted()); paint(I); } return true;
    }
    return null;
  }

  // a short note under the toolbar ("Link copied" ...)
  // (in the popover layer, centred under the toolbar; not while a panel is open, which shows what happened itself)
  async function toast(I, text) {
    const w = host(I); if (!w || popsOf(I).some((p) => p.kind !== "toast")) return;
    const [W] = w.getContentSize(), top = I.win ? I.top : I.dock && I.dock.rect ? I.dock.rect.y : 0, x = I.win ? 0 : I.dock && I.dock.rect ? I.dock.rect.x : 0, wd = I.win ? W : I.dock && I.dock.rect ? I.dock.rect.width : W;
    const p = popOf(w); p.toast = String(text).slice(0, 160);
    if (p.open && p.kind === "toast") closePop(p, false);
    await showPop(I, w, "toast", { x, y: top - 4, w: wd, h: 0 }, "center");
    const at = p.at; setTimeout(() => { if (p.open && p.kind === "toast" && p.at === at) closePop(p, false); }, 2600);
  }
  // a picture to the clipboard (Electron 44 copies with ClipboardItem; older ones with writeImage)
  async function copyImage(png) {
    const { ClipboardItem, nativeImage } = require("electron");
    if (typeof clipboard.writeImage === "function") return clipboard.writeImage(nativeImage.createFromBuffer(png));
    return clipboard.write([new ClipboardItem({ "image/png": new Blob([png], { type: "image/png" }) })]);
  }
  const stamp = () => { const d = new Date(), z = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())}`; };
  // a file the browser made itself (a screenshot, a PDF): saved, and listed with the downloads
  function savedFile(I, nameOrPath, buf, t, isPath) {
    let p = isPath ? nameOrPath : path.join(dlDir(), nameOrPath);
    if (!isPath) { const ext = path.extname(p), stem = p.slice(0, p.length - ext.length); for (let i = 2; fs.existsSync(p); i++) p = `${stem} (${i})${ext}`; }
    fs.writeFileSync(p, buf);
    let h = ""; try { h = new URL(t.wc.getURL()).hostname; } catch {}
    dls.unshift({ id: ++dlN, name: path.basename(p), path: p, state: "completed", pct: 100, size: buf.length, got: buf.length, at: Date.now(), host: h });
    if (dls.length > 40) dls.pop();
    paintAll(); return p;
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
    if (c && k === "d" && !i.shift) { toolbar(I, "bm-toggle", {}); return true; }
    if (c && i.shift && k === "b") { setSetting(I, "settings", "bar", !store.settings.bar); return true; }
    if (c && k === "h") { openSettings(I, "history"); return true; }
    if (c && k === "j") { if (I.win) send("downloads"); else shell.openPath(dlDir()); return true; }
    if (c && i.shift && k === "Delete") { openSettings(I, "privacy"); return true; }
    if (k === "F9") { toolbar(I, "reader", {}); return true; }
    if (c && i.shift && k === "s") { toolbar(I, "shot", {}); return true; }
    if (i.alt && k === "Home") { toolbar(I, "home", {}); return true; }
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
    if (/^(https?|file|chrome-extension):/i.test(s) || /^about:blank$/i.test(s)) return clean(s);
    if (/^moonbase:\/\/(newtab|settings)\b/i.test(s)) return s;
    if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(s)) return "http://" + s;
    if (!/\s/.test(s) && /^[^/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(s)) return clean("https://" + s);
    return engine().q + encodeURIComponent(s);
  }

  // ---------- menus ----------
  function contextMenu(I, t, p) {
    const wc = t.wc, items = [];
    if (p.misspelledWord) { for (const s of (p.dictionarySuggestions || []).slice(0, 5)) items.push({ label: s, click: () => wc.replaceMisspelling(s) }); if (items.length) items.push({ type: "separator" }); }
    if (p.linkURL) items.push({ label: "Open link in new tab", click: () => newTab(I, clean(p.linkURL), false) }, ...(I === M ? [{ label: "Open link in private window", click: () => openPrivate(clean(p.linkURL)) }] : []), { label: "Copy link address", click: () => clipboard.writeText(clean(p.linkURL)) }, { type: "separator" });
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
  function bmMenu(I, u) {
    const b = store.bookmarks.find((x) => x.u === u); if (!b) return;
    Menu.buildFromTemplate([
      { label: "Open in new tab", click: () => newTab(I, b.u, true) },
      ...(I === M ? [{ label: "Open in private window", click: () => openPrivate(b.u) }] : []),
      { label: "Copy address", click: () => clipboard.writeText(b.u) },
      { type: "separator" },
      { label: "Remove bookmark", click: () => toolbar(I, "bm-del", { u }) },
      { label: "Hide bookmarks bar", click: () => setSetting(I, "settings", "bar", false) },
    ]).popup({ window: I.win || undefined });
  }
  // Clear when the browser closes: history, cookies and sign-ins, site data and the cache (bookmarks, extensions and settings stay)
  async function wipe(ses) {
    try { data.clear(); for (const t of M.tabs) t.wc.navigationHistory.clear(); } catch {}
    try { await ses.clearStorageData({ storages: ["cookies", "filesystem", "indexdb", "localstorage", "shadercache", "websql", "serviceworkers", "cachestorage"] }); await ses.clearCache(); } catch (e) { log("browser: wipe: " + e.message); }
  }
  async function clearData(a = {}) {
    const what = [a.history && "history", a.cookies && "cookies and sign-ins", a.cache && "cached files"].filter(Boolean);
    if (!what.length) return settingsState(M);
    const r = await dialog.showMessageBox(host(M) || undefined, { type: "warning", buttons: ["Clear", "Cancel"], defaultId: 1, cancelId: 1, title: "Clear browsing data", message: "Clear Moonbase Browser's " + what.join(", ") + "?", detail: a.cookies ? "You'll be signed out of the sites in this browser. Extensions and bookmarks stay." : "Extensions and bookmarks stay." });
    if (r.response !== 0) return settingsState(M);
    if (a.history) { data.clear(); for (const t of M.tabs) t.wc.navigationHistory.clear(); }
    if (a.cookies) await M.ses.clearStorageData({ storages: ["cookies", "filesystem", "indexdb", "localstorage", "shadercache", "websql", "serviceworkers", "cachestorage"] });
    if (a.cache) await M.ses.clearCache();
    paint(M);
    return { ...settingsState(M), cleared: what };
  }

  // ---------- settings (moonbase://settings) ----------
  const ZOOMS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75];
  function settingsState(I) {
    return {
      private: I.kind === "private", main: I === M, dark: dark() || I.kind === "private", settings: { ...store.settings }, dlDir: dlDir(), zooms: ZOOMS,
      privacy: { ...store.privacy, allow: [...store.privacy.allow] }, engines: Object.entries(ENGINES).map(([k, e]) => ({ k, name: e.name })),
      stats: { ...store.stats }, ready: !!blocker,
      vpn: vpnInfo(),
      perms: Object.entries(store.perms).map(([k, v]) => { const i = k.lastIndexOf("|"), o = k.slice(0, i), perm = k.slice(i + 1); let host = o; try { host = new URL(o).host; } catch {} return { key: k, host, perm, label: ASK[perm] || perm, allow: v }; }).sort((x, y) => x.host.localeCompare(y.host)),
      bookmarks: store.bookmarks, historyCount: data.size(),
      extensions: I === M ? listExtensions() : [],
      ai: { paused: ai.paused, linked: link.open },
      about: { version: app.getVersion(), chrome: process.versions.chrome, electron: process.versions.electron },
    };
  }
  function setSetting(I, group, k, v) {
    if (group === "privacy") {
      if (["block", "thirdParty", "doh", "cleanLinks", "httpsOnly", "hideIp", "warnRisky", "clearOnClose"].includes(k)) setPrivacy(k, !!v);
      else if (k === "search" && ENGINES[v]) setPrivacy("search", v);
    } else if (group === "settings") {
      const S = store.settings;
      if (k === "theme" && ["system", "light", "dark"].includes(v)) S.theme = v;
      else if (k === "bar") S.bar = !!v;
      else if (k === "startup" && ["restore", "newtab"].includes(v)) S.startup = v;
      else if (k === "newtab" && ["moonbase", "engine"].includes(v)) S.newtab = v;
      else if (k === "zoom" && ZOOMS.includes(Number(v))) S.zoom = Number(v);
      else if (k === "askDownload") S.askDownload = !!v;
      else return settingsState(I);
      save();
      if (k === "theme") for (const x of instances) if (x.retheme) x.retheme();
    }
    paintAll();
    return settingsState(I);
  }
  // Settings opens as a tab (or comes to the front if one is open already)
  function openSettings(I, section) {
    const u = "moonbase://settings/" + (/^[a-z]+$/.test(section || "") ? section : "");
    const open = I.tabs.find((x) => /^moonbase:\/\/settings\b/.test(x.wc.getURL()));
    if (open) { open.wc.loadURL(u).catch(() => {}); select(I, open.id); }
    else newTab(I, u, true);
  }
  const paintAll = () => { for (const x of instances) paint(x); pagesState(); };
  // the open Settings pages hear about changes (the VPN connecting, a download dir picked ...)
  let pageT = 0;
  function pagesState() {
    clearTimeout(pageT);
    pageT = setTimeout(() => { for (const I of instances) for (const t of I.tabs) if (/^moonbase:\/\/settings\b/.test(t.wc.getURL())) { try { t.wc.send("mbb-page-state", settingsState(I)); } catch {} } }, 80);
  }

  // ---------- popovers: the menu, trackers, the site, the VPN, downloads and the address bar's suggestions. browser-pop.html draws
  // them in a see-through view above the page, one per window they're shown in (the browser's own, or Moonbase's when docked) ----------
  const pops = new Map();
  const rectOf = (r) => ({ x: Number(r && r.x) || 0, y: Number(r && r.y) || 0, w: Number(r && r.w) || 0, h: Number(r && r.h) || 0 });
  function popOf(w) {
    let p = pops.get(w.id);
    if (p && !p.view.webContents.isDestroyed()) return p;
    const view = new WebContentsView({ webPreferences: { partition: UI_PARTITION, contextIsolation: true, sandbox: false, preload: path.join(assetsDir, "browser-ui-preload.js") } });
    view.setBackgroundColor("#00000000");
    view.setVisible(false);
    const wid = w.id;
    p = { view, w, I: null, kind: "", anchor: null, align: "left", open: false };
    p.ready = new Promise((r) => view.webContents.once("did-finish-load", r));
    view.webContents.loadFile(path.join(assetsDir, "browser-pop.html"));
    view.webContents.on("will-navigate", (e) => e.preventDefault());
    view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    // a click anywhere else closes it (the address bar's list closes with the address bar)
    view.webContents.on("blur", () => { if (p.open && p.kind !== "omni") setTimeout(() => { if (p.open && !view.webContents.isDestroyed() && !view.webContents.isFocused()) closePop(p); }, 80); });
    w.contentView.addChildView(view);
    w.once("closed", () => { pops.delete(wid); try { view.webContents.close(); } catch {} });
    pops.set(wid, p);
    return p;
  }
  async function showPop(I, w, kind, anchor, align = "left") {
    if (!w || w.isDestroyed()) return;
    const p = popOf(w);
    if (p.open && p.kind === kind && p.I === I && kind !== "omni") { closePop(p); return; }      // its button again: closes it
    p.I = I; p.kind = kind; p.anchor = anchor; p.align = align; p.open = true; p.at = Date.now();
    p.view.setVisible(false);
    w.contentView.addChildView(p.view);          // above the pages
    await p.ready;
    if (!p.open || p.kind !== kind) return;
    p.view.webContents.send("mbb-pop", { kind, data: await popData(I, kind), dark: dark() || I.kind === "private", private: I.kind === "private", width: kind === "omni" ? Math.round(anchor.w) : 0 });
  }
  function sizePop(p, wd, ht) {
    if (!p.open || !p.w || p.w.isDestroyed()) return;
    const [W, H] = p.w.getContentSize(), m = 14;                 // the popover draws a 14px margin around itself for its shadow
    const w = Math.min(W, Math.round(Number(wd) || 0) + 2 * m), h = Math.min(H - 4, Math.round(Number(ht) || 0) + 2 * m);
    let x = p.align === "right" ? p.anchor.x + p.anchor.w - w + m : p.align === "center" ? p.anchor.x + (p.anchor.w - w) / 2 : p.anchor.x - m;
    let y = p.anchor.y + p.anchor.h + (p.kind === "omni" ? 4 : 6) - m;
    x = Math.max(0, Math.min(W - w, x)); y = Math.max(0, Math.min(H - h, y));
    p.view.setBounds({ x: Math.round(x), y: Math.round(y), width: w, height: h });
    const fresh = p.shownKind !== p.kind || !p.view.getVisible(); p.shownKind = p.kind;
    if (!p.view.getVisible()) p.view.setVisible(true);
    if (fresh && p.kind !== "omni" && p.kind !== "toast") p.view.webContents.focus();       // also when one panel turns into another
  }
  function closePop(p, tell = true) {
    if (!p || !p.open) return;
    const kind = p.kind;
    p.open = false; p.kind = ""; p.shownKind = "";
    try { p.view.setVisible(false); } catch {}
    if (tell && p.I && p.I.win && p.w === p.I.win && !p.I.win.isDestroyed()) p.I.win.webContents.send("mbb-key", "pop-closed:" + kind);
    if (kind === "omni" && p.I) p.I.omni = null;
  }
  const popsOf = (I) => [...pops.values()].filter((p) => p.open && p.I === I);
  async function refreshPops(I) {
    for (const p of popsOf(I)) if (/^(shield|vpn|dl|menu)$/.test(p.kind)) { try { p.view.webContents.send("mbb-pop", { kind: p.kind, data: await popData(I, p.kind), dark: dark() || I.kind === "private", private: I.kind === "private", update: true }); } catch {} }
  }
  async function popData(I, kind) {
    const t = cur(I), url = t ? t.wc.getURL() : "";
    if (kind === "menu") return { web: /^https?:/.test(url), muted: !!(t && t.wc.isAudioMuted()), zoom: t ? Math.round(t.wc.getZoomFactor() * 100) : 100, own: !!I.win, docked: !I.win, private: I.kind === "private", main: I === M, closed: I.closed.length, bookmarked: isBm(url), canBm: /^https?:|^moonbase:\/\/settings/.test(url), full: !!(I.win && I.win.isFullScreen()), bookmarks: store.bookmarks.slice(0, 10), ai: I === M ? { paused: ai.paused, linked: link.open } : null };
    if (kind === "shield") {
      const site = /^https?:/.test(url) ? siteOf(url) : "";
      return { on: !!store.privacy.block, ready: !!blocker, blocked: t ? t.blocked || 0 : 0, hosts: t && t.hosts ? [...t.hosts].sort((a, b) => b[1] - a[1]).slice(0, 8) : [], more: t && t.hosts ? Math.max(0, t.hosts.size - 8) : 0, site, allowed: !!site && store.privacy.allow.includes(site), total: store.stats.blocked, engine: engine().name, thirdParty: !!store.privacy.thirdParty, doh: !!store.privacy.doh, cleanLinks: store.privacy.cleanLinks !== false, httpsOnly: !!store.privacy.httpsOnly, hideIp: !!store.privacy.hideIp, warnRisky: !!store.privacy.warnRisky, vpn: vpn.status().state === "on" ? vpn.status().mode : "" };
    }
    if (kind === "site") {
      let origin = "", hostName = ""; try { const x = new URL(url); if (/^https?:/.test(x.protocol)) { origin = x.origin; hostName = x.hostname; } } catch {}
      let cookies = 0; try { if (origin) cookies = (await I.ses.cookies.get({ url })).length; } catch {}
      const c = hostName && certs.get(hostName);
      return { cert: c ? { by: c.org || c.issuer, until: c.until, ok: c.ok } : null, httpOk: !!hostName && httpOk.has(hostName.toLowerCase()), url, host: hostName, secure: /^https:/.test(url), internal: /^moonbase:/.test(url), perms: origin ? Object.entries(store.perms).filter(([k]) => k.startsWith(origin + "|")).map(([k, v]) => ({ key: k, label: ASK[k.slice(origin.length + 1)] || k.slice(origin.length + 1), allow: v })) : [], cookies, private: I.kind === "private", bookmarked: isBm(url) };
    }
    if (kind === "vpn") return vpnInfo();
    if (kind === "dl") return { list: dls.map(dlView), dir: dlDir() };
    if (kind === "omni") return I.omni || { items: [], sel: -1 };
    if (kind === "toast") { const p = [...pops.values()].find((x) => x.I === I && x.kind === "toast"); return { text: p ? p.toast : "" }; }
    return {};
  }

  // ---------- the address bar: suggestions from open tabs, bookmarks and history, and the search ----------
  function suggest(I, text) {
    const q = String(text || "").trim(); if (!q) return [];
    const out = [], seen = new Set(), add = (x) => { if (x.u && seen.has(x.u)) return; if (x.u) seen.add(x.u); out.push(x); };
    const search = { kind: "search", u: engine().q + encodeURIComponent(q), t: q, sub: "Search " + engine().name };
    const go = fixUrl(q);
    if (go !== search.u) add({ kind: "go", u: go, t: go.replace(/^https?:\/\//, ""), sub: "Go to this address" });
    add(search);
    const ws = q.toLowerCase().split(/\s+/).filter(Boolean), m = (s) => ws.every((w) => s.toLowerCase().includes(w));
    for (const x of I.tabs) if (x.id !== I.active && m(x.wc.getTitle() + " " + x.wc.getURL())) add({ kind: "tab", id: x.id, u: x.wc.getURL(), t: x.wc.getTitle() || x.wc.getURL(), sub: "Switch to this tab" });
    for (const b of store.bookmarks) if (m(b.t + " " + b.u)) add({ kind: "bm", u: b.u, t: b.t || b.u, sub: b.u });
    if (I.kind !== "private") for (const e of data.match(q, 6)) add({ kind: "hist", u: e.u, t: e.t || e.u, sub: e.u });
    return out.slice(0, 8);
  }
  async function omni(I, a) {
    const items = suggest(I, a.text);
    I.omni = { items, sel: -1 };
    const open = popsOf(I).find((p) => p.kind === "omni");
    if (!items.length || !I.win) { if (open) closePop(open, false); I.omni = null; return true; }
    if (open) { open.anchor = rectOf(a.anchor); open.view.webContents.send("mbb-pop", { kind: "omni", data: I.omni, dark: dark() || I.kind === "private", private: I.kind === "private", width: Math.round(open.anchor.w), update: true }); }
    else await showPop(I, I.win, "omni", rectOf(a.anchor), "left");
    return true;
  }
  function omniMove(I, d) {
    if (!I.omni || !I.omni.items.length) return null;
    const n = I.omni.items.length;
    I.omni.sel = I.omni.sel + d < -1 ? n - 1 : I.omni.sel + d >= n ? -1 : I.omni.sel + d;
    const p = popsOf(I).find((x) => x.kind === "omni");
    if (p) p.view.webContents.send("mbb-pop", { kind: "omni", data: I.omni, dark: dark() || I.kind === "private", private: I.kind === "private", width: Math.round(p.anchor.w), update: true });
    return I.omni.sel >= 0 ? I.omni.items[I.omni.sel] : null;
  }
  function omniGo(I, a) {
    const sel = I.omni && I.omni.sel >= 0 ? I.omni.sel : -1;
    if (sel >= 0) omniPick(I, sel, !!a.alt);
    else { const u = fixUrl(a.text); const t = cur(I); if (a.alt || !t) newTab(I, u, true); else { t.wc.loadURL(u).catch(() => {}); t.wc.focus(); } toolbar(I, "omni-close", {}); }
    return true;
  }
  function omniPick(I, i, alt) {
    const x = I.omni && I.omni.items[i];
    toolbar(I, "omni-close", {});
    if (!x) return;
    if (x.kind === "tab") return select(I, x.id);
    const t = cur(I);
    if (alt || !t) newTab(I, x.u, true); else { t.wc.loadURL(clean(x.u)).catch(() => {}); t.wc.focus(); }
  }

  // ---------- downloads and permissions ----------
  const dls = []; let dlN = 0;
  const dlDir = () => (store.settings.downloadDir && fs.existsSync(store.settings.downloadDir) ? store.settings.downloadDir : app.getPath("downloads"));
  const dlView = (d) => ({ id: d.id, name: d.name, state: d.state, pct: d.pct, size: d.size, got: d.got, at: d.at, host: d.host });
  const dlSummary = () => ({ n: dls.length, active: dls.filter((d) => d.state === "progressing").length, pct: (() => { const a = dls.filter((d) => d.state === "progressing" && d.pct >= 0); return a.length ? Math.round(a.reduce((s, d) => s + d.pct, 0) / a.length) : -1; })(), last: dls[0] ? dls[0].id : 0 });
  function onDownload(I, item) {
    const dir = dlDir(), name = item.getFilename().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") || "download";
    const ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
    let p = path.join(dir, name); for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${stem} (${i})${ext}`);
    if (store.settings.askDownload) item.setSaveDialogOptions({ defaultPath: p }); else item.setSavePath(p);
    let host = ""; try { host = new URL(item.getURL()).hostname; } catch {}
    const d = { id: ++dlN, name: path.basename(p), path: p, state: "progressing", pct: 0, size: item.getTotalBytes(), got: 0, item, at: Date.now(), host, risky: T.RISKY.test(name) };
    // a kind of file that can run programs on your PC: kept only if you say so
    if (d.risky && store.privacy.warnRisky && !store.settings.askDownload) {
      item.pause();
      const parent = I.win && !I.win.isDestroyed() ? I.win : I.dock && !I.dock.win.isDestroyed() ? I.dock.win : undefined;
      dialog.showMessageBox(parent, { type: "warning", buttons: ["Keep it", "Delete it"], defaultId: 1, cancelId: 1, title: "Moonbase Browser · Download",
        message: `${name} can run programs on your PC`, detail: `It comes from ${host || "a website"}. Keep it only if you trust where it comes from and wanted this file. Windows will check it again when you open it.` })
        .then((r) => { if (!d.item) return; if (r.response === 0) item.resume(); else item.cancel(); })
        .catch(() => item.cancel());
    }
    dls.unshift(d); if (dls.length > 40) dls.pop();
    paintAll();
    item.on("updated", () => { const tot = item.getTotalBytes(); d.size = tot; d.got = item.getReceivedBytes(); d.pct = tot ? Math.round(d.got / tot * 100) : -1; const sp = item.getSavePath(); if (sp) { d.path = sp; d.name = path.basename(sp); } paintAll(); });
    item.once("done", (_e2, state) => { d.state = state; d.item = null; const sp = item.getSavePath(); if (sp) { d.path = sp; d.name = path.basename(sp); } if (state === "completed") { T.markFromInternet(d.path, item.getURL(), item.getReferrer ? item.getReferrer() : ""); downloads.add(d.path); } paintAll(); });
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
  function restore() { const s = store.settings.startup === "restore" && store.session.length ? store.session : [home()]; s.forEach((u, i) => newTab(M, u, i === 0)); }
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
    return { app: true, docked: !!(M.dock && !(M.win && !M.win.isDestroyed())), private: false, url: t ? t.wc.getURL() : "", title: t ? t.wc.getTitle() : "", back: !!(nav && nav.canGoBack()), fwd: !!(nav && nav.canGoForward()), loading: !!(t && t.wc.isLoading()), dialog: null, download: "", active: M.active, tabs: M.tabs.map((x) => ({ id: x.id, title: x.wc.getTitle() || x.wc.getURL() || "New tab", url: x.wc.getURL() })), shield: snapshot(M).shield, vpn: vpnInfo(), bookmarked: !!(t && isBm(t.wc.getURL())), dl: dlSummary() };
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
    } else if (/^\/browser\/(menu|shield|vpn|site|dl)$/.test(p) && M.dock && !M.dock.win.isDestroyed()) {
      const kind = p.slice(9), w = M.dock.win, z = w.webContents.getZoomFactor() || 1;
      const r = { x: (Number(j.x) || 0) * z, y: (Number(j.y) || 0) * z, w: (Number(j.w) || 0) * z, h: (Number(j.h) || 0) * z };
      showPop(M, w, kind, r, kind === "shield" || kind === "site" ? "left" : "right");
    }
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
      if (!t || m.type === "newtab") t = newTab(M, m.url, true); else t.wc.loadURL(clean(m.url)).catch(() => {});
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
    vpn: { set: vpnSet, info: vpnInfo, newRoute: () => toolbar(M, "vpn-new", {}) },
    close() { vpn.stop(); data.flush(); save(); clearTimeout(link.timer); try { link.ws && link.ws.close(); } catch {} for (const I of [...instances]) if (I.win && !I.win.isDestroyed()) I.win.close(); },
  };
}
module.exports = { create, cleanUrl };
