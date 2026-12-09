const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../public/remote.js"), "utf8");
function viewer() {
  let time = 0, id = 0;
  const timers = new Map(), reliable = [], motion = [];
  const channel = output => ({ readyState: "open", bufferedAmount: 0, send: s => output.push(JSON.parse(s)) });
  const dc = channel(reliable), hover = channel(motion);
  const rect = () => ({ left: 10, top: 20, width: 800, height: 600 });
  const media = {
    "#rdVid": { getBoundingClientRect: rect, videoWidth: 1920, videoHeight: 1080 },
    "#rdImg": { getBoundingClientRect: rect, naturalWidth: 600, naturalHeight: 800 },
  };
  const context = {
    dc, hover, window: { addEventListener() {} }, document: Object.assign(new EventTarget(), { getElementById() {} }), bindTapFeedback() {},
    performance: { now: () => time }, $: selector => media[selector],
    setTimeout(fn, delay) { timers.set(++id, { fn, at: time + delay }); return id; },
    clearTimeout(n) { timers.delete(n); },
  };
  const expose = "R.video = true; R.dc = dc; motionChannel = hover; window.pointer = { R, send, at };";
  vm.runInNewContext(source.replace(/\}\)\(\);\s*$/, expose + "})();"), context);
  function advance(ms) {
    const end = time + ms;
    for (;;) {
      const first = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!first || first[1].at > end) break;
      timers.delete(first[0]); time = first[1].at; first[1].fn();
    }
    time = end;
  }
  return { ...context.window.pointer, reliable, dc, hover, advance, document: context.document };
}

test("backgrounding an established desktop session tells the host to stop and closes the peer", () => {
  const v = viewer();
  const ctrl = new AbortController();
  let closed = 0;
  Object.assign(v.R, { open: true, ctrl, pc: { close() { closed++; } } });
  v.document.hidden = true;
  v.document.dispatchEvent(new Event("visibilitychange"));
  v.document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(ctrl.signal.aborted, true);
  assert.equal(closed, 1);
  assert.deepEqual(v.reliable, [{ t: "bye" }]);
  assert.equal(v.R.video, false);
  assert.equal(v.R.open, true);
});

test("sustained hover confirms the latest position when the motion channel drops every packet", () => {
  const v = viewer();
  v.hover.bufferedAmount = 8192;
  for (let i = 1; i <= 50; i++) {
    v.send({ t: "move", x: i / 50, y: 0.5 });
    v.advance(10);
  }
  assert.ok(v.reliable.length >= 8);
  v.advance(55);
  assert.equal(v.reliable.at(-1).x, 1);
  assert.ok(v.reliable.every((m, i, all) => !i || m.seq > all[i - 1].seq));
});

test("congestion coalesces hover and a click supersedes any pending position", () => {
  const v = viewer();
  v.dc.bufferedAmount = 8192;
  for (let i = 0; i < 10; i++) { v.send({ t: "move", x: i / 10, y: 0.1 }); v.advance(60); }
  assert.equal(v.reliable.length, 0);
  v.dc.bufferedAmount = 0; v.advance(60);
  assert.deepEqual(v.reliable.map(m => m.x), [0.9]);
  v.send({ t: "move", x: 0.5, y: 0.5 });
  v.send({ t: "click", x: 0.2, y: 0.3 });
  v.advance(100);
  assert.deepEqual(v.reliable.map(m => m.t), ["move", "click"]);
  assert.ok(v.reliable[1].epoch > v.reliable[0].epoch);
});

test("input follows the displayed video or preview aspect ratio and a drag reaches its edge", () => {
  const v = viewer();
  v.R.frame = { w: 600, h: 600 };
  const point = (x, y, clamp = false) => v.at({ clientX: x, clientY: y }, clamp);
  assert.equal(point(410, 40), null);
  assert.equal(point(410, 95).y, 0);
  assert.equal(point(410, 320).x, 0.5);
  assert.equal(point(1000, 900, true).x, 1);
  assert.equal(point(1000, 900, true).y, 1);
  v.R.video = false;
  assert.equal(point(80, 320), null);
  assert.equal(point(185, 320).x, 0);
  assert.equal(point(410, 20).y, 0);
});
