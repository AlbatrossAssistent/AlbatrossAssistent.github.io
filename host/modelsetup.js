// Settings → Models → "Drop a model file here": a model file goes in, and Albatross sets it up by itself.
//   - a chat model in GGUF (it has a tokenizer)            -> added to Ollama (ollama create), then the dropped copy is removed
//   - a picture or video model (.safetensors, or GGUF for the picture engine) -> into ComfyUI's models folder, recognised by the
//     names and shapes of its tensors (FLUX.1, FLUX.2 klein, Z-Image, Stable Diffusion 1.5 / XL, Wan 2.1 and 2.2 video), and
//     whatever else that family needs (text encoder, VAE) is downloaded once (comfyflows.js); then it shows up as a model
//   - a VAE, text encoder or LoRA on its own                -> put in its folder, for the models that need it
// .ckpt / .pt / .bin files are refused: loading them can run code. Their .safetensors version is the same model, safely.
//
// The file comes three ways: from the website on this PC straight over 127.0.0.1 (/models/upload, panel.js: fast), from another
// device in pieces over the end-to-end encrypted connection (/agent/models/chunk: slow for big files), or as a link the PC
// downloads itself (/agent/models/link, e.g. a Hugging Face file). Every file is a job the Models tab follows (/agent/models/jobs).

const fs = require("fs");
const path = require("path");
const os = require("os");
const http = require("http");
const crypto = require("crypto");
const flows = require("./comfyflows");

const OK_EXT = /\.(gguf|safetensors|sft)$/i, UNSAFE_EXT = /\.(ckpt|pt|pth|bin|pkl)$/i;
const jobs = new Map();
let comfy = null, ollamaUrl = "http://127.0.0.1:11434", note = () => {};
function init(o) { comfy = o.comfy; ollamaUrl = o.ollama || ollamaUrl; note = o.note || note; }

const stageDir = () => {
  const d = comfy && comfy.hasPython() ? comfy.M("_incoming") : path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Albatross", "model-drop");
  fs.mkdirSync(d, { recursive: true }); return d;
};
function freeBytes(dir) { try { const f = fs.statfsSync(dir); return f.bavail * f.bsize; } catch { return Infinity; } }
const gb = (n) => (n / 1e9).toFixed(n < 10e9 ? 1 : 0) + " GB";
const cleanName = (n) => path.basename(String(n || "")).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/^\.+/, "").slice(0, 160);

