// Picture and video models added by dropping a file into Settings → Models (modelsetup.js), and how ComfyUI runs each family.
// A family says which other files it needs next to the main one (text encoder, VAE: downloaded by themselves when missing, from
// Comfy-Org's repackaged files on Hugging Face) and builds the ComfyUI workflow.
//
// The added models are kept in <LocalAppData>\Albatross\custom-models.json: { "<name>:comfyui": { family, main:[dir,file], ... } }.
// comfy.js adds them to its own list, so they show up in the model lists like the built-in ones.

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

const HF = "https://huggingface.co/";
// the other files a family needs: [folder, name, download address, size in bytes (to check the download is whole)]
const PARTS = {
  umt5: ["text_encoders", "umt5_xxl_fp8_e4m3fn_scaled.safetensors", HF + "Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors", 6735906897],
  wan22vae: ["vae", "wan2.2_vae.safetensors", HF + "Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae/wan2.2_vae.safetensors", 1409400960],
  wan21vae: ["vae", "wan_2.1_vae.safetensors", HF + "Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/vae/wan_2.1_vae.safetensors", 253815318],
  t5xxl: ["text_encoders", "t5xxl_fp8_e4m3fn.safetensors", HF + "comfyanonymous/flux_text_encoders/resolve/main/t5xxl_fp8_e4m3fn.safetensors", 4893934904],
  clipl: ["text_encoders", "clip_l.safetensors", HF + "comfyanonymous/flux_text_encoders/resolve/main/clip_l.safetensors", 246144152],
  ae: ["vae", "ae.safetensors", HF + "Comfy-Org/Lumina_Image_2.0_Repackaged/resolve/main/split_files/vae/ae.safetensors", 335304388],
  flux2vae: ["vae", "flux2-vae.safetensors", HF + "Comfy-Org/flux2-dev/resolve/main/split_files/vae/flux2-vae.safetensors", 336213556],
  // Z-Image's and FLUX.2 klein's text encoder: the 8-bit copy Albatross already uses counts too
  qwen3_4b: ["text_encoders", "qwen_3_4b.safetensors", HF + "Comfy-Org/z_image_turbo/resolve/main/split_files/text_encoders/qwen_3_4b.safetensors", 8044982048, ["qwen_3_4b_fp8_mixed.safetensors"]],
};

// family -> what it is, the parts it needs, and its workflow
const FAMILIES = {
  sd15: { label: "Stable Diffusion 1.5", kind: "image", parts: [] },
  sdxl: { label: "Stable Diffusion XL", kind: "image", parts: [] },
  flux1: { label: "FLUX.1", kind: "image", parts: ["t5xxl", "clipl", "ae"] },
  flux1s: { label: "FLUX.1 schnell", kind: "image", parts: ["t5xxl", "clipl", "ae"] },
  flux2: { label: "FLUX.2 klein", kind: "image", parts: ["qwen3_4b", "flux2vae"], edit: true },
  zimage: { label: "Z-Image", kind: "image", parts: ["qwen3_4b", "ae"] },
  wan22: { label: "Wan 2.2 (5B)", kind: "video", parts: ["umt5", "wan22vae"], edit: true },     // edit: a picture you attach becomes the first frame
  wan21: { label: "Wan 2.1 / 2.2 text to video", kind: "video", parts: ["umt5", "wan21vae"] },
};

