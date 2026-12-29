"use strict";
// How the app feels: a soft wooden tone and a short buzz for a press, another when something worked or went wrong, and a coloured message.
// Made here, no sound files. Settings > "Tones for buttons" ("taps") switches the tones off; the tunes of a day are Sound.kt's.
document.documentElement.classList.toggle("light", new URLSearchParams(location.search).get("theme") === "light");   // before anything is drawn: no dark flash
window.Fx = (() => {
const TUNES = {                                                                 // [start, Hz, seconds, loudness]
  tap: [[0, 620, .05, .3]], on: [[0, 587, .07, .4], [.06, 880, .14, .45]], off: [[0, 740, .07, .4], [.06, 494, .14, .4]],
  ok: [[0, 784, .09, .42], [.08, 1175, .26, .48]], bad: [[0, 330, .13, .5], [.12, 247, .26, .5]], go: [[0, 392, .1, .4], [.09, 587, .1, .42], [.18, 784, .3, .5]],
};
const BUZZ = { tap: 8, on: 14, off: 10, ok: 18, bad: [30, 50, 30], go: [20, 60, 30] };
const api = window.Ski, sounds = () => !api || !api.pref || api.pref("taps") !== "0"; let ctx = null, idle = 0, at = 0;
function ring(name) {
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; if (!ctx) ctx = new AC(); const c = ctx;
  const start = () => {
    if (c.state !== "running") return; const t0 = c.currentTime + .005, out = c.createGain(); out.gain.value = .16; out.connect(c.destination);
    for (const [s, f, len, loud] of TUNES[name]) for (const [k, part] of [[1, 1], [3.93, .13]]) {
      const o = c.createOscillator(), g = c.createGain(), t = t0 + s, e = t + len / (k > 1 ? 2.5 : 1); o.frequency.value = f * k;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud * part, t + .006); g.gain.exponentialRampToValueAtTime(.0004, e + .04); o.connect(g).connect(out); o.start(t); o.stop(e + .06);
    }
    clearTimeout(idle); idle = setTimeout(() => c.suspend().catch(() => {}), 2500);
  };
  if (c.state === "running") start(); else c.resume().then(start).catch(() => {});
}
/** a press and its result come right after each other: the result's tone is the one that counts */
function play(name) {
  const n = performance.now(); if (!TUNES[name] || (name === "tap" && n - at < 90)) return; at = n;
  try { if (sounds()) ring(name); } catch {} try { if (navigator.vibrate && navigator.userActivation && navigator.userActivation.isActive) navigator.vibrate(BUZZ[name]); } catch {}
}
/** a message above the tabs: kind ok, bad, break or empty */
let box = null, gone = 0;
function say(text, kind = "ok", tone = kind === "bad" ? "bad" : "ok") {
  if (!box) { box = document.createElement("div"); box.id = "snack"; box.setAttribute("role", "status"); document.body.append(box); }
  box.className = ""; void box.offsetWidth; box.textContent = text; box.className = "on " + kind; if (tone) play(tone); clearTimeout(gone); gone = setTimeout(() => (box.className = ""), kind === "bad" ? 3600 : 2200);
}
return { play, say };
})();
