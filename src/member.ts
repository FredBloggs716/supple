// Coach invitations + member self-service actions. Ports server.py:710-752 and
// member_action (802-904).
import { APIError, json, readJson } from "./http";
import { Env, publicOrigin } from "./env";
import {
  getWorkspace,
  putWorkspace,
  createInvite,
  eventExists,
  insertEvent,
  UserRow,
} from "./db";
import { text, number, date, validateWorkspace, normalizeClients } from "./validate";
import { MEASURE_KINDS, testByKind } from "./tests";
import { viewFor, programmeExerciseIds } from "./analytics";
import { today } from "./time";
import { randomHex } from "./crypto";
import { isLocked } from "./payment";

export async function createInvitation(req: Request, env: Env, user: UserRow): Promise<Response> {
  const origin = publicOrigin(req, env);
  if (user.role !== "coach") throw new APIError("Only your coach can create invitations.", 403);
  const body = await readJson(req);
  const { w } = await getWorkspace(env.DB);
  const c = w.clients.find((c: any) => c.id === body.client);
  if (!c) throw new APIError("Choose a valid client.");
  const { raw, expires } = await createInvite(env.DB, c.id);
  return json({ token: raw, expires }, 201, {}, origin);
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0];
}

// Club feed: one card per session per day (topped up as the session merges),
// plus a card per club-test result. Visibility is filtered per-member in
// viewFor by leaderboard consent.
function upsertSessionFeed(w: any, cid: string, p: any, log: any): void {
  w.feed = Array.isArray(w.feed) ? w.feed : [];
  const xp = Math.round(50 * ((log.completedCount ?? 1) / (log.exerciseCount || 1)));
  const detail = `${log.completedCount}/${log.exerciseCount} exercises · ${xp} XP`;
  const existing = w.feed.find(
    (f: any) => f.kind === "session" && f.client === cid && f.date === today() && f.ref === p.id,
  );
  if (existing) existing.detail = detail;
  else
    w.feed.unshift({
      id: randomHex(12),
      kind: "session",
      client: cid,
      date: today(),
      ref: p.id,
      title: p.name,
      detail,
      kudos: [],
    });
  w.feed = w.feed.slice(0, 200);
}

