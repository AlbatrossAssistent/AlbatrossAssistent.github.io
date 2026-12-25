"use strict";
// Draws pop-ups, questions and the user's own screens; used by view.html (in a window over other apps) and by the editor's preview.
// Everything shown comes from texts that others may have written (a notification, a web answer): only ever put in as text, never as HTML.
(function (root) {
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const okColor = (c) => /^#[0-9a-f]{6}$/i.test(c || "") ? c : "";
const ink = (c) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * 299 + (n >> 8 & 255) * 587 + (n & 255) * 114) / 1000 > 165 ? "#111" : "#fff"; };
let word = (s) => s;                                                                  // the fixed words in the phone's language
const num = (s) => { const n = parseFloat(String(s).replace(",", ".")); return isFinite(n) ? n : 0; };

function popup(d, done) {
  const box = el("div", "card"), col = okColor(d.color) || "#3B5BDB"; let field = null;
  if (d.icon) box.append(el("div", "e", d.icon)); if (d.title) box.append(el("h3", "", d.title)); if (d.text) box.append(el("div", "tx", d.text));
  const bs = el("div", "bs"), add = (t, main, f) => { const b = el("button", main ? "main" : "", t); if (main) { b.style.background = col; b.style.color = ink(col); } b.onclick = f; bs.append(b); };
  if (d.ask === "text" || d.ask === "number") {
    field = el("input", "in1"); field.value = d.preset || ""; if (d.ask === "number") field.inputMode = "decimal"; field.setAttribute("aria-label", d.title || "Answer"); box.append(field);
    const ok = () => done({ v: field.value }); field.onkeydown = (e) => { if (e.key === "Enter") ok(); }; add(word("Cancel"), false, () => done({ cancel: true })); add("OK", true, ok);
  } else if (d.ask === "list") { const o = el("div", "opts"); for (const t of d.options || []) { const b = el("button", "", t); b.onclick = () => done({ v: t }); o.append(b); } box.append(o); add(word("Cancel"), false, () => done({ cancel: true })); }
  else if (d.ask === "yesno") { add(word("No"), false, () => done({ v: "no" })); add(word("Yes"), true, () => done({ v: "yes" })); }
  else { const l = (d.buttons || []).filter((b) => b.text); if (!l.length) add("OK", true, () => done({ v: "OK" })); l.forEach((b, i) => add(b.text, i === 0, () => done({ v: b.text, flow: b.flow || "" }))); }
  box.append(bs); return { box, focus: () => field && field.focus() };
}

