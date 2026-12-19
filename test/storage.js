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


// ---------- clean-up, moving, backup and restore ----------
const old = (f, days) => { const t = new Date(Date.now() - days * 86400e3); fs.utimesSync(f, t, t); };
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };

test("clean-up: only the jobs from the list, dry counts first, and only what the job is for goes", async () => {
  const { clean } = storage._test;
  assert.equal((await clean("files", "../../Windows", true))[0], 404);
  assert.equal((await clean("chats", "old-pictures", true))[0], 404, "a job of another place");
  const temp = path.join(tmp, "comfy", "ComfyUI", "temp");
  put(path.join(temp, "a.png"), "x".repeat(300)); put(path.join(temp, "sub", "b.png"), "x".repeat(200));
  const keep = put(path.join(tmp, "comfy", "ComfyUI", "output", "new.png"), "new");
  const gone = put(path.join(tmp, "comfy", "ComfyUI", "output", "old.png"), "old"); old(gone, 40);
  let [st, r] = await clean("comfy", "comfy-temp", true);
  assert.equal(st, 200); assert.deepEqual([r.files, r.bytes], [2, 500]);
  assert.ok(fs.existsSync(path.join(temp, "a.png")), "dry deletes nothing");
  [st, r] = await clean("comfy", "comfy-temp", false);
  assert.equal(r.files, 2); assert.ok(!fs.existsSync(path.join(temp, "a.png")) && !fs.existsSync(path.join(temp, "sub", "b.png")));
  [, r] = await clean("comfy", "comfy-output", true);
  assert.equal(r.files, 1, "only output older than 30 days");
  assert.ok(fs.existsSync(keep));
  // logs: only the ones set aside (.old), never the running ones
  const live = put(path.join(tmp, "host", "background.log"), "now"), aside = put(path.join(tmp, "host", "background.log.old"), "before");
  [, r] = await clean("host", "old-logs", false);
  assert.equal(r.files, 1); assert.ok(fs.existsSync(live) && !fs.existsSync(aside));
});

test("pictures older than 30 days are found in every space's Pictures folder, newer ones are not", async () => {
  const { scan, CLEAN } = storage._test, t = CLEAN.files[0];
  const files = path.join(tmp, "files");
  const a = put(path.join(files, "Pictures", "a.png"), "a"), b = put(path.join(files, "Accounts", "u1", "Pictures", "b.png"), "b");
  const c = put(path.join(files, "Guests", "Pictures", "c.png"), "c"), fresh = put(path.join(files, "Pictures", "fresh.png"), "f");
  const other = put(path.join(files, "Code", "old.js"), "o");
  for (const f of [a, b, c, other]) old(f, 31);
  const r = await scan(t);
  assert.deepEqual(r.files.map((f) => path.relative(files, f)).sort(), [path.join("Accounts", "u1", "Pictures", "b.png"), path.join("Guests", "Pictures", "c.png"), path.join("Pictures", "a.png")].sort());
  assert.ok(!r.files.includes(fresh) && !r.files.includes(other));
  assert.equal(t.bin, true, "your own pictures go to the Recycle Bin");
});

test("moving a big folder: copied, checked, the old path becomes a link to it, the program stopped once; and back again", { skip: process.platform !== "win32" }, async () => {
  const src = process.env.OLLAMA_MODELS, calls = [];
  put(path.join(src, "blobs", "sha-1"), "m".repeat(5000)); put(path.join(src, "manifests", "x", "latest"), "{}");
  const mover = { name: "Ollama models", stop: async () => calls.push("stop"), start: () => calls.push("start") };
  const to = path.join(tmp, "otherdrive", "Moonbase", "Ollama models");
  let [st, r] = await storage._test.startMove("ollama", "", () => {}, { to, mover, wait: true });
  assert.equal(st, 200, JSON.stringify(r));
  const m = storage._test.move;
  assert.equal(m.phase, "done", m.error); assert.deepEqual(calls, ["stop", "start"]);
  assert.ok(fs.lstatSync(src).isSymbolicLink(), "the old place is a junction");
  assert.equal(fs.realpathSync(src).toLowerCase(), to.toLowerCase());
  assert.equal(fs.readFileSync(path.join(src, "blobs", "sha-1"), "utf8").length, 5000, "readable through the old path");
  assert.ok(!fs.existsSync(src + ".moved-away") && !fs.existsSync(to + ".moving"), "no copies left behind");
  const l = storage.list().places.find((p) => p.id === "ollama");
  assert.equal(l.real.toLowerCase(), to.toLowerCase(), "the list says where it is now");
  // and back home: a real folder again, the other copy gone
  calls.length = 0;
  [st, r] = await storage._test.startMove("ollama", "", () => {}, { to: src, mover, wait: true });
  assert.equal(storage._test.move.phase, "done", storage._test.move.error);
  assert.ok(!fs.lstatSync(src).isSymbolicLink() && fs.statSync(src).isDirectory());
  assert.ok(!fs.existsSync(to));
  assert.equal(fs.readFileSync(path.join(src, "manifests", "x", "latest"), "utf8"), "{}");
  assert.deepEqual(calls, ["stop", "start"]);
});

