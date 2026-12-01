/* PT+ platform admin: list trainers with their client counts, add a trainer, pause or resume one,
   and move the old single-trainer data (top-level collections) into a trainer's space. */
(() => {
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,30}$/;
const RESERVED = ["admin", "dashboard", "demo", "index", "trainer", "js", "img", "migrate", "styles", "api", "login", "app", "www"];
const LEGACY = ["site", "transformations", "images", "clients", "bookings", "assessments", "workouts", "templates", "portal"];
const COLORS = [["#2F6BFF", "#E8EEF9", "Blue"], ["#D6303A", "#F3E6CF", "Red and cream"], ["#12A150", "#E3F4EA", "Green"], ["#F28C28", "#FFF1E0", "Orange"], ["#7C4DFF", "#EEE8FF", "Purple"], ["#E0B03A", "#1E1E22", "Gold"], ["#0EA5A4", "#E0F6F5", "Teal"], ["#EC4899", "#FDE8F3", "Pink"]];
const A = { fs: null, user: null, ready: false, owner: false, trainers: [], staff: {}, counts: {}, legacy: null, loading: true };
const $ = s => document.querySelector(s);
const slugify = n => String(n || "").toLowerCase().trim().split(/\s+/)[0].normalize("NFKD").replace(/[^a-z0-9-]/g, "").slice(0, 30);

let toastT;
function toast(msg) {
  let t = document.querySelector(".toast");
  if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200);
}
const field = (name, label, value = "", type = "text", extra = "") =>
  `<div class="field"><label for="f-${name}">${esc(label)}</label><input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${extra}></div>`;

function modal({ title, body, submit, onSubmit }) {
  const root = $("#modal-root");
  root.innerHTML = `<div class="scrim"><form class="modal" novalidate><h2>${esc(title)}</h2>${body}<p class="err" id="merr"></p>
    <div class="mfoot"><button type="button" class="btn" data-x>Cancel</button><button class="btn primary" type="submit" id="msave">${esc(submit || "Save")}</button></div></form></div>`;
  const f = root.querySelector("form"), err = root.querySelector("#merr"), save = root.querySelector("#msave");
  root.querySelector("[data-x]").onclick = () => { root.innerHTML = ""; };
  f.onsubmit = async e => {
    e.preventDefault(); err.textContent = ""; save.disabled = true;
    try { await onSubmit(new FormData(f), f, msg => { save.textContent = msg; }); root.innerHTML = ""; }
    catch (x) { console.warn(x); err.textContent = x?.message || "Something went wrong."; save.disabled = false; save.textContent = submit || "Save"; }
  };
  f.querySelector("input")?.focus();
  return f;
}

