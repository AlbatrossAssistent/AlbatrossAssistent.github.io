// Cuts OpenSkiMap's daily files (all lifts and downhill pistes of the world, from OpenStreetMap, ODbL) into pieces of half a
// degree for Moonbase Ski, so a phone loads one ski area in seconds and doesn't wait for OpenStreetMap's busy query servers.
//   node tools/ski-data.js <folder with lifts.geojson and runs.geojson> <output folder> [places.json.gz] [europe-places.json.gz of tools/ski-places.js]
// Run every week by .github/workflows/ski-data.yml, which puts the result on the branch "ski-data". Read by open() in
// android/ski/src/main/assets/area.js. A piece (gzip): {l: [[id, type, name, seats, area, line, [other areas]]], r: [[id, name, ref, difficulty, closed, line]]}, in Europe also k: [[id, name, closed, line]] (snow parks),
// a line = whole numbers of 1/100000 degree: lat, lon, then the steps from point to point. With the places also p: [[id, name, kind,
// outline or point]] (restaurants and huts) and y: {lift id: its surveyed pylons}.
// areas.json.gz lists every named ski area, for the search: [[name, country, region, villages, lifts, [[lat, lon, village]]]], the points in
// 1/100 degree, one for every place with lifts.
// Since version 2 the app only shows Europe: europe.bin holds its pieces with everything tools/ski-places.js found (the keys are explained
// there), its ski areas and the tours. The pieces, areas.json.gz and world.bin of the whole world are for the versions before that and for
// recorded days outside Europe; their restaurants are places.json.gz, which isn't made anew any more.
// world.bin holds all of these files in one, for the phone to keep (World.kt): 4 bytes length of the table, the table (gzip,
// {at, files: {name: [from, length]}}), the files, SHA-256 of everything before it.
const fs = require("fs"), path = require("path"), zlib = require("zlib"), rl = require("readline");
const Area = require("../android/ski/src/main/assets/area.js");
const CELL = .5, KINDS = new Set("cable_car gondola mixed_lift chair_lift drag_lift t-bar j-bar platter rope_tow magic_carpet funicular".split(" "));
const pack = (c) => { const out = []; let a = 0, b = 0; for (const p of c) { const y = Math.round(p[1] * 1e5), x = Math.round(p[0] * 1e5); if (out.length && y === a && x === b) continue; out.push(y - a, x - b); a = y; b = x; } return out; };
/** the pieces a line touches */
function cells(c) { let a = 90, b = 180, d = -90, e = -180; for (const p of c) { a = Math.min(a, p[1]); d = Math.max(d, p[1]); b = Math.min(b, p[0]); e = Math.max(e, p[0]); } const out = []; for (let i = Math.floor(a / CELL); i <= Math.floor(d / CELL); i++) for (let j = Math.floor(b / CELL); j <= Math.floor(e / CELL); j++) out.push(i + "_" + j); return out; }
/** the named ski areas of a lift: often a local one and the big region around it */
const areasOf = (p) => (p.skiAreas || []).map((s) => s.properties).filter((s) => s && s.name);
/** adds a lift to the list of ski areas (a Map by the area's id) */
function listed(areas, f) {
  const p = f.properties; if (p.type !== "lift" || !rows(f).length) return;
  for (const a of areasOf(p)) listedIn(areas, f, a);
}
function listedIn(areas, f, a) {
  const p = f.properties; if (!areas.has(a.id)) areas.set(a.id, { name: a.name, n: 0, c: new Map(), r: new Map(), v: new Map(), at: new Map() });
  const o = areas.get(a.id), add = (m, k) => k && m.set(k, (m.get(k) || 0) + 1), c = f.geometry.type === "LineString" ? f.geometry.coordinates : f.geometry.coordinates[0], q = c[c.length >> 1], w = (((p.places || [])[0] || {}).localized || {}).en || {};
  o.n++; add(o.c, w.country); add(o.r, w.region); add(o.v, w.locality); const k = Math.round(q[1] * 100) + "_" + Math.round(q[0] * 100); if (!o.at.has(k)) o.at.set(k, w.locality || "");
}
const most = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map((x) => x[0]);
const list = (areas) => [...areas.values()].sort((a, b) => b.n - a.n).map((o) => [o.name, most(o.c, 3).join(", "), most(o.r, 3).join(", "), most(o.v, 12).join(", "), o.n, [...o.at].map(([k, v]) => [...k.split("_").map(Number), v])]);
function rows(f) {
  const p = f.properties, g = f.geometry; if (!g || !["operating", null, undefined].includes(p.status)) return [];
  const src = (p.sources || []).find((s) => s.type === "openstreetmap"), id = src ? +src.id.split("/")[1] : 0; if (!id) return [];
  const parts = g.type === "LineString" ? [[g.coordinates, 0]] : g.type === "MultiLineString" ? g.coordinates.map((c) => [c, 0]) : g.type === "Polygon" ? [[g.coordinates[0], 1]] : g.type === "MultiPolygon" ? g.coordinates.map((c) => [c[0], 1]) : [];
  if (p.type === "lift") { if (!KINDS.has(p.liftType)) return []; const names = areasOf(p).map((s) => s.name), a = names[0] || "", more = names.length > 1 ? [names.slice(1)] : []; return parts.filter((c) => !c[1]).map(([c]) => ["l", c, (l) => [id, p.liftType, p.name || p.ref || "", p.occupancy || 0, a, l, ...more]]); }
  if (p.type === "run" && !(p.uses || []).includes("downhill") && (p.uses || []).includes("snow_park")) return parts.map(([c, shut]) => ["k", c, (l) => [id, p.name || "", shut, l]]);
  if (p.type === "run" && (p.uses || []).includes("downhill")) return parts.map(([c, shut]) => ["r", c, (l) => [id, p.name || "", p.ref || "", p.difficulty || "", shut, l]]);
  return [];
}
/** puts the restaurants and pylons (places.json) into the pieces: a Map(name -> {l, r}) */
function add(all, places) {
  const unpack = (q) => { const g = []; let a = 0, b = 0; for (let i = 0; i < q.length; i += 2) { a += q[i]; b += q[i + 1]; g.push([b / 1e5, a / 1e5]); } return g; };
  for (const f of places.p) for (const k of cells(unpack(f[3]))) { const o = all.get(k); if (o) (o.p = o.p || []).push(f); }
  for (const o of all.values()) for (const l of o.l) if (places.y[l[0]]) (o.y = o.y || {})[l[0]] = places.y[l[0]];
}
/** the pieces of Europe with all of europe-places.json: a new Map(name -> piece) */
function europe(all, places) {
  const out = new Map(), at = (lat, lon) => out.get(Math.floor(lat / CELL) + "_" + Math.floor(lon / CELL)), un = (q) => { const g = []; let a = 0, b = 0; for (let i = 0; i < q.length; i += 2) { a += q[i]; b += q[i + 1]; g.push([b / 1e5, a / 1e5]); } return g; };
  for (const [k, v] of all) { const [i, j] = k.split("_").map((n) => (+n + .5) * CELL); if (Area.europe(i, j)) out.set(k, Object.assign({ l: v.l, r: v.r }, v.k ? { k: v.k } : {})); }
  add(out, { p: places.p || [], y: places.y || {} }); const put = (o, k, v) => o && (o[k] = o[k] || []).push(v);
  for (const c of places.c || []) put(at(c[0] / 1e5, c[1] / 1e5), "c", c); for (const s of places.s || []) put(at(s[3], s[4]), "s", s);
  if (places.t) for (const o of out.values()) o.t = [];                       // [] = no road near, nothing = not known
  for (const t of places.t || []) for (const k of cells(un(t[1]))) put(out.get(k), "t", t);
  for (const o of out.values()) if (o.c) { const l = o.c.sort((p, q) => p[0] - q[0] || p[1] - q[1]).map(([a, b]) => [b / 1e5, a / 1e5]); o.c = pack(l); }
  return out;
}
/** files: [[name, gzipped bytes]] -> world.bin */
function bundle(files, at) {
  const t = {}; let n = 0; for (const [k, b] of files) { t[k] = [n, b.length]; n += b.length; }
  const head = zlib.gzipSync(JSON.stringify({ at, files: t }), { level: 9 }), len = Buffer.alloc(4); len.writeUInt32BE(head.length);
  const all = Buffer.concat([len, head, ...files.map((f) => f[1])]); return Buffer.concat([all, require("crypto").createHash("sha256").update(all).digest()]);
}
module.exports = { add, europe, bundle, listed, list, rows, pack, cells, CELL };
if (require.main === module) (async () => {
  const [, , from, to, places, more] = process.argv, all = new Map(), areas = new Map(); let n = 0;
  for (const f of ["lifts", "runs"]) for await (const line of rl.createInterface({ input: fs.createReadStream(path.join(from, f + ".geojson")) })) {
    if (!line.startsWith('{"geometry"') && !line.startsWith('{"type":"Feature"') && !line.startsWith('{"type": "Feature"')) continue;
    const one = JSON.parse(line.trim().replace(/,$/, "")); if (f === "lifts") listed(areas, one);
    for (const [k, c, make] of rows(one)) { const r = make(pack(c)); n++; for (const cell of cells(c)) { if (!all.has(cell)) all.set(cell, { l: [], r: [] }); const o = all.get(cell); (o[k] = o[k] || []).push(r); } }
  }
  // pieces with pistes but no lift (ski touring) are no use: an area starts at a lift
  for (const [k, v] of all) if (!v.l.length) { const [i, j] = k.split("_").map(Number); let by = false; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const q = all.get(i + a + "_" + (j + b)); if (q && q.l.length) by = true; } if (!by) all.delete(k); }
  if (n < 50000 || all.size < 500 || areas.size < 2000) throw new Error(`Only ${n} lifts and pistes in ${all.size} pieces: the source looks broken, nothing is published`);
  const eu = more ? europe(all, JSON.parse(zlib.gunzipSync(fs.readFileSync(more)))) : null; for (const v of all.values()) delete v.k;       // the versions for the whole world don't know snow parks
  if (places) add(all, JSON.parse(zlib.gunzipSync(fs.readFileSync(places))));
  fs.mkdirSync(to, { recursive: true }); let size = 0; const files = [], at = new Date().toISOString().slice(0, 10);
  for (const [k, v] of all) { const b = zlib.gzipSync(JSON.stringify(v), { level: 9 }); size += b.length; files.push([k, b]); fs.writeFileSync(path.join(to, k + ".json.gz"), b); }
  const names = zlib.gzipSync(JSON.stringify(list(areas)), { level: 9 }), index = JSON.stringify({ at, cell: CELL, pieces: all.size, features: n });
  fs.writeFileSync(path.join(to, "areas.json.gz"), names);
  fs.writeFileSync(path.join(to, "world.bin"), bundle([...files, ["areas", names], ["index", zlib.gzipSync(index)]], at));
  if (eu) {
    const zip = (o) => zlib.gzipSync(JSON.stringify(o), { level: 9 }), l = list(areas).filter((a) => a[5].some((p) => Area.europe(p[0] / 100, p[1] / 100))), u = JSON.parse(zlib.gunzipSync(fs.readFileSync(more))).u || [];
    if (eu.size < 400 || l.length < 1500) throw new Error("Europe looks too small: nothing is published");
    const parts = [...[...eu].map(([k, v]) => [k, zip(v)]), ["areas", zip(l)], ["tours", zip(u)], ["index", zip({ at, cell: CELL, pieces: eu.size })]], b = bundle(parts, at);
    fs.mkdirSync(path.join(to, "eu"), { recursive: true }); for (const [k, q] of parts) fs.writeFileSync(path.join(to, "eu", k + ".json.gz"), q);      // one by one, for phones that haven't got the whole
    fs.writeFileSync(path.join(to, "europe.bin"), b); console.log(`Europe: ${eu.size} pieces, ${l.length} ski areas, ${u.length} tours, ${(b.length / 1e6).toFixed(1)} MB`);
  }
  fs.writeFileSync(path.join(to, "README.md"), "Lifts and downhill pistes for Moonbase Ski, cut into pieces by tools/ski-data.js.\n\n(c) OpenStreetMap contributors, lifts and pistes through OpenSkiMap (openskimap.org). Open Database License (ODbL) 1.0. Short descriptions: Wikidata (CC0).\n");
  fs.writeFileSync(path.join(to, "index.json"), index);
  console.log(`${n} lifts and pistes in ${all.size} pieces, ${areas.size} ski areas, ${(size / 1e6).toFixed(1)} MB, largest ${(Math.max(...files.map((f) => f[1].length)) / 1e3).toFixed(0)} kB`);
})().catch((e) => { console.error(e.message); process.exit(1); });
