const test = require("node:test");
const assert = require("node:assert/strict");
const { readTabConsole } = require("../extension/console-log");
const { websiteLogs } = require("../host/website-logs");

test("the DevTools panel evaluates a submitted expression only in the inspected website", async () => {
  const command = { value: "document.title" }, output = {}, button = {};
  let submit, inspectedUrl = "https://example.test/fixture";
  const form = { addEventListener: (_, cb) => { submit = cb; }, querySelector: () => button };
  const calls = [];
  const chrome = { runtime: {}, devtools: { network: { onNavigated: { addListener() {} } }, inspectedWindow: {
    eval(expr, opts, reply) {
      calls.push([expr, opts.frameURL]);
      reply(expr === "location.href" ? inspectedUrl : "Fixture title", {});
    }
  } } };
  const document = { querySelector: selector => ({ form, "#result": output, "#command": command })[selector] };
  require("node:vm").runInNewContext(require("node:fs").readFileSync(require.resolve("../extension/console-panel.js"), "utf8"), { chrome, document, URL });
  await submit({ preventDefault() {}, isTrusted: false });
  assert.equal(calls.length, 0);
  await submit({ preventDefault() {}, isTrusted: true });
  assert.deepEqual(calls, [["location.href", undefined], ["document.title", inspectedUrl]]);
  assert.equal(output.textContent, "Fixture title");
  inspectedUrl = "chrome://extensions/";
  await submit({ preventDefault() {}, isTrusted: true });
  assert.equal(calls.length, 3);
  assert.match(output.textContent, /regular website/);
});

test("tab diagnostics only replay the main document and clear messages on navigation", async () => {
  const frame = { id: "main", url: "https://example.test/page", loaderId: "first" };
  let dispatch, navigate = false, disabled = 0;
  const subscribe = handler => { dispatch = handler; return () => { dispatch = null; }; };
  async function send(method) {
    if (method === "Page.getFrameTree") return { frameTree: { frame: { ...frame } } };
    if (method === "Runtime.disable") { disabled++; return; }
    assert.equal(method, "Runtime.enable");
    for (const [id, frameId] of [[1, "main"], [2, "subframe"]]) {
      dispatch("Runtime.executionContextCreated", { context: { id, auxData: { isDefault: true, frameId } } });
      dispatch("Runtime.consoleAPICalled", { executionContextId: id, type: "warn", args: [{ type: "string", value: "password=example" }] });
    }
    dispatch("Runtime.exceptionThrown", { exceptionDetails: { executionContextId: 1, lineNumber: 2, text: "Error" } });
    if (navigate) frame.loaderId = "second";
  }
  const result = await readTabConsole(send, subscribe);
  assert.deepEqual(result.entries, [{ level: "warn", message: "password=[redacted]" }, { level: "error", message: "Error (line 3)" }]);
  navigate = true;
  await assert.rejects(readTabConsole(send, subscribe), /page changed/);
  assert.equal(dispatch, null);
  assert.equal(disabled, 2);
});

test("backend logs request only the configured Render service and redact credentials", async t => {
  const vars = { RENDER_API_KEY: "test-key", RENDER_OWNER_ID: "test-owner", RENDER_SERVICE_ID: "test-service" };
  for (const [key, value] of Object.entries(vars)) {
    const previous = process.env[key];
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
    process.env[key] = value;
  }
  t.mock.method(global, "fetch", async (url, options) => {
    const u = new URL(url);
    assert.equal(u.origin, "https://api.render.com");
    assert.equal(u.searchParams.get("resource"), vars.RENDER_SERVICE_ID);
    assert.equal(options.headers.Authorization, "Bearer test-key");
    return { ok: true, json: async () => ({ logs: [{ timestamp: "now", message: "Bearer example" }] }) };
  });
  assert.deepEqual((await websiteLogs("backend")).entries, ["now Bearer [redacted]"]);
  delete process.env.RENDER_API_KEY;
  await assert.rejects(websiteLogs("backend"), /RENDER_API_KEY/);
  await assert.rejects(websiteLogs("https://example.test"), /Choose deployment or backend/);
});
