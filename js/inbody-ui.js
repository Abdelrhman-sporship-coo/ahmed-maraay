/* PT+ dashboard glue for the InBody reader and the 3D body.
   Loaded after app.js (shares its globals: S, ui, render, toast, esc, setPath, getPath, num, IMG, loadImg).
   - When a trainer uploads an InBody sheet in an assessment, it is read automatically and a review
     panel shows what was found; "Fill the form" writes the numbers into the assessment draft.
   - The InBody section gets segmental inputs (lean and fat per arm, trunk, leg) and a live 3D body. */
(function () {
  "use strict";
  if (!window.PT) return;
  const { S, ui, render, toast, esc, num, IMG, IMG_WAIT, loadImg } = window.PT;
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
    return has ? `<button class="btn small" data-ibact="read">Read numbers from sheet</button>` : `<p class="meta ibr-tip">Upload the InBody sheet and the numbers fill in by themselves.</p>`;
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
    return { sex: sexOf(d, clientOf(key)), height: n(d.data.height), weight: n(d.data.weight), pbf: n(ib.pbf), seg };
  }

  function paintMsg(key) { document.querySelectorAll(`.ib-tools[data-key="${CSS.escape(key)}"] .ibr-msg`).forEach(e => e.textContent = st[key]?.msg || ""); }
  function paint() {
    document.querySelectorAll(".ib-tools[data-key]").forEach(box => {
      const key = box.dataset.key; if (!draftOf(key)) return;
      box.innerHTML = panel(key);
      // segment inputs + 3D body go right after the InBody fields
      const wrap = box.closest(".ibwrap");
      if (wrap && !wrap.nextElementSibling?.classList.contains("ibextra")) {
        wrap.insertAdjacentHTML("afterend", `<div class="ibextra" data-key="${esc(key)}">${segInputs(key)}<div class="ib3d"><h4 class="mini">3D body</h4><div class="ib3d-slot"></div><p class="meta">Built from height, weight, body fat and the segment values. Drag to turn it, scroll or pinch to zoom.</p></div></div>`);
      }
    });
    mountAvatars();
  }
  function mountAvatars() {
    document.querySelectorAll(".ibextra[data-key] .ib3d-slot").forEach(slot => {
      const key = slot.closest(".ibextra").dataset.key, o = avatarOpts(key); if (!o) return;
      let a = avatars[key];
      if (!a) {
        const host = document.createElement("div"); host.className = "ib3d-host";
        a = avatars[key] = { host, sig: JSON.stringify(o), view: null };
        a.ready = PTAvatar.mount(host, { ...o, mode: Object.values(o.seg).some(s => s.fatPct != null || s.fat != null) ? "fat" : "clay", onSex: sex => {
          const d = draftOf(key); if (!d) return; ibOf(d).sex = sex; d.dirty = true; document.querySelectorAll(`[data-draft="${CSS.escape(key)}"] .unsaved`).forEach(u => u.hidden = false);
        } }).then(v => a.view = v).catch(e => { host.innerHTML = `<p class="meta">3D body couldn't load (${esc(e?.message || "error")}).</p>`; });
      }
      if (a.host.parentNode !== slot) slot.appendChild(a.host);   // re-attach the same canvas after a re-render (keeps WebGL alive)
      refresh(key);
    });
    // free bodies whose form is gone
    for (const k of Object.keys(avatars)) if (!document.body.contains(avatars[k].host) && !draftOf(k)) { avatars[k].view?.destroy(); delete avatars[k]; }
  }
  let tmr = {};
  function refresh(key, later) {
    const a = avatars[key]; if (!a || !a.view) { a && a.ready && a.ready.then(() => refresh(key)); return; }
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
    const b = e.target.closest && e.target.closest("[data-ibact]"); if (!b) return;
    const key = b.closest(".ib-tools")?.dataset.key; if (!key) return;
    const a = b.dataset.ibact;
    if (a === "read") readStored(key); else if (a === "apply") apply(key); else if (a === "dismiss") { st[key] = {}; paint(); }
  });
  document.addEventListener("input", e => {
    const el = e.target; if (!el.dataset || !el.dataset.b) return;
    const box = el.closest("[data-draft]"); if (!box) return;
    if (/^(ib\.|height$|weight$)/.test(el.dataset.b)) refresh(box.dataset.draft, true);
  });
  // app.js re-renders by replacing HTML: put our parts back whenever an empty .ib-tools appears
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (document.querySelector(".ib-tools[data-key]:empty")) paint(); }); })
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
  .ibr .row{display:flex;gap:8px;flex-wrap:wrap}
  .spin{width:16px;height:16px;border-radius:50%;border:2px solid var(--line);border-top-color:var(--accent);animation:ibspin .8s linear infinite;flex:none}
  @keyframes ibspin{to{transform:rotate(360deg)}}
  .ibextra{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;align-items:start;margin:8px 0 12px}
  @media (max-width:860px){.ibextra{grid-template-columns:1fr}}
  .ibseg.edit{width:100%;border-collapse:collapse}
  .ibseg.edit th{font-size:12px;color:var(--muted);text-align:left;padding:4px 6px 4px 0;white-space:nowrap}
  .ibseg.edit td{padding:3px 4px 3px 0}
  .ibseg.edit input{width:100%;min-width:64px}
  .ib3d-host{width:100%}
  .ib3d .meta{font-size:12px;margin-top:6px}`;
  document.head.appendChild(css);
})();
