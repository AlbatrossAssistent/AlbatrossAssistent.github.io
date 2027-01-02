"use strict";
// Nodes: a board of boxes joined by wires. Each box does one thing (write a text, ask an AI, draw a picture, load a photo,
// make a 3D model, show a 3D model) and hands what it made down its wires to the next ones. Run all works through them in order;
// ▶ on a box runs it and whatever it needs. The board is kept on this device; what the boxes made stays until the page closes.
// Wires: drag from a dot on the right of a box (what it makes) to a dot on the left of another (what it takes). Dots of the same
// kind join: text (purple), picture (orange), 3D model (blue). Click a wire to remove it. Drag the background to move around,
// scroll or pinch to zoom.
// Uses the main page's helpers: $, esc, toast, jobApi, readNdjson, models, connected, S, store, pickImageModel, threedModel, view3d.
(() => {
const KEY = "board";
const COLORS = { text: "#BF5AF2", image: "#FF9F0A", model: "#64D2FF" };
const KIND_NAME = { text: "text", image: "picture", model: "3D model" };
// [type]: name, takes [[port, kind, label]], makes [[port, kind, label]], width
const TYPES = {
  text: { name: "Text", icon: "✎", ins: [], outs: [["out", "text", "Text"]], w: 240 },
  ai: { name: "AI text", icon: "✦", ins: [["in", "text", "Input"]], outs: [["out", "text", "Answer"]], w: 270 },
  picture: { name: "Picture", icon: "🖼", ins: [["prompt", "text", "Prompt"]], outs: [["out", "image", "Picture"]], w: 250 },
  photo: { name: "Load picture", icon: "📷", ins: [], outs: [["out", "image", "Picture"]], w: 230 },
  to3d: { name: "Make 3D", icon: "🧊", ins: [["image", "image", "Picture"], ["prompt", "text", "Or a text"]], outs: [["out", "model", "3D model"]], w: 250 },
  view: { name: "3D viewer", icon: "◈", ins: [["in", "model", "3D model"]], outs: [], w: 300 },
};
const blank = () => ({ nodes: [], wires: [], view: { x: 40, y: 30, z: 1 }, next: 1 });
function starter() {
  const b = blank();
  const add = (type, x, y, data) => { const n = { id: "n" + b.next++, type, x, y, data: data || {} }; b.nodes.push(n); return n; };
  const t = add("text", 0, 40, { text: "a small brass robot with round glass eyes, toy, highly detailed" });
  const p = add("picture", 300, 0), m = add("to3d", 610, 20), v = add("view", 920, 0);
  b.wires.push({ from: t.id, out: "out", to: p.id, in: "prompt" }, { from: p.id, out: "out", to: m.id, in: "image" }, { from: m.id, out: "out", to: v.id, in: "in" });
  return b;
}
let B = null, page = null, world = null, svg = null, built = false;
const outs = new Map();         // node id -> { port: value } (made this visit)
const state = new Map();        // node id -> { status, busy, error }
const viewers = new Map();      // node id -> mounted 3D viewer
let running = null, saveT = 0;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { store.set(KEY, B); } catch { toast("The board is too big to keep: remove a loaded picture"); } }, 300); };
const node = (id) => B.nodes.find((n) => n.id === id);
const picModels = () => models.filter((m) => m.kind === "image" && !m.details?.threed);
const textModels = () => models.filter((m) => (m.kind === "text" || m.kind === "vision") && !/^speech:/.test(m.name));

