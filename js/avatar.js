/* PT+ 3D body avatar.
   Builds a smooth, sculpted body from InBody numbers (height, weight, body fat,
   segmental lean and fat per arm, leg and trunk) and shows it with Three.js.
   The body is a signed distance field made of tapered capsules and ellipsoids,
   blended with a smooth union and meshed with surface nets, so every number
   changes the shape continuously (no fixed models, no morph targets).

   Usage:  const v = await PTAvatar.mount(el, { sex: "m", height: 178, weight: 82, pbf: 18, seg: {...} });
           v.update({ sex: "f" });  v.destroy();
   seg = { ra, la, tr, rl, ll } each { lean, leanPct, fat, fatPct }  (ra = client's right arm) */
(function (root) {
  "use strict";
  const THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js";
  const SEGS = ["ra", "la", "tr", "rl", "ll"];
  const SEG_NAME = { ra: "Right arm", la: "Left arm", tr: "Trunk", rl: "Right leg", ll: "Left leg" };
  // group ids used for colouring: 0 head/neck, 1 trunk, 2 right arm, 3 left arm, 4 right leg, 5 left leg
  const GROUP_SEG = [null, "tr", "ra", "la", "rl", "ll"];

  /* ---------- body model: numbers -> shape factors ---------- */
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
      const L = R.lean[kind] / 1.06, F = R.fat[kind] / 0.92;
      out[s] = { m, f, g: clamp(Math.sqrt((m * L + f * F) / (L + F)), 0.75, 1.75) };
    }
    return { sex, h, f: out };
  }

  /* ---------- primitives ---------- */
  // c: tapered capsule a->b radii r1,r2 ; e: ellipsoid centre c radii r ; k: blend radius ; g: colour group
  function bodyParts(F) {
    // Proportions in units of standing height (feet at 0, top of head at 1), from adult anthropometric averages.
    const P = [], fe = F.sex === "f", A = F.f;
    const cap = (a, b, r1, r2, g, k) => P.push({ t: 0, a, b, r1, r2, g, k });
    const ell = (c, r, g, k) => P.push({ t: 1, c, r, g, k });
    const mir = (fn) => { fn(-1, 2, "ra", 4, "rl"); fn(1, 3, "la", 5, "ll"); };   // client's right side is -x (front view, facing +z)
    const T = A.tr;
    const def = s => clamp(1.3 - 0.4 * A[s].f, 0.2, 1) * clamp((A[s].m - 0.7) * 1.7, 0.15, 1.5);   // visible muscle definition
    const soft = s => 0.02 + 0.012 * clamp(A[s].f - 1, 0, 2.5);                                     // fatter = softer blends
    const belly = clamp(T.f - 1, -0.6, 3.5), bp = Math.max(0, belly);

    /* head, neck, shoulders slope */
    const hs = fe ? 0.95 : 1;
    ell([0, 0.946, -0.004], [0.043 * hs, 0.05 * hs, 0.052 * hs], 0, 0.02);                    // cranium
    ell([0, 0.913, 0.012], [0.034 * hs, 0.041 * hs, 0.041 * hs], 0, 0.03);                    // face
    ell([0, 0.884, 0.022 * hs], [0.017 * hs, 0.012, 0.016], 0, 0.022);                         // chin
    ell([0, 0.918, 0.05 * hs], [0.0065, 0.013, 0.009], 0, 0.014);                              // nose
    ell([0, 0.935, 0.041 * hs], [0.031 * hs, 0.01, 0.01], 0, 0.016);                           // brow
    mir(sx => ell([sx * 0.043 * hs, 0.922, -0.002], [0.007, 0.015, 0.011], 0, 0.008));         // ears
    if (fe) { ell([0, 0.952, -0.012], [0.046, 0.05, 0.054], 0, 0.012); ell([0, 0.935, -0.062], [0.022, 0.021, 0.02], 0, 0.02); }  // hair cap + bun
    const neckR = (fe ? 0.029 : 0.034) * (0.92 + 0.08 * T.g) + 0.004 * bp;
    cap([0, 0.81, -0.008], [0, 0.895, -0.004], neckR * 1.08, neckR * 0.94, 0, 0.026);
    const acx = (fe ? 0.098 : 0.108) * (0.94 + 0.06 * Math.sqrt(T.m));                         // acromion (shoulder point)
    mir(sx => cap([sx * 0.022, 0.846, -0.014], [sx * acx * 0.92, 0.812, -0.008], (fe ? 0.014 : 0.019) * (0.9 + 0.15 * T.m), 0.016, 1, 0.026));  // trapezius slope

    /* trunk */
    const cw = (fe ? 0.086 : 0.094) * (0.93 + 0.07 * Math.sqrt(T.m)) * (0.96 + 0.04 * T.g);
    ell([0, 0.795, -0.008], [acx * 0.95, 0.028, 0.05], 1, 0.035);                                       // shoulder girdle
    ell([0, 0.735, -0.004], [cw, 0.082, 0.064 * (0.95 + 0.07 * T.g)], 1, 0.04);                          // rib cage
    const waistX = (fe ? 0.068 : 0.078) * (0.95 + 0.05 * T.m) + 0.011 * belly * (fe ? 0.75 : 1);
    ell([0, 0.632, 0.004 + 0.006 * bp], [waistX, 0.075, 0.056 + 0.013 * belly * (fe ? 0.8 : 1.15)], 1, 0.05);   // abdomen
    if (bp > 0.3) ell([0, 0.6, 0.028 + 0.009 * bp], [waistX * 0.85, 0.05, 0.036 + 0.01 * bp], 1, 0.05);          // lower belly
    if (bp > 0.6) mir(sx => ell([sx * (waistX * 0.85), 0.615, -0.004], [0.03 + 0.008 * bp, 0.045, 0.045], 1, 0.04)); // love handles
    const hipX = (fe ? 0.096 : 0.088) * (0.95 + 0.05 * A.rl.g) + 0.004 * bp;
    ell([0, 0.53, -0.006], [hipX, 0.06, 0.064 + 0.004 * bp], 1, 0.045);                                 // pelvis
    if (fe) mir(sx => ell([sx * 0.044, 0.725, 0.046 + 0.003 * bp], [0.038 + 0.003 * T.f, 0.036 + 0.003 * T.f, 0.03 + 0.005 * T.f], 1, 0.03));  // breasts
    else mir(sx => ell([sx * 0.048, 0.748, 0.036 + 0.004 * def("tr")], [0.05, 0.032 + 0.004 * def("tr"), 0.02 + 0.009 * def("tr") + 0.004 * bp], 1, 0.03)); // pecs
    if (def("tr") > 0.8 && T.f < 1.15) mir(sx => ell([sx * 0.026, 0.66, 0.05], [0.026, 0.055, 0.012], 1, 0.03));                          // abs
    mir(sx => ell([sx * 0.06, 0.725, -0.03], [0.034 + 0.01 * def("tr") * (fe ? 0.5 : 1), 0.065, 0.03], 1, 0.04));                                        // lats
    mir(sx => ell([sx * 0.044, 0.505, -0.03], [0.046 * (0.95 + 0.05 * A.rl.g), 0.06, 0.036 + 0.005 * clamp(A.rl.f - 1, 0, 3)], 1, 0.035));  // glutes

    /* arms, relaxed A-pose */
    mir((sx, g, s) => {
      const a = A[s], k = soft(s), ag = a.g;
      const S = [sx * acx, 0.8, -0.006], E = [sx * (acx + 0.036), 0.628, -0.014], W = [sx * (acx + 0.07), 0.488, 0.004];
      ell([sx * (acx + 0.008), 0.785, -0.004], [(fe ? 0.022 : 0.026) * (0.85 + 0.2 * Math.sqrt(a.m)) * (0.95 + 0.06 * ag), 0.036, 0.03 * Math.sqrt(ag)], g, 0.028); // deltoid
      cap(S, E, 0.029 * ag, 0.023 * ag, g, 0.028);                                                                  // upper arm
      ell([sx * (acx + 0.02), 0.705, 0.008], [0.019 * ag, 0.045, 0.014 + 0.007 * def(s)], g, k);                    // biceps
      ell([sx * (acx + 0.018), 0.712, -0.022], [0.02 * ag, 0.05, 0.016 + 0.005 * def(s)], g, k);                    // triceps
      if (a.f > 1.4) ell([sx * (acx + 0.02), 0.7, -0.014], [0.024 * ag, 0.055, 0.024 * ag], g, 0.04);               // under-arm fat
      cap(E, W, 0.024 * ag, 0.0155 * (0.85 + 0.15 * ag), g, 0.024);                                                 // forearm
      ell([sx * (acx + 0.045), 0.6, 0.002], [0.019 * ag, 0.038, 0.018 + 0.004 * def(s)], g, k);                     // forearm muscle
      const hx = acx + 0.08;
      ell([sx * hx, 0.452, 0.008], [0.011, 0.03, 0.022], g, 0.014);                                                  // palm
      cap([sx * (hx + 0.003), 0.432, 0.01], [sx * (hx + 0.008), 0.392, 0.012], 0.0105, 0.0075, g, 0.012);             // fingers
      cap([sx * (hx - 0.004), 0.46, 0.024], [sx * (hx - 0.005), 0.432, 0.036], 0.007, 0.0055, g, 0.01);               // thumb
    });

    /* legs */
    mir((sx, g0, s0, g, s) => {
      const a = A[s], k = soft(s), lg = a.g;
      const Hp = [sx * 0.05 * (fe ? 1.06 : 1), 0.5, -0.002], K = [sx * 0.058, 0.285, 0.004], An = [sx * 0.064, 0.046, -0.008];
      cap(Hp, K, 0.05 * lg * (fe ? 1.04 : 1), 0.034 * (0.85 + 0.15 * lg), g, 0.04);                                   // thigh
      ell([sx * 0.054, 0.4, 0.02], [0.034 * lg, 0.085, 0.028 + 0.01 * def(s)], g, k);                                     // quads
      ell([sx * 0.07, 0.38, 0.002], [0.022 * lg, 0.07, 0.028], g, k);                                                   // outer quad
      if (a.f > (fe ? 1.3 : 1.6)) ell([sx * hipX * 0.88, 0.48, -0.006], [0.026 * lg * Math.min(1.4, a.f / 1.3), 0.05, 0.04], g, 0.045);     // outer hip
      ell([sx * 0.058, 0.29, 0.016], [0.016, 0.018, 0.012], g, 0.024);                                                 // knee
      cap(K, An, 0.033 * (0.88 + 0.12 * lg), 0.019, g, 0.03);                                                         // shin
      ell([sx * 0.061, 0.2, -0.014], [0.027 * lg, 0.058, 0.027 + 0.005 * def(s)], g, k);                                // calf
      cap([sx * 0.064, 0.026, -0.016], [sx * 0.071, 0.012, 0.078], 0.022, 0.016, g, 0.02);                              // foot
      ell([sx * 0.064, 0.02, -0.016], [0.019, 0.02, 0.024], g, 0.02);                                                   // heel
    });
    return P;
  }

  /* ---------- signed distance field ---------- */
  function prep(P) {
    let kmax = 0;
    for (const p of P) {
      if (p.t === 0) {
        p.ba = [p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]];
        p.l2 = p.ba[0] ** 2 + p.ba[1] ** 2 + p.ba[2] ** 2; p.rr = p.r1 - p.r2; p.a2 = p.l2 - p.rr * p.rr; p.il2 = 1 / p.l2;
        const r = Math.max(p.r1, p.r2);
        p.lo = [0, 1, 2].map(i => Math.min(p.a[i], p.b[i]) - r); p.hi = [0, 1, 2].map(i => Math.max(p.a[i], p.b[i]) + r);
      } else { p.lo = p.c.map((c, i) => c - p.r[i]); p.hi = p.c.map((c, i) => c + p.r[i]); }
      kmax = Math.max(kmax, p.k);
    }
    const m = 2 * kmax + 0.01;
    for (const p of P) { p.lo = p.lo.map(v => v - m); p.hi = p.hi.map(v => v + m); p.m = m; }
    return P;
  }
  function prim(p, x, y, z) {
    if (x < p.lo[0] || y < p.lo[1] || z < p.lo[2] || x > p.hi[0] || y > p.hi[1] || z > p.hi[2]) {
      // outside the (blend-padded) box: distance to the box is a safe lower bound and cannot affect the blend
      const dx = Math.max(p.lo[0] - x, 0, x - p.hi[0]), dy = Math.max(p.lo[1] - y, 0, y - p.hi[1]), dz = Math.max(p.lo[2] - z, 0, z - p.hi[2]);
      return Math.sqrt(dx * dx + dy * dy + dz * dz) + p.m;
    }
    if (p.t === 1) {
      const qx = (x - p.c[0]) / p.r[0], qy = (y - p.c[1]) / p.r[1], qz = (z - p.c[2]) / p.r[2];
      const k0 = Math.sqrt(qx * qx + qy * qy + qz * qz);
      const k1 = Math.sqrt((qx / p.r[0]) ** 2 + (qy / p.r[1]) ** 2 + (qz / p.r[2]) ** 2);
      return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(...p.r);
    }
    // round cone (Inigo Quilez)
    const pax = x - p.a[0], pay = y - p.a[1], paz = z - p.a[2], ba = p.ba;
    const yy = pax * ba[0] + pay * ba[1] + paz * ba[2], zz = yy - p.l2;
    const vx = pax * p.l2 - ba[0] * yy, vy = pay * p.l2 - ba[1] * yy, vz = paz * p.l2 - ba[2] * yy;
    const x2 = vx * vx + vy * vy + vz * vz, y2 = yy * yy * p.l2, z2 = zz * zz * p.l2;
    const k = Math.sign(p.rr) * p.rr * p.rr * x2;
    if (Math.sign(zz) * p.a2 * z2 > k) return Math.sqrt(x2 + z2) * p.il2 - p.r2;
    if (Math.sign(yy) * p.a2 * y2 < k) return Math.sqrt(x2 + y2) * p.il2 - p.r1;
    return (Math.sqrt(x2 * p.a2 * p.il2) + yy * p.rr) * p.il2 - p.r1;
  }
  function sdf(P, x, y, z) {
    let d = 1e9;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], e = prim(p, x, y, z), k = p.k;
      const h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.min(d, e) - h * h * k * 0.25;
    }
    return d;
  }
  function groupDist(P, x, y, z, out) {
    out.fill(1e9);
    for (const p of P) { const e = prim(p, x, y, z); if (e < out[p.g]) out[p.g] = e; }
    return out;
  }

  /* ---------- surface nets mesher ---------- */
  function mesh(P, step) {
    const x0 = -0.32, y0 = -0.012, z0 = -0.15, nx = Math.ceil(0.64 / step) + 1, ny = Math.ceil(1.03 / step) + 1, nz = Math.ceil(0.32 / step) + 1;
    const V = new Float32Array(nx * ny * nz).fill(NaN), idx = (i, j, k) => i + nx * (j + ny * k);
    // work block by block: each block only evaluates the primitives whose (padded) box touches it,
    // and blocks whose corners are all far from the surface are filled without detail
    const C = 6, cs = C * step, band = cs * 1.8;
    const near = (lo, hi) => root.PT_NOCULL ? P : P.filter(p => p.lo[0] <= hi[0] && p.hi[0] >= lo[0] && p.lo[1] <= hi[1] && p.hi[1] >= lo[1] && p.lo[2] <= hi[2] && p.hi[2] >= lo[2]);
    for (let bk = 0; bk < nz; bk += C) for (let bj = 0; bj < ny; bj += C) for (let bi = 0; bi < nx; bi += C) {
      const ie = Math.min(nx - 1, bi + C), je = Math.min(ny - 1, bj + C), ke = Math.min(nz - 1, bk + C);
      const lo = [x0 + bi * step, y0 + bj * step, z0 + bk * step], hi = [x0 + ie * step, y0 + je * step, z0 + ke * step];
      const L = near(lo, hi);
      const cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2, cz = (lo[2] + hi[2]) / 2;
      const dc = L.length ? sdf(L, cx, cy, cz) : 1;
      if (Math.abs(dc) > band) { for (let k = bk; k <= ke; k++) for (let j = bj; j <= je; j++) for (let i = bi; i <= ie; i++) { const q = idx(i, j, k); if (isNaN(V[q])) V[q] = dc; } continue; }
      for (let k = bk; k <= ke; k++) for (let j = bj; j <= je; j++) for (let i = bi; i <= ie; i++) V[idx(i, j, k)] = sdf(L, x0 + i * step, y0 + j * step, z0 + k * step);
    }
    const cell = new Int32Array(nx * ny * nz).fill(-1), pos = [];
    const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const cv = new Float64Array(8);
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let mask = 0;
      for (let c = 0; c < 8; c++) { const v = V[idx(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]; cv[c] = v; if (v < 0) mask |= 1 << c; }
      if (mask === 0 || mask === 255) continue;
      let sx = 0, sy = 0, sz = 0, cnt = 0;
      for (const [a, b] of E) {
        if ((cv[a] < 0) === (cv[b] < 0)) continue;
        const t = cv[a] / (cv[a] - cv[b]);
        sx += (a & 1) + t * ((b & 1) - (a & 1)); sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1)); sz += (a >> 2) + t * ((b >> 2) - (a >> 2)); cnt++;
      }
      cell[idx(i, j, k)] = pos.length / 3;
      pos.push(x0 + (i + sx / cnt) * step, y0 + (j + sy / cnt) * step, z0 + (k + sz / cnt) * step);
    }
    const tri = [];
    const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) tri.push(a, b, c, a, c, d); else tri.push(a, c, b, a, d, c); };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const v0 = V[idx(i, j, k)], in0 = v0 < 0;
      if (in0 !== (V[idx(i + 1, j, k)] < 0)) quad(cell[idx(i, j, k)], cell[idx(i, j - 1, k)], cell[idx(i, j - 1, k - 1)], cell[idx(i, j, k - 1)], in0);
      if (in0 !== (V[idx(i, j + 1, k)] < 0)) quad(cell[idx(i, j, k)], cell[idx(i, j, k - 1)], cell[idx(i - 1, j, k - 1)], cell[idx(i - 1, j, k)], in0);
      if (in0 !== (V[idx(i, j, k + 1)] < 0)) quad(cell[idx(i, j, k)], cell[idx(i - 1, j, k)], cell[idx(i - 1, j - 1, k)], cell[idx(i, j - 1, k)], in0);
    }
    // project vertices onto the true surface and take normals from the field gradient
    const nv = pos.length / 3, N = new Float32Array(nv * 3), Pos = new Float32Array(pos), G = new Float32Array(nv * 6), gd = new Float64Array(6), h = step * 0.5;
    const lists = new Map();
    for (let v = 0; v < nv; v++) {
      let x = Pos[v * 3], y = Pos[v * 3 + 1], z = Pos[v * 3 + 2], gx = 0, gy = 0, gz = 0;
      const bi = Math.floor((x - x0) / cs), bj = Math.floor((y - y0) / cs), bk = Math.floor((z - z0) / cs), bkey = bi + "," + bj + "," + bk;
      let Q = lists.get(bkey);
      if (!Q) { Q = near([x0 + bi * cs - cs, y0 + bj * cs - cs, z0 + bk * cs - cs], [x0 + bi * cs + 2 * cs, y0 + bj * cs + 2 * cs, z0 + bk * cs + 2 * cs]); lists.set(bkey, Q); }
      for (let it = 0; it < 2; it++) {
        const d = sdf(Q, x, y, z);
        gx = sdf(Q, x + h, y, z) - sdf(Q, x - h, y, z); gy = sdf(Q, x, y + h, z) - sdf(Q, x, y - h, z); gz = sdf(Q, x, y, z + h) - sdf(Q, x, y, z - h);
        const l = Math.hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l;
        if (it === 0 && Math.abs(d) < step) { x -= gx * d; y -= gy * d; z -= gz * d; }
      }
      Pos[v * 3] = x; Pos[v * 3 + 1] = y; Pos[v * 3 + 2] = z; N[v * 3] = gx; N[v * 3 + 1] = gy; N[v * 3 + 2] = gz;
      groupDist(Q, x, y, z, gd); for (let g = 0; g < 6; g++) G[v * 6 + g] = gd[g];
    }
    return { pos: Pos, norm: N, index: tri.length > 65535 ? new Uint32Array(tri) : new Uint16Array(tri), groups: G };
  }

  function build(o, quality) {
    const F = factors(o), P = prep(bodyParts(F));
    const m = mesh(P, quality === "high" ? 0.0042 : quality === "low" ? 0.008 : 0.0055);
    return { ...m, F };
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
  function colors(m, mode) {
    const nv = m.pos.length / 3, out = new Float32Array(nv * 3), gcol = GROUP_SEG.map(s => segColor(m.F, s, mode));
    for (let v = 0; v < nv; v++) {
      let mn = 1e9; for (let g = 0; g < 6; g++) mn = Math.min(mn, m.groups[v * 6 + g]);
      let r = 0, gg = 0, b = 0, ws = 0;
      for (let g = 0; g < 6; g++) { const w = Math.exp(-(m.groups[v * 6 + g] - mn) / 0.006); r += gcol[g][0] * w; gg += gcol[g][1] * w; b += gcol[g][2] * w; ws += w; }
      out[v * 3] = r / ws; out[v * 3 + 1] = gg / ws; out[v * 3 + 2] = b / ws;
    }
    return out;
  }

  /* ---------- viewer ---------- */
  let THREE_P = null;
  const loadThree = () => THREE_P || (THREE_P = import(root.PT_THREE_URL || THREE_URL));
  const fmt = (v, d = 1) => v == null ? "—" : (Math.round(v * 10 ** d) / 10 ** d).toString();

  const CSS = `
  .pta{position:relative;width:100%;aspect-ratio:4/5;max-height:640px;min-height:360px;border-radius:18px;overflow:hidden;
    background:radial-gradient(120% 80% at 50% 30%,color-mix(in srgb,var(--surface,#1b1b1b) 70%,#fff 6%),var(--bg,#0e0e0e) 75%);border:1px solid var(--line,rgba(127,127,127,.25));touch-action:none;user-select:none}
  .pta canvas{display:block;width:100%;height:100%;cursor:grab}.pta canvas:active{cursor:grabbing}
  .pta .bar{position:absolute;left:10px;right:10px;top:10px;display:flex;flex-wrap:wrap;gap:6px;justify-content:space-between;pointer-events:none}
  .pta .grp{display:flex;gap:2px;padding:3px;border-radius:999px;background:color-mix(in srgb,var(--bg,#000) 70%,transparent);backdrop-filter:blur(8px);pointer-events:auto;border:1px solid var(--line,rgba(127,127,127,.25))}
  .pta .grp button{all:unset;cursor:pointer;font:600 12px/1 system-ui,sans-serif;padding:7px 11px;border-radius:999px;color:var(--muted,#aaa)}
  .pta .grp button[aria-pressed=true]{background:var(--accent,#d6303a);color:var(--accent-ink,#fff)}
  .pta .views{position:absolute;bottom:10px;left:50%;transform:translateX(-50%)}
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
    const THREE = await loadThree();
    let o = { mode: "fat", ...opts };
    el.innerHTML = `<canvas aria-label="3D body model. Drag to turn it."></canvas><svg class="lines"></svg>
      <div class="bar"><div class="grp sex"><button data-sex="m">Male</button><button data-sex="f">Female</button></div>
        <div class="grp mode"><button data-mode="clay">Body</button><button data-mode="muscle">Muscle</button><button data-mode="fat">Fat</button></div></div>
      <div class="legend2"></div><div class="stat"></div><div class="labels"></div>
      <div class="grp views"><button data-view="0">Front</button><button data-view="90">Side</button><button data-view="180">Back</button></div>`;
    const canvas = el.querySelector("canvas"), linesEl = el.querySelector("svg.lines"), labelsEl = el.querySelector(".labels");
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
    scene.add(new THREE.HemisphereLight(0xf4f1ff, 0x30302c, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(-1.4, 2.4, 2.2); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -0.7, right: 0.7, top: 1.2, bottom: -0.2, near: 0.5, far: 6 }); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.01;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdde6ff, 0.7); fill.position.set(2, 1.2, 1.5); scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 1.8); rim.position.set(0.5, 1.8, -2.5); scene.add(rim);
    const rim2 = new THREE.DirectionalLight(0xffe7d6, 1.0); rim2.position.set(-1.8, 0.8, -1.5); scene.add(rim2);
    // floor: soft contact shadow + accent ring
    const accent = getComputedStyle(el).getPropertyValue("--accent").trim() || "#d6303a";
    const tex = (() => { const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"); const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      gr.addColorStop(0, "rgba(0,0,0,.55)"); gr.addColorStop(0.45, "rgba(0,0,0,.25)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); const t = new THREE.CanvasTexture(c); return t; })();
    const shadowDisc = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.55), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    shadowDisc.rotation.x = -Math.PI / 2; shadowDisc.position.y = 0.001; scene.add(shadowDisc);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.305, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(accent), transparent: true, opacity: 0.85 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.0015; scene.add(ring);
    const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.322, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(accent), transparent: true, opacity: 0.3 }));
    ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.0015; scene.add(ring2);
    const recv = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.ShadowMaterial({ opacity: 0.22 })); recv.rotation.x = -Math.PI / 2; recv.receiveShadow = true; scene.add(recv);

    const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.48, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.5, sheen: 0.4, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xffffff) });
    const body = new THREE.Group(); scene.add(body);
    let meshObj = null, built = null, anchors = {};
    const markGroup = new THREE.Group(); body.add(markGroup);
    // posture marks: [{ p: [x, y, z], c: "#hex", s: 1..3 }] in body units (client's right = -x)
    function drawMarks() {
      markGroup.children.slice().forEach(m => { markGroup.remove(m); m.geometry.dispose(); m.material.dispose(); });
      for (const m of o.marks || []) {
        const col = new THREE.Color(m.c || "#e0a82e"), r = 0.007 + 0.0025 * (m.s || 1);
        const dot = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshBasicMaterial({ color: col }));
        const halo = new THREE.Mesh(new THREE.SphereGeometry(r * 2.1, 20, 14), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.28, depthWrite: false }));
        dot.position.set(...m.p); halo.position.set(...m.p); markGroup.add(halo, dot);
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
    function rebuild() {
      built = build(o, root.innerWidth < 600 ? "med" : "high");
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(built.pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(built.norm, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(colors(built, o.mode), 3));
      geo.setIndex(new THREE.BufferAttribute(built.index, 1));
      if (meshObj) { body.remove(meshObj); meshObj.geometry.dispose(); }
      meshObj = new THREE.Mesh(geo, mat); meshObj.castShadow = true; meshObj.receiveShadow = true; body.add(meshObj);
      // label anchors on the body surface (client's right = -x)
      const sw = o.sex === "f" ? 0.098 : 0.108;
      anchors = { ra: [-(sw + 0.02), 0.71, 0.01], la: [sw + 0.02, 0.71, 0.01], tr: [0.02, 0.6, 0.07], rl: [-0.056, 0.4, 0.045], ll: [0.056, 0.4, 0.045] };
      ui();
    }
    function ui() {
      el.querySelectorAll("[data-sex]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sex === (o.sex === "f" ? "f" : "m"))));
      el.querySelectorAll("[data-mode]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mode === o.mode)));
      const lg = el.querySelector(".legend2"), seg = o.seg || {};
      lg.innerHTML = o.mode === "muscle" ? [["Below standard", COL.high], ["Standard", COL.ok], ["Above standard", COL.strong]].map(([t, c]) => `<span><i style="background:rgb(${c.map(v => v * 255 | 0)})"></i>${t}</span>`).join("")
        : o.mode === "fat" ? [["Low", COL.low], ["Standard", COL.ok], ["High", COL.high], ["Very high", COL.vhigh]].map(([t, c]) => `<span><i style="background:rgb(${c.map(v => v * 255 | 0)})"></i>${t}</span>`).join("") : "";
      const st = el.querySelector(".stat"), bmi = n(o.weight) && n(o.height) ? n(o.weight) / (n(o.height) / 100) ** 2 : null;
      st.innerHTML = [n(o.weight) != null && `<b>${fmt(n(o.weight))}</b> kg`, n(o.pbf) != null && `<b>${fmt(n(o.pbf))}</b>% fat`, bmi && `BMI <b>${fmt(bmi)}</b>`].filter(Boolean).map(x => `<div>${x}</div>`).join("");
      labelsEl.innerHTML = o.mode === "clay" ? "" : SEGS.map(s => {
        const v = seg[s] || {}, F = built.F.f[s], c = segColor(built.F, s, o.mode).map(x => x * 255 | 0);
        const kg = o.mode === "muscle" ? n(v.lean) : n(v.fat), pct = o.mode === "muscle" ? (n(v.leanPct) ?? (n(v.lean) != null ? F.m * 100 : null)) : (n(v.fatPct) ?? (n(v.fat) != null ? F.f * 100 : null));
        const txt = [kg != null && fmt(kg, 2) + " kg", pct != null && fmt(pct) + "%"].filter(Boolean).join(" · ") || "—";
        return `<div class="lbl" data-s="${s}" style="--c:rgb(${c})"><b>${SEG_NAME[s]}</b>${txt}</div>`;
      }).join("");
      linesEl.innerHTML = "";
    }
    const v3 = new THREE.Vector3();
    function placeLabels() {
      const W = el.clientWidth, H = el.clientHeight; let svg = "";
      labelsEl.querySelectorAll(".lbl").forEach(l => {
        const a = anchors[l.dataset.s]; v3.set(...a).applyMatrix4(body.matrixWorld);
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
      else if (b.dataset.mode) { o.mode = b.dataset.mode; meshObj.geometry.setAttribute("color", new THREE.BufferAttribute(colors(built, o.mode), 3)); ui(); }
      else if (b.dataset.view != null) { auto = false; const t = Number(b.dataset.view) * Math.PI / 180, base = Math.round(rotTarget / (2 * Math.PI)) * 2 * Math.PI; rotTarget = base - t; }
    });
    const ro = new ResizeObserver(() => frame()); ro.observe(el);
    rebuild(); drawMarks(); loop();
    return {
      update(next) {
        const shape = x => JSON.stringify({ ...x, marks: 0, onSex: 0 });
        const before = shape(o); o = { ...o, ...next };
        if (shape(o) !== before) rebuild();
        drawMarks();
      },
      snapshot() { renderer.render(scene, cam); return canvas.toDataURL("image/png"); },
      destroy() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); renderer.dispose(); meshObj && meshObj.geometry.dispose(); el.innerHTML = ""; },
    };
  }

  const api = { mount, build, factors, SEG_NAME, _t: { bodyParts, prep, sdf } };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PTAvatar = api;
})(typeof window !== "undefined" ? window : globalThis);
