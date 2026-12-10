// Direct connections (peer to peer): the device's end (the "direct connection" part of public/app.js) and the PC's end
// (desktop/direct.html) in one headless Chrome, over a real WebRTC data channel. The Windows app's hand-off to the host is
// replaced by a stand-in that answers each request with the request turned around, so no host or server is involved.
//   node test/direct-channel.js
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os");
const { spawn } = require("child_process");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const CHROME = process.env.CHROME || [
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium-browser", "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((p) => fs.existsSync(p));

const app = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8").replace(/\r\n/g, "\n");
const a = app.indexOf("// ---------- direct connection (peer to peer) ----------"), b = app.indexOf("\nfunction setStatus(", a);
const deviceEnd = app.slice(a, b);
const pcEnd = fs.readFileSync(path.join(__dirname, "../desktop/direct.html"), "utf8").match(/<script>([\s\S]*?)<\/script>/)[1];

const PAGE = `<!doctype html><meta charset="utf-8"><pre id="o">waiting</pre><span id="statusText">Remotely connected · PC</span>
<script>
// the Windows app (desktop/direct.js), standing in: answers with the request reversed, in three pieces
const aborted = [], asked = [];
let out = null;
const later = (f, ms) => setTimeout(f, ms || 5);
window.directApp = {
  onOut: (fn) => { out = fn; },
  pressure() {}, log() {},
  abort: (id) => aborted.push(id),
  request(id, body) {
    asked.push(body.length);
    if (body.startsWith("DOWN")) return later(() => out("f", id, 503, "The Albatross host isn't running on the PC"));
    if (body.startsWith("NOPE")) return later(() => out("f", id, 403, "Wrong code"));
    if (body.startsWith("SLOW")) return later(() => out("h", id, 200));
    const r = [...body].reverse().join(""), n = Math.ceil(r.length / 3);
    later(() => { out("h", id, 200); out("d", id, r.slice(0, n)); later(() => { out("d", id, r.slice(n, 2 * n)); out("d", id, r.slice(2 * n)); out("e", id); }); });
  },
};
</script>
<script>${pcEnd}</script>
<script>
const $ = (s) => document.querySelector(s), te = new TextEncoder(), CODE_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
let connected = true;
const S = { conn: { mode: "remote", code: "TEST-CODE-0000-0001" } };
// the one message through the server: the offer, answered by the PC's end on this page
async function e2eFetch(path, opts) {
  if (path !== "/direct/offer" || !opts.relay) throw new Error("only the offer may go through the server");
  return new Response(JSON.stringify({ sdp: await answerOffer(JSON.parse(opts.body).sdp, null) }), { status: 200 });
}
${deviceEnd}
(async () => {
  const R = {};
  const until = async (f, ms) => { const end = Date.now() + ms; while (!f() && Date.now() < end) await new Promise((r) => setTimeout(r, 50)); return f(); };
  const text = async (p) => { const r = await p; return [r.status, await r.text()]; };
  try {
    directStart();
    R.ready = await until(directReady, 15000);
    R.mark = $("#statusText").textContent;
    const big = "x".repeat(40000) + "middle" + "y".repeat(60000);
    R.big = (await text(directFetch(big, null, false)))[1] === [...big].reverse().join("");
    const many = await Promise.all(["one", "two", "three", "four", "five"].map((s) => text(directFetch(s, null, true))));
    R.many = many.map((m) => m[1]).join(",");
    R.refused = await text(directFetch("NOPE", null, false));
    const ac = new AbortController(), slow = directFetch("SLOW", ac.signal, true);
    const r = await slow; const rd = r.body.getReader(); const p = rd.read().catch((e) => e.name);
    ac.abort(); R.abort = await p; await until(() => aborted.length, 2000); R.aborted = aborted.length;
    R.down = await directFetch("DOWN", null, false).then(() => "resolved", (e) => "retry=" + e.retry);
    R.afterDown = directReady();
    R.unmark = $("#statusText").textContent;
    p2p.nextTry = 0; directStart();
    R.again = await until(directReady, 15000);
    S.conn.code = "TEST-CODE-0000-0002";
    R.otherCode = directReady();
  } catch (e) { R.error = String(e && e.stack || e); }
  o.textContent = JSON.stringify(R);
  fetch("/done", { method: "POST", body: o.textContent });
})();
</script>`;

test("a device and the PC talk over a direct channel, and fall back when the PC's host is down", { skip: !CHROME && "no Chrome" }, async () => {
  let finished; const result = new Promise((r) => (finished = r));
  const server = http.createServer((req, res) => {
    if (req.url === "/done") { let t = ""; req.on("data", (c) => (t += c)); req.on("end", () => { res.end(); finished(t); }); return; }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(PAGE);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), "albatross-direct-"));
  const args = ["--headless=new", "--disable-gpu", "--no-sandbox", `--user-data-dir=${prof}`, `http://127.0.0.1:${server.address().port}/`];
  const ch = spawn(CHROME, args, { stdio: "ignore" });
  const out = await Promise.race([result, new Promise((r) => setTimeout(() => r("{\"error\":\"the page didn't finish in 60 seconds\"}"), 60000))]);
  ch.kill();
  await new Promise((r) => (ch.exitCode !== null ? r() : ch.on("close", r)));
  server.close(); try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
  const R = JSON.parse(out);
  assert.equal(R.error, undefined);
  assert.equal(R.ready, true, "the channel opens");
  assert.match(R.mark, / · direct$/);
  assert.equal(R.big, true, "100 KB each way arrives whole");
  assert.equal(R.many, "eno,owt,eerht,ruof,evif", "requests at the same time don't mix");
  assert.equal(R.refused[0], 403);
  assert.match(R.refused[1], /Wrong code/);
  assert.equal(R.abort, "AbortError");
  assert.equal(R.aborted, 1, "stopping a request stops it on the PC");
  assert.equal(R.down, "retry=true", "the host being down sends the request through the server instead");
  assert.equal(R.afterDown, false);
  assert.doesNotMatch(R.unmark, /direct/);
  assert.equal(R.again, true, "a new channel can be made");
  assert.equal(R.otherCode, false, "a channel isn't used for another code");
});
