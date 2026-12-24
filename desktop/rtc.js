// Remote desktop as live video, the way Chrome Remote Desktop does it: the screen goes to the other device over WebRTC, directly
// between the two (no server in between once connected), as video (VP8/VP9/H.264, often hardware-encoded: after the first picture
// only what changed travels), with the mouse and keyboard coming back over a data channel of the same connection.
// The old way (JPEG pictures through the Albatross server, host/remotedesk.js) stays as the fallback, for when the two can't reach
// each other directly or this app isn't open.
//
// The connection is set up through the host (POST /pc/rtc, end-to-end encrypted with your code like everything else): the host
// hands the other device's offer to this app through a small server on 127.0.0.1 (port and a secret in %LOCALAPPDATA%\Albatross\
// rtc.json, which only your Windows account can read), and passes the answer back. WebRTC encrypts the video itself (DTLS-SRTP),
// and the keys it checks come inside that encrypted offer and answer, so the Albatross server can't see or change the picture.
//
// The screen is captured in a hidden window (rtc.html) in this app, where Chromium's screen capture and video encoder are. Inputs from
// the data channel go straight to this app's own copy of the remote-desktop PowerShell (host/remotedesk.ps1: the same mouse and keyboard
// as the old way, without the trip through the host and the desktop helper); if that can't start, to the host's /pc/desk.
// Fingers from a phone or tablet become Windows touch input there (as Chrome Remote Desktop does): Windows hides the mouse pointer
// while you touch, so it isn't in the video.
// "Hide the PC's monitor": the PC's monitors show a cover screen (cover.html) while the video still shows the desktop under it.
// While a device is connected a rainbow light runs around the monitor it sees, only there, not in the video (ring.js).
// During a session HDR is switched off (an HDR desktop blooms and looks washed out in the video), and the PC's own mouse pointer is
// hidden while the other device uses a mouse or the cover is on (the other device shows its own pointer); both come back 5 seconds
// after the session (a new session right after, for another quality or screen, doesn't flicker them).
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const { spawn } = require("child_process");
const { session } = require("electron");

