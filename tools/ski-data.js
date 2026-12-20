// Cuts OpenSkiMap's daily files (all lifts and downhill pistes of the world, from OpenStreetMap, ODbL) into pieces of half a
// degree for Moonbase Ski, so a phone loads one ski area in seconds and doesn't wait for OpenStreetMap's busy query servers.
//   node tools/ski-data.js <folder with lifts.geojson and runs.geojson> <output folder>
// Run every week by .github/workflows/ski-data.yml, which puts the result on the branch "ski-data". Read by fromPieces() in
// android/ski/src/main/assets/area.js. A piece (gzip): {l: [[id, type, name, seats, area, line]], r: [[id, name, ref, difficulty, closed, line]]},
// a line = whole numbers of 1/100000 degree: lat, lon, then the steps from point to point.
const fs = require("fs"), path = require("path"), zlib = require("zlib"), rl = require("readline");
const CELL = .5, KINDS = new Set("cable_car gondola mixed_lift chair_lift drag_lift t-bar j-bar platter rope_tow magic_carpet funicular".split(" "));
const pack = (c) => { const out = []; let a = 0, b = 0; for (const p of c) { const y = Math.round(p[1] * 1e5), x = Math.round(p[0] * 1e5); if (out.length && y === a && x === b) continue; out.push(y - a, x - b); a = y; b = x; } return out; };
/** the pieces a line touches */
function cells(c) { let a = 90, b = 180, d = -90, e = -180; for (const p of c) { a = Math.min(a, p[1]); d = Math.max(d, p[1]); b = Math.min(b, p[0]); e = Math.max(e, p[0]); } const out = []; for (let i = Math.floor(a / CELL); i <= Math.floor(d / CELL); i++) for (let j = Math.floor(b / CELL); j <= Math.floor(e / CELL); j++) out.push(i + "_" + j); return out; }
function rows(f) {
  const p = f.properties, g = f.geometry; if (!g || !["operating", null, undefined].includes(p.status)) return [];
  const src = (p.sources || []).find((s) => s.type === "openstreetmap"), id = src ? +src.id.split("/")[1] : 0; if (!id) return [];
  const parts = g.type === "LineString" ? [[g.coordinates, 0]] : g.type === "MultiLineString" ? g.coordinates.map((c) => [c, 0]) : g.type === "Polygon" ? [[g.coordinates[0], 1]] : g.type === "MultiPolygon" ? g.coordinates.map((c) => [c[0], 1]) : [];
  if (p.type === "lift") { if (!KINDS.has(p.liftType)) return []; const a = (p.skiAreas || []).map((s) => s.properties && s.properties.name).find(Boolean) || ""; return parts.filter((c) => !c[1]).map(([c]) => ["l", c, (l) => [id, p.liftType, p.name || p.ref || "", p.occupancy || 0, a, l]]); }
  if (p.type === "run" && (p.uses || []).includes("downhill")) return parts.map(([c, shut]) => ["r", c, (l) => [id, p.name || "", p.ref || "", p.difficulty || "", shut, l]]);
  return [];
}
module.exports = { rows, pack, cells, CELL };
if (require.main === module) (async () => {
  const [, , from, to] = process.argv, all = new Map(); let n = 0;
  for (const f of ["lifts", "runs"]) for await (const line of rl.createInterface({ input: fs.createReadStream(path.join(from, f + ".geojson")) })) {
    if (!line.startsWith('{"geometry"') && !line.startsWith('{"type":"Feature"') && !line.startsWith('{"type": "Feature"')) continue;
    for (const [k, c, make] of rows(JSON.parse(line.trim().replace(/,$/, "")))) { const r = make(pack(c)); n++; for (const cell of cells(c)) { if (!all.has(cell)) all.set(cell, { l: [], r: [] }); all.get(cell)[k].push(r); } }
  }
  // pieces with pistes but no lift (ski touring) are no use: an area starts at a lift
  for (const [k, v] of all) if (!v.l.length) { const [i, j] = k.split("_").map(Number); let by = false; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const q = all.get(i + a + "_" + (j + b)); if (q && q.l.length) by = true; } if (!by) all.delete(k); }
  if (n < 50000 || all.size < 500) throw new Error(`Only ${n} lifts and pistes in ${all.size} pieces: the source looks broken, nothing is published`);
  fs.mkdirSync(to, { recursive: true }); let size = 0;
  for (const [k, v] of all) { const b = zlib.gzipSync(JSON.stringify(v), { level: 9 }); size += b.length; fs.writeFileSync(path.join(to, k + ".json.gz"), b); }
  fs.writeFileSync(path.join(to, "README.md"), "Lifts and downhill pistes for Moonbase Ski, cut into pieces by tools/ski-data.js.\n\n(c) OpenStreetMap contributors, through OpenSkiMap (openskimap.org). Open Database License (ODbL) 1.0.\n");
  fs.writeFileSync(path.join(to, "index.json"), JSON.stringify({ at: new Date().toISOString().slice(0, 10), cell: CELL, pieces: all.size, features: n }));
  console.log(`${n} lifts and pistes in ${all.size} pieces, ${(size / 1e6).toFixed(1)} MB, largest ${(Math.max(...fs.readdirSync(to).map((f) => fs.statSync(path.join(to, f)).size)) / 1e3).toFixed(0)} kB`);
})().catch((e) => { console.error(e.message); process.exit(1); });
