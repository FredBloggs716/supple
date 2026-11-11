// supple Worker entry point. Serves the frozen front-end (public/) and the /api/*
// routes, same-origin. Security model ported 1:1 from server.py.
import { APIError, json, securityHeaders } from "./http";
import { Env, publicOrigin } from "./env";
import {
  authStatus,
  authSetup,
  authLogin,
  authLogout,
  changePassword,
  inviteInfo,
  acceptInvite,
} from "./auth";
import { signup } from "./signup";
import { authenticate } from "./guards";
import { getWorkspaceHandler, putWorkspaceHandler } from "./workspace";
import { createInvitation, memberActions } from "./member";
import { leaderboard } from "./leaderboard";
import { uploadVideo, serveVideo } from "./video";
import { clientAccess } from "./clients";
import { chat } from "./chat";
import { runWeeklyDigest, renderMemberEmail, renderCoachEmail, memberStats, maybeSend } from "./digest";
import { renderWelcomeEmail, renderReminderEmail, renderLockedEmail } from "./emails/membership";
import { runMembershipDaily } from "./membership";
import { getWorkspace } from "./db";
import { timingSafeEqual } from "./crypto";
import { analytics, injectProgrammeSessions } from "./analytics";
import { twoFactorSetup, twoFactorEnable, twoFactorDisable } from "./totp";

export type { Env };

