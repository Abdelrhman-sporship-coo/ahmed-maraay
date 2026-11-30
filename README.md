# PT+ — coaching platform for personal trainers

One codebase, one Firebase project, a separate space for every trainer.

| Address | What it is |
|---|---|
| `/` (`index.html`) | PT+ home page |
| `/<slug>` (`trainer.html`) | A trainer's public website + client login (phone + 6-digit PIN) |
| `/dashboard` (`dashboard.html`) | Trainer dashboard. The trainer is found from `staff/{email}`. The PT+ owner can open any trainer with `?t=<slug>` |
| `/admin` (`admin.html`, `js/admin.js`) | PT+ owner: all trainers, client counts, add, edit, pause, move the old data |

## Data
- `trainers/{slug}`: `{name, status: "active"|"off", plan, createdAt}` (public).
- `staff/{email}`: `{trainer: slug}` links a login email to a trainer.
- Everything a trainer owns sits under `trainers/{slug}/…`: `site/home` (profile, colors, photos), `transformations`, `images`, `clients`, `bookings`, `assessments`, `workouts`, `templates`, `portal`.
- `firestore.rules` keeps each trainer's data private to that trainer (email confirmed + linked in `staff`) and the PT+ owner.

The data from before PT+ (top-level collections) stays as a read-only backup. `/admin` → "Move it to a trainer" copies it into `trainers/ahmed/` and adds the photos in `migrate/ahmed/`.

## Hosting
Firebase Hosting site `ptplus` in project `ahmed-maraay` (`firebase.json`). `.github/workflows/deploy.yml` deploys on every push to `main`, using the repository secret `FIREBASE_SERVICE_ACCOUNT`.

## Adding a trainer
1. `/admin` → Add trainer (name, page address, login email, colors).
2. Send them `ptplus.web.app/dashboard`. They tap "Create your password", confirm their email, and fill in their profile, colors and photos.
