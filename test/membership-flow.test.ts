import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { getWorkspace, putWorkspace } from "../src/db";
import { req, wipe, setupCoach, memberLogin, sampleClient, fullWorkspace, baseWorkspace } from "./helpers";

beforeEach(wipe);

// Helper: set up a workspace with a locked client (paidUntil 20 days ago)
async function setupLockedMember() {
  const ws = fullWorkspace();
  // Give c1 a payment block that is 20 days overdue (past the 14-day lock threshold)
  const paidUntil = new Date(Date.now() - 20 * 86400000)
    .toISOString()
    .slice(0, 10);
  ws.clients[0].payment = {
    status: "paid",
    paidUntil,
    lastPaidAt: paidUntil,
    joinedAt: paidUntil,
    remindersSent: [],
    lockedAt: null,
  };
  await setupCoach(ws);
  return memberLogin("c1");
}

describe("locked member: workspace reports locked=true", () => {
  it("GET /api/workspace returns workspace.locked === true for a member 20 days overdue", async () => {
    const { cookie } = await setupLockedMember();
    const res = await req("/api/workspace", "GET", undefined, { cookie });
    expect(res.status).toBe(200);
    expect(res.json.workspace.locked).toBe(true);
  });
});

describe("locked member: training actions return 403", () => {
  it("POST workout action returns 403 for a locked member", async () => {
    const { cookie, csrf } = await setupLockedMember();
    const res = await req(
      "/api/member/actions",
      "POST",
      { action: "workout", key: "test-key-1", programmeId: "p1", completed: ["e1"], total: 1 },
      { cookie, csrf },
    );
    expect(res.status).toBe(403);
    expect(res.json.error).toMatch(/membership payment/i);
  });
});

describe("signup starts a trial membership", () => {
  it("new signup gets payment.status=trial with paidUntil 7 days ahead", async () => {
    await setupCoach();

    const before = new Date();
    const res = await req("/api/auth/signup", "POST", {
      name: "Test Member",
      email: "member@example.com",
      password: "member password 12345",
      parq: [false, false, false, false, false, false, false],
      consent: true,
      age18: true,
    });
    expect(res.status).toBe(201);

    const { w } = await getWorkspace(env.DB);
    const newClient = w.clients.find((c: any) => c.email === "member@example.com");
    expect(newClient).toBeDefined();
    expect(newClient.payment).toBeDefined();
    expect(newClient.payment.status).toBe("trial");
    expect(typeof newClient.payment.paidUntil).toBe("string");
    expect(typeof newClient.payment.joinedAt).toBe("string");
    expect(newClient.payment.lastPaidAt).toBeNull();
    expect(Array.isArray(newClient.payment.remindersSent)).toBe(true);
    expect(newClient.payment.lockedAt).toBeNull();

    // paidUntil should be ~7 days from today
    const paidUntil = new Date(newClient.payment.paidUntil);
    const diffMs = paidUntil.getTime() - before.getTime();
    const diffDays = diffMs / 86400000;
    expect(diffDays).toBeGreaterThanOrEqual(6);
    expect(diffDays).toBeLessThanOrEqual(8);
  });
});

describe("signup questionnaire: auto-assigns programme by goal+level", () => {
  it("POST /api/auth/signup with goal:strength level:new assigns the matching programme", async () => {
    const ws = baseWorkspace();
    // Need an exercise so the programme validates (exercises.length >= 1)
    ws.exercises = [
      { id: "ex1", name: "Press-up", equipment: "Bodyweight", prescription: "3x10", cues: ["keep tight"] },
    ];
    ws.programmes = [
      {
        id: "ap-x",
        name: "X",
        description: "d",
        weeks: 4,
        frequency: 3,
        colour: "",
        exercises: [{ id: "ex1", sets: "3x10" }],
        signup: { goals: ["strength"], levels: ["new"] },
      },
    ];
    await setupCoach(ws);

    const res = await req("/api/auth/signup", "POST", {
      name: "Goal Tester",
      email: "goaltester@example.com",
      password: "member password 12345",
      parq: [false, false, false, false, false, false, false],
      consent: true,
      age18: true,
      goal: "strength",
      level: "new",
    });
    expect(res.status).toBe(201);

    const { w } = await getWorkspace(env.DB);
    const newClient = w.clients.find((c: any) => c.email === "goaltester@example.com");
    expect(newClient).toBeDefined();
    expect(newClient.programmes[0]).toBe("ap-x");
  });
});

describe("coach mark-paid: workspace with mark-paid client persists and validates", () => {
  it("PUT /api/workspace with a markPaid-shaped client returns 200 and persists", async () => {
    const ws = fullWorkspace();
    // Simulate the result of markPaid: status=paid, paidUntil one month ahead, lastPaidAt today
    const today = new Date().toISOString().slice(0, 10);
    const paidUntilDate = new Date(today);
    paidUntilDate.setUTCMonth(paidUntilDate.getUTCMonth() + 1);
    const paidUntil = paidUntilDate.toISOString().slice(0, 10);
    ws.clients[0].payment = {
      status: "paid",
      paidUntil,
      lastPaidAt: today,
      joinedAt: today,
      remindersSent: [],
      lockedAt: null,
    };
    const { cookie, csrf } = await setupCoach(ws);

    // GET to obtain current revision
    const getRes = await req("/api/workspace", "GET", undefined, { cookie });
    expect(getRes.status).toBe(200);
    const revision = getRes.json.revision;

    // PUT the workspace back (unchanged — just validate it round-trips cleanly)
    const putRes = await req(
      "/api/workspace",
      "PUT",
      { workspace: getRes.json.workspace, revision },
      { cookie, csrf },
    );
    expect(putRes.status).toBe(200);

    // Verify the payment block persisted correctly
    const saved = await getWorkspace(env.DB);
    const savedClient = saved.w.clients.find((c: any) => c.id === "c1");
    expect(savedClient?.payment?.status).toBe("paid");
    expect(savedClient?.payment?.paidUntil).toBe(paidUntil);
    expect(savedClient?.payment?.lastPaidAt).toBe(today);
    expect(savedClient?.payment?.lockedAt).toBeNull();
  });
});
