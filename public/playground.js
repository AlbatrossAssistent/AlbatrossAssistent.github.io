"use strict";
// Playground: a chat that looks like the normal one, with everything open. Every message can be edited (✎), left out, deleted
// or moved; any reply can be written again (the old ones stay as versions) or carried on; the settings (temperature, seed,
// context size, stop words, thinking, JSON…) sit beside it, and Raw shows the exact request. Whatever you write or change in
// the AI's own replies is marked for you; the AI takes it as its own words (unless "Tell the AI what you wrote" is on: then a note
// in its system prompt says which replies aren't its own).
// Sessions are kept on this device; a chat can come in and go back out.
// Uses the main page's helpers: $, esc, toast, api, readNdjson, buildOptions, md, renderBlock, ICON, models, S, store, uid,
// current, newChat, saveChats, renderAll, setView.
(() => {
const KEY = "playground", SAVED = "playgroundSaved";
const OPTS = [
  ["temperature", "Temperature", "0 = always the likeliest word, higher = more surprising", 0, 2, 0.05],
  ["top_p", "Top P", "only words in the top P of probability", 0, 1, 0.01],
  ["top_k", "Top K", "only the K likeliest words", 1, 200, 1],
  ["min_p", "Min P", "drop words below this share of the likeliest one", 0, 1, 0.01],
  ["repeat_penalty", "Repeat penalty", "above 1 = repeats itself less", 0.5, 2, 0.01],
  ["seed", "Seed", "the same seed and settings give the same answer", null, null, 1],
  ["num_ctx", "Context size", "tokens the model can see at once", 512, 131072, 512],
  ["num_predict", "Max reply", "tokens; -1 = no limit", -1, 32768, 1],
];
const blank = () => ({ model: "", system: "", msgs: [], opts: {}, stop: "", think: "default", format: "", name: "", tellAI: false, addRole: "user" });
// this file loads before app.js (which has store): the saved session is read the first time it is needed
let P = null;
const ensure = () => P || (P = Object.assign(blank(), store.get(KEY, {})));
let ctl = null, runningId = null, rawOpen = false, menu = null, saveT = 0, sideOpen = innerWidth > 980, editing = null, sysOpen = false;
const page = () => $("#playgroundPage");
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => store.set(KEY, P), 250); };
const estTokens = (s) => Math.ceil(String(s || "").length / 3.6);
const chatModels = () => (typeof models !== "undefined" ? models : []).filter((m) => m.kind !== "image" && m.kind !== "embed" && !/^speech:/.test(m.name));
const msgById = (id) => P.msgs.find((m) => m.id === id);
const newMsg = (role, content = "") => ({ id: uid(), role, content });
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const svg = (d) => `<svg class="i" viewBox="0 0 24 24">${d}</svg>`;
const IC = {
  cont: svg('<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>'),
  reply: svg('<path d="M9 17H4v-5"/><path d="M4 17 13 8a4 4 0 0 1 7 3v1"/>'),
  off: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  on: svg('<path d="M10.7 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M2 2l20 20"/>'),
  up: svg('<path d="m18 15-6-6-6 6"/>'), down: svg('<path d="m6 9 6 6 6-6"/>'), dup: svg('<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a1 1 0 0 1 1-1h11"/>'),
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>'), send: svg('<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>'),
};

// ---------- who wrote what ----------
// m.gen is what the model wrote (as it stood when it finished); m.start is the beginning the model was asked to carry on from,
// when that beginning didn't come from the model. Anything else in an AI reply came from you.
function authorship(m) {
  if (m.role !== "assistant" || !m.content.trim()) return "";
  if (m.gen === undefined) return "written";
  if (m.content !== m.gen) return "edited";
  if (m.start) return "started";
  return "";
}
const BY_LABEL = { written: "written by you", edited: "edited by you", started: "started by you" };
// the note the AI gets about it (inside the system prompt, so it is there whatever the order of messages)
function authorNote(ctx, continuing) {
  const lines = [];
  let k = 0;
  ctx.forEach((m, i) => {
    if (m.off || m.role !== "assistant") return;
    k++;
    const who = authorship(m), last = continuing && i === ctx.length - 1, quote = `“${clip(m.content, 70)}”`;
    if (last) {
      if (who === "written") lines.push(`- The reply you are writing now: the user wrote its beginning (${quote}); carry on from there.`);
      else if (who === "edited") lines.push(`- The reply you are writing now: the user changed what you had written so far (it now reads ${quote}; you had written “${clip(m.gen, 300)}”); carry on from the user's version.`);
      else if (who === "started") lines.push(`- The reply you are writing now: the user wrote its beginning (“${clip(m.start, 120)}”).`);
      return;
    }
    if (who === "written") lines.push(`- Reply ${k} (${quote}) was written by the user, not by you.`);
    else if (who === "edited") lines.push(`- Reply ${k} (${quote}) was edited by the user. You had written: “${clip(m.gen, 400)}”`);
    else if (who === "started") lines.push(`- Reply ${k} (${quote}): the user wrote its beginning (“${clip(m.start, 120)}”), you wrote the rest.`);
  });
  return lines.length ? "Note: the user can edit this conversation, including your replies. These assistant turns are not (all) your own words:\n" + lines.join("\n") : "";
}