function build() {
  page = $("#boardPage");
  page.innerHTML = `<div class="bd-bar">
      <strong>Nodes</strong><span class="bd-sub">Connect boxes: what one makes goes into the next</span>
      <span class="bd-add"></span>
      <button class="btn" type="button" data-a="fit" title="Show everything">Fit</button>
      <button class="btn" type="button" data-a="clear" title="Start again with an empty board">Clear</button>
      <button class="btn primary" type="button" data-a="run">Run all</button>
    </div>
    <div class="bd-canvas"><div class="bd-world"><svg class="bd-wires"></svg></div><div class="bd-empty" hidden>Add a box from the top. Then drag from a dot on its right to a dot on another box.</div></div>`;
  world = page.querySelector(".bd-world"); svg = page.querySelector(".bd-wires");
  const add = page.querySelector(".bd-add");
  for (const [t, T] of Object.entries(TYPES)) {
    const b = document.createElement("button"); b.className = "btn small"; b.type = "button"; b.textContent = "+ " + T.name;
    b.onclick = () => { const c = page.querySelector(".bd-canvas").getBoundingClientRect(); const n = { id: "n" + B.next++, type: t, x: (c.width / 2 - B.view.x) / B.view.z - T.w / 2 + (Math.random() * 40 - 20), y: (c.height / 2 - B.view.y) / B.view.z - 80 + (Math.random() * 40 - 20), data: {} }; B.nodes.push(n); save(); draw(); };
    add.appendChild(b);
  }
  page.querySelector('[data-a="run"]').onclick = () => running ? stop() : runAll();
  page.querySelector('[data-a="clear"]').onclick = () => { if (!B.nodes.length || confirm("Remove every box from the board?")) { for (const v of viewers.values()) v.dispose(); viewers.clear(); B = blank(); outs.clear(); state.clear(); save(); draw(); } };
  page.querySelector('[data-a="fit"]').onclick = fit;
  panZoom(page.querySelector(".bd-canvas"));
  built = true;
}

