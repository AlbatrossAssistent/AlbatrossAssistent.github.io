"use strict";
// Recognises a few movements you taught it: a word said without sound (lips) or written with a hidden pen (hand). Used by party.js.
//   A movement is a list of frames, each a list of numbers (how open the mouth is, where the pen hand is…). To compare two, both are
//   brought to the same length and laid over each other with a little stretching in time allowed (dynamic time warping), since
//   nobody says a word twice at the same speed. The nearest examples win. Everything is worked out on this device, kept only in
//   memory, and it can only tell apart what it was taught.
(() => {
const N = 24;      // frames every movement is brought to
// frames: [[t, [numbers]]…] -> N evenly spaced frames, the quiet beginning and end cut off
function shape(frames, { trim = true, pen = false } = {}) {
  let f = (frames || []).filter((x) => x && x[1] && x[1].every(Number.isFinite)); if (f.length < 6) return null;
  const dist = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0));
  if (trim) {
    const move = f.map((x, i) => (i ? dist(x[1], f[i - 1][1]) / Math.max(.01, x[0] - f[i - 1][0]) : 0)), sm = move.map((_, i) => { const w = move.slice(Math.max(0, i - 1), i + 2); return w.reduce((a, b) => a + b, 0) / w.length; });
    const top = [...sm].sort((a, b) => b - a)[Math.floor(sm.length * .05)] || 0, on = sm.map((v) => v > top * .16), a = on.indexOf(true), b = on.lastIndexOf(true);
    if (a >= 0) f = f.slice(Math.max(0, a - 2), b + 3);
    if (f.length < 5) return null;
  }
  const t0 = f[0][0], t1 = f[f.length - 1][0], D = f[0][1].length, out = []; let k = 0;
  for (let i = 0; i < N; i++) {
    const t = t0 + (t1 - t0) * i / (N - 1); while (k < f.length - 2 && f[k + 1][0] < t) k++;
    const p = f[k], q = f[Math.min(k + 1, f.length - 1)], u = q[0] > p[0] ? Math.max(0, Math.min(1, (t - p[0]) / (q[0] - p[0]))) : 0; out.push(Array.from({ length: D }, (_, d) => p[1][d] + (q[1][d] - p[1][d]) * u));
  }
  if (pen) {       // writing: where on the table and how big doesn't matter
    const lo = [0, 1].map((d) => Math.min(...out.map((r) => r[d]))), hi = [0, 1].map((d) => Math.max(...out.map((r) => r[d]))), s = Math.max(1e-4, hi[0] - lo[0], hi[1] - lo[1]);
    for (const r of out) for (const d of [0, 1]) r[d] = (r[d] - lo[d]) / s;
  }
  return { at: out, secs: t1 - t0 };
}
// each number's change from frame to frame beside the number itself, as everything is weighed by how much it varies in the examples
function weights(examples) {
  const D = examples[0].at[0].length, w = [];
  for (let d = 0; d < D; d++) { let s = 0, q = 0, n = 0; for (const e of examples) for (const r of e.at) { s += r[d]; q += r[d] * r[d]; n++; } const sd = Math.sqrt(Math.max(0, q / n - (s / n) ** 2)); w.push(1 / (sd + .03)); }
  return w;
}
function ready(e, w) {
  const z = e.at.map((r) => r.map((v, d) => v * w[d])), mean = z[0].map((_, d) => z.reduce((s, r) => s + r[d], 0) / z.length);
  return { rows: z.map((r, i) => { const p = z[Math.max(0, i - 1)], q = z[Math.min(z.length - 1, i + 1)]; return [...r.map((v, d) => v - mean[d] * .5), ...r.map((_, d) => (q[d] - p[d]) * 1.5)]; }), secs: e.secs };
}
function warp(a, b, band = 5) {
  const n = a.rows.length; let prev = new Float64Array(n + 1).fill(Infinity); prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    const row = new Float64Array(n + 1).fill(Infinity), x = a.rows[i - 1];
    for (let j = Math.max(1, i - band); j <= Math.min(n, i + band); j++) { const y = b.rows[j - 1]; let s = 0; for (let d = 0; d < x.length; d++) s += (x[d] - y[d]) ** 2; row[j] = Math.sqrt(s / x.length) + Math.min(prev[j - 1], prev[j] + .08, row[j - 1] + .08); }
    prev = row;
  }
  return prev[n] / n + .12 * Math.abs(Math.log((a.secs + .1) / (b.secs + .1)));
}
// taught: [{ word, shape }…] -> the words, likeliest first, with how sure (all together 1); null when there's nothing to choose between
function guess(taught, seen) {
  const words = [...new Set(taught.map((t) => t.word))]; if (!seen || words.length < 2) return null;
  const w = weights(taught.map((t) => t.shape)), me = ready(seen, w), all = taught.map((t) => ({ word: t.word, d: warp(me, ready(t.shape, w)) }));
  const per = words.map((word) => { const d = all.filter((x) => x.word === word).map((x) => x.d).sort((a, b) => a - b).slice(0, 2); return { word, d: d.reduce((a, b) => a + b, 0) / d.length }; }).sort((a, b) => a.d - b.d);
  const e = per.map((p) => Math.exp(-(p.d - per[0].d) * 12)), sum = e.reduce((a, b) => a + b, 0);
  return per.map((p, i) => ({ word: p.word, d: p.d, sure: e[i] / sum }));
}

