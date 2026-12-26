// The canvas and preference keep the original "waves" key for existing profiles.
(() => {
  "use strict";
  const canvas = document.getElementById("waves");
  const controls = document.getElementById("liveScenes");
  if (!canvas || !controls) return;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return;
  const names = { moonrise: "Moonrise", aurora: "Northern Lights", silk: "Silk" };
  const root = document.documentElement;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const { sin, cos, PI } = Math;

  function surface(w, h) {
    const layer = document.createElement("canvas");
    layer.width = w;
    layer.height = h;
    return layer.getContext("2d");
  }

  function seeded(seed) {
    return () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  }

  function gradient(g, colors) {
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
  }

  function wash(c, from, to, ...colors) {
    c.fillStyle = gradient(c.createLinearGradient(0, from, 0, to), colors);
    c.fillRect(0, from, c.canvas.width, to - from);
  }

  function glow(c, x, y, rx, ry, color) {
    c.save();
    c.translate(x, y);
    c.scale(rx, ry);
    c.fillStyle = gradient(c.createRadialGradient(0, 0, 0, 0, 0, 1), [color, color.slice(0, 7) + "00"]);
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }

  // Subdivide a hand-shaped skyline. All the fine detail is generated just
  // once per size, so there is no crawling noise as the light moves.
  function ridge(c, random, profile, top, bottom, shore, trees) {
    const { width: w, height: h } = c.canvas;
    const points = [];
    function split(x, y, end, next, roughness) {
      if (end - x <= 1.4) { points.push([x, y]); return; }
      const mid = (x + end) / 2;
      const peak = (y + next) / 2 + (random() - .5) * roughness;
      split(x, y, mid, peak, roughness * .61);
      split(mid, peak, end, next, roughness * .61);
    }
    for (let i = 1; i < profile.length; i++) {
      const dx = w / (profile.length - 1);
      split((i - 1) * dx, profile[i - 1] * h, i * dx, profile[i] * h, Math.min(dx * .47, h * .051));
    }
    points.push([w, profile.at(-1) * h]);
    const peak = Math.min(...profile) * h;
    c.fillStyle = gradient(c.createLinearGradient(0, peak, 0, shore), [top, bottom]);
    c.beginPath();
    c.moveTo(0, shore);
    for (const [x, y] of points) {
      c.lineTo(x, y);
      if (trees && y < shore) {
        const size = (.18 + random() ** 3) * Math.min(shore - y, h * .2) * .17;
        c.lineTo(x + size * .14, y - size);
        c.lineTo(x + size * .28, y);
      }
    }
    c.lineTo(w, shore);
    c.fill();
  }

  function landscape(w, h, dark, north, preview) {
    const base = surface(w, h);
    const rand = seeded(north ? 481 : 101);
    const shore = Math.round(h * (north ? .78 : .73));
    const scale = Math.min(w, h);
    // Keep the disc in the space between the toolbar and the home composer.
    const unit = w / (innerWidth || w);
    const compact = innerWidth <= 820;
    const mx = w * (compact && !preview ? .823 : .756);
    const my = preview ? h * .18 : Math.min(h * .18, (compact ? 103 : 132) * unit);
    const radius = preview ? scale * .054 : Math.min(scale * (compact ? .061 : .05), (compact ? 26 : 49) * unit);
    const sky = north
      ? dark ? ["#061026", "#112948", "#285274", "#7998ae"] : ["#809dd4", "#aecbe9", "#c5e9ec", "#fff1dc"]
      : dark ? ["#080e28", "#212e59", "#655982", "#ec9a90"] : ["#95b9ea", "#cadbf6", "#f7d8db", "#ffcb99"];
    wash(base, 0, shore, ...sky);
    if (!north) {
      glow(base, mx, shore * .84, w * .57, h * .46, dark ? "#ff8c702e" : "#ffedc5e0");
      glow(base, mx, my, radius * 4.7, radius * 4.7, dark ? "#adb9ff40" : "#fff3df88");
      glow(base, mx, my, radius * 1.6, radius * 1.6, "#fff3e550");
      base.fillStyle = gradient(base.createLinearGradient(mx, my - radius, mx, my + radius),
        dark ? ["#fffdf3", "#ffe4c7"] : ["#fffdf3", "#fff5e3b0"]);
      base.beginPath();
      base.arc(mx, my, radius, 0, 2 * PI);
      base.fill();
      base.save();
      base.clip();
      for (let i = 0; i < 110; i++) {
        glow(base, mx + (rand() * 2 - 1) * radius, my + (rand() * 2 - 1) * radius,
          radius * (.06 + rand() * .28), radius * (.06 + rand() * .29), "#ad82970a");
      }
      base.restore();
    }

    const air = dark ? ["#66577a", "#b1788b", "#49436b", "#796488", "#282e54", "#414266", "#111d39", "#212d52"]
      : ["#c59daf", "#ffe0c9", "#9d90b5", "#eabdbf", "#737eaa", "#b4acd2", "#495e8b", "#8391b6"];
    if (north) {
      ridge(base, rand, [.61,.57,.60,.66,.68,.72,.69,.66,.62,.56,.58,.52,.56],
        dark ? "#1d3155" : "#7792b0", dark ? "#516181" : "#c2dae0", shore);
      ridge(base, rand, [.54,.58,.64,.65,.71,.75,.78,.76,.72,.7,.63],
        dark ? "#101f39" : "#597898", dark ? "#283d59" : "#9dbdcd", shore);
      ridge(base, rand, [.68,.72,.77,.79,.81,.82,.8,.78,.74,.72,.68,.62,.61],
        dark ? "#071327" : "#375675", dark ? "#0e2037" : "#678ba8", shore, true);
    } else {
      ridge(base, rand, [.47,.43,.49,.42,.48,.51,.55,.49,.52,.46,.51,.49,.42,.46,.43,.45,.39,.42],
        air[0], air[1], shore);
      ridge(base, rand, [.35,.39,.45,.43,.49,.52,.58,.61,.58,.57,.53,.55,.50,.46,.40],
        air[2], air[3], shore);
      ridge(base, rand, [.48,.47,.54,.56,.59,.65,.68,.69,.67,.63,.61,.54,.52,.47],
        air[4], air[5], shore);
      ridge(base, rand, [.53,.58,.64,.68,.71,.745,.76,.75,.74,.715,.69,.63,.60,.55],
        air[6], air[7], shore, true);
    }
    // Mirror the same ridges in the lake and soften their reflection with depth.
    const ripple = seeded(32);
    const reflection = surface(w, h - shore);
    for (let row = shore; row < h; row++) {
      const depth = row - shore;
      const offset = (ripple() - .5) * depth * .054;
      const sourceY = Math.max(0, shore - 1 - depth * 1.2 + offset);
      reflection.drawImage(base.canvas, 0, sourceY, w, 1, -w * .008 + offset, depth, w * 1.016, 1);
    }
    base.drawImage(reflection.canvas, 0, shore);
    wash(base, shore, h, ...(dark
      ? ["#b0a7e02b", "#4d53878c", "#0f193de6"]
      : ["#fef5ea66", "#b8c5ed9c", "#7897c5e6"]));
    if (!north) glow(base, mx, shore, w * .26, h * .35, dark ? "#ffc49c29" : "#ffeabb66");

    const stars = Array.from({ length: dark ? 220 : 38 }, () =>
      [rand() * w, rand() ** 1.35 * h * (north ? .52 : .39), rand() * 6, (.65 + rand() ** 4 * 1.65) * scale / 940]);
    // Use a separate stream so the lake stays the same when switching themes.
    const water = seeded(42);
    const glints = Array.from({ length: 330 }, () => {
      const d = water(), x = water() * w;
      const lit = !north && Math.abs(x - mx) < (.035 + d * .16) * w * water();
      return [x, shore + d * (h - shore), water() * 6, (water() + .1) * (.004 + .033 * d) * w, lit];
    });
    const curtains = north && surface(Math.min(520, w), Math.min(320, Math.round(h * .55)));
    const mist = surface(512, 96);
    for (let i = 0; i < 60; i++) {
      const x = rand() * 360 + 76;
      glow(mist, x, 55 + sin(x / 60) * 8 + rand() * 15, 25 + rand() * 51, 2 + rand() * 16, "#fff3e729");
    }

    return (c, t) => {
      c.drawImage(base.canvas, 0, 0);
      c.fillStyle = "#fffdf3";
      for (const [x, y, p, size] of stars) {
        c.globalAlpha = (.56 + .4 * sin(t * .93 + p * 13)) * (dark ? 1 : .68);
        c.fillRect(x, y, size, size);
      }
      c.globalAlpha = 1;
      const meteor = (t + 24) % 31;
      if (dark && meteor < 1.6) {
        const x = w * (.62 - meteor * .15), y = h * (.04 + meteor * .085);
        c.globalAlpha = .67 * sin(PI * meteor / 1.6);
        c.strokeStyle = gradient(c.createLinearGradient(x, y, x + w * .08, y - h * .045), ["#fffaf3", "#dceeff00"]);
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + w * .08, y - h * .045);
        c.stroke();
        c.globalAlpha = 1;
      }
      if (north) {
        aurora(curtains, t, dark);
        c.drawImage(curtains.canvas, 0, 0, w, h * .55);
        c.save();
        c.translate(0, h);
        c.scale(1, -1);
        c.globalAlpha = .26;
        c.drawImage(curtains.canvas, 0, -h * .19, w, h * .41);
        c.restore();
      } else {
        for (let i = 0; i < 5; i++) {
          const x = [.19, .62, -.17, .04, .52][i] + .105 * sin(t * .072 + i * 2);
          const y = [.21, .145, .29, .45, .57][i] + .009 * sin(t * .17 + i);
          c.globalAlpha = (dark ? .28 : .54) + .09 * cos(t * .14 + i);
          c.drawImage(mist.canvas, x * w, y * h, w * .62, h * (.09 + i * .009));
        }
      }
      c.fillStyle = "#fff2dd";
      for (const [x, y, p, width, lit] of glints) {
        const flicker = .5 + .5 * sin(t * (1.3 + .08 * p) + p * 8);
        c.globalAlpha = flicker * (lit ? .72 : dark ? .078 : .19);
        c.fillRect(x + width * sin(p + t * .61), y, width * (.4 + flicker), Math.max(.55, h / 980));
      }
      c.globalAlpha = 1;
    };
  }

  // Each ray has an independent falloff above and below the drifting fold.
  // Composite this small translucent buffer over both the sky and the lake.
  function aurora(c, t, dark) {
    const { width: w, height: h } = c.canvas;
    c.clearRect(0, 0, w, h);
    for (let layer = 0; layer < 2; layer++) {
      for (let x = 0; x < w; x++) {
        const u = x / w, a = u * 7 + t * .17 + layer * 4;
        const y = h * (.44 + .15 * layer + .21 * sin(a + .7 * sin(a * 2.2)) + .07 * cos(a * 2.8 - t * .4));
        const tail = h * (.51 + .19 * sin(a * 1.7 + t * .14));
        const g = c.createLinearGradient(0, y - tail, 0, y + h * .16);
        g.addColorStop(0, "#818cff00");
        g.addColorStop(.42, layer ? "#9188ff52" : "#53d0ed57");
        g.addColorStop(.72, layer ? "#99baffc4" : "#68ffcfdb");
        g.addColorStop(.77, layer ? "#c2eeff9c" : "#9affdcb5");
        g.addColorStop(1, "#62dcea00");
        c.globalAlpha = (dark ? .66 : .8) * (.59 + .25 * cos(a * 2.8) + .07 * sin(x * .24 + cos(x * .115) * 4 + t) + .03 * sin(x * 1.7));
        c.fillStyle = g;
        c.fillRect(x, 0, 1, h);
      }
    }
    c.globalAlpha = 1;
  }

  function silk(w, h, dark) {
    const colors = dark ? ["#11152f", "#2c327e", "#101643", "#090e24"] : ["#e6edff", "#cfccfc", "#ffe4da", "#e7eaff"];
    const folds = dark ? [
      ["#6570bf", "#4149a5", "#242464", "#191a5000"],
      ["#9677cb", "#62489f", "#432879", "#33267a00"],
      ["#538ab7", "#30558f", "#17265f", "#18164b00"],
      ["#7679c3", "#4543a0", "#151b49", "#070f2e"]
    ] : [
      ["#fffffc", "#cec7fa", "#b2b5ed", "#b198ed00"],
      ["#fffaf6", "#ffc9bb", "#e0a6ce", "#c5a5ee00"],
      ["#fffefa", "#d0dffe", "#93b8e4", "#86a2df00"],
      ["#fff7fd", "#decffd", "#b5b3e6", "#898fcc"]
    ];
    return (c, t) => {
      wash(c, 0, h, ...colors);
      glow(c, w * .28, h * .21, w * .7, h * .67, dark ? "#090e29cc" : "#fffcf6dc");
      c.save();
      c.scale(w, h);
      for (let i = 0; i < folds.length; i++) {
        const a = t * .16 + i * 1.8;
        const left = [.29, .64, .48, .9][i] + .1 * sin(a);
        const right = [-.21, .03, .17, .50][i] + .13 * cos(a);
        const cy = [.98, .5, 1.19, 1.12][i] + .17 * cos(a * 1.2);
        const dy = [.88, .91, .35, .91][i] + .16 * sin(a * .8);
        // Trace a family of curves, fanning out and crossing at the twist.
        function curve(z) {
          c.moveTo(-.08, left + z * .86);
          c.bezierCurveTo(.38 + z * .22, cy + z * .37, .68 + .15 * sin(a) - z * .26, dy + z * .8, 1.08, right + z * 1.04);
        }
        c.beginPath();
        curve(0);
        c.lineTo(1.08, 1.6);
        c.lineTo(-.08, 1.6);
        c.closePath();
        const mid = (left + 3 * cy + 3 * dy + right) / 8;
        const g = c.createLinearGradient(.5, mid - .19, .76, mid + .33);
        g.addColorStop(0, folds[i][0]);
        g.addColorStop(.28, folds[i][1]);
        g.addColorStop(.66, folds[i][2]);
        g.addColorStop(1, folds[i][3]);
        c.fillStyle = g;
        c.fill();
        c.beginPath();
        curve(0);
        c.lineWidth = 1.3 / h;
        c.strokeStyle = dark ? "#d9e7ffab" : "#fffffff2";
        c.stroke();
        c.beginPath();
        for (let j = 1; j <= 42; j++) curve(.00019 * j * j);
        c.lineWidth = .68 / h;
        c.strokeStyle = dark ? "#dfedff26" : "#ffffff54";
        c.stroke();
      }
      c.restore();
    };
  }

  function renderer(target, name, dark) {
    const { width, height } = target;
    return name === "silk" ? silk(width, height, dark) : landscape(width, height, dark, name === "aurora", target !== canvas);
  }

  let choice, motion, theme, render, last, frame, time = 0;
  const previews = new Map();
  const group = document.createElement("div");
  group.className = "live-options";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Wallpaper scene");
  function change(detail) {
    controls.dispatchEvent(new CustomEvent("wallpaperchange", { detail }));
  }
  for (const [key, name] of Object.entries(names)) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", name);
    const preview = document.createElement("canvas");
    preview.width = 288;
    preview.height = 162;
    preview.setAttribute("aria-hidden", "true");
    button.append(preview, name);
    button.onclick = () => change({ live: key });
    group.append(button);
    previews.set(key, preview);
  }
  const label = document.createElement("label");
  const animate = document.createElement("input");
  animate.type = "checkbox";
  animate.onchange = () => change({ liveMotion: animate.checked });
  label.append(animate, "Animate wallpaper");
  controls.append(group, label);

  const remote = () => document.body.classList.contains("remote-view");
  const covered = () => document.hidden || root.dataset.bg !== "waves" || remote();

  function draw(now) {
    frame = 0;
    if (covered()) return;
    if (!last || now - last >= (innerWidth <= 820 ? 62 : 45)) {
      if (last) time += Math.min(now - last, 100) / 1000;
      last = now;
      render(ctx, time);
    }
    if (motion && !reduced.matches) frame = requestAnimationFrame(draw);
  }

  function refresh() {
    cancelAnimationFrame(frame);
    last = 0;
    label.hidden = reduced.matches;
    if (!choice || covered()) return;
    const ratio = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(2100000 / (innerWidth * innerHeight)));
    const w = Math.max(2, Math.round(innerWidth * ratio));
    const h = Math.max(2, Math.round(innerHeight * ratio));
    const dark = root.dataset.theme === "dark";
    if (theme !== dark) {
      theme = dark;
      render = null;
      for (const [key, preview] of previews) renderer(preview, key, dark)(preview.getContext("2d"), 0);
    }
    if (!render || canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      render = renderer(canvas, choice, dark);
    }
    frame = requestAnimationFrame(draw);
  }

  window.liveWallpaper = {
    sync(settings) {
      const key = previews.has(settings?.live) ? settings.live : "moonrise";
      if (key !== choice) {
        choice = key;
        render = null;
        time = 0;
        for (const [id, preview] of previews) preview.parentElement.setAttribute("aria-pressed", String(id === key));
      }
      animate.checked = motion = settings?.liveMotion !== false;
      refresh();
    }
  };
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("resize", refresh);
  reduced.addEventListener("change", refresh);
  let wasRemote = remote();
  new MutationObserver(() => {
    if (wasRemote !== remote()) { wasRemote = remote(); refresh(); }
  }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
})();