// ---------- the request, exactly as it goes to the model ----------
function request(ctx, continuing) {
  ensure();
  const messages = [];
  const note = P.tellAI === true ? authorNote(ctx, continuing) : "";
  const sys = [P.system.trim() && P.system, note].filter(Boolean).join("\n\n");
  if (sys) messages.push({ role: "system", content: sys });
  for (const m of ctx) {
    if (m.off) continue;
    const o = { role: m.role, content: m.content };
    if (Array.isArray(m.images) && m.images.length) o.images = m.images;
    messages.push(o);
  }
  const options = typeof buildOptions === "function" ? buildOptions(P.model) : {};
  for (const [k] of OPTS) { const v = P.opts[k]; if (v !== "" && v != null && !Number.isNaN(Number(v))) options[k] = Number(v); }
  const stop = String(P.stop || "").split("\n").map((s) => s.replace(/\\n/g, "\n")).filter((s) => s !== "");
  if (stop.length) options.stop = stop;
  const body = { model: P.model, messages, stream: true, options };
  if (P.think !== "default") body.think = P.think === "off" ? false : P.think === "on" ? true : P.think;
  if (P.format === "json") body.format = "json";
  return body;
}
// what the Run button would send now
function nextRequest() {
  const last = P.msgs[P.msgs.length - 1];
  return last && last.role === "assistant" && last.content.trim() ? request(P.msgs, true) : request(P.msgs);
}
// raw JSON back into the playground: model, messages, settings (messages typed in there count as written by you)
function applyRaw(text) {
  ensure();
  const j = JSON.parse(text);
  if (!j || !Array.isArray(j.messages)) throw new Error("It needs a \"messages\" list");
  const ms = j.messages.slice();
  P.system = ms[0] && ms[0].role === "system" ? String(ms.shift().content || "").replace(/\n*Note: the user can edit this conversation[\s\S]*$/, "") : "";
  const old = P.msgs.slice();
  P.msgs = ms.map((m) => {
    const role = ["system", "user", "assistant", "tool"].includes(m.role) ? m.role : "user", content = String(m.content ?? "");
    const same = old.find((o) => o.role === role && o.content === content);   // unchanged replies keep who wrote them
    return { ...newMsg(role, content), ...(same && same.gen !== undefined ? { gen: same.gen, ...(same.start ? { start: same.start } : {}) } : {}), ...(Array.isArray(m.images) ? { images: m.images } : {}) };
  });
  if (typeof j.model === "string") P.model = j.model;
  const o = j.options || {};
  P.opts = {}; for (const [k] of OPTS) if (o[k] !== undefined) P.opts[k] = String(o[k]);
  P.stop = Array.isArray(o.stop) ? o.stop.map((s) => String(s).replace(/\n/g, "\\n")).join("\n") : "";
  P.think = j.think === undefined ? "default" : j.think === false ? "off" : j.think === true ? "on" : String(j.think);
  P.format = j.format === "json" ? "json" : "";
}

