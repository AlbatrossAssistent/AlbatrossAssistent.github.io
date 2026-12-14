"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { WebSocket } = require("ws");
const rules = require("../public/quartett-engine");
const deck = require("../public/quartett.json");

test("all 32 different subjects have complete, comparable cards", () => {
  assert.equal(deck.cards.length, 32);
  assert.equal(new Set(deck.cards.map((c) => c.header.name)).size, 32);
  assert.deepEqual(
    deck.stats.filter((s) => !s.high).map((s) => s.key),
    ["age", "deaths", "birth"],
  );
  for (const { header, line, stats } of deck.cards) {
    assert.ok(header.name && header.country && header.period && header.portrait.cut && header.ref && line);
    for (const s of deck.stats) {
      assert.ok(Number.isFinite(stats[s.key]));
      if (s.unit === "/100") assert.ok(stats[s.key] >= 1 && stats[s.key] <= 100);
    }
  }
});

const fixture = {
  stats: deck.stats,
  cards: [55, 36, 32, 63, 29, 39].map((age, i) => ({ stats: { age, years: [8, 3, 7, 8, 3, 9][i] } })),
};
const deal = () => rules.create(fixture, 0, (n) => n - 1);
function advance(g) {
  assert.ok(rules.next(g, 1));
  assert.ok(g.result);
  assert.equal(rules.next(g, 1), false);
  assert.ok(rules.next(g, 0));
  assert.equal(g.result, null);
}

test("each seat sees only its top card and a tie requires a different stat", () => {
  const g = deal();
  assert.equal(g.turn, 1);
  assert.equal(rules.view(g, 0).mine, 0);
  assert.equal(rules.view(g, 1).mine, 3);
  assert.ok(!("theirs" in rules.view(g, 0)));
  assert.equal(rules.play(fixture, g, 0, "age"), false);
  assert.equal(rules.play(fixture, g, 1, "bogus"), false);
  assert.ok(rules.play(fixture, g, 1, "years"));
  assert.deepEqual(g.pot, [0, 3]);
  assert.equal(g.turn, 1);
  assert.equal(rules.view(g, 1).theirs, 0);
  assert.equal(rules.play(fixture, g, 1, "age"), false);
  advance(g);
  assert.equal(rules.play(fixture, g, 1, "years"), false);
  assert.ok(rules.play(fixture, g, 1, "age"));
  assert.equal(g.result.take, 4);
  assert.equal(g.result.winner, 1);
  assert.deepEqual(g.hands, [[2], [5, 4, 1, 0, 3]]);
  assert.equal(g.pot.length, 0);
  advance(g);
  assert.ok(rules.play(fixture, g, 1, "years"));
  assert.equal(g.winner, 1);
  assert.equal(g.hands[1].length, 6);
  assert.equal(rules.next(g, 0), false);
});

test("last-card ties, draws and unclaimed pots at the limit", () => {
  for (const [hands, limit, winner, pot] of [
    [[[0], [3, 4, 5, 1, 2]], 0, 1, 0],
    [[[0], [3]], 0, -1, 2],
    [
      [
        [0, 1, 2],
        [3, 4, 5],
      ],
      16,
      -1,
      2,
    ],
    [
      [
        [0, 1, 2, 4],
        [3, 5],
      ],
      16,
      0,
      2,
    ],
  ]) {
    const g = { ...deal(), hands, limit, round: 16 };
    rules.play(fixture, g, 1, "years");
    assert.equal(g.winner, winner);
    assert.equal(g.pot.length, pot);
    assert.equal(rules.play(fixture, g, 1, "age"), false);
  }
});

test("bot maximizes midrank, accounting for lower scores, ties and blocked rows", () => {
  for (const [id, card] of deck.cards.entries()) {
    for (const skip of [null, ...deck.stats.map((s) => s.key)]) {
      const chosen = rules.bot(deck, id, skip);
      function score(s) {
        const value = (c) => c.stats[s.key] * (s.high ? 1 : -1);
        return deck.cards.reduce(
          (sum, c) => sum + (value(c) < value(card) ? 2 : value(c) === value(card) ? 1 : 0),
          0,
        );
      }
      assert.notEqual(chosen, skip);
      assert.equal(
        score(deck.stats.find((s) => s.key === chosen)),
        Math.max(...deck.stats.filter((s) => s.key !== skip).map(score)),
      );
    }
  }
});

