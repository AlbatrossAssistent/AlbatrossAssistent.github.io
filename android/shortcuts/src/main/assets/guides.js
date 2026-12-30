"use strict";
// The animated guides of Moonbase Shortcuts, played by guide.js. The scenes use the words of the real pages, and only made-up things.
/** the shortcut the AI writes in the guide. test/shortcuts-app.js checks that it is right */
const GUIDE_TEXT = () => `moonbase-shortcuts 1\nshortcut "${T("Battery low")}"\nwhen battery dir=below level=20\ndo\n  say text="${T("Please charge me")}"\nend`;
const GUIDES = [{ id: "ai", name: T("Let an AI write a shortcut"), about: T("Copy the guide, ask, paste the answer"), steps: () => [
  { say: T("Tap the plus, then “Write it with any AI”."),
    scene: [{ k: "bar", text: T("Shortcuts"), plus: "plus" }, { k: "group", id: "list", off: true, parts: [{ k: "row", main: true, text: T("Start with nothing") }, { k: "row", main: true, text: T("Build it with AI") }, { k: "row", main: true, id: "ai", text: T("Write it with any AI") }, { k: "row", main: true, text: T("Paste a shared one") }] }],
    play: [["tap", "plus"], ["show", "list"], ["wait", 300], ["tap", "ai"]] },
  { say: T("Copy the guide. It teaches the AI how shortcuts are written."),
    scene: [{ k: "head", text: T("Write it with any AI") }, { k: "group", parts: [{ k: "row", id: "copy", text: T("Copy the guide"), small: T("The same for everyone, nothing of yours is in it") }, { k: "row", text: T("Share the guide") }, { k: "row", text: T("Save the guide as a file") }] }],
    play: [["tap", "copy"], ["toast", T("Copied")]] },
  { say: T("Paste it into a chat with your AI and say what you want."),
    scene: [{ k: "me", id: "g", off: true, text: T("The guide for the AI") }, { k: "me", id: "ask", off: true, text: "" }, { k: "code", id: "code", off: true, text: GUIDE_TEXT() }],
    play: [["show", "g"], ["type", "ask", T("Tell me out loud when my battery is below 20 %.")], ["wait", 500], ["show", "code"]] },
  { say: T("Copy its answer, come back and tap Paste."),
    scene: [{ k: "head", text: T("The answer of the AI") }, { k: "code", id: "code", text: "" }, { k: "group", parts: [{ k: "row", id: "paste", main: true, text: T("Paste") }] }],
    play: [["tap", "paste"], ["type", "code", GUIDE_TEXT()]] },
  { say: T("If there is a mistake, copy the check and give it back to the AI."),
    scene: [{ k: "head", text: T("One mistake") }, { k: "group", parts: [{ k: "row", text: T("Line %", 5) + ": " + Lang.tell(["There is no step “%”", "speak"], T) }] }, { k: "button", id: "back", text: T("Copy the check for the AI") }, { k: "ai", id: "fix", off: true, text: T("Here is the corrected text.") }],
    play: [["tap", "back"], ["wait", 400], ["show", "fix"]] },
  { say: T("Read the preview, take it over and switch it on when you are ready."),
    scene: [{ k: "head", text: T("Preview") }, { k: "group", parts: [{ k: "line", text: line(Cat.when, "t", { t: "battery", dir: "below", level: 20 }) }, { k: "line", text: line(Cat.steps, "k", { k: "say", text: T("Please charge me") }) }] }, { k: "button", id: "take", text: T("Take it over") }, { k: "group", id: "mine", off: true, parts: [{ k: "row", id: "sw", sw: true, text: T("Battery low") }] }],
    play: [["tap", "take"], ["show", "mine"], ["wait", 500], ["tap", "sw"], ["on", "sw"]] },
] }];
function guidePage(id) {
  const g = GUIDES.find((x) => x.id === id); let p; const s = sheet(g.name, (s) => { if (p) return; s.body.replaceChildren(); p = Guide.play(s.body, { steps: g.steps() }, { t: T, end: () => pop(s) }); }, { done: () => p && p.stop() }); return s;
}
const guidesPage = () => sheet(T("Guides"), (s) => { s.body.innerHTML = H`<div class="p">Short and animated. Everything in them is made up, and nothing runs.</div>${GUIDES.map((g) => H`<button class="row" data-gd="${g.id}"><span class="t"><b>${esc(g.name)}</b><small>${esc(g.about)}</small></span>${icon("right")}</button>`).join("")}`; s.body.onclick = (e) => { const b = e.target.closest("[data-gd]"); if (b) guidePage(b.dataset.gd); }; });
