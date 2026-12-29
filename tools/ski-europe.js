// Makes android/ski/src/main/assets/europe.png: the relief of Europe for Moonbase Ski's overview and for the map between the ski areas,
// from the open terrain tiles on AWS (Terrarium, zoom 6: about 200 small files, 15 MB). Run by hand when the look changes:
//   node tools/ski-europe.js <cache folder>
// One grey pixel for each 1/40 degree (Ground.EU says where it begins and how large it is): 0..63 = sea, deeper the lower (63 = coast),
// 64..255 = land, height = ((v - 64) / 191)^2 * 5000 metres. map3d.js reads it the same way.
const fs = require("fs"), path = require("path"), zlib = require("zlib"), { png } = require("./ski-ground.js"), { EU } = require("../android/ski/src/main/assets/ground.js");
const Z = 6, W = EU.w, H = EU.h, RAD = Math.PI / 180, tile = new Map();
async function source(dir, x, y) {
  const k = `${Z}_${x}_${y}`, f = path.join(dir, k + ".png"); let b = null; try { b = fs.readFileSync(f); } catch {}
  for (let i = 0; !b; i++) try { const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(r.status + " for " + k); b = Buffer.from(await r.arrayBuffer()); png(b); fs.writeFileSync(f, b); } catch (e) { b = null; if (i > 5) throw e; await new Promise((q) => setTimeout(q, 800 * 2 ** i)); }
  const p = png(b), h = new Float32Array(65536); for (let q = 0; q < 65536; q++) h[q] = p.d[q * p.n] * 256 + p.d[q * p.n + 1] + p.d[q * p.n + 2] / 256 - 32768; tile.set(x + "_" + y, h);
}
/** height (metres, the sea below 0) at a place, between the four nearest points */
function height(lat, lon) {
  const n = 2 ** Z * 256, la = Math.max(-85.05, Math.min(85.05, lat)), X = ((lon + 180) / 360 * n) % n - .5, Y = (1 - Math.asinh(Math.tan(la * RAD)) / Math.PI) / 2 * n - .5;
  const at = (x, y) => { x = (x + n) % n; y = Math.max(0, Math.min(n - 1, y)); return tile.get((x >> 8) + "_" + (y >> 8))[(y & 255) * 256 + (x & 255)]; };
  const i = Math.floor(X), j = Math.floor(Y), p = X - i, q = Y - j;
  return (at(i, j) * (1 - p) + at(i + 1, j) * p) * (1 - q) + (at(i, j + 1) * (1 - p) + at(i + 1, j + 1) * p) * q;
}
const polder = (lat, lon) => lat > 50.9 && lat < 53.6 && lon > 3.3 && lon < 7.3;            // the Netherlands are land below the sea
function encode(w, h, d) {         // a grey PNG
  const raw = Buffer.alloc((w + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w + 1)] = 1; for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = (d[y * w + x] - (x ? d[y * w + x - 1] : 0)) & 255; }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const chunk = (t, b) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), tb = Buffer.from(t, "latin1"); l.writeUInt32BE(b.length); let r = 0xffffffff; for (const x of Buffer.concat([tb, b])) r = crcT[(r ^ x) & 255] ^ (r >>> 8); c.writeUInt32BE((r ^ 0xffffffff) >>> 0); return Buffer.concat([l, tb, b, c]); };
  const hd = Buffer.alloc(13); hd.writeUInt32BE(w, 0); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", hd), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
(async () => {
  const dir = process.argv[2]; if (!dir) { console.error("usage: node tools/ski-europe.js <cache folder>"); process.exit(2); } fs.mkdirSync(dir, { recursive: true });
  const n = 2 ** Z, tx = (lon) => Math.floor((lon + 180) / 360 * n), ty = (lat) => Math.floor((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * n), all = [];
  for (let x = tx(EU.west - .1); x <= tx(EU.west + W * EU.step + .1); x++) for (let y = ty(EU.north + .1); y <= ty(EU.north - H * EU.step - .1); y++) all.push([x, y]);
  await Promise.all(Array.from({ length: 6 }, async () => { for (let t; (t = all.pop());) await source(dir, ...t); }));
  const out = new Uint8Array(W * H), S = 3;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let land = 0, up = 0, down = 0;
    for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) {
      const lat = EU.north - (y + (a + .5) / S) * EU.step, lon = EU.west + (x + (b + .5) / S) * EU.step, h = height(lat, lon);
      if (h > 0 || (polder(lat, lon) && h > -8)) { land++; up += Math.max(0, h); } else down += h;
    }
    out[y * W + x] = land * 2 > S * S ? 64 + Math.round(191 * Math.sqrt(Math.min(1, up / land / EU.top))) : Math.round(63 - 63 * Math.sqrt(Math.min(1, -down / (S * S - land) / 8000)));
  }
  const f = path.join(__dirname, "../android/ski/src/main/assets/europe.png"), b = encode(W, H, out); fs.writeFileSync(f, b); console.log(`${f}: ${(b.length / 1e6).toFixed(1)} MB`);
})().catch((e) => { console.error(e); process.exit(1); });