// ---------- running ----------
// target: the AI message that gets the words. continueIt: add to what it already says (the model carries on from there)
async function generate(target, { continueIt = false, variant = false } = {}) {
  if (ctl) return;
  if (!P.model) { toast("Pick a model first"); return; }
  const i = P.msgs.indexOf(target); if (i < 0) return;
  editing = null;
  const ctx = continueIt ? P.msgs.slice(0, i + 1) : P.msgs.slice(0, i);
  const body = request(ctx, continueIt);
  const prefix = continueIt ? target.content : "";
  // carrying on from words that aren't the model's own: remember where they end
  const userStart = !continueIt ? "" : target.content.trim() && target.content !== target.gen ? target.content : target.start || "";
  if (variant) {
    if (!target.alts) target.alts = [snap(target)];
    target.alts.push({}); target.ai = target.alts.length - 1;
  }
  if (!continueIt) { target.content = ""; target.thinking = ""; delete target.start; }
  target.stats = ""; target.off = false;
  ctl = new AbortController(); runningId = target.id;
  render(); stick(true);
  const t0 = performance.now();
  let stats = "";
  try {
    const res = await api("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal });
    await readNdjson(res, (pk) => {
      if (pk.error) throw new Error(pk.error);
      const m = pk.message || {};
      if (m.content) target.content += m.content;
      if (m.thinking) target.thinking = (target.thinking || "") + m.thinking;
      if (pk.done) {
        const tps = pk.eval_count && pk.eval_duration ? (pk.eval_count / (pk.eval_duration / 1e9)).toFixed(1) : "";
        stats = [pk.prompt_eval_count != null && pk.prompt_eval_count + " in", pk.eval_count != null && pk.eval_count + " out", tps && tps + " tok/s",
          ((performance.now() - t0) / 1000).toFixed(1) + " s", pk.done_reason && pk.done_reason !== "stop" && "ended: " + pk.done_reason].filter(Boolean).join(" · ");
      }
      paint(target);
    });
  } catch (e) {
    stats = e.name === "AbortError" ? "stopped" : "error: " + e.message;
    if (e.name !== "AbortError") toast(e.message);
  } finally {
    target.model = P.model; target.stats = stats;
    if (target.content !== prefix || !continueIt) { target.gen = target.content; if (userStart) target.start = userStart; }
    if (target.alts) target.alts[target.ai || 0] = snap(target);
    ctl = null; runningId = null; save(); render(); stick();
  }
}
const snap = (m) => ({ content: m.content, thinking: m.thinking || "", stats: m.stats || "", model: m.model, gen: m.gen, start: m.start });
function stop() { if (ctl) ctl.abort(); }
// the send button with an empty box: carry on the last reply if it ends the conversation, otherwise a new reply at the end
function runEnd() {
  const last = P.msgs[P.msgs.length - 1];
  if (last && last.role === "assistant" && last.content.trim()) return generate(last, { continueIt: true });
  if (last && last.role === "assistant") return generate(last);
  const a = newMsg("assistant"); P.msgs.push(a); return generate(a);
}

// ---------- drawing: the normal chat's bubbles and answers ----------
function stick(force) {
  const box = page()?.querySelector(".pg-messages"); if (!box) return;
  if (force || box.scrollHeight - box.scrollTop - box.clientHeight < 140) box.scrollTop = box.scrollHeight;
}
function paint(m) {   // while it writes: only that answer changes
  const el = page()?.querySelector(`.msg[data-id="${m.id}"]`); if (!el) return;
  const near = (() => { const b = page().querySelector(".pg-messages"); return b.scrollHeight - b.scrollTop - b.clientHeight < 140; })();
  const c = el.querySelector(".content");
  let th = c.querySelector(".think-block");
  if (m.thinking) {
    if (!th && typeof renderBlock === "function") { th = renderBlock({ type: "thinking", text: m.thinking }, !m.content); c.prepend(th); }
    else if (th) th.querySelector(".think-text").textContent = m.thinking.trim();
  }
  c.querySelector(".md").innerHTML = m.content ? md(m.content) : "";
  el.querySelector(".pdot").dataset.s = m.content ? "pulse" : "wait";
  if (near) stick(true);
  meter();
}
function meter() {
  const el = page()?.querySelector("#pgMeter"); if (!el) return;
  const body = nextRequest();
  const est = body.messages.reduce((n, m) => n + estTokens(m.content) + 4, 0);
  const max = body.options.num_ctx || 8192;
  el.querySelector("b").style.width = Math.min(100, (est / max) * 100) + "%";
  el.classList.toggle("full", est > max);
  el.querySelector("span").textContent = `about ${est.toLocaleString()} of ${max.toLocaleString()} tokens` + (est > max ? " — the oldest messages fall out" : "");
}
const ROLE_LABEL = { user: "You", assistant: "AI", system: "System", tool: "Tool" };
const btn = (act, icon, title, extra = "") => `<button type="button" data-act="${act}" title="${esc(title)}" aria-label="${esc(title)}" ${extra}>${icon}</button>`;
function editHtml(m, i) {
  return `<div class="pg-edit" data-id="${m.id}">
    <div class="pg-edit-bar"><select class="hub-in pg-role" aria-label="Who says it">${Object.keys(ROLE_LABEL).map((r) => `<option value="${r}"${r === m.role ? " selected" : ""}>${ROLE_LABEL[r]}</option>`).join("")}</select>
      <span class="pg-sp"></span>${btn("up", IC.up, "Move up", i === 0 ? "disabled" : "")}${btn("down", IC.down, "Move down", i === P.msgs.length - 1 ? "disabled" : "")}${btn("dup", IC.dup, "Duplicate")}${btn("del", ICON.trash, "Delete")}</div>
    <textarea class="pg-edit-text" spellcheck="false" placeholder="${m.role === "assistant" ? "Write the AI's reply (or its beginning, then press → to let it carry on)" : "Message"}">${esc(m.content)}</textarea>
    <div class="pg-edit-foot">${m.role === "assistant" ? `<span class="pg-muted">Marked as yours for you only: the AI takes it as its own words.</span>` : ""}<span class="pg-sp"></span>
      <button type="button" class="btn small" data-act="cancel">Cancel</button><button type="button" class="btn small primary" data-act="save">Save</button></div></div>`;
}
function msgHtml(m, i) {
  if (editing === m.id) return editHtml(m, i);
  const off = m.off ? " pg-off" : "";
  const offBtn = btn("off", m.off ? IC.on : IC.off, m.off ? "Left out: the AI doesn't see it. Click to put it back" : "Leave it out (the AI won't see it)");
  if (m.role === "user") {
    const imgs = Array.isArray(m.images) && m.images.length ? `<div class="imgs">${m.images.map((b) => `<img src="data:image/*;base64,${b}" alt="Attached image">`).join("")}</div>` : "";
    return `<div class="msg user${off}" data-id="${m.id}">${imgs}<div class="text">${esc(m.content)}</div>
      <div class="actions">${btn("copy", ICON.copy, "Copy")}${btn("edit", ICON.edit, "Edit")}${btn("reply", IC.reply, "An AI reply right after this")}${offBtn}${btn("del", ICON.trash, "Delete")}</div></div>`;
  }
  if (m.role === "assistant") {
    const busy = runningId === m.id, by = authorship(m), alts = m.alts && m.alts.length > 1;
    return `<div class="msg bot${off}${busy ? " pg-busy" : ""}" data-id="${m.id}"><div class="pdot" data-s="${busy ? (m.content ? "pulse" : "wait") : "idle"}" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="bot-body"><div class="mhead"><b class="mname">${esc(m.model || (by === "written" ? "You, as the AI" : P.model || "AI"))}</b>${m.stats ? `<span class="mstat${/^error/.test(m.stats) ? " pg-bad" : ""}">${esc(m.stats)}</span>` : ""}${by ? `<span class="pg-by pg-by-${by}">${BY_LABEL[by]}</span>` : ""}</div>
        <div class="content"><div class="md"></div></div>
        <div class="actions">${alts ? `<span class="pg-alts">${btn("prev", "‹", "Previous version")}<span>${(m.ai || 0) + 1} / ${m.alts.length}</span>${btn("next", "›", "Next version")}</span>` : ""}
          ${btn("copy", ICON.copy, "Copy")}${btn("edit", ICON.edit, "Edit")}${btn("regen", ICON.redo, "Write it again (the old one stays as a version)")}${btn("cont", IC.cont, "Carry on from where it ends")}${offBtn}${btn("del", ICON.trash, "Delete")}</div></div></div>`;
  }
  return `<div class="pg-note${off}" data-id="${m.id}"><b>${ROLE_LABEL[m.role]}</b><span class="pg-note-t">${esc(m.content)}</span>
    <span class="actions">${btn("edit", ICON.edit, "Edit")}${offBtn}${btn("del", ICON.trash, "Delete")}</span></div>`;
}
function optHtml() {
  const base = P.model && typeof buildOptions === "function" ? buildOptions(P.model) : {};
  return OPTS.map(([k, name, hint, min, max, step]) => {
    const v = P.opts[k] ?? "", ph = base[k] != null ? String(base[k]) : "default";
    const slider = min != null && k !== "num_ctx" && k !== "num_predict" && k !== "top_k";
    return `<label class="pg-opt" title="${esc(hint)}"><span>${name}</span>
      ${slider ? `<input type="range" data-range="${k}" min="${min}" max="${max}" step="${step}" value="${v === "" ? (k === "repeat_penalty" ? 1.1 : k === "top_p" ? 0.9 : k === "min_p" ? 0 : 0.8) : v}"${v === "" ? ' class="unset"' : ""}>` : ""}
      <input class="hub-in" type="number" data-opt="${k}" ${min != null ? `min="${min}"` : ""} ${max != null ? `max="${max}"` : ""} step="${step}" placeholder="${esc(ph)}" value="${esc(String(v))}"></label>`;
  }).join("") + `
    <label class="pg-opt wide" title="One per line. \\n stands for a line break"><span>Stop at</span><textarea class="hub-in" id="pgStop" rows="2" placeholder="words that end the reply, one per line">${esc(P.stop || "")}</textarea></label>
    <label class="pg-opt"><span>Thinking</span><select class="hub-in" id="pgThink">${[["default", "Model default"], ["off", "Off"], ["on", "On"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]].map(([v, n]) => `<option value="${v}"${P.think === v ? " selected" : ""}>${n}</option>`).join("")}</select></label>
    <label class="pg-opt"><span>Answer as</span><select class="hub-in" id="pgFormat"><option value="">Text</option><option value="json"${P.format === "json" ? " selected" : ""}>JSON</option></select></label>
    <label class="pg-check" title="Off: the AI takes what you wrote in its replies as its own words. On: a note in the system prompt lists the replies you wrote or changed (see Raw)"><input type="checkbox" id="pgTell"${P.tellAI === true ? " checked" : ""}> Tell the AI what you wrote</label>
    <button type="button" class="btn small ghost" id="pgReset">Reset settings</button>`;
}
function render() {
  const p = page(); if (!p) return;
  ensure();
  const ms = chatModels();
  if (!P.model || !ms.some((m) => m.name === P.model)) { const pick = ms.find((m) => m.name === S.model) || ms[0]; if (pick && !ctl) P.model = pick.name; }
  const box = p.querySelector(".pg-messages"), keepScroll = box ? box.scrollTop : null;
  const typed = p.querySelector("#pgPrompt")?.value || "", typing = document.activeElement?.id === "pgPrompt";
  const last = P.msgs[P.msgs.length - 1], canCont = last && last.role === "assistant" && last.content.trim();
  p.innerHTML = `<div class="pg-wrap">
    <div class="pg-chat">
      <div class="pg-bar"><b class="pg-title">Playground</b>${P.name ? `<span class="pg-name">${esc(P.name)}</span>` : ""}<span class="pg-sp"></span>
        <select class="hub-in" id="pgModel" aria-label="Model">${ms.length ? ms.map((m) => `<option value="${esc(m.name)}"${m.name === P.model ? " selected" : ""}>${esc(m.name)}</option>`).join("") : `<option value="">No models — connect first</option>`}</select>
        <button type="button" class="btn small" id="pgFrom" title="Copy the open chat in here">From chat</button>
        <button type="button" class="btn small" id="pgTo" title="Open this as a normal chat">To chat</button>
        <button type="button" class="btn small" id="pgSessions" aria-haspopup="menu">Sessions</button>
        <button type="button" class="btn small${rawOpen ? " primary" : ""}" id="pgRaw" title="The request as JSON, editable">Raw</button>
        <button type="button" class="btn small ghost" id="pgClear">Clear</button>
        <button type="button" class="btn small${sideOpen ? " primary" : ""}" id="pgSideBtn" aria-pressed="${sideOpen}">Settings</button></div>
      <div class="messages pg-messages"><div class="inner">
        ${rawOpen ? `<div class="pg-raw"><div class="pg-rawbar"><b>Request</b> <span class="pg-muted">what the send button sends to <code>/api/chat</code></span><span class="pg-sp"></span>
            <button type="button" class="btn small" id="pgCopy">Copy</button><button type="button" class="btn small" id="pgCurl">Copy as curl</button><button type="button" class="btn small primary" id="pgApply">Apply</button></div>
          <textarea id="pgRawText" class="hub-in" spellcheck="false">${esc(JSON.stringify(nextRequest(), null, 2))}</textarea></div>` : ""}
        <div class="pg-sys${sysOpen ? " open" : ""}">${sysOpen
          ? `<b>System prompt</b><textarea id="pgSystem" class="pg-edit-text" spellcheck="false" placeholder="Who the AI is and how it should answer (empty = the model's own default)">${esc(P.system)}</textarea><div class="pg-edit-foot"><span class="pg-muted">~${estTokens(P.system)} tokens</span><span class="pg-sp"></span><button type="button" class="btn small primary" id="pgSysDone">Done</button></div>`
          : `<button type="button" id="pgSysBtn"><b>System prompt</b><span>${P.system.trim() ? esc(clip(P.system, 140)) : "none, the model's own default · click to write one"}</span>${ICON.edit}</button>`}</div>
        ${P.msgs.map(msgHtml).join("") || `<div class="pg-empty"><b>Play with the AI</b><span>Write below and send. Every message stays editable (✎), also the AI's own replies: it takes whatever you put there as its own words.</span></div>`}
      </div></div>
      <div class="composer pg-composer"><div class="composer-inner">
        <div class="pg-addas"><span class="pg-muted">Send as</span><div class="seg" role="radiogroup" aria-label="Send as">${["user", "assistant", "system"].map((r) => `<button type="button" data-addrole="${r}" class="${P.addRole === r ? "on" : ""}">${ROLE_LABEL[r]}</button>`).join("")}</div>
          <span class="pg-sp"></span><div class="pg-meter" id="pgMeter"><b></b><span></span></div></div>
        <div class="box"><label for="pgPrompt" class="sr">Message</label>
          <textarea id="pgPrompt" rows="1" placeholder="${P.addRole === "assistant" ? "Write a reply as the AI (it is marked as yours)…" : P.addRole === "system" ? "An instruction in the middle of the conversation…" : canCont ? "Message the AI… (empty: it carries on its last reply)" : "Message the AI…"}">${esc(typed)}</textarea>
          <button class="send" id="pgSend" aria-label="${ctl ? "Stop" : "Send"}" title="${ctl ? "Stop" : "Send"}">${ctl ? IC.stop : IC.send}</button></div>
        <div class="hint">Enter sends · Shift+Enter for a new line${P.addRole === "user" ? "" : " · added without an answer, then press send on an empty box"}</div>
      </div></div>
    </div>
    <div class="pg-side"${sideOpen ? "" : " hidden"}><div class="pg-side-h"><b>Settings</b><button type="button" class="icon-btn" id="pgSideX" aria-label="Close the settings">✕</button></div><div class="pg-opts">${optHtml()}</div></div>
  </div>`;
  // the answers in the chat's own way (markdown, code, thinking)
  P.msgs.forEach((m) => {
    if (m.role !== "assistant" || editing === m.id) return;
    const el = p.querySelector(`.msg[data-id="${m.id}"]`); if (!el) return;
    const c = el.querySelector(".content");
    if (m.thinking && typeof renderBlock === "function") { const tb = renderBlock({ type: "thinking", text: m.thinking, userOpen: runningId === m.id }, runningId === m.id && !m.content); c.prepend(tb); }
    c.querySelector(".md").innerHTML = m.content ? md(m.content) : (runningId === m.id ? "" : `<span class="pg-muted">(empty)</span>`);
  });
  wire(p);
  p.querySelectorAll(".pg-edit-text, #pgPrompt").forEach(grow);
  meter();
  const nb = p.querySelector(".pg-messages"); if (keepScroll != null) nb.scrollTop = keepScroll; else stick(true);
  if (editing) { const t = p.querySelector(".pg-edit .pg-edit-text"); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }
  else if (sysOpen) p.querySelector("#pgSystem")?.focus();
  else if (typing) p.querySelector("#pgPrompt").focus();
}
function grow(ta) { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, ta.id === "pgPrompt" ? 220 : 560) + "px"; }
function send() {
  if (ctl) return stop();
  const ta = $("#pgPrompt"), t = ta.value;
  if (!t.trim()) { runEnd(); return; }
  const m = newMsg(P.addRole || "user", t);
  P.msgs.push(m); ta.value = ""; save();
  if (m.role === "user") { const a = newMsg("assistant"); P.msgs.push(a); generate(a); }
  else { render(); stick(true); }
}
function wire(p) {
  $("#pgModel").onchange = (e) => { P.model = e.target.value; save(); render(); };
  $("#pgClear").onclick = () => { if (ctl) return; P.msgs = []; P.name = ""; editing = null; save(); render(); toast("Cleared (the settings and system prompt stay)"); };
  $("#pgRaw").onclick = () => { rawOpen = !rawOpen; render(); };
  $("#pgSideBtn").onclick = () => { sideOpen = !sideOpen; render(); };
  $("#pgSideX").onclick = () => { sideOpen = false; render(); };
  $("#pgFrom").onclick = fromChat;
  $("#pgTo").onclick = toChat;
  $("#pgSessions").onclick = (e) => { e.stopPropagation(); sessionsMenu(e.currentTarget); };
  if (rawOpen) {
    $("#pgApply").onclick = () => { try { applyRaw($("#pgRawText").value); save(); render(); toast("Applied"); } catch (e) { toast("Not valid: " + e.message); } };
    $("#pgCopy").onclick = () => navigator.clipboard.writeText($("#pgRawText").value).then(() => toast("Copied"), () => toast("Couldn't copy"));
    $("#pgCurl").onclick = () => { const b = JSON.stringify({ ...nextRequest(), stream: false }); navigator.clipboard.writeText(`curl http://localhost:11434/api/chat -d '${b.replace(/'/g, "'\\''")}'`).then(() => toast("Copied"), () => toast("Couldn't copy")); };
  }
  if ($("#pgSysBtn")) $("#pgSysBtn").onclick = () => { sysOpen = true; render(); };
  if ($("#pgSystem")) {
    $("#pgSystem").oninput = (e) => { P.system = e.target.value; grow(e.target); save(); meter(); };
    $("#pgSysDone").onclick = () => { sysOpen = false; render(); };
  }
  p.querySelectorAll("[data-addrole]").forEach((b) => (b.onclick = () => { P.addRole = b.dataset.addrole; save(); render(); $("#pgPrompt").focus(); }));
  const ta = $("#pgPrompt");
  ta.oninput = () => grow(ta);
  ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
  $("#pgSend").onclick = send;
  // settings
  p.querySelectorAll("[data-opt]").forEach((inp) => (inp.oninput = () => {
    P.opts[inp.dataset.opt] = inp.value; save(); meter();
    const r = p.querySelector(`[data-range="${inp.dataset.opt}"]`); if (r) { r.classList.toggle("unset", inp.value === ""); if (inp.value !== "") r.value = inp.value; }
  }));
  p.querySelectorAll("[data-range]").forEach((r) => (r.oninput = () => {
    P.opts[r.dataset.range] = r.value; r.classList.remove("unset"); const n = p.querySelector(`[data-opt="${r.dataset.range}"]`); if (n) n.value = r.value; save();
  }));
  $("#pgStop").oninput = (e) => { P.stop = e.target.value; save(); };
  $("#pgThink").onchange = (e) => { P.think = e.target.value; save(); };
  $("#pgFormat").onchange = (e) => { P.format = e.target.value; save(); };
  $("#pgTell").onchange = (e) => { P.tellAI = e.target.checked; save(); if (rawOpen) render(); };
  $("#pgReset").onclick = () => { P.opts = {}; P.stop = ""; P.think = "default"; P.format = ""; P.tellAI = false; save(); render(); };
  // messages
  p.querySelectorAll("[data-id]").forEach((el) => {
    const m = msgById(el.dataset.id); if (!m) return;
    el.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => act(m, b.dataset.act, el)));
    const t = el.querySelector(".pg-edit-text");
    if (t) {
      t.oninput = () => grow(t);
      t.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); act(m, "cancel", el); } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); act(m, "save", el); } };
    }
  });
}
function act(m, a, el) {
  const i = P.msgs.indexOf(m);
  if (a === "copy") return void navigator.clipboard.writeText(m.content).then(() => toast("Copied"), () => toast("Couldn't copy"));
  if (ctl && a !== "prev" && a !== "next") { toast("Wait for the reply, or press stop"); return; }
  if (a === "edit") { editing = m.id; return void render(); }
  if (a === "cancel") { editing = null; return void render(); }
  if (a === "save") {
    m.content = el.querySelector(".pg-edit-text").value;
    m.role = el.querySelector(".pg-role").value;
    if (m.alts) m.alts[m.ai || 0] = snap(m);
    editing = null;
  }
  else if (a === "del") { P.msgs.splice(i, 1); if (editing === m.id) editing = null; }
  else if (a === "dup") P.msgs.splice(i + 1, 0, { ...structuredClone(m), id: uid(), alts: undefined, ai: undefined });
  else if (a === "up" && i > 0) [P.msgs[i - 1], P.msgs[i]] = [P.msgs[i], P.msgs[i - 1]];
  else if (a === "down" && i < P.msgs.length - 1) [P.msgs[i + 1], P.msgs[i]] = [P.msgs[i], P.msgs[i + 1]];
  else if (a === "off") m.off = !m.off;
  else if (a === "prev" || a === "next") {
    if (!m.alts || ctl) return;
    m.ai = ((m.ai || 0) + (a === "next" ? 1 : -1) + m.alts.length) % m.alts.length;
    const v = m.alts[m.ai];
    m.content = v.content || ""; m.thinking = v.thinking || ""; m.stats = v.stats || ""; m.model = v.model;
    if (v.gen === undefined) delete m.gen; else m.gen = v.gen;
    if (v.start) m.start = v.start; else delete m.start;
  }
  else if (a === "regen") return void generate(m, { variant: !!m.content.trim() || !!m.alts });
  else if (a === "cont") return void generate(m, { continueIt: !!m.content.trim() });
  else if (a === "reply") {
    const next = P.msgs[i + 1];
    if (next && next.role === "assistant" && !next.content.trim()) return void generate(next);
    const r = newMsg("assistant"); P.msgs.splice(i + 1, 0, r); return void generate(r);
  }
  save(); render();
}

