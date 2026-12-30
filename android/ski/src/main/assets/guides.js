"use strict";
// The animated guides of Moonbase Ski (Settings > Guides), played by guide.js, drawn with guides.css. A scene uses the words of the real pages, which are
// English, and only made-up things; test/ski-guides.js looks every word up in the page it is from. The sentences are German on a German phone (guides-de.js).
(function () {
const DE = /^de\b/i.test(navigator.language || "") ? window.GUIDES_DE || {} : null;
const T = (s, ...a) => { const x = (DE && DE[s]) || s; let i = 0; return a.length ? x.replace(/%/g, () => a[i++]) : x; };
// ---------- parts ----------
const row = (text, small, value, o) => ({ k: "row", text, small, value, ...o }), group = (...parts) => ({ k: "group", parts }), as = (id, p, off) => ({ ...p, id, off });
/** a blue thing to do, red with main */
const act = (id, text, red) => ({ k: "act", id, text, main: red }), h = (text) => ({ k: "h", text }), head = (text) => ({ k: "head", text }), note = (text, id, off) => ({ k: "note", text, id, off });
/** a slope's number in front of a row; a row with a word to tap at its right */
const slope = (no, colour, text, small, value) => group({ k: "sign " + colour, text: no }, row(text, small, value)), beside = (r, id, word) => group(r, { k: "do", id, text: word });
/** the second part takes the place of the first: show it, hide the other */
const swap = (...parts) => group({ k: "swap", text: "" }, ...parts), bare = (...parts) => group({ k: "bare", text: "" }, ...parts), turn = (a, b) => [["show", b], ["hide", a]];
/** a choice of a few: [text, id, how it looks]; "was": chosen from the start */
const seg = (...l) => group(...l.map(([text, id, look]) => ({ k: "opt" + (look ? " " + look : ""), text, id })));
const now = (text, speed, sign) => group(...(sign ? [{ k: "sign " + sign[1], text: sign[0] }] : []), { k: "now", text }, ...(speed ? [{ k: "fast", text: speed }] : []));
const big = (n) => group({ k: "big", text: n }, { k: "unit", text: "km/h" }), title = (text) => ({ k: "title", text });
const map = (...more) => group({ k: "map", text: "" }, ...more), pins = [{ k: "pin no easy p7", text: "7" }, { k: "pin no medium p12", text: "12" }], hut = { k: "pin hut", id: "hut", text: "Moon Hut" };
const carRow = row("Car, bus or train", "12:10, 4.2 km, top 61 km/h, doesn't count", "9:20");

const GUIDES = [
  { id: "day", name: T("Start and stop a day"), about: T("Recording, breaks, and what runs by itself"), steps: () => [
    { say: T("Tap “Start recording” and put the phone away."),
      scene: [title("Today"), swap(as("go", { k: "button", text: "Start recording" }), as("on", bare(now("Waiting for GPS", "0 km/h"), group(act("", "Take a break"), act("", "Finish the day", true))), true))],
      play: [["tap", "go"], ...turn("go", "on")] },
    { say: T("Your slopes, lifts and top speed are noted by themselves, also with the screen off."),
      scene: [now("On Moonlift, 3:20", "18 km/h"), { k: "cap", text: "Top speed" }, big("52"), h("Last slopes"), group(as("b", slope("12", "medium", "Slope 12", "10:42, 1.8 km", "52 km/h"), true), as("a", slope("7", "easy", "Slope 7", "10:31, 2.4 km", "44 km/h"), true))],
      play: [["show", "a"], ["wait", 500], ["show", "b"]] },
    { say: T("For a rest, tap “Take a break”. It goes on by itself after that time, or when you ski off."),
      scene: [group(act("br", "Take a break")), as("l", group(act("", "Until I go on"), act("", "15 minutes"), act("m", "30 minutes"), act("", "1 hour")), true)],
      play: [["tap", "br"], ["show", "l"], ["wait", 300], ["tap", "m"], ["toast", "Break started"]] },
    { say: T("At the end tap “Finish the day”, then “Finish the day now”."),
      scene: [swap(as("one", group(act("", "Take a break"), act("f", "Finish the day", true))), as("two", group(act("", "Keep recording"), act("s", "Finish the day now", true)), true))],
      play: [["tap", "f"], ...turn("one", "two"), ["wait", 300], ["tap", "s"], ["toast", "Day finished and saved"]] },
    { say: T("It can also finish by itself: at a set time, away from the ski area, or with a low battery."),
      scene: [head("Finish by itself"), group(row("At a time", "When the lifts close, for example", "16:30"), row("When I leave the ski area", "", "", { sw: true, main: true }), row("When the battery is low", "At 10 %, so the phone lasts until you are home", "", { sw: true, id: "bat" }))],
      play: [["tap", "bat"], ["on", "bat"]] },
    { say: T("Near a lift or a slope a day can begin by itself, once the location is allowed all the time."),
      scene: [head("Start by itself"), group(row("Start by itself", "As soon as you are near a lift or a slope", "", { sw: true, main: true }), row("From", "", "08:00"), row("Until", "", "17:00")), group(beside(row("Location all the time"), "al", "Allow"))],
      play: [["wait", 400], ["tap", "al"]] },
  ] },
  { id: "car", name: T("Car or skiing"), about: T("How it is told apart, and how you correct it"), steps: () => [
    { say: T("Moonbase Ski tells skiing from a car, bus or train. That stays a guess."),
      scene: [h("The day so far"), group(as("a", carRow, true), as("b", slope("7", "easy", "Slope 7", "Run 3, 11:48, 2.4 km", "44 km/h"), true))],
      play: [["show", "b"], ["wait", 300], ["show", "a"]] },
    { say: T("Was it skiing after all? Tap “Skiing” below it."),
      scene: [h("The day so far"), swap(as("was", group(carRow, seg(["Skiing", "ski"], ["Car, bus, train", "", "was"]))), as("is", group(slope("", "", "Run 4", "12:10, 4.2 km, corrected by you", "61 km/h"), seg(["Skiing", "", "was"], ["Car, bus, train"])), true))],
      play: [["tap", "ski"], ["on", "ski"], ...turn("was", "is"), ["toast", "Counts as skiing"]] },
    { say: T("Was a drive counted as a run? Tap that run in the list."),
      scene: [h("The day so far"), group(as("r", slope("12", "medium", "Slope 12", "Run 5, 13:05, 3.1 km", "58 km/h")), slope("7", "easy", "Slope 7", "Run 3, 11:48, 2.4 km", "44 km/h"))],
      play: [["wait", 400], ["tap", "r"]] },
    { say: T("The map opens. Tap “This was a car, bus or train”."),
      scene: [map(...pins), group(row("Slope 12", "13:09 · 58 km/h · 1,480 m"), act("c", "This was a car, bus or train"))],
      play: [["wait", 300], ["tap", "c"], ["toast", "Doesn't count"]] },
    { say: T("Your choice stays with that day. A drive is no run and no top speed."),
      scene: [group(row("Car, bus or train", "13:05, 3.1 km, top 58 km/h, corrected by you", "5:10"), seg(["Skiing"], ["Car, bus, train", "", "was"])), group(row("Top speed", "", "52 km/h"), row("Runs", "", "4"))],
      play: [["wait", 600]] },
  ] },
  { id: "lock", name: T("The lock screen page"), about: T("Your day when you take out the phone"), steps: () => [
    { say: T("While a day is recorded, it comes up over the lock screen when the screen goes on."),
      scene: [swap(as("lock", group({ k: "lock", text: "10:44" })), as("page", group({ k: "page", text: "" }, title("Today"), now("Slope 12", "", ["12", "medium"]), { k: "cap", text: "Top speed" }, big("52"), group(row("Average", "", "31 km/h"), row("Runs", "", "2"), row("Length", "", "4.2 km")), { k: "tap", text: "Tap to close" }), true))],
      play: [["wait", 500], ...turn("lock", "page")] },
    { say: T("A tap closes it. The phone stays locked."),
      scene: [swap(as("page", group({ k: "page", text: "" }, title("Today"), now("Slope 12", "", ["12", "medium"]), { k: "cap", text: "Top speed" }, big("52"), group(row("Average", "", "31 km/h"), row("Runs", "", "2"), row("Length", "", "4.2 km")), { k: "tap", text: "Tap to close" })), as("lock", group({ k: "lock", text: "10:44" }), true))],
      play: [["wait", 300], ["tap", "page"], ...turn("page", "lock")] },
    { say: T("Android may have to allow it. Settings, “When I take out the phone” shows what is missing."),
      scene: [head("When I take out the phone"), swap(as("no", group(beside(row("Full screen notifications", "Android 14 and newer ask you for that"), "al", "Allow"))), as("yes", bare(note("Android allows everything the page needs.")), true))],
      play: [["wait", 400], ["tap", "al"], ...turn("no", "yes")] },
    { say: T("Tap “Try it”, lock the phone, wait a few seconds and switch the screen on."),
      scene: [head("When I take out the phone"), swap(as("a", group(act("try", "Try it"))), as("b", group(act("", "Waiting for the screen")), true)), note("Now lock the phone, wait a few seconds and switch the screen on", "n", true)],
      play: [["tap", "try"], ...turn("a", "b"), ["show", "n"]] },
    { say: T("Anyone who sees the phone sees this page too. “Show my day” switches it off."),
      scene: [head("When I take out the phone"), swap(as("a", group(row("Show my day", "While recording, over the lock screen, until you tap it away", "", { sw: true, main: true, id: "sw" }))), as("b", group(row("Show my day", "While recording, over the lock screen, until you tap it away", "", { sw: true })), true))],
      play: [["wait", 400], ["tap", "sw"], ...turn("a", "b")] },
  ] },
  { id: "map", name: T("Map and search"), about: T("Slopes, huts and lifts, also without reception"), steps: () => [
    { say: T("Move the map with one finger, zoom and turn it with two. Tap a hut or a lift to see more."),
      scene: [map(...pins, hut), as("card", group(row("Moon Hut", "Mountain hut")), true)],
      play: [["wait", 300], ["tap", "hut"], ["show", "card"]] },
    { say: T("Tap the field at the top and type a number or a name."),
      scene: [head("Search"), group({ k: "find", id: "q", text: "" }, { k: "do", id: "s", text: "Search" }), as("hits", bare(h("On this part of the map"), group(slope("12", "medium", "Slope 12", "Slope, 640 m away"))), true)],
      play: [["tap", "q"], ["type", "q", "12"], ["tap", "s"], ["show", "hits"]] },
    { say: T("Tap what was found, and the map flies there."),
      scene: [h("On this part of the map"), group(as("hit", slope("12", "medium", "Slope 12", "Slope, 640 m away"))), as("m", map(...pins), true)],
      play: [["wait", 300], ["tap", "hit"], ["show", "m"]] },
    { say: T("The button with the layers switches between 3D and 2D and chooses what is shown."),
      scene: [swap(as("m", map(...pins, { k: "tool", id: "tool", text: "" })), as("s", bare(head("On the map"), seg(["3D", "", "was"], ["2D", "two"]), group(row("Huts and restaurants", "", "", { sw: true, main: true }), row("Slope numbers", "", "", { sw: true, main: true }))), true))],
      play: [["wait", 300], ["tap", "tool"], ...turn("m", "s"), ["wait", 300], ["tap", "two"], ["on", "two"]] },
    { say: T("On Wi-Fi the Alps are saved on the phone by themselves. Then the map works without reception."),
      scene: [h("Maps on this phone"), swap(as("a", group(row("The Alps", "Downloads by itself over Wi-Fi, 49 MB"), row("Lifts, slopes, huts and sights", "Downloads by itself over Wi-Fi, 13 MB"))), as("b", group(row("The Alps", "On this phone, 49 MB"), row("Lifts, slopes, huts and sights", "On this phone, 13 MB")), true))],
      play: [["wait", 900], ...turn("a", "b")] },
    { say: T("Skiing elsewhere in Europe? Tap “Download” in the settings before you go."),
      scene: [h("Maps on this phone"), swap(as("a", group(beside(row("All other mountains of Europe", "91 MB. Without it those mountains need internet"), "get", "Download"))), as("b", group(row("All other mountains of Europe", "On this phone, 91 MB")), true))],
      play: [["wait", 400], ["tap", "get"], ["wait", 500], ...turn("a", "b")] },
  ] },
  { id: "route", name: T("Routes and voice"), about: T("The way there on slopes and lifts, also spoken"), steps: () => [
    { say: T("Tap a hut or a lift on the map, then “Route here”."),
      scene: [map(...pins, hut), as("card", bare(group(row("Moon Hut", "Mountain hut")), { k: "button", id: "to", text: "Route here" }), true)],
      play: [["wait", 300], ["tap", "hut"], ["show", "card"], ["wait", 300], ["tap", "to"]] },
    { say: T("Choose the hardest colour you like. Harder ones come only where there is no other way."),
      scene: [group(row("To Moon Hut", "From Where I am")), seg(["Green", "", "c novice"], ["Blue", "bl", "c easy"], ["Red", "", "c medium was"], ["Black", "", "c advanced"])],
      play: [["wait", 300], ["tap", "bl"], ["on", "bl"]] },
    { say: T("The map shows the way, and below it are the lifts and slopes one after the other."),
      scene: [map({ k: "way", id: "way", off: true, text: "" }, ...pins, { ...hut, id: "" }), group(row("Moonlift", "", "6 min"), row("Slope 7", "", "1.2 km"))],
      play: [["wait", 400], ["show", "way"]] },
    { say: T("Tap “Guide me by voice”. While a day is recorded, it also speaks with the screen off."),
      scene: [swap(as("a", { k: "button", id: "a", text: "Guide me by voice" }), as("b", group(row("Guiding you by voice"), act("", "Stop the voice")), true)), { k: "ai", id: "v", off: true, text: "" }],
      play: [["tap", "a"], ...turn("a", "b"), ["type", "v", "Take slope 7, the blue one."]] },
    { say: T("The voice speaks English. Choose it in the settings under “Voice”; a tap plays it."),
      scene: [head("Voice"), group(as("one", row("British 1")), row("British 2"), row("American 1")), note("Get more voices")],
      play: [["wait", 300], ["tap", "one"]] },
  ] },
  { id: "short", name: T("Triggers for Shortcuts"), about: T("Let Moonbase Shortcuts do something while you ski"), steps: () => [
    { say: T("Open a shortcut in Moonbase Shortcuts, tap “Add a trigger”, then “Moonbase Ski”."),
      scene: [h(T("When")), group(act("add", T("Add a trigger"))), as("l", bare(h(T("What should start it?")), group(as("s", row("Moonbase Ski")))), true)],
      play: [["tap", "add"], ["show", "l"], ["wait", 300], ["tap", "s"]] },
    { say: T("Choose the moment, for example “Getting on a lift”."),
      scene: [head("Moonbase Ski"), group(row(T("A day begins")), row(T("New top speed above")), as("l", row(T("Getting on a lift"))), row(T("At a hut or restaurant")))],
      play: [["wait", 300], ["tap", "l"]] },
    { say: T("Add a step: what should happen then."),
      scene: [h(T("Do")), group(act("add", T("Add a step"))), as("l", group(as("s", row(T("Say it out loud"))), row("Moonbase Ski")), true)],
      play: [["tap", "add"], ["show", "l"], ["wait", 300], ["tap", "s"]] },
    { say: T("Some are ready-made, such as “My numbers on the lift”."),
      scene: [h(T("Ready-made")), group(as("r", row(T("My numbers on the lift"), T("Moonbase Ski: on every lift it says your top speed, runs and metres down"))), row(T("Last lift")))],
      play: [["wait", 300], ["tap", "r"]] },
    { say: T("Try it without skiing: open “Test” in Ski's settings and tap an event."),
      scene: [head("Test"), group(act("", "A day begins"), act("e", "On a lift"), act("", "New top speed")), note("Sent “On a lift” to Moonbase Shortcuts.", "n", true)],
      play: [["wait", 300], ["tap", "e"], ["show", "n"]] },
  ] },
];
// ---------- the two pages ----------
const ui = () => window.skiUI, lang = () => { const s = document.querySelector("#sheet > div"); if (s && DE) s.lang = "de"; }; let playing = null;
function list() {
  const { U, sheet, top, open } = ui(); if (playing) playing.stop(); playing = null; U.sheet = "guides";
  sheet(`${top(T("Guides"))}<div class="gh">${T("Short and animated. Everything in them is made up, and nothing is changed.")}</div>${GUIDES.map((g) => open(g.name, g.about, `data-guide="${g.id}"`)).join("")}`); lang();
}
function show(id) {
  const g = GUIDES.find((x) => x.id === id), { U, sheet, top } = ui(); if (playing) playing.stop(); U.sheet = "guide";
  sheet(`${top(g.name)}<div id="guide"></div>`); lang(); playing = Guide.play(document.querySelector("#guide"), { steps: g.steps() }, { t: T, end: list });
}
document.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.a === "guides") list(); else if (b.dataset.guide) show(b.dataset.guide); });
window.Guides = { list, show, all: GUIDES, name: T("Guides"), about: T("Short and animated, step by step") };
})();
