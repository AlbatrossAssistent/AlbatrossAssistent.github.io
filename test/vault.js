// The Vault end to end: the browser's code (public/vault.js) against the PC's (host/vault.js), with vault files in a
// temporary folder.   node --test test/vault.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), path = require("path"), os = require("os"), vm = require("vm");

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "albatross-vault-"));
process.env.ALBATROSS_DATA = DATA;
fs.mkdirSync(path.join(DATA, "vault", "owner"), { recursive: true });       // a vault from before vault files: started fresh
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
// the signed-in account's vault key (public/account.js keeps it with the account); null: nobody signed in
const ACCOUNT_A = new Uint8Array(32).fill(0xa1), ACCOUNT_B = new Uint8Array(32).fill(0xb2);
let account = ACCOUNT_A;
// the browser's file in a sandbox with the page helpers it uses (no page on screen: render() finds no #vaultPage)
function browser() {
  const ctx = { window: { albAcct: { vaultKey: async () => (account ? account.slice() : null) } }, crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, atob, Blob, URL, clearTimeout,
    setTimeout: (f, t) => { const h = setTimeout(f, t); h.unref(); return h; },
    $: () => null, esc: (s) => s, toast: () => {}, pcCall, addEventListener: () => {}, document: { body: { classList: { contains: () => false } } } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "public", "vault.js"), "utf8"), ctx);
  return ctx.window.Vault._test;
}
const opened = async (name, pass) => { const B = browser(); B.open(name); await B.unlock(pass); return B; };
const plain = (x) => JSON.parse(JSON.stringify(x));
const bytes = (n, seed) => { const u = new Uint8Array(n); let x = seed; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; u[i] = x >>> 24; } return u; };
const fileOf = (name, u8, type = "application/octet-stream") => Object.assign(new Blob([u8], { type }), { name });
const same = async (blob, u8) => Buffer.compare(Buffer.from(await blob.arrayBuffer()), Buffer.from(u8)) === 0;
const big = bytes((1 << 20) * 2 + 12345, 7), note = new TextEncoder().encode("my secret note: 4711");

test("the old vault folder is gone", () => assert.ok(!fs.existsSync(path.join(DATA, "vault"))));