const FILE = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Albatross", "custom-models.json");
let cache = null, cacheMt = -1;
function custom() {
  let mt = 0; try { mt = fs.statSync(FILE).mtimeMs; } catch {}
  if (mt !== cacheMt) { cacheMt = mt; try { cache = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { cache = {}; } }
  return cache;
}
function saveCustom(all) { fs.mkdirSync(path.dirname(FILE), { recursive: true }); const tmp = FILE + ".part"; fs.writeFileSync(tmp, JSON.stringify(all, null, 1)); fs.renameSync(tmp, FILE); cacheMt = -1; }

// the part's file that is there (or the name it will have once downloaded)
function partFile(M, id) {
  const [dir, name, , , alt = []] = PARTS[id];
  for (const n of [name, ...alt]) if (fs.existsSync(M(dir, n))) return [dir, n];
  return [dir, name];
}
// as comfy.js's MODELS entries: { files: { role: [dir, file] }, details }
function asModels(M) {
  const out = {};
  for (const [name, e] of Object.entries(custom())) {
    const fam = FAMILIES[e.family]; if (!fam) continue;
    const files = { main: e.main };
    for (const id of fam.parts) files[id] = partFile(M, id);
    out[name] = { files, family: e.family, custom: true, details: { family: e.family, format: "comfyui", parameter_size: e.size || "", edit: !!fam.edit, video: fam.kind === "video", label: fam.label } };
  }
  return out;
}

const rnd = (seed) => (Number.isFinite(seed) ? seed : crypto.randomInt(2 ** 47));
const loader = ([dir, f]) => (dir === "checkpoints" ? null : f.toLowerCase().endsWith(".gguf") ? { class_type: "UnetLoaderGGUF", inputs: { unet_name: f } } : { class_type: "UNETLoader", inputs: { unet_name: f, weight_dtype: "default" } });
const NEG = "blurry, low quality, distorted, deformed, watermark, text";

// opts: { prompt, width, height, steps, seed, refs (uploaded picture names), frames }
function workflow(m, opts) {
  const F = m.files, fam = m.family, seed = rnd(opts.seed);
  let { width, height } = opts;
  if (fam === "sd15" || fam === "sdxl") {
    // SD 1.5 draws at 512, SDXL at 1024: the asked size is scaled to that, keeping its shape
    const k = (fam === "sd15" ? 512 : 1024) / Math.max(width, height) * (fam === "sd15" ? 1.25 : 1);
    width = Math.round(width * k / 8) * 8; height = Math.round(height * k / 8) * 8;
    return {
      1: { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: F.main[1] } },
      2: { class_type: "CLIPTextEncode", inputs: { text: opts.prompt, clip: ["1", 1] } },
      3: { class_type: "CLIPTextEncode", inputs: { text: NEG, clip: ["1", 1] } },
      4: { class_type: "EmptyLatentImage", inputs: { width, height, batch_size: 1 } },
      5: { class_type: "KSampler", inputs: { model: ["1", 0], positive: ["2", 0], negative: ["3", 0], latent_image: ["4", 0], seed, steps: opts.steps || 28, cfg: fam === "sd15" ? 7 : 6, sampler_name: "dpmpp_2m", scheduler: "karras", denoise: 1 } },
      6: { class_type: "VAEDecode", inputs: { samples: ["5", 0], vae: ["1", 2] } },
      7: { class_type: "PreviewImage", inputs: { images: ["6", 0] } },
    };
  }
  if (fam === "flux1" || fam === "flux1s") {
    return {
      1: loader(F.main),
      2: { class_type: "DualCLIPLoader", inputs: { clip_name1: F.t5xxl[1], clip_name2: F.clipl[1], type: "flux", device: "default" } },
      3: { class_type: "VAELoader", inputs: { vae_name: F.ae[1] } },
      4: { class_type: "CLIPTextEncode", inputs: { text: opts.prompt, clip: ["2", 0] } },
      5: { class_type: "FluxGuidance", inputs: { conditioning: ["4", 0], guidance: 3.5 } },
      6: { class_type: "ConditioningZeroOut", inputs: { conditioning: ["4", 0] } },
      7: { class_type: "EmptySD3LatentImage", inputs: { width, height, batch_size: 1 } },
      8: { class_type: "KSampler", inputs: { model: ["1", 0], positive: ["5", 0], negative: ["6", 0], latent_image: ["7", 0], seed, steps: opts.steps || (fam === "flux1s" ? 4 : 20), cfg: 1, sampler_name: "euler", scheduler: "simple", denoise: 1 } },
      9: { class_type: "VAEDecode", inputs: { samples: ["8", 0], vae: ["3", 0] } },
      10: { class_type: "PreviewImage", inputs: { images: ["9", 0] } },
    };
  }
  if (fam === "zimage") {
    return {
      1: loader(F.main),
      2: { class_type: "CLIPLoader", inputs: { clip_name: F.qwen3_4b[1], type: "lumina2", device: "default" } },
      3: { class_type: "VAELoader", inputs: { vae_name: F.ae[1] } },
      4: { class_type: "CLIPTextEncode", inputs: { text: opts.prompt, clip: ["2", 0] } },
      5: { class_type: "ConditioningZeroOut", inputs: { conditioning: ["4", 0] } },
      6: { class_type: "EmptySD3LatentImage", inputs: { width, height, batch_size: 1 } },
      7: { class_type: "ModelSamplingAuraFlow", inputs: { model: ["1", 0], shift: 3 } },
      8: { class_type: "KSampler", inputs: { model: ["7", 0], positive: ["4", 0], negative: ["5", 0], latent_image: ["6", 0], seed, steps: opts.steps || 8, cfg: 1, sampler_name: "res_multistep", scheduler: "simple", denoise: 1 } },
      9: { class_type: "VAEDecode", inputs: { samples: ["8", 0], vae: ["3", 0] } },
      10: { class_type: "PreviewImage", inputs: { images: ["9", 0] } },
    };
  }
  if (fam === "flux2") {
    const w = {
      1: loader(F.main),
      2: { class_type: "CLIPLoader", inputs: { clip_name: F.qwen3_4b[1], type: "flux2", device: "default" } },
      3: { class_type: "VAELoader", inputs: { vae_name: F.flux2vae[1] } },
      4: { class_type: "CLIPTextEncode", inputs: { text: opts.prompt, clip: ["2", 0] } },
      5: { class_type: "EmptyFlux2LatentImage", inputs: { width, height, batch_size: 1 } },
    };
    let pos = ["4", 0], id = 20;
    for (const name of opts.refs || []) {
      const load = String(id++), scale = String(id++), enc = String(id++), ref = String(id++);
      w[load] = { class_type: "LoadImage", inputs: { image: name } };
      w[scale] = { class_type: "ImageScaleToTotalPixels", inputs: { image: [load, 0], upscale_method: "lanczos", megapixels: 1, resolution_steps: 16 } };
      w[enc] = { class_type: "VAEEncode", inputs: { pixels: [scale, 0], vae: ["3", 0] } };
      w[ref] = { class_type: "ReferenceLatent", inputs: { conditioning: pos, latent: [enc, 0] } };
      pos = [ref, 0];
    }
    Object.assign(w, {
      10: { class_type: "BasicGuider", inputs: { model: ["1", 0], conditioning: pos } },
      11: { class_type: "RandomNoise", inputs: { noise_seed: seed } },
      12: { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } },
      13: { class_type: "Flux2Scheduler", inputs: { steps: opts.steps || 4, width, height } },
      14: { class_type: "SamplerCustomAdvanced", inputs: { noise: ["11", 0], guider: ["10", 0], sampler: ["12", 0], sigmas: ["13", 0], latent_image: ["5", 0] } },
      8: { class_type: "VAEDecode", inputs: { samples: ["14", 0], vae: ["3", 0] } },
      9: { class_type: "PreviewImage", inputs: { images: ["8", 0] } },
    });
    return w;
  }
  if (fam === "wan22" || fam === "wan21") {
    // a short clip: about 3 seconds, at most 832 pixels wide (bigger takes many minutes on a 12 GB card)
    const step = fam === "wan22" ? 32 : 16, k = Math.min(1, 832 / Math.max(width, height));
    width = Math.max(step, Math.round(width * k / step) * step); height = Math.max(step, Math.round(height * k / step) * step);
    const fps = fam === "wan22" ? 24 : 16, length = Math.max(5, Math.round((opts.frames || (fam === "wan22" ? 73 : 49)) / 4) * 4 + 1);
    const w = {
      1: loader(F.main),
      2: { class_type: "CLIPLoader", inputs: { clip_name: F.umt5[1], type: "wan", device: "default" } },
      3: { class_type: "VAELoader", inputs: { vae_name: (F.wan22vae || F.wan21vae)[1] } },
      4: { class_type: "CLIPTextEncode", inputs: { text: opts.prompt, clip: ["2", 0] } },
      5: { class_type: "CLIPTextEncode", inputs: { text: NEG + ", static, still picture, jittery", clip: ["2", 0] } },
      6: { class_type: "ModelSamplingSD3", inputs: { model: ["1", 0], shift: 8 } },
      7: fam === "wan22"
        ? { class_type: "Wan22ImageToVideoLatent", inputs: { vae: ["3", 0], width, height, length, batch_size: 1 } }
        : { class_type: "EmptyHunyuanLatentVideo", inputs: { width, height, length, batch_size: 1 } },
      8: { class_type: "KSampler", inputs: { model: ["6", 0], positive: ["4", 0], negative: ["5", 0], latent_image: ["7", 0], seed, steps: opts.steps || (fam === "wan22" ? 20 : 30), cfg: fam === "wan22" ? 5 : 6, sampler_name: "uni_pc", scheduler: "simple", denoise: 1 } },
      9: { class_type: "VAEDecode", inputs: { samples: ["8", 0], vae: ["3", 0] } },
      // for the chat: an animated picture (plays in every browser, like a picture); for the PC: a WebM video
      10: { class_type: "SaveAnimatedWEBP", inputs: { images: ["9", 0], filename_prefix: "albatross-video", fps, lossless: false, quality: 82, method: "default" } },
      11: { class_type: "SaveWEBM", inputs: { images: ["9", 0], filename_prefix: "albatross-video", codec: "vp9", fps, crf: 30 } },
    };
    if (fam === "wan22" && opts.refs && opts.refs[0]) {
      w[20] = { class_type: "LoadImage", inputs: { image: opts.refs[0] } };
      w[21] = { class_type: "ImageScale", inputs: { image: ["20", 0], upscale_method: "lanczos", width, height, crop: "center" } };
      w[7].inputs.start_image = ["21", 0];
    }
    return w;
  }
  throw new Error("Albatross doesn't know how to run this model");
}

module.exports = { PARTS, FAMILIES, FILE, custom, saveCustom, asModels, partFile, workflow };
