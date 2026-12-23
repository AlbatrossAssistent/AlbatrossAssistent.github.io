// Makes the ground of Moonbase Ski's joined map (android/ski/src/main/assets/ground.js says how a tile looks) from the open terrain
// tiles on AWS (Terrarium): fine tiles within a kilometre of a lift or piste, medium ones around those, coarse ones over the whole
// Alps and, elsewhere, wherever there are slopes. Run by hand when the format changes; the results are files of a release:
//   node tools/ski-ground.js <folder with ski-data.js's pieces> <cache folder> <output folder> [alps|rest]
// -> alps.bin, rest.bin (put together like world.bin, see ski-data.js).
const fs = require("fs"), path = require("path"), zlib = require("zlib"), { Worker, isMainThread, workerData, parentPort } = require("worker_threads");
const G = require("../android/ski/src/main/assets/ground.js"), { bundle } = require("./ski-data.js");
const ALPS = { i: [54, 60], j: [4, 13] }, inAlps = (z, i, j) => { const k = 4 ** z, a = Math.floor(i / k), b = Math.floor(j / k); return a >= ALPS.i[0] && a <= ALPS.i[1] && b >= ALPS.j[0] && b <= ALPS.j[1]; };
const ZOOM = [8, 10, 12];                                                       // the source's zoom for each of our levels

/** {alps: [names], rest: [names]}: which tiles there are */
function plan(from) {
  const fine = new Set(), near = new Map(), BA = G.LV[2].a / 16, BB = G.LV[2].b / 16;                 // near: a fine tile -> which of its 16 x 16 blocks are near a slope
  for (const f of fs.readdirSync(from)) {
    if (!/^-?\d+_-?\d+\.json\.gz$/.test(f)) continue; const o = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(from, f))));
    for (const q of [...o.l.map((l) => l[5]), ...o.r.map((r) => r[5])]) {
      let a = 0, b = 0, pa = 0, pb = 0; const done = new Set();
      for (let k = 0; k < q.length; k += 2) {
        pa = a; pb = b; a += q[k]; b += q[k + 1]; const n = k ? Math.max(1, Math.ceil(Math.max(Math.abs(a - pa), Math.abs(b - pb)) / 250)) : 1;
        for (let m = k ? 1 : n; m <= n; m++) { const la = (pa + (a - pa) * m / n) / 1e5, lo = (pb + (b - pb) * m / n) / 1e5, y = .009, x = .009 / Math.cos(la * Math.PI / 180); const c = Math.floor(la / BA) * 100000 + Math.floor(lo / BB); if (done.has(c)) continue; done.add(c);
          for (let i = Math.floor((la - y) / BA); i <= Math.floor((la + y) / BA); i++) for (let j = Math.floor((lo - x) / BB); j <= Math.floor((lo + x) / BB); j++) { const t = Math.floor(i / 16) + "_" + Math.floor(j / 16); let m = near.get(t); if (!m) { near.set(t, m = new Uint8Array(32)); fine.add(t); } const r = 15 - (i - Math.floor(i / 16) * 16), q = j - Math.floor(j / 16) * 16; m[r * 2 + (q >> 3)] |= 1 << (q & 7); } }
      }
    }
  }
  const out = { alps: new Set(), rest: new Set() }, mid = new Map(), put = (z, i, j) => out[inAlps(z, i, j) ? "alps" : "rest"].add(G.name(z, i, j));
  for (const t of fine) { const [i, j] = t.split("_").map(Number), k = Math.floor(i / 4) + "_" + Math.floor(j / 4); put(2, i, j); put(0, Math.floor(i / 16), Math.floor(j / 16)); mid.set(k, (mid.get(k) || 0) + 1); }
  for (const [k, n] of mid) { const [i, j] = k.split("_").map(Number); if (n >= 4 || inAlps(1, i, j)) put(1, i, j); }
  for (let i = ALPS.i[0]; i <= ALPS.i[1]; i++) for (let j = ALPS.j[0]; j <= ALPS.j[1]; j++) put(0, i, j);
  return { alps: [...out.alps], rest: [...out.rest], near };
}

