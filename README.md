# Task Blocks

A personal task tracker for phone and laptop, built like Gym Blocks. Each task is a block. Stack blocks into Today, tick them off, and see how much you did and of what type. It works offline on both devices and syncs through a private Supabase database.

## How it works

- **Today**: pull blocks from the pile (or tap them). Reorder with the grip, or press and hold. Swipe one left for Move (tomorrow, a date or someday) and Delete, or drop it on the pile to put it back without a date. Pause over another block to snap up to five side by side. Unfinished tasks stay for tomorrow; finished ones leave when the day is over.
- **Say it**: say or type several at once ("email my professor for school, buy milk and eggs and call mom"). You check the list before anything is added.
- **When**: Today, Tomorrow, a date you pick, or Someday. A dated task waits in the pile, shows up on Today by itself on its day, and stays until you finish it. Someday has no date, so it waits until you put it on Today. Giving a repeating task a date pauses its schedule until then.
- **Tasks** have a type (School, Research and Personal to start; change them in Settings), an optional description and steps, and can repeat. Tap a block on Today to open it: a quick note you can type straight into, which saves by itself, then the steps. The description is only on the edit page. A ticked step shows the day you finished it, and keeps it when you move the task to another day. Repeats can be daily, a number of days after you last finished it, on chosen weekdays, or monthly on a date: the task shows up on Today by itself and waits until you finish it. "Any time" just returns it to the pile the next day.
- **Blocks**: everything waiting in the pile, with dated tasks first, soonest on top, then the rest by type, newest or A–Z.
- **Notes**: write or say what you're thinking or planning. Notes are grouped by day; tap one to edit or delete it. The last day's notes show at the top of Today, like the last workout's notes in Gym Blocks.
- **Progress**: finished today and this week, day streak, tasks per type, a grid of the last 16 weeks, history.
- **Laptop**: the pile sits beside Today, with mouse dragging and keyboard shortcuts (listed in Settings). Right-click a task to tick it off, edit, move or delete it.
- **Settings** (gear): sync, six looks (light or dark for the app and the task cards, set per device), types, sound, export and import.

## Set up syncing (once)

Until this is done the app works, but each device keeps its own tasks.

1. Create a project at [supabase.com](https://supabase.com). The free plan is enough.
2. **SQL Editor** → new query → paste all of `supabase/schema.sql` → **Run**.
3. **Authentication → Users → Add user**: your email and a strong password, with auto-confirm on. This is the login for the app.
4. **Authentication → Sign In / Providers**: turn off new sign-ups, so you stay the only user.
5. Copy the **project URL** and the **publishable key** (Project Settings → API Keys) into `src/config.ts`, between the empty quotes. Both are meant to be public. Never use the secret or `service_role` key.

## Put it online (once)

1. Create a **public** GitHub repo and push this folder to its `main` branch.
2. In the repo's **Settings → Pages**, set the source to **GitHub Actions**. Every push to `main` then tests, builds and publishes.
3. iPhone: open the site in Safari → Share → Add to Home Screen, open it from there and sign in. Laptop: open the site, sign in, and install it from the browser if you want it as an app.

## Run it

```bash
npm install
npm run dev
npm test
npm run build      # dist/, with the offline service worker
npm run preview    # serves dist/ at localhost:4173
```

## Code

- `src/model.ts`: all data and rules, no DOM. Every task, type, history entry and note is a record with its own edit time. `parseRec()` validates them; add new fields there, and raise `FIELDS` so devices read them again after updating.
- `src/sync.ts`: when and how to sync. `src/cloud.ts`: the Supabase calls. `supabase/schema.sql`: the table and who may read it.
- `src/storage.ts`: this device's copy, and the export.
- `src/themes.css` and `src/themes.ts`: the looks. Copy a block to add your own.
- `src/voice.ts`: turns spoken or typed text into tasks, on the device.
- `src/ui/`: screens (`app.ts`), Say it (`talk.ts`), dragging, swiping and the right-click menu (`menu.ts`).
- `tests/sync.test.ts` runs two devices against the real `schema.sql` on an in-memory Postgres.

## Limits

- If you edit the same task on both devices before they sync, the newest edit wins, going by each device's clock. Different tasks never conflict.
- Supabase pauses free projects after about a week without use. Restore it from their dashboard; your devices keep working meanwhile and catch up.
- Signing out keeps the tasks on that device.
- Safari's speech recognition may not work from a Home Screen icon. Say it then uses the keyboard's dictation key. Where speech recognition does work, the browser may send audio to Apple or Google.
- No reminders or notifications: a dated task shows up on Today, but nothing alerts you.
