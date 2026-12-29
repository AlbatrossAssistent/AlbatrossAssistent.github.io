"use strict";
// The page's text is worked out anew all the time, but only what differs from last time is changed on the screen: everything else stays the same
// element, with its scroll position, its focus and what was typed. (Until 1.9.0 the whole page was thrown away and built again: it jumped while scrolling.)
// Kept beside the screen is a copy of the page as it was last asked for; each part of the copy knows its part on the screen (LIVE). What the page's own
// code added there afterwards (icons, the tick on a button, the line on the graph) isn't in the copy and is left alone.
//   data-atom: replaced as a whole when anything in it differs (the graph's drawing)     data-keep in the new text: leave that part as it is this time
(() => {
const LIVE = new WeakMap();
const parse = (html) => { const t = document.createElement("template"); t.innerHTML = html; if (Morph.text) Morph.text(t.content); return t.content; };
function tie(copy, live) { LIVE.set(copy, live); for (let a = copy.firstChild, b = live.firstChild; a; a = a.nextSibling, b = b.nextSibling) tie(a, b); }
const make = (copy) => { const live = document.importNode(copy, true); tie(copy, live); return live; };
// what makes two parts "the same one": a button never turns into another button, a section never into another section
function key(n) {
  if (n.nodeType !== 1) return "#" + n.nodeType;
  let k = n.localName + "#" + n.id;
  if (/^(button|input|select|section|label)$/.test(n.localName)) for (const a of n.attributes) if (a.name.startsWith("data-")) k += "|" + a.name + (a.name === "data-settings" ? "" : "=" + a.value);
  if (n.localName === "section") k += "|" + (n.firstElementChild?.textContent || "");
  else if (!n.id) k += "." + (n.getAttribute("class") || "").split(" ")[0];
  return k;
}
function attributes(copy, now, live) {
  for (const { name } of [...copy.attributes]) if (!now.hasAttribute(name)) { copy.removeAttribute(name); if (name === "class") live.removeAttribute("class"); else live.removeAttribute(name); }
  for (const { name, value } of [...now.attributes]) {
    const was = copy.getAttribute(name); if (was === value) continue;
    if (name === "class") {                                                        // only the names that changed: "busy", "shut"… were put there by the page itself
      const a = (was || "").split(/\s+/).filter(Boolean), b = value.split(/\s+/).filter(Boolean);
      live.classList.remove(...a.filter((x) => !b.includes(x))); live.classList.add(...b.filter((x) => !a.includes(x)));
    } else {
      if (name === "value" && live.localName === "input" && live.type !== "range") {   // typed text stays, and nothing changes under the cursor
        if (live.value !== (was || "")) { live.defaultValue = value; copy.setAttribute(name, value); continue; }
        if (live === document.activeElement) continue;
      }
      live.setAttribute(name, value); if (name === "value" && live.localName === "input") live.value = value;
    }
    copy.setAttribute(name, value);
  }
}
function children(copy, now, live) {
  const a = [...copy.childNodes], b = [...now.childNodes];
  if (a.some((x) => LIVE.get(x)?.parentNode !== live)) {                            // the page's own code replaced the content: start it afresh
    copy.replaceChildren(...b); live.replaceChildren(...b.map(make)); return;
  }
  // the longest row of parts both have in the same order stays; the rest goes or is new
  const ka = a.map(key), kb = b.map(key), n = a.length, m = b.length, stay = new Array(m).fill(null);
  let s = 0, ea = n, eb = m; while (s < n && s < m && ka[s] === kb[s]) stay[s] = a[s++]; while (ea > s && eb > s && ka[ea - 1] === kb[eb - 1]) stay[--eb] = a[--ea];
  const w = eb - s + 1, T = new Uint16Array((ea - s + 1) * w), at = (i, j) => (i - s) * w + j - s;
  for (let i = ea - 1; i >= s; i--) for (let j = eb - 1; j >= s; j--) T[at(i, j)] = ka[i] === kb[j] ? T[at(i + 1, j + 1)] + 1 : Math.max(T[at(i + 1, j)], T[at(i, j + 1)]);
  for (let i = s, j = s; i < ea && j < eb;) if (ka[i] === kb[j]) stay[j++] = a[i++]; else if (T[at(i + 1, j)] >= T[at(i, j + 1)]) i++; else j++;
  const kept = new Set(stay); for (const x of a) if (!kept.has(x)) { LIVE.get(x).remove(); x.remove(); }
  let last = null;                                                                  // new parts go right behind the one before them
  b.forEach((now1, j) => {
    if (stay[j]) { const end = stay[j].nextSibling; patch(stay[j], now1); last = end ? end.previousSibling : copy.lastChild; return; }
    const el = make(now1); if (last) { LIVE.get(last).after(el); last.after(now1); } else { live.prepend(el); copy.prepend(now1); } last = now1;
  });
}
function patch(copy, now) {
  if (now.nodeType === 1 && now.hasAttribute("data-keep")) return;
  const live = LIVE.get(copy);
  if (Morph.frozen && live.nodeType === 1 && Morph.frozen(live)) return;
  if (copy.isEqualNode(now)) return;
  if (copy.nodeType !== 1) { if (copy.data !== now.data) { copy.data = now.data; live.data = now.data; } return; }
  if (now.hasAttribute("data-atom")) { const el = make(now); live.replaceWith(el); copy.replaceWith(now); return; }
  attributes(copy, now, live); children(copy, now, live);
}
const copies = new WeakMap();
const Morph = {
  frozen: null,
  /** called with every new content before it is compared (the translation, de.js) */
  text: null,
  /** the whole content of [root] */
  all(root, html) { const now = parse(html); let copy = copies.get(root); if (!copy) { copies.set(root, (copy = document.createElement("div"))); LIVE.set(copy, root); } children(copy, now, root); },
  /** only the parts of [root] that are in [html] (found by id) */
  some(root, html) { const copy = copies.get(root); for (const n of [...parse(html).children]) { const old = copy && copy.querySelector("#" + n.id); if (old) patch(old, n); } },
  /** build this part anew (a form that is given up) */
  fresh(root, id) { const old = copies.get(root)?.querySelector("#" + id), live = old && LIVE.get(old); if (!live) return; const el = document.importNode(old, true); tie(old, el); live.replaceWith(el); },
  /** switches, choices and sliders show what is really set, also when a change was refused; [texts]: text boxes too */
  truth(root, texts) {
    const copy = copies.get(root); if (!copy) return;
    for (const c of copy.querySelectorAll("input, select, button")) {
      const e = LIVE.get(c); if (!e || !e.isConnected || (Morph.frozen && e.closest("[data-draft]") && Morph.frozen(e.closest("[data-draft]")))) continue;
      if (c.localName === "button") { if (e.disabled !== c.hasAttribute("disabled")) e.disabled = c.hasAttribute("disabled"); if (c.hasAttribute("aria-pressed") && e.getAttribute("aria-pressed") !== c.getAttribute("aria-pressed")) e.setAttribute("aria-pressed", c.getAttribute("aria-pressed")); }
      else if (c.localName === "select") { const v = (c.querySelector("option[selected]") || c.querySelector("option"))?.value; if (v != null && e.value !== v) e.value = v; }
      else if (c.type === "checkbox") { if (e.checked !== c.hasAttribute("checked")) e.checked = c.hasAttribute("checked"); }
      else if (c.type === "range" ? e.value !== c.getAttribute("value") : texts && texts(e) && e.value !== (c.getAttribute("value") || "")) { e.value = c.getAttribute("value") || ""; if (c.type === "range" && e.oninput) e.oninput(); }
    }
  },
};
window.Morph = Morph;
})();
