// Two-step sign-in: RFC 6238 TOTP (HMAC-SHA1, 30s step, 6 digits) plus
// single-use recovery codes. Works with any authenticator app.
import { APIError, json, readJson } from "./http";
import { Env, publicOrigin } from "./env";
import { authenticate } from "./guards";
import { deleteOtherSessions, getWorkspace } from "./db";
import { passwordMatches, tokenHash, timingSafeEqual, randomHex } from "./crypto";
import { text } from "./validate";

const STEP = 30;
const DIGITS = 6;
const RECOVERY_CODES = 8;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Uint8Array {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of s.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

// The 6-digit code for one 30-second step.
export async function totpAt(secret: string, step: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    base32Decode(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const counter = new ArrayBuffer(8);
  const view = new DataView(counter);
  view.setUint32(0, Math.floor(step / 2 ** 32));
  view.setUint32(4, step >>> 0);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const o = mac[mac.length - 1] & 15;
  const bin =
    ((mac[o] & 127) << 24) | (mac[o + 1] << 16) | (mac[o + 2] << 8) | mac[o + 3];
  return String(bin % 10 ** DIGITS).padStart(DIGITS, "0");
}

// Returns the matching step (current, or one either side for clock drift) or
// null. A step at or before `lastStep` is refused so a code cannot be replayed.
export async function verifyTotp(
  secret: string,
  code: string,
  nowSeconds: number,
  lastStep = 0,
): Promise<number | null> {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(nowSeconds / STEP);
  let matched: number | null = null;
  for (const step of [current - 1, current, current + 1]) {
    const ok = timingSafeEqual(await totpAt(secret, step), code);
    if (ok && step > lastStep && matched === null) matched = step;
  }
  return matched;
}

interface TotpRow {
  user: string;
  secret: string;
  enabled: number;
  last_step: number;
}

// A deploy that lands before migration 0002 must not lock everyone out: with
// no table, nobody can have enrolled, so "not enabled" is the true answer.
// Any other database error still surfaces.
async function totpRow(db: D1Database, uid: string): Promise<TotpRow | null> {
  try {
    return await db.prepare("SELECT * FROM totp WHERE user=?").bind(uid).first<TotpRow>();
  } catch (err) {
    if (String(err instanceof Error ? err.message : err).includes("no such table")) return null;
    throw err;
  }
}

export async function twoFactorEnabled(db: D1Database, uid: string): Promise<boolean> {
  const row = await totpRow(db, uid);
  return !!row && row.enabled === 1;
}

const now = () => Math.floor(Date.now() / 1000);

function normaliseRecovery(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Checks a sign-in code for a user with two-step sign-in on. Accepts the
// current authenticator code or an unused recovery code (which is then spent).
export async function consumeSecondFactor(
  db: D1Database,
  uid: string,
  supplied: string,
): Promise<boolean> {
  const row = await totpRow(db, uid);
  if (!row || row.enabled !== 1) return false;
  const code = supplied.replace(/\s+/g, "");
  if (/^\d{6}$/.test(code)) {
    const step = await verifyTotp(row.secret, code, now(), row.last_step);
    if (step === null) return false;
    // Compare-and-set so two requests cannot both spend the same code.
    const r = await db
      .prepare("UPDATE totp SET last_step=? WHERE user=? AND last_step<?")
      .bind(step, uid, step)
      .run();
    return r.meta.changes === 1;
  }
  const recovery = normaliseRecovery(code);
  if (recovery.length !== 10) return false;
  const r = await db
    .prepare("DELETE FROM recovery_codes WHERE user=? AND code=?")
    .bind(uid, await tokenHash(recovery))
    .run();
  return r.meta.changes === 1;
}

export async function clearTwoFactor(db: D1Database, uid: string): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM totp WHERE user=?").bind(uid),
    db.prepare("DELETE FROM recovery_codes WHERE user=?").bind(uid),
  ]);
}

// POST /api/2fa/setup {password} — start enrolment. Returns the secret to add
// to an authenticator app. Nothing is enforced until /enable confirms a code.
export async function twoFactorSetup(req: Request, env: Env): Promise<Response> {
  const origin = publicOrigin(req, env);
  const user = await authenticate(req, env, { write: true });
  const body = await readJson(req);
  if (!(await passwordMatches(text(body.password, "current password", 512), user.password))) {
    throw new APIError("Your current password did not match.", 403);
  }
  if (await twoFactorEnabled(env.DB, user.id)) {
    throw new APIError("Two-step sign-in is already on.", 409);
  }
  const secret = base32Encode(crypto.getRandomValues(new Uint8Array(20)));
  await env.DB
    .prepare("INSERT OR REPLACE INTO totp(user,secret,enabled,last_step) VALUES(?,?,0,0)")
    .bind(user.id, secret)
    .run();
  let club = "Social Training Club";
  try {
    club = (await getWorkspace(env.DB)).w.settings.club || club;
  } catch {
    /* keep the default label */
  }
  const label = encodeURIComponent(`${club}:${user.email}`);
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(club)}&algorithm=SHA1&digits=6&period=30`;
  return json({ secret, uri }, 200, {}, origin);
}

// POST /api/2fa/enable {code} — confirm the first code, switch it on, sign out
// other devices and hand back the recovery codes (shown once).
export async function twoFactorEnable(req: Request, env: Env): Promise<Response> {
  const origin = publicOrigin(req, env);
  const user = await authenticate(req, env, { write: true });
  const body = await readJson(req);
  const row = await totpRow(env.DB, user.id);
  if (!row) throw new APIError("Start two-step sign-in set-up first.", 409);
  if (row.enabled === 1) throw new APIError("Two-step sign-in is already on.", 409);
  const code = String(body.code ?? "").replace(/\s+/g, "");
  const step = await verifyTotp(row.secret, code, now(), 0);
  if (step === null) {
    throw new APIError("That code did not match. Check your phone's clock and try the latest code.", 400);
  }
  const codes: string[] = [];
  for (let i = 0; i < RECOVERY_CODES; i++) codes.push(randomHex(5));
  const hashes = await Promise.all(codes.map((c) => tokenHash(c)));
  await env.DB.batch([
    env.DB.prepare("UPDATE totp SET enabled=1, last_step=? WHERE user=?").bind(step, user.id),
    env.DB.prepare("DELETE FROM recovery_codes WHERE user=?").bind(user.id),
    ...hashes.map((h) =>
      env.DB.prepare("INSERT INTO recovery_codes(user,code) VALUES(?,?)").bind(user.id, h),
    ),
  ]);
  await deleteOtherSessions(env.DB, user.id, user.csrf!);
  return json(
    { ok: true, recoveryCodes: codes.map((c) => c.slice(0, 5) + "-" + c.slice(5)) },
    200,
    {},
    origin,
  );
}

// POST /api/2fa/disable {password, code} — needs both factors.
export async function twoFactorDisable(req: Request, env: Env): Promise<Response> {
  const origin = publicOrigin(req, env);
  const user = await authenticate(req, env, { write: true });
  const body = await readJson(req);
  if (!(await passwordMatches(text(body.password, "current password", 512), user.password))) {
    throw new APIError("Your current password did not match.", 403);
  }
  if (!(await twoFactorEnabled(env.DB, user.id))) {
    throw new APIError("Two-step sign-in is not on.", 409);
  }
  if (!(await consumeSecondFactor(env.DB, user.id, String(body.code ?? "")))) {
    throw new APIError("That code did not match. Try the latest one.", 403);
  }
  await clearTwoFactor(env.DB, user.id);
  return json({ ok: true }, 200, {}, origin);
}
