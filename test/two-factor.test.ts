import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { req, wipe, cookieFrom, setupCoach, fullWorkspace, memberLogin } from "./helpers";
import { base32Encode, base32Decode, totpAt, verifyTotp } from "../src/totp";
import { verifyTurnstile } from "../src/turnstile";

beforeEach(wipe);

const PASSWORD = "coach password 12345";
const stepNow = () => Math.floor(Date.now() / 1000 / 30);

async function enrol(auth: { cookie: string; csrf: string }) {
  const setup = await req("/api/2fa/setup", "POST", { password: PASSWORD }, auth);
  expect(setup.status).toBe(200);
  const code = await totpAt(setup.json.secret, stepNow());
  const enable = await req("/api/2fa/enable", "POST", { code }, auth);
  expect(enable.status).toBe(200);
  return { secret: setup.json.secret as string, recovery: enable.json.recoveryCodes as string[] };
}

describe("totp primitives", () => {
  it("matches the RFC 6238 SHA-1 test vectors", async () => {
    // RFC 6238 Appendix B: secret "12345678901234567890", 8-digit codes; the
    // last six digits are what a 6-digit authenticator shows.
    const secret = base32Encode(new TextEncoder().encode("12345678901234567890"));
    expect(await totpAt(secret, Math.floor(59 / 30))).toBe("287082");
    expect(await totpAt(secret, Math.floor(1111111109 / 30))).toBe("081804");
    expect(await totpAt(secret, Math.floor(1234567890 / 30))).toBe("005924");
    expect(await totpAt(secret, Math.floor(20000000000 / 30))).toBe("353130");
  });

  it("round-trips base32 and enforces window + replay", async () => {
    const raw = crypto.getRandomValues(new Uint8Array(20));
    expect([...base32Decode(base32Encode(raw))]).toEqual([...raw]);
    const secret = base32Encode(raw);
    const t = 1_800_000_000;
    const step = Math.floor(t / 30);
    expect(await verifyTotp(secret, await totpAt(secret, step), t)).toBe(step);
    expect(await verifyTotp(secret, await totpAt(secret, step - 1), t)).toBe(step - 1);
    expect(await verifyTotp(secret, await totpAt(secret, step - 2), t)).toBeNull();
    expect(await verifyTotp(secret, await totpAt(secret, step), t, step)).toBeNull();
    expect(await verifyTotp(secret, "12345", t)).toBeNull();
  });
});

