"use strict";
// Shortcuts as text (lang.js): the guide for an AI, taking its answer in, the preview before anything is saved, and the mistakes to give back.
/** the names of the phone's values that go into the guide: always the same ones, none of the user's own */
const guideNames = () => [VARS, SUGAR, ONOFF, SKI].flatMap((o) => Object.keys(o));
const textGuide = () => Lang.guide(guideNames());
function readText(text) {
  const names = (l) => l.map((x) => ({ id: x.id, name: x.name || "" }));
  return Dry.here().read(text, { newId, apps: appsList(), flow: names(main()), screen: names(db.screens), place: names(db.places), values: [...guideNames(), ...Object.keys(PCV), ...Object.keys(J(M.live(), {})), ...Object.keys(J(M.vars(), {}))] });
}
/** what the checker says, as the AI reads it (always in English): for an AI that can neither run code nor open a page */
function checkPage(text) {
  const r = Dry.report(text); sheet(T("The check for the AI"), (s) => { s.body.innerHTML = H`<div class="p">Played through with made-up values. Nothing has run, and nothing of yours is in it except your text.</div><button class="btn main wide" data-c>Copy the check for the AI</button><pre class="src check">${esc(r.text)}</pre>`; $("[data-c]", s.body).onclick = () => { M.copy(r.text); toast(T("Copied. Paste it into the same chat.")); }; });
}
/** the page where a text comes in. from: a page that closes when something was taken over */
function textPage(text = "", from) {
  let r = null;
  const s = sheet(T("Write it with any AI"), (s) => {
    s.body.innerHTML = H`<div class="p">Give the guide to an AI of your choice and tell it what you want. Bring its answer back here. You see everything before it is saved.</div><button class="row" data-g="how"><span class="t"><b>See how it works</b></span>${icon("right")}</button><h2>The guide for the AI</h2><button class="row" data-g="copy"><span class="t"><b>Copy the guide</b><small>The same for everyone, nothing of yours is in it</small></span></button><button class="row" data-g="share"><span class="t"><b>Share the guide</b></span></button><button class="row" data-g="file"><span class="t"><b>Save the guide as a file</b></span></button>
      <h2>The answer of the AI</h2><div class="f fb"><textarea class="in1 code" rows="7" style="max-height:44vh" aria-label="The answer of the AI" placeholder="moonbase-shortcuts 1 …" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></div><button class="row" data-g="paste"><span class="t"><b>Paste</b></span></button><button class="row" data-g="open"><span class="t"><b>Open a file</b></span></button><div data-bad></div><button class="btn main wide" data-g="look">Preview</button>`;
    const t = $("textarea", s.body); t.value = text; t.oninput = () => { text = t.value; if (r) { r = null; wrong(); } };
    const wrong = () => { $("[data-bad]", s.body).innerHTML = r ? H`<h2>${esc(r.errors.length === 1 ? T("One mistake") : T("% mistakes", r.errors.length))}</h2>${r.errors.map((e) => H`<div class="row"><span class="t"><b>${esc(T("Line %", e.line) + ": " + Lang.tell(e.msg, T))}</b><small>${esc(Lang.tell(e.fix, T))}</small>${e.src ? H`<small class="src">${esc(e.src)}</small>` : ""}</span></div>`).join("")}<button class="btn wide gap" data-g="back">Copy the check for the AI</button>` : ""; }; wrong();
    const look = () => { if (!text.trim()) return toast(T("Paste the answer of the AI first")); r = readText(text); if (!r.ok) { wrong(); return $("[data-bad]", s.body).scrollIntoView({ block: "start", behavior: "smooth" }); } const good = r; good.text = text; r = null; wrong(); textPreview(good, () => { pop(s); if (from) pop(from); }); };
    s.body.onclick = (e) => { const b = e.target.closest("[data-g]"); if (!b) return; const g = b.dataset.g; if (g === "how") return guidePage("ai");
      if (g === "copy") { M.copy(textGuide()); toast(T("Copied. Paste it into a chat with an AI and say what you want.")); } if (g === "share") M.share(textGuide()); if (g === "file") M.saveText("moonbase-shortcuts-guide.txt", textGuide());
      if (g === "paste") { const c = M.paste(); if (!c) return toast(T("Nothing to paste")); text = t.value = c; r = null; look(); } if (g === "open") { waiting.file = (x) => { text = t.value = String(x); r = null; look(); }; M.import(); }
      if (g === "back") { M.copy(Dry.report(text).text); toast(T("Copied. Paste it into the same chat.")); } if (g === "look") look(); };
  });
  if (text.trim()) setTimeout(() => { const b = $('[data-g="look"]', s.body); if (b && stack[stack.length - 1] === s) b.click(); }, 0);
}
/** each trigger, step and part somebody should know of before taking it over: { say, kinds, more }. more: everything written in it, not shortened */
function risksOf(r) {
  const out = [], mine = new Set(r.flows.map((f) => f.id)), add = (L, key, o, table) => {
    const k = o[key], e = L[k], kinds = (table[k] || "").split(" ").filter(Boolean); if (e.f.some(([f, kind]) => kind === "flow" && o[f] && !mine.has(o[f])) || (o.buttons || []).some((b) => b.flow && !mine.has(b.flow))) kinds.push("run"); if (!kinds.length) return;
    const more = e.f.filter(([f, kind, , m = {}]) => ["text", "long", "code"].includes(kind) && o[f] && (!m.show || m.show(o))).map(([f, , label]) => (label ? label + ": " : "") + String(o[f])).join("\n"), x = { say: L === Cat.items ? e.n + (o.text ? " “" + o.text + "”" : "") : line(L, key, o), kinds: [...new Set(kinds)], more }; if (!out.some((y) => y.say === x.say && y.more === x.more)) out.push(x); };
  for (const f of r.flows) { for (const w of f.when || []) add(Cat.when, "t", w, Cat.RISK.when); Cat.walk(f.steps, (s) => add(Cat.steps, "k", s, Cat.RISK.steps)); } for (const d of r.screens) for (const it of d.items) add(Cat.items, "k", it, Cat.RISK.items); return out;
}
/** what was read, in plain words. Nothing is kept until the button is tapped */
function textPreview(r, taken) {
  const sub = (id) => r.flows.filter((x) => x.sub && x.of === id), heads = r.flows.filter((f) => !f.sub), risks = risksOf(r), kinds = new Set(risks.flatMap((x) => x.kinds)), need = [...new Set(r.flows.flatMap((f) => Cat.needsOf(f)))];
  Object.assign(looked, { flows: r.flows, screens: r.screens });
  const steps = (l) => outline(l) || H`<div class="ol dim">Nothing yet</div>`, subs = (id) => sub(id).map((x) => H`<div class="ol dim">${esc(T("Sub-shortcut") + " “" + x.name + "”")}</div>${steps(x.steps)}`).join("");
  sheet(T("Preview"), (s) => {
    s.body.innerHTML = H`<div class="p">Nothing is saved yet, and nothing has run.</div>` + heads.map((f) => H`<div class="plan"><b class="nm">${esc(f.icon + " " + f.name)}</b>${f.when.length ? f.when.map((w) => H`<div class="ol">${badge((Cat.when[w.t] || {}).g, w.t)}<span>${esc(line(Cat.when, "t", w))}</span></div>`).join("") : H`<div class="ol dim">You start it yourself</div>`}${f.only.length ? H`<div class="ol dim">${esc(T("Only if") + ": " + f.only.map((c) => line(Cat.cond, "c", c)).join(f.any ? T(" or ") : T(" and ")))}</div>` : ""}<div class="ol dim">Do</div>${steps(f.steps)}${subs(f.id)}</div>`).join("")
      + r.screens.map((d, i) => H`<h2>${esc(T("Screen") + " “" + d.name + "”")}</h2><div class="phone" data-scr="${i}"></div>${sub(d.id).length ? H`<div class="plan">${subs(d.id)}</div>` : ""}`).join("")
      + (risks.length ? H`<h2>Check this</h2>${kinds.has("read") && ["out", "send", "code"].some((k) => kinds.has(k)) ? H`<div class="p caution">It reads private things and can also send something out of the phone. Check where to.</div>` : ""}${risks.map((x) => H`<div class="row"><span class="t"><b>${esc(x.say)}</b><small class="caution">${esc(x.kinds.map((k) => Cat.RISKS[k]).join(" · "))}</small>${x.more ? H`<small class="src">${esc(x.more)}</small>` : ""}</span></div>`).join("")}` : H`<div class="p">It sends nothing, reads nothing private and changes no settings.</div>`)
      + (need.length ? H`<h2>What it needs</h2>${need.map((k) => H`<div class="row"><span class="t"><b>${esc(Cat.NEED[k][0])}</b><small>${esc(Cat.NEED[k][1])}</small></span><span class="v">${ok[k] === false ? T("Not allowed yet") : T("Allowed")}</span></div>`).join("")}` : "")
      + (r.notes.length ? H`<h2>Not sure</h2>${r.notes.map((n) => H`<div class="row"><span class="t"><b>${esc(Lang.tell(n.msg, T))}</b><small>${esc(T("Line %", n.line))}</small></span></div>`).join("")}` : "")
      + (r.text ? H`<h2>For the AI</h2><button class="row" data-check><span class="t"><b>The check for the AI</b><small>Everything step by step. Give it back if something should be different.</small></span></button>` : "")
      + H`<button class="btn main wide" data-take>Take it over</button><div class="p" style="text-align:center">${heads.length ? T("It arrives switched off.") : ""}</div>`;
    // pictures from the internet and the map are left out here: drawing them would already tell somebody that this was opened
    for (const e of s.body.querySelectorAll("[data-scr]")) { const d = copy(r.screens[e.dataset.scr]); d.pic = ""; for (const it of d.items) if (it.k === "image") it.url = ""; let page = 0; const draw = () => { e.replaceChildren(); const v = View.screen({ ...d, id: "" }, { page, still: true, turned: (n) => { page = n; draw(); }, fill: (l) => l.map((x) => M.fillIn(x, JSON.stringify({ id: "" }))), set() {}, run() { toast(T("In the preview nothing runs")); }, close() {}, buzz() {}, map: () => ({}) }); e.append(v.grid); View.dress(e, d); v.fit(); tapParts(e, v, () => toast(T("In the preview nothing runs"))); }; draw(); }
    const c = $("[data-check]", s.body); if (c) c.onclick = () => checkPage(r.text);
    $("[data-take]", s.body).onclick = () => { const first = heads[0], d = r.screens[0]; for (const f of heads) f.on = false; db.flows.push(...r.flows); db.screens.push(...r.screens); save(); pop(s); taken(); paint(); toast(heads.length > 1 ? T("% shortcuts are there, switched off.", heads.length) : first ? T("It is there, switched off. Look at it, then switch it on.") : T("The screen is there")); if (heads.length === 1) editFlow(first); else if (!first && d) editScreen(d); };
  });
}
/** a shortcut or screen as text, for an AI that should change it */
const asText = (p) => Lang.write(p, { flow: main().map((x) => ({ id: x.id, name: x.name })), screen: db.screens.map((x) => ({ id: x.id, name: x.name })), place: db.places.map((x) => ({ id: x.id, name: x.name })) });
/** something was shared with the app, or opened with it */
function handedText() { const t = M.handed(); if (t) textPage(t); }
handedText();
