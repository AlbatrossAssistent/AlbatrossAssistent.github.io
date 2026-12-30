"use strict";
// Made-up tracks for telling cars, buses and trains from skiing: a small map (slopes, lifts, a valley road, a pass road, a railway) and a
// phone on it, in a car or on skis. node test/ski-tracks.js writes them with what travel.js makes of them to test/ski-tracks/tracks.json.gz,
// which test/ski.js and TravelTest.kt read: so the app's page and its recorder are held to the same answers.
const fs = require("fs"), path = require("path"), zlib = require("zlib"), A = path.join(__dirname, "../android/ski/src/main/assets/");
const Area = require(A + "area.js"), An = require(A + "analyze.js"), Travel = require(A + "travel.js"), Mo = require("./ski-motion.js"), FILE = path.join(__dirname, "ski-tracks/tracks.json.gz");
const LAT = 46.9, LON = 11.25, P = Area.proj(LAT, LON), W = (f, a, b, n) => Array.from({ length: n + 1 }, (_, i) => f(a + (b - a) * i / n));
// [x, y, height], metres
const valley = W((x) => [x, -1640 + 60 * Math.sin(x / 700), 1000 + 12 * Math.sin(x / 900)], -3200, 3200, 90);
const meadow = W((x) => [x, -1612 + 60 * Math.sin(x / 700), 1000 + 12 * Math.sin(x / 900)], -1500, 1500, 45);         // a flat slope 28 m beside the road
const rail = W((x) => [x, -1700 + 60 * Math.sin(x / 700), 996 + 5 * Math.sin(x / 1500)], -3200, 3200, 90);
const down = [[0, 1500, 1900], [260, 900, 1740], [340, 0, 1470], [120, -900, 1170], [0, -1500, 1005]];                   // the way down to the valley
const pass = [], turn = (k) => W((a) => [2400 + (k % 2 ? 1 : -1) * (300 + 30 * Math.sin(a)), 0, 0], 0, Math.PI, 4);      // hairpins, 8 %
{ let h = 1000, was = null; for (let k = 0; k < 9; k++) { const y = -1300 + k * 130, l = k % 2 ? [2100, 2700] : [2700, 2100]; for (const p of [...W((x) => [x, y + 50 * (l[0] === 2700 ? (2700 - x) : (x - 2100)) / 600], l[0], l[1], 10), [l[1] + (l[1] > 2400 ? 25 : -25), y + 90]]) { if (was) h += .08 * Math.hypot(p[0] - was[0], p[1] - was[1]); pass.push([p[0], p[1], h]); was = p; } } }
const besidePass = pass.filter((_, i) => i % 11 === 5).map((p) => [p[0] + 12, p[1], p[2]]).reverse();                     // a slope straight down across the pass road
const flat = W((d) => [-2900 + d * .55, 1500 - d * .6, 1500 - d * .055], 0, 3600, 60), lane = flat.map((p) => [p[0] + 34, p[1] + 26, p[2]]);   // a long flat run, 5.5 %, a road 43 m beside it
const cross = W((x) => [x, 1200 + 40 * Math.sin(x / 300), 1950 - (x + 900) * .03], -900, 900, 30);                       // a traverse
const ice = W((d) => [4200 + 250 * Math.sin(d / 900), 2600 - d, 2900 - d * .15], 0, 2600, 40);                          // a glacier without any slope on the map
const home = [[-6000, 1500, 1560], [-6040, 900, 1420], [-6000, 300, 1290]], exit = [[-6000, 300, 1290], [-5850, 296, 1288], [-4000, 250, 1270]];   // a slope down to a road, that goes on beside it for 150 m
const xy = (l) => l.map((p) => [p[0], p[1]]), deg = (l) => { const out = []; let a = 0, b = 0; for (const p of l) { const [la, lo] = P.ll(p[0], p[1]), y = Math.round(la * 1e5), x = Math.round(lo * 1e5); out.push(y - a, x - b); a = y; b = x; } return out; };
const map = {
  l: [[1, "gondola", "Gipfelbahn", 8, "Musterberg", deg([[0, -1500], [0, 1500]])], [2, "drag_lift", "Talwiese", 1, "Musterberg", deg([[-700, -1560], [-100, -1560]])]],
  r: [[10, "Talabfahrt", "", "easy", 0, deg(down)], [11, "Talwiese", "", "novice", 0, deg(meadow)], [12, "Skiweg", "", "easy", 0, deg(flat)], [13, "Querung", "", "easy", 0, deg(cross)], [14, "Passhang", "", "intermediate", 0, deg(besidePass)], [15, "Zubringer", "", "easy", 0, deg([...home, exit[1]])]],
  t: [[1, deg(valley)], [1, deg(pass)], [1, deg(lane)], [2, deg(rail)], [1, deg(exit)]],
};
function phone(seed, t0) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), g = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7;
  let t = t0, ex = 0, ey = 0, eh = 0, o = {}, gust = 0; const out = [];                       // o: gps, a worse phone; wind, on the barometer; holes
  const put = (x, y, h, v) => { ex = ex * .97 + g() * .8; ey = ey * .97 + g() * .8; eh = eh * .98 + g() * .8; const [a, b] = P.ll(x + ex * (o.gps || 1), y + ey * (o.gps || 1)); if (o.wind) { gust = gust * .8 + g() * .5; const u = v * (1 + .35 * gust); h += o.wind * u * u; } if (!o.holes || rnd() < .6) out.push([t.toFixed(1), a.toFixed(6), b.toFixed(6), (h + 48 + eh).toFixed(1), Math.max(0, v + g() * .2).toFixed(2), (o.gps ? 5 * o.gps : 5).toFixed(1), (h - 25 + g() * .25).toFixed(1)].join(",")); t++; };
  /** goes along a line; speed(d, length, second); wide: metres of turns to each side */
  const go = (line, speed, wide = 0, every = 26) => { const l = line, c = Area.cum(xy(l)), L = c[c.length - 1]; let d = 0, i = 0, was = null;
    while (d < L) { const v = speed(d, L, i++); let k = 1; while (k < c.length - 1 && c[k] < d) k++; const f = (d - c[k - 1]) / (c[k] - c[k - 1] || 1), a = l[k - 1], b = l[k], q = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = Math.sin(d / every) * wide, x = a[0] + (b[0] - a[0]) * f - (b[1] - a[1]) / q * w, y = a[1] + (b[1] - a[1]) * f + (b[0] - a[0]) / q * w;
      put(x, y, a[2] + (b[2] - a[2]) * f, v); const slow = wide ? 1 / Math.hypot(1, wide / every * Math.cos(d / every)) : 1; d += Math.max(.2, v * slow); was = [x, y]; } };
  const stand = (p, n) => { for (let i = 0; i < n; i++) put(p[0], p[1], p[2], 0); };
  return { go, stand, set: (q) => { o = q; }, text: () => out.join("\n") + "\n", now: () => t, hole: (n) => { t += n; } };
}
const car = (v) => (d, L, i) => Math.max(2, Math.min(v * (1 + .12 * Math.sin(i / 23)), 1 + i * 1.6, 2 + Math.sqrt(2 * (L - d))));
const bends = (v) => (d, L, i) => Math.min(car(v)(d, L, i), 5 + (v - 5) * Math.abs(Math.sin(d / 640 * Math.PI)));                // slows for every hairpin
const bus = (v, stop) => (d, L, i) => { const q = d % stop; return Math.max(d > 50 && q < 3 ? .12 : 1.2, Math.min(v, Math.sqrt(1.6 * q + .3), Math.sqrt(2 * Math.max(.4, stop - q)))); };
const ski = (v) => (d, L, i) => Math.max(2, Math.min(v, 2 + i * .8, 2 + (L - d) / 8) * (.85 + .15 * Math.sin(i / 14)));
const rise = [[0, -1500, 1005], [0, 1500, 1900]], back = (l) => l.slice().reverse(), part = (l, a, b) => l.slice(Math.round(a * (l.length - 1)), Math.round(b * (l.length - 1)) + 1);
/** want: "c" = all of it is a vehicle, "s" = all of it is skiing, else what the day is made of */
const TRACKS = {
  "valley road beside a slope": ["c", (p) => p.go(valley, car(15))],
  "valley road, slowly behind a tractor": ["c", (p) => p.go(part(valley, .2, .8), car(9))],
  "pass road down": ["c", (p) => p.go(back(pass), bends(14))],
  "pass road up": ["c", (p) => p.go(pass, bends(13))],
  "ski bus with stops": ["c", (p) => p.go(valley, bus(13, 700))],
  "train": ["c", (p) => p.go(rail, car(24))],
  "slow traverse": ["s", (p) => p.go(cross, ski(5))],
  "long flat run": ["s", (p) => p.go(flat, ski(9), 3)],
  "long flat run, straight and fast": ["s", (p) => p.go(flat, ski(12))],
  "glacier": ["s", (p) => p.go(ice, ski(13), 10)],
  "slope across the pass road": ["s", (p) => p.go(besidePass, ski(13), 7)],
  "flat slope beside the valley road": ["s", (p) => p.go(part(meadow, 0, .5).map((q, i) => [q[0], q[1], 1040 - i * 65 * .05]), ski(7), 4)],
  "run to a road, off by car": ["run car", (p) => { p.go(home, ski(13), 8); p.stand(home[2], 20); p.go(exit, () => 16); }],
  "lift, run, bus, lift, run": ["lift run rest car lift run", (p) => { p.stand(rise[0], 40); p.go(rise, () => 5); p.go(down, ski(15), 8); p.stand(down[4], 60); p.go([down[4], valley[45]], () => 1.3); p.stand(valley[45], 200); p.go(part(valley, .5, 1), bus(13, 800)); p.stand(valley[90], 60); p.go(back(part(valley, .5, 1)), bus(13, 800)); p.stand(valley[45], 30); p.go([valley[45], rise[0]], () => 1.3); p.stand(rise[0], 40); p.go(rise, () => 5); p.go(down, ski(13), 8); }],
};
// what was taken for a car until 1.21: skiing with wind on the barometer, weak GPS, roads close by and breaks. Made up too, not from a real day
const falls = (l, a) => { const c = Area.cum(xy(l)); return l.map((p, i) => [p[0], p[1], 1400 - a * (c[i] - 70 * Math.cos(c[i] / 110))]); }, fast = (v) => (d, L, i) => Math.max(2, Math.min(v * (1 + .3 * Math.sin(i / 15)), 3 + i, 3 + (L - d) / 6)), aside = (l, m) => l.map((p) => [p[0], p[1] + m, p[2]]);
Object.assign(TRACKS, {
  "long fast flat run in the wind": ["s", (p) => { p.set({ wind: .05 }); p.go(aside(falls(flat, .035), -42), fast(16)); }],
  "flat run beside the road, with breaks": ["s", (p) => { const l = aside(falls(meadow, .035), -10); p.set({ wind: .05, gps: 1.6 }); for (let i = 0; i < 3; i++) { p.go(part(l, i / 3, (i + 1) / 3), fast(13)); p.stand(l[(i + 1) * 15], 30); } }],
  "flat way home with small climbs, in the wind": ["s", (p) => { const l = aside(falls(flat, .02), -50); p.set({ wind: .05 }); for (let i = 0; i < 4; i++) { p.go(part(l, i / 4, (i + 1) / 4), fast(9)); p.stand(l[(i + 1) * 15], 20); } }],
  "slope across the pass road, breaks at the road": ["s", (p) => { p.set({ wind: .04 }); for (let i = 0; i < 4; i++) { const l = part(besidePass, i / 4, (i + 1) / 4); p.go(l, fast(14), 2); p.stand(l[l.length - 1], 25); } }],
  "weak GPS in the woods": ["s", (p) => { p.set({ gps: 5, holes: true, wind: .03 }); p.go(aside(falls(down, .05), 0).map((q) => [q[0] + 45, q[1], q[2]]), fast(12), 5); }],
  "a long break, then on beside a road": ["run rest run", (p) => { const l = aside(falls(flat, .035), -42); p.set({ wind: .05 }); p.go(part(l, 0, .4), fast(15)); p.stand(l[24], 480); p.go(part(l, .4, 1), fast(15)); }],
  "gondola with weak GPS, then a run": ["lift run", (p) => { p.stand(rise[0], 30); p.set({ gps: 3, holes: true }); p.go(rise, () => 6); p.set({ wind: .04 }); p.stand(rise[1], 40); p.go(falls(down, .06).map((q) => [q[0] + 45, q[1], q[2] + 500]), fast(17), 2); }],
  "the last run, then home by car": ["run rest car", (p) => { p.set({ wind: .04 }); p.go(down, ski(15), 4); p.set({}); p.stand(down[4], 60); p.go([down[4], valley[45]], () => 1.3); p.stand(valley[45], 240); p.go(part(valley, .5, 1), car(17)); }],
});
/** the same tracks with the motion sensors (made up, test/ski-motion.js) in the pocket: [kind of signal, track, does the phone have a gyroscope] */
const MOVED = [["car", "valley road beside a slope"], ["bumpy", "valley road beside a slope"], ["car", "pass road down"], ["bumpy", "pass road down"], ["hand", "ski bus with stops"], ["bus", "ski bus with stops"], ["ski", "glacier"], ["ski", "slope across the pass road"], ["glide", "long flat run, straight and fast"], ["glide", "slow traverse"], ["ski", "flat slope beside the valley road"], ["hand", "glacier"], ["ski", "glacier", false],
  ["hand", "long fast flat run in the wind"], ["car", "long fast flat run in the wind"], ["hand", "flat run beside the road, with breaks"], ["bumpy", "a long break, then on beside a road"]];   // loose in a jacket; a signal as smooth as a seat
