const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const root = path.join(__dirname, "../android");
const { updateView, UPDATE_LATER } = require(path.join(root, "gluco/src/main/assets/updatescreen.js"));
const up = (o) => ({ current: "1.6.1", latest: "1.7.0", state: "", note: "", progress: -1, cached: false, ...o });
const now = 1e12;

test("the update screen shows for a new version, and only then", () => {
  assert.equal(updateView(up(), { last: 120 }, {}, now).button, "Update now");
  assert.equal(updateView(up({ latest: "" }), { last: 120 }, {}, now), null);
  assert.equal(updateView(undefined, undefined, undefined, now), null);
});
test("it never covers a ringing alarm or a low value", () => {
  assert.equal(updateView(up(), { alarming: true, last: 300 }, {}, now), null);
  assert.equal(updateView(up({ state: "downloading" }), { alarming: true }, {}, now), null);
  assert.equal(updateView(up(), { last: 65, rules: { under: 70 } }, {}, now), null);
  assert.equal(updateView(up(), { last: 75, rules: { under: 80 } }, {}, now), null);
});
test("Later lasts a day, or until a newer version", () => {
  assert.equal(updateView(up(), {}, { v: "1.7.0", at: now - 1000 }, now), null);
  assert.ok(updateView(up(), {}, { v: "1.7.0", at: now - UPDATE_LATER }, now));
  assert.ok(updateView(up({ latest: "1.7.1" }), {}, { v: "1.7.0", at: now - 1000 }, now));
});
test("download, confirm, cancelled and failed each say what to do", () => {
  const d = updateView(up({ state: "downloading", progress: 40 }), {}, {}, now);
  assert.equal(d.bar, 40); assert.equal(d.button, "");
  assert.equal(updateView(up({ state: "installing" }), {}, {}, now).button, "Open it again");
  assert.equal(updateView(up({ state: "ready", note: "Cancelled. Tap Install to try again." }), {}, {}, now).button, "Install");
  const e = updateView(up({ state: "error", note: "no connection" }), {}, {}, now);
  assert.ok(e.error); assert.equal(e.button, "Try again");
});
test("the update notification looks at Gluco's own version file (its package ends in glucoapp)", () => {
  const src = fs.readFileSync(path.join(root, "common/src/io/github/albatrossassistent/app/UpdateNotice.kt"), "utf8");
  const id = /applicationId = "([^"]+)"/.exec(fs.readFileSync(path.join(root, "gluco/build.gradle.kts"), "utf8"))[1].split(".").pop();
  assert.equal(id, "glucoapp");
  assert.match(src, /takeIf \{ it == "gluco" \|\| it == "glucoapp" \}/);
});
test("a ringing alarm can always be stopped: the sound itself takes the volume buttons, and an old page can't close a new one", () => {
  const dir = path.join(root, "glucose/src/io/github/albatrossassistent/app"), read = (f) => fs.readFileSync(path.join(dir, f), "utf8").replace(/\r\n/g, "\n"), g = read("Glucose.kt"), k = read("AlarmKeys.kt"), a = read("AlarmActivity.kt");
  assert.match(k, /setCallback\(/);                                                  // without a callback Android drops the presses
  assert.match(k, /onAdjustVolume\(direction: Int\) \{ if \(direction != 0\) Glucose\.volumeShortcut/);
  assert.match(/private fun play\([\s\S]*?\n    \}\n/.exec(g)[0], /AlarmKeys\.sounding\(c\)[\s\S]*finally[\s\S]*AlarmKeys\.quiet\(\)/);
  assert.match(/private fun endPresentation[\s\S]*?\n    \}\n/.exec(g)[0], /AlarmKeys\.stopped\(\)[\s\S]*putExtra\("at"/);
  assert.match(/fun volumeShortcut[\s\S]*?\n    \}\n/.exec(g)[0], /if \(!test && !alarming\(c\)\) return false/);
  assert.match(a, /getLongExtra\("at", Long\.MAX_VALUE\) >= intent\.getLongExtra\("at", 0\)/); assert.match(a, /override fun onNewIntent/);
});
