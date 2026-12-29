// Makes what covers the ground of Moonbase Ski's map: forests, lakes and glaciers from ESA WorldCover (10 m, 2021, CC BY 4.0) and the
// houses near lifts and slopes from OpenStreetMap (ODbL), one small file for each tile of the ground (android/ski/src/main/assets/ground.js):
//   node tools/ski-land.js <folder with ski-data.js's pieces> <output folder> <alps|europe|"lat,lon,lat,lon"> [buildings.geojsonseq] [outlines.json.gz] [europe-places.json.gz]
// buildings.geojsonseq: `osmium export -f geojsonseq` of a country's buildings; outlines.json.gz: for tools/ski-places.js, {restaurant: [outline, info]}.
// -> land.bin (put together like world.bin, see ski-data.js) with "l" + the tile's name -> 16384 bytes: 256 x 256 points of 2 bits from the
// north-west (0 open, 1 trees, 2 water, 3 ice), then 9 bytes a house: east and south within the tile (2 bytes each, of 65535), half its length
// and half its width (in 1/4 m), the angle of its length (256 = half a turn, from the east to the north), its height (1/2 m), its kind.
const fs = require("fs"), path = require("path"), zlib = require("zlib"), rl = require("readline");
const G = require("../android/ski/src/main/assets/ground.js"), Area = require("../android/ski/src/main/assets/area.js"), { plan } = require("./ski-ground.js"), { bundle, pack } = require("./ski-data.js");
const LEVEL = [5, 3, 1], SIZE = 256, WC = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_";

// ---------- WorldCover: cloud-optimised TIFFs of 3 degrees, read piece by piece ----------
const heads = new Map(), blocks = new Map(); let bytes = 0;
async function get(u, a, n) {
  for (let i = 0; ; i++) try { const r = await fetch(u, { headers: { Range: `bytes=${a}-${a + n - 1}` }, signal: AbortSignal.timeout(60000) }); if (r.status === 404 || r.status === 403) return null; if (r.status !== 206) throw new Error(r.status + " for " + u); const b = Buffer.from(await r.arrayBuffer()); bytes += b.length; return b; } catch (e) { if (i > 5) throw e; await new Promise((q) => setTimeout(q, 700 * 2 ** i)); }
}
/** the levels of the file of a 3-degree square (its south-west corner): [{w, tile, off: [], len: []}]; null = only sea there */
function head(la, lo) {
  const k = (la < 0 ? "S" : "N") + String(Math.abs(la)).padStart(2, "0") + (lo < 0 ? "W" : "E") + String(Math.abs(lo)).padStart(3, "0"), u = WC + k + "_Map.tif"; if (heads.has(k)) return heads.get(k);
  const p = (async () => {
    const b = await get(u, 0, 65536); if (!b) return null; if (b.toString("latin1", 0, 2) !== "II" || b.readUInt16LE(2) !== 42) throw new Error("another kind of TIFF"); const lv = []; let o = b.readUInt32LE(4);
    while (o) {
      const n = b.readUInt16LE(o), t = {}, list = async (e) => { if (e[1] === 1) return [e[2]]; const s = e[0] === 3 ? 2 : 4, q = e[2] + e[1] * s <= b.length ? b.subarray(e[2]) : await get(u, e[2], e[1] * s); return Array.from({ length: e[1] }, (_, i) => (s === 2 ? q.readUInt16LE(i * 2) : q.readUInt32LE(i * 4))); };
      for (let i = 0; i < n; i++) { const p = o + 2 + i * 12, ty = b.readUInt16LE(p + 2), c = b.readUInt32LE(p + 4); t[b.readUInt16LE(p)] = [ty, c, c === 1 && ty === 3 ? b.readUInt16LE(p + 8) : b.readUInt32LE(p + 8)]; }
      if (t[259][2] !== 8 || t[322][2] !== 1024) throw new Error("another kind of TIFF"); lv.push({ w: t[256][2], off: await list(t[324]), len: await list(t[325]) }); o = b.readUInt32LE(o + 2 + n * 12);
    }
    return { u, lv };
  })(); heads.set(k, p); return p;
}
async function block(la, lo, l, bx, by) {
  const k = [la, lo, l, bx, by].join(); if (blocks.has(k)) { const p = blocks.get(k); blocks.delete(k); blocks.set(k, p); return p; }
  const p = (async () => { const h = await head(la, lo); if (!h) return null; const v = h.lv[l], n = Math.ceil(v.w / 1024), i = by * n + bx, len = v.len[i]; return len ? zlib.inflateSync(await get(h.u, v.off[i], len)) : null; })();
  blocks.set(k, p); while (blocks.size > 160) blocks.delete(blocks.keys().next().value); return p;
}
const CLASS = { 10: 1, 95: 1, 80: 2, 70: 3 };
/** the 256 x 256 points of a tile, 2 bits each */
async function cover(z, i, j) {
  const L = G.LV[z], l = LEVEL[z], out = Buffer.alloc(SIZE * SIZE / 4), W = 36000 >> l, at = (y, x) => { const lat = (i + 1) * L.a - (y + .5) / SIZE * L.a, lon = j * L.b + (x + .5) / SIZE * L.b, la = Math.floor(lat / 3) * 3, lo = Math.floor(lon / 3) * 3; return [la, lo, Math.min(W - 1, Math.floor((la + 3 - lat) / 3 * W)), Math.min(W - 1, Math.floor((lon - lo) / 3 * W))]; };
  const need = new Map(); for (const y of [0, 64, 128, 192, 255]) for (const x of [0, 64, 128, 192, 255]) { const [la, lo, r, c] = at(y, x); need.set([la, lo, c >> 10, r >> 10].join(), [la, lo, l, c >> 10, r >> 10]); }
  for (const [k, a] of need) need.set(k, block(...a)); for (const [k, p] of need) need.set(k, await p);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) { const [la, lo, r, c] = at(y, x), b = need.get([la, lo, c >> 10, r >> 10].join()), v = b === undefined ? 0 : b ? CLASS[b[(r & 1023) * 1024 + (c & 1023)]] || 0 : 0; out[(y * SIZE + x) >> 2] |= v << ((x & 3) * 2); }
  return out;
}

