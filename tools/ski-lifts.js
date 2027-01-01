// What OpenStreetMap (ODbL) knows of Europe's ski lifts besides their line: people an hour, the ride's time, opening hours, a weather cover and
// heated seats. Asked from QLever (tools/ski-osm.js) and shipped with Moonbase Ski; run by hand now and then:
//   node tools/ski-lifts.js <folder for the answers>      -> android/ski/src/main/assets/lifts.json
// {way's number: [people an hour or 0, seconds or 0, opening hours or "", 1 cover + 2 heated]}   read by conditions.js
const fs = require("fs"), path = require("path"), { ask, text, rings, ref } = require("./ski-osm.js"), Area = require("../android/ski/src/main/assets/area.js");
const KEYS = ["aerialway:capacity", "aerialway:duration", "opening_hours", "aerialway:bubble", "aerialway:heating"];
/** minutes ("7", "7.5"), minutes:seconds ("7:10") or hours:minutes ("00:06", else a lift of six seconds) or h:mm:ss -> seconds, 0: not a time */
function seconds(s) {
  const t = String(s).trim().replace(",", "."); if (/^\d{1,2}(\.\d+)?$/.test(t)) return Math.round(+t * 60); const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t); if (!m) return 0;
  const n = m[3] != null ? m[1] * 3600 + m[2] * 60 + +m[3] : m[1] * 60 + +m[2]; return m[3] == null && +m[1] === 0 ? m[2] * 60 : n;
}
function fact(x) {
  const cap = /^\d{2,5}$/.test(x[0]) && +x[0] <= 12000 ? +x[0] : 0, s = seconds(x[1]), on = (v) => /^(yes|true)$/i.test(v) ? 1 : 0, r = [cap, s > 3600 ? 0 : s, x[2].length <= 120 ? x[2] : "", on(x[3]) + 2 * on(x[4])];
  return r.some(Boolean) ? r : null;
}
module.exports = { seconds, fact };
if (require.main === module) (async () => {
  const rows = await ask(`SELECT ?r ?g ${KEYS.map((_, i) => "?x" + i).join(" ")} WHERE { ?r osmkey:aerialway ?t . FILTER(?t != "pylon" && ?t != "station" && ?t != "zip_line" && ?t != "goods") ?r geo:hasGeometry/geo:asWKT ?g . ${KEYS.map((k, i) => `OPTIONAL { ?r <https://www.openstreetmap.org/wiki/Key:${k}> ?x${i} }`).join(" ")} }`, { dir: process.argv[2], key: "lifts" }), out = {};
  for (const l of rows) { const [r, g, ...x] = l.split("\t"), m = ref(r), q = m && /^w/.test(m[0]) && rings(text(g || ""))[0]; if (!q || !q.length || !Area.europe(q[0][1], q[0][0])) continue; const f = fact(KEYS.map((_, i) => text(x[i] || "").trim())); if (f) out[m[1]] = f; }
  const n = Object.keys(out).length; if (n < 3000) throw new Error("too few lifts: " + n); const f = path.join(__dirname, "../android/ski/src/main/assets/lifts.json"); fs.writeFileSync(f, JSON.stringify(out)); console.log(n + " lifts, " + Math.round(fs.statSync(f).size / 1024) + " KB");
})();
