"use strict";
// Puts the checker for shortcuts as text into one file, public/moonbase-check.js: for AIs that can run code (node moonbase-check.js shortcut.txt) and
// for the web page public/shortcuts.html. Run it after changing catalog.js, ready.js, lang.js, check.js, view.js or the styles: node android/shortcuts/make-check.js
const fs = require("fs"), path = require("path"), A = path.join(__dirname, "src/main/assets/"), OUT = path.join(__dirname, "../../public/moonbase-check.js"), read = (n) => fs.readFileSync(A + n, "utf8").replace(/\r\n/g, "\n");
const css = (n) => read(n).replace(/\/\*[^]*?\*\//g, "").replace(/\n\s*/g, "\n").trim();
function build() {
  const part = (n) => `// ${n}\n(function (window, module) {\n${read(n)}\n})(G, undefined);\n`;
  return `// The checker for Moonbase Shortcuts, made by android/shortcuts/make-check.js: don't edit it here.
//   node moonbase-check.js shortcut.txt                      the mistakes, or what the shortcut does step by step
//   node moonbase-check.js shortcut.txt --picture out.html   also a page with its pop-ups and screens
//   node moonbase-check.js --guide                           the guide for writing shortcuts
// It only reads the file you name. It opens no connection and does nothing for real.
"use strict";
(function () {
const WEB = typeof window !== "undefined" && typeof document !== "undefined", G = WEB ? window : { console };
${["catalog.js", "ready.js", "lang.js", "check.js"].map(part).join("")}if (WEB) {
${part("view.js")}}
const CSS = ${JSON.stringify(css("app.css") + "\n" + css("calm.css") + "\n" + PAGE)};
${TAIL}
})();
`;
}
// the page: the pictures stand in the same look as in the app
const PAGE = `html, body { height: auto; overflow: auto; user-select: text; -webkit-user-select: text; } body { padding: 0; } .check { max-width: 760px; margin: 0 auto; padding: 32px 20px 64px; } .check h1 { font-size: 30px; line-height: 1.15; margin: 0 0 8px; } .check > p { margin: 0 0 20px; color: var(--muted); } .check textarea, .check pre { width: 100%; box-sizing: border-box; margin: 0 0 16px; padding: 14px; border: 1px solid var(--line); border-radius: 14px; background: none; color: var(--fg); font: 13px/1.5 ui-monospace, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; } .check label { display: block; margin: 0 0 6px; } .check .bar { display: flex; flex-wrap: wrap; gap: 10px; margin: 0 0 24px; } .check .bar button { min-height: 44px; padding: 0 20px; border-radius: 22px; background: var(--soft); } .check .bar button.main { background: var(--blue); color: #fff; } .check .phone { max-width: 400px; margin: 8px 0 24px; } .check .shot { max-width: 400px; margin: 8px 0 24px; padding: 24px 16px; border-radius: 14px; background: #48484a; display: grid; justify-items: center; } .check .shot .card { position: static; max-width: 100%; }`;
const TAIL = `if (WEB) {
  const st = document.createElement("style"); st.textContent = CSS; document.head.append(st); const light = matchMedia("(prefers-color-scheme: light)"), mode = () => document.documentElement.classList.toggle("light", light.matches); mode(); light.addEventListener("change", mode);
  const ready = () => { const $ = (id) => document.getElementById(id), text = $("text"), out = $("result"), pics = $("pictures"); if (!text || !out) return;
    const check = () => { const r = G.Dry.report(text.value); out.textContent = r.text; out.hidden = false; pics.replaceChildren(); if ($("copy")) $("copy").hidden = false; G.Dry.draw(pics, r.shots); };
    if ($("check")) $("check").onclick = check; if ($("copy")) $("copy").onclick = () => copy($("copy"), out.textContent); if ($("guide")) $("guide").onclick = () => copy($("guide"), G.Lang.guide()); if (text.value.trim()) check(); };
  const copy = async (b, t) => { const was = b.textContent; try { await navigator.clipboard.writeText(t); b.textContent = "Copied"; } catch { b.textContent = "Couldn't copy"; } setTimeout(() => { b.textContent = was; }, 1600); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready); else ready();
} else if (typeof module !== "undefined") {
  module.exports = { report: G.Dry.report, guide: () => G.Lang.guide() };
  if (require.main === module) { const fs = require("fs"), a = process.argv.slice(2), i = a.indexOf("--picture"), to = i >= 0 ? a.splice(i, 2)[1] : "";
    if (a[0] === "--guide") process.stdout.write(G.Lang.guide()); else if (!a.length && process.stdin.isTTY) { console.log("node moonbase-check.js shortcut.txt [--picture out.html]"); process.exitCode = 2; }
    else { const text = fs.readFileSync(a.length && a[0] !== "-" ? a[0] : 0, "utf8"), r = G.Dry.report(text), esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;"); process.stdout.write(r.text); process.exitCode = r.ok ? 0 : 1;
      if (to) fs.writeFileSync(to, '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Pictures</title></head><body><main class="check"><div id="pictures"></div><pre id="result"></pre><textarea id="text" hidden>\\n' + esc(text) + '</textarea></main><script>' + fs.readFileSync(__filename, "utf8").replace(/<\\/(script)/gi, "<\\\\/$1") + '</script></body></html>'); } }
}`;
if (require.main === module) { fs.writeFileSync(OUT, build()); console.log(path.relative(process.cwd(), OUT), Math.round(fs.statSync(OUT).size / 1024) + " KB"); } else module.exports = { build, OUT };
