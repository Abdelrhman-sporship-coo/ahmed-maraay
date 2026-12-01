/* PT+ 3D body avatar.
   A realistic human body (MakeHuman base mesh, rig, weights and targets, CC0 1.0) shaped by
   InBody numbers: height, weight, body fat and segmental lean and fat per arm, leg and trunk.
   One mesh serves both sexes: the man is the woman's mesh plus a "male" morph with his own bone layout.
   Shape comes from morph targets (fat, belly, shoulders, bust, arms, waist, hips, thighs, calves).

   Usage:  const v = await PTAvatar.mount(el, { sex: "m", height: 178, weight: 82, pbf: 18, seg: {...}, marks: [...] });
           v.update({ sex: "f" });  v.destroy();
   seg   = { ra, la, tr, rl, ll } each { lean, leanPct, fat, fatPct }  (ra = client's right arm)
   marks = [{ r: "head"|"upper"|"lower"|"shoulders"|"pelvis"|"knees"|"feet", side: "L"|"R", s: 1..3, c: "#hex" }]
           or [{ p: [x, y, z], ... }] in body units (feet at 0, top of head at 1, client's right = -x) */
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
    if (pbf != null) fat = (pbf - R.pbf) / (sex === "m" ? 12 : 13);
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
      // muscle build: an athletic base, more with more lean mass; leanness shows the definition
      muscle: clamp(0.85 + (avg(armM, legM) * 0.5 + A.tr.m * 0.5 - 1) * 1.2 - Math.max(0, F.fat) * 0.6, 0, 1.15),
      cut: clamp(0.45 - F.fat * 0.7, 0, 1),
    };
    for (const k in P) if (k !== "muscle" && k !== "cut") P[k] = clamp(P[k], 0.82, 1.4);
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
      const m = new THREE.MeshPhysicalMaterial({ roughness: 0.6, metalness: 0, clearcoat: 0.12, clearcoatRoughness: 0.55, sheen: 0.25, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xffe8dc) });
      const col = k => new THREE.Color(c[k] || "#888");
      const U = {
        cSkin: { value: col("skin") }, cSuit: { value: col("suit") }, cPanel: { value: col("panel") }, cTop: { value: col("top") },
        cShoe: { value: col("shoe") }, cHair: { value: col("hair") }, cLip: { value: col("lip") }, cBrow: { value: col("brow") },
        cIris: { value: col("iris") }, cSclera: { value: col("sclera") },
        uMid: { value: 0 }, uTwo: { value: 0 }, uShorts: { value: c.shorts ? 1 : 0 }, uHair: { value: 1 }, uFace: { value: c.face === false ? 0 : 1 }, uShoe: { value: c.barefoot ? 0 : 1 }, uDef: { value: 0 }, uBrief: { value: c.brief || 0 },
        uCut: { value: new THREE.Vector2(c.cut || 57, c.rise || 90) },
        uTint: { value: 0 }, uSeg: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Color(0xc7c2bd)) },
        rSkin: { value: 0.52 }, rCloth: { value: 0.8 },
      };
      m.userData.U = U;
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nattribute vec4 fA; attribute vec4 fB; attribute vec3 sA; attribute vec3 sB; varying vec4 vA; varying vec4 vB; varying vec3 vSA; varying vec3 vSB; varying float vY; varying float vX; varying vec3 vP;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvA = fA; vB = fB; vSA = sA; vSB = sB; vY = position.y; vX = position.x; vP = position;");
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", `#include <common>
varying vec4 vA; varying vec4 vB; varying vec3 vSA; varying vec3 vSB; varying float vY; varying float vX; varying vec3 vP;
uniform float uDef;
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
  return h * smoothstep(7.0, 11.0, p.z);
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
if (uShorts > 0.5) { suit *= edge(vY - uCut.x - uBrief * abs(vX), 0.0) * (1.0 - edge(vY - uCut.y, 0.0)); panel *= suit; }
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
vec4 diffuseColor = vec4( base, opacity );`)
          .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nif (uDef > 0.0) { const float e = 0.15; vec2 gr = vec2(defH(vP + vec3(e, 0.0, 0.0)) - defH(vP - vec3(e, 0.0, 0.0)), defH(vP + vec3(0.0, e, 0.0)) - defH(vP - vec3(0.0, e, 0.0))) * (uDef / (2.0 * e)); vec3 px = dFdx(vP), py = dFdy(vP); vec2 dh = vec2(dot(gr, px.xy) / max(length(px), 1e-4), dot(gr, py.xy) / max(length(py), 1e-4)); normal = bumpN(-vViewPosition, normal, dh, faceDirection); }")
          .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(rSkin, rCloth, clothAmt);");
      };
      m.customProgramCacheKey = () => "ptbody-v1";
      return m;
    }

    /* standing rest pose: arms by the sides, legs under the hips (the source mesh is in an A-pose) */
    const SIDE = { L: 1, R: -1 };
    function restDirs(arms) {
      const d = {};
      for (const s of "LR") {
        const sd = SIDE[s], a = (9 + arms) * DEG;
        const up = new THREE.Vector3(sd * Math.sin(a), -Math.cos(a), -0.04).normalize();
        d["upperarm01." + s] = up; d["upperarm02." + s] = up;
        const lo = new THREE.Vector3(sd * Math.sin(a - 4 * DEG), -1, 0.1).normalize();
        d["lowerarm01." + s] = lo; d["lowerarm02." + s] = lo; d["wrist." + s] = new THREE.Vector3(sd * 0.06, -1, 0.06).normalize();
        d["upperleg01." + s] = new THREE.Vector3(sd * 0.045, -1, 0).normalize(); d["upperleg02." + s] = d["upperleg01." + s];
        d["lowerleg01." + s] = new THREE.Vector3(sd * 0.012, -1, -0.025).normalize(); d["lowerleg02." + s] = d["lowerleg01." + s];
        d["foot." + s] = "keep";
      }
      return d;
    }

    class Body {
      constructor(sex, mat) {
        this.sex = sex === "f" ? "f" : "m";
        const R = RIG[this.sex];
        this.HEAD = ORDER.map(b => V3(R.heads[b])); this.TAIL = ORDER.map(b => V3(R.tails[b]));
        this.BIND = ORDER.map((b, i) => this.TAIL[i].clone().sub(this.HEAD[i]).normalize());
        this.mesh = new THREE.SkinnedMesh(g, mat);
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
            const o = man ? (0.35 + 1.25 * sm(148, 158, y)) * (1 - 0.55 * sm(5, 10, Pp[i * 3 + 2])) * Math.min(1, Math.max(0, Fb[i * 4 + 2] - 0.05) / 0.9) : 0.42 * Math.min(1, Math.max(0, Fb[i * 4 + 2] - 0.05) / 1.6);
            pos.push(...[0, 1, 2].map(k => Pp[i * 3 + k] + (D ? D[i * 3 + k] : 0) + Nn[i * 3 + k] * o - h0.getComponent(k)));
          }
          return map.get(i);
        };
        for (let t = 0; t < idx.length; t += 3) { const a = idx[t], b = idx[t + 1], c = idx[t + 2]; if (ok(a) && ok(b) && ok(c)) tri.push(vid(a), vid(b), vid(c)); }
        const hg = new THREE.BufferGeometry(); hg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); hg.setIndex(tri); hg.computeVertexNormals();
        this.hairMat = new THREE.MeshStandardMaterial({ color: man ? "#3A281D" : "#2E1F18", roughness: 0.75, metalness: 0 });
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
      // fat: overall softness (-1..1.8); Pt: part sizes (1 = average)
      update(fat, Pt) {
        const I = this.mesh.morphTargetInfluences, M = MORPH, man = this.sex === "m";
        I.fill(0); if (man && M.male != null) I[M.male] = 1;
        I[M.fatUp] = clamp(fat, 0, 1.7); I[M.fatDown] = clamp(-fat / (man ? 0.6 : 0.35), 0, 1); I[M.belly] = clamp((fat - (man ? 0.15 : 0.35)) * (man ? 1 : 0.8), 0, man ? 1.1 : 0.8);
        const cal = X.cal || {};
        for (const k of ["shoulders", "bust", "arms", "waist", "hips", "thighs", "calves"]) {
          const v = Pt[k] ?? 1, c = cal[k] || { up: 0.15, down: 0.15 };
          if (v > 1) I[M[k + "Up"]] = clamp((v - 1) / c.up, 0, 2); else if (v < 1) I[M[k + "Down"]] = clamp((1 - v) / c.down, 0, 2);
        }
        // extra weight goes where each sex usually carries it: his belly and waist, her hips and thighs
        const ex = Math.max(0, fat - 0.5);
        const more = (k, ww) => { if (!I[M[k + "Down"]]) I[M[k + "Up"]] = Math.min(2.2, I[M[k + "Up"]] + ww); };
        if (man) { more("waist", ex * 0.9); more("arms", ex * 0.25); more("thighs", ex * 0.2); I[M.belly] = Math.min(1.4, I[M.belly] + ex * 0.5); }
        else { more("waist", ex * 0.7); more("hips", ex * 0.6); more("thighs", ex * 0.4); more("arms", ex * 0.35); more("bust", ex * 0.35); more("calves", ex * 0.25); I[M.belly] = Math.min(1.1, I[M.belly] + ex * 0.3); }
        // his build blends MakeHuman's "max muscle, average weight" and "max muscle, min weight" by leanness
        if (man && M.mHipFix != null) I[M.mHipFix] = 0.4;
        const fm = M[man ? "mFaceM" : "mFaceF"]; if (fm != null) I[fm] = 1;   // smooth mannequin face
        if (man && M.mMuscle != null) { const mu = clamp(Pt.muscle ?? 0.6, 0, 1.1), cut = clamp(Pt.cut ?? 0.4, 0, 1); I[M.mMuscle] = (mu - 0.85) * 1.2; I[M.mLean] = cut * 0.5 * clamp(mu, 0.2, 1); }   // his base mesh is already athletic
        const armOut = clamp(fat, 0, 1.3) * 5 + Math.max(0, (Pt.hips ?? 1) - 1) * 18 + Math.max(0, (Pt.arms ?? 1) - 1) * 12 + Math.max(0, (Pt.waist ?? 1) - 1) * 10 + (man ? 1.5 : 0);
        this.pose({}, restDirs(armOut));
        this.bones[0].position.copy(this.HEAD[0]);
        this.mesh.updateMatrixWorld(true);
        const v = new THREE.Vector3(); let low = Infinity;
        for (const i of (X.sole || [])) { this.mesh.getVertexPosition(i, v); low = Math.min(low, v.y); }
        this.inner.position.y = isFinite(low) ? -low : 0;
        this.mesh.getVertexPosition(top, v); this.height = v.y + this.inner.position.y;
      }
      // a surface point on the posed body, in this.group space
      point(i, out = new THREE.Vector3()) { this.mesh.getVertexPosition(i, out); out.y += this.inner.position.y; return out; }
      bonePoint(b, out = new THREE.Vector3()) { this.bones[BI[b]].getWorldPosition(out); return this.group.worldToLocal(out); }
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
  // realistic look: skin, athletic outfit (shorts for him, the full set for her), white trainers
  // mannequin look: smooth face without features, bare feet; briefs for him, the athletic set for her
  const SKIN = { dark: "#5E3B27", tan: "#B98563", light: "#E2BBA0" };
  const LOOK = {
    m: { shorts: 1, cut: 72, brief: 1.1, rise: 93, face: false, barefoot: 1, skin: SKIN.tan, suit: "#283A6B", panel: "#283A6B", top: "#283A6B", shoe: "#ECECEC", hair: "#2A1D15", lip: "#A86E60", brow: "#2A1E18", iris: "#3E2B20", sclera: "#EFEBE6" },
    f: { face: false, barefoot: 1, skin: SKIN.tan, suit: "#1F2229", panel: "#2E323C", top: "#1F2229", shoe: "#ECECEC", hair: "#2E1F18", lip: "#B5705F", brow: "#33241C", iris: "#45302A", sclera: "#F2EEE8" },
  };

  /* ---------- viewer ---------- */
  const fmt = (v, d = 1) => v == null ? "—" : (Math.round(v * 10 ** d) / 10 ** d).toString();

  const CSS = `
  .pta{position:relative;width:100%;aspect-ratio:4/5;max-height:640px;min-height:360px;border-radius:18px;overflow:hidden;
    background:radial-gradient(120% 80% at 50% 30%,color-mix(in srgb,var(--surface,#1b1b1b) 70%,#fff 6%),var(--bg,#0e0e0e) 75%);border:1px solid var(--line,rgba(127,127,127,.25));touch-action:none;user-select:none}
  .pta canvas{display:block;width:100%;height:100%;cursor:grab}.pta canvas:active{cursor:grabbing}
  .pta .bar{position:absolute;left:10px;right:10px;top:10px;display:flex;flex-wrap:wrap;gap:6px;justify-content:space-between;pointer-events:none}
  .pta .grp{display:flex;gap:2px;padding:3px;border-radius:999px;background:color-mix(in srgb,var(--bg,#000) 70%,transparent);backdrop-filter:blur(8px);pointer-events:auto;border:1px solid var(--line,rgba(127,127,127,.25))}
  .pta .grp button{all:unset;cursor:pointer;font:600 12px/1 system-ui,sans-serif;padding:7px 11px;border-radius:999px;color:var(--muted,#aaa)}
  .pta .grp button[aria-pressed=true]{background:var(--accent,#d6303a);color:var(--accent-ink,#fff)}
  .pta .tones{position:absolute;right:10px;bottom:10px}
  .pta .tone button{padding:5px}.pta .tone i{display:block;width:16px;height:16px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(255,255,255,.25)}
  .pta .tone button[aria-pressed=true]{background:transparent;box-shadow:0 0 0 2px var(--accent,#d6303a)}
  .pta .views{position:absolute;bottom:10px;left:10px}
  .pta .lbl{position:absolute;pointer-events:none;font:600 11px/1.25 system-ui,sans-serif;color:var(--ink,var(--text,#eee));background:color-mix(in srgb,var(--bg,#000) 78%,transparent);
    border:1px solid var(--line,rgba(127,127,127,.3));border-left:3px solid var(--c);padding:5px 8px;border-radius:8px;white-space:nowrap;backdrop-filter:blur(6px);transition:opacity .2s}
  .pta .lbl b{display:block;font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted,#aaa);font-weight:700}
  .pta svg.lines{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .pta .legend2{position:absolute;left:10px;bottom:52px;display:flex;flex-direction:column;gap:4px;font:600 11px system-ui,sans-serif;color:var(--muted,#aaa);pointer-events:none}
  .pta .legend2 i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:-1px}
  .pta .stat{position:absolute;right:12px;bottom:52px;text-align:right;font:600 11px/1.5 system-ui,sans-serif;color:var(--muted,#aaa);pointer-events:none}
  .pta .stat b{display:inline;color:var(--ink,var(--text,#eee));font-size:15px}.pta .stat div{white-space:nowrap}
  .pta .load{position:absolute;inset:0;display:grid;place-items:center;font:600 13px system-ui,sans-serif;color:var(--muted,#aaa)}
  @media (max-width:520px){.pta .lbl{font-size:10px;padding:4px 6px}.pta .legend2,.pta .stat{bottom:50px}}`;
  function injectCss() { if (document.getElementById("pta-css")) return; const s = document.createElement("style"); s.id = "pta-css"; s.textContent = CSS; document.head.appendChild(s); }

  async function mount(el, opts) {
    injectCss();
    el.classList.add("pta");
    el.innerHTML = `<div class="load">Building 3D body…</div>`;
    const LIB = await loadLib(), THREE = LIB.THREE;
    let skin0 = "tan"; try { skin0 = localStorage.getItem("pta-skin") || "tan"; } catch (e) {}
    let o = { mode: "clay", skin: skin0, ...opts };
    el.innerHTML = `<canvas aria-label="3D body model. Drag to turn it."></canvas><svg class="lines"></svg>
      <div class="bar"><div class="grp sex"><button data-sex="m">Male</button><button data-sex="f">Female</button></div>
        <div class="grp mode"><button data-mode="clay">Body</button><button data-mode="muscle">Muscle</button><button data-mode="fat">Fat</button></div></div>
      <div class="legend2"></div><div class="stat"></div><div class="labels"></div>
<div class="grp tone tones">${Object.entries(SKIN).map(([k, c]) => `<button data-skin="${k}" aria-label="${k} skin" title="${k} skin"><i style="background:${c}"></i></button>`).join("")}</div>
      <div class="grp views"><button data-view="0">Front</button><button data-view="90">Side</button><button data-view="180">Back</button></div>`;
    const canvas = el.querySelector("canvas"), linesEl = el.querySelector("svg.lines"), labelsEl = el.querySelector(".labels");
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
    scene.add(new THREE.HemisphereLight(0xfbf8ff, 0x5a524c, 1.7));
    const key = new THREE.DirectionalLight(0xfff6ee, 1.9); key.position.set(-0.9, 2.0, 2.8); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -0.7, right: 0.7, top: 1.2, bottom: -0.2, near: 0.5, far: 6 }); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.01;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xeef2ff, 1.1); fill.position.set(1.6, 1.0, 2.2); scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 1.1); rim.position.set(0.5, 1.8, -2.5); scene.add(rim);
    const rim2 = new THREE.DirectionalLight(0xffe7d6, 0.9); rim2.position.set(-1.8, 0.8, -1.5); scene.add(rim2);
    // floor: soft contact shadow + accent ring
    const accent = getComputedStyle(el).getPropertyValue("--accent").trim() || "#d6303a";
    const tex = (() => { const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"); const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      gr.addColorStop(0, "rgba(0,0,0,.55)"); gr.addColorStop(0.45, "rgba(0,0,0,.25)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); return new THREE.CanvasTexture(c); })();
    const shadowDisc = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.55), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    shadowDisc.rotation.x = -Math.PI / 2; shadowDisc.position.y = 0.001; scene.add(shadowDisc);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.305, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(accent), transparent: true, opacity: 0.85 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.0015; scene.add(ring);
    const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.322, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(accent), transparent: true, opacity: 0.3 }));
    ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.0015; scene.add(ring2);
    const recv = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.ShadowMaterial({ opacity: 0.22 })); recv.rotation.x = -Math.PI / 2; recv.receiveShadow = true; scene.add(recv);

    const body = new THREE.Group(); scene.add(body);
    const mats = { m: LIB.material(LOOK.m), f: LIB.material(LOOK.f) };
    let figure = null, F = null, anchors = {};
    const markGroup = new THREE.Group(); body.add(markGroup);
    const sexOf = () => o.sex === "f" ? "f" : "m";

    // a posture mark sits on a skin point of the posed body; marks given as p use body units directly
    function markPos(m, out) {
      const L = m.r && LIB.LM[m.r];
      if (L && figure) {
        const list = Array.isArray(L) ? L : L[m.side];
        if (list) { figure.point(list[0], out).applyMatrix4(figure.group.matrix); out.z += 0.004; return out; }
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
        const col = new THREE.Color(m.c || "#e0a82e"), r = 0.007 + 0.0025 * (m.s || 1);
        const dot = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshBasicMaterial({ color: col }));
        const halo = new THREE.Mesh(new THREE.SphereGeometry(r * 2.1, 20, 14), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.28, depthWrite: false }));
        dot.position.copy(at); halo.position.copy(at); markGroup.add(halo, dot);
      }
    }
    let rotY = 0.35, rotTarget = rotY, tilt = 0.06, zoom = 1, auto = true, raf = 0, dead = false;

    function frame() {
      const w = el.clientWidth || 400, h = el.clientHeight || 500;
      renderer.setSize(w, h, false); cam.aspect = w / h;
      const fit = Math.max(0.66 / (2 * Math.tan(cam.fov * Math.PI / 360) * cam.aspect), 1.3 / (2 * Math.tan(cam.fov * Math.PI / 360)));
      const dist = fit * 1.05 / zoom;
      const ty = 0.45 + (1 - 1 / zoom) * 0.3;
      cam.position.set(0, ty + Math.sin(tilt) * dist, Math.cos(tilt) * dist); cam.lookAt(0, ty, 0); cam.updateProjectionMatrix();
    }
    function paint() {
      const U = mats[sexOf()].userData.U;
      U.uTint.value = o.mode === "clay" ? 0 : 0.86;
      U.cSkin.value.set(SKIN[o.skin] || SKIN.tan);
      const Pt = parts(F); U.uDef.value = sexOf() === "m" ? 0.7 * clamp(Pt.muscle, 0, 1) * Math.min(1, Pt.cut * 1.6) : 0;
      GROUP_SEG.forEach((s, i) => { const c = s ? segColor(F, s, o.mode) : [0.8, 0.77, 0.74]; U.uSeg.value[i].setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); });
    }
    function rebuild() {
      F = factors(o);
      const sex = sexOf();
      if (!figure || figure.sex !== sex) {
        if (figure) { body.remove(figure.group); figure.dispose(); }
        figure = new LIB.Body(sex, mats[sex]); body.add(figure.group);
      }
      figure.update(F.fat, { ...parts(F), ...(o.parts || {}) });
      figure.group.scale.setScalar(1 / figure.height); body.updateMatrixWorld(true);   // keeps skin points and bone points consistent
      // label anchors on the body (client's right = -x), in body units
      const bp = (b, dx, dz) => { const v = figure.bonePoint(b).applyMatrix4(figure.group.matrix); return [v.x + dx, v.y, v.z + dz]; };
      const mid = (a, b) => a.map((x, i) => (x + b[i]) / 2);
      anchors = {
        ra: mid(bp("upperarm02.R", -0.03, 0), bp("lowerarm01.R", -0.03, 0)), la: mid(bp("upperarm02.L", 0.03, 0), bp("lowerarm01.L", 0.03, 0)),
        tr: bp("spine02", 0.02, 0.07), rl: mid(bp("upperleg02.R", 0, 0.05), bp("lowerleg01.R", 0, 0.05)), ll: mid(bp("upperleg02.L", 0, 0.05), bp("lowerleg01.L", 0, 0.05)),
      };
      paint(); ui(); drawMarks();
    }
    function ui() {
      el.querySelectorAll("[data-sex]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sex === sexOf())));
      el.querySelectorAll("[data-mode]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mode === o.mode)));
      el.querySelectorAll("[data-skin]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.skin === (SKIN[o.skin] ? o.skin : "tan"))));
      const lg = el.querySelector(".legend2"), seg = o.seg || {};
      lg.innerHTML = o.mode === "muscle" ? [["Below standard", COL.high], ["Standard", COL.ok], ["Above standard", COL.strong]].map(([t, c]) => `<span><i style="background:rgb(${c.map(v => v * 255 | 0)})"></i>${t}</span>`).join("")
        : o.mode === "fat" ? [["Low", COL.low], ["Standard", COL.ok], ["High", COL.high], ["Very high", COL.vhigh]].map(([t, c]) => `<span><i style="background:rgb(${c.map(v => v * 255 | 0)})"></i>${t}</span>`).join("") : "";
      const st = el.querySelector(".stat"), bmi = n(o.weight) && n(o.height) ? n(o.weight) / (n(o.height) / 100) ** 2 : null;
      st.innerHTML = [n(o.weight) != null && `<b>${fmt(n(o.weight))}</b> kg`, n(o.pbf) != null && `<b>${fmt(n(o.pbf))}</b>% fat`, bmi && `BMI <b>${fmt(bmi)}</b>`].filter(Boolean).map(x => `<div>${x}</div>`).join("");
      labelsEl.innerHTML = o.mode === "clay" ? "" : SEGS.map(s => {
        const v = seg[s] || {}, Fs = F.f[s], c = segColor(F, s, o.mode).map(x => x * 255 | 0);
        const kg = o.mode === "muscle" ? n(v.lean) : n(v.fat), pct = o.mode === "muscle" ? (n(v.leanPct) ?? (n(v.lean) != null ? Fs.m * 100 : null)) : (n(v.fatPct) ?? (n(v.fat) != null ? Fs.f * 100 : null));
        const txt = [kg != null && fmt(kg, 2) + " kg", pct != null && fmt(pct) + "%"].filter(Boolean).join(" · ") || "—";
        return `<div class="lbl" data-s="${s}" style="--c:rgb(${c})"><b>${SEG_NAME[s]}</b>${txt}</div>`;
      }).join("");
      linesEl.innerHTML = "";
    }
    const v3 = new THREE.Vector3();
    function placeLabels() {
      const W = el.clientWidth, H = el.clientHeight; let svg = "";
      labelsEl.querySelectorAll(".lbl").forEach(l => {
        const a = anchors[l.dataset.s]; if (!a) return; v3.set(a[0], a[1], a[2]).applyMatrix4(body.matrixWorld);
        const front = Math.cos(rotY) * a[2] - Math.sin(rotY) * a[0] > -0.02 || l.dataset.s === "tr";
        v3.project(cam); const x = (v3.x + 1) / 2 * W, y = (1 - v3.y) / 2 * H;
        const left = x < W / 2, lw = l.offsetWidth, lh = l.offsetHeight;
        const lx = l.dataset.s === "tr" ? (left ? Math.max(8, x - lw - 70) : Math.min(W - lw - 8, x + 70)) : left ? Math.max(8, x - lw - 60) : Math.min(W - lw - 8, x + 60);
        const ly = Math.max(52, Math.min(H - lh - 56, y - lh / 2 + (l.dataset.s === "tr" ? 24 : 0)));
        l.style.transform = `translate(${lx}px,${ly}px)`; l.style.left = "0"; l.style.top = "0"; l.style.opacity = front ? 1 : 0.35;
        const ex = left ? lx + lw : lx, ey = ly + lh / 2;
        svg += `<line x1="${ex}" y1="${ey}" x2="${x}" y2="${y}" stroke="${l.style.getPropertyValue("--c")}" stroke-width="1.2" opacity="${front ? 0.9 : 0.3}"/><circle cx="${x}" cy="${y}" r="3" fill="${l.style.getPropertyValue("--c")}" opacity="${front ? 1 : 0.3}"/>`;
      });
      linesEl.innerHTML = svg;
    }
    function loop() {
      if (dead) return;
      raf = requestAnimationFrame(loop);
      if (auto) rotTarget += 0.004;
      rotY += (rotTarget - rotY) * 0.16;
      body.rotation.y = rotY; body.updateMatrixWorld();
      frame(); renderer.render(scene, cam); placeLabels();
    }
    // interaction: drag to turn, wheel / pinch to zoom, double-click to reset
    const pts = new Map(); let lastPinch = 0;
    canvas.addEventListener("pointerdown", e => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); auto = false; });
    canvas.addEventListener("pointermove", e => {
      if (!pts.has(e.pointerId)) return;
      const [px, py] = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) { rotTarget += (e.clientX - px) * 0.011; tilt = clamp(tilt + (e.clientY - py) * 0.004, -0.25, 0.6); }
      else if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (lastPinch) zoom = clamp(zoom * d / lastPinch, 1, 2.6); lastPinch = d; }
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) lastPinch = 0; };
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", e => { e.preventDefault(); zoom = clamp(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08), 1, 2.6); auto = false; }, { passive: false });
    canvas.addEventListener("dblclick", () => { zoom = 1; tilt = 0.06; rotTarget = Math.round(rotTarget / (2 * Math.PI)) * 2 * Math.PI; });
    el.addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b || !el.contains(b)) return;
      if (b.dataset.sex) { o.sex = b.dataset.sex; rebuild(); o.onSex && o.onSex(o.sex); }
      else if (b.dataset.mode) { o.mode = b.dataset.mode; paint(); ui(); }
      else if (b.dataset.skin) { o.skin = b.dataset.skin; try { localStorage.setItem("pta-skin", o.skin); } catch (e) {} paint(); ui(); }
      else if (b.dataset.view != null) { auto = false; const t = Number(b.dataset.view) * Math.PI / 180, base = Math.round(rotTarget / (2 * Math.PI)) * 2 * Math.PI; rotTarget = base - t; }
    });
    const ro = new ResizeObserver(() => frame()); ro.observe(el);
    rebuild(); loop();
    return {
      update(next) {
        const shape = x => JSON.stringify({ ...x, marks: 0, onSex: 0 });
        const before = shape(o); o = { ...o, ...next };
        if (shape(o) !== before) rebuild(); else drawMarks();
      },
      snapshot() { renderer.render(scene, cam); return canvas.toDataURL("image/png"); },
      destroy() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); figure && figure.dispose(); mats.m.dispose(); mats.f.dispose(); renderer.dispose(); el.innerHTML = ""; },
    };
  }

  const api = { mount, factors, parts, SEG_NAME };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PTAvatar = api;
})(typeof window !== "undefined" ? window : globalThis);
