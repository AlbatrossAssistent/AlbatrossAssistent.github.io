"use strict";
// The Tasks page: every Claude session on this PC and every request the person made in one, with where each stands.
// Nothing here is written by hand. It is read from the files Claude keeps on this PC, and only read, never changed:
// - <home>\.claude\projects\*\*.jsonl           what was said. The person's own messages are marked "human" there, so notes from
//                                               other sessions, background jobs and reminders don't end up in the list.
// - <home>\.claude\sessions\<pid>.json          which sessions are open now, and whether they are busy (the .key files are never opened)
// - <Roaming>\Claude\claude-code-sessions       the Claude app's own list: titles, a short status, and what it needs from the person
// What can't be read from there is whether the person is happy with an answer: a request with an answer is "answered", and becomes
// "done" when they tick it. Those ticks are saved (tasks.json, next to the PC program's other settings), and which messages were sent from here.
// Answering: Claude's own program continues the conversation with what the person wrote (claude -p --resume). Two programs writing to one
// conversation lose messages, so a session that is open in Claude is never written to: the answer goes to a copy of it, if they want that.
// Nobody can approve anything there, so whatever needs an OK is skipped; files are only changed when the person allowed it for that answer.
// Guests never get here: /pc/ is closed to them (host.js).

const fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto"), { spawn, execFile } = require("child_process");
const FILE = path.join(process.env.ALBATROSS_DATA || __dirname, "tasks.json");
const DAY = 864e5, KEEP_DAYS = 90, MAX_TEXT = 600, MAX_LINE = 8e6, MAX_READ = 20000, PAGE = 30, CHUNK = 1 << 20;

function places() {
  const home = os.homedir(), roaming = process.env.APPDATA || path.join(home, "AppData", "Roaming"), local = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const apps = [path.join(roaming, "Claude", "claude-code-sessions")];
  // the Store version of the Claude app may keep its files in its own folder
  try { for (const d of fs.readdirSync(path.join(local, "Packages"))) if (/^Claude_/.test(d)) apps.push(path.join(local, "Packages", d, "LocalCache", "Roaming", "Claude", "claude-code-sessions")); } catch {}
  return { claude: path.join(home, ".claude"), apps };
}

