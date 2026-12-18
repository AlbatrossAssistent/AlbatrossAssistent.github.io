// Smoke test: opens the app in headless Chrome and fails when it doesn't start or a main part is broken.
// Runs before every push (git pre-push hook, see test/install-hook.js) and on GitHub before the website is published.
//   node test/smoke.js            (CHROME=path/to/chrome to choose the browser)
// What it checks: no script error while the app starts and while every page is opened; the basic building blocks work
// (answer rendering, maths and symbols, the code player's bundler, music, notes, the hub, the tool router's word lists).
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os");
const { spawn } = require("child_process");
if (process.platform === "win32") require("../tools/quiet")(15);     // the Windows app stays out of sight while this runs

const ROOT = path.join(__dirname, "..", "public");
const CHROME = process.env.CHROME || [
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium-browser", "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((p) => fs.existsSync(p));
if (!CHROME) { console.error("smoke: no Chrome found (set CHROME=...)"); process.exit(2); }

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".woff2": "font/woff2", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json" };
// Every page load gets a first script that records errors, so even an error while the app's own scripts load is caught.
const RECORDER = `<script>window.__errs=[];addEventListener("error",function(e){window.__errs.push((e.message||"error")+" @ "+String(e.filename||"").split("/").pop()+":"+e.lineno)});</script>`;

// The checks themselves are in public/selftest.js (the Windows app runs the same file after every update).
const RUNNER = `<!doctype html><meta charset="utf-8"><pre id="o">waiting</pre><iframe id="f" style="width:1280px;height:800px"></iframe><script src="/selftest.js"></script><script>
localStorage.setItem("burrow.settings", JSON.stringify({ theme: "dark", intro: false, serverVersion: 2, conn: { mode: "local", url: "http://127.0.0.1:1" } }));
localStorage.setItem("burrow.termsAccepted", JSON.stringify("2099-01-01"));
localStorage.setItem("burrow.testNoSignIn", JSON.stringify(true));
localStorage.setItem("burrow.seenVersion", JSON.stringify("9999-01-01.1"));
f.src = "/index.html";
f.onload = () => setTimeout(async () => {
  let R; try { R = await albatrossSelfTest(f.contentWindow); } catch (e) { R = { checks: [{ name: "self-check ran", ok: false, info: e.message }], errors: [] }; }
  o.textContent = JSON.stringify(R);
}, 2500);
</script>`;

const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (u === "/__smoke.html") { res.writeHead(200, { "Content-Type": TYPES[".html"] }); return res.end(RUNNER); }
  const f = path.join(ROOT, u === "/" ? "index.html" : u);
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, b) => {
    if (e) { res.writeHead(404); return res.end(); }
    if (u.endsWith(".html")) b = Buffer.from(String(b).replace(/<head[^>]*>/i, (m) => m + RECORDER));
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); res.end(b);
  });
});
server.listen(0, "127.0.0.1", () => {
  const port = server.address().port, prof = fs.mkdtempSync(path.join(os.tmpdir(), "albatross-smoke-"));
  const args = ["--headless=new", "--disable-gpu", "--no-sandbox", `--user-data-dir=${prof}`, "--window-size=1300,900", "--virtual-time-budget=300000", "--dump-dom", `http://127.0.0.1:${port}/__smoke.html`];
  const ch = spawn(CHROME, args, { stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = ""; ch.stdout.on("data", (d) => (out += d)); ch.stderr.on("data", (d) => (err = (err + d).slice(-3000)));   // Chrome's own messages, shown when it fails
  const kill = setTimeout(() => ch.kill(), 180000);
  ch.on("close", () => {
    clearTimeout(kill); server.close(); try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
    const m = /<pre id="o">([^<]*)<\/pre>/.exec(out);
    let r = null; try { r = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")); } catch {}
    if (!r) { console.error("smoke: the test page didn't finish (the app may not start at all)" + (err.trim() ? "\nChrome said:\n" + err.trim() : "")); process.exit(1); }
    let bad = 0;
    for (const c of r.checks) { if (!c.ok) bad++; console.log(`${c.ok ? "  ok  " : "  FAIL"} ${c.name}${c.ok || !c.info ? "" : " — " + c.info}`); }
    for (const e of r.errors) { bad++; console.log("  ERROR " + e); }
    console.log(bad ? `smoke: ${bad} problem(s)` : `smoke: all ${r.checks.length} checks passed, no script errors`);
    process.exit(bad ? 1 : 0);
  });
});
