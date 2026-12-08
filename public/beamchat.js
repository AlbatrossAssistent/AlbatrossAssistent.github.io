"use strict";
(() => {
  let users = [], pcStatus = "", selected = null, hostKey = "", polling = false, threadVersion = 0;
  const recentAttempts = new Map(), announced = new Map(), notices = new Set();
  let rendered = "";
  const visible = () => !document.hidden && $("#filesDlg").open && !$('#filesDlg [data-fp="chats"]').hidden;
  const currentPC = () => remotePC() ? hostBase() : "local";
  const pcConfigured = () => remotePC() || hosting() || connected || (location.port === "4747" && /^(localhost|127\.0\.0\.1)$/.test(location.hostname));
  const api = (action, data = {}) => pcCall("/pc/beamchat", { action, name: S.files.name || window.albAcct?.displayName?.(), ...data });
  const prefix = cid => "beamMsg." + beamUid + "." + cid + ".";
  const keyOf = (cid, m) => prefix(cid) + (m.mine ? "out." : "in.") + m.id;
  function history(cid) {
    const start = "burrow." + prefix(cid), rows = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(start)) { const row = store.get(key.slice(7), null); if (row) rows.push(row); }
    }
    return rows.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  }
  function save(cid, row) {
    if (!store.set(keyOf(cid, row), row)) throw Error("Device storage is full. Your message could not be saved.");
    const delivered = history(cid).filter(m => !m.pending);
    for (const old of delivered.slice(0, -300)) store.del(keyOf(cid, old));
  }
  const unread = cid => history(cid).filter(m => !m.mine && !m.read).length;
  function paintList(el, rows, empty) {
    el.replaceChildren();
    if (!rows.length) { el.textContent = empty; return; }
    for (const row of rows) el.appendChild(personRow(row.name, row.hint, smallBtn("Chat", row.open)));
  }
  function directory() {
    const locals = [...users].sort((a,b) => b.updated - a.updated || a.name.localeCompare(b.name)).map(p => ({
      name: users.some(other => other.id !== p.id && other.name === p.name) ? p.name + " · " + p.id.slice(0, 6) : p.name, hint: p.unread ? p.unread + " unread" : Date.now() - p.last < 120000 ? "Online" : "Last seen " + ago(p.last),
      open: () => open("pc", p.id, p.name)
    }));
    paintList($("#beamUsers"), locals, pcStatus || "Other signed-in users appear when they connect to this PC.");
    paintList($("#beamContacts"), contacts.map(c => ({ name: c.name, hint: unread(c.cid) ? unread(c.cid) + " unread" : onlineByCid(c.cid) ? "Online" : "Offline",
      open: () => open("contact", c.cid, c.name) })), "Add a contact in People to start a conversation.");
    setBadge("#beamUnread", users.reduce((n, u) => n + u.unread, 0) + contacts.reduce((n, c) => n + unread(c.cid), 0));
  }
  function messages(rows) {
    const snapshot = JSON.stringify(rows);
    if (rendered === snapshot) return;
    rendered = snapshot;
    const el = $("#beamLog"), bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    el.replaceChildren();
    if (!rows.length) el.textContent = "No messages yet.";
    for (const m of rows) {
      const item = document.createElement("div");
      item.className = "bm-message" + (m.mine ? " bm-mine" : "");
      item.textContent = m.text;
      const label = document.createElement("small");
      label.textContent = new Date(m.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) + (m.pending ? " · Waiting for delivery" : "");
      item.appendChild(label); el.appendChild(item);
    }
    if (bottom) el.scrollTop = el.scrollHeight;
  }
  function contactThread() {
    if (selected?.kind !== "contact") return;
    const list = history(selected.id);
    if (visible()) for (const m of list) if (!m.mine && !m.read) { m.read = true; store.set(keyOf(selected.id, m), m); }
    messages(list);
    $("#beamStatus").textContent = onlineByCid(selected.id) ? (list.length >= 300 ? "Showing up to 300 delivered messages." : "") : "Messages wait on this device until both contacts have Beam online.";
  }
  async function pcThread(s) {
    const version = ++threadVersion;
    try {
      const result = await api("thread", { to: s.id });
      if (s !== selected || version !== threadVersion || hostKey !== currentPC()) return;
      messages(result.messages.map(m => ({ ...m, mine: m.from === beamUid })));
      $("#beamStatus").textContent = result.messages.length >= 300 ? "Showing the most recent 300 messages." : "";
    } catch (e) { if (s === selected && version === threadVersion) $("#beamStatus").textContent = e.message; }
  }
  function back() {
    selected = null; rendered = ""; $("#beamThread").hidden = true; $("#beamDirectory").hidden = false;
    $("#beamText").value = ""; $("#beamLog").replaceChildren(); $("#beamStatus").textContent = "";
    $("#beamCompose button").disabled = false; directory();
  }
  function open(kind, id, name) {
    if (!beamUid || guestMode) return;
    if (kind === "contact" ? !isContact(id) : !users.some(p => p.id === id)) return;
    if (!$("#filesDlg").open) openFiles("chats"); else filesTab("chats");
    rendered = ""; selected = { kind, id };
    const notice = (kind === "pc" ? "beam-pc-" : "beam-") + id; notify(notice, null); notices.delete(notice); $("#beamDirectory").hidden = true; $("#beamThread").hidden = false;
    $("#beamTitle").textContent = name; $("#beamLog").replaceChildren(); $("#beamText").value = "";
    $("#beamCompose button").disabled = false;
    if (kind === "contact") contactThread(); else { $("#beamStatus").textContent = "Loading messages…"; pcThread(selected); }
    directory(); $("#beamText").focus();
  }
  async function flush(cid) {
    const p = onlineByCid(cid), owner = beamUid;
    if (!p || guestMode || !isContact(cid)) return;
    for (const m of history(cid)) {
      if (!m.mine || !m.pending || owner !== beamUid || onlineByCid(cid) !== p) continue;
      const key = keyOf(cid, m);
      if (Date.now() - (recentAttempts.get(key) || 0) < 12000) continue;
      recentAttempts.set(key, Date.now());
      try { await peerSend(p.id, { t: "message", id: m.id, text: m.text }); } catch { break; }
    }
  }
  async function receive(from, o) {
    if (!beamUid || guestMode || !isContact(from.cid) || !/^[\w-]{8,64}$/.test(o.id || "")) return;
    const cid = from.cid;
    if (o.t === "message-received") {
      const key = keyOf(cid, { mine: true, id: o.id }), m = store.get(key, null);
      if (m?.pending) { m.pending = false; save(cid, m); recentAttempts.delete(key); }
    } else {
      if (typeof o.text !== "string" || !o.text.trim() || o.text.length > 2000) return;
      const m = { id: o.id, text: o.text, at: Date.now(), mine: false, read: visible() && selected?.kind === "contact" && selected.id === cid };
      if (!store.get(keyOf(cid, m), null)) {
        save(cid, m);
        if (!m.read) notices.add("beam-" + cid);
        if (!m.read) notify("beam-" + cid, { who: from.name, title: from.name, text: "New Beam message", actions: [["Open chat", () => open("contact", cid, from.name), true]] });
      }
      await peerSend(from.id, { t: "message-received", id: o.id });
    }
    if (selected?.id === cid) contactThread();
    directory();
  }
  async function refresh() {
    if (hostKey !== currentPC()) { hostKey = currentPC(); users = []; announced.clear(); if (selected?.kind === "pc") back(); }
    if (!beamUid || guestMode || !pcConfigured()) {
      users = []; pcStatus = !beamUid ? "Sign in to see users of this PC." : "Connect to your PC to see its users.";
      if (selected?.kind === "pc") back();
      directory(); return;
    }
    if (polling || document.hidden) return;
    const owner = beamUid, host = hostKey; polling = true;
    try {
      const j = await api("list");
      if (owner !== beamUid || host !== currentPC()) return;
      if (!Array.isArray(j.users)) throw Error("Update the Albatross host on this PC to use Beam chat.");
      users = j.users; pcStatus = "";
      for (const p of users) {
        if (p.unread && announced.get(p.id) !== p.updated && !(visible() && selected?.kind === "pc" && selected.id === p.id)) {
          notices.add("beam-pc-" + p.id);
          notify("beam-pc-" + p.id, { who: p.name, title: p.name, text: "New Beam message", actions: [["Open chat", () => open("pc", p.id, p.name), true]] });
        }
        announced.set(p.id, p.updated);
      }
      if (visible() && selected?.kind === "pc") await pcThread(selected);
    } catch (e) {
      if (owner !== beamUid || host !== currentPC()) return;
      pcStatus = /404|unknown|not allowed/i.test(e.message) ? "Update the Albatross host on this PC to use Beam chat." : e.message;
      if (selected?.kind === "pc") $("#beamStatus").textContent = pcStatus;
    } finally { polling = false; directory(); }
  }
  function contactsChanged() {
    if (selected?.kind === "contact" && !isContact(selected.id)) back(); else contactThread();
    directory(); for (const c of contacts) flush(c.cid).catch(() => {});
  }
  $("#beamCompose").onsubmit = async e => {
    e.preventDefault();
    const s = selected, text = $("#beamText").value.trim();
    if (!s || !text || !beamUid || guestMode || $("#beamCompose button").disabled) return;
    $("#beamCompose button").disabled = true;
    try {
      if (s.kind === "pc") {
        if (hostKey !== currentPC() || !pcConfigured()) throw Error("Reconnect to this PC to send.");
        if (s.draft?.text !== text) s.draft = { id: crypto.randomUUID(), text };
        const j = await api("send", { to: s.id, ...s.draft });
        if (selected !== s || hostKey !== currentPC()) return;
        s.draft = null; ++threadVersion;
        messages(j.messages.map(m => ({ ...m, mine: m.from === beamUid }))); $("#beamStatus").textContent = "";
      } else {
        if (!isContact(s.id)) return;
        save(s.id, { id: crypto.randomUUID(), text, at: Date.now(), mine: true, pending: true });
        contactThread(); flush(s.id).catch(() => {});
      }
      if ($("#beamText").value.trim() === text) $("#beamText").value = "";
    } catch (err) { if (s === selected) $("#beamStatus").textContent = err.message; }
    finally { if (s === selected) $("#beamCompose button").disabled = false; }
  };
  $("#beamBack").onclick = () => { back(); refresh(); };
  $("#beamAdd").onclick = () => filesTab("people");
  function reset() { for (const key of notices) notify(key, null); notices.clear(); users = []; recentAttempts.clear(); announced.clear(); back(); refresh(); }
  window.beamChat = { refresh, reset, open, receive, contactsChanged };
  window.addEventListener("storage", e => { if (e.key?.startsWith("burrow.beamMsg." + beamUid + ".")) contactsChanged(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { refresh(); contactsChanged(); } });
  async function tick() { try { await refresh(); contactsChanged(); } finally { setTimeout(tick, visible() ? 3500 : 20000); } }
  setTimeout(tick, 1000);
})();
