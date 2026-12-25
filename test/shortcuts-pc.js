"use strict";
// Moonbase Shortcuts on the phone controls the PC: a real server, the host's own encryption (cut out of host/host.js) and its real
// host/shortcuts.js. Nothing here touches this PC's own host, its code or its data.
//   node --test test/shortcuts-pc.js
//   node test/shortcuts-pc.js --kotlin     also lets the phone's own client (Pc.kt) talk to it, with Gradle
const fs = require("fs"), os = require("os"), path = require("path"), vm = require("vm"), crypto = require("crypto"), net = require("net"), { spawn, spawnSync } = require("child_process"), assert = require("node:assert/strict"), WebSocket = require("ws");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shortcuts-pc-")); process.env.ALBATROSS_DATA = dir;
const shortcuts = require("../host/shortcuts"), CODE = { code: "TEST-ABCD", key: "EFGH2345", secret: "s3cret", guestCode: "GUES-TABC", guestKey: "WXYZ6789" }, FULL = "TEST-ABCD-EFGH-2345";
let server, ws, port, box; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function start() {
  port = await new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
  server = spawn(process.execPath, [path.join(__dirname, "../server.js")], { env: { ...process.env, PORT: String(port), PEOPLE_DIR: dir, OLLAMA_API_KEY: "" }, stdio: "ignore", windowsHide: true });
  for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${port}/version`).then((r) => r.ok, () => false)); i++) await wait(100);
  const src = fs.readFileSync(path.join(__dirname, "../host/host.js"), "utf8").replace(/\r\n/g, "\n"), cut = src.slice(src.indexOf("const deriveKeyPair"), src.indexOf("\n}\n", src.indexOf("function openRequest(")) + 3);
  box = vm.createContext({ crypto, Buffer, setInterval, Date, Map, JSON, String, Error, Math, Number, state: CODE, seeDevice() {}, seeArrival() {}, notify: { guest() {} }, pcLog: { connected() {} } });
  vm.runInContext(cut + "\nvar aesKey = deriveKey(state), guestAesKey = deriveGuestKey(state), guestSharedAesKey = deriveGuestSharedKey(state); this.seal = seal; this.unseal = unseal; this.openRequest = openRequest; this.aesKey = aesKey;", box);
  ws = new WebSocket(`ws://127.0.0.1:${port}/host`); const send = (o) => ws.send(JSON.stringify(o));
  await new Promise((ok, no) => {
    ws.on("error", no); ws.on("open", () => send({ type: "register", code: CODE.code, secret: CODE.secret, name: "Test PC" }));
    ws.on("message", async (raw) => {
      const m = JSON.parse(raw); if (m.type === "registered") return ok(); if (m.type === "error") return no(new Error(m.error)); if (m.type !== "req") return;
      let q; try { q = box.openRequest(m); } catch (e) { return send({ type: "fail", id: m.id, error: e.message }); }
      let n = 0; const reply = (f) => send({ type: "chunk", id: m.id, data: box.seal(q.key, JSON.stringify(f), `${q.rid}:${n++}`) + "\n" }); send({ type: "head", id: m.id, status: 200, contentType: "text/plain; charset=utf-8" });
      let s, out; if (q.guest) [s, out] = [403, { error: "Not available in guest mode" }]; else if (q.path === "/pc/info") [s, out] = [200, { mac: "", name: "Test PC" }]; else if (q.path === "/pc/shortcuts") { try { [s, out] = await shortcuts.handle(q.method, q.body); } catch (e) { [s, out] = [500, { error: e.message }]; } } else [s, out] = [404, { error: "unknown" }];
      reply({ k: "m", s, c: "application/json" }); reply({ k: "d", d: JSON.stringify(out) }); reply({ k: "e" }); send({ type: "end", id: m.id });
    });
  });
}
const stop = async () => { ws?.close(); server?.kill(); await wait(400); fs.rmSync(dir, { recursive: true, force: true }); };

if (process.argv.includes("--kotlin")) (async () => {
  await start(); const gradle = process.env.GRADLE || "gradle", args = [":shortcuts:testDebugUnitTest", "--tests", "*CoreTest*", "--rerun", "--console=plain", "-q"];
  const p = spawn(gradle, args, { cwd: path.join(__dirname, "../android"), shell: true, stdio: "inherit", env: { ...process.env, SHORTCUTS_PC: `http://127.0.0.1:${port}|${FULL}` } });
  p.on("close", async (c) => { await stop(); console.log(c ? "FAILED" : "the phone's own client talks to the PC"); process.exit(c); });
})().catch((e) => { console.error(e); server?.kill(); process.exit(1); });
else {
  const test = require("node:test"); test.before(start); test.after(stop);
  const post = async (o) => { const [s, j] = await shortcuts.handle("POST", JSON.stringify(o)); return [s, j]; };
  test("steps from a phone run at once, one after the other", async () => {
    const t = Date.now(); assert.deepEqual(await post({ action: "do", steps: [{ kind: "wait", arg: "0.1" }, { kind: "wait", arg: "0" }] }), [200, { ok: true }]); assert.ok(Date.now() - t < 5000);
    assert.equal((await post({ action: "do", steps: [] }))[0], 400); assert.equal((await post({ action: "do" }))[0], 400); assert.equal((await post({ action: "do", steps: [{ kind: "format", arg: "C:" }] }))[0], 400);
    assert.equal((await post({ action: "do", steps: [{ kind: "pdnd", arg: "on" }] }))[0], 400);                      // phone steps have no business on the PC
  });
  test("through the server, encrypted; a guest and a wrong code can do nothing", async () => {
    const ask = async (key, o) => { const rid = crypto.randomUUID(), r = await fetch(`http://127.0.0.1:${port}/relay/${CODE.code}/e2e`, { method: "POST", body: box.seal(key, JSON.stringify({ id: rid, t: Date.now(), ...o }), "req") }); return [r.status, await r.text(), rid]; };
    const k = (x) => crypto.pbkdf2Sync(x, "burrow-e2e-v1|" + CODE.code, 600000, 32, "sha256"), first = (key, [, t, rid], n = 0) => JSON.parse(box.unseal(key, t.trim().split("\n")[n], `${rid}:${n}`));
    const owner = await ask(k(CODE.key), { method: "GET", path: "/pc/shortcuts", body: "" }); assert.equal(first(k(CODE.key), owner).s, 200); assert.ok(!owner[1].includes("items"));
    const guest = await ask(k(CODE.guestKey), { method: "POST", path: "/pc/shortcuts", body: '{"action":"do","steps":[{"kind":"lock"}]}' }); assert.equal(first(k(CODE.guestKey), guest).s, 403);
    const wrong = await ask(k("ZZZZ9999"), { method: "GET", path: "/pc/info", body: "" }); assert.match(wrong[1], /Wrong code/);
  });
}
