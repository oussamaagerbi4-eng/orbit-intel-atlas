import "fake-indexeddb/auto";
import { Blob as NodeBlob } from "node:buffer";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEM_REGION_PACKS,
  OFFLINE_REGION_PACKS,
  cacheTileBlob,
  deleteOfflinePack,
  downloadOfflinePack,
  estimateDemPackBytes,
  estimatePackTileCount,
  getCachedTileBlob,
  getOfflineStorageStats,
  latLngToTile,
  tilesForBounds,
  type OfflineRegionPack,
} from "@/lib/offlineTiles";

// Node Blob survives fake-indexeddb structured clone; jsdom's does not.
Object.defineProperty(globalThis, "Blob", { value: NodeBlob, writable: true, configurable: true });

const tileBlob = () => new Blob([new Uint8Array([137, 80, 78, 71, 9, 9])], { type: "image/png" });

function stubFetchOk() {
  const fn = vi.fn(async () => ({
    ok: true,
    status: 200,
    blob: async () => tileBlob(),
  }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

const smallPack = (over: Partial<OfflineRegionPack>): OfflineRegionPack => ({
  id: "test-pack",
  countryCode: "TN",
  nameAr: "اختبار",
  nameFr: "Test",
  descAr: "",
  descFr: "",
  bounds: [[36.7, 10.0], [37.0, 10.4]],
  minZoom: 9,
  maxZoom: 9,
  layer: "standard",
  ...over,
});

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("DEM offline packs", () => {
  it("ship bounded Tunisia regions with sane tile counts and size estimates", () => {
    expect(DEM_REGION_PACKS.length).toBeGreaterThan(0);
    for (const pack of DEM_REGION_PACKS) {
      expect(pack.layer).toBe("dem");
      const count = estimatePackTileCount(pack);
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThan(1000);
      expect(estimateDemPackBytes(pack)).toBe(count * 48 * 1024);
    }
  });

  it("downloads DEM tiles into the dem layer and reports them in storage stats", async () => {
    stubFetchOk();
    const pack = smallPack({ id: "dem-test", layer: "dem" });
    const res = await downloadOfflinePack(pack);
    expect(res.ok).toBe(true);
    expect(res.saved).toBeGreaterThan(0);

    const { x: tx, y: ty } = latLngToTile(36.85, 10.2, 9);
    expect(await getCachedTileBlob("dem", 9, tx, ty)).not.toBeNull();

    const stats = await getOfflineStorageStats();
    expect(stats.layers["dem"]?.tiles).toBe(res.saved);
    expect(stats.packs.some((p) => p.packId === "dem-test" && p.layer === "dem")).toBe(true);
  });
});

describe("shared/runtime tile protection", () => {
  it("deleting a pack never deletes runtime-cached tiles", async () => {
    const { x: tx, y: ty } = latLngToTile(36.85, 10.2, 9);
    await cacheTileBlob("standard", 9, tx, ty, tileBlob());
    const before = await getOfflineStorageStats();
    expect(before.runtime.tiles).toBeGreaterThanOrEqual(1);

    stubFetchOk();
    const pack = smallPack({ id: "pack-over-runtime" });
    await downloadOfflinePack(pack);
    await deleteOfflinePack(pack.id);

    // The runtime tile (same coordinates) survives the pack deletion.
    expect(await getCachedTileBlob("standard", 9, tx, ty)).not.toBeNull();
  });

  it("tiles shared between overlapping packs survive deletion of one pack", async () => {
    stubFetchOk();
    const big = smallPack({
      id: "tn-overview",
      bounds: [[31.0, 9.0], [34.0, 11.5]],
      minZoom: 7,
      maxZoom: 8,
    });
    const subset = smallPack({
      id: "tn-south",
      bounds: [[32.0, 10.0], [33.0, 11.0]],
      minZoom: 8,
      maxZoom: 8,
    });
    await downloadOfflinePack(big);
    await downloadOfflinePack(subset);

    const { x: tx, y: ty } = latLngToTile(32.5, 10.5, 8);
    await deleteOfflinePack("tn-south");
    // Zoom-8 tile is also covered by tn-overview: reassigned, not deleted.
    expect(await getCachedTileBlob("standard", 8, tx, ty)).not.toBeNull();

    await deleteOfflinePack("tn-overview");
    expect(await getCachedTileBlob("standard", 8, tx, ty)).toBeNull();
  });
});

describe("persistence across reopen", () => {
  it("tiles survive a fresh module load against the same database", async () => {
    const { x: tx, y: ty } = latLngToTile(36.85, 10.2, 9);
    await cacheTileBlob("standard", 9, tx, ty, tileBlob(), "pack-reopen");

    vi.resetModules();
    const fresh = await import("@/lib/offlineTiles");
    const blob = await fresh.getCachedTileBlob("standard", 9, tx, ty);
    expect(blob).not.toBeNull();
    expect(blob?.size).toBe(tileBlob().size);
  });
});

describe("pack definitions remain shared with Geo2D", () => {
  it("standard packs are unchanged", () => {
    expect(OFFLINE_REGION_PACKS.map((p) => p.id)).toEqual([
      "tn-overview",
      "tn-grand-tunis",
      "tn-north",
      "tn-sahel-sfax",
      "tn-south",
    ]);
    expect(OFFLINE_REGION_PACKS.every((p) => p.layer === "standard")).toBe(true);
  });
});

describe("partial pack downloads", () => {
  const partialPack = () =>
    smallPack({
      id: "pack-partial",
      bounds: [
        [31.0, 9.0],
        [34.0, 11.5],
      ],
      minZoom: 8,
      maxZoom: 8,
    });

  function stubFetchAbortAfter(ac: AbortController, after: number) {
    let n = 0;
    const fn = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
      n += 1;
      if (n >= after) ac.abort();
      return { ok: true, status: 200, blob: async () => tileBlob() };
    });
    vi.stubGlobal("fetch", fn);
    return fn;
  }

  function stubFetchFailAfter(after: number) {
    let n = 0;
    const fn = vi.fn(async () => {
      n += 1;
      if (n > after) return { ok: false, status: 500, blob: async () => tileBlob() };
      return { ok: true, status: 200, blob: async () => tileBlob() };
    });
    vi.stubGlobal("fetch", fn);
    return fn;
  }

  it("cancellation after some tiles saves accurate partial metadata", async () => {
    const pack = partialPack();
    const total = estimatePackTileCount(pack);
    const ac = new AbortController();
    stubFetchAbortAfter(ac, 3);

    const res = await downloadOfflinePack(pack, undefined, ac.signal);
    expect(res.aborted).toBe(true);
    expect(res.ok).toBe(false);
    expect(res.complete).toBe(false);
    expect(res.saved).toBeGreaterThan(0);
    expect(res.saved).toBeLessThan(total);

    const stats = await getOfflineStorageStats();
    const meta = stats.packs.find((x) => x.packId === "pack-partial");
    expect(meta).toBeTruthy();
    expect(meta?.complete).toBe(false);
    expect(meta?.tileCount).toBe(res.saved);
    expect(meta?.sizeBytes).toBe(res.saved * tileBlob().size);
  });

  it("partial pack appears in stats and deletes cleanly", async () => {
    const pack = partialPack();
    const first = tilesForBounds(pack.bounds, pack.minZoom, pack.maxZoom)[0]!;
    expect(await getCachedTileBlob("standard", first.z, first.x, first.y)).not.toBeNull();

    await deleteOfflinePack("pack-partial");
    const stats = await getOfflineStorageStats();
    expect(stats.packs.some((x) => x.packId === "pack-partial")).toBe(false);
    expect(await getCachedTileBlob("standard", first.z, first.x, first.y)).toBeNull();
  });

  it("failure after some tiles also records a partial pack", async () => {
    const pack = partialPack();
    const total = estimatePackTileCount(pack);
    stubFetchFailAfter(3);

    const res = await downloadOfflinePack(pack);
    expect(res.aborted).toBe(false);
    expect(res.ok).toBe(false);
    expect(res.complete).toBe(false);
    expect(res.failed).toBeGreaterThan(0);

    const meta = (await getOfflineStorageStats()).packs.find((x) => x.packId === "pack-partial");
    expect(meta?.complete).toBe(false);
    expect(meta?.tileCount).toBeGreaterThan(0);
    expect(meta?.tileCount).toBeLessThan(total);
  });

  it("retry completes the pack with exact, non-duplicated metadata", async () => {
    const pack = partialPack();
    const total = estimatePackTileCount(pack);
    stubFetchOk();

    const res = await downloadOfflinePack(pack);
    expect(res.complete).toBe(true);
    expect(res.ok).toBe(true);

    const meta = (await getOfflineStorageStats()).packs.find((x) => x.packId === "pack-partial");
    expect(meta?.complete).toBe(true);
    expect(meta?.tileCount).toBe(total);
    expect(meta?.sizeBytes).toBe(total * tileBlob().size);
  });

  it("zero saved tiles creates no pack record", async () => {
    const pack = smallPack({
      id: "pack-empty",
      bounds: [
        [35.0, 9.0],
        [36.0, 10.5],
      ],
      minZoom: 8,
      maxZoom: 8,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 503, blob: async () => tileBlob() })),
    );
    const res = await downloadOfflinePack(pack);
    expect(res.ok).toBe(false);
    expect(res.complete).toBe(false);
    const stats = await getOfflineStorageStats();
    expect(stats.packs.some((x) => x.packId === "pack-empty")).toBe(false);
  });
});
