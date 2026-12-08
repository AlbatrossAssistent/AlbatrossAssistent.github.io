const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openBeam } = require("../host/beamchat");

test("PC chats survive restarts, deduplicate retries, and only expose each user's threads", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beam-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let handler = openBeam(dir);
  const call = (uid, action, data = {}) => handler("POST", uid, JSON.stringify({ action, name: uid, ...data }));
  assert.equal(call("", "list")[0], 401);
  for (const id of ["Ada", "Sam", "Jo"]) call(id, "list");
  assert.equal(call("Ada", "thread", { to: "stranger" })[0], 404);
  const message = { to: "Sam", id: "message-001", text: "Hello" };
  assert.equal(call("Ada", "send", message)[0], 200);
  assert.equal(call("Ada", "send", message)[1].messages.length, 1);
  handler = openBeam(dir);
  const list = uid => call(uid, "list")[1].users;
  assert.equal(list("Sam").find(u => u.id === "Ada").unread, 1);
  assert.ok(list("Jo").every(u => !u.unread && !u.updated));
  assert.deepEqual(call("Jo", "thread", { to: "Ada", from: "Sam" })[1].messages, []);
  assert.equal(call("Sam", "thread", { to: "Ada" })[1].messages[0].text, "Hello");
  assert.equal(list("Sam").find(u => u.id === "Ada").unread, 0);
  assert.equal(call("Ada", "send", { ...message, text: " " })[0], 400);
});
