# Membership Payment Lifecycle — Design

**Date:** 2026-11-06
**Project:** supple (Social Training Club) — Cloudflare Workers + D1
**Status:** Design agreed, pending spec review

## Problem

New members sign up (`/api/auth/signup`) but there is no payment tracking. The coach
(Dean) wants: a welcome/info-pack email on signup, a simple place to tick who has paid,
automatic monthly payment reminders to members who haven't paid, and loss of website
access for members who stay unpaid — while he only ever has to tick "paid".

## Hard constraints

- **No email is actually sent yet.** All templates are preview-only. The send path stays
  gated behind BOTH `RESEND_API_KEY` (not configured) AND an explicit `EMAILS_LIVE` switch
  that defaults OFF. The lifecycle logic (status, reminders-queued, access lock) runs
  regardless; it simply doesn't transmit until Dean turns it on later.
- **Keep the frozen front-end rule:** member/coach UI changes are additive and follow
  existing patterns; no redesign.
- STC is separate from LG Howson. Member replies route only to Dean's personal inbox
  (Reply-To), never the LGH work address.

## Data model

Add a `payment` object to each member (client) record in the workspace JSON blob (same
store members already live in — `w.clients[]`, revision-controlled via CAS):

```
payment: {
  status: "trial" | "paid" | "overdue" | "locked",
  paidUntil: "YYYY-MM-DD",     // advances +1 calendar month each "Mark paid"
  lastPaidAt: "YYYY-MM-DD" | null,
  joinedAt: "YYYY-MM-DD",
  remindersSent: [],           // ISO dates we've emailed, to avoid double-sends
  lockedAt: "YYYY-MM-DD" | null,
}
```

- New signups: `status:"trial"`, `paidUntil = joinDate + 7 days` (1-week trial), instant access.
- "Mark paid": `status:"paid"`, `lastPaidAt = today`, `paidUntil = max(today, paidUntil) + 1 month`,
  clear `lockedAt`. One idempotent action.
- Legacy members (no `payment`): lazily initialised to `trial` with a fresh 7-day window on
  first read, so nobody is locked out retroactively.

## Lifecycle & timing

Driven by `paidUntil` vs today (all Europe/London dates):

| Days past `paidUntil` | Status  | Action                                   |
|-----------------------|---------|------------------------------------------|
| ≤ 0                   | paid/trial | Full access                            |
| day 0 (due)           | overdue | Reminder email #1                        |
| +7                    | overdue | Reminder email #2 (nudge)                |
| +14                   | locked  | Access locked; access-locked email once  |

- "Mark paid" at any point resets to `paid` and restores access.
- Nothing is ever deleted; lock is reversible.

## Programme selection at signup

New requirement: a member picks up a programme automatically at signup instead of
waiting for coach assignment. Guided, tag-based, catalogue-driven (never a hardcoded
programme list — the live catalogue changes).

**Signup questionnaire (2 questions, added after PAR-Q/consent):**
- Goal: `strength | fitness | mobility | skills | starting`
- Experience: `new | returning | experienced`

**Programme tags (new optional metadata on each programme in `w.programmes[]`):**
```
signup: { goals: string[], levels: string[] }   // e.g. {goals:["strength"], levels:["new","returning"]}
```
Untagged programmes never auto-assign (stay coach-only). Tagging is done in the coach
programme editor. Independent of the programme's display `goal` field.

**Workspace setting (new):** `settings.signupDefaultProgramme` — a programme id used as the
fallback so a signup is never left with no programme.

**Router (`src/programme-match.ts`, new, pure/unit-tested):** `pickProgramme(programmes, goal, level, { rotateSeed })`
1. Candidates = programmes tagged with BOTH `goal` and `level`.
2. If none → relax to programmes tagged with `goal` (any level).
3. If still none → `signupDefaultProgramme`.
4. If several candidates → **rotate** (round-robin via a stored counter / seed) so members
   spread across matching programmes rather than all landing on the first.
Assigns exactly one programme to `client.programmes = [id]` at signup.

**Buckets:** goals = Strength / Fitness / Mobility / Skills / Just starting; levels = New /
Returning / Experienced. (Confirmed 2026-11-06.)

## Components

### 1. Payment state module (`src/payment.ts`, new)
Pure helpers: `ensurePayment(client)`, `computeState(client, today)`, `markPaid(client, today)`,
`isLocked(client, today)`. No I/O; unit-tested.

