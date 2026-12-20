// Direct connections: devices with your code talk to this PC straight over WebRTC (a data channel), instead of through the
// Albatross server. The server is only used to set the connection up (one small encrypted message each way), and as the
// fallback when the two can't reach each other directly, so it carries almost nothing.
//
// The device's offer arrives through the host (POST /direct/offer, end-to-end encrypted with your code); the host hands it to
// this app through rtc.js's small server on 127.0.0.1. The answer is made in a hidden window (direct.html), where Chromium's
// WebRTC is. Over the channel the device sends exactly what it would send through the server: an envelope sealed with your
// code. This file hands each envelope to the host (POST http://127.0.0.1:4747/direct/e2e), which checks and answers it like any
// other, and streams the host's sealed answer back. So this app never sees what is inside, and DTLS encrypts the channel too.
//
// Messages on the channel are JSON, at most about 16 KB each:
//   device → PC   { t: "q", id, d, end }   a piece of a request (its envelope), end: true on the last piece
//                 { t: "x", id }           stop that request
//   PC → device   { t: "h", id, s }        the answer starts (status)
//                 { t: "d", id, d }        a piece of the answer (the same text as through the server)
//                 { t: "e", id }           the answer is complete
//                 { t: "f", id, s, error } it failed
const http = require("http"), path = require("path");

function create({ BrowserWindow, ipcMain, assetsDir, host = "http://127.0.0.1:4747", desk = "http://127.0.0.1:4753", log = () => {} }) {
  let win = null, ready = null;
  const calls = new Map();       // id -> http request to the host
  let paused = false;            // the channel is backed up: the host's answers wait (remote desktop then skips frames)

  function open() {
    if (win && !win.isDestroyed()) return ready;
    win = new BrowserWindow({ show: false, width: 200, height: 200, skipTaskbar: true,
      webPreferences: { preload: path.join(assetsDir, "direct-preload.js"), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    win.on("closed", () => { win = null; ready = null; for (const c of calls.values()) c.destroy(); calls.clear(); });
    ready = win.loadFile(path.join(assetsDir, "direct.html"));
    return ready;
  }
  const mine = (e) => win && !win.isDestroyed() && e.sender === win.webContents;
  const toWin = (...a) => { if (win && !win.isDestroyed()) win.webContents.send("direct-out", ...a); };

  ipcMain.on("direct-req", (e, id, body) => {
    if (!mine(e) || typeof id !== "string" || typeof body !== "string" || calls.has(id)) return;
    // "desk:" in front: for remote desktop's own program (host/deskhost.js), so it works while the host is away
    const forDesk = body.startsWith("desk:"); if (forDesk) body = body.slice(5);
    const u = new URL(forDesk ? desk + "/e2e" : host + "/direct/e2e");
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: "POST", headers: { "Content-Type": "text/plain", "Content-Length": Buffer.byteLength(body) } }, (res) => {
      if (res.statusCode !== 200) {
        let t = ""; res.setEncoding("utf8"); res.on("data", (c) => { t += c; });
        res.on("end", () => { calls.delete(id); let err = ""; try { err = JSON.parse(t).error; } catch {} toWin("f", id, res.statusCode, err || "HTTP " + res.statusCode); });
        return;
      }
      toWin("h", id, 200);
      res.setEncoding("utf8");
      if (paused) res.pause();
      res.on("data", (c) => toWin("d", id, c));
      res.on("end", () => { calls.delete(id); toWin("e", id); });
      res.on("error", () => { calls.delete(id); toWin("f", id, 502, "The PC stopped answering"); });
      req.res = res;
    });
    req.on("error", (err) => { calls.delete(id); toWin("f", id, forDesk ? 404 : 503, "The Albatross host isn't running on the PC (" + err.code + ")"); });
    calls.set(id, req);
    req.end(body);
  });
  ipcMain.on("direct-abort", (e, id) => { if (!mine(e)) return; const c = calls.get(id); if (c) { calls.delete(id); c.destroy(); } });
  ipcMain.on("direct-pressure", (e, high) => {
    if (!mine(e) || paused === !!high) return;
    paused = !!high;
    for (const c of calls.values()) if (c.res) paused ? c.res.pause() : c.res.resume();
  });
  ipcMain.on("direct-log", (e, s) => { if (mine(e)) log("direct: " + String(s).slice(0, 300)); });

  // the device's offer -> this PC's answer (with its addresses in it)
  async function offer({ sdp, turn }) {
    if (typeof sdp !== "string" || !sdp || sdp.length > 100000) throw new Error("Missing offer");
    await open();
    const answer = await win.webContents.executeJavaScript(`answerOffer(${JSON.stringify(sdp)}, ${JSON.stringify(turn || null)})`);
    if (!answer) throw new Error("No answer");
    return { sdp: answer };
  }
  function close() {
    for (const c of calls.values()) c.destroy(); calls.clear();
    for (const ch of ["direct-req", "direct-abort", "direct-pressure", "direct-log"]) ipcMain.removeAllListeners(ch);
    if (win && !win.isDestroyed()) win.destroy();
  }
  return { offer, close };
}
module.exports = { create };
