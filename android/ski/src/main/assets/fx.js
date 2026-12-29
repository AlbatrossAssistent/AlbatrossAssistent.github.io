"use strict";
// How the app feels: a small click (struck.js) and a short buzz for a press, another when something worked or went wrong, and a coloured message.
// Made here, no sound files. Settings > "Button sounds" ("taps") picks the kind or switches them off; the tunes of a day are Sound.kt's.
document.documentElement.classList.toggle("light", new URLSearchParams(location.search).get("theme") === "light");   // before anything is drawn: no dark flash
window.Fx = (() => {
const BUZZ = { tap: 8, on: 14, off: 10, ok: 18, bad: [30, 50, 30], go: [20, 60, 30] };
const api = window.Ski, sounds = () => !api || !api.pref || api.pref("taps") !== "0"; let ctx = null, idle = 0, at = 0;
function ring(name) {
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; if (!ctx) ctx = new AC(); const c = ctx, k = api && api.pref ? api.pref("taps") : "";
  const start = () => {
    if (c.state !== "running") return; const out = c.createGain(); out.gain.value = .3; out.connect(c.destination); Struck.play(c, out, name, k);
    clearTimeout(idle); idle = setTimeout(() => c.suspend().catch(() => {}), 2500);
  };
  if (c.state === "running") start(); else c.resume().then(start).catch(() => {});
}
/** a press and its result come right after each other: the result's tone is the one that counts */
function play(name) {
  const n = performance.now(); if (!Struck.has(name) || (name === "tap" && n - at < 90)) return; at = n;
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
