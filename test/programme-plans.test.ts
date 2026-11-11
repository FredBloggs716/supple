import { describe, it, expect, beforeEach } from "vitest";
import { req, wipe, cookieFrom, baseWorkspace, sampleClient, setupCoach, memberLogin } from "./helpers";
import { PROGRAMME_PLANS, forPhase, buildPlan } from "../src/programme-content";

beforeEach(wipe);

// A club with the entry block, one exercise from it, and a member on it.
function club(): any {
  const ws = baseWorkspace();
  const ids = [...new Set(buildPlan("ap-found", 8, undefined)!.sessions.flatMap((s) => s.exercises.map((e) => e.id)))];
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

  it("resolves per-phase values", () => {
    expect(forPhase(["a", "b", "c"], 1)).toBe("b");
    expect(forPhase(["a", "b"], 9)).toBe("b");
    expect(forPhase("same", 3)).toBe("same");
  });
});

// Older flat list for a programme without a hand-written plan.
const LEGACY = [
  { name: "Session A", exercises: [
    { id: "ax-gsq", sets: "2–3 × 6–8 · 3-1-1-0 · 90 s" },
    { id: "ax-pushup", sets: "2–3 × 6–10 · 2-1-1-0 · 75 s" },
    { id: "ax-deadbug", sets: "2 × 6/side · slow · 45 s" },
  ] },
  { name: "Session B", exercises: [
    { id: "ax-rdl", sets: "3 × 8 · 3-1-1-0 · 90 s" },
    { id: "ax-farmer", sets: "3 × 20–30 m · 60–75 s" },
  ] },
];

describe("week-by-week build", () => {
  const all = (plan: any, w: number) => plan.sessions.map((s: any) => s.groups.flatMap((g: any) => g.items.map((it: any) => it.ids[w])));

  it("resolves every week, never repeats a movement inside a session, and changes week to week", () => {
    const builds: [string, number, any][] = [
      ...Object.keys(PROGRAMME_PLANS).map((id): [string, number, any] => [id, PROGRAMME_PLANS[id].phases.at(-1)!.weeks[1], undefined]),
      ["p0", 8, LEGACY], ["p1", 12, LEGACY], ["p3", 6, LEGACY], ["p2", 6, LEGACY], ["ap-hs1", 8, LEGACY], ["ap-superjoints", 12, LEGACY],
    ];
    for (const [id, weeks, legacy] of builds) {
      const plan = buildPlan(id, weeks, legacy)!;
      expect(plan, id).toBeTruthy();
      expect(plan.phases.at(-1)!.weeks[1], id).toBe(weeks);
      for (const s of plan.sessions) {
        for (const g of s.groups) {
          expect(g.rounds, `${id} ${g.name}`).toHaveLength(weeks);
          for (const it of g.items) {
            expect(it.ids, id).toHaveLength(weeks);
            expect(it.rx, id).toHaveLength(weeks);
          }
        }
        for (let w = 0; w < weeks; w++) {
          const ids = s.groups.flatMap((g) => g.items.map((it) => it.ids[w]));
          expect(new Set(ids).size, `${id} ${s.name} week ${w + 1}`).toBe(ids.length);
        }
        // Something about the session differs between every pair of adjacent weeks.
        const snap = (w: number) => JSON.stringify(s.groups.map((g) => [g.rounds[w], g.items.map((it) => [it.ids[w], it.rx[w]])]));
        if (id !== "ap-superjoints") for (let w = 1; w < weeks; w++) expect(snap(w), `${id} ${s.name} weeks ${w}/${w + 1}`).not.toBe(snap(w - 1));
        // `exercises` covers every movement of every week (used to validate logs).
        const listed = new Set(s.exercises.map((e) => e.id));
        for (let w = 0; w < weeks; w++) for (const g of s.groups) for (const it of g.items) expect(listed.has(it.ids[w])).toBe(true);
      }
    }
  });

  it("keeps main movements in place and rotates the active rest and accessories", () => {
    const plan = buildPlan("p0", 8, LEGACY)!;
    const a = plan.sessions[0];
    const main = a.groups[0].items[0];
    expect(new Set(main.ids)).toEqual(new Set(["ax-gsq"]));
    expect(main.rx[0]).toBe("6 reps · 3 s down, 1 s pause, 1 s up");
    expect(main.rx[2]).toContain("8 reps"); // climbs the range inside the phase
    expect(main.rx[3]).toContain("heavier than last phase"); // then resets heavier
    expect(main.rx[7]).toContain("easy"); // deload week
    expect(a.groups[0].rounds.slice(0, 2)).toEqual([2, 2]);
    expect(Math.max(...a.groups[0].rounds)).toBe(3);
    const rest = a.groups[0].items[1];
    expect(rest.role).toBe("Active rest");
    expect(new Set(rest.ids).size).toBeGreaterThan(3);
    const accessories = a.groups.at(-1)!;
    expect(accessories.name).toBe("Accessories");
    expect(accessories.items.length).toBeGreaterThanOrEqual(3);
    expect(all(plan, 0)[0]).not.toEqual(all(plan, 1)[0]);
    // Metres and seconds interpolate too.
    const carry = plan.sessions[1].groups.find((g) => g.items[0].ids[0] === "ax-farmer")!.items[0];
    expect(carry.rx[0]).toMatch(/^20 m/);
    expect(carry.rx[6]).toMatch(/^30 m/);
  });

  it("returns nothing for a programme with no session content", () => {
    expect(buildPlan("custom-programme", 6, undefined)).toBeNull();
  });
});

