"use strict";
// Shortcuts: things your PC does by itself. host/shortcuts.js runs them (from boot, with no browser open); this page makes and
// changes them: when (a time on chosen days, with or without holidays; a date; arriving at or leaving a place; Alexa; its own
// link) and what (steps like the Hub's routines). Also here: holidays and your own days off, your places, the Alexa skill's setup.
// With "Report where this device is" on, a device tells the PC where it is while Moonbase is open on it (after moving 30 m, or
// every 5 minutes), and the PC runs a place's shortcuts when the device arrives or leaves.
// Uses the main page's helpers: $, esc, toast, pcCall, connected, guestMode.
(() => {
const SC = { data: null, open: false, secs: new Set(), lang: "" };
const page = () => $("#shortcutsPage");
const DAYS = [[1, "Mo"], [2, "Tu"], [3, "We"], [4, "Th"], [5, "Fr"], [6, "Sa"], [0, "Su"]];
const DAYNAME = { 0: "Sun", 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat" };
// [label, placeholder]
const STEP = {
  app: ["Open a program", "Spotify"], url: ["Open a website", "https://…"], key: ["Media key", ""], volume: ["Set the volume (%)", "30"],
  bright: ["Set the brightness (%)", "70"], say: ["Say out loud", "Good morning!"], link: ["Call a link", "https://… (Voice Monkey for Alexa, a smart plug…)"],
  notify: ["Show a notification on the PC", "The washing machine is done"], cover: ["Disable screen", ""], shortcut: ["Run another shortcut", ""],
  jarvis: ["Tell Jarvis", "open my mail"], wait: ["Wait", "10s, 5m or 1h"], lock: ["Lock the PC", ""], sleep: ["Put the PC to sleep", ""], shutdown: ["Shut the PC down", ""],
  // done by the Moonbase Android app on the phone that arrived (or left); the PC skips them
  pnotify: ["Phone: show a notification", "Don't forget the keys"], plist: ["Phone: show a list from Notes", ""], pshop: ["Phone: open a list full screen", ""], pring: ["Phone: ring mode", ""],
  pdnd: ["Phone: Do not disturb", ""], pvol: ["Phone: media volume (%)", "30"], pbright: ["Phone: screen brightness (%)", "50"],
};
const PHONE = new Set(["pnotify", "plist", "pshop", "pring", "pdnd", "pvol", "pbright"]);
const RING = { normal: "Ring", vibrate: "Vibrate", silent: "Silent" };
const allLists = () => (window.notesLists ? window.notesLists() : []);
const lists = () => allLists().filter((x) => !x.alias);      // to pick from (the shopping list's old ids are only for the phone)
const NOARG = new Set(["lock", "sleep", "shutdown"]);
const KEYS = { playpause: "Play / pause", next: "Next track", prev: "Previous track", mute: "Mute", volup: "Volume up", voldown: "Volume down" };
const COUNTRIES = { DE: "Germany", AT: "Austria", CH: "Switzerland", NL: "Netherlands", BE: "Belgium", LU: "Luxembourg", FR: "France", IT: "Italy", ES: "Spain",
  PT: "Portugal", GB: "United Kingdom", IE: "Ireland", DK: "Denmark", SE: "Sweden", NO: "Norway", FI: "Finland", PL: "Poland", CZ: "Czechia", US: "United States", CA: "Canada", AU: "Australia" };
const call = (body) => pcCall("/pc/shortcuts", body);
const fetchAll = () => pcCall("/pc/shortcuts", null, "GET");
const copy = (t) => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast("Copied"), () => { window.prompt("Copy this:", t); });

// ---------- words ----------
function daysText(days) {
  const s = [...days].sort().join("");
  return s === "0123456" ? "Every day" : s === "12345" ? "Weekdays" : s === "06" ? "Weekends" : DAYS.filter(([d]) => days.includes(d)).map(([d]) => DAYNAME[d]).join(", ");
}
const fmtDay = (d, year) => new Date(d + "T12:00:00").toLocaleDateString([], { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });
const offWords = (o) => (!o ? "" : ` ${o > 0 ? "+" : "−"}${Math.abs(o) >= 60 && Math.abs(o) % 60 === 0 ? Math.abs(o) / 60 + " h" : Math.abs(o) + " min"}`);
function onlyWords(c) {
  if (c.c === "between") return `only ${c.from}–${c.to}`;
  const p = SC.data.places.find((x) => x.id === c.place);
  return `only if ${c.who === "nobody" ? "nobody" : "someone"} is at ${p ? p.name : "a deleted place"}`;
}
function whenWords(w) {
  if (w.t === "sun") { const p = SC.data.places.find((x) => x.id === w.place); return `${daysText(w.days)} at ${w.ev}${offWords(w.off)}${p && SC.data.places.length > 1 ? " (" + p.name + ")" : ""}${w.hol === "skip" ? ", not on holidays" : w.hol === "only" ? ", only on holidays" : ""}`; }
  if (w.t === "start") return "When the PC starts";
  if (w.t === "every") return `Every ${w.mins >= 60 && w.mins % 60 === 0 ? w.mins / 60 + " h" : w.mins + " min"}${w.from && w.to ? ` (${w.from}–${w.to})` : ""}`;
  if (w.t === "time") return `${daysText(w.days)} at ${w.at}${w.hol === "skip" ? ", not on holidays" : w.hol === "only" ? ", only on holidays" : ""}`;
  if (w.t === "date") return `${w.yearly ? "Every " + fmtDay(w.date, false) : fmtDay(w.date, true)} at ${w.at}`;
  if (w.t === "kind") return (w.on === "arrive" ? "At any " : "Leaving any ") + String((SC.data.kinds || {})[w.kind] || w.kind).toLowerCase() + " (phone)";
  const p = SC.data.places.find((x) => x.id === w.place);
  return (w.on === "arrive" ? "Arriving at " : "Leaving ") + (p ? p.name : "a deleted place");
}
function stepWords(s) {
  const a = s.arg || "";
  return { app: "Open " + a, url: "Open " + a.replace(/^https?:\/\/(www\.)?/, "").split("/")[0], key: KEYS[a] || a, volume: "Volume " + a + "%", bright: "Brightness " + a + "%",
    say: "Say “" + (a.length > 40 ? a.slice(0, 40) + "…" : a) + "”", link: "Call " + (a.replace(/^(GET|POST|PUT)\s+/i, "").replace(/^https?:\/\/(www\.)?/, "").split(/[/?]/)[0]),
    cover: a === "off" ? "Screen back on" : "Disable screen", notify: "Notify “" + (a.length > 30 ? a.slice(0, 30) + "…" : a) + "”", shortcut: "Run " + (((SC.data && SC.data.items.find((x) => x.id === a)) || {}).name || "a deleted shortcut"),
    jarvis: "Jarvis: " + a, wait: "Wait " + a, lock: "Lock", sleep: "Sleep", shutdown: "Shut down",
    pnotify: "Phone: “" + (a.length > 30 ? a.slice(0, 30) + "…" : a) + "”", plist: "Phone: show " + ((allLists().find((x) => x.id === a) || {}).title || "a deleted list"), pshop: "Phone: open " + ((allLists().find((x) => x.id === a) || {}).title || "a deleted list") + " full screen",
    pring: "Phone: " + (RING[a] || a).toLowerCase(), pdnd: "Phone: Do not disturb " + (a === "off" ? "off" : "on"), pvol: "Phone volume " + a + "%", pbright: "Phone brightness " + a + "%" }[s.kind] || s.kind;
}
function ago(t) {
  const d = new Date(t), now = new Date(), hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return "today " + hm;
  if (now - d < 6 * 864e5) return d.toLocaleDateString([], { weekday: "long" }) + " " + hm;
  return d.toLocaleDateString([], { day: "numeric", month: "short" }) + " " + hm;
}

// ---------- the page ----------
async function load() {
  if (!page()) return;
  if (!SC.data) page().innerHTML = `<div class="sc-wrap"><div class="sc-head"><h1>Shortcuts</h1></div><div class="empty-note">Loading your shortcuts from the PC…</div></div>`;
  try { SC.data = await fetchAll(); }
  catch (e) {
    page().innerHTML = `<div class="sc-wrap"><div class="sc-head"><h1>Shortcuts</h1></div><div class="empty-note">${esc(/Unknown PC request|404/.test(e.message) ? "The Moonbase on your PC is too old for shortcuts: update it (the app updates by itself; a host started by hand needs a restart)." : e.message)}</div></div>`;
    return;
  }
  render();
}
function render() {
  const d = SC.data; if (!d || !page()) return;
  page().innerHTML = `<div class="sc-wrap">
    <div class="sc-head"><h1>Shortcuts</h1><span class="sc-sp"></span><button class="btn small primary" data-a="new" type="button">New shortcut</button></div>
    <p class="sc-sub">Your PC does these by itself: at a time, on a date, when you arrive somewhere or leave, or when you ask Alexa. They run on the PC, so nothing has to stay open here. The PC's time: ${esc(d.now)}.</p>
    <div class="sc-list">${d.items.length ? d.items.map(card).join("") : `<div class="empty-note">No shortcuts yet. <b>New shortcut</b> starts with an example: weekdays at 7:00, not on holidays, the PC says “Good morning!”. Add steps like opening the news or setting the volume.</div>`}</div>
    ${phoneSec()}${holSec(d)}${placeSec(d)}${alexaSec(d)}${glucoSec(d)}${linkSec()}
  </div>`;
  page().querySelectorAll("details[data-sec]").forEach((el) => { if (SC.secs.has(el.dataset.sec)) el.open = true; el.ontoggle = () => { el.open ? SC.secs.add(el.dataset.sec) : SC.secs.delete(el.dataset.sec); if (el.open && el.dataset.sec === "places") mapUp(); }; });
  if (SC.secs.has("places")) mapUp();
  androidSync();
  paintWhere();
}
const card = (it) => `<article class="sc-card${it.on ? "" : " off"}" data-id="${esc(it.id)}">
  <div class="sc-top"><input type="checkbox" class="switch" data-a="toggle" ${it.on ? "checked" : ""} aria-label="${esc(it.name)} on"><b class="sc-name">${esc(it.name)}</b><span class="sc-sp"></span>
    <button class="btn small" data-a="run" type="button" ${it.running ? "disabled" : ""}>${it.running ? "Running…" : "Run now"}</button><button class="btn small ghost" data-a="edit" type="button">Edit</button></div>
  <div class="sc-when">${[...it.when.map(whenWords), ...(it.alexa ? ["Alexa"] : [])].map((x) => `<span class="sc-chip">${esc(x)}</span>`).join("")}${(it.only || []).map((c) => `<span class="sc-chip dim">${esc(onlyWords(c))}</span>`).join("") || '<span class="sc-chip dim">Only by hand or its link</span>'}</div>
  <div class="sc-steps">${esc(it.steps.map(stepWords).join("  →  ") || "No steps yet")}</div>
  ${it.last ? `<div class="sc-last ${it.last.ok ? "" : "bad"}">${esc((it.last.ok ? "Ran " : "Stopped ") + ago(it.last.at) + " (" + it.last.via + ")" + (it.last.ok ? "" : ": " + it.last.error))}</div>` : ""}
</article>`;

function holSec(d) {
  const h = d.holidays, regs = h.regions;
  const opt = (k, n, cur) => `<option value="${esc(k)}" ${k === cur ? "selected" : ""}>${esc(n)}</option>`;
  return `<details class="sc-sec" data-sec="hol"><summary>Holidays and days off <small>${esc(COUNTRIES[h.country] || h.country)}${h.region ? " · " + esc((regs && regs[h.region]) || h.region) : ""}${h.today ? " · today: " + esc(h.today) : ""}</small></summary>
    <div class="sc-secb">
      <p class="sc-tip">For shortcuts set to “not on holidays” or “only on holidays”.${h.country === "DE" ? " Pick your state: some holidays are only in some states." : ""}</p>
      <div class="row">
        <div class="field"><label>Country</label><select class="hub-in" data-h="country">${Object.entries(COUNTRIES).map(([k, n]) => opt(k, n, h.country)).join("")}${COUNTRIES[h.country] ? "" : opt(h.country, h.country, h.country)}</select></div>
        <div class="field"><label>${regs ? "State" : "Region (optional, e.g. BE)"}</label>${regs ? `<select class="hub-in" data-h="region">${opt("", "Only the nationwide holidays", h.region)}${Object.entries(regs).map(([k, n]) => opt(k, n, h.region)).join("")}</select>` : `<input class="hub-in" data-h="region" value="${esc(h.region)}" maxlength="3" autocomplete="off">`}</div>
      </div>
      <p class="sc-tip"><b>Coming up:</b> ${h.next.length ? h.next.map((x) => esc(fmtDay(x.date, true) + " " + x.name + (x.to ? " (to " + fmtDay(x.to, true) + ")" : ""))).join(" · ") : "nothing known yet (other countries' holidays need the PC to be online once)"}</p>
      <h4>Your own days off</h4>
      <p class="sc-tip">A vacation or a bridge day counts as a holiday, so “not on holidays” skips it too.</p>
      <div class="sc-extra">${h.extra.map(extraRow).join("")}</div>
      <div class="sc-adds"><button class="btn small" data-a="extra-add" type="button">+ Day off</button><span class="sc-sp"></span><button class="btn small primary" data-a="hol-save" type="button">Save holidays</button></div>
    </div></details>`;
}
const extraRow = (x) => `<div class="sc-x-row"><input type="date" class="hub-in" data-e="from" value="${esc(x.from || "")}" aria-label="From"><span>to</span><input type="date" class="hub-in" data-e="to" value="${esc(x.to || "")}" aria-label="To (optional)"><input class="hub-in" data-e="name" value="${esc(x.name || "")}" placeholder="Vacation" maxlength="40" aria-label="Name"><button class="sc-x" data-a="extra-del" type="button" aria-label="Remove">×</button></div>`;

// ---------- the Moonbase Android app ----------
// In the app (window.AlbatrossAndroid, android/): which permissions it has, and everything it needs to work on its own in the
// background: the places and areas, the kinds of places your shortcuts use, the phone steps, the lists from Notes, and the links
// that tell the PC (its own steps then run there). In a phone's browser: where to get the app.
const APK = "https://github.com/AlbatrossAssistent/AlbatrossAssistent.github.io/releases/download/android-app/albatross.apk";
const PERMS = [["location", "Location while in use"], ["background", "Location all the time"], ["notifications", "Notifications"], ["dnd", "Change ring mode and Do not disturb"], ["settings", "Change the brightness"], ["battery", "Run in the background (battery)"]];
function phoneSec() {
  const A = window.AlbatrossAndroid;
  if (!A) {
    if (!/Android/i.test(navigator.userAgent)) return "";
    return `<details class="sc-sec" data-sec="phone"><summary>This phone <small>get the Moonbase app</small></summary><div class="sc-secb">
      <p class="sc-tip">With the Moonbase app for Android, this phone notices your places and areas, and kinds of places like any supermarket, even while Moonbase is closed. Then it shows a list, a notification or changes a phone setting, and tells your PC.</p>
      <p><a class="btn small primary" href="${APK}">Download the app</a></p>
      <p class="sc-tip">Open the downloaded file and allow installing from your browser when Android asks. The app isn't in the Play Store.</p></div></details>`;
  }
  return `<details class="sc-sec" data-sec="phone"><summary>This phone <small>Moonbase app</small></summary><div class="sc-secb">
    <p class="sc-tip">This phone watches your places, areas and kinds of places in the background and runs the phone steps itself. Its permissions, updates and the diabetes alarm are in <button class="linkish" type="button" data-a="phone-settings">Settings → This phone</button> (they work without the PC too).</p></div></details>`;
}
// Settings → This phone (only in the Android app, works without a PC): permissions, the diabetes alarm, updates
function phonePane() {
  const A = window.AlbatrossAndroid;
  return `<p class="sc-tip">This phone watches your places, areas and kinds of places in the background, runs the phone steps itself, and tells your PC so its steps run there. The diabetes alarm works on its own, without the PC.</p>
    ${A.glucose ? `<div class="sc-glu" id="scGlu"></div>` : ""}
    <h4 class="sc-glu-h" style="margin-top:14px">Permissions</h4>
    <div class="sc-perms" id="scPerms"></div>
    <p class="sc-tip" id="scPhoneState"></p>
    <div class="sc-adds"><button class="btn small" data-a="phone-test" type="button">Show a test notification</button>${A.pcNotes ? '<button class="btn small" data-a="phone-pcnote" type="button">Test a message from your PC</button>' : ""}</div>
    ${A.pcNotes ? '<p class="sc-tip">Your PC can send messages here, for example when a long job is done. They also arrive with Moonbase closed, usually within 15 minutes, and later if the phone has been lying still for a long time.</p>' : ""}
    <h4 class="sc-glu-h" style="margin-top:14px">Updates</h4>
    ${A.apps ? `<div class="sc-perms" id="scApps"></div>` : ""}
    ${A.update ? `<div class="sc-perm" id="scUpd"${A.apps ? " hidden" : ""}></div><label class="sc-tip" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" id="scUpdAuto"> Look for updates when the app opens</label><p class="sc-tip">If updating here doesn’t work: <a href="${APK}">download the newest app in the browser</a> and open the file (Android asks to allow the browser once).</p>` : `<p class="sc-tip">This version of the app can't update itself yet: <a href="${APK}">download the newest app</a> once and open it; from then on it updates itself.</p>`}`;
}
window.phoneSettings = function () {
  const A = window.AlbatrossAndroid, box = document.getElementById("phonePane"); if (!A || !box) return;
  box.innerHTML = phonePane(); paintPhone(); if (A.apps) { try { A.appsCheck(); } catch {} paintApps(); }
};
// the phone's buttons, wherever they are (Settings → This phone): no PC needed
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]"); if (!b || !window.AlbatrossAndroid) return;
  const a = b.dataset.a, A = window.AlbatrossAndroid;
  if (!/^(phone-|glu-)/.test(a)) return;
  e.preventDefault(); e.stopPropagation();
  try {
    if (a === "phone-settings") { if (typeof openSettings === "function") { openSettings("phone"); switchTab("phone"); } return; }
    if (a === "glu-ask") { if (A.glucoAsk) A.glucoAsk(b.dataset.perm); setTimeout(paintGlucose, 1500); return; }
    if (a === "glu-install") { try { A.glucoInstall(); } catch {} setTimeout(paintGlucose, 400); return; }
    if (a === "phone-perm") { A.askPermission(b.dataset.perm); setTimeout(paintPhone, 1500); return; }
    if (a === "phone-test") { A.test(); return; }
    if (a === "phone-pcnote") {
      b.disabled = true;
      pcCall("/pc/phonenote", { title: "Your PC", text: "Messages from your PC arrive like this." })
        .then((r) => { if (!r.ok) throw new Error(r.error || "The message couldn't be sent"); A.pcNotes(); toast("Sent. It should show up in a few seconds."); })
        .catch((err) => toast(err.message)).finally(() => { b.disabled = false; });
      return;
    }
    if (a === "glu-test") { A.glucoseTest(); return; }
    if (a === "glu-testlow") { if (A.glucoseTestLow) A.glucoseTestLow(); else toast("Update the app first (Settings → This phone)"); return; }
    if (a === "glu-own-add" || a === "glu-own-del") {
      const l = ((gluLast && gluLast.custom) || []).map((o) => ({ ...o }));
      if (a === "glu-own-add") {
        const level = +$("#ownLevel").value;
        if (!(level >= 40 && level <= 400)) return toast("Give a level from 40 to 400 mg/dL");
        l.push({ id: Math.random().toString(36).slice(2, 10), name: $("#ownName").value.trim() || "My alarm", below: $("#ownBelow").value === "1", level, min: +$("#ownMin").value || 0, sound: $("#ownSound").value, on: true });
      }
      try { A.glucoseSet(JSON.stringify({ custom: a === "glu-own-del" ? l.filter((o) => o.id !== b.dataset.id) : l })); } catch {}
      toast(a === "glu-own-add" ? "Alarm added" : "Alarm deleted"); setTimeout(paintGlucose, 400); return;
    }
    if (a === "glu-fall-try") { try { A.glucoseSet(JSON.stringify({ testFall: true })); } catch {} toast("Shows the falling-quickly screen on the phone"); return; }
    if (a === "glu-sport") {
      // Stop (data-min="0"), or Start / Change: for the time on the bar, from now
      const len = +(($("#gluSportLen") || {}).value || 60), min = b.dataset.min != null ? +b.dataset.min : len;
      try { A.glucoseSet(JSON.stringify(min ? { sport: min, sportLen: min } : { sport: 0 })); } catch {}
      toast(min ? "Doing sports for " + gluSpLabel(min) + ": more sugar is counted" : "Sports stopped"); setTimeout(paintGlucose, 400); return;
    }
    if (a === "glu-sound-try") { const el = $("#" + b.dataset.for); if (el) { try { A.glucoseSet(JSON.stringify({ soundPreview: el.value, previewLow: !!b.dataset.low })); } catch {} toast("Playing it on the phone, at the volume set here"); } return; }
    if (a === "glu-levels" || a === "glu-levels-reset") {
      const v = (id) => Math.round(Number(($("#" + id) || {}).value));
      const lv = a === "glu-levels-reset" ? { reset: true } : { urgent: v("lvUrgent"), under: v("lvUnder"), underMin: v("lvUnderMin"), high: v("lvHigh"), hold: v("lvHold"), nodata: v("lvNodata") };
      if (!lv.reset && Object.values(lv).some((x) => !Number.isFinite(x))) return toast("Fill in every level as a number");
      try { A.glucoseSet(JSON.stringify({ levels: lv })); } catch {}
      toast(lv.reset ? "Back to the default levels" : "Levels saved"); setTimeout(paintGlucose, 400); return;
    }
    if (a === "glu-stop") { A.glucoseStop(); setTimeout(paintGlucose, 300); return; }
    if (a === "phone-apps") { A.appsUpdate(); setTimeout(paintApps, 300); return; }
    if (a === "phone-appscheck") { A.appsCheck(); setTimeout(paintApps, 300); return; }
    if (a === "phone-check" || a === "phone-install") { A[a === "phone-check" ? "checkUpdate" : "installUpdate"](); setTimeout(paintUpdate, 400); return; }
  } catch (err) { toast(err.message); }
}, true);
function paintPhone() {
  const A = window.AlbatrossAndroid, box = $("#scPerms"); if (!A || !box) return;
  let st = {}; try { st = JSON.parse(A.permissions()); } catch {}
  box.innerHTML = PERMS.map(([k, l]) => `<div class="sc-perm"><span>${st[k] ? "✓" : "○"} ${esc(l)}</span>${st[k] ? "" : `<button class="btn small" data-a="phone-perm" data-perm="${k}" type="button">Allow</button>`}</div>`).join("");
  let info = {}; try { info = JSON.parse(A.state()); } catch {}
  const el = $("#scPhoneState"); if (el) el.textContent = info.text || "";
  paintUpdate(); paintGlucose();
}
// ---------- the diabetes alarm (android/.../Glucose.kt): reads CamAPS FX's notifications, rings on a long high ----------
const GLU_PERMS = [["notifaccess", "Read CamAPS FX's notifications (notification access)"], ["notifications", "Notifications"], ["fullscreen", "Full-screen alarm on the lock screen"], ["overlay", "Alarm page over other apps (Display over other apps)"], ["exact", "Alarms on time"], ["dnd", "Ring through Do not disturb"], ["battery", "Run in the background (battery)"]];
// the preview: the newest value, the last 5 hours as a line (250 and 180 marked), and how close it is to ringing
function gluPreview(g, r) {
  const rd = g.readings || [];
  if (!rd.length) return `<div class="glu-prev empty"><b>—</b><small>${g.listening ? "No reading from CamAPS FX yet. Keep its notification on; the first one usually comes within 5 minutes." : "Allow notification access below first."}</small></div>`;
  const [lt, lv] = rd[rd.length - 1], age = Math.round((g.now - lt) / 60000);
  const col = lv > r.high ? "#d93025" : lv < 70 ? "#e37400" : lv > r.low ? "#f2a600" : "#188038";
  const W = 300, H = 90, t0 = g.now - 5 * 3600e3, lo = 40, hi = Math.max(320, ...rd.map((x) => x[1]) ) + 10;
  const X = (t) => ((t - t0) / (5 * 3600e3)) * W, Y = (v) => H - ((v - lo) / (hi - lo)) * H;
  const pts = rd.map(([t, v]) => `${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const highFor = g.highSince ? Math.round((g.now - g.highSince) / 60000) : 0;
  const drop = g.ago30 != null ? g.ago30 - lv : null;
  const longOk = g.episode || highFor >= r.hold, notDown = drop == null || drop < r.drop, quiet = g.quietUntil > g.now;
  const checks = [
    [lv > r.high, `Above ${r.high}: ${lv > r.high ? "yes" : "no"} (${lv} mg/dL)`],
    [longOk, g.episode ? "Same high as before (hasn't been under " + r.low + " since)" : `High for ${Math.floor(highFor / 60)} h ${highFor % 60} min of ${r.hold / 60} h`],
    [notDown, drop == null ? "No reading from 30 minutes ago to compare" : `Last 30 min: ${drop >= 0 ? "down " + drop : "up " + -drop} mg/dL (coming down means ${r.drop} or more)`],
    [!quiet, quiet ? "Quiet after Stop until " + new Date(g.quietUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Not in the quiet hour"],
  ];
  const lowFor = g.lowSince ? Math.round((g.now - g.lowSince) / 60000) : 0;
  if (lv < (r.under || 70)) checks.unshift([lowFor >= (r.underMin || 60), `Under ${r.under || 70} for ${lowFor} of ${r.underMin || 60} min (the low alarm)`]);
  const would = g.on && ((lv > r.high && longOk && notDown && !quiet) || (lv < (r.under || 70) && lowFor >= (r.underMin || 60) && !(g.lowQuietUntil > g.now)));
  return `<div class="glu-prev">
    <div class="glu-now"><b style="color:${col}">${lv}</b><span>mg/dL<br><small>${age <= 0 ? "just now" : age + " min ago"}${age > 20 ? " · old" : ""}</small></span></div>
    <svg class="glu-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Glucose, last 5 hours">
      <rect x="0" y="${Y(r.high)}" width="${W}" height="${Math.max(0, Y(r.low) - Y(r.high))}" fill="rgba(242,166,0,.10)"/>
      <line x1="0" x2="${W}" y1="${Y(r.high)}" y2="${Y(r.high)}" stroke="#d93025" stroke-dasharray="4 3" stroke-width="1"/>
      <line x1="0" x2="${W}" y1="${Y(r.low)}" y2="${Y(r.low)}" stroke="#188038" stroke-dasharray="4 3" stroke-width="1"/>
      <line x1="0" x2="${W}" y1="${Y(r.under || 70)}" y2="${Y(r.under || 70)}" stroke="#e37400" stroke-dasharray="4 3" stroke-width="1"/>
      <polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      ${rd.length === 1 ? `<circle cx="${X(lt)}" cy="${Y(lv)}" r="3" fill="currentColor"/>` : ""}
    </svg>
    <div class="glu-axis"><small>5 h ago</small><small><span style="color:#d93025">— ${r.high}</span> <span style="color:#188038">— ${r.low}</span> <span style="color:#e37400">— ${r.under || 70}</span></small><small>now</small></div>
    <ul class="glu-checks">${checks.map(([ok, t]) => `<li class="${ok ? "on" : ""}">${ok ? "●" : "○"} ${esc(t)}</li>`).join("")}</ul>
    <p class="glu-would ${would ? "yes" : ""}">${g.alarming ? "Ringing now" : would ? "It would ring now" : g.on ? "It wouldn't ring now" : "Switched off: it would never ring"} · ${rd.length} reading${rd.length === 1 ? "" : "s"} in 5 h</p>
  </div>`;
}
// what it gets from CamAPS FX: the last notifications and the number read from each, to see whether reading works
function gluSeen(g) {
  const seen = (g.seen || []).slice().reverse(), t = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const why = !g.listening ? "Notification access is off, so nothing from CamAPS FX arrives. Allow it below."
    : !g.connectedAt ? "Notification access is on, but Android hasn't connected the reader yet. Switch Moonbase off and on again in notification access, or restart the phone."
    : !seen.length ? "Nothing from CamAPS FX has arrived since the reader connected. Is CamAPS FX running, with its notification showing?" : "";
  return `<details class="sc-glu-rules"${seen.length && seen[0].v == null ? " open" : ""}><summary>What it reads from CamAPS FX</summary>
    ${why ? `<p class="sc-tip">${esc(why)}</p>` : ""}
    ${seen.map((x) => `<p class="sc-tip glu-seen"><b>${x.v != null ? x.v + " mg/dL" : "no number found"}</b> · ${t(x.t)} · <small>${esc(x.pkg)}</small><br><small>“${esc(x.raw)}”</small></p>`).join("")}
    ${!seen.length && g.listening && g.connectedAt ? `<p class="sc-tip">Apps with a permanent notification it sees (names only): ${(g.others || []).length ? (g.others || []).map((x) => `<code>${esc(x)}</code>`).join(", ") : "none yet"}. If CamAPS FX is among them under another name, share that name so the reader can listen to it.</p>` : ""}
    ${seen.length && seen[0].v == null ? '<p class="sc-tip">It sees CamAPS FX but finds no glucose in it. Copy this text and share it, so the reader can be taught this layout.</p>' : ""}
  </details>`;
}
// why the number might not be on the lock screen / always-on display, with the button that fixes it (GlucoseLive.status)
function gluLiveLine(A, g) {
  if (g.live === false || !g.on || !A.glucoseLive) return "";
  let L = {}; try { L = JSON.parse(A.glucoseLive()); } catch { return ""; }
  const ask = g.via === "gluco" ? "glu-ask" : "phone-perm", app = g.via === "gluco" ? "Moonbase Gluco" : "Moonbase";
  const fix = (perm, label) => `<button class="btn small" data-a="${ask}" data-perm="${perm}" type="button">${label}</button>`;
  const rows = [];
  if (!L.notifications) rows.push([`Notifications from ${app} are off.`, fix("notifications", "Allow")]);
  else if (L.channel === 0) rows.push(["The “Glucose on the lock screen” notifications are turned off.", fix("livechannel", "Turn on")]);
  else if (L.channel > 0 && L.channel < 3) rows.push(["The glucose notification is set to silent, so the always-on display hides it. Set it to Default (alerting).", fix("livechannel", "Open")]);
  if (L.lockscreen === false) rows.push(["This phone hides notifications on the lock screen (Settings → Notifications → Lock screen).", ""]);
  if (L.promoted === false) rows.push([`Android 16 can show it as a live chip: allow “Live updates” for ${app}.`, fix("promoted", "Allow")]);
  if (g.last == null) rows.push(["It appears with the first reading from CamAPS FX.", ""]);
  const ok = L.shown && !rows.length;
  return `<div class="sc-perms">${ok ? '<div class="sc-perm"><span>✓ Showing on the lock screen. On the always-on display it is the small number icon; some phones (Samsung) need “Show notifications” turned on in the always-on display settings.</span></div>' : rows.map(([t, b]) => `<div class="sc-perm"><span>○ ${esc(t)}</span>${b}</div>`).join("")}</div>`;
}
// the big number on the always-on display: drawn by Moonbase Gluco, a small companion app (android/gluco) that Moonbase
// installs and updates and sends every reading (GlucoLink.kt). It is only mentioned here.
const GLUCO_LOGO = '<span class="gluco-logo" aria-hidden="true"><svg viewBox="0 0 28 28"><path fill="#fff" fill-rule="evenodd" d="M14.00,1.85L14.53,1.97 15.02,2.29 15.48,2.75 15.90,3.22 16.31,3.60 16.73,3.81 17.20,3.84 17.75,3.71 18.34,3.51 18.97,3.35 19.56,3.32 20.07,3.48 20.47,3.84 20.74,4.37 20.91,5.00 21.04,5.61 21.20,6.14 21.46,6.54 21.86,6.80 22.39,6.96 23.00,7.09 23.63,7.26 24.16,7.53 24.52,7.92 24.68,8.44 24.65,9.03 24.49,9.66 24.29,10.25 24.16,10.80 24.19,11.27 24.40,11.69 24.78,12.10 25.25,12.52 25.71,12.98 26.03,13.47 26.15,14.00 26.03,14.53 25.71,15.02 25.25,15.48 24.78,15.90 24.40,16.31 24.19,16.73 24.16,17.20 24.29,17.75 24.49,18.34 24.65,18.97 24.68,19.56 24.52,20.07 24.16,20.47 23.63,20.74 23.00,20.91 22.39,21.04 21.86,21.20 21.46,21.46 21.20,21.86 21.04,22.39 20.91,23.00 20.74,23.63 20.47,24.16 20.07,24.52 19.56,24.68 18.97,24.65 18.34,24.49 17.75,24.29 17.20,24.16 16.73,24.19 16.31,24.40 15.90,24.78 15.48,25.25 15.02,25.71 14.53,26.03 14.00,26.15 13.47,26.03 12.98,25.71 12.52,25.25 12.10,24.78 11.69,24.40 11.27,24.19 10.80,24.16 10.25,24.29 9.66,24.49 9.03,24.65 8.44,24.68 7.92,24.52 7.53,24.16 7.26,23.63 7.09,23.00 6.96,22.39 6.80,21.86 6.54,21.46 6.14,21.20 5.61,21.04 5.00,20.91 4.37,20.74 3.84,20.47 3.48,20.08 3.32,19.56 3.35,18.97 3.51,18.34 3.71,17.75 3.84,17.20 3.81,16.73 3.60,16.31 3.22,15.90 2.75,15.48 2.29,15.02 1.97,14.53 1.85,14.00 1.97,13.47 2.29,12.98 2.75,12.52 3.22,12.10 3.60,11.69 3.81,11.27 3.84,10.80 3.71,10.25 3.51,9.66 3.35,9.03 3.32,8.44 3.48,7.92 3.84,7.53 4.37,7.26 5.00,7.09 5.61,6.96 6.14,6.80 6.54,6.54 6.80,6.14 6.96,5.61 7.09,5.00 7.26,4.37 7.53,3.84 7.92,3.48 8.44,3.32 9.03,3.35 9.66,3.51 10.25,3.71 10.80,3.84 11.27,3.81 11.69,3.60 12.10,3.22 12.52,2.75 12.98,2.29 13.47,1.97ZM9.91,10.47H10.85A1.88,1.88 0,0 1,12.73 12.35V15.12A1.88,1.88 0,0 1,10.85 17H9.91A1.88,1.88 0,0 1,8.02 15.12V12.35A1.88,1.88 0,0 1,9.91 10.47ZM17.15,10.47H18.09A1.88,1.88 0,0 1,19.98 12.35V15.12A1.88,1.88 0,0 1,18.09 17H17.15A1.88,1.88 0,0 1,15.27 15.12V12.35A1.88,1.88 0,0 1,17.15 10.47Z"/></svg></span>';
let glucoChecked = false;
function gluAod(A, g) {
  const G = g.gluco; if (!G || !A.glucoInstall) return "";
  if (!glucoChecked && A.glucoCheck) { glucoChecked = true; try { A.glucoCheck(); } catch {} setTimeout(() => $("#scGlu") && paintGlucose(), 3000); }
  const head = `<div class="gluco-head">${GLUCO_LOGO}<div><b>Moonbase Gluco</b><small>Runs the diabetes alarm and shows your glucose on the always-on display</small></div></div>`;
  const busy = G.state === "downloading" ? `Downloading… ${G.progress >= 0 ? G.progress + "%" : ""}` : G.state === "installing" ? (G.note || "Installing…") : "";
  if (busy) { setTimeout(() => $("#scGlu") && paintGlucose(), 1000); return head + `<p class="sc-tip">${esc(busy)}</p>`; }
  const note = G.note ? `<p class="sc-tip">${esc(G.note)}</p>` : "";
  if (!G.installed) return head + `<p class="sc-tip">A small companion app that runs the diabetes alarm on its own (reading CamAPS FX, ringing, the lock-screen value) and draws your glucose large on the always-on display. Moonbase shows and changes everything here, as now. The always-on number needs an accessibility service, which is why it is its own app: it only draws, it can't read the screen.</p>${note}
    <div class="sc-adds"><button class="btn small primary" data-a="glu-install" type="button">Install Moonbase Gluco</button></div>`;
  if (!G.engine) return head + `<div class="sc-perms"><div class="sc-perm"><span>○ This Moonbase Gluco (${esc(G.version)}) only draws the number. Update it so it runs the alarm itself.</span><button class="btn small primary" data-a="glu-install" type="button">Update</button></div></div>${note}`;
  const P = g.perms || {}, rows = [];
  rows.push(G.ready ? ["✓ Moonbase Gluco runs the alarm", '<button class="btn small" data-a="phone-perm" data-perm="gluco" type="button">Open</button>']
    : !g.on ? ["○ The alarm is off (switch above)", ""]
    : ["○ Moonbase Gluco can't read CamAPS FX yet: allow its notification access. Until then Moonbase keeps watching.", '<button class="btn small primary" data-a="glu-ask" data-perm="notifaccess" type="button">Allow</button>']);
  rows.push(P.aod ? ["✓ Always-on display on", ""] : ["○ Always-on display: Accessibility → Downloaded apps → Moonbase Gluco → on", '<button class="btn small" data-a="glu-ask" data-perm="aod" type="button">Turn on</button>']);
  if (G.latest) rows.push([`○ Moonbase Gluco ${esc(G.latest)} is ready (you have ${esc(G.version)})`, '<button class="btn small" data-a="glu-install" type="button">Update</button>']);
  const L = (() => { try { return JSON.parse(A.glucoseLive()); } catch { return {}; } })();
  const sz = (v, l) => `<option value="${v}"${L.aodSize === v ? " selected" : ""}>${l}</option>`;
  const box = (id, on, label) => `<label class="sc-tip" style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="${id}"${on !== false ? " checked" : ""}> ${label}</label>`;
  return head + `<div class="sc-perms">${rows.map(([t, b]) => `<div class="sc-perm"><span>${esc(t)}</span>${b}</div>`).join("")}</div>${note}
    ${P.aod ? `${box("aodOn", L.aod, "Show the number on the always-on display")}
    <label class="sc-tip" style="display:flex;gap:8px;align-items:center">Size <select id="aodSize">${sz("small", "Small")}${sz("medium", "Medium")}${sz("large", "Large")}</select></label>
    <label class="sc-tip" style="display:flex;gap:8px;align-items:center">Higher <input type="range" id="aodY" min="5" max="90" value="${L.aodY ?? 62}" style="flex:1"> Lower</label>
    ${box("aodColour", L.aodColour, "Red when low, orange when high (otherwise white)")}${box("aodArrow", L.aodArrow, "Trend arrow")}${box("aodTime", L.aodTime, "Minutes since the reading")}
    <div class="sc-adds"><button class="btn small" id="aodPrev" type="button">Preview for 6 seconds</button><button class="btn small" data-a="phone-perm" data-perm="gluco" type="button">More options in Moonbase Gluco</button></div>` : ""}`;
}
function wireAod(A) {
  const set = (o) => { try { A.glucoseSet(JSON.stringify(o)); } catch {} };
  const on = $("#aodOn"); if (on) on.onchange = () => set({ aod: on.checked });
  const sz = $("#aodSize"); if (sz) sz.onchange = () => set({ aodSize: sz.value, aodPreview: true });
  const y = $("#aodY"); if (y) y.onchange = () => set({ aodY: +y.value, aodPreview: true });
  for (const k of ["aodColour", "aodArrow", "aodTime"]) { const e = $("#" + k); if (e) e.onchange = () => set({ [k]: e.checked, aodPreview: true }); }
  const pv = $("#aodPrev"); if (pv) pv.onclick = () => { set({ aodPreview: true }); toast("Showing it for 6 seconds"); };
}
let gluTimer = 0;
// "2 h", "1 h 30 min", "45 min", "0 min" = at once
const gluDur = (m) => !m ? "any time (at once)" : m < 60 ? m + " minutes" : m % 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : (m / 60) + (m === 60 ? " hour" : " hours");
// your own levels: they go to the alarm in Moonbase and in Moonbase Gluco (glucoseSet hands them on)
function gluLevels(r, g) {
  const d = g.defaults || { high: 250, hold: 120, under: 70, underMin: 60, urgent: 55, nodata: 120 };
  const n = (id, v, min, max) => `<input type="number" inputmode="numeric" id="${id}" value="${v}" min="${min}" max="${max}" step="1" style="width:5.2em">`;
  // folding groups, open or shut as last left (remembered on this device)
  let open = ["levels"]; try { open = JSON.parse(localStorage.getItem("burrow.gluOpen")) || open; } catch {}
  const grp = (k, title, html) => `<details class="glu-grp" data-k="${k}"${open.includes(k) ? " open" : ""}><summary><b>${title}</b></summary>${html}</details>`;
  return `<div class="glu-levels">
    <style>.glu-grp { border-top: 1px solid var(--line); padding: 6px 0; } .glu-grp > summary { cursor: pointer; padding: 6px 0; list-style-position: inside; } .glu-grp[open] > summary { margin-bottom: 4px; }</style>
    <details class="glu-grp" data-k="levels"${open.includes("levels") ? " open" : ""}><summary><b>Levels</b></summary>
    <p class="sc-tip"><b>Your levels</b> ${g.ownLevels ? "(your own)" : "(the defaults)"} · mg/dL, minutes (0 = at once)</p>
    <p class="sc-tip">Urgent low: under ${n("lvUrgent", r.urgent || 55, 40, 70)} rings at once</p>
    <p class="sc-tip">Low: under ${n("lvUnder", r.under, 50, 120)} for ${n("lvUnderMin", r.underMin, 0, 240)} min</p>
    <p class="sc-tip">High: above ${n("lvHigh", r.high, 140, 400)} for ${n("lvHold", r.hold, 0, 480)} min</p>
    <p class="sc-tip">No sensor reading for ${n("lvNodata", r.nodata || 120, 30, 480)} min</p>
    <div class="sc-adds"><button class="btn small primary" data-a="glu-levels" type="button">Save levels</button>${g.ownLevels ? `<button class="btn small" data-a="glu-levels-reset" type="button">Back to the defaults (${d.urgent} · ${d.under} for ${d.underMin} min · ${d.high} for ${d.hold} min)</button>` : ""}</div>
    </details>
    ${grp("own", "Your own alarms", gluOwn(g))}
    ${grp("sounds", "Sounds and volume", gluSounds(g))}
    ${grp("extra", "Falling quickly and sugar to eat", gluExtra(g))}
  </div>`;
}
// your own alarms (Glucose.kt owns()): a name, under or over a level, for some minutes, with its own sound; the list goes back whole
function gluOwn(g) {
  const l = g.custom || [], sn = g.sounds || { trill: "Rising trill" };
  const rows = l.map((o) => `<p class="sc-tip" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><label class="check" style="margin:0"><input type="checkbox" class="switch" data-own-on="${esc(o.id)}"${o.on !== false ? " checked" : ""}></label>
    <b>${esc(o.name)}</b>${g.customNow === o.id ? ' <span style="color:var(--danger)">ringing</span>' : ""} · ${o.below ? "under" : "over"} ${o.level} mg/dL${o.min ? " for " + gluSpLabel(o.min) : ", at once"} · ${esc(sn[o.sound] || o.sound)}
    <button class="btn small" data-a="glu-own-del" data-id="${esc(o.id)}" type="button">Delete</button></p>`).join("");
  return (rows || `<p class="sc-tip">None yet. They ring like the other alarms, with their own sound.</p>`) + (l.length >= 10 ? "" : `
    <p class="sc-tip" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">New: <input id="ownName" placeholder="Name, e.g. Before bed" maxlength="40" style="width:12em">
      when <select id="ownBelow"><option value="1">under</option><option value="0">over</option></select>
      <input type="number" id="ownLevel" value="100" min="40" max="400" step="5" style="width:5em"> mg/dL for <input type="number" id="ownMin" value="0" min="0" max="240" step="5" style="width:4.5em"> min
      <select id="ownSound">${Object.entries(sn).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join("")}</select>
      <button class="btn small primary" data-a="glu-own-add" type="button">Add</button></p>`);
}
// the alarm sounds and how loud: one for the high alarm (and no sensor), one for the low ones; changed at once, Listen plays it on
// the phone at that volume
const gluSpLabel = (m) => (m >= 60 ? Math.floor(m / 60) + " h" + (m % 60 ? " " + (m % 60) + " min" : "") : m + " min");
// falling quickly (a blue screen or a notification, not an alarm) and the sugar to eat when under the wanted level
function gluExtra(g) {
  const sp = (g.sportUntil || 0) > Date.now(), n = (id, v, min, max, step = 1) => `<input type="number" id="${id}" value="${v}" min="${min}" max="${max}" step="${step}" style="width:5em">`;
  return `<p class="sc-tip" style="margin-top:10px"><b>Falling quickly</b></p>
    <p class="sc-tip" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><label class="check" style="margin:0"><input type="checkbox" class="switch" id="gluFallOn"${g.fallOn !== false ? " checked" : ""}></label> Tell me when it falls by
      <select id="gluFallRate"><option value="2"${(g.fallRate || 2) === 2 ? " selected" : ""}>2 mg/dL</option><option value="3"${g.fallRate === 3 ? " selected" : ""}>3 mg/dL</option></select> a minute or more
      <button class="btn small" data-a="glu-fall-try" type="button">Try it</button></p>
    <p class="sc-tip">A blue screen when the phone's screen is off, a notification when it's on. No sound, at most every 30 minutes.</p>
    <p class="sc-tip" style="margin-top:10px"><b>Sugar to eat</b>${g.eatG != null ? ` · now: eat about <b>${g.eatG} g</b>` : ""}</p>
    <p class="sc-tip">Wanted level ${n("gluEatTarget", g.eatTarget || 100, 70, 200, 5)} mg/dL · 1 g of sugar raises me by ${n("gluEatPerG", g.eatPerG || 3, 0.5, 20, 0.5)} mg/dL · extra while doing sports ${n("gluEatSport", g.eatSport ?? 50, 0, 300, 10)} %</p>
    <p class="sc-tip" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><label class="check" style="margin:0"><input type="checkbox" class="switch" id="gluEatRound"${g.eatRound !== false ? " checked" : ""}></label> Round up to whole grams ·
      ${sp ? `Doing sports until ${new Date(g.sportUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} <button class="btn small" data-a="glu-sport" data-min="0" type="button">Stop</button>` : ""}</p>
    <p class="sc-tip" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">Doing sports for <input type="range" id="gluSportLen" min="15" max="600" step="15" value="${g.sportLen || 60}" style="flex:1;max-width:240px;accent-color:var(--accent)"><b id="gluSportLenT" style="min-width:5.5em">${gluSpLabel(g.sportLen || 60)}</b>
      <button class="btn small" data-a="glu-sport" type="button">${sp ? "Change" : "Start"}</button></p>
    <p class="sc-tip"><small>A rule of thumb with your own numbers, not medical advice. It shows on the low alarm and the falling screen.</small></p>`;
}
function gluSounds(g) {
  const list = g.sounds || { trill: "Rising trill", beeps: "Beeps", siren: "Siren", chime: "Chime", phone: "The phone's alarm tone" };
  const pick = (id, cur, vid, vol, low, label) => `<p class="sc-tip" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${label} <select id="${id}">${Object.entries(list).map(([k, n]) => `<option value="${k}"${k === cur ? " selected" : ""}>${esc(n)}</option>`).join("")}</select><button class="btn small" data-a="glu-sound-try" data-for="${id}" data-low="${low ? 1 : ""}" type="button">Listen</button></p>
    <p class="sc-tip" style="display:flex;gap:8px;align-items:center">Volume <input type="range" id="${vid}" min="10" max="100" step="5" value="${vol}" style="flex:1;max-width:240px;accent-color:var(--accent)"><b id="${vid}T" style="min-width:3.2em">${vol} %</b></p>`;
  return `<p class="sc-tip" style="margin-top:10px"><b>Sounds</b> <small>(volume: share of the phone's alarm volume)</small></p>${pick("lvSoundHigh", g.soundHigh || "trill", "lvVolHigh", g.volHigh || 100, false, "High and no sensor:")}${pick("lvSoundLow", g.soundLow || "trill", "lvVolLow", g.volLow || 100, true, "Low and urgent low:")}`;
}
let gluLast = null;       // the newest glucose state painted (the own alarms list goes back whole)
function paintGlucose() {
  const A = window.AlbatrossAndroid, box = $("#scGlu"); if (!A || !A.glucose || !box) return;
  let g = {}, st = {}; try { g = JSON.parse(A.glucose()); st = JSON.parse(A.permissions()); } catch {}
  gluLast = g;
  const viaG = g.via === "gluco"; if (viaG && g.perms) st = { ...st, ...g.perms };     // Moonbase Gluco runs it: its permissions
  const r = { under: 70, underMin: 60, ...(g.rules || { high: 250, hold: 120, drop: 27, dropMin: 30, quiet: 60, low: 180 }) };
  const t = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const mins = (ms) => Math.round((g.now - ms) / 60000);
  const now = !g.on ? "Off." : g.alarming ? `🔴 Ringing (${g.kind === "nodata" ? "no sensor reading" : g.urgentNow ? "urgent low" : g.kind === "low" ? "low" : "high"}): ${g.last} mg/dL.` : g.last == null ? (g.listening ? "Waiting for the first reading from CamAPS FX…" : "Allow notification access below, so it can read CamAPS FX.")
    : `Last reading ${g.last} mg/dL at ${t(g.lastAt)} (${mins(g.lastAt)} min ago).` + (g.highSince ? ` Above ${r.high} since ${t(g.highSince)}.` : "") + (g.lowSince ? ` Under ${r.under} since ${t(g.lowSince)}.` : "") + (g.lowQuietUntil > g.now ? ` Low alarm quiet until ${t(g.lowQuietUntil)}.` : "") + (g.quietUntil > g.now ? ` Quiet until ${t(g.quietUntil)}.` : "");
  const gluRulesOpen = !!(document.getElementById("gluRules") || {}).open;   // stays open when it repaints
  box.innerHTML = `<h4 class="sc-glu-h">Diabetes alarm <small>CamAPS FX</small></h4>
    <label class="sc-tip" style="display:flex;gap:8px;align-items:center;cursor:pointer;font-weight:600"><input type="checkbox" id="gluOn"${g.on ? " checked" : ""}> Ring when glucose stays high or low</label>
    <p class="sc-tip">${esc(now)}</p>
    ${gluPreview(g, r)}
    ${gluSeen(g)}
    ${g.alarming ? '<div class="sc-adds"><button class="btn small primary" data-a="glu-stop" type="button">Stop alarm</button></div>' : ""}
    <details class="sc-glu-rules" id="gluRules"${gluRulesOpen ? " open" : ""}><summary>When it rings</summary>
      ${gluLevels(r, g)}
      <p class="sc-tip"><b>Urgent low:</b> under <b>${r.urgent || 55} mg/dL</b> it rings <b>at once</b>, blinking red. After Stop it is quiet for ${r.urgentQuiet || 15} minutes, then rings again if it is still under ${r.urgent || 55}.</p>
      <p class="sc-tip"><b>Low:</b> when glucose has been <b>under ${r.under} mg/dL for ${gluDur(r.underMin)}</b>, the same sound and vibrations every 5 minutes, and the full-screen page <b>blinks red</b>, over the lock screen too. Back at ${r.under} or above, it stops by itself. After Stop it is quiet for ${r.quiet} minutes, then rings again if it is still under ${r.under}.</p>
      <p class="sc-tip"><b>High:</b></p>
      <p class="sc-tip">When glucose has been <b>above ${r.high} mg/dL for ${gluDur(r.hold)}</b> and hasn't come down by <b>${r.drop} mg/dL in the last ${r.dropMin} minutes</b>: five rising notes twice, then three vibrations, every 5 minutes, until you press <b>Stop alarm</b> (on the lock screen, in the notification, or here when the app opens). It rings on the alarm sound, so silent mode doesn't stop it.</p>
      <p class="sc-tip">After Stop it is quiet for <b>${r.quiet} minutes</b>. If glucose is still above ${r.high} then (and not coming down), it rings again. Once it has been <b>under ${r.low}</b>, a new high has to last ${gluDur(r.hold)} again. Back under ${r.high} while it rings, it stops by itself. No reading for 20 minutes gives a silent warning.</p>
      <p class="sc-tip"><b>No sensor:</b> no reading from CamAPS FX for <b>${gluDur(r.nodata || 120)}</b> rings the same way. A new reading stops it by itself; after Stop it rings again an hour later if still nothing comes.</p>
      <p class="sc-tip">It reads the number in CamAPS FX's notification (keep that notification on), only from CamAPS: other apps' notifications are ignored, and nothing leaves the phone. <b>A backup only, not a medical device</b>: keep CamAPS FX's own high alert on.</p>

    </details>
    ${viaG ? '<p class="sc-tip">These are Moonbase Gluco’ permissions: it runs the alarm.</p>' : ""}<div class="sc-perms">${GLU_PERMS.map(([k, l]) => `<div class="sc-perm"><span>${st[k] ? "✓" : "○"} ${esc(l)}</span>${st[k] ? "" : `<button class="btn small" data-a="${viaG ? "glu-ask" : "phone-perm"}" data-perm="${k}" type="button">Allow</button>`}</div>`).join("")}</div>
    ${st.notifaccess || viaG ? "" : '<p class="sc-tip">If Android says <b>Restricted setting</b>: open <button class="linkish" data-a="phone-perm" data-perm="appinfo" type="button">Moonbase’ app info</button>, tap ⋮ (top right) → <b>Allow restricted settings</b>, then allow notification access again. (Apps installed from a download are held back once; updates from inside the app aren’t.)</p>'}
    <label class="sc-tip" style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="gluDnd"${g.dnd !== false ? " checked" : ""}> Ring through Do not disturb (turns it off for the few seconds it rings)</label>
    <label class="sc-tip" style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="gluLive"${g.live !== false ? " checked" : ""}> Show glucose on the lock screen and always-on display (a silent notification with the number and trend)</label>
    ${gluLiveLine(A, g)}
    ${gluAod(A, g)}
    <div class="sc-adds"><button class="btn small" data-a="glu-test" type="button">Test the alarm</button><button class="btn small" data-a="glu-testlow" type="button">Test the low alarm</button></div>`;
  clearTimeout(gluTimer); gluTimer = setTimeout(function again() { const ae = document.activeElement; if (ae && ae.closest && ae.closest(".glu-levels")) { gluTimer = setTimeout(again, 10000); return; } if (!document.hidden && $("#scGlu")) paintGlucose(); }, 30000);   // stays current while open
  const on = $("#gluOn"); on.onchange = () => { try { A.glucoseSet(JSON.stringify({ on: on.checked })); } catch {} toast(on.checked ? "Diabetes alarm on" : "Diabetes alarm off"); paintGlucose(); };
  document.querySelectorAll(".glu-grp").forEach((d) => (d.ontoggle = () => {
    let open = []; try { open = JSON.parse(localStorage.getItem("burrow.gluOpen")) || ["levels"]; } catch {}
    open = open.filter((k) => k !== d.dataset.k); if (d.open) open.push(d.dataset.k);
    localStorage.setItem("burrow.gluOpen", JSON.stringify(open));
  }));
  document.querySelectorAll("[data-own-on]").forEach((e) => (e.onchange = () => {
    const l = ((gluLast && gluLast.custom) || []).map((o) => (o.id === e.dataset.ownOn ? { ...o, on: e.checked } : o));
    try { A.glucoseSet(JSON.stringify({ custom: l })); } catch {}
  }));
  { const sl = $("#gluSportLen"); if (sl) sl.oninput = () => { $("#gluSportLenT").textContent = gluSpLabel(+sl.value); }; }
  for (const [id, key, bool] of [["gluFallOn", "fallOn", 1], ["gluEatRound", "eatRound", 1], ["gluFallRate", "fallRate"], ["gluEatTarget", "eatTarget"], ["gluEatPerG", "eatPerG"], ["gluEatSport", "eatSport"]]) {
    const el = $("#" + id); if (!el) continue;
    el.onchange = () => { if (!bool && el.value === "") return; try { A.glucoseSet(JSON.stringify({ [key]: bool ? el.checked : +el.value })); } catch {} toast("Saved"); };
  }
  for (const [id, key] of [["lvVolHigh", "volHigh"], ["lvVolLow", "volLow"]]) { const el = $("#" + id); if (!el) continue; el.oninput = () => { const t = $("#" + id + "T"); if (t) t.textContent = el.value + " %"; }; el.onchange = () => { try { A.glucoseSet(JSON.stringify({ [key]: +el.value })); } catch {} toast("Alarm volume " + el.value + " %"); }; }
  for (const [id, key] of [["lvSoundHigh", "soundHigh"], ["lvSoundLow", "soundLow"]]) { const el = $("#" + id); if (el) el.onchange = () => { try { A.glucoseSet(JSON.stringify({ [key]: el.value })); } catch {} toast("Alarm sound changed"); }; }
  const dnd = $("#gluDnd"); dnd.onchange = () => { try { A.glucoseSet(JSON.stringify({ dnd: dnd.checked })); } catch {} };
  wireAod(A);
  const live = $("#gluLive"); live.onchange = () => { try { A.glucoseSet(JSON.stringify({ live: live.checked })); } catch {} setTimeout(paintGlucose, 300); };
}
// the app updates itself (android/.../Updater.kt): which version this is, whether a newer one is out, and a button to get it
function paintUpdate() {
  const A = window.AlbatrossAndroid, box = $("#scUpd"); if (!A || !A.update || !box) return;
  let u = {}; try { u = JSON.parse(A.update()); } catch {}
  const says = { checking: "looking for updates…", latest: "up to date", available: `version ${u.latest} is ready${u.important ? " (safety update)" : ""}`, downloading: u.progress >= 0 ? `downloading the update… ${u.progress}%` : "downloading the update…", installing: "installing: confirm it in Android's window", error: "couldn't update" }[u.state] || "";
  box.innerHTML = `<span>App ${esc(u.current || "")}${says ? " · " + esc(says) : ""}${u.note ? `<br><small>${esc(u.note)}</small>` : ""}</span>` +
    (u.state === "available" || (u.state === "error" && u.latest && u.latest !== u.current) ? '<button class="btn small primary" data-a="phone-install" type="button">Update</button>' : u.state === "checking" || u.state === "downloading" || u.state === "installing" ? "" : '<button class="btn small" data-a="phone-check" type="button">Look for updates</button>');
  const auto = $("#scUpdAuto"); if (auto) { auto.checked = u.auto !== false; auto.onchange = () => { try { A.autoUpdate(auto.checked); } catch {} }; }
  if (/checking|downloading|installing/.test(u.state)) setTimeout(paintUpdate, 1200);
}
// every Moonbase app on this phone, and one button for all of them (AllApps.kt)
let appsT = 0;
function paintApps() {
  const A = window.AlbatrossAndroid, box = $("#scApps"); clearTimeout(appsT); if (!A || !A.apps || !box) return;
  let j; try { j = JSON.parse(A.apps()); } catch { return; }
  const n = j.apps.filter((x) => x.update).length;
  const says = (x) => x.state === "downloading" ? (x.progress >= 0 ? "Downloading · " + x.progress + " %" : "Downloading…") : x.state === "installing" ? (x.note || "Installing…") : x.state === "waiting" ? "Waiting" : x.state === "error" ? x.note : x.update ? "New version · " + x.latest : x.latest ? "Up to date" : "";
  box.innerHTML = j.apps.map((x) => `<div class="sc-perm"><span>${esc(x.name)} ${esc(x.current)}</span><small>${esc(says(x))}</small></div>`).join("") +
    (j.error ? `<p class="sc-tip" role="status">${esc(j.error)}</p>` : "") +
    `<div class="sc-adds">${n ? `<button class="btn small primary" data-a="phone-apps" type="button"${j.busy ? " disabled" : ""}>Update all</button>` : `<button class="btn small" data-a="phone-appscheck" type="button"${j.busy ? " disabled" : ""}>Look for updates</button>`}</div>` +
    (n ? '<p class="sc-tip">Android may ask you to confirm each app, and Google may want to scan it first. Moonbase comes last and closes for a moment.</p>' : "");
  if (j.busy) appsT = setTimeout(paintApps, 800);
}
function androidSync() {
  const A = window.AlbatrossAndroid; if (!A || !SC.data) return;
  const d = SC.data, rules = [];
  for (const it of d.items) {
    if (!it.on) continue;
    const steps = it.steps.filter((s) => PHONE.has(s.kind)).map((s) => ({ k: s.kind, a: s.arg || "" }));
    for (const w of it.when) if (w.t === "place" || w.t === "kind") rules.push({ id: it.id, name: it.name, t: w.t, place: w.place || "", kind: w.kind || "", on: w.on, steps });
  }
  const payload = { hook: d.hook || "", places: d.places.map(({ id, name, lat, lon, r, shape }) => ({ id, name, lat, lon, r, shape: shape || null })), kinds: [...new Set(rules.filter((r) => r.t === "kind").map((r) => r.kind))], rules, lists: allLists() };
  try { A.setRules(JSON.stringify(payload)); } catch {}
}
// back from Android's settings (a permission was allowed): show it right away
document.addEventListener("visibilitychange", () => { if (!document.hidden && window.AlbatrossAndroid && document.getElementById("scPerms")) paintPhone(); });
window.androidSync = () => { if (!window.AlbatrossAndroid) return; if (SC.data) androidSync(); else fetchAll().then((x) => { SC.data = x; androidSync(); }).catch(() => {}); };
setTimeout(() => window.androidSync(), 6000);
setInterval(() => window.androidSync(), 15 * 60e3);
function placeSec(d) {
  const radius = (p) => [100, 150, 300, 500, 1000, 2000].map((r) => `<option value="${r}" ${r === p.r ? "selected" : ""}>${r < 1000 ? r + " m" : r / 1000 + " km"}</option>`).join("");
  return `<details class="sc-sec" data-sec="places"><summary>Places <small>${d.places.length ? esc(d.places.map((p) => p.name).join(", ")) : "none yet"}</small></summary><div class="sc-secb">
    <p class="sc-tip">A place is a circle around a spot, or an area of any shape you draw on the map. A shortcut can run when one of your devices arrives there or leaves.</p>
    ${d.places.map((p) => `<div class="sc-place" data-pid="${esc(p.id)}"><input class="hub-in" data-p="name" value="${esc(p.name)}" maxlength="40" aria-label="Name">${p.shape ? `<small>Area · ${p.shape.length} corners</small>` : `<select class="hub-in" data-p="r" aria-label="Size">${radius(p)}</select><small>${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}</small>`}<span class="sc-sp"></span><button class="btn small" data-copy="${esc(p.arrive)}" type="button">Arrive link</button><button class="btn small" data-copy="${esc(p.leave)}" type="button">Leave link</button><button class="sc-x" data-a="place-del" type="button" aria-label="Remove">×</button></div>`).join("")}
    <div class="sc-map-bar"><input class="hub-in" id="scAddr" placeholder="Find an address or a town" autocomplete="off"><button class="btn small" data-a="addr" type="button">Find</button></div>
    <div class="sc-map" id="scMap"><div class="sc-tip" style="padding:12px">Loading the map…</div></div>
    <p class="sc-tip">Each place is its circle. Drag a pin to move a place; click the map (or find an address) to set the red pin for a new one.${d.sun ? ` Today at ${esc(d.sun.place)}: sunrise ${esc(d.sun.sunrise)}, sunset ${esc(d.sun.sunset)}.` : ""}</p>
    <div class="sc-adds"><input class="hub-in" id="scNewPlace" placeholder="${d.places.length ? "Name, e.g. Work" : "Name, e.g. Home"}" maxlength="40" autocomplete="off"><button class="btn small" data-a="place-pin" type="button" id="scPinAdd" disabled>+ Add at the red pin</button><button class="btn small" data-a="place-here" type="button">+ Add where I am now</button><button class="btn small" data-a="draw" type="button" id="scDraw">${SC.drawing ? "Cancel drawing" : "+ Draw an area"}</button><button class="btn small primary" data-a="draw-done" type="button" id="scDrawDone" ${SC.drawing && SC.drawing.length >= 3 ? "" : "hidden"}>Save the area</button></div>
    <p class="sc-tip" id="scDrawTip" ${SC.drawing ? "" : "hidden"}>Click the map at each corner of the area (at least 3), then <b>Save the area</b>. Its name comes from the box on the left.</p>
    <h4>How the PC knows where you are</h4>
    <label class="sc-check"><input type="checkbox" class="switch" data-a="where" ${whereOn() ? "checked" : ""}> Report where this device is while Moonbase is open on it</label>
    <p class="sc-tip" id="scWhere"></p>
    <p class="sc-tip">For the background (Moonbase closed), let the phone open a place's link by itself. <b>iPhone:</b> the Shortcuts app → Automation → New Automation → Arrive (or Leave) → pick the place → Run Immediately → action “Get Contents of URL” → paste the Arrive (or Leave) link. <b>Android:</b> an automation app such as MacroDroid or Tasker: a location trigger with an HTTP request (GET) to the link.</p>
  </div></details>`;
}

// the Alexa skill's interaction model: one intent with everything after "start" as the shortcut's name
function model(en) {
  return JSON.stringify({ interactionModel: { languageModel: { invocationName: en ? "albatross home" : "albatros zuhause", intents: [
    { name: "RunShortcutIntent", slots: [{ name: "shortcut", type: "AMAZON.SearchQuery" }],
      samples: en ? ["start {shortcut}", "run {shortcut}", "do {shortcut}", "activate {shortcut}", "start the shortcut {shortcut}", "run my shortcut {shortcut}"]
        : ["starte {shortcut}", "starte den kurzbefehl {shortcut}", "führe {shortcut} aus", "mach {shortcut}", "aktiviere {shortcut}", "{shortcut} starten"] },
    { name: "AMAZON.HelpIntent", samples: [] }, { name: "AMAZON.StopIntent", samples: [] }, { name: "AMAZON.CancelIntent", samples: [] },
    { name: "AMAZON.NavigateHomeIntent", samples: [] }, { name: "AMAZON.FallbackIntent", samples: [] },
  ], types: [] } } }, null, 2);
}
// Moonbase Gluco on the phone sends each glucose reading to this PC (the Windows app shows a dot when it is too low or high):
// it scans this code once. The code holds this PC's secret link, so it only shows after a tap.
function glucoSec(d) {
  if (!d.hook) return "";
  const g = d.glucose, ago = g ? Math.round((Date.now() - g.got) / 60000) : 0;
  return `<details class="sc-sec" data-sec="gluco"><summary>Moonbase Gluco <small>${g ? `last reading ${g.v} · ${ago < 1 ? "just now" : ago + " min ago"}` : "not connected yet"}</small></summary><div class="sc-secb">
    <p class="sc-tip">Moonbase Gluco on your phone sends each glucose reading to this PC, and the Windows app shows a small red dot in the corner when it is too low or too high. In Moonbase Gluco: <b>Connection → Your PC → Connect</b>, then scan this code.</p>
    <div class="sc-adds"><button class="btn small primary" data-a="gluco-qr" type="button">Show the code</button><button class="btn small" data-a="gluco-test" type="button">Test on this PC</button></div>
    <div id="glucoQr" class="gluco-qr" hidden></div>
    <p class="sc-tip">The code holds this PC's secret link: only show it to your own phone. Making new links (at the bottom of this page) disconnects it.</p>
  </div></details>`;
}
function alexaSec(d) {
  const en = (SC.lang || (/^de/i.test(navigator.language || "") ? "de" : "en")) === "en";
  const ex = (d.items.find((x) => x.alexa && x.on) || {}).name || (en ? "Good morning" : "Guten Morgen");
  return `<details class="sc-sec" data-sec="alexa"><summary>Alexa <small>${d.alexa.linked ? "your skill is linked" : "not set up yet"}</small></summary><div class="sc-secb">
    <p class="sc-tip">Your own Alexa skill, only for your Amazon account (free, nothing gets published). Then ${en ? `“Alexa, ask Moonbase Home to start ${esc(ex)}”` : `„Alexa, sag Albatros Zuhause, starte ${esc(ex)}“`} runs that shortcut, and Alexa routines can start shortcuts too. Shortcuts with “Alexa can start it” are the ones it knows.</p>
    <div class="seg sc-lang" role="group" aria-label="Your Echo's language"><button type="button" data-lang="en" class="${en ? "on" : ""}">English Echo</button><button type="button" data-lang="de" class="${en ? "" : "on"}">German Echo</button></div>
    <ol class="sc-ol">
      <li>Open the <a href="https://developer.amazon.com/alexa/console/ask" target="_blank" rel="noopener">Alexa Developer Console</a> with the Amazon account your Echo uses, and press <b>Create Skill</b>: name <b>Moonbase</b>, language <b>${en ? "English (the one your Echo uses)" : "German"}</b>, experience <b>Other → Custom</b>, hosting <b>Provision your own</b>, then <b>Start from Scratch</b>.</li>
      <li>On the left, <b>Interaction Model → JSON Editor</b>: replace everything with this, then <b>Save</b>. <button class="btn small" data-copy-model="${en ? "en" : "de"}" type="button">Copy</button><details><summary>Show it</summary><pre>${esc(model(en))}</pre></details></li>
      <li>On the left, <b>Endpoint → HTTPS</b>. Paste this into <b>Default Region</b> <button class="btn small" data-copy="${esc(d.alexa.endpoint)}" type="button">Copy endpoint</button> and pick <b>“My development endpoint has a certificate from a trusted certificate authority”</b>. <b>Save</b>, then <b>Build skill</b> at the top.</li>
      <li>In the <b>Test</b> tab, set “Skill testing is enabled in” to <b>Development</b>.</li>
      <li>Say ${en ? `<b>“Alexa, ask Moonbase Home to start ${esc(ex)}”</b>, or “Alexa, open Moonbase Home” and then the name` : `<b>„Alexa, sag Albatros Zuhause, starte ${esc(ex)}“</b>, oder „Alexa, öffne Albatros Zuhause“ und dann den Namen`}. In an Alexa routine, add the action <b>Customised</b> and type that sentence.</li>
    </ol>
    <p class="sc-tip">The first request links the skill to this PC; any other skill is refused after that. The endpoint has your secret key in it, so keep it to yourself.${d.alexa.linked ? ' <button class="btn small" data-a="alexa-unlink" type="button">Unlink the skill</button> (before setting up a new one)' : ""}</p>
    <p class="sc-tip">The other way round, so Alexa says something or runs an Alexa routine: a <b>Call a link</b> step with a link from <a href="https://voicemonkey.io" target="_blank" rel="noopener">Voice Monkey</a>.</p>
  </div></details>`;
}
const linkSec = () => `<details class="sc-sec" data-sec="links"><summary>Links</summary><div class="sc-secb">
  <p class="sc-tip">Each shortcut has its own link (<b>Copy link</b> when you edit it), and each place has one for arriving and one for leaving. Opening a link runs it, from anything that can open a web address: a phone automation, a Stream Deck, IFTTT. Links reach your PC through the Moonbase server with a secret key in them, so treat them like a password.</p>
  <div class="sc-adds"><button class="btn small" data-a="newkey" type="button">Make new links</button><small class="sc-tip">All old links stop working, the Alexa endpoint too.</small></div>
</div></details>`;

// ---------- clicks on the page ----------
document.addEventListener("click", async (e) => {
  const pg = page(); if (!pg || !pg.contains(e.target) || !SC.data) return;
  const b = e.target.closest("button, input[type=checkbox]"); if (!b) return;
  const cardEl = b.closest(".sc-card"), it = cardEl && SC.data.items.find((x) => x.id === cardEl.dataset.id);
  const a = b.dataset.a;
  try {
    if (b.dataset.copy) return copy(b.dataset.copy);
    if (b.dataset.copyModel) return copy(model(b.dataset.copyModel === "en"));
    if (b.dataset.lang) { SC.lang = b.dataset.lang; return render(); }
    if (a === "new") return editor(null);
    if (a === "edit" && it) return editor(it);
    if (a === "toggle" && it) { SC.data = await call({ action: "toggle", id: it.id, on: b.checked }); return render(); }
    if (a === "run" && it) {
      b.disabled = true; b.textContent = "Running…";
      try { SC.data = await call({ action: "run", id: it.id }); toast(`“${it.name}” done`); } catch (err) { toast(`“${it.name}” stopped: ${err.message}`); SC.data = await fetchAll().catch(() => SC.data); }
      return render();
    }
    if (a === "extra-add") { pg.querySelector(".sc-extra").insertAdjacentHTML("beforeend", extraRow({})); return; }
    if (a === "extra-del") { b.closest(".sc-x-row").remove(); return; }
    if (a === "hol-save") return saveHolidays();
    if (a === "place-del") { const pid = b.closest(".sc-place").dataset.pid; return savePlaces(SC.data.places.filter((p) => p.id !== pid)); }
    if (a === "place-here") return addPlaceHere(b);
    if (a === "place-pin" && SC.pin) { const name = ($("#scNewPlace").value || "").trim() || (SC.data.places.length ? "Place " + (SC.data.places.length + 1) : "Home"); const pin = SC.pin; SC.pin = null; return savePlaces([...SC.data.places, { name, lat: pin.lat, lon: pin.lng, r: 150 }]).then(() => toast(name + " added")); }
    if (a === "addr") return findAddress();
    if (a === "draw") { SC.drawing = SC.drawing ? null : []; drawPreview(); return paintDraw(); }
    if (a === "draw-done" && SC.drawing && SC.drawing.length >= 3) {
      const name = ($("#scNewPlace").value || "").trim() || "Area " + (SC.data.places.length + 1), shape = SC.drawing.map((ll) => [ll.lat, ll.lng]);
      SC.drawing = null; if (SC.drawM) { SC.drawM.remove(); SC.drawM = null; }
      return savePlaces([...SC.data.places, { name, shape }]).then(() => toast(name + " added"));
    }
    if (a === "where") { try { localStorage.setItem("burrow.scWhere", b.checked ? "1" : "0"); } catch {} if (b.checked) { lastSent = null; whereStart(true); } else { whereStop(); whereText = ""; } return paintWhere(); }
    if (a === "gluco-test") { try { await call({ action: "gluco-test" }); toast("Watch the bottom-right corner of the PC: a test dot shows within a few seconds"); } catch { toast("Update Moonbase on your PC first"); } return; }
    if (a === "gluco-qr") { const q = document.getElementById("glucoQr"); if (q && window.connectIn) { q.hidden = !q.hidden; if (q.hidden) q.replaceChildren(); else window.connectIn(q, "gluco", "albatross-gluco:" + SC.data.hook); } return; }
    if (a === "alexa-unlink") { SC.data = await call({ action: "alexa-unlink" }); toast("Unlinked: the next skill that asks is linked instead"); return render(); }
    if (a === "newkey") {
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Click again: old links stop"; setTimeout(() => { b.dataset.armed = ""; b.textContent = "Make new links"; }, 4000); return; }
      SC.data = await call({ action: "newkey" }); toast("New links made. Put them where the old ones were (Alexa: the endpoint)."); return render();
    }
  } catch (err) { toast(err.message); }
});
document.addEventListener("change", async (e) => {
  const pg = page(); if (!pg || !pg.contains(e.target) || !SC.data) return;
  if (e.target.dataset.h === "country") { await saveHolidays(); return; }
  const row = e.target.closest(".sc-place");
  if (row && e.target.dataset.p) {
    const list = SC.data.places.map((p) => (p.id !== row.dataset.pid ? p : { ...p, name: row.querySelector('[data-p="name"]').value.trim() || p.name, r: Number(row.querySelector('[data-p="r"]').value) }));
    await savePlaces(list);
  }
});
async function saveHolidays() {
  const pg = page(), extra = [...pg.querySelectorAll(".sc-x-row")].map((r) => ({ from: r.querySelector('[data-e="from"]').value, to: r.querySelector('[data-e="to"]').value, name: r.querySelector('[data-e="name"]').value.trim() })).filter((x) => x.from);
  const country = pg.querySelector('[data-h="country"]').value, regionEl = pg.querySelector('[data-h="region"]');
  const region = country === SC.data.holidays.country && regionEl ? regionEl.value.trim() : "";
  try { SC.data = await call({ action: "holidays", holidays: { country, region, extra } }); toast("Holidays saved on your PC"); render(); } catch (err) { toast(err.message); }
}
async function savePlaces(list) {
  try { SC.data = await call({ action: "places", places: list.map(({ id, name, lat, lon, r, shape }) => ({ id, name, lat, lon, r, shape })) }); render(); } catch (err) { toast(err.message); }
}
// ---------- the map (Leaflet with OpenStreetMap's map tiles; loaded the first time Places opens) ----------
const LEAF = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
let leafP = null;
const leaflet = () => leafP || (leafP = new Promise((ok, no) => {
  const css = document.createElement("link"); css.rel = "stylesheet"; css.href = LEAF + "leaflet.min.css"; document.head.appendChild(css);
  const js = document.createElement("script"); js.src = LEAF + "leaflet.min.js"; js.onload = () => { window.L.Icon.Default.imagePath = LEAF + "images/"; ok(window.L); }; js.onerror = () => { leafP = null; no(new Error("The map couldn't load (no internet?)")); }; document.head.appendChild(js);
}));
async function mapUp() {
  const el = $("#scMap"); if (!el || el.dataset.up) return; el.dataset.up = "1";
  let L; try { L = await leaflet(); } catch (e) { el.innerHTML = `<div class="sc-tip" style="padding:12px">${esc(e.message)}</div>`; return; }
  if (!el.isConnected) return;
  el.innerHTML = "";
  const map = SC.map = L.map(el, { zoomControl: true, attributionControl: true });
  map.setView([51.1, 10.4], 6);                    // a view first: circles and labels need one
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
  const all = [];
  for (const p of SC.data.places) {
    if (p.shape) {       // an area: its outline, with its name in the middle (move it by drawing it again)
      const g = L.polygon(p.shape, { color: "#0A84FF", weight: 2, fillOpacity: 0.15 }).addTo(map).bindTooltip(p.name, { permanent: true, direction: "center" });
      all.push(g); continue;
    }
    const c = L.circle([p.lat, p.lon], { radius: p.r, color: "#0A84FF", weight: 2, fillOpacity: 0.15 }).addTo(map);
    const m = L.marker([p.lat, p.lon], { draggable: true, title: p.name }).addTo(map).bindTooltip(p.name, { permanent: true, direction: "top", offset: [0, -34] });
    m.on("drag", (e) => c.setLatLng(e.target.getLatLng()));
    m.on("dragend", (e) => { const ll = e.target.getLatLng(); savePlaces(SC.data.places.map((q) => (q.id === p.id ? { ...q, lat: ll.lat, lon: ll.lng } : q))).then(() => toast(p.name + " moved")); });
    all.push(c);
  }
  if (all.length) map.fitBounds(L.featureGroup(all).getBounds().pad(0.6), { maxZoom: 16 });
  const red = L.divIcon({ className: "sc-pin", html: "<i></i>", iconSize: [18, 18], iconAnchor: [9, 9] });
  map.on("click", (e) => { if (SC.drawing) { SC.drawing.push(e.latlng); drawPreview(); paintDraw(); } else setPin(e.latlng, red); });
  SC.redIcon = red;
  setTimeout(() => map.invalidateSize(), 50);
}
// the area being drawn: its corners so far
function drawPreview() {
  const L = window.L; if (!SC.map || !L) return;
  if (SC.drawM) { SC.drawM.remove(); SC.drawM = null; }
  if (SC.drawing && SC.drawing.length) SC.drawM = (SC.drawing.length >= 3 ? L.polygon(SC.drawing, { color: "#FF453A", weight: 2, dashArray: "6 4", fillOpacity: 0.12 }) : L.polyline(SC.drawing, { color: "#FF453A", weight: 2, dashArray: "6 4" })).addTo(SC.map);
}
function paintDraw() {
  const b = $("#scDraw"), ok = $("#scDrawDone"), tip = $("#scDrawTip");
  if (b) b.textContent = SC.drawing ? "Cancel drawing" : "+ Draw an area";
  if (ok) ok.hidden = !(SC.drawing && SC.drawing.length >= 3);
  if (tip) tip.hidden = !SC.drawing;
}
function setPin(ll, icon) {
  const L = window.L; if (!SC.map || !L) return;
  if (SC.pinM) SC.pinM.remove();
  SC.pin = ll; SC.pinM = L.marker(ll, { icon: icon || SC.redIcon }).addTo(SC.map);
  const b = $("#scPinAdd"); if (b) b.disabled = false;
}
// an address or a town, found with OpenStreetMap's own search (Nominatim): only what you type is sent
async function findAddress() {
  const q = ($("#scAddr").value || "").trim(); if (!q) return;
  try {
    const r = await (await fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" + encodeURIComponent(q), { headers: { "Accept-Language": navigator.language || "en" } })).json();
    if (!r.length) return toast("Nothing found for “" + q + "”");
    await mapUp(); const ll = { lat: Number(r[0].lat), lng: Number(r[0].lon) };
    SC.map.setView([ll.lat, ll.lng], 17); setPin(ll);
    if (!$("#scNewPlace").value) $("#scNewPlace").value = String(r[0].display_name || q).split(",")[0].slice(0, 40);
  } catch (e) { toast("The search didn't answer: " + e.message); }
}
function addPlaceHere(b) {
  if (!navigator.geolocation) return toast("This browser can't tell where it is");
  const name = ($("#scNewPlace").value || "").trim() || (SC.data.places.length ? "Place " + (SC.data.places.length + 1) : "Home");
  b.disabled = true; b.textContent = "Finding where you are…";
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const { latitude: lat, longitude: lon, accuracy } = pos.coords;
    await savePlaces([...SC.data.places, { name, lat, lon, r: accuracy > 120 ? Math.min(1000, Math.ceil(accuracy / 50) * 50) : 150 }]);
    toast(`${name} added${accuracy > 120 ? ` (this device only knew it to about ${Math.round(accuracy)} m, so the circle is bigger)` : ""}`);
  }, (err) => { b.disabled = false; b.textContent = "+ Add where I am now"; toast("Couldn't get the location: " + err.message); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
}

// ---------- the editor ----------
function editor(it) {
  const d = it ? JSON.parse(JSON.stringify(it)) : { name: "", on: true, alexa: true, when: [{ t: "time", at: "07:00", days: [1, 2, 3, 4, 5], hol: "skip" }], steps: [{ kind: "say", arg: "Good morning!" }] };
  d.only = d.only || [];
  const box = document.createElement("div"); box.className = "hub-ask sc-ed";
  box.innerHTML = `<div class="hub-ask-card sc-ed-card" role="dialog" aria-modal="true" aria-label="${it ? "Edit shortcut" : "New shortcut"}">
    <h3>${it ? "Edit shortcut" : "New shortcut"}</h3>
    <input class="hub-in" data-f="name" placeholder="Name, e.g. Good morning (Alexa listens for it)" maxlength="60" autocomplete="off">
    <h4>When</h4><div class="sc-whens"></div>
    <div class="sc-adds"><button class="btn small" data-add="time" type="button">+ Time</button><button class="btn small" data-add="date" type="button">+ Date</button><button class="btn small" data-add="place" type="button">+ Arrive / leave</button><button class="btn small" data-add="kind" type="button">+ Kind of place</button><button class="btn small" data-add="sun" type="button">+ Sunrise / sunset</button><button class="btn small" data-add="every" type="button">+ Every…</button><button class="btn small" data-add="start" type="button">+ When the PC starts</button></div>
    <label class="sc-check"><input type="checkbox" data-f="alexa"> Alexa can start it by its name</label>
    ${it ? `<div class="sc-linkrow"><span class="sc-tip">Its own link runs it from anywhere.</span><button class="btn small" data-copy="${esc(it.link)}" type="button">Copy link</button></div>` : ""}
    <h4>Only if</h4><div class="sc-onlys"></div>
    <div class="sc-adds"><button class="btn small" data-add="between" type="button">+ Between two times</button><button class="btn small" data-add="someone" type="button">+ Someone is at a place</button><button class="btn small" data-add="nobody" type="button">+ Nobody is at a place</button></div>
    <h4>Do</h4><div class="sc-stepl"></div>
    <div class="sc-adds"><button class="btn small" data-add="step" type="button">+ Step</button></div>
    <div class="row sc-ed-foot">${it ? '<button class="btn small danger" data-ed="del" type="button">Delete</button>' : ""}<span style="flex:1"></span><button class="btn small" data-ed="no" type="button">Cancel</button><button class="btn small primary" data-ed="ok" type="button">Save</button></div>
  </div>`;
  const $$ = (s) => box.querySelector(s);
  $$('[data-f="name"]').value = d.name; $$('[data-f="alexa"]').checked = d.alexa !== false;
  const places = SC.data.places;
  function drawWhen() {
    $$(".sc-whens").innerHTML = d.when.map((w, i) => {
      const x = `<button class="sc-x" data-wdel="${i}" type="button" aria-label="Remove">×</button>`;
      if (w.t === "time") return `<div class="sc-w" data-i="${i}"><input type="time" class="hub-in" data-k="at" value="${esc(w.at)}" aria-label="Time"><div class="sc-days" role="group" aria-label="Days">${DAYS.map(([n, l]) => `<button type="button" data-day="${n}" aria-pressed="${w.days.includes(n)}">${l}</button>`).join("")}</div><select class="hub-in" data-k="hol" aria-label="Holidays"><option value="also">also on holidays</option><option value="skip">not on holidays</option><option value="only">only on holidays</option></select>${x}</div>`;
      if (w.t === "date") return `<div class="sc-w" data-i="${i}"><input type="date" class="hub-in" data-k="date" value="${esc(w.date || "")}" aria-label="Date"><input type="time" class="hub-in" data-k="at" value="${esc(w.at)}" aria-label="Time"><label class="sc-check"><input type="checkbox" data-k="yearly" ${w.yearly ? "checked" : ""}> every year</label>${x}</div>`;
      if (w.t === "start") return `<div class="sc-w" data-i="${i}"><span>When the PC starts</span><span class="sc-tip">(a minute after Moonbase is up)</span>${x}</div>`;
      if (w.t === "every") return `<div class="sc-w" data-i="${i}"><span>Every</span><select class="hub-in" data-k="mins" aria-label="How often">${[5, 10, 15, 30, 60, 120, 180, 360, 720, 1440].map((m) => `<option value="${m}">${m >= 60 ? m / 60 + " h" : m + " min"}</option>`).join("")}</select><span>between</span><input type="time" class="hub-in" data-k="from" value="${esc(w.from || "")}" aria-label="From"><span>and</span><input type="time" class="hub-in" data-k="to" value="${esc(w.to || "")}" aria-label="To"><span class="sc-tip">(empty: all day)</span>${x}</div>`;
      if (w.t === "kind") return `<div class="sc-w" data-i="${i}"><select class="hub-in" data-k="on" aria-label="Arrive or leave"><option value="arrive">Arriving at any</option><option value="leave">Leaving any</option></select><select class="hub-in" data-k="kind" aria-label="Kind of place">${Object.entries(SC.data.kinds || {}).map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join("")}</select><span class="sc-tip">(noticed by the Moonbase Android app)</span>${x}</div>`;
      if (!places.length) return `<div class="sc-w" data-i="${i}"><span class="sc-tip">Add a place first (<b>Places</b> on the Shortcuts page)${w.t === "sun" ? ": sunrise and sunset need to know where" : ""}.</span>${x}</div>`;
      if (w.t === "sun") return `<div class="sc-w" data-i="${i}"><select class="hub-in" data-k="ev" aria-label="Sunrise or sunset"><option value="sunrise">At sunrise</option><option value="sunset">At sunset</option></select><select class="hub-in" data-k="off" aria-label="Before or after">${[-120, -60, -45, -30, -15, 0, 15, 30, 45, 60, 120].map((o) => `<option value="${o}">${o ? (o > 0 ? Math.abs(o) + " min after" : Math.abs(o) + " min before") : "exactly"}</option>`).join("")}</select>${places.length > 1 ? `<select class="hub-in" data-k="place" aria-label="Where">${places.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select>` : ""}<div class="sc-days" role="group" aria-label="Days">${DAYS.map(([n, l]) => `<button type="button" data-day="${n}" aria-pressed="${w.days.includes(n)}">${l}</button>`).join("")}</div><select class="hub-in" data-k="hol" aria-label="Holidays"><option value="also">also on holidays</option><option value="skip">not on holidays</option><option value="only">only on holidays</option></select>${x}</div>`;
      return `<div class="sc-w" data-i="${i}"><select class="hub-in" data-k="on" aria-label="Arrive or leave"><option value="arrive">Arriving at</option><option value="leave">Leaving</option></select><select class="hub-in" data-k="place" aria-label="Place">${places.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select>${x}</div>`;
    }).join("") || '<p class="sc-tip">No time or place: it only runs by hand, from Alexa or from its link.</p>';
    box.querySelectorAll(".sc-w").forEach((row) => {
      const w = d.when[row.dataset.i];
      row.querySelectorAll("select[data-k]").forEach((s) => { const v = w[s.dataset.k]; s.value = v != null && v !== "" ? String(v) : s.options[0].value; if (s.selectedIndex < 0) s.selectedIndex = 0; w[s.dataset.k] = s.value; });
    });
  }
  function drawOnly() {
    $$(".sc-onlys").innerHTML = d.only.map((c, i) => {
      const x = `<button class="sc-x" data-odel="${i}" type="button" aria-label="Remove">×</button>`;
      if (c.c === "between") return `<div class="sc-w sc-o" data-oi="${i}"><span>Only between</span><input type="time" class="hub-in" data-k="from" value="${esc(c.from || "")}" aria-label="From"><span>and</span><input type="time" class="hub-in" data-k="to" value="${esc(c.to || "")}" aria-label="To">${x}</div>`;
      if (!places.length) return `<div class="sc-w sc-o" data-oi="${i}"><span class="sc-tip">Add a place first (<b>Places</b> on the Shortcuts page).</span>${x}</div>`;
      return `<div class="sc-w sc-o" data-oi="${i}"><span>Only if</span><select class="hub-in" data-k="who" aria-label="Someone or nobody"><option value="someone">someone is</option><option value="nobody">nobody is</option></select><span>at</span><select class="hub-in" data-k="place" aria-label="Place">${places.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select>${x}</div>`;
    }).join("") || '<p class="sc-tip">Always (a rule here holds it back at the wrong time or when nobody is home; by hand, Alexa and links always run it).</p>';
    box.querySelectorAll(".sc-o").forEach((row) => { const c = d.only[row.dataset.oi]; row.querySelectorAll("select[data-k]").forEach((s) => { if (c[s.dataset.k]) s.value = c[s.dataset.k]; c[s.dataset.k] = s.value; }); });
    box.querySelector('[data-add="someone"]').hidden = box.querySelector('[data-add="nobody"]').hidden = !places.length;
  }
  function drawSteps() {
    $$(".sc-stepl").innerHTML = d.steps.map((s, i) => `<div class="sc-s" data-i="${i}"><select class="hub-in" data-k="kind" aria-label="What">${Object.entries(STEP).map(([k, [l]]) => `<option value="${k}" ${k === s.kind ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>${
      NOARG.has(s.kind) ? '<span class="sc-sp"></span>' : s.kind === "shortcut" ? `<select class="hub-in" data-k="arg" aria-label="Which shortcut">${SC.data.items.filter((x) => x.id !== d.id).map((x) => `<option value="${esc(x.id)}" ${x.id === s.arg ? "selected" : ""}>${esc(x.name)}</option>`).join("") || '<option value="">(no other shortcut yet)</option>'}</select>` : s.kind === "cover" ? `<select class="hub-in" data-k="arg" aria-label="On or off"><option value="on" ${s.arg !== "off" ? "selected" : ""}>On: "Under operation of Moonbase"</option><option value="off" ${s.arg === "off" ? "selected" : ""}>Off: the screen comes back</option></select>` : s.kind === "plist" || s.kind === "pshop" ? `<select class="hub-in" data-k="arg" aria-label="Which list">${lists().map((x) => `<option value="${esc(x.id)}" ${x.id === s.arg ? "selected" : ""}>${esc(x.title)}${x.kind === "shopping" ? " 🛒" : ""}</option>`).join("") || '<option value="">(no notes yet: make a shopping list in Notes)</option>'}</select>` : s.kind === "pring" ? `<select class="hub-in" data-k="arg" aria-label="Ring mode">${Object.entries(RING).map(([k, l]) => `<option value="${k}" ${k === s.arg ? "selected" : ""}>${l}</option>`).join("")}</select>` : s.kind === "pdnd" ? `<select class="hub-in" data-k="arg" aria-label="On or off"><option value="on" ${s.arg !== "off" ? "selected" : ""}>On</option><option value="off" ${s.arg === "off" ? "selected" : ""}>Off</option></select>` : s.kind === "key" ? `<select class="hub-in" data-k="arg" aria-label="Key">${Object.entries(KEYS).map(([k, l]) => `<option value="${k}" ${k === s.arg ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>` : `<input class="hub-in" data-k="arg" value="${esc(s.arg || "")}" placeholder="${esc(STEP[s.kind][1])}" autocomplete="off" aria-label="${esc(STEP[s.kind][0])}">`
    }<button class="sc-mv" data-up="${i}" type="button" aria-label="Up" ${i ? "" : "disabled"}>↑</button><button class="sc-mv" data-down="${i}" type="button" aria-label="Down" ${i < d.steps.length - 1 ? "" : "disabled"}>↓</button><button class="sc-x" data-sdel="${i}" type="button" aria-label="Remove">×</button></div>`).join("") || '<p class="sc-tip">No steps yet.</p>';
    box.querySelectorAll('.sc-s select[data-k="arg"]').forEach((s) => { d.steps[s.closest(".sc-s").dataset.i].arg = s.value; });
  }
  drawWhen(); drawOnly(); drawSteps();
  box.addEventListener("input", (e) => {
    const t = e.target, k = t.dataset.k, o = t.closest(".sc-o"), w = !o && t.closest(".sc-w"), s = t.closest(".sc-s");
    if (o && k) { d.only[o.dataset.oi][k] = t.value; return; }
    if (w && k) d.when[w.dataset.i][k] = t.type === "checkbox" ? t.checked : t.value;
    if (s && k === "kind") { const st = d.steps[s.dataset.i]; st.kind = t.value; st.arg = t.value === "key" ? "playpause" : t.value === "cover" ? "on" : t.value === "pring" ? "silent" : t.value === "pdnd" ? "on" : t.value === "plist" || t.value === "pshop" ? ((lists().find((x) => x.kind === "shopping") || lists()[0] || {}).id || "") : ""; drawSteps(); return; }
    if (s && k === "arg") d.steps[s.dataset.i].arg = t.value;
  });
  const close = () => { box.remove(); document.removeEventListener("keydown", onKey, true); };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", onKey, true);
  box.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) { if (e.target === box) close(); return; }
    if (b.dataset.copy) return copy(b.dataset.copy);
    if (b.dataset.day != null) { const w = d.when[b.closest(".sc-w").dataset.i], n = Number(b.dataset.day); w.days = w.days.includes(n) ? w.days.filter((x) => x !== n) : [...w.days, n]; b.setAttribute("aria-pressed", String(w.days.includes(n))); return; }
    if (b.dataset.wdel != null) { d.when.splice(Number(b.dataset.wdel), 1); return drawWhen(); }
    if (b.dataset.odel != null) { d.only.splice(Number(b.dataset.odel), 1); return drawOnly(); }
    if (b.dataset.sdel != null) { d.steps.splice(Number(b.dataset.sdel), 1); return drawSteps(); }
    if (b.dataset.up != null) { const i = Number(b.dataset.up); [d.steps[i - 1], d.steps[i]] = [d.steps[i], d.steps[i - 1]]; return drawSteps(); }
    if (b.dataset.down != null) { const i = Number(b.dataset.down); [d.steps[i + 1], d.steps[i]] = [d.steps[i], d.steps[i + 1]]; return drawSteps(); }
    const add = b.dataset.add;
    if (add === "time") { d.when.push({ t: "time", at: "08:00", days: [0, 1, 2, 3, 4, 5, 6], hol: "also" }); return drawWhen(); }
    if (add === "date") { const t = new Date(Date.now() + 864e5); d.when.push({ t: "date", date: `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`, at: "09:00", yearly: false }); return drawWhen(); }
    if (add === "place") { d.when.push({ t: "place", place: places[0] ? places[0].id : "", on: "arrive" }); return drawWhen(); }
    if (add === "kind") { if (!SC.data.kinds) return toast("Update Moonbase on your PC first"); d.when.push({ t: "kind", kind: "supermarket", on: "arrive" }); return drawWhen(); }
    if (add === "sun") { d.when.push({ t: "sun", ev: "sunset", off: 0, place: places[0] ? places[0].id : "", days: [0, 1, 2, 3, 4, 5, 6], hol: "also" }); return drawWhen(); }
    if (add === "every") { d.when.push({ t: "every", mins: 60, from: "", to: "" }); return drawWhen(); }
    if (add === "start") { if (!d.when.some((w) => w.t === "start")) d.when.push({ t: "start" }); return drawWhen(); }
    if (add === "between") { d.only.push({ c: "between", from: "18:00", to: "23:00" }); return drawOnly(); }
    if (add === "someone" || add === "nobody") { d.only.push({ c: "place", who: add, place: places[0] ? places[0].id : "" }); return drawOnly(); }
    if (add === "step") { d.steps.push({ kind: "app", arg: "" }); drawSteps(); box.querySelector(".sc-s:last-child select").focus(); return; }
    if (b.dataset.ed === "no") return close();
    if (b.dataset.ed === "del") {
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Click again to delete"; setTimeout(() => { b.dataset.armed = ""; b.textContent = "Delete"; }, 4000); return; }
      try { SC.data = await call({ action: "delete", id: it.id }); close(); render(); toast(`“${it.name}” deleted`); } catch (err) { toast(err.message); }
      return;
    }
    if (b.dataset.ed === "ok") {
      d.name = $$('[data-f="name"]').value.trim(); d.alexa = $$('[data-f="alexa"]').checked;
      d.steps = d.steps.filter((s) => NOARG.has(s.kind) || String(s.arg || "").trim());
      d.when = d.when.filter((w) => (w.t !== "place" && w.t !== "sun") || places.length);
      if (d.steps.some((s) => PHONE.has(s.kind)) && !d.when.some((w) => w.t === "place" || w.t === "kind")) toast("Phone steps run when the Android app notices a place: add “Arrive / leave” or “Kind of place”");
      d.only = d.only.filter((c) => (c.c === "between" ? c.from && c.to : c.place));
      if (!d.name) { toast("Give it a name"); $$('[data-f="name"]').focus(); return; }
      if (!d.steps.length) { toast("Add at least one step (and fill it in)"); drawSteps(); return; }
      if (d.when.some((w) => (w.t === "time" || w.t === "sun") && !w.days.length)) { toast("Pick at least one day for each time"); return; }
      if (d.when.some((w) => w.t === "every" && !!w.from !== !!w.to)) { toast("For “Every…”, give both times or neither"); return; }
      if (d.when.some((w) => w.t === "date" && !w.date)) { toast("Pick a date"); return; }
      b.disabled = true;
      try { SC.data = await call({ action: "save", item: d }); close(); render(); toast(`“${d.name}” saved on your PC`); } catch (err) { b.disabled = false; toast(err.message); }
    }
  });
  document.body.appendChild(box);
  setTimeout(() => $$('[data-f="name"]').focus(), 30);
}

// ---------- this device's location, while Moonbase is open on it ----------
const whereOn = () => { try { return localStorage.getItem("burrow.scWhere") === "1"; } catch { return false; } };
let watchId = null, lastSent = null, whereText = "";
function devId() { try { let v = localStorage.getItem("burrow.scDev"); if (!v) { v = Math.random().toString(36).slice(2, 12); localStorage.setItem("burrow.scDev", v); } return v; } catch { return "device"; } }
const meters = (a, b) => { const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return 12742e3 * Math.asin(Math.sqrt(x)); };
function paintWhere() {
  const el = $("#scWhere"); if (!el) return;
  el.textContent = !whereOn() ? "Off on this device." : !navigator.geolocation ? "This browser can't tell where it is." : whereText || "Waiting for this device's location…";
}
function whereStart(now) {
  if (watchId != null || !whereOn() || !navigator.geolocation || document.hidden) return;
  if (typeof connected === "undefined" || !connected || (typeof guestMode !== "undefined" && guestMode)) return;
  watchId = navigator.geolocation.watchPosition(onPos, (err) => { whereText = "Location: " + err.message; paintWhere(); if (err.code === 1) whereStop(); }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 60000 });
  if (now) paintWhere();
}
function whereStop() { if (watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(watchId); watchId = null; }
async function onPos(pos) {
  const { latitude: lat, longitude: lon, accuracy: acc } = pos.coords, t = Date.now();
  if (lastSent && (t - lastSent.t < 20000 || (meters(lastSent, { lat, lon }) < 30 && t - lastSent.t < 5 * 60e3))) return;
  lastSent = { lat, lon, t };
  try {
    const r = await call({ action: "where", device: devId(), lat, lon, acc });
    whereText = r.ok ? (r.inside.length ? "Now at: " + r.inside.join(", ") : "Not at any of your places") + (r.ran.length ? " · started " + r.ran.join(", ") : "") + " (" + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + ")" : "Not accurate enough yet (" + Math.round(acc) + " m)";
    if (r.ran && r.ran.length) toast("Started: " + r.ran.join(", "));
  } catch (err) { whereText = err.message; lastSent = null; }
  paintWhere();
}
// started once the main page is ready, again whenever the page comes back, and checked every minute (connected may change)
setTimeout(() => whereStart(), 4000);
setInterval(() => whereStart(), 60e3);
document.addEventListener("visibilitychange", () => { if (document.hidden) whereStop(); else whereStart(); });

window.shortcutsOpen = () => { SC.open = true; load(); };
window.shortcutsClose = () => { SC.open = false; };
})();

bindTapFeedback(document, 'button[data-a^="phone-"], button[data-a^="glu-"], button[data-a^="gluco-"]');
