// The card a message gets when a voice is picked in the model list (app.js speechMake / speechCard), in the style of the picture
// card: while the voice loads on the PC the bars sway on their own; while it speaks, the bars are drawn from left to right (a
// finished piece turns into its real sound); when it is done the card is the recording: play, tap the bars to jump, download.
(function () {
  const N = 72;                                    // bars across the card
  const css = `
.sw-box { position: relative; width: min(460px, 100%); height: 132px; border-radius: 24px; overflow: hidden; margin-top: 4px;
  background: radial-gradient(110% 120% at 50% 40%, #0e1d42 0%, #050a17 60%, #020308 100%); border: 1px solid var(--glass-edge, rgba(255,255,255,.12)); box-shadow: var(--shadow, none); }
.sw-box canvas { position: absolute; left: 16px; right: 16px; top: 14px; height: 74px; width: calc(100% - 32px); display: block; }
.sw-box.has-play canvas { left: 64px; width: calc(100% - 80px); cursor: pointer; }
.sw-play { position: absolute; left: 14px; top: 31px; width: 40px; height: 40px; border-radius: 50%; border: 0; padding: 0; cursor: pointer;
  background: #6fa8ff; color: #04102a; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 18px rgba(111,168,255,.45);
  animation: sw-pop .45s cubic-bezier(.2,.9,.3,1.3) both; }
.sw-play svg { width: 18px; height: 18px; fill: currentColor; }
.sw-play:hover { filter: brightness(1.1); }
.sw-foot { position: absolute; left: 16px; right: 16px; bottom: 12px; display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: rgba(225,235,255,.8); }
.sw-foot .sw-line { display: flex; justify-content: space-between; gap: 8px; }
.sw-foot .sw-time { font-variant-numeric: tabular-nums; color: rgba(225,235,255,.6); }
.sw-foot .progress { width: 100%; margin: 0; background: rgba(255,255,255,.12); }
.sw-foot .progress div { background: #6fa8ff; }
.sw-box.has-play .sw-foot .progress { display: none; }
.speech-card.sw .sp-row { margin-top: 10px; }
.speech-card.sw, .speech-card.sw .sp-text { background: transparent; }
.speech-card.sw .sp-text { color: var(--muted); }
.sw-w { transition: color .18s, background-color .18s; border-radius: 4px; }
.sw-on .sw-w { cursor: pointer; }
.sw-w.said { color: var(--accent); }
.sw-w.now { color: var(--accent); background: var(--accent-soft, color-mix(in srgb, var(--accent) 16%, transparent)); box-shadow: 0 0 0 2px var(--accent-soft, transparent); }
@keyframes sw-pop { from { transform: scale(.3); opacity: 0; } to { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .sw-play { animation: none; } }`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  const now = () => performance.now() / 1000;
  const players = new Map();                       // block key -> Audio (kept while the card is redrawn)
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
    b._wave = { phase: loaded === false ? "loading" : "making", spans, pieces: pieces.slice(), dur: [], cur: 0, curT: now(), doneT: 0,
      h: old ? old.h : new Float32Array(N), tgt: new Float32Array(N), real: new Uint8Array(N), last: now() };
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
  function draw(cv, b) {
    const w = b._wave, t = now(), r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (!r.width) return;
    if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
    const x = cv.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, r.width, r.height);
    const a0 = players.get(b.key), p = step(w, t, a0), gap = r.width / N, bw = Math.max(2, gap * 0.56), H = r.height, a = players.get(b.key);
    const played = w.phase === "done" && a && a.duration ? a.currentTime / a.duration * N : -1;
    const reveal = w.phase === "done" ? (t - w.doneT) / 0.8 * (N + 6) - 6 : N;
    for (let i = 0; i < N; i++) {
      const hh = Math.max(bw, w.h[i] * H * 0.92), cx = (i + 0.5) * gap;
      let col;
      if (w.phase === "loading") col = `rgba(111,168,255,${0.35 + 0.3 * w.h[i]})`;
      else if (w.phase === "done") col = i < played ? "#6fa8ff" : i < reveal ? "rgba(205,222,255,.62)" : "rgba(111,168,255,.9)";
      else col = w.real[i] ? "#6fa8ff" : i < p ? "rgba(140,185,255,.7)" : "rgba(225,235,255,.16)";
      x.fillStyle = col;
      x.beginPath(); (x.roundRect ? x.roundRect(cx - bw / 2, (H - hh) / 2, bw, hh, bw / 2) : x.rect(cx - bw / 2, (H - hh) / 2, bw, hh)); x.fill();
    }
    if (w.phase === "making" && p < N) {             // the glowing pen
      const px = p * gap, g = x.createRadialGradient(px, H / 2, 0, px, H / 2, 26);
      g.addColorStop(0, "rgba(140,190,255,.55)"); g.addColorStop(1, "rgba(140,190,255,0)");
      x.fillStyle = g; x.fillRect(px - 26, 0, 52, H);
    }
  }
  const fmt = (s) => !isFinite(s) ? "0:00" : Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");

  // the whole card: voice name, the text, the dark box with the bars, and (when it's done) Download and Make it again
  function card(b, url, again) {
    const el = document.createElement("div"); el.className = "speech-card sw"; el.dataset.key = b.key;
    const st = b._state || {};
    if (!b._wave && url) b._wave = { phase: "done", spans: [], cur: 0, curT: 0, doneT: 0, h: new Float32Array(N), tgt: new Float32Array(N), real: new Uint8Array(N).fill(1), last: now(), lazy: true };
    const w = b._wave;
    el.innerHTML = `<div class="sp-head">🔊 <b></b><small></small></div><p class="sp-text"></p>
      <div class="sw-box"><canvas aria-hidden="true"></canvas><div class="sw-foot"><div class="sw-line"><span class="sw-lbl"></span><span class="sw-time"></span></div><div class="progress"><div></div></div></div></div>
      <div class="sp-row"></div>`;
    el.querySelector("b").textContent = b.name; el.querySelector("small").textContent = " · " + String(b.lang || "").toUpperCase();
    const tx = el.querySelector(".sp-text"), words = [];
    (w.pieces && w.pieces.length ? w.pieces : [b.text]).forEach((pc, pi) => {
      const ws = String(pc).match(/\S+\s*/g) || [];
      const wt = ws.map((x) => x.trim().length + 1 + (/[.!?。！？]["')\]]*$/.test(x.trim()) ? 8 : /[,;:]$/.test(x.trim()) ? 4 : 0));
      const tot = wt.reduce((m, c) => m + c, 0) || 1; let acc = 0;
      ws.forEach((x, k) => { const sp = document.createElement("span"); sp.className = "sw-w"; sp.textContent = x; tx.appendChild(sp); if (pi || k) tx.insertBefore(document.createTextNode(k ? "" : " "), sp); words.push({ sp, pi, f: acc / tot }); acc += wt[k]; });
    });
    // when each word starts, in seconds (each piece's own length if known, else shared out by length of text)
    const starts = (total) => {
      const n = w.pieces && w.pieces.length ? w.pieces.length : 1, d = [];
      const known = w.dur && w.dur.length === n && w.dur.every((x) => x > 0) ? w.dur : null;
      const lens = (w.pieces && w.pieces.length ? w.pieces : [b.text]).map((x) => x.length || 1), all = lens.reduce((m, c) => m + c, 0);
      const k = known ? total / known.reduce((m, c) => m + c, 0) : 1;
      let at = 0; for (let i = 0; i < n; i++) { d.push(at); at += known ? known[i] * k : total * lens[i] / all; }
      return words.map((x) => d[x.pi] + (known ? known[x.pi] * k : total * lens[x.pi] / all) * x.f);
    };
    let wStart = null, wIdx = -2;
    const box = el.querySelector(".sw-box"), cv = box.querySelector("canvas"), lbl = box.querySelector(".sw-lbl"), tm = box.querySelector(".sw-time"), bar = box.querySelector(".progress div"), row = el.querySelector(".sp-row");
    let a = null, btn = null;
    if (w.phase === "done" && url) {
      a = players.get(b.key);
      if (!a || a._url !== url) { if (a) a.pause(); a = new Audio(url); a._url = url; a.preload = "auto"; players.set(b.key, a); }
      if (w.lazy) fetch(url).then((r) => r.arrayBuffer()).then((ab) => { const u = new Uint8Array(ab), pk = peaks(u, N); for (let k = 0; k < N; k++) w.tgt[k] = pk[k]; w.env = envelope(u); w.lazy = false; }).catch(() => {});
      tx.classList.add("sw-on");
      tx.onclick = (e) => { const i = words.findIndex((x) => x.sp === e.target); if (i < 0 || !a.duration) return; wStart = wStart || starts(a.duration); a.currentTime = Math.max(0, wStart[i] - 0.05); if (a.paused) { for (const [k, o] of players) if (k !== b.key) o.pause(); a.play().catch(() => {}); } };
      box.classList.add("has-play");
      btn = document.createElement("button"); btn.type = "button"; btn.className = "sw-play"; btn.setAttribute("aria-label", "Play");
      box.appendChild(btn);
      btn.onclick = () => { if (a.paused) { for (const [k, o] of players) if (k !== b.key) o.pause(); a.play().catch(() => {}); } else a.pause(); };
      cv.onclick = (e) => { const r = cv.getBoundingClientRect(); if (a.duration) { a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * a.duration; if (a.paused) a.play().catch(() => {}); } };
      if (st.play) { st.play = false; a.currentTime = 0; a.play().catch(() => {}); }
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
        // the word being said, and the ones before it, in the appearance colour
        let idx = -1;
        if (a.duration && a.currentTime > 0 && !a.ended) { wStart = wStart || starts(a.duration); const ct = a.currentTime; while (idx + 1 < words.length && wStart[idx + 1] <= ct) idx++; }
        if (idx !== wIdx) { words.forEach((x, i) => { x.sp.classList.toggle("said", i < idx); x.sp.classList.toggle("now", i === idx); }); wIdx = idx; }
        lbl.textContent = "Recording"; tm.textContent = (a.currentTime > 0 ? fmt(a.currentTime) + " / " : "") + fmt(a.duration);
      } else { lbl.textContent = "Done"; tm.textContent = ""; }
    };
    const born = now();                             // stops once the card leaves the page (or was never put on it)
    const loop = () => { if (!el.isConnected) { if (el._seen || now() - born > 3) return; } else { el._seen = true; draw(cv, b); paint(); } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    return el;
  }

  window.speechWave = { begin, ready, piece, done, card, peaks, N };
})();
