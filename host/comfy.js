// Image generation through ComfyUI, for PCs where Ollama can't make images (Windows/Linux for now).
// The host lists the installed ComfyUI models (e.g. "z-image-turbo:comfyui", "omnigen2:comfyui") next to the
// Ollama models and answers /api/generate for them in Ollama's format, so the website works unchanged
// (and stays end-to-end encrypted). OmniGen2 can also take reference pictures and edit them.
// ComfyUI is started on the first image request and runs only on this PC (127.0.0.1).
//
// Env: COMFY_DIR (default: a ComfyUI folder next to the Burrow folder, e.g. C:\Burrow\ComfyUI\ComfyUI_windows_portable),
//      COMFY_URL (default http://127.0.0.1:8188)

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn, execFile } = require("child_process");
const WebSocket = require("ws");

// Where ComfyUI is. The Windows app runs the host from its own install folder (AppData\Local\Programs\albatross-desktop\...),
// where there is no ComfyUI next to it, so the usual places are looked at too: next to the Burrow folder, C:\Burrow, the user
// folder, LocalAppData\Albatross, and the root of every drive.
const COMFY_DIR = process.env.COMFY_DIR || (() => {
  const home = require("os").homedir(), local = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const tries = [
    path.join(__dirname, "..", "..", "ComfyUI", "ComfyUI_windows_portable"), // C:\Burrow\app\host -> C:\Burrow\ComfyUI
    "C:\\Burrow\\ComfyUI\\ComfyUI_windows_portable",
    path.join(local, "Albatross", "ComfyUI", "ComfyUI_windows_portable"),
    path.join(home, "ComfyUI", "ComfyUI_windows_portable"),
    path.join(home, "Desktop", "ComfyUI_windows_portable"),
    path.join(home, "Downloads", "ComfyUI_windows_portable"),
    ...["C", "D", "E", "F"].flatMap((d) => [d + ":\\ComfyUI\\ComfyUI_windows_portable", d + ":\\ComfyUI_windows_portable"]),
  ];
  return tries.find((d) => { try { return fs.existsSync(path.join(d, "python_embeded", "python.exe")); } catch { return false; } }) || tries.find((d) => fs.existsSync(d)) || "D:\\ComfyUI\\ComfyUI_windows_portable";
})();
const COMFY = (process.env.COMFY_URL || "http://127.0.0.1:8188").replace(/\/+$/, "");
const M = (...p) => path.join(COMFY_DIR, "ComfyUI", "models", ...p);
// The models Albatross knows how to run. Each is offered only if all its files are there.
const MODELS = {
  "z-image-turbo:comfyui": {
    files: { unet: ["diffusion_models", "z_image_turbo_nvfp4.safetensors"], clip: ["text_encoders", "qwen_3_4b_fp8_mixed.safetensors"], vae: ["vae", "ae.safetensors"] },
    details: { family: "z-image", parameter_size: "6B", format: "comfyui" },
  },
  // Qwen-Image 2.1 (7B, 4-bit GGUF): makes pictures and edits them from reference pictures. Listed before OmniGen2,
  // so it's the one used for edits when both are installed. Needs the GGUF add-on to know "qwen_image21" (patched in loader.py).
  "qwen-image-2.1:comfyui": {
    files: { unet: ["unet", "qwen-image-2.1-Ultra.gguf"], clip: ["text_encoders", "qwen3vl_8b_int8_convrot.safetensors"], vae: ["vae", "qwen_image_2.1_vae_bf16.safetensors"] },
    details: { family: "qwen-image", parameter_size: "7B", format: "comfyui", edit: true },
  },
  // FLUX.2 [klein] 4B (Black Forest Labs, Apache 2.0): distilled, a picture in 4 steps; edits from reference pictures too.
  // Stored at 8 bit (flux-2-klein-4b-fp8.safetensors, 3.9 GB, made from the official 7.75 GB file): loading the big one ran a 16 GB PC
  // out of memory ("paging file is too small"). Its text encoder is the same Qwen3-4B that Z-Image uses.
  "flux2-klein:comfyui": {
    files: { unet: ["diffusion_models", "flux-2-klein-4b-fp8.safetensors"], clip: ["text_encoders", "qwen_3_4b_fp8_mixed.safetensors"], vae: ["vae", "flux2-vae.safetensors"] },
    details: { family: "flux2", parameter_size: "4B", format: "comfyui", edit: true },
  },
  "omnigen2:comfyui": {
    files: { unet: ["unet", "omnigen2-fp32-q8_0.gguf"], clip: ["text_encoders", "qwen_2.5_vl_fp16.safetensors"], vae: ["vae", "ae.safetensors"] },
    details: { family: "omnigen2", parameter_size: "4B", format: "comfyui", edit: true },   // edit: takes reference pictures
  },
};
// and the 3D model: TRELLIS.2, a picture becomes a 3D model with PBR materials (threed.js)
const T3 = require("./threed");
MODELS[T3.NAME] = { files: T3.FILES, details: T3.DETAILS };
MODELS[T3.PIXAL.NAME] = { files: T3.PIXAL.FILES, details: T3.PIXAL.DETAILS };     // Pixal3D: shown once its own files are there
const is3d = (name) => !!(MODELS[name] && MODELS[name].details.threed);
// plus the picture and video models added by dropping a file into Settings → Models (comfyflows.js, modelsetup.js)
const flows = require("./comfyflows");
function syncCustom() {
  for (const k of Object.keys(MODELS)) if (MODELS[k].custom) delete MODELS[k];
  try { Object.assign(MODELS, flows.asModels(M)); } catch {}
}
syncCustom();
const QWEN = "qwen-image-2.1:comfyui", ZIMAGE = "z-image-turbo:comfyui";
// the default when a request names no (or an unknown) picture model: Z-Image Turbo when it is installed (it fits the graphics card whole, so it is
// much quicker), else Qwen-Image. Pictures that edit a picture are sent to a model that can edit by the website.
const defaultModel = () => (hasFiles(ZIMAGE) ? ZIMAGE : hasFiles(QWEN) ? QWEN : Object.keys(MODELS).find((n) => !is3d(n) && !MODELS[n].details.video && hasFiles(n)) || QWEN);
const hasPython = () => fs.existsSync(path.join(COMFY_DIR, "python_embeded", "python.exe"));
const hasFiles = (name) => Object.values(MODELS[name].files).every(([dir, f]) => fs.existsSync(M(dir, f)));
const installed = () => hasPython() && Object.keys(MODELS).some(hasFiles);
const isComfy = (model) => { syncCustom(); return Object.prototype.hasOwnProperty.call(MODELS, model); };
const up = () => fetch(COMFY + "/system_stats", { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);

// Shown in the model list like Ollama models; the ":comfyui" names make the website treat them as image models.
function models() {
  if (!hasPython()) return [];
  syncCustom();
  return Object.keys(MODELS).filter(hasFiles).map((name) => ({ name, model: name, size: 0, details: MODELS[name].details }));
}

let starting = null, child = null;
const alive = () => child && child.exitCode === null && !child.killed;
// what ComfyUI was started for: "3d" (TRELLIS.2) or "" (pictures, video, songs); the 3D model needs other memory settings
let startedFor = "";
// 3D (TRELLIS.2) is five models one after another (cut-out, vision, shape, texture, two decoders), and how much memory the texture
// stage needs depends on the object. --highvram turns ComfyUI's dynamic VRAM off: once the graphics card is full, Windows quietly moves
// the rest into the RAM and every step gets ~50-100× slower (23 minutes instead of 12 seconds for the colours, seen 2026-12-16 and
// 2026-12-18). Without it, dynamic VRAM watches the card's free memory (other programs' too) and moves models out before it fills up.
const VRAM_3D = (process.env.MOONBASE_3D_VRAM || "").split(/\s+/).filter(Boolean);
function ensureRunning(log, status = () => {}, kind = "") {
  if (global.albatrossHold && global.albatrossHold.comfy) return Promise.reject(new Error("ComfyUI is being moved to another drive (Settings → Storage). Try again when it is done."));
  if (starting) return starting;
  starting = (async () => {
    if (hasPython()) syncNodes(log);
    if (await up()) return;
    nodeKnown.clear();
    // still starting from an earlier request (from a slow disk this takes minutes): wait for it, don't start a second one
    if (!alive()) {
      log(kind === "3d" ? "Starting ComfyUI for 3D models…" : "Starting ComfyUI for image generation…");
      startedFor = kind;
      const out = fs.openSync(path.join(process.env.ALBATROSS_DATA || __dirname, "comfyui.log"), "a");
      child = spawn(path.join(COMFY_DIR, "python_embeded", "python.exe"),
        ["-s", path.join("ComfyUI", "main.py"), "--windows-standalone-build", "--listen", "127.0.0.1", "--port", new URL(COMFY).port || "8188", "--disable-auto-launch",
         // keep the image model and its text encoder on the graphics card between pictures: the text encoder is stored
         // in 8-bit (half the memory, barely any quality difference) so both fit in 12 GB and nothing gets swapped out
         ...(kind === "3d" ? VRAM_3D : ["--fp8_e4m3fn-text-enc", "--highvram"]),
         // pinning 6+ GB of RAM squeezes a 16 GB PC into swapping while a model loads
         // (don't add --disable-mmap: it reads whole model files into RAM first, which is far worse with 16 GB)
         "--disable-pinned-memory",
         // keep the loaded model between pictures: the default cache drops it whenever RAM runs low (always, with 16 GB),
         // and every picture then reloads ~10 GB from disk
         "--cache-classic",
         // small preview pictures while the picture is being drawn (the website shows them as it develops)
         "--preview-method", "latent2rgb"],
        { cwd: COMFY_DIR, detached: true, stdio: ["ignore", out, out], windowsHide: true });
      child.on("error", () => {});
      child.unref();
    }
    for (let i = 0; i < 600; i++) {
      if (await up()) { log("ComfyUI is running"); return; }
      if (i % 5 === 0) status(`Starting the picture engine… ${i ? i + " s" : ""}`.trim());
      if (child && !alive() && i > 5) throw new Error("ComfyUI stopped while starting (see host/comfyui.log)");
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("ComfyUI didn't start within 10 minutes (see host/comfyui.log)");
  })().finally(() => { starting = null; });
  return starting;
}

// ComfyUI's API format: Z-Image Turbo text-to-image, 8 steps, no negative prompt.
function zimageWorkflow({ prompt, width = 1024, height = 1024, steps = 8, seed }) {
  const F = MODELS["z-image-turbo:comfyui"].files;
  return {
    1: { class_type: "UNETLoader", inputs: { unet_name: F.unet[1], weight_dtype: "default" } },
    2: { class_type: "CLIPLoader", inputs: { clip_name: F.clip[1], type: "lumina2", device: "default" } },
    3: { class_type: "VAELoader", inputs: { vae_name: F.vae[1] } },
    4: { class_type: "CLIPTextEncode", inputs: { text: prompt, clip: ["2", 0] } },
    5: { class_type: "ConditioningZeroOut", inputs: { conditioning: ["4", 0] } },
    6: { class_type: "EmptySD3LatentImage", inputs: { width, height, batch_size: 1 } },
    7: { class_type: "ModelSamplingAuraFlow", inputs: { model: ["1", 0], shift: 3 } },
    8: { class_type: "KSampler", inputs: {
      model: ["7", 0], positive: ["4", 0], negative: ["5", 0], latent_image: ["6", 0],
      seed: Number.isFinite(seed) ? seed : crypto.randomInt(2 ** 47), steps, cfg: 1,
      sampler_name: "res_multistep", scheduler: "simple", denoise: 1,
    } },
    9: { class_type: "VAEDecode", inputs: { samples: ["8", 0], vae: ["3", 0] } },
    10: { class_type: "PreviewImage", inputs: { images: ["9", 0] } },
  };
}

// OmniGen2: text-to-image, or editing/combining up to 3 reference pictures (uploaded to ComfyUI first).
// With references it uses two guidance scales: one for the instruction, one for staying close to the pictures.
function omnigenWorkflow({ prompt, width = 1024, height = 1024, steps = 20, seed, refs = [] }) {
  const F = MODELS["omnigen2:comfyui"].files;
  const w = {
    1: { class_type: "UnetLoaderGGUF", inputs: { unet_name: F.unet[1] } },
    2: { class_type: "CLIPLoader", inputs: { clip_name: F.clip[1], type: "omnigen2", device: "default" } },
    3: { class_type: "VAELoader", inputs: { vae_name: F.vae[1] } },
    4: { class_type: "CLIPTextEncode", inputs: { text: prompt, clip: ["2", 0] } },
    5: { class_type: "CLIPTextEncode", inputs: { text: "blurry, low quality, distorted, deformed, watermark, text artifacts", clip: ["2", 0] } },
    6: { class_type: "EmptySD3LatentImage", inputs: { width, height, batch_size: 1 } },
  };
  const sd = Number.isFinite(seed) ? seed : crypto.randomInt(2 ** 47);
  if (!refs.length) {
    w[7] = { class_type: "KSampler", inputs: { model: ["1", 0], positive: ["4", 0], negative: ["5", 0], latent_image: ["6", 0], seed: sd, steps, cfg: 5, sampler_name: "euler", scheduler: "simple", denoise: 1 } };
    w[8] = { class_type: "VAEDecode", inputs: { samples: ["7", 0], vae: ["3", 0] } };
  } else {
    let pos = ["4", 0], neg = ["5", 0], id = 20;
    for (const name of refs) {
      const load = String(id++), scale = String(id++), enc = String(id++), rp = String(id++), rn = String(id++);
      w[load] = { class_type: "LoadImage", inputs: { image: name } };
      w[scale] = { class_type: "ImageScaleToTotalPixels", inputs: { image: [load, 0], upscale_method: "lanczos", megapixels: 1, resolution_steps: 16 } };
      w[enc] = { class_type: "VAEEncode", inputs: { pixels: [scale, 0], vae: ["3", 0] } };
      w[rp] = { class_type: "ReferenceLatent", inputs: { conditioning: pos, latent: [enc, 0] } };
      w[rn] = { class_type: "ReferenceLatent", inputs: { conditioning: neg, latent: [enc, 0] } };
      pos = [rp, 0]; neg = [rn, 0];
    }
    w[10] = { class_type: "DualCFGGuider", inputs: { model: ["1", 0], cond1: pos, cond2: neg, negative: ["5", 0], cfg_conds: 5, cfg_cond2_negative: 2, style: "regular" } };
    w[11] = { class_type: "RandomNoise", inputs: { noise_seed: sd } };
    w[12] = { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } };
    w[13] = { class_type: "BasicScheduler", inputs: { model: ["1", 0], scheduler: "simple", steps, denoise: 1 } };
    w[14] = { class_type: "SamplerCustomAdvanced", inputs: { noise: ["11", 0], guider: ["10", 0], sampler: ["12", 0], sigmas: ["13", 0], latent_image: ["6", 0] } };
    w[8] = { class_type: "VAEDecode", inputs: { samples: ["14", 0], vae: ["3", 0] } };
  }
  w[9] = { class_type: "PreviewImage", inputs: { images: ["8", 0] } };
  return w;
}

// FLUX.2 [klein], as in ComfyUI's own template: 4 steps, no CFG (BasicGuider), FLUX.2's own schedule for the picture size.
// Edits: every reference picture is scaled to about 1 megapixel and attached to the prompt with ReferenceLatent.
function fluxWorkflow({ prompt, width = 1024, height = 1024, steps = 4, seed, refs = [] }) {
  const F = MODELS["flux2-klein:comfyui"].files;
  const w = {
    1: { class_type: "UNETLoader", inputs: { unet_name: F.unet[1], weight_dtype: "default" } },
    2: { class_type: "CLIPLoader", inputs: { clip_name: F.clip[1], type: "flux2", device: "default" } },
    3: { class_type: "VAELoader", inputs: { vae_name: F.vae[1] } },
    4: { class_type: "CLIPTextEncode", inputs: { text: prompt, clip: ["2", 0] } },
    5: { class_type: "EmptyFlux2LatentImage", inputs: { width, height, batch_size: 1 } },
  };
  let pos = ["4", 0], id = 20;
  for (const name of refs) {
    const load = String(id++), scale = String(id++), enc = String(id++), ref = String(id++);
    w[load] = { class_type: "LoadImage", inputs: { image: name } };
    w[scale] = { class_type: "ImageScaleToTotalPixels", inputs: { image: [load, 0], upscale_method: "lanczos", megapixels: 1, resolution_steps: 16 } };
    w[enc] = { class_type: "VAEEncode", inputs: { pixels: [scale, 0], vae: ["3", 0] } };
    w[ref] = { class_type: "ReferenceLatent", inputs: { conditioning: pos, latent: [enc, 0] } };
    pos = [ref, 0];
  }
  w[10] = { class_type: "BasicGuider", inputs: { model: ["1", 0], conditioning: pos } };
  w[11] = { class_type: "RandomNoise", inputs: { noise_seed: Number.isFinite(seed) ? seed : crypto.randomInt(2 ** 47) } };
  w[12] = { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } };
  w[13] = { class_type: "Flux2Scheduler", inputs: { steps, width, height } };
  w[14] = { class_type: "SamplerCustomAdvanced", inputs: { noise: ["11", 0], guider: ["10", 0], sampler: ["12", 0], sigmas: ["13", 0], latent_image: ["5", 0] } };
  w[8] = { class_type: "VAEDecode", inputs: { samples: ["14", 0], vae: ["3", 0] } };
  w[9] = { class_type: "PreviewImage", inputs: { images: ["8", 0] } };
  return w;
}

