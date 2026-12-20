"use strict";
// The animated connect code (public/ringcode.js): every dark square of the QR code gets a dot, inside the white disc.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const { qrMatrix } = require("../public/qr.js"); globalThis.qrMatrix = qrMatrix;
const { layout } = require("../public/ringcode.js");
test("the dots and corner rings are the whole QR code, on the disc", () => {
  for (const text of ["https://albatrossassistent.github.io/#code=K7QM-4XPT-9F2C-HW3D", "x".repeat(150)]) {
    const m = qrMatrix(text), n = m.length, L = layout(text), got = new Set();
    for (const d of L.dots) if (d.tx !== undefined) {
      got.add(Math.round(d.tx / L.cell + (n - 1) / 2) + "," + Math.round(d.ty / L.cell + (n - 1) / 2));
      assert.ok(Math.hypot(d.tx, d.ty) + 2 * L.cell < 0.74);
    }
    const corner = (x, y) => (x < 7 && y < 7) || (x > n - 8 && y < 7) || (x < 7 && y > n - 8);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!corner(x, y)) assert.equal(got.has(x + "," + y), m[y][x], `${x},${y}`);
    assert.equal(L.corners.length, 3);
  }
});
test("a device counts as connected on its first request and after a quiet minute, not on every request", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "host", "host.js"), "utf8").replace(/\r\n/g, "\n");
  const code = /const arrivals = new Map\(\);[\s\S]*?\n}\n/.exec(src)[0];
  let now = 1e6, pushes = 0; const stats = {};
  const see = vm.runInNewContext(code + "seeArrival", { stats, changed: () => pushes++, Date: { now: () => now }, Map, String });
  see({ id: "a", name: "Phone" }, true); assert.equal(pushes, 1); assert.equal(stats.lastConnect.guest, true); assert.equal(stats.lastConnect.name, "Phone");
  now += 5000; see({ id: "a", name: "Phone" }, true); assert.equal(pushes, 1);
  see({ id: "a", name: "Phone" }, false); assert.equal(pushes, 2); assert.equal(stats.lastConnect.guest, false);
  now += 61e3; see({ id: "a", name: "Phone" }, true); assert.equal(pushes, 3);
  see(null, true); see({}, true); assert.equal(pushes, 3);
});
