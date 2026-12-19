"use strict";
// Notes: yellow sticky notes on a page of their own, with many kinds of lists (bullets, numbers, a/b/c, I/II/III, checklist,
// priorities, plain text). Pinned ones show on a yellow card when Moonbase opens. The AI writes into them as a chat tool
// ("put milk on my shopping list"). They live in the settings (S.notes), so a signed-in account carries them to other devices.
// Uses the main page's helpers: $, esc, S, saveSettings, toast, setView, toolAnswer, current.
(() => {
const KINDS = [["bullets", "• Bullets"], ["numbers", "1. Numbered"], ["checklist", "☑ Checklist"], ["letters", "a) Letters"], ["roman", "I. Roman"], ["priority", "● Priority"], ["text", "¶ Text"]];
const PAPERS = ["yellow", "orange", "pink", "green", "blue"];
const notes = () => (S.notes = Array.isArray(S.notes) ? S.notes : []);
const nid = () => "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const ROMAN = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
const roman = (n) => ROMAN.reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, "");
const letter = (i) => (i >= 26 ? letter(Math.floor(i / 26) - 1) : "") + String.fromCharCode(97 + (i % 26));
const PRIO = ["", "high", "medium", "low"];
function marker(kind, i, it) {
  if (kind === "numbers") return (i + 1) + ".";
  if (kind === "letters") return letter(i) + ")";
  if (kind === "roman") return roman(i + 1) + ".";
  if (kind === "checklist" || kind === "shopping") return it.done ? "☑" : "☐";
  if (kind === "priority") return "●";
  return "•";
}
let saveTimer = 0;
// the Android app keeps a copy of the lists, for the notifications it shows when you arrive somewhere (shortcuts.js)
// ---------- the shopping list: one list, not a note (S.shop). It opens full screen on plain blue (shopFull). The shopping-list notes
// from before are merged into it once; their ids stay as aliases, so shortcuts and phone notifications that named them still work.
function shop() {
  if (!S.shop || !Array.isArray(S.shop.items)) {
    const old = notes().filter((n) => n.kind === "shopping"), items = [];
    for (const n of old) for (const it of n.items) if (it.t && !items.some((x) => x.t.trim().toLowerCase() === it.t.trim().toLowerCase())) items.push({ t: it.t, done: !!it.done });
    S.shop = { id: "shopping", title: "Shopping list", kind: "shopping", items, aliases: old.map((n) => n.id), updated: Date.now() };
    if (old.length) { S.notes = notes().filter((n) => n.kind !== "shopping"); try { saveSettings(); } catch {} }
  }
  return S.shop;
}
window.shopList = shop;
const synced = () => { try { window.androidSync && window.androidSync(); } catch {} };
const save = (n) => { if (n) n.updated = Date.now(); clearTimeout(saveTimer); saveTimer = setTimeout(() => { saveSettings(); synced(); }, 350); };

// ---------- shopping lists: what you need, sorted by where it is in the shop; ticked off things go to "In the basket" ----------
const AISLES = [
  ["veg", "Fruit & vegetables", "apple banana orange lemon lime tomato potato onion garlic salad lettuce cucumber carrot pepper fruit vegetable avocado berries strawberr grape mushroom zucchini courgette broccoli spinach herb ginger apfel äpfel banane zitrone tomate kartoffel zwiebel knoblauch gurke karotte möhre paprika obst gemüse beere traube pilz champignon brokkoli spinat kräuter ingwer"],
  ["bakery", "Bread & bakery", "bread roll bun toast croissant cake bagel baguette brot brötchen semmel kuchen brezel"],
  ["dairy", "Milk, cheese & eggs", "milk cheese butter yogurt yoghurt cream egg quark mozzarella feta milch käse joghurt sahne eier frischkäse"],
  ["meat", "Meat & fish", "meat chicken beef pork ham sausage salami fish salmon tuna bacon mince fleisch hähnchen huhn rind schwein schinken wurst würstchen fisch lachs thunfisch speck hack"],
  ["dry", "Pasta, rice & pantry", "pasta noodle spaghetti rice flour sugar salt oil vinegar cereal muesli oats bean lentil sauce ketchup mustard spice coffee tea honey jam tin can nudel reis mehl zucker salz öl essig müsli haferflocken bohne linse soße gewürz kaffee tee honig marmelade senf dose"],
  ["frozen", "Frozen", "frozen ice cream pizza tiefkühl eiscreme"],
  ["drinks", "Drinks", "water juice beer wine soda cola lemonade wasser saft bier wein limo sprudel"],
  ["snacks", "Snacks & sweets", "chocolate chips crisps cookie biscuit nut candy sweets schokolade keks nüsse süßigkeit gummibär"],
  ["home", "Household & care", "toilet paper towel detergent soap shampoo toothpaste dish sponge bin bag batter tissue shower deodorant razor klopapier toilettenpapier küchenrolle waschmittel seife zahnpasta spülmittel schwamm müllbeutel batterie taschentuch duschgel deo"],
];
const AISLE_WORDS = AISLES.map(([id, , w]) => [id, w.split(" ")]);
function aisleOf(t) {
  const x = String(t || "").toLowerCase();
  for (const [id, words] of AISLE_WORDS) if (words.some((w) => w && x.includes(w))) return id;
  return "other";
}
const aisleName = (id) => (AISLES.find((a) => a[0] === id) || [0, "Other"])[1];
function shoppingBody(n, el, edit, changed, onChange) {
  const box = document.createElement("div"); box.className = "shop";
  if (edit) {
    const add = document.createElement("input"); add.className = "shop-add"; add.placeholder = "Add something (Enter), e.g. 2 milk";
    add.onkeydown = (e) => { if (e.key === "Enter" && add.value.trim()) { e.preventDefault(); n.items.push({ t: add.value.trim() }); changed(); const f = redrawNote(el, n, onChange); f.querySelector(".shop-add")?.focus(); } };
    box.appendChild(add);
  }
  const need = n.items.filter((x) => !x.done && x.t), got = n.items.filter((x) => x.done && x.t);
  const groups = new Map(); for (const it of need) { const a = aisleOf(it.t); if (!groups.has(a)) groups.set(a, []); groups.get(a).push(it); }
  const order = [...AISLES.map((a) => a[0]), "other"].filter((a) => groups.has(a));
  const row = (it) => {
    const li = document.createElement("li"); li.className = it.done ? "done" : "";
    const mk = document.createElement("button"); mk.type = "button"; mk.className = "mk"; mk.textContent = it.done ? "☑" : "☐"; mk.title = it.done ? "Put it back on the list" : "In the basket";
    mk.onclick = () => { it.done = !it.done; changed(); redrawNote(el, n, onChange); };
    li.appendChild(mk);
    if (edit) {
      const inp = document.createElement("input"); inp.value = it.t;
      inp.oninput = () => { it.t = inp.value; changed(); };
      inp.onblur = () => { if (!inp.value.trim()) { n.items.splice(n.items.indexOf(it), 1); changed(); redrawNote(el, n, onChange); } };
      li.appendChild(inp);
    } else { const sp = document.createElement("span"); sp.className = "tx"; sp.textContent = it.t; li.appendChild(sp); li.classList.add("tap"); li.onclick = (e) => { if (e.target !== mk) mk.onclick(); }; }
    return li;
  };
  for (const a of order) {
    const h = document.createElement("div"); h.className = "shop-aisle"; h.textContent = aisleName(a); box.appendChild(h);
    const ol = document.createElement("ol"); ol.className = "note-items kind-checklist"; groups.get(a).forEach((it) => ol.appendChild(row(it))); box.appendChild(ol);
  }
  if (!need.length) { const e = document.createElement("div"); e.className = "shop-empty"; e.textContent = got.length ? "Everything is in the basket." : "Nothing on the list yet."; box.appendChild(e); }
  if (got.length && edit) {
    const h = document.createElement("div"); h.className = "shop-aisle got"; h.textContent = `In the basket (${got.length})`;
    const clear = document.createElement("button"); clear.type = "button"; clear.className = "note-add"; clear.textContent = "Clear the basket";
    clear.onclick = () => { n.items = n.items.filter((x) => !x.done); changed(); redrawNote(el, n, onChange); };
    h.appendChild(clear); box.appendChild(h);
    const ol = document.createElement("ol"); ol.className = "note-items kind-checklist"; got.forEach((it) => ol.appendChild(row(it))); box.appendChild(ol);
  } else if (got.length) { const e = document.createElement("div"); e.className = "shop-empty"; e.textContent = `${got.length} in the basket`; box.appendChild(e); }
  return box;
}
const make = (title, kind, items, text) => ({ id: nid(), title: title || "", kind: kind || "bullets", items: (items || []).map((t) => (typeof t === "string" ? { t } : t)), text: text || "", paper: "yellow", pinned: false, updated: Date.now() });

// ---------- one note, editable (the Notes page) or as a small card (the chat, the opening card) ----------
function noteEl(n, { edit = true, onChange } = {}) {
  // shopping lists are plain blue (unless another colour was picked)
  const paperOf = n.kind === "shopping" && (!n.paper || n.paper === "yellow") ? "blue" : PAPERS.includes(n.paper) ? n.paper : "yellow";
  const el = document.createElement("article"); el.className = "note paper-" + paperOf + (n.kind === "shopping" ? " kind-shopping" : "") + (edit ? "" : " mini"); el.dataset.id = n.id;
  const changed = () => { save(n); onChange && onChange(); };
  const head = document.createElement("div"); head.className = "note-head";
  const title = document.createElement(edit ? "input" : "b"); title.className = "note-title";
  if (edit) { title.value = n.title; title.placeholder = "Title"; title.oninput = () => { n.title = title.value; changed(); }; } else title.textContent = n.title || "Note";
  head.appendChild(title);
  if (edit) {
    const kind = document.createElement("select"); kind.className = "note-kind"; kind.setAttribute("aria-label", "Kind of list");
    kind.innerHTML = KINDS.map(([k, l]) => `<option value="${k}"${k === n.kind ? " selected" : ""}>${l}</option>`).join("");
    kind.onchange = () => {
      const was = n.kind; n.kind = kind.value;
      if (n.kind === "text" && was !== "text") n.text = (n.text ? n.text + "\n" : "") + n.items.map((x) => x.t).filter(Boolean).join("\n");
      if (n.kind !== "text" && was === "text") { n.items = n.text.split("\n").map((t) => t.replace(/^\s*([-*•]|\d+[.)]|[a-z][.)]|[ivxlc]+\.|\[[ x]\])\s*/i, "").trim()).filter(Boolean).map((t) => ({ t })); n.text = ""; }
      changed(); redrawNote(el, n, onChange);
    };
    const pin = document.createElement("button"); pin.type = "button"; pin.className = "note-btn" + (n.pinned ? " on" : ""); pin.title = n.pinned ? "Pinned: shows when Moonbase opens" : "Pin: show it when Moonbase opens"; pin.setAttribute("aria-pressed", String(!!n.pinned));
    pin.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v6"/></svg>';
    pin.onclick = () => { n.pinned = !n.pinned; changed(); redrawNote(el, n, onChange); };
    const paper = document.createElement("button"); paper.type = "button"; paper.className = "note-btn"; paper.title = "Paper colour";
    paper.innerHTML = '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>';
    paper.onclick = () => { n.paper = PAPERS[(PAPERS.indexOf(n.paper) + 1) % PAPERS.length]; changed(); redrawNote(el, n, onChange); };
    const del = document.createElement("button"); del.type = "button"; del.className = "note-btn"; del.title = "Delete this note";
    del.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg>';
    del.onclick = () => {
      const list = notes(), i = list.indexOf(n); if (i < 0) return;
      list.splice(i, 1); saveSettings(); synced(); renderPage();
      toast("Note deleted", { action: "Undo", onAction: () => { notes().splice(i, 0, n); saveSettings(); renderPage(); } });
    };
    if (n.kind === "shopping" && !el.closest?.(".shop-full")) {
      const fs = document.createElement("button"); fs.type = "button"; fs.className = "note-btn"; fs.title = "Full screen (for the shop)";
      fs.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
      fs.onclick = () => window.listFull(n.id);
      head.append(kind, pin, paper, fs, del);
    } else head.append(kind, pin, paper, del);
  } else if (n.pinned) head.insertAdjacentHTML("beforeend", '<svg class="i note-pinmark" viewBox="0 0 24 24" aria-label="pinned"><path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v6"/></svg>');
  el.appendChild(head);

  if (n.kind === "text") {
    if (edit) {
      const ta = document.createElement("textarea"); ta.className = "note-text"; ta.value = n.text; ta.placeholder = "Write something…"; ta.rows = 3;
      const grow = () => { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; };
      ta.oninput = () => { n.text = ta.value; grow(); changed(); }; requestAnimationFrame(grow);
      el.appendChild(ta);
    } else { const p = document.createElement("p"); p.className = "note-text"; p.textContent = n.text || "(empty)"; el.appendChild(p); }
    return el;
  }
  if (n.kind === "shopping") { el.appendChild(shoppingBody(n, el, edit, changed, onChange)); return el; }
  const ol = document.createElement("ol"); ol.className = "note-items kind-" + n.kind;
  const rows = edit ? n.items.concat([]) : n.items;
  rows.forEach((it, i) => ol.appendChild(itemEl(n, it, i, edit, changed, el, onChange)));
  if (!edit && !n.items.length) { const li = document.createElement("li"); li.className = "empty"; li.textContent = "(empty)"; ol.appendChild(li); }
  el.appendChild(ol);
  if (edit) {
    const add = document.createElement("button"); add.type = "button"; add.className = "note-add"; add.textContent = "+ Add a line";
    add.onclick = () => { n.items.push({ t: "" }); changed(); redrawNote(el, n, onChange); el.querySelector(".note-items li:last-child input")?.focus(); };
    el.appendChild(add);
  }
  return el;
}
function itemEl(n, it, i, edit, changed, el, onChange) {
  const li = document.createElement("li"); li.className = (it.done ? "done " : "") + (n.kind === "priority" ? "prio-" + (PRIO[it.p || 2]) : "");
  const mk = document.createElement(n.kind === "checklist" || n.kind === "priority" ? "button" : "span"); mk.className = "mk"; mk.textContent = marker(n.kind, i, it);
  if (mk.tagName === "BUTTON") {
    mk.type = "button";
    mk.title = n.kind === "checklist" ? (it.done ? "Done: click to undo" : "Click when done") : `Priority: ${PRIO[it.p || 2]} (click to change)`;
    mk.onclick = () => { if (n.kind === "checklist") it.done = !it.done; else it.p = ((it.p || 2) % 3) + 1; changed(); redrawNote(el, n, onChange); };
  }
  li.appendChild(mk);
  if (edit) {
    const inp = document.createElement("input"); inp.value = it.t; inp.placeholder = "…";
    inp.oninput = () => { it.t = inp.value; changed(); };
    inp.onkeydown = (e) => {
      if (e.key === "Enter") { e.preventDefault(); n.items.splice(i + 1, 0, { t: "" }); changed(); redrawNote(el, n, onChange); el.querySelectorAll(".note-items li input")[i + 1]?.focus(); }
      else if (e.key === "Backspace" && !inp.value && n.items.length > 1) { e.preventDefault(); n.items.splice(i, 1); changed(); redrawNote(el, n, onChange); const ins = el.querySelectorAll(".note-items li input"); ins[Math.max(0, i - 1)]?.focus(); }
      else if (e.key === "ArrowDown") el.querySelectorAll(".note-items li input")[i + 1]?.focus();
      else if (e.key === "ArrowUp") el.querySelectorAll(".note-items li input")[i - 1]?.focus();
    };
    li.appendChild(inp);
  } else { const s = document.createElement("span"); s.className = "tx"; s.textContent = it.t; li.appendChild(s); }
  return li;
}
function redrawNote(el, n, onChange) { const fresh = noteEl(n, { edit: !el.classList.contains("mini"), onChange }); el.replaceWith(fresh); return fresh; }

