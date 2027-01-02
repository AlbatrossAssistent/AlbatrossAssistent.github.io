"use strict";
// Button sounds worked out like real objects, not played as notes: something small is struck. A burst of noise of a few thousandths of a
// second (the contact), then a handful of vibrations that are not multiples of each other, the high ones dying first (the body). Every
// press is a little different in pitch, strength and place, as with a real key. No pure tones, no melodies, no sound files.
// The same file is in Moonbase (public/) and Moonbase Ski (assets/); test/struck.js keeps them alike.
(() => {
const BODY = [[1, 1, 1], [2.57, .55, .6], [4.21, .3, .38], [6.3, .16, .24]];     // [times the lowest, loudness, how long it lasts]
const KINDS = { click: { hz: 1.7, long: .45, air: 1.7, dull: 9000 }, wood: { hz: 1, long: 1, air: .8, dull: 5200 }, soft: { hz: .55, long: 1.05, air: .55, dull: 1500 } };
const HITS = {                                                                     // [start (s), lowest Hz, fade (s), strength, contact noise]
  tap: [[0, 900, .006, 1, .6]],
  on: [[0, 760, .005, .5, .5], [.045, 1080, .008, 1, .6]], off: [[0, 1080, .005, .8, .5], [.05, 700, .009, 1, .5]],
  open: [[0, 640, .007, 1, .7], [.034, 990, .006, .6, .4]],
  ok: [[0, 610, .012, .65, .4], [.095, 850, .017, 1, .45]], bad: [[0, 300, .02, .9, .5], [.13, 250, .026, 1, .5]],
  go: [[0, 540, .011, .6, .45], [.09, 620, .012, .75, .45], [.18, 760, .018, 1, .45]],
  done: [[0, 520, .016, .6, .4], [.11, 660, .017, .75, .4], [.21, 930, .026, 1, .4]], note: [[0, 930, .014, .75, .4], [.1, 1210, .022, 1, .4]],
};
const LOUD = { tap: .5, on: .6, off: .55, open: .5, send: .4, ok: .8, bad: .85, go: .8, done: .85, note: .8 };
/** the samples (-1 to 1) of one press */
function render(name, rate, kind = "click", rnd = Math.random) {
  const K = KINDS[kind] || KINDS.click, off = (x, by) => x * (1 + (rnd() - .5) * 2 * by); let d;
  if (name === "send") {                                                           // away it goes: air, brushed from low to high
    const n = Math.round(rate * .17); d = new Float32Array(n); let low = 0, band = 0; const top = off(2300, .1) * (kind === "soft" ? .6 : 1);
    for (let i = 0; i < n; i++) { const x = i / n, f = 2 * Math.sin(Math.PI * (450 + (top - 450) * x) / rate), hi = rnd() * 2 - 1 - low - .9 * band; band += f * hi; low += f * band; d[i] = band * Math.sin(Math.PI * Math.pow(x, .7)) ** 2; }
  } else {
    const H = HITS[name], last = H[H.length - 1]; d = new Float32Array(Math.round(rate * (last[0] + Math.max(.03, last[2] * K.long * 8))));
    for (const [at, hz, fade, strong, air] of H) {
      const from = Math.round(rate * (at ? off(at, .06) : 0)), base = off(hz * K.hz, .05), v = off(strong, .12);
      for (const [r, a, l] of BODY) {
        const f = base * off(r, .02), t = fade * K.long * l, loud = v * a * (.55 + .9 * rnd()); if (f > rate * .42) continue;
        for (let i = from, w = 2 * Math.PI * f / rate; i < d.length; i++) { const s = (i - from) / rate; if (s > t * 8) break; d[i] += Math.sin(w * (i - from)) * loud * Math.exp(-s / t); }
      }
      let y = 0; const k = 1 - Math.exp(-2 * Math.PI * Math.min(base * 5, rate * .4) / rate);
      for (let i = from; i < d.length; i++) { const s = (i - from) / rate; if (s > .012) break; y += k * (rnd() * 2 - 1 - y); d[i] += y * v * air * K.air * 1.6 * Math.min(1, s / .0003) * Math.exp(-s / .0016); }
    }
  }
  let y = 0, top = 1e-6; const k = 1 - Math.exp(-2 * Math.PI * Math.min(K.dull, rate * .45) / rate), end = Math.round(rate * .004);
  for (let i = 0; i < d.length; i++) { y += k * (d[i] - y); d[i] = y * Math.min(1, (d.length - 1 - i) / end); top = Math.max(top, Math.abs(d[i])); }
  const g = LOUD[name] * off(1, .08) / top; for (let i = 0; i < d.length; i++) d[i] *= g; return d;
}
const has = (name) => name === "send" || !!HITS[name];
/** plays it through a node of an AudioContext that is running */
function play(c, out, name, kind) { const d = render(name, c.sampleRate, kind), b = c.createBuffer(1, d.length, c.sampleRate), s = c.createBufferSource(); b.getChannelData(0).set(d); s.buffer = b; s.connect(out); s.start(c.currentTime + .003); }
const Struck = { render, play, has, kinds: Object.keys(KINDS), names: [...Object.keys(HITS), "send"] };
if (typeof module !== "undefined" && module.exports) module.exports = Struck; else window.Struck = Struck;
})();
