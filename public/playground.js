"use strict";
// Playground: the AI with everything open. You see and edit exactly what the model gets: the system prompt and every message
// (change who said it, rewrite a reply, leave a message out, reorder), the settings (temperature, top-p/k, seed, context size,
// stop words, thinking, JSON), and the raw request itself. Then run it: a new reply, a reply continued from what you wrote, or
// several versions of one reply to flip through. Sessions are kept on this device; a chat can come in and go back out.
// Uses the main page's helpers: $, esc, toast, api, readNdjson, buildOptions, models, S, store, uid, current, newChat, saveChats,
// renderAll, setView.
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
const blank = () => ({ model: "", system: "", msgs: [], opts: {}, stop: "", think: "default", format: "", name: "" });
// this file loads before app.js (which has store): the saved session is read the first time it is needed
let P = null;
const ensure = () => P || (P = Object.assign(blank(), store.get(KEY, {})));
let ctl = null, runningId = null, rawOpen = false, menu = null, saveT = 0, sideOpen = innerWidth > 860;
const page = () => $("#playgroundPage");
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => store.set(KEY, P), 250); };
const estTokens = (s) => Math.ceil(String(s || "").length / 3.6);
const chatModels = () => (typeof models !== "undefined" ? models : []).filter((m) => m.kind !== "image" && m.kind !== "embed" && !/^speech:/.test(m.name));
const msgById = (id) => P.msgs.find((m) => m.id === id);
const newMsg = (role, content = "") => ({ id: uid(), role, content });

// ---------- the request, exactly as it goes to the model ----------
function request(ctx) {
  ensure();
  const messages = [];
  if (P.system.trim()) messages.push({ role: "system", content: P.system });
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
// raw JSON back into the playground: model, messages, settings
function applyRaw(text) {
  ensure();
  const j = JSON.parse(text);
  if (!j || !Array.isArray(j.messages)) throw new Error("It needs a \"messages\" list");
  const ms = j.messages.slice();
  P.system = ms[0] && ms[0].role === "system" ? String(ms.shift().content || "") : "";
  P.msgs = ms.map((m) => ({ ...newMsg(["system", "user", "assistant", "tool"].includes(m.role) ? m.role : "user", String(m.content ?? "")), ...(Array.isArray(m.images) ? { images: m.images } : {}) }));
  if (typeof j.model === "string") P.model = j.model;
  const o = j.options || {};
  P.opts = {}; for (const [k] of OPTS) if (o[k] !== undefined) P.opts[k] = String(o[k]);
  P.stop = Array.isArray(o.stop) ? o.stop.map((s) => String(s).replace(/\n/g, "\\n")).join("\n") : "";
  P.think = j.think === undefined ? "default" : j.think === false ? "off" : j.think === true ? "on" : String(j.think);
  P.format = j.format === "json" ? "json" : "";
}

// ---------- running ----------
// target: the assistant message that gets the words. continueIt: add to what it already says (the model carries on from there)
async function generate(target, { continueIt = false, variant = false } = {}) {
  if (ctl) return;
  if (!P.model) { toast("Pick a model first"); return; }
  const i = P.msgs.indexOf(target); if (i < 0) return;
  const ctx = continueIt ? P.msgs.slice(0, i + 1) : P.msgs.slice(0, i);
  if (variant) {
    if (!target.alts) target.alts = [{ content: target.content, thinking: target.thinking || "", stats: target.stats || "" }];
    target.alts.push({ content: "", thinking: "", stats: "" }); target.ai = target.alts.length - 1;
    target.content = ""; target.thinking = ""; target.stats = "";
  } else if (!continueIt) { target.content = ""; target.thinking = ""; target.stats = ""; if (target.alts) target.alts[target.ai || 0] = { content: "", thinking: "", stats: "" }; }
  target.off = false;
  const body = request(ctx);
  ctl = new AbortController(); runningId = target.id;
  render();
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
        stats = [P.model, pk.prompt_eval_count != null && pk.prompt_eval_count + " in", pk.eval_count != null && pk.eval_count + " out", tps && tps + " tok/s",
          ((performance.now() - t0) / 1000).toFixed(1) + " s", pk.done_reason && pk.done_reason !== "stop" && "ended: " + pk.done_reason].filter(Boolean).join(" · ");
      }
      paint(target);
    });
  } catch (e) {
    stats = e.name === "AbortError" ? "stopped" : "error: " + e.message;
    if (e.name !== "AbortError") toast(e.message);
  } finally {
    target.stats = stats;
    if (target.alts) target.alts[target.ai || 0] = { content: target.content, thinking: target.thinking || "", stats };
    ctl = null; runningId = null; save(); render();
  }
}
function stop() { if (ctl) ctl.abort(); }
// the big Run button: carry on the last reply if it ends the conversation, otherwise a new reply at the end
function runEnd(variants = 1) {
  const last = P.msgs[P.msgs.length - 1];
  if (variants > 1) { if (last && last.role === "assistant") return variantsOf(last, variants); const a = newMsg("assistant"); P.msgs.push(a); return variantsOf(a, variants); }
  if (last && last.role === "assistant" && last.content.trim()) return generate(last, { continueIt: true });
  if (last && last.role === "assistant") return generate(last);
  const a = newMsg("assistant"); P.msgs.push(a); generate(a);
}
// n versions of one reply: an empty reply is written first, then each further one is kept as a version to flip through
async function variantsOf(m, n) {
  for (let k = 0; k < n; k++) {
    await generate(m, { variant: !!(m.content.trim() || m.alts) });
    if (m.stats === "stopped" || /^error/.test(m.stats || "")) break;
  }
}