function pushTestFeed(w: any, cid: string, kind: string, value: number): void {
  w.feed = Array.isArray(w.feed) ? w.feed : [];
  w.feed.unshift({
    id: randomHex(12),
    kind: "test",
    client: cid,
    date: today(),
    title: kind,
    value,
    kudos: [],
  });
  w.feed = w.feed.slice(0, 200);
}
export function applyMemberAction(w: any, user: UserRow, body: any): void {
  normalizeClients(w);
  const cid = user.client as string; // members always have a client (guarded below)
  const c = w.clients.find((c: any) => c.id === cid);
  if (!c) throw new APIError("This account is no longer available.", 403);
  const action = body.action;
  if (
    isLocked(c, today()) &&
    ["workout", "meal", "water", "result", "kudos", "checkin"].includes(action)
  ) {
    throw new APIError(
      "Your membership payment is due — access is paused. Please pay to restore access.",
      403,
    );
  }
  const recordId = randomHex(16);

  if (action === "workout") {
    const programmes = c.programmes as string[];
    const programmeId = body.programmeId || programmes[0];
    const p = w.programmes.find((p: any) => p.id === programmeId && programmes.includes(p.id));
    if (!p) throw new APIError("Your coach has not assigned a programme yet.", 409);
    // A client may log a partial session — any non-empty subset of the
    // programme's exercises (people don't always have time for all of them).
    const completed = body.completed ?? [];
    // Members log against the session shown in their view (injected from
    // PROGRAMME_SESSIONS), whose exercises are a superset of the flat list.
    const progIds = programmeExerciseIds(p);
    if (
      !Array.isArray(completed) ||
      completed.length < 1 ||
      new Set(completed).size !== completed.length ||
      !completed.every((id: string) => progIds.has(id))
    ) {
      throw new APIError("Mark at least one exercise complete to log this session.");
    }
    // The session's size drives proportional club points. Trust the client's
    // rendered count (bounded), falling back to the flat list for old clients.
    const sessionSize = Math.max(
      completed.length,
      Math.min(100, Math.floor(Number(body.total)) || p.exercises.length),
    );
    // Which weekly timeline slot this log covers (index into the programme's
    // session rotation). Optional: older clients and flat-list programmes omit it.
    let slot: number | undefined;
    if (body.session !== undefined && body.session !== null) {
      slot = number(body.session, "session", 0, 99);
      if (slot !== Math.trunc(slot)) throw new APIError("Please choose a valid session.");
    }
    const rawEntries = body.entries ?? [];
    if (!Array.isArray(rawEntries) || rawEntries.length > 100) throw new APIError("Invalid training log.");
    const entries = rawEntries.map((entry: any) => {
      if (!entry || typeof entry !== "object" || !completed.includes(entry.exercise)) {
        throw new APIError("Invalid exercise in training log.");
      }
      return cleanEntry(entry);
    });
    // Optional session-level notes: how they felt going in, how hard it was.
    const extras: any = {};
    if (body.feel !== undefined && body.feel !== null && body.feel !== "") {
      extras.feel = wholeNumber(body.feel, "readiness", 1, 4);
    }
    if (body.rpe !== undefined && body.rpe !== null && body.rpe !== "") {
      extras.rpe = wholeNumber(body.rpe, "effort", 1, 10);
    }
    if (typeof body.note === "string" && body.note.trim()) {
      extras.note = text(body.note, "session note", 300);
    }
    // Same day + same programme + same timeline slot = ONE session. Logging
    // again later in the day tops up the existing log instead of counting a
    // second session. A catch-up for a DIFFERENT slot on the same day stays a
    // separate session (that's the point of catching up).
    const existing = w.logs.find(
      (l: any) =>
        l.client === cid &&
        l.date === today() &&
        l.programme === p.id &&
        (l.session ?? null) === (slot ?? null),
    );
    if (existing) {
      const entryList: any[] = Array.isArray(existing.entries) ? existing.entries : [];
      for (const entry of entries) {
        const i = entryList.findIndex((e: any) => e.exercise === entry.exercise);
        if (i >= 0) entryList[i] = entry; // repeat of an exercise: latest result wins
        else entryList.push(entry);
      }
      existing.entries = entryList;
      const done = new Set<string>(entryList.map((e: any) => e.exercise));
      for (const id of completed) done.add(id);
      existing.completedCount = done.size;
      existing.exerciseCount = Math.max(done.size, sessionSize);
      Object.assign(existing, extras);
      upsertSessionFeed(w, cid, p, existing);
    } else {
      w.logs.push({
        id: recordId,
        client: cid,
        date: today(),
        type: "Programme session",
        programme: p.id,
        ...(slot !== undefined ? { session: slot } : {}),
        entries,
        // Partial sessions earn proportional club points (legacy logs = full).
        completedCount: completed.length,
        exerciseCount: sessionSize,
        ...extras,
      });
      w.activity.unshift({
        id: randomHex(16),
        title: firstName(c.name) + " completed a session",
        text: p.name + " · Another step forward.",
        date: today(),
        icon: "checkCircle",
        tone: "green",
      });
      upsertSessionFeed(w, cid, p, w.logs[w.logs.length - 1]);
    }
  } else if (action === "meal") {
    const meal: any = {
      id: recordId,
      client: cid,
      date: today(),
      name: text(body.name, "meal name", 120),
      type: text(body.type, "meal type", 30),
    };
    for (const k of ["calories", "protein", "carbs", "fat"]) meal[k] = number(body[k], k);
    w.meals.push(meal);
  } else if (action === "water") {
    const key = cid + "-" + today();
    w.water[key] = Math.min(200, (w.water[key] || 0) + 1);
  } else if (action === "result") {
    const kind = body.kind;
    if (!MEASURE_KINDS.has(kind)) {
      throw new APIError("Choose a valid measurement.");
    }
    const value = number(body.value, "result", 0.1, 10000);
    const def = testByKind(kind);
    if (def?.int && value !== Math.trunc(value)) {
      throw new APIError("Use whole numbers for this test.");
    }
    w.measures.push({ id: recordId, client: cid, kind, value, date: date(body.date, false) });
    // Club tests go to the feed; Body weight stays private.
    if (kind !== "Body weight") pushTestFeed(w, cid, kind, value);
  } else if (action === "kudos") {
    const item = (Array.isArray(w.feed) ? w.feed : []).find((f: any) => f.id === body.id);
    if (!item) throw new APIError("That post is no longer on the feed.");
    item.kudos = Array.isArray(item.kudos) ? item.kudos : [];
    const i = item.kudos.indexOf(cid);
    if (i >= 0) item.kudos.splice(i, 1);
    else item.kudos.push(cid);
  } else if (action === "checkin") {
    c.checkin = text(body.text, "check-in", 2000);
    c.status = "Needs attention";
    w.activity.unshift({
      id: recordId,
      title: firstName(c.name) + " checked in",
      text: "A few words for their coach.",
      date: today(),
      icon: "message",
      tone: "",
    });
  } else if (action === "privacy") {
    if (typeof body.optIn !== "boolean") throw new APIError("Choose a valid privacy preference.");
    c.leaderboardOptIn = body.optIn;
  } else {
    throw new APIError("Unknown client action.");
  }
  w.activity = w.activity.slice(0, 30);
}