/** a track's positions, as signal() wants them */
const fixes = (text) => An.parse(text).map((f) => [f.t, ...P.xy(f.lat, f.lon), f.v]);
const tracksOf = () => Object.fromEntries(Object.entries(TRACKS).map(([name, [, f]], i) => { const p = phone(11 + i * 7, 1766220000); f(p); return [name, p.text()]; }));
/** the whole day with lifts and a bus, each stretch with its own signal */
function dayMotion(text) {
  const l = text.trim().split("\n"), kind = { lift: "chair", run: "ski", car: "bus", rest: "hand", walk: "walk" }, segs = An.day(An.parse(text), area(map), null).segs, w = []; let from = 0;
  const f = fixes(text), of = (t) => (segs.find((s) => t >= s.t0 && t <= s.t1) || { type: "walk" }).type;
  for (let i = 1; i <= f.length; i++) if (i === f.length || of(f[i][0]) !== of(f[from][0])) { if (i - from > 6) w.push(...Mo.windows(Mo.signal(f.slice(from, i), kind[of(f[from][0])] || "hand", { hz: 25 }))); from = i; }
  return l.join("\n") + "\n" + w.map(Mo.line).join("");
}
/** 20 seconds of readings of every kind, for Motion.kt, and what ski-motion.js makes of them */
function clips() {
  const f = fixes(tracksOf()["glacier"]).slice(60, 81);
  return Object.keys(Mo.KINDS).map((kind, i) => { const sig = Mo.signal(f, kind, { hz: 25, seed: 3 + i, mount: [20 + i * 37, i * 53, i * 71] }).map((e) => [Math.round((e[0] - f[0][0]) * 1000), e[1], ...e.slice(2).map((q) => Math.round(q * 10000) / 10000)]); return { kind, from: f[0][0], sig: sig.map((e) => e.join(",")).join("\n"), want: Mo.windows(sig.map((e) => [f[0][0] + e[0] / 1000, ...e.slice(1)])) }; });
}
/** the lines of the sensors put between the positions, as the recorder writes them: some seconds late */
function withMotion(text, kind, gyro = true, o) {
  const w = Mo.windows(Mo.signal(fixes(text), kind, Object.assign({ hz: 25 }, o)), gyro).map((m) => [m[0] + 7, Mo.line(m)]), out = [];
  for (const l of text.trim().split("\n")) { while (w.length && w[0][0] < +l.split(",")[0]) out.push(w.shift()[1]); out.push(l + "\n"); } return out.concat(w.map((q) => q[1])).join("");
}
function build() {
  const T = tracksOf();
  return { map, tracks: Object.entries(TRACKS).map(([name, [want]]) => ({ name, want, text: T[name] })), moved: MOVED.map(([kind, name, gyro = true]) => ({ name, kind, gyro, want: TRACKS[name][0], text: withMotion(T[name], kind, gyro) })).concat({ name: "lift, run, bus, lift, run", kind: "day", gyro: true, want: "lift run rest car lift run", text: dayMotion(T["lift, run, bus, lift, run"]) }), clips: clips() };
}
/** what travel.js says: [[from, to, sure]...] */
function judge(area, text) { const l = An.parse(text), t = Travel.make(An.near(area), l.motion); for (const f of l) t.add(f); return t.spans().map((s) => [Math.round(s.a), Math.round(s.b), s.sure ? 1 : 0]); }
/** the map as the app takes it out of its pieces */
function area(m) { const track = [[LAT, LON]]; for (let i = -5; i <= 5; i++) for (let j = -8; j <= 8; j++) track.push([LAT + i / 100, LON + j / 100]); const a = Area.lite([m], track); a.roads = An.roads([m], a); return a; }
module.exports = { withMotion, fixes, build, judge, area, phone, P, car, bus, ski, bends, FILE, read: () => JSON.parse(zlib.gunzipSync(fs.readFileSync(FILE))) };
if (require.main === module) { const all = build(), a = area(all.map); for (const t of all.tracks) { t.spans = judge(a, t.text); const f = An.parse(t.text), d = An.day(f, a, null); t.day = { runs: d.stats.runs, lifts: d.stats.lifts, top: Math.round(d.stats.max * 10) / 10, far: Math.round(d.segs.filter((q) => q.type === "run").reduce((a, q) => a + (q.skiFar || 0), 0)) }; console.log(t.name.padEnd(38), t.want.length < 2 ? t.want : "", f.length + " s", JSON.stringify(t.spans.map((s) => [s[0] - 1766220000, s[1] - 1766220000, s[2]])), d.segs.map((s) => s.type + (s.sure === false ? "?" : "")).join(" "), "runs", d.stats.runs, "top", (d.stats.max * 3.6).toFixed(0)); } const bare = Object.assign({}, a, { roads: null });
  for (const t of all.moved) { t.spans = judge(a, t.text); t.bare = judge(bare, t.text); const say = (m) => An.day(An.parse(t.text), m, null).segs.map((s) => s.type + (s.sure === false ? "?" : "") + (s.turns ? " " + s.turns.left + "+" + s.turns.right : "")).join(" "), was = An.day(An.parse(t.text.replace(/#m.*\n/g, "")), bare, null).segs.map((s) => s.type + (s.sure === false ? "?" : "")).join(" "); console.log((t.kind + (t.gyro ? "" : " (no gyroscope)")).padEnd(20), t.name.padEnd(36), t.want, "| roads:", say(a), "| no roads:", say(bare), "| no roads, no sensors:", was); }
  for (const c of all.clips) { const m = (i) => c.want.reduce((p, q) => p + q[i], 0) / c.want.length; console.log(c.kind.padEnd(10), "rough", m(1).toFixed(2), "tilt", m(2).toFixed(0), c.want.length); } fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, zlib.gzipSync(JSON.stringify(all), { level: 9 })); console.log(fs.statSync(FILE).size + " bytes"); }