export default {
  async fetch(req: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const origin = publicOrigin(req, env);
    try {
      if (url.pathname.startsWith("/api/")) {
        return await api(req, env, url);
      }
      if (req.method === "GET" || req.method === "HEAD") {
        // Serve the frozen front-end, but apply the same security headers the
        // Python server put on static responses (server.py:1013).
        const res = await env.ASSETS.fetch(req);
        const headers = new Headers(res.headers);
        for (const [k, v] of Object.entries(securityHeaders(origin))) headers.set(k, v);
        return new Response(res.body, { status: res.status, headers });
      }
      throw new APIError("Not found.", 404);
    } catch (err) {
      if (err instanceof APIError) {
        return json({ error: err.msg }, err.status, {}, origin);
      }
      console.error("UNCAUGHT", err instanceof Error ? err.stack : String(err));
      return json(
        { error: "The server could not complete this request. Please try again." },
        500,
        {},
        origin,
      );
    }
  },

  // Scheduled cron handlers. The Sunday-evening digest fires on "0 18 * * SUN";
  // the daily membership lifecycle (reminders + lock) fires on "0 7 * * *".
  // Both are no-ops without RESEND_API_KEY / EMAILS_LIVE, but status transitions
  // (overdue, locked) always happen.
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    if (event.cron === "0 18 * * SUN") {
      ctx.waitUntil(runWeeklyDigest(env).then((r) => console.log("DIGEST", JSON.stringify(r))));
    } else {
      ctx.waitUntil(runMembershipDaily(env).then((r) => console.log("MEMBERSHIP", JSON.stringify(r))));
    }
  },
};

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const origin = publicOrigin(req, env);
  const path = url.pathname;
  const m = req.method;

  if (m === "GET" && path === "/api/health") {
    await env.DB.prepare("SELECT 1").first();
    return json({ status: "ok" }, 200, {}, origin);
  }
  if (m === "GET" && path === "/api/auth/status") return authStatus(req, env);
  if (m === "POST" && path === "/api/auth/setup") return authSetup(req, env);
  if (m === "POST" && path === "/api/auth/login") return authLogin(req, env);
  if (m === "POST" && path === "/api/auth/logout") return authLogout(req, env);
  if (m === "POST" && path === "/api/auth/accept") return acceptInvite(req, env);
  if (m === "POST" && path === "/api/auth/signup") return signup(req, env);
  if (m === "POST" && path === "/api/password") return changePassword(req, env);
  if (m === "POST" && path === "/api/2fa/setup") return twoFactorSetup(req, env);
  if (m === "POST" && path === "/api/2fa/enable") return twoFactorEnable(req, env);
  if (m === "POST" && path === "/api/2fa/disable") return twoFactorDisable(req, env);
  if (m === "GET" && path.startsWith("/api/invitations/")) {
    return inviteInfo(req, env, decodeURIComponent(path.slice("/api/invitations/".length)));
  }

  if (path === "/api/workspace" && m === "GET") {
    return getWorkspaceHandler(req, env, await authenticate(req, env));
  }
  if (path === "/api/workspace" && m === "PUT") {
    return putWorkspaceHandler(req, env, await authenticate(req, env, { write: true }));
  }

  if (path === "/api/invitations" && m === "POST") {
    return createInvitation(req, env, await authenticate(req, env, { write: true }));
  }
  if (path === "/api/member/actions" && m === "POST") {
    return memberActions(req, env, await authenticate(req, env, { write: true }));
  }
  // What members actually train (grouped sessions + weekly phases), keyed by
  // programme id. Read-only; lets the coach workspace show the member view.
  if (path === "/api/programme-plans" && m === "GET") {
    await authenticate(req, env);
    const { w } = await getWorkspace(env.DB);
    // One programme at a time: a full week-by-week plan is sizeable.
    const id = url.searchParams.get("id") || "";
    const p = w.programmes.find((x: any) => x.id === id);
    if (!p) throw new APIError("Programme not found.", 404);
    const copy = { programmes: [structuredClone(p)] };
    injectProgrammeSessions(copy);
    const built = copy.programmes[0];
    return json(
      { plan: Array.isArray(built.sessions) ? { sessions: built.sessions, phases: built.phases ?? null, next: built.next ?? null, weeks: built.weeks } : null },
      200,
      {},
      origin,
    );
  }
  if (path === "/api/leaderboard" && m === "GET") {
    return leaderboard(req, env, await authenticate(req, env));
  }

  const accessMatch = /^\/api\/clients\/([^/]+)\/access$/.exec(path);
  if (accessMatch && m === "POST") {
    return clientAccess(
      req,
      env,
      await authenticate(req, env, { write: true }),
      decodeURIComponent(accessMatch[1]),
    );
  }

  if (path.startsWith("/api/videos/")) {
    const eid = decodeURIComponent(path.slice("/api/videos/".length));
    if (m === "POST") {
      return uploadVideo(req, env, await authenticate(req, env, { write: true }), eid);
    }
    if (m === "GET" || m === "HEAD") {
      await authenticate(req, env);
      return serveVideo(req, env, eid, m === "HEAD");
    }
  }

  if (path === "/api/chat" && m === "POST") {
    const chatUser = await authenticate(req, env);
    return chat(req, env, chatUser);
  }

  // Membership lifecycle email preview (coach only). Returns the rendered HTML
  // for the requested email kind so it can be inspected in the browser.
  // GET /api/membership/preview?kind=welcome|reminder|locked&client=<id>
  if (path === "/api/membership/preview" && m === "GET") {
    await authenticate(req, env, { coach: true });
    const { w } = await getWorkspace(env.DB);
    const clientId = url.searchParams.get("client");
    const client = (clientId ? w.clients.find((x: any) => x.id === clientId) : null) || w.clients[0] || {
      id: "preview", name: "Preview Member", email: "preview@example.com",
      programmes: [], notes: [], targets: { calories: 2000, protein: 150, carbs: 200, fat: 60 },
    };
    const kind = url.searchParams.get("kind") || "welcome";
    let html: string;
    if (kind === "reminder") {
      html = renderReminderEmail(client, w.settings);
    } else if (kind === "locked") {
      html = renderLockedEmail(client, w.settings);
    } else {
      const pname = w.programmes.find((p: any) => p.id === (client.programmes || [])[0])?.name ?? null;
      html = renderWelcomeEmail(client, pname, w.settings);
    }
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }

  // POST /api/_admin/send-welcome?email=<member> — token-guarded one-shot that
  // (re)sends a member their STC welcome email. For members who joined before
  // email delivery was switched on. Sends via maybeSend (dormant unless live).
  if (path === "/api/_admin/send-welcome" && m === "POST") {
    if (!env.ADMIN_TOKEN || !timingSafeEqual(String(req.headers.get("x-admin-token") ?? ""), env.ADMIN_TOKEN)) {
      return json({ error: "forbidden" }, 403, {}, origin);
    }
    const { w } = await getWorkspace(env.DB);
    const email = (url.searchParams.get("email") || "").toLowerCase();
    const client = w.clients.find((x: any) => (x.email || "").toLowerCase() === email);
    if (!client) return json({ error: "no such member" }, 404, {}, origin);
    const kind = url.searchParams.get("kind") || "welcome";
    let html: string, subject: string;
    if (kind === "reminder") {
      html = renderReminderEmail(client, w.settings);
      subject = "Your £10 membership payment is due";
    } else if (kind === "locked") {
      html = renderLockedEmail(client, w.settings);
      subject = "Your Social Training Club access is paused";
    } else {
      const pname = w.programmes.find((p: any) => (client.programmes || []).includes(p.id))?.name ?? null;
      html = renderWelcomeEmail(client, pname, w.settings);
      subject = "Welcome to Social Training Club";
    }
    const sent = await maybeSend(env, client.email, subject, html);
    return json({ sent, to: client.email, kind }, 200, {}, origin);
  }

  // Weekly digest tools (coach only). Preview renders the email in the browser;
  // send-test fires the real weekly run immediately so it can be checked end to end.
  if (path === "/api/digest/preview" && m === "GET") {
    await authenticate(req, env, { coach: true });
    const { w } = await getWorkspace(env.DB);
    analytics(w);
    const who = url.searchParams.get("client");
    const html =
      who === "coach"
        ? renderCoachEmail(w)
        : (() => {
            const c = w.clients.find((x: any) => x.id === who) || w.clients[0];
            if (!c) throw new APIError("No clients yet.", 404);
            return renderMemberEmail(memberStats(w, c));
          })();
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  if (path === "/api/digest/send-test" && m === "POST") {
    await authenticate(req, env, { coach: true, write: true });
    const result = await runWeeklyDigest(env);
    return json(result, 200, {}, origin);
  }

  throw new APIError("Not found.", 404);
}