// ---------- what is in the file ----------
// GGUF: the key/value header (architecture, whether there is a tokenizer) and the tensors' names and shapes
function ggufInfo(file) {
  const fd = fs.openSync(file, "r");
  let buf = Buffer.alloc(0), at = 0, pos = 0;
  const need = (n) => {
    if (pos < at || pos + n > at + buf.length) { const len = Math.max(n, 1 << 20); buf = Buffer.alloc(len); const r = fs.readSync(fd, buf, 0, len, pos); buf = buf.subarray(0, r); at = pos; if (r < n) throw new Error("The file is cut off"); }
    const o = pos - at; pos += n; return o;
  };
  // need() may load a new piece of the file into buf, so it runs before buf is read
  const u32 = () => { const o = need(4); return buf.readUInt32LE(o); }, u64 = () => { const o = need(8); return Number(buf.readBigUInt64LE(o)); };
  const str = () => { const n = u64(); if (n > 5e7) throw new Error("Not a GGUF file"); const o = need(n); return buf.toString("utf8", o, o + n); };
  const SIZE = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
  try {
    const mo = need(4); if (buf.toString("ascii", mo, mo + 4) !== "GGUF") throw new Error("Not a GGUF file");
    const ver = u32(); if (ver < 2) throw new Error("This GGUF version is too old");
    const nT = u64(), nKV = u64(), kv = {};
    for (let i = 0; i < nKV; i++) {
      const key = str(), t = u32();
      if (t === 8) kv[key] = str();
      else if (t === 9) { const et = u32(), n = u64(); if (et === 8) for (let k = 0; k < n; k++) str(); else pos += n * (SIZE[et] || 0); kv[key] = "[array]"; }
      else if (t === 4) kv[key] = u32();
      else if (t === 5) { const o = need(4); kv[key] = buf.readInt32LE(o); }
      else if (t === 10) kv[key] = u64();
      else if (SIZE[t]) pos += SIZE[t];
      else throw new Error("Unknown GGUF value type");
    }
    const shapes = {};
    for (let i = 0; i < nT; i++) {
      const name = str(), nd = u32(), dims = []; for (let d = 0; d < nd; d++) dims.push(u64());
      u32(); u64();
      shapes[name] = dims.reverse();             // GGUF lists the innermost dimension first
    }
    return { format: "gguf", kv, shapes };
  } finally { fs.closeSync(fd); }
}
function safetensorsInfo(file) {
  const fd = fs.openSync(file, "r");
  try {
    const h = Buffer.alloc(8); fs.readSync(fd, h, 0, 8, 0);
    const n = Number(h.readBigUInt64LE(0)); if (!(n > 2 && n < 200e6)) throw new Error("Not a safetensors file");
    const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, 8);
    const j = JSON.parse(b.toString("utf8")), shapes = {};
    for (const [k, v] of Object.entries(j)) if (k !== "__metadata__" && v && Array.isArray(v.shape)) shapes[k] = v.shape;
    return { format: "safetensors", kv: {}, meta: j.__metadata__ || {}, shapes };
  } finally { fs.closeSync(fd); }
}
// by what the file starts with, not its name ("GGUF", or a safetensors header length)
function inspect(file) {
  const b = Buffer.alloc(4), fd = fs.openSync(file, "r"); try { fs.readSync(fd, b, 0, 4, 0); } finally { fs.closeSync(fd); }
  return b.toString("ascii") === "GGUF" ? ggufInfo(file) : safetensorsInfo(file);
}

