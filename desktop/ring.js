// The rainbow light around the PC's monitor while someone uses it through remote desktop: whoever is at the PC sees that it's in use,
// the other device doesn't get it in its picture. Windows leaves the window out of every screen capture (setContentProtection, as with the
// cover in rtc.js); it forgets that when a window is first shown, so the light stays see-through until the exclusion is set.
// Before Windows 10 2004 there is no leaving out, only blacking out: then there's no light. Clicks and keys go through it.
const path = require("path"), os = require("os");
const canHide = (release = os.release(), platform = process.platform) => platform === "win32" && Number(release.split(".")[2]) >= 19041;

// live(): the id of the monitor a connected session shows, or null. covered(): the cover is on (it stays above the light).
function create({ BrowserWindow, screen, assetsDir, live, covered = () => false, log = () => {}, can = canHide(), now = Date.now }) {
  let w = null, id = null, until = 0, tick = 0;
  function drop() {
    clearInterval(tick); tick = 0; until = 0; id = null;
    const old = w; w = null;
    if (old) { try { if (!old.isDestroyed()) old.destroy(); } catch {} log("remote desktop: the light around the monitor is off"); }
  }
  function open(d) {
    const b = d.bounds, win = w = new BrowserWindow({ x: b.x, y: b.y, width: b.width, height: b.height, show: false, frame: false, transparent: true, resizable: false, movable: false, focusable: false, skipTaskbar: true,
      alwaysOnTop: true, hasShadow: false, title: "Moonbase remote desktop light", webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
    id = d.id;
    win.setAlwaysOnTop(true, "screen-saver"); win.setIgnoreMouseEvents(true, { forward: false });
    const alive = () => w === win && !win.isDestroyed();
    win.loadFile(path.join(assetsDir, "ring.html")).then(() => {
      if (!alive()) return;
      win.showInactive(); win.setBounds(b); win.setBounds(b);      // twice: a monitor with another scaling gets the right size the second time
      win.setContentProtection(true);
      setTimeout(() => {
        if (!alive()) return;
        win.setContentProtection(true);
        win.webContents.executeJavaScript('document.body.className = "on"').catch(() => {});
        log("remote desktop: the light around the monitor is on");
      }, 250);
    }).catch(() => { if (alive()) drop(); });
  }
  // every second: still wanted, on the right monitor, exactly over it, on top (but under the cover) and out of the capture
  function fit() {
    const on = live(); if (on != null) keep(on, 5000);
    if (!w) return;
    const d = screen.getAllDisplays().find((x) => x.id === id);
    if (now() > until || !d || w.isDestroyed()) return drop();
    const b = d.bounds, n = w.getBounds();
    if (n.x !== b.x || n.y !== b.y || n.width !== b.width || n.height !== b.height) { w.setBounds(b); w.setBounds(b); }
    w.setContentProtection(true); if (!covered()) w.moveTop();
  }
  // light on this monitor for at least ms more (a session that starts again within that time doesn't flicker)
  function keep(displayId, ms) {
    if (!can) return;
    const d = screen.getAllDisplays().find((x) => x.id === displayId); if (!d) return;
    if (w && (id !== displayId || w.isDestroyed())) drop();
    until = Math.max(until, now() + ms);
    if (!w) { open(d); clearInterval(tick); tick = setInterval(fit, 1000); tick.unref && tick.unref(); }
  }
  return { keep, drop, fit, on: () => !!w };
}
module.exports = { create, canHide };
