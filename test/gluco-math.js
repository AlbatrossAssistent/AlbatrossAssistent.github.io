const { test } = require("node:test");
const assert = require("node:assert/strict");
const M = require("../android/gluco/src/main/assets/glumath.js");
const T = Date.UTC(2026, 11, 28, 12), min = 60000, h = 60 * min;
const l = (vs, every = 5) => vs.map((v, i) => [T + i * every * min, v]);

test("the arrow is calm with a jumpy reading and still shows a real fall", () => {
  assert.ok(Math.abs(M.slope(l([120, 121, 119, 131]))) < 1);
  assert.equal(M.slope(l([145, 130, 115, 100])), -3);
  assert.equal(M.angle(-3), -90); assert.equal(M.angle(-9), -90); assert.equal(M.angle(1.5), 45); assert.equal(M.angle(0), 0); assert.equal(M.angle(null), null);
  assert.equal(M.slope(l([100])), null); assert.equal(M.slope(l([100, 160], 40)), null);
});
test("change over a stretch needs a reading from then", () => {
  assert.equal(M.change(l([100, 105, 110, 125]), 15 * min), 25);
  assert.equal(M.change(l([100, 125]), 60 * min), null);
});
test("time in range counts time, not readings", () => {
  // an hour at 60 with a reading a minute, then three hours at 120 with one every 15 minutes
  const rs = [...Array(60)].map((_, i) => [T + i * min, 60]).concat([...Array(12)].map((_, i) => [T + h + i * 15 * min, 120]));
  const s = M.stats(rs, T, T + 4 * h);
  assert.ok(Math.abs(s.low - 25) < 0.01 && Math.abs(s.range - 75) < 0.01 && s.high === 0);
  assert.ok(Math.abs(s.average - 105) < 0.01); assert.equal(Math.round(s.covered * 100), 100);
  assert.equal(M.stats([], T, T + h), null);
  assert.equal(Math.round(M.stats(l([100, 100]), T, T + 4 * h).covered * 100), 8);        // a gap doesn't count as known
});
test("70 and 180 themselves are in range", () => assert.equal(M.stats(l([70, 180]), T, T + 10 * min).range, 100));
test("reservoir and insulin a day", () => {
  assert.equal(M.reservoirEmpty(60, T, 40), T + 36 * h);
  assert.equal(M.reservoirEmpty(60, T, 0), null);
  assert.deepEqual(M.perDay(40, 10, T, T - 12 * h), { units: 40, from: "yesterday" });
  assert.deepEqual(M.perDay(0, 20, T, T - 12 * h), { units: 40, from: "today" });
  assert.equal(M.perDay(null, 3, T, T - 2 * h), null);
});
test("basal only when nearly all of the time is known, planned rates not counted", () => {
  const g = [{ start: T, end: T + 2 * h, rate: 0.5 }, { start: T + 2 * h, end: T + 4 * h, rate: 1 }, { start: T + 4 * h, end: T + 8 * h, rate: 1, planned: true }];
  assert.equal(M.basalUnits(g, T, T + 4 * h), 3); assert.equal(M.basalUnits(g, T, T + 8 * h), null); assert.equal(M.basalUnits([], T, T + h), null);
});
test("the average as a lab value, and the last low", () => {
  assert.ok(Math.abs(M.gmi(154) - 6.99) < 0.01);
  assert.equal(M.lastUnder(l([90, 65, 80]), 70), T + 5 * min); assert.equal(M.lastUnder(l([90]), 70), null);
});
