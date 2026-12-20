// 3D models from a picture: TRELLIS.2 (Microsoft, MIT license) in ComfyUI, with PBR materials (base colour, metallic, roughness,
// normal map, ambient occlusion), saved as a GLB file. The workflow is ComfyUI's own "TRELLIS.2 image to model" template
// (comfyui_workflow_templates: 3d_pixal3d_trellis2_image_to_model.json) with its switch set to TRELLIS.2, written out here in
// ComfyUI's API format. Text to 3D is a picture first (any picture model), then this.
//
// The files (Comfy-Org's repackaged ones on Hugging Face, ~9 GB): see FILES. The 3D models made are kept on the PC in
// Downloads\Moonbase\<space>\3D Models; the website reads them in pieces through /pc/3d/file (they're too big for a chat).

const fs = require("fs");
const path = require("path");

const NAME = "trellis2:comfyui";
// [ComfyUI models folder, file]
const FILES = {
  model: ["diffusion_models", "trellis_2_int8_convrot.safetensors"],
  shapeVae: ["vae", "trellis_2_shape_vae_bf16.safetensors"],
  textureVae: ["vae", "trellis_2_texture_vae_bf16.safetensors"],
  vision: ["clip_vision", "dino_v3_L_naf_fp32.safetensors"],
  bg: ["background_removal", "birefnet.safetensors"],
};
const DETAILS = { family: "trellis2", parameter_size: "4B", format: "comfyui", threed: true, pbr: true };

// Pixal3D (Tencent ARC, SIGGRAPH 2026): the same pipeline and decoders, its own model, and a picture reading that ties every
// pixel to the 3D grid through the camera (so the shape keeps closer to the picture). The camera's field of view comes from
// MoGe (geometry estimation). Same template as above, switch set to Pixal3D. Comfy-Org's files: MIT; Tencent's own model
// page names its own terms (check them before selling what it makes).
const PIXAL = {
  NAME: "pixal3d:comfyui",
  FILES: { ...FILES, model: ["diffusion_models", "pixal3d_int8_convrot.safetensors"], moge: ["geometry_estimation", "moge_2_vitl_normal_fp16.safetensors"] },
  DETAILS: { ...DETAILS, family: "pixal3d" },
};

// how detailed: "fast" for a quick look, "high" as in ComfyUI's template (4K textures, 700k faces before baking).
// The colours come from a voxel grid as fine as upsample (cells across the model), so that, not the texture size, is what
// makes them sharp: "high" uses 2048, the most Trellis2UpsampleStage takes, and more steps for painting the materials (texSteps).
const QUALITY = {
  fast: { upsample: 1024, remesh: 512, faces: 200000, unwrap: 2048, texture: 2048, normal: 1024, ao: 512, aoSamples: 32, texSteps: 12 },
  standard: { upsample: 1536, remesh: 768, faces: 400000, unwrap: 2048, texture: 2048, normal: 2048, ao: 1024, aoSamples: 64, texSteps: 16 },
  high: { upsample: 2048, remesh: 768, faces: 700000, unwrap: 4096, texture: 4096, normal: 2048, ao: 1024, aoSamples: 64, texSteps: 24 },
};
// Pixal3D only: the picture itself painted onto the side the camera sees (host/comfy_nodes/albatross_nodes), sharper than
// the voxel colours and true to its colours (those come out paler). match: how far the picture is pulled to the model's own
// colours; 0.2 keeps the picture and still hides where the paint ends. On when the running ComfyUI has the node; project: false turns it off.
const PROJECT_NODE = "AlbatrossProjectPicture";
// the hidden second skin that RemeshMesh leaves behind the surface taken away (also in albatross_nodes): it used up a third or
// more of the texture and shone through as black spots
const SKIN_NODE = "AlbatrossOuterSkin";
// sends the real cut-out and the real rough structure to the progress card (also in albatross_nodes)
const LIVE_NODE = "AlbatrossLivePreview";

// how strictly the shape follows the picture: the guidance (CFG) of the structure and shape stages, 7.5 as in TRELLIS.2.
// Lower lets the model fill in on its own (softer, smoother, may stray); higher holds on to the picture (sharper, can get noisy).
const STRENGTH = { min: 2, max: 12, normal: 7.5 };
const strengthOf = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(STRENGTH.max, Math.max(STRENGTH.min, n)) : STRENGTH.normal; };

