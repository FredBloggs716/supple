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
