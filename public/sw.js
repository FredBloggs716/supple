// Social Training Club service worker.
//
// What it does:
//   * Makes the app installable and lets it open with no signal.
//   * Pages, scripts, styles, fonts and images: network first, so a deploy is
//     picked up straight away; the last good copy is used when offline (or
//     when the network hangs for more than a few seconds).
//   * A MEMBER's own sign-in status, workspace and leaderboard: network first,
//     last good copy when offline, so they can open their programme in the gym.
//
// What it deliberately does not do:
//   * It never stores the coach workspace (every member's records) on disk.
//   * It never touches POSTs. Offline logging is queued by member.js.
//   * It never stores URLs with a query string (invitation links carry a token).

const VERSION = "stc-v2";
const SHELL = VERSION + "-shell";
const DATA = VERSION + "-data";
const SLOW_NETWORK_MS = 4000;

const PRECACHE = [
  "/",
  "/styles.css",
  "/app.js",
  "/auth.js",
  "/member.js",
  "/data.js",
  "/icons.js",
  "/tests.js",
  "/ticker.js",
  "/theme.js",
  "/manifest.webmanifest",
  "/assets/logo-mark.png",
  "/assets/logo-mark-white.png",
  "/assets/favicon-192.png",
];

const MEMBER_DATA = ["/api/auth/status", "/api/workspace", "/api/leaderboard"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      // One at a time so a single missing file cannot block the install.
      await Promise.all(
        PRECACHE.map((url) =>
          fetch(url, { cache: "no-store" })
            .then((res) => (res.ok ? cache.put(url, res) : undefined))
            .catch(() => undefined),
        ),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith("stc-") && key !== SHELL && key !== DATA) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

// The page asks for this on sign-out and when a session expires.
self.addEventListener("message", (event) => {
  if (event.data === "stc-clear-data") event.waitUntil(caches.delete(DATA));
});

async function signedInRole(cache) {
  try {
    const res = await cache.match("/api/auth/status");
    const status = res ? await res.json() : null;
    return status && status.authenticated ? status.user.role : null;
  } catch {
    return null;
  }
}

async function memberData(request, path) {
  const cache = await caches.open(DATA);
  try {
    const res = await fetch(request);
    if (res.status === 401) {
      // Signed out elsewhere or expired: nothing cached may outlive that.
      await caches.delete(DATA);
    } else if (res.ok) {
      if (path === "/api/auth/status") {
        const status = await res.clone().json();
        if (status.authenticated && status.user.role === "member") {
          await cache.put(path, res.clone());
        } else {
          await caches.delete(DATA);
        }
      } else if ((await signedInRole(cache)) === "member") {
        await cache.put(path, res.clone());
      }
    }
    return res;
  } catch (err) {
    const cached = await cache.match(path);
    if (cached) return cached;
    throw err;
  }
}

async function shell(request, url) {
  const cache = await caches.open(SHELL);
  // Keyed on the path alone; anything with a query string is never stored.
  const key = url.pathname;
  const cached = await cache.match(key);
  const network = fetch(request).then((res) => {
    if (res.ok && res.type === "basic" && !url.search) cache.put(key, res.clone());
    return res;
  });
  if (!cached) return network;
  network.catch(() => undefined); // handled by the race below
  const slow = new Promise((resolve) => setTimeout(() => resolve(cached), SLOW_NETWORK_MS));
  return Promise.race([network.catch(() => cached), slow]);
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) {
    if (MEMBER_DATA.includes(url.pathname)) event.respondWith(memberData(request, url.pathname));
    return; // every other API call (videos, previews, health) goes straight to the network
  }
  if (request.headers.has("range")) return;
  event.respondWith(shell(request, url));
});