// Qwen-Image 2.1, as in ComfyUI's own template: its text encoder (Qwen3-VL-8B) also reads the reference pictures,
// and hands out the conditioning and, for edits, a latent the size of the first reference. 25 steps, CFG 1.
function qwenWorkflow({ prompt, width = 1024, height = 1024, steps = 25, seed, refs = [] }) {
  const F = MODELS["qwen-image-2.1:comfyui"].files;
  const w = {
    1: { class_type: "UnetLoaderGGUF", inputs: { unet_name: F.unet[1] } },
    2: { class_type: "CLIPLoader", inputs: { clip_name: F.clip[1], type: "qwen_image", device: "default" } },
    3: { class_type: "VAELoader", inputs: { vae_name: F.vae[1] } },
    4: { class_type: "TextEncodeQwenImage21", inputs: { clip: ["2", 0], prompt, negative_prompt: "", vae: ["3", 0], resolution: 1024 } },
    5: { class_type: "EmptyLatentImage", inputs: { width, height, batch_size: 1 } },
  };
  refs.forEach((name, k) => { const id = String(20 + k); w[id] = { class_type: "LoadImage", inputs: { image: name } }; w[4].inputs[`images.image_${k + 1}`] = [id, 0]; });
  const sd = Number.isFinite(seed) ? seed : crypto.randomInt(2 ** 47);
  w[6] = { class_type: "KSampler", inputs: { model: ["1", 0], positive: ["4", 0], negative: ["4", 1], latent_image: refs.length ? ["4", 2] : ["5", 0], seed: sd, steps, cfg: 1, sampler_name: "euler", scheduler: "simple", denoise: 1 } };
  w[7] = { class_type: "VAEDecode", inputs: { samples: ["6", 0], vae: ["3", 0] } };
  w[9] = { class_type: "PreviewImage", inputs: { images: ["7", 0] } };
  return w;
}

