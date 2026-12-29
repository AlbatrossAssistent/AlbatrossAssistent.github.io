// Asks QLever (University of Freiburg, qlever.dev) for OpenStreetMap's and Wikidata's data, for tools/ski-places.js and friends.
// One question at a time, and never more than the server's budget (30 s of its work in any minute, 600 s in any hour): it says so itself with 429, and
// when to come back. Answers are kept in a folder, so nothing is asked twice while the tools are being worked on.
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const PRE = `PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX ogc: <http://www.opengis.net/rdf#>
PREFIX osmrel: <https://www.openstreetmap.org/relation/>
PREFIX osmway: <https://www.openstreetmap.org/way/>
PREFIX osm2rdf: <https://osm2rdf.cs.uni-freiburg.de/rdf#>
PREFIX osm2rdfmember: <https://osm2rdf.cs.uni-freiburg.de/rdf/member#>
PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX schema: <http://schema.org/>
PREFIX qlss: <https://qlever.cs.uni-freiburg.de/spatialSearch/>
`;
const sleep = (t) => new Promise((r) => setTimeout(r, t)); const spent = [];
/** the lines of the answer (tab-separated, without the head); dir: where answers are kept; key: this one's name there */
async function ask(query, { dir, key, api = "osm-planet", tries = 8 } = {}) {
  const f = dir && key && path.join(dir, key + ".tsv.gz"); if (f && fs.existsSync(f)) return lines(zlib.gunzipSync(fs.readFileSync(f)));
  for (let i = 0; ; i++) {
    for (;;) { const now = Date.now(); while (spent.length && now - spent[0][0] > 3600000) spent.shift(); const used = (t) => spent.reduce((a, s) => a + (now - s[0] < t ? s[1] : 0), 0); if (used(60000) < 20000 && used(3600000) < 540000 && !(spent.length && now - spent[spent.length - 1][0] < 10000)) break; await sleep(2000); }
    const t = Date.now(), r = await fetch("https://qlever.dev/api/" + api, { method: "POST", body: new URLSearchParams({ query: PRE + query }), headers: { "User-Agent": "ski-map-data", Accept: "text/tab-separated-values" }, signal: AbortSignal.timeout(180000) }).catch((e) => ({ ok: false, status: 0, text: async () => e.message }));
    const b = r.ok ? Buffer.from(await r.arrayBuffer()) : await r.text(); spent.push([Date.now(), Date.now() - t]);
    if (r.ok) { if (f) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, zlib.gzipSync(b)); } console.log(`${key || "asked"}: ${(b.length / 1e6).toFixed(1)} MB in ${((Date.now() - t) / 1000).toFixed(1)} s`); return lines(b); }
    const wait = /retry in (\d+)s/.exec(b), why = (/"exception": "([^"]*)/.exec(b) || [, b.slice(0, 200)])[1];
    if (i >= tries || (!wait && r.status && ![429, 502, 503].includes(r.status))) throw new Error(`${key}: ${r.status} ${why}`);
    await sleep(wait ? (+wait[1] + 2) * 1000 : (r.status === 429 ? 60000 : 5000) * (i + 1));
  }
}
function lines(b) { const out = []; let a = b.indexOf(10) + 1; for (; a > 0 && a < b.length;) { let e = b.indexOf(10, a); if (e < 0) e = b.length; if (e > a) out.push(b.toString("utf8", a, e)); a = e + 1; } return out; }
/** "text"@de, "text"^^<type> or a bare word -> text */
const text = (x) => { const q = /^"([\s\S]*)"(?:@[\w-]+|\^\^.*)?$/.exec(x || ""); return (q ? q[1] : x || "").replace(/\\(["\\nt])/g, (a, c) => (c === "n" || c === "t" ? " " : c)); };
/** a shape in words (WKT) -> its rings or lines: [[[lon, lat]…]…] */
const rings = (w) => (w.match(/[-\d.]+ [-\d.]+(?:, ?[-\d.]+ [-\d.]+)*/g) || []).map((l) => l.split(/, ?/).map((q) => q.split(" ").map(Number)));
/** <…/way/5> -> ["way", 5] */
const ref = (x) => { const m = /(node|way|relation)\/(\d+)/.exec(x || ""); return m ? [m[1], +m[2]] : null; };
module.exports = { ask, text, rings, ref };