// ---------- drawing ----------
function draw() {
  for (const el of world.querySelectorAll(".bd-node")) if (!node(el.dataset.id)) { const v = viewers.get(el.dataset.id); if (v) { v.dispose(); viewers.delete(el.dataset.id); } el.remove(); }
  for (const n of B.nodes) {
    let el = world.querySelector(`.bd-node[data-id="${n.id}"]`);
    if (!el) { el = nodeEl(n); world.appendChild(el); }
    el.style.transform = `translate(${n.x}px, ${n.y}px)`;
    paintState(n);
  }
  page.querySelector(".bd-empty").hidden = !!B.nodes.length;
  applyView(); wires();
}
function applyView() { world.style.transform = `translate(${B.view.x}px, ${B.view.y}px) scale(${B.view.z})`; page.querySelector(".bd-canvas").style.backgroundPosition = `${B.view.x}px ${B.view.y}px`; page.querySelector(".bd-canvas").style.backgroundSize = `${24 * B.view.z}px ${24 * B.view.z}px`; }
function nodeEl(n) {
  const T = TYPES[n.type], el = document.createElement("div");
  el.className = "bd-node t-" + n.type; el.dataset.id = n.id; el.style.width = T.w + "px";
  el.innerHTML = `<div class="bd-head"><span class="bd-ic">${T.icon}</span><span class="bd-name">${T.name}</span><button class="bd-go" type="button" title="Run this box (and what it needs)">▶</button><button class="bd-x" type="button" title="Remove">×</button></div>
    <div class="bd-ports"><div class="bd-ins"></div><div class="bd-outs"></div></div><div class="bd-body"></div><div class="bd-status"></div>`;
  for (const [p, k, label] of T.ins) el.querySelector(".bd-ins").insertAdjacentHTML("beforeend", `<div class="bd-port in" data-port="${p}" data-kind="${k}"><i style="--c:${COLORS[k]}"></i>${label}</div>`);
  for (const [p, k, label] of T.outs) el.querySelector(".bd-outs").insertAdjacentHTML("beforeend", `<div class="bd-port out" data-port="${p}" data-kind="${k}">${label}<i style="--c:${COLORS[k]}"></i></div>`);
  body(n, el.querySelector(".bd-body"));
  el.querySelector(".bd-x").onclick = () => { B.nodes = B.nodes.filter((x) => x !== n); B.wires = B.wires.filter((w) => w.from !== n.id && w.to !== n.id); outs.delete(n.id); save(); draw(); };
  el.querySelector(".bd-go").onclick = () => running ? toast("The board is running: wait, or press Stop") : runAll(n.id);
  // move the box by its head
  const head = el.querySelector(".bd-head");
  head.onpointerdown = (e) => {
    if (e.target.closest("button")) return;
    e.stopPropagation(); head.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY, ox = n.x, oy = n.y; world.appendChild(el);
    head.onpointermove = (m) => { n.x = Math.round(ox + (m.clientX - sx) / B.view.z); n.y = Math.round(oy + (m.clientY - sy) / B.view.z); el.style.transform = `translate(${n.x}px, ${n.y}px)`; wires(); };
    head.onpointerup = () => { head.onpointermove = head.onpointerup = null; save(); };
  };
  // wires: drag from an output dot
  for (const pt of el.querySelectorAll(".bd-port.out i")) pt.onpointerdown = (e) => dragWire(e, n, pt.parentElement);
  for (const pt of el.querySelectorAll(".bd-port.in i")) pt.onpointerdown = (e) => {     // pulling a wire off an input picks it up again
    e.stopPropagation(); const port = pt.parentElement.dataset.port, w = B.wires.find((x) => x.to === n.id && x.in === port); if (!w) return;
    B.wires = B.wires.filter((x) => x !== w); const from = node(w.from); wires();
    dragWire(e, from, world.querySelector(`.bd-node[data-id="${from.id}"] .bd-port.out[data-port="${w.out}"]`));
  };
  return el;
}
const opt = (sel, list, val, def) => { sel.innerHTML = `<option value="">${def}</option>` + list.map((m) => `<option>${esc(m.name)}</option>`).join(""); sel.value = list.some((m) => m.name === val) ? val : ""; };
function body(n, b) {
  const d = n.data;
  if (n.type === "text") {
    b.innerHTML = `<textarea rows="4" placeholder="Write something…"></textarea>`;
    const t = b.querySelector("textarea"); t.value = d.text || ""; t.oninput = () => { d.text = t.value; outs.delete(n.id); save(); };
  } else if (n.type === "ai") {
    b.innerHTML = `<select aria-label="Model"></select><textarea rows="3" placeholder="What to do with the input, e.g. “Describe this as one sentence for a picture”. {in} puts the input here."></textarea><div class="bd-out md"></div>`;
    const s = b.querySelector("select"); opt(s, textModels(), d.model, "Your chat model"); s.onchange = () => { d.model = s.value; save(); };
    const t = b.querySelector("textarea"); t.value = d.ask || ""; t.oninput = () => { d.ask = t.value; save(); };
  } else if (n.type === "picture") {
    b.innerHTML = `<select aria-label="Model"></select><textarea rows="2" placeholder="Extra words (added to the prompt)"></textarea><div class="bd-img"></div>`;
    const s = b.querySelector("select"); opt(s, picModels(), d.model, "Your picture model"); s.onchange = () => { d.model = s.value; save(); };
    const t = b.querySelector("textarea"); t.value = d.extra || ""; t.oninput = () => { d.extra = t.value; save(); };
  } else if (n.type === "photo") {
    b.innerHTML = `<label class="bd-drop"><input type="file" accept="image/*" hidden><span>Pick or drop a picture</span></label><div class="bd-img"></div>`;
    const inp = b.querySelector("input");
    const take = (f) => { if (!f || !/^image\//.test(f.type)) return; const r = new FileReader(); r.onload = async () => { d.image = await shrink(r.result); outs.delete(n.id); save(); paintState(n); }; r.readAsDataURL(f); };
    inp.onchange = () => take(inp.files[0]);
    b.ondragover = (e) => e.preventDefault(); b.ondrop = (e) => { e.preventDefault(); take(e.dataTransfer.files[0]); };
  } else if (n.type === "to3d") {
    b.innerHTML = `<div class="seg bd-q"><button type="button" data-q="fast">Fast</button><button type="button" data-q="standard">Standard</button><button type="button" data-q="high">Detailed</button></div><div class="bd-img"></div><button class="btn small bd-open" type="button" hidden>Open in 3D</button>`;
    for (const q of b.querySelectorAll("[data-q]")) { q.classList.toggle("on", (d.quality || "standard") === q.dataset.q); q.onclick = () => { d.quality = q.dataset.q; save(); for (const x of b.querySelectorAll("[data-q]")) x.classList.toggle("on", x === q); }; }
    b.querySelector(".bd-open").onclick = () => { const o = outs.get(n.id); if (o && o.out) view3d.open({ name: o.out.name }); };
  } else if (n.type === "view") {
    b.innerHTML = `<div class="bd-3d"><span>Connect a 3D model</span></div><button class="btn small bd-open" type="button" hidden>Full screen</button>`;
    b.querySelector(".bd-open").onclick = () => { const o = outs.get(n.id); if (o && o.out) view3d.open({ name: o.out.name }); };
  }
}
// a photo from this device: at most 1536 px, as a JPEG/PNG data part (base64 without the prefix)
function shrink(url) {
  return new Promise((ok) => { const im = new Image(); im.onload = () => { const s = Math.min(1, 1536 / Math.max(im.width, im.height)); const c = document.createElement("canvas"); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL("image/png").split(",")[1]); }; im.onerror = () => ok(url.split(",")[1]); im.src = url; });
}
function paintState(n) {
  const el = world.querySelector(`.bd-node[data-id="${n.id}"]`); if (!el) return;
  const st = state.get(n.id) || {}, o = outs.get(n.id) || {};
  el.classList.toggle("busy", !!st.busy); el.classList.toggle("err", !!st.error); el.classList.toggle("done", !!outs.get(n.id) && !st.busy && !st.error);
  el.querySelector(".bd-status").textContent = st.error || st.status || "";
  const img = el.querySelector(".bd-img"), pic = n.type === "photo" ? n.data.image : o.picture || (n.type === "picture" ? o.out : "");
  if (img) { const src = pic ? "data:image/png;base64," + pic : ""; const cur = img.querySelector("img"); if (src && (!cur || cur.src !== src)) img.innerHTML = `<img alt="">`, img.querySelector("img").src = src; else if (!src) img.innerHTML = ""; }
  if (n.type === "ai") el.querySelector(".bd-out").innerHTML = o.out ? (typeof md === "function" ? md(o.out) : esc(o.out)) : "";
  const ob = el.querySelector(".bd-open"); if (ob) ob.hidden = !o.out;
}
function portXY(id, port, dir) {
  const el = world.querySelector(`.bd-node[data-id="${id}"] .bd-port.${dir}[data-port="${port}"] i`); const n = node(id); if (!el || !n) return null;
  const box = el.closest(".bd-node"); let x = n.x, y = n.y, e = el;
  let ox = 0, oy = 0; while (e && e !== box) { ox += e.offsetLeft; oy += e.offsetTop; e = e.offsetParent; }
  return [x + ox + el.offsetWidth / 2, y + oy + el.offsetHeight / 2];
}
const curve = ([x1, y1], [x2, y2]) => { const d = Math.max(50, Math.abs(x2 - x1) * 0.5); return `M${x1},${y1} C${x1 + d},${y1} ${x2 - d},${y2} ${x2},${y2}`; };
function wires(extra) {
  let h = "";
  for (const w of B.wires) {
    const a = portXY(w.from, w.out, "out"), b = portXY(w.to, w.in, "in"); if (!a || !b) continue;
    const k = TYPES[node(w.from).type].outs.find((o) => o[0] === w.out)[1], live = (state.get(w.to) || {}).busy;
    h += `<path class="bd-hit" data-w="${B.wires.indexOf(w)}" d="${curve(a, b)}"/><path class="bd-wire${live ? " live" : ""}" style="--c:${COLORS[k]}" d="${curve(a, b)}"/>`;
  }
  if (extra) h += `<path class="bd-wire drag" style="--c:${extra.c}" d="${curve(extra.a, extra.b)}"/>`;
  svg.innerHTML = h;
  for (const p of svg.querySelectorAll(".bd-hit")) p.onclick = () => { B.wires.splice(Number(p.dataset.w), 1); save(); wires(); };
}
function dragWire(e, from, portEl) {
  e.stopPropagation(); e.preventDefault();
  const kind = portEl.dataset.kind, out = portEl.dataset.port, a = portXY(from.id, out, "out"), cv = page.querySelector(".bd-canvas");
  page.classList.add("wiring", "wk-" + kind);
  const at = (m) => { const r = cv.getBoundingClientRect(); return [(m.clientX - r.left - B.view.x) / B.view.z, (m.clientY - r.top - B.view.y) / B.view.z]; };
  const move = (m) => wires({ a, b: at(m), c: COLORS[kind] });
  const up = (m) => {
    removeEventListener("pointermove", move); removeEventListener("pointerup", up); page.classList.remove("wiring", "wk-" + kind);
    const t = document.elementFromPoint(m.clientX, m.clientY), port = t && t.closest(".bd-port.in"), to = port && node(port.closest(".bd-node").dataset.id);
    if (port && to && to !== from) {
      if (port.dataset.kind !== kind) toast(`That takes a ${KIND_NAME[port.dataset.kind]}, this gives a ${KIND_NAME[kind]}`);
      else if (loops(from.id, to.id)) toast("That would make a loop");
      else { B.wires = B.wires.filter((w) => !(w.to === to.id && w.in === port.dataset.port)); B.wires.push({ from: from.id, out, to: to.id, in: port.dataset.port }); outs.delete(to.id); save(); }
    }
    wires();
  };
  addEventListener("pointermove", move); addEventListener("pointerup", up);
}
function loops(from, to) { const seen = new Set(), st = [to]; while (st.length) { const id = st.pop(); if (id === from) return true; if (seen.has(id)) continue; seen.add(id); for (const w of B.wires) if (w.from === id) st.push(w.to); } return false; }
function panZoom(cv) {
  const ptrs = new Map(); let pinch = 0;
  cv.addEventListener("pointerdown", (e) => { if (e.target !== cv && !e.target.closest(".bd-wires") || e.target.closest(".bd-hit")) return; cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); cv.classList.add("panning"); });
  cv.addEventListener("pointermove", (e) => {
    const p = ptrs.get(e.pointerId); if (!p) return;
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomAt(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; }
    else { B.view.x += e.clientX - p[0]; B.view.y += e.clientY - p[1]; applyView(); }
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  });
  const up = (e) => { ptrs.delete(e.pointerId); pinch = 0; if (!ptrs.size) { cv.classList.remove("panning"); save(); } };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  cv.addEventListener("wheel", (e) => { if (e.target.closest("textarea, .bd-out, .bd-3d")) return; e.preventDefault(); if (e.ctrlKey || !e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaMode === 0 && Math.abs(e.deltaY) >= 4) zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); else { B.view.x -= e.deltaX; B.view.y -= e.deltaY; applyView(); } save(); }, { passive: false });
}
function zoomAt(f, cx, cy) {
  const r = page.querySelector(".bd-canvas").getBoundingClientRect(), z = Math.min(2, Math.max(0.3, B.view.z * f)), k = z / B.view.z;
  B.view.x = cx - r.left - (cx - r.left - B.view.x) * k; B.view.y = cy - r.top - (cy - r.top - B.view.y) * k; B.view.z = z; applyView();
}
function fit() {
  if (!B.nodes.length) return;
  const r = page.querySelector(".bd-canvas").getBoundingClientRect();
  const els = B.nodes.map((n) => [n, world.querySelector(`.bd-node[data-id="${n.id}"]`)]);
  const x0 = Math.min(...B.nodes.map((n) => n.x)), y0 = Math.min(...B.nodes.map((n) => n.y));
  const x1 = Math.max(...els.map(([n, el]) => n.x + el.offsetWidth)), y1 = Math.max(...els.map(([n, el]) => n.y + el.offsetHeight));
  const z = Math.min(1.2, Math.max(0.3, Math.min((r.width - 60) / (x1 - x0), (r.height - 60) / (y1 - y0))));
  B.view = { z, x: (r.width - (x1 - x0) * z) / 2 - x0 * z, y: (r.height - (y1 - y0) * z) / 2 - y0 * z }; applyView(); save();
}

