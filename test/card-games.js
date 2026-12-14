"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../public/lies-engine");
const Q = require("../public/quartett-engine");
const deck = require("../public/quartett.json");
const N = require("../public/nightjar");
const offline = { offline: "offline" };

const P = require("../public/peter-engine");
test("Lies keeps a rank until a challenge, including a final claim", () => {
  const g = L.create(3);
  g.turn = 0;
  g.hands = [[0, 1], [2], [3]];
  assert.ok(!L.play(g, 0, [0, 0], "9"));
  assert.ok(!L.play(g, 0, [2], "9"));
  assert.ok(!L.play(g, 1, [2], "9"));
  assert.ok(!L.play(g, 0, [0]));
  assert.ok(L.play(g, 0, [0], "9"));
  assert.equal(g.turn, 1);
  assert.ok(!L.settle(g, 1, false));
  assert.ok(!L.settle(g, 2, true));
  assert.ok(!L.play(g, 1, [2], "Q"));
  assert.ok(L.play(g, 1, [2]));
  assert.equal(g.phase, "final");
  assert.equal(g.winner, null);
  assert.ok(!L.play(g, 2, [3]));
  assert.ok(!L.settle(g, 0, true));
  assert.ok(L.settle(g, 2, true));
  assert.equal(g.winner, 1);
  assert.deepEqual(g.result.revealed, ["9♠"]);
  assert.deepEqual(g.hands[2], [3, 0, 2]);
  assert.ok(!L.next(g));
});
test("aces can only be bluffed and neither suits nor aces are legal calls", async () => {
  assert.deepEqual(L.claimable, ["7", "8", "9", "10", "J", "Q", "K"]);
  const g = L.create(3);
  g.hands = [[2], [7], [0]];
  g.turn = 1;
  for (const invalid of ["A", "♠", "♦", "♥", "♣"]) assert.equal(L.play(g, 1, [7], invalid), false);
  const plans = [...L.moves(L.view(g, 1)).values()];
  assert.deepEqual(
    plans.map((p) => p.category),
    L.claimable,
  );
  const move = await L.decision(g, "offline", offline);
  assert.ok(L.play(g, 1, move.cards, move.category));
  assert.ok(L.settle(g, 2, true));
  assert.equal(g.result.lied, true);
  assert.deepEqual(g.hands[1], [7]);
  assert.equal(g.winner, null);
});
test("an unchallenged final bluff wins without exposure", () => {
  const g = L.create(4);
  g.turn = 3;
  assert.ok(L.play(g, 3, [...g.hands[3]], "Q"));
  assert.equal(g.turn, 0);
  assert.ok(L.settle(g, 0, false));
  assert.equal(g.winner, 3);
  assert.ok(!g.result.revealed);
});
test("only the latest play is checked and the loser opens the next chain", () => {
  const g = L.create(3);
  g.turn = 1;
  g.hands = [
    [3, 4],
    [1, 2],
    [0, 8, 7],
  ];
  L.play(g, 1, [1], "7");
  L.play(g, 2, [0, 8]);
  assert.ok(L.settle(g, 0, true));
  assert.deepEqual(g.result.revealed, ["7♠", "7♥"]);
  assert.equal(g.result.taken, 3);
  assert.equal(g.turn, 0);
  L.next(g);
  assert.ok(!L.settle(g, 0, true));
  assert.ok(L.play(g, 0, [3, 4], "10"));
  assert.ok(L.settle(g, 1, true));
  assert.equal(g.turn, 0);
  assert.equal(g.hands[0].length, 5);
});
test("mixed final plays return the whole pile and duplicate faces have distinct IDs", () => {
  const g = L.create(6);
  g.turn = 0;
  g.hands = [[1, 33, 2, 34, 10], [3], [0], [8], [14], [16]];
  assert.ok(L.play(g, 0, [1, 33, 2, 34, 10], "9"));
  assert.ok(L.settle(g, 1, true));
  assert.equal(g.winner, null);
  assert.equal(g.turn, 0);
  assert.deepEqual(g.hands[0], [1, 33, 2, 34, 10]);
  assert.equal(g.result.revealed[0], g.result.revealed[1]);
});
test("Skat deals, clockwise play and all 31 Schwarzer Peter cards are conserved", async () => {
  let seed = 5;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  assert.throws(() => L.create(2));
  assert.throws(() => L.create(9));
  for (let n = 3; n <= 8; n++) {
    for (let game = 0; game < 10; game++) {
      const g = L.create(n, random),
        size = n >= 6 ? 64 : 32;
      const counts = g.hands.map((h) => h.length);
      assert.equal(g.hands.flat().length, size);
      assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
      for (let turn = 0; turn < 2000 && g.winner === null; turn++) {
        const prev = g.turn;
        if (g.phase === "result") {
          L.next(g);
          continue;
        }
        if (g.turn === 0) {
          if (g.phase === "final" || (g.claim && random() < 0.25)) L.settle(g, 0, true);
          else
            L.play(
              g,
              0,
              [g.hands[0][0]],
              g.claim?.category ?? (L.rankOf(g.hands[0][0]) === "A" ? "K" : L.rankOf(g.hands[0][0])),
            );
        } else {
          const move = await L.decision(g, "offline", offline, null, random);
          assert.ok(move.cards ? L.play(g, prev, move.cards, move.category) : L.settle(g, prev, move.challenge));
        }
        if (!g.result) assert.equal(g.turn, (prev + 1) % n);
        assert.deepEqual(
          [...g.pile, ...g.hands.flat()].sort((a, b) => a - b),
          Array.from({ length: size }, (_, i) => i),
        );
      }
      assert.notEqual(g.winner, null);
    }
    for (let i = 0; i < 30; i++) {
      const p = P.create(n, random);
      for (let turn = 0; turn < 1000 && p.phase === "draw"; turn++) {
        assert.notEqual(p.turn, p.from);
        assert.ok(p.hands[p.turn].length);
        assert.ok(!P.draw(p, p.from, 0));
        assert.ok(!P.draw(p, p.turn, p.hands[p.from].length));
        if (p.offering) assert.ok(P.show(p, await P.offer(p, "offline", offline, null, random), random));
        p.ready = true;
        const index = await P.decision(p, "offline", offline, null, random);
        assert.ok(P.draw(p, p.turn, index, random));
        for (const hand of p.hands) assert.equal(new Set(hand.map(P.pair)).size, hand.length);
        assert.deepEqual(
          [...p.discard, ...p.hands.flat()].sort((a, b) => a - b),
          Array.from({ length: 31 }, (_, i) => i),
        );
        if (!p.result.match && p.result.seat && p.result.source) assert.ok(!("card" in p.result));
      }
      assert.equal(p.phase, "finished");
      assert.deepEqual(p.hands[p.loser], [30]);
    }
  }
});
test("model choices use only private hands and public claims", async () => {
  const g = L.create(3);
  g.turn = 1;
  const ai = {
    choose: async (model, task, v, choices) => {
      assert.deepEqual(v.hand, g.hands[v.you].map(L.label));
      assert.ok(!("pile" in v || "hands" in v));
      if (v.claim) {
        assert.deepEqual(Object.keys(v.claim).sort(), ["category", "count", "seat"]);
        return "challenge";
      }
      return choices[0];
    },
  };
  const move1 = await L.decision(g, "model", ai);
  assert.ok(L.play(g, 1, move1.cards, move1.category));
  assert.ok((await L.decision(g, "model", ai)).challenge);
  const p = P.create(4);
  if (p.offering) P.show(p, { raised: null });
  p.ready = true;
  await P.decision(p, "model", {
    choose: async (model, task, v, choices) => {
      assert.deepEqual(Object.keys(v).sort(), [
        "blackCat",
        "counts",
        "drawer",
        "gesture",
        "holder",
        "raisedPosition",
        "recent",
        "shuffles",
        "you",
        "yourLastDraws",
        "yourPictures",
      ]);
      assert.equal(choices.length, p.hands[p.from].length);
      return choices[0];
    },
  });
  const q = Q.create(deck, 16, undefined, 7);
  q.blocked = "age";
  const move = await Q.modelPick(
    deck,
    q,
    4,
    "normal",
    {
      choose: async (model, task, v, choices) => {
        assert.equal(v.yourCard, deck.cards[q.hands[4][0]].header.name);
        assert.deepEqual(Object.keys(v).sort(), ["counts", "pot", "round", "rows", "seat", "yourCard"]);
        assert.ok(!choices.includes("age"));
        return "birth";
      },
    },
    "model",
  );
  assert.equal(move, "birth");
});
test("Balanced votes overlap at most two requests, preserve guests and retry only failures", async () => {
  const g = N.create("Werewolf", "Random", "Random", true, 10);
  const guest = g.players.find((p) => p !== g.viewer);
  g.guests = new Map([[guest, "remote"]]);
  g.phase = "Discussion";
  N.vote(g);
  let active = 0,
    peak = 0,
    fail = true;
  global.getCaps = async () => ["thinking"];
  global.api = async (_, opts) => {
    const body = JSON.parse(opts.body);
    assert.equal(body.think, false);
    const v = JSON.parse(body.messages[1].content);
    assert.ok(!v.ballots && !v.queue);
    peak = Math.max(peak, ++active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    if (fail) {
      fail = false;
      throw Error("model busy");
    }
    return { json: async () => ({ message: { content: JSON.stringify({ answer: v.legalTargets[0] }) } }) };
  };
  const run = () => N.collectVotes(g, "model", new AbortController().signal, () => {});
  const failure = await run();
  assert.equal(failure.error.message, "model busy");
  assert.equal(peak, 2);
  assert.equal(await run(), undefined);
  assert.equal(g.ballots.length, g.players.length - 2);
  assert.equal(new Set(g.ballots.map((b) => b[0])).size, g.ballots.length);
  assert.ok(g.queue.includes(g.viewer) && g.queue.includes(guest));
  g.phase = "Night";
  const bots = g.players.filter((p) => p !== guest && p !== g.viewer);
  g.queue = bots.slice(0, 2);
  g.queue[0].role = "Doctor";
  g.queue[1].role = "Seer";
  peak = 0;
  assert.equal((await N.nightChoices(g, "model", new AbortController().signal)).length, 2);
  assert.equal(peak, 2);
  delete global.api;
  delete global.getCaps;
});

test("Peter lets the holder lift, swap and reshuffle before a blind draw", async () => {
  const p = P.create(4);
  Object.assign(p, {
    hands: [[30, 1, 2], [0], [3], [4]],
    from: 0,
    turn: 3,
    ready: false,
    offering: false,
    raised: null,
    shuffles: 0,
  });
  assert.equal(P.arrange(p, -1), false);
  assert.ok(P.arrange(p, 0));
  assert.ok(P.arrange(p, 0, 2));
  assert.equal(p.raised, 2);
  assert.ok(P.mix(p, 0, () => 0.99));
  assert.equal(p.hands[0][p.raised], 30);
  assert.deepEqual(
    p.hands[0].slice().sort((a, b) => a - b),
    [1, 2, 30],
  );
  p.ready = true;
  assert.equal(P.mix(p, 0), false);
  assert.equal(P.arrange(p, 1), false);
  const pick = await P.decision(p, "model", {
    choose: async (_, task, v, choices) => {
      assert.equal(v.shuffles, 2);
      assert.equal(v.raisedPosition, p.raised + 1);
      assert.equal(v.hands, undefined);
      return choices[v.raisedPosition - 1];
    },
  });
  assert.equal(pick, p.raised);
  assert.ok(P.draw(p, 3, pick));
  assert.equal(p.result.card, 30);
});
test("Lies gestures are public and have no bearing on whether a claim is true", () => {
  for (const cue of L.gestures) {
    const g = L.create(3);
    g.hands = [[0, 1], [2], [3]];
    g.turn = 0;
    assert.ok(L.play(g, 0, [0], "7", cue));
    assert.equal(L.view(g, 1).claim.gesture, cue);
    assert.ok(L.settle(g, 1, true));
    assert.equal(g.result.lied, false);
  }
});

test("Peter holder decides independently and drawer sees only public actions", async () => {
  const g = P.create(4);
  Object.assign(g, {
    hands: [[0], [2, 4], [30, 3, 7], [1]],
    from: 2,
    turn: 1,
    ready: true,
    offering: true,
    raised: null,
    shuffles: 0,
  });
  assert.equal(P.draw(g, 1, 1), false);
  const plan = await P.offer(g, "model", {
    choose: async (_, task, v, choices) => {
      assert.equal(v.you, 2);
      assert.deepEqual(v.yourPictures, [15, 1, 3]);
      assert.equal(v.hands, undefined);
      return { move: choices.find((s) => s === "shuffle, lift card 1"), gesture: "grin" };
    },
  });
  assert.ok(P.show(g, plan, () => 0.99));
  assert.equal(P.show(g, plan), false);
  assert.equal(g.hands[2][g.raised], 30);
  const choice = await P.decision(g, "model", {
    choose: async (_, task, v) => {
      assert.equal(v.you, 1);
      assert.equal(v.gesture, "grin");
      assert.deepEqual(v.yourPictures, [1, 2]);
      assert.equal(v.raisedPosition, g.raised + 1);
      assert.equal(v.shuffles, 1);
      assert.equal(v.hands, undefined);
      assert.deepEqual(v.yourLastDraws, []);
      return String(v.raisedPosition);
    },
  });
  assert.ok(P.draw(g, 1, choice));
  assert.equal(g.memory[1][0].picture, 15);
  assert.equal(g.memory[2].length, 0);
  assert.equal(g.history[0].picture, undefined);
  assert.equal(g.history[0].gesture, "grin");
});
test("Lies respects the model's chosen expression including no expression", async () => {
  const g = L.create(3);
  g.turn = 2;
  for (const gesture of [...L.gestures, null]) {
    const m = await L.decision(g, "model", {
      choose: async (_, task, v, choices) => ({ move: choices[0], gesture }),
    });
    assert.equal(m.gesture, gesture);
  }
});
