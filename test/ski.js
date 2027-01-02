"use strict";
// Moonbase Ski (android/ski): the day's analysis, the lifts cut out of our data and the packed ground, on a made-up mountain and made-up days.
const fs = require("fs"), test = require("node:test"), assert = require("node:assert"), path = require("path");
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
  const w = An.day(An.parse(s.text), area, height); assert.equal(kinds(w), "lift:Gipfelbahn run rest run", "a stop on the piste is a break"); assert.equal(w.segs[1].no, w.segs[3].no, "and the same run goes on after it"); assert.equal(w.stats.runs, 1); assert.ok(w.stats.time.rest > 150);
  const d = An.day(cut(run.t1 + 10, run.t1 + 230), area, height); assert.equal(kinds(d), "lift:Gipfelbahn run rest run"); close(d.segs[2].dur, 230, 30);
  const m = sim(area, height, full), f = m.truth[3], M = m.text.trim().split("\n"), q = An.parse(M.filter((l) => t(l) <= f.t0 + 60).concat("#p," + (f.t0 + 60), "#r," + f.t1, M.filter((l) => t(l) >= f.t1)).join("\n"));
  const e = An.day(q, area, height); assert.equal(kinds(e), "lift:Gipfelbahn run lift:Gipfelbahn food:Adlerhorst run"); close(e.segs[3].dur, 2700, 90);
});
const deg = (l) => { const P = Area.proj(area.lat0, area.lon0); return l.map(([x, y]) => { const [a, b] = P.ll(x, y); return [b, a]; }); };
test("the day finished by itself after the bus: what came after #e doesn't count", () => {
  const s = sim(area, height, full), L = s.text.trim().split("\n"), at = s.truth[2].t1, all = An.parse(s.text), cut = An.parse(s.text + "\n#e," + at.toFixed(1));
  assert.ok(cut.length < all.length); assert.ok(cut[cut.length - 1].t <= at); assert.equal(cut[0].t, all[0].t);
  assert.equal(kinds(An.day(cut, area, height)), kinds(An.day(An.parse(L.filter((l) => +l.split(",")[0] <= at).join("\n")), area, height)));
});
test("down a road away from the pistes is the bus, not a run", () => {
  const road = [[0, -1500], [-800, -1700], [-1600, -1900], [-2400, -2100]];   // 2.5 km and 180 m down, beside no piste
  const b = sim(area, height, [{ lift: "Gipfelbahn" }, { ski: T }, { ski: road, v: 12 }]), known = Object.assign({}, area, { roads: [road] }), k = kinds(An.day(An.parse(b.text), known, height)); assert.equal(k, "lift:Gipfelbahn run car", k);
  assert.equal(kinds(An.day(An.parse(b.text), area, height)), "lift:Gipfelbahn run", "a map without that road: nobody knows, so it stays skiing");
});
test("a box out of our pieces: lifts, pistes, restaurants and pylons, each once", () => {
  const { pack, cells, rows, add } = require("../tools/ski-data.js"), feat = (props, l) => rows({ properties: Object.assign({ status: "operating" }, props), geometry: { type: "LineString", coordinates: deg(l) } })[0];
  const l1 = feat({ type: "lift", liftType: "gondola", name: "Auf", occupancy: 10, sources: [{ type: "openstreetmap", id: "way/5" }], skiAreas: [{ properties: { name: "Testberg" } }, { properties: { name: "Grossraum" } }] }, [[0, 1000], [0, -1000]]);
  const r1 = feat({ type: "run", uses: ["downhill"], difficulty: "easy", ref: "7", sources: [{ type: "openstreetmap", id: "way/6" }] }, [[0, 1000], [300, 0], [0, -1000]]);
  assert.deepEqual(rows({ properties: { type: "lift", status: "abandoned", liftType: "gondola" }, geometry: {} }), []);
  const all = new Map(); for (const [k, c, make] of [l1, r1]) for (const q of cells(c)) { if (!all.has(q)) all.set(q, { l: [], r: [] }); all.get(q)[k].push(make(pack(c))); }
  // what OpenStreetMap answers: a hut as a building and its restaurant, a pylon of the lift and one of another line
  const { collect } = require("../tools/ski-places.js"), g = (l) => deg(l).map(([lon, lat]) => ({ lat, lon })), node = (id, x, y, tags) => Object.assign({ type: "node", id }, tags ? { tags } : {}, g([[x, y]])[0]);
  const places = collect([{ type: "way", id: 6, tags: { tourism: "alpine_hut", name: "Hütte" }, geometry: g(sq(100, 900, 10)) }, node(7, 101, 905, { amenity: "restaurant", name: "Hütte" }), node(7, 101, 905, { amenity: "restaurant", name: "Hütte" }), node(8, 0, 10), node(9, 300, 10)], new Map([[5, g([[0, 1000], [0, -1000]]).map((p) => [p.lat, p.lon])]]));
  assert.equal(places.p.length, 2); assert.equal(places.y[5].length, 2); add(all, JSON.parse(JSON.stringify(places)));
  const P = Area.proj(area.lat0, area.lon0), [a, b] = P.ll(-500, -1500), [c, d] = P.ll(500, 1500), names = Area.pieceNames(a, b, c, d); for (const k of cells(l1[1])) assert.ok(names.includes(k));
  const list = names.map((n) => all.get(n)).filter(Boolean), got = Area.within(list.concat(list), [a, b, c, d]), pts = (q) => q.map((p) => P.xy(p[0], p[1]));
  assert.equal(got.lifts.length, 1); assert.equal(got.runs.length, 1); assert.equal(got.runs[0].ref, "7"); assert.deepEqual(got.places.map((p) => [p.name, p.kind, p.g.length]), [["Hütte", "restaurant", 5]]);
  const L = Area.lift(got.lifts[0], pts(got.lifts[0].g), pts(got.lifts[0].y), height); assert.ok(height(...L.line[0]) < height(...L.line[1]), "from the bottom up"); close(L.len, 2000, 3); close(L.pylons[0], 1010, 3); assert.equal(L.pylons.length, 1); assert.equal(L.seats, 10); assert.equal(Area.areaName([L]), "Testberg");
  assert.deepEqual(Area.within(list, [a + 1, b, c + 1, d]), { lifts: [], runs: [], places: [], parks: [], sights: [] });
});
test("a day is worked out with the lifts around its track, whichever way they were drawn, with and without the ground", () => {
  const { pack, bundle } = require("../tools/ski-data.js"), c = (l) => pack(deg(l)), far = lift(99, "Weit weg", "gondola", [[9000, 9000], [9000, 11000]]);
  for (const turn of [false, true]) for (const ground of [false, true]) {
    const piece = { l: area.lifts.concat(far).map((l) => [l.id, l.type, l.name, 4, "Testberg", c(turn ? l.line.slice().reverse() : l.line)]), r: area.runs.map((r) => [r.id, r.name, "", r.diff, 0, c(r.line)]), p: area.places.map((p) => [p.id, p.name, p.kind, c(p.poly)]) };
    const s = sim(area, height, full), f = An.parse(s.text), m = Area.lite([piece, piece], f.map((q) => [q.lat, q.lon])), P = Area.proj(m.lat0, m.lon0), O = Area.proj(area.lat0, area.lon0);
    assert.deepEqual(m.lifts.map((l) => l.id).sort(), [1, 2, 3, 4], "not the one far away");
    // the ground is missing where nobody has downloaded it
    const h = (x, y) => { const q = O.xy(...P.ll(x, y)); return q[1] > 1200 ? NaN : height(...q); }, d = An.day(f, m, ground ? h : null);
    assert.equal(kinds(d), "lift:Gipfelbahn run lift:Gipfelbahn food:Adlerhorst run"); assert.deepEqual(d.segs[1].names, ["Talabfahrt"]); close(d.segs[0].rise, 900, 30); close(d.segs[0].queue, 240, 40); assert.equal(d.segs[0].down, false);
  }
  assert.equal(Area.lite([], [[46.9, 11]]), null);
  const z = require("zlib"), w = bundle([["1_2", z.gzipSync("one")], ["areas", z.gzipSync("two")]], "2026-12-20"), n = w.readUInt32BE(0), t = JSON.parse(z.gunzipSync(w.subarray(4, 4 + n))), [f, l] = t.files.areas;
  assert.equal(t.at, "2026-12-20"); assert.equal(String(z.gunzipSync(w.subarray(4 + n + f, 4 + n + f + l))), "two");
  assert.deepEqual(w.subarray(-32), require("crypto").createHash("sha256").update(w.subarray(0, -32)).digest());
});
test("ski areas are found by name, also without accents, by village and in other words", () => {
  const { listed, list } = require("../tools/ski-data.js"), areas = new Map();
  const lift = (id, lat, lon, names, place) => listed(areas, { geometry: { type: "LineString", coordinates: [[lon, lat], [lon + .004, lat], [lon + .008, lat]] }, properties: { type: "lift", liftType: "gondola", status: "operating", sources: [{ type: "openstreetmap", id: "way/" + id }], skiAreas: names.map((name) => ({ properties: { id: name, name } })), places: [{ localized: { en: { country: "France", region: "Savoy", locality: place } } }] } });
  lift(1, 45.3, 6.58, ["Val Thorens", "Les Trois Vallées"], "Les Belleville"); lift(2, 45.4, 6.63, ["Courchevel", "Les Trois Vallées"], "Courchevel"); lift(3, 45.31, 6.58, ["Val Thorens", "Les Trois Vallées"], "Les Belleville"); lift(4, 45.9, 6.9, ["Großer Berg"], "Dorf"); lift(5, 45.3, 7.2, ["Les Trois Vallées"], "Far");
  const l = JSON.parse(JSON.stringify(list(areas))), first = (q) => (Area.search(l, q)[0] || [])[0];
  for (const q of ["Les Trois Vallées", "trois vallees", "3 Valleys", "les 3 vallées"]) assert.equal(first(q), "Les Trois Vallées", q);
  assert.equal(first("grosser berg"), "Großer Berg"); assert.equal(first("dorf"), "Großer Berg"); assert.equal(first("courchevel"), "Courchevel"); assert.deepEqual(Area.search(l, "xyzzy"), []); assert.deepEqual(Area.search(l, " "), []);
  assert.equal(l.find((a) => a[0] === "Les Trois Vallées")[4], 4);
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
test("the packed ground comes back exactly; far from the slopes to within a few metres", () => {
  const G = require(A + "ground.js"), z = 2, M = G.M, h = new Float32Array(M * M), soft = new Float32Array(G.NODES ** 2).fill(1700), near = new Uint8Array(32).fill(255);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) h[j * M + i] = Math.round((1700 + 400 * Math.sin(i / 30) * Math.cos(j / 41) + 6 * Math.sin(i * 1.7)) * 2) / 2;
  const raw = G.encode(z, h, soft, near), t = G.decode(z, raw); let worst = 0; for (let j = 1; j < M - 1; j++) for (let i = 1; i < M - 1; i++) worst = Math.max(worst, Math.abs(t.h[j * M + i] - h[j * M + i])); assert.equal(worst, 0); assert.deepEqual(t.soft, soft);
  close(G.sample(t, .5, .25), h[(64 + 1) * M + 128 + 1], .01); assert.equal(G.shade(t, 47).length, (G.N + 1) ** 2 * 4);
  const rough = G.encode(z, h, soft, new Uint8Array(32)), q = G.decode(z, rough); assert.ok(rough.length < raw.length / 8); worst = 0; for (let j = 1; j < M - 1; j++) for (let i = 1; i < M - 1; i++) worst = Math.max(worst, Math.abs(q.h[j * M + i] - h[j * M + i])); assert.ok(worst < 25, "off by " + worst);
  assert.throws(() => G.decode(z, raw.subarray(0, raw.length - 7)), /damaged/);
});
test("the ground's tiles: fine ones at the slopes, coarse ones for all of the Alps", () => {
  const { plan } = require("../tools/ski-ground.js"); assert.equal(typeof plan, "function");
  const G = require(A + "ground.js"); assert.equal(G.name(2, 939, 147), "2_939_147"); for (const z of [0, 1]) { close(G.LV[z].a / G.LV[z + 1].a, 4, 1e-9); close(G.LV[z].b / G.LV[z + 1].b, 4, 1e-9); }
});
test("restaurants: the answer's lines are read, outlines and points", () => {
  const { element } = require("../tools/ski-places.js"), u = "<https://www.openstreetmap.org/";
  assert.deepEqual(element(u + 'node/12>\t"Alm \\"Sonne\\""@de\t"cafe"\tPOINT(11.5 47.25)'), { type: "node", id: 12, lon: 11.5, lat: 47.25, tags: { name: 'Alm "Sonne"', amenity: "cafe" } });
  const w = element(u + 'relation/7>\t"Hut"\t"alpine_hut"\t"MULTIPOLYGON(((1 2,1 3,2 3,1 2)),((5 6,5 7,6 7,6 6,5 6)))"^^<http://www.opengis.net/ont/geosparql#wktLiteral>');
  assert.equal(w.geometry.length, 5); assert.deepEqual(w.geometry[1], { lat: 7, lon: 5 }); assert.equal(w.tags.tourism, "alpine_hut");
  assert.equal(element(u + 'node/5>\t""\t"pylon"\tPOINT(-106.1 39.6)').tags, undefined); assert.equal(element("?r\t?n"), null);
});
test("all of Europe (europe.png): sea, land and mountains where they are, and the map's colours", () => {
  const fs = require("fs"), G = require(A + "ground.js"), { png } = require("../tools/ski-ground.js"), p = png(fs.readFileSync(A + "europe.png")), E = G.EU;
  assert.deepEqual([p.w, p.h, p.n], [E.w, E.h, 1]); const at = (lat, lon) => p.d[Math.floor((E.north - lat) / E.step) * p.w + Math.floor((lon - E.west) / E.step)];
  for (const [lat, lon] of [[45, -20], [56, 3], [43, 5.4], [35, 18]]) assert.ok(at(lat, lon) < 64, `sea at ${lat} ${lon}`);
  for (const [lat, lon] of [[52.3, 4.9], [48, 2], [62, 25], [40, -4]]) assert.ok(at(lat, lon) >= 64, `land at ${lat} ${lon}`);
  assert.ok(G.land(at(45.9, 6.9)) > 1500, "Mont Blanc"); assert.ok(G.land(at(43.35, 42.44)) > 2500, "Elbrus"); assert.ok(G.land(at(52, 0.1)) < 300);
  // painted: the sea blue and without land, high ground white, low ground green, the coast halfway
  const W = 16, H = 8, v = new Uint8Array(W * H).fill(30); for (let y = 0; y < H; y++) for (let x = 8; x < W; x++) v[y * W + x] = x > 11 ? 230 : 90;
  const C = { lit: [1, 1, 1], dark: [.4, .5, .8], wood: [[.1, .25, .2], [.5, .7, .5]], rock: [[.3, .25, .25], [.7, .6, .6]], sea: [[.7, .8, .95], [.5, .6, .9]] }, d = G.paint(v, W, H, C), px = (x, y) => [...d.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)];
  const sea = px(3, 4), low = px(9, 4), high = px(14, 4); assert.ok(sea[2] > sea[0] && sea[3] === 0); assert.ok(low[1] > low[0] && low[1] > low[2] && low[3] > 128); assert.ok(high[0] > 200 && high[3] === 255);
  assert.ok(px(7, 4)[3] > 0 && px(7, 4)[3] < 128 && px(8, 4)[3] > 128); close(G.treeLine(46, 10), 1940, 1); assert.ok(G.treeLine(80, 0) >= 350);
});
test("too easy a level: harder pistes only where there is no other way, and the least hard of them", () => {
  const R = require(A + "route.js"), h = (x, y) => y;
  const g = R.graph({ lifts: [], runs: [{ name: "Top", diff: "novice", line: [[0, 2000], [0, 1000]] }, { name: "Wall", diff: "advanced", line: [[0, 1000], [0, 0]] }, { name: "Detour", diff: "intermediate", line: [[0, 1000], [700, 500], [0, 0]] }] }, null, h);
  assert.equal(R.find(g, [0, 2000], { x: 0, y: 0 }, 0), null, "no way at green only");
  const r = R.find(g, [0, 2000], { x: 0, y: 0 }, 0, true); assert.deepEqual(r.steps.map((s) => s.name), ["Top", "Detour"], "red rather than black, green as far as it goes");
  const q = R.find(g, [0, 2000], { x: 0, y: 0 }, 3); assert.deepEqual(q.steps.map((s) => s.name), ["Top", "Wall"], "at black the short way");
  const sum = r.steps.reduce((a, s) => a + s.secs, 0); assert.ok(r.secs >= sum - 1 && r.secs < sum + 120, "the time is the real one (with the short walks), not the counted");
  assert.ok(r.steps[0].i0 < r.steps[1].i0 && r.steps[1].i0 < r.line.length); assert.ok(Math.abs(r.line[r.steps[1].i0][1] - 1000) < 60, "the second step begins where the first ends");
});
test("the way on pistes and lifts: downhill only, at the level chosen, the gondola also down", () => {
  const R = require(A + "route.js"), h = (x, y) => y;                             // the mountain rises to the north
  const up = (id, type) => ({ id, name: "Lift " + id, type, line: [[0, 0], [0, 2000]], len: 2000 });
  const o = (type) => ({ lifts: [up(1, type)], runs: [{ name: "Easy", diff: "easy", line: [[0, 2000], [600, 1000], [0, 0]] }, { name: "Steep", diff: "advanced", line: [[0, 0], [40, 2000]] }] });   // the steep one drawn uphill
  const g = R.graph(o("chair_lift"), null, h), top = { x: 0, y: 2000 };
  let r = R.find(g, [0, -30], top, 3); assert.deepEqual(r.steps.map((s) => s.kind + ":" + s.name), ["lift:Lift 1"]); close(r.secs, 60 + 2000 / 4.5, 30);
  r = R.find(g, [0, 2000], { x: 0, y: 0 }, 3); assert.ok(r.steps.some((s) => s.name === "Steep") && r.len < 2200);                      // turned downhill by the heights, and quicker
  r = R.find(g, [0, 2000], { x: 0, y: 0 }, 1); assert.deepEqual(r.steps.map((s) => s.name), ["Easy"]); assert.ok(r.len > 2000);
  assert.equal(R.find(g, [0, 2000], { x: 0, y: 0 }, 0), null, "no green piste, and a chairlift doesn't go down");
  r = R.find(R.graph(o("gondola"), null, h), [0, 2000], { x: 0, y: 0 }, 0); assert.equal(r.steps[0].kind, "lift"); assert.equal(r.steps[0].down, true);
  r = R.find(g, [0, -30], { lift: 1 }, 0); assert.ok(r && r.secs < 60, "to a lift: to its valley station");
  assert.equal(R.find(g, [9000, 9000], top, 3), null, "too far from any piste or lift");
  for (const [d, k] of [["novice", 0], ["easy", 1], ["intermediate", 2], ["advanced", 3], ["freeride", 3], ["", 2]]) assert.equal(R.rank(d), k);
});
test("skis and car: the valleys of an area, how long to and from them, and one step for a piste of many pieces", () => {
  const R = require(A + "route.js"), h = (x, y) => y;
  const o = { lifts: [{ id: 1, name: "Valley gondola", type: "gondola", line: [[0, 0], [0, 2000]], len: 2000 }, { id: 2, name: "Top chair", type: "chair_lift", line: [[500, 1500], [500, 2500]], len: 1000 }],
    runs: [{ name: "Home run", diff: "easy", line: [[0, 2000], [300, 1000], [0, 0]] }, { name: "Home run, Upper", diff: "intermediate", line: [[500, 2500], [0, 2000]] }, { name: "Bowl", diff: "novice", line: [[500, 2500], [500, 1500], [150, 500]] }, { name: "Link", diff: "easy", line: [[0, 2000], [500, 1500]] }] };
  const g = R.graph(o, null, h), v = R.valleys(g);
  assert.deepEqual(v.map((x) => x.name), ["Valley gondola"], "the top chair's bottom has more piste below it, the home run ends at the gondola");
  const to = R.reach(g, [500, 2500], 3), from = R.reach(g, { lift: 2 }, 3, true);
  assert.ok(isFinite(to[v[0].node]) && to[v[0].node] < 600, "skied down from the top"); assert.ok(isFinite(from[v[0].node]), "up from the valley to the chair");
  assert.equal(R.reach(g, [500, 2500], 0)[v[0].node], Infinity, "no green way down");
  const r = R.find(g, [500, 2500], { node: v[0].node }, 3); assert.deepEqual(r.steps.map((s) => s.name), ["Home run, Upper"], "pieces with a name in common are one step"); assert.ok(r.len > 2500);
  assert.equal(r.steps[0].diff, "intermediate");
});
test("the forest in the shading picture: below the tree line and not steep, and the same with or without full detail", () => {
  const G = require(A + "ground.js"), z = 2, M = G.M, W = G.N + 1, soft = new Float32Array(G.NODES ** 2), h = new Float32Array(M * M);
  // a valley side from 1300 m up to 2900 m going east, steeper in the north half, with small bumps only full detail has
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) h[j * M + i] = Math.round((1300 + i * (j < M / 2 ? 45 : 6) + 5 * Math.sin(i * 1.3) * Math.sin(j * 1.7)) * 2) / 2;
  for (let j = 0; j < G.NODES; j++) for (let i = 0; i < G.NODES; i++) soft[j * G.NODES + i] = h[(j * 16 + 1) * M + i * 16 + 1];
  const full = G.shade(G.decode(z, G.encode(z, h, soft, new Uint8Array(32).fill(255))), 47, 10.3), rough = G.shade(G.decode(z, G.encode(z, h, soft, new Uint8Array(32))), 47, 10.3);
  const wood = (d, i, j) => d[(j * W + i) * 4 + 3];
  assert.ok(wood(full, 10, 200) > 200, "low and gentle: forest"); assert.equal(wood(full, 240, 200), 0, "above the tree line"); assert.equal(wood(full, 10, 40), 0, "too steep");
  let worst = 0; for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) worst = Math.max(worst, Math.abs(wood(full, i, j) - wood(rough, i, j))); assert.ok(worst <= 2, "differs by " + worst);
});

