"use strict";
// The ground of the joined map: square tiles of heights in three levels of detail, made by tools/ski-ground.js, read here by the page,
// by its worker (which also works out the shading) and by the tool itself.
// A tile covers LV[z].a degrees of latitude and LV[z].b of longitude; it has N + 1 points a side, and one more around it (for the
// slopes at its edge), from the north-west. Raw bytes: 17 x 17 Int16 (the softened ground, metres, steps from point to point), 32 bytes
// with a bit for each of 16 x 16 blocks (1 = in full detail, 0 = only every 4th point, the rest between them), then the heights in steps of
// `unit` metres: every 8th point, then the ones halfway, again and again, each as the difference from what its neighbours promise: first
// all low bytes, then all high ones.
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.Ground = make(); })(this, function () {
const N = 256, M = N + 3, NODES = 17;
const LV = [{ a: .8, b: 1.2, unit: 4 }, { a: .2, b: .3, unit: 2 }, { a: .05, b: .075, unit: .5 }];
const at = (z, lat, lon) => [Math.floor(lat / LV[z].a + 1e-9), Math.floor(lon / LV[z].b + 1e-9)], name = (z, i, j) => z + "_" + i + "_" + j;
/** goes through a tile's points in their order: f(index, promised value) must put the height into v */
function walk(v, mask, f) {
  const S = 8, at = (x, y) => (y + 1) * M + x + 1;
  for (let y = 0; y <= N; y += S) for (let x = 0; x <= N; x += S) { const k = at(x, y), a = x ? v[k - S] : 0, b = y ? v[k - S * M] : 0; f(k, x && y ? a + b - v[k - S * M - S] : a + b); }
  // halfway between two known points: from the four nearest in the row
  const mid = (k, d, i, n) => { const a = v[k - d], b = v[k + d]; return i >= 3 * n && i <= N - 3 * n ? Math.round((9 * (a + b) - v[k - 3 * d] - v[k + 3 * d]) / 16) : Math.round((a + b) / 2); };
  for (let s = S / 2; s >= 1; s /= 2) {
    const put = (x, y, p) => { const k = at(x, y); if (s < 4 && !(mask[Math.min(15, y >> 4) * 2 + (Math.min(15, x >> 4) >> 3)] >> (Math.min(15, x >> 4) & 7) & 1)) v[k] = p; else f(k, p); };
    for (let y = 0; y <= N; y += 2 * s) for (let x = s; x < N; x += 2 * s) put(x, y, mid(at(x, y), s, x, s));
    for (let y = s; y < N; y += 2 * s) for (let x = 0; x <= N; x += s) put(x, y, mid(at(x, y), s * M, y, s));
  }
  for (let i = -1; i <= N + 1; i++) for (const [x, y, d] of i < 0 || i > N ? [] : [[-1, i, 1], [N + 1, i, -1], [i, -1, M], [i, N + 1, -M]]) { const k = at(x, y); f(k, 2 * v[k + d] - v[k + 2 * d]); }
  for (const [x, y] of [[-1, -1], [N + 1, -1], [-1, N + 1], [N + 1, N + 1]]) { const k = at(x, y), p = x < 0 ? 1 : -1, q = y < 0 ? M : -M; v[k] = v[k + p] + v[k + q] - v[k + p + q]; }
}
/** h: M x M heights in metres, soft: 17 x 17, mask: 32 bytes -> raw bytes */
function encode(z, h, soft, mask) {
  const u = LV[z].unit, v = Int32Array.from(h, (x) => Math.round(x / u)), w = new Int32Array(M * M), lo = [], hi = [], o = NODES * NODES * 2; let was = 0;
  walk(w, mask, (k, p) => { const r = v[k] - p, m = r < 0 ? -2 * r - 1 : 2 * r; w[k] = v[k]; lo.push(m & 255); hi.push(m >> 8 & 255); });
  const out = new Uint8Array(o + 32 + lo.length * 2); soft.forEach((s, k) => { const q = Math.round(s), d = q - was; was = q; out[k * 2] = d & 255; out[k * 2 + 1] = d >> 8 & 255; });
  out.set(mask, o); out.set(lo, o + 32); out.set(hi, o + 32 + lo.length); return out;
}
/** raw bytes -> {z, h: Float32Array M x M, soft: Float32Array 17 x 17} */
function decode(z, raw) {
  const u = LV[z].unit, o = NODES * NODES * 2, n = (raw.length - o - 32) / 2, v = new Int32Array(M * M), h = new Float32Array(M * M), soft = new Float32Array(NODES * NODES); let s = 0, i = o + 32;
  if (!(n > 0) || n % 1) throw new Error("This piece of the map is damaged");
  for (let k = 0; k < soft.length; k++) { const d = raw[k * 2] | raw[k * 2 + 1] << 8; s += d > 32767 ? d - 65536 : d; soft[k] = s; }
  walk(v, raw.subarray(o, o + 32), (k, p) => { const m = raw[i] | raw[i + n] << 8; i++; v[k] = p + (m & 1 ? -(m + 1) / 2 : m / 2); }); if (i !== o + 32 + n) throw new Error("This piece of the map is damaged");
  for (let k = 0; k < h.length; k++) h[k] = v[k] * u; return { z, h, soft };
}
/** height at fractions of a tile (u to the east, v to the south, 0..1) */
function sample(t, u, v) {
  const x = Math.max(0, Math.min(N - 1e-3, u * N)) + 1, y = Math.max(0, Math.min(N - 1e-3, v * N)) + 1, i = x | 0, j = y | 0, p = x - i, q = y - j, k = j * M + i, h = t.h;
  return (h[k] * (1 - p) + h[k + 1] * p) * (1 - q) + (h[k + M] * (1 - p) + h[k + M + 1] * p) * q;
}
/** the picture the shader colours the ground from: slope east, slope south, how far a point stands out of its surroundings */
function shade(t, lat) {
  const W = N + 1, d = new Uint8Array(W * W * 4), { a, b } = LV[t.z], dy = a * 111195 / N * 2, dx = b * 111195 * Math.cos(lat * Math.PI / 180) / N * 2, out = [.2, .5, 1][t.z] * 1.1, h = t.h, st = N / (NODES - 1);
  for (let j = 0; j < W; j++) { const y = Math.min(NODES - 2, j / st | 0), fy = j / st - y; for (let i = 0; i < W; i++) {
    const k = (j + 1) * M + i + 1, e = (h[k + 1] - h[k - 1]) / dx, s = (h[k + M] - h[k - M]) / dy, l = Math.hypot(e, s, 1), x = Math.min(NODES - 2, i / st | 0), fx = i / st - x, n = y * NODES + x, c = t.soft, o = (j * W + i) * 4;
    const m = (c[n] * (1 - fx) + c[n + 1] * fx) * (1 - fy) + (c[n + NODES] * (1 - fx) + c[n + NODES + 1] * fx) * fy;
    d[o] = (-e / l * .5 + .5) * 255; d[o + 1] = (-s / l * .5 + .5) * 255; d[o + 2] = Math.max(0, Math.min(255, 128 + (h[k] - m) * out)); d[o + 3] = 255;
  } }
  return d;
}
// in the worker: {id, z, lat, raw} -> {id, h, soft, d}
if (typeof WorkerGlobalScope !== "undefined" && typeof self !== "undefined" && self instanceof WorkerGlobalScope) self.onmessage = (e) => {
  const q = e.data; try { const t = decode(q.z, new Uint8Array(q.raw)), d = shade(t, q.lat); self.postMessage({ id: q.id, h: t.h, soft: t.soft, d }, [t.h.buffer, t.soft.buffer, d.buffer]); } catch (x) { self.postMessage({ id: q.id, err: x.message }); }
};
return { N, M, NODES, LV, at, name, encode, decode, sample, shade };
});
