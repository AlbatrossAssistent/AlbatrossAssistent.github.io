const { create, view, act, perspective } = require("../public/nightjar"),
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
      assert(++steps < 100);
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
      act(g, v.legalTargets.at(-1) || "interesting");
    }
    assert(view(g).players.every((p) => p.role));
  }
console.log("120 simulated games passed");
