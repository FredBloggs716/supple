// Cloudflare Turnstile check for public sign-up. Dormant until both
// TURNSTILE_SITE_KEY (var) and TURNSTILE_SECRET (secret) are set.
import { APIError } from "./http";
import { Env } from "./env";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export function turnstileOn(env: Env): boolean {
  return !!(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET);
}

export async function verifyTurnstile(
  secret: string,
  token: unknown,
  ip: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const refused = new APIError("Please complete the security check and try again.", 400);
  if (typeof token !== "string" || !token || token.length > 2048) throw refused;
  const form = new URLSearchParams({ secret, response: token });
  if (ip && ip !== "unknown") form.set("remoteip", ip);
  let ok = false;
  try {
    const res = await fetcher(VERIFY_URL, { method: "POST", body: form });
    ok = ((await res.json()) as { success?: boolean }).success === true;
  } catch {
    // Verification service unreachable: fail closed, but say so plainly.
    throw new APIError("The security check is unavailable right now. Please try again shortly.", 503);
  }
  if (!ok) throw refused;
}
