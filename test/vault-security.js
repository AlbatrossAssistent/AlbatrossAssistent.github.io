// How safe a vault file is, tested from the outside: someone has a copy of the .mbvault file (and maybe even the password) and
// tries to get at what's inside with their own code, not Moonbase's. These tests only ever attack vault files they make
// themselves, in a temporary folder, with made-up passwords and accounts.   node --test test/vault-security.js
//
// The attacker's code below is written from the file format alone (host/vault.js) and the published key derivation
// (public/vault.js). Each attack is also run once with everything it would need (password AND account key), to show the
// attack code itself is right: if it fails there, the test fails, so a "can't open it" can't come from a broken attacker.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), path = require("path"), os = require("os"), vm = require("vm"), zlib = require("zlib"), nodeCrypto = require("crypto");

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "albatross-vault-sec-"));
process.env.ALBATROSS_DATA = DATA;
const host = require("../host/vault.js");
test.after(() => fs.rmSync(DATA, { recursive: true, force: true }));

// ---------- Moonbase as it is used: the page's code against the PC's ----------
const sent = [];
async function pcCall(p, body) {
  const text = JSON.stringify(body || {});
  sent.push(text);
  const [status, out] = host.handle("POST", p, text, "");
  if (status !== 200) throw new Error(out.error || "HTTP " + status);
  return JSON.parse(JSON.stringify(out));
}
const MINE = nodeCrypto.randomBytes(32), OTHER = nodeCrypto.randomBytes(32);
let account = MINE;
function browser(src) {
  const ctx = { window: { albAcct: { vaultKey: async () => (account ? new Uint8Array(account) : null) } }, crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, atob, Blob, URL, clearTimeout,
    setTimeout: (f, t) => { const h = setTimeout(f, t); h.unref(); return h; },
    $: () => null, esc: (s) => s, toast: () => {}, pcCall, addEventListener: () => {}, document: { body: { classList: { contains: () => false } } } };
  vm.createContext(ctx);
  vm.runInContext(src || fs.readFileSync(path.join(__dirname, "..", "public", "vault.js"), "utf8"), ctx);
  return ctx.window.Vault._test;
}
const fileOf = (name, u8, type = "application/octet-stream") => Object.assign(new Blob([u8], { type }), { name });

// ---------- the attacker: only the bytes of the file ----------
function parse(buf) {
  assert.strictEqual(buf.subarray(0, 8).toString("latin1"), "MBVAULT\x01");
  const hl = buf.readUInt32LE(8), head = JSON.parse(buf.subarray(12, 12 + hl).toString("utf8"));
  // regions: where encrypted bytes are; live: the ones in use (the newest list of files, and the pieces; older lists are
  // left behind by the append-only file and never read again)
  const out = { head, key: head, index: null, pieces: [], regions: [], live: [] };
  let indexAt = null;
  for (let at = 12 + hl; at + 5 <= buf.length;) {
    const type = buf[at], len = buf.readUInt32LE(at + 1), body = buf.subarray(at + 5, at + 5 + len);
    if (type === 1) { out.pieces.push({ id: body.subarray(0, 16).toString("hex"), n: body.readUInt32LE(16), ct: body.subarray(28) }); out.regions.push([at + 5 + 28, len - 28]); out.live.push([at + 5 + 28, len - 28]); }
    if (type === 2) { out.index = body.subarray(4); out.regions.push([at + 5 + 4, len - 4]); indexAt = [at + 5 + 4, len - 4]; }
    if (type === 4) out.key = JSON.parse(body.toString("utf8"));
    at += 5 + len;
  }
  if (indexAt) out.live.push(indexAt);
  return out;
}
const sub = globalThis.crypto.subtle, te = new TextEncoder();
const gcmOpen = async (keyBytes, u8, aad) => new Uint8Array(await sub.decrypt({ name: "AES-GCM", iv: u8.subarray(0, 12), additionalData: te.encode(aad) },
  await sub.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]), u8.subarray(12)));
