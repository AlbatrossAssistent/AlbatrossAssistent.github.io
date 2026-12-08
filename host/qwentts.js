// A designed voice: Qwen3-TTS VoiceDesign (Qwen team, Apache-2.0) makes up a voice from a description ("a calm, deep male voice
// with a slight British accent") and reads answers in it, in 10 languages including German. It runs through qwentts.cpp
// (ServeurpersoCom, MIT), a C++ port that runs the GGUF files from huggingface.co/Serveurperso/Qwen3-TTS-GGUF.
// Settings → Tools → Add-ons → Designed voice installs into its own folder (<LocalAppData>\Albatross\qwentts):
//   bin\      qwentts.cpp for Windows (Vulkan: NVIDIA, AMD, Intel cards; the processor otherwise), built by our workflow
//             .github/workflows/qwentts.yml and downloaded from the "qwentts-win" release (about 20 MB)
//   models\   the tokenizer (qwen-tokenizer-12hz, turns the model's sound codes into audio, 291 MB) and the talker
//             (qwen-talker-1.7b-voicedesign, 2 GB in Q8_0). A talker already on the PC (Downloads\Albatross\Models, or dropped
//             into Settings → Models) is used instead of downloading one.
// The same description gives a slightly different voice each time; a voice is kept as description + seed, so it stays the same.
// qwentts.cpp's own server (tts-server.exe, 127.0.0.1 on a free port) runs while it is used and stops 5 minutes after the last sentence (it holds the model in memory).
//   /agent/qwentts/status  /get  /remove  /try {instruct, lang, seed?, text?}  /addvoice {name, instruct, seed}  /delvoice {id}
//   /agent/qwentts/use {voice, on}
const fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto"), http = require("http"), net = require("net");
const { spawn, execFile } = require("child_process");
// Windows' own tar (it unpacks .zip); another tar earlier on PATH (Git's) can't handle C: paths
const TAR = (() => { const t = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"); return fs.existsSync(t) ? t : "tar"; })();

const DIR = process.env.ALB_QWENTTS_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Albatross", "qwentts");
const BIN = path.join(DIR, "bin"), MODELS = path.join(DIR, "models"), CFG = path.join(DIR, "config.json");
const SERVER = path.join(BIN, "tts-server.exe");
const ZIP_URL = "https://github.com/AlbatrossAssistent/AlbatrossAssistent.github.io/releases/download/qwentts-win/qwentts-win.zip";
const HF = "https://huggingface.co/Serveurperso/Qwen3-TTS-GGUF/resolve/main/";
const TOKENIZER = { name: "qwen-tokenizer-12hz-Q8_0.gguf", size: 291e6 };
const TALKER = { name: "qwen-talker-1.7b-voicedesign-Q8_0.gguf", size: 2.04e9 };
// the languages Qwen3-TTS knows (its own names); anything else goes to the other voices
const LANGS = { en: "english", de: "german", zh: "chinese", ja: "japanese", ko: "korean", fr: "french", ru: "russian", pt: "portuguese", es: "spanish", it: "italian" };
const langOf = (l) => LANGS[String(l || "en").split("-")[0].toLowerCase()] || null;

const config = () => { const d = { on: true, voice: "", voices: [] }; try { return { ...d, ...JSON.parse(fs.readFileSync(CFG, "utf8")) }; } catch { return d; } };
const saveConfig = (c) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(CFG, JSON.stringify(c, null, 1)); };
const inst = { running: false, step: "", got: 0, total: 0, error: "" };
const okSize = (f, min) => { try { return fs.statSync(f).size >= min; } catch { return false; } };

// a VoiceDesign talker: our own folder first, then where Albatross keeps model files
function findTalker() {
  const dirs = [MODELS, path.join(os.homedir(), "Downloads", "Albatross", "Models")];
  for (const d of dirs) {
    let names = []; try { names = fs.readdirSync(d); } catch { continue; }
    const hits = names.filter((n) => /^qwen-talker-.*voicedesign.*\.gguf$/i.test(n) && okSize(path.join(d, n), 5e8));
    // the smallest good one is fastest: Q8_0 before BF16 before F32
    hits.sort((a, b) => fs.statSync(path.join(d, a)).size - fs.statSync(path.join(d, b)).size);
    if (hits.length) return path.join(d, hits[0]);
  }
  return "";
}
const tokenizer = () => path.join(MODELS, TOKENIZER.name);
const installed = () => fs.existsSync(SERVER) && okSize(tokenizer(), TOKENIZER.size * 0.99) && !!findTalker() && fs.existsSync(path.join(DIR, "ready"));

const download = (url, dest, size) => new Promise((ok, fail) => {
  const st = {}, base = inst.got;
  const tick = setInterval(() => { inst.got = base + (st.got || 0); }, 500);
  require("./comfy")._test.fetchResumable(url, dest, size * 0.99, st, (e) => { clearInterval(tick); inst.got = base + size; e ? fail(e) : ok(); });
});
const run = (cmd, args, opts = {}) => new Promise((ok, fail) => execFile(cmd, args, { windowsHide: true, timeout: 10 * 60e3, ...opts },
  (e, out, err) => e ? fail(new Error((String(err || "").trim().split(/\r?\n/).pop() || e.message).slice(0, 240))) : ok(String(out))));

async function install(note) {
  if (inst.running || installed()) return;
  const haveTalker = !!findTalker();
  Object.assign(inst, { running: true, step: "Starting…", got: 0, total: 25e6 + TOKENIZER.size + (haveTalker ? 0 : TALKER.size), error: "" });
  try {
    fs.mkdirSync(MODELS, { recursive: true }); fs.mkdirSync(BIN, { recursive: true });
    try { const s = fs.statfsSync(DIR); if (s.bavail * s.bsize < inst.total + 1e9) throw new Error("Not enough free disk space"); } catch (e) { if (/disk space/.test(e.message)) throw e; }
    if (!fs.existsSync(SERVER)) {
      inst.step = "Downloading qwentts.cpp (the speech program)…";
      const zip = path.join(DIR, "qwentts-win.zip");
      await download(ZIP_URL, zip, 1e6);
      inst.step = "Unpacking…";
      await run(TAR, ["-xf", zip, "-C", BIN]);
      fs.rmSync(zip, { force: true });
      if (!fs.existsSync(SERVER)) throw new Error("The speech program didn't unpack");
    } else inst.got += 25e6;
    if (!okSize(tokenizer(), TOKENIZER.size * 0.99)) { inst.step = "Downloading the sound decoder (291 MB)…"; await download(HF + TOKENIZER.name, tokenizer(), TOKENIZER.size); }
    else inst.got += TOKENIZER.size;
    if (!haveTalker) { inst.step = "Downloading the voice model (2 GB)…"; await download(HF + TALKER.name, path.join(MODELS, TALKER.name), TALKER.size); }
    await shrink();
    inst.step = "Trying it out…"; inst.total = 0;
    fs.writeFileSync(path.join(DIR, "ready"), new Date().toISOString());
    const r = await synth("Hello, this is a designed voice.", "en", "female, adult, warm and calm", 1, 5 * 60e3)
      .catch((e) => { throw new Error("It installed, but couldn't speak: " + e.message); });
    if (!r || !r.wav) throw new Error("It installed, but couldn't speak");
    note && note("Voice: installed the designed voice (Qwen3-TTS)");
  } catch (e) { inst.error = e.message; try { fs.rmSync(path.join(DIR, "ready"), { force: true }); } catch {} }
  finally { inst.running = false; inst.step = ""; }
}

// An F32 or BF16 talker (7.7 or 3.8 GB) fills the memory while the server runs: a Q8_0 copy (2 GB, sounds the same) is made from
// it with qwentts.cpp's own quantize tool, in our models folder, and used from then on. The original file stays where it is.
const QUANT = path.join(BIN, "quantize.exe");
async function shrink() {
  const t = findTalker(); if (!t || !/F32|BF16/i.test(path.basename(t))) return false;
  const dest = path.join(MODELS, path.basename(t).replace(/-(F32|BF16)\.gguf$/i, "-Q8_0.gguf"));
  if (okSize(dest, 5e8)) return false;
  if (!fs.existsSync(QUANT)) {     // installed before the program had the tool: get the newer program
    inst.step = "Updating the speech program…";
    const zip = path.join(DIR, "qwentts-win.zip"); stop();
    await download(ZIP_URL, zip, 1e6); await run(TAR, ["-xf", zip, "-C", BIN]); fs.rmSync(zip, { force: true });
    if (!fs.existsSync(QUANT)) return false;
  }
  inst.step = "Making a smaller copy of the voice model (uses a quarter of the memory, a minute or two)…";
  const tmp = dest + ".part";
  await run(QUANT, [t, tmp, "Q8_0"], { cwd: BIN, timeout: 30 * 60e3, maxBuffer: 64e6 });
  if (!okSize(tmp, 5e8)) { fs.rmSync(tmp, { force: true }); throw new Error("The smaller copy didn't come out right"); }
  fs.renameSync(tmp, dest); stop();
  return true;
}

// ---------- the server (qwentts.cpp's tts-server, only on this PC) ----------
let proc = null, port = 0, starting = null, idle = null, lastErr = "", loadedTalker = "", up = false;   // up: the model is loaded and answers
function stop() { if (proc) { try { proc.kill(); } catch {} } proc = null; port = 0; starting = null; up = false; }
const freePort = () => new Promise((ok, fail) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); s.on("error", fail); });
const get = (p, ms = 2000) => new Promise((ok, fail) => { const r = http.get({ host: "127.0.0.1", port, path: p, timeout: ms }, (res) => { res.resume(); ok(res.statusCode); }); r.on("error", fail); r.on("timeout", () => r.destroy(new Error("timeout"))); });
function start() {
  const talker = findTalker();
  if (proc && loadedTalker === talker) return starting || Promise.resolve();
  stop();
  starting = (async () => {
    port = await freePort(); lastErr = ""; loadedTalker = talker;
    const p = spawn(SERVER, ["--model", talker, "--codec", tokenizer(), "--host", "127.0.0.1", "--port", String(port), "--lang", "auto", "--alias", "albatross"],
      { cwd: BIN, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    proc = p;
    const keep = (d) => { lastErr = (lastErr + d.toString()).slice(-2000); };
    p.stdout.on("data", keep); p.stderr.on("data", keep);
    p.on("exit", () => { if (proc === p) { proc = null; port = 0; starting = null; up = false; } });
    // loading the model takes a few seconds (longer the first time, and for an F32 file)
    for (let i = 0; i < 240; i++) {
      if (!proc) throw new Error("The speech program stopped: " + (lastErr.trim().split(/\r?\n/).pop() || "no reason given"));
      try { if (await get("/v1/models") === 200) { up = true; return; } } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    stop(); throw new Error("The speech program didn't start in two minutes");
  })();
  return starting;
}
// {wav: base64, seed} for one text, in the voice that description + seed make
async function synth(text, lang, instruct, seed, ms = 100e3) {
  await start();
  clearTimeout(idle); idle = setTimeout(stop, 5 * 60e3); idle.unref?.();
  const body = JSON.stringify({ input: String(text).slice(0, 4000), language: langOf(lang) || "auto", instructions: String(instruct || "").slice(0, 500), seed, response_format: "wav" });
  return new Promise((ok, fail) => {
    const r = http.request({ host: "127.0.0.1", port, path: "/v1/audio/speech", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }, timeout: ms }, (res) => {
      const parts = []; res.on("data", (d) => parts.push(d));
      res.on("end", () => {
        const b = Buffer.concat(parts);
        if (res.statusCode !== 200) { let m = b.toString("utf8").slice(0, 300); try { const j = JSON.parse(m); m = j.error?.message || j.error || m; } catch {} return fail(new Error(String(m) || "HTTP " + res.statusCode)); }
        if (b.toString("ascii", 0, 4) !== "RIFF") return fail(new Error("The speech program didn't send sound"));
        ok({ wav: b.toString("base64"), seed, engine: "qwen3-tts" });
      });
    });
    r.on("error", fail); r.on("timeout", () => r.destroy(new Error("The designed voice took too long")));
    r.end(body);
  });
}
const speaks = (lang) => !!langOf(lang);
// {wav} in the chosen designed voice, or null when it isn't installed, is off, has no voice, or doesn't speak the language
async function speak(text, lang = "en") {
  if (!installed() || !speaks(lang)) return null;
  const c = config(); if (!c.on || !c.voice) return null;
  const v = c.voices.find((x) => x.id === c.voice); if (!v) return null;
  return synth(text, lang, v.instruct, v.seed);
}
const newSeed = () => crypto.randomInt(1, 2 ** 31 - 1);

async function handle(method, p, body, note) {
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  try {
    if (p === "/agent/qwentts/status") {
      const c = config(), t = findTalker();
      return [200, { installed: installed(), loaded: !!proc && up && loadedTalker === t, on: c.on, voice: c.voice, voices: c.voices, langs: Object.keys(LANGS), install: { ...inst },
        talker: t ? { name: path.basename(t), size: fs.statSync(t).size, own: t.startsWith(MODELS), big: /F32|BF16/i.test(path.basename(t)) } : null,
        sizeBytes: 25e6 + TOKENIZER.size + (t ? 0 : TALKER.size) }];
    }
    if (p === "/agent/qwentts/get") { install(note); return [200, { started: true }]; }
    if (p === "/agent/qwentts/shrink") {
      if (inst.running) throw new Error("It is busy: wait a moment");
      Object.assign(inst, { running: true, step: "Starting…", got: 0, total: 0, error: "" });
      shrink().then((did) => note && did && note("Voice: made a smaller copy of the designed voice's model")).catch((e) => { inst.error = e.message; }).finally(() => { inst.running = false; inst.step = ""; });
      return [200, { started: true }];
    }
    if (p === "/agent/qwentts/try") {
      if (!installed()) throw new Error("The designed voice isn't installed");
      const instruct = String(j.instruct || "").trim(); if (!instruct) throw new Error("Describe the voice first");
      const lang = String(j.lang || "en").slice(0, 8); if (!speaks(lang)) throw new Error("The designed voice doesn't speak that language");
      const seed = Number.isInteger(j.seed) && j.seed > 0 ? j.seed : newSeed();
      const text = String(j.text || "").trim() || (lang.startsWith("de") ? "Hallo! So klinge ich, wenn ich dir meine Antworten vorlese." : "Hello! This is how I sound when I read my answers to you.");
      const result = await synth(text, lang, instruct, seed, 280e3);
      return [200, j.timings ? await require("./voice").timed(result,text,lang) : result];
    }
    if (p === "/agent/qwentts/addvoice") {
      const name = String(j.name || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40), instruct = String(j.instruct || "").trim().slice(0, 500);
      if (!name) throw new Error("Give the voice a name"); if (!instruct) throw new Error("Describe the voice first");
      if (!Number.isInteger(j.seed) || j.seed <= 0) throw new Error("Listen to it first, then keep it");
      const c = config(); if (c.voices.length >= 30) throw new Error("There are 30 voices already: remove one first");
      const id = "d" + crypto.randomBytes(6).toString("hex");
      c.voices.push({ id, name, instruct, seed: j.seed, added: new Date().toISOString() }); if (!c.voice) c.voice = id;
      saveConfig(c); note && note(`Voice: kept the designed voice "${name}"`);
      return [200, { id }];
    }
    if (p === "/agent/qwentts/delvoice") {
      const c = config(); c.voices = c.voices.filter((v) => v.id !== j.id); if (c.voice === j.id) c.voice = (c.voices[0] || {}).id || "";
      saveConfig(c); return [200, { removed: true }];
    }
    if (p === "/agent/qwentts/use") {
      const c = config();
      if (typeof j.voice === "string" && (j.voice === "" || c.voices.some((v) => v.id === j.voice))) c.voice = j.voice;
      if (typeof j.on === "boolean") c.on = j.on;
      saveConfig(c); return [200, { voice: c.voice, on: c.on }];
    }
    if (p === "/agent/qwentts/remove") {
      if (inst.running) throw new Error("It is installing: wait until it is done");
      stop(); await new Promise((r) => setTimeout(r, 800));
      // the program and the downloaded files go; the kept voices (config.json) and a talker you brought yourself stay
      fs.rmSync(BIN, { recursive: true, force: true }); fs.rmSync(path.join(DIR, "ready"), { force: true });
      for (const n of [TOKENIZER.name, TALKER.name]) fs.rmSync(path.join(MODELS, n), { force: true });
      return [200, { removed: true }];
    }
  } catch (e) { return [400, { error: e.message }]; }
  return [404, { error: "Unknown voice request" }];
}
process.on("exit", stop);
module.exports = { handle, speak, installed, speaks, stop, MODELS, _test: { findTalker, langOf } };
