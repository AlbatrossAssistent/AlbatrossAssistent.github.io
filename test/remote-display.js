const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../host/remotedesk.js"), "utf8");
const initial = [
  { i: 0, name: "Left", x: -1600, y: 0, w: 1600, h: 900 },
  { i: 1, name: "Main", primary: true, x: 0, y: 0, w: 2560, h: 1440 }
];
const changed = [
  { i: 0, name: "Main", primary: true, x: 0, y: 0, w: 1024, h: 768 },
  { i: 1, name: "Left", x: -1280, y: -200, w: 1280, h: 800 }
];
function hostFixture(onShot) {
  let screens = initial, now = 10000;
  const calls = [];
  const pcDesk = { async call(channel, { cmd, arg }) {
    assert.equal(channel, "rd");
    calls.push({ cmd, arg });
    if (cmd === "screens") return { screens };
    if (cmd === "shot") { now += 2000; return onShot(arg); }
    return { ok: true };
  } };
  const host = { exports: {} };
  vm.runInNewContext(source, {
    module: host, require: id => id === "./pcdesk" ? pcDesk : require(id),
    process, Date: { now: () => now }, setTimeout, clearTimeout
  });
  return { ...host.exports, calls, setScreens(list) { screens = list; } };
}

test("picture capture follows a resized and renumbered monitor, then switches when unplugged", async () => {
  const signal = { aborted: false }, shots = [], events = [];
  const host = hostFixture(arg => {
    shots.push([arg.x, arg.y, arg.w, arg.h, arg.since]);
    if (shots.length === 1) host.setScreens(changed);
    if (shots.length === 2) host.setScreens([changed[0]]);
    if (shots.length === 3) signal.aborted = true;
    return { id: "same", img: "image", w: arg.w, h: arg.h };
  });
  await host.stream({ screen: 0, display: "Left", fps: 24 }, line => events.push(JSON.parse(line)), signal);
  assert.deepEqual(shots, [[-1600, 0, 1600, 900, ""], [-1280, -200, 1280, 800, ""], [0, 0, 1024, 768, ""]]);
  assert.deepEqual(events.filter(e => e.screens).map(e => e.screen), [0, 1, 0]);
  assert.deepEqual(events.filter(e => e.img).map(e => e.screen), [0, 1, 0]);
});

test("input and window recovery target the viewed display after monitor indices change", async () => {
  const host = hostFixture();
  const send = async (body, method = "POST") => (await host.handle(method, JSON.stringify(body)))[0];
  assert.equal(await send({ t: "click", screen: null, x: 1, y: 1 }), 200);
  assert.equal(host.calls.at(-1).arg.x, 2559);
  host.setScreens(changed);
  const move = { t: "bringWindow", key: "123-456", display: "Left" };
  assert.equal(await send(move), 200);
  assert.equal(host.calls.at(-1).arg.display, "Left");
  assert.equal(await send({ t: "click", screen: 0, display: "Left", x: 0, y: 0 }), 200);
  assert.equal(host.calls.at(-1).arg.x, -1280);
  assert.equal(host.calls.at(-1).arg.y, -200);
  assert.equal(await send({ ...move, key: "invalid" }), 400);
  assert.equal(await send(move, "GET"), 400);
  host.setScreens([changed[0]]);
  assert.equal(await send(move), 409);
  assert.equal(host.calls.filter(c => c.cmd === "bringWindow").length, 1);
});

test("Windows brings an offscreen app back and preserves later user moves", { skip: process.platform !== "win32" }, () => {
  require("node:child_process").execFileSync("powershell.exe", [
    "-NoProfile", "-STA", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "remote-window.ps1")
  ], { windowsHide: true, timeout: 20000 });
});
test("lock detection is scoped to the host session and uses its configured RDP port", async () => {
  const calls = [];
  const responses = [
    '"node.exe","123","Console","7","16,384 K"',
    '"LogonUI.exe","456","Console","7","4,096 K"',
    "fDenyTSConnections    REG_DWORD    0x0",
    "PortNumber    REG_DWORD    0xd3e",
    "No tasks are running which match the specified criteria."
  ];
  const host = { exports: {} };
  const program = require("node:fs").readFileSync(require.resolve("../host/windows-session"), "utf8");
  require("node:vm").runInNewContext(program, {
    module: host, process: { pid: 123 },
    require(id) {
      if (id === "node:os") return { hostname: () => "fixture-pc" };
      if (id === "node:util") return { promisify: () => async (exe, args) => {
        calls.push([exe, ...args]); return { stdout: responses.shift() };
      } };
      return require(id);
    }
  });
  assert.equal(await host.exports.isSessionLocked(), true);
  assert.ok(calls[1].includes("SESSION eq 7"));
  assert.equal(await host.exports.rdpAddress(), "fixture-pc:3390");
  assert.equal(await host.exports.isSessionLocked(), false);
  assert.equal(calls.length, 5);
});
