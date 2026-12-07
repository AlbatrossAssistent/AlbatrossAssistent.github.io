const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const renderer = fs.readFileSync(path.join(__dirname, "../desktop/rtc.html"), "utf8").match(/<script>([\s\S]*?)<\/script>/)[1];

function fixture() {
  let time = 0, wake, reads = 0, changesEvery = Infinity, fail = false, presented = 0;
  const native = { stop() { this.stopped = true; } }, reopened = { stop() {} }, peer = { connectionState: "connected" };
  const sender = { track: native, async replaceTrack(track) { this.track = track; } };
  const output = { stop() { this.stopped = true; }, requestFrame() { presented++; } };
  const canvas = {
    getContext: () => ({ drawImage() {} }),
    captureStream: () => ({ getVideoTracks: () => [output] })
  };
  const context = vm.createContext({
    native, reopened, peer, senderFixture: sender, Blob,
    document: { createElement: () => canvas },
    createImageBitmap: async () => ({ width: 640, height: 360, close() {} }),
    performance: { now: () => time },
    setTimeout: (callback, ms) => { wake = { at: time + ms, callback }; },
    rtcApp: { async captureFrame(since) {
      reads++;
      if (fail) throw new Error("display disconnected");
      const id = String(Math.floor(time / changesEvery));
      return id === since ? null : { id, jpeg: new Uint8Array() };
    } }
  });
  vm.runInContext(renderer, context);
  const capture = vm.runInContext('pc = peer; sender = senderFixture; chan = { readyState: "open" }; monitorCapture(native, async () => reopened)', context);
  return {
    capture, sender, native, reopened, output,
    get reads() { return reads; }, get presented() { return presented; },
    motion(ms) { changesEvery = ms; }, fail() { fail = true; },
    async advance(ms) {
      const end = time + ms;
      await new Promise(setImmediate); // let the current asynchronous read finish
      while (wake && wake.at <= end) {
        const timer = wake; wake = null; time = timer.at; timer.callback();
        await new Promise(setImmediate);
      }
      time = end;
    }
  };
}

test("idle, healthy capture and a slow sender with a healthy source need no alternate reads", () => {
  const f = fixture();
  for (let i = 0; i < 4; i++) f.capture.sample(1, 1);
  f.capture.activity();
  for (const sent of [30, 30, 1, 1]) f.capture.sample(30, sent);
  assert.equal(f.reads, 0);
});

test("a stationary screen or a once-a-second clock during input keeps the native track", async () => {
  for (const interval of [Infinity, 1000]) {
    const f = fixture();
    await f.advance(850); // the first snapshot can land just before a clock tick
    f.motion(interval); f.capture.activity(); f.capture.sample(1, 1); f.capture.sample(1, 1);
    await f.advance(4000);
    const reads = f.reads;
    assert.ok(reads > 1);
    assert.equal(f.sender.track, f.native);
    assert.equal(f.presented, 0);
    f.capture.activity(); f.capture.sample(1, 1); f.capture.sample(1, 1);
    await f.advance(1000);
    assert.equal(f.reads, reads);
  }
});

test("sustained motion replaces the stalled track and a failed capture restores it", async () => {
  const f = fixture();
  f.motion(450); f.capture.activity(); f.capture.sample(1, 1); f.capture.sample(1, 1);
  await f.advance(300);
  assert.equal(f.sender.track, f.native);
  await f.advance(2500);
  assert.equal(f.sender.track, f.output);
  assert.equal(f.capture.active, true);
  assert.equal(f.native.stopped, true);
  assert.ok(f.presented >= 4);
  f.fail(); await f.advance(100);
  assert.equal(f.sender.track, f.reopened);
  assert.equal(f.capture.active, false);
  assert.equal(f.output.stopped, true);
});

test("a sustained startup stall checks a moving display even before remote input or source statistics", async () => {
  const f = fixture();
  f.motion(350);
  for (let i = 0; i < 5; i++) f.capture.sample(undefined, 1);
  await f.advance(1700);
  assert.equal(f.sender.track, f.output);
});

test("native recovery during a probe cancels the proposed switch", async () => {
  const f = fixture();
  f.motion(50); f.capture.activity(); f.capture.sample(1, 1); f.capture.sample(1, 1);
  await f.advance(80);
  f.capture.sample(24, 24);
  await f.advance(600);
  assert.equal(f.sender.track, f.native);
  assert.equal(f.presented, 0);
});
