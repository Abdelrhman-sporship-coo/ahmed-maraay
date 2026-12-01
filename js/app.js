(() => {
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const MODE = document.body.dataset.mode === "dashboard" ? "dashboard" : "site";
/* /demo: the dashboard with sample clients that lives only in this browser tab. It reads the trainer's public
   page (name, colors, photos) but never writes anything: every save, upload or delete is refused. */
const DEMO = MODE === "dashboard" && document.body.dataset.demo === "1";
const DEMO_MSG = "This is a view-only demo. Nothing can be saved or changed.";
const demoBlock = () => { toast(DEMO_MSG); return Promise.reject(new Error(DEMO_MSG)); };
/* PT+: every trainer lives under trainers/{slug}. The public page is /<slug> (or ?t=<slug>);
   the dashboard finds the trainer from staff/{email}, and the platform owner can open any trainer with ?t=<slug>. */
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,30}$/;
const urlSlug = () => {
  const q = new URLSearchParams(location.search).get("t");
  if (q && SLUG_RE.test(q.toLowerCase())) return q.toLowerCase();
  const seg = decodeURIComponent(location.pathname.split("/").filter(Boolean)[0] || "").toLowerCase();
  return SLUG_RE.test(seg) && !/\.html?$/.test(seg) && seg !== "dashboard" && seg !== "admin" ? seg : "";
};
const PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const IMG = {}, IMG_WAIT = {};
/* Images live in Firestore docs images/{id} as data URLs. blob() returns a ready object URL,
   or a blank pixel while it loads; elements carrying data-img="id" are patched when it arrives. */
const blob = id => { if (!id) return ""; if (IMG[id]) return IMG[id]; loadImg(id); return PIXEL; };
function loadImg(id) {
  if (IMG_WAIT[id] || !S.db) return;
  IMG_WAIT[id] = S.db.doc("images/" + id).get().then(async snap => {
    if (!snap.exists) return;
    const b = await (await fetch(snap.data().data)).blob();
    IMG[id] = URL.createObjectURL(b);
    document.querySelectorAll(`[data-img="${CSS.escape(id)}"]`).forEach(el => { if (el.tagName === "A") el.href = IMG[id]; else el.src = IMG[id]; });
  }).catch(e => { console.warn("image", id, e?.code || e); delete IMG_WAIT[id]; });
}
const dimg = e => e && !String(e).startsWith("static:") ? `data-img="${esc(e)}"` : "";
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: k => { try { localStorage.removeItem(k); } catch {} },
};
const phone9 = p => String(p || "").replace(/\D/g, "").slice(-9);
/* Turn any way people type a phone into the international digits wa.me needs.
   Numbers without a country code get the trainer's country code (Edit profile → Country code, default 966). */
function waNum(p, cc) {
  const raw = String(p || "").trim(); let d = raw.replace(/\D/g, "");
  cc = String(cc || site().cc || "966").replace(/\D/g, "") || "966";
  if (!d) return "";
  if (d.startsWith("00")) return fixZero(d.slice(2));
  if (raw.startsWith("+")) return fixZero(d);
  if (/^01[0125]\d{8}$/.test(d)) return "20" + d.slice(1);        // Egyptian mobile 01xxxxxxxxx
  if (/^05\d{8}$/.test(d)) return "966" + d.slice(1);             // Saudi mobile 05xxxxxxxx
  if (/^5\d{8}$/.test(d) && cc === "966") return "966" + d;       // Saudi mobile without the 0
  if (d.startsWith(cc) && d.length >= 11) return fixZero(d);
  if (d.length <= 11) return cc + d.replace(/^0+/, "");
  return fixZero(d);
}
const fixZero = d => d.replace(/^(966|20|971|965|974|973|968|962)0/, "$1");   // +966 05… → 96605… is invalid on WhatsApp
async function sha256(t) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); }
const PKEY = () => "pt_portal_" + S.slug;
const portalToken = (phone, pin) => sha256("am1:" + phone9(phone) + ":" + pin);
const stable = v => Array.isArray(v) ? "[" + v.map(stable).join(",") + "]"
  : v && typeof v === "object" ? "{" + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}"
  : JSON.stringify(v ?? null);
const randPin = () => String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
const siteUrl = () => location.origin + "/" + (S.slug || "");
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const initials = n => String(n || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0] || "").join("").toUpperCase();

const S = { slug: "", trainer: null, fs: null, user: null, needVerify: false, noTrainer: false, isOwner: false, db: null, assets: null, admin: false, portal: null, authReady: false, denied: false, noConfig: false, site: {}, clients: {}, bookings: {}, assessments: {}, workouts: {}, templates: {}, transformations: {}, loaded: false, slow: false };

const DEFAULT_SITE = {
  name: "",
  title: "Personal Trainer",
  gym: "",
  bio: "Personal trainer helping people build strength, lose fat and move without pain. Every program starts with a full posture and body assessment, and every result is measured.",
  years: "", clientsCount: "",
  specialties: "Fat loss, Muscle building, Posture correction, Strength training",
  phone: "", cc: "966", instagram: "", photoId: "",
  accent: "#2F6BFF", second: "#E8EEF9", look: "dark", style: "bold"
};
const site = () => { const s = { ...DEFAULT_SITE, ...S.site }; if (!s.name) s.name = S.trainer?.name || "Your Name"; return s; };
const coach = () => String(site().name).trim().split(/\s+/)[0] || "your coach";

/* ---------- theme (each trainer picks colors and light/dark) ---------- */
/* Page styles (fonts and shapes) and ready-made themes (style + colors + background) */
const STYLES = [["bold", "Bold"], ["clean", "Clean"], ["classic", "Classic"], ["sport", "Sport"], ["soft", "Soft"]];
const THEMES = [
  { id: "bold", name: "Bold", style: "bold", accent: "#D6303A", second: "#F3E6CF", look: "dark" },
  { id: "clean", name: "Clean", style: "clean", accent: "#2F6BFF", second: "#E8EEF9", look: "light" },
  { id: "classic", name: "Classic", style: "classic", accent: "#C8A24A", second: "#F1E7CF", look: "dark" },
  { id: "sport", name: "Sport", style: "sport", accent: "#F2C230", second: "#FFFFFF", look: "dark" },
  { id: "soft", name: "Soft", style: "soft", accent: "#EC4899", second: "#FDE8F3", look: "light" },
  { id: "fresh", name: "Fresh", style: "clean", accent: "#12A150", second: "#E3F4EA", look: "light" },
];
/* Home page sections, in the order the trainer picks; each can be hidden. */
const SECTIONS = [["hero", "Top: name and main photo"], ["photos", "Moving photos"], ["coach", "What I coach"], ["how", "How every program works"], ["results", "Transformations"], ["contact", "WhatsApp / contact bar"]];
function layout(s = site()) {
  const saved = Array.isArray(s.layout) ? s.layout.filter(x => x && SECTIONS.some(([k]) => k === x.k)) : [];
  const out = saved.map(x => ({ k: x.k, on: x.on !== false }));
  for (const [k] of SECTIONS) if (!out.some(x => x.k === k)) out.push({ k, on: true });
  return out;
}
const hexOk = h => /^#[0-9a-f]{6}$/i.test(h || "");
const lum = h => { const n = parseInt(h.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const inkOn = h => lum(h) > .35 ? "#111111" : "#FFFFFF";
const LOOK_KEY = () => "pt_look_" + (S.slug || "x");
function applyTheme(over) {
  // Until the trainer's own settings arrive, keep the cached theme the page opened with (no blue flash).
  if (!over && !S.siteReady) return;
  if (!over) { document.documentElement.classList.remove("pt-loading"); const c = site(); store.set("pt_theme_" + S.slug, JSON.stringify({ accent: c.accent, second: c.second, look: c.look, style: c.style })); store.set("pt_theme_last", S.slug); }
  const s = { ...site(), ...(over || {}) }, r = document.documentElement.style, a = hexOk(s.accent) ? s.accent : DEFAULT_SITE.accent, c = hexOk(s.second) ? s.second : DEFAULT_SITE.second;
  r.setProperty("--accent", a); r.setProperty("--hot", a); r.setProperty("--accent-ink", inkOn(a));
  r.setProperty("--cream", c); r.setProperty("--cream-ink", inkOn(c) === "#111111" ? "#2A2118" : "#FFFFFF");
  const look = (!over && store.get(LOOK_KEY())) || s.look;
  if (look === "light" || look === "dark") document.documentElement.dataset.theme = look; else delete document.documentElement.dataset.theme;
  document.documentElement.dataset.style = STYLES.some(x => x[0] === s.style) ? s.style : "bold";
  if (document.documentElement.dataset.theme !== "light") r.setProperty("--eyebrow", c); else r.removeProperty("--eyebrow");
  const ini = initials(s.name);
  document.querySelectorAll(".brand .mono").forEach(el => { el.textContent = ini; });
  document.querySelectorAll(".brand b").forEach(el => { el.textContent = s.name; });
  document.querySelectorAll(".brand small[data-sub]").forEach(el => { el.textContent = el.dataset.sub === "gym" && s.gym ? s.title + " · " + s.gym : s.title; });
  const yr = document.getElementById("cname"); if (yr) yr.textContent = s.name;
  document.title = MODE === "dashboard" ? s.name + " · Dashboard" : s.name + " · " + s.title;
  const icon = document.querySelector("link[rel=icon]");
  if (icon) icon.href = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${a}"/><text x="32" y="42" font-family="Arial,sans-serif" font-weight="900" font-size="28" text-anchor="middle" fill="${inkOn(a)}">${esc(ini)}</text></svg>`);
}

/* ---------- toast ---------- */
let toastT;
function toast(msg) {
  let t = document.querySelector(".toast");
  if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- images ---------- */
async function shrink(file, max = 1400) {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") return file;
  try {
    const bmp = await createImageBitmap(file);
    let m = max, q = 0.85, out = file;
    for (let i = 0; i < 7; i++) {
      const k = Math.min(1, m / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      out = await new Promise(r => c.toBlob(b => r(b || file), "image/jpeg", q));
      if (out.size <= 650000) return out;
      m = Math.round(m * 0.82); q = Math.max(0.6, q - 0.06);
    }
    return out;
  } catch { return file; }
}
async function storeFile(b, type) {
  if (b.size > 700000) throw new Error(type === "application/pdf" ? "That PDF is too big (max 700 KB). Upload a photo of the InBody sheet instead." : "That photo is too big. Try another one.");
  const data = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error("Couldn't read the file.")); fr.readAsDataURL(b); });
  const id = newId("img");
  await S.db.doc("images/" + id).set({ data, type: type || b.type || "", createdAt: Date.now() });
  IMG[id] = URL.createObjectURL(b);
  return { id };
}
async function uploadImage(file) {
  if (!S.assets) throw new Error("Photo uploads are only available to editors of this page.");
  const b = await shrink(file);
  const res = await S.assets.upload(b, { type: b.type || "image/jpeg" });
  return res.id;
}
function img(id, alt, cls = "") {
  if (!id) return "";
  return `<img class="${cls}" data-img="${esc(id)}" src="${esc(blob(id))}" alt="${esc(alt)}" loading="lazy" onerror="this.style.visibility='hidden'">`;
}

/* ---------- modal ---------- */
function openModal({ title, body, submit, onSubmit, onDelete }) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `<div class="scrim"><form class="modal" id="mform" novalidate>
    <h2>${esc(title)}</h2>${body}
    <p class="err" id="merr"></p>
    <div class="mfoot">
      ${onDelete ? `<button type="button" class="btn danger" id="mdel">Delete</button>` : ""}
      <button type="button" class="btn" id="mcancel">Cancel</button>
      <button type="submit" class="btn primary" id="msave">${esc(submit || "Save")}</button>
    </div></form></div>`;
  const form = root.querySelector("form"), err = root.querySelector("#merr"), save = root.querySelector("#msave");
  const close = () => { root.innerHTML = ""; };
  root.querySelector("#mcancel").onclick = close;
  root.querySelector(".scrim").addEventListener("mousedown", e => { if (e.target.classList.contains("scrim")) close(); });
  form.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  form.onsubmit = async e => {
    e.preventDefault(); err.textContent = ""; save.disabled = true; save.textContent = "Saving…";
    try { await onSubmit(new FormData(form), form); close(); }
    catch (x) { err.textContent = x?.message || "Couldn't save. Check your connection and try again."; save.disabled = false; save.textContent = submit || "Save"; }
  };
  if (onDelete) {
    const del = root.querySelector("#mdel"); let armed = false;
    del.onclick = async () => {
      if (!armed) { armed = true; del.textContent = "Tap again to delete"; return; }
      del.disabled = true;
      try { await onDelete(); close(); } catch (x) { err.textContent = x?.message || "Couldn't delete."; del.disabled = false; }
    };
  }
  const first = form.querySelector("input:not([type=hidden]),textarea"); first && first.focus();
}
const field = (name, label, value = "", type = "text", extra = "") =>
  `<div class="field"><label for="f-${name}">${esc(label)}</label>${type === "textarea"
    ? `<textarea id="f-${name}" name="${name}" ${extra}>${esc(value)}</textarea>`
    : `<input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${extra}>`}</div>`;
const fileField = (name, label) =>
  `<div class="field"><label for="f-${name}">${esc(label)}</label><input id="f-${name}" name="${name}" type="file" accept="image/*"></div>`;
async function maybeUpload(fd, name, current) {
  const f = fd.get(name);
  if (f && f.size) return await uploadImage(f);
  return current || "";
}

/* ---------- views ---------- */
function navHtml(view) {
  const lookBtn = `<button class="ib lookbtn" data-act="look" aria-label="Switch light or dark" title="Light / dark">${document.documentElement.dataset.theme === "light" || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: light)").matches) ? "☾" : "☀"}</button>`;
  const link = ([k, l]) => `<a href="#${k}" ${view === k || (k === "clients" && view.startsWith("client-")) ? 'aria-current="page"' : ""}>${l}</a>`;
  if (MODE === "site") return S.noTrainer ? "" : [["home", "Home"], ["me", S.portal ? "My program" : "Client login"]].map(link).join("") + lookBtn;
  if (!S.admin) return "";
  return [["home", "Home"], ["clients", "Clients"], ["bookings", "Packages"], ["templates", "Templates"]].map(link).join("")
    + `<a href="${esc(siteUrl())}" target="_blank" rel="noopener">${DEMO ? "Website" : "My website"} ↗</a>${lookBtn}${DEMO ? "" : `<button class="btn small" data-act="sign-out">Sign out</button>`}`;
}

const DEFAULT_PHOTOS = [];
const reelList = () => Array.isArray(S.site.photos) ? S.site.photos.filter(Boolean) : DEFAULT_PHOTOS;
const photoSrc = e => blob(e);
async function savePhotos(photos) { await S.db.doc("site/home").set({ ...site(), photos }); S.site = { ...S.site, photos }; render(); }
async function pickFiles() {
  return new Promise(res => { const p = document.getElementById("filepick"); p.value = ""; p.multiple = true; p.onchange = () => { p.multiple = false; res([...p.files]); }; p.click(); });
}
async function downloadSrc(src, filename) {
  try {
    const r = await fetch(src); if (!r.ok) throw new Error("fetch");
    const u = URL.createObjectURL(await r.blob());
    const a = document.createElement("a"); a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 10000);
  } catch { toast("Couldn't download that photo."); }
}
async function uploadMany(files, onEach) {
  let n = 0;
  for (const f of files) { toast(`Uploading ${++n} of ${files.length}…`); await onEach(await uploadImage(f), n); }
  toast(files.length === 1 ? "Photo added" : `${files.length} photos added`);
}
function photosPanel() {
  const root = document.getElementById("modal-root"), list = reelList();
  root.innerHTML = `<div class="scrim"><div class="modal wide" role="dialog" aria-label="Moving photos">
    <h2>Moving photos</h2><p class="meta" style="color:var(--muted);margin:-6px 0 14px">These scroll across the home page under the top section.</p>
    <div class="pgrid">${list.length ? list.map((e, i) => `<div class="pslot"><div class="pthumb"><img src="${esc(photoSrc(e))}" ${dimg(e)} alt="Photo ${i + 1}"><span>${i + 1}</span></div>
      <div class="pslot-acts">
        <button class="ib" data-act="ph-move" data-i="${i}" data-dir="-1" aria-label="Move left" ${i ? "" : "disabled"}>←</button>
        <button class="ib" data-act="ph-move" data-i="${i}" data-dir="1" aria-label="Move right" ${i < list.length - 1 ? "" : "disabled"}>→</button>
        <button class="btn small" data-act="ph-dl" data-i="${i}">Download</button>
        <button class="btn small danger" data-act="ph-del" data-i="${i}">Delete</button></div></div>`).join("")
      : `<div class="empty" style="grid-column:1/-1"><b>No photos</b>Upload some to bring the moving strip back.</div>`}</div>
    <div class="mfoot"><button class="btn" data-act="close-panel">Done</button><button class="btn primary" data-act="ph-up">Upload photos</button></div>
  </div></div>`;
}

