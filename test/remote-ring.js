// The rainbow light around the PC's monitor during remote desktop: only on the PC, for as long as someone is connected.
const { test } = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { create, canHide } = require("../desktop/ring");
function fixture(o = {}) {
  const all = [], displays = [{ id: 1, bounds: { x: 0, y: 0, width: 800, height: 600 } }, { id: 2, bounds: { x: 800, y: 0, width: 800, height: 600 } }], f = { all, displays, t: 0, live: null, covered: false };
  class BrowserWindow {
    constructor(opts) { this.opts = opts; this.b = { ...opts }; this.calls = []; this.webContents = { executeJavaScript: async () => { this.calls.push("visible"); } }; all.push(this); }
    setAlwaysOnTop() {} setIgnoreMouseEvents(v) { this.through = v; } async loadFile() {} showInactive() { this.calls.push("show"); } setBounds(b) { this.b = b; } getBounds() { return this.b; }
    setContentProtection(v) { this.calls.push(v ? "left out" : "in"); } moveTop() { this.calls.push("top"); } isDestroyed() { return !!this.gone; } destroy() { this.gone = true; }
  }
  f.ring = create({ BrowserWindow, screen: { getAllDisplays: () => displays }, assetsDir: "", live: () => f.live, covered: () => f.covered, can: true, now: () => f.t, ...o });
  return f;
}
test("it becomes visible only after Windows leaves it out of the capture, and clicks go through", async () => {
  const f = fixture(); f.ring.keep(2, 5000); await new Promise((r) => setTimeout(r, 400));
  const w = f.all[0]; assert.equal(w.opts.x, 800); assert.equal(w.opts.focusable, false); assert.equal(w.through, true);
  assert.ok(w.calls.indexOf("left out") > w.calls.indexOf("show")); assert.ok(w.calls.indexOf("visible") > w.calls.lastIndexOf("left out") - 1 && w.calls.includes("visible")); f.ring.drop();
});
test("it stays while connected, survives a quick new session, follows the monitor and then goes", () => {
  const f = fixture(); f.live = 1; f.ring.keep(1, 5000);
  f.t = 60000; f.ring.fit(); assert.ok(f.ring.on()); assert.equal(f.all.length, 1);
  f.live = null; f.t = 63000; f.ring.fit(); f.live = 1; f.ring.fit(); assert.equal(f.all.length, 1);
  f.live = 2; f.ring.fit(); assert.equal(f.all.length, 2); assert.ok(f.all[0].gone);
  f.covered = true; f.all[1].calls = []; f.ring.fit(); assert.ok(!f.all[1].calls.includes("top")); assert.ok(f.all[1].calls.includes("left out"));
  f.live = null; f.t = 90000; f.ring.fit(); assert.ok(!f.ring.on()); assert.ok(f.all[1].gone);
});
test("no light where Windows can only black a window out, and an unplugged monitor takes it along", () => {
  assert.equal(canHide("10.0.18363", "win32"), false); assert.equal(canHide("10.0.26300", "win32"), true); assert.equal(canHide("23.1.0", "darwin"), false);
  const f = fixture({ can: false }); f.ring.keep(1, 5000); assert.equal(f.all.length, 0);
  const g = fixture(); g.ring.keep(2, 5000); g.displays.pop(); g.ring.fit(); assert.ok(!g.ring.on());
});
test("the app ships it, and both ways of viewing ask for it, but not for a single app", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8"), files = JSON.parse(read("desktop/package.json")).build.files;
  for (const f of ["ring.js", "ring.html"]) assert.ok(files.includes(f), f);
  assert.match(read("desktop/rtc.js"), /ring\.keep\(cur\.displayId/); assert.match(read("host/remotedesk.js"), /!appView && Date\.now\(\) - ringAt/);
});
