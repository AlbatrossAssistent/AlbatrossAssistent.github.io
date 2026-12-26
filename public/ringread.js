"use strict";
// Moonbase's ring code: what the rings hold, and reading them from a camera picture. Drawn by ringcode.js.
// From the centre: a white dot, rings of white arcs (a piece of arc = 1, a gap = 0), a ring with three uneven gaps that shows
// which way is up, and a closed outer ring. Two fifths of the bytes are Reed-Solomon error correction; a checksum guards the rest.
// A phone's own camera app can't read it: only this reader can (Moonbase -> Scan, Gluco -> Scan).
//   ringEncode(text) -> { n, rows: [[0/1 …] per ring], text } or null when it's too long
//   ringRead(rgba, width, height) -> { text, pts: the four corners around it } or null
(function () {
function ringLib(root) {
  const TAU = Math.PI * 2;
  // lengths in ring widths: the dot, the first data ring, then one ring per width
  const DOT = 1.9, FIRST = 3.4, CELL = 1.15, MIN = 6, MAX = 18;
  const GAPS = [[0, 0.36], [1.95, 0.17], [4.05, 0.17]];              // the direction ring's gaps: middle and half width (radians)
  const cells = (i) => Math.floor((TAU * (FIRST + i)) / CELL);
  const sizes = {};
  function size(n) { if (sizes[n]) return sizes[n]; let c = 0; for (let i = 0; i < n; i++) c += cells(i); const total = c >> 3; return (sizes[n] = { total, data: Math.floor(total * 0.6) }); }
  const edge = (n) => FIRST + n + 1.35;                             // the outside of the closed ring

  // ---------- text <-> bytes ----------
  const PRE = ["", "code:", "albatross-gluco:https://burrow-72h3.onrender.com/hook/", "albatross-gluco:https://", "gluco-peer:2:", "gluco-peer:", "https://"];
  const SETS = ["ABCDEFGHJKLMNPQRSTUVWXYZ23456789", "0123456789abcdef.:", "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_/.:"];
  const crc = (b) => { let c = 0xffff; for (const x of b) { c ^= x << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; } return c; };
  const packed = (len, base) => { let v = 1n, n = 0; const top = BigInt(base) ** BigInt(len); while (v < top) { v <<= 8n; n++; } return n; };
  function pack(text) {
    const m = /(?:^|[#?&]code=)([A-HJ-NP-Z2-9]{4})-?([A-HJ-NP-Z2-9]{4})-?([A-HJ-NP-Z2-9]{4})-?([A-HJ-NP-Z2-9]{4})$/.exec(text);
    const t = m ? "code:" + m.slice(1).join("") : text;
    let p = 0; PRE.forEach((x, i) => { if (t.startsWith(x) && x.length > PRE[p].length) p = i; });
    const rest = t.slice(PRE[p].length), s = SETS.findIndex((a) => [...rest].every((c) => a.includes(c)));
    let body, count;
    if (s < 0) { body = [...new TextEncoder().encode(rest)]; count = body.length; }
    else { let v = 0n; const base = BigInt(SETS[s].length); for (const c of rest) v = v * base + BigInt(SETS[s].indexOf(c)); count = rest.length; body = []; for (let i = packed(count, SETS[s].length); i > 0; i--) { body.unshift(Number(v & 255n)); v >>= 8n; } }
    if (count > 255) return null;
    const out = [(p << 2) | (s < 0 ? 3 : s), count, ...body], c = crc(out);
    return [...out, c >> 8, c & 255];
  }
  function unpack(b) {
    const p = b[0] >> 2, s = b[0] & 3, count = b[1];
    if (PRE[p] === undefined) return null;
    const n = s === 3 ? count : packed(count, SETS[s].length);
    if (n + 4 > b.length || crc(b.slice(0, n + 2)) !== ((b[n + 2] << 8) | b[n + 3])) return null;
    const body = b.slice(2, n + 2); let rest = "";
    if (s === 3) rest = new TextDecoder().decode(Uint8Array.from(body));
    else { let v = 0n; for (const x of body) v = (v << 8n) | BigInt(x); const base = BigInt(SETS[s].length); for (let i = 0; i < count; i++) { rest = SETS[s][Number(v % base)] + rest; v /= base; } }
    return p === 1 ? (rest.length === 16 ? rest.match(/.{4}/g).join("-") : null) : PRE[p] + rest;
  }

  // ---------- Reed-Solomon over GF(256) ----------
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0), inv = (a) => EXP[255 - LOG[a]];
  function rsAdd(data, ec) {
    let g = [1]; for (let i = 0; i < ec; i++) { const h = new Array(g.length + 1).fill(0); g.forEach((c, j) => { h[j] ^= c; h[j + 1] ^= mul(c, EXP[i]); }); g = h; }
    const r = [...data, ...new Array(ec).fill(0)];
    for (let i = 0; i < data.length; i++) { const c = r[i]; if (c) for (let j = 1; j < g.length; j++) r[i + j] ^= mul(g[j], c); }
    return [...data, ...r.slice(data.length)];
  }
  function rsFix(msg, ec) {
    const m = [...msg], n = m.length, syn = (a) => { const s = []; for (let i = 0; i < ec; i++) { let v = 0; for (const c of a) v = mul(v, EXP[i]) ^ c; s.push(v); } return s; };
    const S = syn(m); if (S.every((v) => !v)) return m;
    // Berlekamp-Massey (lowest power first), Chien search, Forney
    let C = [1], B = [1], L = 0, k = 1, b = 1;
    for (let i = 0; i < ec; i++) {
      let d = S[i]; for (let j = 1; j <= L; j++) d ^= mul(C[j] || 0, S[i - j]);
      if (!d) { k++; continue; }
      const T = [...C], f = mul(d, inv(b)); B.forEach((v, j) => { C[j + k] = (C[j + k] || 0) ^ mul(f, v); }); for (let j = 0; j < C.length; j++) C[j] = C[j] || 0;
      if (2 * L <= i) { L = i + 1 - L; B = T; b = d; k = 1; } else k++;
    }
    if (L * 2 > ec) return null;
    const at = (p, x) => { let v = 0; for (let j = p.length - 1; j >= 0; j--) v = mul(v, x) ^ p[j]; return v; };
    const O = new Array(ec).fill(0); for (let i = 0; i < ec; i++) for (let j = 0; j <= i && j < C.length; j++) O[i] ^= mul(C[j], S[i - j]);
    let found = 0;
    for (let p = 0; p < n; p++) {
      const X = EXP[p], Xi = inv(X); if (at(C, Xi)) continue;
      let D = 0; for (let j = 1; j < C.length; j += 2) { let t = C[j]; for (let q = 1; q < j; q++) t = mul(t, Xi); D ^= t; }
      if (!D) return null;
      m[n - 1 - p] ^= mul(X, mul(at(O, Xi), inv(D))); found++;
    }
    return found === L && syn(m).every((v) => !v) ? m : null;
  }
  // a fixed pattern over everything, so empty bytes don't leave a hole in the rings
  const veil = (bytes) => { let s = 0x5a; return bytes.map((b) => { s = (s * 73 + 41) & 255; return b ^ s ^ (s >> 3); }); };

  function ringEncode(text) {
    const b = pack(String(text)); if (!b) return null;
    let n = MIN; while (n <= MAX && size(n).data < b.length) n++;
    if (n > MAX) return null;
    const z = size(n), all = veil(rsAdd([...b, ...new Array(z.data - b.length).fill(0)], z.total - z.data));
    const rows = []; let k = 0;
    for (let i = 0; i < n; i++) { const row = []; for (let c = 0; c < cells(i); c++, k++) row.push(k < z.total * 8 ? (all[k >> 3] >> (7 - (k & 7))) & 1 : k & 1); rows.push(row); }
    return { n, rows, text };
  }

  // ---------- reading a picture ----------
  function greyOf(d, w, h) { const g = new Uint8Array(w * h); for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8; return g; }
  function half(g, w, h) {
    const W = w >> 1, H = h >> 1, o = new Uint8Array(W * H);
    for (let y = 0, i = 0; y < H; y++) for (let x = 0, p = y * 2 * w; x < W; x++, p += 2) o[i++] = (g[p] + g[p + 1] + g[p + w] + g[p + w + 1] + 2) >> 2;
    return o;
  }
  // brighter than its surroundings; then the connected white pieces
  function pieces(g, w, h) {
    const I = new Float64Array((w + 1) * (h + 1)), R = Math.max(12, Math.round(Math.min(w, h) / 9)), on = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
    for (let y = 0; y < h; y++) {
      const a = Math.max(0, y - R), b = Math.min(h, y + R + 1);
      for (let x = 0; x < w; x++) { const c = Math.max(0, x - R), d = Math.min(w, x + R + 1); on[y * w + x] = g[y * w + x] * (b - a) * (d - c) > (I[b * (w + 1) + d] - I[a * (w + 1) + d] - I[b * (w + 1) + c] + I[a * (w + 1) + c]) + 9 * (b - a) * (d - c) ? 1 : 0; }
    }
    const id = new Int32Array(w * h), stack = new Int32Array(w * h), list = [null];
    for (let p = 0; p < on.length; p++) {
      if (!on[p] || id[p]) continue;
      const k = list.length; let top = 0, n = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      stack[top++] = p; id[p] = k;
      while (top) {
        const q = stack[--top], x = q % w, y = (q - x) / w;
        n++; sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x && on[q - 1] && !id[q - 1]) { id[q - 1] = k; stack[top++] = q - 1; } if (x < w - 1 && on[q + 1] && !id[q + 1]) { id[q + 1] = k; stack[top++] = q + 1; }
        if (y && on[q - w] && !id[q - w]) { id[q - w] = k; stack[top++] = q - w; } if (y < h - 1 && on[q + w] && !id[q + w]) { id[q + w] = k; stack[top++] = q + w; }
      }
      const cx = sx / n, cy = sy / n; list.push({ k, n, cx, cy, a: xx / n - cx * cx, b: yy / n - cy * cy, c: xy / n - cx * cy, x0, x1, y0, y1 });
    }
    return { id, list };
  }
  // least squares for the flattening of the picture: edge points must land on their circles
  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      if (Math.abs(A[p][i]) < 1e-14) return null;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; if (f) { for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; } }
    }
    for (let i = n - 1; i >= 0; i--) { for (let c = i + 1; c < n; c++) b[i] -= A[i][c] * b[c]; b[i] /= A[i][i]; }
    return b;
  }
  function fit(m, pts) {        // pts: [x, y, radius, weight], centred and scaled to about 1
    const res = (q, p) => { const z = q[6] * p[0] + q[7] * p[1] + 1; return Math.hypot((q[0] * p[0] + q[1] * p[1] + q[2]) / z, (q[3] * p[0] + q[4] * p[1] + q[5]) / z) - p[2]; };
    let lam = 1e-3, use = pts, cost = (q) => use.reduce((s, p) => { const r = res(q, p) * p[3]; return s + r * r; }, 0);
    for (let round = 0; round < 3; round++) {
      let e = cost(m);
      for (let it = 0; it < 12; it++) {
        const A = Array.from({ length: 8 }, () => new Array(8).fill(0)), b = new Array(8).fill(0);
        for (const p of use) {
          const z = m[6] * p[0] + m[7] * p[1] + 1, u = (m[0] * p[0] + m[1] * p[1] + m[2]) / z, v = (m[3] * p[0] + m[4] * p[1] + m[5]) / z, r = Math.hypot(u, v) || 1e-9, U = u / r / z, V = v / r / z, t = -(u * U + v * V);
          const J = [U * p[0], U * p[1], U, V * p[0], V * p[1], V, t * p[0], t * p[1]], d = r - p[2], W = p[3] * p[3];
          for (let i = 0; i < 8; i++) { b[i] -= W * J[i] * d; for (let j = 0; j < 8; j++) A[i][j] += W * J[i] * J[j]; }
        }
        for (let i = 0; i < 8; i++) A[i][i] += lam * (A[i][i] + 1e-3);
        const s = solve(A, b); if (!s) break;
        const q = m.map((v, i) => v + s[i]), f = cost(q);
        if (f < e) { const done = e - f < 1e-7 * e; m = q; e = f; lam = Math.max(1e-7, lam / 5); if (done) break; } else { lam *= 8; if (lam > 1e6) break; }
      }
      const r = pts.map((p) => Math.abs(res(m, p))), mid = [...r].sort((a, b) => a - b)[r.length >> 1];
      use = pts.filter((p, i) => r[i] < Math.max(0.15, mid * 3)); if (use.length < 40) return null;
    }
    return m;
  }
  const flip = (m) => {         // the way back: from the rings to the picture
    const [a, b, c, d, e, f, g, h] = m, A = e - f * h, B = c * h - b, C = b * f - c * e, D = f * g - d, E = a - c * g, F = c * d - a * f, G = d * h - e * g, H = b * g - a * h, I = a * e - b * d;
    return (x, y) => { const z = G * x + H * y + I; return [(A * x + B * y + C) / z, (D * x + E * y + F) / z]; };
  };

  function tryRings(g, w, h, o, dot, ring, id, lw, scale) {
    const px = (x, y) => { if (!(x >= 0 && y >= 0 && x < w - 1 && y < h - 1)) return -1; const X = x | 0, Y = y | 0, a = x - X, b = y - Y, p = Y * w + X; return (g[p] * (1 - a) + g[p + 1] * a) * (1 - b) + (g[p + w] * (1 - a) + g[p + w + 1] * a) * b; };
    // along rays from the dot: the outermost pixel of the outer ring, then the exact edge in the full picture
    const cx = (dot.cx + 0.5) * scale - 0.5, cy = (dot.cy + 0.5) * scale - 0.5, out = [], inn = [], reach = Math.hypot(Math.max(ring.x1 - dot.cx, dot.cx - ring.x0), Math.max(ring.y1 - dot.cy, dot.cy - ring.y0)) + 1;
    const slope = (dx, dy, from, to, step) => {       // where the brightness falls most between from and to
      let best = 0, at = -1; const s = []; for (let t = from; t <= to; t += step) s.push(px(cx + dx * t, cy + dy * t));
      const k = Math.max(1, Math.round(0.75 / step)), drop = (i) => (s[i - k] < 0 || s[i + k] < 0 ? -1 : s[i - k] - s[i + k]);
      for (let i = k; i < s.length - k; i++) { const v = drop(i); if (v > best) { best = v; at = i; } }
      if (at <= k || at >= s.length - k - 1 || best < 8) return 0;
      const a = drop(at - 1), c = drop(at + 1), q = a - 2 * best + c; return from + (at + (q ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / q)) : 0)) * step;
    };
    const dotR = Math.sqrt(dot.n / Math.PI) * scale;
    for (let i = 0; i < 96; i++) {
      const dx = Math.cos((i / 96) * TAU), dy = Math.sin((i / 96) * TAU); let last = 0;
      for (let t = 1; t < reach; t += 0.7) { const x = Math.round(dot.cx + dx * t), y = Math.round(dot.cy + dy * t); if (x < 0 || y < 0 || x >= lw || y * lw + x >= id.length) break; if (id[y * lw + x] === ring.k) last = t; }
      if (last) { const t = slope(dx, dy, last * scale - 2 * scale, last * scale + 2.2 * scale, 0.5); if (t) out.push([cx + dx * t, cy + dy * t]); }
      const t = slope(dx, dy, dotR * 0.45, dotR * 1.75, 0.5); if (t) inn.push([cx + dx * t, cy + dy * t]);
    }
    if (out.length < 60 || inn.length < 40) return null;
    const S = out.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / out.length, r0 = inn.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / inn.length;
    const guess = (S / r0) * DOT - (FIRST + 1.35);
    // the start: an ellipse made round
    let a = 0, b = 0, c = 0; for (const p of out) { const x = (p[0] - cx) / S, y = (p[1] - cy) / S; a += x * x; b += y * y; c += x * y; } a /= out.length; b /= out.length; c /= out.length;
    const det = a * b - c * c; if (det < 1e-4) return null;
    const q = Math.sqrt(det), t = Math.sqrt(a + b + 2 * q), W = [(b + q) / (q * t), -c / (q * t), (a + q) / (q * t)].map((v) => v / Math.SQRT2);
    const order = []; for (let n = MIN; n <= MAX; n++) if (Math.abs(n - guess) < 2.2) order.push(n); order.sort((x, y) => Math.abs(x - guess) - Math.abs(y - guess));
    for (const n of order) {
      const R = edge(n), m = fit([W[0] * R, W[1] * R, 0, W[1] * R, W[2] * R, 0, 0, 0], [...out.map((p) => [(p[0] - cx) / S, (p[1] - cy) / S, R, 1]), ...inn.map((p) => [(p[0] - cx) / S, (p[1] - cy) / S, DOT, 1.5])]);
      if (!m) continue;
      const back = flip(m), at = (r, th) => { const p = back(r * Math.cos(th), r * Math.sin(th)); return px(cx + p[0] * S, cy + p[1] * S); };
      // how bright white and black are, around the code (light falls unevenly on a screen)
      const white = [], black = []; let dotW = 0, inB = 0;
      for (let i = 0; i < 48; i++) { const th = (i / 48) * TAU; white.push(at(FIRST + n + 1, th)); black.push(at(R + 0.7, th)); dotW += at(0.8, th) / 48; inB += at(2.55, th) / 48; }
      const soft = (l) => l.map((_, i) => { const s = [-2, -1, 0, 1, 2].map((d) => l[(i + d + 48) % 48]).sort((x, y) => x - y); return s[2]; }), Wh = soft(white), Bl = soft(black);
      if (dotW - inB < 14) return null;
      const mid = (r, th) => { const i = Math.round((((th % TAU) + TAU) % TAU) / TAU * 48) % 48, f = r / R, o = Math.min(Bl[i], (Wh[i] + inB) / 2); return ((dotW + inB) / 2) * (1 - f) + ((Wh[i] + o) / 2) * f; };
      // which way is up: the ring with the gaps
      const N = 360, v = []; for (let i = 0; i < N; i++) { const th = (i / N) * TAU; v.push(at(FIRST + n, th) - mid(FIRST + n, th)); }
      const want = []; for (let i = 0; i < N; i++) { const th = (i / N) * TAU; want.push(GAPS.some(([c, hw]) => Math.abs(Math.atan2(Math.sin(th - c), Math.cos(th - c))) < hw) ? -1 : 1); }
      const span = Math.max(8, dotW - inB) / 2, sc = []; for (let s = 0; s < N; s++) { let e = 0; for (let i = 0; i < N; i++) e += want[i] * Math.max(-1, Math.min(1, v[(i + s) % N] / span)); sc.push(e / N); }
      const top = sc.indexOf(Math.max(...sc)); if (sc[top] < 0.45) continue;
      // turn it a little until the pieces are clearest, then read
      const look = (th0) => { let sum = 0; const bits = []; for (let i = 0; i < n; i++) { const r = FIRST + i, k = cells(i); for (let c = 0; c < k; c++) { const th = th0 + ((c + 0.5) / k) * TAU, d = 0.2 / r, s = (at(r, th) * 2 + at(r, th - d) + at(r, th + d)) / 4 - mid(r, th); sum += Math.min(span, Math.abs(s)); bits.push(s > 0 ? 1 : 0); } } return { sum, bits }; };
      const tries = []; for (let d = -4; d <= 4; d += 0.8) tries.push(look(((top + d) / 360) * TAU)); tries.sort((x, y) => y.sum - x.sum);
      const z = size(n);
      for (const { bits } of tries.slice(0, 3)) {
        const bytes = []; for (let i = 0; i < z.total; i++) { let x = 0; for (let j = 0; j < 8; j++) x = (x << 1) | bits[i * 8 + j]; bytes.push(x); }
        const ok = rsFix(veil(bytes), z.total - z.data), text = ok && unpack(ok.slice(0, z.data));
        if (text) return { text, n, pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => { const p = back(x * R, y * R); return { x: cx + p[0] * S, y: cy + p[1] * S }; }) };
      }
    }
    return null;
  }
  function ringRead(rgba, w, h) {
    const g = greyOf(rgba, w, h); let l = g, lw = w, lh = h, scale = 1;
    while (Math.max(lw, lh) > 900) { l = half(l, lw, lh); lw >>= 1; lh >>= 1; scale *= 2; }
    for (;;) {
      const { id, list } = pieces(l, lw, lh);
      const dots = list.filter((p) => { if (!p || p.n < 24) return false; const d = p.a * p.b - p.c * p.c; if (d <= 0) return false; const f = p.n / (4 * Math.PI * Math.sqrt(d)), t = (p.a + p.b) / 2, e = Math.sqrt(((p.a - p.b) / 2) ** 2 + p.c * p.c); return f > 0.88 && f < 1.1 && (t - e) / (t + e) > 0.12; });
      for (const dot of dots.sort((a, b) => b.n - a.n).slice(0, 40)) {
        const r = Math.sqrt(dot.n / Math.PI);
        const rings = list.filter((p) => p && p !== dot && p.x0 < dot.cx - 3 * r && p.x1 > dot.cx + 3 * r && p.y0 < dot.cy - 2 * r && p.y1 > dot.cy + 2 * r && p.x1 - p.x0 < 34 * r && p.y1 - p.y0 < 34 * r && Math.abs((p.x0 + p.x1) / 2 - dot.cx) < (p.x1 - p.x0) * 0.2 && Math.abs((p.y0 + p.y1) / 2 - dot.cy) < (p.y1 - p.y0) * 0.2);
        for (const ring of rings.sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)).slice(0, 3)) { const got = tryRings(g, w, h, null, dot, ring, id, lw, scale); if (got) return got; }
      }
      if (scale === 1) return null;
      scale /= 2; if (scale === 1) { l = g; lw = w; lh = h; } else { l = g; lw = w; lh = h; for (let s = 1; s < scale; s *= 2) { l = half(l, lw, lh); lw >>= 1; lh >>= 1; } }
    }
  }
  Object.assign(root, { ringEncode, ringRead, RING: { DOT, FIRST, GAPS, edge, cells } });
  if (typeof module !== "undefined" && module.exports) module.exports = { ringEncode, ringRead, RING: root.RING, rsAdd, rsFix };
}
const root = typeof window !== "undefined" ? window : globalThis;
ringLib(root); root.ringReadSource = `(${ringLib})(self)`;       // for the scanner's worker (ringscan.js)
})();
