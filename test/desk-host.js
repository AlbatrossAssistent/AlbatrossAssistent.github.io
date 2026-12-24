// Remote desktop's own program (host/deskhost.js), for real: started by its watcher, connected to a Moonbase server on this PC, and asked
// by the website's own code (the encrypted part of public/app.js), through the server, directly and by the host.
//   node --test test/desk-host.js
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), net = require("node:net"), vm = require("node:vm"), crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deskhost-")), stateFile = path.join(dir, "host-code.json");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error("took too long: " + f); await wait(100); } };
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
const CODE = { code: "TEST-DESK", key: "ABCD2345", secret: "s3cret", guestCode: "GUES-TDES", guestKey: "WXYZ6789", guestSecret: "g" };
let server, port, desk, page;

// the website's end, from public/app.js as it is
function website() {
  const src = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8").replace(/\r\n/g, "\n");
  const a = src.indexOf("// ---------- end-to-end encryption (remote code) ----------"), b = src.indexOf("// ---------- direct connection (peer to peer) ----------");
  const asked = [], kept = new Map();
  const c = vm.createContext({ crypto: crypto.webcrypto, TextEncoder, TextDecoder, ReadableStream, Response, AbortSignal, DOMException, Map, Uint8Array, URL, Date, btoa, atob, console,
    fetch: (u, o) => { asked.push(String(u)); return fetch(u, o); }, store: { get: (k, d) => (kept.has(k) ? kept.get(k) : d), set: (k, v) => kept.set(k, v), del: (k) => kept.delete(k) } });
  c.window = c; c.asked = asked;
  vm.runInContext(`let guestMode = false, homeRelay = null; const S = { conn: { mode: "remote", code: "${CODE.code}-ABCD-2345" } };
    const ROOT = "http://127.0.0.1:${port}", renderRoot = () => ROOT, viaHome = () => false, hostBase = () => ROOT + "/relay/" + splitCode(S.conn.code).route, baseUrl = hostBase;
    const remotePC = () => S.conn.mode === "remote", deviceInfo = () => null, setGuestMode = () => {}; let ready = false, sent = null;
    const directReady = () => ready, directFetch = (e) => { sent = e; return sent.startsWith("desk:") ? fetch("http://127.0.0.1:${process.env.MOONBASE_DESK_PORT}/e2e", { method: "POST", body: e.slice(5) }) : Promise.reject(new Error("to the host")); };
    ${src.slice(a, b)}
    const ask = async (p, o = {}) => { const r = await deskFetch(p, { base: hostBase(), ...o }); return [r.status, await r.json()]; };`, c);
  return c;
}
const run = (code) => vm.runInContext(code, page);

before(async () => {
  port = await freePort();
  process.env.MOONBASE_DESK_PORT = String(await freePort()); process.env.BURROW_PANEL_PORT = String(await freePort());      // never the real ones on this PC
  fs.writeFileSync(stateFile, JSON.stringify({ ...CODE, server: "http://127.0.0.1:" + port }));
  server = spawn(process.execPath, [path.join(__dirname, "../server.js")], { env: { ...process.env, PORT: String(port) }, stdio: "ignore", windowsHide: true });
  await until(() => fetch(`http://127.0.0.1:${port}/version`).then((r) => r.ok, () => false));
  desk = require("../host/deskhost");
  page = website();
  assert.equal(await desk.ensure({ data: dir }), true);
  await until(async () => (await desk.status())?.online);
});
after(async () => { await desk?.stop(dir); server?.kill(); await wait(500); fs.rmSync(dir, { recursive: true, force: true }); });

