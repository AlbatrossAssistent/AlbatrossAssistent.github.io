"use strict";
(() => {
  let users = [], pcStatus = "", selected = null, hostKey = "", polling = false, threadVersion = 0;
  const recentAttempts = new Map(), announced = new Map(), notices = new Set();
  let rendered = "", rowsNow = [], filesOnly = false, pcFeatures = [], directoryStamp = "";
  const drafts = new Map(), downloads = new Set();
  const status = text => { $("#beamStatus").textContent = text; };
  const draftKey = s => JSON.stringify([beamUid, s.kind, s.kind === "pc" ? currentPC() : "", s.id]);
  function draft(s) {
    const key = draftKey(s);
    if (!drafts.has(key)) drafts.set(key, { text: "", file: null });
    return drafts.get(key);
  }
  const svg = d => '<svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="' + d + '"/></svg>';
  function node(tag, cls, text) { const el = document.createElement(tag); if (cls) el.className = cls; if (text) el.textContent = text; return el; }
  const progress = (s, text) => { if (selected === s) status(text); };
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
    const delivered = history(cid).filter(m => !m.pending && !m.pendingDelete && !m.readOwed);
    for (const old of delivered.slice(0, -300)) { const key = keyOf(cid, old); store.del(key); if (old.file) BeamFiles.remove(key).catch(() => {}); }
  }
  const unread = cid => history(cid).filter(m => !m.mine && !m.read && !m.deleted && !m.hidden).length;
  function paintList(el, rows, empty) {
    const query = $("#beamSearch").value.trim().toLocaleLowerCase();
    el.replaceChildren();
    for (const r of rows.filter(r => (r.name + " " + r.hint).toLocaleLowerCase().includes(query))) {
      const btn = node("button", "bm-chat-row" + (r.online ? " online" : "")); btn.type = "button";
      btn.setAttribute("aria-current", String(selected?.kind === r.kind && selected.id === r.id));
      const info = node("span", "bm-person"); info.append(node("b", "", r.name), node("small", "", r.hint));
      btn.append(pav(r.name), info);
      if (r.count) btn.append(node("span", "bm-count", String(r.count)));
      btn.onclick = () => open(r.kind, r.id, r.name); el.append(btn);
    }
    if (!el.children.length) el.append(node("p", "bm-note", query ? "No matches" : empty));
  }
  function directory() {
    const locals = [...users].sort((a,b) => b.updated - a.updated || a.name.localeCompare(b.name)).map(p => ({
      kind: "pc", id: p.id, name: users.some(o => o.id !== p.id && o.name === p.name) ? p.name + " · " + p.id.slice(0, 6) : p.name,
      hint: p.preview || (Date.now() - p.last < 120000 ? "Online" : "Last seen " + ago(p.last)), online: Date.now() - p.last < 120000, count: p.unread
    }));
    const saved = contacts.map(c => {
      const last = history(c.cid).filter(m => !m.hidden).at(-1), online = !!onlineByCid(c.cid);
      return { kind: "contact", id: c.cid, name: c.name, online, at: last?.at || 0, count: unread(c.cid),
        hint: last ? last.deleted ? "Message deleted" : last.text || last.file?.name : online ? "Online" : "Offline" };
    }).sort((a,b) => b.at - a.at || a.name.localeCompare(b.name));
    const stamp = JSON.stringify([locals, saved, selected?.kind, selected?.id, pcStatus, $("#beamSearch").value]);
    if (stamp !== directoryStamp) {
      directoryStamp = stamp; paintList($("#beamUsers"), locals, pcStatus || "Other signed-in users appear when they connect to this PC.");
      paintList($("#beamContacts"), saved, "Add a contact to start a conversation.");
    }
    if (selected) {
      const who = (selected.kind === "pc" ? locals : saved).find(p => p.id === selected.id);
      $("#beamPresence").textContent = (selected.kind === "pc" ? "User of this PC" : "Contact") + " · " + (who?.online ? "Online" : "Offline");
    }
    setBadge("#beamUnread", [...locals,...saved].reduce((n, r) => n + r.count, 0));
  }
  function receipt(m) {
    const state = m.pending ? "Waiting for delivery" : m.readAt ? "Read" : selected.kind === "contact" || m.deliveredAt ? "Delivered" : "Sent";
    const tag = node("span", "bm-receipt" + (state === "Read" ? " read" : ""));
    tag.setAttribute("role","img"); tag.setAttribute("aria-label",state); tag.title = state;
    tag.innerHTML = svg(state === "Waiting for delivery" ? "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l3 2" :
      state === "Sent" ? "M4 13l4 4L20 5" : "M1 13l4 4L17 5m-6 10 2 2L24 6");
    return tag;
  }
  function messages(rows) {
    rowsNow = rows;
    const snapshot = JSON.stringify([rows, filesOnly]);
    if (rendered === snapshot) return;
    const first = !rendered; rendered = snapshot;
    const el = $("#beamLog"), bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    const active = el.querySelector('.bm-menu-trigger[aria-expanded="true"]')?.dataset.key;
    el.replaceChildren(); let day = "";
    for (const m of rows.filter(m => !m.hidden && (!filesOnly || (m.file && !m.deleted)))) {
      const date = new Date(m.at), today = date.toLocaleDateString(undefined,{ weekday:"short", month:"short", day:"numeric", year:"numeric" });
      if (today !== day) { day = today; el.append(node("div","bm-day",day)); }
      const item = node("div", "bm-message" + (m.mine ? " bm-mine" : "") + (m.deleted ? " bm-deleted" : ""));
      if (m.file && !m.deleted) {
        const file = node("button","bm-file"); file.type = "button"; file.title = "Download " + m.file.name;
        const name = node("span","",m.file.name); name.append(node("small","",fsize(m.file.size) + " · Download"));
        file.innerHTML = svg("M6 3h8l4 4v14H6zM14 3v5h4"); file.append(name); file.onclick = () => downloadFile(m); item.append(file);
      }
      if (m.text || m.deleted) item.append(node("p","bm-body",m.deleted ? "Message deleted" : m.text));
      const meta = node("div","bm-meta"), clock = node("time","",date.toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" }));
      clock.dateTime = date.toISOString(); meta.append(clock);
      if (m.mine && !m.deleted) meta.append(receipt(m));
      if (m.pendingDelete) meta.append(node("span","","Deletion queued"));
      const key = (m.mine ? "out." : "in.") + m.id, menu = node("div","bm-actions"), toggle = node("button","bm-menu-trigger","⋯");
      toggle.type = "button"; toggle.dataset.key = key; toggle.setAttribute("aria-label","Message actions");
      menu.hidden = active !== key; toggle.setAttribute("aria-expanded",String(!menu.hidden));
      toggle.onclick = () => { menu.hidden = !menu.hidden; toggle.setAttribute("aria-expanded",String(!menu.hidden)); };
      if (m.text && !m.deleted) menu.append(smallBtn("Copy", () => copy(m.text)));
      menu.append(sureBtn("Hide for me", () => changeMessage(m, "hide")));
      if (m.mine && !m.deleted) menu.append(sureBtn("Delete for everyone", () => changeMessage(m, "delete")));
      meta.append(toggle); item.append(meta,menu); el.append(item);
    }
    if (!el.children.length) el.append(node("p","bm-note",filesOnly ? "No shared files yet." : "No messages yet."));
    if (first || bottom) el.scrollTop = el.scrollHeight;
  }
  async function changeMessage(m, action) {
    const s = selected; if (!s || guestMode) return;
    try {
      if (s.kind === "pc") {
        if (!pcFeatures.includes("delete")) throw Error("Update the PC host to manage messages.");
        const r = await api(action,{to:s.id,id:m.id,author:m.from});
        if (selected !== s) return; ++threadVersion; messages(r.messages.map(x => ({...x, mine:x.from === beamUid})));
      } else {
        const key = keyOf(s.id, m), row = store.get(key, null); if (!row) return;
        if (action === "hide") row.hidden = true;
        else {
          row.deleted = true; row.text = ""; row.pending = false; row.pendingDelete = true;
          if (row.file) { delete row.file; BeamFiles.remove(key).catch(() => {}); }
        }
        save(s.id,row); contactThread(); flush(s.id).catch(() => {});
      }
      directory(); refresh();
    } catch (e) { progress(s,e.message); }
  }
  async function downloadFile(m) {
    const s = selected, owner = beamUid, key = keyOf(s.id,m), id = draftKey(s) + key;
    if (downloads.has(id)) return;
    const alive = () => selected === s && owner === beamUid && (s.kind !== "pc" || hostKey === currentPC()) &&
      rowsNow.some(r => r.mine === m.mine && r.id === m.id && !r.deleted && !r.hidden);
    downloads.add(id); progress(s,"Downloading " + m.file.name + "…");
    try {
      const blob = await BeamFiles.get(s,m,key,api,alive,n => progress(s,"Downloading " + fsize(n) + " of " + fsize(m.file.size)));
      if (alive()) { download(m.file.name,blob); progress(s,"Downloaded " + m.file.name); }
    } catch (e) { progress(s,e.message); } finally { downloads.delete(id); }
  }
  function contactThread() {
    if (selected?.kind !== "contact") return;
    const list = history(selected.id);
    if (visible() && !filesOnly) for (const m of list) if (!m.mine && !m.read && !m.hidden && !m.deleted) {
      m.read = true; m.readOwed = true; store.set(keyOf(selected.id, m), m);
    }
    messages(list);
  }
  async function pcThread(s) {
    const version = ++threadVersion, owner = beamUid;
    const current = () => s === selected && version === threadVersion && owner === beamUid && hostKey === currentPC();
    try {
      const result = await api("thread", { to: s.id, markRead:false });
      if (!current()) return;
      const rows = result.messages.map(m => ({ ...m, mine: m.from === beamUid }));
      messages(rows);
      const last = rows.filter(m => !m.mine && !m.deleted).at(-1);
      if (pcFeatures.includes("receipts") && visible() && !filesOnly && last && !last.readAt) await api("read",{to:s.id,id:last.id});
    } catch (e) { if (current()) status(e.message); }
  }
  function attachment() {
    const d = selected && draft(selected);
    $("#beamAttachment").hidden = !d?.file;
    $("#beamAttachment span").textContent = d?.file ? d.file.name + " · " + fsize(d.file.size) : "";
    $("#beamSend").disabled = !!d?.busy;
  }
  function fitText() { const el = $("#beamText"); el.style.height = "auto"; el.style.height = Math.min(130,el.scrollHeight) + "px"; }
  function back() {
    selected = null; rendered = ""; rowsNow = []; $("#beamThread").hidden = true; $("#beamWelcome").hidden = false;
    $("#beamDirectory").parentElement.classList.remove("bm-active");
    $("#beamText").value = ""; $("#beamLog").replaceChildren(); status(""); attachment(); directory();
  }
  function open(kind, id, name) {
    if (!beamUid || guestMode || (kind === "contact" ? !isContact(id) : !users.some(p => p.id === id))) return;
    if (!$("#filesDlg").open) openFiles("chats"); else filesTab("chats");
    rendered = ""; rowsNow = []; selected = { kind, id }; filesOnly = false;
    const notice = (kind === "pc" ? "beam-pc-" : "beam-") + id; notify(notice, null); notices.delete(notice);
    $("#beamDirectory").parentElement.classList.add("bm-active"); $("#beamThread").hidden = false; $("#beamWelcome").hidden = true;
    $("#beamFilesOnly").setAttribute("aria-pressed","false");
    $("#beamTitle").textContent = name; pav(name,$("#beamAvatar")); $("#beamLog").replaceChildren();
    $("#beamText").value = draft(selected).text; status(""); fitText(); attachment();
    if (kind === "contact") { contactThread(); flush(id).catch(() => {}); } else pcThread(selected);
    directory();
    if (matchMedia("(min-width: 661px)").matches) $("#beamText").focus();
  }
  async function flush(cid) {
    const p = onlineByCid(cid), owner = beamUid;
    if (!p || guestMode || !isContact(cid)) return;
    for (const m of history(cid)) {
      if (owner !== beamUid || onlineByCid(cid) !== p) return;
      const type = m.mine ? (m.pendingDelete ? "beam-delete" : m.pending ? "message" : "") : m.readOwed ? "beam-read" : "";
      if (!type) continue;
      const key = type + keyOf(cid, m);
      if (Date.now() - (recentAttempts.get(key) || 0) < 12000) continue;
      recentAttempts.set(key,Date.now());
      const packet = {t:type,id:m.id};
      if (type === "message") { packet.text = m.text || m.file?.name; if (m.file) { packet.file = m.file; packet.caption = m.text; } }
      try { await peerSend(p.id,packet); } catch { break; }
    }
  }
  async function receive(from, o) {
    if (!beamUid || guestMode || !isContact(from.cid) || !/^[\w-]{8,64}$/.test(o.id || "")) return;
    const cid = from.cid, owner = beamUid, outKey = keyOf(cid,{mine:true,id:o.id}), inKey = keyOf(cid,{mine:false,id:o.id});
    if (o.t === "beam-file-get" || o.t === "beam-file-data") return BeamFiles.packet(from,o,outKey);
    const outgoing = store.get(outKey,null), incoming = store.get(inKey,null);
    let response = "";
    if (o.t === "beam-read-ack") {
      if (incoming?.readOwed) { incoming.readOwed = false; save(cid,incoming); recentAttempts.delete("beam-read" + inKey); }
    } else if (o.t === "beam-read" || o.t === "message-received") {
      if (outgoing) {
        outgoing.pending = false;
        if (o.t === "beam-read") outgoing.readAt ||= Date.now();
        save(cid,outgoing); recentAttempts.delete("message" + outKey);
      }
      if (o.t === "beam-read") response = "beam-read-ack";
    } else if (o.t === "beam-delete-ack") {
      if (outgoing?.pendingDelete) { outgoing.pendingDelete = false; save(cid,outgoing); recentAttempts.delete("beam-delete" + outKey); }
    } else if (o.t === "beam-delete") {
      const m = incoming || {id:o.id,at:Date.now(),mine:false};
      if (m.file) BeamFiles.remove(inKey).catch(() => {});
      delete m.file; Object.assign(m,{deleted:true,read:true,readOwed:false,text:""}); save(cid,m); response = "beam-delete-ack";
    } else if (o.t === "message") {
      if (typeof o.text !== "string" || o.text.length > 2000 || (o.file && !BeamFiles.valid(o.file)) || (!o.text.trim() && !o.file)) return;
      if (!incoming) {
        const text = o.file && typeof o.caption === "string" ? o.caption.slice(0,2000) : o.text;
        save(cid,{id:o.id,text,at:Date.now(),mine:false,read:false,...(o.file && {file:{name:o.file.name,size:o.file.size}})});
        if (!(visible() && selected?.kind === "contact" && selected.id === cid && !filesOnly)) {
          notices.add("beam-" + cid);
          notify("beam-" + cid,{who:from.name,title:from.name,text:"New Beam message",actions:[["Open chat",() => open("contact",cid,from.name),true]]});
        }
      }
      response = "message-received";
    } else return;
    if (selected?.kind === "contact" && selected.id === cid) contactThread();
    directory();
    if (response) await peerSend(from.id,{t:response,id:o.id});
    if (owner === beamUid && o.t === "message") flush(cid).catch(() => {});
  }
  async function refresh() {
    if (hostKey !== currentPC()) { hostKey = currentPC(); users = []; pcFeatures = []; announced.clear(); if (selected?.kind === "pc") back(); }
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
      users = j.users; pcFeatures = j.features || []; pcStatus = "";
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
  function attach(file) {
    if (!selected || !file) return;
    if (file.size > BeamFiles.max) return status("Chat attachments can be up to 25 MB.");
    if (selected.kind === "pc" && !pcFeatures.includes("files")) return status("Update the PC host to attach files.");
    const d = draft(selected); if (d.busy) return; d.file = file; d.retry = null; attachment(); status("");
  }
  $("#beamAttach").onclick = () => $("#beamFile").click();
  wireDrop($("#beamThread"),$("#beamFile"), files => {
    if (files.length === 1) attach(files[0]); else status("Attach one file per message.");
  });
  $("#beamDetach").onclick = () => { if (!selected || draft(selected).busy) return; draft(selected).file = null; attachment(); };
  $("#beamSearch").oninput = directory;
  $("#beamFilesOnly").onclick = () => {
    filesOnly = !filesOnly; $("#beamFilesOnly").setAttribute("aria-pressed",String(filesOnly)); messages(rowsNow);
    if (!filesOnly && selected) { if (selected.kind === "pc") pcThread(selected); else { contactThread(); flush(selected.id).catch(() => {}); } }
  };
  $("#beamText").oninput = () => { if (selected) draft(selected).text = $("#beamText").value; fitText(); };
  $("#beamText").onkeydown = e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); $("#beamCompose").requestSubmit(); }
  };
  $("#beamCompose").onsubmit = async e => {
    e.preventDefault();
    const s = selected; if (!s || !beamUid || guestMode) return;
    const d = draft(s), owner = beamUid, text = $("#beamText").value.trim(), file = d.file;
    if (d.busy || (!text && !file)) return;
    const alive = () => owner === beamUid && selected === s && (s.kind !== "pc" || hostKey === currentPC());
    if (!d.retry || d.retry.text !== text || d.retry.file !== file) d.retry = {id:crypto.randomUUID(),text,file};
    const id = d.retry.id, info = file && {name:file.name.slice(0,180),size:file.size};
    d.busy = true; attachment(); status("");
    try {
      if (s.kind === "pc") {
        if (!pcConfigured() || !alive()) throw Error("Reconnect to this PC to send.");
        if (file) await BeamFiles.upload(api,file,id,s.id,alive,n => progress(s,"Uploading " + fsize(n) + " of " + fsize(file.size)));
        if (!alive()) throw Error("Upload interrupted.");
        const r = await api("send",{id,to:s.id,text,file:info});
        if (alive()) { ++threadVersion; messages(r.messages.map(m => ({...m,mine:m.from === beamUid}))); }
      } else {
        if (!isContact(s.id)) return;
        const row = {id,text,at:Date.now(),mine:true,pending:true,...(info && {file:info})};
        const key = keyOf(s.id,row);
        if (file) await BeamFiles.store(key,file);
        if (owner !== beamUid || !isContact(s.id)) { if (file) await BeamFiles.remove(key); return; }
        try { save(s.id,row); } catch (err) { if (file) await BeamFiles.remove(key); throw err; }
        if (alive()) contactThread(); flush(s.id).catch(() => {});
      }
      d.retry = null; d.file = null;
      if (d.text.trim() === text) d.text = "";
      if (alive()) {
        if ($("#beamText").value.trim() === text) $("#beamText").value = "";
        fitText(); status(s.kind === "contact" && !onlineByCid(s.id) ? "Queued until both contacts are online." : "");
      }
    } catch (err) { progress(s,err.message); }
    finally { d.busy = false; if (alive()) attachment(); directory(); }
  };
  $("#beamBack").onclick = () => { back(); refresh(); };
  $("#beamAdd").onclick = () => filesTab("people");
  function reset() { BeamFiles.reset(); drafts.clear(); downloads.clear(); for (const key of notices) notify(key, null); notices.clear(); users = []; recentAttempts.clear(); announced.clear(); back(); refresh(); }
  window.beamChat = { refresh, reset, open, receive, contactsChanged };
  window.addEventListener("storage", e => { if (e.key?.startsWith("burrow.beamMsg." + beamUid + ".")) contactsChanged(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { refresh(); contactsChanged(); } });
  async function tick() { try { await refresh(); contactsChanged(); } finally { setTimeout(tick, visible() ? 3500 : 20000); } }
  setTimeout(tick, 1000);
})();