// -> { target: "ollama" } | { target: "comfy", dir, family?, label } | { target: "no", why }
function classify(info) {
  const kv = info.kv, arch = String(kv["general.architecture"] || "");
  if (info.format === "gguf") {
    if (arch === "clip" || /mmproj/i.test(String(kv["general.name"] || ""))) return { target: "no", why: "This is the vision part of a chat model (mmproj). Albatross can't add those on their own yet: use a model from ollama.com that sees pictures." };
    if (kv["general.type"] === "adapter") return { target: "no", why: "This is a LoRA for a chat model. Albatross can't add those yet." };
    // Qwen3-TTS (a talker or its sound tokenizer, from Serveurperso/Qwen3-TTS-GGUF): kept for the Designed voice add-on
    if (/qwen3.?tts|qwen.?tts/i.test(arch) || /^qwen-(talker|tokenizer)-/i.test(String(info.fileName || "")))
      return { target: "qwentts", label: /voicedesign/i.test(String(info.fileName || "") + " " + String(kv["general.name"] || "")) ? "Qwen3-TTS VoiceDesign voice model" : "Qwen3-TTS file" };
    // speech and sound models (Qwen3-TTS, OuteTTS, Whisper, audio codecs) have a tokenizer too, but Ollama can't run them
    if (/tts|whisper|audio|codec|vocoder|snac|wavtokenizer|talker/i.test(arch + " " + String(kv["general.name"] || "")))
      return { target: "no", why: `This is a speech or sound model (${arch || "audio"}), not a chat model: Ollama can't run it. For answers read aloud in your own voice, use Settings → Tools → Add-ons → Your own voice.` };
    if (kv["tokenizer.ggml.model"]) return { target: "ollama", label: "Chat model (" + (arch || "GGUF") + ")" };
  }
  const all = Object.keys(info.shapes), has = (k) => Object.prototype.hasOwnProperty.call(info.shapes, k), pre = (p) => all.some((k) => k.startsWith(p));
  if (!all.length) return { target: "no", why: "There is no model inside this file." };
  if (all.some((k) => /lora_(up|down|A|B)\b|\.lora_|^lora_unet_|^lora_te/.test(k))) return { target: "comfy", dir: "loras", label: "LoRA (kept for later: Albatross doesn't use LoRAs yet)" };
  if (pre("model.diffusion_model.") && (pre("first_stage_model.") || pre("vae."))) {
    if (pre("conditioner.embedders.1.")) return { target: "comfy", dir: "checkpoints", family: "sdxl" };
    if (pre("cond_stage_model.")) return { target: "comfy", dir: "checkpoints", family: "sd15" };
    return { target: "no", why: "This is an all-in-one model of a kind Albatross can't run yet." };
  }
  // the diffusion model alone (sometimes saved with ComfyUI's "model.diffusion_model." in front of every name)
  const S = {}; for (const k of all) S[k.replace(/^model\.diffusion_model\./, "")] = info.shapes[k];
  const h = (k) => Object.prototype.hasOwnProperty.call(S, k), dir = info.format === "gguf" ? "unet" : "diffusion_models";
  if (h("patch_embedding.weight") && Object.keys(S).some((k) => /^blocks\.0\.self_attn\./.test(k))) {
    const inDim = S["patch_embedding.weight"][1];
    if (inDim === 48) return { target: "comfy", dir, family: "wan22" };
    if (inDim === 16) return { target: "comfy", dir, family: "wan21" };
    return { target: "no", why: "This Wan model turns a picture into a video with extra parts Albatross can't set up yet. Use Wan 2.2 TI2V 5B, or a text-to-video Wan model." };
  }
  if (h("double_stream_modulation_img.lin.weight")) {
    const txt = (S["txt_in.weight"] || [])[1];
    if (txt === 7680) return { target: "comfy", dir, family: "flux2" };
    return { target: "no", why: "This FLUX.2 model needs a bigger text encoder than Albatross sets up. FLUX.2 klein 4B works." };
  }
  if (h("double_blocks.0.img_attn.qkv.weight")) return { target: "comfy", dir, family: h("guidance_in.in_layer.weight") ? "flux1" : "flux1s" };
  if (h("cap_embedder.1.weight") && Object.keys(S).some((k) => k.startsWith("noise_refiner."))) {
    if ((S["cap_embedder.1.weight"] || [])[1] === 2560) return { target: "comfy", dir, family: "zimage" };
    return { target: "no", why: "This looks like Lumina 2, which Albatross can't run yet." };
  }
  const vaeLike = all.every((k) => /^(first_stage_model\.|vae\.)?(encoder|decoder|quant_conv|post_quant_conv|conv_in|conv_out|conv1|conv2)\b/.test(k));
  if (vaeLike && pre("decoder")) return { target: "comfy", dir: "vae", label: "VAE (used by the models that need it)" };
  if (pre("encoder.block.") || pre("text_model.") || pre("shared.") || (pre("model.layers.") && all.some((k) => /embed_tokens/.test(k))) || arch === "t5" || arch === "t5encoder") return { target: "comfy", dir: "text_encoders", label: "Text encoder (used by the models that need it)" };
  return { target: "no", why: "Albatross doesn't recognise this model. Picture and video models it knows: FLUX.1, FLUX.2 klein, Z-Image, Stable Diffusion 1.5 / XL and Wan 2.1 / 2.2. Chat models: any GGUF." };
}

