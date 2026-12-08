// Your own voice: Chatterbox Multilingual (Resemble AI, MIT) reads answers aloud in the voice of a short recording, in 23 languages
// including German. Best on an NVIDIA graphics card; it works on the processor too, but slowly.
// One click in Settings → Tools → Add-ons installs it into its own folder (<LocalAppData>\Albatross\voiceclone): uv (Astral's Python
// installer, which brings its own Python 3.11), PyTorch, Chatterbox and its model (about 7 GB together). Voices are WAV recordings in
// voiceclone\voices, added from the website (record or upload, 5–60 seconds). host/voice.js uses the chosen voice for every reply
// read aloud, and falls back to Kokoro or Piper when it is off, can't speak the language, or fails.
// Everything it says carries Resemble AI's inaudible watermark (Perth), so it can be recognised as made by an AI.
//   /agent/clone/status  /get  /remove  /addvoice {name, wav, consent}  /delvoice {id}  /sample {id}  /use {voice, on, exaggeration, cfg}
//   /agent/clone/try {voice, text, lang}
const fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto");
const { spawn, execFile } = require("child_process");
// Windows' own tar (it unpacks .zip); another tar earlier on PATH (Git's) can't handle C: paths
const TAR = (() => { const t = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"); return fs.existsSync(t) ? t : "tar"; })();

const DIR = process.env.ALB_CLONE_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Albatross", "voiceclone");
const VPY = path.join(DIR, "venv", process.platform === "win32" ? "Scripts\\python.exe" : "bin/python");
const VOICES = path.join(DIR, "voices"), CFG = path.join(DIR, "config.json"), HF = path.join(DIR, "hf");
const LANGS = ["ar", "da", "de", "el", "en", "es", "fi", "fr", "he", "hi", "it", "ja", "ko", "ms", "nl", "no", "pl", "pt", "ru", "sv", "sw", "tr", "zh"];
const SIZE = 7e9, MODEL_BYTES = 3.2e9;
const UV_ZIP = "https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-pc-windows-msvc.zip";
// Chatterbox 0.1.7 asks for exact versions that are too old for new graphics cards; these work with it and with PyTorch 2.8
// setuptools<81: the watermarker (resemble-perth) still imports pkg_resources, which setuptools 81 removed
const DEPS = ["numpy<2", "setuptools<81", "librosa==0.11.0", "s3tokenizer", "transformers==5.2.0", "diffusers==0.29.0", "resemble-perth", "conformer==0.3.2",
  "safetensors", "spacy-pkuseg", "pykakasi==2.3.0", "pyloudnorm", "omegaconf", "huggingface_hub", "soundfile"];

const installed = () => fs.existsSync(VPY) && fs.existsSync(path.join(DIR, "ready"));
const config = () => { const d = { on: true, voice: "", exaggeration: 0.5, cfg: 0.5 }; try { return { ...d, ...JSON.parse(fs.readFileSync(CFG, "utf8")) }; } catch { return d; } };
const saveConfig = (c) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(CFG, JSON.stringify(c)); };
const voiceList = () => { try { return JSON.parse(fs.readFileSync(path.join(VOICES, "voices.json"), "utf8")).filter((v) => fs.existsSync(path.join(VOICES, v.id + ".wav"))); } catch { return []; } };
const saveVoices = (l) => { fs.mkdirSync(VOICES, { recursive: true }); fs.writeFileSync(path.join(VOICES, "voices.json"), JSON.stringify(l, null, 1)); };
const inst = { running: false, step: "", got: 0, total: 0, error: "" };
let gpu = null;

const run = (cmd, args, env) => new Promise((ok, fail) => execFile(cmd, args, { windowsHide: true, maxBuffer: 64e6, timeout: 60 * 60e3, env: { ...process.env, ...env } },
  (e, out, err) => e ? fail(new Error((String(err || "").trim().split(/\r?\n/).filter((l) => !/^\s*(warning|hint)/i.test(l)).pop() || e.message).slice(0, 300))) : ok(String(out))));
const hasNvidia = () => gpu !== null ? Promise.resolve(gpu) : new Promise((ok) => execFile("nvidia-smi", ["-L"], { windowsHide: true, timeout: 5000 }, (e, out) => ok(gpu = !e && /GPU \d/.test(String(out)))));
const uvEnv = () => ({ UV_CACHE_DIR: path.join(DIR, "cache"), UV_PYTHON_INSTALL_DIR: path.join(DIR, "python"), UV_LINK_MODE: "copy", HF_HOME: HF, HF_HUB_DISABLE_TELEMETRY: "1" });
const dirSize = (d) => { let n = 0; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); n += e.isDirectory() ? dirSize(p) : (e.isFile() ? fs.statSync(p).size : 0); } } catch {} return n; };

