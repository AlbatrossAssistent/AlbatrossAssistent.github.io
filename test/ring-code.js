"use strict";
// The animated connect code (public/ringcode.js): what the rings hold, and reading them back from a picture (public/ringread.js).
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
globalThis.window = undefined;
const { ringEncode, ringRead, RING, rsAdd, rsFix } = require("../public/ringread.js"); Object.assign(globalThis, { ringEncode, RING });
const { layout } = require("../public/ringcode.js");
const CODES = ["K7QM-4XPT-9F2C-HW3D", "gluco-peer:2:192.168.178.20:48650:abcdef12:1234567890123456", "albatross-gluco:https://burrow-72h3.onrender.com/hook/ABCD-EFGH/Abc_defGhijklmn-opqrstuvwxyz0123", "albatross-gluco:https://pc.example.org:48630/hook/ABCD-EFGH/Abc_defGhijklmn-opqrstuvwxyz0123", "Grüße"];
// a camera picture of the code: turned, tilted, dim, with noise and a bright background
function picture(text, { w = 960, h = 720, size = 560, turn = 1, tilt = 0.35 } = {}) {
  const L = layout(text), d = new Uint8ClampedArray(w * h * 4), f = 1.6 * size, u = size / 2 / L.R; let seed = 3;
  const on = (x, y) => {
    const r = Math.hypot(x, y) / u, th = Math.atan2(y, x); if (r < RING.DOT) return 1;
    for (const g of L.rings) { if (Math.abs(r - g.r) > g.w / 2) continue; for (const c of g.list) { const a = Math.atan2(Math.sin(th - c.th), Math.cos(th - c.th)); if (a > -(c.l ? c.h : c.h - g.pad / 2) && a < (c.r ? c.h : c.h - g.pad / 2)) return 1; } }
    return 0;
  };
  for (let Y = 0; Y < h; Y++) for (let X = 0; X < w; X++) {
    let v = 0;
    for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.75]]) {
      const px = X + ox - w / 2, py = Y + oy - h / 2, z = f / (f - px * Math.tan(tilt)), x = (px * z) / Math.cos(tilt) / 1, y = py * z, rr = Math.hypot(x, y) / u;
      v += rr > L.R + 2.4 ? 100 : on(x * Math.cos(turn) + y * Math.sin(turn), y * Math.cos(turn) - x * Math.sin(turn)) ? 85 : 12;
    }
    seed = (seed * 16807) % 2147483647; v += (seed / 2147483647 - 0.5) * 24; d.fill(v, (Y * w + X) * 4, (Y * w + X) * 4 + 3); d[(Y * w + X) * 4 + 3] = 255;
  }
  return [d, w, h];
}
test("the rings can be read from a turned, tilted picture", () => {
  CODES.forEach((c, i) => assert.equal((ringRead(...picture(c, { turn: i * 1.3, tilt: i % 2 ? 0.45 : 0 })) || {}).text, c));
  assert.equal(ringRead(...picture("https://albatrossassistent.github.io/#code=K7QM-4XPT-9F2C-HW3D")).text, "K7QM-4XPT-9F2C-HW3D");
});
test("damaged bytes are repaired, and a picture without rings is nothing", () => {
  const data = Array.from({ length: 40 }, (_, i) => (i * 37) & 255), all = rsAdd(data, 26), bad = [...all]; for (let i = 0; i < 13; i++) bad[i * 5] ^= 0x41 + i;
  assert.deepEqual(rsFix(bad, 26), all);
  let s = 9; const noise = new Uint8ClampedArray(640 * 480 * 4).map(() => (s = (s * 16807) % 2147483647) & 255);
  assert.equal(ringRead(noise, 640, 480), null); assert.equal(ringEncode("x".repeat(400)), null);
});
test("Gluco carries the same ring code as Moonbase", () => {
  const same = (f) => fs.readFileSync(path.join(__dirname, "..", "public", f), "utf8").replace(/\r\n/g, "\n") === fs.readFileSync(path.join(__dirname, "..", "android/gluco/src/main/assets", f), "utf8").replace(/\r\n/g, "\n");
  for (const f of ["ringread.js", "ringcode.js", "ringscan.js", "qr.js"]) assert.ok(same(f), f + " differs: copy public/" + f + " to android/gluco/src/main/assets/");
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
