// The only place the offline service worker is registered. It must never run in
// development or in Lovable previews: a cached copy there keeps serving old code.
import { PAGE_PATHS } from "@/lib/pages";

const SW_URL = "/sw.js";
const PREVIEW_SUFFIXES = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"];
const PREVIEW_LABEL = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;
const DEV_LABEL = /^project--.+-dev$/;
const BLOCKED_DOMAINS = ["lovableproject.com", "lovableproject-dev.com", "beta.lovable.dev"];

export function isOfflineAllowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (BLOCKED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) return false;
  const suffix = PREVIEW_SUFFIXES.find((s) => host.endsWith(s));
  if (suffix) {
    const label = host.split(".")[0] ?? "";
    if (PREVIEW_LABEL.test(label) || DEV_LABEL.test(label)) return false;
  }
  return true;
}

function inIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

async function unregisterAppWorkers(): Promise<void> {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(
    registrations
      .filter((r) => {
        const url = r.active?.scriptURL ?? r.waiting?.scriptURL ?? r.installing?.scriptURL ?? "";
        return url !== "" && new URL(url).pathname === SW_URL;
      })
      .map((r) => r.unregister()),
  );
}

/** Runtime cache for SSR navigation documents. Keep in sync with the
 *  navigation `cacheName` in vite.config.ts (Workbox runtime caching). */
export const OFFLINE_PAGES_CACHE = "tiu-pages";

/**
 * Refreshes the cached SSR document for every page path.
 *
 * Documents are only ever overwritten by a fresh successful response:
 * failures leave any existing offline copy untouched, so a flaky network or
 * a failed refresh can never destroy a working offline shell. Strings that
 * fail to fetch count as `failed` and are otherwise ignored.
 */
export async function refreshOfflinePages(
  fetchFn: typeof fetch = fetch,
  cacheName: string = OFFLINE_PAGES_CACHE,
  paths: readonly string[] = Object.values(PAGE_PATHS),
): Promise<{ cached: number; failed: number }> {
  const cache = await caches.open(cacheName);
  const settled = await Promise.allSettled(
    paths.map(async (path) => {
      const res = await fetchFn(path, { cache: "no-store" });
      if (!res.ok) throw new Error(`refresh failed for ${path}: ${res.status}`);
      await cache.put(path, res.clone());
    }),
  );
  let cached = 0;
  let failed = 0;
  for (const r of settled) {
    if (r.status === "fulfilled") cached += 1;
    else failed += 1;
  }
  return { cached, failed };
}

let refreshWired = false;

export async function registerOfflineSupport(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

  const refused =
    !import.meta.env.PROD ||
    inIframe() ||
    !isOfflineAllowedHost(window.location.hostname) ||
    new URLSearchParams(window.location.search).get("sw") === "off";

  if (refused) {
    await unregisterAppWorkers().catch(() => undefined);
    return;
  }

  try {
    await navigator.serviceWorker.register(SW_URL);
    await navigator.serviceWorker.ready;
    // The worker only caches pages loaded after it took control, so store
    // every screen now: each one must open without internet. Documents are
    // refreshed on every load (and again when connectivity returns) so the
    // cached HTML always matches the assets the current SW precached —
    // failures keep the previous copy. Best-effort: never blocks startup.
    void refreshOfflinePages().catch(() => undefined);
    if (!refreshWired) {
      refreshWired = true;
      window.addEventListener("online", () => {
        void refreshOfflinePages().catch(() => undefined);
      });
    }
  } catch {
    // Offline support is best-effort; the app still works online.
  }
}
