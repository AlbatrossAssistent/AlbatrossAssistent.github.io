"use strict";
// The cards that stand in a chat while a picture or a 3D model is being made (app.js: generationCard, generateImage).
//
// Picture: a canvas that paints itself (soft light drifting, brush strokes gathering as the steps go), then the live previews
// from the PC, blurred at first and sharper with every step, a light passing over each new one. Under it: where it is
// (prompt, model, drawing, finishing), the step, a timer.
//
// 3D model: only what the PC really has so far, never a guess: the picture it starts from (drawn first for text to 3D), the
// subject as the PC cut it out, the rough structure's own voxels, then the shape itself (light copies, ~30k faces: the first pass,
// later the clean one) turning as clay; while it is baked and painted a glow sweeps over it. A timeline of the stages, with the time left.
//
// genCards.picture(width, height, prompt) and genCards.threeD({ fromText }) return { card, update(label, note, pct), preview(b64, mime),
// draw(fraction), stop() }; the 3D one also: picture(b64, mime), stage(key), steps(done, total), cutout(pngBase64),
// voxels({ n, cells }), clay(glbBase64).
(() => {
const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const hashHue = (s) => { let h = 2166136261; for (const c of String(s || "")) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 360); };
const fmtTime = (s) => (s >= 60 ? Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0") : Math.floor(s) + " s");
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

// ---------- the painting canvas (pictures, and text to 3D before its picture is there) ----------
function painter(cv, hue) {
  const ctx = cv.getContext("2d"); if (!ctx) return null;
  let W = 0, H = 0, dead = false, progress = 0, t0 = performance.now(), strokes = [];
  const blobs = Array.from({ length: 5 }, (_, i) => ({ x: Math.random(), y: Math.random(), r: .35 + Math.random() * .3, h: (hue + i * 47 + Math.random() * 30) % 360, sx: (Math.random() - .5) * .04, sy: (Math.random() - .5) * .04 }));
  const field = (x, y, t) => Math.sin(x * 3.1 + t * .21) * 1.7 + Math.cos(y * 2.7 - t * .17) * 1.5 + Math.sin((x + y) * 1.3 + t * .11);
  const size = () => { const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); W = Math.max(1, Math.round(r.width * d)); H = Math.max(1, Math.round(r.height * d)); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; ctx.fillStyle = `hsl(${hue} 35% 10%)`; ctx.fillRect(0, 0, W, H); } };
  function frame(now) {
    if (dead || !cv.isConnected) return;
    size();
    const t = (now - t0) / 1000;
    // soft light: veils of colour drifting over what was painted (old strokes fade under them)
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = `hsla(${hue} 35% 9% / ${.05 - progress * .03})`; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    for (const b of blobs) {
      b.x += b.sx * .016; b.y += b.sy * .016; if (b.x < -.2 || b.x > 1.2) b.sx *= -1; if (b.y < -.2 || b.y > 1.2) b.sy *= -1;
      const g = ctx.createRadialGradient(b.x * W, b.y * H, 0, b.x * W, b.y * H, b.r * Math.max(W, H));
      g.addColorStop(0, `hsla(${b.h} 80% 58% / ${.016 + progress * .012})`); g.addColorStop(1, "transparent");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    // brush strokes along a flowing field: more of them, and brighter, the further the picture is
    const want = 26 + Math.round(progress * 90);
    while (strokes.length < want) strokes.push({ x: Math.random() * W, y: Math.random() * H, life: 40 + Math.random() * 90, h: (hue + (Math.random() - .5) * 90 + 360) % 360, w: (1 + Math.random() * 3.5) * (W / 500) });
    ctx.lineCap = "round";
    for (const s of strokes) {
      const a = field(s.x / W, s.y / H, t), nx = s.x + Math.cos(a) * 2.4 * (W / 500), ny = s.y + Math.sin(a) * 2.4 * (W / 500);
      ctx.strokeStyle = `hsla(${s.h} 85% ${55 + progress * 15}% / ${.10 + progress * .14})`; ctx.lineWidth = s.w;
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(nx, ny); ctx.stroke();
      s.x = nx; s.y = ny; s.life--;
      if (s.life <= 0 || s.x < 0 || s.x > W || s.y < 0 || s.y > H) Object.assign(s, { x: Math.random() * W, y: Math.random() * H, life: 40 + Math.random() * 90 });
    }
    ctx.globalCompositeOperation = "source-over";
    requestAnimationFrame(frame);
  }
  if (!reduce()) requestAnimationFrame(frame); else { size(); }
  return { setProgress(f) { progress = Math.max(0, Math.min(1, f || 0)); }, stop() { dead = true; } };
}

// the strip of phases under a card: [key, label]
function phases(list) {
  const row = el("div", "gc-phases");
  for (const [k, label] of list) row.appendChild(el("span", "", label)).dataset.k = k;
  let cur = "";
  return {
    row,
    set(k) {
      if (k === cur) return; cur = k;
      let seen = false;
      for (const s of row.children) { const now = s.dataset.k === k; if (now) seen = true; s.classList.toggle("on", now); s.classList.toggle("done", !seen && !now); }
    },
  };
}
// the caption: title, detail, value, progress line, timer
function caption() {
  const c = el("div", "gc-caption", `<div class="gc-line"><strong role="status"></strong><span class="gc-value"></span></div>
    <div class="gc-track" role="progressbar"><i></i></div><div class="gc-line gc-sub"><small class="gc-detail"></small><small class="gc-time"></small></div>`);
  const title = c.querySelector("strong"), value = c.querySelector(".gc-value"), track = c.querySelector(".gc-track"), detail = c.querySelector(".gc-detail"), time = c.querySelector(".gc-time");
  return {
    el: c, time,
    set(label, note = "", pct = null) {
      if (title.textContent !== label) title.textContent = label;
      detail.textContent = note || "";
      track.setAttribute("aria-label", label);
      const known = Number.isFinite(pct);
      track.classList.toggle("measured", known);
      value.textContent = known ? Math.round(Math.max(0, Math.min(100, pct))) + "%" : "";
      if (known) { track.setAttribute("aria-valuenow", String(Math.round(pct))); track.firstElementChild.style.transform = `scaleX(${Math.max(0, Math.min(1, pct / 100))})`; }
      else { track.removeAttribute("aria-valuenow"); track.firstElementChild.style.removeProperty("transform"); }
    },
  };
}

// ---------- the picture card ----------
function picture(width, height, prompt) {
  const card = el("div", "gen-wait gc gc-pic");
  card.style.setProperty("--gen-ratio", String(width / height));
  const stage = el("div", "gc-stage"); stage.style.aspectRatio = width + " / " + height;
  const cv = el("canvas", "gc-paint"); cv.setAttribute("aria-hidden", "true");
  const sweep = el("i", "gc-sweep"); sweep.setAttribute("aria-hidden", "true");
  stage.append(cv, sweep, el("span", "gc-size", width + " × " + height));
  const ph = phases([["prompt", "Prompt"], ["load", "Model"], ["draw", "Drawing"], ["finish", "Finishing"]]);
  const cap = caption();
  card.append(stage, ph.row, cap.el);
  const hue = hashHue(prompt);
  card.style.setProperty("--gc-hue", hue);
  const paint = painter(cv, hue);
  let fraction = 0, previous = null, closed = false, revision = 0, shown = 0;
  const t0 = Date.now(), tick = setInterval(() => { cap.time.textContent = fmtTime((Date.now() - t0) / 1000); }, 500);
  const blur = () => (previous ? previous.style.filter = `blur(${(14 * Math.pow(1 - fraction, 1.6)).toFixed(1)}px) saturate(${(0.75 + fraction * .25).toFixed(2)})` : 0);
  return {
    card,
    update(label, note = "", pct = null) {
      if (closed) return;
      cap.set(label, note, pct);
      ph.set(/prompt/i.test(label) ? "prompt" : /^(Starting|Loading)/i.test(label) ? "load" : /^Finish/i.test(label) ? "finish" : /Drawing|Rendering|Building/i.test(label) ? "draw" : "prompt");
    },
    preview(data, mime) {
      const seq = ++revision, img = new Image();
      img.alt = ""; img.className = "gc-prev";
      img.onload = () => {
        if (closed || seq <= shown) return; shown = seq;
        stage.insertBefore(img, sweep);
        if (!previous) card.classList.add("has-preview");
        const old = previous; previous = img; blur();
        if (old) { old.classList.add("out"); setTimeout(() => old.remove(), 380); }
        sweep.classList.remove("go"); void sweep.offsetWidth; sweep.classList.add("go");
      };
      img.src = "data:" + (mime || "image/jpeg") + ";base64," + data;
    },
    draw(f = 0) { card.classList.add("drawing"); fraction = f; paint?.setProgress(f); blur(); },
    stop() { closed = true; paint?.stop(); clearInterval(tick); },
  };
}

// ---------- the 3D card ----------
// the stages in the order the PC runs them, with how long each took on an idle RTX 5070 (seconds: for the time left)
const STAGES3D = [["picture", 22], ["start", 15], ["cut", 4], ["rough", 6], ["shape", 7], ["detail", 70], ["mesh", 14], ["unwrap", 32], ["normal", 10], ["shadow", 64], ["paint", 64], ["colour", 21], ["save", 3]];
const GROUP = { picture: "picture", start: "cut", cut: "cut", rough: "shape", shape: "shape", detail: "shape", mesh: "mesh", unwrap: "mesh", normal: "bake", shadow: "bake", paint: "paint", colour: "paint", save: "paint" };
const WORDS = { picture: "Drawing the picture", start: "Starting the 3D engine", cut: "Cutting out the subject", rough: "Finding the rough shape", shape: "Shaping", detail: "Adding detail", mesh: "Making a clean mesh", unwrap: "Unfolding the surface", normal: "Baking the normal map", shadow: "Baking the shadows", paint: "Painting the materials", colour: "Baking the colours", save: "Saving the model" };

const bytes = (b64) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
// The rough structure as the PC sends it: n cells across, x,y,z per filled outer cell (y up, z towards the camera). The cells the
// camera sees take their colour from the cut-out, laid over the structure's own front; the others the cut-out's average, so nothing
// is painted where the picture says nothing.
function realVoxels({ n, cells }, cut) {
  const at = typeof cells === "string" ? bytes(cells) : cells, out = [], front = new Map(), full = new Set();
  const lo = [n, n, n], hi = [0, 0, 0];
  for (let i = 0; i + 2 < at.length; i += 3) {
    const [x, y, z] = [at[i], at[i + 1], at[i + 2]];
    out.push({ i: x, j: y, k: z }); full.add((x * n + y) * n + z);
    [x, y, z].forEach((v, c) => { if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; });
    const f = y * n + x; if (!(front.get(f) >= z)) front.set(f, z);
  }
  if (!out.length) return null;
  const size = hi.map((h, c) => h - lo[c] + 1), k = 1 / Math.hypot(...size), clay = cut ? cut.mean : [200, 196, 188];
  const has = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < n && y < n && z < n && full.has((x * n + y) * n + z);
  for (const p of out) {
    p.x = (p.i - lo[0] + .5 - size[0] / 2) * k; p.y = -(p.j - lo[1] + .5 - size[1] / 2) * k; p.z = (p.k - lo[2] + .5 - size[2] / 2) * k;
    // which way the surface looks here: away from the filled neighbours
    let a = 0, b = 0, c = 0;
    for (let dx = -1; dx < 2; dx++) for (let dy = -1; dy < 2; dy++) for (let dz = -1; dz < 2; dz++) if (has(p.i + dx, p.j + dy, p.k + dz)) { a -= dx; b -= dy; c -= dz; }
    const l = Math.hypot(a, b, c) || 1; p.nx = a / l; p.ny = -b / l; p.nz = c / l;
    p.c = (cut && front.get(p.j * n + p.i) - p.k < 2 && cut.at((p.i - lo[0] + .5) / size[0], 1 - (p.j - lo[1] + .5) / size[1])) || clay;
  }
  out.cell = k;
  return out;
}
// the cut-out's colours: at(u, v) inside the subject's own frame, 0..1 from its top left; null where it is see-through
function cutColours(img, N = 128) {
  const c = document.createElement("canvas"); c.width = c.height = N;
  const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, N, N);
  const d = x.getImageData(0, 0, N, N).data; let x0 = N, y0 = N, x1 = -1, y1 = -1, sum = [0, 0, 0], cnt = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = (j * N + i) * 4; if (d[q + 3] < 128) continue; x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); for (let e = 0; e < 3; e++) sum[e] += d[q + e]; cnt++; }
  if (!cnt) return null;
  return { mean: sum.map((s) => s / cnt), at(u, v) { const q = (Math.min(N - 1, Math.floor(y0 + v * (y1 - y0 + 1))) * N + Math.min(N - 1, Math.floor(x0 + u * (x1 - x0 + 1)))) * 4; return d[q + 3] < 128 ? null : [d[q], d[q + 1], d[q + 2]]; } };
}
function voxelView(cv) {
  const ctx = cv.getContext("2d"); if (!ctx) return null;
  let pts = null, dead = false; const t0 = performance.now(), still = reduce();
  const frame = (now) => {
    if (dead || !cv.isConnected) return;
    const d = Math.min(2, devicePixelRatio || 1), r = cv.getBoundingClientRect(), W = Math.round(r.width * d), H = Math.round(r.height * d);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    ctx.clearRect(0, 0, W, H);
    const t = still ? 1 : (now - t0) / 1000, yaw = Math.sin(t * .55) * .9, ca = Math.cos(yaw), sa = Math.sin(yaw), ct = Math.cos(.2), st = Math.sin(.2), S = Math.min(W, H) * .86;
    for (const p of pts || []) {
      const x = p.x * ca + p.z * sa, z = -p.x * sa + p.z * ca, z2 = z * ct - p.y * st, per = 2.2 / (2.2 - z2);      // z2: towards the eye
      p.sx = W / 2 + x * S * per; p.sy = H / 2 + (p.y * ct + z * st) * S * per; p.sz = z2; p.s = pts.cell * S * per * 1.12;
      const nx = p.nx * ca + p.nz * sa, nz = -p.nx * sa + p.nz * ca; p.l = .5 + .5 * Math.max(0, nx * -.4 + p.ny * -.6 + nz * .7);
    }
    (pts || []).sort((a, b) => a.sz - b.sz);
    for (const p of pts || []) { ctx.fillStyle = `rgb(${p.c[0] * p.l | 0},${p.c[1] * p.l | 0},${p.c[2] * p.l | 0})`; ctx.fillRect(p.sx - p.s / 2, p.sy - p.s / 2, p.s, p.s); }
    if (!still) requestAnimationFrame(frame);
  };
  return { set(v) { const first = !pts; pts = v; if (first || still) requestAnimationFrame(frame); }, stop() { dead = true; } };
}

