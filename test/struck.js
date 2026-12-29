"use strict";
// Button sounds: every name in every kind is short, never too loud, without a click at the end, and different each time.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path"), Struck = require("../public/struck.js");
test("button sounds: short, level, clean at the end, never twice the same", () => {
  for (const rate of [44100, 48000]) for (const kind of [...Struck.kinds, "unknown"]) for (const name of Struck.names) {
    const d = Struck.render(name, rate, kind), top = d.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
    assert.ok(d.length / rate < .6, `${kind} ${name} is short`); assert.ok(top > .3 && top < 1, `${kind} ${name} ${top}`); assert.ok(Math.abs(d[d.length - 1]) < .01 && d.every(Number.isFinite), `${kind} ${name} ends cleanly`);
  }
  assert.notDeepEqual(Struck.render("tap", 48000), Struck.render("tap", 48000)); assert.ok(Struck.has("send") && !Struck.has("nothing"));
});
test("Moonbase, Moonbase Ski and Gluco share one recipe, and Ski hands the file out", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\r/g, ""), ski = "android/ski/src/main/";
  assert.equal(read("public/struck.js"), read(ski + "assets/struck.js")); assert.equal(read("public/struck.js"), read("android/gluco/src/main/assets/struck.js"));
  const files = /FILES = setOf\(([^)]*)\)/.exec(read(ski + "java/io/github/albatrossassistent/ski/MainActivity.kt"))[1]; for (const [, f] of read(ski + "assets/index.html").matchAll(/<script src="([^"]+)"/g)) assert.ok(files.includes(`"${f}"`), f);
});
