// Local control center for the Burrow host: a small web page on 127.0.0.1 that shows
// the code, Ollama status and live activity. Only reachable from this PC.

const http = require("http");
const fs = require("fs");
const path = require("path");

const HTML = path.join(__dirname, "control.html");
const APP_DIR = path.resolve(__dirname, "..", "public");
const APP_TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".mp3": "audio/mpeg", ".wav": "audio/wav" };

// The panel's port doubles as a lock: if it's taken, another Burrow host is already running (onBusy).
// Websites allowed to use the local doorway (/ollama/..., /pc/..., /jarvis/...): the Moonbase website, its server, and this PC.
// Only addresses we own: a page on any address listed here can do on this PC what the website can, so an old address whose
// account or service is gone (burrowgeneral.github.io, burrow-uu7e.onrender.com) must never be listed: someone could claim it.
const ORIGINS = /^https:\/\/(albatrossassistent\.github\.io|burrow-72h3\.onrender\.com)$|^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
// a part of the address, decoded; a broken %-code gives null instead of an error (which would stop the whole host)
const decode = (s) => { try { return decodeURIComponent(s); } catch { return null; } };

function startPanel({ port, direct, getState, glucose, actions, files, guestFile, load, proxy, jarvis, code, chats, jobs, jobsStream, agent, modelUpload, browser, browserStream, deskStream, monitor, onListening, onBusy }) {
  const clients = new Set();
  const signins = new Map();          // one-time code → { at, cred }   (see /signin below)
  function signin(req, res, host) {
    const [p, q = ""] = req.url.split("?");
    const s = new URLSearchParams(q).get("s") || "";
    const json = (status, obj) => { res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(obj ? JSON.stringify(obj) : ""); };
    const sameSite = () => { const o = req.headers.origin || ""; return /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(o) && Number(o.split(":")[2]) === port; };
    for (const [k, v] of signins) if (Date.now() - v.at > 15 * 60e3) signins.delete(k);
    if (req.method === "GET" && p === "/signin") {
      if (host !== "localhost") { res.writeHead(302, { Location: `http://localhost:${port}/signin?${q}` }); return res.end(); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "strict-origin-when-cross-origin" });   // Firebase's helper frame checks who embeds it by the referrer (only the origin goes out, never ?s=)
      return fs.createReadStream(path.join(__dirname, "signin.html")).pipe(res);
    }
    if (req.method === "GET" && p === "/signin/take") {            // the app, every second or two: 204 = not yet
      const e = signins.get(s);
      if (!e) return json(410);
      if (!e.cred) return json(204);
      signins.delete(s); return json(200, e.cred);
    }
    if (req.method !== "POST" || !sameSite()) return json(403);
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 64e3) req.destroy(); });
    req.on("end", () => {
      let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
      if (!/^[0-9a-f]{32,64}$/.test(j.state || "")) return json(400);
      if (p === "/signin/start") { signins.set(j.state, { at: Date.now(), cred: null }); return json(204); }
      if (p === "/signin/done") {
        const e = signins.get(j.state);
        if (!e || e.cred) return json(410);
        if (typeof j.idToken !== "string" || !j.idToken) return json(400);
        e.cred = { idToken: j.idToken, accessToken: typeof j.accessToken === "string" ? j.accessToken : null }; return json(204);
      }
      json(404);
    });
  }

  // Nothing a request sends may stop the host: any web page can make the browser ask this address (an <img> is enough), so an
  // error inside a route answers 400/500 and everything else goes on.
  const server = http.createServer((req, res) => {
    try { route(req, res); }
    catch (e) { console.log("Control center: a request failed:", String(req.url).slice(0, 120), e.message); try { if (!res.headersSent) { res.writeHead(400); res.end(); } else res.end(); } catch {} }
  });
  server.on("clientError", (err, socket) => { try { socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"); } catch {} });
  function route(req, res) {
    // Block other hostnames (DNS rebinding) so only pages on this PC can talk to the panel.
    const host = (req.headers.host || "").replace(/:\d+$/, "");
    if (host !== "127.0.0.1" && host !== "localhost") { res.writeHead(403); return res.end(); }

    // a direct connection's requests, from the Windows app (desktop/direct.js); web pages always send an Origin, programs don't
    if (direct && req.method === "POST" && req.url === "/direct/e2e" && !req.headers.origin) return direct(req, res);
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return fs.createReadStream(HTML).pipe(res);
    }
    // The sound banks the Music tool plays with (host/soundfont.js), downloaded on request and served from this PC
    if (req.method === "GET" && /^\/soundfont\/[a-z0-9_-]+(\?.*)?$/.test(req.url)) return require("./soundfont").serve(req, res, req.url.split("?")[0].slice(11));
    // What is slowing Albatross down or stopping it (host/health.js): the desktop app asks, and shows a card when something stays wrong
    if (req.method === "GET" && req.url === "/health") { require("./health").handle("GET", "/health", "", null, {}).then(([code, j]) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(j)); }); return; }
    // The newest glucose reading from the phone (host/shortcuts.js), for the Windows app's glucose dot. Only from this PC.
    if (req.method === "GET" && req.url === "/glucose") { res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }); return res.end(JSON.stringify((glucose && glucose()) || null)); }
    // The songs the song model made (host/comfy.js), played in the app
    if (req.method === "GET" && /^\/song\/[0-9a-z.-]+$/.test(req.url)) return require("./comfy").serveSong(req, res, req.url.slice(6));
    // The Albatross app itself, from this PC (..\public): the Chrome sidebar loads it from here, because a page from this PC may
    // talk to Ollama and the host on 127.0.0.1 without Chrome's "local network access" permission (which a sidebar can't ask for).
    if (req.method === "GET" && /^\/app(\/|\?|$)/.test(req.url)) {
      if (/^\/app(\?|$)/.test(req.url)) { res.writeHead(302, { Location: "/app/" + (req.url.split("?")[1] ? "?" + req.url.split("?")[1] : "") }); return res.end(); }
      let rel = ""; try { rel = decodeURIComponent(req.url.split("?")[0].slice(5)); } catch {}
      const file = path.resolve(APP_DIR, rel || "index.html");
      if (!file.startsWith(APP_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
      const type = APP_TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
      res.writeHead(200, { "Content-Type": type, "Cache-Control": /\.(html|webmanifest)$|sw\.js$/.test(file) ? "no-cache" : "max-age=300" });
      return fs.createReadStream(file).pipe(res);
    }
    // Google sign-in for the Windows app and the Chrome sidebar: Google refuses sign-in inside app windows and side panels, so the
    // app registers a one-time code here (/signin/start), opens /signin?s=… in the normal browser (signin.html), that page posts
    // Google's token back (/signin/done) and the app picks it up once (/signin/take). The app opens the 127.0.0.1 address (the
    // Windows app sends that to the normal browser); the page itself runs on localhost, which Firebase allows to sign in.
    if (/^\/signin(\/|\?|$)/.test(req.url)) return signin(req, res, host);
    // The Monitor's full-screen window on this PC (see monitor.js)
    if (monitor && /^\/monitor(\/|\?|$)/.test(req.url) && monitor.serve(req, res)) return;
    if (req.method === "GET" && req.url === "/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
      res.write(`data: ${JSON.stringify(getState())}\n\n`);
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    // The website on this PC talks to Ollama through here, so it also gets ComfyUI image models,
    // one-model-at-a-time and the loading percentage, just like devices that connect with the code.
    // Jarvis, for the website on this PC (devices with the code reach it end-to-end encrypted instead).
    // /pc/3d/list and /pc/3d/file too: the 3D models (threed.js), for Open in 3D and the 3D view in chats; /pc/vault/*: the Vault (vault.js)
    const jx = req.url.match(/^(\/(?:jarvis|pc)\/(?:[a-z]+|3d\/(?:list|file)|vault\/[a-z]+)(?:\?[\w=&.%-]*)?)$/);
    if (jx && jarvis) {
      const origin = req.headers.origin || "";
      if (origin && !ORIGINS.test(origin)) { res.writeHead(403); return res.end(); }
      const cors = origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
      if (req.method === "OPTIONS") {
        res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600" });
        return res.end();
      }
      let body = "";
      // the Monitor takes pictures and videos from the device in pieces of a few MB
      const max = jx[1] === "/pc/monitor" || jx[1] === "/pc/dropchunk" || jx[1] === "/pc/vault/put" || jx[1] === "/pc/vault/setindex" ? 12e6 : 1e5;
      req.on("data", (c) => { body += c; if (body.length > max) req.destroy(); });
      req.on("end", async () => {
        // remote desktop's pictures: a stream, not one answer
        if (jx[1] === "/pc/deskstream" && deskStream) {
          const ac = new AbortController(); res.on("close", () => ac.abort());
          res.writeHead(200, { ...cors, "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" });
          try { await deskStream(body, (t) => res.write(t), ac.signal, () => res.writableLength > 1.5e6); } catch (e) { try { res.write(JSON.stringify({ error: e.message }) + "\n"); } catch {} }
          return res.end();
        }
        let status = 500, out = {};
        try { [status, out] = await jarvis(req.method, jx[1], body); } catch (e) { status = e.status || 500; out = { error: e.message }; }
        res.writeHead(status, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify(out));
      });
      return;
    }
    // The Code tool (see code.js): projects written by the website's AI on this PC. Bigger bodies than Jarvis, so its own route.
    const cx = req.url.match(/^(\/code\/(?:write|read|projects))$/);
    if (cx && code) {
      const origin = req.headers.origin || "";
      if (origin && !ORIGINS.test(origin)) { res.writeHead(403); return res.end(); }
      const cors = origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
      if (req.method === "OPTIONS") {
        res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600" });
        return res.end();
      }
      let body = "";
      req.on("data", (c) => { body += c; if (body.length > 8e6) req.destroy(); });
      req.on("end", () => {
        let status = 500, out = {};
        try { [status, out] = code(req.method, cx[1], body); } catch (e) { out = { error: e.message }; }
        res.writeHead(status, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify(out));
      });
      return;
    }
    // Chats saved on this PC (see chats.js), for the website on this PC.
    const hx = req.url.match(/^(\/chats\/(?:list|get|put|delete))$/);
    if (hx && chats) {
      const origin = req.headers.origin || "";
      if (origin && !ORIGINS.test(origin)) { res.writeHead(403); return res.end(); }
      const cors = origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
      if (req.method === "OPTIONS") {
        res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600" });
        return res.end();
      }
      let body = "";
      req.on("data", (c) => { body += c; if (body.length > 64e6) req.destroy(); });
      req.on("end", async () => {
        let status = 500, out = {};
        try { [status, out] = await chats(req.method, hx[1], body); } catch (e) { status = e.status || 500; out = { error: e.message }; }
        res.writeHead(status, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify(out));
      });
      return;
    }
    // The browser on this PC (see browser.js), for the website on this PC.
    const bx = req.url.match(/^(\/browser\/(?:start|viewport|state|input|nav|tab|dialog|stop|stream|open|read|act|private|clearhistory|ext|search|console|website-logs))$/);
    if (bx && browser) {
      if ((bx[1] === "/browser/console" || bx[1] === "/browser/website-logs") &&
          (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(req.headers.host || "") || !["POST", "OPTIONS"].includes(req.method))) {
        res.writeHead(403); return res.end();
      }
      const origin = req.headers.origin || "";
      if (origin && !ORIGINS.test(origin)) { res.writeHead(403); return res.end(); }
      const cors = origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
      if (req.method === "OPTIONS") {
        res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600" });
        return res.end();
      }
      let body = "";
      req.on("data", (c) => { body += c; if (body.length > 1e6) req.destroy(); });
      req.on("end", async () => {
        if (bx[1] === "/browser/stream" && browserStream) {
          const ac = new AbortController(); res.on("close", () => ac.abort());
          res.writeHead(200, { ...cors, "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" });
          try { await browserStream(body, (t) => res.write(t), ac.signal, () => res.writableLength > 1.5e6); } catch (e) { try { res.write(JSON.stringify({ error: e.message }) + "\n"); } catch {} }
          return res.end();
        }
        let status = 500, out = {};
        try { [status, out] = await browser(req.method, bx[1], body); } catch (e) { out = { error: e.message }; }
        res.writeHead(status, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify(out));
      });
      return;
    }
    // A model file dropped into Settings → Models on this PC: its bytes in one request, straight to disk (modelsetup.js).
    // The job it belongs to was made first with /agent/models/start, which checked the name and the free space.
    if (modelUpload && /^\/models\/upload\?id=[0-9a-f]{16}$/.test(req.url)) {
      const origin = req.headers.origin || "";
      if (origin && !ORIGINS.test(origin)) { res.writeHead(403); return res.end(); }
      const cors = origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
      if (req.method === "OPTIONS") {
        res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600" });
        return res.end();
      }
      if (req.method !== "POST") { res.writeHead(405); return res.end(); }
      return modelUpload(req, res, cors);
    }
    // PC files and the Agent's tools (see agent.js and mail.js), for the website on this PC.
    const ax = req.url.match(/^(\/(?:pcfiles|agent)\/[a-z]+(?:\/[a-z]+)?)$/);
    if (ax && agent) {
      const origin = req.headers.origin || "";
      if (origin && !ORIGINS.test(origin)) { res.writeHead(403); return res.end(); }
      const cors = origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
      if (req.method === "OPTIONS") {
        res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600" });
        return res.end();
      }
      let body = "";
      req.on("data", (c) => { body += c; if (body.length > 12e6) req.destroy(); });
      req.on("end", async () => {
        let status = 500, out = {};
        try { [status, out] = await agent(req.method, ax[1], body); } catch (e) { out = { error: e.message }; }
        res.writeHead(status, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify(out));
      });
      return;
    }
    // Chat requests that keep running on this PC (see jobs.js), for the website on this PC.
    const kx = req.url.match(/^(\/jobs\/(?:start|poll|cancel|list|stream))$/);
    if (kx && jobs) {
      const origin = req.headers.origin || "";
      if (origin && !ORIGINS.test(origin)) { res.writeHead(403); return res.end(); }
      const cors = origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
      if (req.method === "OPTIONS") {
        res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600" });
        return res.end();
      }
      let body = "";
      req.on("data", (c) => { body += c; if (body.length > 64e6) req.destroy(); });
      req.on("end", async () => {
        if (kx[1] === "/jobs/stream" && jobsStream) {
          const ac = new AbortController(); res.on("close", () => ac.abort());
          res.writeHead(200, { ...cors, "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" });
          try { await jobsStream(body, (t) => res.write(t), ac.signal); } catch {}
          return res.end();
        }
        let status = 500, out = {};
        try { [status, out] = await jobs(req.method, kx[1], body); } catch (e) { status = e.status || 500; out = { error: e.message }; }
        res.writeHead(status, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify(out));
      });
      return;
    }
    const px = req.url.match(/^\/ollama(\/api\/[a-z]+)$/);
    if (px && proxy) {
      const origin = req.headers.origin || "";
      if (origin && !ORIGINS.test(origin)) { res.writeHead(403); return res.end(); }
      const cors = origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
      if (req.method === "OPTIONS") {
        res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600" });
        return res.end();
      }
      let body = "";
      req.on("data", (c) => { body += c; if (body.length > 80e6) req.destroy(); });
      req.on("end", async () => {
        const ac = new AbortController();
        res.on("close", () => { if (!res.writableEnded) ac.abort(); });
        try {
          const r = await proxy(req.method, px[1], req.method === "POST" ? body : undefined, ac.signal);
          res.writeHead(r.status, { ...cors, "Content-Type": r.headers.get("content-type") || "application/json", "Cache-Control": "no-store" });
          if (!r.body) return res.end();
          const reader = r.body.getReader();
          for (;;) { const { value, done } = await reader.read(); if (done) break; res.write(Buffer.from(value)); }
          res.end();
        } catch (e) {
          if (!res.headersSent) { res.writeHead(502, { ...cors, "Content-Type": "application/json" }); res.end(JSON.stringify({ error: e.message })); }
          else res.end();
        }
      });
      return;
    }
    // Loading progress for the website on this PC (only a model name and a percentage, so any page may read it).
    const lp = req.method === "GET" && req.url.match(/^\/load(?:\?model=([^&]*))?$/);
    if (lp && load) {
      res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
      return res.end(JSON.stringify(load(lp[1] ? decode(lp[1]) || "" : "")));
    }
    // Files: download one that arrived from a device, or add one for devices to download (see files.js).
    const gf = req.method === "GET" && req.url.match(/^\/guest-file\?recap=([^&]+)&file=([^&]+)$/);
    if (gf && guestFile) {
      const a = decode(gf[1]), b = decode(gf[2]);
      const f = a != null && b != null ? guestFile(a, b) : null;
      if (!f || !f.path || !fs.existsSync(f.path)) { res.writeHead(404); return res.end(); }
      const ext = path.extname(f.path).toLowerCase();
      const ct = ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : ext === ".webp" ? "image/webp" : "application/octet-stream";
      const disp = f.kind === "image" ? "inline" : `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(f.path))}`;
      res.writeHead(200, { "Content-Type": ct, "Content-Disposition": disp, "Cache-Control": "no-store" });
      return fs.createReadStream(f.path).pipe(res);
    }
    const dl = req.method === "GET" && req.url.match(/^\/received\/(.+)$/);
    if (dl && files) {
      const name = decode(dl[1]), f = name != null ? files.receivedPath(name) : null;
      if (!f) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(f))}` });
      return fs.createReadStream(f).pipe(res);
    }
    const up = req.method === "POST" && req.url.match(/^\/upload\?name=(.+)$/);
    if (up && files && req.headers["x-burrow"] === "1") {
      const name = decode(up[1]);
      if (name == null) { res.writeHead(400); return res.end(); }
      files.saveToOutbox(name, req)
        .then((r) => { push(); res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(r)); })
        .catch((e) => { res.writeHead(400, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: e.message })); });
      return;
    }
    // Actions need a custom header, which other websites can't send without a CORS preflight we never allow.
    const m = req.method === "POST" && req.url.match(/^\/action\/([a-z-]+)$/);
    if (m && actions[m[1]] && req.headers["x-burrow"] === "1") {
      let raw = "";
      req.on("data", (c) => { raw += c; if (raw.length > 10000) req.destroy(); });
      req.on("end", () => Promise.resolve()
        .then(() => { let b = {}; try { b = JSON.parse(raw || "{}"); } catch {} return actions[m[1]](b); })
        .then((r) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(r || { ok: true })); })
        .catch((e) => { res.writeHead(500, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: e.message })); }));
      return;
    }
    res.writeHead(404); res.end();
  }

  let timer = 0;
  const push = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = 0;
      const data = `data: ${JSON.stringify(getState())}\n\n`;
      for (const c of clients) c.write(data);
    }, 100);
  };
  setInterval(() => { for (const c of clients) c.write(": ping\n\n"); }, 20000).unref();

  server.on("error", (e) => {
    if (e.code === "EADDRINUSE") return onBusy(`http://127.0.0.1:${port}/`);
    console.log("  Control center couldn't start:", e.message);
  });
  server.on("listening", () => onListening(`http://127.0.0.1:${port}/`));
  server.listen(port, "127.0.0.1");

  return { push, close: () => server.close(), relisten: () => server.listen(port, "127.0.0.1") };
}

module.exports = { startPanel };