describe("programme plans (api)", () => {
  it("members get their own programme week by week; coach reads any one plan", async () => {
    const coach = await setupCoach(club());
    const member = await memberLogin("c1");
    const ws = await req("/api/workspace", "GET", undefined, member);
    const p = ws.json.workspace.programmes.find((x: any) => x.id === "ap-found");
    expect(p.phases.map((x: any) => x.name)).toEqual(["Groove", "Range", "Load", "Ease"]);
    expect(p.sessions).toHaveLength(3);
    const first = p.sessions[0].groups[0].items[0];
    expect(first.role).toBe("Main");
    expect(first.ids).toHaveLength(8);
    expect(new Set(first.ids)).toEqual(new Set(["ax-gsq"]));
    expect(p.sessions[0].warmup.length).toBeGreaterThan(0);
    // Programmes the member is not on arrive without sessions (catalogue only).
    expect(ws.json.workspace.programmes.find((x: any) => x.id === "ap-triphasic").sessions).toBeUndefined();

    const plan = await req("/api/programme-plans?id=ap-triphasic", "GET", undefined, coach);
    expect(plan.status).toBe(200);
    expect(plan.json.plan.phases).toHaveLength(4);
    expect(plan.json.plan.sessions[0].groups[0].rounds.slice(0, 6)).toEqual([4, 4, 4, 4, 4, 3]);
    expect((await req("/api/programme-plans?id=nope", "GET", undefined, coach)).status).toBe(404);
    // The coach's own workspace is untouched, so a save never stores a stale copy.
    const coachWs = await req("/api/workspace", "GET", undefined, coach);
    expect(coachWs.json.workspace.programmes[0].sessions).toBeUndefined();
    expect((await req("/api/programme-plans?id=ap-found")).status).toBe(401);
  });

  it("accepts a log for a movement that only appears in a later week", async () => {
    await setupCoach(club());
    const member = await memberLogin("c1");
    const ws = await req("/api/workspace", "GET", undefined, member);
    const p = ws.json.workspace.programmes.find((x: any) => x.id === "ap-found");
    const rotating = p.sessions[0].groups[0].items.find((it: any) => new Set(it.ids).size > 1);
    const later = rotating.ids.find((id: string) => id !== rotating.ids[0]);
    const r = await req("/api/member/actions", "POST", { key: "late", action: "workout", programmeId: "ap-found", session: 0, total: 14, completed: [later], entries: [{ exercise: later, unit: "reps", sets: [{ w: 0, v: 8 }] }] }, member);
    expect(r.status).toBe(200);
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
