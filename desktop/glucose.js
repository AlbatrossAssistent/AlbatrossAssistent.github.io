// The glucose dot: when a reading from the phone is too low or too high, a small red Albatross dot appears in the bottom-right
// corner of the screen, quickly opens into a pill with the value and the trend, holds a few seconds, rolls back into the dot and
// disappears. Readings come from Albatross Gluco on the phone through the phone link to the host (GET /glucose, host/shortcuts.js).
// It shows once every 5 minutes while the reading is out of range, never takes the focus and lets clicks through.
// After the PC starts, the same dot says hello (hello.html): it rises, opens into "Albatross is connected" once this PC is online,
// and a red Gluco part beside it says so too when Albatross Gluco sends readings. "Test on this PC" (Shortcuts → Albatross Gluco)
// shows a test dot.
const path = require("path"), os = require("os");

function create({ BrowserWindow, screen, assetsDir, panel, quiet = () => false, log = () => {}, every = 5000 }) {
  let win = null, timer = 0, shownAt = 0, busy = false, lastTest = -1;
  const POP_EVERY = 5 * 60e3;
  // the hello: only when the PC started a short while ago (not when the app is opened again later)
  const born = Date.now(), boot = os.uptime() < 15 * 60;
  let helloDone = !boot, gluHello = !boot, helloShown = 0;
  function hide() { if (win && !win.isDestroyed()) win.destroy(); win = null; }
  function open(W, H) {
    hide();
    const area = screen.getPrimaryDisplay().workArea;
    win = new BrowserWindow({ width: W, height: H, x: Math.round(area.x + area.width - W - 12), y: Math.round(area.y + area.height - H - 12),
      frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false,
      title: "Albatross glucose", webPreferences: { sandbox: true, contextIsolation: true } });
    win.setAlwaysOnTop(true, "screen-saver");
    win.setIgnoreMouseEvents(true);
    win.webContents.once("did-finish-load", () => { if (win && !win.isDestroyed()) win.showInactive(); });
    return win;
  }
  function show(g, test = false) {
    open(340, 96);
    const kind = g.v < g.urgent ? "urgent" : g.v < g.low ? "low" : "high";
    const val = g.unit === "mmol" ? (g.v / 18).toFixed(1) : String(g.v);
    win.loadFile(path.join(assetsDir, "glucose.html"), { query: { v: val, a: g.arrow || "", k: kind, u: g.unit === "mmol" ? "mmol/L" : "mg/dL", ...(test ? { x: "1" } : {}) } });
    const w = win; setTimeout(() => { if (win === w) hide(); }, 8200);       // the page's animation takes about 8 s
  }
  // gluco: the text for the red part ("118 mg/dL → · 2 min ago"); alb = false shows only the Gluco part (its reading came later)
  function hello(gluco, alb = true) {
    const w = open(560, 110);
    w.loadFile(path.join(assetsDir, "hello.html"), { query: { ...(gluco ? { g: gluco } : {}), ...(alb ? {} : { a: "0" }) } });
    setTimeout(() => { if (win === w) hide(); }, 8300);
  }
  const fresh = (g) => g && g.at && Date.now() - g.got < 15 * 60e3;
  const gluText = (g) => { const m = Math.round((Date.now() - g.got) / 60000);
    return (g.unit === "mmol" ? (g.v / 18).toFixed(1) + " mmol/L" : g.v + " mg/dL") + " " + (g.arrow || "") + " · " + (m < 1 ? "just now" : m + " min ago"); };
  async function poll() {
    if (busy || quiet()) return; busy = true;
    try {
      const g = await (await fetch(panel + "/glucose", { signal: AbortSignal.timeout(5000) })).json().catch(() => null);
      if (!g) return;
      // a test asked for on the Shortcuts page (one from before this app started doesn't count)
      if (lastTest < 0) lastTest = g.test && Date.now() - g.test < 30000 ? 0 : g.test || 0;
      if (g.test && g.test !== lastTest) { lastTest = g.test; log("Glucose dot: test"); show({ v: 54, at: Date.now(), arrow: "↓", low: 70, high: 250, urgent: 55, unit: g.unit || "mgdl" }, true); return; }
      // the hello: once online (given up 5 minutes after the start); a Gluco reading in the first 10 minutes says hello on its own
      if (!helloDone && Date.now() - born > 5 * 60e3) helloDone = true;
      if (!helloDone && g.link === "online") {
        if (!fresh(g) && Date.now() - born < 40000) return;                     // a moment for the phone's first reading
        helloDone = true; gluHello = gluHello || !!fresh(g); helloShown = Date.now();
        if (!quiet()) { log("Hello: connected" + (fresh(g) ? " + Gluco" : "")); hello(fresh(g) ? gluText(g) : "", true); }
      } else if (helloDone && !gluHello && fresh(g) && Date.now() - helloShown > 9000) {
        gluHello = true;
        if (Date.now() - born < 10 * 60e3 && !quiet()) { log("Hello: Gluco"); hello(gluText(g), false); }
      }
      // too low or too high: once every 5 minutes while the newest reading (under 15 minutes old) is out of range, whether or not
      // a new reading came in meanwhile; back in range, it stops
      if (!g.at || Date.now() - g.at > 15 * 60e3) return;                     // no reading, or an old one: nothing to say
      if (!(g.v < g.low || g.v > g.high)) { shownAt = 0; return; }
      if (Date.now() - shownAt < POP_EVERY) return;
      if (!shownAt) log(`Glucose dot: ${g.v}`);
      shownAt = Date.now(); show(g);
    } catch {} finally { busy = false; }
  }
  return {
    start() { clearInterval(timer); setTimeout(poll, 3000); timer = setInterval(poll, every); timer.unref && timer.unref(); },
    stop() { clearInterval(timer); hide(); },
    test(v = 54) { show({ v, at: Date.now(), arrow: "↓", low: 70, high: 250, urgent: 55, unit: "mgdl" }, true); },
    hello,
  };
}
module.exports = { create };
