// The Vault: files kept on this PC that only their owner's password opens. Everything is encrypted in the browser
// (public/vault.js) before it gets here: the PC stores scrambled pieces and never sees the password, the key, a file's
// name or its contents. What is kept, per account (spaces.js), in the host's data folder (not Downloads, so it stays out of
// PC files and the AI's file tools):
//   vault/<space>/key.json        { v, salt, iter, wrapped, auth, rev }  the file key, wrapped with the password (PBKDF2 + AES-GCM);
//                                 auth: SHA-256 of a token the browser derives from the file key (HKDF). Every change (put, del,
//                                 setindex, rekey, wipe) has to bring that token, so the PC's code alone can't change or delete
//                                 what is in the vault, only fetch its scrambled pieces.
//   vault/<space>/index.bin       the list of files (names, sizes, types), encrypted
//   vault/<space>/<id>/<n>.bin    the n-th encrypted piece of a file (1 MB of the file each)
// The routes (POST, JSON):
//   /pc/vault/meta                          -> { exists, salt, iter, wrapped, rev }
//   /pc/vault/init     { salt, iter, wrapped, auth }    (only when there is no vault yet; auth = the token's SHA-256)
//   /pc/vault/rekey    { salt, iter, wrapped, token }   (a new password: the same file key wrapped again)
//   /pc/vault/index    {}                   -> { rev, data }
//   /pc/vault/setindex { rev, data, token }        -> { rev }   (rev must be the current one, so two devices can't overwrite each other)
//   /pc/vault/put      { id, n, data, token }      one piece (base64, at most 2 MB)
//   /pc/vault/get      { id, n }            -> { data }
//   /pc/vault/del      { id, token }             a file's pieces
//   /pc/vault/ids      {}                   -> { ids: [{ id, at }] }   (to tidy away pieces of an upload that never finished)
//   /pc/vault/wipe     { token }            the whole vault

const fs = require("fs");
const crypto = require("crypto");
const path = require("path");

const ROOT = path.join(process.env.ALBATROSS_DATA || __dirname, "vault");
const ID = /^[a-f0-9]{32}$/;
const B64 = /^[A-Za-z0-9+/]*={0,2}$/;
const MAX_PIECE = 2 * 1024 * 1024, MAX_INDEX = 8 * 1024 * 1024, MAX_N = 1e6;

const dirOf = (space) => path.join(ROOT, String(space || "").split(/[\\/]+/).filter(Boolean).join("_") || "owner");
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
// write to a temporary file first, then rename: a crash halfway never leaves a broken key or list
function writeSafe(f, data) { const t = f + ".tmp"; fs.writeFileSync(t, data); fs.renameSync(t, f); }
const b64 = (s, max) => typeof s === "string" && s.length <= Math.ceil(max / 3) * 4 && B64.test(s) ? Buffer.from(s, "base64") : null;

function handle(method, p, body, space) {
  if (method !== "POST") return [405, { error: "POST only" }];
  let j = {}; try { j = JSON.parse(body || "{}"); } catch { return [400, { error: "Bad request" }]; }
  const dir = dirOf(space), keyFile = path.join(dir, "key.json"), indexFile = path.join(dir, "index.bin");
  const key = readJson(keyFile);
  const op = p.slice("/pc/vault/".length);

  if (op === "meta") return [200, key ? { exists: true, salt: key.salt, iter: key.iter, wrapped: key.wrapped, rev: key.rev || 0 } : { exists: false }];

  const keyIn = () => {
    const salt = b64(j.salt, 64), wrapped = b64(j.wrapped, 256), iter = Math.floor(Number(j.iter));
    if (!salt || salt.length < 16 || !wrapped || wrapped.length < 40 || !(iter >= 100000 && iter <= 10000000)) return null;
    return { v: 1, salt: j.salt, iter, wrapped: j.wrapped };
  };
  const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
  if (op === "init") {
    if (key) return [409, { error: "There is a vault already" }];
    const k = keyIn(); if (!k || !/^[a-f0-9]{64}$/.test(String(j.auth || ""))) return [400, { error: "Bad key" }];
    fs.mkdirSync(dir, { recursive: true });
    writeSafe(keyFile, JSON.stringify({ ...k, auth: j.auth, rev: 0 }));
    return [200, { ok: true }];
  }
  if (!key) return [404, { error: "There is no vault on this PC yet" }];
  // every change needs the token only an unlocked vault has (compared in constant time)
  const write = ["rekey", "setindex", "put", "del", "wipe"].includes(op);
  if (write) {
    const a = Buffer.from(sha(j.token || ""), "hex"), b = Buffer.from(String(key.auth || ""), "hex");
    if (!/^[a-f0-9]{64}$/.test(String(j.token || "")) || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return [403, { error: "Unlock the vault first" }];
  }

  if (op === "rekey") {
    const k = keyIn(); if (!k) return [400, { error: "Bad key" }];
    writeSafe(keyFile, JSON.stringify({ ...k, auth: key.auth, rev: key.rev || 0 }));
    return [200, { ok: true }];
  }
  if (op === "index") {
    let data = ""; try { data = fs.readFileSync(indexFile).toString("base64"); } catch {}
    return [200, { rev: key.rev || 0, data }];
  }
  if (op === "setindex") {
    if (Number(j.rev) !== (key.rev || 0)) return [409, { error: "The vault changed on another device", rev: key.rev || 0 }];
    const data = b64(j.data, MAX_INDEX); if (!data) return [400, { error: "Bad list" }];
    writeSafe(indexFile, data);
    const rev = (key.rev || 0) + 1;
    writeSafe(keyFile, JSON.stringify({ ...key, rev }));
    return [200, { rev }];
  }
  if (op === "put" || op === "get") {
    const n = Math.floor(Number(j.n));
    if (!ID.test(String(j.id || "")) || !(n >= 0 && n < MAX_N)) return [400, { error: "Bad piece" }];
    const f = path.join(dir, j.id, n + ".bin");
    if (op === "get") { try { return [200, { data: fs.readFileSync(f).toString("base64") }]; } catch { return [404, { error: "That piece isn't on the PC" }]; } }
    const data = b64(j.data, MAX_PIECE); if (!data || data.length < 28) return [400, { error: "Bad piece" }];
    fs.mkdirSync(path.dirname(f), { recursive: true });
    writeSafe(f, data);
    return [200, { ok: true }];
  }
  if (op === "del") {
    if (!ID.test(String(j.id || ""))) return [400, { error: "Bad file" }];
    fs.rmSync(path.join(dir, j.id), { recursive: true, force: true });
    return [200, { ok: true }];
  }
  if (op === "ids") {
    let ids = []; try { ids = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && ID.test(d.name)).map((d) => ({ id: d.name, at: fs.statSync(path.join(dir, d.name)).mtimeMs })); } catch {}
    return [200, { ids }];
  }
  if (op === "wipe") {
    fs.rmSync(dir, { recursive: true, force: true });
    return [200, { ok: true }];
  }
  return [404, { error: "Unknown vault request" }];
}

module.exports = { handle, ROOT, dirOf };