function workflow({ image, quality = "standard", seed, strength, model = NAME, project = false, skin = true, live = false }) {
  const pixal = model === PIXAL.NAME, F = pixal ? PIXAL.FILES : FILES;
  const Q = QUALITY[quality] || QUALITY.standard;
  const g = strengthOf(strength);
  const s = Number.isFinite(seed) ? Math.abs(Math.round(seed)) % 2 ** 32 : Math.floor(Math.random() * 2 ** 32);
  const K = (model, positive, negative, latent, sd, steps, cfg, scheduler = "normal") => ({ class_type: "KSampler", inputs: { model, seed: sd, steps, cfg, sampler_name: "euler", scheduler, positive, negative, latent_image: latent, denoise: 1 } });
  const w = {
    // the picture: background removed, the subject cropped square (pad_factor 1.0 for TRELLIS.2)
    1: { class_type: "LoadImage", inputs: { image } },
    2: { class_type: "LoadBackgroundRemovalModel", inputs: { bg_removal_name: FILES.bg[1] } },
    3: { class_type: "RemoveBackground", inputs: { bg_removal_model: ["2", 0], image: ["1", 0] } },
    4: { class_type: "ImageCropToMask", inputs: { images: ["1", 0], masks: ["3", 0], width: 1024, height: 1024, pad_factor: pixal ? 1.1 : 1.0, grow_mask: 0, background: "#000000" } },
    5: { class_type: "CLIPVisionLoader", inputs: { clip_name: FILES.vision[1] } },
    6: { class_type: "Trellis2Conditioning", inputs: { clip_vision_model: ["5", 0], image: ["4", 0] } },
    // the model, tuned per stage as in the original pipeline (CFG override + rescale)
    10: { class_type: "UNETLoader", inputs: { unet_name: F.model[1], weight_dtype: "default" } },
    11: { class_type: "CFGOverride", inputs: { model: ["10", 0], cfg: 1, start_percent: 0.667, end_percent: 1 } },
    12: { class_type: "RescaleCFG", inputs: { model: ["11", 0], multiplier: 0.7 } },
    13: { class_type: "ModelSamplingSD3", inputs: { model: ["12", 0], shift: 5 } },
    14: { class_type: "CFGOverride", inputs: { model: ["10", 0], cfg: 1, start_percent: 0.769, end_percent: 1 } },
    15: { class_type: "RescaleCFG", inputs: { model: ["14", 0], multiplier: 0.5 } },
    16: { class_type: "VAELoader", inputs: { vae_name: FILES.shapeVae[1] } },
    17: { class_type: "VAELoader", inputs: { vae_name: FILES.textureVae[1] } },
    // 1) the rough structure (which voxels are filled)
    20: { class_type: "EmptyTrellis2LatentStructure", inputs: { batch_size: 1 } },
    21: K(["13", 0], ["6", 0], ["6", 1], ["20", 0], s, 12, g),
    22: { class_type: "VaeDecodeStructureTrellis2", inputs: { samples: ["21", 0], vae: ["16", 0], resolution: "32" } },
    // 2) the shape, then the shape at a higher resolution
    23: { class_type: "Trellis2ShapeStage", inputs: { positive: ["6", 0], negative: ["6", 1], voxel: ["22", 0] } },
    24: K(["15", 0], ["23", 0], ["23", 1], ["23", 2], s + 1, 20, g),
    25: { class_type: "Trellis2UpsampleStage", inputs: { positive: ["23", 0], negative: ["23", 1], shape_latent: ["24", 0], vae: ["16", 0], target_resolution: Q.upsample } },
    26: K(["15", 0], ["25", 0], ["25", 1], ["25", 2], s + 2, 12, g, "simple"),
    27: { class_type: "VaeDecodeShapeTrellis", inputs: { samples: ["26", 0], vae: ["16", 0] } },
    // 3) the materials, as coloured voxels (base colour, metallic, roughness, alpha)
    28: { class_type: "Trellis2TextureStage", inputs: { positive: ["25", 0], negative: ["25", 1], shape_latent: ["26", 0] } },
    29: K(["10", 0], ["28", 0], ["28", 1], ["28", 2], s + 3, Q.texSteps, 1),
    30: { class_type: "VaeDecodeTextureTrellis", inputs: { samples: ["29", 0], vae: ["17", 0], shape_subdivides: ["27", 1] } },
    // 4) a clean mesh with UVs, and the textures baked onto it
    40: { class_type: "RemeshMesh", inputs: { mesh: ["27", 0], resolution: Q.remesh, sign_mode: "udf", "sign_mode.qef": false, "sign_mode.drop_inverted_components": false, "sign_mode.drop_enclosed_components": false, band: 1, project_back: 0, fix_poles: false, smooth_iters: 20, drop_small_components: 0.01, precluster_max_verts: 20000000 } },
    41: { class_type: "DecimateMesh", inputs: { mesh: ["40", 0], target_face_count: Q.faces, placement_mode: "midpoint" } },
    42: { class_type: "MeshSmoothNormals", inputs: { mesh: ["41", 0], crease_angle: 180 } },
    43: { class_type: "UnwrapMesh", inputs: { mesh: ["42", 0], segmenter: "pec", resolution: Q.unwrap, padding: 1, weld_distance: 0.0002 } },
    44: { class_type: "BakeTextureFromVoxel", inputs: { mesh: ["43", 0], voxel_colors: ["30", 0], texture_size: Q.texture, reference_mesh: ["27", 0] } },
    45: { class_type: "BakeNormalMapFromMesh", inputs: { low_poly: ["43", 0], high_poly: ["40", 0], resolution: Q.normal, cage_distance: 0.05, ignore_backfaces: true } },
    46: { class_type: "BakeAmbientOcclusion", inputs: { low_poly: ["43", 0], high_poly: ["40", 0], resolution: Q.ao, samples: Q.aoSamples, max_distance: 0.71, strength: 1, bias: 0.01 } },
    47: { class_type: "ApplyTextureToMesh", inputs: { mesh: ["43", 0], base_color: ["44", 0], metallic: ["44", 1], roughness: ["44", 2], occlusion: ["46", 0], normal_map: ["45", 0] } },
    48: { class_type: "MeshSmoothNormals", inputs: { mesh: ["47", 0], crease_angle: 180 } },
    49: { class_type: "SaveGLB", inputs: { mesh: ["48", 0], filename_prefix: "3d/moonbase" } },
    // the preview: the clean shape, light (~30k faces, no textures), sent to the page as soon as it is there (before the slow
    // baking and painting stages), so the page can show the real shape turning while the rest is made
    60: { class_type: "DecimateMesh", inputs: { mesh: ["42", 0], target_face_count: 30000, placement_mode: "midpoint" } },
    61: { class_type: "SaveGLB", inputs: { mesh: ["60", 0], filename_prefix: "3d/moonbase-preview" } },
  };
  // the shape of the first pass, about a minute before the clean one: the same surface at 512 cells
  w[65] = { class_type: "VaeDecodeShapeTrellis", inputs: { samples: ["24", 0], vae: ["16", 0] } };
  w[66] = { class_type: "DecimateMesh", inputs: { mesh: ["65", 0], target_face_count: 30000, placement_mode: "midpoint" } };
  w[67] = { class_type: "SaveGLB", inputs: { mesh: ["66", 0], filename_prefix: "3d/moonbase-preview-first" } };
  // the cut-out's mask, cropped exactly like the picture (node 4)
  if (live || (pixal && project)) {
    w[70] = { class_type: "MaskToImage", inputs: { mask: ["3", 0] } };
    w[71] = { class_type: "ImageCropToMask", inputs: { ...w[4].inputs, images: ["70", 0] } };
  }
  if (live) {
    w[63] = { class_type: LIVE_NODE, inputs: { image: ["4", 0], mask: ["71", 0] } };
    w[64] = { class_type: LIVE_NODE, inputs: { voxel: ["22", 0], z_up: !pixal } };
  }
  if (skin) {
    w[62] = { class_type: SKIN_NODE, inputs: { mesh: ["41", 0] } };
    w[42].inputs.mesh = ["62", 0];
  }
  if (pixal) {
    // the camera's field of view from the picture (MoGe), then Pixal3D's pixel-aligned conditioning in place of TRELLIS.2's
    w[7] = { class_type: "LoadMoGeModel", inputs: { model_name: F.moge[1] } };
    w[8] = { class_type: "MoGeInference", inputs: { moge_model: ["7", 0], image: ["4", 0], resolution_level: 9, fov_x_degrees: 0, batch_size: 4, force_projection: true, apply_mask: true, refine_steps: 3 } };
    w[9] = { class_type: "MoGeGeometryToFOV", inputs: { moge_geometry: ["8", 0], axis: "horizontal", unit: "degrees" } };
    w[6] = { class_type: "Pixal3DConditioning", inputs: { clip_vision_model: ["5", 0], image: ["4", 0], camera_angle_x: ["9", 0] } };
    if (project) {
      // the picture painted on through Pixal3D's camera
      w[50] = { class_type: PROJECT_NODE, inputs: { mesh: ["43", 0], base_color: ["44", 0], image: ["4", 0], fov: ["9", 0], strength: 1, match: 0.2, mask: ["71", 0], reference_mesh: ["27", 0] } };
      w[47].inputs.base_color = ["50", 0];
    }
  }
  return w;
}
// what each stage is called while it runs (for the progress line)
// [node]: [stage key (the page draws its timeline from these), words]
const STAGE = { 3: ["cut", "Cutting out the subject"], 8: ["cut", "Measuring the camera"], 21: ["rough", "Finding the rough shape"], 24: ["shape", "Shaping"], 26: ["detail", "Adding detail"], 40: ["mesh", "Making a clean mesh"], 43: ["unwrap", "Unfolding the surface"], 45: ["normal", "Baking the normal map"], 46: ["shadow", "Baking the shadows"], 29: ["paint", "Painting the materials"], 44: ["colour", "Baking the colours"], 50: ["colour", "Painting the picture on"], 49: ["save", "Saving the model"] };
const STAGES = Object.fromEntries(Object.entries(STAGE).map(([k, v]) => [k, v[1]]));
const PREVIEW_NODES = ["67", "61"];     // light GLBs: the first pass, then the clean shape

