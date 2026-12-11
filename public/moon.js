/* Moonbase's moon: one realistic moon drawn live on the graphics card (WebGL), for the landing page and the app's opening
 * screen. Craters in three sizes with raised rims, dark seas (maria), fine dust, a soft day/night line, faint earthshine on
 * the night side, and the lights of the base that only show in the dark. Stars behind it.
 *   const moon = createMoon(canvas, { scale: .8 });
 *   moon.draw({ x, y, r, sun: [x, y, z], rot, tilt, lights, t, stars: [dx, dy] });   moon.project(pose) → the base on screen   // x, y, r in CSS pixels; sun is a direction; rot/tilt turn the surface
 * Returns null without WebGL, so the page can show a still fallback. */
(function () {
  "use strict";
  const VERT = "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }";
  const FRAG = `
precision highp float;
uniform vec2 uRes; uniform vec3 uMoon; uniform vec3 uSun; uniform float uRot; uniform float uLights; uniform float uT; uniform float uPx; uniform float uTilt; uniform vec2 uStar;

float h31(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0.0, a = .5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 1.7; a *= .5; } return s; }

// craters of one size: returns the slope (pushes the surface normal) in xyz and how much crater floor is here in w.
// Also real shadows: inside a bowl, the rim on the sun's side hides the sun when it stands low (s3: the sun's direction
// along the ground, tanE: how high it stands), so near the day/night line the craters fill with long shadows.
vec4 craters(vec3 p, float s, float depth, float seed, vec3 s3, float tanE, inout float shade) {
  vec3 q = p * s, c = floor(q); vec3 g = vec3(0.0); float floorAmt = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 cell = c + vec3(float(x), float(y), float(z));
    vec3 r = h33(cell + seed);
    if (r.z < .35) continue;
    vec3 ctr = cell + .2 + .6 * r;
    float rad = .14 + .32 * h31(cell * 1.7 + seed);
    vec3 dv = q - ctr; float d = length(dv) / rad;
    if (d > 1.6) continue;
    vec3 dir = dv / max(length(dv), 1e-4);
    // bowl inside, a raised rim just outside, fading to nothing
    float slope = d < 1.0 ? 2.0 * d : -2.6 * (d - 1.0) * exp(-pow((d - 1.0) * 3.2, 2.0)) * 3.0;
    g += dir * slope * depth;
    floorAmt = max(floorAmt, 1.0 - smoothstep(.55, .95, d));
    if (d < 1.0) {
      vec3 v = dv / rad; v -= dot(v, p) * p;
      float d2 = dot(v, v), vs = dot(v, s3);
      float t = -vs + sqrt(max(vs * vs - d2 + 1.0, 0.0));          // how far to the rim, towards the sun
      float block = (.17 * (1.0 - d2) + .03) / max(t, .03);          // how steeply the rim rises from here
      shade = min(shade, 1.0 - smoothstep(-.06, .06, block - tanE));
    }
  }
  return vec4(g, floorAmt);
}

void main() {
  vec2 fc = gl_FragCoord.xy;
  vec2 uv = (fc - uMoon.xy) / uMoon.z;
  float r2 = dot(uv, uv);
  vec3 col = vec3(0.0);

  // stars, sparse and fine, a few gently twinkling
  vec2 sc = floor((fc + uStar * uPx) / (2.0 * uPx));
  float sh = h21(sc);
  if (sh > .9991) { float tw = .6 + .4 * sin(uT * (1.0 + 3.0 * h21(sc + 7.0)) + sh * 40.0); col += vec3(.75, .8, 1.0) * (sh - .9991) / .0009 * .5 * tw; }
  // a faint glow of light around the lit edge
  float rr = sqrt(r2);
  vec3 sunV = normalize(uSun);

  if (r2 < 1.0) {
    vec3 n = vec3(uv, sqrt(1.0 - r2));
    // turn the surface (not the light) so the craters roll by
    float cr = cos(uRot), sr = sin(uRot), ct = cos(uTilt), st = sin(uTilt);
    mat3 M = mat3(1.0, 0.0, 0.0, 0.0, ct, st, 0.0, -st, ct) * mat3(cr, 0.0, -sr, 0.0, 1.0, 0.0, sr, 0.0, cr);
    vec3 p = M * n;

    // seas and highlands
    float m = fbm(p * 1.35 + 3.1);
    float sea = smoothstep(.47, .63, m + .08 * fbm(p * 5.0));
    float alb = mix(.56, .24, sea);
    alb *= .86 + .28 * fbm(p * 7.0);
    alb *= .92 + .16 * vnoise(p * 40.0);
    alb *= .94 + .12 * vnoise(p * 150.0);

    // the sun as seen from this spot on the ground
    vec3 sunS = M * sunV;
    float muS = dot(sunS, p);
    vec3 s3 = normalize(sunS - muS * p + 1e-5);
    float tanE = muS / sqrt(max(1.0 - muS * muS, 1e-4));
    float shade = 1.0;
    // craters: big, medium and small
    vec4 c1 = craters(p, 3.2, .16, 1.0, s3, tanE, shade);
    vec4 c2 = craters(p, 8.0, .10, 7.0, s3, tanE, shade);
    vec4 c3 = craters(p, 19.0, .06, 13.0, s3, tanE, shade);
    // the finest layer only where the moon is big on screen
    float noShade = 1.0;
    vec4 c4 = uMoon.z > 500.0 ? craters(p, 46.0, .035, 21.0, s3, tanE, noShade) : vec4(0.0);
    vec3 gs = c1.xyz + c2.xyz + (c3.xyz + c4.xyz) * (1.0 - sea * .6);
    alb *= 1.0 - .12 * c1.w - .08 * c2.w;
    // the slope in the surface's frame, turned back to the view's
    vec3 gv = gs * M;
    vec3 nn = normalize(n - (gv - dot(gv, n) * n) * .55);

    // the moon's dusty light: soft at the day/night line, flat toward full
    float mu = dot(nn, sunV), mu0 = dot(n, sunV);
    float lit = max(mu, 0.0); lit = lit / (lit + max(n.z, .05) * .35 + .08) * 1.25;
    lit *= smoothstep(-.04, .16, mu0);
    vec3 day = vec3(1.0, .975, .94) * alb * lit * 1.05 * mix(.1, 1.0, shade);
    // earthshine: the night side is never quite black
    float night = 1.0 - smoothstep(-.12, .12, mu0);
    vec3 dark = vec3(.10, .13, .19) * alb * .07 * (.5 + .5 * n.z);
    col = day + dark * night;

    // Moonbase: warm windows and glowing domes, only in the dark
    vec3 B = normalize(vec3(.05, .28, 1.0));
    float bd = acos(clamp(dot(p, B), -1.0, 1.0));
    if (bd < .14 && uLights > 0.0) {
      // windows: little round points; finer when the moon is big on screen, so they never turn into squares
      float wf = uMoon.z > 700.0 ? 900.0 : 260.0;
      vec3 wq = p * wf, cg = floor(wq);
      float pt = uMoon.z > 700.0 ? 1.0 - smoothstep(.12, .42, length(fract(wq) - .5)) : 1.0;
      float on = pt * step(.9, h31(cg)) * (1.0 - smoothstep(.02, .13, bd)) * smoothstep(.35, .6, vnoise(p * 90.0));
      float tw = .8 + .2 * sin(uT * 2.0 + h31(cg + 3.0) * 30.0);
      vec3 lc = mix(vec3(1.0, .72, .42), vec3(.75, .88, 1.0), step(.93, h31(cg + 9.0)));
      float lgt = on * tw;
      // a few domes, softly glowing
      for (int i = 0; i < 5; i++) {
        vec3 o = normalize(B + (h33(vec3(float(i), 4.0, 9.0)) - .5) * .09);
        float dd = acos(clamp(dot(p, o), -1.0, 1.0));
        lgt += exp(-dd * dd * 40000.0) * 1.6 + exp(-dd * dd * 3000.0) * .12;
      }
      float halo = exp(-bd * bd * 300.0) * .025;
      col += (lc * lgt + vec3(.45, .65, 1.0) * halo) * uLights * (.15 + .85 * night);
    }
    // a hair of darkening right at the edge, the way a real sphere reads
    col *= .9 + .1 * smoothstep(0.0, .25, n.z);
    // antialiased edge
    float edge = 1.0 - smoothstep(1.0 - 1.5 * uPx / uMoon.z, 1.0, rr);
    col = mix(vec3(0.0), col, edge);
  }
  // a whisper of glow beyond the lit edge
  if (rr > .98) {
    vec3 ne = vec3(uv / max(rr, 1e-4), 0.0);
    float side = max(dot(ne, sunV), 0.0);
    col += vec3(.55, .62, .78) * exp(-(rr - 1.0) * 26.0) * .07 * side * step(1.0, rr);
  }
  // gentle tone curve, then to screen
  col = col / (1.0 + col * .35);
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  // a little grain so the gradients never band
  col += (h21(fc + fract(uT) * 100.0) - .5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

  function createMoon(canvas, opts = {}) {
    const gl = canvas.getContext("webgl", { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: "high-performance" });
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(s)); return null; } return s; };
    const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return null;
    const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(prog)); return null; }
    gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = {}; for (const n of ["uRes", "uMoon", "uSun", "uRot", "uLights", "uT", "uPx", "uTilt", "uStar"]) U[n] = gl.getUniformLocation(prog, n);
    const scale = opts.scale || 1;
    let k = 1;
    function fit() {
      k = Math.min(2, window.devicePixelRatio || 1) * scale;
      const w = Math.max(1, Math.round(canvas.clientWidth * k)), h = Math.max(1, Math.round(canvas.clientHeight * k));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
    }
    return {
      draw({ x, y, r, sun = [1, .2, .3], rot = 0, tilt = 0, lights = 1, t = 0, stars = [0, 0] }) {
        fit();
        gl.uniform2f(U.uRes, canvas.width, canvas.height);
        gl.uniform3f(U.uMoon, x * k, canvas.height - y * k, r * k);       // GL counts from the bottom
        gl.uniform3f(U.uSun, sun[0], sun[1], sun[2]);
        gl.uniform1f(U.uRot, rot); gl.uniform1f(U.uTilt, tilt); gl.uniform2f(U.uStar, stars[0], -stars[1]); gl.uniform1f(U.uLights, lights); gl.uniform1f(U.uT, t); gl.uniform1f(U.uPx, k);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      // where the base is on screen for a pose (CSS pixels), and whether it faces you (z > 0)
      project({ x, y, r, rot = 0, tilt = 0 }) {
        const L = Math.hypot(.05, .28, 1), bx = .05 / L, by = .28 / L, bz = 1 / L;
        const ct = Math.cos(tilt), st = Math.sin(tilt), cr = Math.cos(rot), sr = Math.sin(rot);
        const y1 = ct * by + st * bz, z1 = -st * by + ct * bz;               // undo the tilt, then the turn
        const nx = cr * bx - sr * z1, nz = sr * bx + cr * z1;
        return { x: x + nx * r, y: y - y1 * r, z: nz };
      },
    };
  }
  window.createMoon = createMoon;
})();
