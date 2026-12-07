// Albatross Gluco's mailbox (server.js /box): besides sending each reading to the PC, Gluco leaves the newest reading and the last
// 3 hours on the Albatross server, so the website can show them while the PC is off. Gluco encrypts it (AES-GCM) with a key made from
// the PC's secret Gluco link, and names the mailbox with a hash of that link; the server never sees the link, so it only holds data
// it can't read (in memory, for 2 days).
// This page learns the link from the PC while it is connected (/pc/devices, /pc/shortcuts) and keeps it on this device.
//   glucoBox.remember(link)   glucoBox.read() -> { v, at, arrow, low, high, urgent, unit, hist: [[t, v] ...], box: true } or null
(function () {
  const KEY = "albatross.glucoBox";
  const sha = async (t) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
  const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  const unb64 = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
  function remember(link) {
    const m = /^(https:\/\/[^/]+)\/hook\/(.+?)\/*$/.exec(String(link || ""));
    if (!m) return;
    try { const old = localStorage.getItem(KEY), now = JSON.stringify({ o: m[1], s: m[2] }); if (old !== now) { localStorage.setItem(KEY, now); cache = null; } } catch {}
  }
  const known = () => { try { const c = JSON.parse(localStorage.getItem(KEY) || "null"); return c && c.o && c.s ? c : null; } catch { return null; } };
  let cache = null;                                  // { at: when asked, j } so several parts of the page don't each ask
  async function read() {
    const c = known(); if (!c || !(crypto && crypto.subtle)) return null;
    if (cache && Date.now() - cache.at < 20000) return cache.j;
    let j = null;
    try {
      const id = hex(await sha("albatross-gluco-box-id:" + c.s)).slice(0, 40);
      const r = await fetch(c.o + "/box/" + id, { cache: "no-store" });
      if (r.ok) {
        const [iv, ct] = String((await r.json()).data || "").split(".").map(unb64);
        const key = await crypto.subtle.importKey("raw", await sha("albatross-gluco-box-key:" + c.s), "AES-GCM", false, ["decrypt"]);
        j = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct)));
        if (j && j.v && j.at) { j.got = j.at; j.box = true; } else j = null;
      }
    } catch { j = null; }
    cache = { at: Date.now(), j };
    return j;
  }
  window.glucoBox = { remember, read, known: () => !!known() };
})();