// ---------- jobs ----------
function newJob(name, size, from) {
  for (const [id, j] of jobs) if ((j.done || j.error) && Date.now() - j.at > 3600e3) jobs.delete(id);
  const id = crypto.randomBytes(8).toString("hex");
  const j = { id, name, size: Number(size) || 0, got: 0, from, state: "receiving", text: from === "link" ? "Downloading on the PC…" : "Receiving the file…", pct: 0, at: Date.now(), file: path.join(stageDir(), id + "-" + name) };
  jobs.set(id, j); return j;
}
const publicJob = (j) => ({ id: j.id, name: j.name, size: j.size, got: j.got, from: j.from, state: j.state, text: j.text, pct: j.pct, error: j.error || "", done: !!j.done, result: j.result || null, at: j.at });
function fail(j, msg) { j.error = msg; j.state = "error"; j.text = msg; try { fs.unlinkSync(j.file); } catch {} try { fs.unlinkSync(j.file + ".part"); } catch {} }
function checkName(name, size) {
  name = cleanName(name);
  if (UNSAFE_EXT.test(name)) throw new Error("Files ending in " + path.extname(name) + " can run code when they're loaded, so they aren't set up. Get the .safetensors or .gguf version of the model.");
  if (!OK_EXT.test(name)) throw new Error("Drop a .gguf or .safetensors model file.");
  if (size && freeBytes(stageDir()) < Number(size) + 2e9) throw new Error(`Not enough free disk space on the PC: this needs ${gb(Number(size) + 2e9)}.`);
  return name;
}

function start(j) {
  const name = checkName(j.name, j.size), job = newJob(name, j.size, "upload");
  fs.writeFileSync(job.file, "");
  return { id: job.id };
}
function chunk(j) {
  const job = jobs.get(String(j.id)); if (!job || job.state !== "receiving") throw new Error("The upload stopped. Drop the file again.");
  const off = Number(j.offset) || 0; if (off !== job.got) return { got: job.got };
  const data = Buffer.from(String(j.data || ""), "base64");
  if (job.got + data.length > job.size) { fail(job, "The file changed while it was being sent."); throw new Error(job.error); }
  fs.appendFileSync(job.file, data); job.got += data.length; job.pct = Math.round(job.got / job.size * 100);
  if (job.got === job.size) setup(job);
  return { got: job.got };
}
// the website on this PC: the file's bytes in one request (panel.js)
function streamUpload(req, res, cors) {
  const id = new URLSearchParams(req.url.split("?")[1] || "").get("id") || "", job = jobs.get(id);
  const answer = (st, o) => { if (res.headersSent) return; res.writeHead(st, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(o)); };
  if (!job || job.state !== "receiving" || job.got) { req.resume(); return answer(400, { error: "The upload stopped. Drop the file again." }); }
  const out = fs.createWriteStream(job.file);
  req.on("data", (c) => { job.got += c.length; job.pct = job.size ? Math.round(job.got / job.size * 100) : 0; if (job.got > job.size) req.destroy(); });
  req.on("aborted", () => { out.destroy(); fail(job, "The upload stopped."); });
  req.pipe(out);
  out.on("finish", () => {
    if (job.got !== job.size) { fail(job, "The upload stopped before the end."); return answer(400, { error: job.error }); }
    answer(200, { ok: true }); setup(job);
  });
  out.on("error", (e) => { fail(job, e.message); answer(500, { error: e.message }); });
}
// a link the PC downloads itself; a Hugging Face page link becomes its download link
function link(j) {
  let u; try { u = new URL(String(j.url || "").trim()); } catch { throw new Error("That isn't a link."); }
  if (u.protocol !== "https:") throw new Error("Only https links.");
  if (/(^|\.)huggingface\.co$|(^|\.)hf\.co$/.test(u.hostname)) u.pathname = u.pathname.replace("/blob/", "/resolve/");
  const name = checkName(decodeURIComponent(u.pathname.split("/").pop() || ""), 0), job = newJob(name, 0, "link");
  const st = {};
  const t = setInterval(() => { job.got = st.got || 0; job.size = st.total > 1 ? st.total : job.size; job.pct = job.size ? Math.round(job.got / job.size * 100) : 0; }, 700);
  comfy._test.fetchResumable(u.href, job.file, 1, st, (err) => {
    clearInterval(t);
    if (err) return fail(job, "The download failed: " + err.message);
    job.got = job.size = fs.statSync(job.file).size; setup(job);
  });
  return { id: job.id };
}