function homeView() {
  const s = site();
  const parts = String(s.name).trim().split(/\s+/);
  const first = parts.shift() || "", rest = parts.join(" ");
  const trans = Object.values(S.transformations).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const reelEnt = reelList(), reelSrcs = reelEnt.map(photoSrc);
  const specs = String(s.specialties || "").split(",").map(x => x.trim()).filter(Boolean);
  const lay = layout(s), shown = k => lay.some(x => x.k === k && x.on);
  const sec = {
    hero: () => `<section class="hero"><div class="wrap hero-grid">
    <div class="hero-copy">
      <div class="eyebrow">${esc(s.title)}</div>
      <h1 class="name">${esc(first)}${rest ? `<span>${esc(rest)}</span>` : ""}</h1>
      <p class="bio">${esc(s.bio)}</p>
      <div class="cta">${shown("contact") ? `<button class="btn primary" data-act="goto" data-sec="contact">Book a session →</button>` : ""}${shown("results") ? `<button class="btn" data-act="goto" data-sec="results">See results</button>` : ""}</div>
    </div>
    <div class="hero-photo"><div class="photo">
      ${s.photoId ? img(s.photoId, s.name) : `<div class="ph"><span class="ph-ini">${esc(initials(s.name))}</span>${S.admin ? "<small>Tap Change photo to add yours</small>" : ""}</div>`}
      ${s.gym ? `<span class="tag">Trainer at ${esc(s.gym)}</span>` : ""}
    </div></div>
  </div></section>`,
    photos: () => (reelSrcs.length ? `<section class="reel" aria-label="Photos of ${esc(s.name)}" tabindex="0">
    <div class="reel-track">${reelSrcs.concat(reelSrcs).map((src, k) => `<img src="${esc(src)}" ${dimg(reelEnt[k % reelEnt.length])} alt="${k < reelSrcs.length ? s.name + ", photo " + (k + 1) : ""}" ${k >= reelSrcs.length ? 'aria-hidden="true"' : ""} width="360" height="450" draggable="false" onerror="this.hidden=true">`).join("")}</div>
  </section>` : "")
      + (S.admin ? `<div class="wrap reel-admin"><button class="btn small" data-act="manage-photos">Manage moving photos (${reelSrcs.length})</button></div>` : ""),
    coach: () => specs.length ? `<section class="block"><div class="wrap">
    <div class="head"><div><h2>What I coach</h2></div></div>
    <div class="svc">${specs.map(x => `<div>${esc(x)}</div>`).join("")}</div>
  </div></section>` : "",
    how: () => `<section class="block"><div class="wrap">
    <div class="head"><div><h2>How every program works</h2><p>Measured from day one, so you can see exactly what changed.</p></div></div>
    <ol class="steps">
      <li><b>Assess</b><span>Posture check, InBody scan, weight and body measurements to find your starting point.</span></li>
      <li><b>Train</b><span>A program built for your body and goal, with every session tracked in your package.</span></li>
      <li><b>Re-assess</b><span>Two re-assessments with side-by-side charts, so progress is shown in numbers, not guesses.</span></li>
    </ol>
  </div></section>`,
    results: () => `<section class="block" id="results"><div class="wrap">
    <div class="head"><div><h2>Transformations</h2><p>Real clients, real results. Swipe to see more, tap a photo to see the story.</p></div>
      ${S.admin ? `<button class="btn primary" data-act="add-trans">Upload photos</button>` : ""}</div>
  </div>
    ${trans.length ? `<div class="reel treel" tabindex="0"><div class="reel-track">${trans.concat(trans).map((t, k) => transCard(t, k >= trans.length)).join("")}</div></div>`
      : `<div class="wrap"><div class="empty"><b>No transformations yet</b>${S.admin ? "Upload as many before-and-after photos as you like. Tap any photo later to add who it is, their age and how long it took." : "Check back soon."}</div></div>`}
  </section>`,
    contact: () => `<section class="block" id="contact"><div class="wrap">
    <div class="contactband">
      <div><h2>Ready to start?</h2><p>Message ${esc(coach())} to book your first assessment${s.gym ? " at " + esc(s.gym) : ""}.</p></div>
      <div class="clines">
        ${s.phone ? `<div class="cline phone"><div><small>Call / WhatsApp</small><b>${esc(s.phone)}</b></div><div class="pacts2"><a class="btn" href="tel:${esc(String(s.phone).replace(/[^\d+]/g, ""))}">Call</a><a class="btn wa" href="https://wa.me/${esc(waNum(s.phone))}" target="_blank" rel="noopener">WhatsApp</a></div></div>` : ""}
        ${MODE === "site" ? `<div class="cline"><div><small>Already training with ${esc(coach())}?</small><b>See your program and progress</b></div><div class="pacts2"><a class="btn" href="#me">Client login</a></div></div>` : ""}
        ${!s.phone ? `<div class="cline"><div><small>Contact</small><b>${S.admin ? "Add a WhatsApp number in Edit profile" : "Ask for " + esc(coach()) + (s.gym ? " at " + esc(s.gym) : "")}</b></div></div>` : ""}
      </div>
    </div>
  </div></section>`
  };
  const tools = S.admin ? `<div class="edbar"><div class="wrap row"><b>Your website</b><button class="btn small primary" data-act="design">Design page</button><button class="btn small" data-act="edit-site">Edit profile</button><button class="btn small" data-act="site-photo">Change main photo</button>
    ${lay.some(x => !x.on) ? `<span class="meta">Hidden: ${lay.filter(x => !x.on).map(x => SECTIONS.find(([k]) => k === x.k)[1]).join(", ")}</span>` : ""}</div></div>` : "";
  return tools + lay.filter(x => x.on).map(x => sec[x.k]()).join("\n");
}
function transCard(t, dup) {
  const meta = [t.name, t.age && "Age " + t.age, t.duration].filter(Boolean).join(" · ");
  return `<button class="tslide" data-act="view-trans" data-id="${esc(t.id)}" ${dup ? 'aria-hidden="true" tabindex="-1"' : `aria-label="Open ${esc(t.name || "transformation")}"`}>
    ${img(t.photoId || t.afterId, t.name || "Transformation")}${meta ? `<span class="tcap">${esc(meta)}</span>` : ""}</button>`;
}

