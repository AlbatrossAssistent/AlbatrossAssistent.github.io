// The glucose dot: when a reading from the phone is too low or too high, a small red Albatross dot appears in the bottom-right
// corner of the screen, quickly opens into a pill with the value and the trend, holds a few seconds, rolls back into the dot and
// disappears. Readings come from Gluco Albatross on the phone through the phone link to the host (GET /glucose, host/shortcuts.js).
// It shows once per new reading (about every 5 minutes while out of range), never takes the focus and lets clicks through.
const path = require("path");

function create({ BrowserWindow, screen, assetsDir, panel, quiet = () => false, log = () => {}, every = 30000 }) {
  let win = null, timer = 0, lastAt = 0, busy = false;
  function hide() { if (win && !win.isDestroyed()) win.destroy(); win = null; }
  function show(g) {
    hide();
    const W = 340, H = 96, area = screen.getPrimaryDisplay().workArea;
    win = new BrowserWindow({ width: W, height: H, x: Math.round(area.x + area.width - W - 12), y: Math.round(area.y + area.height - H - 12),
      frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false,
      title: "Albatross glucose", webPreferences: { sandbox: true, contextIsolation: true } });
    win.setAlwaysOnTop(true, "screen-saver");
    win.setIgnoreMouseEvents(true);
    const kind = g.v < g.urgent ? "urgent" : g.v < g.low ? "low" : "high";
    const val = g.unit === "mmol" ? (g.v / 18).toFixed(1) : String(g.v);
    win.webContents.once("did-finish-load", () => { if (win && !win.isDestroyed()) win.showInactive(); });
    win.loadFile(path.join(assetsDir, "glucose.html"), { query: { v: val, a: g.arrow || "", k: kind, u: g.unit === "mmol" ? "mmol/L" : "mg/dL" } });
    const w = win; setTimeout(() => { if (win === w) hide(); }, 8200);       // the page's animation takes about 8 s
  }
  async function poll() {
    if (busy || quiet()) return; busy = true;
    try {
      const g = await (await fetch(panel + "/glucose", { signal: AbortSignal.timeout(5000) })).json().catch(() => null);
      if (!g || !g.at || g.at === lastAt) return;
      const first = !lastAt; lastAt = g.at;
      if (Date.now() - g.at > 15 * 60e3) return;                              // an old reading: nothing to say
      if (g.v < g.low || g.v > g.high) { if (first) log(`Glucose dot: ${g.v}`); show(g); }
    } catch {} finally { busy = false; }
  }
  return {
    start() { clearInterval(timer); setTimeout(poll, 8000); timer = setInterval(poll, every); timer.unref && timer.unref(); },
    stop() { clearInterval(timer); hide(); },
    test(v = 54) { show({ v, at: Date.now(), arrow: "↓", low: 70, high: 250, urgent: 55, unit: "mgdl" }); },
  };
}
module.exports = { create };