// uv: the one on this PC, else its own copy (a 20 MB download from Astral's GitHub releases)
async function findUv() {
  const own = path.join(DIR, "uv", "uv.exe");
  for (const c of [process.env.ALBATROSS_UV, path.join(os.homedir(), ".local", "bin", "uv.exe"), own].filter(Boolean)) if (fs.existsSync(c)) return c;
  try { await run("uv", ["--version"]); return "uv"; } catch {}
  inst.step = "Downloading the Python installer (uv)…";
  fs.mkdirSync(path.join(DIR, "uv"), { recursive: true });
  const zip = path.join(DIR, "uv", "uv.zip");
  await new Promise((ok, fail) => require("./comfy")._test.fetchResumable(UV_ZIP, zip, 5e6, {}, (e) => e ? fail(e) : ok()));
  await run(TAR, ["-xf", zip, "-C", path.join(DIR, "uv")]);
  fs.rmSync(zip, { force: true });
  if (!fs.existsSync(own)) throw new Error("Couldn't unpack uv");
  return own;
}

async function install(note) {
  if (inst.running || installed()) return;
  Object.assign(inst, { running: true, step: "Starting…", got: 0, total: 0, error: "" });
  try {
    fs.mkdirSync(DIR, { recursive: true });
    try { const s = fs.statfsSync(DIR); if (s.bavail * s.bsize < 10e9) throw new Error("Not enough free disk space (it needs about 10 GB while installing, 7 GB after)"); } catch (e) { if (/disk space/.test(e.message)) throw e; }
    const uv = await findUv(), env = uvEnv();
    inst.step = "Making its own Python folder (Python 3.11)…";
    if (!fs.existsSync(VPY)) await run(uv, ["venv", "--python", "3.11", "--seed", path.join(DIR, "venv")], env);
    const cuda = await hasNvidia();
    inst.step = cuda ? "Installing PyTorch for your NVIDIA card (about 3 GB, a few minutes)…" : "Installing PyTorch for the processor (no NVIDIA card found)…";
    await run(uv, ["pip", "install", "--python", VPY, "torch==2.8.0", "torchaudio==2.8.0", "--index-url", "https://download.pytorch.org/whl/" + (cuda ? "cu128" : "cpu")], env);
    inst.step = "Installing Chatterbox…";
    await run(uv, ["pip", "install", "--python", VPY, "chatterbox-tts==0.1.7", "--no-deps"], env);
    await run(uv, ["pip", "install", "--python", VPY, ...DEPS], env);
    inst.step = "Downloading the voice model (about 3 GB)…"; inst.total = MODEL_BYTES; inst.got = dirSize(HF);
    const tick = setInterval(() => { inst.got = Math.min(MODEL_BYTES, dirSize(HF)); }, 1500);
    try { await run(VPY, [path.join(__dirname, "clone.py"), "--download"], { ...env, PYTHONIOENCODING: "utf-8" }); } finally { clearInterval(tick); }
    inst.step = "Cleaning up…"; inst.total = 0;
    try { fs.rmSync(path.join(DIR, "cache"), { recursive: true, force: true }); } catch {}
    fs.writeFileSync(path.join(DIR, "ready"), new Date().toISOString());
    note && note("Voice: installed your-own-voice (Chatterbox)" + (cuda ? "" : " on the processor (slow)"));
  } catch (e) { inst.error = e.message; try { fs.rmSync(path.join(DIR, "ready"), { force: true }); } catch {} }
  finally { inst.running = false; inst.step = ""; }
}

