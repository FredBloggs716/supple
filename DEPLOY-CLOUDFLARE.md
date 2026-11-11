# Deploy supple on Cloudflare (free tier)

This is the hosted version of the Social Training Club app, rebuilt to run on
Cloudflare Workers + D1 + R2 so it can be hosted **free** with persistent data.
The front-end in `public/` is the original app, unchanged.

## What it uses

- **Workers** — serves the app + the `/api/*` backend (one same-origin Worker).
- **D1** — the club database (SQLite).
- **R2** — stores uploaded exercise videos.

All three have free tiers large enough for a single club.

## One-time deploy

You need a free Cloudflare account. These steps run from this folder.

```sh
npm install                      # installs tooling (ARM64 Windows handled automatically)

# 1. Sign in to your Cloudflare account (opens a browser).
npm run wrangler -- login

# 2. Create the database + video bucket.
npm run wrangler -- d1 create supple
#    -> copy the printed database_id into wrangler.toml (replace "local")
npm run wrangler -- r2 bucket create supple-videos

# 3. Create the tables on the live database.
npm run migrate:remote

# 4. Set a private setup code (any long random string). You'll type this when
#    creating your coach account on the live site.
npm run wrangler -- secret put STC_SETUP_TOKEN

# 5. Deploy.
npm run deploy
```

The app is served at **https://socialtrainingclub.uk** (custom domain; www works too). The workers.dev URL is disabled.
Open it, create your coach account using the setup code from step 4, and you're
live. The address works on phones and computers.

## Everyday

- Re-deploy after changes: `npm run deploy`
- Run the tests: `npm test`
- Local preview: `npm run dev` (serves on http://127.0.0.1:8787)

## Custom domain (optional)

Add the domain in the Cloudflare dashboard (Workers → your worker → Domains),
then set `STC_PUBLIC_ORIGIN` in `wrangler.toml` to the exact HTTPS origin, e.g.
`https://training.example.com`, and `npm run deploy` again.

## Notes

- There is one coach account per club; clients get their own accounts via the
  private invite links you create in the app.
- Back up by exporting from the app, or copy the D1 database with
  `wrangler d1 export`.
- Windows-on-ARM64 toolchain details live in `scripts/patch-workerd-arm64.mjs`
  and `scripts/wrangler.mjs` (handled automatically by `npm install`).

## Release notes: trust fixes, two-step sign-in, installable app (November 2026)

Deploy order matters once, for the new tables:

1. `npm test`
2. `npm run migrate:2fa:remote`  (creates the `totp` and `recovery_codes` tables; safe to re-run)
3. `npm run deploy`

If step 3 happens before step 2, sign-in still works: the code treats a missing
table as "nobody has two-step sign-in yet". Turning it on will fail until the
migration has run.

### Two-step sign-in

- Coach: Settings -> "Turn on two-step sign-in". Needs the current password,
  then a code from any authenticator app. Eight single-use recovery codes are
  shown once. Other devices are signed out.
- Sign-in then asks for the code after the password. Wrong codes count against
  the existing 10-per-15-minutes account limit.
- Locked out with no phone and no recovery codes? Clear it from your machine:
  `node scripts/wrangler.mjs d1 execute supple --remote --command "DELETE FROM totp WHERE user IN (SELECT id FROM users WHERE role='coach'); DELETE FROM recovery_codes WHERE user IN (SELECT id FROM users WHERE role='coach');"`
- The authenticator secret is stored in D1 as-is (it has to be readable to
  check codes). Anyone with database access could read it; that is the same
  trust boundary as the rest of the workspace.

### Sign-up bot protection

- Always on: a hidden honeypot field, plus the existing per-IP rate limit.
- Optional, off until configured: Cloudflare Turnstile. See the comments in
  `wrangler.toml` (`TURNSTILE_SITE_KEY` var + `TURNSTILE_SECRET` secret).

### Installable app and offline logging

- `public/manifest.webmanifest` + `public/sw.js`. Android/Chrome/Edge members
  get an "Install the app" button on My account; iPhone members get the
  Share -> Add to Home Screen instruction.
- Offline: a member's own programme opens from the last copy on their phone.
  Sessions, meals, water, test results and check-ins logged with no signal are
  kept on the phone and sent when the connection returns (the server already
  de-duplicates by action key, so a retry cannot double-log).
- Known limit: an offline log is dated the day it SENDS, not the day it was
  done. Same-day sync (the normal case) is unaffected.
- The coach workspace is never stored offline. Signing out clears the member's
  offline copy.
- Changing `sw.js` caching rules? Bump `VERSION` at the top of the file.

## Release notes: Ascent sessions, per-set logging, entry gate (November 2026)

No database migration. Deploy with `npm test` then `npm run deploy`.

- `src/programme-content.ts` is now the single source of truth for what members
  train on the six core blocks (Foundations, Tendon, Platform, Triphasic,
  Kettlebell, Power): warm-up, groups run for rounds, finisher, cooldown, and
  week-by-week phases. Edit that file to change a block. The other programmes
  keep their existing session lists in `src/analytics.ts`; handstand and
  gymnastics sessions now open with wrist prep.
- The coach's programme view shows "What members train" for every programme
  (read-only, from `/api/programme-plans`).
- Logging is per set (load + reps / seconds / metres), with readiness, effort
  and a note. Older "load x reps" logs still display and chart as before.
- Self sign-ups always start on an entry block (Foundations; Mobility or
  Handstand Foundations by goal). Promote members from the Clients page.
- A block that reaches its last week repeats (shown as "Block 2") and the
  member is told the next step; it no longer sticks on the deload week.