test("a ski pass held to the phone is shown in words, and kept passes stay a short list", () => {
  const P = require(A + "pass.js"), locked = { kind: "ISO 15693 card", maker: "NXP", id: "E004015012345678", number: "16141197453123456633", read: 0, locked: 8 };
  const f = Object.fromEntries(P.facts(locked));
  assert.equal(f["Chip number"], "E004 0150 1234 5678"); assert.equal(f["Made by"], "NXP"); assert.equal(f.Readable, "0 blocks, 8 locked");
  assert.match(P.verdict(locked), /locked/); assert.match(P.verdict({ id: "04AB", ndef: ["https://example.com/p/1"] }), /links to a page/);
  assert.deepEqual(P.facts({ error: "went away" }), []); assert.equal(P.verdict({ error: "x" }), "");
  assert.equal(Object.fromEntries(P.facts({ id: "01", sectors: 16, read: 2, locked: 14 })).Readable, "2 sectors, 14 locked");
  let t = P.keep("", locked, "  Ischgl season  ", 100); t = P.keep(t, { id: "04AB", kind: "MIFARE Ultralight / NTAG" }, "", 200); t = P.keep(t, locked, "Ischgl", 300);
  assert.deepEqual(P.list(t).map((x) => [x.id, x.name, x.at]), [["E004015012345678", "Ischgl", 300], ["04AB", "Ski pass", 200]]);
  assert.equal(P.find(t, "04AB").kind, "MIFARE Ultralight / NTAG"); assert.equal(P.list(P.drop(t, "04AB")).length, 1);
  assert.deepEqual(P.list("not json"), []); assert.deepEqual(P.list('{"id":"x"}'), []);
  for (let i = 0; i < 60; i++) t = P.keep(t, { id: "04" + "0".repeat(10) + i, kind: "MIFARE DESFire EV3", number: "1".repeat(17) }, "Pass number " + i + " with a long name", 1e9);
  assert.equal(P.list(t).length, P.MOST); assert.ok(t.length <= 8000, t.length);                // fits the setting
});
test("the main screen: top speed first, then average, runs and length, the last slopes and glucose; the voice speaks like a person", () => {
  const fs = require("fs"), app = fs.readFileSync(A + "app.js", "utf8"), kt = fs.readFileSync(path.join(A, "../java/io/github/albatrossassistent/ski/MainActivity.kt"), "utf8"), html = fs.readFileSync(A + "index.html", "utf8");
  const at = (s) => { const i = app.indexOf(s, app.indexOf("function board(")); assert.ok(i > 0, s); return i; };
  assert.ok(at("${label}") < at('"Average"') && at('"Average"') < at('"Runs"') && at('"Runs"') < at('"Length"'), "the order of the numbers");
  assert.ok(at("lastSlopes(today) :") < at("h += sugarHtml()"), "the runs come before glucose");
  // every file of the page is one the app serves
  const files = /FILES = setOf\(([^)]*)\)/.exec(kt)[1]; for (const [, f] of html.matchAll(/(?:src|href)="([\w.]+)"/g)) assert.ok(files.includes(`"${f}"`), f + " is served");
  const say = new Function("KINDS", "COLOUR", app.slice(app.indexOf("function sayStep("), app.indexOf("/** the plan for the voice")) + "return sayStep;")({ chair_lift: "Chairlift", gondola: "Gondola" }, { easy: "blue", intermediate: "red", freeride: "ski route" });
  assert.equal(say({ kind: "lift", type: "chair_lift", name: "Gratbahn" }, 1), "Take the Gratbahn chairlift."); assert.equal(say({ kind: "lift", type: "gondola", name: "Silvrettabahn", down: true }, 1), "Take the Silvrettabahn down.");
  assert.equal(say({ kind: "run", diff: "intermediate", ref: "12", level: 2 }, 2), "Take slope 12, the red one."); assert.equal(say({ kind: "run", diff: "easy", name: "Talabfahrt", level: 1 }, 1), "Take Talabfahrt, the blue slope.");
  assert.equal(say({ kind: "run", diff: "intermediate", level: 2 }, 1), "Take the red slope. Careful, there's no easier way here."); assert.equal(say({ kind: "walk", len: 84 }, 1), "Walk about 80 metres.");
});
// ---------- cars, buses and trains; several parts of a day; corrections ----------
const Travel = require(A + "travel.js"), tracks = require("./ski-tracks.js"), TR = tracks.read(), tArea = tracks.area(TR.map), of = (n) => TR.tracks.find((t) => t.name === n).text;
test("a drive begins at the stop before it: its first seconds beside the slope give the run no top speed", () => {
  for (let cut = 0; cut < 5; cut++) {                                           // wherever the steps of 5 seconds fall
  const d = An.day(An.parse(of("run to a road, off by car").split("\n").slice(cut).join("\n")), tArea, null), [r, c] = d.segs; assert.equal(d.segs.map((s) => s.type).join(" "), "run car");
  assert.ok(d.stats.max < 14.2 && r.max === d.stats.max, "on skis " + d.stats.max); assert.ok(c.max > 15.5 && c.t0 - r.t1 < 25, "the drive " + c.max); }
});
test("car, bus and train on roads beside slopes never count; a traverse, a flat run and a glacier do", () => {
  assert.equal(TR.tracks.length, 22);
  for (const t of TR.tracks) {
    const f = An.parse(t.text), d = An.day(f, tArea, null), k = d.segs.map((s) => s.type).join(" "), T = d.stats.time;
    if (t.want === "c") { assert.equal(d.stats.runs, 0, t.name + ": " + k); assert.equal(d.stats.max, 0, t.name + ": a car's speed is no top speed"); assert.ok(T.car > .85 * f.length, t.name + " " + T.car); }
    else if (t.want === "s") { assert.equal(k, "run", t.name); assert.ok(T.run > .85 * f.length, t.name); }
    else assert.equal(k, t.want, t.name);
    assert.deepEqual(tracks.judge(tArea, t.text), t.spans, t.name + ": travel.js changed, so change Travel.kt too and run node test/ski-tracks.js");
  }
});
test("while it is recorded, skiing never turns into a vehicle, and a drive is found once and stays one", () => {
  const near = An.near(tArea);
  for (const t of TR.tracks.concat(TR.moved)) {
    const l = An.parse(t.text), day = An.day(l, tArea, null).segs.filter((s) => s.type === "run" || s.type === "lift"), v = Travel.make(near, l.motion); let was = false, on = 0, n = 0;
    for (const f of l) { v.add(f); if (++n % 20) continue; const s = v.spans(), now = s.length > 0 && s[s.length - 1].open; if (now) assert.ok(!day.some((c) => f.t > c.t0 + 60 && f.t < c.t1), t.name + ": a vehicle at " + n); if (now && !was) on++; was = now; }
    assert.ok(on <= 1, t.name + ": changed " + on + " times"); if (t.want === "c") assert.equal(on, 1, t.name);
  }
});
test("where the map has no roads nobody can tell for sure: skiing stays skiing, only what drives far from every slope is a vehicle", () => {
  const old = Object.assign({}, tArea, { roads: null }), k = (t) => An.day(An.parse(t.text), old, null).segs.map((s) => s.type).join(" ");
  for (const t of TR.tracks) if (!/c/.test(t.want)) assert.ok(!k(t).includes("car"), t.name); else if (t.name === "train") assert.equal(k(t), "car");
});
const Mo = require("./ski-motion.js"), bare = Object.assign({}, tArea, { roads: null });
test("the motion sensors (made-up signals) help, and never make a car of skiing or a run of a drive on a known road", () => {
  assert.equal(TR.moved.length, 18); const cars = (d) => d.segs.filter((s) => s.type === "car").reduce((a, s) => a + s.dur, 0);
  for (const t of TR.moved) {
    const n = t.kind + ", " + t.name, d = An.day(An.parse(t.text), tArea, null), k = d.segs.map((s) => s.type).join(" "), b = An.day(An.parse(t.text), bare, null), plain = An.day(An.parse(t.text.replace(/#m.*\n/g, "")), bare, null);
    if (t.want === "c") { assert.equal(d.stats.runs, 0, n); assert.ok(cars(b) >= cars(plain) - 5, n + ": without roads no worse than before"); } else assert.equal(k, t.want === "s" ? "run" : t.want, n);
    if (t.want === "s") assert.equal(b.stats.runs, 1, n + " without roads");
    assert.deepEqual(tracks.judge(tArea, t.text), t.spans, n + ": run node test/ski-tracks.js"); assert.deepEqual(tracks.judge(bare, t.text), t.bare, n);
  }
  const car = TR.moved.find((t) => t.kind === "car"), own = An.parse(car.text + `#k,${1766220000},${1766220000 + 900},s\n`); assert.equal(An.day(own, tArea, null).stats.runs, 1, "what somebody corrected wins");
});
test("each made-up signal is where it belongs: skis lively, seats not", () => {
  const f = tracks.fixes(of("glacier")).slice(0, 200), straight = f.map((q, i) => [q[0], 0, -i * 12, 12]), say = (k, o) => { const w = Mo.windows(Mo.signal(straight, k, Object.assign({ hz: 25 }, o))), m = new Map(w.map((q) => [q[0], q])); let s = 0, c = 0; for (const q of w) { const r = Travel.moved(m, q[0], q[0] + 1); if (r < 0) s++; if (r > 0) c++; } return [s / w.length, c / w.length]; };
  for (const mount of [[0, 0, 0], [70, 25, 130], [180, 0, 40], [90, 90, 0]]) {
    assert.ok(say("ski", { mount })[0] > .9, "ski " + mount); assert.ok(say("walk", { mount })[0] > .7); for (const k of ["car", "bumpy", "bus", "chair", "gondola", "hand", "glide"]) assert.ok(say(k, { mount })[0] < .05, k + " " + mount);
    for (const k of ["car", "gondola"]) assert.ok(say(k, { mount })[1] > .9, k + " " + mount); assert.equal(say("ski", { mount })[1], 0);
  }
});
test("turns: counted left and right as they were, whatever way the phone lies and how often it is read; no number for a poor signal", () => {
  // 15 bends each way, six seconds for both
  let x = 0, y = 0; const f = [], t0 = 1766220000; for (let i = 0; i <= 90; i++) { f.push([t0 + i, x, y, 11]); const a = 50 * Math.PI / 180 * Math.cos((i + .5) / 6 * 2 * Math.PI); x += 11 * Math.sin(a); y -= 11 * Math.cos(a); }
  const D = { t: f.map((q) => q[0]), x: f.map((q) => q[1]), y: f.map((q) => q[2]), v: f.map((q) => q[3]) }, count = (kind, o = {}, gyro) => An.turns(Object.assign({}, D, { motion: new Map(Mo.windows(Mo.signal(f, kind, Object.assign({ hz: 25 }, o)), gyro).map((m) => [m[0], m])) }), 0, 90);
  for (const mount of [[0, 0, 0], [70, 25, 130], [180, 0, 40], [90, 90, 0]]) for (const hz of [25, 50]) { const r = count("ski", { mount, hz }); close(r.left, 15, 1, "left"); close(r.right, 15, 1, "right"); assert.equal(r.n, r.left + r.right); }
  assert.equal(count("hand"), null, "in the hand"); assert.equal(count("ski", {}, false), null, "no gyroscope"); assert.equal(An.turns(D, 0, 90), null, "an old track"); const m = new Map(Mo.windows(Mo.signal(f, "ski", { hz: 25 })).slice(0, 25).map((q) => [q[0], q])); assert.equal(An.turns(Object.assign({}, D, { motion: m }), 0, 90), null, "half of it is missing");
});
test("tracks without the sensors' lines are what they were, and a broken line harms nothing", () => {
  const text = of("glacier"), a = An.day(An.parse(text), tArea, null), b = An.day(An.parse(text.replace("\n", "\n#m,12,\n#m,x,1,2,3,4,5,6\n#m\n")), tArea, null); assert.equal(a.segs[0].turns, null); assert.deepEqual(b.stats, a.stats);
});
test("the day goes on after leaving: each part for itself, and the time, way and height between count for nothing", () => {
  const one = sim(area, height, full), P2 = Area.proj(area.lat0, area.lon0), gap = 5400, two = sim(area, height, [{ lift: "Sonnenlift", v: 2.6 }, { ski: B }], { t0: one.end + gap });
  const a = An.day(An.parse(one.text), area, height), b = An.day(An.parse(two.text), area, height), text = one.text + `#e,${(one.end - 1).toFixed(1)}\n` + two.text, d = An.day(An.parse(text), area, height);
  assert.equal(kinds(d), kinds(a) + " part " + kinds(b)); assert.equal(d.parts.length, 2); assert.equal(d.stats.runs, a.stats.runs + b.stats.runs); assert.equal(d.stats.lifts, a.stats.lifts + b.stats.lifts);
  close(d.stats.far, a.stats.far + b.stats.far, 5); close(d.stats.drop, a.stats.drop + b.stats.drop, 2); close(d.stats.away, gap, 3); close(d.stats.time.run, a.stats.time.run + b.stats.time.run, 2); close(d.stats.time.rest, a.stats.time.rest + b.stats.time.rest, 2);
  assert.deepEqual(d.segs.filter((s) => s.type === "run").map((s) => s.no), [1, 2, 3]);
  // read in pieces while it is recorded, it is the same day
  const L = text.split("\n"); let f = null; for (let i = 0; i < L.length; i += 700) f = An.parse(L.slice(i, i + 700).join("\n"), f); const e = An.day(f, area, height); assert.equal(kinds(e), kinds(d)); close(e.stats.far, d.stats.far, .01);
  // what was written after the end and before the next part (the way to the car) is gone
  const cut = An.parse(one.text + `#e,${one.truth[2].t1.toFixed(1)}\n` + two.text); assert.equal(cut.cuts.length, 1); assert.ok(cut[cut.cuts[0] - 1].t <= one.truth[2].t1); assert.ok(cut[cut.cuts[0]].t >= one.end + gap);
});
test("corrected by hand: a run that was the bus, a car that was skiing, and back", () => {
  const n = "lift, run, bus, lift, run", d = An.day(An.parse(of(n)), tArea, null), r = d.segs.find((s) => s.type === "run"), c = d.segs.find((s) => s.type === "car"), k = (s, w) => `#k,${Math.floor(s.t0 * 10) / 10},${Math.ceil(s.t1 * 10) / 10},${w}\n`;
  const x = An.day(An.parse(of(n) + k(r, "c")), tArea, null); assert.equal(x.stats.runs, 1); const own = x.segs.find((s) => s.own); assert.equal(own.type, "car"); close(own.t0, r.t0, 6);
  const y = An.day(An.parse(of(n) + k(c, "s")), tArea, null); assert.ok(y.stats.time.run > d.stats.time.run + 500); assert.ok(!y.segs.some((s) => s.type === "car" && s.dur > 60));
  const z = An.day(An.parse(of(n) + k(r, "c") + k(r, "s")), tArea, null); assert.equal(z.stats.runs, 2);
});
const sw = require("./ski-ways.js"), WY = sw.read(), wArea = sw.area(WY.map), Ways = require(A + "ways.js");
test("the slopes one after the other: several in a run, crossings, side by side, in pieces, off the slopes, weak GPS", () => {
  assert.equal(WY.ways.length, 17);
  for (const t of WY.ways) {
    const d = An.day(An.parse(t.text), wArea, null); assert.equal(d.slopes.map(sw.label).join(" "), t.want, t.name); assert.equal(d.stats.runs, t.runs, t.name);
    assert.deepEqual(d.slopes.map((q) => [q.no, q.name, q.diff, q.off ? 1 : 0, q.from, q.to]), t.slopes, t.name + ": ways.js changed, so change Ways.kt too and run node test/ski-ways.js");
    for (const q of d.slopes) assert.ok(q.top <= d.stats.max && q.far > 80, t.name);
  }
  const of = (n) => An.day(An.parse(WY.ways.find((t) => t.name === n).text), wArea, null); assert.equal(of("a break of 12 minutes on the way").stats.runs, 2); assert.equal(of("a break of 6 minutes on the way").stats.runs, 1);
  close(of("one slope in three pieces").slopes[0].far, 1700, 90, "its whole length"); assert.equal(of("one slope in three pieces").slopes[0].name, "Lange");
});
test("the slope that is shown while skiing never goes back and forth", () => {
  for (const t of WY.ways) {
    const w = Ways.make(An.look(wArea)), l = []; for (const f of An.parse(t.text)) { w.add(f); w.run(); const n = w.now(); if (n && l[l.length - 1] !== sw.label(n)) l.push(sw.label(n)); }
    assert.ok(l.length <= t.want.split(" ").length + (t.name.includes("lift") ? 2 : 0), t.name + ": " + l.join(" ")); for (const n of l) assert.ok(t.want.split(" ").includes(n) || t.name.includes("lift"), t.name + ": " + l.join(" "));
  }
});
test("slopes by their number and name, and what they are called", () => {
  const s = Ways.slope; assert.ok(Ways.same(s("Adler", "1", "easy"), s("", "1", "easy"))); assert.ok(Ways.same(s("Adler, Gams", "", ""), s("Gams", "4", ""))); assert.ok(!Ways.same(s("Talabfahrt", "5", ""), s("Talabfahrt", "7", ""))); assert.ok(!Ways.same(s("", "", "easy"), s("", "", "novice"))); assert.ok(!Ways.same(s("", "", "easy"), s("Adler", "", "easy")));
  assert.equal(Ways.title(s("30", "30", "easy")), "Slope 30"); assert.equal(s("Mittager 2 - Catino 2, Mittager 2", "", "").name, "Mittager 2 - Catino 2"); assert.equal(Ways.title(s("", "", "easy")), "Slope without a name"); assert.equal(Ways.title({ off: true }), "Off the slopes"); assert.equal(Ways.title({ off: true }, false), "Slope not known");
});
test("Europe: what belongs to it, and its pieces with huts, snow parks, sights and roads", () => {
  for (const [a, b] of [[47, 10.3], [64, -20], [37.1, -3.4], [69, 20], [42.5, 44.5], [38.5, 27]]) assert.ok(Area.europe(a, b), `${a} ${b} is in`);
  for (const [a, b] of [[35.5, 137], [40, -106], [33.5, -5], [36, 51.4], [34, 36], [-45, 168], [55, 60]]) assert.ok(!Area.europe(a, b), `${a} ${b} is out`);
  const { europe, pack } = require("../tools/ski-data.js"), all = new Map([["94_20", { l: [[1, "gondola", "B", 8, "", pack([[10.2, 47.1], [10.21, 47.11]])]], r: [], k: [[9, "Park", 1, pack([[10.2, 47.1], [10.201, 47.1], [10.201, 47.101], [10.2, 47.1]])]] }], ["71_275", { l: [], r: [] }]]);
  const o = europe(all, { p: [[5, "Hut", "hut", pack([[10.2, 47.1]]), { l: "2" }]], y: {}, c: [pack([[10.205, 47.105]]), pack([[10.201, 47.101]])], s: [["n7", "Top", "peak", 47.12, 10.2, 2500, { q: "Q1" }]], t: [[1, pack([[10.1, 47.1], [10.3, 47.12]])]] });
  assert.deepEqual([...o.keys()], ["94_20"]); assert.equal(all.get("94_20").p, undefined, "the old pieces stay as they were"); const g = Area.within([o.get("94_20")], [47, 10, 47.5, 10.5]);
  assert.equal(g.places[0].info.l, "2"); assert.deepEqual(g.parks.map((k) => [k.name, k.area, k.g.length]), [["Park", true, 4]]); assert.equal(g.sights[0].h, 2500); assert.equal(o.get("94_20").t[0][0], 1); assert.equal(Area.within([o.get("94_20")], [47.2, 10, 47.5, 10.5]).sights.length, 0);
});
test("buildings: an L becomes two rectangles, and looks as the map knows it or as in the Alps", () => {
  const H = require(A + "scenery.js"), box = H.parts([[0, 0], [20, 0], [20, 10], [0, 10], [0, 0]]); assert.equal(box.length, 1); close(box[0].l, 10, .1); close(box[0].w, 5, .1);
  const l = H.parts([[0, 0], [30, 0], [30, 10], [10, 10], [10, 25], [0, 25], [0, 0]]), size = l.reduce((a, q) => a + q.l * q.w * 4, 0); assert.ok(l.length >= 2); close(size, 450, 5);
  const c = Math.cos(.5), s = Math.sin(.5), t = H.parts([[0, 0], [20, 0], [20, 10], [0, 10]].map(([x, y]) => [x * c - y * s, x * s + y * c])); assert.equal(t.length, 1); close(((t[0].a % Math.PI) + Math.PI) % Math.PI, .5, .02); assert.deepEqual(H.parts([[0, 0], [1, 1]]), []);
  const known = H.look(0, box[0], { l: "3", rs: "flat", bm: "stone" }, 1), own = H.look(0, box[0], {}, 1); assert.equal(known.rise, 0); assert.ok(known.eh > 9); assert.equal(known.base, 0); assert.ok(own.rise > 1 && own.snow === 1); assert.deepEqual(own, H.look(0, box[0], {}, 1), "always the same");
});
test("steepness in percent: a short steep piece isn't averaged away with fine heights, and the lengths of each part", () => {
  const Slope = require(A + "slope.js"), line = [[0, 1000], [0, 0]], s = [0, 1000], height = (x, y) => (y > 540 ? 2000 + (y - 540) * .2 : y > 500 ? 1972 + (y - 500) * .7 : 1972 - (500 - y) * .3);
  const a = Slope.profile(line, s, height), b = Slope.profile(line, s, height, Slope.FINE), pc = (p) => Math.round(Slope.pct(p.steep.deg)); assert.ok(pc(a) < 50, "over 100 m: " + pc(a)); assert.ok(pc(b) >= 64 && pc(b) <= 70, "over 30 m: " + pc(b)); close(b.steep.at, 480, 15);
  const m = Slope.parts(b); close(m[0], 440, 30); close(m[1], 500, 40); close(m[2], 60, 30); close(m[0] + m[1] + m[2], 1000, 1);
});
test("the ski areas' reports: the nearest snow, the right lift, and nothing that is old or unclear", () => {
  const L = require(A + "live.js"), now = new Date("2027-01-02T12:00:00+01:00"), t = "2027-01-02T09:41:00+01:00", at = [47.06, 11.67];
  const area = (name, lat, o) => ({ name, id: name, country: "at", location: { lat, lon: 11.67 }, status: "open", checked_at: t, snow: { mountain_cm: 180, valley_cm: null, fresh_cm: 5 }, ...o });
  const s = L.snow([area("far", 47.12), area("near", 47.07)], at, now); assert.equal(s.name, "near"); assert.equal(s.top, 180); assert.match(s.when, /^at \d+:41$/);
  assert.equal(L.snow([area("old", 47.07, { checked_at: "2026-12-30T09:41:00+01:00" }), area("none", 47.07, { status: "no_report" }), area("empty", 47.07, { snow: {} }), area("away", 47.5)], at, now), null); assert.equal(L.snow(null, at, now), null);
  const d = (lifts, o) => [{ fetched_at: t, updated_at: null, source: "https://www.intermaps.com/", lifts, ...o }], l = { name: "Gefrorene Wand 3b", type: "chair_lift", len: 845 }, q = { name: "2er Gefrorene Wand 3b", type: "chairlift", status: "closed", map_length_m: 850 };
  const r = L.lift(d([q]), l, now); assert.equal(r.open, false); assert.equal(r.url, "intermaps.com"); assert.equal(L.lift(d([{ ...q, name: "Gefrorene Wand", type: "gondola", status: "open", map_length_m: 2100 }, q]), l, now).open, false);
  for (const bad of [[{ ...q, status: "unknown" }], [{ ...q, type: "gondola" }], [{ ...q, map_length_m: 1400 }], [{ ...q, name: "Kaserer 2" }], [q, { ...q, status: "open" }]]) assert.equal(L.lift(d(bad), l, now), null, JSON.stringify(bad));
  assert.equal(L.lift(d([q], { updated_at: "2026-12-18T17:20:00+01:00" }), l, now), null); assert.equal(L.lift(d([q], { fetched_at: "2026-12-30T09:41:00+01:00" }), l, now), null); assert.equal(L.lift(d(null), l, now), null);
  assert.ok(L.same("Roßkirplbahn", "4SK Rosskirpl")); assert.ok(L.same("Châtelet", "Chatelet.")); assert.equal(L.same("Olperer 1", "Olperer 2"), 0); assert.equal(L.same("", "x"), 0);
});
test("opening hours as the map writes them, usual hours, waiting times and a ride's time", () => {
  const C = require(A + "conditions.js"), d = (s) => new Date(s), h = (t, s) => { const r = C.hours(t, d(s)); return r && r.open.map((x) => x.join("-")).join(); }, fri = "2027-01-01T11:00", sat = "2027-07-17T11:00";
  assert.equal(h("08:30-16:00", fri), "510-960"); assert.equal(h("Mo-Su 09:00-16:00,17:00-21:00", fri), "540-960,1020-1260"); assert.equal(h("PH,Mo-Su 09:00 – 15:45", fri), "540-945"); assert.equal(h("Mo-Th 09:00-16:00; Fr-Su 09:00-18:00", fri), "540-1080");
  const y = "May-Jun 09:00-17:00; Jul 1-Sep 14 09:00-18:00; Dec 25-Apr 30 09:00-16:30"; assert.equal(h(y, fri), "540-990"); assert.equal(h(y, sat), "540-1080"); assert.equal(h(y, "2027-11-02T10:00"), ""); assert.equal(h("Apr-Jun,Sep-Oct: 08:45-17:15; Jul-Aug: 08:15-17:45", sat), "495-1065");
  assert.equal(h("Mo-Su 08:00-16:00; Jan 1 off", fri), ""); assert.equal(h("sunrise-sunset", fri), null); assert.equal(h("Jun 20-Aug 09", fri), null); assert.equal(h("", fri), null);
  assert.deepEqual(C.usual("gondola", d(fri)), [510, 960]); assert.equal(C.usual("gondola", d(sat)), null); assert.ok(C.busy(d("2026-12-28"))); assert.ok(C.busy(d("2027-03-28"))); assert.ok(!C.busy(d("2027-01-20")));
  const six = { type: "chair_lift", seats: 6, len: 1500 }, two = { type: "chair_lift", seats: 2, len: 1500 }, w = (l, s, f) => C.wait(l, f, d(s)); assert.ok(w(six, "2027-02-14T11:00").to > w(six, "2027-01-20T11:00").to); assert.ok(w(two, "2027-02-14T11:00").to > w(six, "2027-02-14T11:00").to); assert.equal(w(six, "2027-01-20T20:00"), null); assert.ok(w({ type: "magic_carpet" }, "2027-01-20T11:00").to <= 1);
  assert.equal(C.ride(six, [0, 360]), 360); assert.equal(C.ride(six, [0, 36]), 0); assert.equal(C.ride(six, null), 0);
  const L = require("../tools/ski-lifts.js"); assert.deepEqual(["7", "7:10", "00:06", "0:12:30", "x"].map(L.seconds), [420, 430, 360, 750, 0]); assert.equal(L.fact(["", "", "", "no", "no"]), null);
  const all = JSON.parse(fs.readFileSync(path.join(A, "lifts.json"))), v = Object.values(all); assert.ok(v.length > 5000); assert.ok(v.filter((x) => x[2] && C.hours(x[2], d(fri))).length > v.filter((x) => x[2]).length * .6);
});
test("the snow estimate: powder, ice after a thaw, soft in the sun, and what changes later", () => {
  const C = require(A + "conditions.js"), make = (f) => { const h = { time: [], temperature_2m: [], snowfall: [], snow_depth: [], rain: [], wind_speed_10m: [], shortwave_radiation: [] }; for (let i = 0; i < 192; i++) { const o = Object.assign({ t: -6, s: 0, r: 0, w: 10, sun: 0 }, f(i, i % 24)); h.time.push("2027-01-" + String(1 + (i / 24 | 0)).padStart(2, "0") + "T" + String(i % 24).padStart(2, "0") + ":00"); h.temperature_2m.push(o.t); h.snowfall.push(o.s); h.snow_depth.push(.4); h.rain.push(o.r); h.wind_speed_10m.push(o.w); h.shortwave_radiation.push(o.sun); } return h; }, now = 178, q = (f, faces = "north") => C.snow(make(f), now, { faces });
  const cold = q(() => ({})); assert.equal(cold.name, "Firm with good grip"); assert.equal(cold.depth, 40); assert.equal(cold.temp, -6); assert.equal(cold.later, null); assert.equal(q((i) => ({ s: i > 168 ? 2 : 0 })).name, "Fresh powder"); assert.equal(q((i) => ({ s: i > 168 ? 2 : 0, w: 60 })).name, "Deep and wind-blown"); assert.equal(q((i) => ({ s: i > 175 ? 2 : 0 })).name, "Fresh snow on top");
  assert.equal(q((i) => ({ t: i > 150 && i < 160 ? 5 : -7 })).name, "Hard, icy in places"); assert.equal(q((i) => ({ t: 2, r: i > 170 ? 1 : 0 })).name, "Wet and heavy"); const spring = (i, hr) => ({ t: hr > 11 && hr < 18 ? 4 : -1, sun: hr > 8 && hr < 17 ? 700 : 0 });
  const s = q(spring, "south"), n = q(spring, "north"); assert.equal(n.name, "Hard"); assert.equal(n.later.at, "12:00"); assert.match(s.name, /Soft/); assert.equal(C.snow(null, 30, {}), null); assert.equal(C.snow(make(() => ({})), -1, {}), null);
});
test("a slope's page: its pieces in one, the side view, the steepness, and where it comes from and leads to", () => {
  const Slope = require(A + "slope.js"), P = Area.proj(47, 11), g = (l) => l.map(([x, y]) => P.ll(x, y)), height = (x, y) => 2000 + (y > 0 ? y * .5 : y * .2);
  const run = (key, name, l, more) => { const q = g(l); return Object.assign({ key, id: key, name, ref: "", diff: "easy", g: q, b: Area.bounds(q) }, more); };
  const a = run(1, "Nord", [[0, 600], [0, 0]]), b = run(2, "Nord", [[0, -500], [0, 0]]), side = run(3, "Quer", [[0, 200], [400, 100]]), next = run(4, "Tal", [[0, -500], [300, -900]], { diff: "intermediate" }), far = run(5, "Nord", [[900, 0], [900, -500]]), out = run(6, "Nord", [[-60, 620], [60, 620], [60, -20], [-60, -20]], { area: true });
  const w = Slope.whole(a, [a, b, side, next, far, out], P, height); assert.deepEqual(w.runs.map((r) => r.key), [1, 2]); close(w.len, 1100, 3); close(w.line[0][1], 600, 1); close(w.line[w.line.length - 1][1], -500, 1);
  const p = Slope.profile(w.line, w.s, height); close(p.drop, 400, 6); close(p.steep.deg, 26.6, .6); assert.ok(p.steep.at < 600); close(Slope.at(p, .25).deg, 26.6, .6); close(Slope.at(p, .85).deg, 11.3, .6); assert.ok(p.up < 1); assert.equal(Slope.profile(w.line, w.s, () => undefined), null, "no heights, no side view");
  const lift = { id: 7, name: "Lift", type: "chair_lift", g: g([[60, -480], [60, 590]]), b: [0, 0, 0, 0], y: [], seats: 4, area: "" }, o = { runs: [a, b, side, next, far, out], lifts: [lift], places: [{ id: 8, name: "Hütte", kind: "restaurant", g: g([[30, 100]]) }], sights: [{ id: "n1", name: "Dorf", kind: "village", lat: P.ll(0, -900)[0], lon: P.ll(0, -900)[1] }] };
  const l = Slope.links(w, o, P, height); assert.deepEqual(l.from.map((q) => q.name), ["Lift"]); assert.deepEqual(l.way.map((q) => [q.name, q.here || ""]), [["Quer", "off"], ["Hütte", ""]]); assert.deepEqual(l.to.map((q) => q.name), ["Lift", "Tal", "Dorf"]);
  assert.equal(Slope.faces(w.line), "south"); assert.equal(Slope.inside(out, o.runs, P).key, 1); assert.equal(Slope.inside(run(9, "Weit", [[5000, 0], [5100, 0], [5100, 100]], { area: true }), o.runs, P), null);
});
test("race tracks are known by their name, the ways to them are not; rock has the colour of its region", () => {
  const at = (name, lat = 47, lon = 11) => Area.race({ name, g: [[lat, lon]] });
  for (const n of ["FIS-Abfahrt", "Rennstrecke", "Stade de slalom", "Weltcupabfahrt", "Puflatsch Race", "Kandahar"]) assert.equal(at(n), n);
  for (const n of ["", "Slalombacken", "Raccordo Coppa del Mondo", "Skiweg zur Weltcupabfahrt", "Stade débutants", "Racines", "Fiss Süd", "Streif", "Terrace"]) assert.equal(at(n), "", n);
  assert.equal(at("Streif", 47.43, 12.37), "Streif"); assert.equal(at("Sochers, Saslong", 46.55, 11.74), "Saslong");
  const G = require(A + "ground.js"), dolo = G.rock(46.52, 11.8), gneiss = G.rock(47.08, 12.7), none = G.rock(52, 5); assert.ok(dolo[0] > 1 && dolo[0] > dolo[2] && dolo[0] - dolo[2] < .09 && dolo[3] > .9, "pale and only a little warm"); assert.ok(gneiss[1] < .9); assert.deepEqual(none, [1, 1, 1, .3]);
  assert.equal((G.ROCK_GLSL.match(/smoothstep/g) || []).length, G.ROCKS.length); for (const f of ["scenery.js", "map3d.js", "app.js", "places.js"]) assert.ok(!/snow cannon/i.test(require("fs").readFileSync(A + f, "utf8")), f + " has no snow cannons");
});
test("forests, water and houses of a tile: written by the tool, read by the page", () => {
  const G = require(A + "ground.js"), { rect, kindOf } = require("../tools/ski-land.js"), raw = new Uint8Array(16384 + 9); for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) raw[(y * 256 + x) >> 2] |= (x < 100 ? 1 : y > 200 ? 2 : 0) << ((x & 3) * 2); raw[16384] = 7;
  const c = G.cover(raw), at = (x, y) => y * 257 + x; assert.equal(c.wood[at(50, 100)], 255); assert.equal(c.wood[at(150, 100)], 0); assert.ok(c.wood[at(100, 100)] > 60 && c.wood[at(100, 100)] < 200, "a soft edge"); assert.equal(c.w[at(200, 240) * 2], 255); assert.equal(c.houses.length, 9);
  const r = rect([[0, 0], [20, 0], [20, 8], [0, 8], [0, 0]]); close(r.l, 20, .1); close(r.w, 8, .1); close(r.x, 10, .1); assert.equal(kindOf({ building: "church" }, 200), 3); assert.equal(kindOf({ building: "yes" }, 90), 0); assert.equal(kindOf({ building: "yes" }, 900), 1);
});
test("places: their pages, and nothing of the map's text gets into the page as code", () => {
  const P = require(A + "places.js"), h = P.facts({ kind: "peak", h: 3312, sight: true, info: { d: "mountain in <b>Austria</b>", q: "Q5", w: "en:Piz Buin" } }); assert.match(h, /3,312 m/); assert.match(h, /&#60;b&#62;/); assert.match(h, /en\.wikipedia\.org\/wiki\/Piz_Buin/); assert.match(h, /Wikidata/);
  assert.doesNotMatch(P.facts({ kind: "hut", info: { w: "javascript:alert(1)", o: "<img src=x>" } }, 2000), /javascript|<img/); assert.equal(P.kind({ kind: "hut" }), "Mountain hut"); assert.ok(P.weight({ kind: "peak", h: 3800, info: { w: "en:x", q: "Q1" } }) > P.weight({ kind: "peak", h: 1900 }));
  const t = P.tour([1, "Round", "#f07800", [[4650000, 1180000, 100, 100]], { a: "Dolomites", km: 40, d: "Around." }]); assert.deepEqual(t.at, [46.5, 11.8]); assert.match(P.facts(t), /40 km/);
});
