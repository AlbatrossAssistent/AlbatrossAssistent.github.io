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