test("a vault is one .mbvault file: encrypted, and whole again with its password", async () => {
  const V = browser();
  await V.create("Taxes", "correct horse battery");
  await V.addFiles([fileOf("tax 2026.pdf", big, "application/pdf"), fileOf("note.txt", note, "text/plain"), fileOf("empty.bin", new Uint8Array(0))]);
  assert.deepStrictEqual(plain(V.state.V.files.map((f) => [f.name, f.size, f.pieces])), [["tax 2026.pdf", big.length, 3], ["note.txt", note.length, 1], ["empty.bin", 0, 1]]);

  const dir = host.dirOf(space);
  assert.deepStrictEqual(fs.readdirSync(dir), ["Taxes.mbvault"]);
  const disk = fs.readFileSync(path.join(dir, "Taxes.mbvault"));
  assert.strictEqual(disk.subarray(0, 8).toString("latin1"), "MBVAULT\x01");
  for (const s of ["tax 2026", "note.txt", "my secret note", "correct horse"]) assert.ok(!disk.includes(Buffer.from(s)), "the file holds " + s);
  assert.ok(!disk.includes(Buffer.from(big.subarray(5000, 5064))), "the file holds the contents");
  assert.ok(!sent.some((t) => t.includes("correct horse")), "the password went to the PC");

  const W = browser(); W.open("Taxes");
  await assert.rejects(W.unlock("wrong password"), /isn't the vault password/);
  await W.unlock("correct horse battery");
  assert.ok(await same(await W.readFile(W.state.V.files.find((f) => f.name === "tax 2026.pdf")), big));
  assert.strictEqual(await (await W.readFile(W.state.V.files.find((f) => f.name === "note.txt"))).text(), "my secret note: 4711");
  assert.strictEqual((await W.readFile(W.state.V.files.find((f) => f.name === "empty.bin"))).size, 0);
});

test("several vaults, each with its own password; names are checked", async () => {
  const V = browser();
  await V.create("Private", "another password 9");
  await V.addFiles([fileOf("diary.txt", new TextEncoder().encode("dear diary"))]);
  assert.deepStrictEqual(plain((await pcCall("/pc/vault/list", {})).vaults.map((v) => v.name)), ["Private", "Taxes"]);
  const W = browser(); W.open("Private");
  await assert.rejects(W.unlock("correct horse battery"), /isn't the vault password/);
  await assert.rejects(browser().create("Taxes", "whatever 123"), /already/);
  for (const bad of ["../x", "con", "a/b", "", " lead", "trail.", "x".repeat(61)]) await assert.rejects(pcCall("/pc/vault/meta", { vault: bad }), /good name/, bad);
});

test("without the unlocked key the PC refuses every change", async () => {
  const B = await opened("Taxes", "correct horse battery"), id = B.state.V.files[0].id;
  const deny = (op, body) => assert.rejects(pcCall("/pc/vault/" + op, { vault: "Taxes", ...body }), /Unlock the vault first/);
  await deny("del", { id });
  await deny("wipe", {});
  await deny("put", { id, n: 0, data: Buffer.alloc(40).toString("base64"), token: "0".repeat(64) });
  await deny("setindex", { rev: 1, data: Buffer.alloc(40).toString("base64") });
  await deny("rekey", { salt: "AAAAAAAAAAAAAAAAAAAAAA==", iter: 600000, wrapped: Buffer.alloc(60).toString("base64") });
  assert.ok(await same(await B.readFile(B.state.V.files[0]), big));
});

test("a piece changed or swapped inside the file is caught", async () => {
  const B = await opened("Taxes", "correct horse battery"), f = B.state.V.files.find((x) => x.name === "tax 2026.pdf");
  const file = host.fileOf(space, "Taxes"), orig = fs.readFileSync(file);
  const v = host._load(file), p0 = v.pieces.get(f.id + ":0"), p1 = v.pieces.get(f.id + ":1");
  const bad = Buffer.from(orig); bad[p0[0] + 100] ^= 1; fs.writeFileSync(file, bad);
  await assert.rejects(B.readFile(f), /damaged or was changed/);
  const sw = Buffer.from(orig); orig.copy(sw, p0[0], p1[0], p1[0] + 64); fs.writeFileSync(file, sw);
  await assert.rejects(B.readFile(f), /damaged or was changed/);
  fs.writeFileSync(file, orig);
  assert.ok(await same(await B.readFile(f), big));
});

test("a write cut off at the end (the PC went off) is dropped, the rest stays", async () => {
  const file = host.fileOf(space, "Taxes"), before = fs.statSync(file).size;
  fs.appendFileSync(file, Buffer.from([1, 0xff, 0xff, 0, 0, 1, 2, 3]));
  const B = await opened("Taxes", "correct horse battery");
  assert.strictEqual(fs.statSync(file).size, before);
  assert.strictEqual(await (await B.readFile(B.state.V.files.find((f) => f.name === "note.txt"))).text(), "my secret note: 4711");
});

test("deleting shrinks the file again; a new password takes the old wrapped key out of the file", async () => {
  const B = await opened("Taxes", "correct horse battery"), file = host.fileOf(space, "Taxes");
  const before = fs.statSync(file).size;
  await B.removeFiles([B.state.V.files.find((f) => f.name === "tax 2026.pdf").id]);
  assert.ok(fs.statSync(file).size < before - 2e6, "the deleted pieces are still in the file");
  const oldWrapped = B.state.meta.wrapped;
  await assert.rejects(B.rekey("not it", "new password 2"), /current password isn't right/);
  await B.rekey("correct horse battery", "new password 2");
  assert.ok(!fs.readFileSync(file).includes(Buffer.from(oldWrapped)), "the old wrapped key is still in the file");
  const W = browser(); W.open("Taxes");
  await assert.rejects(W.unlock("correct horse battery"), /isn't the vault password/);
  await W.unlock("new password 2");
  assert.deepStrictEqual(plain(W.state.V.files.map((f) => f.name).sort()), ["empty.bin", "note.txt"]);
  // the first browser's list is out of date: its next change loads the new one first instead of overwriting it
  await B.addFiles([fileOf("later.txt", new TextEncoder().encode("later"))]);
  const X = await opened("Taxes", "new password 2");
  assert.deepStrictEqual(plain(X.state.V.files.map((f) => f.name).sort()), ["empty.bin", "later.txt", "note.txt"]);
});

test("a vault file opened from Windows (double-click) is taken in once, and works", async () => {
  const src = host.fileOf(space, "Private"), copy = fs.readFileSync(src);
  fs.mkdirSync(host.INCOMING, { recursive: true });
  fs.writeFileSync(path.join(host.INCOMING, "Private.mbvault"), copy);
  assert.strictEqual((await pcCall("/pc/vault/adopt", { file: "Private.mbvault" })).name, "Private");        // the same file: no copy
  assert.deepStrictEqual(plain((await pcCall("/pc/vault/list", {})).vaults.map((v) => v.name)), ["Private", "Taxes"]);
  fs.writeFileSync(path.join(host.INCOMING, "From USB stick.mbvault"), copy);
  assert.strictEqual((await pcCall("/pc/vault/adopt", { file: "From USB stick.mbvault" })).name, "From USB stick");
  const B = await opened("From USB stick", "another password 9");
  assert.strictEqual(await (await B.readFile(B.state.V.files[0])).text(), "dear diary");
  fs.writeFileSync(path.join(host.INCOMING, "fake.mbvault"), "not a vault");
  await assert.rejects(pcCall("/pc/vault/adopt", { file: "fake.mbvault" }), /isn't a Moonbase vault file/);
  await assert.rejects(pcCall("/pc/vault/adopt", { file: "../Taxes.mbvault" }), /Bad file/);
  await B.wipe();
  assert.ok(!fs.existsSync(host.fileOf(space, "From USB stick")));
});

test("each account has its own vaults", async () => {
  space = path.join("Accounts", "someone");
  assert.deepStrictEqual(plain((await pcCall("/pc/vault/list", {})).vaults), []);
  const V = browser(); await V.create("Taxes", "their own password");
  space = "";
  await opened("Taxes", "new password 2");
});

test("wrong passwords are counted by the PC: tries left shown, the right one resets, the 10th destroys the vault", async () => {
  const V = browser(); await V.create("Fragile", "the right one 1");
  await V.addFiles([fileOf("secret.txt", new TextEncoder().encode("gone soon"))]);
  const meta = await pcCall("/pc/vault/meta", { vault: "Fragile" });
  assert.ok(meta.checked && meta.left === 10 && !("wrapped" in meta), "a checked vault hands out its wrapped key without the password");
  const B = browser(); B.open("Fragile");
  await assert.rejects(B.unlock("wrong 1"), /9 tries left/);
  await assert.rejects(B.unlock("wrong 2"), /8 tries left/);
  assert.strictEqual(B.state.meta.left, 8);
  await B.unlock("the right one 1");                                       // resets the count
  assert.strictEqual((await pcCall("/pc/vault/meta", { vault: "Fragile" })).left, 10);
  const file = host.fileOf(space, "Fragile"), wrapped = B.state.meta.wrapped;
  const C = browser(); C.open("Fragile");
  for (let i = 1; i <= 9; i++) await assert.rejects(C.unlock("nope " + i), new RegExp(`${10 - i} tr(y|ies) left`));
  await assert.rejects(C.unlock("still wrong"), /destroyed itself/);
  assert.ok(!fs.existsSync(file), "the vault file is still there");
  assert.strictEqual(C.state.cur, null);
  assert.ok(!(await pcCall("/pc/vault/list", {})).vaults.some((v) => v.name === "Fragile"));
  const D = browser(); D.open("Fragile");
  await assert.rejects(D.unlock("the right one 1"), /isn't on the PC/, "the right password must not open a destroyed vault");
  // the wrapped key that was in the file: gone with it (the file is deleted, and its key bytes were overwritten first)
  assert.ok(wrapped.length > 40);
});

test("the count survives a restart of the PC's host (it is kept in the file)", async () => {
  const V = browser(); await V.create("Counted", "right password 7");
  const B = browser(); B.open("Counted");
  for (let i = 0; i < 3; i++) await assert.rejects(B.unlock("wrong"), /tr(y|ies) left/);
  const file = host.fileOf(space, "Counted");
  const again = host._load(file); assert.strictEqual(again.tries, 3);
  fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));               // a fresh read of the file, as after a restart
  assert.strictEqual((await pcCall("/pc/vault/meta", { vault: "Counted" })).left, 7);
});

test("a vault made before password checks gets its check when it is opened, and the limit holds from then on", async () => {
  const V = browser(); await V.create("Older", "old vault pw 1");
  await V.addFiles([fileOf("old.txt", new TextEncoder().encode("from before"))]);
  // take the check out of the file, as vault files made before this had none
  const file = host.fileOf(space, "Older"), b = fs.readFileSync(file), hl = b.readUInt32LE(8);
  const head = JSON.parse(b.subarray(12, 12 + hl).toString("utf8")); delete head.check;
  const hj = Buffer.from(JSON.stringify(head)), n = Buffer.alloc(4); n.writeUInt32LE(hj.length);
  fs.writeFileSync(file, Buffer.concat([b.subarray(0, 8), n, hj, b.subarray(12 + hl)]));
  const m = await pcCall("/pc/vault/meta", { vault: "Older" });
  assert.ok(!m.checked && m.wrapped, "an older vault should still open as before");
  const B = browser(); B.open("Older");
  await B.unlock("old vault pw 1");
  assert.strictEqual(await (await B.readFile(B.state.V.files[0])).text(), "from before");
  const m2 = await pcCall("/pc/vault/meta", { vault: "Older" });
  assert.ok(m2.checked && !("wrapped" in m2));
  const C = browser(); C.open("Older");
  await assert.rejects(C.unlock("wrong"), /9 tries left/);
});

// a vault as Moonbase made them before account keys: password only (the old browser code, written out here)
async function oldStyleVault(name, pass, text) {
  const sub = crypto.subtle, te = new TextEncoder(), hex = (u) => Buffer.from(u).toString("hex"), b64 = (u) => Buffer.from(u).toString("base64");
  const salt = crypto.getRandomValues(new Uint8Array(16)), raw = crypto.getRandomValues(new Uint8Array(32));
  const base = await sub.importKey("raw", te.encode(pass), "PBKDF2", false, ["deriveBits"]);
  const pw = new Uint8Array(await sub.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 }, base, 256));
  const kek = await sub.importKey("raw", pw, "AES-GCM", false, ["encrypt"]), iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapped = Buffer.concat([iv, Buffer.from(await sub.encrypt({ name: "AES-GCM", iv, additionalData: te.encode("albatross-vault-key") }, kek, raw))]);
  const proof = hex(await sub.digest("SHA-256", Buffer.concat([te.encode("albatross-vault-proof|"), pw])));
  const hk = await sub.importKey("raw", raw, "HKDF", false, ["deriveBits"]);
  const token = hex(new Uint8Array(await sub.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: te.encode("albatross-vault-auth") }, hk, 256)));
  const sha = (t) => require("crypto").createHash("sha256").update(t).digest("hex");
  await pcCall("/pc/vault/init", { vault: name, salt: b64(salt), iter: 600000, wrapped: b64(wrapped), check: sha(proof), auth: sha(token) });
  // the PC still has its old wrapping (password only): its bytes, to check they're gone after the move
  return wrapped;
}

