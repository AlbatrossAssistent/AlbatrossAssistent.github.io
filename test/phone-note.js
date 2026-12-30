"use strict";
// Messages from the PC to the phone (host/phonenote.js, PcNotes.kt): a real server and the real PC part, in a folder of their own.
//   node --test test/phone-note.js
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto"), net = require("net"), { spawn } = require("child_process"), assert = require("node:assert/strict"), { test, before, after } = require("node:test");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "phone-note-")); process.env.ALBATROSS_DATA = dir;
const pn = require("../host/phonenote"), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (t) => crypto.createHash("sha256").update(t).digest();
let server, link, base;
// what the phone does
const boxId = () => sha("albatross-notes-id:" + link).toString("hex").slice(0, 40);
async function phone() {
  const r = await fetch(`${base}/box/${boxId()}`); if (r.status !== 200) return null;
  const raw = (await r.json()).data, [iv, s] = raw.split(".").map((x) => Buffer.from(x, "base64")), d = crypto.createDecipheriv("aes-256-gcm", sha("albatross-notes-key:" + link), iv);
  d.setAuthTag(s.subarray(-16)); return { raw, notes: JSON.parse(Buffer.concat([d.update(s.subarray(0, -16)), d.final()]).toString()).notes };
}
const send = async (o) => { const [s, j] = await pn.handle("POST", JSON.stringify(o)); return { s, j }; };
before(async () => {
  const port = await new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
  base = `http://127.0.0.1:${port}`; link = `${base}/hook/TEST-ABCD/${"k".repeat(32)}`;
  server = spawn(process.execPath, [path.join(__dirname, "../server.js")], { env: { ...process.env, PORT: String(port), PEOPLE_DIR: dir, OLLAMA_API_KEY: "" }, stdio: "ignore", windowsHide: true });
  for (let i = 0; i < 100 && !(await fetch(base + "/version").then((r) => r.ok, () => false)); i++) await wait(100);
  pn.start({ link: () => link });
});
after(() => { server?.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test("a message waits encrypted until the phone says it arrived", async () => {
  assert.equal(await phone(), null);
  const { s, j } = await send({ title: "Done", text: "Alle Updates sind fertig ✓" }); assert.equal(s, 200); assert.equal(j.ok, true);
  const p = await phone(); assert.equal(p.notes.length, 1); assert.equal(p.notes[0].id, j.id); assert.equal(p.notes[0].text, "Alle Updates sind fertig ✓");
  assert.ok(!p.raw.includes("Updates") && !p.raw.includes("TEST-ABCD"));
  await send({ text: "second" }); assert.deepEqual((await phone()).notes.map((n) => n.text), ["Alle Updates sind fertig ✓", "second"]);
  pn.seen(j.id); await wait(300);
  assert.deepEqual((await phone()).notes.map((n) => n.text), ["second"]);
  const [, v] = await pn.handle("GET"); assert.ok(v.notes[0].seen > 0); assert.equal(v.notes[1].seen, 0);
  await send({ action: "clear" }); assert.deepEqual((await phone()).notes, []);
});
test("bad input is refused, long input is cut", async () => {
  assert.equal((await send({ text: "  " })).s, 400); assert.equal((await pn.handle("POST", "{x"))[0], 400); assert.equal((await pn.handle("POST", "null"))[0], 400); assert.equal((await pn.handle("DELETE", ""))[0], 405);
  await send({ title: "t".repeat(300), text: "x".repeat(5000) }); const n = (await phone()).notes[0]; assert.equal(n.title.length, 80); assert.equal(n.text.length, 500);
  assert.equal(pn.seen("nope")[0], 200); await send({ action: "clear" });
});
test("the link of the shortcuts carries the phone's answer, and only with the right key", async () => {
  const sc = require("../host/shortcuts"); sc.start({ note() {}, hookBase: () => base + "/hook/TEST-ABCD/" });
  const { j } = await send({ text: "hi" }), key = sc.glucoLink().split("/").pop();
  assert.equal((await sc.hook(`wrong/seen/${j.id}`, "POST", "{}"))[0], 403); assert.equal((await pn.handle("GET"))[1].notes.at(-1).seen, 0);
  assert.equal((await sc.hook(`${key}/seen/${j.id}`, "POST", "{}"))[0], 200); assert.ok((await pn.handle("GET"))[1].notes.at(-1).seen > 0);
});
test("no server: it says so instead of claiming it was sent", async () => {
  const good = link; link = "http://127.0.0.1:9/hook/TEST-ABCD/" + "k".repeat(32);
  const { j } = await send({ text: "later" }); assert.equal(j.ok, false); assert.ok(j.error); link = good; await send({ action: "clear" });
});
