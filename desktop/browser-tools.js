"use strict";
// Moonbase Browser's tools and security helpers (used by desktop/browser.js):
//  - HTTPS-only: addresses that would load without encryption are tried with https:// first; when a site has no secure version,
//    a Moonbase page says so and lets you go on anyway (moonbase://insecure). Your own network (the router, .local, 192.168.x.x,
//    localhost ...) is left as it is.
//  - risky downloads: kinds of file that can run programs on your PC, asked about before they're kept; every download is marked as
//    coming from the internet (Windows' Zone.Identifier), so Windows SmartScreen checks it before it runs.
//  - the reader view: the page's article on its own, in calm type, put over the page (and taken off again).
const fs = require("fs");

const LOCAL = /^(localhost|.*\.localhost|.*\.local|.*\.lan|.*\.home|.*\.home\.arpa|.*\.internal|.*\.test|.*\.box|\[[0-9a-f:]*\]|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|[^.]+)$/i;
const isLocal = (host) => LOCAL.test(String(host || ""));

// http://site → https://site (only for public sites, and not for the ones you chose to open without encryption this session)
function upgrade(u, allowHttp) {
  const m = /^http:\/\/([^/?#:]+)(:80)?([/?#].*)?$/i.exec(String(u || ""));
  if (!m || isLocal(m[1]) || allowHttp.has(m[1].toLowerCase())) return u;
  return "https://" + m[1] + (m[3] || "/");
}
// the errors that mean "there's no working secure version" (not "the site is down" or "no internet")
const NO_HTTPS = (code) => (code <= -100 && code >= -199 && code !== -105 && code !== -106 && code !== -109 && code !== -137) || (code <= -200 && code >= -299) || code === -7;

const RISKY = /\.(exe|msi|msix|msixbundle|appx|appxbundle|bat|cmd|com|scr|pif|cpl|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|jar|lnk|reg|dll|sys|inf|msp|application|appref-ms|gadget|iso|img|vhd|vhdx)$/i;
// Windows' "this came from the internet" mark: SmartScreen and Office check files that have it
function markFromInternet(file, url, referrer) {
  try {
    const safe = (s) => (/^https?:/i.test(s || "") ? String(s).replace(/[\r\n]/g, "") : "");
    fs.writeFileSync(file + ":Zone.Identifier", `[ZoneTransfer]\r\nZoneId=3\r\n${safe(referrer) ? "ReferrerUrl=" + safe(referrer) + "\r\n" : ""}${safe(url) ? "HostUrl=" + safe(url) + "\r\n" : ""}`);
    return true;
  } catch { return false; }
}

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// moonbase://insecure?u=http://...: the site has no secure version
function insecurePage(httpUrl, dark) {
  let host = httpUrl; try { host = new URL(httpUrl).hostname; } catch {}
  return `<!DOCTYPE html><html lang="en" class="${dark ? "dark" : ""}"><head><meta charset="utf-8"><title>Not secure · ${esc(host)}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
:root { --bg: #f6f6f8; --card: #fff; --fg: #1d1d1f; --muted: #6e6e73; --line: rgba(0,0,0,.08); --warn: #e8590c; color-scheme: light; }
:root.dark { --bg: #18181b; --card: #242428; --fg: #f5f5f7; --muted: #9a9aa0; --line: rgba(255,255,255,.09); --warn: #ff9f0a; color-scheme: dark; }
html, body { margin: 0; min-height: 100%; background: var(--bg); color: var(--fg); font: 14px/1.5 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }
main { max-width: 560px; margin: 14vh auto 0; padding: 0 24px; }
.ic { width: 56px; height: 56px; border-radius: 16px; display: grid; place-items: center; background: color-mix(in srgb, var(--warn) 14%, transparent); color: var(--warn); margin-bottom: 20px; }
svg { width: 28px; height: 28px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
h1 { font-size: 22px; margin: 0 0 10px; font-weight: 650; }
p { color: var(--muted); margin: 0 0 12px; }
b { color: var(--fg); font-weight: 600; word-break: break-all; }
.acts { display: flex; gap: 10px; margin-top: 26px; flex-wrap: wrap; }
a, button { font: inherit; font-weight: 600; height: 38px; padding: 0 18px; border-radius: 999px; display: inline-flex; align-items: center; text-decoration: none; cursor: pointer; border: 1px solid var(--line); background: var(--card); color: var(--fg); }
button.main { background: #0a84ff; color: #fff; border-color: transparent; }
a.go { color: var(--warn); }
</style></head><body><main>
<div class="ic"><svg viewBox="0 0 24 24"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg></div>
<h1>This site has no secure version</h1>
<p><b>${esc(host)}</b> doesn't support an encrypted connection. If you go on, what you see and send there (passwords, forms, card numbers) can be read or changed by anyone on the way, like the Wi-Fi you're on.</p>
<p>Moonbase Browser tried the secure address first because HTTPS-only is on (Settings → Privacy and security).</p>
<div class="acts"><button class="main" onclick="history.length > 1 ? history.back() : location.replace('moonbase://newtab')">Go back</button><a class="go" href="moonbase://insecure-go?u=${encodeURIComponent(httpUrl)}">Continue to ${esc(host)} (not secure)</a></div>
</main></body></html>`;
}

// the reader view: finds the article (the block with the most paragraph text), copies it without scripts, ads or styling, and
// shows it over the page in a shadow root (so the site's styles don't reach it). Run again, it closes. Returns "on", "off" or "none".
const READER = String.raw`(() => {
  const old = document.getElementById("__moonbase_reader");
  if (old) { old.remove(); document.documentElement.style.overflow = old.dataset.ov || ""; return "off"; }
  const score = (el) => { let n = 0; for (const p of el.querySelectorAll("p")) { const t = p.innerText || ""; if (t.length > 60) n += t.length; } return n; };
  let best = document.querySelector("article") || null, bestN = best ? score(best) : 0;
  for (const el of document.querySelectorAll("main, [role=main], article, section, div")) {
    if (el.childElementCount > 400) continue;
    const n = score(el) - (el.querySelectorAll("a").length * 12);
    if (n > bestN * 1.15 && el.innerText.length < (document.body.innerText.length || 1) * 1.01) { best = el; bestN = n; }
  }
  if (!best || bestN < 400) return "none";
  const keep = new Set(["P","H1","H2","H3","H4","H5","H6","UL","OL","LI","BLOCKQUOTE","PRE","CODE","FIGURE","FIGCAPTION","IMG","PICTURE","SOURCE","A","EM","STRONG","B","I","U","S","SUB","SUP","BR","HR","TABLE","THEAD","TBODY","TR","TH","TD","DL","DT","DD","SPAN","DIV","SECTION","ARTICLE","MARK","SMALL","TIME","ABBR"]);
  const drop = /(^|\s|-|_)(share|social|related|comment|advert|ad-|promo|newsletter|subscribe|sidebar|footer|nav|menu|cookie|banner|popup|modal)/i;
  const copy = (n) => {
    if (n.nodeType === 3) return document.createTextNode(n.nodeValue);
    if (n.nodeType !== 1 || !keep.has(n.tagName)) return null;
    if (n !== best && drop.test((n.className && n.className.baseVal == null ? n.className : "") + " " + (n.id || ""))) return null;
    if (n.tagName === "DIV" || n.tagName === "SPAN" || n.tagName === "SECTION" || n.tagName === "ARTICLE") { if (getComputedStyle(n).display === "none") return null; }
    const c = document.createElement(n.tagName === "SECTION" || n.tagName === "ARTICLE" ? "DIV" : n.tagName);
    if (n.tagName === "A" && /^https?:/.test(n.href)) { c.setAttribute("href", n.href); c.setAttribute("target", "_blank"); c.setAttribute("rel", "noopener noreferrer"); }
    if (n.tagName === "IMG") { const s = n.currentSrc || n.src; if (!/^https?:|^data:image\//.test(s)) return null; c.setAttribute("src", s); c.setAttribute("alt", n.alt || ""); return c; }
    if (n.tagName === "SOURCE") return null;
    for (const k of n.childNodes) { const x = copy(k); if (x) c.appendChild(x); }
    return c;
  };
  const body = copy(best); if (!body) return "none";
  const title = (document.querySelector("meta[property='og:title']") || {}).content || document.title;
  const site = (document.querySelector("meta[property='og:site_name']") || {}).content || location.hostname.replace(/^www\./, "");
  const words = (body.textContent || "").trim().split(/\s+/).length;
  const h1 = body.querySelector("h1"); if (h1 && h1.textContent.trim() === String(title).trim()) h1.remove();
  const host = document.createElement("div"); host.id = "__moonbase_reader"; host.dataset.ov = document.documentElement.style.overflow;
  host.style.cssText = "position:fixed;inset:0;z-index:2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  root.innerHTML = '<style>:host{all:initial}.wrap{position:fixed;inset:0;overflow:auto;background:' + (dark ? "#1b1b1e" : "#faf8f3") + ';color:' + (dark ? "#e8e6e1" : "#26231f") + ';font:19px/1.7 Charter,"Iowan Old Style",Georgia,"Segoe UI",serif}' +
    'article{max-width:680px;margin:0 auto;padding:56px 28px 120px}.site{font:600 13px/1.4 "Segoe UI",system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;opacity:.6}' +
    'h1.t{font:700 36px/1.2 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;margin:10px 0 8px}.meta{font:14px "Segoe UI",system-ui,sans-serif;opacity:.6;margin-bottom:34px}' +
    'img{max-width:100%;height:auto;border-radius:10px}figure{margin:28px 0}figcaption{font-size:14px;opacity:.65}a{color:' + (dark ? "#7cb4ff" : "#0a5bd6") + '}' +
    'h2,h3,h4{font-family:"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;line-height:1.3;margin:1.6em 0 .5em}pre{overflow:auto;padding:14px;border-radius:10px;background:' + (dark ? "#26262a" : "#efebe2") + ';font-size:15px}' +
    'blockquote{margin:1.2em 0;padding-left:18px;border-left:3px solid currentColor;opacity:.85}table{border-collapse:collapse}td,th{border:1px solid rgba(127,127,127,.3);padding:4px 8px}' +
    '.bar{position:fixed;top:14px;right:18px;display:flex;gap:6px}.bar button{font:600 13px "Segoe UI",system-ui,sans-serif;height:34px;padding:0 14px;border-radius:999px;border:1px solid rgba(127,127,127,.3);background:' + (dark ? "#2a2a2e" : "#fff") + ';color:inherit;cursor:pointer}' +
    '</style><div class="wrap"><div class="bar"><button data-s="-1" title="Smaller text">A−</button><button data-s="1" title="Larger text">A+</button><button data-x title="Close the reader view (or click Reader view again)">Close</button></div><article><div class="site"></div><h1 class="t"></h1><div class="meta"></div><div class="body"></div></article></div>';
  root.querySelector(".site").textContent = site;
  root.querySelector(".t").textContent = title;
  root.querySelector(".meta").textContent = Math.max(1, Math.round(words / 230)) + " min read";
  root.querySelector(".body").appendChild(body);
  const wrap = root.querySelector(".wrap"); let fs = 19;
  root.querySelector(".bar").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.hasAttribute("data-x")) { host.remove(); document.documentElement.style.overflow = host.dataset.ov || ""; return; } fs = Math.max(14, Math.min(28, fs + Number(b.dataset.s) * 2)); wrap.style.fontSize = fs + "px"; });
  root.addEventListener("keydown", (e) => { if (e.key === "Escape") { host.remove(); document.documentElement.style.overflow = host.dataset.ov || ""; } });
  document.documentElement.style.overflow = "hidden";
  document.documentElement.appendChild(host);
  wrap.tabIndex = -1; wrap.focus();
  return "on";
})()`;

// picture in picture: the biggest playing (or any) video on the page floats in its own little window; run again, it goes back
const PIP = `(async () => {
  if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return "off"; }
  const vs = [...document.querySelectorAll("video")].filter((v) => v.readyState > 0);
  if (!vs.length) return "none";
  vs.sort((a, b) => (b.paused ? 0 : 1) - (a.paused ? 0 : 1) || b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
  vs[0].disablePictureInPicture = false;
  await vs[0].requestPictureInPicture();
  return "on";
})()`;

module.exports = { isLocal, upgrade, NO_HTTPS, RISKY, markFromInternet, insecurePage, READER, PIP };
