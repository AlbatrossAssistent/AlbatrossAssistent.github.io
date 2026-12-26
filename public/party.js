"use strict";
// AI games → Party: small games for a few people round one screen, just for fun.
//   Lie detector: the camera and the microphone (both optional) move a needle by how much you fidget, how loud you get and how long you
//     wait, and luck does the rest. No face can show a lie, so neither can this: the page says so, always. Nothing is recorded,
//     nothing leaves the device.
//   Read my lips: one player sees a secret word and says it without a sound, the others guess. Two teams, a minute each.
//   Crack the code: think of a made-up code, Moonbase finds it from your hints (how many digits are right), like Mastermind.
//   Moonbase reads lips / guesses your writing: you teach it a few words by mouthing each (or writing it with the paper out of sight), then
//     it guesses which one you do (motion.js). It only knows the words you taught it, only words with letters (no codes), and forgets
//     them when the page closes. The camera picture stays on the device.
// Its words are here in both languages (the page is data-language, so language.js leaves it alone). Uses the main page's $, esc.
(() => {
// ---------- Crack the code: the thinking, without any page (test/party.js) ----------
// [in the right place, in the code but elsewhere]
function score(code, guess) {
  let here = 0; const a = {}, b = {};
  for (let i = 0; i < code.length; i++) { if (code[i] === guess[i]) here++; else { a[code[i]] = (a[code[i]] || 0) + 1; b[guess[i]] = (b[guess[i]] || 0) + 1; } }
  let near = 0; for (const d in b) near += Math.min(b[d], a[d] || 0);
  return [here, near];
}
const allCodes = (n) => Array.from({ length: 10 ** n }, (_, i) => String(i).padStart(n, "0"));
const fitting = (codes, tries) => codes.filter((c) => tries.every((t) => { const [h, n] = score(c, t.guess); return h === t.here && n === t.near; }));
// the next guess: of a few dozen that could be it (and a few that couldn't), the one whose answer leaves the fewest on average
function nextGuess(left, n, first, rnd = Math.random) {
  if (first) return n === 4 ? "1123" : "112";
  if (left.length <= 2) return left[0] || "";
  const some = (list, k) => (list.length <= k ? list : Array.from({ length: k }, () => list[Math.floor(rnd() * list.length)]));
  const sample = some(left, 400), all = allCodes(n); let best = left[0], cost = Infinity;
  for (const g of [...some(left, 60), ...some(all, 60)]) {
    const m = {}; for (const c of sample) { const k = score(c, g).join(); m[k] = (m[k] || 0) + 1; }
    let s = 0; for (const k in m) s += m[k] * m[k];
    if (s < cost) { cost = s; best = g; }
  }
  return best;
}
// the needle, 0 (calm) to 1 (wild): what was measured counts for a bit over half, luck for the rest
const needle = (o, rnd = Math.random) => {
  const c = (x) => Math.max(0, Math.min(1, Number(x) || 0)), seen = [o.move, o.voice, o.wait].filter((x) => x != null).map(c);
  const m = seen.length ? seen.reduce((a, b) => a + b, 0) / seen.length : rnd();
  return c(.55 * m + .45 * rnd());
};
if (typeof module !== "undefined") { module.exports = { score, allCodes, fitting, nextGuess, needle }; if (typeof document === "undefined") return; }

const de = () => document.documentElement.lang === "de", T = (en, d) => (de() ? d : en);
const pick = (list, st, key) => { const used = (st[key] = st[key] && st[key].length < list.length ? st[key] : []); const free = list.map((_, i) => i).filter((i) => !used.includes(i)); const i = free[Math.floor(Math.random() * free.length)]; used.push(i); return list[i]; };
const G = { box: null, game: "lie", used: {}, timers: new Set(), stream: null, ac: null, raf: 0, run: 0 };
const later = (f, ms) => { const t = setTimeout(() => { G.timers.delete(t); f(); }, ms); G.timers.add(t); return t; };
const every = (f, ms) => { const t = setInterval(f, ms); G.timers.add(t); return t; };
const q = (s) => G.box && G.box.querySelector(s);

// ---------- Lie detector ----------
const QUESTIONS = [
  ["Have you ever blamed a fart on someone else?", "Hast du schon mal einen Pups auf jemand anderen geschoben?"], ["Did you really brush your teeth this morning?", "Hast du dir heute Morgen wirklich die Zähne geputzt?"],
  ["Have you ever pretended to like a present?", "Hast du schon mal so getan, als ob dir ein Geschenk gefällt?"], ["Do you sing in the shower?", "Singst du unter der Dusche?"],
  ["Have you ever eaten the last biscuit and said nothing?", "Hast du schon mal den letzten Keks gegessen und nichts gesagt?"], ["Do you talk to your pet or your plants?", "Redest du mit deinem Haustier oder deinen Pflanzen?"],
  ["Have you ever waved at someone who wasn't waving at you?", "Hast du schon mal jemandem zurückgewinkt, der gar nicht dich meinte?"], ["Is your phone screen dirty right now?", "Ist dein Handybildschirm gerade schmutzig?"],
  ["Have you ever pretended to be asleep?", "Hast du schon mal so getan, als ob du schläfst?"], ["Do you read the instructions first?", "Liest du zuerst die Anleitung?"],
  ["Have you ever laughed at a joke you didn't understand?", "Hast du schon mal über einen Witz gelacht, den du nicht verstanden hast?"], ["Are you the best driver in this room?", "Fährst du am besten von allen hier?"],
  ["Have you ever sniffed socks to check if they're clean?", "Hast du schon mal an Socken gerochen, ob sie noch gehen?"], ["Do you dance when nobody is watching?", "Tanzt du, wenn keiner zuschaut?"],
  ["Did you cheat at the last board game?", "Hast du beim letzten Brettspiel geschummelt?"], ["Have you ever said “I'm on my way” while still in bed?", "Hast du schon mal „Bin unterwegs“ geschrieben und lagst noch im Bett?"],
  ["Do you like pineapple on pizza?", "Magst du Ananas auf der Pizza?"], ["Have you ever talked to yourself in the mirror?", "Hast du schon mal vor dem Spiegel mit dir selbst geredet?"],
  ["Are you enjoying this game?", "Macht dir dieses Spiel Spaß?"], ["Would you survive a zombie attack?", "Würdest du einen Zombieangriff überleben?"],
];
const VERDICTS = {
  calm: [["TRUTH", "WAHR"], ["Calm as a fridge.", "Ruhig wie ein Kühlschrank."], ["An angel sits here. Or a very good actor.", "Hier sitzt ein Engel. Oder ein sehr guter Schauspieler."], ["The needle fell asleep.", "Die Nadel ist eingeschlafen."]],
  mid: [["SUSPICIOUS", "VERDÄCHTIG"], ["True, but you left something out.", "Stimmt, aber du hast etwas weggelassen."], ["Your eyebrow knows more than you say.", "Deine Augenbraue weiß mehr, als du sagst."], ["Ask again, with a biscuit.", "Frag noch mal, mit einem Keks."]],
  wild: [["LIE!", "GELOGEN!"], ["The needle wants a holiday.", "Die Nadel will Urlaub."], ["Pinocchio called. He's jealous.", "Pinocchio hat angerufen. Er ist neidisch."], ["Even the chair didn't believe that.", "Das hat nicht mal der Stuhl geglaubt."]],
};
function release() {
  G.run++; for (const t of G.timers) { clearTimeout(t); clearInterval(t); } G.timers.clear(); cancelAnimationFrame(G.raf);
  if (G.stream) G.stream.getTracks().forEach((t) => t.stop()); G.stream = null; if (G.ac) G.ac.close().catch(() => {}); G.ac = null;
}
function setNeedle(v) { const n = q(".pt-needle"); if (n) n.style.transform = `rotate(${-80 + 160 * v}deg)`; }
function lie() {
  q("#ptBody").innerHTML = `
    <div class="pt-card pt-lie">
      <div class="pt-note">${T("Just for fun. Nobody can see a lie in a face, and neither can this: the needle follows movement, voice and a lot of luck.", "Nur zum Spaß. Niemand kann eine Lüge im Gesicht sehen, und das hier auch nicht: Die Nadel folgt Bewegung, Stimme und viel Glück.")}</div>
      <div class="pt-q" id="ptQ"></div>
      <div class="pt-see"><video id="ptVid" playsinline muted autoplay hidden></video>
        <svg viewBox="0 0 220 128" class="pt-dial" aria-hidden="true"><defs><linearGradient id="ptGr"><stop stop-color="#34c759"/><stop offset=".5" stop-color="#ffcc00"/><stop offset="1" stop-color="#ff3b30"/></linearGradient></defs>
          <path d="M20 112A90 90 0 0 1 200 112" fill="none" stroke="url(#ptGr)" stroke-width="16" stroke-linecap="round"/><g class="pt-needle"><path d="M107 112 110 34 113 112Z" fill="currentColor"/></g><circle cx="110" cy="112" r="9" fill="currentColor"/></svg></div>
      <div class="pt-say" id="ptSay" aria-live="polite"></div>
      <div class="pt-row"><button class="btn primary" type="button" id="ptGo">${T("Answer now", "Jetzt antworten")}</button><button class="btn" type="button" id="ptNew">${T("Another question", "Andere Frage")}</button>
        <button class="btn" type="button" id="ptCam">${T("Use camera and microphone", "Kamera und Mikrofon nutzen")}</button></div>
      <div class="pt-small" id="ptCamNote">${T("Works without them too. Nothing is recorded or sent anywhere.", "Geht auch ohne. Nichts wird aufgenommen oder verschickt.")}</div>
    </div>`;
  const ask = () => { q("#ptQ").textContent = T(...pick(QUESTIONS, G.used, "q")); q("#ptSay").textContent = T("Ask someone this, or make up your own question.", "Stell jemandem diese Frage oder denk dir selbst eine aus."); q("#ptSay").className = "pt-say"; setNeedle(.1); };
  ask(); q("#ptNew").onclick = ask; q("#ptGo").onclick = test;
  q("#ptCam").onclick = async (e) => {
    const b = e.currentTarget, run = G.run; b.disabled = true;
    const get = (c) => navigator.mediaDevices.getUserMedia(c);
    let s = null; try { s = await get({ video: { facingMode: "user", width: { ideal: 640 } }, audio: true }).catch(() => get({ video: { facingMode: "user" } })).catch(() => get({ audio: true })); } catch {}
    if (run !== G.run) { s?.getTracks().forEach((t) => t.stop()); return; }        // left the game meanwhile
    if (!s) { b.disabled = false; q("#ptCamNote").textContent = T("No camera or microphone here (or not allowed). Luck decides alone.", "Keine Kamera und kein Mikrofon hier (oder nicht erlaubt). Das Glück entscheidet allein."); return; }
    G.stream = s; b.hidden = true;
    if (s.getVideoTracks().length) { const v = q("#ptVid"); v.srcObject = s; v.hidden = false; v.play().catch(() => {}); }
  };
}
function test() {
  const run = G.run, v = q("#ptVid"), go = q("#ptGo"), other = q("#ptNew"), say = q("#ptSay"), m = { move: null, voice: null, wait: null }; go.disabled = other.disabled = true;
  say.className = "pt-say"; say.textContent = T("Speak! The machine is listening…", "Sprich! Die Maschine hört zu…");
  // movement: how much a tiny grey copy of the picture changes; voice: how loud; waiting: how long until the first sound
  const cv = document.createElement("canvas"); cv.width = 32; cv.height = 24; const x = cv.getContext("2d", { willReadFrequently: true }); let last = null, moves = 0, n = 0, an = null, buf = null, loud = 0, first = 0; const t0 = performance.now();
  if (G.stream?.getAudioTracks().length) try { G.ac = G.ac || new AudioContext(); an = G.ac.createAnalyser(); an.fftSize = 1024; buf = new Float32Array(1024); G.ac.createMediaStreamSource(new MediaStream(G.stream.getAudioTracks())).connect(an); } catch { an = null; }
  let shown = .3; const tick = every(() => {
    let live = Math.random() * .5 + .25;
    if (!v.hidden && v.videoWidth) {
      x.drawImage(v, 0, 0, 32, 24); const d = x.getImageData(0, 0, 32, 24).data, g = new Uint8Array(768); let diff = 0;
      for (let i = 0; i < 768; i++) { g[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3; if (last) diff += Math.abs(g[i] - last[i]); }
      if (last) { const s = Math.min(1, diff / 768 / 14); moves += s; n++; m.move = moves / n; live = live * .4 + s * .6; } last = g;
    }
    if (an) { an.getFloatTimeDomainData(buf); let s = 0; for (const a of buf) s += a * a; const r = Math.min(1, Math.sqrt(s / buf.length) * 9); loud = Math.max(loud, r); if (r > .18 && !first) first = performance.now() - t0; m.voice = loud; m.wait = first ? Math.min(1, first / 3500) : 1; live = live * .6 + r * .4; }
    shown = shown * .55 + live * .45; setNeedle(shown);
  }, 110);
  later(() => { if (run === G.run) say.textContent = T("Calculating… please don't blink.", "Rechne… bitte nicht blinzeln."); }, 4500);
  later(() => {
    if (run !== G.run) return; clearInterval(tick); G.timers.delete(tick);
    const r = needle(m), k = r < .4 ? "calm" : r < .6 ? "mid" : "wild", [head, ...lines] = VERDICTS[k]; setNeedle(k === "calm" ? r * .7 : k === "mid" ? r : .7 + r * .3);
    say.className = "pt-say pt-" + k; say.innerHTML = `<b>${esc(T(...head))}</b> ${esc(T(...lines[Math.floor(Math.random() * lines.length)]))}`; go.disabled = other.disabled = false;
  }, 6500);
}

// ---------- Read my lips ----------
const WORDS = {
  easy: [["banana", "Banane"], ["hello", "hallo"], ["football", "Fußball"], ["mama", "Mama"], ["pizza", "Pizza"], ["baby", "Baby"], ["elephant", "Elefant"], ["birthday", "Geburtstag"], ["coffee", "Kaffee"], ["telephone", "Telefon"], ["flower", "Blume"], ["fish", "Fisch"], ["thank you", "danke"], ["apple", "Apfel"], ["chocolate", "Schokolade"], ["window", "Fenster"]],
  hard: [["I'm hungry", "Ich habe Hunger"], ["Where is my phone?", "Wo ist mein Handy?"], ["Good night, sleep well", "Gute Nacht, schlaf gut"], ["My cat is the boss", "Meine Katze ist der Chef"], ["Let's go to the beach", "Komm, wir gehen an den Strand"], ["There's a spider on your head", "Auf deinem Kopf sitzt eine Spinne"], ["Who ate my sandwich?", "Wer hat mein Brot gegessen?"], ["I forgot your name", "Ich habe deinen Namen vergessen"], ["We need more cheese", "Wir brauchen mehr Käse"], ["Please close the door", "Mach bitte die Tür zu"], ["The moon is made of cheese", "Der Mond ist aus Käse"], ["I can't dance", "Ich kann nicht tanzen"]],
  twins: [["pat / bat / mat", "Pass / Bass / Maß"], ["pear / bear / mare", "packen / backen / Macken"], ["fan / van", "Wein / fein"], ["pie / buy / my", "Bein / Pein / mein"], ["park / bark / mark", "Paar / Bar"], ["fine / vine", "Wall / Fall"], ["pole / bowl / mole", "Pute / Bude"], ["face / vase", "Wetter / Vetter"], ["pig / big", "Oper / Ober"], ["peach / beach", "Rappe / Rabe"]],
};
const L = { level: "easy", team: 0, pts: [0, 0] };
function lips() {
  q("#ptBody").innerHTML = `
    <div class="pt-card">
      <div class="pt-note">${T("Hold the screen so only you can see it. Say the word without a sound; your team guesses. One minute per turn.", "Halte den Bildschirm so, dass nur du ihn siehst. Sag das Wort ohne Ton, dein Team rät. Eine Minute pro Runde.")}</div>
      <div class="pt-row">${[["easy", T("Easy", "Leicht")], ["hard", T("Sentences", "Sätze")], ["twins", T("Lookalikes", "Zwillinge")]].map(([k, t]) => `<button type="button" class="btn small ${L.level === k ? "primary" : ""}" data-lv="${k}" aria-pressed="${L.level === k}">${t}</button>`).join("")}</div>
      <div class="pt-teams">${[0, 1].map((i) => `<div class="${L.team === i ? "on" : ""}">Team ${i + 1}<b id="ptT${i}">${L.pts[i]}</b></div>`).join("")}</div>
      <div class="pt-word" id="ptW">${L.level === "twins" ? T("These look almost the same on the lips. Say one of them: which was it?", "Die sehen auf den Lippen fast gleich aus. Sag eins davon: Welches war es?") : T("Ready?", "Bereit?")}</div>
      <div class="pt-time"><i id="ptTime"></i></div>
      <div class="pt-row" id="ptBtns"><button class="btn primary" type="button" id="ptStart">${T(`Start, team ${L.team + 1}`, `Los, Team ${L.team + 1}`)}</button><button class="btn ghost" type="button" id="ptReset">${T("New game", "Neues Spiel")}</button></div>
    </div>`;
  q("#ptBody").querySelectorAll("[data-lv]").forEach((b) => (b.onclick = () => { release(); L.level = b.dataset.lv; lips(); }));
  q("#ptReset").onclick = () => { L.pts = [0, 0]; L.team = 0; lips(); };
  q("#ptStart").onclick = () => {
    const word = () => { q("#ptW").innerHTML = `<b>${esc(T(...pick(WORDS[L.level], G.used, L.level)))}</b>`; };
    word(); q("#ptTime").style.width = "100%";
    q("#ptBtns").innerHTML = `<button class="btn primary" type="button" id="ptOk">${T("Guessed!", "Erraten!")}</button><button class="btn" type="button" id="ptSkip">${T("Skip", "Weiter")}</button>`;
    q("#ptOk").onclick = () => { q("#ptT" + L.team).textContent = ++L.pts[L.team]; word(); }; q("#ptSkip").onclick = word;
    const t0 = Date.now(), t = every(() => {
      const left = 60 - (Date.now() - t0) / 1000; q("#ptTime").style.width = Math.max(0, left / 60 * 100) + "%"; q("#ptTime").classList.toggle("low", left < 10);
      if (left > 0) return;
      clearInterval(t); G.timers.delete(t); L.team = 1 - L.team; lips(); q("#ptW").innerHTML = `<b>${T("Time's up!", "Zeit um!")}</b>${T(`Pass it to team ${L.team + 1}.`, `Gib weiter an Team ${L.team + 1}.`)}`; try { navigator.vibrate?.(300); } catch {}
    }, 200);
  };
}

// ---------- Crack the code ----------
const C = { n: 4, tries: [], left: [], guess: "", here: 0, near: 0, over: "" };
function codeNew(n) { Object.assign(C, { n, tries: [], left: allCodes(n), here: 0, near: 0, over: "" }); C.guess = nextGuess(C.left, n, true); code(); }
function code() {
  const nums = (key, name) => `<div class="pt-hint"><span>${name}</span><div>${Array.from({ length: C.n + 1 }, (_, i) => `<button type="button" class="btn small ${C[key] === i ? "primary" : ""}" data-${key}="${i}" aria-pressed="${C[key] === i}">${i}</button>`).join("")}</div></div>`;
  const digits = (s) => `<span class="pt-digits">${[...s].map((d) => `<i>${d}</i>`).join("")}</span>`;
  q("#ptBody").innerHTML = `
    <div class="pt-card">
      <div class="pt-note">${T("Make up a code and keep it in your head or on paper. Not a real one: never tell anyone or anything your phone code.", "Denk dir einen Code aus und merk ihn dir oder schreib ihn auf. Keinen echten: Verrate deinen Handycode nie jemandem, auch keinem Programm.")}</div>
      <div class="pt-row">${[3, 4].map((n) => `<button type="button" class="btn small ${C.n === n ? "primary" : ""}" data-n="${n}">${n} ${T("digits", "Ziffern")}</button>`).join("")}</div>
      ${C.tries.length ? `<div class="pt-tries">${C.tries.map((t, i) => `<div><small>${i + 1}</small>${digits(t.guess)}<span>${t.here} ${T("right", "richtig")} · ${t.near} ${T("elsewhere", "woanders")}</span></div>`).join("")}</div>` : ""}
      ${C.over ? `<div class="pt-word"><b>${C.over === "won" ? T(`Got it in ${C.tries.length}!`, `Geknackt in ${C.tries.length}!`) : T("Hmm, that can't be.", "Hm, das geht nicht auf.")}</b>${C.over === "won" ? T("Moonbase reads minds. Well, it counts.", "Moonbase kann Gedanken lesen. Na ja, rechnen.") : T("No code fits all these hints. One of them must be wrong.", "Kein Code passt zu all diesen Hinweisen. Einer muss falsch sein.")}</div>
        <div class="pt-row"><button class="btn primary" type="button" id="ptAgain">${T("Play again", "Noch mal")}</button>${C.over === "lost" ? `<button class="btn" type="button" id="ptBack">${T("Undo the last hint", "Letzten Hinweis zurücknehmen")}</button>` : ""}</div>`
      : `<div class="pt-word"><small>${T("Is it…", "Ist es…")}</small>${digits(C.guess)}</div>
        ${nums("here", T("Right digit, right place", "Richtige Ziffer, richtiger Platz"))}${nums("near", T("Right digit, wrong place", "Richtige Ziffer, falscher Platz"))}
        <div class="pt-row"><button class="btn primary" type="button" id="ptNext" ${C.here + C.near > C.n || (C.here === C.n - 1 && C.near === 1) ? "disabled" : ""}>${C.here === C.n ? T("Yes, that's it!", "Ja, das ist er!") : T("Guess again", "Rate weiter")}</button></div>
        <div class="pt-small">${C.tries.length ? T(`${C.left.length.toLocaleString()} codes still possible`, `Noch ${C.left.length.toLocaleString("de")} Codes möglich`) : ""}</div>`}
    </div>`;
  const b = q("#ptBody"); b.querySelectorAll("[data-n]").forEach((e) => (e.onclick = () => codeNew(+e.dataset.n)));
  for (const k of ["here", "near"]) b.querySelectorAll(`[data-${k}]`).forEach((e) => (e.onclick = () => { C[k] = +e.dataset[k]; if (C.here === C.n) C.near = 0; code(); }));
  const on = (id, f) => { const e = q(id); if (e) e.onclick = f; };
  on("#ptAgain", () => codeNew(C.n));
  on("#ptBack", () => { const t = C.tries.pop(); C.left = fitting(allCodes(C.n), C.tries); Object.assign(C, t, { over: "" }); code(); });
  on("#ptNext", () => {
    C.tries.push({ guess: C.guess, here: C.here, near: C.near });
    if (C.here === C.n) C.over = "won"; else { C.left = fitting(C.left, C.tries.slice(-1)); if (C.left.length) C.guess = nextGuess(C.left, C.n); else C.over = "lost"; }
    if (!C.over) C.here = C.near = 0; code();
  });
}

// ---------- Moonbase reads lips, and guesses what you write ----------
const START = {
  lips: [["banana", "Banane"], ["football", "Fußball"], ["mama", "Mama"], ["you", "du"], ["cheese", "Käse"], ["hello", "hallo"]],
  pen: [["moon", "Mond"], ["hello", "hallo"], ["ski", "Ski"], ["pizza", "Pizza"], ["dog", "Hund"], ["summer", "Sommer"]],
};
const ENDS = ["pointerup", "pointercancel", "keyup", "blur"], NEED = 3, K = { lips: null, pen: null };
const mind = (kind) => K[kind] || (K[kind] = { words: START[kind].map((w) => T(...w)), ex: [], ok: 0, n: 0, mode: "teach" });
const taught = (k, w) => k.ex.filter((e) => e.word === w).length;
const nextWord = (k) => [...k.words].sort((a, b) => taught(k, a) - taught(k, b))[0];
function learn(kind) {
  const k = mind(kind), lip = kind === "lips", run = G.run; let see = null, busy = false, last = null;
  q("#ptBody").innerHTML = `
    <div class="pt-card">
      <div class="pt-note">${lip ? T("Teach Moonbase a few words: hold the button while you say each one without a sound. Then say one, and it guesses which. It only knows the words you taught it, and it's often wrong.", "Bring Moonbase ein paar Wörter bei: Halt den Knopf gedrückt, während du jedes ohne Ton sagst. Dann sagst du eins, und es rät welches. Es kennt nur die Wörter, die du ihm beibringst, und liegt oft daneben.")
        : T("Put the camera so it sees your hand but not the paper. Teach Moonbase a few words: hold the button with your other hand while you write each one. Then write one, and it guesses which.", "Stell die Kamera so, dass sie deine Hand sieht, aber nicht das Papier. Bring Moonbase ein paar Wörter bei: Halt den Knopf mit der anderen Hand gedrückt, während du jedes schreibst. Dann schreibst du eins, und es rät welches.")}</div>
      <div class="pt-see pt-eye"><video id="ptVid" playsinline muted autoplay hidden class="${lip ? "" : "pt-back"}"></video></div>
      <div class="pt-word pt-ask" id="ptAsk" aria-live="polite"></div>
      <div class="pt-time"><i id="ptTime"></i></div>
      <div class="pt-row" id="ptBtns"></div>
      <div class="pt-chips" id="ptChips"></div>
      <form class="pt-row" id="ptAdd"><input class="hub-in" id="ptNewW" maxlength="24" autocomplete="off" placeholder="${T("Add your own word", "Eigenes Wort dazu")}" aria-label="${T("Add your own word", "Eigenes Wort dazu")}"><button class="btn small">${T("Add", "Dazu")}</button></form>
      <div class="pt-small" id="ptInfo">${T("The picture stays on this device, and the words are forgotten when you close the page. The first time, the AI is downloaded (about 20 MB).", "Das Bild bleibt auf diesem Gerät, und die Wörter sind vergessen, wenn du die Seite schließt. Beim ersten Mal wird die KI geladen (etwa 20 MB).")}</div>
    </div>`;
  const ask = q("#ptAsk"), btns = q("#ptBtns"), alive = () => run === G.run, full = () => k.words.length > 1 && k.words.every((w) => taught(k, w) >= NEED);
  const say = (small, big = "") => { ask.innerHTML = (small ? `<small>${esc(small)}</small>` : "") + (big ? `<b>${esc(big)}</b>` : ""); };
  const button = (text, f, main) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn" + (main ? " primary" : ""); b.textContent = text; b.onclick = f && ((e) => { if (performance.now() - freed > 400) f(e); }); btns.appendChild(b); return b; };      // the tap that lets go must not press what appears under the finger
  // held down (finger, mouse, Space or Enter) for as long as the movement takes: guessing where a word begins and ends by itself got far more wrong
  let held = false, freed = -1e9; const holdButton = (text, f) => {
    const b = button(text, null, true), go = () => { if (busy || held) return; held = true; const up = (e) => { if (e.type === "keyup" && e.key !== " " && e.key !== "Enter") return; held = false; freed = performance.now(); for (const n of ENDS) window.removeEventListener(n, up, true); }; for (const n of ENDS) window.addEventListener(n, up, true); b.classList.add("pt-held"); f(); };
    b.classList.add("pt-hold"); b.onpointerdown = (e) => { if (e.button === 0) go(); }; b.onkeydown = (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (!e.repeat) go(); } }; b.oncontextmenu = (e) => e.preventDefault(); return b;
  };
  const chips = () => { q("#ptChips").innerHTML = k.words.map((w, i) => `<span>${esc(w)} <i>${Math.min(NEED, taught(k, w))}/${NEED}</i>${k.words.length > 2 ? `<button type="button" data-rm="${i}" aria-label="${T("Remove", "Entfernen")} ${esc(w)}">×</button>` : ""}</span>`).join(""); q("#ptChips").querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => { if (busy) return; const w = k.words.splice(+b.dataset.rm, 1)[0]; k.ex = k.ex.filter((e) => e.word !== w); home(); })); };
  q("#ptAdd").onsubmit = (e) => {
    e.preventDefault(); const i = q("#ptNewW"), w = i.value.trim().replace(/\s+/g, " "); if (busy || !w) return;
    if (!/^[\p{L}][\p{L} '’-]*$/u.test(w)) { q("#ptInfo").textContent = T("Only words with letters, please: no numbers or codes.", "Bitte nur Wörter aus Buchstaben: keine Zahlen oder Codes."); return; }
    if (k.words.length >= 10 || k.words.some((x) => x.toLowerCase() === w.toLowerCase())) return; k.words.push(w); i.value = ""; k.mode = "teach"; home();
  };
  // one movement, for as long as the button is held (a word at most 4 seconds, writing 10)
  const record = async () => {
    busy = true; const v = q("#ptVid"), max = lip ? 4000 : 10000, f = [], t0 = performance.now(); let n = 0, at = -1;
    while (alive() && held && performance.now() - t0 < max) {
      await new Promise((r) => requestAnimationFrame(r)); if (!alive()) return null;
      if (v.currentTime !== at && v.readyState > 1) { at = v.currentTime; const now = performance.now(); let x = null; try { x = see(v, now); } catch {} n++; if (x) f.push([(now - t0) / 1000, x]); }
      const b = q("#ptTime"); if (b) b.style.width = Math.max(0, 100 - (performance.now() - t0) / max * 100) + "%";
    }
    busy = false; if (!alive()) return null; q("#ptTime").style.width = "0";
    const s = f.length > n * .6 ? Motion.shape(f, { pen: !lip }) : null;
    if (performance.now() - t0 < 350) { q("#ptInfo").textContent = lip ? T("Keep the button held while you say the word.", "Halt den Knopf gedrückt, solange du das Wort sagst.") : T("Keep the button held while you write.", "Halt den Knopf gedrückt, solange du schreibst."); return null; }
    if (!s) q("#ptInfo").textContent = lip ? T("I couldn't see your mouth well enough. More light, and a bit closer?", "Ich konnte deinen Mund nicht gut genug sehen. Mehr Licht und etwas näher?") : T("I couldn't see your hand well enough. The whole hand should be in the picture.", "Ich konnte deine Hand nicht gut genug sehen. Die ganze Hand sollte im Bild sein."); else q("#ptInfo").textContent = "";
    return s;
  };
  const teach = async () => { const w = nextWord(k); say(lip ? T("Say it without a sound, then let go:", "Ohne Ton sagen, dann loslassen:") : T("Write it, then let go:", "Schreiben, dann loslassen:"), w); const s = await record(); if (!alive()) return; if (s) k.ex.push({ word: w, shape: s }); if (full()) k.mode = "guess"; home(); };
  const guess = async () => {
    say("", lip ? T("Say one of your words…", "Sag eins deiner Wörter…") : T("Write one of your words…", "Schreib eins deiner Wörter…")); last = await record(); if (!alive()) return; if (!last) return home();
    const g = Motion.guess(k.ex, last), sure = g[0].sure; say(sure > .6 ? T("That was clearly…", "Das war ganz klar…") : sure > .35 ? T("I think it was…", "Ich glaube, das war…") : T("Hard to say… maybe", "Schwer zu sagen… vielleicht"), g[0].word); btns.innerHTML = "";
    const settle = (word, right) => { k.n++; if (right) k.ok++; k.ex.push({ word, shape: last }); home(); };      // either way it learns from it
    button(T("Right!", "Richtig!"), () => settle(g[0].word, true), true);
    button(T(`No, ${g[1].word}`, `Nein, ${g[1].word}`), () => settle(g[1].word, false));
    if (g.length > 2) button(T("Something else", "Etwas anderes"), () => { say(T("What was it?", "Was war es?")); btns.innerHTML = ""; for (const x of g.slice(2)) button(x.word, () => settle(x.word, false)); button(T("None of them", "Keins davon"), () => { k.n++; home(); }); });
  };
  function home() {
    chips(); btns.innerHTML = "";
    if (!see) { say("", lip ? T("Can Moonbase read your lips?", "Kann Moonbase deine Lippen lesen?") : T("Can Moonbase guess what you write?", "Errät Moonbase, was du schreibst?")); button(T("Start the camera", "Kamera starten"), start, true); return; }
    if (k.mode === "guess" && full()) { say(k.n ? T(`Moonbase: ${k.ok} of ${k.n} right`, `Moonbase: ${k.ok} von ${k.n} richtig`) : T("It has learned your words.", "Es hat deine Wörter gelernt."), T("Let it guess!", "Lass es raten!")); holdButton(lip ? T("Hold and say it", "Halten und sagen") : T("Hold and write", "Halten und schreiben"), guess); button(T("Teach it more", "Mehr beibringen"), () => { k.mode = "more"; home(); }); return; }
    const w = nextWord(k); say(T(`Teach it, try ${taught(k, w) + 1}:`, `Bring es ihm bei, Versuch ${taught(k, w) + 1}:`), w); holdButton(lip ? T("Hold and say it", "Halten und sagen") : T("Hold and write", "Halten und schreiben"), teach); if (full()) button(T("Let it guess", "Raten lassen"), () => { k.mode = "guess"; home(); });
  }
  async function start(e) {
    e.currentTarget.disabled = true; say(T("Starting the camera and the AI…", "Kamera und KI starten…")); let s = null;
    try { s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: lip ? "user" : "environment", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }, audio: false }); } catch {}
    if (!alive()) { s?.getTracks().forEach((t) => t.stop()); return; }
    if (!s) { home(); q("#ptInfo").textContent = T("This game needs a camera, and your permission to use it.", "Dieses Spiel braucht eine Kamera und deine Erlaubnis."); return; }
    G.stream = s; const v = q("#ptVid"); v.srcObject = s; v.hidden = false; v.play().catch(() => {});
    try { const eye = await Motion.eye(kind); for (let i = 0; i < 60 && alive() && v.readyState < 2; i++) await new Promise((r) => setTimeout(r, 50));
      if (!alive()) return; try { eye(v, performance.now()); } catch {}      // the very first picture takes seconds: now, not during the first word
      see = eye; } catch { if (!alive()) return; s.getTracks().forEach((t) => t.stop()); G.stream = null; v.hidden = true; home(); q("#ptInfo").textContent = T("Couldn't load the AI (no internet?).", "Die KI konnte nicht geladen werden (kein Internet?)."); return; }
    home();
  }
  home();
}

function show() {
  release();
  G.box.innerHTML = `<div class="pt" data-language><div class="seg pt-seg">${[["lie", T("Lie detector", "Lügendetektor")], ["lips", T("Read my lips", "Lippenlesen")], ["code", T("Crack the code", "Code knacken")], ["ailips", T("Moonbase reads lips", "Moonbase liest Lippen")], ["aipen", T("Guess my writing", "Schrift erraten")]].map(([k, t]) => `<button type="button" data-g="${k}" class="${G.game === k ? "on" : ""}">${t}</button>`).join("")}</div><div id="ptBody"></div></div>`;
  G.box.querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => { G.game = b.dataset.g; show(); }));
  if (G.game === "lie") lie(); else if (G.game === "lips") lips(); else if (G.game === "ailips") learn("lips"); else if (G.game === "aipen") learn("pen"); else if (C.left.length) code(); else codeNew(C.n);
}
window.Party = { open(box) { G.box = box; show(); }, pause() { release(); G.box = null; } };
window.addEventListener("albatrosslanguage", () => { if (G.box && G.box.isConnected) show(); });
})();
