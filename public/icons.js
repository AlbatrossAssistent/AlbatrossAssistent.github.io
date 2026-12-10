/*
 * Albatross icons: one family of filled glyphs on a 24-unit grid, drawn for Albatross in the spirit of Apple's SF Symbols
 * (solid shapes, round joins, cut-outs instead of outlines). Used on Home (the app icons and quick actions), in the
 * sidebar and in the Settings source list.
 *   AlbatrossIcons.svg(key)  → an <svg> string, or "" for a key without a glyph (the caller keeps its own icon then)
 * The sidebar and Settings buttons get theirs here, once the page has loaded.
 */
(function () {
  "use strict";
  const S = (d) => `<path fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`;
  const E = (d) => `<path fill-rule="evenodd" d="${d}"/>`;
  const G = {
    home: `<path d="M12 3.2 2.8 11a1 1 0 0 0 1.3 1.5l.9-.8V19a2 2 0 0 0 2 2h3v-5.5a2 2 0 0 1 4 0V21h3a2 2 0 0 0 2-2v-7.3l.9.8a1 1 0 0 0 1.3-1.5z"/>`,
    newchat: `<path d="M5 5h8.5l-2 2H5v12h12v-6.5l2-2V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="M18.6 2.9a1.9 1.9 0 0 1 2.7 2.7l-8.4 8.4-3.6.9.9-3.6z"/>`,
    search: E("M10.5 3a7.5 7.5 0 0 1 6 12l4.3 4.3a1.2 1.2 0 0 1-1.7 1.7L14.8 16.7A7.5 7.5 0 1 1 10.5 3zm0 2.4a5.1 5.1 0 1 0 0 10.2 5.1 5.1 0 0 0 0-10.2z"),
    chat: `<path d="M12 3.5c-5 0-9 3.4-9 7.7 0 2.4 1.3 4.6 3.3 6-.2 1.3-.8 2.5-1.7 3.4 1.9 0 3.6-.7 4.9-1.8.8.2 1.6.2 2.5.2 5 0 9-3.4 9-7.8s-4-7.7-9-7.7z"/>`,
    image: E("M5.5 4h13A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11A2.5 2.5 0 0 1 5.5 4zM5 17.6h14l-4.6-6.1-3.5 4.4-2.4-2.9zM8.3 7.4a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z"),
    notes: E("M6.5 3h11A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-13A2.5 2.5 0 0 1 6.5 3zM7.5 7.5v1.8h9V7.5zm0 4v1.8h9v-1.8zm0 4v1.8h5.5v-1.8z"),
    jarvis: `<rect x="2.8" y="10" width="2.4" height="4" rx="1.2"/><rect x="6.8" y="6.8" width="2.4" height="10.4" rx="1.2"/><rect x="10.8" y="3.5" width="2.4" height="17" rx="1.2"/><rect x="14.8" y="6.8" width="2.4" height="10.4" rx="1.2"/><rect x="18.8" y="10" width="2.4" height="4" rx="1.2"/>`,
    list: `<circle cx="5" cy="6.5" r="2.2"/><circle cx="5" cy="12" r="2.2"/><circle cx="5" cy="17.5" r="2.2"/><rect x="9.5" y="5.55" width="11.5" height="1.9" rx=".95"/><rect x="9.5" y="11.05" width="11.5" height="1.9" rx=".95"/><rect x="9.5" y="16.55" width="11.5" height="1.9" rx=".95"/>`,
    codeplayer: S("M8.5 7 3.5 12l5 5M15.5 7l5 5-5 5M13.4 4.5l-2.8 15"),
    beam: `<path d="M21.6 2.4 2.8 9.9a1 1 0 0 0 .1 1.9l6.8 1.9 7-6.1-6.1 7 1.9 6.8a1 1 0 0 0 1.9.1z"/>`,
    whatsapp: `<path d="M9.5 3C5.4 3 2 5.8 2 9.3c0 1.9 1 3.6 2.6 4.8-.2 1-.6 1.9-1.3 2.6 1.5 0 2.8-.5 3.8-1.4.8.2 1.6.3 2.4.3 4.1 0 7.5-2.8 7.5-6.3S13.6 3 9.5 3z"/><path d="M19.2 10.4c.1.4.1.8.1 1.2 0 4.4-4.1 7.9-9.1 8.1 1.3 1 3 1.6 4.8 1.6.7 0 1.3-.1 1.9-.2.8.7 1.9 1.1 3.1 1.1-.6-.6-.9-1.3-1.1-2.1 1.3-1 2.1-2.4 2.1-4 0-2.1-1.4-4-1.8-5.7z"/>`,
    mail: E("M4.5 5h15A2.5 2.5 0 0 1 22 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 16.5v-9A2.5 2.5 0 0 1 4.5 5zM3.9 8.1 12 14l8.1-5.9V6.2L12 12.1 3.9 6.2z"),
    remote: E("M4.5 3.5h15A2.5 2.5 0 0 1 22 6v9.5a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 15.5V6a2.5 2.5 0 0 1 2.5-2.5zm5.8 3.7v8.6l2.2-2.2 1.6 3.4 1.6-.8-1.6-3.3h3.1z") + `<rect x="7.5" y="19.5" width="9" height="2" rx="1"/>`,
    browser: `<g fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.5 3.9 5.5 3.9 9s-1.3 6.5-3.9 9c-2.6-2.5-3.9-5.5-3.9-9S9.4 5.5 12 3z"/></g>`,
    pcfiles: `<path d="M3 7.2A2.2 2.2 0 0 1 5.2 5h4.1c.6 0 1.1.2 1.5.6L12.2 7h6.6A2.2 2.2 0 0 1 21 9.2v8.6a2.2 2.2 0 0 1-2.2 2.2H5.2A2.2 2.2 0 0 1 3 17.8z"/>`,
    hub: `<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="2"/><rect x="13" y="13" width="7.5" height="7.5" rx="2"/>`,
    shortcuts: `<path d="M13.5 2 4.8 13.2c-.4.5 0 1.3.6 1.3h5.6L10 22l8.7-11.2c.4-.5 0-1.3-.6-1.3h-5.6z"/>`,
    monitor: E("M4.5 3.5h15A2.5 2.5 0 0 1 22 6v9.5a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 15.5V6a2.5 2.5 0 0 1 2.5-2.5zM10 7.6v6.3l5.2-3.15z") + `<rect x="7.5" y="19.5" width="9" height="2" rx="1"/>`,
    print: E("M7 3h10v4H7zM5 8h14a3 3 0 0 1 3 3v5a1.5 1.5 0 0 1-1.5 1.5H18V21H6v-3.5H3.5A1.5 1.5 0 0 1 2 16v-5a3 3 0 0 1 3-3zm3 6.5V19h8v-4.5z"),
    pcstatus: E("M12 4a10 10 0 0 1 8.7 15 1 1 0 0 1-.9.5H4.2a1 1 0 0 1-.9-.5A10 10 0 0 1 12 4zm4.2 4.6-5.1 4.5a1.8 1.8 0 1 0 2.4 2.4z"),
    power: S("M12 3v8.5M7.1 6.1a8 8 0 1 0 9.8 0"),
    detect: `<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M3 8V5.5A2.5 2.5 0 0 1 5.5 3H8M16 3h2.5A2.5 2.5 0 0 1 21 5.5V8M21 16v2.5a2.5 2.5 0 0 1-2.5 2.5H16M8 21H5.5A2.5 2.5 0 0 1 3 18.5V16"/><circle cx="12" cy="9.8" r="2.6"/><path d="M7.4 17.2c.6-2.3 2.4-3.6 4.6-3.6s4 1.3 4.6 3.6z"/>`,
    range: E("M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 0 1 0-19zm0 2.3a7.2 7.2 0 1 0 0 14.4 7.2 7.2 0 0 0 0-14.4zm0 2.6a4.6 4.6 0 1 1 0 9.2 4.6 4.6 0 0 1 0-9.2zm0 2.4a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z") + `<circle cx="12" cy="12" r="1.1"/>`,
    aigames: E("M7.5 6h9a5.5 5.5 0 0 1 5.3 7l-1 3.6a2.6 2.6 0 0 1-4.5 1L14.6 16H9.4l-1.7 1.6a2.6 2.6 0 0 1-4.5-1l-1-3.6A5.5 5.5 0 0 1 7.5 6zM7.2 8.6v1.8H5.4v1.8h1.8V14H9v-1.8h1.8v-1.8H9V8.6zm8.6.4a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zm-1.9 2.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z"),
    connect: S("M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1-1"),
    guest: `<circle cx="9" cy="8" r="3.6"/><path d="M2.5 19.5c.5-3.6 3.1-5.8 6.5-5.8s6 2.2 6.5 5.8a1 1 0 0 1-1 1.1h-11a1 1 0 0 1-1-1.1z"/><circle cx="17" cy="8.6" r="2.8"/><path d="M16.9 13.2c2.7.1 4.4 2 4.8 4.9a1 1 0 0 1-1 1.1h-3.2c-.2-2.4-1.2-4.4-2.8-5.7.7-.2 1.4-.3 2.2-.3z"/>`,
    settings: E("M19.34 9.07 21.91 9.58 21.91 14.42 19.34 14.93 19.26 15.12 20.72 17.29 17.29 20.72 15.12 19.26 14.93 19.34 14.42 21.91 9.58 21.91 9.07 19.34 8.88 19.26 6.71 20.72 3.28 17.29 4.74 15.12 4.66 14.93 2.09 14.42 2.09 9.58 4.66 9.07 4.74 8.88 3.28 6.71 6.71 3.28 8.88 4.74 9.07 4.66 9.58 2.09 14.42 2.09 14.93 4.66 15.12 4.74 17.29 3.28 20.72 6.71 19.26 8.88ZM15.3 12a3.3 3.3 0 1 0-6.6 0 3.3 3.3 0 1 0 6.6 0z"),
    install: `<path d="M12 2.8a1.2 1.2 0 0 1 1.2 1.2v8.6l2.9-2.9a1.2 1.2 0 0 1 1.7 1.7l-5 5a1.2 1.2 0 0 1-1.6 0l-5-5a1.2 1.2 0 0 1 1.7-1.7l2.9 2.9V4A1.2 1.2 0 0 1 12 2.8z"/><path d="M4 15.5a1.2 1.2 0 0 1 1.2 1.2v1.6c0 .4.3.7.7.7h12.2c.4 0 .7-.3.7-.7v-1.6a1.2 1.2 0 0 1 2.4 0v1.6a3.1 3.1 0 0 1-3.1 3.1H5.9a3.1 3.1 0 0 1-3.1-3.1v-1.6A1.2 1.2 0 0 1 4 15.5z"/>`,
    host: E("M5 3h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm1.5 3v2h2V6zM5 13h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2zm1.5 3v2h2v-2z"),
    phone: E("M8 2h8a2.5 2.5 0 0 1 2.5 2.5v15A2.5 2.5 0 0 1 16 22H8a2.5 2.5 0 0 1-2.5-2.5v-15A2.5 2.5 0 0 1 8 2zm2.5 16.5V20h3v-1.5z"),
    account: `<circle cx="12" cy="8" r="4.2"/><path d="M4 20.2c.6-4 3.8-6.6 8-6.6s7.4 2.6 8 6.6a1 1 0 0 1-1 1.2H5a1 1 0 0 1-1-1.2z"/>`,
    tools: `<path d="M20.6 6.4a5.5 5.5 0 0 1-7.2 6.9l-7 7a2.1 2.1 0 0 1-3-3l7-7a5.5 5.5 0 0 1 6.9-7.2l-3.4 3.4.6 2.7 2.7.6z"/>`,
    model: E("M8.5 5h7A3.5 3.5 0 0 1 19 8.5v7a3.5 3.5 0 0 1-3.5 3.5h-7A3.5 3.5 0 0 1 5 15.5v-7A3.5 3.5 0 0 1 8.5 5zm1 4.5v5h5v-5z") + `<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>`,
    models: `<path d="M12 2.5 21.5 7.6 12 12.7 2.5 7.6z"/><path d="M4.6 11.2 12 15.2l7.4-4 2.1 1.1-9.5 5.1-9.5-5.1z"/><path d="M4.6 15.4 12 19.4l7.4-4 2.1 1.1L12 21.6l-9.5-5.1z"/>`,
    appearance: E("M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 0 1 0-19zm0 2.3v14.4a7.2 7.2 0 0 0 0-14.4z"),
    sound: `<path d="M3.5 9.2h3.3L11.6 5c.6-.5 1.4-.1 1.4.7v12.6c0 .8-.8 1.2-1.4.7l-4.8-4.2H3.5A1.5 1.5 0 0 1 2 13.3v-2.6a1.5 1.5 0 0 1 1.5-1.5z"/>` + S("M16 8.5a5 5 0 0 1 0 7M18.8 5.7a9 9 0 0 1 0 12.6"),
    data: `<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 8.3c1.6 1.4 4.6 2.2 8 2.2s6.4-.8 8-2.2v3.4c0 1.7-3.6 3-8 3s-8-1.3-8-3z"/><path d="M4 14.5c1.6 1.4 4.6 2.2 8 2.2s6.4-.8 8-2.2v3.9c0 1.7-3.6 3.1-8 3.1s-8-1.4-8-3.1z"/>`,
    help: E("M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 0 1 0-19zm-.1 13.3a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm.2-9.6c-2 0-3.5 1.2-3.7 3a1 1 0 0 0 2 .3c.1-.8.8-1.3 1.7-1.3 1 0 1.7.6 1.7 1.4 0 .7-.4 1.1-1.3 1.6-1 .6-1.6 1.3-1.6 2.5v.3a1 1 0 0 0 2 0v-.3c0-.5.3-.8 1-1.2 1.1-.7 1.9-1.5 1.9-2.9 0-2-1.6-3.4-3.7-3.4z"),
  };
  G.image2 = G.image; G.talk = G.jarvis; G.connection = G.connect;
  const svg = (k) => (G[k] ? `<svg class="i gi" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${G[k]}</svg>` : "");
  window.AlbatrossIcons = { svg, has: (k) => !!G[k] };

  // the sidebar's buttons and the Settings source list
  const SIDE = { goHome: "home", newChat: "newchat", goJarvis: "jarvis", goNotes: "notes", goMail: "mail", goHub: "hub", goMonitor: "monitor",
    goShortcuts: "shortcuts", goAigames: "aigames", goRemote: "remote", goHost: "host", goList: "list", goTools: "hub", openSettings: "settings" };
  const TABS = { connection: ["connect", "#0A84FF"], phone: ["phone", "#FF9500"], account: ["account", "#5856D6"], chat: ["chat", "#34C759"], image: ["image", "#FF2D55"],
    tools: ["tools", "#8E8E93"], model: ["model", "#AF52DE"], models: ["models", "#5E5CE6"], appearance: ["appearance", "#3A3A3C"], sound: ["sound", "#FF3B30"],
    data: ["data", "#30B0C7"], help: ["help", "#32ADE6"] };
  function apply() {
    for (const [id, k] of Object.entries(SIDE)) {
      const b = document.getElementById(id), old = b && b.querySelector(":scope > svg");
      if (old && !old.classList.contains("gi")) old.outerHTML = svg(k);
    }
    const search = document.querySelector("#sidebar .search > svg");
    if (search && !search.classList.contains("gi")) search.outerHTML = svg("search");
    for (const b of document.querySelectorAll(".tabs button[data-tab]")) {
      const t = TABS[b.dataset.tab]; if (!t || b.querySelector(".tab-ic")) continue;
      const s = document.createElement("span"); s.className = "tab-ic"; s.style.setProperty("--c", t[1]); s.innerHTML = svg(t[0]);
      b.prepend(s);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply); else apply();
})();