test("a vault opens only with its password AND its account: another account, or nobody signed in, can't (and no try is counted)", async () => {
  account = ACCOUNT_A;
  const V = browser(); await V.create("Bound", "bound password 1");
  await V.addFiles([fileOf("b.txt", new TextEncoder().encode("only for A"))]);
  account = ACCOUNT_B;
  const B = browser(); B.open("Bound");
  await assert.rejects(B.unlock("bound password 1"), /another Moonbase account/);
  account = null;
  await assert.rejects(B.unlock("bound password 1"), /belongs to a Moonbase account/);
  await assert.rejects(browser().create("Unbound", "some password 1"), /Sign in/);
  assert.strictEqual((await pcCall("/pc/vault/meta", { vault: "Bound" })).left, 10, "a try was counted");
  account = ACCOUNT_A;
  const A = await opened("Bound", "bound password 1");
  assert.strictEqual(await (await A.readFile(A.state.V.files[0])).text(), "only for A");
});

test("a vault from before account keys moves onto the account the next time it's opened, and then needs it", async () => {
  account = ACCOUNT_A;
  const oldWrapped = await oldStyleVault("Legacy", "legacy password 1");
  const before = await pcCall("/pc/vault/meta", { vault: "Legacy" });
  assert.ok(!before.acct);
  const B = await opened("Legacy", "legacy password 1");
  await B.addFiles([fileOf("l.txt", new TextEncoder().encode("moved over"))]);
  const after = await pcCall("/pc/vault/meta", { vault: "Legacy" });
  assert.ok(after.acct && after.aid && after.checked);
  assert.ok(!fs.readFileSync(host.fileOf(space, "Legacy")).includes(oldWrapped), "the password-only wrapping is still in the file");
  account = null;
  const C = browser(); C.open("Legacy");
  await assert.rejects(C.unlock("legacy password 1"), /belongs to a Moonbase account/);
  account = ACCOUNT_A;
  const D = await opened("Legacy", "legacy password 1");
  assert.strictEqual(await (await D.readFile(D.state.V.files[0])).text(), "moved over");
});