// ---------- the Notes page ----------
function renderPage() {
  const page = $("#notesPage"); if (!page) return;
  const list = notes().slice().sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated));
  page.innerHTML = `<div class="home-inner notes-inner">
    <div class="home-hero notes-hero"><svg class="pc-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5M8 9h8M8 13h5"/></svg><h1>Notes</h1><p>Lists and thoughts, kept with your settings. Ask the AI too: “put milk on my shopping list”.</p></div>
    <div class="notes-bar"><button class="btn primary" id="noteNew" type="button">+ New note</button><button class="btn" id="noteShop" type="button">🛒 Shopping list</button><span style="flex:1"></span>
      <label class="notes-open">When Moonbase opens: <select id="notesOnOpen" class="hub-in"><option value="notes">show my notes full screen</option><option value="shop">show only the shopping list full screen</option><option value="off">show nothing</option></select></label></div>
    <div class="notes-grid"></div></div>`;
  const grid = page.querySelector(".notes-grid");
  if (!list.length) grid.innerHTML = '<div class="empty-note">No notes yet. Make one with “New note”, or ask the AI to write one.</div>';
  for (const n of list) grid.appendChild(noteEl(n));
  $("#noteNew").onclick = () => { const n = make("", "bullets", [""]); notes().unshift(n); saveSettings(); renderPage(); page.querySelector(".note .note-title")?.focus(); };
  $("#noteShop").onclick = () => window.shopFull();
  const sw = $("#notesOnOpen"); sw.value = S.notesOnOpen === false ? "off" : S.notesOnOpen === "shop" ? "shop" : "notes";
  sw.onchange = () => { S.notesOnOpen = sw.value === "off" ? false : sw.value === "shop" ? "shop" : true; saveSettings(); };
}
window.notesOpen = renderPage;

