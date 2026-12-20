"use strict";
// AI games → Party: three small games for a few people round one screen, just for fun.
//   Lie detector: the camera and the microphone (both optional) move a needle by how much you fidget, how loud you get and how long you
//     wait, and luck does the rest. No face can show a lie, so neither can this: the page says so, always. Nothing is recorded,
//     nothing leaves the device.
//   Read my lips: one player sees a secret word and says it without a sound, the others guess. Two teams, a minute each.
//   Crack the code: think of a made-up code, Moonbase finds it from your hints (how many digits are right), like Mastermind.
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

function show() {
  release();
  G.box.innerHTML = `<div class="pt" data-language><div class="seg pt-seg">${[["lie", T("Lie detector", "Lügendetektor")], ["lips", T("Read my lips", "Lippenlesen")], ["code", T("Crack the code", "Code knacken")]].map(([k, t]) => `<button type="button" data-g="${k}" class="${G.game === k ? "on" : ""}">${t}</button>`).join("")}</div><div id="ptBody"></div></div>`;
  G.box.querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => { G.game = b.dataset.g; show(); }));
  if (G.game === "lie") lie(); else if (G.game === "lips") lips(); else if (C.left.length) code(); else codeNew(C.n);
}
window.Party = { open(box) { G.box = box; show(); }, pause() { release(); G.box = null; } };
window.addEventListener("albatrosslanguage", () => { if (G.box && G.box.isConnected) show(); });
})();
