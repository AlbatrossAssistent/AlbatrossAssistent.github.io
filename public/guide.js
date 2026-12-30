"use strict";
// Plays a short animated guide: steps with one sentence and one small scene each, built from rows and buttons, with a dot that taps. It knows nothing
// about the app it runs in: the scenes are data (guides.js) and only show made-up things. The same file is meant for every Moonbase app.
//   Guide.play(host, { steps: [{ say, scene: [part, …], play: [action, …] }] }, { t, end }) gives back { stop, go }
//   parts:   { k: "bar"|"head"|"row"|"button"|"me"|"ai"|"code"|"line"|"group", id, text, small, value, sw, off, main, parts }. off: hidden until it is shown. bar: a page's title with a plus, which has the id in [plus]
//   actions: ["tap", id] ["show", id] ["hide", id] ["on", id] ["type", id, text] ["toast", text] ["wait", ms]
(function (root) {
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function part(p, ids) {
  const e = el("div", "gu-" + p.k + (p.main ? " main" : "") + (p.off ? " off" : ""));
  if (p.id) ids[p.id] = e;
  if (p.k === "group") for (const x of p.parts) e.append(part(x, ids));
  else if (p.k === "row") { const t = el("span", "gu-t"); t.append(el("span", "gu-n", p.text)); if (p.small) t.append(el("span", "gu-s", p.small)); e.append(t); if (p.value) e.append(el("span", "gu-v", p.value)); if (p.sw) e.append(el("span", "gu-sw")); }
  else e.append(el("span", "gu-x", p.text));
  if (p.k === "bar") { const x = el("span", "gu-plus"); e.append(x); if (p.plus) ids[p.plus] = x; }
  return e;
}
/** what an action leaves behind, at once */
function done(a, ids, stage) {
  const e = ids[a[1]];
  if (a[0] === "show") e.classList.remove("off"); else if (a[0] === "hide") e.classList.add("off"); else if (a[0] === "on") e.classList.add("on");
  else if (a[0] === "type") { e.classList.remove("off"); e.querySelector(".gu-x").textContent = a[2]; }
  else if (a[0] === "toast") { const t = stage.querySelector(".gu-toast"); t.textContent = a[1]; t.classList.add("up"); }
}
function play(host, guide, o = {}) {
  const t = o.t || ((s) => s), n = guide.steps.length; let at = 0, turn = 0;
  const box = el("div", "gu"), stage = el("button", "gu-stage"), again = el("div", "gu-again", t("Tap the picture to play it again")), say = el("p", "gu-say"), bars = el("div", "gu-bars"), foot = el("div", "gu-foot"), back = el("button", "gu-b", t("Back")), next = el("button", "gu-b main");
  stage.type = back.type = next.type = "button"; stage.setAttribute("aria-label", t("Play it again")); say.setAttribute("aria-live", "polite"); bars.setAttribute("role", "img");
  for (let i = 0; i < n; i++) bars.append(el("i")); foot.append(back, next); box.append(bars, stage, again, say, foot); host.append(box);
  const live = (my) => my === turn && box.isConnected, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function run() {
    const my = ++turn, s = guide.steps[at], ids = {}, dot = el("span", "gu-dot"), toast = el("div", "gu-toast"), inner = el("div", "gu-in" + (s.play.some((a) => a[0] === "toast") ? " low" : "")); inner.setAttribute("aria-hidden", "true");
    for (const p of s.scene) inner.append(part(p, ids)); inner.append(dot); stage.replaceChildren(inner, toast); again.classList.add("off");
    // a text that is typed keeps its room from the start, so that nothing jumps
    if (still()) { for (const a of s.play) done(a, ids, stage); return; }
    const typed = s.play.filter((a) => a[0] === "type"); for (const a of typed) ids[a[1]].querySelector(".gu-x").textContent = a[2]; await wait(0); if (!live(my)) return;
    for (const a of typed) { const e = ids[a[1]]; e.style.minHeight = e.offsetHeight + "px"; e.style.minWidth = e.offsetWidth + "px"; e.querySelector(".gu-x").textContent = ""; }
    await wait(700);
    for (const a of s.play) {
      if (!live(my)) return; const e = ids[a[1]];
      if (a[0] === "wait") { await wait(a[1]); continue; }
      if (a[0] === "tap") {
        const r = e.getBoundingClientRect(), q = inner.getBoundingClientRect(), sw = e.querySelector(".gu-sw"), x = sw ? sw.getBoundingClientRect() : r;
        dot.style.transform = `translate(${x.left - q.left + x.width * (sw ? .5 : .6)}px, ${x.top - q.top + x.height / 2}px)`; dot.classList.add("up"); await wait(620); if (!live(my)) return;
        dot.classList.add("down"); e.classList.add("down"); await wait(240); if (!live(my)) return; dot.classList.remove("down"); e.classList.remove("down"); await wait(200); continue;
      }
      if (a[0] === "type") { e.classList.remove("off"); const x = e.querySelector(".gu-x"), l = Array.from(a[2]), by = Math.max(1, Math.round(l.length / 45)); for (let i = 0; i <= l.length; i += by) { x.textContent = l.slice(0, i).join(""); await wait(34); if (!live(my)) return; } }
      done(a, ids, stage); await wait(a[0] === "toast" ? 900 : 420);
    }
    if (!live(my)) return; dot.classList.remove("up"); again.classList.remove("off");
  }
  function go(i) {
    if (i >= n) { stop(); if (o.end) o.end(); return; } at = Math.max(0, i); say.textContent = guide.steps[at].say; back.disabled = !at; next.textContent = at === n - 1 ? t("Done") : t("Next");
    [...bars.children].forEach((b, k) => b.classList.toggle("on", k <= at)); bars.setAttribute("aria-label", t("Step % of %", at + 1, n)); run();
  }
  const stop = () => { turn++; };
  stage.onclick = run; back.onclick = () => go(at - 1); next.onclick = () => go(at + 1); go(0);
  return { stop, go };
}
root.Guide = { play };
})(window);