// ---------- the helper process (keeps the model loaded for a quarter hour after the last reply) ----------
let proc = null, buf = "", idle = null, answered = false;   // answered: the model is loaded (it has replied once)
const waiting = new Map();
function stop() { if (proc) { try { proc.kill(); } catch {} } proc = null; answered = false; for (const [, w] of waiting) w.reject(new Error("Your-own-voice stopped")); waiting.clear(); }
function start() {
  if (proc) return;
  const p = spawn(VPY, ["-u", path.join(__dirname, "clone.py")], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...uvEnv(), PYTHONIOENCODING: "utf-8", HF_HUB_OFFLINE: "1" } });
  proc = p; buf = "";
  p.stdout.on("data", (d) => {
    buf += d.toString("utf8"); let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      let j; try { j = JSON.parse(line); } catch { continue; }
      if (proc === p) answered = true;
      const w = waiting.get(j.id); if (!w) continue;
      waiting.delete(j.id); clearTimeout(w.timer); j.error ? w.reject(new Error(j.error)) : w.resolve(j);
    }
  });
  p.stderr.on("data", () => {});
  p.on("error", () => { if (proc === p) stop(); });
  p.on("exit", () => { if (proc === p) stop(); });
}
function ask(req, ms) {
  start();
  clearTimeout(idle); idle = setTimeout(stop, 15 * 60e3); idle.unref?.();
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error("Your-own-voice took too long")); }, ms);
    waiting.set(id, { resolve, reject, timer });
    proc.stdin.write(JSON.stringify({ ...req, id }) + "\n");
  });
}
const speaks = (lang) => LANGS.includes({ nb: "no", nn: "no" }[String(lang || "en").split("-")[0].toLowerCase()] || String(lang || "en").split("-")[0].toLowerCase());
// {wav} in the chosen voice, or null when it isn't installed, is off, has no voice, or doesn't speak the language (the others take over)
async function speak(text, lang = "en", voice, ms = 100e3) {   // 100 s: the website waits 120 s per piece, so Kokoro or Piper can still answer
  if (!installed() || !speaks(lang)) return null;
  const c = config(), id = voice || (c.on ? c.voice : "");
  if (!id || !voiceList().some((v) => v.id === id)) return null;
  const r = await ask({ op: "tts", text: String(text).slice(0, 4000), lang, voice: path.join(VOICES, id + ".wav"), exaggeration: c.exaggeration, cfg: c.cfg }, ms);
  return r.none ? null : r;
}

// a recording from the website: a 16-bit PCM WAV, 5 to 60 seconds
function wavInfo(b) {
  if (b.length < 44 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") throw new Error("That isn't a WAV recording");
  let o = 12, fmt = null;
  while (o + 8 <= b.length) {
    const id = b.toString("ascii", o, o + 4), n = b.readUInt32LE(o + 4);
    if (id === "fmt ") fmt = { ch: b.readUInt16LE(o + 10), rate: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) };
    if (id === "data") { if (!fmt) break; return { ...fmt, seconds: Math.min(n, b.length - o - 8) / (fmt.rate * fmt.ch * fmt.bits / 8) }; }
    o += 8 + n + (n & 1);
  }
  throw new Error("That WAV recording is damaged");
}

