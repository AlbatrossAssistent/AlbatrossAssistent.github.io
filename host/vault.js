// The Vault: vault files (<name>.mbvault) that only Moonbase and their own password open. Everything is encrypted in the
// browser (public/vault.js) before it gets here: the PC keeps scrambled bytes and never sees a password, a key, a file's
// name or its contents. Each account (spaces.js) has its own vault files, in Moonbase's data folder:
//   %LOCALAPPDATA%\Moonbase\host\vaults\<space>\<name>.mbvault
// (out of Downloads, so PC files and the AI's file tools never see them). Double-clicking a .mbvault file in Windows opens it
// in Moonbase: the Windows app copies it to vaults\_incoming and the page asks to "adopt" it into the account's vaults.
//
// The file: "MBVAULT" 0x01, u32 header length, the header (JSON: v, salt, iter, wrapped, auth), then records one after another,
// each u8 type, u32 length, payload:
//   1 piece    16-byte file id, u32 piece number, f64 time, the encrypted piece (AES-256-GCM, done in the browser)
//   2 list     u32 revision, the encrypted list of files (names, sizes, types)
//   3 delete   16-byte file id: its pieces are gone
//   4 key      JSON { salt, iter, wrapped }: a new password (the same file key, wrapped again)
// Adding a file only appends; reading looks pieces up in a table built once per file. When deleted and replaced records take
// more than a third of the file (and over 1 MB), the file is written again without them (to a temporary file, then renamed).
// A record cut off at the end (the PC went off while writing) is dropped the next time the file is read.
//
// salt/iter/wrapped: the password (PBKDF2) wraps the random file key. auth: SHA-256 of a token the browser derives from the
// file key (HKDF); every change has to bring that token, so the PC's code alone can't change or delete what is in a vault.
//
// The routes (POST, JSON; "vault" is the vault's name):
//   /pc/vault/list     {}                               -> { vaults: [{ name, size, at }] }
//   /pc/vault/meta     { vault }                        -> { exists, salt, iter, wrapped, rev }
//   /pc/vault/init     { vault, salt, iter, wrapped, auth }   a new vault file
//   /pc/vault/adopt    { file }                         a vault file the Windows app took in (double-click) -> { name }
//   /pc/vault/rekey    { vault, salt, iter, wrapped, token }
//   /pc/vault/index    { vault }                        -> { rev, data }
//   /pc/vault/setindex { vault, rev, data, token }      -> { rev }   (rev must be the current one: two devices can't overwrite each other)
//   /pc/vault/put      { vault, id, n, data, token }    one piece (base64, at most 2 MB)
//   /pc/vault/get      { vault, id, n }                 -> { data }
//   /pc/vault/del      { vault, id, token }             a file's pieces
//   /pc/vault/ids      { vault }                        -> { ids: [{ id, at }] }   (to tidy away uploads that never finished)
//   /pc/vault/wipe     { vault, token }                 the whole vault file

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA = process.env.ALBATROSS_DATA || __dirname;
const ROOT = path.join(DATA, "vaults");
const INCOMING = path.join(ROOT, "_incoming");
const EXT = ".mbvault", MAGIC = Buffer.from("MBVAULT\x01", "latin1");
const ID = /^[a-f0-9]{32}$/;
const B64 = /^[A-Za-z0-9+/]*={0,2}$/;
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} _().,'&+-]{0,59}$/u;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const MAX_PIECE = 2 * 1024 * 1024, MAX_INDEX = 8 * 1024 * 1024, MAX_N = 1e6;
const T_PIECE = 1, T_INDEX = 2, T_DEL = 3, T_KEY = 4;

// the first vault (a folder of pieces, before vault files): the owner chose to start fresh, so it goes
try { fs.rmSync(path.join(DATA, "vault"), { recursive: true, force: true }); } catch {}

const dirOf = (space) => path.join(ROOT, String(space || "").split(/[\\/]+/).filter(Boolean).join("_") || "owner");
const validName = (n) => typeof n === "string" && NAME.test(n) && !/[ .]$/.test(n) && !RESERVED.test(n);
const fileOf = (space, name) => path.join(dirOf(space), name + EXT);
const b64 = (s, max) => typeof s === "string" && s.length <= Math.ceil(max / 3) * 4 && B64.test(s) ? Buffer.from(s, "base64") : null;
const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");

