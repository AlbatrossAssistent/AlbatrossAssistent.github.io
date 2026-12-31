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
/** the picture the shader colours the ground from: slope east, slope south, how far a point stands out of its surroundings, and how much
 *  forest is there (below the tree line and not steep, from slopes over 130 m: the same with or without full detail) */
function shade(t, lat, lon = 0, woods = null) {
  const W = N + 1, d = new Uint8Array(W * W * 4), { a, b } = LV[t.z], dy = a * 111195 / N * 2, dx = b * 111195 * Math.cos(lat * Math.PI / 180) / N * 2, out = [.2, .5, 1][t.z] * 1.1, st = N / (NODES - 1);
  // softened by one point (1, 2, 1 both ways): where a block in full detail meets one without, the light doesn't change at a straight line
  const h = new Float32Array(M * M), q = new Float32Array(M * M), r = t.h;
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) { const o = y * M; q[o + x] = (r[o + Math.max(0, x - 1)] + 2 * r[o + x] + r[o + Math.min(M - 1, x + 1)]) / 4; }
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) h[y * M + x] = (q[Math.max(0, y - 1) * M + x] + 2 * q[y * M + x] + q[Math.min(M - 1, y + 1) * M + x]) / 4;
  // the fine tiles' forest from every 4th point only: those are the same in blocks with and without full detail, so it doesn't change at their edges
  const tree = treeLine(lat, lon), raise = (1 + [2.6, 1.6, 1][t.z]) / 2, K = t.z === 2 ? 4 : 1, G = N / K, P = (x, y) => r[(y * K + 1) * M + x * K + 1], gs = new Float32Array((G + 1) ** 2);
  for (let y = 0; y <= G; y++) for (let x = 0; x <= G; x++) { const x0 = Math.max(0, x - 1), x1 = Math.min(G, x + 1), y0 = Math.max(0, y - 1), y1 = Math.min(G, y + 1), e = (P(x1, y) - P(x0, y)) / (dx / 2 * K * (x1 - x0)), s = (P(x, y1) - P(x, y0)) / (dy / 2 * K * (y1 - y0)); gs[y * (G + 1) + x] = (1 - 1 / Math.hypot(e, s, 1)) * raise; }
  const lat4 = (f, i, j) => { const u = Math.min(G - 1e-6, i / K), v = Math.min(G - 1e-6, j / K), x = u | 0, y = v | 0, p = u - x, w = v - y; return (f(x, y) * (1 - p) + f(x + 1, y) * p) * (1 - w) + (f(x, y + 1) * (1 - p) + f(x + 1, y + 1) * p) * w; }, S = (x, y) => gs[y * (G + 1) + x];
  for (let j = 0; j < W; j++) { const y = Math.min(NODES - 2, j / st | 0), fy = j / st - y; for (let i = 0; i < W; i++) {
    const k = (j + 1) * M + i + 1, e = (h[k + 1] - h[k - 1]) / dx, s = (h[k + M] - h[k - M]) / dy, l = Math.hypot(e, s, 1), x = Math.min(NODES - 2, i / st | 0), fx = i / st - x, n = y * NODES + x, c = t.soft, o = (j * W + i) * 4;
    const m = (c[n] * (1 - fx) + c[n + 1] * fx) * (1 - fy) + (c[n + NODES] * (1 - fx) + c[n + NODES + 1] * fx) * fy;
    d[o] = (-e / l * .5 + .5) * 255; d[o + 1] = (-s / l * .5 + .5) * 255; d[o + 2] = Math.max(0, Math.min(255, 128 + (h[k] - m) * out));
    const hl = lat4(P, i, j), steep = lat4(S, i, j), up = hl + 2.2 * (hl - m);
    d[o + 3] = woods ? woods[j * W + i] : Math.round(255 * (1 - step(tree - 260, tree + 110, up)) * (1 - step(.22, .42, steep)) * step(.001, .01, steep / raise));     // open land on the flat valley floors
  } }
  return d;
}
// ---------- the stone of the mountains ----------
// Rough regions by the rock that most of their walls are made of: [name, middle (lat, lon), half size (lat, lon), how the grey of rock is
// changed (red, green, blue), how clearly it lies in level layers]. Later ones lie on top of earlier ones. Everything else stays plain grey.
const ROCKS = [
  ["Central Alps, gneiss and slate", 46.45, 9.2, .62, 2.9, .86, .85, .84, .15], ["Tauern, gneiss and slate", 47.08, 12.7, .3, 1.7, .84, .85, .84, .15], ["French central Alps, gneiss", 45.1, 6.55, .75, .55, .88, .85, .82, .15],
  ["Northern Limestone Alps", 47.5, 12.2, .3, 3.1, 1.06, 1.05, 1.03, .6], ["Swiss and Vorarlberg limestone", 47.0, 8.7, .27, 1.15, 1.0, 1.0, .99, .65], ["French Prealps, limestone", 45.2, 5.85, 1.05, .5, 1.08, 1.06, 1.01, .7],
  ["Mont Blanc, granite", 45.92, 6.98, .17, .2, 1.0, .92, .84, 0], ["Ecrins, granite", 44.93, 6.33, .17, .22, .95, .89, .83, 0], ["Brenta, dolomite", 46.18, 10.9, .17, .13, 1.06, 1.03, .985, .95], ["Dolomites", 46.5, 11.95, .33, .52, 1.045, 1.025, .995, 1],
  ["Carnic and Julian Alps, limestone", 46.45, 13.45, .22, .75, 1.09, 1.07, 1.03, .7], ["Tatras, granite", 49.18, 20.05, .12, .35, .92, .92, .94, 0], ["Pyrenees", 42.65, .7, .35, 1.9, .97, .94, .89, .35], ["Scandinavia, gneiss", 64, 14, 6.5, 9, .84, .85, .87, .1],
];
const EDGE = [.75, 1.2];
/** the stone at a place: [red, green, blue, layers]; the map's shader does the same (ROCK_GLSL) */
function rock(lat, lon) {
  let c = [1, 1, 1, .3]; for (const [, a, b, da, db, ...q] of ROCKS) { const d = Math.hypot((lat - a) / da, (lon - b) / db), t = Math.max(0, Math.min(1, (EDGE[1] - d) / (EDGE[1] - EDGE[0]))), k = t * t * (3 - 2 * t); c = c.map((v, i) => v + (q[i] - v) * k); } return c;
}
const fl = (v) => (Number.isInteger(v) ? v + "." : String(v));
const ROCK_GLSL = "vec4 rockAt(float la, float lo) { vec4 c = vec4(1., 1., 1., .3); " + ROCKS.map(([, a, b, da, db, ...q]) => `c = mix(c, vec4(${q.map(fl).join(", ")}), 1. - smoothstep(${EDGE.map(fl).join(", ")}, length(vec2((la - ${fl(a)}) / ${fl(da)}, (lo - ${fl(b)}) / ${fl(db)}))));`).join(" ") + " return c; }";
// ---------- what covers the ground (tools/ski-land.js) ----------
/** a tile's cover -> {wood: how much forest at each of its points (0..255), w: water and ice there (2 bytes a point) or null, houses} */
function cover(raw) {
  const n = 256, W = N + 1, at = (x, y) => raw[(y * n + x) >> 2] >> ((x & 3) * 2) & 3, wood = new Uint8Array(W * W), w = new Uint8Array(W * W * 2), k = [1, 3, 3, 1];
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    let a = 0, b = 0, c = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const v = at(Math.max(0, Math.min(n - 1, x + i - 2)), Math.max(0, Math.min(n - 1, y + j - 2))), q = k[i] * k[j]; if (v === 1) a += q; else if (v === 2) b += q; else if (v === 3) c += q; }
    const o = y * W + x; wood[o] = a * 255 / 64; w[o * 2] = b * 255 / 64; w[o * 2 + 1] = c * 255 / 64;
  }
  return { wood, w, houses: raw.slice(16384) };
}
// ---------- all of Europe (europe.png, made by tools/ski-europe.js) ----------
// one grey value for each 1/40 degree from its north-west corner: 0..63 sea (63 at the coast), 64..255 land
const EU = { north: 73, west: -27, step: 1 / 40, w: 3000, h: 1600, top: 5000 };
const land = (v) => (v < 64 ? 0 : ((v - 64) / 191) ** 2 * EU.top);
const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** where the forest ends (as the tiles' shader has it): lower towards the poles, higher in dry North America, lower in snowy Japan */
const treeLine = (lat, lon) => Math.max(350, Math.min(3600, 4700 - 60 * Math.abs(lat) + 900 * step(-121, -116, lon) * (1 - step(-104, -98, lon)) - 1050 * step(125, 133, lon) * (1 - step(148, 155, lon))));
/** the picture's grey values, W x H -> its colours (RGBA) in the map's way: forest, rock and snow in light from the north-west, the sea deeper darker;
 * alpha: land 255, sea 0, so the shader can draw a smooth coast between the points */
function paint(v, W, H, C, E = EU) {
  const d = new Uint8Array(W * H * 4), dy = E.step * 111195, K = 1.7, n1 = [-.62, -.55, .72], n2 = [.7, -.1, .75], nl = (q) => { const l = Math.hypot(...q); return q.map((x) => x / l); }, L1 = nl(n1), L2 = nl(n2);
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (let y = 0; y < H; y++) {
    const lat = E.north - (y + .5) * E.step, dx = E.step * 111195 * Math.max(.05, Math.cos(lat * Math.PI / 180)), up = Math.max(0, y - 1) * W, down = Math.min(H - 1, y + 1) * W;
    for (let x = 0; x < W; x++) {
      const o = y * W + x, val = v[o]; let c;
      if (val < 64) c = mix(C.sea[1], C.sea[0], (val / 63) ** 1.5);
      else {
        const h = land(val), e = (land(v[y * W + Math.min(W - 1, x + 1)]) - land(v[y * W + Math.max(0, x - 1)])) / dx / 2 * K, s = (land(v[down + x]) - land(v[up + x])) / dy / 2 * K, l = Math.hypot(e, s, 1), m = [-e / l, -s / l, 1 / l];
        const a = m[0] * L1[0] + m[1] * L1[1] + m[2] * L1[2], b = m[0] * L2[0] + m[1] * L2[1] + m[2] * L2[2], sh = .96 * Math.max(0, Math.min(1, .02 + .74 * step(-.15, 1.1, a) + .16 * b + step(300, 3400, h) * .1));
        // a point is the mean of 2 km of ground: where it is rugged, its peaks stand well above it (as the tiles show them, with snow)
        let lo = h, hi = h; for (const k of [y * W + Math.min(W - 1, x + 1), y * W + Math.max(0, x - 1), up + x, down + x]) { const g = land(v[k]); lo = Math.min(lo, g); hi = Math.max(hi, g); }
        const steep = 1 - m[2], tree = treeLine(lat, E.west + (x + .5) * E.step), wood = (1 - step(tree - 260, tree + 110, h + (hi - lo) * .7)) * (1 - step(.22, .42, steep));
        c = mix(C.dark, C.lit, sh); const green = mix(mix(C.wood[0], C.wood[1], sh), C.wood[1].map((q) => q * 1.12), .45 * (1 - step(.0005, .012, steep))); c = mix(c, green, .86 * wood); c = mix(c, mix(C.rock[0], C.rock[1], sh), .85 * step(.17, .36, steep));
      }
      d[o * 4] = c[0] * 255; d[o * 4 + 1] = c[1] * 255; d[o * 4 + 2] = c[2] * 255;
    }
  }
  // alpha: how much land is around a point, a little blurred (1, 4, 6, 4, 1 both ways), so the coast drawn halfway is a smooth line
  const k = [1, 4, 6, 4, 1], a = new Float32Array(W * H), b = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let i = -2; i <= 2; i++) s += (v[y * W + Math.max(0, Math.min(W - 1, x + i))] >= 64) * k[i + 2]; a[y * W + x] = s / 16; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let i = -2; i <= 2; i++) s += a[Math.max(0, Math.min(H - 1, y + i)) * W + x] * k[i + 2]; b[y * W + x] = s / 16; }
  for (let o = 0; o < W * H; o++) d[o * 4 + 3] = Math.round(b[o] * 255);
  return d;
}
// in the worker: {id, z, lat, raw} -> {id, h, soft, d}; {id, world: grey values, W, H, C} -> {id, d}
if (typeof WorkerGlobalScope !== "undefined" && typeof self !== "undefined" && self instanceof WorkerGlobalScope) self.onmessage = (e) => {
  const q = e.data; if (q.world) { const d = paint(new Uint8Array(q.world), q.W, q.H, q.C); self.postMessage({ id: q.id, d }, [d.buffer]); return; } try { const t = decode(q.z, new Uint8Array(q.raw)), c = q.land && q.land.byteLength >= 16384 ? cover(new Uint8Array(q.land)) : null, d = shade(t, q.lat, q.lon, c && c.wood); self.postMessage({ id: q.id, h: t.h, soft: t.soft, d, w: c && c.w, houses: c && c.houses }, [t.h.buffer, t.soft.buffer, d.buffer].concat(c ? [c.w.buffer, c.houses.buffer] : [])); } catch (x) { self.postMessage({ id: q.id, err: x.message }); }
};
return { rock, ROCKS, ROCK_GLSL, N, M, NODES, LV, EU, at, name, encode, decode, sample, shade, cover, land, paint, treeLine };
});
