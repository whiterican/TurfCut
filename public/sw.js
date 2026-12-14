/*
 * Turfcut offline brief (M6). Keeps the signed-in worker's field pages —
 * Today, My shifts and the shift pages the app asks for — and the app's own
 * static files, so the app opens with no signal. Field actions themselves
 * are queued by the page (lib/offline-queue.ts), not here.
 *
 * - Pages: network first. The saved copy is used when the network fails,
 *   answers with a server error, or takes over 8 seconds (a weak signal).
 * - Only pages the app listed for the current worker are saved, and a copy
 *   is used for 72 hours at most.
 * - The copies belong to one person: they're deleted when another worker
 *   signs in on the phone, on sign-out, on the sign-in page, and when a
 *   field page redirects anywhere (signed out, someone else's session, or
 *   a login with no profile yet). An outage isn't a sign-out: the server
 *   answers 500 then (lib/outage.ts) and the saved copy is used.
 * - Static build files (/_next/static): cache first (their names change
 *   with every build).
 * - Never cached: API calls, server actions, data requests, other sites.
 */
// v3: drops any copy an older worker saved of a page that redirected.
const PAGES = "turfcut-pages-v3";
const STATIC = "turfcut-static-v1";
const META = "turfcut-meta-v1";
// No trailing slash: Next.js redirects "/shifts/" to "/shifts", and a
// redirect on a field page reads as "signed out" below.
const FIELD = /^\/(?:dashboard|shifts(?:\/[0-9a-f-]{36})?|shifts\/turf)$/i;
const MAX_AGE_MS = 72 * 3_600_000;
const RESAVE_MS = 5 * 60_000;
const NETWORK_WAIT_MS = 8_000;
const MAX_STATIC = 400;

// Who the saved pages belong to and which paths may be saved. Kept in a
// cache too, because the browser stops idle service workers.
let state = null;
async function getState() {
  if (state) return state;
  try {
    const r = await (await caches.open(META)).match("/__state");
    state = r ? await r.json() : null;
  } catch {
    state = null;
  }
  state ??= { user: null, allowed: [] };
  return state;
}
async function setState(next) {
  state = next;
  try {
    await (await caches.open(META)).put("/__state", new Response(JSON.stringify(next), { headers: { "Content-Type": "application/json" } }));
  } catch {
    // kept in memory only
  }
}
/** Bumped whenever the saved pages are wiped, so a save already under way doesn't put one back. */
let generation = 0;
async function forget() {
  generation++;
  await caches.delete(PAGES);
  await setState({ user: null, allowed: [] });
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith("turfcut-") && ![PAGES, STATIC, META].includes(k)) await caches.delete(k);
      await self.clients.claim();
    })()
  );
});

/** The app's sign-in page, given a URL or a path relative to the app. */
const isLoginUrl = (u) => {
  try {
    const url = new URL(u, self.location.origin);
    return url.origin === self.location.origin && url.pathname === "/login";
  } catch {
    return false;
  }
};
const bouncedToLogin = (res) => res.type === "opaqueredirect" || (res.redirected && isLoginUrl(res.url));

/**
 * Where a page sends the browser when it redirected after streaming began
 * (behind a loading screen, the status is already 200, so Next.js adds
 * <meta id="__next-page-redirect" content="1;url=/login">), or null.
 * Field pages keep no loading screen (or other Suspense boundary) so they
 * answer with a real redirect, 404 or 500; this is the backstop if one is
 * ever added. Only &amp; is decoded; the target only says a redirect happened.
 */
function streamedRedirect(html) {
  const tag = /<meta\b[^>]*\bid="__next-page-redirect"[^>]*>/i.exec(html);
  if (!tag) return null;
  const to = /\bcontent="\d+;url=([^"]*)"/i.exec(tag[0]);
  return to ? to[1].replace(/&amp;/g, "&") : "";
}

async function savePage(path, res) {
  const gen = generation;
  if (bouncedToLogin(res)) return forget(); // signed out
  if (res.status === 404) {
    await (await caches.open(PAGES)).delete(path).catch(() => {});
    return;
  }
  if (!res.ok || res.type !== "basic" || res.redirected) return;
  try {
    const html = await res.text();
    // Checked before who may save what. Like a real redirect (any one reads as
    // "signed out" above), a streamed one wipes: it may lead to /login or to
    // /welcome (someone else, with no profile yet), and is never saved.
    if (streamedRedirect(html) !== null) return forget();
    const s = await getState();
    if (!s.user || !s.allowed.includes(path)) return;
    if (gen !== generation) return; // wiped meanwhile
    const headers = new Headers(res.headers);
    headers.set("x-turfcut-saved-at", String(Date.now()));
    const pages = await caches.open(PAGES);
    if (gen !== generation) return; // wiped while opening: don't bring the page back
    await pages.put(path, new Response(html, { status: res.status, headers }));
    // A saved page is no use offline without its own scripts and styles.
    await saveAssets(html);
  } catch {
    // storage full or blocked: the page still works online
  }
}

