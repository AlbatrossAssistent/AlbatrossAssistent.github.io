"use strict";
// Moonbase Browser's own data: the history of the normal browser (private windows never write to it), and the new tab page
// (moonbase://newtab: a search box, your most visited sites and your bookmarks; served by the browser itself, nothing loads from
// the internet). desktop/browser.js keeps the bookmarks and settings with its other settings.
const fs = require("fs");
const path = require("path");

function create({ app, assetsDir }) {
  const FILE = path.join(app.getPath("userData"), "moonbase-browser-history.json");
  let hist = new Map();       // address → { u, t (title), n (visits), last (time) }
  try { for (const e of JSON.parse(fs.readFileSync(FILE, "utf8")).v || []) if (e && e.u) hist.set(e.u, e); } catch {}
  let saveT = 0;
  const persist = () => { clearTimeout(saveT); saveT = setTimeout(flush, 2000); };
  const flush = () => { clearTimeout(saveT); try { fs.writeFileSync(FILE, JSON.stringify({ v: [...hist.values()] })); } catch {} };
  const ok = (u) => /^https?:\/\//i.test(u || "") && u.length < 4000;

  function visit(u, title) {
    if (!ok(u)) return;
    const e = hist.get(u) || { u, t: "", n: 0, last: 0 };
    e.n++; e.last = Date.now(); if (title) e.t = String(title).slice(0, 300);
    hist.delete(u); hist.set(u, e);
    if (hist.size > 6000) hist = new Map([...hist.values()].sort((a, b) => b.last - a.last).slice(0, 5000).map((x) => [x.u, x]));
    persist();
  }
  function title(u, t) { const e = hist.get(u); if (e && t && e.t !== t) { e.t = String(t).slice(0, 300); persist(); } }
  const words = (q) => String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (e, ws) => { const s = (e.t + " " + e.u).toLowerCase(); return ws.every((w) => s.includes(w)); };
  function list(q, limit = 400) {
    const ws = words(q);
    return [...hist.values()].filter((e) => !ws.length || hit(e, ws)).sort((a, b) => b.last - a.last).slice(0, limit);
  }
  // for the address bar: visited often and lately first, and addresses that start with what you typed above the rest
  function match(q, limit = 6) {
    const ws = words(q); if (!ws.length) return [];
    const bare = (u) => u.replace(/^https?:\/\/(www\.)?/i, "");
    const now = Date.now();
    return [...hist.values()].filter((e) => hit(e, ws)).map((e) => {
      const age = (now - e.last) / 864e5, start = bare(e.u).toLowerCase().startsWith(ws[0]) ? 30 : 0;
      return { e, s: start + Math.log2(1 + e.n) * 6 - Math.min(20, age / 3) - bare(e.u).length / 40 };
    }).sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.e);
  }
  function remove(u) { if (hist.delete(u)) persist(); }
  function clear() { hist = new Map(); flush(); }
  // the most visited sites: one per site, its most visited page (search result pages left out)
  function top(n = 8) {
    const by = new Map();
    for (const e of hist.values()) {
      let h; try { const x = new URL(e.u); if (x.searchParams.has("q")) continue; h = x.hostname.replace(/^www\./, ""); } catch { continue; }
      const g = by.get(h) || { h, n: 0, best: e };
      g.n += e.n; if (e.n > g.best.n || (e.n === g.best.n && e.u.length < g.best.u.length)) g.best = e;
      by.set(h, g);
    }
    return [...by.values()].sort((a, b) => b.n - a.n).slice(0, n).map((g) => ({ u: g.best.u, t: g.best.t || g.h, h: g.h }));
  }

  // ---------- the new tab page ----------
  const TEMPLATE = path.join(assetsDir, "newtab.html");
  function newtab(data) {
    let html = "";
    try { html = fs.readFileSync(TEMPLATE, "utf8"); } catch { html = "<!DOCTYPE html><title>New tab</title>"; }
    const json = JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, " ");
    return html.replace("/*NT*/null", json);
  }
  return { visit, title, list, match, remove, clear, top, newtab, flush, size: () => hist.size };
}
module.exports = { create };
