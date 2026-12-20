"use strict";
// Moonbase Ski (android/ski): the day's analysis and the area builder, on a made-up mountain and made-up days.
const test = require("node:test"), assert = require("node:assert"), path = require("path");
const A = path.join(__dirname, "../android/ski/src/main/assets/"), Area = require(A + "area.js"), An = require(A + "analyze.js"), sim = require("./ski-sim.js");

const height = (x, y) => 1500 + (y + 1500) * .3;                                  // a slope rising to the north
const lift = (id, name, type, line) => ({ id, name, type, seats: 4, line, len: Area.cum(line).pop(), pylons: [] });
const run = (id, name, diff, line) => ({ id, name, ref: "", diff, line, area: false });
const sq = (x, y, r) => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r], [x - r, y - r]];
const area = { lat0: 46.9, lon0: 11, box: [-3000, -3000, 3000, 3000],
  lifts: [lift(1, "Gipfelbahn", "gondola", [[0, -1500], [0, 1500]]), lift(2, "Sonnenlift", "chair_lift", [[800, -1000], [900, 400]]), lift(3, "Parallellift", "t-bar", [[845, -1000], [945, 400]]), lift(4, "Tunnelbahn", "funicular", [[-900, -1400], [-700, 900]])],
  runs: [run(10, "Talabfahrt", "easy", [[0, 1500], [300, 900], [350, 0], [100, -900], [0, -1500]]), run(11, "Adlerpiste", "advanced", [[900, 400], [1200, -200], [800, -1000]])],
  places: [{ id: 20, name: "Adlerhorst", kind: "restaurant", x: 60, y: 1520, poly: sq(60, 1520, 14), slope: true }, { id: 21, name: "Talstube", kind: "cafe", x: 45, y: -1500, poly: sq(45, -1500, 10), slope: true }] };
