// Chat requests and pictures that keep running on this PC when the device that sent them goes to the background (a phone locks, a tab sleeps).
// The website starts a job here instead of holding one long connection open, then picks up the answer in pieces ("poll") from
// wherever it left off. The model keeps working either way, and the finished answer is saved into the chat on this PC even if
// nobody picks it up (the app was closed), so the next device that opens the chat finds it.

const crypto = require("crypto");
const chatStore = require("./chats");

const jobs = new Map();       // id -> job
const KEEP_MS = 30 * 60e3;    // how long a finished answer waits to be picked up
const MAX_CHARS = 24e6;       // per job; a longer answer is cut, never the whole PC's memory

function start({ body, chatId, upstream, note, uid, space, onGuestDone, path = "/api/chat" }) {
  if (path !== "/api/chat" && path !== "/api/generate") return [400, { error: "Bad job" }];
  let j = {}; try { j = JSON.parse(body || "{}"); } catch { return [400, { error: "Bad request" }]; }
  const id = crypto.randomBytes(9).toString("base64url");
  const ctrl = new AbortController();
  if (path === "/api/generate") body = JSON.stringify({ ...j, _space: typeof space === "string" ? space : require("./spaces").spaceOf(uid) });    // the picture is saved in the asker's folder
  const job = { id, uid: uid || "", chatId: /^[A-Za-z0-9_-]{1,64}$/.test(String(chatId || "")) ? chatId : "", model: j.model || "", kind: path === "/api/generate" ? "image" : "chat", prompt: String(j.prompt || "").slice(0, 400), image: "", pcFile: null, ctrl, lines: [], chars: 0, done: false, error: "", started: Date.now(), polled: Date.now(), content: "", thinking: "", stats: "", waiters: [] };
  jobs.set(id, job);
  const wake = () => { for (const w of job.waiters.splice(0)) w(); };
  const push = (line) => { job.lines.push(line); job.chars += line.length; wake(); };
  (async () => {
    try {
      const res = await upstream("POST", path, body, ctrl.signal);
      if (!res.ok) {
        let msg = ""; try { const t = await res.text(); msg = (JSON.parse(t).error) || t; } catch {}
        throw new Error(msg || "HTTP " + res.status);
      }
      const dec = new TextDecoder(); let buf = "";
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          try {
            const o = JSON.parse(line);
            if (o.message?.content) job.content += o.message.content;
            if (o.image || o.images?.[0]) job.image = o.image || o.images[0];
            if (o.image && o.mime && o.mime !== "image/png") job.mime = o.mime;
            if (o.video) job.video = true;          // a video model: an animated WEBP   // a picture: kept for a device that comes back later
            if (o.pcFile) job.pcFile = o.pcFile;
            if (o.model3d) job.model3d = { name: o.model3d.name, rel: o.model3d.rel, size: o.model3d.size };     // a 3D model (threed.js): the chat links to it
            if (o.done && o.eval_count && o.eval_duration) job.stats = `${job.model} · ${(o.eval_count / (o.eval_duration / 1e9)).toFixed(1)} tok/s · ${o.eval_count} tokens`;
          } catch {}
          if (job.chars < MAX_CHARS) push(line);
        }
      }
      if (buf.trim()) push(buf);
    } catch (e) {
      if (e.name !== "AbortError") { job.error = e.message || String(e); push(JSON.stringify({ error: job.error })); }
      else job.cancelled = true;
    } finally {
      job.done = true; wake();
      if (job.uid === "guest") {
        if (!job.cancelled && !job.error && (job.content || job.image) && typeof onGuestDone === "function") {
          try { onGuestDone({ chatId: job.chatId, model: job.model, body, content: job.content, kind: job.kind, prompt: job.prompt, pcFile: job.pcFile }); } catch {}
        }
      } else {
        // Nobody has been looking for a minute (the app was closed or killed in the background): keep the answer in the chat on this PC.
        setTimeout(() => saveOrphan(job, note), 65e3).unref();
      }
    }
  })();
  return [200, { id }];
}

function saveOrphan(job, note) {
  if (job.saved || job.cancelled || job.error || !job.chatId || !(job.content || job.image)) return;
  if (Date.now() - job.polled < 60e3 && !job.taken) return;      // someone is still reading it
  if (job.taken) return;                                          // the device that asked got the whole answer
  try {
    const [st, r] = chatStore.handle("POST", "/chats/get", JSON.stringify({ id: job.chatId }), () => {}, job.uid);
    if (st !== 200) return;
    const chat = r.chat;
    chat.messages.push(job.kind === "image"
      ? { role: "assistant", content: "", genImage: job.image, ...(job.mime ? { genMime: job.mime } : {}), ...(job.video ? { video: true } : {}), ...(job.model3d ? { model3d: job.model3d } : {}), prompt: job.prompt, model: job.model, genAt: Date.now(), stats: job.model + " · made on the PC while you were away" }
      : { role: "assistant", content: job.content, model: job.model, stats: job.stats + " · finished on the PC while you were away" });
    chat.updated = Date.now();
    chatStore.handle("POST", "/chats/put", JSON.stringify({ chat, force: true }), () => {}, job.uid);
    job.saved = true;
    note && note("Chats: saved an answer that finished while the app was closed");
  } catch {}
}

