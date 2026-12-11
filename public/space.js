/*
 * Moonbase space: the 3D solar system behind the welcome page (index.html / welcome.html), drawn by one WebGL shader.
 * Every pixel casts a ray from the camera into a small system: the moon with Moonbase on it (lit domes and windows), the
 * blue Earth in the sky with oceans, land and clouds, a ringed
 * gas giant, an ice moon, a green planet inside a glowing shield of hexagons, and Jarvis as a white planet with eyes that
 * blink and look at you, with stars, a nebula and the sun behind them. No library: ray-sphere and ray-plane hits plus a
 * little noise. The page moves the camera (createSpace(...).draw({ cam, look, t, ... })).
 * Cheap on purpose: drawn below the screen's resolution (it's soft anyway) and only when the page asks for a frame.
 */
(function (g) {
  "use strict";
  const VERT = "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }";
  const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uT, uBlink, uFov;
uniform vec3 uCam, uFwd, uRight, uUp;
uniform vec2 uLook;

const vec3 SUN = vec3(-0.5735, 0.3650, 0.7342);
const vec4 P0 = vec4(0.0, -64.0, -10.0, 60.0);     // home: the moon, with Moonbase on it
const vec4 P5 = vec4(60.0, 70.0, -240.0, 11.0);    // Earth, in the sky
const vec4 P1 = vec4(34.0, 4.0, -130.0, 14.0);     // ringed giant
const vec4 P2 = vec4(-30.0, -2.0, -235.0, 7.0);    // ice moon
const vec4 P3 = vec4(26.0, 3.0, -335.0, 9.0);      // shield planet
const vec4 P4 = vec4(0.0, 0.0, -440.0, 8.0);       // Jarvis
const vec3 RING_N = vec3(0.1449, 0.9658, 0.2153);

float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
float fbm3(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 3; i++) { s += a * noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
float sph(vec3 ro, vec3 rd, vec4 s) {
  vec3 oc = ro - s.xyz; float b = dot(oc, rd), c = dot(oc, oc) - s.w * s.w, h = b * b - c;
  if (h < 0.0) return -1.0;
  h = sqrt(h); float t = -b - h; return t > 0.0 ? t : -1.0;
}
vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }

// the glow around a planet's rim (a thin atmosphere), seen from outside
vec3 halo(vec3 ro, vec3 rd, vec4 s, vec3 col, float width, float tMax) {
  float b = dot(s.xyz - ro, rd);
  if (b < 0.0 || b > tMax) return vec3(0.0);
  float d = length(ro + rd * b - s.xyz);
  if (d < s.w) return vec3(0.0);
  return col * exp(-(d - s.w) / (s.w * width));
}

vec3 background(vec3 rd) {
  vec3 col = vec3(0.004, 0.005, 0.012);
  float n = fbm3(rd * 2.2 + vec3(3.0, 1.0, 0.0));
  float n2 = fbm3(rd * 4.5 - vec3(0.0, 2.0, 5.0));
  col += vec3(0.22, 0.08, 0.32) * pow(n, 3.0) * 0.55 + vec3(0.05, 0.12, 0.3) * pow(n2, 3.0) * 0.5;
  for (int l = 0; l < 2; l++) {
    float sc = l == 0 ? 160.0 : 380.0;
    vec3 q = rd * sc, id = floor(q), f = fract(q) - 0.5;
    float h = h31(id + float(l) * 17.0);
    if (h > 0.93) {
      vec3 o = vec3(h31(id + 1.3), h31(id + 2.7), h31(id + 4.1)) - 0.5;
      float d = length(f - o * 0.6);
      float tw = 0.7 + 0.3 * sin(uT * (1.0 + h * 3.0) + h * 40.0);
      vec3 sc2 = mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.85, 0.7), h31(id + 9.0));
      col += sc2 * smoothstep(0.09, 0.0, d) * tw * (l == 0 ? 1.4 : 0.8);
    }
  }
  float s = max(dot(rd, SUN), 0.0);
  col += vec3(1.0, 0.85, 0.6) * (pow(s, 2200.0) * 30.0 + pow(s, 60.0) * 0.5 + pow(s, 8.0) * 0.06);
  return col;
}

