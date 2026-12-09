(() => {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const nav = document.querySelector(".nav"), tourNav = document.querySelector(".chapter-nav");
  const chapters = [...document.querySelectorAll(".chapter")].map(article => ({
    article, anchor: document.getElementById(article.dataset.chapter), art: article.querySelector(".art"),
    link: tourNav.querySelector('a[href="#' + article.dataset.chapter + '"]')
  }));
  const hero = document.querySelector(".hero"), photo = hero.querySelector("img");
  const canvas = document.querySelector("#jarvis-orb"), voice = canvas.parentElement;
  let lenis, orb, visible = false, frame = 0, lastScroll = -1;
  let cursor = null;
  const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
  function paint() {
    const railHeight = nav.offsetHeight + tourNav.offsetHeight;
    let active = chapters[0];
    for (const chapter of chapters) {
      const top = chapter.anchor.getBoundingClientRect().top;
      if (top < railHeight + innerHeight * .3) active = chapter;
      if (!motion.matches) {
        const offset = clamp((top - railHeight) / innerHeight, -1, 1);
        chapter.art.style.transform = "translateY(" + (offset * 13).toFixed(1) + "px)";
        chapter.art.style.setProperty("--arrival", String(Math.max(0, offset)));
      } else { chapter.art.style.removeProperty("transform"); chapter.art.style.removeProperty("--arrival"); }
    }
    for (const chapter of chapters) {
      if (chapter === active) chapter.link.setAttribute("aria-current", "location");
      else chapter.link.removeAttribute("aria-current");
    }
    if (!motion.matches && innerWidth > 720) {
      photo.style.transform = "translateY(" + Math.min(scrollY * .14, hero.offsetHeight * .05).toFixed(1) + "px)";
    } else photo.style.removeProperty("transform");
  }
  function tick(time) {
    frame = 0;
    lenis?.raf(time);
    if (scrollY !== lastScroll) { lastScroll = scrollY; paint(); }
    if (visible && !motion.matches) {
      if (orb === undefined) orb = window.createOrb?.(canvas, { budget: 700000 }) || null;
      if (orb) {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        orb({ W: w, H: h, cx: w / 2, cy: h / 2, R: Math.min(w,h) * .28, t: time, eyes: 1, look: cursor, dark: true, alpha: 1 });
        voice.querySelector(".orb-still").hidden = true;
      }
    }
    if (lenis || (visible && orb && !motion.matches)) schedule();
  }
  function schedule() { if (!frame && !document.hidden) frame = requestAnimationFrame(tick); }
  function configure() {
    lenis?.destroy();
    lenis = !motion.matches && window.Lenis ? new Lenis({ duration: 1.15, smoothWheel: true, touchMultiplier: 1 }) : null;
    canvas.hidden = motion.matches;
    voice.querySelector(".orb-still").hidden = !motion.matches && !!orb;
    lastScroll = -1; schedule();
  }
  voice.addEventListener("pointermove", e => {
    const r = voice.getBoundingClientRect(); cursor = { x: e.clientX - r.left, y: e.clientY - r.top };
  });
  voice.addEventListener("pointerleave", () => { cursor = null; });
  new IntersectionObserver(entries => { visible = entries[0].isIntersecting; schedule(); }).observe(voice);
  document.addEventListener("click", event => {
    const link = event.target.closest('a[href^="#"]');
    if (!lenis || !link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = document.getElementById(link.hash.slice(1));
    if (!target) return;
    event.preventDefault();
    const offset = target.classList.contains("chapter-anchor") ? -(nav.offsetHeight + tourNav.offsetHeight) : -nav.offsetHeight;
    lenis.scrollTo(target.id === "top" ? 0 : target, { offset, onComplete() {
      if (location.hash !== link.hash) history.pushState(null, "", link.hash);
      if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
      target.focus({ preventScroll: true });
    } });
  });
  addEventListener("resize", () => { lastScroll = -1; schedule(); });
  addEventListener("scroll", schedule, { passive: true });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(frame); frame = 0; } else schedule(); });
  motion.addEventListener("change", configure);
  configure();
})();