// ---------- houses ----------
const RAD = Math.PI / 180, K = 111195;
/** the smallest rectangle around an outline in metres: {x, y, a: angle of the longer side, l, w, fill: how much of it is house} */
function rect(p) {
  let best = null, area = 0; for (let i = 1; i < p.length; i++) area += p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1]; area = Math.abs(area / 2);
  for (let i = 1; i < p.length; i++) {
    const a = Math.atan2(p[i][1] - p[i - 1][1], p[i][0] - p[i - 1][0]), c = Math.cos(a), s = Math.sin(a); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; if (Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) < .5) continue;
    for (const q of p) { const u = q[0] * c + q[1] * s, v = -q[0] * s + q[1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const n = (u1 - u0) * (v1 - v0); if (!best || n < best.n - .01) { const u = (u0 + u1) / 2, v = (v0 + v1) / 2; best = { n, x: u * c - v * s, y: u * s + v * c, a: u1 - u0 >= v1 - v0 ? a : a + Math.PI / 2, l: Math.max(u1 - u0, v1 - v0), w: Math.min(u1 - u0, v1 - v0) }; }
  }
  if (best) best.fill = area / best.n; return best;
}
const num = (s) => { const m = /\d+(?:[.,]\d+)?/.exec(s || ""); return m ? +m[0].replace(",", ".") : 0; };
/** 0 house, 1 large (hotel, flats), 2 barn or hut of wood, 3 church, 4 hall (station, industry) */
const kindOf = (t, area) => (/church|chapel|cathedral/.test(t.building) || t.amenity === "place_of_worship" ? 3 : /barn|farm_auxiliary|shed|hut|cabin|stable|cowshed|sty/.test(t.building) ? 2 : /industrial|warehouse|retail|commercial|transportation|train_station|hangar|garage|parking|supermarket|service/.test(t.building) || t.aerialway ? 4 : /hotel|apartments|school|public|hospital|civic/.test(t.building) || area > 420 ? 1 : area < 45 ? 2 : 0);
const TAGS = [["building:levels", "l"], ["height", "h"], ["roof:shape", "rs"], ["roof:material", "rm"], ["roof:colour", "rc"], ["building:material", "bm"], ["building:colour", "bc"], ["roof:levels", "rl"]];

