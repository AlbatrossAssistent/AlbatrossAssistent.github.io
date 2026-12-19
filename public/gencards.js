"use strict";
// The cards that stand in a chat while a picture or a 3D model is being made (app.js: generationCard, generateImage).
//
// Picture: a canvas that paints itself (soft light drifting, brush strokes gathering as the steps go), then the live previews
// from the PC, blurred at first and sharper with every step, a light passing over each new one. Under it: where it is
// (prompt, model, drawing, finishing), the step, a timer.
//
// 3D model: the picture it starts from (drawn first for text to 3D) is cut out, then lifts into turning voxels shaped like the
// object, finer at every shape stage; as soon as the PC has the real shape (threed.js sends a light copy, ~30k faces) it turns
// there as clay, and while it is baked and painted a glow sweeps over it. A timeline of the stages, with the time left.
//
// genCards.picture(width, height, prompt) and genCards.threeD({ fromText }) return { card, update(label, note, pct), preview(b64, mime),
// draw(fraction), stop() }; the 3D one also: picture(b64, mime), stage(key), steps(done, total), clay(glbBase64).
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

// a cut-out of the picture: the background is what looks like its border (the subject sits in the middle, on a plain ground)
function cutOut(img, n = 192) {
  const c = document.createElement("canvas"); c.width = c.height = n;
  const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, n, n);
  const d = x.getImageData(0, 0, n, n).data, px = (i, j) => { const k = (j * n + i) * 4; return [d[k], d[k + 1], d[k + 2]]; };
  const border = []; for (let i = 0; i < n; i += 3) border.push(px(i, 0), px(i, n - 1), px(0, i), px(n - 1, i));
  const bg = [0, 1, 2].map((c) => border.map((p) => p[c]).sort((a, b) => a - b)[border.length >> 1]);
  const spread = Math.max(18, border.reduce((s, p) => s + Math.hypot(p[0] - bg[0], p[1] - bg[1], p[2] - bg[2]), 0) / border.length * 2.2);
  const mask = new Float32Array(n * n), col = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = px(i, j), dist = Math.hypot(p[0] - bg[0], p[1] - bg[1], p[2] - bg[2]); mask[j * n + i] = Math.min(1, Math.max(0, (dist - spread) / spread)); col.push(p); }
  // only the biggest piece: soft shadows on the ground and specks stay out
  const seen = new Int32Array(n * n).fill(-1); let best = -1, bestSize = 0;
  for (let s0 = 0; s0 < n * n; s0++) {
    if (seen[s0] >= 0 || mask[s0] < .5) continue;
    const stack = [s0]; seen[s0] = s0; let size = 0;
    while (stack.length) { const k = stack.pop(); size++; const i = k % n, j = (k / n) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= n || b >= n) continue; const q = b * n + a; if (seen[q] < 0 && mask[q] >= .5) { seen[q] = s0; stack.push(q); } } }
    if (size > bestSize) { bestSize = size; best = s0; }
  }
  if (best >= 0) for (let k = 0; k < n * n; k++) if (seen[k] !== best) mask[k] = Math.min(mask[k], .2);
  // if almost everything (or nothing) counts as the subject, guess a soft disc in the middle
  const share = mask.reduce((s, v) => s + v, 0) / (n * n);
  if (share < .03 || share > .85) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) mask[j * n + i] = Math.hypot(i / n - .5, j / n - .52) < .32 ? 1 : 0;
  return { n, mask, col };
}
// voxels from the cut-out: the silhouette, given depth (thicker in the middle of each row), coarse to fine
function voxels(cut, grid) {
  const { n, mask, col } = cut, step = n / grid, out = [], rows = [];
  for (let gy = 0; gy < grid; gy++) {
    const row = []; for (let gx = 0; gx < grid; gx++) { const i = Math.floor((gx + .5) * step), j = Math.floor((gy + .5) * step); row.push(mask[j * n + i] > .5 ? col[j * n + i] : null); }
    const xs = row.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
    rows.push(xs.length ? { gy, row, xs } : null);
  }
  // a shadow on the ground: rows near the bottom much wider than the object above them
  const full = rows.filter(Boolean), widths = full.map((r) => r.xs.length).sort((a, b) => a - b), med = widths[widths.length >> 1] || 1;
  const top = full.length ? full[0].gy : 0, bottom = full.length ? full[full.length - 1].gy : 0;
  const solid = grid <= 14;
  for (const r of full) {
    if (r.gy > top + (bottom - top) * .7 && r.xs.length > med * 1.5) continue;
    const { gy, row, xs } = r, mid = (xs[0] + xs[xs.length - 1]) / 2, half = (xs[xs.length - 1] - xs[0]) / 2 + .5;
    row.forEach((c, gx) => {
      if (!c) return;
      const depth = Math.max(0, Math.round(Math.sqrt(Math.max(0, half * half - (gx - mid) ** 2)) * .7));
      const edge = !row[gx - 1] || !row[gx + 1];
      for (let z = -depth; z <= depth; z++) if (solid || edge || z === -depth || z === depth) out.push({ x: (gx + .5) / grid - .5, y: (gy + .5) / grid - .5, z: z / grid, c });
    });
  }
  // centred, and as big as the frame allows
  if (out.length) {
    const xs = out.map((p) => p.x), ys = out.map((p) => p.y), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const k = .72 / Math.max(.2, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    for (const p of out) { p.x = (p.x - cx) * k; p.y = (p.y - cy) * k; p.z *= k; }
    out.scale = k;
  }
  return out;
}
function voxelView(cv) {
  const ctx = cv.getContext("2d"); if (!ctx) return null;
  let pts = [], target = [], grid = 12, dead = false, t0 = performance.now(), lift = 0;
  const frame = (now) => {
    if (dead || !cv.isConnected) return;
    const d = Math.min(2, devicePixelRatio || 1), r = cv.getBoundingClientRect(), W = Math.round(r.width * d), H = Math.round(r.height * d);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    ctx.clearRect(0, 0, W, H);
    const t = (now - t0) / 1000, yaw = Math.sin(t * .55) * .9, ca = Math.cos(yaw), sa = Math.sin(yaw), tilt = .18, ct = Math.cos(tilt), st = Math.sin(tilt);
    lift = Math.min(1, lift + .02);
    // points ease from where they were to where they belong at this grid size
    if (target !== pts) { for (let i = 0; i < target.length; i++) { const p = target[i]; p.dx = p.dx == null ? 0 : p.dx * .9; } }
    const S = Math.min(W, H) * .78, cell = S / grid * .86 * (target.scale || 1);
    const proj = target.map((p) => {
      const z = p.z * lift, x = p.x * ca + z * sa, zz = -p.x * sa + z * ca, y = p.y * ct - zz * st, z2 = p.y * st + zz * ct, persp = 1 / (1.7 + z2) * 1.7;
      return { sx: W / 2 + x * S * persp, sy: H / 2 + y * S * persp, z: z2, p, s: cell * persp };
    }).sort((a, b) => b.z - a.z);
    for (const q of proj) {
      const shade = .55 + .45 * (1 - (q.z + .5)), [r0, g0, b0] = q.p.c;
      ctx.fillStyle = `rgb(${r0 * shade | 0},${g0 * shade | 0},${b0 * shade | 0})`;
      ctx.fillRect(q.sx - q.s / 2, q.sy - q.s / 2, q.s, q.s);
      if (q.s > 5) { ctx.fillStyle = "rgba(255,255,255,.10)"; ctx.fillRect(q.sx - q.s / 2, q.sy - q.s / 2, q.s, Math.max(1, q.s * .18)); }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return {
    set(cut, g) { grid = g; const v = voxels(cut, g); const MAX = 2600; target = v.length > MAX ? Object.assign(v.filter((_, i) => i % Math.ceil(v.length / MAX) === 0), { scale: v.scale }) : v; },
    stop() { dead = true; },
  };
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
  let cur = fromText ? "picture" : "start", within = 0, closed = false, cut = null, voxv = null, viewer = null, paint = null, img = null, stageAt = Date.now(), done = new Map();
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
  const startVoxels = () => { if (!voxv && cut && !reduce()) voxv = voxelView(vox); };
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
        if (cur === "picture" || cur === "start" || cur === "cut") show("picture");
        if (cur === "picture") { const f = within; pic.style.filter = `blur(${(10 * Math.pow(1 - f, 1.5)).toFixed(1)}px)`; }
        else pic.style.filter = "";
        try { cut = cutOut(im); } catch { cut = null; }
        if (cut && cur !== "picture") api.stage(cur, true);
      };
      im.src = "data:" + (mime || "image/png") + ";base64," + String(data).replace(/^data:[^,]+,/, "");
    },
    stage(k, again) {
      if (closed || !k || (k === cur && !again)) return;
      if (k !== cur) { done.set(cur, (Date.now() - stageAt) / 1000); stageAt = Date.now(); within = 0; }
      cur = k; api._stageSet = true; paintSegs();
      label.textContent = WORDS[k] || "";
      if (paint && k !== "picture") { paint.stop(); paint = null; }
      if (k === "picture") return show(img ? "picture" : "paint");
      if (k === "start" || k === "cut") { if (img) { pic.style.filter = ""; show("cut"); drawCut(); } return; }
      if (viewer) return show(k === "save" ? "done" : GROUP[k] === "paint" || GROUP[k] === "bake" ? "clay paint" : "clay");
      if (cut) { startVoxels(); voxv?.set(cut, k === "rough" ? 12 : k === "shape" ? 22 : 36); show("voxels"); }
    },
    steps(c, t) { if (closed || !t) return; within = Math.max(0, Math.min(1, c / t)); paintSegs(); if (cur === "picture") { paint?.setProgress(within); if (img) pic.style.filter = `blur(${(10 * Math.pow(1 - within, 1.5)).toFixed(1)}px)`; } },
    async clay(b64) {
      if (closed || !window.view3d || viewer) return;
      try {
        const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        viewer = view3d.mount(clayBox, u.buffer, { clay: true, transparent: true });
        await viewer.ready;
        if (closed) return;
        voxv?.stop(); voxv = null;
        show(GROUP[cur] === "paint" || GROUP[cur] === "bake" ? "clay paint" : "clay");
        clayBox.title = "The shape, still without its materials: drag to turn it";
      } catch { viewer = null; }
    },
    draw() {},
    stop() { closed = true; clearInterval(tick); paint?.stop(); voxv?.stop(); viewer?.dispose(); },
  };
  // the cut-out: the background fades away around the subject
  function drawCut() {
    if (!cut || !img) return;
    const n = 256, x = cutCv.getContext("2d"); cutCv.width = cutCv.height = n;
    x.drawImage(img, 0, 0, n, n);
    const m = document.createElement("canvas"); m.width = m.height = cut.n; const mx = m.getContext("2d"), md = mx.createImageData(cut.n, cut.n);
    for (let i = 0; i < cut.mask.length; i++) { md.data[i * 4 + 3] = cut.mask[i] * 255; }
    mx.putImageData(md, 0, 0);
    x.globalCompositeOperation = "destination-in"; x.imageSmoothingEnabled = true; x.drawImage(m, 0, 0, n, n); x.globalCompositeOperation = "source-over";
  }
  paintSegs();
  return api;
}

window.genCards = { picture, threeD };
})();