// ---------- when Moonbase opens: the notes fill the whole screen, on plain yellow, until you close them ----------
// The pinned notes, or all of them when none is pinned; you can write in them right there.
window.notesOnStart = function () {
  const list = notes(), show = list.some((n) => n.pinned) ? list.filter((n) => n.pinned) : list;
  if (S.notesOnOpen === "shop") { setTimeout(() => window.shopFull(), S.intro ? 3300 : 50); return; }
  if (S.notesOnOpen === false || !show.length) return;
  const full = document.createElement("div"); full.className = "notes-full"; full.setAttribute("role", "dialog"); full.setAttribute("aria-label", "Your notes");
  full.innerHTML = `<div class="nf-head"><h1>Your notes</h1><span style="flex:1"></span><button class="nf-btn" type="button" data-a="new">+ New note</button><button class="nf-btn" type="button" data-a="open">All notes</button><button class="nf-btn nf-go" type="button" data-a="x">Continue</button></div><div class="nf-grid"></div>`;
  const grid = full.querySelector(".nf-grid");
  const draw = () => { grid.innerHTML = ""; for (const n of (notes().some((x) => x.pinned) ? notes().filter((x) => x.pinned) : notes())) grid.appendChild(noteEl(n, { onChange: () => {} })); };
  draw();
  const close = () => { removeEventListener("keydown", key); full.classList.remove("in"); setTimeout(() => full.remove(), 450); if (document.body.classList.contains("notes-view")) renderPage(); };
  const key = (e) => { if (e.key === "Escape" && !e.target.closest("input, textarea, select")) close(); };
  addEventListener("keydown", key);
  full.querySelector('[data-a="x"]').onclick = close;
  full.querySelector('[data-a="open"]').onclick = () => { close(); setView("notes"); };
  full.querySelector('[data-a="new"]').onclick = () => { const n = make("", "bullets", [""]); n.pinned = true; notes().unshift(n); saveSettings(); draw(); grid.querySelector(".note .note-title")?.focus(); };
  document.body.appendChild(full); setTimeout(() => full.classList.add("in"), S.intro ? 3300 : 50);
};

