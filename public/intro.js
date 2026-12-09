(() => {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const bar = document.querySelector(".topbar");
  const chapters = [...document.querySelectorAll(".chapter")].map(article => ({
    article,
    sample: article.querySelector(".sample"),
    link: document.querySelector('.chapter-nav a[href="#' + article.id + '"]')
  }));
  const canvas = document.querySelector("#landscape");
  const context = canvas.getContext("2d");
  const light = document.querySelector("#light");
  const reading = document.querySelector(".light-line output");
  const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
  let lenis, frame = 0, lastScroll = -1, lastLight = "";

  // A fixed seed keeps each ridge in the same place when the light or viewport changes.
  function noise(x, seed) {
    const i = Math.floor(x), fraction = x - i;
    const blend = fraction * fraction * (3 - 2 * fraction);
    const hash = n => {
      const value = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
      return value - Math.floor(value);
    };
    return hash(i) * (1 - blend) + hash(i + 1) * blend;
  }

  function drawPrint() {
    if (!context) return;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    const scale = Math.min(devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * scale), pixelHeight = Math.round(height * scale);
    const angle = Number(light.value);
    const key = [pixelWidth, pixelHeight, angle].join("/");
    if (key === lastLight) return;
    lastLight = key;
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth; canvas.height = pixelHeight;
    }
    const w = 860, h = 550, t = angle / 90;
    context.setTransform(pixelWidth / w, 0, 0, pixelHeight / h, 0, 0);
    const sunX = w * (.78 - .48 * t), sunY = h * (.48 - .30 * t);
    const sky = context.createLinearGradient(0, 0, 0, h * .85);
    sky.addColorStop(0, "hsl(" + (254 - 20 * t) + " 32% " + (30 + t * 9) + "%)");
    sky.addColorStop(.54, "hsl(" + (336 - 65 * t) + " 35% 64%)");
    sky.addColorStop(1, "#ffc48e");
    context.fillStyle = sky;
    context.fillRect(0, 0, w, h);
    const glow = context.createRadialGradient(sunX, sunY, 20, sunX, sunY, 250);
    glow.addColorStop(0, "#ffcc916e"); glow.addColorStop(1, "#ffc49800");
    context.fillStyle = glow; context.fillRect(0, 0, w, h);
    context.fillStyle = "#ffdeb1";
    context.beginPath(); context.arc(sunX, sunY, 58, 0, 2 * Math.PI); context.fill();

    // Far ridges use close, pale contours. Darker foreground ridges spread them apart.
    const ridges = [
      { base: 335, peak: 100, center: .22, width: .30, seed: 3, fill: "#aa7895", ink: "#ffd1b4", rows: 35 },
      { base: 370, peak: 136, center: .83, width: .24, seed: 6, fill: "#826186", ink: "#f6b9b1", rows: 33 },
      { base: 411, peak: 156, center: .34, width: .25, seed: 9, fill: "#614970", ink: "#e1a3b4", rows: 29 },
      { base: 453, peak: 163, center: .94, width: .26, seed: 12, fill: "#453759", ink: "#bd8fb4", rows: 25 },
      { base: 528, peak: 111, center: .02, width: .30, seed: 15, fill: "#2b253e", ink: "#9b78a5", rows: 18 }
    ];
    for (const ridge of ridges) {
      const depths = [], detail = [];
      for (let x = 0; x <= w; x += 2) {
        const u = x / w;
        const peak = Math.exp(-Math.pow((u - ridge.center) / ridge.width, 2));
        const texture = (noise(u * 7, ridge.seed) - .5) * 62 +
          (noise(u * 20, ridge.seed) - .5) * 31 + (noise(u * 64, ridge.seed) - .5) * 9;
        depths.push(ridge.base - ridge.peak * peak - texture);
        detail.push(noise(u * 11, ridge.seed + 4) * 20 + 10 * Math.sin(u * 9 + ridge.seed));
      }
      context.beginPath(); context.moveTo(0, h);
      depths.forEach((y, i) => context.lineTo(i * 2, y));
      context.lineTo(w, h); context.closePath();
      context.fillStyle = ridge.fill; context.fill();
      context.strokeStyle = ridge.ink; context.lineWidth = 1.05;
      for (let row = 0; row <= ridge.rows; row++) {
        const f = row / ridge.rows;
        context.globalAlpha = row === 0 ? .9 : .65 - .23 * f;
        context.beginPath();
        depths.forEach((top, i) => {
          const y = top + (h + 72 - top) * f + detail[i] * Math.sin(Math.PI * 2 * f) * .52;
          if (!i) context.moveTo(0, y); else context.lineTo(i * 2, y);
        });
        context.stroke();
      }
      context.globalAlpha = 1;
    }
  }

  function updateScroll() {
    const selected = chapters.filter(chapter =>
      chapter.article.getBoundingClientRect().top <= bar.offsetHeight + Math.min(innerHeight * .25, 180)
    ).pop() || chapters[0];
    for (const chapter of chapters) {
      if (chapter === selected) chapter.link.setAttribute("aria-current", "location");
      else chapter.link.removeAttribute("aria-current");
      const progress = (chapter.article.getBoundingClientRect().top - innerHeight * .28) / innerHeight;
      chapter.sample.style.setProperty("--drift", reducedMotion.matches ? "0px" : clamp(progress * 16, -12, 16).toFixed(1) + "px");
    }
    if (canvas.getBoundingClientRect().bottom >= 0) {
      const shift = reducedMotion.matches ? 0 : clamp(scrollY * .035, 0, canvas.clientHeight * .02);
      canvas.style.setProperty("--shift", shift.toFixed(1) + "px");
      drawPrint();
    }
  }
  function tick(time) {
    frame = 0;
    lenis?.raf(time);
    if (lastScroll !== scrollY) { lastScroll = scrollY; updateScroll(); }
    if (lenis) schedule();
  }
  function schedule() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
  }
  function refresh() { lastScroll = -1; schedule(); }
  function configure() {
    lenis?.destroy();
    lenis = !reducedMotion.matches && window.Lenis ? new Lenis({ duration: 1.05, smoothWheel: true }) : null;
    refresh();
  }
  if (context) {
    document.querySelector(".light-control").hidden = false;
    light.addEventListener("input", () => {
      reading.value = light.value + "°";
      light.setAttribute("aria-valuetext", light.value + " degrees");
      lastScroll = -1; schedule();
    });
    light.setAttribute("aria-valuetext", light.value + " degrees");
  }
  document.addEventListener("click", event => {
    const link = event.target.closest('a[href^="#"]');
    if (!lenis || !link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = document.getElementById(link.hash.slice(1));
    if (!target) return;
    event.preventDefault();
    const position = target.id === "top" ? 0 : scrollY + target.getBoundingClientRect().top - bar.offsetHeight - 18;
    lenis.scrollTo(position, { onComplete() {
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
  reducedMotion.addEventListener("change", configure);
  configure();
})();