// ---------- chats in and out ----------
function fromChat() {
  if (ctl) return;
  const c = typeof current !== "undefined" ? current : null;
  if (!c || !c.messages || !c.messages.length) { toast("Open a chat with messages first, then come back here"); return; }
  P.system = [c.system, c.context].filter((s) => s && String(s).trim()).join("\n\n");
  P.msgs = c.messages.filter((m) => !m.isError && !m.isEvent && (m.role === "user" || m.role === "assistant")).map((m) => {
    if (m.genImage !== undefined) { const t = `(made a picture: ${m.prompt || m.asked || ""})`; return { ...newMsg("assistant", t), gen: t, model: m.model }; }
    const t = String(m.content || "") + (m.fileText ? "\n\n" + m.fileText : "");
    return { ...newMsg(m.role, t), ...(m.role === "assistant" ? { gen: t, model: m.model, ...(m.thinking ? { thinking: m.thinking } : {}) } : {}), ...(Array.isArray(m.images) && m.images.length ? { images: m.images.slice() } : {}) };
  });
  P.name = c.title || ""; editing = null; save(); render(); toast(`Copied in ${P.msgs.length} message${P.msgs.length === 1 ? "" : "s"} from “${c.title || "chat"}” (the chat itself stays as it is)`);
}
function toChat() {
  if (ctl) return;
  const msgs = P.msgs.filter((m) => !m.off && (m.role === "user" || m.role === "assistant") && (m.content.trim() || (m.images && m.images.length)));
  if (!msgs.length) { toast("Nothing to open: add a message first"); return; }
  const extra = P.msgs.filter((m) => !m.off && m.role === "system").map((m) => m.content);
  const note = P.tellAI === true ? authorNote(P.msgs, false) : "";
  newChat("chat");
  current.title = P.name || "From the Playground";
  current.system = [P.system, ...extra, note].filter((s) => s && s.trim()).join("\n\n");
  current.messages = msgs.map((m) => ({ role: m.role, content: m.content, ...(m.images ? { images: m.images.slice() } : {}), ...(m.role === "assistant" ? { model: m.model || P.model } : {}) }));
  current.updated = Date.now();
  saveChats(); setView("chat"); renderAll();
  toast("Opened as a chat");
}

