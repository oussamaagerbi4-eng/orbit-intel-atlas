import { describe, expect, it, vi } from "vitest";

import { OFFLINE_PAGES_CACHE, isOfflineAllowedHost, refreshOfflinePages } from "@/lib/register-sw";
import { PAGE_PATHS } from "@/lib/pages";

describe("offline support hosts", () => {
  it("is refused on Lovable previews", () => {
    expect(isOfflineAllowedHost("id-preview--94474813-6652-44c4-b37d-d571cb7d03fc.lovable.app")).toBe(false);
    expect(isOfflineAllowedHost("preview--tiu.lovable.app")).toBe(false);
    expect(isOfflineAllowedHost("project--94474813-dev.lovable.app")).toBe(false);
    expect(isOfflineAllowedHost("abc.lovableproject.com")).toBe(false);
  });

  it("is allowed on the published site and custom domains", () => {
    expect(isOfflineAllowedHost("tiu.lovable.app")).toBe(true);
    expect(isOfflineAllowedHost("tiu.example.com")).toBe(true);
    expect(isOfflineAllowedHost("preview-v2--shop.example.com")).toBe(true);
  });
});

describe("refreshOfflinePages", () => {
  class FakeCache {
    store = new Map<string, string>();
    async match(key: string) {
      const body = this.store.get(key);
      return body === undefined ? undefined : new Response(body);
    }
    async put(key: string, res: Response) {
      this.store.set(key, await res.text());
    }
    async add(key: string) {
      this.store.set(key, "added");
    }
  }

  function stubCaches(cache: InstanceType<typeof FakeCache>) {
    vi.stubGlobal("caches", {
      open: vi.fn(async () => cache),
      match: async () => undefined,
    });
  }

  it("caches every PAGE_PATHS document under the shared runtime cache name", async () => {
    const cache = new FakeCache();
    stubCaches(cache);
    const fetchFn = vi.fn(async (path: string | URL | Request) => new Response(`doc:${String(path)}`));

    const res = await refreshOfflinePages(fetchFn as typeof fetch);

    const paths = Object.values(PAGE_PATHS);
    expect(res).toEqual({ cached: paths.length, failed: 0 });
    for (const p of paths) expect(cache.store.get(p)).toBe(`doc:${p}`);
    expect(OFFLINE_PAGES_CACHE).toBe("tiu-pages");
    vi.unstubAllGlobals();
  });

  it("failed refreshes never destroy valid offline copies", async () => {
    const cache = new FakeCache();
    cache.store.set("/geo", "previous-good-doc");
    stubCaches(cache);
    const fetchFn = vi.fn(async () => {
      throw new Error("network down");
    });

    const res = await refreshOfflinePages(fetchFn as typeof fetch, OFFLINE_PAGES_CACHE, ["/geo"]);

    expect(res).toEqual({ cached: 0, failed: 1 });
    expect(cache.store.get("/geo")).toBe("previous-good-doc");
    vi.unstubAllGlobals();
  });

  it("non-OK responses count as failures and leave the old copy untouched", async () => {
    const cache = new FakeCache();
    cache.store.set("/", "old-doc");
    stubCaches(cache);
    const fetchFn = vi.fn(async () => new Response("oops", { status: 503 }));

    const res = await refreshOfflinePages(fetchFn as typeof fetch, OFFLINE_PAGES_CACHE, ["/"]);

    expect(res).toEqual({ cached: 0, failed: 1 });
    expect(cache.store.get("/")).toBe("old-doc");
    vi.unstubAllGlobals();
  });

  it("a successful refresh overwrites a stale document for the same route", async () => {
    const cache = new FakeCache();
    cache.store.set("/geo", "stale-doc");
    stubCaches(cache);
    const fetchFn = vi.fn(async () => new Response("fresh-doc"));

    const res = await refreshOfflinePages(fetchFn as typeof fetch, OFFLINE_PAGES_CACHE, ["/geo"]);

    expect(res).toEqual({ cached: 1, failed: 0 });
    expect(cache.store.get("/geo")).toBe("fresh-doc");
    vi.unstubAllGlobals();
  });
});
