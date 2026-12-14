"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../public/lies-engine");
const Q = require("../public/quartett-engine");
const deck = require("../public/quartett.json");
const N = require("../public/nightjar");
const offline = { offline: "offline" };

test("Lies keeps the latest play sealed until challenged, including a final claim", () => {
  const g = L.create(2);
  g.turn = 0;
  g.hands = [[0, 1], [14], [2]];
  assert.ok(!L.play(g, 0, [0, 0]));
  assert.ok(!L.play(g, 0, [2]));
  assert.ok(!L.play(g, 1, [14]));
  assert.ok(L.play(g, 0, [0]));
  assert.ok(!L.settle(g, 0));
  L.settle(g, null);
  assert.ok(!g.result.revealed);
  L.next(g);
  assert.ok(L.play(g, 1, [14]));
  assert.equal(g.winner, null);
  L.settle(g, 2);
  assert.equal(g.winner, 1);
  assert.deepEqual(g.result.revealed, ["2♥"]);
  assert.deepEqual(g.hands[2], [2, 0, 14]);
  assert.ok(!L.next(g));
});
test("a caught liar takes the pile and cannot win", () => {
  const g = L.create(1);
  g.hands = [[0, 5], [2]];
  g.turn = 0;
  L.play(g, 0, [0, 5]);
  L.settle(g, 1);
  assert.equal(g.result.lied, true);
  assert.equal(g.winner, null);
  assert.equal(g.hands[0].length, 2);
  assert.equal(g.pile.length, 0);
});
test("Lies preserves 52 cards across 1 to 6 opponents and wraps ranks", async () => {
  let seed = 5;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let bots = 1; bots <= 6; bots++) {
    const g = L.create(bots, random);
    const counts = g.hands.map((h) => h.length);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
    for (let round = 0; round < 300 && g.winner === null; round++) {
      assert.equal(g.rank, round % 13);
      const cards = await L.decision(g, g.turn, "offline", offline, null, random);
      assert.ok(L.play(g, g.turn, cards));
      const other = (g.turn + 1) % g.hands.length;
      const call = await L.decision(g, other, "offline", offline, null, random);
      assert.ok(L.settle(g, call ? other : null));
      assert.deepEqual(
        [...g.pile, ...g.hands.flat()].sort((a, b) => a - b),
        Array.from({ length: 52 }, (_, i) => i),
      );
      L.next(g);
    }
    assert.notEqual(g.winner, null);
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
        assert.deepEqual(Object.keys(v.claim).sort(), ["count", "rank", "seat"]);
        return "challenge";
      }
      return choices[0];
    },
  };
  const ids = await L.decision(g, 1, "model", ai);
  L.play(g, 1, ids);
  assert.ok(await L.decision(g, 2, "model", ai));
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