// ---------- running ----------
function order(only) {
  // the boxes in the order they can run; with only: that box and the ones it needs
  let want = new Set(B.nodes.map((n) => n.id));
  if (only) { want = new Set(); const st = [only]; while (st.length) { const id = st.pop(); if (want.has(id)) continue; want.add(id); for (const w of B.wires) if (w.to === id) st.push(w.from); } }
  const done = new Set(), out = [];
  const visit = (id) => { if (done.has(id) || !want.has(id)) return; done.add(id); for (const w of B.wires) if (w.to === id) visit(w.from); out.push(node(id)); };
  for (const id of want) visit(id);
  return out;
}
const input = (n, port) => { const w = B.wires.find((x) => x.to === n.id && x.in === port); return w ? (outs.get(w.from) || {})[w.out] : undefined; };
const hasWire = (n, port) => B.wires.some((x) => x.to === n.id && x.in === port);
function set(n, st) { state.set(n.id, st); paintState(n); wires(); }
function stop() { if (running) running.abort(); }
async function runAll(only) {
  if (!connected) return toast("Connect to your PC first");
  const list = order(only); if (!list.length) return;
  running = new AbortController(); const signal = running.signal;
  const btn = page.querySelector('[data-a="run"]'); btn.textContent = "Stop"; btn.classList.remove("primary");
  for (const n of list) if (!only || n.id === only || !outs.has(n.id)) { state.delete(n.id); paintState(n); }
  try {
    for (const n of list) {
      if (signal.aborted) break;
      if (only && n.id !== only && outs.has(n.id)) continue;     // ▶ on one box: what's already made is used again
      set(n, { busy: true, status: "Working…" });
      try { outs.set(n.id, await step(n, signal)); set(n, { status: doneText(n) }); }
      catch (e) { if (e.name === "AbortError") { set(n, { status: "Stopped" }); break; } set(n, { error: e.message }); break; }
    }
  } finally { running = null; btn.textContent = "Run all"; btn.classList.add("primary"); wires(); }
}
const doneText = (n) => { const o = outs.get(n.id) || {}; return n.type === "to3d" && o.out ? `Done · ${(o.out.size / 1e6).toFixed(1)} MB` : n.type === "view" ? "" : "Done"; };
async function step(n, signal) {
  const d = n.data;
  if (n.type === "text") { if (!(d.text || "").trim()) throw new Error("Write something in it first"); return { out: d.text.trim() }; }
  if (n.type === "photo") { if (!d.image) throw new Error("Pick a picture first"); return { out: d.image }; }
  if (n.type === "ai") {
    const inp = input(n, "in") || "", ask = (d.ask || "").trim();
    const prompt = ask ? (ask.includes("{in}") ? ask.replaceAll("{in}", inp) : ask + (inp ? "\n\n" + inp : "")) : inp;
    if (!prompt.trim()) throw new Error("Give it an input or write what to do");
    const model = d.model || (textModels().find((m) => m.name === S.model) || textModels()[0] || {}).name;
    if (!model) throw new Error("The PC has no chat model");
    let text = "";
    const res = await jobApi("/api/chat", { model, messages: [{ role: "user", content: prompt }], stream: true, think: false }, signal, null);
    await readNdjson(res, (j) => { if (j.error) throw new Error(j.error); if (j.message && j.message.content) { text += j.message.content; outs.set(n.id, { out: text }); paintState(n); } });
    return { out: text.replace(/<think>[\s\S]*?<\/think>/g, "").trim() };
  }
  if (n.type === "picture") {
    const prompt = [input(n, "prompt"), d.extra].filter((x) => x && String(x).trim()).join(", ");
    if (!prompt) throw new Error("Connect a text, or write some words");
    const model = d.model || pickImageModel(); if (!model) throw new Error("The PC has no picture model");
    const [w, h] = (S.img.size || "1024x1024").split("x").map(Number);
    let img = "";
    const res = await jobApi("/api/generate", { model, prompt, negative: (S.img.avoid || "").trim() || undefined, stream: true, width: w, height: h, keepMinutes: S.img.keep || 10 }, signal, null);
    await readNdjson(res, (j) => { if (j.error) throw new Error(j.error); if (j.total > 0) set(n, { busy: true, status: `Drawing · step ${j.completed} of ${j.total}` }); else if (j.status) set(n, { busy: true, status: j.status }); if (j.preview) { outs.set(n.id, { picture: j.preview }); paintState(n); } if (j.image) img = j.image; });
    if (!img) throw new Error("The model didn't return a picture");
    return { out: img };
  }
  if (n.type === "to3d") {
    const model = window.threedModel && threedModel(); if (!model) throw new Error("The PC has no 3D model (Settings → Models)");
    const pic = input(n, "image"), text = input(n, "prompt");
    if (!pic && !text) throw new Error(hasWire(n, "image") || hasWire(n, "prompt") ? "The box before made nothing" : "Connect a picture or a text");
    const body = { model, prompt: text || "", stream: true, quality: d.quality || "standard", pictureModel: pickImageModel(), keepMinutes: S.img.keep || 10 };
    if (pic) body.images = [pic]; else if ((S.img.avoid || "").trim()) body.negative = S.img.avoid.trim();
    let file = null, image = "";
    const res = await jobApi("/api/generate", body, signal, null);
    await readNdjson(res, (j) => { if (j.error) throw new Error(j.error); if (j.status) set(n, { busy: true, status: j.status }); else if (j.total > 0) set(n, { busy: true, status: `Picture · step ${j.completed} of ${j.total}` }); if (j.preview) { outs.set(n.id, { picture: j.preview }); paintState(n); } if (j.model3d) file = j.model3d; if (j.image) image = j.image; });
    if (!file) throw new Error("No 3D model came back");
    return { out: file, picture: image };
  }
  if (n.type === "view") {
    const m = input(n, "in"); if (!m) throw new Error("Connect a 3D model");
    const box = world.querySelector(`.bd-node[data-id="${n.id}"] .bd-3d`);
    const buf = await view3d.fetch(m.name, (f) => set(n, { busy: true, status: `Getting it from the PC · ${Math.round(f * 100)}%` }));
    const old = viewers.get(n.id); if (old) old.dispose();
    const v = view3d.mount(box, buf); viewers.set(n.id, v); const inf = await v.ready;
    set(n, { status: `${inf.triangles.toLocaleString()} triangles` });
    return { out: m };
  }
  throw new Error("Unknown box");
}

window.boardOpen = () => {
  if (!B) { B = store.get(KEY, null); if (!B || !Array.isArray(B.nodes)) B = starter(); }
  if (!built) build();
  // the model lists may have changed since the boxes were drawn
  for (const n of B.nodes) if (n.type === "ai" || n.type === "picture") { const el = world.querySelector(`.bd-node[data-id="${n.id}"] .bd-body select`); if (el) opt(el, n.type === "ai" ? textModels() : picModels(), n.data.model, n.type === "ai" ? "Your chat model" : "Your picture model"); }
  draw();
  if (!B.fitted) { B.fitted = true; requestAnimationFrame(fit); }
};
window.boardClose = () => {};
})();