async function handle(method, p, body, note) {
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  try {
    if (p === "/agent/clone/status") {
      const c = config();
      return [200, { installed: installed(), loaded: !!proc && answered, on: c.on, voice: c.voice, exaggeration: c.exaggeration, cfg: c.cfg, voices: voiceList().map(({ id, name, seconds, added, transcript, lang }) => ({ id, name, seconds, added, transcript: transcript || "", lang: lang || "" })),
        langs: LANGS, sizeBytes: SIZE, gpu: await hasNvidia(), install: { ...inst } }];
    }
    if (p === "/agent/clone/get") { install(note); return [200, { started: true }]; }
    if (p === "/agent/clone/addvoice") {
      if (j.consent !== true) throw new Error("Only add a voice that is yours, or one whose owner agreed");
      const name = String(j.name || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40);
      if (!name) throw new Error("Give the voice a name");
      if (typeof j.wav !== "string" || j.wav.length > 12e6) throw new Error("The recording is too big (at most a minute)");
      const b = Buffer.from(j.wav, "base64"), w = wavInfo(b);
      if (w.bits !== 16) throw new Error("The recording needs 16-bit sound");
      if (w.seconds < 5) throw new Error("The recording is too short: speak for at least 5 seconds (10–20 is best)");
      if (w.seconds > 61) throw new Error("The recording is too long: a minute at most (10–20 seconds is best)");
      const list = voiceList(); if (list.length >= 30) throw new Error("There are 30 voices already: remove one first");
      const id = "v" + crypto.randomBytes(6).toString("hex");
      fs.mkdirSync(VOICES, { recursive: true }); fs.writeFileSync(path.join(VOICES, id + ".wav"), b);
      // the exact words that were read (the guided recording screen) and their language, kept with the voice
      const transcript = typeof j.transcript === "string" ? j.transcript.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 2000) : "";
      const lang = typeof j.lang === "string" && /^[a-z]{2}$/.test(j.lang) ? j.lang : "";
      list.push({ id, name, seconds: Math.round(w.seconds * 10) / 10, added: new Date().toISOString(), ...(transcript ? { transcript, lang } : {}) }); saveVoices(list);
      const c = config(); if (!c.voice) { c.voice = id; saveConfig(c); }
      note && note(`Voice: added the voice "${name}"`);
      return [200, { id }];
    }
    if (p === "/agent/clone/delvoice") {
      const id = String(j.id || ""); if (!/^v[0-9a-f]{12}$/.test(id)) throw new Error("Unknown voice");
      saveVoices(voiceList().filter((v) => v.id !== id)); fs.rmSync(path.join(VOICES, id + ".wav"), { force: true });
      const c = config(); if (c.voice === id) { c.voice = (voiceList()[0] || {}).id || ""; saveConfig(c); }
      return [200, { removed: true }];
    }
    if (p === "/agent/clone/sample") {
      const id = String(j.id || ""); if (!/^v[0-9a-f]{12}$/.test(id) || !fs.existsSync(path.join(VOICES, id + ".wav"))) throw new Error("Unknown voice");
      return [200, { wav: fs.readFileSync(path.join(VOICES, id + ".wav")).toString("base64") }];
    }
    if (p === "/agent/clone/use") {
      const c = config();
      if (typeof j.voice === "string" && (j.voice === "" || voiceList().some((v) => v.id === j.voice))) c.voice = j.voice;
      if (typeof j.on === "boolean") c.on = j.on;
      if (typeof j.exaggeration === "number") c.exaggeration = Math.min(1.5, Math.max(0.25, j.exaggeration));
      if (typeof j.cfg === "number") c.cfg = Math.min(1, Math.max(0, j.cfg));
      saveConfig(c); return [200, { voice: c.voice, on: c.on, exaggeration: c.exaggeration, cfg: c.cfg }];
    }
    if (p === "/agent/clone/try") {
      if (!installed()) throw new Error("Your-own-voice isn't installed");
      const lang = String(j.lang || "en").slice(0, 8), id = String(j.voice || config().voice);
      const text = String(j.text || "").trim() || (lang.startsWith("de") ? "Hallo! So klinge ich, wenn ich dir meine Antworten vorlese." : "Hello! This is how I sound when I read my answers to you.");
      const r = await speak(text, lang, id, 280e3);
      if (!r) throw new Error(speaks(lang) ? "Pick a voice first" : "Your-own-voice doesn't speak that language");
      return [200, j.timings ? await require("./voice").timed(r,text,lang) : { wav: r.wav, device: r.device }];
    }
    if (p === "/agent/clone/remove") {
      if (inst.running) throw new Error("It is installing: wait until it is done");
      stop(); await new Promise((r) => setTimeout(r, 800));
      // the recordings stay unless asked: they are the person's own, and small
      for (const d of fs.existsSync(DIR) ? fs.readdirSync(DIR) : []) if (d !== "voices" || j.voices) fs.rmSync(path.join(DIR, d), { recursive: true, force: true });
      return [200, { removed: true }];
    }
  } catch (e) { return [400, { error: e.message }]; }
  return [404, { error: "Unknown voice request" }];
}
process.on("exit", stop);
module.exports = { handle, speak, installed, speaks, stop, _test: { wavInfo, DIR } };
