import { describe, expect, it, vi } from "vitest";
import { PMTiles } from "pmtiles";

import type { OfflineRegionMeta } from "@/lib/offlineRegions";
import {
  applyRegionSymbolVisibility,
  buildRegionStyleLayers,
  regionSourceId,
  regionTileUrl,
  satelliteLayerId,
  satelliteSourceId,
  syncRegionsToMapLibre,
  syncSatelliteToMapLibre,
  type RegionMapLike,
} from "@/lib/offlineRegionsMaplibre";

const meta = (over: Partial<OfflineRegionMeta>): OfflineRegionMeta => ({
  id: "base",
  name: "base",
  fileName: "region-base.pmtiles",
  sizeBytes: 10,
  minZoom: 0,
  maxZoom: 11,
  bounds: [7.22, 29.93, 11.9, 37.85],
  visible: true,
  importedAt: 1,
  ...over,
});

const base = meta({ id: "base" });
const tunis = meta({
  id: "tunis",
  name: "tunis",
  minZoom: 12,
  maxZoom: 15,
  bounds: [9.88, 36.57, 10.47, 37.07],
  importedAt: 2,
});

function fakePmtiles(id: string): PMTiles {
  return new PMTiles({
    getKey: () => id,
    getBytes: async () => ({ data: new ArrayBuffer(0) }),
  });
}

class FakeMap implements RegionMapLike {
  sources = new Map<string, unknown>();
  layers: Array<{ id: string; type: string; source?: string; paint?: Record<string, unknown> }> = [
    { id: "bg", type: "background" },
    { id: "tunisia-line", type: "line", source: "tunisia" },
  ];
  layoutCalls: Array<[string, string, unknown]> = [];
  paintCalls: Array<[string, string, unknown]> = [];

  getStyle() {
    return { layers: this.layers };
  }
  getLayer(id: string) {
    return this.layers.find((l) => l.id === id);
  }
  getSource(id: string) {
    return this.sources.get(id);
  }
  addSource(id: string, source: unknown) {
    this.sources.set(id, source);
  }
  removeSource(id: string) {
    this.sources.delete(id);
  }
  addLayer(layer: { id: string; type: string; source?: string }, beforeId?: string) {
    const idx = beforeId ? this.layers.findIndex((l) => l.id === beforeId) : this.layers.length;
    this.layers.splice(idx < 0 ? this.layers.length : idx, 0, layer);
  }
  removeLayer(id: string) {
    this.layers = this.layers.filter((l) => l.id !== id);
  }
  setLayoutProperty(layerId: string, name: string, value: unknown) {
    this.layoutCalls.push([layerId, name, value]);
  }
  setPaintProperty(layerId: string, name: string, value: unknown) {
    this.paintCalls.push([layerId, name, value]);
    const layer = this.layers.find((l) => l.id === layerId);
    if (layer) layer.paint = { ...layer.paint, [name]: value };
  }
}

function fakeMaplibregl() {
  return { addProtocol: vi.fn(), removeProtocol: vi.fn() };
}

describe("region MapLibre style layers", () => {
  it("namespaces layer ids per region and points them at the region source", () => {
    const layers = buildRegionStyleLayers(tunis, { lang: "ar", isBottom: false });
    expect(layers.length).toBeGreaterThan(10);
    for (const layer of layers) {
      expect(layer.id.startsWith("tunis:")).toBe(true);
      expect((layer as { source?: string }).source).toBe(regionSourceId("tunis"));
    }
    expect(regionTileUrl("tunis")).toBe("pmtiles://tunis/{z}/{x}/{y}");
  });

  it("keeps the background only on the bottom (base) region", () => {
    const baseLayers = buildRegionStyleLayers(base, { lang: "fr", isBottom: true });
    const detailLayers = buildRegionStyleLayers(tunis, { lang: "fr", isBottom: false });
    expect(baseLayers.some((l) => l.type === "background")).toBe(true);
    expect(detailLayers.some((l) => l.type === "background")).toBe(false);
    // Same paint definitions: fills/roads colours match at the seam.
    const water = (ls: typeof baseLayers) =>
      ls.find((l) => (l as { "source-layer"?: string })["source-layer"] === "water");
    expect(water(baseLayers)?.id.replace("base:", "")).toBe(
      water(detailLayers)?.id.replace("tunis:", ""),
    );
  });
});

