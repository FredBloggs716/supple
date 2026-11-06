// Tests for runMembershipDaily — daily cron lifecycle (reminders + lock).
// Uses the real D1 database via cloudflare:test; maybeSend is dormant (no
// RESEND_API_KEY / EMAILS_LIVE), so we assert state only — no email assertions.
import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { getWorkspace, putWorkspace } from "../src/db";
import { wipe, setupCoach, fullWorkspace, baseWorkspace } from "./helpers";
import { runMembershipDaily } from "../src/membership";

beforeEach(wipe);

// Build a workspace with one client whose paidUntil is `daysAgo` days in the past.
async function setupClientWithPayment(daysAgo: number, remindersSent: string[] = []) {
  const ws = fullWorkspace();
  const paidUntil = new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);
  ws.clients[0].payment = {
    status: "paid",
    paidUntil,
    lastPaidAt: paidUntil,
    joinedAt: paidUntil,
    remindersSent,
    lockedAt: null,
  };
  await setupCoach(ws);
}

describe("runMembershipDaily — overdue reminder on day 0", () => {
  it("client with paidUntil=today gets status:overdue and today added to remindersSent", async () => {
    await setupClientWithPayment(0);

    const result = await runMembershipDaily(env as any);

    const { w } = await getWorkspace(env.DB);
    const c = w.clients.find((x: any) => x.id === "c1");
    expect(c.payment.status).toBe("overdue");
    expect(Array.isArray(c.payment.remindersSent)).toBe(true);
    expect(c.payment.remindersSent.length).toBeGreaterThan(0);
    expect(result.reminders).toBeGreaterThanOrEqual(1);
  });
});

describe("runMembershipDaily — overdue reminder on day 7", () => {
  it("client 7 days past paidUntil gets status:overdue and today added to remindersSent", async () => {
    await setupClientWithPayment(7);

    const result = await runMembershipDaily(env as any);

    const { w } = await getWorkspace(env.DB);
    const c = w.clients.find((x: any) => x.id === "c1");
    expect(c.payment.status).toBe("overdue");
    expect(Array.isArray(c.payment.remindersSent)).toBe(true);
    expect(c.payment.remindersSent.length).toBeGreaterThan(0);
    expect(result.reminders).toBeGreaterThanOrEqual(1);
  });
});

describe("runMembershipDaily — no duplicate reminder", () => {
  it("reminder on day 0 not sent again when already in remindersSent for today", async () => {
    const today = new Date().toISOString().slice(0, 10);
    await setupClientWithPayment(0, [today]);

    const result = await runMembershipDaily(env as any);

    // reminders should be 0 — already recorded today
    expect(result.reminders).toBe(0);
  });
});

describe("runMembershipDaily — locked at 14 days past due", () => {
  it("client 14 days past paidUntil gets status:locked and lockedAt stamped", async () => {
    await setupClientWithPayment(14);

    const result = await runMembershipDaily(env as any);

    const { w } = await getWorkspace(env.DB);
    const c = w.clients.find((x: any) => x.id === "c1");
    expect(c.payment.status).toBe("locked");
    expect(typeof c.payment.lockedAt).toBe("string");
    expect(result.locked).toBeGreaterThanOrEqual(1);
  });
});

describe("runMembershipDaily — locked email sent only on transition", () => {
  it("client already locked (lockedAt already set) does not increment locked count", async () => {
    const ws = fullWorkspace();
    const paidUntil = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
    const lockedAt = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
    ws.clients[0].payment = {
      status: "locked",
      paidUntil,
      lastPaidAt: paidUntil,
      joinedAt: paidUntil,
      remindersSent: [],
      lockedAt,
    };
    await setupCoach(ws);

    const result = await runMembershipDaily(env as any);

    // Already locked — no new lock transition
    expect(result.locked).toBe(0);
  });
});

describe("runMembershipDaily — still-paid client untouched", () => {
  it("client with paidUntil in the future stays paid, no reminder", async () => {
    const ws = fullWorkspace();
    const paidUntil = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);
    ws.clients[0].payment = {
      status: "paid",
      paidUntil,
      lastPaidAt: paidUntil,
      joinedAt: paidUntil,
      remindersSent: [],
      lockedAt: null,
    };
    await setupCoach(ws);

    const result = await runMembershipDaily(env as any);

    const { w } = await getWorkspace(env.DB);
    const c = w.clients.find((x: any) => x.id === "c1");
    expect(c.payment.status).toBe("paid");
    expect(result.reminders).toBe(0);
    expect(result.locked).toBe(0);
  });
});
