// Known ski tours for Moonbase Ski's map, from OpenStreetMap's route relations (ODbL): asks QLever (tools/ski-osm.js) for their lines and
// puts them as `u` into the file tools/ski-places.js made. Run by hand after it:  node tools/ski-tours.js <folder for the answers> <europe-places.json.gz>
//   u: [[relation's id, name, colour, [lines], {d: what it is, a: where, km: length with lifts}]]
// Only tours whose whole way is in OpenStreetMap: nothing is guessed. The short descriptions are our own.
const fs = require("fs"), zlib = require("zlib"), { pack } = require("./ski-data.js"), { ask, text, rings, ref } = require("./ski-osm.js"), { thin } = require("./ski-places.js"), Area = require("../android/ski/src/main/assets/area.js");
const TOURS = [
  [1819421, "Sellaronda, orange", "#f07800", "Dolomites", "Around the Sella massif clockwise, over four passes. Orange signs show the way."],
  [1819422, "Sellaronda, green", "#1f9d55", "Dolomites", "Around the Sella massif anticlockwise, over four passes. Green signs show the way."],
  [12500516, "Grande Guerra, clockwise", "#8a5a2b", "Dolomites", "A whole day around the Col di Lana past places of the First World War. One stretch goes by bus."],
  [12499658, "Grande Guerra, anticlockwise", "#a8783c", "Dolomites", "A whole day around the Col di Lana past places of the First World War. One stretch goes by bus."],
  [11660833, "Super8", "#7a3fc4", "Dolomites", "A round in the shape of an eight in the east of the Sellaronda."],
  [13391779, "Tauernrunde, green", "#1f9d55", "Obertauern", "Around Obertauern anticlockwise. Green signs show the way."],
  [13392430, "Tauernrunde, red", "#e0202a", "Obertauern", "Around Obertauern clockwise. Red signs show the way."],
  [12870777, "Streif", "#e0202a", "Kitzbühel", "The downhill race course on the Hahnenkamm."],
  [18769879, "Ski safari Tschiertschen, Lenzerheide, Arosa", "#0b66d0", "Graubünden", "From Tschiertschen over to Lenzerheide and Arosa."],
];
/** a relation's shape -> its lines, without the points it also has: [[lon, lat]…] */
const lines = (g) => rings(g).filter((l) => l.length > 1).map((l) => thin(l, 4));
const long = (ls) => ls.reduce((s, l) => { const P = Area.proj(l[0][1], l[0][0]); return s + Area.cum(l.map((p) => P.xy(p[1], p[0]))).pop(); }, 0);
module.exports = { TOURS, lines, long };
if (require.main === module) (async () => {
  const [, , dir, file] = process.argv, got = new Map(); for (const r of await ask(`SELECT ?r ?g WHERE { VALUES ?r { ${TOURS.map((t) => "osmrel:" + t[0]).join(" ")} } ?r geo:hasGeometry/geo:asWKT ?g }`, { dir, key: "tours" })) { const [id, g] = r.split("\t"); got.set(ref(id)[1], lines(text(g))); }
  const o = JSON.parse(zlib.gunzipSync(fs.readFileSync(file))); o.u = TOURS.filter((t) => (got.get(t[0]) || []).length).map(([id, name, c, a, d]) => { const l = got.get(id); return [id, name, c, l.map(pack), { d, a, km: Math.round(long(l) / 100) / 10 }]; });
  if (o.u.length < TOURS.length) console.log("not found any more: " + TOURS.filter((t) => !got.has(t[0])).map((t) => t[1]).join(", "));
  fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(o), { level: 9 })); console.log(o.u.map((t) => `${t[1]}: ${t[4].km} km, ${t[3].length} lines`).join("\n"));
})().catch((e) => { console.error(e); process.exit(1); });
