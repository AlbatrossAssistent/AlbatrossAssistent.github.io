/*
 * Albatross wallpaper: flowing glass waves, drawn live on #waves with a small WebGL shader.
 * Five layers of colour, each with a wavy crest that drifts and swells over time, a bright rim of light along the crest,
 * depth inside the layer and a soft shadow on the layer behind. Light and dark palettes follow data-theme.
 * Cheap on purpose: drawn at a reduced resolution (the waves are soft, so the browser's upscaling is invisible) and at
 * most 30 frames a second; it stops while the page is hidden or the wallpaper is covered (Background: plain or model
 * wallpaper), and draws one still frame when the system asks for reduced motion. Without WebGL the static
 * wallpaper-*.svg under it (glass.css) shows instead.
 */
(function () {
  "use strict";
  const canvas = document.getElementById("waves");
  if (!canvas) return;
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power", preserveDrawingBuffer: false });
  if (!gl) { canvas.remove(); return; }

  const VERT = "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }";
  const FRAG = `
precision mediump float;
uniform vec2 res;
uniform float t;
uniform float dark;
uniform vec3 top, bottom;
uniform vec3 c0, c1, c2, c3, c4;
vec3 layerColor(int i) { if (i == 0) return c0; if (i == 1) return c1; if (i == 2) return c2; if (i == 3) return c3; return c4; }
void main() {
  vec2 uv = gl_FragCoord.xy / res;               // y = 1 at the top
  float x = uv.x * res.x / res.y;                // waves keep their shape on wide and tall screens
  vec3 c = mix(bottom, top, uv.y);
  float px = 1.6 / res.y;
  for (int i = 0; i < 5; i++) {
    float f = float(i);
    float crest = 0.84 - f * 0.165
      + 0.065 * sin(x * (1.05 + f * 0.21) + t * (0.16 + f * 0.035) + f * 1.7)
      + 0.032 * sin(x * (2.2 - f * 0.15) - t * (0.23 + f * 0.03) + f * 4.1)
      + 0.014 * sin(x * (4.3 + f * 0.4) + t * (0.41 - f * 0.04) + f * 2.3);
    float d = crest - uv.y;                       // > 0 below the crest, inside this layer
    float inside = smoothstep(-px, px, d);
    vec3 col = layerColor(i);
    float depth = clamp(d / 0.2, 0.0, 1.0);
    vec3 body = mix(col * 1.06 + 0.05, col * (0.78 + 0.1 * dark), depth);
    float shade = smoothstep(0.06, 0.0, -d) * (1.0 - inside);   // a soft shadow cast on the layer behind
    c *= 1.0 - shade * mix(0.07, 0.4, dark);
    c = mix(c, body, inside * 0.94);
    float rim = exp(-pow((d - 0.005) / 0.0045, 2.0));          // the line of light along the crest
    c += rim * inside * mix(0.42, 0.16, dark);
  }
  gl_FragColor = vec4(c, 1.0);
}`;
  function shader(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; }
  const vs = shader(gl.VERTEX_SHADER, VERT), fs = shader(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) { canvas.remove(); return; }
  const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.remove(); return; }
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);   // one triangle over the screen
  const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {}; for (const n of ["res", "t", "dark", "top", "bottom", "c0", "c1", "c2", "c3", "c4"]) U[n] = gl.getUniformLocation(prog, n);

  // back to front: the first layer is highest on the screen
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const PALETTES = {
    light: { top: "#eaf2ff", bottom: "#f7f2fb", layers: ["#b7d4ff", "#cfc3ff", "#ffc9de", "#bdeedc", "#ffd9bf"] },
    dark: { top: "#060914", bottom: "#020205", layers: ["#173482", "#2c2070", "#561c52", "#0b4f56", "#5c3214"] },
  };
  let palette = "";
  function setPalette(name) {
    if (name === palette) return; palette = name;
    const p = PALETTES[name];
    gl.uniform3fv(U.top, hex(p.top)); gl.uniform3fv(U.bottom, hex(p.bottom));
    p.layers.forEach((h, i) => gl.uniform3fv(U["c" + i], hex(h)));
    gl.uniform1f(U.dark, name === "dark" ? 1 : 0);
  }

  // drawn below the screen's resolution to stay cheap, but not so far below that the glass, which magnifies it at the rim,
  // shows the pixels: three quarters of the screen's pixels (half on phones)
  const small = matchMedia("(max-width: 820px), (pointer: coarse)").matches;
  const SCALE = Math.min(2, devicePixelRatio || 1) * (small ? .5 : .75), FRAME_MS = small ? 50 : 33;
  function resize() {
    const w = Math.max(2, Math.round(innerWidth * SCALE)), h = Math.max(2, Math.round(innerHeight * SCALE));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); gl.uniform2f(U.res, w, h); }
  }
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const covered = () => { const bg = document.documentElement.dataset.bg; return bg === "plain" || bg === "wall"; };
  const start = performance.now() - Math.random() * 60000;   // each start at another point of the flow
  let raf = 0, last = 0;
  function draw(now) {
    raf = 0;
    if (document.hidden || covered()) return;              // visibilitychange and the observer below start it again
    if (now - last >= FRAME_MS) {
      last = now;
      resize();
      setPalette(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
      gl.uniform1f(U.t, (now - start) / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (!still.matches) raf = requestAnimationFrame(draw);
  }
  const kick = () => { if (!raf) { last = 0; raf = requestAnimationFrame(draw); } };
  document.addEventListener("visibilitychange", kick);
  addEventListener("resize", kick);
  still.addEventListener?.("change", kick);
  new MutationObserver(kick).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-bg"] });
  canvas.addEventListener("webglcontextlost", () => { cancelAnimationFrame(raf); raf = 0; canvas.remove(); });   // the static wallpaper takes over
  kick();
})();
