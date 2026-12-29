"use strict";
// How Moonbase feels: small sounds, a colour that spreads from where you press, coloured messages, and a short buzz on phones.
// Everything is made here (no sound files). The switches are in Settings → Appearance → Sounds and feedback; each device keeps its
// own choice. The sounds go through AudioContext, so they follow the speakers chosen in Input & Output (sound.js, loaded before).
(() => {
const KEY = "burrow.feel", BASE = { sounds: true, volume: 60, buzz: true };
let cfg = BASE;
try { cfg = { ...BASE, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch {} };

// [start (s), frequency (Hz), length (s), loudness, glide to (Hz)]: a soft mallet, like a small marimba
const TUNES = {
  tap: [[0, 740, .05, .28]],
  on: [[0, 587, .07, .4], [.06, 880, .13, .45]],
  off: [[0, 740, .07, .4], [.06, 494, .13, .4]],
  open: [[0, 523, .08, .32], [.05, 784, .14, .34]],
  send: [[0, 392, .16, .42, 880]],
  ok: [[0, 784, .09, .45], [.08, 1175, .24, .5]],
  bad: [[0, 330, .13, .55], [.12, 247, .26, .55]],
  done: [[0, 523, .16, .42], [.1, 659, .18, .42], [.2, 988, .42, .46]],
  note: [[0, 988, .2, .45], [.13, 1319, .4, .42]],
};
const BUZZ = { tap: 8, on: 12, off: 8, ok: 14, bad: [30, 50, 30], send: 12 };
let ctx = null, idle = 0, last = { name: "", at: -1e9 };
const now = () => performance.now();
/** places with a sound of their own: the PC's desktop, Jarvis (it listens), the games */
const quiet = () => ["jarvis-view", "remote-view", "aigames-view", "gated"].some((c) => document.body.classList.contains(c));

function ring(name) {
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  if (!ctx || ctx.state === "closed") ctx = new AC();
  const c = ctx, start = () => {
    if (c.state !== "running") return;                     // the browser wants a press first: stay silent, never play it late
    const t0 = c.currentTime + .005, out = c.createGain(), soft = c.createBiquadFilter();
    soft.type = "lowpass"; soft.frequency.value = 4200; out.gain.value = Math.pow(cfg.volume / 100, 1.6) * .34; out.connect(soft).connect(c.destination);
    for (const [at, f, len, loud, to] of TUNES[name]) for (const [k, part] of [[1, 1], [3.93, .13]]) {
      const o = c.createOscillator(), g = c.createGain(), t = t0 + at, e = t + len / (k > 1 ? 2.5 : 1);
      o.frequency.setValueAtTime(f * k, t); if (to) o.frequency.exponentialRampToValueAtTime(to * k, e);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud * part, t + .006); g.gain.exponentialRampToValueAtTime(.0004, e + .04);
      o.connect(g).connect(out); o.start(t); o.stop(e + .06);
    }
    clearTimeout(idle); idle = setTimeout(() => { if (ctx === c && c.state === "running") c.suspend().catch(() => {}); }, 2500);
  };
  if (c.state === "running") return start();
  const asked = now(); c.resume().then(() => { if (now() - asked < 400) start(); }).catch(() => {});
}
/** always: also with the sounds off (the Listen button) */
function play(name, always) {
  if (!TUNES[name]) return;
  if (!always) {
    if (quiet()) return;
    const gap = now() - last.at;
    if (name === "tap" ? gap < 90 : name === last.name && gap < 250) return;
  }
  last = { name, at: now() };
  if (always || cfg.sounds) try { ring(name); } catch {}
  if (cfg.buzz && BUZZ[name] && navigator.vibrate && navigator.userActivation?.isActive && matchMedia("(pointer: coarse)").matches) try { navigator.vibrate(BUZZ[name]); } catch {}
}

// ---------- messages: green for done, red for a problem, blue for the rest ----------
const BAD = /^(couldn['’]t|can['’]t|cannot|no connection|not |nothing |wrong|sorry|error|failed)|\b(failed|error|couldn['’]t|can['’]t|didn['’]t|doesn['’]t|isn['’]t|aren['’]t|wasn['’]t|won['’]t|too (large|big|long)|not (available|allowed|connected|found|reachable|supported|possible))\b|\bHTTP \d{3}/i;
const OK = /\b(copied|saved|sent|added|deleted|removed|created|done|connected|renamed|restored|updated|finished|installed|imported|exported|downloaded|started|moved|reset|cleared|brought|unlocked)\b/i;
const kindOf = (t) => (BAD.test(t) ? "bad" : OK.test(t) ? "ok" : "info");
function toasted(el, text, kind) {
  const k = kind || kindOf(String(text || ""));
  el.dataset.kind = k; if (k !== "info") play(k);
  return k;
}

// ---------- the press: a colour spreads from the finger or pointer, inside the button's own shape ----------
const PRESS = 'button, .btn, [role="button"], [role="tab"], [role="menuitem"], summary, input[type="checkbox"], input[type="radio"]';
const OWN = "#remotePage, #aigamesPage, .rd-stage, [data-no-feel]";
const still = matchMedia("(prefers-reduced-motion: reduce)");
function spread(b, e) {
  if (still.matches || b.matches("input")) return;
  const r = b.getBoundingClientRect(); if (!r.width || r.width > 900 || r.height > 260) return;
  const s = document.createElement("span"), i = document.createElement("i"), css = getComputedStyle(b);
  s.className = "feel-press"; s.setAttribute("aria-hidden", "true");
  s.style.width = r.width + "px"; s.style.height = r.height + "px"; s.style.borderRadius = css.borderRadius;
  const c = css.getPropertyValue("--c").trim(); if (c) s.style.setProperty("--press", c);
  if (b.matches(".primary, .send, .hm-go, .on")) s.style.setProperty("--press", "#fff");
  if (b.matches(".danger, .del")) s.style.setProperty("--press", "var(--bad)");
  // an open dialog lies above the page, so the colour goes into it; its own place on the screen is measured, not assumed
  (b.closest("dialog, [popover]") || document.body).append(s);
  const at = s.getBoundingClientRect(); s.style.transform = `translate(${r.left - at.left}px, ${r.top - at.top}px)`;
  const x = e.clientX || r.left + r.width / 2, y = e.clientY || r.top + r.height / 2, far = Math.hypot(Math.max(x - r.left, r.right - x), Math.max(y - r.top, r.bottom - y));
  i.style.cssText = `left:${x - r.left - far}px;top:${y - r.top - far}px;width:${far * 2}px;height:${far * 2}px`;
  s.append(i); setTimeout(() => s.remove(), 520);
}
document.addEventListener("click", (e) => {
  if (!e.isTrusted) return;                                 // a press by a person, not by the program
  const b = e.target.closest?.(PRESS); if (!b || b.disabled || b.closest(OWN)) return;
  if (b.matches("input")) play(b.type === "checkbox" && !b.checked ? "off" : "on");
  else { spread(b, e); if (b.id !== "send") play(b.matches(".side-btn, .hm-q, .hm-row") ? "open" : "tap"); }
}, true);

// ---------- an answer: a tune when a longer one is ready ----------
let since = 0, stopped = false;
function busy(on) {
  document.body.classList.toggle("ai-busy", on);
  if (on) { if (!since) { since = now(); stopped = false; play("send"); } return; }
  const took = since ? now() - since : 0; since = 0;
  if (took > 2500 && !stopped) play("done");
}

// ---------- Settings → Appearance ----------
function paint() {
  const s = document.querySelector("#feelSounds"); if (!s) return;
  const v = document.querySelector("#feelVolume"), b = document.querySelector("#feelBuzz");
  s.checked = cfg.sounds; v.value = cfg.volume; v.disabled = !cfg.sounds; v.nextElementSibling.textContent = cfg.volume + "%"; b.checked = cfg.buzz;
  b.closest("label").hidden = !navigator.vibrate || !matchMedia("(pointer: coarse)").matches;
}
function wire() {
  const $ = (q) => document.querySelector(q); if (!$("#feelSounds")) return;
  $("#feelSounds").onchange = (e) => { cfg = { ...cfg, sounds: e.target.checked }; save(); paint(); if (cfg.sounds) play("on", true); };
  $("#feelVolume").oninput = (e) => { cfg = { ...cfg, volume: Number(e.target.value) }; save(); paint(); };
  $("#feelVolume").onchange = () => play("ok", true);
  $("#feelBuzz").onchange = (e) => { cfg = { ...cfg, buzz: e.target.checked }; save(); };
  document.querySelectorAll("[data-feel]").forEach((b) => (b.onclick = () => play(b.dataset.feel, true)));
  paint();
}
wire();
window.feel = { play, busy, toasted, kindOf, stop: () => { stopped = true; }, speakers: () => { const c = ctx; ctx = null; c?.close().catch(() => {}); }, get cfg() { return { ...cfg }; } };
})();
