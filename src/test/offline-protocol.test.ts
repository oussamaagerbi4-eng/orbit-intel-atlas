import "fake-indexeddb/auto";
import { Blob as NodeBlob } from "node:buffer";
import { describe, expect, it, vi } from "vitest";

import {
  handleOfflineTileRequest,
  offlineTileTemplate,
  offlineTileUrl,
  onDemLoadStatus,
  registerOfflineTileProtocol,
} from "@/lib/offlineProtocol";
import { cacheTileBlob, getCachedTileBlob } from "@/lib/offlineTiles";
import { loadAdminBoundaries } from "@/lib/adminBoundaries";
import { getData, putData } from "@/lib/fileStore";

// Node Blob survives fake-indexeddb structured clone; jsdom's does not.
Object.defineProperty(globalThis, "Blob", { value: NodeBlob, writable: true, configurable: true });

const tileBytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

function okFetch(blob: Blob) {
  return vi.fn(async () => ({
    ok: true,
    status: 200,
    blob: async () => blob,
  })) as unknown as typeof fetch;
}

describe("offline tile protocol", () => {
  it("builds tiu-tile urls", () => {
    expect(offlineTileUrl("standard", 6, 32, 24)).toBe("tiu-tile://standard/6/32/24");
    expect(offlineTileTemplate("dem")).toBe("tiu-tile://dem/{z}/{x}/{y}");
  });

  it("serves cache hits without touching the network", async () => {
    await cacheTileBlob("standard", 6, 32, 24, new Blob([tileBytes], { type: "image/png" }));
    const fetchFn = okFetch(new Blob(["network"]));
    const res = await handleOfflineTileRequest("tiu-tile://standard/6/32/24", fetchFn);
    expect(res.status).toBe(200);
    expect(Array.from(new Uint8Array(await res.arrayBuffer()))).toEqual(Array.from(tileBytes));
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("fetches on miss, caches the tile, then serves it from cache", async () => {
    const url = "tiu-tile://standard/6/33/25";
    expect(await getCachedTileBlob("standard", 6, 33, 25)).toBeNull();
    const fetchFn = okFetch(new Blob([tileBytes], { type: "image/png" }));

    const first = await handleOfflineTileRequest(url, fetchFn);
    expect(first.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(String((fetchFn as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]?.[0])).toContain(
      "tile.openstreetmap.org/6/33/25",
    );

    const cached = await getCachedTileBlob("standard", 6, 33, 25);
    expect(cached?.size).toBe(tileBytes.byteLength);

    const second = await handleOfflineTileRequest(url, fetchFn);
    expect(second.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(1); // still one network call
  });

  it("offline miss: raster gets a transparent tile, DEM gets an error (no elevation spikes)", async () => {
    const offline = vi.fn(async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;

    const std = await handleOfflineTileRequest("tiu-tile://standard/6/34/26", offline);
    expect(std.status).toBe(200);
    expect(std.headers.get("Content-Type")).toBe("image/png");
    expect((await std.arrayBuffer()).byteLength).toBeGreaterThan(0);

    const dem = await handleOfflineTileRequest("tiu-tile://dem/11/1000/900", offline);
    expect(dem.status).toBe(404);
  });

  it("aborts a hanging tile fetch after the timeout instead of hanging forever", async () => {
    const hanging = vi.fn(
      (_url: string, init?: { signal?: AbortSignal }) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    ) as unknown as typeof fetch;

    const std = await handleOfflineTileRequest("tiu-tile://standard/6/40/27", hanging, 20);
    expect(std.status).toBe(200); // transparent raster fallback, not a hang
    expect(hanging).toHaveBeenCalledTimes(1);
    const init = (hanging as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]?.[1] as
      | { signal?: unknown }
      | undefined;
    expect(init?.signal).toBeInstanceOf(AbortSignal);

    const dem = await handleOfflineTileRequest("tiu-tile://dem/11/1001/901", hanging, 20);
    expect(dem.status).toBe(404); // DEM error fallback, not a hang
  });

  it("rejects malformed tile urls", async () => {
    const fetchFn = okFetch(new Blob(["x"]));
    expect((await handleOfflineTileRequest("tiu-tile://aerial/6/32/24", fetchFn)).status).toBe(404);
    expect((await handleOfflineTileRequest("tiu-tile://standard/6/999/24", fetchFn)).status).toBe(404);
    expect((await handleOfflineTileRequest("not a url", fetchFn)).status).toBe(404);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("registers the protocol handler exactly once", async () => {
    const addProtocol = vi.fn();
    registerOfflineTileProtocol(addProtocol);
    registerOfflineTileProtocol(addProtocol);
    expect(addProtocol).toHaveBeenCalledTimes(1);
    expect(addProtocol.mock.calls[0]?.[0]).toBe("tiu-tile");
  });
});

describe("DEM load status reporting", () => {
  it("reports failure for failed DEM fetches and success for served DEM tiles, ignoring raster layers", async () => {
    const calls: boolean[] = [];
    onDemLoadStatus((ok) => calls.push(ok));
    try {
      const offline = vi.fn(async () => {
        throw new Error("network down");
      }) as unknown as typeof fetch;
      const miss = await handleOfflineTileRequest("tiu-tile://dem/11/1004/903", offline);
      expect(miss.status).toBe(404);
      expect(calls).toEqual([false]);

      // Non-DEM failures must not be reported as DEM outcomes.
      const stdMiss = await handleOfflineTileRequest("tiu-tile://standard/6/41/27", offline);
      expect(stdMiss.status).toBe(200);
      expect(calls).toEqual([false]);

      const ok = await handleOfflineTileRequest(
        "tiu-tile://dem/11/1003/902",
        okFetch(new Blob([tileBytes], { type: "image/png" })),
      );
      expect(ok.status).toBe(200);
      expect(calls).toEqual([false, true]);

      // Cache hit also reports success.
      const hit = await handleOfflineTileRequest("tiu-tile://dem/11/1003/902", offline);
      expect(hit.status).toBe(200);
      expect(calls).toEqual([false, true, true]);
    } finally {
      onDemLoadStatus(null);
    }
  });
});

describe("ensureRTLTextPlugin", () => {
  async function freshEnsure() {
    // Fresh module instance so the one-time guard starts unset per case.
    vi.resetModules();
    const mod = await import("@/lib/offlineProtocol");
    return mod.ensureRTLTextPlugin;
  }

  it("calls the setter once with the plugin URL and lazy=true; repeats are no-ops", async () => {
    const ensure = await freshEnsure();
    const setter = vi.fn(async () => undefined);
    ensure(setter, "local-plugin.js");
    ensure(setter, "local-plugin.js");
    ensure(setter, "local-plugin.js", () => "unavailable");
    expect(setter).toHaveBeenCalledTimes(1);
    expect(setter).toHaveBeenCalledWith("local-plugin.js", true);
  });

  it("skips when a plugin is already registered, without consuming the one-time guard", async () => {
    const ensure = await freshEnsure();
    const setter = vi.fn(async () => undefined);
    ensure(setter, "local-plugin.js", () => "loaded");
    expect(setter).not.toHaveBeenCalled();
    ensure(setter, "local-plugin.js", () => "unavailable");
    expect(setter).toHaveBeenCalledTimes(1);
  });

  it("swallows async rejection from the setter", async () => {
    const ensure = await freshEnsure();
    const setter = vi.fn(async () => {
      throw new Error("plugin load failed");
    });
    expect(() => ensure(setter, "local-plugin.js")).not.toThrow();
    // Let the rejected promise settle; an unhandled rejection would fail the run.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(setter).toHaveBeenCalledTimes(1);
  });

  it("swallows a synchronous throw from the setter", async () => {
    const ensure = await freshEnsure();
    const setter = vi.fn(() => {
      throw new Error("sync failure");
    });
    expect(() => ensure(setter, "local-plugin.js")).not.toThrow();
    expect(setter).toHaveBeenCalledTimes(1);
  });
});

describe("admin boundary loader", () => {
  const fc = {
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: { name: "Tunis" }, geometry: null }],
  };

  it("serves cached boundaries from IndexedDB without fetching", async () => {
    await putData("geoBoundariesTnGovV1", fc);
    const fetchFn = vi.fn(async () => {
      throw new Error("should not be called");
    }) as unknown as typeof fetch;
    await expect(loadAdminBoundaries("governorates", fetchFn)).resolves.toEqual(fc);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("fetches, validates and caches boundaries on miss", async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      json: async () => fc,
    })) as unknown as typeof fetch;
    await expect(loadAdminBoundaries("delegations", fetchFn)).resolves.toEqual(fc);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(String((fetchFn as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]?.[0])).toContain(
      "tunisia-delegations.geojson",
    );
    await expect(getData("geoBoundariesTnDelV1")).resolves.toEqual(fc);
  });

  it("returns null for invalid boundary payloads", async () => {
    await putData("geoBoundariesTnGovV1", null);
    const fetchFn = vi.fn(async () => ({
      ok: true,
      json: async () => ({ hello: 1 }),
    })) as unknown as typeof fetch;
    await expect(loadAdminBoundaries("governorates", fetchFn)).resolves.toBeNull();
  });
});
