"use strict";
(function () {
  const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const suits = ["♠", "♥", "♣", "♦"];
  const label = (id) => ranks[id % 13] + suits[Math.floor(id / 13)];
  function create(bots, random = Math.random) {
    if (!Number.isInteger(bots) || bots < 1 || bots > 6) throw Error("Invalid seat count");
    const cards = Array.from({ length: 52 }, (_, i) => i);
    for (let i = 51; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    const hands = Array.from({ length: bots + 1 }, () => []);
    const first = Math.floor(random() * hands.length);
    cards.forEach((card, i) => hands[(first + i) % hands.length].push(card));
    return {
      hands,
      pile: [],
      rank: 0,
      turn: first,
      phase: "play",
      claim: null,
      history: [],
      winner: null,
      round: 1,
      result: null,
    };
  }
  function play(g, seat, cards) {
    if (
      g.phase !== "play" ||
      g.turn !== seat ||
      !Array.isArray(cards) ||
      cards.length < 1 ||
      cards.length > 4 ||
      new Set(cards).size !== cards.length ||
      !cards.every((id) => g.hands[seat].includes(id))
    )
      return false;
    g.hands[seat] = g.hands[seat].filter((id) => !cards.includes(id));
    g.pile.push(...cards);
    g.claim = { seat, rank: ranks[g.rank], count: cards.length };
    g.phase = "challenge";
    return true;
  }
  function settle(g, caller) {
    if (
      g.phase !== "challenge" ||
      (caller !== null && (!Number.isInteger(caller) || caller === g.turn || !g.hands[caller]))
    )
      return false;
    const result = { ...g.claim, caller };
    if (caller !== null) {
      const cards = g.pile.slice(-g.claim.count);
      const lied = cards.some((c) => c % 13 !== g.rank);
      const loser = lied ? g.turn : caller;
      Object.assign(result, { lied, loser, revealed: cards.map(label), taken: g.pile.length });
      g.hands[loser].push(...g.pile);
      g.pile = [];
    }
    g.history.push(result);
    g.result = result;
    if (!g.hands[g.turn].length) g.winner = g.turn;
    g.phase = g.winner === null ? "result" : "finished";
    return true;
  }
  function next(g) {
    if (g.phase !== "result") return false;
    g.round++;
    g.turn = (g.turn + 1) % g.hands.length;
    g.rank = (g.rank + 1) % 13;
    g.result = g.claim = null;
    g.phase = "play";
    return true;
  }
  function view(g, seat) {
    return {
      you: seat,
      hand: g.hands[seat].map(label),
      counts: g.hands.map((h) => h.length),
      pileSize: g.pile.length,
      round: g.round,
      claim: g.claim,
      required: ranks[g.rank],
      recent: g.history.slice(-8),
    };
  }
  function moves(v) {
    // Include honest groups, same-rank bluffs, singles and mixed bluffs.
    const options = new Set(v.hand),
      other = [];
    const honest = v.hand.filter((c) => c.slice(0, -1) === v.required);
    for (const rank of ranks) {
      const group = v.hand.filter((c) => c.slice(0, -1) === rank);
      if (rank !== v.required) other.push(...group);
      for (let i = 2; i <= group.length; i++) options.add(group.slice(0, i).join(" "));
    }
    for (let i = 2; i <= 4 && i <= v.hand.length; i++) options.add([...honest, ...other].slice(0, i).join(" "));
    return [...options];
  }
  const styles = ["cautious", "bold", "skeptical", "patient", "opportunistic", "unpredictable"];
  async function decision(g, seat, model, ai, signal, random = Math.random) {
    const v = view(g, seat);
    const challenge = g.phase === "challenge";
    const legal = challenge ? ["pass", "challenge"] : moves(v);
    const matching = v.hand.filter((c) => c.slice(0, -1) === v.required);
    let answer;
    if (model !== ai.offline) {
      answer = await ai.choose(
        model,
        "You play Lies with a standard 52-card deck. First to empty their hand wins after surviving a challenge. You are " +
          styles[seat - 1] +
          ". Each turn the required rank advances A to K, then repeats. " +
          (challenge
            ? "A rival claims their face-down cards all match the required rank. Challenge if likely false, especially on an impossible claim or their final turn. A liar takes the pile, otherwise the challenger does. Count your own matching cards."
            : "Play 1-4 cards face down claiming they are all of the required rank. Prefer honest moves. You may bluff with different ranks to shed cards or when forced. A caught liar takes the whole pile. Each choice is a list of cards."),
        v,
        legal,
        signal,
      );
    } else if (challenge) {
      answer =
        matching.length + v.claim.count > 4 || !v.counts[v.claim.seat] || random() < 0.17 ? "challenge" : "pass";
    } else answer = matching.length ? matching.join(" ") : v.hand[Math.floor(random() * v.hand.length)];
    if (!legal.includes(answer)) throw Error("Illegal move");
    return challenge ? answer === "challenge" : answer.split(" ").map((c) => g.hands[seat][v.hand.indexOf(c)]);
  }
  const lib = { ranks, suits, label, create, play, settle, next, view, moves, decision };
  if (typeof module !== "undefined" && module.exports) module.exports = lib;
  else window.LiesRules = lib;
})();
