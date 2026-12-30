"use strict";
// Settings → Help → Animated guides. guide.js plays them (the same file as in the other Moonbase apps); here is what they show: the words of
// the real pages, and only made-up things. Nothing in a guide does anything on the PC or the phone.
(() => {
const german = () => { try { return localStorage.getItem("albatross.language") === "de"; } catch { return false; } };
const T = (s, ...a) => { const d = window.AlbatrossGerman, x = (german() && d && Object.hasOwn(d, s) && d[s]) || s; let i = 0; return a.length ? x.replace(/%/g, () => a[i++]) : x; };
const row = (text, o = {}) => ({ k: "row", text, ...o }), group = (parts, o = {}) => ({ k: "group", parts, ...o }), head = (text) => ({ k: "head", text });
const CODE = "K7QM-4XPT-9F2C-HW3D";                                                     // the example that also stands in Settings → Connection
const GUIDES = [
  { id: "connect", name: "Connect your phone to your PC", about: "With the code of your PC", steps: () => [
    { say: T("On your PC, open Settings, Connection and show the admin code."), scene: [head(T("Connection")), group([row(T("Admin code"), { value: "••••-••••" }), row(T("Show"), { id: "show", main: true })]), { k: "code", id: "code", off: true, text: CODE }], play: [["tap", "show"], ["show", "code"]] },
    { say: T("On your phone, open Settings, Connection and choose Remote code."), scene: [head(T("Connection")), group([row(T("This device")), row(T("Remote code"), { id: "remote", main: true })])], play: [["tap", "remote"]] },
    { say: T("Type the code in and tap Connect."), scene: [head(T("Device code")), { k: "code", id: "code", text: "" }, { k: "button", id: "go", text: T("Connect") }], play: [["type", "code", CODE], ["tap", "go"], ["toast", "✓ " + T("Connected")]] },
    { say: T("Keep the admin code to yourself. Other people get the guest code."), scene: [group([row(T("Admin code"), { small: T("Full access to your PC and files") }), row(T("Guest code"), { id: "guest", small: T("Without your PC, files and private things") })]), { k: "button", id: "copy", text: T("Copy guest code") }], play: [["tap", "copy"], ["toast", T("Copied")]] },
  ] },
  { id: "remote", name: "Use your PC from your phone", about: "Remote desktop: touch, keyboard and files", steps: () => [
    { say: T("Open the menu and tap Remote desktop."), scene: [head("Moonbase"), group([row(T("Tasks")), row(T("Remote desktop"), { id: "rd", main: true }), row(T("VS Code"))])], play: [["tap", "rd"]] },
    { say: T("Tap to click. Press and hold for a right-click."), scene: [head(T("The screen of your PC")), group([row(T("Holiday pictures"), { id: "file" })]), group([row(T("Open")), row(T("Rename"))], { id: "menu", off: true })], play: [["tap", "file"], ["wait", 500], ["tap", "file"], ["show", "menu"]] },
    { say: T("Options has the keyboard, the picture quality and files."), scene: [{ k: "button", id: "opt", text: T("Options") }, group([row(T("Keyboard")), row(T("Picture quality"), { value: T("Auto") }), row(T("Send files to the PC"))], { id: "list", off: true })], play: [["tap", "opt"], ["show", "list"]] },
    { say: T("When you are done, tap Options and then Back."), scene: [{ k: "button", id: "opt", text: T("Options") }, group([row(T("Back"), { id: "back", main: true })], { id: "list", off: true })], play: [["tap", "opt"], ["show", "list"], ["tap", "back"]] },
  ] },
  { id: "tasks", name: "Read and answer Claude", about: "Tasks: every Claude session on your PC", steps: () => [
    { say: T("Tasks shows every Claude session on your PC. Tap one to read it."), scene: [head(T("Tasks")), group([row(T("Tidy up the photo folder"), { id: "a", value: T("Working") }), row(T("Plan the garden"), { id: "b", value: T("Answered") })])], play: [["wait", 500], ["tap", "b"]] },
    { say: T("When Claude has finished, tap an answer or write your own."), scene: [{ k: "ai", text: T("Which plants should I start with?") }, group([row(T("Tomatoes"), { id: "pick", main: true }), row(T("Herbs"), { main: true })]), { k: "code", id: "text", text: "" }], play: [["tap", "pick"], ["type", "text", T("Tomatoes")]] },
    { say: T("Claude only changes files if you allow it for this answer."), scene: [{ k: "me", text: T("Tomatoes") }, group([row(T("Claude may change files in this session's folder"), { id: "ok", sw: true })]), { k: "button", id: "send", text: T("Send") }], play: [["wait", 700], ["tap", "ok"], ["on", "ok"], ["tap", "send"]] },
    { say: T("Tick a request when it is really done. Only you know that."), scene: [head(T("Your requests")), group([row(T("Plan the garden"), { id: "r", sw: true })])], play: [["tap", "r"], ["on", "r"]] },
  ] },
  { id: "messages", name: "Messages from your PC", about: "On your Android phone, also while Moonbase is closed", steps: () => [
    { say: T("Open Settings, This phone and allow notifications."), scene: [head(T("This phone")), group([row(T("Notifications"), { id: "n", sw: true })])], play: [["tap", "n"], ["on", "n"]] },
    { say: T("Test it once: the message should show up in a few seconds."), scene: [{ k: "button", id: "test", text: T("Test a message from your PC") }, group([row(T("Your PC"), { small: T("Messages from your PC arrive like this.") })], { id: "msg", off: true })], play: [["tap", "test"], ["wait", 700], ["show", "msg"]] },
    { say: T("With Moonbase closed, a message usually takes up to 15 minutes."), scene: [head(T("Lock screen")), group([row("Moonbase", { small: T("The long job on your PC is done.") })], { id: "msg", off: true })], play: [["wait", 900], ["show", "msg"]] },
  ] },
  { id: "update", name: "Update every app at once", about: "On your Android phone", steps: () => [
    { say: T("Open Settings, This phone. New versions are listed under Updates."), scene: [head(T("Updates")), group([row("Moonbase Ski", { value: T("New version") }), row("Moonbase Shortcuts", { value: T("New version") }), row("Moonbase", { value: T("Up to date") })])], play: [["wait", 900]] },
    { say: T("Tap Update all. Android may ask you to confirm each app."), scene: [{ k: "button", id: "all", text: T("Update all") }, group([row(T("Update this app?")), row(T("Update"), { id: "yes", main: true })], { id: "ask", off: true })], play: [["tap", "all"], ["show", "ask"], ["wait", 400], ["tap", "yes"]] },
    { say: T("Moonbase itself comes last and closes for a moment. Then open it again."), scene: [head(T("Updates")), group([row("Moonbase Ski", { value: T("Up to date") }), row("Moonbase Shortcuts", { value: T("Up to date") }), row("Moonbase", { value: T("Up to date") })])], play: [["wait", 900]] },
  ] },
];
let playing = null, dlg = null;
/** closes it and clears up at once. The browser's own close event (Esc) comes later, maybe when the next guide is open already */
function shut() { if (dlg.open) dlg.close(); if (playing) playing.stop(); playing = null; dlg.querySelector(".gd-in").replaceChildren(); }
function open(id) {
  const g = GUIDES.find((x) => x.id === id); if (!g) return;
  if (!dlg) {
    dlg = document.createElement("dialog"); dlg.id = "guideDialog"; dlg.setAttribute("translate", "no"); dlg.setAttribute("aria-labelledby", "guideName");
    dlg.innerHTML = '<div class="gd-top"><h2 id="guideName"></h2><button type="button" class="gd-close"></button></div><div class="gd-in"></div>'; document.body.append(dlg);
    dlg.querySelector(".gd-close").onclick = shut; dlg.addEventListener("click", (e) => { if (e.target === dlg) shut(); });
    dlg.addEventListener("close", () => { if (!dlg.open) shut(); });
  }
  if (playing) playing.stop(); const box = dlg.querySelector(".gd-in"); box.replaceChildren(); dlg.querySelector("h2").textContent = T(g.name); dlg.querySelector(".gd-close").textContent = T("Close");
  if (!dlg.open) dlg.showModal(); playing = Guide.play(box, { steps: g.steps() }, { t: T, end: shut });
}
function paint() {
  const box = document.getElementById("guideTopics"); if (!box) return; box.replaceChildren();
  for (const g of GUIDES) { const b = document.createElement("button"); b.type = "button"; b.className = "help-topic"; for (const [k, s] of [["b", g.name], ["small", g.about], ["span", "Show me ›"]]) { const e = document.createElement(k); e.textContent = s; b.append(e); } b.onclick = () => open(g.id); box.append(b); }
}
window.MoonbaseGuides = { open, GUIDES, T };
document.addEventListener("DOMContentLoaded", paint); if (document.readyState !== "loading") paint();
})();
