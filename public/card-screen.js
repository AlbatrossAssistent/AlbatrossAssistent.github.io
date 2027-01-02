"use strict";
window.cardScreen = function (host, dialog, onChange) {
  const full = () => document.fullscreenElement === host || host.hasAttribute("data-expanded");
  let generation = 0;
  let entry = null;

  // Make phone Back a same-document navigation. Never store a hand or room ID
  // in history, and only unwind an entry that still belongs to this screen.
  function onBack() {
    if (!entry || history.state?.gameScreen === entry) return;
    releaseEntry(false);
    exit();
  }
  function reserveEntry() {
    if (entry) return;
    try {
      const id = Date.now() + "-" + performance.now();
      history.pushState({ gameScreen: id }, "");
      entry = id;
      window.addEventListener("popstate", onBack);
    } catch {
      // History may be unavailable in a restricted webview.
    }
  }
  function releaseEntry(unwind = true) {
    if (!entry) return;
    const id = entry;
    entry = null;
    window.removeEventListener("popstate", onBack);
    if (unwind && history.state?.gameScreen === id) history.back();
  }
  function exit() {
    generation++;
    releaseEntry();
    if (document.fullscreenElement === host) document.exitFullscreen().catch(() => {});
    host.removeAttribute("popover");
    host.removeAttribute("data-expanded");
    onChange();
  }
  async function enter() {
    if (full() || entry || !host.isConnected) return;
    const token = ++generation;
    reserveEntry();
    try {
      await host.requestFullscreen();
      if (!host.isConnected) return exit();
      if (token !== generation) {
        if (!entry && document.fullscreenElement === host) exit();
        return;
      }
    } catch {
      if (token !== generation) return;
      if (!host.isConnected) return exit();
      host.setAttribute("data-expanded", "");
      if (host.showPopover) {
        host.setAttribute("popover", "manual");
        host.showPopover();
      }
    }
    onChange();
  }
  host.addEventListener("fullscreenchange", () => {
    // The browser can close native fullscreen itself without sending a key.
    if (!full()) releaseEntry();
    onChange();
  });
  document.addEventListener("keydown", (e) => {
    if (
      e.key === "Escape" &&
      host.hasAttribute("data-expanded") &&
      !dialog.open &&
      !host.shadowRoot.querySelector("dialog[open]")
    )
      exit();
  });
  return { enter, exit, full };
};
