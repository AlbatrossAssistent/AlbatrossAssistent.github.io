"use strict";
// The scanner of Moonbase and Gluco: the camera fills the screen, a round window with points gliding around it, and a tick when a
// code is found. Reads the ring code (ringread.js) and normal QR codes. The reading runs beside the page (a worker), so the picture
// and the points stay smooth. Nothing leaves the device.
//   openScanner({ title, hint, wrong, done, starting, cancel, light, accept(text) -> value or null, qr: { url } or { source } })
//     -> the value, or null when closed; throws what the camera said when it can't be used
(function (root) {
  const TAU = Math.PI * 2, clamp = (x) => Math.max(0, Math.min(1, x)), ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
  const CSS = `
.rs { position: fixed; inset: 0; margin: auto; padding: 0; border: 0; width: 100vw; height: 100vh; height: 100dvh; max-width: none; max-height: none; border-radius: 0 !important; outline: none; background: #000; color: #fff; overflow: hidden; opacity: 0; transition: opacity .28s ease; font: 400 16px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: none; }
.rs.on { opacity: 1; } .rs::backdrop { background: rgba(0,0,0,.6); }
.rs video, .rs canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; border-radius: 0; }
.rs video { object-fit: cover; opacity: 0; transition: opacity .6s ease, transform .75s cubic-bezier(.45,.05,.2,1); } .rs.live video { opacity: 1; }
.rs .rs-top, .rs .rs-low { position: absolute; left: 0; right: 0; padding: 0 28px; text-align: center; }
.rs .rs-top { top: calc(env(safe-area-inset-top, 0px) + 44px); } .rs .rs-low { bottom: calc(env(safe-area-inset-bottom, 0px) + 36px); display: flex; justify-content: center; gap: 12px; }
.rs h2 { all: unset; display: block; font-size: 26px; line-height: 1.2; font-weight: 600; letter-spacing: -.4px; color: #fff; }
.rs p { margin: 8px auto 0; max-width: 320px; font-size: 16px; color: rgba(255,255,255,.78); min-height: 1.4em; }
.rs button.rs-b { all: unset; box-sizing: border-box; min-width: 112px; min-height: 48px; padding: 0 24px; border-radius: 24px; text-align: center; font-size: 16px; font-weight: 500; line-height: 48px; color: #fff; background: rgba(60,60,64,.72); cursor: pointer; -webkit-tap-highlight-color: transparent; transition: background .2s, opacity .3s; }
.rs button.rs-b:hover { background: rgba(84,84,90,.8); } .rs button.rs-b:focus-visible { outline: 2px solid #fff; outline-offset: 3px; } .rs button.rs-b[aria-pressed=true] { background: #fff; color: #000; } .rs button.rs-b[hidden] { display: none; }
.rs.found .rs-low { opacity: 0; pointer-events: none; transition: opacity .3s; }
@media (min-width: 700px) { .rs { width: 420px; height: min(720px, 92vh); border-radius: 36px !important; } }
@media (prefers-reduced-motion: reduce) { .rs, .rs video { transition: none; } }`;

  // ---------- reading, beside the page ----------
  const WORK = `
let g = null, n = 0, bd = null;
(async () => { try { if (self.BarcodeDetector && (await BarcodeDetector.getSupportedFormats()).includes("qr_code")) bd = new BarcodeDetector({ formats: ["qr_code"] }); } catch {} if (!bd && QRURL) try { importScripts(QRURL); } catch {} })();
onmessage = async (e) => {
  let { bmp, buf, w, h } = e.data, r = null;
  try {
    if (bmp) { w = bmp.width; h = bmp.height; if (!g || g.canvas.width !== w || g.canvas.height !== h) g = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true }); g.drawImage(bmp, 0, 0); bmp.close(); }
    const im = bmp ? g.getImageData(0, 0, w, h) : new ImageData(new Uint8ClampedArray(buf), w, h);
    r = ringRead(im.data, w, h);
    if (!r && n++ % 2) {
      if (bd) { const q = (await bd.detect(im))[0]; if (q) r = { text: q.rawValue, pts: q.cornerPoints.map((p) => ({ x: p.x, y: p.y })) }; }
      else if (self.jsQR) { const q = jsQR(im.data, w, h, { inversionAttempts: "dontInvert" }), l = q && q.location; if (q) r = { text: q.data, pts: [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner] }; }
    }
  } catch {}
  postMessage(r);
};`;
  function reader(qr) {
    let w = null, wait = null, c = null, g = null;
    const url = URL.createObjectURL(new Blob([root.ringReadSource, ";\n", (qr && qr.source) || "", ";\nconst QRURL = ", JSON.stringify((qr && qr.url) || ""), ";\n", WORK], { type: "text/javascript" }));
    try { w = new Worker(url); w.onmessage = (e) => { const f = wait; wait = null; if (f) f(e.data); }; w.onerror = () => { w = null; const f = wait; wait = null; if (f) f(null); }; } catch { w = null; }
    const pixels = (v) => { if (!c) { c = document.createElement("canvas"); g = c.getContext("2d", { willReadFrequently: true }); } if (c.width !== v.videoWidth || c.height !== v.videoHeight) { c.width = v.videoWidth; c.height = v.videoHeight; } g.drawImage(v, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
    return {
      async read(v) {
        if (!w) { const d = pixels(v); return root.ringRead(d.data, d.width, d.height); }       // no workers here: the rings at least
        let m, move;
        if (root.OffscreenCanvas && root.createImageBitmap) try { const bmp = await createImageBitmap(v); m = { bmp }; move = [bmp]; } catch {}
        if (!m) { const d = pixels(v); m = { buf: d.data.buffer, w: d.width, h: d.height }; move = [m.buf]; }
        if (!w) return null;
        return new Promise((ok) => { wait = ok; w.postMessage(m, move); });
      },
      end() { if (w) w.terminate(); w = null; URL.revokeObjectURL(url); const f = wait; wait = null; if (f) f(null); },
    };
  }

  // ---------- the round window: points gliding around it, which close into a ring when the code is found ----------
  const DOTS = Array.from({ length: 260 }, (_, i) => { const f = (k) => { const x = Math.sin(i * k + 1.7) * 43758.5453; return x - Math.floor(x); }; return { a: (i / 260) * TAU, v: 0.1 + 0.16 * f(12.9898), o: f(78.233), p: f(37.719) * TAU, s: f(4.1414) }; });
  function paint(g, W, H, t, hit, still) {
    const D = Math.min(W * 0.78, H * 0.46, 360), R = D / 2, x = W / 2, y = H * 0.5, f = hit == null ? 0 : ease(hit / 520), tick = hit == null ? 0 : ease((hit - 380) / 480);
    g.clearRect(0, 0, W, H);
    g.fillStyle = `rgba(0,0,0,${0.58 + 0.42 * (hit == null ? 0 : ease(hit / 160))})`; g.beginPath(); g.rect(0, 0, W, H); g.arc(x, y, R, 0, TAU, true); g.fill();
    const top = g.createLinearGradient(0, 0, 0, H * 0.3); top.addColorStop(0, "rgba(0,0,0,.45)"); top.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = top; g.fillRect(0, 0, W, H * 0.3);
    if (tick > 0) { g.fillStyle = `rgba(0,0,0,${0.5 * tick})`; g.beginPath(); g.arc(x, y, R, 0, TAU); g.fill(); }
    const T = still ? 0 : t / 1000; g.fillStyle = "#fff";
    for (const d of DOTS) {
      const a = d.a + T * d.v * (1 - 0.6 * f) + 0.16 * Math.sin(T * 0.5 + d.p), wave = Math.sin(a * 3 + T * 0.7) * 0.5 + Math.sin(a * 2 - T * 0.45 + 1) * 0.5;
      const r = R + (5 + 20 * d.o * (0.55 + 0.45 * wave)) * (1 - f) + 2 * f, depth = 0.5 + 0.5 * Math.sin(T * 0.8 + d.p);
      g.globalAlpha = (0.25 + 0.7 * depth) * (1 - d.o * 0.45) * (1 - f) + f; g.beginPath(); g.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, (0.8 + 1.3 * d.s * (0.5 + 0.5 * depth)) * (1 - f) + 2 * f, 0, TAU); g.fill();
    }
    g.strokeStyle = "#fff"; g.lineCap = g.lineJoin = "round"; g.lineWidth = 4;
    if (f > 0.5) { g.globalAlpha = (f - 0.5) * 2; g.beginPath(); g.arc(x, y, R + 2, 0, TAU); g.stroke(); }
    if (tick > 0) {       // the tick is drawn in one stroke
      g.globalAlpha = 1; g.lineWidth = 6; const u = R * 0.3, A = [-u, u * 0.05], B = [-u * 0.28, u * 0.75], C = [u * 1.05, -u * 0.7], k1 = clamp(tick / 0.35), k2 = clamp((tick - 0.35) / 0.65);
      g.beginPath(); g.moveTo(x + A[0], y + A[1]); g.lineTo(x + A[0] + (B[0] - A[0]) * k1, y + A[1] + (B[1] - A[1]) * k1); if (k2) g.lineTo(x + B[0] + (C[0] - B[0]) * k2, y + B[1] + (C[1] - B[1]) * k2); g.stroke();
    }
    g.globalAlpha = 1;
    return { x, y, D };
  }

  async function openScanner(o) {
    if (!document.getElementById("rsCss")) { const s = document.createElement("style"); s.id = "rsCss"; s.textContent = CSS; document.head.appendChild(s); }
    const box = document.createElement("dialog"); box.className = "rs"; box.tabIndex = -1; box.setAttribute("aria-label", o.title);
    box.innerHTML = '<video playsinline muted autoplay></video><canvas aria-hidden="true"></canvas><div class="rs-top"><h2></h2><p aria-live="polite"></p></div><div class="rs-low"><button class="rs-b" type="button" data-light aria-pressed="false" hidden></button><button class="rs-b" type="button" data-close></button></div>';
    const q = (s) => box.querySelector(s), v = q("video"), cv = q("canvas"), g = cv.getContext("2d"), say = (t) => { const p = q("p"); if (p.textContent !== t) p.textContent = t; };
    const calm = root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches;
    q("h2").textContent = o.title; q("[data-close]").textContent = o.cancel; q("[data-light]").textContent = o.light; say(o.starting);
    document.body.appendChild(box); box.showModal(); box.focus(); requestAnimationFrame(() => box.classList.add("on"));
    let stream = null, over = false, hit = null, win = null, eyes = null; const t0 = performance.now();
    const stopCamera = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; };
    const close = () => { if (over) return; over = true; stopCamera(); if (eyes) eyes.end(); box.classList.remove("on"); setTimeout(() => { try { box.close(); } catch {} box.remove(); }, calm ? 0 : 280); };
    openScanner.close = close; q("[data-close]").onclick = close; box.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
    (function frame() {
      if (!box.isConnected) return;
      const W = box.clientWidth, H = box.clientHeight, k = Math.min(root.devicePixelRatio || 1, 2.5), now = performance.now();
      if (W && H) { if (cv.width !== Math.round(W * k) || cv.height !== Math.round(H * k)) { cv.width = Math.round(W * k); cv.height = Math.round(H * k); } g.setTransform(k, 0, 0, k, 0, 0); win = paint(g, W, H, now - t0, hit == null ? null : calm ? 9999 : now - hit, calm); }
      requestAnimationFrame(frame);
    })();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false });
      if (over) { stopCamera(); return null; }
      v.srcObject = stream; await v.play().catch(() => {}); box.classList.add("live"); say(o.hint);
      const track = stream.getVideoTracks()[0], lamp = q("[data-light]");
      if (track.getCapabilities && (track.getCapabilities() || {}).torch) { lamp.hidden = false; lamp.onclick = () => { const on = lamp.getAttribute("aria-pressed") !== "true"; track.applyConstraints({ advanced: [{ torch: on }] }).then(() => lamp.setAttribute("aria-pressed", String(on))).catch(() => { lamp.hidden = true; }); }; }
      eyes = reader(o.qr); let strange = 0;
      while (!over) {
        const r = v.videoWidth ? await eyes.read(v).catch(() => null) : null; if (over) break;
        const value = r && r.text ? o.accept(r.text.trim()) : null;
        if (value != null) {
          // found: the code glides into the round window, the points close around it, a tick
          hit = performance.now(); say(o.done); box.classList.add("found"); v.pause(); if (navigator.vibrate) navigator.vibrate(25);
          const W = box.clientWidth, H = box.clientHeight, s = Math.max(W / v.videoWidth, H / v.videoHeight), xs = r.pts.map((p) => p.x), ys = r.pts.map((p) => p.y), mid = (l) => (Math.min(...l) + Math.max(...l)) / 2;
          const x = mid(xs) * s + (W - v.videoWidth * s) / 2, y = mid(ys) * s + (H - v.videoHeight * s) / 2, size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1) * s, k = Math.max(0.8, Math.min(3, (win.D * 0.86) / size));
          v.style.transformOrigin = "0 0"; v.style.transform = `translate(${win.x - x * k}px, ${win.y - y * k}px) scale(${k})`;
          await new Promise((ok) => setTimeout(ok, calm ? 500 : 1250));
          close(); return value;
        }
        if (r && r.text) strange = performance.now();
        say(strange && performance.now() - strange < 1800 ? o.wrong : o.hint);
        await new Promise((ok) => setTimeout(ok, 90));
      }
      return null;
    } catch (e) { const was = over; close(); if (was) return null; throw e; }
  }
  root.openScanner = openScanner;
})(window);
