"use strict";
// The checker for shortcuts as text (lang.js): the mistakes with their lines, what the shortcut would do step by step with made-up values, how its
// pop-ups and screens look, and what it needs. The result is a text an AI reads before it hands its shortcut over. The same file works in the app, on
// the web page and in Node (make-check.js puts them together). Nothing is ever done for real here: no step touches a phone, the internet or a file,
// and a script in a step is not run. Formulas, comparisons and the order of the steps are those of Core.kt; test/shortcuts-check.json holds both to it.
(function (root) {
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k), LONG = 200000;
class Problem extends Error {}
class Enough extends Error {}

// ---------- formulas ----------
const num = (s) => { const t = String(s).trim().replace(/,/g, ".").replace(/%$/, "").trim(); if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?[fd]?$/i.test(t)) return null; const n = parseFloat(t); return isFinite(n) ? n : null; };
function show(v) {
  if (v === null || v === undefined) return ""; if (typeof v !== "number") return String(v); if (!isFinite(v)) throw new Problem("That can't be worked out"); if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v === 0 ? 0 : v);
  const [, sign, a, b = "", e] = /^(-?)(\d)(?:\.(\d+))?e([-+]\d+)$/.exec(v.toExponential(9)), d = a + b, at = +e + 1, t = at <= 0 ? "0." + "0".repeat(-at) + d : at >= d.length ? d + "0".repeat(at - d.length) : d.slice(0, at) + "." + d.slice(at); return sign + (t.includes(".") ? t.replace(/0+$/, "").replace(/\.$/, "") : t);
}
const truth = (v) => (v === null || v === undefined ? false : typeof v === "boolean" ? v : typeof v === "number" ? v !== 0 : !["", "0", "false", "no", "off"].includes(String(v).trim().toLowerCase()));
/** a pattern of somebody else's text. One that repeats inside a repetition can take for ever: it isn't tried */
function rx(s) { if (/\((?:[^()\\]|\\.)*[+*}](?:[^()\\]|\\.)*\)\s*[+*{]/.test(s) || s.length > 500) throw new Problem(`The pattern “${s.slice(0, 40)}” is too involved to be checked. Write a simpler one`); try { return new RegExp(s.replace(/^\(\?i\)/, ""), "i"); } catch { throw new Problem(`The pattern “${s.slice(0, 40)}” isn't right`); } }
function compare(a, op, b) {
  a = String(a); b = String(b); const x = num(a), y = num(b), both = x !== null && y !== null, blank = !a.trim() || !b.trim(), p = a.toLowerCase(), q = b.toLowerCase();
  switch (op) {
    case "==": case "is": return both ? x === y : p.trim() === q.trim(); case "!=": case "not": return !compare(a, "is", b);
    case "<": case "lt": return both ? x < y : blank ? false : p < q; case ">": case "gt": return both ? x > y : blank ? false : p > q;
    case "<=": return compare(a, "lt", b) || compare(a, "is", b); case ">=": return compare(a, "gt", b) || compare(a, "is", b);
    case "has": return p.includes(q); case "hasnot": return !p.includes(q); case "match": return rx(b).test(a.slice(0, 5000)); case "empty": return !a.trim(); case "filled": return !!a.trim();
  } throw new Problem("Unknown comparison " + op);
}
const jsonShow = (v) => (typeof v === "number" ? show(v) : v === null ? "null" : typeof v === "object" ? JSON.stringify(v) : String(v));
function jsonPath(text, path) { let v; try { v = JSON.parse(text.trim()); if (typeof v !== "object" || !v) throw 0; } catch { throw new Problem("The answer isn't JSON"); } for (const k of path.match(/[^.[\]]+/g) || []) v = Array.isArray(v) ? (/^\d+$/.test(k) ? v[+k] : undefined) : v && typeof v === "object" && own(v, k) ? v[k] : undefined; return v === undefined || v === null ? "" : Array.isArray(v) ? (v.every((x) => x === null || typeof x !== "object") ? v.map(jsonShow).join("\n") : JSON.stringify(v)) : jsonShow(v); }
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], two = (n, l = 2) => String(n).padStart(l, "0");
function dated(pat, d) {
  const bad = () => new Problem(`“${pat}” isn't a way to write a date (try d.M.yyyy or HH:mm)`), h = d.getHours(), P = { d: (n) => two(d.getDate(), n), M: (n) => (n < 3 ? two(d.getMonth() + 1, n) : n === 3 ? MONTHS[d.getMonth()].slice(0, 3) : MONTHS[d.getMonth()]), y: (n) => (n === 2 ? two(d.getFullYear() % 100) : two(d.getFullYear(), n)), H: (n) => two(h, n), h: (n) => two(h % 12 || 12, n), m: (n) => two(d.getMinutes(), n), s: (n) => two(d.getSeconds(), n), a: () => (h < 12 ? "AM" : "PM"), E: (n) => (n < 4 ? DAYS[d.getDay()].slice(0, 3) : DAYS[d.getDay()]) }; P.L = P.M; P.u = P.y;
  let out = ""; for (const m of pat.matchAll(/'((?:[^']|'')*)'|([A-Za-z])\2*|[^]/g)) { if (m[1] !== undefined) out += m[1].replace(/''/g, "'") || "'"; else if (m[2]) { const most = { d: 2, H: 2, h: 2, m: 2, s: 2, a: 1, M: 4, L: 4, E: 4 }[m[2]] || 9; if (!own(P, m[2]) || m[0].length > most) throw bad(); out += P[m[2]](m[0].length); } else if (/['{}#]/.test(m[0])) throw bad(); else out += m[0]; } return out;
}
function meters(a, b, c, d) { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 2 * 6371e3 * Math.asin(Math.sqrt(Math.min(1, x))); }
/** get(name): the value of a variable. now: the made-up time */
function formula(src, get, now = new Date()) {
  const t = [], bad = (what) => { throw new Problem(`The formula “${src.trim().slice(0, 60)}” isn't right` + (what ? ` at “${what}”` : "")); }; let p = 0, depth = 0;
  for (let i = 0; i < src.length;) { const c = src[i], rest = src.slice(i); let m;
    if (/\s/.test(c)) i++; else if ((m = /^(\d[\d.]*|\.\d[\d.]*)/.exec(rest))) { t.push(["n", m[0]]); i += m[0].length; } else if (c === "'" || c === '"') { const e = src.indexOf(c, i + 1); if (e < 0) bad(rest); t.push(["s", src.slice(i + 1, e)]); i = e + 1; }
    else if ((m = /^[\p{L}_][\p{L}\p{Nd}_.]*/u.exec(rest))) { t.push({ and: ["o", "&&"], or: ["o", "||"], not: ["o", "!"] }[m[0]] || ["i", m[0]]); i += m[0].length; } else if (/^(&&|\|\||==|!=|<=|>=)/.test(rest)) { t.push(["o", rest.slice(0, 2)]); i += 2; } else if ("+-*/%^<>!=?:(),".includes(c)) { t.push(["o", c === "=" ? "==" : c]); i++; } else bad(c); }
  t.push(["e", ""]); const op = (s) => t[p][0] === "o" && t[p][1] === s && ++p > 0, need = (s) => { if (!op(s)) bad(t[p][1]); }, n = (v) => (typeof v === "number" ? v : typeof v === "boolean" ? null : num(v)), m = (v) => { const x = n(v); if (x === null) throw new Problem(`“${show(v).slice(0, 40)}” isn't a number`); return x; };
  const ternary = () => { if (++depth > 60) bad(""); const a = or(); let r = a; if (op("?")) { const x = ternary(); need(":"); const y = ternary(); r = truth(a) ? x : y; } depth--; return r; };
  const or = () => { let a = and(); while (op("||")) { const b = and(); a = truth(a) || truth(b); } return a; }, and = () => { let a = cmp(); while (op("&&")) { const b = cmp(); a = truth(a) && truth(b); } return a; };
  const cmp = () => { const a = add(); for (const o of ["==", "!=", "<=", ">=", "<", ">"]) if (op(o)) return compare(show(a), o, show(add())); return a; };
  const add = () => { let a = mul(); for (;;) { if (op("+")) { const b = mul(), x = n(a), y = n(b); a = x !== null && y !== null ? x + y : show(a) + show(b); if (typeof a === "string" && a.length > LONG) throw new Problem("The text gets far too long"); } else if (op("-")) a = m(a) - m(mul()); else return a; } };
  const mul = () => { let a = pow(); for (;;) { if (op("*")) a = m(a) * m(pow()); else if (op("/")) { const x = m(a), b = m(pow()); if (b === 0) throw new Problem("Can't divide by 0"); a = x / b; } else if (op("%")) { const b = m(pow()); if (b === 0) throw new Problem("Can't divide by 0"); a = ((m(a) % b) + b) % b; } else return a; } };
  const pow = () => { const a = unary(); return op("^") ? m(a) ** m(pow()) : a; }, unary = () => { if (++depth > 500) bad(""); const r = op("-") ? -m(unary()) : op("!") ? !truth(unary()) : atom(); depth--; return r; };
  const atom = () => { const [k, s] = t[p++]; if (k === "n") return /^(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : bad(s); if (k === "s") return s; if (k === "o" && s === "(") { const v = ternary(); need(")"); return v; } if (k !== "i") return bad(s); if (op("(")) { const a = []; if (!op(")")) { do a.push(ternary()); while (op(",")); need(")"); } return call(s, a); } return s === "true" ? true : s === "false" ? false : s === "pi" ? Math.PI : get(s) ?? ""; };
  function call(f, a) {
    const at = (i) => { if (a[i] === undefined) throw new Problem(`${f}() needs more between its brackets`); return a[i]; }, s = (i) => show(at(i)), d = (i) => m(at(i)), all = () => { at(0); return a.map(m); };
    switch (f) {
      case "round": { const k = 10 ** (a.length > 1 ? d(1) : 0); return Math.floor(d(0) * k + .5) / k; } case "floor": return Math.floor(d(0)); case "ceil": return Math.ceil(d(0)); case "abs": return Math.abs(d(0)); case "sqrt": return Math.sqrt(d(0)); case "min": return Math.min(...all()); case "max": return Math.max(...all());
      case "random": { const lo = Math.ceil(Math.min(d(0), d(1))), hi = Math.floor(Math.max(d(0), d(1))); return hi < lo ? lo : Math.floor((lo + hi) / 2); }           // always the middle one, so the result is the same each time
      case "len": return s(0).length; case "upper": return s(0).toUpperCase(); case "lower": return s(0).toLowerCase(); case "trim": return s(0).trim(); case "replace": { const x = s(0), y = s(1), z = s(2); if (x.length * (z.length + 1) > LONG * 50) throw new Problem("The text gets far too long"); return y === "" ? z + [...x].map((c) => c + z).join("") : x.split(y).join(z); }
      case "part": { const x = s(0), from = Math.max(0, Math.min(x.length, Math.trunc(d(1)) - 1)); return x.slice(from, a.length > 2 ? Math.max(from, from + Math.trunc(d(2))) : undefined); }
      case "split": return (s(0).split(s(1) || "\n")[Math.trunc(d(2)) - 1] ?? "").trim(); case "count": return s(0) ? s(0).split(a.length > 1 ? s(1) || "\n" : "\n").length : 0;
      case "contains": return s(0).toLowerCase().includes(s(1).toLowerCase()); case "starts": return s(0).toLowerCase().startsWith(s(1).toLowerCase()); case "ends": return s(0).toLowerCase().endsWith(s(1).toLowerCase());
      case "match": { const r = rx(s(1)).exec(s(0).slice(0, 5000)); return r ? r[1] ?? (r.length > 1 ? "" : r[0]) : ""; } case "json": return jsonPath(s(0), s(1)); case "encode": try { return encodeURIComponent(s(0)).replace(/[!'()~]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()); } catch { return ""; }
      case "default": { at(1); return s(0).trim() ? a[0] : s(1); } case "now": return Math.floor(now.getTime() / 1000); case "date": return dated(s(0), a.length > 1 ? new Date(d(1) * 1000) : now); case "distance": return meters(d(0), d(1), d(2), d(3));
    } throw new Problem(`There is no function ${f}()`);
  }
  const v = ternary(); if (t[p][0] !== "e") bad(t[p][1]); return v;
}
const HOLE = /\{=([^{}]*)\}|\{([A-Za-z_][\w.]*)\}/g;
const fill = (s, get, now) => { const r = String(s ?? "").replace(HOLE, (_, f, n) => (f !== undefined ? show(formula(f, get, now)) : get(n) ?? "")); if (r.length > LONG) throw new Problem("The text gets far too long"); return r; };
/** what is wrong with the way a formula is written, or "". Which values it will meet nobody knows here, so only its form counts */
function form(src) { let w = ""; for (const v of ["1", "", "Example"]) { try { formula(src, () => v); return ""; } catch (e) { if (!(e instanceof Problem)) return String(e.message); if (/isn't right|There is no function|needs more|isn't a way to write|too involved/.test(e.message)) w = w || e.message; else return ""; } } return w; }
function wrong(text) { for (const m of String(text).matchAll(HOLE)) if (m[1] !== undefined) { const w = form(m[1]); if (w) return w; } return ""; }

// ---------- made-up values ----------
const ON = new Set("wifi_on bluetooth online location_on auto_mode glucose_ok pump_ok sensor_ok screen_on rotation alarm_set pc_on".split(" "));
const PHONE = { battery: "64", charging: "false", place: "Home", lat: "48.137000", lon: "11.575000", wifi: "Home Wi-Fi", network: "wifi", app_name: "Example app", volume: "50", ringer: "normal", brightness: "60", locked: "false", headphones: "false", music: "Example song", artist: "Example artist", steps: "4200", light: "120", event: "Example event", event_start: "16:00", event_place: "Example place", notif_title: "Example title", notif_text: "Example text", storage_free: "40", holiday: "", moving: "still", alarm_next: "06:45", alarm_in: "600",
  glucose: "118", glucose_arrow: "→", glucose_rate: "0", glucose_age: "2", glucose_unit: "mg/dL", glucose_last: "117", glucose_average: "126", glucose_lowest: "82", glucose_highest: "181", glucose_in_range: "84", glucose_curve: "104,108,115,121,126,131,128,122,118", glucose_curve_12: "98,104,120,150,142,130,118", glucose_preview: "116,113,110", glucose_marks: "", glucose_marks_12: "", insulin_active: "1.2", insulin_rate: "0.8", insulin_today: "18", insulin_bolus: "9", insulin_left: "120", carbs_seen: "0", pump_battery: "80", pump_contact: "1", sensor_hours: "96", loop_mode: "auto", boost_left: "", easeoff_left: "", glucose_in_30: "114", glucose_in_60: "110", glucose_in_120: "108", low_in: "", high_in: "", ski_speed: "0", ski_unit: "km/h", ski_going: "" };
const TRIG = { name: "Anna", number: "555 0100", text: "Are you coming?", group: "", in: "Example messenger", title: "Example title", app: "com.example.app", place: "Example place", start: "16:00", artist: "Example artist", value: "12", arrow: "→", rate: "0", age: "2", kind: "clock", at: "06:45", zone: "Europe/Berlin", runs: "3", lifts: "3", top: "2400", drop: "1800", bolus: "1.5", carbs: "30", from: "20", to: "10", what: "photo", folder: "Camera", tag: "04AABBCC", was: "1", now: "1" };

/** everything for one text. Lang: the English language and catalog */
function make(Lang) {
const Cat = Lang.Cat, REFS = ["flow", "screen", "place"];
/** the text, read, with the formulas checked as well. env as for Lang.read */
function read(text, env = {}) {
  const at = env.at || new Map(), r = Lang.read(text, { ...env, at, formula: wrong }), src = String(text).split(/\r\n?|\n/), bad = (n, w) => { if (r.errors.length < Lang.MAX.bad && !r.errors.some((e) => e.line === n)) r.errors.push({ line: n, src: (src[n - 1] || "").trim().slice(0, 160), msg: ["The formula isn't right"], fix: ["%", w] }); };
  const conds = (l) => { for (const c of l || []) if (c.c === "expr") { const w = form(String(c.e || "")); if (w) bad(at.get(c) || 1, w); } };
  for (const f of r.flows) { conds(f.only); Cat.walk(f.steps, (s) => conds(s.conds)); } r.errors.sort((a, b) => a.line - b.line); r.ok = r.ok && !r.errors.length; return r;
}
/** "# try battery=12 mood='bad'": [{ line, v }] */
function tries(text) { const out = [], s = Lang.unwrap(text); if (s) s.lines.forEach((l, i) => { const m = /^\s*(?:#|\/\/)\s*try\b:?\s*(.*)$/i.exec(l); if (!m || out.length >= 40) return; const v = Object.create(null); for (const x of m[1].matchAll(/([A-Za-z_]\w*)\s*=\s*(?:'((?:[^'\\]|\\.)*)'|["“”]((?:[^"“”\\]|\\.)*)["“”]|([^\s,]+))/g)) v[x[1]] = (x[2] ?? x[3] ?? x[4]).replace(/\\n/g, "\n").replace(/\\(.)/g, "$1"); if (Object.keys(v).length) out.push({ line: i + 1, v }); }); return out; }

/** plays one text through. out(line): a line of the report */
function player(r, at, note) {
  const mine = new Map(r.flows.map((f) => [f.id, f])), kept = new Map(), seen = new Set(), drawn = [], name = (l, id, no) => (id ? (l.find((x) => x.id === id) || { name: String(id).replace(/^\?/, "") }).name : no);
  const X = { app: (id) => id || "an app", flow: (id) => (id ? `“${name(r.flows, id)}”` : "a shortcut"), place: (id) => String(id || "a place").replace(/^\?/, ""), screen: (id) => (id ? `“${name(r.screens, id)}”` : "a screen") }, line = (L, key, o) => { try { return L[o[key]].s(o, X); } catch { return L[o[key]].n; } }, q = (s, n = 300) => { s = String(s); return JSON.stringify(s.length > n ? s.slice(0, n) + "…" : s); };
  let ticks = 0, end = Date.now() + 4000;
  /** the values one play starts from. t: the trigger, v: those of a "# try" */
  function world(t, v) {
    const w = { v, t, own: new Map(), was: kept, wild: new Set() }, vars = {}; const first = (s) => String(s || "").split("|")[0].trim(), set = {}; let clock = new Date(2027, 0, 15, 14, 30, 0);
    if (t) { vars.trigger = t.t; for (const k of Cat.given(t.t)) { const x = k.replace("trigger_", ""); vars[k] = x === "on" ? String(t.on ?? "") : TRIG[x] ?? "Example"; } const L = Number(t.level);
      if (t.t === "battery" || t.t === "light" || t.t === "vol" || t.t === "heat") { const low = (t.dir || "below") === "below", n = isFinite(L) ? L : 20; vars.trigger_from = String(low ? n + 1 : n - 1); vars.trigger_to = String(n); if (t.t !== "heat") set[{ battery: "battery", light: "light", vol: "volume" }[t.t]] = String(n); }
      if (t.t === "glucose") { const mmol = isFinite(L) && L > 0 && L < 30, n = isFinite(L) && L > 0 ? L : 118; vars.trigger_value = set.glucose = String(t.what === "below" ? +(n - (mmol ? .1 : 1)).toFixed(1) : t.what === "above" ? +(n + (mmol ? .1 : 1)).toFixed(1) : t.what === "alarm" ? 65 : 118); if (t.what === "falls" || t.what === "rises") { vars.trigger_rate = (t.what === "falls" ? "-" : "") + (t.rate || 2); vars.trigger_arrow = t.what === "falls" ? "↓" : "↑"; } set.glucose_arrow = vars.trigger_arrow; if (t.what === "old") vars.trigger_age = set.glucose_age = String(t.mins || 20); }
      if (t.t === "state") { vars.trigger_what = t.s; set[t.s] = t.on === "off" ? "false" : "true"; set[t.s + "_for"] = String(t.mins || 0); }
      if (t.t === "call" || t.t === "msg") { if (t.who === "name" && t.person) vars.trigger_name = first(t.person); if (t.who === "unknown") vars.trigger_name = t.t === "call" ? "" : "Unknown sender"; if (t.t === "msg") { if (t.chat === "group" || t.group) vars.trigger_group = first(t.group) || "Example group"; if (t.app) vars.trigger_in = t.app; } }
      if (t.text && "trigger_text" in vars) vars.trigger_text = first(t.text); if (t.title && "trigger_title" in vars) vars.trigger_title = first(t.title); if (["wifi", "bt", "wifinear", "btnear", "skiarea", "music"].includes(t.t) && t.name) vars[t.t === "music" ? "trigger_title" : "trigger_name"] = first(t.name); if (["app", "notif", "notifgone"].includes(t.t) && t.app) vars.trigger_app = t.app;
      if (t.t === "wifi") { set.wifi = t.on === "disconnect" ? "" : vars.trigger_name; } if (t.t === "place") { vars.trigger_name = X.place(t.place); set.place = t.on === "leave" ? "" : vars.trigger_name; } if (t.t === "app" && t.on !== "close") set.app_name = t.app; if (t.t === "moving") set.moving = t.on || "walk"; if (t.t === "holiday") set.holiday = "Example holiday"; if (t.t === "power") set.charging = String(t.on !== "unplugged"); if (t.t === "headset") set.headphones = String(t.on !== "out"); if (t.t === "steps" && t.n) set.steps = String(t.n); if (t.t === "var" || t.t === "value") vars.trigger_value = t.t === "value" ? String(t.b ?? "") : "12";
      const hm = /^(\d\d?):(\d\d)$/.exec(t.at || ""); if (hm) clock.setHours(+hm[1], +hm[2]); if (t.t === "sun") clock.setHours(t.ev === "sunrise" ? 8 : 16, 40); if (t.t === "date" && /^\d{4}-\d\d-\d\d$/.test(t.date || "")) { const [y, m, d] = t.date.split("-"); clock.setFullYear(+y, m - 1, +d); } else if ((t.days || []).length) for (let i = 0; i < 7 && !t.days.includes(clock.getDay()); i++) clock.setDate(clock.getDate() + 1); }
    if (/^\d{4}-\d\d-\d\d$/.test(v.date || "")) { const [y, m, d] = v.date.split("-"); clock.setFullYear(+y, m - 1, +d); } if (own(v, "weekday")) { const d = DAYS.findIndex((x) => x.slice(0, 3).toLowerCase() === v.weekday.slice(0, 3).toLowerCase()); if (d >= 0) while (clock.getDay() !== d) clock.setDate(clock.getDate() + 1); } { const hm = /^(\d\d?):(\d\d)$/.exec(v.time || ""); if (hm) clock.setHours(+hm[1], +hm[2]); }
    for (const k in v) if (/^trigger/.test(k)) vars[k] = v[k];
    w.now = clock; w.vars = vars; w.live = (n) => { const y = { time: two(clock.getHours()) + ":" + two(clock.getMinutes()), date: `${clock.getFullYear()}-${two(clock.getMonth() + 1)}-${two(clock.getDate())}`, weekday: DAYS[clock.getDay()], hour: String(clock.getHours()), minute: String(clock.getMinutes()) }; const x = own(y, n) ? y[n] : own(v, n) ? v[n] : own(set, n) ? set[n] : own(PHONE, n) ? PHONE[n] : own(Cat.STATES, n) ? String(ON.has(n)) : /_for$/.test(n) && own(Cat.STATES, n.slice(0, -4)) ? (truth(w.live(n.slice(0, -4))) ? "15" : "0") : Lang.NAMES.includes(n) ? "12" : undefined; if (x !== undefined) w.wild.add(n); return x; };
    return w;
  }
  /** a run, as in Core.kt: whose variable is meant, nearest first */
  function Run(flow, given, w, depth, parent, apart, out) {
    const local = Object.create(null), vars = parent && !apart ? parent.vars : Object.assign(Object.create(null), parent ? {} : given), owner = flow.of || flow.id, me = { vars, local, result: "", all: () => ({ ...vars, ...local }) }; let quiet = 0;
    const ownKey = (n) => owner + "\n" + n, get = me.get = (n) => local[n] ?? vars[n] ?? w.own.get(ownKey(n)) ?? w.own.get("\n" + n) ?? (own(w.v, n) && !w.vars[n] ? w.live(n) : undefined) ?? w.live(n), F = (s) => fill(s, get, w.now), say = (d, s) => { if (!quiet) out("  ".repeat(d) + s); };
    const put = (n, v, d) => { n = String(n || "").trim(); if (!n) return; if (v.length > LONG) throw new Problem("The text gets far too long"); if (n in local) local[n] = v; else if (n in vars) vars[n] = v; else if (w.own.has(ownKey(n))) w.own.set(ownKey(n), v); else if (w.own.has("\n" + n)) w.own.set("\n" + n, v); else vars[n] = v; if (d !== undefined) say(d, `-> ${n} = ${q(v)}`); };
    /** a value a step brings: the one of "# try", or a made-up one */
    const bring = (n, v, d) => { const x = own(w.v, n) ? w.v[n] : v; put(n, x, d); };
    if (parent) Object.assign(local, given); for (const x of flow.vars || []) { let v = ""; try { v = F(x.value); } catch (e) { note(at.get(flow), `The start value of ${x.name}: ${e.message}`); } if (x.keep === "true" || x.keep === true) { if (!w.own.has(ownKey(x.name))) w.own.set(ownKey(x.name), own(w.v, x.name) ? w.v[x.name] : v); } else local[x.name] = given[x.name] ?? (own(w.v, x.name) ? w.v[x.name] : v); }
    const val = (s, k, d) => { const x = F(s[k] ?? ""); if (!x.trim()) return d; const n = num(x); if (n === null) throw new Problem(`“${x.slice(0, 40)}” isn't a number`); return n; };
    const mins = (s) => { const m = /^(\d{1,2}):(\d\d)$/.exec(String(s || "").trim()); return m ? m[1] * 60 + +m[2] : null; };
    /** [is it so, why] */
    const check = me.check = (c) => {
      const yes = (c.on ?? "yes") === "yes", got = (s) => (String(s ?? "").includes("{") ? `${s} is ${q(F(s), 80)}` : "");
      switch (c.c) {
        case "time": { const a = mins(F(c.from)), b = mins(F(c.to)), n = w.now.getHours() * 60 + w.now.getMinutes(); return [a === null || b === null || (a <= b ? n >= a && n < b : n >= a || n < b), "it is " + w.live("time")]; }
        case "days": return [!(c.days || []).length || c.days.includes(w.now.getDay()), "it is " + DAYS[w.now.getDay()]];
        case "place": { const p = X.place(c.place), here = own(w.v, "place") || (w.t && w.t.t === "place") ? w.live("place").toLowerCase() === p.toLowerCase() : true; return [here === ((c.on || "at") === "at"), here ? "at " + p : "not at " + p]; }
        case "holiday": { const h = !!w.live("holiday"); return [h === yes, h ? "a holiday" : "no holiday"]; }
        case "state": { const v = w.live(c.s) ?? "", m = val(c, "mins", 0), f = m > 0 ? num(w.live(c.s + "_for") ?? "") ?? 0 : 0; return [v.trim() !== "" && truth(v) === ((c.on || "on") === "on") && (m <= 0 || f >= m), `${c.s} is ${v === "" ? "unknown" : v}` + (m > 0 ? ` for ${f} min` : "")]; }
        case "range": { const v = num(F(c.a)), lo = num(F(c.from)), hi = num(F(c.to)); return [v !== null && (v >= (lo ?? -Infinity) && v <= (hi ?? Infinity)) === ((c.on || "in") === "in"), got(c.a)]; }
        case "app": { const x = (c.is || "installed") === "installed" || w.live("app_name") === c.app; return [x === yes, `${X.app(c.app)}: ${x ? "yes" : "no"}`]; }
        case "flow": { const x = c.is === "on"; return [x === yes, `${X.flow(c.flow)} is ${x ? "on" : "not running"}`]; }
        case "plug": return [yes, "another app answers this"];
        case "expr": { const v = formula(String(c.e || ""), get, w.now); return [truth(v), [...new Set(String(c.e).replace(/'[^']*'|"[^"]*"/g, " ").match(/[A-Za-z_]\w*(?![\w(])/g) || [])].filter((n) => !["and", "or", "not", "true", "false", "pi"].includes(n)).slice(0, 6).map((n) => `${n} is ${q(get(n) ?? "", 60)}`).join(", ")]; }
        default: return [compare(F(c.a), c.op || "is", F(c.b)), [got(c.a), got(c.b)].filter(Boolean).join(", ")];
      }
    };
    const checks = me.checks = (l, any) => { if (!(l || []).length) return [true, ""]; const a = l.map((c) => [check(c), line(Cat.cond, "c", c)]); return [any ? a.some((x) => x[0][0]) : a.every((x) => x[0][0]), a.map(([[y, why], s]) => `${s}: ${y ? "yes" : "no"}${why ? " (" + why + ")" : ""}`).join(any ? " OR " : " AND ")]; };
    const later = []; me.later = later;
    /** the texts of a step as they would be, and what is chosen about its look */
    const details = (e, s, d) => { const look = [], b = Lang.base(Cat.steps, "k", s.k); for (const [k, kind, label, m = {}] of e.f) { const x = s[k]; if (x === undefined || x === "" || (m.show && !m.show(s))) continue; if (["text", "long", "code"].includes(kind) && kind !== "code") { if (String(x).includes("{")) say(d, `${k}: ${q(F(x))}`); } else if (["color", "range", "pick"].includes(kind) && m.look && String(x) !== String(b[k] ?? "")) look.push((label || k) + " " + (kind === "pick" ? (m.o || {})[x] || x : x)); } if (e.f.some((f) => f[0] === "style")) say(d, "look: " + (look.join(", ") || "the usual one, a calm box in the middle")); };
    const press = (s, d) => { const l = (s.buttons || []).filter((b) => b.text); return l.length ? "buttons: " + l.map((b) => `[${F(b.text)}]` + (b.flow ? ` starts ${X.flow(b.flow)}` : "")).join(" ") : ""; }, go = (id, how) => { if (id) later.push({ id, how, given: (mine.get(id) || {}).sub ? me.all() : {} }); };
    function act(s, d) {
      const e = Cat.steps[s.k], save = String(s.save || "").trim(), keep = (v) => { if (save) bring(save, v, d); }, f = (k) => F(s[k] ?? ""); details(e, s, d);
      switch (s.k) {
        case "popup": { const l = (s.buttons || []).filter((b) => b.text).map((b) => ({ t: F(b.text), f: b.flow })), b = l.find((x) => x.t === (w.v.tap ?? w.v[save])) || l[0] || { t: "OK" }; if (!quiet) drawn.push({ kind: "popup", line: at.get(s), def: { ...s, title: f("title"), text: f("text"), buttons: l.map((x) => ({ text: x.t })), pic: "" } }); say(d, press(s) || "one button: [OK]"); say(d, `the user taps [${b.t}] (made up)`); if (save) put(save, b.t, d); go(b.f, `the button [${b.t}]`); for (const x of l) if (x !== b) go(x.f, `the button [${x.t}]`); break; }
        case "ask": { const o = f("options").split("\n").map((x) => x.trim()).filter(Boolean), n = save || "answer"; if (s.what === "list" && !o.length) throw new Problem("The list to choose from is empty"); if (!quiet) drawn.push({ kind: "popup", line: at.get(s), def: { ...s, ask: s.what || "text", title: f("title"), text: f("text"), preset: f("preset"), options: o, pic: "", buttons: [] } }); if (s.what === "list") say(d, "to choose from: " + o.slice(0, 12).map((x) => q(x, 60)).join(", ")); vars.ok = "true"; say(d, "the user answers (made up)"); bring(n, s.what === "yesno" ? "yes" : s.what === "list" ? o[0] : f("preset") || (s.what === "number" ? "5" : "Example"), d); break; }
        case "notify": case "chip": if (press(s)) say(d, press(s)); for (const b of s.buttons || []) go(b.flow, `the button [${F(b.text)}]`); go(s.tap, "a tap on it"); break;
        case "screen": { const c = r.screens.find((x) => x.id === s.screen); if (c) { say(d, "the screen is described below; the shortcut goes on meanwhile"); c["\u0000v"] = c["\u0000v"] || { get, w, all: me.all() }; } break; }
        case "photo": keep("photo.jpg"); break; case "record": keep("recording.m4a"); break; case "locate": case "weather": case "travel": case "address": if (s.k !== "address" || vars.lat === undefined) { bring("lat", "48.137000"); bring("lon", "11.575000"); bring("accuracy", "12"); bring("map", "https://www.openstreetmap.org/"); if (s.k === "locate") say(d, "-> lat, lon, accuracy, map (made up)"); }
          if (s.k === "weather") { for (const [k, v] of Object.entries({ temp: "12", feels_like: "10", wind: "14", rain_in: "", rain_chance: "20", temp_min: "6", temp_max: "15" })) bring(k, v); say(d, `-> temp ${q(get("temp"))}, feels_like, wind, rain_in ${q(get("rain_in"))}, rain_chance, temp_min, temp_max (made up)`); bring(save || "weather", "Cloudy", d); } if (s.k === "travel") { bring("travel_km", "18"); bring(save || "travel", "25", d); } if (s.k === "address") { bring("city", "Example town"); bring("street", "Example street"); bring(save || "address", "Example street 1, Example town", d); } break;
        case "scan": bring(save || "scan", s.what === "text" ? "Example words" : "https://example.com/", d); break; case "listen": vars.ok = "true"; bring(save || "answer", "Example words", d); break; case "contact": bring("name", f("name")); bring(save || "number", "555 0100", d); break; case "pcwin": bring(save || "open", "true", d); break; case "watch": bring("watch_secs", "90"); bring(save || "watch", "1:30", d); break;
        case "ai": say(d, "the AI's answer is made up"); bring(save || "answer", "Example answer", d); break; case "home": if (s.do === "state") bring(save || "state", "on", d); break; case "js": say(d, "the script is not run here"); keep("Example result"); break;
        case "http": { if (!f("url").trim()) throw new Problem("That isn't a web address"); vars.status = "200"; const n = save || "answer", p = f("path").trim(); if (!own(w.v, n)) say(d, `the answer is made up; for the real shape write # try ${n}='…'`); bring(n, p ? "12" : '{"example": 12}', d); break; }
        case "file": { const n = f("name").trim(); if (!n || n.length > 80 || /[/\\:*?"<>|]/.test(n) || n.startsWith(".")) throw new Problem(`“${n}” can't be a file's name`); if (s.op === "read") keep("Example line 1\nExample line 2"); break; }
        default: for (const [k, kind] of e.f) if (["num", "dec", "range"].includes(kind) || (["vol", "bright"].includes(s.k) && k === "level")) val(s, k, 0);
      }
    }
    function block(l, d) { for (const s of l || []) { if (++ticks > 20000 || Date.now() > end) throw new Problem(Date.now() > end ? "This takes too long to be played through" : "Stopped after 20000 steps: it looks like it goes round in circles"); seen.add(s); const n = `line ${at.get(s) || "?"}`; if (s.off) { say(d, `${n}  (switched off) ${line(Cat.steps, "k", s)}`); continue; }
      try { step(s, d, n); } catch (e) { if (!(e instanceof Problem)) throw e; const deep = e["\u0000told"]; if (!deep) { e["\u0000told"] = true; out("  ".repeat(d + 1) + "FAILS: " + e.message + (s.go ? " (it goes on, because of “go”)" : " -> the shortcut stops here")); if (!s.go) note(at.get(s), e.message); } if (!s.go) throw e; vars.error = e.message; e["\u0000told"] = false; } } }
    /** a loop: what is the same again isn't written down again */
    const rounds = (d) => { let n = 0; const was = quiet; return { next() { if (++n === 4 && !quiet) { out("  ".repeat(d + 1) + "… and so on (further rounds are played but not shown)"); quiet = 1; } }, done() { quiet = was; } }; };
    const aside = (l, how, d) => { if ((l || []).length && !quiet) later.push({ steps: l, how, vars: { ...vars }, local: { ...local }, d }); };
    function step(s, d, n) {
      const say1 = (x) => say(d, `${n}  ${x}`), txt = line(Cat.steps, "k", s);
      switch (s.k) {
        case "note": say1(txt); return;
        case "if": { const [y, why] = checks(s.conds, s.any); say1(`If ${why || "(no condition)"} -> ${y ? "THEN" : (s.else || []).length ? "ELSE" : "nothing, goes on after the end"}`); aside(y ? s.else : s.then, `the ${y ? "“else”" : "“then”"} of ${n}`, d); block(y ? s.then : s.else, d + 1); return; }
        case "repeat": { const c = Math.max(0, Math.min(10000, Math.trunc(val(s, "n", 1)))); say1(`${txt}: ${c} times`); const o = rounds(d); try { for (let i = 1; i <= c; i++) { vars.index = String(i); ticks++; o.next(); say(d + 1, `round ${i}`); block(s.do, d + 1); } } finally { o.done(); } if (!c) aside(s.do, "the inside of " + n, d); return; }
        case "each": { const l = F(s.list).split(s.sep || "\n").map((x) => x.trim()).filter(Boolean), v = s.as || "item"; say1(`For each of ${l.length} entries, as {${v}}`); const o = rounds(d); try { l.forEach((x, i) => { vars.index = String(i + 1); o.next(); put(v, x); say(d + 1, `round ${i + 1}: ${v} = ${q(x)}`); block(s.do, d + 1); }); } finally { o.done(); } if (!l.length) aside(s.do, "the inside of " + n, d); return; }
        case "while": { let c = 0; const o = rounds(d); try { for (;;) { const [y, why] = checks(s.conds, s.any); if (!y) { say(d, c ? `${n}  not any more after ${c} round${c > 1 ? "s" : ""}: ${why}` : `${n}  While ${why} -> not even once`); break; } ticks++; if (!c) say1("While " + why); o.next(); const was = JSON.stringify([vars, local, [...w.own]]); c++; block(s.do, d + 1); if (JSON.stringify([vars, local, [...w.own]]) === was) { quiet = 0; say(d, `${n}  nothing in the block changes the condition: it goes on until the phone's values change. Here it ends after one round`); break; } } } finally { o.done(); } if (!c) aside(s.do, "the inside of " + n, d); return; }
        case "wait": say1(`${txt}: ${show(Math.max(0, val(s, "secs", 1)))} s`); return;
        case "until": { const [y, why] = checks(s.conds, s.any); say1(`Wait until ${why}` + (y ? " -> already so" : ` -> not yet; at most ${show(val(s, "max", 60))} s. Here it is taken to come true`)); bring("ok", "true"); return; }
        case "stop": say1(txt); throw new Enough(); case "return": me.result = F(s.value); say1(`${txt} -> hands back ${q(me.result)}`); throw new Enough();
        case "set": { const k = String(s.name || "").trim(); if (!k) throw new Problem("Give the variable a name: letters, digits and _ only"); const v = F(s.value); if (s.keep === "true" || s.keep === "own") { w.own.set(s.keep === "own" ? ownKey(k) : "\n" + k, v); delete vars[k]; delete local[k]; } else put(k, v); say1(`Set ${k} = ${q(v)}` + (s.keep === "true" ? " (stays, for all shortcuts)" : s.keep === "own" ? " (stays, only for this shortcut)" : "")); return; }
        case "unset": { const k = String(s.name || "").trim(); if (k in local) delete local[k]; else if (k in vars) delete vars[k]; else if (!w.own.delete(ownKey(k))) w.own.delete("\n" + k); say1(txt); return; }
        case "add": { const k = String(s.name || "").trim(), old = get(k) ?? "", v = old === "" ? F(s.value) : old + "\n" + F(s.value); put(k, v); say1(`Add to ${k}: now ${q(v)}`); return; }
        case "run": { if (depth >= 8) throw new Problem("Too many shortcuts inside each other"); const f = mine.get(s.flow), g = {}; for (const l of F(s.with).split("\n")) { const m = /^\s*([A-Za-z_]\w{0,40})\s*=(.*)$/.exec(l); if (m) g[m[1]] = m[2].trim(); } say1(txt + (Object.keys(g).length ? " with " + Object.entries(g).map(([k, v]) => `${k} = ${q(v)}`).join(", ") : "")); if (!f) { if (!s.flow) throw new Problem("The shortcut to run is gone"); say(d + 1, "it isn't in this text: what it does is not known here"); if (s.save) bring(s.save, "Example result", d + 1); return; } const c = Run(f, g, w, depth + 1, me, s.apart === true, (x) => say(d + 1, x)); seen.add(f); try { c.block(f.steps, 0); } catch (e) { if (!(e instanceof Enough)) throw e; } finally { later.push(...c.later); } if (s.save) put(s.save, c.result, d + 1); return; }
        default: say1(txt); act(s, d + 1);
      }
    }
    me.block = block; me.adopt = (x) => { for (const k in vars) delete vars[k]; for (const k in local) delete local[k]; Object.assign(vars, x.vars); Object.assign(local, x.local); }; return me;
  }
  return { X, line, q, world, Run, seen, drawn, mine, over: () => ticks > 20000 || Date.now() > end };
}

/** a screen as text: its rows, what each part shows and starts. get: the values */
function sketch(d, P, get, now, note, at) {
  const out = [], F = (s, o) => { try { return fill(s, get, now); } catch (e) { note(at.get(o), e.message); return "⚠ " + e.message; } }, pages = Math.max(1, d.pages || 1), full = { ...d, pic: "", items: [] };
  for (let p = 0; p < pages; p++) { if (pages > 1) out.push(`page ${p + 1}:`); let row = [], used = 0; const flush = () => { if (row.length) out.push("  | " + row.join(" | ") + " |"); row = []; used = 0; };
    for (const it of d.items.filter((x) => (x.p || 0) === p)) { const e = Cat.items[it.k], w = Number(it.w) || 4, t = F(it.text, it), v = it.var ? get(it.var) : undefined, runs = ["flow", "up", "long", "down", "left", "right"].filter((k) => it[k] && e.f.some((f) => f[0] === k && f[1] === "flow")).map((k) => `${k === "flow" ? "starts" : k + ":"} ${P.X.flow(it[k])}`);
      const x = [e.n, t && P.q(t, 120), it.list ? "with " + F(it.list, it).split("\n").filter((y) => y.trim()).slice(0, 8).map((y) => P.q(y, 40)).join(", ") : "", it.value !== undefined ? `shows ${P.q(F(it.value, it), 80)}` + (it.max ? ` of ${F(it.max, it)}` : "") : "", it.var ? `{${it.var}} is ${P.q(v ?? "", 40)}` : "", it.k === "image" ? "from " + F(it.url, it) : "", ...runs, it.color ? it.color : "", (it.rules || []).length ? `${it.rules.length} rule${it.rules.length > 1 ? "s" : ""} for its colour` : "", d.free ? `at x=${it.x || 0}% y=${it.y || 0} width=${it.pw || 100}%` : ""].filter(Boolean).join(" ");
      if (d.free) out.push("  " + x); else { if (used + w > 4) flush(); row.push(x); used += w; } }
    flush(); }
  return { out, full };
}

const RULE = "=".repeat(60);
/** the whole result: { ok, text, shots, read }. shots: what the browser can draw */
function report(text) {
  const at = new Map(), r = read(text, { at, blind: true, values: Lang.NAMES }), out = [], bad = r.errors.map((e) => ({ line: e.line, src: e.src, msg: Lang.tell(e.msg), fix: Lang.tell(e.fix) })), notes = r.notes.map((n) => ({ line: n.line, msg: Lang.tell(n.msg) })), fails = [], shots = [];
  const fail = (line, msg) => { if (!fails.some((x) => x.line === line && x.msg === msg)) fails.push({ line: line || 1, msg }); }, src = String(text).split(/\r\n?|\n/), body = [], say = (s = "") => body.push(s);
  if (!bad.length) {
    const P = player(r, at, fail), T = tries(text), used = new Set(), heads = r.flows.filter((f) => !f.sub), top = Math.min(...[...r.flows, ...r.screens].map((x) => at.get(x) || 1)), starts = [...heads, ...r.screens].map((x) => at.get(x) || 1).sort((a, b) => a - b), of = (x) => { const a = at.get(x) || 1, b = starts.find((n) => n > a) || Infinity; return T.filter((t) => t.line < top || (t.line >= a && t.line < b)); };
    const later = (list, w, done, d) => { while (list.length && !P.over()) { const x = list.shift(); if (x.steps) { if (x.steps.every((s) => P.seen.has(s))) continue; say(); say(`Not reached above, played on its own: ${x.how}, with the values from there`); const run = P.Run(x.flow, {}, w, 0, null, false, (s) => say("  " + s)); run.adopt(x); go(run, x.steps, x.flow, w); list.push(...run.later.map((y) => ({ flow: x.flow, ...y }))); }
        else { const f = P.mine.get(x.id); if (!f || done.has(f.id)) continue; done.add(f.id); P.seen.add(f); say(); say(`${x.how} starts “${f.name}” (line ${at.get(f)}):`); const run = P.Run(f, x.given, w, 0, null, false, (s) => say("  " + s)); go(run, f.steps, f, w); list.push(...run.later.map((y) => ({ flow: f, ...y }))); } } };
    const go = (run, steps, f, w) => { let how = "It ends."; try { run.block(steps, 0); } catch (e) { if (e instanceof Enough) how = "It ends there."; else if (e instanceof Problem) how = "It ends there with a mistake."; else throw e; } const v = Object.entries(run.all()).filter(([k]) => !k.startsWith("trigger")), k = [...w.own].map(([n, x]) => [n.split("\n")[1] + " (stays)", x]); say("  " + how + (v.length + k.length ? " Variables: " + [...v, ...k].slice(0, 24).map(([n, x]) => `${n}=${P.q(x, 60)}`).join(", ") : "")); };
    for (const f of heads) {
      say(RULE); say(`SHORTCUT ${f.icon} “${f.name}” (line ${at.get(f)})`); say(f.when.length ? "Starts by itself:" : "Starts only when the user starts it."); for (const t of f.when) say(`  line ${at.get(t)}  ${P.line(Cat.when, "t", t)}${t.off ? " (switched off)" : ""}`); if (f.only.length) say(`But only if ${f.only.map((c) => P.line(Cat.cond, "c", c)).join(f.any ? " or " : " and ")}`);
      const mine = of(f), plays = f.when.length ? f.when.slice(0, 3).map((t) => ({ t, v: {} })) : [{ t: null, v: {} }]; for (const t of mine.slice(0, 6)) plays.push({ t: f.when[0] || null, v: t.v, line: t.line }); if (f.when.length > 3) say(`(played with the first 3 of ${f.when.length} triggers)`);
      const told = new Map(); plays.forEach((p, i) => { if (P.over()) return; const from = body.length; const w = P.world(p.t, p.v); say(); say(`PLAY ${i + 1}${p.line ? ` with the values of line ${p.line}: ${Object.entries(p.v).map(([k, v]) => `${k}=${P.q(v, 60)}`).join(" ")}` : ""}: ${p.t ? "started by “" + P.line(Cat.when, "t", p.t) + "”" : "started by hand"}`); const g = Object.entries(w.vars).filter(([k]) => k !== "trigger"); say(`  It is ${w.live("weekday")}, ${w.live("date")}, ${w.live("time")}.` + (g.length ? " Handed over: " + g.map(([k, v]) => `${k}=${P.q(v, 80)}`).join(", ") : ""));
        const run = P.Run(f, w.vars, w, 0, null, false, (s) => say("  " + s)); if (p.t && f.only.length) { try { const [y, why] = run.checks(f.only, f.any); say(`  Only if ${why} -> ${y ? "it runs" : "it would NOT run. Played all the same, to show the rest"}`); } catch (e) { if (!(e instanceof Problem)) throw e; fail(at.get(f.only[0]), e.message); say("  Only if: FAILS: " + e.message); } }
        go(run, f.steps, f, w); later(run.later.map((y) => ({ flow: f, ...y })), w, new Set(), 0); const known = [...w.wild].filter((n) => !own(p.v, n) && !["time", "date", "weekday"].includes(n)); if (known.length) say(`  Made-up values of the phone: ${known.slice(0, 20).map((n) => `${n}=${P.q(w.live(n), 40)}`).join(", ")}`); const all = body.slice(from + 3).join("\n"), was = told.get(all); if (was) body.splice(from + 3, body.length, `  Everything goes as in PLAY ${was}.`); else told.set(all, i + 1); });
      for (const t of mine) for (const k in t.v) if (!Lang.NAMES.includes(k) && !/^(trigger\w*|tap|ok|hour|minute|index|item)$/.test(k) && !src.some((l, i) => i !== t.line - 1 && !/^\s*(#|\/\/)/.test(l) && new RegExp("\\b" + k + "\\b").test(l))) notes.push({ line: t.line, msg: `“# try”: nothing in the text uses “${k}”` });
    }
    for (const d of r.screens) { const s = d["\u0000v"], w = s ? s.w : P.world(null, (of(d)[0] || { v: {} }).v), start = Object.create(null); if (!s) for (const it of d.items) if (it.var) start[it.var] = own(w.v, it.var) ? w.v[it.var] : it.k === "switch" ? "false" : it.k === "choice" ? String(it.list || "").split("\n")[0].trim() : it.k === "input" ? "" : String(it.min ?? 0); const get = s ? (n) => s.get(n) ?? (d.items.some((i) => i.var === n) ? "" : undefined) : (n) => start[n] ?? w.live(n); delete d["\u0000v"];
      say(RULE); say(`SCREEN “${d.name}” (line ${at.get(d)}), four columns wide${d.free ? ", parts placed freely" : ""}`); const k = sketch(d, P, get, w.now, fail, at); k.out.forEach((x) => say(x)); shots.push({ kind: "screen", line: at.get(d), def: { ...d, pic: "" }, get: (x) => { try { return fill(x, get, w.now); } catch { return ""; } } });
      const list = d.items.flatMap((it) => Cat.items[it.k].f.filter((f) => f[1] === "flow" && it[f[0]]).map((f) => ({ id: it[f[0]], how: `“${it.text || Cat.items[it.k].n}” on the screen`, given: (P.mine.get(it[f[0]]) || {}).sub ? { ...(s ? s.all : {}), ...start } : {} }))).filter((x) => !P.seen.has(P.mine.get(x.id))); later(list, w, new Set(), 0); }
    const alone = r.flows.filter((f) => f.sub && !P.seen.has(f)); for (const f of alone) notes.push({ line: at.get(f), msg: `Nothing starts the sub-shortcut “${f.name}”` });
    if (P.over()) fail(1, "It takes too many steps or too long to be played through to the end. Is there a loop that never ends?"); for (const x of P.drawn) if (shots.length < 24 && !shots.some((y) => y.kind === "popup" && y.line === x.line)) shots.push(x);
    const need = [...new Set(r.flows.flatMap((f) => Cat.needsOf(f)))]; say(RULE); say("WHAT IT NEEDS"); say(need.length ? need.map((k) => `  ${Cat.NEED[k][0]}: ${Cat.NEED[k][1]}`).join("\n") : "  No permissions."); const risk = []; const add = (L, key, o, T1) => { const k = (T1[o[key]] || "").split(" ").filter(Boolean); if (k.length) risk.push(`  line ${at.get(o)}  ${L === Cat.items ? Cat.items[o.k].n : P.line(L, key, o)}: ${k.map((x) => Cat.RISKS[x].toLowerCase()).join(", ")}`); };
    for (const f of r.flows) { for (const t of f.when) add(Cat.when, "t", t, Cat.RISK.when); Cat.walk(f.steps, (s) => add(Cat.steps, "k", s, Cat.RISK.steps)); } for (const d of r.screens) for (const it of d.items) add(Cat.items, "k", it, Cat.RISK.items); say(); say("WHAT THE USER IS WARNED OF BEFORE IMPORTING"); say(risk.length ? risk.slice(0, 60).join("\n") : "  Nothing: it sends nothing, reads nothing private and changes no settings.");
  }
  shots.sort((a, b) => a.line - b.line); const n = bad.length + fails.length; out.push("MOONBASE CHECK", n ? `RESULT: ${n} MISTAKE${n > 1 ? "S" : ""}. Correct ${n > 1 ? "them" : "it"} in the whole text, then check again.` : "RESULT: no mistakes. Read below what it does: is it what the user asked for, in every branch?", "Nothing was done for real: no phone, no internet. The values are made up; “# try battery=12 mood='bad'” in the text plays it with others.");
  if (n) { out.push("", "MISTAKES"); for (const e of bad) out.push(`Line ${e.line}: ${e.src}`, `  Wrong: ${e.msg}`, `  Right: ${e.fix}`); for (const e of fails.sort((a, b) => a.line - b.line)) out.push(`Line ${e.line}: ${(src[e.line - 1] || "").trim().slice(0, 160)}`, `  Fails when played with these values: ${e.msg}`); }
  if (notes.length) { out.push("", "NOT SURE"); for (const x of notes.slice(0, 40)) out.push(`Line ${x.line}: ${x.msg}`); } const all = body.length > 1500 ? [...body.slice(0, 1500), "… the rest is left out"] : body; if (all.length) out.push("", ...all); return { ok: !n, text: out.join("\n") + "\n", shots, read: r };
}
return { read, report };
}

/** pictures of the pop-ups and screens, for a browser. box: where they go */
function draw(box, shots) {
  const doc = box.ownerDocument, V = root.View; for (const x of shots) { const h = doc.createElement("h2"), p = doc.createElement("div"); h.textContent = `${x.kind === "popup" ? "Pop-up" : "Screen “" + x.def.name + "”"}, line ${x.line}`; box.append(h, p);
    if (x.kind === "popup") { p.className = "shot"; const c = V.popup(x.def, () => {}, { room: 600 }); p.append(c.box); continue; }
    p.className = "phone"; let page = 0; const d = { ...x.def, id: "", items: x.def.items.map((i) => (i.k === "image" || i.k === "map" ? { ...i, k: "text", text: i.k === "map" ? "🗺️ Map" : "🖼️ Picture", card: true, size: "m", align: "center" } : i)) }, again = () => { p.replaceChildren(); const v = V.screen(d, { page, still: true, calm: true, turned: (n) => { page = n; again(); }, fill: (l) => l.map(x.get), set() {}, run() {}, close() {}, buzz() {}, map: () => ({}) }); p.append(v.grid); V.dress(p, d); v.fit(); }; again(); }
}
const API = { make, formula, fill, compare, wrong, form, show, draw, Problem }; let made = null; for (const k of ["read", "report"]) API[k] = (...a) => (made = made || make((typeof module !== "undefined" ? require("./lang.js") : root.Lang).english()))[k](...a);
/** the same reader with the words of the app's language */
let here = null; API.here = () => here || (here = make(root.Lang));
if (typeof module !== "undefined") module.exports = API; else root.Dry = API;
})(typeof window !== "undefined" ? window : globalThis);