// "Avoid" (Settings → Image): what a picture should not have, as a negative prompt, worked into any workflow after it is built.
//   - a negative that is already words (OmniGen2, SD, video models): the words are added to it
//   - none yet (Z-Image, Qwen-Image, FLUX: distilled, they run at CFG 1, where a negative does nothing): the words become one,
//     and CFG goes to 2 (2.5 for Qwen-Image), so they count; that is about twice the work for each step
//   - FLUX.2's guider without a negative: swapped for one with it
function applyAvoid(w, avoid) {
  avoid = String(avoid || "").replace(/\s+/g, " ").trim().slice(0, 800);
  if (!avoid) return w;
  let next = 900;
  const node = (ref) => (Array.isArray(ref) ? w[ref[0]] : null);
  const encoder = () => Object.values(w).find((n) => n.class_type === "CLIPTextEncode" && Array.isArray(n.inputs.clip));
  const words = (clip) => { const id = String(next++); w[id] = { class_type: "CLIPTextEncode", inputs: { text: avoid, clip } }; return [id, 0]; };
  for (const n of Object.values(w)) {
    if (n.class_type === "TextEncodeQwenImage21") n.inputs.negative_prompt = avoid;
    if (n.class_type === "KSampler" || n.class_type === "DualCFGGuider") {
      const neg = node(n.inputs.negative);
      if (!neg) continue;
      if (neg.class_type === "CLIPTextEncode") { neg.inputs.text = [neg.inputs.text, avoid].filter(Boolean).join(", "); continue; }
      if (neg.class_type === "TextEncodeQwenImage21") { if (n.inputs.cfg <= 1) n.inputs.cfg = 2.5; continue; }
      if (neg.class_type === "ConditioningZeroOut") {
        const src = node(neg.inputs.conditioning), clip = src && src.inputs.clip || encoder()?.inputs.clip;
        if (!clip) continue;
        n.inputs.negative = words(clip);
        if (n.class_type === "KSampler" && n.inputs.cfg <= 1) n.inputs.cfg = 2;
      }
    }
  }
  for (const [id, n] of Object.entries(w)) {
    if (n.class_type !== "BasicGuider") continue;
    const clip = encoder()?.inputs.clip; if (!clip) continue;
    w[id] = { class_type: "CFGGuider", inputs: { model: n.inputs.model, positive: n.inputs.conditioning, negative: words(clip), cfg: 2 } };
  }
  return w;
}

// Reference pictures from the website (base64) go to ComfyUI's input folder; returns their names there.
async function uploadRefs(images) {
  const names = [];
  for (const b64 of (images || []).slice(0, 3)) {
    const buf = Buffer.from(String(b64).replace(/^data:[^,]+,/, ""), "base64");
    if (!buf.length || buf.length > 25e6) continue;
    const fd = new FormData();
    fd.append("image", new Blob([buf], { type: "image/png" }), "albatross-" + crypto.randomUUID() + ".png");
    fd.append("overwrite", "true");
    const r = await fetch(COMFY + "/upload/image", { method: "POST", body: fd });
    if (!r.ok) throw new Error("Couldn't hand the picture to ComfyUI (" + r.status + ")");
    names.push((await r.json()).name);
  }
  return names;
}

