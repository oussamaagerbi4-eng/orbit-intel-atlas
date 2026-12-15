import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { latLngToTile } from "@/lib/offlineTiles";
import { benchPMTiles, createBlobPMTiles } from "@/lib/pmtilesSpike";

async function fixturePMTiles() {
  const bytes = readFileSync(resolve(process.cwd(), "public/tunis-spike.pmtiles"));
  return createBlobPMTiles(new Blob([bytes]));
}

describe("synthetic Grand Tunis PMTiles fixture", () => {
  it("exposes header zooms, bounds and metadata", async () => {
    const pmtiles = await fixturePMTiles();
    const header = await pmtiles.getHeader();
    expect(header.minZoom).toBe(10);
    expect(header.maxZoom).toBe(14);
    expect(header.tileType).toBe(2); // PNG
    expect(header.minLon).toBeCloseTo(9.98, 4);
    expect(header.maxLat).toBeCloseTo(36.96, 4);
    const metadata = (await pmtiles.getMetadata()) as { name?: string };
    expect(metadata.name).toContain("spike fixture");
  });

  it("returns PNG bytes for in-bounds tiles and undefined outside", async () => {
    const pmtiles = await fixturePMTiles();
    const c = latLngToTile(36.8065, 10.1815, 12);
    const signal = new AbortController().signal;
    const tile = await pmtiles.getZxy(12, c.x, c.y, signal);
    expect(tile).toBeDefined();
    const png = new Uint8Array(tile!.data);
    expect(png[0]).toBe(0x89);
    expect(png[1]).toBe(0x50); // 'P'

    const outside = await pmtiles.getZxy(12, 0, 0, signal);
    expect(outside).toBeUndefined();
  });

  it("honors abort signals and benchmarks cold/warm reads", async () => {
    const pmtiles = await fixturePMTiles();
    const ac = new AbortController();
    ac.abort();
    await expect(pmtiles.getZxy(12, 2163, 1597, ac.signal)).rejects.toBeTruthy();

    const tiles = [10, 11, 12, 13, 14].map((z) => {
      const t = latLngToTile(36.8065, 10.1815, z);
      return { z, x: t.x, y: t.y };
    });
    const bench = await benchPMTiles(pmtiles, tiles);
    expect(bench.tileBytes).toBeGreaterThan(0);
    expect(bench.aborted).toBe(true);
    expect(bench.coldMs).toBeGreaterThanOrEqual(0);
  });
});
