"use strict";
// After an update the desktop helper of the old version must not stay: its folder (with remotedesk.ps1) is removed later, and remote
// desktop then only said "Remote desktop stopped on the PC" (host/pcdesk.js, host/desktop.js).
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { current } = require("../host/pcdesk.js");
const HOST = path.join(__dirname, "..", "host"), src = fs.readFileSync(path.join(HOST, "desktop.js"), "utf8");
test("only the helper of this very version folder is kept", () => {
  const v = Number(/cmd === "ping"\) return \{[^}]*v: (\d+)/.exec(src)[1]);
  assert.equal(current({ ok: true, v, dir: HOST }), true);
  assert.equal(current({ ok: true, v, dir: path.join(HOST, "..", "..", "1.0.255-1", "host") }), false);
  assert.equal(current({ ok: true, v }), false);                  // helpers from before this check
  assert.equal(current({ ok: true, v: v - 1, dir: HOST }), false);
});
test("the helper tells its folder, and steps aside when its script is gone", () => {
  assert.match(src, /cmd === "ping"\) return \{[^}]*dir: __dirname/);
  assert.match(src, /existsSync\(path\.join\(__dirname, "remotedesk\.ps1"\)\)\) process\.exit\(0\)/);
});
test("VS Code is started by the helper on the signed-in desktop, never by the host", () => {
  const remote = fs.readFileSync(path.join(HOST, "remotedesk.js"), "utf8");
  assert.match(remote, /pcDesk\.call\(def\.start\)/);
  assert.doesNotMatch(remote, /spawn\(|Code\.exe/);
  assert.match(src, /cmd === "vscode"\)/);
  assert.match(src, /delete env\.ELECTRON_RUN_AS_NODE/);
});
