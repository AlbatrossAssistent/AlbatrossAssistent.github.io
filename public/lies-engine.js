"use strict";
(function () {
  const ranks = ["7", "8", "9", "10", "J", "Q", "K", "A"];
  const suits = ["♠", "♥", "♣", "♦"];
  // Physical IDs distinguish identical cards in the double Skat deck.
  const label = (id) => ranks[id % 8] + suits[Math.floor(id / 8) % 4];
  const claimable = Object.freeze(ranks.filter((rank) => rank !== "A"));
  const rankOf = (id) => ranks[id % 8];
  function create(players, random = Math.random) {
    if (!Number.isInteger(players) || players < 3 || players > 8) throw Error("Invalid settings");
    const decks = players >= 6 ? 2 : 1;
    const cards = Array.from({ length: 32 * decks }, (_, i) => i);
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    const hands = Array.from({ length: players }, () => []);
    const first = Math.floor(random() * players);
    cards.forEach((card, i) => hands[(first + i) % players].push(card));
    return {
      hands,
      decks,
      pile: [],
      turn: Math.floor(random() * players),
      phase: "play",
      claim: null,
      history: [],
      winner: null,
      round: 1,
      result: null,
    };
  }
  const gestures = ["grin", "knock", "hesitate"];
  function play(g, seat, cards, called = g.claim?.category, gesture = null) {
    if (
      g.phase !== "play" ||
      g.turn !== seat ||
      !Array.isArray(cards) ||
      !cards.length ||
      new Set(cards).size !== cards.length ||
      !cards.every((id) => g.hands[seat].includes(id)) ||
      !claimable.includes(called) ||
      (g.claim && called !== g.claim.category)
    )
      return false;
    g.hands[seat] = g.hands[seat].filter((id) => !cards.includes(id));
    g.pile.push(...cards);
    g.claim = { seat, category: called, count: cards.length };
    if (gestures.includes(gesture)) g.claim.gesture = gesture;
    g.history.push(g.claim);
    g.turn = (seat + 1) % g.hands.length;
    if (!g.hands[seat].length) g.phase = "final";
    return true;
  }
  function settle(g, seat, challenge) {
    if (seat !== g.turn || !g.claim || !["play", "final"].includes(g.phase) || typeof challenge !== "boolean")
      return false;
    if (!challenge) {
      if (g.phase !== "final") return false;
      g.winner = g.claim.seat;
      g.phase = "finished";
      g.result = { ...g.claim, believed: true };
      return true;
    }
    const cards = g.pile.slice(-g.claim.count);
    const lied = cards.some((c) => rankOf(c) !== g.claim.category);
    const loser = lied ? g.claim.seat : seat;
    g.result = { ...g.claim, caller: seat, lied, loser, revealed: cards.map(label), taken: g.pile.length };
    g.history.push(g.result);
    g.hands[loser].push(...g.pile);
    g.pile = [];
    g.turn = loser;
    if (!g.hands[g.claim.seat].length) g.winner = g.claim.seat;
    g.claim = null;
    g.phase = g.winner === null ? "result" : "finished";
    return true;
  }
  function next(g) {
    if (g.phase !== "result") return false;
    g.round++;
    g.result = null;
    g.phase = "play";
    return true;
  }
  function view(g, seat) {
    return {
      you: seat,
      mode: "rank",
      deckSize: 32 * g.decks,
      perCategory: g.decks * 4,
      hand: g.hands[seat].map(label),
      counts: g.hands.map((h) => h.length),
      pileSize: g.pile.length,
      round: g.round,
      claim: g.claim,
      final: g.phase === "final",
      recent: g.history.slice(-8),
    };
  }
  function moves(v) {
    if (v.final)
      return new Map([
        ["challenge", { challenge: true }],
        ["believe", { challenge: false }],
      ]);
    const options = new Map();
    if (v.claim) options.set("challenge", { challenge: true });
    const indices = v.hand.map((_, i) => i);
    for (const called of v.claim ? [v.claim.category] : claimable) {
      const matches = (i) => v.hand[i].slice(0, -1) === called;
      const good = indices.filter(matches),
        bad = indices
          .filter((i) => !matches(i))
          .sort((a, b) => Number(v.hand[b].startsWith("A")) - Number(v.hand[a].startsWith("A")));
      // Compact plans keep the prompt small even after picking up a large pile.
      function add(ids) {
        if (!ids.length) return;
        const truthful = ids.filter(matches).length;
        const key =
          "claim " +
          ids.length +
          " x " +
          called +
          " (" +
          truthful +
          " true, " +
          (ids.length - truthful) +
          " false)";
        options.set(key, { indices: ids, category: called });
      }
      add(good);
      add(good.slice(0, 1));
      if (bad.length) {
        add(bad.slice(0, 1));
        add([...good, bad[0]]);
      }
      if (v.claim) {
        for (let n = 1; n <= indices.length; n++) add([...good, ...bad].slice(0, n));
        add(bad.slice(0, 2));
      } else add(indices);
    }
    return options;
  }
  const styles = ["cautious", "bold", "skeptical", "patient", "opportunistic", "unpredictable", "observant"];
  async function decision(g, model, ai, signal, random = Math.random) {
    if (!["play", "final"].includes(g.phase) || g.turn === 0) throw Error("No AI turn");
    const seat = g.turn,
      v = view(g, seat),
      options = moves(v);
    let plan;
    if (model !== ai.offline) {
      const key = await ai.choose(
        model,
        "Play German Lügen. You are " +
          styles[seat - 1] +
          ". Empty your hand. Announce ranks 7 through 10, J, Q or K. Suits are irrelevant. Aces can only be discarded as bluffs, never announced. On an empty table choose a rank. Otherwise keep its rank OR challenge ONLY the latest claim. If any card of that claim is false its player takes the whole pile, otherwise you take it. Earlier bluffs do not count. A gesture like a grin, knock or hesitation may be a deliberate bluff. The loser opens again. " +
          "If final, believing ends the game in their favor. If the count plus your own matching cards exceeds perCategory, challenge. Avoid obvious bluffs. Prefer shedding several honest cards. Sometimes mix in a bluff or challenge a suspicious player.",
        v,
        [...options.keys()],
        signal,
      );
      plan = options.get(key);
    } else {
      const groups = claimable.map((c) => ({
        category: c,
        indices: v.hand.flatMap((card, i) => (card.slice(0, -1) === c ? [i] : [])),
      }));
      const best = v.claim
        ? groups.find((x) => x.category === v.claim.category)
        : groups.sort((a, b) => b.indices.length - a.indices.length)[0];
      if (
        v.claim &&
        (best.indices.length + v.claim.count > v.perCategory ||
          random() < (v.final ? 0.76 : v.claim.gesture === "hesitate" ? 0.28 : 0.14))
      )
        plan = { challenge: true };
      else if (v.final) plan = { challenge: false };
      else {
        const ace = v.hand.findIndex((card) => card.startsWith("A"));
        if (!best.indices.length) {
          plan = {
            category: v.claim?.category ?? claimable[Math.floor(random() * claimable.length)],
            indices: [ace >= 0 ? ace : Math.floor(random() * v.hand.length)],
          };
        } else {
          plan = best;
          if (ace >= 0 && plan.indices.length < v.perCategory && random() < 0.3) plan.indices.push(ace);
        }
      }
    }
    if (!plan) throw Error("Invalid model decision");
    if ("challenge" in plan) return plan;
    const gesture = random() < 0.65 ? gestures[(seat - 1) % gestures.length] : null;
    return { cards: plan.indices.map((i) => g.hands[seat][i]), category: plan.category, gesture };
  }
  const lib = {
    ranks,
    suits,
    claimable,
    gestures,
    rankOf,
    label,
    create,
    play,
    settle,
    next,
    view,
    moves,
    decision,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = lib;
  else window.LiesRules = lib;
})();
