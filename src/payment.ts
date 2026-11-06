// Pure payment state machine. No I/O. Dates are YYYY-MM-DD (Europe/London).
export type PaymentStatus = "trial" | "paid" | "overdue" | "locked";
const LOCK_AFTER_DAYS = 14;
const TRIAL_DAYS = 7;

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