async function pbkdf2(pass, salt, iter) {
  const base = await sub.importKey("raw", te.encode(pass), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await sub.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, base, 256));
}
async function hkdf(ikm, salt, info) {
  const k = await sub.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await sub.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: te.encode(info) }, k, 256));
}
// try to open the file: the password, and an account key if the attacker has one (else the password alone, and a few
// account keys an attacker might hope for: all zeros, all ones, the password's own hash)
async function attack(buf, pass, accountKey) {
  const f = parse(buf), k = f.key, salt = Buffer.from(k.salt, "base64"), wrapped = Buffer.from(k.wrapped, "base64");
  const pw = await pbkdf2(pass, salt, k.iter);
  const kekCandidates = [pw];                                      // as if the vault needed the password only
  const guesses = accountKey ? [accountKey] : [Buffer.alloc(32), Buffer.alloc(32, 0xff), nodeCrypto.createHash("sha256").update(pass).digest()];
  for (const ak of guesses) kekCandidates.push(await hkdf(Buffer.concat([pw, ak]), salt, "albatross-vault-kek"));
  for (const kek of kekCandidates) {
    let dek; try { dek = await gcmOpen(kek, wrapped, "albatross-vault-key"); } catch { continue; }
    const index = JSON.parse(Buffer.from(await gcmOpen(dek, f.index, "albatross-vault-index")).toString("utf8"));
    // every piece of every file (the newest copy of each, as the file is append-only)
    const texts = [];
    for (const x of index.files) {
      const parts = [];
      for (let n = 0; n < x.pieces; n++) {
        const piece = f.pieces.filter((p) => p.id === x.id && p.n === n).pop();
        parts.push(await gcmOpen(dek, piece.ct, `albatross-vault-piece|${x.id}|${n}|${x.pieces}`));
      }
      texts.push(Buffer.concat(parts));
    }
    return { names: index.files.map((x) => x.name), first: texts[index.files.findIndex((x) => x.name === "bank.txt")].toString("utf8") };
  }
  return null;
}

// one vault made the normal way, for the attacks
const PASS = "Tr0ub4dor & co 2026", SECRET = "account number 1234 5678, PIN 0042";
let file;
test.before(async () => {
  account = MINE;
  const V = browser();
  await V.create("Target", PASS);
  await V.addFiles([fileOf("bank.txt", te.encode(SECRET), "text/plain"), fileOf("zeros.bin", new Uint8Array(1 << 20))]);
  file = fs.readFileSync(host.fileOf("", "Target"));
});

test("the attack code works when it has everything (password + account key): so the failures below are real", async () => {
  const r = await attack(file, PASS, MINE);
  assert.ok(r, "the attacker's own decryption is broken");
  assert.strictEqual(r.first, SECRET);
  assert.deepStrictEqual(r.names.sort(), ["bank.txt", "zeros.bin"]);
});

test("a copy of the file with the RIGHT password but without the account key: nothing opens", async () => {
  assert.strictEqual(await attack(file, PASS), null);
  assert.strictEqual(await attack(file, PASS, OTHER), null, "another account's key opened it");
});

test("guessing passwords on a copy (a dictionary, offline, no limit) gets nowhere without the account key", async () => {
  // a small dictionary that contains the right password: the attacker would find it at once if the password were enough
  const words = ["123456", "password", "Moonbase", "letmein", PASS, "Tr0ub4dor & co 2025"];
  for (const w of words) assert.strictEqual(await attack(file, w), null, "opened with " + w);
  // the check stored in the file can't confirm a guess either: from the password alone it never matches
  const f = parse(file), k = f.key, salt = Buffer.from(k.salt, "base64");
  const pw = await pbkdf2(PASS, salt, k.iter);
  const sha = (b) => nodeCrypto.createHash("sha256").update(b).digest("hex");
  const pwOnlyProof = sha(Buffer.concat([Buffer.from("albatross-vault-proof|"), pw]));
  assert.notStrictEqual(sha(pwOnlyProof), k.check, "the check confirms the password without the account");
  const real = Buffer.from(await hkdf(Buffer.concat([pw, MINE]), salt, "albatross-vault-proof")).toString("hex");
  assert.strictEqual(sha(real), k.check, "(the attack's idea of the check is right)");
});

