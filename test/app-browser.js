// Moonbase Browser's link to the host (host/appbrowser.js): only a program on this PC with the key gets in, and requests reach it.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), os = require("os"), path = require("path");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "appbrowser-"));
process.env.LOCALAPPDATA = TMP;
process.env.ALBATROSS_APPBROWSER_PORT = "47591";
const WebSocket = require("ws");
const link = require("../host/appbrowser");

const open = (headers) => new Promise((res) => {
  const ws = new WebSocket("ws://127.0.0.1:47591", { headers });
  const msgs = [];
  ws.on("message", (m) => msgs.push(JSON.parse(m)));
  ws.on("open", () => res({ ws, msgs, ok: true }));
  ws.on("error", () => res({ ws, msgs, ok: false }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("Moonbase Browser link", async (t) => {
  link.listen(() => {});
  await sleep(100);
  const key = fs.readFileSync(link.KEY_FILE, "utf8").trim();
  assert.match(key, /^[a-f0-9]{64}$/);

  await t.test("a web page (with an Origin) can't connect", async () => {
    const c = await open({ Origin: "https://example.com" });
    assert.strictEqual(c.ok, false);
  });
  await t.test("a wrong key is turned away", async () => {
    const c = await open();
    c.ws.send(JSON.stringify({ type: "hello", key: "0".repeat(64) }));
    await sleep(150);
    assert.deepStrictEqual(c.msgs, [{ type: "denied" }]);
    assert.strictEqual(link.status().connected, false);
  });
  await t.test("the app with the key gets requests and answers them", async () => {
    const c = await open();
    c.ws.on("message", (raw) => { const m = JSON.parse(raw); if (m.id && m.type === "cdp") c.ws.send(JSON.stringify({ id: m.id, ok: true, result: { echo: m.method } })); });
    c.ws.send(JSON.stringify({ type: "hello", key, version: "test", open: true, tab: { id: 7, title: "T", url: "https://a.test/" }, tabs: [{ id: 7, title: "T", url: "https://a.test/" }] }));
    await sleep(150);
    assert.ok(c.msgs.some((m) => m.type === "welcome"));
    assert.strictEqual(link.status().connected, true);
    assert.strictEqual(link.status().tab.id, 7);
    assert.deepStrictEqual(await link.driver.send("Page.reload", {}), { echo: "Page.reload" });
    c.ws.send(JSON.stringify({ type: "state", paused: true, open: true, tab: { id: 7 }, tabs: [] }));
    await sleep(100);
    await assert.rejects(link.driver.send("Page.reload", {}), /paused/);
    c.ws.close();
  });
});
test.after(() => setTimeout(() => process.exit(0), 50));