// Runs one image and reports progress like Ollama does: {completed,total} lines, then {image, done:true}.
// The image model stays loaded between pictures for a time frame (Settings → Image → Keep loaded, 10 min by default): pictures
// inside it start drawing right away. Once nothing was drawn for longer than that, ComfyUI is shut down completely (its RAM and
// graphics memory are free again) and the next picture loads it fresh. A run that goes quiet for minutes, or runs out of memory,
// is stopped, ComfyUI restarted, and tried once more.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEEP_FILE = path.join(process.env.LOCALAPPDATA || path.join(require("os").homedir(), "AppData", "Local"), "Albatross", "image-keep.json");
let keepMs = (() => { try { const m = Number(JSON.parse(fs.readFileSync(KEEP_FILE, "utf8")).minutes); return m > 0 ? m * 60e3 : 10 * 60e3; } catch { return 10 * 60e3; } })();
let lastUsed = 0, busy = 0;
// minutes the image model stays loaded after the last picture (1 to 24 h); the website sends it with every picture
function setKeep(minutes) {
  const m = Math.min(1440, Math.max(1, Math.round(Number(minutes) || 0)));
  if (!m || m * 60e3 === keepMs) return;
  keepMs = m * 60e3;
  try { fs.mkdirSync(path.dirname(KEEP_FILE), { recursive: true }); fs.writeFileSync(KEEP_FILE, JSON.stringify({ minutes: m })); } catch {}
}
const keepMinutes = () => Math.round(keepMs / 60e3);
const expired = () => lastUsed && Date.now() - lastUsed > keepMs;
async function killComfy() {
  if (process.platform === "win32") await ps(`${COMFY_PROC} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`);
  else if (child) try { child.kill(); } catch {}
  child = null; loaded = false; lastUsed = 0; nodeKnown.clear();
  for (let i = 0; i < 30 && (await up()); i++) await sleep(500);
}
async function queueBusy() { try { const q = await (await fetch(COMFY + "/queue")).json(); return !!(q.queue_running?.length || q.queue_pending?.length); } catch { return true; } }
// out of the time frame: unload completely (checked every 20 s)
let idleLog = () => {};
setInterval(async () => {
  if (busy || warmingUp || !expired() || !(await up()) || (await queueBusy())) return;
  const mins = keepMinutes();
  await killComfy();
  idleLog(`Unloaded the image model completely after ${mins} min without pictures (the next picture loads it fresh)`);
}, 20e3).unref();
async function generate(body, emit, signal, log) {
  idleLog = log;
  if (body.keepMinutes) setKeep(body.keepMinutes);
  const name = isComfy(body.model) ? body.model : defaultModel();
  if (is3d(name) && body.warm) { emit({ model: name, done: true }); return; }      // nothing to warm up: it loads with its first picture
  // text to 3D: a picture first (the picture model asked for, or the default one), then the 3D model from it
  if (is3d(name) && !(body.images || []).length) {
    if (!String(body.prompt || "").trim()) throw new Error("Give the 3D model a picture, or describe what to make");
    const pic = isComfy(body.pictureModel) && !is3d(body.pictureModel) ? body.pictureModel : defaultModel();
    let img = "";
    const prompt = String(body.prompt).trim() + ", a single object, whole and centred, plain light grey background, soft even studio light, no shadow on the ground, product photo";
    await generate({ model: pic, prompt, negative: body.negative, width: 1024, height: 1024, keepMinutes: body.keepMinutes, _space: body._space, seed: body.seed }, (o) => {
      if (o.done) { img = o.image || ""; if (img) emit({ model: name, preview: img, mime: o.mime || "image/png", status: "The picture is ready: now the 3D model", done: false }); return; }
      emit({ ...o, model: name, status: o.status ? "Picture: " + o.status : o.total ? "Drawing the picture first" : o.status, done: false });
    }, signal, log);
    if (!img) throw new Error("The picture for the 3D model didn't come out");
    body = { ...body, images: [img], fromPrompt: true };
  }
  busy++;
  try {
    // out of the time frame, or another picture model than last time (it has to come from disk anyway, and the old one would
    // stay in the RAM next to it): start from a fresh ComfyUI
    const kind = is3d(name) ? "3d" : "";
    if ((expired() || (lastModel && lastModel !== name && loaded) || startedFor !== kind) && (await up()) && !(await queueBusy())) {
      log(expired() ? `More than ${keepMinutes()} min since the last picture: loading ${name.split(":")[0]} fresh` : `Switching to ${name.split(":")[0]}: restarting ComfyUI so the old model leaves the memory`);
      emit({ model: body.model, status: "Restarting the picture engine…", done: false });
      await killComfy();
    }
    try { await generateOnce(body, emit, signal, log); }
    catch (e) {
      const noMemory = /paging file|os error 1455|out of memory|allocate/i.test(e.message);
      if (!(e.stalled || noMemory || /Lost connection to ComfyUI/.test(e.message)) || signal?.aborted) throw e;
      log(noMemory ? "ComfyUI ran out of memory: restarting it and trying again" : "ComfyUI hung: restarting it and trying again");
      emit({ model: body.model, status: noMemory ? "Making room in memory, restarting the picture engine…" : "The picture engine hung, restarting it…", done: false });
      await killComfy();
      await generateOnce(body, emit, signal, log);
    }
  } finally { busy--; lastUsed = Date.now(); }
}
async function generateOnce(body, emit, signal, log) {
  const name = isComfy(body.model) ? body.model : defaultModel();
  if (!hasPython() || !hasFiles(name)) throw new Error(`${name} isn't fully installed on this PC`);
  const t0 = Date.now();
  const status = (text) => emit({ model: name, status: text, done: false });
  await ensureRunning(log, status, is3d(name) ? "3d" : "");
  const clamp = (v, lo, hi, d) => Math.min(hi, Math.max(lo, Math.round(Number(v) || d)));
  const opts = {
    prompt: String(body.prompt || ""),
    width: clamp(body.width, 256, 2048, 1024) & ~15,
    height: clamp(body.height, 256, 2048, 1024) & ~15,
    steps: MODELS[name].custom && !body.steps ? undefined : clamp(body.steps, 1, 50, name.startsWith("qwen-image") ? 25 : name.startsWith("omnigen2") ? 20 : name.startsWith("flux2") ? 4 : 8),
    seed: body.seed === undefined ? undefined : Number(body.seed),
    frames: body.frames ? clamp(body.frames, 5, 161, 73) : undefined,
  };
  const clientId = crypto.randomUUID();
  const ws = new WebSocket(COMFY.replace(/^http/, "ws") + "/ws?clientId=" + clientId);
  await new Promise((ok, fail) => { ws.once("open", ok); ws.once("error", fail); });
  try {
    loaded = true; lastModel = name;
    const threeD = is3d(name);
    const refs = MODELS[name].details.edit || threeD ? await uploadRefs(threeD ? (body.images || []).slice(0, 1) : body.images) : [];
    if (threeD && !refs.length) throw new Error("The 3D model needs a picture to start from");
    if (refs.length) log(threeD ? `${name.split(":")[0]}: a 3D model from the picture` : `${name.split(":")[0]}: editing with ${refs.length} reference picture${refs.length > 1 ? "s" : ""}`);
    const wf = threeD ? T3.workflow({ image: refs[0], quality: body.quality, seed: opts.seed, strength: body.strength, model: name, project: name === T3.PIXAL.NAME && body.project !== false && await hasNode(T3.PROJECT_NODE), skin: await hasNode(T3.SKIN_NODE), live: await hasNode(T3.LIVE_NODE) }) : (body.warm ? (x) => x : (x) => applyAvoid(x, body.negative))( MODELS[name].custom ? flows.workflow(MODELS[name], { ...opts, refs }) : name.startsWith("qwen-image") ? qwenWorkflow({ ...opts, refs }) : name.startsWith("flux2") ? fluxWorkflow({ ...opts, refs }) : name.startsWith("omnigen2") ? omnigenWorkflow({ ...opts, refs }) : zimageWorkflow(opts));
    const r = await fetch(COMFY + "/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: wf, client_id: clientId }) });
    const j = await r.json();
    if (!r.ok || !j.prompt_id) throw new Error(j.error?.message || JSON.stringify(j.node_errors || j).slice(0, 300));
    const id = j.prompt_id;
    let drawing = false, last = Date.now(), dog;
    // ComfyUI's copy of a file it saved (the 3D models are kept elsewhere): deleted
    const dropOutput = (f) => { try { if (f && f.type === "output" && !/[\\/]|\.\./.test(f.filename) && /^[\w-]*$/.test(f.subfolder || "")) fs.rmSync(path.join(COMFY_DIR, "ComfyUI", "output", f.subfolder || "", f.filename), { force: true }); } catch {} };
    const sendPreview3d = async (out) => {
      try {
        const f = Object.values(out || {}).flat().find((x) => x && /\.glb$/i.test(x.filename || ""));
        if (!f) return;
        const buf = Buffer.from(await (await fetch(COMFY + "/view?" + new URLSearchParams({ filename: f.filename, subfolder: f.subfolder || "", type: f.type || "output" }))).arrayBuffer());
        dropOutput(f);
        if (buf.length < 8e6) emit({ model: name, preview3d: buf.toString("base64"), done: false });
      } catch {}
    };
    const beat = setInterval(() => { if (!drawing) status(`Loading ${name.split(":")[0]} from disk… ${Math.round((Date.now() - t0) / 1000)} s`); }, 3000);
    // stopping: take this request out of the queue, and interrupt ComfyUI only if this one is what it is working on now
    // (a plain /interrupt stops whatever runs: a cancelled picture waiting behind a 3D model would end the 3D model)
    const onAbort = async () => {
      fetch(COMFY + "/queue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ delete: [id] }) }).catch(() => {});
      try {
        const q = await (await fetch(COMFY + "/queue")).json();
        if ((q.queue_running || []).some((x) => x[1] === id)) await fetch(COMFY + "/interrupt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt_id: id }) });
      } catch {}
    };
    signal?.addEventListener("abort", onAbort);
    try {
      await new Promise((ok, fail) => {
        let lastPreview = 0;
        // silent too long: given up on, unless (3D) ComfyUI still answers and is working on this one. A 3D step can run for
        // many minutes without a word (the texture bake on a busy PC: 17 minutes on 2026-12-19, and the finished model was thrown away)
        let asking = false;
        const giveUp = () => { fetch(COMFY + "/interrupt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt_id: id }) }).catch(() => {}); fail(Object.assign(new Error("ComfyUI stopped responding"), { stalled: true })); };
        dog = setInterval(() => {
          if (asking || Date.now() - last <= (threeD ? 900000 : drawing ? 150000 : 420000)) return;
          if (!threeD || Date.now() - t0 > 3600000) return giveUp();
          asking = true;
          fetch(COMFY + "/queue", { signal: AbortSignal.timeout(10000) }).then((r) => r.json())
            .then((q) => { if ((q.queue_running || []).some((x) => x[1] === id)) last = Date.now(); else giveUp(); }, giveUp)
            .finally(() => { asking = false; });
        }, 5000);
        ws.on("message", (raw, isBinary) => {
          last = Date.now();
          if (isBinary && threeD) return;     // (3D stages have no picture to preview)
          if (isBinary) {      // a live preview of the picture being drawn: 4 bytes type (1), 4 bytes format (1 = JPEG, 2 = PNG), then the image
            const b = Buffer.isBuffer(raw) ? raw : Buffer.concat([].concat(raw));
            if (b.length > 8 && b.readUInt32BE(0) === 1 && Date.now() - lastPreview > 350) {
              lastPreview = Date.now();
              emit({ model: name, preview: b.subarray(8).toString("base64"), mime: b.readUInt32BE(4) === 2 ? "image/png" : "image/jpeg", done: false });
            }
            return;
          }
          let m; try { m = JSON.parse(raw); } catch { return; }
          if (m.data?.prompt_id && m.data.prompt_id !== id) return;
          if (m.type === "progress") drawing = true;
          if (threeD && m.type === "executing" && m.data.node && T3.STAGE[m.data.node]) { drawing = true; const [stage, words] = T3.STAGE[m.data.node]; emit({ model: name, status: words, stage, done: false }); }
          // the real cut-out and rough structure (AlbatrossLivePreview), then the shape as light GLBs: each sent along as soon as it is there
          if (threeD && m.type === "executed") {
            if (T3.PREVIEW_NODES.includes(String(m.data.node))) sendPreview3d(m.data.output);
            const live = m.data.output?.albatross?.[0];
            if (live) try { const { cutout, voxels } = JSON.parse(live); emit({ model: name, cutout, voxels, done: false }); } catch {}
          }
          if (m.type === "progress") emit({ model: name, completed: m.data.value, total: m.data.max, done: false });
          else if (m.type === "execution_error") fail(new Error(m.data.exception_message || "ComfyUI error"));
          else if (m.type === "execution_interrupted") fail(Object.assign(new Error("Stopped"), { name: "AbortError" }));
          else if (m.type === "executing" && m.data.node === null) ok();
          else if (m.type === "execution_success") ok();
        });
        ws.on("close", () => fail(new Error("Lost connection to ComfyUI")));
        signal?.addEventListener("abort", () => fail(Object.assign(new Error("Stopped"), { name: "AbortError" })));
      });
    } finally { signal?.removeEventListener("abort", onAbort); clearInterval(beat); clearInterval(dog); }
    // ComfyUI says "finished" a moment before it files the result in its history: ask again for a few seconds
    // a video model gives an animated picture (for the chat) and a WebM video (kept on the PC)
    let img = null, vid = null;
    if (threeD) {
      let glb = null;
      for (let i = 0; i < 40 && !glb; i++) {
        const hist = (await (await fetch(COMFY + "/history/" + id)).json())[id];
        glb = Object.values(hist?.outputs || {}).flatMap((o) => Object.values(o).flat()).find((x) => x && typeof x.filename === "string" && /\.glb$/i.test(x.filename) && !/preview/i.test(x.filename));
        if (!glb) await sleep(250);
      }
      if (!glb) throw new Error("ComfyUI didn't return a 3D model");
      const buf = Buffer.from(await (await fetch(COMFY + "/view?" + new URLSearchParams({ filename: glb.filename, subfolder: glb.subfolder || "", type: glb.type || "output" }))).arrayBuffer());
      dropOutput(glb);           // it is kept in 3D Models: ComfyUI's own copy would only fill the disk
      const sp = require("./spaces"), space = typeof body._space === "string" && /^((Guests|Accounts)([\\/][A-Za-z0-9_-]{1,128})?)?$/.test(body._space) ? body._space : sp.current();
      const file = T3.keep(buf, space, String(body.tag || body.prompt || "model"));
      log(`3D model ready: ${file.rel} (${(buf.length / 1e6).toFixed(1)} MB, ${Math.round((Date.now() - t0) / 1000)} s)`);
      const pic = String((body.images || [])[0] || "").replace(/^data:[^,]+,/, "");
      emit({ model: name, image: pic, mime: "image/png", model3d: file, pcFile: { ...file, path: undefined }, done: true });
      return;
    }
    for (let i = 0; i < 40 && !img; i++) {
      const hist = (await (await fetch(COMFY + "/history/" + id)).json())[id];
      const outs = Object.values(hist?.outputs || {}).flatMap((o) => Object.values(o).flat()).filter((x) => x && typeof x.filename === "string");
      img = outs.find((x) => /\.webp$/i.test(x.filename)) || outs.find((x) => /\.(png|jpe?g)$/i.test(x.filename));
      vid = outs.find((x) => /\.(webm|mp4)$/i.test(x.filename)) || null;
      if (!img) await new Promise((r) => setTimeout(r, 250));
    }
    if (!img) throw new Error("ComfyUI didn't return an image");
    const view = async (f) => Buffer.from(await (await fetch(COMFY + "/view?" + new URLSearchParams({ filename: f.filename, subfolder: f.subfolder || "", type: f.type || "temp" }))).arrayBuffer());
    const png = await view(img), ext = path.extname(img.filename).toLowerCase() || ".png";
    const video = vid && !body.warm ? await view(vid).catch(() => null) : null;
    // keep a copy on this PC too (Downloads\Albatross\Pictures), so the PC files menu and the Agent can use it
    let pcFile = null;
    try {
      const sp = require("./spaces"), space = typeof body._space === "string" && /^((Guests|Accounts)([\\/][A-Za-z0-9_-]{1,128})?)?$/.test(body._space) ? body._space : sp.current();
      const dir = path.join(sp.baseOf(space), "Pictures");
      fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19), tag = String(name).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 24);
      const keep = video || png, kext = video ? path.extname(vid.filename).toLowerCase() : ext;
      const fname = `${stamp}-${tag}${kext}`, fullPath = path.join(dir, fname);
      if (!body.warm) fs.writeFileSync(fullPath, keep);
      pcFile = body.warm ? null : { kind: video ? "video" : "image", name: fname, path: fullPath, rel: "Pictures/" + fname, size: keep.length, prompt: String(opts?.prompt || "").slice(0, 240), model: name };
    } catch {}
    emit({ model: name, image: png.toString("base64"), mime: ext === ".webp" ? "image/webp" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png", video: !!MODELS[name].details.video, pcFile, done: true });
  } finally { ws.close(); }
}

// A ComfyUI started with older settings (by an earlier version of the host) is stopped while it's idle,
// so the next picture starts it with the current ones.
const FLAGS = ["--disable-pinned-memory", "--cache-classic", "--preview-method"], NOT = ["--disable-mmap"];
const ps = (cmd) => new Promise((res) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd],
  { windowsHide: true, timeout: 15000 }, (e, out) => res(String(out || "").trim())));
const COMFY_PROC = "Get-CimInstance Win32_Process -Filter \"name='python.exe'\" | Where-Object { $_.CommandLine -like '*ComfyUI*main.py*' }";

// Albatross's own nodes (host/comfy_nodes/<add-on>, e.g. the picture projection for 3D models): copied into ComfyUI's
// custom_nodes when they differ, so a changed one has a newer date and retireOutdated restarts ComfyUI to load it.
function syncNodes(log = () => {}) {
  const src = path.join(__dirname, "comfy_nodes");
  try {
    for (const a of fs.readdirSync(src, { withFileTypes: true })) {
      if (!a.isDirectory()) continue;
      const to = path.join(COMFY_DIR, "ComfyUI", "custom_nodes", a.name);
      for (const f of fs.readdirSync(path.join(src, a.name))) {
        if (!f.endsWith(".py")) continue;
        const buf = fs.readFileSync(path.join(src, a.name, f));
        let old = null; try { old = fs.readFileSync(path.join(to, f)); } catch {}
        if (old && old.equals(buf)) continue;
        fs.mkdirSync(to, { recursive: true }); fs.writeFileSync(path.join(to, f), buf);
        log(`ComfyUI add-on ${a.name} updated`);
      }
    }
  } catch {}
}
// Is this node there in the running ComfyUI? (asked once per start; an add-on copied after the start isn't loaded yet)
const nodeKnown = new Map();
async function hasNode(type) {
  if (nodeKnown.has(type)) return nodeKnown.get(type);
  let ok = false; try { const j = await (await fetch(COMFY + "/object_info/" + type, { signal: AbortSignal.timeout(5000) })).json(); ok = !!j[type]; } catch {}
  nodeKnown.set(type, ok); return ok;
}

// Newest change to an add-on's own code (custom_nodes/<add-on>/*.py), so a patched add-on gets picked up.
function addonsChanged() {
  let newest = 0;
  const dir = path.join(COMFY_DIR, "ComfyUI", "custom_nodes");
  try {
    for (const a of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!a.isDirectory()) continue;
      for (const f of fs.readdirSync(path.join(dir, a.name))) if (f.endsWith(".py")) newest = Math.max(newest, fs.statSync(path.join(dir, a.name, f)).mtimeMs);
    }
  } catch {}
  return newest;
}

async function retireOutdated(log) {
  if (hasPython()) syncNodes(log);
  if (process.platform !== "win32" || !(await up())) return;
  try {
    const argv = (await (await fetch(COMFY + "/system_stats")).json()).system?.argv || [];
    const flagsOk = FLAGS.every((f) => argv.includes(f)) && !NOT.some((f) => argv.includes(f));
    const started = Date.parse(await ps(`(${COMFY_PROC} | Select-Object -First 1).CreationDate.ToString('o')`));
    const addonsOk = !Number.isFinite(started) || addonsChanged() < started;
    if (flagsOk && addonsOk) return;
    const q = await (await fetch(COMFY + "/queue")).json();
    if (q.queue_running?.length || q.queue_pending?.length) return;
    await ps(`${COMFY_PROC} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`);
    nodeKnown.clear();
    log(flagsOk ? "Restarted ComfyUI so it picks up its updated add-ons (it starts again with the next picture)"
      : "Restarted ComfyUI with faster loading settings (it starts again with the next picture)");
  } catch {}
}

// Loads a model ahead of time (the website asks when you pick a picture model): a tiny 1-step picture
// pulls everything from disk onto the graphics card, so the real one starts drawing right away.
let warmingUp = null;
function warm(model, log) {
  if (warmingUp || (loaded && lastModel === model)) return;
  log(`Getting ${model} ready`);
  warmingUp = generate({ model, prompt: "a plain grey background", width: 256, height: 256, steps: 1, frames: 5, warm: true }, () => {}, null, log)
    .then(() => log(`${model} is ready`), (e) => log(`Couldn't get ${model} ready: ${e.message}`))
    .finally(() => { warmingUp = null; });
}

// Frees ComfyUI's GPU memory completely (the "Free GPU memory" buttons): the models leave the graphics card and the RAM,
// so the next picture loads from disk. Does nothing if it isn't running.
// Returns true if it had made an image since the last free (so there's something worth reporting).
let loaded = false, lastModel = "";
async function free() {
  if (!(await up())) return false;
  await fetch(COMFY + "/free", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ unload_models: true, free_memory: true }) }).catch(() => {});
  const was = loaded;
  loaded = false; lastUsed = 0;
  return was;
}
// Makes room on the graphics card for a text model without losing the time frame: the image model only moves off the card
// (it stays in ComfyUI's memory), so the next picture inside the time frame is back on the card in seconds, not loaded from disk.
async function release() {
  if (!loaded || !(await up()) || busy) return false;
  await fetch(COMFY + "/free", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ unload_models: true }) }).catch(() => {});
  return true;
}
const state = () => ({ loaded, model: lastModel, keepMinutes: keepMinutes(), idleFor: lastUsed ? Date.now() - lastUsed : 0, busy: busy > 0 });

