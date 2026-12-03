/* PT+ 3D body avatar.
   A realistic human body (MakeHuman base mesh, rig, weights and targets, CC0 1.0) shaped by
   InBody numbers: height, weight, body fat and segmental lean and fat per arm, leg and trunk.
   One mesh serves both sexes: the man is the woman's mesh plus a "male" morph with his own bone layout.
   Shape comes from morph targets (fat, belly, shoulders, bust, arms, waist, hips, thighs, calves).

   Usage:  const v = await PTAvatar.mount(el, { sex: "m", height: 178, weight: 82, pbf: 18, seg: {...}, marks: [...] });
           v.update({ sex: "f" });  v.destroy();
   seg   = { ra, la, tr, rl, ll } each { lean, leanPct, fat, fatPct }  (ra = client's right arm)
   marks = [{ r: "head"|"upper"|"lower"|"shoulders"|"pelvis"|"knees"|"feet", side: "L"|"R", s: 1..3, c: "#hex" }]
           or [{ p: [x, y, z], ... }] in cm (feet at 0, client's right = -x)
   The look follows the assessment studio: light stage, cm grid board, posture lines, grey jumpsuit, five skin tones. */
(function (root) {
  "use strict";
  const THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js";
  const BODY_URL = (() => { try { return new URL("realbody-data.js", document.currentScript.src).href; } catch (e) { return "/js/realbody-data.js"; } })();
  const SEGS = ["ra", "la", "tr", "rl", "ll"];
  const SEG_NAME = { ra: "Right arm", la: "Left arm", tr: "Trunk", rl: "Right leg", ll: "Left leg" };
  // colour slots in the shader: 0 head/neck, 1 trunk, 2 right arm, 3 left arm, 4 right leg, 5 left leg
  const GROUP_SEG = [null, "tr", "ra", "la", "rl", "ll"];

  /* ---------- InBody numbers -> shape factors ---------- */
  // Typical segmental values for an adult of reference height (InBody "standard" ~100%).
  const REF = {
    m: { h: 1.75, lean: { arm: 3.3, tr: 26, leg: 9.6 }, fat: { arm: 0.8, tr: 7.5, leg: 2.3 }, pbf: 15 },
    f: { h: 1.62, lean: { arm: 2.1, tr: 19.5, leg: 7.0 }, fat: { arm: 1.25, tr: 9.5, leg: 3.4 }, pbf: 23 },
  };
  const n = v => { const x = parseFloat(String(v ?? "").replace(",", ".")); return isFinite(x) ? x : null; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function factors(o) {
    const sex = o.sex === "f" ? "f" : "m", R = REF[sex];
    const h = clamp((n(o.height) || R.h * 100) / 100, 1.3, 2.2), hs = (h / R.h) ** 2;
    const w = n(o.weight), pbf = n(o.pbf);
    const ideal = 22 * h * h;
    // whole-body factors (used when segmental values are missing)
    let gLean = 1, gFat = 1;
    if (w && pbf != null) {
      gLean = (w * (1 - pbf / 100)) / (ideal * (1 - R.pbf / 100));
      gFat = (w * pbf / 100) / (ideal * R.pbf / 100);
    } else if (w) { gLean = gFat = w / ideal; }
    const seg = o.seg || {}, out = {};
    for (const s of SEGS) {
      const kind = s === "tr" ? "tr" : s[1] === "a" ? "arm" : "leg", v = seg[s] || {};
      let m = n(v.leanPct) != null ? n(v.leanPct) / 100 : n(v.lean) != null ? n(v.lean) / (R.lean[kind] * hs) : gLean;
      let f = n(v.fatPct) != null ? n(v.fatPct) / 100 : n(v.fat) != null ? n(v.fat) / (R.fat[kind] * hs) : null;
      if (f == null) f = kind === "tr" ? gFat ** (sex === "m" ? 1.15 : 1) : kind === "leg" && sex === "f" ? gFat ** 1.1 : gFat;
      m = clamp(m, 0.6, 1.7); f = clamp(f, 0.25, 4.5);
      out[s] = { m, f };
    }
    // overall softness: body fat % against the standard for the sex (0 = standard, 1 = obese, -1 = very lean)
    let fat;
    if (pbf != null) { fat = (pbf - R.pbf) / (sex === "m" ? 12 : 13); if (w) fat = fat * 0.6 + (w / ideal - 1) * 2.2 * 0.4; }
    else if (w) fat = (w / ideal - 1) * 2.2;
    else fat = 0;
    return { sex, h, f: out, fat: clamp(fat, -1, 1.8), lean: clamp(gLean, 0.6, 1.6) };
  }

  // shape factors -> part sizes for the body (1 = average)
  function parts(F) {
    const A = F.f, m = F.sex === "m", avg = (a, b) => (a + b) / 2;
    const armM = avg(A.ra.m, A.la.m), armF = avg(A.ra.f, A.la.f), legM = avg(A.rl.m, A.ll.m), legF = avg(A.rl.f, A.ll.f);
    // a segment's fat is judged against the body's overall fat, since overall softness already comes from F.fat
    const rel = f => clamp(Math.log(f / Math.max(0.3, Math.exp(F.fat * 0.9))), -0.8, 0.8);
    const P = {
      arms: 1 + clamp((armM - 1) * 0.45, -0.15, 0.25) + rel(armF) * 0.12,
      shoulders: (m ? 1.03 : 1) + clamp((A.tr.m - 1) * 0.35, -0.08, 0.14) + clamp((armM - 1) * 0.15, -0.04, 0.06),
      thighs: 1 + clamp((legM - 1) * 0.45, -0.15, 0.22) + rel(legF) * 0.12,
      calves: 1 + clamp((legM - 1) * 0.35, -0.12, 0.18) + rel(legF) * 0.06,
      waist: (m ? 0.96 : 1) + rel(A.tr.f) * 0.14,
      hips: (m ? 0.92 : 1) + rel(legF) * (m ? 0.05 : 0.09),
      bust: m ? 1 : 1 + clamp(F.fat * 0.08, -0.08, 0.12),
      // lean mass against the standard for the height (1 = standard): drives MakeHuman's muscle shapes
      lean: clamp(avg(armM, legM) * 0.5 + A.tr.m * 0.5, 0.6, 1.6),
    };
    for (const k in P) if (k !== "lean") P[k] = clamp(P[k], 0.82, 1.4);
    return P;
  }

  /* ---------- body library (built once, after three.js and the mesh data load) ---------- */
  let THREE_P = null, LIB_P = null;
  const loadThree = () => THREE_P || (THREE_P = import(root.PT_THREE_URL || THREE_URL));
  const loadLib = () => LIB_P || (LIB_P = Promise.all([loadThree(), import(root.PT_BODY_URL || BODY_URL)])
    .then(([T, D]) => makeLib(T, D.META, D.BIN)).catch(e => { LIB_P = null; throw e; }));

  function makeLib(THREE, META, BIN) {
    const bytes = Uint8Array.from(atob(BIN), c => c.charCodeAt(0)).buffer;
    const view = (T, off, len) => new T(bytes, off, len);
    const N = META.n, NT = META.nt, X = META.extra || {}, DEG = Math.PI / 180;
    const V3 = a => new THREE.Vector3(a[0], a[1], a[2]);
    const f16 = h => { const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 0 ? s * 2 ** -14 * (m / 1024) : e === 31 ? (m ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + m / 1024); };
    const ORDER = META.rig.order, PARENT = META.rig.parent, BI = Object.fromEntries(ORDER.map((b, i) => [b, i]));
    const RIG = { f: META.rig, m: META.rigM || META.rig };
    const segOfBone = b => /^(head|neck)/.test(b) ? 0 : /^(shoulder|upperarm|lowerarm|wrist)\d*\.R$/.test(b) ? 2 : /^(shoulder|upperarm|lowerarm|wrist)\d*\.L$/.test(b) ? 3
      : /^(upperleg|lowerleg|foot)\d*\.R$/.test(b) ? 4 : /^(upperleg|lowerleg|foot)\d*\.L$/.test(b) ? 5 : 1;

    /* shared geometry */
    const g = new THREE.BufferGeometry();
    const P = view(Float32Array, META.P, N * 3).slice();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.setIndex(new THREE.BufferAttribute(view(Uint16Array, META.T, NT * 3).slice(), 1));
    const J = view(Uint8Array, META.J, N * 4);
    g.setAttribute("skinIndex", new THREE.BufferAttribute(new Uint16Array(J), 4));
    const w = view(Uint8Array, META.W, N * 4), wf = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) { let s = 0; for (let k = 0; k < 4; k++) s += w[i * 4 + k]; for (let k = 0; k < 4; k++) wf[i * 4 + k] = s ? w[i * 4 + k] / s : (k ? 0 : 1); }
    g.setAttribute("skinWeight", new THREE.BufferAttribute(wf, 4));
    const nf = META.nf, Fr = view(Uint16Array, META.F, N * nf), fa = new Float32Array(N * 4), fb = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) for (let k = 0; k < 4; k++) { fa[i * 4 + k] = f16(Fr[i * nf + k]); fb[i * 4 + k] = f16(Fr[i * nf + 4 + k]); }
    g.setAttribute("fA", new THREE.BufferAttribute(fa, 4));
    g.setAttribute("fB", new THREE.BufferAttribute(fb, 4));
    // segment weights from the bone weights, so segment colours blend smoothly across the joints
    const sA = new Float32Array(N * 3), sB = new Float32Array(N * 3), BSEG = ORDER.map(segOfBone);
    for (let i = 0; i < N; i++) for (let k = 0; k < 4; k++) { const s = BSEG[J[i * 4 + k]], ww = wf[i * 4 + k]; if (s < 3) sA[i * 3 + s] += ww; else sB[i * 3 + s - 3] += ww; }
    g.setAttribute("sA", new THREE.BufferAttribute(sA, 3));
    g.setAttribute("sB", new THREE.BufferAttribute(sB, 3));
    g.computeVertexNormals();
    const N0 = g.attributes.normal.array;
    g.morphTargetsRelative = true; g.morphAttributes.position = []; g.morphAttributes.normal = [];
    const tmp = new THREE.BufferGeometry(); tmp.setIndex(g.index);
    const names = [];
    for (const m of META.morphs) {
      const idx = view(Uint16Array, m.idx, m.count), d = view(Int16Array, m.d, m.count * 3), D = new Float32Array(N * 3);
      for (let j = 0; j < m.count; j++) for (let k = 0; k < 3; k++) D[idx[j] * 3 + k] = d[j * 3 + k] / 500;
      const PP = P.slice(); for (let j = 0; j < PP.length; j++) PP[j] += D[j];
      tmp.setAttribute("position", new THREE.BufferAttribute(PP, 3)); tmp.computeVertexNormals();
      const NN = tmp.attributes.normal.array, DN = new Float32Array(N * 3);
      for (let j = 0; j < NN.length; j++) DN[j] = NN[j] - N0[j];
      g.morphAttributes.position.push(new THREE.BufferAttribute(D, 3));
      g.morphAttributes.normal.push(new THREE.BufferAttribute(DN, 3));
      names.push(m.name);
    }
    tmp.dispose();
    g.computeBoundingSphere(); g.boundingSphere.radius *= 1.6;
    const MORPH = Object.fromEntries(names.map((nm, i) => [nm, i]));
    // vertex neighbours (CSR), for the muscle-definition shading
    const NBR = (() => { const sets = Array.from({ length: N }, () => new Set()), I = g.index.array;
      for (let t = 0; t < I.length; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2]; sets[a].add(b).add(c); sets[b].add(a).add(c); sets[c].add(a).add(b); }
      const start = new Uint32Array(N + 1); sets.forEach((st, i) => start[i + 1] = start[i] + st.size);
      const list = new Uint32Array(start[N]); sets.forEach((st, i) => { let k = start[i]; for (const j of st) list[k++] = j; });
      return { start, list }; })();

    // surface points for posture marks: the most forward vertex near a rest-pose point (female rest pose, cm)
    const front = (x, y, r = 1.6) => { let best = -1, bz = -1e9; for (let i = 0; i < N; i++) { const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2]; if (Math.abs(px - x) < r && Math.abs(py - y) < r && pz > bz) { bz = pz; best = i; } } return best; };
    const LM = {
      head: [front(0, 150.5)], upper: [front(0, 117)], lower: [front(0, 99)],
      shoulders: { R: [front(-15.5, 128.5, 1.8)], L: [front(15.5, 128.5, 1.8)] },
      pelvis: { R: [front(-10.5, 88)], L: [front(10.5, 88)] },
      knees: { R: [front(-13.2, 46)], L: [front(13.2, 46)] },
      feet: { R: [front(-16, 4.5, 2.5)], L: [front(16, 4.5, 2.5)] },
    };
    let top = 0; for (let i = 1; i < N; i++) if (P[i * 3 + 1] > P[top * 3 + 1]) top = i;

    /* one shader paints skin, outfit, shoes, hair, eyes and lips; in a data mode it tints each body segment */
    function material(c) {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0 });
      const col = k => new THREE.Color(c[k] || "#888");
      const U = {
        cSkin: { value: col("skin") }, cSuit: { value: col("suit") }, cPanel: { value: col("panel") }, cTop: { value: col("top") },
        cShoe: { value: col("shoe") }, cHair: { value: col("hair") }, cLip: { value: col("lip") }, cBrow: { value: col("brow") },
        cIris: { value: col("iris") }, cSclera: { value: col("sclera") },
        uMid: { value: c.midriff ? 1 : 0 }, uTwo: { value: c.top2 ? 1 : 0 }, uShorts: { value: c.shorts ? 1 : 0 }, uHair: { value: c.noHair ? 0 : 1 }, uFace: { value: c.face === false ? 0 : 1 }, uShoe: { value: c.barefoot ? 0 : 1 }, uDef: { value: 0 }, uCav: { value: 1 }, uBrief: { value: c.brief || 0 },
        uCut: { value: new THREE.Vector2(c.cut || 57, c.rise || 90) },
        uTint: { value: 0 }, uSeg: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Color(0xc7c2bd)) },
        rSkin: { value: c.skinRough ?? 0.55 }, rCloth: { value: c.clothRough ?? 0.78 },
      };
      m.userData.U = U;
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nattribute vec4 fA; attribute vec4 fB; attribute vec3 sA; attribute vec3 sB; attribute float aCav; varying float vCav; varying vec4 vA; varying vec4 vB; varying vec3 vSA; varying vec3 vSB; varying float vY; varying float vX; varying vec3 vP;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvA = fA; vB = fB; vSA = sA; vSB = sB; vCav = aCav; vY = position.y; vX = position.x; vP = position;");
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", `#include <common>
varying vec4 vA; varying vec4 vB; varying vec3 vSA; varying vec3 vSB; varying float vY; varying float vX; varying vec3 vP; varying float vCav;
uniform float uDef, uCav;
float gs(float d, float w) { return exp(-d * d / (w * w)); }
// muscle definition as a height field on the rest-pose body (abs, pecs, the V lines), used as a bump
float defH(vec3 p) {
  float ax = abs(p.x), h = 0.0;
  float absY = smoothstep(95.5, 97.0, p.y) * (1.0 - smoothstep(109.0, 110.5, p.y)), absX = 1.0 - smoothstep(6.5, 8.0, ax);
  h -= 0.5 * gs(p.x, 0.7) * smoothstep(92.0, 96.0, p.y) * (1.0 - smoothstep(121.0, 123.0, p.y));
  h -= 0.32 * (gs(p.y - 100.6, 0.8) + gs(p.y - 104.1, 0.8) + gs(p.y - 107.6, 0.8)) * absX * absY;
  h -= 0.45 * gs(ax - 7.6, 1.1) * absY;
  h -= 0.55 * gs(p.y - (109.8 + 0.035 * ax * ax), 1.2) * smoothstep(0.5, 2.0, ax) * (1.0 - smoothstep(12.0, 15.0, ax));
  float t = clamp((p.y - 88.0) / 9.0, 0.0, 1.0);
  h -= 0.4 * gs(ax - mix(3.5, 8.5, t), 0.9) * smoothstep(87.0, 89.0, p.y) * (1.0 - smoothstep(96.5, 98.0, p.y));
  h *= smoothstep(7.0, 11.0, p.z);
  // thighs (rest pose: hip 8.6,75.5 to knee 13.2,47): the quadriceps teardrop above the inner knee, the lines between the quads, the sartorius
  float ux = ax - (8.6 + (75.5 - p.y) * 0.161), leg = smoothstep(3.0, 6.5, p.z) * smoothstep(44.0, 48.0, p.y) * (1.0 - smoothstep(76.0, 80.0, p.y));
  float q = 0.0;
  q += 0.55 * gs(ux + 3.2, 2.4) * gs(p.y - 53.5, 3.6);
  q -= 0.42 * gs(ux - (-5.2 + (p.y - 51.0) * 0.42), 0.9) * smoothstep(51.0, 53.0, p.y) * (1.0 - smoothstep(60.0, 63.0, p.y));
  q -= 0.32 * gs(ux - (2.7 + (p.y - 60.0) * 0.03), 1.0) * smoothstep(52.0, 55.0, p.y) * (1.0 - smoothstep(70.0, 74.0, p.y));
  q -= 0.22 * gs(ux - mix(-4.6, 5.0, clamp((p.y - 52.0) / 26.0, 0.0, 1.0)), 1.1) * smoothstep(60.0, 63.0, p.y);
  q += 0.3 * gs(ux - 4.8, 2.4) * gs(p.y - 60.0, 6.0);
  q -= 0.3 * gs(p.y - 50.2, 1.1) * gs(ux, 3.5);
  h += q * leg;
  // upper arm (rest pose: shoulder 15.6,126.1 to elbow 31.4,109): where the deltoid ends, the biceps belly
  vec2 ad = normalize(vec2(15.8, -17.1)), ar = vec2(ax - 15.6, p.y - 126.1);
  float al = dot(ar, ad), ap = dot(ar, vec2(-ad.y, ad.x)), arm = smoothstep(0.5, 3.5, p.z) * smoothstep(-2.0, 1.0, al) * (1.0 - smoothstep(22.0, 24.0, al));
  h += arm * (-0.4 * gs(al - 9.5 - 0.25 * ap, 1.1) + 0.35 * gs(al - 15.5, 4.0) * gs(ap, 2.6));
  // back: the spine groove between the long back muscles, the shoulder blades, the V of the lats
  float bk = 1.0 - smoothstep(-6.5, -3.5, p.z), b = 0.0;
  b -= 0.45 * gs(p.x, 0.9) * smoothstep(90.0, 94.0, p.y) * (1.0 - smoothstep(132.0, 136.0, p.y));
  b += 0.3 * gs(ax - 3.6, 1.8) * smoothstep(90.0, 94.0, p.y) * (1.0 - smoothstep(110.0, 114.0, p.y));
  b -= 0.35 * gs(p.y - (114.5 + (ax - 6.0) * 0.55), 1.1) * smoothstep(5.0, 7.0, ax) * (1.0 - smoothstep(11.5, 13.5, ax));
  b -= 0.3 * gs(ax - (7.5 + (p.y - 98.0) * 0.27), 1.2) * smoothstep(98.0, 102.0, p.y) * (1.0 - smoothstep(118.0, 122.0, p.y));
  h += b * bk;
  // back of the legs: the line between the hamstrings, the two heads of the calf and where they end
  float lb = 1.0 - smoothstep(-0.5, 2.5, p.z), ul = ax - (13.2 + (47.0 - p.y) * 0.059);
  h += lb * (-0.3 * gs(ux - 0.4, 1.0) * smoothstep(52.0, 56.0, p.y) * (1.0 - smoothstep(74.0, 77.0, p.y))
    - 0.3 * gs(ul, 0.9) * smoothstep(33.0, 35.0, p.y) * (1.0 - smoothstep(42.0, 45.0, p.y))
    + 0.35 * gs(abs(ul) - 2.4, 1.8) * gs(p.y - 38.5, 4.0)
    - 0.35 * gs(p.y - (31.5 + abs(ul) * 0.6), 1.1) * (1.0 - smoothstep(3.5, 5.0, abs(ul))));
  // the line between chest and shoulder
  h -= 0.35 * gs(ax - (12.0 + (128.0 - p.y) * 0.18), 1.0) * smoothstep(114.0, 118.0, p.y) * (1.0 - smoothstep(127.0, 130.0, p.y)) * smoothstep(5.0, 8.0, p.z);
  return h;
}
vec3 bumpN(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
  vec3 sx = normalize(dFdx(surf_pos)), sy = normalize(dFdy(surf_pos));
  vec3 r1 = cross(sy, surf_norm), r2 = cross(surf_norm, sx);
  float det = dot(sx, r1) * faceDir;
  return normalize(abs(det) * surf_norm - sign(det) * (dHdxy.x * r1 + dHdxy.y * r2));
}
uniform vec3 cSkin, cSuit, cPanel, cTop, cShoe, cHair, cLip, cBrow, cIris, cSclera;
uniform vec3 uSeg[6];
uniform vec2 uCut;
uniform float uMid, uFace, uTwo, uHair, uShorts, uTint, uShoe, uBrief, rSkin, rCloth;
float edge(float f, float w) { float d = max(fwidth(f) * 0.9 + w, 1e-4); return smoothstep(-d, d, f); }`)
          .replace("vec4 diffuseColor = vec4( diffuse, opacity );", `
