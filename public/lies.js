"use strict";
(() => {
  const R = window.LiesRules,
    ai = window.CardAI;
  const host = document.createElement("div"),
    root = host.attachShadow({ mode: "open" });
  root.innerHTML =
    '<link rel="stylesheet" href="lies.css"><main></main><dialog><button data-a="close">×</button><h2></h2><p></p></dialog>';
  const main = root.querySelector("main"),
    dialog = root.querySelector("dialog");
  const de = () => document.documentElement.lang === "de",
    t = (a, b) => (de() ? b : a);
  host.translate = false;
  let g,
    bots = 3,
    model = ai.offline,
    pending = false,
    failed = false,
    request,
    selected = new Set();
  const player = (i) => [t("You", "Du"), "Ada", "Bruno", "Cleo", "Dante", "Ezra", "Faye"][i];
  const button = (a, title, style = "", disabled = false) =>
    `<button data-a="${a}" class="${style}" ${disabled ? "disabled" : ""}>${title}</button>`;
  const escape = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  function card(text, id) {
    const suit = text.slice(-1),
      rank = text.slice(0, -1);
    const inner = `<b>${rank}</b><span>${suit}</span><b>${rank}</b>`,
      cl = "face " + ("♥♦".includes(suit) ? "red" : "");
    if (id == null) return `<div class="${cl}">${inner}</div>`;
    return `<button data-id="${id}" aria-label="${text}" aria-pressed="${selected.has(id)}" class="${cl}" ${g.phase !== "play" || g.turn !== 0 || pending ? "disabled" : ""}>${inner}</button>`;
  }
  const back = () => '<div class="back" aria-hidden="true"><i>✦</i></div>';
  function header() {
    return `<header><strong>♠ &nbsp; ${t("Lies", "Lügen")}</strong><div>${button("rules", t("How to play", "Spielregeln"))}${g ? button("leave", t("Leave", "Verlassen")) : ""}</div></header>`;
  }
  function home() {
    return `<div class="poster"><section><small>${t("A game of bluff", "Ein Bluffspiel")}</small>
   <h1>${t("Lies", "Lügen")}<span>.</span></h1>
   <p>${t("Play face down. Tell a convincing story. Get rid of every card before someone calls your bluff.", "Lege verdeckt ab. Bluffe überzeugend. Werde alle Karten los, bevor jemand dich erwischt.")}</p>
   <label>${t("AI opponents", "KI-Gegner")}<select id="bots">${Array.from({ length: 6 }, (_, i) => `<option value="${i + 1}" ${bots === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label>
   ${ai.picker()}${button("start", t("Deal cards →", "Austeilen →"), "gold")}</section>
   <div class="fan" aria-hidden="true">${card("A♠")}${back()}${card("Q♥")}</div></div>`;
  }
  function help() {
    dialog.querySelector("h2").textContent = t("How to play", "Spielregeln");
    dialog.querySelector("p").textContent = t(
      "All 52 cards are dealt. A random player starts at Ace. The required rank advances every turn through 2–10, J, Q, K, then Ace again.\n\nPlay 1–4 cards face down. You claim they all match the required rank. You can lie, even if you hold a match.\n\nCall Lies! to reveal just the latest play. If any card is wrong, the liar takes the entire pile. Otherwise the challenger takes it. If everyone passes, the cards stay hidden. You get first refusal on AI claims, then bots get a chance clockwise.\n\nThe next seat always plays next. Empty your hand and survive the last challenge to win.",
      "Alle 52 Karten werden verteilt. Ein zufälliger Spieler beginnt mit Ass. Der Wert geht nach jedem Zug weiter über 2–10, Bube, Dame, König und wieder Ass.\n\nLege 1–4 Karten verdeckt ab. Du behauptest, alle hätten den geforderten Wert. Du darfst jederzeit lügen.\n\nMit Lüge! deckst du den letzten Zug auf. Ist eine Karte falsch, nimmt der Lügner den ganzen Stapel. Sonst nimmt ihn der Zweifler. Passen alle, bleiben die Karten verdeckt. Bei KI-Zügen darfst du zuerst zweifeln, dann folgen die Bots im Uhrzeigersinn.\n\nDanach spielt der nächste Platz. Wer keine Karten mehr hat und die letzte Prüfung besteht, gewinnt.",
    );
    if (!dialog.open) dialog.showModal();
  }
  function display() {
    main.innerHTML = header() + (g ? table() : home());
    if (!g) {
      if (de()) main.querySelector(".brain span").textContent = "KI-Modell";
      ai.mount(root, (m) => (model = m));
    }
  }
  function table() {
    const r = g.result,
      claim = g.claim,
      rank = R.ranks[g.rank],
      mine = g.turn === 0;
    let headline = mine ? t("Your turn", "Du bist dran") : player(g.turn) + t(" is choosing…", " wählt…");
    let description = t("Select 1–4 cards. Bluff if you need to.", "Wähle 1–4 Karten. Bluffe, wenn nötig.");
    let actions = mine
      ? button("play", t("Claim ", "Ansagen ") + selected.size + " × " + rank, "gold", !selected.size)
      : "";
    if (!mine) description = t("The other hands stay private.", "Die anderen Hände bleiben geheim.");
    if (claim) {
      headline =
        player(g.turn) + (mine ? t(" claim ", " sagst ") : t(" claims ", " sagt ")) + claim.count + " × " + rank;
      description = pending
        ? t("Checking for challenges…", "Warte auf Einsprüche…")
        : t("Trust the claim or turn the cards over?", "Glaubst du das oder deckst du auf?");
      actions = pending
        ? ""
        : button("challenge", t("Lies!", "Lüge!"), "redBtn") + button("pass", t("Pass", "Passen"));
    }
    if (r) {
      headline =
        r.caller === null
          ? t("Nobody challenged", "Niemand zweifelt")
          : player(r.caller) +
            t(" challenged · ", " zweifelt · ") +
            (r.lied ? t("Bluff caught", "Bluff erkannt") : t("True claim", "Wahrheit"));
      description =
        r.caller === null
          ? t("The pile stays face down.", "Der Stapel bleibt verdeckt.")
          : player(r.loser) +
            (r.loser === 0 ? t(" take ", " nimmst ") : t(" takes ", " nimmt ")) +
            r.taken +
            t(" cards.", " Karten.");
      actions = button("next", t("Next turn →", "Weiter →"), "gold");
      if (g.winner !== null) {
        description = headline + " · " + description;
        headline = g.winner === 0 ? t("You win!", "Du gewinnst!") : player(g.winner) + t(" wins!", " gewinnt!");
        actions = button("again", t("Deal again", "Neu austeilen"), "gold");
      }
    }
    if (failed) {
      description = t("Model unavailable or invalid move.", "Modell nicht verfügbar oder ungültiger Zug.");
      actions =
        button("retry", t("Retry", "Erneut versuchen"), "gold") +
        button("offline", t("Use offline rules", "Offline weiterspielen"));
    }
    const faces = r?.revealed?.map((x) => card(x)).join("");
    const hand = g.hands[0].slice().sort((a, b) => (a % 13) - (b % 13) || a - b);
    return `<div class="bar"><small>${t("Turn", "Zug")} ${g.round} · ${t("Pile", "Stapel")} ${g.pile.length}</small><small>${escape(model)}</small></div>
   <div class="seats">${g.hands.map((h, i) => `<div class="${g.turn === i ? "active" : ""}">${player(i)} <b>${h.length}</b></div>`).join("")}</div>
   <section class="felt"><div class="ranks">${R.ranks.map((x) => `<b class="${x === rank ? "now" : ""}">${x}</b>`).join("")}</div>
   <div class="center"><div><small>${t("Claim", "Ansage")}</small><strong>${rank}</strong></div><div class="stack ${faces ? "reveal" : ""}">${faces || back().repeat(Math.min(4, g.pile.length)) || "<i>♠</i>"}</div></div>
   <div role="status"><h2>${headline}</h2><p>${description}</p></div><div class="actions">${actions}</div></section>
   <div class="bar"><small>${t("Your hand", "Deine Hand")} · ${hand.length}</small><small>${selected.size} / 4</small></div>
   <div class="hand">${hand.map((id) => card(R.label(id), id)).join("")}</div>
   <div class="log">${g.history
     .slice(-4)
     .reverse()
     .map(
       (e) =>
         `<div>${player(e.seat)} · ${e.count} × ${e.rank} &nbsp; ${e.caller === null ? t("Passed", "Gepasst") : e.revealed.join(" ") + " → " + player(e.loser) + " +" + e.taken}</div>`,
     )
     .join("")}</div>`;
  }
  async function think() {
    if (pending || !g || g.winner !== null) return;
    const match = g,
      seat = g.turn;
    request = new AbortController();
    const signal = request.signal;
    pending = true;
    failed = false;
    display();
    try {
      if (model === ai.offline) await new Promise((r) => setTimeout(r, 450));
      if (signal.aborted) return;
      if (match.phase === "play") {
        const cards = await R.decision(match, seat, model, ai, signal);
        if (signal.aborted) return;
        if (!R.play(match, seat, cards)) throw Error();
      } else {
        let caller = null;
        for (let n = 1; n < match.hands.length; n++) {
          const other = (seat + n) % match.hands.length;
          if (other && (await R.decision(match, other, model, ai, signal))) {
            caller = other;
            break;
          }
          if (signal.aborted) return;
        }
        if (signal.aborted) return;
        R.settle(match, caller);
      }
    } catch {
      if (!signal.aborted) failed = true;
    } finally {
      if (!signal.aborted) {
        pending = false;
        display();
      }
    }
  }
  function proceed() {
    selected.clear();
    if (g.phase === "play" && g.turn !== 0) think();
    else display();
  }
  root.addEventListener("change", (e) => {
    if (e.target.id === "bots") bots = Number(e.target.value);
  });
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    if (b.dataset.id !== undefined) {
      const id = Number(b.dataset.id);
      if (selected.has(id)) selected.delete(id);
      else if (selected.size < 4) selected.add(id);
      display();
      root.querySelector('[data-id="' + id + '"]')?.focus({ preventScroll: true });
      return;
    }
    switch (b.dataset.a) {
      case "start":
      case "again":
        g = R.create(bots);
        proceed();
        break;
      case "leave":
        if (g.winner !== null || confirm(t("Leave this match?", "Diese Partie verlassen?"))) {
          request?.abort();
          g = null;
          pending = failed = false;
          selected.clear();
          display();
        }
        break;
      case "rules":
        help();
        break;
      case "close":
        dialog.close();
        break;
      case "play":
        if (R.play(g, 0, [...selected])) {
          selected.clear();
          think();
        }
        break;
      case "challenge":
        R.settle(g, 0);
        display();
        break;
      case "pass":
      case "retry":
        think();
        break;
      case "offline":
        model = ai.offline;
        think();
        break;
      case "next":
        if (R.next(g)) proceed();
        break;
    }
  });
  window.addEventListener("albatrosslanguage", () => {
    if (host.isConnected) {
      display();
      if (dialog.open) help();
    }
  });
  window.Lies = {
    open(container) {
      container.replaceChildren(host);
      display();
    },
  };
})();
