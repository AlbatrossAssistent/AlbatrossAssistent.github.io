"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const P = require("../public/party");
const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
test("hints count digits like Mastermind, also repeated ones", () => {
  assert.deepEqual(P.score("1234", "1234"), [4, 0]); assert.deepEqual(P.score("1122", "2211"), [0, 4]); assert.deepEqual(P.score("1234", "1111"), [1, 0]); assert.deepEqual(P.score("0012", "0100"), [1, 2]);
});
test("every code is found from honest hints, in a handful of guesses", () => {
  const rnd = seeded(7); let sum = 0, most = 0; const codes = Array.from({ length: 60 }, () => String(Math.floor(rnd() * 1e4)).padStart(4, "0")).concat("0000", "9999", "1123");
  for (const code of codes) {
    let left = P.allCodes(4), g = P.nextGuess(left, 4, true), n = 1;
    for (; g !== code; n++) { assert.ok(n < 12, code); const [here, near] = P.score(code, g); left = P.fitting(left, [{ guess: g, here, near }]); assert.ok(left.includes(code)); g = P.nextGuess(left, 4, false, rnd); }
    sum += n; most = Math.max(most, n);
  }
  assert.ok(sum / codes.length < 7, "on average " + sum / codes.length); assert.ok(most <= 10);
});
test("hints that contradict each other leave no code", () => assert.equal(P.fitting(P.allCodes(4), [{ guess: "1123", here: 4, near: 0 }, { guess: "1123", here: 0, near: 0 }]).length, 0));
test("the needle stays on its dial and works without camera and microphone", () => {
  const rnd = seeded(3); for (let i = 0; i < 300; i++) for (const o of [{}, { move: 1, voice: 1, wait: 1 }, { move: 0, voice: NaN, wait: null }]) { const v = P.needle(o, rnd); assert.ok(v >= 0 && v <= 1); }
});
test("it says that it's a joke, and it never keeps or sends what it sees", () => {
  const js = fs.readFileSync(path.join(__dirname, "../public/party.js"), "utf8");
  assert.match(js, /Just for fun\. Nobody can see a lie in a face/); assert.match(js, /never tell anyone or anything your phone code/); assert.doesNotMatch(js, /fetch\(|localStorage|MediaRecorder|toDataURL|store\.set/);
});