// ---------- one list full screen, on plain blue: for the shop (the Android app's list notifications open it, #list/<id>) ----------
window.listFull = function (id) {
  const n = notes().find((x) => x.id === id);
  if (!n || n.kind === "shopping") return window.shopFull();
  if (!n) { toast("That list isn't here (any more)"); return; }
  document.querySelector(".shop-full")?.remove();
  const full = document.createElement("div"); full.className = "notes-full shop-full"; full.setAttribute("role", "dialog"); full.setAttribute("aria-label", n.title || "List");
  // ticking things off is the default (tap a line); Edit adds, renames and removes
  let editing = false;
  full.innerHTML = `<div class="nf-head"><span style="flex:1"></span><button class="nf-btn" type="button" data-a="edit">Edit</button><button class="nf-btn" type="button" data-a="open">All notes</button><button class="nf-btn nf-go" type="button" data-a="x">Close</button></div><div class="sf-body"></div>`;
  const body = full.querySelector(".sf-body");
  const draw = () => { body.innerHTML = ""; const el = noteEl(n, { edit: editing, onChange: () => {} }); el.querySelectorAll(".note-btn").forEach((b) => { if (/Full screen/.test(b.title)) b.remove(); }); body.appendChild(el); };
  draw();
  full.querySelector('[data-a="edit"]').onclick = (e) => { editing = !editing; e.currentTarget.textContent = editing ? "Done" : "Edit"; draw(); if (editing) body.querySelector(".shop-add")?.focus(); };
  const close = () => { removeEventListener("keydown", key); full.classList.remove("in"); setTimeout(() => full.remove(), 450); if (location.hash.startsWith("#list/")) history.replaceState(null, "", location.pathname + location.search); if (document.body.classList.contains("notes-view")) renderPage(); };
  const key = (e) => { if (e.key === "Escape" && !e.target.closest("input, textarea, select")) close(); };
  addEventListener("keydown", key);
  full.querySelector('[data-a="x"]').onclick = close;
  full.querySelector('[data-a="open"]').onclick = () => { close(); setView("notes"); };
  document.body.appendChild(full); setTimeout(() => full.classList.add("in"), 30);
  try { navigator.wakeLock?.request("screen").catch(() => {}); } catch {}
};