function threeD({ fromText = false } = {}) {
  const card = el("div", "gen-wait gc gc-3d");
  card.style.setProperty("--gen-ratio", "1");
  const stage = el("div", "gc-stage gc-studio"); stage.style.aspectRatio = "1 / 1";
  const paintCv = el("canvas", "gc-paint"), pic = el("div", "gc-pic3"), cutCv = el("canvas", "gc-cut"), vox = el("canvas", "gc-vox"), clayBox = el("div", "gc-clay"), glow = el("i", "gc-glow");
  [paintCv, vox, cutCv].forEach((c) => c.setAttribute("aria-hidden", "true"));
  const floor = el("i", "gc-floor"); floor.setAttribute("aria-hidden", "true");
  const label = el("span", "gc-badge");
  stage.append(floor, paintCv, pic, cutCv, vox, clayBox, glow, label);
  const segs = [["picture", "Picture"], ["cut", "Cut out"], ["shape", "Shape"], ["mesh", "Mesh"], ["bake", "Bake"], ["paint", "Paint"]].filter(([k]) => fromText || k !== "picture");
  const line = el("div", "gc-timeline");
  for (const [k, l] of segs) { const s = el("div", "gc-seg", `<i><b></b></i><span>${l}</span>`); s.dataset.k = k; line.appendChild(s); }
  const cap = caption();
  card.append(stage, line, cap.el);
  const order = STAGES3D.filter(([k]) => fromText || k !== "picture"), total = order.reduce((s, [, w]) => s + w, 0);
  let cur = fromText ? "picture" : "start", within = 0, closed = false, colours = null, raw = null, voxv = null, viewer = null, paint = null, img = null, stageAt = Date.now(), done = new Map();
  const t0 = Date.now();
  const tick = setInterval(() => {
    if (closed) return;
    const el2 = (Date.now() - t0) / 1000;
    // time left: the stages still to come, at the pace so far (stages done took this much longer or shorter than on an idle PC)
    let doneW = 0, spent = 0; for (const [k, w] of order) { if (done.has(k)) { doneW += w; spent += done.get(k); } }
    const pace = doneW > 20 ? Math.min(6, Math.max(.4, spent / doneW)) : 1;
    const ci = order.findIndex(([k]) => k === cur), curW = ci >= 0 ? order[ci][1] : 0;
    const left = order.slice(ci + 1).reduce((s, [, w]) => s + w, 0) * pace + Math.max(curW * pace * (1 - within), curW * pace - (Date.now() - stageAt) / 1000, 0);
    cap.time.textContent = fmtTime(el2) + (el2 > 8 && ci >= 0 ? " · about " + (left > 90 ? Math.round(left / 60) + " min" : Math.max(5, Math.round(left / 5) * 5) + " s") + " left" : "");
    const pct = ((order.slice(0, Math.max(0, ci)).reduce((s, [, w]) => s + w, 0) + curW * within) / total) * 100;
    cap.set((api._stageSet ? WORDS[cur] : api._label || WORDS[cur]) || "Working", cap.note || "", api._stageSet || cur === "picture" ? pct : null);
  }, 400);
  const paintSegs = () => {
    const g = GROUP[cur]; let seen = false;
    for (const s of line.children) {
      const now = s.dataset.k === g; if (now) seen = true;
      s.classList.toggle("on", now); s.classList.toggle("done", !seen && !now);
      const inGroup = order.filter(([k]) => GROUP[k] === s.dataset.k), idx = inGroup.findIndex(([k]) => k === cur);
      const f = !seen && !now ? 1 : now ? (inGroup.slice(0, idx).reduce((a, [, w]) => a + w, 0) + (inGroup[idx]?.[1] || 0) * within) / inGroup.reduce((a, [, w]) => a + w, 0) : 0;
      s.querySelector("b").style.transform = `scaleX(${Math.max(0, Math.min(1, f))})`;
    }
  };
  const show = (what) => { card.dataset.show = what; };
  if (fromText && !reduce()) paint = painter(paintCv, 210);
  show(fromText ? "paint" : "studio");
  const drawVoxels = () => {
    const v = raw && !viewer && realVoxels(raw, colours); if (!v) return false;
    if (!voxv) voxv = voxelView(vox);
    voxv?.set(v); return !!voxv;
  };
  // what there is to see now: the furthest the PC has come
  const best = () => {
    if (viewer) return cur === "save" ? "done" : GROUP[cur] === "paint" || GROUP[cur] === "bake" ? "clay paint" : "clay";
    return voxv ? "voxels" : colours ? "cut" : img ? "picture" : fromText ? "paint" : "studio";
  };
  const api = {
    card,
    update(label, note = "") { if (closed) return; cap.note = note; if (label) api._label = label; },
    preview(data, mime) { api.picture(data, mime); },
    picture(data, mime) {
      if (closed || !data) return;
      const im = new Image();
      im.onload = () => {
        if (closed) return;
        img = im; pic.style.backgroundImage = `url("${im.src}")`;
        show(best());
        if (cur === "picture") { const f = within; pic.style.filter = `blur(${(10 * Math.pow(1 - f, 1.5)).toFixed(1)}px)`; }
        else pic.style.filter = "";
      };
      im.src = "data:" + (mime || "image/png") + ";base64," + String(data).replace(/^data:[^,]+,/, "");
    },
    stage(k) {
      if (closed || !k || k === cur) return;
      done.set(cur, (Date.now() - stageAt) / 1000); stageAt = Date.now(); within = 0;
      cur = k; api._stageSet = true; paintSegs();
      label.textContent = WORDS[k] || "";
      if (paint && k !== "picture") { paint.stop(); paint = null; }
      if (k !== "picture") pic.style.filter = "";
      show(best());
    },
    steps(c, t) { if (closed || !t) return; within = Math.max(0, Math.min(1, c / t)); paintSegs(); if (cur === "picture") { paint?.setProgress(within); if (img) pic.style.filter = `blur(${(10 * Math.pow(1 - within, 1.5)).toFixed(1)}px)`; } },
    cutout(b64) {
      if (closed || !b64) return;
      const im = new Image();
      im.onload = () => {
        if (closed) return;
        try { colours = cutColours(im); } catch {}
        if (!colours) return;
        cutCv.width = im.naturalWidth; cutCv.height = im.naturalHeight; cutCv.getContext("2d").drawImage(im, 0, 0);
        drawVoxels(); show(best());
      };
      im.src = "data:image/png;base64," + b64;
    },
    voxels(v) { if (closed || !v || !(v.n > 0) || !v.cells) return; raw = v; if (drawVoxels()) show(best()); },
    // the shape itself: the first pass, then the clean one takes its place, seen from the same side
    async clay(b64) {
      if (closed || !window.view3d) return;
      const box = el("div"); box.style.cssText = "position:absolute;inset:0"; let next = null;
      try {
        clayBox.appendChild(box);
        next = view3d.mount(box, bytes(b64).buffer, { clay: true, transparent: true, from: viewer?.viewer });
        await next.ready;
        if (closed) return next.dispose();
        const old = viewer; viewer = next; while (clayBox.firstChild !== box) clayBox.firstChild.remove();
        old?.dispose(); voxv?.stop(); voxv = null;
        show(best());
        clayBox.title = "The shape, still without its materials: drag to turn it";
      } catch { next?.dispose(); box.remove(); }
    },
    draw() {},
    stop() { closed = true; clearInterval(tick); paint?.stop(); voxv?.stop(); viewer?.dispose(); },
  };
  paintSegs();
  return api;
}

window.genCards = { picture, threeD };
})();
