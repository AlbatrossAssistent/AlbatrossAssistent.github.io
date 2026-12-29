// Puts the downloads of Moonbase Ski's map of Europe together from what is there already:
//   node tools/ski-pack.js europe <rest-1.bin> <land of the rest of Europe> <europe-1.bin>    the ground of Europe outside the Alps with its forests
// The Alps' ground (alps-1.bin) stays as it is, and land-1.bin is what tools/ski-land.js made of the Alps.
const fs = require("fs"), zlib = require("zlib"), { bundle } = require("./ski-data.js"), G = require("../android/ski/src/main/assets/ground.js"), Area = require("../android/ski/src/main/assets/area.js");
/** a finished pack -> {at, names, get(name): its gzipped bytes} */
function open(b) { const n = b.readUInt32BE(0), t = JSON.parse(zlib.gunzipSync(b.subarray(4, 4 + n))); return { at: t.at, names: Object.keys(t.files), get: (k) => { const q = t.files[k]; return q && b.subarray(4 + n + q[0], 4 + n + q[0] + q[1]); } }; }
/** is this tile (level_i_j) in Europe: its middle or one of its corners */
function inside(name) { const [z, i, j] = name.split("_").map(Number), L = G.LV[z]; return [[.5, .5], [0, 0], [0, 1], [1, 0], [1, 1]].some(([a, b]) => Area.europe((i + a) * L.a, (j + b) * L.b)); }
/** the ground of Europe out of the ground of the world, with the land files added: [[name, gzipped bytes]] */
function europe(rest, land) {
  const names = rest.names.filter((n) => /^\d_/.test(n) && inside(n)), index = G.LV.map((_, z) => names.filter((n) => +n[0] === z).flatMap((n) => n.split("_").slice(1).map(Number)));
  const had = new Set(names); return [["index", zlib.gzipSync(JSON.stringify(index), { level: 9 })], ...names.map((n) => [n, rest.get(n)]), ...land.names.filter((n) => had.has(n.slice(1))).map((n) => [n, land.get(n)])];
}
module.exports = { open, inside, europe };
if (require.main === module) {
  const [, , what, rest, land, to] = process.argv; if (what !== "europe" || !to) { console.error("node tools/ski-pack.js europe <rest-1.bin> <land.bin> <europe-1.bin>"); process.exit(1); }
  const files = europe(open(fs.readFileSync(rest)), open(fs.readFileSync(land))), b = bundle(files, new Date().toISOString().slice(0, 10)); fs.writeFileSync(to, b);
  console.log(`${files.filter((f) => /^\d/.test(f[0])).length} tiles, ${files.filter((f) => f[0][0] === "l").length} with forests or water, ${(b.length / 1e6).toFixed(1)} MB`);
}