test("only one runs, and the website finds the same address", async () => {
  assert.equal(await desk.ensure({ data: dir }), false);
  assert.equal(await run("deskRoute()"), desk.route(CODE.code));
  assert.notEqual(desk.route(CODE.code), CODE.code);
});
test("the website asks the host until it knows better, then remote desktop's own program, with no host at all", async () => {
  await assert.rejects(run(`e2eFetch("/pc/lock", { base: hostBase() }).then((r) => { if (!r.ok) throw new Error("no host: " + r.status); })`), /no host: 404/);
  assert.equal((await run(`ask("/pc/lock")`))[0], 404);                              // not learned yet, and there is no host
  run("deskLearn({ direct: true })"); assert.equal(run("deskThere()"), true);
  const [s, j] = await run(`ask("/pc/lock")`);
  assert.ok(s === 200 ? typeof j.locked === "boolean" : j.error, JSON.stringify(j)); assert.notEqual(s, 404);
  assert.ok(run("asked").at(-1).includes(desk.route(CODE.code)));
  assert.equal((await run(`ask("/pc/rdput", { method: "POST", body: "{}" })`))[0] >= 400, true);
});
test("anything else stays with the host, and it refuses it", async () => {
  run("asked.length = 0"); await run(`ask("/pc/shutdown", { method: "POST", body: "{}" })`);
  assert.ok(run("asked").every((u) => u.includes(CODE.code)));
  const r = await run(`(async () => { const r = await deskRoute(); const a = await e2eFetch("/pc/shutdown", { method: "POST", body: "{}", desk: r, base: ROOT + "/relay/" + r }); return [a.status, (await a.json()).error]; })()`);
  assert.equal(r[0], 404); assert.match(r[1], /Only remote desktop/);
});
test("a wrong key, the guest's key and a repeated request are turned away", async () => {
  const url = `http://127.0.0.1:${port}/relay/${desk.route(CODE.code)}/e2e`;
  const seal = (key, o) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, iv); c.setAAD(Buffer.from("req")); return Buffer.concat([iv, c.update(JSON.stringify(o)), c.final(), c.getAuthTag()]).toString("base64"); };
  const post = async (b) => { const r = await fetch(url, { method: "POST", body: b }); return [r.ok, await r.text()]; };
  const req = () => ({ id: crypto.randomUUID(), t: Date.now(), method: "POST", path: "/pc/rdlist", body: "{}" });
  for (const k of [desk.keyFor("ABCD2346", CODE.code), desk.keyFor(CODE.guestKey, CODE.code), crypto.pbkdf2Sync(CODE.key, "burrow-e2e-v1|" + CODE.code, 600000, 32, "sha256")]) assert.match((await post(seal(k, req())))[1], /Wrong code/);
  const good = seal(desk.keyFor(CODE.key, CODE.code), req());
  assert.equal((await post(good))[0], true); assert.match((await post(good))[1], /Repeated/);
  assert.match((await post(seal(desk.keyFor(CODE.key, CODE.code), { ...req(), t: Date.now() - 11 * 60e3 })))[1], /expired/);
  // the Log page (host/pclog.js) hears of both, without the code or the key
  const log = fs.readFileSync(path.join(dir, "pclog.jsonl"), "utf8");
  assert.match(log, /"k":"refused","why":"code","where":"desk"/); assert.match(log, /"k":"remote","e":"start"/);
  for (const x of [CODE.code, CODE.key, CODE.guestKey, CODE.secret]) assert.ok(!log.includes(x));
});
test("over the direct connection it goes there too", async () => {
  run("ready = true; sent = null"); const r = await run(`ask("/pc/rdput", { method: "POST", body: "{}" })`);
  assert.ok(run("sent").startsWith("desk:")); assert.ok(r[1].error); run("ready = false");
});
test("the host hands its remote desktop requests on; nobody else on this PC can", async () => {
  const r = await desk.forward("POST", "/pc/rdput", "{}", dir); assert.ok(r[0] >= 400 && r[1].error);
  const base = "http://127.0.0.1:" + process.env.MOONBASE_DESK_PORT, h = { "x-path": "/pc/rdlist", "x-method": "POST" };
  assert.equal((await fetch(base + "/local", { method: "POST", headers: h })).status, 403);
  assert.equal((await fetch(base + "/stop", { method: "POST" })).status, 404);
  assert.equal((await fetch(base + "/state", { headers: { origin: "https://example.com" } })).status, 403);
});
test("it follows a new code and sharing being switched off, and comes back after a crash", async () => {
  const set = (o) => fs.writeFileSync(stateFile, JSON.stringify({ ...CODE, server: "http://127.0.0.1:" + port, ...o }));
  const there = async (c) => (await fetch(`http://127.0.0.1:${port}/relay/${desk.route(c)}/status`)).ok;
  const online = async () => (await desk.status())?.online;      // (asking the server over and over would count as wrong codes)
  set({ sharingOff: true }); await until(async () => !(await online())); assert.equal(await there(CODE.code), false);
  set({ code: "NEWC-DESK" }); await until(online); assert.equal(await there("NEWC-DESK"), true); assert.equal(await there(CODE.code), false);
  set({ sharingOff: true }); await until(async () => !(await online()));
  set({}); await until(online); assert.equal(await there(CODE.code), true);
  const { pid } = await desk.status(); process.kill(pid);
  await until(async () => !(await desk.status()));
  assert.equal(await desk.ensure({ data: dir }), true); await until(async () => (await desk.status())?.online);
  assert.notEqual((await desk.status()).pid, pid);
});
test("when it is gone the website goes through the host again", async () => {
  await desk.stop(dir); await until(async () => !(await desk.status()));
  run("deskLink.okAt = Date.now(); asked.length = 0"); await run(`ask("/pc/rdlist", { method: "POST", body: "{}" })`);
  assert.ok(run("asked").at(-1).includes(CODE.code)); assert.equal(await desk.forward("GET", "/pc/lock", "", dir), null);
});
