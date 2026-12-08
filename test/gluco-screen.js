const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const shortcuts = require("../host/shortcuts");
const ai = fs.readFileSync(path.join(__dirname, "../public/glucoai.js"), "utf8");

test("paired phone snapshots reach glucose_info with their own observation times", async () => {
  const at = Date.now(), seenAt = at - 90000;
  const screenReadings = { activeInsulin: { value: 0, seenAt }, infusionRate: { value: 0.6, seenAt },
    bolusDelivered: { value: 1, seenAt: at - 86400001 }, carbsShown: { value: "16", seenAt } };
  const notificationReadings = { carbsShown: { value: 18, seenAt: at - 600000 } };
  screenReadings.bolusReviewUnits = { value: 1.2, seenAt };
  screenReadings.boostSecondsSeen = { value: 10800, seenAt };
  const payload = JSON.stringify({ v: 106, at, screenReadings, notificationReadings });
  const key = shortcuts._db().key;
  assert.equal(shortcuts.hook("wrong/glucose", "POST", payload)[0], 403);
  assert.equal(shortcuts.hook(key + "/glucose", "POST", payload)[0], 200);
  const context = { window: {}, pcCall: async () => (await shortcuts.handle("GET"))[1] };
  vm.runInNewContext(ai, context);
  const read = async () => JSON.parse(await context.window.glucoseForAI());
  const pc = await read();
  assert.deepEqual(pc.camaps_notifications.observations, {
    carbsShown: { value: 18, unit: "g", notification_posted_at: new Date(at - 600000).toISOString() }
  });
  assert.deepEqual(pc.camaps_screen.observations, {
    activeInsulin: { value: 0, unit: "U", screen_seen_at: new Date(seenAt).toISOString() },
    infusionRate: { value: 0.6, unit: "U/h", screen_seen_at: new Date(seenAt).toISOString() },
    bolusReviewUnits: { value: 1.2, unit: "U", screen_seen_at: new Date(seenAt).toISOString() },
    boostSecondsSeen: { value: 10800, unit: "s", screen_seen_at: new Date(seenAt).toISOString() }
  });
  shortcuts.hook(key + "/glucose", "POST", JSON.stringify({ v: 106, at: at - 1 }));
  assert.deepEqual((await read()).camaps_screen, pc.camaps_screen);
  shortcuts.hook(key + "/glucose", "POST", JSON.stringify({ v: 106, at: at + 1 }));
  assert.equal((await read()).camaps_screen, undefined);
  assert.equal((await read()).camaps_notifications, undefined);
});
