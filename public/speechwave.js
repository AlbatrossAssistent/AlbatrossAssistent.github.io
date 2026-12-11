// The card a message gets when a voice is picked in the model list (app.js speechMake / speechCard), in the look of the other cards
// (.viz: the chart, chances and song cards; the bars in the appearance colour): while the voice loads on the PC the bars sway on their own; while it speaks, the bars are drawn from left to right (a
// finished piece turns into its real sound); when it is done the card is the recording: play, tap the bars to jump, download.
(function () {
  const N = 72;                                    // bars across the card
  const css = `
.speech-card.sw { max-width: 560px; padding: 16px 16px 14px; border-radius: 20px; border: 1px solid var(--glass-edge); background: var(--surface); color: var(--t1); }
.speech-card.sw .viz-sub .sw-lbl:not(:empty)::before { content: " · "; }
.sw-wave { position: relative; display: flex; align-items: center; gap: 12px; margin: 12px 0 6px; }
.sw-wave canvas { flex: 1; min-width: 0; height: 64px; display: block; }
.sw-wave.has-play canvas { cursor: pointer; }
.sw-play { flex: none; width: 42px; height: 42px; border-radius: 50%; border: 0; padding: 0; cursor: pointer; background: var(--accent); color: var(--accent-fg, #fff);
  display: flex; align-items: center; justify-content: center; animation: sw-pop .4s cubic-bezier(.2,.9,.3,1.3) both; }
.sw-play svg { width: 18px; height: 18px; fill: currentColor; }
.sw-play:hover { filter: brightness(1.08); }
.sw-play:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.sw-meta { display: flex; align-items: center; gap: 12px; min-height: 16px; font-size: 12.5px; color: var(--t2); }
.sw-meta .progress { flex: 1; width: auto; margin: 0; height: 3px; background: var(--grid); }
.sw-meta .progress div { background: var(--accent); }
.sw-meta .progress[hidden] { display: none; }
.sw-meta .sw-time { margin-left: auto; font-variant-numeric: tabular-nums; }
.speech-card.sw .sp-text { margin: 12px 0 0; padding-top: 12px; border-top: 1px solid var(--grid); color: var(--t2); font-size: 14.5px; line-height: 1.55;
  white-space: pre-wrap; max-height: 10.5em; overflow: auto; background: none; }
.speech-card.sw .sp-row { margin-top: 12px; }
.speech-card.sw .sp-row:empty { display: none; }
.speech-card.sw .sp-row a.btn { text-decoration: none; }
.sw-w { transition: color .18s, background-color .18s; border-radius: 4px; }
.sw-on .sw-w { cursor: pointer; }
.sw-w.said { color: var(--accent); }
.sw-w.now { color: var(--accent); background: var(--accent-soft, color-mix(in srgb, var(--accent) 16%, transparent)); box-shadow: 0 0 0 2px var(--accent-soft, transparent); }
@keyframes sw-pop { from { transform: scale(.3); opacity: 0; } to { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .sw-play { animation: none; } .sw-w { transition: none; } }`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  const now = () => performance.now() / 1000;
  const players = new Map();                       // block key -> Audio (kept while the card is redrawn)
  let intent = 0;
  const ICON_PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  const ICON_PAUSE = '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="4.5" height="14" rx="1.3"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.3"/></svg>';

  // loudness of a 16-bit WAV in n bars (0..1)
  function peaks(u8, n) {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), out = new Array(n).fill(0);
    let off = 12, len = 0, ch = 1, rate = 24000;
    while (off + 8 <= u8.length) {
      const id = String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]), sz = v.getUint32(off + 4, true);
      if (id === "fmt ") { ch = v.getUint16(off + 10, true) || 1; rate = v.getUint32(off + 12, true) || rate; }
      if (id === "data") { off += 8; len = Math.min(sz, u8.length - off); break; }
      off += 8 + sz + (sz & 1);
    }
    const frames = Math.floor(len / 2 / ch);
    out.sec = frames / rate;
    if (!frames || !n) return out;
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * frames / n), b = Math.max(a + 1, Math.floor((i + 1) * frames / n)), step = Math.max(1, Math.floor((b - a) / 300));
      let s = 0, c = 0;
      for (let f = a; f < b && f < frames; f += step) { const x = v.getInt16(off + f * ch * 2, true) / 32768; s += x * x; c++; }
      out[i] = Math.sqrt(s / Math.max(1, c));
    }
    const mx = Math.max(...out, 1e-4);
    const r = out.map((x) => Math.min(1, Math.pow(x / mx, 0.65))); r.sec = out.sec; return r;
  }
  const ENV = 40;                                  // loudness steps per second, for the bars while it plays
  const envelope = (u8) => { const sec = peaks(u8, 1).sec || 0; return peaks(u8, Math.max(1, Math.ceil(sec * ENV))); };
  const noise = (i) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };

  // begin(b, pieces, loaded): loaded false = the voice still has to load (the bars sway), else it starts speaking right away
  function begin(b, pieces, loaded) {
    const chars = pieces.map((p) => Math.max(1, p.length)), all = chars.reduce((a, c) => a + c, 0);
    let acc = 0; const spans = chars.map((c) => { const s = Math.round(acc / all * N); acc += c; return [s, Math.round(acc / all * N), c]; });
    const old = b._wave;
    Object.defineProperty(b, "_wave", { writable: true, configurable: true, enumerable: false, value: { phase: loaded === false ? "loading" : "making", spans, pieces: pieces.slice(), dur: [], cur: 0, curT: now(), doneT: 0,
      h: old ? old.h : new Float32Array(N), tgt: new Float32Array(N), real: new Uint8Array(N), last: now() } });
    const p = players.get(b.key); if (p) { p.pause(); players.delete(b.key); }
  }
  function ready(b) { const w = b._wave; if (w && w.phase === "loading") { w.phase = "making"; w.curT = now(); } }
  function piece(b, i, u8) {
    const w = b._wave; if (!w) return;
    const [s, e] = w.spans[i] || [0, 0], pk = peaks(u8, e - s);
    for (let k = s; k < e; k++) { w.tgt[k] = pk[k - s]; w.real[k] = 1; }
    w.dur[i] = pk.sec || 0;
    if (w.phase === "loading") w.phase = "making";
    w.cur = i + 1; w.curT = now();
  }
  function done(b, u8) {
    const w = b._wave; if (!w) return;
    const pk = peaks(u8, N); for (let k = 0; k < N; k++) { w.tgt[k] = pk[k]; w.real[k] = 1; }
    w.env = envelope(u8);
    w.phase = "done"; w.doneT = now();
  }
  // where the drawing has got to (in bars) while a piece is being spoken: quick at first, slowing down before the end of the piece
  function pen(w, t) {
    const sp = w.spans[w.cur]; if (!sp) return N;
    const T = Math.max(2.5, sp[2] / 16), f = Math.min(0.93, 1 - Math.exp(-(t - w.curT) / T));
    return sp[0] + (sp[1] - sp[0]) * f;
  }

  function step(w, t, a) {
    const dt = Math.min(0.1, t - w.last); w.last = t;
    const p = w.phase === "making" ? pen(w, t) : 0;
    const sweep = w.phase === "done" ? (t - w.doneT) / 0.8 * (N + 6) - 6 : N;
    const playing = w.phase === "done" && a && !a.paused && !a.ended && a.duration;
    const head = playing ? a.currentTime / a.duration * N : -99;
    const lvl = playing && w.env ? (w.env[Math.floor(a.currentTime * ENV)] || 0) : 0;
    for (let i = 0; i < N; i++) {
      let g;
      if (w.phase === "loading") g = 0.1 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.4 + i * 0.33)) * (0.5 + 0.5 * Math.sin(t * 1.3 - i * 0.16)) * (0.7 + 0.3 * Math.sin(t * 3.1 + i * 0.9));
      else if (w.phase === "done") {
        g = i > sweep ? w.h[i] : w.tgt[i];                       // not reached by the sweep yet: stays as it was drawn
        const d = Math.abs(i + 0.5 - head);
        if (d < 5) g = Math.max(g * (1 - 0.35 * (1 - d / 5)), Math.min(1, lvl * 1.25) * (1 - d / 5) ** 1.4);
      }
      else if (w.real[i]) g = w.tgt[i];
      else if (w.phase === "making" && i < p) g = (0.22 + 0.6 * noise(i)) * (0.75 + 0.25 * Math.sin(t * 7 + i * 1.7));
      else g = 0.035;
      w.h[i] += (g - w.h[i]) * Math.min(1, dt * (w.phase === "loading" ? 6 : playing ? 18 : 9));
    }
    return p;
  }
  // the card's colours (appearance colour, and the chart cards' greys), read from the page
  function palette(el) {
    const cs = getComputedStyle(el), v = (k, d) => (cs.getPropertyValue(k) || "").trim() || d;
    return { acc: v("--accent", "#0A84FF"), dim: v("--t3", "#7a7974"), faint: v("--grid", "#e9e8e4"), at: now() };
  }
  function draw(cv, b, pal) {
    const w = b._wave, t = now(), r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (!r.width) return;
    if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
    const x = cv.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, r.width, r.height);
    const a0 = players.get(b.key), p = step(w, t, a0), gap = r.width / N, bw = Math.max(2, gap * 0.56), H = r.height, a = players.get(b.key);
    const played = w.phase === "done" && a && a.duration ? a.currentTime / a.duration * N : -1;
    const reveal = w.phase === "done" ? (t - w.doneT) / 0.8 * (N + 6) - 6 : N;
    for (let i = 0; i < N; i++) {
      const hh = Math.max(bw, w.h[i] * H * 0.92), cx = (i + 0.5) * gap;
      let col = pal.acc, al = 1;
      if (w.phase === "loading") al = 0.3 + 0.45 * w.h[i];
      else if (w.phase === "done") { if (i >= played) { if (i < reveal) { col = pal.dim; al = 0.55; } else al = 0.85; } }
      else if (!w.real[i]) { if (i < p) al = 0.5; else col = pal.faint; }
      x.fillStyle = col; x.globalAlpha = al;
      x.beginPath(); (x.roundRect ? x.roundRect(cx - bw / 2, (H - hh) / 2, bw, hh, bw / 2) : x.rect(cx - bw / 2, (H - hh) / 2, bw, hh)); x.fill();
    }
    x.globalAlpha = 1;
    if (w.phase === "making" && p < N) {             // the pen: a thin line in the appearance colour where the bars are being drawn
      x.fillStyle = pal.acc; x.globalAlpha = 0.9; x.beginPath(); (x.roundRect ? x.roundRect(p * gap - 1, 2, 2, H - 4, 1) : x.rect(p * gap - 1, 2, 2, H - 4)); x.fill(); x.globalAlpha = 1;
    }
  }
  const fmt = (s) => !isFinite(s) ? "0:00" : Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");

  // the whole card: voice name, the bars (with the play button once it's done), the text, and Download and Make it again
  function card(b, url, again, splitAt) {
    const el = document.createElement("div"); el.className = "viz speech-card sw"; el.dataset.key = b.key;
    const st = b._state || {};
    if (!b._wave && url) b._wave = { phase: "done", spans: [], cur: 0, curT: 0, doneT: 0, h: new Float32Array(N), tgt: new Float32Array(N), real: new Uint8Array(N).fill(1), last: now(), lazy: true };
    const w = b._wave;
    el.innerHTML = `<div class="viz-head"><div class="viz-title"></div><div class="viz-sub"><span class="sw-kind"></span><span class="sw-lbl"></span></div></div>
      <div class="sw-wave"><canvas aria-hidden="true"></canvas></div>
      <div class="sw-meta"><div class="progress"><div></div></div><span class="sw-time"></span></div>
      <p class="sp-text"></p><div class="sp-row"></div>`;
    el.querySelector(".viz-title").textContent = b.name; el.querySelector(".sw-kind").textContent = "Voice · " + String(b.lang || "").toUpperCase();
    const tx = el.querySelector(".sp-text"), words = [];
    let base = 0;
    const intervals = [];
    (w.pieces || [b.text]).forEach((pc, pi) => {
      const tokens = pc.match(/\S+\s*/gu) || [];
      if (pi) tx.append(" ");
      tokens.forEach((text, k) => {
        const sp = document.createElement("span"); sp.className = "sw-w"; sp.textContent = text;
        const timing = w.words?.[pi]?.[k], dur = w.dur?.[pi] || 0;
        const measured = Array.isArray(timing) && timing.length === 2 && Number.isFinite(timing[0]) &&
          Number.isFinite(timing[1]) && timing[0] >= 0 && timing[1] > timing[0] && timing[0] < dur;
        const start = measured ? base + timing[0] : k === 0 ? base : null;
        if (measured) intervals.push({ index: words.length, start, end: base + Math.min(timing[1], dur) });
        if (url && w.phase === "done") { sp.tabIndex = 0; sp.setAttribute("role","button"); }
        words.push({ sp, pi, k, start }); tx.append(sp);
      });
      base += w.dur?.[pi] || 0;
    });
    let wIdx = -1, pending = 0, seekError = "";
    const box = el.querySelector(".sw-wave"), cv = box.querySelector("canvas"), lbl = el.querySelector(".sw-lbl"), tm = el.querySelector(".sw-time"), bar = el.querySelector(".progress div"), row = el.querySelector(".sp-row");
    let pal = null;
    let a = null, btn = null;
    if (w.phase === "done" && url) {
      a = players.get(b.key);
      if (!a || a._url !== url) { if (a) a.pause(); a = new Audio(url); a._url = url; a.preload = "auto"; players.set(b.key, a); }
      if (w.lazy) fetch(url).then((r) => r.arrayBuffer()).then((ab) => { const u = new Uint8Array(ab), pk = peaks(u, N); for (let k = 0; k < N; k++) w.tgt[k] = pk[k]; w.env = envelope(u); w.lazy = false; }).catch(() => {});
      tx.classList.add("sw-on");
      function playAt(seconds) {
        const ticket = ++intent;
        seekError = "";
        for (const other of players.values()) if (other !== a) other.pause();
        const play = () => {
          if (ticket !== intent || players.get(b.key) !== a) return;
          if (seconds != null) a.currentTime = seconds;
          a.play().catch(e => { if (intent === ticket && e.name !== "AbortError") seekError = "Press play to hear the recording."; });
        };
        if (seconds > 0 && a.readyState < 1) a.addEventListener("loadedmetadata", play, { once: true });
        else play();
      }
      tx.onclick = async e => {
        const word = words.find(x => x.sp === e.target);
        if (!word) return;
        if (word.start !== null) { playAt(word.start); return; }
        const ticket = ++intent; pending = ticket; seekError = "";
        for (const other of players.values()) other.pause();
        const active = () => intent === ticket && el.isConnected && players.get(b.key) === a;
        try { await splitAt(word.pi, word.k, active); }
        catch (err) { if (active()) seekError = err.message || "Could not prepare this word."; }
        finally { if (pending === ticket) pending = 0; }
      };
      tx.onkeydown = e => { if ((e.key === " " || e.key === "Enter") && e.target.matches(".sw-w")) { e.preventDefault(); e.target.click(); } };
      box.classList.add("has-play");
      btn = document.createElement("button"); btn.type = "button"; btn.className = "sw-play"; btn.setAttribute("aria-label", "Play");
      box.insertBefore(btn, cv); bar.parentNode.hidden = true;
      btn.onclick = () => { if (a.paused) playAt(null); else { intent++; a.pause(); } };
      cv.onclick = e => { const r = cv.getBoundingClientRect(); if (a.duration && r.width) playAt(Math.max(0, Math.min(1, (e.clientX-r.left)/r.width)) * a.duration); };
      if (st.play) { st.play = false; playAt(st.startAt || 0); }
      const dl = document.createElement("a"); dl.className = "btn small"; dl.href = url; dl.download = "albatross-" + String(b.name || "voice").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".wav"; dl.textContent = "Download"; row.appendChild(dl);
      const ag = document.createElement("button"); ag.type = "button"; ag.className = "btn small"; ag.textContent = "Make it again"; ag.onclick = again; row.appendChild(ag);
    }
    const paint = () => {
      if (w.phase === "loading") { lbl.textContent = "Loading the voice…"; tm.textContent = ""; bar.style.width = Math.min(30, (now() - w.curT) * 2) + "%"; }
      else if (w.phase === "making") {
        const n = w.spans.length, p = pen(w, now()) / N;
        lbl.textContent = n > 1 ? `Speaking it… ${Math.min(n, w.cur + 1)} of ${n}` : "Speaking it…"; tm.textContent = "";
        bar.style.width = Math.round(30 + 70 * p) + "%";
      } else if (a) {
        if (btn) { const pl = !a.paused && !a.ended; if (btn._pl !== pl) { btn._pl = pl; btn.innerHTML = pl ? ICON_PAUSE : ICON_PLAY; btn.setAttribute("aria-label", pl ? "Pause" : "Play"); } }
        const ct = a.currentTime;
        const idx = !a.ended && ct > 0 ? intervals.find(t => ct >= t.start && ct < t.end)?.index ?? -1 : -1;
        if (idx !== wIdx) { words.forEach((x,i) => { x.sp.classList.toggle("said", i < idx); x.sp.classList.toggle("now", i === idx); }); wIdx = idx; }
        lbl.textContent = pending && intent === pending ? "Preparing selected word…" : seekError; tm.textContent = (a.currentTime > 0 ? fmt(a.currentTime) + " / " : "") + fmt(a.duration);
      } else { lbl.textContent = ""; tm.textContent = ""; }
    };
    const born = now();                             // stops once the card leaves the page (or was never put on it)
    const loop = () => { if (!el.isConnected) { if (el._seen || now() - born > 3) return; } else { el._seen = true; if (!pal || now() - pal.at > 1) pal = palette(el); draw(cv, b, pal); paint(); } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    return el;
  }

  function reset() {
    intent++;
    for (const audio of players.values()) audio.pause();
    players.clear();
  }
  window.speechWave = { begin, ready, piece, done, card, peaks, reset, N };
})();
