"use strict";
// Tasks: every Claude session on the PC and every request made in one, with where each stands and what needs the person.
// The PC reads all of it from Claude's own files (host/tasks.js); the page asks again every few seconds while it is open.
// Opening a session shows its whole conversation, and an answer written there is handed to Claude on the PC.
// Uses the main page's helpers: $, $$, esc, md, toast, pcCall, connected, store.
(() => {
let data = null, sig = "", timer = 0, q = "", err = "", run = 0, pc = "";
let show = "", days = 7, shown = 60;      // filled in when the page opens: app.js, which has store, loads after this file
const openRows = new Set();
let talk = null;                          // the open conversation: { id, title, r: what the PC sent, from, err }
let listTop = 0, talkTimer = 0;
const drafts = new Map();                 // unsent answers, per session, until the page is closed
const page = () => $("#tasksPage"), here = () => document.body.classList.contains("tasks-view");
const STATE = { working: "Working", waiting: "Needs you", next: "Continues by itself", paused: "Paused", failed: "Failed", stopped: "Stopped", answered: "Answered", done: "Done", open: "Still open" };
const OPEN = ["working", "waiting", "next", "paused", "failed", "stopped", "open"];
const pill = (s) => `<span class="tk-pill tk-${s}"><i></i><span>${STATE[s] || s}</span></span>`;
const TICK = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function when(t) {
  const m = Math.round((Date.now() - t) / 6e4), d = new Date(t), lang = document.documentElement.lang || undefined;
  if (m < 60) return new Intl.RelativeTimeFormat(lang, { numeric: "auto", style: "short" }).format(-Math.max(0, m), "minute");
  const time = d.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : d.toLocaleDateString(lang, { day: "numeric", month: "short" }) + ", " + time;
}

function render() {
  const p = page(); if (!p) return;
  clearTimeout(talkTimer); talk = null; p.classList.remove("tk-talking");
  if (!show) { show = store.get("tasksShow", "all"); days = +store.get("tasksDays", 7) || 7; }
  p.innerHTML = `<div class="mon-wrap tk-wrap">
    <div class="hub-bar"><h1>Tasks</h1><span class="hub-sub">Everything you asked Claude to do on your PC</span><span style="flex:1"></span><span class="mon-state" id="tkState" role="status"></span></div>
    <div id="tkNeeds"></div>
    <div class="home-card"><h3>Sessions</h3><div id="tkSessions"></div></div>
    <div class="home-card"><h3>Your requests</h3>
      <div class="tk-tools"><div class="seg" id="tkShow"><button type="button" data-s="all">All</button><button type="button" data-s="open">Open</button><button type="button" data-s="answered">Answered</button><button type="button" data-s="done">Done</button></div>
        <input class="tk-find" id="tkFind" type="search" placeholder="Search requests" aria-label="Search requests">
        <select id="tkDays" aria-label="How far back"><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option></select></div>
      <div id="tkRequests"></div></div>
    <p class="tk-note">This list fills itself from Claude's files on your PC. "Answered" means Claude finished its answer. Only you know if it's really done, so tick it when it is. Claude in the cloud, on other computers and in the normal Claude chat isn't included. Open a session to read all of it and answer.</p></div>`;
  for (const b of $$("#tkShow button")) b.onclick = () => { show = b.dataset.s; store.set("tasksShow", show); shown = 60; drawRequests(); };
  $("#tkFind").value = q; $("#tkFind").oninput = (e) => { q = e.target.value.trim().toLowerCase(); shown = 60; drawRequests(); };
  $("#tkDays").value = String(days); $("#tkDays").onchange = (e) => { days = +e.target.value; store.set("tasksDays", days); shown = 60; sig = ""; refresh(); };
  p.onclick = click;
  draw(); refresh();
}
async function refresh() {
  clearTimeout(timer); const mine = ++run;
  if (!here() || talk) return;
  const now = S.conn.mode + "|" + S.conn.code; if (now !== pc) { pc = now; if (data) { data = null; sig = ""; draw(); } }      // another PC: its own list
  if (!document.hidden) {
    if (!connected) { err = "Not connected to your PC"; drawState(); }
    else {
      try { const r = await pcCall("/pc/tasks", { days, sig }); if (mine !== run) return; got(r); }
      catch (e) { if (mine !== run) return; err = /unknown|not found|404/i.test(e.message) ? "Update Moonbase on your PC to see your tasks" : e.message.slice(0, 120); drawState(); }
    }
  }
  timer = setTimeout(refresh, data && data.reading !== null ? 2000 : 8000);
}
function got(r) {
  err = "";
  if (r.same) { if (data) data.reading = r.reading; return drawState(); }
  data = r; sig = r.sig || ""; draw();
}
async function mark(kind, id, state) {
  try { got(await pcCall("/pc/tasks", { action: "mark", kind, id, state, days })); } catch (e) { toast(e.message); }
}
function click(e) {
  const o = e.target.closest("[data-open]"); if (o) return openTalk(o.dataset.open, o.dataset.title);
  const m = e.target.closest("[data-mark]"); if (m) return mark(m.dataset.kind, m.dataset.id, m.dataset.mark);
  if (e.target.closest("#tkMore")) { shown += 100; return drawRequests(); }
  const r = e.target.closest(".tk-text"); if (!r) return;
  const id = r.dataset.id, on = !openRows.has(id);
  if (on) openRows.add(id); else openRows.delete(id);
  r.closest(".tk-row").classList.toggle("open", on); r.setAttribute("aria-expanded", on);
}

const opener = (id, title, cls) => `<button class="${cls}" type="button" data-open="${esc(id)}" data-title="${esc(title)}" translate="no">${esc(title)}</button>`;

// ---------- one conversation ----------
function openTalk(id, title) {
  const p = page(); listTop = p.scrollTop; clearTimeout(timer); run++; clearTimeout(talkTimer);
  talk = { id, title, r: null, from: undefined, err: "" };
  p.classList.add("tk-talking");
  p.innerHTML = `<div class="mon-wrap tk-wrap tk-talk">
    <div class="tk-head"><button class="btn small" type="button" id="tkBack">Back</button><h1 translate="no">${esc(title)}</h1><span id="tkTalkState" role="status"></span></div>
    <div class="home-card"><button class="btn small" type="button" id="tkEarlier" hidden>Show earlier</button><div id="tkLines"></div></div>
    <form class="home-card tk-answer" id="tkForm"><p id="tkHow" role="status"></p>
      <textarea id="tkText" rows="3" maxlength="20000" placeholder="Write an answer" aria-label="Write an answer"></textarea>
      <div class="tk-tools"><label class="tk-work"><input type="checkbox" id="tkWork"> <span>Claude may change files in this session's folder</span></label><span style="flex:1"></span>
        <button class="btn small" type="button" id="tkStop" hidden>Stop</button><button class="btn small primary" type="submit" id="tkSend" disabled>Send</button></div></form></div>`;
  p.onclick = (e) => { const b = e.target.closest("[data-pick]"); if (b) { const t = $("#tkText"); t.value = (t.value.trim() ? t.value.trimEnd() + "\n" : "") + b.dataset.pick; t.oninput(); t.focus(); } };
  $("#tkBack").onclick = () => { render(); page().scrollTop = listTop; };
  $("#tkEarlier").onclick = () => { talk.from = Math.max(0, talk.r.from - 30); talk.keep = p.scrollHeight - p.scrollTop; talk.sig = ""; readTalk(); };
  const t = $("#tkText"); t.value = drafts.get(id) || "";
  t.oninput = () => { drafts.set(talk.id, t.value); drawHow(); };
  t.onkeydown = (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("#tkForm").requestSubmit(); } };
  $("#tkForm").onsubmit = (e) => { e.preventDefault(); send(); };
  $("#tkStop").onclick = async () => { try { await pcCall("/pc/tasks", { action: "stop", id: talk.id }); } catch (e) { toast(e.message); } readTalk(); };
  p.scrollTop = 0; drawHow(); readTalk();
}
async function readTalk() {
  clearTimeout(talkTimer); const t = talk; if (!t || !here()) return;
  const mine = t.turn = (t.turn || 0) + 1, at = S.conn.mode + "|" + S.conn.code; if (pc && at !== pc) { pc = at; data = null; sig = ""; return render(); }
  if (!document.hidden) try {
    if (!connected) throw new Error("Not connected to your PC");
    const r = await pcCall("/pc/tasks", { action: "read", id: t.id, from: t.from, sig: t.sig });
    if (t !== talk || mine !== t.turn) return;
    if (r.sessions) throw new Error("Update Moonbase on your PC to read this");      // an older one answers with the list
    t.err = "";
    if (!r.same) { t.r = r; t.sig = r.sig; t.from = r.total ? r.from : undefined; drawTalk(); } else drawHow();
  } catch (e) { if (t !== talk || mine !== t.turn) return; t.err = e.message.slice(0, 200); drawHow(); }
  talkTimer = setTimeout(readTalk, t.r && t.r.way === "ours" ? 2000 : 6000);
}
const WHO = { you: "You", claude: "Claude", question: "Claude asks", error: "Error" }, NOTE = { stop: "Stopped", session: "Message from another session", job: "A background job finished" };
function lineHtml(i) {
  if (NOTE[i.k]) return `<p class="tk-aside"><span>${NOTE[i.k]}</span> · <span>${esc(when(i.t))}</span></p>`;
  const qs = (i.questions || []).map((x) => `<p translate="no"><b>${esc(x.text)}</b></p><div class="tk-picks">${x.options.map((o) => `<button class="btn small" type="button" data-pick="${esc(o)}" translate="no">${esc(o)}</button>`).join("")}</div>`).join("");
  return `<div class="tk-line tk-from-${i.k}"><small><b>${WHO[i.k]}</b> <span>${esc(when(i.t))}</span></small>${i.picture ? "<p><i>With a picture</i></p>" : ""}<div class="${i.k === "you" ? "tk-said" : "md"}" translate="no">${i.k === "you" ? esc(i.text || "") : md((i.text || "").replace(/\[([^\]\n]+)\]\((?!https?:)[^)\n]*\)/g, "$1"))}</div>${qs}</div>`;
}
function drawTalk() {
  const el = $("#tkLines"), p = page(), r = talk.r; if (!el) return;
  const first = !talk.drawn, low = p.scrollHeight - p.scrollTop - p.clientHeight < 160;
  el.innerHTML = r.items.map(lineHtml).join("") + (r.sending ? lineHtml({ k: "you", t: Date.now(), text: r.sending }) : "") || `<p class="tk-empty">Nothing to read yet.</p>`;
  $("#tkEarlier").hidden = !(r.from > 0); drawHow(); talk.drawn = true;
  if (talk.keep) { p.scrollTop = p.scrollHeight - talk.keep; talk.keep = 0; } else if (first || low) p.scrollTop = p.scrollHeight;
}
function drawHow() {
  const how = $("#tkHow"), r = talk && talk.r; if (!how) return;
  $("#tkTalkState").innerHTML = r ? pill(r.state) : "";
  const text = talk.err || (!r ? "Loading…" : r.problem ? r.problem : r.way === "ours" ? "Claude is working on your answer." : r.way === "busy" ? (r.needs ? "Claude is waiting for you in the Claude app. Please answer there." : "Claude is still working. You can answer when it's finished.")
    : r.skipped ? "Claude skipped something because it needed your OK. Allow file changes below, or continue in the Claude app." : r.way === "copy" ? "This session is open in Claude. Your answer goes to a copy, so the two don't get mixed up. The copy isn't shown in the Claude app." : "Claude goes on in this session with your answer.");
  if (how.textContent !== text) how.textContent = text;
  how.classList.toggle("bad", !!(talk.err || (r && r.problem)));
  const can = !!r && !talk.err && !talk.sending && (r.way === "here" || r.way === "copy");
  $("#tkSend").disabled = !can || !$("#tkText").value.trim(); $("#tkSend").textContent = r && r.way === "copy" ? "Send to a copy" : "Send";
  $("#tkStop").hidden = !(r && r.way === "ours");
}
async function send() {
  const t = talk, box = $("#tkText"), text = box.value.trim(); if (!text || $("#tkSend").disabled) return;
  t.sending = true; drawHow();
  try {
    const a = await pcCall("/pc/tasks", { action: "answer", id: t.id, text, work: $("#tkWork").checked, copy: t.r.way === "copy" });
    drafts.delete(t.id); if (t !== talk) return;
    box.value = ""; t.sending = false; $("#tkWork").checked = false;
    if (a.id !== t.id) return openTalk(a.id, t.title + " (copy)");
    page().scrollTop = page().scrollHeight; readTalk();
  } catch (e) { t.sending = false; toast(e.message); if (t === talk) { t.sig = ""; readTalk(); } }
}

function draw() { drawState(); drawNeeds(); drawSessions(); drawRequests(); }
function drawState() {
  const el = $("#tkState"); if (!el) return;
  const busy = data ? data.sessions.filter((s) => s.state === "working").length : 0;
  const text = err || (!data ? "Loading…" : data.reading !== null ? `Reading… ${data.reading}%` : busy ? `${busy} working` : "Nothing running");
  el.className = "mon-state " + (err ? "bad" : busy ? "ok" : "");
  el.innerHTML = `<span class="dot"></span><span>${esc(text)}</span>`;
}
function drawNeeds() {
  const el = $("#tkNeeds"); if (!el) return;
  const l = data ? data.sessions.filter((s) => s.state === "waiting" || s.state === "failed") : [];
  el.innerHTML = l.length ? `<div class="home-card tk-needs"><h3>Needs you</h3>${l.map((s) => `<div class="tk-row"><div class="tk-main">${opener(s.id, s.title, "tk-title")}<p translate="no">${esc(s.needs || s.detail || s.result)}</p><small><span>${esc(when(s.last))}</span></small></div>${pill(s.state)}<button class="btn small" type="button" data-kind="session" data-id="${esc(s.id)}" data-mark="done">Dismiss</button></div>`).join("")}</div>` : "";
}
function drawSessions() {
  const el = $("#tkSessions"); if (!el) return;
  if (!data) { el.innerHTML = ""; return; }
  if (data.none) { el.innerHTML = `<p class="tk-empty">Claude Code isn't on this PC, so there is nothing to list yet.</p>`; return; }
  const order = ["working", "next", "paused", "answered", "done"];
  const l = data.sessions.filter((s) => order.includes(s.state)).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || b.last - a.last);
  el.innerHTML = l.map((s) => `<div class="tk-row"><div class="tk-main">${opener(s.id, s.title, "tk-title")}<p translate="no">${esc(s.detail || s.result)}</p>
    <small><span>${esc(when(s.last))}</span>${s.folder ? `<span translate="no">${esc(s.folder)}</span>` : ""}<span>${s.requests === 1 ? "1 request" : s.requests + " requests"}</span></small></div>${pill(s.state)}</div>`).join("") || `<p class="tk-empty">${data.sessions.length ? "No other sessions in this time." : "No sessions in this time."}</p>`;
}
function extra(r) {
  const b = (label, state) => `<button class="tk-link" type="button" data-kind="request" data-id="${esc(r.id)}" data-mark="${state}">${label}</button>`;
  return r.state === "answered" ? b("Not done yet", "open") : r.marked && r.state === "open" ? b("Undo", "") : "";
}
function requestRow(r) {
  const done = r.state === "done", on = openRows.has(r.id), label = done ? "Not done after all" : "Mark as done";
  const below = r.needs ? `<p class="tk-ask" translate="no">${esc(r.needs)}</p>` : r.answer ? `<p translate="no">${esc(r.answer)}</p>` : "";
  return `<div class="tk-row${on ? " open" : ""}${done ? " tk-isdone" : ""}"><button class="tk-tick${done ? " on" : ""}" type="button" data-kind="request" data-id="${esc(r.id)}" data-mark="${done ? "" : "done"}" aria-pressed="${done}" title="${label}" aria-label="${label}">${TICK}</button>
    <div class="tk-main"><button class="tk-text" type="button" data-id="${esc(r.id)}" aria-expanded="${on}" translate="no">${esc(r.text)}</button>${below}
      <small><span>${esc(when(r.t))}</span>${opener(r.session, r.title, "tk-link")}${extra(r)}</small></div>${pill(r.state)}</div>`;
}
function drawRequests() {
  const el = $("#tkRequests"); if (!el) return;
  for (const b of $$("#tkShow button")) { b.classList.toggle("on", b.dataset.s === show); b.setAttribute("aria-pressed", b.dataset.s === show); }
  if (!data) { el.innerHTML = ""; return; }
  const fits = (r) => show === "all" || (show === "open" ? OPEN.includes(r.state) : r.state === show);
  const l = data.requests.filter((r) => fits(r) && (!q || (r.text + " " + r.title + " " + r.answer).toLowerCase().includes(q)));
  const more = l.length > shown ? `<button class="btn small" id="tkMore" type="button">Show more</button>` : "";
  el.innerHTML = l.slice(0, shown).map(requestRow).join("") + more || `<p class="tk-empty">${q || show !== "all" ? "Nothing matches." : "No requests in this time."}</p>`;
}

window.tasksOpen = render;
window.tasksClose = () => { clearTimeout(timer); clearTimeout(talkTimer); run++; };
// a guest, or someone connected to another PC, never sees what was loaded before
window.tasksForget = () => { run++; clearTimeout(timer); clearTimeout(talkTimer); talk = null; drafts.clear(); data = null; sig = ""; openRows.clear(); if (page()) page().innerHTML = ""; };
document.addEventListener("visibilitychange", () => { if (!document.hidden && here()) talk ? readTalk() : refresh(); });
})();
