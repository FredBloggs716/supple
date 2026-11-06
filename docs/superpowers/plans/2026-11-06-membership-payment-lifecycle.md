# Membership Payment Lifecycle — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a membership payment lifecycle to supple — welcome/reminder/locked emails, a coach "Mark paid" tick, instant-access-then-lock on non-payment, and a guided signup that auto-assigns a programme — without any email actually sending yet.

**Architecture:** Payment state lives as a `payment` object on each client inside the existing revision-controlled workspace JSON (D1). Pure, unit-tested modules (`payment.ts`, `programme-match.ts`) hold all logic; the coach front-end mutates the workspace and saves via the existing `PUT /api/workspace`; a daily cron drives reminders/lock. Email sending is double-gated (`RESEND_API_KEY` + `EMAILS_LIVE`) and off by default, so the whole lifecycle runs and is testable while transmitting nothing.

**Tech Stack:** TypeScript Cloudflare Worker + D1; Vitest (`@cloudflare/vitest-pool-workers`); vanilla-JS frozen front-end (`public/*.js`); Resend for email (dormant).

## Global Constraints

- **No email transmits.** `maybeSend` is a no-op unless BOTH `env.RESEND_API_KEY` is set AND `env.EMAILS_LIVE === "on"`. `EMAILS_LIVE` is unset in `wrangler.toml`. Do not set it.
- **Front-end is frozen/additive.** Only add to `public/*.js` / `styles.css` following existing patterns; no redesign of existing screens.
- **STC is separate from LG Howson.** Reply-To is `dean716@gmail.com` only. Never reference `admin@lghowsonltd.co.uk`.
- **Secrets/config, never in source:** `RESEND_API_KEY`, `EMAILS_LIVE`, `REPLY_TO`, bank details (StrainingC / 00-00-00 / 12345678) live in Worker vars/secrets or `w.settings`, not hardcoded in committed code.
- **Workspace invariant:** `w.version === 1`; every change must still pass `validateWorkspace`. All dates are `YYYY-MM-DD` via `today()` from `src/time.ts` (Europe/London).
- **WhatsApp link** already exists at `w.settings.whatsapp` (validated https). Reuse it; do not add a new field.
- Run tests with `npm test` (`vitest run`). Commit after every green task.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/payment.ts` (new) | Pure payment state machine: init, compute status, mark paid, lock check |
| `src/programme-match.ts` (new) | Pure signup→programme router (tag match, relax, rotate, fallback) |
| `src/emails/membership.ts` (new) | Welcome / reminder / locked HTML renderers (reuse `digest.ts` shell) |
| `src/signup.ts` (modify) | Read goal/level, assign programme, start trial payment, queue welcome |
| `src/validate.ts` (modify) | Validate new `payment`, `programme.signup`, `settings.signupDefaultProgramme` |
| `src/digest.ts` (modify) | Export shell/section/label helpers + extend `sendEmail`/add `maybeSend` + Reply-To |
| `src/index.ts` (modify) | Add daily cron branch + membership preview/action routes |
| `src/membership.ts` (new) | `runMembershipDaily(env)`: reminders + lock transitions (server orchestration) |
| `wrangler.toml` (modify) | Add daily cron trigger |
| `public/app.js` (modify) | Coach Payments tab, Mark-paid, programme tagging, default-starter setting, previews |
| `public/member.js` (modify) | Locked "payment due" screen |
| `public/auth.js` (modify) | Signup questionnaire step (goal + experience) |
| `test/payment.test.ts` (new) | payment.ts unit tests |
| `test/programme-match.test.ts` (new) | programme-match.ts unit tests |
| `test/membership-emails.test.ts` (new) | renderer + maybeSend gating tests |
| `test/membership-flow.test.ts` (new) | signup→trial, mark-paid, overdue→locked integration |

---

## Phase 1 — Payment core & access (no email)

### Task 1: Payment state module

**Files:**
- Create: `src/payment.ts`
- Test: `test/payment.test.ts`

**Interfaces:**
- Produces:
  - `type PaymentStatus = "trial" | "paid" | "overdue" | "locked"`
  - `ensurePayment(client: any, now: string): void` — mutates client, adds a `payment` object if missing (status `"trial"`, `paidUntil = now + 30 days`).
  - `computeState(client: any, now: string): PaymentStatus` — pure; derives current status from `payment.paidUntil` and the 0/14-day rule. Does not mutate.
  - `markPaid(client: any, now: string): void` — status `"paid"`, `lastPaidAt = now`, `paidUntil = addDays(max(now, paidUntil), 30-day-month)`, clear `lockedAt`.
  - `isLocked(client: any, now: string): boolean` — `computeState(...) === "locked"`.
  - `addMonth(iso: string): string` — adds one calendar month.
- Consumes: `today`, and a local date helper (copy the `parse`/`addDays` pattern from `src/digest.ts:13-19`; do NOT import from digest).

- [ ] **Step 1: Write failing tests**

```ts
// test/payment.test.ts
import { describe, it, expect } from "vitest";
import { ensurePayment, computeState, markPaid, isLocked } from "../src/payment";

