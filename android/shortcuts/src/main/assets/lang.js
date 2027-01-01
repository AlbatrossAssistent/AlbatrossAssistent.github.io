"use strict";
// The text language for shortcuts: people and AIs write it, the app reads it. Everything in it comes from catalog.js: a new trigger or step
// there can be written, read and is in the guide at once. write(pack) makes the text, read(text) the shortcut or a list of mistakes, guide()
// the text for an AI. What is read is only data: known kinds, known fields, checked values. Nothing here saves or runs anything.
//   moonbase-shortcuts 1
//   shortcut "Battery is low" icon="🪫"
//   when battery dir=below level=20
//   do
//     toast text="Plug it in"
//   end
(function (root) {
const READY = typeof module !== "undefined" ? require("./ready.js") : root.READY;
/** Cat: the catalog it is made from */
function build(Cat) {
const VERSION = 1, HEAD = "moonbase-shortcuts", MAX = { text: 300000, lines: 6000, deep: 12, steps: 1500, flows: 60, screens: 20, parts: 200, list: 60, value: 20000, bad: 25 };
const NAME = /^[A-Za-z_]\w{0,40}$/, HEX = /^#[0-9a-f]{6}$/i, DAY = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], TEXTY = new Set(["text", "long", "code", "var", "time", "date", "emoji", "voice", "tone", "pic", "nfc", "pcflow", "hidden"]), REFS = new Set(["flow", "screen", "place"]);
const SITE = "https://albatrossassistent.github.io/public/";
// the phone's values that can be used as {name}; test/shortcuts-page.js compares them with what the app offers
const NAMES = "time date weekday battery charging place lat lon wifi network app_name volume ringer brightness locked headphones music artist steps light event event_start notif_title notif_text storage_free holiday moving alarm_next alarm_in screen_time unlocks apps_today screen_week glucose glucose_arrow glucose_rate glucose_age glucose_unit glucose_last glucose_average glucose_lowest glucose_highest glucose_in_range glucose_curve glucose_high_for glucose_low_for glucose_alarm insulin_active insulin_rate insulin_today insulin_bolus insulin_left carbs_seen pump_battery pump_contact sensor_hours loop_mode boost_left easeoff_left insulin_change insulin_usual insulin_yesterday glucose_target bolus_last bolus_ago meal_carbs meal_ago sensor_days reservoir_days calibration_hours glucose_in_30 glucose_in_60 glucose_in_120 glucose_soon_low glucose_soon_high low_in high_in glucose_preview glucose_curve_12 glucose_marks glucose_marks_12 today_average today_lowest today_highest today_in_range today_low today_high yesterday_average yesterday_lowest yesterday_highest yesterday_in_range yesterday_low yesterday_high week_average week_lowest week_highest week_in_range week_low week_high ski_speed ski_top ski_runs ski_lifts ski_drop ski_far ski_height ski_mins ski_going ski_unit".split(" ").concat(Object.keys(Cat.STATES).flatMap((k) => [k, k + "_for"]));
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k), say = (...a) => a;
// what stands on the lines "shortcut" and "screen" (rules follow on lines of their own)
const FLOW = [["icon", "emoji", "One emoji"], ["color", "color", "Colour"], ["again", "pick", "Started again while it runs", { o: { "": "", restart: "Begins anew" }, d: "" }], ["folder", "text", "Folder"], ["tile", "text", "Live text on its tile"], ["star", "bool", "Shown first"], ["hide", "bool", "Not in widgets"], ["rules", "rules", ""]];
const SCREEN = [["pages", "num", "Pages", { d: 1, min: 1, max: 9 }], ["free", "bool", "Parts are placed freely with x, y and pw"], ...Cat.LOOK];
const PLACE = [["x", "dec", "From the left, percent", { min: 0, max: 95 }], ["y", "dec", "From the top", { min: 0, max: 3000 }], ["pw", "dec", "Width, percent", { min: 10, max: 100 }]];
const flags = (L) => (L === Cat.steps ? [["go", "bool", "Goes on if this step fails"], ["off", "bool", "Skipped"]] : L === Cat.when ? [["off", "bool", "Switched off"]] : L === Cat.items ? PLACE : []).filter(Boolean);
const fieldsOf = (L, k) => { const f = L[k].f, has = new Set(f.map((x) => x[0])); return f.concat(flags(L).filter((x) => !has.has(x[0]))); };
/** what is meant when a field isn't written: what the app itself puts in when somebody adds it by hand */
const base = (L, key, k) => { const o = Cat.make(L, k, key); return L === Cat.steps ? Cat.calm(o) : o; };
const usual = (f) => { const o = {}; for (const [k, , , m] of f) if (m && m.d !== undefined && m.d !== "") o[k] = m.d; return o; };

// ---------- shortcut -> text ----------
const quote = (s) => '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t").replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")) + '"';
/** one field as text, "" when it needs none. b: what the reader puts in by itself */
function put(o, b, [k, kind, , m = {}], names, pad, full) {
  let v = o[k]; const d = b[k], word = (x) => (/^[\w.-]+$/.test(x) ? x : quote(x));
  if (kind === "conds" || kind === "rules" || kind === "buttons") return "";
  if (v === undefined || v === null) {
    if (d === undefined || d === "" || d === false || (m.show && !m.show({ ...b, ...o }))) return ""; if (kind === "pick" && d === m.d && !m.look) { if (!full) return ""; return `${k}=${word(String(d))}`; } if (kind === "bool") return `${k}=false`;
    if (!(m.look || m.more) || (own(Cat.CALM, k) && d === Cat.CALM[k])) return k + "="; return m.d === undefined || m.d === d ? "" : `${k}=${word(String(m.d))}`;
  }
  if (REFS.has(kind)) { const n = names[kind].get(v); return n ? `${k}=${quote(n)}` : ""; }
  if (kind === "plugif" || kind === "plugdo") return v && typeof v === "object" ? `${k}=${quote(JSON.stringify(v))}` : "";
  if (kind === "bool") { v = v === true || v === "true"; return v === (d === true) ? "" : v ? k : `${k}=false`; }
  if (kind === "days") { const l = [...new Set(v)].sort((x, y) => ((x + 6) % 7) - ((y + 6) % 7)); if (!l.length || l.length === 7) return (d || []).length ? `${k}=every` : ""; const t = l.join(""); return `${k}=${t === "12345" ? "weekdays" : t === "60" ? "weekend" : l.map((x) => DAY[x]).join(",")}`; }
  if (v === "") return d === undefined || d === "" ? "" : `${k}=""`;
  // what is meant anyway is left out, except where the line would say too little: "when battery" alone tells nobody the level
  const seen = !m.show || m.show({ ...b, ...o }); if (String(v) === String(d) && (!seen || m.more || m.look || !(full || TEXTY.has(kind)))) return "";
  if (kind === "code" && v.includes("\n") && !v.includes('"""') && !/[\r\u0000-\u0008\u2028\u2029]/.test(v)) return `${k}="""\n${v.split("\n").map((x) => pad + x).join("\n")}\n${pad}"""`;
  if (TEXTY.has(kind) || kind === "app") return `${k}=${quote(v)}`;
  return `${k}=${word(String(v)).replace(/^"(#[0-9A-Fa-f]{6})"$/, "$1")}`;
}
const row = (head, o, b, f, names, pad, full) => [head, ...f.map((x) => put(o, b, x, names, pad, full)).filter(Boolean)].join(" ");
const rulesOut = (l, names, pad) => (l || []).map((r) => pad + row("rule", { ...usual(Cat.RULE), ...r }, usual(Cat.RULE), Cat.RULE.map((f) => (f[0] === "op" ? [f[0], f[1], f[2], { ...f[3], d: "" }] : f)), names, pad, true).replace(/ fx=none$/, ""));
function condOut(l, any, words, names) { return (l || []).map((c, i) => { const k = c.c || "val"; return own(Cat.cond, k) ? row(`${i ? (any ? "or" : "and") : words} ${k}`, c, base(Cat.cond, "c", k), fieldsOf(Cat.cond, k), names, "", true) : ""; }).filter(Boolean).map((x, i, a) => (any && a.length === 1 ? x + " any" : x)); }
function stepsOut(l, names, deep) {
  const pad = "  ".repeat(deep), out = [];
  for (const s of l || []) {
    if (!own(Cat.steps, s.k)) { out.push(pad + "# a step this version doesn't know was left out"); continue; } const e = Cat.steps[s.k], f = fieldsOf(Cat.steps, s.k), b = base(Cat.steps, "k", s.k), cf = f.find((x) => x[1] === "conds");
    if (cf) { const rest = f.filter((x) => x[0] !== "any" && x[1] !== "conds"), c = (s.conds || []).length ? condOut(s.conds, s.any === true, "", names) : ["none"], more = row("", s, b, rest, names, pad).trim(); out.push(pad + [s.k, (c[0] || "").trim(), more].filter(Boolean).join(" "), ...c.slice(1).map((x) => pad + x)); }
    else out.push(pad + row(s.k, s, b, f, names, pad));
    for (const [k, kind] of f) if (kind === "buttons") for (const x of s[k] || []) { const run = names.flow.get(x.flow); out.push(`${pad}  button ${quote(x.text || "")}${run ? " run=" + quote(run) : ""}`); } else if (kind === "rules") out.push(...rulesOut(s[k], names, pad + "  "));
    if (e.blocks) { e.blocks.forEach(([k], i) => { if (i && (s[k] || []).length) out.push(pad + "else"); if (!i || (s[k] || []).length) out.push(...stepsOut(s[k], names, deep + 1)); }); out.push(pad + "end"); }
  } return out;
}
/** pack: { flows, screens } as in a saved file; the first flow of each family, then its subs. known: names of what is only on this phone */
function write(pack, known = {}) {
  const names = { flow: new Map(), screen: new Map(), place: new Map() }, taken = { flow: new Set(), screen: new Set() }, flows = pack.flows || [], screens = pack.screens || [];
  const call = (kind, x, no) => { let n = String(x.name || no).replace(/\s+/g, " ").trim().slice(0, 80) || no, i = 2; const n0 = n; while (taken[kind].has(n.toLowerCase())) n = `${n0} (${i++})`; taken[kind].add(n.toLowerCase()); names[kind].set(x.id, n); };
  for (const f of flows) call("flow", f, "Shortcut"); for (const s of screens) call("screen", s, "Screen"); for (const kind of ["flow", "screen", "place"]) for (const x of known[kind] || []) if (x.name && !names[kind].has(x.id)) names[kind].set(x.id, x.name);
  const vars = (f) => (f.vars || []).map((v) => `var ${v.name}${v.value ? " value=" + quote(v.value) : ""}${v.keep === true || v.keep === "true" ? " keep" : ""}`), out = [`${HEAD} ${VERSION}`];
  const one = (f, word, up) => { out.push("", row(`${word} ${quote(names.flow.get(f.id))}`, f, word === "sub" && up ? { color: up.color } : {}, word === "sub" ? FLOW.slice(0, 2) : FLOW, names, ""), ...(word === "sub" ? [] : rulesOut(f.rules, names, "")), ...vars(f));
    if (word !== "sub") { for (const w of f.when || []) if (own(Cat.when, w.t)) out.push(row(`when ${w.t}`, w, base(Cat.when, "t", w.t), fieldsOf(Cat.when, w.t), names, "", true)); out.push(...condOut(f.only, f.any === true, "only", names)); }
    out.push("do", ...stepsOut(f.steps, names, 1), "end"); };
  const subs = (id, up) => flows.filter((x) => x.sub && x.of === id).forEach((x) => one(x.color ? x : { ...x, color: up && up.color }, "sub", up));
  for (const f of flows) if (!f.sub) { one(f, "shortcut"); subs(f.id, f); }
  for (const s of screens) { out.push("", row(`screen ${quote(names.screen.get(s.id))}`, { ...usual(SCREEN), ...s }, { ...usual(SCREEN), ...Cat.CALMSCREEN }, SCREEN, names, ""), ...rulesOut(s.rules, names, "  "));
    for (const it of s.items || []) if (own(Cat.items, it.k)) { const b = base(Cat.items, "k", it.k), t = { ...it }; for (const [k, kind, , m = {}] of Cat.items[it.k].f) if (t[k] === undefined && kind === "pick") t[k] = k === "w" ? "4" : m.d; out.push("  " + row(`part ${it.k}`, t, b, fieldsOf(Cat.items, it.k), names, "  ") + (it.p > 0 ? ` page=${it.p + 1}` : ""), ...rulesOut(it.rules, names, "    ")); }
    subs(s.id, { color: "#495057" }); }
  const lost = flows.filter((x) => x.sub && !flows.some((y) => !y.sub && y.id === x.of) && !screens.some((y) => y.id === x.of)); for (const x of lost) one({ ...x, sub: false }, "shortcut");
  return out.join("\n") + "\n";
}

// ---------- text -> shortcut ----------
/** how many letters differ; two that are swapped count once */
function apart(a, b) { let o = null, r = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const n = [i]; for (let j = 1; j <= b.length; j++) { n[j] = Math.min(r[j] + 1, n[j - 1] + 1, r[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (o && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) n[j] = Math.min(n[j], o[j - 2] + 1); } o = r; r = n; } return r[b.length]; }
const nearest = (w, l) => { w = String(w).toLowerCase().slice(0, 40); let best = "", n = Math.max(1, Math.floor(w.length / 3)) + .5; for (const x of l) { const d = x && x.toLowerCase() === w ? 0 : x && (x.toLowerCase().startsWith(w) || w.startsWith(x.toLowerCase())) && Math.min(x.length, w.length) > 2 ? 1 : apart(w, x.toLowerCase()); if (d < n) { n = d; best = x; } } return best; };
const TOP = ["shortcut", "sub", "screen", "var", "when", "only", "and", "or", "do", "end", "part", "rule", "button"], CLOSE = { '"': '"', "“": "”\"", "”": "”\"", "„": "“”\"", "«": "»", "»": "«" };
/** only the shortcut itself: without what an AI writes around it. The numbers of the lines stay those of the text that was pasted */
function unwrap(text) {
  const l = String(text).slice(0, MAX.text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/[\u200B\u2060\uFEFF]/g, "").replace(/[\u00A0\u202F]/g, " ").split("\n").slice(0, MAX.lines).map((x) => x.replace(/^(\s*>)+ ?(?=.*)/, (m) => (/^\s*>/.test(m) ? "" : m)));
  const isHead = (x) => new RegExp(`^[\\s\`*]*${HEAD}\\s+v?\\d`, "i").test(x), fence = (x) => /^\s*(```|~~~)/.test(x), start = (x) => /^\s*(shortcut|screen)\s+["“„«]/.test(x); let at = l.findIndex(isHead); const bare = at < 0; if (bare) at = l.findIndex(start); if (at < 0) return null;
  let inside = false; for (let i = 0; i < at; i++) if (fence(l[i])) inside = !inside; const out = l.map(() => ""); let on = true, quoted = false;
  for (let i = at; i < l.length; i++) { if (fence(l[i])) { on = inside ? !on : (l.slice(i + 1).some((x) => isHead(x) || start(x))); if (!inside) inside = true; if (on) { const n = l.slice(i + 1).find((x) => x.trim()); on = !!n && (isHead(n) || start(n) || /^\s*sub\s+["“„]/.test(n)); } continue; } if (on) out[i] = l[i]; }
  return { lines: out, bare, first: at, quoted };
}
/** a line in words: [{ k, v, q }] with k "" for a value without a name, v undefined for a name without a value, null for "name=" */
function words(s, n, more, bad) {
  const out = []; let i = 0; const skip = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const text = () => { if (s.startsWith('"""', i)) { i += 3; const rest = s.slice(i); if (rest.trim() && rest.includes('"""')) { const e = i + rest.indexOf('"""'), v = s.slice(i, e); i = e + 3; return v; } const got = more(); if (!got) { bad(n, say("The text that begins here never ends"), say('Close it with """ on a line of its own')); i = s.length; return ""; } s = got.rest; i = 0; return (rest.trim() ? rest + "\n" : "") + got.text; }
    const close = CLOSE[s[i++]]; let v = ""; for (; i < s.length; i++) { const c = s[i]; if (c === "\\" && i + 1 < s.length) { const x = s[++i]; if (x === "u" && /^[0-9a-f]{4}$/i.test(s.slice(i + 1, i + 5))) { v += String.fromCharCode(parseInt(s.slice(i + 1, i + 5), 16)); i += 4; } else v += x === "n" ? "\n" : x === "t" ? "\t" : x === "r" ? "" : '"\\/'.includes(x) || own(CLOSE, x) ? x : "\\" + x; } else if (close.includes(c)) { i++; return v; } else v += c; }
    bad(n, say("The text that begins here never ends"), say('Put " at its end. A new line inside a text is \\n, a quotation mark is \\"')); return v; };
  for (let guard = 0; guard < 400; guard++) {
    skip(); if (i >= s.length) break; if (own(CLOSE, s[i])) { out.push({ k: "", v: text(), q: true }); continue; } if (s[i] === "#" && !HEX.test(s.slice(i, i + 7))) break;
    let w = ""; while (i < s.length && !/[\s="“„]/.test(s[i])) w += s[i++]; const at = i; skip();
    if (s[i] !== "=" || s[i + 1] === "=") { if (s[at] === '"' || s[at] === "“" || s[at] === "„") { i = at; } else if (!w) { i = at + 1; w = s[at]; } out.push({ k: w, v: undefined }); if (i < at) i = at; continue; }
    i++; const gap = /\s/.test(s[i] || " "); if (gap) { const was = i; skip(); if (!own(CLOSE, s[i] || "")) { i = was; out.push({ k: w, v: null }); continue; } }
    if (own(CLOSE, s[i])) out.push({ k: w, v: text(), q: true }); else { let v = ""; while (i < s.length && (!/\s/.test(s[i]) || /,$/.test(v))) { if (!/\s/.test(s[i])) v += s[i]; i++; } out.push({ k: w, v, q: false }); }
  } return out;
}
/** env: { newId, apps: [{ id, name }], flow, screen, place: [{ id, name }] on this phone, values: names of the phone's values, formula(text): what is wrong with it or "" } */
function read(text, env = {}) {
  const errors = [], notes = [], flows = [], screens = [], seen = [], refs = [], known = new Set([...(env.values || []), "trigger", "index", "item", "error", "ok", "answer"]); let count = 0, ids = 0; const mark = (o, n) => { if (env.at) env.at.set(o, n); return o; }, newId = env.newId || (() => "new" + ++ids);
  const src = unwrap(text), done = () => ({ ok: !errors.length && flows.length + screens.length > 0, errors, notes, flows, screens }); let lines = src ? src.lines : [];
  const bad = (n, msg, fix) => { if (errors.length < MAX.bad && !errors.some((e) => e.line === n && e.msg[0] === msg[0])) errors.push({ line: n, src: String(lines[n - 1] || "").trim().slice(0, 160), msg, fix }); }, note = (n, msg) => { if (notes.length < 40) notes.push({ line: n, msg }); };
  if (String(text).length > MAX.text || String(text).split("\n").length > MAX.lines) { bad(1, say("The text is too long"), say("At most % lines", MAX.lines)); return done(); }
  if (!src) { bad(1, say("There is no shortcut in this text"), say("It begins with the line %", `${HEAD} ${VERSION}`)); return done(); }
  let at = src.first; if (src.bare) note(at + 1, say("The first line with the version is missing. Read as version %.", VERSION));
  const next = () => { while (at < lines.length) { const n = at + 1, raw = lines[at++], s = raw.trim(); if (!s || /^(#(?![0-9a-f]{6}\b)|\/\/)/i.test(s)) continue;
      const l = words(raw, n, () => { const buf = []; for (let i = at; i < lines.length; i++) { const m = /^(\s*)"""/.exec(lines[i]); if (m) { at = i + 1; return { text: buf.map((x) => (x.startsWith(m[1]) ? x.slice(m[1].length) : x.replace(/^\s+/, ""))).join("\n"), rest: lines[i].slice(m[0].length) }; } buf.push(lines[i]); } return null; }, bad); if (!l.length) continue;
      let head = l[0].v === undefined ? l[0].k : ""; head = head.replace(/^[-*•]$|:$/g, ""); return { n, head: TOP.includes(head.toLowerCase()) ? head.toLowerCase() : head, rest: head ? l.slice(1) : l, s }; } return null; };
  let held = null; const take = () => { const l = held || next(); held = null; return l; }, back = (l) => { held = l; };

  /** the value of one field, checked; undefined: it can't be used */
  function value(l, w, [k, kind, , m = {}], where) {
    let v = w.v; const wrong = (msg, fix) => { bad(l.n, msg, fix); return undefined; }, name = `${where} ${k}`.trim();
    if (kind === "bool") { if (v === undefined || v === null) return true; const x = String(v).toLowerCase(); return ["true", "yes", "on", "1"].includes(x) ? true : ["false", "no", "off", "0"].includes(x) ? false : wrong(say("“%” is either there or not", k), say("% or %", k, k + "=false")); }
    if (v === undefined) return wrong(say("“%” has no value", k), say("Write it like %", example([k, kind, "", m]))); v = String(v); if (v.length > MAX.value) return wrong(say("The text for “%” is too long", k), say("At most % letters", MAX.value));
    if (TEXTY.has(kind) && kind !== "code") seen.push([l.n, v]);
    if (kind === "pick") { if (own(m.o, v)) return v; const o = Object.keys(m.o), x = o.find((y) => y.toLowerCase() === v.toLowerCase()) || Object.entries(m.o).filter(([, n]) => n && n.toLowerCase() === v.toLowerCase()).map((y) => y[0])[0]; return x !== undefined ? x : wrong(say("“%” can't be “%”", k, v.slice(0, 40)), pickOf(v, o, k)); }
    if (kind === "num" || kind === "dec" || kind === "range") { const t = v.trim(); if (/^\{[^]*\}$/.test(t)) { seen.push([l.n, t]); return t; } if (t === "") return ""; const x = Number(t.replace(",", ".").replace(/%$/, "")); if (!isFinite(x)) return wrong(say("“%” has to be a number", k), say("Write it like %", `${k}=${m.d ?? m.min ?? 1}`)); if (x < (m.min ?? -1e9) || x > (m.max ?? 1e9)) return wrong(say("“%” is out of range", k), say("From % to %", m.min ?? -1e9, m.max ?? 1e9)); return x; }
    if (kind === "color") return v === "" ? "" : HEX.test(v) ? v.toUpperCase() : wrong(say("“%” isn't a colour", v.slice(0, 40)), say("Write it like %", `${k}=#1971C2`));
    if (kind === "time") return v === "" || /^([01]?\d|2[0-3]):[0-5]\d$/.test(v) ? v.padStart(v ? 5 : 0, "0") : wrong(say("“%” isn't a time", v.slice(0, 40)), say("Write it like %", `${k}="07:30"`));
    if (kind === "date") return v === "" || (/^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v))) ? v : wrong(say("“%” isn't a date", v.slice(0, 40)), say("Write it like %", `${k}="2027-01-31"`));
    if (kind === "days") { const out = new Set(); for (const x of v.toLowerCase().split(/[\s,]+/).filter(Boolean)) { const r = /^([a-z]{3})[a-z]*-([a-z]{3})[a-z]*$/.exec(x), one = (y) => (DAY.includes(y.slice(0, 3)) ? DAY.indexOf(y.slice(0, 3)) : /^[0-6]$/.test(y) ? +y : -1); if (x === "every" || x === "daily") [0, 1, 2, 3, 4, 5, 6].forEach((d) => out.add(d)); else if (x === "weekdays") [1, 2, 3, 4, 5].forEach((d) => out.add(d)); else if (x === "weekend") [0, 6].forEach((d) => out.add(d)); else if (r && one(r[1]) >= 0 && one(r[2]) >= 0) for (let d = one(r[1]), i = 0; i < 7; i++, d = (d + 1) % 7) { out.add(d); if (d === one(r[2])) break; } else if (one(x) >= 0) out.add(one(x)); else return wrong(say("“%” isn't a day", x.slice(0, 40)), say("Write it like %", `${k}=mon,tue,fri`)); } return [...out].sort(); }
    if (kind === "var") { const x = v.trim().replace(/^\{|\}$/g, ""); return x === "" || NAME.test(x) ? (x && known.add(x), x) : wrong(say("“%” can't be a variable's name", v.slice(0, 40)), say("Letters, digits and _ only, like %", `${k}="my_value"`)); }
    if (kind === "emoji") return v.length <= 32 ? v : wrong(say("“%” takes one emoji", k), say("Write it like %", `${k}="🔔"`));
    if (kind === "pic") return /[\\/]|\.\./.test(v) ? wrong(say("A picture is chosen in the app"), say("Leave “%” out", k)) : v;
    if (kind === "plugif" || kind === "plugdo") { let j = null; try { j = JSON.parse(v); } catch {} const p = {}; if (j && typeof j === "object") for (const x of ["pkg", "cls", "label", "bundle", "blurb"]) if (typeof j[x] === "string") p[x] = j[x]; return p.pkg && p.cls && p.label !== undefined ? p : wrong(say("A plug-in is chosen in the app"), say("Leave “%” out", k)); }
    if (kind === "app") { const x = v.trim().toLowerCase(), a = env.apps || []; if (!x) return ""; const y = a.find((z) => z.id.toLowerCase() === x) || a.find((z) => z.name.toLowerCase() === x) || a.find((z) => z.name.toLowerCase().startsWith(x)); if (y) return y.id; if (env.blind) return v.trim(); note(l.n, say("The app “%” isn't on this phone. Choose one afterwards.", v.slice(0, 60))); return /^[a-z]\w*(\.\w+)+$/i.test(v.trim()) ? v.trim() : ""; }
    if (REFS.has(kind)) return v.trim().slice(0, 100); return v;
  }
  const pickOf = (v, o, k) => { const x = nearest(v, o.filter(Boolean)); return x ? say("Did you mean %? It can be: %", `${k}=${x}`, o.filter(Boolean).join(", ")) : say("It can be: %", o.filter(Boolean).join(", ")); };
  /** fills o with the fields of a line. skip: words that are read elsewhere */
  function fill(l, list, o, f, where, extra = {}) {
    const had = new Set();
    for (const w of list) {
      const k = w.k, x = f.find((y) => y[0] === k) || f.find((y) => y[0].toLowerCase() === k.toLowerCase()); if (own(extra, k)) { extra[k](w); continue; }
      if (!k) { const t = f.find((y) => ["text", "long", "code"].includes(y[1])); bad(l.n, say("This value has no name: %", quote(String(w.v).slice(0, 40))), t ? say("Write it like %", `${t[0]}=${quote(String(w.v).slice(0, 40))}`) : say("“%” takes no such value", where)); continue; }
      if (!x || ["conds", "rules", "buttons"].includes(x[1])) { const o2 = f.filter((y) => !["conds", "hidden", "rules", "buttons"].includes(y[1])).map((y) => y[0]).concat(Object.keys(extra)), y = nearest(k, o2); if (x) bad(l.n, say("“%” is written on lines of its own", k), x[1] === "rules" ? say("Below it: %", 'rule a="{battery}" op=lt b="20" color=#E03131') : x[1] === "buttons" ? say("Below it: %", 'button "OK" run="Name of a shortcut"') : say("Write the condition behind the word %", where)); else bad(l.n, say("“%” has no “%”", where, k.slice(0, 40)), y ? say("Did you mean %? It has: %", y, o2.join(", ")) : o2.length ? say("It has: %", o2.join(", ")) : say("It takes no values")); continue; }
      if (had.has(x[0])) { bad(l.n, say("“%” is there twice", k), say("Write it once")); continue; } had.add(x[0]); if (w.v === null && x[1] !== "bool") { delete o[x[0]]; continue; }
      const v = value(l, w, x, where); if (v === undefined) continue; if (REFS.has(x[1])) { delete o[x[0]]; if (v) refs.push({ n: l.n, o, k: x[0], kind: x[1], v }); } else o[x[0]] = v;
    } return o;
  }
  const oneOf = (l, w, L, what) => { if (own(L, w)) return w; const all = Object.keys(L), low = all.find((k) => k.toLowerCase() === w.toLowerCase()); if (low) return low; const near = nearest(w, all) || (Object.entries(L).find(([, e]) => e.n && e.n.toLowerCase() === w.toLowerCase()) || [""])[0]; bad(l.n, what === "step" ? say("There is no step “%”", w.slice(0, 40)) : what === "trigger" ? say("There is no trigger “%”", w.slice(0, 40)) : what === "condition" ? say("There is no condition “%”", w.slice(0, 40)) : say("There is no part “%”", w.slice(0, 40)), near ? say("Did you mean %?", near) : say("Use one of the guide's list: %", all.slice(0, 80).join(", "))); return ""; };
  /** "KIND field=…", where some of the words belong to the step in front of it */
  function cond(l, list, step) {
    const w = list[0]; if (!w || w.v !== undefined || !w.k) { bad(l.n, say("Here belongs a condition"), say("Write it like %", 'val a="{battery}" op=lt b="20"')); return null; }
    const k = oneOf(l, w.k, Cat.cond, "condition"); if (!k) return null; const o = mark(base(Cat.cond, "c", k), l.n), f = Cat.cond[k].f, mine = [], theirs = []; for (const x of list.slice(1)) (step && !f.some((y) => y[0] === x.k) && step.f.some((y) => y[0] === x.k) ? theirs : mine).push(x);
    const extra = { any: (y) => { o["\u0000any"] = y.v === undefined || /^(true|yes)$/i.test(y.v); } }; fill(l, mine, o, f, k, step && !step.any ? {} : extra); const any = o["\u0000any"]; delete o["\u0000any"]; if (theirs.length) fill(l, theirs, step.o, step.f, step.k); return { o, any };
  }
  /** the lines "and" and "or" that follow. Returns whether one is enough */
  function further(into, any) { let kind = ""; for (;;) { const l = take(); if (!l) break; if (l.head !== "and" && l.head !== "or") { back(l); break; } if (kind && kind !== l.head) bad(l.n, say("“and” and “or” can't be mixed here"), say("Use only one of them, or a formula: %", 'expr e="a > 1 and (b < 2 or c = 3)"')); kind = kind || l.head; if (into.length >= MAX.list) { bad(l.n, say("Too many conditions"), say("At most %", MAX.list)); continue; } const c = cond(l, l.rest, null); if (c) into.push(c.o); } return kind ? kind === "or" : !!any; }
  function rule(l, o) { const r = fill(l, l.rest, usual(Cat.RULE), Cat.RULE, "rule"); for (const k of ["to"]) if (!["between", "mix"].includes(r.op) && r[k] === usual(Cat.RULE)[k]) delete r[k]; if (r.fx === "none") delete r.fx; o.rules = o.rules || []; if (o.rules.length >= 12) bad(l.n, say("Too many rules"), say("At most %", 12)); else o.rules.push(r); }
  /** steps up to "end" or "else". Returns the word that ended them */
  function block(into, deep, from) {
    let last = null;
    for (let first = true; ; first = false) {
      const l = take(); if (!l) { bad(from.n, say("The block that begins here has no “end”"), say("Write “end” on a line of its own after its last step")); return "lost"; }
      const h = l.head; if (h === "end") return "end"; if (first && (h === "do" || h === "then") && !l.rest.length) continue;
      if (h.toLowerCase() === "else" || /^else?if$/i.test(h)) { if (l.rest.length || h.toLowerCase() !== "else") bad(l.n, say("“else” stands alone"), say("Put an “if” with its own “end” inside the “else”")); return "else"; }
      if (["shortcut", "sub", "when", "only", "part", "var"].includes(h) || (h === "screen" && l.rest[0] && l.rest[0].q && !l.rest[0].k)) { bad(l.n, say("An “end” is missing before this line"), say("The block that begins in line % needs an “end”", from.n)); back(l); return "lost"; }
      if (h === "rule") { if (last && Cat.steps[last.k].f.some((x) => x[1] === "rules")) rule(l, last); else bad(l.n, say("A rule belongs below something with colours"), say("Write it below %", Object.keys(Cat.steps).filter((k) => Cat.steps[k].f.some((x) => x[1] === "rules")).join(", "))); continue; }
      if (h === "button") { const f = last && Cat.steps[last.k].f.find((x) => x[1] === "buttons"); if (!f) { bad(l.n, say("A button belongs below a pop-up or notification"), say("Write it below %", Object.keys(Cat.steps).filter((k) => Cat.steps[k].f.some((x) => x[1] === "buttons")).join(", "))); continue; }
        const t = l.rest[0], b = { text: "" }; if (t && !t.k && t.q) { b.text = t.v.slice(0, 200); seen.push([l.n, t.v]); } fill(l, l.rest.slice(t && !t.k ? 1 : 0), b, [["text", "text", ""], ["run", "flow", ""]], "button"); if (!b.text) bad(l.n, say("The button has no text"), say("Write it like %", 'button "OK" run="Name of a shortcut"')); last[f[0]] = last[f[0]] || []; if (last[f[0]].length >= f[3].max) bad(l.n, say("Too many buttons"), say("At most %", f[3].max)); else last[f[0]].push(b); continue; }
      if (h === "and" || h === "or" || !h) { bad(l.n, say("This line doesn't belong here"), h ? say("“and” and “or” come directly after if, while, until or only") : say("A line begins with the name of a step")); continue; }
      const k = oneOf(l, h, Cat.steps, "step"); if (!k) { last = null; const e = nearest(h, Object.keys(Cat.steps)); if (e && Cat.steps[e].blocks) { const end = block([], deep + 1, l); if (end === "else") block([], deep + 1, l); if (end === "lost") return "lost"; } continue; }
      if (++count > MAX.steps) { bad(l.n, say("Too many steps"), say("At most %", MAX.steps)); at = lines.length; held = null; return "lost"; }
      const e = Cat.steps[k], f = fieldsOf(Cat.steps, k), o = base(Cat.steps, "k", k), cf = f.find((x) => x[1] === "conds"); last = mark(o, l.n); if (into.length < 500) into.push(o); for (const m of String(e.h || "").matchAll(/\{(\w+)\}/g)) known.add(m[1]);
      if (cf) { const rest = f.filter((x) => x[1] !== "conds" && x[0] !== "any"), lead = []; let list = l.rest; while (list.length && rest.some((x) => x[0] === list[0].k) && !own(Cat.cond, list[0].k)) lead.push(list.shift()); fill(l, lead, o, rest, k); const none = (list[0] || {}).k === "none"; if (none) fill(l, list.slice(1), o, rest, k); const c = none ? null : cond(l, list, { o, f: rest, k, any: true }); o[cf[0]] = c ? [c.o] : []; const any = further(o[cf[0]], c && c.any); delete o.any; if (any) o.any = true; }
      else fill(l, l.rest, o, f, k);
      if (e.blocks) { if (deep >= MAX.deep) { bad(l.n, say("Too many blocks inside each other"), say("At most %. Use a sub-shortcut.", MAX.deep)); at = lines.length; held = null; return "lost"; } let i = 0; for (const [b] of e.blocks) o[b] = []; for (;;) { const end = block(o[e.blocks[Math.min(i, e.blocks.length - 1)][0]], deep + 1, l); if (end === "end") break; if (end === "lost") return "lost"; if (++i >= e.blocks.length) bad(l.n, say("There is an “else” too many"), say("Only “if” has an “else”, and only one")); } }
    }
  }
  const title = (l, no) => { const w = l.rest[0]; if (w && !w.k && String(w.v).trim()) return String(w.v).replace(/\s+/g, " ").trim().slice(0, 80); bad(l.n, say("The name is missing"), say("Write it like %", `${l.head} "${no}"`)); return no; }, rest = (l) => l.rest.slice(l.rest[0] && !l.rest[0].k ? 1 : 0);
  const COL = ["#3B5BDB", "#1971C2", "#0B7285", "#2B8A3E", "#C2410C", "#C2255C", "#5F3DC4"]; let main = null, flow = null, screen = null, item = null, whole = false; const doneDo = new Set(), open = () => flow || screen;
  for (;;) {
    const l = take(); if (!l) break; const h = l.head;
    if (h.toLowerCase() === HEAD || h.replace(/^[`*]+/, "").toLowerCase() === HEAD) { const v = parseInt(String((l.rest[0] || {}).k || "").replace(/^v/i, ""), 10); if (v !== VERSION) { bad(l.n, say("This text is written for version % of the language, the app knows version %", String((l.rest[0] || {}).k || "?").slice(0, 10), VERSION), say("Update the app, or write it as %", `${HEAD} ${VERSION}`)); return done(); } continue; }
    if (h === "end") continue;
    if (h === "shortcut" || h === "sub") {
      if (h === "sub" && !(main || screen)) bad(l.n, say("A sub-shortcut belongs to a shortcut or screen"), say("Write % before it", 'shortcut "Name"')); if (flows.length >= MAX.flows) { bad(l.n, say("Too many shortcuts"), say("At most %", MAX.flows)); break; }
      const f = { id: newId(), name: title(l, "Name"), icon: h === "sub" ? "▫️" : "⚡", color: h === "sub" ? (main ? main.color : "#495057") : COL[flows.length % COL.length], when: [], only: [], steps: [], vars: [], on: h === "sub" }; fill(l, rest(l), f, h === "sub" ? FLOW.slice(0, 2) : FLOW, h); for (const k of ["again", "folder", "tile"]) if (!f[k]) delete f[k];
      if (h === "sub") { f.sub = true; f.of = (screen || main || f).id; } else { main = f; screen = null; } if (flows.some((x) => x.name.toLowerCase() === f.name.toLowerCase())) bad(l.n, say("The name “%” is there twice", f.name), say("Give each one a name of its own")); flows.push(mark(f, l.n)); flow = f; item = null; f["\u0000n"] = l.n; continue;
    }
    if (h === "screen") { if (screens.length >= MAX.screens) { bad(l.n, say("Too many screens"), say("At most %", MAX.screens)); break; } const s = { ...usual(SCREEN), ...Cat.CALMSCREEN, id: newId(), name: title(l, "Name"), items: [] }; fill(l, rest(l), s, SCREEN, "screen"); if (screens.some((x) => x.name.toLowerCase() === s.name.toLowerCase())) bad(l.n, say("The name “%” is there twice", s.name), say("Give each one a name of its own")); screens.push(mark(s, l.n)); screen = s; flow = main = null; item = null; whole = true; continue; }
    if (h === "part") { if (!screen) { bad(l.n, say("A part belongs to a screen"), say("Write % before it", 'screen "Name"')); continue; } const k = oneOf(l, (l.rest[0] || { k: "" }).k || "", Cat.items, "part"); if (!k) continue; if (screen.items.length >= MAX.parts) { bad(l.n, say("Too many parts"), say("At most %", MAX.parts)); continue; }
      const o = mark(base(Cat.items, "k", k), l.n); fill(l, l.rest.slice(1), o, fieldsOf(Cat.items, k), k, { page: (w) => { const p = Number(w.v); if (Number.isInteger(p) && p >= 1 && p <= 9) { if (p > 1) o.p = p - 1; if (p > screen.pages) screen.pages = p; } else bad(l.n, say("“%” is out of range", "page"), say("From % to %", 1, 9)); } }); if (o.var) known.add(o.var); screen.items.push(o); item = o; flow = null; continue; }
    if (h === "rule") { if (item) { if (Cat.items[item.k].f.some((x) => x[1] === "rules")) rule(l, item); else bad(l.n, say("A rule belongs below something with colours"), say("Leave it out")); } else if (open()) rule(l, open()); else bad(l.n, say("This line doesn't belong here"), say("It begins with %", 'shortcut "Name"')); continue; }
    if (!flow && ["var", "when", "only", "do", "and", "or", "button"].includes(h)) { bad(l.n, say("This line doesn't belong here"), screen ? say("Parts of a screen begin with “part”. Steps belong to a shortcut or a sub.") : say("It begins with %", 'shortcut "Name"')); if (h === "do") { if (block([], 1, l) === "lost") continue; } continue; }
    if (h === "var") { const w = l.rest[0], n = w && (w.k || w.v), o = { name: n || "", value: "", keep: "false" }; if (!NAME.test(n || "")) { bad(l.n, say("“%” can't be a variable's name", String(n || "").slice(0, 40)), say("Write it like %", 'var count value="0" keep')); continue; } let given = l.rest.slice(1), x = { value: w.k && w.v != null ? w.v : "", keep: false }; fill(l, given, x, [["value", "long", ""], ["keep", "bool", ""]], "var"); o.value = x.value || ""; o.keep = String(!!x.keep); seen.push([l.n, o.value]); known.add(n); if (flow.vars.some((y) => y.name === n)) bad(l.n, say("The name “%” is there twice", n), say("Write it once")); else if (flow.vars.length < MAX.list) flow.vars.push(o); continue; }
    if (h === "when") { if (flow.sub) { bad(l.n, say("A sub-shortcut has no triggers"), say("Leave it out")); continue; } const w = l.rest[0] || { k: "" }, k = oneOf(l, w.k, Cat.when, "trigger"); if (!k) continue; if (flow.when.length >= MAX.list) { bad(l.n, say("Too many triggers"), say("At most %", MAX.list)); continue; } for (const m of String(Cat.when[k].h || "").matchAll(/\{(\w+)\}/g)) known.add(m[1]); for (const x of Cat.given(k)) known.add(x); flow.when.push(fill(l, l.rest.slice(1), base(Cat.when, "t", k), fieldsOf(Cat.when, k), k)); mark(flow.when[flow.when.length - 1], l.n); continue; }
    if (h === "only") { if (flow.sub) { bad(l.n, say("A sub-shortcut has no triggers"), say("Use the step %", "if")); continue; } const c = cond(l, l.rest, null) || {}; if (c.o) flow.only.push(c.o); const n = flow.only.length, any = further(flow.only, c.any); if (any) flow.any = true; if (n > 1 && flow.any) bad(l.n, say("“and” and “or” can't be mixed here"), say("Use only one of them, or a formula: %", 'expr e="a > 1 and (b < 2 or c = 3)"')); continue; }
    if (h === "do") { if (doneDo.has(flow)) bad(l.n, say("There are two “do” blocks"), say("Put all steps into one")); doneDo.add(flow); block(flow.steps, 1, l); whole = true; continue; }
    // after the last block an AI often says something more. Only a line that looks like the language is a mistake
    const near = nearest(h, TOP), like = l.rest.some((w) => w.k && w.v !== undefined) || (near && apart(h.toLowerCase(), near) <= 1 && h.length > 2) || own(Cat.steps, h) || own(Cat.when, h);
    if (whole && !like) { note(l.n, say("What follows after the shortcut was left out")); let i = at; for (; i < lines.length; i++) if (/^\s*(shortcut|screen|sub)\s+["“„«]/.test(lines[i])) break; at = i; continue; }
    const step = own(Cat.steps, h); bad(l.n, step ? say("Steps stand between “do” and “end”") : say("“%” isn't known here", (h || l.s).slice(0, 40)), step ? say("Is there an “end” too early?") : near ? say("Did you mean %?", near) : say("Use one of: %", "shortcut, var, when, only, do, sub, screen, part")); if (step && Cat.steps[h].blocks) block([], 1, l);
  }
  for (const f of flows) { if (!doneDo.has(f) && !errors.length) bad(f["\u0000n"], say("“%” has no steps", f.name), say("Write “do”, the steps, and “end”")); delete f["\u0000n"]; }
  for (const { n, o, k, kind, v } of refs) { const low = v.toLowerCase(), mine = kind === "flow" ? flows : kind === "screen" ? screens : [], has = mine.find((x) => x.name.toLowerCase() === low) || (env[kind] || []).find((x) => (x.name || "").toLowerCase() === low); if (has) o[k === "run" ? "flow" : k] = has.id; else if (env.blind) { o[k === "run" ? "flow" : k] = "?" + v; note(n, say("The phone needs a % called “%”", kind === "flow" ? "shortcut" : kind, v)); } else note(n, kind === "flow" ? say("The shortcut “%” isn't there. Choose one afterwards.", v) : kind === "screen" ? say("The screen “%” isn't there. Choose one afterwards.", v) : say("The place “%” isn't there. Choose one afterwards.", v)); if (k === "run") delete o.run; }
  const lone = new Set(); for (const [n, t] of seen) { for (const m of t.matchAll(/\{([A-Za-z_]\w*)\}/g)) if (env.values && !known.has(m[1]) && !lone.has(m[1])) { lone.add(m[1]); note(n, say("Nothing sets the value %. Is its name right?", `{${m[1]}}`)); } if (env.formula && t.includes("{=")) { const w = env.formula(t); if (w) bad(n, say("The formula isn't right"), say("%", String(w).slice(0, 200))); } }
  errors.sort((a, b) => a.line - b.line); return done();
}
const example = ([k, kind, , m = {}]) => (kind === "bool" ? k : `${k}=${kind === "pick" ? Object.keys(m.o).filter(Boolean)[0] : ["num", "dec", "range"].includes(kind) ? m.d ?? m.min ?? 1 : kind === "color" ? "#1971C2" : kind === "days" ? "mon,tue" : kind === "time" ? '"07:30"' : '"…"'}`);
/** a sentence of read() with its values; t translates */
const tell = (m, t) => { let i = 1; return (t ? t(m[0]) : m[0]).replace(/%/g, () => String(m[i++] ?? "")); };

// ---------- the guide for an AI ----------
// Made when the app opens, before the lists are translated: keys and explanations are always English.
const LISTS = {}, listed = new Map();
const PLAIN = (() => {
  const all = []; for (const L of [Cat.when, Cat.cond, Cat.steps, Cat.items]) for (const k in L) for (const f of L[k].f) if (f[1] === "pick") all.push(f); all.push(...Cat.LOOK.filter((f) => f[1] === "pick")); const n = new Map(); for (const f of all) { const s = Object.keys(f[3].o).join("|"); n.set(s, (n.get(s) || []).concat([f])); }
  for (const [s, l] of n) if ((l.length > 1 && s.length > 60) || s.length > 220) { let name = ({ s: "STATE", kind: "KIND", snd: "SOUND", move: "MOVE", out: "MOVE", op: "OP" })[l[0][0]] || l[0][0].toUpperCase(); while (own(LISTS, name)) name += "2"; LISTS[name] = l[0][3].o; listed.set(s, name); }
  const type = ([k, kind, label, m = {}], more) => { const lab = label && more !== false ? label.replace(/\s*\((?!.*\b0:)[^)]*\)$/, "") : "", o = kind === "pick" ? Object.keys(m.o) : [], key = o.join("|"), d = m.d === undefined ? "" : String(m.d);
    const v = kind === "pick" ? (listed.has(key) ? `=${listed.get(key)}${d ? "(" + d + ")" : ""}` : "=" + [d, ...o.filter((x) => x !== d)].filter(Boolean).join("|")) : kind === "bool" ? (m.d === true ? "=false" : "") : ["num", "dec", "range"].includes(kind) ? `=${d || "N"}${m.min !== undefined && m.max !== undefined ? `(${m.min}..${m.max})` : ""}` : kind === "color" ? "=#" : kind === "days" ? "=DAYS" : kind === "time" ? `="${d || "HH:MM"}"` : kind === "date" ? '="YYYY-MM-DD"' : kind === "var" ? `=${d || "VAR"}` : REFS.has(kind) || kind === "app" ? "=" + ({ flow: "SHORTCUT", screen: "SCREEN", place: "PLACE", app: "APP" })[kind] : kind === "emoji" ? "=EMOJI" : `="${/^[\w.:{}-]*$/.test(d) ? d : ""}"`;
    const easy = !lab || kind === "pick" || kind === "color" || kind === "emoji" || ["text", "title", "name", "url", "number", "value", "secs", "mins", "app", "flow", "place", "screen", "save", "days", "at", "date"].includes(k) && lab.length < 26 || lab.toLowerCase().replace(/[^a-z]/g, "") === k; return k + v + (easy ? "" : ` (${lab[0].toLowerCase() + lab.slice(1)})`); };
  const HIDE = new Set(["conds", "rules", "buttons", "plugif", "plugdo", "nfc", "pcflow", "hidden", "pic", "voice", "tone"]), show = (f) => !HIDE.has(f[1]);
  /** "what=soon: mins" when a field only counts for some choices */
  const when = (e, f) => { const m = f[3]; if (!m || !m.show || f[2] === "Colour" && m.more) return ""; for (const p of e.f) if (p[1] === "pick" && p !== f) { const o = Object.keys(p[3].o), yes = o.filter((v) => { try { return m.show({ ...usual(e.f), [p[0]]: v }); } catch { return true; } }); if (yes.length && yes.length < o.length) return yes.length <= 4 ? ` if ${p[0]}=${yes.join("|")}` : ` if ${p[0]} isn't ${o.filter((x) => !yes.includes(x)).join("|")}`; } return ""; };
  const everywhere = Cat.items.text.f.filter((f) => ["w", "color", "fx"].includes(f[0]) && f[1] !== "rules"), common = new Set(everywhere.map((f) => f[0])), gives = (L, k) => (L === Cat.when && Cat.given(k).join() !== "trigger_on" ? ` // {${Cat.given(k).join("} {")}}` : ""), hint = (h) => String(h || "").split(/(?<=[.!?])\s+/).filter((x) => /\{\w+\}|costs? money|at most|in this app's settings/i.test(x)).join(" ");
  const line = (L, k) => { const e = L[k], f = e.f.filter((x) => show(x) && !(x[3] && x[3].look) && !(L === Cat.items && common.has(x[0]))), b = e.f.find((x) => x[1] === "buttons"), cs = e.f.some((x) => x[1] === "conds"), pick = e.f.some((x) => ["plugif", "plugdo", "nfc", "pcflow"].includes(x[1])), h = L === Cat.when ? "" : hint(e.h);
    return `${k}: ${e.n.replace(/[?.]$/, "")}. ${[cs ? "CONDITION" : "", ...f.filter((x) => !(cs && x[0] === "any")).map((x) => type(x) + when(e, x))].filter(Boolean).join(", ")}${b ? `; up to ${b[3].max} button lines` : ""}${e.f.some((x) => x[1] === "rules") && L === Cat.steps ? "; rule lines" : ""}${e.f.some((x) => x[3] && x[3].look) ? "; LOOK" : ""}${e.blocks ? `; then steps${e.blocks.length > 1 ? ", else, steps" : ""}, end` : ""}${pick ? "; the user chooses the rest in the app" : ""}${h ? " // " + h : ""}${gives(L, k)}`.replace(/\. (?=;|$|\/\/)/, " ").replace(/\. $/, "").trim(); };
  const lines = (L) => Object.keys(L).map((k) => line(L, k)).join("\n"), look = Cat.steps.popup.f.filter((x) => x[3] && x[3].look && show(x));
  const sample = (r) => { const f = JSON.parse(JSON.stringify(r)), full = (l, L, key) => (l || []).map((o) => { const n = { ...Cat.make(L, o[key] || "val", key), ...o }; if (L === Cat.steps) { Cat.calm(n); for (const [b] of L[n.k].blocks || []) n[b] = full(n[b], Cat.steps, "k"); if (n.conds) n.conds = full(n.conds, Cat.cond, "c"); } return n; }); const subs = (f.subs || []).map((x) => ({ ...x, sub: true, of: "main", steps: full(x.steps, Cat.steps, "k") })); return f.items ? { flows: subs, screens: [{ ...f, id: "main", ...Cat.CALMSCREEN, items: full(f.items, Cat.items, "k") }] } : { flows: [{ ...f, id: "main", when: full(f.when, Cat.when, "t").map((w) => ({ ...w, off: undefined })), only: full(f.only, Cat.cond, "c"), steps: full(f.steps, Cat.steps, "k") }, ...subs], screens: [] }; };
  const EXAMPLES = [READY.find((r) => r.name === "Battery is low"), READY.find((r) => r.name === "Are you OK?")].filter(Boolean).map(sample);
  EXAMPLES.push({ flows: [{ id: "a", name: "Drink something", icon: "💧", when: [{ ...Cat.make(Cat.when, "every", "t"), mins: 90, from: "09:00", to: "20:00" }], only: [{ ...Cat.make(Cat.cond, "state", "c"), s: "in_call", on: "off" }, { ...Cat.make(Cat.cond, "val", "c"), a: "{= default(glasses, 0)}", op: "lt", b: "8" }], vars: [], steps: [{ ...Cat.calm(Cat.make(Cat.steps, "popup", "k")), title: "Time to drink", text: "{= default(glasses, 0)} of 8 glasses today", buttons: [{ text: "Done", flow: "b" }, { text: "Later" }] }] }, { id: "b", sub: true, of: "a", name: "One more glass", icon: "💧", steps: [{ ...Cat.make(Cat.steps, "set", "k"), name: "glasses", value: "{= default(glasses, 0) + 1}", keep: "true" }, { k: "if", conds: [{ ...Cat.make(Cat.cond, "val", "c"), a: "{glasses}", op: "gt", b: "7" }], then: [{ k: "toast", text: "All done for today" }], else: [{ k: "toast", text: "{= 8 - glasses} to go" }] }] }, { id: "c", name: "New day for the glasses", icon: "🌙", when: [{ ...Cat.make(Cat.when, "time", "t"), at: "00:00" }], steps: [{ ...Cat.make(Cat.steps, "set", "k"), name: "glasses", value: "0", keep: "true" }] }],
    screens: [{ id: "s", name: "Water", ...Cat.CALMSCREEN, color: "#0B1026", items: [{ ...Cat.make(Cat.items, "gauge", "k"), text: "Glasses today", value: "{glasses}", max: "8", rules: [{ a: "{glasses}", op: "lt", b: "4", color: "#E8590C" }] }, { ...Cat.make(Cat.items, "button", "k"), text: "One more", icon: "💧", flow: "b", w: "2", color: "#1971C2" }] }] });
  return { when: lines(Cat.when), cond: lines(Cat.cond), steps: lines(Cat.steps), items: lines(Cat.items), every: everywhere.map((f) => type(f)).join(", "), rule: Cat.RULE.map((f) => type(f)).join(", "), look: look.map((f) => type(f)).join(", "), screen: SCREEN.filter(show).map((f) => type(f)).join(", "), lists: Object.entries(LISTS).map(([n, o]) => `${n}: ${Object.keys(o).filter(Boolean).join(" ")}`).join("\n"), examples: EXAMPLES.map((p) => write(p).trim()) };
})();
/** values: names of what the phone knows. Nothing of the user's is ever in it: no names, places, numbers or contents */
function guide(values = NAMES) {
  return `# How to write a shortcut for the Android app Moonbase Shortcuts

You write automations as text. The user copies your text and pastes it into the app, which shows a preview and says what is wrong. Answer with ONE code block that holds the whole text, and a short explanation outside it, in the user's language. Texts the user will see are in their language too. Ask if something important is unclear.

## Check it first, then hand it over
The checker reads your text, names every mistake with its line, and plays it through step by step with made-up values, without doing anything real. Its report begins with "MOONBASE CHECK".
1. If you can run code: save ${SITE}moonbase-check.js (if you can't download it, ask the user to attach it), put your text into a file and run: node moonbase-check.js shortcut.txt
2. If you can use a web page: open ${SITE}shortcuts.html, put your text into the field and press Check. Nothing leaves the page.
3. If you can do neither: go through your own text line by line with example values. For each line say to yourself what happens, which way each "if" goes and what the variables hold, and compare every kind and name with the lists below. Then tell the user plainly that it is NOT checked yet: they paste it into the app, tap "Copy the check for the AI" and paste that here.
Read the report as if you were the user: is this what they asked for, in every branch? Correct it and check again until there are no mistakes. Lines like "# try battery=12 mood='bad'" in your text play it through once more with those values. Never say you checked it unless you have seen the report for exactly this text.

## Form
- The first line is always: ${HEAD} ${VERSION}
- One trigger, condition or step per line: KIND name=value name=value. Indentation doesn't matter, "end" does.
- Texts are in "quotes": \\n is a new line, \\" a quotation mark. Numbers, single words and colours (#RRGGBB) need no quotes. A switch is just its name (loud); name=false turns it off.
- Lines that begin with # are notes.

shortcut "Name" icon="🔔"        then, in this order:
var NAME value="0" keep         a variable of its own; keep: it stays after the run
when KIND ...                   what starts it. Several lines: any of them. None: the user starts it
only CONDITION                  only if this is true. More lines after it: "and CONDITION" or "or CONDITION", not mixed
do
  steps
end
sub "Name"                      a small shortcut for buttons or for steps used twice; it belongs to the one above and has do ... end
screen "Name"                   a page of the user's own, followed by "part" lines and its subs

- Conditions in steps: if CONDITION, then lines "and ..." / "or ...", steps, else, steps, end. "else if" doesn't exist: put an if inside the else. while CONDITION, repeat and each also close with end.
- Below notify, popup or chip: button "Text" run="Name of a shortcut or sub". Without run it only closes.
- Below anything with rules: rule ${PLAIN.rule}. The first that fits counts.
- Values in texts: {battery}. Formulas: {= battery * 2}, {= default(x, 0)}, {= a > 5 ? 'yes' : 'no'}. With + - * / %, = < > and or not. A value that isn't known is empty.
- The user picks places, apps, screens and shortcuts by name: place="Home", app="Spotify". Use only names the user told you, or ones in your text.
- set keeps a value for this run only; keep=true keeps it for all shortcuts, keep=own for this one alone.
- DAYS: mon,tue,wed or weekdays, weekend, every.

## How the lists read
name="" is a text, name=5 a number (the default), name=a|b one of these (the first is the default), name=# a colour, a name alone is a switch, VAR the name of a variable without braces. Leave out what stays at its default. Never invent kinds or names: if something isn't listed, the app can't do it.

## Triggers (when)
After // are the values a trigger hands to the steps.
${PLAIN.when}

## Conditions (only, if, while, until)
${PLAIN.cond}

## Steps (do)
${PLAIN.steps}
Every step can also have: go (goes on if it fails), off (skipped).
LOOK of popup and ask: ${PLAIN.look}. Leave it out for the calm look of the app.

## Screens
screen "Name" ${PLAIN.screen}
Parts, one line each, "part KIND ...", from top to bottom:
${PLAIN.items}
Every part also: ${PLAIN.every} (w: width in quarters, 4 is the whole line), page=1, and rule lines below it. Something serious (sending, unlocking) gets a button with press=hold.

## Lists
${PLAIN.lists}

## Values that can be used as {name}
${[...new Set(values)].join(" ")}

## What the app can't do
- Switch Wi-Fi, Bluetooth, mobile data, hotspot, NFC or flight mode by itself: the step "settings" opens the page and the user taps. Answer or place calls by itself ("dial" opens the number). Change the alarm volume, or silence everything.
- Read old text messages or the call list; messages come only as they arrive, from their notification.
- Give or change insulin, Boost or Ease-off. Glucose values are for display and handy extras and can come late. Never offer a shortcut as a replacement for the alarms of the app Gluco, and give no advice on doses.
- Know the user's accounts, passwords or keys. Never ask for them; put a note where the user has to fill something in.
- Say openly if a step sends something out of the phone, costs money or deletes something.
The checker works things out; nobody has tried it on the phone yet. Don't claim that it was.

## Examples
${PLAIN.examples.map((x) => "```\n" + x + "\n```").join("\n")}
`;
}
/** does a text that somebody shares with the app hold a shortcut in this language? */
const looksLike = (t) => new RegExp(`^[\\s\`*>]*${HEAD}\\s+v?\\d`, "im").test(String(t).slice(0, MAX.text));
return { VERSION, HEAD, MAX, SITE, NAMES, FLOW, SCREEN, write, read, guide, tell, looksLike, base, usual, fieldsOf, unwrap, Cat };
}
const mine = typeof module !== "undefined" ? require("./catalog.js") : root.Cat, API = build(mine);
/** the same in English, for texts an AI reads, while the app speaks another language */
let en = null; API.english = () => en || (en = build(mine.fresh()));
if (typeof module !== "undefined") module.exports = API; else root.Lang = API;
})(typeof window !== "undefined" ? window : globalThis);