float suit = edge(vA.x, 0.0), panel = edge(vA.y, 0.0) * suit, shoe = edge(vA.z, 0.0);
float top = edge(vA.w, 0.0);
vec3 cloth = mix(cSuit, cTop, uTwo * top);
if (uMid > 0.5) suit *= max(top, 1.0 - edge(vA.w + 6.0, 0.0));
// shorts: only the band between mid-thigh and the waist
if (uShorts > 0.5) { float band = edge(vY - uCut.x - uBrief * abs(vX), 0.0) * (1.0 - edge(vY - uCut.y, 0.0)); float axp = abs(vP.x), tr = smoothstep(0.35, 0.6, vSA.y);
  float bra = edge(vP.y - 108.5, 0.0) * (1.0 - edge(vP.y - (vP.z > 0.0 ? 121.5 + 2.0 * smoothstep(3.0, 9.0, axp) : 121.0), 0.0)) * tr;
  bra = max(bra, edge(axp - 5.8, 0.0) * (1.0 - edge(axp - 8.0, 0.0)) * edge(vP.y - 119.0, 0.0) * (1.0 - edge(vP.y - 136.0, 0.0)) * tr);
  band *= smoothstep(0.6, 0.35, vSA.z + vSB.x);
  suit = uShorts > 1.5 ? max(band, bra) : band; panel *= suit; }