### 2. Coach dashboard — Payments view (front-end, `public/app.js` + styles)
New nav item "Payments". Table of all members: name, status badge
(Trial / Paid / Overdue / Locked), `paidUntil` date, **"Mark paid"** button. Tapping it issues
a member action that runs `markPaid` and saves the workspace. Optional later: CSV/Sheet export.

### 3. Access enforcement (server + member app)
- **Server:** a locked member's `/api/workspace` and member actions return a `locked` flag /
  403 for training actions, so access can't be bypassed by editing the client.
- **Member app:** when `locked`, render a "Membership payment due" screen (payment box +
  "I've paid" reassurance) instead of the normal pages. Sign-in still works; everything else gated.

### 4. Signup questionnaire + programme routing (front-end signup + `src/signup.ts` + `src/programme-match.ts`)
Add the 2-question step (goal + experience) to the signup flow after PAR-Q/consent. On submit,
`signup.ts` calls `pickProgramme(...)` and sets `client.programmes = [id]` before the welcome
email is queued. See "Programme selection at signup" above.

### 5. Coach — programme tagging + default starter (front-end, `public/app.js`)
In the programme add/edit form, add "Show at signup for" goal checkboxes + level checkboxes
(writes `programme.signup`). Add a `settings.signupDefaultProgramme` picker in settings.

### 6. Email templates (`src/emails/membership.ts`, reuse `digest.ts` shell/section/label)
Three email-safe HTML renderers in the existing dark neon house style:
- `renderWelcomeEmail(client, programme)` — welcome, how to log in, **their assigned programme
  named** ("Your starting programme: …"), what's inside, standing-order payment box, WhatsApp
  CTA, reply-to-coach footer. (Mockup approved 2026-11-06.)
- `renderReminderEmail(client)` — "£10 due", payment box, friendly tone.
- `renderLockedEmail(client)` — "access paused", how to restore.
All set **Reply-To** to Dean's personal inbox (config, not source). Payment box values
(account name/sort/number) come from config, not hardcoded in the public repo.

### 7. Sending (`src/emails/send.ts`, extend existing `sendEmail`)
`maybeSend(env, ...)` is a no-op unless `env.RESEND_API_KEY && env.EMAILS_LIVE === "on"`.
Welcome email is **queued on signup** (sent only when live). Coach dashboard has a
**"Preview"** (and later "Send test") for each template.

### 8. Automation (`src/index.ts scheduled`, add daily cron)
Add a daily cron (`0 7 * * *`) alongside the existing Sunday digest. Each run: for every member,
`computeState`; send due/nudge reminders (respecting `remindersSent`), flip `overdue`/`locked`,
stamp `lockedAt`. Purely state + queued email; safe while `EMAILS_LIVE` is off (updates status,
sends nothing).

## Config (Worker vars/secrets — not committed)
- `RESEND_API_KEY` (secret) — already planned.
- `EMAILS_LIVE` — "on" | unset. Master send switch, default off.
- `REPLY_TO` — Dean's personal inbox for member replies.
- Bank details (account name, sort code, account number) — coach settings or Worker vars,
  provided by Dean, not written into the public repo.
- `WHATSAPP_INVITE_URL` — pending from Dean; placeholder until provided.

## Error handling
- "Mark paid" uses the existing revision-CAS save; on conflict, retry/refresh (as elsewhere).
- Email send failures are logged and swallowed (never block signup); reminders retried next
  daily run since `remindersSent` only records successes.
- Missing/legacy `payment` object is auto-initialised, never throws.

## Testing
- Unit: `payment.ts` state machine across the day-0/+7/+14 boundaries, `markPaid` math, legacy init.
- Unit: `programme-match.pickProgramme` — exact goal+level match, relax-to-goal, default fallback,
  rotation across multiple matches, untagged programmes excluded.
- Unit: each email renderer returns valid HTML with the right values; `maybeSend` stays a no-op
  without both flags.
- Integration (Vitest, existing harness): signup creates a `trial` payment; coach "Mark paid"
  advances `paidUntil`; a synthetic overdue member computes `locked` and the member workspace
  reports the lock.

## Out of scope (YAGNI)
- No Stripe / online card payments (offline standing order only).
- No Google Sheet sync in v1 (dashboard is source of truth; export can come later).
- No automated payment *detection* — Dean ticks paid manually (matching bank reference).
- No full `@socialtrainingclub.uk` mailbox; Reply-To to Dean's inbox covers replies.