/** a background and what can be read on it: light or dark, and an own colour for the texts */
function dress(box, s) {
  const bg = okColor(s.color), fg = okColor(s.ink); box.classList.remove("onlight", "ondark"); box.style.background = bg; if (bg) box.classList.add(ink(bg) === "#fff" ? "ondark" : "onlight");
  if (fg) box.style.setProperty("--fg", fg); else box.style.removeProperty("--fg"); box.style.color = bg || fg ? "var(--fg)" : "";
}
/** numbers as a line, with a band for the good range, dots for what probably comes next, and marks ("0.42:💉 2.5,…") */
let tints = 0;
function chart(box, col, tint) {
  const N = "http://www.w3.org/2000/svg", mk = (tag, a) => { const e = document.createElementNS(N, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
  const g = mk("svg", { viewBox: "0 0 300 110", preserveAspectRatio: "none", "aria-hidden": "true" }), band = mk("rect", { x: 0, width: 300, rx: 6, class: "band" }), p = mk("path", { fill: "none", "stroke-width": 3.5, "stroke-linecap": "round", "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke" }), t = el("div", "g-label ends"), a = el("span"), b = el("span"); p.style.stroke = col || "var(--blue)"; const nx = mk("path", { fill: "none", "stroke-width": 3.5, "stroke-linecap": "round", "stroke-dasharray": "0.1 8", "vector-effect": "non-scaling-stroke" }), plot = el("div", "plot"), tags = el("div"); nx.style.stroke = p.style.stroke; g.append(band, p, nx); plot.append(g, tags); t.append(a, b); box.append(plot, t);
  // below the range red, above it orange: one colour from top to bottom with hard edges
  const grad = mk("linearGradient", { id: "tint" + ++tints, gradientUnits: "userSpaceOnUse", x1: 0, y1: 0, x2: 0, y2: 110 }), stops = tint ? ["#D98200", "#D98200", "", "", "#E5484D", "#E5484D"].map((c) => { const e = mk("stop", {}); e.style.stopColor = c || col || "var(--blue)"; grad.append(e); return e; }) : []; g.append(grad);
  const list = (s) => String(s || "").split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
  return (text, low, high, next, marks) => { const l = list(text).map(num), n = l.length > 1 ? list(next).map(num) : [], all = l.concat(n), r = high > low; tags.replaceChildren(); nx.setAttribute("d", ""); if (l.length < 2) { p.setAttribute("d", ""); band.setAttribute("height", 0); a.textContent = ""; b.textContent = "–"; return; }
    let lo = Math.min(...all), hi = Math.max(...all); a.textContent = lo + " – " + hi; b.textContent = l[l.length - 1]; if (r) { lo = Math.min(lo, low); hi = Math.max(hi, high); } if (hi - lo < 1e-9) { hi++; lo--; } const y = (v) => 104 - (v - lo) / (hi - lo) * 98;
    band.setAttribute("y", r ? y(high) : 0); band.setAttribute("height", r ? y(low) - y(high) : 0); if (tint) { const c = r ? "url(#" + grad.id + ")" : col || "var(--blue)"; p.style.stroke = c; nx.style.stroke = c; if (r) [0, y(high), y(high), y(low), y(low), 110].forEach((v, i) => stops[i].setAttribute("offset", v / 110)); } const X = (i) => 4 + i * 292 / (all.length - 1), path = (q, from) => q.map((v, i) => (i ? "L" : "M") + X(from + i).toFixed(1) + " " + y(v).toFixed(1)).join(""); p.setAttribute("d", path(l, 0)); if (n.length) nx.setAttribute("d", path([l[l.length - 1], ...n], l.length - 1));
    let near = -99, step = 0; for (const m of list(marks).slice(-12)) { const [, at, word] = /^([\d.]+):(.*)$/.exec(m) || [], i = num(at) * (l.length - 1); if (!word || !(i >= 0 && i < l.length)) continue; const e = el("span", "mark", word), v = l[Math.round(i)]; e.style.left = X(i) / 3 + "%"; const at100 = X(i) / 3; step = at100 - near < 14 ? step + 1 : 0; near = at100; e.style.top = Math.max(0, y(v) / 110 * 100 - 24) + step % 3 * 16 + "%"; tags.append(e); } };
}

/** api: fill([texts]) → [texts], set(name, value), run(flow, item), close(); page: the one to begin with, turned(n): another page is shown */
function screen(s, api) {
  const pages = Math.max(1, Math.min(9, num(s.pages) || 1)), wrap = el("div", "pages"), grids = Array.from({ length: pages }, () => el("div", s.free ? "free" : "grid")), live = [], boxes = [], maps = []; let held = null, cur = Math.min(pages - 1, api.page || 0);
  const fit = () => { if (s.free) for (const g of grids) if (!g.hidden) g.style.height = Math.max(120, ...[...g.children].map((b) => b.offsetTop + b.offsetHeight)) + "px"; };
  const dots = el("div", "dots"), show = (n) => { cur = n; grids.forEach((g, i) => { g.hidden = i !== n; }); [...dots.children].forEach((b, i) => { b.className = i === n ? "on" : ""; b.setAttribute("aria-current", i === n ? "page" : "false"); }); fit(); };
  wrap.append(...grids); if (pages > 1) { for (let i = 0; i < pages; i++) { const b = el("button", "", String(i + 1)); b.setAttribute("aria-label", word("Page") + " " + (i + 1)); b.onclick = () => { show(i); if (api.turned) api.turned(i); }; dots.append(b); } wrap.append(dots);
    if (!api.still) { let x = 0, y = 0; wrap.addEventListener("touchstart", (e) => { x = e.target.closest('input[type="range"], .map') ? NaN : e.touches[0].clientX; y = e.touches[0].clientY; }, { passive: true }); wrap.addEventListener("touchend", (e) => { const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y; if (Math.abs(dx) > 60 && Math.abs(dy) < 50) { const n = cur + (dx < 0 ? 1 : -1); if (n >= 0 && n < pages) show(n); } }, { passive: true }); } }
  const at = (t, f) => { live.push([String(t == null ? "" : t), f, null]); };
  for (const it of s.items || []) {
    const w = "w" + ([1, 2, 3, 4].includes(+it.w) ? it.w : 4), c = okColor(it.color), box = el("div", w + " g-" + it.k), go = (item) => { if (it.flow) api.run(it.flow, item || ""); };
    if (it.k === "text") { box.classList.add("s-" + (/^(s|m|l|xl)$/.test(it.size) ? it.size : "m")); box.style.textAlign = /^(center|right)$/.test(it.align) ? it.align : "left"; if (c) box.style.color = c; at(it.text, (t) => { box.textContent = t; }); }
    else if (it.k === "button") { const b = el("button", "g-button"), t = el("span"); if (it.icon) b.append(el("span", "e", it.icon)); b.append(t); if (c) { b.style.background = c; b.style.color = ink(c); } at(it.text, (x) => { t.textContent = x; }); b.onclick = () => { go(); if (it.close) api.close(); }; box.className = w; box.append(b); }
    else if (it.k === "switch") { const t = el("span"), l = el("label", "sw"), i = el("input"); i.type = "checkbox"; l.append(i, el("i")); box.append(t, l); at(it.text, (x) => { t.textContent = x; i.setAttribute("aria-label", x); }); at(`{${it.var || "_"}}`, (x) => { i.checked = !["", "0", "false", "no", "off"].includes(x.toLowerCase()); }); i.onchange = () => { if (it.var) api.set(it.var, i.checked ? "true" : "false"); go(i.checked ? "true" : "false"); }; }
    else if (it.k === "slider") { const l = el("div", "g-label"), t = el("span"), v = el("b"), i = el("input"); i.type = "range"; i.min = num(it.min); i.max = num(it.max === undefined ? 100 : it.max); if (c) i.style.accentColor = c; l.append(t, v); box.append(l, i); at(it.text, (x) => { t.textContent = x; i.setAttribute("aria-label", x); }); at(`{${it.var || "_"}}`, (x) => { if (held !== i) { i.value = num(x); v.textContent = i.value; } });
      i.oninput = () => { held = i; v.textContent = i.value; }; i.onchange = () => { if (it.var) api.set(it.var, i.value); go(i.value); setTimeout(() => { held = null; }, 1500); }; }
    else if (it.k === "input") { const i = el("input", "in1"); box.append(i); at(it.text, (x) => { i.placeholder = x; i.setAttribute("aria-label", x); }); at(`{${it.var || "_"}}`, (x) => { if (document.activeElement !== i) i.value = x; }); i.onchange = () => { if (it.var) api.set(it.var, i.value); go(i.value); }; }
    else if (it.k === "bar" || it.k === "gauge") { let val = "", max = 100, draw;
      if (it.k === "bar") { const l = el("div", "g-label"), t = el("span"), v = el("b"), tr = el("div", "tr"), i = el("i"); if (c) i.style.background = c; tr.append(i); l.append(t, v); box.append(l, tr); at(it.text, (x) => { t.textContent = x; }); draw = () => { v.textContent = val; i.style.width = Math.max(0, Math.min(100, num(val) / (max || 1) * 100)) + "%"; }; }
      else { const N = "http://www.w3.org/2000/svg", g = document.createElementNS(N, "svg"), arc = (col) => { const p = document.createElementNS(N, "circle"); for (const [k, x] of Object.entries({ cx: 50, cy: 50, r: 42, fill: "none", "stroke-width": 9, "stroke-linecap": "round", transform: "rotate(-90 50 50)" })) p.setAttribute(k, x); p.style.stroke = col; g.append(p); return p; }; g.setAttribute("viewBox", "0 0 100 100"); arc("var(--soft)"); const p = arc(c || "var(--blue)"), v = document.createElementNS(N, "text"); v.setAttribute("x", 50); v.setAttribute("y", 58); v.setAttribute("text-anchor", "middle"); g.append(v); const t = el("div", "g-label"); t.style.justifyContent = "center"; box.append(g, t); at(it.text, (x) => { t.textContent = x; }); draw = () => { const f = Math.max(0, Math.min(1, num(val) / (max || 1))); v.textContent = val.slice(0, 6); p.style.strokeDasharray = `${f * 263.9} 263.9`; p.style.visibility = f > 0 ? "" : "hidden"; }; }
      at(it.value, (x) => { val = x; draw(); }); at(it.max || "100", (x) => { max = num(x) || 100; draw(); }); }
    else if (it.k === "chart") { const t = el("div", "g-label"), d = { v: "", low: 0, high: 0, next: "", marks: "" }; box.append(t); const draw = chart(box, c, it.tint === true || it.tint === "true"), go2 = () => draw(d.v, d.low, d.high, d.next, d.marks); at(it.text, (x) => { t.textContent = x; }); at(it.low, (x) => { d.low = num(x); go2(); }); at(it.high, (x) => { d.high = num(x); go2(); }); at(it.next, (x) => { d.next = x; go2(); }); at(it.marks, (x) => { d.marks = x; go2(); }); at(it.value, (x) => { d.v = x; go2(); }); }
    else if (it.k === "list") at(it.list, (x) => { box.replaceChildren(...x.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 200).map((l) => { const b = el(it.flow ? "button" : "div", "", l); if (it.flow) b.onclick = () => go(l); return b; })); });
    else if (it.k === "image") { const i = el("img"); i.alt = ""; box.append(i); at(it.url, (x) => { if (/^https:\/\//i.test(x)) { if (i.src !== x) i.src = x; i.hidden = false; } else i.hidden = true; }); }
    else if (it.k === "map") { const m = Map2.make(box, { words: word }), what = /^(places|ski)$/.test(it.show) ? it.show : "me", near = Math.max(1, Math.min(19, num(it.zoom) || 15)); m.el.style.height = Math.max(120, Math.min(900, num(it.h) || 240)) + "px"; let first = true, was = 0;
      maps.push(() => { if (Date.now() - was < 5000 || !api.map) return; was = Date.now(); const d = api.map(what); m.show(d); if (what === "me" ? d.me && !held : first) { if (what === "me") { if (first || !m.moved()) m.go(d.me[0], d.me[1], first ? near : 0); } else { const l = what === "ski" ? d.line || [] : (d.places || []).flatMap(Map2.edge); if (l.length) m.fit(l); else if (d.me) m.go(d.me[0], d.me[1], near); else return; } first = false; } }); }
    else if (it.k === "space") box.style.height = Math.max(0, Math.min(400, num(it.h))) + "px"; else continue;
    if (s.free) { box.style.left = Math.max(0, Math.min(95, num(it.x))) + "%"; box.style.top = Math.max(0, Math.min(4000, num(it.y))) + "px"; box.style.width = Math.max(5, Math.min(100, num(it.pw) || 50)) + "%"; }
    boxes.push([box, it]); grids[Math.min(pages - 1, Math.max(0, num(it.p)))].append(box);
  }
  const refresh = () => { for (const f of maps) f(); let r; try { r = api.fill(live.map((l) => l[0])); } catch { return; } live.forEach((l, i) => { if (r[i] !== l[2]) { l[2] = r[i]; l[1](String(r[i])); } }); fit(); };
  show(cur); refresh(); return { grid: wrap, refresh, boxes, fit };
}
root.View = { popup, screen, el, dress, ink };

// ---------- in a window of its own ----------
const V = root.V, page = document.getElementById("page");
if (V && page) {
  document.documentElement.classList.toggle("light", V.light());
  const d = JSON.parse(V.def()), W = JSON.parse(V.words()); word = (s) => W[s] || s; const full = d.as === "full"; let size = () => {};
  if (d.kind === "popup") { const p = popup(d, (r) => V.done(JSON.stringify(r))); page.append(p.box); setTimeout(p.focus, 250); }
  else if (d.screen) {
    const close = () => V.done("{}"), s = screen(d.screen, { fill: (l) => JSON.parse(V.fill(JSON.stringify(l))), set: (n, v) => V.set(n, v), run: (f, i) => V.run(f, i), close, map: (w) => JSON.parse(V.map(w)) });
    const x = el("button", "ic closex", "✕"); x.setAttribute("aria-label", word("Close")); x.onclick = close;
    if (full) { page.className = "full"; dress(page, d.screen); page.append(x, s.grid); }
    else { const c = el("div", "card" + (d.as === "float" ? " float" : "")); dress(c, d.screen); c.append(x, s.grid); page.append(c); } s.fit();
    setInterval(() => { if (!document.hidden) { s.refresh(); size(); } }, 1000);
  }
  if (!full) { let was = 0; size = () => { const h = Math.ceil(page.scrollHeight) + 2; if (h !== was && h > 10) V.size(was = h); }; new ResizeObserver(size).observe(page); size(); }
}
})(window);
