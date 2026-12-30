// The text language for shortcuts (assets/lang.js): everything in the catalog survives writing and reading, what is wrong is named, and
// nothing gets in that the catalog doesn't know.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const A = path.join(__dirname, "../android/shortcuts/src/main/assets/"), Cat = require(A + "catalog.js"), READY = require(A + "ready.js"), Lang = require(A + "lang.js");
const PLACES = [{ id: "p1", name: "Home" }], env = (more) => { let i = 0; return { newId: () => "id" + ++i, apps: [{ id: "com.a.b", name: "Alpha" }], place: PLACES, flow: [], screen: [], ...more }; };
const flow = (x) => ({ flows: [{ id: "main", name: "X", icon: "⚡", color: "#3B5BDB", when: [], only: [], steps: [], vars: [], ...x }], screens: [] }), all = (r) => r.errors.map((e) => `${e.line}: ${Lang.tell(e.msg)} | ${Lang.tell(e.fix)}`).join("\n");
const read = (t, more) => Lang.read(t, env(more)), good = (t, more) => { const r = read(t, more); assert.ok(r.ok, all(r) + "\n" + t); return r; }, body = (steps) => `moonbase-shortcuts 1\nshortcut "X"\ndo\n${steps}\nend`;
/** the same shortcut: an empty or missing value and what the app shows for it mean the same */
const norm = (L, o) => { const x = JSON.parse(JSON.stringify(o)), d = L === Cat.steps ? Cat.calm(Cat.make(L, x.k, "k")) : {}; for (const [k, kind, , m = {}] of L[x.k || x.t || x.c].f) { if ((d[k] === undefined || d[k] === "") && !m.d && (x[k] === "" || x[k] === false)) delete x[k]; if (kind === "days" && (x[k] || []).length === 7 && !m.d) delete x[k]; if (["buttons", "conds", "rules"].includes(kind) && x[k] && !x[k].length) delete x[k]; if (kind === "pick" && x[k] === undefined && m.d && !m.look) x[k] = m.d; } for (const [k, , , m = {}] of L[x.k || x.t || x.c].f) if (m.show && !m.show(x)) delete x[k]; if (!x.conds) delete x.any; return x; };
const VALUES = { pick: (m) => Object.keys(m.o), bool: () => [true, false], text: () => ['a "q" \\ \n {battery} #x', "", undefined], long: () => ["l1\nl2 “x”\t", 'end\n"""'], num: (m) => [m.min ?? 3, m.max ?? 7, "{battery}", ""], dec: (m) => [m.min], range: (m) => [m.min, m.max], time: () => ["06:05", ""], date: () => ["2027-01-31"], days: () => [[1, 2], [0, 6], [1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5, 6]], color: () => ["#A1B2C3", ""], var: () => ["abc", ""], emoji: () => ["🔔"], code: () => ['a\n  b\n"c"', 'x\n"""\ny', "one line"], app: () => ["com.a.b"], place: () => ["p1"], nfc: () => ["04AABB"], pic: () => ["pic1.jpg"], voice: () => ["en-x"], hidden: () => ["n"], pcflow: () => ["zz"], plugif: () => [{ pkg: "a.b", cls: "a.b.C", label: "L", bundle: '{"a":1}', blurb: "b" }], flow: () => ["main"],
  buttons: () => [[{ text: "OK" }, { text: "No", flow: "main" }], []], rules: () => [[{ a: "{x}", op: "lt", b: "5", color: "#111111" }, { a: "{x}", op: "mix", b: "5", to: "9", color: "#111111", color2: "#222222", fx: "pulse" }]], conds: () => [[Cat.make(Cat.cond, "val", "c"), Cat.make(Cat.cond, "state", "c")], []] };
VALUES.plugdo = VALUES.plugif;
function* variants(L, key, k) { const o = Cat.make(L, k, key); if (L === Cat.steps) Cat.calm(o); yield o; for (const [f, kind, , m = {}] of L[k].f) for (const v of VALUES[kind] ? VALUES[kind](m) : []) { const c = JSON.parse(JSON.stringify(o)); if (v === undefined) delete c[f]; else c[f] = v; yield c; } }

for (const [what, L, key, wrap, out] of [["trigger", Cat.when, "t", (o) => flow({ when: [o] }), (r) => r.flows[0].when[0]], ["condition", Cat.cond, "c", (o) => flow({ only: [o] }), (r) => r.flows[0].only[0]], ["step", Cat.steps, "k", (o) => flow({ steps: [o] }), (r) => r.flows[0].steps[0]], ["part", Cat.items, "k", (o) => ({ flows: [flow({}).flows[0]], screens: [{ id: "s", name: "S", pages: 1, ...Cat.CALMSCREEN, items: [o] }] }), (r) => r.screens[0].items[0]]])
  test(`every ${what} is the same after writing and reading`, () => { for (const k in L) for (const o of variants(L, key, k)) { const t = Lang.write(wrap(o), { place: PLACES }), r = good(t); assert.deepEqual(norm(L, JSON.parse(JSON.stringify(out(r)).replaceAll('"id1"', '"main"'))), norm(L, o), k + "\n" + t); assert.equal(Lang.write(r, { place: PLACES }), t); } });