const MEMBER_ACTION_ATTEMPTS = 5;
const SET_UNITS = new Set(["reps", "sec", "m", "min"]);

function wholeNumber(value: unknown, label: string, min: number, max: number): number {
  const n = number(value, label, min, max);
  if (n !== Math.trunc(n)) throw new APIError(`Use a whole number for ${label}.`);
  return n;
}

// One logged movement. New clients send every set ({ w: load in kg, v: reps /
// seconds / metres / minutes }) plus the unit; `weight` and `reps` are always
// stored too (the heaviest set) so charts, digests and older screens that only
// know "load × reps" keep working. Only known fields are kept.
function cleanEntry(entry: any): any {
  const out: any = { exercise: entry.exercise };
  if (Array.isArray(entry.sets) && entry.sets.length) {
    if (entry.sets.length > 12) throw new APIError("Log up to 12 sets per movement.");
    const sets = entry.sets.map((s: any) => {
      if (!s || typeof s !== "object") throw new APIError("Invalid set in training log.");
      return {
        w: number(s.w ?? 0, "working load", 0, 1000),
        v: number(s.v, "set result", 1, 100000),
      };
    });
    const unit = SET_UNITS.has(entry.unit) ? entry.unit : "reps";
    const top = sets.reduce((a: any, b: any) => (b.w > a.w || (b.w === a.w && b.v > a.v) ? b : a));
    out.sets = sets;
    out.unit = unit;
    out.weight = top.w;
    out.reps = Math.min(1000, top.v);
  } else {
    out.weight = number(entry.weight, "working load", 0, 1000);
    out.reps = number(entry.reps, "reps", 1, 1000);
  }
  return out;
}

export async function memberActions(req: Request, env: Env, user: UserRow): Promise<Response> {
  const origin = publicOrigin(req, env);
  if (user.role !== "member") throw new APIError("Sign in as a member to use this action.", 403);
  const body = await readJson(req);
  const key = text(body.key, "action ID", 100);

  // The whole club shares one workspace record, so two people saving in the
  // same instant collide. A member's action is small and self-contained:
  // rather than hand them an error, re-read the latest workspace and apply it
  // again. Only after several straight collisions do we give up.
  for (let attempt = 0; attempt < MEMBER_ACTION_ATTEMPTS; attempt++) {
    const { w, revision } = await getWorkspace(env.DB);

    // Idempotent: a replayed action key returns current state without re-applying.
    if (await eventExists(env.DB, user.id, key)) {
      return json({ workspace: viewFor(user, w), revision }, 200, {}, origin);
    }
    applyMemberAction(w, user, body);
    validateWorkspace(w);
    const newRevision = await putWorkspace(env.DB, JSON.stringify(w), revision);
    if (newRevision === null) continue;
    await insertEvent(env.DB, user.id, key);
    return json({ workspace: viewFor(user, w), revision: newRevision }, 200, {}, origin);
  }
  throw new APIError("The club is busy right now. Please try again.", 409);
}