const c = (payment?: any) => ({ id: "c1", payment });

describe("payment state", () => {
  it("ensurePayment seeds a 30-day trial", () => {
    const x = c();
    ensurePayment(x, "2026-11-06");
    expect(x.payment.status).toBe("trial");
    expect(x.payment.paidUntil).toBe("2026-12-06");
    expect(x.payment.joinedAt).toBe("2026-11-06");
  });
  it("ensurePayment leaves an existing payment untouched", () => {
    const x = c({ status: "paid", paidUntil: "2027-01-01" });
    ensurePayment(x, "2026-11-06");
    expect(x.payment.paidUntil).toBe("2027-01-01");
  });
  it("computeState: within window = paid/trial", () => {
    expect(computeState(c({ status: "trial", paidUntil: "2026-12-06" }), "2026-11-20")).toBe("trial");
    expect(computeState(c({ status: "paid", paidUntil: "2026-12-06" }), "2026-11-20")).toBe("paid");
  });
  it("computeState: 0..13 days past due = overdue", () => {
    expect(computeState(c({ status: "paid", paidUntil: "2026-11-06" }), "2026-11-06")).toBe("overdue");
    expect(computeState(c({ status: "paid", paidUntil: "2026-11-06" }), "2026-11-19")).toBe("overdue");
  });
  it("computeState: 14+ days past due = locked", () => {
    expect(computeState(c({ status: "paid", paidUntil: "2026-11-06" }), "2026-11-20")).toBe("locked");
    expect(isLocked(c({ status: "paid", paidUntil: "2026-11-06" }), "2026-11-20")).toBe(true);
  });
  it("markPaid extends a month from the later of now/paidUntil and clears lock", () => {
    const x = c({ status: "locked", paidUntil: "2026-11-06", lockedAt: "2026-11-20" });
    markPaid(x, "2026-11-25");
    expect(x.payment.status).toBe("paid");
    expect(x.payment.lastPaidAt).toBe("2026-11-25");
    expect(x.payment.paidUntil).toBe("2026-12-25");
    expect(x.payment.lockedAt ?? null).toBe(null);
  });
  it("markPaid stacks when still in credit", () => {
    const x = c({ status: "paid", paidUntil: "2026-12-06" });
    markPaid(x, "2026-11-25");
    expect(x.payment.paidUntil).toBe("2027-01-06");
  });
});
```

- [ ] **Step 2: Run, verify fail** — `npm test -- payment` → FAIL (module missing).

- [ ] **Step 3: Implement `src/payment.ts`**

```ts
// Pure payment state machine. No I/O. Dates are YYYY-MM-DD (Europe/London).
export type PaymentStatus = "trial" | "paid" | "overdue" | "locked";
const LOCK_AFTER_DAYS = 14;
const TRIAL_DAYS = 30;

function parse(s: string): number {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}
function iso(t: number): string {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}
function addDays(s: string, n: number): string {
  return iso(parse(s) + n * 86400000);
}
export function addMonth(s: string): string {
  const [y, m, d] = s.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  base.setUTCMonth(base.getUTCMonth() + 1);
  return iso(base.getTime());
}
function daysPast(paidUntil: string, now: string): number {
  return Math.floor((parse(now) - parse(paidUntil)) / 86400000);
}