/* ---------- packages ---------- */
const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const fmtDate = iso => { if (!iso) return ""; const d = new Date(iso + "T00:00:00"); return isNaN(d) ? iso : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); };
const PRESETS = [["Starter · 8 sessions", 8], ["Standard · 12 sessions", 12], ["Pro · 16 sessions", 16], ["Elite · 24 sessions", 24]];
function pkgState(b) {
  const done = (b.log || []).length, total = Number(b.total) || 0;
  const left = Math.max(0, total - done);
  const expired = b.expiry && b.expiry < today() && done < total;
  const finished = total > 0 && done >= total;
  return { done, total, left, expired, finished, active: !finished && !expired };
}
const clientPkgs = cid => Object.values(S.bookings).filter(b => b.clientId === cid).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
const activePkg = cid => clientPkgs(cid).find(b => pkgState(b).active);
function ring(done, total) {
  const r = 31, c = 2 * Math.PI * r, f = total ? Math.min(1, done / total) : 0;
  return `<div class="ring ${f >= 1 ? "full" : ""}" role="img" aria-label="${done} of ${total} sessions done">
    <svg viewBox="0 0 76 76"><circle class="trk" cx="38" cy="38" r="${r}"/><circle class="val" cx="38" cy="38" r="${r}" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}"/></svg>
    <b>${done}/${total}</b></div>`;
}
function pkgCard(b, showClient) {
  const st = pkgState(b), c = S.clients[b.clientId] || { name: "Deleted client" };
  const log = (b.log || []).slice().sort((x, y) => String(x.d).localeCompare(String(y.d)));
  const last = log[log.length - 1];
  const badge = st.finished ? `<span class="badge ok">Completed</span>` : st.expired ? `<span class="badge exp">Expired</span>` : st.left <= 2 ? `<span class="badge low">${st.left} left</span>` : "";
  return `<article class="pcard ${st.active ? "" : "done"}">
    ${ring(st.done, st.total)}
    <div style="min-width:0">
      ${showClient ? `<a class="who" href="#client-${esc(b.clientId)}"><span class="av">${c.photoId ? img(c.photoId, c.name) : esc(initials(c.name))}</span>${esc(c.name)}</a>` : ""}
      <h3>${esc(b.pkg || "Package")}${badge}</h3>
      <div class="meta">${esc([b.start && "Started " + fmtDate(b.start), b.expiry && "Expires " + fmtDate(b.expiry), b.price].filter(Boolean).join(" · "))}</div>
      <div class="meta">${last ? "Last session " + esc(fmtDate(last.d)) : "No sessions yet"} · ${st.left} remaining</div>
      ${log.length ? `<details class="hist"><summary>Session history (${log.length})</summary><div class="log">${log.map((l, i) =>
        `<span>#${i + 1} · ${esc(fmtDate(l.d))}${S.admin ? `<button type="button" data-act="rm-session" data-id="${esc(b.id)}" data-t="${esc(l.t)}" aria-label="Remove session ${i + 1}" title="Remove">×</button>` : ""}</span>`).join("")}</div></details>` : ""}
    </div>
    ${S.admin ? `<div class="pacts">
      ${!st.finished ? `<button class="btn primary small" data-act="log-session" data-id="${esc(b.id)}">+ Session done</button>` : ""}
      <button class="btn small" data-act="edit-booking" data-id="${esc(b.id)}">Edit</button>
    </div>` : ""}
  </article>`;
}
function bookingsView() {
  const all = Object.values(S.bookings).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const active = all.filter(b => pkgState(b).active), past = all.filter(b => !pkgState(b).active);
  const month = today().slice(0, 7);
  const thisMonth = all.reduce((n, b) => n + (b.log || []).filter(l => String(l.d).startsWith(month)).length, 0);
  const low = active.filter(b => pkgState(b).left <= 2).length;
  return `<section class="block"><div class="wrap">
    <div class="head"><div><h2>Packages</h2><p>Track every client's sessions. Tap “+ Session done” after each workout.</p></div>
      <button class="btn primary" data-act="add-booking" ${Object.keys(S.clients).length ? "" : "disabled title=\"Add a client first\""}>New package</button></div>
    <div class="sum">
      <div><b>${active.length}</b><span>Active packages</span></div>
      <div><b>${thisMonth}</b><span>Sessions this month</span></div>
      <div><b>${low}</b><span>Running low (≤2 left)</span></div>
    </div>
    ${active.length ? `<div class="plist">${active.map(b => pkgCard(b, true)).join("")}</div>`
      : `<div class="empty"><b>No active packages</b>${Object.keys(S.clients).length ? "Create a package for a client to start counting sessions." : "Add a client first, then create their package."}</div>`}
    ${past.length ? `<div class="sub">Completed & expired</div><div class="plist">${past.map(b => pkgCard(b, true)).join("")}</div>` : ""}
  </div></section>`;
}
function editBooking(id, clientId) {
  const b = id ? S.bookings[id] : { clientId, start: today(), total: 12 };
  const clients = Object.values(S.clients).sort((a, c) => String(a.name).localeCompare(String(c.name)));
  const preset = PRESETS.find(p => p[0] === b.pkg);
  openModal({
    title: id ? "Edit package" : "New package",
    body: `<div class="field"><label for="f-clientId">Client</label><select id="f-clientId" name="clientId" required>
        ${clients.map(c => `<option value="${esc(c.id)}" ${c.id === b.clientId ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
      <div class="field"><label for="f-preset">Package</label><select id="f-preset" name="preset">
        ${PRESETS.map(p => `<option value="${esc(p[0])}" data-n="${p[1]}" ${preset && preset[0] === p[0] ? "selected" : ""}>${esc(p[0])}</option>`).join("")}
        <option value="" ${id && !preset ? "selected" : ""}>Custom…</option></select></div>
      <div class="two">${field("pkg", "Package name", b.pkg || "")}${field("total", "Number of sessions", b.total || 12, "number", 'min="1" max="200" required')}</div>
      <div class="two">${field("start", "Start date", b.start || "", "date")}${field("expiry", "Expiry date (optional)", b.expiry || "", "date")}</div>
      ${field("price", "Price (optional)", b.price || "", "text", 'placeholder="e.g. 2,400 SAR"')}
      ${field("notes", "Notes", b.notes || "", "textarea")}
      ${id ? `<p class="meta" style="color:var(--muted);font-size:14px">${pkgState(b).done} sessions logged so far. Remove single sessions from the session history on the package card.</p>` : ""}`,
    submit: id ? "Save" : "Create package",
    onSubmit: async fd => {
      const total = Math.round(Number(fd.get("total")));
      if (!fd.get("clientId")) throw new Error("Pick a client.");
      if (!(total >= 1)) throw new Error("Enter how many sessions the package has.");
      const pkg = String(fd.get("pkg") || "").trim() || String(fd.get("preset") || "").trim() || total + " sessions";
      const d = { clientId: String(fd.get("clientId")), pkg, total, start: String(fd.get("start") || ""), expiry: String(fd.get("expiry") || ""),
        price: String(fd.get("price") || "").trim(), notes: String(fd.get("notes") || "").trim(), log: b.log || [], createdAt: b.createdAt || Date.now() };
      await S.db.doc("bookings/" + (id || newId("b"))).set(d); toast(id ? "Package saved" : "Package created");
    },
    onDelete: id ? async () => { await S.db.doc("bookings/" + id).delete(); toast("Package deleted"); } : null
  });
  const sel = document.getElementById("f-preset"), name = document.getElementById("f-pkg"), tot = document.getElementById("f-total");
  const sync = () => { const o = sel.selectedOptions[0]; if (o && o.dataset.n) { name.value = o.value; tot.value = o.dataset.n; } };
  sel.addEventListener("change", sync);
  if (!id) sync();
}
const busy = new Set();
async function writeLog(id, fn, msg) {
  if (busy.has(id)) return; busy.add(id);
  try {
    const b = S.bookings[id]; if (!b) return;
    const log = fn((b.log || []).slice());
    await S.db.doc("bookings/" + id).update({ log });
    const st = pkgState({ ...b, log });
    toast(msg(st));
  } catch (x) { toast(x?.message || "Couldn't save. Try again."); }
  finally { busy.delete(id); }
}

function clientsView() {
  const list = Object.values(S.clients).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return `<section class="block"><div class="wrap">
    <div class="head"><div><h2>Clients</h2><p>${list.length} client${list.length === 1 ? "" : "s"}</p></div>
      <button class="btn primary" data-act="add-client">Add client</button></div>
    ${list.length ? `<div class="tools"><input class="search" id="csearch" type="search" placeholder="Search by name, phone or email" aria-label="Search clients"></div>
    <div class="cgrid" id="cgrid">${list.map(c => `
      <a class="ccard" href="#client-${esc(c.id)}" data-q="${esc((c.name + " " + (c.phone || "") + " " + (c.email || "")).toLowerCase())}">
        <div class="av">${c.photoId ? img(c.photoId, c.name) : esc(initials(c.name))}</div>
        <div class="info"><h3>${esc(c.name)}</h3><div class="meta">${esc(c.phone || "No phone")}</div><div class="meta">${esc(c.email || "No email")}</div>${(() => { const a = activePkg(c.id); if (!a) return ""; const st = pkgState(a); return `<span class="counter">${st.done}/${st.total} sessions</span>`; })()}</div>
      </a>`).join("")}</div>`
    : `<div class="empty"><b>No clients yet</b>Add your first client with their name, phone, email and photo.</div>`}
  </div></section>`;
}

/* ---------- shared helpers for drafts ---------- */
const ui = { tab: {}, drafts: {}, editProg: {}, editTpl: null, newProg: {}, ast: {}, newAs: {}, closed: {} };
const num = v => { const n = parseFloat(String(v ?? "").replace(",", ".")); return isFinite(n) ? n : null; };
const getPath = (o, p) => p.split(".").reduce((a, k) => a == null ? undefined : a[k], o);
function setPath(o, p, v) {
  const ks = p.split("."); let c = o;
  for (let i = 0; i < ks.length - 1; i++) { const k = ks[i]; if (c[k] == null || typeof c[k] !== "object") c[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; c = c[k]; }
  c[ks[ks.length - 1]] = v;
}
const clone = o => JSON.parse(JSON.stringify(o || {}));
function draft(key, init) {
  const d = ui.drafts[key];
  if (!d || !d.dirty) ui.drafts[key] = { data: init(), dirty: false };
  return ui.drafts[key];
}
const inp = (d, path, attrs = "") => `<input data-b="${esc(path)}" value="${esc(getPath(d.data, path) ?? "")}" ${attrs}>`;
const fmt1 = v => v == null ? "—" : (Math.round(v * 10) / 10).toString();

/* ---------- assessment model ---------- */
const SEV = ["Fine", "At risk", "Problem", "Serious problem"];
const POSTURE = [
  ["fhp", "Forward head posture", "Head & neck", "head"],
  ["headTilt", "Head tilt", "Head & neck", "head", 1],
  ["roundSh", "Rounded shoulders", "Shoulders", "shoulders", 1],
  ["elevSh", "Elevated shoulder", "Shoulders", "shoulders", 1],
  ["winged", "Winged scapula", "Shoulders", "shoulders", 1],
  ["kypho", "Excess thoracic kyphosis (hunched upper back)", "Spine", "upper"],
  ["scol", "Scoliosis / lateral shift", "Spine", "upper", 1],
  ["lordo", "Excess lumbar lordosis (arched lower back)", "Spine", "lower"],
  ["flat", "Flat back", "Spine", "lower"],
  ["sway", "Sway back", "Spine", "lower"],
  ["apt", "Anterior pelvic tilt", "Pelvis & hips", "pelvis"],
  ["ppt", "Posterior pelvic tilt", "Pelvis & hips", "pelvis"],
  ["latPel", "Lateral pelvic tilt (hip hike)", "Pelvis & hips", "pelvis", 1],
  ["pelRot", "Pelvic rotation", "Pelvis & hips", "pelvis", 1],
  ["valgus", "Knee valgus (knock knees)", "Knees", "knees", 1],
  ["varus", "Knee varus (bow legs)", "Knees", "knees", 1],
  ["hyper", "Knee hyperextension", "Knees", "knees", 1],
  ["pron", "Foot pronation / flat feet", "Feet & ankles", "feet", 1],
  ["supin", "Foot supination / high arch", "Feet & ankles", "feet", 1],
  ["turnOut", "Feet turned out", "Feet & ankles", "feet", 1],
].map(([k, n, g, r, side]) => ({ k, n, g, r, side: !!side }));
const CIRC = [["neck", "Neck"], ["shoulders", "Shoulders"], ["chest", "Chest"], ["waist", "Waist"], ["abdomen", "Abdomen (navel)"], ["hips", "Hips"],
  ["armR", "Arm R relaxed"], ["armL", "Arm L relaxed"], ["flexR", "Arm R flexed"], ["flexL", "Arm L flexed"], ["forearmR", "Forearm R"], ["forearmL", "Forearm L"],
  ["thighR", "Thigh R"], ["thighL", "Thigh L"], ["calfR", "Calf R"], ["calfL", "Calf L"]];
const INBODY = [["pbf", "Body fat", "%"], ["bfm", "Body fat mass", "kg"], ["smm", "Skeletal muscle mass", "kg"], ["vfl", "Visceral fat level", ""],
  ["bmr", "BMR", "kcal"], ["tbw", "Total body water", "L"], ["score", "InBody score", "/100"]];
/* Weight section sliders: [path, label, unit, min, max, step, judge(value, data) -> 0 fine | 1 at risk | 2 problem | null] */
const sexOfD = d => (d.ib?.sex === "f" || d.sex === "f") ? "f" : "m";
const band = (v, ok, risk) => v == null ? null : (v >= ok[0] && v <= ok[1]) ? 0 : (v >= risk[0] && v <= risk[1]) ? 1 : 2;
const WMETRICS = [
  ["height", "Height", "cm", 120, 220, 0.5, null],
  ["weight", "Weight", "kg", 30, 200, 0.1, null],
  ["bmi", "BMI", "", 0, 0, 0, (v) => band(v, [18.5, 24.9], [17, 29.9]), true],
  ["ib.pbf", "Body fat", "%", 3, 60, 0.1, (v, d) => sexOfD(d) === "f" ? band(v, [18, 28], [14, 33]) : band(v, [10, 20], [6, 25])],
  ["ib.bfm", "Body fat mass", "kg", 1, 100, 0.1, null],
  ["ib.smm", "Skeletal muscle mass", "kg", 10, 70, 0.1, (v, d) => { const w = num(d.weight); if (v == null || !w) return null; const r = v / w * 100; return sexOfD(d) === "f" ? (r >= 33 ? 0 : r >= 28 ? 1 : 2) : (r >= 40 ? 0 : r >= 35 ? 1 : 2); }],
  ["ib.vfl", "Visceral fat level", "", 1, 20, 1, v => band(v, [1, 9], [10, 14])],
  ["ib.bmr", "BMR", "kcal", 800, 3500, 10, null],
  ["ib.tbw", "Total body water", "L", 15, 80, 0.1, (v, d) => { const w = num(d.weight); if (v == null || !w) return null; const r = v / w * 100; return r >= 50 && r <= 65 ? 0 : r >= 45 && r <= 70 ? 1 : 2; }],
  ["ib.score", "InBody score", "/100", 30, 100, 1, v => v == null ? null : v >= 80 ? 0 : v >= 70 ? 1 : 2],
];
const JUDGE = [["Fine", "ok"], ["At risk", "risk"], ["Problem", "bad"]];
const judgeHtml = j => j == null ? `<span class="jd">—</span>` : `<span class="jd ${JUDGE[j][1]}">${JUDGE[j][0]}</span>`;
const fmtStep = (v, step) => v == null ? "" : step >= 1 ? String(Math.round(v)) : (Math.round(v * 10) / 10).toString();
function metricVal(d, m) { return m[0] === "bmi" ? bmi(d) : num(getPath(d, m[0])); }
function slider(d, m) {
  const [path, label, unit, min, max, step, judge, calc] = m, v = metricVal(d.data, m), j = judge ? judge(v, d.data) : null;
  if (calc) return `<div class="sl calc" data-m="${path}"><div class="slh"><b>${esc(label)}</b><span class="slv">${v == null ? "—" : fmt1(v)}</span>${judgeHtml(j)}</div><div class="slnote">Worked out from height and weight</div></div>`;
  const pos = v == null ? (min + max) / 2 : Math.min(max, Math.max(min, v));
  return `<div class="sl ${v == null ? "unset" : ""}" data-m="${path}">
    <div class="slh"><b>${esc(label)}</b><span class="slv">${v == null ? "Not set" : esc(fmtStep(v, step)) + (unit ? " " + esc(unit) : "")}</span>${judge ? judgeHtml(j) : ""}</div>
    <div class="slr"><button type="button" class="ib" data-act="nudge" data-dir="-1" aria-label="Less">−</button>
      <input type="range" data-b="${path}" min="${min}" max="${max}" step="${step}" value="${pos}" aria-label="${esc(label)}">
      <button type="button" class="ib" data-act="nudge" data-dir="1" aria-label="More">+</button></div></div>`;
}
function postureSlider(p, it) {
  const v = valOf(p, it.k), s = vToSev(v), side = p[it.k]?.side || "";
  return `<div class="psl s${s}" data-pk="${it.k}">
    <div class="slh"><span class="pn">${esc(it.n)}</span><span class="jd p${s}">${SEV[s]}</span></div>
    <div class="slr"><input type="range" class="prange" data-b="posture.${it.k}.v" min="0" max="100" step="1" value="${v}" aria-label="${esc(it.n)}: how much">
      ${it.side ? `<span class="sidesw" role="group" aria-label="Side">${[["R", "R"], ["", "Both"], ["L", "L"]].map(([k, l]) => `<button type="button" data-act="pside" data-k="${it.k}" data-s="${k}" aria-pressed="${side === k}">${l}</button>`).join("")}</span>` : ""}</div></div>`;
}
const aDoc = (cid, st) => S.assessments[cid + "_" + st];
/* A client can have any number of assessments. Doc id = <clientId>_<key>; old keys initial/re1/re2 still work.
   They're numbered 1, 2, 3… by date (then by when they were created). */
const LEGACY_ORDER = { initial: 0, re1: 1, re2: 2 };
const stOf = (d, cid) => String(d.id || "").slice(cid.length + 1);
function assessList(cid) {
  return Object.values(S.assessments).filter(d => String(d.id || "").startsWith(cid + "_"))
    .sort((a, b) => String(a.date || "9999").localeCompare(String(b.date || "9999")) || ((LEGACY_ORDER[stOf(a, cid)] ?? 9) - (LEGACY_ORDER[stOf(b, cid)] ?? 9)) || ((a.createdAt || a.updatedAt || 0) - (b.createdAt || b.updatedAt || 0)));
}
const assessNo = (cid, st) => { const i = assessList(cid).findIndex(d => stOf(d, cid) === st); return i < 0 ? assessList(cid).length + 1 : i + 1; };
const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)", "#A35CF0", "#E0A82E", "#E5527A", "#5B8DEF", "#2FB37A"];
const serCol = i => SERIES[i % SERIES.length];
/* collapsible block used by the assessment form and workout days */
function fold(k, title, summary, inner, tools = "", cls = "") {
  const open = !ui.closed[k];
  return `<section class="fsec fold ${cls} ${open ? "open" : ""}" data-fold="${esc(k)}">
    <div class="fold-hw"><button type="button" class="fold-h" data-act="fold" data-k="${esc(k)}" aria-expanded="${open}"><span class="chev" aria-hidden="true"></span><h3>${title}</h3><span class="fsum">${summary || ""}</span></button>${tools}</div>
    <div class="fold-b" ${open ? "" : "hidden"}>${inner}</div></section>`;
}
/* Assessment sections, in the order each trainer picks (saved in site/home.aorder) */
const ASECTIONS = [["posture", "Posture"], ["weight", "Weight & InBody"]];
function aOrder() {
  const saved = Array.isArray(site().aorder) ? site().aorder.filter(k => ASECTIONS.some(x => x[0] === k)) : [];
  return [...new Set(saved.concat(ASECTIONS.map(x => x[0])))];
}
const orderBtns = (k, i, n) => `<span class="ordbtns"><button type="button" class="ib" data-act="aorder" data-k="${k}" data-dir="-1" aria-label="Move section up" title="Move up" ${i ? "" : "disabled"}>↑</button><button type="button" class="ib" data-act="aorder" data-k="${k}" data-dir="1" aria-label="Move section down" title="Move down" ${i < n - 1 ? "" : "disabled"}>↓</button></span>`;
/* Posture items are a 0-100 slider (posture[k].v). sev 0-3 is derived from it and still saved for older screens and the 3D body. */
const LEGACY_V = [0, 33, 67, 100];
const vToSev = v => v < 17 ? 0 : v < 50 ? 1 : v < 84 ? 2 : 3;
const valOf = (p, k) => { const x = p?.[k]; if (!x) return 0; const v = num(x.v); return v != null ? v : LEGACY_V[Number(x.sev) || 0] || 0; };
const sevOf = (p, k) => vToSev(valOf(p, k));
const postureScore = p => Math.round(100 - POSTURE.reduce((n, it) => n + valOf(p, it.k), 0) / POSTURE.length);
const issueCount = p => POSTURE.filter(it => sevOf(p, it.k) > 0).length;
const bmi = d => { const h = num(d.height), w = num(d.weight); return h && w ? w / ((h / 100) ** 2) : null; };
function patterns(p) {
  const out = [];
  if (sevOf(p, "fhp") && (sevOf(p, "roundSh") || sevOf(p, "kypho"))) out.push(["Upper crossed syndrome", "Tight chest and upper traps, weak deep neck flexors and mid back. Prioritise face pulls, rows, chin tucks and pec stretches."]);
  if (sevOf(p, "apt") && sevOf(p, "lordo")) out.push(["Lower crossed syndrome", "Tight hip flexors and lower back, weak glutes and abs. Prioritise glute bridges, dead bugs and hip flexor stretches."]);
  if (sevOf(p, "ppt") && sevOf(p, "flat")) out.push(["Flat-back pattern", "Tight hamstrings and abs, weak hip flexors and spinal extensors."]);
  if (sevOf(p, "valgus") && sevOf(p, "pron")) out.push(["Knee valgus with pronation", "Strengthen glute medius and foot arch; watch knee tracking in squats and lunges."]);
  return out;
}
function bodyMap(p) {
  // front view: client's right is on the viewer's left
  const pts = { head: [[60, 20]], upper: [[60, 72]], lower: [[60, 106]],
    shoulders: { R: [34, 52], L: [86, 52] }, pelvis: { R: [46, 130], L: [74, 130] }, knees: { R: [49, 194], L: [71, 194] }, feet: { R: [47, 248], L: [73, 248] } };
  const marks = {};
  POSTURE.forEach(it => {
    const s = sevOf(p, it.k); if (!s) return;
    const reg = pts[it.r]; let list;
    if (Array.isArray(reg)) list = reg;
    else { const side = p[it.k]?.side; list = side === "L" ? [reg.L] : side === "R" ? [reg.R] : [reg.L, reg.R]; }
    list.forEach(xy => { const k = xy.join(","); marks[k] = Math.max(marks[k] || 0, s); });
  });
  const col = ["", "var(--warn)", "var(--serious)", "var(--crit)"];
  return `<svg viewBox="0 0 120 270" role="img" aria-label="Body map of flagged posture issues">
    <g fill="var(--figure)">
      <circle cx="60" cy="20" r="13"/><rect x="54" y="31" width="12" height="11"/>
      <path d="M30 46 Q60 38 90 46 L86 96 Q84 118 80 126 L40 126 Q36 118 34 96 Z"/>
      <path d="M30 48 Q20 52 18 80 L14 122 Q13 128 18 128 L22 126 L28 86 L33 60 Z"/>
      <path d="M90 48 Q100 52 102 80 L106 122 Q107 128 102 128 L98 126 L92 86 L87 60 Z"/>
      <path d="M40 124 L80 124 L82 146 L62 148 L60 140 L58 148 L38 146 Z"/>
      <path d="M39 144 L58 146 L56 200 L54 240 L44 240 L42 200 Z"/><path d="M81 144 L62 146 L64 200 L66 240 L76 240 L78 200 Z"/>
      <ellipse cx="48" cy="246" rx="8" ry="4"/><ellipse cx="72" cy="246" rx="8" ry="4"/>
    </g>
    <text x="8" y="264" font-size="9" fill="var(--muted)">R</text><text x="106" y="264" font-size="9" fill="var(--muted)">L</text>
    ${Object.entries(marks).map(([k, s]) => { const [x, y] = k.split(","); return `<circle cx="${x}" cy="${y}" r="${4 + s}" fill="${col[s]}" stroke="var(--surface)" stroke-width="2"/>`; }).join("")}
  </svg>`;
}
const bodyLegend = `<div class="legend"><span><i style="background:var(--warn)"></i>At risk</span><span><i style="background:var(--serious)"></i>Problem</span><span><i style="background:var(--crit)"></i>Serious problem</span></div>`;

function fileThumb(d, path, label, accept) {
  const id = getPath(d.data, path);
  const isPdf = path === "ib.file" && d.data.ib?.fileType === "application/pdf";
  return `<div class="upl">
    <div class="uplbox">${id ? (isPdf ? `<a href="${esc(blob(id))}" data-img="${esc(id)}" target="_blank" rel="noopener" class="pdf">Open InBody PDF</a>` : `<a href="${esc(blob(id))}" data-img="${esc(id)}" target="_blank" rel="noopener">${img(id, label)}</a>`) : `<span>${esc(label)}</span>`}</div>
    <label class="btn small">${id ? "Replace" : "Upload"}<input type="file" data-up="${esc(path)}" accept="${accept || "image/*"}" hidden></label>
  </div>`;
}

function assessmentForm(c, st) {
  const key = "as:" + c.id + "_" + st;
  const list = assessList(c.id), exists = !!aDoc(c.id, st), n = assessNo(c.id, st);
  const d = draft(key, () => {
    const doc = aDoc(c.id, st);
    if (doc) return clone(doc);
    const last = list[list.length - 1];
    return { date: today(), height: (last && last.height) || "", posture: {}, m: {}, ib: {}, photos: {}, createdAt: Date.now() };
  });
  const p = d.data.posture || {};
  const groups = [...new Set(POSTURE.map(x => x.g))];
  const b = bmi(d.data), fk = k => "a:" + st + ":" + k;
  const issues = issueCount(p);
  const ib = d.data.ib || {};
  const weightSummary = dd => { const bb = bmi(dd), ii = dd.ib || {}; return [dd.weight && dd.weight + " kg", bb && "BMI " + fmt1(bb), ii.pbf && "Fat " + ii.pbf + "%", ii.smm && "Muscle " + ii.smm + " kg"].filter(Boolean).join(" · "); };
  ui.wsum = weightSummary;
  return `<div class="aform" data-draft="${esc(key)}">
    <div class="ahead">
      <div><div class="eyebrow">Assessment ${n}</div>
        <label class="adate">Date ${inp(d, "date", 'type="date"')}</label></div>
      <div class="row"><button class="btn small" data-act="fold-all" data-open="1">Expand all</button><button class="btn small" data-act="fold-all" data-open="0">Collapse all</button></div>
    </div>
    ${(() => { const order = aOrder(), secs = {
    posture: t => fold(fk("posture"), "Posture", `Score ${postureScore(p)} · ${issues ? issues + " issue" + (issues > 1 ? "s" : "") : "no issues"}`, `
      <p class="slhelp">Drag each bar to show how much of it you see. Left = none, right = a lot. The label tells you if it's fine, a risk or a problem.</p>
      <div class="post">
        <div class="map"><div id="bodymap">${bodyMap(p)}</div>${bodyLegend}
          <div class="score"><b id="pscore">${postureScore(p)}</b><span>Posture score / 100</span></div>
          <div id="patterns">${patternsHtml(p)}</div></div>
        <div class="ptable">${groups.map(g => { const its = POSTURE.filter(x => x.g === g), fl = its.filter(it => sevOf(p, it.k) > 0).length; return fold("pg:" + g, esc(g), fl ? fl + " flagged" : "", its.map(it => postureSlider(p, it)).join(""), "", "pgroup subfold"); }).join("")}
        </div>
      </div>
      <div class="photos">${fileThumb(d, "photos.front", "Front photo")}${fileThumb(d, "photos.side", "Side photo")}${fileThumb(d, "photos.back", "Back photo")}</div>`, t),
    weight: t => fold(fk("weight"), "Weight & InBody", weightSummary(d.data), `
      <div class="ibwrap">
        <div>${fileThumb(d, "ib.file", "InBody sheet (photo or PDF)", "image/*,application/pdf")}<div class="ib-tools" data-key="${esc(key)}"></div></div>
        <div class="slgrid" style="flex:1">${WMETRICS.map(m => slider(d, m)).join("")}</div>
      </div>`, t) };
    return order.map((k, i) => secs[k] ? secs[k](orderBtns(k, i, order.length)) : "").join(""); })()}
    <div class="savebar">
      <span class="unsaved" ${d.dirty || !exists ? "" : "hidden"}>${exists ? "Unsaved changes" : "Not saved yet"}</span>
      ${exists && aDoc(c.id, st).updatedAt ? `<span class="meta">Last saved ${esc(new Date(aDoc(c.id, st).updatedAt || 0).toLocaleString())}</span>` : ""}
      <span style="flex:1"></span>
      ${exists ? `<button class="btn small danger" data-act="del-assess" data-client="${esc(c.id)}" data-st="${esc(st)}">Delete</button>` : `<button class="btn small" data-act="cancel-assess" data-client="${esc(c.id)}" data-key="${esc(key)}">Cancel</button>`}
      ${exists && d.dirty ? `<button class="btn small" data-act="discard" data-key="${esc(key)}">Discard</button>` : ""}
      <button class="btn primary" data-act="save-assess" data-key="${esc(key)}" data-client="${esc(c.id)}" data-st="${esc(st)}">Save assessment ${n}</button>
    </div>
  </div>`;
}
function assessTab(c) {
  const list = assessList(c.id), pend = ui.newAs[c.id];
  let cur = ui.ast[c.id];
  if (!(cur && (cur === pend || list.some(d => stOf(d, c.id) === cur)))) cur = pend || (list.length ? stOf(list[list.length - 1], c.id) : null);
  if (!cur) return `<div class="empty"><b>No assessments yet</b>Start the first one: pick its date, then fill in posture, measurements and InBody.
    <div style="margin-top:14px"><button class="btn primary" data-act="add-assess" data-client="${esc(c.id)}">+ Start assessment 1</button></div></div>`;
  const chips = list.map((d, i) => { const st = stOf(d, c.id); return `<button class="achip" data-act="pick-assess" data-client="${esc(c.id)}" data-st="${esc(st)}" aria-pressed="${st === cur}"><b>Assessment ${i + 1}</b><small>${d.date ? esc(fmtDate(d.date)) : "No date"}</small></button>`; }).join("")
    + (pend ? `<button class="achip new" data-act="pick-assess" data-client="${esc(c.id)}" data-st="${esc(pend)}" aria-pressed="${pend === cur}"><b>Assessment ${list.length + 1}</b><small>New · not saved</small></button>` : "");
  return `<div class="achips">${chips}${pend ? "" : `<button class="btn small primary" data-act="add-assess" data-client="${esc(c.id)}">+ Add assessment</button>`}</div>
    ${assessmentForm(c, cur)}`;
}
function patternsHtml(p) {
  const ps = patterns(p);
  return ps.length ? `<div class="patt">${ps.map(([n, t]) => `<div><b>${esc(n)}</b>${esc(t)}</div>`).join("")}</div>` : "";
}

/* ---------- progress charts ---------- */
function metricVals(cid, fn) { return assessList(cid).map(d => fn(d)); }
function miniLine(title, unit, vals, cid, better) {
  const W = 300, H = 150, L = 14, R = 14, T = 26, B = 26, n = vals.length, list = assessList(cid);
  const have = vals.map((v, i) => [v, i]).filter(([v]) => v != null);
  if (!have.length) return "";
  let lo = Math.min(...have.map(x => x[0])), hi = Math.max(...have.map(x => x[0]));
  if (lo === hi) { lo -= 1; hi += 1; } const pad = (hi - lo) * .15; lo -= pad; hi += pad;
  const x = i => n < 2 ? W / 2 : L + i * (W - L - R) / (n - 1), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const anchor = i => n < 2 ? "middle" : i === 0 ? "start" : i === n - 1 ? "end" : "middle";
  const path = have.map(([v, i], k) => (k ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join(" ");
  const first = have[0], last = have[have.length - 1];
  let delta = "";
  if (have.length > 1) {
    const dv = last[0] - first[0], good = better ? (better > 0 ? dv > 0 : dv < 0) : null;
    delta = `<span class="delta ${dv === 0 || good == null ? "" : good ? "up" : "down"}">${dv > 0 ? "▲ +" : dv < 0 ? "▼ " : ""}${fmt1(dv)}${unit ? " " + esc(unit) : ""}</span>`;
  }
  const showVal = i => n <= 5 || i === have[0][1] || i === have[have.length - 1][1];
  return `<figure class="mchart"><figcaption><b>${esc(title)}</b>${delta}</figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)} across assessments">
      ${[0, .5, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${(T + f * (H - T - B)).toFixed(1)}" y2="${(T + f * (H - T - B)).toFixed(1)}" stroke="var(--line)" stroke-width="1"/>`).join("")}
      <path d="${path}" fill="none" stroke="var(--muted)" stroke-width="2"/>
      ${have.map(([v, i]) => { const dt = list[i]?.date; return `
        <circle cx="${x(i)}" cy="${y(v)}" r="${n > 6 ? 4 : 6}" fill="${serCol(i)}" stroke="var(--surface)" stroke-width="2" data-tip="${esc("Assessment " + (i + 1) + (dt ? " · " + fmtDate(dt) : "") + ": " + fmt1(v) + (unit ? " " + unit : ""))}"/>
        ${showVal(i) ? `<text x="${x(i)}" y="${y(v) - 11}" text-anchor="${anchor(i)}" font-size="12" font-weight="700" fill="var(--ink)">${fmt1(v)}</text>` : ""}`; }).join("")}
      ${vals.map((_, i) => n <= 8 || i === 0 || i === n - 1 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="${anchor(i)}" font-size="11" fill="var(--muted)">A${i + 1}</text>` : "").join("")}
    </svg></figure>`;
}
function groupedBars(cid) {
  const rows = CIRC.filter(([k]) => !["armL", "flexL", "forearmL", "thighL", "calfL"].includes(k))
    .map(([k, l]) => ({ l, vals: metricVals(cid, d => num(d.m?.[k])) })).filter(r => r.vals.some(v => v != null));
  if (!rows.length) return "";
  const n = rows[0].vals.length, bw = Math.max(5, Math.min(14, Math.floor(56 / Math.max(1, n)) - 2)), gw = Math.max(70, n * (bw + 2) + 18);
  const W = Math.max(520, rows.length * gw + 40), H = 230, T = 16, B = 40, L = 36;
  const max = Math.max(...rows.flatMap(r => r.vals.filter(v => v != null))) * 1.1;
  const y = v => T + (1 - v / max) * (H - T - B);
  const ticks = [0, .25, .5, .75, 1].map(f => Math.round(max * f));
  return `<div class="hscroll"><svg viewBox="0 0 ${W} ${H}" width="${W}" style="max-width:none" role="img" aria-label="Body circumferences by assessment">
    ${ticks.map(t => `<line x1="${L}" x2="${W}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="var(--line)"/><text x="${L - 6}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">${t}</text>`).join("")}
    ${rows.map((r, gi) => { const gx = L + 10 + gi * gw; return r.vals.map((v, i) => v == null ? "" :
      `<rect x="${gx + i * (bw + 2)}" y="${y(v).toFixed(1)}" width="${bw}" height="${(H - B - y(v)).toFixed(1)}" rx="2" fill="${serCol(i)}" data-tip="${esc(r.l + " · Assessment " + (i + 1) + ": " + fmt1(v) + " cm")}"/>`).join("")
      + `<text x="${gx + (n * (bw + 2)) / 2}" y="${H - B + 16}" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(r.l.replace(" relaxed", "").replace(" (navel)", ""))}</text>`; }).join("")}
  </svg></div>`;
}
const legendFor = list => `<div class="legend">${list.map((d, i) => `<span><i style="background:${serCol(i)}"></i>Assessment ${i + 1}${d.date ? ` <small>${esc(fmtDate(d.date))}</small>` : ""}</span>`).join("")}</div>`;
function progressView(c) {
  const docs = assessList(c.id);
  if (!docs.length) return `<div class="empty"><b>No assessments yet</b>Save the first assessment, then add more over time, and the charts will appear here.</div>`;
  const rows = [
    ["Date", d => d.date ? fmtDate(d.date) : null, "", 0, true],
    ["Weight", d => num(d.weight), "kg", 0],
    ["BMI", d => bmi(d), "", -1],
    ["Body fat", d => num(d.ib?.pbf), "%", -1],
    ["Body fat mass", d => num(d.ib?.bfm), "kg", -1],
    ["Skeletal muscle mass", d => num(d.ib?.smm), "kg", 1],
    ["Visceral fat level", d => num(d.ib?.vfl), "", -1],
    ["BMR", d => num(d.ib?.bmr), "kcal", 1],
    ["Total body water", d => num(d.ib?.tbw), "L", 0],
    ["InBody score", d => num(d.ib?.score), "", 1],
    ["Posture score", d => postureScore(d.posture || {}), "/100", 1],
    ["Posture issues", d => issueCount(d.posture || {}), "", -1],
    ...CIRC.map(([k, l]) => [l, d => num(d.m?.[k]), "cm", ["waist", "abdomen", "hips"].includes(k) ? -1 : 0]),
  ];
  const table = `<div class="hscroll"><table class="cmp"><thead><tr><th>Measure</th>${docs.map((d, i) => `<th><i style="background:${serCol(i)}"></i>A${i + 1}</th>`).join("")}<th>Change</th></tr></thead><tbody>
    ${rows.map(([l, fn, u, better, text]) => {
      const vs = docs.map(d => d ? fn(d) : null);
      if (vs.every(v => v == null)) return "";
      const have = vs.filter(v => v != null);
      let ch = "";
      if (!text && have.length > 1) { const dv = have[have.length - 1] - have[0]; const good = better ? (better > 0 ? dv > 0 : dv < 0) : null;
        ch = `<span class="delta ${dv === 0 || good == null ? "" : good ? "up" : "down"}">${dv > 0 ? "+" : ""}${fmt1(dv)}</span>`; }
      return `<tr><td>${esc(l)}${u ? ` <small>${esc(u)}</small>` : ""}</td>${vs.map(v => `<td>${v == null ? "—" : text ? esc(v) : fmt1(v)}</td>`).join("")}<td>${ch}</td></tr>`;
    }).join("")}</tbody></table></div>`;
  const flagged = POSTURE.filter(it => docs.some(d => d && sevOf(d.posture, it.k)));
  const ptable = flagged.length ? `<div class="hscroll"><table class="cmp"><thead><tr><th>Posture issue</th>${docs.map((d, i) => `<th><i style="background:${serCol(i)}"></i>A${i + 1}</th>`).join("")}</tr></thead><tbody>
    ${flagged.map(it => `<tr><td>${esc(it.n)}</td>${docs.map(d => { if (!d) return "<td>—</td>"; const s = sevOf(d.posture, it.k); return `<td><span class="sev s${s}">${SEV[s]}</span></td>`; }).join("")}</tr>`).join("")}
    </tbody></table></div>` : `<p class="meta">No posture issues flagged in any assessment.</p>`;
  return `${legendFor(docs)}
    <div class="mgrid">
      ${miniLine("Weight", "kg", metricVals(c.id, d => num(d.weight)), c.id, 0)}
      ${miniLine("Body fat", "%", metricVals(c.id, d => num(d.ib?.pbf)), c.id, -1)}
      ${miniLine("Skeletal muscle", "kg", metricVals(c.id, d => num(d.ib?.smm)), c.id, 1)}
      ${miniLine("Waist", "cm", metricVals(c.id, d => num(d.m?.waist)), c.id, -1)}
      ${miniLine("Visceral fat", "", metricVals(c.id, d => num(d.ib?.vfl)), c.id, -1)}
      ${miniLine("Posture score", "", metricVals(c.id, d => postureScore(d.posture || {})), c.id, 1)}
    </div>
    <div class="sub">Body measurements</div>${groupedBars(c.id) || `<p class="meta">Add circumferences to see this chart.</p>`}
    <div class="sub">Full comparison</div>${table}
    <div class="sub">Posture comparison</div>${ptable}`;
}

/* ---------- workouts ---------- */
const T = (name, goal, days) => ({ name, goal, days: days.map(([n, ex]) => ({ name: n, ex: ex.map(s => { const [en, sets, reps, rest] = s.split("|"); return { n: en, s: sets, r: reps, rest: rest || "", note: "" }; }) })) });
const BUILTIN = {
  "builtin-fullbody": T("Full Body Beginner", "Build a base of strength and technique · 3 days/week", [
    ["Day A", ["Goblet Squat|3|10-12|60s", "Dumbbell Bench Press|3|10-12|60s", "Lat Pulldown|3|10-12|60s", "Romanian Deadlift|3|10|90s", "Plank|3|30s|45s"]],
    ["Day B", ["Leg Press|3|12|60s", "Seated Cable Row|3|12|60s", "Dumbbell Shoulder Press|3|10|60s", "Walking Lunges|2|10/leg|60s", "Dead Bug|3|10/side|45s"]],
    ["Day C", ["Trap Bar Deadlift|3|8|90s", "Incline Dumbbell Press|3|10|60s", "Chest-Supported Row|3|10|60s", "Lying Leg Curl|3|12|60s", "Pallof Press|3|10/side|45s"]]]),
  "builtin-upperlower": T("Upper / Lower", "Muscle and strength · 4 days/week", [
    ["Upper 1", ["Barbell Bench Press|4|6-8|2m", "Barbell Row|4|8|90s", "Overhead Press|3|8-10|90s", "Pull-Up|3|max|90s", "Cable Lateral Raise|3|15|45s", "Triceps Pushdown|3|12|45s"]],
    ["Lower 1", ["Back Squat|4|6-8|2m", "Romanian Deadlift|3|8-10|90s", "Bulgarian Split Squat|3|10/leg|60s", "Leg Extension|3|12-15|45s", "Standing Calf Raise|4|12|45s"]],
    ["Upper 2", ["Incline Dumbbell Press|4|8-10|90s", "Lat Pulldown|4|10|60s", "Dumbbell Shoulder Press|3|10|60s", "Seated Cable Row|3|12|60s", "Dumbbell Curl|3|12|45s", "Face Pull|3|15|45s"]],
    ["Lower 2", ["Deadlift|3|5|2-3m", "Leg Press|3|10-12|90s", "Hip Thrust|3|10|90s", "Lying Leg Curl|3|12|60s", "Hanging Knee Raise|3|12|45s"]]]),
  "builtin-ppl": T("Push / Pull / Legs", "Hypertrophy · 3 or 6 days/week", [
    ["Push", ["Barbell Bench Press|4|8|2m", "Incline Dumbbell Press|3|10|90s", "Overhead Press|3|8-10|90s", "Cable Lateral Raise|3|15|45s", "Cable Fly|3|12-15|45s", "Overhead Triceps Extension|3|12|45s"]],
    ["Pull", ["Pull-Up|4|6-10|2m", "Barbell Row|3|8-10|90s", "Seated Cable Row|3|12|60s", "Face Pull|3|15|45s", "Barbell Curl|3|10|60s", "Hammer Curl|3|12|45s"]],
    ["Legs", ["Back Squat|4|8|2m", "Romanian Deadlift|3|10|90s", "Leg Press|3|12|90s", "Lying Leg Curl|3|12|60s", "Standing Calf Raise|4|15|45s", "Cable Crunch|3|15|45s"]]]),
  "builtin-fatloss": T("Fat Loss Circuit", "Burn fat, keep muscle · 3 circuits of 40s work / 20s rest", [
    ["Circuit A", ["Kettlebell Swing|3|40s|20s", "Push-Up|3|40s|20s", "Goblet Squat|3|40s|20s", "TRX Row|3|40s|20s", "Mountain Climbers|3|40s|20s", "Rowing Machine|3|250m|60s"]],
    ["Circuit B", ["Dumbbell Thruster|3|40s|20s", "Reverse Lunge|3|40s|20s", "Battle Ropes|3|30s|30s", "Dumbbell Renegade Row|3|40s|20s", "Burpee|3|30s|30s", "Assault Bike|3|30s sprint|60s"]],
    ["Circuit C", ["Sled Push|4|20m|60s", "Box Step-Up|3|40s|20s", "Medicine Ball Slam|3|40s|20s", "Farmer's Carry|3|30m|45s", "Plank|3|45s|20s"]]]),
  "builtin-posture": T("Posture Correction", "Fix upper and lower crossed patterns · 2-3 days/week or as warm-up", [
    ["Upper body posture", ["Chin Tuck|3|12 (5s hold)|30s", "Wall Angel|3|10|30s", "Face Pull|3|15|45s", "Band Pull-Apart|3|20|30s", "Thoracic Extension on Foam Roller|2|10|30s", "Doorway Pec Stretch|3|30s/side|15s"]],
    ["Lower body posture", ["Glute Bridge|3|15 (2s hold)|45s", "Dead Bug|3|10/side|30s", "Bird Dog|3|10/side|30s", "Half-Kneeling Hip Flexor Stretch|3|30s/side|15s", "Side Plank|3|30s/side|30s", "Clamshell|3|15/side|30s"]]]),
};
const EXERCISES = [...new Set(Object.values(BUILTIN).flatMap(t => t.days.flatMap(d => d.ex.map(e => e.n))).concat([
  "Front Squat", "Hack Squat", "Leg Extension", "Seated Leg Curl", "Sumo Deadlift", "Dumbbell Row", "T-Bar Row", "Chin-Up", "Dip", "Close-Grip Bench Press",
  "Arnold Press", "Rear Delt Fly", "Shrug", "Preacher Curl", "Skull Crusher", "Cable Crunch", "Russian Twist", "Treadmill Incline Walk", "Stair Climber", "Hip Abduction Machine"]))].sort();
const allTemplates = () => ({ ...BUILTIN, ...S.templates });

const EX_NEW = () => ({ n: "", s: "3", r: "10", rest: "60s", note: "" });
function progEditor(key, d, kind) {
  const days = d.data.days || [];
  const fk = i => "d:" + key + ":" + i;
  return `<div class="peditor" data-draft="${esc(key)}">
    <div class="fgrid wide">
      <label class="f">${kind === "tpl" ? "Template name" : "Program name"}${inp(d, "name")}</label>
      <label class="f">Goal / notes${inp(d, "goal")}</label>
    </div>
    <div class="row ptools"><span class="meta">${days.length} day${days.length === 1 ? "" : "s"} · ${days.reduce((n, x) => n + (x.ex || []).length, 0)} exercises · drag ⠿ to reorder</span><span style="flex:1"></span>
      <button class="btn small" data-act="fold-days" data-key="${esc(key)}" data-open="1">Expand all</button><button class="btn small" data-act="fold-days" data-key="${esc(key)}" data-open="0">Collapse all</button></div>
    <div class="pdlist">
    ${days.map((day, i) => { const open = !ui.closed[fk(i)], k = esc(key); return `<div class="pday ${open ? "open" : ""}" data-day="${i}" data-fold="${esc(fk(i))}">
      <div class="pdhead">
        <button type="button" class="ib chevb" data-act="fold" data-k="${esc(fk(i))}" aria-expanded="${open}" aria-label="Show or hide ${esc(day.name || "day")}"><span class="chev"></span></button>
        <span class="dragh" data-drag="day" title="Drag to reorder days" aria-hidden="true">⠿</span>
        <input class="dname" data-b="days.${i}.name" value="${esc(day.name || "")}" aria-label="Day name">
        <span class="dcount">${(day.ex || []).length} ex</span>
        <span class="dbtns"><button class="ib" data-act="mv-day" data-key="${k}" data-i="${i}" data-dir="-1" aria-label="Move day up" ${i ? "" : "disabled"}>↑</button><button class="ib" data-act="mv-day" data-key="${k}" data-i="${i}" data-dir="1" aria-label="Move day down" ${i < days.length - 1 ? "" : "disabled"}>↓</button><button class="ib" data-act="dup-day" data-key="${k}" data-i="${i}" title="Duplicate day" aria-label="Duplicate day">⧉</button><button class="ib danger" data-act="rm-day" data-key="${k}" data-i="${i}" title="Remove day" aria-label="Remove day">×</button></span>
      </div>
      <div class="fold-b" ${open ? "" : "hidden"}>
        <div class="exhead" aria-hidden="true"><span></span><span>Exercise</span><span>Sets</span><span>Reps</span><span>Rest</span><span>Notes</span><span></span></div>
        <div class="exlist">${(day.ex || []).map((e, j) => `<div class="exrow" data-i="${i}" data-j="${j}">
          <span class="dragh" data-drag="ex" title="Drag to reorder" aria-hidden="true">⠿</span>
          <input list="exlist" data-b="days.${i}.ex.${j}.n" value="${esc(e.n || "")}" aria-label="Exercise" placeholder="Exercise" class="exn">
          <label class="exf"><small>Sets</small><input data-b="days.${i}.ex.${j}.s" value="${esc(e.s || "")}" aria-label="Sets" inputmode="numeric"></label>
          <label class="exf"><small>Reps</small><input data-b="days.${i}.ex.${j}.r" value="${esc(e.r || "")}" aria-label="Reps"></label>
          <label class="exf"><small>Rest</small><input data-b="days.${i}.ex.${j}.rest" value="${esc(e.rest || "")}" aria-label="Rest"></label>
          <input data-b="days.${i}.ex.${j}.note" value="${esc(e.note || "")}" aria-label="Notes" placeholder="Notes" class="exnote">
          <span class="exbtns"><button class="ib" data-act="mv-ex" data-key="${k}" data-i="${i}" data-j="${j}" data-dir="-1" aria-label="Move up" ${j ? "" : "disabled"}>↑</button><button class="ib" data-act="mv-ex" data-key="${k}" data-i="${i}" data-j="${j}" data-dir="1" aria-label="Move down" ${j < (day.ex || []).length - 1 ? "" : "disabled"}>↓</button><button class="ib" data-act="dup-ex" data-key="${k}" data-i="${i}" data-j="${j}" title="Duplicate" aria-label="Duplicate exercise">⧉</button><button class="ib danger" data-act="rm-ex" data-key="${k}" data-i="${i}" data-j="${j}" aria-label="Remove exercise">×</button></span>
        </div>`).join("") || `<p class="meta exempty">No exercises yet.</p>`}</div>
        <button class="btn small" data-act="add-ex" data-key="${k}" data-i="${i}">+ Exercise</button>
      </div>
    </div>`; }).join("")}
    </div>
    <button class="btn" data-act="add-day" data-key="${esc(key)}">+ Add day</button>
    <div class="savebar">
      <span class="unsaved" ${d.dirty ? "" : "hidden"}>Unsaved changes</span><span style="flex:1"></span>
      <button class="btn small" data-act="close-editor" data-key="${esc(key)}">${d.dirty ? "Discard" : "Close"}</button>
      <button class="btn primary" data-act="save-prog" data-key="${esc(key)}">Save</button>
    </div>
  </div>`;
}
function progRead(p) {
  return `<div class="pdays">${(p.days || []).map(day => `<div class="pdread"><h4>${esc(day.name || "Day")}</h4><ol>${(day.ex || []).filter(e => e.n).map(e =>
    `<li><b>${esc(e.n)}</b> <span>${esc([e.s && e.r ? e.s + " × " + e.r : e.s || e.r, e.rest && "rest " + e.rest].filter(Boolean).join(" · "))}</span>${e.note ? `<small>${esc(e.note)}</small>` : ""}</li>`).join("")}</ol></div>`).join("")}</div>`;
}
function workoutsView(c) {
  const progs = Object.values(S.workouts).filter(w => w.clientId === c.id).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const tpls = allTemplates();
  const editing = ui.editProg[c.id];
  const nw = ui.newProg[c.id];
  return `<div class="newprog">
      <div><b>New program</b><span class="meta">Build one from scratch or start from a template, then adjust it for ${esc(c.name.split(" ")[0])}.</span></div>
      <div class="row">
        <button class="btn" data-act="new-prog" data-client="${esc(c.id)}" data-tpl="">Custom program</button>
        <select id="tplpick" aria-label="Template">${Object.entries(tpls).map(([id, t]) => `<option value="${esc(id)}">${esc(t.name)}</option>`).join("")}</select>
        <button class="btn primary" data-act="new-prog" data-client="${esc(c.id)}" data-tpl="pick">Apply template</button>
      </div></div>
    ${progs.length ? progs.map(p => {
      const key = "wp:" + p.id;
      if (editing === p.id) { const d = draft(key, () => clone({ name: p.name, goal: p.goal, days: p.days || [] })); return `<div class="pcardw">${progEditor(key, d, "prog")}</div>`; }
      return `<article class="pcardw"><div class="pwhead"><div><h3>${esc(p.name || "Program")}</h3><div class="meta">${esc([p.goal, p.source && "From " + p.source, p.createdAt && "Created " + new Date(p.createdAt).toLocaleDateString()].filter(Boolean).join(" · "))}</div></div>
        <div class="row"><button class="btn small" data-act="edit-prog" data-client="${esc(c.id)}" data-id="${esc(p.id)}">Edit</button>
        <button class="btn small" data-act="prog-to-tpl" data-id="${esc(p.id)}">Save as template</button>
        <button class="btn small danger" data-act="del-prog" data-id="${esc(p.id)}">Delete</button></div></div>
        ${progRead(p)}</article>`;
    }).join("") : `<div class="empty"><b>No program yet</b>Create a custom program or apply a template above.</div>`}`;
}
function programsView() {
  const custom = Object.values(S.templates).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const ed = ui.editTpl;
  const card = (id, t, builtin) => {
    if (ed === id) { const d = draft("tp:" + id, () => clone({ name: t.name, goal: t.goal, days: t.days || [] })); return `<div class="pcardw">${progEditor("tp:" + id, d, "tpl")}</div>`; }
    return `<article class="pcardw"><div class="pwhead"><div><h3>${esc(t.name)}${builtin ? ` <span class="badge low">Built-in</span>` : ""}</h3><div class="meta">${esc(t.goal || "")} · ${(t.days || []).length} days</div></div>
      <div class="row">${builtin ? `<button class="btn small" data-act="dup-tpl" data-id="${esc(id)}">Duplicate to edit</button>`
        : `<button class="btn small" data-act="edit-tpl" data-id="${esc(id)}">Edit</button><button class="btn small danger" data-act="del-tpl" data-id="${esc(id)}">Delete</button>`}</div></div>
      <details><summary>Show exercises</summary>${progRead(t)}</details></article>`;
  };
  return `<section class="block"><div class="wrap">
    <div class="head"><div><h2>Templates</h2><p>Ready-made programs you can apply to any client from their Workouts tab.</p></div>
      <button class="btn primary" data-act="new-tpl">New template</button></div>
    ${custom.length ? `<div class="sub">Your templates</div><div class="plist">${custom.map(t => card(t.id, t, false)).join("")}</div>` : ""}
    <div class="sub">Built-in templates</div><div class="plist">${Object.entries(BUILTIN).map(([id, t]) => card(id, t, true)).join("")}</div>
  </div></section>`;
}

/* ---------- client page with tabs ---------- */
const TABS = [["overview", "Overview"], ["workouts", "Workout"], ["progress", "Progress"], ["assess", "Assessments"]];
function clientTabs(c) {
  let t = ui.tab[c.id] || "overview"; if (!TABS.some(([k]) => k === t)) t = "assess";
  const na = assessList(c.id).length;
  let body;
  if (t === "overview") body = `<dl class="kv">
      <div><dt>Phone</dt><dd>${esc(c.phone || "—")}</dd></div>
      <div><dt>Email</dt><dd>${esc(c.email || "—")}</dd></div>
      <div><dt>Age</dt><dd>${esc(c.age || "—")}</dd></div>
      <div><dt>Goal</dt><dd>${esc(c.goal || "—")}</dd></div>
    </dl>
    ${c.notes ? `<p class="note">${esc(c.notes)}</p>` : ""}
    ${loginBox(c)}
    <div class="sub">Packages <button class="btn primary small" data-act="add-booking" data-client="${esc(c.id)}">New package</button></div>
    ${(() => { const ps = clientPkgs(c.id); return ps.length ? `<div class="plist">${ps.map(b => pkgCard(b, false)).join("")}</div>` : `<div class="empty"><b>No packages yet</b>Create one to start counting sessions.</div>`; })()}`;
  else if (t === "progress") body = progressView(c);
  else if (t === "workouts") body = workoutsView(c);
  else body = assessTab(c);
  return `<div class="tabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" aria-selected="${k === t}" data-act="tab" data-client="${esc(c.id)}" data-t="${k}">${l}${k === "assess" && na ? ` <span class="tcount">${na}</span>` : ""}</button>`).join("")}</div>
    <div class="tabbody">${body}</div>`;
}

function clientView(id) {
  const c = S.clients[id];
  if (!c) return `<section class="block"><div class="wrap"><div class="empty"><b>${S.loaded ? "Client not found" : "Loading…"}</b>${S.loaded ? "This client may have been deleted." : ""}</div><a class="back" href="#clients">← All clients</a></div></section>`;
  return `<section><div class="wrap">
    <a class="back" href="#clients">← All clients</a>
    <div class="profile">
      <div class="av lg">${c.photoId ? img(c.photoId, c.name) : esc(initials(c.name))}</div>
      <div class="pname"><div class="eyebrow">Client profile</div><h1>${esc(c.name)}</h1></div>
      <button class="btn" data-act="edit-client" data-id="${esc(c.id)}">Edit client</button>
    </div>
    ${clientTabs(c)}
  </div></section>`;
}

function statusNote() {
  if (DEMO) return !S.admin ? "" : `<div class="demobar" role="note"><b>Demo</b><span>A look around ${esc(coach())}'s dashboard with sample clients. You can open everything, but nothing can be saved or changed.</span></div>`;
  if (MODE === "dashboard" && !S.admin) return "";
  if (S.noConfig) return MODE === "dashboard" ? `<div class="wrap"><p class="note">This site isn't connected to its database yet. Add the Firebase settings in js/config.js.</p></div>` : "";
  if (S.slow && !S.loaded) return `<div class="wrap"><p class="note">Still loading. Check your internet connection.</p></div>`;
  return "";
}

/* ---------- coach login ---------- */
function stopLoading() { document.documentElement.classList.remove("pt-loading"); }
function missingView() {
  stopLoading();
  const off = S.noTrainer === "off";
  return `<section class="block"><div class="wrap"><div class="authcard"><div class="eyebrow">PT+</div><h1>${off ? "Not available" : "Page not found"}</h1>
    <p class="meta">${off ? "This trainer's page is paused right now." : "There's no trainer at this address. Check the link you were sent."}</p></div></div></section>`;
}
function loginView() {
  if (S.authReady) stopLoading();
  if (S.user && S.needVerify) return `<section class="block"><div class="wrap"><div class="authcard"><div class="eyebrow">One last step</div><h1>Confirm your email</h1>
    <p class="meta">We sent a link to <b>${esc(S.user.email)}</b>. Open it, then come back and tap the button below. Check spam if you don't see it.</p>
    <div class="row" style="margin-top:14px"><button class="btn primary" data-act="verify-done">I confirmed it</button><button class="btn" data-act="verify-resend">Send again</button><button class="btn" data-act="sign-out">Sign out</button></div></div></div></section>`;
  if (S.user && S.noTrainer) return `<section class="block"><div class="wrap"><div class="authcard"><div class="eyebrow">PT+</div><h1>${S.noTrainer === "off" ? "Account paused" : "No dashboard yet"}</h1>
    <p class="meta">${S.noTrainer === "off" ? "Your PT+ dashboard is paused. Contact PT+ to turn it back on." : `<b>${esc(S.user.email)}</b> isn't linked to a trainer on PT+ yet. Ask PT+ to add you with this exact email.`}</p>
    <div class="row" style="margin-top:14px"><button class="btn" data-act="sign-out">Sign out</button></div></div></div></section>`;
  if (S.noConfig) return `<section class="block"><div class="wrap"><div class="authcard"><div class="eyebrow">Coach dashboard</div><h1>Almost ready</h1><p class="note">The database isn't connected yet. Paste the Firebase settings into js/config.js and reload.</p></div></div></section>`;
  if (!S.authReady) return `<section class="block"><div class="wrap"><div class="authcard"><p class="meta">Loading…</p></div></div></section>`;
  return `<section class="block"><div class="wrap"><form id="loginform" class="authcard" novalidate>
    <div class="eyebrow">PT+ trainer dashboard</div><h1>${ui.signup ? "Create your password" : "Sign in"}</h1>
    ${S.denied ? `<p class="err">This account doesn't have access to this dashboard.</p>` : ""}
    ${ui.signup ? `<p class="meta">Use the email PT+ added you with. You'll get an email to confirm it.</p>` : ""}
    <div class="field"><label for="l-email">Email</label><input id="l-email" name="email" type="email" autocomplete="username" required></div>
    <div class="field"><label for="l-pass">Password</label><input id="l-pass" name="password" type="password" autocomplete="${ui.signup ? "new-password" : "current-password"}" required></div>
    <p class="err" id="lerr"></p>
    <div class="row"><button class="btn primary" type="submit">${ui.signup ? "Create account" : "Sign in"}</button>${ui.signup ? "" : `<button class="btn" type="button" data-act="reset-pass">Forgot password</button>`}</div>
    <p class="meta small" style="margin-top:14px">${ui.signup ? `Already have a password? <a href="#" data-act="show-signup">Sign in</a>` : `First time here? <a href="#" data-act="show-signup">Create your password</a>`}</p>
  </form></div></section>`;
}
async function doLogin(f) {
  const fd = new FormData(f), err = f.querySelector("#lerr"), btn = f.querySelector("[type=submit]");
  const email = String(fd.get("email") || "").trim(), pass = String(fd.get("password") || "");
  if (!email || !pass) { err.textContent = "Enter your email and password."; return; }
  btn.disabled = true; btn.textContent = "Signing in…"; err.textContent = "";
  const label = btn.textContent;
  try {
    S.denied = false;
    if (ui.signup) {
      if (pass.length < 8) throw { code: "short" };
      const cred = await firebase.auth().createUserWithEmailAndPassword(email, pass);
      await cred.user.sendEmailVerification().catch(() => {});
      ui.signup = false;
    } else await firebase.auth().signInWithEmailAndPassword(email, pass);
  }
  catch (x) {
    const c = x?.code || "";
    err.textContent = c === "short" ? "Use at least 8 characters." : c === "auth/email-already-in-use" ? "This email already has a password. Sign in instead, or tap Forgot password." : c === "auth/weak-password" ? "Pick a stronger password." : /user-not-found|wrong-password|invalid-credential|invalid-login|invalid-email/.test(c) ? "Wrong email or password." : c === "auth/too-many-requests" ? "Too many tries. Wait a few minutes and try again." : "Couldn't sign in. Check your connection.";
    btn.disabled = false; btn.textContent = label;
  }
}
async function resetPass() {
  const email = document.getElementById("l-email")?.value.trim();
  if (!email) { toast("Type your email first, then tap Forgot password."); return; }
  try { await firebase.auth().sendPasswordResetEmail(email); toast("Password reset email sent."); } catch { toast("Couldn't send the reset email. Check the address."); }
}

/* ---------- client portal (public site) ---------- */
function loginBox(c) {
  const first = esc(String(c.name || "").split(" ")[0] || "the client");
  if (!c.pin || phone9(c.phone).length < 8) return `<div class="loginbox"><div><small>Client login</small><b>Off</b><span class="meta">Add ${first}'s phone and a 6-digit PIN in Edit client so they can see their program on the website.</span></div><button class="btn small" data-act="edit-client" data-id="${esc(c.id)}">Set up login</button></div>`;
  const msg = `Hi ${String(c.name || "").split(" ")[0]}, this is ${site().name}. You can follow your training program, assessments and package here:\n${siteUrl()}#me\nPhone: ${c.phone}\nPIN: ${c.pin}`;
  const wa = waNum(c.phone);
  return `<div class="loginbox"><div><small>Client login</small><b>${esc(c.phone)} · PIN ${esc(c.pin)}</b><span class="meta">${c.portalToken ? "Live on the website." : "Publishing…"}</span></div>
    <div class="row">${wa ? `<a class="btn small wa" href="https://wa.me/${esc(wa)}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">Send login on WhatsApp</a>` : ""}<button class="btn small" data-act="copy" data-v="${esc(msg)}">Copy</button></div></div>`;
}
function portalPayload(c) {
  const s = site();
  return {
    client: { id: c.id, name: c.name || "", goal: c.goal || "", age: c.age || "", photoId: c.photoId || "" },
    coach: { name: s.name || "", phone: s.phone || "", cc: s.cc || "" },
    bookings: clientPkgs(c.id).map(b => ({ id: b.id, clientId: c.id, pkg: b.pkg || "", total: b.total || 0, start: b.start || "", expiry: b.expiry || "", log: b.log || [], createdAt: b.createdAt || 0 })),
    assessments: Object.fromEntries(assessList(c.id).map(d => { const { id, ...rest } = d; return [stOf(d, c.id), rest]; })),
    workouts: Object.values(S.workouts).filter(w => w.clientId === c.id).map(w => ({ id: w.id, clientId: c.id, name: w.name || "", goal: w.goal || "", days: w.days || [], createdAt: w.createdAt || 0 })),
  };
}
let syncT, syncing = false;
function schedulePortalSync() { if (MODE !== "dashboard" || !S.admin || DEMO) return; clearTimeout(syncT); syncT = setTimeout(portalSync, 1500); }
async function portalSync() {
  if (!S.loaded || syncing) { schedulePortalSync(); return; }
  syncing = true;
  try {
    for (const c of Object.values(S.clients)) {
      try {
        const on = /^\d{6}$/.test(c.pin || "") && phone9(c.phone).length >= 8;
        if (!on) {
          if (c.portalToken) { await S.db.doc("portal/" + c.portalToken).delete(); await S.db.doc("clients/" + c.id).update({ portalToken: "", portalHash: "" }); }
          continue;
        }
        const json = stable(portalPayload(c));
        const [tok, h] = await Promise.all([portalToken(c.phone, c.pin), sha256(json)]);
        if (tok === c.portalToken && h === c.portalHash) continue;
        await S.db.doc("portal/" + tok).set({ ...JSON.parse(json), updatedAt: Date.now() });
        if (c.portalToken && c.portalToken !== tok) await S.db.doc("portal/" + c.portalToken).delete().catch(() => {});
        await S.db.doc("clients/" + c.id).update({ portalToken: tok, portalHash: h });
      } catch (x) { console.warn("portal sync", c.id, x?.code || x); }
    }
  } finally { syncing = false; }
}
let portalUnsub = null;
function openPortal(tok, silent) {
  return new Promise(resolve => {
    if (portalUnsub) portalUnsub();
    let first = true;
    portalUnsub = S.db.doc("portal/" + tok).onSnapshot(snap => {
      if (!snap.exists) {
        if (first) { first = false; portalUnsub(); portalUnsub = null; if (silent) store.del(PKEY()); resolve(false); return; }
        closePortal(); toast("Your login changed. Ask " + coach() + " for your new PIN."); return;
      }
      const p = snap.data(), c = p.client || {};
      S.portal = { tok, coach: p.coach || {}, updatedAt: p.updatedAt };
      S.clients = { [c.id]: c };
      S.bookings = Object.fromEntries((p.bookings || []).map(b => [b.id, b]));
      S.assessments = Object.fromEntries(Object.entries(p.assessments || {}).map(([k, d]) => [c.id + "_" + k, { ...d, id: c.id + "_" + k }]));
      S.workouts = Object.fromEntries((p.workouts || []).map(w => [w.id, w]));
      render();
      if (first) { first = false; resolve(true); }
    }, () => { if (first) { first = false; resolve(false); } });
  });
}
function closePortal() {
  if (portalUnsub) { portalUnsub(); portalUnsub = null; }
  store.del(PKEY()); S.portal = null; S.clients = {}; S.bookings = {}; S.assessments = {}; S.workouts = {}; ui.ptab = null;
  render();
}
let ptries = 0, plockUntil = 0;
async function doPortalLogin(f) {
  const fd = new FormData(f), err = f.querySelector("#perr"), btn = f.querySelector("[type=submit]");
  const phone = String(fd.get("phone") || ""), pin = String(fd.get("pin") || "").replace(/\s/g, "");
  err.textContent = "";
  if (!S.db) { err.textContent = "Client login isn't available yet."; return; }
  if (Date.now() < plockUntil) { err.textContent = "Too many tries. Wait a minute and try again."; return; }
  if (phone9(phone).length < 8) { err.textContent = "Enter the phone number you gave " + coach() + "."; return; }
  if (!/^\d{6}$/.test(pin)) { err.textContent = "Your PIN is 6 digits."; return; }
  btn.disabled = true; btn.textContent = "Checking…";
  const ok = await openPortal(await portalToken(phone, pin));
  btn.disabled = false; btn.textContent = "Open my program";
  if (!ok) {
    if (++ptries >= 5) { ptries = 0; plockUntil = Date.now() + 60000; }
    err.textContent = "No match for that phone and PIN. Check them, or message " + coach() + " for your PIN.";
    return;
  }
  ptries = 0;
  if (fd.get("remember")) store.set(PKEY(), S.portal.tok); else store.del(PKEY());
  window.scrollTo(0, 0);
}
function assessmentRead(c, st) {
  const d = aDoc(c.id, st), name = "Assessment " + assessNo(c.id, st);
  if (!d) return `<div class="empty"><b>${esc(name)}: not done yet</b>${esc(coach())} adds it after your session.</div>`;
  const p = d.posture || {}, b = bmi(d);
  const kv = (l, v) => `<div><dt>${esc(l)}</dt><dd>${esc(v)}</dd></div>`;
  const body = [["Weight", d.weight && d.weight + " kg"], ["Height", d.height && d.height + " cm"], ["BMI", b && fmt1(b)]].filter(x => x[1]);
  const circ = CIRC.filter(([k]) => d.m?.[k]);
  const ib = INBODY.filter(([k]) => d.ib?.[k]);
  const found = POSTURE.filter(it => sevOf(p, it.k) > 0);
  const ph = [["front", "Front"], ["side", "Side"], ["back", "Back"]].filter(([k]) => d.photos?.[k]);
  const ibf = d.ib?.file;
  return `<div class="aread">
    <p class="meta">${esc(name)}${d.date ? " · " + esc(fmtDate(d.date)) : ""}</p>
    ${body.length || circ.length ? `<div class="fsec"><h3>Weight & measurements</h3>${body.length ? `<dl class="kv">${body.map(([l, v]) => kv(l, v)).join("")}</dl>` : ""}
      ${circ.length ? `<h4 class="mini">Circumferences (cm)</h4><dl class="kv">${circ.map(([k, l]) => kv(l, d.m[k])).join("")}</dl>` : ""}</div>` : ""}
    ${ib.length || ibf ? `<div class="fsec"><h3>InBody${d.ib?.date ? " · " + esc(fmtDate(d.ib.date)) : ""}</h3>
      ${ib.length ? `<dl class="kv">${ib.map(([k, l, u]) => kv(l, d.ib[k] + (u ? " " + u : ""))).join("")}</dl>` : ""}
      ${ibf ? `<p style="margin-top:14px"><a class="btn small" href="${esc(blob(ibf))}" data-img="${esc(ibf)}" target="_blank" rel="noopener">Open InBody sheet</a></p>` : ""}</div>` : ""}
    <div class="fsec"><h3>Posture</h3>
      <div class="post">
        <div class="map">${bodyMap(p)}${bodyLegend}<div class="score"><b>${postureScore(p)}</b><span>Posture score / 100</span></div></div>
        <div>${found.length ? `<ul class="flist">${found.map(it => `<li><b>${esc(it.n)}</b><span>${SEV[sevOf(p, it.k)]}${p[it.k]?.side ? " · " + (p[it.k].side === "R" ? "Right" : "Left") : ""}</span></li>`).join("")}</ul>` : `<p class="note">No posture issues found.</p>`}
          ${patternsHtml(p)}${d.pnotes ? `<p class="note">${esc(d.pnotes)}</p>` : ""}</div>
      </div>
      ${ph.length ? `<div class="photos">${ph.map(([k, l]) => `<div class="upl"><a class="uplbox" href="${esc(blob(d.photos[k]))}" data-img="${esc(d.photos[k])}" target="_blank" rel="noopener">${img(d.photos[k], l + " photo")}</a></div>`).join("")}</div>` : ""}
    </div>
    ${d.notes ? `<div class="fsec"><h3>Coach notes</h3><p class="note">${esc(d.notes)}</p></div>` : ""}
  </div>`;
}
function portalView() {
  if (!S.portal) return `<section class="block"><div class="wrap"><form id="portalform" class="authcard" novalidate>
    <div class="eyebrow">Clients of ${esc(coach())}</div><h1>Your program</h1>
    <p class="meta">Enter the phone number you gave ${esc(coach())} and your 6-digit PIN to see your workouts, assessments, progress and sessions.</p>
    <div class="field"><label for="p-phone">Phone number</label><input id="p-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="05x xxx xxxx" required></div>
    <div class="field"><label for="p-pin">PIN</label><input id="p-pin" name="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 digits" required></div>
    <label class="check"><input id="p-rem" type="checkbox" name="remember" checked> Keep me signed in on this device</label>
    <p class="err" id="perr"></p>
    <button class="btn primary" type="submit">Open my program</button>
    <p class="meta small">Don't have a PIN? Ask ${esc(coach())} for one at your next session.</p>
  </form></div></section>`;
  const c = Object.values(S.clients)[0] || {};
  const t = ui.ptab || "package";
  const TABS_P = [["package", "My sessions"], ["program", "My program"], ["assess", "Assessments"], ["progress", "Progress"]];
  let body;
  if (t === "package") { const ps = clientPkgs(c.id); body = ps.length ? `<div class="plist">${ps.map(b => pkgCard(b, false)).join("")}</div>` : `<div class="empty"><b>No package yet</b>Your sessions will show here once ${esc(coach())} adds your package.</div>`; }
  else if (t === "program") { const ws = Object.values(S.workouts).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)); body = ws.length ? ws.map(p => `<article class="pcardw"><div class="pwhead"><div><h3>${esc(p.name || "Program")}</h3>${p.goal ? `<div class="meta">${esc(p.goal)}</div>` : ""}</div></div>${progRead(p)}</article>`).join("") : `<div class="empty"><b>No program yet</b>${esc(coach())} will add your workout program here.</div>`; }
  else if (t === "assess") { const list = assessList(c.id); if (!list.length) body = `<div class="empty"><b>No assessments yet</b>${esc(coach())} adds them after your sessions.</div>`; else { const sts = list.map(d => stOf(d, c.id)), st = sts.includes(ui.pst) ? ui.pst : sts[sts.length - 1]; body = `<div class="achips">${list.map((d, i) => `<button class="achip" data-act="pst" data-t="${esc(sts[i])}" aria-pressed="${sts[i] === st}"><b>Assessment ${i + 1}</b><small>${d.date ? esc(fmtDate(d.date)) : ""}</small></button>`).join("")}</div>${assessmentRead(c, st)}`; } }
  else body = progressView(c);
  const co = S.portal.coach || {};
  return `<section><div class="wrap">
    <div class="profile">
      <div class="av lg">${c.photoId ? img(c.photoId, c.name) : esc(initials(c.name))}</div>
      <div class="pname"><div class="eyebrow">Welcome back</div><h1>${esc(c.name)}</h1>${c.goal ? `<div class="meta">Goal: ${esc(c.goal)}</div>` : ""}</div>
      <div class="row">${co.phone && waNum(co.phone, co.cc) ? `<a class="btn wa" href="https://wa.me/${esc(waNum(co.phone, co.cc))}" target="_blank" rel="noopener">Message ${esc(String(co.name || coach()).split(" ")[0])}</a>` : ""}<button class="btn" data-act="portal-out">Log out</button></div>
    </div>
    <div class="tabs" role="tablist">${TABS_P.map(([k, l]) => `<button role="tab" aria-selected="${k === t}" data-act="ptab" data-t="${k}">${l}</button>`).join("")}</div>
    <div class="tabbody">${body}</div>
  </div></section>`;
}

function render() {
  applyTheme();
  let view = (location.hash || "#home").slice(1) || "home";
  if (MODE === "site") { if (S.noTrainer) view = "missing"; else if (!S.siteReady) view = "wait"; else if (view !== "me") view = "home"; }
  else if (!S.admin) view = DEMO ? "wait" : "login";
  const app = document.getElementById("app");
  const keep = {}; app.querySelectorAll("form[id] input[id]").forEach(i => { keep[i.id] = i.type === "checkbox" ? i.checked : i.value; });
  const keepFocus = document.activeElement?.closest?.("#app form[id]") ? document.activeElement.id : null;
  const q = document.getElementById("csearch")?.value || "";
  const focusSearch = document.activeElement?.id === "csearch";
  const ae = document.activeElement, fk = ae && ae.dataset && ae.dataset.b ? [ae.closest("[data-draft]")?.dataset.draft, ae.dataset.b, ae.selectionStart, ae.selectionEnd] : null;
  let html;
  if (view === "wait") html = "";
  else if (view === "missing") html = missingView();
  else if (view === "login") html = loginView();
  else if (view === "me") html = portalView();
  else if (view === "clients") html = clientsView();
  else if (view === "bookings") html = bookingsView();
  else if (view === "templates") html = programsView();
  else if (view.startsWith("client-")) html = clientView(view.slice(7));
  else html = homeView();
  app.innerHTML = statusNote() + html;
  document.getElementById("nav").innerHTML = navHtml(view);
  for (const [k, v] of Object.entries(keep)) { const el = document.getElementById(k); if (el && el.closest("form[id]")) { if (el.type === "checkbox") el.checked = v; else el.value = v; } }
  if (keepFocus) document.getElementById(keepFocus)?.focus();
  const s = document.getElementById("csearch");
  if (s) { s.value = q; filterClients(q); if (focusSearch) s.focus(); }
  if (fk && fk[0]) { const el = document.querySelector(`[data-draft="${CSS.escape(fk[0])}"] [data-b="${CSS.escape(fk[1])}"]`); if (el) { el.focus(); try { if (fk[2] != null) el.setSelectionRange(fk[2], fk[3]); } catch {} } }
}
function filterClients(q) {
  q = q.trim().toLowerCase();
  document.querySelectorAll("#cgrid .ccard").forEach(el => { el.hidden = q && !el.dataset.q.includes(q); });
}

/* ---------- actions ---------- */
const SWATCHES = [["#D6303A", "#F3E6CF", "Red and cream"], ["#2F6BFF", "#E8EEF9", "Blue"], ["#12A150", "#E3F4EA", "Green"], ["#F28C28", "#FFF1E0", "Orange"], ["#7C4DFF", "#EEE8FF", "Purple"], ["#E0B03A", "#1E1E22", "Gold"], ["#0EA5A4", "#E0F6F5", "Teal"], ["#EC4899", "#FDE8F3", "Pink"]];
function designPage() {
  const s = site(), lay = layout(s), st = STYLES.some(x => x[0] === s.style) ? s.style : "bold";
  const f = openModal({
    title: "Design page", submit: "Save design",
    body: `<p class="meta" style="color:var(--muted);margin:-4px 0 14px">Changes show on the page behind this box as you pick them.</p>
      <h3 class="dh">Ready-made themes</h3>
      <div class="themes">${THEMES.map(t => `<button type="button" class="theme" data-act="pick-theme" data-id="${t.id}" data-style="${t.style}" style="--a:${t.accent};--c:${t.second};--tb:${t.look === "light" ? "#F6F4F0" : "#111113"};--ti:${t.look === "light" ? "#141414" : "#F5F5F4"}"><span class="tprev"><i></i><b>Aa</b><em></em></span><span>${t.name}</span></button>`).join("")}</div>
      <h3 class="dh">Style</h3>
      <div class="seg">${STYLES.map(([v, l]) => `<label><input type="radio" name="style" value="${v}" ${st === v ? "checked" : ""}><span>${l}</span></label>`).join("")}</div>
      <h3 class="dh">Colors</h3><div class="swatches">${SWATCHES.map(([a, c, n]) => `<button type="button" class="sw" data-act="pick-sw" data-a="${a}" data-c="${c}" title="${n}" aria-label="${n}" style="--a:${a};--c:${c}"></button>`).join("")}</div>
      <div class="two">${field("accent", "Main color", hexOk(s.accent) ? s.accent : DEFAULT_SITE.accent, "color")}${field("second", "Second color", hexOk(s.second) ? s.second : DEFAULT_SITE.second, "color")}</div>
      <h3 class="dh">Light or dark</h3>
      <div class="seg">${[["dark", "Dark"], ["light", "Light"], ["auto", "Follow the visitor's phone"]].map(([v, l]) => `<label><input type="radio" name="look" value="${v}" ${(s.look || "dark") === v ? "checked" : ""}><span>${l}</span></label>`).join("")}</div>
      <p class="meta" style="font-size:13px;color:var(--muted)">Visitors can still switch with the ☀ / ☾ button at the top.</p>
      <h3 class="dh">Sections and order</h3>
      <ol class="seclist" id="seclist">${lay.map(x => `<li data-k="${x.k}"><label><input type="checkbox" ${x.on ? "checked" : ""}> ${esc(SECTIONS.find(([k]) => k === x.k)[1])}</label>
        <span><button type="button" class="ib" data-act="sec-move" data-dir="-1" aria-label="Move up">↑</button><button type="button" class="ib" data-act="sec-move" data-dir="1" aria-label="Move down">↓</button></span></li>`).join("")}</ol>`,
    onSubmit: async (fd, form) => {
      const d = { ...site(), style: String(fd.get("style") || "bold"), accent: String(fd.get("accent")), second: String(fd.get("second")), look: String(fd.get("look") || "dark") };
      d.layout = [...form.querySelectorAll("#seclist li")].map(li => ({ k: li.dataset.k, on: li.querySelector("input").checked }));
      if (!d.layout.some(x => x.on)) throw new Error("Keep at least one section showing.");
      await S.db.doc("site/home").set(d); S.site = d; store.del(LOOK_KEY()); render(); toast("Design saved");
    }
  });
  const form = document.getElementById("mform");
  const preview = () => { const fd = new FormData(form); applyTheme({ style: fd.get("style"), accent: fd.get("accent"), second: fd.get("second"), look: fd.get("look") }); };
  form.addEventListener("input", preview); form.addEventListener("change", preview);
  form.querySelector("#mcancel").addEventListener("click", () => applyTheme());
}
function editSite() {
  const s = site();
  openModal({
    title: "Edit profile",
    body: field("name", "Name", s.name) + field("title", "Title line", s.title) + field("bio", "About", s.bio, "textarea")
      + `<div class="two">${field("years", "Years coaching", s.years, "text", 'placeholder="e.g. 6+"')}${field("clientsCount", "Clients trained", s.clientsCount, "text", 'placeholder="e.g. 150+"')}</div>`
      + field("specialties", "Specialties (comma separated)", s.specialties)
      + field("gym", "Gym or studio (optional)", s.gym, "text", 'placeholder="e.g. the gym you train at"')
      + `<div class="two">${field("phone", "Phone / WhatsApp", s.phone, "tel", 'placeholder="e.g. +966 5x xxx xxxx"')}${field("cc", "Country code", s.cc, "text", 'inputmode="numeric" maxlength="4" placeholder="966"')}</div>`
      + `<p class="meta" style="font-size:13px;color:var(--muted);margin-top:-6px">The country code is added to any phone typed without one, so WhatsApp buttons always work. Saudi Arabia 966, Egypt 20, UAE 971.</p>`,
    onSubmit: async fd => {
      const d = { ...site() };
      for (const k of ["name", "title", "gym", "bio", "years", "clientsCount", "specialties", "phone", "cc", "instagram"]) d[k] = String(fd.get(k) || "").trim();
      d.cc = d.cc.replace(/\D/g, "") || "966";
      if (!d.name) throw new Error("Add a name.");
      await S.db.doc("site/home").set(d); toast("Profile saved");
    }
  });
}
function pickFile() {
  return new Promise(res => {
    const p = document.getElementById("filepick"); p.value = "";
    p.onchange = () => res(p.files[0] || null); p.click();
  });
}
async function changeSitePhoto() {
  const f = await pickFile(); if (!f) return;
  toast("Uploading photo…");
  try { const id = await uploadImage(f); await S.db.doc("site/home").set({ ...site(), photoId: id }); toast("Photo updated"); }
  catch (x) { toast(x?.message || "Upload failed. Try a smaller photo."); }
}
async function addTransPhotos() {
  const files = await pickFiles(); if (!files.length) return;
  try { const base = Date.now(); await uploadMany(files, (id, n) => S.db.doc("transformations/" + newId("t")).set({ photoId: id, name: "", age: "", duration: "", caption: "", createdAt: base + n })); }
  catch (x) { toast(x?.message || "Upload failed. Try smaller photos."); }
}
function viewTrans(id) {
  const t = S.transformations[id]; if (!t) return;
  const root = document.getElementById("modal-root");
  const meta = [t.age && "Age " + t.age, t.duration].filter(Boolean).join(" · ");
  const src = blob(t.photoId || t.afterId);
  root.innerHTML = `<div class="scrim" data-close><div class="lightbox" role="dialog" aria-label="Transformation">
    <button class="lbclose" data-close aria-label="Close">×</button>
    <div class="lbimg">${img(t.photoId || t.afterId, t.name || "Transformation")}</div>
    <div class="lbtext">${S.admin ? `<form id="tform" class="tform" novalidate>
        <div class="field"><label for="t-name">Who is it</label><input id="t-name" name="name" value="${esc(t.name || "")}" placeholder="e.g. Mohamed K."></div>
        <div class="two"><div class="field"><label for="t-age">Age</label><input id="t-age" name="age" type="number" min="10" max="100" value="${esc(t.age || "")}"></div>
        <div class="field"><label for="t-dur">How long it took</label><input id="t-dur" name="duration" value="${esc(t.duration || "")}" placeholder="e.g. 12 weeks"></div></div>
        <div class="field"><label for="t-cap">Note</label><input id="t-cap" name="caption" value="${esc(t.caption || "")}" placeholder="Optional"></div>
        <div class="row"><button class="btn primary" type="submit">Save details</button><button class="btn" type="button" data-act="t-dl" data-id="${esc(id)}">Download</button><button class="btn danger" type="button" data-act="t-del" data-id="${esc(id)}">Delete</button></div>
      </form>`
      : `<h3>${esc(t.name || "Client transformation")}</h3>${meta ? `<div class="lbmeta">${esc(meta)}</div>` : ""}${t.caption ? `<p>${esc(t.caption)}</p>` : ""}`}</div>
  </div></div>`;
  root.querySelector(".scrim").addEventListener("click", e => { if (e.target.hasAttribute("data-close")) root.innerHTML = ""; });
  const f = root.querySelector("#tform");
  if (f) f.onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(f);
    const d = { ...t }; delete d.id;
    for (const k of ["name", "age", "duration", "caption"]) d[k] = String(fd.get(k) || "").trim();
    try { await S.db.doc("transformations/" + id).set(d); toast("Details saved"); root.innerHTML = ""; } catch (x) { toast(x?.message || "Couldn't save."); }
  };
}
function editClient(id) {
  const c = id ? S.clients[id] : {};
  openModal({
    title: id ? "Edit client" : "Add client",
    body: field("name", "Full name", c.name, "text", "required")
      + `<div class="two">${field("phone", "Phone", c.phone, "tel")}${field("email", "Email", c.email, "email")}</div>`
      + `<div class="two">${field("age", "Age", c.age, "number", 'min="10" max="100"')}${field("goal", "Goal", c.goal, "text", 'placeholder="e.g. Fat loss"')}</div>`
      + field("pin", "Client login PIN (6 digits)", c.pin || (id ? "" : randPin()), "text", 'inputmode="numeric" maxlength="6" autocomplete="off"')
      + `<p class="meta" style="font-size:13px;color:var(--muted);margin-top:-6px">The client opens the website, taps Client login and enters this phone number and PIN to see their own program and progress. Leave the PIN empty to turn their login off.</p>`
      + fileField("photo", c.photoId ? "Replace photo" : "Photo") + field("notes", "Notes (injuries, medical, preferences)", c.notes, "textarea") + (id ? `<p class="meta" style="font-size:13px;color:var(--muted)">Deleting a client also deletes their packages, assessments and programs.</p>` : ""),
    submit: id ? "Save" : "Add client",
    onSubmit: async fd => {
      const name = String(fd.get("name") || "").trim();
      if (!name) throw new Error("Add the client's name.");
      const email = String(fd.get("email") || "").trim();
      if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new Error("That email doesn't look right.");
      const phone = String(fd.get("phone") || "").trim(), pin = String(fd.get("pin") || "").replace(/\s/g, "");
      if (pin && !/^\d{6}$/.test(pin)) throw new Error("The PIN must be exactly 6 digits.");
      if (pin && phone9(phone).length < 8) throw new Error("Add the client's phone number so they can log in with the PIN.");
      if (pin && Object.values(S.clients).some(o => o.id !== id && o.pin === pin && phone9(o.phone) === phone9(phone))) throw new Error("Another client already uses this phone and PIN. Pick a different PIN.");
      const photoId = await maybeUpload(fd, "photo", c.photoId);
      const cid = id || newId("c");
      await S.db.doc("clients/" + cid).set({ name, phone, pin, portalToken: c.portalToken || "", portalHash: c.portalHash || "", email, age: String(fd.get("age") || "").trim(),
        goal: String(fd.get("goal") || "").trim(), notes: String(fd.get("notes") || "").trim(), photoId, createdAt: c.createdAt || Date.now() });
      toast(id ? "Client saved" : "Client added");
      if (!id) location.hash = "#client-" + cid;
    },
    onDelete: id ? async () => {
      if (c.portalToken) await S.db.doc("portal/" + c.portalToken).delete().catch(() => {});
      for (const b of Object.values(S.bookings).filter(x => x.clientId === id)) await S.db.doc("bookings/" + b.id).delete();
      for (const w of Object.values(S.workouts).filter(x => x.clientId === id)) await S.db.doc("workouts/" + w.id).delete();
      for (const a of assessList(id)) await S.db.doc("assessments/" + a.id).delete();
      await S.db.doc("clients/" + id).delete(); toast("Client deleted"); location.hash = "#clients";
    } : null
  });
}

function confirmThen(btn, fn) {
  if (btn.dataset.armed) { fn().catch(x => toast(x?.message || "Couldn't delete.")); return; }
  btn.dataset.armed = "1"; const t = btn.textContent; btn.textContent = "Tap again to confirm";
  setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = t; } }, 4000);
}
async function saveAssessment(btn) {
  const key = btn.dataset.key, d = ui.drafts[key]; if (!d) return;
  btn.disabled = true; btn.textContent = "Saving…";
  try {
    const cid = btn.dataset.client, st = btn.dataset.st;
    if (!d.data.date) throw new Error("Pick the assessment date first.");
    await S.db.doc("assessments/" + cid + "_" + st).set({ ...d.data, clientId: cid, stage: st, createdAt: d.data.createdAt || Date.now(), updatedAt: Date.now() });
    if (ui.newAs[cid] === st) delete ui.newAs[cid];
    ui.ast[cid] = st; d.dirty = false; toast("Assessment " + assessNo(cid, st) + " saved"); render();
  } catch (x) { toast(x?.message || "Couldn't save. Try again."); btn.disabled = false; btn.textContent = "Save"; }
}
function editStructure(a, b) {
  const d = ui.drafts[b.dataset.key]; if (!d) return;
  const days = d.data.days = d.data.days || []; const i = +b.dataset.i, j = +b.dataset.j;
  let focus = null;
  if (a === "add-day") { days.push({ name: "Day " + (days.length + 1), ex: [EX_NEW()] }); focus = `.pday[data-day="${days.length - 1}"] .dname`; }
  if (a === "rm-day") days.splice(i, 1);
  if (a === "dup-day") { days.splice(i + 1, 0, { ...clone(days[i]), name: (days[i].name || "Day") + " (copy)" }); }
  if (a === "mv-day") { const k = i + Number(b.dataset.dir); if (k >= 0 && k < days.length) [days[i], days[k]] = [days[k], days[i]]; }
  if (a === "add-ex") { (days[i].ex = days[i].ex || []).push(EX_NEW()); delete ui.closed["d:" + b.dataset.key + ":" + i]; focus = `.pday[data-day="${i}"] .exrow:last-child .exn`; }
  if (a === "rm-ex") days[i].ex.splice(j, 1);
  if (a === "dup-ex") days[i].ex.splice(j + 1, 0, clone(days[i].ex[j]));
  if (a === "mv-ex") { const k = j + Number(b.dataset.dir), ex = days[i].ex; if (k >= 0 && k < ex.length) [ex[j], ex[k]] = [ex[k], ex[j]]; }
  d.dirty = true; render();
  if (focus) document.querySelector(`[data-draft="${CSS.escape(b.dataset.key)}"] ${focus}`)?.focus();
}
async function saveProgram(btn) {
  const key = btn.dataset.key, d = ui.drafts[key]; if (!d) return;
  const isTpl = key.startsWith("tp:"), id = key.slice(3);
  const data = { ...d.data, name: String(d.data.name || "").trim() || (isTpl ? "Template" : "Program"),
    days: (d.data.days || []).map(day => ({ ...day, ex: (day.ex || []).filter(e => String(e.n || "").trim()) })) };
  btn.disabled = true;
  try {
    const ref = S.db.doc((isTpl ? "templates/" : "workouts/") + id);
    await ref.update({ name: data.name, goal: data.goal || "", days: data.days, updatedAt: Date.now() });
    delete ui.drafts[key];
    if (isTpl) ui.editTpl = null; else for (const c in ui.editProg) if (ui.editProg[c] === id) delete ui.editProg[c];
    toast("Saved"); render();
  } catch (x) { toast(x?.message || "Couldn't save."); btn.disabled = false; }
}
async function newProgram(b) {
  const cid = b.dataset.client; let base = { name: "Custom program", goal: "", days: [{ name: "Day 1", ex: [{ n: "", s: "3", r: "10", rest: "60s", note: "" }] }] }, source = "";
  if (b.dataset.tpl === "pick") { const tid = document.getElementById("tplpick").value; const t = allTemplates()[tid]; if (t) { base = clone({ name: t.name, goal: t.goal, days: t.days }); source = t.name; } }
  const pid = newId("w");
  try {
    await S.db.doc("workouts/" + pid).set({ ...base, clientId: cid, source, createdAt: Date.now() });
    ui.editProg[cid] = pid; render(); toast(source ? "Template applied. Adjust it below." : "Program created");
  } catch (x) { toast(x?.message || "Couldn't create program."); }
}
function onBind(e) {
  const el = e.target; if (!el.dataset || !el.dataset.b) return;
  const box = el.closest("[data-draft]"); if (!box) return;
  const d = ui.drafts[box.dataset.draft]; if (!d) return;
  setPath(d.data, el.dataset.b, el.value); d.dirty = true;
  box.querySelectorAll(".unsaved").forEach(u => u.hidden = false);
  const pm = /^posture\.(\w+)\.v$/.exec(el.dataset.b);
  if (pm) { const v = num(el.value) || 0, sv = vToSev(v); setPath(d.data, "posture." + pm[1] + ".sev", sv); const row = el.closest(".psl"); if (row) { row.className = "psl s" + sv; const j = row.querySelector(".jd"); j.className = "jd p" + sv; j.textContent = SEV[sv]; } }
  if (el.type === "range" && !pm) refreshSliders(box, d);
  if (el.dataset.b.startsWith("posture.")) {
    const p = d.data.posture || {};
    const m = box.querySelector("#bodymap"); if (m) m.innerHTML = bodyMap(p);
    const sc = box.querySelector("#pscore"); if (sc) sc.textContent = postureScore(p);
    const pt = box.querySelector("#patterns"); if (pt) pt.innerHTML = patternsHtml(p);
    // keep the folded headers' summaries in step with the selections
    const ic = issueCount(p), ps = box.querySelector('[data-fold$=":posture"] > .fold-hw .fsum');
    if (ps) ps.textContent = `Score ${postureScore(p)} · ${ic ? ic + " issue" + (ic > 1 ? "s" : "") : "no issues"}`;
    box.querySelectorAll('[data-fold^="pg:"]').forEach(el => { const g = el.dataset.fold.slice(3), fl = POSTURE.filter(it => it.g === g && sevOf(p, it.k) > 0).length; const f = el.querySelector(":scope > .fold-hw .fsum"); if (f) f.textContent = fl ? fl + " flagged" : ""; });
  }
}
function refreshSliders(box, d) {
  for (const m of WMETRICS) {
    const el = box.querySelector(`.sl[data-m="${m[0]}"]`); if (!el) continue;
    const v = metricVal(d.data, m), j = m[6] ? m[6](v, d.data) : null;
    el.classList.toggle("unset", v == null);
    el.querySelector(".slv").textContent = v == null ? (m[7] ? "—" : "Not set") : m[7] ? fmt1(v) : fmtStep(v, m[5]) + (m[2] ? " " + m[2] : "");
    const jd = el.querySelector(".jd"); if (jd) { const t = document.createElement("div"); t.innerHTML = judgeHtml(j); jd.replaceWith(t.firstChild); }
  }
  const ws = box.querySelector('[data-fold$=":weight"] > .fold-hw .fsum'); if (ws && ui.wsum) ws.textContent = ui.wsum(d.data);
}
document.addEventListener("input", onBind);
document.addEventListener("change", async e => {
  const el = e.target; if (!el.matches || !el.matches("input[type=file][data-up]")) return;
  const box = el.closest("[data-draft]"); const d = box && ui.drafts[box.dataset.draft]; const f = el.files[0];
  if (!d || !f) return;
  if (!S.assets) { toast("Uploads are only available to editors of this page."); return; }
  toast("Uploading…");
  try {
    let id, type = f.type;
    if (f.type === "application/pdf") id = (await S.assets.upload(f, { type: "application/pdf" })).id;
    else { id = await uploadImage(f); type = "image/jpeg"; }
    setPath(d.data, el.dataset.up, id);
    if (el.dataset.up === "ib.file") setPath(d.data, "ib.fileType", type);
    d.dirty = true; render(); toast("Uploaded. Remember to save.");
  } catch (x) { toast(x?.message || "Upload failed. Try a smaller file."); }
});
let tip;
document.addEventListener("pointerover", e => {
  const t = e.target.closest && e.target.closest("[data-tip]");
  if (!t) { if (tip) tip.hidden = true; return; }
  if (!tip) { tip = document.createElement("div"); tip.id = "tip"; document.body.appendChild(tip); }
  tip.textContent = t.dataset.tip; tip.hidden = false;
  const r = t.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.left + r.width / 2 - tip.offsetWidth / 2)) + "px";
  tip.style.top = Math.max(8, r.top - tip.offsetHeight - 8) + "px";
});
document.addEventListener("scroll", () => { if (tip) tip.hidden = true; }, true);

document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act, id = b.dataset.id;
  if (a === "view-trans") { viewTrans(id); return; }
  if (a === "goto") { document.getElementById(b.dataset.sec)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); return; }
  if (a === "ptab") { ui.ptab = b.dataset.t; render(); return; }
  if (a === "pst") { ui.pst = b.dataset.t; render(); return; }
  if (a === "portal-out") { closePortal(); location.hash = "#me"; return; }
  if (a === "sign-out") { firebase.auth().signOut(); return; }
  if (a === "reset-pass") { resetPass(); return; }
  if (a === "fold") { setFold(b.closest("[data-fold]"), !!ui.closed[b.dataset.k]); return; }
  if (a === "fold-all" || a === "fold-days") { const box = b.closest(a === "fold-all" ? ".aform" : ".peditor"); box.querySelectorAll(a === "fold-all" ? ".fold:not(.subfold)" : ".pday").forEach(el => setFold(el, b.dataset.open === "1")); return; }
  if (a === "pick-sw") { const f = b.closest("form"); f.querySelector("[name=accent]").value = b.dataset.a; f.querySelector("[name=second]").value = b.dataset.c; f.dispatchEvent(new Event("change")); return; }
  if (a === "pick-theme") { const f = b.closest("form"), t = THEMES.find(x => x.id === b.dataset.id); if (!t) return; f.querySelector("[name=accent]").value = t.accent; f.querySelector("[name=second]").value = t.second; f.querySelector(`[name=style][value="${t.style}"]`).checked = true; f.querySelector(`[name=look][value="${t.look}"]`).checked = true; f.dispatchEvent(new Event("change")); return; }
  if (a === "sec-move") { const li = b.closest("li"), dir = +b.dataset.dir; if (dir < 0 && li.previousElementSibling) li.parentNode.insertBefore(li, li.previousElementSibling); else if (dir > 0 && li.nextElementSibling) li.parentNode.insertBefore(li.nextElementSibling, li); b.focus(); return; }
  if (a === "look") { const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"); store.set(LOOK_KEY(), cur === "light" ? "dark" : "light"); render(); return; }
  if (a === "verify-resend") { S.user?.sendEmailVerification().then(() => toast("Email sent. Check your inbox and spam."), x => toast(x?.code === "auth/too-many-requests" ? "Wait a minute, then try again." : "Couldn't send the email.")); return; }
  if (a === "verify-done") { checkVerified(b); return; }
  if (a === "show-signup") { e.preventDefault(); ui.signup = !ui.signup; render(); return; }
  if (a === "copy") { const v = b.dataset.v; try { navigator.clipboard.writeText(v).then(() => toast("Copied"), () => toast(v)); } catch { toast(v); } return; }
  if (!S.db || !S.admin) { if (!S.db) toast("The database isn't connected yet."); return; }
  if (a === "edit-site") editSite();
  else if (a === "design") designPage();
  else if (a === "site-photo") changeSitePhoto();
  else if (a === "manage-photos") photosPanel();
  else if (a === "close-panel") document.getElementById("modal-root").innerHTML = "";
  else if (a === "ph-up") pickFiles().then(files => files.length && uploadMany(files, async id => { await savePhotos(reelList().concat(id)); }).then(photosPanel)).catch(x => toast(x?.message || "Upload failed."));
  else if (a === "ph-del") confirmThen(b, async () => { const l = reelList().slice(); l.splice(+b.dataset.i, 1); await savePhotos(l); toast("Photo deleted"); photosPanel(); });
  else if (a === "ph-move") { const l = reelList().slice(), i = +b.dataset.i, k = i + Number(b.dataset.dir); [l[i], l[k]] = [l[k], l[i]]; savePhotos(l).then(photosPanel); }
  else if (a === "ph-dl") downloadSrc(photoSrc(reelList()[+b.dataset.i]), `photo-${+b.dataset.i + 1}.jpg`);
  else if (a === "add-trans") addTransPhotos();
  else if (a === "t-dl") downloadSrc(blob(S.transformations[id]?.photoId || S.transformations[id]?.afterId), `transformation-${(S.transformations[id]?.name || id).replace(/[^\w-]+/g, "-")}.jpg`);
  else if (a === "t-del") confirmThen(b, async () => { await S.db.doc("transformations/" + id).delete(); document.getElementById("modal-root").innerHTML = ""; toast("Photo deleted"); });
  else if (a === "add-client") editClient();
  else if (a === "edit-client") editClient(id);
  else if (a === "add-booking") editBooking(null, b.dataset.client || (Object.values(S.clients)[0] || {}).id);
  else if (a === "edit-booking") editBooking(id);
  else if (a === "log-session") writeLog(id, log => (log.push({ d: today(), t: Date.now() }), log), st => st.finished ? `Session ${st.done}/${st.total} logged. Package complete!` : `Session ${st.done}/${st.total} logged`);
  else if (a === "tab") { ui.tab[b.dataset.client] = b.dataset.t; render(); }
  else if (a === "discard") { delete ui.drafts[b.dataset.key]; render(); }
  else if (a === "save-assess") saveAssessment(b);
  else if (a === "rm-day") confirmThen(b, async () => editStructure(a, b));
  else if (["add-day", "add-ex", "rm-ex", "mv-ex", "dup-ex", "dup-day", "mv-day"].includes(a)) editStructure(a, b);
  else if (a === "nudge") { const r = b.parentNode.querySelector("input[type=range]"); if (!r) return; const st = Number(r.step) || 1; const cur = b.closest(".sl").classList.contains("unset") ? (Number(r.min) + Number(r.max)) / 2 : Number(r.value); r.value = String(Math.round((cur + st * Number(b.dataset.dir)) / st) * st); r.dispatchEvent(new Event("input", { bubbles: true })); }
  else if (a === "pside") { const box = b.closest("[data-draft]"), d = box && ui.drafts[box.dataset.draft]; if (!d) return; setPath(d.data, "posture." + b.dataset.k + ".side", b.dataset.s); d.dirty = true; b.parentNode.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b)); box.querySelectorAll(".unsaved").forEach(u => u.hidden = false); const m = box.querySelector("#bodymap"); if (m) m.innerHTML = bodyMap(d.data.posture || {}); }
  else if (a === "aorder") { const o = aOrder(), i = o.indexOf(b.dataset.k), k = i + Number(b.dataset.dir); if (i < 0 || k < 0 || k >= o.length) return; [o[i], o[k]] = [o[k], o[i]]; S.site = { ...S.site, aorder: o }; render(); S.db.doc("site/home").set({ ...site(), aorder: o }).catch(x => toast(x?.message || "Couldn't save the order.")); }
  else if (a === "add-assess") { const cid = b.dataset.client, st = "a" + Date.now().toString(36); ui.newAs[cid] = st; ui.ast[cid] = st; ui.tab[cid] = "assess"; render(); }
  else if (a === "pick-assess") { ui.ast[b.dataset.client] = b.dataset.st; render(); }
  else if (a === "cancel-assess") { delete ui.drafts[b.dataset.key]; delete ui.newAs[b.dataset.client]; delete ui.ast[b.dataset.client]; render(); }
  else if (a === "del-assess") confirmThen(b, async () => { const cid = b.dataset.client, st = b.dataset.st; await S.db.doc("assessments/" + cid + "_" + st).delete(); delete ui.drafts["as:" + cid + "_" + st]; delete ui.ast[cid]; toast("Assessment deleted"); });
  else if (a === "close-editor") { const k = b.dataset.key; delete ui.drafts[k]; if (k.startsWith("tp:")) ui.editTpl = null; else for (const c in ui.editProg) if ("wp:" + ui.editProg[c] === k) delete ui.editProg[c]; render(); }
  else if (a === "save-prog") saveProgram(b);
  else if (a === "new-prog") newProgram(b);
  else if (a === "edit-prog") { ui.editProg[b.dataset.client] = id; render(); }
  else if (a === "del-prog") confirmThen(b, async () => { await S.db.doc("workouts/" + id).delete(); toast("Program deleted"); });
  else if (a === "prog-to-tpl") { const p = S.workouts[id]; if (p) S.db.doc("templates/" + newId("tp")).set({ name: p.name + " (template)", goal: p.goal || "", days: p.days || [], createdAt: Date.now() }).then(() => toast("Saved to Templates"), x => toast(x?.message || "Couldn't save")); }
  else if (a === "new-tpl") { const tid = newId("tp"); S.db.doc("templates/" + tid).set({ name: "New template", goal: "", days: [{ name: "Day 1", ex: [{ n: "", s: "3", r: "10", rest: "60s", note: "" }] }], createdAt: Date.now() }).then(() => { ui.editTpl = tid; render(); }); }
  else if (a === "dup-tpl") { const t = BUILTIN[id]; const tid = newId("tp"); S.db.doc("templates/" + tid).set({ ...clone(t), name: t.name + " (copy)", createdAt: Date.now() }).then(() => { ui.editTpl = tid; render(); toast("Copied. Edit it below."); }); }
  else if (a === "edit-tpl") { ui.editTpl = id; render(); }
  else if (a === "del-tpl") confirmThen(b, async () => { await S.db.doc("templates/" + id).delete(); toast("Template deleted"); });
  else if (a === "rm-session") writeLog(id, log => log.filter(l => String(l.t) !== b.dataset.t), st => `Session removed. Now ${st.done}/${st.total}`);
});
document.addEventListener("input", e => {
  if (e.target.matches("[data-ba]")) e.target.closest(".ba").style.setProperty("--p", e.target.value + "%");
  if (e.target.id === "csearch") filterClients(e.target.value);
});
document.addEventListener("submit", e => {
  if (e.target.id === "loginform") { e.preventDefault(); doLogin(e.target); }
  else if (e.target.id === "portalform") { e.preventDefault(); doPortalLogin(e.target); }
});
/* ---------- collapsible blocks ---------- */
function setFold(el, open) {
  if (!el) return; const k = el.dataset.fold;
  if (open) delete ui.closed[k]; else ui.closed[k] = 1;
  el.classList.toggle("open", open);
  const body = el.querySelector(":scope > .fold-b"); if (body) body.hidden = !open;
  el.querySelectorAll(':scope > .fold-hw > .fold-h, :scope > .pdhead > .chevb').forEach(h => h.setAttribute("aria-expanded", open));
}
/* ---------- drag to reorder exercises (also between days) and days, with mouse or finger ---------- */
document.addEventListener("pointerdown", e => {
  const h = e.target.closest && e.target.closest("[data-drag]"); if (!h || e.button > 0) return;
  const kind = h.dataset.drag, item = h.closest(kind === "ex" ? ".exrow" : ".pday"), box = item && item.closest("[data-draft]");
  if (!item || !box) return;
  e.preventDefault();
  item.classList.add("dragging"); box.classList.add("is-dragging");
  let lastY = e.clientY, raf = 0;
  const edge = () => { if (lastY < 70) scrollBy(0, -14); else if (lastY > innerHeight - 70) scrollBy(0, 14); raf = requestAnimationFrame(edge); };
  raf = requestAnimationFrame(edge);
  const move = ev => {
    lastY = ev.clientY;
    const under = document.elementFromPoint(ev.clientX, ev.clientY); if (!under || !box.contains(under)) return;
    if (kind === "ex") {
      const row = under.closest(".exrow");
      if (row && row !== item) { const r = row.getBoundingClientRect(); row.parentNode.insertBefore(item, ev.clientY < r.top + r.height / 2 ? row : row.nextSibling); return; }
      const day = under.closest(".pday"); const list = day && day.querySelector(".exlist");
      if (list && !list.contains(item) && !list.querySelector(".exrow")) { list.querySelector(".exempty")?.remove(); list.appendChild(item); }
    } else {
      const day = under.closest(".pday");
      if (day && day !== item) { const r = day.getBoundingClientRect(); day.parentNode.insertBefore(item, ev.clientY < r.top + r.height / 2 ? day : day.nextSibling); }
    }
  };
  const up = () => {
    document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", up);
    cancelAnimationFrame(raf); item.classList.remove("dragging"); box.classList.remove("is-dragging");
    const d = ui.drafts[box.dataset.draft]; if (!d) return;
    const old = clone(d.data.days || []), dayEls = [...box.querySelectorAll(".pday")];
    const next = kind === "ex"
      ? dayEls.map(pd => ({ ...old[+pd.dataset.day], ex: [...pd.querySelectorAll(".exrow")].map(r => old[+r.dataset.i].ex[+r.dataset.j]) }))
      : dayEls.map(pd => old[+pd.dataset.day]);
    if (JSON.stringify(next) !== JSON.stringify(old)) { d.data.days = next; d.dirty = true; }
    render();
  };
  document.addEventListener("pointermove", move); document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
});

/* ---------- moving strips: auto-scroll, plus swipe (touch) and drag (mouse) left or right ---------- */
const still = matchMedia("(prefers-reduced-motion: reduce)");
let reelLast = 0;
function reelTick(t) {
  const dt = Math.min(64, t - (reelLast || t)); reelLast = t;
  document.querySelectorAll(".reel").forEach(r => {
    const half = r.firstElementChild ? r.firstElementChild.scrollWidth / 2 : 0;
    if (!half || half <= r.clientWidth / 2) return;
    if (r._pos == null) { r._pos = r.scrollLeft; r._seen = r.scrollLeft; }
    if (Math.abs(r.scrollLeft - r._seen) > 1) r._pos = r.scrollLeft;          // the visitor moved it
    const paused = r._hold || (r._hover && !r._drag) || still.matches || Date.now() < (r._wait || 0);
    if (!paused) r._pos += dt * 0.045;
    if (r._pos >= half) r._pos -= half; else if (r._pos < 1 && !r._drag) r._pos += half;
    if (Math.abs(r.scrollLeft - r._pos) >= 0.5) r.scrollLeft = r._pos;
    r._seen = r.scrollLeft;
  });
  requestAnimationFrame(reelTick);
}
requestAnimationFrame(reelTick);
const reelOf = e => e.target.closest && e.target.closest(".reel");
document.addEventListener("pointerover", e => { const r = reelOf(e); if (r && e.pointerType === "mouse") r._hover = true; });
document.addEventListener("pointerout", e => { const r = reelOf(e); if (r && e.pointerType === "mouse" && !r.contains(e.relatedTarget)) r._hover = false; });
document.addEventListener("touchstart", e => { const r = reelOf(e); if (r) r._hold = true; }, { passive: true });
document.addEventListener("touchend", e => { document.querySelectorAll(".reel").forEach(r => { if (r._hold) { r._hold = false; r._wait = Date.now() + 2500; } }); }, { passive: true });
document.addEventListener("pointerdown", e => {
  const r = reelOf(e); if (!r || e.pointerType !== "mouse" || e.button !== 0) return;
  r._drag = { x: e.clientX, left: r.scrollLeft, moved: false }; r.classList.add("dragging"); e.preventDefault();
  const move = ev => { const d = ev.clientX - r._drag.x; if (Math.abs(d) > 5) r._drag.moved = true; const half = r.firstElementChild.scrollWidth / 2; let L = r._drag.left - d; if (L < 1) { L += half; r._drag.left += half; } else if (L >= half) { L -= half; r._drag.left -= half; } r.scrollLeft = L; r._pos = L; r._seen = r.scrollLeft; };
  const up = () => { document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); r.classList.remove("dragging"); const moved = r._drag.moved; r._drag = null; r._wait = Date.now() + 1500; if (moved) r._eatClick = true; setTimeout(() => { r._eatClick = false; }, 50); };
  document.addEventListener("pointermove", move); document.addEventListener("pointerup", up);
});
document.addEventListener("click", e => { const r = reelOf(e); if (r && r._eatClick) { e.stopPropagation(); e.preventDefault(); r._eatClick = false; } }, true);
document.addEventListener("keydown", e => { const r = reelOf(e); if (r && (e.key === "ArrowRight" || e.key === "ArrowLeft")) { r._pos = r.scrollLeft + (e.key === "ArrowRight" ? 300 : -300); r._wait = Date.now() + 3000; } });
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });

/* ---------- demo (/demo) ---------- */
// The trainer whose public page dresses the demo: ?t=<slug>, else Ahmed.
const demoSlug = () => { const q = String(new URLSearchParams(location.search).get("t") || "").toLowerCase(); return SLUG_RE.test(q) ? q : "ahmed"; };
async function startDemo() {
  const slug = demoSlug(), root = "trainers/" + slug + "/";
  const none = { exists: false, data: () => ({}), docs: [] };
  // Reads: only the trainer's public page and photos come from the database. Writes: always refused.
  const ref = p => ({
    get: () => S.fs && /^(site|images)\//.test(p) ? S.fs.doc(root + p).get() : Promise.resolve(none),
    set: demoBlock, update: demoBlock, delete: demoBlock, onSnapshot: () => () => {}
  });
  S.slug = slug;
  S.db = { doc: ref, collection: () => ({ get: () => Promise.resolve(none), onSnapshot: () => () => {}, doc: ref }) };
  S.assets = { upload: demoBlock };
  // Sample clients show right away; the trainer's name, colors and photos follow when the database answers.
  const data = window.PT_DEMO_DATA ? window.PT_DEMO_DATA() : {};
  for (const k of ["clients", "bookings", "assessments", "workouts", "templates"]) S[k] = data[k] || {};
  S.trainer = { name: "Ahmed Maraay" };
  S.site = { name: "Ahmed Maraay", accent: "#D6303A", second: "#F3E6CF", look: "dark", style: "bold" };
  S.siteReady = true; S.authReady = true; S.loaded = true; S.admin = true;
  if (S.fs) (async () => {
    const t = await S.fs.doc("trainers/" + slug).get().catch(() => null);
    if (t && t.exists) S.trainer = t.data();
    const home = await S.fs.doc(root + "site/home").get().catch(() => null);
    if (home && home.exists) S.site = home.data();
    const tr = await S.fs.collection(root + "transformations").get().catch(() => null);
    if (tr) S.transformations = Object.fromEntries(tr.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
    render();
  })();
  if (!location.hash) location.replace("#clients");
  render();
}
// Links that would message a (sample) client on WhatsApp do nothing in the demo.
if (DEMO) document.addEventListener("click", e => { const a = e.target.closest?.(".loginbox a.wa"); if (a) { e.preventDefault(); e.stopPropagation(); toast(DEMO_MSG); } }, true);

/* ---------- data ---------- */
// All reads and writes go through S.db, which points inside trainers/{slug}/ so trainers never see each other's data.
function useTrainer(slug, data) {
  const root = "trainers/" + slug + "/";
  S.slug = slug; S.trainer = data || {};
  S.db = { doc: p => S.fs.doc(root + p), collection: c => S.fs.collection(root + c) };
}
async function isPlatformOwner() {
  try { await S.fs.collection("staff").limit(1).get(); return true; } catch { return false; }
}
async function enterDashboard(u) {
  if (S.admin) return;
  S.isOwner = await isPlatformOwner();
  const email = String(u.email || "").toLowerCase();
  let slug = S.isOwner ? urlSlug() : "";
  if (!slug) {
    const st = await S.fs.doc("staff/" + email).get().catch(() => null);
    slug = st && st.exists ? st.data().trainer : "";
  }
  if (!slug) {
    if (S.isOwner) { location.replace("/admin"); return; }
    S.noTrainer = "missing"; render(); return;
  }
  if (!S.isOwner && !u.emailVerified) { S.needVerify = true; render(); return; }
  const t = await S.fs.doc("trainers/" + slug).get().catch(() => null);
  if (!t || !t.exists || (!S.isOwner && t.data().status !== "active")) { S.noTrainer = t && t.exists ? "off" : "missing"; render(); return; }
  S.needVerify = false; S.noTrainer = false;
  useTrainer(slug, t.data());
  S.admin = true; S.assets = { upload: (b, o) => storeFile(b, o?.type) };
  subscribe(); render();
}
async function checkVerified(btn) {
  btn.disabled = true;
  try { await S.user.reload(); const u = firebase.auth().currentUser; if (u.emailVerified) { await u.getIdToken(true); S.needVerify = false; await enterDashboard(u); } else toast("Not confirmed yet. Open the link in the email first."); }
  catch { toast("Couldn't check. Try again."); }
  btn.disabled = false;
}
function subscribe() {
  const timer = setTimeout(() => { S.slow = true; render(); }, 10000);
  const seen = new Set();
  const done = k => { seen.add(k); if (seen.size >= (S.admin ? 7 : 2)) { S.loaded = true; clearTimeout(timer); } };
  const onErr = k => e => {
    console.warn(k, e?.code);
    if (k === "site") S.siteReady = true;
    if (MODE === "dashboard" && e?.code === "permission-denied" && k !== "site" && k !== "t") { if (!S.denied) { S.denied = true; store.set("am_denied", "1"); firebase.auth().signOut(); } return; }
    done(k); render();
  };
  S.db.doc("site/home").onSnapshot(snap => { S.site = snap.exists ? snap.data() : {}; S.siteReady = true; if (!snap.metadata.fromCache) done("site"); render(); }, onErr("site"));
  S.db.collection("transformations").onSnapshot(snap => {
    S.transformations = Object.fromEntries(snap.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
    if (!snap.metadata.fromCache) done("t"); render();
  }, onErr("t"));
  if (S.admin) S.db.collection("clients").onSnapshot(snap => {
    S.clients = Object.fromEntries(snap.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
    if (!snap.metadata.fromCache) done("c"); render(); schedulePortalSync();
  }, onErr("c"));
  if (S.admin) S.db.collection("bookings").onSnapshot(snap => {
    S.bookings = Object.fromEntries(snap.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
    if (!snap.metadata.fromCache) done("b"); render(); schedulePortalSync();
  }, onErr("b"));
  if (S.admin) for (const [coll, k] of [["assessments", "assessments"], ["workouts", "workouts"], ["templates", "templates"]])
    S.db.collection(coll).onSnapshot(snap => {
      S[k] = Object.fromEntries(snap.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
      if (!snap.metadata.fromCache) done(k); render(); schedulePortalSync();
    }, onErr(k));
}

document.getElementById("yr").textContent = new Date().getFullYear();
document.getElementById("exlist").innerHTML = EXERCISES.map(n => `<option value="${esc(n)}">`).join("");
render();
(async () => {
  const cfg = window.FIREBASE_CONFIG;
  if (DEMO) {
    // The demo works even if the database can't be reached; it then just uses the default look.
    try { if (window.firebase && cfg && cfg.apiKey) { firebase.initializeApp(cfg); S.fs = firebase.firestore(); } } catch {}
    startDemo(); return;
  }
  if (!window.firebase || !cfg || !cfg.apiKey || /PASTE/i.test(cfg.apiKey)) { S.noConfig = true; S.authReady = true; S.siteReady = true; render(); return; }
  firebase.initializeApp(cfg);
  S.fs = firebase.firestore();
  try { S.fs.settings({ ignoreUndefinedProperties: true }); } catch {}
  if (MODE === "site") {
    S.slug = urlSlug();
    if (!S.slug) { location.replace("/"); return; }
    const t = await S.fs.doc("trainers/" + S.slug).get().catch(() => null);
    if (!t || !t.exists || t.data().status !== "active") { S.noTrainer = t && t.exists ? "off" : "missing"; render(); return; }
    useTrainer(S.slug, t.data());
    subscribe(); render();
    const tok = store.get(PKEY());
    if (tok) await openPortal(tok, true);
    return;
  }
  if (store.get("am_denied")) { S.denied = true; store.del("am_denied"); }
  firebase.auth().onAuthStateChanged(async u => {
    if (!u) { if (S.admin) { location.reload(); return; } S.user = null; S.needVerify = false; S.noTrainer = false; S.authReady = true; render(); return; }
    S.user = u; S.authReady = true;
    await enterDashboard(u);
  });
})();
// shared with js/inbody-ui.js (InBody reader + 3D body)
window.PT = { S, ui, render, toast, esc, num, IMG, IMG_WAIT, loadImg, POSTURE };
})();
