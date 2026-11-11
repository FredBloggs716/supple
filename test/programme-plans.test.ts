import { describe, it, expect, beforeEach } from "vitest";
import { req, wipe, cookieFrom, baseWorkspace, sampleClient, setupCoach, memberLogin } from "./helpers";
import { PROGRAMME_PLANS, forPhase, sessionsFor } from "../src/programme-content";

beforeEach(wipe);

// A club with the entry block, one exercise from it, and a member on it.
function club(): any {
  const ws = baseWorkspace();
  const ids = [...new Set(PROGRAMME_PLANS["ap-found"].sessions.flatMap((s) => s.groups.flatMap((g) => g.items.map((i) => i.id))))];
  ws.exercises = ids.map((id) => ({ id, name: id, equipment: "Kit", prescription: "see programme", cues: ["cue"] }));
  const prog = (id: string, name: string) => ({ id, name, description: "d", weeks: 8, frequency: 3, colour: "", exercises: [{ id: ids[0], sets: "2×8" }] });
  ws.programmes = [prog("ap-found", "Foundations & Control"), prog("ap-triphasic", "Triphasic Strength"), prog("ap-power", "Power & Speed")];
  for (const p of ws.programmes) p.signup = { goals: ["strength", "fitness"], levels: ["experienced"] };
  ws.clients = [sampleClient("c1", "member@x.com", "ap-found")];
  return ws;
}

describe("programme plans (content)", () => {
  it("every per-phase list matches its plan's phases, and weeks are contiguous", () => {
    for (const [id, plan] of Object.entries(PROGRAMME_PLANS)) {
      const n = plan.phases.length;
      expect(plan.phases[0].weeks[0], id).toBe(1);
      for (let i = 1; i < n; i++) expect(plan.phases[i].weeks[0], id).toBe(plan.phases[i - 1].weeks[1] + 1);
      for (const s of plan.sessions) {
        expect(s.warmup.length, id).toBeGreaterThan(0);
        expect(s.cooldown.length, id).toBeGreaterThan(0);
        if (Array.isArray(s.finisher)) expect(s.finisher.length, `${id} ${s.name} finisher`).toBe(n);
        const seen = new Set<string>();
        for (const g of s.groups) {
          if (Array.isArray(g.rounds)) expect(g.rounds.length, `${id} ${s.name} ${g.name}`).toBe(n);
          for (const it of g.items) {
            if (Array.isArray(it.rx)) expect(it.rx.length, `${id} ${s.name} ${it.id}`).toBe(n);
            expect(seen.has(it.id), `${id} ${s.name} repeats ${it.id}`).toBe(false);
            seen.add(it.id);
          }
        }
      }
    }
  });

  it("resolves per-phase values and flattens for older screens", () => {
    expect(forPhase(["a", "b", "c"], 1)).toBe("b");
    expect(forPhase(["a", "b"], 9)).toBe("b");
    expect(forPhase("same", 3)).toBe("same");
    const flat = sessionsFor("ap-triphasic")!;
    expect(flat).toHaveLength(3);
    expect(flat[0].exercises[0]).toEqual({ id: "ax-frontsquat", sets: "4 × 5 reps · 5 s down" });
    expect(sessionsFor("nope")).toBeNull();
  });
});

describe("programme plans (api)", () => {
  it("members receive grouped sessions and phases; coach can read the same plans", async () => {
    const coach = await setupCoach(club());
    const member = await memberLogin("c1");
    const ws = await req("/api/workspace", "GET", undefined, member);
    const p = ws.json.workspace.programmes.find((x: any) => x.id === "ap-found");
    expect(p.phases.map((x: any) => x.name)).toEqual(["Groove", "Range", "Load", "Ease"]);
    expect(p.sessions).toHaveLength(3);
    expect(p.sessions[0].groups[0].items[0]).toMatchObject({ id: "ax-gsq", role: "Main" });
    expect(p.sessions[0].warmup.length).toBeGreaterThan(0);

    const plans = await req("/api/programme-plans", "GET", undefined, coach);
    expect(plans.status).toBe(200);
    expect(Object.keys(plans.json.plans)).toContain("ap-triphasic");
    expect(plans.json.plans["ap-triphasic"].phases).toHaveLength(4);
    // The coach's own workspace is untouched, so a save never stores a stale copy.
    const coachWs = await req("/api/workspace", "GET", undefined, coach);
    expect(coachWs.json.workspace.programmes[0].sessions).toBeUndefined();
    expect((await req("/api/programme-plans")).status).toBe(401);
  });
});

