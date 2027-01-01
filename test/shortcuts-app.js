"use strict";
// Moonbase Shortcuts (android/shortcuts): the editor's catalog and the Kotlin that does the work must know the same things.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const M = path.join(__dirname, "../android/shortcuts/src/main/"), K = path.join(M, "java/io/github/albatrossassistent/shortcuts/"), kt = (f) => fs.readFileSync(K + f, "utf8"), asset = (f) => fs.readFileSync(path.join(M, "assets", f), "utf8");
const Cat = require(M + "assets/catalog.js"), READY = require(M + "assets/ready.js");
const X = { app: () => "App", flow: () => "“F”", place: () => "Home", screen: () => "“S”" };
const cases = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return new Set([...src.slice(a, b).matchAll(/^\s*((?:"\w+"(?:, )?)+)\s*->/gm)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((x) => x[1]))); };

test("every step in the editor is done by Kotlin, and the other way round", () => {
  const act = cases(kt("Phone.kt"), "override fun act(", "This version doesn't know the step"), order = cases(kt("Core.kt"), "private fun step(", "host.act(s, this)"); act.delete("tile");
  assert.deepEqual([...new Set([...act, ...order])].sort(), Object.keys(Cat.steps).sort());
});
test("every trigger is noticed somewhere", () => {
  const all = kt("Watcher.kt") + kt("Places.kt") + kt("Reads.kt") + kt("MainActivity.kt") + kt("Engine.kt") + kt("Phone.kt") + kt("Gluco.kt") + kt("More.kt") + kt("Capture.kt") + kt("States.kt") + kt("Extra.kt") + kt("Ski.kt") + kt("Talk.kt"), clock = [...kt("Core.kt").match(/val KINDS = setOf\(([^)]*)/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  for (const t of Object.keys(Cat.when)) assert.ok(clock.includes(t) || ["link", "calendar"].includes(t) || new RegExp(`(?:event|spot)\\("${t}"|\\bon\\("${t}"`).test(all), t);
  for (const t of Object.keys(Cat.when)) if (!clock.includes(t) && t !== "link") assert.ok(new RegExp(`"${t}"`).test(kt("Core.kt").slice(kt("Core.kt").indexOf("object Fits"))), t + " in Fits");
});
test("choices offered are choices Kotlin knows", () => {
  const p = kt("Phone.kt") + kt("Reads.kt") + kt("Live.kt") + kt("Pop.kt") + kt("Places.kt") + kt("Core.kt") + kt("Watcher.kt") + kt("Sugar.kt") + kt("Gluco.kt") + kt("More.kt") + kt("Capture.kt") + kt("States.kt") + kt("Extra.kt") + kt("Ski.kt") + kt("Tones.kt") + kt("Rings.kt") + kt("Pill.kt") + kt("Talk.kt"), host = fs.readFileSync(path.join(__dirname, "../host/shortcuts.js"), "utf8");
  // http: the method is passed on as it is; the last choice of a `when` is often its "else", so one unknown word a field is allowed
  for (const [list, L] of [["steps", Cat.steps], ["when", Cat.when]]) for (const [k, e] of Object.entries(L)) for (const [f, kind, , m] of e.f) if (kind === "pick" && !["pc", "kind", "http"].includes(k) && !["style", "buzz", "move", "fx"].includes(f) && !(m.look && !["pos", "wide", "tall"].includes(f))) { const no = Object.keys(m.o).filter((v) => !new RegExp(`"${v}"`).test(p)); assert.ok(no.length <= 1, `${list} ${k}.${f}: ${no}`); }
  for (const k of Object.keys(Cat.KIND)) assert.match(kt("Places.kt"), new RegExp(`"${k}" to`)); const pc = Cat.steps.pc.f[0][3].o; for (const v of Object.keys(pc)) assert.match(host, new RegExp(`case "${v}"`));
  for (const op of Object.keys(Cat.OPS)) assert.match(kt("Core.kt"), new RegExp(`"${op}"`));
});
test("permissions: what the editor asks for exists in Kotlin", () => {
  const all = [...kt("Allow.kt").match(/val ALL = listOf\(([^)]*)/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]); assert.deepEqual(all.slice().sort(), Object.keys(Cat.NEED).sort());
  for (const e of [...Object.values(Cat.when), ...Object.values(Cat.steps), ...Object.values(Cat.cond)]) for (const n of Cat.needs(e, {})) assert.ok(n in Cat.NEED, n);
});
test("each entry makes a fresh one and says it in a line", () => {
  for (const [L, key] of [[Cat.when, "t"], [Cat.cond, "c"], [Cat.steps, "k"]]) for (const [k, e] of Object.entries(L)) { const o = Cat.make(L, k, key), s = e.s(o, X); assert.ok(typeof s === "string" && s.length > 1 && !/undefined|NaN|\[object/.test(s), `${k}: ${s}`); assert.ok(!/undefined/.test(e.s({ [key]: k }, X)) || ["repeat", "alarm", "vol", "bright", "every", "time", "date", "battery", "light", "steps", "pc", "glucose", "swipe", "heat"].includes(k), k); }
  assert.equal(Cat.when.time.s({ at: "07:00", days: [1, 2, 3, 4, 5] }), "At 07:00, on weekdays"); assert.equal(Cat.days([0, 6]), "at the weekend"); assert.equal(Cat.days([3, 1, 0]), "Mon, Wed, Sun"); assert.equal(Cat.days([]), "every day");
});
test("the guides: every file is served, and the shortcut the AI writes in one is right, in both languages", () => {
  const files = /FILES = setOf\(([^)]*)\)/.exec(kt("Pop.kt"))[1]; for (const [, f] of asset("index.html").matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(files.includes(`"${f}"`), f);
  const DE = require(M + "assets/de.js"), Lang = require(M + "assets/lang.js"), src = /GUIDE_TEXT = \(\) => (`[^`]*`)/.exec(asset("guides.js"))[1];
  for (const T of [(s) => s, (s) => DE[s]]) { let n = 0; const r = Lang.read(new Function("T", "return " + src)(T), { newId: () => "id" + n++ }); assert.deepEqual(r.errors, []); assert.equal(r.flows[0].when[0].level, 20); assert.equal(r.flows[0].steps[0].k, "say"); }
  assert.ok(asset("lang.js").includes("There is no step “%”"));
  for (const m of asset("guide.js").matchAll(/\bt\("([^"]+)"/g)) assert.ok(m[1] in DE, m[1]);
  // what a sentence quotes is called the same in the app, in German too
  for (const [, say] of asset("guides.js").matchAll(/say: T\("([^"]+)"\)/g)) for (const [, word] of say.matchAll(/“([^”]+)”/g)) { assert.ok(word in DE, word); assert.ok(DE[say].includes(`„${DE[word]}“`), `${DE[say]} | ${DE[word]}`); }
});
test("everything can be read in German too", () => {
  const DE = require(M + "assets/de.js"), L = require(M + "assets/de-lines.js"), need = new Set(), add = (s) => { s = String(s || "").trim(); if (/[A-Za-z]{2}/.test(s)) need.add(s); }, plain = (s) => s.replace(/\{[^}]*\}/g, "").match(/[A-Za-z]{3}/);
  for (const e of [Cat.when, Cat.cond, Cat.steps, Cat.items].flatMap(Object.values)) { [e.n, e.g, e.h].forEach(add); for (const [, n] of e.blocks || []) add(n); for (const [, kind, l, m = {}] of e.f) { [l, m.ph, m.any].forEach(add); Object.values(m.o || {}).forEach(add); if (typeof m.d === "string" && !["code", "pick"].includes(kind) && /[A-Z]/.test(m.d)) add(m.d); } }
  for (const [, , l, m = {}] of Cat.LOOK) { add(l); Object.values(m.o || {}).forEach(add); }
  Cat.LOOKS.forEach(([n]) => add(n)); for (const e of Object.values(Cat.steps)) for (const f of e.f) if (f[3] && f[3].look) add(f[3].look);
  Object.values(Cat.NEED).flat().forEach(add); Object.values(Cat.KIND).forEach(add); Object.values(Cat.OPS).forEach(add); Object.values(Cat.RISKS).forEach(add); for (const m of (asset("app.js") + asset("ai.js") + asset("text.js") + asset("guides.js")).matchAll(/\bT\("((?:[^"\\]|\\.)*)"/g)) add(JSON.parse(`"${m[1]}"`));
  for (const m of asset("lang.js").replace(/^const example[^]*$/m, "").matchAll(/\bsay\("((?:[^"\\]|\\.)*)"/g)) add(JSON.parse(`"${m[1]}"`)); for (const m of asset("text.js").matchAll(/>([^<>`$={}]*[A-Za-z]{3}[^<>`$={}]*)</g)) add(m[1]); for (const m of asset("text.js").matchAll(/aria-label="([^"$]+)"/g)) add(m[1]);
  const deep = (o) => { for (const [k, v] of Object.entries(o)) if (v && typeof v === "object") deep(v); else if (typeof v === "string" && !["k", "t", "c", "op", "icon", "color"].includes(k) && /^[^a-z]|\s/.test(v) && plain(v)) add(v); }; deep(READY); deep(READY.SCREENS);
  for (const f of fs.readdirSync(K)) for (const m of kt(f).matchAll(/(?:Problem|toast|Lang\.t)\("((?:[^"\\]|\\.)*)"\)/g)) add(m[1].replace(/\$\{[^}]*\}|\$\w+/g, "%").replace(/\\"/g, '"'));
  assert.deepEqual([...need].filter((s) => !(s in DE) && !/^Allow “(?!%)/.test(s)), []); for (const [k, v] of Object.entries(DE)) { assert.equal(k.split("%").length, v.split("%").length, k); assert.deepEqual((v.match(/\{\w+\}/g) || []).sort(), (k.match(/\{\w+\}/g) || []).sort(), k); }
  for (const [n, list, key] of [["when", Cat.when, "t"], ["cond", Cat.cond, "c"], ["steps", Cat.steps, "k"]]) { assert.deepEqual(Object.keys(L[n]).sort(), Object.keys(list).sort()); for (const k in list) { const o = Cat.make(list, k, key), s = L[n][k](o, X); assert.ok(s && !/undefined|NaN/.test(s), `${k}: ${s}`); } }
  for (const t of ["Map", "Closer", "Further away"]) assert.ok(t in DE, t);
  assert.deepEqual([...(asset("app.js") + asset("ai.js") + asset("text.js")).matchAll(/'<[^']*>[^<']*[A-Za-z]{3}[^']*'/g)].map((m) => m[0]), [], "plain HTML with words: use H`…`");
  JSON.parse(asset("de.js").split("/*[*/")[1].split("/*]*/")[0]);
});
test("the ready-made shortcuts only use what exists", () => {
  for (const r of [...READY, ...READY.SCREENS]) { for (const w of r.when || []) assert.ok(Cat.when[w.t], r.name); for (const x of r.subs || []) assert.ok(x.id && x.name && JSON.stringify(r).split(`"flow":"${x.id}"`).length > 1, r.name + ": " + x.id); Cat.walk([...(r.steps || []), ...(r.subs || []).flatMap((x) => x.steps)], (s) => { const e = Cat.steps[s.k]; assert.ok(e, r.name + ": " + s.k); const known = new Set(["k", "off", "go", "any", "conds", ...e.f.map((f) => f[0]), ...(e.blocks || []).map((b) => b[0])]); for (const k of Object.keys(s)) assert.ok(known.has(k), `${r.name}: ${s.k}.${k}`); for (const [f, kind, , m] of e.f) if (kind === "pick" && s[f] !== undefined) assert.ok(s[f] in m.o, `${r.name}: ${s.k}.${f}=${s[f]}`); }); }
  assert.deepEqual(Cat.needsOf(READY.find((r) => r.name === "Lock the PC when I leave")).sort(), ["bglocation", "location"]);
});
test("nothing can silence a diabetes alarm", () => {
  assert.ok(!("alarm" in Cat.steps.vol.f[0][3].o)); assert.ok(!/STREAM_ALARM|INTERRUPTION_FILTER_NONE/.test(kt("Phone.kt"))); assert.match(kt("Reads.kt"), /isClearable && !kept\(/);
  // Gluco is only ever read: one question, and never a change to it
  const all = fs.readdirSync(K).map(kt).join("\n"), calls = [...all.matchAll(/\.call\(([^\n]*)/g)].map((m) => m[1]).filter((c) => !/^"(GET|POST)", "\/pc\//.test(c) && !/^"(GET", "\/api\/(ps|tags)"|POST", "\/api\/chat")/.test(c)); assert.ok(calls.length >= 1); for (const c of calls) assert.ok(/"state"/.test(c) || /\$PKG\.link/.test(c) || /^what, arg, null\)/.test(c), c); assert.match(kt("Ski.kt"), /acquireUnstableContentProviderClient\(Uri\.parse\("content:\/\/\$PKG\.link"\)\)\?\.use \{ it\.call\(what, arg, null\)/); assert.match(kt("Ski.kt"), /const val PKG = "io\.github\.albatrossassistent\.ski"/);
  const man = fs.readFileSync(path.join(M, "AndroidManifest.xml"), "utf8"); assert.match(man, /<uses-permission android:name="io\.github\.albatrossassistent\.permission\.GLUCO"/); assert.ok(!/<permission [^>]*GLUCO/.test(man)); assert.ok(!/READ_SMS|RECEIVE_SMS|READ_CALL_LOG/.test(man));
  assert.match(Cat.when.glucose.h, /not for safety/);
});
test("the pages load nothing from outside and never put others' text in as HTML", () => {
  for (const f of ["index.html", "view.html"]) { assert.match(asset(f), /default-src 'none'; script-src 'self'/); assert.ok(!/<script>|https?:\/\//.test(asset(f))); }
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(asset("view.js") + asset("map.js")));
  const served = [...kt("Pop.kt").match(/FILES = setOf\(([^)]*)/)[1].matchAll(/"([\w.-]+)"/g)].map((m) => m[1]).sort(); assert.deepEqual(served, fs.readdirSync(path.join(M, "assets")).sort());
  const bridge = [kt("MainActivity.kt"), kt("Pop.kt")].map((s) => new Set([...s.matchAll(/@JavascriptInterface fun `?(\w+)/g)].map((m) => m[1]))); for (const m of (asset("app.js") + asset("ai.js")).matchAll(/\bM\.(\w+)\(/g)) assert.ok(bridge[0].has(m[1]), "M." + m[1]); for (const m of asset("view.js").matchAll(/\bV\.(\w+)\(/g)) assert.ok(bridge[1].has(m[1]), "V." + m[1]);
});
test("what leaves the phone is said where the step is set, and Home Assistant's token is never in a shortcut", () => {
  const x = kt("Extra.kt"); assert.match(Cat.steps.weather.h, /Sends your position, rounded/); assert.match(Cat.steps.travel.h, /Sends your position/); assert.match(x, /"%\.1f"/);
  assert.deepEqual([...new Set([...x.matchAll(/https:\/\/([\w.-]+)/g)].map((m) => m[1]))].sort(), ["api.open-meteo.com", "router.project-osrm.org"]);
  assert.ok(!/ha_token/.test(kt("Phone.kt") + asset("app.js"))); assert.ok(!Cat.steps.home.f.some(([f]) => /token|key/.test(f)));
});
test("no two entries of a menu do the same", () => {
  const m = asset("app.js").slice(asset("app.js").indexOf("function flowMenu(")).split("(v) => {")[0], ids = [...m.matchAll(/\["(\w+)", (?:T\(|f\.)/g)].map((x) => x[1]); assert.ok(ids.length > 12); assert.deepEqual(ids, [...new Set(ids)]);
});
test("the page's files can live in one page: no name twice", () => { const f = [...asset("index.html").matchAll(/src="([\w.-]+)"/g)].map((m) => m[1]); assert.ok(f.includes("ai.js") && f.includes("app.js")); new (require("node:vm").Script)(f.map((x) => asset(x).replace(/^"use strict";/, "")).join("\n;")); });
test("AI help: the key goes only to its service, and only the listed ones are there", () => {
  const a = kt("Ai.kt"); assert.deepEqual([...new Set([...a.matchAll(/"https:\/\/([\w.-]+)/g)].map((m) => m[1]))].sort(), ["api.anthropic.com", "api.deepseek.com", "api.groq.com", "api.mistral.ai", "api.openai.com", "api.x.ai", "generativelanguage.googleapis.com", "openrouter.ai"]);
  assert.match(a, /instanceFollowRedirects = false/); assert.match(a, /AndroidKeyStore/); const st = a.slice(a.indexOf("fun state()"), a.indexOf("fun connect(")); assert.match(st, /put\("key", j\.optString\("key"\)\.isNotEmpty\(\)\)/); assert.ok(!/open\(/.test(st));
  assert.deepEqual([...new Set([...kt("Maps.kt").matchAll(/https:\/\/([\w.-]+)/g)].map((m) => m[1]))].sort(), ["nominatim.openstreetmap.org", "tile.openstreetmap.org"]);
});
/** ai.js in a page of its own, with what it needs from app.js */
function page(db, over = {}) {
  const vm = require("node:vm"), T = (s, ...a) => a.reduce((x, y) => x.replace("%", y), s), c = { Cat, db, T, TM: T, J: (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } }, by: (l, id) => l.find((x) => x.id === id), copy: (o) => JSON.parse(JSON.stringify(o)), subsOf: (id) => db.flows.filter((f) => f.of === id), main: () => db.flows.filter((f) => !f.sub), appsList: () => [{ id: "com.spotify.music", name: "Spotify" }], VARS: {}, ONOFF: {}, window: {}, M: { live: () => "{}", vars: () => "{}" }, ...over };
  let n = 0; c.newId = () => "n" + ++n; vm.createContext(c); vm.runInContext(asset("ai.js") + "\n;Object.assign(globalThis, { planOf, seenFlow, seenScreen, rulesForAi, KEPT, sane, mistakes, madeUp, unsaid, screensOf });", c); return c;
}
const plain = (o) => JSON.parse(JSON.stringify(o));
test("AI help: private things stay on the phone and come back unharmed", () => {
  const db = { flows: [{ id: "f1", name: "One", icon: "⚡", on: true, when: [{ t: "place", place: "p1", on: "arrive" }], only: [], vars: [{ name: "pin", value: "4711", keep: "true" }], steps: [{ k: "sms", number: "+491234567", text: "Hi" }, { k: "http", method: "GET", url: "https://me:secret@example.com/x?token=abc", headers: "Authorization: Bearer abc" }] }], screens: [], places: [{ id: "p1", name: "Home", lat: 52.1, lon: 13.2, r: 150 }] }, c = page(db), keep = [];
  const sent = JSON.stringify(c.seenFlow(db.flows[0], keep)); for (const no of ["4711", "1234567", "secret", "abc", "52.1", "13.2"]) assert.ok(!sent.includes(no), no); assert.match(sent, /"place":"Home"/);
  const back = JSON.parse(sent); back.steps.push({ k: "toast", text: "Done" }); const p = c.planOf(JSON.stringify({ say: "ok", shortcut: back }), keep, db.flows[0], "flow"), f = plain(p.flow);
  assert.equal(f.steps[0].number, "+491234567"); assert.equal(f.steps[1].url, db.flows[0].steps[1].url); assert.equal(f.steps[1].headers, db.flows[0].steps[1].headers); assert.equal(f.vars[0].value, "4711"); assert.equal(f.when[0].place, "p1"); assert.equal(f.steps[2].text, "Done");
});
test("AI help: only what the catalog knows gets in", () => {
  const db = { flows: [], screens: [], places: [] }, c = page(db), p = c.planOf('Sure! {"say":"x","shortcut":{"name":"N","when":[{"t":"time","at":"07:00"},{"t":"evil"},{"t":"constructor"}],"steps":[{"k":"app","app":"spotify"},{"k":"app","app":"Nope"},{"k":"rm"},{"k":"toString"},{"k":"notify","title":"<b>x</b>","how":"alarm!!","buttons":[{"text":"Go","flow":"Small"}]},{"k":"ski","do":"break","mins":9999}],"subs":[{"name":"Small","steps":[{"k":"toast","text":"hi"}]}]}}', [], null, ""), f = plain(p.flow);
  assert.deepEqual(f.when.map((w) => w.t), ["time"]); assert.deepEqual(f.steps.map((x) => x.k), ["app", "app", "notify", "ski"]); assert.equal(f.steps[0].app, "com.spotify.music"); assert.ok(!f.steps[1].app); assert.deepEqual(plain(p.miss), ["Nope"]); assert.notEqual(f.steps[2].how, "alarm!!"); assert.equal(f.steps[2].buttons[0].flow, plain(p.subs)[0].id); assert.equal(f.steps[3].mins, 600);
  assert.equal(c.planOf("I can't", [], null, "").flow, undefined); assert.ok(plain(c.planOf('{"screen":{"name":"S","items":[{"k":"map","show":"ski"},{"k":"iframe"}]}}', [], null, "")).screen.items.length === 1);
  const r = c.rulesForAi(); for (const k of Object.keys(Cat.steps)) assert.ok(r.includes("\n" + k + " ("), k); assert.match(r, /Never present a shortcut as a replacement for the alarms/);
});
test("the map: where a point is, and back again", () => {
  const m = require(M + "assets/map.js"); for (const [a, b] of [[0, 0], [52.5163, 13.3777], [-33.86, 151.21], [84, -179]]) { assert.ok(Math.abs(m.LAT(m.Y(a)) - a) < 1e-9); assert.ok(Math.abs(m.LON(m.X(b)) - b) < 1e-9); }
  assert.equal(Math.floor(m.X(13.3777) * 2 ** 10), 550); assert.equal(Math.floor(m.Y(52.5163) * 2 ** 10), 335); assert.equal(m.edge({ lat: 1, lon: 2, r: 100 }).length, 2);
});
test("styles, ways to press and vibrations the editor offers are drawn and felt", () => {
  const v = asset("view.js"), css = asset("app.css"), look = kt("Look.kt"), o = (l, f) => Object.keys(l.find((x) => x[0] === f)[3].o), b = Cat.items.button.f;
  for (const st of o(Cat.LOOK, "style").slice(1)) { assert.ok(v.match(/const STYLES = \[([^\]]*)/)[1].includes(`"${st}"`), st); assert.ok(css.includes(".st-" + st), st); } assert.deepEqual(o(Cat.steps.popup.f, "style"), o(Cat.LOOK, "style"));
  for (const x of o(b, "look").slice(1)) assert.ok(css.includes(".lk-" + x + ".g-button"), x); for (const x of o(b, "shape").slice(1)) assert.ok(css.includes(".sh-" + x), x); for (const x of ["s", "l", "xl"]) assert.ok(css.includes(".z-" + x), x); for (const x of o(Cat.items.text.f, "font").slice(1)) assert.ok(css.includes(".fo-" + x), x);
  for (const x of o(b, "buzz").slice(2)) assert.ok(look.includes(`"${x}" ->`), x); for (const k of Object.keys(Cat.items)) assert.ok(v.includes(`it.k === "${k}"`), k);
  // a finger on a button must never push away the vibration of an alarm
  assert.ok(!/USAGE_ALARM|USAGE_NOTIFICATION/.test(look)); assert.match(look, /USAGE_TOUCH/);
});
test("looks of a pop-up: every choice is drawn, Kotlin hands all of them on, and an old pop-up has none of them", () => {
  const v = asset("view.js"), css = asset("app.css"), f = Cat.steps.popup.f, o = (k) => Object.keys(f.find((x) => x[0] === k)[3].o), list = kt("Pop.kt").match(/val LOOKS = listOf\(([^)]*)/)[1], was = ["style", "bg", "rules", "pos", "color", "hold", "buzz", "move", "fx", "snd"];
  for (const [k, , , m] of f) if (m && m.look && !was.includes(k)) assert.ok(list.includes(`"${k}"`), k); assert.deepEqual(Cat.steps.ask.f.filter((x) => x[3] && x[3].look).map((x) => x[0]), f.filter((x) => x[3] && x[3].look).map((x) => x[0]));
  for (const [k, p] of [["blay", "bl-"], ["blook", "bk-"], ["bshape", "bh-"]]) for (const x of o(k).slice(1)) { assert.ok(css.includes("." + p + x), p + x); assert.ok(v.includes(`"${x}"`), x); } for (const x of ["s", "l", "xl"]) assert.ok(css.includes(".ts-" + x)); for (const x of o("wide")) if (x !== "m") assert.ok(css.includes(".seen.w-" + x), x);
  assert.deepEqual(o("out"), ["same", ...o("move")]); for (const [n, l] of Cat.LOOKS) for (const [k, x] of Object.entries(l)) { const e = f.find((y) => y[0] === k); assert.ok(e, n + "." + k); if (e[1] === "pick") assert.ok(x in e[3].o, `${n}.${k}=${x}`); if (e[1] === "range") assert.ok(x >= e[3].min && x <= e[3].max, n + "." + k); }
  const screen = Cat.LOOK.map((x) => x[0]); for (const k of ["dir", "pic", "dim", "wide", "pos", "round", "line", "clear", "shade", "away", "out"]) assert.ok(screen.includes(k), k);
});
test("calls and messages: names and texts of others stay on the phone", () => {
  const e = kt("Engine.kt"), app = asset("app.js"), t = kt("Talk.kt"); assert.match(e, /"msg" to \{ e -> "message in " \+ e\["in"\] \}/); assert.match(e, /Store\.note\(name, via, false, Talk\.hush\(/); assert.match(e, /"Only if: " \+ Talk\.hush\(/); assert.match(app, /function pack\(f\) \{ const bare/);
  assert.match(kt("Extra.kt"), /run\.private && !s\.optBoolean\("talk"\)/); assert.ok(!/Store\.|Log\.|http/.test(t.replace(/https\?/, "")));
  const db = { flows: [{ id: "f1", name: "One", icon: "⚡", on: true, when: [{ t: "msg", who: "name", person: "Mia Muster", chat: "group", group: "Ski crew" }, { t: "call", on: "ring", who: "name", person: "+49 170 1234567" }], only: [], vars: [], steps: [{ k: "say", text: "{trigger_text}", out: "any" }] }], screens: [], places: [] }, c = page(db), keep = [], sent = JSON.stringify(c.seenFlow(db.flows[0], keep));
  for (const no of ["Mia", "Ski crew", "1234567"]) assert.ok(!sent.includes(no), no); const back = plain(c.planOf(JSON.stringify({ say: "ok", shortcut: JSON.parse(sent) }), keep, db.flows[0], "flow").flow); assert.equal(back.when[0].person, "Mia Muster"); assert.equal(back.when[1].person, "+49 170 1234567");
  // a call trigger from before asks for nothing new and has no "who"
  assert.deepEqual(Cat.needs(Cat.when.call, { t: "call", on: "ring" }), ["phone"]); assert.deepEqual(Cat.needs(Cat.when.msg, { who: "contact" }), ["notifaccess", "contacts"]); for (const k of ["notif", "call", "msg", "time", "place", "glucose"]) assert.ok(Cat.when[k], k);
});
test("reading aloud never speaks into an alarm, and the pages don't build themselves anew while somebody scrolls", () => {
  const p = kt("Phone.kt"), a = p.slice(p.indexOf("private fun aloud("), p.indexOf("private fun voice()")); assert.match(a, /glucose_alarm.*Notes\.rings\(\) \|\| States\.sounds\(\)/s); assert.match(a, /fun no\(\) = alarm\(\)/); assert.match(p, /if \(no\?\.invoke\(\) == true[^\n]*t\.stop\(\)/); assert.ok(!/USAGE_ALARM/.test(a));
  const app = asset("app.js"); assert.match(app, /function paint\(\)[^\n]*if \(same\) morphTo\(v,/); assert.match(app, /function paintRun\(\) \{ quiet\(/); assert.match(app, /if \(document\.hidden \|\| busy\(\)\) return;/);
});
test("what moves: every choice is drawn, and every sound exists", () => {
  const v = asset("view.js"), css = asset("app.css"), o = (l, f) => Object.keys(l.find((x) => x[0] === f)[3].o), moves = o(Cat.steps.popup.f, "move"), rule = Object.keys(Cat.RULE[6][3].o), tones = kt("Tones.kt");
  assert.deepEqual(o(Cat.LOOK, "open"), moves); assert.deepEqual(o(Cat.steps.screen.f, "move"), ["own", ...moves]); for (const m of moves) { assert.ok(v.match(/MOVES = \[([^\]]*)/)[1].includes(`"${m}"`), m); if (m !== "none") for (const w of ["in-", "out-"]) assert.match(css, new RegExp(`\\.${w}${m}[ ,]`)); }
  for (const x of o(Cat.LOOK, "anim")) assert.ok(new RegExp(`anim = [^;]*\\b${x}\\b`).test(v) && (["none", "fade"].includes(x) || css.includes(".en-" + x)), x); for (const x of o(Cat.LOOK, "turn")) assert.ok(new RegExp(`turn = [^;]*\\b${x}\\b`).test(v) && (x === "none" || css.includes(".tn-" + x)), x);
  for (const x of [...o(Cat.items.text.f, "fx"), ...rule].filter((x) => !["none", "hide"].includes(x))) assert.ok(v.match(/FX = \[([^\]]*)/)[1].includes(`"${x}"`) && css.includes(".fx-" + x), x); for (const x of o(Cat.steps.popup.f, "snd").slice(1)) assert.ok(tones.includes(`"${x}" to`), x);
  // sounds of the app are never an alarm or a notification, stay away from one that rings, and can be switched off
  assert.ok(!/USAGE_ALARM|USAGE_NOTIFICATION/.test(tones)); assert.match(tones, /fun ui[^\n]*"off"[^\n]*RINGER_MODE_NORMAL[^\n]*glucose_alarm/); assert.match(css, /prefers-reduced-motion: reduce\) \{ \*::before/);
});
test("tones: every long one exists, they stay out of Gluco's alarm, and a tone that is gone still rings", () => {
  const rings = kt("Rings.kt"), p = kt("Phone.kt"), own = Object.keys(Cat.steps.sound.f[0][3].o).filter((k) => !["notification", "alarm", "ringtone", "own"].includes(k)), a = p.slice(p.indexOf("private fun sound("), p.indexOf("private fun media("));
  for (const k of own) assert.ok(kt("Tones.kt").includes(`"${k}" to`) || rings.includes(`"${k}" to`) || rings.includes(`k == "${k}"`), k); assert.match(a, /^[^\n]*\n[^\n]*glucose_alarm[^\n]*\n\s*if \(sugar\(\)\) return/); assert.match(a, /% 8 == 0 && sugar\(\)/); assert.match(a, /content:\/\/\(media\|settings\)/);
});
test("the styles can't squeeze a page: the classes .a and .b are not used for parts of it", () => assert.ok(!/class="[ab]"/.test(asset("app.js"))));
test("ready-made screens: each name that is used is one of its own shortcuts", () => { for (const s of READY.SCREENS) { const ids = (s.subs || []).map((x) => x.id); assert.equal(new Set(ids).size, ids.length); for (const m of JSON.stringify(s).matchAll(/"(?:flow|up|down|left|right|long)":"([^"]+)"/g)) assert.ok(ids.includes(m[1]), s.name + ": " + m[1]); } });
test("colours that follow a value: the first rule that fits, and none while the value isn't known", () => {
  const vm = require("node:vm"), root = { document: { addEventListener() {}, getElementById: () => null }, parseInt, parseFloat, isFinite, Math }; root.window = root; vm.runInNewContext(asset("view.js"), root); const f = (l, ...v) => { const r = root.View.rule(l, v); return r && r.color + "|" + r.fx; }, red = { op: "lt", color: "#FF0000", fx: "pulse" }, ok = { op: "between", color: "#00FF00" }, mix = { op: "mix", color: "#000000", color2: "#FFFFFF" };
  assert.equal(f([red, ok], ["60", "70", ""], ["60", "70", "180"]), "#FF0000|pulse"); assert.equal(f([red, ok], ["5,5", "3.9", ""], ["5,5", "3.9", "10"]), "#00FF00|"); for (const no of ["", "–", "⚠ x"]) assert.equal(f([red, ok, mix], [no, "70", ""], [no, "70", "180"], [no, "0", "100"]), null, no);
  assert.equal(f([mix], ["50", "0", "100"]), "#808080|"); assert.equal(f([mix], ["500", "0", "100"]), "#FFFFFF|"); assert.equal(f([{ op: "is", fx: "hide" }], ["TRUE", "true", ""]), "|hide"); assert.equal(f([{ op: "has", color: "#123456" }], ["abc", "", ""]), null);
});
test("AI help: it reads more only when the user says so", () => {
  const a = asset("ai.js"); for (const k of ["log", "apps", "allowed", "variables", "values", "glucose"]) assert.match(a, new RegExp(`\\b${k}: \\[T\\(`)); assert.match(a, /await mayRead\(more\); if \(!on\(\)\) return null; if \(!y\)/); assert.match(a, /none: \(\) => yes\(false\)/); assert.ok(!/"chats/.test(asset("app.js")));
  const db = { flows: [], screens: [], places: [] }, c = page(db); const r = c.planOf(JSON.stringify({ say: "x", see: ["log", "glucose"] }), [], null, ""); assert.deepEqual([...r.see], ["log", "glucose"]);
  const p = c.planOf(JSON.stringify({ say: "x", screen: { name: "S", open: "evil", anim: "pop", rules: [{ a: "{glucose}", op: "lt", b: 70, color: "#ff0000", fx: "bad" }, { op: "nope" }], items: [{ k: "text", text: "a", rules: [{ a: "{battery}", op: "mix", b: "0", to: "100", color: "#000000", color2: "x" }] }] } }), [], null, ""); assert.equal(p.screen.open, "slide"); assert.equal(p.screen.anim, "pop"); assert.equal(JSON.stringify(p.screen.rules), '[{"op":"lt","a":"{glucose}","b":"70","color":"#FF0000"}]'); assert.equal(p.screen.items[0].rules.length, 1);
});
test("AI help: it finds its own mistakes, and neither they nor the pictures hold values of the phone", () => {
  const db = { flows: [], screens: [], places: [] }, c = page(db, { VARS: { battery: "x" } }), raw = JSON.stringify({ say: "x", screen: { name: "S", style: "neon", font: "evil", color: "#112233", items: [{ k: "button", text: "Go", press: "hold", secs: 99, look: "wrong" }, { k: "slider", text: "V" }, { k: "text", text: "{battery} {nonsense}" }], subs: [{ name: "Lost", steps: [{ k: "toast", text: "hi" }] }] } });
  const p = c.planOf(raw, [], null, ""), bad = c.mistakes(p).join("\n"); assert.equal(p.screen.style, "neon"); assert.equal(p.screen.font, "normal"); assert.equal(p.screen.items[0].secs, 30);
  for (const x of ["button.look", "does nothing", "slider", "{nonsense}", '"Lost" is used by nothing']) assert.ok(bad.includes(x), x + " in " + bad); assert.ok(!bad.includes("{battery}"));
  assert.equal(c.unsaid("“118 secret” isn't a number, “mine”", '"mine"'), "“…” isn't a number, “mine”");
  const d = c.screensOf(p)[0]; assert.equal(d.sample.battery, "72"); assert.ok("nonsense" in d.sample); assert.ok(!/Pop\.fillOne|Phone\.live|Store\./.test(kt("Look.kt")));
  assert.deepEqual(plain(c.planOf('{"say":"hm","see":["screen PC",5]}', [], null, "")).see, ["screen PC"]);
});
test("every part of a screen can be changed by a tap on it, also in what the AI made", () => {
  const app = asset("app.js"), ai = asset("ai.js"), css = asset("app.css"); assert.match(app, /if \(d\.free\) \{ tapParts\([^;]+; placing\([^;]+edit\); \} else tapParts\(ph, view, edit\)/); assert.match(ai, /tapParts\(ph, v,/);
  assert.ok(!/editOne\(Cat\.items/.test(app.replace(/function editPart[\s\S]*?\n\}/, "")), "a way into a part without move, copy and delete"); assert.match(css, /\.phone\.pick1 \.grid > \* > \*[^{]*\{ pointer-events: none/);
});