// ---------- drawing ----------
function paint(m) {   // while it writes: only that message changes
  const el = page()?.querySelector(`.pg-msg[data-id="${m.id}"]`); if (!el) return;
  const ta = el.querySelector(".pg-text"); if (ta) { ta.value = m.content; grow(ta); }
  const th = el.querySelector(".pg-think textarea");
  if (m.thinking) {
    if (!th) { render(); return; }
    th.value = m.thinking; grow(th);
  }
  meter();
}
function grow(ta) { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, 640) + "px"; }
function meter() {
  const el = page()?.querySelector("#pgMeter"); if (!el) return;
  const body = request(P.msgs);
  const est = body.messages.reduce((n, m) => n + estTokens(m.content) + 4, 0);
  const max = body.options.num_ctx || 8192;
  el.querySelector("b").style.width = Math.min(100, (est / max) * 100) + "%";
  el.classList.toggle("full", est > max);
  el.querySelector("span").textContent = `about ${est.toLocaleString()} of ${max.toLocaleString()} tokens` + (est > max ? " — the oldest messages fall out" : "");
}
const ROLE_LABEL = { system: "System", user: "User", assistant: "AI", tool: "Tool" };
function msgHtml(m, i) {
  const busy = runningId === m.id, alts = m.alts && m.alts.length > 1;
  const btn = (act, label, title, extra = "") => `<button type="button" class="pg-ib" data-act="${act}" title="${esc(title)}" aria-label="${esc(title)}" ${extra}>${label}</button>`;
  return `<div class="pg-msg role-${m.role}${m.off ? " off" : ""}${busy ? " busy" : ""}" data-id="${m.id}">
    <div class="pg-mhead">
      <select class="pg-role" aria-label="Who says it">${Object.keys(ROLE_LABEL).map((r) => `<option value="${r}"${r === m.role ? " selected" : ""}>${ROLE_LABEL[r]}</option>`).join("")}</select>
      <span class="pg-tok">~${estTokens(m.content)} tokens${Array.isArray(m.images) && m.images.length ? ` · ${m.images.length} picture${m.images.length > 1 ? "s" : ""}` : ""}</span>
      ${alts ? `<span class="pg-alts">${btn("prev", "‹", "Previous version")}<span>${(m.ai || 0) + 1} / ${m.alts.length}</span>${btn("next", "›", "Next version")}</span>` : ""}
      <span class="pg-sp"></span>
      ${m.role === "assistant" ? btn("regen", "↻", "Write this reply again (the old one stays as a version)") + btn("cont", "→", "Carry on from where this reply ends") : btn("reply", "↳", "An AI reply right after this")}
      ${btn("off", m.off ? "◌" : "●", m.off ? "Left out: the model doesn't see it. Click to put it back" : "Leave it out (the model won't see it)")}
      ${btn("up", "↑", "Move up", i === 0 ? "disabled" : "")}${btn("down", "↓", "Move down", i === P.msgs.length - 1 ? "disabled" : "")}
      ${btn("dup", "⧉", "Duplicate")}${btn("del", "✕", "Delete")}
    </div>
    ${m.thinking ? `<details class="pg-think"${busy ? " open" : ""}><summary>Thinking (${estTokens(m.thinking)} tokens, not sent back)</summary><textarea spellcheck="false">${esc(m.thinking)}</textarea></details>` : ""}
    <textarea class="pg-text" rows="2" spellcheck="false" placeholder="${m.role === "assistant" ? "The AI's reply (write the start of one and press → to make it carry on)" : "Message"}"${busy ? " readonly" : ""}>${esc(m.content)}</textarea>
    ${m.stats ? `<div class="pg-stats${/^error/.test(m.stats) ? " bad" : ""}">${esc(m.stats)}</div>` : ""}
  </div>`;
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
    <button type="button" class="btn small ghost" id="pgReset">Reset settings</button>`;
}
function render() {
  const p = page(); if (!p) return;
  ensure();
  const ms = chatModels();
  if (!P.model || !ms.some((m) => m.name === P.model)) { const pick = ms.find((m) => m.name === S.model) || ms[0]; if (pick && !ctl) P.model = pick.name; }
  const last = P.msgs[P.msgs.length - 1];
  const runLabel = last && last.role === "assistant" && last.content.trim() ? "Continue" : "Run";
  const focus = document.activeElement && p.contains(document.activeElement) && document.activeElement.id;
  p.innerHTML = `<div class="pg-wrap">
    <div class="pg-head"><h1>Playground</h1>${P.name ? `<span class="pg-name">${esc(P.name)}</span>` : ""}<span class="pg-sp"></span>
      <select class="hub-in" id="pgModel" aria-label="Model">${ms.length ? ms.map((m) => `<option value="${esc(m.name)}"${m.name === P.model ? " selected" : ""}>${esc(m.name)}</option>`).join("") : `<option value="">No models — connect first</option>`}</select>
      <button type="button" class="btn small" id="pgFrom" title="Copy the open chat in here">From chat</button>
      <button type="button" class="btn small" id="pgTo" title="Open this as a normal chat">To chat</button>
      <button type="button" class="btn small" id="pgSessions" aria-haspopup="menu">Sessions</button>
      <button type="button" class="btn small${rawOpen ? " primary" : ""}" id="pgRaw" title="The request as JSON, editable">Raw</button>
      <button type="button" class="btn small ghost" id="pgClear">Clear</button></div>
    <div class="pg-cols">
      <div class="pg-main">
        ${rawOpen ? `<div class="pg-raw"><div class="pg-rawbar"><b>Request</b> <span class="pg-muted">what Run sends to <code>/api/chat</code></span><span class="pg-sp"></span>
            <button type="button" class="btn small" id="pgCopy">Copy</button><button type="button" class="btn small" id="pgCurl">Copy as curl</button><button type="button" class="btn small primary" id="pgApply">Apply</button></div>
          <textarea id="pgRawText" class="hub-in" spellcheck="false">${esc(JSON.stringify(request(P.msgs), null, 2))}</textarea></div>` : ""}
        <div class="pg-sys"><div class="pg-mhead"><b>System prompt</b><span class="pg-tok">~${estTokens(P.system)} tokens</span></div>
          <textarea id="pgSystem" class="pg-text" rows="2" spellcheck="false" placeholder="Who the AI is and how it should answer (empty = the model's own default)">${esc(P.system)}</textarea></div>
        <div class="pg-msgs">${P.msgs.map(msgHtml).join("") || `<div class="pg-empty">No messages yet. Write one below, or bring in a chat with <b>From chat</b>.</div>`}</div>
        <div class="pg-compose">
          <div class="seg" role="radiogroup" aria-label="Add as">${["user", "assistant", "system"].map((r) => `<button type="button" data-addrole="${r}" class="${(P.addRole || "user") === r ? "on" : ""}">${ROLE_LABEL[r]}</button>`).join("")}</div>
          <textarea id="pgNew" class="hub-in" rows="3" placeholder="New message… (Ctrl+Enter adds it and runs)"></textarea>
          <div class="pg-actions"><button type="button" class="btn small" id="pgAdd">Add</button><span class="pg-sp"></span>
            ${ctl ? `<button type="button" class="btn small danger" id="pgStopBtn">Stop</button>` : `<button type="button" class="btn small" id="pgVar" title="Three versions of the last reply, to flip through">3 versions</button><button type="button" class="btn small primary" id="pgRun">${runLabel}</button>`}</div>
        </div>
        <div class="pg-meter" id="pgMeter"><b></b><span></span></div>
      </div>
      <div class="pg-side"><details id="pgSide"${sideOpen ? " open" : ""}><summary>Settings</summary><div class="pg-opts">${optHtml()}</div></details></div>
    </div></div>`;
  wire(p);
  p.querySelectorAll(".pg-text, .pg-think textarea").forEach(grow);
  meter();
  if (focus && $("#" + focus)) $("#" + focus).focus();
}
function wire(p) {
  $("#pgSide").ontoggle = (e) => { sideOpen = e.target.open; };
  $("#pgModel").onchange = (e) => { P.model = e.target.value; save(); render(); };
  $("#pgSystem").oninput = (e) => { P.system = e.target.value; grow(e.target); save(); meter(); };
  $("#pgClear").onclick = () => { if (ctl) return; P.msgs = []; P.name = ""; save(); render(); toast("Cleared (the settings and system prompt stay)"); };
  $("#pgRaw").onclick = () => { rawOpen = !rawOpen; render(); };
  $("#pgFrom").onclick = fromChat;
  $("#pgTo").onclick = toChat;
  $("#pgSessions").onclick = (e) => { e.stopPropagation(); sessionsMenu(e.currentTarget); };
  if (rawOpen) {
    $("#pgApply").onclick = () => { try { applyRaw($("#pgRawText").value); save(); render(); toast("Applied"); } catch (e) { toast("Not valid: " + e.message); } };
    $("#pgCopy").onclick = () => navigator.clipboard.writeText($("#pgRawText").value).then(() => toast("Copied"), () => toast("Couldn't copy"));
    $("#pgCurl").onclick = () => { const b = JSON.stringify({ ...request(P.msgs), stream: false }); navigator.clipboard.writeText(`curl http://localhost:11434/api/chat -d '${b.replace(/'/g, "'\\''")}'`).then(() => toast("Copied"), () => toast("Couldn't copy")); };
  }
  p.querySelectorAll("[data-addrole]").forEach((b) => (b.onclick = () => { P.addRole = b.dataset.addrole; save(); p.querySelectorAll("[data-addrole]").forEach((x) => x.classList.toggle("on", x === b)); }));
  const add = () => { const t = $("#pgNew").value; if (!t.trim()) return false; P.msgs.push(newMsg(P.addRole || "user", t)); $("#pgNew").value = ""; save(); return true; };
  $("#pgAdd").onclick = () => { if (add()) render(); };
  $("#pgNew").onkeydown = (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (ctl) return; add(); render(); runEnd(); } };
  if ($("#pgRun")) $("#pgRun").onclick = () => { if (add()) render(); runEnd(); };
  if ($("#pgVar")) $("#pgVar").onclick = () => { if (add()) render(); runEnd(3); };
  if ($("#pgStopBtn")) $("#pgStopBtn").onclick = stop;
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
  $("#pgReset").onclick = () => { P.opts = {}; P.stop = ""; P.think = "default"; P.format = ""; save(); render(); };
  // messages
  p.querySelectorAll(".pg-msg").forEach((el) => {
    const m = msgById(el.dataset.id); if (!m) return;
    const ta = el.querySelector(".pg-text");
    ta.oninput = () => { m.content = ta.value; if (m.alts) m.alts[m.ai || 0].content = ta.value; grow(ta); save(); meter(); el.querySelector(".pg-tok").firstChild.textContent = `~${estTokens(m.content)} tokens`; };
    const th = el.querySelector(".pg-think textarea");
    if (th) th.oninput = () => { m.thinking = th.value; if (m.alts) m.alts[m.ai || 0].thinking = th.value; grow(th); save(); };
    el.querySelector(".pg-role").onchange = (e) => { m.role = e.target.value; save(); render(); };
    el.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => act(m, b.dataset.act)));
  });
}
function act(m, a) {
  const i = P.msgs.indexOf(m);
  if (ctl && a !== "prev" && a !== "next") { toast("Wait for the reply, or press Stop"); return; }
  if (a === "del") P.msgs.splice(i, 1);
  else if (a === "dup") P.msgs.splice(i + 1, 0, { ...structuredClone(m), id: uid(), alts: undefined, ai: undefined });
  else if (a === "up" && i > 0) [P.msgs[i - 1], P.msgs[i]] = [P.msgs[i], P.msgs[i - 1]];
  else if (a === "down" && i < P.msgs.length - 1) [P.msgs[i + 1], P.msgs[i]] = [P.msgs[i], P.msgs[i + 1]];
  else if (a === "off") m.off = !m.off;
  else if (a === "prev" || a === "next") {
    if (!m.alts || ctl) return;
    m.ai = ((m.ai || 0) + (a === "next" ? 1 : -1) + m.alts.length) % m.alts.length;
    Object.assign(m, { content: m.alts[m.ai].content, thinking: m.alts[m.ai].thinking, stats: m.alts[m.ai].stats });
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
    if (m.genImage !== undefined) return newMsg("assistant", `(made a picture: ${m.prompt || m.asked || ""})`);
    return { ...newMsg(m.role, String(m.content || "") + (m.fileText ? "\n\n" + m.fileText : "")), ...(Array.isArray(m.images) && m.images.length ? { images: m.images.slice() } : {}) };
  });
  P.name = c.title || ""; save(); render(); toast(`Copied in ${P.msgs.length} message${P.msgs.length === 1 ? "" : "s"} from “${c.title || "chat"}” (the chat itself stays as it is)`);
}
function toChat() {
  if (ctl) return;
  const msgs = P.msgs.filter((m) => !m.off && (m.role === "user" || m.role === "assistant") && (m.content.trim() || (m.images && m.images.length)));
  if (!msgs.length) { toast("Nothing to open: add a message first"); return; }
  const extraSys = P.msgs.filter((m) => !m.off && m.role === "system").map((m) => m.content).join("\n\n");
  newChat("chat");
  current.title = P.name || "From the Playground";
  current.system = [P.system, extraSys].filter((s) => s.trim()).join("\n\n");
  current.messages = msgs.map((m) => ({ role: m.role, content: m.content, ...(m.images ? { images: m.images.slice() } : {}), ...(m.role === "assistant" ? { model: P.model } : {}) }));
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
    ${list.length ? list.map((s, k) => `<div class="pg-sess"><button type="button" role="menuitem" data-load="${k}">${esc(s.name)}<small>${new Date(s.at).toLocaleString()}</small></button><button type="button" class="pg-ib" data-drop="${k}" title="Delete" aria-label="Delete ${esc(s.name)}">✕</button></div>`).join("") : `<div class="pg-muted" style="padding:8px 10px">No saved sessions yet</div>`}`;
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - 290)) + "px"; menu.style.top = Math.min(r.bottom + 6, innerHeight - 200) + "px";
  const nameIn = menu.querySelector("#pgSaveName"); nameIn.focus(); nameIn.select();
  const doSave = () => {
    const name = nameIn.value.trim() || "Session " + (list.length + 1);
    P.name = name;
    const snap = structuredClone(P), all = store.get(SAVED, []).filter((s) => s.name !== name);
    all.unshift({ name, at: Date.now(), state: snap });
    if (!store.set(SAVED, all.slice(0, 40))) { toast("Couldn't save: this device's storage is full (pictures take a lot)"); return; }
    save(); closeMenu(); render(); toast("Saved “" + name + "”");
  };
  menu.querySelector("#pgSaveBtn").onclick = doSave;
  nameIn.onkeydown = (e) => { if (e.key === "Enter") doSave(); if (e.key === "Escape") closeMenu(); };
  menu.querySelectorAll("[data-load]").forEach((b) => (b.onclick = () => {
    if (ctl) return; const s = list[Number(b.dataset.load)]; if (!s) return;
    P = Object.assign(blank(), structuredClone(s.state)); save(); closeMenu(); render(); toast("Opened “" + s.name + "”");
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
window.Playground = { request, applyRaw, get state() { return ensure(); }, set state(v) { P = Object.assign(blank(), v); }, render, runEnd, act };
})();