function render() {
  $("#nav").innerHTML = A.user ? `<a href="/" target="_blank" rel="noopener">PT+ home ↗</a><a href="/demo" target="_blank" rel="noopener">Demo ↗</a><button class="btn small" data-act="out">Sign out</button>` : "";
  const app = $("#app");
  if (!A.ready) { app.innerHTML = `<section class="block"><div class="wrap"><p class="meta">Loading…</p></div></section>`; return; }
  if (!A.user) {
    app.innerHTML = `<section class="block"><div class="wrap"><form id="login" class="authcard" novalidate><div class="eyebrow">PT+ admin</div><h1>Sign in</h1>
      ${field("email", "Email", "", "email", 'autocomplete="username"')}${field("pass", "Password", "", "password", 'autocomplete="current-password"')}
      <p class="err" id="lerr"></p><button class="btn primary" type="submit">Sign in</button></form></div></section>`;
    return;
  }
  if (!A.owner) { app.innerHTML = `<section class="block"><div class="wrap"><div class="authcard"><h1>No access</h1><p class="meta">${esc(A.user.email)} isn't the PT+ admin. If you're a trainer, open <a href="/dashboard">your dashboard</a>.</p></div></div></section>`; return; }
  const ts = A.trainers, clients = ts.reduce((n, t) => n + (A.counts[t.id]?.clients || 0), 0);
  const emailOf = id => Object.entries(A.staff).filter(([, v]) => v.trainer === id).map(([e]) => e);
  app.innerHTML = `<section class="block"><div class="wrap">
    <div class="head"><div><h2>Trainers</h2><p>Every trainer runs on the same PT+ code, so new features reach all of them at once.</p></div>
      <button class="btn primary" data-act="add">Add trainer</button></div>
    <div class="kpis"><div><small>Trainers</small><b>${ts.length}</b></div><div><small>Active</small><b>${ts.filter(t => t.status === "active").length}</b></div><div><small>Clients, all trainers</small><b>${A.loading ? "…" : clients}</b></div></div>
    ${A.legacy ? `<div class="note" style="margin-bottom:18px"><b>Old data found.</b> The first website's data (${A.legacy} clients) isn't in a trainer's space yet. <button class="btn small primary" data-act="migrate">Move it to a trainer</button></div>` : ""}
    ${ts.length ? `<div class="tscroll"><table class="atable"><thead><tr><th>Trainer</th><th>Login email</th><th>Clients</th><th>Packages</th><th>Status</th><th></th></tr></thead><tbody>
    ${ts.map(t => { const c = A.counts[t.id] || {}; return `<tr>
      <td><b>${esc(t.name || t.id)}</b><div class="meta"><a href="/${esc(t.id)}" target="_blank" rel="noopener">ptplus.web.app/${esc(t.id)}</a></div>
        <div class="meta">Demo: <a href="${esc(demoPath(t.id))}" target="_blank" rel="noopener">ptplus.web.app${esc(demoPath(t.id))}</a> <button class="btn small" data-act="copy-demo" data-id="${esc(t.id)}">Copy</button></div></td>
      <td>${emailOf(t.id).map(esc).join("<br>") || `<span class="meta">none</span>`}</td>
      <td>${c.clients ?? "…"}</td><td>${c.active ?? "…"} active${c.pk != null ? ` / ${c.pk}` : ""}</td>
      <td><span class="status ${t.status === "active" ? "on" : "off"}">${t.status === "active" ? "Active" : "Paused"}</span></td>
      <td><div class="row"><a class="btn small" href="/dashboard?t=${esc(t.id)}" target="_blank" rel="noopener">Open dashboard</a><button class="btn small" data-act="edit" data-id="${esc(t.id)}">Edit</button>
        <button class="btn small ${t.status === "active" ? "danger" : ""}" data-act="toggle" data-id="${esc(t.id)}">${t.status === "active" ? "Pause" : "Resume"}</button></div></td></tr>`; }).join("")}
    </tbody></table></div>` : `<div class="empty"><b>No trainers yet</b>Add the first one to give them their own page and dashboard.</div>`}
  </div></section>`;
}

// View-only dashboard demo with sample clients (see js/demo.js); Ahmed's is the default, so his link is the short one.
const demoPath = id => id === "ahmed" ? "/demo" : "/demo?t=" + encodeURIComponent(id);

async function load() {
  A.loading = true;
  const [ts, st] = await Promise.all([A.fs.collection("trainers").get(), A.fs.collection("staff").get()]);
  A.trainers = ts.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  A.staff = Object.fromEntries(st.docs.map(d => [d.id, d.data()]));
  render();
  const legacy = await A.fs.collection("clients").get().catch(() => null);
  const migrated = A.trainers.some(t => t.migratedAt);
  A.legacy = !migrated && legacy && !legacy.empty ? legacy.size : (!migrated && (await A.fs.doc("site/home").get().catch(() => null))?.exists ? "0" : null);
  const today = new Date().toISOString().slice(0, 10);
  await Promise.all(A.trainers.map(async t => {
    const [c, b] = await Promise.all([A.fs.collection(`trainers/${t.id}/clients`).get(), A.fs.collection(`trainers/${t.id}/bookings`).get()]);
    const active = b.docs.filter(d => { const x = d.data(); return (x.log || []).length < (x.total || 0) && (!x.expiry || x.expiry >= today); }).length;
    A.counts[t.id] = { clients: c.size, pk: b.size, active };
  }));
  A.loading = false; render();
}

function colorPicker(a, c) {
  return `<div class="field"><label>Starting colors (the trainer can change them)</label><div class="swatches">${COLORS.map(([x, y, n], i) => `<label class="sw" title="${n}" style="--a:${x};--c:${y}"><input type="radio" name="col" value="${i}" ${x === a && y === c ? "checked" : ""} style="opacity:0;width:0;height:0"></label>`).join("")}</div></div>`;
}
function addTrainer() {
  const f = modal({
    title: "Add trainer", submit: "Add trainer",
    body: field("name", "Trainer's name", "", "text", 'placeholder="e.g. Youssef Ali"')
      + field("slug", "Page address: ptplus.web.app/…", "", "text", 'placeholder="youssef" autocapitalize="off"')
      + field("email", "Trainer's login email", "", "email", 'placeholder="the email they will sign in with"')
      + colorPicker(COLORS[0][0], COLORS[0][1])
      + `<p class="meta" style="font-size:13px">Then send them ptplus.web.app/dashboard. They tap "Create your password" with this email.</p>`,
    onSubmit: async fd => {
      const name = String(fd.get("name") || "").trim(), slug = String(fd.get("slug") || "").trim().toLowerCase(), email = String(fd.get("email") || "").trim().toLowerCase();
      const col = COLORS[+(fd.get("col") || 0)] || COLORS[0];
      if (!name) throw new Error("Add the trainer's name.");
      if (!SLUG_RE.test(slug) || RESERVED.includes(slug)) throw new Error("Pick a page address of 2 to 31 letters, numbers or dashes, like youssef.");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Add a valid email.");
      if ((await A.fs.doc("trainers/" + slug).get()).exists) throw new Error("That page address is taken. Try another.");
      if (A.staff[email]) throw new Error("That email already belongs to " + A.staff[email].trainer + ".");
      const b = A.fs.batch();
      b.set(A.fs.doc("trainers/" + slug), { name, status: "active", plan: "free", createdAt: Date.now() });
      b.set(A.fs.doc("staff/" + email), { trainer: slug, createdAt: Date.now() });
      b.set(A.fs.doc(`trainers/${slug}/site/home`), { name, accent: col[0], second: col[1], look: "dark" });
      await b.commit(); toast(name + " added"); await load();
    }
  });
  const n = f.querySelector("[name=name]"), s = f.querySelector("[name=slug]"); let touched = false;
  s.addEventListener("input", () => { touched = true; });
  n.addEventListener("input", () => { if (!touched) s.value = slugify(n.value); });
}
function editTrainer(id) {
  const t = A.trainers.find(x => x.id === id); if (!t) return;
  const emails = Object.entries(A.staff).filter(([, v]) => v.trainer === id).map(([e]) => e);
  modal({
    title: "Edit " + (t.name || id),
    body: field("name", "Name (shown in this list)", t.name || "") + field("email", "Login email", emails[0] || "", "email")
      + `<p class="meta" style="font-size:13px">Changing the email moves the login to the new address. The trainer then taps "Create your password" with it.</p>`,
    onSubmit: async fd => {
      const name = String(fd.get("name") || "").trim(), email = String(fd.get("email") || "").trim().toLowerCase();
      if (!name) throw new Error("Add a name.");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Add a valid email.");
      if (A.staff[email] && A.staff[email].trainer !== id) throw new Error("That email already belongs to " + A.staff[email].trainer + ".");
      const b = A.fs.batch();
      b.update(A.fs.doc("trainers/" + id), { name });
      for (const e of emails) if (e !== email) b.delete(A.fs.doc("staff/" + e));
      if (!emails.includes(email)) b.set(A.fs.doc("staff/" + email), { trainer: id, createdAt: Date.now() });
      await b.commit(); toast("Saved"); await load();
    }
  });
}
async function toggle(id, btn) {
  const t = A.trainers.find(x => x.id === id); if (!t) return;
  if (t.status === "active" && !btn.dataset.armed) { btn.dataset.armed = "1"; btn.textContent = "Tap again to pause"; return; }
  btn.disabled = true;
  try { await A.fs.doc("trainers/" + id).update({ status: t.status === "active" ? "off" : "active" }); toast(t.status === "active" ? "Paused. Their page and dashboard are closed." : "Resumed"); await load(); }
  catch (x) { toast(x?.message || "Couldn't change it."); btn.disabled = false; }
}

/* Copy the old top-level collections into trainers/{slug}/… (the old copy is left untouched). */
async function toDataUrl(url) {
  const r = await fetch(url); if (!r.ok) throw new Error("Missing " + url);
  const b = await r.blob();
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(b); });
}
function migrate() {
  const opts = A.trainers.map(t => `<option value="${esc(t.id)}" ${t.id === "ahmed" ? "selected" : ""}>${esc(t.name || t.id)} (/${esc(t.id)})</option>`).join("");
  if (!opts) { toast("Add the trainer first (for example Ahmed at /ahmed), then move the data."); return; }
  modal({
    title: "Move old data to a trainer", submit: "Move data",
    body: `<div class="field"><label for="f-to">Move it to</label><select id="f-to" name="to">${opts}</select></div>
      <p class="meta" style="font-size:13px">Copies clients, packages, assessments, workouts, templates, photos, transformations and client logins. The trainer's colors are set to red and cream, and the 4 original photos are added. The old copy stays as a backup.</p>`,
    onSubmit: async (fd, f, say) => {
      const slug = String(fd.get("to")), base = `trainers/${slug}/`;
      let n = 0;
      for (const coll of LEGACY) {
        const snap = await A.fs.collection(coll).get();
        for (const d of snap.docs) {
          let data = d.data();
          if (coll === "site" && d.id === "home") continue;
          await A.fs.doc(base + coll + "/" + d.id).set(data);
          say(`Copying… ${++n}`);
        }
      }
      // Home page: keep his text, add colors and the original photos
      const old = (await A.fs.doc("site/home").get()).data() || {};
      const home = { ...old, accent: "#D6303A", second: "#F3E6CF", look: "dark", gym: old.gym || "Fitness Time", cc: old.cc || "966" };
      if (!old.title) home.title = "Personal Trainer · Fitness Time";
      const putImg = async url => { const id = "img" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); await A.fs.doc(base + "images/" + id).set({ data: await toDataUrl(url), type: "image/jpeg", createdAt: Date.now() }); return id; };
      if (!Array.isArray(old.photos)) { say("Adding photos…"); home.photos = []; for (const k of [1, 2, 3, 4]) home.photos.push(await putImg(`/migrate/ahmed/ahmed-${k}.jpg`)); }
      else home.photos = old.photos.filter(p => !String(p).startsWith("static:"));
      if (!old.photoId) home.photoId = await putImg("/migrate/ahmed/hero.jpg");
      await A.fs.doc(base + "site/home").set(home);
      await A.fs.doc("trainers/" + slug).update({ migratedAt: Date.now() });
      toast(`Done. ${n} records moved.`); await load();
    }
  });
}

