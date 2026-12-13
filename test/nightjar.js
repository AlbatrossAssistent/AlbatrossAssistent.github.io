const { create, view, act, perspective, advance, vote, speak, validText, decide } = require("../public/nightjar"),
  assert = require("node:assert/strict");
for (const mode of ["Impostor", "Werewolf"])
  for (let i = 0; i < 60; i++) {
    const g = create(mode, "Random");
    const other = g.players.find((p) => p !== g.viewer);
    const snapshot = JSON.stringify(perspective(g, other)),
      viewer = g.viewer;
    g.viewer = other;
    assert.equal(JSON.stringify(perspective(g, other)), snapshot);
    g.viewer = viewer;
    g.players.forEach((p) => p.notes.push("private-" + p.name));
    let steps = 0;
    while (!g.winner) {
      assert(++steps < 150);
      if (["Deal", "Dawn", "Verdict"].includes(g.phase)) {
        advance(g);
        continue;
      }
      if (g.phase === "Discussion" && !g.queue.length) {
        vote(g);
        continue;
      }
      const actor = g.queue[0],
        v = perspective(g, actor),
        publicView = view(g);
      for (const [x, p] of [
        [v, actor],
        [publicView, viewer],
      ]) {
        assert.equal(x.you.name, p.name);
        assert(!("ballots" in x || "victim" in x || "queue" in x || "viewer" in x));
        for (const q of g.players) if (q !== p) assert(!JSON.stringify(x).includes("private-" + q.name));
        assert(x.players.every((q) => Object.keys(q).join() === "name,alive"));
        if (g.secret && p.role === "Impostor") assert(!JSON.stringify(x).includes(g.secret));
      }
      assert.equal(publicView.turn, actor === viewer);
      if (v.legalTargets.length) assert(!v.legalTargets.includes(actor.name));
      act(g, v.legalTargets.at(-1) || (g.phase === "Discussion" ? null : "hint" + actor.name));
    }
    assert(view(g).players.every((p) => p.role));
  }
const g = create("Impostor", "Impostor");
assert(!view(g).you.word);
advance(g);
const first = g.players.indexOf(g.queue[0]);
assert.deepEqual(g.queue, g.players.slice(first).concat(g.players.slice(0, first)));
assert.equal(validText(g, g.secret), false);
for (let i = 0; i < 6; i++) {
  assert.equal(g.phase, "Clues");
  assert.equal(view(g).speaker, g.order[i]);
  act(g, "hint" + g.order[i]);
  if (i < 5) assert.equal(validText(g, "hint" + g.order[i]), false);
}
assert.equal(g.phase, "Discussion");
const name = g.queue.at(-1).name;
speak(g, g.viewer, name + ", what was your clue about?");
assert.equal(g.queue[0].name, name);
const n = g.events.length;
act(g, null);
assert.equal(g.events.length, n);
while (g.queue.length) act(g, null);
assert.equal(g.phase, "Discussion");
speak(g, g.viewer, "I have a question");
speak(g, g.viewer, "Who is bluffing?");
vote(g);
assert(view(g).turn);
act(g, view(g).targets[0]);
assert(!view(g).turn);
assert(!JSON.stringify(perspective(g, g.queue[0])).includes("ballots"));
const w = create("Werewolf", "Werewolf");
advance(w);
assert.equal(w.phase, "Night");
assert.equal(w.viewer, w.queue[0]);
const seer = w.queue[1],
  victim = w.players.find((p) => p.role === "Villager");
assert.throws(() => act(w, w.viewer.name));
const prior = perspective(w, seer);
act(w, victim.name);
assert.deepEqual(perspective(w, seer), prior);
act(w, w.viewer.name);
assert.equal(victim.alive, false);
assert.equal(w.phase, "Dawn");
assert.match(seer.notes[0], /is the Werewolf/);
assert(!JSON.stringify(view(w)).includes(seer.notes[0]));
advance(w);
assert.throws(() => speak(w, victim, "Hello"));
assert(!w.queue.includes(victim));
global.api = async (path, opts) => {
  const payload = JSON.parse(opts.body);
  assert.equal(path, "/api/chat");
  assert.equal(payload.messages.length, 2);
  assert.deepEqual(JSON.parse(payload.messages[1].content), perspective(w, w.queue[0]));
  return { json: async () => ({ message: { content: JSON.stringify({ respond: false, answer: "ignored" }) } }) };
};
decide(w, "test").then((answer) => {
  assert.equal(answer, null);
  console.log("120 games, turn order, open discussion, passes and private actions passed");
});
