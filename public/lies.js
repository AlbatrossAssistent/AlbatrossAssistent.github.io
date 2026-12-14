"use strict";
(() => {
  const R = window.LiesRules,
    A = window.LiesArt,
    ai = window.CardAI,
    P = window.PeterRules;
  function make(peter) {
    const host = document.createElement("div"),
      root = host.attachShadow({ mode: "open" });
    host.translate = false;
    root.innerHTML =
      '<link rel="stylesheet" href="lies.css"><main></main><dialog><button data-a="close">×</button><h2></h2><p></p></dialog>';
    const $ = (s) => root.querySelector(s),
      main = $("main"),
      dialog = $("dialog");
    const de = () => document.documentElement.lang === "de",
      t = (a, b) => (de() ? b : a);
    const player = (i) => [t("You", "Du"), "Ada", "Bruno", "Cleo", "Dante", "Ezra", "Faye", "Gustav"][i];
    const category = (c) =>
      ({
        J: t("Jack", "Bube"),
        Q: t("Queen", "Dame"),
        K: t("King", "König"),
      })[c] || c;
    const symbol = (c) => (de() ? { J: "B", Q: "D" }[c] || c : c);
    const escape = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const btn = (a, title, style = "", disabled = false) =>
      `<button data-a="${a}" class="${style}" ${disabled ? "disabled" : ""}>${title}</button>`;
    let g,
      players = 4,
      model = ai.offline,
      pending = false,
      failed = false,
      request,
      called,
      paused = false;
    let gesture = null;
    const preparing = () => peter && g.phase === "draw" && !g.ready;
    const cue = (key) =>
      ({
        grin: t("Grin", "Grinsen"),
        knock: t("Knock", "Klopfen"),
        hesitate: t("Hesitate", "Zögern"),
      })[key];
    const selected = new Set();
    const { full, enter: enterScreen, exit: exitScreen } = window.cardScreen(host, dialog, sync);
    function sync() {
      const b = $('[data-a="screen"]');
      if (b) {
        b.textContent = full() ? t("Window", "Fenster") : t("Fullscreen", "Vollbild");
        b.setAttribute("aria-pressed", String(full()));
      }
    }
    function help() {
      dialog.querySelector("h2").textContent = t("How to play", "Spielregeln");
      dialog.querySelector("p").textContent = t(
        "3–5 players share 32 cards (7 to Ace). From six players we shuffle two Skat decks together. Call 7, 8, 9, 10, Jack, Queen or King. Suits do not matter. You can only get rid of an Ace by bluffing.\n\nThe opener selects a rank and plays one or more cards face down. Play clockwise. Either add any number of cards claiming the same rank, or call Lies! on the previous player. You may bluff with some or all of your cards.\n\nOnly the last play is revealed. A single mismatch means the liar takes the whole pile. Otherwise the challenger takes it. Whoever picks up opens the new round.\n\nOn a final play the next player must believe or challenge. An accepted or truthful final play wins.",
        "3–5 Spieler teilen sich 32 Karten von 7 bis Ass. Ab sechs Spielern werden zwei Skatblätter gemischt. Sagt 7, 8, 9, 10, Bube, Dame oder König an. Die Farbe ist egal. Asse könnt ihr nur durch Bluffen loswerden.\n\nWer eröffnet, wählt einen Kartenwert und legt eine oder mehrere Karten verdeckt ab. Im Uhrzeigersinn legt ihr beliebig viele Karten mit derselben Ansage dazu oder ruft Lüge! gegen den letzten Spieler. Du darfst teilweise oder komplett bluffen.\n\nNur der letzte Zug wird aufgedeckt. Eine falsche Karte reicht und der Lügner nimmt den ganzen Stapel. Sonst nimmt ihn der Zweifler. Wer aufnimmt, eröffnet die neue Runde.\n\nBei den letzten Karten muss der nächste Spieler glauben oder anzweifeln. Wer die letzten Karten ehrlich oder unangefochten ablegt, gewinnt.",
      );
      if (peter)
        dialog.querySelector("p").textContent = t(
          "There are 15 animal pairs and one black cat, Schwarzer Peter. Matching pairs are put aside automatically. On your turn draw one hidden card from the next clockwise player. If it forms a pair it leaves play, otherwise it joins your hand. Empty hands are safe and skipped. The player left with the black cat loses.",
          "Es gibt 15 Tierpaare und einen schwarzen Kater, den Schwarzen Peter. Paare werden automatisch abgelegt. Ziehe eine verdeckte Karte beim nächsten Spieler im Uhrzeigersinn. Passt sie zu einer deiner Karten, legst du das Paar ab. Sonst behältst du sie. Wer keine Karten mehr hat, ist sicher und wird übersprungen. Wer am Ende den Schwarzen Peter hält, verliert.",
        );
      dialog.querySelector("p").textContent +=
        "\n\n" +
        (peter
          ? t(
              "Before someone draws from you, tap a card to lift it. Tap another to swap them, or the same one to lower it. Shuffle as often as you like, then let them draw. A raised card might be a trap!",
              "Bevor jemand bei dir zieht, tippe eine Karte an, um sie anzuheben. Tippe eine andere zum Tauschen an oder dieselbe zum Senken. Mische so oft du willst und lass dann ziehen. Eine angehobene Karte kann eine Falle sein!",
            )
          : t(
              "You can grin, knock or hesitate before playing. Everyone sees the gesture. Even an honest player can act nervous.",
              "Du kannst vor dem Ablegen grinsen, klopfen oder zögern. Alle sehen die Geste. Auch wer ehrlich spielt, kann nervös wirken.",
            ));
      if (!dialog.open) dialog.showModal();
    }
    const title = () => (peter ? "Schwarzer Peter" : t("Lies", "Lügen"));
    const header = () =>
      `<header><strong>♦ ${title()}</strong><nav>${btn("rules", t("Rules", "Regeln"))}${btn("screen", "")}${g ? btn("leave", t("Leave", "Verlassen")) : ""}</nav></header>`;
    const deckText = () =>
      peter
        ? t("15 pairs · One black cat", "15 Paare · Ein schwarzer Kater")
        : players >= 6
          ? t("64 cards · Two Skat decks", "64 Karten · Zwei Skatblätter")
          : t("32 cards · One Skat deck", "32 Karten · Ein Skatblatt");
    function lobby() {
      return `<section class="lobby"><div class="land">${A.valley()}<h1 aria-label="${title()}">${peter ? "Schwarzer<br>Peter" : A.title(de())}</h1></div>
     <div class="setup"><div class="pack">${peter ? A.picture(0) : A.card("A♠", de())}${A.card(null)}${peter ? A.picture(30) : A.card("Q♥", de())}</div>
     <div class="form"><small>${peter ? t("Blind draw", "Verdeckt ziehen") : t("7–King · Aces are bluffs only", "7–König · Asse nur als Bluff")}</small>
     <h2>${t("Set the table", "Tisch vorbereiten")}</h2>
     <div class="settings"><label>${t("Players incl. you", "Spieler inkl. dir")}<select id="players">${Array.from({ length: 6 }, (_, i) => `<option value="${i + 3}" ${players === i + 3 ? "selected" : ""}>${i + 3}</option>`).join("")}</select></label>
     </div>
     <p id="size">${deckText()}</p>${ai.picker()}${btn("start", t("Deal cards →", "Austeilen →"), "gold")}</div></div></section>`;
    }
    function options() {
      return R.claimable
        .map(
          (c) =>
            `<button data-cat="${c}" aria-pressed="${called === c}" title="${category(c)}">${symbol(c)}</button>`,
        )
        .join("");
    }
    const claimText = (c) => c.count + " × " + category(c.category) + (c.gesture ? " · " + cue(c.gesture) : "");
    function scene() {
      const r = g.result,
        last = g.claim,
        final = g.phase === "final",
        mine = g.turn === 0;
      let headline = last ? player(last.seat) + " · " + claimText(last) : t("New round", "Neue Runde");
      let hint = mine
        ? last
          ? t("Continue the claim or challenge the last play.", "Gleich ansagen oder den letzten Zug anzweifeln.")
          : t("Choose a rank and select cards.", "Wähle einen Wert und deine Karten.")
        : player(g.turn) + t(" is thinking…", " überlegt…");
      let actions = "",
        choices = "";
      if (r) {
        headline = r.believed
          ? t("Claim accepted", "Ansage geglaubt")
          : r.lied
            ? t("Bluff caught!", "Bluff erwischt!")
            : t("True claim!", "Ehrlich gespielt!");
        hint = player(r.seat) + " · " + claimText(r);
        if (!r.believed) {
          hint +=
            " · " +
            player(r.loser) +
            (r.loser === 0 ? t(" take ", " nimmst ") : t(" takes ", " nimmt ")) +
            r.taken +
            t(" cards", " Karten");
          if (g.winner === null)
            hint += r.loser ? t(" and opens next.", " und eröffnet.") : t(" and open next.", " und eröffnest.");
        }
        if (g.winner !== null) {
          hint = headline + " · " + hint;
          headline = g.winner === 0 ? t("You win!", "Du gewinnst!") : player(g.winner) + t(" wins!", " gewinnt!");
          actions = btn("again", t("Deal again", "Neu austeilen"), "gold");
        } else actions = btn("next", t("Next round →", "Nächste Runde →"), "gold");
      } else if (failed) {
        hint = t("Model unavailable or invalid move.", "Modell nicht verfügbar oder ungültiger Zug.");
        actions =
          btn("retry", t("Retry", "Erneut versuchen"), "gold") +
          btn("offline", t("Use offline rules", "Offline weiterspielen"));
      } else if (final) {
        hint = mine
          ? t("Last cards! Believe this claim and they win.", "Letzte Karten! Wer jetzt geglaubt wird, gewinnt.")
          : t("Last cards! Waiting for ", "Letzte Karten! Warte auf ") + player(g.turn) + "…";
        if (mine)
          actions =
            btn("challenge", t("Lies!", "Lüge!"), "call") + btn("believe", t("Believe", "Glauben"), "gold");
      } else if (mine) {
        if (!last) choices = '<div class="choices">' + options() + "</div>";
        actions =
          (last ? btn("challenge", t("Lies!", "Lüge!"), "call") : "") +
          btn("play", playLabel(), "gold", !selected.size || !called);
      }
      if (!r && mine && !final && !failed) choices += tellButtons();
      const visible = r?.revealed;
      const pile = visible
        ? visible.map((s) => A.card(s, de())).join("")
        : g.pile.length
          ? A.card(null).repeat(Math.min(4, g.pile.length))
          : "<i>?</i>";
      return `<section class="felt">
     <div class="bar"><small>${t("Round", "Runde")} ${g.round} · ${t("Rank", "Wert")}</small><small>${t("Pile", "Stapel")} ${g.pile.length}</small></div>
     <div class="pile ${visible ? "reveal" : ""}" style="--dx:${last ? Math.round((last.seat / (players - 1) - 0.5) * 60) : 0}cqw;--dy:${last?.seat === 0 ? 22 : -18}vh">${pile}</div>
     <h2>${headline}</h2><p role="status">${hint}</p>${choices}
     <div class="actions">${actions}</div></section>`;
    }
    function tellButtons() {
      return (
        '<div class="tells">' +
        R.gestures
          .map((key) => `<button data-cue="${key}" aria-pressed="${gesture === key}">${cue(key)}</button>`)
          .join("") +
        "</div>"
      );
    }
    function playLabel() {
      return t("Play ", "Ablegen ") + selected.size + (called ? " × " + category(called) : "");
    }
    function portrait(i, expression) {
      const count = g.hands[i].length;
      return `<div data-seat="${i}" class="${expression || ""} ${(g.offering ? g.from : g.turn) === i && g.phase !== "finished" ? "active" : ""}">
        <figure style="--tempo:${1.7 + ((i * 7) % 5) * 0.24}s;--lag:-${i * 0.33}s">${A.face(i, expression)}
        ${count && g.phase !== "finished" ? '<i class="palm left">' + A.hand(i, true) + '</i><i class="palm right">' + A.hand(i, count > 1 && expression !== "knock") + "</i>" : ""}</figure>
        <span>${player(i)}<b>${count}</b></span></div>`;
    }
    function seats() {
      return `<div class="sky">${A.valley()}</div>
      <div class="seats">${g.hands
        .map((_, i) =>
          portrait(
            i,
            i === 0 && gesture
              ? gesture
              : peter
                ? g.from === i
                  ? g.gesture
                  : null
                : g.claim?.seat === i
                  ? g.claim.gesture
                  : null,
          ),
        )
        .join("")}</div>`;
    }
    function peterTable() {
      const r = g.result,
        over = g.phase === "finished",
        mine = g.turn === 0;
      const headline = over
        ? g.loser === 0
          ? t("You have the black cat!", "Du hast den Schwarzen Peter!")
          : player(g.loser) + t(" has the black cat!", " hat den Schwarzen Peter!")
        : mine
          ? t("Draw from ", "Ziehe bei ") + player(g.from)
          : player(g.turn) + t(" draws from ", " zieht bei ") + (g.from ? player(g.from) : t("you", "dir"));
      const result = r
        ? r.seat
          ? player(r.seat) + (r.match ? t(" found a pair", " hat ein Paar") : t(" drew a card", " hat gezogen"))
          : r.match
            ? t("You found a pair", "Du hast ein Paar")
            : t("You drew a card", "Du hast gezogen")
        : t("Starting pairs set aside", "Startpaare abgelegt");
      const prep = preparing();
      const invitation = g.offering
        ? player(g.from) + t(" is arranging cards…", " sortiert die Karten…")
        : prep
          ? t(
              "Tap to lift. Tap another card to swap.",
              "Antippen zum Anheben. Andere Karte zum Tauschen antippen.",
            )
          : "";
      const cards = over
        ? '<div class="last">' + A.picture(30) + "</div>"
        : g.hands[g.from]
            .map(
              (_, i) =>
                `<button data-draw="${i}" class="${i === g.raised ? "lifted" : ""}" aria-label="${(prep ? t("Lift or swap card ", "Karte anheben oder tauschen ") : t("Draw card ", "Karte ziehen ")) + (i + 1) + (i === g.raised ? t(", raised", ", angehoben") : "")}" ${(mine && !g.offering) || prep ? "" : "disabled"}>${A.card(null)}</button>`,
            )
            .join("");
      const hand = g.hands[0]
        .map((id, i) =>
          prep
            ? `<button data-offer="${i}" class="${i === g.raised ? "lifted" : ""}" aria-pressed="${g.raised === i}" aria-label="${t("Lift or swap card ", "Karte anheben oder tauschen ") + (i + 1)}">${A.picture(id)}</button>`
            : A.picture(id),
        )
        .join("");
      const message =
        !hand && !over ? t("Your hand is empty. You’re safe!", "Deine Hand ist leer. Du bist sicher!") : "";
      return `<section class="game">${seats()}
    <section class="felt"><div class="bar"><small>${t("Draw", "Zug")} ${g.round}</small><small>${g.discard.length / 2} / 15 ${t("pairs", "Paare")}</small></div>
    <h2>${headline}</h2>${!over && invitation ? "<p>" + invitation + "</p>" : ""}<div class="draws ${g.shuffles ? "fidget" : ""}">${cards}</div>
    ${prep ? tellButtons() + '<div class="actions">' + btn("mix", t("Hold to shuffle", "Zum Mischen halten")) + btn("offer", t("Let them draw", "Ziehen lassen"), "gold") + "</div>" : ""}
    <div class="outcome" role="status">${r?.card != null ? A.picture(r.card).repeat(r.match ? 2 : 1) : ""}${result}</div>
    ${failed ? "<p>" + t("Model unavailable", "Modell nicht verfügbar") + "</p>" + btn("retry", t("Retry", "Erneut versuchen"), "gold") + btn("offline", t("Use offline rules", "Offline weiterspielen")) : over ? btn("again", t("Deal again", "Neu austeilen"), "gold") : ""}</section>
    <div class="bar"><small>${t("Your hand", "Deine Hand")} · ${g.hands[0].length}</small><small>${escape(model)}</small></div>
    <div class="hand">${hand || message}</div></section>`;
    }
    function table() {
      const mine = g.turn === 0 && g.phase === "play";
      const hand = g.hands[0].slice().sort((a, b) => (a % 8) - (b % 8));
      return `<section class="game">${seats()}
    ${scene()}
    <div class="bar"><small>${t("Your hand", "Deine Hand")} · ${hand.length}</small><small>${escape(model)}</small></div>
    <div class="hand">${hand.map((id) => `<button data-id="${id}" aria-label="${R.label(id)}" aria-pressed="${selected.has(id)}" ${mine ? "" : "disabled"}>${A.card(R.label(id), de())}</button>`).join("")}</div>
    <footer>${g.history
      .slice(-5)
      .reverse()
      .map(
        (c) =>
          `<span>${c.revealed ? player(c.caller) + " → " + player(c.loser) + " +" + c.taken : player(c.seat) + " · " + claimText(c)}</span>`,
      )
      .join("")}</footer>
   </section>`;
    }
    function reach(card) {
      const palms = $(".fingers");
      if (!palms) return;
      const tray = $(".hand"),
        items = tray.children,
        rect = tray.getBoundingClientRect();
      if (!items.length || !rect.width) return;
      const center = (el) => {
        const b = el.getBoundingClientRect();
        return b.left - rect.left + b.width / 2;
      };
      const half = palms.firstElementChild.offsetWidth / 2;
      const clamp = (x) => Math.max(half, Math.min(rect.width - half, x));
      const span = Math.min(rect.width * 0.36, Math.max(half * 1.35, Math.abs(center(items[0]) - rect.width / 2)));
      let left = rect.width / 2 - span,
        right = rect.width / 2 + span;
      if (card) {
        const x = center(card);
        if (x < rect.width / 2) left = Math.min(x, right - 2 * half);
        else right = Math.max(x, left + 2 * half);
      }
      palms.style.setProperty("--left", clamp(left) + "px");
      palms.style.setProperty("--right", clamp(right) + "px");
    }
    const follow = () => reach($('.hand .lifted, .hand [aria-pressed="true"]'));
    new ResizeObserver(follow).observe(host);
    for (const event of ["pointerover", "focusin"])
      root.addEventListener(event, (e) => {
        const card = e.target.closest(".hand button");
        if (card) reach(card);
      });
    function render() {
      const scroll = $(".hand")?.scrollTop || 0;
      main.innerHTML = header() + (g ? (peter ? peterTable() : table()) : lobby());
      sync();
      if (g) {
        $(".hand").scrollTop = scroll;
        if (g.hands[0].length) {
          $(".hand").insertAdjacentHTML(
            "afterend",
            `<div aria-hidden="true" class="fingers ${peter && preparing() && g.shuffles ? "mixing" : ""}"><i>${A.fingers()}</i><i>${A.fingers()}</i></div>`,
          );
          follow();
        }
        return;
      }
      if (de()) $(".brain span").textContent = "KI-Modell";
      ai.mount(root, (m) => (model = m));
    }
    function update() {
      for (const b of root.querySelectorAll("[data-id]"))
        b.setAttribute("aria-pressed", String(selected.has(Number(b.dataset.id))));
      for (const b of root.querySelectorAll("[data-cat]"))
        b.setAttribute("aria-pressed", String(called === b.dataset.cat));
      const b = $('[data-a="play"]');
      b.disabled = !selected.size || !called;
      b.textContent = playLabel();
    }
    function proceed() {
      gesture = null;
      selected.clear();
      called = g.claim?.category;
      failed = false;
      render();
      if (!paused && (g.turn !== 0 || g.offering) && ["play", "final", "draw"].includes(g.phase)) think();
    }
    async function think() {
      if (pending || paused || preparing()) return;
      request = new AbortController();
      const signal = request.signal,
        match = g,
        seat = g.turn;
      pending = true;
      const slow = setTimeout(() => {
        if (!signal.aborted && g === match && pending) {
          const status = $('[role="status"]');
          if (status) {
            status.textContent = t("Waiting for ", "Warte auf ") + model + "… ";
            const switcher = document.createElement("button");
            switcher.dataset.a = "offline";
            switcher.textContent = t("Use offline rules", "Offline weiterspielen");
            status.append(switcher);
          }
        }
      }, 4500);
      try {
        if (g.offering) {
          const [plan] = await Promise.all([
            P.offer(match, model, ai, signal),
            new Promise((resolve) => setTimeout(resolve, 450)),
          ]);
          if (signal.aborted || g !== match) return;
          if (!P.show(g, plan)) throw Error("Invalid offer");
          pending = false;
          proceed();
          return;
        }
        const [move] = await Promise.all([
          (peter ? P : R).decision(match, model, ai, signal),
          new Promise((resolve) => setTimeout(resolve, 950)),
        ]);
        if (signal.aborted || g !== match) return;
        if (peter && !g.from && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
          const picked = $(`[data-draw="${move}"] img`);
          if (picked)
            await picked
              .animate(
                [
                  { transform: "none" },
                  { transform: "translateY(-10px) rotateZ(-8deg)", offset: 0.45 },
                  { transform: "translateY(-55px) rotateZ(9deg) scale(.72)", opacity: 0 },
                ],
                { duration: 480, easing: "ease-in", fill: "forwards" },
              )
              .finished.catch(() => {});
          if (signal.aborted || g !== match) return;
        }
        const ok = peter
          ? P.draw(g, seat, move)
          : move.cards
            ? R.play(g, seat, move.cards, move.category, move.gesture)
            : R.settle(g, seat, move.challenge);
        if (!ok) throw Error();
        pending = false;
        proceed();
      } catch {
        if (!signal.aborted) {
          failed = true;
          pending = false;
          render();
        }
      } finally {
        clearTimeout(slow);
      }
    }
    function pause() {
      stopMixing();
      paused = true;
      request?.abort();
      pending = false;
      dialog.close();
      exitScreen();
    }
    root.addEventListener("change", (e) => {
      if (e.target.id === "players") {
        players = Number(e.target.value);
        $("#size").textContent = deckText();
      }
    });
    // The hand is redrawn on every shuffle, so listen for release outside the replaced button.
    let mixer;
    function stopMixing() {
      clearInterval(mixer);
      window.removeEventListener("pointerup", stopMixing, true);
      window.removeEventListener("pointercancel", stopMixing, true);
      window.removeEventListener("blur", stopMixing);
    }
    root.addEventListener("pointerdown", (e) => {
      if (!e.isPrimary || e.button !== 0 || !e.target.closest('[data-a="mix"]')) return;
      stopMixing();
      window.addEventListener("pointerup", stopMixing, true);
      window.addEventListener("pointercancel", stopMixing, true);
      window.addEventListener("blur", stopMixing);
      mixer = setInterval(() => {
        if (!g || !preparing() || paused || dialog.open || document.hidden) return stopMixing();
        $('[data-a="mix"]')?.click();
      }, 300);
    });
    root.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b || b.disabled) return;
      if (b.dataset.cue) {
        gesture = gesture === b.dataset.cue ? null : b.dataset.cue;
        for (const el of root.querySelectorAll("[data-cue]"))
          el.setAttribute("aria-pressed", String(el.dataset.cue === gesture));
        $('[data-seat="0"]').outerHTML = portrait(0, gesture);
        return;
      }
      if (
        b.dataset.offer !== undefined ||
        b.dataset.a === "mix" ||
        (b.dataset.draw !== undefined && preparing())
      ) {
        const before = g.hands[0].slice();
        const slots = [...root.querySelectorAll("[data-offer]")].map((el) => el.getBoundingClientRect());
        const i = Number(b.dataset.offer ?? b.dataset.draw);
        if (b.dataset.a === "mix") P.mix(g, 0);
        else P.arrange(g, g.raised ?? i, i);
        render();
        const focus = b.dataset.a === "mix" ? $('[data-a="mix"]') : $(`[data-offer="${i}"]`);
        focus?.focus({ preventScroll: true });
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
          for (const el of root.querySelectorAll("[data-offer]")) {
            const j = Number(el.dataset.offer),
              old = slots[before.indexOf(g.hands[0][j])],
              now = el.getBoundingClientRect();
            el.querySelector("img").animate(
              [
                { transform: `translate(${old.left - now.left}px,${old.top - now.top}px) rotateY(25deg)` },
                { transform: "none" },
              ],
              { duration: 320, easing: "ease-out" },
            );
          }
        }
        return;
      }
      if (b.dataset.a === "offer" && preparing()) {
        g.gesture = gesture;
        g.ready = true;
        proceed();
        return;
      }
      if (b.dataset.draw !== undefined) {
        if (P.draw(g, 0, Number(b.dataset.draw))) proceed();
        return;
      }
      if (b.dataset.id !== undefined) {
        const id = Number(b.dataset.id);
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
        update();
        reach(b);
        return;
      }
      if (b.dataset.cat) {
        called = b.dataset.cat;
        update();
        return;
      }
      switch (b.dataset.a) {
        case "screen":
          full() ? exitScreen() : enterScreen();
          break;
        case "rules":
          help();
          break;
        case "close":
          dialog.close();
          break;
        case "start":
        case "again":
          enterScreen();
          g = peter ? P.create(players) : R.create(players);
          proceed();
          break;
        case "leave":
          if (g.phase === "finished" || confirm(t("Leave this match?", "Diese Partie verlassen?"))) {
            request?.abort();
            g = null;
            pending = failed = false;
            selected.clear();
            exitScreen();
            render();
          }
          break;
        case "play":
          if (R.play(g, 0, [...selected], called, gesture)) proceed();
          break;
        case "challenge":
        case "believe":
          if (R.settle(g, 0, b.dataset.a === "challenge")) proceed();
          break;
        case "retry":
          proceed();
          break;
        case "offline":
          request?.abort();
          pending = false;
          model = ai.offline;
          proceed();
          break;
        case "next":
          if (R.next(g)) proceed();
          break;
      }
    });
    window.addEventListener("albatrosslanguage", () => {
      if (host.isConnected) {
        render();
        if (dialog.open) help();
      }
    });
    return {
      pause,
      open(container) {
        container.replaceChildren(host);
        paused = false;
        render();
        if (g && !failed && (g.turn !== 0 || g.offering) && ["play", "final", "draw"].includes(g.phase)) think();
      },
    };
  }
  window.Lies = make(false);
  window.Peter = make(true);
})();
