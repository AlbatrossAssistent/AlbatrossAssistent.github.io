// Restaurants and huts near the lifts of the whole world, and the surveyed lift pylons, for Moonbase Ski's joined map, from
// OpenStreetMap (ODbL) through QLever (University of Freiburg), which answers for the whole world at once: two requests, half a minute. Run by hand
// now and then; tools/ski-data.js puts the result (places.json.gz, a file of the release "ski-map") into its pieces every week.
//   node tools/ski-places.js <folder with ski-data.js's pieces> <places.json.gz>
// places.json.gz: {p: [[id, name, kind, outline or point]], y: {lift: [pylons, in 1/100000 degree: lat, lon, then steps]}}, outlines packed like lines.
const fs = require("fs"), path = require("path"), zlib = require("zlib"); const { pack } = require("./ski-data.js");
const FOOD = "restaurant|cafe|fast_food|bar|pub|biergarten";
const PRE = `PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX qlss: <https://qlever.cs.uni-freiburg.de/spatialSearch/>
`;
const near = (m, what, key) => PRE + `SELECT DISTINCT ?r ?n ?k ?g WHERE {
 ?a osmkey:aerialway ?t . FILTER(?t != "pylon") ?a geo:hasGeometry/geo:asWKT ?lift .
 SERVICE qlss: { _:c qlss:algorithm qlss:libspatialjoin ; qlss:joinType qlss:within-dist ; qlss:left ?lift ; qlss:right ?g ; qlss:maxDistance ${m} ; qlss:payload ?r , ?n , ?k .
  { ${what} ?r osmkey:${key} ?k . ?r osmkey:name ?n . ?r geo:hasGeometry/geo:asWKT ?g } } }`;
const ASK = [near(1200, `VALUES ?k { ${FOOD.split("|").map((f) => `"${f}"`).join(" ")} }`, "amenity"), near(1200, `VALUES ?k { "alpine_hut" }`, "tourism"),
  PRE + `SELECT ?r ?n ?k ?g WHERE { VALUES ?k { "pylon" } ?r osmkey:aerialway ?k . ?r geo:hasGeometry/geo:asWKT ?g . BIND("" AS ?n) }`];
