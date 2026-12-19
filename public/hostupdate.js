"use strict";
// PC → Host → Update host (host/hostupdate.js): look for a new version of the host on the PC, then download and switch to it while
// it keeps running (about a second without it). Shows the version, the progress and the result. Uses app.js's $, pcCall, toast.
(() => {
  const restart = document.getElementById("hostRestart"); if (!restart) return;
  const btn = document.createElement("button");
  btn.className = "btn small"; btn.type = "button"; btn.id = "hostUpdate"; btn.textContent = "Update host";
  restart.after(btn);
  const line = document.createElement("p");
  line.className = "pc-note"; line.id = "hostUpdateNote"; line.style.margin = "6px 0 0"; line.hidden = true;
  restart.parentElement.after(line);
  // Keep the host running during app updates: before the Windows app installs an update, the host moves out of the app's folder and
  // hands over to a copy of itself, so it keeps answering all through the update (host/hostupdate.js, bridge)
  const keep = document.createElement("label");
  keep.className = "pc-note"; keep.hidden = true; keep.style.cssText = "display:flex;gap:8px;align-items:center;margin:6px 0 0";
  keep.innerHTML = '<input type="checkbox" id="hostKeep"> <span>Keep the host running during app updates</span>';
  keep.title = "The new host starts next to the old one and takes over in about a second, so phones and the website stay connected while the Windows app updates";
  line.after(keep);
  const keepBox = keep.querySelector("input");
  keepBox.onchange = async () => {
    try { paint(await pcCall("/pc/hostupdate", { action: "bridgeSetting", on: keepBox.checked })); toast(keepBox.checked ? "The host keeps running during app updates" : "App updates restart the host"); }
    catch (e) { keepBox.checked = !keepBox.checked; toast(e.message); }
  };
  let target = "", timer = 0, gone = 0;
  const say = (t, bad) => { line.hidden = !t; line.textContent = t || ""; line.style.color = bad ? "var(--danger)" : ""; };
  const paint = (st) => {
    if (!st) return;
    if (st.state === "error") { say(st.error, true); btn.disabled = false; btn.textContent = "Update host"; stop(); return; }
    say(st.note || "");
    btn.disabled = /checking|copying|downloading|unpacking|waiting|switching/.test(st.state);
    if (typeof st.bridge === "boolean") { keep.hidden = false; keepBox.checked = st.bridge; }
    btn.textContent = st.state === "ready" ? "Install " + st.latest : "Update host";
    if (target && st.current === target) { say("Updated to " + target + ". It switched over while running."); toast("The host is now " + target); target = ""; btn.disabled = false; btn.textContent = "Update host"; stop(); }
  };
  const stop = () => { clearInterval(timer); timer = 0; };
  // while it updates: the state every 1.5 s; during the switch the PC is away for a moment, then the new host answers
  const watch = () => {
    stop(); gone = 0;
    timer = setInterval(async () => {
      try { paint(await pcCall("/pc/hostupdate", null, "GET")); gone = 0; }
      catch { if (++gone > 40) { say("The PC doesn't answer. Look at it, or restart the host there.", true); btn.disabled = false; stop(); } }
    }, 1500);
  };
  // the switch shows the host's setting whenever the Host section loads (an older host has none: it stays hidden)
  const loadHost0 = window.loadHost;
  if (typeof loadHost0 === "function") window.loadHost = async (...args) => {
    const r = await loadHost0(...args);
    if (connected && !guestMode) pcCall("/pc/hostupdate", null, "GET").then((st) => { if (typeof st.bridge === "boolean") { keep.hidden = false; keepBox.checked = st.bridge; } }, () => {});
    return r;
  };
  btn.onclick = async () => {
    if (!connected || guestMode) return toast("Connect to your PC first");
    try {
      let st = await pcCall("/pc/hostupdate", null, "GET");
      if (st.state !== "ready") { btn.disabled = true; say("Looking for a new version…"); st = await pcCall("/pc/hostupdate", { action: "check" }); paint(st); btn.disabled = false; return; }
      target = st.latest;
      paint(await pcCall("/pc/hostupdate", { action: "update" }));
      watch();
    } catch (e) { btn.disabled = false; say(/Unknown|404/.test(e.message) ? "This host is too old to update itself: update the Windows app on the PC once." : e.message, true); }
  };
})();
