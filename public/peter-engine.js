"use strict";
// Each picture has two physical copies. The black cat has no partner.
(function () {
  const pair = (id) => Math.floor(id / 2);
  function shuffle(cards, random) {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
  }
  function advance(g, seat, random) {
    g.raised = null;
    g.shuffles = 0;
    g.ready = true;
    if (g.discard.length === 30) {
      g.phase = "finished";
      g.loser = g.hands.findIndex((h) => h.includes(30));
      return;
    }
    function next(i) {
      do {
        i = (i + 1) % g.hands.length;
      } while (!g.hands[i].length);
      return i;
    }
    g.turn = next(seat);
    g.from = next(g.turn);
    const hand = g.hands[g.from];
    if (hand.length < 2) return;
    if (!g.from) g.ready = false;
    else {
      const chance = [0, 0.86, 0.4, 0.75, 0.55, 0.7, 0.8, 0.45][g.from];
      if (random() < chance) g.raised = Math.floor(random() * hand.length);
      if (random() < 1 - chance / 2) mix(g, g.from, random);
    }
  }
  function create(players, random = Math.random) {
    if (!Number.isInteger(players) || players < 3 || players > 8) throw Error("Invalid seat count");
    const cards = Array.from({ length: 31 }, (_, i) => i);
    shuffle(cards, random);
    const hands = Array.from({ length: players }, () => []);
    const first = Math.floor(random() * players);
    cards.forEach((card, i) => hands[(first + i) % players].push(card));
    const g = { hands, discard: [], round: 1, phase: "draw", result: null, loser: null, history: [] };
    for (const hand of hands) {
      for (const id of hand.slice()) {
        if (id % 2 || !hand.includes(id + 1)) continue;
        g.discard.push(id, id + 1);
        hand.splice(hand.indexOf(id), 1);
        hand.splice(hand.indexOf(id + 1), 1);
      }
    }
    advance(g, Math.floor(random() * players), random);
    return g;
  }
  function arrange(g, a, b = a) {
    const hand = g.hands[0];
    if (
      g.phase !== "draw" ||
      g.ready ||
      g.from !== 0 ||
      ![a, b].every((i) => Number.isInteger(i) && i >= 0 && i < hand.length)
    )
      return false;
    if (a === b) g.raised = g.raised === a ? null : a;
    else {
      [hand[a], hand[b]] = [hand[b], hand[a]];
      if (g.raised === a) g.raised = b;
      else if (g.raised === b) g.raised = a;
      g.shuffles++;
    }
    return true;
  }
  function mix(g, seat, random = Math.random) {
    if (g.phase !== "draw" || seat !== g.from || (!seat && g.ready)) return false;
    const hand = g.hands[seat];
    if (hand.length < 2) return false;
    const before = hand.slice(),
      raised = hand[g.raised];
    shuffle(hand, random);
    if (hand.every((id, i) => before[i] === id)) hand.push(hand.shift());
    if (g.raised !== null) g.raised = hand.indexOf(raised);
    g.shuffles++;
    return true;
  }
  function draw(g, seat, index, random = Math.random) {
    if (
      g.phase !== "draw" ||
      seat !== g.turn ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= g.hands[g.from].length
    )
      return false;
    const source = g.from,
      hand = g.hands[seat],
      card = g.hands[source].splice(index, 1)[0];
    const mate = hand.findIndex((id) => pair(id) === pair(card));
    if (mate >= 0) g.discard.push(hand.splice(mate, 1)[0], card);
    else hand.push(card);
    shuffle(hand, random);
    g.result = { seat, source, match: mate >= 0, ...(mate >= 0 || !seat || !source ? { card } : {}) };
    g.history.push({ seat, source, ...(mate >= 0 ? { pair: pair(card) } : {}) });
    g.round++;
    advance(g, seat, random);
    return true;
  }
  async function decision(g, model, ai, signal, random = Math.random) {
    const count = g.hands[g.from].length;
    const curious = g.turn % 2 === 1;
    if (model === ai.offline) {
      if (g.raised == null || count === 1) return Math.floor(random() * count);
      if (random() < (curious ? 0.69 : 0.18)) return g.raised;
      return (g.raised + 1 + Math.floor(random() * (count - 1))) % count;
    }
    const choices = Array.from({ length: count }, (_, i) => String(i + 1));
    const pick = await ai.choose(
      model,
      "Play Schwarzer Peter. Draw one face-down card from your neighbour. Pairs leave play, the black cat has no match. Choose a position, numbered from 1. The cards are hidden. A raised card could be bait or a double bluff. " +
        (curious ? "You are tempted by raised cards." : "You distrust obvious invitations."),
      {
        you: g.turn,
        from: g.from,
        raisedPosition: g.raised == null ? null : g.raised + 1,
        shuffles: g.shuffles,
        counts: g.hands.map((h) => h.length),
        yourPictures: g.hands[g.turn].map(pair),
        blackCat: 15,
        recent: g.history.slice(-5),
      },
      choices,
      signal,
    );
    return choices.indexOf(pick);
  }
  const lib = { create, draw, decision, pair, arrange, mix };
  if (typeof module !== "undefined" && module.exports) module.exports = lib;
  else window.PeterRules = lib;
})();