test("cards are conserved in 96 seeded games and winners agree across seats", () => {
  let seed = 43;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 96; i++) {
    const g = rules.create(deck, [16, 32, 64][i % 3], (n) => Math.floor(random() * n));
    assert.deepEqual(
      g.hands.map((h) => h.length),
      [16, 16],
    );
    for (;;) {
      const key = rules.bot(deck, g.hands[g.turn][0], g.blocked, random);
      assert.ok(rules.play(deck, g, g.turn, key));
      const ids = [...g.hands.flat(), ...g.pot];
      assert.deepEqual(
        ids.sort((a, b) => a - b),
        deck.cards.map((_, j) => j),
      );
      if (g.winner !== null) break;
      assert.ok(g.round < g.limit);
      advance(g);
    }
    const [a, b] = g.hands.map((h) => h.length);
    assert.ok(g.round === g.limit || !a || !b);
    assert.equal(rules.view(g, 0).winner, a === b ? -1 : a > b ? 0 : 1);
    assert.equal(rules.view(g, 1).winner, a === b ? -1 : b > a ? 0 : 1);
  }
});

test("WebSocket invitations, private draws, turns, rematch and disconnection", { timeout: 12000 }, async (t) => {
  const relay = require("../quartett-server")();
  const server = http.createServer();
  server.on("upgrade", (req, socket, head) =>
    relay.handleUpgrade(req, socket, head, (ws) => relay.emit("connection", ws, req)),
  );
  const clients = [];
  t.after(() => {
    for (const c of clients) c.terminate();
    for (const c of relay.clients) c.terminate();
    relay.close();
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  async function connect() {
    const c = new WebSocket("ws://127.0.0.1:" + server.address().port + "/quartett");
    clients.push(c);
    await once(c, "open");
    return c;
  }
  const host = await connect(),
    guest = await connect(),
    other = await connect();
  const read = async (ws) => JSON.parse((await once(ws, "message"))[0]);
  const send = (ws, m) => ws.send(JSON.stringify(m));
  const seats = [host, guest];
  async function action(ws, m) {
    const updates = seats.map(read);
    send(ws, m);
    return (await Promise.all(updates)).map((x) => {
      assert.equal(x.type, "state");
      return x.game;
    });
  }
  const invite = read(host);
  send(host, { type: "create", deck: deck.id, limit: 16 });
  const { id } = await invite;
  assert.match(id, /^[a-zA-Z0-9_-]{24}$/);
  const join = { type: "join", deck: deck.id, id };
  let views = await action(guest, join);
  const denied = read(other);
  send(other, join);
  assert.equal((await denied).type, "end");
  for (let round = 1; round <= 16; round++) {
    for (const v of views) {
      assert.deepEqual(Object.keys(v).sort(), [
        "blocked",
        "counts",
        "limit",
        "mine",
        "otherReady",
        "pot",
        "ready",
        "round",
        "turn",
        "winner",
      ]);
      assert.equal(v.round, round);
    }
    const active = views[0].turn;
    const key = views[0].blocked === "years" ? "age" : "years";
    send(seats[1 - active], { type: "pick", round, key: "ruth" });
    send(seats[active], { type: "pick", round: round - 1, key: "ruth" });
    const result = await action(seats[active], { type: "pick", round, key });
    assert.equal(result[0].theirs, views[1].mine);
    assert.equal(result[1].theirs, views[0].mine);
    assert.equal(result[0].result.key, key);
    const type = round === 16 ? "again" : "next";
    const ready = await action(host, { type, round });
    assert.ok(ready[0].ready && ready[1].otherReady);
    views = await action(guest, { type, round });
  }
  assert.equal(views[1].round, 1);
  assert.deepEqual(views[0].counts, [16, 16]);
  const closed = read(host);
  guest.close();
  assert.equal((await closed).type, "end");
});

test("1–6 bots share a balanced deal, keep draws private and skip empty hands", () => {
  let seed = 5;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let n = 2; n <= 7; n++)
    for (let m = 0; m < 24; m++) {
      const g = rules.create(deck, 64, (x) => Math.floor(random() * x), n);
      const start = g.hands.map((h) => h.length);
      assert.equal(start.length, n);
      assert.ok(Math.max(...start) - Math.min(...start) <= 1);
      while (g.winner === null) {
        const v = rules.view(g, g.turn);
        assert.ok(Number.isInteger(v.mine));
        assert.equal(v.turn, 0);
        assert.ok(!v.revealed && !v.theirs);
        const draws = g.hands.map((h) => h[0] ?? null);
        const k = rules.bot(deck, v.mine, v.blocked, random);
        const scores = draws.map((id) =>
          id === null ? -Infinity : deck.cards[id].stats[k] * (deck.stats.find((s) => s.key === k).high ? 1 : -1),
        );
        const best = Math.max(...scores);
        assert.ok(rules.play(deck, g, g.turn, k));
        assert.equal(
          g.result.winner,
          scores.indexOf(best) === scores.lastIndexOf(best) ? scores.indexOf(best) : -1,
        );
        if (n > 2) assert.deepEqual(rules.view(g, 0).revealed, draws);
        assert.deepEqual(
          [...g.pot, ...g.hands.flat()].sort((a, b) => a - b),
          deck.cards.map((_, i) => i),
        );
        g.hands.forEach((_, i) => rules.next(g, i));
        assert.ok(g.round <= 64);
      }
      const counts = g.hands.map((h) => h.length),
        most = Math.max(...counts);
      assert.equal(g.winner, counts.indexOf(most) === counts.lastIndexOf(most) ? counts.indexOf(most) : -1);
    }
});
test("a tie at the top puts every card in the pot and passes an eliminated chooser", () => {
  const g = rules.create(fixture, 0, (n) => n - 1, 3);
  g.hands = [[0], [3, 2], [1, 4, 5]];
  g.turn = 0;
  rules.play(fixture, g, 0, "years");
  assert.deepEqual(g.pot, [0, 3, 1]);
  assert.equal(g.turn, 1);
  g.hands.forEach((_, i) => rules.next(g, i));
  assert.ok(!rules.play(fixture, g, 1, "years"));
  assert.ok(rules.play(fixture, g, 1, "age"));
  assert.equal(g.result.take, 5);
  assert.equal(g.winner, 2);
  assert.equal(g.hands[2].length, 6);
});

test("each card has bilingual context, evidence links and ordered dates", () => {
  assert.deepEqual(
    deck.stats.map((s) => s.key),
    ["age", "years", "deaths", "ruth", "birth"],
  );
  for (const c of deck.cards) {
    assert.ok(c.lineDe && c.scope && c.scopeDe);
    for (const url of [c.source, c.deathSource]) assert.equal(new URL(url).protocol, "https:");
    assert.ok(c.stats.deaths > 0);
    const date = String(c.stats.birth);
    assert.ok(/^\d{8}$/.test(date));
    if (!date.endsWith("0000"))
      assert.ok(Date.parse(date.slice(0, 4) + "-" + date.slice(4, 6) + "-" + date.slice(6)));
  }
});
test("easy and normal can miss the strongest stat without selecting a locked row", () => {
  for (const difficulty of ["easy", "normal", "hard"]) {
    for (const stat of deck.stats)
      assert.notEqual(
        rules.bot(deck, 0, stat.key, () => 0, difficulty),
        stat.key,
      );
  }
  assert.equal(
    rules.bot(deck, 0, null, () => 0, "easy"),
    "age",
  );
  assert.equal(
    rules.bot(deck, 0, null, () => 0, "normal"),
    "age",
  );
  assert.notEqual(
    rules.bot(deck, 0, null, () => 0, "hard"),
    "age",
  );
  assert.equal(
    rules.bot(deck, 0, null, () => 0.8, "normal"),
    rules.bot(deck, 0, null, () => 0.8, "hard"),
  );
});
