# Task Blocks: notes for a new session

Personal task tracker for one user, on iPhone and laptop. Features, code layout and limits are in `README.md`; read that first. This repo is public, so keep secrets and personal details out of it, including this file.

## Where things stand (20 December 2026)

- Built, live and in use. The owner confirmed that added and deleted tasks sync between phone and laptop.
- Both setup sections in the README (Supabase and GitHub Pages) are already done. Don't repeat them.
- 20 December: added a Notes tab. The last earlier day's notes show at the top of Today, like the last workout's notes in Gym Blocks.
- No work is in progress. The plan is to use it for a while, then come back with changes.

## Hosting

- Live site: https://ahmed-jafar-ahmed.github.io/task-blocks/
- Every push to `main` tests, builds and publishes to the live site. Pull requests only run the tests and build.
- It is an offline app, so a device may show the old version until it is reloaded once or twice.

## Supabase

- Project `Tasks-app`, ref `rxwpwgkiqluyqfmbgccv`, region us-west-2. `.mcp.json` connects Claude Code to Supabase.
- `supabase/schema.sql` is applied, as migration `create_records`, then `allow_notes` (in `supabase/migrations/`), which lets the table hold notes. It is one table, `public.records`, where each login reaches only its own rows. It holds real tasks now: make schema changes as new migrations, never by re-running that file, and keep `schema.sql` matching, because the tests run against it.
- The project URL and publishable key are in `src/config.ts`. Both are meant to be public. Never add the secret or `service_role` key.
- There is one user, and new sign-ups are turned off.
- Optional and not done: Supabase's check for leaked passwords is off.

## Design choices to keep

- It should work like the owner's Gym Blocks app but not look like it. That is why there are six themes, with separate light and dark settings for the app and the task cards.
- Looks are set per device and do not sync.