describe("syncRegionsToMapLibre", () => {
  it("adds sources + layers widest-first below the anchor layer, protocol once", () => {
    const map = new FakeMap();
    const gl = fakeMaplibregl();
    const entries = [
      { meta: tunis, pmtiles: fakePmtiles("tunis") },
      { meta: base, pmtiles: fakePmtiles("base") },
    ];
    syncRegionsToMapLibre(map, gl, entries, { lang: "ar", beforeId: "tunisia-line" });
    // Idempotent second sync: no duplicate protocol registration, no dup layers.
    syncRegionsToMapLibre(map, gl, entries, { lang: "ar", beforeId: "tunisia-line" });

    expect(gl.addProtocol).toHaveBeenCalledTimes(1);
    expect(gl.addProtocol).toHaveBeenCalledWith("pmtiles", expect.anything());
    expect(map.sources.has(regionSourceId("base"))).toBe(true);
    expect(map.sources.has(regionSourceId("tunis"))).toBe(true);
    const src = map.sources.get(regionSourceId("tunis")) as { bounds?: number[]; minzoom?: number };
    expect(src.bounds).toEqual(tunis.bounds);
    expect(src.minzoom).toBe(12);

    const ids = map.layers.map((l) => l.id);
    expect(ids.filter((id) => id.startsWith("base:"))).toHaveLength(
      new Set(ids.filter((id) => id.startsWith("base:"))).size,
    );
    const baseLast = Math.max(...ids.map((id, i) => (id.startsWith("base:") ? i : -1)));
    const tunisFirst = ids.findIndex((id) => id.startsWith("tunis:"));
    const anchor = ids.indexOf("tunisia-line");
    expect(baseLast).toBeLessThan(tunisFirst);
    expect(ids.indexOf(ids[tunisFirst]!)).toBeLessThan(anchor);
    expect(ids[ids.length - 1]).toBe("tunisia-line");
  });

  it("removes sources and layers for deleted or hidden regions", () => {
    const map = new FakeMap();
    const gl = fakeMaplibregl();
    syncRegionsToMapLibre(
      map,
      gl,
      [
        { meta: base, pmtiles: fakePmtiles("base") },
        { meta: tunis, pmtiles: fakePmtiles("tunis") },
      ],
      { lang: "ar", beforeId: "tunisia-line" },
    );
    expect(map.sources.has(regionSourceId("tunis"))).toBe(true);

    syncRegionsToMapLibre(map, gl, [{ meta: base, pmtiles: fakePmtiles("base") }], {
      lang: "ar",
      beforeId: "tunisia-line",
    });
    expect(map.sources.has(regionSourceId("tunis"))).toBe(false);
    expect(map.layers.some((l) => l.id.startsWith("tunis:"))).toBe(false);
    expect(map.sources.has(regionSourceId("base"))).toBe(true);
  });

  it("toggles only the base region's symbol layers inside a covering detail", () => {
    const map = new FakeMap();
    const gl = fakeMaplibregl();
    syncRegionsToMapLibre(
      map,
      gl,
      [
        { meta: base, pmtiles: fakePmtiles("base") },
        { meta: tunis, pmtiles: fakePmtiles("tunis") },
      ],
      { lang: "ar", beforeId: "tunisia-line" },
    );
    map.layoutCalls = [];
    applyRegionSymbolVisibility(map, [base, tunis], { lat: 36.8, lng: 10.18 }, 13);
    const byRegion = new Map<string, unknown[]>();
    for (const [layerId, , value] of map.layoutCalls) {
      const region = layerId.split(":")[0] ?? "";
      byRegion.set(region, [...(byRegion.get(region) ?? []), value]);
    }
    expect(byRegion.get("base")?.every((v) => v === "none")).toBe(true);
    expect(byRegion.get("tunis")?.every((v) => v === "visible")).toBe(true);

    map.layoutCalls = [];
    applyRegionSymbolVisibility(map, [base, tunis], { lat: 34.7, lng: 10.76 }, 13);
    expect(map.layoutCalls.length).toBeGreaterThan(0);
    expect(map.layoutCalls.every(([, , v]) => v === "visible")).toBe(true);
  });
});

describe("syncSatelliteToMapLibre", () => {
  const sat = meta({
    id: "sat",
    name: "satellite-tunisia",
    kind: "raster",
    opacity: 0.65,
    minZoom: 0,
    maxZoom: 13,
    importedAt: 5,
    year: 2023,
    license: "CC BY-NC-SA 4.0",
  });

  it("adds a raster source below the anchor with attribution and opacity, updates paint, removes when gone", () => {
    const map = new FakeMap();
    const gl = fakeMaplibregl();
    syncSatelliteToMapLibre(map, gl, [{ meta: sat, pmtiles: fakePmtiles("sat") }], {
      beforeId: "tunisia-line",
    });
    const source = map.sources.get(satelliteSourceId("sat")) as {
      type: string;
      tiles: string[];
      maxzoom: number;
      attribution: string;
    };
    expect(source.type).toBe("raster");
    expect(source.tiles).toEqual(["pmtiles://sat/{z}/{x}/{y}"]);
    expect(source.maxzoom).toBe(13);
    expect(source.attribution).toBe(
      "EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2023)",
    );
    const layer = map.layers.find((l) => l.id === satelliteLayerId("sat"))!;
    expect(layer.type).toBe("raster");
    expect(layer.paint?.["raster-opacity"]).toBe(0.65);
    expect(map.layers.indexOf(layer)).toBeLessThan(
      map.layers.findIndex((l) => l.id === "tunisia-line"),
    );

    syncSatelliteToMapLibre(
      map,
      gl,
      [{ meta: { ...sat, opacity: 0.3 }, pmtiles: fakePmtiles("sat") }],
      { beforeId: "tunisia-line" },
    );
    expect(map.paintCalls).toContainEqual([satelliteLayerId("sat"), "raster-opacity", 0.3]);

    syncSatelliteToMapLibre(map, gl, [], { beforeId: "tunisia-line" });
    expect(map.sources.has(satelliteSourceId("sat"))).toBe(false);
    expect(map.layers.some((l) => l.id === satelliteLayerId("sat"))).toBe(false);
  });

  it("ignores vector entries", () => {
    const map = new FakeMap();
    syncSatelliteToMapLibre(map, fakeMaplibregl(), [{ meta: base, pmtiles: fakePmtiles("base") }], {
      beforeId: "tunisia-line",
    });
    expect(map.sources.size).toBe(0);
  });
});
