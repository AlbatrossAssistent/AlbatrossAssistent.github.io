const { create, view, act, perspective, advance, vote, speak, validText, decide } = require("../public/nightjar"),
  assert = require("node:assert/strict");
for (const mode of ["Impostor", "Werewolf"])
  for (let i = 0; i < 60; i++) {
    const g = create(mode, "Random", "Random", true, mode === "Impostor" ? 4 + (i % 7) : 6 + (i % 9));
    const other = g.players.find((p) => p !== g.viewer);
    const snapshot = JSON.stringify(perspective(g, other)),
      viewer = g.viewer;
    g.viewer = other;
    assert.equal(JSON.stringify(perspective(g, other)), snapshot);
    g.viewer = viewer;
    g.players.forEach((p) => p.notes.push("private-" + p.name));
    for (const seat of g.players) {
      assert(!("notes" in view(g, seat).you));
      assert(!JSON.stringify(view(g, seat)).includes("private-"));
      assert.deepEqual(perspective(g, seat).you.notes, seat.notes);
    }
    let steps = 0;
    while (!g.winner) {
      assert(++steps < 300);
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
        assert(
          x.players.every(
            (q) =>
              Object.keys(q).join() ===
              (x === publicView && !g.secret && (!q.alive || g.players.find((a) => a.name === q.name).revealed)
                ? "name,alive,role"
                : "name,alive"),
          ),
        );
        if (g.secret && p.role === "Impostor") assert(!JSON.stringify(x).includes(g.secret));
      }
      assert.equal(publicView.turn, actor === viewer);
      if (v.legalTargets.length && !(g.phase === "Night" && ["Doctor", "Cupid"].includes(actor.role)))
        assert(!v.legalTargets.includes(actor.name));
      act(
        g,
        v.legalTargets.at(-1) ||
          (g.phase === "Discussion" ? null : (g.round === 1 ? "hint" : "other") + actor.name),
      );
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
assert.equal(g.phase, "Clues");
assert.equal(g.round, 2);
assert.throws(() => vote(g));
for (const seat of g.order) {
  assert.equal(view(g).speaker, seat);
  assert.throws(() => act(g, "hint" + seat));
  act(g, "other" + seat);
}
assert.equal(g.phase, "Discussion");
const name = g.queue.at(-1).name;
speak(g, g.viewer, name + ", what was your clue about?");
assert.equal(g.queue[0].name, name);
assert.equal(g.queue.length, 3);
assert.equal(new Set(g.queue).size, 3);
assert(!g.queue.includes(g.viewer));
const n = g.events.length;
act(g, null);
assert.equal(g.events.length, n);
while (g.queue.length) act(g, null);
assert.equal(g.phase, "Discussion");
// A public claim should not turn into a private question or empty the queue.
const suspects = g.players.filter((p) => p !== g.viewer);
const [a, b] = suspects;
speak(g, g.viewer, a.name + " seems suspicious. What about " + b.name + "?");
assert(!g.events.at(-1).to);
assert(g.queue.includes(a) && g.queue.includes(b));
const topics = new Set();
for (let i = 0; i < 3; i++) {
  const actor = g.queue[0];
  const v = perspective(g, actor);
  assert(!v.conversation.directedToYou);
  const { focus, evidence } = v.conversation.review;
  assert.equal(evidence.length, 5);
  assert(evidence.every((e) => e.clues.length === 2));
  assert.notEqual(actor.name, focus);
  if (i < 2) assert(![a.name, b.name].includes(focus));
  topics.add(focus);
  act(g, i === 0 ? a.name + " seems unsure." : null);
}
assert.equal(topics.size, 3);
speak(g, g.viewer, "What do you think about " + a.name + "?");
assert(!g.events.at(-1).to);
assert.equal(g.queue[0], a);
speak(g, g.viewer, "Why, " + b.name + "?");
assert.equal(g.events.at(-1).to, b.name);
assert.equal(g.queue[0], b);
speak(g, g.viewer, "I have a question");
speak(g, g.viewer, "Who is bluffing?");
vote(g);
assert(view(g).turn);
const { castBallot } = require("../public/nightjar");
const early = g.queue.at(-1),
  choice = g.queue[1].name;
castBallot(g, early, choice);
assert.deepEqual(view(g).voted, [early.name]);
assert(view(g).turn);
assert(!("voted" in perspective(g, g.queue[1])));
assert.throws(() => castBallot(g, early, choice));
act(g, view(g).targets[0]);
assert.deepEqual(view(g).voted, [early.name, g.viewer.name]);
assert(!view(g).turn);
assert(!JSON.stringify(perspective(g, g.queue[0])).includes("ballots"));
const { decks, reserveClues } = require("../public/nightjar");
const expectedDecks = [
  "Fruits & Vegetables",
  "Common Occupations",
  "Household Objects",
  "Animal Species",
  "Famous Landmarks & Places",
];
for (const category of expectedDecks) assert.equal(Object.keys(decks[category]).length, 31);
for (const [category, deck] of Object.entries(decks)) {
  for (const [secret, info] of Object.entries(deck)) {
    const game = create("Impostor", "Insider", category);
    game.secret = secret;
    game.hint = info.split(" ")[0];
    advance(game);
    const impostor = game.players.find((p) => p.role === "Impostor");
    const spy = perspective(game, impostor);
    assert(!spy.you.word);
    assert(spy.you.hint && validText(game, spy.you.hint), secret);
    assert(!validText(game, secret.toUpperCase()), secret);
    assert(!validText(game, "I think it is " + secret.toLowerCase() + "!"), secret);
    for (const seat of [spy, perspective(game, game.viewer)]) {
      const backup = reserveClues(seat).filter((clue) => validText(game, clue));
      assert(new Set(backup).size >= 12, category + " / " + secret);
    }
    game.phase = "Guess";
    game.queue = [impostor];
    act(game, secret.toUpperCase().replaceAll(" ", "  "));
    assert.equal(game.winner, "Impostor");
  }
}
function wordGame(role, caught, hint = true) {
  const game = create("Impostor", role, "Food", hint);
  const impostor = game.players.find((p) => p.role === "Impostor");
  const insider = game.players.find((p) => p.role === "Insider");
  assert.equal(game.category, "Food");
  assert.equal(!!perspective(game, impostor).you.hint, hint);
  assert.equal(perspective(game, insider).you.hint, undefined);
  advance(game);
  for (let i = 0; i < 12; i++) act(game, "clue" + String.fromCharCode(97 + i));
  assert.equal(game.phase, "Discussion");
  vote(game);
  const target = caught ? impostor : insider;
  while (game.phase === "Vote")
    act(game, game.queue[0] === target ? (caught ? insider : impostor).name : target.name);
  if (caught) {
    assert.equal(game.phase, "Guess");
    assert.equal(game.queue[0], impostor);
    assert.equal(view(game).reveal, "");
    const v = perspective(game, impostor);
    assert.equal(v.clues.length, 12);
    assert(!JSON.stringify(v).includes(game.secret));
  }
  return game;
}
assert.equal(wordGame("Insider", false, false).winner, "Impostor");
for (const role of ["Impostor", "Insider"])
  for (const correct of [true, false]) {
    const game = wordGame(role, true);
    assert.equal(view(game).turn, role === "Impostor");
    assert.throws(() => act(game, "two words"));
    act(game, correct ? game.secret.toUpperCase() : "banana");
    assert.equal(game.winner, correct ? "Impostor" : "Insiders");
    assert.throws(() => act(game, game.secret));
  }
const { rolesFor, addressOnMap, instruction } = require("../public/nightjar");
for (const invalid of [5, 15, 9.5, NaN]) assert.throws(() => rolesFor("Werewolf", invalid));
for (let size = 6; size <= 14; size++) {
  const roles = rolesFor("Werewolf", size);
  assert.equal(roles.length, size);
  assert.equal(roles.filter((r) => r === "Werewolf").length, size < 9 ? 1 : size < 12 ? 2 : 3);
  const addresses = new Set();
  for (let i = 0; i < size; i++) {
    const { x, y } = addressOnMap(i, size);
    assert(x > 0 && x < 1 && y > 0 && y < 1);
    addresses.add(x + ":" + y);
  }
  assert.equal(addresses.size, size);
  for (const role of new Set(roles)) {
    const game = create("Werewolf", role, "Random", true, size);
    advance(game);
    assert.equal(game.viewer.role, role);
    const card = perspective(game, game.viewer);
    if (role === "Mason")
      assert.equal(card.you.mason, game.players.find((p) => p !== game.viewer && p.role === "Mason").name);
    if (role === "Werewolf")
      assert.equal(
        card.you.packmate.split(", ").filter(Boolean).length,
        roles.filter((r) => r === role).length - 1,
      );
    assert(!/peek/i.test(instruction(card)));
  }
}
function nightCase(role = "Villager", size = 9) {
  const game = create("Werewolf", role, "Random", true, size);
  advance(game);
  const find = (r) => game.players.find((p) => p.role === r);
  return {
    game,
    house: find("Villager"),
    wolf: find("Werewolf"),
    cupid: find("Cupid"),
    seer: find("Seer"),
    doctor: find("Doctor"),
  };
}
{
  const { game, house, wolf, cupid, seer, doctor } = nightCase("Cupid");
  assert(view(game).targets.includes(cupid.name));
  act(game, wolf.name);
  assert.equal(view(game).you.firstLove, wolf.name);
  assert(!view(game, seer).you.firstLove);
  assert.throws(() => act(game, wolf.name));
  act(game, house.name);
  assert.equal(view(game, house).you.spouse, wolf.name);
  assert.equal(view(game, wolf).you.spouse, house.name);
  assert(view(game, wolf).you.mixed);
  assert(!view(game, doctor).you.married);
  assert(!view(game, seer).you.spouse);
  while (game.phase === "Night") act(game, game.queue[0] === seer ? wolf.name : house.name);
  assert(house.alive && wolf.alive);
  assert.equal(view(game, seer).result, wolf.name + " · Werewolf · Married");
  assert(!JSON.stringify(view(game, doctor)).includes("Werewolf · Married"));
  advance(game);
  vote(game);
  while (game.queue.length) act(game, game.queue[0] === house ? cupid.name : house.name);
  assert(!house.alive && !wolf.alive);
  assert.equal(game.phase, "Verdict");
  advance(game);
  assert(!game.queue.includes(cupid));
}
{
  const { game, house, wolf, cupid, seer } = nightCase("Seer", 6);
  act(game, cupid.name);
  act(game, wolf.name);
  act(game, house.name);
  act(game, house.name);
  assert.equal(view(game).result, house.name + " · Villager · Unmarried");
  advance(game);
  vote(game);
  const spare = game.players.find((p) => p.alive && p.role === "Villager");
  while (game.queue.length) act(game, game.queue[0] === spare ? seer.name : spare.name);
  advance(game);
  act(game, seer.name);
  act(game, wolf.name);
  advance(game);
  vote(game);
  const last = game.players.find((p) => p.alive && p.role === "Villager");
  while (game.queue.length) act(game, game.queue[0] === last ? cupid.name : last.name);
  assert.equal(game.winner, "Lovers");
}
{
  const { game, house, wolf, doctor, seer, cupid } = nightCase("Doctor");
  act(game, house.name);
  act(game, wolf.name);
  while (game.phase === "Night") act(game, game.queue[0] === doctor ? doctor.name : house.name);
  assert(!house.alive && !wolf.alive);
  assert.match(seer.notes.at(-1), /Villager · Married/);
  assert(!JSON.stringify(view(game, cupid)).includes("Villager · Married"));
}
{
  const { game, house, wolf, cupid, seer, doctor } = nightCase("Prince", 10);
  const prince = game.viewer,
    mayor = game.players.find((p) => p.role === "Mayor");
  act(game, cupid.name);
  act(game, doctor.name);
  while (game.phase === "Night") act(game, house.name);
  advance(game);
  vote(game);
  // One extra vote from the Mayor breaks a 4-4 tie.
  const others = game.players.filter((p) => ![prince, mayor, house].includes(p));
  castBallot(game, mayor, prince.name);
  castBallot(game, house, prince.name);
  castBallot(game, prince, house.name);
  others.forEach((p, i) => castBallot(game, p, i < 2 ? prince.name : i < 5 ? house.name : mayor.name));
  assert(prince.alive && prince.revealed && house.alive);
  assert.equal(view(game, wolf).players.find((p) => p.name === prince.name).role, "Prince");
  advance(game);
  while (game.phase === "Night") act(game, game.queue[0] === doctor ? doctor.name : house.name);
  advance(game);
  vote(game);
  while (game.queue.length) act(game, game.queue[0] === prince ? seer.name : prince.name);
  assert(!prince.alive);
}
const { validGuestMove } = require("../public/nightjar");
{
  const g = create("Impostor", "Insider");
  const guest = g.players.find((p) => p.role === "Impostor");
  const other = g.players.find((p) => p !== guest && p !== g.viewer);
  g.guests = new Map([[guest, "remote"]]);
  assert(!view(g, guest).you.word);
  assert(!view(g, guest).players.some((p) => p.role));
  assert.equal(view(g).you.word, g.secret);
  advance(g);
  g.queue = [guest];
  assert(validGuestMove(g, guest, "unrelated"));
  assert(!validGuestMove(g, other, "unrelated"));
  assert(!validGuestMove(g, guest, g.secret));
  g.phase = "Discussion";
  speak(g, guest, "Anyone here?");
  assert(!g.queue.includes(guest) && !g.queue.includes(g.viewer));
  speak(g, g.viewer, "@" + guest.name + " what do you think?");
  assert(!g.queue.includes(guest) && !g.queue.includes(g.viewer));
  vote(g);
  assert(view(g, guest).turn);
  castBallot(g, guest, other.name);
  assert(!view(g, guest).turn);
  assert.deepEqual(view(g).voted, [guest.name]);
  assert(!view(g).ballots);
  assert.throws(() => castBallot(g, guest, other.name));
}
{
  const { game, house, cupid } = nightCase();
  game.guests = new Map([[cupid, "remote"]]);
  assert(validGuestMove(game, cupid, house.name));
  act(game, house.name);
  assert(!validGuestMove(game, cupid, house.name));
  act(game, cupid.name);
  const wolf = game.queue[0];
  game.guests.set(wolf, "remote");
  assert(validGuestMove(game, wolf, house.name));
  assert(!validGuestMove(game, wolf, wolf.name));
  assert(!view(game).windows);
  assert(!view(game, wolf).you.word);
}
{
  const { portrait, dressSeats } = require("../public/nightjar");
  const g = create("Werewolf", "Doctor");
  const roles = g.players.map((p) => p.role);
  const [friend, other] = g.players.filter((p) => p !== g.viewer);
  const wanted = friend.name;
  dressSeats(g, [
    [g.viewer, wanted],
    [friend, wanted],
    [other, "not a character"],
  ]);
  assert.equal(g.viewer.name, wanted);
  assert.equal(new Set(g.players.map((p) => p.name)).size, g.players.length);
  assert.deepEqual(
    g.players.map((p) => p.role),
    roles,
  );
  const pictures = g.players.map((p) => {
    const blocks = [];
    portrait(p.name, (color, x, y, w, h) => {
      assert([x, y, w, h].every(Number.isInteger));
      assert(x >= 0 && y >= 0 && x + w <= 20 && y + h <= 20);
      blocks.push([color, x, y, w, h]);
    });
    return JSON.stringify(blocks);
  });
  assert.equal(new Set(pictures).size, g.players.length);
}
{
  const { portrait, validLook, initialLook, optionsByPart, dressSeats } = require("../public/nightjar");
  function pixels(look, full) {
    const raster = Array(20 * (full ? 36 : 20)).fill("");
    portrait(
      "Mira",
      (color, x, y, w, h) => {
        assert(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(color));
        assert([x, y, w, h].every(Number.isInteger));
        assert(w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= 20 && y + h <= (full ? 36 : 20));
        for (let j = y; j < y + h; j++)
          for (let i = x; i < x + w; i++)
            raster[j * 20 + i] = color.length === 9 ? raster[j * 20 + i] + color : color;
      },
      look,
      full,
    );
    return raster.join(",");
  }
  for (const [key, items] of Object.entries(optionsByPart)) {
    const variants = new Set();
    for (let i = 0; i < items.length; i++) {
      const look = { ...initialLook, [key]: i };
      if (key === "fabric") look.hat = 2;
      assert.deepEqual(validLook(look), look);
      pixels(look, false);
      variants.add(pixels(look, true));
    }
    assert.equal(variants.size, items.length, key + " should change the sprite");
    for (const invalid of [-1, items.length, 0.5, "0", null, undefined])
      assert.equal(validLook({ ...initialLook, [key]: invalid }), null);
  }
  assert.equal(validLook(null), null);
  for (const mode of ["Impostor", "Werewolf"]) {
    const g = create(mode, "Random"),
      friend = g.players.find((p) => p !== g.viewer);
    const second = { ...initialLook, shoes: 2, hat: 4, glasses: 3, coat: 3 };
    dressSeats(g, [
      [g.viewer, "Mira", initialLook],
      [friend, "Mira", { ...second, role: "fake", html: "untrusted" }],
    ]);
    assert.equal(g.viewer.name, "Mira");
    assert.notEqual(friend.name, g.viewer.name);
    for (const observer of [g.viewer, friend]) {
      const seats = view(g, observer).players;
      assert.deepEqual(seats.find((p) => p.name === g.viewer.name).look, initialLook);
      assert.deepEqual(seats.find((p) => p.name === friend.name).look, second);
      assert.equal(seats.filter((p) => p.look).length, 2);
      assert(!perspective(g, observer).players.some((p) => "look" in p));
    }
  }
}
{
  const { cleanName, dressSeats, initialLook, addressed, mentionedSeats } = require("../public/nightjar");
  for (const bad of ["", "   ", "<b>Alex</b>", "a\nb", "@Me", '"Ada"', {}, null, "a".repeat(17)])
    assert.equal(cleanName(bad), "");
  for (const name of ["Élodie", "Alex Kim", "猫_7", "Ali-Reza", "O’Neil", "O'Neil", "123"])
    assert.equal(cleanName(name), name);
  assert.equal(cleanName("  Zoe\u0308   Sky "), "Zoë Sky");
  const game = create("Werewolf", "Cupid", "Random", true, 14);
  const [first, second, third, fourth, other] = game.players;
  dressSeats(game, [
    [first, "Alex", initialLook],
    [second, "Alex Kim", initialLook],
    [third, "ALEx Kim", initialLook],
    [fourth, "O’Neil", initialLook],
    [other, "<bad>", initialLook],
  ]);
  assert.equal(new Set(game.players.map((p) => p.name.toLowerCase())).size, 14);
  assert.equal(third.name, "ALEx Kim-2");
  assert.equal(addressed(game, other, "Hi Alex Kim, why?"), second);
  assert.equal(addressed(game, other, "Why, alex kim-2?"), third);
  assert.equal(addressed(game, other, "@O'Neil how did you vote?"), fourth);
  assert.equal(addressed(game, other, "@Alex what did Alex Kim do?"), first);
  assert.deepEqual(mentionedSeats(game, "Alex Kim-2 voted for Alex Kim."), [third, second]);
  assert(!mentionedSeats(game, "Alexander").includes(first));
  advance(game);
  act(game, second.name);
  act(game, third.name);
  assert.equal(view(game, second).you.spouse, third.name);
  const imp = create("Impostor", "Insider", "Food", true, 10),
    secret = imp.secret;
  dressSeats(imp, [[imp.viewer, secret, initialLook]]);
  assert.notEqual(imp.secret, secret);
  assert.equal(imp.hint, decks[imp.category][imp.secret].split(" ")[0]);
}
const w = create("Werewolf", "Werewolf");
const role = (name) => w.players.find((p) => p.role === name);
const victim = role("Villager"),
  doctor = role("Doctor"),
  cupid = role("Cupid"),
  seer = role("Seer"),
  mate = w.players.find((p) => p !== w.viewer && p.role === "Werewolf");
assert.equal(w.players.length, 9);
advance(w);
assert.equal(w.queue.length, 6);
act(w, cupid.name);
act(w, doctor.name);
assert.equal(w.queue[0], mate);
act(w, victim.name);
assert.equal(view(w).you.suggestedTarget, victim.name);
assert(!perspective(w, seer).you.suggestedTarget);
assert.equal(w.queue[0], w.viewer);
assert.throws(() => act(w, mate.name));
const before = perspective(w, seer);
act(w, victim.name);
assert.deepEqual(perspective(w, seer), before);
while (w.queue.length) act(w, w.queue[0] === seer ? w.viewer.name : victim.name);
assert.equal(w.phase, "Dawn");
assert(victim.alive);
assert.match(seer.notes[0], /Werewolf · Unmarried/);
assert(!JSON.stringify(view(w)).includes(seer.notes[0]));
advance(w);
speak(w, w.viewer, "@" + doctor.name + " should " + seer.name + " speak?");
assert.equal(w.queue[0], doctor);
assert.equal(w.queue[1], seer);
assert(perspective(w, doctor).conversation.directedToYou);
act(w, "Wait until tomorrow.");
assert.equal(w.queue[0], seer);
assert(perspective(w, seer).conversation.otherExchange);
speak(w, w.viewer, "What if we need help today?");
assert.equal(w.queue[0], doctor);
assert.deepEqual(perspective(w, doctor).conversation.yourEarlierStatements, ["Wait until tomorrow."]);
act(w, null);
assert.equal(w.queue.length, 2);
const interjector = w.queue[0];
assert(!perspective(w, interjector).conversation.directedToYou);
act(w, "We can compare the votes today.");
assert.equal(w.events.at(-1).name, interjector.name);
assert(!w.queue.length);
speak(w, w.viewer, "Anyone have an idea?");
const listener = w.players.find((p) => p !== w.viewer && p !== w.queue[0]);
act(w, listener.name + ", what did you learn?");
assert.equal(w.queue[0], listener);
assert.equal(new Set(w.queue).size, w.queue.length);
act(w, "Very little.");
while (w.queue.length) act(w, null);
assert(!w.queue.length);
vote(w);
const out = w.players.find((p) => p.role === "Villager" && p !== victim);
while (w.queue.length) act(w, w.queue[0] === out ? victim.name : out.name);
advance(w);
assert(w.queue.includes(mate) && w.queue.includes(w.viewer));
assert(!perspective(w, doctor).legalTargets.includes(victim.name));
while (w.queue.length) act(w, w.queue[0] === doctor ? doctor.name : victim.name);
assert(!victim.alive);
advance(w);
assert.throws(() => speak(w, victim, "Hello"));
const { movieFrame, titleScene } = require("../public/nightjar");
function titlePixels(mask, person, tick = 0) {
  const pixels = [];
  titleScene(
    (color, ...coords) => {
      assert(coords.every(Number.isInteger));
      pixels.push([color, ...coords]);
    },
    mask,
    240,
    96,
    { cover: true, person, tick },
  );
  return pixels;
}
for (const mask of [true, false]) {
  const art = titlePixels(mask, true);
  assert.deepEqual(art, titlePixels(mask, true));
  assert.notDeepEqual(art, titlePixels(mask, false));
  assert.notDeepEqual(art, titlePixels(mask, true, 31));
}
assert.notDeepEqual(titlePixels(true, true), titlePixels(false, true));

// The first animation callback may have a timestamp before the scene started.
function ballotPixels(t) {
  const pixels = [];
  movieFrame(
    {
      fillRect(...coords) {
        pixels.push(coords);
      },
    },
    317,
    227,
    t,
    {
      phase: "Tally",
      title: "Votes revealed",
      subtitle: "All ballots are in.",
      round: 1,
      ballots: Array.from({ length: 10 }, (_, i) => ["A" + i, "B" + i]),
    },
  );
  return pixels;
}
assert.deepEqual(ballotPixels(-0.001), ballotPixels(0));
assert.notDeepEqual(ballotPixels(0), ballotPixels(1));
const canvas = {
  fillRect(...coords) {
    assert(coords.every(Number.isInteger));
  },
};
for (const [width, height] of [
  [170, 301],
  [317, 227],
])
  for (const phase of [
    "Clues",
    "Night",
    "Verdict",
    "Dawn",
    "Finished",
    "Choice",
    "Bond",
    "Village",
    "Vote",
    "Tally",
    "Discussion",
    "Guess",
  ])
    for (const t of [0, 0.24, 0.6, 0.75, 0.85, 1])
      movieFrame(canvas, width, height, t, {
        phase,
        mask:
          phase === "Clues" ||
          phase === "Guess" ||
          (["Discussion", "Finished", "Vote", "Tally"].includes(phase) && t > 0.5),
        role: t > 0.5 ? "Werewolf" : "Doctor",
        homes: w.players.map((p, i) => ({ name: p.name, enabled: i !== 0 })),
        asleep: t > 0.4,
        players: w.players,
        partner: "Mira",
        subject: "Rory",
        fallen: [{ name: "Iris" }, { name: "Noah" }],
        tick: Math.floor(t * 12),
        growth: t,
        hover: 4,
        selected: t > 0.4 ? 8 : -1,
        ballots: w.players.map((p, i) => [p.name, w.players[(i + 1) % 9].name]),
        count: 6,
        index: 2,
        initial: "A",
        round: 1,
        title: "The village sleeps",
        subtitle: "The village doors close. The pack wakes.",
      });
async function stream() {
  global.api = async () => ({ json: async () => ({ message: { content: '{"answer":""}' } }) });
  for (const category of ["Places", "Animals", "Objects", "Food"]) {
    const game = create("Impostor", "Insider", category);
    advance(game);
    for (let turn = 0; turn < 12; turn++) {
      const answer = await decide(game, "test");
      assert(validText(game, answer));
      act(game, answer);
    }
    assert.equal(game.phase, "Discussion");
  }

  global.getCaps = async () => ["thinking"];
  const ai = wordGame("Insider", true);
  global.api = async (_, opts) => {
    const payload = JSON.parse(opts.body);
    assert(!payload.stream);
    assert.equal(payload.think, true);
    assert(payload.options.num_predict > 48);
    assert(!payload.messages[1].content.includes(ai.secret));
    return { json: async () => ({ message: { content: JSON.stringify({ answer: ai.secret }) } }) };
  };
  act(ai, await decide(ai, "test"));
  assert.equal(ai.winner, "Impostor");
  delete global.getCaps;
  let raw = '{"respond":false,"answer":"ignored text "}',
    parts = [];
  global.api = async (path, opts) => {
    const payload = JSON.parse(opts.body);
    assert.equal(path, "/api/chat");
    assert(payload.stream);
    assert(payload.messages[1].content.startsWith(JSON.stringify(perspective(w, w.queue[0]))));
    return { body: { getReader() {} } };
  };
  global.readNdjson = async (_, emit) => {
    for (const content of raw) emit({ message: { content } });
  };
  const run = () => decide(w, "test", undefined, (_, text) => parts.push(text));
  assert.equal(await run(), null);
  assert.deepEqual(parts, []);
  speak(w, w.viewer, "@" + doctor.name + " why wait?");
  raw = '{"answer":"The vote is close."}';
  assert.equal(await run(), "The vote is close.");
  assert.deepEqual(parts, ["The", "The vote", "The vote is"]);
  console.log(
    "120 simulated games, role privacy, two clue rounds, last guesses, backup clues, targeting, streaming and pixel frames passed",
  );
}
stream().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
