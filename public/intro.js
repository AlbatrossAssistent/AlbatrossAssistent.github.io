(() => {
  const $ = selector => document.querySelector(selector);
  const clamp = n => Math.max(0, Math.min(1, n));
  const between = (n, from, to) => clamp((n - from) / (to - from));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const room = matchMedia("(min-height: 570px)");
  const bar = $(".topbar"), hero = $(".hero"), exchange = $("#chat"), picture = $("#pictures");
  const overture = $(".overture"), locations = [...document.querySelectorAll(".location")];
  const flightShot = $(".flight-shot"), flightCanvas = $(".flight-canvas"), flightInk = flightCanvas.getContext("2d");
  const engineShot = $(".engine-shot"), engineQuote = $(".engine-quote");
  const outboundCaption = $(".outbound-caption"), inboundCaption = $(".inbound-caption");
  const menu = $(".chapter-menu");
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

  function cut(element, opacity) {
    element.style.visibility = opacity > .001 ? "visible" : "hidden";
    element.style.setProperty("--cut", opacity.toFixed(3));
  }
  function windowAt(p, a, b, c, d) {
    return smooth(between(p, a, b)) * (1 - smooth(between(p, c, d)));
  }
  function drawFlight(t, returning) {
    const w = flightCanvas.clientWidth, h = flightCanvas.clientHeight;
    if (!w || !h) return;
    const density = Math.min(devicePixelRatio || 1, 1.5);
    const pw = Math.round(w * density), ph = Math.round(h * density);
    if (flightCanvas.width !== pw || flightCanvas.height !== ph) {
      flightCanvas.width = pw; flightCanvas.height = ph;
    }
    const ctx = flightInk;
    ctx.setTransform(pw / w, 0, 0, ph / h, 0, 0);
    const travel = returning ? 1 - t : t;
    const cx = w * (.62 + .09 * Math.sin(travel * 3)), cy = h * (.52 + .08 * Math.cos(travel * 4));
    const radius = Math.max(w, h);
    const fog = ctx.createRadialGradient(cx, cy, 1, cx, cy, radius * .85);
    fog.addColorStop(0, returning ? "#f8c58c" : "#b9eaff");
    fog.addColorStop(.025, returning ? "#975e3b" : "#426988");
    fog.addColorStop(.17, returning ? "#372336" : "#1c294b");
    fog.addColorStop(.62, "#090d20"); fog.addColorStop(1, "#040811");
    ctx.fillStyle = fog; ctx.fillRect(0, 0, w, h);
    function point(lane, depth) {
      const angle = lane * .253 + depth * 2.4 + travel * 2.1 + .21 * Math.sin(depth * 8 + travel * 6 + lane * .36);
      const spread = radius * (.008 + depth * depth * 1.32);
      return [cx + Math.cos(angle) * spread * 1.12, cy + Math.sin(angle) * spread * .69];
    }
    const color = returning ? "255,191,139" : "153,208,255";
    for (let lane = 0; lane < 26; lane++) {
      ctx.beginPath();
      for (let j = 0; j <= 56; j++) {
        const [x,y] = point(lane, j / 56);
        if (j === 0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
      }
      ctx.strokeStyle = "rgba(" + color + "," + (.16 + (lane % 4) * .095) + ")";
      ctx.lineWidth = lane % 5 === 0 ? 1.7 : .8; ctx.stroke();
      // A packet lights a short stretch of its strand as the camera passes.
      const lead = (lane * .38197 + travel * 1.35) % 1;
      const tail = Math.max(0, lead - .085);
      ctx.beginPath();
      for (let j = 0; j <= 10; j++) {
        const [x,y] = point(lane, mix(tail, lead, j / 10));
        if (!j) ctx.moveTo(x,y); else ctx.lineTo(x,y);
      }
      ctx.lineWidth = .7 + 1.8 * lead;
      ctx.strokeStyle = "rgba(" + color + "," + (.32 + .6 * lead) + ")";
      ctx.stroke();
    }
    const letters = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (let i = 0; i < 118; i++) {
      const lane = (i * 17) % 26, depth = (i * .618034 + travel * .82) % 1;
      const [x,y] = point(lane, depth);
      if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
      const opacity = .16 + .76 * depth;
      ctx.fillStyle = "rgba(" + color + "," + opacity + ")";
      if (i % 3 || depth < .28) {
        ctx.beginPath(); ctx.arc(x, y, .5 + 2 * depth, 0, 2 * Math.PI); ctx.fill();
      } else {
        const character = letters[(i + Math.floor(t * 43)) % letters.length];
        ctx.font = "500 " + Math.round(8 + 22 * depth * depth) + "px ui-monospace, monospace";
        ctx.fillText(character, x, y);
      }
    }
  }

  function paintCutaways(p, generated) {
    const out = windowAt(p, .22, .255, .395, .435);
    const inside = windowAt(p, .465, .495, .62, .655);
    const inbound = windowAt(p, .67, .70, .755, .795);
    cut(flightShot, Math.max(out, inbound)); cut(engineShot, inside);
    outboundCaption.style.visibility = out > .001 ? "visible" : "hidden";
    inboundCaption.style.visibility = inbound > .001 ? "visible" : "hidden";
    inboundCaption.style.setProperty("--inbound", inbound);
    if (out || inbound) drawFlight(inbound ? between(p,.67,.795) : between(p,.22,.435), !!inbound);
    if (inside) {
      const zoom = smooth(between(p, .46, .66));
      engineShot.style.setProperty("--lens", 1.27 - .22 * zoom);
      engineShot.style.setProperty("--pan", mix(-3, 0, zoom) + "%");
      showText(engineQuote, answerText.slice(0, Math.ceil(answerText.length * generated)));
    }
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
    const current = p < .22 ? 0 : p < .46 ? 1 : p < .67 ? 2 : 3;
    buttons.forEach((button, i) => {
      if (i === current) button.setAttribute("aria-current", "step"); else button.removeAttribute("aria-current");
    });
    drawSignal(p);
    paintCutaways(p, generated);
  }

  function paintPicture(p) {
    const pin = picturePin.getBoundingClientRect(), preview = slot.getBoundingClientRect();
    const zoom = smooth(between(p, .37, .60)), reveal = between(p, .025, .34);
    // Expand the actual preview bounds into the viewport. The same image remains
    // under the moving frame throughout the transition, including on rotation.
    exposure.style.left = mix(preview.left - pin.left, 0, zoom) + "px";
    exposure.style.top = mix(preview.top - pin.top, 0, zoom) + "px";
    exposure.style.width = mix(preview.width, pin.width, zoom) + "px";
    exposure.style.height = mix(preview.height, pin.height, zoom) + "px";
    exposure.style.borderRadius = mix(14, 0, zoom) + "px";
    exposure.style.setProperty("--shade", zoom);
    makePreview(reveal);
    pixels.style.opacity = 1 - smooth(between(reveal, .82, 1));
    photo.style.opacity = between(reveal, .2, .95);
    exposure.style.opacity = .16 + .84 * between(p, .02, .12);
    picturePin.style.setProperty("--ui-alpha", 1 - smooth(between(p, .37, .52)));
    const trails = smooth(between(p, .735, .905));
    picturePin.style.setProperty("--revision", windowAt(p, .62, .67, .755, .815));
    // Locate the pole in the cropped photograph so the long exposure sweeps
    // around the stars on both wide and portrait screens.
    const crop = innerWidth <= 760 ? .43 : .5;
    const cover = Math.max(pin.width / 1672, pin.height / 941);
    picturePin.style.setProperty("--pole-x", (596 * cover - (1672 * cover - pin.width) * crop) + "px");
    picturePin.style.setProperty("--pole-y", (112 * cover - (941 * cover - pin.height) * .5) + "px");
    picturePin.style.setProperty("--arc", (trails * 360).toFixed(1) + "deg");
    picturePin.style.setProperty("--trails", smooth(between(p, .735, .825)));
    picturePin.style.setProperty("--last-lens", 1 + .07 * smooth(between(p, .84, 1)));
    picturePin.style.setProperty("--final-alpha", smooth(between(p, .89, .965)));
    finalCopy.inert = p < .93;
    percent.textContent = Math.round(reveal * 100) + "%";
    scale.style.setProperty("--render", percent.textContent);
    showText(label, reveal < .28 ? "Finding the horizon" : reveal < .66 ? "Shaping the mountains" : reveal < 1 ? "Resolving the stars" : "Image ready");
  }
  function makePreview(reveal) {
    if (!pixelContext || !photo.naturalWidth) return;
    // New sample sizes give the developing photograph distinct levels of detail.
    const samples = [12, 22, 38, 64, 112, 200];
    const width = samples[Math.min(samples.length - 1, Math.floor(reveal * samples.length))];
    if (pixels.width === width) return;
    pixels.width = width; pixels.height = Math.round(width * photo.naturalHeight / photo.naturalWidth);
    pixelContext.drawImage(photo, 0, 0, pixels.width, pixels.height);
  }
  function paint() {
    const end = scrollY + picture.getBoundingClientRect().bottom - innerHeight;
    bar.style.setProperty("--film", clamp(scrollY / Math.max(1, end)));
    if (!animated) return;
    for (const section of [overture, ...locations, exchange, picture]) {
      const pin = section.firstElementChild, rect = section.getBoundingClientRect();
      if (rect.top > innerHeight || rect.bottom < 0) continue;
      const p = scrollProgress(section, pin.offsetHeight);
      if (section === exchange) paintChat(p);
      else if (section === picture) paintPicture(p);
      else {
        const camera = smooth(p);
        pin.style.setProperty("--lens", (1.035 + camera * .20).toFixed(3));
        pin.style.setProperty("--pan", ((section === locations[1] ? 1 : -1) * camera * 3.2).toFixed(2) + "%");
        pin.style.setProperty("--tilt", (camera * 1.5).toFixed(2) + "%");
        pin.style.setProperty("--lift", (-camera * 28).toFixed(1) + "px");
      }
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
    animated = !preference.matches && room.matches && !!ink && !!pixelContext && !!flightInk;
    document.documentElement.classList.toggle("journey", animated);
    $(".beats").hidden = !animated; scale.hidden = !animated;
    if (!animated) {
      for (const el of [board, hero, picturePin, exposure, pixels, photo, flightShot, engineShot, outboundCaption, inboundCaption]) el.removeAttribute("style");
      showText(engineQuote, ""); showText(pcStatus, "Response generated"); showText(reply, answerText); showText(draft, ""); finalCopy.inert = false;
    } else {
      // Also initialize off-screen controls before tabbing or following deep links.
      finalCopy.inert = true;
      paintChat(scrollProgress(exchange, exchange.firstElementChild.offsetHeight));
      paintPicture(scrollProgress(picture, picturePin.offsetHeight));
    }
    // The pinned scenes change the document height before Lenis receives its
    // debounced resize event. Chapter links can be followed immediately on load.
    lenis?.resize();
    refresh();
  }

  buttons.forEach(button => button.addEventListener("click", () => {
    const distance = exchange.offsetHeight - exchange.firstElementChild.offsetHeight;
    const y = scrollY + exchange.getBoundingClientRect().top - bar.offsetHeight + distance * Number(button.dataset.beat);
    if (lenis) lenis.scrollTo(y); else window.scrollTo(0, y);
  }));
  function positionFor(target) {
    if (target.id === "top") return 0;
    const scene = animated && target.hasAttribute("data-time") && target.closest(".sequence");
    if (!scene) return scrollY + target.getBoundingClientRect().top - bar.offsetHeight;
    return scrollY + scene.getBoundingClientRect().top - bar.offsetHeight +
      (scene.offsetHeight - scene.firstElementChild.offsetHeight) * Number(target.dataset.time);
  }
  function alignFragment() {
    const target = document.getElementById(location.hash.slice(1));
    if (!animated || !target?.hasAttribute("data-time")) return;
    if (lenis) { lenis.resize(); lenis.scrollTo(positionFor(target), { immediate: true }); }
    else scrollTo(0, positionFor(target));
  }
  addEventListener("hashchange", alignFragment);
  addEventListener("pageshow", event => {
    if (!event.persisted) requestAnimationFrame(alignFragment);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && menu.open) { menu.open = false; menu.querySelector("summary").focus(); }
  });
  document.addEventListener("click", event => {
    const link = event.target.closest('a[href^="#"]');
    if (menu.open && (!menu.contains(event.target) || link)) menu.open = false;
    if (!lenis || !link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = document.getElementById(link.hash.slice(1));
    if (!target) return;
    event.preventDefault();
    const y = positionFor(target);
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
  photo.addEventListener("load", refresh);
  configure();
})();
