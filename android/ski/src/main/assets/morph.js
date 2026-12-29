"use strict";
/* Pages that keep still: a new version of a page is laid over the old one and only what differs is touched. Elements,
   scroll positions, what is typed and what has the focus stay. While a finger is on the page, or it still scrolls,
   nothing changes at all: that waits until the page rests. */
(function (root) {
  /** the name of an element among its brothers: with it a row stays the same row when others come in before it */
  const keyOf = (n) => (n.nodeType === 1 ? n.id || n.getAttribute("data-k") || "" : "");
  const same = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);

  function attrs(a, b) {
    for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) { a.setAttribute(name, value); if (name === "value" && "value" in a && a !== document.activeElement) a.value = value; }
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  }
  function node(a, b) {
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.isEqualNode(b)) return; attrs(a, b); kids(a, b);
  }
  /** makes the children of a like those of b (b is used up). Children marked _own (a chart's tip) are not the page's and stay */
  function kids(a, b) {
    const named = new Map(); for (const c of a.childNodes) { const k = keyOf(c); if (k && !c._own) named.set(k, c); }
    const wanted = new Set(); for (const c of b.childNodes) { const k = keyOf(c); if (k) wanted.add(k); }
    const step = (c) => { while (c && c._own) c = c.nextSibling; return c; };
    let at = step(a.firstChild);
    for (const want of [...b.childNodes]) {
      const k = keyOf(want); let have = null;
      if (k) { const c = named.get(k); if (c && same(c, want)) have = c; }
      else { let c = at; while (c && (c._own || (keyOf(c) && wanted.has(keyOf(c))))) c = c.nextSibling; if (c && same(c, want)) have = c; }
      if (!have) { a.insertBefore(want, at); continue; }
      if (have === at) at = step(at.nextSibling); else {
        // rows that went away stand between: drop them instead of moving the one that stays
        while (at && at !== have && !(keyOf(at) && wanted.has(keyOf(at)))) { const next = step(at.nextSibling); at.remove(); at = next; }
        if (have === at) at = step(at.nextSibling); else a.insertBefore(have, at);
      }
      named.delete(k); node(have, want);
    }
    while (at) { const next = step(at.nextSibling); at.remove(); at = next; }
  }
  function lay(el, html) { const t = document.createElement("template"); t.innerHTML = html; kids(el, t.content); }

  /** the deepest named or plain element at the top edge of what can be seen: it stays where it is on the screen */
  function anchor(box) {
    const top = box.getBoundingClientRect().top; let at = null, list = box.children;
    for (let deep = 0; deep < 6; deep++) { let hit = null; for (const c of list) { const r = c.getBoundingClientRect(); if (r.height && r.bottom > top + 1) { hit = c; break; } } if (!hit) break; at = { el: hit, y: hit.getBoundingClientRect().top, up: at }; list = hit.children; }
    return at;
  }
  /** lays html into el, inside the scrolling box, without what is on the screen moving */
  function still(box, el, html) {
    const y = box.scrollTop, a = y > 0 ? anchor(box) : null; lay(el, html); if (!a) return;
    let k = a; while (k && !box.contains(k.el)) k = k.up;
    const by = k ? Math.round(k.el.getBoundingClientRect().top - k.y) : 0; if (by) box.scrollTop += by;
  }

  // ---------- not while a finger is down or the page scrolls ----------
  const REST = 220, waiting = new Map(); let fingers = 0, moved = -1e9, timer = 0;
  const now = () => performance.now(), busy = () => fingers > 0 || now() - moved < REST;
  function flush() { timer = 0; if (busy()) return plan(); const l = [...waiting.values()]; waiting.clear(); for (const f of l) f(); }
  function plan() { if (!timer && waiting.size) timer = setTimeout(flush, fingers ? REST : Math.max(30, REST - (now() - moved))); }
  /** runs f now, or once the page rests; of several with the same name only the last one runs */
  function calm(name, f) { if (busy()) { waiting.set(name, f); plan(); } else { waiting.delete(name); f(); } }
  const drop = (name) => waiting.delete(name);
  /** a tap was meant: what it changes is shown at once */
  function tapped() { moved = -1e9; fingers = 0; }
  function watch(doc) {
    const o = { passive: true, capture: true };
    doc.addEventListener("touchstart", (e) => { fingers = e.touches.length; }, o);
    for (const t of ["touchend", "touchcancel"]) doc.addEventListener(t, (e) => { fingers = e.touches.length; plan(); }, o);
    doc.addEventListener("scroll", () => { moved = now(); }, o);
    doc.addEventListener("click", tapped, o);
    doc.addEventListener("visibilitychange", () => { if (doc.hidden) tapped(); });
  }
  root.Morph = { lay, still, calm, drop, busy, tapped, watch };
})(typeof window === "undefined" ? globalThis : window);
