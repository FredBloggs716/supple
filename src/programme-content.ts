// Ascent session plans — the single source of truth for what members train.
//
// Built on the pyramid methodology (v6): every session is warm-up → groups →
// cooldown. A group pairs a main movement with lower-cost work for a different
// quality, so the varied work IS the rest; groups run for several rounds.
// Prescriptions are week-aware: each plan has phases, and an item's `rx` (and a
// group's `rounds`) may be a list with one value per phase.
//
// Shapes:
//   rx      what to do in ONE round of the group ("8 reps · 3 s down")
//   rounds  how many times the group is run (number, or one per phase)
//   role    why the movement is there (main / active rest / hold / mobility …)

export type PerPhase<T> = T | T[];
export interface PlanItem { id: string; role: string; rx: PerPhase<string> }
export interface PlanGroup { name: string; rounds: PerPhase<number>; rest: string; items: PlanItem[] }
export interface PlanSession {
  name: string;
  focus: string;
  warmup: string[];
  groups: PlanGroup[];
  finisher?: PerPhase<string>;
  cooldown: string[];
}
export interface PlanPhase { name: string; weeks: [number, number]; cue: string; effort: string }
export interface ProgrammePlan { phases: PlanPhase[]; next: string; sessions: PlanSession[] }

const I = (id: string, role: string, rx: PerPhase<string>): PlanItem => ({ id: "ax-" + id, role, rx });
const G = (name: string, rounds: PerPhase<number>, rest: string, ...items: PlanItem[]): PlanGroup => ({ name, rounds, rest, items });
const P = (name: string, from: number, to: number, cue: string, effort: string): PlanPhase => ({ name, weeks: [from, to], cue, effort });

const WARM_GENERAL = [
  "Easy bike, row or brisk walk · 5 min",
  "Hip and shoulder CARs · 3 slow circles each way",
  "90/90 hip switches · 8 each side",
  "Knee-to-wall ankle rocks · 10 each side",
];
const WARM_STRENGTH = [
  "Easy bike or row · 5 min, finish breathing through the nose",
  "Hip and shoulder CARs · 3 slow circles each way",
  "Deep squat hold · 45 s, pry gently",
  "Two build-up sets of your first lift · half, then three-quarters of today's load",
];
const WARM_SPEED = [
  "Easy jog or skip · 5 min",
  "Hip CARs and leg swings · 8 each side",
  "A-march into A-skip · 2 × 15 m",
  "Two build-up runs · 20 m at 60%, then 80%",
];
const COOL_GENERAL = [
  "90/90 breathing · 2 min, long exhales",
  "Deep squat hold · 60 s",
  "Couch stretch · 45 s each side",
];
const COOL_STRENGTH = [
  "Easy walk · 3 min, nasal breathing",
  "Pigeon stretch · 60 s each side",
  "Thread the needle · 6 each side",
];

