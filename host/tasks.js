"use strict";
// The Tasks page: every Claude session on this PC and every request the person made in one, with where each stands.
// Nothing here is written by hand. It is read from the files Claude keeps on this PC, and only read, never changed:
// - <home>\.claude\projects\*\*.jsonl           what was said. The person's own messages are marked "human" there, so notes from
//                                               other sessions, background jobs and reminders don't end up in the list.
// - <home>\.claude\sessions\<pid>.json          which sessions are open now, and whether they are busy (the .key files are never opened)
// - <Roaming>\Claude\claude-code-sessions       the Claude app's own list: titles, a short status, and what it needs from the person
// What can't be read from there is whether the person is happy with an answer: a request with an answer is "answered", and becomes
// "done" when they tick it. Those ticks are the only thing this file saves (tasks.json, next to the PC program's other settings).
// Guests never get here: /pc/ is closed to them (host.js).

const fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto");
const FILE = path.join(process.env.ALBATROSS_DATA || __dirname, "tasks.json");
const DAY = 864e5, KEEP_DAYS = 90, MAX_TEXT = 600, MAX_LINE = 8e6, CHUNK = 1 << 20;

function places() {
  const home = os.homedir(), roaming = process.env.APPDATA || path.join(home, "AppData", "Roaming"), local = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const apps = [path.join(roaming, "Claude", "claude-code-sessions")];
  // the Store version of the Claude app may keep its files in its own folder
  try { for (const d of fs.readdirSync(path.join(local, "Packages"))) if (/^Claude_/.test(d)) apps.push(path.join(local, "Packages", d, "LocalCache", "Roaming", "Claude", "claude-code-sessions")); } catch {}
  return { claude: path.join(home, ".claude"), apps };
}

