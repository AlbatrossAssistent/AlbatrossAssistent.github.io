"use strict";
// Everything a shortcut can be made of: what starts it (when), what is checked (cond), what it does (steps) and what a screen shows
// (items). Each entry: n name, g group, h a hint, f its fields, need what Android has to allow, s its line in the list.
// A field: [key, kind, label, more]. Kotlin does the work (Core.kt, Phone.kt); test/shortcuts-app.js checks that both know the same.
(function (root) {
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const days = (d) => { const a = (d && d.length ? d : [0, 1, 2, 3, 4, 5, 6]).slice().sort(), k = a.join(""); return k === "0123456" ? "every day" : k === "12345" ? "on weekdays" : k === "06" ? "at the weekend" : a.map((x) => (x + 6) % 7).sort().map((x) => DAYS[(x + 1) % 7]).join(", "); };
const cut = (s, n = 60) => { s = String(s == null ? "" : s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const q = (s, n) => (s ? `“${cut(s, n)}”` : "");
const secs = (s) => { const n = Number(s); return !n ? String(s || 0) + " s" : n % 3600 === 0 ? n / 3600 + " h" : n % 60 === 0 ? n / 60 + " min" : n + " s"; };
const ON = { on: "On", off: "Off" };
const KIND = { supermarket: "Supermarket", bakery: "Bakery", convenience: "Corner shop", pharmacy: "Pharmacy", doctor: "Doctor", hospital: "Hospital", gym: "Gym", restaurant: "Restaurant", cafe: "Café", fastfood: "Fast food", bar: "Bar or pub", fuel: "Petrol station", station: "Train station", airport: "Airport", school: "School", university: "University", library: "Library", cinema: "Cinema", bank: "Bank", post: "Post office", hardware: "DIY store", clothes: "Clothes shop", electronics: "Electronics shop", mall: "Shopping centre", park: "Park", parking: "Car park", church: "Place of worship", hotel: "Hotel" };

// x: names for ids: x.app(id), x.flow(id), x.place(id), x.screen(id), x.pc(id)
const when = {
  time: { n: "Time of day", g: "Time", f: [["at", "time", "At", { d: "08:00" }], ["days", "days", "On"]], need: ["exact"], s: (p) => `At ${p.at}, ${days(p.days)}` },
  every: { n: "Every few minutes", g: "Time", f: [["mins", "num", "Minutes", { d: 60, min: 1, max: 1440 }], ["from", "time", "Only from (empty: all day)"], ["to", "time", "until"]], need: ["exact"], h: "While the phone lies still and unused, Android may do it less often.", s: (p) => `Every ${p.mins} min` + (p.from && p.to ? `, ${p.from} to ${p.to}` : "") },
  sun: { n: "Sunrise or sunset", g: "Time", f: [["ev", "pick", "", { o: { sunset: "Sunset", sunrise: "Sunrise" }, d: "sunset" }], ["off", "num", "Minutes later (minus: earlier)", { d: 0, min: -300, max: 300 }], ["days", "days", "On"]], need: ["location", "exact"], s: (p) => (Number(p.off) ? `${Math.abs(p.off)} min ${p.off < 0 ? "before" : "after"} ` : "At ") + (p.ev || "sunset") + ", " + days(p.days) },
  date: { n: "A date", g: "Time", f: [["date", "date", "On"], ["at", "time", "At", { d: "09:00" }], ["yearly", "bool", "Every year"]], need: ["exact"], s: (p) => `${p.date || "a date"} at ${p.at}` + (p.yearly ? ", every year" : "") },
  calendar: { n: "Calendar event", g: "Time", f: [["text", "text", "Only events with these words", { ph: "all events" }], ["before", "num", "Minutes before it starts", { d: 10, min: 0, max: 1440 }]], need: ["calendar", "exact"], s: (p) => `${p.before || 0} min before ${p.text ? "events with " + q(p.text) : "each calendar event"}` },
  boot: { n: "Phone started", g: "Time", f: [], s: () => "When the phone has started" },
  place: { n: "A place", g: "Where I am", f: [["place", "place", "Place"], ["on", "pick", "", { o: { arrive: "I arrive", leave: "I leave" }, d: "arrive" }]], need: ["location", "bglocation"], h: "Android notices it with a delay of a few minutes, to save the battery. Your position stays on the phone.", s: (p, x) => `${p.on === "leave" ? "Leaving" : "Arriving at"} ${x.place(p.place)}` },
  kind: { n: "A kind of place", g: "Where I am", f: [["kind", "pick", "", { o: KIND, d: "supermarket" }], ["on", "pick", "", { o: { arrive: "I arrive", leave: "I leave" }, d: "arrive" }]], need: ["location", "bglocation"], h: "To find out what is around you, your position is sent to OpenStreetMap whenever you stop somewhere new. Nothing else in this app does that by itself.", s: (p) => `${p.on === "leave" ? "Leaving" : "Arriving at"} any ${(KIND[p.kind] || "").toLowerCase()}` },
  app: { n: "An app", g: "Apps", f: [["app", "app", "App"], ["on", "pick", "", { o: { open: "Is opened", close: "Is left" }, d: "open" }]], need: ["usage"], s: (p, x) => `${x.app(p.app)} is ${p.on === "close" ? "left" : "opened"}` },
  notif: { n: "Notification arrives", g: "Apps", f: [["app", "app", "From", { any: "any app" }], ["title", "text", "Title has the words", { ph: "anything" }], ["text", "text", "Text has the words", { ph: "anything, or this | or that" }]], need: ["notifaccess"], h: "The steps get {trigger_title}, {trigger_text} and {trigger_app}. This is also the way to react to messages.", s: (p, x) => `Notification from ${p.app ? x.app(p.app) : "any app"}` + (p.title || p.text ? ` with ${q(p.title || p.text)}` : "") },
  share: { n: "Text shared from an app", g: "Apps", f: [["text", "text", "Only if it has the words", { ph: "anything" }]], h: "In another app, tap Share and choose Moonbase Shortcuts. The text is {trigger_text}.", s: (p) => "Shared text" + (p.text ? " with " + q(p.text) : "") },
  call: { n: "Phone call", g: "Apps", f: [["on", "pick", "", { o: { ring: "It rings", answer: "Answered or dialled", end: "Ended" }, d: "ring" }]], need: ["phone"], h: "Who is calling is only visible in the notification of the phone app.", s: (p) => ({ ring: "The phone rings", answer: "A call begins", end: "A call has ended" })[p.on] || "The phone rings" },
  battery: { n: "Battery level", g: "Phone", f: [["dir", "pick", "", { o: { below: "Falls to", above: "Rises to" }, d: "below" }], ["level", "num", "Percent", { d: 20, min: 1, max: 100 }]], s: (p) => `Battery ${p.dir === "above" ? "rises" : "falls"} to ${p.level} %` },
  power: { n: "Charger", g: "Phone", f: [["on", "pick", "", { o: { plugged: "Plugged in", unplugged: "Unplugged" }, d: "plugged" }]], s: (p) => `Charger ${p.on === "unplugged" ? "unplugged" : "plugged in"}` },
  screen: { n: "Screen", g: "Phone", f: [["on", "pick", "", { o: { unlock: "Unlocked", on: "Switched on", off: "Switched off" }, d: "on" }]], s: (p) => p.on === "unlock" ? "Phone unlocked" : `Screen ${p.on || "on"}` },
  ring: { n: "Ring mode", g: "Phone", f: [["on", "pick", "Changes to", { o: { silent: "Silent", vibrate: "Vibrate", normal: "Sound" }, d: "silent" }]], s: (p) => `Ring mode changes to ${p.on === "normal" ? "sound" : p.on || "silent"}` },
  wifi: { n: "Wi-Fi", g: "Connections", f: [["on", "pick", "", { o: { connect: "Connects", disconnect: "Disconnects" }, d: "connect" }], ["name", "text", "Network", { ph: "any" }]], need: ["location", "bglocation"], h: "Android only tells the network's name to apps that may see the position.", s: (p) => `Wi-Fi ${p.name ? q(p.name) + " " : ""}${p.on || "connect"}s` },
  bt: { n: "Bluetooth device", g: "Connections", f: [["on", "pick", "", { o: { connect: "Connects", disconnect: "Disconnects" }, d: "connect" }], ["name", "text", "Its name", { ph: "any device" }]], need: ["bluetooth"], s: (p) => `${p.name ? q(p.name) : "Any Bluetooth device"} ${p.on || "connect"}s` },
  headset: { n: "Headphone cable", g: "Connections", f: [["on", "pick", "", { o: { in: "Plugged in", out: "Pulled out" }, d: "in" }]], h: "For Bluetooth headphones use “Bluetooth device”.", s: (p) => `Headphones ${p.on === "out" ? "pulled out" : "plugged in"}` },
  net: { n: "Internet", g: "Connections", f: [["on", "pick", "", { o: { lost: "Is gone", back: "Is back" }, d: "lost" }]], s: (p) => `Internet is ${p.on === "back" ? "back" : "gone"}` },
  airplane: { n: "Flight mode", g: "Connections", f: [["on", "pick", "", { o: ON, d: "on" }]], s: (p) => `Flight mode ${p.on || "on"}` },
  nfc: { n: "NFC tag", g: "Touch and movement", f: [["tag", "nfc", "Tag"]], h: "Works while the phone is unlocked.", s: (p) => p.tag ? "NFC tag …" + p.tag.slice(-6) : "An NFC tag" },
  shake: { n: "Shake the phone", g: "Touch and movement", f: [], h: "Works while the screen is on. Needs a little more battery.", s: () => "The phone is shaken" },
  flip: { n: "Lay it down", g: "Touch and movement", f: [["on", "pick", "", { o: { down: "Screen down", up: "Screen up" }, d: "down" }]], h: "On some phones only while the screen is on. Needs a little more battery.", s: (p) => `Laid with the screen ${p.on || "down"}` },
  near: { n: "Something close to the screen", g: "Touch and movement", f: [["on", "pick", "", { o: { near: "Comes close", far: "Goes away" }, d: "near" }]], s: (p) => p.on === "far" ? "Nothing close to the screen any more" : "Something close to the screen" },
  light: { n: "Light in the room", g: "Touch and movement", f: [["dir", "pick", "", { o: { below: "Gets darker than", above: "Gets brighter than" }, d: "below" }], ["level", "num", "Lux (night 5, living room 100, outside 10000)", { d: 10, min: 0, max: 100000 }]], s: (p) => `${p.dir === "above" ? "Brighter" : "Darker"} than ${p.level} lux` },
  steps: { n: "Steps today", g: "Touch and movement", f: [["n", "num", "Steps reached", { d: 10000, min: 1, max: 200000 }]], need: ["activity"], s: (p) => `${p.n} steps today` },
  var: { n: "A variable changes", g: "More", f: [["name", "var", "Variable"]], h: "Only variables that are kept.", s: (p) => `{${p.name || "…"}} changes` },
  link: { n: "Its own link", g: "More", f: [], h: "Anything on this phone that can open a link can start the shortcut. The link holds a secret: treat it like a password.", s: () => "Its secret link is opened" },
};
const OPS = { is: "is", not: "is not", gt: "is more than", lt: "is less than", has: "contains", hasnot: "doesn't contain", empty: "is empty", filled: "isn't empty", match: "fits the pattern" };
const cond = {
  val: { n: "Compare a value", f: [["a", "text", "Value", { ph: "{battery}" }], ["op", "pick", "", { o: OPS, d: "is" }], ["b", "text", "With", { show: (p) => !["empty", "filled"].includes(p.op) }]], s: (p) => `${cut(p.a, 30) || "…"} ${OPS[p.op || "is"]}` + (["empty", "filled"].includes(p.op) ? "" : ` ${cut(p.b, 30) || "…"}`) },
  time: { n: "Between two times", f: [["from", "time", "From", { d: "08:00" }], ["to", "time", "Until", { d: "20:00" }]], s: (p) => `between ${p.from} and ${p.to}` },
  days: { n: "On some days", f: [["days", "days", "On", { d: [1, 2, 3, 4, 5] }]], s: (p) => days(p.days) },
  place: { n: "At a place", f: [["place", "place", "Place"], ["on", "pick", "", { o: { at: "I am there", away: "I am not there" }, d: "at" }]], need: ["location", "bglocation"], s: (p, x) => `${p.on === "away" ? "not " : ""}at ${x.place(p.place)}` },
  expr: { n: "A formula", f: [["e", "text", "Is true", { ph: "battery < 30 and not charging", raw: true }]], s: (p) => cut(p.e) || "a formula" },
};
const COLOR = ["color", "color", "Colour"], POS = ["pos", "pick", "Where", { o: { center: "Middle", top: "Top", bottom: "Bottom" }, d: "center" }];
const SAVE = (d, l) => ["save", "var", l || "Keep the answer as", { d }];
const steps = {
  notify: { n: "Notification", g: "Show", f: [["title", "text", "Title"], ["text", "long", "Text"], ["buttons", "buttons", "Buttons (up to 3)", { max: 3 }], ["tap", "flow", "A tap on it runs", { any: "opens this app" }], ["how", "pick", "How", { o: { normal: "Normal", loud: "Pops up", silent: "Quiet" }, d: "normal" }], ["stay", "bool", "Can't be swiped away"], COLOR, ["id", "text", "Name (the same name replaces it)", { ph: "this shortcut", more: true }]], need: ["notifications"], s: (p) => `Notification ${q(p.title || p.text)}` },
  notifyoff: { n: "Take a notification away", g: "Show", f: [["id", "text", "Its name", { ph: "this shortcut" }]], s: (p) => `Take the notification ${q(p.id)} away` },
  popup: { n: "Pop-up", g: "Show", f: [["icon", "emoji", "Picture"], ["title", "text", "Title"], ["text", "long", "Text"], ["buttons", "buttons", "Buttons", { max: 6 }], COLOR, POS, ["secs", "num", "Closes by itself after (seconds, 0: never)", { d: 0 }], SAVE("", "Keep the tapped button as")], need: ["overlay"], h: "The next step waits until it is closed.", s: (p) => `Pop-up ${q(p.title || p.text)}` },
  ask: { n: "Ask me", g: "Show", f: [["what", "pick", "", { o: { text: "A text", number: "A number", yesno: "Yes or no", list: "Choose from a list" }, d: "text" }], ["title", "text", "Question"], ["text", "long", "Small text"], ["options", "long", "Choices (one per line)", { show: (p) => p.what === "list" }], ["preset", "text", "Already filled in", { show: (p) => ["text", "number"].includes(p.what || "text") }], SAVE("answer"), ["must", "bool", "Stop the shortcut if I cancel"], ["icon", "emoji", "Picture"], COLOR, POS, ["secs", "num", "Give up after (seconds, 0: never)", { d: 0 }]], need: ["overlay"], h: "Yes or no gives “yes” or “no”.", s: (p) => `Ask ${q(p.title)} → {${p.save || "answer"}}` },
  chip: { n: "Live chip", g: "Show", f: [["short", "text", "In the chip (about 7 letters)"], ["title", "text", "Title"], ["text", "long", "Text"], ["progress", "text", "Bar, 0 to 100 (empty: none)"], ["clock", "pick", "Clock", { o: { none: "None", down: "Counts down", up: "Counts up" }, d: "none" }], ["secs", "num", "Goes away after (seconds, 0: stays)", { d: 0 }], ["buttons", "buttons", "Buttons (up to 3)", { max: 3 }], ["tap", "flow", "A tap on it runs", { any: "opens this app" }], COLOR, ["float", "pick", "Floating chip", { o: { auto: "If the phone has no live chips", always: "Always", never: "Never" }, d: "auto" }], ["id", "text", "Name (the same name updates it)", { ph: "this shortcut", more: true }]], need: ["notifications"], h: "Android 16 shows it in the status bar and on the lock screen. Older phones get a lasting notification and, if allowed, a floating chip.", s: (p) => `Live chip ${q(p.short || p.title)}` },
  chipoff: { n: "End a live chip", g: "Show", f: [["id", "text", "Its name", { ph: "this shortcut" }]], s: (p) => `End the live chip ${q(p.id)}` },
  screen: { n: "Open my screen", g: "Show", f: [["screen", "screen", "Screen"], ["as", "pick", "As", { o: { full: "Full screen", popup: "Pop-up", float: "Floating" }, d: "full" }], ["lock", "bool", "Also over the lock screen", { show: (p) => (p.as || "full") === "full" }]], need: ["overlay"], s: (p, x) => `Open ${x.screen(p.screen)}` },
  screenoff: { n: "Close pop-ups and screens", g: "Show", f: [], s: () => "Close pop-ups and screens" },
  toast: { n: "Short message", g: "Show", f: [["text", "text", "Text"]], s: (p) => `Short message ${q(p.text)}` },
  say: { n: "Say it out loud", g: "Show", f: [["text", "long", "Text"], ["lang", "text", "Language", { ph: "the phone's, or de, en, fr", more: true }]], s: (p) => `Say ${q(p.text)}` },

  ring: { n: "Ring mode", g: "Phone", f: [["mode", "pick", "", { o: { normal: "Sound", vibrate: "Vibrate", silent: "Silent" }, d: "vibrate" }]], need: ["policy"], s: (p) => `Ring mode: ${p.mode === "normal" ? "sound" : p.mode || "vibrate"}` },
  dnd: { n: "Do not disturb", g: "Phone", f: [["mode", "pick", "", { o: { priority: "On", alarms: "Alarms only", off: "Off" }, d: "priority" }]], need: ["policy"], h: "Alarms still sound, a diabetes alarm too. Total silence isn't offered for that reason.", s: (p) => `Do not disturb: ${p.mode === "off" ? "off" : p.mode === "alarms" ? "alarms only" : "on"}` },
  vol: { n: "Volume", g: "Phone", f: [["stream", "pick", "Of", { o: { music: "Music and videos", ring: "Ringing", notification: "Notifications", call: "Calls" }, d: "music" }], ["level", "text", "Percent", { d: "50" }]], s: (p) => `Volume of ${({ ring: "ringing", notification: "notifications", call: "calls" })[p.stream] || "music"}: ${p.level} %` },
  bright: { n: "Brightness", g: "Phone", f: [["mode", "pick", "", { o: { level: "Fixed", auto: "Automatic" }, d: "level" }], ["level", "text", "Percent", { d: "50", show: (p) => p.mode !== "auto" }]], need: ["settings"], s: (p) => `Brightness: ${p.mode === "auto" ? "automatic" : p.level + " %"}` },
  timeout: { n: "Screen stays on for", g: "Phone", f: [["secs", "num", "Seconds", { d: 60, min: 5 }]], need: ["settings"], s: (p) => `Screen stays on for ${secs(p.secs)}` },
  rotate: { n: "Turn the screen by itself", g: "Phone", f: [["on", "pick", "", { o: ON, d: "on" }]], need: ["settings"], s: (p) => `Automatic rotation ${p.on || "on"}` },
  torch: { n: "Torch", g: "Phone", f: [["on", "pick", "", { o: { toggle: "Switch over", on: "On", off: "Off" }, d: "toggle" }]], s: (p) => `Torch ${p.on === "on" || p.on === "off" ? p.on : "on or off"}` },
  vibrate: { n: "Vibrate", g: "Phone", f: [["pattern", "text", "Thousandths of a second: on, off, on …", { d: "300" }]], s: () => "Vibrate" },
  sound: { n: "Play a sound", g: "Phone", f: [["sound", "pick", "", { o: { notification: "Notification", alarm: "Alarm", ringtone: "Ringtone" }, d: "notification" }], ["secs", "num", "At most seconds", { d: 5 }], ["loud", "bool", "Also when the phone is silent"]], s: (p) => `Play the ${p.sound || "notification"} sound` },
  soundoff: { n: "Stop the sound", g: "Phone", f: [], s: () => "Stop the sound" },
  media: { n: "Music keys", g: "Phone", f: [["key", "pick", "", { o: { playpause: "Play or pause", play: "Play", pause: "Pause", next: "Next", prev: "Previous", stop: "Stop" }, d: "playpause" }]], s: (p) => `Music: ${({ play: "play", pause: "pause", next: "next", prev: "previous", stop: "stop" })[p.key] || "play or pause"}` },
  nav: { n: "Press a phone button", g: "Phone", f: [["what", "pick", "", { o: { home: "Home", back: "Back", recents: "Recent apps", lock: "Lock the phone", screenshot: "Screenshot", notifications: "Open notifications", quick: "Open quick settings", power: "Power menu" }, d: "home" }]], need: ["access"], s: (p) => ({ back: "Press Back", recents: "Recent apps", lock: "Lock the phone", screenshot: "Take a screenshot", notifications: "Open notifications", quick: "Open quick settings", power: "Power menu" })[p.what] || "Press Home" },
  tap: { n: "Tap a text on the screen", g: "Phone", f: [["text", "text", "The text"]], need: ["access"], h: "In the app that is open right now. It looks for up to 5 seconds.", s: (p) => `Tap ${q(p.text)}` },
  clearnotif: { n: "Dismiss notifications", g: "Phone", f: [["app", "app", "From", { any: "all apps" }], ["text", "text", "Only with these words", { ph: "all" }]], need: ["notifaccess"], h: "Never those of Gluco, Moonbase and CamAPS FX.", s: (p, x) => `Dismiss notifications${p.app ? " from " + x.app(p.app) : ""}` },
  sysset: { n: "Any system setting", g: "Phone", f: [["ns", "pick", "List", { o: { system: "system", secure: "secure", global: "global" }, d: "system" }], ["key", "text", "Name"], ["value", "text", "Value"]], need: (p) => p.ns === "secure" || p.ns === "global" ? ["secure"] : ["settings"], h: "For people who know the names of Android's settings. A wrong value can upset the phone.", s: (p) => `Setting ${p.key || "…"} = ${cut(p.value, 30)}` },

  app: { n: "Open an app", g: "Open", f: [["app", "app", "App"]], need: ["overlay"], s: (p, x) => `Open ${x.app(p.app)}` },
  url: { n: "Open a web page", g: "Open", f: [["url", "text", "Address", { ph: "example.com" }]], need: ["overlay"], h: "Also links into other apps, like spotify: or geo:", s: (p) => `Open ${cut(p.url, 40) || "a web page"}` },
  settings: { n: "Open a switch in the settings", g: "Open", f: [["panel", "pick", "", { o: { wifi: "Wi-Fi", internet: "Internet", bluetooth: "Bluetooth", hotspot: "Hotspot", nfc: "NFC", airplane: "Flight mode", location: "Location", sound: "Sound", display: "Display", battery: "Battery", all: "All settings" }, d: "wifi" }]], need: ["overlay"], h: "Android doesn't let apps switch these themselves, so this opens them and you tap once.", s: (p) => `Open the settings for ${({ internet: "internet", bluetooth: "Bluetooth", hotspot: "hotspot", nfc: "NFC", airplane: "flight mode", location: "location", sound: "sound", display: "display", battery: "battery", all: "everything" })[p.panel] || "Wi-Fi"}` },
  alarm: { n: "Set an alarm", g: "Open", f: [["at", "text", "At", { d: "07:00" }], ["label", "text", "Name"]], need: ["overlay"], s: (p) => `Set an alarm for ${p.at}` },
  timer: { n: "Start a timer", g: "Open", f: [["secs", "text", "Seconds", { d: "300" }], ["label", "text", "Name"]], need: ["overlay"], s: (p) => `Timer for ${secs(p.secs)}` },
  dial: { n: "Dial a number", g: "Open", f: [["number", "text", "Number"]], need: ["overlay"], h: "Opens the phone app with the number. You start the call.", s: (p) => `Dial ${p.number || "…"}` },
  sms: { n: "Write a text message", g: "Open", f: [["number", "text", "Number"], ["text", "long", "Text"]], need: ["overlay"], h: "Opens it ready to send. You tap Send.", s: (p) => `Text message to ${p.number || "…"}` },
  share: { n: "Share a text", g: "Open", f: [["text", "long", "Text"]], need: ["overlay"], s: (p) => `Share ${q(p.text)}` },
  intent: { n: "Android intent", g: "Open", f: [["to", "pick", "As", { o: { activity: "Open", broadcast: "Message to apps" }, d: "activity" }], ["action", "text", "Action"], ["data", "text", "Data"], ["type", "text", "Type"], ["pkg", "text", "Package"], ["cls", "text", "Class"], ["extras", "long", "Extras (name=value, one per line)"]], h: "For people who know Android: starts functions other apps offer.", s: (p) => `Intent ${cut(p.action || p.pkg, 40)}` },

  set: { n: "Set a variable", g: "Data", f: [["name", "var", "Name"], ["value", "long", "Value", { ph: "a text, {battery} or {= 1 + 2}" }], ["keep", "bool", "Keep it after this shortcut has ended"]], s: (p) => `{${p.name || "…"}} = ${cut(p.value, 40)}` },
  add: { n: "Add a line to a list", g: "Data", f: [["name", "var", "List"], ["value", "text", "Line"]], s: (p) => `Add ${q(p.value, 30)} to {${p.name || "…"}}` },
  unset: { n: "Forget a variable", g: "Data", f: [["name", "var", "Name"]], s: (p) => `Forget {${p.name || "…"}}` },
  locate: { n: "Find out where I am", g: "Data", f: [["how", "pick", "", { o: { good: "Quick", best: "Exact (GPS)", last: "Last known" }, d: "good" }]], need: ["location", "bglocation"], h: "Gives {lat}, {lon}, {accuracy} and {map}. Stays on the phone unless a step sends it.", s: () => "Find out where I am" },
  address: { n: "Address of where I am", g: "Data", f: [SAVE("address", "Keep it as")], need: ["location", "bglocation"], h: "Android asks Google for it, so the position leaves the phone. Also gives {street} and {city}.", s: (p) => `Address → {${p.save || "address"}}` },
  http: { n: "Web request", g: "Data", f: [["method", "pick", "", { o: { GET: "GET", POST: "POST", PUT: "PUT", DELETE: "DELETE" }, d: "GET" }], ["url", "text", "Address"], ["headers", "long", "Headers (Name: value)", { more: true }], ["body", "long", "Send", { show: (p) => p.method && p.method !== "GET" }], ["path", "text", "Only this part of the answer (JSON)", { ph: "a.b[0].c" }], SAVE("answer")], s: (p) => `${p.method || "GET"} ${cut(p.url, 40) || "…"}` },
  file: { n: "File", g: "Data", f: [["op", "pick", "", { o: { append: "Add a line", write: "Write", read: "Read", delete: "Delete" }, d: "append" }], ["name", "text", "File", { d: "notes.txt" }], ["text", "long", "Text", { show: (p) => !["read", "delete"].includes(p.op) }], ["save", "var", "Keep it as", { d: "answer", show: (p) => p.op === "read" }]], h: "The app has a folder of its own for these.", s: (p) => `${({ write: "Write", read: "Read", delete: "Delete" })[p.op] || "Add a line to"} ${p.name || "a file"}` },
  copy: { n: "Copy to the clipboard", g: "Data", f: [["text", "long", "Text"]], s: (p) => `Copy ${q(p.text)}` },

  if: { n: "If", g: "Order", f: [["conds", "conds", "If"], ["any", "bool", "One of them is enough"]], blocks: [["then", "Then"], ["else", "Otherwise"]], s: () => "If" },
  repeat: { n: "Repeat", g: "Order", f: [["n", "text", "Times", { d: "3" }]], blocks: [["do", "Repeat"]], h: "{index} counts along.", s: (p) => `Repeat ${p.n} times` },
  each: { n: "For each line", g: "Order", f: [["list", "long", "List", { ph: "{answer}" }], ["sep", "text", "Separated by", { ph: "new lines" }], ["as", "var", "Each one is called", { d: "item" }]], blocks: [["do", "Do"]], s: (p) => `For each of ${cut(p.list, 30) || "…"}` },
  while: { n: "As long as", g: "Order", f: [["conds", "conds", "As long as"], ["any", "bool", "One of them is enough"]], blocks: [["do", "Do"]], s: () => "As long as" },
  wait: { n: "Wait", g: "Order", f: [["secs", "text", "Seconds", { d: "5" }]], s: (p) => `Wait ${secs(p.secs)}` },
  until: { n: "Wait until", g: "Order", f: [["conds", "conds", "Until"], ["any", "bool", "One of them is enough"], ["max", "text", "At most seconds", { d: "60" }]], h: "Afterwards {ok} is true, or false if the time ran out.", s: () => "Wait until" },
  run: { n: "Run another shortcut", g: "Order", f: [["flow", "flow", "Shortcut"]], h: "It shares this shortcut's variables.", s: (p, x) => `Run ${x.flow(p.flow)}` },
  enable: { n: "Switch a shortcut on or off", g: "Order", f: [["flow", "flow", "Shortcut"], ["on", "pick", "", { o: ON, d: "on" }]], s: (p, x) => `Switch ${x.flow(p.flow)} ${p.on || "on"}` },
  stop: { n: "Stop here", g: "Order", f: [], s: () => "Stop here" },
  note: { n: "Note to myself", g: "Order", f: [["text", "long", "Note"]], s: (p) => cut(p.text) || "Note" },

  pc: { n: "On my PC", g: "PC", f: [["do", "pick", "", { o: { app: "Open a program", url: "Open a web page", key: "Music keys", volume: "Volume", bright: "Brightness", lock: "Lock", sleep: "Sleep", shutdown: "Shut down", say: "Say it out loud", notify: "Notification", cover: "Cover the screen", jarvis: "Tell Jarvis", link: "Call a link" }, d: "app" }], ["arg", "text", "What", { show: (p) => !["lock", "sleep", "shutdown"].includes(p.do), ph: "program, address, 0 to 100, text; keys: playpause next prev mute; cover: on off" }]], pc: true, s: (p) => "PC: " + ({ app: "open " + cut(p.arg, 30), url: "open " + cut(p.arg, 30), key: "key " + (p.arg || ""), volume: `volume ${p.arg} %`, bright: `brightness ${p.arg} %`, lock: "lock", sleep: "sleep", shutdown: "shut down", say: "say " + q(p.arg, 30), notify: "notification " + q(p.arg, 30), cover: "cover the screen " + (p.arg || "on"), jarvis: "Jarvis, " + cut(p.arg, 40), link: "call a link" })[p.do || "app"] },
  pcrun: { n: "Run a shortcut of the PC", g: "PC", f: [["id", "pcflow", "Shortcut"], ["name", "hidden", ""]], pc: true, s: (p) => `PC: run ${p.name ? q(p.name) : "a shortcut"}` },
  pcwake: { n: "Wake the PC", g: "PC", f: [], pc: true, h: "Works at home, when the PC is set up for Wake-on-LAN and was connected here once.", s: () => "PC: wake it up" },
};
const W = ["w", "pick", "Width", { o: { 4: "Whole", 2: "Half", 1: "Quarter", 3: "Three quarters" }, d: "4" }];
const items = {
  text: { n: "Text", f: [["text", "long", "Text", { d: "Hello, it is {time}" }], ["size", "pick", "Size", { o: { s: "Small", m: "Normal", l: "Large", xl: "Huge" }, d: "m" }], ["align", "pick", "", { o: { left: "Left", center: "Middle", right: "Right" }, d: "left" }], W, COLOR] },
  button: { n: "Button", f: [["text", "text", "Text", { d: "Tap me" }], ["icon", "emoji", "Picture"], ["flow", "flow", "Runs"], ["close", "bool", "Closes the screen"], W, COLOR] },
  switch: { n: "Switch", f: [["text", "text", "Text", { d: "Switch" }], ["var", "var", "Variable (true or false)"], ["flow", "flow", "Then runs", { any: "nothing" }], W] },
  slider: { n: "Slider", f: [["text", "text", "Text", { d: "Slider" }], ["var", "var", "Variable"], ["min", "num", "From", { d: 0 }], ["max", "num", "To", { d: 100 }], ["flow", "flow", "Then runs", { any: "nothing" }], W, COLOR] },
  input: { n: "Text field", f: [["text", "text", "Text", { d: "Write here" }], ["var", "var", "Variable"], ["flow", "flow", "Then runs", { any: "nothing" }], W] },
  bar: { n: "Bar", f: [["text", "text", "Text", { d: "Battery" }], ["value", "text", "Value", { d: "{battery}" }], ["max", "text", "Full at", { d: "100" }], W, COLOR] },
  gauge: { n: "Ring", f: [["text", "text", "Text", { d: "Battery" }], ["value", "text", "Value", { d: "{battery}" }], ["max", "text", "Full at", { d: "100" }], Object.assign([], W, { 3: Object.assign({}, W[3], { d: "2" }) }), COLOR] },
  list: { n: "List", f: [["list", "long", "Lines", { ph: "{shopping}" }], ["flow", "flow", "A tap runs (with {item})", { any: "nothing" }], W] },
  image: { n: "Picture", f: [["url", "text", "Address (https)"], W] },
  space: { n: "Space", f: [["h", "num", "Height", { d: 24 }], W] },
};
const NEED = {
  notifications: ["Notifications", "Show notifications, live chips and pop-ups' reminders"],
  location: ["Position", "Where the phone is. It stays on the phone"],
  bglocation: ["Position all the time", "Choose “Allow all the time”, so places work while the app is closed"],
  overlay: ["Show over other apps", "Pop-ups, screens, and opening apps while you use another one"],
  usage: ["See which app is open", "For the trigger “An app”"],
  notifaccess: ["Read notifications", "For the trigger “Notification arrives”, music titles and dismissing"],
  access: ["Accessibility", "Press Back or Home, lock, screenshot, tap a text"],
  policy: ["Ring mode and Do not disturb", "Switch them"],
  settings: ["Change phone settings", "Brightness, rotation, how long the screen stays on"],
  exact: ["Exact times", "Run at the minute you chose"],
  battery: ["Run without battery limits", "So Android doesn't put the app to sleep"],
  bluetooth: ["Bluetooth devices", "Notice which device connects"],
  phone: ["Phone calls", "Notice that it rings. Not who calls"],
  calendar: ["Calendar", "Read when events start"],
  activity: ["Steps", "Count today's steps"],
  secure: ["System settings (from a PC)", "Only for “Any system setting”"],
};
const make = (list, kind, key) => { const o = { [key]: kind }; for (const [k, , , m] of list[kind].f) if (m && m.d !== undefined && m.d !== "") o[k] = Array.isArray(m.d) ? m.d.slice() : m.d; for (const [b] of list[kind].blocks || []) o[b] = []; return o; };
const needs = (e, p) => (typeof e.need === "function" ? e.need(p) : e.need) || [];
const walk = (l, f) => { for (const s of l || []) { f(s); for (const [b] of (steps[s.k] || {}).blocks || []) walk(s[b], f); } };
/** what Android has to allow for a whole shortcut */
function needsOf(flow) {
  const n = new Set(), add = (l) => l.forEach((x) => n.add(x)), conds = (l) => (l || []).forEach((c) => cond[c.c || "val"] && add(needs(cond[c.c || "val"], c)));
  for (const t of flow.when || []) if (when[t.t]) add(needs(when[t.t], t)); conds(flow.only);
  walk(flow.steps, (s) => { if (steps[s.k] && !s.off) { add(needs(steps[s.k], s)); conds(s.conds); } });
  return [...n];
}
const API = { when, cond, steps, items, NEED, OPS, KIND, DAYS, days, cut, make, needs, needsOf, walk };
if (typeof module !== "undefined") module.exports = API; else root.Cat = API;
})(typeof window !== "undefined" ? window : globalThis);
