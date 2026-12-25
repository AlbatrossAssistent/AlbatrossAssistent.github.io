"use strict";
// Ski passes held to the phone (NFC): what a read card (from Pass.kt) comes to in words, and the passes somebody kept, a short list
// in the "passes" setting. Pure functions, so they run in tests as well.
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.Passes = make(); })(this, function () {
const MOST = 40;                                                                 // kept passes at most (the setting holds 8000 characters)

/** the card's number in groups of four, as printed numbers are easier to compare */
function group(hex) { return String(hex || "").replace(/(.{4})(?=.)/g, "$1 "); }

/** the lines to show for a read card: [label, value] */
function facts(p) {
  const f = [];
  if (!p || p.error) return f;
  f.push(["Chip", p.kind || "NFC chip"]);
  if (p.maker) f.push(["Made by", p.maker]);
  f.push(["Chip number", group(p.id)]);
  if (p.number) f.push(["As a number", p.number]);
  if (p.memory) f.push(["Memory", p.memory >= 1024 ? p.memory / 1024 + " KB" : p.memory + " bytes"]);
  if (p.apps) f.push(["Applications", p.apps.length ? p.apps.join(", ") : "none listed"]);
  const unit = p.sectors ? "sectors" : "blocks";
  if (p.read || p.locked) f.push(["Readable", p.locked ? `${p.read} ${unit}, ${p.locked} locked` : `${p.read} ${unit}, all open`]);
  for (const w of p.words || []) f.push(["Text on it", w]);
  for (const n of p.ndef || []) f.push([/^https?:\/\//.test(n) ? "Link" : "Says", n]);
  return f;
}

/** what the read shows of the rides: almost always that they are not on the card */
function verdict(p) {
  if (!p || p.error) return "";
  if ((p.ndef || []).some((n) => /^https?:\/\//.test(n))) return "The card links to a page, maybe the resort's: open it to see what it shows.";
  if (p.locked && !p.read) return "Its data is locked with the resort's key, as on most ski passes. The rides are kept by the resort: many show them on their website with the chip number above.";
  if (p.read) return "Some of it can be read, but ski passes keep the rides at the resort, not on the card. The resort's website may show them with the chip number above.";
  return "The chip only gives its number. The rides are kept by the resort: many show them on their website with that number.";
}

/** the kept passes, from the setting's text */
function list(text) {
  try { const a = JSON.parse(text || "[]"); return Array.isArray(a) ? a.filter((x) => x && typeof x.id === "string" && x.id).slice(0, MOST) : []; } catch { return []; }
}
/** keeps a read card under a name (again under the same chip number replaces it), newest first; gives the setting's text */
function keep(text, p, name, now) {
  const a = list(text).filter((x) => x.id !== p.id);
  a.unshift({ id: p.id, name: String(name || "").trim().slice(0, 40) || "Ski pass", kind: p.kind || "", number: p.number || "", at: now });
  return JSON.stringify(a.slice(0, MOST));
}
function drop(text, id) { return JSON.stringify(list(text).filter((x) => x.id !== id)); }
function find(text, id) { return list(text).find((x) => x.id === id) || null; }

return { facts, verdict, group, list, keep, drop, find, MOST };
});
