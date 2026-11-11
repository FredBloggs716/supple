// Worker environment bindings + origin helpers (kept separate to avoid import cycles).

export interface Env {
  DB: D1Database;
  VIDEOS: R2Bucket;
  ASSETS: Fetcher;
  STC_PUBLIC_ORIGIN: string;
  STC_SETUP_TOKEN: string;
  AI: Ai;
  // Weekly digest emails (optional — digest is a no-op until the key is set
  // via `wrangler secret put RESEND_API_KEY`).
  RESEND_API_KEY?: string;
  DIGEST_FROM?: string;
  // Email master switch. Set EMAILS_LIVE="on" (alongside RESEND_API_KEY) to
  // allow any email to transmit. Both must be present; either alone is dormant.
  EMAILS_LIVE?: string;
  // Reply-To address used by maybeSend (and therefore all lifecycle emails).
  // Typically the coach's mailbox so member replies reach them directly.
  REPLY_TO?: string;
  // Admin token guarding one-shot maintenance routes (e.g. re-sending a welcome
  // to a member who joined before email was switched on). Set as a secret.
  ADMIN_TOKEN?: string;
  // Cloudflare Turnstile on public sign-up. Both must be set for it to switch
  // on: the site key is public (a [vars] entry), the secret is a secret
  // (`wrangler secret put TURNSTILE_SECRET`).
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
}

// The canonical origin: the configured public origin, else the request's own.
export function publicOrigin(req: Request, env: Env): string {
  if (env.STC_PUBLIC_ORIGIN) return env.STC_PUBLIC_ORIGIN.replace(/\/+$/, "");
  const u = new URL(req.url);
  return `${u.protocol}//${u.host}`;
}

// Setup is token-free only on localhost with no public origin (mirrors
// server.py's local_setup). On workers.dev / a custom domain, a setup token
// is required to create the coach account.
export function isLocalSetup(req: Request, env: Env): boolean {
  if (env.STC_PUBLIC_ORIGIN) return false;
  const host = new URL(req.url).hostname;
  return host === "localhost" || host === "127.0.0.1";
}

export function cookieSecure(req: Request, env: Env): boolean {
  return publicOrigin(req, env).startsWith("https://");
}