export function ensurePayment(client: any, now: string): void {
  if (client.payment && typeof client.payment === "object") return;
  client.payment = {
    status: "trial",
    paidUntil: addDays(now, TRIAL_DAYS),
    lastPaidAt: null,
    joinedAt: now,
    remindersSent: [],
    lockedAt: null,
  };
}

export function computeState(client: any, now: string): PaymentStatus {
  const p = client.payment;
  if (!p || !p.paidUntil) return "trial";
  const past = daysPast(p.paidUntil, now);
  if (past < 0) return p.status === "trial" ? "trial" : "paid";
  if (past >= LOCK_AFTER_DAYS) return "locked";
  return "overdue";
}

export function isLocked(client: any, now: string): boolean {
  return computeState(client, now) === "locked";
}

export function markPaid(client: any, now: string): void {
  ensurePayment(client, now);
  const p = client.payment;
  const base = parse(now) > parse(p.paidUntil) ? now : p.paidUntil;
  p.paidUntil = addMonth(base);
  p.status = "paid";
  p.lastPaidAt = now;
  p.lockedAt = null;
}
```

- [ ] **Step 4: Run, verify pass** — `npm test -- payment` → PASS.

- [ ] **Step 5: Commit** — `git add src/payment.ts test/payment.test.ts && git commit -m "feat(payments): payment state machine"`

---

### Task 2: Validate the new fields

**Files:**
- Modify: `src/validate.ts` (inside `validateWorkspace`, the `for (const c of w.clients)` loop, and the programmes/settings checks)
- Test: `test/payment.test.ts` (add a validation block) or extend `test/membership-flow.test.ts` later.

**Interfaces:**
- Consumes: `text`, `number`, `date` validators already in `validate.ts`.
- Produces: `validateWorkspace` accepts and constrains `client.payment`, `programme.signup`, `settings.signupDefaultProgramme`.

- [ ] **Step 1: Add client.payment validation** inside the client loop (after the targets check):

```ts
if (c.payment !== undefined && c.payment !== null) {
  const p = c.payment;
  if (typeof p !== "object" || Array.isArray(p)) throw new APIError("Invalid payment record.");
  if (!["trial", "paid", "overdue", "locked"].includes(p.status)) throw new APIError("Invalid payment status.");
  if (p.paidUntil) date(p.paidUntil);
  if (p.lastPaidAt) date(p.lastPaidAt);
  if (p.joinedAt) date(p.joinedAt);
  if (p.lockedAt) date(p.lockedAt);
  if (p.remindersSent !== undefined) {
    if (!Array.isArray(p.remindersSent) || p.remindersSent.length > 120) throw new APIError("Invalid reminder log.");
    for (const r of p.remindersSent) date(r);
  }
}
```

- [ ] **Step 2: Add programme.signup validation** in the programmes loop (add one if there isn't a per-programme loop; otherwise add a dedicated loop after the COLLECTIONS block):

```ts
const GOALS = ["strength", "fitness", "mobility", "skills", "starting"];
const LEVELS = ["new", "returning", "experienced"];
for (const p of w.programmes) {
  if (p.signup !== undefined && p.signup !== null) {
    const s = p.signup;
    if (typeof s !== "object" || Array.isArray(s)) throw new APIError("Invalid programme signup tags.");
    for (const g of s.goals ?? []) if (!GOALS.includes(g)) throw new APIError("Invalid signup goal tag.");
    for (const l of s.levels ?? []) if (!LEVELS.includes(l)) throw new APIError("Invalid signup level tag.");
  }
}
```

- [ ] **Step 3: Add settings.signupDefaultProgramme validation** after the whatsapp block:

```ts
if (w.settings.signupDefaultProgramme) {
  text(w.settings.signupDefaultProgramme, "default programme", 100, true);
  // Allow empty string = none; if set it must be a real programme id:
  if (w.settings.signupDefaultProgramme && !ids["programmes"].has(w.settings.signupDefaultProgramme)) {
    throw new APIError("The default signup programme does not exist.");
  }
}
```
(Note: this must run AFTER `ids["programmes"]` is populated — place it after the COLLECTIONS loop, not in the early settings block. Move the default-programme check there accordingly.)

- [ ] **Step 4: Test** — add to `test/payment.test.ts`:

```ts
import { validateWorkspace } from "../src/validate";
function wsWith(extra: any) {
  return { version: 1, settings: { coach: "C", club: "K", email: "c@x.com", ...extra.settings },
    water: {}, clients: extra.clients ?? [], programmes: extra.programmes ?? [],
    exercises: [], logs: [], measures: [], sessions: [], meals: [], activity: [] };
}
it("accepts a valid payment object", () => {
  const w = wsWith({ clients: [{ id: "c1", name: "A", email: "a@x.com", colour: "blue", programmes: [], notes: [], targets: { calories: 1, protein: 1, carbs: 1, fat: 1 }, payment: { status: "trial", paidUntil: "2026-12-06", remindersSent: [] } }] });
  expect(() => validateWorkspace(w)).not.toThrow();
});
it("rejects a bad payment status", () => {
  const w = wsWith({ clients: [{ id: "c1", name: "A", email: "a@x.com", colour: "blue", programmes: [], notes: [], targets: { calories: 1, protein: 1, carbs: 1, fat: 1 }, payment: { status: "nope" } }] });
  expect(() => validateWorkspace(w)).toThrow();
});
```

- [ ] **Step 5: Run & commit** — `npm test -- payment` → PASS; `git commit -am "feat(payments): validate payment/signup/default-programme fields"`

---

### Task 3: Signup starts a trial membership

**Files:**
- Modify: `src/signup.ts` (after the `w.clients.push({...})`, before `validateWorkspace(w)`)
- Test: `test/membership-flow.test.ts` (new)

**Interfaces:**
- Consumes: `ensurePayment` from `src/payment.ts`.

- [ ] **Step 1: Write failing integration test** (follow `test/auth.test.ts` style using `cloudflare:test`):

```ts
// test/membership-flow.test.ts
import { describe, it, expect } from "vitest";
import { env } from "cloudflare:test";
import { signupAndGetWorkspace } from "./helpers"; // add a helper if absent; else inline the POST
// Minimal: POST /api/auth/signup then read workspace; assert the new client has payment.status "trial".
```
If `test/helpers.ts` lacks a signup helper, call the worker directly as `auth.test.ts` does and read the workspace via `getWorkspace(env.DB)`.

- [ ] **Step 2: Run, verify fail.**

- [ ] **Step 3: Implement** — in `src/signup.ts` add the import and seed payment on the pushed client:

```ts
import { ensurePayment } from "./payment";
// ...after w.clients.push({... source: "self" });
const newClient = w.clients[w.clients.length - 1];
ensurePayment(newClient, today());
```

- [ ] **Step 4: Run, verify pass.**

- [ ] **Step 5: Commit** — `git commit -am "feat(payments): new signups start a 30-day trial membership"`

---

### Task 4: Access enforcement (server + member lock screen)

**Files:**
- Modify: `src/member.ts` (`memberActions` — block training actions when locked; the GET workspace path in `src/workspace.ts` — expose a `locked` flag for the member)
- Modify: `public/member.js` (render lock screen when `locked`)
- Test: `test/membership-flow.test.ts`

**Interfaces:**
- Consumes: `isLocked` from `src/payment.ts`, `today` from `src/time.ts`.
- Produces: member workspace response includes `locked: boolean` for the signed-in member; locked members get 403 on training actions.

- [ ] **Step 1: Write failing test** — a client with `payment.paidUntil` 20 days ago: member `workout` action returns 403; and the member-scoped workspace read reports `locked: true`.

- [ ] **Step 2: Run, verify fail.**

- [ ] **Step 3: Implement server guard** — at the top of `memberActions` (after loading `w` and resolving the member's client `c`), before mutating:

```ts
import { isLocked } from "./payment";
// ...
if (isLocked(c, today()) && ["workout", "meal", "water", "result", "kudos", "checkin"].includes(action)) {
  throw new APIError("Your membership payment is due — access is paused. Please pay to restore access.", 403);
}
```
And where the member reads their workspace (member-scoped response), add `locked: isLocked(c, today())`.

- [ ] **Step 4: Implement member lock screen** in `public/member.js` — in the top of `render()` (or the page switch), if the member workspace reports `locked`, render a dedicated page instead of the normal routes:

```js
if (data.locked) {
  $("#app").innerHTML = lockScreen();  // a function returning the "Membership payment due" markup
  return;
}
```
`lockScreen()` returns STC-styled markup: heading "Membership payment due", the standing-order box (StrainingC / 00-00-00 / 12345678 / ref = member name from `member().name`), an "I've paid — access is restored once your coach confirms" line, and a sign-out button. Reuse existing `.panel`/`.btn` classes.

- [ ] **Step 5: Run backend test (pass), browser-smoke the lock screen locally, commit** — `git commit -am "feat(payments): lock access for unpaid members (server + member screen)"`

---

### Task 5: Coach Payments tab + Mark paid

**Files:**
- Modify: `public/app.js` (new `payments` route + nav item; mutate `client.payment` and PUT workspace)
- Reference: existing nav/route pattern around `public/app.js:218-258`; existing table/pill helpers.

**Interfaces:**
- Consumes: the coach front-end already saves via `PUT /api/workspace`. Reuse the existing save path (`redraw`/save helper).
- Produces: a "Payments" screen; "Mark paid" advances the client's `payment` client-side (mirror of `markPaid`) then saves.

- [ ] **Step 1: Add a `payments` nav entry** to the coach sidebar nav array (near the `["clients", ...]` list) and the `renderPage` route map (`payments: paymentsPage`).

- [ ] **Step 2: Implement `paymentsPage()`** — a table of `data.clients`: name, a status badge computed from `payment.paidUntil` vs today (reuse the same 0/14-day rule — import/copy a tiny `computeState` mirror, or expose status in the workspace read), the `paidUntil` date, and a **Mark paid** button (`data-action="mark-paid" data-id="<cid>"`).

- [ ] **Step 3: Handle `mark-paid`** in the app's action dispatcher: find the client, apply the same month-extension math as `src/payment.ts markPaid` (status `paid`, `lastPaidAt = today`, `paidUntil = addMonth(max(today, paidUntil))`, clear `lockedAt`), then trigger the existing workspace save. On success it re-renders with the new badge.

- [ ] **Step 4: Verify** — browser-smoke locally: a trial member shows "Trial"; Mark paid → "Paid" with a new date; an overdue/locked member returns to "Paid" and (Task 4) regains access. Add a backend integration assertion in `test/membership-flow.test.ts` that a workspace with a `markPaid`-shaped client validates and persists.

- [ ] **Step 5: Commit** — `git commit -am "feat(payments): coach Payments tab with Mark-paid"`

**Phase 1 is now working, testable software:** payments tracked, access locks/unlocks, no email.

---

## Phase 2 — Guided signup & programme routing

### Task 6: Programme matcher

**Files:**
- Create: `src/programme-match.ts`
- Test: `test/programme-match.test.ts`

**Interfaces:**
- Produces: `pickProgramme(programmes: any[], goal: string, level: string, opts: { defaultId?: string; seed?: number }): string | null` — returns a programme id or null.

Matching: candidates with `signup.goals.includes(goal) && signup.levels.includes(level)` → else `signup.goals.includes(goal)` → else `[defaultId]` if that id exists → else null. When >1 candidate, pick `candidates[seed % candidates.length]` (rotation).

- [ ] **Step 1: Write failing tests**

```ts
// test/programme-match.test.ts
import { describe, it, expect } from "vitest";
import { pickProgramme } from "../src/programme-match";
const P = [
  { id: "a", signup: { goals: ["strength"], levels: ["new"] } },
  { id: "b", signup: { goals: ["strength"], levels: ["new", "returning"] } },
  { id: "c", signup: { goals: ["mobility"], levels: ["new"] } },
  { id: "d" }, // untagged
];
describe("pickProgramme", () => {
  it("matches goal+level", () => {
    expect(pickProgramme(P, "mobility", "new", {})).toBe("c");
  });
  it("rotates across multiple exact matches", () => {
    expect(pickProgramme(P, "strength", "new", { seed: 0 })).toBe("a");
    expect(pickProgramme(P, "strength", "new", { seed: 1 })).toBe("b");
  });
  it("relaxes to goal-only when no level match", () => {
    expect(pickProgramme(P, "strength", "experienced", {})).toBeDefined();
    expect(["a", "b"]).toContain(pickProgramme(P, "strength", "experienced", { seed: 0 }));
  });
  it("falls back to default when no goal match", () => {
    expect(pickProgramme(P, "skills", "new", { defaultId: "d" })).toBe("d");
  });
  it("returns null when nothing matches and no default", () => {
    expect(pickProgramme(P, "skills", "new", {})).toBeNull();
  });
  it("never returns an untagged programme by matching", () => {
    expect(pickProgramme([{ id: "x" }], "strength", "new", {})).toBeNull();
  });
});
```

- [ ] **Step 2: Run, verify fail.**

- [ ] **Step 3: Implement**

```ts
// Pure signup→programme router. Tag-driven; never a hardcoded programme list.
export function pickProgramme(
  programmes: any[],
  goal: string,
  level: string,
  opts: { defaultId?: string; seed?: number } = {},
): string | null {
  const tagged = (programmes || []).filter((p) => p && p.signup && Array.isArray(p.signup.goals));
  const exact = tagged.filter((p) => p.signup.goals.includes(goal) && (p.signup.levels || []).includes(level));
  const goalOnly = tagged.filter((p) => p.signup.goals.includes(goal));
  const pool = exact.length ? exact : goalOnly;
  if (pool.length) {
    const seed = Math.max(0, Math.floor(opts.seed ?? 0));
    return pool[seed % pool.length].id;
  }
  if (opts.defaultId && programmes.some((p) => p.id === opts.defaultId)) return opts.defaultId;
  return null;
}
```

- [ ] **Step 4: Run, verify pass.**

- [ ] **Step 5: Commit** — `git commit -am "feat(signup): tag-based programme matcher"`

---

### Task 7: Signup questionnaire + wiring

**Files:**
- Modify: `public/auth.js` (signup form: add goal + experience inputs)
- Modify: `src/signup.ts` (read `body.goal`/`body.level`, call `pickProgramme`, assign)
- Test: `test/membership-flow.test.ts`

**Interfaces:**
- Consumes: `pickProgramme` (src), the signup `body` gains `goal` and `level` strings.
- Produces: new client's `programmes` = `[pickedId]` (or `[]` if null).

- [ ] **Step 1: Failing test** — POST signup with `goal:"strength", level:"new"` against a workspace that has a tagged programme → the new client's `programmes[0]` equals that programme. (Seed the tagged programme + default via a pre-set workspace in the test.)

- [ ] **Step 2: Run, verify fail.**

- [ ] **Step 3: Server wiring** in `src/signup.ts` — validate inputs and assign before `validateWorkspace`:

```ts
import { pickProgramme } from "./programme-match";
const GOALS = ["strength", "fitness", "mobility", "skills", "starting"];
const LEVELS = ["new", "returning", "experienced"];
const goal = GOALS.includes(body.goal) ? body.goal : "starting";
const level = LEVELS.includes(body.level) ? body.level : "new";
const seed = w.clients.length; // rotation counter
const picked = pickProgramme(w.programmes, goal, level, { defaultId: w.settings.signupDefaultProgramme, seed });
newClient.programmes = picked ? [picked] : [];
```

- [ ] **Step 4: Front-end** — in `public/auth.js` signup form markup, add two `<select>`s (Goal: Build strength/Get fitter/Move better/Skills/Just starting → values `strength|fitness|mobility|skills|starting`; Experience: New/Returning/Experienced → `new|returning|experienced`) and include `goal`/`level` in the signup POST body. Follow the existing form field + submit pattern in that file.

- [ ] **Step 5: Run backend test (pass), browser-smoke signup locally, commit** — `git commit -am "feat(signup): guided goal/experience questions auto-assign a programme"`

---

### Task 8: Coach programme tagging + default starter

**Files:**
- Modify: `public/app.js` (programme add/edit form + a settings control)

**Interfaces:**
- Produces: writes `programme.signup = { goals: [...], levels: [...] }` and `settings.signupDefaultProgramme`.

- [ ] **Step 1: Programme editor tags** — in the programme create/edit form, add two checkbox groups ("Show at signup for" goals; "Level") that read/write `programme.signup.goals` / `.levels`. Follow the form's existing field-collection pattern; persist via the normal workspace save.

- [ ] **Step 2: Default starter setting** — in the coach Settings page, add a `<select>` of all programmes bound to `settings.signupDefaultProgramme` (allow "— none —" = empty string).

- [ ] **Step 3: Verify** — browser-smoke: tag a programme strength/new; set a default; confirm a matching signup lands on the tag and a non-matching one on the default. Confirm `validateWorkspace` accepts the saved shape (Task 2).

- [ ] **Step 4: Commit** — `git commit -am "feat(signup): coach programme tagging + default starter setting"`

**Phase 2 is working, testable software:** signups auto-assign a programme you control.

---

## Phase 3 — Membership emails (dormant)

### Task 9: Export email helpers + membership templates

**Files:**
- Modify: `src/digest.ts` (add `export` to `shell`, `section`, `label`; no behaviour change)
- Create: `src/emails/membership.ts`
- Test: `test/membership-emails.test.ts`

**Interfaces:**
- Consumes: `shell`, `section`, `label` from `digest.ts`; `w.settings` (club, whatsapp), bank config.
- Produces:
  - `renderWelcomeEmail(client, programmeName: string | null, settings: any): string`
  - `renderReminderEmail(client, settings: any): string`
  - `renderLockedEmail(client, settings: any): string`
  - `paymentBox(reference: string): string` (shared standing-order table; account values from a `BANK` const sourced from `settings`/env, not hardcoded account numbers in the committed file — read `settings.bank` if present, else a neutral placeholder).

- [ ] **Step 1: Failing tests** — each renderer returns a string containing: the member's name, `socialtrainingclub.uk`, "£10", and (welcome) the programme name + the `settings.whatsapp` link; locked email contains "paused". Assert no `admin@lghowsonltd` substring appears.

- [ ] **Step 2: Run, verify fail.**

- [ ] **Step 3: Implement** `src/emails/membership.ts` using the approved mockup markup (`docs`/scratch welcome preview) adapted into `shell()` + `section()` sections. Reference = `client.name.toUpperCase()`. Bank values read from `settings.bank` (`{ name, sort, account }`) — the coach sets these in settings; the committed file ships empty defaults.

- [ ] **Step 4: Run, verify pass.**

- [ ] **Step 5: Commit** — `git commit -am "feat(emails): membership welcome/reminder/locked templates"`

---

### Task 10: Gated sending + Reply-To + queue welcome + coach preview

**Files:**
- Modify: `src/digest.ts` (add `maybeSend`; set `reply_to` in the Resend payload)
- Modify: `src/signup.ts` (queue welcome via `ctx.waitUntil` — thread `ctx`/`env` as needed)
- Modify: `src/index.ts` + `src/env.ts` (add `EMAILS_LIVE`, `REPLY_TO` to `Env`; add a coach preview route `GET /api/membership/preview?kind=welcome|reminder|locked&client=<id>`)
- Test: `test/membership-emails.test.ts`

**Interfaces:**
- Produces: `maybeSend(env, to, subject, html, from): Promise<boolean>` — returns false (no fetch) unless `env.RESEND_API_KEY && env.EMAILS_LIVE === "on"`.

- [ ] **Step 1: Failing test** — `maybeSend` with `EMAILS_LIVE` unset makes no network call and returns false (spy on `globalThis.fetch`); with both set it calls Resend with a `reply_to` of `env.REPLY_TO`.

- [ ] **Step 2: Run, verify fail.**

- [ ] **Step 3: Implement** — extract the Resend `fetch` from `sendEmail` into `maybeSend`, add the flag guard and `reply_to: [env.REPLY_TO]` in the JSON body. Queue the welcome in `signup.ts` (only queues; `maybeSend` no-ops while dormant). Add the preview route returning the rendered HTML (coach-authenticated) so the dashboard can show it.

- [ ] **Step 3b: Bring the EXISTING weekly progress email under the same gate** — the member week-in-review + coach digest (`runWeeklyDigest` in `src/digest.ts`) currently guards only on `RESEND_API_KEY`. Route its `sendEmail` calls through `maybeSend` (or add the `EMAILS_LIVE` check to `runWeeklyDigest`'s early return) and set the same `reply_to`. Result: the weekly progress email stays exactly as designed but **also** stays dormant until `EMAILS_LIVE === "on"`, so the whole email suite (welcome · weekly progress · monthly reminder · access-locked) flips on together. Add a test asserting `runWeeklyDigest` sends nothing while `EMAILS_LIVE` is unset even if `RESEND_API_KEY` is set.

- [ ] **Step 4: Run, verify pass.**

- [ ] **Step 5: Commit** — `git commit -am "feat(emails): gated maybeSend + reply-to + welcome queue + coach preview"`

---

### Task 11: Daily membership cron

**Files:**
- Create: `src/membership.ts` (`runMembershipDaily(env)`)
- Modify: `src/index.ts` (`scheduled`: branch by cron, call the weekly digest on Sunday and the daily membership run every day)
- Modify: `wrangler.toml` (`crons = ["0 18 * * SUN", "0 7 * * *"]`)
- Test: `test/membership-flow.test.ts`

**Interfaces:**
- Consumes: `computeState`, `isLocked` (payment.ts), `getWorkspace`/`putWorkspace` (db.ts), `maybeSend` + renderers.
- Produces: `runMembershipDaily(env): Promise<{ reminders: number; locked: number }>`.

Logic per run: load workspace; for each client `ensurePayment`; compute days-past; on due-date and +7 (not already in `remindersSent`) queue a reminder and record the date; at +14 set `status:"locked"`, stamp `lockedAt`, queue the locked email once. Persist once via `putWorkspace` (CAS; retry once on conflict). Emails route through `maybeSend` → dormant.

- [ ] **Step 1: Failing test** — a workspace with a client `paidUntil` = today → after `runMembershipDaily`, that client is `overdue` and `remindersSent` has today; a client 14 days past → `status:"locked"`, `lockedAt` set. (No real email asserted; `maybeSend` is a no-op.)

- [ ] **Step 2: Run, verify fail.**

- [ ] **Step 3: Implement** `runMembershipDaily` + wire `scheduled` to call it daily and the existing digest on Sundays; add the cron to `wrangler.toml`.

- [ ] **Step 4: Run, verify pass.**

- [ ] **Step 5: Commit** — `git commit -am "feat(payments): daily membership cron (reminders + lock), emails dormant"`

**Phase 3 complete:** full lifecycle runs daily; nothing transmits until `RESEND_API_KEY` + `EMAILS_LIVE` are set.

---

## Self-review notes (coverage)

- Spec §Data model → Tasks 1, 2. §Lifecycle/timing → Tasks 1, 11. §Programme selection → Tasks 6, 7, 8. §Components 1-8 → Tasks 1,5,4,7,8,9,10,11. §Config → Tasks 2,10,11 (settings.bank, EMAILS_LIVE, REPLY_TO, signupDefaultProgramme; whatsapp reuses existing `settings.whatsapp`). §Hard constraints (no send) → Global Constraints + Tasks 10,11. §Testing → every task's test step.
- Known follow-ups (not blockers, leave as explicit TODO comments, not silent gaps): coach "Send test" button (preview exists); Google-Sheet export; these are Out-of-scope v1 in the spec.
- Pre-launch (human, documented in README, not a code task): create Resend account, verify domain, `wrangler secret put RESEND_API_KEY`, set `EMAILS_LIVE=on`, set `settings.bank` + `settings.whatsapp` + `REPLY_TO=dean716@gmail.com`.