describe("per-set logging", () => {
  const log = (extra: any) => ({ action: "workout", programmeId: "ap-found", session: 0, total: 14, ...extra });

  it("stores every set, the unit, readiness, effort and note, with a load × reps summary", async () => {
    await setupCoach(club());
    const m = await memberLogin("c1");
    const r = await req("/api/member/actions", "POST", log({
      key: "k1",
      completed: ["ax-gsq", "ax-splitsquat"],
      entries: [
        { exercise: "ax-gsq", unit: "reps", sets: [{ w: 16, v: 8 }, { w: 20, v: 6 }], junk: "dropped" },
        { exercise: "ax-splitsquat", unit: "sec", sets: [{ w: 0, v: 20 }, { w: 0, v: 25 }] },
      ],
      feel: 2,
      rpe: 7,
      note: "  Knee fine.  ",
    }), m);
    expect(r.status).toBe(200);
    const saved = r.json.workspace.logs[0];
    expect(saved.entries[0]).toEqual({ exercise: "ax-gsq", sets: [{ w: 16, v: 8 }, { w: 20, v: 6 }], unit: "reps", weight: 20, reps: 6 });
    expect(saved.entries[1]).toMatchObject({ unit: "sec", weight: 0, reps: 25 });
    expect(saved).toMatchObject({ feel: 2, rpe: 7, note: "Knee fine.", completedCount: 2, exerciseCount: 14 });
  });

  it("lets a result be corrected the same day and still accepts the old load × reps shape", async () => {
    await setupCoach(club());
    const m = await memberLogin("c1");
    await req("/api/member/actions", "POST", log({ key: "a", completed: ["ax-gsq"], entries: [{ exercise: "ax-gsq", weight: 16, reps: 8 }] }), m);
    const r = await req("/api/member/actions", "POST", log({ key: "b", completed: ["ax-gsq"], entries: [{ exercise: "ax-gsq", unit: "reps", sets: [{ w: 24, v: 8 }] }], rpe: 8 }), m);
    expect(r.json.workspace.logs).toHaveLength(1);
    expect(r.json.workspace.logs[0].entries).toEqual([{ exercise: "ax-gsq", sets: [{ w: 24, v: 8 }], unit: "reps", weight: 24, reps: 8 }]);
    expect(r.json.workspace.logs[0].rpe).toBe(8);
  });

  it("rejects bad sets, units fall back to reps, and effort must be 1–10", async () => {
    await setupCoach(club());
    const m = await memberLogin("c1");
    const bad = (entries: any, extra: any = {}) => req("/api/member/actions", "POST", log({ key: crypto.randomUUID(), completed: ["ax-gsq"], entries, ...extra }), m);
    expect((await bad([{ exercise: "ax-gsq", sets: [{ w: 5000, v: 5 }] }])).status).toBe(400);
    expect((await bad([{ exercise: "ax-gsq", sets: [{ w: 10, v: 0 }] }])).status).toBe(400);
    expect((await bad([{ exercise: "ax-gsq", sets: Array.from({ length: 13 }, () => ({ w: 1, v: 1 })) }])).status).toBe(400);
    expect((await bad([{ exercise: "ax-gsq", sets: [{ w: 10, v: 5 }] }], { rpe: 11 })).status).toBe(400);
    expect((await bad([{ exercise: "ax-gsq", sets: [{ w: 10, v: 5 }] }], { feel: 2.5 })).status).toBe(400);
    const ok = await bad([{ exercise: "ax-gsq", unit: "furlongs", sets: [{ w: 10, v: 5 }] }]);
    expect(ok.status).toBe(200);
    expect(ok.json.workspace.logs[0].entries[0].unit).toBe("reps");
  });
});

describe("sign-up entry gate", () => {
  const form = (goal: string, level: string, email: string) => ({
    name: "New Member", email, password: "member password 12345",
    parq: [false, false, false, false, false, false, false], consent: true, age18: true, goal, level,
  });

  it("starts every self sign-up on the entry block, whatever experience they claim", async () => {
    await setupCoach(club());
    for (const [i, [goal, level]] of [["strength", "experienced"], ["fitness", "experienced"], ["starting", "new"]].entries()) {
      const r = await req("/api/auth/signup", "POST", form(goal, level, `n${i}@x.com`), { headers: { "CF-Connecting-IP": "10.0.0." + i } });
      expect(r.status).toBe(201);
      const ws = await req("/api/workspace", "GET", undefined, { cookie: cookieFrom(r.setCookie) });
      const me = ws.json.workspace.clients[0];
      expect(me.programmes, `${goal}/${level}`).toEqual(["ap-found"]);
      expect(me.goal).toBe({ strength: "Build strength", fitness: "Get fitter", starting: "Just starting out" }[goal]);
    }
  });
});