function briefAssets(html) {
  const urls = new Set();
  for (const m of html.match(/\/_next\/static\/[^"'\s)<>\\]+/g) ?? []) {
    const u = new URL(m, self.location.origin);
    // Only the app's own build files, however the text was written.
    if (u.origin === self.location.origin && u.pathname.startsWith("/_next/static/") && !u.pathname.includes("..")) urls.add(u.pathname + u.search);
  }
  return urls;
}

async function saveAssets(html) {
  const cache = await caches.open(STATIC);
  for (const u of briefAssets(html)) {
    if (await cache.match(u)) continue;
    try {
      const r = await fetch(u);
      if (r.ok) await cache.put(u, r);
    } catch {
      // offline: next visit
    }
  }
  await trimStatic(cache);
}

/** Old builds' files pile up: keep the newest MAX_STATIC. */
async function trimStatic(cache) {
  try {
    const keys = await cache.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_STATIC))) await cache.delete(k);
  } catch {
    // nothing to trim
  }
}

async function savedCopy(path) {
  const hit = await caches.match(path, { cacheName: PAGES });
  if (!hit) return null;
  const at = Number(hit.headers.get("x-turfcut-saved-at"));
  if (!Number.isFinite(at) || Date.now() - at > MAX_AGE_MS) return null;
  return hit;
}

/** Read-only: verify a fresh brief and its embedded build assets for this worker. */
async function briefIsSaved(user, path) {
  const gen = generation;
  const s = await getState();
  if (s.user !== user || !s.allowed.includes(path)) return false;
  const copy = await savedCopy(path);
  if (!copy) return false;
  const assets = briefAssets(await copy.text());
  if (!assets.size) return false;
  const hits = await Promise.all([...assets].map((url) => caches.match(url, { cacheName: STATIC })));
  const current = await getState();
  return gen === generation && current.user === user && current.allowed.includes(path) && hits.every((hit) => hit?.ok);
}

/*
 * The page shown when a screen was not saved and there is no signal. It has none of the app's
 * tabs, so it must never be a dead end (Caden, Nov 11: "the app won't let me switch between
 * screens"): it goes back to the screen you were on, offers the saved field pages as full-width
 * buttons, and reopens the page you asked for by itself as soon as the network answers.
 */
