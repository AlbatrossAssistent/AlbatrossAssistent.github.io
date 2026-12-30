"use strict";
// The animated guides of Gluco, played by guide.js (the same file as in Shortcuts). Every value in them is made up, and every scene says "Example".
// The alarm rules are not written here a second time: they come from the levels this phone rings at (S.rules, Glucose.kt). Each guide ends with
// the step that says what counts for treatment. A ringing alarm closes the guide at once (draw() in gluco.html), and nothing here makes a sound.
const GT = (s, ...a) => { let i = 0; return I18N.t(a.length ? s.replace(/%/g, () => a[i++]) : s); };
const gRow = (text, small, value, o) => ({ k: "row", text, small, value, ...o }), gBox = (...parts) => ({ k: "group", parts });
/** a scene: marked as an example, always */
const example = (...parts) => [{ k: "head", text: GT("Example") }, ...parts];
const LAST = () => ({ say: GT("For treatment, always go by CamAPS or the pump."),
  scene: [{ k: "head", text: "Gluco" }, gBox({ k: "line", text: GT("A backup only, not a medical device. Keep CamAPS FX's own alerts on.") })], play: [["wait", 300]] });
const GUIDES = [
  { id: "page", name: "Reading the page and the chip", about: "Value, arrow and age", steps: () => [
    { say: GT("At the top is the last value, how old it is and where it is going."),
      scene: example(gBox(gRow(`${fmt(142)} ${unit()} →`, GT("In range, steady"), GT("just now")))), play: [["wait", 300]] },
    { say: GT("The arrow turns with the speed: the steeper it is, the faster the change."),
      scene: example(gBox(gRow("→", "", GT("steady")), gRow("↗", "", GT("rising"), { id: "a", off: true }), gRow("↑", "", GT("rising fast"), { id: "b", off: true }), gRow("↓", "", GT("falling fast"), { id: "c", off: true }))),
      play: [["show", "a"], ["show", "b"], ["show", "c"]] },
    { say: GT("After 20 minutes without a new value it says “Old reading”, and the arrow is gone."),
      scene: example(gBox(gRow(`${fmt(142)} ${unit()}`, GT("no new reading for 25 min"), GT("Old reading")))), play: [["wait", 300]] },
    { say: GT("The same value is in the notification, and from Android 16 in the live chip."),
      scene: [{ k: "head", text: GT("Lock screen and units") }, gBox(gRow(GT("Value in a notification"), GT("Lock screen and status bar; a live chip on Android 16"), "", { id: "sw", sw: true })), { k: "me", id: "chip", off: true, text: `${GT("Example")}: ${fmt(142)}→` }],
      play: [["tap", "sw"], ["on", "sw"], ["show", "chip"]] },
    LAST()] },
  { id: "alarms", name: "The alarms", about: "What each one means", steps: () => {
    const r = { urgent: 55, under: 70, underMin: 60, high: 250, hold: 120, nodata: 120, drop: 27, dropMin: 30, urgentQuiet: 15, ...S.rules }, u = unit();
    return [
      { say: GT("A very low value rings at once, a low one when it lasts."),
        scene: example(gBox(gRow(GT(`Urgent low, under ${fmt(r.urgent)}`), u, GT(after(0))), gRow(GT(`Low, under ${fmt(r.under)}`), u, GT(after(r.underMin)), { id: "a", off: true }))), play: [["show", "a"]] },
      { say: GT("A high value rings when it lasts and isn’t clearly falling already."),
        scene: example(gBox(gRow(GT(`High, over ${fmt(r.high)}`), u, GT(after(r.hold))), { k: "line", id: "a", off: true, text: GT("It waits while the value has fallen by % or more in the last % minutes.", `${fmt(r.drop)} ${u}`, r.dropMin) })), play: [["show", "a"]] },
      { say: GT("“No reading” rings when CamAPS sends nothing: look at the sensor and CamAPS."),
        scene: example(gBox(gRow(GT("No reading"), GT("When CamAPS sends nothing for a while"), GT(after(r.nodata))))), play: [["wait", 300]] },
      { say: GT("“Falling quickly” is a heads-up, at most once every 30 minutes."),
        scene: example(gBox(gRow(GT("Falling quickly"), "", GT(`${S.fallRate || 2} mg/dL a minute`)))), play: [["wait", 300]] },
      { say: GT("“Stop alarm” makes it quiet for a while, not for good."),
        scene: example({ k: "button", id: "stop", text: "Stop alarm" }, gBox(gRow(GT("Urgent low"), "", GT("quiet for %", spLabel(r.urgentQuiet)), { id: "a", off: true }), gRow(GT("Low, high, no reading"), "", GT("quiet for %", spLabel(S.quiet || 60)), { id: "b", off: true }))),
        play: [["tap", "stop"], ["show", "a"], ["show", "b"]] },
      { ...LAST(), scene: [{ k: "head", text: "Gluco" }, gBox({ k: "line", text: GT("The Alarms page shows what is switched on for you.") }, { k: "line", text: GT("A backup only, not a medical device. Keep CamAPS FX's own alerts on.") })] }];
  } },
  // the words of the small window over CamAPS: CarbCard.kt and CamapsScreen.kt
  { id: "photo", name: "The meal photo", about: "Grams from a photo, without leaving CamAPS", steps: () => [
    { say: GT("Start a meal in CamAPS, then tap “Carbs from photo” at the bottom left."),
      scene: example(gBox(gRow("CamAPS", GT("Meal entry"), "– g")), { k: "button", id: "go", text: GT("Carbs from photo") }), play: [["tap", "go"]] },
    { say: GT("Take the photo in the small window. CamAPS stays open behind it."),
      scene: example(gBox(gRow("CamAPS", GT("Meal entry"), "– g")), { k: "button", id: "take", text: GT("Take photo") }, { k: "ai", id: "look", off: true, text: GT("Recognising the meal") }), play: [["tap", "take"], ["show", "look"]] },
    { say: GT("Check every food: the grams are an estimate, and − and + correct them."),
      scene: example({ k: "line", text: GT("Estimate from the photo") }, gBox(gRow("Spaghetti", GT("about % g of it", 160), "40 g"), gRow(GT("Tomato sauce"), GT("about % g of it", 90), "7 g"))), play: [["wait", 300]] },
    { say: GT("“Use” types the grams into CamAPS and presses nothing there."),
      scene: example({ k: "button", id: "use", text: GT("Use % g", 47) }, gBox(gRow("CamAPS", GT("Meal entry"), "47 g", { id: "f", off: true }))), play: [["tap", "use"], ["show", "f"], ["toast", GT("% g entered. Check it, then go on in CamAPS.", 47)]] },
    LAST()] },
  { id: "spare", name: "The spare phone", about: "Connecting it, and spare phone care", steps: () => [
    { say: GT("Connect it once: under “Two phones”, scan the rings the spare phone shows."),
      scene: [{ k: "head", text: GT("Two phones") }, gBox(gRow(GT("Spare phone"), "", GT("Scan"), { id: "scan" })), { k: "ai", id: "ok", off: true, text: GT("Connected to the spare phone") }], play: [["tap", "scan"], ["show", "ok"]] },
    { say: GT("It reads CamAPS there and sends the pump values. The low and high alarms never use them."),
      scene: example(gBox(gRow(GT("Reservoir"), "", "83 U"), gRow(GT("Pump battery"), "", "60 %"))), play: [["wait", 300]] },
    { say: GT("If it doesn’t answer, the first page says so, and “Wake it” tries again."),
      scene: example(gBox(gRow(GT("The spare phone doesn’t answer"), GT("Last heard 12 min ago."))), { k: "button", id: "wake", text: GT("Wake it") }), play: [["tap", "wake"]] },
    { say: GT("Spare phone care repairs small things there by itself."),
      scene: [{ k: "head", text: GT("SPARE PHONE CARE") }, gBox(gRow(GT("Spare phone care"), "", "", { id: "sw", sw: true })), gBox(gRow(GT("CamAPS wasn’t read"), GT("Opened CamAPS"), GT("Works again"), { id: "a", off: true }))], play: [["tap", "sw"], ["on", "sw"], ["show", "a"]] },
    { say: GT("It tells you quietly when the spare phone needs you, for example a charger."),
      scene: example(gBox(gRow(GT("Spare phone: battery % %", 18, "%"), GT("It isn't charging. Put it on the charger, or its values will stop. Go by CamAPS or the pump.")))), play: [["wait", 300]] },
    LAST()] },
  { id: "words", name: "“N/A” and “not confirmed”", about: "When Gluco doesn’t know something", steps: () => [
    { say: GT("“N/A” means: the spare phone’s value is too old to be shown."),
      scene: example(gBox(gRow(GT("Reservoir"), GT("last read 45 min ago on the spare phone"), "N/A"))), play: [["wait", 300]] },
    { say: GT("After 30 minutes there is no old number, and it comes back when CamAPS is read again."),
      scene: example(gBox(gRow(GT("Reservoir"), GT("last read 45 min ago on the spare phone"), "N/A")), gBox(gRow(GT("Reservoir"), GT("read just now"), "83 U", { id: "b", off: true }))), play: [["wait", 500], ["show", "b"]] },
    { say: GT("“Not confirmed” means: typed in CamAPS, but Gluco has no proof that it was given."),
      scene: example(gBox(gRow(`${GT("Meal")} · 12:30`, GT("not confirmed"), "45 g"))), play: [["wait", 300]] },
    { say: GT("When CamAPS reports it, the entry says “given”."),
      scene: example(gBox(gRow(`${GT("Meal")} · 12:30`, GT("not confirmed"), "45 g")), gBox(gRow(`${GT("Meal")} · 12:30`, GT("given"), "45 g", { id: "b", off: true }))), play: [["wait", 500], ["show", "b"]] },
    { say: GT("If a delivery was stopped, only what CamAPS reported is shown."),
      scene: example(gBox(gRow(`${GT("Meal")} · 12:30`, GT("stopped or left, not confirmed"), GT("% U seen", "1.2")))), play: [["wait", 300]] },
    LAST()] },
];
const guidesPage = () => sec("Guides", `${gf("Short and animated. Everything in them is made up.")}${g(GUIDES.map((x) => open1(x.name, "", x.about)))}`);
// the player has a place of its own beside the page: a new value draws the page again, never the guide
let guideNow = null;
function guideView() {
  const x = GUIDES.find((q) => q.name === VIEW.page), box = document.getElementById("guide"); if ((guideNow && guideNow.id) === (x && x.id)) return;
  if (guideNow) guideNow.p.stop(); guideNow = null; box.replaceChildren(); if (!x) return;
  guideNow = { id: x.id, p: Guide.play(box, { steps: x.steps() }, { t: GT, end: () => goBack() }) };
}
/** an alarm: whatever guide is open goes away, and the first page with the value and "Stop alarm" is there */
function guideOver() { if (VIEW.page !== "Guides" && !GUIDES.some((q) => q.name === VIEW.page)) return; VIEW.tab = "today"; VIEW.page = VIEW.up = ""; VIEW.y.today = 0; showView(); place(0); }
