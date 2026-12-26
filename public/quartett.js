"use strict";
(() => {
  // Static ink-and-paper caricatures. No party insignia or historical artwork.
  function portrait(header) {
    const p = header.portrait,
      ink = "#20232c",
      paper = "#fff0cb",
      fill = ["#ffce99", "#eab17b", "#cb8953", "#a25b3c", "#80432e"][p.skin],
      shadow = ["#d88060", "#c06c4e", "#a35736", "#723d33", "#512d2d"][p.skin],
      hair = { black: ink, gray: "#656467", white: "#eee0bb" }[p.hair],
      bg = ["#ec8260", "#f3bd56", "#81b7b0", "#a69fca", "#e5989d"][p.ink],
      wide = { thin: 0.82, round: 1.1, square: 1.04, long: 0.92, pear: 1.06 }[p.shape],
      jaw = {
        thin: "Q60 119 35 83",
        round: "C94 116 26 116 25 77",
        square: "L92 98 Q60 105 27 98 L25 77",
        long: "L85 96 Q60 118 36 96 L27 78",
        pear: "C113 114 7 110 26 78",
      }[p.shape];
    const head = "M25 77 Q13 20 60 19 Q106 19 95 78 " + jaw + "Z";
    const styles = {
      bald: "M25 71 Q13 48 29 32 L32 53 L29 66 Z M90 34 Q104 43 94 69 L89 54 Z",
      part: "M22 63 Q5 29 39 19 Q63 5 97 25 L98 59 L87 33 L40 29 L68 27 Q34 48 26 67Z",
      slick: "M22 66 Q5 37 26 18 L14 11 Q40 19 67 10 L104 14 L93 20 Q105 41 96 62 L87 32 Q68 27 39 32 L29 39Z",
      wings:
        "M23 70 Q19 50 10 47 L19 44 L7 33 L23 35 L14 25 L37 21 L32 43 Z M96 68 L111 34 L99 36 L108 18 L87 22 L88 44Z",
      sweep: "M22 65 Q0 32 19 24 L9 16 Q35 22 58 10 Q101 -3 108 30 L97 60 L86 31 Q66 52 33 37Z",
      crop: "M22 59 L18 37 L25 25 Q55 3 91 23 L101 36 L97 61 L87 38 Q60 28 34 39Z",
      wave: "M20 64 Q17 51 9 44 Q3 30 26 27 Q13 9 51 7 Q101 1 101 26 L97 63 L85 36 Q53 50 30 37Z",
      curls:
        "M23 65 Q1 57 13 40 Q-1 27 21 22 Q19 5 41 13 Q50 -1 64 10 Q87 -1 90 19 Q113 16 104 38 Q117 55 96 62 L86 36 Q74 45 63 36 Q46 47 35 36Z",
      cap: "M17 51 L20 19 Q61 3 100 19 L103 52 Q68 30 17 51Z",
      leopard: "M17 45 L14 19 Q54 1 104 17 L104 45 Q59 36 17 45Z",
      crown: "M22 60 L13 32 L105 34 L96 63 L88 37 L32 36Z",
    };
    const hat = p.cut === "leopard" || p.cut === "cap";
    const brow = p.detail === "brows" ? 9 : 4 + (p.ink % 3);
    const features = [1, -1]
      .map(
        (side) => `<g transform="translate(60 0) scale(${side} 1)">
      <ellipse cx="36" cy="65" rx="8" ry="11" fill="${fill}" stroke="${ink}" stroke-width="2"/>
      <path d="M37 68q4-6 0-8" fill="none" stroke="${shadow}" stroke-width="3"/>
    </g>`,
      )
      .join("");
    const eyes = [1, -1]
      .map(
        (side) => `<g transform="translate(60 0) scale(${side} 1)">
      <path d="M5 61Q18 49 29 58Q19 70 5 61" fill="${paper}"/>
      <ellipse cx="${14 + side * p.tilt * 0.45}" cy="60" rx="3.1" ry="4" fill="${ink}"/>
      <path d="M7 64Q17 72 26 63" fill="none" stroke="${shadow}" stroke-width="2"/>
      <path d="M5 54L28 ${p.ink === 3 ? 55 : 48} L32 ${p.ink === 3 ? 51 : 44} Q17 ${49 - brow} 5 ${54 - brow}Z" fill="${p.detail === "brows" ? ink : hair}"/>
      ${["round", "square", "shades"].includes(p.detail) ? `<rect x="3" y="51" width="31" height="19" rx="${p.detail === "round" ? 10 : 5}" fill="${p.detail === "shades" ? ink : "#f4e3bf33"}" stroke="${ink}" stroke-width="3"/><path d="M20 53l-9 13M24 53l-7 11" stroke="white" opacity=".39" stroke-width="2"/><path d="M0 56h4M34 55h5" stroke="${ink}" stroke-width="3"/>` : ""}
    </g>`,
      )
      .join("");
    const moustache = {
      none: "",
      pencil: "M42 81 Q58 73 79 82 Q56 78 42 83",
      brush: "M36 87 Q42 69 60 76 Q79 70 84 87 L68 84 L61 80 L54 85Z",
      square: "M53 74h14v9H53Z",
    }[p.moustache];
    return `<svg class="print" style="background:${bg}" viewBox="0 0 120 132" aria-hidden="true">
      <path fill="${bg}" d="M0 0h120v132H0Z"/><circle fill="${paper}" opacity=".49" cx="60" cy="60" r="52"/>
      <path fill="${ink}" d="M0 132L6 115L45 100H75L114 115L120 132Z"/>
      <path fill="${paper}" d="M32 107L60 148L88 107L60 101Z"/>
      <path fill="${bg}" d="M50 114H70L64 122L70 133H50L56 122Z"/>
      <path fill="#ffffff38" d="M36 102L48 132L22 118L31 116L23 110ZM84 102L72 132L98 118L89 116L97 110Z"/>
      <g transform="translate(60 62) rotate(${p.tilt}) scale(${wide} 1) translate(-60 -62)">
      ${features}<path d="${head}" fill="${fill}" stroke="${ink}" stroke-width="2.5"/>
      <path fill="${shadow}" d="M80 27Q105 52 86 90Q70 106 48 99Q90 90 78 73L89 63Z"/>
      <path d="M45 42Q62 39 75 43M49 46Q61 44 69 46" opacity=".55" fill="none" stroke="${shadow}" stroke-width="1.5"/>
      <path d="${styles[p.cut]}" fill="${hat ? "#c89850" : hair}" stroke="${ink}" stroke-width="2"/>
      ${p.cut === "leopard" ? Array.from({ length: 15 }, (_, i) => `<ellipse cx="${22 + i * 5.2}" cy="${20 + ((i * 9) % 16)}" rx="3" ry="4" fill="${ink}"/>`).join("") : ""}
      ${p.cut === "cap" ? '<path d="M22 24h76M22 31h76M22 38h76" stroke="#48384b" stroke-width="4"/>' : ""}
      ${p.cut === "crown" ? '<path d="M22 33L14 10L40 23L60 3L79 22L103 10L99 37Z" stroke="#20232c" stroke-width="2" fill="#fdc54d"/><circle fill="#b54739" cx="60" cy="24" r="5"/>' : ""}
      ${eyes}
      <path fill="${shadow}" d="M58 54L${47 + p.ink} 73L67 77L73 72Z"/>
      <path d="M57 55L${47 + p.ink} 72L63 75" stroke="${ink}" stroke-width="2" fill="${fill}"/>
      <path d="M44 ${86 + p.ink}Q57 ${79 + p.ink * 2} 76 86" stroke-width="2.5" stroke="${ink}" fill="none"/>
      <path d="M51 92Q61 94 69 91" stroke-width="2" stroke="${shadow}" fill="none"/>
      <path d="${moustache}" fill="${hair}"/>${p.detail === "mole" ? '<circle cx="71" cy="90" r="2" fill="#20232c"/>' : ""}
      </g></svg>`;
  }
  const escape = (value) =>
    String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const rules = window.QuartettRules;
  const host = document.createElement("div"),
    root = host.attachShadow({ mode: "open" });
  root.innerHTML =
    '<link rel="stylesheet" href="quartett.css"><main></main><dialog aria-labelledby="help"><button data-do="close" class="cross" aria-label="Close">×</button><small>Field guide</small><h2 id="help">How to play</h2><div></div></dialog>';
  const german = () => window.AlbatrossLanguage?.code === "de";
  window.AlbatrossLanguage?.register(root);
  window.addEventListener("albatrosslanguage", () => {
    if (deck) {
      render();
      if (dialog.open) help();
    }
  });
  const main = root.querySelector("main"),
    dialog = root.querySelector("dialog");
  function screenLabel() {
    return screen.full() ? (german() ? "Fenster" : "Window") : german() ? "Vollbild" : "Fullscreen";
  }
  const screen = window.cardScreen(host, dialog, () => {
    const b = main.querySelector('[data-do="screen"]');
    if (b) b.textContent = screenLabel();
  });
  const remote = "wss://burrow-72h3.onrender.com/quartett",
    web = "https://albatrossassistent.github.io/public/quartett.html";
  const standalone = document.querySelector("[data-quartett-page]");
  const local = standalone && location.hostname === "127.0.0.1" && location.search === "?local";
  let deck,
    loading,
    game,
    state,
    socket,
    invite,
    notice = "",
    botTimer,
    limit = 32,
    bots = 1,
    difficulty = "normal",
    model = CardAI.offline,
    request,
    failed = false,
    busy = false;
  const num = (n) => String(n).padStart(2, "0");
  const action = (key, text, cl = "") => `<button class="${cl}" data-do="${key}">${text}</button>`;
  const cap = () => (limit ? limit + " rounds" : "Full deck");
  const stamp =
    '<div class="brand"><i>Q</i><div>Despots &amp; Tyrants<small>Quartett · Political satire</small></div></div>';
  function help() {
    dialog.querySelector("div").innerHTML = german()
      ? `<p>Spiele gegen 1–6 Bots oder einen Freund. Die 32 Karten werden möglichst gleich verteilt. Wer beginnt, entscheidet das Los. Wähle eine Zeile deiner obersten Karte. Pfeile zeigen, ob die höhere oder niedrigere Zahl gewinnt.</p>
    <p>Alle decken eine Karte auf. Der beste Wert gewinnt alle aufgedeckten Karten und den Pot. Wer gewinnt, ist am Zug. Bei Gleichstand an der Spitze wandern alle Karten in den Pot. Wähle dann eine andere Kategorie. Wer keine Karten mehr hat, scheidet aus. Falls nötig, ist der nächste Spieler an der Reihe.</p>
    <p>Wer zuletzt übrig ist, erhält den Pot. Sind alle Stapel leer, endet die Partie unentschieden. Beim Rundenlimit zählt der größte Stapel ohne Pot. Bei Gleichstand gibt es keinen Sieger.</p>
    <p>Lokale KI wählt anhand der eigenen Karte. Normal zeigt ihr Durchschnittswerte, Schwer die Anzahl schwächerer Karten. Offline wählt Leicht zufällig. Normal wählt manchmal die stärkste Kategorie. Schwer vergleicht dafür die eigene Karte mit dem gesamten Kartensatz. Einladungen verfallen nach 15 Minuten Inaktivität.</p>
    <h3>Fakten und Satire</h3><p>Skrupellosigkeit ist eine erfundene Wertung. Die Opferzahl bezieht sich auf das jeweils genannte Ereignis oder den Zeitraum. Sie ist keine persönliche Gesamtbilanz. Zahlen und Schätzungen sind unterschiedlich gut belegt. Bei Spannweiten zählt der untere Wert. Weniger Tote gewinnen.</p>
    <p>Amtsdauer und Alter beziehen sich auf einen ausgewählten Machtzeitraum nach <a href="${deck.source}" target="_blank" rel="noopener noreferrer">Archigos 2.9</a>. Geburtsdaten können umstritten sein. ≈ kennzeichnet ungefähre Jahresangaben. Beim Geburtsdatum gewinnt das frühere Datum.</p>`
      : `<p>Play against 1–6 bots or one friend. The 32 cards are divided as evenly as possible, with a random starting seat for any extras. The starting player is chosen at random. On your turn, pick a row on your top card. Follow the arrows. Younger takeover age, fewer deaths and earlier birth dates win.</p>
    <p>Everyone with cards reveals one. The best score takes all revealed cards and the pot, then chooses next. A tie for best sends every revealed card to the pot. Pick a different stat next time. The chooser stays the same unless out of cards, when the next remaining player chooses.</p>
    <p>Empty piles drop out. The last player takes any pot. If everyone runs out, it’s a draw. At the round limit the biggest pile wins, tied leaders draw and the pot stays unclaimed.</p>
    <p>Local AI chooses a category using its own card. Normal adds deck averages and Hard adds matchup counts. With offline rules, Easy picks randomly. Normal sometimes chooses its strongest percentile. Hard always does. Bots never see your hidden card. Friend matches require an internet connection. Keep the table open. An idle room closes after 15 minutes.</p>
    <h3>Facts and fiction</h3><p>Ruthlessness is an invented satire score. Each death figure covers the event or period named on the card. They differ in scope, evidence and uncertainty. These are not personal lifetime totals. For ranges the lower end is used. Fewer deaths win.</p>
    <p>Period, completed years and age refer to one selected spell as effective leader, which can differ from formal office dates. Ages marked ≈ use birth year only. Dates follow <a href="https://rochester.edu/college/faculty/hgoemans/data.htm" target="_blank" rel="noopener noreferrer">Goemans, Gleditsch &amp; Chiozza, Archigos 2.9</a>. Historical dates may be disputed.</p>`;
    if (!dialog.open) dialog.showModal();
  }
  function value(c, key) {
    const n = c.stats[key],
      approx = c.header.approx ? "≈" : "";
    if (key === "age") return approx + n;
    if (key === "birth") {
      const raw = String(n);
      return raw.endsWith("0000")
        ? "≈" + raw.slice(0, 4)
        : german()
          ? raw.slice(6) + "." + raw.slice(4, 6) + "." + raw.slice(0, 4)
          : raw.slice(0, 4) + "-" + raw.slice(4, 6) + "-" + raw.slice(6);
    }
    return n.toLocaleString(german() ? "de-DE" : "en-US");
  }
  function card(id, interactive = false, side = 0, sample = false) {
    const c = deck.cards[id];
    const { header: h } = c;
    const line = german() ? c.lineDe : c.line;
    const scope = german() ? c.scopeDe : c.scope;
    const link = (url, label) => `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    const result = sample ? null : state?.result;
    const winner = result?.winner === side;
    return `<article class="card ${winner ? "wins" : ""}">
      <div class="folio"><span>№ ${num(id + 1)} / 32</span><span>${escape(h.country)}</span></div>
      <div class="subject">${portrait(h)}<div><small>${h.period}</small><h3>${escape(h.name)}</h3><p>${escape(line)}</p></div></div>
      <div class="stats">${deck.stats
        .map((s) => {
          const chosen = result?.key === s.key,
            blocked = !sample && !result && s.key === state?.blocked;
          const verb = s.high ? "Higher wins" : "Lower wins";
          return `<button data-stat="${s.key}" title="${blocked ? "Choose a different stat after a tie" : verb}" ${interactive && !blocked ? "" : "disabled"} class="${chosen ? "chosen" : ""} ${blocked ? "locked" : ""}">
          <span class="arrow" aria-label="${verb}">${s.high ? "↑" : "↓"}</span><span>${s.label}${s.satire ? " *" : ""}</span><b>${value(c, s.key)}</b><em>${s.unit}</em></button>`;
        })
        .join(
          "",
        )}</div><div class="footnote"><div>${link(c.deathSource, german() ? "Todesfälle" : "Deaths")} · ${escape(scope)}</div><span>* Satirical rating</span> · ${link(c.source, german() ? "Anekdote" : "Anecdote")}${c.birthSource ? " · " + link(c.birthSource, german() ? "Geburt" : "Birth") : ""}</div>
    </article>`;
  }
  const back = () =>
    `<article class="card back" aria-label="Opponent card, hidden"><div><small>Albatross · 32</small><strong>Q</strong><h3>Despots<br>&amp; Tyrants</h3><small>Quartett</small></div></article>`;
  function home() {
    return `<div class="poster"><section class="intro">
      <small class="badge">Political satire &nbsp; / &nbsp; dark humor</small>
      <h1>Despots<br><span>&amp; Tyrants</span></h1>
      <div class="edition">Q U A R T E T T</div>
      <p>32 rulers. Up to seven players. One spectacular shortage of self-awareness.</p>
      <div class="settings"><label>AI opponents<select id="bots">${Array.from({ length: 6 }, (_, i) => `<option value="${i + 1}" ${bots === i + 1 ? "selected" : ""}>${i + 1} ${i ? "bots" : "bot"}</option>`).join("")}</select></label><label>Match length<select id="limit">${rules.limits.map((n) => `<option value="${n}" ${limit === n ? "selected" : ""}>${n ? n + " rounds" : "Full deck · no limit"}</option>`).join("")}</select></label><label>Difficulty<select id="difficulty">${["easy", "normal", "hard"].map((x, i) => `<option value="${x}" ${difficulty === x ? "selected" : ""}>${["Easy", "Normal", "Hard"][i]}</option>`).join("")}</select></label></div>
      ${CardAI.picker()}<div class="actions">${action("solo", "Play solo →", "hot")}${action("host", "Invite a friend · 1v1")}</div>
      <p class="fine">Death figures cover different events. Ruthlessness is satire.</p>
      </section><div class="showcase" aria-hidden="true">${back()}${card(deck.cover ?? 0, false, 0, true)}</div></div>`;
  }
  const seats = ["You", "Ada", "Bruno", "Cleo", "Dante", "Ezra", "Faye"];
  function group(v, chosen) {
    const r = v.result;
    const scores = v.counts
      .map((count, i) => {
        const id = v.revealed?.[i];
        const c = id == null ? null : deck.cards[id];
        const win = r?.winner === i;
        return `<div class="seat ${win ? "took" : !r && v.turn === i ? "picking" : ""}">
      ${c ? portrait(c.header) : count ? (i === 0 ? "<i>★</i>" : '<i class="hiddenCard">Q</i>') : "<i>—</i>"}
      <div><strong>${seats[i]}</strong> · ${count ? count + " left" : "Out"}
      <span>${c ? escape(c.header.name) : !count ? "Eliminated" : v.turn === i ? "Choosing…" : i === 0 ? "Your card" : "Face down"}</span></div>
      ${c ? `<b>${win ? "★ " : ""}${value(c, chosen.key)} <em>${chosen.unit}</em></b>` : ""}
      </div>`;
      })
      .join("");
    return `<div class="group"><div>${v.mine != null ? card(v.mine, !r && v.turn === 0) : '<div class="out"><h2>You’re out</h2><p>Watch the remaining players or start a new deal.</p>' + action("again", "New deal") + "</div>"}</div>
    <div class="roster">${scores}</div></div>`;
  }
  function table() {
    const v = state,
      r = v.result,
      over = v.winner !== null,
      multi = v.counts.length > 2,
      rival = multi ? seats[over ? v.winner : r ? r.winner : v.turn] : game ? "Bot" : "Friend";
    const turn = v.turn === 0,
      headline = over
        ? v.winner === -1
          ? "Draw"
          : v.winner === 0
            ? "You win!"
            : rival + " wins!"
        : r
          ? r.winner === -1
            ? "Tie · " + v.pot + " in the pot"
            : (r.winner === 0 ? "You win" : rival + " wins") + " " + r.take + " cards"
          : turn
            ? v.blocked
              ? "Tie · pick a different stat"
              : "Your turn · pick a stat"
            : rival + " is choosing…";
    const chosen = r && deck.stats.find((s) => s.key === r.key);
    const sub = r
      ? chosen.label + " · " + (r.winner < 0 ? "Tied for best" : chosen.high ? "Higher wins" : "Lower wins")
      : turn
        ? "↑ Higher wins   /   ↓ Lower wins"
        : !v.counts[0]
          ? "You’re out · Watching the table"
          : "Your top card stays private until the reveal.";
    const cta =
      over && !game && !socket
        ? action("leave", "Back to menu", "hot")
        : r
          ? v.ready
            ? "<span>Waiting for your friend…</span>"
            : action(
                over ? "again" : "next",
                over ? (game ? "Play again" : "Request rematch") : "Next round →",
                "hot",
              )
          : "";
    return `<div class="match">
      <div class="score"><strong>You &nbsp; ${num(v.counts[0])}</strong><small>Round ${v.round}${v.limit ? " / " + v.limit : ""} &nbsp; · &nbsp; Pot ${v.pot}</small><strong>${multi ? v.counts.slice(1).filter(Boolean).length + " bots" : num(v.counts[1]) + " &nbsp; " + rival}</strong></div>
      <div class="meter" aria-label="Card counts"><i style="flex:${v.counts[0]}"></i><i style="flex:${v.pot}"></i><i style="flex:${v.counts.slice(1).reduce((a, b) => a + b, 0)}"></i></div>
      <div class="status" role="status"><div><h2>${headline}</h2><p>${sub}${socket && v.otherReady ? (over ? " · Rematch requested" : " · Friend ready") : ""}</p></div>${cta}</div>
      ${
        multi
          ? group(v, chosen)
          : `<div class="cards"><section><small>Your card</small>${card(v.mine, turn && !r)}</section>
      <aside><span>vs</span><b>${v.pot}</b><small>Pot</small></aside>
      <section><small>${rival}’s card</small>${r ? card(v.theirs, false, 1) : back()}</section></div>`
      }</div>`;
  }
  function render() {
    const live = state || socket;
    const page = state
      ? table()
      : socket
        ? `<div class="wait"><small>Private table · ${cap()}</small><h2>${invite ? "Invite a friend" : "Connecting…"}</h2>
      ${invite ? `<p>Send this single-use link to one friend. Keep this table open.</p><input readonly aria-label="Invite link" value="${escape(invite)}">${action("copy", "Copy invite link", "hot")}<p role="status">Waiting for your friend…</p>` : "<p>The server may take a moment to wake up.</p>"}</div>`
        : home();
    main.innerHTML = `<header>${stamp}<div>${action("screen", screenLabel(), "plain")}${action("help", "Rules &amp; sources", "plain")}${live ? action("leave", state ? "Leave" : "Cancel", "plain") : ""}</div></header>${notice ? '<p role="alert">' + escape(notice) + "</p>" : ""}${failed ? action("retry", "Retry", "hot") + " " + action("offline", "Use offline rules") : ""}${game ? '<small class="engine" translate="no">' + escape(model === "offline" ? (german() ? "Offline · Regeln" : "Offline · rules") : model) + "</small>" : ""}${page}`;
    if (!live)
      CardAI.mount(root, (m) => {
        model = m;
      });
  }
  function display(v) {
    const reveal = v.result && state && !state.result && v.round === state.round;
    state = v;
    busy = false;
    const backs = reveal && main.querySelectorAll(".cards .back,.hiddenCard");
    if (backs?.length && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // Only the printed back turns. Swap in the static face at the edge.
      busy = true;
      backs.forEach((el) => el.classList.add("flip"));
      setTimeout(() => {
        if (state === v) {
          busy = false;
          render();
        }
      }, 310);
    } else render();
    if (game && !v.result && v.turn > 0) {
      clearTimeout(botTimer);
      botTimer = setTimeout(playBot, model === CardAI.offline ? 700 : 250);
    }
  }
  async function playBot() {
    const match = game,
      seat = match.turn;
    request = new AbortController();
    try {
      const key =
        model === CardAI.offline
          ? rules.bot(deck, match.hands[seat][0], match.blocked, Math.random, difficulty)
          : await rules.modelPick(deck, match, seat, difficulty, CardAI, model, request.signal);
      if (game === match) move("pick", key, seat);
    } catch {
      if (game !== match) return;
      failed = true;
      notice = "Model unavailable or invalid move. Retry or switch to offline rules.";
      render();
    }
  }
  function solo() {
    notice = "";
    game = rules.create(deck, limit, undefined, bots + 1);
    display(rules.view(game, 0));
  }
  function move(type, key, seat = 0) {
    if (!state || busy) return;
    if (socket) {
      if (socket.readyState !== WebSocket.OPEN) return;
      busy = true;
      socket.send(JSON.stringify({ type, key, round: state.round }));
      return;
    }
    if (!game) return;
    if (type === "again") return solo();
    if (type === "pick" && !rules.play(deck, game, seat, key)) return;
    if (type === "next") {
      game.hands.forEach((_, i) => rules.next(game, i));
    }
    display(rules.view(game, 0));
  }
  function leave(reason = "") {
    screen.exit();
    clearTimeout(botTimer);
    request?.abort();
    failed = false;
    const old = socket;
    const keepResult = reason && state && state.winner !== null;
    game = socket = invite = null;
    if (!keepResult) state = null;
    old?.close();
    busy = false;
    notice = reason;
    render();
  }
  function online(id) {
    notice = "";
    let ws;
    try {
      ws = socket = new WebSocket(local ? "ws://" + location.host + "/quartett" : remote);
    } catch {
      return leave("This browser could not connect to the table. Check access to the game server.");
    }
    render();
    ws.onopen = () => {
      if (ws === socket) ws.send(JSON.stringify({ type: id ? "join" : "create", id, deck: deck.id, limit }));
    };
    ws.onmessage = (e) => {
      if (ws !== socket) return;
      const msg = JSON.parse(e.data);
      if (msg.type === "invite") {
        invite = (local ? location.origin + location.pathname + location.search : web) + "#" + msg.id;
        render();
      }
      if (msg.type === "state") display(msg.game);
      if (msg.type === "end") leave(msg.message);
    };
    ws.onclose = () => {
      if (ws === socket) leave("Table disconnected. Create a fresh invitation to play again.");
    };
  }
  root.addEventListener("change", (e) => {
    if (e.target.id === "difficulty") difficulty = e.target.value;
    if (e.target.id === "bots") bots = Number(e.target.value);
    if (e.target.id === "limit") limit = Number(e.target.value);
  });
  root.addEventListener("click", async (e) => {
    const button = e.target.closest("button");
    if (!button || button.disabled) return;
    if (button.dataset.stat) return move("pick", button.dataset.stat);
    switch (button.dataset.do) {
      case "retry":
      case "offline":
        if (!failed || !game) return;
        if (button.dataset.do === "offline") model = CardAI.offline;
        failed = false;
        notice = "";
        render();
        playBot();
        break;
      case "screen":
        screen.full() ? screen.exit() : screen.enter();
        break;
      case "solo":
        screen.enter();
        solo();
        break;
      case "host":
        screen.enter();
        online();
        break;
      case "help":
        help();
        break;
      case "close":
        dialog.close();
        break;
      case "leave":
        if (
          !state ||
          state.winner !== null ||
          confirm(window.AlbatrossLanguage?.translate("Leave this match?") ?? "Leave this match?")
        )
          leave();
        break;
      case "again":
      case "next":
        move(button.dataset.do);
        break;
      case "copy":
        try {
          await navigator.clipboard.writeText(invite);
          button.textContent = "Link copied";
        } catch {
          main.querySelector("input")?.select();
          button.textContent = "Select and copy the link above";
        }
        break;
    }
  });
  async function open(container) {
    container.replaceChildren(host);
    if (deck) {
      if (!game && !socket) render();
      return;
    }
    main.textContent = "Opening the deck…";
    try {
      loading ??= fetch("quartett.json").then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      });
      const data = await loading;
      if (deck) return;
      deck = data;
      const id = standalone && location.hash.slice(1);
      if (id && /^[\w-]{24}$/.test(id)) {
        history.replaceState(null, "", location.pathname + location.search);
        online(id);
      } else render();
    } catch {
      loading = null;
      main.textContent = "Could not load the deck. Reopen Quartett to retry.";
    }
  }
  window.Quartett = { open, pause: screen.exit };
  if (standalone) open(standalone);
})();
