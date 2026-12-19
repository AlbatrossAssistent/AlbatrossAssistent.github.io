"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { launch, connect, handle } = require("../host/sunline");
const url = "https://drive.example.ts.net:8443";
const wait = async () => {};
const network = async () => url;
const page = () => new Response("<title>Sunline 2 · Drive</title>");
const json = (body, headers) => new Response(JSON.stringify(body), { headers });
test("connects a stopped Tailscale client without changing preferences", async () => {
  const calls = [];
  const name = "drive.example.ts.net.";
  const address = await connect(async args => {
    calls.push(args);
    return JSON.stringify({ BackendState: calls.length > 2 ? "Running" : "Stopped", Self: { DNSName: name } });
  }, wait);
  assert.equal(address, url);
  assert.deepEqual(calls, [["status", "--json"], ["up"], ["status", "--json"]]);
  await assert.rejects(connect(async () => '{"BackendState":"NeedsLogin"}', wait), /Sign in/);
  assert.equal((await handle("GET"))[0], 405);
});
test("starts once, waits for private HTTPS, and keeps PC privileges local", async () => {
  let starts = 0, tries = 0;
  const request = async (target, options) => {
    assert.equal(options.redirect, "error");
    if (target === url + "/") {
      assert.equal(options.headers, undefined);
      if (!tries++) throw Error();
      return page();
    }
    const local = "http://127.0.0.1:8077";
    if (target === local + "/") {
      if (!starts) throw Error();
      return page();
    }
    assert.equal(options.headers.Origin, local);
    if (target === local + "/join") return json({ local: true }, { "Set-Cookie": "sunline=" + "a".repeat(64) + "; HttpOnly" });
    assert.equal(target, local + "/pair");
    assert.ok(options.headers.Cookie);
    return json({ url, code: "12345678" });
  };
  const result = await launch({ network, request, wait, start() { starts++; return {}; } });
  assert.equal(starts, 1);
  assert.equal(tries, 2);
  assert.deepEqual(Object.keys(result), ["url", "code"]);
  await assert.rejects(launch({ network: async () => "https://another.example.ts.net:8443", request, wait }), /does not match/);
});
test("never replaces a different server on the game port", async () => {
  await assert.rejects(launch({ network, request: async () => new Response("Different host"), start: assert.fail }), /another application/);
});