// ---------- reading and writing a vault file ----------
const cache = new Map();   // path -> { size, mtime, head, key, pieces: Map("id:n" -> [off, len, at]), index: [off, len, rev], dead }
function readHead(fd) {
  const h = Buffer.alloc(12);
  if (fs.readSync(fd, h, 0, 12, 0) !== 12 || !h.subarray(0, 8).equals(MAGIC)) throw new Error("This isn't a Moonbase vault file");
  const len = h.readUInt32LE(8);
  if (len > 65536) throw new Error("This vault file is damaged");
  const j = Buffer.alloc(len); fs.readSync(fd, j, 0, len, 12);
  return { head: JSON.parse(j.toString("utf8")), start: 12 + len };
}
function load(f) {
  let st; try { st = fs.statSync(f); } catch { return null; }
  const c = cache.get(f);
  if (c && c.size === st.size && c.mtime === st.mtimeMs) return c;
  const fd = fs.openSync(f, "r+");
  try {
    const { head, start } = readHead(fd);
    const v = { size: st.size, mtime: 0, head, key: { salt: head.salt, iter: head.iter, wrapped: head.wrapped }, pieces: new Map(), index: null, dead: 0 };
    let off = start; const rh = Buffer.alloc(5);
    while (off + 5 <= st.size) {
      fs.readSync(fd, rh, 0, 5, off);
      const type = rh[0], len = rh.readUInt32LE(1), body = off + 5;
      if (type < T_PIECE || type > T_KEY || body + len > st.size) break;           // cut off: dropped below
      if (type === T_PIECE && len >= 28 + 28) {
        const m = Buffer.alloc(28); fs.readSync(fd, m, 0, 28, body);
        const k = m.subarray(0, 16).toString("hex") + ":" + m.readUInt32LE(16), old = v.pieces.get(k);
        if (old) v.dead += old[1] + 5 + 28;
        v.pieces.set(k, [body + 28, len - 28, m.readDoubleLE(20)]);
      } else if (type === T_INDEX && len >= 4) {
        const m = Buffer.alloc(4); fs.readSync(fd, m, 0, 4, body);
        if (v.index) v.dead += v.index[1] + 5 + 4;
        v.index = [body + 4, len - 4, m.readUInt32LE(0)];
      } else if (type === T_DEL && len === 16) {
        const m = Buffer.alloc(16); fs.readSync(fd, m, 0, 16, body); const id = m.toString("hex");
        for (const [k, p] of v.pieces) if (k.startsWith(id + ":")) { v.dead += p[1] + 5 + 28; v.pieces.delete(k); }
        v.dead += 5 + 16;
      } else if (type === T_KEY) {
        const m = Buffer.alloc(len); fs.readSync(fd, m, 0, len, body);
        try { const k = JSON.parse(m.toString("utf8")); v.key = { salt: k.salt, iter: k.iter, wrapped: k.wrapped }; } catch {}
        v.dead += 5 + len;
      }
      off = body + len;
    }
    if (off < st.size) { fs.ftruncateSync(fd, off); v.size = off; }
    v.mtime = fs.fstatSync(fd).mtimeMs;
    cache.set(f, v);
    return v;
  } finally { fs.closeSync(fd); }
}
// one record at the end of the file; returns where its payload starts
function append(f, v, type, parts) {
  const len = parts.reduce((t, p) => t + p.length, 0), rh = Buffer.alloc(5);
  rh[0] = type; rh.writeUInt32LE(len, 1);
  const fd = fs.openSync(f, "a");
  try { fs.writeSync(fd, Buffer.concat([rh, ...parts])); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  const off = v.size + 5; v.size += 5 + len;
  v.mtime = fs.statSync(f).mtimeMs;
  return off;
}
function headBuf(head) { const j = Buffer.from(JSON.stringify(head), "utf8"), n = Buffer.alloc(4); n.writeUInt32LE(j.length); return Buffer.concat([MAGIC, n, j]); }
// the file written again without what was deleted or replaced
function compact(f, v, force = false) {
  if (!force && (v.dead < 1 << 20 || v.dead < v.size / 3)) return;
  const tmp = f + ".tmp", src = fs.openSync(f, "r");
  let out;
  try {
    out = fs.openSync(tmp, "w");
    const head = { ...v.head, ...v.key }, hb = headBuf(head);
    fs.writeSync(out, hb);
    let off = hb.length; const pieces = new Map();
    const copy = (type, meta, at, len) => {
      const rh = Buffer.alloc(5); rh[0] = type; rh.writeUInt32LE(meta.length + len, 1);
      const data = Buffer.alloc(len); fs.readSync(src, data, 0, len, at);
      fs.writeSync(out, Buffer.concat([rh, meta, data]));
      const body = off + 5 + meta.length; off += 5 + meta.length + len; return body;
    };
    for (const [k, [at, len, t]] of v.pieces) {
      const [id, n] = k.split(":"), m = Buffer.alloc(28);
      Buffer.from(id, "hex").copy(m, 0); m.writeUInt32LE(Number(n), 16); m.writeDoubleLE(t, 20);
      pieces.set(k, [copy(T_PIECE, m, at, len), len, t]);
    }
    let index = null;
    if (v.index) { const m = Buffer.alloc(4); m.writeUInt32LE(v.index[2]); index = [copy(T_INDEX, m, v.index[0], v.index[1]), v.index[1], v.index[2]]; }
    fs.fsyncSync(out); fs.closeSync(out); out = undefined; fs.closeSync(src);
    fs.renameSync(tmp, f);
    Object.assign(v, { head, pieces, index, dead: 0, size: off, mtime: fs.statSync(f).mtimeMs });
  } catch (e) {
    if (out !== undefined) try { fs.closeSync(out); } catch {}
    try { fs.closeSync(src); } catch {}
    try { fs.rmSync(tmp, { force: true }); } catch {}
    throw e;
  }
}
function readAt(f, at, len) { const b = Buffer.alloc(len), fd = fs.openSync(f, "r"); try { fs.readSync(fd, b, 0, len, at); } finally { fs.closeSync(fd); } return b; }
const keyOk = (j) => {
  const salt = b64(j.salt, 64), wrapped = b64(j.wrapped, 256), iter = Math.floor(Number(j.iter));
  return salt && salt.length >= 16 && wrapped && wrapped.length >= 40 && iter >= 100000 && iter <= 10000000 ? { salt: j.salt, iter, wrapped: j.wrapped } : null;
};

// ---------- the routes ----------
function handle(method, p, body, space) {
  if (method !== "POST") return [405, { error: "POST only" }];
  let j = {}; try { j = JSON.parse(body || "{}"); } catch { return [400, { error: "Bad request" }]; }
  const op = p.slice("/pc/vault/".length), dir = dirOf(space);

  if (op === "list") {
    let vaults = [];
    try { vaults = fs.readdirSync(dir).filter((n) => n.endsWith(EXT)).map((n) => { const st = fs.statSync(path.join(dir, n)); return { name: n.slice(0, -EXT.length), size: st.size, at: st.mtimeMs }; }).sort((a, b) => a.name.localeCompare(b.name)); } catch {}
    return [200, { vaults }];
  }
  if (op === "adopt") {
    // only a file the Windows app put in _incoming (a plain name, no path), and only if it is a vault file
    const file = String(j.file || "");
    if (!file.endsWith(EXT) || path.basename(file) !== file || file.startsWith(".")) return [400, { error: "Bad file" }];
    const src = path.join(INCOMING, file);
    let fd; try { fd = fs.openSync(src, "r"); readHead(fd); } catch (e) { return [400, { error: e.code === "ENOENT" ? "That vault file isn't there any more" : e.message }]; } finally { if (fd !== undefined) fs.closeSync(fd); }
    let base = file.slice(0, -EXT.length).replace(/[^\p{L}\p{N} _().,'&+-]/gu, "").trim().slice(0, 50);
    if (!validName(base)) base = "Vault";
    fs.mkdirSync(dir, { recursive: true });
    let name = base;
    for (let i = 2; fs.existsSync(fileOf(space, name)); i++) {
      // the same file opened again: it is that vault, no second copy
      if (fs.readFileSync(fileOf(space, name)).equals(fs.readFileSync(src))) { fs.rmSync(src, { force: true }); return [200, { name }]; }
      name = `${base} (${i})`;
    }
    fs.renameSync(src, fileOf(space, name));
    return [200, { name }];
  }

  const name = String(j.vault || "");
  if (!validName(name)) return [400, { error: "That isn't a good name for a vault" }];
  const f = fileOf(space, name);
  if (op === "init") {
    if (fs.existsSync(f)) return [409, { error: "There is a vault with that name already" }];
    const k = keyOk(j);
    if (!k || !/^[a-f0-9]{64}$/.test(String(j.auth || ""))) return [400, { error: "Bad key" }];
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(f + ".tmp", headBuf({ v: 1, ...k, auth: j.auth }));
    fs.renameSync(f + ".tmp", f);
    return [200, { ok: true }];
  }
  let v; try { v = load(f); } catch (e) { return [400, { error: e.message }]; }
  if (op === "meta") return [200, v ? { exists: true, ...v.key, rev: v.index ? v.index[2] : 0 } : { exists: false }];
  if (!v) return [404, { error: "There is no vault called " + name }];

  // every change needs the token only an unlocked vault has (compared in constant time)
  if (["rekey", "setindex", "put", "del", "wipe"].includes(op)) {
    const a = Buffer.from(sha(j.token || ""), "hex"), b = Buffer.from(String(v.head.auth || ""), "hex");
    if (!/^[a-f0-9]{64}$/.test(String(j.token || "")) || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return [403, { error: "Unlock the vault first" }];
  }
  const rev = v.index ? v.index[2] : 0;
  if (op === "rekey") {
    const k = keyOk(j); if (!k) return [400, { error: "Bad key" }];
    const len = Buffer.byteLength(JSON.stringify(k));
    append(f, v, T_KEY, [Buffer.from(JSON.stringify(k), "utf8")]); v.key = k; v.dead += 5 + len;
    // the old wrapped key goes from the file at once: written again with the new one in the header
    compact(f, v, true);
    return [200, { ok: true }];
  }
  if (op === "index") return [200, { rev, data: v.index ? readAt(f, v.index[0], v.index[1]).toString("base64") : "" }];
  if (op === "setindex") {
    if (Number(j.rev) !== rev) return [409, { error: "The vault changed on another device", rev }];
    const data = b64(j.data, MAX_INDEX); if (!data || data.length < 28) return [400, { error: "Bad list" }];
    const m = Buffer.alloc(4); m.writeUInt32LE(rev + 1);
    if (v.index) v.dead += v.index[1] + 5 + 4;
    v.index = [append(f, v, T_INDEX, [m, data]) + 4, data.length, rev + 1];
    compact(f, v);
    return [200, { rev: rev + 1 }];
  }
  if (op === "put" || op === "get") {
    const n = Math.floor(Number(j.n));
    if (!ID.test(String(j.id || "")) || !(n >= 0 && n < MAX_N)) return [400, { error: "Bad piece" }];
    const k = j.id + ":" + n;
    if (op === "get") { const pc = v.pieces.get(k); return pc ? [200, { data: readAt(f, pc[0], pc[1]).toString("base64") }] : [404, { error: "That piece isn't in the vault" }]; }
    const data = b64(j.data, MAX_PIECE); if (!data || data.length < 28) return [400, { error: "Bad piece" }];
    const m = Buffer.alloc(28), at = Date.now(); Buffer.from(j.id, "hex").copy(m, 0); m.writeUInt32LE(n, 16); m.writeDoubleLE(at, 20);
    const old = v.pieces.get(k); if (old) v.dead += old[1] + 5 + 28;
    v.pieces.set(k, [append(f, v, T_PIECE, [m, data]) + 28, data.length, at]);
    return [200, { ok: true }];
  }
  if (op === "del") {
    if (!ID.test(String(j.id || ""))) return [400, { error: "Bad file" }];
    let had = false;
    for (const [k, pc] of v.pieces) if (k.startsWith(j.id + ":")) { had = true; v.dead += pc[1] + 5 + 28; v.pieces.delete(k); }
    if (had) { append(f, v, T_DEL, [Buffer.from(j.id, "hex")]); v.dead += 5 + 16; compact(f, v); }
    return [200, { ok: true }];
  }
  if (op === "ids") {
    const ids = new Map();
    for (const [k, pc] of v.pieces) { const id = k.slice(0, 32); ids.set(id, Math.max(ids.get(id) || 0, pc[2])); }
    return [200, { ids: [...ids].map(([id, at]) => ({ id, at })) }];
  }
  if (op === "wipe") { fs.rmSync(f, { force: true }); cache.delete(f); return [200, { ok: true }]; }
  return [404, { error: "Unknown vault request" }];
}

module.exports = { handle, ROOT, INCOMING, EXT, dirOf, fileOf, validName, _load: load };
