"use strict";
// Contact attachments stay in the sender's browser until the recipient requests a copy.
// PC attachments use the authenticated conversation endpoint, including each file chunk.
const BeamFiles = (() => {
  const max = 25 * 1024 * 1024, pcChunk = 48 * 1024, peerChunk = 192 * 1024, requests = new Map();
  let db;
  function database() {
    if (!db) db = new Promise((ok, no) => {
      const r = indexedDB.open("albatross-beam-files", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("files");
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
    }).catch(e => { db = null; throw e; });
    return db;
  }
  async function stored(action, key, blob) {
    const d = await database();
    return new Promise((ok, no) => {
      const tx = d.transaction("files", action === "get" ? "readonly" : "readwrite");
      const store = tx.objectStore("files"), req = action === "put" ? store.put(blob, key) : store[action](key);
      tx.oncomplete = () => ok(req.result); tx.onabort = () => no(tx.error || Error("File storage unavailable."));
    });
  }
  const valid = f => !!f && typeof f.name === "string" && !!f.name.trim() && f.name.length <= 180 && Number.isSafeInteger(f.size) && f.size >= 0 && f.size <= max;
  async function upload(api, file, id, to, alive, progress) {
    const info = { name: file.name.slice(0, 180), size: file.size };
    let offset = 0;
    do {
      if (!alive()) throw Error("Upload interrupted. Reopen the chat to try again.");
      const data = toB64(new Uint8Array(await file.slice(offset, offset + pcChunk).arrayBuffer()));
      if (!alive()) throw Error("Upload interrupted.");
      const result = await api("upload", { id, to, file: info, offset, data });
      if (!Number.isSafeInteger(result.offset) || result.offset < 0 || result.offset > file.size || (file.size && result.offset === offset))
        throw Error("The PC did not accept the file chunk.");
      offset = result.offset; progress(offset);
    } while (offset < file.size);
    return info;
  }
  function ask(cid, id, offset) {
    const peer = onlineByCid(cid);
    if (!peer) throw Error("The sender needs to be online for the first download.");
    const req = crypto.randomUUID();
    return new Promise((ok, no) => {
      const fail = err => { clearTimeout(timer); requests.delete(req); no(err); };
      const timer = setTimeout(() => fail(Error("File transfer timed out. Try again.")), 15000);
      requests.set(req, { cid, id, offset, owner: beamUid, finish: packet => {
        clearTimeout(timer); requests.delete(req);
        if (packet.missing) no(Error("The sender no longer has this file.")); else ok(packet.data);
      }, fail });
      peerSend(peer.id, { t: "beam-file-get", id, offset, req }).catch(fail);
    });
  }
  async function packet(from, o, ownKey) {
    if (typeof o.req !== "string" || o.req.length > 64 || !Number.isSafeInteger(o.offset) || o.offset < 0) return;
    if (o.t === "beam-file-data") {
      const r = requests.get(o.req);
      if (r?.owner === beamUid && r.cid === from.cid && r.id === o.id && r.offset === o.offset &&
          (o.missing === true || (typeof o.data === "string" && o.data.length <= peerChunk * 4 / 3))) r.finish(o);
      return;
    }
    const owner = beamUid, m = store.get(ownKey, null);
    let blob;
    if (m?.mine && !m.deleted && valid(m.file) && o.offset < m.file.size) blob = await stored("get", ownKey);
    const data = blob ? toB64(new Uint8Array(await blob.slice(o.offset, o.offset + peerChunk).arrayBuffer())) : null;
    if (owner !== beamUid || onlineByCid(from.cid)?.id !== from.id) return;
    await peerSend(from.id, { t: "beam-file-data", req: o.req, id: o.id, offset: o.offset,
      ...(data && !store.get(ownKey, null)?.deleted ? { data } : { missing: true }) });
  }
  async function get(s, m, key, api, alive, progress) {
    if (s.kind === "contact") {
      const blob = await stored("get", key);
      if (blob) return blob;
      if (m.mine) throw Error("This file is no longer stored on this device.");
    }
    const parts = [];
    for (let offset = 0; offset < m.file.size;) {
      if (!alive()) throw Error("File transfer interrupted.");
      const data = s.kind === "pc" ? (await api("download", { to: s.id, id: m.id, author: m.from, offset })).data : await ask(s.id, m.id, offset);
      const bytes = b64ToU8(data);
      if (!bytes.length || offset + bytes.length > m.file.size) throw Error("The file is incomplete.");
      parts.push(bytes); offset += bytes.length; progress(offset);
    }
    if (!alive()) throw Error("File transfer interrupted.");
    const blob = new Blob(parts);
    if (s.kind === "contact") await stored("put", key, blob);
    return blob;
  }
  function reset() { for (const r of requests.values()) r.fail(Error("Account changed.")); }
  return { max, valid, upload, packet, get, reset, store: (key, file) => stored("put", key, file), remove: key => stored("delete", key) };
})();
