// What Moonbase Ski's map shows of Europe besides lifts and slopes, from OpenStreetMap (ODbL) and Wikidata (CC0), asked from QLever
// (tools/ski-osm.js): restaurants and huts with what is known of their buildings, lift pylons, snow cannons, peaks, viewpoints, sights,
// villages and lakes with a few facts, and known ski tours. Run by hand now and then:
//   node tools/ski-places.js <folder with ski-data.js's pieces> <folder for the answers> <europe-places.json.gz> [outlines.json.gz of tools/ski-land.js]
// tools/ski-data.js puts the result (a file of the release "ski-map") into its pieces every week:
//   p: [[id, name, kind, outline or point, {what is known: INFO below}]]   restaurants and huts
//   y: {lift id: its pylons}   c: [snow cannons: lat, lon, then steps, sorted]
//   s: [[id ("n5", "w5", "r5"), name, kind, lat, lon, height, {d: description, q: Wikidata, w: "en:Article", p: people, y: year}]]
//   t: [[1 road | 2 railway, line]]   (tools/ski-roads.js; u, known tours: tools/ski-tours.js)
// (The restaurants of the whole world for versions before 1.19 are the file places.json.gz of 2026-12-20, which stays as it is.)
const fs = require("fs"), path = require("path"), zlib = require("zlib"); const { pack } = require("./ski-data.js"), { ask, text, rings, ref } = require("./ski-osm.js"), Area = require("../android/ski/src/main/assets/area.js");
const FOOD = "restaurant|cafe|fast_food|bar|pub|biergarten";
/** things of one kind within m metres of a lift; more: [[key, short name]…], what is known of each if anything is */
const near = (m, what, vars = "?n ?k", more = []) => `SELECT DISTINCT ?r ${vars} ?g ${more.map((k, i) => "?x" + i).join(" ")} WHERE {
 { SELECT DISTINCT ?r ${vars} ?g WHERE { ?a osmkey:aerialway ?t . FILTER(?t != "pylon") ?a geo:hasGeometry/geo:asWKT ?lift .
 SERVICE qlss: { _:c qlss:algorithm qlss:libspatialjoin ; qlss:joinType qlss:within-dist ; qlss:left ?lift ; qlss:right ?g ; qlss:maxDistance ${m} ; qlss:payload ?r ${vars.split(" ").filter(Boolean).map((v) => ", " + v).join(" ")} .
  { ${what} ?r geo:hasGeometry/geo:asWKT ?g } } } }
 ${more.map((k, i) => `OPTIONAL { ?r osmkey:${k} ?x${i} }`).join(" ")} }`;
