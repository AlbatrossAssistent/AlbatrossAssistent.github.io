"use strict";
// The connect code (ringread.js holds the format and reads it back): a globe of points that glide over it, then flow into the arcs of
// the ring code, which keeps turning slowly. When a device connects, the arcs dissolve into points again and draw a tick. Only the
// scanner of Moonbase and Gluco reads it (ringscan.js), so a button shows the same code as a normal QR code (qr.js) for a camera app.
//   const r = connectCode()   box.append(r.el)   r.show(text)   r.connected()   r.hide()
//   connectIn(box, key, text)     the same, for pages that draw themselves again and again: the rings carry on where they were
(function (root) {
  const TAU = Math.PI * 2, GLOBE = 4600, SETTLE = 1900, AFTER = 4200, REST = 120e3;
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
    return plan({ rings, R: edge(n), n });
  }

  // where point i of n is on the globe at t ms: it drifts with the globe's turning and with slow currents that gather and part the
  // points. x, y: -1..1 (seen a little in perspective), z: 1 = nearest
  const GOLD = Math.PI * (3 - Math.sqrt(5));
  function globe(i, n, t, out) {
    const s = t / 1000, y0 = 1 - (2 * (i + 0.5)) / n, r0 = Math.sqrt(1 - y0 * y0), a = i * GOLD + s * (0.34 + 0.16 * y0 * y0);
    let x = Math.cos(a) * r0, y = y0, z = Math.sin(a) * r0;
    const u = x + 0.2 * Math.sin(2.3 * y + 0.55 * s) + 0.1 * Math.sin(4.1 * z - 0.4 * s), v = y + 0.2 * Math.sin(2.1 * z + 0.45 * s + 1) + 0.1 * Math.sin(3.7 * x + 0.5 * s), w = z + 0.2 * Math.sin(2.5 * x - 0.5 * s + 2) + 0.1 * Math.sin(4.3 * y + 0.35 * s);
    const l = Math.hypot(u, v, w) || 1; x = u / l; y = v / l; z = w / l;
    const q = 0.42 + 0.12 * Math.sin(0.3 * s), Y = y * Math.cos(q) - z * Math.sin(q), Z = y * Math.sin(q) + z * Math.cos(q), k = 3.4 / (3.4 - Z);
    out.x = x * k * 0.95; out.y = Y * k * 0.95; out.z = Z; return out;
  }

  // the arcs as strokes, the points that make them up, and which point of the globe goes where
  function plan(L) {
    const arcs = [], spots = [], STEP = 0.43;
    for (const ring of L.rings) {
      const cells = ring.list, whole = cells.every((c) => c.l && c.r);
      if (whole) arcs.push({ r: ring.r, w: ring.w, a: 0, z: TAU });
      else cells.forEach((c, i) => { if (c.l) return; let j = i; while (cells[j % cells.length].r) j++; const e = cells[j % cells.length], pad = Math.min(c.h, ring.pad), z = e.th + e.h - pad + (j >= cells.length ? TAU : 0); arcs.push({ r: ring.r, w: ring.w, a: c.th - c.h + pad, z: Math.max(z, c.th) }); });
    }
    for (const c of arcs) { const n = Math.max(1, Math.round(((c.z - c.a) * c.r) / STEP) + (c.z - c.a < TAU ? 1 : 0)); for (let i = 0; i < n; i++) spots.push({ r: c.r, th: c.a + (c.z - c.a) * (c.z - c.a < TAU ? (n > 1 ? i / (n - 1) : 0.5) : i / n), w: c.w }); }
    const D = root.RING.DOT; for (let r = 0.2; r < D; r += 0.42) { const n = Math.max(1, Math.round((TAU * r) / 0.46)); for (let i = 0; i < n; i++) spots.push({ r: Math.min(r, D - 0.3), th: (i / n) * TAU, w: 0.6 }); }
    // nearest on the globe goes to nearest in the rings: band by band from the middle, then around, so that the points flow instead of crossing
    const n = spots.length, p = {}, total = Math.max(3400, n * 2), at = Array.from({ length: n }, (_, i) => { globe(Math.floor((i * total) / n), total, GLOBE + SETTLE * 0.4, p); return { i, r: Math.hypot(p.x, p.y), th: (Math.atan2(p.y, p.x) + TAU) % TAU }; });
    at.sort((a, b) => a.r - b.r); spots.sort((a, b) => a.r - b.r || a.th - b.th); const size = Math.max(24, Math.round(n / 14)), turn = (th) => ((th % TAU) + TAU) % TAU, to = new Array(n);
    for (let s = 0; s < n; s += size) { const A = at.slice(s, s + size).sort((a, b) => a.th - b.th), B = spots.slice(s, s + size).sort((a, b) => turn(a.th) - turn(b.th)); A.forEach((a, k) => { to[a.i] = { ...B[k], d: 0.28 * (B[k].r / L.R) + 0.1 * (((a.i * 7919) % 101) / 101) }; }); }
    // the tick: the outer points close in to its circle, the inner ones become the check mark, left to right
    const l1 = Math.hypot(0.095, 0.095), l2 = Math.hypot(0.185, 0.2), cut = l1 / (l1 + l2), inner = [...to].sort((a, b) => a.r - b.r).slice(0, Math.round(n * 0.3)).sort((a, b) => a.r * Math.cos(a.th) - b.r * Math.cos(b.th));
    inner.forEach((q, i) => { const f = i / Math.max(1, inner.length - 1); q.c = f < cut ? [-0.13 + (0.095 * f) / cut, 0.01 + (0.095 * f) / cut] : [-0.035 + (0.185 * (f - cut)) / (1 - cut), 0.105 - (0.2 * (f - cut)) / (1 - cut)]; });
    const points = new Array(total).fill(null); to.forEach((q, i) => { points[Math.floor((i * total) / n)] = q; });
    return Object.assign(L, { arcs, points });
  }

  // one picture: t = ms since the start, b = ms since a device connected (null = not yet), still = no movement
  function draw(g, px, L, t, b, still) {
    const S = px / 2, u = S / (L.R + 2.6), k = still ? 1 : (t - GLOBE) / SETTLE, n = L.points.length, hit = b != null, P = {}, cups = Array.from({ length: 16 }, () => []);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, px, px); g.translate(S, S);
    g.fillStyle = "#000"; g.beginPath(); g.arc(0, 0, S, 0, TAU); g.fill(); g.clip();       // always on black, also in a light theme
    const turn = still ? 0 : t * 0.00007, solid = still ? (hit ? 0 : 1) : ease((k - 0.86) / 0.14) * (hit ? 1 - ease(b / 160) : 1), out = hit ? 1 - ease((b - AFTER + 450) / 400) : 1;
    g.fillStyle = g.strokeStyle = "#fff"; g.lineCap = g.lineJoin = "round";
    if (solid > 0) {
      g.save(); g.rotate(turn); g.globalAlpha = solid;
      for (const a of L.arcs) { g.lineWidth = a.w * u; g.beginPath(); if (a.z - a.a < 1e-3) { g.arc(Math.cos(a.a) * a.r * u, Math.sin(a.a) * a.r * u, (a.w * u) / 2, 0, TAU); g.fill(); } else { g.arc(0, 0, a.r * u, a.a, a.z); g.stroke(); } }
      g.beginPath(); g.arc(0, 0, root.RING.DOT * u, 0, TAU); g.fill(); g.restore();
    }
    const come = still ? 1 : ease(t / 900), away = hit ? (still ? 1 : ease(b / 1150)) : 0, swell = hit && !still ? Math.sin(Math.PI * clamp(b / 1150)) : 0, line = hit ? (still ? 1 : ease((b - 1000) / 300)) : 0;
    const R = 0.78 * S * (0.72 + 0.28 * come);
    // some points become the rings; the others only belong to the globe and fade as it opens
    if (solid < 1 && line < 1) for (let i = 0; i < n; i++) {
      const q = L.points[i], rest = q ? 1 : L.thin && i % 2 ? 0 : 1 - ease(k / 0.55); if (rest <= 0) continue;
      const m = still ? 1 : q ? ease((k - q.d) / 0.62) : 0; globe(i, n, t, P);
      const depth = (P.z + 1) / 2, dot = (0.0028 + 0.0062 * depth * depth) * S;
      let x = P.x * R, y = P.y * R, s = dot, al = (0.1 + 0.9 * depth ** 1.7) * come * rest;
      if (m > 0) { const th = q.th + turn - (1 - m) * 0.55; x += (Math.cos(th) * q.r * u - x) * m; y += (Math.sin(th) * q.r * u - y) * m; s += ((q.w * u) / 2 - s) * m * m; al += (1 - al) * m; }
      if (hit) {
        const th = q.th + turn + away * 0.5, X = q.c ? q.c[0] * S : Math.cos(th) * 0.36 * S, Y = q.c ? q.c[1] * S : Math.sin(th) * 0.36 * S;
        x += (X - x) * away + P.x * 0.1 * S * swell; y += (Y - y) * away + P.y * 0.1 * S * swell; s += (0.013 * S - s) * Math.min(1, away + swell); al -= 0.45 * swell * (1 - depth);
      }
      al = clamp(al * out); if (al < 0.03) continue;
      // points of about the same brightness are drawn together: thousands of single circles would be slow
      const c = cups[Math.min(15, (al * 16) | 0)]; c.push(x, y, s);
    }
    cups.forEach((c, i) => {
      if (!c.length) return; g.globalAlpha = (i + 0.9) / 16; g.beginPath();
      for (let j = 0; j < c.length; j += 3) { const s = c[j + 2]; if (s < 0.75) g.rect(c[j] - s * 0.89, c[j + 1] - s * 0.89, s * 1.78, s * 1.78); else { g.moveTo(c[j] + s, c[j + 1]); g.arc(c[j], c[j + 1], s, 0, TAU); } }
      g.fill();
    });
    if (line > 0) {
      g.globalAlpha = line * out; g.lineWidth = 0.026 * S;
      g.beginPath(); g.arc(0, 0, 0.36 * S, 0, TAU); g.stroke();
      g.beginPath(); g.moveTo(-0.13 * S, 0.01 * S); g.lineTo(-0.035 * S, 0.105 * S); g.lineTo(0.15 * S, -0.095 * S); g.stroke();
    }
    g.restore();
  }

  function connectCode() {
    const make = (tag, css) => { const e = document.createElement(tag); e.style.cssText = css; return e; };
    const el = make("div", "width:100%;text-align:center"), square = make("div", "position:relative;width:100%;aspect-ratio:1"), cv = make("canvas", "position:absolute;inset:0;width:100%;height:100%;display:block");
    const flat = make("div", "position:absolute;inset:9%;background:#fff;border-radius:14px;overflow:hidden"), alt = make("button", "margin:14px auto 4px;padding:0 18px;min-height:36px;border:1px solid rgba(128,128,128,.4);border-radius:18px;background:none;box-shadow:none;color:inherit;font:inherit;font-size:13px;font-weight:500;cursor:pointer");
    const g = cv.getContext("2d"), calm = root.matchMedia ? root.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
    cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Ring code"); alt.type = "button"; square.append(cv, flat); el.append(square, alt);
    let L = null, text = "", normal = false, start = 0, hit = null, raf = 0, last = 0, took = 0, drawn = "";
    const paint = () => {
      flat.hidden = !normal; flat.style.display = normal ? "" : "none"; cv.style.visibility = normal ? "hidden" : ""; alt.textContent = normal ? "Ring code" : "Normal QR code"; alt.style.display = L ? "" : "none";
      if (normal && drawn !== text) { flat.innerHTML = root.qrSvg(text, { dark: "#000", light: "#fff" }); const s = flat.querySelector("svg"); if (s) s.style.cssText = "display:block;width:100%;height:100%;padding:0"; drawn = text; }
    };
    const wake = () => { if (!raf && L && !normal) raf = requestAnimationFrame(frame); };
    function frame(now) {
      raf = 0; now = performance.now();
      if (!L || normal || !el.isConnected) return;
      if (hit != null && now - hit > AFTER) { hit = null; start = now; }       // back to the code, for the next device
      const t = Math.max(0, now - start), slow = hit == null && t > GLOBE + SETTLE;
      if (!slow || now - last > 45) {          // once it has settled, 20 pictures a second are plenty
        last = now;
        const at = cv.getBoundingClientRect(), px = Math.round(at.width * Math.min(root.devicePixelRatio || 1, 2.5));
        if (px && at.bottom > 0 && at.top < root.innerHeight) { if (cv.width !== px) cv.width = cv.height = px; { draw(g, px, L, t, hit == null ? null : now - hit, calm.matches); took += (performance.now() - now - took) * 0.2; if (took > 11) L.thin = true; } }      // a slow phone: fewer points, still smooth
        if (px && slow && (t > REST || calm.matches) && at.bottom > 0 && at.top < root.innerHeight) return;       // left open for long: it stands still
      }
      raf = requestAnimationFrame(frame);
    }
    alt.onclick = (e) => { e.stopPropagation(); normal = !normal; start = performance.now(); hit = null; paint(); wake(); };
    return {
      el, wake, get text() { return text; },
      show(t) { text = t; L = root.ringEncode ? layout(t) : null; normal = !L; start = performance.now(); hit = null; paint(); wake(); },
      connected() { if (!L || normal || hit != null) return; const now = performance.now(); start = Math.min(start, now - GLOBE - SETTLE); hit = now; wake(); },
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
