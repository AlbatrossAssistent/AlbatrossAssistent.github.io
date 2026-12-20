// Restaurants and huts near the lifts, and the surveyed lift pylons, for Moonbase Ski's joined map, from OpenStreetMap (ODbL) through
// Overpass. Its servers are shared and often busy, so this asks for one box after the other, waits when told to, and keeps what it has:
// run it again to go on. Run by hand now and then; tools/ski-data.js puts the result (places.json.gz, a file of the release "ski-map")
// into its pieces every week.
//   node tools/ski-places.js <folder with ski-data.js's pieces> <folder for the answers> <places.json.gz> [alps|all]
// places.json.gz: {p: [[id, name, kind, outline or point]], y: {lift: [pylons, in 1/100000 degree: lat, lon, then steps]}}, outlines packed like lines.
const fs = require("fs"), path = require("path"), zlib = require("zlib"); const { pack } = require("./ski-data.js");
const FOOD = "restaurant|cafe|fast_food|bar|pub|biergarten", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ask = (b) => `[out:json][timeout:90];way["aerialway"](${b})->.l;(nwr["amenity"~"^(${FOOD})$"]["name"](around.l:1200);nwr["tourism"="alpine_hut"]["name"](around.l:1200););out tags geom;way.l;out ids;node(w.l)["aerialway"="pylon"];out skel;`;
/** answers -> places.json's content; lifts: Map(id -> [[lat, lon], ...]) */
function collect(answers, lifts) {
  const p = new Map(), y = {}, near = (line, a, b) => { const k = Math.cos(a * Math.PI / 180) * 111195; let best = 1e9; for (let i = 1; i < line.length; i++) { const x1 = (line[i - 1][1] - b) * k, y1 = (line[i - 1][0] - a) * 111195, dx = (line[i][1] - line[i - 1][1]) * k, dy = (line[i][0] - line[i - 1][0]) * 111195, l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / l)); best = Math.min(best, Math.hypot(x1 + t * dx, y1 + t * dy)); } return best; };
  const cells = new Map(); for (const [id, l] of lifts) { const s = new Set(); for (let i = 1; i < l.length; i++) for (let f = 0; f <= 20; f++) s.add(Math.floor((l[i - 1][0] + (l[i][0] - l[i - 1][0]) * f / 20) * 100) + "_" + Math.floor((l[i - 1][1] + (l[i][1] - l[i - 1][1]) * f / 20) * 100)); for (const k of s) { if (!cells.has(k)) cells.set(k, []); cells.get(k).push([id, l]); } }
  const seen = new Set();
  for (const e of answers) {
    const t = e.tags;
    if (t && t.name && (t.tourism === "alpine_hut" || new RegExp("^(" + FOOD + ")$").test(t.amenity || ""))) {
      const g = e.type === "node" ? [[e.lon, e.lat]] : (e.geometry || (e.members || []).filter((m) => m.role === "outer" && m.geometry).map((m) => m.geometry)[0] || []).filter(Boolean).map((q) => [q.lon, q.lat]); if (!g.length) continue;
      p.set(e.type[0] + e.id, [e.id, String(t.name).slice(0, 80), t.amenity && new RegExp("^(" + FOOD + ")$").test(t.amenity) ? t.amenity : "hut", pack(g)]);
    } else if (e.type === "node" && !t && !seen.has(e.id)) {
      seen.add(e.id); const a = Math.floor(e.lat * 100), b = Math.floor(e.lon * 100), had = new Set();
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [id, l] of cells.get(a + i + "_" + (b + j)) || []) if (!had.has(id)) { had.add(id); if (near(l, e.lat, e.lon) < 6) (y[id] = y[id] || []).push([e.lon, e.lat]); }
    }
  }
  for (const k in y) y[k] = pack(y[k]); return { p: [...p.values()], y };
}
module.exports = { collect };
if (require.main === module) (async () => {
  const [, , from, dir, to, only] = process.argv, boxes = new Set(), lifts = new Map(); fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(from)) if (/^-?\d+_-?\d+\.json\.gz$/.test(f)) { const [i, j] = f.split(".")[0].split("_").map(Number), o = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(from, f)))); if (!o.l.length) continue; if (only !== "all" && !(i >= 86 && i < 98 && j >= 9 && j < 34)) continue; boxes.add(Math.floor(i / 2) + "," + Math.floor(j / 2)); for (const l of o.l) { let a = 0, b = 0; const q = l[5], g = []; for (let k = 0; k < q.length; k += 2) { a += q[k]; b += q[k + 1]; g.push([a / 1e5, b / 1e5]); } lifts.set(l[0], g); } }
  const list = [...boxes], all = []; let busy = 0;
  for (let n = 0; n < list.length; n++) {
    const [a, b] = list[n].split(",").map(Number), f = path.join(dir, a + "_" + b + ".json"); 
    for (let i = 0; !fs.existsSync(f); i++) try {
      const r = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(ask([a, b, a + 1, b + 1].join())), headers: { "User-Agent": "MoonbaseSki data", "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(120000) }), x = await r.text();
      if (!r.ok) throw new Error(r.status); const j = JSON.parse(x); if (j.remark) throw new Error(j.remark); fs.writeFileSync(f, x); console.log(n + 1 + "/" + list.length, list[n], j.elements.length); await wait(1500);
    } catch (e) { busy++; await wait(Math.min(60000, 4000 * 1.6 ** Math.min(i, 6))); if (i > 60) throw e; }
    all.push(...JSON.parse(fs.readFileSync(f)).elements);
  }
  const o = collect(all, lifts), z = zlib.gzipSync(JSON.stringify(o), { level: 9 }); fs.writeFileSync(to, z); console.log(o.p.length + " restaurants and huts, pylons of " + Object.keys(o.y).length + " lifts, " + (z.length / 1e6).toFixed(2) + " MB; busy " + busy + " times");
})().catch((e) => { console.error(e.message); process.exit(1); });