function create({ directConn = null, BrowserWindow, screen, desktopCapturer, ipcMain, globalShortcut = null, assetsDir, scriptDir, dataDir = "", host = "http://127.0.0.1:4747", infoFile = "", log = () => {} }) {
  const INFO = infoFile || path.join(process.env.LOCALAPPDATA || "", "Albatross", "rtc.json"), DIR = path.dirname(INFO);     // tests pass their own file
  const token = crypto.randomBytes(24).toString("hex");
  let win = null, cur = null;          // the capture window and the session in it: { screen, id }

  // the hidden window's own session: it may capture the screen (nothing else may), and nothing it does touches the app's
  const ses = session.fromPartition("albatross-rtc");
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === "media"));
  ses.setPermissionCheckHandler((_wc, perm) => perm === "media");

  // the light around the monitor: live video asks for it as long as it's connected, the pictures of the old way through /ring
  const ring = require("./ring").create({ BrowserWindow, screen, assetsDir, log, live: () => (cur && cur.connected && cur.captureDisplay != null ? cur.displayId : null), covered: () => covers.length > 0 });

  function stop(why) {
    coverLater(); restoreLater();
    moveHeld = null; touchHeld = null; queuedMove = null;
    if (win && !win.isDestroyed()) win.destroy();
    if (cur) log("remote desktop video ended" + (why ? " (" + why + ")" : ""));
    win = null; cur = null;
  }
  const physicalBounds = d => screen.dipToScreenRect ? screen.dipToScreenRect(null, d.bounds) : d.bounds;
  // which of Windows' screens the host means (it sends that screen's place in physical pixels)
  function displayFor(rect) {
    const all = screen.getAllDisplays();
    if (!rect) return screen.getPrimaryDisplay();
    let best = all[0], score = Infinity;
    for (const d of all) {
      const p = physicalBounds(d);
      const s = Math.abs(p.x - rect.x) + Math.abs(p.y - rect.y) + Math.abs(p.width - rect.w) + Math.abs(p.height - rect.h);
      if (s < score) { score = s; best = d; }
    }
    return best;
  }
  async function offer(o) {
    stop("a new one");
    const selected = displayFor(o.rect);
    // "fit to my screen": the monitor switches to the resolution nearest the other device's screen shape before the capture starts
    if (o.fit && o.rect && psStart()) {
      clearTimeout(restoreT); restoreT = 0;
      const r = await psAsk("fit", { x: o.rect.x, y: o.rect.y, w: Number(o.fit.w) || 0, h: Number(o.fit.h) || 0 }, 6000).catch(() => null);
      if (r && r.w) { fitted = true; o.rect = { ...o.rect, w: r.w, h: r.h }; log("remote desktop: the monitor shows " + r.w + "x" + r.h + " to fit the other screen"); await new Promise((ok) => setTimeout(ok, 1500)); }
    } else if (!o.fit && fitted) { fitted = false; psWrite("fit", { back: true }); await new Promise((ok) => setTimeout(ok, 1500)); }
    const d = screen.getAllDisplays().find(display => display.id === selected.id);
    if (!d) throw new Error("The selected display disconnected during setup.");
    const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
    const src = sources.find(s => String(s.display_id) === String(d.id))
      || (sources.length === 1 && screen.getAllDisplays().length === 1 && sources[0]);
    if (!src) throw new Error("Live video couldn't identify the selected display");
    const id = crypto.randomBytes(16).toString("hex");
    cur = { screen: o.screen, display: o.display, id, captureDisplay: String(d.id), displayId: d.id };
    // the mouse and keyboard's PowerShell starts now, not at the first click (starting it takes a second or two); HDR goes off before
    // the capture starts, so the video starts with the right colours
    let hdrReady;
    if (psStart()) {
      psKeep(); clearTimeout(restoreT); restoreT = 0;
      hdrReady = psAsk("hdr", { off: true }, 6000).then(r => {
        if (r?.changed) { hdrOff = true; log("remote desktop: HDR off on " + r.changed + " monitor(s)"); }
      }, () => {});
    }
    win = new BrowserWindow({ show: false, width: 320, height: 240, webPreferences: { session: ses, preload: path.join(assetsDir, "rtc-preload.js"), contextIsolation: true, sandbox: false, backgroundThrottling: false } });
    const updateBounds = (_event, display) => {
      if (cur?.id !== id || display.id !== d.id) return;
      const b = physicalBounds(display);
      cur.rect = { x: b.x, y: b.y, w: b.width, h: b.height };
      moveHeld = null; touchHeld = null;
    };
    const removed = (_event, display) => { if (cur?.id === id && display.id === d.id) stop("display disconnected"); };
    screen.on("display-metrics-changed", updateBounds);
    screen.on("display-removed", removed);
    win.on("closed", () => {
      screen.removeListener("display-metrics-changed", updateBounds);
      screen.removeListener("display-removed", removed);
      if (cur?.id === id) { win = null; cur = null; }
    });
    updateBounds(null, screen.getAllDisplays().find(display => display.id === d.id) || d);
    await Promise.all([win.loadFile(path.join(assetsDir, "rtc.html")), hdrReady]);
    const maxW = Math.min(cur.rect.w, Math.max(640, Number(o.maxW) || 1920)), maxH = Math.round(maxW * cur.rect.h / cur.rect.w);
    cur.captureWidth = Math.min(1280, maxW);
    // up to 120 frames a second (the most Chromium's screen capture gives), but never more than the monitor shows: a 60 Hz
    // monitor has nothing new between its own 60 pictures
    const hz = Math.round(Number(d.displayFrequency) || 60), top = Math.max(60, Math.min(120, hz));
    const fps = Math.max(5, Math.min(top, Number(o.fps) || 30));
    const sdp = await win.webContents.executeJavaScript(`start(${JSON.stringify({ sdp: String(o.sdp || ""), sourceId: src.id, maxW, maxH, fps, hz, bitrate: Number(o.bitrate) || 0, trickle: o.trickle === true, turn: o.turn })})`);
    log("remote desktop video: " + maxW + "x" + maxH + " up to " + fps + " fps (monitor " + hz + " Hz)");
    // nobody connected within 30 seconds (the other device gave up, or no direct way between the two): close it
    setTimeout(() => { if (cur && cur.id === id && !cur.connected) stop("never connected"); }, 30000);
    return { sdp, iceSession: o.trickle ? id : undefined };
  }

  // ---------- the cover: the PC's monitors show a cover screen, the video doesn't ----------
  // Windows leaves a window out of every screen capture when asked (setContentProtection: WDA_EXCLUDEFROMCAPTURE, Windows 10 2004
  // and later), so whoever is at the PC sees the cover while the video shows the desktop under it. Clicks, touches and keys go
  // through it (it can't be clicked or focused). It goes when you switch it off, 5 seconds after the session ends (so the new session
  // after changing the quality or the screen doesn't uncover it in between), or with Ctrl+Alt+Shift+U on the PC.
  // Windows forgets the exclusion when a window is first shown (measured: set before showing, the window was in the capture), so it's
  // set after showing, and again every second along with putting the cover back on top of windows that came up since.
  let hdrOff = false, ptrHidden = false, restoreT = 0, fitted = false;
  // while the pointer is hidden, Ctrl+Alt+Shift+U at the PC always brings it back (and closes the cover, if it's on)
  const keysBack = () => { if (cur) cur.mouse = false; coverDrop(); pointer(false); };
  function pointer(hide) {
    if (hide === ptrHidden || !psStart()) return;
    ptrHidden = hide; psWrite("pointer", { hide });
    try { if (globalShortcut) { if (hide && !globalShortcut.isRegistered(COVER_KEY)) globalShortcut.register(COVER_KEY, keysBack); if (!hide && !covers.length) globalShortcut.unregister(COVER_KEY); } } catch {}
  }
  function restoreNow() {
    clearTimeout(restoreT); restoreT = 0;
    if (ptrHidden && !covers.length) pointer(false);
    if (hdrOff && ps) { hdrOff = false; psWrite("hdr", { off: false }); log("remote desktop: HDR back on"); }
    if (fitted && ps) { fitted = false; psWrite("fit", { back: true }); log("remote desktop: the monitor's own resolution again"); }
  }
  function restoreLater() { clearTimeout(restoreT); restoreT = setTimeout(restoreNow, 5000); }
  let covers = [], coverOff = 0, coverTick = 0, coverWatch = false;
  function addCover(d) {
    const b = d.bounds;
    const w = new BrowserWindow({ x: b.x, y: b.y, width: b.width, height: b.height, show: false, frame: false, resizable: false, movable: false, focusable: false, skipTaskbar: true,
      alwaysOnTop: true, hasShadow: false, backgroundColor: "#000000", title: "Under operation of Albatross", webPreferences: { sandbox: true, contextIsolation: true } });
    w.setAlwaysOnTop(true, "screen-saver");
    w.setIgnoreMouseEvents(true, { forward: false });
    w.loadFile(path.join(assetsDir, "cover.html")).catch(() => {});
    w.showInactive(); w.setBounds(b); w.setBounds(b);      // twice: a monitor with another scaling gets the right size the second time
    w.displayId = d.id;
    w.setContentProtection(true);
    setTimeout(() => { if (!w.isDestroyed()) w.setContentProtection(true); }, 100);
    covers.push(w);
  }
  const COVER_KEY = "CommandOrControl+Alt+Shift+U";
  function coverOn() {
    clearTimeout(coverOff); coverOff = 0;
    if (covers.length) return;
    for (const d of screen.getAllDisplays()) addCover(d);
    coverTick = setInterval(coverFit, 1000);
    if (!coverWatch) { coverWatch = true; for (const ev of ["display-metrics-changed", "display-added", "display-removed"]) screen.on(ev, () => { if (covers.length) setTimeout(coverFit, 300); }); }
    // the keys at the PC: the cover goes, and the pointer comes back for whoever sits there (even while the other device uses a mouse)
    try { if (globalShortcut && !globalShortcut.isRegistered(COVER_KEY)) globalShortcut.register(COVER_KEY, keysBack); } catch {}
    pointer(true);         // the pointer would show on top of the cover
    log("remote desktop: the PC's monitors show the cover");
  }
  // every second (and right after Windows changes a display): each cover exactly over its whole monitor, a new monitor covered too,
  // one that's gone uncovered; still out of the capture and on top
  function coverFit() {
    const ds = screen.getAllDisplays();
    for (const w of [...covers]) {
      if (w.isDestroyed()) continue;
      const d = ds.find((x) => x.id === w.displayId);
      if (!d) { w.destroy(); covers = covers.filter((x) => x !== w); continue; }
      const b = d.bounds, n = w.getBounds();
      if (n.x !== b.x || n.y !== b.y || n.width !== b.width || n.height !== b.height) { w.setBounds(b); w.setBounds(b); }
      w.setContentProtection(true); w.moveTop();
    }
    for (const d of ds) if (!covers.some((w) => !w.isDestroyed() && w.displayId === d.id)) addCover(d);
  }
  function coverDrop() {
    clearTimeout(coverOff); coverOff = 0; clearInterval(coverTick); coverTick = 0;
    if (!covers.length) return;
    for (const w of covers) try { if (!w.isDestroyed()) w.destroy(); } catch {}
    covers = [];
    try { if (globalShortcut && !ptrHidden) globalShortcut.unregister(COVER_KEY); } catch {}
    if (!cur || !cur.mouse) pointer(false);
    log("remote desktop: the cover is gone");
  }
  function coverLater() { if (covers.length && !coverOff) coverOff = setTimeout(coverDrop, 5000); }

  // ---------- mouse and keyboard from the data channel ----------
  // this app's own remotedesk.ps1: one line per input, answered in order; a mouse move waits only while two are unanswered (then
  // only the newest one goes)
  let ps = null, psBuf = "", pending = 0, moveHeld = null, relHeld = null, touchHeld = null, psIdle = 0, seqNo = 0;
  let vkOf = null, scanOf = null; try { ({ vkOf, scanOf } = require(path.join(scriptDir, "remotedesk.js"))); } catch {}
  function psStart() {
    if (ps && ps.exitCode === null && !ps.killed) return ps;
    if (!scriptDir || !vkOf) return null;
    try {
      ps = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(scriptDir, "remotedesk.ps1"), "-ManageDisplay"], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    } catch { ps = null; return null; }
    pending = 0; psBuf = "";
    ps.stdout.setEncoding("utf8");
    ps.stdout.on("data", (d) => {
      psBuf += d; let k;
      while ((k = psBuf.indexOf("\n")) >= 0) {
        const line = psBuf.slice(0, k).trimEnd(); psBuf = psBuf.slice(k + 1);
        const match = /^@@(\d+) (.*)$/.exec(line);
        if (!match) continue;
        const reply = asks.get(match[1]);
        if (reply) { asks.delete(match[1]); try { reply(JSON.parse(match[2])); } catch { reply(null); } }
        if (line.includes('"via":"mouse"')) noTouch();
        if (line.includes("Windows could not deliver keyboard input") && cur && win && !win.isDestroyed()) {
          win.webContents.executeJavaScript('say({t:"keyboardError"})').catch(() => {});
        }
        pending = Math.max(0, pending - 1);
        if (moveHeld && pending < 2) { const m = moveHeld; moveHeld = null; psWrite("move", m); }
        if (relHeld && pending < 2) relFlush();
        if (touchHeld && pending < 2) { const t = touchHeld; touchHeld = null; psWrite("touch", { pts: t }); }
      }
    });
    ps.on("exit", () => { ps = null; pending = 0; });
    ps.on("error", () => { ps = null; });
    return ps;
  }
  function psWrite(cmd, arg) {
    if (!psStart()) return false;
    psKeep();
    pending++; ps.stdin.write(JSON.stringify({ id: ++seqNo, cmd, arg }) + "\n");
    return seqNo;
  }
  // a command whose answer is needed (HDR off before the capture starts)
  const asks = new Map();
  function psAsk(cmd, arg, ms) {
    const id = psWrite(cmd, arg); if (!id) return Promise.reject(new Error("no PowerShell"));
    return new Promise((ok, no) => { const t = setTimeout(() => { asks.delete(String(id)); no(new Error("timeout")); }, ms); asks.set(String(id), (r) => { clearTimeout(t); ok(r); }); });
  }
  // Windows didn't take a finger as touch input: the other device goes back to imitating the mouse with touch (tap, long press,
  // two fingers to scroll), which it can do better than the first finger as the mouse here
  function noTouch() {
    if (!cur || cur.noTouch || !win || win.isDestroyed()) return;
    cur.noTouch = true; log("remote desktop: touch input refused, using the mouse");
    win.webContents.executeJavaScript('say({ t: "hello", touch: false })').catch(() => {});
  }
  // unused for 5 minutes: closed
  function psKeep() { clearTimeout(psIdle); psIdle = setTimeout(() => (cur || covers.length || hdrOff || ptrHidden || fitted ? psKeep() : psEnd()), 5 * 60e3); }
  // ended by closing its input: then it shows the pointer and switches HDR back on before it goes (killed, it couldn't)
  function psEnd() { const p = ps; if (!p) return; try { p.stdin.end(); } catch {} setTimeout(() => { try { if (p.exitCode === null) p.kill(); } catch {} }, 4000); }
  // a place in the picture (0..1) -> the screen's pixel
  const px = (o) => { const r = cur.rect, fx = Math.max(0, Math.min(1, Number(o.x) || 0)), fy = Math.max(0, Math.min(1, Number(o.y) || 0)); return { x: Math.round(r.x + fx * (r.w - 1)), y: Math.round(r.y + fy * (r.h - 1)) }; };
  // game mode's movements: while two are unanswered they add up, none is lost (a camera turn is the sum of them)
  function relFlush() { const r = relHeld; relHeld = null; if (r) psWrite("rel", r); }
  const rel = (v) => Math.max(-4000, Math.min(4000, Math.round(Number(v) || 0)));
  function direct(o) {
    if (!cur.rect || !vkOf) return false;
    const button = ["left", "right", "middle"].includes(o.button) ? o.button : "left";
    // Button and wheel events carry their own coordinates. Discard any older
    // buffered position before applying them, so the pointer cannot jump back.
    if (["down", "up", "click", "wheel", "touch"].includes(o.t)) moveHeld = null;
    if (o.t === "move") { const p = px(o); if (pending >= 2 && ps) { moveHeld = p; return true; } return psWrite("move", p); }
    if (o.t === "rel") {
      const dx = rel(o.dx), dy = rel(o.dy); if (!dx && !dy) return true;
      relHeld = { dx: (relHeld?.dx || 0) + dx, dy: (relHeld?.dy || 0) + dy };
      if (pending >= 2 && ps) return true;
      relFlush(); return true;
    }
    if (o.rel && (o.t === "down" || o.t === "up")) { relFlush(); return psWrite("press", { button, down: o.t === "down" }); }
    if (o.rel && o.t === "wheel") { relFlush(); return psWrite("wheelHere", { dy: Math.max(-2400, Math.min(2400, Math.round(Number(o.dy) || 0))), horizontal: !!o.horizontal }); }
    if (o.t === "down" || o.t === "up") return psWrite(o.t, { ...px(o), button });
    if (o.t === "click") return psWrite("click", { ...px(o), button, count: Math.max(1, Math.min(3, Number(o.count) || 1)) });
    if (o.t === "wheel") return psWrite("wheel", { ...px(o), dy: Math.max(-2400, Math.min(2400, Math.round(Number(o.dy) || 0))), horizontal: !!o.horizontal });
    if (o.t === "key" && o.scan && scanOf && scanOf(o.code)) return psWrite("scan", { sc: scanOf(o.code), down: !!o.down });
    if (o.t === "key") { const vk = vkOf(o.code || o.key); return vk ? psWrite("key", { vk, down: !!o.down }) : true; }
    if (o.t === "combo") { const vks = String(o.combo || "").split("+").map((x) => vkOf(x.trim())).filter(Boolean).slice(0, 4); return vks.length ? psWrite("combo", { vks }) : true; }
    if (o.t === "text") return psWrite("text", { text: String(o.text || "").slice(0, 2000) });
    // fingers (s: 0 down, 1 moved, 2 up), every finger that's down in each frame; a frame of only moves may wait (then only the
    // newest goes), a finger going down or up never does, and no older move comes after it
    if (o.t === "touch") {
      const pts = (Array.isArray(o.pts) ? o.pts : []).slice(0, 10).map((c) => ({ id: Math.max(0, Math.min(9, Math.floor(Number(c.id) || 0))), ...px(c), s: c.s === "down" ? 0 : c.s === "up" ? 2 : 1 }));
      if (!pts.length) return true;
      if (pts.every((c) => c.s === 1) && pending >= 2 && ps) { touchHeld = pts; return true; }
      touchHeld = null;
      return psWrite("touch", { pts });
    }
    return true;
  }
  // the fallback: the host's /pc/desk, one after the other, mouse moves only the newest one
  let queue = Promise.resolve(), queuedMove = null;
  // (through remote desktop's own program when it runs, host/deskhost.js, so a host that is away doesn't matter)
  let deskHost = null; try { deskHost = require(path.join(scriptDir, "deskhost.js")); } catch {}
  const desk = async (o) => (deskHost && await deskHost.forward("POST", "/pc/desk", JSON.stringify(o), dataDir).catch(() => null)) || fetch(host + "/pc/desk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o), signal: AbortSignal.timeout(15000) }).catch(() => {});
  // The GDI capture helper runs separately from the PowerShell handling live input.
  // Only the active capture renderer can read the display selected for this connection.
  ipcMain.handle("rtc-capture-frame", async (e, since) => {
    const viewing = cur;
    if (!viewing?.connected || e.sender !== win?.webContents || viewing.readingFrame) throw new Error("Capture unavailable");
    const d = screen.getAllDisplays().find(display => String(display.id) === viewing.captureDisplay);
    if (!d) throw new Error("Display disconnected");
    const bounds = physicalBounds(d);
    viewing.readingFrame = true;
    try {
      const helper = require(path.join(scriptDir, "pcdesk.js"));
      const r = await helper.call("rd", { cmd: "shot", arg: { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height,
        max: viewing.captureWidth, q: 70, since: typeof since === "string" ? since.slice(0, 64) : "" } });
      if (viewing !== cur || !r.img) return null;
      return { id: r.id, jpeg: Buffer.from(r.img, "base64") };
    } finally { viewing.readingFrame = false; }
  });
  ipcMain.on("rtc-state", (e, s) => {
    if (!win || e.sender !== win.webContents || !cur) return;
    if (s === "connected") { cur.connected = true; clearTimeout(cur.lostT); ring.keep(cur.displayId, 5000); log("remote desktop video connected"); }
    // the other device went quiet (asleep, out of Wi-Fi): after 10 seconds the pointer comes back, before WebRTC gives up on it
    if (s === "disconnected") { clearTimeout(cur.lostT); cur.lostT = setTimeout(() => { if (cur && !covers.length) { cur.mouse = false; pointer(false); } }, 10000); }
    if (s === "closed" || s === "failed") stop(s);
  });
  ipcMain.on("rtc-input", (e, raw) => {
    if (!win || e.sender !== win.webContents || !cur) return;
    let o; try { o = JSON.parse(raw); } catch { return; }
    if (!o || typeof o.t !== "string") return;
    if (o.t === "bye") return stop("closed on the other device");
    if (o.t === "cover") return o.on ? coverOn() : coverDrop();
    if (o.t !== "pointer") cur.used = true;
    if (o.t === "pointer") { cur.mouse = !!o.hide; return pointer(!!o.hide || covers.length > 0); }
    if (direct(o)) return;
    if (o.t === "touch") {      // no way to touch directly: the finger that changed (or the first) as the mouse, through the host
      const pts = Array.isArray(o.pts) ? o.pts : [], f = pts.find((c) => c && c.s !== "move") || pts[0];
      if (!f) return;
      o = { t: f.s === "down" ? "down" : f.s === "up" ? "up" : "move", button: "left", x: f.x, y: f.y };
    }
    const msg = { ...o, screen: cur.screen, display: cur.display };
    if (o.t === "move" && queuedMove && queuedMove.screen === msg.screen) {
      Object.assign(queuedMove, msg); return;
    }
    queuedMove = o.t === "move" ? msg : null;
    queue = queue.then(() => {
      if (queuedMove === msg) queuedMove = null;
      return desk(msg);
    });
  });

  // ---------- the little server the host talks to ----------
  let offers = Promise.resolve(), latestOffer = 0;
  const server = http.createServer((req, res) => {
    const done = (st, j) => { res.writeHead(st, { "Content-Type": "application/json" }); res.end(JSON.stringify(j)); };
    if (req.method !== "POST" || req.headers["x-token"] !== token) return done(403, { error: "no" });
    let body = ""; req.on("data", (c) => { body += c; if (body.length > 2e5) req.destroy(); });
    req.on("end", async () => {
      let o = {}; try { o = JSON.parse(body || "{}"); } catch {}
      if (req.url === "/offer") {
        const order = ++latestOffer;
        // A retry can arrive while Windows is still opening a capture window for the previous offer.
        // Let that setup finish before replacing it and skip superseded requests in the queue.
        offers = offers.then(async () => {
          if (order !== latestOffer) return done(409, { error: "Live session changed" });
          try { done(200, await offer(o)); }
          catch (e) { stop("offer failed"); done(500, { error: e.message }); }
        });
        return;
      }
      // a device connecting straight to this PC (direct.js): its offer in, this PC's answer out
      if (req.url === "/direct") {
        if (!directConn) return done(404, { error: "unknown" });
        try { return done(200, await directConn.offer(o)); } catch (e) { return done(500, { error: e.message || String(e) }); }
      }
      if (req.url === "/ice") {
        if (!cur || cur.id !== o.iceSession || !win || win.isDestroyed()) return done(409, { error: "Live session changed" });
        const update = { after: Math.max(0, Math.min(128, Number(o.after) || 0)), candidates: Array.isArray(o.candidates) ? o.candidates.slice(0, 128) : [] };
        try { return done(200, await win.webContents.executeJavaScript(`exchangeIce(${JSON.stringify(update)})`)); }
        catch { return done(409, { error: "Live session ended" }); }
      }
      try {
        // "Disable screen" on the Monitor page: the cover on its own, without remote desktop (it stays until switched off or the keys)
        if (req.url === "/cover") { if (o.on === true) { coverOn(); clearTimeout(coverOff); coverOff = 0; } else if (o.on === false) coverDrop(); return done(200, { on: covers.length > 0 }); }
        // someone sees this monitor through the old way (host/remotedesk.js says so every few seconds)
        if (req.url === "/ring") { if (o.rect) ring.keep(displayFor(o.rect).id, 12000); return done(200, { on: ring.on() }); }
        // for the Log page (host/pclog.js): is someone looking, and did they use the mouse or keyboard (never what)
        if (req.url === "/viewing") return done(200, { on: !!(cur && cur.connected), used: !!(cur && cur.used) });
        if (req.url === "/stop") { stop("stopped"); return done(200, { ok: true }); }
        done(404, { error: "unknown" });
      } catch (e) { stop("error"); done(500, { error: e.message || String(e) }); }
    });
  });
  // the host finds this server through rtc.json; if it goes missing or another copy wrote its own there (a second start, a test),
  // it's written again within 10 seconds, or live video would quietly fall back to the slow pictures
  const writeInfo = () => {
    if (!server.listening) return;
    try { const i = JSON.parse(fs.readFileSync(INFO, "utf8")); if (i.token === token && i.port === server.address().port) return; } catch {}
    try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(INFO, JSON.stringify({ port: server.address().port, token, pid: process.pid })); } catch (e) { log("rtc: " + e.message); }
  };
  server.listen(0, "127.0.0.1", writeInfo);
  const keep = setInterval(writeInfo, 10000); keep.unref && keep.unref();
  return { stop, active: () => !!cur, close() { ipcMain.removeHandler("rtc-capture-frame"); clearInterval(keep); stop(); ring.drop(); coverDrop(); restoreNow(); psEnd(); try { server.close(); } catch {} try { const i = JSON.parse(fs.readFileSync(INFO, "utf8")); if (i.token === token) fs.unlinkSync(INFO); } catch {} } };
}
module.exports = { create };
