"use strict";
// Settings → Storage: where Moonbase keeps things on this PC, with sizes, so you can find, back up or clean them.
//   GET  /pc/storage          { places: [{ id, group, title, what, path, exists, bytes, files, more }], disk, at }
//   POST /pc/storage/open     { id }   opens that folder in Explorer (only places from this list: never a path sent from a page)
// Sizes are counted in the background (a ComfyUI folder has tens of thousands of files) and kept for ten minutes; until
// they are ready a place has bytes: null, and the page asks again.
const fs = require("fs"), path = require("path"), os = require("os");
const { spawn } = require("child_process");

const HOME = os.homedir();
const LOCAL = process.env.LOCALAPPDATA || path.join(HOME, "AppData", "Local");
const ALB = path.join(LOCAL, "Albatross");
const DATA = process.env.ALBATROSS_DATA || __dirname;
const FILES = path.resolve(process.env.ALBATROSS_FILES || path.join(HOME, "Downloads", "Albatross"));
const from = (mod, key, fallback) => { try { return require(mod)[key] || fallback; } catch { return fallback; } };

function ollamaModels() {
  const here = path.join(path.dirname(path.dirname(__dirname)), "Ollama", "models");   // <Moonbase folder>\Ollama\models, see background.js
  if (process.env.OLLAMA_MODELS && fs.existsSync(process.env.OLLAMA_MODELS)) return process.env.OLLAMA_MODELS;
  return fs.existsSync(here) ? here : path.join(HOME, ".ollama", "models");
}

// [id, group, title, what it holds, path, flat]. flat: only the files right in it count (its folders are on this list themselves)
function places() {
  return [
    ["chats", "Your things", "Chats", "Every chat kept on the PC, one file each, per account. Your devices sync with these.", from("./chats", "ROOT", path.join(ALB, "Chats"))],
    ["vaults", "Your things", "Vaults", "The vault files (.mbvault). Encrypted: only Moonbase and the vault password open them.", from("./vault", "ROOT", path.join(DATA, "vaults"))],
    ["files", "Your things", "Files and pictures", "Files sent to the PC, pictures it made (Pictures), code projects (Code) and the browser's downloads.", FILES],
    ["songs", "Your things", "Songs", "Songs made with the song model.", process.env.ALB_SONG_DIR || path.join(ALB, "songs")],
    ["beam", "Your things", "Beam", "Beam chats and the files sent with them.", path.join(ALB, "Beam")],
    ["docs", "Your things", "Documents index", "What the AI has read from the folders you picked under Documents. Your files themselves stay where they are.", process.env.ALB_DOCS_DIR || path.join(ALB, "docs")],
    ["tools", "Your things", "My tools", "Tools you made for the AI, scripts and mcp.json.", process.env.ALBATROSS_TOOLS || path.join(DATA, "my-tools")],
    ["ollama", "Models and add-ons", "Chat models (Ollama)", "The AI models you downloaded. Usually the biggest folder.", ollamaModels()],
    ["comfy", "Models and add-ons", "Picture engine (ComfyUI)", "ComfyUI with its picture, 3D and song models.", from("./comfy", "COMFY_DIR", "")],
    ["kokoro", "Models and add-ons", "Natural voice (Kokoro)", "The Kokoro voice add-on.", process.env.ALB_KOKORO_DIR || path.join(ALB, "kokoro")],
    ["qwentts", "Models and add-ons", "Designed voice (Qwen3-TTS)", "The Qwen3-TTS voice add-on.", process.env.ALB_QWENTTS_DIR || path.join(ALB, "qwentts")],
    ["clone", "Models and add-ons", "Your own voice (Chatterbox)", "The Chatterbox add-on and the voices you recorded.", process.env.ALB_CLONE_DIR || path.join(ALB, "voiceclone")],
    ["searxng", "Models and add-ons", "Web search (SearXNG)", "The SearXNG search add-on.", process.env.ALB_SEARXNG_DIR || path.join(ALB, "searxng")],
    ["soundfonts", "Models and add-ons", "Sound banks", "Instrument sounds for music cards.", process.env.ALB_SF_DIR || path.join(ALB, "soundfonts")],
    ["host", "Settings and logs", "Host data", "The PC's code, guest and Wake-on-LAN settings, and the logs (background.log, comfyui.log, selftest.log).", DATA, true],
    ["app", "Settings and logs", "Moonbase on this PC", "Mail accounts, the paired Chrome extension, picture settings and other small files.", ALB, true],
    ["browser", "Settings and logs", "The AI's browser", "The Chrome profile the AI browses with: its sign-ins and cookies.", process.env.ALBATROSS_BROWSER_PROFILE || path.join(ALB, "Browser")],
  ].filter((p) => p[4]).map(([id, group, title, what, p, flat]) => ({ id, group, title, what, path: path.resolve(p), flat: !!flat }));
}

// size of a folder: walks it without blocking for long, stops after 300k files or 20 s (then "more": the real size is larger)
async function measure(dir, flat) {
  const out = { bytes: 0, files: 0, more: false }, until = Date.now() + 20000, stack = [dir];
  let n = 0;
  while (stack.length) {
    const d = stack.pop();
    let list = [];
    try { list = await fs.promises.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of list) {
      const f = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (!flat) stack.push(f); continue; }
      try { out.bytes += (await fs.promises.stat(f)).size; out.files++; } catch {}
      if (++n % 500 === 0) await new Promise((r) => setImmediate(r));
      if (out.files >= 300000 || Date.now() > until) { out.more = true; return out; }
    }
  }
  return out;
}

const sizes = new Map();       // path -> { bytes, files, more, at }
let counting = null;
function countAll(list) {
  if (counting) return counting;
  counting = (async () => {
    for (const p of list) {
      const old = sizes.get(p.path);
      if (old && Date.now() - old.at < 10 * 60e3) continue;
      let st = null; try { st = fs.statSync(p.path); } catch {}
      sizes.set(p.path, { ...(st ? (st.isDirectory() ? await measure(p.path, p.flat) : { bytes: st.size, files: 1, more: false }) : { bytes: 0, files: 0, more: false }), at: Date.now() });
    }
  })().finally(() => { counting = null; });
  return counting;
}

function disk() {
  try { const st = fs.statfsSync(process.platform === "win32" ? path.parse(DATA).root : "/"); return { drive: path.parse(DATA).root, free: st.bavail * st.bsize, total: st.blocks * st.bsize }; } catch { return null; }
}

function list() {
  const ps = places();
  countAll(ps).catch(() => {});
  return {
    places: ps.map((p) => { const s = sizes.get(p.path); return { ...p, exists: fs.existsSync(p.path), bytes: s ? s.bytes : null, files: s ? s.files : null, more: !!(s && s.more) }; }),
    disk: disk(), at: Date.now(),
  };
}

function open(id) {
  const p = places().find((x) => x.id === id);
  if (!p) return [404, { error: "No such place" }];
  if (!fs.existsSync(p.path)) return [404, { error: "That folder isn't there yet: Moonbase makes it the first time it is needed" }];
  if (process.platform !== "win32") return [501, { error: "Opening folders works on Windows" }];
  const c = spawn("explorer.exe", [p.path], { detached: true, stdio: "ignore", windowsHide: true });
  c.on("error", () => {}); c.unref();
  return [200, { ok: true }];
}

module.exports = { list, open, places, _test: { measure } };
