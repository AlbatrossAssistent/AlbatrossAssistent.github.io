"use strict";
// Ready-made shortcuts to start from. Each is an ordinary shortcut that can be changed; places and apps are chosen afterwards.
(function (root) {
const READY = [
  { name: "Good morning", icon: "☀️", color: "#E8590C", about: "Says the time, your next event and the battery",
    when: [{ t: "time", at: "07:00", days: [1, 2, 3, 4, 5], off: true }], steps: [{ k: "say", text: "Good morning. It is {time}. The battery is at {battery} percent." }, { k: "if", conds: [{ a: "{event}", op: "filled" }], then: [{ k: "say", text: "Next: {event}, {event_start}." }], else: [{ k: "say", text: "There is nothing in your calendar." }] }] },
  { name: "Battery is low", icon: "🪫", color: "#E03131", about: "A pop-up at 20 %, with a button for the battery settings",
    when: [{ t: "battery", dir: "below", level: 20 }], steps: [{ k: "popup", icon: "🪫", title: "Battery at {battery} %", text: "Plug it in, or save power.", buttons: [{ text: "Battery settings" }, { text: "Later" }], save: "tapped", color: "#E03131", pos: "center", secs: 60 }, { k: "if", conds: [{ a: "{tapped}", op: "is", b: "Battery settings" }], then: [{ k: "settings", panel: "battery" }], else: [] }] },
  { name: "Fully charged", icon: "🔋", color: "#2F9E44", about: "Tells you once when it has reached 80 %",
    when: [{ t: "battery", dir: "above", level: 80 }], only: [{ c: "val", a: "{charging}", op: "is", b: "true" }], steps: [{ k: "notify", title: "Charged to {battery} %", text: "You can unplug the phone.", how: "loud" }] },
  { name: "Silent at night", icon: "🌙", color: "#364FC7", about: "Do not disturb from 23:00, alarms still sound",
    when: [{ t: "time", at: "23:00" }], steps: [{ k: "dnd", mode: "priority" }, { k: "bright", mode: "level", level: "5" }] },
  { name: "Tea timer", icon: "🍵", color: "#2B8A3E", about: "Asks how long and counts down in a live chip",
    when: [], steps: [{ k: "ask", what: "list", title: "How long?", options: "3\n4\n5\n8", save: "mins", must: true }, { k: "chip", id: "tea", short: "🍵 {mins} min", title: "Tea is brewing", text: "Ready in {mins} minutes", clock: "down", secs: "{= mins * 60}", color: "#2B8A3E", float: "auto" }, { k: "wait", secs: "{= mins * 60}" }, { k: "chipoff", id: "tea" }, { k: "sound", sound: "alarm", secs: 8, loud: true }, { k: "notify", title: "Your tea is ready", text: "{mins} minutes are over.", how: "loud" }] },
  { name: "Face down is silent", icon: "🤫", color: "#495057", about: "Lay the phone on its screen: vibrate only. Turn it up: sound again",
    when: [{ t: "flip", on: "down" }, { t: "flip", on: "up" }], steps: [{ k: "if", conds: [{ a: "{trigger_on}", op: "is", b: "down" }], then: [{ k: "ring", mode: "vibrate" }], else: [{ k: "ring", mode: "normal" }] }] },
  { name: "Shake for the torch", icon: "🔦", color: "#F08C00", about: "Shake the phone to switch the torch", when: [{ t: "shake" }], steps: [{ k: "torch", on: "toggle" }, { k: "vibrate", pattern: "60" }] },
  { name: "Lock the PC when I leave", icon: "🖥️", color: "#1971C2", about: "Leaving home locks your PC", pc: true, when: [{ t: "place", on: "leave", place: "" }], steps: [{ k: "pc", do: "lock" }] },
  { name: "Movie night", icon: "🎬", color: "#862E9C", about: "Do not disturb, dim screen, PC louder", pc: true, when: [], steps: [{ k: "dnd", mode: "priority" }, { k: "bright", mode: "level", level: "10" }, { k: "pc", do: "volume", arg: "70" }] },
  { name: "Shopping list", icon: "🛒", color: "#0B7285", about: "Asks what you need and keeps it in a list", when: [], steps: [{ k: "ask", what: "text", title: "What do you need?", save: "thing", must: true }, { k: "set", name: "shopping", value: "{= default(shopping, '') + (len(shopping) > 0 ? '\n' : '') + thing}", keep: true }, { k: "toast", text: "{= count(shopping)} things on the list" }] },
  { name: "Where did I park?", icon: "🅿️", color: "#5F3DC4", about: "Remembers the spot when the car's Bluetooth disconnects", when: [{ t: "bt", on: "disconnect", name: "my car" }], steps: [{ k: "locate", how: "best" }, { k: "set", name: "car", value: "{map}", keep: true }, { k: "notify", title: "Parking spot saved", text: "Within {accuracy} m, at {time}", how: "silent" }] },
  { name: "Read messages out loud", icon: "🎧", color: "#C2255C", about: "While headphones are on, new notifications are read to you", when: [{ t: "notif", title: "", text: "", app: "" }], only: [{ c: "val", a: "{headphones}", op: "is", b: "true" }], steps: [{ k: "say", text: "{trigger_title}: {= part(trigger_text, 1, 200)}" }] },
];
if (typeof module !== "undefined") module.exports = READY; else root.READY = READY;
})(typeof window !== "undefined" ? window : globalThis);