function offlinePage() {
  const btn = "display:block;box-sizing:border-box;width:100%;min-height:48px;margin:0 0 12px;padding:13px 16px;border-radius:999px;font:600 16px system-ui;text-align:center;text-decoration:none;cursor:pointer";
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Turfcut</title>
<body style="font:16px system-ui;background:#1c142c;color:#f8f8f4;padding:32px 16px;max-width:32rem;margin:auto"><main>
<svg viewBox="0 0 96 96" width="88" height="88" aria-hidden="true" style="display:block;margin:8px 0 16px" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path stroke="#b9b0c4" opacity=".55" d="M30 30a26 26 0 0 1 36 0M22 22a38 38 0 0 1 52 0M20 84h56"/><circle fill="#82bc9b" cx="48" cy="52" r="17"/><path stroke="#f8f8f4" d="M48 80c-10-11-18-19-18-28a18 18 0 0 1 36 0c0 9-8 17-18 28zM41 49l14 8M55 49l-14 8"/></svg><h1 style="font-size:24px">No signal</h1><p>This screen needs a connection. It opens by itself when your signal is back. Today, My schedule and your shift pages work without one, once you have opened them with signal.</p>
<p id="state" role="status" style="color:#b9b0c4;min-height:1.5em">Waiting for signal…</p>
<button type="button" id="back" style="${btn};border:0;background:#157a46;color:#fff">Go back</button>
<a href="/dashboard" style="${btn};border:1px solid #8b7fa0;color:#f8f8f4">Today</a>
<a href="/shifts" style="${btn};border:1px solid #8b7fa0;color:#f8f8f4">My schedule</a>
<button type="button" id="again" style="${btn};border:1px solid #8b7fa0;background:none;color:#f8f8f4">Try again</button>
<script>
(function () {
  var state = document.getElementById("state"), busy = false;
  function say(text) { if (state.textContent !== text) state.textContent = text; }
  // At most one automatic reload every 10 seconds, so a link that answers the small probe but
  // drops the page cannot spin. Try again is exempt: the person asked.
  function mayReload() {
    try {
      var last = Number(sessionStorage.getItem("turfcut-offline-reload")) || 0;
      if (Date.now() - last < 10000) return false;
      sessionStorage.setItem("turfcut-offline-reload", String(Date.now()));
    } catch (e) {}
    return true;
  }
  // The probe asks for a small fixed file, never this address: asking for the page would run it
  // (and spend a one-time sign-in link). HEAD skips the service worker, so it only succeeds when
  // the network really answers. It gives up after 8 seconds.
  function retry(told) {
    if (busy) return;
    busy = true;
    if (told) say("Checking…");
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 8000);
    fetch("/sw.js", { method: "HEAD", cache: "no-store", signal: stop.signal })
      .then(function (r) { if (!r.ok) throw new Error("no answer"); })
      .then(function () { clearTimeout(timer); busy = false; if (told || mayReload()) location.reload(); })
      .catch(function () { clearTimeout(timer); busy = false; say(told ? "Still no signal." : "Waiting for signal…"); });
  }
  document.getElementById("again").onclick = function () { retry(true); };
  // Back to the screen you were on; if there is nowhere to go back to, Today.
  var moved = false;
  document.getElementById("back").onclick = function () {
    history.back();
    setTimeout(function () { if (!moved) location.href = "/dashboard"; }, 700);
  };
  // Going back can change the address without loading the screen it names: load it.
  addEventListener("popstate", function () { moved = true; location.reload(); });
  addEventListener("online", function () { retry(false); });
  addEventListener("pageshow", function (e) { if (e.persisted) busy = false; retry(false); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) retry(false); });
  setInterval(function () { retry(false); }, 5000);
})();
</script></main></body></html>`,
    {
      status: 503,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "frame-ancestors 'none'", "X-Content-Type-Options": "nosniff" },
    }
  );
}

async function cacheFirstStatic(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    try {
      await (await caches.open(STATIC)).put(req, res.clone());
    } catch {
      // not saved; the response still goes back
    }
  }
  return res;
}

/** Network first; the saved copy on failure, a server error or a slow answer. */
async function fieldPage(e, url) {
  const path = url.pathname;
  // Cloned before the page gets the response; saved even if the copy answers first. A query variant
  // (the schedule's Past view) is never saved over the plain page: the brief is the Upcoming list.
  const fetched = fetch(e.request).then((res) => ({ res, copy: url.search ? null : res.clone() }));
  e.waitUntil(fetched.then(({ copy }) => (copy ? savePage(path, copy) : undefined)).catch(() => {}));
  const network = fetched.then(({ res }) => res);
  network.catch(() => {}); // a failure after the saved copy was served is expected
  const slow = new Promise((resolve) => setTimeout(() => resolve("slow"), NETWORK_WAIT_MS));
  try {
    const first = await Promise.race([network, slow]);
    if (first === "slow") {
      const copy = await savedCopy(path);
      return copy ?? (await network);
    }
    if (first.status >= 500) return (await savedCopy(path)) ?? first;
    return first;
  } catch {
    return (await savedCopy(path)) ?? offlinePage();
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(cacheFirstStatic(req));
    return;
  }
  if (req.mode !== "navigate") return;
  // The sign-in pages mean nobody (or somebody else) is signed in now.
  if (/^\/(login|signup)(\/|$)/.test(url.pathname)) e.waitUntil(forget());
  if (FIELD.test(url.pathname)) {
    e.respondWith(fieldPage(e, url));
    return;
  }
  // Every other page: the network, or the app's own "no signal" page.
  e.respondWith(fetch(req).catch(() => offlinePage()));
});

self.addEventListener("message", (e) => {
  const d = e.data;
  if (!d || typeof d !== "object") return;
  if (d.type === "shift-brief-status") {
    const port = e.ports[0];
    if (!port || typeof d.user !== "string" || typeof d.path !== "string" || !/^\/shifts\/[0-9a-f-]{36}$/i.test(d.path)) return;
    e.waitUntil(briefIsSaved(d.user, d.path).catch(() => false).then((saved) => port.postMessage({ saved })));
    return;
  }
  if (d.type === "forget") {
    e.waitUntil(forget());
    return;
  }
  /* After the page synced field entries: save its fresh copy now. */
  if (d.type === "refresh" && typeof d.user === "string" && typeof d.path === "string") {
    e.waitUntil(
      (async () => {
        const s = await getState();
        if (s.user !== d.user || !s.allowed.includes(d.path)) return;
        try {
          await savePage(d.path, await fetch(new Request(d.path, { credentials: "same-origin", redirect: "manual", headers: { Accept: "text/html" } })));
        } catch {
          // offline: the next visit saves it
        }
      })()
    );
    return;
  }
  /* The page lists the worker's field pages to keep (and save now). */
  if (d.type !== "save-pages" || typeof d.user !== "string" || !Array.isArray(d.paths)) return;
  e.waitUntil(
    (async () => {
      const s = await getState();
      if (s.user !== d.user) await forget(); // someone else's pages
      const paths = d.paths.filter((p) => typeof p === "string" && FIELD.test(p)).slice(0, 12);
      await setState({ user: d.user, allowed: paths });
      // Drop saved pages that aren't on the list any more.
      try {
        const cache = await caches.open(PAGES);
        for (const k of await cache.keys()) if (!paths.includes(new URL(k.url).pathname)) await cache.delete(k);
      } catch {
        // nothing saved
      }
      for (const p of paths) {
        const copy = await savedCopy(p);
        const at = copy ? Number(copy.headers.get("x-turfcut-saved-at")) : 0;
        if (Date.now() - at < RESAVE_MS) continue; // saved moments ago
        try {
          const res = await fetch(new Request(p, { credentials: "same-origin", redirect: "manual", headers: { Accept: "text/html" } }));
          await savePage(p, res);
        } catch {
          // offline: try again next visit
        }
      }
    })()
  );
});
