const test = require("node:test");
const assert = require("node:assert/strict");
const { fix, ollamaIssues } = require("../host/health");

test("PC Health reloads only the advertised long-context model and verifies its placement", async t => {
  const big = { name: "test:27b", size: 14.4e9, size_vram: 10.2e9, context_length: 131072 };
  const small = { ...big, context_length: 8192, size: 8.5e9, size_vram: 8.5e9 };
  const other = { ...big, name: "other:latest" };
  let loaded = [other, big], loads = 0;
  t.mock.method(global, "fetch", async (url, opts) => {
    if (url.endsWith("/api/ps")) return Response.json({ models: loaded });
    assert.ok(url.endsWith("/api/generate"));
    const body = JSON.parse(opts.body);
    assert.equal(body.model, big.name);
    assert.equal(body.options.num_ctx, 8192);
    assert.equal(body.prompt, undefined);
    loads++;
    loaded = [other, small];
    return Response.json({ done: true });
  });
  const [issue] = ollamaIssues({ models: [big] });
  assert.match(issue.detail, /14\.4 GB.*131,072 tokens.*10\.2 GB.*4\.2 GB/);
  assert.match((await fix(issue.fix.id)).done, /8\.5 GB on GPU, 0\.0 GB in system RAM/);
  await fix(issue.fix.id);
  loaded = [other];
  await fix(issue.fix.id);
  assert.equal(loads, 1);
  assert.deepEqual(ollamaIssues({ models: [small, { ...big, size_vram: undefined }] }), []);
});
