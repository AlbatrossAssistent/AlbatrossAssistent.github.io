"use strict";
// The Log page's PC side (host/pclog.js), with made-up devices, a made-up clock and made-up Windows events.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), os = require("os"), path = require("path");
const { create, pcEvents } = require("../host/pclog.js");
const T0 = Date.parse("2026-12-20T12:00:00Z"), MIN = 60e3;
const phone = { id: "a1", name: "Anna's phone", kind: "phone" };
const ev = (p, id, t, d = {}) => `<Event xmlns='x'><System><Provider Name='${/^(User32|EventLog)$/.test(p) ? p : "Microsoft-Windows-" + p}' Guid='{1}'/><EventID Qualifiers='1'>${id}</EventID><TimeCreated SystemTime='${new Date(t).toISOString()}'/></System><EventData>${Object.entries(d).map(([k, v]) => `<Data Name='${k}'>${v}</Data>`).join("")}</EventData></Event>`;
function make(o = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pclog-")), clock = { t: T0 }, file = path.join(dir, "pclog.jsonl");
  const log = create({ file, now: () => clock.t, tick: 0, events: async () => "", ...o });
  return { log, clock, file, raw: () => { try { return fs.readFileSync(file, "utf8"); } catch { return ""; } }, items: async (days = 7) => (await log.handle("POST", JSON.stringify({ days }), null))[1].items };
}

test("a remote desktop session has a device, a start, an end and what it was used for, but never contents", async () => {
  const { log, clock, raw, items } = make();
  const left = log.watching(phone);
  log.request(phone, "POST", "/pc/desk", JSON.stringify({ t: "text", text: "my secret words" }), 200, {});
  log.request(phone, "POST", "/pc/rdput", JSON.stringify({ name: "private.pdf", data: "xyz" }), 200, {});
  log.request(phone, "POST", "/pc/rdclip", JSON.stringify({ text: "copied secret" }), 200, { text: "pc secret" });
  clock.t += 10 * MIN; await log.look();
  assert.equal((await items())[0].state, "open");
  left(); clock.t += MIN; await log.look();
  const l = await items(); assert.equal(l.length, 1);
  assert.deepEqual([l[0].k, l[0].by.name, l[0].state, l[0].used, l[0].until - l[0].t], ["remote", "Anna's phone", "ended", true, 10 * MIN]);
  assert.deepEqual(l[0].did.sort(), ["clip", "put"]);
  assert.doesNotMatch(raw(), /secret|private|xyz|a1/);
});

test("live video lasts as long as the app says someone is looking", async () => {
  let on = true; const { log, clock, items } = make({ viewing: async () => ({ on, used: true }) });
  log.request(phone, "POST", "/pc/rtc", JSON.stringify({ sdp: "v=0" }), 200, {});
  clock.t += 5 * MIN; await log.look(); on = false; clock.t += MIN; await log.look();
  const [x] = await items(); assert.deepEqual([x.state, x.used, x.until - x.t], ["ended", true, 5 * MIN]);
});

test("a session cut off by a power failure isn't shown as still open", async () => {
  const { log, clock, items } = make(); log.watching(phone); clock.t += 6 * MIN; await log.look(); clock.t += 60 * MIN;
  const [x] = await items(); assert.equal(x.state, "lost"); assert.equal(x.until - x.t, 6 * MIN);
});

test("refused attempts are counted, and can't fill the log", async () => {
  const { log, clock, raw, items } = make();
  for (let i = 0; i < 500; i++) log.refused("Wrong code (ABC-123)", "desk");
  assert.equal(raw().trim().split("\n").length, 1);
  clock.t += 11 * MIN; await log.look();
  assert.deepEqual((await items()).map((x) => x.n).sort(), [1, 499].sort()); assert.doesNotMatch(raw(), /ABC/);
});

test("connecting is noted once, and guests are marked", async () => {
  const { log, clock, items } = make();
  for (let i = 0; i < 20; i++) { log.connected(phone, false); clock.t += MIN; }
  log.connected({ id: "g", name: "<b>Bob</b>\n" }, true);
  const l = await items(); assert.equal(l.length, 2); assert.equal(l[0].by.guest, true); assert.doesNotMatch(l[0].by.name, /[<>\n]/);
});

test("web addresses aren't kept, failed requests and the PC's own page aren't remote use", async () => {
  const { log, raw } = make();
  log.request(phone, "POST", "/pc/openurl", JSON.stringify({ url: "https://example.com/private" }), 200, {});
  log.request(phone, "POST", "/pc/shutdown", "{}", 500, {});
  log.request({ local: true }, "POST", "/pc/desk", JSON.stringify({ t: "click" }), 200, {});
  assert.equal(raw().trim().split("\n").length, 1); assert.doesNotMatch(raw(), /example/);
});

