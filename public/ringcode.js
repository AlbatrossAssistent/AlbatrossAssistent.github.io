"use strict";
// The connect code as rings (the control center): white dots circle in rings, then settle into a QR code on a white disc, and burst
// outward when a device connects. A phone camera reads it like any other QR code. Needs qr.js (qrMatrix).
//   const r = ringCode(box)   r.show(text)   r.connected()   r.hide()
(function (root) {
  const TAU = Math.PI * 2, SWIRL = 1600, SETTLE = 1500, BURST = 1500, AFTER = 3600;
  const DISC = 0.74, INNER = [0.2, 0.29, 0.38, 0.47, 0.56, 0.65, 0.74], OUTER = [0.8, 0.87, 0.94];   // the canvas spans -1..1
  const clamp = (x) => Math.max(0, Math.min(1, x)), ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); }, mix = (a, b, t) => a + (b - a) * t;

  // the dots of one code: each has a place on a ring, and the dots of the code also a target (tx, ty)
  function layout(text) {
    const m = root.qrMatrix(text), n = m.length;
    const cell = DISC / ((n / 2) * Math.SQRT2 + 2.2);      // the whole code and a quiet margin fit on the disc
    const at = (i) => (i - (n - 1) / 2) * cell, dots = [];
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const add = (r, tx, ty) => dots.push({ r, tx, ty, a: rnd() * TAU, j: (rnd() - 0.5) * 0.018, w: (Math.round(r * 18) % 2 ? 1 : -1) * (0.32 + 0.22 / (r + 0.3)), s: 0.6 + rnd() * 0.7, d: rnd() * 0.35 });
    const total = INNER.reduce((a, b) => a + b, 0), pick = () => { let v = rnd() * total; return INNER.find((r) => (v -= r) <= 0) || DISC; };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if ((x < 7 && y < 7) || (x > n - 8 && y < 7) || (x < 7 && y > n - 8)) continue;     // the corner markers are drawn as rings
      if (m[y][x]) add(pick(), at(x), at(y));
    }
    for (let i = 0; i < 420; i++) add(pick());
    OUTER.forEach((r, k) => { for (let i = 0; i < 120 + k * 15; i++) add(r); });
    return { dots, cell, corners: [[3, 3], [n - 4, 3], [3, n - 4]].map(([x, y]) => [at(x), at(y)]) };
  }

  // one picture: t = ms since the start, b = ms since a device connected (null = not yet), still = no movement
  function draw(g, px, L, t, b, still) {
    const S = px / 2, sec = still ? 0 : t / 1000, k = still ? 1 : (t - SWIRL) / SETTLE, cell = L.cell;
    const bk = b == null ? 0 : still ? 1 : clamp(b / BURST), blow = 1 - Math.pow(1 - bk, 3);
    g.setTransform(S, 0, 0, S, S, S); g.clearRect(-1, -1, 2, 2);
    const set = ease(k), tilt = Math.cos((1 - set) * 0.95), ca = Math.cos(0.5 + sec * 0.22), sa = Math.sin(0.5 + sec * 0.22);
    // the disc opens from the centre; a dot is black on the disc and white off it
    const disc = DISC * ease((k - 0.3) / 0.6) * (1 - ease(bk * 3));
    if (disc > 0) { g.globalAlpha = 1; g.fillStyle = "#fff"; g.beginPath(); g.arc(0, 0, disc, 0, TAU); g.fill(); }
    for (const p of L.dots) {
      const a = p.a + p.w * sec, r = (p.r + p.j) * (1 + 0.025 * Math.sin(sec * 2 + p.r * 9) * (1 - set)), code = p.tx !== undefined;
      let x = Math.cos(a) * r, y = Math.sin(a) * r, size = 0.0055 * p.s, al = 0.45 + 0.42 * p.s;
      const u = x * ca + y * sa, v = (y * ca - x * sa) * tilt; x = u * ca - v * sa; y = u * sa + v * ca;
      if (code) { const q = ease((k - p.d) / 0.65); x = mix(x, p.tx, q); y = mix(y, p.ty, q); size = mix(size, cell * 0.46, q); al = mix(al, 1, q); }
      else if (p.r <= DISC) al *= 1 - ease(k / 0.45);
      if (bk) { const f = 1 + blow * (0.9 + p.s * 0.6); x *= f; y *= f; size = mix(size, 0.0055, ease(bk * 3)); al *= 1 - ease((bk - 0.3) / 0.7); }
      if (al < 0.01) continue;
      g.globalAlpha = Math.min(1, al); g.fillStyle = code && x * x + y * y < disc * disc ? "#000" : "#fff";
      g.beginPath(); g.arc(x, y, size, 0, TAU); g.fill();
    }
    const ca2 = ease((k - 0.8) / 0.2) * (1 - ease(bk * 8));
    if (ca2 > 0) {
      g.globalAlpha = ca2; g.strokeStyle = g.fillStyle = "#000"; g.lineWidth = cell;
      for (const [x, y] of L.corners) { g.beginPath(); g.arc(x, y, 3 * cell, 0, TAU); g.stroke(); g.beginPath(); g.arc(x, y, 1.55 * cell, 0, TAU); g.fill(); }
    }
    const tick = b == null ? 0 : still ? 1 : ease((b - 450) / 600);
    if (tick > 0) {
      g.globalAlpha = tick; g.strokeStyle = "#fff"; g.lineWidth = 0.022; g.lineCap = g.lineJoin = "round";
      g.beginPath(); g.arc(0, 0, 0.3, -Math.PI / 2, -Math.PI / 2 + TAU * tick); g.stroke();
      g.beginPath(); g.moveTo(-0.12, 0.01); g.lineTo(-0.03, 0.1); g.lineTo(0.14, -0.09); g.stroke();
    }
    g.globalAlpha = 1;
  }

  function ringCode(box) {
    const cv = document.createElement("canvas"), g = cv.getContext("2d");
    const calm = root.matchMedia ? root.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
    let L = null, start = 0, hit = null, raf = 0;
    cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "QR code"); box.replaceChildren(cv);
    function frame() {
      raf = 0;
      if (!L) return;
      const now = performance.now();
      if (hit != null && now - hit > AFTER) { hit = null; start = now; }       // back to the code, for the next device
      const px = Math.round(cv.clientWidth * Math.min(root.devicePixelRatio || 1, 2.5));
      if (px) { if (cv.width !== px) cv.width = cv.height = px; draw(g, px, L, Math.max(0, now - start), hit == null ? null : now - hit, calm.matches); }
      raf = requestAnimationFrame(frame);
    }
    return {
      show(text) { L = layout(text); start = performance.now(); hit = null; if (!raf) raf = requestAnimationFrame(frame); },
      connected() { if (!L || hit != null) return; const now = performance.now(); start = Math.min(start, now - SWIRL - SETTLE); hit = now; },
      hide() { L = null; if (raf) cancelAnimationFrame(raf); raf = 0; },
    };
  }
  root.ringCode = ringCode;
  if (typeof module !== "undefined" && module.exports) module.exports = { ringCode, layout, draw };
})(typeof window !== "undefined" ? window : globalThis);
