"use strict";
// What can be looked at on the map besides lifts and slopes: huts, peaks, viewpoints, sights, villages and known tours. Their page (in the
// card under the map), what is shown (a sheet, kept in the setting "hide"), and the tours. The data: tools/ski-places.js, tools/ski-tours.js.
// Used by app.js: Places.kind(place), Places.facts(selection, map); by map3d.js: Places.label(sight), .weight(sight).
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else { root.Places = make(); if (root.document) root.Places.start(); } })(this, function () {
const KIND = { restaurant: "Restaurant", cafe: "Café", fast_food: "Snacks", bar: "Bar", pub: "Pub", biergarten: "Beer garden", hut: "Mountain hut", peak: "Peak", glacier: "Glacier", pass: "Mountain pass", view: "Viewpoint", sight: "Sight", attraction: "Sight", museum: "Museum", city: "City", town: "Town", village: "Village", hamlet: "Hamlet", tour: "Ski tour on slopes and lifts", slope: "Slope", park: "Snow park" };
const GROUP = { peak: "peak", glacier: "peak", pass: "peak", view: "view", sight: "sight", attraction: "sight", museum: "sight", city: "village", town: "village", village: "village", hamlet: "village", tour: "tour" };
const SHOWN = [["food", "Huts and restaurants"], ["peak", "Peaks and passes"], ["view", "Viewpoints"], ["sight", "Sights"], ["village", "Villages"], ["tour", "Known tours"], ["lift", "Lift names"], ["number", "Slope numbers"], ["park", "Snow parks"], ["race", "Race tracks"], ["tree", "Trees"], ["house", "Houses"]];
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const kind = (p) => KIND[p.kind] || "Restaurant", group = (k) => GROUP[k] || "food";
/** how much a sight matters, 0.3 to 4: what has an article of its own, is high or has many people comes first */
function weight(s) {
  const i = s.info || {}, known = (i.w ? 1.1 : 0) + (i.q ? .5 : 0), h = s.h || 0;
  return { peak: .4 + known + Math.max(0, h - 1500) / 1700, glacier: .5 + known * .7, pass: .7 + known * .7, view: .7 + known, sight: .5 + known, attraction: .5 + known, museum: .3 + known * .8, city: 4, town: 3.2, village: 1.5 + Math.min(1.2, (i.p || 0) / 3000), hamlet: .35 + known * .3 }[s.kind] || .5;
}
const label = (s) => ({ t: s.name, c: "sg " + (KIND[s.kind] === "Sight" || s.kind === "museum" ? "sight" : s.kind), cat: group(s.kind) });
const nice = (n) => Math.round(n).toLocaleString("en"), site = (u) => (/^https?:\/\/[^\s"'<>]+$/.test(u) ? u : /^[\w.-]+\.[a-z]{2,}(\/[^\s"'<>]*)?$/i.test(u) ? "https://" + u : "");
/** the facts about a hut, a sight or a tour, with where they are from; high: writes a height the way the app is set; ground: the map's own height there */
function facts(p, ground, high = (m) => nice(m) + " m") {
  const i = p.info || {}, rows = [], add = (a, b) => b && rows.push([a, b]), h = p.h || Math.round(parseFloat(String(i.e || "").replace(",", "."))) || 0, tour = p.kind === "tour";
  if (!tour) add("Height", h ? high(h) : ground ? "about " + high(Math.round(ground / 10) * 10) : ""); else { add("Where", esc(i.a)); add("Length", i.km ? nice(i.km) + " km with the lifts" : ""); }
  add("People", i.p ? nice(i.p) : ""); add("Since", i.y && i.y > 0 ? esc(i.y) : ""); add("Open", esc(String(i.o || "").replace(/;\s*/g, "; "))); add("Beds", /^\d{1,4}$/.test(i.b || "") ? i.b : ""); add("Kitchen", esc(String(i.f || "").replace(/_/g, " ").replace(/;/g, ", "))); add("Terrace", i.t === "yes" ? "yes" : ""); const w = site(i.w && !/^[a-z-]+:[^/]/.test(i.w) ? i.w : ""); add("Website", w && `<a href="${esc(w)}">${esc(w.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").slice(0, 40))}</a>`);
  const wiki = /^([a-z-]+):(.+)$/.exec(p.sight && i.w || ""), from = ["© OpenStreetMap contributors"]; if (i.q) from.push(`<a href="https://www.wikidata.org/wiki/${esc(i.q)}">Wikidata</a>`);
  const d = i.d ? String(i.d) : ""; if (!d && !rows.length) return "";
  return `<div class="facts">${d ? `<div>${esc(d[0].toUpperCase() + d.slice(1))}${/[.!?]$/.test(d) ? "" : "."}</div>` : ""}<dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl><small>${wiki ? `<a href="https://${wiki[1]}.wikipedia.org/wiki/${encodeURIComponent(wiki[2].replace(/ /g, "_"))}">More on Wikipedia</a> · ` : ""}Facts: ${from.join(", ")}</small></div>`;
}
/** a line of steps -> [[lat, lon]…] */
const line = (q) => { const g = []; let a = 0, b = 0; for (let i = 0; i < q.length; i += 2) { a += q[i]; b += q[i + 1]; g.push([a / 1e5, b / 1e5]); } return g; };
/** the tours' file -> what the map and the page want */
const tour = ([id, name, colour, lines, info]) => { const l = lines.map(line).filter((g) => g.length > 1); return { id, name, kind: "tour", colour: parseInt(colour.slice(1), 16), lines: l, info, at: l[0][0], box: l.flat().reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [90, 180, -90, -180]) }; };

// ---------- in the page ----------
let tours = null, asking = null; const ui = () => window.skiUI, api = () => window.Ski;
const load = () => tours || asking || (asking = fetch("net/piece/tours").then((r) => { if (!r.ok) throw new Error("no tours"); return r.json(); }).then((l) => { tours = l.map(tour); const m = ui().map(); if (m) m.setTours(tours); return tours; }).finally(() => { asking = null; }));
const hidden = () => new Set(String(api().pref("hide") || "").split(",").filter(Boolean));
/** the map gets what is hidden, and the tours as soon as they can be had */
function ready(m) { m.hide = hidden(); if (tours) m.setTours(tours); else { const go = () => Promise.resolve(load()).catch(() => setTimeout(go, 60000)); go(); } }
const show = () => { ui().U.sheet = "shown"; ui().sheet(html()); };
function html() {
  const off = hidden(), m = ui().map(), c = m && m.where(), far = (t) => (c ? Math.hypot(t.at[0] - c.lat, (t.at[1] - c.lon) * .7) : 0);
  const { top, sw, seg, act, ON } = ui(), flat = !!(m && m.flat);
  return `${top("On the map")}<div class="gh">Map</div><div class="row col"><div>${seg([[!flat, 'data-flat="0"', "3D"], [flat, 'data-flat="1"', "2D"]])}</div></div>${act("Show everything", 'id="homeBtn"')}
  <div class="gh">Shown</div><div class="shown">${SHOWN.map(([k, n]) => `<div class="row"><div>${n}</div>${sw(!off.has(k), `data-show="${k}"`, `data-show="${k}"`, n)}</div>`).join("")}</div>
  <h2>Known tours</h2>${tours && tours.length ? [...tours].sort((a, b) => far(a) - far(b)).map((t) => `<button class="row" data-tour="${t.id}"><div><i class="d" style="background:#${t.colour.toString(16).padStart(6, "0")}"></i>${esc(t.name)}<small>${esc(t.info.a)}, ${nice(t.info.km)} km with the lifts</small></div>${ON}</button>`).join("") : `<div class="note">The tours come with the lifts and slopes, as soon as there is internet.</div>`}
  <div class="foot">Real: slopes, lifts, buildings' outlines, forests, peaks and tours, from OpenStreetMap and ESA WorldCover. Drawn in to look right: single trees, windows and terraces, and the fine structure of rock. The colour of rock follows the region, not each single wall. Race tracks are recognised by their name.</div>`;
}
function openTour(id) { const t = tours && tours.find((q) => q.id === id), m = ui().map(); if (!t || !m) return; ui().sheet(""); m.setTour(t); ui().U.sel = { place: t, at: t.at }; ui().paint(); const b = t.box, card = document.querySelector("#mapCard").getBoundingClientRect(); m.frameRoute([[b[0], b[1]], [b[2], b[3]], [b[0], b[3]], [b[2], b[1]]], card.height ? (innerHeight - card.top) / innerHeight : 0); }
function start() {
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "showBtn") { show(); if (!tours) Promise.resolve(load()).then(() => { if (document.querySelector("#sheet .shown")) show(); }).catch(() => {}); }
    else if (b.dataset.show) { const h = hidden(), k = b.dataset.show; if (!h.delete(k)) h.add(k); api().setPref("hide", [...h].join(",")); const m = ui().map(); if (m) { m.hide = h; m.laid = 0; m.dirty = 2; if (k === "park" || k === "race") m.repaint(); } const s = document.querySelector("#sheet > div"), y = s ? s.scrollTop : 0; show(); document.querySelector("#sheet > div").scrollTop = y; }
    else if (b.dataset.flat) setTimeout(show); else if (b.dataset.tour) openTour(+b.dataset.tour);
    else if (b.dataset.a === "unsel") { const m = ui().map(); if (m) m.setTour(null); }
  }, true);
}
return { kind, group, weight, label, facts, tour, line, SHOWN, ready, open: openTour, start };
});
