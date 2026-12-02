/* PT+ dashboard glue for the InBody reader and the 3D body.
   Loaded after app.js (shares its globals: S, ui, render, toast, esc, setPath, getPath, num, IMG, loadImg).
   - When a trainer uploads an InBody sheet in an assessment, it is read automatically and a review
     panel shows what was found; "Fill the form" writes the numbers into the assessment draft.
   - The InBody section gets segmental inputs (lean and fat per arm, trunk, leg) and a live 3D body. */
(function () {
  "use strict";
  if (!window.PT) return;
  const { S, ui, render, toast, esc, num, IMG, IMG_WAIT, loadImg, POSTURE } = window.PT;
  const SEGS = [["ra", "Right arm"], ["la", "Left arm"], ["tr", "Trunk"], ["rl", "Right leg"], ["ll", "Left leg"]];
  const SEGF = [["lean", "Lean kg"], ["leanPct", "Lean %"], ["fat", "Fat kg"], ["fatPct", "Fat %"]];
  const VAL = [["weight", "Weight", "kg"], ["height", "Height", "cm"], ["pbf", "Body fat", "%"], ["bfm", "Body fat mass", "kg"], ["smm", "Skeletal muscle mass", "kg"],
    ["tbw", "Total body water", "L"], ["vfl", "Visceral fat level", ""], ["bmr", "BMR", "kcal"], ["score", "InBody score", "/100"], ["whr", "Waist-hip ratio", ""], ["date", "Test date", ""]];
  const st = {};             // per draft key: { busy, msg, res, err }
  const avatars = {};        // per draft key: { host, view, sig }

  const draftOf = key => ui.drafts[key];
  const ibOf = d => (d.data.ib = d.data.ib || {});
  const sexOf = (d, cid) => d.data.ib?.sex || S.clients[cid]?.sex || "m";
  const clientOf = key => key.slice(3, key.lastIndexOf("_")).replace(/_.*$/, "");

  /* ---------- reading ---------- */
  async function readFile(key, file) {
    if (!window.PTInBody) return;
    st[key] = { busy: true, msg: "Starting…" }; paint();
    try {
      const res = await PTInBody.read(file, m => { if (st[key]) { st[key].msg = m; paintMsg(key); } });
      st[key] = { res };
    } catch (e) { console.warn(e); st[key] = { err: e?.message || "Couldn't read this sheet." }; }
    paint();
  }
  async function readStored(key) {
    const d = draftOf(key), id = d && d.data.ib?.file; if (!id) return;
    st[key] = { busy: true, msg: "Getting the sheet…" }; paint();
    try {
      let url = IMG[id];
      if (!url) { loadImg(id); await IMG_WAIT[id]; url = IMG[id]; }
      if (!url) throw new Error("Couldn't open the saved sheet. Upload it again.");
      const b = await (await fetch(url)).blob();
      const type = d.data.ib?.fileType === "application/pdf" ? "application/pdf" : b.type || "image/jpeg";
      await readFile(key, new File([b], type === "application/pdf" ? "inbody.pdf" : "inbody.jpg", { type }));
    } catch (e) { st[key] = { err: e?.message || "Couldn't read this sheet." }; paint(); }
  }
  function apply(key) {
    const d = draftOf(key), r = st[key]?.res; if (!d || !r) return;
    const v = r.values, ib = ibOf(d);
    if (v.weight != null) d.data.weight = String(v.weight);
    if (v.height != null) d.data.height = String(v.height);
    for (const k of ["pbf", "bfm", "smm", "vfl", "bmr", "tbw", "score", "whr"]) if (v[k] != null) ib[k] = String(v[k]);
    if (v.date) { ib.date = v.date; if (!d.data.date) d.data.date = v.date; }
    if (v.sex) ib.sex = v.sex;
    if (Object.keys(r.seg || {}).length) ib.seg = JSON.parse(JSON.stringify(r.seg));
    d.dirty = true; st[key] = { applied: true };
    render(); toast("Numbers filled in. Check them, then save.");
  }

  // clear everything an InBody sheet put in this assessment: the sheet, its numbers, the segment table, weight and height
  const hasIb = d => { const ib = d?.data.ib || {}; return !!(ib.file || Object.keys(ib).some(k => k !== "sex" && k !== "file" && ib[k] !== "" && ib[k] != null)); };
  function clearIb(key) {
    const d = draftOf(key); if (!d) return;
    delete d.data.ib; delete d.data.weight; delete d.data.height;
    d.dirty = true; st[key] = {};
    render(); toast("InBody numbers cleared. Save to keep it this way.");
  }

  // reset buttons: put one section's bars back to the start
  let dockHidden = false;
  function resetBars(key, what) {
    const d = draftOf(key); if (!d) return;
    if (what === "posture") d.data.posture = {};
    else { delete d.data.height; delete d.data.weight; const ib = d.data.ib || {}; for (const k of ["pbf", "bfm", "smm", "vfl", "bmr", "tbw", "score", "whr"]) delete ib[k]; d.data.shape = {}; }
    d.dirty = true; render(); toast(what === "posture" ? "Posture bars reset." : "Weight bars and body shape reset.");
  }

  /* ---------- UI ---------- */
  const fmt = v => v == null || v === "" ? "—" : String(v);
  function panel(key) {
    const s = st[key] || {}, d = draftOf(key), has = d && d.data.ib?.file;
    if (s.busy) return `<div class="ibr busy"><span class="spin" aria-hidden="true"></span><span class="ibr-msg">${esc(s.msg || "Reading…")}</span></div>`;
    if (s.err) return `<div class="ibr err">${esc(s.err)} ${has ? `<button class="btn small" data-ibact="read">Try again</button>` : ""}</div>`;
    if (s.res) {
      const r = s.res, v = r.values, fl = r.flags || {}, sf = r.segFlags || {};
      const tag = k => fl[k] === "calc" ? `<i class="ibt calc" title="Worked out from the other numbers">calc</i>` : fl[k] === "check" ? `<i class="ibt chk" title="Double-check this one">check</i>` : "";
      const rows = VAL.filter(([k]) => v[k] != null).map(([k, l, u]) => `<tr><th>${esc(l)}</th><td>${esc(fmt(v[k]))}${u ? " " + esc(u) : ""} ${tag(k)}</td></tr>`).join("");
      const segRows = Object.keys(r.seg || {}).length ? `<table class="ibseg"><thead><tr><th></th><th>Lean kg</th><th>%</th><th>Fat kg</th><th>%</th></tr></thead><tbody>${SEGS.map(([k, l]) => {
        const x = r.seg[k] || {}, c = f => sf[k + "." + f] ? ` class="chk" title="Double-check this one"` : "";
        return `<tr><th>${esc(l)}</th><td${c("lean")}>${fmt(x.lean)}</td><td>${fmt(x.leanPct)}</td><td${c("fat")}>${fmt(x.fat)}</td><td>${fmt(x.fatPct)}</td></tr>`; }).join("")}</tbody></table>` : "";
      const sexTxt = v.sex ? `<p class="meta">Sheet is for a <b>${v.sex === "f" ? "woman" : "man"}</b>.</p>` : "";
      return `<div class="ibr done">
        <div class="ibr-h"><b>Read from the sheet</b><span class="meta">${r.found >= 10 ? "Looks complete" : "Some numbers are missing"}</span></div>
        ${r.notes?.length ? `<ul class="ibr-notes">${r.notes.map(n => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
        <table class="ibv">${rows}</table>${segRows}${sexTxt}
        <div class="row"><button class="btn small primary" data-ibact="apply">Fill the form</button><button class="btn small" data-ibact="dismiss">Close</button></div>
        <p class="meta ibr-tip">Numbers marked <i class="ibt chk">check</i> were hard to read. You can fix any number in the form after filling it.</p>
      </div>`;
    }
    const clr = hasIb(d) || d?.data.weight || d?.data.height ? (s.confirmClear
      ? `<div class="ibr-clear"><span>Clear the sheet and all its numbers (weight, height, body fat, muscle, segments)?</span><div class="row"><button class="btn small danger" data-ibact="clearyes">Yes, clear</button><button class="btn small" data-ibact="clearno">Keep</button></div></div>`
      : `<button class="btn small" data-ibact="clear">Clear InBody data</button>`) : "";
    return `<div class="row">${has ? `<button class="btn small" data-ibact="read">Read numbers from sheet</button>` : ""}${clr}</div>${has ? "" : `<p class="meta ibr-tip">Upload the InBody sheet and the numbers fill in by themselves.</p>`}`;
  }
  function segInputs(key) {
    const d = draftOf(key), seg = d?.data.ib?.seg || {};
    return `<div class="ibsegin"><h4 class="mini">Segmental analysis (from the InBody body figures)</h4>
      <div class="hscroll"><table class="ibseg edit"><thead><tr><th></th>${SEGF.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead><tbody>
      ${SEGS.map(([k, l]) => `<tr><th>${esc(l)}</th>${SEGF.map(([f]) => `<td><input data-b="ib.seg.${k}.${f}" inputmode="decimal" value="${esc(seg[k]?.[f] ?? "")}" aria-label="${esc(l + " " + f)}"></td>`).join("")}</tr>`).join("")}
      </tbody></table></div></div>`;
  }
  function avatarOpts(key) {
    const d = draftOf(key); if (!d) return null;
    const ib = d.data.ib || {}, n = x => num(x);
    const seg = {}; for (const [k] of SEGS) { const s = ib.seg?.[k] || {}; seg[k] = { lean: n(s.lean), leanPct: n(s.leanPct), fat: n(s.fat), fatPct: n(s.fatPct) }; }
    return { sex: sexOf(d, clientOf(key)), height: n(d.data.height), weight: n(d.data.weight), pbf: n(ib.pbf), seg, posture: postureOf(d), shape: d.data.shape || {} };
  }

  function paintMsg(key) { document.querySelectorAll(`.ib-tools[data-key="${CSS.escape(key)}"] .ibr-msg`).forEach(e => e.textContent = st[key]?.msg || ""); }
  function paint() {
    document.querySelectorAll(".ib-tools[data-key]").forEach(box => {
      const key = box.dataset.key; if (!draftOf(key)) return;
      box.innerHTML = panel(key);
      // segment inputs + 3D body go right after the InBody fields
      const wrap = box.closest(".ibwrap");
      if (wrap && !wrap.nextElementSibling?.classList.contains("ibextra")) {
        wrap.insertAdjacentHTML("afterend", `<div class="ibextra" data-key="${esc(key)}">${segInputs(key)}</div>`);
      }
    });
    // the 3D body sits in its own column beside the whole assessment and stays in view while scrolling
    // (the old flat figure stays hidden, app.js still updates it); each section gets a reset button
    document.querySelectorAll(".aform[data-draft]").forEach(f => {
      const key = f.dataset.draft; if (!draftOf(key)) return;
      if (!f.querySelector(":scope > .ib3d-dock")) {
        f.classList.add("has3d");
        f.insertAdjacentHTML("afterbegin", `<aside class="ib3d-dock${dockHidden ? " min" : ""}" data-key="${esc(key)}"><div class="ib3d-in">
          <div class="ib3d-head"><b>3D body</b><button type="button" class="btn small" data-ib3d="toggle">${dockHidden ? "Show body" : "Hide body"}</button></div>
          <div class="ib3d-slot"></div><p class="meta">Drag to turn · scroll or pinch to zoom. Move any bar and the body changes. Shape makes it thinner or heavier, overall or in one area.</p></div></aside>`);
      }
      const help = f.querySelector(".slhelp");
      if (help && !help.nextElementSibling?.classList.contains("ib-reset")) help.insertAdjacentHTML("afterend", `<div class="ib-reset"><button type="button" class="btn small" data-ibreset="posture">Reset posture bars</button></div>`);
      const ibw = f.querySelector(".ibwrap");
      if (ibw && !ibw.previousElementSibling?.classList.contains("ib-reset")) ibw.insertAdjacentHTML("beforebegin", `<div class="ib-reset"><button type="button" class="btn small" data-ibreset="weight">Reset weight bars</button></div>`);
    });
    mountAvatars(); barHeight();
  }
  // the dock sits just under the app's sticky top bar, whatever its height
  function barHeight() { const b = document.querySelector(".bar"); if (b) document.documentElement.style.setProperty("--ptbar", b.offsetHeight + "px"); }
  addEventListener("resize", barHeight);
  // posture issues as coloured dots on the body: the avatar places each region on the skin (head, upper, lower,
  // shoulders, pelvis, knees, feet; L/R = client's side, both sides when none is given)
  const SIDED = { shoulders: 1, pelvis: 1, knees: 1, feet: 1 }, MIDS = { head: 1, upper: 1, lower: 1 };
  const SEVC = ["", "#E0A82E", "#E07B2E", "#E0443A"];
  // posture bars as pose amounts for the 3D body: { key: { v 0-100, side } }
  function postureOf(d) { const p = d.data.posture || {}, o = {}; for (const it of POSTURE || []) { const x = p[it.k]; const v = x ? (num(x.v) ?? [0, 33, 67, 100][Number(x.sev) || 0]) : 0; if (v) o[it.k] = { v, side: x.side || "" }; } return o; }
  function marksOf(d) {
    const p = d.data.posture || {}, out = {};
    for (const it of POSTURE || []) {
      const sev = Number(p[it.k]?.sev) || 0; if (!sev) continue;
      if (!SIDED[it.r] && !MIDS[it.r]) continue;
      const side = p[it.k]?.side, sides = MIDS[it.r] ? [""] : side === "L" || side === "R" ? [side] : ["L", "R"];
      for (const sd of sides) { const k = it.r + ":" + sd; out[k] = Math.max(out[k] || 0, sev); }
    }
    return Object.entries(out).map(([k, s]) => { const [r, side] = k.split(":"); return side ? { r, side, s, c: SEVC[s] } : { r, s, c: SEVC[s] }; });
  }
  function mountAvatars() {
    document.querySelectorAll(".ib3d-dock[data-key] .ib3d-slot").forEach(slot => {
      const key = slot.closest(".ib3d-dock").dataset.key, o = avatarOpts(key); if (!o) return;
      let a = avatars[key];
      if (!a) {
        const host = document.createElement("div"); host.className = "ib3d-host";
        a = avatars[key] = { host, sig: JSON.stringify(o), view: null };
        a.ready = PTAvatar.mount(host, { ...o, mode: "clay", onSex: sex => {
          const d = draftOf(key); if (!d) return; ibOf(d).sex = sex; d.dirty = true; document.querySelectorAll(`[data-draft="${CSS.escape(key)}"] .unsaved`).forEach(u => u.hidden = false);
        }, onShape: shape => {
          const d = draftOf(key); if (!d) return; d.data.shape = shape; a.sig = JSON.stringify(avatarOpts(key)); d.dirty = true; document.querySelectorAll(`[data-draft="${CSS.escape(key)}"] .unsaved`).forEach(u => u.hidden = false);
        } }).then(v => a.view = v).catch(e => { a.failed = true; host.innerHTML = `<p class="meta">3D body couldn't load (${esc(e?.message || "error")}).</p>`; });
      }
      if (a.host.parentNode !== slot) slot.appendChild(a.host);   // re-attach the same canvas after a re-render (keeps WebGL alive)
      refresh(key);
    });
    // free bodies whose form is gone
    for (const k of Object.keys(avatars)) if (!document.body.contains(avatars[k].host) && !draftOf(k)) { avatars[k].view?.destroy(); delete avatars[k]; }
  }
  let tmr = {};
  function refresh(key, later) {
    const a = avatars[key]; if (!a || a.failed) return;
    if (!a.view) { if (a.ready && !a.waiting) { a.waiting = true; a.ready.then(() => { a.waiting = false; if (a.view) refresh(key); }); } return; }
    clearTimeout(tmr[key]);
    tmr[key] = setTimeout(() => { const o = avatarOpts(key); if (!o) return; const sig = JSON.stringify(o); if (sig !== a.sig) { a.sig = sig; a.view.update(o); } }, later ? 350 : 0);
  }

  /* ---------- events ---------- */
  document.addEventListener("change", e => {
    const el = e.target; if (!el.matches || !el.matches('input[type=file][data-up="ib.file"]')) return;
    const box = el.closest("[data-draft]"), f = el.files && el.files[0]; if (!box || !f) return;
    readFile(box.dataset.draft, f);
  }, true);
  document.addEventListener("click", e => {
    const ps = e.target.closest && e.target.closest('[data-act="pside"]');
    if (ps) { const box = ps.closest("[data-draft]"); if (box) setTimeout(() => refresh(box.dataset.draft), 0); return; }
    const rs = e.target.closest && e.target.closest("[data-ibreset]");
    if (rs) { const box = rs.closest("[data-draft]"); if (box) resetBars(box.dataset.draft, rs.dataset.ibreset); return; }
    const tg = e.target.closest && e.target.closest('[data-ib3d="toggle"]');
    if (tg) { dockHidden = !dockHidden; document.querySelectorAll(".ib3d-dock").forEach(dk => dk.classList.toggle("min", dockHidden)); document.querySelectorAll('[data-ib3d="toggle"]').forEach(x => x.textContent = dockHidden ? "Show body" : "Hide body"); return; }
    const b = e.target.closest && e.target.closest("[data-ibact]"); if (!b) return;
    const key = b.closest(".ib-tools")?.dataset.key; if (!key) return;
    const a = b.dataset.ibact;
    if (a === "read") readStored(key); else if (a === "apply") apply(key); else if (a === "dismiss") { st[key] = {}; paint(); }
    else if (a === "clear") { st[key] = { confirmClear: true }; paint(); } else if (a === "clearno") { st[key] = {}; paint(); } else if (a === "clearyes") clearIb(key);
  });
  document.addEventListener("input", e => {
    const el = e.target; if (!el.dataset || !el.dataset.b) return;
    const box = el.closest("[data-draft]"); if (!box) return;
    if (/^(ib\.|height$|weight$|posture\.)/.test(el.dataset.b)) refresh(box.dataset.draft, !el.dataset.b.startsWith("posture."));
  });
  // app.js re-renders by replacing HTML: put our parts back whenever an empty .ib-tools appears
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (document.querySelector(".ib-tools[data-key]:empty") || [...document.querySelectorAll(".aform[data-draft]")].some(f => !f.querySelector(":scope > .ib3d-dock") || (f.querySelector(".slhelp") && !f.querySelector(".slhelp + .ib-reset")) || (f.querySelector(".ibwrap") && !f.querySelector(".ib-reset + .ibwrap")))) paint(); }); })
    .observe(document.body, { childList: true, subtree: true });

  const css = document.createElement("style");
  css.textContent = `
  .ib-tools{margin-top:10px;max-width:420px}
  .ibr{border:1px solid var(--line);border-radius:12px;padding:12px;background:var(--surface-2);font-size:14px}
  .ibr.busy{display:flex;align-items:center;gap:10px;color:var(--muted)}
  .ibr.err{color:var(--danger)}
  .ibr-h{display:flex;justify-content:space-between;gap:8px;align-items:baseline;margin-bottom:8px}
  .ibr table{width:100%;border-collapse:collapse;margin:6px 0 10px}
  .ibr th,.ibr td{text-align:left;padding:3px 6px 3px 0;font-size:13px;border-bottom:1px solid var(--line)}
  .ibr th{color:var(--muted);font-weight:600}
  .ibr-notes{margin:0 0 8px;padding-left:18px;color:var(--warn);font-size:13px}
  .ibt{font-style:normal;font-size:10px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;padding:1px 6px;border-radius:999px;margin-left:4px;vertical-align:1px}
  .ibt.chk,.ibseg td.chk{background:color-mix(in srgb,var(--warn) 22%,transparent);color:var(--ink)}
  .ibt.calc{background:color-mix(in srgb,var(--muted) 22%,transparent);color:var(--muted)}
  .ibr-tip{font-size:12px;margin:8px 0 0}
  .ibr .row,.ib-tools>.row{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start}
  .ibr-clear{border:1px solid var(--line);border-radius:12px;padding:10px 12px;background:var(--surface-2);font-size:13px;display:grid;gap:8px}
  .ibr-clear .danger{color:var(--danger);border-color:var(--danger)}
  .spin{width:16px;height:16px;border-radius:50%;border:2px solid var(--line);border-top-color:var(--accent);animation:ibspin .8s linear infinite;flex:none}
  @keyframes ibspin{to{transform:rotate(360deg)}}
  .ibextra{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;align-items:start;margin:8px 0 12px}
  @media (max-width:860px){.ibextra{grid-template-columns:1fr}}
  .ibseg.edit{width:100%;border-collapse:collapse}
  .ibseg.edit th{font-size:12px;color:var(--muted);text-align:left;padding:4px 6px 4px 0;white-space:nowrap}
  .ibseg.edit td{padding:3px 4px 3px 0}
  .ibseg.edit input{width:100%;min-width:64px}
  .ib3d-host{width:100%}
  .aform.has3d{display:grid;grid-template-columns:minmax(280px,340px) minmax(0,1fr);gap:0 20px;align-items:start}
  .aform.has3d>*{grid-column:2}
  .aform.has3d>.ib3d-dock{grid-column:1;grid-row:1/span 50;align-self:stretch}
  .ib3d-in{position:sticky;top:calc(var(--ptbar,60px) + 14px);max-height:calc(100vh - var(--ptbar,60px) - 28px);overflow:auto;scrollbar-width:thin}
  .ib3d-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:0 0 8px}
  .ib3d-head [data-ib3d]{display:none}
  .ib3d-dock .meta{font-size:12px;margin:6px 0 10px}
  .aform.has3d #bodymap{display:none}
  .ib-reset{display:flex;justify-content:flex-end;margin:-4px 0 10px}
  @media (max-width:900px){
    .aform.has3d{display:block}
    .ib3d-dock{position:sticky;top:var(--ptbar,60px);z-index:4;background:var(--bg);margin:0 -4px 12px;padding:6px 4px 4px}
    .ib3d-in{position:static;max-height:none;overflow:visible}
    .ib3d-head [data-ib3d]{display:inline-flex}
    .ib3d-dock .pta .cbox{aspect-ratio:auto;height:30vh;min-height:200px}
    .ib3d-dock .pta .pta-bot,.ib3d-dock .meta{display:none}
    .ib3d-dock.min .ib3d-slot{display:none}
  }
  .ib3d .meta{font-size:12px;margin-top:6px}`;
  document.head.appendChild(css);
})();
