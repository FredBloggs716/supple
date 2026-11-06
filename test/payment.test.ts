import { describe, it, expect } from "vitest";
import { ensurePayment, computeState, markPaid, isLocked } from "../src/payment";
import { validateWorkspace } from "../src/validate";
function wsWith(extra: any) {
  return { version: 1, settings: { coach: "C", club: "K", email: "c@x.com", ...extra.settings },
    water: {}, clients: extra.clients ?? [], programmes: extra.programmes ?? [],
    exercises: [], logs: [], measures: [], sessions: [], meals: [], activity: [] };
}
// --- settings.bank validation ---
it("accepts a valid settings.bank object", () => {
  const w = wsWith({ settings: { bank: { name: "X", sort: "00-00-00", account: "12345678" } } });
  expect(() => validateWorkspace(w)).not.toThrow();
});
it("rejects settings.bank with an unexpected key", () => {
  const w = wsWith({ settings: { bank: { name: "X", evil: "y" } } });
  expect(() => validateWorkspace(w)).toThrow();
});
it("rejects settings.bank that is an array", () => {
  const w = wsWith({ settings: { bank: ["x"] } });
  expect(() => validateWorkspace(w)).toThrow();
});

it("accepts a valid payment object", () => {
  const w = wsWith({ clients: [{ id: "c1", name: "A", email: "a@x.com", colour: "blue", programmes: [], notes: [], targets: { calories: 1, protein: 1, carbs: 1, fat: 1 }, payment: { status: "trial", paidUntil: "2026-12-06", remindersSent: [] } }] });
  expect(() => validateWorkspace(w)).not.toThrow();
});
it("rejects a bad payment status", () => {
  const w = wsWith({ clients: [{ id: "c1", name: "A", email: "a@x.com", colour: "blue", programmes: [], notes: [], targets: { calories: 1, protein: 1, carbs: 1, fat: 1 }, payment: { status: "nope" } }] });
  expect(() => validateWorkspace(w)).toThrow();
});

const c = (payment?: any) => ({ id: "c1", payment });

describe("payment state", () => {
  it("ensurePayment seeds a 7-day trial", () => {
    const x = c();
    ensurePayment(x, "2026-11-06");
    expect(x.payment.status).toBe("trial");
    expect(x.payment.paidUntil).toBe("2026-11-13");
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