// ---------- the shopping list full screen: plain blue, a white circle per thing; tap ticks it off (it goes to the bottom, crossed
// out), tap again puts it back; hold a line to remove it; "Add" at the bottom ----------
window.shopFull = function () {
  document.querySelector(".shopx")?.remove();
  const sh = shop();
  const full = document.createElement("div"); full.className = "shopx"; full.setAttribute("role", "dialog"); full.setAttribute("aria-label", "Shopping list");
  full.innerHTML = `<button class="shopx-x" type="button" aria-label="Close"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button><ul class="shopx-list"></ul>
    <form class="shopx-add"><span class="shopx-c add"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></span><input placeholder="Add" enterkeyhint="done" autocomplete="off" aria-label="Add to the shopping list"></form>
    <button class="shopx-clear" type="button" hidden>Clear ticked</button>`;
  const ul = full.querySelector(".shopx-list"), clear = full.querySelector(".shopx-clear");
  const changed = () => { sh.updated = Date.now(); saveSettings(); synced(); draw(); };
  const draw = () => {
    ul.innerHTML = "";
    const order = sh.items.filter((x) => x.t && !x.done).concat(sh.items.filter((x) => x.t && x.done));
    for (const it of order) {
      const li = document.createElement("li"); li.className = it.done ? "done" : "";
      li.innerHTML = `<span class="shopx-c"></span><span class="shopx-t"></span>`; li.querySelector(".shopx-t").textContent = it.t;
      let hold = 0, held = false;
      li.onpointerdown = () => { held = false; hold = setTimeout(() => {
        held = true; const i = sh.items.indexOf(it); sh.items.splice(i, 1); changed();
        toast(`Removed “${it.t}”`, { action: "Undo", onAction: () => { sh.items.splice(i, 0, it); changed(); } });
      }, 650); };
      li.onpointerup = li.onpointerleave = li.onpointercancel = () => clearTimeout(hold);
      li.onclick = () => { if (held) return; it.done = !it.done; changed(); };
      ul.appendChild(li);
    }
    if (!order.length) ul.innerHTML = '<li class="empty">Nothing on the list. Add something below, or ask the AI: “put milk on my shopping list”.</li>';
    clear.hidden = !sh.items.some((x) => x.done);
  };
  draw();
  const inp = full.querySelector(".shopx-add input");
  full.querySelector(".shopx-add").onsubmit = (e) => { e.preventDefault(); const t = inp.value.trim(); if (!t) return; if (!sh.items.some((x) => !x.done && sameText(x.t, t))) sh.items.push({ t }); inp.value = ""; changed(); };
  clear.onclick = () => { const was = sh.items.slice(); sh.items = sh.items.filter((x) => !x.done); changed(); toast("Ticked things cleared", { action: "Undo", onAction: () => { sh.items = was; changed(); } }); };
  const close = () => { removeEventListener("keydown", key); full.classList.remove("in"); setTimeout(() => full.remove(), 350); if (/^#(list\/|shopping)/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search); };
  const key = (e) => { if (e.key === "Escape" && e.target !== inp) close(); };
  addEventListener("keydown", key);
  full.querySelector(".shopx-x").onclick = close;
  document.body.appendChild(full); setTimeout(() => full.classList.add("in"), 20);
  try { navigator.wakeLock?.request("screen").catch(() => {}); } catch {}
};

// ---------- the chat tool: the AI reads and changes the notes ----------
function findNote(title) {
  const t = String(title || "").trim().toLowerCase(); if (!t) return null;
  if (/shopping|grocer|einkauf|besorg/i.test(t)) return shop();
  const list = notes();
  return list.find((n) => n.title.trim().toLowerCase() === t) || list.find((n) => n.title.toLowerCase().includes(t) || (n.title && t.includes(n.title.toLowerCase()))) || null;
}
const sameText = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
function notesNow() {
  return [shop()].concat(notes()).map((n) => `- "${n.title || "(untitled)"}" (${n.kind}${n.pinned ? ", pinned" : ""}): ${n.kind === "text" ? JSON.stringify(n.text.slice(0, 400)) : n.items.map((x) => (n.kind === "checklist" || n.kind === "shopping" ? (x.done ? "[x] " : "[ ] ") : "") + x.t).join("; ").slice(0, 600)}`).join("\n") || "(no notes yet)";
}
function applyNoteChanges(changes) {
  const touched = [];
  for (const c of (Array.isArray(changes) ? changes : []).slice(0, 10)) {
    const items = (Array.isArray(c.items) ? c.items : []).map((x) => String(x).trim().slice(0, 300)).filter(Boolean).slice(0, 60);
    const kind = c.kind === "shopping" ? "shopping" : KINDS.some((k) => k[0] === c.kind) ? c.kind : "checklist";
    let n = findNote(c.note);
    if (kind === "shopping" && (c.action === "create" || c.action === "add")) n = shop();
    if (n === shop()) {
      const sh = shop();
      if (c.action === "create" || c.action === "add") for (const t of items) { if (!sh.items.some((x) => !x.done && sameText(x.t, t))) sh.items.push({ t }); }
      else if (c.action === "check" || c.action === "uncheck") { for (const t of items) { const it = sh.items.find((x) => sameText(x.t, t)) || sh.items.find((x) => x.t.toLowerCase().includes(t.toLowerCase())); if (it) it.done = c.action === "check"; } }
      else if (c.action === "remove") sh.items = sh.items.filter((x) => !items.some((t) => sameText(x.t, t) || x.t.toLowerCase().includes(t.toLowerCase())));
      else if (c.action === "replace") sh.items = items.map((t) => ({ t }));
      else if (c.action === "delete_note") sh.items = [];
      sh.updated = Date.now(); if (!touched.includes("shopping")) touched.push("shopping");
      continue;
    }
    if (c.action === "create" || (c.action === "add" && !n)) {
      n = make(String(c.note || "Note").trim().slice(0, 80), kind, kind === "text" ? [] : items, kind === "text" ? items.join("\n") : "");
      notes().unshift(n);
    } else if (!n) continue;
    else if (c.action === "add") { if (n.kind === "text") n.text = (n.text ? n.text + "\n" : "") + items.join("\n"); else n.items.push(...items.map((t) => ({ t }))); }
    else if (c.action === "check" || c.action === "uncheck") { for (const t of items) { const it = n.items.find((x) => sameText(x.t, t)) || n.items.find((x) => x.t.toLowerCase().includes(t.toLowerCase())); if (it) it.done = c.action === "check"; } }
    else if (c.action === "remove") n.items = n.items.filter((x) => !items.some((t) => sameText(x.t, t) || x.t.toLowerCase().includes(t.toLowerCase())));
    else if (c.action === "replace") { if (n.kind === "text") n.text = items.join("\n"); else n.items = items.map((t) => ({ t })); }
    else if (c.action === "delete_note") { notes().splice(notes().indexOf(n), 1); continue; }
    n.updated = Date.now();
    if (!touched.includes(n.id)) touched.push(n.id);
  }
  return touched;
}
window.notesNow = notesNow;
// the lists, for the Android app's notifications: [{ id, title, kind, items: [{ t, done }] }]
window.notesLists = () => shopEntries().concat(notes().map((n) => ({ id: n.id, title: n.title || "Note", kind: n.kind, items: n.kind === "text" ? String(n.text || "").split("\n").filter(Boolean).map((t) => ({ t })) : n.items.filter((x) => x.t).map((x) => ({ t: x.t, done: !!x.done, aisle: n.kind === "shopping" ? aisleName(aisleOf(x.t)) : undefined })) })));
function shopEntries() {
  const sh = shop(), items = sh.items.filter((x) => x.t).map((x) => ({ t: x.t, done: !!x.done, aisle: aisleName(aisleOf(x.t)) }));
  return ["shopping", ...(sh.aliases || [])].map((id) => ({ id, title: "Shopping list", kind: "shopping", items, alias: id !== "shopping" || undefined }));
}
window.notesApply = (changes) => { const ids = applyNoteChanges(changes); saveSettings(); synced(); if (document.body.classList.contains("notes-view")) renderPage(); return ids; };
window.runNotesTool = async function (model, text) {
  const block = { type: "notes", active: true, thinkLabel: "Looking at your notes…", ids: [] };
  await toolAnswer(model, text, block, async ({ ask, history, today }) => {
    const str = { type: "string" };
    const schema = { type: "object", properties: {
      changes: { type: "array", items: { type: "object", properties: {
        action: { type: "string", enum: ["create", "add", "check", "uncheck", "remove", "replace", "delete_note", "show"] },
        note: str, kind: { type: "string", enum: ["shopping", ...KINDS.map((k) => k[0])] }, items: { type: "array", items: str } }, required: ["action", "note", "kind", "items"] } },
      reply: str }, required: ["changes", "reply"] };
    const now = notesNow();
    const sys = `You keep the user's notes. Reply only with JSON. Today is ${today}.
"changes": what to do, in order. Each has "action", "note" (the note's title, exactly as it is for an existing note), "kind" and "items":
- create: a new note with that title, of that "kind" (shopping, bullets, numbers, checklist, letters, roman, priority, or text) and "items" as its lines (for text: the paragraphs). Shopping and grocery lists are "shopping", to-dos are "checklist", steps are "numbers", ranked things "priority".
- add: add "items" to an existing note (create it if it doesn't exist yet: as "shopping" for things to buy, else "checklist").
- check / uncheck: tick off or un-tick the lines in "items" (the text of each line). remove: delete those lines. replace: the note's lines become "items".
- delete_note: delete the whole note (only when the user clearly asks). show: just show that note.
For an existing note "kind" can stay as it is. Asking what is on a note is "show". Never invent notes that don't exist except with create or add.
"reply": a short answer to the user in their language, saying what you did (or what is on the note).
The notes now:
${now}`;
    const user = [history && `The conversation so far:\n${history}`, `Request: ${text}`].filter(Boolean).join("\n\n");
    const r = await ask([{ role: "system", content: sys }, { role: "user", content: user }], schema);
    const touched = applyNoteChanges(r.changes);
    block.ids = touched; saveSettings(); synced();
    if (document.body.classList.contains("notes-view")) renderPage();
    return String(r.reply || "").trim() || (touched.length ? "Done." : "I couldn't find that note.");
  });
};
// the notes the tool touched, as small cards inside the answer (they show the notes as they are now)
window.notesCard = function (b) {
  const w = document.createElement("div"); w.className = "tool-block notes-card";
  if (b.active) { w.innerHTML = '<div class="search-bar active"><span class="spin"></span><span class="q"></span></div>'; w.querySelector(".q").textContent = b.status || b.thinkLabel; return w; }
  if (b.error) { w.innerHTML = '<div class="tool-err"></div>'; w.firstChild.textContent = "Couldn't change the notes: " + b.error; return w; }
  const list = (b.ids || []).map((id) => id === "shopping" ? shop() : notes().find((n) => n.id === id)).filter(Boolean);
  for (const n of list) { const el = noteEl(n, { edit: false }); el.onclick = (e) => { if (!e.target.closest(".mk")) setView("notes"); }; el.title = "Open in Notes"; w.appendChild(el); }
  return w;
};
})();
