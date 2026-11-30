# Ahmed Maraay — website and coach dashboard

- `index.html` — public website. Anyone can view it. Clients tap **Client login** and enter their phone + 6-digit PIN to see their sessions, program, assessments and progress (read-only).
- `dashboard.html` — coach dashboard (email + password). Clients, packages, assessments, workouts, templates, home page editing.

Static files only, hosted on GitHub Pages. Data lives in Firebase (free Spark plan): Firestore for data and photos, Firebase Auth for the coach login.

## Setup
1. Put the Firebase web config in `js/config.js`.
2. Firebase console → Authentication → Sign-in method → enable Email/Password, then Users → Add user for each coach.
3. Firestore → Rules → paste `firestore.rules` with the coach emails filled in → Publish.

## How client logins work
Each client with a phone and PIN gets a `portal/{token}` document, where token = SHA-256 of the phone's last 9 digits and the PIN. The dashboard keeps it in sync automatically. Rules allow reading one portal doc by its exact id, never listing them. Changing or clearing the PIN removes the old login.

Photos are compressed in the browser and stored as Firestore documents (`images/{id}`, under 1 MB each), so no paid Storage plan is needed.
