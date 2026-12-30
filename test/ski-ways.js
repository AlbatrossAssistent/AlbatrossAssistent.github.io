"use strict";
// Made-up tracks for the slopes one after the other (ways.js, Ways.kt): several slopes in one run, a crossing, two side by side, one slope in
// pieces, off the slopes, weak GPS. node test/ski-ways.js writes them with what the page makes of them to test/ski-tracks/ways.json.gz, which
// test/ski.js and WaysTest.kt read: so the page and the recorder show the same slopes.
const fs = require("fs"), path = require("path"), zlib = require("zlib"), A = path.join(__dirname, "../android/ski/src/main/assets/");
const Area = require(A + "area.js"), An = require(A + "analyze.js"), { phone, P } = require("./ski-tracks.js"), FILE = path.join(__dirname, "ski-tracks/ways.json.gz");
const LAT = 46.9, LON = 11.25, H = (y) => 1500 + y * .18, at = (l) => l.map(([x, y]) => [x, y, H(y)]);
const deg = (l) => { const out = []; let a = 0, b = 0; for (const p of l) { const [la, lo] = P.ll(p[0], p[1]), y = Math.round(la * 1e5), x = Math.round(lo * 1e5); out.push(y - a, x - b); a = y; b = x; } return out; };
// [x, y], metres; every slope goes down to the south
const one = [[0, 2000], [80, 1500], [0, 1000]], two = [[0, 1000], [-200, 500], [-150, 0]], three = [[-150, 0], [0, -600], [0, -1000]];
const side = [[-122, 0], [28, -600], [28, -1000]];                               // 28 m beside slope 3
const cross = [[-600, 1700], [600, 1300]], bits = [[[1500, 2000], [1520, 1400]], [[1520, 1400], [1480, 900]], [[1480, 900], [1500, 300]]], field = [[2300, 1000], [2500, 1000], [2500, 400], [2300, 400], [2300, 1000]];
const map = {
  l: [[1, "chair_lift", "Sonnenbahn", 6, "Musterberg", deg([[400, -1000], [300, 2000]])]],
  r: [[1, "Adler", "1", "intermediate", 0, deg(one)], [2, "Gams, 2", "", "easy", 0, deg(two)], [3, "", "3", "advanced", 0, deg(three)], [4, "Parallel", "4", "easy", 0, deg(side)], [5, "Querweg", "5", "novice", 0, deg(cross)],
    [6, "Lange", "6a", "easy", 0, deg(bits[0])], [7, "", "6a", "easy", 0, deg(bits[1])], [8, "Lange", "", "easy", 0, deg(bits[2])], [9, "Übungswiese", "", "novice", 1, deg(field)],
    [10, "Breit", "9", "easy", 1, deg([[2940, 2020], [3060, 2020], [3060, 980], [2940, 980], [2940, 2020]])], [11, "", "10", "advanced", 0, deg([[3000, 2000], [3010, 1500], [3000, 1000]])]], t: [],
};
const v = (n) => (d, L, i) => Math.max(2, Math.min(n, 2 + i, 2 + (L - d) / 6) * (.88 + .12 * Math.sin(i / 14))), up = [[400, -1000, H(-1000)], [300, 2000, H(2000)]], aside = (l, m) => l.map((p) => [p[0] + m, p[1]]);
const ride = (p, q) => { p.stand(up[0], 40); p.go(up, () => 5); p.go([up[1], [q[0], q[1], H(q[1])]], () => 2.4); };
/** want: number or name of each slope, "off" = away from them */
const WAYS = {
  "three slopes in one run": ["1 2 3", (p) => { p.go(at(one), v(13), 7); p.go(at(two), v(13), 7); p.go(at(three), v(13), 7); }],
  "over a crossing slope": ["1", (p) => p.go(at(one), v(9), 9)],
  "stops on the crossing": ["1", (p) => { const l = at([[0, 2000], [80, 1500]]); p.go(l, v(12), 5); p.stand(l[1], 60); p.go(at([[80, 1500], [0, 1000]]), v(12), 5); }],
  "side by side: the left one": ["3", (p) => p.go(at(three), v(12), 6)],
  "side by side: the right one": ["4", (p) => p.go(at(side), v(12), 6)],
  "one slope in three pieces": ["6a", (p) => bits.forEach((b) => p.go(at(b), v(14), 8))],
  "wide turns with weak GPS": ["1 2 3", (p) => { p.set({ gps: 3, holes: true }); p.go(at(one), v(12), 14, 45); p.go(at(two), v(12), 14, 45); p.go(at(three), v(12), 8); }],
  "off the slopes": ["1 off", (p) => { p.go(at(one.slice(0, 2)), v(12), 6); p.go(at([[80, 1500], [-500, 1000], [-700, 0]]), v(12), 6); }],
  "a slope drawn as an area": ["Übungswiese", (p) => p.go(at([[2400, 980], [2390, 420]]), v(8), 30, 40)],
  "the same slope twice, with the lift between": ["1 1", (p) => { p.go(at(one), v(13), 6); p.set({}); ride(p, one[0]); p.go(at(one), v(15), 6); }],
  "from slope 3 to the lift and up": ["3 1", (p) => { p.go(at(three), v(12), 6); p.go([at(three)[2], up[0]], () => 1.3); ride(p, one[0]); p.go(at(one), v(13), 6); }],
  "the recorder was off for an hour": ["1 2", (p) => { const l = at(one); p.go(l, v(12), 6); p.stand(l[2], 3600); p.go(at(two), v(12), 6); }, (t, t0) => t < t0 + 100 || t > t0 + 3690],
  "beside a wide slope at the start": ["10", (p) => p.go(at([[3000, 2000], [3010, 1500], [3000, 1000]]), v(12), 5)],
  "the pressure sensor begins at 0": ["1", (p) => p.go(at(one), v(12), 6), null, (l, i) => (i < 4 ? l.replace(/[^,]*$/, "0") : l)],
  "a lift without reception, then the same slope": ["1 1", (p) => { p.go(at(one), v(13), 6); p.stand([4000, 4000, 0], 300); p.go(at(one), v(13), 6); }, null, (l) => (+l.split(",")[1] > P.ll(0, 3500)[0] ? "" : l)],
  "a break of 12 minutes on the way": ["1 2", (p) => { const l = at(one); p.go(l, v(12), 6); p.stand(l[2], 720); p.go(at(two), v(12), 6); }],
  "a break of 6 minutes on the way": ["1 2", (p) => { const l = at(one); p.go(l, v(12), 6); p.stand(l[2], 360); p.go(at(two), v(12), 6); }],
};
/** the map as the app takes it out of its pieces */
function area(m) { const track = []; for (let i = -5; i <= 5; i++) for (let j = -8; j <= 8; j++) track.push([LAT + i / 100, LON + j / 100]); const a = Area.lite([m], track); a.roads = An.roads([m], a); return a; }
const label = (q) => (q.off ? "off" : q.no || q.name);
const build = () => ({ map, ways: Object.entries(WAYS).map(([name, [want, f, keep, change]], i) => { const p = phone(5 + i * 13, 1766220000); f(p); return { name, want, text: keep ? p.text().split("\n").filter((l) => !l || keep(+l.split(",")[0], 1766220000)).join("\n") : change ? p.text().split("\n").map((l, k) => (l ? change(l, k) : l)).join("\n") : p.text() }; }) });
module.exports = { build, area, label, FILE, read: () => JSON.parse(zlib.gunzipSync(fs.readFileSync(FILE))) };
if (require.main === module) {
  const all = build(), a = area(all.map); for (const t of all.ways) { const d = An.day(An.parse(t.text), a, null); t.slopes = d.slopes.map((q) => [q.no, q.name, q.diff, q.off ? 1 : 0, q.from, q.to]); t.runs = d.stats.runs; console.log(t.name.padEnd(46), t.want.padEnd(8), "|", d.slopes.map((q) => `${label(q)} (${q.diff} ${q.far.toFixed(0)} m, ${(q.top * 3.6).toFixed(0)})`).join(", "), "| runs", d.stats.runs, d.segs.map((s) => s.type).join(" ")); }
  fs.writeFileSync(FILE, zlib.gzipSync(JSON.stringify(all), { level: 9 })); console.log(fs.statSync(FILE).size + " bytes");
}