test("every ready-made shortcut and screen is the same after writing and reading", () => {
  for (const x of READY) { const p = { flows: [{ ...x, id: "r" }, ...(x.subs || []).map((s) => ({ ...s, sub: true, of: "r" }))], screens: [] }, t = Lang.write(p), r = good(t); assert.equal(Lang.write(r), t, x.name); assert.equal(r.flows[0].steps.length, x.steps.length); assert.equal(!!r.flows[0].any, !!x.any); }
  for (const x of READY.SCREENS) { const p = { flows: (x.subs || []).map((s) => ({ ...s, sub: true, of: "s" })), screens: [{ ...x, id: "s" }] }, t = Lang.write(p); assert.equal(Lang.write(good(t)), t, x.name); }
});

const EX = 'moonbase-shortcuts 1\n\nshortcut "Low"\nwhen battery level=15\ndo\n  toast text="Plug it in"\nend\n';
test("what an AI writes around it doesn't matter", () => {
  const want = Lang.write(good(EX)), same = (t) => assert.equal(Lang.write(good(t)), want, t);
  same("Sure! Here it is:\n\n```\n" + EX + "```\n\nLet me know if you want to change something."); same("```text\n" + EX + "```"); same("~~~\n" + EX + "~~~\nHave fun"); same(EX.replace(/\n/g, "\r\n")); same("\uFEFF" + EX); same(EX + "\nThis shortcut tells you when the battery is low."); same("Gern! Hier ist er:\n" + EX + "\nViel Spaß damit!");
  same(EX.replace(/"/g, (m, i) => (EX.slice(0, i).split('"').length % 2 ? "“" : "”"))); same(EX.split("\n").map((l) => "> " + l).join("\n")); same(EX.replace(/ {2}/g, "\t")); same(EX.replace('when', '# a note\nwhen'));
  const r = good(EX.replace("moonbase-shortcuts 1\n", "")); assert.match(Lang.tell(r.notes[0].msg), /version/);
});
test("two code blocks are read as one text", () => { const r = good("First:\n```\n" + EX + "```\nand the second:\n```\n" + EX.replace('"Low"', '"Two"') + "```\n"); assert.deepEqual(r.flows.map((f) => f.name), ["Low", "Two"]); });

test("a mistake is named with its line and what would be right", () => {
  const cases = [["toats text=\"a\"", 4, /no step “toats”/, /toast/], ["toast txt=\"a\"", 4, /no “txt”/, /text/], ["torch on=onn", 4, /can't be “onn”/, /on=on/], ["vol stream=music level=\"5", 4, /never ends/, /"/], ["if state s=wifi_on\n toast text=\"a\"", 4, /no “end”|“end” is missing/, /end/], ["if\nend", 4, /condition/, /val/], ["popup title=\"a\" color=red", 4, /isn't a colour/, /#1971C2/], ["popup buttons=\"a\"", 4, /lines of its own/, /button/], ["photo secs=900", 4, /out of range/, /60/], ["button \"a\"", 4, /button belongs/, /popup/], ["set name=\"my value\"", 4, /variable's name/, /my_value/], ["toast \"hello\"", 4, /has no name/, /text="hello"/], ["if time from=\"7 am\"\nend", 4, /isn't a time/, /07:30/]];
  for (const [t, n, msg, fix] of cases) { const r = read(body(t)); assert.equal(r.ok, false, t); const e = r.errors[0]; assert.match(Lang.tell(e.msg), msg); assert.match(Lang.tell(e.fix), fix); if (!/end/.test(String(msg))) assert.equal(e.line, n, t); assert.ok(e.src); }
  const back = Lang.forAi(read("Here:\n" + body("toats"))); assert.match(back, /Line 5: toats/); assert.match(back, /moonbase-shortcuts 1/);
  assert.match(all(read("moonbase-shortcuts 9\nshortcut \"X\"\ndo\nend")), /version 9/); assert.match(all(read("hello, I can't do that")), /no shortcut/); assert.match(all(read("")), /no shortcut/);
  assert.match(all(read('moonbase-shortcuts 1\nshortcut "X"\nwhen batery\ndo\nend')), /Did you mean battery/); assert.match(all(read('moonbase-shortcuts 1\nshortcut "X"\nonly state s=wifi_on\nand state s=vpn\nor state s=dnd\ndo\nend')), /can't be mixed/);
});

test("hostile texts get nothing in that the catalog doesn't know, and don't hang", () => {
  for (const t of ['toast __proto__="x"', "constructor", 'toast constructor="x"', "__proto__", 'toString a="b"', "if constructor\nend", 'toast hasOwnProperty="1"']) assert.equal(read(body(t)).ok, false, t); assert.equal({}.x, undefined);
  for (const t of ["when constructor", "only __proto__", "var __proto__ value=\"1\"\nvar constructor"]) { const r = read('moonbase-shortcuts 1\nshortcut "X"\n' + t + "\ndo\nend"); if (r.ok) assert.equal(Object.getPrototypeOf(r.flows[0]), Object.prototype); else assert.ok(r.errors.length); }
  const html = good(body('toast text="<img src=x onerror=alert(1)>"')); assert.equal(html.flows[0].steps[0].text, "<img src=x onerror=alert(1)>");
  const t0 = Date.now(); assert.match(all(read(body("if val a=\"1\"\n".repeat(200) + "end\n".repeat(200)))), /inside each other/); assert.match(all(read(body('toast text="a"\n'.repeat(5000)))), /Too many steps/); assert.match(all(read("moonbase-shortcuts 1\n" + "x".repeat(400000))), /too long/); assert.match(all(read(body(`toast text="${"a".repeat(30000)}"`))), /too long/); assert.ok(read(body("zzz\n".repeat(5000))).errors.length <= Lang.MAX.bad); read('moonbase-shortcuts 1\n' + '"'.repeat(200000)); read("moonbase-shortcuts 1\n" + "a=".repeat(100000)); assert.ok(Date.now() - t0 < 8000, "took " + (Date.now() - t0));
  const r = good('moonbase-shortcuts 1\nshortcut "X"\ndo\n  run flow="My own"\n  toast text="a"\nend', { flow: [{ id: "own1", name: "My own" }] }); assert.equal(r.flows[0].steps[0].flow, "own1"); assert.equal(r.flows[0].on, false, "arrives switched off");
  assert.equal(read(body('popup pic="../../secret"')).ok, false); let n = 0; const known = new Set(["id", "name", "icon", "color", "when", "only", "any", "steps", "vars", "on", "sub", "of", ...Lang.FLOW.map((f) => f[0])]);
  let seed = 7; const rnd = (k) => (seed = (seed * 48271) % 2147483647) % k, bits = [...EX, '"""', "end\n", "if ", "do\n", "=", '"', "\\", "{", "sub ", "button ", "\n", "rule "];
  for (let i = 0; i < 1500; i++) { let t = EX; for (let j = 0; j <= i % 4; j++) { const at = 20 + rnd(t.length - 20); t = t.slice(0, at) + (rnd(2) ? bits[rnd(bits.length)] : "") + t.slice(at + rnd(6)); } const x = read(t); if (x.ok) for (const f of x.flows) { n++; for (const k in f) assert.ok(known.has(k), k); Cat.walk(f.steps, (s) => assert.ok(Object.hasOwn(Cat.steps, s.k))); } else assert.ok(x.errors.length, t); } assert.ok(n > 0);
});

test("names are found again, and what isn't there is said", () => {
  const r = good('moonbase-shortcuts 1\nshortcut "X"\nwhen place place="home"\nwhen app app="alpha"\nwhen app app="Nothing"\ndo\n  run flow="Gone"\n  toast text="{foo}"\nend', { values: ["battery"] }); assert.equal(r.flows[0].when[0].place, "p1"); assert.equal(r.flows[0].when[1].app, "com.a.b"); const n = r.notes.map((x) => Lang.tell(x.msg)).join("\n"); assert.match(n, /Nothing/); assert.match(n, /Gone/); assert.match(n, /\{foo\}/);
});

test("the guide has everything of the catalog, nothing of anybody, and its examples can be read", () => {
  const g = Lang.guide(["battery"]); for (const [L, no] of [[Cat.when], [Cat.cond], [Cat.steps], [Cat.items]]) for (const k in L) { const l = g.split("\n").find((x) => x.startsWith(k + ": ") && x.includes(L[k].n.replace(/[?.]$/, ""))); assert.ok(l, k + " isn't in the guide"); }
  assert.ok(g.length < 26000, "too long to paste: " + g.length); const ex = g.slice(g.indexOf("## Examples")).split("```").filter((x) => x.includes("moonbase-shortcuts 1")); assert.equal(ex.length, 3); for (const t of ex) { const r = good(t); assert.equal(r.notes.length, 0); }
  assert.doesNotMatch(g, /duckdns|192\.168|@|https?:\/\/|\+49|Pixel|FritzBox/i); assert.match(g, /What the app can't do/);
  for (const [n, L] of [["when", Cat.when], ["steps", Cat.steps], ["items", Cat.items]]) assert.deepEqual(Object.keys(Cat.RISK[n]).sort(), Object.keys(L).sort(), "say for each of " + n + " whether it touches something"); for (const o of Object.values(Cat.RISK)) for (const v of Object.values(o)) for (const w of v.split(" ").filter(Boolean)) assert.ok(Cat.RISKS[w], w);
});
