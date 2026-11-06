// Daily membership lifecycle cron. Runs every morning (07:00 UTC, wrangler.toml).
// For each client: seeds a payment block if absent, fires a due-date/+7-day
// reminder (at most once per date), and flips to overdue/locked via computeState.
// All emails route through maybeSend — dormant until RESEND_API_KEY + EMAILS_LIVE.
import { Env } from "./env";
import { getWorkspace, putWorkspace } from "./db";
import { ensurePayment, computeState } from "./payment";
import { maybeSend } from "./digest";
import { renderReminderEmail, renderLockedEmail } from "./emails/membership";
import { validateWorkspace } from "./validate";
import { today } from "./time";

function parse(s: string): number {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function daysPast(paidUntil: string, now: string): number {
  return Math.floor((parse(now) - parse(paidUntil)) / 86400000);
}

// Apply lifecycle rules to workspace in-place. Returns counters and the list of
// emails to dispatch (deferred so they fire after a successful putWorkspace).
function applyLifecycle(
  w: any,
  now: string,
): {
  reminders: number;
  locked: number;
  emails: Array<{ to: string; subject: string; html: string }>;
} {
  let reminders = 0;
  let locked = 0;
  const emails: Array<{ to: string; subject: string; html: string }> = [];

  for (const c of w.clients) {
    ensurePayment(c, now);

    const p = c.payment;
    const past = daysPast(p.paidUntil, now);

    // Reminder on exact day 0 or day 7 past due — at most once per date.
    if ((past === 0 || past === 7) && !p.remindersSent.includes(now)) {
      p.remindersSent.push(now);
      reminders++;
      emails.push({
        to: c.email,
        subject: "Your £10 membership payment is due",
        html: renderReminderEmail(c, w.settings),
      });
    }

    // Status: computed from thresholds defined in payment.ts (no duplication).
    const newStatus = computeState(c, now);
    p.status = newStatus;

    // Lock transition: stamp lockedAt and email once, on the first day.
    if (newStatus === "locked" && !p.lockedAt) {
      p.lockedAt = now;
      locked++;
      emails.push({
        to: c.email,
        subject: "Your Social Training Club access is paused",
        html: renderLockedEmail(c, w.settings),
      });
    }
  }

  return { reminders, locked, emails };
}

export async function runMembershipDaily(
  env: Env,
): Promise<{ reminders: number; locked: number }> {
  const now = today();

  // First attempt.
  let { w, revision } = await getWorkspace(env.DB);
  let { reminders, locked, emails } = applyLifecycle(w, now);

  validateWorkspace(w);
  let saved = await putWorkspace(env.DB, JSON.stringify(w), revision);

  if (saved === null) {
    // CAS conflict — retry once with fresh data.
    ({ w, revision } = await getWorkspace(env.DB));
    ({ reminders, locked, emails } = applyLifecycle(w, now));
    validateWorkspace(w);
    // If this also conflicts we surface the error (don't loop indefinitely).
    saved = await putWorkspace(env.DB, JSON.stringify(w), revision);
    if (saved === null) throw new Error("membership-daily: concurrent write conflict; retry later");
  }

  // Dispatch emails best-effort (maybeSend is a no-op unless EMAILS_LIVE="on").
  for (const e of emails) {
    void maybeSend(env, e.to, e.subject, e.html);
  }

  return { reminders, locked };
}