// ---------- sessions (on this device) ----------
function sessionsMenu(anchor) {
  closeMenu();
  const list = store.get(SAVED, []);
  menu = document.createElement("div"); menu.className = "tools-pop pg-menu"; menu.setAttribute("role", "menu");
  menu.innerHTML = `<div class="pg-saveas"><input class="hub-in" id="pgSaveName" placeholder="Name" value="${esc(P.name || "")}" aria-label="Session name"><button type="button" class="btn small primary" id="pgSaveBtn">Save</button></div>
    ${list.length ? list.map((s, k) => `<div class="pg-sess"><button type="button" role="menuitem" data-load="${k}">${esc(s.name)}<small>${new Date(s.at).toLocaleString()}</small></button><button type="button" class="pg-x" data-drop="${k}" title="Delete" aria-label="Delete ${esc(s.name)}">✕</button></div>`).join("") : `<div class="pg-muted" style="padding:8px 10px">No saved sessions yet</div>`}`;
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - 290)) + "px"; menu.style.top = Math.min(r.bottom + 6, innerHeight - 200) + "px";
  const nameIn = menu.querySelector("#pgSaveName"); nameIn.focus(); nameIn.select();
  const doSave = () => {
    const name = nameIn.value.trim() || "Session " + (list.length + 1);
    P.name = name;
    const all = store.get(SAVED, []).filter((s) => s.name !== name);
    all.unshift({ name, at: Date.now(), state: structuredClone(P) });
    if (!store.set(SAVED, all.slice(0, 40))) { toast("Couldn't save: this device's storage is full (pictures take a lot)"); return; }
    save(); closeMenu(); render(); toast("Saved “" + name + "”");
  };
  menu.querySelector("#pgSaveBtn").onclick = doSave;
  nameIn.onkeydown = (e) => { if (e.key === "Enter") doSave(); if (e.key === "Escape") closeMenu(); };
  menu.querySelectorAll("[data-load]").forEach((b) => (b.onclick = () => {
    if (ctl) return; const s = list[Number(b.dataset.load)]; if (!s) return;
    P = Object.assign(blank(), structuredClone(s.state)); editing = null; save(); closeMenu(); render(); toast("Opened “" + s.name + "”");
  }));
  menu.querySelectorAll("[data-drop]").forEach((b) => (b.onclick = () => {
    const k = Number(b.dataset.drop); const all = store.get(SAVED, []); const gone = all.splice(k, 1)[0]; store.set(SAVED, all);
    sessionsMenu(anchor); toast("Deleted “" + (gone && gone.name) + "”");
  }));
  setTimeout(() => addEventListener("pointerdown", outside, true), 0);
}
function outside(e) { if (menu && !menu.contains(e.target)) closeMenu(); }
function closeMenu() { if (menu) { menu.remove(); menu = null; } removeEventListener("pointerdown", outside, true); }

addEventListener("keydown", (e) => { if (e.key === "Escape" && ctl && document.body.classList.contains("playground-view")) stop(); });
window.playgroundOpen = () => render();
window.playgroundClose = () => { closeMenu(); };
window.Playground = { request, nextRequest, applyRaw, authorNote, get state() { return ensure(); }, set state(v) { P = Object.assign(blank(), v); editing = null; }, render, runEnd, act };
})();