export const PROGRAMME_PLANS: Record<string, ProgrammePlan> = {
  // ---------------------------------------------------------------- Level 1–2
  "ap-found": {
    next: "Platform · Strength-Endurance, or Tendon Rebuild if your knees or Achilles need it",
    phases: [
      P("Groove", 1, 3, "Learn the positions. Slow and exact beats heavy.", "Effort 5–6 out of 10. Every rep looks the same."),
      P("Range", 4, 6, "Same movements, deeper range and longer holds.", "Effort 6–7. Add a round before you add load."),
      P("Load", 7, 7, "Add a little load to the main movements only.", "Effort 7. Stop two reps before form changes."),
      P("Ease", 8, 8, "Deload. Fewer rounds, crisp reps, then retest how you move.", "Effort 5. Leave feeling better than you arrived."),
    ],
    sessions: [
      {
        name: "Session A — Squat and trunk",
        focus: "Own the squat, brace the trunk, wake up the ankles.",
        warmup: WARM_GENERAL,
        groups: [
          G("Squat and brace", [2, 3, 3, 2], "60 s between rounds",
            I("gsq", "Main", ["8 reps · 3 s down", "8 reps · 3 s down, 2 s pause", "6–8 reps · add load", "6 reps · easy"]),
            I("deadbug", "Active rest", "8 each side · slow exhale"),
            I("splitsquat", "Hold", ["20 s each side", "30 s each side", "30 s each side", "20 s each side"]),
            I("anklerock", "Mobility", "10 each side")),
          G("Hinge and shoulder", [2, 3, 3, 2], "60 s between rounds",
            I("kbdl", "Main", ["8 reps", "10 reps", "8 reps · heavier bell", "6 reps · easy"]),
            I("scappush", "Active rest", "10 reps · slow and full"),
            I("hambridge", "Tissue", ["10 reps", "10 reps · 2 s squeeze", "12 reps", "8 reps"]),
            I("hipcars", "Mobility", "3 each way")),
          G("Push, pull, carry", [2, 3, 3, 2], "60 s between rounds",
            I("pushup", "Main", ["6–10 reps · raise the hands if needed", "8–12 reps", "8–12 reps · 3 s down", "6 reps"]),
            I("invrow", "Main", ["8 reps", "10 reps", "10 reps · 2 s squeeze", "6 reps"]),
            I("suitcase", "Carry", ["20 m each side", "25 m each side", "25 m each side · heavier", "20 m each side"])),
          G("Knee, calf and core", 2, "45 s between rounds",
            I("stepdown", "Knee", ["6 each side · 3 s down", "8 each side · 3 s down", "8 each side", "5 each side"]),
            I("calfraise", "Calf", ["12 reps · 2 s up, 2 s down", "15 reps", "12 reps · add load", "10 reps"]),
            I("hollow", "Core", ["20 s", "25 s", "30 s", "15 s"])),
        ],
        cooldown: COOL_GENERAL,
      },
      {
        name: "Session B — Hinge and pull",
        focus: "Load the hamstrings, control the shoulder blades, carry tall.",
        warmup: WARM_GENERAL,
        groups: [
          G("Hinge and single leg", [2, 3, 3, 2], "60 s between rounds",
            I("rdl", "Main", ["8 reps light · 3 s down", "8 reps · 3 s down", "8 reps · add load", "6 reps · easy"]),
            I("wallslide", "Active rest", "8 reps · ribs down"),
            I("revlunge", "Single leg", ["6 each side", "8 each side", "8 each side · add load", "5 each side"]),
            I("ninety", "Mobility", "6 each side · slow")),
          G("Pull and press", [2, 3, 3, 2], "60 s between rounds",
            I("dbrow", "Main", ["8 each side", "10 each side", "8 each side · heavier", "6 each side"]),
            I("shouldercars", "Active rest", "3 each way"),
            I("kbpress", "Main", ["6 each side", "8 each side", "8 each side", "5 each side"]),
            I("sideplank", "Hold", ["20 s each side", "25 s each side", "30 s each side", "15 s each side"])),
          G("Step and stabilise", 2, "60 s between rounds",
            I("stepup", "Lower", ["8 each side", "10 each side", "10 each side · add load", "6 each side"]),
            I("pallof", "Anti-rotation", "8 each side · 2 s hold"),
            I("tibraise", "Ankle", "15 reps")),
          G("Carry and hang out", 2, "45 s between rounds",
            I("farmer", "Carry", ["30 m", "40 m", "40 m · heavier", "30 m"]),
            I("bearcrawl", "Crawl", ["10 m · slow", "15 m · slow", "15 m · slow", "10 m"]),
            I("deepsquat", "Hold", "30 s · breathe")),
        ],
        cooldown: COOL_GENERAL,
      },
      {
        name: "Session C — Range and integration",
        focus: "Use the range you have built. Pause, reach and control.",
        warmup: WARM_GENERAL,
        groups: [
          G("Pause squat and side-to-side", [2, 3, 3, 2], "60 s between rounds",
            I("gsq", "Main", ["6 reps · 3 s pause at the bottom", "6 reps · 4 s pause", "6 reps · pause, add load", "5 reps · easy"]),
            I("catcow", "Active rest", "6 each side"),
            I("cossack", "Range", ["5 each side", "6 each side · 3 s down", "6 each side · 3 s down", "4 each side"]),
            I("hipcars", "Mobility", "3 each way")),
          G("Push and reach", [2, 3, 3, 2], "60 s between rounds",
            I("pushup", "Main", ["6–8 reps · 2 s pause at the bottom", "8–10 reps · 2 s pause", "8–10 reps", "5 reps"]),
            I("invrow", "Main", ["8 reps · full reach", "10 reps · full reach", "10 reps · feet higher", "6 reps"]),
            I("scappush", "Active rest", "8 reps")),
          G("Hamstring and lateral", 2, "60 s between rounds",
            I("slrdl", "Balance", ["6 each side · hand on a wall", "6 each side", "8 each side · light bell", "5 each side"]),
            I("latlunge", "Frontal", ["6 each side", "8 each side", "8 each side · goblet", "5 each side"]),
            I("copenhagen", "Adductor", ["10 s each side · knee down", "15 s each side", "20 s each side", "10 s each side"])),
          G("Carry and line", 2, "45 s between rounds",
            I("suitcase", "Carry", ["25 m each side", "30 m each side", "30 m each side · heavier", "20 m each side"]),
            I("hollow", "Core", ["20 s", "25 s", "30 s", "15 s"]),
            I("calfraise", "Calf", ["12 reps", "15 reps", "15 reps", "10 reps"])),
        ],
        cooldown: COOL_GENERAL,
      },
    ],
  },

  // ------------------------------------------------------------------ Level 3
  "ap-tendon": {
    next: "Platform · Strength-Endurance",
    phases: [
      P("Isometric", 1, 2, "Hold strong positions. Firm, steady, no bouncing.", "Effort 6–7. Mild awareness is fine; pain that lingers next morning means drop a round."),
      P("Slow strength", 3, 5, "Heavy and slow: 3 s down, 1 s pause, 1 s up.", "Effort 7. Add load when the last round still moves slowly and cleanly."),
      P("Eccentric", 6, 8, "Bias the lowering: 5 s down. Low hops only if pain-free.", "Effort 7–8. Judge the load by how you feel the next morning."),
    ],
    sessions: [
      {
        name: "Session A — Knee and calf",
        focus: "Patellar tendon and Achilles capacity.",
        warmup: WARM_GENERAL,
        groups: [
          G("Knee tendon", [3, 3, 4], "75 s between rounds",
            I("span", "Main", ["30 s hold", "40 s hold", "45 s hold"]),
            I("tibraise", "Active rest", "15 reps"),
            I("stepdown", "Knee control", ["6 each side · 3 s down", "8 each side · 3 s down", "8 each side · 5 s down"])),
          G("Calf and Achilles", [3, 3, 4], "75 s between rounds",
            I("calfraise", "Main", ["30 s hold at the top, each side", "10 reps · 3 s down, 1 s pause · add load", "8 each side · 5 s down, single leg"]),
            I("deadbug", "Active rest", "8 each side"),
            I("wallsit", "Hold", ["30 s", "40 s", "45 s"])),
          G("Single leg", 2, "60 s between rounds",
            I("bss", "Lower", ["6 each side · bodyweight", "6 each side · 3 s down, add load", "6 each side · 5 s down"]),
            I("pallof", "Anti-rotation", "8 each side · 2 s hold"),
            I("peterson", "Knee", ["8 each side", "10 each side", "10 each side"])),
          G("Carry and settle", 2, "45 s between rounds",
            I("farmer", "Carry", ["30 m · heavy and tall", "40 m", "40 m · heavier"]),
            I("pogo", "Elastic", ["Skip this — walk 30 s", "Skip this — walk 30 s", "10 low hops · only if pain-free"])),
        ],
        cooldown: COOL_GENERAL,
      },
      {
        name: "Session B — Hamstring and groin",
        focus: "Posterior chain and adductor resilience.",
        warmup: WARM_GENERAL,
        groups: [
          G("Hinge", [3, 3, 4], "90 s between rounds",
            I("rdl", "Main", ["6 reps · 3 s down, 3 s pause at mid-shin", "6–8 reps · 3 s down · add load", "6 reps · 5 s down"]),
            I("ninety", "Active rest", "6 each side · slow")),
          G("Hamstring", [2, 3, 3], "75 s between rounds",
            I("hambridge", "Main", ["25 s hold · long lever", "8 each side · single leg", "8 each side · 3 s down"]),
            I("slidercurl", "Eccentric", ["5 reps · both legs, 3 s out", "6 reps · 4 s out", "6 reps · 5 s out"]),
            I("sideplank", "Hold", "25 s each side")),
          G("Adductor and lateral", [2, 3, 3], "60 s between rounds",
            I("copenhagen", "Main", ["15 s each side", "20 s each side", "25 s each side"]),
            I("latlunge", "Frontal", ["6 each side", "8 each side · goblet", "8 each side · 3 s down"]),
            I("hipairplane", "Hip control", ["4 each side · hand on a wall", "5 each side", "5 each side"])),
          G("Trunk and carry", 2, "45 s between rounds",
            I("suitcase", "Carry", ["25 m each side", "30 m each side", "30 m each side · heavier"]),
            I("backext", "Posterior chain", ["10 reps", "12 reps · 2 s hold at the top", "12 reps"])),
        ],
        cooldown: COOL_GENERAL,
      },
      {
        name: "Session C — Strength integration",
        focus: "Put the tissue work into whole-body strength.",
        warmup: WARM_STRENGTH,
        groups: [
          G("Squat", [3, 3, 4], "90 s between rounds",
            I("gsq", "Main", ["6 reps · 3 s down, 3 s pause", "6 reps · 3 s down · add load", "5 reps · 5 s down"]),
            I("shouldercars", "Active rest", "3 each way")),
          G("Hip and step", [2, 3, 3], "75 s between rounds",
            I("ht", "Main", ["10 reps · 2 s squeeze", "8 reps · add load", "8 reps · 3 s down"]),
            I("stepup", "Single leg", ["8 each side", "8 each side · add load", "8 each side · 3 s down"]),
            I("tibraise", "Ankle", "15–20 reps")),
          G("Push and pull", [2, 3, 3], "60 s between rounds",
            I("pushup", "Main", ["8–10 reps", "10–12 reps", "8 reps · 5 s down"]),
            I("invrow", "Main", ["8–10 reps", "10–12 reps", "8 reps · 5 s down"]),
            I("hollow", "Core", "25 s")),
          G("Calf top-up", 2, "45 s between rounds",
            I("calfraise", "Calf", ["12 reps · bent knee", "12 reps · bent knee, add load", "10 reps · bent knee, 5 s down"]),
            I("bearcrawl", "Crawl", "15 m · slow, flat back")),
        ],
        cooldown: COOL_GENERAL,
      },
    ],
  },

  // ------------------------------------------------------------------ Level 4
  "ap-platform": {
    next: "Triphasic Strength, or Kettlebell Strong",
    phases: [
      P("Density", 1, 2, "Keep moving. The change of exercise is your rest.", "Effort 6–7. Breathing hard, shape perfect."),
      P("Load", 3, 4, "Same rounds, heavier bell or harder variation.", "Effort 7–8. If form slips, drop the load before the rounds."),
      P("Push", 5, 5, "One extra round on every group. This is the hard week.", "Effort 8. Earn it with clean reps."),
      P("Deload", 6, 6, "Two easy rounds. Arrive fresh for your next block.", "Effort 5–6."),
    ],
    sessions: [
      {
        name: "Session A — Hinge and push",
        focus: "Kettlebell engine with full-range strength.",
        warmup: WARM_GENERAL,
        groups: [
          G("Hinge and midline", [3, 3, 4, 2], "45 s between rounds",
            I("swing", "Main", ["15 reps · crisp hip snap", "15 reps · heavier bell", "20 reps", "12 reps"]),
            I("deadbug", "Active rest", "8 each side"),
            I("gsq", "Lower", ["12 reps · full range", "10 reps · heavier", "12 reps · heavier", "8 reps"]),
            I("shouldercars", "Mobility", "3 each way")),
          G("Push and hip", [3, 3, 4, 2], "45 s between rounds",
            I("pushup", "Main", ["10–15 reps", "12–15 reps · feet raised if easy", "15 reps", "8 reps"]),
            I("splitsquat", "Hold", ["20 s each side", "30 s each side · loaded", "30 s each side · loaded", "20 s each side"]),
            I("rdl", "Hinge", ["12 reps · kettlebell", "10 reps · heavier", "12 reps · heavier", "8 reps"]),
            I("hipcars", "Mobility", "3 each way")),
          G("Pull and carry", [3, 3, 4, 2], "45 s between rounds",
            I("invrow", "Main", ["10–12 reps · full reach", "12 reps · feet raised", "12–15 reps", "8 reps"]),
            I("suitcase", "Carry", ["25 m each side", "25 m each side · heavier", "30 m each side", "20 m each side"]),
            I("stepup", "Lower", ["10 each side", "10 each side · loaded", "12 each side · loaded", "8 each side"]),
            I("tibraise", "Ankle", "20 reps")),
        ],
        finisher: ["8 min steady: 10 swings, 20 m bear crawl, repeat", "10 min steady: 10 swings, 20 m bear crawl, repeat", "12 min steady: 12 swings, 20 m bear crawl, repeat", "No finisher this week"],
        cooldown: COOL_GENERAL,
      },
      {
        name: "Session B — Squat and pull",
        focus: "Leg endurance, strong back, stable trunk.",
        warmup: WARM_GENERAL,
        groups: [
          G("Squat and trunk", [3, 3, 4, 2], "45 s between rounds",
            I("gsq", "Main", ["15 reps · full range", "12 reps · heavier", "15 reps · heavier", "10 reps"]),
            I("pallof", "Active rest", "8 each side · 2 s hold"),
            I("walklunge", "Lower", ["10 each side", "10 each side · loaded", "12 each side · loaded", "8 each side"]),
            I("ninety", "Mobility", "6 each side")),
          G("Pull and press", [3, 3, 4, 2], "45 s between rounds",
            I("dbrow", "Main", ["12 each side", "10 each side · heavier", "12 each side · heavier", "8 each side"]),
            I("kbpress", "Main", ["8 each side", "8 each side · heavier", "10 each side", "6 each side"]),
            I("sideplank", "Hold", ["25 s each side", "30 s each side", "35 s each side", "20 s each side"]),
            I("wallslide", "Mobility", "8 reps")),
          G("Posterior chain and carry", [3, 3, 4, 2], "45 s between rounds",
            I("ht", "Main", ["15 reps", "12 reps · heavier", "15 reps · heavier", "10 reps"]),
            I("farmer", "Carry", ["40 m", "40 m · heavier", "50 m", "30 m"]),
            I("calfraise", "Calf", ["15 reps", "15 reps · loaded", "20 reps", "12 reps"]),
            I("hollow", "Core", ["25 s", "30 s", "35 s", "20 s"])),
        ],
        finisher: ["Every minute for 8 min: 12 goblet squats on the odd, 30 m carry on the even", "Every minute for 10 min: 12 goblet squats on the odd, 30 m carry on the even", "Every minute for 12 min: 15 goblet squats on the odd, 40 m carry on the even", "No finisher this week"],
        cooldown: COOL_GENERAL,
      },
      {
        name: "Session C — Mixed circuit",
        focus: "Whole-body work capacity. Measured, not chaotic.",
        warmup: WARM_GENERAL,
        groups: [
          G("Power and brace", [3, 3, 4, 2], "45 s between rounds",
            I("kbcp", "Main", ["5 each side", "5 each side · heavier", "6 each side", "4 each side"]),
            I("bearcrawl", "Active rest", ["15 m", "20 m", "20 m", "10 m"]),
            I("revlunge", "Lower", ["10 each side", "10 each side · loaded", "12 each side · loaded", "8 each side"]),
            I("catcow", "Mobility", "6 each side")),
          G("Engine", [3, 3, 4, 2], "60 s between rounds",
            I("rowerg", "Main", ["250 m · strong, not flat out", "300 m", "300 m · faster", "200 m · easy"]),
            I("pushup", "Upper", ["10 reps", "12 reps", "15 reps", "8 reps"]),
            I("invrow", "Upper", ["10 reps", "12 reps", "12 reps", "8 reps"]),
            I("deadbug", "Core", "8 each side")),
          G("Legs and carry", [3, 3, 4, 2], "45 s between rounds",
            I("swing", "Main", ["15 reps", "15 reps · heavier bell", "20 reps", "12 reps"]),
            I("latlunge", "Frontal", ["8 each side", "8 each side · goblet", "10 each side · goblet", "6 each side"]),
            I("frontcarry", "Carry", ["25 m", "25 m · heavier", "30 m", "20 m"])),
        ],
        finisher: ["Easy bike or walk · 8 min, nasal breathing", "Easy bike or walk · 8 min, nasal breathing", "Easy bike or walk · 10 min, nasal breathing", "Easy walk · 5 min"],
        cooldown: COOL_GENERAL,
      },
    ],
  },

  // ------------------------------------------------------------------ Level 5
  "ap-triphasic": {
    next: "Power & Speed",
    phases: [
      P("Eccentric", 1, 2, "Main lifts: 5 seconds down, then stand up normally.", "Effort 7. Lighter than you expect — the lowering is the work."),
      P("Isometric", 3, 4, "Main lifts: 3-second dead-stop pause at the bottom.", "Effort 7–8. Nudge the load up from the eccentric weeks."),
      P("Explosive", 5, 5, "Main lifts: controlled down, as fast as possible up.", "Effort 8. Stop the set when the bar slows."),
      P("Express", 6, 6, "Three crisp sets on the main lifts, then test what you have built.", "Effort 8. Fast, clean, done. No grinding."),
    ],
    sessions: [
      {
        name: "Session A — Squat",
        focus: "Lower-body force through the tempo wave.",
        warmup: WARM_STRENGTH,
        groups: [
          G("Main lift — squat", [4, 4, 4, 3], "2–3 min between rounds",
            I("frontsquat", "Main", ["5 reps · 5 s down", "5 reps · 3 s pause at the bottom", "4 reps · fast up", "4 reps · fast up"]),
            I("shouldercars", "Active rest", "3 each way while you recover")),
          G("Hinge and tendon", 3, "90 s between rounds",
            I("rdl", "Main", ["6 reps · 5 s down", "6 reps · 3 s pause at mid-shin", "6 reps · fast up", "6 reps · fast up"]),
            I("calfraise", "Tendon", ["10 reps · 5 s down", "30 s hold at the top", "12 reps · fast up, slow down", "12 reps · fast up, slow down"])),
          G("Single leg and trunk", 3, "75 s between rounds",
            I("bss", "Lower", ["6 each side · 4 s down", "6 each side · 2 s pause", "5 each side · fast up", "5 each side · fast up"]),
            I("pallof", "Anti-rotation", "8 each side · 2 s hold"),
            I("copenhagen", "Adductor", ["15 s each side", "20 s each side", "20 s each side", "20 s each side"])),
          G("Kettlebell power", [3, 4, 5, 5], "60 s between rounds",
            I("swing", "Power", "10 reps · maximum snap"),
            I("deadbug", "Active rest", "6 each side")),
        ],
        cooldown: COOL_STRENGTH,
      },
      {
        name: "Session B — Press and pull",
        focus: "Upper-body force through the tempo wave.",
        warmup: WARM_STRENGTH,
        groups: [
          G("Main lift — press", [4, 4, 4, 3], "2–3 min between rounds",
            I("bench", "Main", ["5 reps · 5 s down", "5 reps · 3 s pause on the chest", "4 reps · fast up", "4 reps · fast up"]),
            I("hipcars", "Active rest", "3 each way while you recover")),
          G("Main pull", [4, 4, 4, 3], "2 min between rounds",
            I("pullup", "Main", ["5 reps · 5 s down", "5 reps · 3 s hold at the top", "5 reps · fast up · add load if you can", "5 reps · fast up · add load if you can"]),
            I("scappush", "Active rest", "8 reps")),
          G("Shoulder strength", 3, "75 s between rounds",
            I("kbpress", "Upper", ["6 each side · 4 s down", "6 each side · 2 s pause at the rack", "5 each side · fast up", "5 each side · fast up"]),
            I("csrow", "Upper", ["8 reps · 4 s down", "8 reps · 3 s squeeze", "8 reps · fast up", "8 reps · fast up"]),
            I("sideplank", "Hold", "30 s each side")),
          G("Carry and trunk", 3, "60 s between rounds",
            I("farmer", "Carry", ["40 m · heavy", "40 m · heavier", "30 m · heaviest clean carry", "30 m · heaviest clean carry"]),
            I("hlr", "Core", ["6 reps · 3 s down", "8 reps", "8 reps", "8 reps"])),
        ],
        cooldown: COOL_STRENGTH,
      },
      {
        name: "Session C — Hinge",
        focus: "Posterior-chain force and whole-body tension.",
        warmup: WARM_STRENGTH,
        groups: [
          G("Main lift — deadlift", [4, 4, 4, 3], "2–3 min between rounds",
            I("tbdl", "Main", ["4 reps · 5 s down", "4 reps · 3 s pause just off the floor", "3 reps · fast up", "3 reps · fast up"]),
            I("shouldercars", "Active rest", "3 each way while you recover")),
          G("Squat and hamstring", 3, "90 s between rounds",
            I("gsq", "Lower", ["6 reps · 5 s down", "6 reps · 3 s pause", "6 reps · fast up", "6 reps · fast up"]),
            I("nordic", "Hamstring", ["4 reps · as slow as you can", "5 reps · as slow as you can", "5 reps · as slow as you can", "5 reps · as slow as you can"])),
          G("Row and press", 3, "75 s between rounds",
            I("row", "Upper", ["6 reps · 4 s down", "6 reps · 3 s squeeze", "6 reps · fast up", "6 reps · fast up"]),
            I("landmine", "Upper", ["6 each side · 4 s down", "6 each side · 2 s pause", "6 each side · fast up", "6 each side · fast up"]),
            I("hollow", "Core", "30 s")),
          G("Tendon circuit", [2, 3, 3, 3], "45 s between rounds",
            I("span", "Tendon", ["30 s hold", "40 s hold", "30 s hold", "30 s hold"]),
            I("tibraise", "Ankle", "15–20 reps"),
            I("suitcase", "Carry", "25 m each side · heavy")),
        ],
        cooldown: COOL_STRENGTH,
      },
    ],
  },

  "ap-kb": {
    next: "Triphasic Strength, or repeat with the next bell up",
    phases: [
      P("Technique", 1, 2, "Own every rep. Same bell throughout.", "Effort 6–7. Always two reps in reserve."),
      P("Heavier bell", 3, 4, "Step up one bell on the main movements.", "Effort 7–8. Crisp or stop — never grind."),
      P("Density", 5, 5, "Back to the lighter bell, less rest, more rounds.", "Effort 8. The hard week."),
      P("Ease", 6, 6, "Half the rounds. Finish the block feeling strong.", "Effort 5–6."),
    ],
    sessions: [
      {
        name: "Session A — Swing and squat",
        focus: "Hinge snap and squat tension.",
        warmup: WARM_GENERAL,
        groups: [
          G("Swing", [8, 8, 10, 5], "45–60 s between rounds",
            I("swing", "Main", ["10 reps · hardstyle", "10 reps · heavier bell", "10 reps · rest 30–45 s", "10 reps"]),
            I("deadbug", "Active rest", "4 each side")),
          G("Squat", [4, 5, 5, 3], "60 s between rounds",
            I("gsq", "Main", ["5 reps · 3 s down, 1 s pause", "5 reps · heavier bell", "6 reps", "5 reps"]),
            I("hipcars", "Active rest", "3 each way")),
          G("Row and carry", 3, "60 s between rounds",
            I("dbrow", "Upper", ["8 each side", "8 each side · heavier", "10 each side", "6 each side"]),
            I("suitcase", "Carry", ["25 m each side", "25 m each side · heavier", "30 m each side", "20 m each side"]),
            I("sideplank", "Hold", "25 s each side")),
        ],
        cooldown: COOL_GENERAL,
      },
      {
        name: "Session B — Press and get-up",
        focus: "Strict pressing strength and whole-body control.",
        warmup: WARM_GENERAL,
        groups: [
          G("Press", [5, 5, 6, 3], "60–90 s between rounds",
            I("kbpress", "Main", ["3 each side · strict", "3 each side · heavier bell", "4 each side", "3 each side"]),
            I("shouldercars", "Active rest", "3 each way")),
          G("Get-up", [3, 3, 4, 2], "90 s between rounds",
            I("tgu", "Skill", ["1 each side · slow and exact", "1 each side · heavier bell", "1 each side", "1 each side"]),
            I("ninety", "Active rest", "5 each side")),
          G("Pull and lunge", 3, "75 s between rounds",
            I("pullup", "Upper", ["5–8 reps · band if needed", "5–8 reps", "6–10 reps", "5 reps"]),
            I("revlunge", "Lower", ["6 each side · bell in the rack", "6 each side · heavier", "8 each side", "5 each side"]),
            I("hollow", "Core", "25 s")),
        ],
        cooldown: COOL_GENERAL,
      },
      {
        name: "Session C — Clean and carry",
        focus: "Clean, press and loaded carries under control.",
        warmup: WARM_GENERAL,
        groups: [
          G("Clean and press", [5, 5, 6, 3], "75–90 s between rounds",
            I("kbcp", "Main", ["3 each side", "3 each side · heavier bell", "4 each side", "3 each side"]),
            I("catcow", "Active rest", "5 each side")),
          G("Swing", [5, 6, 8, 4], "45–60 s between rounds",
            I("swing", "Main", ["10 reps", "10 reps · heavier bell", "12 reps · rest 30–45 s", "10 reps"]),
            I("scappush", "Active rest", "8 reps")),
          G("Legs and push", 3, "60 s between rounds",
            I("gsq", "Lower", ["6 reps · 2 s pause", "6 reps · heavier", "8 reps", "5 reps"]),
            I("pushup", "Upper", ["8–10 reps", "10–12 reps", "12–15 reps", "8 reps"]),
            I("farmer", "Carry", ["40 m", "40 m · heavier", "50 m", "30 m"])),
        ],
        cooldown: COOL_GENERAL,
      },
    ],
  },

  // ------------------------------------------------------------------ Level 6
  "ap-power": {
    next: "Platform · Strength-Endurance, or back to Triphasic Strength with more load",
    phases: [
      P("Accelerate", 1, 1, "Short, sharp starts. Full recovery every rep.", "Maximum intent, low volume. Stop when speed drops."),
      P("Contrast", 2, 2, "Heavy set, then the explosive movement straight after.", "Heavy but fast. No grinding."),
      P("Extend", 3, 3, "Longer runs and flying starts.", "The fastest week. Walk back, breathe, then go."),
      P("Sharpen", 4, 4, "Fewer rounds, same speed. Then express it.", "Fresh and fast. Leave wanting more."),
    ],
    sessions: [
      {
        name: "Session A — Acceleration",
        focus: "First step and elastic power, trained fresh.",
        warmup: WARM_SPEED,
        groups: [
          G("Sprint primer", [4, 4, 5, 3], "2–3 min walk back between rounds",
            I("accel", "Speed", ["10 m from a falling start", "15 m from a two-point start", "20 m, then 10 m flying", "15 m"]),
            I("askip", "Active rest", "15 m · tall and springy")),
          G("Jump", [3, 4, 4, 3], "90 s between rounds",
            I("broad", "Power", ["3 jumps · stick each landing", "3 jumps · straight after the squat", "3 jumps · maximum distance", "2 jumps"]),
            I("sq", "Contrast", ["3 reps · moderate, fast up", "3 reps · heavy, fast up", "3 reps · heavy, fast up", "2 reps · fast up"]),
            I("hipcars", "Active rest", "3 each way")),
          G("Elastic and brace", 3, "75 s between rounds",
            I("pogo", "Elastic", ["10 contacts · quick off the floor", "12 contacts", "15 contacts", "10 contacts"]),
            I("pallof", "Anti-rotation", "8 each side · 2 s hold")),
          G("Hamstring insurance", [2, 3, 3, 2], "90 s between rounds",
            I("nordic", "Hamstring", ["4 reps · as slow as you can", "5 reps", "5 reps", "3 reps"]),
            I("calfraise", "Tendon", "10 reps · 3 s down")),
        ],
        cooldown: COOL_GENERAL,
      },
      {
        name: "Session B — Braking and change of direction",
        focus: "Stop well before you cut. Lower demand than A and C.",
        warmup: WARM_SPEED,
        groups: [
          G("Decelerate", [3, 4, 4, 3], "90 s between rounds",
            I("decelstick", "Braking", ["3 each side · run in, stick the stop", "3 each side · faster run-in", "4 each side", "2 each side"]),
            I("walldrill", "Active rest", "5 each side · sharp knee drive")),
          G("Cut", [3, 4, 4, 3], "90 s between rounds",
            I("codcut", "Agility", ["2 cuts each side · low hips", "2 cuts each side · faster", "3 cuts each side", "2 cuts each side"]),
            I("latbound", "Power", ["4 each side · stick 1 s", "4 each side", "5 each side", "3 each side"])),
          G("Single-leg strength", 3, "75 s between rounds",
            I("bss", "Lower", ["5 each side · effort 6–7", "5 each side · heavier", "5 each side", "4 each side"]),
            I("copenhagen", "Adductor", "20 s each side"),
            I("tibraise", "Ankle", "15 reps")),
          G("Throw", 3, "60 s between rounds",
            I("mbslam", "Power", ["5 slams · maximum intent", "5 slams", "6 slams", "4 slams"]),
            I("deadbug", "Active rest", "6 each side")),
        ],
        cooldown: COOL_GENERAL,
      },
      {
        name: "Session C — Strength and power",
        focus: "Heavy and explosive paired together.",
        warmup: WARM_SPEED,
        groups: [
          G("Build-up runs", 3, "2 min walk back between rounds",
            I("accel", "Speed", ["15 m build-up", "20 m build-up", "30 m · fast from 10 m", "20 m"]),
            I("askip", "Active rest", "15 m")),
          G("Hinge contrast", [3, 4, 4, 3], "2–3 min between rounds",
            I("tbdl", "Contrast", ["3 reps · effort 6–7, fast", "3 reps · heavier, fast", "3 reps · heavier, fast", "2 reps · fast"]),
            I("jumpsquat", "Power", ["3 jumps · reset each one", "3 jumps · straight after the lift", "4 jumps", "3 jumps"])),
          G("Kettlebell power", [4, 5, 5, 3], "60–90 s between rounds",
            I("swing", "Power", "10 reps · maximum snap"),
            I("box", "Plyo", ["3 jumps · step down", "3 jumps · higher box", "3 jumps", "2 jumps"])),
          G("Upper and trunk", 3, "75 s between rounds",
            I("pushpress", "Upper", ["4 reps · fast", "4 reps · heavier", "3 reps · heavier", "3 reps"]),
            I("pullup", "Upper", ["5 reps · fast up", "5 reps", "5 reps · add load", "4 reps"]),
            I("hollow", "Core", "25 s")),
        ],
        cooldown: COOL_GENERAL,
      },
    ],
  },
};

