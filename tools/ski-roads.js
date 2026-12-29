// Roads and railways beside Europe's lifts and slopes, for telling a car, a bus or a train from skiing (travel.js and Travel.kt in Moonbase
// Ski), from OpenStreetMap (ODbL) through QLever. Run by hand after tools/ski-places.js, whose file gets them as t:
//   node tools/ski-roads.js <folder with tools/ski-data.js's pieces> <folder for the answers> <europe-places.json.gz>
//   t: [[1 road | 2 railway, line]]   packed like the lifts, cut to about 400 m around lifts and slopes
// Tracks and service roads are left out: slopes run along them.
const fs = require("fs"), path = require("path"), zlib = require("zlib"), { pack } = require("./ski-data.js"), { ask, text, rings, ref } = require("./ski-osm.js"), { thin } = require("./ski-places.js"), Area = require("../android/ski/src/main/assets/area.js");
const LIFT = `{ ?a osmkey:aerialway ?t . FILTER(?t != "pylon") }`, SLOPE = `{ ?a osmkey:piste:type "downhill" }`, BOTH = LIFT + " UNION " + SLOPE;
const query = (what, key, kinds) => `SELECT DISTINCT ?r ?g WHERE {
 ${what.replace("osmkey:piste:type", "<https://www.openstreetmap.org/wiki/Key:piste:type>")} ?a geo:hasGeometry/geo:asWKT ?near .
 SERVICE qlss: { _:c qlss:algorithm qlss:libspatialjoin ; qlss:joinType qlss:within-dist ; qlss:left ?near ; qlss:right ?g ; qlss:maxDistance 300 ; qlss:payload ?r .
  { VALUES ?k { ${kinds.split(" ").map((k) => `"${k}"`).join(" ")} } ?r osmkey:${key} ?k . ?r geo:hasGeometry/geo:asWKT ?g } } }`;
// the large kinds in two: a question must not take longer than the server's half a minute
const JOBS = [...["motorway", "trunk", "primary", "secondary", "tertiary", "living_street", "motorway_link trunk_link primary_link secondary_link tertiary_link"].map((k) => [1, k, "all", BOTH]), ...["unclassified", "residential"].flatMap((k) => [[1, k, "lift", LIFT], [1, k, "slope", SLOPE]]), ...["rail", "narrow_gauge", "light_rail tram"].map((k) => [2, k, "all", BOTH])];
const unpack = (q) => { const g = []; let a = 0, b = 0; for (let i = 0; i < q.length; i += 2) { a += q[i]; b += q[i + 1]; g.push([b / 1e5, a / 1e5]); } return g; };
/** the squares of 1/1000 degree within about 400 m of these lines ([[lon, lat]…] each) -> (lon, lat) => is it close */
function around(lines) {
  const has = new Set(), key = (y, x) => (y + 90000) * 400000 + x + 180000;
  for (const g of lines) {
    const k = Math.cos(g[0][1] * Math.PI / 180), w = Math.ceil(3.6 / Math.max(.2, k)); let was = -1;
    for (let i = 0; i < g.length; i++) { const a = g[Math.max(0, i - 1)], b = g[i], n = Math.max(1, Math.ceil(Math.hypot((b[0] - a[0]) * k, b[1] - a[1]) / .002));
      for (let j = 0; j <= n; j++) { const y = Math.floor((a[1] + (b[1] - a[1]) * j / n) * 1000), x = Math.floor((a[0] + (b[0] - a[0]) * j / n) * 1000); if (was === key(y, x)) continue; was = key(y, x); for (let u = -4; u <= 4; u++) for (let v = -w; v <= w; v++) if (u * u / 16 + v * v / w / w <= 1.05) has.add(key(y + u, x + v)); } }
  }
  return (lon, lat) => has.has(key(Math.floor(lat * 1000), Math.floor(lon * 1000)));
}
/** the parts of a line that are close to the slopes */
function clip(g, close) {
  const out = []; let cur = null;
  for (let i = 1; i < g.length; i++) { const a = g[i - 1], b = g[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .001)); let hit = false; for (let j = 0; j <= n && !hit; j++) hit = close(a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n); if (hit) (cur = cur || (out.push([a]), out[out.length - 1])).push(b); else cur = null; }
  return out;
}
module.exports = { around, clip };
if (require.main === module) (async () => {
  const [, , from, dir, file] = process.argv, near = [], seen = new Set(), t = []; let points = 0;
  for (const f of fs.readdirSync(from)) if (/^-?\d+_-?\d+\.json\.gz$/.test(f)) { const o = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(from, f)))); for (const q of [...o.l, ...o.r]) { const g = unpack(q[5]); if (Area.europe(g[0][1], g[0][0])) near.push(g); } }
  const close = around(near);
  for (const [kind, k, n, what] of JOBS) {
    const key = kind === 1 ? "highway" : "railway"; let m = 0;
    for (const row of await ask(query(what, key, k), { dir, key: `${key}-${k.split(" ")[0]}-${n}` })) {
      const i = row.indexOf("\t"), id = ref(row.slice(0, i)); if (!id || id[0] !== "way" || seen.has(id[1])) continue; seen.add(id[1]); const l = rings(text(row.slice(i + 1)))[0]; if (!l || l.length < 2 || !Area.europe(l[0][1], l[0][0])) continue;
      for (const g of clip(l, close)) { const q = pack(thin(g, 4)); if (q.length > 2) { t.push([kind, q]); points += q.length / 2; m++; } }
    }
    console.log(`${key} ${k}, ${n}: ${m}`);
  }
  if (t.length < 20000) throw new Error("only " + t.length + " roads: the file stays as it was");
  const o = JSON.parse(zlib.gunzipSync(fs.readFileSync(file))); o.t = t; fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(o), { level: 9 })); console.log(`${t.length} roads and railways, ${points} points, ${(zlib.gzipSync(JSON.stringify(t), { level: 9 }).length / 1e6).toFixed(2)} MB`);
})().catch((e) => { console.error(e); process.exit(1); });