/** a line of the answer -> the form of OpenStreetMap's own interfaces: {type, id, tags, lat, lon, geometry} */
function element(row) {
  const [r, n, k, g] = row.split("\t"), m = /(node|way|relation)\/(\d+)/.exec(r); if (!m || !g) return null;
  const text = (x) => { const q = /^"([\s\S]*)"(?:@[\w-]+|\^\^.*)?$/.exec(x); return (q ? q[1] : x).replace(/\\(["\\nt])/g, (a, c) => (c === "n" || c === "t" ? " " : c)); }, kind = text(k), w = text(g);
  // of several outlines the largest one, without its holes
  const rings = (w.match(/[-\d.]+ [-\d.]+(?:, ?[-\d.]+ [-\d.]+)*/g) || []).map((l) => l.split(/, ?/).map((q) => q.split(" ").map(Number))); if (!rings.length) return null;
  const c = rings.reduce((a, b) => (b.length > a.length ? b : a)), e = { type: m[1], id: +m[2] }; if (c.length > 1) e.geometry = c.map(([lon, lat]) => ({ lat, lon })); else [e.lon, e.lat] = c[0];
  if (kind !== "pylon") e.tags = { name: text(n), [kind === "alpine_hut" ? "tourism" : "amenity"]: kind }; return e;
}
/** answers -> places.json's content; lifts: Map(id -> [[lat, lon], ...]) */
function collect(answers, lifts) {
  const p = new Map(), y = {}, near = (line, a, b) => { const k = Math.cos(a * Math.PI / 180) * 111195; let best = 1e9; for (let i = 1; i < line.length; i++) { const x1 = (line[i - 1][1] - b) * k, y1 = (line[i - 1][0] - a) * 111195, dx = (line[i][1] - line[i - 1][1]) * k, dy = (line[i][0] - line[i - 1][0]) * 111195, l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / l)); best = Math.min(best, Math.hypot(x1 + t * dx, y1 + t * dy)); } return best; };
  const cells = new Map(); for (const [id, l] of lifts) { const s = new Set(); for (let i = 1; i < l.length; i++) for (let f = 0; f <= 20; f++) s.add(Math.floor((l[i - 1][0] + (l[i][0] - l[i - 1][0]) * f / 20) * 100) + "_" + Math.floor((l[i - 1][1] + (l[i][1] - l[i - 1][1]) * f / 20) * 100)); for (const k of s) { if (!cells.has(k)) cells.set(k, []); cells.get(k).push([id, l]); } }
  const seen = new Set(), tried = new Map();
  /** within 1.2 km of one of these lifts? */
  const close = (lat, lon) => {
    const a = Math.floor(lat * 100), b = Math.floor(lon * 100), w = Math.ceil(1.1 / Math.cos(lat * Math.PI / 180)) + 1, had = new Set(); if (!tried.has(a + "_" + b)) { let any = false; for (let i = -2; i <= 2 && !any; i++) for (let j = -w; j <= w && !any; j++) any = cells.has(a + i + "_" + (b + j)); tried.set(a + "_" + b, any); } if (!tried.get(a + "_" + b)) return false;
    for (let i = -2; i <= 2; i++) for (let j = -w; j <= w; j++) for (const [id, l] of cells.get(a + i + "_" + (b + j)) || []) if (!had.has(id)) { had.add(id); if (near(l, lat, lon) < 1200) return true; } return false;
  };
  for (const e of answers) {
    const t = e.tags;
    if (t && t.name && (t.tourism === "alpine_hut" || new RegExp("^(" + FOOD + ")$").test(t.amenity || ""))) {
      const g = !e.geometry && !e.members ? [[e.lon, e.lat]] : (e.geometry || (e.members || []).filter((m) => m.role === "outer" && m.geometry).map((m) => m.geometry)[0] || []).filter(Boolean).map((q) => [q.lon, q.lat]); if (!g.length || !close(g[0][1], g[0][0])) continue;
      p.set(e.type[0] + e.id, [e.id, String(t.name).slice(0, 80), t.amenity && new RegExp("^(" + FOOD + ")$").test(t.amenity) ? t.amenity : "hut", pack(g)]);
    } else if (e.type === "node" && !t && !seen.has(e.id)) {
      seen.add(e.id); const a = Math.floor(e.lat * 100), b = Math.floor(e.lon * 100), had = new Set();
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [id, l] of cells.get(a + i + "_" + (b + j)) || []) if (!had.has(id)) { had.add(id); if (near(l, e.lat, e.lon) < 6) (y[id] = y[id] || []).push([e.lon, e.lat]); }
    }
  }
  for (const k in y) y[k] = pack(y[k]); return { p: [...p.values()], y };
}
module.exports = { collect, element };
if (require.main === module) (async () => {
  const [, , from, to] = process.argv, lifts = new Map(), all = [];
  for (const f of fs.readdirSync(from)) if (/^-?\d+_-?\d+\.json\.gz$/.test(f)) for (const l of JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(from, f)))).l) { let a = 0, b = 0; const q = l[5], g = []; for (let k = 0; k < q.length; k += 2) { a += q[k]; b += q[k + 1]; g.push([a / 1e5, b / 1e5]); } lifts.set(l[0], g); }
  for (const q of ASK) {
    const r = await fetch("https://qlever.dev/api/osm-planet", { method: "POST", body: new URLSearchParams({ query: q }), headers: { "User-Agent": "ski-map-data", Accept: "text/tab-separated-values" }, signal: AbortSignal.timeout(120000) }), x = await r.text(); if (!r.ok) throw new Error(r.status + " " + x.slice(0, 400));
    const l = x.trim().split("\n").slice(1).map(element).filter(Boolean); console.log(l.length + " answers"); if (l.length < 1000) throw new Error("too few answers, the old file stays"); for (const e of l) all.push(e);
  }
  const o = collect(all, lifts), z = zlib.gzipSync(JSON.stringify(o), { level: 9 }); fs.writeFileSync(to, z); console.log(o.p.length + " restaurants and huts, pylons of " + Object.keys(o.y).length + " lifts, " + (z.length / 1e6).toFixed(2) + " MB");
})().catch((e) => { console.error(e.message); process.exit(1); });
