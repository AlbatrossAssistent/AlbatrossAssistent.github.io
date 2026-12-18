// Settings → Storage on the host (host/storage.js): the list of places, sizes, and opening only places from the list.
//   node --test test/storage.js
const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), path = require("path"), os = require("os");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mb-storage-"));
process.env.ALBATROSS_DATA = path.join(tmp, "host");
process.env.ALB_SONG_DIR = path.join(tmp, "songs");
// everything else in the temp folder too: the test must not count this PC's real (huge) model folders
process.env.LOCALAPPDATA = path.join(tmp, "local"); process.env.ALBATROSS_FILES = path.join(tmp, "files");
process.env.COMFY_DIR = path.join(tmp, "comfy"); process.env.OLLAMA_MODELS = path.join(tmp, "ollama"); process.env.ALBATROSS_CHATS = path.join(tmp, "chats");
fs.mkdirSync(process.env.OLLAMA_MODELS, { recursive: true });
fs.mkdirSync(path.join(tmp, "host", "vaults", "x"), { recursive: true });
fs.writeFileSync(path.join(tmp, "host", "host-code.json"), "x".repeat(100));
fs.writeFileSync(path.join(tmp, "host", "vaults", "x", "a.mbvault"), "y".repeat(5000));
const storage = require("../host/storage");

test("every place has a name, a group and a full path, and no id twice", () => {
  const ps = storage.places();
  assert.ok(ps.length >= 15);
  assert.equal(new Set(ps.map((p) => p.id)).size, ps.length);
  for (const p of ps) { assert.ok(p.title && p.group && p.what, p.id); assert.ok(path.isAbsolute(p.path), p.id); }
  assert.equal(ps.find((p) => p.id === "songs").path, path.join(tmp, "songs"));
});

test("sizes: a folder counts everything in it, host data only its own files (its folders are listed on their own)", async () => {
  storage.list();
  let l; for (let i = 0; i < 100; i++) { l = storage.list(); if (l.places.every((p) => !p.exists || p.bytes != null)) break; await new Promise((r) => setTimeout(r, 100)); }
  const get = (id) => l.places.find((p) => p.id === id);
  assert.equal(get("vaults").bytes, 5000);
  assert.equal(get("vaults").files, 1);
  assert.equal(get("host").bytes, 100, "host data must not count the vaults inside it a second time");
  assert.equal(get("songs").exists, false);
  assert.ok(!l.disk || l.disk.total > 0);
});

test("open takes only an id from the list, never a path", () => {
  assert.equal(storage.open("C:\\Windows")[0], 404);
  assert.equal(storage.open("../../")[0], 404);
  assert.equal(storage.open("")[0], 404);
  assert.equal(storage.open("songs")[0], 404, "a folder that isn't there yet");
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
