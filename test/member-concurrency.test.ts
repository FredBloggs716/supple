import { describe, it, expect, beforeEach } from "vitest";
import { req, wipe, fullWorkspace, memberLogin, setupCoach } from "./helpers";

beforeEach(wipe);

// The club shares one workspace record guarded by a revision number. Before
// the retry loop, simultaneous saves lost the race and the member was shown
// "Another update arrived. Please try again."
describe("member actions — simultaneous saves", () => {
  it("applies every action when several land at the same moment", async () => {
    await setupCoach(fullWorkspace());
    const m1 = await memberLogin("c1");
    const m2 = await memberLogin("c2");
    const meal = (key: string) => ({ key, action: "meal", name: "Meal " + key, type: "Meal", calories: 100, protein: 10, carbs: 10, fat: 1 });
    const results = await Promise.all([
      req("/api/member/actions", "POST", meal("a1"), m1),
      req("/api/member/actions", "POST", meal("a2"), m1),
      req("/api/member/actions", "POST", { key: "w1", action: "water" }, m1),
      req("/api/member/actions", "POST", meal("b1"), m2),
      req("/api/member/actions", "POST", { key: "w2", action: "water" }, m2),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);

    const one = await req("/api/workspace", "GET", undefined, m1);
    expect(one.json.workspace.meals.map((x: any) => x.name).sort()).toEqual(["Meal a1", "Meal a2"]);
    expect(Object.values(one.json.workspace.water)[0]).toBe(1);
    const two = await req("/api/workspace", "GET", undefined, m2);
    // c2 starts with one meal in the fixture.
    expect(two.json.workspace.meals.map((x: any) => x.name)).toContain("Meal b1");
    expect(Object.values(two.json.workspace.water)[0]).toBe(1);
  });
});
