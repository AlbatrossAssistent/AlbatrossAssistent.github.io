"use strict";
// The Tasks page's list (host/tasks.js), read from made-up Claude files: whose words count as a request, and where each one stands.
//   node --test test/tasks.js
const { test, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { create, clean } = require("../host/tasks");
const base = fs.mkdtempSync(path.join(os.tmpdir(), "tasks-")); let n = 0, dir, where, t0;
beforeEach(() => { dir = path.join(base, String(++n)); where = { claude: path.join(dir, "claude"), apps: [path.join(dir, "app")] }; t0 = Date.now() - 36e5;
  for (const d of ["claude/projects/C--X", "claude/sessions", "app/account/org"]) fs.mkdirSync(path.join(dir, d), { recursive: true }); });
after(() => fs.rmSync(base, { recursive: true, force: true }));
const at = (m) => new Date(t0 + m * 6e4).toISOString();
const human = (m, text, id = "u" + m + text.replace(/\W/g, "")) => ({ type: "user", uuid: id, timestamp: at(m), origin: { kind: "human" }, cwd: "C:\\X", message: { content: [{ type: "text", text: "<system-reminder>note</system-reminder>" }, { type: "text", text }] } });
const end = (m, text = "All **done**.") => ({ type: "assistant", uuid: "a" + m, timestamp: at(m), message: { stop_reason: "end_turn", content: [{ type: "text", text }] } });
const file = (id) => path.join(where.claude, "projects", "C--X", id + ".jsonl");
const write = (id, ...l) => fs.appendFileSync(file(id), l.map((x) => JSON.stringify(x) + "\n").join(""));
const app = (id, o) => fs.writeFileSync(path.join(where.apps[0], "account", "org", `local_${id}.json`), JSON.stringify({ sessionId: "local_" + id, title: "T " + id, cliSessionId: id, lastActivityAt: t0, ...o }));
const live = (id, status, pid = process.pid) => fs.writeFileSync(path.join(where.claude, "sessions", pid + ".json"), JSON.stringify({ pid, sessionId: id, status }));
const make = () => create(where, path.join(dir, "tasks.json"));
const look = async (t, o = {}) => (await t.handle("POST", JSON.stringify({ days: 7, ...o })))[1];
const states = (r) => Object.fromEntries(r.requests.map((x) => [x.text, x.state]));

test("only the person's own words are requests, also those sent while Claude was working", async () => {
  write("s1", human(1, "build it"),
    { type: "user", uuid: "p", timestamp: at(2), isMeta: true, origin: { kind: "peer" }, message: { content: "from another session" } },
    { type: "user", uuid: "x", timestamp: at(2), origin: { kind: "task-notification" }, message: { content: "a job ended" } },
    { type: "user", uuid: "r", timestamp: at(2), message: { content: [{ type: "tool_result", tool_use_id: "z", content: '"kind":"human"' }] } },
    { type: "attachment", uuid: "q", timestamp: at(3), attachment: { type: "queued_command", source_uuid: "q1", prompt: "and make it blue", origin: { kind: "human" } } },
    end(4), human(5, "Tool loaded."));
  const r = await look(make());
  assert.deepEqual(states(r), { "and make it blue": "answered", "build it": "answered" });
  assert.equal(r.requests[0].answer, "All done.");
});
test("states: working, waiting, continues, paused, failed, stopped, answered", async () => {
  write("busy", human(1, "first"), end(2), human(3, "busy one")); app("busy"); live("busy", "busy");
  write("wait", human(1, "wait one"), end(2)); app("wait", { postTurnSummary: { status_category: "review_ready", needs_action: "pick a colour" } });
  write("next", human(1, "next one"), end(2)); app("next", { postTurnSummary: { status_category: "review_ready", goes_on: true } }); live("next", "idle", process.ppid);
  write("gone", human(1, "gone one"), end(2)); app("gone", { postTurnSummary: { goes_on: true } }); live("gone", "busy", 99999999);
  write("bad", human(1, "bad one"), { type: "assistant", timestamp: at(2), isApiErrorMessage: true, message: { content: [{ type: "text", text: "limit reached" }] } }); app("bad");
  write("stop", human(1, "stop one"), { type: "user", uuid: "i", timestamp: at(2), message: { content: [{ type: "text", text: "[Request interrupted by user]" }] } }, human(3, "after"), end(4)); app("stop");
  const r = await look(make());
  assert.deepEqual(states(r), { first: "answered", "busy one": "working", "wait one": "waiting", "next one": "next", "gone one": "paused", "bad one": "failed", "stop one": "answered", after: "answered" });
  assert.equal(r.requests.find((x) => x.text === "wait one").needs, "pick a colour");
  assert.equal(r.sessions.find((x) => x.id === "local_bad").needs, "limit reached");
});
test("an open question to the person counts as waiting until it is answered", async () => {
  write("s", human(1, "go"), { type: "assistant", timestamp: at(2), message: { stop_reason: "tool_use", content: [{ type: "tool_use", id: "toolu_9", name: "AskUserQuestion", input: { questions: [{ question: "Red or blue?" }] } }] } });
  app("s"); live("s", "busy"); const t = make();
  let r = await look(t); assert.equal(r.sessions[0].state, "waiting"); assert.equal(r.sessions[0].needs, "Red or blue?");
  write("s", { type: "user", uuid: "b", timestamp: at(3), message: { content: [{ type: "tool_result", tool_use_id: "toolu_9", content: "Red" }] } });
  r = await look(t); assert.equal(r.sessions[0].state, "working");
});
test("a fork's copied requests count once, and a session goes on in a new file after a summary", async () => {
  write("old", human(1, "shared"), end(2)); await new Promise((r) => setTimeout(r, 30));
  write("fork", human(1, "shared"), end(2), human(3, "only in the fork"), end(4)); write("new", human(5, "later"), end(6));
  app("main", { cliSessionId: "new", priorCliSessionIds: ["old"] }); app("fork");
  const r = await look(make()), by = (id) => r.requests.filter((x) => x.session === "local_" + id).map((x) => x.text).sort();
  assert.deepEqual(by("main"), ["later", "shared"]); assert.deepEqual(by("fork"), ["only in the fork"]);
});
test("new lines are read on from the last place, half-written ones wait, and an unchanged list isn't sent again", async () => {
  write("s", human(1, "one"), end(2)); const t = make(), a = await look(t);
  assert.equal((await look(t, { sig: a.sig })).same, true);
  const l = JSON.stringify(human(3, "zwei ü 😀")), b = Buffer.from(l + "\n"); fs.appendFileSync(file("s"), b.subarray(0, b.length - 9));
  assert.equal((await look(t, { sig: a.sig })).same, true);
  fs.appendFileSync(file("s"), b.subarray(b.length - 9));
  assert.deepEqual((await look(t, { sig: a.sig })).requests.map((x) => x.text), ["zwei ü 😀", "one"]);
});
test("a line longer than one read is kept whole", async () => {
  write("s", { type: "user", uuid: "big", timestamp: at(1), message: { content: "x".repeat(3e6) } }, human(2, "after the big one"), end(3));
  assert.deepEqual(states(await look(make())), { "after the big one": "answered" });
});
test("ticks are kept, a dismissed session comes back with new activity, and bad input is refused", async () => {
  write("s", human(1, "one"), end(2)); app("s", { postTurnSummary: { needs_action: "look" } }); const t = make(); await look(t);
  assert.equal((await look(t, { action: "mark", kind: "request", id: "u1one", state: "done" })).requests[0].state, "done");
  assert.equal((await look(t, { action: "mark", kind: "session", id: "local_s", state: "done" })).sessions[0].state, "done");
  const again = make(); assert.equal((await look(again)).requests[0].state, "done");
  app("s", { postTurnSummary: { needs_action: "look" }, lastActivityAt: Date.now() + 5e3 }); assert.equal((await look(again)).sessions[0].state, "waiting");
  assert.equal((await t.handle("POST", JSON.stringify({ action: "mark", id: "../x", state: "done" })))[0], 400);
});
test("keys are hidden, Claude's files stay untouched, and a PC without Claude says so", async () => {
  assert.equal(clean("use sk-ant-abcdefghijklmnop1234 <system-reminder>secret</system-reminder> ok"), "use [hidden key] ok");
  write("s", human(1, "one")); const before = fs.readFileSync(file("s"), "utf8"); await look(make());
  assert.equal(fs.readFileSync(file("s"), "utf8"), before); assert.equal(fs.existsSync(path.join(dir, "tasks.json")), false);
  where.claude = path.join(dir, "nothing"); assert.equal((await look(make())).none, true);
});

// ---------- reading and answering ----------
// stands in for Claude's program: writes what it was asked and an answer into the conversation, like the real one does
const FAKE = `const fs=require("fs"),path=require("path"),a=process.argv.slice(2),v=(k)=>a[a.indexOf(k)+1];let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const m=JSON.parse(s),d=process.env.FAKE_DIR,from=path.join(d,v("--resume")+".jsonl"),to=a.includes("--fork-session")?path.join(d,v("--session-id")+".jsonl"):from;
fs.writeFileSync(path.join(d,"..","args.json"),JSON.stringify(a));if(m.message.content[0].text==="wait"){setInterval(()=>{},1e3);return}
if(m.message.content[0].text==="break"){console.log(JSON.stringify({type:"result",is_error:true,result:"limit reached"}));process.exit(1)}
if(to!==from)fs.copyFileSync(from,to);const t=()=>new Date().toISOString();
fs.appendFileSync(to,JSON.stringify({type:"user",uuid:m.uuid,timestamp:t(),promptSource:"sdk",message:m.message})+"\\n"+JSON.stringify({type:"assistant",uuid:"x"+m.uuid,timestamp:t(),message:{stop_reason:"end_turn",content:[{type:"text",text:"got it"}]}})+"\\n");
console.log(JSON.stringify({type:"result",is_error:false,result:"got it",permission_denials:[{}]}))})`;
const ready = () => { const f = path.join(dir, "fake.js"); fs.writeFileSync(f, FAKE); process.env.FAKE_DIR = path.join(where.claude, "projects", "C--X"); where.exe = process.execPath; where.args = [f]; return make(); };
const ask = async (t, o) => t.handle("POST", JSON.stringify(o));
const settle = async (t, id) => { for (let i = 0; i < 100; i++) { const [, r] = await ask(t, { action: "read", id }); if (r.way !== "ours") return r; await new Promise((r) => setTimeout(r, 50)); } throw new Error("never finished"); };
const here = (o) => ({ ...o, cwd: dir });

test("a conversation is read in pages, with everything said and nothing twice", async () => {
  const l = []; for (let i = 0; i < 40; i++) l.push(human(i * 2, "ask " + i), end(i * 2 + 1, "answer " + i + "\n\n- **point**"));
  write("s", ...l, { type: "user", uuid: "p", timestamp: at(90), isMeta: true, origin: { kind: "peer" }, message: { content: "from elsewhere" } }); app("s"); const t = make(); await t.scan();
  let [, r] = await ask(t, { action: "read", id: "local_s" });
  assert.equal(r.total, 81); assert.equal(r.items.length, 30); assert.deepEqual(r.items.at(-1).k, "session"); assert.equal(r.items.at(-1).text, undefined);
  assert.equal(r.items.at(-2).text, "answer 39\n\n- **point**");
  assert.equal((await ask(t, { action: "read", id: "local_s", sig: r.sig, from: r.from }))[1].same, true);
  [, r] = await ask(t, { action: "read", id: "local_s", from: 0 }); assert.equal(r.items.length, 81); assert.equal(r.items[0].text, "ask 0");
  assert.equal((await ask(t, { action: "read", id: "nobody" }))[0], 404);
});
test("an answer goes on in a closed session, counts as a request, and files stay locked unless allowed", async () => {
  write("s", human(1, "one"), end(2)); app("s", here()); const t = ready(); await t.scan();
  assert.equal((await ask(t, { action: "answer", id: "local_s", text: "go on" }))[0], 200);
  const r = await settle(t, "local_s"); assert.deepEqual(r.items.slice(-2).map((x) => [x.k, x.text]), [["you", "go on"], ["claude", "got it"]]); assert.equal(r.skipped, 1);
  const args = () => JSON.parse(fs.readFileSync(path.join(where.claude, "projects", "args.json"), "utf8"));
  assert.equal(args()[args().indexOf("--permission-mode") + 1], "manual"); assert.ok(!args().some((a) => /bypass|skip-permissions|go on/.test(a)));
  await ask(t, { action: "answer", id: "local_s", text: "now write", work: true }); await settle(t, "local_s"); assert.equal(args()[args().indexOf("--permission-mode") + 1], "acceptEdits");
  assert.equal(states(await look(make()))["go on"], "answered");      // still known as the person's after a restart
});
test("a session that is open in Claude is never written to: only a copy, and only when agreed", async () => {
  write("s", human(1, "one"), end(2)); app("s", here()); live("s", "idle"); const t = ready(); await t.scan(); const before = fs.readFileSync(file("s"), "utf8");
  assert.equal((await ask(t, { action: "answer", id: "local_s", text: "hi" }))[0], 409);
  const [code, a] = await ask(t, { action: "answer", id: "local_s", text: "hi", copy: true }); assert.equal(code, 200); assert.notEqual(a.id, "local_s");
  const r = await settle(t, a.id); assert.equal(r.title, "T s (copy)"); assert.equal(r.items.at(-1).text, "got it"); assert.equal(fs.readFileSync(file("s"), "utf8"), before);
  live("s", "busy"); assert.equal((await ask(t, { action: "answer", id: "local_s", text: "hi", copy: true }))[0], 409);
});
test("errors are shown, an answer can be stopped, and empty or homeless ones are refused", async () => {
  write("s", human(1, "one"), end(2)); app("s", here()); const t = ready(); await t.scan();
  assert.equal((await ask(t, { action: "answer", id: "local_s", text: "  " }))[0], 400);
  await ask(t, { action: "answer", id: "local_s", text: "break" }); assert.equal((await settle(t, "local_s")).problem, "limit reached");
  await ask(t, { action: "answer", id: "local_s", text: "wait" }); let [, r] = await ask(t, { action: "read", id: "local_s" }); assert.equal(r.way, "ours"); assert.equal(r.sending, "wait");
  assert.equal((await ask(t, { action: "answer", id: "local_s", text: "second" }))[0], 409);
  await ask(t, { action: "stop", id: "local_s" }); assert.equal((await settle(t, "local_s")).problem, "");
  write("g", human(1, "g"), end(2)); app("g", { cwd: path.join(dir, "gone") }); await t.scan(); assert.equal((await ask(t, { action: "answer", id: "local_g", text: "x" }))[0], 409);
});
