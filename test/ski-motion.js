"use strict";
// MADE-UP signals of a phone's accelerometer and gyroscope, on skis, in a car, on a lift and so on. Nobody has measured these on a slope: they
// follow from simple physics (gravity, the push in a turn, a leg that works, a road that shakes) with guessed strengths. They show that the
// arithmetic is right and that the limits separate what they should; whether the limits fit a real pocket only a real ski day can tell.
// windows() does what Motion.kt does, written a second time, so that one checks the other.
const mul = (a, b) => a.map((r) => [0, 1, 2].map((j) => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j])), tr = (a) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[j][i])), on = (a, v) => a.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const rx = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]], ry = (a) => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]], rz = (a) => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
const rad = Math.PI / 180, S = Math.sin, TAU = 2 * Math.PI;
/** shake: m/s2 of noise by the ground; body(t, turn) -> [pitch, roll, extra yaw] in degrees; bump(t) -> m/s2 up and down */
const KINDS = {
  ski: { shake: 2.4, body: (t, w) => [14 * S(t * 2.1) + 7 * S(t * 13), w * 40 + 5 * S(t * 11), 5 * S(t * 9)], bump: (t) => 2.2 * S(t * 2.1) },
  glide: { shake: 1.2, body: (t) => [4 * S(t * 1.3) + 1.5 * S(t * 9), 2 * S(t * 1.1), 2 * S(t * .7)], bump: () => 0 },
  car: { shake: .22, body: (t) => [.5 * S(t * 7), .8 * S(t * 5), 0], bump: () => 0 },
  bumpy: { shake: 1.3, body: (t) => [1.2 * S(t * 9), 1.6 * S(t * 7), 0], bump: (t) => .8 * S(t * 9) },
  bus: { shake: .4, body: (t) => [.6 * S(t * 4), 1.2 * S(t * 3), 0], bump: (t) => .2 * S(t * 8) },
  hand: { shake: .5, body: (t) => [22 * S(t * 1.7) + 5 * S(t * 6), 15 * S(t * 1.1), 70 * S(t * .53) + 40 * S(t * .31)], bump: () => 0 },
  chair: { shake: .15, body: (t) => [2 * S(t * 1.9), 1.5 * S(t * 1.3), 0], bump: (t) => (t % 22 < 2 ? 1.2 * S(t * 20) : 0) },
  gondola: { shake: .08, body: (t) => [.8 * S(t * 1.6), 1 * S(t), 0], bump: (t) => (t % 30 < 2 ? .7 * S(t * 18) : 0) },
  walk: { shake: 1, body: (t) => [28 * S(t * TAU * .9), 4 * S(t * TAU * .9), 6 * S(t * TAU * .9)], bump: (t) => 4.5 * Math.pow(Math.max(0, S(t * TAU * 1.8)), 3) },
};
/** the readings along a way: fix = [[second, x east, y north, speed]...]. mount: how the phone lies in the pocket. [[t, "a" or "g", x, y, z]...] */
function signal(fix, kind, { hz = 50, seed = 5, mount = [70, 25, 130] } = {}) {
  const K = KINDS[kind], M = mul(rz(mount[2] * rad), mul(ry(mount[1] * rad), rx(mount[0] * rad))); let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), g = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.73;
  // the heading, left positive, without jumps
  const H = []; let h = null; for (let i = 0; i < fix.length; i++) { const a = fix[Math.max(0, i - 2)], b = fix[Math.min(fix.length - 1, i + 2)], c = -Math.atan2(b[1] - a[1], b[2] - a[2]); h = h === null || Math.hypot(b[1] - a[1], b[2] - a[2]) < 3 ? h || 0 : h + ((c - h + 3 * Math.PI) % TAU + TAU) % TAU - Math.PI; H.push(h); }
  const T0 = fix[0][0], at = (t) => { const i = Math.max(0, Math.min(fix.length - 2, Math.floor(t - T0))), f = t - T0 - i; return [H[i] + (H[i + 1] - H[i]) * (f * f * (3 - 2 * f)), fix[i][3] + (fix[i + 1][3] - fix[i][3]) * f]; };
  const pose = (t) => { const w = (at(t + .3)[0] - at(t - .3)[0]) / .6, b = K.body(t - T0, w); return mul(rz(at(t)[0] + b[2] * rad), mul(ry(b[1] * rad), mul(rx(b[0] * rad), M))); };
  const out = [], end = fix[fix.length - 1][0], d = .002; let n = [0, 0, 0];
  for (let t = T0; t < end; t += 1 / hz) {
    const R = pose(t), Q = tr(R), [hd, v] = at(t), w = (at(t + .3)[0] - at(t - .3)[0]) / .6; n = n.map((q) => q * .4 + g() * K.shake * .75);
    const push = [-Math.cos(hd) * v * w + n[0] * .5, -Math.sin(hd) * v * w + n[1] * .5, 9.81 + n[2] * 1.2 + K.bump(t - T0)]; out.push([t, "a", ...on(Q, push).map((q) => q + g() * .02)]);
    const D = mul(Q, pose(t + d)); out.push([t, "g", (D[2][1] - D[1][2]) / 2 / d + g() * .004, (D[0][2] - D[2][0]) / 2 / d + g() * .004, (D[1][0] - D[0][1]) / 2 / d + g() * .004]);
  }
  return out;
}
/** Motion.kt once more: [[second, rough, tilt, yaw x 4]...] */
function windows(sig, gyro = true) {
  const out = []; let u = null, ts = 0, last = 0, w = null; const DEG = 180 / Math.PI;
  const close = () => { if (w && w.a.length >= 10) { const m = w.a.reduce((p, q) => p + q, 0) / w.a.length, r = Math.sqrt(w.a.reduce((p, q) => p + (q - m) ** 2, 0) / w.a.length), g = gyro && w.dt > 1.2; out.push([w.k, r, g ? Math.sqrt(w.s / w.dt) * DEG : -1, ...(g ? w.y : [0, 0, 0, 0])]); } };
  for (const [t, k, x, y, z] of sig) {
    if (k === "g" && !gyro) continue; const q = Math.floor(t / 2) * 2; if (!w || q !== w.k) { close(); w = { k: q, a: [], s: 0, dt: 0, y: [0, 0, 0, 0] }; }
    if (k === "a") { w.a.push(Math.hypot(x, y, z)); const f = u ? Math.min(1, (t - ts) / 4) : 1; u = u ? [u[0] + (x - u[0]) * f, u[1] + (y - u[1]) * f, u[2] + (z - u[2]) * f] : [x, y, z]; ts = t; continue; }
    const dt = t - last; last = t; if (!u || dt > .5 || dt <= 0) continue; const l = Math.hypot(...u), r = (x * u[0] + y * u[1] + z * u[2]) / l;
    w.y[Math.min(3, Math.floor((t - w.k) * 2))] += r * dt * DEG; w.s += Math.max(0, x * x + y * y + z * z - r * r) * dt; w.dt += dt; u = [u[0] - (y * u[2] - z * u[1]) * dt, u[1] - (z * u[0] - x * u[2]) * dt, u[2] - (x * u[1] - y * u[0]) * dt];
  }
  return out;
}
const line = (m) => `#m,${m[0]},${Math.round(m[1] * 100)},` + (m[2] < 0 ? ",,,," : [m[2], ...m.slice(3)].map((q) => Math.round(q) + 0).join(",")) + "\n";
module.exports = { KINDS, signal, windows, line };