test("nothing readable is in the file: no names, no contents, no password, and the encrypted bytes look like random noise", async () => {
  for (const s of ["bank.txt", "zeros.bin", "Target", SECRET, "1234 5678", PASS]) assert.ok(!file.includes(Buffer.from(s)), "the file holds " + s);
  assert.ok(!file.includes(MINE), "the account key is in the file");
  // a megabyte of zeros went in: if any of it were left unencrypted, or encrypted badly, it would compress well
  const f = parse(file), enc = Buffer.concat(f.regions.map(([at, len]) => file.subarray(at, at + len)));
  assert.ok(enc.length > 1 << 20);
  assert.ok(zlib.deflateSync(enc).length > enc.length * 0.99, "the encrypted part compresses: it has patterns");
  // every byte value about equally often (chi-square, 255 degrees of freedom: random data stays well under 400)
  const n = new Array(256).fill(0); for (const b of enc) n[b]++;
  const e = enc.length / 256, chi = n.reduce((t, x) => t + (x - e) ** 2 / e, 0);
  assert.ok(chi < 400, "byte counts are uneven: chi-square " + chi.toFixed(0));
});

test("the PC never gets the password, the account key, the file key or the contents", () => {
  const all = sent.join("\n");
  for (const s of [PASS, SECRET, "bank.txt", Buffer.from(MINE).toString("base64"), Buffer.from(MINE).toString("hex")]) assert.ok(!all.includes(s), "sent to the PC: " + s.slice(0, 12));
});

test("the same password twice gives nothing in common: new salt, new wrapping, new check", async () => {
  const V = browser(); await V.create("Twin", PASS);
  const a = parse(file).key, b = parse(fs.readFileSync(host.fileOf("", "Twin"))).key;
  for (const k of ["salt", "wrapped", "check"]) assert.notStrictEqual(a[k], b[k], k);
});

test("changing any byte of the key, the list or a file in the copy is noticed (nothing wrong is ever shown)", async () => {
  const f = parse(file);
  const spots = [...f.live.flatMap(([at, len]) => [at, at + 12, at + (len >> 1), at + len - 1])];
  for (const at of spots) {
    const bad = Buffer.from(file); bad[at] ^= 0x01;
    await assert.rejects(attack(bad, PASS, MINE), /./, "a changed byte at " + at + " wasn't noticed");
  }
  const k = parse(file).key, w = Buffer.from(k.wrapped, "base64"); w[20] ^= 1;
  const hl = file.readUInt32LE(8), head = { ...JSON.parse(file.subarray(12, 12 + hl)), wrapped: w.toString("base64") }, hj = Buffer.from(JSON.stringify(head));
  const lenB = Buffer.alloc(4); lenB.writeUInt32LE(hj.length);
  assert.strictEqual(await attack(Buffer.concat([file.subarray(0, 8), lenB, hj, file.subarray(12 + hl)]), PASS, MINE), null);
});

test("a changed Moonbase page that skips the account check gets nowhere: the wrong account's key is just a wrong password", async () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "public", "vault.js"), "utf8").replace(/if \(meta\.acct && meta\.aid && meta\.aid !== \(await aidOf\(ak\)\)\)/, "if (false)");
  assert.ok(!/meta\.aid !== \(await aidOf/.test(src), "(the check to skip wasn't found)");
  account = OTHER;
  const B = browser(src); B.open("Target");
  await assert.rejects(B.unlock(PASS), /isn't the vault password\. 9 tries left/);
  account = MINE;
  const C = browser(); C.open("Target"); await C.unlock(PASS);              // the right password resets the count
  assert.strictEqual((await pcCall("/pc/vault/meta", { vault: "Target" })).left, 10);
});