// ---------- text ----------
// what the person typed, without the notes the apps put around it, and without anything that looks like a key
function bare(s) {
  return String(s || "")
    .replace(/<(system-reminder|ide_opened_file|ide_selection|browser_instruction|local-command-caveat|local-command-stdout|command-message)>[\s\S]*?<\/\1>/g, " ")
    .replace(/<command-name>([\s\S]*?)<\/command-name>/g, "$1 ").replace(/<\/?(command-args|pasted_content)[^>]*>/g, " ")
    .replace(/\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|eyJ[\w-]{20,}\.[\w-]{10,}\.[\w-]+)/g, "[hidden key]")
    .replace(/\r/g, "").trim();
}
const clean = (s) => bare(s).replace(/\s+/g, " ").trim();
const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((x) => x && x.type === "text").map((x) => x.text).join("\n") : "");
const hasPicture = (c) => Array.isArray(c) && c.some((x) => x && x.type === "image");
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
// the start of an answer, as plain text
const gist = (s) => cut(clean(String(s || "").replace(/```[\s\S]*?```/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*(#+|[-*]|\|.*\|)\s*/gm, " ").replace(/[*`_]{1,3}/g, "")), 280);

// what a line of a conversation is, for reading it: the person, Claude, a question of Claude's, an error, a stop, or a note from elsewhere
function lineKind(j) {
  if (j.isSidechain) return "";
  const c = j.message && j.message.content, a = j.attachment;
  if (j.type === "assistant") {
    if (j.isApiErrorMessage || (j.message && j.message.stop_reason === "refusal")) return "error";
    if (Array.isArray(c) && c.some((x) => x.type === "tool_use" && x.name === "AskUserQuestion")) return "question";
    return textOf(c).trim() ? "claude" : "";
  }
  const from = j.type === "user" ? j.origin && j.origin.kind : j.type === "attachment" && a && a.type === "queued_command" ? a.origin && a.origin.kind : "";
  if (j.type === "user" && /^\s*\[Request interrupted by user/.test(textOf(c))) return "stop";
  if (from === "human" && !j.isMeta) { const said = a ? a.prompt : c, text = clean(textOf(said)); return (text && text !== "Tool loaded.") || hasPicture(said) ? "you" : ""; }
  return from === "peer" ? "session" : from === "task-notification" ? "job" : "";
}
// one line, as the page shows it
function readLine(j, l) {
  const c = j.message && j.message.content, said = j.attachment ? j.attachment.prompt : c, out = { id: l.id, k: l.k, t: l.t };
  if (l.k === "question") {
    const q = c.find((x) => x.type === "tool_use" && x.name === "AskUserQuestion");
    out.text = cut(bare(textOf(c)), MAX_READ);
    out.questions = ((q.input && q.input.questions) || []).map((x) => ({ text: cut(clean(x.question), 600), options: (x.options || []).map((o) => cut(clean(o && o.label), 200)) }));
  } else if (l.k === "you" || l.k === "claude" || l.k === "error") { out.text = cut(bare(textOf(said)), MAX_READ); if (hasPicture(said)) out.picture = true; }
  return out;
}

// ---------- one transcript, read on from where the last look stopped ----------
const has = (line, s) => line.includes(s);
function take(f, line) {
  if (line.length < 20 || line.length > MAX_LINE) return;
  const head = line.toString("latin1", 0, 24);
  if (head.startsWith('{"type":"api-request')) return;                 // copies of what was sent, not the conversation
  const small = line.length < 2000;
  const human = has(line, '"kind":"human"') || (f.sent && f.sent.size && has(line, '"promptSource":"sdk"')), end = has(line, '"stop_reason":"end_turn"'), err = has(line, '"isApiErrorMessage":true') || has(line, '"stop_reason":"refusal"');
  const stop = has(line, "[Request interrupted by user"), ask = has(line, '"name":"AskUserQuestion"'), result = f.asking && has(line, f.asking);
  const says = has(line, '"type":"assistant"') && has(line, '"type":"text"'), note = has(line, '"kind":"peer"') || has(line, '"kind":"task-notification"');
  const title = small && (head.startsWith('{"type":"custom-title"') || head.startsWith('{"type":"ai-title"'));
  if (!(human || end || err || stop || ask || result || title || says || note)) return;
  let j; try { j = JSON.parse(line.toString("utf8")); } catch { return; }
  if (title) { if (j.customTitle) f.title = String(j.customTitle); else if (j.aiTitle) f.aiTitle = String(j.aiTitle); return; }
  if (j.isSidechain) return;
  if (j.cwd) f.cwd = j.cwd;
  const t = Date.parse(j.timestamp || "") || 0, c = j.message && j.message.content;
  if (j.type === "user" && f.sent && f.sent.has(j.uuid)) j.origin = { kind: "human" };      // sent from this page
  // where each thing that was said stands in the file, so a conversation can be read without going through all of it again
  const kind = lineKind(j); if (kind) f.lines.push({ k: kind, id: String((j.attachment && j.attachment.source_uuid) || j.uuid || f.at), t, at: f.at, len: line.length });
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
const fresh = (file) => ({ file, id: path.basename(file, ".jsonl"), at: 0, events: [], lines: [], title: "", aiTitle: "", cwd: "", asking: "", question: "", mtime: 0 });

// Claude Code's own program, where its installers put it
function program() {
  const win = process.platform === "win32", n = win ? "claude.exe" : "claude";
  const l = [path.join(os.homedir(), ".local", "bin", n), ...String(process.env.PATH || process.env.Path || "").split(path.delimiter).filter((d) => path.isAbsolute(d)).map((d) => path.join(d, n))];
  return l.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || "";
}
// started at boot, this program may have administrator rights: Claude must not get them that way
let admin = null;
const elevated = () => admin || (admin = process.platform !== "win32" ? Promise.resolve(false) : new Promise((r) => execFile(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "fltmc.exe"), { windowsHide: true }, (e) => r(!e))));

// ---------- everything ----------
function create(where = places(), markFile = FILE, now = Date.now) {
  const files = new Map(), metas = new Map();
  let running = null, progress = null;
  let marks = {}, copies = {}; const sent = new Set(), runs = new Map();                 // runs: conversation id -> the answer being worked on, or the last one
  try { const j = JSON.parse(fs.readFileSync(markFile, "utf8")); marks = j.marks || {}; copies = j.copies || {}; for (const id of j.sent || []) sent.add(id); } catch {}
  const save = () => { fs.writeFileSync(markFile + ".new", JSON.stringify({ marks, copies, sent: [...sent].slice(-3000) })); fs.renameSync(markFile + ".new", markFile); };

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
        if (!files.has(p)) files.set(p, { ...fresh(p), sent });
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
      if ([...runs.values()].some((r) => r.pid === j.pid)) continue;   // our own answer, counted below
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
  function groupsNow() {
    const live = open(), byId = new Map([...files.values()].map((f) => [f.id, f])), used = new Set(), groups = [];
    for (const m of appSessions()) {
      const fs_ = m.cli.map((id) => byId.get(id)).filter(Boolean); fs_.forEach((f) => used.add(f.id));
      const cur = byId.get(m.cli[m.cli.length - 1]);
      groups.push({ ...m, files: fs_, live: m.cli.map((id) => live.get(id)).find(Boolean) || "", question: (cur && cur.question) || "", app: true });
    }
    // sessions the app doesn't know: VS Code or a terminal
    for (const f of byId.values()) if (!used.has(f.id)) groups.push({ id: f.id, title: f.title || f.aiTitle, cwd: f.cwd, archived: false, last: 0, from: "", cat: "", detail: "", needs: "", goesOn: false, wrap: "", files: [f], live: live.get(f.id) || "", question: f.question, app: false });
    for (const g of groups) {
      const run = g.files.map((f) => runs.get(f.id)).find((x) => x && x.pid);
      if (run) { g.live = "busy"; g.run = run; g.question = ""; }
      if (!g.app && copies[g.id]) { g.title = copies[g.id].title; g.from = copies[g.id].of; g.copy = true; }
      // answered from here: what the Claude app noted before that is out of date
      if (g.app && g.files.some((f) => f.events.some((e) => e.k === "ask" && sent.has(e.id) && e.t > g.last))) Object.assign(g, { needs: "", goesOn: false, cat: "", detail: "", wrap: "" });
    }
    return groups;
  }
  // may this session be answered right now, and how?
  const wayIn = (g) => (g.run ? "ours" : !g.live ? "here" : g.live === "idle" && !g.question ? "copy" : "busy");
  function answer(j) {
    const text = String(j.text || "").trim(), g = groupsNow().find((x) => x.id === j.id);
    if (!g) return [404, { error: "That session isn't on this PC anymore." }];
    if (!text) return [400, { error: "Write something first." }];
    if (text.length > MAX_READ) return [400, { error: "That's too long. Please shorten it." }];
    const way = wayIn(g), cur = g.files[g.files.length - 1];
    if (way === "ours" || way === "busy") return [409, { error: "Claude is still busy in this session. Try again when it's finished." }];
    if (way === "copy" && !j.copy) return [409, { error: "This session is open in Claude. Your answer would go to a copy of it.", way }];
    if (!cur || !g.cwd || !fs.existsSync(g.cwd)) return [409, { error: "This session's folder isn't there anymore, so it can't go on." }];
    if ([...runs.values()].filter((x) => x.pid).length >= 2) return [409, { error: "Two answers are being worked on already. Try again when one is finished." }];
    const exe = where.exe !== undefined ? where.exe : program(); if (!exe) return [409, { error: "Claude Code's own program isn't installed on this PC, so Tasks can only show sessions." }];
    const uuid = crypto.randomUUID(), id = way === "copy" ? crypto.randomUUID() : cur.id;
    const args = [...(where.args || []), "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--permission-prompts", "none", "--permission-mode", j.work ? "acceptEdits" : "manual", "--resume", cur.id];
    if (way === "copy") { args.push("--fork-session", "--session-id", id); copies[id] = { of: g.id, title: cut((g.title || "Session").replace(/ \(copy\)$/, ""), 80) + " (copy)", at: now() }; }
    sent.add(uuid); save();
    const run = { uuid, text, t: now(), pid: 0, child: null, problem: "" }; runs.set(id, run);
    // without the settings of a Claude this program may itself have been started from
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|ELECTRON|NODE_OPTIONS|AI_AGENT)/i.test(k)));
    let c; try { c = spawn(exe, args, { cwd: g.cwd, env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] }); } catch (e) { run.problem = "Claude couldn't start: " + e.message; return [500, { error: run.problem }]; }
    run.child = c; run.pid = c.pid || 0;
    let line = "", err = "";
    const got = (l) => { if (!l.includes('"type":"result"')) return; let z; try { z = JSON.parse(l); } catch { return; } if (z.type !== "result") return;
      if (z.is_error) run.problem = cut(clean(z.result || (z.errors || []).join(" ") || "Claude stopped with an error."), 400);
      else if (z.permission_denials && z.permission_denials.length) run.skipped = z.permission_denials.length; run.ended = true; };
    c.stdout.setEncoding("utf8"); c.stdout.on("data", (d) => { line += d; let i; while ((i = line.indexOf("\n")) >= 0) { got(line.slice(0, i)); line = line.slice(i + 1); } if (line.length > MAX_LINE) line = ""; });
    c.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
    c.stdin.on("error", () => {}); c.on("error", (e) => { run.pid = 0; run.problem = "Claude couldn't start: " + e.message; });
    c.on("close", () => { got(line); run.pid = 0; run.child = null; if (!run.ended && !run.problem && !run.stopped) run.problem = cut(clean(err) || "Claude stopped before it finished.", 400); });
    c.stdin.end(JSON.stringify({ type: "user", uuid, message: { role: "user", content: [{ type: "text", text }] } }) + "\n");
    return [200, { ok: true, id: way === "copy" ? id : g.id }];
  }
  function stop(j) {
    const g = groupsNow().find((x) => x.id === j.id), run = (g && g.run) || runs.get(j.id); if (!run || !run.pid) return [200, { ok: true }];
    run.stopped = true;                                                // only what was started from here, with the programs it started
    if (process.platform === "win32") execFile("taskkill", ["/PID", String(run.pid), "/T", "/F"], { windowsHide: true }, () => {}); else run.child.kill();
    return [200, { ok: true }];
  }
  // a conversation, from line number "from" on (without it, the newest page)
  async function read(j) {
    const g = groupsNow().find((x) => x.id === j.id), early = !g && runs.get(j.id);
    // a copy that was just made: its file isn't there yet
    if (early) return [200, { id: j.id, title: (copies[j.id] || {}).title || "Session", state: early.pid ? "working" : "failed", needs: "", way: early.pid ? "ours" : "busy", from: 0, total: 0, items: [], sending: early.text, problem: early.problem, sig: "" }];
    if (!g) return [404, { error: "That session isn't on this PC anymore." }];
    const run = g.files.map((f) => runs.get(f.id)).filter(Boolean).pop();
    const seen = new Set(), all = g.files.flatMap((f) => f.lines.map((l) => ({ f, l }))).filter(({ l }) => !seen.has(l.id) && seen.add(l.id)).sort((a, b) => a.l.t - b.l.t);
    const from = Number.isInteger(j.from) ? Math.max(0, Math.min(j.from, all.length)) : Math.max(0, all.length - PAGE), items = [], hs = new Map();
    try {
      for (const { f, l } of all.slice(from, from + 600)) {
        if (!hs.has(f)) hs.set(f, await fs.promises.open(f.file, "r"));
        const b = Buffer.allocUnsafe(l.len), { bytesRead } = await hs.get(f).read(b, 0, l.len, l.at);
        try { items.push(readLine(JSON.parse(b.toString("utf8", 0, bytesRead)), l)); } catch {}
      }
    } finally { for (const h of hs.values()) await h.close(); }
    const ev = g.files.flatMap((f) => f.events).sort((a, b) => a.t - b.t), [state, needs] = stateOf(g, ev, g.live);
    const all_ = { id: g.id, title: g.title || "Session", state, needs, way: wayIn(g), from, total: all.length, items, sending: run && !seen.has(run.uuid) ? run.text : "", problem: (run && run.problem) || "", skipped: (run && !run.pid && run.skipped) || 0 };
    const sig = crypto.createHash("sha1").update(JSON.stringify(all_)).digest("hex").slice(0, 16);
    return [200, sig === j.sig ? { same: true } : { ...all_, sig }];
  }
  function overview(days = 30) {
    const since = now() - days * DAY, groups = groupsNow();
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
    save();
    return true;
  }
  async function handle(method, body) {
    let j = {}; try { j = JSON.parse(body || "{}") || {}; } catch {}
    if (method === "POST" && j.action === "mark" && !mark(j)) return [400, { error: "That can't be marked." }];
    if (!fs.existsSync(path.join(where.claude, "projects"))) return [200, { none: true, sessions: [], requests: [], reading: null }];
    const p = scan().catch(() => {});
    await Promise.race([p, new Promise((r) => setTimeout(r, 2500))]);  // the first look carries on while the page shows what is there
    const pct = progress ? Math.min(99, Math.round((progress.done / progress.all) * 100)) : 0;
    if (method === "POST" && j.action === "read") return read(j);
    if (method === "POST" && j.action === "answer") return (await elevated()) ? [409, { error: "Moonbase runs with administrator rights on this PC. Claude isn't started that way, so please answer in the Claude app." }] : answer(j);
    if (method === "POST" && j.action === "stop") return stop(j);
    const days = [7, 30, 90].includes(+j.days) ? +j.days : 7, all = overview(days), reading = running ? pct : null;
    // the page asks every few seconds: the whole list only travels when something in it changed
    const sig = crypto.createHash("sha1").update(days + JSON.stringify(all)).digest("hex").slice(0, 16);
    return [200, sig === j.sig ? { same: true, reading } : { ...all, sig, reading }];
  }
  return { handle, scan, overview, mark };
}
let one = null;
module.exports = { create, clean, handle: (m, b) => (one = one || create()).handle(m, b) };