// Returns the lines after `from`, waiting up to 20 s for new ones (so the device isn't asking every moment).
async function poll({ id, from }, uid) {
  const job = jobs.get(id);
  if (!job || (uid === "guest" ? job.uid !== "guest" : job.uid === "guest")) return [404, { error: "That request is gone (the PC restarted or it is too old)." }];
  job.polled = Date.now();
  from = Math.max(0, Number(from) || 0);
  if (job.lines.length <= from && !job.done) {
    await new Promise((res) => { const t = setTimeout(res, 20e3); job.waiters.push(() => { clearTimeout(t); res(); }); });
  }
  const lines = job.lines.slice(from, from + 400);
  const next = from + lines.length;
  const done = job.done && next >= job.lines.length;
  if (done) job.taken = true;
  return [200, { lines, next, done, error: done ? job.error : "" }];
}

function cancel({ id }, uid) {
  const job = jobs.get(id); if (!job || (uid === "guest" ? job.uid !== "guest" : job.uid === "guest")) return [200, { ok: true }];
  job.cancelled = true; job.ctrl.abort(); return [200, { ok: true }];
}
// The live way to read a job: lines flow as the model writes them, starting at line `from`. If the connection drops (a phone goes to sleep),
// the device simply attaches again from the last line it got. A line {"_ka":1} keeps proxies from closing a quiet connection, {"_end":true} says
// the answer is complete.
async function stream({ id, from }, write, signal, uid) {
  const job = jobs.get(id);
  if (!job || (uid === "guest" ? job.uid !== "guest" : job.uid === "guest")) return write(JSON.stringify({ error: "That request is gone (the PC restarted or it is too old)." }) + "\n");
  let i = Math.max(0, Number(from) || 0);
  for (;;) {
    if (signal && signal.aborted) return;
    job.polled = Date.now();
    if (i < job.lines.length) { write(job.lines.slice(i, i + 200).join("\n") + "\n"); i = Math.min(job.lines.length, i + 200); continue; }
    if (job.done) { job.taken = true; return write(JSON.stringify({ _end: true }) + "\n"); }
    await new Promise((res) => {
      const t = setTimeout(() => { res(); write(JSON.stringify({ _ka: 1 }) + "\n"); }, 15e3);
      const w = () => { clearTimeout(t); res(); };
      job.waiters.push(w);
      if (signal) signal.addEventListener("abort", w, { once: true });
    });
  }
}
// What is running now (the page shows "still working on the PC" after a reopen), for the account that asks
function list(uid, chatIds) {
  const mine = uid === "guest" ? new Set(Array.isArray(chatIds) ? chatIds.slice(0, 500).map(String) : []) : null;
  return [200, { jobs: [...jobs.values()].filter((j) => j.uid === (uid || "") && (!mine || (j.chatId && mine.has(j.chatId)))).map((j) => ({ id: j.id, chatId: j.chatId, model: j.model, kind: j.kind, prompt: j.prompt, done: j.done, taken: !!(j.taken || j.saved), failed: !!(j.error || j.cancelled), started: j.started, chars: j.content.length })) }];
}

async function handle(method, p, body, ctx) {
  let j = {}; try { j = JSON.parse(body || "{}"); } catch { return [400, { error: "Bad request" }]; }
  if (p === "/jobs/start") return start({ body: typeof j.body === "string" ? j.body : JSON.stringify(j.body || {}), chatId: j.chatId, upstream: ctx.upstream, note: ctx.note, uid: ctx.uid, space: ctx.space, onGuestDone: ctx.onGuestDone, path: j.path || "/api/chat" });
  if (p === "/jobs/poll") return poll(j, ctx.uid);
  if (p === "/jobs/cancel") return cancel(j, ctx.uid);
  if (p === "/jobs/list") return list(ctx.uid, j.chatIds);
  return [404, { error: "Unknown jobs request" }];
}
const active = () => [...jobs.values()].filter((j) => !j.done).length;
setInterval(() => { for (const [id, j] of jobs) if (j.done && Date.now() - j.started > KEEP_MS && Date.now() - j.polled > KEEP_MS) jobs.delete(id); }, 60e3).unref();

module.exports = { handle, active, stream };