float hexEdge(vec2 p) {
  p *= vec2(1.0, 1.1547);
  vec2 a = mod(p, vec2(1.0, 1.732)) - vec2(0.5, 0.866);
  vec2 b = mod(p - vec2(0.5, 0.866), vec2(1.0, 1.732)) - vec2(0.5, 0.866);
  vec2 h = dot(a, a) < dot(b, b) ? a : b;
  h = abs(h);
  return 0.5 - max(dot(h, vec2(0.5, 0.866)), h.x);
}

vec3 shade(int id, vec3 pos, vec3 rd, vec4 s) {
  vec3 n = normalize(pos - s.xyz);
  float dif = max(dot(n, SUN), 0.0), fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
  float amb = 0.035;
  vec3 col;
  if (id == 0) {
    // the moon: grey dust, dark seas, craters with a lit rim, and Moonbase: lit domes and windows around one spot
    float c = fbm(n * 4.0);
    col = mix(vec3(0.3, 0.3, 0.32), vec3(0.62, 0.62, 0.64), smoothstep(0.3, 0.72, c));
    col = mix(col, col * 0.55, smoothstep(0.55, 0.66, fbm(n * 1.6 + 3.0)));
    float cr = fbm(n * 10.0 + 7.0);
    col *= 1.0 - 0.38 * smoothstep(0.6, 0.66, cr) + 0.22 * smoothstep(0.55, 0.59, cr) * (1.0 - smoothstep(0.59, 0.61, cr));
    col *= 0.9 + 0.2 * noise(n * 90.0);
    col = col * (dif * 1.05 + amb);
    vec3 B = normalize(vec3(-0.10, 0.985, 0.14));
    float d = length(n - B);
    if (d < 0.1) {
      float k = 1.0 - d / 0.1;
      float win = step(0.9, h31(floor(n * 900.0))) * k;                    // windows
      col += vec3(1.0, 0.78, 0.45) * win * 1.4;
      for (int i = 0; i < 5; i++) {                                         // the domes
        float fi = float(i);
        vec3 o = normalize(B + vec3(sin(fi * 2.4) * 0.035, 0.0, cos(fi * 2.4) * 0.035) * (0.4 + fi * 0.25));
        float dd = length(n - o);
        col += vec3(0.75, 0.88, 1.0) * smoothstep(0.012, 0.004, dd) * 1.2 + vec3(0.45, 0.65, 1.0) * exp(-dd * dd / 0.0004) * 0.5;
      }
      col += vec3(0.35, 0.55, 1.0) * k * k * 0.12;                           // light spilling on the dust
    }
  } else if (id == 5) {
    vec3 p = rotY(n, uT * 0.01);
    float land = fbm(p * 3.2);
    vec3 ocean = mix(vec3(0.01, 0.06, 0.2), vec3(0.02, 0.18, 0.42), smoothstep(0.3, 0.52, land));
    vec3 ground = mix(vec3(0.12, 0.32, 0.1), vec3(0.45, 0.36, 0.2), smoothstep(0.58, 0.75, land));
    float isLand = smoothstep(0.52, 0.54, land);
    col = mix(ocean, ground, isLand);
    float cl = smoothstep(0.55, 0.75, fbm(rotY(n, uT * 0.016) * 5.0 + vec3(0.0, uT * 0.004, 0.0)));
    col = mix(col, vec3(0.95), cl * 0.85);
    vec3 h = normalize(SUN - rd);
    float spec = pow(max(dot(n, h), 0.0), 60.0) * (1.0 - isLand) * (1.0 - cl);
    float night = smoothstep(0.1, -0.15, dot(n, SUN)) * isLand * (1.0 - cl) * step(0.78, noise(p * 60.0));
    col = col * (dif + amb) + spec * 0.6 + vec3(1.0, 0.75, 0.4) * night * 0.6;
    col += vec3(0.3, 0.6, 1.0) * fres * (0.3 + dif) * 1.2;
  } else if (id == 1) {
    vec3 p = rotY(n, uT * 0.03);
    float band = sin(p.y * 16.0 + fbm(p * 3.0 + vec3(uT * 0.01)) * 5.0);
    col = mix(vec3(0.42, 0.22, 0.55), vec3(0.95, 0.62, 0.4), band * 0.5 + 0.5);
    col = mix(col, vec3(0.98, 0.9, 0.78), smoothstep(0.7, 1.0, sin(p.y * 37.0 + band)) * 0.4);
    // the ring's shadow on the planet
    float tr = dot(s.xyz - pos, RING_N) / dot(SUN, RING_N);
    if (tr > 0.0) { float rr = length(pos + SUN * tr - s.xyz) / s.w; if (rr > 1.35 && rr < 2.1) dif *= 0.35; }
    col = col * (dif + amb) + vec3(0.8, 0.5, 1.0) * fres * dif * 0.6;
  } else if (id == 2) {
    float c = fbm(n * 6.0);
    col = mix(vec3(0.55, 0.7, 0.8), vec3(0.88, 0.95, 1.0), smoothstep(0.35, 0.65, c));
    col *= 1.0 - 0.35 * smoothstep(0.62, 0.66, fbm(n * 11.0 + 4.0));
    col = col * (dif + amb) + vec3(0.5, 0.8, 1.0) * fres * 0.25;
  } else if (id == 3) {
    float c = fbm(rotY(n, uT * 0.02) * 4.0);
    col = mix(vec3(0.03, 0.2, 0.18), vec3(0.15, 0.5, 0.32), smoothstep(0.4, 0.6, c));
    col = col * (dif + amb) + vec3(0.2, 1.0, 0.6) * fres * 0.3;
  } else {
    // Jarvis: a glossy white planet with two eyes that look toward the pointer and blink
    vec3 h = normalize(SUN - rd);
    col = vec3(0.86, 0.88, 0.92) * (dif * 0.9 + 0.12) + pow(max(dot(n, h), 0.0), 40.0) * 0.6;
    col += vec3(0.6, 0.75, 1.0) * fres * 0.5;
    vec2 e = vec2(n.x, n.y) - uLook * vec2(0.16, 0.1);
    float open = max(uBlink, 0.06);
    vec2 sz = vec2(0.115, 0.17 * open);
    vec2 q1 = abs(e - vec2(-0.2, 0.04)) - sz + 0.06, q2 = abs(e - vec2(0.2, 0.04)) - sz + 0.06;
    float d1 = length(max(q1, 0.0)) - 0.06, d2 = length(max(q2, 0.0)) - 0.06;
    float eye = smoothstep(0.012, 0.0, min(d1, d2)) * step(0.0, n.z);
    col = mix(col, vec3(0.02, 0.02, 0.03), eye);
  }
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 rd = normalize(uFwd * uFov + uRight * uv.x + uUp * uv.y);
  vec3 ro = uCam;
  float t = 1e9; int id = -1; vec4 S = P0;
  float k;
  k = sph(ro, rd, P0); if (k > 0.0 && k < t) { t = k; id = 0; S = P0; }
  k = sph(ro, rd, P1); if (k > 0.0 && k < t) { t = k; id = 1; S = P1; }
  k = sph(ro, rd, P2); if (k > 0.0 && k < t) { t = k; id = 2; S = P2; }
  k = sph(ro, rd, P3); if (k > 0.0 && k < t) { t = k; id = 3; S = P3; }
  k = sph(ro, rd, P4); if (k > 0.0 && k < t) { t = k; id = 4; S = P4; }
  k = sph(ro, rd, P5); if (k > 0.0 && k < t) { t = k; id = 5; S = P5; }
  vec3 col = id < 0 ? background(rd) : shade(id, ro + rd * t, rd, S);
  // atmospheres
  col += halo(ro, rd, P0, vec3(0.6, 0.7, 0.9), 0.012, t) * 0.25;
  col += halo(ro, rd, P5, vec3(0.25, 0.55, 1.0), 0.06, t) * 0.9;
  col += halo(ro, rd, P1, vec3(0.7, 0.45, 1.0), 0.06, t) * 0.5;
  col += halo(ro, rd, P3, vec3(0.2, 1.0, 0.6), 0.05, t) * 0.4;
  col += halo(ro, rd, P4, vec3(0.6, 0.75, 1.0), 0.08, t) * 0.5;
  // the giant's ring
  float dn = dot(rd, RING_N);
  if (abs(dn) > 1e-4) {
    float tr = dot(P1.xyz - ro, RING_N) / dn;
    if (tr > 0.0 && tr < t) {
      vec3 q = ro + rd * tr - P1.xyz; float r = length(q) / P1.w;
      if (r > 1.35 && r < 2.1) {
        float bands = noise(vec3(r * 14.0, 0.0, 0.0)) * 0.7 + noise(vec3(r * 47.0, 1.0, 0.0)) * 0.3;
        float a = smoothstep(1.35, 1.45, r) * smoothstep(2.1, 1.98, r) * (0.25 + 0.75 * bands) * (r > 1.82 && r < 1.88 ? 0.15 : 1.0);
        vec3 rc = mix(vec3(0.85, 0.7, 0.55), vec3(0.6, 0.45, 0.75), bands);
        float lit = sph(ro + rd * tr, SUN, P1) > 0.0 ? 0.15 : 1.0;      // in the planet's shadow
        col = mix(col, rc * (0.25 + 0.9 * lit), a * 0.85);
      }
    }
  }
  // the shield: a shell of glowing hexagons around the green planet, with a wave of light running over it
  vec4 SH = vec4(P3.xyz, P3.w * 1.32);
  float ts = sph(ro, rd, SH);
  if (ts > 0.0 && ts < t) {
    vec3 n = normalize(ro + rd * ts - SH.xyz);
    vec2 sp = vec2(atan(n.z, n.x) * 3.0, asin(clamp(n.y, -1.0, 1.0)) * 3.6);
    float edge = smoothstep(0.08, 0.0, hexEdge(sp));
    float fr = pow(1.0 - abs(dot(n, rd)), 2.0);
    float wave = 0.5 + 0.5 * sin(n.y * 6.0 - uT * 1.6);
    col += vec3(0.25, 1.0, 0.65) * (edge * (0.35 + 0.65 * wave) * (0.25 + fr) + fr * 0.25);
  }
  col = 1.0 - exp(-col * 1.25);
  col = pow(col, vec3(0.92));
  gl_FragColor = vec4(col, 1.0);
}`;

  function createSpace(canvas, opts = {}) {
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(s)); return null; } return s; };
    const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return null;
    const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = {}; for (const n of ["uRes", "uT", "uBlink", "uFov", "uCam", "uFwd", "uRight", "uUp", "uLook"]) U[n] = gl.getUniformLocation(prog, n);
    const scale = opts.scale || .6;
    let lost = false;
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; });
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    return {
      draw({ cam, look, t = 0, eyes = [0, 0], blink = 1, roll = 0, fov = 1.6 }) {
        if (lost) return;
        const w = Math.max(2, Math.round(canvas.clientWidth * scale)), h = Math.max(2, Math.round(canvas.clientHeight * scale));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        gl.viewport(0, 0, w, h);
        const f = norm(sub(look, cam));
        const up0 = [Math.sin(roll), Math.cos(roll), 0];
        const r = norm(cross(f, up0)), u = cross(r, f);
        gl.uniform2f(U.uRes, w, h); gl.uniform1f(U.uT, t); gl.uniform1f(U.uBlink, blink); gl.uniform1f(U.uFov, fov);
        gl.uniform3fv(U.uCam, cam); gl.uniform3fv(U.uFwd, f); gl.uniform3fv(U.uRight, r); gl.uniform3fv(U.uUp, u);
        gl.uniform2f(U.uLook, eyes[0], eyes[1]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
    };
  }
  g.createSpace = createSpace;
})(window);
