"use strict";
// The editor: the list of shortcuts, one shortcut (when, only if, do), screens, data and settings. What a step looks like and needs is
// in catalog.js; Kotlin (window.M, MainActivity.kt) keeps and runs everything.
const $ = (s, r = document) => r.querySelector(s), esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const theme = new URLSearchParams(location.search); document.documentElement.classList.toggle("light", theme.get("theme") === "light");
const J = (s, d) => { try { return JSON.parse(s); } catch { return d; } }, copy = (o) => JSON.parse(JSON.stringify(o)), newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
const P = { plus: "M12 5v14M5 12h14", back: "M15 5l-7 7 7 7", more: "M5 12h.01M12 12h.01M19 12h.01", up: "M6 15l6-6 6 6", down: "M6 9l6 6 6-6", play: "M8 5l11 7-11 7z", stop: "M7 7h10v10H7z", trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13", right: "M9 5l7 7-7 7", Show: "M4 6h16v10H9l-4 4z", Phone: "M8 3h8v18H8zM11 18h2", Open: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6", Data: "M5 6h14M5 12h14M5 18h9", Order: "M6 4v8a4 4 0 004 4h8M15 13l3 3-3 3", PC: "M3 5h18v11H3zM9 20h6",
  Time: "M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z", "Where I am": "M12 21s7-6 7-11a7 7 0 10-14 0c0 5 7 11 7 11zM12 8a2 2 0 100 4 2 2 0 000-4z", Apps: "M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z", Connections: "M4 9a12 12 0 0116 0M7 13a7 7 0 0110 0M12 17h.01", "Touch and movement": "M9 12V5a2 2 0 014 0v6l5 1v4l-2 5h-6l-4-6z", More: "M6 9l6 6 6-6",
  list: "M5 5h6v6H5zM13 5h6v6h-6zM5 13h6v6H5zM13 13h6v6h-6z", screens: "M4 5h16v14H4zM4 10h16M10 10v9", data: "M5 6h14M5 12h14M5 18h9", set: "M4 8h10M18 8h2M4 16h2M10 16h10M16 6v4M8 14v4", var: "M9 5c-3 0-1 6-4 7 3 1 1 7 4 7M15 5c3 0 1 6 4 7-3 1-1 7-4 7" };
const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n] || P.more}"/></svg>`;
const GC = { Show: "#7048E8", Phone: "#1971C2", Open: "#0B7285", Data: "#C2410C", Order: "#5C636B", PC: "#364FC7", Time: "#C2410C", "Where I am": "#2B8A3E", Apps: "#0B7285", Connections: "#1971C2", "Touch and movement": "#7048E8", More: "#5C636B" };
const badge = (g) => `<span class="gd" style="background:${GC[g] || "#555"}">${icon(g)}</span>`;
const COLORS = ["#3B5BDB", "#1971C2", "#0B7285", "#2B8A3E", "#C2410C", "#E03131", "#C2255C", "#862E9C", "#5F3DC4", "#495057"];
const EMOJI = "⚡🏠🚗🌙☀️⏰🔔🔕🔋🔦📷🎵🎧📍🛒🍵☕🍽️💊💧🏃🚴🛏️📚💼🖥️💡🔒🔑📞💬✉️📅📝✅❌⚠️❤️⭐🎉🎬🎮🐶🌧️❄️🔥✈️🚆🅿️🤫🪫🧺🧹👋";
const emojis = (() => { const s = new Intl.Segmenter("en", { granularity: "grapheme" }); return [...s.segment(EMOJI)].map((x) => x.segment); })();

let db = J(M.db(), { flows: [], screens: [], places: [], tiles: ["", "", "", ""] }), tab = "list", ok = J(M.allowed(), {}), phone = J(M.phone(), {}), run = [], pcItems = null, apps = null;
const stack = [];                                                                    // open sheets: { el, draw, back }
const appsList = () => apps || (apps = J(M.apps(), []));
const by = (l, id) => (l || []).find((x) => x.id === id);
const X = { app: (id) => id ? (by(appsList(), id) || {}).name || id : "an app", flow: (id) => (by(db.flows, id) || {}).name ? `“${by(db.flows, id).name}”` : "a shortcut", place: (id) => (by(db.places, id) || {}).name || "a place", screen: (id) => (by(db.screens, id) || {}).name ? `“${by(db.screens, id).name}”` : "a screen" };
const save = () => { const e = M.save(JSON.stringify(db)); if (e) toast("Couldn't save: " + e); };
let toastT; function toast(t) { let e = $(".toast"); if (!e) { e = document.createElement("div"); e.className = "toast"; e.setAttribute("role", "status"); document.body.append(e); } e.textContent = t; clearTimeout(toastT); toastT = setTimeout(() => e.remove(), 3200); }
const line = (list, key, o) => { const e = list[o[key] || "val"]; return e ? e.s(o, X) : "Unknown: update the app"; };
const sw = (on, attr, label) => `<label class="sw"><input type="checkbox" ${on ? "checked" : ""} ${attr} aria-label="${esc(label)}"><i></i></label>`;

// ---------- sheets ----------
function sheet(title, draw, o = {}) {
  const e = document.createElement("section"); e.className = "sheet"; e.setAttribute("role", "dialog"); e.setAttribute("aria-label", title);
  e.innerHTML = `<header><button class="ic" data-x="close" aria-label="Back">${icon("back")}</button><h1></h1><span class="hx" style="display:flex"></span></header><div class="in"></div>`; $("h1", e).textContent = title; $("#sheets").append(e);
  const s = { el: e, body: $(".in", e), hx: $(".hx", e), draw: () => { const y = s.body.scrollTop; draw(s); s.body.scrollTop = y; }, done: o.done }; stack.push(s); $('[data-x="close"]', e).onclick = () => pop(s); s.draw(); return s;
}
function pop(s) { const i = stack.indexOf(s); if (i < 0) return; for (const x of stack.splice(i)) { x.el.remove(); if (x.done) x.done(); } if (stack.length) stack[stack.length - 1].draw(); else paint(); }
function choose(title, list, cb, o = {}) {                                             // list: [value, name, small, iconHtml, group]
  const e = document.createElement("div"); e.className = "ask"; const long = list.length > 12;
  e.innerHTML = `<div role="dialog" aria-label="${esc(title)}"><h3>${esc(title)}</h3>${o.text ? `<div class="p">${esc(o.text)}</div>` : ""}${long ? '<input class="in1" placeholder="Search" aria-label="Search">' : ""}<div class="l"></div></div>`;
  const draw = (q) => { let g = ""; $(".l", e).innerHTML = list.map(([v, n, small, ic, gr], i) => { if (q && !(n + " " + (small || "") + " " + (gr || "")).toLowerCase().includes(q)) return ""; const h = gr && gr !== g ? `<h2>${esc(g = gr)}</h2>` : ""; return `${h}<button class="row" data-i="${i}">${ic || ""}<span class="t"><b>${esc(n)}</b>${small ? `<small>${esc(small)}</small>` : ""}</span></button>`; }).join("") || '<div class="p">Nothing found.</div>'; };
  draw(""); const inp = $("input", e); if (inp) inp.oninput = () => draw(inp.value.trim().toLowerCase());
  const s = { el: e, draw() {} }; stack.push(s); e.onclick = (ev) => { const b = ev.target.closest("[data-i]"); if (b) { const v = list[b.dataset.i][0]; stack.splice(stack.indexOf(s), 1); e.remove(); cb(v); } else if (ev.target === e) { stack.splice(stack.indexOf(s), 1); e.remove(); } }; $("#sheets").append(e);
}
const sure = (title, text, yes, cb) => choose(title, [[1, yes], [0, "Cancel"]], (v) => v && cb(), { text });
window.back = () => { const s = stack[stack.length - 1]; if (!s) { if (tab !== "list") { tab = "list"; paint(); return true; } return false; } if (s.el.classList.contains("ask")) { stack.pop(); s.el.remove(); } else pop(s); return true; };

