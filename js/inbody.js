/* PT+ InBody reader.
   Reads an InBody result sheet (photo, screenshot or PDF) in the browser, for free:
   - PDF: takes the text straight out of the file with pdf.js (exact numbers).
   - Image: OCR with Tesseract.js (two passes: numbers only, then words for labels).
   Then finds the values by the sheet's layout (works for Arabic and English sheets):
   weight, height, body fat %, fat mass, skeletal muscle mass, water, InBody score,
   visceral fat, BMR, waist-hip ratio, test date, and the segmental lean and fat
   (kg and % of standard) for each arm, the trunk and each leg.
   Usage: const r = await PTInBody.read(file, msg => …); r.values, r.seg, r.flags */
(function (root) {
  "use strict";
  const CDN = {
    tess: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
    lang: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int",
    pdf: "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.min.mjs",
    pdfWorker: "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs",
  };
  const cdn = k => (root.PT_CDN && root.PT_CDN[k]) || CDN[k];
  const SEGS = ["ra", "la", "tr", "rl", "ll"];

  /* ---------- helpers ---------- */
  const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
  const near = (a, b, tol) => a != null && b != null && Math.abs(a - b) <= tol;
  const numOf = s => { const m = String(s).match(/-?\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : null; };
  // OCR often drops the decimal point in bold numbers ("226" for 22.6). Put it back when the value has to have one.
  function fixDec(txt, decimals = 1) {
    const s = String(txt).replace(/[^\d.]/g, "");
    if (!s) return null;
    if (s.includes(".")) return parseFloat(s);
    if (s.length <= decimals) return parseFloat(s);
    return parseFloat(s.slice(0, s.length - decimals) + "." + s.slice(s.length - decimals));
  }
  // OCR noise: ".2.:28kg" -> "2.28kg", ".409.6%" -> "409.6%", "30.4(" -> "30.4", "274-334" range with a dash
  function clean(t) {
    let s = String(t).trim().replace(/:/g, "").replace(/\.{2,}/g, ".");
    if (/^\(?\d[\d.]*\s*[-~]\s*\d[\d.]*\)?$/.test(s) && !/^-/.test(s)) return s.replace(/[()]/g, "").replace(/\s*[-~]\s*/, "~");
    s = s.replace(/^[^\d-]+(?=\d)/, "").replace(/[(]+$/, "");
    if (/^\.?\d/.test(s)) s = s.replace(/^\./, "");
    return s;
  }
  const cy = t => (t.y0 + t.y1) / 2, cx = t => (t.x0 + t.x1) / 2, th = t => t.y1 - t.y0;
  const sameRow = (a, b) => Math.abs(cy(a) - cy(b)) < Math.max(th(a), th(b)) * 0.6;

  // Join a number token with a unit token right after it on the same row ("2.28" "kg" -> "2.28kg").
  function mergeUnits(toks) {
    const out = [], used = new Set();
    const sorted = toks.slice().sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    for (let i = 0; i < sorted.length; i++) {
      if (used.has(i)) continue;
      const t = { ...sorted[i] };
      if (/^-?\d+(\.\d+)?$/.test(t.t)) {
        for (let j = i + 1; j < sorted.length && j < i + 12; j++) {
          const u = sorted[j];
          if (!used.has(j) && /^(kg|%|cm|kcal|L)$/i.test(u.t) && sameRow(t, u) && u.x0 >= t.x1 - 2 && u.x0 - t.x1 < th(t) * 1.2) {
            t.t += u.t; t.x1 = u.x1; used.add(j); break;
          }
        }
      }
      out.push(t);
    }
    return out;
  }

  /* ---------- the parser (pure: tokens in, values out) ---------- */
  // toks: [{t, x0, y0, x1, y1, c}] numbers pass; words: same shape, words pass (may be []); W: page width
  function parse(toks, words, W, opts = {}) {
    const v = {}, flags = {}, seg = {}, notes = [], hints = {};
    toks = mergeUnits(toks.map(t => ({ ...t, t: clean(t.t) })).filter(t => t.t));
    words = (words || []).map(t => ({ ...t, t: String(t.t).trim() })).filter(t => t.t);
    const all = toks.concat(words), text = all.map(t => t.t).join(" ");
    const wtext = words.map(t => t.t).join(" ").toLowerCase();
    const enHits = new Set((wtext.match(/\b(height|weight|gender|age|composition|segmental|analysis|muscle|fat|lean|obesity|water|protein|minerals)\b/g) || [])).size;
    const rtl = opts.rtl != null ? opts.rtl : /[\u0600-\u06FF]/.test(text) || enHits < 3;

    // label search (English sheets, and any PDF): value = first number after the label on the same row
    const label = (re, lo, hi, list = all) => {
      const rows = list.filter(t => re.test(t.t));
      for (const l of rows) {
        const cand = list.filter(t => t !== l && sameRow(t, l) && t.x0 > l.x0 && /\d/.test(t.t)).sort((a, b) => a.x0 - b.x0);
        for (const c of cand) { const n = numOf(c.t); if (n != null && n >= lo && n <= hi) return n; }
      }
      return null;
    };

    // height and date
    for (const t of all) { const m = t.t.match(/^(\d{3}(?:\.\d)?)cm$/i); if (m && +m[1] >= 120 && +m[1] <= 220) { v.height = +m[1]; break; } }
    if (v.height == null) { const h = label(/^height$/i, 120, 220); if (h) v.height = h; }
    const joined = toks.slice().sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0).map(t => t.t).join("");
    const dm = (text.match(/(20\d\d)[.\-/](\d\d)[.\-/](\d\d)/) || joined.match(/(20\d\d)[.\-/](\d\d)[.\-/](\d\d)/));
    if (dm && +dm[2] >= 1 && +dm[2] <= 12 && +dm[3] >= 1 && +dm[3] <= 31) v.date = `${dm[1]}-${dm[2]}-${dm[3]}`;
    if (/\bfemale\b/i.test(wtext) || /أنثى|انثى/.test(text)) v.sex = "f"; else if (/\bmale\b/i.test(wtext) || /ذكر/.test(text)) v.sex = "m";

    // body composition table: rows "value (low~high)" -> water, protein, minerals, fat mass, weight
    const ranges = toks.filter(t => /\d~\d/.test(t.t) || /^\(?\d+(\.\d+)?\s*[-~]\s*\d+(\.\d+)?\)?$/.test(t.t) && t.t.includes("~")).sort((a, b) => cy(a) - cy(b));
    const rowsBC = [];
    for (const rg of ranges) {
      const [lo, hi] = rg.t.replace(/[()]/g, "").split("~").map(s => fixDec(s, s.replace(/\D/g, "").length >= 3 && !s.includes(".") ? (s.replace(/\D/g, "").length === 3 && +s.replace(/\D/g, "") > 400 ? 2 : 1) : 1));
      const val = toks.filter(t => t !== rg && sameRow(t, rg) && t.x1 <= rg.x0 + 4 && /^\(?\d+(\.\d+)?\(?$/.test(t.t)).sort((a, b) => b.x1 - a.x1)[0];
      if (!val) continue;
      let n = fixDec(val.t, /^\d+\.\d\d/.test(val.t) ? 2 : 1);
      const mid = (lo + hi) / 2;
      if (mid > 0) { while (n / mid > 4) n /= 10; }
      rowsBC.push({ n: r2(n), lo, hi, y: cy(rg), tok: val });
    }
    if (rowsBC.length >= 5) {
      const [w, p, m, f, wt] = rowsBC.slice(0, 5);
      v.tbw = w.n; v.protein = p.n; v.minerals = m.n; v.bfm = f.n; v.weight = wt.n;
      // the normal ranges give away the sex: InBody's standard fat is ~15% of standard weight for men, ~23% for women
      if (!v.sex && wt.lo && f.lo) { const ratio = ((f.lo + f.hi) / 2) / ((wt.lo + wt.hi) / 2); v.sex = ratio > 0.19 ? "f" : "m"; }
      if (!near(w.n + p.n + m.n + f.n, wt.n, 1.5)) { flags.weight = flags.bfm = flags.tbw = "check"; notes.push("Body composition rows don't add up to the weight. Check them."); }
    }
    // English labels as backup / for other models
    const L = (k, re, lo, hi) => { if (v[k] == null) { const x = label(re, lo, hi); if (x != null) v[k] = x; } };
    L("weight", /^weight$/i, 20, 300); L("tbw", /^water$/i, 10, 90); L("bfm", /^mass$/i, 1, 150); L("smm", /^smm$/i, 5, 80);

    // segmental: two body figures (lean box and fat box), each with "x.xx kg" over "yyy.y %" at
    // five spots: both arms (top row), trunk (middle), both legs (bottom). Anchor on the % values,
    // which OCR reads best, then take the kg value just above each one.
    const kgOf = t => {
      const s = t.t.replace(/[^\d.]/g, "");
      let m = s.match(/^(\d{1,2})\.(\d{1,2})/); if (m) return parseFloat(m[1] + "." + m[2]);
      m = s.match(/^(\d{2,4})$/); if (m) return fixDec(m[1], m[1].length >= 3 ? 2 : 1);
      return null;
    };
    const pcT = toks.filter(t => /^\d{2,3}\.\d%$/.test(t.t) && +t.t.slice(0, -1) >= 20 && +t.t.slice(0, -1) <= 900);
    const spots = [];
    for (const p of pcT) {
      const up = toks.filter(k => k !== p && k.y1 <= p.y0 + th(p) * 0.4 && p.y0 - k.y1 < th(p) * 2 && Math.abs(cx(k) - cx(p)) < W * 0.06 && /\d/.test(k.t) && !/%/.test(k.t))
        .sort((a, b) => b.y1 - a.y1)[0];
      if (up) spots.push({ pct: numOf(p.t), kg: kgOf(up), x: cx(p), y: cy(p), h: th(p) });
    }
    if (spots.length >= 6) {
      const byX = spots.slice().sort((a, b) => a.x - b.x);
      let cut = 0, gap = -1;
      for (let i = 2; i <= byX.length - 2; i++) { const g = byX[i].x - byX[i - 1].x; if (g > gap) { gap = g; cut = i; } }
      // rows shared by both boxes
      const ys = spots.map(s => s.y).sort((a, b) => a - b), rows = [];
      for (const y of ys) { const r = rows.find(r => Math.abs(r.y - y) < spots[0].h * 1.6); if (r) { r.n++; r.y += (y - r.y) / r.n; } else rows.push({ y, n: 1 }); }
      rows.sort((a, b) => a.y - b.y);
      const big = rows.filter(r => r.n >= 2).slice(0, 3);
      if (big.length === 3) {
        const rowOf = s => big.findIndex(r => Math.abs(r.y - s.y) < s.h * 1.6);
        const boxes = [byX.slice(0, cut), byX.slice(cut)].map(b => {
          const o = {}, mid = b.find(s => rowOf(s) === 1), cxm = mid ? mid.x : (b[0].x + b[b.length - 1].x) / 2;
          if (mid) o.tr = mid;
          for (const [ri, nm] of [[0, "a"], [2, "l"]]) for (const s of b.filter(s => rowOf(s) === ri)) {
            const viewerLeft = s.x < cxm, right = rtl ? !viewerLeft : viewerLeft;   // English sheets show the client's right on the viewer's left
            o[(right ? "r" : "l") + nm] = s;
          }
          return o;
        });
        let [lean, fat] = boxes;
        const sum = o => SEGS.reduce((s, k) => s + (o[k]?.kg || 0), 0);
        if (v.bfm != null && Math.abs(sum(lean) - v.bfm) < Math.abs(sum(fat) - v.bfm)) [lean, fat] = [fat, lean];
        for (const k of SEGS) {
          const x = {}; if (lean[k]) { x.lean = lean[k].kg; x.leanPct = lean[k].pct; } if (fat[k]) { x.fat = fat[k].kg; x.fatPct = fat[k].pct; }
          if (Object.keys(x).length) seg[k] = x;
        }
      }
    }

    // stand-alone numbers in the bar charts (weight, SMM, fat mass, BMI, PBF): numbers alone on their row
    const lonely = toks.filter(t => /^\d{2,3}(\.\d)?$/.test(t.t) && cx(t) < W * 0.62 && toks.filter(o => o !== t && sameRow(o, t) && /^\d/.test(o.t)).length < 3)
      .map(t => ({ n: fixDec(t.t, 1), t }));
    const ffm = v.weight != null && v.bfm != null ? v.weight - v.bfm : null;
    if (v.smm == null && ffm) {
      const c = lonely.filter(x => x.n >= ffm * 0.42 && x.n <= ffm * 0.66 && !near(x.n, v.bfm, 0.2) && !near(x.n, v.tbw, 0.2));
      if (c.length) {
        const counts = {}; c.forEach(x => counts[x.n] = (counts[x.n] || 0) + 1);
        v.smm = +Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
        if (counts[v.smm] < 2) flags.smm = "check";
      }
    }
    if (v.weight != null && v.bfm != null) {
      const calc = v.bfm / v.weight * 100, seen = lonely.find(x => near(x.n, calc, 0.4));
      v.pbf = seen ? seen.n : r1(calc); if (!seen) flags.pbf = "calc";
    }
    if (v.weight != null && v.height) v.bmi = r1(v.weight / (v.height / 100) ** 2);

    // InBody score "51/100", waist-hip ratio, visceral fat level, BMR
    const sc = text.match(/\b(\d{2,3})\s*\/\s*100/); if (sc && +sc[1] <= 100 && +sc[1] >= 20) v.score = +sc[1];
    if (v.score == null) {   // "51/100" often comes out as "51100" (the slash is lost)
      const t = toks.find(t => /^(\d{2})[\/|lI1]?100{1,2}$/.test(t.t) && cx(t) > W * 0.55);
      if (t) { const n = +t.t.slice(0, 2); if (n >= 20 && n <= 100) { v.score = n; flags.score = "check"; } }
    }
    const whr = toks.find(t => /^[01]\.\d\d$/.test(t.t) && +t.t >= 0.6 && +t.t <= 1.4 && cx(t) > W * 0.55); if (whr) v.whr = +whr.t;
    const vfl = label(/^level$/i, 1, 59, words) ?? label(/visceral/i, 1, 59, words);
    if (vfl != null) v.vfl = vfl;
    else if (whr) {
      // Arabic / no-label sheets: the visceral fat level is the small integer under the waist-hip ratio, left side of the right column
      const c = toks.filter(t => /^\d{1,2}$/.test(t.t) && t.y0 > whr.y1 && t.y0 - whr.y1 < W * 0.1 && cx(t) < W * 0.8 && cx(t) > W * 0.6 && (t.c == null || t.c >= 60)).sort((a, b) => a.y0 - b.y0)[0];
      if (c) { v.vfl = +c.t; flags.vfl = "check"; }
      else hints.vflRect = { left: Math.round(W * 0.6), top: Math.round(whr.y1), width: Math.round(W * 0.2), height: Math.round(W * 0.09) };
    }
    const kc = text.match(/\b(\d{3,4})\s*kcal/i) || null;
    const bmrL = label(/^metabolic$|^bmr$/i, 800, 4000);
    if (bmrL) v.bmr = bmrL; else if (kc && +kc[1] >= 800) v.bmr = +kc[1];
    else if (ffm) { v.bmr = Math.round(370 + 21.6 * ffm); flags.bmr = "calc"; }   // the formula InBody uses

    const found = ["weight", "height", "pbf", "bfm", "smm", "tbw", "score"].filter(k => v[k] != null).length + SEGS.filter(k => seg[k] && ["lean", "leanPct", "fat", "fatPct"].every(f => seg[k][f] != null)).length;
    return { values: v, seg, flags, notes, rtl, found, hints };
  }

  // Several OCR passes at different sizes each miss different numbers: vote field by field.
  function merge(rs) {
    const vote = list => { const c = new Map(); list.filter(x => x != null).forEach(x => c.set(x, (c.get(x) || 0) + 1)); let best = null, n = 0; for (const [k, m] of c) if (m > n) { best = k; n = m; } return best; };
    const out = { values: {}, seg: {}, flags: {}, notes: [], rtl: vote(rs.map(r => r.rtl)), hints: rs.find(r => r.hints.vflRect)?.hints || {} };
    const keys = new Set(rs.flatMap(r => Object.keys(r.values)));
    for (const k of keys) { const x = vote(rs.map(r => r.values[k])); if (x != null) out.values[k] = x; const f = rs.find(r => r.values[k] === x && r.flags[k]); if (f) out.flags[k] = f.flags[k]; }
    for (const s of SEGS) for (const f of ["lean", "leanPct", "fat", "fatPct"]) {
      const x = vote(rs.map(r => r.seg[s]?.[f])); if (x != null) (out.seg[s] = out.seg[s] || {})[f] = x;
    }
    const v = out.values, sum = k => SEGS.reduce((a, s) => a + (out.seg[s]?.[k] || 0), 0);
    checkPairs(out);
    if (v.smm != null && rs.filter(r => r.values.smm === v.smm).length < 2) out.flags.smm = "check";
    const miss = SEGS.flatMap(s => ["lean", "leanPct", "fat", "fatPct"].filter(f => out.seg[s]?.[f] == null)).length;
    if (miss) out.notes.push(`${miss} segment value${miss > 1 ? "s" : ""} couldn't be read. Type ${miss > 1 ? "them" : "it"} in.`);
    if (v.bfm != null && !miss) fixDigits(out, v.bfm * 0.965);
    // segment fat leaves out the head, so it adds up to a bit less than the whole-body fat mass
    if (v.bfm != null && !miss && (sum("fat") > v.bfm * 1.03 + 0.3 || sum("fat") < v.bfm * 0.82)) out.notes.push(`The segment fat values add up to ${r1(sum("fat"))} kg but body fat mass is ${v.bfm} kg. Check the segment fat values (6 and 8 are easy to mix up).`);
    out.found = ["weight", "height", "pbf", "bfm", "smm", "tbw", "score"].filter(k => v[k] != null).length + SEGS.filter(k => out.seg[k] && ["lean", "leanPct", "fat", "fatPct"].every(f => out.seg[k][f] != null)).length;
    return out;
  }

  // Left and right limbs share the same standard, so kg / % must match between them.
  // When one side doesn't, fix the side that makes the total closest to the whole-body value, and flag it.
  function checkPairs(out) {
    const v = out.values, S = out.seg, ffm = v.weight != null && v.bfm != null ? v.weight - v.bfm : null;
    out.segFlags = out.segFlags || {};
    for (const [kind, pk, target] of [["fat", "fatPct", v.bfm], ["lean", "leanPct", ffm != null ? ffm * 0.9 : null]]) {
      for (const [a, b] of [["ra", "la"], ["rl", "ll"]]) {
        const A = S[a], B = S[b]; if (!A || !B || [A[kind], A[pk], B[kind], B[pk]].some(x => x == null || !x)) continue;
        const ra = A[kind] / A[pk], rb = B[kind] / B[pk];
        if (Math.abs(ra / rb - 1) < 0.12) continue;
        const dec = kind === "fat" ? 1 : (String(A[kind]).split(".")[1] || "").length > 1 ? 2 : 1, rd = x => Math.round(x * 10 ** dec) / 10 ** dec;
        const fixA = rd(A[pk] * rb), fixB = rd(B[pk] * ra), tot = SEGS.reduce((t, s) => t + (S[s]?.[kind] || 0), 0);
        const useA = target == null ? Math.abs(A[kind] - B[kind]) > 0 && Math.abs(fixA - B[kind]) < Math.abs(fixB - A[kind]) : Math.abs(tot - A[kind] + fixA - target) <= Math.abs(tot - B[kind] + fixB - target);
        if (useA) { A[kind] = fixA; out.segFlags[a + "." + kind] = "check"; } else { B[kind] = fixB; out.segFlags[b + "." + kind] = "check"; }
      }
    }
  }

  // OCR mixes up 6/8, 3/8, 5/6 in bold numbers. If the segment fat doesn't add up, try the usual
  // mix-ups on a left/right pair (same digit on both sides) and keep a swap that makes it add up.
  function fixDigits(out, target) {
    const S = out.seg, tot = () => SEGS.reduce((t, k) => t + (S[k]?.fat || 0), 0);
    const err0 = Math.abs(tot() - target); if (err0 < target * 0.03) return;
    const SW = [["8", "6"], ["6", "8"], ["8", "3"], ["3", "8"], ["6", "5"], ["5", "6"], ["9", "8"], ["8", "9"]];
    let best = null;
    for (const grp of [["rl", "ll"], ["ra", "la"], ["tr"], ["rl"], ["ll"], ["ra"], ["la"]]) for (const [a, b] of SW) {
      const nv = grp.map(k => { const x = String(S[k]?.fat ?? ""); return x.includes(a) ? parseFloat(x.replace(a, b)) : null; });
      if (nv.some(x => x == null || !isFinite(x))) continue;
      const t = tot() - grp.reduce((s, k) => s + S[k].fat, 0) + nv.reduce((s, x) => s + x, 0), e = Math.abs(t - target);
      if (e < target * 0.03 && e < err0 * 0.5 && (!best || e < best.e)) best = { grp, nv, e };
    }
    if (best) best.grp.forEach((k, i) => { S[k].fat = best.nv[i]; out.segFlags = out.segFlags || {}; out.segFlags[k + ".fat"] = "check"; });
  }

  /* ---------- sources ---------- */
  const loadScript = src => new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Couldn't load the reader. Check the internet connection.")); document.head.appendChild(s); });
  let tessP = null;
  const tess = () => tessP || (tessP = root.Tesseract ? Promise.resolve(root.Tesseract) : loadScript(cdn("tess")).then(() => root.Tesseract));

  async function toCanvas(file, target = 2600) {
    const bmp = file instanceof ImageBitmap ? file : await createImageBitmap(file);
    const k = Math.min(4, Math.max(0.5, target / bmp.width));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(bmp, 0, 0, c.width, c.height);
    // grayscale + contrast stretch
    const im = g.getImageData(0, 0, c.width, c.height), d = im.data; let lo = 255, hi = 0;
    for (let i = 0; i < d.length; i += 4) { const y = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; d[i] = y; if (i % 64 === 0) { lo = Math.min(lo, y); hi = Math.max(hi, y); } }
    const s = 255 / Math.max(40, hi - lo);
    for (let i = 0; i < d.length; i += 4) { const y = Math.max(0, Math.min(255, (d[i] - lo) * s)); d[i] = d[i + 1] = d[i + 2] = y; }
    g.putImageData(im, 0, 0);
    return c;
  }
  const words = data => (data.words || []).map(w => ({ t: w.text, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1, c: w.confidence }));

  // OCR is sensitive to text size, so read the numbers at a few sizes and vote (stops early when a pass is complete)
  async function ocr(src, say) {
    const T = await tess();
    say("Loading the reader…");
    const bmp = src instanceof HTMLCanvasElement ? await createImageBitmap(src) : await createImageBitmap(src);
    const sizes = [2600, 2200, 3000], rs = [];
    let pass = 0;
    const w = await T.createWorker("eng", 1, { langPath: cdn("lang"), gzip: true, logger: m => { if (m.status === "recognizing text") say(`Reading the sheet (${pass}/${sizes.length + 1})… ${Math.round(m.progress * 100)}%`); } });
    try {
      const c0 = await toCanvas(bmp, sizes[0]);
      pass = 1;
      await w.setParameters({ tessedit_char_whitelist: "", tessedit_pageseg_mode: "11" });
      const lab = words((await w.recognize(c0)).data);
      await w.setParameters({ tessedit_char_whitelist: "0123456789.%kgcmL~()/:-", tessedit_pageseg_mode: "11" });
      let canvas0 = c0;
      for (let i = 0; i < sizes.length; i++) {
        pass = i + 2;
        const c = i === 0 ? c0 : await toCanvas(bmp, sizes[i]), k = c.width / c0.width;
        const toks = words((await w.recognize(c)).data);
        const r = parse(toks, lab.map(t => ({ ...t, x0: t.x0 * k, x1: t.x1 * k, y0: t.y0 * k, y1: t.y1 * k })), c.width);
        r.k = k; rs.push(r);
        const m = merge(rs);
        const complete = m.found >= 12 && !m.notes.length && m.values.vfl != null && m.values.score != null;
        if (complete && rs.length >= 2) break;
        if (i === 0) canvas0 = c;
      }
      const r = merge(rs);
      if (r.values.vfl == null && r.hints.vflRect) {
        // visceral fat digits are small and bold: read that spot again on its own
        await w.setParameters({ tessedit_char_whitelist: "0123456789", tessedit_pageseg_mode: "11" });
        const q = rs.find(x => x.hints.vflRect) || {}, kk = 1 / (q.k || 1), R = q.hints.vflRect;
        const c = await w.recognize(canvas0, { rectangle: { left: Math.round(R.left * kk), top: Math.round(R.top * kk), width: Math.round(R.width * kk), height: Math.round(R.height * kk) } });
        const hit = words(c.data).filter(t => /^\d{1,2}$/.test(t.t) && +t.t >= 1 && +t.t <= 59).sort((p, q) => p.y0 - q.y0)[0];
        if (hit) { r.values.vfl = +hit.t; r.flags.vfl = "check"; }
      }
      return r;
    } finally { w.terminate(); }
  }

  let pdfP = null;
  const pdfjs = () => pdfP || (pdfP = import(cdn("pdf")).then(m => { m.GlobalWorkerOptions.workerSrc = cdn("pdfWorker"); return m; }));
  async function readPdf(file, say) {
    const lib = await pdfjs();
    const doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise, page = await doc.getPage(1);
    const vp = page.getViewport({ scale: 2 }), tc = await page.getTextContent(), toks = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const [a, b, c, d, e, f] = lib.Util.transform(vp.transform, it.transform), h = Math.hypot(c, d), w = it.width * vp.scale;
      // split an item into tokens, giving each a share of the width
      const parts = it.str.split(/(\s+)/); let x = e;
      for (const p of parts) { const pw = w * p.length / it.str.length; if (p.trim()) toks.push({ t: p.trim(), x0: x, x1: x + pw, y0: f - h, y1: f, c: 99 }); x += pw; }
    }
    if (toks.filter(t => /\d/.test(t.t)).length > 30) return parse(toks, toks, vp.width, { pdf: true });
    // scanned PDF: render the page and OCR it
    say("This PDF is a scan. Reading it as an image…");
    const c = document.createElement("canvas"); const vp2 = page.getViewport({ scale: 2600 / page.getViewport({ scale: 1 }).width });
    c.width = vp2.width; c.height = vp2.height; await page.render({ canvasContext: c.getContext("2d"), viewport: vp2 }).promise;
    return ocr(c, say);
  }

  async function read(file, onMsg) {
    const say = m => { try { onMsg && onMsg(m); } catch (e) { /* ignore */ } };
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
    say(isPdf ? "Opening the PDF…" : "Preparing the photo…");
    return isPdf ? readPdf(file, say) : ocr(file, say);
  }

  const api = { read, parse, merge, fixDec, _toCanvas: toCanvas };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PTInBody = api;
})(typeof window !== "undefined" ? window : globalThis);