// Size of the model files ComfyUI loads, for the loading percentage.
function bytes(model) {
  const m = MODELS[model] || MODELS[defaultModel()];
  let t = 0;
  for (const [dir, f] of Object.values(m.files)) { try { t += fs.statSync(M(dir, f)).size; } catch {} }
  return t;
}

// ---------- Songs: ACE-Step (Apache-2.0), a 3.5B model that makes whole songs, with vocals, from style tags and lyrics ----------
// Needs one file: models/checkpoints/ace_step_v1_3.5b.safetensors (7.7 GB, Comfy-Org/ACE-Step_ComfyUI_repackaged). The song is made with
// ComfyUI's own ACE-Step nodes and kept as an MP3 in <LocalAppData>\Albatross\songs, which the app plays from /song/<file>.
// The graphics card holds one model family at a time, so ComfyUI restarts when you switch between pictures and songs.
const os = require("os");
const SONG_CKPT = ["checkpoints", "ace_step_v1_3.5b.safetensors"];
const SONG_DIR = process.env.ALB_SONG_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Albatross", "songs");
const songInstalled = () => hasPython() && fs.existsSync(M(...SONG_CKPT)) && fs.statSync(M(...SONG_CKPT)).size > 7e9;
const songState = { running: false, status: "", completed: 0, total: 0, error: "" };
function songWorkflow({ tags, lyrics, seconds, seed, steps }) {
  return {
    1: { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: SONG_CKPT[1] } },
    2: { class_type: "TextEncodeAceStepAudio", inputs: { clip: ["1", 1], tags, lyrics, lyrics_strength: 1.0 } },
    3: { class_type: "ConditioningZeroOut", inputs: { conditioning: ["2", 0] } },
    4: { class_type: "EmptyAceStepLatentAudio", inputs: { seconds, batch_size: 1 } },
    5: { class_type: "ModelSamplingSD3", inputs: { model: ["1", 0], shift: 5.0 } },
    6: { class_type: "KSampler", inputs: { model: ["5", 0], seed, steps, cfg: 5.0, sampler_name: "euler", scheduler: "simple", positive: ["2", 0], negative: ["3", 0], latent_image: ["4", 0], denoise: 1.0 } },
    7: { class_type: "VAEDecodeAudio", inputs: { samples: ["6", 0], vae: ["1", 2] } },
    8: { class_type: "SaveAudioMP3", inputs: { audio: ["7", 0], filename_prefix: "audio/albatross", quality: "320k" } },
  };
}
async function makeSong(body, log = () => {}, signal) {
  if (!songInstalled()) throw new Error("The song model (ACE-Step) isn't installed on this PC");
  if (songState.running) throw new Error("A song is already being made: wait until it is done");
  const tags = String(body.tags || "").trim().slice(0, 600), lyrics = String(body.lyrics || "").trim().slice(0, 4000) || "[instrumental]";
  if (!tags) throw new Error("Describe the style first (like: pop, upbeat, female vocals, piano)");
  const seconds = Math.min(180, Math.max(10, Math.round(Number(body.seconds) || 60))), steps = Math.min(60, Math.max(20, Math.round(Number(body.steps) || 50)));
  const seed = body.seed === undefined ? Math.floor(Math.random() * 2 ** 31) : Number(body.seed);
  Object.assign(songState, { running: true, status: "Starting…", completed: 0, total: steps, error: "" });
  busy++;
  const t0 = Date.now();
  try {
    if (lastModel && lastModel !== "ace-step" && loaded && (await up()) && !(await queueBusy())) {
      songState.status = "Making room: restarting the picture engine…"; log("Switching from pictures to songs: restarting ComfyUI so the picture model leaves the memory");
      await killComfy();
    }
    await ensureRunning(log, (t) => { songState.status = t; });
    const clientId = crypto.randomUUID(), ws = new WebSocket(COMFY.replace(/^http/, "ws") + "/ws?clientId=" + clientId);
    await new Promise((ok, fail) => { ws.once("open", ok); ws.once("error", fail); });
    try {
      loaded = true; lastModel = "ace-step";
      const r = await fetch(COMFY + "/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: songWorkflow({ tags, lyrics, seconds, seed, steps }), client_id: clientId }) });
      const j = await r.json();
      if (!r.ok || !j.prompt_id) throw new Error(j.error?.message || JSON.stringify(j.node_errors || j).slice(0, 300));
      const id = j.prompt_id; let drawing = false, last = Date.now(), dog;
      const beat = setInterval(() => { if (!drawing) songState.status = `Loading the song model from disk… ${Math.round((Date.now() - t0) / 1000)} s`; }, 2000);
      const stop = () => { fetch(COMFY + "/queue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ delete: [id] }) }).catch(() => {}); fetch(COMFY + "/interrupt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt_id: id }) }).catch(() => {}); };
      signal?.addEventListener("abort", stop);
      try {
        await new Promise((ok, fail) => {
          dog = setInterval(() => { if (Date.now() - last > (drawing ? 180000 : 480000)) { stop(); fail(new Error("ComfyUI stopped responding")); } }, 5000);
          ws.on("message", (raw, isBinary) => {
            last = Date.now(); if (isBinary) return;
            let m; try { m = JSON.parse(raw); } catch { return; }
            if (m.data?.prompt_id && m.data.prompt_id !== id) return;
            if (m.type === "progress") { drawing = true; songState.completed = m.data.value; songState.total = m.data.max; songState.status = `Composing and singing… ${m.data.value} of ${m.data.max}`; }
            else if (m.type === "execution_error") fail(new Error(m.data.exception_message || "ComfyUI error"));
            else if (m.type === "execution_interrupted") fail(Object.assign(new Error("Stopped"), { name: "AbortError" }));
            else if ((m.type === "executing" && m.data.node === null) || m.type === "execution_success") ok();
          });
          ws.on("close", () => fail(new Error("Lost connection to ComfyUI")));
          signal?.addEventListener("abort", () => fail(Object.assign(new Error("Stopped"), { name: "AbortError" })));
        });
      } finally { signal?.removeEventListener("abort", stop); clearInterval(beat); clearInterval(dog); }
      songState.status = "Saving the song…";
      let out = null;
      for (let i = 0; i < 40 && !out; i++) {
        const hist = (await (await fetch(COMFY + "/history/" + id)).json())[id];
        out = Object.values(hist?.outputs || {}).flatMap((o) => o.audio || [])[0];
        if (!out) await new Promise((r2) => setTimeout(r2, 250));
      }
      if (!out) throw new Error("ComfyUI didn't return a song");
      const src = path.join(COMFY_DIR, "ComfyUI", out.type === "temp" ? "temp" : "output", out.subfolder || "", out.filename);
      fs.mkdirSync(SONG_DIR, { recursive: true });
      const slug = tags.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "song";
      const file = `${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}-${slug}.mp3`;
      fs.copyFileSync(src, path.join(SONG_DIR, file));
      log(`Song made in ${Math.round((Date.now() - t0) / 1000)} s (${seconds} s of music)`);
      return { file, url: "/song/" + file, seconds, took: Math.round((Date.now() - t0) / 1000), seed };
    } finally { try { ws.close(); } catch {} }
  } catch (e) { songState.error = e.message; throw e; }
  finally { busy--; lastUsed = Date.now(); songState.running = false; songState.status = ""; }
}
// GET /song/<file>: the finished songs (only files this module made)
function serveSong(req, res, file) {
  const f = path.join(SONG_DIR, file);
  if (!/^[0-9]{14}-[a-z0-9-]{1,30}\.mp3$/.test(file) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return true; }
  res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": fs.statSync(f).size, "Cache-Control": "max-age=86400" });
  fs.createReadStream(f).pipe(res); return true;
}
// the song model on a PC that doesn't have it yet: one click in Settings → Tools → Music. 7.7 GB, so it resumes where it stopped
// (the .part file stays when the connection drops: press Download again and it continues).
const SONG_URL = "https://huggingface.co/Comfy-Org/ACE-Step_ComfyUI_repackaged/resolve/main/all_in_one/ace_step_v1_3.5b.safetensors";
const SONG_MIN = 7.6e9, songDl = { running: false, got: 0, total: 0, error: "" };
function fetchResumable(url, dest, minBytes, st, done) {
  const lib = url.startsWith("http:") ? require("http") : require("https"), part = dest + ".part";
  const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
  Object.assign(st, { running: true, got: have, total: minBytes, error: "" });
  const stop = (msg) => { st.running = false; st.error = msg; done && done(new Error(msg)); };
  const finish = () => {
    let size = 0; try { size = fs.statSync(part).size; } catch {}
    if (size < minBytes) return stop("The download was cut off. Press Download again to continue where it stopped.");
    try { fs.renameSync(part, dest); } catch (e) { return stop(e.message); }
    st.running = false; done && done(null);
  };
  const get = (u, hops) => lib.get(u, { headers: { "User-Agent": "Albatross-Desktop", ...(have ? { Range: "bytes=" + have + "-" } : {}) } }, (res) => {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 8) { res.resume(); return get(new URL(res.headers.location, u).href, hops + 1); }
    if (res.statusCode === 416) { res.resume(); return finish(); }                       // the file is already complete
    if (res.statusCode !== 200 && res.statusCode !== 206) { res.resume(); return stop("The download failed (" + res.statusCode + ")"); }
    const resumed = res.statusCode === 206, start = resumed ? have : 0, len = Number(res.headers["content-length"]) || 0;
    st.got = start; st.total = len ? start + len : minBytes;
    const out = fs.createWriteStream(part, { flags: resumed ? "a" : "w" });
    res.on("data", (c) => { st.got += c.length; });
    res.pipe(out);
    out.on("finish", () => out.close(finish));
    out.on("error", (e) => stop(e.message));
    res.on("error", () => {}); res.on("close", () => { if (!res.complete) { out.end(); } });
  }).on("error", (e) => stop(e.message));
  get(url, 0);
}
function songDownload(note) {
  if (songInstalled()) return;
  if (!hasPython()) throw new Error("ComfyUI (the picture engine) isn't on this PC, and the song model runs inside it");
  if (songDl.running) return;
  const dir = M("checkpoints"); fs.mkdirSync(dir, { recursive: true });
  try { const f = fs.statfsSync(dir); if (f.bavail * f.bsize < 10e9) throw new Error("Not enough free disk space: the song model needs about 8 GB"); } catch (e) { if (/disk space/.test(e.message)) throw e; }
  fetchResumable(SONG_URL, M(...SONG_CKPT), SONG_MIN, songDl, (err) => { if (!err) note && note("Music: downloaded the song model (ACE-Step)"); });
}
async function songHandle(p, body) {
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  try {
    if (p === "/agent/music/status") return [200, { installed: songInstalled(), model: "ACE-Step 3.5B", sizeBytes: 7699743341, hasComfy: hasPython(), download: { ...songDl }, ...songState }];
    if (p === "/agent/music/get") { songDownload((t) => console.log("[song] " + t)); return [200, { started: true }]; }
    if (p === "/agent/music/remove") {
      if (songDl.running || songState.running) throw new Error("It is busy: wait until it is done");
      if (lastModel === "ace-step" && (await up())) await killComfy();               // the model is in memory: let go of it first
      try { fs.unlinkSync(M(...SONG_CKPT)); } catch {}
      return [200, { removed: true }];
    }
    if (p === "/agent/music/song") return [200, await makeSong(j, (t) => console.log("[song] " + t))];
  } catch (e) { return [400, { error: e.message }]; }
  return [404, { error: "Unknown music request" }];
}

