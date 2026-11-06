import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { maybeSend, runWeeklyDigest } from "../src/digest";

// ---- workspace stub (mirrors digest.test.ts pattern) -------------------------
function workspace(): any {
  return {
    version: 1,
    settings: { coach: "Dean", club: "STC", email: "coach@example.com" },
    clients: [
      {
        id: "c1", name: "Heidi Yeoman", email: "heidi@example.com", colour: "", goal: "Strength",
        notes: [], targets: { calories: 2000, protein: 120, carbs: 200, fat: 60 },
        programmes: ["p1"], streak: 3, adherence: 80,
      },
    ],
    programmes: [
      { id: "p1", name: "Express Strength", description: "d", weeks: 4, frequency: 3, colour: "", goal: "Strength",
        exercises: [{ id: "e1", sets: "3x5" }] },
    ],
    exercises: [{ id: "e1", name: "Goblet Squat", equipment: "KB", prescription: "3x5", cues: ["brace"] }],
    logs: [],
    measures: [],
    sessions: [], meals: [], water: {}, activity: [], readNotifications: [], feed: [],
  };
}

// ---- DB stub that returns a simple workspace (for runWeeklyDigest tests) -----
function makeEnv(overrides: Record<string, any> = {}): any {
  return {
    DB: {
      prepare: (sql: string) => ({
        bind: (..._args: any[]) => ({
          first: async () => null,
          all: async () => ({ results: [] }),
          run: async () => ({ success: true }),
        }),
        first: async () => null,
        all: async () => ({ results: [{ data: JSON.stringify(workspace()), revision: 1 }] }),
        run: async () => ({ success: true }),
      }),
    },
    DIGEST_FROM: "STC <noreply@socialtrainingclub.uk>",
    ...overrides,
  };
}

describe("maybeSend — gate", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns false and makes NO fetch call when EMAILS_LIVE is unset (even with API key)", async () => {
    const env = makeEnv({ RESEND_API_KEY: "re_test_key" }); // EMAILS_LIVE absent
    const result = await maybeSend(env, "member@example.com", "Subject", "<p>hello</p>");
    expect(result).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns false and makes NO fetch call when RESEND_API_KEY is unset (even with EMAILS_LIVE=on)", async () => {
    const env = makeEnv({ EMAILS_LIVE: "on" }); // no API key
    const result = await maybeSend(env, "member@example.com", "Subject", "<p>hello</p>");
    expect(result).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("calls Resend and returns true when both RESEND_API_KEY and EMAILS_LIVE=on are set", async () => {
    const env = makeEnv({ RESEND_API_KEY: "re_live_key", EMAILS_LIVE: "on", REPLY_TO: "coach@example.com" });
    const result = await maybeSend(env, "member@example.com", "Subject", "<p>hello</p>");
    expect(result).toBe(true);
    expect(fetchSpy).toHaveBeenCalledOnce();
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    const body = JSON.parse(init.body);
    expect(body.to).toContain("member@example.com");
  });

  it("includes reply_to from env.REPLY_TO in the Resend payload", async () => {
    const env = makeEnv({ RESEND_API_KEY: "re_live_key", EMAILS_LIVE: "on", REPLY_TO: "coach@example.com" });
    await maybeSend(env, "member@example.com", "Subject", "<p>hello</p>");
    const [, init] = fetchSpy.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.reply_to).toEqual(["coach@example.com"]);
  });

  it("omits reply_to when env.REPLY_TO is not set", async () => {
    const env = makeEnv({ RESEND_API_KEY: "re_live_key", EMAILS_LIVE: "on" });
    await maybeSend(env, "member@example.com", "Subject", "<p>hello</p>");
    const [, init] = fetchSpy.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.reply_to).toBeUndefined();
  });
});

describe("runWeeklyDigest — EMAILS_LIVE gate", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends nothing (sent:0) when RESEND_API_KEY set but EMAILS_LIVE is unset", async () => {
    const env = makeEnv({ RESEND_API_KEY: "re_live_key" }); // no EMAILS_LIVE
    const result = await runWeeklyDigest(env);
    expect(result.sent).toBe(0);
    expect(result.skipped).toBeDefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
