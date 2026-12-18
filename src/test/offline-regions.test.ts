import "fake-indexeddb/auto";
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  REGION_ATTRIBUTION,
  RegionImportError,
  SATELLITE_LICENSE,
  satelliteAttributionForRegion,
  satelliteAttributionForYear,
  boundsContainPoint,
  boundsOverlap,
  deleteRegion,
  getRegionBlob,
  importRegionFile,
  importSatelliteFile,
  isRasterRegion,
  listRegions,
  regionSymbolsVisible,
  regionsRenderSignature,
  setRegionOpacity,
  setRegionVisible,
  sortRegionsForStacking,
  type OfflineRegionMeta,
} from "@/lib/offlineRegions";

// Node Blob survives fake-indexeddb structured clone; jsdom's does not.
Object.defineProperty(globalThis, "Blob", { value: NodeBlob, writable: true, configurable: true });

function uvarint(n: number): number[] {
  const out: number[] = [];
  let v = n;
  do {
    let b = v & 0x7f;
    v >>= 7;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return out;
}

interface FixtureOpts {
  tileType?: number; // 1=MVT, 2=PNG
  minZoom?: number;
  maxZoom?: number;
  bounds?: [number, number, number, number]; // west, south, east, north
  metadataName?: string;
  year?: number;
  license?: string;
  attribution?: string;
  format?: string;
}

/** Minimal valid PMTiles v3 archive with a single dummy tile (no compression). */
function makePmtilesBytes(opts: FixtureOpts = {}): Uint8Array {
  const tileType = opts.tileType ?? 1;
  const minZoom = opts.minZoom ?? 12;
  const maxZoom = opts.maxZoom ?? 15;
  const [west, south, east, north] = opts.bounds ?? [9.88, 36.57, 10.47, 37.07];
  const tileData = new Uint8Array([0x1a, 0x03, 0x61, 0x62, 0x63]); // arbitrary bytes
  // Columnar root directory: count, tileId deltas, runLengths, lengths, offsets.
  const directory = new Uint8Array([
    ...uvarint(1),
    ...uvarint(1000), // tileId
    ...uvarint(1), // runLength
    ...uvarint(tileData.length),
    ...uvarint(1), // first offset encoded as 1 (0 = previous + length)
  ]);
  const metadata = new TextEncoder().encode(
    JSON.stringify({
      name: opts.metadataName ?? "Protomaps Basemap",
      ...(opts.year !== undefined ? { year: opts.year } : {}),
      ...(opts.license ? { license: opts.license } : {}),
      ...(opts.attribution ? { attribution: opts.attribution } : {}),
      ...(opts.format ? { format: opts.format } : {}),
    }),
  );
  const header = new Uint8Array(127);
  const view = new DataView(header.buffer);
  header.set(new TextEncoder().encode("PMTiles"), 0);
  header[7] = 3;
  const rootOff = 127;
  const metaOff = rootOff + directory.length;
  const dataOff = metaOff + metadata.length;
  view.setUint32(8, rootOff, true);
  view.setUint32(16, directory.length, true);
  view.setUint32(24, metaOff, true);
  view.setUint32(32, metadata.length, true);
  view.setUint32(40, 0, true);
  view.setUint32(48, 0, true);
  view.setUint32(56, dataOff, true);
  view.setUint32(64, tileData.length, true);
  view.setUint32(72, 1, true);
  view.setUint32(80, 1, true);
  view.setUint32(88, 1, true);
  header[96] = 1; // clustered
  header[97] = 1; // internal compression: none
  header[98] = 1; // tile compression: none
  header[99] = tileType;
  header[100] = minZoom;
  header[101] = maxZoom;
  const e7 = (v: number) => Math.round(v * 1e7);
  view.setInt32(102, e7(west), true);
  view.setInt32(106, e7(south), true);
  view.setInt32(110, e7(east), true);
  view.setInt32(114, e7(north), true);
  header[118] = minZoom;
  view.setInt32(119, e7((west + east) / 2), true);
  view.setInt32(123, e7((south + north) / 2), true);

  const out = new Uint8Array(127 + directory.length + metadata.length + tileData.length);
  out.set(header, 0);
  out.set(directory, rootOff);
  out.set(metadata, metaOff);
  out.set(tileData, dataOff);
  return out;
}

function regionFile(opts: FixtureOpts = {}, name = "region-tunis.pmtiles"): File {
  // Node File (like Node Blob) survives the fake-indexeddb structured clone.
  return new NodeFile([makePmtilesBytes(opts)], name, {
    type: "application/octet-stream",
  }) as unknown as File;
}

const meta = (over: Partial<OfflineRegionMeta>): OfflineRegionMeta => ({
  id: "r",
  name: "r",
  fileName: "r.pmtiles",
  sizeBytes: 10,
  minZoom: 0,
  maxZoom: 11,
  bounds: [7.22, 29.93, 11.9, 37.85],
  visible: true,
  importedAt: 1,
  ...over,
});

describe("region import/store", () => {
  it("imports a vector PMTiles and records header name, zooms, bounds and size", async () => {
    const file = regionFile();
    const imported = await importRegionFile(file);
    expect(imported.name).toBe("region-tunis"); // file name wins over generic planet metadata
    expect(imported.minZoom).toBe(12);
    expect(imported.maxZoom).toBe(15);
    expect(imported.bounds[0]).toBeCloseTo(9.88, 4);
    expect(imported.bounds[3]).toBeCloseTo(37.07, 4);
    expect(imported.sizeBytes).toBe(file.size);
    expect(imported.visible).toBe(true);

    const listed = await listRegions();
    expect(listed.some((r) => r.id === imported.id)).toBe(true);
    const blob = await getRegionBlob(imported.id);
    expect(blob?.size).toBe(file.size);
  });

  it("rejects raster PMTiles with reason 'raster'", async () => {
    await expect(
      importRegionFile(regionFile({ tileType: 2 }, "raster.pmtiles")),
    ).rejects.toMatchObject({
      reason: "raster",
    });
    await expect(
      importRegionFile(regionFile({ tileType: 2 }, "raster.pmtiles")),
    ).rejects.toBeInstanceOf(RegionImportError);
  });

  it("rejects non-PMTiles files and empty files", async () => {
    const junk = new NodeFile(["not an archive"], "junk.pmtiles");
    await expect(importRegionFile(junk)).rejects.toMatchObject({ reason: "not-pmtiles" });
    const wrongExt = new NodeFile([makePmtilesBytes()], "region.zip");
    await expect(importRegionFile(wrongExt)).rejects.toMatchObject({ reason: "not-pmtiles" });
  });

  it("imports raster satellite PMTiles, rejects vector there, and persists clamped opacity", async () => {
    const imported = await importSatelliteFile(
      regionFile({ tileType: 3, maxZoom: 13 }, "satellite-tunisia.pmtiles"),
    );
    expect(imported.kind).toBe("raster");
    expect(isRasterRegion(imported)).toBe(true);
    expect(imported.opacity).toBe(1);
    expect(imported.maxZoom).toBe(13);
    expect(SATELLITE_LICENSE).toBe("CC BY-NC-SA 4.0");
    expect(satelliteAttributionForYear(2023)).toBe(
      "EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2023)",
    );
    // No year metadata in this fixture: year-less fallback, never a hard-coded year.
    expect(satelliteAttributionForRegion(imported)).toBe(
      "EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH",
    );
    expect(REGION_ATTRIBUTION).toContain("OpenStreetMap");

    await expect(importSatelliteFile(regionFile({}, "vector.pmtiles"))).rejects.toMatchObject({
      reason: "vector",
    });

    await setRegionOpacity(imported.id, 0.456);
    expect((await listRegions()).find((r) => r.id === imported.id)?.opacity).toBe(0.46);
    await setRegionOpacity(imported.id, 7);
    expect((await listRegions()).find((r) => r.id === imported.id)?.opacity).toBe(1);
    await setRegionOpacity(imported.id, -2);
    expect((await listRegions()).find((r) => r.id === imported.id)?.opacity).toBe(0);
  });

  it("stores license/year/attribution from metadata and rejects 2016/2017 archives", async () => {
    const attribution =
      "EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2023)";
    const imported = await importSatelliteFile(
      regionFile(
        { tileType: 3, year: 2023, license: "CC BY-NC-SA 4.0", attribution },
        "satellite-2023.pmtiles",
      ),
    );
    expect(imported.year).toBe(2023);
    expect(imported.license).toBe("CC BY-NC-SA 4.0");
    expect(imported.attribution).toBe(attribution);
    expect(satelliteAttributionForRegion(imported)).toBe(attribution);

    await expect(
      importSatelliteFile(regionFile({ tileType: 3, year: 2017 }, "satellite-2017.pmtiles")),
    ).rejects.toMatchObject({ reason: "unsupported-year" });
    await expect(
      importSatelliteFile(
        regionFile(
          {
            tileType: 3,
            attribution:
              "Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)",
          },
          "satellite-old.pmtiles",
        ),
      ),
    ).rejects.toMatchObject({ reason: "unsupported-year" });
  });

  it("accepts tile_type UNKNOWN only with trusted raster metadata; rejects vector and untrusted archives", async () => {
    const trusted = {
      tileType: 0,
      format: "jpeg",
      license: "CC BY-NC-SA 4.0",
      year: 2023,
      attribution: satelliteAttributionForYear(2023),
    };
    const imported = await importSatelliteFile(
      regionFile(trusted, "satellite-unknown-trusted.pmtiles"),
    );
    expect(imported.kind).toBe("raster");
    expect(imported.license).toBe("CC BY-NC-SA 4.0");
    expect(imported.year).toBe(2023);

    // UNKNOWN without metadata, or with incomplete/untrusted metadata.
    await expect(
      importSatelliteFile(regionFile({ tileType: 0 }, "satellite-unknown-bare.pmtiles")),
    ).rejects.toMatchObject({ reason: "raster" });
    await expect(
      importSatelliteFile(
        regionFile(
          {
            tileType: 0,
            format: "jpeg",
            year: 2023,
            attribution: satelliteAttributionForYear(2023),
          },
          "satellite-unknown-nolicense.pmtiles",
        ),
      ),
    ).rejects.toMatchObject({ reason: "raster" });
    await expect(
      importSatelliteFile(
        regionFile(
          { ...trusted, attribution: satelliteAttributionForYear(2024) },
          "satellite-unknown-wrongattribution.pmtiles",
        ),
      ),
    ).rejects.toMatchObject({ reason: "raster" });

    // Vector tiles are rejected for satellite import even with raster-looking metadata.
    await expect(
      importSatelliteFile(regionFile({ ...trusted, tileType: 1 }, "satellite-mvt.pmtiles")),
    ).rejects.toMatchObject({ reason: "vector" });
  });

  it("visibility toggles persist and deletion removes meta + blob", async () => {
    const imported = await importRegionFile(regionFile({}, "region-toggle.pmtiles"));
    await setRegionVisible(imported.id, false);
    const afterToggle = (await listRegions()).find((r) => r.id === imported.id);
    expect(afterToggle?.visible).toBe(false);

    await deleteRegion(imported.id);
    expect((await listRegions()).some((r) => r.id === imported.id)).toBe(false);
    expect(await getRegionBlob(imported.id)).toBeNull();
  });

  const satelliteDir = resolve(process.cwd(), "satellite-pmtiles");
  const kasserinePath = resolve(satelliteDir, "satellite-kasserine.pmtiles");
  const bizertePath = resolve(satelliteDir, "satellite-bizerte.pmtiles");
  it.skipIf(!existsSync(kasserinePath) || !existsSync(bizertePath))(
    "imports the real Kasserine/Bizerte satellite archives (tile_type UNKNOWN + trusted metadata)",
    async () => {
      const expectedAttribution = satelliteAttributionForYear(2023);
      const cases = [
        {
          path: kasserinePath,
          name: "satellite-kasserine.pmtiles",
          bounds: [8.2452, 34.6274, 9.3394, 35.7909],
        },
        {
          path: bizertePath,
          name: "satellite-bizerte.pmtiles",
          bounds: [8.8986, 36.7234, 10.2815, 37.5423],
        },
      ];
      for (const c of cases) {
        const bytes = readFileSync(c.path);
        const file = new NodeFile([bytes], c.name) as unknown as File;
        const imported = await importSatelliteFile(file);
        expect(imported.kind).toBe("raster");
        expect(imported.license).toBe("CC BY-NC-SA 4.0");
        expect(imported.year).toBe(2023);
        expect(imported.attribution).toBe(expectedAttribution);
        expect(imported.minZoom).toBe(0);
        expect(imported.maxZoom).toBe(13);
        expect(imported.sizeBytes).toBe(bytes.length);
        imported.bounds.forEach((v, i) => expect(v).toBeCloseTo(c.bounds[i]!, 3));
        expect((await getRegionBlob(imported.id))?.size).toBe(bytes.length);
        await deleteRegion(imported.id);
      }
    },
  );
});

describe("stacking and symbol rules", () => {
  it("excludes raster satellite regions from vector stacking", () => {
    const sat = meta({ id: "sat", kind: "raster", opacity: 0.7, minZoom: 0, maxZoom: 13 });
    const vec = meta({ id: "vec", kind: "vector", minZoom: 0, maxZoom: 11 });
    const legacy = meta({ id: "legacy", minZoom: 0, maxZoom: 11 });
    expect(sortRegionsForStacking([sat, vec, legacy]).map((r) => r.id)).toEqual(["vec", "legacy"]);
    expect(isRasterRegion(legacy)).toBe(false);
  });

  const base = meta({ id: "base", minZoom: 0, maxZoom: 11, importedAt: 1 });
  const tunis = meta({
    id: "tunis",
    minZoom: 12,
    maxZoom: 15,
    bounds: [9.88, 36.57, 10.47, 37.07],
    importedAt: 2,
  });
  const bizerte = meta({
    id: "bizerte",
    minZoom: 12,
    maxZoom: 15,
    bounds: [8.75, 36.6, 10.4, 37.68],
    importedAt: 3,
  });
  const hiddenDetail = meta({
    id: "hidden",
    minZoom: 12,
    maxZoom: 15,
    bounds: [9.9, 36.6, 10.4, 37.0],
    visible: false,
    importedAt: 4,
  });

  it("orders widest first (base at the bottom) and drops hidden regions", () => {
    const sorted = sortRegionsForStacking([tunis, base, hiddenDetail, bizerte]);
    expect(sorted.map((r) => r.id)).toEqual(["base", "bizerte", "tunis"]);
  });

  it("bounds helpers detect overlap and containment", () => {
    expect(boundsOverlap(base.bounds, tunis.bounds)).toBe(true);
    expect(boundsOverlap(tunis.bounds, bizerte.bounds)).toBe(true);
    expect(boundsContainPoint(tunis.bounds, 36.8, 10.18)).toBe(true);
    expect(boundsContainPoint(tunis.bounds, 35.0, 10.18)).toBe(false);
  });

  it("base labels hide only inside a covering detail at/above its minZoom", () => {
    const visible = [base, tunis, bizerte];
    // Inside Tunis at z13: base labels step aside, Tunis labels show.
    expect(regionSymbolsVisible(base, visible, { lat: 36.8, lng: 10.18 }, 13)).toBe(false);
    expect(regionSymbolsVisible(tunis, visible, { lat: 36.8, lng: 10.18 }, 13)).toBe(true);
    // Inside Tunis at z11 (below detail minZoom): base labels stay.
    expect(regionSymbolsVisible(base, visible, { lat: 36.8, lng: 10.18 }, 11)).toBe(true);
    // Outside every detail at z13 (e.g. Sfax): base labels stay.
    expect(regionSymbolsVisible(base, visible, { lat: 34.7, lng: 10.76 }, 13)).toBe(true);
    // Unknown center: labels stay.
    expect(regionSymbolsVisible(base, visible, null, 13)).toBe(true);
    // A hidden detail never suppresses base labels.
    expect(regionSymbolsVisible(base, [base, hiddenDetail], { lat: 36.8, lng: 10.18 }, 13)).toBe(
      true,
    );
  });

  it("render signature changes exactly when symbol visibility flips", () => {
    const visible = sortRegionsForStacking([base, tunis]);
    const outside = regionsRenderSignature(visible, { lat: 34.7, lng: 10.76 }, 13);
    const outsideFar = regionsRenderSignature(visible, { lat: 33.0, lng: 10.0 }, 14);
    const inside = regionsRenderSignature(visible, { lat: 36.8, lng: 10.18 }, 13);
    expect(outside).toBe(outsideFar);
    expect(inside).not.toBe(outside);
  });
});