// ---------- Sharper pictures: Real-ESRGAN (xinntao/Real-ESRGAN, BSD-3-Clause), run by ComfyUI's own upscale nodes ----------
// One click in Settings → Tools → Add-ons downloads the 64 MB model; then every picture in the chat gets a "Sharper" button.
// It draws the picture 4× as large with real detail (not just blurrier pixels), then scales it back to 2× unless 4× is asked for.
// Small enough to sit next to a loaded picture model, so it never restarts ComfyUI.
const UPSCALE_FILE = ["upscale_models", "RealESRGAN_x4plus.pth"];
const UPSCALE_URL = "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth";
const UPSCALE_MIN = 60e6, UPSCALE_SIZE = 67040989;
const upscaleInstalled = () => hasPython() && fs.existsSync(M(...UPSCALE_FILE)) && fs.statSync(M(...UPSCALE_FILE)).size > UPSCALE_MIN;
const upDl = { running: false, got: 0, total: 0, error: "" };
let upscaling = false;
function upscaleWorkflow(image, scale) {
  const w = {
    1: { class_type: "LoadImage", inputs: { image } },
    2: { class_type: "UpscaleModelLoader", inputs: { model_name: UPSCALE_FILE[1] } },
    3: { class_type: "ImageUpscaleWithModel", inputs: { upscale_model: ["2", 0], image: ["1", 0] } },
  };
  if (scale === 4) w[5] = { class_type: "SaveImage", inputs: { images: ["3", 0], filename_prefix: "albatross-sharper" } };
  else {
    w[4] = { class_type: "ImageScaleBy", inputs: { image: ["3", 0], upscale_method: "lanczos", scale_by: scale / 4 } };
    w[5] = { class_type: "SaveImage", inputs: { images: ["4", 0], filename_prefix: "albatross-sharper" } };
  }
  return w;
}
async function upscale(body, log = () => {}) {
  if (!upscaleInstalled()) throw new Error("The sharpener (Real-ESRGAN) isn't installed: download it in Settings → Tools → Add-ons");
  if (upscaling) throw new Error("Already sharpening a picture: wait a moment");
  const b64 = String(body.image || "").replace(/^data:[^,]+,/, "");
  if (!b64 || b64.length > 30e6) throw new Error("No picture to sharpen");
  const scale = Number(body.scale) === 4 ? 4 : 2, t0 = Date.now();
  upscaling = true; busy++;
  try {
    await ensureRunning(log, () => {});
    const [name] = await uploadRefs([b64]);
    if (!name) throw new Error("The picture is too large to sharpen");
    const r = await fetch(COMFY + "/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: upscaleWorkflow(name, scale), client_id: crypto.randomUUID() }) });
    const j = await r.json();
    if (!r.ok || !j.prompt_id) throw new Error(j.error?.message || JSON.stringify(j.node_errors || j).slice(0, 300));
    let img = null;
    for (let i = 0; i < 600 && !img; i++) {          // up to 5 minutes (a big picture on the processor alone)
      await sleep(500);
      const hist = (await (await fetch(COMFY + "/history/" + j.prompt_id)).json())[j.prompt_id];
      if (hist?.status?.status_str === "error") throw new Error((hist.status.messages || []).map((m) => m[1]?.exception_message).filter(Boolean)[0] || "ComfyUI couldn't sharpen it");
      img = Object.values(hist?.outputs || {}).flatMap((o) => o.images || [])[0];
    }
    if (!img) throw new Error("Sharpening took too long");
    const q = new URLSearchParams({ filename: img.filename, subfolder: img.subfolder || "", type: img.type || "output" });
    const png = Buffer.from(await (await fetch(COMFY + "/view?" + q)).arrayBuffer());
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
    let pcFile = null;
    try {
      const sp = require("./spaces"), dir = path.join(sp.baseOf(sp.current()), "Pictures");     // the sharper copy goes next to the asker's pictures
      fs.mkdirSync(dir, { recursive: true });
      const fname = `${new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19)}-sharper-${scale}x.png`, full = path.join(dir, fname);
      fs.writeFileSync(full, png);
      pcFile = { kind: "image", name: fname, path: full, rel: "Pictures/" + fname, size: png.length };
    } catch {}
    try { fs.unlinkSync(path.join(COMFY_DIR, "ComfyUI", "output", img.subfolder || "", img.filename)); } catch {}   // the copy above is the one that's kept
    log(`Sharpened a picture to ${width}×${height} in ${Math.round((Date.now() - t0) / 1000)} s`);
    return { image: png.toString("base64"), width, height, scale, pcFile, took: Math.round((Date.now() - t0) / 1000) };
  } finally { upscaling = false; busy--; lastUsed = Date.now(); }
}
async function upscaleHandle(p, body) {
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  try {
    if (p === "/agent/upscale/status") return [200, { installed: upscaleInstalled(), hasComfy: hasPython(), sizeBytes: UPSCALE_SIZE, busy: upscaling, download: { ...upDl } }];
    if (p === "/agent/upscale/get") {
      if (upscaleInstalled() || upDl.running) return [200, { started: true }];
      if (!hasPython()) throw new Error("ComfyUI (the picture engine) isn't on this PC, and the sharpener runs inside it");
      fs.mkdirSync(M(UPSCALE_FILE[0]), { recursive: true });
      fetchResumable(UPSCALE_URL, M(...UPSCALE_FILE), UPSCALE_MIN, upDl, (err) => { if (!err) console.log("[upscale] downloaded Real-ESRGAN"); });
      return [200, { started: true }];
    }
    if (p === "/agent/upscale/remove") { if (upscaling || upDl.running) throw new Error("It is busy: wait until it is done"); try { fs.unlinkSync(M(...UPSCALE_FILE)); } catch {} return [200, { removed: true }]; }
    if (p === "/agent/upscale/run") return [200, await upscale(j, (t) => console.log("[upscale] " + t))];
  } catch (e) { return [400, { error: e.message }]; }
  return [404, { error: "Unknown sharpen request" }];
}

module.exports = { stop: killComfy, M, COMFY_DIR, hasPython, syncCustom, upscaleHandle, upscaleInstalled, _test: { fetchResumable, upscaleWorkflow, applyAvoid, zimageWorkflow, qwenWorkflow, fluxWorkflow, omnigenWorkflow }, songInstalled, songState, makeSong, serveSong, songHandle, get MODEL() { return defaultModel(); }, isComfy, models, generate, free, release, setKeep, state, installed, bytes, warm, retireOutdated };