describe("two-step sign-in", () => {
  it("is off by default and login is unchanged", async () => {
    const { cookie } = await setupCoach();
    const status = await req("/api/auth/status", "GET", undefined, { cookie });
    expect(status.json.user.twoFactor).toBe(false);
    const login = await req("/api/auth/login", "POST", { email: "coach@x.com", password: PASSWORD });
    expect(login.status).toBe(200);
  });

  it("needs the password to start and a valid code to switch on", async () => {
    const auth = await setupCoach();
    const wrong = await req("/api/2fa/setup", "POST", { password: "not the password!" }, auth);
    expect(wrong.status).toBe(403);
    const noCsrf = await req("/api/2fa/setup", "POST", { password: PASSWORD }, { cookie: auth.cookie });
    expect(noCsrf.status).toBe(403);

    const setup = await req("/api/2fa/setup", "POST", { password: PASSWORD }, auth);
    expect(setup.json.uri).toContain("otpauth://totp/");
    const bad = await req("/api/2fa/enable", "POST", { code: "000000" }, auth);
    // (1 in a million chance the real code is 000000.)
    expect(bad.status).toBe(400);
    // Still off: a pending secret enforces nothing.
    const login = await req("/api/auth/login", "POST", { email: "coach@x.com", password: PASSWORD });
    expect(login.status).toBe(200);
  });

  it("then requires a code at login, refuses replays and wrong codes", async () => {
    const auth = await setupCoach();
    const { secret } = await enrol(auth);
    const status = await req("/api/auth/status", "GET", undefined, { cookie: auth.cookie });
    expect(status.json.user.twoFactor).toBe(true);

    const noCode = await req("/api/auth/login", "POST", { email: "coach@x.com", password: PASSWORD });
    expect(noCode.status).toBe(401);
    expect(noCode.json.twoFactor).toBe(true);
    expect(noCode.setCookie).toBeNull();

    const wrongPw = await req("/api/auth/login", "POST", { email: "coach@x.com", password: "wrong password!!", code: "123456" });
    expect(wrongPw.status).toBe(401);
    expect(wrongPw.json.twoFactor).toBeUndefined();

    // The code used to enrol is spent; the next step's code works once.
    const used = await req("/api/auth/login", "POST", { email: "coach@x.com", password: PASSWORD, code: await totpAt(secret, stepNow()) });
    expect(used.status).toBe(401);
    const next = await totpAt(secret, stepNow() + 1);
    const ok = await req("/api/auth/login", "POST", { email: "coach@x.com", password: PASSWORD, code: next });
    expect(ok.status).toBe(200);
    expect(ok.setCookie).toContain("stc_session=");
    const replay = await req("/api/auth/login", "POST", { email: "coach@x.com", password: PASSWORD, code: next });
    expect(replay.status).toBe(401);
  });

  it("accepts each recovery code once", async () => {
    const auth = await setupCoach();
    const { recovery } = await enrol(auth);
    expect(recovery).toHaveLength(8);
    const ok = await req("/api/auth/login", "POST", { email: "coach@x.com", password: PASSWORD, code: recovery[0] });
    expect(ok.status).toBe(200);
    const again = await req("/api/auth/login", "POST", { email: "coach@x.com", password: PASSWORD, code: recovery[0] });
    expect(again.status).toBe(401);
    const upper = await req("/api/auth/login", "POST", { email: "coach@x.com", password: PASSWORD, code: recovery[1].toUpperCase().replace("-", " ") });
    expect(upper.status).toBe(200);
  });

  it("signs out other devices when switched on, and needs both factors to switch off", async () => {
    const auth = await setupCoach();
    const other = await req("/api/auth/login", "POST", { email: "coach@x.com", password: PASSWORD });
    const otherCookie = cookieFrom(other.setCookie);
    const { recovery } = await enrol(auth);
    const stale = await req("/api/workspace", "GET", undefined, { cookie: otherCookie });
    expect(stale.status).toBe(401);

    const noCode = await req("/api/2fa/disable", "POST", { password: PASSWORD, code: "" }, auth);
    expect(noCode.status).toBe(403);
    const noPw = await req("/api/2fa/disable", "POST", { password: "wrong password!!", code: recovery[0] }, auth);
    expect(noPw.status).toBe(403);
    const off = await req("/api/2fa/disable", "POST", { password: PASSWORD, code: recovery[0] }, auth);
    expect(off.status).toBe(200);
    const login = await req("/api/auth/login", "POST", { email: "coach@x.com", password: PASSWORD });
    expect(login.status).toBe(200);
  });

  it("keeps sign-in working if the migration has not been applied yet", async () => {
    const auth = await setupCoach();
    await env.DB.prepare("ALTER TABLE totp RENAME TO totp_parked").run();
    try {
      const login = await req("/api/auth/login", "POST", { email: "coach@x.com", password: PASSWORD });
      expect(login.status).toBe(200);
      const status = await req("/api/auth/status", "GET", undefined, { cookie: auth.cookie });
      expect(status.json.authenticated).toBe(true);
      expect(status.json.user.twoFactor).toBe(false);
    } finally {
      await env.DB.prepare("ALTER TABLE totp_parked RENAME TO totp").run();
    }
  });

  it("revoking a member's access still works and clears their two-step rows", async () => {
    const auth = await setupCoach(fullWorkspace());
    const member = await memberLogin("c1");
    const setup = await req("/api/2fa/setup", "POST", { password: "member password 12345" }, member);
    expect(setup.status).toBe(200);
    const revoke = await req("/api/clients/c1/access", "POST", { action: "revoke" }, auth);
    expect(revoke.status).toBe(200);
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM totp").first<{ n: number }>();
    expect(left!.n).toBe(0);
  });
});

describe("sign-up bot checks", () => {
  const form = {
    name: "New Member",
    email: "new@x.com",
    password: "member password 12345",
    parq: [false, false, false, false, false, false, false],
    consent: true,
    age18: true,
    goal: "strength",
    level: "new",
  };

  it("refuses a filled honeypot and accepts a normal sign-up", async () => {
    await setupCoach();
    const bot = await req("/api/auth/signup", "POST", { ...form, hp: "http://spam.example" });
    expect(bot.status).toBe(400);
    const person = await req("/api/auth/signup", "POST", { ...form, hp: "" });
    expect(person.status).toBe(201);
  });

  it("does not advertise Turnstile until it is configured", async () => {
    const status = await req("/api/auth/status");
    expect(status.json.turnstileSiteKey).toBeUndefined();
  });

  it("verifies Turnstile tokens and fails closed", async () => {
    const calls: any[] = [];
    const fake = (success: boolean) =>
      (async (url: any, init: any) => {
        calls.push({ url: String(url), body: String(init.body) });
        return new Response(JSON.stringify({ success }));
      }) as unknown as typeof fetch;
    await expect(verifyTurnstile("secret", "tok", "1.2.3.4", fake(true))).resolves.toBeUndefined();
    expect(calls[0].url).toContain("challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(calls[0].body).toContain("response=tok");
    expect(calls[0].body).toContain("remoteip=1.2.3.4");
    await expect(verifyTurnstile("secret", "tok", "unknown", fake(false))).rejects.toMatchObject({ status: 400 });
    await expect(verifyTurnstile("secret", "", "unknown", fake(true))).rejects.toMatchObject({ status: 400 });
    await expect(verifyTurnstile("secret", undefined, "unknown", fake(true))).rejects.toMatchObject({ status: 400 });
    const down = (async () => { throw new Error("network"); }) as unknown as typeof fetch;
    await expect(verifyTurnstile("secret", "tok", "unknown", down)).rejects.toMatchObject({ status: 503 });
  });
});
