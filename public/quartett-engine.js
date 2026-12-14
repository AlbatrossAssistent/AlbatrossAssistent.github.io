"use strict";
// Shared by the local opponent and the server. Card IDs index a versioned JSON deck.
(function () {
  const limits = [16, 32, 64, 0];
  function create(deck, limit = 32, randomInt = (n) => Math.floor(Math.random() * n)) {
    if (!limits.includes(limit) || deck.cards.length < 2 || deck.cards.length % 2)
      throw Error("Invalid match settings");
    const ids = deck.cards.map((_, i) => i);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    return {
      hands: [ids.slice(0, ids.length / 2), ids.slice(ids.length / 2)],
      pot: [],
      turn: randomInt(2),
      limit,
      round: 1,
      result: null,
      blocked: null,
      winner: null,
      ready: [false, false],
    };
  }
  function compare(a, b, stat) {
    return Math.sign((a.stats[stat.key] - b.stats[stat.key]) * (stat.high ? 1 : -1));
  }
  // This function has no access to the match or the other player's cards.
  function bot(deck, id, blocked, random = Math.random) {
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
  function play(deck, g, seat, key) {
    const stat = deck.stats.find((s) => s.key === key);
    if (!stat || key === g.blocked || seat !== g.turn || g.result || g.winner !== null) return false;
    const cards = g.hands.map((h) => h.shift());
    const comparison = compare(deck.cards[cards[0]], deck.cards[cards[1]], stat);
    const winner = comparison === 0 ? -1 : comparison > 0 ? 0 : 1;
    g.result = { cards, key, winner, take: 0 };
    g.blocked = winner < 0 ? key : null;
    if (winner < 0) g.pot.push(...cards);
    else {
      g.result.take = 2 + g.pot.length;
      g.hands[winner].push(cards[winner], cards[1 - winner], ...g.pot);
      g.pot = [];
      g.turn = winner;
    }
    const [a, b] = g.hands.map((h) => h.length);
    if (!a || !b) {
      // No further comparison is possible after a last-card tie.
      g.winner = a === b ? -1 : a ? 0 : 1;
      if (g.winner !== -1) {
        g.hands[g.winner].push(...g.pot);
        g.pot = [];
      }
    } else if (g.limit && g.round >= g.limit) {
      // Unclaimed cards don't count towards either hand at the round cap.
      g.winner = a === b ? -1 : a > b ? 0 : 1;
    }
    return true;
  }
  function next(g, seat) {
    if (!g.result || g.winner !== null || g.ready[seat]) return false;
    g.ready[seat] = true;
    if (g.ready.every(Boolean)) {
      g.round++;
      g.result = null;
      g.ready = [false, false];
    }
    return true;
  }
  function view(g, seat) {
    const other = 1 - seat;
    const relative = (n) => (n === null || n === -1 ? n : n === seat ? 0 : 1);
    return {
      round: g.round,
      limit: g.limit,
      turn: relative(g.turn),
      winner: relative(g.winner),
      counts: [g.hands[seat].length, g.hands[other].length],
      pot: g.pot.length,
      blocked: g.blocked,
      ready: g.ready[seat],
      otherReady: g.ready[other],
      mine: g.result ? g.result.cards[seat] : g.hands[seat][0],
      ...(g.result
        ? {
            theirs: g.result.cards[other],
            result: { key: g.result.key, winner: relative(g.result.winner), take: g.result.take },
          }
        : {}),
    };
  }
  const rules = { limits, create, play, bot, view, next };
  if (typeof module !== "undefined" && module.exports) module.exports = rules;
  else window.QuartettRules = rules;
})();
