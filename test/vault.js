// The Vault end to end: the browser's code (public/vault.js) against the PC's (host/vault.js) on a temporary folder.
//   node --test test/vault.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), path = require("path"), os = require("os"), vm = require("vm");

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "albatross-vault-"));
process.env.ALBATROSS_DATA = DATA;
const host = require("../host/vault.js");
test.after(() => fs.rmSync(DATA, { recursive: true, force: true }));

// the PC, as the website reaches it: the JSON goes through as text, errors come back as thrown messages
let space = "";
const sent = [];
async function pcCall(p, body) {
  const text = JSON.stringify(body || {});
  sent.push(text);
  const [status, out] = host.handle("POST", p, text, space);
  if (status !== 200) throw new Error(out.error || "HTTP " + status);
  return JSON.parse(JSON.stringify(out));
}
// the browser's file in a sandbox with the page helpers it uses (no page on screen: render() finds no #vaultPage)
function browser() {
  const ctx = { window: {}, crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, atob, Blob, URL, clearTimeout, setTimeout: (f, t) => { const h = setTimeout(f, t); h.unref(); return h; },
    $: () => null, esc: (s) => s, toast: () => {}, pcCall, addEventListener: () => {}, document: { body: { classList: { contains: () => false } } } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "public", "vault.js"), "utf8"), ctx);
  return ctx.window.Vault._test;
}
const bytes = (n, seed) => { const u = new Uint8Array(n); let x = seed; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; u[i] = x >>> 24; } return u; };
const fileOf = (name, u8, type = "application/octet-stream") => Object.assign(new Blob([u8], { type }), { name });
const same = async (blob, u8) => Buffer.compare(Buffer.from(await blob.arrayBuffer()), Buffer.from(u8)) === 0;

test("a vault keeps files encrypted on the PC and gives them back whole", async () => {
  const V = browser();
  await V.create("correct horse battery");
  const big = bytes((1 << 20) * 2 + 12345, 7), small = new TextEncoder().encode("my secret note: 4711"), empty = new Uint8Array(0);
  await V.addFiles([fileOf("tax 2026.pdf", big, "application/pdf"), fileOf("note.txt", small, "text/plain"), fileOf("empty.bin", empty)]);
  const files = V.state.V.files;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(files.map((f) => [f.name, f.size, f.pieces]))), [["tax 2026.pdf", big.length, 3], ["note.txt", small.length, 1], ["empty.bin", 0, 1]]);

  // what the PC holds: no names, no contents, no password, no key
  const dir = host.dirOf(space), all = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : all.push(fs.readFileSync(path.join(d, e.name))); };
  walk(dir);
  const disk = Buffer.concat(all);
  for (const s of ["tax 2026", "note.txt", "my secret note", "correct horse"]) assert.ok(!disk.includes(Buffer.from(s)), "the PC holds " + s);
  assert.ok(!disk.includes(Buffer.from(big.subarray(5000, 5064))), "the PC holds the file's bytes");
  assert.ok(!sent.some((t) => t.includes("correct horse")), "the password went to the PC");

  // a fresh browser: the right password opens it, a wrong one doesn't
  const W = browser();
  await assert.rejects(W.unlock("wrong password"), /isn't the vault password/);
  await W.unlock("correct horse battery");
  const got = W.state.V.files.find((f) => f.name === "tax 2026.pdf");
  assert.ok(await same(await W.readFile(got), big));
  assert.strictEqual(await (await W.readFile(W.state.V.files.find((f) => f.name === "note.txt"))).text(), "my secret note: 4711");
  assert.strictEqual((await W.readFile(W.state.V.files.find((f) => f.name === "empty.bin"))).size, 0);
});

test("without the unlocked key the PC refuses every change", async () => {
  const id = fs.readdirSync(host.dirOf(space)).find((n) => /^[a-f0-9]{32}$/.test(n));
  const deny = (op, body) => assert.rejects(pcCall("/pc/vault/" + op, body), /Unlock the vault first/);
  await deny("del", { id });
  await deny("wipe", {});
  await deny("put", { id, n: 0, data: Buffer.alloc(40).toString("base64"), token: "0".repeat(64) });
  await deny("setindex", { rev: 0, data: "AAAA" });
  await deny("rekey", { salt: "AAAAAAAAAAAAAAAAAAAAAA==", iter: 600000, wrapped: Buffer.alloc(60).toString("base64") });
  await assert.rejects(pcCall("/pc/vault/init", { salt: "AAAAAAAAAAAAAAAAAAAAAA==", iter: 600000, wrapped: Buffer.alloc(60).toString("base64"), auth: "0".repeat(64) }), /vault already/);
  assert.ok(fs.existsSync(path.join(host.dirOf(space), id)), "a file went away");
  await assert.rejects(pcCall("/pc/vault/get", { id: "../../x", n: 0 }), /Bad piece/);
});

test("a piece changed, swapped or cut off on the PC is caught", async () => {
  const V = browser();
  await V.unlock("correct horse battery");
  const f = V.state.V.files.find((x) => x.name === "tax 2026.pdf");
  const p0 = path.join(host.dirOf(space), f.id, "0.bin"), p1 = path.join(host.dirOf(space), f.id, "1.bin");
  const a = fs.readFileSync(p0), b = fs.readFileSync(p1);
  fs.writeFileSync(p0, b); fs.writeFileSync(p1, a);                     // swapped
  await assert.rejects(V.readFile(f), /damaged or was changed/);
  const c = Buffer.from(a); c[100] ^= 1; fs.writeFileSync(p0, c); fs.writeFileSync(p1, b);   // one bit flipped
  await assert.rejects(V.readFile(f), /damaged or was changed/);
  fs.writeFileSync(p0, a);
  assert.ok(await V.readFile(f));
});

test("a new password opens the same files; the old one doesn't any more; delete removes the pieces", async () => {
  const V = browser();
  await V.unlock("correct horse battery");
  await assert.rejects(V.rekey("not it", "new password 2"), /current password isn't right/);
  await V.rekey("correct horse battery", "new password 2");
  const W = browser();
  await assert.rejects(W.unlock("correct horse battery"), /isn't the vault password/);
  await W.unlock("new password 2");
  const f = W.state.V.files.find((x) => x.name === "note.txt");
  assert.strictEqual(await (await W.readFile(f)).text(), "my secret note: 4711");
  await W.removeFiles([f.id]);
  assert.ok(!fs.existsSync(path.join(host.dirOf(space), f.id)));
  // the first browser's list is out of date: its next change loads the new one first instead of overwriting it
  await V.addFiles([fileOf("later.txt", new TextEncoder().encode("later"))]);
  const X = browser(); await X.unlock("new password 2");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(X.state.V.files.map((x) => x.name).sort())), ["empty.bin", "later.txt", "tax 2026.pdf"]);
});

test("each account has its own vault", async () => {
  space = path.join("Accounts", "someone");
  assert.strictEqual((await pcCall("/pc/vault/meta", {})).exists, false);
  const V = browser();
  await V.create("their own password");
  assert.strictEqual(V.state.V.files.length, 0);
  space = "";
  assert.strictEqual((await pcCall("/pc/vault/meta", {})).exists, true);
});
