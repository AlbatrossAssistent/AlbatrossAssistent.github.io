"use strict";
// The connect code as rings: white dots circle in tilted rings, lock into place and grow into the arcs of the ring code (ringread.js
// holds the format and reads it back), which keeps turning slowly. When a device connects, the rings burst into a tick. Only the
// scanners in Moonbase and Gluco read it, so a small button shows the same code as a normal QR code (qr.js) for a phone's camera app.
//   const r = connectCode()   box.append(r.el)   r.show(text)   r.connected()   r.hide()
//   connectIn(box, key, text)     the same, for pages that draw themselves again and again: the rings carry on where they were
(function (root) {
  const TAU = Math.PI * 2, SWIRL = 1300, SETTLE = 1500, BURST = 1300, AFTER = 3400, REST = 120e3;
  const clamp = (x) => Math.max(0, Math.min(1, x)), ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };

  // every ring as pieces { th: its middle, h: half a piece, l/r: does the neighbour join on } (also used by test/ring-code.js)
  function layout(text) {
    const code = root.ringEncode(text); if (!code) return null;
    const { FIRST, GAPS, edge } = root.RING, n = code.n, rings = [];
    const ring = (r, on, w, wide) => {
      const k = on.length, h = Math.PI / k, list = [];
      on.forEach((v, i) => { if (v) list.push({ th: (i + 0.5) * 2 * h, h, l: on[(i + k - 1) % k], r: on[(i + 1) % k], s: ((i * 7919 + k * 31) % 97) / 97 }); });
      rings.push({ r, w, list, pad: wide / r });
    };
    code.rows.forEach((row, i) => ring(FIRST + i, row, 0.62, 0.36));
    const gap = (th) => GAPS.some(([c, hw]) => Math.abs(Math.atan2(Math.sin(th - c), Math.cos(th - c))) < hw);
    ring(FIRST + n, Array.from({ length: 180 }, (_, i) => (gap((i + 0.5) * TAU / 180) ? 0 : 1)), 0.62, 0);
    ring(FIRST + n + 1, new Array(120).fill(1), 0.7, 0);
    return { rings, R: edge(n), n };
  }

  // one picture: t = ms since the start, b = ms since a device connected (null = not yet), still = no movement
  function draw(g, px, L, t, b, still) {
    const S = px / 2, u = S / (L.R + 2.6), k = still ? 1 : (t - SWIRL) / SETTLE, set = ease(k), grow = ease((k - 0.55) / 0.45);
    const bk = b == null ? 0 : still ? 1 : clamp(b / BURST), blow = 1 - Math.pow(1 - bk, 3), shrink = 1 - ease(bk * 3), fade = 1 - ease((bk - 0.25) / 0.75);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, px, px); g.translate(S, S);
    g.globalAlpha = 1; g.fillStyle = "#000"; g.beginPath(); g.arc(0, 0, S, 0, TAU); g.fill(); g.clip();       // always on black, also in a light theme
    g.strokeStyle = g.fillStyle = "#fff"; g.lineCap = "round";
    const turn = still ? 0 : t * 0.00007, ax = 0.6 + (still ? 0 : t * 0.0003), tilt = Math.cos((1 - set) * 1.0), left = still ? 0 : Math.max(0, 1 - clamp(k)) ** 2;
    g.rotate(ax); g.scale(1, tilt); g.rotate(-ax + turn);
    if (fade > 0.01) {
      L.rings.forEach((ring, i) => {
        // each ring spins its own way until it locks
        const spin = (i % 2 ? -1 : 1) * (2.2 + (i % 3) * 0.7) * left, r = ring.r * u * (1 + blow * 0.55) + (1 - set) * Math.sin(t * 0.002 + i) * 0.16 * u, w = ring.w * u * (0.62 + 0.38 * grow * shrink), G = grow * shrink, cap = 0.5 * w / r;
        g.lineWidth = w;
        for (const c of ring.list) {
          const th = c.th + spin, full = c.h - ring.pad, a = c.l ? c.h + 0.004 : Math.max(0, full), z = c.r ? c.h + 0.004 : Math.max(0, full), R = r * (1 + blow * c.s * 0.5);
          g.globalAlpha = (0.55 + 0.45 * Math.max(G, c.s)) * fade;
          if (G < 0.02) { g.beginPath(); g.arc(Math.cos(th) * R, Math.sin(th) * R, w / 2, 0, TAU); g.fill(); }
          else { g.beginPath(); g.arc(0, 0, R, th - a * G - cap * 0.001, th + z * G + cap * 0.001); g.stroke(); }
        }
      });
      g.globalAlpha = fade; g.beginPath(); g.arc(0, 0, root.RING.DOT * u * (0.5 + 0.5 * set) * shrink, 0, TAU); g.fill();
    }
    g.setTransform(1, 0, 0, 1, S, S);
    const tick = b == null ? 0 : still ? 1 : ease((b - 400) / 550);
    if (tick > 0) {
      g.globalAlpha = tick; g.lineWidth = 0.026 * S; g.lineJoin = "round";
      g.beginPath(); g.arc(0, 0, 0.32 * S, -Math.PI / 2, -Math.PI / 2 + TAU * tick); g.stroke();
      g.beginPath(); g.moveTo(-0.13 * S, 0.01 * S); g.lineTo(-0.035 * S, 0.105 * S); g.lineTo(0.15 * S, -0.095 * S); g.stroke();
    }
    g.restore();
  }

  function connectCode() {
    const make = (tag, css) => { const e = document.createElement(tag); e.style.cssText = css; return e; };
    const el = make("div", "width:100%;text-align:center"), square = make("div", "position:relative;width:100%;aspect-ratio:1"), cv = make("canvas", "position:absolute;inset:0;width:100%;height:100%;display:block");
    const flat = make("div", "position:absolute;inset:9%;background:#fff;border-radius:14px;overflow:hidden"), alt = make("button", "margin-top:8px;padding:8px 12px;min-height:36px;border:0;background:none;box-shadow:none;color:inherit;opacity:.75;font:inherit;font-size:13px;text-decoration:underline;cursor:pointer");
    const g = cv.getContext("2d"), calm = root.matchMedia ? root.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
    cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Ring code"); alt.type = "button"; square.append(cv, flat); el.append(square, alt);
    let L = null, text = "", normal = false, start = 0, hit = null, raf = 0, last = 0, drawn = "";
    const paint = () => {
      flat.hidden = !normal; flat.style.display = normal ? "" : "none"; cv.style.visibility = normal ? "hidden" : ""; alt.textContent = normal ? "Ring code" : "Normal QR code"; alt.style.display = L ? "" : "none";
      if (normal && drawn !== text) { flat.innerHTML = root.qrSvg(text, { dark: "#000", light: "#fff" }); const s = flat.querySelector("svg"); if (s) s.style.cssText = "display:block;width:100%;height:100%;padding:0"; drawn = text; }
    };
    const wake = () => { if (!raf && L && !normal) raf = requestAnimationFrame(frame); };
    function frame(now) {
      raf = 0; now = performance.now();
      if (!L || normal || !el.isConnected) return;
      if (hit != null && now - hit > AFTER) { hit = null; start = now; }       // back to the code, for the next device
      const t = Math.max(0, now - start), slow = hit == null && t > SWIRL + SETTLE;
      if (!slow || now - last > 45) {          // once it has settled, 20 pictures a second are plenty
        last = now;
        const at = cv.getBoundingClientRect(), px = Math.round(at.width * Math.min(root.devicePixelRatio || 1, 2.5));
        if (px && at.bottom > 0 && at.top < root.innerHeight) { if (cv.width !== px) cv.width = cv.height = px; draw(g, px, L, t, hit == null ? null : now - hit, calm.matches); }
        if (px && slow && (t > REST || calm.matches) && at.bottom > 0 && at.top < root.innerHeight) return;       // left open for long: it stands still
      }
      raf = requestAnimationFrame(frame);
    }
    alt.onclick = (e) => { e.stopPropagation(); normal = !normal; start = performance.now(); hit = null; paint(); wake(); };
    return {
      el, wake, get text() { return text; },
      show(t) { text = t; L = root.ringEncode ? layout(t) : null; normal = !L; start = performance.now(); hit = null; paint(); wake(); },
      connected() { if (!L || normal || hit != null) return; const now = performance.now(); start = Math.min(start, now - SWIRL - SETTLE); hit = now; wake(); },
      hide() { L = null; text = ""; if (raf) cancelAnimationFrame(raf); raf = 0; },
    };
  }
  const kept = new Map();
  function connectIn(box, key, text) {
    if (!box) return null;
    let r = kept.get(key); if (!r) kept.set(key, (r = connectCode()));
    if (r.el.parentNode !== box) box.replaceChildren(r.el);
    if (r.text !== text) r.show(text); else r.wake();
    return r;
  }
  Object.assign(root, { connectCode, connectIn });
  if (typeof module !== "undefined" && module.exports) module.exports = { connectCode, connectIn, layout, draw };
})(typeof window !== "undefined" ? window : globalThis);