// ---------- setting it up ----------
async function setup(job) {
  try {
    job.state = "checking"; job.text = "Looking at what kind of model it is…"; job.pct = 0;
    const info = inspect(job.file); info.fileName = job.name; const c = classify(info);
    if (c.target === "no") return fail(job, c.why);
    if (c.target === "ollama") return await toOllama(job, info, c);
    if (c.target === "qwentts") {
      const q = require("./qwentts"); fs.mkdirSync(q.MODELS, { recursive: true });
      const dest = path.join(q.MODELS, job.name);
      if (fs.existsSync(dest) && fs.statSync(dest).size === job.size) fs.unlinkSync(job.file); else move(job.file, dest);
      job.done = true; job.state = "done"; job.pct = 100; job.result = { kind: "voice" };
      job.text = c.label + ": kept for the Designed voice. " + (/voicedesign/i.test(job.name) ? "Turn it on in Settings → Tools → Add-ons → Designed voice." : "The Designed voice add-on uses the VoiceDesign talker; this one is kept in its folder.");
      note(`Models: kept ${job.name} for the Designed voice add-on`); return;
    }
    if (!comfy || !comfy.hasPython()) return fail(job, "This is a picture or video model, and the picture engine (ComfyUI) isn't on this PC.");
    // into ComfyUI's folder (the same name as dropped; if a different file has that name, a number is added)
    const fam = c.family && flows.FAMILIES[c.family];
    job.state = "installing"; job.text = "Putting it in the picture engine's folder…";
    const dir = comfy.M(c.dir); fs.mkdirSync(dir, { recursive: true });
    let dest = path.join(dir, job.name);
    const ext = path.extname(job.name), stem = job.name.slice(0, -ext.length);
    for (let i = 2; fs.existsSync(dest); i++) { if (fs.statSync(dest).size === job.size) break; dest = path.join(dir, `${stem}-${i}${ext}`); }
    if (fs.existsSync(dest)) fs.unlinkSync(job.file); else move(job.file, dest);
    if (!fam) { job.done = true; job.state = "done"; job.text = c.label || "Saved"; job.result = { kind: "part" }; note(`Models: saved ${path.basename(dest)} in ComfyUI\\models\\${c.dir}`); return; }
    // the other files this family needs
    const missing = fam.parts.filter((id) => !fs.existsSync(comfy.M(...flows.partFile(comfy.M, id))));
    const total = missing.reduce((n, id) => n + flows.PARTS[id][3], 0);
    if (total && freeBytes(dir) < total + 1e9) return fail(job, `It also needs ${gb(total)} of other files (text encoder, VAE), and the disk doesn't have that much free space.`);
    for (const [i, id] of missing.entries()) {
      const [pdir, pname, url, size] = flows.PARTS[id];
      job.state = "downloading"; job.text = `Downloading what it needs: ${pname} (${gb(size)}${missing.length > 1 ? `, ${i + 1} of ${missing.length}` : ""})`;
      fs.mkdirSync(comfy.M(pdir), { recursive: true });
      const st = {};
      const t = setInterval(() => { job.pct = st.total ? Math.round(st.got / st.total * 100) : 0; }, 700);
      try { await new Promise((ok, no) => comfy._test.fetchResumable(url, comfy.M(pdir, pname), size, st, (e) => (e ? no(e) : ok()))); }
      finally { clearInterval(t); }
    }
    // a name for it in the model lists
    const all = flows.custom();
    let name = stem.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || c.family;
    while (comfy.isComfy(name + ":comfyui") && (all[name + ":comfyui"] || {}).main?.[1] !== path.basename(dest)) name += "-2";
    all[name + ":comfyui"] = { family: c.family, main: [c.dir, path.basename(dest)], added: Date.now() };
    flows.saveCustom(all); comfy.syncCustom();
    job.done = true; job.state = "done"; job.pct = 100;
    job.text = `${fam.label}: ready as ${name}. ${fam.kind === "video" ? "Pick it as the picture model, and every message makes a short video." : "Pick it in Settings → Image."}`;
    job.result = { model: name + ":comfyui", kind: fam.kind };
    note(`Models: set up ${name} (${fam.label})`);
  } catch (e) { fail(job, e.message || String(e)); }
}
function move(a, b) { try { fs.renameSync(a, b); } catch (e) { if (e.code !== "EXDEV") throw e; fs.copyFileSync(a, b); fs.unlinkSync(a); } }