test("a move that fails at the switch puts everything back and starts the program again", { skip: process.platform !== "win32" }, async () => {
  const src = process.env.OLLAMA_MODELS, calls = [], to = path.join(tmp, "otherdrive2", "models");
  // while it is stopped, something else takes the target's name: the switch can't happen
  const mover = { name: "x", stop: async () => { calls.push("stop"); put(path.join(to, "someone-elses.txt"), "keep me"); }, start: () => calls.push("start") };
  const [st] = await storage._test.startMove("ollama", "", () => {}, { to, mover, wait: true });
  assert.equal(st, 200);
  const m = storage._test.move;
  assert.equal(m.phase, "failed"); assert.ok(m.error);
  assert.ok(!fs.lstatSync(src).isSymbolicLink() && fs.readFileSync(path.join(src, "blobs", "sha-1"), "utf8").length === 5000, "the original is back where it was");
  assert.ok(!fs.existsSync(src + ".moved-away") && !fs.existsSync(to + ".moving"), "no half copies left");
  assert.equal(fs.readFileSync(path.join(to, "someone-elses.txt"), "utf8"), "keep me", "what was there is untouched");
  assert.deepEqual(calls, ["stop", "start"]);
});

test("backup and restore: one file; nothing is deleted, newer chats stay, a differing vault comes in next to yours; never the PC's code", { skip: process.platform !== "win32" }, async () => {
  const chats = process.env.ALBATROSS_CHATS;
  const c1 = put(path.join(chats, "accounts", "u1", "c1.json"), '{"title":"one"}'), c2 = put(path.join(chats, "c2.json"), '{"title":"two"}');
  old(c1, 2); old(c2, 2);
  const vault = path.join(tmp, "host", "vaults", "x", "a.mbvault");
  put(path.join(tmp, "host", "vaults", "_incoming", "upload.part"), "half");
  const device = { "burrow.settings": JSON.stringify({ theme: "dark", conn: { code: "SECRET-CODE" }, connections: [1] }), "burrow.connSecrets": '{"a":{"code":"SECRET"}}', "burrow.printer": '"lab"', "other.key": "x" };
  const b = await storage._test.backup(device);
  assert.ok(fs.existsSync(path.join(storage._test.BACKUPS, b.name)));
  assert.equal(b.parts.chats, 2); assert.equal(b.parts.vaults, 1, "the vault, not the half upload");
  assert.equal(storage.backups()[0].name, b.name);
  // later: a chat deleted, one changed (newer than the backup), the vault changed
  fs.rmSync(c1); fs.writeFileSync(c2, '{"title":"two, newer"}'); fs.writeFileSync(vault, "changed");
  const [st, r] = await storage._test.restore(b.name, true);
  assert.equal(st, 200, JSON.stringify(r));
  assert.equal(fs.readFileSync(c1, "utf8"), '{"title":"one"}', "the deleted chat is back");
  assert.equal(fs.readFileSync(c2, "utf8"), '{"title":"two, newer"}', "the newer chat stays");
  assert.equal(fs.readFileSync(vault, "utf8"), "changed", "your vault is never overwritten");
  assert.equal(fs.readFileSync(path.join(tmp, "host", "vaults", "x", "a (restored).mbvault"), "utf8"), "y".repeat(5000));
  assert.deepEqual(Object.keys(r.device).sort(), ["burrow.printer", "burrow.settings"]);
  assert.ok(!JSON.stringify(r.device).includes("SECRET"), "the PC's code is never in a backup");
  assert.equal(JSON.parse(r.device["burrow.settings"]).theme, "dark");
  // again: nothing new comes (the restored vault isn't doubled)
  const [, again] = await storage._test.restore(b.name, false);
  assert.deepEqual(again.got, { chats: 0, vaults: 0, tools: 0 }); assert.equal(again.device, null);
  assert.equal((await storage._test.restore("..\\..\\x.zip", false))[0], 404);
  assert.equal((await storage._test.restore("nope.zip", false))[0], 404);
});

test("the disk warning lists a drive only when it is low", () => {
  for (const d of storage.lowDisk()) { assert.ok(d.free < 10 * 2 ** 30 || d.free / d.total < 0.05); assert.equal(typeof d.full, "boolean"); }
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