// ---------- what the camera sees ----------
// the mouth: MediaPipe's face model gives "blendshapes" (how open, how round, how wide…), which don't change when you move your head
const MOUTH = ["jawOpen", "mouthClose", "mouthFunnel", "mouthPucker", "mouthRollLower", "mouthRollUpper", "mouthShrugLower", "mouthShrugUpper", "mouthSmileLeft", "mouthSmileRight", "mouthStretchLeft", "mouthStretchRight", "mouthLowerDownLeft", "mouthLowerDownRight", "mouthUpperUpLeft", "mouthUpperUpRight", "mouthPressLeft", "mouthPressRight"];
const LIP = [[13, 14], [61, 291], [0, 17], [82, 87], [312, 317], [78, 308]];      // pairs of points on the lips: how far apart, for the size of the face
function mouth(r) {
  const b = r?.faceBlendshapes?.[0]?.categories, p = r?.faceLandmarks?.[0]; if (!b || !p) return null;
  const m = {}; for (const c of b) m[c.categoryName] = c.score;
  const far = (i, j) => Math.hypot(p[i].x - p[j].x, (p[i].y - p[j].y) * (r.tall || 1), p[i].z - p[j].z), size = far(10, 152) || 1;
  return [...MOUTH.map((k) => m[k] || 0), ...LIP.map(([i, j]) => far(i, j) / size * 4)];
}
// the writing hand: where its thumb and first finger meet
function pen(r) { const p = r?.landmarks?.[0]; return p ? [(p[4].x + p[8].x) / 2, (p[4].y + p[8].y) / 2 * (r.tall || 1)] : null; }

const V = "1.5.0", LIB = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${V}`, MODEL = "https://storage.googleapis.com/mediapipe-models/";
const eyes = {}; let lib = null;
// "lips" or "pen" -> see(video, ms) gives one frame's numbers, or null when there's no face or hand
function eye(kind) {
  return eyes[kind] || (eyes[kind] = (async () => {
    lib = lib || import(`${LIB}/vision_bundle.mjs`); const M = await lib, files = await M.FilesetResolver.forVisionTasks(`${LIB}/wasm`);
    const make = (delegate) => kind === "lips" ? M.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL + "face_landmarker/face_landmarker/float16/1/face_landmarker.task", delegate }, runningMode: "VIDEO", numFaces: 1, outputFaceBlendshapes: true })
      : M.HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL + "hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task", delegate }, runningMode: "VIDEO", numHands: 1 });
    const t = await make("GPU").catch(() => make("CPU")), read = kind === "lips" ? mouth : pen; let last = 0;
    return (v, ms) => { last = Math.max(last + 1, ms); const r = t.detectForVideo(v, last); r.tall = (v.videoHeight || v.height) / (v.videoWidth || v.width); return read(r); };
  })().catch((e) => { delete eyes[kind]; lib = null; throw e; }));
}
const api = { shape, guess, mouth, pen, eye };
if (typeof module !== "undefined") module.exports = api; else window.Motion = api;
})();
