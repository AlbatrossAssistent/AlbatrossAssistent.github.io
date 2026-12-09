(() => {
  const $ = selector => document.querySelector(selector);
  const clamp = n => Math.max(0, Math.min(1, n));
  const between = (n, from, to) => clamp((n - from) / (to - from));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const room = matchMedia("(min-height: 570px)");
  const bar = $(".topbar"), hero = $(".hero"), exchange = $("#chat"), picture = $("#pictures");
  const descriptions = [...document.querySelectorAll(".prologue article")];
  const board = $(".exchange-board"), client = $(".client"), question = $(".asked");
  const clientPort = $(".client-port"), pcPort = $(".pc-port"), pcStatus = $(".pc-status");
  const draft = $(".pc-draft"), reply = $(".answer p"), answerText = reply.textContent;
  const canvas = $(".signal"), ink = canvas.getContext("2d");
  const buttons = [...document.querySelectorAll(".beats button")];
  const picturePin = $(".picture-pin"), slot = $(".preview-slot"), exposure = $(".exposure");
  const photo = exposure.querySelector("img"), pixels = exposure.querySelector("canvas");
  const pixelContext = pixels.getContext("2d");
  const finalCopy = $(".final-copy"), scale = $(".render-readout"), percent = $(".percent"), label = $(".render-label");
  let lenis, frame = 0, lastY = -1, animated = false;
  const accessibleReply = document.createElement("span");
  accessibleReply.className = "sr-only";
  accessibleReply.textContent = answerText;
  reply.before(accessibleReply);
  reply.setAttribute("aria-hidden", "true");

  function scrollProgress(section, pinHeight) {
    const rect = section.getBoundingClientRect();
    return clamp((bar.offsetHeight - rect.top) / (rect.height - pinHeight));
  }
  function showText(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }
  function center(element, boardRect) {
    const r = element.getBoundingClientRect();
    return { x: r.left + r.width / 2 - boardRect.left, y: r.top + r.height / 2 - boardRect.top };
  }

  // Scroll is the clock for both the path and the cipher, so scrubbing backwards
  // reconstructs exactly the same glyphs and wave positions.
  function drawSignal(p) {
    const rect = board.getBoundingClientRect(), w = rect.width, h = rect.height;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const width = Math.round(w * dpr), height = Math.round(h * dpr);
    if (!width || !height) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width; canvas.height = height;
    }
    ink.setTransform(width / w, 0, 0, height / h, 0, 0);
    ink.clearRect(0, 0, w, h);
    const returning = p >= .65;
    const t = returning ? between(p, .65, .86) : between(p, .15, .49);
    if (!t || t === 1) return;
    const a = center(returning ? pcPort : clientPort, rect);
    const b = center(returning ? clientPort : pcPort, rect);
    const dx = b.x - a.x, dy = b.y - a.y, distance = Math.max(1, Math.hypot(dx, dy));
    const waveHeight = Math.min(innerWidth <= 640 ? 16 : 36, distance * .20);
    const source = question.getBoundingClientRect();
    const chars = returning ? answerText : question.textContent;
    const alphabet = "ACEFHJKLMNPRSTUVWXYZ2346789";
    const ticks = Math.floor(t * 36);
    function point(u, lane) {
      const envelope = Math.sin(Math.PI * u);
      const bend = envelope * (Math.sin(u * 9 - t * 9 + lane * .55) * .55 + lane * .42) * waveHeight;
      return { x: a.x + dx * u - dy / distance * bend, y: a.y + dy * u + dx / distance * bend };
    }
    ink.strokeStyle = returning ? "#ffc591" : "#91c5ff";
    ink.fillStyle = returning ? "#ffddbb" : "#cee7ff";
    const start = clamp(t * 1.65 - .65), end = clamp(t * 1.65);
    const alpha = smooth(between(t, 0, .09)) * (1 - smooth(between(t, .90, 1)));
    for (let lane = -2; lane <= 2; lane++) {
      ink.globalAlpha = alpha * (lane === 0 ? .9 : .5);
      ink.lineWidth = lane === 0 ? 1.6 : 1;
      ink.beginPath();
      for (let i = 0; i <= 56; i++) {
        const pos = point(mix(start, end, i / 56), lane);
        if (!i) ink.moveTo(pos.x, pos.y); else ink.lineTo(pos.x, pos.y);
      }
      ink.stroke();
    }
    ink.globalAlpha = alpha;
    ink.font = "600 13px ui-monospace, Consolas, monospace";
    ink.textAlign = "center"; ink.textBaseline = "middle";
    const count = returning ? 22 : chars.length;
    for (let i = 0; i < count; i++) {
      const fraction = (i + .5) / count, lane = i % 5 - 2;
      const pos = point(mix(start, end, fraction), lane);
      const collapse = returning ? 1 : smooth(between(t, 0, .36));
      const x = mix(source.left - rect.left + source.width * fraction, pos.x, collapse);
      const y = mix(source.top - rect.top + source.height / 2, pos.y - 5, collapse);
      const glyph = t < .09 && !returning ? chars[i] : alphabet[(i * 13 + ticks * 7 + Math.floor(i * ticks / 5)) % alphabet.length];
      ink.fillText(glyph, x, y);
    }
    ink.globalAlpha = 1;
  }

  function paintChat(p) {
    const enter = smooth(between(p, .08, .27));
    const narrow = board.clientWidth < 590 && innerWidth <= 640;
    const centerShift = narrow ? 0 : (board.clientWidth - client.offsetWidth) * .43;
    board.style.setProperty("--dock", (centerShift * (1 - enter)).toFixed(1) + "px");
    board.style.setProperty("--zoom", (1 + .28 * Math.sin(Math.PI * between(p, .03, .27))).toFixed(3));
    board.style.setProperty("--pc-alpha", between(p, .12, .28).toFixed(3));
    const entry = between(innerHeight - exchange.getBoundingClientRect().top, innerHeight * .42, innerHeight - bar.offsetHeight);
    const typed = Math.ceil(question.textContent.length * entry);
    board.style.setProperty("--untyped", (100 * (1 - typed / question.textContent.length)) + "%");
    const dissolve = smooth(between(p, .15, .22)) * (1 - smooth(between(p, .47, .54)));
    board.style.setProperty("--question-ink", (1 - dissolve).toFixed(3));
    const transit = smooth(between(p, .22, .29)) * (1 - smooth(between(p, .46, .52)));
    board.style.setProperty("--in-transit", transit);
    const generated = between(p, .48, .65), delivered = between(p, .79, .95);
    board.style.setProperty("--answer-alpha", between(p, .78, .81).toFixed(3));
    board.style.setProperty("--answer-room", (delivered * 220) + "px");
    board.style.setProperty("--answer-gap", (delivered * 14) + "px");
    board.style.setProperty("--compute", (generated * 100).toFixed(1) + "%");
    showText(pcStatus, p < .18 ? "Ready" : p < .48 ? "Receiving question" : p < .65 ? "Generating a reply" : p < .86 ? "Sending reply" : "Response sent");
    showText(draft, answerText.slice(0, Math.ceil(answerText.length * generated)));
    showText(reply, answerText.slice(0, Math.ceil(answerText.length * delivered)));
    const current = p < .43 ? 0 : p < .79 ? 1 : 2;
    buttons.forEach((button, i) => {
      if (i === current) button.setAttribute("aria-current", "step"); else button.removeAttribute("aria-current");
    });
    drawSignal(p);
  }

  function paintPicture(p) {
    const pin = picturePin.getBoundingClientRect(), preview = slot.getBoundingClientRect();
    const zoom = smooth(between(p, .56, .90)), reveal = between(p, .04, .51);
    // Expand the actual preview bounds into the viewport. The same image remains
    // under the moving frame throughout the transition, including on rotation.
    exposure.style.left = mix(preview.left - pin.left, 0, zoom) + "px";
    exposure.style.top = mix(preview.top - pin.top, 0, zoom) + "px";
    exposure.style.width = mix(preview.width, pin.width, zoom) + "px";
    exposure.style.height = mix(preview.height, pin.height, zoom) + "px";
    exposure.style.borderRadius = mix(14, 0, zoom) + "px";
    exposure.style.setProperty("--shade", zoom);
    pixels.style.opacity = 1 - smooth(between(reveal, .35, 1));
    photo.style.opacity = between(reveal, .2, .95);
    exposure.style.opacity = .12 + .88 * between(p, .035, .24);
    picturePin.style.setProperty("--ui-alpha", 1 - smooth(between(p, .55, .72)));
    picturePin.style.setProperty("--final-alpha", smooth(between(p, .82, .93)));
    finalCopy.inert = p < .86;
    percent.textContent = Math.round(reveal * 100) + "%";
    scale.style.setProperty("--render", percent.textContent);
    showText(label, reveal === 1 ? "Image ready" : "Rendering preview");
  }
  function makePreview() {
    if (!pixelContext || !photo.naturalWidth) return;
    pixels.width = 38; pixels.height = Math.round(38 * photo.naturalHeight / photo.naturalWidth);
    pixelContext.drawImage(photo, 0, 0, pixels.width, pixels.height);
    refresh();
  }
  function paint() {
    if (!animated) return;
    const y = scrollY;
    if (y < hero.offsetHeight) hero.style.setProperty("--sky-shift", Math.min(y * .08, hero.offsetHeight * .025) + "px");
    descriptions.forEach((description, i) => {
      const entry = smooth(clamp((innerHeight - description.getBoundingClientRect().top) / (innerHeight * .45)));
      description.style.setProperty("--arrival", ((1 - entry) * (i ? 20 : -20)) + "px");
    });
    for (const section of [exchange, picture]) {
      const pin = section.firstElementChild, rect = section.getBoundingClientRect();
      if (rect.top > innerHeight || rect.bottom < 0) continue;
      const p = scrollProgress(section, pin.offsetHeight);
      if (section === exchange) paintChat(p); else paintPicture(p);
    }
  }
  function tick(time) {
    frame = 0; lenis?.raf(time);
    if (scrollY !== lastY) { lastY = scrollY; paint(); }
    if (lenis) schedule();
  }
  function schedule() { if (!frame && !document.hidden) frame = requestAnimationFrame(tick); }
  function refresh() { lastY = -1; schedule(); }
  function configure() {
    lenis?.destroy();
    lenis = !preference.matches && window.Lenis ? new Lenis({ duration: 1.05, smoothWheel: true }) : null;
    animated = !preference.matches && room.matches && !!ink && !!pixelContext;
    document.documentElement.classList.toggle("journey", animated);
    $(".beats").hidden = !animated; scale.hidden = !animated;
    if (!animated) {
      for (const el of [board, hero, picturePin, exposure, pixels, photo]) el.removeAttribute("style");
      showText(pcStatus, "Response generated"); showText(reply, answerText); showText(draft, ""); finalCopy.inert = false;
    } else {
      // Also initialize off-screen controls before tabbing or following deep links.
      finalCopy.inert = true;
      paintChat(scrollProgress(exchange, exchange.firstElementChild.offsetHeight));
      paintPicture(scrollProgress(picture, picturePin.offsetHeight));
    }
    refresh();
  }

  buttons.forEach(button => button.addEventListener("click", () => {
    const distance = exchange.offsetHeight - exchange.firstElementChild.offsetHeight;
    const y = scrollY + exchange.getBoundingClientRect().top - bar.offsetHeight + distance * Number(button.dataset.beat);
    if (lenis) lenis.scrollTo(y); else window.scrollTo(0, y);
  }));
  document.addEventListener("click", event => {
    const link = event.target.closest('a[href^="#"]');
    if (!lenis || !link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = document.getElementById(link.hash.slice(1));
    if (!target) return;
    event.preventDefault();
    const y = target.id === "top" ? 0 : scrollY + target.getBoundingClientRect().top - bar.offsetHeight;
    lenis.scrollTo(y, { onComplete() {
      if (location.hash !== link.hash) history.pushState(null, "", link.hash);
      if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
      target.focus({ preventScroll: true });
    } });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { cancelAnimationFrame(frame); frame = 0; } else refresh();
  });
  addEventListener("resize", refresh);
  addEventListener("scroll", schedule, { passive: true });
  preference.addEventListener("change", configure); room.addEventListener("change", configure);
  photo.addEventListener("load", makePreview);
  if (photo.complete) makePreview();
  configure();
})();
