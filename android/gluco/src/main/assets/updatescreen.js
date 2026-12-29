// The "update available" screen: what it shows for a state (updateView, no page needed: tested in test/gluco-update.js), and the page part.
// It never covers a ringing alarm or a low value. "Later" hides it for a day, or until a newer version is out.
const UPDATE_LATER = 24 * 3600000;
function updateView(up, s, later, now) {
  up = up || {}; s = s || {}; later = later || {};
  if (!up.latest || s.alarming) return null;
  const busy = up.state === "downloading" || up.state === "installing";
  const under = (s.rules && s.rules.under) || 70;
  if (!busy) {
    if (s.last != null && s.last < under) return null;
    if (later.v === up.latest && now - later.at < UPDATE_LATER) return null;
  }
  const view = { busy, version: up.latest, current: up.current || "", note: up.note || "", bar: null, error: false, button: "Update now" };
  if (up.state === "downloading") { view.bar = up.progress >= 0 ? up.progress : null; view.note = "Downloading" + (up.progress >= 0 ? " · " + up.progress + " %" : "…"); view.button = ""; }
  else if (up.state === "installing") { view.note = up.note || "Confirm it in Android's window."; view.button = "Open it again"; }
  else if (up.state === "error") { view.error = true; view.note = "The update failed: " + (up.note || "unknown reason"); view.button = "Try again"; }
  else if (up.state === "ready" || up.cached) { view.note = up.note || "Already downloaded."; view.button = "Install"; }
  return view;
}
if (typeof module !== "undefined") module.exports = { updateView, UPDATE_LATER };

// other: a sheet, the full graph or the scanner is open: don't come up over it
function showUpdate(up, s, other, act) {
  let later = {}; try { later = JSON.parse(localStorage.getItem("gluUpdLater")) || {}; } catch (e) {}
  const v = updateView(up, s, later, Date.now()); let el = document.getElementById("upd");
  if (!v || (!el && other)) { if (el) el.remove(); return; }
  const text = (t, x) => { const n = document.createElement(t); n.textContent = x; return n; };
  if (!el) { el = document.createElement("div"); el.id = "upd"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Update available"); document.body.appendChild(el); }
  const key = JSON.stringify(v); if (el.dataset.key === key) return;      // unchanged: a tap under way is not disturbed
  el.dataset.key = key; el.replaceChildren();
  const mid = document.createElement("div"); mid.className = "upd-mid";
  const logo = document.querySelector("header .logo"); if (logo) mid.append(logo.cloneNode(true));
  mid.append(text("h1", "Update available"), text("p", "Gluco " + v.version + (v.current ? " · you have " + v.current : "")));
  if (v.busy && !v.button) { const b = document.createElement("div"); b.className = "upd-bar" + (v.bar == null ? " wait" : ""); const i = document.createElement("i"); if (v.bar != null) i.style.width = v.bar + "%"; b.append(i); mid.append(b); }
  if (v.note) { const n = text("p", v.note); n.className = v.error ? "err" : "upd-note"; n.setAttribute("aria-live", "polite"); mid.append(n); }
  const foot = document.createElement("div"); foot.className = "upd-foot";
  foot.append(text("p", "Your settings and history stay. Gluco's alarms pause for a few seconds while it installs."));
  if (v.button) { const b = text("button", v.button); b.className = "btn solid"; b.onclick = () => { b.disabled = true; act(); }; foot.append(b); }
  if (!v.busy) { const l = text("button", "Later"); l.className = "btn"; l.onclick = () => { try { localStorage.setItem("gluUpdLater", JSON.stringify({ v: v.version, at: Date.now() })); } catch (e) {} el.remove(); }; foot.append(l); }
  el.append(mid, foot); if (typeof I18N !== "undefined") I18N.walk(el);
}