// ---------- text ----------
// what the person typed, without the notes the apps put around it, and without anything that looks like a key
function clean(s) {
  return String(s || "")
    .replace(/<(system-reminder|ide_opened_file|ide_selection|browser_instruction|local-command-caveat|local-command-stdout|command-message)>[\s\S]*?<\/\1>/g, " ")
    .replace(/<command-name>([\s\S]*?)<\/command-name>/g, "$1 ").replace(/<\/?(command-args|pasted_content)[^>]*>/g, " ")
    .replace(/\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|eyJ[\w-]{20,}\.[\w-]{10,}\.[\w-]+)/g, "[hidden key]")
    .replace(/\s+/g, " ").trim();
}
const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((x) => x && x.type === "text").map((x) => x.text).join("\n") : "");
const hasPicture = (c) => Array.isArray(c) && c.some((x) => x && x.type === "image");
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
// the start of an answer, as plain text
const gist = (s) => cut(clean(String(s || "").replace(/```[\s\S]*?```/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*(#+|[-*]|\|.*\|)\s*/gm, " ").replace(/[*`_]{1,3}/g, "")), 280);

// ---------- one transcript, read on from where the last look stopped ----------
const has = (line, s) => line.includes(s);
function take(f, line) {
  if (line.length < 20 || line.length > MAX_LINE) return;
  const head = line.toString("latin1", 0, 24);
  if (head.startsWith('{"type":"api-request')) return;                 // copies of what was sent, not the conversation
  const small = line.length < 2000;
  const human = has(line, '"kind":"human"'), end = has(line, '"stop_reason":"end_turn"'), err = has(line, '"isApiErrorMessage":true') || has(line, '"stop_reason":"refusal"');
  const stop = has(line, "[Request interrupted by user"), ask = has(line, '"name":"AskUserQuestion"'), result = f.asking && has(line, f.asking);
  const title = small && (head.startsWith('{"type":"custom-title"') || head.startsWith('{"type":"ai-title"'));
  if (!(human || end || err || stop || ask || result || title)) return;
  let j; try { j = JSON.parse(line.toString("utf8")); } catch { return; }
  if (title) { if (j.customTitle) f.title = String(j.customTitle); else if (j.aiTitle) f.aiTitle = String(j.aiTitle); return; }
  if (j.isSidechain) return;
  if (j.cwd) f.cwd = j.cwd;
  const t = Date.parse(j.timestamp || "") || 0, c = j.message && j.message.content;
  if (j.type === "assistant") {
    const q = Array.isArray(c) && c.find((x) => x.type === "tool_use" && x.name === "AskUserQuestion");
    if (q) { f.asking = q.id; f.question = cut(clean(((q.input && q.input.questions) || []).map((x) => x.question).join(" ")), 280); }
    if (j.isApiErrorMessage || (j.message && j.message.stop_reason === "refusal")) f.events.push({ k: "error", t, text: gist(textOf(c)) });
    else if (j.message && j.message.stop_reason === "end_turn" && textOf(c)) f.events.push({ k: "end", t, text: gist(textOf(c)) });
    return;
  }
  if (j.type === "user" && Array.isArray(c) && f.asking && c.some((x) => x.type === "tool_result" && x.tool_use_id === f.asking)) f.asking = f.question = "";
  if (j.type === "user" && /^\s*\[Request interrupted by user/.test(textOf(c))) { f.asking = f.question = ""; f.events.push({ k: "stop", t }); return; }
  // typed by the person: at the start of a turn, or while Claude was still working
  let said = null, id = j.uuid;
  if (j.type === "user" && j.origin && j.origin.kind === "human" && !j.isMeta) said = c;
  else if (j.type === "attachment" && j.attachment && j.attachment.type === "queued_command" && j.attachment.origin && j.attachment.origin.kind === "human") { said = j.attachment.prompt; id = j.attachment.source_uuid || j.uuid; }
  if (said === null) return;
  const text = clean(textOf(said)) || (hasPicture(said) ? "(a picture)" : "");
  if (!text || text === "Tool loaded.") return;
  f.events.push({ k: "ask", t, id: String(id || t), text: cut(text, MAX_TEXT) });
}
async function readOn(f) {
  const st = await fs.promises.stat(f.file);
  if (st.size < f.at) Object.assign(f, fresh(f.file));                 // written anew
  f.mtime = st.mtimeMs; f.born = f.born || st.birthtimeMs;
  if (st.size === f.at) return false;
  const h = await fs.promises.open(f.file, "r");
  try {
    let rest = [], restLen = 0;
    for (let pos = f.at; pos < st.size;) {
      const { bytesRead, buffer } = await h.read(Buffer.allocUnsafe(Math.min(CHUNK, st.size - pos)), 0, undefined, pos);
      if (!bytesRead) break;
      const b = buffer.subarray(0, bytesRead); let from = 0;
      for (let nl; (nl = b.indexOf(10, from)) >= 0; from = nl + 1) {
        const piece = b.subarray(from, nl), len = restLen + piece.length;
        if (len <= MAX_LINE) take(f, rest.length ? Buffer.concat([...rest, piece]) : piece);
        f.at += len + 1; rest = []; restLen = 0;
      }
      if (from < b.length) { restLen += b.length - from; if (restLen <= MAX_LINE) rest.push(b.subarray(from)); else rest = []; }
      pos += bytesRead;
    }
  } finally { await h.close(); }                                       // an unfinished last line is read again next time
  return true;
}
const fresh = (file) => ({ file, id: path.basename(file, ".jsonl"), at: 0, events: [], title: "", aiTitle: "", cwd: "", asking: "", question: "", mtime: 0 });

// ---------- everything ----------
function create(where = places(), markFile = FILE, now = Date.now) {
  const files = new Map(), metas = new Map();
  let running = null, progress = null;
  let marks = {}; try { marks = JSON.parse(fs.readFileSync(markFile, "utf8")).marks || {}; } catch {}

  function transcripts() {
    const out = [], root = path.join(where.claude, "projects");
    let dirs = []; try { dirs = fs.readdirSync(root, { withFileTypes: true }); } catch {}
    for (const d of dirs) if (d.isDirectory()) {
      let names = []; try { names = fs.readdirSync(path.join(root, d.name)); } catch {}
      for (const n of names) if (n.endsWith(".jsonl")) { const p = path.join(root, d.name, n); try { const s = fs.statSync(p); if (now() - s.mtimeMs < KEEP_DAYS * DAY) out.push([p, s]); } catch {} }
    }
    return out;
  }
  function scan() {
    return running || (running = (async () => {
      const list = transcripts(), left = list.reduce((n, [p, s]) => n + Math.max(0, s.size - (files.get(p)?.at || 0)), 0);
      if (left > 2e7) progress = { done: 0, all: left };               // the first look goes through everything and takes a while
      for (const [p, s] of list) {
        if (!files.has(p)) files.set(p, fresh(p));
        const f = files.get(p), was = f.at;
        try { await readOn(f); } catch {}
        if (progress) progress.done += Math.max(0, s.size - was);
      }
      const seen = new Set(list.map(([p]) => p)); for (const p of files.keys()) if (!seen.has(p)) files.delete(p);
    })().finally(() => { running = null; progress = null; }));
  }
  // the Claude app's own list; each file is only read again after it changed, and only the few things below are kept
  function appSessions() {
    const seen = new Set();
    const walk = (dir, deep) => {
      let l = []; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch {}
      for (const e of l) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { if (deep) walk(p, deep - 1); continue; }
        if (!/^local_.*\.json$/.test(e.name)) continue;
        seen.add(p);
        try {
          const m = fs.statSync(p).mtimeMs; if (metas.get(p)?.m === m) continue;
          const j = JSON.parse(fs.readFileSync(p, "utf8")), s = j.postTurnSummary || {};
          metas.set(p, { m, id: j.sessionId, title: j.title || "", cwd: j.cwd || "", archived: !!j.isArchived, last: j.lastActivityAt || 0, cli: [...(j.priorCliSessionIds || []), j.cliSessionId].filter(Boolean),
            from: (j.spawnedFrom && j.spawnedFrom.sessionId) || "", cat: s.status_category || "", detail: String(s.status_detail || ""), needs: String(s.needs_action || ""), goesOn: !!s.goes_on, wrap: String((j.turnWrapUp && j.turnWrapUp.description) || "") });
        } catch {}                                                     // being written right now: the next look gets it
      }
    };
    for (const a of where.apps) walk(a, 2);
    for (const p of metas.keys()) if (!seen.has(p)) metas.delete(p);
    const by = new Map(); for (const m of metas.values()) if (m.id && (!by.has(m.id) || by.get(m.id).last < m.last)) by.set(m.id, m);
    return [...by.values()];
  }
  // open sessions: id of the conversation -> busy | idle | …
  function open() {
    const out = new Map(), dir = path.join(where.claude, "sessions");
    let l = []; try { l = fs.readdirSync(dir); } catch {}
    for (const n of l) if (/^\d+\.json$/.test(n)) try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, n), "utf8"));
      try { process.kill(j.pid, 0); } catch (e) { if (e.code !== "EPERM") continue; }      // left behind by one that is gone
      out.set(j.sessionId, String(j.status || "idle"));
    } catch {}
    return out;
  }

  function stateOf(s, ev, live) {
    const last = [...ev].reverse().find((e) => e.k !== "ask"), lastAsk = [...ev].reverse().find((e) => e.k === "ask");
    if (live && s.question) return ["waiting", s.question];
    if (live && /wait|input|permission/i.test(live)) return ["waiting", "Claude is asking you something. Open the session."];
    if (live === "busy") return ["working", ""];
    if (last && last.k === "error" && !(lastAsk && lastAsk.t > last.t)) return ["failed", last.text];
    if (s.needs) return ["waiting", s.needs];
    if (s.cat === "blocked") return ["waiting", s.detail];
    if (s.goesOn) return live ? ["next", ""] : ["paused", ""];
    if (lastAsk && !(last && last.t >= lastAsk.t)) return live ? ["next", ""] : ["paused", ""];
    if (last && last.k === "stop") return ["paused", ""];
    return ["answered", ""];
  }
  function overview(days = 30) {
    const live = open(), since = now() - days * DAY, byId = new Map([...files.values()].map((f) => [f.id, f])), used = new Set(), groups = [];
    for (const m of appSessions()) {
      const fs_ = m.cli.map((id) => byId.get(id)).filter(Boolean); fs_.forEach((f) => used.add(f.id));
      const cur = byId.get(m.cli[m.cli.length - 1]);
      groups.push({ ...m, files: fs_, live: m.cli.map((id) => live.get(id)).find(Boolean) || "", question: (cur && cur.question) || "", app: true });
    }
    // sessions the app doesn't know: VS Code or a terminal
    for (const f of byId.values()) if (!used.has(f.id)) groups.push({ id: f.id, title: f.title || f.aiTitle, cwd: f.cwd, archived: false, last: 0, from: "", cat: "", detail: "", needs: "", goesOn: false, wrap: "", files: [f], live: live.get(f.id) || "", question: f.question, app: false });
    // a fork starts with a copy of the conversation it came from: each request counts once, where it was made first
    const owner = new Map();
    for (const g of groups) for (const f of g.files) for (const e of f.events) if (e.k === "ask") { const o = owner.get(e.id); if (!o || f.born < o.born) owner.set(e.id, { born: f.born, g }); }
    const sessions = [], requests = [];
    for (const g of groups) {
      const seen = new Set(), all = g.files.flatMap((f) => f.events).sort((a, b) => a.t - b.t), ev = all.filter((e) => { const k = e.k + (e.id || e.t); if (seen.has(k)) return false; seen.add(k); return true; });
      const mine = ev.filter((e) => e.k === "ask" && owner.get(e.id).g === g);
      const last = Math.max(g.last, ev.length ? ev[ev.length - 1].t : 0);
      if (!mine.length && !g.app) continue;                            // a helper's own conversation
      if (last < since) continue;
      let [state, needs] = stateOf(g, ev, g.live);
      const mark = marks["s:" + g.id]; if (mark && mark.at >= last && state !== "working") { state = "done"; needs = ""; }      // new activity opens it again
      const title = g.title || (mine[0] ? cut(mine[0].text, 60) : "Session");
      const ended = [...ev].reverse().find((e) => e.k === "end");
      sessions.push({ id: g.id, title, state, needs, detail: state === "working" ? "" : g.detail, result: g.wrap ? gist(g.wrap) : ended ? ended.text : "", last, folder: g.cwd ? path.win32.basename(g.cwd) : "", archived: g.archived, app: g.app, from: g.from, requests: mine.length });
      const lastAsk = [...ev].reverse().find((e) => e.k === "ask");
      mine.forEach((e) => {
        if (e.t < since) return;
        const i = ev.indexOf(e), next = ev.slice(i + 1), end = next.find((x) => x.k === "end"), bad = next.find((x) => x.k === "error" || x.k === "stop");
        let st;
        if (e === lastAsk && ["working", "waiting", "failed", "next", "paused"].includes(state)) st = state;
        else if (end) st = "answered"; else if (bad) st = bad.k === "error" ? "failed" : "stopped"; else st = g.live ? "next" : "stopped";
        const m = marks["r:" + e.id]; if (m) st = m.state;
        requests.push({ id: e.id, session: g.id, title, t: e.t, text: e.text, state: st, marked: !!m, answer: end ? end.text : "", needs: e === lastAsk && st === "waiting" ? needs : "" });
      });
    }
    sessions.sort((a, b) => b.last - a.last); requests.sort((a, b) => b.t - a.t);
    return { sessions, requests };
  }
  function mark(j) {
    const kind = j.kind === "session" ? "s:" : "r:", id = String(j.id || "").slice(0, 80);
    if (!/^[\w-]+$/.test(id) || !["done", "open", ""].includes(j.state)) return false;
    if (!j.state || (kind === "s:" && j.state === "open")) delete marks[kind + id]; else marks[kind + id] = { state: j.state, at: now() };
    const keep = Object.entries(marks).filter(([, m]) => now() - m.at < 400 * DAY); marks = Object.fromEntries(keep);
    fs.writeFileSync(markFile + ".new", JSON.stringify({ marks })); fs.renameSync(markFile + ".new", markFile);
    return true;
  }
  async function handle(method, body) {
    let j = {}; try { j = JSON.parse(body || "{}") || {}; } catch {}
    if (method === "POST" && j.action === "mark" && !mark(j)) return [400, { error: "That can't be marked." }];
    if (!fs.existsSync(path.join(where.claude, "projects"))) return [200, { none: true, sessions: [], requests: [], reading: null }];
    const p = scan().catch(() => {});
    await Promise.race([p, new Promise((r) => setTimeout(r, 2500))]);  // the first look carries on while the page shows what is there
    const pct = progress ? Math.min(99, Math.round((progress.done / progress.all) * 100)) : 0;
    const days = [7, 30, 90].includes(+j.days) ? +j.days : 7, all = overview(days), reading = running ? pct : null;
    // the page asks every few seconds: the whole list only travels when something in it changed
    const sig = crypto.createHash("sha1").update(days + JSON.stringify(all)).digest("hex").slice(0, 16);
    return [200, sig === j.sig ? { same: true, reading } : { ...all, sig, reading }];
  }
  return { handle, scan, overview, mark };
}
let one = null;
module.exports = { create, clean, handle: (m, b) => (one = one || create()).handle(m, b) };