// what is asked about a hut's building and what it is called in the pieces
const INFO = [["building:levels", "l"], ["height", "h"], ["roof:shape", "rs"], ["roof:material", "rm"], ["roof:colour", "rc"], ["building:material", "bm"], ["building:colour", "bc"], ["ele", "e"], ["opening_hours", "o"], ["capacity", "b"], ["outdoor_seating", "t"], ["website", "w"], ["cuisine", "f"], ["roof:levels", "rl"]];
const FACTS = [["ele", "ele"], ["wikidata", "q"], ["wikipedia", "w"], ["population", "p"], ["name:en", "en"]];
/** a line of the answer -> the form of OpenStreetMap's own interfaces: {type, id, tags, lat, lon, geometry, info} */
function element(row) {
  const [r, n, k, g, ...x] = row.split("\t"), m = ref(r); if (!m || !g) return null; const kind = text(k), l = rings(text(g)); if (!l.length) return null;
  const c = l.reduce((a, b) => (b.length > a.length ? b : a)), e = { type: m[0], id: m[1] }; if (c.length > 1) e.geometry = c.map(([lon, lat]) => ({ lat, lon })); else [e.lon, e.lat] = c[0];       // of several outlines the largest one, without its holes
  if (kind !== "pylon") e.tags = { name: text(n), [kind === "alpine_hut" ? "tourism" : "amenity"]: kind };
  const info = {}; INFO.forEach(([, s], i) => { const v = text(x[i] || "").trim(); if (v) info[s] = v.slice(0, s === "w" ? 120 : 80); }); if (Object.keys(info).length) e.info = info; return e;
}
/** the 1/100-degree squares lines go through, and what is near a point: {close(lat, lon, metres), each(lat, lon, metres, f)} */
function around(lines) {
  const cells = new Map(), K = 111195, dist = (line, a, b) => { const k = Math.cos(a * Math.PI / 180) * K; let best = 1e9; for (let i = 1; i < line.length; i++) { const x1 = (line[i - 1][1] - b) * k, y1 = (line[i - 1][0] - a) * K, dx = (line[i][1] - line[i - 1][1]) * k, dy = (line[i][0] - line[i - 1][0]) * K, l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / l)); best = Math.min(best, Math.hypot(x1 + t * dx, y1 + t * dy)); } return best; };
  for (const [id, l] of lines) { const s = new Set(); for (let i = 1; i < l.length; i++) { const n = Math.ceil(Math.max(Math.abs(l[i][0] - l[i - 1][0]), Math.abs(l[i][1] - l[i - 1][1])) * 200) || 1; for (let f = 0; f <= n; f++) s.add(Math.floor((l[i - 1][0] + (l[i][0] - l[i - 1][0]) * f / n) * 100) * 1e5 + Math.floor((l[i - 1][1] + (l[i][1] - l[i - 1][1]) * f / n) * 100)); } for (const k of s) { if (!cells.has(k)) cells.set(k, []); cells.get(k).push([id, l]); } }
  const each = (lat, lon, m, f) => { const a = Math.floor(lat * 100), b = Math.floor(lon * 100), v = Math.ceil(m / 1112), w = Math.ceil(m / 1112 / Math.cos(lat * Math.PI / 180)), had = new Set(); for (let i = -v; i <= v; i++) for (let j = -w; j <= w; j++) for (const [id, l] of cells.get((a + i) * 1e5 + b + j) || []) if (!had.has(id)) { had.add(id); const d = dist(l, lat, lon); if (d < m && f(id, d)) return true; } return false; };
  return { each, close: (lat, lon, m) => each(lat, lon, m, () => true) };
}
/** answers -> {p, y}; lifts: Map(id -> [[lat, lon], ...]) */
function collect(answers, lifts) {
  const p = new Map(), y = {}, at = around(lifts), seen = new Set();
  for (const e of answers) {
    const t = e.tags;
    if (t && t.name && (t.tourism === "alpine_hut" || new RegExp("^(" + FOOD + ")$").test(t.amenity || ""))) {
      const g = !e.geometry ? [[e.lon, e.lat]] : e.geometry.map((q) => [q.lon, q.lat]); if (!g.length || !at.close(g[0][1], g[0][0], 1200)) continue;
      const row = [e.id, String(t.name).slice(0, 80), t.amenity && new RegExp("^(" + FOOD + ")$").test(t.amenity) ? t.amenity : "hut", pack(g)]; if (e.info) row.push(e.info); p.set(e.type[0] + e.id, row);
    } else if (e.type === "node" && !t && !seen.has(e.id)) { seen.add(e.id); at.each(e.lat, e.lon, 6, (id) => { (y[id] = y[id] || []).push([e.lon, e.lat]); }); }
  }
  for (const k in y) y[k] = pack(y[k]); return { p: [...p.values()], y };
}
/** a line without the points that lie within m metres of the straight way between others (Douglas and Peucker): [[lon, lat]…] */
function thin(l, m) {
  const k = Math.cos(l[0][1] * Math.PI / 180) * 111195, keep = new Uint8Array(l.length); keep[0] = keep[l.length - 1] = 1; const todo = [[0, l.length - 1]];
  while (todo.length) { const [a, b] = todo.pop(); let w = 0, at = -1; const dx = (l[b][0] - l[a][0]) * k, dy = (l[b][1] - l[a][1]) * 111195, q = dx * dx + dy * dy; for (let i = a + 1; i < b; i++) { const x = (l[i][0] - l[a][0]) * k, y = (l[i][1] - l[a][1]) * 111195, t = q ? Math.max(0, Math.min(1, (x * dx + y * dy) / q)) : 0, d = Math.hypot(x - t * dx, y - t * dy); if (d > w) { w = d; at = i; } } if (w > m) { keep[at] = 1; todo.push([a, at], [at, b]); } }
  return l.filter((_, i) => keep[i]);
}
const middle = (r) => { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; }, inE = (p) => Area.europe(p[1], p[0]);
const metres = (s) => { const m = /-?\d+(?:[.,]\d+)?/.exec(s || ""); return m ? Math.round(+m[0].replace(",", ".")) : 0; };
/** peaks, viewpoints, sights, villages and lakes: which of the many are worth a name on a ski map */
function sight(row, kind) {
  const [r, n, k, g, ...x] = row.split("\t"), m = ref(r), l = m && rings(text(g || "")); if (!l || !l.length) return null; const c = middle(l.reduce((a, b) => (b.length > a.length ? b : a))); if (!inE(c)) return null;
  const f = {}; FACTS.forEach(([, s], i) => { const v = text(x[i] || "").trim(); if (v) f[s] = v; }); const name = f.en && !/[A-Za-z\u00c0-\u024f]/.test(text(n)) ? f.en : text(n); if (!name) return null;
  const o = {}; if (/^Q\d+$/.test(f.q || "")) o.q = f.q; if (/^[a-z-]+:./.test(f.w || "")) o.w = f.w.slice(0, 90); if (+f.p) o.p = +f.p;
  return [m[0][0] + m[1], name.slice(0, 60), kind || text(k), Math.round(c[1] * 1e5) / 1e5, Math.round(c[0] * 1e5) / 1e5, metres(f.ele), o];
}
module.exports = { collect, element, thin, sight, around, near, INFO };
if (require.main === module) (async () => {
  const [, , from, dir, to, shapes] = process.argv, lifts = new Map(), slopes = new Map(), un = (q) => { let a = 0, b = 0; const g = []; for (let k = 0; k < q.length; k += 2) { a += q[k]; b += q[k + 1]; g.push([a / 1e5, b / 1e5]); } return g; };
  for (const f of fs.readdirSync(from)) if (/^-?\d+_-?\d+\.json\.gz$/.test(f)) { const o = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(from, f)))); for (const l of o.l) lifts.set(l[0], un(l[5])); for (const r of o.r) slopes.set(r[0] + "/" + r[5][0], un(r[5])); }
  const A = (key, q) => ask(q, { dir, key }), many = (l) => `VALUES ?k { ${l.map((f) => `"${f}"`).join(" ")} }`, info = INFO.map((i) => i[0]), facts = FACTS.map((i) => i[0]);
  // restaurants, huts and pylons
  const food = [...await A("food", near(1200, many(FOOD.split("|")) + " ?r osmkey:amenity ?k . ?r osmkey:name ?n .", "?n ?k", info)), ...await A("huts", near(1200, many(["alpine_hut"]) + " ?r osmkey:tourism ?k . ?r osmkey:name ?n .", "?n ?k", info)),
    ...await A("pylons", `SELECT ?r ?n ?k ?g WHERE { VALUES ?k { "pylon" } ?r osmkey:aerialway ?k . ?r geo:hasGeometry/geo:asWKT ?g . BIND("" AS ?n) }`)].map(element).filter((e) => e && Area.europe(e.lat != null ? e.lat : e.geometry[0].lat, e.lon != null ? e.lon : e.geometry[0].lon));
  if (food.length < 1000) throw new Error("too few answers"); const out = collect(food, lifts);
  // a restaurant that is only a point gets the outline of the building around it (tools/ski-land.js)
  if (shapes && fs.existsSync(shapes)) { const o = JSON.parse(zlib.gunzipSync(fs.readFileSync(shapes))); let n = 0; for (const r of out.p) { const b = r[3].length === 2 && o[r[0]]; if (b) { r[3] = b[0]; r[4] = Object.assign({}, b[1], r[4]); n++; } } console.log(n + " restaurants got their building"); }
  // snow cannons
  const S = around(slopes), cannons = (await A("cannon", near(1500, `?r osmkey:man_made "snow_cannon" .`, ""))).map((l) => { const q = l.split("\t"), g = rings(text(q[1])); return g.length ? middle(g[0]) : null; }).filter((c) => c && inE(c) && S.close(c[1], c[0], 150)); out.c = cannons.map((c) => pack([c]));
  // peaks, viewpoints, sights, villages, lakes
  const seen = new Set(); out.s = [];
  for (const [key, m, q, kind] of [["peaks", 4000, `?r osmkey:natural "peak" . ?r osmkey:name ?n . BIND("peak" AS ?k)`, "peak"], ["views", 2500, `?r osmkey:tourism "viewpoint" . ?r osmkey:name ?n . BIND("view" AS ?k)`, "view"], ["sights", 2500, `${many(["attraction", "museum"])} ?r osmkey:tourism ?k . ?r osmkey:name ?n .`, "sight"], ["villages", 5000, `${many(["city", "town", "village"])} ?r osmkey:place ?k . ?r osmkey:name ?n .`, ""], ["hamlets", 1200, `?r osmkey:place "hamlet" . ?r osmkey:name ?n . BIND("hamlet" AS ?k)`, "hamlet"], ["glaciers", 2500, `?r osmkey:natural "glacier" . ?r osmkey:name ?n . BIND("glacier" AS ?k)`, "glacier"], ["passes", 3000, `?r osmkey:mountain_pass "yes" . ?r osmkey:name ?n . BIND("pass" AS ?k)`, "pass"]])
    for (const l of await A(key, near(m, q, "?n ?k", facts))) { const s = sight(l, kind); if (s && !seen.has(s[0])) { seen.add(s[0]); out.s.push(s); } }
  // Wikidata: a short description each, the height where the map has none, people and the year something was made
  const qs = [...new Set(out.s.map((s) => s[6].q).filter(Boolean))].sort(), know = new Map();
  for (let i = 0; i < qs.length; i += 6000) for (const l of await ask(`SELECT ?i ?d (SAMPLE(?e) AS ?h) (SAMPLE(?b) AS ?y) (MAX(?o) AS ?p) WHERE { VALUES ?i { ${qs.slice(i, i + 6000).map((q) => "wd:" + q).join(" ")} } OPTIONAL { ?i schema:description ?d . FILTER(LANG(?d) = "en") } OPTIONAL { ?i wdt:P2044 ?e } OPTIONAL { ?i wdt:P571 ?b } OPTIONAL { ?i wdt:P1082 ?o } } GROUP BY ?i ?d`, { dir, key: "wikidata" + i / 6000, api: "wikidata" })) { const [q, d, h, y, p] = l.split("\t"), k = /Q\d+/.exec(q); if (k) know.set(k[0], [text(d), +text(h) || 0, /^"?\+?(\d{4})-/.exec(y || ""), +text(p) || 0]); }
  for (const s of out.s) { const k = know.get(s[6].q); if (!k) continue; if (k[0]) s[6].d = k[0].slice(0, 120); if (!s[5] && k[1] > 0) s[5] = Math.round(k[1]); if (k[2] && s[2] !== "peak" && s[2] !== "glacier") s[6].y = +k[2][1]; if (k[3] && !s[6].p) s[6].p = k[3]; }

  const z = zlib.gzipSync(JSON.stringify(out), { level: 9 }), size = (k) => (zlib.gzipSync(JSON.stringify(out[k])).length / 1e6).toFixed(2); fs.writeFileSync(to, z);
  console.log(`${out.p.length} restaurants and huts (${out.p.filter((p) => p[3].length > 2).length} with an outline), pylons of ${Object.keys(out.y).length} lifts, ${out.c.length} snow cannons, ${out.s.length} places; MB: ${["p", "y", "c", "s"].map((k) => k + " " + size(k)).join(", ")}, all ${(z.length / 1e6).toFixed(2)}`);
})().catch((e) => { console.error(e); process.exit(1); });