const T = area.runs[0].line, B = area.runs[1].line;
const day = (plan, o = {}) => { const s = sim(area, height, plan, o); return { s, d: An.day(An.parse(s.text), o.noMap ? null : area, o.noMap ? null : height) }; };
const close = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m || ""} ${a} should be within ${d} of ${b}`);
const kinds = (d) => d.segs.map((s) => s.type + (s.name ? ":" + s.name : "")).join(" ");
const full = [{ lift: "Gipfelbahn", wait: 240 }, { ski: T, v: 16 }, { lift: "Gipfelbahn", wait: 30 }, { eat: "Adlerhorst", sec: 2700 }, { ski: T, v: 12, pause: 0 }];

test("a day: lifts, queues, runs and the restaurant, with their times", () => {
  for (const seed of [1, 2, 3, 4]) for (const baro of [true, false]) {
    const { s, d } = day(full, { seed, baro });
    assert.equal(kinds(d), "lift:Gipfelbahn run lift:Gipfelbahn food:Adlerhorst run", `seed ${seed} baro ${baro}`);
    const L = d.segs[0], F = d.segs[3];
    close(L.dur, 600, 25, "ride"); close(L.queue, 240, 40, "queue"); close(F.dur, 2700, 120, "meal"); close(L.rise, 900, 30, "rise");
    assert.deepEqual(d.segs[1].names, ["Talabfahrt"]); assert.equal(d.segs[1].diff, "easy");
    close(d.stats.max, 16, 1.2, "top speed"); close(d.stats.drop, 1800, 120, "vertical"); assert.equal(d.stats.runs, 2);
    assert.equal(s.truth.length, 5);
  }
});
test("two lifts side by side: the one that was ridden", () => {
  for (const seed of [1, 2, 3]) { const { d } = day([{ lift: "Sonnenlift", v: 2.6 }, { ski: B }, { lift: "Parallellift", v: 3 }, { ski: B }], { seed }); assert.equal(kinds(d), "lift:Sonnenlift run lift:Parallellift run"); }
});
test("a lift that stops on the way stays one ride", () => {
  const { d } = day([{ lift: "Sonnenlift", v: 2.6, stops: true }, { ski: B }]); assert.equal(kinds(d), "lift:Sonnenlift run");
});
test("a tunnel without reception is still a ride", () => {
  const { d } = day([{ lift: "Tunnelbahn", v: 9, dark: true }, { ski: [[-700, 900], [-400, 0], [-900, -1400]] }]);
  assert.equal(d.segs[0].name, "Tunnelbahn"); close(d.segs[0].dur, 2309 / 9, 30);
});
test("riding the gondola down is a ride, skiing under a lift is a run", () => {
  assert.equal(kinds(day([{ lift: "Gipfelbahn" }, { lift: "Gipfelbahn", down: true }]).d), "lift:Gipfelbahn lift:Gipfelbahn");
  for (const v of [6, 11, 16]) assert.equal(kinds(day([{ lift: "Sonnenlift", v: 2.6 }, { ski: [[900, 400], [800, -1000]], v }]).d), "lift:Sonnenlift run", "at " + v);
});
test("queueing next to a restaurant isn't a visit; sitting in it is", () => {
  const q = day([{ rest: 0 }, { lift: "Gipfelbahn", wait: 500 }, { ski: T }]).d; assert.equal(kinds(q), "lift:Gipfelbahn run"); close(q.segs[0].queue, 500, 40);
  assert.equal(kinds(day([{ lift: "Gipfelbahn" }, { ski: T }, { eat: "Talstube", sec: 1500 }, { lift: "Gipfelbahn", wait: 60 }, { ski: T }]).d), "lift:Gipfelbahn run food:Talstube lift:Gipfelbahn run");
});
test("without a map the rides are still found, unnamed, and the map names them later", () => {
  const { d } = day(full, { noMap: true }); assert.deepEqual(d.segs.map((s) => s.type), ["lift", "run", "lift", "rest", "run"]); assert.equal(d.segs[0].name, "");
});
test("wild GPS readings don't make a top speed; broken lines are skipped", () => {
  const s = sim(area, height, full), L = s.text.trim().split("\n"); const c = L[1200].split(","); c[4] = "48"; L[1200] = c.join(","); L[1300] = L[1300].slice(0, 20);
  const d = An.day(An.parse(L.join("\n")), area, height); assert.ok(d.stats.max < 18, "top " + d.stats.max);
  assert.deepEqual(An.day([], area, height).segs, []); assert.equal(An.now(An.day([], null, null)).type, "wait");
});
test("a break taken with the button counts, however short, and at a restaurant it is that visit", () => {
  const s = sim(area, height, [{ lift: "Gipfelbahn" }, { ski: [[0, 1500], [300, 900], [350, 0]] }, { rest: 240 }, { ski: [[350, 0], [100, -900], [0, -1500]] }]), run = s.truth[1], L = s.text.trim().split("\n"), t = (l) => +l.split(",")[0];
  const cut = (a, b) => An.parse(L.filter((l) => t(l) <= a).concat("#p," + a.toFixed(1), "#r," + b.toFixed(1), L.filter((l) => t(l) >= b)).join("\n"));
  assert.equal(kinds(An.day(An.parse(s.text), area, height)), "lift:Gipfelbahn run", "a short stop is part of the run");
  const d = An.day(cut(run.t1 + 10, run.t1 + 230), area, height); assert.equal(kinds(d), "lift:Gipfelbahn run rest run"); close(d.segs[2].dur, 230, 30);
  const m = sim(area, height, full), f = m.truth[3], M = m.text.trim().split("\n"), q = An.parse(M.filter((l) => t(l) <= f.t0 + 60).concat("#p," + (f.t0 + 60), "#r," + f.t1, M.filter((l) => t(l) >= f.t1)).join("\n"));
  const e = An.day(q, area, height); assert.equal(kinds(e), "lift:Gipfelbahn run lift:Gipfelbahn food:Adlerhorst run"); close(e.segs[3].dur, 2700, 90);
});
test("the map from our own copy: lifts and pistes at once, restaurants afterwards", async () => {
  const { pack, cells, rows } = require("../tools/ski-data.js"), P = Area.proj(46.9, 11), c = (l) => l.map(([x, y]) => { const [a, b] = P.ll(x, y); return [b, a]; });
  const feat = (props, coordinates) => rows({ properties: Object.assign({ status: "operating" }, props), geometry: { type: "LineString", coordinates } })[0];
  const lift1 = feat({ type: "lift", liftType: "gondola", name: "Auf", occupancy: 10, sources: [{ type: "openstreetmap", id: "way/5" }], skiAreas: [{ properties: { name: "Testberg" } }] }, c([[0, 1000], [0, -1000]]));
  const run1 = feat({ type: "run", uses: ["downhill"], difficulty: "easy", ref: "7", sources: [{ type: "openstreetmap", id: "way/6" }] }, c([[0, 1000], [300, 0], [0, -1000]]));
  assert.deepEqual(rows({ properties: { type: "lift", status: "abandoned", liftType: "gondola" }, geometry: {} }), []);
  const piece = { l: [lift1[2](pack(lift1[1]))], r: [run1[2](pack(run1[1]))] }, names = Area.pieceNames(46.9, 11); for (const k of cells(lift1[1])) assert.ok(names.includes(k));
  const flat = async () => { const d = new Uint8Array(256 * 256 * 4); for (let k = 0; k < d.length; k += 4) d[k] = 135; return d; };
  const els = [Object.assign({ type: "node", id: 8, tags: { amenity: "restaurant", name: "Hütte" } }, { lat: 46.9, lon: 11 })], net = { tile: flat, pieces: async () => [piece, piece], osm: async () => ({ elements: els }) };
  const { meta } = await Area.build(46.9, 11, "", net, () => {});
  assert.equal(meta.name, "Testberg"); assert.equal(meta.lifts.length, 1); assert.equal(meta.lifts[0].seats, 10); assert.equal(meta.lifts[0].id, 5); close(meta.lifts[0].len, 2000, 3); assert.equal(meta.runs.length, 1); assert.equal(meta.runs[0].ref, "7"); assert.equal(meta.more, true);
  await Area.more(meta, net); assert.deepEqual(meta.places.map((p) => p.name), ["Hütte"]); assert.equal(meta.more, false);
});
test("without a map the world's file names lifts and pistes, whichever way they were drawn", () => {
  const { pack, bundle } = require("../tools/ski-data.js"), P = Area.proj(area.lat0, area.lon0), c = (l) => pack(l.map(([x, y]) => { const [a, b] = P.ll(x, y); return [b, a]; }));
  for (const turn of [false, true]) {
    const piece = { l: area.lifts.map((l) => [l.id, l.type, l.name, 4, "Testberg", c(turn ? l.line.slice().reverse() : l.line)]), r: area.runs.map((r) => [r.id, r.name, "", r.diff, 0, c(r.line)]) };
    const m = Area.lite([piece, piece], 46.92, 11.01), s = sim(area, height, full), d = An.day(An.parse(s.text), m, null); assert.equal(m.name, "Testberg");
    assert.equal(kinds(d), "lift:Gipfelbahn run lift:Gipfelbahn rest run"); assert.deepEqual(d.segs[1].names, ["Talabfahrt"]); close(d.segs[0].rise, 900, 30); close(d.segs[0].queue, 240, 40); assert.equal(d.segs[0].down, false);
  }
  assert.equal(Area.lite([], 46.9, 11), null);
  const z = require("zlib"), w = bundle([["1_2", z.gzipSync("one")], ["areas", z.gzipSync("two")]], "2026-12-20"), n = w.readUInt32BE(0), t = JSON.parse(z.gunzipSync(w.subarray(4, 4 + n))), [f, l] = t.files.areas;
  assert.equal(t.at, "2026-12-20"); assert.equal(String(z.gunzipSync(w.subarray(4 + n + f, 4 + n + f + l))), "two");
  assert.deepEqual(w.subarray(-32), require("crypto").createHash("sha256").update(w.subarray(0, -32)).digest());
});
test("ski areas are found by name, also without accents, by village and in other words; wide regions take several maps", () => {
  const { listed, list } = require("../tools/ski-data.js"), areas = new Map();
  const lift = (id, lat, lon, names, place) => listed(areas, { geometry: { type: "LineString", coordinates: [[lon, lat], [lon + .004, lat], [lon + .008, lat]] }, properties: { type: "lift", liftType: "gondola", status: "operating", sources: [{ type: "openstreetmap", id: "way/" + id }], skiAreas: names.map((name) => ({ properties: { id: name, name } })), places: [{ localized: { en: { country: "France", region: "Savoy", locality: place } } }] } });
  lift(1, 45.3, 6.58, ["Val Thorens", "Les Trois Vallées"], "Les Belleville"); lift(2, 45.4, 6.63, ["Courchevel", "Les Trois Vallées"], "Courchevel"); lift(3, 45.31, 6.58, ["Val Thorens", "Les Trois Vallées"], "Les Belleville"); lift(4, 45.9, 6.9, ["Großer Berg"], "Dorf"); lift(5, 45.3, 7.2, ["Les Trois Vallées"], "Far");
  const l = JSON.parse(JSON.stringify(list(areas))), first = (q) => (Area.search(l, q)[0] || [])[0];
  for (const q of ["Les Trois Vallées", "trois vallees", "3 Valleys", "les 3 vallées"]) assert.equal(first(q), "Les Trois Vallées", q);
  assert.equal(first("grosser berg"), "Großer Berg"); assert.equal(first("dorf"), "Großer Berg"); assert.equal(first("courchevel"), "Courchevel"); assert.deepEqual(Area.search(l, "xyzzy"), []); assert.deepEqual(Area.search(l, " "), []);
  const r = l.find((a) => a[0] === "Les Trois Vallées"); assert.equal(r[4], 4); assert.equal(Area.parts(r), 2);
  const p = Area.nextPart(r, []); assert.ok(p[1] < 7, "where most lifts are"); assert.equal(Area.nextPart(r, [{ lat0: 45.35, lon0: 6.6, box: [-13000, -13000, 13000, 13000] }])[2], "Far");
});
test("a stuck barometer and positions sent twice with speed 0 change nothing", () => {
  const s = sim(area, height, full), L = []; for (const l of s.text.trim().split("\n")) { const c = l.split(","); c[6] = "0.0"; L.push(c.join(",")); if (+c[4] > 1) { c[0] = (+c[0] + .4).toFixed(1); c[4] = "0.00"; L.push(c.join(",")); } }
  const d = An.day(An.parse(L.join("\n")), area, height); assert.equal(kinds(d), "lift:Gipfelbahn run lift:Gipfelbahn food:Adlerhorst run"); close(d.segs[0].rise, 900, 30); close(d.stats.drop, 1800, 150); close(d.stats.max, 16, 1.2);
  const r = d.segs[1]; let zero = 0; for (let i = r.a + 5; i < r.b - 5; i++) if (d.D.v[i] < 1) zero++; assert.equal(zero, 0);
});
test("now: on the lift, with the time since boarding", () => {
  const s = sim(area, height, [{ lift: "Gipfelbahn", wait: 60 }]), f = An.parse(s.text).slice(0, 60 + 300), n = An.now(An.day(f, area, height));
  assert.equal(n.type, "lift"); assert.equal(n.seg.name, "Gipfelbahn"); close(n.dur, 300, 25);
});
test("the area builder: linked lifts only, drawn from the bottom up, huts once, the ground from tiles", async () => {
  const P = Area.proj(46.9, 11), g = (l) => l.map(([x, y]) => { const [lat, lon] = P.ll(x, y); return { lat, lon }; }), node = (id, x, y, tags) => Object.assign({ type: "node", id, tags }, g([[x, y]])[0]);
  const way = (id, tags, l) => ({ type: "way", id, tags, geometry: g(l) });
  const one = [way(1, { aerialway: "gondola", name: "Auf" }, [[0, 1000], [0, -1000]]), way(2, { aerialway: "chair_lift", name: "Zwei", "aerialway:occupancy": "6" }, [[1500, -900], [1600, 900]]), way(3, { aerialway: "t-bar", name: "Weit weg" }, [[9000, 0], [9000, 800]]), node(4, 300, 0, { place: "village", name: "Dorf" })];
  const two = [way(5, { "piste:type": "downhill", "piste:difficulty": "easy", name: "Blau" }, [[0, 1000], [300, 0], [0, -1000]]), way(6, { tourism: "alpine_hut", name: "Hütte" }, sq(100, 900, 10)), node(7, 101, 905, { amenity: "restaurant", name: "Hütte" }), node(8, 0, 10, { aerialway: "pylon" })];
  // a ground that rises to the north (tile rows)
  const tile = async (z, x, y) => { const d = new Uint8Array(256 * 256 * 4); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const m = 32768 + 2000 + (Math.round(46.9 * 0) + (2 ** z * .3516 * 256 - (y * 256 + j)) * 4), k = (j * 256 + i) * 4; d[k] = m >> 8; d[k + 1] = m & 255; d[k + 2] = (m % 1) * 256; } return d; };
  let asked = 0; const { meta, grid } = await Area.build(46.9, 11, "", { osm: async () => ({ elements: asked++ ? two : one }), tile }, () => {});
  assert.deepEqual(meta.lifts.map((l) => l.name), ["Auf", "Zwei"]); assert.equal(meta.lifts[0].len, 2000); assert.equal(meta.lifts[1].seats, 6);
  const H = Area.sampler(grid), L = meta.lifts[0].line; assert.ok(H(...L[0]) < H(...L[L.length - 1])); assert.deepEqual(meta.lifts[0].pylons.length, 1);
  assert.equal(meta.places.length, 1); assert.ok(meta.places[0].poly && meta.places[0].slope); assert.equal(meta.name, "Dorf"); assert.equal(meta.runs[0].name, "Blau");
  assert.ok(Area.covers(meta, 46.9, 11)); assert.ok(!Area.covers(meta, 47.2, 11));
  await assert.rejects(Area.build(0, 0, "", { osm: async () => ({ elements: [] }), tile }, () => {}), /No ski lifts/);
});