// Ollama: the file goes in as a blob (Ollama keeps its own copy), then a model is made from it; Ollama reads the chat template
// from the GGUF itself
async function toOllama(job, info, c) {
  job.state = "installing"; job.text = "Adding it to Ollama: checking the file…"; job.pct = 0;
  const size = fs.statSync(job.file).size;
  const hash = crypto.createHash("sha256");
  await new Promise((ok, no) => { let n = 0; fs.createReadStream(job.file, { highWaterMark: 4 << 20 }).on("data", (b) => { hash.update(b); n += b.length; job.pct = Math.round(n / size * 100); }).on("end", ok).on("error", no); });
  const digest = "sha256:" + hash.digest("hex");
  job.text = "Adding it to Ollama: copying…"; job.pct = 0;
  const u = new URL(ollamaUrl + "/api/blobs/" + digest);
  await new Promise((ok, no) => {
    const req = http.request(u, { method: "POST", headers: { "Content-Length": size } }, (res) => { res.resume(); res.on("end", () => (res.statusCode < 300 ? ok() : no(new Error("Ollama didn't take the file (" + res.statusCode + ")")))); });
    req.on("error", (e) => no(new Error("Ollama isn't running: " + e.message)));
    let n = 0; const rs = fs.createReadStream(job.file, { highWaterMark: 4 << 20 });
    rs.on("data", (b) => { n += b.length; job.pct = Math.round(n / size * 100); });
    rs.pipe(req);
  });
  const name = (path.basename(job.name, path.extname(job.name)).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[-._]+|[-._]+$/g, "").slice(0, 60) || "my-model");
  job.text = "Adding it to Ollama: making the model…";
  const r = await fetch(ollamaUrl + "/api/create", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: name, files: { [job.name]: digest }, stream: false }), signal: AbortSignal.timeout(30 * 60e3) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok || out.error) return fail(job, "Ollama couldn't make a model from it: " + (out.error || r.status));
  try { fs.unlinkSync(job.file); } catch {}
  job.done = true; job.state = "done"; job.pct = 100;
  job.text = `${c.label}: ready as ${name}. Pick it in the model list.`;
  job.result = { model: name, kind: "chat" };
  note(`Models: added ${name} to Ollama`);
}

async function handle(p, body) {
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  try {
    if (p === "/agent/models/start") return [200, start(j)];
    if (p === "/agent/models/chunk") return [200, chunk(j)];
    if (p === "/agent/models/link") return [200, link(j)];
    if (p === "/agent/models/jobs") return [200, { jobs: [...jobs.values()].map(publicJob).sort((a, b) => b.at - a.at).slice(0, 20), comfy: !!(comfy && comfy.hasPython()) }];
    if (p === "/agent/models/dismiss") { const job = jobs.get(String(j.id)); if (job && !job.done && !job.error) fail(job, "Stopped"); jobs.delete(String(j.id)); return [200, { ok: true }]; }
    if (p === "/agent/models/remove") {
      const all = flows.custom(); if (!all[j.name]) throw new Error("That isn't a model added here.");
      delete all[j.name]; flows.saveCustom(all); comfy.syncCustom();
      return [200, { removed: true }];       // the file stays in ComfyUI's folder
    }
  } catch (e) { return [400, { error: e.message }]; }
  return [404, { error: "Unknown models request" }];
}

module.exports = { init, handle, streamUpload, _test: { inspect, classify, ggufInfo, safetensorsInfo } };
