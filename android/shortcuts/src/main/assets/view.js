"use strict";
// Draws pop-ups, questions and the user's own screens; used by view.html (in a window over other apps) and by the editor's preview.
// Everything shown comes from texts that others may have written (a notification, a web answer): only ever put in as text, never as HTML.
(function (root) {
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const okColor = (c) => /^#[0-9a-f]{6}$/i.test(c || "") ? c : "";
const ink = (c) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * 299 + (n >> 8 & 255) * 587 + (n & 255) * 114) / 1000 > 165 ? "#111" : "#fff"; };
const num = (s) => { const n = parseFloat(String(s).replace(",", ".")); return isFinite(n) ? n : 0; };

function popup(d, done) {
  const box = el("div", "card"), col = okColor(d.color) || "#3B5BDB"; let field = null;
  if (d.icon) box.append(el("div", "e", d.icon)); if (d.title) box.append(el("h3", "", d.title)); if (d.text) box.append(el("div", "tx", d.text));
  const bs = el("div", "bs"), add = (t, main, f) => { const b = el("button", main ? "main" : "", t); if (main) { b.style.background = col; b.style.color = ink(col); } b.onclick = f; bs.append(b); };
  if (d.ask === "text" || d.ask === "number") {
    field = el("input", "in1"); field.value = d.preset || ""; if (d.ask === "number") field.inputMode = "decimal"; field.setAttribute("aria-label", d.title || "Answer"); box.append(field);
    const ok = () => done({ v: field.value }); field.onkeydown = (e) => { if (e.key === "Enter") ok(); }; add("Cancel", false, () => done({ cancel: true })); add("OK", true, ok);
  } else if (d.ask === "list") { const o = el("div", "opts"); for (const t of d.options || []) { const b = el("button", "", t); b.onclick = () => done({ v: t }); o.append(b); } box.append(o); add("Cancel", false, () => done({ cancel: true })); }
  else if (d.ask === "yesno") { add("No", false, () => done({ v: "no" })); add("Yes", true, () => done({ v: "yes" })); }
  else { const l = (d.buttons || []).filter((b) => b.text); if (!l.length) add("OK", true, () => done({ v: "OK" })); l.forEach((b, i) => add(b.text, i === 0, () => done({ v: b.text, flow: b.flow || "" }))); }
  box.append(bs); return { box, focus: () => field && field.focus() };
}

/** api: fill([texts]) → [texts], set(name, value), run(flow, item), close() */
function screen(s, api) {
  const grid = el("div", "grid"), live = []; let held = null;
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
    else if (it.k === "list") at(it.list, (x) => { box.replaceChildren(...x.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 200).map((l) => { const b = el(it.flow ? "button" : "div", "", l); if (it.flow) b.onclick = () => go(l); return b; })); });
    else if (it.k === "image") { const i = el("img"); i.alt = ""; box.append(i); at(it.url, (x) => { if (/^https:\/\//i.test(x)) { if (i.src !== x) i.src = x; i.hidden = false; } else i.hidden = true; }); }
    else if (it.k === "space") box.style.height = Math.max(0, Math.min(400, num(it.h))) + "px"; else continue;
    grid.append(box);
  }
  const refresh = () => { let r; try { r = api.fill(live.map((l) => l[0])); } catch { return; } live.forEach((l, i) => { if (r[i] !== l[2]) { l[2] = r[i]; l[1](String(r[i])); } }); };
  refresh(); return { grid, refresh };
}
root.View = { popup, screen, el };

// ---------- in a window of its own ----------
const V = root.V, page = document.getElementById("page");
if (V && page) {
  document.documentElement.classList.toggle("light", V.light());
  const d = JSON.parse(V.def()), full = d.as === "full"; let size = () => {};
  if (d.kind === "popup") { const p = popup(d, (r) => V.done(JSON.stringify(r))); page.append(p.box); setTimeout(p.focus, 250); }
  else if (d.screen) {
    const close = () => V.done("{}"), s = screen(d.screen, { fill: (l) => JSON.parse(V.fill(JSON.stringify(l))), set: (n, v) => V.set(n, v), run: (f, i) => V.run(f, i), close });
    const x = el("button", "ic closex", "✕"); x.setAttribute("aria-label", "Close"); x.onclick = close;
    if (full) { page.className = "full"; if (okColor(d.screen.color)) { page.style.background = d.screen.color; if (ink(d.screen.color) === "#fff") document.documentElement.classList.remove("light"); else document.documentElement.classList.add("light"); } page.append(x, s.grid); }
    else { const c = el("div", "card" + (d.as === "float" ? " float" : "")); c.append(x, s.grid); page.append(c); }
    setInterval(() => { if (!document.hidden) { s.refresh(); size(); } }, 1000);
  }
  if (!full) { let was = 0; size = () => { const h = Math.ceil(page.scrollHeight) + 2; if (h !== was && h > 10) V.size(was = h); }; new ResizeObserver(size).observe(page); size(); }
}
})(window);
