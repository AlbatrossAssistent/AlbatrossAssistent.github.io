"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const M = require("../public/motion");
const read = (f) => fs.readFileSync(path.join(__dirname, "../public", f), "utf8"), seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
// three made-up movements, each done at any speed, place and size, with some shaking and a still moment before and after
const WAY = { round: (u) => [Math.cos(u * 6.28), Math.sin(u * 6.28)], zigzag: (u) => [u * 2, Math.abs((u * 3) % 1 - .5) * 2], line: (u) => [u * 2, u * .4] };
const doIt = (name, rnd, { secs = .8 + rnd(), size = .1 + rnd() * .2, x = rnd(), y = rnd(), still = .3 } = {}) => {
  const f = []; for (let t = 0; t < secs + still * 2; t += 1 / 30) { const p = WAY[name](Math.max(0, Math.min(1, (t - still) / secs))); f.push([t, [x + p[0] * size + (rnd() - .5) * .004, y + p[1] * size + (rnd() - .5) * .004]]); } return f;
};
test("movements it was taught are recognised at another speed, size and place", () => {
  const rnd = seeded(5), taught = Object.keys(WAY).flatMap((word) => [1, 2, 3].map(() => ({ word, shape: M.shape(doIt(word, rnd), { pen: true }) }))); let ok = 0, n = 0;
  for (const word of Object.keys(WAY)) for (let i = 0; i < 20; i++) { const g = M.guess(taught, M.shape(doIt(word, rnd), { pen: true })); n++; ok += g[0].word === word; assert.ok(Math.abs(g.reduce((s, x) => s + x.sure, 0) - 1) < 1e-9); assert.ok(g[0].sure >= g[1].sure); }
  assert.ok(ok / n > .9, `${ok} of ${n}`);
});
test("too little to go by gives nothing instead of a made-up guess", () => {
  const rnd = seeded(2), s = M.shape(doIt("line", rnd)); assert.equal(M.shape([]), null); assert.equal(M.shape(null), null); assert.equal(M.shape([[0, [1, 1]], [.1, [1, 2]]]), null); assert.equal(M.shape(Array(20).fill([0, [NaN, 1]])), null);
  assert.equal(M.guess([{ word: "one", shape: s }], s), null); assert.equal(M.guess([], s), null); assert.equal(M.mouth({}), null); assert.equal(M.pen({ landmarks: [] }), null);
  const calm = M.shape(Array.from({ length: 20 }, (_, i) => [i / 30, [.5, .5]]), { pen: true }); assert.ok(!calm || calm.at.flat().every(Number.isFinite));
});
test("words only, never numbers or codes, and nothing it sees is kept or sent", () => {
  const rule = new RegExp(read("party.js").match(/if \(!\/(.+?)\/u\.test\(w\)\)/)[1], "u"); for (const w of ["moon", "größer", "ice cream", "l'été"]) assert.ok(rule.test(w), w); for (const w of ["1234", "pin 12", "a1", " ", "#"]) assert.ok(!rule.test(w), w);
  assert.doesNotMatch(read("motion.js"), /fetch\(|localStorage|MediaRecorder|toDataURL|XMLHttp|WebSocket|sendBeacon/);
});
