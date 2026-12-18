// The relay server (server.js) against requests meant to break it or misuse it.   node --test test/server-safety.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const WebSocket = require("ws");

const PORT = 48000 + Math.floor(Math.random() * 900);
const BASE = "http://127.0.0.1:" + PORT;
let srv;
test.before(async () => {
  srv = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], { env: { ...process.env, PORT: String(PORT), PEOPLE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "relay-")), OLLAMA_API_KEY: "" }, stdio: "ignore" });
  for (let i = 0; i < 100; i++) { try { await fetch(BASE + "/version"); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error("the server didn't start");
});
test.after(() => srv && srv.kill());
const alive = async () => (await fetch(BASE + "/version")).status === 200;
const code = () => { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", c = Array.from(crypto.randomBytes(8), (b) => A[b % 32]).join(""); return c.slice(0, 4) + "-" + c.slice(4); };
// a made-up PC on the relay: answers every request with what answer() gives
function fakePC(answer) {
  return new Promise((ok) => {
    const c = code(), ws = new WebSocket(`ws://127.0.0.1:${PORT}/host`);
    ws.on("open", () => ws.send(JSON.stringify({ type: "register", code: c, secret: "s".repeat(32), name: "fake" })));
    ws.on("message", (raw) => {
      const m = JSON.parse(raw);
      if (m.type === "registered") ok({ ws, code: c, reg: m });
      if (m.type === "req") for (const x of answer(m)) ws.send(typeof x === "string" ? x : JSON.stringify(x));
    });
  });
}

test("a broken address doesn't stop the server", async () => {
  for (const p of ["/%E0%A4%A", "/%", "/relay/%ZZ/api/tags", "/..%2f..%2fserver.js", "/%2e%2e/server.js"]) {
    const r = await fetch(BASE + p).catch(() => null);
    assert.ok(r && r.status >= 400 && r.status < 500, p + " → " + (r && r.status));
    assert.ok(await alive(), "the server stopped after " + p);
  }
});

test("the website's own files have the right type (the PDF reader is a JavaScript module: .mjs)", async () => {
  for (const [f, type] of [["/app.js", /javascript/], ["/vendor/pdfjs/pdf.min.mjs", /javascript/], ["/app.css", /text\/css/]]) {
    const r = await fetch(BASE + f); await r.arrayBuffer();
    assert.equal(r.status, 200, f); assert.match(r.headers.get("content-type") || "", type, f);
  }
});

test("a PC can't make the relay show a web page", async () => {
  const pc = await fakePC((m) => [{ type: "head", id: m.id, status: 200, contentType: "text/html" }, { type: "chunk", id: m.id, data: "<script>alert(1)</script>" }, { type: "end", id: m.id }]);
  const r = await fetch(`${BASE}/relay/${pc.code}/api/tags`);
  assert.equal(r.headers.get("content-type"), "application/json");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.match(r.headers.get("content-security-policy") || "", /sandbox/);
  const ok = await fakePC((m) => [{ type: "head", id: m.id, status: 200, contentType: "application/x-ndjson" }, { type: "chunk", id: m.id, data: "{}\n" }, { type: "end", id: m.id }]);
  assert.equal((await fetch(`${BASE}/relay/${ok.code}/api/tags`)).headers.get("content-type"), "application/x-ndjson", "a stream should keep its type");
  pc.ws.close(); ok.ws.close();
});

test("odd messages from a PC don't stop the server", async () => {
  const pc = await fakePC(() => []);
  for (const m of ["null", "1", "\"x\"", "[]", JSON.stringify({ type: "chunk", id: 5, data: { x: 1 } }), JSON.stringify({ type: "head", id: null, status: "abc" })]) pc.ws.send(m);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(await alive());
  pc.ws.close();
});

test("the wrong-code lockout counts the real sender, not what he writes into X-Forwarded-For", async () => {
  let last;
  for (let i = 0; i < 32; i++) last = await fetch(`${BASE}/relay/${code()}/api/tags`, { headers: { "X-Forwarded-For": `10.0.${i}.1` } });
  assert.equal(last.status, 429, "a new X-Forwarded-For per try dodged the lockout");
});

test("wake-ups only go to public addresses, also when a name points somewhere private, and don't say which ports are open", async () => {
  const wake = (host) => fetch(BASE + "/power/wake", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mac: "AA-BB-CC-DD-EE-FF", host, port: 9 }) });
  // (8 wake-ups per 10 minutes from one sender: 7 here)
  for (const h of ["127.0.0.1", "localhost", "192.168.178.1", "172.20.0.1", "100.64.0.1", "::ffff:127.0.0.1"]) {
    const r = await wake(h);
    assert.equal(r.status, 400, h + " should be refused");
  }
  const r = await wake("1.1.1.1");
  const j = await r.json();
  assert.equal(r.status, 200);
  assert.ok(!("knock" in j), "the answer says whether the port was open");
});
