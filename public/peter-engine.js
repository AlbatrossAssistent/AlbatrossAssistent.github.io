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
    g.offering = false;
    g.gesture = null;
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
    else g.offering = true;
  }
  const gestures = ["grin", "hesitate", "knock"];
  function view(g, seat) {
    return {
      you: seat,
      drawer: g.turn,
      holder: g.from,
      counts: g.hands.map((h) => h.length),
      yourPictures: g.hands[seat].map(pair),
      blackCat: 15,
      recent: g.history.slice(-6),
      yourLastDraws: g.memory[seat].slice(-4),
    };
  }
  // The holder decides before the drawer sees any gestures. No hand is mutated during inference.
  async function offer(g, model, ai, signal, random = Math.random) {
    if (!g.offering || !g.from) throw Error("No offer pending");
    const v = view(g, g.from);
    const count = v.yourPictures.length;
    if (model === ai.offline) {
      const reactions = g.history.filter(
        (h) => h.source === g.from && h.seat === g.turn && h.raisedPosition != null,
      );
      const takes = reactions.filter((h) => h.raisedPosition === h.position).length;
      const cat = v.yourPictures.indexOf(15);
      let raised = null;
      if (random() < 0.66) {
        raised = Math.floor(random() * count);
        if (cat >= 0 && reactions.length && random() < 0.72)
          raised = takes * 2 >= reactions.length ? cat : (cat + 1 + Math.floor(random() * (count - 1))) % count;
      }
      return {
        raised,
        shuffle: random() < 0.58,
        gesture: random() < 0.55 ? gestures[Math.floor(random() * gestures.length)] : null,
      };
    }
    const choices = new Map();
    for (const shuffle of [false, true]) {
      for (let pos = 0; pos <= count; pos++) {
        choices.set((shuffle ? "shuffle" : "keep order") + (pos ? ", lift card " + pos : ", lift none"), {
          raised: pos ? pos - 1 : null,
          shuffle,
        });
      }
    }
    const reply = await ai.choose(
      model,
      "Play Schwarzer Peter. You hold cards and another player draws one without seeing its face. Matching pairs leave play. Whoever ends with the unpaired black cat loses. Your goal is to empty your hand. Decide what to do with your hands and expression before the draw. Consider how this player has reacted to you. Numbers refer to positions in yourPictures starting at 1 before shuffling. A lifted card stays lifted through a shuffle. Only your actions, not your cards or intentions, are visible.",
      v,
      [...choices.keys()],
      signal,
      gestures,
    );
    const plan = choices.get(reply.move);
    if (!plan) throw Error("Invalid offer");
    return { ...plan, gesture: reply.gesture };
  }
  function show(g, plan, random = Math.random) {
    if (
      !g.offering ||
      !plan ||
      (plan.raised !== null &&
        (!Number.isInteger(plan.raised) || plan.raised < 0 || plan.raised >= g.hands[g.from].length))
    )
      return false;
    g.raised = plan.raised;
    if (plan.shuffle) mix(g, g.from, random);
    g.gesture = gestures.includes(plan.gesture) ? plan.gesture : null;
    g.offering = false;
    return true;
  }
  function create(players, random = Math.random) {
    if (!Number.isInteger(players) || players < 3 || players > 8) throw Error("Invalid seat count");
    const cards = Array.from({ length: 31 }, (_, i) => i);
    shuffle(cards, random);
    const hands = Array.from({ length: players }, () => []);
    const first = Math.floor(random() * players);
    cards.forEach((card, i) => hands[(first + i) % players].push(card));
    const g = {
      hands,
      memory: hands.map(() => []),
      discard: [],
      round: 1,
      phase: "draw",
      result: null,
      loser: null,
      history: [],
    };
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
      g.offering ||
      !g.ready ||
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
    const event = {
      seat,
      source,
      position: index + 1,
      raisedPosition: g.raised == null ? null : g.raised + 1,
      shuffles: g.shuffles,
      gesture: g.gesture,
      ...(mate >= 0 ? { pair: pair(card) } : {}),
    };
    g.history.push(event);
    g.memory[seat].push({ ...event, picture: pair(card) });
    g.round++;
    advance(g, seat, random);
    return true;
  }
  async function decision(g, model, ai, signal, random = Math.random) {
    const count = g.hands[g.from].length;
    if (g.offering || !g.ready) throw Error("Cards are not ready");
    if (model === ai.offline) {
      if (g.raised == null || count === 1) return Math.floor(random() * count);
      const past = g.memory[g.turn].filter(
        (h) => h.source === g.from && h.raisedPosition != null && h.position === h.raisedPosition,
      );
      const cats = past.filter((h) => h.picture === 15).length;
      if (random() < (1 + past.length - cats) / (count + past.length)) return g.raised;
      return (g.raised + 1 + Math.floor(random() * (count - 1))) % count;
    }
    const choices = Array.from({ length: count }, (_, i) => String(i + 1));
    const pick = await ai.choose(
      model,
      "Play Schwarzer Peter. Pairs leave play. Whoever ends with the unpaired black cat loses. Draw one face-down card by position, numbered from 1. You can observe the holder's movements and remember your previous draws. Decide how to interpret them yourself.",
      {
        ...view(g, g.turn),
        raisedPosition: g.raised == null ? null : g.raised + 1,
        shuffles: g.shuffles,
        gesture: g.gesture,
      },
      choices,
      signal,
    );
    return choices.indexOf(pick);
  }
  const lib = { offer, show, create, draw, decision, pair, arrange, mix };
  if (typeof module !== "undefined" && module.exports) module.exports = lib;
  else window.PeterRules = lib;
})();
