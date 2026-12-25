"use strict";
// A small map: OpenStreetMap's pictures (they come through Kotlin, Maps.kt), with places, a line and one's own position on it.
// Drag, pinch, + and −. Texts are only ever put in as text.
(function (root) {
const NS = "http://www.w3.org/2000/svg", el = (t, c) => { const e = document.createElement(t); if (c) e.className = c; return e; }, mk = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
const X = (lon) => lon / 360 + .5, Y = (lat) => { const s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180); return .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const LON = (x) => (x - .5) * 360, LAT = (y) => 90 - 360 * Math.atan(Math.exp((y - .5) * 2 * Math.PI)) / Math.PI, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** size of a circle of r metres at this latitude, as a part of the world's width */
const part = (r, lat) => r / (40075017 * Math.cos(lat * Math.PI / 180));

/** o: { tap(lat, lon), words(text) }. show({ me, places: [{ name, lat, lon, r, shape, hot }], line, dots }) */
function make(box, o = {}) {
  const w = o.words || ((s) => s), map = el("div", "map"), pics = el("div", "pics"), over = mk("svg", { class: "over", "aria-hidden": "true" }), names = el("div", "names"), note = el("div", "from"), zoom = el("div", "zoom"); note.textContent = "© OpenStreetMap"; map.setAttribute("role", "group"); map.setAttribute("aria-label", w("Map"));
  for (const [t, d, n] of [["+", 1, "Closer"], ["−", -1, "Further away"]]) { const b = el("button"); b.type = "button"; b.textContent = t; b.setAttribute("aria-label", w(n)); b.onclick = (e) => { e.stopPropagation(); by(d); }; zoom.append(b); } map.append(pics, over, names, note, zoom); box.append(map);
  let cx = X(10), cy = Y(50), z = 4, data = {}, asked = 0, own = false; const have = new Map();
  const W = () => map.clientWidth || 300, Hh = () => map.clientHeight || 240, size = () => 256 * 2 ** z, at = (lat, lon) => [(X(lon) - cx) * size() + W() / 2, (Y(lat) - cy) * size() + Hh() / 2];
  function draw() {
    asked = 0; cy = clamp(cy, 0, 1); cx = ((cx % 1) + 1) % 1; const wide = W(), high = Hh(), S = size(), k = clamp(Math.round(z), 0, 19), n = 2 ** k, t = S / n, need = new Set();
    for (let x = Math.floor((cx * S - wide / 2) / t); x <= Math.floor((cx * S + wide / 2) / t); x++) for (let y = Math.max(0, Math.floor((cy * S - high / 2) / t)); y <= Math.min(n - 1, Math.floor((cy * S + high / 2) / t)); y++) {
      const id = k + "/" + x + "/" + y; need.add(id); let i = have.get(id); if (!i) { i = el("img"); i.alt = ""; i.draggable = false; i.onload = () => { i.dataset.ok = 1; clean(); }; i.onerror = () => { i.hidden = true; }; i.src = "/tile/" + k + "/" + ((x % n) + n) % n + "/" + y; have.set(id, i); pics.append(i); } }
    for (const [id, i] of have) { const [a, x, y] = id.split("/").map(Number), s = S / 2 ** a; i.style.transform = `translate(${x * s - cx * S + wide / 2}px,${y * s - cy * S + high / 2}px)`; i.style.width = i.style.height = s + .6 + "px"; i.style.zIndex = a === k ? 1 : 0; i.need = need.has(id); }
    clean(); layer();
  }
  // older pictures stay below until the new ones are there
  function clean() { const all = [...have.values()], done = all.every((i) => !i.need || i.dataset.ok || i.hidden); for (const [id, i] of have) if (!i.need && (done || have.size > 120)) { i.remove(); have.delete(id); } }
  function layer() {
    over.setAttribute("viewBox", `0 0 ${W()} ${Hh()}`); over.replaceChildren(); names.replaceChildren(); const pt = (p) => at(p[0], p[1]).map((v) => v.toFixed(1)).join(" ");
    for (const p of data.places || []) { const [x, y] = at(p.lat, p.lon), c = p.hot ? "zone hot" : "zone"; if (p.shape && p.shape.length > 1) over.append(mk(p.shape.length > 2 ? "polygon" : "polyline", { points: p.shape.map(pt).join(" "), class: c })); else if (!p.shape && isFinite(p.r)) over.append(mk("circle", { cx: x, cy: y, r: Math.max(5, part(p.r, p.lat) * size()), class: c }));
      if (p.name && x > -80 && y > -20 && x < W() + 80 && y < Hh() + 20) { const e = el("span"); e.textContent = p.name; e.style.left = x + "px"; e.style.top = y + "px"; names.append(e); } }
    if ((data.line || []).length > 1) over.append(mk("polyline", { points: data.line.map(pt).join(" "), class: "way" }));
    for (const d of data.dots || []) { const [x, y] = at(d[0], d[1]); over.append(mk("circle", { cx: x, cy: y, r: 7, class: "dotp" })); } if (data.me) { const [x, y] = at(data.me[0], data.me[1]); over.append(mk("circle", { cx: x, cy: y, r: 8, class: "me" })); }
  }
  const soon = () => { if (!asked) asked = requestAnimationFrame(draw); };
  /** closer or further away, the spot under the finger stays where it is */
  function by(d, px = W() / 2, py = Hh() / 2) { const a = size(), nz = clamp(z + d, 1, 19), b = 256 * 2 ** nz; cx += (px - W() / 2) * (1 / a - 1 / b); cy += (py - Hh() / 2) * (1 / a - 1 / b); z = nz; soon(); }
  const on = new Map(); let gone = 0, far = 0;
  const mid = () => { const l = [...on.values()], b = map.getBoundingClientRect(); return [l.reduce((s, p) => s + p[0], 0) / l.length - b.left, l.reduce((s, p) => s + p[1], 0) / l.length - b.top, l.length > 1 ? Math.hypot(l[0][0] - l[1][0], l[0][1] - l[1][1]) : 0]; };
  map.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) return; if (!on.size) { gone = 0; far = Date.now(); } else gone = 99; map.setPointerCapture(e.pointerId); on.set(e.pointerId, [e.clientX, e.clientY]); });
  map.addEventListener("pointermove", (e) => { if (!on.has(e.pointerId)) return; const a = mid(); on.set(e.pointerId, [e.clientX, e.clientY]); const b = mid(); gone += Math.hypot(b[0] - a[0], b[1] - a[1]); if (gone < 6) return; own = true; cx -= (b[0] - a[0]) / size(); cy -= (b[1] - a[1]) / size(); if (a[2] > 10 && b[2] > 10) by(Math.log2(b[2] / a[2]), b[0], b[1]); soon(); });
  const up = (e) => { if (!on.delete(e.pointerId)) return; if (e.type === "pointerup" && !on.size && gone < 6 && Date.now() - far < 700) { const b = map.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; if (o.tap) o.tap(+LAT(cy + (y - Hh() / 2) / size()).toFixed(6), +LON(cx + (x - W() / 2) / size()).toFixed(6)); } };
  map.addEventListener("pointerup", up); map.addEventListener("pointercancel", up); map.addEventListener("wheel", (e) => { e.preventDefault(); const b = map.getBoundingClientRect(); by(-Math.sign(e.deltaY) * .5, e.clientX - b.left, e.clientY - b.top); }, { passive: false }); map.addEventListener("dblclick", (e) => { if (!o.tap) { const b = map.getBoundingClientRect(); by(1, e.clientX - b.left, e.clientY - b.top); } });
  new ResizeObserver(soon).observe(map);
  const api = { el: map, by, moved: () => own, go(lat, lon, zoomTo) { cx = X(lon); cy = Y(lat); if (zoomTo) z = clamp(zoomTo, 1, 19); soon(); }, show(d) { data = d; soon(); },
    /** so that all these points can be seen */
    fit(points, most = 16) { const l = points.filter((p) => isFinite(p[0]) && isFinite(p[1])); if (!l.length) return; const xs = l.map((p) => X(p[1])), ys = l.map((p) => Y(p[0])), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys); cx = (a + b) / 2; cy = (c + d) / 2; z = clamp(Math.log2(Math.min((W() - 50) / 256 / Math.max(b - a, 1e-9), (Hh() - 50) / 256 / Math.max(d - c, 1e-9))), 2, most); soon(); } };
  soon(); return api;
}
/** the edge of a place, to fit it in */
const edge = (p) => p.shape && p.shape.length ? p.shape : [[p.lat + p.r / 111000, p.lon + p.r / 111000 / Math.cos(p.lat * Math.PI / 180)], [p.lat - p.r / 111000, p.lon - p.r / 111000 / Math.cos(p.lat * Math.PI / 180)]];
root.Map2 = { make, edge, X, Y, LAT, LON };
if (typeof module !== "undefined") module.exports = root.Map2;
})(typeof window !== "undefined" ? window : globalThis);