vec3 base = mix(cSkin, cloth, suit);
base = mix(base, cPanel, panel * (1.0 - uTwo));
shoe *= uShoe; base = mix(base, cShoe, shoe);
if (uTint > 0.0) {
  vec3 sc = uSeg[0] * vSA.x + uSeg[1] * vSA.y + uSeg[2] * vSA.z + uSeg[3] * vSB.x + uSeg[4] * vSB.y + uSeg[5] * vSB.z;
  base = mix(base, sc, uTint * (1.0 - vSA.x));
}
base = mix(base, cLip, edge(vB.x, 0.0) * uFace * 0.85 * (1.0 - uTint * 0.7));
base = mix(base, cBrow, edge(vB.y, 0.0) * uFace * 0.9);
float hair = smoothstep(-0.7, 0.5, vB.z) * uHair;
base = mix(base, cHair, hair);
if (vB.w > -0.5 && uFace > 0.5) { base = uFace > 0.5 ? mix(cSclera, cIris, edge(vB.w, 0.0)) : cSkin; base *= 1.0 - 0.8 * edge(vB.w - 0.31, 0.0) * uFace; }
float clothAmt = max(max(suit, shoe), hair * 0.6) * (1.0 - uTint * 0.5);
// definition: grooves between muscles darker, the muscle bellies a touch lighter (less on cloth)
float cv = clamp(vCav * 0.55, -1.0, 1.0) * uCav * (1.0 - 0.6 * max(suit, shoe)) * (1.0 - uTint * 0.6) * (1.0 - hair);
base *= 1.0 + (cv < 0.0 ? 0.62 * cv : 0.18 * cv);
vec4 diffuseColor = vec4( base, opacity );`)
          .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nif (uDef > 0.0) { const float e = 0.15; vec2 gr = vec2(defH(vP + vec3(e, 0.0, 0.0)) - defH(vP - vec3(e, 0.0, 0.0)), defH(vP + vec3(0.0, e, 0.0)) - defH(vP - vec3(0.0, e, 0.0))) * (uDef / (2.0 * e)); vec3 px = dFdx(vP), py = dFdy(vP); vec2 dh = vec2(dot(gr, px.xy) / max(length(px), 1e-4), dot(gr, py.xy) / max(length(py), 1e-4)); normal = bumpN(-vViewPosition, normal, dh, faceDirection); }")
          .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(rSkin, rCloth, clothAmt);");
      };
      m.customProgramCacheKey = () => "ptbody-v2";
      return m;
    }

    /* standing rest pose: arms by the sides, legs under the hips (the source mesh is in an A-pose) */
    const SIDE = { L: 1, R: -1 };
    function restDirs(arms, legs = root.PT_LEGS ?? 0.075) {
      const d = {};
      for (const s of "LR") {
        const sd = SIDE[s], a = (9 + arms) * DEG;
        const up = new THREE.Vector3(sd * Math.sin(a), -Math.cos(a), -0.04).normalize();
        d["upperarm01." + s] = up; d["upperarm02." + s] = up;
        const lo = new THREE.Vector3(sd * Math.sin(a - 4 * DEG), -1, 0.1).normalize();
        d["lowerarm01." + s] = lo; d["lowerarm02." + s] = lo; d["wrist." + s] = new THREE.Vector3(sd * 0.06, -1, 0.06).normalize();
        d["upperleg01." + s] = new THREE.Vector3(sd * legs, -1, 0).normalize(); d["upperleg02." + s] = d["upperleg01." + s];
        d["lowerleg01." + s] = new THREE.Vector3(sd * 0.012, -1, -0.025).normalize(); d["lowerleg02." + s] = d["lowerleg01." + s];
        d["foot." + s] = "keep";
      }
      return d;
    }

    function postureTurns(q) {
      const Rt = {}, add = (b, x, y, z) => { const r = Rt[b] || (Rt[b] = [0, 0, 0]); r[0] += x; r[1] += y; r[2] += z; };
      const g = k => q[k] || 0;
      // pelvis tilt (forward with anterior tilt and lordosis), the trunk and legs stay upright so only the pelvis turns
      const pt = 14 * g("apt") - 12 * g("ppt") + 8 * g("lord") - 8 * g("fb") - 5 * g("sb");
      add("root", pt, 0, 0); add("spine05", -pt * 1.25, 0, 0); add("spine04", -pt * 0.15, 0, 0);
      for (const s of "LR") add("pelvis." + s, -pt, 0, 0);
      add("spine04", -6 * g("lord"), 0, 0); add("spine03", -3 * g("lord"), 0, 0);
      // sway back: hips forward, upper trunk leans back; flat back; kyphosis
      add("spine03", -9 * g("sb"), 0, 0); add("spine02", -3 * g("sb"), 0, 0);
      add("spine02", 12 * g("ky") - 3 * g("fb"), 0, 0); add("spine01", 12 * g("ky") - 2 * g("fb"), 0, 0); add("spine03", 4 * g("ky"), 0, 0); add("spine04", -9 * g("ky"), 0, 0);   // the lower back leans back so he stays upright
      // forward head: neck leans forward, head tips back to keep the eyes level; head tilt to one side
      const kyHead = 19 * g("ky") + 4 * g("sb");
      add("neck01", 20 * g("fh") + kyHead * 0.4, 0, 0); add("neck02", 8 * g("fh"), 0, 0); add("head", -30 * g("fh") - kyHead * 1.3, 0, 0);
      add("neck02", 0, 0, -6 * g("ht")); add("head", 0, 0, -12 * g("ht"));
      // scoliosis: S curve, + bends the upper trunk to the client's left
      add("spine05", 0, 0, 6 * g("sc")); add("spine03", 0, 0, -11 * g("sc")); add("spine01", 0, 0, 6 * g("sc")); add("neck01", 0, 0, -1 * g("sc"));
      // hip hike (+ = left side higher): pelvis tilts, lumbar spine corrects, legs stay vertical; pelvic rotation
      const hipA = 9 * g("hip"), rot = 12 * g("rot");
      add("root", 0, rot, hipA); add("spine05", 0, -rot, 0); add("spine04", 0, 0, -hipA); for (const s of "LR") add("pelvis." + s, 0, -rot, -hipA);
      for (const s of "LR") {
        const sd = SIDE[s], a = (q.side && q.side[s]) || {}, v = k => a[k] || 0;
        // shoulders: rounded (forward), raised, winged blades
        add("clavicle." + s, 0, -sd * (16 * v("rs") + 4 * g("ky") + 7 * v("ws")), sd * 14 * v("el"));
        add("upperarm01." + s, 0, -sd * 22 * v("rs"), 0);
        // knees: knock knees / bow legs, hyperextension
        const kv = 7 * v("kv") - 7 * v("bl");
        add("upperleg01." + s, 3 * v("kh"), 0, -sd * kv); add("lowerleg01." + s, -8 * v("kh"), 0, sd * kv * 1.6);
        // feet: turned out, rolled in (pronation) or out (supination)
        add("foot." + s, 4 * v("kh"), sd * (22 * v("fo") + 3 * v("ff")), -sd * (8 * v("ff") - 8 * v("sup")));
      }
      return Rt;
    }

    class Body {
      constructor(sex, mat) {
        this.sex = sex === "f" ? "f" : "m";
        const R = RIG[this.sex];
        this.HEAD = ORDER.map(b => V3(R.heads[b])); this.TAIL = ORDER.map(b => V3(R.tails[b]));
        this.BIND = ORDER.map((b, i) => this.TAIL[i].clone().sub(this.HEAD[i]).normalize());
        // own geometry that shares the mesh data, plus its own definition shading (aCav)
        this.geo = new THREE.BufferGeometry(); this.geo.setIndex(g.index);
        for (const k in g.attributes) this.geo.setAttribute(k, g.attributes[k]);
        this.geo.morphAttributes = g.morphAttributes; this.geo.morphTargetsRelative = true; this.geo.boundingSphere = g.boundingSphere;
        this.geo.setAttribute("aCav", new THREE.BufferAttribute(new Float32Array(N), 1));
        this.mesh = new THREE.SkinnedMesh(this.geo, mat);
        this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
        this.mesh.morphTargetInfluences = new Array(names.length).fill(0);
        if (this.sex === "m" && MORPH.male != null) this.mesh.morphTargetInfluences[MORPH.male] = 1;
        this.bones = ORDER.map((b, i) => { const B = new THREE.Bone(); B.name = b; const p = PARENT[i]; B.position.copy(p < 0 ? this.HEAD[i] : this.HEAD[i].clone().sub(this.HEAD[p])); return B; });
        this.bones.forEach((B, i) => { if (PARENT[i] >= 0) this.bones[PARENT[i]].add(B); });
        this.group = new THREE.Group(); this.inner = new THREE.Group();
        this.group.add(this.inner); this.inner.add(this.mesh); this.mesh.add(this.bones[0]);
        this.mesh.updateMatrixWorld(true);
        this.mesh.bind(new THREE.Skeleton(this.bones));
        this.addHair();
      }
      // hair: a thin shell over the painted scalp (short for him) plus a bun for her, riding on the head bone
      addHair() {
        const Pp = g.attributes.position.array, Nn = g.attributes.normal.array, Fb = g.attributes.fB.array, idx = g.index.array;
        const hb = this.bones[BI.head], h0 = this.HEAD[BI.head], map = new Map(), pos = [], tri = [], man = this.sex === "m";
        const D = man && MORPH.male != null ? g.morphAttributes.position[MORPH.male].array : null;
        const sk = g.attributes.skinIndex.array, sw = g.attributes.skinWeight.array;
        const headW = i => { let ww = 0; for (let k = 0; k < 4; k++) if (sk[i * 4 + k] === BI.head) ww += sw[i * 4 + k]; return ww; };
        const ok = i => Fb[i * 4 + 2] > (man ? 0.25 : 0.05) && headW(i) > 0.55;
        const vid = i => {
          if (!map.has(i)) {
            map.set(i, pos.length / 3);
            const y = Pp[i * 3 + 1], sm = (a, b, t) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };
            const o = man ? (0.4 + 1.3 * sm(147, 158, y)) * Math.min(1, Math.max(0, Fb[i * 4 + 2] - 0.05) / 0.9) : 0.42 * Math.min(1, Math.max(0, Fb[i * 4 + 2] - 0.05) / 1.6);
            pos.push(...[0, 1, 2].map(k => Pp[i * 3 + k] + (D ? D[i * 3 + k] : 0) + Nn[i * 3 + k] * o - h0.getComponent(k)));
          }
          return map.get(i);
        };
        for (let t = 0; t < idx.length; t += 3) { const a = idx[t], b = idx[t + 1], c = idx[t + 2]; if (ok(a) && ok(b) && ok(c)) tri.push(vid(a), vid(b), vid(c)); }
        const hg = new THREE.BufferGeometry(); hg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); hg.setIndex(tri); hg.computeVertexNormals();
        this.hairMat = new THREE.MeshStandardMaterial({ color: "#3A241B", roughness: 0.5, metalness: 0 });
        const shell = new THREE.Mesh(hg, this.hairMat); shell.castShadow = true; this.hair = [shell];
        if (!man) {
          const X0 = X.bun || [0, 7.5, -7.6];
          const bun = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), this.hairMat); bun.scale.set(3.5, 3.1, 2.9); bun.position.set(X0[0], X0[1], X0[2]); bun.castShadow = true;
          const tie = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.45, 10, 28), this.hairMat); tie.position.set(X0[0], X0[1] - 0.3, X0[2] + 2.0); tie.rotation.x = 0.25;
          this.hair.push(bun, tie);
        }
        this.hair.forEach(m => hb.add(m));
      }
      pose(Rt, dirs) {
        const nb = ORDER.length, W = new Array(nb), Wr = new Array(nb), q = new THREE.Quaternion();
        for (let i = 0; i < nb; i++) {
          const b = ORDER[i], p = PARENT[i], pr = p < 0 ? new THREE.Quaternion() : Wr[p], pw = p < 0 ? new THREE.Quaternion() : W[p];
          const d = dirs[b];
          Wr[i] = d === "keep" ? new THREE.Quaternion() : d ? new THREE.Quaternion().setFromUnitVectors(this.BIND[i], d) : pr.clone();
          const restLocal = pr.clone().invert().multiply(Wr[i]);
          const wq = pw.clone().multiply(restLocal);
          if (Rt[b]) wq.premultiply(q.setFromEuler(new THREE.Euler(Rt[b][0] * DEG, Rt[b][1] * DEG, Rt[b][2] * DEG, "XYZ")));
          W[i] = wq;
          this.bones[i].quaternion.copy(pw.clone().invert().multiply(wq));
        }
      }
      // muscle definition: how far each point sits below or above a smoothed copy of the shaped body (grooves between muscles go dark)
      cavity() {
        const I = this.mesh.morphTargetInfluences, P0 = g.attributes.position.array, N0 = g.attributes.normal.array;
        const Q = P0.slice(), Nm = N0.slice();
        I.forEach((w, k) => { if (!w) return; const D = g.morphAttributes.position[k].array, DN = g.morphAttributes.normal[k].array; for (let j = 0; j < Q.length; j++) { Q[j] += w * D[j]; Nm[j] += w * DN[j]; } });
        let A = Q.slice(), B = new Float32Array(Q.length); const { start, list } = NBR;
        for (let it = 0; it < 10; it++) { for (let i = 0; i < N; i++) { const s0 = start[i], s1 = start[i + 1], c = s1 - s0; if (!c) { B[i * 3] = A[i * 3]; B[i * 3 + 1] = A[i * 3 + 1]; B[i * 3 + 2] = A[i * 3 + 2]; continue; }
          let x = 0, y = 0, z = 0; for (let k = s0; k < s1; k++) { const j = list[k] * 3; x += A[j]; y += A[j + 1]; z += A[j + 2]; }
          B[i * 3] = A[i * 3] * 0.3 + 0.7 * x / c; B[i * 3 + 1] = A[i * 3 + 1] * 0.3 + 0.7 * y / c; B[i * 3 + 2] = A[i * 3 + 2] * 0.3 + 0.7 * z / c; } [A, B] = [B, A]; }
        const cav = this.geo.attributes.aCav.array;
        for (let i = 0; i < N; i++) { const j = i * 3, nl = Math.hypot(Nm[j], Nm[j + 1], Nm[j + 2]) || 1;
          cav[i] = ((Q[j] - A[j]) * Nm[j] + (Q[j + 1] - A[j + 1]) * Nm[j + 1] + (Q[j + 2] - A[j + 2]) * Nm[j + 2]) / nl; }
        this.geo.attributes.aCav.needsUpdate = true;
      }
      // fat: overall softness (-1..1.8); Pt: part sizes (1 = average)
      // fat: overall softness; Pt: part sizes (1 = average); Q: posture (see poseOf)
      update(fat, Pt, Q) {
        const I = this.mesh.morphTargetInfluences, M = MORPH, man = this.sex === "m";
        I.fill(0); if (man && M.male != null) I[M.male] = 1;
        // a heavier body carries more lean mass anyway (InBody's C-shape), so only lean mass above that shows as muscle
        // MakeHuman's own muscle x weight grid for each sex: real fat distribution (his belly, her hips and thighs) and real muscle shapes
        const sx = man ? "m" : "f", we = clamp(0.5 + fat * (fat < 0 ? 0.22 : 0.42), 0, 1.3), mu = clamp((man ? 0.775 : 0.55) + ((Pt.lean ?? 1) - 1 - 0.3 * Math.max(0, fat)) * 1.3, 0, 1);
        const tri = x => [Math.max(0, (0.5 - x) * 2), Math.max(0, 1 - Math.abs(x - 0.5) * 2), Math.max(0, (x - 0.5) * 2)];
        const wm = tri(mu), ww = tri(we);
        "nax".split("").forEach((a, i) => "nax".split("").forEach((b, j) => { const k = M["g" + sx + "_" + a + b]; if (k != null) I[k] = wm[i] * ww[j]; }));
        // his base mesh already carries 0.55 of "max muscle, average weight" (the athletic default)
        if (man && M.gm_xa != null) I[M.gm_xa] -= 0.55;
        // how much definition shows: more muscle and less fat
        this.def = clamp((mu - 0.35) * 1.6, 0, 1) * clamp(1 - (we - 0.3) * 3.5, 0, 1) * (man ? 1 : 0.6);
        if (M.defLegs != null) I[M.defLegs] = this.def * (man ? 1.1 : 1.3) * (root.PT_LD ?? 1);
        I[M.belly] = clamp((fat - (man ? 0.9 : 1.1)) * 0.8, 0, 0.8);
        const cal = X.cal || {};
        for (const k of ["shoulders", "bust", "arms", "waist", "hips", "thighs", "calves"]) {
          const v = Pt[k] ?? 1, c = cal[k] || { up: 0.15, down: 0.15 };
          if (v > 1) I[M[k + "Up"]] = clamp((v - 1) / c.up, 0, 2); else if (v < 1) I[M[k + "Down"]] = clamp((1 - v) / c.down, 0, 2);
        }
        // extra weight goes where each sex usually carries it: his belly and waist, her hips and thighs
        const ex = Math.max(0, fat - 1);
        const more = (k, ww) => { if (!I[M[k + "Down"]]) I[M[k + "Up"]] = Math.min(2.2, I[M[k + "Up"]] + ww); };
        if (man) { more("waist", ex * 0.9); more("arms", ex * 0.25); more("thighs", ex * 0.2); I[M.belly] = Math.min(1.4, I[M.belly] + ex * 0.5); }
        else { more("waist", ex * 0.7); more("hips", ex * 0.6); more("thighs", ex * 0.4); more("arms", ex * 0.35); more("bust", ex * 0.35); more("calves", ex * 0.25); I[M.belly] = Math.min(1.1, I[M.belly] + ex * 0.3); }
        // his build blends MakeHuman's "max muscle, average weight" and "max muscle, min weight" by leanness
        if (man && M.mHipFix != null) I[M.mHipFix] = 1;
        if (man) I[M.bustUp] = I[M.bustDown] = 0;
        // more lean mass than standard adds muscle, a lean body shows more definition (his base mesh is already athletic)
        const armOut = clamp(fat, 0, 1.3) * 5 + Math.max(0, (Pt.hips ?? 1) - 1) * 18 + Math.max(0, (Pt.arms ?? 1) - 1) * 12 + Math.max(0, (Pt.waist ?? 1) - 1) * 10 + 0;
        this.cavity();
        const Rt = postureTurns(Q || {});
        this.pose(Rt, restDirs(armOut));
        this.bones[0].position.copy(this.HEAD[0]).add(new THREE.Vector3(0, 0, 3.2 * ((Q && Q.sb) || 0) - 0.8 * ((Q && Q.fb) || 0)));
                this.mesh.updateMatrixWorld(true);
        const v = new THREE.Vector3(); let low = Infinity;
        for (const i of (X.sole || [])) { this.mesh.getVertexPosition(i, v); low = Math.min(low, v.y); }
        this.inner.position.y = isFinite(low) ? -low : 0;
        this.mesh.getVertexPosition(top, v); this.height = v.y + this.inner.position.y;
      }
      // a surface point on the posed body, in this.group space
      point(i, out = new THREE.Vector3()) { this.mesh.getVertexPosition(i, out); out.y += this.inner.position.y; return out; }
      bonePoint(b, out = new THREE.Vector3()) { this.bones[BI[b]].getWorldPosition(out); return this.group.worldToLocal(out); }
      // posture landmarks (skin points and joints) in this.group space, as in the assessment studio
      landmarks() {
        const L = {}, avg = list => { const s = new THREE.Vector3(), t = new THREE.Vector3(); list.forEach(i => s.add(this.point(i, t))); return s.multiplyScalar(1 / list.length); };
        for (const k in (X.lm || {})) { const e = X.lm[k]; L[k] = e.side ? [avg(e.side[0]), avg(e.side[1])] : e.chain ? e.chain.map(avg) : avg(e.v); }
        const bp = b => this.bonePoint(b);
        for (const [k, b] of [["elbow", "lowerarm01"], ["wrist", "wrist"], ["hipJ", "upperleg01"], ["kneeJ", "lowerleg01"], ["ankleJ", "foot"]]) L[k] = ["L", "R"].map(s => bp(b + "." + s));
        L.floorMid = new THREE.Vector3((L.ankleJ[0].x + L.ankleJ[1].x) / 2, 0, (L.ankleJ[0].z + L.ankleJ[1].z) / 2);
        return L;
      }
      dispose() { this.hair.forEach(m => m.geometry.dispose()); this.hairMat.dispose(); }
    }
    return { THREE, Body, material, LM };
  }

  /* ---------- colours ---------- */
  const COL = {
    clay: [0.78, 0.76, 0.74],
    low: [0.29, 0.56, 0.96], ok: [0.25, 0.74, 0.5], high: [0.96, 0.62, 0.2], vhigh: [0.9, 0.27, 0.26], strong: [0.47, 0.42, 0.95],
  };
  // InBody-style bands: lean % of standard 90-110 normal; fat % of standard 80-160 normal
  function segColor(F, s, mode) {
    if (!s || mode === "clay") return COL.clay;
    const a = F.f[s];
    if (mode === "muscle") { const p = a.m * 100; return p < 90 ? COL.high : p <= 110 ? COL.ok : COL.strong; }
    const p = a.f * 100; return p < 80 ? COL.low : p <= 160 ? COL.ok : p <= 220 ? COL.high : COL.vhigh;
  }
  // the assessment-studio look: skin tones and outfits
  const TONES = ["#F1CDB0", "#DDA987", "#B97A57", "#8A5636", "#5E3A24"];
  const OUTFITS = [["shorts", "Gym"], ["jumpsuit", "Jumpsuit"], ["mannequin", "Mannequin"], ["white", "White set"]];
  function lookOf(k, tone) {
    const base = { skin: tone, shoe: "#F4F4F6", hair: "#3A241B", lip: "#B5655F", brow: "#3A241B", iris: "#4A3324", sclera: "#F2EEEA" };
    if (k === "mannequin") return { ...base, skin: "#AEB0B8", suit: "#AEB0B8", panel: "#AEB0B8", top: "#AEB0B8", shoe: "#AEB0B8", face: false, noHair: true, skinRough: 0.42, clothRough: 0.42 };
    if (k === "shorts") return { ...base, suit: "#23262F", panel: "#23262F", top: "#23262F", shorts: true, cut: 77, rise: 93, brief: 0.3 };
    if (k === "white") return { ...base, suit: "#EEEEF2", panel: "#EEEEF2", top: "#F6F6F8", top2: true, midriff: true, hair: "#1E1412", brow: "#1E1412" };
    return { ...base, suit: "#BABCC3", panel: "#8C8E98", top: "#BABCC3" };
  }
  const toneOf = v => { const i = Number(v); return Number.isInteger(i) && TONES[i] ? i : { light: 0, tan: 2, dark: 4 }[v] ?? 1; };

  /* ---------- viewer ---------- */
  const fmt = (v, d = 1) => v == null ? "—" : (Math.round(v * 10 ** d) / 10 ** d).toString();
  const STAGE = "#FAFAFE";
  // posture bars (0-100) -> pose amounts; 1 = signed by the side (client's left +), 2 = per side (R, L or both)
  const POSE = { fhp: ["fh"], kypho: ["ky"], lordo: ["lord"], flat: ["fb"], sway: ["sb"], apt: ["apt"], ppt: ["ppt"],
    headTilt: ["ht", 1], scol: ["sc", 1], latPel: ["hip", 1], pelRot: ["rot", 1],
    roundSh: ["rs", 2], elevSh: ["el", 2], winged: ["ws", 2], valgus: ["kv", 2], varus: ["bl", 2], hyper: ["kh", 2], pron: ["ff", 2], supin: ["sup", 2], turnOut: ["fo", 2] };
  function poseOf(P) {
    const q = { side: { L: {}, R: {} } };
    for (const k in (P || {})) {
      const m = POSE[k], x = P[k] || {}; if (!m) continue;
      const v = clamp((n(x.v) ?? 0) / 100, 0, 1) * 1.25, sd = x.side;
      if (!m[1]) q[m[0]] = v;
      else if (m[1] === 1) q[m[0]] = sd === "L" ? v : -v;
      else for (const s of sd === "L" || sd === "R" ? [sd] : ["L", "R"]) q.side[s][m[0]] = v;
    }
    return q;
  }
  // shape bars: -50 (thinner) .. +50 (thicker), overall and per region
  const SHAPE = [["overall", "Overall weight"], ["muscle", "Muscle"], ["shoulders", "Shoulders"], ["bust", "Chest", "f"], ["arms", "Arms"], ["waist", "Waist & belly"], ["hips", "Hips"], ["thighs", "Thighs"], ["calves", "Calves"]];

  const CSS = `
  .pta{--st:${STAGE};--st-ink:#16162A;--st-muted:#62628A;--st-surf:#fff;--st-surf2:#ECECF7;--st-line:#DCDCEC;--st-grid:#E4E4F2;--st-grid2:#C6C6E2;--st-mark:#5454EA;--st-coral:#EB5454;--st-warn:#D63E3E;
    position:relative;width:100%;border-radius:18px;overflow:hidden;background:var(--st);color:var(--st-ink);
    border:1px solid var(--st-line);box-shadow:0 1px 2px rgba(20,20,60,.06),0 6px 20px rgba(20,20,60,.06);user-select:none;font-family:Montserrat,Cairo,system-ui,sans-serif}
  .pta .cbox{position:relative;width:100%;aspect-ratio:4/5;max-height:620px;min-height:360px;touch-action:pan-y}
  .pta canvas{display:block;width:100%;height:100%;cursor:grab}.pta canvas:active{cursor:grabbing}
  .pta .pta-top,.pta .pta-bot{display:flex;flex-wrap:wrap;gap:6px;justify-content:space-between;align-items:center;padding:10px 10px 0}.pta .pta-bot{padding:0 10px 10px}
  .pta .pta-top>div,.pta .pta-bot>div{display:flex;flex-wrap:wrap;gap:6px}
  .pta .grp{display:inline-flex;gap:3px;padding:3px;border-radius:12px;background:var(--st-surf2);pointer-events:auto}
  .pta .grp button{all:unset;cursor:pointer;font:600 12px/1 Montserrat,system-ui,sans-serif;padding:7px 10px;border-radius:9px;color:var(--st-ink)}
  .pta .grp button[aria-pressed=true]{background:var(--st-surf);color:var(--st-mark);box-shadow:0 1px 3px rgba(0,0,0,.12)}
    .pta .tone button{padding:5px}.pta .tone i{display:block;width:16px;height:16px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)}
  .pta .tone button[aria-pressed=true]{background:var(--st-surf);box-shadow:0 0 0 2px var(--st-mark)}
  .pta .pta-lbl{position:absolute;pointer-events:none;font:600 11px/1.25 Montserrat,system-ui,sans-serif;color:var(--st-ink);background:color-mix(in srgb,var(--st-surf) 88%,transparent);
    border:1px solid var(--st-line);border-left:3px solid var(--c);padding:5px 8px;border-radius:8px;white-space:nowrap;transition:opacity .2s}
  .pta .pta-lbl b{display:block;font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:var(--st-muted);font-weight:700}
  .pta svg.lines,.pta svg.ov{position:absolute;inset:0;width:100%!important;max-width:none!important;height:100%;margin:0!important;pointer-events:none;overflow:visible}
  .pta .legend2{position:absolute;left:10px;bottom:10px;pointer-events:none;display:flex;flex-direction:column;gap:4px;font:600 11px Montserrat,system-ui,sans-serif;color:var(--st-muted)}
  .pta .legend2 i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:-1px}
  .pta .pta-stat{position:absolute;right:12px;top:8px;pointer-events:none;text-align:right;font:600 11px/1.5 Montserrat,system-ui,sans-serif;color:var(--st-muted)}
  .pta .pta-stat b{display:inline;color:var(--st-ink);font-size:15px}.pta .pta-stat div{white-space:nowrap}
  .pta .pta-shape{padding:10px 14px 4px;display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:4px 16px}
  .pta .pta-shape[hidden],.pta .pta-shape label[hidden]{display:none}
  .pta .pta-shape-h{grid-column:1/-1;display:flex;justify-content:space-between;align-items:center;font-size:13px}
  .pta .pta-shape-h button{all:unset;cursor:pointer;font:600 12px Montserrat,system-ui,sans-serif;color:var(--st-mark)}
  .pta .pta-shape label{display:grid;grid-template-columns:110px 1fr 30px;gap:8px;align-items:center;font:600 12px Montserrat,system-ui,sans-serif;color:var(--st-ink)}
  .pta .pta-shape input{width:100%;accent-color:var(--st-mark)}.pta .pta-shape output{text-align:right;color:var(--st-muted);font-variant-numeric:tabular-nums}
  .pta .load{position:absolute;inset:0;display:grid;place-items:center;font:600 13px system-ui,sans-serif;color:var(--st-muted)}
  @media (max-width:520px){.pta .pta-lbl{font-size:10px;padding:4px 6px}.pta .grp button{padding:6px 7px;font-size:11px}}`;
  function injectCss() { if (document.getElementById("pta-css")) return; const s = document.createElement("style"); s.id = "pta-css"; s.textContent = CSS; document.head.appendChild(s); }
  const store = { get(k, d) { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

  async function mount(el, opts) {
    injectCss();
    el.classList.add("pta");
    el.innerHTML = `<div class="load">Building 3D body…</div>`;
    const LIB = await loadLib(), THREE = LIB.THREE;
    let o = { mode: "clay", tone: toneOf(store.get("pta-tone", "1")), outfit: store.get("pta-outfit", "jumpsuit"), lines: store.get("pta-lines", "1") === "1", ...opts };
    if (opts && opts.skin != null && opts.tone == null) o.tone = toneOf(opts.skin);
    el.innerHTML = `<div class="pta-top"><div><div class="grp views"><button data-view="0">Front</button><button data-view="-90">Side</button><button data-view="180">Back</button></div>
          <div class="grp lns"><button data-lines="1">Lines</button><button data-shapebtn="1">Shape</button></div></div>
        <div><div class="grp sex"><button data-sex="m">Male</button><button data-sex="f">Female</button></div>
          <div class="grp mode"><button data-mode="clay">Body</button><button data-mode="muscle">Muscle</button><button data-mode="fat">Fat</button></div></div></div>
      <div class="cbox"><canvas aria-label="3D body model. Drag to turn it."></canvas><svg class="ov"></svg><svg class="lines"></svg><div class="labels"></div><div class="legend2"></div><div class="pta-stat"></div></div>
      <div class="pta-shape" hidden><div class="pta-shape-h"><b>Body shape</b><button type="button" data-shapereset="1">Reset</button></div>
        ${SHAPE.map(([k, t, only]) => `<label data-only="${only || ""}"><span>${t}</span><input type="range" min="-50" max="50" step="1" value="0" data-shape="${k}"><output>0</output></label>`).join("")}</div>
      <div class="pta-bot"><div class="grp outfit">${OUTFITS.map(([k, t]) => `<button data-outfit="${k}">${t}</button>`).join("")}</div>
        <div class="grp tone tones">${TONES.map((c, i) => `<button data-tone="${i}" aria-label="Skin tone ${i + 1}" title="Skin tone ${i + 1}"><i style="background:${c}"></i></button>`).join("")}</div></div>`;
    const box = el.querySelector(".cbox");
    const canvas = el.querySelector("canvas"), linesEl = el.querySelector("svg.lines"), ovEl = el.querySelector("svg.ov"), labelsEl = el.querySelector(".labels");
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // studio: light stage, front light that follows the camera, soft floor shadow, a cm grid board behind the body
    const scene = new THREE.Scene(); scene.background = new THREE.Color(STAGE);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 3000); scene.add(cam);
    // a softer fill and a higher key, so the light falls across the muscles and shows their shape
    const LT = root.PT_LIGHT || { hemi: 1.15, key: 2.5, kx: 150, ky: 430, kz: 330 };
    scene.add(new THREE.HemisphereLight("#ffffff", "#b4b4d6", LT.hemi));
    const key = new THREE.DirectionalLight("#ffffff", LT.key); key.position.set(LT.kx, LT.ky, LT.kz); cam.add(key); key.target.position.set(0, 0, -600); cam.add(key.target);
    const sun = new THREE.DirectionalLight("#ffffff", 0.9); sun.position.set(60, 320, 120); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 10, far: 700 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.5; scene.add(sun);
    const rim = new THREE.DirectionalLight("#9a9aff", 0.9); rim.position.set(-200, 180, -400); cam.add(rim); rim.target.position.set(0, 0, -600); cam.add(rim.target);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(220, 64), new THREE.ShadowMaterial({ opacity: 0.16 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    const gcv = document.createElement("canvas"); gcv.width = 560; gcv.height = 840;
    const gridTex = new THREE.CanvasTexture(gcv); gridTex.colorSpace = THREE.SRGBColorSpace;
    const gridMesh = new THREE.Mesh(new THREE.PlaneGeometry(140, 210), new THREE.MeshBasicMaterial({ map: gridTex })); scene.add(gridMesh);
    (function drawGrid() {
      const g = gcv.getContext("2d"), W = gcv.width, H = gcv.height, px = W / 140;
      g.fillStyle = STAGE; g.fillRect(0, 0, W, H);
      for (let c = 0; c <= 140; c += 5) { g.strokeStyle = c % 10 ? "#E4E4F2" : "#C6C6E2"; g.lineWidth = c % 10 ? 1 : 1.5; g.beginPath(); g.moveTo(c * px, 0); g.lineTo(c * px, H); g.stroke(); }
      for (let c = 0; c <= 210; c += 5) { const y = H - c * px; g.strokeStyle = c % 10 ? "#E4E4F2" : "#C6C6E2"; g.lineWidth = c % 10 ? 1 : 1.5; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      g.fillStyle = "#62628A"; g.font = "600 13px Montserrat, system-ui, sans-serif";
      for (let c = 50; c <= 200; c += 50) g.fillText(c + " cm", 6, H - c * px - 5);
      g.strokeStyle = "#C6C6E2"; g.lineWidth = 2.5; g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke();
      gridTex.needsUpdate = true;
    })();

    const mat = LIB.material(lookOf("jumpsuit", TONES[1]));
    let figure = null, F = null, anchors = {}, LMK = null, H = 170;
    const markGroup = new THREE.Group(); scene.add(markGroup);
    const sexOf = () => o.sex === "f" ? "f" : "m";
    const toWorld = (p, out = new THREE.Vector3()) => out.copy(p).applyMatrix4(figure.group.matrixWorld);

    // a posture mark sits on a skin point of the posed body; marks given as p are in cm (feet at 0, client's right = -x)
    function markPos(m, out) {
      const L = m.r && LIB.LM[m.r];
      if (L && figure) {
        const list = Array.isArray(L) ? L : L[m.side];
        if (list) { toWorld(figure.point(list[0], out), out); out.z += 0.6; return out; }
      }
      return m.p ? out.set(m.p[0], m.p[1], m.p[2]) : null;
    }
    function drawMarks() {
      markGroup.children.slice().forEach(m => { markGroup.remove(m); m.geometry.dispose(); m.material.dispose(); });
      const list = [];
      for (const m of o.marks || []) {
        const L = m.r && LIB.LM[m.r];
        if (L && !Array.isArray(L) && !L[m.side]) list.push({ ...m, side: "L" }, { ...m, side: "R" }); else list.push(m);
      }
      for (const m of list) {
        const at = markPos(m, new THREE.Vector3()); if (!at) continue;
        const col = new THREE.Color(m.c || "#e0a82e"), r = 1.5 + 0.55 * (m.s || 1);
        const dot = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshBasicMaterial({ color: col }));
        const halo = new THREE.Mesh(new THREE.SphereGeometry(r * 2.1, 20, 14), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.28, depthWrite: false }));
        dot.position.copy(at); halo.position.copy(at); markGroup.add(halo, dot);
      }
    }
    let az = 0, azTarget = 0, zoom = 1, panY = 0, raf = 0, dead = false, shapeOpen = !!o.shapeOpen, shapeT = 0;

    function frame() {
      const w = box.clientWidth || 400, h = box.clientHeight || 500, a = w / h, sc = H / 165;
      renderer.setSize(w, h, false);
      let hh = 103 * sc; const needW = 92 * sc; if (hh * a < needW / 2) hh = needW / 2 / a;
      cam.left = -hh * a; cam.right = hh * a; cam.top = hh; cam.bottom = -hh; cam.zoom = zoom; cam.updateProjectionMatrix();
      const r = az * Math.PI / 180, D = 900, cy = 88 * sc + panY;
      cam.position.set(Math.sin(r) * D, cy, Math.cos(r) * D); cam.lookAt(0, cy, 0);
      gridMesh.position.set(-Math.sin(r) * 60, 105, -Math.cos(r) * 60); gridMesh.rotation.set(0, r, 0);   // true cm, whatever the height
    }
    function paint() {
      const U = mat.userData.U, c = lookOf(o.outfit, TONES[o.tone] || TONES[1]);
      for (const k of ["skin", "suit", "panel", "top", "shoe", "hair", "lip", "brow", "iris", "sclera"]) U["c" + k[0].toUpperCase() + k.slice(1)].value.set(c[k]);
      U.uMid.value = c.midriff ? 1 : 0; U.uShorts.value = c.shorts ? (sexOf() === "f" ? 2 : 1) : 0; U.uCut.value.set(c.cut || 57, c.rise || 90); U.uBrief.value = c.brief || 0; U.uTwo.value = c.top2 ? 1 : 0; U.uHair.value = c.noHair ? 0 : 1; U.uFace.value = c.face === false ? 0 : 1;
      U.rSkin.value = c.skinRough ?? 0.55; U.rCloth.value = c.clothRough ?? 0.78;
      U.uTint.value = o.mode === "clay" ? 0 : 0.86;
      U.uDef.value = figure ? (root.PT_DEF ?? 1) * (figure.def || 0) : 0;
      if (figure) { figure.hair.forEach(m => m.visible = !c.noHair); figure.hairMat.color.set(c.hair); }
      GROUP_SEG.forEach((s, i) => { const cc = s ? segColor(F, s, o.mode) : [0.8, 0.77, 0.74]; U.uSeg.value[i].setRGB(cc[0], cc[1], cc[2], THREE.SRGBColorSpace); });
    }
    function rebuild() {
      F = factors(o);
      const sex = sexOf();
      if (!figure || figure.sex !== sex) {
        if (figure) { scene.remove(figure.group); figure.dispose(); }
        figure = new LIB.Body(sex, mat); scene.add(figure.group);
      }
      const sh = o.shape || {}, Pt = { ...parts(F), ...(o.parts || {}) };
      for (const [k] of SHAPE) if (k !== "overall" && k !== "muscle" && n(sh[k])) Pt[k] = clamp(Pt[k] * (1 + n(sh[k]) * 0.006), 0.7, 1.6);
      if (n(sh.muscle)) Pt.lean = clamp(Pt.lean + n(sh.muscle) * 0.009, 0.5, 1.7);
      figure.update(clamp(F.fat + (n(sh.overall) || 0) / 45, -1, 1.8), Pt, poseOf(o.posture));
      H = F.h * 100;
      figure.group.scale.setScalar(H / figure.height); figure.group.updateMatrixWorld(true);
      LMK = figure.landmarks();
      // label anchors on the body (client's right = -x), in cm
      const bp = (b, dx, dz) => { const v = toWorld(figure.bonePoint(b)); return [v.x + dx, v.y, v.z + dz]; };
      const mid = (a, b) => a.map((x, i) => (x + b[i]) / 2);
      anchors = {
        ra: mid(bp("upperarm02.R", -5, 0), bp("lowerarm01.R", -5, 0)), la: mid(bp("upperarm02.L", 5, 0), bp("lowerarm01.L", 5, 0)),
        tr: bp("spine02", 3, 12), rl: mid(bp("upperleg02.R", 0, 8), bp("lowerleg01.R", 0, 8)), ll: mid(bp("upperleg02.L", 0, 8), bp("lowerleg01.L", 0, 8)),
      };
      paint(); ui(); drawMarks();
    }
    const viewName = () => { const a = ((az % 360) + 360) % 360; if (a < 45 || a > 315) return "front"; if (a >= 135 && a <= 225) return "back"; return a > 180 ? "side-r" : "side-l"; };
    function ui() {
      el.querySelectorAll("[data-sex]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sex === sexOf())));
      el.querySelectorAll("[data-mode]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mode === o.mode)));
      el.querySelectorAll("[data-tone]").forEach(b => b.setAttribute("aria-pressed", String(Number(b.dataset.tone) === o.tone)));
      el.querySelectorAll("[data-outfit]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.outfit === o.outfit)));
      el.querySelector(".tones").style.display = o.outfit === "mannequin" ? "none" : "";
      el.querySelector("[data-lines]").setAttribute("aria-pressed", String(!!o.lines));
      el.querySelector("[data-shapebtn]").setAttribute("aria-pressed", String(!!shapeOpen)); el.querySelector(".pta-shape").hidden = !shapeOpen;
      el.querySelectorAll(".pta-shape label").forEach(l => l.hidden = !!l.dataset.only && l.dataset.only !== sexOf());
      el.querySelectorAll("[data-shape]").forEach(i => { const v = Math.round(n((o.shape || {})[i.dataset.shape]) || 0); if (document.activeElement !== i) i.value = v; i.nextElementSibling.textContent = (v > 0 ? "+" : "") + v; });
      syncViews();
      const lg = el.querySelector(".legend2"), seg = o.seg || {};
      lg.innerHTML = o.mode === "muscle" ? [["Below standard", COL.high], ["Standard", COL.ok], ["Above standard", COL.strong]].map(([t, c]) => `<span><i style="background:rgb(${c.map(v => v * 255 | 0)})"></i>${t}</span>`).join("")
        : o.mode === "fat" ? [["Low", COL.low], ["Standard", COL.ok], ["High", COL.high], ["Very high", COL.vhigh]].map(([t, c]) => `<span><i style="background:rgb(${c.map(v => v * 255 | 0)})"></i>${t}</span>`).join("") : "";
      const st = el.querySelector(".pta-stat"), bmi = n(o.weight) && n(o.height) ? n(o.weight) / (n(o.height) / 100) ** 2 : null;
      st.innerHTML = [n(o.weight) != null && `<b>${fmt(n(o.weight))}</b> kg`, n(o.pbf) != null && `<b>${fmt(n(o.pbf))}</b>% fat`, bmi && `BMI <b>${fmt(bmi)}</b>`].filter(Boolean).map(x => `<div>${x}</div>`).join("");
      labelsEl.innerHTML = o.mode === "clay" ? "" : SEGS.map(s => {
        const v = seg[s] || {}, Fs = F.f[s], c = segColor(F, s, o.mode).map(x => x * 255 | 0);
        const kg = o.mode === "muscle" ? n(v.lean) : n(v.fat), pct = o.mode === "muscle" ? (n(v.leanPct) ?? (n(v.lean) != null ? Fs.m * 100 : null)) : (n(v.fatPct) ?? (n(v.fat) != null ? Fs.f * 100 : null));
        const txt = [kg != null && fmt(kg, 2) + " kg", pct != null && fmt(pct) + "%"].filter(Boolean).join(" · ") || "—";
        return `<div class="pta-lbl" data-s="${s}" style="--c:rgb(${c})"><b>${SEG_NAME[s]}</b>${txt}</div>`;
      }).join("");
      linesEl.innerHTML = "";
    }
    let lastView = "";
    function syncViews() {
      const v = viewName(); lastView = v;
      el.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-pressed", String({ "0": "front", "-90": "side-r", "180": "back" }[b.dataset.view] === v)));
    }
    const v3 = new THREE.Vector3();
    const scr = p => { toWorld(p, v3).project(cam); return [(v3.x + 1) / 2 * box.clientWidth, (1 - v3.y) / 2 * box.clientHeight]; };
    function placeLabels() {
      const W = box.clientWidth, Hh = box.clientHeight, r = az * Math.PI / 180; let svg = "";
      labelsEl.querySelectorAll(".pta-lbl").forEach(l => {
        const a = anchors[l.dataset.s]; if (!a) return;
        const front = a[0] * Math.sin(r) + a[2] * Math.cos(r) > -3 || l.dataset.s === "tr";
        v3.set(a[0], a[1], a[2]).project(cam); const x = (v3.x + 1) / 2 * W, y = (1 - v3.y) / 2 * Hh;
        const left = x < W / 2, lw = l.offsetWidth, lh = l.offsetHeight;
        const lx = l.dataset.s === "tr" ? (left ? Math.max(8, x - lw - 70) : Math.min(W - lw - 8, x + 70)) : left ? Math.max(8, x - lw - 60) : Math.min(W - lw - 8, x + 60);
        const ly = Math.max(56, Math.min(Hh - lh - 8, y - lh / 2 + (l.dataset.s === "tr" ? 24 : 0)));
        l.style.transform = `translate(${lx}px,${ly}px)`; l.style.left = "0"; l.style.top = "0"; l.style.opacity = front ? 1 : 0.35;
        const ex = left ? lx + lw : lx, ey = ly + lh / 2;
        svg += `<line x1="${ex}" y1="${ey}" x2="${x}" y2="${y}" stroke="${l.style.getPropertyValue("--c")}" stroke-width="1.2" opacity="${front ? 0.9 : 0.3}"/><circle cx="${x}" cy="${y}" r="3" fill="${l.style.getPropertyValue("--c")}" opacity="${front ? 1 : 0.3}"/>`;
      });
      linesEl.innerHTML = svg;
    }
    // posture lines and landmarks, as in the assessment studio (level lines front and back, plumb line and side chain)
    function drawOverlay() {
      if (!LMK || !o.lines || o.mode !== "clay") { ovEl.innerHTML = ""; return; }
      const L = LMK, v = viewName(), P = scr, ext = (a, b, e) => { let [x1, y1] = P(a), [x2, y2] = P(b); if (e) { const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1; x1 -= dx / l * e; y1 -= dy / l * e; x2 += dx / l * e; y2 += dy / l * e; } return [x1, y1, x2, y2]; };
      const line = (a, b, e = 0, dash = false, col = "var(--st-mark)") => { const [x1, y1, x2, y2] = ext(a, b, e); return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="1.6" ${dash ? 'stroke-dasharray="4 4"' : ""} opacity=".9"/>`; };
      const dot = p => { const [x, y] = P(p); return `<circle cx="${x}" cy="${y}" r="4.2" fill="var(--st-surf)" stroke="var(--st-mark)" stroke-width="2"/>`; };
      const label = (p, txt, bad, dx = 10) => { const [x, y] = P(p); return `<text x="${x + dx}" y="${y - 6}" font-size="11.5" font-weight="700" font-family="Montserrat,system-ui,sans-serif" fill="${bad ? "var(--st-warn)" : "var(--st-muted)"}" ${dx < 0 ? 'text-anchor="end"' : ""} paint-order="stroke" stroke="var(--st)" stroke-width="3">${txt}</text>`; };
      const tiltDeg = (a, c) => Math.atan2(a.y - c.y, Math.abs(a.x - c.x) || 1e-6) * 180 / Math.PI;
      const plumb = base => { const top = base.clone(); top.y = figure.height * 1.04; return line(base, top, 0, true, "var(--st-coral)"); };
      let s = "";
      if (v === "front") {
        s += plumb(L.floorMid);
        [["eye", "Eyes"], ["acromion", "Shoulders"], ["asis", "Hips"], ["kneeFront", "Knees"], ["ankleFront", "Ankles"]].forEach(([k, nm]) => {
          const [l, r] = L[k]; s += line(r, l, 22); const d = tiltDeg(l, r);
          s += label(l, `${nm} ${Math.abs(d).toFixed(1)}°${Math.abs(d) > 0.4 ? (d > 0 ? " L up" : " R up") : ""}`, Math.abs(d) > 1.5, 26);
        });
        [0, 1].forEach(i => { s += line(L.hipJ[i], L.kneeJ[i]) + line(L.kneeJ[i], L.ankleJ[i]); });
        ["headTop", "chin"].forEach(k => s += dot(L[k]));
        ["eye", "acromion", "elbow", "wrist", "asis", "kneeFront", "ankleFront"].forEach(k => L[k].forEach(p => s += dot(p)));
      } else if (v === "back") {
        s += plumb(L.floorMid);
        [["acromion", "Shoulders"], ["scapula", "Shoulder blades"], ["psis", "Pelvis"], ["kneeBack", "Knee creases"]].forEach(([k, nm]) => {
          const [l, r] = L[k]; s += line(l, r, 22); const d = tiltDeg(l, r); s += label(r, `${nm} ${Math.abs(d).toFixed(1)}°`, Math.abs(d) > 1.5, 26);
        });
        s += `<polyline points="${L.spine.map(P).map(p => p.join(",")).join(" ")}" fill="none" stroke="var(--st-mark)" stroke-width="2"/>`;
        L.spine.forEach(p => s += dot(p));
        [0, 1].forEach(i => { s += line(L.calfBack[i], L.heel[i]); });
        ["acromion", "scapula", "psis", "glutealFold", "kneeBack", "calfBack", "heel"].forEach(k => L[k].forEach(p => s += dot(p)));
      } else {
        const i = v === "side-r" ? 1 : 0, dir = v === "side-r" ? 1 : -1;
        const base = L.ankleSide[i].clone(); base.z += 1.5; base.y = 0;
        s += plumb(base);
        const chain = [L.ear[i], L.shoulderSide[i], L.troch[i], L.kneeSide[i], L.ankleSide[i]];
        s += `<polyline points="${chain.map(P).map(p => p.join(",")).join(" ")}" fill="none" stroke="var(--st-mark)" stroke-width="2"/>`;
        s += line(L.asis[i], L.psis[i], 10);
        chain.forEach(p => s += dot(p)); [L.asis[i], L.psis[i], L.c7, L.chin].forEach(p => s += dot(p));
        [[L.ear[i], "Ear"], [L.shoulderSide[i], "Shoulder"], [L.troch[i], "Hip"], [L.kneeSide[i], "Knee"]].forEach(([p, nm]) => s += label(p, nm, false, 14 * dir));
      }
      ovEl.innerHTML = s;
    }
    function loop() {
      if (dead) return;
      raf = requestAnimationFrame(loop);
      if (Math.abs(azTarget - az) > 0.05) az += (azTarget - az) * 0.14; else az = azTarget;
      frame(); renderer.render(scene, cam); placeLabels(); drawOverlay();
      if (viewName() !== lastView) syncViews();
    }
    // interaction: drag to turn, wheel / pinch to zoom, drag up and down to look along the body when zoomed, double-click to reset
    const pts = new Map(); let lastPinch = 0;
    canvas.addEventListener("pointerdown", e => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); });
    canvas.addEventListener("pointermove", e => {
      if (!pts.has(e.pointerId)) return;
      const [px, py] = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) { az = azTarget = az - (e.clientX - px) * 0.5; if (zoom > 1) panY = clamp(panY + (e.clientY - py) * 0.4 / zoom, -80, 80); }
      else if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (lastPinch) zoom = clamp(zoom * d / lastPinch, 1, 2.6); lastPinch = d; }
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) lastPinch = 0; };
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", e => { e.preventDefault(); zoom = clamp(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08), 1, 2.6); if (zoom === 1) panY = 0; }, { passive: false });
    canvas.addEventListener("dblclick", () => { zoom = 1; panY = 0; });
    el.addEventListener("input", e => {
      const i = e.target.closest && e.target.closest("[data-shape]"); if (!i) return;
      o.shape = { ...(o.shape || {}), [i.dataset.shape]: Number(i.value) }; rebuild();
      clearTimeout(shapeT); shapeT = setTimeout(() => o.onShape && o.onShape({ ...o.shape }), 250);
    });
    el.addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b || !el.contains(b)) return;
      if (b.dataset.sex) { o.sex = b.dataset.sex; rebuild(); o.onSex && o.onSex(o.sex); }
      else if (b.dataset.mode) { o.mode = b.dataset.mode; paint(); ui(); }
      else if (b.dataset.tone != null) { o.tone = Number(b.dataset.tone); store.set("pta-tone", o.tone); paint(); ui(); }
      else if (b.dataset.outfit) { o.outfit = b.dataset.outfit; store.set("pta-outfit", o.outfit); paint(); ui(); }
      else if (b.dataset.shapebtn) { shapeOpen = !shapeOpen; ui(); }
      else if (b.dataset.shapereset) { o.shape = {}; rebuild(); o.onShape && o.onShape({}); }
      else if (b.dataset.lines) { o.lines = !o.lines; store.set("pta-lines", o.lines ? "1" : "0"); ui(); }
      else if (b.dataset.view != null) { let d = Number(b.dataset.view) - (((az % 360) + 360) % 360); if (d > 180) d -= 360; if (d < -180) d += 360; azTarget = az + d; }
    });
    const ro = new ResizeObserver(() => frame()); ro.observe(box);
    rebuild(); loop();
    return {
      update(next) {
        const shape = x => JSON.stringify({ ...x, marks: 0, onSex: 0, onShape: 0 });
        const before = shape(o); o = { ...o, ...next };
        if (next && next.skin != null && next.tone == null) o.tone = toneOf(next.skin);
        if (shape(o) !== before) rebuild(); else drawMarks();
      },
      snapshot() { renderer.render(scene, cam); return canvas.toDataURL("image/png"); },
      destroy() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); figure && figure.dispose(); mat.dispose(); gridTex.dispose(); renderer.dispose(); el.innerHTML = ""; },
    };
  }

  const api = { mount, factors, parts, SEG_NAME };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PTAvatar = api;
})(typeof window !== "undefined" ? window : globalThis);