/** a PNG with 8-bit colours -> {w, h, n channels, d} */
function png(b) {
  let p = 8, w = 0, h = 0, n = 3; const z = [];
  while (p < b.length) { const l = b.readUInt32BE(p), t = b.toString("latin1", p + 4, p + 8); if (t === "IHDR") { w = b.readUInt32BE(p + 8); h = b.readUInt32BE(p + 12); if (b[p + 16] !== 8 || b[p + 20]) throw new Error("another kind of PNG"); n = { 0: 1, 2: 3, 6: 4 }[b[p + 17]]; if (!n) throw new Error("another kind of PNG"); } else if (t === "IDAT") z.push(b.subarray(p + 8, p + 8 + l)); p += l + 12; }
  const r = zlib.inflateSync(Buffer.concat(z)), s = w * n, d = new Uint8Array(s * h);
  for (let y = 0; y < h; y++) { const f = r[y * (s + 1)], o = y * s; for (let x = 0; x < s; x++) { const a = x >= n ? d[o + x - n] : 0, u = y ? d[o + x - s] : 0, c = x >= n && y ? d[o + x - s - n] : 0; let v = r[y * (s + 1) + 1 + x]; if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += (a + u) >> 1; else if (f === 4) { const e = a + u - c, pa = Math.abs(e - a), pb = Math.abs(e - u), pc = Math.abs(e - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; } d[o + x] = v; } }
  return { w, h, n, d };
}
const RAD = Math.PI / 180, tx = (lon, z) => (lon + 180) / 360 * 2 ** z, ty = (lat, z) => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * 2 ** z;
async function source(dir, z, x, y, had) {
  const k = z + "_" + x + "_" + y; if (had.has(k)) return had.get(k);
  const p = (async () => {
    const f = path.join(dir, k + ".png"); let b = null; try { b = fs.readFileSync(f); } catch {}
    for (let i = 0; !b; i++) try { const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(r.status + " for " + k); b = Buffer.from(await r.arrayBuffer()); png(b); fs.writeFileSync(f, b); } catch (e) { b = null; if (i > 5) throw e; await new Promise((q) => setTimeout(q, 800 * 2 ** i)); }
    const i = png(b), h = new Float32Array(65536); for (let q = 0; q < 65536; q++) h[q] = Math.max(0, i.d[q * i.n] * 256 + i.d[q * i.n + 1] + i.d[q * i.n + 2] / 256 - 32768); return h;
  })();
  had.set(k, p); if (had.size > 90) had.delete(had.keys().next().value); return p;
}
async function tile(dir, nm, had, mask) {
  const [z, i, j] = nm.split("_").map(Number), L = G.LV[z], s = ZOOM[z], R = 12, B = R + 2, W = G.N + 1 + 2 * B, north = (i + 1) * L.a, west = j * L.b, n2 = 2 ** s;
  const us = Float64Array.from({ length: W }, (_, k) => tx(west + (k - B) * L.b / G.N, s) * 256 - .5), vs = Float64Array.from({ length: W }, (_, k) => ty(north - (k - B) * L.a / G.N, s) * 256 - .5);
  const need = new Map(); for (let y = Math.floor(vs[0] / 256); y <= Math.floor((vs[W - 1] + 1) / 256); y++) for (let x = Math.floor(us[0] / 256); x <= Math.floor((us[W - 1] + 1) / 256); x++) need.set(x + "_" + y, source(dir, s, (x + n2) % n2, y, had));
  for (const [k, p] of need) need.set(k, await p);
  const px = (x, y) => need.get((x >> 8) + "_" + (y >> 8))[(y & 255) * 256 + (x & 255)], raw = new Float32Array(W * W), h = new Float32Array(W * W);
  for (let y = 0; y < W; y++) { const b = Math.floor(vs[y]), fv = vs[y] - b; for (let x = 0; x < W; x++) { const a = Math.floor(us[x]), fu = us[x] - a; raw[y * W + x] = (px(a, b) * (1 - fu) + px(a + 1, b) * fu) * (1 - fv) + (px(a, b + 1) * (1 - fu) + px(a + 1, b + 1) * fu) * fv; } }
  for (let y = 1; y < W - 1; y++) for (let x = 1; x < W - 1; x++) { const k = y * W + x; h[k] = (raw[k] * 4 + (raw[k - 1] + raw[k + 1] + raw[k - W] + raw[k + W]) * 2 + raw[k - W - 1] + raw[k - W + 1] + raw[k + W - 1] + raw[k + W + 1]) / 16; }
  const out = new Float32Array(G.M * G.M), soft = []; for (let y = 0; y < G.M; y++) for (let x = 0; x < G.M; x++) out[y * G.M + x] = h[(y + B - 1) * W + x + B - 1];
  for (let y = 0; y < G.NODES; y++) for (let x = 0; x < G.NODES; x++) { let t = 0, c = 0; for (let q = -R; q <= R; q++) for (let p = -R; p <= R; p++) { t += h[(B + y * 16 + q) * W + B + x * 16 + p]; c++; } soft.push(t / c); }
  return zlib.gzipSync(G.encode(z, out, soft, mask), { level: 9 });
}

module.exports = { plan, png, inAlps };
if (!isMainThread) (async () => {
  const had = new Map(), { dir } = workerData; parentPort.on("message", async (list) => { const r = []; try { for (let k = 0; k < list.length; k += 4) r.push(...await Promise.all(list.slice(k, k + 4).map(async ([n, m]) => [n, await tile(dir, n, had, m)]))); parentPort.postMessage(r); } catch (e) { parentPort.postMessage({ err: e.message }); } }); parentPort.postMessage([]);
})();
else if (require.main === module) (async () => {
  const [, , from, dir, to, only] = process.argv, P = plan(from); fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(to, { recursive: true });
  for (const part of ["alps", "rest"]) {
    const names = P[part], per = [0, 1, 2].map((z) => names.filter((n) => n[0] === z + "").length); console.log(part, "tiles per level", per.join(" ")); if (only && only !== part) continue;
    // neighbours together: they share their source pictures
    const rank = (n) => { const [z, i, j] = n.split("_").map(Number), k = 4 ** (2 - z); return z * 1e12 + (Math.floor(i * k / 8) + 1e4) * 1e6 + (Math.floor(j * k / 8) + 1e5); }, todo = []; names.sort((a, b) => rank(a) - rank(b)); for (let k = 0; k < names.length; k += 16) todo.push(names.slice(k, k + 16).map((n) => [n, n[0] === "2" ? P.near.get(n.slice(2)) : new Uint8Array(32).fill(255)]));
    const got = new Map(), t0 = Date.now(); let said = 0;
    await Promise.all(Array.from({ length: 12 }, () => new Promise((ok, no) => { const w = new Worker(__filename, { workerData: { dir } }); w.on("error", no); w.on("message", (m) => { if (m.err) { no(new Error(m.err)); return; } for (const [n, b] of m) got.set(n, Buffer.from(b)); if (Date.now() - said > 20000) { said = Date.now(); console.log(got.size + " of " + names.length, Math.round((said - t0) / 1000) + " s"); } const l = todo.shift(); if (l) w.postMessage(l); else { w.terminate(); ok(); } }); })));
    const index = [0, 1, 2].map((z) => names.filter((n) => n[0] === z + "").flatMap((n) => n.split("_").slice(1).map(Number))), files = names.map((n) => [n, got.get(n)]), b = bundle([["index", zlib.gzipSync(JSON.stringify(index), { level: 9 })], ...files], new Date().toISOString().slice(0, 10));
    fs.writeFileSync(path.join(to, part + ".bin"), b); console.log(part + ".bin", (b.length / 1e6).toFixed(1) + " MB; per level " + [0, 1, 2].map((z) => (files.filter((f) => f[0][0] === z + "").reduce((a, f) => a + f[1].length, 0) / 1e6).toFixed(1)).join(" "), Math.round((Date.now() - t0) / 1000) + " s");
  }
})().catch((e) => { console.error(e); process.exit(1); });
