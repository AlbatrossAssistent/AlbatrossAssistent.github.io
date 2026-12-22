// A finished answer must not stay "loading" when its connection dies silently (a phone slept, the network switched).
// Runs the page's real jobApi against a fake PC whose first connection goes quiet and never closes.
const fs = require("fs"), path = require("path"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8").replace(/\r\n/g, "\n");
const start = src.indexOf("async function jobApi(");
const end = src.indexOf("\n}\n", start) + 2;
assert(start > 0 && end > start, "jobApi not found in app.js");
// 25 s of silence in the page; 300 ms here so the test is quick
const real = src.slice(start, end);
assert(real.includes("setTimeout(quit, 25e3)"), "the reader has no silence watchdog");

function page(quiet) {
  const code = real.replace(/25e3/g, String(quiet));
  const listeners = new Set();
  const document = { hidden: false, addEventListener: (t, f) => t === "visibilitychange" && listeners.add(f), removeEventListener: (t, f) => listeners.delete(f) };
  const lines = ['{"message":{"content":"Hel"}}', '{"message":{"content":"lo"}}', '{"done":true}'];
  const calls = [];
  const enc = new TextEncoder();
  // first attach: one line, then silence forever (a dead connection). Later attaches: the rest and the end marker.
  const pcStream = async (p, body, signal) => {
    calls.push(body.from);
    const first = calls.length === 1;
    return new Response(new ReadableStream({
      start(c) {
        if (first) { c.enqueue(enc.encode(lines[0] + "\n")); signal.addEventListener("abort", () => c.error(new DOMException("Aborted", "AbortError"))); return; }
        c.enqueue(enc.encode(lines.slice(body.from).join("\n") + '\n{"_end":true}\n')); c.close();
      },
    }));
  };
  const env = { S: {}, jobsBadUntil: 0, myJobs: new Set(), current: { id: "c1" }, document, pcStream, sleepMs: (ms) => new Promise((r) => setTimeout(r, ms)),
    pcCall: async (p) => (p === "/jobs/start" ? { id: "job1" } : {}), api: () => { throw new Error("should use a job"); } };
  const jobApi = new Function(...Object.keys(env), code + "\nreturn jobApi;")(...Object.values(env));
  return { jobApi, calls, document, wake: () => { for (const f of [...listeners]) f(); } };
}
async function read(res) { return (await res.text()).trim().split("\n").map((l) => JSON.parse(l)); }

(async () => {
  // 1. a silent connection is dropped and the reader attaches again from the last line it got
  let p = page(300), t0 = Date.now();
  let out = await read(await p.jobApi("/api/chat", { model: "m" }));
  assert.deepStrictEqual(out.map((o) => o.message?.content || "").join(""), "Hello");
  assert.deepStrictEqual(p.calls, [0, 1], "should reattach from line 1");
  assert(Date.now() - t0 < 3000, "took too long to notice the dead connection");
  console.log("PASS silent connection reattached after", Date.now() - t0, "ms");

  // 2. coming back to the app attaches again at once, without waiting for the watchdog
  p = page(25e3); t0 = Date.now();
  const res = await p.jobApi("/api/chat", { model: "m" });
  const got = read(res);
  await new Promise((r) => setTimeout(r, 1600));   // the app was in the background; now it is shown again
  p.wake();
  out = await got;
  assert.strictEqual(out.map((o) => o.message?.content || "").join(""), "Hello");
  assert(Date.now() - t0 < 4000, "returning to the app should not wait for the 25 s watchdog");
  console.log("PASS answer completed", Date.now() - t0, "ms after start, on returning to the app");
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
