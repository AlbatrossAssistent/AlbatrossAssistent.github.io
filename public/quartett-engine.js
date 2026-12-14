"use strict";
// Shared by the local opponent and the server. Card IDs index a versioned JSON deck.
(function () {
  const limits = [16, 32, 64, 0];
  function create(deck, limit = 32, randomInt = (n) => Math.floor(Math.random() * n), players = 2) {
    if (
      !limits.includes(limit) ||
      !Number.isInteger(players) ||
      players < 2 ||
      players > 7 ||
      players > deck.cards.length
    )
      throw Error("Invalid match settings");
    const ids = deck.cards.map((_, i) => i);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    // Randomize the first seat dealt so spare cards don't always favor the human.
    const hands = Array.from({ length: players }, () => []);
    const first = ids.length % players ? randomInt(players) : 0;
    const size = Math.floor(ids.length / players);
    for (let i = 0, start = 0; i < players; i++) {
      const end = start + size + (i < ids.length % players ? 1 : 0);
      hands[(first + i) % players] = ids.slice(start, end);
      start = end;
    }
    return {
      hands,
      pot: [],
      turn: randomInt(players),
      limit,
      round: 1,
      result: null,
      blocked: null,
      winner: null,
      ready: hands.map(() => false),
    };
  }
  function compare(a, b, stat) {
    return Math.sign((a.stats[stat.key] - b.stats[stat.key]) * (stat.high ? 1 : -1));
  }
  // This function has no access to the match or the other player's cards.
  function bot(deck, id, blocked, random = Math.random, difficulty = "hard") {
    const choices = deck.stats.filter((s) => s.key !== blocked);
    // Easy picks a random legal row. Normal mixes that with the percentile strategy.
    if (difficulty === "easy" || (difficulty === "normal" && random() < 0.55)) {
      return choices[Math.floor(random() * choices.length)].key;
    }
    let best = -1,
      keys = [];
    for (const stat of deck.stats) {
      if (stat.key === blocked) continue;
      const rank =
        deck.cards.reduce((sum, c) => sum + 1 + compare(deck.cards[id], c, stat), 0) / (2 * deck.cards.length);
      if (rank > best) {
        best = rank;
        keys = [];
      }
      if (rank === best) keys.push(stat.key);
    }
    return keys[Math.floor(random() * keys.length)];
  }
  function modelPick(deck, g, seat, difficulty, ai, model, signal) {
    const card = deck.cards[g.hands[seat][0]];
    const choices = deck.stats.filter((s) => s.key !== g.blocked);
    const rows = choices.map((s) => ({
      key: s.key,
      value: card.stats[s.key],
      wins: s.high ? "higher" : "lower",
      ...(difficulty === "hard"
        ? { beats: deck.cards.filter((c) => compare(card, c, s) > 0).length }
        : difficulty === "normal"
          ? { average: Math.round(deck.cards.reduce((sum, c) => sum + c.stats[s.key], 0) / deck.cards.length) }
          : {}),
    }));
    return ai.choose(
      model,
      "You play Quartett against other people. Choose the most competitive category on your top card. Respect the winning direction. Birth is YYYYMMDD, earlier wins. The winner takes all exposed cards and the pot. A tie puts cards in the pot. " +
        (difficulty === "hard"
          ? "Maximize how many deck cards you beat."
          : difficulty === "normal"
            ? "Compare your values with the deck averages."
            : "Play casually. Try interesting options."),
      {
        seat,
        round: g.round,
        pot: g.pot.length,
        counts: g.hands.map((h) => h.length),
        yourCard: card.header.name,
        rows,
      },
      choices.map((s) => s.key),
      signal,
    );
  }
  function play(deck, g, seat, key) {
    const stat = deck.stats.find((s) => s.key === key);
    if (!stat || key === g.blocked || seat !== g.turn || g.result || g.winner !== null) return false;
    const cards = g.hands.map((h) => h.shift() ?? null);
    const active = cards.flatMap((id, i) => (id === null ? [] : [i]));
    const scores = active.map((i) => deck.cards[cards[i]].stats[key] * (stat.high ? 1 : -1));
    const top = Math.max(...scores);
    const leaders = active.filter((_, i) => scores[i] === top);
    const winner = leaders.length === 1 ? leaders[0] : -1;
    g.result = { cards, key, winner, take: 0 };
    g.blocked = winner < 0 ? key : null;
    if (winner < 0) {
      g.pot.push(...active.map((i) => cards[i]));
      if (!g.hands[g.turn].length) {
        g.turn =
          active.find((i) => i > seat && g.hands[i].length) ?? active.find((i) => g.hands[i].length) ?? seat;
      }
    } else {
      g.result.take = active.length + g.pot.length;
      g.hands[winner].push(cards[winner], ...active.filter((i) => i !== winner).map((i) => cards[i]), ...g.pot);
      g.pot = [];
      g.turn = winner;
    }
    const remaining = active.filter((i) => g.hands[i].length);
    if (remaining.length <= 1) {
      g.winner = remaining[0] ?? -1;
      if (g.winner !== -1) {
        g.hands[g.winner].push(...g.pot);
        g.pot = [];
      }
    } else if (g.limit && g.round >= g.limit) {
      const most = Math.max(...g.hands.map((h) => h.length));
      const first = remaining.filter((i) => g.hands[i].length === most);
      g.winner = first.length === 1 ? first[0] : -1;
    }
    return true;
  }
  function next(g, seat) {
    if (!g.result || g.winner !== null || g.ready[seat]) return false;
    g.ready[seat] = true;
    if (g.ready.every(Boolean)) {
      g.round++;
      g.result = null;
      g.ready = g.hands.map(() => false);
    }
    return true;
  }
  function view(g, seat) {
    const order = g.hands.map((_, i) => (seat + i) % g.hands.length);
    const other = order[1];
    const relative = (n) => (n === null ? null : order.indexOf(n));
    return {
      round: g.round,
      limit: g.limit,
      turn: relative(g.turn),
      winner: relative(g.winner),
      counts: order.map((i) => g.hands[i].length),
      pot: g.pot.length,
      blocked: g.blocked,
      ready: g.ready[seat],
      otherReady: g.ready[other],
      mine: g.result ? g.result.cards[seat] : g.hands[seat][0],
      ...(g.result
        ? {
            ...(order.length === 2
              ? { theirs: g.result.cards[other] }
              : { revealed: order.map((i) => g.result.cards[i]) }),
            result: { key: g.result.key, winner: relative(g.result.winner), take: g.result.take },
          }
        : {}),
    };
  }
  const rules = { limits, create, play, bot, modelPick, view, next };
  if (typeof module !== "undefined" && module.exports) module.exports = rules;
  else window.QuartettRules = rules;
})();
