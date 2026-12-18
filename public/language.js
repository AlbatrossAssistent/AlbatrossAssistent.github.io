"use strict";
// Translate only known interface copy, locally. Keep original strings for live switching.
(() => {
  const key = "albatross.language";
  const roots = new Set(),
    source = new WeakMap();
  const skip =
    'script,style,svg,code,pre,textarea,[contenteditable],[translate="no"],[data-language],.tx,.md,.bubble,.msg,.message,.chat-title,.note-items,.note-title,.note-text,.bm-body,.wa-bubble,.mail-list .who,.mail-list .subj,.mail-read h2,.ml-body,.pc-recap-title,.chat-row .tt b,.hm-recent,.beam-text,#messages,#model,#chatTitle,#inspectName,#feed,#log';
  const attrs = ["placeholder", "title", "aria-label", "alt", "data-tip"];
  let language = "en";
  try {
    if (localStorage.getItem(key) === "de") language = "de";
  } catch {}
  const dict = window.AlbatrossGerman || {};
  function translate(s) {
    if (language !== "de") return s;
    const k = s.trim().replace(/\s+/g, " ");
    let t = Object.hasOwn(dict, k) ? dict[k] : null;
    if (!t && k) {
      const m = k.match(/^(Good morning|Good afternoon|Good evening|Good night)(, .+)$/);
      const game = k.match(
        /^(You|Bot|Friend|Ada|Bruno|Cleo|Dante|Ezra|Faye) (wins? (\d+) cards|wins!|is choosing…)$/,
      );
      if (game)
        t =
          (dict[game[1]] || game[1]) +
          (game[2] === "is choosing…"
            ? " wählt…"
            : (game[1] === "You" ? " gewinnst" : " gewinnt") + (game[3] ? " " + game[3] + " Karten" : "!"));
      if (/^(You \d|Round \d|Tie · |Private table · |\d+ (bot|round)|\d+ Friend|· (Out|\d+ left))/.test(k))
        t =
          t ||
          k
            .replace(/^You /, "Du ")
            .replace(/^Round /, "Runde ")
            .replace(/Pot /, "Topf ")
            .replace(/^Tie · /, "Gleichstand · ")
            .replace("in the pot", "im Topf")
            .replace("Private table", "Privater Tisch")
            .replace(" rounds", " Runden")
            .replace(" bot", " Bot")
            .replace(" Friend", " Freund")
            .replace(" left", " übrig")
            .replace("· Out", "· Raus");
      if (k.includes(" · ") && !t)
        t = k
          .split(" · ")
          .map((s) => (Object.hasOwn(dict, s) ? dict[s] : s))
          .join(" · ");
      if (m) t = (dict[m[1]] || m[1]) + m[2];
    }
    return t ? s.replace(s.trim(), () => t) : s;
  }
  function update(n, attr, raw) {
    if (!raw?.trim()) return;
    const record = source.get(n) || {};
    const prev = record[attr];
    const original = prev?.shown === raw ? prev.original : raw;
    const shown = translate(original);
    if (raw === shown) return;
    record[attr] = { original, shown };
    source.set(n, record);
    if (attr) n.setAttribute(attr, shown);
    else {
      const opt = n.parentElement;
      // an <option> without a value takes its text as its value: fixed to the English text here, so translating it changes nothing
      if (opt?.tagName === "OPTION" && !opt.hasAttribute("value")) opt.value = opt.value;
      n.data = shown;
    }
  }
  function scan(n) {
    if (n.nodeType === 3) {
      if (n.parentElement && !n.parentElement.closest(skip)) update(n, "", n.data);
      return;
    }
    if (n.nodeType === 1) {
      if (n.closest(skip)) {
        if (n.tagName === "TEXTAREA") for (const a of attrs) update(n, a, n.getAttribute(a));
        return;
      }
      for (const a of attrs) update(n, a, n.getAttribute(a));
    }
    for (const child of n.childNodes) scan(child);
  }
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "childList") {
        for (const node of r.addedNodes)
          if (node.isConnected || node.getRootNode() instanceof ShadowRoot) scan(node);
      } else if (r.type === "attributes") {
        if (!r.target.closest(skip) || r.target.tagName === "TEXTAREA")
          update(r.target, r.attributeName, r.target.getAttribute(r.attributeName));
      } else scan(r.target);
    }
  });
  function watch(root) {
    if (language === "de")
      observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: attrs,
      });
  }
  function register(root) {
    roots.add(root);
    watch(root);
    if (language === "de") scan(root);
  }
  function set(value) {
    language = value === "de" ? "de" : "en";
    try {
      localStorage.setItem(key, language);
    } catch {}
    document.documentElement.lang = language;
    observer.disconnect();
    for (const root of roots) {
      root.querySelectorAll("[data-language]").forEach((s) => (s.value = language));
      scan(root);
      watch(root);
    }
    window.dispatchEvent(new Event("albatrosslanguage"));
  }
  window.AlbatrossLanguage = {
    register,
    set,
    translate,
    get code() {
      return language;
    },
  };
  document.documentElement.lang = language;
  document.addEventListener("change", (e) => {
    if (e.target.matches("[data-language]")) set(e.target.value);
  });
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-language]").forEach((s) => (s.value = language));
    register(document.body);
  });
})();
