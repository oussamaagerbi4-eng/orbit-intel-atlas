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
    const registration = await navigator.serviceWorker.register(SW_URL);
    await navigator.serviceWorker.ready;
    // The worker only caches pages loaded after it took control, so store every
    // screen now: each one must open without internet.
    const cache = await caches.open(`workbox-runtime-${registration.scope}`);
    const paths = new Set<string>([window.location.pathname, ...Object.values(PAGE_PATHS)]);
    await Promise.all(
      [...paths].map(async (path) => {
        if (await cache.match(path)) return;
        await cache.add(path).catch(() => undefined);
      }),
    );
  } catch {
    // Offline support is best-effort; the app still works online.
  }
}