// ---------- fields ----------
const VARS = { time: "The time", date: "Today", weekday: "Day of the week", battery: "Battery, percent", charging: "Charging, true or false", place: "Place I am at", lat: "Latitude", lon: "Longitude", wifi: "Wi-Fi name", network: "wifi, mobile or none", app_name: "App in front", volume: "Music volume", ringer: "Ring mode", brightness: "Brightness", locked: "Locked, true or false", headphones: "Headphones, true or false", music: "Song", artist: "Artist", steps: "Steps today", light: "Light, lux", event: "Next event", event_start: "When it starts", notif_title: "Last notification's title", notif_text: "Last notification's text", storage_free: "Free storage, GB" };
let context = null;                                                                  // the shortcut being edited: its variables are offered
function varNames() { const n = new Set(Object.keys(J(M.vars(), {}))); if (context) Cat.walk(context.steps, (s) => { for (const k of ["name", "save", "as"]) if (["set", "add", "unset", "ask", "popup", "http", "address", "file", "each"].includes(s.k) && k in s && (k !== "name" || ["set", "add", "unset"].includes(s.k)) && /^[A-Za-z_]\w*$/.test(s[k] || "")) n.add(s[k]); }); return [...n]; }
function trig() { const o = []; for (const t of (context && context.when) || []) o.push(...({ notif: ["trigger_title", "trigger_text", "trigger_app"], share: ["trigger_text"], link: ["trigger_text"], place: ["trigger_name", "trigger_on"], bt: ["trigger_name"], wifi: ["trigger_name"], calendar: ["trigger_title", "trigger_start", "trigger_place"], var: ["trigger_value"], app: ["trigger_app", "trigger_on"] }[t.t] || ["trigger_on"])); return [...new Set(o)]; }
function insertVar(inp, raw) {
  const l = [...trig().map((v) => [v, "{" + v + "}", "From the trigger", "", "Trigger"]), ...varNames().map((v) => [v, "{" + v + "}", "", "", "Variables"]), ...Object.entries(VARS).map(([v, t]) => [v, t, "{" + v + "}", "", "The phone"])];
  if (!raw) l.push(["=", "Work something out", "{= battery * 2}", "", "More"]);
  choose("Put in a value", l, (v) => { const t = v === "=" ? "{=  }" : raw ? v : `{${v}}`, a = inp.selectionStart ?? inp.value.length; inp.value = inp.value.slice(0, a) + t + inp.value.slice(inp.selectionEnd ?? a); inp.dispatchEvent(new Event("input")); inp.focus(); const c = a + (v === "=" ? 3 : t.length); inp.setSelectionRange(c, c); });
}
const grow = (t) => { t.style.height = "auto"; t.style.height = Math.min(260, t.scrollHeight + 2) + "px"; };
function fields(box, list, o, changed) {
  box.innerHTML = ""; const again = () => { changed(); fields(box, list, o, changed); };
  for (const [k, kind, label, m = {}] of list) {
    if (kind === "hidden" || (m.show && !m.show(o))) continue;
    const f = document.createElement("div"); f.className = "f"; box.append(f); const id = "f" + newId(), val = o[k] === undefined ? (m.d === undefined ? "" : m.d) : o[k], put = (v) => { o[k] = v; changed(); };
    const lab = label ? `<label for="${id}">${esc(label)}</label>` : "", pickBtn = (text, ph) => `${lab}<button class="in1" id="${id}"><span class="${text ? "" : "ph"}">${esc(text || ph)}</span>${icon("right")}</button>`;
    if (kind === "text" || kind === "long") {
      f.innerHTML = `${lab}<div class="line"><textarea class="in1" id="${id}" rows="${kind === "long" ? 2 : 1}" placeholder="${esc(m.ph || "")}" autocapitalize="${kind === "long" ? "sentences" : "off"}" spellcheck="false"></textarea><button class="ic soft" aria-label="Put in a value">${icon("var")}</button></div>`;
      const t = $("textarea", f); t.value = val; t.oninput = () => { if (kind === "text" && t.value.includes("\n")) t.value = t.value.replace(/\n/g, " "); put(t.value); grow(t); }; setTimeout(() => grow(t)); $("button", f).onclick = () => insertVar(t, m.raw);
    } else if (kind === "num") { f.innerHTML = `${lab}<input class="in1" id="${id}" inputmode="numeric" value="${esc(val)}">`; const i = $("input", f); i.oninput = () => { const n = parseFloat(i.value.replace(",", ".")); if (/^\s*\{/.test(i.value)) put(i.value.trim()); else if (isFinite(n)) put(Math.max(m.min ?? -1e9, Math.min(m.max ?? 1e9, n))); }; i.onblur = () => { i.value = o[k] ?? val; }; }
    else if (kind === "time" || kind === "date") { f.innerHTML = `${lab}<input class="in1" id="${id}" type="${kind}" value="${esc(val)}">`; $("input", f).oninput = (e) => put(e.target.value); }
    else if (kind === "bool") { f.innerHTML = `<div class="line" style="align-items:center"><span style="flex:1">${esc(label)}</span>${sw(!!val, "", label)}</div>`; $("input", f).onchange = (e) => put(e.target.checked); }
    else if (kind === "pick") { const l = Object.entries(m.o); if (l.length > 9) { f.innerHTML = pickBtn(m.o[val], "Choose"); $("button", f).onclick = () => choose(label || "Choose", l, (v) => { o[k] = v; again(); }); } else { f.innerHTML = `${label ? `<div class="l">${esc(label)}</div>` : ""}<div class="pick" role="group" aria-label="${esc(label || "Choose")}">${l.map(([v, n]) => `<button data-v="${esc(v)}" class="${String(val) === v ? "on" : ""}" aria-pressed="${String(val) === v}">${esc(n)}</button>`).join("")}</div>`; f.onclick = (e) => { const b = e.target.closest("[data-v]"); if (b) { o[k] = b.dataset.v; again(); } }; } }
    else if (kind === "days") { const a = Array.isArray(val) && val.length ? val : [0, 1, 2, 3, 4, 5, 6]; f.innerHTML = `<div class="l">${esc(label)}</div><div class="pick d">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button data-d="${d}" class="${a.includes(d) ? "on" : ""}" aria-pressed="${a.includes(d)}">${Cat.DAYS[d]}</button>`).join("")}</div>`; f.onclick = (e) => { const b = e.target.closest("[data-d]"); if (!b) return; const d = +b.dataset.d, n = a.includes(d) ? a.filter((x) => x !== d) : a.concat(d); if (n.length) { o[k] = n.sort(); again(); } }; }
    else if (kind === "color") { f.innerHTML = `<div class="l">${esc(label)}</div><div class="cols">${COLORS.map((c, i) => `<button data-c="${c}" style="background:${c}" class="${val === c ? "on" : ""}" aria-label="Colour ${i + 1}"></button>`).join("")}</div>`; f.onclick = (e) => { const b = e.target.closest("[data-c]"); if (b) { o[k] = o[k] === b.dataset.c ? "" : b.dataset.c; again(); } }; }
    else if (kind === "emoji") { f.innerHTML = `${lab}<div class="line"><button class="in1" id="${id}" style="width:auto;font-size:22px">${esc(val || "None")}</button></div>`; $("button", f).onclick = () => pickEmoji((v) => { o[k] = v; again(); }); }
    else if (kind === "var") { f.innerHTML = `${lab}<div class="line"><input class="in1" id="${id}" value="${esc(val)}" autocapitalize="off" spellcheck="false" placeholder="a name"><button class="ic soft" aria-label="Choose a variable">${icon("var")}</button></div><div class="bad" style="font-size:13px" hidden>Letters, digits and _ only</div>`; const i = $("input", f); i.oninput = () => { const v = i.value.trim().replace(/^\{|\}$/g, ""); $(".bad", f).hidden = !v || /^[A-Za-z_]\w{0,40}$/.test(v); put(v); }; $("button", f).onclick = () => choose("Variable", varNames().map((v) => [v, v]).concat([["", "A new one"]]), (v) => { if (v) { o[k] = v; again(); } else i.focus(); }); }
    else if (kind === "app") { f.innerHTML = pickBtn(val ? X.app(val) : "", m.any || "Choose an app"); $("button", f).onclick = () => choose("Which app?", (m.any ? [["", m.any[0].toUpperCase() + m.any.slice(1)]] : []).concat(appsList().map((a) => [a.id, a.name])), (v) => { o[k] = v; again(); }); }
    else if (kind === "flow") { f.innerHTML = pickBtn(val ? X.flow(val) : "", m.any || "Choose a shortcut"); $("button", f).onclick = () => choose(label, (m.any ? [["", m.any[0].toUpperCase() + m.any.slice(1)]] : []).concat(db.flows.filter((x) => !context || x.id !== context.id || m.any).map((x) => [x.id, (x.icon || "⚡") + " " + x.name])), (v) => { o[k] = v; again(); }); }
    else if (kind === "screen") { f.innerHTML = pickBtn(val ? X.screen(val) : "", "Choose a screen"); $("button", f).onclick = () => choose("Which screen?", db.screens.map((x) => [x.id, x.name]).concat([["+", "Make a new screen"]]), (v) => { if (v === "+") newScreen((x) => { o[k] = x.id; again(); }); else { o[k] = v; again(); } }); }
    else if (kind === "place") { f.innerHTML = pickBtn(val ? X.place(val) : "", "Choose a place"); $("button", f).onclick = () => choose("Which place?", db.places.map((x) => [x.id, x.name]).concat([["+", "Add a place"]]), (v) => { if (v === "+") editPlace(null, (x) => { o[k] = x.id; again(); }); else { o[k] = v; again(); } }); }
    else if (kind === "nfc") { f.innerHTML = `${lab}<button class="in1" id="${id}"><span class="${val ? "" : "ph"}">${val ? "Tag …" + esc(val.slice(-6)) : "Tap here, then hold the tag to the phone"}</span></button>`; $("button", f).onclick = () => { if (!phone.nfc) return toast("This phone has no NFC, or it is off"); waiting.nfc = (t) => { o[k] = t; toast("Tag read"); again(); }; M.nfc(); $("button", f).textContent = "Hold the tag to the back of the phone…"; }; }
    else if (kind === "pcflow") { f.innerHTML = pickBtn(o.name || "", "Choose"); $("button", f).onclick = () => { toast("Asking the PC…"); waiting.pclist = (r) => { if (r.error) return toast(r.error); if (!r.items.length) return toast("The PC has no shortcuts yet"); choose("Which one?", r.items.map((x) => [x, x.name]), (x) => { o[k] = x.id; o.name = x.name; again(); }); }; M.pcList(); }; }
    else if (kind === "conds") { f.innerHTML = `<div class="l">${esc(label)}</div><div></div>`; condList(f.lastChild, o[k] || (o[k] = []), changed); }
    else if (kind === "buttons") { const l = o[k] || (o[k] = []); f.innerHTML = `<div class="l">${esc(label)}</div>` + l.map((b, i) => `<div class="line" style="margin-bottom:8px"><input class="in1" data-i="${i}" value="${esc(b.text)}" placeholder="Text" aria-label="Button ${i + 1}"><button class="btn" data-r="${i}" style="min-height:48px;max-width:45%;overflow:hidden">${b.flow ? esc(X.flow(b.flow)) : "Only closes"}</button><button class="ic" data-x="${i}" aria-label="Remove button">${icon("trash")}</button></div>`).join("") + (l.length < m.max ? `<button class="plus" data-p>${icon("plus")}Add a button</button>` : "");
      f.oninput = (e) => { if (e.target.dataset.i) { l[e.target.dataset.i].text = e.target.value; changed(); } }; f.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if ("p" in b.dataset) { l.push({ text: "" }); again(); } else if (b.dataset.x) { l.splice(b.dataset.x, 1); again(); } else if (b.dataset.r) choose("A tap on it", [["", "Only closes"]].concat(db.flows.map((x) => [x.id, "Runs " + x.name])), (v) => { l[b.dataset.r].flow = v; again(); }); }; }
  }
}
function pickEmoji(cb) { const e = document.createElement("div"); e.className = "ask"; e.innerHTML = `<div role="dialog" aria-label="Picture"><h3>Picture</h3><input class="in1" placeholder="Type any emoji" aria-label="Type any emoji"><div class="pick" style="margin-top:12px">${["", ...emojis].map((x) => `<button data-e="${x}" style="font-size:${x ? 22 : 15}px;padding:0 10px">${x || "None"}</button>`).join("")}</div></div>`; const s = { el: e, draw() {} }, end = (v) => { stack.splice(stack.indexOf(s), 1); e.remove(); if (v !== undefined) cb(v); }; stack.push(s); $("input", e).onchange = (ev) => end([...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(ev.target.value.trim())].slice(0, 1).map((x) => x.segment).join("")); e.onclick = (ev) => { const b = ev.target.closest("[data-e]"); if (b) end(b.dataset.e); else if (ev.target === e) end(); }; $("#sheets").append(e); }
function condList(box, l, changed) {
  box.innerHTML = l.map((c, i) => `<div class="step"><button class="t" data-i="${i}"><b>${esc(line(Cat.cond, "c", c))}</b></button><button class="mv" data-x="${i}" aria-label="Remove">${icon("trash")}</button></div>`).join("") + `<button class="plus" data-p>${icon("plus")}Add a condition</button>`;
  const again = () => { changed(); condList(box, l, changed); };
  box.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; e.stopPropagation(); if (b.dataset.x) { l.splice(b.dataset.x, 1); again(); } else if ("p" in b.dataset) choose("Condition", Object.entries(Cat.cond).map(([k, v]) => [k, v.n]), (k) => { const c = Cat.make(Cat.cond, k, "c"); l.push(c); changed(); editOne(Cat.cond, "c", c, again); }); else editOne(Cat.cond, "c", l[b.dataset.i], again); };
}

// ---------- what Android has to allow ----------
const needBox = (list) => list.filter((n) => ok[n] === false).map((n) => `<div class="warnbox"><div class="t">Allow “${esc(Cat.NEED[n][0])}”<small>${esc(Cat.NEED[n][1])}</small></div><button class="btn main" data-allow="${n}">Allow</button></div>`).join("");
const HELP = { usage: "In the list that opens, tap Moonbase Shortcuts and switch it on.", notifaccess: "Switch on Moonbase Shortcuts in the list. If Android says “Restricted setting”: open the app's info page, tap ⋮ at the top right, then “Allow restricted settings”, and try again.", access: "Under “Downloaded apps” switch on Moonbase Shortcuts. If Android says “Restricted setting”: open the app's info page, tap ⋮ at the top right, then “Allow restricted settings”, and try again.", bglocation: "Choose “Allow all the time”.", overlay: "Tap Moonbase Shortcuts in the list and switch it on.", policy: "Tap Moonbase Shortcuts in the list and allow it." };
function allow(n) {
  if (n === "secure") return choose("System settings", [["c", "Copy the command"], ["", "Close"]], (v) => { if (v) { M.copy("adb shell pm grant " + phone.pkg + " android.permission.WRITE_SECURE_SETTINGS"); toast("Copied"); } }, { text: "Android only gives this from a PC, once: connect the phone by cable with USB debugging on and run: adb shell pm grant " + phone.pkg + " android.permission.WRITE_SECURE_SETTINGS" });
  if (!HELP[n]) return M.allow(n);
  const l = [["go", "Open Android's settings"]]; if (n === "notifaccess" || n === "access") l.push(["info", "Open the app's info page"]); choose(Cat.NEED[n][0], l, (v) => M.allow(v === "info" ? "restricted" : n), { text: HELP[n] });
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-allow]"); if (b) { e.stopPropagation(); allow(b.dataset.allow); } }, true);
window.back2front = () => { ok = J(M.allowed(), ok); phone = J(M.phone(), phone); const s = stack[stack.length - 1]; if (s) { if (!s.el.contains(document.activeElement) || !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) s.draw(); } else paint(); };
const waiting = {}; window.got = (w, j) => { const f = waiting[w]; delete waiting[w]; if (f) f(j); };

// ---------- one trigger, condition, step or item ----------
function editOne(list, key, o, changed) {
  const kind = o[key] || "val", e = list[kind]; if (!e) return toast("This version doesn't know it. Update the app.");
  const isStep = list === Cat.steps, warn = () => (e.pc && !phone.pcset ? `<div class="warnbox"><div class="t">Your PC isn't connected yet<small>Settings, Your PC</small></div><button class="btn main" data-pc>Connect</button></div>` : "") + needBox(Cat.needs(e, o));
  let more = false;
  sheet(e.n, (s) => {
    s.body.innerHTML = `<div class="w"></div>${e.h ? `<div class="p">${esc(e.h)}</div>` : ""}<div class="fs"></div>${kind === "link" && context ? `<div class="acts"><button class="btn" data-link>Copy the link</button></div>` : ""}<div class="mr"></div>`;
    const W = () => { $(".w", s.body).innerHTML = warn(); }; W();
    const main = e.f.filter((f) => !(f[3] && f[3].more)), extra = e.f.filter((f) => f[3] && f[3].more).concat(isStep && !["note", "stop"].includes(kind) ? [["go", "bool", "Go on if this step fails"], ["off", "bool", "Skip this step for now"]] : list === Cat.when ? [["off", "bool", "Switch this trigger off for now"]] : []);
    fields($(".fs", s.body), main, o, () => { changed(); W(); });
    const mr = $(".mr", s.body), drawMore = () => { if (!extra.length) return; if (more) fields(mr, extra, o, changed); else { mr.innerHTML = '<button class="plus" style="color:var(--muted)">More</button>'; mr.firstChild.onclick = () => { more = true; drawMore(); }; } }; drawMore();
    if (!e.f.length && !extra.length) s.body.insertAdjacentHTML("beforeend", '<div class="p">Nothing to set here.</div>');
    s.body.onclick = (ev) => { if (ev.target.closest("[data-pc]")) connectPc(); if (ev.target.closest("[data-link]")) { M.copy(M.link(context.id)); toast("Copied. Anyone with this link on your phone can start it."); } };
  }, { done: changed });
}
const picker = (list, title, cb) => { const o = ["Show", "Phone", "Open", "Data", "Order", "PC"]; let l = Object.entries(list).map(([k, v]) => [k, v.n, "", badge(v.g), v.g]); if (list === Cat.steps) l = l.sort((a, b) => o.indexOf(a[4]) - o.indexOf(b[4])); choose(title, l, cb); };

// ---------- a shortcut ----------
function stepRows(l, path) { return l.map((s, i) => { const e = Cat.steps[s.k] || { n: "?", g: "More" }, p = path + i, conds = s.conds && ["if", "while", "until"].includes(s.k) ? s.conds.map((c) => line(Cat.cond, "c", c)).join(s.any ? " or " : " and ") || "…" : ""; const blocks = (e.blocks || []).map(([b, n]) => `<div class="block"><div class="l">${n}</div>${stepRows(s[b] || [], p + "." + b + ".")}<button class="plus" data-add="${p}.${b}">${icon("plus")}Add a step</button></div>`).join("");
  return `<div class="step ${s.off ? "off" : ""}">${badge(e.g)}<button class="t" data-ed="${p}"><b>${esc(Cat.steps[s.k] ? line(Cat.steps, "k", s) : "Unknown step: update the app")}${conds ? " " + esc(conds) : ""}</b></button><button class="mv" data-up="${p}" ${i ? "" : "disabled"} aria-label="Move up">${icon("up")}</button><button class="mv" data-dn="${p}" ${i < l.length - 1 ? "" : "disabled"} aria-label="Move down">${icon("down")}</button><button class="mv" data-mo="${p}" aria-label="More for this step">${icon("more")}</button></div>${blocks}`; }).join(""); }
function at(root, p) { const a = p.split("."); let l = root; for (let i = 0; i < a.length - 1; i += 2) l = l[a[i]][a[i + 1]]; return [l, +a[a.length - 1]]; }
let clip = null;
function editFlow(f) {
  const before = context; context = f; f.when = f.when || []; f.steps = f.steps || []; f.only = f.only || [];
  let t; const changed = () => { clearTimeout(t); t = setTimeout(save, 400); }, now = () => { clearTimeout(t); save(); };
  sheet("Shortcut", (s) => {
    const need = Cat.needsOf(f), pc = (() => { let n = false; Cat.walk(f.steps, (x) => { if ((Cat.steps[x.k] || {}).pc) n = true; }); return n; })(), auto = f.when.length > 0;
    s.hx.innerHTML = `<button class="btn main" data-a="run">${icon("play")}Run</button><button class="ic" data-a="menu" aria-label="More">${icon("more")}</button>`;
    s.body.innerHTML = `<div class="line" style="display:flex;gap:10px;margin-top:6px"><button class="ic" data-a="icon" style="width:52px;height:52px;border-radius:16px;font-size:24px;background:${esc(/^#\w{6}$/.test(f.color) ? f.color : COLORS[0])}" aria-label="Picture and colour">${esc(f.icon || "⚡")}</button><input class="in1" id="nm" value="${esc(f.name)}" placeholder="Name" aria-label="Name"></div>
      ${needBox(need)}${auto && need.length + f.when.length && ok.battery === false ? needBox(["battery"]) : ""}${pc && !phone.pcset ? `<div class="warnbox"><div class="t">Your PC isn't connected yet</div><button class="btn main" data-a="pc">Connect</button></div>` : ""}
      <h2>When</h2>${auto ? "" : '<div class="p">Only when you start it yourself. Add a trigger to let it start alone.</div>'}${f.when.map((w, i) => `<div class="step ${w.off ? "off" : ""}">${badge((Cat.when[w.t] || {}).g)}<button class="t" data-w="${i}"><b>${esc(line(Cat.when, "t", w))}</b>${w.off ? "<small>Switched off. Tap to change.</small>" : ""}</button><button class="mv" data-wx="${i}" aria-label="Remove">${icon("trash")}</button></div>`).join("")}<button class="plus" data-a="when">${icon("plus")}Add a trigger</button>
      ${auto ? `<h2>Only if</h2><div class="cl"></div>${f.only.length > 1 ? `<div class="row"><span class="t">One of them is enough</span>${sw(f.any, 'data-any', "One of them is enough")}</div>` : ""}` : ""}
      <h2>Do</h2>${stepRows(f.steps, "")}<button class="plus" data-add="">${icon("plus")}Add a step</button>
      ${clip ? `<button class="plus" data-a="paste">${icon("plus")}Paste “${esc(Cat.cut(line(Cat.steps, "k", clip), 30))}”</button>` : ""}`;
    if (auto) condList($(".cl", s.body), f.only, () => { now(); });
    $("#nm", s.body).oninput = (e) => { f.name = e.target.value; changed(); };
    const any = $("[data-any]", s.body); if (any) any.onchange = () => { f.any = any.checked; now(); };
    const addTo = (list) => picker(Cat.steps, "Add a step", (k) => { const x = Cat.make(Cat.steps, k, "k"); list.push(x); now(); s.draw(); if (Cat.steps[k].f.length) editOne(Cat.steps, "k", x, changed); });
    s.el.onclick = (e) => {
      const b = e.target.closest("button"); if (!b || b.closest(".cl")) return; const d = b.dataset;
      if (d.a === "run") { now(); M.run(f.id); toast("Started"); setTimeout(paintRun, 300); }
      else if (d.a === "menu") flowMenu(f, s); else if (d.a === "pc") connectPc();
      else if (d.a === "icon") lookOf(f, () => { now(); s.draw(); });
      else if (d.a === "when") picker(Cat.when, "What should start it?", (k) => { const w = Cat.make(Cat.when, k, "t"); f.when.push(w); now(); s.draw(); if (Cat.when[k].f.length || k === "link") editOne(Cat.when, "t", w, changed); });
      else if (d.a === "paste") { f.steps.push(copy(clip)); clip = null; now(); s.draw(); }
      else if (d.w) editOne(Cat.when, "t", f.when[d.w], changed); else if (d.wx) { f.when.splice(d.wx, 1); now(); s.draw(); }
      else if ("add" in d) { if (!d.add) addTo(f.steps); else { const i = d.add.lastIndexOf("."), [l, n] = at(f.steps, d.add.slice(0, i)), k = d.add.slice(i + 1); addTo(l[n][k] || (l[n][k] = [])); } }
      else if (d.ed) { const [l, i] = at(f.steps, d.ed); editOne(Cat.steps, "k", l[i], changed); }
      else if (d.up || d.dn) { const [l, i] = at(f.steps, d.up || d.dn), j = i + (d.up ? -1 : 1); [l[i], l[j]] = [l[j], l[i]]; now(); s.draw(); }
      else if (d.mo) { const [l, i] = at(f.steps, d.mo); choose("This step", [["dup", "Copy it below"], ["clip", "Take it out to paste elsewhere"], ["off", l[i].off ? "Use it again" : "Skip it for now"], ["del", "Delete"]], (v) => { if (v === "dup") l.splice(i + 1, 0, copy(l[i])); if (v === "clip") clip = l.splice(i, 1)[0]; if (v === "off") l[i].off = !l[i].off; if (v === "del") l.splice(i, 1); now(); s.draw(); }); }
    };
  }, { done: () => { now(); context = before; } });
}
function lookOf(f, cb) { const o = { icon: f.icon, color: f.color }; sheet("Picture and colour", (s) => { s.body.innerHTML = "<div></div>"; fields(s.body.firstChild, [["icon", "emoji", "Picture"], ["color", "color", "Colour"]], f, cb); }); return o; }
function flowMenu(f, s) {
  choose(f.name || "Shortcut", [["star", f.star ? "Not first any more" : "Show first"], ["pin", "Put on the home screen"], ["tile", "Use as a quick tile"], ["link", "Copy its secret link"], ["again", f.again === "restart" ? "If started again: ignore it" : "If started again: begin anew", "Now: " + (f.again === "restart" ? "begins anew" : "ignored while it runs")], ["hide", f.hide ? "Show in widgets" : "Hide in widgets"], ["dup", "Copy"], ["exp", "Save as a file"], ["del", "Delete"]], (v) => {
    if (v === "star") f.star = !f.star; if (v === "hide") f.hide = !f.hide; if (v === "again") f.again = f.again === "restart" ? "" : "restart";
    if (v === "pin") { save(); M.pin(f.id); } if (v === "link") { M.copy(M.link(f.id)); toast("Copied. Treat it like a password."); } if (v === "exp") M.export((f.name || "shortcut").replace(/[^\w äöüß-]/gi, "") + ".json", JSON.stringify({ app: "moonbase-shortcuts", flows: [f], screens: db.screens.filter((x) => JSON.stringify(f).includes(x.id)), places: [] }, null, 1));
    if (v === "tile") choose("Which tile?", db.tiles.map((t, i) => [i, "Tile " + (i + 1), t ? "Now " + X.flow(t) : "Free"]), (i) => { db.tiles[i] = f.id; save(); if (phone.sdk >= 33) M.addTile(i); else toast("Now add “Shortcut " + (i + 1) + "” in your quick settings"); });
    if (v === "dup") { const c = copy(f); c.id = newId(); c.name = f.name + " 2"; c.on = false; db.flows.push(c); toast("Copied. The copy is switched off."); }
    if (v === "del") return sure("Delete “" + f.name + "”?", "It can't be brought back.", "Delete", () => { db.flows = db.flows.filter((x) => x !== f); db.tiles = db.tiles.map((t) => (t === f.id ? "" : t)); if (s) pop(s); save(); paint(); });
    save(); if (s) s.draw(); else paint();
  });
}
function newFlow() {
  sheet("New shortcut", (s) => {
    s.body.innerHTML = `<button class="btn main wide" data-n>${icon("plus")}Start with nothing</button><h2>Ready-made</h2><div class="p">Take one and change it as you like.</div>` + READY.map((r, i) => `<button class="row" data-i="${i}"><span style="font-size:24px;width:34px">${r.icon}</span><span class="t"><b>${esc(r.name)}</b><small>${esc(r.about)}</small></span></button>`).join("");
    s.body.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; const f = "n" in b.dataset ? { name: "New shortcut", icon: "⚡", color: COLORS[db.flows.length % COLORS.length], when: [], steps: [] } : copy(READY[b.dataset.i]); delete f.about; delete f.pc; f.id = newId(); f.on = true; db.flows.push(f); save(); pop(s); editFlow(f); };
  });
}

// ---------- screens ----------
function newScreen(cb) { const s = { id: newId(), name: "New screen", items: [Cat.make(Cat.items, "text", "k"), Cat.make(Cat.items, "button", "k")] }; db.screens.push(s); save(); editScreen(s, cb); }
function editScreen(d, cb) {
  let t; const changed = () => { clearTimeout(t); t = setTimeout(save, 400); };
  sheet("Screen", (s) => {
    s.hx.innerHTML = `<button class="btn main" data-a="show">${icon("play")}Show</button><button class="ic" data-a="menu" aria-label="More">${icon("more")}</button>`;
    s.body.innerHTML = `<div class="f"><input class="in1" value="${esc(d.name)}" aria-label="Name" id="sn"></div><div class="phone"></div><h2>Parts</h2>${d.items.map((it, i) => { const e = Cat.items[it.k] || { n: "?" }; return `<div class="step"><button class="t" data-i="${i}"><b>${esc(e.n)}</b><small>${esc(Cat.cut(it.text || it.list || it.url || ""))}</small></button><button class="mv" data-up="${i}" ${i ? "" : "disabled"} aria-label="Move up">${icon("up")}</button><button class="mv" data-dn="${i}" ${i < d.items.length - 1 ? "" : "disabled"} aria-label="Move down">${icon("down")}</button><button class="mv" data-x="${i}" aria-label="Delete">${icon("trash")}</button></div>`; }).join("")}<button class="plus" data-a="add">${icon("plus")}Add a part</button><h2>Look</h2><div class="look"></div>`;
    const ph = $(".phone", s.body); ph.append(View.screen(d, { fill: (l) => l.map((x) => M.fill(x)), set() {}, run() { toast("In the preview nothing runs"); }, close() {} }).grid); if (/^#\w{6}$/.test(d.color || "")) { ph.style.background = d.color; ph.style.color = "#fff"; }
    fields($(".look", s.body), [["color", "color", "Background (full screen)"]], d, () => { changed(); setTimeout(() => s.draw()); });
    $("#sn", s.body).oninput = (e) => { d.name = e.target.value; changed(); };
    s.el.onclick = (e) => { const b = e.target.closest("button"); if (!b || b.closest(".phone") || b.closest(".look")) return; const x = b.dataset, l = d.items, mv = (i, j) => { [l[i], l[j]] = [l[j], l[i]]; changed(); s.draw(); };
      if (x.a === "show") { save(); choose("Show it as", [["full", "Full screen"], ["popup", "Pop-up"], ["float", "Floating"]], (v) => { if (v !== "full" && !ok.overlay) return allow("overlay"); M.showScreen(JSON.stringify(d), v); }); }
      else if (x.a === "menu") choose(d.name, [["flow", "Make a shortcut that opens it"], ["dup", "Copy"], ["del", "Delete"]], (v) => { if (v === "del") return sure("Delete “" + d.name + "”?", "It can't be brought back.", "Delete", () => { db.screens = db.screens.filter((q) => q !== d); pop(s); save(); paint(); }); if (v === "dup") { const c = copy(d); c.id = newId(); c.name += " 2"; db.screens.push(c); save(); toast("Copied"); } if (v === "flow") { const f = { id: newId(), name: d.name, icon: "🖼️", color: COLORS[1], on: true, when: [], steps: [{ k: "screen", screen: d.id, as: "full" }] }; db.flows.push(f); save(); toast("Made. It is in your shortcuts."); } });
      else if (x.a === "add") choose("Add a part", Object.entries(Cat.items).map(([k, v]) => [k, v.n]), (k) => { const it = Cat.make(Cat.items, k, "k"); l.push(it); changed(); s.draw(); editOne(Cat.items, "k", it, changed); });
      else if (x.i) editOne(Cat.items, "k", l[x.i], changed); else if (x.up) mv(+x.up, x.up - 1); else if (x.dn) mv(+x.dn, +x.dn + 1); else if (x.x) { l.splice(x.x, 1); changed(); s.draw(); } };
  }, { done: () => { clearTimeout(t); save(); if (cb) cb(d); } });
}

// ---------- places ----------
function editPlace(p, cb) {
  const isNew = !p, o = p ? copy(p) : { id: newId(), name: "", lat: "", lon: "", r: 150 }; let saved = false;
  sheet(isNew ? "Add a place" : "Place", (s) => {
    s.body.innerHTML = `${ok.location === false ? needBox(["location"]) : ""}<div class="f"><label for="pn">Name</label><input class="in1" id="pn" value="${esc(o.name)}" placeholder="Home"></div>${o.shape ? '<div class="p">An area drawn in Moonbase. Change its shape there and copy it again.</div>' : `<button class="btn wide" data-h>${icon("Where I am")}Use where I am now</button><div class="f"><label for="pp">Or its position</label><input class="in1" id="pp" value="${o.lat === "" ? "" : esc(o.lat + ", " + o.lon)}" placeholder="52.51630, 13.37770"><div class="p">In a map app, hold a spot to see these numbers, copy them and paste them here.</div></div><div class="f"><label for="pr">Size: <b id="prv">${o.r} m</b> around it</label><input id="pr" type="range" min="80" max="2000" step="10" value="${o.r}" style="width:100%;height:44px"></div>`}<button class="btn main wide" data-s>Save</button>${isNew ? "" : '<button class="btn red wide" data-d>Delete</button>'}`;
    $("#pn", s.body).oninput = (e) => { o.name = e.target.value; }; const pp = $("#pp", s.body), pr = $("#pr", s.body), read = () => { const m = /(-?\d{1,2}[.,]\d+)\s*[,; ]\s*(-?\d{1,3}[.,]\d+)/.exec(pp.value); if (!m) return false; const a = +m[1].replace(",", "."), b = +m[2].replace(",", "."); if (Math.abs(a) > 90 || Math.abs(b) > 180) return false; o.lat = a; o.lon = b; return true; }; if (pr) pr.oninput = () => { o.r = +pr.value; $("#prv", s.body).textContent = o.r + " m"; };
    s.body.onclick = (e) => { const b = e.target.closest("button"); if (!b) return;
      if ("h" in b.dataset) { if (!ok.location) return allow("location"); b.textContent = "Looking…"; waiting.here = (r) => { if (r.error) toast(r.error); else { o.lat = +r.lat; o.lon = +r.lon; toast("Found, within " + r.acc + " m"); } s.draw(); }; M.locate(); }
      if ("s" in b.dataset) { if (!o.name.trim()) return toast("Give it a name"); if (pp && !read()) return toast("Its position is missing"); if (isNew) db.places.push(o); else Object.assign(p, o); saved = true; save(); pop(s); }
      if ("d" in b.dataset) sure("Delete “" + p.name + "”?", "Shortcuts that use it won't start any more.", "Delete", () => { db.places = db.places.filter((x) => x !== p); save(); pop(s); }); };
  }, { done: () => { if (saved && cb) cb(o); } });
}

// ---------- the PC ----------
function connectPc() {
  sheet("Your PC", (s) => {
    s.body.innerHTML = phone.pcset ? `<div class="row"><span class="t"><b>${esc(phone.pc || "PC")}</b><small>Connected with its code</small></span></div><button class="btn red wide" data-x>Disconnect</button>` : `<div class="p">Enter the 16-character code of your PC. Moonbase shows it on the PC under Settings, Connection. What you send is encrypted, only your PC can read it.</div><div class="f"><input class="in1" placeholder="K7QM-4XPT-9F2C-HW3D" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="Code"></div><button class="btn main wide" data-c>Connect</button>`;
    s.body.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if ("x" in b.dataset) { waiting.pc = () => { phone = J(M.phone(), phone); s.draw(); }; return M.pcSet(""); } b.disabled = true; b.textContent = "Connecting…"; waiting.pc = (r) => { phone = J(M.phone(), phone); if (r.error) toast(r.error); else toast("Connected to " + (r.name || "your PC")); s.draw(); }; M.pcSet($("input", s.body).value || "x"); };
  });
}

// ---------- the four pages ----------
const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : new Date(t).toLocaleDateString([], { day: "numeric", month: "short" }) + " " + new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); };
const missing = (f) => f.on === false || !(f.when || []).length ? [] : Cat.needsOf(f).filter((n) => ok[n] === false);
const PAGES = {
  list() {
    const l = db.flows.slice().sort((a, b) => !!b.star - !!a.star);
    return `<header><h1>Shortcuts</h1><button class="ic fill" data-a="new" aria-label="New shortcut">${icon("plus")}</button></header>` + (l.length ? `<div class="tiles">${l.map((f) => { const m = missing(f), n = (f.when || []).filter((w) => !w.off); return `<div class="tile ${f.on === false ? "dim" : ""} ${run.includes(f.id) ? "run" : ""}" data-f="${esc(f.id)}" role="button" tabindex="0" style="background:${/^#\w{6}$/.test(f.color) ? f.color : COLORS[0]}"><span class="e">${esc(f.icon || "⚡")}</span><button class="more" data-m="${esc(f.id)}" aria-label="Edit ${esc(f.name)}">${icon("more")}</button><span class="nm">${esc(f.name)}</span><span class="sm">${m.length ? "⚠ Something isn't allowed" : f.on === false ? "Off" : n.length ? esc(line(Cat.when, "t", n[0])) + (n.length > 1 ? " +" + (n.length - 1) : "") : "Tap to run"}</span></div>`; }).join("")}</div><div class="p" style="margin-top:16px">Tap to run. The dots open it to change it.</div>` : `<div class="empty"><b>No shortcuts yet</b>Make one yourself or start from a ready-made one.</div><button class="btn main wide" data-a="new">${icon("plus")}New shortcut</button>`);
  },
  screens() { return `<header><h1>Screens</h1><button class="ic fill" data-a="screen" aria-label="New screen">${icon("plus")}</button></header><div class="p">Your own pages with texts, buttons, switches and sliders. A shortcut opens them, full screen or as a pop-up.</div>` + (db.screens.map((s) => `<button class="row" data-s="${esc(s.id)}"><span class="t"><b>${esc(s.name)}</b><small>${s.items.length} parts</small></span>${icon("right")}</button>`).join("") || `<button class="btn main wide" data-a="screen">${icon("plus")}New screen</button>`); },
  data() {
    const v = J(M.vars(), {}), L = J(M.live(), {}), at = J(M.places(), {}), files = J(M.files(), []), log = J(M.log(), []).slice(0, 25);
    return `<header><h1>Data</h1></header><div class="p">All of this stays on your phone unless one of your steps sends it.</div>
      <h2>What ran</h2>${log.map((e) => `<div class="row"><span class="t"><b>${esc(e.flow)}</b><small class="${e.ok ? "" : "bad"}">${esc(ago(e.t))}, ${esc(e.via)}${e.msg ? ": " + esc(e.msg) : ""}</small></span></div>`).join("") || '<div class="p">Nothing yet.</div>'}${log.length ? '<div class="acts"><button class="btn" data-a="clearlog">Clear</button></div>' : ""}
      <h2>Places</h2>${db.places.map((p) => `<button class="row" data-p="${esc(p.id)}"><span class="t"><b>${esc(p.name)}</b><small>${at[p.id] === true ? "You are here" : p.shape ? "Area from Moonbase" : p.r + " m around it"}</small></span>${icon("right")}</button>`).join("")}<button class="plus" data-a="place">${icon("plus")}Add a place</button>${phone.pcset ? `<button class="plus" data-a="pcplaces">${icon("PC")}Copy places from Moonbase</button>` : ""}
      <h2>Variables that are kept</h2>${Object.keys(v).sort().map((k) => `<button class="row" data-v="${esc(k)}"><span class="t"><b>{${esc(k)}}</b><small>${esc(Cat.cut(v[k], 90)) || "empty"}</small></span>${icon("right")}</button>`).join("")}<button class="plus" data-a="var">${icon("plus")}Add a variable</button>
      ${files.length ? `<h2>Files</h2>${files.map((f) => `<div class="row"><span class="t"><b>${esc(f.name)}</b><small>${f.size < 1024 ? f.size + " bytes" : Math.round(f.size / 1024) + " KB"}</small></span></div>`).join("")}` : ""}
      <h2>The phone right now</h2><div class="p">Use any of these in a text, like {battery}.</div>${Object.entries(L).map(([k, x]) => `<div class="row" style="min-height:44px"><span class="t">{${esc(k)}}</span><span class="mono" style="color:var(--muted);text-align:right;max-width:55%">${esc(Cat.cut(x, 80)) || "–"}</span></div>`).join("")}`;
  },
  set() {
    const u = phone.update || {};
    return `<header><h1>Settings</h1></header><h2>Your PC</h2><button class="row" data-a="pc"><span class="t"><b>${phone.pcset ? esc(phone.pc || "PC") : "Connect your PC"}</b><small>${phone.pcset ? "Connected" : "Lets shortcuts control the PC through Moonbase"}</small></span>${icon("right")}</button>
      <h2>What it may do</h2><div class="p">Allow only what your shortcuts need. They tell you when something is missing.</div>${Object.entries(Cat.NEED).map(([k, [n, t]]) => `<div class="row"><span class="t"><b>${esc(n)}</b><small>${esc(t)}</small></span>${ok[k] ? '<span style="color:var(--green)">Allowed</span>' : `<button class="btn" data-allow="${k}">Allow</button>`}</div>`).join("")}
      <h2>Quick tiles</h2><div class="p">Four buttons for the panel you pull down from the top.</div>${db.tiles.map((t, i) => `<button class="row" data-t="${i}"><span class="t"><b>Tile ${i + 1}</b><small>${t && by(db.flows, t) ? esc(by(db.flows, t).name) : "Not set"}</small></span>${icon("right")}</button>`).join("")}
      <h2>Backup</h2><div class="acts"><button class="btn" data-a="exp">Save everything</button><button class="btn" data-a="imp">Load a file</button></div><div class="p">Shortcuts, screens and places. Not the PC's code.</div>
      <h2>Version ${esc(phone.version || "")}</h2><div class="p">${esc(u.note || (u.state === "downloading" ? "Downloading, " + u.progress + " %" : u.latest ? "Version " + u.latest + " is ready." : "The app looks for updates by itself."))}</div><div class="acts">${u.latest ? '<button class="btn main" data-a="upd">Update</button>' : '<button class="btn" data-a="look">Look for updates</button>'}<button class="btn red" data-a="stopall">Stop all that runs</button></div>`;
  },
};
const NAV = { list: "Shortcuts", screens: "Screens", data: "Data", set: "Settings" };
function paint() { const v = $("#view"), y = v.scrollTop, same = v.dataset.tab === tab; run = J(M.running(), []); v.innerHTML = PAGES[tab](); v.dataset.tab = tab; v.scrollTop = same ? y : 0; $("#nav").innerHTML = Object.entries(NAV).map(([k, n]) => `<button data-n="${k}" class="${k === tab ? "on" : ""}" ${k === tab ? 'aria-current="page"' : ""}>${icon(k)}${n}</button>`).join(""); }
function paintRun() { const r = J(M.running(), []); if (tab === "list" && !stack.length && r.join() !== run.join()) paint(); }
setInterval(() => { if (document.hidden) return; paintRun(); if (tab === "set" && !stack.length) { const n = J(M.phone(), phone); if (JSON.stringify(n.update) !== JSON.stringify(phone.update)) { phone = n; paint(); } } }, 1200);
$("#nav").onclick = (e) => { const b = e.target.closest("[data-n]"); if (b) { tab = b.dataset.n; paint(); } };
$("#view").onkeydown = (e) => { if (e.key === "Enter" && e.target.dataset.f) e.target.click(); };
function editVar(k) { const o = { name: k || "", value: k ? J(M.vars(), {})[k] || "" : "" }; sheet(k ? "{" + k + "}" : "Add a variable", (s) => { s.body.innerHTML = `${k ? "" : '<div class="f"><label for="vn">Name</label><input class="in1" id="vn" autocapitalize="off"></div>'}<div class="f"><label for="vv">Value</label><textarea class="in1" id="vv" rows="4"></textarea></div><button class="btn main wide" data-s>Save</button>${k ? '<button class="btn red wide" data-d>Forget it</button>' : ""}`; $("#vv", s.body).value = o.value; s.body.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if ("d" in b.dataset) { M.dropVar(k); return pop(s); } const n = k || $("#vn", s.body).value.trim(); if (!/^[A-Za-z_]\w{0,40}$/.test(n)) return toast("Letters, digits and _ only"); M.setVar(n, $("#vv", s.body).value); pop(s); }; }); }
/** a saved file: new ids where one is taken; shortcuts from a file start switched off, so nothing runs before it was looked at */
function load(text) {
  const j = J(text, null); if (!j || !Array.isArray(j.flows)) return toast("That isn't a Moonbase Shortcuts file");
  const map = {}, all = [...j.flows, ...(j.screens || []), ...(j.places || [])].filter((x) => x && /^[\w-]{4,40}$/.test(x.id)); for (const x of all) if (by(db.flows, x.id) || by(db.screens, x.id) || by(db.places, x.id)) map[x.id] = newId();
  let t = JSON.stringify({ flows: j.flows, screens: j.screens || [], places: j.places || [] }); for (const [a, b] of Object.entries(map)) t = t.split('"' + a + '"').join('"' + b + '"'); const n = JSON.parse(t), good = (l) => l.filter((x) => x && typeof x === "object" && /^[\w-]{4,40}$/.test(x.id));
  const fl = good(n.flows).map((f) => ({ ...f, name: String(f.name || "Shortcut").slice(0, 80), on: false, when: Array.isArray(f.when) ? f.when : [], steps: Array.isArray(f.steps) ? f.steps : [] }));
  db.flows.push(...fl); db.screens.push(...good(n.screens).map((s) => ({ ...s, name: String(s.name || "Screen"), items: Array.isArray(s.items) ? s.items : [] }))); db.places.push(...good(n.places).filter((p) => isFinite(p.lat) && isFinite(p.lon)));
  save(); paint(); toast(`${fl.length} shortcut${fl.length === 1 ? "" : "s"} loaded. Look at them, then switch them on.`);
}
$("#view").onclick = (e) => {
  const b = e.target.closest("button, [data-f]"); if (!b) return; const d = b.dataset;
  if (d.m) { const f = by(db.flows, d.m); choose(f.name, [["edit", "Change it"], ["on", f.on === false ? "Switch on" : "Switch off", (f.when || []).length ? "" : "It has no trigger yet"], ...(run.includes(f.id) ? [["stop", "Stop it"]] : []), ["menu", "More"]], (v) => { if (v === "edit") editFlow(f); if (v === "on") { f.on = f.on === false; save(); paint(); } if (v === "stop") M.stop(f.id); if (v === "menu") flowMenu(f); }); }
  else if (d.f) { if (run.includes(d.f)) M.stop(d.f); else M.run(d.f); setTimeout(paintRun, 200); }
  else if (d.s) editScreen(by(db.screens, d.s)); else if (d.p) editPlace(by(db.places, d.p)); else if (d.v) editVar(d.v);
  else if (d.t) choose("Tile " + (+d.t + 1), [["", "Nothing"]].concat(db.flows.map((f) => [f.id, (f.icon || "⚡") + " " + f.name])), (v) => { db.tiles[d.t] = v; save(); paint(); if (v && phone.sdk >= 33) M.addTile(+d.t); });
  else if (d.a) ({ new: newFlow, screen: () => newScreen(), place: () => editPlace(), var: () => editVar(), pc: connectPc, clearlog: () => { M.clearLog(); paint(); }, exp: () => M.export("moonbase-shortcuts-" + new Date().toISOString().slice(0, 10) + ".json", JSON.stringify({ app: "moonbase-shortcuts", flows: db.flows, screens: db.screens, places: db.places }, null, 1)), imp: () => { waiting.file = load; M.import(); }, upd: () => M.update(), look: () => { M.checkUpdate(); toast("Looking…"); }, stopall: () => { M.stopAll(); toast("Stopped"); },
    pcplaces: () => { toast("Asking the PC…"); waiting.pclist = (r) => { if (r.error) return toast(r.error); let n = 0; for (const p of r.places || []) { const q = { id: p.id, name: p.name, lat: p.lat, lon: p.lon, r: p.r, ...(p.shape ? { shape: p.shape } : {}) }, had = by(db.places, p.id); if (had) Object.assign(had, q); else { db.places.push(q); n++; } } save(); paint(); toast(n + " new places"); }; M.pcList(); } }[d.a] || (() => {}))();
};

// ---------- a new widget ----------
if (theme.get("widget")) {
  const info = theme.get("widget") === "info", o = info ? { title: "Battery", text: "{battery} %", flow: "" } : { flow: "" };
  const s = sheet(info ? "Text widget" : "Shortcut widget", (s) => { s.body.innerHTML = `<div class="p">${info ? "It shows a text with values of the phone or your variables." : "One tap runs the shortcut you choose."}</div><div></div><button class="btn main wide">Done</button>`; fields(s.body.children[1], (info ? [["title", "text", "Small title"], ["text", "long", "Text"]] : []).concat([["flow", "flow", info ? "A tap runs" : "Shortcut", info ? { any: "opens the app" } : {}]]), o, () => {}); s.body.lastChild.onclick = () => { if (!info && !o.flow) return toast(db.flows.length ? "Choose a shortcut" : "Make a shortcut in the app first"); M.widget(JSON.stringify(o)); }; });
  $('[data-x="close"]', s.el).hidden = true;
} else paint();