test("Windows' lines become one each, also with fast startup", () => {
  const l = pcEvents([
    ev("User32", 1074, T0, { param1: "C:\\WINDOWS\\system32\\winlogon.exe (PC)", param5: "Ausschalten" }), ev("Winlogon", 7002, T0 + 500), ev("Kernel-Power", 42, T0 + 1000, { TargetState: 6, Reason: 4 }),
    ev("Kernel-Boot", 27, T0 + 60 * MIN, { BootType: 1 }), ev("Power-Troubleshooter", 1, T0 + 60 * MIN + 900, { WakeSourceType: 1 }), ev("Winlogon", 7001, T0 + 61 * MIN),
    ev("User32", 1074, T0 + 90 * MIN, { param1: "C:\\WINDOWS\\servicing\\TrustedInstaller.exe (PC)", param5: "neu starten" }), ev("Kernel-Power", 109, T0 + 90 * MIN + 5000, { ShutdownActionType: 5 }), ev("Kernel-General", 12, T0 + 91 * MIN), ev("Kernel-Boot", 27, T0 + 91 * MIN, { BootType: 0 }),
    ev("Kernel-Power", 42, T0 + 200 * MIN, { TargetState: 4 }), ev("Power-Troubleshooter", 1, T0 + 260 * MIN, { WakeSourceType: 5, WakeSourceText: "USB &amp; mouse" }),
    ev("Kernel-General", 12, T0 + 300 * MIN), ev("Kernel-Power", 41, T0 + 300 * MIN + 2000),
  ].reverse().join("\n"));
  assert.deepEqual(l.map((x) => x.a), ["shutdown", "signout", "start", "signin", "restart", "start", "sleep", "wake", "start"]);
  assert.equal(l[0].windows, true); assert.equal(l[2].source, "button"); assert.equal(l[4].program, "TrustedInstaller.exe"); assert.equal(l[7].program, "USB & mouse"); assert.equal(l[8].crash, true);
});

test("a shutdown or start asked for from a device carries its name; a cancelled one doesn't", async () => {
  const xml = [ev("Kernel-Power", 109, T0 + MIN, { ShutdownActionType: 4 }), ev("Kernel-General", 12, T0 + 60 * MIN), ev("Kernel-Power", 109, T0 + 120 * MIN, { ShutdownActionType: 4 })].join("");
  const { log, clock, items } = make({ events: async () => xml });
  log.request(phone, "POST", "/pc/shutdown", "{}", 200, { seconds: 60 });
  clock.t = T0 + 62 * MIN; await log.handle("POST", JSON.stringify({ action: "woke", at: T0 + 58 * MIN }), phone);
  clock.t = T0 + 119 * MIN; log.request(phone, "POST", "/pc/shutdown", "{}", 200, { seconds: 60 }); log.request(phone, "POST", "/pc/cancel", "{}", 200, {}); clock.t = T0 + 130 * MIN;
  const pc = (await items()).filter((x) => x.k === "pc").reverse();
  assert.deepEqual(pc.map((x) => [x.a, x.by && x.by.name]), [["shutdown", "Anna's phone"], ["start", "Anna's phone"], ["shutdown", undefined]]);
});

test("Windows' log unreadable: said so, and the rest is still there; unchanged answers are short", async () => {
  const { log } = make({ events: async () => { throw new Error("no"); } }); log.connected(phone, false);
  const [, a] = await log.handle("POST", "{}", null); assert.equal(a.noWindows, true); assert.equal(a.items.length, 1);
  assert.deepEqual((await log.handle("POST", JSON.stringify({ sig: a.sig }), null))[1], { same: true });
});

test("the file stays small, and a full or missing disk never throws", async () => {
  const { log, file } = make(); for (let i = 0; i < 30000; i++) log.add({ k: "program", what: "x".repeat(60) });
  assert.ok(fs.statSync(file).size < 1.1e6); assert.ok(fs.statSync(file + ".old").size < 1.1e6);
  const bad = create({ file: path.join(file, "nope", "x"), tick: 0, events: async () => "" }); bad.add({ k: "program" });
});

test("only programs that stay or show a window are noted, without their arguments", async () => {
  const { log, raw } = make();
  log.program("C:\\Windows\\System32\\cmd.exe", { detached: true }); log.program("tool.exe", {}); log.program("C:\\Apps\\Code.exe", { detached: true }); log.program("C:\\Apps\\Code.exe", { detached: true });
  assert.equal(raw().trim().split("\n").length, 1); assert.match(raw(), /Code\.exe/); assert.doesNotMatch(raw(), /Apps/);
});
