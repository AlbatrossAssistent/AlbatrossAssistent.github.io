"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const source = require("node:fs").readFileSync(require.resolve("../public/card-screen"), "utf8");

function setup(native = false) {
  const window = new EventTarget(),
    document = new EventTarget(),
    host = new EventTarget();
  const states = [{ page: "games" }];
  const history = {
    get state() {
      return states.at(-1);
    },
    pushState(state) {
      states.push(state);
    },
    back() {
      states.pop();
      window.dispatchEvent(new Event("popstate"));
    },
  };
  const attributes = new Set();
  const change = (element) => {
    document.fullscreenElement = element;
    host.dispatchEvent(new Event("fullscreenchange"));
  };
  Object.assign(host, {
    isConnected: true,
    setAttribute: (name) => attributes.add(name),
    removeAttribute: (name) => attributes.delete(name),
    hasAttribute: (name) => attributes.has(name),
    shadowRoot: { querySelector: () => null },
    async requestFullscreen() {
      if (!native) throw Error("Fullscreen denied");
      change(host);
    },
  });
  document.exitFullscreen = async () => change(null);
  vm.runInNewContext(source, { window, document, history, performance });
  const screen = window.cardScreen(host, { open: false }, () => {});
  return { screen, states, history, document, host };
}

for (const native of [true, false]) {
  test("Phone Back exits " + (native ? "native" : "fallback") + " fullscreen exactly once", async () => {
    const { screen, states, history, document } = setup(native);
    for (const exit of [history.back, screen.exit, native ? document.exitFullscreen : history.back]) {
      await screen.enter();
      await screen.enter();
      assert.equal(states.length, 2);
      assert.ok(screen.full());
      await exit();
      assert.equal(screen.full(), false);
      assert.deepEqual(states, [{ page: "games" }]);
    }
  });
}

test("Back during a pending fullscreen request cannot reopen the fallback", async () => {
  const { screen, history, states } = setup();
  const pending = screen.enter();
  history.back();
  await pending;
  assert.equal(screen.full(), false);
  assert.deepEqual(states, [{ page: "games" }]);
});

test("A game never pops a different view's history entry", async () => {
  const { screen, history } = setup();
  await screen.enter();
  history.pushState({ page: "other" });
  screen.exit();
  assert.equal(history.state.page, "other");
});