document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act;
  if (a === "out") firebase.auth().signOut();
  else if (a === "add") addTrainer();
  else if (a === "edit") editTrainer(b.dataset.id);
  else if (a === "toggle") toggle(b.dataset.id, b);
  else if (a === "migrate") migrate();
  else if (a === "copy-demo") { const u = location.origin + demoPath(b.dataset.id); try { navigator.clipboard.writeText(u).then(() => toast("Demo link copied"), () => toast(u)); } catch { toast(u); } }
});
document.addEventListener("submit", async e => {
  if (e.target.id !== "login") return;
  e.preventDefault();
  const f = e.target, fd = new FormData(f), err = f.querySelector("#lerr");
  try { await firebase.auth().signInWithEmailAndPassword(String(fd.get("email")).trim(), String(fd.get("pass"))); }
  catch (x) { err.textContent = /too-many/.test(x?.code || "") ? "Too many tries. Wait a few minutes." : "Wrong email or password."; }
});

render();
firebase.initializeApp(window.FIREBASE_CONFIG);
A.fs = firebase.firestore();
firebase.auth().onAuthStateChanged(async u => {
  A.user = u; A.ready = true; A.owner = false;
  if (u) { try { await A.fs.collection("staff").limit(1).get(); A.owner = true; } catch {} }
  render();
  if (A.owner) load().catch(x => { console.warn(x); toast("Couldn't load trainers: " + (x?.code || x)); });
});
})();