// Skills programmes keep their own session lists (max holds do not suit
// rounds), but the methodology's rule still applies: wrists first, every time.
export const SKILL_WARMUP = [
  "Wrist prep · 3–5 min, every direction, before anything else",
  "Shoulder CARs · 3 slow circles each way",
  "Scapular push-ups · 10 reps",
  "Hollow hold · 2 × 15 s",
];
export const SKILL_COOLDOWN = ["Wrist stretches · 60 s each direction", "Thread the needle · 6 each side", "Easy hang · 30 s"];

// Resolve a per-phase value for a phase index.
export function forPhase<T>(value: PerPhase<T>, phase: number): T {
  if (!Array.isArray(value)) return value;
  return value[Math.min(Math.max(phase, 0), value.length - 1)];
}

// The sessions a member sees: grouped plan flattened into the legacy
// `exercises` list (week-1 wording) so older code paths keep working, with the
// full structure alongside for the session screen.
export function sessionsFor(planId: string): any[] | null {
  const plan = PROGRAMME_PLANS[planId];
  if (!plan) return null;
  return plan.sessions.map((s) => ({
    name: s.name,
    focus: s.focus,
    warmup: s.warmup,
    cooldown: s.cooldown,
    finisher: s.finisher ?? null,
    groups: s.groups,
    exercises: s.groups.flatMap((g) =>
      g.items.map((it) => ({ id: it.id, sets: `${forPhase(g.rounds, 0)} × ${forPhase(it.rx, 0)}` })),
    ),
  }));
}
