/* Sample clients for the view-only demo at /demo. Made-up people; nothing here is real or saved anywhere.
   Dates are relative to today so packages and charts always look current. */
window.PT_DEMO_DATA = function () {
  const DAY = 864e5, now = Date.now();
  const iso = t => { const d = new Date(t); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const ago = n => iso(now - n * DAY);
  const sevOf = v => v < 17 ? 0 : v < 50 ? 1 : v < 84 ? 2 : 3;
  const posture = o => Object.fromEntries(Object.entries(o).map(([k, x]) => { const [v, side] = Array.isArray(x) ? x : [x, ""]; return [k, { v, sev: sevOf(v), side }]; }));
  const ex = s => s.map(x => { const [n, sets, r, rest] = x.split("|"); return { n, s: sets, r, rest: rest || "", note: "" }; });
  const day = (name, list) => ({ name, ex: ex(list) });
  const log = (n, every, from) => Array.from({ length: n }, (_, i) => { const t = now - (from - i * every) * DAY; return { d: iso(t), t: t + i }; });

  const clients = {
    "demo-omar": { name: "Omar Khaled", phone: "0500000101", pin: "482913", portalToken: "demo", email: "omar@example.com", age: "29", goal: "Lose fat, keep muscle", notes: "Desk job. Lower back gets tight after long days. Trains 4x a week.", createdAt: now - 120 * DAY },
    "demo-youssef": { name: "Youssef Adel", phone: "0500000102", pin: "305817", portalToken: "demo", email: "youssef@example.com", age: "24", goal: "Build muscle", notes: "", createdAt: now - 90 * DAY },
    "demo-karim": { name: "Karim Samy", phone: "0500000103", pin: "771042", portalToken: "demo", email: "", age: "41", goal: "Fix posture and back pain", notes: "Neck and shoulder pain from driving. Cleared by his doctor to train.", createdAt: now - 45 * DAY },
    "demo-mostafa": { name: "Mostafa Hany", phone: "0500000104", pin: "190366", portalToken: "demo", email: "mostafa@example.com", age: "33", goal: "Get stronger", notes: "", createdAt: now - 150 * DAY },
    "demo-ali": { name: "Ali Tarek", phone: "", pin: "", email: "", age: "19", goal: "Sports performance (football)", notes: "Login not set up yet.", createdAt: now - 70 * DAY },
  };
  for (const [id, c] of Object.entries(clients)) c.id = id;

  const bookings = {
    "demo-b1": { clientId: "demo-omar", pkg: "Pro · 16 sessions", total: 16, start: ago(32), expiry: ago(-28), price: "3,200 SAR", notes: "", log: log(9, 3.5, 31), createdAt: now - 32 * DAY },
    "demo-b0": { clientId: "demo-omar", pkg: "Standard · 12 sessions", total: 12, start: ago(80), expiry: ago(40), price: "2,400 SAR", notes: "", log: log(12, 4, 79), createdAt: now - 80 * DAY },
    "demo-b2": { clientId: "demo-youssef", pkg: "Standard · 12 sessions", total: 12, start: ago(30), expiry: ago(-15), price: "2,400 SAR", notes: "", log: log(10, 3, 29), createdAt: now - 30 * DAY },
    "demo-b3": { clientId: "demo-karim", pkg: "Starter · 8 sessions", total: 8, start: ago(12), expiry: ago(-30), price: "1,700 SAR", notes: "Twice a week", log: log(3, 4, 11), createdAt: now - 12 * DAY },
    "demo-b4": { clientId: "demo-mostafa", pkg: "Standard · 12 sessions", total: 12, start: ago(70), expiry: ago(20), price: "2,400 SAR", notes: "", log: log(12, 4, 69), createdAt: now - 70 * DAY },
    "demo-b5": { clientId: "demo-mostafa", pkg: "Elite · 24 sessions", total: 24, start: ago(18), expiry: ago(-60), price: "4,500 SAR", notes: "Renewed", log: log(5, 3, 17), createdAt: now - 18 * DAY },
    "demo-b6": { clientId: "demo-ali", pkg: "Starter · 8 sessions", total: 8, start: ago(70), expiry: ago(10), price: "1,700 SAR", notes: "", log: log(5, 8, 68), createdAt: now - 70 * DAY },
  };
  for (const [id, b] of Object.entries(bookings)) b.id = id;

  // Tape measurements in cm, scaled from a base so they move with the weight
  const M = (w, base) => { const f = w / base.w, r = v => String(Math.round(v * 10) / 10); return { neck: r(base.neck * (0.6 + 0.4 * f)), chest: r(base.chest * (0.5 + 0.5 * f)), waist: r(base.waist * f), hips: r(base.hips * (0.4 + 0.6 * f)), armR: r(base.arm), thighR: r(base.thigh * (0.5 + 0.5 * f)) }; };
  const BASE = { "demo-omar": { w: 96.4, neck: 41, chest: 112, waist: 104, hips: 110, arm: 37, thigh: 64 }, "demo-youssef": { w: 71.2, neck: 37, chest: 96, waist: 78, hips: 94, arm: 32, thigh: 55 },
    "demo-karim": { w: 84, neck: 40, chest: 104, waist: 95, hips: 102, arm: 34, thigh: 58 }, "demo-mostafa": { w: 82, neck: 39, chest: 104, waist: 86, hips: 99, arm: 35, thigh: 60 }, "demo-ali": { w: 70.5, neck: 36, chest: 95, waist: 76, hips: 93, arm: 31, thigh: 56 } };
  const A = (cid, key, daysAgo, o) => [cid + "_" + key, { id: cid + "_" + key, clientId: cid, stage: key, date: ago(daysAgo), m: M(+o.weight, BASE[cid]), photos: {}, createdAt: now - daysAgo * DAY, updatedAt: now - daysAgo * DAY, ...o }];
  const assessments = Object.fromEntries([
    A("demo-omar", "a1", 112, { height: "178", weight: "96.4", ib: { sex: "m", pbf: "31.2", bfm: "30.1", smm: "36.4", vfl: "13", bmr: "1810", tbw: "48.1", score: "68" },
      posture: posture({ fhp: 55, roundSh: [40, ""], kypho: 30, lordo: 70, apt: 75, valgus: [25, "L"], pron: [20, ""] }) }),
    A("demo-omar", "a2", 62, { height: "178", weight: "91.8", ib: { sex: "m", pbf: "28.0", bfm: "25.7", smm: "37.0", vfl: "11", bmr: "1795", tbw: "47.6", score: "73" },
      posture: posture({ fhp: 40, roundSh: [25, ""], kypho: 20, lordo: 50, apt: 55, valgus: [15, "L"], pron: [10, ""] }) }),
    A("demo-omar", "a3", 8, { height: "178", weight: "87.5", ib: { sex: "m", pbf: "24.9", bfm: "21.8", smm: "37.8", vfl: "9", bmr: "1785", tbw: "47.2", score: "78" },
      posture: posture({ fhp: 22, roundSh: [12, ""], kypho: 10, lordo: 30, apt: 35, valgus: [8, "L"] }) }),
    A("demo-youssef", "a1", 85, { height: "182", weight: "71.2", ib: { sex: "m", pbf: "13.5", bfm: "9.6", smm: "34.1", vfl: "3", bmr: "1690", tbw: "45.0", score: "76" },
      posture: posture({ roundSh: [35, ""], winged: [30, "R"], turnOut: [20, ""] }) }),
    A("demo-youssef", "a2", 20, { height: "182", weight: "75.0", ib: { sex: "m", pbf: "14.1", bfm: "10.6", smm: "36.3", vfl: "3", bmr: "1760", tbw: "47.2", score: "81" },
      posture: posture({ roundSh: [18, ""], winged: [15, "R"], turnOut: [12, ""] }) }),
    A("demo-karim", "a1", 12, { height: "175", weight: "84.0", ib: { sex: "m", pbf: "26.5", bfm: "22.3", smm: "34.0", vfl: "11", bmr: "1680", tbw: "45.5", score: "70" },
      posture: posture({ fhp: 85, headTilt: [30, "R"], roundSh: [80, ""], elevSh: [45, "R"], kypho: 75, scol: [20, "R"], apt: 25 }) }),
    A("demo-mostafa", "a1", 140, { height: "176", weight: "82.0", ib: { sex: "m", pbf: "20.5", bfm: "16.8", smm: "36.0", vfl: "7", bmr: "1740", tbw: "47.0", score: "75" },
      posture: posture({ fhp: 30, apt: 35, hyper: [20, ""] }) }),
    A("demo-mostafa", "a2", 60, { height: "176", weight: "83.1", ib: { sex: "m", pbf: "18.9", bfm: "15.7", smm: "37.4", vfl: "6", bmr: "1775", tbw: "48.0", score: "79" },
      posture: posture({ fhp: 18, apt: 20, hyper: [10, ""] }) }),
    A("demo-mostafa", "a3", 15, { height: "176", weight: "83.6", ib: { sex: "m", pbf: "17.6", bfm: "14.7", smm: "38.3", vfl: "5", bmr: "1800", tbw: "48.6", score: "82" },
      posture: posture({ fhp: 10, apt: 12 }) }),
    A("demo-ali", "a1", 68, { height: "180", weight: "70.5", ib: { sex: "m", pbf: "12.0", bfm: "8.5", smm: "34.5", vfl: "2", bmr: "1700", tbw: "45.3", score: "80" },
      posture: posture({ valgus: [45, ""], pron: [40, ""], ppt: 20 }) }),
  ]);

  const W = (id, clientId, name, goal, source, daysAgo, days) => [id, { id, clientId, name, goal, source, createdAt: now - daysAgo * DAY, days }];
  const workouts = Object.fromEntries([
    W("demo-w1", "demo-omar", "Fat loss · 4 days", "Lose fat, keep strength", "Upper / Lower", 30, [
      day("Upper", ["Incline Dumbbell Press|4|10|90s", "Lat Pulldown|4|10|60s", "Seated Cable Row|3|12|60s", "Dumbbell Shoulder Press|3|10|60s", "Face Pull|3|15|45s"]),
      day("Lower", ["Goblet Squat|4|12|60s", "Romanian Deadlift|3|10|90s", "Walking Lunges|3|10/leg|60s", "Glute Bridge|3|15|45s", "Dead Bug|3|10/side|30s"]),
      day("Conditioning", ["Kettlebell Swing|4|40s|20s", "Rowing Machine|4|250m|60s", "Farmer's Carry|3|30m|45s", "Plank|3|45s|20s"]),
      day("Full body", ["Trap Bar Deadlift|3|6|2m", "Push-Up|3|max|60s", "Chest-Supported Row|3|10|60s", "Half-Kneeling Hip Flexor Stretch|3|30s/side|15s"])]),
    W("demo-w2", "demo-youssef", "Hypertrophy · Push / Pull / Legs", "Build muscle", "Push / Pull / Legs", 25, [
      day("Push", ["Barbell Bench Press|4|8|2m", "Incline Dumbbell Press|3|10|90s", "Overhead Press|3|8|90s", "Cable Lateral Raise|3|15|45s", "Overhead Triceps Extension|3|12|45s"]),
      day("Pull", ["Pull-Up|4|8|2m", "Barbell Row|3|8|90s", "Face Pull|3|15|45s", "Barbell Curl|3|10|60s", "Hammer Curl|3|12|45s"]),
      day("Legs", ["Back Squat|4|8|2m", "Romanian Deadlift|3|10|90s", "Leg Press|3|12|90s", "Lying Leg Curl|3|12|60s", "Standing Calf Raise|4|15|45s"])]),
    W("demo-w3", "demo-karim", "Posture reset", "Neck, shoulders and upper back", "Posture Correction", 11, [
      day("Upper body posture", ["Chin Tuck|3|12 (5s hold)|30s", "Wall Angel|3|10|30s", "Face Pull|3|15|45s", "Band Pull-Apart|3|20|30s", "Thoracic Extension on Foam Roller|2|10|30s", "Doorway Pec Stretch|3|30s/side|15s"]),
      day("Strength", ["Goblet Squat|3|10|60s", "Chest-Supported Row|3|12|60s", "Bird Dog|3|10/side|30s", "Side Plank|3|30s/side|30s"])]),
    W("demo-w4", "demo-mostafa", "Strength block", "Squat, bench and deadlift", "", 18, [
      day("Squat day", ["Back Squat|5|5|3m", "Bulgarian Split Squat|3|8/leg|90s", "Leg Extension|3|12|45s", "Hanging Knee Raise|3|12|45s"]),
      day("Bench day", ["Barbell Bench Press|5|5|3m", "Barbell Row|4|8|90s", "Dumbbell Shoulder Press|3|10|60s", "Triceps Pushdown|3|12|45s"]),
      day("Deadlift day", ["Deadlift|5|3|3m", "Pull-Up|4|6|2m", "Hip Thrust|3|10|90s", "Farmer's Carry|3|30m|60s"])]),
  ]);

  const templates = {
    "demo-tp1": { id: "demo-tp1", name: "Ahmed's 8-week fat loss", goal: "4 days/week · strength + conditioning", createdAt: now - 100 * DAY, days: workouts["demo-w1"].days },
  };
  return { clients, bookings, assessments, workouts, templates };
};
