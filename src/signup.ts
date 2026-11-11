// Self-serve member sign-up (public, £10/month advertised; payment arranged
// offline by the coach). Requires a completed PAR-Q and an explicit
// train-at-own-risk consent. New members join the club's workspace as clients
// and get a member account + session immediately.
import { APIError, json, readJson } from "./http";
import { Env, publicOrigin, cookieSecure } from "./env";
import {
  getWorkspace,
  putWorkspace,
  userByEmail,
  insertUser,
  createSession,
  limitLogin,
} from "./db";
import { passwordHash } from "./crypto";
import { text, email, validateWorkspace } from "./validate";
import { ensurePayment } from "./payment";
import { pickProgramme } from "./programme-match";
import { maybeSend } from "./digest";
import { renderWelcomeEmail } from "./emails/membership";
import { checkOrigin, sessionCookie } from "./guards";
import { randomHex } from "./crypto";
import { today } from "./time";
import { turnstileOn, verifyTurnstile } from "./turnstile";

const COLOURS = ["warm", "blue", "sage", "lilac", "pink"];
const ENTRY_PROGRAMME: Record<string, string> = {
  strength: "ap-found",
  fitness: "ap-found",
  starting: "ap-found",
  mobility: "ap-mobility",
  skills: "ap-hs1",
};
const GOAL_LABEL: Record<string, string> = {
  strength: "Build strength",
  fitness: "Get fitter",
  mobility: "Move better",
  skills: "Skills (handstand & gymnastics)",
  starting: "Just starting out",
};

export async function signup(req: Request, env: Env): Promise<Response> {
  const origin = publicOrigin(req, env);
  checkOrigin(req, env);
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  await limitLogin(env.DB, "ip:" + ip, "signup:" + ip);

  const body = await readJson(req);
  // Honeypot: the "hp" field is invisible to people, so only a script
  // fills it in. Refuse without saying why.
  if (typeof body.hp === "string" && body.hp.trim()) {
    throw new APIError("Sign-up could not be completed. Please try again.", 400);
  }
  if (turnstileOn(env)) await verifyTurnstile(env.TURNSTILE_SECRET!, body.turnstile, ip);
  const name = text(body.name, "name", 80);
  const address = email(body.email);
  const hashed = await passwordHash(body.password);

  // PAR-Q: exactly 7 honest yes/no answers.
  const parq = body.parq;
  if (!Array.isArray(parq) || parq.length !== 7 || parq.some((a) => typeof a !== "boolean")) {
    throw new APIError("Please answer every PAR-Q question.");
  }
  if (body.consent !== true) {
    throw new APIError("Please read and accept the declaration to join.");
  }
  if (body.age18 !== true) {
    throw new APIError("You must be 18 or over to join the club.");
  }

  const { w, revision } = await getWorkspace(env.DB);
  if (
    (await userByEmail(env.DB, address)) ||
    w.clients.some((c: any) => c.email.toLowerCase() === address)
  ) {
    throw new APIError(
      "That email already has an account. Sign in instead, or ask your coach for a new sign-in link.",
      409,
    );
  }

  const cid = randomHex(12);
  const flagged = parq.some(Boolean);
  w.clients.push({
    id: cid,
    name,
    email: address,
    colour: COLOURS[w.clients.length % COLOURS.length],
    programme: "",
    goal: "Improve fitness",
    joined: today(),
    status: "On track",
    notes: [],
    targets: { calories: 2000, protein: 150, carbs: 200, fat: 60 },
    parq: { answers: parq, flagged, date: today() },
    consent: { acceptedAt: today(), version: 2, age18: true, healthData: true },
    source: "self",
  });
  const newClient = w.clients[w.clients.length - 1];
  ensurePayment(newClient, today());

  const GOALS = ["strength", "fitness", "mobility", "skills", "starting"];
  const LEVELS = ["new", "returning", "experienced"];
  const goal = GOALS.includes(body.goal) ? body.goal : "starting";
  const level = LEVELS.includes(body.level) ? body.level : "new";
  // The pyramid is respected at the door: a self sign-up always starts on an
  // entry-level block for their goal, whatever experience they claim. The
  // coach promotes them once they have seen them move. Falls back to the
  // tag-driven router only if the entry block is not in this club's library.
  const entryId = ENTRY_PROGRAMME[goal] ?? ENTRY_PROGRAMME.starting;
  const picked = w.programmes.some((p: any) => p.id === entryId)
    ? entryId
    : pickProgramme(w.programmes, goal, level, {
        defaultId: w.settings.signupDefaultProgramme,
        seed: w.clients.length,
      });
  newClient.goal = GOAL_LABEL[goal] ?? newClient.goal;
  newClient.experience = level;
  newClient.programmes = picked ? [picked] : [];
  delete newClient.programme;

  w.activity.unshift({
    id: randomHex(16),
    title: name.split(/\s+/)[0] + " joined the club",
    text: flagged
      ? "Self sign-up · PAR-Q flagged — review before programming."
      : "Self sign-up · PAR-Q clear. Arrange their membership payment.",
    date: today(),
    icon: "users",
    tone: flagged ? "" : "green",
  });
  w.activity = w.activity.slice(0, 30);
  validateWorkspace(w);

  const newRevision = await putWorkspace(env.DB, JSON.stringify(w), revision);
  if (newRevision === null) {
    throw new APIError("The club is busy right now — please try again.", 409);
  }

  const uid = randomHex(16);
  await insertUser(env.DB, {
    id: uid,
    email: address,
    password: hashed,
    role: "member",
    client: cid,
    name,
  });
  const { raw } = await createSession(env.DB, uid);

  // Queue welcome email (dormant until EMAILS_LIVE="on" + RESEND_API_KEY are set).
  const pname = w.programmes.find((p: any) => p.id === newClient.programmes[0])?.name ?? null;
  await maybeSend(env, address, "Welcome to Social Training Club", renderWelcomeEmail(newClient, pname, w.settings));

  return json(
    { ok: true, flagged },
    201,
    { "Set-Cookie": sessionCookie(raw, cookieSecure(req, env)) },
    origin,
  );
}