/** the squares of 1/500 degree within about m metres of the pieces' lifts and slopes */
function band(from, m, fits) {
  const s = new Set(), d = Math.ceil(m / 222);
  for (const f of fs.readdirSync(from)) { if (!/^-?\d+_-?\d+\.json\.gz$/.test(f)) continue; const [pi, pj] = f.split(".")[0].split("_").map((v) => v / 2 + .25); if (!fits(pi, pj)) continue; const o = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(from, f)))), line = new Set();
    for (const q of [...o.l.map((l) => l[5]), ...o.r.map((r) => r[5])]) { let a = 0, b = 0; for (let k = 0; k < q.length; k += 2) { const n = k ? Math.max(1, Math.ceil(Math.max(Math.abs(q[k]), Math.abs(q[k + 1])) / 180)) : 1; for (let e = 1; e <= n; e++) line.add(Math.floor((a + q[k] * e / n) / 200) * 1e5 + Math.floor((b + q[k + 1] * e / n) / 200)); a += q[k]; b += q[k + 1]; } }
    for (const c of line) { const i = Math.floor((c + 5e4) / 1e5), j = c - i * 1e5, w = Math.ceil(d / Math.cos(i / 500 * RAD)); for (let y = -d; y <= d; y++) for (let x = -w; x <= w; x++) s.add((i + y) * 1e5 + j + x); } }
  return s;
}
const decode = (raw) => { const cells = new Uint8Array(SIZE * SIZE); for (let i = 0; i < cells.length; i++) cells[i] = raw[i >> 2] >> ((i & 3) * 2) & 3; return cells; };
module.exports = { rect, kindOf, cover, decode };
if (require.main === module) (async () => {
  const [, , from, to, what, buildings, shapes, places] = process.argv, P = plan(from), box = what.split(",").map(Number); fs.mkdirSync(to, { recursive: true });
  const mid = (n) => { const [z, i, j] = n.split("_").map(Number), L = G.LV[z]; return [(i + .5) * L.a, (j + .5) * L.b, L]; };
  const names = what === "alps" ? P.alps : what === "europe" ? P.rest.filter((n) => Area.europe(...mid(n))) : [...P.alps, ...P.rest].filter((n) => { const [a, b, L] = mid(n); return a + L.a / 2 > box[0] && a - L.a / 2 < box[2] && b + L.b / 2 > box[1] && b - L.b / 2 < box[3]; });
  const fine = new Set(names.filter((n) => n[0] === "2")), houses = new Map(), outline = {}, t0 = Date.now(); let read = 0, kept = 0;
  if (buildings) {
    const L = G.LV[2], near = band(from, 450, (a, b) => names.some((n) => { const m = mid(n); return Math.abs(m[0] - a) < .8 && Math.abs(m[1] - b) < 1; })), food = new Map();
    if (places) for (const p of JSON.parse(zlib.gunzipSync(fs.readFileSync(places))).p) if (p[3].length === 2) { const k = Math.floor(p[3][0] / 200) * 1e5 + Math.floor(p[3][1] / 200); if (!food.has(k)) food.set(k, []); food.get(k).push([p[0], p[3][1] / 1e5, p[3][0] / 1e5]); }
    for await (const line of rl.createInterface({ input: buildings === "-" ? process.stdin : fs.createReadStream(buildings) })) {
      read++; const m = /\[(-?[\d.]+),(-?[\d.]+)\]/.exec(line); if (!m) continue; const i = Math.floor(m[2] * 500), j = Math.floor(m[1] * 500); if (!near.has(i * 1e5 + j)) continue;
      const f = JSON.parse(line.replace(/^\x1e/, "")), g = f.geometry, t = f.properties || {}, r = g.type === "Polygon" ? g.coordinates[0] : g.type === "MultiPolygon" ? g.coordinates.reduce((a, b) => (b[0].length > a.length ? b[0] : a), []) : null; if (!r || r.length < 4 || t.building === "no" || t.building === "roof" || t.building === "ruins") continue;
      const la = r[0][1], lo = r[0][0], kx = Math.cos(la * RAD) * K, q = r.map((p) => [(p[0] - lo) * kx, (p[1] - la) * K]), b = rect(q); if (!b || b.l < 3 || b.w < 2.5 || b.l > 126) continue;
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) for (const [id, X, Y] of food.get((i + y) * 1e5 + j + x) || []) if (Area.inside(r, X, Y)) { const o = {}; for (const [k, s] of TAGS) if (t[k]) o[s] = String(t[k]).slice(0, 40); outline[id] = [pack(r), o]; }
      const lat = la + b.y / K, lon = lo + b.x / kx, ti = Math.floor(lat / L.a), tj = Math.floor(lon / L.b), n = "2_" + ti + "_" + tj; if (!fine.has(n)) continue;
      const h = num(t.height) || (num(t["building:levels"]) ? num(t["building:levels"]) * 2.9 + 2.4 : 0), e = Buffer.alloc(9); e.writeUInt16LE(Math.max(0, Math.min(65535, Math.round((lon / L.b - tj) * 65535))), 0); e.writeUInt16LE(Math.max(0, Math.min(65535, Math.round((ti + 1 - lat / L.a) * 65535))), 2);
      e[4] = Math.min(255, Math.round(b.l * 2)); e[5] = Math.min(255, Math.round(b.w * 2)); e[6] = Math.round(((b.a % Math.PI) + Math.PI) % Math.PI / Math.PI * 256) & 255; e[7] = Math.min(255, Math.round(h * 2)); e[8] = kindOf(t, b.n * b.fill); if (!houses.has(n)) houses.set(n, []); houses.get(n).push(e); kept++;
    }
    console.log(`${read} buildings read, ${kept} near slopes, ${Object.keys(outline).length} restaurants inside one, ${Math.round((Date.now() - t0) / 1000)} s`); if (shapes) fs.writeFileSync(shapes, zlib.gzipSync(JSON.stringify(outline), { level: 9 }));
  }
  // neighbours one after another: they share their pieces of the source
  const rank = (n) => { const [z, i, j] = n.split("_").map(Number), k = z === 2 ? 4 : 1; return z * 1e12 + (Math.floor(i / k) + 1e4) * 1e6 + Math.floor(j / k) + 1e5; }, todo = names.slice().sort((a, b) => rank(a) - rank(b)), out = new Map(); let said = Date.now(), raw = 0;
  await Promise.all(Array.from({ length: 10 }, async () => { for (let n; (n = todo.shift());) { const c = await cover(...n.split("_").map(Number)), h = houses.get(n) || [], b = Buffer.concat([c, ...h.sort((p, q) => p.readUInt16LE(2) - q.readUInt16LE(2))]); raw += h.length * 9; if (b.some((v) => v)) out.set(n, zlib.gzipSync(b, { level: 9 })); if (Date.now() - said > 20000) { said = Date.now(); console.log(`${out.size} of ${names.length} tiles, ${(bytes / 1e6).toFixed(0)} MB read`); } } }));
  const files = names.filter((n) => out.has(n)).map((n) => ["l" + n, out.get(n)]), b = bundle(files, new Date().toISOString().slice(0, 10)); fs.writeFileSync(path.join(to, "land.bin"), b);
  console.log(`land.bin: ${files.length} tiles, ${(b.length / 1e6).toFixed(1)} MB (houses ${(raw / 1e6).toFixed(1)} before packing), ${(bytes / 1e6).toFixed(0)} MB read, ${Math.round((Date.now() - t0) / 1000)} s`);
})().catch((e) => { console.error(e); process.exit(1); });