// ---------- the 3D models on the PC ----------
const dirOf = (space) => { const sp = require("./spaces"); return path.join(sp.baseOf(space), "3D Models"); };
const SAFE = /^[\w .()-]{1,160}\.glb$/i;
function keep(buf, space, tag) {
  const dir = dirOf(space); fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
  const name = `${stamp}-${String(tag || "model").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40) || "model"}.glb`;
  fs.writeFileSync(path.join(dir, name), buf);
  return { kind: "3d", name, rel: "3D Models/" + name, size: buf.length };
}
// POST /pc/3d/file { name, offset }: a piece of a 3D model (1 MB, base64); /pc/3d/list: the ones there are
function handle(method, p, body, space) {
  let j = {}; try { j = JSON.parse(body || "{}"); } catch { return [400, { error: "Bad request" }]; }
  const dir = dirOf(space);
  if (p === "/pc/3d/list") {
    let list = []; try { list = fs.readdirSync(dir).filter((f) => SAFE.test(f)).map((f) => { const st = fs.statSync(path.join(dir, f)); return { name: f, size: st.size, at: st.mtimeMs }; }).sort((a, b) => b.at - a.at).slice(0, 200); } catch {}
    return [200, { models: list }];
  }
  if (p === "/pc/3d/file") {
    const name = path.basename(String(j.name || ""));
    if (!SAFE.test(name)) return [400, { error: "Not a 3D model" }];
    const f = path.join(dir, name);
    let st; try { st = fs.statSync(f); } catch { return [404, { error: "That 3D model isn't on the PC any more" }]; }
    const off = Math.max(0, Math.floor(Number(j.offset) || 0)), len = Math.min(1 << 20, Math.max(0, st.size - off));
    const buf = Buffer.alloc(len); const fd = fs.openSync(f, "r"); try { fs.readSync(fd, buf, 0, len, off); } finally { fs.closeSync(fd); }
    return [200, { size: st.size, offset: off, data: buf.toString("base64") }];
  }
  return [404, { error: "Unknown 3D request" }];
}

module.exports = { NAME, FILES, DETAILS, PIXAL, QUALITY, PROJECT_NODE, SKIN_NODE, LIVE_NODE, STRENGTH, STAGE, STAGES, PREVIEW_NODES, workflow, keep, handle };
