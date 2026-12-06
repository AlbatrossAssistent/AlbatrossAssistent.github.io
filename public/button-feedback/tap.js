// The mark covers the face of the button while its label, size and click handler stay intact.
window.bindTapFeedback = function (root, selector) {
  const active = new Map();
  function mark(button, state, again) {
    const face = document.createElement("span");
    face.className = "tap-check";
    face.setAttribute("aria-hidden", "true");
    face.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5.5 12.5l4.2 4.2L18.5 8"/></svg>';
    if (again) face.classList.add("still");
    face.style.setProperty("--tap-fill", state.light ? "#fff" : "#000");
    face.style.setProperty("--tap-ink", state.light ? "#000" : "#fff");
    button.classList.add("tap-confirmed");
    button.append(face);
    state.face = face;
  }
  // Gluco redraws the settings after a native action. Restore the mark only
  // when the same button still exists on the new screen.
  function restore() {
    for (const [key, state] of active) {
      if (state.face.isConnected || typeof key !== "string") continue;
      const current = root.querySelector(key);
      if (current && current.matches(selector)) mark(current, state, true);
    }
  }
  root.addEventListener("click", event => {
    const button = event.target.closest?.(selector);
    if (!button || button.disabled) return;
    const key = button.id ? "#" + CSS.escape(button.id) : button.hasAttribute("data-ask")
      ? "button[data-ask=" + CSS.escape(button.dataset.ask) + "]" : button;
    let state = active.get(key);
    if (!state) {
      // Composite translucent button and ancestor backgrounds to find the visible shade.
      let lightness = 0, remaining = 1;
      for (let node = button; node && remaining > .01; node = node.parentElement) {
        const color = getComputedStyle(node).backgroundColor.match(/^rgba?\(([\d.,\s]+)\)$/);
        if (!color) continue;
        const [r, g, b, a = 1] = color[1].split(",").map(Number);
        lightness += remaining * a * (.299 * r + .587 * g + .114 * b);
        remaining *= 1 - a;
      }
      state = { light: lightness + remaining * 255 < 128 };
      active.set(key, state);
      mark(button, state);
    } else if (!state.face.isConnected) mark(button, state);
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.face.parentElement?.classList.remove("tap-confirmed");
      state.face.remove();
      active.delete(key);
    }, 1800);
  }, true);
  return restore;
};
