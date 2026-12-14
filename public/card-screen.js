"use strict";
window.cardScreen = function (host, dialog, onChange) {
  const full = () => document.fullscreenElement === host || host.hasAttribute("data-expanded");
  let generation = 0;
  function exit() {
    generation++;
    if (document.fullscreenElement === host) document.exitFullscreen().catch(() => {});
    host.removeAttribute("popover");
    host.removeAttribute("data-expanded");
    onChange();
  }
  async function enter() {
    if (full()) return;
    const token = ++generation;
    try {
      await host.requestFullscreen();
      if (token !== generation || !host.isConnected) exit();
    } catch {
      if (token !== generation || !host.isConnected) return;
      host.setAttribute("data-expanded", "");
      if (host.showPopover) {
        host.setAttribute("popover", "manual");
        host.showPopover();
      }
    }
    onChange();
  }
  host.addEventListener("fullscreenchange", onChange);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !dialog.open && host.hasAttribute("data-expanded")) exit();
  });
  return { enter, exit, full };
};
