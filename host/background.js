// Started by Windows at boot (set up with autostart-on.bat), before anyone signs in.
// Makes sure Ollama is running, then starts the Burrow host without a window.
// Output goes to host/background.log. The control center is at http://127.0.0.1:4747.

const fs = require("fs");
const path = require("path");
const util = require("util");
const { spawn } = require("child_process");

// Update host (hostupdate.js): a newer host downloaded by it runs instead of this one (this file is then only the way in)
{
  const next = !process.env.ALBATROSS_NO_REDIRECT && require("./hostupdate").pick(__dirname);
  delete process.env.ALBATROSS_NO_REDIRECT;
  if (next) { require(next); return; }
}

const LOG = path.join(process.env.ALBATROSS_DATA || __dirname, "background.log");
try { if (fs.statSync(LOG).size > 5e6) fs.renameSync(LOG, LOG + ".old"); } catch {}
const out = fs.createWriteStream(LOG, { flags: "a" });
const stamp = () => new Date().toLocaleString();
console.log = (...a) => out.write(`[${stamp()}] ${util.format(...a)}\n`);
process.on("uncaughtException", (e) => { console.log("Crashed:", e.stack || e); process.exit(1); });

const OLLAMA = (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");
const up = () => fetch(OLLAMA + "/api/version", { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Ollama runs from a copy of its program folder. Started from here it has admin rights, and then
// Ollama's own updater (which has none) can't replace the files in use: updates failed half-way and
// left Ollama without its engine. With a copy the updater never meets a locked file. The copy is
// refreshed at the next start after an update, and only from a complete install.
// In the Windows app (ALBATROSS_DATA is set: %LOCALAPPDATA%\Albatross\host) the copy lives next to that data folder, never inside the
// install folder: an app update replaces the install folder and used to delete the running Ollama's engine ("llama-server binary not found").
const RUNTIME = path.join(process.env.ALBATROSS_DATA ? path.dirname(process.env.ALBATROSS_DATA) : path.dirname(path.dirname(__dirname)), "ollama-runtime");
function runtimeCopy() {
  const src = path.join(process.env.LOCALAPPDATA || "", "Programs", "Ollama");
  const done = path.join(RUNTIME, "copied-from.txt"), exe = path.join(RUNTIME, "ollama.exe");
  try {
    const complete = fs.existsSync(path.join(src, "ollama.exe")) && fs.existsSync(path.join(src, "lib", "ollama", "llama-server.exe"));
    if (complete) {
      const st = fs.statSync(path.join(src, "ollama.exe")), stamp = `${st.size} ${st.mtimeMs}`;
      const have = fs.existsSync(done) ? fs.readFileSync(done, "utf8") : "";
      if (have !== stamp) {
        console.log("Copying Ollama to", RUNTIME, "(new version)");
        fs.rmSync(RUNTIME, { recursive: true, force: true });
        fs.cpSync(src, RUNTIME, { recursive: true, filter: (f) => !/unins000/i.test(path.basename(f)) });
        fs.writeFileSync(done, stamp);
      }
    } else console.log("Ollama's own install is incomplete (an update failed?), using the last good copy");
    return fs.existsSync(done) && fs.existsSync(exe) ? exe : null;
  } catch (e) {
    console.log("Couldn't copy Ollama:", e.message);
    return fs.existsSync(done) && fs.existsSync(exe) ? exe : null;
  }
}

let starting = false;
async function startOllama() {
  if (global.albatrossHold && global.albatrossHold.ollama) return;     // its models are being moved to another drive (storage.js)
  if (starting) return;
  starting = true;
  try {
    const exe = runtimeCopy() || [path.join(process.env.LOCALAPPDATA || "", "Programs", "Ollama", "ollama.exe")].find((f) => fs.existsSync(f)) || "ollama";
    console.log("Starting Ollama:", exe);
    const ollamaLog = fs.openSync(path.join(process.env.ALBATROSS_DATA || __dirname, "ollama-background.log"), "a");
    // One model in memory at a time, also for the website used directly on this PC.
    // The website talks to Ollama directly when used on this PC, so Ollama must accept its origin.
    // what was set by hand stays, except old Moonbase addresses that are gone (older setups saved them into OLLAMA_ORIGINS)
    const DEAD = new Set(["https://burrowgeneral.github.io", "https://burrow-uu7e.onrender.com"]);
    const origins = new Set((process.env.OLLAMA_ORIGINS || "").split(",").map((o) => o.trim()).filter((o) => o && !DEAD.has(o.replace(/\/+$/, ""))));
    // only addresses we own (see ORIGINS in panel.js): an old address someone else could claim must never be listed here
    for (const o of ["https://albatrossassistent.github.io", "https://burrow-72h3.onrender.com"]) origins.add(o);
    // Flash attention and an 8-bit memory of the conversation (the "KV cache"): the same answers, about half the memory for long
    // conversations. Without it qwen3:14b at 16k context needs 12.2 GB, doesn't fit the 12 GB card and drops from 60 to 16 tokens/s.
    const env = { ...process.env, OLLAMA_MAX_LOADED_MODELS: "1", OLLAMA_FLASH_ATTENTION: "1", OLLAMA_KV_CACHE_TYPE: "q8_0", OLLAMA_ORIGINS: [...origins].join(",") };
    // Models live in <Burrow folder>\Ollama\models. If OLLAMA_MODELS points at a folder that is gone (the folder was moved to another drive), use that one.
    const modelsHere = path.join(path.dirname(path.dirname(__dirname)), "Ollama", "models");
    if ((!env.OLLAMA_MODELS || !fs.existsSync(env.OLLAMA_MODELS)) && fs.existsSync(modelsHere)) env.OLLAMA_MODELS = modelsHere;
    // NOT detached: a detached process has no console at all, and then every program Ollama starts (llama-server.exe for each model it
    // loads, its GPU probes) opens a console window of its own, which flashes on screen (a Windows Terminal window by default).
    // With windowsHide and no "detached", Ollama gets one hidden console that all those programs share.
    const child = spawn(exe, ["serve"], { env, stdio: ["ignore", ollamaLog, ollamaLog], windowsHide: true });
    child.on("error", (e) => console.log("Couldn't start Ollama:", e.message));
    child.unref();
    for (let i = 0; i < 60 && !(await up()); i++) await wait(1000);
    console.log((await up()) ? "Ollama is running" : "Ollama didn't start, the host will keep checking");
  } finally { starting = false; }
}

(async () => {
  console.log("Burrow background start");
  if (!(await up())) { console.log("Starting Ollama"); await startOllama(); }
  else console.log("Ollama was already running");

  global.albatrossStartOllama = () => { if (!starting) startOllama(); };
  process.argv.push("--no-panel", "--background");
  require("./host.js");
  // Ollama can stop while the host keeps running (an app update ended it, it crashed, someone quit it in the tray): without it
  // no answer works ("Ollama isn't answering"). Down for three checks in a row (about 45 seconds): started again.
  let down = 0;
  setInterval(async () => {
    if (await up()) { down = 0; return; }
    if (++down >= 3 && !starting) { down = 0; console.log("Ollama stopped: starting it again"); await startOllama(); }
  }, 15000).unref();
})();
