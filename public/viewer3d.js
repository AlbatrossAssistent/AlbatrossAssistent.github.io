// The 3D viewer: GLB files (glTF 2.0, binary) drawn with WebGL2 and physically based materials (metallic-roughness: base colour,
// metallic, roughness, normal map, ambient occlusion), studio lights, orbit controls and views of each material channel.
// No library: a small renderer of its own.
//   view3d.open({ name, buffer?, title? })  full screen; buffer is an ArrayBuffer of the GLB, or it is fetched from the PC by name
//   view3d.mount(el, buffer, { clay, transparent })  a small viewer inside el (chat, Nodes board, the 3D progress card); returns { ready, dispose(), viewer }
//   view3d.fetch(name, onProgress)           a GLB from the PC (3D Models), in 1 MB pieces over the encrypted connection
(function () {
  "use strict";

  // ---------- reading a GLB ----------
  const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  function parseGlb(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("That isn't a GLB file");
    let off = 12, json = null, bin = null;
    while (off < dv.byteLength) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
      else if (type === 0x004e4942) bin = new Uint8Array(buf, off + 8, len);
      off += 8 + len;
    }
    if (!json) throw new Error("The GLB has no scene");
    return { json, bin };
  }
  function accessor(g, i) {
    const a = g.json.accessors[i], bv = g.json.bufferViews[a.bufferView], T = COMP[a.componentType], n = SIZE[a.type];
    const start = (bv.byteOffset || 0) + (a.byteOffset || 0), stride = bv.byteStride || 0, el = T.BYTES_PER_ELEMENT * n;
    const out = new T(a.count * n);
    if (!stride || stride === el) out.set(new T(g.bin.buffer.slice(g.bin.byteOffset + start, g.bin.byteOffset + start + a.count * el)));
    else { const src = new DataView(g.bin.buffer, g.bin.byteOffset + start); const get = { 5126: "getFloat32", 5125: "getUint32", 5123: "getUint16", 5121: "getUint8", 5122: "getInt16", 5120: "getInt8" }[a.componentType];
      for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = src[get](k * stride + c * T.BYTES_PER_ELEMENT, true); }
    if (a.normalized && T !== Float32Array) { const max = { 5121: 255, 5123: 65535, 5120: 127, 5122: 32767 }[a.componentType]; const f = new Float32Array(out.length); for (let k = 0; k < out.length; k++) f[k] = out[k] / max; return f; }
    return out;
  }
  // 4×4 matrices, column-major
  const M4 = {
    id: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    mul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; },
    trs(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) { const [x, y, z, w] = q; return new Float32Array([(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0, 2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0, 2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, t[0], t[1], t[2], 1]); },
    persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); },
    look(e, c, u) { const z = norm(sub(e, c)), x = norm(cross(u, z)), y = cross(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]); },
    normal(m) { // inverse transpose of the upper 3×3
      const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
      const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C || 1;
      return new Float32Array([A / det, B / det, C / det, -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det, (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det]);
    },
    point(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; },
  };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  // ---------- the shaders ----------
  const VS = `#version 300 es
  layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec2 aUv; layout(location=3) in vec4 aCol;
  uniform mat4 uModel, uView, uProj; uniform mat3 uNormal;
  out vec3 vPos; out vec3 vNor; out vec2 vUv; out vec4 vCol;
  void main() { vec4 w = uModel * vec4(aPos, 1.0); vPos = w.xyz; vNor = normalize(uNormal * aNor); vUv = aUv; vCol = aCol; gl_Position = uProj * uView * w; }`;
  const FS = `#version 300 es
  precision highp float;
  in vec3 vPos; in vec3 vNor; in vec2 vUv; in vec4 vCol;
  uniform vec4 uBase; uniform float uMetal, uRough, uNormScale, uOcc; uniform vec3 uEmis;
  uniform sampler2D tBase, tMR, tNor, tOcc, tEmis; uniform int hasBase, hasMR, hasNor, hasOcc, hasEmis, hasCol, uMode;
  uniform vec3 uEye; uniform vec3 uL0, uL1, uL2, uC0, uC1, uC2, uSky, uGround; uniform float uExposure, uCut;
  out vec4 o;
  const float PI = 3.14159265;
  vec3 perturb(vec3 N, vec3 p, vec2 uv, vec3 t) {           // a normal map without tangents: the frame from screen derivatives
    vec3 dp1 = dFdx(p), dp2 = dFdy(p); vec2 du1 = dFdx(uv), du2 = dFdy(uv);
    vec3 dp2p = cross(dp2, N), dp1p = cross(N, dp1);
    vec3 T = dp2p * du1.x + dp1p * du2.x, B = dp2p * du1.y + dp1p * du2.y;
    float s = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-12);
    return normalize(mat3(T * s, B * s, N) * t);
  }
  float D(float NH, float a) { float a2 = a * a; float d = NH * NH * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
  float G(float NV, float NL, float a) { float k = (a + 1.0) * (a + 1.0) / 8.0; return NV / (NV * (1.0 - k) + k) * NL / (NL * (1.0 - k) + k); }
  vec3 F(float c, vec3 f0) { return f0 + (1.0 - f0) * pow(1.0 - c, 5.0); }
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main() {
    vec4 base = uBase; if (hasBase == 1) base *= texture(tBase, vUv); if (hasCol == 1) base *= vCol;
    if (base.a < uCut) discard;
    float metal = uMetal, rough = uRough; if (hasMR == 1) { vec4 mr = texture(tMR, vUv); rough *= mr.g; metal *= mr.b; }
    rough = clamp(rough, 0.04, 1.0);
    float ao = 1.0; if (hasOcc == 1) ao = mix(1.0, texture(tOcc, vUv).r, uOcc);
    vec3 N = normalize(vNor); if (!gl_FrontFacing) N = -N;
    if (hasNor == 1) { vec3 t = texture(tNor, vUv).xyz * 2.0 - 1.0; t.xy *= uNormScale; N = perturb(N, vPos, vUv, normalize(t)); }
    if (uMode == 1) { o = vec4(pow(base.rgb, vec3(1.0 / 2.2)), 1.0); return; }
    if (uMode == 2) { o = vec4(N * 0.5 + 0.5, 1.0); return; }
    if (uMode == 3) { o = vec4(vec3(rough), 1.0); return; }
    if (uMode == 4) { o = vec4(vec3(metal), 1.0); return; }
    if (uMode == 5) { o = vec4(vec3(ao), 1.0); return; }
    vec3 V = normalize(uEye - vPos), alb = base.rgb, f0 = mix(vec3(0.04), alb, metal);
    float NV = max(dot(N, V), 1e-4), a = rough * rough;
    vec3 col = vec3(0.0);
    vec3 Ls[3] = vec3[3](uL0, uL1, uL2); vec3 Cs[3] = vec3[3](uC0, uC1, uC2);
    for (int i = 0; i < 3; i++) {
      vec3 L = normalize(Ls[i]), H = normalize(L + V); float NL = max(dot(N, L), 0.0); if (NL <= 0.0) continue;
      vec3 f = F(max(dot(H, V), 0.0), f0);
      vec3 spec = D(max(dot(N, H), 0.0), a) * G(NV, NL, a) * f / (4.0 * NV * NL + 1e-4);
      col += ((1.0 - f) * (1.0 - metal) * alb / PI + spec) * Cs[i] * NL;
    }
    // the surroundings: sky above, ground below; reflections lean on them the smoother the surface is
    vec3 amb = mix(uGround, uSky, N.y * 0.5 + 0.5);
    vec3 R = reflect(-V, N), env = mix(uGround, uSky, smoothstep(-0.3, 0.5, R.y)) * mix(1.6, 0.6, rough);
    vec3 fa = F(NV, f0) * (1.0 - rough * 0.6);
    col += ((1.0 - fa) * (1.0 - metal) * alb * amb + fa * env) * ao;
    if (hasEmis == 1) col += texture(tEmis, vUv).rgb * uEmis; else col += uEmis;
    o = vec4(pow(aces(col * uExposure), vec3(1.0 / 2.2)), 1.0);
  }`;
  // Fur: the surface drawn again many times, each time a little further out, and from every layer only the hairs are kept. A hair is
  // a dot that gets smaller towards the tip, placed by the point on the surface it grows from (so no seams between texture parts).
  // It takes the texture's colour there. Glossy spots that differ from the rest (eyes) stay bare.
  const VS3 = `#version 300 es
  layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec2 aUv; layout(location=3) in vec4 aCol;
  uniform mat4 uModel, uView, uProj; uniform mat3 uNormal; uniform float uLen, uShells, uSize;
  out vec3 vPos; out vec3 vNor; out vec3 vRoot; out vec2 vUv; out vec4 vCol; out float vH;
  void main() {
    vec4 w = uModel * vec4(aPos, 1.0); vec3 N = normalize(uNormal * aNor), q = w.xyz / uSize;
    vH = (float(gl_InstanceID) + 1.0) / uShells; vRoot = q;
    // combed: downwards along the surface, with tufts that lean their own way
    vec3 lean = vec3(sin(q.y * 23.0 + q.z * 17.0), -1.5 + 0.5 * sin(q.x * 19.0 + q.z * 13.0), sin(q.x * 21.0 - q.y * 15.0)); lean -= N * dot(lean, N);
    w.xyz += (N + lean * 0.75 * vH) * uLen * uSize * vH;
    vPos = w.xyz; vNor = normalize(N + lean * 0.18 * vH); vUv = aUv; vCol = aCol; gl_Position = uProj * uView * w;
  }`;
  const FS3 = `#version 300 es
  precision highp float;
  in vec3 vPos; in vec3 vNor; in vec3 vRoot; in vec2 vUv; in vec4 vCol; in float vH;
  uniform vec4 uBase; uniform sampler2D tBase, tMR; uniform int hasBase, hasMR, hasCol; uniform float uRough;
  uniform vec3 uEye, uL0, uL1, uL2, uC0, uC1, uC2, uSky, uGround; uniform float uExposure, uDensity;
  out vec4 o;
  vec3 hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main() {
    vec4 base = uBase; if (hasBase == 1) base *= texture(tBase, vUv); if (hasCol == 1) base *= vCol;
    float bare = 0.0;
    if (hasBase == 1) { vec3 mean = textureLod(tBase, vec2(0.5), 20.0).rgb * uBase.rgb; float rough = uRough; if (hasMR == 1) rough *= texture(tMR, vUv).g;
      float off = distance(sqrt(base.rgb), sqrt(mean)); bare = max(smoothstep(0.55, 0.85, off), smoothstep(0.18, 0.5, off) * smoothstep(0.62, 0.4, rough));
      float near = distance(sqrt(textureLod(tBase, vUv, 5.0).rgb * uBase.rgb), sqrt(mean)); bare = max(bare, smoothstep(0.10, 0.42, near) * 0.85); }   // short around them
    vec3 g = vRoot * uDensity, c = floor(g), r = hash(c);
    float tuft = 0.5 + 0.5 * sin(vRoot.x * 41.0 + 2.0 * sin(vRoot.y * 37.0)) * sin(vRoot.z * 43.0 + 2.0 * sin(vRoot.x * 29.0));
    float tall = (0.5 + 0.3 * r.z + 0.2 * tuft) * (1.0 - bare);                                   // each hair its own length
    float at = vH / max(tall, 1e-3); if (at > 1.0) discard;
    float d = length(fract(g) - 0.5 - (r - 0.5) * 0.45), w = 0.52 * (1.0 - at * 0.8), e = max(fwidth(d), 0.04);
    float a = 1.0 - smoothstep(w - e, w + e, d); if (a < 0.08) discard;
    vec3 N = normalize(vNor), V = normalize(uEye - vPos), alb = base.rgb * (0.9 + 0.2 * r.x);
    if (dot(N, V) < -0.25) discard;
    float shade = mix(0.5, 1.22, sqrt(vH)) * (0.9 + 0.14 * tuft);                                                   // darker between the roots
    vec3 col = vec3(0.0); vec3 Ls[3] = vec3[3](uL0, uL1, uL2); vec3 Cs[3] = vec3[3](uC0, uC1, uC2);
    for (int i = 0; i < 3; i++) { vec3 L = normalize(Ls[i]); float NL = dot(N, L), wrap = max((NL + 0.35) / 1.35, 0.0);
      float sheen = pow(max(1.0 - abs(dot(normalize(L + V), N)), 0.0), 3.0) * 0.05 * vH * wrap;
      col += (alb * wrap * 0.318 + sheen) * Cs[i]; }
    col += alb * mix(uGround, uSky, N.y * 0.5 + 0.5);
    col += alb * pow(1.0 - max(dot(N, V), 0.0), 3.0) * uSky * 0.6 * vH;                  // light through the tips at the outline
    o = vec4(pow(aces(col * shade * uExposure), vec3(1.0 / 2.2)), a);
  }`;
  const FUR = [0, 0.02, 0.032], FUR_NAMES = ["Fur: off", "Fur: short", "Fur: long"];
  // the soft shadow under the model, and the background
  const VS2 = `#version 300 es
  layout(location=0) in vec2 aP; uniform mat4 uView, uProj; uniform vec3 uC; uniform float uR; out vec2 vP;
  void main() { vP = aP; gl_Position = uProj * uView * vec4(uC + vec3(aP.x * uR, 0.0, aP.y * uR), 1.0); }`;
  const FS2 = `#version 300 es
  precision mediump float; in vec2 vP; uniform float uA; out vec4 o;
  void main() { float d = length(vP); o = vec4(0.0, 0.0, 0.0, uA * pow(max(0.0, 1.0 - d), 2.2)); }`;

  const LIGHTS = {
    studio: { name: "Studio", bg: ["#3a3d44", "#17181b"], L: [[0.6, 0.9, 0.7], [-0.9, 0.4, 0.2], [0.1, 0.5, -1]], C: [[3.2, 3.1, 3.0], [1.1, 1.2, 1.4], [1.6, 1.6, 1.7]], sky: [0.42, 0.44, 0.48], ground: [0.16, 0.15, 0.14], exp: 1.0 },
    daylight: { name: "Daylight", bg: ["#9fc1e6", "#e8eef5"], L: [[0.4, 1, 0.3], [-0.6, 0.3, -0.5], [0, -1, 0]], C: [[4.2, 3.9, 3.5], [0.6, 0.7, 0.9], [0.1, 0.1, 0.1]], sky: [0.55, 0.65, 0.8], ground: [0.3, 0.27, 0.22], exp: 0.95 },
    sunset: { name: "Sunset", bg: ["#f0a36b", "#3b2a4a"], L: [[-1, 0.35, 0.4], [0.8, 0.5, -0.3], [0, 1, 0]], C: [[4.4, 2.6, 1.4], [0.6, 0.6, 1.1], [0.5, 0.45, 0.55]], sky: [0.5, 0.38, 0.42], ground: [0.18, 0.12, 0.12], exp: 1.0 },
    night: { name: "Night", bg: ["#111827", "#03050a"], L: [[0.3, 0.8, 0.6], [-0.8, 0.2, -0.4], [0.2, -0.6, 0.5]], C: [[1.6, 1.8, 2.4], [1.4, 0.7, 2.2], [0.3, 0.3, 0.4]], sky: [0.12, 0.14, 0.22], ground: [0.04, 0.04, 0.06], exp: 1.15 },
  };
  const MODES = ["Full", "Base colour", "Normals", "Roughness", "Metallic", "Occlusion"];

  // ---------- one viewer on a canvas ----------
  function create(canvas, opts = {}) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: !!opts.keep });
    if (!gl) throw new Error("This device can't show 3D (no WebGL2)");
    const prog = (vs, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); gl.attachShader(p, sh); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; };
    const P = prog(VS, FS), P2 = prog(VS2, FS2);
    let P3 = null; const U = new Map(); const u = (p, n) => { let m = U.get(p); if (!m) U.set(p, m = {}); return n in m ? m[n] : (m[n] = gl.getUniformLocation(p, n)); };
    const quad = gl.createVertexArray(); gl.bindVertexArray(quad); const qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
    const st = { prims: [], center: [0, 0, 0], radius: 1, minY: 0, yaw: 0.7, pitch: 0.35, dist: 3, target: [0, 0, 0], auto: opts.auto !== false, mode: 0, fur: 0, light: "studio", tris: 0, verts: 0, texMax: 0, dirty: true, dead: false };
    const white = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, white); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));

    async function load(buf) {
      const g = parseGlb(buf), J = g.json;
      // textures: baseColor and emissive are sRGB, the rest linear
      const srgb = new Set(); for (const m of J.materials || []) { if (m.pbrMetallicRoughness?.baseColorTexture) srgb.add(m.pbrMetallicRoughness.baseColorTexture.index); if (m.emissiveTexture) srgb.add(m.emissiveTexture.index); }
      const bitmaps = await Promise.all((J.images || []).map(async (im) => { const bv = J.bufferViews[im.bufferView]; const bytes = new Uint8Array(g.bin.buffer, g.bin.byteOffset + (bv.byteOffset || 0), bv.byteLength); return createImageBitmap(new Blob([bytes], { type: im.mimeType || "image/png" }), { imageOrientation: "none", premultiplyAlpha: "none", colorSpaceConversion: "none" }); }));
      const texCache = new Map();
      const tex = (ti) => {
        if (ti == null) return null; const key = ti + (srgb.has(ti) ? "s" : "l"); if (texCache.has(key)) return texCache.get(key);
        const t = J.textures[ti], bmp = bitmaps[t.source]; if (!bmp) return null;
        const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx);
        gl.texImage2D(gl.TEXTURE_2D, 0, srgb.has(ti) ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
        gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        const an = gl.getExtension("EXT_texture_filter_anisotropic"); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        st.texMax = Math.max(st.texMax, bmp.width); texCache.set(key, tx); return tx;
      };
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      const walk = (ni, parent) => {
        const n = J.nodes[ni]; const m = M4.mul(parent, n.matrix ? new Float32Array(n.matrix) : M4.trs(n.translation, n.rotation, n.scale));
        if (n.mesh != null) for (const pr of J.meshes[n.mesh].primitives) {
          if (pr.mode != null && pr.mode !== 4) continue;
          const A = pr.attributes, pos = accessor(g, A.POSITION), cnt = pos.length / 3;
          let nor = A.NORMAL != null ? accessor(g, A.NORMAL) : null, uv = A.TEXCOORD_0 != null ? accessor(g, A.TEXCOORD_0) : null, col = A.COLOR_0 != null ? accessor(g, A.COLOR_0) : null;
          let idx = pr.indices != null ? accessor(g, pr.indices) : null;
          if (!nor) nor = flatNormals(pos, idx);
          if (col && col.length === cnt * 3) { const c4 = new Float32Array(cnt * 4); for (let k = 0; k < cnt; k++) { c4[k * 4] = col[k * 3]; c4[k * 4 + 1] = col[k * 3 + 1]; c4[k * 4 + 2] = col[k * 3 + 2]; c4[k * 4 + 3] = 1; } col = c4; }
          if (col && !(col instanceof Float32Array)) col = Float32Array.from(col);
          for (let k = 0; k < cnt; k++) { const p = M4.point(m, [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]); for (let c = 0; c < 3; c++) { if (p[c] < min[c]) min[c] = p[c]; if (p[c] > max[c]) max[c] = p[c]; } }
          const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
          const attr = (loc, data, size) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data instanceof Float32Array ? data : Float32Array.from(data), gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); };
          attr(0, pos, 3); attr(1, nor, 3);
          if (uv) attr(2, uv, 2); else gl.vertexAttrib2f(2, 0, 0);
          if (col) attr(3, col, 4); else gl.vertexAttrib4f(3, 1, 1, 1, 1);
          let count = cnt, type = null;
          if (idx) { const b = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); if (idx instanceof Uint8Array) idx = Uint16Array.from(idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); count = idx.length; type = idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT; }
          gl.bindVertexArray(null);
          // no material (the clay preview while a 3D model is made): a soft grey clay, not glTF's default bare metal
          const noMat = pr.material == null || !(J.materials || [])[pr.material];
          const mat = (J.materials || [])[pr.material] || {}, pbr = mat.pbrMetallicRoughness || {};
          st.prims.push({ vao, count, type, model: m, nmat: M4.normal(m), hasCol: !!col,
            base: pbr.baseColorFactor || (noMat || opts.clay ? [0.78, 0.76, 0.73, 1] : [1, 1, 1, 1]), metal: pbr.metallicFactor ?? (noMat || opts.clay ? 0 : 1), rough: pbr.roughnessFactor ?? (noMat || opts.clay ? 0.62 : 1),
            tBase: tex(pbr.baseColorTexture?.index), tMR: tex(pbr.metallicRoughnessTexture?.index), tNor: tex(mat.normalTexture?.index), tOcc: tex(mat.occlusionTexture?.index), tEmis: tex(mat.emissiveTexture?.index),
            normScale: mat.normalTexture?.scale ?? 1, occ: mat.occlusionTexture?.strength ?? 1, emis: mat.emissiveFactor || [0, 0, 0],
            cut: mat.alphaMode === "MASK" ? mat.alphaCutoff ?? 0.5 : 0, blend: mat.alphaMode === "BLEND", double: !!mat.doubleSided });
          st.tris += (idx ? idx.length : cnt) / 3; st.verts += cnt;
        }
        for (const c of n.children || []) walk(c, m);
      };
      const scene = J.scenes ? J.scenes[J.scene || 0] : { nodes: J.nodes.map((_, i) => i) };
      for (const ni of scene.nodes) walk(ni, M4.id());
      if (!st.prims.length) throw new Error("The model has nothing to draw");
      st.center = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
      st.radius = Math.max(1e-3, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2); st.minY = min[1];
      reset(); return info();
    }
    function flatNormals(pos, idx) {
      const n = new Float32Array(pos.length), tri = idx || Array.from({ length: pos.length / 3 }, (_, i) => i);
      for (let k = 0; k < tri.length; k += 3) { const [a, b, c] = [tri[k], tri[k + 1], tri[k + 2]]; const p = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]; const f = cross(sub(p(b), p(a)), sub(p(c), p(a))); for (const i of [a, b, c]) { n[i * 3] += f[0]; n[i * 3 + 1] += f[1]; n[i * 3 + 2] += f[2]; } }
      for (let k = 0; k < n.length; k += 3) { const v = norm([n[k], n[k + 1], n[k + 2]]); n[k] = v[0]; n[k + 1] = v[1]; n[k + 2] = v[2]; }
      return n;
    }
    const info = () => ({ triangles: Math.round(st.tris), vertices: st.verts, texture: st.texMax, parts: st.prims.length, pbr: st.prims.some((p) => p.tMR || p.tNor) });
    function reset() { st.target = st.center.slice(); st.dist = st.radius * 3.25; st.yaw = 0.7; st.pitch = 0.3; st.dirty = true; }

    function draw() {
      if (st.dead) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!st.prims.length) return;
      const eye = [st.target[0] + st.dist * Math.cos(st.pitch) * Math.sin(st.yaw), st.target[1] + st.dist * Math.sin(st.pitch), st.target[2] + st.dist * Math.cos(st.pitch) * Math.cos(st.yaw)];
      const view = M4.look(eye, st.target, [0, 1, 0]), proj = M4.persp(0.7, w / h, st.radius * 0.02, st.radius * 50);
      const Lt = LIGHTS[st.light];
      // the shadow
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(P2); gl.uniformMatrix4fv(u(P2, "uView"), false, view); gl.uniformMatrix4fv(u(P2, "uProj"), false, proj);
      gl.uniform3fv(u(P2, "uC"), [st.center[0], st.minY, st.center[2]]); gl.uniform1f(u(P2, "uR"), st.radius * 1.1); gl.uniform1f(u(P2, "uA"), st.light === "night" ? 0.6 : 0.42);
      gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // the model
      gl.enable(gl.DEPTH_TEST); gl.useProgram(P);
      gl.uniformMatrix4fv(u(P, "uView"), false, view); gl.uniformMatrix4fv(u(P, "uProj"), false, proj); gl.uniform3fv(u(P, "uEye"), eye);
      // the lights turn with the camera a little, so the model is always lit from the front
      const rot = (v) => { const c = Math.cos(st.yaw * 0.85), s = Math.sin(st.yaw * 0.85); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; };
      ["uL0", "uL1", "uL2"].forEach((n, i) => gl.uniform3fv(u(P, n), rot(Lt.L[i]))); ["uC0", "uC1", "uC2"].forEach((n, i) => gl.uniform3fv(u(P, n), Lt.C[i]));
      gl.uniform3fv(u(P, "uSky"), Lt.sky); gl.uniform3fv(u(P, "uGround"), Lt.ground); gl.uniform1f(u(P, "uExposure"), Lt.exp * (st.fur && !st.mode ? 0.72 : 1)); gl.uniform1i(u(P, "uMode"), st.mode);
      const ordered = [...st.prims.filter((p) => !p.blend), ...st.prims.filter((p) => p.blend)];
      for (const p of ordered) {
        if (p.double) gl.disable(gl.CULL_FACE); else { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); }
        if (p.blend) gl.enable(gl.BLEND); else gl.disable(gl.BLEND);
        gl.uniformMatrix4fv(u(P, "uModel"), false, p.model); gl.uniformMatrix3fv(u(P, "uNormal"), false, p.nmat);
        gl.uniform4fv(u(P, "uBase"), p.base); gl.uniform1f(u(P, "uMetal"), p.metal); gl.uniform1f(u(P, "uRough"), p.rough); gl.uniform1f(u(P, "uNormScale"), p.normScale); gl.uniform1f(u(P, "uOcc"), p.occ); gl.uniform3fv(u(P, "uEmis"), p.emis); gl.uniform1f(u(P, "uCut"), p.cut);
        gl.uniform1i(u(P, "hasCol"), p.hasCol ? 1 : 0);
        [["tBase", "hasBase"], ["tMR", "hasMR"], ["tNor", "hasNor"], ["tOcc", "hasOcc"], ["tEmis", "hasEmis"]].forEach(([t, has], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, p[t] || white); gl.uniform1i(u(P, t), i); gl.uniform1i(u(P, has), p[t] ? 1 : 0); });
        gl.bindVertexArray(p.vao);
        if (p.type) gl.drawElements(gl.TRIANGLES, p.count, p.type, 0); else gl.drawArrays(gl.TRIANGLES, 0, p.count);
      }
      if (st.fur > 0 && !st.mode) {
        P3 = P3 || prog(VS3, FS3); gl.useProgram(P3); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
        gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ZERO, gl.ONE, gl.ONE);      // the hairs' alpha only adds up: no page showing through the fur gl.disable(gl.CULL_FACE);
        // fewer layers on phones and for very fine models
        const shells = Math.max(10, Math.min(matchMedia("(pointer: coarse)").matches ? 14 : 40, Math.floor(11e6 / st.tris)));
        gl.uniformMatrix4fv(u(P3, "uView"), false, view); gl.uniformMatrix4fv(u(P3, "uProj"), false, proj); gl.uniform3fv(u(P3, "uEye"), eye);
        ["uL0", "uL1", "uL2"].forEach((n, i) => gl.uniform3fv(u(P3, n), rot(Lt.L[i]))); ["uC0", "uC1", "uC2"].forEach((n, i) => gl.uniform3fv(u(P3, n), Lt.C[i]));
        gl.uniform3fv(u(P3, "uSky"), Lt.sky); gl.uniform3fv(u(P3, "uGround"), Lt.ground); gl.uniform1f(u(P3, "uExposure"), Lt.exp);
        gl.uniform1f(u(P3, "uLen"), st.fur); gl.uniform1f(u(P3, "uShells"), shells); gl.uniform1f(u(P3, "uSize"), st.radius); gl.uniform1f(u(P3, "uDensity"), 340);
        for (const p of ordered) {
          if (p.blend) continue;
          gl.uniformMatrix4fv(u(P3, "uModel"), false, p.model); gl.uniformMatrix3fv(u(P3, "uNormal"), false, p.nmat);
          gl.uniform4fv(u(P3, "uBase"), p.base); gl.uniform1f(u(P3, "uRough"), p.rough); gl.uniform1i(u(P3, "hasCol"), p.hasCol ? 1 : 0);
          [["tBase", "hasBase"], ["tMR", "hasMR"]].forEach(([t, has], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, p[t] || white); gl.uniform1i(u(P3, t), i); gl.uniform1i(u(P3, has), p[t] ? 1 : 0); });
          gl.bindVertexArray(p.vao);
          if (p.type) gl.drawElementsInstanced(gl.TRIANGLES, p.count, p.type, 0, shells); else gl.drawArraysInstanced(gl.TRIANGLES, 0, p.count, shells);
        }
        gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.disable(gl.BLEND);
      }
      gl.bindVertexArray(null);
    }
    // orbit: drag to turn, right-drag or Shift+drag to move, wheel or pinch to zoom, double-click to reset
    const ptrs = new Map(); let pinch = 0, lastT = performance.now(), idleAt = 0;
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }); idleAt = performance.now(); });
    canvas.addEventListener("pointermove", (e) => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; idleAt = performance.now();
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) st.dist = Math.min(st.radius * 20, Math.max(st.radius * 0.4, st.dist * pinch / d)); pinch = d; }
      else if (p.pan) { const s = st.dist * 0.0018, c = Math.cos(st.yaw), sn = Math.sin(st.yaw); st.target[0] -= (dx * c) * s; st.target[2] -= (-dx * sn) * s; st.target[1] += dy * s; }
      else { st.yaw -= dx * 0.008; st.pitch = Math.max(-1.45, Math.min(1.45, st.pitch + dy * 0.008)); }
      st.dirty = true;
    });
    const up = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = 0; };
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", (e) => { e.preventDefault(); st.dist = Math.min(st.radius * 20, Math.max(st.radius * 0.4, st.dist * Math.exp(e.deltaY * 0.0012))); st.dirty = true; idleAt = performance.now(); }, { passive: false });
    canvas.addEventListener("dblclick", () => { reset(); });
    const loop = (t) => {
      if (st.dead) return;
      const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
      if (st.auto && !ptrs.size && t - idleAt > 2500) { st.yaw += dt * 0.35; st.dirty = true; }
      if (st.dirty || canvas.width !== Math.round(canvas.clientWidth * Math.min(2, window.devicePixelRatio || 1))) { st.dirty = false; draw(); }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return {
      load, info, reset, draw,
      set(k, v) { st[k] = v; st.dirty = true; }, get: (k) => st[k],
      snapshot: () => { draw(); return canvas.toDataURL("image/png"); },
      look(a) { if (a) { st.yaw = a.yaw; st.pitch = a.pitch; st.dirty = true; } return { yaw: st.yaw, pitch: st.pitch }; },
      dispose() { st.dead = true; const ext = gl.getExtension("WEBGL_lose_context"); if (ext) ext.loseContext(); },
    };
  }

  // ---------- a GLB from the PC ----------
  const cache = new Map();
  async function fetchGlb(name, onProgress) {
    if (cache.has(name)) return cache.get(name);
    if (typeof window.pcCall !== "function") throw new Error("Connect to your PC first");
    const parts = []; let off = 0, size = 1;
    while (off < size) {
      const j = await window.pcCall("/pc/3d/file", { name, offset: off });
      size = j.size; const bin = atob(j.data); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      if (!u8.length) break; parts.push(u8); off += u8.length; onProgress && onProgress(off / size, size);
    }
    const buf = await new Blob(parts).arrayBuffer();
    if (buf.byteLength < 200e6) { cache.set(name, buf); if (cache.size > 6) cache.delete(cache.keys().next().value); }
    return buf;
  }

  // ---------- the full-screen viewer ----------
  const css = `
  .v3d { position: fixed; inset: 0; z-index: 9000; display: flex; flex-direction: column; color: #f4f4f6; font: 13px/1.4 "Segoe UI", system-ui, sans-serif; background: radial-gradient(120% 90% at 50% 30%, var(--v3a), var(--v3b)); animation: v3in .18s ease-out; }
  @keyframes v3in { from { opacity: 0; } }
  .v3d canvas { flex: 1; width: 100%; min-height: 0; display: block; cursor: grab; }
  .v3d canvas:active { cursor: grabbing; }
  .v3d .top { position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: center; gap: 10px; padding: 12px 14px; background: linear-gradient(rgba(0,0,0,.35), transparent); pointer-events: none; }
  .v3d .top > * { pointer-events: auto; }
  .v3d .ttl { flex: 1; min-width: 0; font-weight: 650; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 3px rgba(0,0,0,.5); }
  .v3d .ttl small { display: block; font-weight: 500; font-size: 12px; opacity: .75; }
  .v3d button, .v3d select { font: inherit; color: inherit; background: rgba(20,20,24,.55); border: 1px solid rgba(255,255,255,.14); border-radius: 999px; height: 34px; padding: 0 14px; cursor: pointer; backdrop-filter: blur(12px); }
  .v3d button:hover, .v3d select:hover { background: rgba(40,40,48,.75); }
  .v3d button.on { background: #0a84ff; border-color: transparent; }
  .v3d .bar { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); display: flex; gap: 6px; padding: 6px; border-radius: 999px; background: rgba(15,15,18,.5); border: 1px solid rgba(255,255,255,.1); backdrop-filter: blur(16px); flex-wrap: wrap; justify-content: center; max-width: calc(100% - 24px); }
  .v3d .bar button { height: 30px; padding: 0 12px; font-size: 12.5px; background: transparent; border-color: transparent; }
  .v3d .bar button.on { background: rgba(255,255,255,.16); }
  .v3d .msg { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; font-size: 14px; }
  .v3d .msg .box { text-align: center; padding: 18px 26px; border-radius: 16px; background: rgba(0,0,0,.35); backdrop-filter: blur(10px); }
  .v3d .msg .pb { width: 220px; height: 5px; border-radius: 5px; background: rgba(255,255,255,.15); margin-top: 10px; overflow: hidden; }
  .v3d .msg .pb i { display: block; height: 100%; width: 0; background: #0a84ff; transition: width .2s; }
  .v3d .help { position: absolute; right: 14px; bottom: 22px; font-size: 11.5px; opacity: .55; text-align: right; pointer-events: none; }
  @media (max-width: 640px) { .v3d .help { display: none; } }
  .v3-mini { position: relative; width: 100%; height: 100%; border-radius: 10px; overflow: hidden; background: radial-gradient(120% 90% at 50% 30%, #3a3d44, #17181b); }
  .v3-mini canvas { width: 100%; height: 100%; display: block; }
  .v3-mini.clear { background: none; border-radius: 0; }
  `;
  let styled = false;
  const style = () => { if (styled) return; styled = true; const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); };
  const fmt = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.round(n / 1e3) + " KB";

  async function open({ name, buffer, title } = {}) {
    style();
    const el = document.createElement("div"); el.className = "v3d"; el.tabIndex = -1;
    el.innerHTML = `<canvas></canvas>
      <div class="top"><div class="ttl"></div><select class="light" title="Lighting"></select><button class="dl" title="Download the GLB file">Download</button><button class="x" title="Close (Esc)">Close</button></div>
      <div class="bar"></div><div class="help">Drag to turn · right-drag to move · scroll to zoom · double-click to reset</div>
      <div class="msg"><div class="box"><div class="t">Getting the 3D model from your PC…</div><div class="pb"><i></i></div></div></div>`;
    document.body.appendChild(el); el.focus();
    const $ = (s) => el.querySelector(s);
    $(".ttl").innerHTML = `${(title || name || "3D model").replace(/[<>&]/g, "")}<small></small>`;
    const setBg = (k) => { el.style.setProperty("--v3a", LIGHTS[k].bg[0]); el.style.setProperty("--v3b", LIGHTS[k].bg[1]); };
    for (const [k, L] of Object.entries(LIGHTS)) $(".light").add(new Option(L.name, k));
    setBg("studio");
    let v = null, buf = buffer || null;
    const close = () => { if (v) v.dispose(); el.remove(); document.removeEventListener("keydown", key); };
    const key = (e) => { if (e.key === "Escape") close(); else if (e.key === "r" || e.key === "R") v && v.reset(); };
    document.addEventListener("keydown", key);
    $(".x").onclick = close;
    try {
      v = create($("canvas"));
      if (!buf) buf = await fetchGlb(name, (f, size) => { $(".msg .t").textContent = `Getting the 3D model from your PC… ${fmt(f * size)} of ${fmt(size)}`; $(".msg .pb i").style.width = (f * 100).toFixed(0) + "%"; });
      $(".msg .t").textContent = "Preparing…";
      const inf = await v.load(buf);
      $(".msg").remove();
      $(".ttl small").textContent = `${inf.triangles.toLocaleString()} triangles · ${inf.texture ? inf.texture + " px textures · " : ""}${inf.pbr ? "PBR materials · " : ""}${fmt(buf.byteLength)}`;
      const bar = $(".bar");
      MODES.forEach((m, i) => { const b = document.createElement("button"); b.textContent = m; if (!i) b.className = "on"; b.onclick = () => { v.set("mode", i); bar.querySelectorAll("button[data-m]").forEach((x) => x.classList.toggle("on", x === b)); }; b.dataset.m = i; bar.appendChild(b); });
      const fur = document.createElement("button"); let furAt = 0; fur.textContent = FUR_NAMES[0]; fur.title = "Grows hair on the model, for animals and plush. Only here in the viewer: the downloaded file stays without";
      fur.onclick = () => { furAt = (furAt + 1) % FUR.length; v.set("fur", FUR[furAt]); fur.textContent = FUR_NAMES[furAt]; fur.classList.toggle("on", furAt > 0); if (furAt) bar.querySelector("button[data-m='0']").click(); }; bar.appendChild(fur);
      const turn = document.createElement("button"); turn.textContent = "Turn"; turn.className = "on"; turn.title = "Turn slowly by itself";
      turn.onclick = () => { const on = !v.get("auto"); v.set("auto", on); turn.classList.toggle("on", on); }; bar.appendChild(turn);
      const rs = document.createElement("button"); rs.textContent = "Reset view"; rs.onclick = () => v.reset(); bar.appendChild(rs);
      $(".light").onchange = (e) => { v.set("light", e.target.value); setBg(e.target.value); };
    } catch (e) { const m = $(".msg"); if (m) m.querySelector(".box").innerHTML = `<div>Couldn't show the 3D model</div><div style="opacity:.7;margin-top:6px">${String(e.message).replace(/[<>&]/g, "")}</div>`; }
    $(".dl").onclick = async () => {
      try { if (!buf) buf = await fetchGlb(name); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([buf], { type: "model/gltf-binary" })); a.download = name || "model.glb"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); } catch (e) { alert(e.message); }
    };
    return { close };
  }
  // o.clay: no materials, shown as clay; o.transparent: no background of its own (it sits on the page's)
  function mount(el, buffer, o = {}) {
    style();
    el.innerHTML = ""; const box = document.createElement("div"); box.className = "v3-mini" + (o.transparent ? " clear" : ""); const c = document.createElement("canvas"); box.appendChild(c); el.appendChild(box);
    const v = create(c, { auto: true, clay: !!o.clay });
    const ready = Promise.resolve(v.load(buffer)).then((i) => { if (o.from) v.look(o.from.look()); return i; });     // from: another viewer, to look from the same side
    return { ready, dispose: () => v.dispose(), viewer: v };
  }

  window.view3d = { open, mount, fetch: fetchGlb, parse: parseGlb, create };
})();
